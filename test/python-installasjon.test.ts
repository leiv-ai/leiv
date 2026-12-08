/**
 * Python for Leiv (src/python/installasjon.ts): nedlasting med kontrollsum, avbrudd, atomisk flytting, ny versjon,
 * rydding og norske feilmeldinger. Ingen nett: en lokal nedlastingsserver og et falskt Python-arkiv der `python3` er et
 * lite skallskript som later som det er pip.
 */
import { test, before, after, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import zlib from "node:zlib";
import { lagTar, type Taroppforing } from "./fixtures/agenter/hjelp.ts";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-python-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
fs.mkdirSync(process.env.LEIV_HJEM, { recursive: true });
process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));
// Testene bruker ikke nett. En proxy i miljøet ville endret feilmeldingen (se testen om nettfeil).
for (const n of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) delete process.env[n];
const py = await import("../src/python/installasjon.ts");
const { taLasIMappe } = await import("../src/agenter/agentkopi.ts");
const UTEN_SH = process.platform === "win32";

const LOGG = path.join(rot, "kall.log");
const KRAV = path.join(rot, "krav-kopi.txt");
const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

/** python3 i det falske arkivet. Merkefiler i prefikset styrer det: `vent` (pip henger), `pipfeil`, `testfeil`. */
function falskPython(): string {
  return [
    "#!/bin/sh",
    'D="$(cd "$(dirname "$0")/.." && pwd)"',
    `printf '%s\\n' "$*" >> "${LOGG}"`,
    'if [ "$3" = "pip" ] && [ "$4" = "install" ]; then',
    '  if [ -f "$D/vent" ]; then sleep 30; fi',
    `  forrige=""; for a in "$@"; do if [ "$forrige" = "-r" ]; then cp "$a" "${KRAV}"; fi; forrige="$a"; done`,
    '  mkdir -p "$D/lib/python3.13/site-packages/numpy"',
    `  printf '#!%s/bin/python3\\n' "$D" > "$D/bin/f2py"; chmod +x "$D/bin/f2py"`,
    '  if [ -f "$D/pipfeil" ]; then echo "ERROR: noe gikk galt" >&2; exit 1; fi',
    "  exit 0",
    "fi",
    'if [ "$3" = "pip" ] && [ "$4" = "check" ]; then echo "No broken requirements found."; exit 0; fi',
    'if [ "$2" = "-c" ]; then if [ -f "$D/testfeil" ]; then exit 1; fi; echo "3.13.18"; exit 0; fi',
    "exit 2",
    "",
  ].join("\n");
}

function arkiv(merker: string[] = []): Buffer {
  const oppforinger: Taroppforing[] = [
    { navn: "python/", type: "5" },
    { navn: "python/bin/", type: "5" },
    { navn: "python/bin/python3.13", innhold: falskPython(), modus: 0o755 },
    { navn: "python/bin/python3", type: "2", lenke: "python3.13" },
    { navn: "python/bin/pip3", innhold: "#!/bin/sh\nexit 0\n", modus: 0o755 },
    { navn: "python/lib/", type: "5" },
    { navn: "python/lib/python3.13/", type: "5" },
    { navn: "python/lib/python3.13/LICENSE.txt", innhold: "PSF\n" },
    ...merker.map((m) => ({ navn: `python/${m}`, innhold: "" })),
  ];
  return zlib.gzipSync(lagTar(oppforinger));
}

const ARKIVFIL = "cpython-3.13.18+20261201-aarch64-apple-darwin-install_only_stripped.tar.gz";

interface Testoppsett {
  filer: Map<string, Buffer>;
  /** Stier som omdirigerer til en annen vert, eller sender sakte. */
  omdiriger?: string;
  sakte?: string;
}
const oppsett: Testoppsett = { filer: new Map() };
let server: http.Server;
let url = "";

before(async () => {
  server = http.createServer((req, res) => {
    const sti = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (sti === oppsett.omdiriger) return void res.writeHead(302, { location: "http://127.0.0.2:9/annet" }).end();
    const data = oppsett.filer.get(sti);
    if (!data) return void res.writeHead(404).end();
    res.writeHead(200, { "content-length": String(data.length) });
    if (sti === oppsett.sakte) {
      res.write(data.subarray(0, 10));
      return; // Resten kommer aldri.
    }
    res.end(data);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.LEIV_PYTHON_KILDE = url;
  process.env.LEIV_PYPI_KILDE = url;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((ok) => server.close(() => ok()));
});

/** En lås som peker på filene i testserveren. `endre` kan gi feil sum eller størrelse. */
function lagLas(valg: { merker?: string[]; revisjon?: number; endreArkiv?: Partial<{ sha256: string; bytes: number }>; endreHjul?: Partial<{ sha256: string; bytes: number }> } = {}) {
  const a = arkiv(valg.merker);
  oppsett.filer.set(`/20261201/${ARKIVFIL}`, a);
  const hjul = ["numpy", "pandas", "python-docx"].map((navn, i) => {
    const fil = `${navn.replace("-", "_")}-1.0.${i}-py3-none-any.whl`;
    const data = Buffer.from(`hjul ${navn} ${i}`.repeat(50));
    const sti = `/packages/aa/bb/${fil}`;
    oppsett.filer.set(sti, data);
    return { navn, versjon: `1.0.${i}`, fil, url: `https://files.pythonhosted.org${sti}`, sha256: sha256(data), bytes: data.length };
  });
  if (valg.endreHjul) Object.assign(hjul[1]!, valg.endreHjul);
  const arkivpost = { fil: ARKIVFIL, sha256: sha256(a), bytes: a.length, ...valg.endreArkiv };
  return {
    versjon: 1,
    revisjon: valg.revisjon ?? 1,
    python: { versjon: "3.13.18", utgivelse: "20261201", kilde: "" },
    pakker: ["numpy", "pandas", "python-docx"],
    plattformer: { "darwin-arm64": { arkiv: arkivpost, hjul, nedlastingBytes: arkivpost.bytes + hjul.reduce((s, h) => s + h.bytes, 0) } },
  } satisfies import("../src/python/installasjon.ts").Pythonlas;
}

const mappe = () => py.pythonMappe();
const innhold = () => (fs.existsSync(mappe()) ? fs.readdirSync(mappe()).sort() : []);
const installer = (las: ReturnType<typeof lagLas>, valg: Partial<import("../src/python/installasjon.ts").Pythonvalg> = {}) =>
  py.installerPython({ las, plattform: "darwin-arm64", ...valg });

async function feilkode(p: Promise<unknown>): Promise<{ kode: string; melding: string }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof py.Pythonfeil) return { kode: e.kode, melding: e.message };
    throw e;
  }
  assert.fail("Installasjonen skulle feilet.");
}

beforeEach(() => {
  fs.rmSync(mappe(), { recursive: true, force: true });
  fs.rmSync(LOGG, { force: true });
  fs.rmSync(KRAV, { force: true });
  oppsett.omdiriger = oppsett.sakte = undefined;
  py.settStilletid();
});
afterEach(() => mock.restoreAll());

test("installerer, flytter på plass og bytter aktiv.json", { skip: UTEN_SH }, async () => {
  const las = lagLas();
  const steg: string[] = [];
  let nesten = false;
  const aktiv = await installer(las, { ved: (f) => steg.push(f.steg), nesten: (ja) => (nesten = ja) });
  assert.equal(aktiv.id, "3.13.18-20261201-1");
  assert.equal(aktiv.versjon, "3.13.18");
  assert.deepEqual(aktiv.pakker, { numpy: "1.0.0", pandas: "1.0.1", "python-docx": "1.0.2" });
  assert.equal(aktiv.mappe, path.join(mappe(), aktiv.id));
  assert.ok(nesten, "nesten() kalles før flyttingen");
  assert.deepEqual([...new Set(steg)], ["forbereder", "laster-ned", "pakker-ut", "installerer", "tester", "ferdig"]);
  // Ingen staging, ingen lås og ingen nedlastinger blir liggende.
  assert.deepEqual(innhold(), [aktiv.id, "aktiv.json"]);
  assert.deepEqual(py.lesAktivPython(), aktiv);
  // pip uten nett, bare hjul med SHA-256 fra låsen, og ferdige .pyc.
  const kall = fs.readFileSync(LOGG, "utf8").trim().split("\n");
  const pip = kall.find((k) => k.startsWith("-I -m pip install"))!;
  for (const f of py.PIP_FLAGG) assert.ok(pip.includes(f), `${f} mangler: ${pip}`);
  assert.match(pip, /--find-links \S+\/hjul -r \S+\/krav\.txt$/);
  assert.ok(kall.some((k) => k.startsWith("-I -m pip check")));
  assert.ok(kall.some((k) => k.startsWith("-I -c import sys, numpy, pandas, matplotlib, openpyxl, docx, pptx")));
  const krav = fs.readFileSync(KRAV, "utf8").trim().split("\n");
  assert.deepEqual(krav, las.plattformer["darwin-arm64"].hjul.map((h) => `${h.navn}==${h.versjon} --hash=sha256:${h.sha256}`));
  // Programfilene pip laget i bin/ er borte. De fra arkivet står.
  assert.deepEqual(fs.readdirSync(aktiv.bin).sort(), ["pip3", "python3", "python3.13"]);
  assert.equal(fs.readlinkSync(path.join(aktiv.bin, "python3")), "python3.13");
  // pip install fra en kommando stopper med Leivs melding.
  const em = fs.readFileSync(path.join(aktiv.mappe, "lib", "python3.13", "EXTERNALLY-MANAGED"), "utf8");
  assert.equal(em, `[externally-managed]\nError=${py.EKSTERNT_STYRT}\n`);
  assert.ok(fs.existsSync(path.join(aktiv.mappe, "lib", "python3.13", "site-packages", "numpy")));
});

test("feil kontrollsum på arkivet: ingenting blir liggende", { skip: UTEN_SH }, async () => {
  const f = await feilkode(installer(lagLas({ endreArkiv: { sha256: "0".repeat(64) } })));
  assert.equal(f.kode, "kontrollsum");
  assert.equal(f.melding, `${ARKIVFIL} stemte ikke med kontrollsummen i Leiv. Ingenting ble installert.`);
  assert.deepEqual(innhold(), []);
  assert.equal(py.lesAktivPython(), null);
});

test("feil kontrollsum eller for stor fil på et hjul: ingenting blir liggende, og pip kjører aldri", { skip: UTEN_SH }, async () => {
  for (const endreHjul of [{ sha256: "1".repeat(64) }, { bytes: 20 }]) {
    const las = lagLas({ endreHjul });
    const f = await feilkode(installer(las));
    assert.equal(f.kode, "kontrollsum");
    assert.match(f.melding, /^pandas-1\.0\.1-py3-none-any\.whl stemte ikke med kontrollsummen i Leiv/);
    assert.deepEqual(innhold(), []);
    assert.ok(!fs.existsSync(LOGG), "pip startet ikke");
  }
});

test("en omdirigering til en annen vert stoppes før forespørselen", { skip: UTEN_SH }, async () => {
  oppsett.omdiriger = `/20261201/${ARKIVFIL}`;
  const f = await feilkode(installer(lagLas()));
  assert.equal(f.kode, "nett");
  assert.equal(f.melding, "Nedlastingen ble sendt videre til et annet nettsted (127.0.0.2:9), så Leiv stoppet den. Ingenting ble installert.");
  assert.deepEqual(innhold(), []);
});

test("bare kjente verter godtas for arkivet og hjulene", () => {
  const pbs = "https://github.com/astral-sh/python-build-standalone/releases/download/20261201/cpython.tar.gz";
  assert.ok(py.godkjentArkivadresse(pbs));
  assert.ok(py.godkjentArkivadresse("https://release-assets.githubusercontent.com/github-production-release-asset/1/2"));
  assert.ok(py.godkjentArkivadresse("https://objects.githubusercontent.com/x"));
  assert.ok(!py.godkjentArkivadresse("https://github.com/andre/prosjekt/releases/download/1/cpython.tar.gz"));
  assert.ok(!py.godkjentArkivadresse("https://github.com/astral-sh/python-build-standalone/releases/download/../../../x"));
  assert.ok(!py.godkjentArkivadresse(pbs.replace("https:", "http:")));
  assert.ok(!py.godkjentArkivadresse("https://eksempel.no/cpython.tar.gz"));
  assert.ok(!py.godkjentArkivadresse("https://github.com:8443/astral-sh/python-build-standalone/releases/download/1/x"));
  assert.ok(py.godkjentHjuladresse("https://files.pythonhosted.org/packages/aa/bb/numpy.whl"));
  assert.ok(!py.godkjentHjuladresse("https://pypi.org/packages/aa/bb/numpy.whl"));
  assert.ok(!py.godkjentHjuladresse("http://files.pythonhosted.org/packages/aa/bb/numpy.whl"));
  assert.ok(!py.godkjentHjuladresse("https://files.pythonhosted.org/simple/numpy"));
  // Overstyringen fra testene godtas bare for 127.0.0.1.
  assert.equal(py.pythonkilder({ LEIV_PYTHON_KILDE: "https://eksempel.no" }).arkiv, "https://github.com/astral-sh/python-build-standalone/releases/download");
  assert.equal(py.pythonkilder({ LEIV_PYPI_KILDE: "http://localhost:80" }).pypi, "https://files.pythonhosted.org");
});

test("avbrutt under nedlastingen: staging fjernes og den forrige versjonen er urørt", { skip: UTEN_SH }, async () => {
  const forrige = await installer(lagLas());
  const las = lagLas({ revisjon: 2 });
  oppsett.sakte = `/20261201/${ARKIVFIL}`;
  const k = new AbortController();
  const p = installer(las, { signal: k.signal, ved: (f) => f.steg === "laster-ned" && setTimeout(() => k.abort(), 50) });
  const f = await feilkode(p);
  assert.equal(f.kode, "avbrutt");
  assert.equal(f.melding, "Installasjonen ble avbrutt. Ingenting ble endret.");
  assert.deepEqual(innhold(), [forrige.id, "aktiv.json"]);
  assert.deepEqual(py.lesAktivPython(), forrige);
});

test("en nedlasting som stopper opp, gir en nettfeil", { skip: UTEN_SH }, async () => {
  py.settStilletid(200);
  oppsett.sakte = `/20261201/${ARKIVFIL}`;
  const f = await feilkode(installer(lagLas()));
  assert.equal(f.kode, "nett");
  assert.equal(f.melding, "Leiv fikk ikke lastet ned Python. Sjekk nettforbindelsen og prøv igjen.");
  assert.deepEqual(innhold(), []);
});

test("avbrutt mens pip kjører: pip stoppes, og ingenting blir liggende", { skip: UTEN_SH }, async () => {
  const k = new AbortController();
  const start = Date.now();
  const p = installer(lagLas({ merker: ["vent"] }), { signal: k.signal, ved: (f) => f.steg === "installerer" && setTimeout(() => k.abort(), 200) });
  const f = await feilkode(p);
  assert.equal(f.kode, "avbrutt");
  assert.ok(Date.now() - start < 10_000, "pip ble stoppet, ikke ventet ut");
  assert.deepEqual(innhold(), []);
});

test("pip feiler, eller Python starter ikke etterpå: ingenting flyttes, og den forrige versjonen gjelder", { skip: UTEN_SH }, async () => {
  const forrige = await installer(lagLas());
  for (const [merke, kode, melding] of [
    ["pipfeil", "installasjon", "Leiv fikk ikke installert pakkene til Python. Ingenting ble endret."],
    ["testfeil", "test", "Python startet ikke etter installasjonen. Ingenting ble endret."],
  ] as const) {
    const f = await feilkode(installer(lagLas({ merker: [merke], revisjon: 2 })));
    assert.deepEqual(f, { kode, melding });
    assert.deepEqual(innhold(), [forrige.id, "aktiv.json"]);
    assert.deepEqual(py.lesAktivPython(), forrige);
  }
});

test("en ny versjon erstatter den gamle, og ryddingen ved oppstart fjerner resten", { skip: UTEN_SH }, async () => {
  const gammel = await installer(lagLas());
  const ny = await installer(lagLas({ revisjon: 2 }));
  assert.equal(ny.id, "3.13.18-20261201-2");
  assert.equal(py.lesAktivPython()?.id, ny.id);
  // Den gamle står til neste oppstart, siden en kommando kan bruke den.
  assert.deepEqual(innhold(), [gammel.id, ny.id, "aktiv.json"]);
  // Samme versjon på nytt: den gamle mappen flyttes unna først.
  await installer(lagLas({ revisjon: 2 }));
  assert.ok(innhold().some((n) => n.startsWith(`.gammel-${ny.id}-`)));
  fs.mkdirSync(path.join(mappe(), ".staging-gammel"));
  const slettet = py.ryddPython();
  assert.ok(slettet.includes(gammel.id) && slettet.includes(".staging-gammel"));
  assert.deepEqual(innhold(), [ny.id, "aktiv.json"]);
  assert.ok(fs.existsSync(path.join(ny.bin, "python3")));
});

test("fjernPython sletter aktiv.json først og så alle versjonene", { skip: UTEN_SH }, async () => {
  await installer(lagLas());
  await installer(lagLas({ revisjon: 2 }));
  await py.fjernPython();
  assert.equal(py.lesAktivPython(), null);
  assert.deepEqual(innhold(), []);
});

test("bare én installasjon om gangen", { skip: UTEN_SH }, async () => {
  const slipp = taLasIMappe(py.pythonMappe())!;
  try {
    assert.deepEqual(await feilkode(installer(lagLas())), { kode: "opptatt", melding: "Leiv installerer Python. Vent til det er ferdig." });
    await assert.rejects(py.fjernPython(), (e: unknown) => e instanceof py.Pythonfeil && e.kode === "opptatt");
  } finally {
    slipp();
  }
});

test("for lite ledig plass, eller full disk underveis, gir «plass»", { skip: UTEN_SH }, async () => {
  const plass = "Det er ikke nok ledig plass. Python trenger cirka 500 MB under installasjonen.";
  mock.method(fs, "statfsSync", () => ({ bavail: 10, bsize: 4096 }));
  assert.deepEqual(await feilkode(installer(lagLas())), { kode: "plass", melding: plass });
  mock.restoreAll();
  const full = () =>
    new Writable({
      write(_bit, _k, ferdig) {
        ferdig(Object.assign(new Error("No space left on device"), { code: "ENOSPC" }));
      },
    });
  mock.method(fs, "createWriteStream", full);
  assert.deepEqual(await feilkode(installer(lagLas())), { kode: "plass", melding: plass });
  mock.restoreAll();
  assert.deepEqual(innhold(), []);
});

test("sertifikat-, proxy- og nettfeil gir forståelige norske meldinger", { skip: UTEN_SH }, async () => {
  const las = lagLas();
  // TLS-inspeksjon på jobben: sertifikatet kan ikke kontrolleres.
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error("unable to get local issuer certificate"), { code: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" }) });
  });
  const vert = new URL(url).host;
  assert.deepEqual(await feilkode(installer(las)), {
    kode: "sertifikat",
    melding: `Leiv fikk ikke sikker forbindelse til ${vert}. Det skjer ofte på nett med egen proxy, for eksempel på jobben. Prøv et annet nett, eller spør IT-avdelingen.`,
  });
  mock.restoreAll();
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
  });
  assert.deepEqual(await feilkode(installer(las)), { kode: "nett", melding: "Leiv fikk ikke lastet ned Python. Sjekk nettforbindelsen og prøv igjen." });
  // Proxy i miljøet: Nodes fetch bruker den ikke, så det er grunnen når forbindelsen feiler.
  process.env.HTTPS_PROXY = "http://proxy.eksempel.no:3128";
  try {
    assert.deepEqual(await feilkode(installer(las)), {
      kode: "proxy",
      melding: "Nettet bruker en proxy, og den kan ikke Leiv bruke til nedlastingen. Prøv et annet nett, eller spør IT-avdelingen.",
    });
  } finally {
    delete process.env.HTTPS_PROXY;
  }
  mock.restoreAll();
  assert.deepEqual(innhold(), []);
});

test("på andre plattformer enn Mac installeres ingenting", async () => {
  assert.equal(py.pythonTilbys("darwin", "arm64"), true);
  assert.equal(py.pythonTilbys("darwin", "x64"), true);
  assert.equal(py.pythonTilbys("win32", "x64"), false);
  assert.equal(py.pythonTilbys("linux", "x64"), false);
  if (process.platform !== "darwin") {
    assert.deepEqual(await feilkode(py.installerPython()), { kode: "plattform", melding: "Python for Leiv finnes foreløpig bare for Mac." });
  }
});

test("serverens installasjon: følg med, avbryt, og feilen huskes til neste forsøk", { skip: UTEN_SH }, async () => {
  const las = lagLas({ merker: ["vent"] });
  const hendelser: string[] = [];
  const forste = py.folgPythoninstallasjon((h) => hendelser.push(h.type), { las, plattform: "darwin-arm64" });
  // En til som kobler seg på, får den samme installasjonen.
  const andre: string[] = [];
  py.folgPythoninstallasjon((h) => andre.push(h.type));
  while (py.pythonInstallerer()?.steg !== "installerer") await new Promise((r) => setTimeout(r, 20));
  assert.equal(py.avbrytPython(), true);
  await forste.ferdig;
  assert.equal(hendelser.at(-1), "feil");
  assert.equal(andre.at(-1), "feil");
  assert.equal(py.pythonInstallerer(), null);
  assert.equal(py.sistePythonfeil(), null, "et avbrudd er ingen feil");
  assert.equal(py.avbrytPython(), false);
  const ny = py.folgPythoninstallasjon(() => {}, { las: lagLas({ merker: ["testfeil"] }), plattform: "darwin-arm64" });
  await ny.ferdig;
  assert.equal(py.sistePythonfeil()?.kode, "test");
});

test("Avbryt fra brukeren fjerner «ja», så nedlastingen ikke starter igjen ved neste oppstart", { skip: UTEN_SH }, async () => {
  const { lesKonfig, oppdaterKonfig } = await import("../src/konfig.ts");
  oppdaterKonfig((k) => void (k.leivsPython = "ja"));
  const las = lagLas({ merker: ["vent"] });
  const forste = py.folgPythoninstallasjon(() => {}, { las, plattform: "darwin-arm64" });
  while (py.pythonInstallerer()?.steg !== "installerer") await new Promise((r) => setTimeout(r, 20));
  assert.equal(py.avbrytPythonForBrukeren(), true);
  await forste.ferdig;
  assert.equal(lesKonfig().leivsPython, undefined);
  assert.equal(py.skalInstallereVedOppstart(lesKonfig().leivsPython, true, py.lesAktivPython()), false);
  // Ingenting å avbryte: valget står.
  oppdaterKonfig((k) => void (k.leivsPython = "ja"));
  assert.equal(py.avbrytPythonForBrukeren(), false);
  assert.equal(lesKonfig().leivsPython, "ja");
  // Når Leiv avslutter midt i installasjonen (avbrytPython), står valget, og installasjonen fortsetter ved neste oppstart.
  const andre = py.folgPythoninstallasjon(() => {}, { las, plattform: "darwin-arm64" });
  while (py.pythonInstallerer()?.steg !== "installerer") await new Promise((r) => setTimeout(r, 20));
  assert.equal(py.avbrytPython(), true);
  await andre.ferdig;
  assert.equal(lesKonfig().leivsPython, "ja");
  oppdaterKonfig((k) => void delete k.leivsPython);
});

test("ved oppstart: installer når brukeren har sagt ja og versjonen i låsen mangler, også over en eldre versjon", () => {
  const las = lagLas();
  const id = py.pythonId(las);
  const eldre = { id: "3.13.17-20261101-1" };
  assert.equal(py.skalInstallereVedOppstart("ja", true, null, las), true);
  assert.equal(py.skalInstallereVedOppstart("ja", true, eldre, las), true, "en ny lås erstatter den gamle versjonen");
  assert.equal(py.skalInstallereVedOppstart("ja", true, { id }, las), false);
  assert.equal(py.skalInstallereVedOppstart(undefined, true, null, las), false, "ikke valgt: ingenting av seg selv");
  assert.equal(py.skalInstallereVedOppstart(undefined, true, eldre, las), false);
  assert.equal(py.skalInstallereVedOppstart("nei", true, eldre, las), false);
  assert.equal(py.skalInstallereVedOppstart("ja", false, null, las), false, "ikke Mac");
  // Ny revisjon av låsen (for eksempel rettinger i en pakke) gir en ny id.
  assert.equal(py.pythonMaInstalleres({ id }, lagLas({ revisjon: 2 })), true);
  assert.equal(py.pythonKanOppdateres({ id }, lagLas({ revisjon: 2 })), true);
  assert.equal(py.pythonKanOppdateres(null, las), false);
  assert.equal(py.pythonKanOppdateres({ id }, las), false);
});

test("låsen i repoet: størrelsen i grensesnittet", () => {
  assert.equal(py.nedlastingMB("darwin-arm64"), 76);
  assert.equal(py.nedlastingMB("darwin-x64"), 77);
  assert.equal(py.nedlastingMB(null), 0);
  assert.equal(py.pythonId(), "3.13.18-20261201-1");
});
