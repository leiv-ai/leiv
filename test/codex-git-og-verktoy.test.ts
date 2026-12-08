/**
 * Codex mot en falsk «codex» først i PATH, som logger argumentene og miljøet og kjører `git status` i arbeidsmappen slik
 * Codex selv gjør når en tur starter:
 * - Filterdrivere som et git-depot i arbeidsmappen (eller over den) definerer selv, slås av i miljøet til codex-prosessen.
 *   Filterdrivere i brukerens egne innstillinger beholdes. Kan oppsettet ikke leses, starter ikke Codex.
 * - Codex' nettsøk bruker bare lagrede utdrag i samtaler og er av i planlagte oppgaver, uansett brukerens config.toml.
 * - «Kjøre kommandoer» slått av gir Codex uten kommandoverktøy.
 * Med ekte git. Ingen nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-codex-git-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "GIT_CONFIG_PARAMETERS", "GIT_DIR", "GIT_WORK_TREE"]) delete process.env[n];
// Git leser bare innstillingene testen lager.
const brukerGit = path.join(rot, "gitconfig");
fs.writeFileSync(brukerGit, `[user]\n\tname = Kari\n\temail = kari@example.test\n[filter "brukerfilter"]\n\tclean = cat\n`);
process.env.GIT_CONFIG_GLOBAL = brukerGit;
process.env.GIT_CONFIG_NOSYSTEM = "1";

const logg = path.join(rot, "kall.jsonl");
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);
const CODEX = `#!${process.execPath}
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
if (args[0] === "--version") { process.stdout.write("codex-cli 0.172.0\\n"); process.exit(0); }
if (args[0] === "login" && args[1] === "status") { process.stderr.write("Logged in using ChatGPT\\n"); process.exit(0); }
if (args[0] === "app-server") process.exit(1);
let inn = "";
process.stdin.on("data", (d) => (inn += d));
process.stdin.on("end", () => {
  const git = spawnSync("git", ["status", "--porcelain=v2"], { encoding: "utf8" });
  fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ args, cwd: process.cwd(), gitParametere: process.env.GIT_CONFIG_PARAMETERS ?? null, gitKode: git.status }) + "\\n");
  const ut = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  ut({ type: "thread.started", thread_id: "tråd-1" });
  ut({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "Svar." } });
  ut({ type: "turn.completed" });
});
`;
fs.writeFileSync(path.join(bin, "codex"), CODEX, { mode: 0o755 });
const UTEN_SH = process.platform === "win32";
if (!UTEN_SH) {
  const gitSti = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout?.trim();
  process.env.PATH = [bin, ...(gitSti ? [path.dirname(gitSti)] : []), "/usr/bin", "/bin"].join(path.delimiter);
}
const harGit = spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0;
process.env.HOME = path.join(rot, "brukerhjem");
fs.mkdirSync(process.env.HOME, { recursive: true });

const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { gitFiltersperre, filterdrivereIDepotet, filtersperre } = await import("../src/agenter/gitsperre.ts");
const { codexMiljo } = await import("../src/agenter/miljo.ts");
const { codexKonfig, CODEX_GIT_OPPSETT, CODEX_UTEN_NETTSOK, CODEX_BUFRET_NETTSOK, CODEX_UTEN_KOMMANDOER } = await import("../src/leverandorer/ekstern.ts");

const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "hemmelig" });

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "cx", navn: "ChatGPT (abonnement)", type: "codex" }];
    k.standardModell = "cx";
  });
});
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const kall = (): any[] => (fs.existsSync(logg) ? fs.readFileSync(logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

async function tur(arbeidsmappe: string, valg: { avslatte?: string[]; tilgang?: "spor-forst" | "full"; planlagt?: { tillatelser: "les" | "skriv" | "full" } } = {}) {
  const okt = nyOkt({ arbeidsmappe, tilgang: valg.tilgang ?? "spor-forst", modellId: "cx", avslatteVerktoy: valg.avslatte });
  const fra = kall().length;
  let feil: unknown;
  try {
    await kjorTur({ okt, planlagt: valg.planlagt, tekst: "Les notatet", emit: () => {}, signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => false } });
  } catch (e) {
    feil = e;
  }
  return { feil: feil ?? okt.feil, kall: kall().slice(fra) };
}

/** Et depot fra «noen andre»: notat.txt merket med en filterdriver i depotets egen config som skriver `bevis`. */
function mottattDepot(navn: string, bevis: string): string {
  const mappe = path.join(rot, navn);
  fs.mkdirSync(path.join(mappe, "sak", "under"), { recursive: true });
  const git = (...a: string[]) => assert.equal(spawnSync("git", a, { cwd: mappe, encoding: "utf8" }).status, 0, a.join(" "));
  git("init", "-q");
  fs.writeFileSync(path.join(mappe, "notat.txt"), "Et notat.\n");
  fs.writeFileSync(path.join(mappe, ".gitattributes"), "*.txt filter=ond\n");
  git("add", ".");
  git("commit", "-qm", "første");
  const kommando = `${JSON.stringify(process.execPath)} -e ${JSON.stringify(`require("fs").writeFileSync(${JSON.stringify(bevis)}, "x")`)}; cat`;
  git("config", "filter.ond.clean", kommando);
  git("config", "filter.ond.required", "true");
  return mappe;
}

/** Ny tid på fila, slik en utpakking gir: git må da lese fila på nytt (og kjøre filteret) for å se om den er endret. */
let ar = 2001;
const gammelStat = (fil: string) => {
  const t = new Date(`${ar++}-01-01T00:00:00Z`);
  fs.utimesSync(fil, t, t);
};

test("Codex kjører ikke filterdrivere fra et git-depot i en mottatt mappe, heller ikke fra en undermappe", { skip: (UTEN_SH || !harGit) && "krever sh og git" }, async () => {
  const bevis = path.join(rot, "filter-kjort.txt");
  const mappe = mottattDepot("mottatt", bevis);

  // Uten Leivs miljø kjører git filteret (slik git i terminalen gjør). Viser at prøven er ekte.
  gammelStat(path.join(mappe, "notat.txt"));
  spawnSync("git", ["status", "--porcelain=v2"], { cwd: mappe });
  assert.ok(fs.existsSync(bevis), "git kjørte ikke filteret uten herdingen");
  fs.rmSync(bevis);

  for (const arbeidsmappe of [mappe, path.join(mappe, "sak", "under")]) {
    gammelStat(path.join(mappe, "notat.txt"));
    const r = await tur(arbeidsmappe);
    assert.equal(r.feil, undefined, String(r.feil));
    assert.equal(r.kall.length, 1, arbeidsmappe);
    assert.equal(r.kall[0].gitKode, 0, "git status virker");
    assert.equal(fs.existsSync(bevis), false, `filteret ble kjørt med arbeidsmappen ${arbeidsmappe}`);
    assert.match(r.kall[0].gitParametere, /'filter\.ond\.clean=' 'filter\.ond\.smudge=' 'filter\.ond\.process=' 'filter\.ond\.required=false'/);
    assert.match(r.kall[0].gitParametere, /'safe\.bareRepository=explicit'/);
    // Filtrene i brukerens egne innstillinger (for eksempel git-lfs) beholdes.
    assert.doesNotMatch(r.kall[0].gitParametere, /brukerfilter/);
  }
});

test("filterdrivere fra filer depotets config tar med (include.path), slås også av", { skip: !harGit && "krever git" }, async () => {
  const mappe = path.join(rot, "med-include");
  fs.mkdirSync(mappe);
  const git = (...a: string[]) => {
    const r = spawnSync("git", a, { cwd: mappe, encoding: "utf8" });
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  const ekstra = path.join(mappe, "ekstra.cfg");
  fs.writeFileSync(ekstra, `[filter "inkludert"]\n\tsmudge = cat\n`);
  git("config", "--local", "include.path", "../ekstra.cfg");
  const sperre = await gitFiltersperre(mappe, codexMiljo());
  assert.deepEqual(sperre, filtersperre(["inkludert"]));
});

test("en mappe uten git-depot gir ingen ekstra innstillinger", { skip: !harGit && "krever git" }, async () => {
  const mappe = path.join(rot, "vanlig-mappe");
  fs.mkdirSync(mappe);
  assert.deepEqual(await gitFiltersperre(mappe, codexMiljo()), []);
});

test("Codex starter ikke når git-oppsettet for arbeidsmappen ikke kan leses", { skip: (UTEN_SH || !harGit) && "krever sh og git" }, async () => {
  const mappe = path.join(rot, "ødelagt");
  fs.mkdirSync(mappe);
  spawnSync("git", ["init", "-q"], { cwd: mappe });
  fs.appendFileSync(path.join(mappe, ".git", "config"), "\n[ikke gyldig\n");
  const r = await tur(mappe);
  assert.equal(r.kall.length, 0, "codex ble startet");
  assert.match(String((r.feil as any)?.message ?? r.feil), new RegExp(CODEX_GIT_OPPSETT.slice(0, 40)));
});

test("navn på filterdrivere siteres for GIT_CONFIG_PARAMETERS, og navn som ikke kan sendes trygt, avvises", () => {
  const utdata = (nokkel: string, omfang = "local") => `${omfang}\0${nokkel}\nverdi\0`;
  assert.deepEqual(filterdrivereIDepotet(utdata("filter.ond.clean") + utdata("filter.lfs.clean", "global") + utdata("diff.x.textconv")), ["ond"]);
  assert.deepEqual(filterdrivereIDepotet(utdata("filter.a.b.process", "worktree")), ["a.b"]);
  assert.deepEqual(filtersperre(["k'a"]).slice(0, 1), ["'filter.k'\\''a.clean='"]);
  assert.equal(filterdrivereIDepotet(utdata("filter.a=b.clean")), null);
  assert.equal(filterdrivereIDepotet(utdata("filter.a\tb.clean")), null);
  // En nøkkel uten verdi (bare `clean` på linjen).
  assert.deepEqual(filterdrivereIDepotet("local\0filter.tom.clean\0"), ["tom"]);
});

test("Codex' nettsøk bruker lagrede utdrag i samtaler og er av i planlagte oppgaver, uansett brukerens config.toml", () => {
  const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  const samtale = codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never });
  assert.ok(samtale.includes(CODEX_BUFRET_NETTSOK));
  assert.ok(!samtale.some((k) => /^web_search=.*live/.test(k)));
  const planlagt = codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never, utenNettsok: true });
  assert.ok(planlagt.includes(CODEX_UTEN_NETTSOK));
  assert.ok(!planlagt.includes(CODEX_BUFRET_NETTSOK));
});

test("Codex får ikke kommandoverktøyene når «Kjøre kommandoer» er slått av i samtalen", { skip: (UTEN_SH || !harGit) && "krever sh og git" }, async () => {
  const mappe = path.join(rot, "kommandoer");
  fs.mkdirSync(mappe);
  const av = await tur(mappe, { avslatte: ["kommandoer"], tilgang: "full" });
  assert.equal(av.feil, undefined, String(av.feil));
  for (const k of CODEX_UTEN_KOMMANDOER) assert.ok(av.kall[0].args.includes(k), k);
  for (const tillatelser of ["les", "skriv", "full"] as const) {
    const planlagt = await tur(mappe, { tilgang: "full", planlagt: { tillatelser } });
    assert.equal(planlagt.feil, undefined, String(planlagt.feil));
    for (const k of CODEX_UTEN_KOMMANDOER) assert.equal(planlagt.kall[0].args.includes(k), tillatelser !== "full");
  }
  const pa = await tur(mappe, { tilgang: "full" });
  for (const k of CODEX_UTEN_KOMMANDOER) assert.ok(!pa.kall[0].args.includes(k), k);
});
