/**
 * Kontrollene rundt en utgivelse av skrivebordsappen (.github/workflows/skrivebordsapp.yml, se «Utgivelser» i
 * docs/utvikling.md): pakkene kontrolleres mot kjente feil på utgivelsesdagen før «signert» starter, Python-pakkene til
 * katalogkoblingene og npm i appen er med i kontrollen, en prøvekjøring avbryter ikke en utgivelse, og en utgivelse som
 * fantes fra før, blir publisert med nøyaktig filene fra kjøringen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
type Obj = Record<string, any>;
const flyt = yaml.load(les(".github/workflows/skrivebordsapp.yml")) as Obj;
const ci = yaml.load(les(".github/workflows/ci.yml")) as Obj;
const midl = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-utgivelse-"));
after(() => fs.rmSync(midl, { recursive: true, force: true }));

/* ---------- Pakkene på utgivelsesdagen ---------- */

test("utgivelsen kjører de samme pakkekontrollene som CI, og «signert» venter på dem", () => {
  const pakker = flyt.jobs.pakker as Obj;
  assert.ok(pakker, "jobben «pakker» mangler i skrivebordsapp.yml");
  assert.deepEqual(pakker.steps, ci.jobs.pakker.steps, "stegene skal være de samme som i jobben «pakker» i ci.yml");
  assert.equal(pakker.if, flyt.jobs.signert.if, "kjører for de samme utgivelsene som «signert»");
  assert.equal(pakker.environment, undefined, "ingen hemmeligheter");
  assert.ok((flyt.jobs.signert.needs as string[]).includes("pakker"), "«signert» venter på kontrollen");
  // «signert» har ingen statusfunksjon i if, så den starter bare når alle jobbene den venter på, har bestått.
  assert.doesNotMatch(String(flyt.jobs.signert.if), /always\(\)|failure\(\)|cancelled\(\)/);

  const steg = ci.jobs.pakker.steps as Obj[];
  const run = (navn: string) => String(steg.find((s) => s.name === navn)?.run ?? "");
  assert.match(run("Python-pakker for katalogkoblingene"), /^node scripts\/pythonpakker-kjente-feil\.mjs\s*$/);
  assert.match(run("npm som følger med appen"), /set -euo pipefail[\s\S]*node scripts\/npm-som-folger-med\.mjs/);
  for (const s of steg) assert.ok(!s["continue-on-error"], `${s.name ?? s.uses}: får stoppe`);
});

test("npm i appen: kjente feil med høy alvorlighet stopper, utenom pakkene bygget bytter ut", async () => {
  const { feilINpm } = await import("../scripts/npm-som-folger-med.mjs");
  const { BYTTES_I_KOPIEN } = await import("../app/kopier-npm.cjs");
  assert.deepEqual([...BYTTES_I_KOPIEN].sort(), ["@isaacs/nonrecursive-glob-match", "glob", "minimatch", "path-scurry", "tar"]);
  const feil = (navn: string, node: string, alvor = "high", direkte = true) => ({
    [navn]: { severity: alvor, nodes: [node], via: direkte ? [{ source: 1, url: `https://github.com/advisories/${navn}` }] : ["tar"] },
  });
  const rapport = (...deler: Obj[]) => ({ vulnerabilities: Object.assign({}, ...deler) });

  // Arkivleseren byttes ut i kopien til appen: bare et varsel. npm selv er med bare gjennom den.
  const tar = feilINpm(rapport(feil("tar", "node_modules/npm/node_modules/tar"), feil("npm", "node_modules/npm", "high", false)));
  assert.deepEqual(tar.stopper, []);
  assert.equal(tar.byttes.length, 1);
  // En annen pakke i npm følger med slik den er, og stopper.
  assert.deepEqual(feilINpm(rapport(feil("cacache", "node_modules/npm/node_modules/cacache", "critical"))).stopper, ["cacache (critical): https://github.com/advisories/cacache"]);
  assert.equal(feilINpm(rapport(feil("npm", "node_modules/npm"))).stopper.length, 1, "feil i npm selv stopper");
  // Middels alvorlighet og pakker utenfor npm hører til de andre kontrollene.
  assert.deepEqual(feilINpm(rapport(feil("cacache", "node_modules/npm/node_modules/cacache", "moderate"))).stopper, []);
  assert.deepEqual(feilINpm(rapport(feil("katex", "node_modules/katex"))).stopper, []);

  const kjor = (inn: string) => spawnSync(process.execPath, [path.join(REPO, "scripts/npm-som-folger-med.mjs")], { input: inn, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  assert.equal(kjor(JSON.stringify(rapport(feil("cacache", "node_modules/npm/node_modules/cacache")))).status, 1);
  assert.equal(kjor(JSON.stringify(rapport(feil("tar", "node_modules/npm/node_modules/tar")))).status, 0);
  assert.equal(kjor("ikke json").status, 1, "uten svar fra npm audit stopper kontrollen");
});

/* ---------- Python-pakkene til katalogkoblingene ---------- */

test("Python-pakker: alle låsefilene til katalogkoblingene leses, med pakkene fra PyPI", async () => {
  const { uvLaser, pakkerILas } = await import("../scripts/pythonpakker-kjente-feil.mjs");
  const laser = uvLaser();
  const mapper = fs.readdirSync(path.join(REPO, "src/koblinger/pakker")).filter((m) => fs.existsSync(path.join(REPO, "src/koblinger/pakker", m, "uv.lock")));
  assert.ok(mapper.length >= 2);
  assert.deepEqual(laser.map((l: string) => path.basename(path.dirname(l))).sort(), mapper.sort());
  for (const las of laser) {
    const tekst = fs.readFileSync(las, "utf8");
    const pakker = pakkerILas(tekst);
    const iFilen = tekst.split(/^\[\[package\]\]$/m).length - 1;
    // Alle oppføringene utenom prosjektet selv.
    assert.equal(pakker.length, iFilen - 1, las);
    const krav = /dependencies = \["([^"=]+)==([^"]+)"\]/.exec(fs.readFileSync(path.join(path.dirname(las), "pyproject.toml"), "utf8"))!;
    assert.ok(pakker.some((p: Obj) => p.navn === krav[1] && p.versjon === krav[2]), `${krav[1]} ${krav[2]} mangler`);
    assert.ok(!pakker.some((p: Obj) => p.navn.startsWith("leiv-")), "prosjektet selv er ikke med");
  }
  assert.throws(() => pakkerILas('[[package]]\nname = "x"\nversion = "1.0"\nsource = { registry = "https://eksempel.no/simple" }\n'), /ikke fra PyPI/);
});

test("Python-pakker: høy, kritisk og ukjent alvorlighet stopper, middels og lav varsler", async () => {
  const { kjenteFeil, stopper, beskriv } = await import("../scripts/pythonpakker-kjente-feil.mjs");
  const osv: Record<string, Obj> = {
    "GHSA-hoy": { id: "GHSA-hoy", aliases: ["CVE-1"], database_specific: { severity: "HIGH" } },
    "PYSEC-1": { id: "PYSEC-1", aliases: ["CVE-1"] },
    "GHSA-mid": { id: "GHSA-mid", aliases: ["CVE-2", "PYSEC-2"], database_specific: { severity: "MODERATE" } },
    "PYSEC-2": { id: "PYSEC-2", aliases: ["CVE-2"] },
    "PYSEC-3": { id: "PYSEC-3", aliases: [] },
    "GHSA-trukket": { id: "GHSA-trukket", withdrawn: "2026-01-01T00:00:00Z", database_specific: { severity: "CRITICAL" } },
    "GHSA-side2": { id: "GHSA-side2", database_specific: { severity: "CRITICAL" } },
  };
  const svar: Record<string, string[]> = { "a==1.0": ["GHSA-hoy", "PYSEC-1"], "b==2.0": ["GHSA-mid", "PYSEC-2"], "c==3.0": ["PYSEC-3"], "d==4.0": ["GHSA-trukket"], "e==5.0": [] };
  const kall: string[] = [];
  const hent = async (url: string, valg: Obj = {}) => {
    kall.push(url);
    const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
    if (url.endsWith("/querybatch")) {
      const { queries } = JSON.parse(valg.body);
      return json({ results: queries.map((q: Obj) => {
        const nokkel = `${q.package.name}==${q.version}`;
        assert.equal(q.package.ecosystem, "PyPI");
        return { vulns: (svar[nokkel] ?? []).map((id) => ({ id })), ...(nokkel === "e==5.0" ? { next_page_token: "side2" } : {}) };
      }) });
    }
    if (url.endsWith("/query")) {
      const q = JSON.parse(valg.body);
      assert.equal(q.page_token, "side2");
      return json({ vulns: [{ id: "GHSA-side2" }] });
    }
    const id = decodeURIComponent(url.split("/vulns/")[1]!);
    return json(osv[id]);
  };
  const pakker = ["a==1.0", "b==2.0", "c==3.0", "d==4.0", "e==5.0", "a==1.0"].map((s) => ({ navn: s.split("==")[0]!, versjon: s.split("==")[1]! }));
  const feil = await kjenteFeil(pakker, hent);
  const etter = Object.fromEntries(feil.map((f: Obj) => [f.navn, f]));
  // Oppføringer om den samme feilen (alias) slås sammen og får den høyeste alvorligheten som er oppgitt.
  assert.deepEqual(etter.a.ider, ["CVE-1", "GHSA-hoy", "PYSEC-1"]);
  assert.equal(etter.a.alvor, "hoy");
  assert.equal(etter.b.alvor, "middels");
  assert.equal(etter.c.alvor, "ukjent");
  assert.equal(etter.d, undefined, "feil som er trukket tilbake, telles ikke");
  assert.equal(etter.e.alvor, "kritisk", "neste side fra OSV er med");
  assert.equal(feil.length, 4);
  assert.deepEqual(feil.map((f: Obj) => stopper(f.alvor)), feil.map((f: Obj) => f.navn !== "b"));
  assert.match(beskriv(etter.a), /^a 1\.0 \(høy alvorlighet\): https:\/\/osv\.dev\/vulnerability\/CVE-1, /);
  assert.equal(kall.filter((u) => u.endsWith("/querybatch")).length, 1, "én spørring for alle pakkene");

  // Svarer ikke OSV, stopper kontrollen.
  await assert.rejects(kjenteFeil(pakker, async () => ({ ok: false, status: 503, json: async () => ({}) })), /OSV svarte 503/);
});

/* ---------- Samtidige kjøringer ---------- */

/** Regner ut et ${{ }}-uttrykk fra arbeidsflyten med de samme reglene som GitHub for operatorene som brukes her. */
function regnUt(verdi: string, ctx: Obj): string {
  return verdi.replace(/\$\{\{(.*?)\}\}/g, (_, uttrykk: string) => {
    const js = uttrykk.replace(/\b(github|inputs)\./g, "ctx.$1.");
    const svar = new Function("ctx", "contains", `return (${js});`)(ctx, (a: string, b: string) => String(a ?? "").toLowerCase().includes(String(b).toLowerCase()));
    return String(svar ?? "");
  });
}

test("en prøvekjøring avbryter ikke en utgivelse, og utgivelser avbrytes ikke av nye kjøringer", () => {
  const { group, "cancel-in-progress": avbryt } = flyt.concurrency as { group: string; "cancel-in-progress": string };
  const kjoring = (inputs: Obj | undefined, ref = "refs/heads/main", hendelse = "workflow_dispatch") => {
    const ctx = { github: { event_name: hendelse, ref, ref_name: ref.replace(/^refs\/(heads|tags)\//, "") }, inputs: inputs ?? {} };
    return { gruppe: regnUt(group, ctx), avbryter: regnUt(String(avbryt), ctx) === "true" };
  };
  const utgivelseMac = kjoring({ utgivelse: true, plattform: "Mac" });
  const utgivelseBegge = kjoring({ utgivelse: true, plattform: "Begge" });
  const prov = kjoring({ utgivelse: false, plattform: "Begge" });
  const provMac = kjoring({ utgivelse: false, plattform: "Mac" });
  const provLinux = kjoring({ utgivelse: false, plattform: "Linux" });

  assert.equal(utgivelseMac.gruppe, "skrivebordsapp-refs/heads/main-utgivelse");
  assert.equal(utgivelseBegge.gruppe, utgivelseMac.gruppe);
  for (const p of [prov, provMac, provLinux]) assert.notEqual(p.gruppe, utgivelseMac.gruppe, p.gruppe);
  assert.equal(prov.gruppe, "skrivebordsapp-refs/heads/main");
  assert.equal(provMac.gruppe, "skrivebordsapp-refs/heads/main-mac");
  assert.equal(provLinux.gruppe, "skrivebordsapp-refs/heads/main-linux");
  assert.equal(utgivelseMac.avbryter, false, "en ny utgivelse venter i stedet for å avbryte den som pågår");
  assert.equal(prov.avbryter, true, "en ny prøvekjøring erstatter en eldre");
  // Pushede tagger: uten bindestrek er det en utgivelse, med bindestrek en prøve.
  assert.equal(kjoring(undefined, "refs/tags/v1.0.0", "push").avbryter, false);
  assert.equal(kjoring(undefined, "refs/tags/v1.0.0-test1", "push").avbryter, true);
});

/* ---------- Utgivelsen blir publisert med filene fra kjøringen ---------- */

const UTEN_VERKTOY =
  process.platform === "win32" ? "utgivelsesjobben kjører på Linux" : spawnSync("bash", ["-c", "command -v jq"]).status !== 0 && "jq mangler";

/** En falsk gh som husker utgivelsen i en mappe. Bare kallene steget bruker, er med. */
const FALSK_GH = `
const fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");
const tilstand = process.env.GH_TILSTAND, fil = path.join(tilstand, "utgivelse.json");
const a = process.argv.slice(2);
fs.appendFileSync(path.join(tilstand, "logg.txt"), JSON.stringify(a) + "\\n");
const les = () => (fs.existsSync(fil) ? JSON.parse(fs.readFileSync(fil, "utf8")) : null);
const skriv = (u) => fs.writeFileSync(fil, JSON.stringify(u));
const flagg = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a[i + 1]; };
const filer = a.slice(3).filter((x) => x.startsWith("ut/"));
const hopp = (process.env.GH_HOPP_OVER || "").split(",");
const last = (u) => { for (const f of filer) { const navn = path.basename(f); if (hopp.includes(navn)) continue; u.assets = u.assets.filter((x) => x.name !== navn); u.assets.push({ name: navn, size: fs.statSync(f).size }); } };
if (a[0] === "api") {
  const u = les();
  if (u && u.tagg) { process.stdout.write(u.tagg + "\\n"); process.exit(0); }
  process.exit(1);
}
if (a[0] === "release" && a[1] === "view") {
  const u = les();
  if (!u) process.exit(1);
  const ut = JSON.stringify({ isDraft: u.utkast, assets: u.assets });
  const jq = flagg("--jq");
  process.stdout.write(jq ? execFileSync("jq", ["-r", jq], { input: ut }) : ut);
  process.exit(0);
}
if (a[0] === "release" && a[1] === "create") {
  const u = { utkast: false, assets: [], tittel: flagg("--title"), forhand: a.includes("--prerelease"), tagg: flagg("--target") };
  last(u);
  skriv(u);
  process.exit(0);
}
if (a[0] === "release" && a[1] === "upload") { const u = les(); last(u); skriv(u); process.exit(0); }
if (a[0] === "release" && a[1] === "edit") {
  const u = les();
  u.tittel = flagg("--title") ?? u.tittel;
  if (a.includes("--draft=false") && !process.env.GH_FORBLI_UTKAST) { u.utkast = false; u.tagg = u.tagg || flagg("--target"); }
  const f = a.find((x) => x.startsWith("--prerelease="));
  if (f) u.forhand = f === "--prerelease=true";
  skriv(u);
  process.exit(0);
}
process.exit(2);
`;

test("utgivelsen blir publisert med nøyaktig filene fra kjøringen, også når et utkast fantes fra før", { skip: UTEN_VERKTOY }, () => {
  const run = String((flyt.jobs.utgivelse.steps as Obj[]).find((s) => s.name === "Lag utgivelsen")!.run);
  // Med `set -u` stopper bash før 4.4 (bash 3.2 er `bash` på macOS) med «unbound variable» når en tom liste brukes som
  // "${liste[@]}". `forhand` er tom for en vanlig utgivelse, så den brukes bare som ${forhand[@]+"${forhand[@]}"}.
  assert.doesNotMatch(run, /(?<!\+)"\$\{forhand\[@\]\}"/);
  const bin = path.join(midl, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), `#!${process.execPath}\n${FALSK_GH}`, { mode: 0o755 });
  const COMMIT = "a".repeat(40);

  const kjor = (fra: Obj | null, ekstra: Obj = {}, tagg = "v0.3.0-beta.7") => {
    const mappe = fs.mkdtempSync(path.join(midl, "utgivelse-"));
    const tilstand = path.join(mappe, "tilstand");
    fs.mkdirSync(tilstand);
    fs.mkdirSync(path.join(mappe, "ut"));
    for (const [navn, innhold] of [["Leiv-mac-arm64.dmg", "arm"], ["Leiv-mac-x64.dmg", "intel"], ["Leiv-lisenser.zip", "lisenser"], ["SHA256SUMS.txt", "summer\n"], ["mac-signert.txt", "Developer ID\n"]]) {
      fs.writeFileSync(path.join(mappe, "ut", navn!), innhold!);
    }
    if (fra) fs.writeFileSync(path.join(tilstand, "utgivelse.json"), JSON.stringify(fra));
    const r = spawnSync("bash", ["-c", run], { cwd: mappe, encoding: "utf8", env: {
      ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, GH_TILSTAND: tilstand, TAGG: tagg, COMMIT, HENDELSE: "workflow_dispatch",
      ATTESTERT: "false", WINDOWS_STATUS: "", KUN_MAC: "true", GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "eksempel/leiv",
      GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1", ...ekstra,
    } });
    const u = JSON.parse(fs.readFileSync(path.join(tilstand, "utgivelse.json"), "utf8"));
    const logg = fs.readFileSync(path.join(tilstand, "logg.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    return { status: r.status, tekst: r.stdout + r.stderr, u, logg };
  };
  const navn = (u: Obj) => (u.assets as Obj[]).map((x) => x.name).sort();
  const alle = ["Leiv-lisenser.zip", "Leiv-mac-arm64.dmg", "Leiv-mac-x64.dmg", "SHA256SUMS.txt"];

  // Ny utgivelse: en betaversjon er en vanlig utgivelse med «beta» i navnet.
  const ny = kjor(null);
  assert.equal(ny.status, 0, ny.tekst);
  assert.deepEqual(navn(ny.u), alle);
  assert.equal(ny.u.tittel, "Leiv 0.3.0-beta.7");
  assert.equal(ny.u.forhand, false);

  // Et utkast fra en kjøring som stoppet under opplastingen, med en halvferdig fil og uten tagg: det blir fylt ut og publisert.
  const utkast = kjor({ utkast: true, assets: [{ name: "Leiv-mac-arm64.dmg", size: 1 }], tittel: "Leiv 0.3.0-beta.7", forhand: false, tagg: "" });
  assert.equal(utkast.status, 0, utkast.tekst);
  assert.equal(utkast.u.utkast, false);
  assert.deepEqual(navn(utkast.u), alle);
  assert.equal(utkast.u.tagg, COMMIT);
  const rediger = utkast.logg.find((k) => k[0] === "release" && k[1] === "edit")!;
  for (const del of ["--draft=false", "--prerelease=false", "--title", "Leiv 0.3.0-beta.7", "--target", COMMIT]) assert.ok(rediger.includes(del), del);

  // En prøveutgivelse forblir en forhåndsutgivelse også når den fantes fra før.
  const prove = kjor({ utkast: true, assets: [], tittel: "", forhand: false, tagg: "" }, {}, "v0.3.0-test1");
  assert.equal(prove.status, 0, prove.tekst);
  assert.equal(prove.u.forhand, true);

  // Mangler en fil etter opplastingen, eller blir utgivelsen ikke publisert, stopper jobben med en tydelig feil.
  const mangler = kjor(null, { GH_HOPP_OVER: "Leiv-lisenser.zip" });
  assert.equal(mangler.status, 1);
  assert.match(mangler.tekst, /Filene i utgivelsen v0\.3\.0-beta\.7 stemmer ikke med filene fra denne kjøringen/);
  const feilStorrelse = kjor({ utkast: false, assets: [{ name: "Leiv-gammel.dmg", size: 3 }], tittel: "", forhand: false, tagg: COMMIT });
  assert.equal(feilStorrelse.status, 1, "en fil som ikke hører til kjøringen, stopper");
  const fortsattUtkast = kjor({ utkast: true, assets: [], tittel: "", forhand: false, tagg: "" }, { GH_FORBLI_UTKAST: "1" });
  assert.equal(fortsattUtkast.status, 1);
  assert.match(fortsattUtkast.tekst, /fortsatt et utkast/);
});
