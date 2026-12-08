/**
 * «leiv kjor» med Claude Code eller Codex i «Spør først» får godkjenninger. Før fikk Leivs MCP-server ingen
 * adresse (LEIV_URL var tom), og alle skrivinger ble avslått med «Kunne ikke nå Leiv for godkjenning».
 * - Den midlertidige godkjenningstjenesten i CLI-prosessen har samme sikkerhet som /api/intern i arbeidsflaten: en
 *   tilfeldig nøkkel, bare 127.0.0.1, ingen forespørsler fra nettsider, og bare økten turen jobber i.
 * - Ende til ende med en falsk «claude» som spør gjennom Leivs ekte MCP-server: «j» lagrer filen, «n» avslår, og uten
 *   svar fra terminalen avslås handlingen med en forklaring.
 * - Ende til ende: Claude Code får MCP_TOOL_TIMEOUT=900000 og `timeout` på Leivs server i mcp-config, og flytter ikke
 *   lange MCP-kall til bakgrunnen (CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS=0, uten CLAUDE_AUTO_BACKGROUND_TASKS).
 * - Spørsmålet i terminalen har aldri rå styretegn: et filnavn med vognretur og ESC står som ⟨CR⟩⟨U+001B⟩.
 * - Claude Codes AskUserQuestion er sperret (--disallowedTools), og kommer det likevel, avslås det uten
 *   å spørre brukeren, med beskjed om å stille spørsmålet i svaret.
 * Ingen nettverk utenfor maskinen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { lagTesthjem, lesLogg, settTilstand, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("kjor", { agenter: ["claude"] });
const UTEN_SH = process.platform === "win32";
const CLI = path.join(import.meta.dirname, "..", "src", "cli.ts");

const { startGodkjenningstjeneste, vurderInternGodkjenning, AVSLATT_AV_BRUKEREN, STILL_SPORSMALET_I_SVARET } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

function lagTur(tilgang: "spor-forst" | "full" = "spor-forst", svar: boolean | "alltid" = true) {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang });
  const hendelser: Hendelse[] = [];
  const kontroller = new AbortController();
  const spurt: string[] = [];
  return {
    okt,
    hendelser,
    kontroller,
    spurt,
    tur: {
      okt,
      arbeidsmappe: h.arbeid,
      signal: kontroller.signal,
      emit: (e: Hendelse) => hendelser.push(e),
      vent: async (id: string) => {
        spurt.push(id);
        return svar;
      },
    },
  };
}

const post = (url: string, kropp: unknown, hoder: Record<string, string> = {}) =>
  fetch(`${url}/api/intern/godkjenning`, { method: "POST", headers: { "content-type": "application/json", ...hoder }, body: JSON.stringify(kropp) });

test("godkjenningstjenesten krever nøkkelen, avviser nettsider og svarer bare for økten turen jobber i", async () => {
  const t = lagTur();
  const tjeneste = await startGodkjenningstjeneste(() => t.tur);
  try {
    assert.match(tjeneste.url, /^http:\/\/127\.0\.0\.1:\d+$/, "bare på maskinen selv");
    assert.ok(tjeneste.token.length >= 32);
    const skriv = { okt: t.okt.id, navn: "Write", input: { file_path: path.join(h.arbeid, "a.txt"), content: "x" } };
    assert.equal((await post(tjeneste.url, skriv)).status, 401, "uten nøkkel");
    assert.equal((await post(tjeneste.url, skriv, { "x-leiv-token": "feil" })).status, 401, "feil nøkkel");
    const medNokkel = { "x-leiv-token": tjeneste.token };
    assert.equal((await post(tjeneste.url, skriv, { ...medNokkel, origin: "http://localhost:3000" })).status, 403, "fra en nettside");
    assert.equal((await post(tjeneste.url, skriv, { ...medNokkel, "sec-fetch-site": "cross-site" })).status, 403);
    const feilSti = await fetch(`${tjeneste.url}/api/okter`, { headers: medNokkel });
    assert.equal(feilSti.status, 404, "bare godkjenninger");
    assert.deepEqual(t.spurt, [], "ingen av dem nådde brukeren");

    // En annen økt enn turen: avslått uten å spørre.
    assert.deepEqual(await (await post(tjeneste.url, { ...skriv, okt: "en-annen" }, medNokkel)).json(), { godkjent: false, melding: "Samtalen i Leiv er ikke aktiv lenger." });
    // Riktig økt: brukeren blir spurt, og svaret går tilbake til MCP-serveren.
    assert.deepEqual(await (await post(tjeneste.url, skriv, medNokkel)).json(), { godkjent: true });
    assert.equal(t.spurt.length, 1);
    const spm = t.hendelser.find((e) => e.type === "godkjenning");
    assert.ok(spm && spm.type === "godkjenning");
    assert.equal(spm.beskrivelse, `Opprette filen ${path.join(h.arbeid, "a.txt")}`);
    assert.equal(spm.forrige, undefined, "ny fil: ingenting å sammenligne med");
    assert.ok(t.hendelser.some((e) => e.type === "godkjenning_besvart" && e.godkjent));
  } finally {
    await tjeneste.lukk();
  }
});

test("samme regler som i arbeidsflaten: sperrede filer, full tilgang, avslag og stoppet tur", async () => {
  // Leivs datamappe er sperret, også med full tilgang, og brukeren blir ikke spurt.
  const full = lagTur("full");
  const sperret = await vurderInternGodkjenning({ okt: full.okt.id, navn: "Read", input: { file_path: path.join(h.hjem, "nokler.json") } }, full.tur);
  assert.equal(sperret.godkjent, false);
  assert.deepEqual(full.spurt, []);
  // Full tilgang: vanlige filer i arbeidsmappen uten å spørre.
  assert.deepEqual(await vurderInternGodkjenning({ okt: full.okt.id, navn: "Write", input: { file_path: path.join(h.arbeid, "b.txt"), content: "x" } }, full.tur), { godkjent: true });
  assert.deepEqual(full.spurt, []);
  // Brukeren sier nei. (`ls` og andre enkle lesende kommandoer i arbeidsmappen godkjennes uten kort, se
  // test/personvern-kommandoer.test.ts, så her brukes en kommando som endrer noe.)
  const nei = lagTur("spor-forst", false);
  assert.deepEqual(await vurderInternGodkjenning({ okt: nei.okt.id, navn: "Bash", input: { command: "touch ny.txt" } }, nei.tur), { godkjent: false, melding: AVSLATT_AV_BRUKEREN });
  // «Tillat alltid» lagres i økten.
  const alltid = lagTur("spor-forst", "alltid");
  assert.deepEqual(await vurderInternGodkjenning({ okt: alltid.okt.id, navn: "Write", input: { file_path: path.join(h.arbeid, "c.txt"), content: "x" } }, alltid.tur), { godkjent: true });
  assert.ok(alltid.okt.alltidTillatt.length > 0);
  // Stoppet tur: avslått uten å spørre.
  const stoppet = lagTur();
  stoppet.kontroller.abort();
  assert.equal((await vurderInternGodkjenning({ okt: stoppet.okt.id, navn: "Bash", input: { command: "ls" } }, stoppet.tur)).godkjent, false);
  assert.deepEqual(stoppet.spurt, []);
  // Ingen aktiv tur.
  assert.deepEqual(await vurderInternGodkjenning({ okt: "x", navn: "Bash", input: {} }, undefined), { godkjent: false, melding: "Samtalen i Leiv er ikke aktiv lenger." });
});

test("case 02: Write over en fil som finnes, heter «Overskrive filen …», og kortet får det gamle innholdet til − og +", async () => {
  // Før het kortet «Lagre oversikt.md?», og «Vis» viste bare den nye filen, også når Claude Code skrev over en fil.
  const fil = path.join(h.arbeid, "oversikt.md");
  fs.writeFileSync(fil, "| Fil | Filtype |\n|---|---|\n| a.csv | CSV |\n");
  const t = lagTur();
  const input = { file_path: fil, content: "| Fil | Merknad |\n|---|---|\n| a.csv | ja |\n" };
  assert.deepEqual(await vurderInternGodkjenning({ okt: t.okt.id, navn: "Write", input }, t.tur), { godkjent: true });
  const spm = t.hendelser.find((e) => e.type === "godkjenning");
  assert.ok(spm && spm.type === "godkjenning");
  assert.equal(spm.beskrivelse, `Overskrive filen ${fil}`);
  assert.equal(spm.forrige, "| Fil | Filtype |\n|---|---|\n| a.csv | CSV |\n");
  // En relativ sti regnes fra arbeidsmappen.
  const rel = lagTur();
  await vurderInternGodkjenning({ okt: rel.okt.id, navn: "Write", input: { file_path: "oversikt.md", content: "x" } }, rel.tur);
  const relSpm = rel.hendelser.find((e) => e.type === "godkjenning");
  assert.ok(relSpm && relSpm.type === "godkjenning" && relSpm.beskrivelse === "Overskrive filen oversikt.md" && typeof relSpm.forrige === "string");

  // Ikke det gamle innholdet: en stor fil, en binærfil, en snarvei og en fil utenfor arbeidsmappen (kortet viser da hele
  // den nye filen som før).
  fs.writeFileSync(path.join(h.arbeid, "stor.txt"), "x".repeat(300 * 1024));
  fs.writeFileSync(path.join(h.arbeid, "binar.dat"), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]));
  const utenfor = path.join(path.dirname(h.arbeid), `utenfor-${process.pid}.txt`);
  fs.writeFileSync(utenfor, "HEMMELIG-UTENFOR\n");
  const stier = [path.join(h.arbeid, "stor.txt"), path.join(h.arbeid, "binar.dat"), utenfor];
  if (!UTEN_SH) {
    fs.symlinkSync(utenfor, path.join(h.arbeid, "snarvei.txt"));
    stier.push(path.join(h.arbeid, "snarvei.txt"));
  }
  for (const sti of stier) {
    const u = lagTur();
    await vurderInternGodkjenning({ okt: u.okt.id, navn: "Write", input: { file_path: sti, content: "ny" } }, u.tur);
    const e = u.hendelser.find((x) => x.type === "godkjenning");
    assert.ok(e && e.type === "godkjenning", sti);
    assert.equal(e.beskrivelse, `Overskrive filen ${sti}`);
    assert.equal(e.forrige, undefined, sti);
  }
  fs.rmSync(utenfor, { force: true });
});

test("Claude Codes AskUserQuestion avslås uten å spørre brukeren, med beskjed om å spørre i svaret", async () => {
  const input = { questions: [{ question: "Hvilken mal?", header: "Mal", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }] };
  for (const tilgang of ["spor-forst", "full"] as const) {
    const t = lagTur(tilgang, true);
    assert.deepEqual(await vurderInternGodkjenning({ okt: t.okt.id, navn: "AskUserQuestion", input }, t.tur), { godkjent: false, melding: STILL_SPORSMALET_I_SVARET });
    assert.deepEqual(t.spurt, [], "brukeren får ikke «Bruke verktøyet AskUserQuestion. Tillate?»");
    assert.deepEqual(t.hendelser, []);
  }
  assert.match(STILL_SPORSMALET_I_SVARET, /Still spørsmålet i svaret ditt/);
  // Et koblingsverktøy med samme navn behandles som andre koblingsverktøy (ikke denne regelen).
  const k = lagTur("spor-forst", false);
  const r = await vurderInternGodkjenning({ okt: k.okt.id, navn: "AskUserQuestion", input, kobling: true }, k.tur);
  assert.notEqual(r.melding, STILL_SPORSMALET_I_SVARET);
});

/* ---------- Ende til ende: «leiv kjor» med en falsk Claude Code ---------- */

oppdaterKonfig((k) => {
  k.oppsettFullfort = true;
  k.modeller = [{ id: "cc", navn: "Claude (abonnement)", type: "claude-code" }];
  k.standardModell = "cc";
  k.arbeidsmappe = h.arbeid;
});

/** Kjører «leiv kjor» og svarer `svar` når Leiv spør (null: terminalen tar ikke imot svar). */
function kjor(fil: string, svar: string | null, ekstra: string[] = [], tur: Record<string, unknown> = {}): Promise<{ kode: number | null; ut: string }> {
  settTilstand(h, { tur: { fil, innhold: "Hei fra Claude\n", ...tur } });
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--import", "tsx", CLI, "kjor", `Lag ${fil}`, "--modell", "cc", "--mappe", h.arbeid, ...ekstra], {
      env: { ...process.env, NO_COLOR: "1", MCP_TOOL_TIMEOUT: "60000", CLAUDE_AUTO_BACKGROUND_TASKS: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let ut = "";
    let svart = false;
    if (svar === null) p.stdin.end();
    p.stdout.on("data", (d: Buffer) => {
      ut += d.toString("utf8");
      // Svaret skrives først når spørsmålet er stilt (readline mister ellers en linje som kom før spørsmålet).
      if (svar !== null && !svart && ut.includes("Tillate? [j/N]")) {
        svart = true;
        p.stdin.end(`${svar}\n`);
      }
    });
    p.stderr.on("data", (d: Buffer) => (ut += d.toString("utf8")));
    const stopp = setTimeout(() => p.kill(), 60_000);
    p.on("close", (kode) => {
      clearTimeout(stopp);
      resolve({ kode, ut });
    });
  });
}

test("leiv kjor i «Spør først»: Claude Code spør i terminalen, og «j» lagrer filen", { skip: UTEN_SH, timeout: 90_000 }, async () => {
  tomLogg(h);
  const r = await kjor("ja.txt", "j");
  assert.equal(r.kode, 0, r.ut);
  assert.match(r.ut, /\? Opprette filen .*ja\.txt\. Tillate\? \[j\/N\]/);
  assert.equal(fs.readFileSync(path.join(h.arbeid, "ja.txt"), "utf8"), "Hei fra Claude\n");
  assert.match(r.ut, /Filen er lagret\./);
  assert.doesNotMatch(r.ut, /Kunne ikke nå Leiv/);
  // Grensen for MCP-verktøy er 15 minutter, også når miljøet har 60 s, og Leivs server har sin egen grense.
  const tur = lesLogg(h).find((k) => k.hendelse === "tur");
  assert.ok(tur, JSON.stringify(lesLogg(h)));
  assert.equal(tur.miljo.MCP_TOOL_TIMEOUT, "900000");
  // Og Claude Code flytter ikke kallet til bakgrunnen etter to minutter, selv om miljøet ber om det.
  assert.equal(tur.miljo.CLAUDE_AUTO_BACKGROUND_TASKS, undefined);
  assert.equal(tur.miljo.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, "0");
  assert.equal(tur.leiv.timeout, 900_000);
  assert.match(tur.leiv.LEIV_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(tur.leiv.harToken, true);
});

test("leiv kjor i «Spør først»: «n» avslår, og filen lagres ikke", { skip: UTEN_SH, timeout: 90_000 }, async () => {
  const r = await kjor("nei.txt", "n");
  assert.equal(r.kode, 0, r.ut);
  assert.ok(!fs.existsSync(path.join(h.arbeid, "nei.txt")));
  assert.match(r.ut, /Brukeren avslo handlingen i Leiv/);
  assert.match(r.ut, /Jeg fikk ikke lov til å lagre filen\./);
});

test("leiv kjor uten svar fra terminalen: handlingen avslås, med en forklaring på norsk", { skip: UTEN_SH, timeout: 90_000 }, async () => {
  const r = await kjor("ingen.txt", null);
  assert.equal(r.kode, 0, r.ut);
  assert.ok(!fs.existsSync(path.join(h.arbeid, "ingen.txt")));
  assert.match(r.ut, /Avslått: Opprette filen .*ingen\.txt\. Leiv kan ikke spørre deg her, fordi terminalen ikke tar imot svar\./);
  assert.match(r.ut, /bruk --full hvis agenten skal få endre filer i mappen uten å spørre/);
});

test("leiv kjor: spørsmålet viser styretegn i et filnavn som koder, så terminalen viser det som blir gjort", { skip: UTEN_SH, timeout: 90_000 }, async () => {
  // Vognretur og ESC [2K (slett linjen) i navnet står som ⟨CR⟩⟨U+001B⟩ (src/terminaltekst.ts), så terminalen ikke kan skjule
  // en del av spørsmålet.
  const fil = "ola\r\x1b[2Krapport.txt";
  const r = await kjor(fil, "n");
  assert.equal(r.kode, 0, r.ut);
  assert.ok(r.ut.includes("ola⟨CR⟩⟨U+001B⟩[2Krapport.txt."), r.ut);
  assert.match(r.ut, /Tillate\? \[j\/N\]/);
  assert.match(r.ut, /Teksten har tegn som vanligvis ikke synes/);
  // Fargekodene Leiv selv skriver (ESC [ … m), er de eneste styretegnene i terminalen.
  assert.doesNotMatch(r.ut.replace(/\x1b\[[0-9;]*m/g, ""), /[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
  assert.ok(!fs.existsSync(path.join(h.arbeid, fil)), "avslått: filen lagres ikke");
});

test("leiv kjor i «Spør først»: AskUserQuestion er sperret, og spørsmålet kommer i svaret uten godkjenning", { skip: UTEN_SH, timeout: 90_000 }, async () => {
  tomLogg(h);
  const r = await kjor("sporsmal.txt", "j", [], { sporsmal: "Hvilken mal skal jeg bruke?" });
  assert.equal(r.kode, 0, r.ut);
  assert.doesNotMatch(r.ut, /Tillate\?/, "brukeren blir ikke spurt om å godkjenne verktøyet");
  assert.doesNotMatch(r.ut, /Bruke verktøyet AskUserQuestion/);
  assert.match(r.ut, /Hvilken mal skal jeg bruke\?\n- A: Det første\n- B: Det andre/);
  const sporsmal = lesLogg(h).find((k) => k.hendelse === "sporsmal");
  assert.ok(sporsmal, JSON.stringify(lesLogg(h)));
  assert.equal(sporsmal.sperret, true, "Claude Code får --disallowedTools AskUserQuestion");
});

test("kortet får id-en til kallet fra Claude Code (tool_use_id), så grensesnittet viser det ved det samme steget", async () => {
  const t = lagTur();
  const tjeneste = await startGodkjenningstjeneste(() => t.tur);
  const p = spawn(process.execPath, ["--import", "tsx", CLI, "mcp"], {
    env: { ...process.env, LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token, LEIV_OKT: t.okt.id, LEIV_ARBEIDSMAPPE: h.arbeid },
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    let ut = "";
    const svar = new Promise<void>((resolve) =>
      p.stdout.on("data", (d: Buffer) => {
        ut += d.toString("utf8");
        if (ut.includes('"id":2')) resolve();
      }),
    );
    const input = { file_path: path.join(h.arbeid, "kall.txt"), content: "x" };
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "godkjenn", arguments: { tool_name: "Write", input, tool_use_id: "toolu_01Abc" } } })}\n`);
    await svar;
    const spm = t.hendelser.find((e) => e.type === "godkjenning");
    assert.ok(spm && spm.type === "godkjenning");
    assert.equal(spm.kallId, "toolu_01Abc");
  } finally {
    p.kill();
    await tjeneste.lukk();
  }
  // Bare en id med vanlige tegn følger med kortet.
  const u = lagTur();
  await vurderInternGodkjenning({ okt: u.okt.id, navn: "Write", input: { file_path: path.join(h.arbeid, "u.txt"), content: "x" }, kallId: "a‮b" }, u.tur);
  const uSpm = u.hendelser.find((e) => e.type === "godkjenning");
  assert.ok(uSpm && uSpm.type === "godkjenning" && !("kallId" in uSpm));
});
