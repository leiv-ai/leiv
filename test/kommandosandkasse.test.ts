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
const { HardlenkeFeil, isolertSkall, macSkall, mapperOver, sjekkKommandofiler, vistSti, MAC_PROFIL } = await import("../src/agent/kommandosandkasse.ts");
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
  assert.match(kilde, /"-p", MAC_PROFIL \+ \[\.\.\.regler, \.\.\.sperrer\]\.join\("\\n"\),/);
  // Også med Leivs Python og den midlertidige mappen: sperrene står sist.
  const { argumenter } = macSkall("true", arbeid, ["/Users/kari/.claude"], { python: "/Users/kari/.leiv/python/3.13.18-20261201-1", tmp: "/private/var/folders/x/T/leiv-kommando-1" });
  const profil = argumenter[argumenter.indexOf("-p") + 1]!;
  const linjer = profil.trim().split("\n");
  assert.equal(linjer.at(-1), '(deny file-read* file-write* (subpath (param "PROFIL0")))');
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
  await assert.rejects(sjekkKommandofiler(mappe, sperretGrunn, signal), /«brev\.txt» i prosjektmappen har flere navn på disken/);
  await assert.rejects(sjekkKommandofiler(mappe, sperretGrunn, signal, { lenkerIMappen: true }), /«brev\.txt» i prosjektmappen har også et navn utenfor mappen/);
  for (const plattform of ["linux", "win32"] as const) {
    assert.throws(() => isolertSkall("pwd", mappe, plattform), /beskyttet arbeidsmappe/);
  }
});

/** Et gyldig, oppdiktet fødselsnummer (kontrollsifrene regnes ut) for en dato «DDMMÅÅ». */
function lagNummer(dato: string): string {
  for (let i = 100; i < 1000; i++) {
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

/** Feilen fra kontrollen (som for Leivs egne kommandoer), eller undefined når mappen godtas. */
async function hardlenkefeil(mappe: string, lenkerIMappen = true) {
  try {
    await sjekkKommandofiler(mappe, sperretGrunn, signal, { lenkerIMappen });
    return undefined;
  } catch (e) {
    assert.ok(e instanceof HardlenkeFeil, String(e));
    return e;
  }
}

test("en hardlenke til en fil utenfor arbeidsmappen stopper kommandoene, og meldingen nevner stien i mappen og hva brukeren kan gjøre", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  const utenfor = fs.mkdtempSync(path.join(rot, "utenfor-"));
  const nokkel = path.join(utenfor, "id_ed25519");
  fs.writeFileSync(nokkel, "privat nøkkel");
  fs.mkdirSync(path.join(mappe, "data"));
  fs.writeFileSync(path.join(mappe, "data", "notat.txt"), "vanlig fil");
  fs.linkSync(nokkel, path.join(mappe, "data", "kopi.txt"));
  const e = await hardlenkefeil(mappe);
  assert.ok(e);
  assert.deepEqual(e.filer, ["data/kopi.txt"]);
  assert.equal(
    e.message,
    "Filen «data/kopi.txt» i prosjektmappen har også et navn utenfor mappen (hardlenke). Kommandoer kunne da lese og endre en fil utenfor mappen, " +
      "så Leiv starter ikke kommandoer her. Erstatt hardlenken med en vanlig kopi av filen, eller flytt filen ut av prosjektmappen.",
  );
  // Stien utenfor (og hjemmemappen eller rotmappen) står ikke i meldingen.
  assert.doesNotMatch(e.message, new RegExp(rot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(e.message, /id_ed25519/);
  // En vanlig kopi i stedet for hardlenken: kommandoene kan starte.
  fs.rmSync(path.join(mappe, "data", "kopi.txt"));
  fs.copyFileSync(nokkel, path.join(mappe, "data", "kopi.txt"));
  assert.equal(await hardlenkefeil(mappe), undefined);
});

test("en fil der alle navnene ligger i arbeidsmappen, stopper ikke kommandoene, men et tredje navn utenfor gjør det", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  // Som Cargo, som lenker byggene i target/ til hverandre.
  fs.mkdirSync(path.join(mappe, "target", "debug", "deps"), { recursive: true });
  const bygg = path.join(mappe, "target", "debug", "deps", "leiv-1a2b3c");
  fs.writeFileSync(bygg, "bygg");
  fs.linkSync(bygg, path.join(mappe, "target", "debug", "leiv"));
  fs.linkSync(bygg, path.join(mappe, "leiv-kopi"));
  assert.equal(fs.statSync(bygg).nlink, 3);
  assert.equal(await hardlenkefeil(mappe), undefined);
  const utenfor = path.join(fs.mkdtempSync(path.join(rot, "utenfor-")), "leiv");
  fs.linkSync(bygg, utenfor);
  const e = await hardlenkefeil(mappe);
  assert.ok(e);
  // Én fil, nevnt med det første av navnene i mappen (sortert).
  assert.deepEqual(e.filer, ["leiv-kopi"]);
  assert.match(e.message, /^Filen «leiv-kopi» i prosjektmappen har også et navn utenfor mappen \(hardlenke\)\./);
  fs.rmSync(utenfor);
  assert.equal(await hardlenkefeil(mappe), undefined);
});

test("for Claude Code og Codex stopper hver fil med flere navn, også når alle navnene er i mappen", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  // En git-krok med et navn til utenfor .git: regler etter sti for .git gjelder ikke det andre navnet.
  fs.mkdirSync(path.join(mappe, ".git", "hooks"), { recursive: true });
  fs.mkdirSync(path.join(mappe, "scripts"));
  const krok = path.join(mappe, ".git", "hooks", "pre-commit");
  fs.writeFileSync(krok, "#!/bin/sh\n");
  fs.linkSync(krok, path.join(mappe, "scripts", "pre-commit"));
  // Leivs egne kommandoer kan endre hele mappen uansett, så der stopper ikke filen.
  assert.equal(await hardlenkefeil(mappe), undefined);
  const e = await hardlenkefeil(mappe, false);
  assert.ok(e);
  assert.equal(e.utenfor, false);
  assert.deepEqual(e.filer, [".git/hooks/pre-commit"]);
  assert.equal(
    e.message,
    "Filen «.git/hooks/pre-commit» i prosjektmappen har flere navn på disken (hardlenke). Gjennom et annet navn kunne agenten endre en fil " +
      "utenfor mappen eller en fil Leiv beskytter, som en git-krok. Derfor starter ikke Leiv agenten her. " +
      "Erstatt hardlenken med en vanlig kopi av filen, eller flytt filen ut av prosjektmappen.",
  );
  // Standard er den strenge kontrollen.
  await assert.rejects(sjekkKommandofiler(mappe, sperretGrunn, signal), (f) => f instanceof HardlenkeFeil && !f.utenfor);
  // En hardlenke til en fil utenfor gir den samme meldingen.
  const utenfor = fs.mkdtempSync(path.join(rot, "utenfor-"));
  fs.writeFileSync(path.join(utenfor, "id_ed25519"), "privat nøkkel");
  fs.linkSync(path.join(utenfor, "id_ed25519"), path.join(mappe, "notat.txt"));
  const to = await hardlenkefeil(mappe, false);
  assert.ok(to);
  assert.equal(to.beskrivelse, "2 filer i prosjektmappen har flere navn på disken (hardlenke): «.git/hooks/pre-commit» og «notat.txt».");
  assert.doesNotMatch(to.message, /id_ed25519/);
  fs.rmSync(path.join(mappe, "scripts", "pre-commit"));
  fs.rmSync(path.join(mappe, "notat.txt"));
  assert.equal(await hardlenkefeil(mappe, false), undefined);
});

test("flere filer med navn utenfor: meldingen teller dem og nevner de tre første", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  const utenfor = fs.mkdtempSync(path.join(rot, "utenfor-"));
  for (const navn of ["e.txt", "a.txt", "d.txt", "b.txt", "c.txt"]) {
    fs.writeFileSync(path.join(utenfor, navn), navn);
    fs.linkSync(path.join(utenfor, navn), path.join(mappe, navn));
  }
  const fem = await hardlenkefeil(mappe);
  assert.ok(fem);
  assert.equal(
    fem.message,
    "5 filer i prosjektmappen har også et navn utenfor mappen (hardlenke), blant annet «a.txt», «b.txt» og «c.txt». Kommandoer kunne da lese " +
      "og endre filer utenfor mappen, så Leiv starter ikke kommandoer her. Erstatt hardlenkene med vanlige kopier av filene, eller flytt filene ut av prosjektmappen.",
  );
  for (const navn of ["c.txt", "d.txt", "e.txt"]) fs.rmSync(path.join(mappe, navn));
  const to = await hardlenkefeil(mappe);
  assert.ok(to);
  assert.match(to.beskrivelse, /^2 filer i prosjektmappen har også et navn utenfor mappen \(hardlenke\): «a\.txt» og «b\.txt»\.$/);
  assert.equal(to.rad, "Erstatt hardlenkene med vanlige kopier av filene, eller flytt filene ut av prosjektmappen.");
});

test("navn med fødselsnummer står ikke i meldingen, og tegn som ikke synes, står som en kode", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "prosjekt-"));
  const utenfor = fs.mkdtempSync(path.join(rot, "utenfor-"));
  const fnr = lagNummer("150387");
  const lenk = (navn: string) => {
    fs.writeFileSync(path.join(utenfor, navn), "x");
    fs.linkSync(path.join(utenfor, navn), path.join(mappe, navn));
  };
  lenk(`klage_${fnr}.pdf`);
  const en = await hardlenkefeil(mappe);
  assert.ok(en);
  assert.equal(
    en.beskrivelse,
    "En fil i prosjektmappen har også et navn utenfor mappen (hardlenke). Navn som ser ut til å inneholde fødselsnummer eller D-nummer, står ikke her.",
  );
  assert.ok(!en.message.includes(fnr));
  // Linjeskift og tegn som snur teksten (U+202E) i et filnavn.
  const rart = process.platform === "win32" ? "rapport\u202Etxt.exe" : "rapport\n\u202Etxt.exe";
  lenk(rart);
  const to = await hardlenkefeil(mappe);
  assert.ok(to);
  const vist = process.platform === "win32" ? "«rapport⟨U+202E⟩txt.exe»" : "«rapport⟨U+000A⟩⟨U+202E⟩txt.exe»";
  assert.equal(
    to.beskrivelse,
    `2 filer i prosjektmappen har også et navn utenfor mappen (hardlenke), blant annet ${vist}. Navn som ser ut til å inneholde fødselsnummer eller D-nummer, står ikke her.`,
  );
  assert.ok(!to.message.includes(fnr));
  assert.doesNotMatch(to.message, /[\n\u202E]/);
});

test("en lang sti vises med slutten, der filnavnet står", () => {
  const lang = `${"mappe/".repeat(40)}brev.txt`;
  const vist = vistSti(lang);
  assert.equal([...vist].length, 120);
  assert.ok(vist.startsWith("…"));
  assert.ok(vist.endsWith("/brev.txt"));
  assert.equal(vistSti("saker/brev.txt"), "saker/brev.txt");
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

/* ---------- Python for Leiv (src/python/installasjon.ts) ---------- */

test("Mac-profilen med Leivs Python: akkurat den mappen kan leses og kjøres fra, mappene over bare slås opp, og datamappen er stengt", () => {
  const python = "/Users/kari/.leiv/python/3.13.18-20261201-1";
  const tmp = "/Users/kari/Library/Caches/no.leiv.kommandoer/k-x1";
  const { argumenter } = macSkall("python3 -V", "/Users/kari/Dokumenter/prosjekt", ["/Users/kari/.claude"], { python, tmp });
  const parametre: Record<string, string> = {};
  for (let i = 0; argumenter[i] === "-D"; i += 2) {
    const [navn, ...verdi] = argumenter[i + 1]!.split("=");
    parametre[navn!] = verdi.join("=");
  }
  assert.deepEqual(parametre, {
    ARBEID: "/Users/kari/Dokumenter/prosjekt",
    PROFIL0: "/Users/kari/.claude",
    PYTHON: python,
    PYOVER0: "/Users",
    PYOVER1: "/Users/kari",
    PYOVER2: "/Users/kari/.leiv",
    PYOVER3: "/Users/kari/.leiv/python",
    TMP: tmp,
    TMPOVER0: "/Users",
    TMPOVER1: "/Users/kari",
    TMPOVER2: "/Users/kari/Library",
    TMPOVER3: "/Users/kari/Library/Caches",
    TMPOVER4: "/Users/kari/Library/Caches/no.leiv.kommandoer",
  });
  assert.deepEqual(mapperOver(python), ["/Users", "/Users/kari", "/Users/kari/.leiv", "/Users/kari/.leiv/python"]);
  const profil = argumenter[argumenter.indexOf("-p") + 1]!;
  // Stiene står bare som parametre, aldri i teksten.
  assert.doesNotMatch(profil, /\/Users|\.leiv|no\.leiv\.kommandoer/);
  const alle = regler(profil);
  const python_ = alle.filter((r) => r.stier.includes('(param "PYTHON")'));
  assert.deepEqual(python_.map((r) => r.handlinger), [["process-exec", "file-map-executable", "file-read*"]]);
  const over = alle.filter((r) => r.stier.some((s) => s.startsWith('(param "PYOVER')));
  assert.deepEqual(over.map((r) => r.handlinger), [["file-read-metadata"]]);
  const tmpOver = alle.filter((r) => r.stier.some((s) => s.startsWith('(param "TMPOVER')));
  assert.deepEqual(tmpOver.map((r) => r.handlinger), [["file-read-metadata"]]);
  assert.deepEqual(over[0]!.stier, [0, 1, 2, 3].map((i) => `(param "PYOVER${i}")`));
  assert.match(profil, /\(allow file-read-metadata \(literal \(param "PYOVER0"\)\)/, "mappene over: literal, ikke subpath");
  // Skriving: arbeidsmappen, /dev/null og den midlertidige mappen. Ikke Python-mappen.
  const skriving = alle.filter((r) => r.type === "allow" && r.handlinger.some((h) => h.startsWith("file-write")));
  assert.deepEqual(skriving.flatMap((r) => r.stier).sort(), ['(param "ARBEID")', '(param "TMP")', "/dev/null"]);
  // Ingen regel for datamappen eller noe annet i hjemmemappen.
  assert.doesNotMatch(profil, /HJEM|DATA|\(subpath \(param "(PY|TMP)OVER/);
  assert.equal(profil.trim().split("\n").at(-1), '(deny file-read* file-write* (subpath (param "PROFIL0")))');
  // Uten Python og midlertidig mappe er profilen som før.
  const uten = macSkall("true", "/x", ["/Users/kari/.claude"]);
  assert.deepEqual(uten.argumenter.slice(0, 4), ["-D", "ARBEID=/x", "-D", "PROFIL0=/Users/kari/.claude"]);
  assert.equal(uten.argumenter[uten.argumenter.indexOf("-p") + 1], `${MAC_PROFIL}(deny file-read* file-write* (subpath (param "PROFIL0")))`);
});

test("kjor_kommando på Mac: Leivs Python kjører i sandkassen, mens resten av datamappen er stengt", { skip: !kanSandkasse && "sandkassen finnes bare på macOS" }, async () => {
  // En liten «Python» (skallskript) i Leivs Python-mappe, slik installasjonen legger den.
  const hjem = process.env.LEIV_HJEM!;
  const id = "3.13.18-20261201-1";
  const bin = path.join(hjem, "python", id, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "python3"), '#!/bin/sh\necho "leivs python $PYTHONNOUSERSITE $MPLBACKEND $PIP_NO_INDEX"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(hjem, "python", "aktiv.json"), JSON.stringify({ id, versjon: "3.13.18", pakker: {} }));
  fs.writeFileSync(path.join(hjem, "konfig.json"), "{}");
  try {
    const svar = await kjor(arbeid, "python3; echo tmp=$TMPDIR; cat " + JSON.stringify(path.join(hjem, "konfig.json")));
    assert.match(svar.innhold, /leivs python 1 Agg 1/);
    assert.match(svar.innhold, /tmp=\/.*\/Library\/Caches\/no\.leiv\.kommandoer\/k-/);
    assert.match(svar.innhold, /Operation not permitted|Permission denied/);
  } finally {
    fs.rmSync(path.join(hjem, "python"), { recursive: true, force: true });
  }
});

test("midlertidig mappe for kommandoer: under Library/Caches, ekte mappe, og slettingen holder seg i mappen", async () => {
  const { kommandoTmpRot, lagKommandoTmp, slettKommandoTmp, SLETTEPROFIL } = await import("../src/agent/kommandosandkasse.ts");
  assert.equal(kommandoTmpRot("/Users/kari"), path.join("/Users/kari", "Library", "Caches", "no.leiv.kommandoer"));
  // Ikke den arvede TMPDIR, som i MCP-prosessen er Codex' egen mappe.
  const forrige = process.env.TMPDIR;
  process.env.TMPDIR = path.join(rot, "codex-tmp");
  try {
    assert.equal(kommandoTmpRot("/Users/kari"), "/Users/kari/Library/Caches/no.leiv.kommandoer");
  } finally {
    if (forrige === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = forrige;
  }
  const tmpRot = path.join(rot, "lenke-til-cache");
  const ekte = path.join(rot, "cache-ekte");
  fs.mkdirSync(ekte);
  fs.symlinkSync(ekte, tmpRot);
  const mappe = lagKommandoTmp(tmpRot);
  assert.equal(path.dirname(mappe), fs.realpathSync(ekte), "foreldremappen får ekte sti");
  assert.ok(fs.lstatSync(mappe).isDirectory() && !fs.lstatSync(mappe).isSymbolicLink());
  // Profilen for slettingen: bare TMP kan endres.
  assert.match(SLETTEPROFIL, /\(deny file-write\*\)\n\(allow file-write\* \(subpath \(param "TMP"\)\)\)$/);
  // En lenke inne i mappen til en mappe utenfor: innholdet utenfor blir liggende.
  const utenfor = path.join(rot, "utenfor-tmp");
  fs.mkdirSync(utenfor);
  fs.writeFileSync(path.join(utenfor, "viktig.txt"), "x");
  fs.symlinkSync(utenfor, path.join(mappe, "lenke"));
  fs.writeFileSync(path.join(mappe, "fil.txt"), "y");
  await slettKommandoTmp(mappe);
  assert.equal(fs.existsSync(mappe), false);
  assert.equal(fs.readFileSync(path.join(utenfor, "viktig.txt"), "utf8"), "x");
});

test("macSkall: mappene over TMP kan bare slås opp", () => {
  const { argumenter } = macSkall("true", "/Users/kari/prosjekt", [], { tmp: "/Users/kari/Library/Caches/no.leiv.kommandoer/k-abc" });
  const profil = argumenter[argumenter.indexOf("-p") + 1]!;
  assert.ok(argumenter.includes("TMP=/Users/kari/Library/Caches/no.leiv.kommandoer/k-abc"));
  assert.ok(argumenter.includes("TMPOVER0=/Users"));
  assert.ok(argumenter.includes("TMPOVER4=/Users/kari/Library/Caches/no.leiv.kommandoer"));
  assert.match(profil, /\(allow file-read-metadata \(literal \(param "TMPOVER0"\)\)/);
  assert.doesNotMatch(profil, /file-write\*[^\n]*TMPOVER/);
});

test("gamle midlertidige mapper ryddes ved oppstart, nye og andre navn får stå", async () => {
  const { ryddGamleKommandoTmp } = await import("../src/agent/kommandosandkasse.ts");
  const tmpRot = path.join(rot, "rydd-cache");
  fs.mkdirSync(tmpRot);
  for (const navn of ["k-gamle1", "k-ny0001", "annet"]) fs.mkdirSync(path.join(tmpRot, navn));
  fs.symlinkSync(path.join(rot, "utenfor-tmp"), path.join(tmpRot, "k-lenke1"));
  const na = Date.now();
  const slettet = await ryddGamleKommandoTmp(tmpRot, (sti) => (sti.endsWith("k-gamle1") ? na - 2 * 3600_000 : na), na);
  assert.deepEqual(slettet, ["k-gamle1"]);
  assert.deepEqual(fs.readdirSync(tmpRot).sort(), ["annet", "k-lenke1", "k-ny0001"]);
});
