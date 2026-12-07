import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kommandogrense-")));
process.env.LEIV_HJEM = path.join(rot, "oppsett");
const arbeid = path.join(rot, "prosjekt");
fs.mkdirSync(arbeid);
const { utforVerktoy, sperretGrunn } = await import("../src/agent/verktoy.ts");
const { isolertSkall, sjekkKommandofiler, MAC_PROFIL } = await import("../src/agent/kommandosandkasse.ts");
const { nyOkt, hentOkt, lagreOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));
const signal = new AbortController().signal;
function kjor(mappe: string, kommando: string, planlagt = false) {
  return utforVerktoy("kjor_kommando", { kommando }, {
    arbeidsmappe: mappe, tilgang: "full", malform: "bokmål", signal, planlagt, godkjenn: async () => true,
  });
}

test("kommandoer kan arbeide i prosjektet og møter en stengt grense ved nabomappen", { skip: process.platform !== "darwin" }, async () => {
  fs.writeFileSync(path.join(arbeid, "notat.txt"), "God morgen");
  fs.writeFileSync(path.join(rot, "annet.txt"), "God kveld");
  for (const planlagt of [true, false]) {
    const lest = await kjor(arbeid, "cat notat.txt", planlagt);
    assert.match(lest.innhold, /God morgen/);
    assert.match(lest.innhold, /avslutningskode: 0/);
    const annet = await kjor(arbeid, "cat ../annet.txt", planlagt);
    assert.doesNotMatch(annet.innhold, /God kveld/);
    assert.match(annet.innhold, /avslutningskode: 1/);
  }
  assert.match((await kjor(rot, "pwd")).innhold, /egen arbeidsmappe/);
});

test("kommandoen har ingen direkte nettverkstilgang", { skip: process.platform !== "darwin" }, async () => {
  const server = net.createServer((s) => s.end());
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const adresse = server.address() as net.AddressInfo;
    const svar = await kjor(arbeid, `/usr/bin/nc -vz 127.0.0.1 ${adresse.port}`);
    assert.match(svar.innhold, /Operation not permitted|Permission denied/i);
    assert.match(svar.innhold, /avslutningskode: 1/);
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
  }
});

/** Reglene i Mac-profilen: «(allow …)» og «(deny …)» med stiene de gjelder. */
function regler(profil: string) {
  return [...profil.matchAll(/^\((allow|deny) ([^()]+?) ((?:\((?:[^()]|\([^()]*\))*\)\s*)+)\)$/gm)].map((m) => ({
    type: m[1]!,
    handlinger: m[2]!.trim().split(/\s+/),
    stier: [...m[3]!.matchAll(/\((?:subpath|literal) ("[^"]+"|\(param "[^"]+"\))\)/g)].map((s) => s[1]!.replace(/^"|"$/g, "")),
  }));
}

test("Mac-profilen: programmer fra Apple, Homebrew (Apple-brikke og Intel) og python.org kan kjøres og leses, men bare arbeidsmappen kan endres", () => {
  const alle = regler(MAC_PROFIL);
  const kjoring = alle.filter((r) => r.type === "allow" && r.handlinger.includes("process-exec"));
  assert.equal(kjoring.length, 1, MAC_PROFIL);
  assert.deepEqual(kjoring[0]!.handlinger, ["process-exec", "file-map-executable", "file-read*"]);
  assert.deepEqual(kjoring[0]!.stier, [
    "/bin", "/usr/bin", "/usr/lib", "/usr/share", "/System/Library", "/Library/Developer/CommandLineTools",
    "/opt/homebrew/bin", "/opt/homebrew/opt", "/opt/homebrew/Cellar",
    "/usr/local/bin", "/usr/local/opt", "/usr/local/Cellar", "/usr/local/lib",
    "/Library/Frameworks/Python.framework",
    '(param "ARBEID")',
  ]);
  // Skriving: bare arbeidsmappen og /dev/null.
  const skriving = alle.filter((r) => r.type === "allow" && r.handlinger.some((h) => h.startsWith("file-write")));
  assert.deepEqual(skriving.flatMap((r) => r.stier).sort(), ['(param "ARBEID")', "/dev/null"]);
  // Lesing utenom kjøremappene: bare faste filer i /dev og skallets valg, ikke hjemmemappen.
  const lesing = alle.filter((r) => r.type === "allow" && !r.handlinger.includes("process-exec") && r.handlinger.some((h) => h.startsWith("file-read")));
  assert.deepEqual(lesing.flatMap((r) => r.stier).sort(), [
    "/", "/Library", "/Library/Developer", "/Library/Frameworks", "/dev", "/dev/null", "/dev/random", "/dev/urandom", "/opt", "/opt/homebrew",
    "/private/var/select/sh", "/usr", "/usr/local",
  ]);
  // Mappene over programmappene kan bare slås opp (realpath), ikke listes eller leses.
  const oppslag = lesing.filter((r) => r.stier.includes("/Library/Frameworks"));
  assert.equal(oppslag.length, 1);
  assert.deepEqual(oppslag[0]!.handlinger, ["file-read-metadata"]);
  assert.match(MAC_PROFIL, /\(literal "\/Library\/Frameworks"\)/);
  assert.doesNotMatch(MAC_PROFIL, /\(subpath "\/(?:Library|usr|opt)"\)/);
  assert.doesNotMatch(MAC_PROFIL, /\/Users|~|HOME|network/);
  // Ingen andre regler nevner stier, så ingenting annet er åpnet.
  const medStier = alle.filter((r) => r.stier.length);
  assert.equal(medStier.length, kjoring.length + skriving.length + lesing.length);
  assert.equal((MAC_PROFIL.match(/\((?:subpath|literal|regex|prefix) /g) ?? []).length, medStier.flatMap((r) => r.stier).length);
});

test("Mac-profilen: sperrene for agentprofilene kommer etter tillatelsene og gjelder dermed også i de nye programmappene", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "kommandosandkasse.ts"), "utf8");
  assert.match(kilde, /\(deny file-read\* file-write\* \(subpath \(param "PROFIL\$\{i\}"\)\)\)/);
  assert.match(kilde, /"-p", MAC_PROFIL \+ sperrer,/);
});

const kanSandkasse = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec");
function iSandkassen(kommando: string) {
  const skall = isolertSkall(kommando, arbeid, "darwin", [path.join(rot, "oppsett")]);
  const r = spawnSync(skall.fil, skall.argumenter, { cwd: arbeid, encoding: "utf8" });
  return { kode: r.status, ut: `${r.stdout}${r.stderr}` };
}

test("på Mac kan programmer i /usr/local/bin og Python fra python.org kjøres, men mappene kan ikke endres", { skip: !kanSandkasse && "sandkassen finnes bare på macOS" }, () => {
  for (const mappe of ["/usr/local/bin", "/usr/local/lib", "/Library/Frameworks/Python.framework"].filter((m) => fs.existsSync(m))) {
    assert.equal(iSandkassen(`/bin/ls ${mappe} >/dev/null`).kode, 0, mappe);
    const proveFil = path.join(mappe, `.leiv-prove-${process.pid}`);
    const skrevet = iSandkassen(`: > ${proveFil}`);
    // Klarte kommandoen å skrive fila, fjernes den før testen feiler, så den ikke blir liggende i systemmappen.
    const finnes = fs.existsSync(proveFil);
    if (finnes) fs.rmSync(proveFil, { force: true });
    assert.notEqual(skrevet.kode, 0, `${mappe}: ${skrevet.ut}`);
    assert.equal(finnes, false, proveFil);
  }
  const python = "/Library/Frameworks/Python.framework/Versions/Current/bin/python3";
  if (fs.existsSync(python)) {
    // Python finner sin egen sti med realpath, som slår opp hver mappe over seg.
    const r = iSandkassen(`${python} -c 'print(sum(range(4)))'`);
    assert.equal(r.kode, 0, r.ut);
    assert.match(r.ut, /^6$/m);
  }
  // Hjemmemappen er fortsatt stengt.
  assert.notEqual(iSandkassen(`/bin/ls ${JSON.stringify(os.homedir())}`).kode, 0);
});

test("en mappe med nøkkelfiler eller en fil med flere navn må avgrenses", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  const env = path.join(mappe, ".env");
  fs.writeFileSync(env, "");
  await assert.rejects(sjekkKommandofiler(mappe, sperretGrunn, signal), /Leiv beskytter/);
  fs.unlinkSync(env);
  const fil = path.join(rot, "brev.txt");
  fs.writeFileSync(fil, "Ukebrev");
  fs.linkSync(fil, path.join(mappe, "brev.txt"));
  await assert.rejects(sjekkKommandofiler(mappe, sperretGrunn, signal), /flere navn/);
  for (const plattform of ["linux", "win32"] as const) {
    assert.throws(() => isolertSkall("pwd", mappe, plattform), /beskyttet arbeidsmappe/);
  }
});

test("en eldre samtale beholder meldingene og begynner med en ny leverandørøkt", () => {
  const okt = nyOkt({ tilgang: "spor-forst", arbeidsmappe: arbeid });
  delete okt.avgrensetAgentokt;
  okt.eksterne = { codex: "eldre-okt" };
  okt.eksterneInstruks = { codex: "eldre" };
  okt.meldinger.push({ rolle: "bruker", blokker: [{ type: "tekst", tekst: "God morgen" }], tid: new Date().toISOString() });
  lagreOkt(okt);
  const hentet = hentOkt(okt.id)!;
  assert.deepEqual(hentet.eksterne, {});
  assert.deepEqual(hentet.eksterneAlle, ["eldre-okt"]);
  assert.equal(hentet.eksterneInstruks, undefined);
  assert.deepEqual(hentet.meldinger, okt.meldinger);
  hentet.eksterne.codex = "ny-okt";
  lagreOkt(hentet);
  assert.equal(hentOkt(okt.id)!.eksterne.codex, "ny-okt");
});
