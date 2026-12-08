/**
 * Personopplysninger før skyen:
 * - Claude Codes kommandoer i «Spør først» går via Leiv og får alltid kommandokortet. Er en godkjent kommando enkel og
 *   lesende (`head`, `cat`, `grep`), ser Leiv etter fødselsnummer i det den skriver ut («Sende til sky?»).
 * - Kontonumre etter «konto …» gir ingen falsk alarm.
 * - PDF-er sjekkes også uten pdftotext (pdf.js i en egen prosess), og store tekstfiler sjekkes for linjene som leses.
 * - Bytte fra én skyleverandør til en annen sender ikke filer som bare var tillatt sendt til den første.
 * - Stien i kortet og i resultatet i Planlagt er relativ til arbeidsmappen, og samme fil står bare én gang.
 * - Fødselsnummer med bindestrek, og «Bruk lokal modell» bare når en lokal modell kan bruke verktøy.
 * Ende til ende med ekte Claude Code (LEIV_TEST_CLAUDE=<sti til claude>) og en falsk Anthropic-tjeneste på 127.0.0.1.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("personvern-kommandoer");
const systemPath = process.env.PATH!;

const { tolkLesekommando, tekstFraLesekommando } = await import("../src/agent/lesekommando.ts");
const { vurderInternGodkjenning, startGodkjenningstjeneste } = await import("../src/agent/interngodkjenning.ts");
const { tekstForLesing, visningssti, lagPersonvernvakt, sjekkResultat } = await import("../src/agent/personvern.ts");
const { personvernVedBytte, personvernFraAndre, forModellen } = await import("../src/agent/modellbytte.ts");
const { finnPersonopplysninger } = await import("../src/personopplysninger.ts");
const { claudeArgumenter, claudeMcpKonfig, leivMcpMiljo, mcpKommando } = await import("../src/leverandorer/ekstern.ts");
const { claudeMiljo } = await import("../src/agenter/miljo.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { nyOkt } = await import("../src/okter.ts");
const { skyspor, personvernMottakere } = await import("../ui/src/komponenter/samtale/byttevalg.ts");
const { personverntekst, FULL_TILGANG_PERSONVERN } = await import("../ui/src/komponenter/samtale/personverntekst.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;
type Okt = import("../src/okter.ts").Okt;

/** Et gyldig fødselsnummer for en dato «DDMMÅÅ» (kontrollsifrene regnes ut). */
function lagNummer(dato: string, fra = 100): string {
  for (let i = fra; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}
const FNR = lagNummer("150387");
const BREV = `Til Fjordvik kommune, skoleskyss\nNavn: Kari Nordmann\nFødselsnummer: ${FNR}\nAdresse: Fjordveien 12\nVi har mottatt legeerklæring om astma.\n`;
const a = h.arbeid;
fs.writeFileSync(path.join(a, "brev.txt"), BREV);
fs.writeFileSync(path.join(a, "notat.txt"), "Møtet er flyttet til torsdag. Skoleskyss diskuteres.\n");
fs.mkdirSync(path.join(a, "saker"));
fs.writeFileSync(path.join(a, "saker", "sak1.txt"), `Sak om skoleskyss.\nSøker: ${FNR}\n`);
const utenfor = fs.mkdtempSync(path.join(h.rot, "utenfor-"));
fs.writeFileSync(path.join(utenfor, "brev.txt"), BREV);

oppdaterKonfig((k) => {
  k.arbeidsmappe = a;
  k.modeller = [
    { id: "cc", navn: "Claude Haiku 5.5", type: "claude-code", modell: "claude-haiku-5-5" },
    { id: "sky", navn: "GPT test", type: "openai", modell: "gpt-test", baseUrl: "http://127.0.0.1:9/v1" },
    { id: "borealis-4b", navn: "NB Borealis 4B", type: "ollama", modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M" },
  ];
  k.standardModell = "cc";
});

/** En tur i «Spør først» (eller planlagt) med Claude Code. `svar` gir svarene på kortene i rekkefølge (mangler: avslå). */
function lagTur(valg: { svar?: boolean[]; planlagt?: "les" | "skriv" | "full"; tilgang?: "spor-forst" | "full"; arbeidsmappe?: string } = {}) {
  const okt = nyOkt({ arbeidsmappe: valg.arbeidsmappe ?? a, tilgang: valg.tilgang ?? "spor-forst", modellId: "cc" });
  const kort: { navn: string; beskrivelse: string; input: Record<string, unknown> }[] = [];
  const status: string[] = [];
  const svar = [...(valg.svar ?? [])];
  const tur = {
    okt,
    arbeidsmappe: valg.arbeidsmappe ?? a,
    signal: new AbortController().signal,
    ...(valg.planlagt ? { planlagt: { tillatelser: valg.planlagt } } : {}),
    emit: (e: Hendelse) => {
      if (e.type === "godkjenning") kort.push({ navn: e.navn, beskrivelse: e.beskrivelse, input: e.input as Record<string, unknown> });
      if (e.type === "status") status.push(e.tekst);
    },
    vent: async () => svar.shift() ?? false,
  };
  const bash = (command: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Bash", input: { command } }, tur);
  return { okt, tur, kort, status, bash };
}

/* ---------- Tolkningen av kommandoene ---------- */

test("bare kjente lesende programmer med vanlige ord regnes som enkle kommandoer", () => {
  for (const k of ["head -n 5 brev.txt", "cat brev.txt", "grep -rn 'Fødselsnummer' .", "grep -rn skoleskyss . 2>/dev/null | head -20", "find . -name '*.txt'", "ls -la", "wc -l brev.txt", "sed -n '1,20p' brev.txt", "tail -3 brev.txt"]) {
    assert.ok(tolkLesekommando(k), k);
  }
  for (const k of [
    "cat brev.txt > kopi.txt",
    "cd /tmp && cat x",
    "cat $(echo brev.txt)",
    'cat "$HOME/x"',
    "cat `ls`",
    "grep -f monstre.txt brev.txt",
    "find . -exec cat {} \\;",
    "find . -delete",
    "sed -i 's/a/b/' brev.txt",
    "sed -n '1w kopi' brev.txt",
    "sort -o ut.txt brev.txt",
    "sort -ro ut.txt brev.txt",
    "uniq brev.txt ut.txt",
    "diff -r a b",
    "grep -R x .",
    "cat *.txt",
    "ls ~",
    "head -n 5 brev.txt; rm brev.txt",
    "python3 -c 'print(1)'",
    "tail -f logg.txt",
    "/bin/cat brev.txt",
    "cat brev.txt || true",
    "cat brev.txt\nrm brev.txt",
    "cat -- -x",
  ]) {
    assert.equal(tolkLesekommando(k), null, k);
  }
  // Det som leses: de første linjene, et linjeområde, treff for et mønster.
  assert.deepEqual(tolkLesekommando("head -n 5 brev.txt")!.lesninger, [{ sti: "brev.txt", hvordan: "forste", linjer: 5 }]);
  assert.deepEqual(tolkLesekommando("sed -n '2,3p' brev.txt")!.lesninger, [{ sti: "brev.txt", hvordan: "linjer", fra: 2, til: 3 }]);
  assert.equal(tolkLesekommando("grep -c x brev.txt")!.lesninger.length, 0, "bare antall");
  assert.equal(tolkLesekommando("ls -la saker")!.lesninger.length, 0, "bare navn");
});

test("teksten Leiv sjekker er det kommandoen skriver ut", () => {
  const tekst = (k: string) => tekstFraLesekommando(tolkLesekommando(k)!, a)!.map((l) => l.tekst).join("\n");
  assert.equal(tekst("head -n 2 brev.txt"), "Til Fjordvik kommune, skoleskyss\nNavn: Kari Nordmann");
  assert.equal(finnPersonopplysninger(tekst("head -n 2 brev.txt")), null, "de to første linjene har ikke nummeret");
  assert.ok(finnPersonopplysninger(tekst("head -n 5 brev.txt")));
  assert.ok(finnPersonopplysninger(tekst("tail -n 3 brev.txt")));
  assert.equal(finnPersonopplysninger(tekst("grep -n skoleskyss brev.txt")), null, "bare treffet");
  assert.ok(finnPersonopplysninger(tekst("grep -i -A 2 navn brev.txt")), "treffet og linjene etter");
  assert.ok(finnPersonopplysninger(tekst("grep -rn Søker .")), "også i undermapper");
});

/* ---------- Godkjenningen ---------- */

test("Claude Codes lesende kommandoer får alltid kommandokortet, og uten fødselsnummer i utskriften trengs ikke mer", async () => {
  const kommandoer = ["cat notat.txt", "head -n 2 brev.txt", "grep -rn torsdag .", "ls -la saker", "wc -l brev.txt"];
  const t = lagTur({ svar: kommandoer.map(() => true) });
  for (const k of kommandoer) assert.deepEqual(await t.bash(k), { godkjent: true }, k);
  assert.deepEqual(t.kort.map((k) => k.navn), kommandoer.map(() => "Bash"));
  // Uten svar på kortet kjøres ingenting.
  const u = lagTur();
  assert.equal((await u.bash("cat notat.txt")).godkjent, false);
  assert.deepEqual(u.kort.map((k) => k.navn), ["Bash"]);
});

test("head på et brev med fødselsnummer gir «Sende til sky?» etter kommandokortet, og avslaget gir agenten en nøktern melding", async () => {
  const t = lagTur({ svar: [true, false, true] });
  const r = await t.bash("head -n 5 brev.txt");
  assert.equal(r.godkjent, false);
  assert.match(r.melding!, /^Ikke sendt: «brev\.txt» ser ut til å inneholde fødselsnummer og helseopplysninger/);
  assert.ok(!r.melding!.includes(FNR));
  assert.deepEqual(t.kort.map((k) => k.navn), ["Bash", "personopplysninger"]);
  assert.deepEqual(t.kort[1]!.input, { kilde: "fil", filer: ["brev.txt"], funn: "fødselsnummer og helseopplysninger", mottaker: "Anthropic" });
  // Avslaget gjelder resten av turen: cat på samme fil får kommandokortet, men ikke et nytt «Sende til sky?».
  assert.equal((await t.bash("cat brev.txt")).godkjent, false);
  assert.deepEqual(t.kort.map((k) => k.navn), ["Bash", "personopplysninger", "Bash"]);
  // grep gir treff-kortet («Treff i …»).
  const s = lagTur({ svar: [true, true, true, true, true] });
  assert.deepEqual(await s.bash("grep -rn Fødselsnummer ."), { godkjent: true });
  assert.equal(s.kort[1]!.input.kilde, "sok");
  assert.deepEqual(s.kort[1]!.input.filer, ["brev.txt"]);
  // Brukeren tillot treffene, ikke hele fila: cat av hele fila gir et nytt kort.
  assert.deepEqual(await s.bash("cat brev.txt"), { godkjent: true });
  assert.deepEqual(s.kort.map((k) => k.navn), ["Bash", "personopplysninger", "Bash", "personopplysninger"]);
  // Hele fila er tillatt: samme fil og versjon spørres ikke om igjen i samtalen, heller ikke for noen av linjene.
  assert.deepEqual(await s.bash("head -n 3 brev.txt"), { godkjent: true });
  assert.deepEqual(s.kort.map((k) => k.navn), ["Bash", "personopplysninger", "Bash", "personopplysninger", "Bash"]);
});

test("Claude Codes Grep sjekkes også når den viser linjene, ikke når den bare viser filnavn", async () => {
  const t = lagTur({ svar: [false] });
  const grep = (input: Record<string, unknown>) => vurderInternGodkjenning({ okt: t.okt.id, navn: "Grep", input }, t.tur);
  assert.deepEqual(await grep({ pattern: "Fødselsnummer", path: a, output_mode: "files_with_matches" }), { godkjent: true });
  assert.deepEqual(await grep({ pattern: "torsdag", output_mode: "content" }), { godkjent: true });
  assert.equal(t.kort.length, 0);
  const r = await grep({ pattern: "Fødselsnummer", path: a, output_mode: "content" });
  assert.equal(r.godkjent, false);
  assert.equal(t.kort[0]!.input.kilde, "sok");
});

test("Claude Codes Glob og Grep uten linjene sjekker filnavnene i mappen det søkes i", async () => {
  const mappe = fs.mkdtempSync(path.join(h.rot, "filnavn-"));
  fs.mkdirSync(path.join(mappe, "saker"));
  fs.writeFileSync(path.join(mappe, "saker", `vedtak_${FNR}.pdf`), "%PDF-1.7");
  fs.writeFileSync(path.join(mappe, "notat.txt"), "Møtet er flyttet.\n");
  const t = lagTur({ arbeidsmappe: mappe, svar: [false, false] });
  const kall = (navn: string, input: Record<string, unknown>) => vurderInternGodkjenning({ okt: t.okt.id, navn, input }, t.tur);
  const glob = await kall("Glob", { pattern: "**/*.pdf" });
  assert.equal(glob.godkjent, false);
  assert.equal(t.kort[0]!.input.kilde, "mappe");
  assert.ok(!String(glob.melding).includes(FNR), "meldingen til agenten har ikke nummeret");
  const grep = await kall("Grep", { pattern: "vedtak", path: "saker", output_mode: "files_with_matches" });
  assert.equal(grep.godkjent, false);
  assert.deepEqual(t.kort[1]!.input.filer, ["saker"]);
  // En mappe uten slike navn: ingen kort.
  fs.mkdirSync(path.join(mappe, "rent"));
  fs.writeFileSync(path.join(mappe, "rent", "brev.txt"), "Hei.\n");
  assert.deepEqual(await kall("Grep", { pattern: "Hei", path: "rent", output_mode: "count" }), { godkjent: true });
  assert.equal(t.kort.length, 2);
  assert.equal(personverntekst(t.kort[1]!.input).funn, "Filnavnene i saker ser ut til å inneholde fødselsnummer.");
  // Enkle kommandoer som skriver ut filnavn, sjekkes på samme måte.
  const k = lagTur({ arbeidsmappe: mappe, svar: [true, false, true, true] });
  const ls = await vurderInternGodkjenning({ okt: k.okt.id, navn: "Bash", input: { command: "ls saker" } }, k.tur);
  assert.equal(ls.godkjent, false);
  assert.equal(k.kort[1]!.input.kilde, "mappe");
  assert.equal((await vurderInternGodkjenning({ okt: k.okt.id, navn: "Bash", input: { command: "find saker -name '*.pdf'" } }, k.tur)).godkjent, false);
  assert.deepEqual(k.kort.map((x) => x.navn), ["Bash", "personopplysninger", "Bash"], "samme filnavn er avslått før i turen, og spørres ikke om igjen");
  assert.deepEqual(await vurderInternGodkjenning({ okt: k.okt.id, navn: "Bash", input: { command: "ls rent" } }, k.tur), { godkjent: true });
});

test("en godkjent lesende kommando utenfor arbeidsmappen sjekkes også etterpå", async () => {
  const t = lagTur({ svar: [true, false] });
  const r = await t.bash(`cat '${path.join(utenfor, "brev.txt")}'`);
  assert.equal(r.godkjent, false);
  assert.deepEqual(
    t.kort.map((k) => k.navn),
    ["Bash", "personopplysninger"],
  );
  assert.match(t.kort[0]!.beskrivelse, /^Kjøre kommandoen: cat /);
  // Den fulle stien står i kortet når fila ligger utenfor arbeidsmappen.
  assert.deepEqual(t.kort[1]!.input.filer, [path.join(utenfor, "brev.txt")]);
  const u = lagTur({ svar: [false] });
  assert.equal((await u.bash("cat brev.txt > kopi.txt")).godkjent, false);
  assert.match(u.kort[0]!.beskrivelse, /^Kjøre kommandoen: /);
});

test("Claude Codes kommandoer får kortet hver gang, også etter en godkjent cd", async () => {
  const t = lagTur({ svar: [true, false] });
  assert.deepEqual(await t.bash("cd saker"), { godkjent: true });
  assert.equal((await t.bash("cat notat.txt")).godkjent, false);
  assert.deepEqual(
    t.kort.map((k) => k.beskrivelse),
    ["Kjøre kommandoen: cd saker", "Kjøre kommandoen: cat notat.txt"],
  );
  // Et lagret kommandovalg endrer ikke det.
  const ny = lagTur({ svar: [false] });
  ny.okt.alltidTillatt.push("kommando:cat notat.txt");
  assert.equal((await ny.bash("cat notat.txt")).godkjent, false);
  assert.deepEqual(ny.kort.map((k) => k.navn), ["Bash"]);
});

test("når arbeidsmappen inneholder Leivs datamappe, eller grep -r møter en fil med nøkler, får kommandoen kort", async () => {
  const t = lagTur({ arbeidsmappe: h.rot, svar: [false] });
  assert.equal((await t.bash("ls")).godkjent, false);
  assert.match(t.kort[0]!.beskrivelse, /^Kjøre kommandoen: ls/);
  fs.writeFileSync(path.join(a, "saker", ".env"), "NOKKEL=x\n");
  try {
    const u = lagTur({ svar: [false] });
    assert.equal((await u.bash("grep -rn torsdag .")).godkjent, false);
    assert.match(u.kort[0]!.beskrivelse, /^Kjøre kommandoen: grep/);
  } finally {
    fs.rmSync(path.join(a, "saker", ".env"));
  }
});

test("planlagte oppgaver med full tilgang avslår lesende kommandoer med fødselsnummer automatisk", async () => {
  const p = lagTur({ planlagt: "full" });
  const r = await p.bash("cat brev.txt");
  assert.equal(r.godkjent, false);
  assert.match(r.melding!, /beskyttede arbeidsmappen/);
  assert.equal((await p.bash("cat notat.txt")).godkjent, false);
  // «Bare lese»: kommandoer blir avslått av tillatelsen, som før.
  const les = lagTur({ planlagt: "les" });
  assert.equal((await les.bash("cat notat.txt")).godkjent, false);
  // Full tilgang i en samtale: Claude Code spør ikke Leiv om lesende kommandoer. Kommer en likevel (full tilgang slått på
  // midt i turen), godkjennes den uten kommandokort, men sjekkes som Read.
  const full = lagTur({ tilgang: "full", svar: [false] });
  assert.deepEqual(await full.bash("cat notat.txt"), { godkjent: true });
  assert.equal((await full.bash("cat brev.txt")).godkjent, false);
  assert.deepEqual(full.kort.map((k) => k.navn), ["personopplysninger"]);
});

test("Claude Code ber om godkjenning for alle kommandoverktøy i «Spør først»", () => {
  const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  const innstillinger = (tilgang: "spor-forst" | "full") => {
    const arg = claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang, avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: a });
    return JSON.parse(arg[arg.indexOf("--settings") + 1]!) as { permissions?: { ask?: string[] } };
  };
  for (const navn of ["Bash", "PowerShell", "Monitor"]) assert.ok(innstillinger("spor-forst").permissions?.ask?.includes(navn), navn);
  const planlagt = claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang: "full", avslatteGrupper: [], koblinger: tom, planlagt: true, tillatelser: "full", arbeidsmappe: a });
  assert.match(planlagt[planlagt.indexOf("--disallowedTools") + 1]!, /\bPowerShell\b/);
  assert.match(planlagt[planlagt.indexOf("--disallowedTools") + 1]!, /\bMonitor\b/);
  assert.ok(innstillinger("full").permissions?.ask?.includes("Bash"));
  assert.equal(claudeMiljo({}, {}).CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR, "1");
});

test("PowerShell og Monitor krever egen godkjenning og kan ikke kjøres planlagt", async () => {
  const command = "cat notat.txt";
  for (const navn of ["PowerShell", "Monitor"]) {
    const t = lagTur({ svar: [false] });
    t.okt.alltidTillatt.push(`kommando:${command}`);
    const foresporsel = { navn, input: { command } };
    assert.equal((await vurderInternGodkjenning(foresporsel, t.tur)).godkjent, false);
    assert.deepEqual(t.kort.map((k) => k.navn), [navn]);
    const p = lagTur({ planlagt: "full", svar: [true] });
    const svar = await vurderInternGodkjenning(foresporsel, p.tur);
    assert.equal(svar.godkjent, false);
    assert.match(svar.melding!, /må godkjennes av brukeren/);
    assert.deepEqual(p.kort, []);
  }
});

/* ---------- Gjenkjenningen ---------- */

test("gyldige kontonumre etter «konto», «kontonr.» og «kontonummer» gir ingen alarm, fødselsnummer gjør det fortsatt", () => {
  for (const t of ["Betal til kontonummer 15031000065 innen 15.12.", "Kontonr.: 15031000065", "konto nr. 15031000065", "Bankkonto: 15031000065", "til konto 15031000065"]) {
    assert.equal(finnPersonopplysninger(t), null, t);
  }
  // Uten ordet foran er tallet fortsatt et gyldig fødselsnummer (Leiv kan ikke se forskjell).
  assert.ok(finnPersonopplysninger("Referanse 15031000065"));
  assert.ok(finnPersonopplysninger(`Kontonummer 15031000065, søker ${FNR}`));
});

test("fødselsnummer med bindestrek gjenkjennes", () => {
  assert.deepEqual(finnPersonopplysninger("Fødselsnummer: 150312-12345"), { fodselsnummer: 1, dnummer: 0, helse: false });
  assert.deepEqual(finnPersonopplysninger(`Søker: ${FNR.slice(0, 6)}-${FNR.slice(6)}`), { fodselsnummer: 1, dnummer: 0, helse: false });
  assert.equal(finnPersonopplysninger("Saksnummer 2026-12345"), null);
});

test("«Bruk lokal modell» vises ikke når den eneste lokale modellen ikke kan bruke verktøy (NB Borealis)", async () => {
  const t = lagTur({ svar: [true, false] });
  await t.bash("cat brev.txt");
  assert.equal(t.kort[1]!.navn, "personopplysninger");
  assert.equal(t.kort[1]!.input.lokal, undefined);
  oppdaterKonfig((k) => {
    k.modeller.push({ id: "qwen", navn: "Qwen3 8B", type: "ollama", modell: "qwen3:8b" });
  });
  try {
    const u = lagTur({ svar: [true, false] });
    await u.bash("cat brev.txt");
    assert.equal(u.kort[1]!.input.lokal, true);
  } finally {
    oppdaterKonfig((k) => {
      k.modeller = k.modeller.filter((m) => m.id !== "qwen");
    });
  }
});

/* ---------- PDF uten pdftotext, og store filer ---------- */

/** En enkel PDF med tekst (Helvetica, ukomprimert). */
function lagPdf(linjer: string[]): Buffer {
  const innhold = `BT /F1 12 Tf 72 720 Td 14 TL ${linjer.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objekter = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${innhold.length} >>\nstream\n${innhold}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const pos: number[] = [];
  objekter.forEach((o, i) => {
    pos.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objekter.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objekter.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

test("en PDF sjekkes også uten pdftotext (pdf.js i en egen prosess)", { timeout: 120_000 }, async () => {
  fs.writeFileSync(path.join(a, "brev.pdf"), lagPdf(["Til Fjordvik kommune", `Fodselsnummer: ${FNR}`]));
  // Uten pdftotext i PATH, som på Mac og Windows.
  process.env.PATH = h.bin;
  try {
    const tekst = await tekstForLesing(a, "brev.pdf");
    assert.ok(tekst?.includes(FNR), String(tekst));
    const t = lagTur({ svar: [false] });
    const r = await vurderInternGodkjenning({ okt: t.okt.id, navn: "Read", input: { file_path: path.join(a, "brev.pdf") } }, t.tur);
    assert.equal(r.godkjent, false);
    assert.deepEqual(t.kort[0]!.input.filer, ["brev.pdf"]);
  } finally {
    process.env.PATH = systemPath;
  }
});

test("en tekstfil over 50 MB sjekkes for linjene Claude Code ber om", { timeout: 120_000 }, async () => {
  const fil = path.join(a, "stor.txt");
  const linje = `${"x".repeat(99)}\n`;
  const fd = fs.openSync(fil, "w");
  const bit = linje.repeat(10_000);
  for (let i = 0; i < 54; i++) fs.writeSync(fd, bit);
  fs.writeSync(fd, `Fødselsnummer: ${FNR}\n`);
  fs.closeSync(fd);
  try {
    assert.ok(fs.statSync(fil).size > 50 * 1024 * 1024);
    const forst = await tekstForLesing(a, "stor.txt");
    assert.equal(forst?.split("\n").length, 2000, "uten offset og limit: de første 2000 linjene");
    assert.equal(finnPersonopplysninger(forst!), null);
    const sist = await tekstForLesing(a, "stor.txt", { offset: 539_995, limit: 10 });
    assert.ok(sist?.includes(FNR), String(sist).slice(0, 200));
  } finally {
    fs.rmSync(fil);
  }
});

/* ---------- Bytte fra én skyleverandør til en annen ---------- */

test("bytte fra Anthropic til OpenAI etter «Tillat» holder samtalen på maskinen, med mindre brukeren trykker «Bytt»", () => {
  const konfig = { cc: { id: "cc", navn: "Claude", type: "claude-code" as const }, sky: { id: "sky", navn: "GPT", type: "openai" as const, baseUrl: "https://api.openai.com/v1" } };
  const lagOkt = (): Okt => {
    const okt = nyOkt({ arbeidsmappe: a, tilgang: "spor-forst", modellId: "cc" });
    okt.meldinger = [
      { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Les brev.txt" }], tid: "2026-12-01T10:00:00.000Z" },
      { rolle: "assistent", blokker: [{ type: "tekst", tekst: `Fødselsnummer: ${FNR}` }], tid: "2026-12-01T10:00:05.000Z" },
    ];
    okt.personvernTillatt = ["Anthropic|fil:/x/brev.txt|10|1"];
    return okt;
  };
  assert.deepEqual(personvernFraAndre(["Anthropic|fil:a|1|1", "OpenAI|fil:a|1|1", "Anthropic|fil:b|1|1"], "OpenAI"), ["Anthropic|fil:b|1|1"]);
  // Uten svar (eller «Bytt uten samtalen»): samtalen så langt blir på maskinen.
  const uten = lagOkt();
  personvernVedBytte(uten, konfig.cc, konfig.sky);
  assert.equal(uten.lokalTil, "2026-12-01T10:00:05.000Z");
  assert.deepEqual(forModellen(uten.meldinger, uten, konfig.sky), []);
  // «Bytt»: samtalen sendes, og tillatelsen gjelder også OpenAI.
  const send = lagOkt();
  personvernVedBytte(send, konfig.cc, konfig.sky, "send");
  assert.equal(send.lokalTil, undefined);
  assert.deepEqual(send.personvernTillatt, ["Anthropic|fil:/x/brev.txt|10|1", "OpenAI|fil:/x/brev.txt|10|1"]);
  // Uten tillatelser, eller til samme mottaker: ingen endring.
  const ingen = lagOkt();
  ingen.personvernTillatt = [];
  personvernVedBytte(ingen, konfig.cc, konfig.sky);
  assert.equal(ingen.lokalTil, undefined);
  const samme = lagOkt();
  personvernVedBytte(samme, konfig.cc, { id: "api", navn: "Claude API", type: "anthropic" });
  assert.equal(samme.lokalTil, undefined);
  // Grensesnittet: «Bytte leverandør?» med samme knapper som «Bytte til sky?».
  const base = { fraLokal: false, tilLokal: false, harMeldinger: true, harVedlegg: false, mottaker: "OpenAI" };
  assert.deepEqual(skyspor({ ...base, personvernTil: personvernMottakere(["Anthropic|fil:a|1|1"]) }), {
    tittel: "Bytte leverandør?",
    tekst: "Samtalen så langt har filer med fødselsnummer eller D-nummer. Den sendes til OpenAI.",
    utenSamtalen: true,
  });
  assert.equal(skyspor({ ...base, personvernTil: ["OpenAI"] }), null);
  assert.equal(skyspor({ ...base, personvernTil: [] }), null);
  assert.equal(skyspor({ ...base, tilLokal: true, personvernTil: ["Anthropic"] }), null);
});

/* ---------- Stien og teksten ---------- */

test("hele stien fra Claude Code blir relativ i kortet og i resultatet, og samme fil står én gang i Planlagt", async () => {
  assert.equal(visningssti(a, path.join(a, "saker", "sak1.txt")), "saker/sak1.txt");
  assert.equal(visningssti(a, "brev.txt"), "brev.txt");
  assert.equal(visningssti(a, path.join(utenfor, "brev.txt")), path.join(utenfor, "brev.txt"));
  const okt = nyOkt({ arbeidsmappe: a, tilgang: "spor-forst" });
  const status: string[] = [];
  const vakt = lagPersonvernvakt({ okt, mottaker: "Anthropic", planlagt: true, lokalModell: false, emit: (e) => e.type === "status" && status.push(e.tekst), spor: async () => true });
  const r1 = await sjekkResultat(vakt, "mcp__leiv__les_fil", { file_path: path.join(a, "brev.txt") }, { innhold: BREV }, a);
  const r2 = await sjekkResultat(vakt, "les_fil", { sti: "brev.txt" }, { innhold: BREV }, a);
  assert.equal(r1.feil, true);
  assert.equal(r2.feil, true);
  assert.match(r1.innhold, /^Ikke sendt: «brev\.txt» ser ut til/);
  assert.deepEqual(status, ["Avslått automatisk: Sende «brev.txt» til Anthropic (ser ut til å inneholde fødselsnummer og helseopplysninger)."]);
});

test("steget for en kommando som ble holdt tilbake, heter «Ikke sendt: <fil>»", async () => {
  const { stegTekst } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
  const steg = (resultat: string) => ({ id: "1", navn: "Bash", input: { command: "head -n 5 /x/innbyggerbrev.txt" }, resultat, feil: true });
  assert.equal(stegTekst(steg("Ikke sendt: «innbyggerbrev.txt» ser ut til å inneholde fødselsnummer."), false, []), "Ikke sendt: innbyggerbrev.txt");
  assert.equal(stegTekst(steg("Ikke sendt: Treffene fra «saker/sak1.txt» ser ut til …"), false, []), "Ikke sendt: sak1.txt");
  assert.equal(stegTekst({ ...steg("Ikke sendt: Resultatet av kommandoen ser ut til …"), navn: "kjor_kommando" }, false, []), "Ikke sendt: resultatet");
});

test("tekstene i kortet og i «Gi Leiv full tilgang?»", () => {
  assert.equal(personverntekst({ funn: "fødselsnummer", mottaker: "Anthropic" }).funn, "Dette ser ut til å inneholde fødselsnummer.");
  assert.equal(FULL_TILGANG_PERSONVERN, "Når Claude Code leser et dokument for å svare deg, kan Anthropic motta innholdet. Bruk en lokal modell for dokumenter som skal bli på maskinen.");
});

/* ---------- Ende til ende med ekte Claude Code ---------- */

const EKTE = process.env.LEIV_TEST_CLAUDE;

/** Falsk Anthropic Messages API: brukermeldingen «KALL:[…]» gir verktøykallene, deretter et svar. Logger alle forespørsler. */
function falskAnthropic(): Promise<{ url: string; lukk: () => void; logg: string[] }> {
  const logg: string[] = [];
  const tekstAv = (c: unknown): string =>
    typeof c === "string" ? c : Array.isArray(c) ? c.map((b: any) => b.text ?? (typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? ""))).join("\n") : "";
  const server = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    logg.push(kropp);
    if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
      res.setHeader("content-type", "application/json");
      return res.end(req.url?.includes("count_tokens") ? '{"input_tokens":10}' : "{}");
    }
    const b = JSON.parse(kropp || "{}");
    const meldinger = b.messages ?? [];
    // Verktøykallene bare i første svar: etter et avslag sender Claude Code avslaget som et resultat, og et nytt kall gir en løkke.
    const harResultat = meldinger.some((m: any) => Array.isArray(m.content) && m.content.some((x: any) => x.type === "tool_result"));
    const tekst = meldinger.filter((m: any) => m.role === "user").map((m: any) => tekstAv(m.content)).join("\n");
    const blokker = !harResultat && tekst.includes("KALL:")
      ? (JSON.parse(tekst.slice(tekst.indexOf("KALL:") + 5).split("\n")[0]!) as { name: string; arguments: unknown }[]).map((k, i) => ({ type: "tool_use", id: `toolu_${i}`, name: k.name, input: k.arguments }))
      : [{ type: "text", text: "Ferdig." }];
    const stopp = blokker.some((x) => x.type === "tool_use") ? "tool_use" : "end_turn";
    const melding = { id: "msg_1", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const e = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    e("message_start", { message: melding });
    blokker.forEach((bl: any, i) => {
      if (bl.type === "text") {
        e("content_block_start", { index: i, content_block: { type: "text", text: "" } });
        e("content_block_delta", { index: i, delta: { type: "text_delta", text: bl.text } });
      } else {
        e("content_block_start", { index: i, content_block: { type: "tool_use", id: bl.id, name: bl.name, input: {} } });
        e("content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(bl.input) } });
      }
      e("content_block_stop", { index: i });
    });
    e("message_delta", { delta: { stop_reason: stopp, stop_sequence: null }, usage: { output_tokens: 1 } });
    e("message_stop", {});
    res.end();
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, lukk: () => server.close(), logg })));
}

test("ende til ende: head, cat og grep på et brev med fødselsnummer gir «Sende til sky?», og ingenting sendes etter avslag", { skip: EKTE ? false : "LEIV_TEST_CLAUDE er ikke satt", timeout: 180_000 }, async () => {
  const konfigmappe = path.join(process.env.HOME!, ".claude");
  fs.mkdirSync(konfigmappe, { recursive: true });
  const api = await falskAnthropic();
  const t = lagTur();
  const tjeneste = await startGodkjenningstjeneste(() => t.tur);
  const kall = [
    { name: "Bash", arguments: { command: "head -n 5 brev.txt", description: "les" } },
    { name: "Bash", arguments: { command: "cat notat.txt", description: "les" } },
    { name: "Bash", arguments: { command: "grep -rn Søker .", description: "søk" } },
    { name: "Bash", arguments: { command: "cd saker", description: "bytt mappe" } },
    { name: "Bash", arguments: { command: "cat sak1.txt", description: "les" } },
  ];
  try {
    const { command, args } = mcpKommando();
    const env = leivMcpMiljo({ miljo: { LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token }, oktId: t.okt.id, arbeidsmappe: a, avslatteGrupper: [] });
    const mcpFil = path.join(h.rot, "mcp.json");
    const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
    const mcp = claudeMcpKonfig({ command, args, env, koblinger: tom });
    fs.writeFileSync(mcpFil, JSON.stringify(mcp.konfig));
    const systemFil = path.join(h.rot, "system.md");
    fs.writeFileSync(systemFil, "Test.");
    const arg = claudeArgumenter({ systemFil, mcpFil, tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: a, modell: "claude-haiku-5-5" });
    const miljo = claudeMiljo({}, { PATH: systemPath, HOME: process.env.HOME });
    const p = spawn(EKTE!, arg, {
      cwd: a,
      env: {
        ...miljo,
        ...mcp.prosessmiljo,
        CLAUDE_CONFIG_DIR: konfigmappe,
        ANTHROPIC_BASE_URL: api.url,
        ANTHROPIC_API_KEY: "sk-ant-test",
        NO_PROXY: "127.0.0.1",
        no_proxy: "127.0.0.1",
        DISABLE_TELEMETRY: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        DISABLE_AUTOUPDATER: "1",
        DISABLE_ERROR_REPORTING: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdin.end(`KALL:${JSON.stringify(kall)}`);
    let ut = "";
    p.stdout.on("data", (d) => (ut += d));
    const kode = await new Promise((ok) => p.on("close", ok));
    assert.equal(kode, 0, ut.slice(-500));
    // Fødselsnummeret nådde aldri «Anthropic» (den falske tjenesten).
    assert.ok(!api.logg.some((k) => k.includes(FNR)), "fødselsnummeret ble sendt");
    assert.ok(api.logg.some((k) => k.includes("Møtet er flyttet")), "cat notat.txt kjørte uten kort");
    // Claude Code kan spørre om kommandoene i en annen rekkefølge enn de står.
    assert.deepEqual(
      t.kort.map((k) => (k.navn === "personopplysninger" ? `sky:${(k.input.filer as string[]).join(",")}` : k.beskrivelse)).sort(),
      ["Kjøre kommandoen: cd saker", "sky:brev.txt", "sky:saker/sak1.txt"],
    );
  } finally {
    api.lukk();
    await tjeneste.lukk();
  }
});

test("en BOM foran tekst i en annen koding: Leiv sjekker også bytene som UTF-8", async () => {
  // FE FF (UTF-16BE) og 00 00 FE FF (UTF-32BE) foran vanlig UTF-8-tekst.
  for (const [navn, bom] of [["feff-utf8.txt", [0xfe, 0xff]], ["utf32be-utf8.txt", [0, 0, 0xfe, 0xff]], ["fffe-utf8.txt", [0xff, 0xfe]]] as const) {
    fs.writeFileSync(path.join(a, navn), Buffer.concat([Buffer.from(bom), Buffer.from(`Elev: Kari\nFodselsnummer: ${FNR}\n`, "utf8")]));
    const tekst = await tekstForLesing(a, navn);
    assert.ok(tekst === undefined || tekst.includes(FNR), `${navn}: ${String(tekst)}`);
  }
});

test("samme fil to ganger står bare én gang på kortet og i beskrivelsen", async () => {
  const { personverntekst } = await import("../ui/src/komponenter/samtale/personverntekst.ts");
  const { personvernbeskrivelse } = await import("../src/agent/personvern.ts");
  const kort = personverntekst({ kilde: "fil", filer: ["u16.txt", "u16.txt"], funn: "fødselsnummer", mottaker: "Anthropic" });
  assert.equal(kort.funn, "u16.txt ser ut til å inneholde fødselsnummer.");
  assert.equal(kort.mottaker, "Fila sendes til Anthropic hvis du tillater det.");
  const sok = personverntekst({ kilde: "sokfil", filer: ["u32.txt", "u32.txt"], funn: "fødselsnummer", mottaker: "Anthropic" });
  assert.equal(sok.funn, "u32.txt ser ut til å inneholde fødselsnummer.");
  const beskrivelse = personvernbeskrivelse("sokfil", ["u32.txt", "u32.txt"], "Anthropic", { fodselsnummer: 1, dnummer: 0 } as never);
  assert.match(beskrivelse, /\(fila ser ut til/);
  assert.doesNotMatch(beskrivelse, /u32\.txt».*«u32\.txt/);
});

test("«Tillat» på treffene fra grep eller noen av linjene i Read gjelder bare dem: hele fila gir kortet igjen", async () => {
  const mappe = fs.mkdtempSync(path.join(h.rot, "register-"));
  const rader = Array.from({ length: 20 }, (_, i) => `${i === 0 ? "Ola Nordmann" : `Person ${i + 1}`};${lagNummer(`${String(i + 1).padStart(2, "0")}0387`)}`);
  fs.writeFileSync(path.join(mappe, "register.csv"), `navn;fodselsnummer\n${rader.join("\n")}\n`);
  // grep: kommandokortet, så «Sende til sky?» for treffet (tillatt). cat av hele fila: kommandokortet og et nytt kort.
  const t = lagTur({ arbeidsmappe: mappe, svar: [true, true, true, false] });
  assert.deepEqual(await t.bash("grep -n Ola register.csv"), { godkjent: true });
  assert.deepEqual(t.kort.map((k) => k.navn), ["Bash", "personopplysninger"]);
  assert.equal(t.kort[1]!.input.kilde, "sok");
  assert.equal((await t.bash("cat register.csv")).godkjent, false);
  assert.deepEqual(t.kort.map((k) => k.navn), ["Bash", "personopplysninger", "Bash", "personopplysninger"]);
  // Read med offset og limit: tillatt. Read av hele fila: nytt kort.
  const r = lagTur({ arbeidsmappe: mappe, svar: [true, false] });
  const les = (input: Record<string, unknown>) => vurderInternGodkjenning({ okt: r.okt.id, navn: "Read", input: { file_path: path.join(mappe, "register.csv"), ...input } }, r.tur);
  assert.equal((await les({ offset: 2, limit: 1 })).godkjent, true);
  assert.equal(r.kort.filter((k) => k.navn === "personopplysninger").length, 1);
  assert.equal((await les({})).godkjent, false);
  assert.equal(r.kort.filter((k) => k.navn === "personopplysninger").length, 2);
});

test("Claude Code: et filnavn med fødselsnummer i mappen blir ikke borte blant andre navn med lange tall", async () => {
  const mappe = fs.mkdtempSync(path.join(h.rot, "faktura-"));
  for (const f of ["20240000011", "20240000022", "20240000033", "20240000044"]) fs.writeFileSync(path.join(mappe, `faktura_${f}.pdf`), "%PDF-1.7");
  fs.writeFileSync(path.join(mappe, `vedtak_${FNR}.txt`), "Møtet om vedtaket er flyttet.\n");
  fs.writeFileSync(path.join(mappe, "notat.txt"), "Møtet er flyttet.\n");
  const t = lagTur({ arbeidsmappe: mappe, svar: [false] });
  const glob = await vurderInternGodkjenning({ okt: t.okt.id, navn: "Glob", input: { pattern: "*.pdf" } }, t.tur);
  assert.equal(glob.godkjent, false);
  assert.equal(t.kort[0]!.input.kilde, "mappe");
  // grep -rn skriver navnet foran hver linje. Linjene har ikke noe nummer, men navnene i mappen sjekkes hvert for seg.
  const g = lagTur({ arbeidsmappe: mappe, svar: [true, false] });
  const r = await g.bash("grep -rn Møtet .");
  assert.equal(r.godkjent, false);
  assert.ok(!String(r.melding).includes(FNR));
  assert.deepEqual(g.kort.map((k) => k.navn), ["Bash", "personopplysninger"]);
});
