/**
 * Python for Leiv: en egen Python med vanlige pakker til kommandoene agentene kjører, uten administratortilgang.
 *
 * - Python kommer fra python-build-standalone (Astral, github.com/astral-sh/python-build-standalone), arkivtypen
 *   «install_only_stripped». Pakkene er hjul (.whl) fra PyPI (files.pythonhosted.org). Alt står med SHA-256 og størrelse
 *   i låsefilen las.json, som lages med scripts/python-las.ts. Leiv laster ned og kontrollerer hver fil selv (Node bruker
 *   systemets sertifikater i appen), og pip installerer etterpå uten nett (`--no-index --require-hashes --only-binary`).
 *   Ingen kildepakker, så ingen installasjonsskript fra pakkene kjører.
 * - Plassering: `~/.leiv/python/<id>/` (bin/, lib/), og `~/.leiv/python/aktiv.json` sier hvilken versjon som gjelder.
 *   Brukerens PATH, skallprofil og andre Python-installasjoner endres ikke.
 * - Atomisk: alt klargjøres i `.staging-<tilfeldig>/`, kontrolleres og prøves, og flyttes så på plass med rename.
 *   aktiv.json byttes også med rename. Avbrytes installasjonen eller feiler den, blir ingenting liggende.
 * - Bare på Mac: kommandoer kjører bare i sandkassen på Mac (src/agent/kommandosandkasse.ts). Låsefilen har Windows med
 *   til den dagen kommandoer kan kjøres trygt der.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import zlib from "node:zlib";
import lasfil from "./las.json" with { type: "json" };
import { lesJson, sikreMappe, skrivAtomisk, stier } from "../stier.js";
import { flytt, godkjentOverstyring, taLasIMappe } from "../agenter/agentkopi.js";
import { drep, startProgram } from "../agenter/prosess.js";
import { pakkUtTar } from "../agenter/tar.js";
import { GITHUB_NEDLASTING } from "../ollamanedlasting.js";
import { erDiskFull, nettfeilart } from "../nettfeil.js";
import { oppdaterKonfig, type LeivsPythonValg } from "../konfig.js";

/* ---------- Låsefilen ---------- */

export interface Pythonhjul {
  navn: string;
  versjon: string;
  fil: string;
  url: string;
  sha256: string;
  bytes: number;
}

export interface Pythonplattformlas {
  arkiv: { fil: string; sha256: string; bytes: number };
  hjul: Pythonhjul[];
  nedlastingBytes: number;
}

export interface Pythonlas {
  versjon: number;
  /** Øker når pakkene endres med samme Python. Er med i id-en, så en ny lås gir en ny mappe. */
  revisjon: number;
  python: { versjon: string; utgivelse: string; kilde: string };
  /** Pakkene agentene får (resten av hjulene er avhengighetene deres). */
  pakker: string[];
  plattformer: Record<string, Pythonplattformlas>;
}

export const PYTHON_LAS = lasfil as Pythonlas;

export type Pythonplattform = "darwin-arm64" | "darwin-x64" | "win32-x64";

/** Plattformnøkkelen i låsefilen, eller null når Leiv ikke har Python for maskinen. */
export function pythonplattform(plattform: NodeJS.Platform = process.platform, arch: string = process.arch): Pythonplattform | null {
  if (plattform === "darwin" && arch === "arm64") return "darwin-arm64";
  if (plattform === "darwin" && arch === "x64") return "darwin-x64";
  if (plattform === "win32" && arch === "x64") return "win32-x64";
  return null;
}

/**
 * Om Leiv tilbyr Python her. Bare Mac: kommandoer kjører bare i sandkassen der (`isolertSkall`), så Python ville aldri
 * blitt brukt på Windows ennå.
 */
export function pythonTilbys(plattform: NodeJS.Platform = process.platform, arch: string = process.arch): boolean {
  const p = pythonplattform(plattform, arch);
  return p !== null && p.startsWith("darwin-");
}

/** Id-en til versjonen i låsen: <python>-<utgivelse>-<revisjon>, for eksempel 3.13.18-20261201-1. */
export const pythonId = (las: Pythonlas = PYTHON_LAS) => `${las.python.versjon}-${las.python.utgivelse}-${las.revisjon}`;

/**
 * Om Leivs Python mangler eller er en annen versjon enn låsen i denne utgaven av Leiv. En ny Leiv med en ny låsefil (for
 * eksempel med rettinger i en pakke) gir en ny id, og da skal den nye versjonen installeres og erstatte den gamle.
 */
export function pythonMaInstalleres(aktiv: Pick<AktivPython, "id"> | null = lesAktivPython(), las: Pythonlas = PYTHON_LAS): boolean {
  return !aktiv || aktiv.id !== pythonId(las);
}

/** Om en installert Python er en eldre (eller annen) versjon enn låsen. Innstillinger viser da Oppdater. */
export function pythonKanOppdateres(aktiv: Pick<AktivPython, "id"> | null = lesAktivPython(), las: Pythonlas = PYTHON_LAS): boolean {
  return aktiv !== null && pythonMaInstalleres(aktiv, las);
}

/**
 * Om serveren skal installere Python i bakgrunnen når Leiv starter: brukeren har sagt ja, Leiv tilbyr Python her, og
 * versjonen i låsen er ikke installert (den mangler, eller en eldre versjon er installert). Uten et ja installeres
 * ingenting av seg selv, heller ikke etter at brukeren har avbrutt (`avbrytPythonForBrukeren`).
 */
export function skalInstallereVedOppstart(
  valg: LeivsPythonValg | undefined,
  tilbys: boolean = pythonTilbys(),
  aktiv: Pick<AktivPython, "id"> | null = lesAktivPython(),
  las: Pythonlas = PYTHON_LAS,
): boolean {
  return valg === "ja" && tilbys && pythonMaInstalleres(aktiv, las);
}

/** Nedlastingen i hele MB for plattformen (oppover), til veiviseren og Innstillinger. */
export function nedlastingMB(plattform: Pythonplattform | null = pythonplattform(), las: Pythonlas = PYTHON_LAS): number {
  const p = plattform ? las.plattformer[plattform] : undefined;
  return p ? Math.ceil(p.nedlastingBytes / 1e6) : 0;
}

/** Plassen Python bruker på disken etter installasjonen (anslag, MB), og plassen som trengs under installasjonen. */
export const DISK_MB = 300;
export const PLASS_MB = 500;

/* ---------- Feil ---------- */

export type Pythonfeilkode = "nett" | "sertifikat" | "proxy" | "plass" | "kontrollsum" | "test" | "installasjon" | "plattform" | "opptatt" | "avbrutt";

/** De norske feilmeldingene. Språkvasket med NB Borealis (sprakvask.json). */
export const PYTHONFEIL = {
  nett: "Leiv fikk ikke lastet ned Python. Sjekk nettforbindelsen og prøv igjen.",
  sertifikat: (vert: string) =>
    `Leiv fikk ikke sikker forbindelse til ${vert}. Det skjer ofte på nett med egen proxy, for eksempel på jobben. Prøv et annet nett, eller spør IT-avdelingen.`,
  proxy: "Nettet bruker en proxy, og den kan ikke Leiv bruke til nedlastingen. Prøv et annet nett, eller spør IT-avdelingen.",
  omdirigert: (vert: string) => `Nedlastingen ble sendt videre til et annet nettsted (${vert}), så Leiv stoppet den. Ingenting ble installert.`,
  plass: `Det er ikke nok ledig plass. Python trenger cirka ${PLASS_MB} MB under installasjonen.`,
  kontrollsum: (fil: string) => `${fil} stemte ikke med kontrollsummen i Leiv. Ingenting ble installert.`,
  test: "Python startet ikke etter installasjonen. Ingenting ble endret.",
  installasjon: "Leiv fikk ikke installert pakkene til Python. Ingenting ble endret.",
  plattform: "Python for Leiv finnes foreløpig bare for Mac.",
  opptatt: "Leiv installerer Python. Vent til det er ferdig.",
  avbrutt: "Installasjonen ble avbrutt. Ingenting ble endret.",
} as const;

export class Pythonfeil extends Error {
  constructor(
    readonly kode: Pythonfeilkode,
    melding: string,
  ) {
    super(melding);
    this.name = "Pythonfeil";
  }
}

/* ---------- Mapper og aktiv.json ---------- */

export const pythonMappe = () => stier.python;

export interface AktivPython {
  id: string;
  versjon: string;
  plattform: string;
  /** ISO 8601. */
  installert: string;
  /** Pakkene agentene får, med versjon. */
  pakker: Record<string, string>;
  /** Mappen med bin/ og lib/. */
  mappe: string;
  /** bin-mappen, som kommer først i PATH i kommandoene. */
  bin: string;
}

const GYLDIG_ID = /^\d+\.\d+\.\d+-\d{8}-\d+$/;
const pythonprogram = (bin: string) => path.join(bin, process.platform === "win32" ? "python.exe" : "python3");

/** Leivs Python, eller null når den ikke er installert (eller programfila mangler). */
export function lesAktivPython(): AktivPython | null {
  const a = lesJson<Partial<AktivPython> | null>(path.join(pythonMappe(), "aktiv.json"), null);
  if (!a || typeof a.id !== "string" || !GYLDIG_ID.test(a.id) || typeof a.versjon !== "string") return null;
  const mappe = path.join(pythonMappe(), a.id);
  const bin = path.join(mappe, process.platform === "win32" ? "" : "bin");
  if (!fs.existsSync(pythonprogram(bin))) return null;
  const pakker = a.pakker && typeof a.pakker === "object" ? Object.fromEntries(Object.entries(a.pakker).filter(([, v]) => typeof v === "string")) : {};
  return { id: a.id, versjon: a.versjon, plattform: String(a.plattform ?? ""), installert: String(a.installert ?? ""), pakker, mappe, bin };
}

/* ---------- Kilder ---------- */

const STANDARD_ARKIVKILDE = "https://github.com/astral-sh/python-build-standalone/releases/download";
const PBS_STI = "/astral-sh/python-build-standalone/releases/download/";
const PYPI = "https://files.pythonhosted.org";

/** Kildene. Testene kan peke dem til http://127.0.0.1:<port> (`godkjentOverstyring`), ingenting annet. */
export function pythonkilder(env: NodeJS.ProcessEnv = process.env): { arkiv: string; pypi: string; test: { arkiv?: string; pypi?: string } } {
  const arkiv = godkjentOverstyring(env.LEIV_PYTHON_KILDE);
  const pypi = godkjentOverstyring(env.LEIV_PYPI_KILDE);
  return { arkiv: arkiv ?? STANDARD_ARKIVKILDE, pypi: pypi ?? PYPI, test: { arkiv, pypi } };
}

const vertFor = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const opprinnelse = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

/** Adressen er godkjent for Python-arkivet: utgivelser fra python-build-standalone på github.com, eller GitHubs nedlastingsverter. */
export function godkjentArkivadresse(url: string, test?: string): boolean {
  try {
    const u = new URL(url);
    if (test) return u.origin === opprinnelse(test);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
    if (u.hostname === "github.com") return u.pathname.startsWith(PBS_STI) && !/%2f|%5c|\/\.\.?\//i.test(u.pathname);
    return (GITHUB_NEDLASTING as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

/** Adressen er godkjent for et hjul: bare files.pythonhosted.org med https. */
export function godkjentHjuladresse(url: string, test?: string): boolean {
  try {
    const u = new URL(url);
    if (test) return u.origin === opprinnelse(test);
    return u.protocol === "https:" && u.hostname === "files.pythonhosted.org" && !u.port && !u.username && !u.password && u.pathname.startsWith("/packages/");
  } catch {
    return false;
  }
}

/* ---------- Nedlasting ---------- */

/** Stopper nedlastingen når det ikke har kommet noe på så lenge. */
let STILLE_MS = 60_000;
/** Bare for testene. */
export function settStilletid(ms?: number): void {
  STILLE_MS = ms ?? 60_000;
}

/** Proxy satt i miljøet. Nodes fetch bruker den ikke, så nedlastingen feiler da ofte på nett som krever proxy. */
const harProxy = (env: NodeJS.ProcessEnv = process.env) => ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"].some((n) => Boolean(env[n]));

function nettfeil(e: unknown, url: string): Pythonfeil {
  if (nettfeilart(e) === "sertifikat") return new Pythonfeil("sertifikat", PYTHONFEIL.sertifikat(vertFor(url)));
  return harProxy() ? new Pythonfeil("proxy", PYTHONFEIL.proxy) : new Pythonfeil("nett", PYTHONFEIL.nett);
}

/**
 * Henter `url` og følger høyst fem omdirigeringer, hver kontrollert med `godkjent` før den følges. 407 (proxy som krever
 * innlogging) gir en egen melding.
 */
async function hentKontrollert(url: string, godkjent: (url: string) => boolean, signal: AbortSignal): Promise<Response> {
  let adresse = url;
  for (let hopp = 0; hopp <= 5; hopp++) {
    if (!godkjent(adresse)) throw new Pythonfeil("nett", PYTHONFEIL.omdirigert(vertFor(adresse) || "ukjent adresse"));
    let svar: Response;
    try {
      svar = await fetch(adresse, { signal, redirect: "manual", headers: { "user-agent": "Leiv" } });
    } catch (e) {
      if (signal.aborted) throw e;
      throw nettfeil(e, adresse);
    }
    if (svar.status >= 300 && svar.status < 400) {
      await svar.body?.cancel().catch(() => {});
      const neste = svar.headers.get("location");
      adresse = neste ? new URL(neste, adresse).href : "";
      if (!adresse) throw new Pythonfeil("nett", PYTHONFEIL.nett);
      continue;
    }
    if (!svar.ok) {
      await svar.body?.cancel().catch(() => {});
      throw svar.status === 407 || harProxy() ? new Pythonfeil("proxy", PYTHONFEIL.proxy) : new Pythonfeil("nett", PYTHONFEIL.nett);
    }
    return svar;
  }
  throw new Pythonfeil("nett", PYTHONFEIL.nett);
}

/**
 * Laster ned til `ut`, regner ut SHA-256 underveis og sammenligner med låsen. Stopper med en gang fila blir større enn
 * låsen sier. `ved` får antall nye byte.
 */
async function lastNed(
  url: string,
  ut: string,
  forventet: { fil: string; sha256: string; bytes: number },
  godkjent: (url: string) => boolean,
  valg: { signal: AbortSignal; ved: (nye: number) => void },
): Promise<void> {
  const stille = new AbortController();
  let vakt = setTimeout(() => stille.abort(), STILLE_MS);
  const signal = AbortSignal.any([valg.signal, stille.signal]);
  const forStor = () => new Pythonfeil("kontrollsum", PYTHONFEIL.kontrollsum(forventet.fil));
  try {
    const svar = await hentKontrollert(url, godkjent, signal);
    if (!svar.body) throw new Pythonfeil("nett", PYTHONFEIL.nett);
    if (Number(svar.headers.get("content-length")) > forventet.bytes) {
      await svar.body.cancel().catch(() => {});
      throw forStor();
    }
    const hash = crypto.createHash("sha256");
    let lastet = 0;
    const maaler = new Transform({
      transform(bit: Buffer, _k, ferdig) {
        if (lastet + bit.length > forventet.bytes) return ferdig(forStor());
        hash.update(bit);
        lastet += bit.length;
        clearTimeout(vakt);
        vakt = setTimeout(() => stille.abort(), STILLE_MS);
        valg.ved(bit.length);
        ferdig(null, bit);
      },
    });
    try {
      await pipeline(Readable.fromWeb(svar.body as unknown as WebReadableStream<Uint8Array>), maaler, fs.createWriteStream(ut, { mode: 0o600 }), { signal });
    } catch (e) {
      if (valg.signal.aborted || e instanceof Pythonfeil) throw e;
      if (erDiskFull(e)) throw new Pythonfeil("plass", PYTHONFEIL.plass);
      if (stille.signal.aborted) throw new Pythonfeil("nett", PYTHONFEIL.nett);
      throw nettfeil(e, url);
    }
    if (lastet !== forventet.bytes || hash.digest("hex") !== forventet.sha256) throw new Pythonfeil("kontrollsum", PYTHONFEIL.kontrollsum(forventet.fil));
  } catch (e) {
    if (stille.signal.aborted && !valg.signal.aborted && !(e instanceof Pythonfeil)) throw new Pythonfeil("nett", PYTHONFEIL.nett);
    throw e;
  } finally {
    clearTimeout(vakt);
  }
}

function sjekkLedigPlass(mappe: string): void {
  let ledig: number;
  try {
    const s = fs.statfsSync(mappe);
    ledig = Number(s.bavail) * Number(s.bsize);
  } catch {
    return;
  }
  if (ledig < PLASS_MB * 1024 * 1024) throw new Pythonfeil("plass", PYTHONFEIL.plass);
}

/* ---------- Installasjonen ---------- */

export type Pythonsteg = "forbereder" | "laster-ned" | "pakker-ut" | "installerer" | "tester" | "ferdig";

export interface Pythonfremdrift {
  steg: Pythonsteg;
  tekst: string;
  /** 0–1 for hele installasjonen. */
  andel: number;
}

export interface Pythonvalg {
  signal?: AbortSignal;
  ved?: (f: Pythonfremdrift) => void;
  /** true rett før versjonen flyttes på plass: da kan installasjonen ikke lenger avbrytes. */
  nesten?: (ja: boolean) => void;
  /** Bare testene: en annen lås og plattform enn maskinens. */
  las?: Pythonlas;
  plattform?: Pythonplattform;
}

/** pip-flaggene. Ingen nettverk, bare hjul med kjent SHA-256, ingen avhengigheter utover låsen og ferdige .pyc. */
export const PIP_FLAGG = [
  "--isolated",
  "--no-index",
  "--require-hashes",
  "--only-binary=:all:",
  "--no-deps",
  "--compile",
  "--no-input",
  "--no-cache-dir",
  "--disable-pip-version-check",
  "--no-warn-script-location",
] as const;

/** Teksten i EXTERNALLY-MANAGED (PEP 668): `pip install` i en kommando stopper med denne meldingen. */
export const EKSTERNT_STYRT =
  "Leivs Python har faste pakker (numpy, pandas, matplotlib, openpyxl, python-docx og python-pptx). Nye pakker kan ikke installeres fra kommandoer i Leiv.";

/** Det trygge miljøet til Python under installasjonen: ingen brukerinnstillinger, ingen brukerpakker og ikke noe nett. */
function installasjonsmiljo(staging: string): NodeJS.ProcessEnv {
  const hjem = sikreMappe(path.join(staging, "hjem"));
  const tmp = sikreMappe(path.join(staging, "tmp"));
  return {
    PATH: process.platform === "win32" ? (process.env.PATH ?? "") : "/usr/bin:/bin",
    HOME: hjem,
    USERPROFILE: hjem,
    TMPDIR: tmp,
    TMP: tmp,
    TEMP: tmp,
    PIP_CONFIG_FILE: os.devNull,
    PYTHONNOUSERSITE: "1",
    PYTHONUTF8: "1",
    MPLBACKEND: "Agg",
    MPLCONFIGDIR: tmp,
    ...(process.platform === "win32" && process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
  };
}

/**
 * Kjører Python i en egen prosessgruppe, så alt den starter, stoppes ved avbrudd. Gir avslutningskoden og utdataene.
 */
function kjorPython(
  python: string,
  args: string[],
  valg: { env: NodeJS.ProcessEnv; cwd: string; tidsgrenseMs: number; signal: AbortSignal },
): Promise<{ kode: number | null; stdout: string; stderr: string }> {
  return new Promise((ferdig, feil) => {
    const gruppe = process.platform !== "win32";
    let p: ReturnType<typeof startProgram>;
    try {
      p = startProgram(python, args, { env: valg.env, cwd: valg.cwd, detached: gruppe, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return feil(e);
    }
    let stdout = "";
    let stderr = "";
    p.stdout?.on("data", (d: Buffer) => {
      if (stdout.length < 1_000_000) stdout += d.toString("utf8");
    });
    p.stderr?.on("data", (d: Buffer) => {
      if (stderr.length < 1_000_000) stderr += d.toString("utf8");
    });
    const stopp = () => drep(p, true, gruppe);
    const tidsur = setTimeout(stopp, valg.tidsgrenseMs);
    valg.signal.addEventListener("abort", stopp, { once: true });
    if (valg.signal.aborted) stopp();
    p.on("error", (e) => {
      clearTimeout(tidsur);
      valg.signal.removeEventListener("abort", stopp);
      feil(e);
    });
    p.on("close", (kode) => {
      clearTimeout(tidsur);
      valg.signal.removeEventListener("abort", stopp);
      ferdig({ kode, stdout, stderr });
    });
  });
}

/**
 * Installerer Python og pakkene fra låsen. Gir den nye versjonen. Kaster `Pythonfeil` (eller avbruddet fra `signal`).
 * Den forrige versjonen beholdes til neste oppstart (`ryddPython`), siden en kommando kan bruke den akkurat nå.
 */
export async function installerPython(valg: Pythonvalg = {}): Promise<AktivPython> {
  const las = valg.las ?? PYTHON_LAS;
  const plattform = valg.plattform ?? (pythonTilbys() ? pythonplattform() : null);
  const pl = plattform ? las.plattformer[plattform] : undefined;
  if (!plattform || !pl) throw new Pythonfeil("plattform", PYTHONFEIL.plattform);
  const signal = valg.signal ?? new AbortController().signal;
  const ved = valg.ved ?? (() => {});
  const kilder = pythonkilder();
  const rot = sikreMappe(pythonMappe());
  const slipp = taLasIMappe(rot);
  if (!slipp) throw new Pythonfeil("opptatt", PYTHONFEIL.opptatt);
  let staging: string | undefined;
  try {
    ved({ steg: "forbereder", tekst: "Gjør klar …", andel: 0 });
    sjekkLedigPlass(rot);
    staging = path.join(rot, `.staging-${crypto.randomBytes(6).toString("hex")}`);
    fs.mkdirSync(staging, { mode: 0o700 });
    const env = installasjonsmiljo(staging);

    // 1. Nedlasting av arkivet og hjulene. Andelen går fra 0 til 0,7.
    const totalt = pl.nedlastingBytes;
    let lastet = 0;
    let sist = 0;
    const tekst = `Laster ned Python ${las.python.versjon} og pakkene …`;
    const nedlastet = (nye: number) => {
      lastet += nye;
      const naa = Date.now();
      if (naa - sist >= 250) {
        sist = naa;
        ved({ steg: "laster-ned", tekst, andel: 0.7 * Math.min(1, lastet / totalt) });
      }
    };
    ved({ steg: "laster-ned", tekst, andel: 0 });
    if (!/^[\w.+-]+\.tar\.gz$/.test(pl.arkiv.fil)) throw new Pythonfeil("kontrollsum", PYTHONFEIL.kontrollsum(pl.arkiv.fil));
    const arkiv = path.join(staging, "python.tar.gz");
    const arkivUrl = `${kilder.arkiv}/${las.python.utgivelse}/${encodeURIComponent(pl.arkiv.fil)}`;
    await lastNed(arkivUrl, arkiv, pl.arkiv, (u) => godkjentArkivadresse(u, kilder.test.arkiv), { signal, ved: nedlastet });

    const hjulmappe = sikreMappe(path.join(staging, "hjul"));
    for (const h of pl.hjul) {
      signal.throwIfAborted();
      if (!/^[\w.+-]+\.whl$/.test(h.fil) || !godkjentHjuladresse(h.url)) throw new Pythonfeil("kontrollsum", PYTHONFEIL.kontrollsum(h.fil));
      const url = `${kilder.pypi}${new URL(h.url).pathname}`;
      await lastNed(url, path.join(hjulmappe, h.fil), h, (u) => godkjentHjuladresse(u, kilder.test.pypi), { signal, ved: nedlastet });
    }

    // 2. Utpakking.
    ved({ steg: "pakker-ut", tekst: "Pakker ut Python …", andel: 0.72 });
    const ut = sikreMappe(path.join(staging, "ut"));
    try {
      await pakkUtTar(fs.createReadStream(arkiv).pipe(zlib.createGunzip()), ut, { signal, maksFiler: 20_000, maksBytes: 1024 ** 3 });
    } catch (e) {
      if (signal.aborted) throw e;
      if (erDiskFull(e)) throw new Pythonfeil("plass", PYTHONFEIL.plass);
      throw new Pythonfeil("kontrollsum", PYTHONFEIL.kontrollsum(pl.arkiv.fil));
    }
    fs.rmSync(arkiv, { force: true });
    const prefiks = path.join(ut, "python");
    const bin = path.join(prefiks, plattform.startsWith("win32") ? "" : "bin");
    const python = path.join(bin, plattform.startsWith("win32") ? "python.exe" : "python3");
    if (!fs.existsSync(python)) throw new Pythonfeil("test", PYTHONFEIL.test);
    const iArkivet = new Set(fs.readdirSync(bin));

    // 3. Pakkene med pip, uten nett.
    signal.throwIfAborted();
    ved({ steg: "installerer", tekst: "Installerer pakkene …", andel: 0.78 });
    const krav = path.join(staging, "krav.txt");
    fs.writeFileSync(krav, pl.hjul.map((h) => `${h.navn}==${h.versjon} --hash=sha256:${h.sha256}`).join("\n") + "\n");
    const kjor = async (args: string[], tidsgrenseMs: number) => {
      const r = await kjorPython(python, args, { env, cwd: staging!, tidsgrenseMs, signal });
      signal.throwIfAborted();
      if (/No space left on device|Errno 28/i.test(r.stderr)) throw new Pythonfeil("plass", PYTHONFEIL.plass);
      return r;
    };
    const pip = await kjor(["-I", "-m", "pip", "install", ...PIP_FLAGG, "--find-links", hjulmappe, "-r", krav], 15 * 60_000);
    if (pip.kode !== 0) {
      console.error(`Python for Leiv: pip avsluttet med kode ${pip.kode}: ${pip.stderr.trim().split("\n").slice(-3).join(" | ")}`);
      throw new Pythonfeil("installasjon", PYTHONFEIL.installasjon);
    }
    const sjekk = await kjor(["-I", "-m", "pip", "check", "--disable-pip-version-check", "--no-input"], 2 * 60_000);
    if (sjekk.kode !== 0) throw new Pythonfeil("installasjon", PYTHONFEIL.installasjon);
    fs.rmSync(hjulmappe, { recursive: true, force: true });

    // Programfilene pip lager i bin/ (f2py, fonttools …) har den midlertidige stien på første linje og slutter å virke
    // når mappen flyttes. De fjernes. Pythons egne (python3, pip3) regner ut stien selv.
    for (const navn of fs.readdirSync(bin)) if (!iArkivet.has(navn)) fs.rmSync(path.join(bin, navn), { recursive: true, force: true });

    // `pip install` fra en kommando stopper med Leivs egen melding (PEP 668).
    const [major, minor] = las.python.versjon.split(".");
    const stdlib = [path.join(prefiks, "lib", `python${major}.${minor}`), path.join(prefiks, "Lib")].find((m) => fs.existsSync(m));
    if (!stdlib) throw new Pythonfeil("test", PYTHONFEIL.test);
    fs.writeFileSync(path.join(stdlib, "EXTERNALLY-MANAGED"), `[externally-managed]\nError=${EKSTERNT_STYRT}\n`);

    // 4. Prøv at Python starter og at pakkene kan importeres.
    ved({ steg: "tester", tekst: "Tester Python …", andel: 0.95 });
    const prove = await kjor(["-I", "-c", "import sys, numpy, pandas, matplotlib, openpyxl, docx, pptx; print(sys.version.split()[0])"], 3 * 60_000);
    if (prove.kode !== 0 || prove.stdout.trim() !== las.python.versjon) throw new Pythonfeil("test", PYTHONFEIL.test);
    fs.rmSync(path.join(staging, "tmp"), { recursive: true, force: true });
    fs.rmSync(path.join(staging, "hjem"), { recursive: true, force: true });

    // 5. På plass. Fra nå kan installasjonen ikke avbrytes.
    signal.throwIfAborted();
    valg.nesten?.(true);
    const id = pythonId(las);
    const mal = path.join(rot, id);
    if (fs.existsSync(mal)) {
      const unna = path.join(rot, `.gammel-${id}-${crypto.randomBytes(4).toString("hex")}`);
      await flytt(mal, unna);
    }
    await flytt(prefiks, mal);
    const pakker = Object.fromEntries(las.pakker.map((n) => [n, pl.hjul.find((h) => h.navn === n)?.versjon ?? ""]));
    skrivAtomisk(
      path.join(rot, "aktiv.json"),
      JSON.stringify({ id, versjon: las.python.versjon, plattform, installert: new Date().toISOString(), pakker }, null, 2),
      0o644,
    );
    ved({ steg: "ferdig", tekst: `Python ${las.python.versjon} er installert.`, andel: 1 });
    const aktiv = lesAktivPython();
    if (!aktiv) throw new Pythonfeil("test", PYTHONFEIL.test);
    return aktiv;
  } catch (e) {
    if (signal.aborted) throw new Pythonfeil("avbrutt", PYTHONFEIL.avbrutt);
    if (e instanceof Pythonfeil) throw e;
    if (erDiskFull(e)) throw new Pythonfeil("plass", PYTHONFEIL.plass);
    throw e;
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    slipp();
  }
}

/**
 * Rydder ved oppstart: mapper fra avbrutte installasjoner (`.staging-*`), versjoner som er erstattet (`.gammel-*`) og
 * andre versjoner enn den aktive. Ved oppstart kjører ingen kommandoer som kan bruke dem.
 */
export function ryddPython(): string[] {
  const rot = pythonMappe();
  const aktiv = lesAktivPython();
  const slettet: string[] = [];
  let navn: string[];
  try {
    navn = fs.readdirSync(rot);
  } catch {
    return slettet;
  }
  // En installasjon som pågår i en annen prosess, har staging-mappen sin. Den får være.
  const slipp = taLasIMappe(rot);
  if (!slipp) return slettet;
  try {
    for (const n of navn) {
      if (n.startsWith(".staging-") || n.startsWith(".gammel-") || (GYLDIG_ID.test(n) && n !== aktiv?.id)) {
        fs.rmSync(path.join(rot, n), { recursive: true, force: true });
        slettet.push(n);
      }
    }
  } finally {
    slipp();
  }
  return slettet;
}

/** Fjerner Leivs Python. aktiv.json slettes først, så kommandoer slutter å bruke den med en gang. */
export async function fjernPython(): Promise<void> {
  const rot = pythonMappe();
  if (!fs.existsSync(rot)) return;
  const slipp = taLasIMappe(rot);
  if (!slipp) throw new Pythonfeil("opptatt", PYTHONFEIL.opptatt);
  try {
    fs.rmSync(path.join(rot, "aktiv.json"), { force: true });
    for (const n of fs.readdirSync(rot)) {
      if (!GYLDIG_ID.test(n) && !n.startsWith(".gammel-") && !n.startsWith(".staging-")) continue;
      // Flyttes unna først, så mappen er borte for kommandoer med en gang, også om slettingen tar tid.
      const unna = n.startsWith(".") ? path.join(rot, n) : path.join(rot, `.gammel-${n}-${crypto.randomBytes(4).toString("hex")}`);
      if (unna !== path.join(rot, n)) await flytt(path.join(rot, n), unna);
      await fs.promises.rm(unna, { recursive: true, force: true });
    }
  } finally {
    slipp();
  }
}

/* ---------- Installasjonen som pågår (serveren) ---------- */

export type Pythonhendelse =
  | ({ type: "fremdrift" } & Pythonfremdrift)
  | { type: "ferdig"; versjon: string }
  | { type: "feil"; melding: string; kode: Pythonfeilkode };

interface Pagaende {
  kontroller: AbortController;
  /** Siste steg: kan ikke avbrytes. */
  nesten: boolean;
  siste?: Pythonfremdrift;
  lyttere: Set<(h: Pythonhendelse) => void>;
}

let pagaende: Pagaende | null = null;
/** Feilen fra forrige forsøk, til Innstillinger (glemmes ved neste forsøk). Ikke avbrudd. */
let sisteFeil: { melding: string; kode: Pythonfeilkode } | null = null;

export const pythonInstallerer = (): Pythonfremdrift | null => (pagaende ? (pagaende.siste ?? { steg: "forbereder", tekst: "Gjør klar …", andel: 0 }) : null);
export const sistePythonfeil = () => sisteFeil;

/**
 * Starter installasjonen, eller følger med på den som pågår. Den fortsetter selv om den som startet den, kobler fra.
 * Gir et løfte som innfris når lytteren har fått «ferdig» eller «feil», og en funksjon som melder lytteren av.
 */
export function folgPythoninstallasjon(lytter: (h: Pythonhendelse) => void = () => {}, valg: Omit<Pythonvalg, "signal" | "ved" | "nesten"> = {}): {
  ferdig: Promise<void>;
  avmeld: () => void;
} {
  let slutt!: () => void;
  const ferdig = new Promise<void>((r) => (slutt = r));
  const egen = (h: Pythonhendelse) => {
    try {
      lytter(h);
    } catch {}
    if (h.type !== "fremdrift") slutt();
  };
  if (pagaende) {
    pagaende.lyttere.add(egen);
    if (pagaende.siste) egen({ type: "fremdrift", ...pagaende.siste });
  } else {
    const p: Pagaende = { kontroller: new AbortController(), nesten: false, lyttere: new Set([egen]) };
    pagaende = p;
    sisteFeil = null;
    const send = (h: Pythonhendelse) => {
      if (h.type === "fremdrift") p.siste = h;
      for (const f of p.lyttere) f(h);
    };
    void installerPython({ ...valg, signal: p.kontroller.signal, ved: (f) => send({ type: "fremdrift", ...f }), nesten: (ja) => (p.nesten = ja) })
      .then((aktiv) => {
        pagaende = null;
        send({ type: "ferdig", versjon: aktiv.versjon });
      })
      .catch((e: unknown) => {
        pagaende = null;
        const feil = e instanceof Pythonfeil ? e : new Pythonfeil("installasjon", PYTHONFEIL.installasjon);
        if (!(e instanceof Pythonfeil)) console.error(`Python for Leiv: ${e instanceof Error ? e.message : String(e)}`);
        if (feil.kode !== "avbrutt") sisteFeil = { melding: feil.message, kode: feil.kode };
        send({ type: "feil", melding: feil.message, kode: feil.kode });
      });
  }
  return { ferdig, avmeld: () => pagaende?.lyttere.delete(egen) };
}

/** Avbryter installasjonen som pågår. false når ingen pågår, eller når den er i siste steg og fullføres. */
export function avbrytPython(): boolean {
  if (!pagaende || pagaende.nesten) return false;
  pagaende.kontroller.abort();
  return true;
}

/**
 * Brukeren trykker Avbryt (POST /python/avbryt). Da fjernes også valget «ja», så Leiv ikke starter nedlastingen igjen av
 * seg selv neste gang Leiv starter. Innstillinger viser anbefalingen og Installer, som før brukeren sa ja. Avslutter Leiv
 * midt i installasjonen, brukes `avbrytPython`, og da står valget, så installasjonen fortsetter ved neste oppstart.
 */
export function avbrytPythonForBrukeren(): boolean {
  const avbrutt = avbrytPython();
  if (avbrutt) {
    oppdaterKonfig((k) => {
      if (k.leivsPython === "ja") delete k.leivsPython;
    });
  }
  return avbrutt;
}
