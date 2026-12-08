/**
 * `les_fil` for Claude Code og Codex: verktøyet står i Leivs MCP-server (NORSKE) som et
 * leseverktøy, Claude Code får bruke det uten å spørre (MCP_VERKTOY), og MCP_TILLEGG sier at Word- og Excel-filer leses
 * med det. Uten `les_fil` leser Claude Code og Codex .docx og .xlsx som XML.
 *
 * Casemappene lages med `lagLaermappe` fra de ekte casene i kurs/caser (case 02 og 08-fu), i en midlertidig mappe med
 * eget HOME og LEIV_HJEM. Stien har mellomrom og «æ», som hos brukeren («~/Leiv/Lær/Case 02 Rydd i prosjektmappen»).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
const CLI = path.join(REPO, "src", "cli.ts");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-caser-les-fil-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(rot, "Leiv"));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_PAKKEROT;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UNIX = process.platform !== "win32";

const { VERKTOY, VERKTOYGRUPPER } = await import("../src/agent/verktoy.ts");
const { claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { MCP_TILLEGG } = await import("../src/agent/systemprompt.ts");
const { lagLaermappe, casemappe } = await import("../src/kurscaser.ts");

const CASE_02 = "02-rydd-i-prosjektmappen";
const CASE_08 = "08-fu-kritisk-fagfelle";
lagLaermappe({ forelder: path.join(rot, "Leiv"), caser: [CASE_02, CASE_08] });
const mappe02 = casemappe(CASE_02)!;
const mappe08 = casemappe(CASE_08)!;

/* ---------- En liten MCP-klient mot `leiv mcp` over stdio ---------- */

interface Mcpsvar {
  result?: { content?: { type: string; text?: string }[]; isError?: boolean; tools?: any[] };
  error?: { message: string };
}

class Mcp {
  private p: ChildProcessWithoutNullStreams;
  private buffer = "";
  private neste = 1;
  private ventende = new Map<number, (s: Mcpsvar) => void>();
  stderr = "";

  constructor(arbeidsmappe: string) {
    const env: NodeJS.ProcessEnv = { ...process.env, LEIV_HJEM: hjem, LEIV_ARBEIDSMAPPE: arbeidsmappe };
    for (const k of ["LEIV_URL", "LEIV_TOKEN", "LEIV_OKT", "LEIV_PLANLAGT"]) delete env[k];
    this.p = spawn(process.execPath, ["--import", "tsx", CLI, "mcp"], { cwd: REPO, env, stdio: ["pipe", "pipe", "pipe"] });
    this.p.stderr.on("data", (d: Buffer) => (this.stderr += d.toString("utf8")));
    this.p.stdout.on("data", (d: Buffer) => {
      this.buffer += d.toString("utf8");
      let i: number;
      while ((i = this.buffer.indexOf("\n")) >= 0) {
        const linje = this.buffer.slice(0, i).trim();
        this.buffer = this.buffer.slice(i + 1);
        if (!linje) continue;
        const m = JSON.parse(linje) as Mcpsvar & { id: number };
        this.ventende.get(m.id)?.(m);
        this.ventende.delete(m.id);
      }
    });
  }

  kall(method: string, params: unknown = {}, tidsgrense = 60_000): Promise<Mcpsvar> {
    const id = this.neste++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Ingen svar på ${method} innen ${tidsgrense} ms.\n${this.stderr}`)), tidsgrense);
      this.ventende.set(id, (s) => {
        clearTimeout(t);
        resolve(s);
      });
      this.p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  /** Teksten i svaret og om det er en feil. */
  async lesFil(sti: string): Promise<{ tekst: string; feil: boolean }> {
    const s = await this.kall("tools/call", { name: "les_fil", arguments: { sti } });
    assert.equal(s.error, undefined, JSON.stringify(s.error));
    return { tekst: s.result!.content!.map((c) => c.text ?? "").join("\n"), feil: s.result!.isError === true };
  }

  stopp(): void {
    this.p.stdin.end();
    this.p.kill();
  }
}

/* ---------- Listene og instruksen ---------- */

test("les_fil står i MCP_VERKTOY: Claude Code bruker mcp__leiv__les_fil uten å spørre, også når andre grupper er slått av", () => {
  assert.ok(claudeVerktoyregler([]).tillatt.includes("mcp__leiv__les_fil"));
  const avslatt = claudeVerktoyregler(VERKTOYGRUPPER.map((g) => g.id));
  assert.ok(avslatt.tillatt.includes("mcp__leiv__les_fil"), "filer-les kan ikke slås av");
  assert.ok(!avslatt.nektet.includes("mcp__leiv__les_fil"));
  const gruppe = VERKTOYGRUPPER.find((g) => g.id === "filer-les")!;
  assert.ok(gruppe.fast && gruppe.verktoy.includes("les_fil"));
  assert.ok(VERKTOY.some((v) => v.navn === "les_fil"));

  // I planlagte oppgaver sjekkes stien som for de andre leseverktøyene (FILLESING).
  const valg = { tillatelser: "les" as const, arbeidsmappe: mappe02 };
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__les_fil", { sti: "kilde/budsjett-fagdag.xlsx" }, valg).utfall, "fri");
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__les_fil", { sti: "../Case 08 Kritisk fagfelle/kilde/kapittel-2-utkast.docx" }, valg).utfall, "nekt");
});

test("MCP_TILLEGG: les_fil og list_mappe sist i listen, og setningen om Word og Excel rett etter setningen om egne verktøy", () => {
  assert.ok(MCP_TILLEGG.includes("`list_ferdigheter`, `forhandsvis_fil`, `les_fil`, `sok_i_filer` og `list_mappe`."));
  assert.ok(
    MCP_TILLEGG.includes(
      "Bruk filverktøyene til å lese. I Claude Code bruker du Leivs `kjor_kommando` hvis oppgaven krever en kommando. Kommandoene kjører i en avgrenset arbeidsmappe uten nett. Word- og Excel-filer (.docx og .xlsx) leser du med `les_fil`. Hva en mappe inneholder, ser du med `list_mappe`. Lag og endre filer med filverktøyene dine",
    ),
  );
  assert.equal(MCP_TILLEGG.split("les_fil").length - 1, 2, "les_fil nevnes to ganger");
  assert.equal(MCP_TILLEGG.split("list_mappe").length - 1, 2, "list_mappe nevnes to ganger");
});

/* ---------- MCP-serveren ---------- */

test("MCP: tools/list har les_fil med annotasjonene for et leseverktøy", { timeout: 90_000 }, async () => {
  const mcp = new Mcp(mappe02);
  try {
    await mcp.kall("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    const liste = await mcp.kall("tools/list");
    const v = liste.result!.tools!.find((t) => t.name === "les_fil");
    assert.ok(v, liste.result!.tools!.map((t) => t.name).join(", "));
    assert.deepEqual(v.annotations, { readOnlyHint: true, openWorldHint: false });
    assert.deepEqual(v.inputSchema.required, ["sti"]);
    const liste_ = liste.result!.tools!.find((t) => t.name === "list_mappe");
    assert.deepEqual(liste_?.annotations, { readOnlyHint: true, openWorldHint: false });
    const sok = liste.result!.tools!.find((t) => t.name === "sok_i_filer");
    assert.deepEqual(sok?.annotations, { readOnlyHint: true, openWorldHint: false });
    for (const n of ["skriv_fil", "rediger_fil", "kjor_kommando"]) {
      assert.ok(!liste.result!.tools!.some((t) => t.name === n), n);
    }
  } finally {
    mcp.stopp();
  }
});

test("MCP: les_fil gir teksten i .docx og verdiene i .xlsx i casemappen, ikke XML", { timeout: 90_000 }, async () => {
  assert.match(mappe02, /Lær[\\/]Case 02 Rydd i prosjektmappen$/);
  const mcp = new Mcp(mappe02);
  try {
    const xlsx = await mcp.lesFil("kilde/budsjett-fagdag.xlsx");
    assert.equal(xlsx.feil, false, xlsx.tekst);
    for (const verdi of ["Post", "Beløp", "Mat og drikke", "7500", "Sum", "18000"]) assert.ok(xlsx.tekst.includes(verdi), `${verdi}\n${xlsx.tekst}`);
    assert.match(xlsx.tekst, /Mat og drikke\t7500/);

    const docx = await mcp.lesFil("kilde/program-fagdag.docx");
    assert.equal(docx.feil, false, docx.tekst);
    assert.ok(docx.tekst.includes("Fagdag: Søvn og skolestart"), docx.tekst);
    assert.ok(docx.tekst.includes("Påmeldingsfristen er 15. februar 2027."), docx.tekst);

    for (const t of [xlsx.tekst, docx.tekst]) assert.doesNotMatch(t, /<\/?(?:w|x|a):|<\?xml|PK\u0003\u0004/);
  } finally {
    mcp.stopp();
  }

  const fu = new Mcp(mappe08);
  try {
    const kapittel = await fu.lesFil("kilde/kapittel-2-utkast.docx");
    assert.equal(kapittel.feil, false, kapittel.tekst);
    assert.ok(kapittel.tekst.includes("Kapittel 2 Bakgrunn"), kapittel.tekst);
    assert.ok(kapittel.tekst.includes("Bakke mfl. (2023), som undersøkte 1 204 elever"), kapittel.tekst);
    assert.doesNotMatch(kapittel.tekst, /<w:|<\?xml/);
  } finally {
    fu.stopp();
  }
});

test("MCP: les_fil gir en feil for stier utenfor casemappen og for sperrede filer, og leser ikke de andre casene", { timeout: 90_000 }, async () => {
  fs.writeFileSync(path.join(rot, "hemmelig.txt"), "HEMMELIG-UTENFOR\n");
  fs.writeFileSync(path.join(mappe02, ".env"), "NOKKEL=HEMMELIG-ENV\n");
  if (UNIX) fs.symlinkSync(path.join(rot, "hemmelig.txt"), path.join(mappe02, "kilde", "snarvei.txt"));
  const mcp = new Mcp(mappe02);
  try {
    const forsok: [string, RegExp][] = [
      ["../Case 08 Kritisk fagfelle/kilde/kapittel-2-utkast.docx", /utenfor arbeidsmappen/],
      [path.join(mappe08, "kilde", "kapittel-2-utkast.docx"), /utenfor arbeidsmappen/],
      ["../../../hemmelig.txt", /utenfor arbeidsmappen/],
      [path.join(rot, "hemmelig.txt"), /utenfor arbeidsmappen/],
      [path.join(hjem, "kursvalg.json"), /utenfor arbeidsmappen/],
      [".env", /passord eller nøkler/],
      ...(UNIX ? ([["kilde/snarvei.txt", /utenfor arbeidsmappen/]] as [string, RegExp][]) : []),
    ];
    for (const [sti, monster] of forsok) {
      const r = await mcp.lesFil(sti);
      assert.equal(r.feil, true, `${sti}: ${r.tekst}`);
      assert.match(r.tekst, monster, sti);
      assert.doesNotMatch(r.tekst, /HEMMELIG|Kapittel 2 Bakgrunn|laermappe/, sti);
    }
    // Innenfor går det fortsatt.
    assert.equal((await mcp.lesFil("LESMEG.md")).feil, false);
  } finally {
    mcp.stopp();
  }
});

test("MCP: les_fil godtar file_path og path som sti, og gir en norsk feil uten sti eller med en mappe, ikke «EISDIR»", { timeout: 90_000 }, async () => {
  // Claude Code laster MCP-skjemaet først når verktøyet brukes, og gjetter `file_path` (som i Read). Derfor godtar
  // les_fil begge navnene, og en mappe gir en norsk feil i stedet for «EISDIR: illegal operation on a directory, read».
  // Stien kontrolleres som før.
  fs.writeFileSync(path.join(rot, "hemmelig-2.txt"), "HEMMELIG-UTENFOR\n");
  const mcp = new Mcp(mappe02);
  const kall = async (args: Record<string, unknown>) => {
    const s = await mcp.kall("tools/call", { name: "les_fil", arguments: args });
    return { tekst: s.result!.content!.map((c) => c.text ?? "").join("\n"), feil: s.result!.isError === true };
  };
  try {
    for (const args of [{ file_path: path.join(mappe02, "kilde", "budsjett-fagdag.xlsx") }, { path: "kilde/budsjett-fagdag.xlsx" }, { sti: "", file_path: "kilde/budsjett-fagdag.xlsx" }]) {
      const r = await kall(args);
      assert.equal(r.feil, false, `${JSON.stringify(args)}: ${r.tekst}`);
      assert.match(r.tekst, /Mat og drikke\t7500/);
    }
    // sti vinner når den finnes.
    assert.match((await kall({ sti: "LESMEG.md", file_path: "kilde/budsjett-fagdag.xlsx" })).tekst, /Rydd i prosjektmappen/);
    for (const args of [{ file_path: path.join(rot, "hemmelig-2.txt") }, { path: "../../hemmelig-2.txt" }]) {
      const r = await kall(args);
      assert.equal(r.feil, true, JSON.stringify(args));
      assert.match(r.tekst, /utenfor arbeidsmappen/);
      assert.doesNotMatch(r.tekst, /HEMMELIG/);
    }
    const feil: [Record<string, unknown>, RegExp][] = [
      [{}, /^Oppgi stien til filen \(sti\)\.$/],
      [{ sti: "  " }, /^Oppgi stien til filen \(sti\)\.$/],
      [{ file_path: 42 }, /^Oppgi stien til filen \(sti\)\.$/],
      [{ sti: "kilde" }, /^«kilde» er en mappe\. Oppgi stien til en fil, eller se hva mappen inneholder, med list_mappe\.$/],
      [{ file_path: "." }, /^«\.» er en mappe\. Oppgi stien til en fil, eller se hva mappen inneholder, med list_mappe\.$/],
    ];
    for (const [args, monster] of feil) {
      const r = await kall(args);
      assert.equal(r.feil, true, JSON.stringify(args));
      assert.match(r.tekst, monster, JSON.stringify(args));
      assert.doesNotMatch(r.tekst, /EISDIR|illegal/);
    }
  } finally {
    mcp.stopp();
  }
});

/* ---------- list_mappe og sprakvask ---------- */

test("list_mappe står i MCP_VERKTOY og i MCP-serveren: Claude Code ser mappen uten en kommando, også i en planlagt oppgave", { timeout: 90_000 }, async () => {
  // K2, case 10: en planlagt oppgave med Claude Code fikk ikke kjøre `ls` (Bash avslås), fant ikke Glob eller LS, og laget
  // derfor ingen ukeoversikt. list_mappe leser bare i arbeidsmappen, som les_fil.
  assert.ok(claudeVerktoyregler([]).tillatt.includes("mcp__leiv__list_mappe"));
  assert.ok(claudeVerktoyregler(VERKTOYGRUPPER.map((g) => g.id)).tillatt.includes("mcp__leiv__list_mappe"), "filer-les kan ikke slås av");
  const valg = { tillatelser: "skriv" as const, arbeidsmappe: mappe02 };
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__list_mappe", { sti: "kilde" }, valg).utfall, "fri");
  assert.equal(vurderPlanlagtInnebygd("mcp__leiv__list_mappe", { sti: "../Case 08 Kritisk fagfelle" }, valg).utfall, "nekt");

  fs.writeFileSync(path.join(rot, "hemmelig-3.txt"), "HEMMELIG-UTENFOR\n");
  const mcp = new Mcp(mappe02);
  const kall = async (args: Record<string, unknown>) => {
    const s = await mcp.kall("tools/call", { name: "list_mappe", arguments: args });
    return { tekst: s.result!.content!.map((c) => c.text ?? "").join("\n"), feil: s.result!.isError === true };
  };
  try {
    for (const args of [{}, { sti: "kilde" }, { path: "kilde" }, { file_path: path.join(mappe02, "kilde") }]) {
      const r = await kall(args);
      assert.equal(r.feil, false, `${JSON.stringify(args)}: ${r.tekst}`);
      assert.match(r.tekst, /budsjett-fagdag\.xlsx/, JSON.stringify(args));
    }
    for (const args of [{ sti: ".." }, { path: "../Case 08 Kritisk fagfelle" }, { file_path: rot }]) {
      const r = await kall(args);
      assert.equal(r.feil, true, JSON.stringify(args));
      assert.match(r.tekst, /utenfor arbeidsmappen/);
      assert.doesNotMatch(r.tekst, /hemmelig-3|kapittel-2-utkast|LESMEG/);
    }
  } finally {
    mcp.stopp();
  }
});

test("sprakvask uten «tekst» gir en norsk feil med feltene med én gang, og sender ingenting til Borealis", { timeout: 90_000 }, async () => {
  // K2, case 07-fu og 12-fu del 4: Claude Code sendte `query` og `text` før skjemaet var lastet. Leiv sendte da en tom
  // tekst til Borealis, ventet minutter i køen og svarte med Borealis' egen instruks.
  const mcp = new Mcp(mappe02);
  try {
    for (const args of [{}, { query: "x" }, { text: "Ifølge SSB bor det 276 650 ungdommer i Norge." }, { tekst: "   " }]) {
      const start = Date.now();
      const s = await mcp.kall("tools/call", { name: "sprakvask", arguments: args });
      const tekst = s.result!.content!.map((c) => c.text ?? "").join("\n");
      assert.equal(s.result!.isError, true, `${JSON.stringify(args)}: ${tekst}`);
      assert.match(tekst, /^Oppgi teksten som skal vaskes, i feltet «tekst»\. Målformen står i «mal» \(«bokmål» eller «nynorsk»\)\. Uten «mal» brukes brukerens målform \((bokmål|nynorsk)\)\.$/);
      assert.ok(Date.now() - start < 10_000, "svaret kom uten å vente på Ollama");
    }
  } finally {
    mcp.stopp();
  }
});

test("malformAvvik: advarer når vasken byttet målform, og ellers ikke", async () => {
  // Eksempel: Borealis 4B svarte «Vi har mottatt søknaden din og svarer innen to uker.» med mal «nynorsk».
  const { malformAvvik } = await import("../src/agent/verktoy.ts");
  assert.match(malformAvvik("Vi har mottatt søknaden din og svarer innen to uker.", "nynorsk") ?? "", /ser ut til å være på bokmål, ikke nynorsk/);
  assert.equal(malformAvvik("Vi har fått søknaden din og svarar innan to veker.", "nynorsk"), null);
  assert.equal(malformAvvik("Vi har mottatt søknaden din og svarer innen to uker.", "bokmål"), null);
  assert.match(malformAvvik("Eg veit ikkje kva ho meiner.", "bokmål") ?? "", /ser ut til å være på nynorsk, ikke bokmål/);
  // Ett enkelt ord fra den andre målformen (et sitat eller et navn) gir ingen advarsel.
  assert.equal(malformAvvik("Skolen heter «Heim skule», og vi svarar innan fredag.", "nynorsk"), null);
  assert.equal(malformAvvik("Ifølgje SSB bur det 276 650 ungdommar i Noreg.", "nynorsk"), null);
});

test("MCP: les_fil avviser en fil over grensen med en norsk feil, og en hardlenke til en fil utenfor", { timeout: 90_000 }, async () => {
  const { MAKS_LES_FIL } = await import("../src/agent/verktoy.ts");
  // En glissen fil over grensen (tar ikke plass på disken).
  const stor = path.join(mappe02, "resultat", "stor.csv");
  fs.closeSync(fs.openSync(stor, "w"));
  fs.truncateSync(stor, MAKS_LES_FIL + 1);
  fs.writeFileSync(path.join(rot, "hemmelig-4.txt"), "HEMMELIG-HARDLENKE\n");
  if (UNIX) fs.linkSync(path.join(rot, "hemmelig-4.txt"), path.join(mappe02, "resultat", "lenke.txt"));
  const mcp = new Mcp(mappe02);
  try {
    const r = await mcp.lesFil("resultat/stor.csv");
    assert.equal(r.feil, true);
    assert.match(r.tekst, /^Filen «resultat\/stor\.csv» er for stor til å leses her \(50 MB\)\. Grensen er 50 MB\.$/);
    if (UNIX) {
      const h = await mcp.lesFil("resultat/lenke.txt");
      assert.equal(h.feil, true);
      assert.match(h.tekst, /hardlenke/);
      assert.doesNotMatch(h.tekst, /HEMMELIG/);
    }
  } finally {
    mcp.stopp();
    fs.rmSync(stor, { force: true });
    fs.rmSync(path.join(mappe02, "resultat", "lenke.txt"), { force: true });
  }
});
