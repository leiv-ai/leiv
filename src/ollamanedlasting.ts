/**
 * «Last ned Ollama for meg» på Mac og Windows, uten Homebrew, winget eller administratorrettigheter.
 *
 * Leiv henter Ollamas egen, uendrede utgivelse fra GitHub og kontrollerer den før noe av den kjøres:
 * 1. Utgivelsen leses fra `api.github.com/repos/ollama/ollama/releases/latest` (bare https). Fila må ligge under
 *    `github.com/ollama/ollama/releases/download/<versjon>/<fil>`, og omdirigeringer følges bare til GitHubs egne
 *    nedlastingsverter (`GITHUB_NEDLASTING`). En omdirigering til en annen vert stopper nedlastingen.
 * 2. SHA-256 av fila må stemme med feltet `digest` GitHub oppgir for fila. Mangler summen, stopper installasjonen.
 * 3. Kodesignaturen må være Ollamas (src/agenter/signatur.ts): Developer ID med Team ID 3MU9H2V9Y9 på Mac, Authenticode
 *    utstedt til «Ollama Inc.» på Windows. Summen viser at fila er hel, signaturen viser hvem som har laget den.
 *
 * - Mac: `Ollama-darwin.zip` pakkes ut med macOS' eget `ditto` i en tom mappe, etter at arkivet er kontrollert
 *   (`zipoppforinger` og `zipfeil`: alt under `Ollama.app/`, ingen `..`, ingen filer bak en lenke, og de samme navnene
 *   for en utpakker som leser forfra som for en som leser katalogen). Utpakkingen skjer før signaturen kan kontrolleres,
 *   så denne kontrollen er vernet mot et ondsinnet arkiv med riktig kontrollsum. Appen legges i
 *   `~/Applications/Ollama.app` (ingen administratorrettigheter). Karantenemerket fjernes først når signaturen og
 *   Gatekeeper (notarisering og tilbakekalling, `spctl`) har godkjent appen. Tjenesten startes med
 *   `Contents/Resources/ollama serve` og et vasket miljø (se `startOllamaTjeneste` i ollama.ts), ikke med `open -a`:
 *   Ollama-appen spør da på engelsk om å flytte seg til /Programmer, og det krever et administratorpassord.
 * - Windows: `OllamaSetup.exe` installerer per bruker i `%LOCALAPPDATA%\Programs\Ollama` (PrivilegesRequired=lowest i
 *   Ollamas app/ollama.iss) og kjøres stille med de samme valgene som Ollamas eget skript (scripts/install.ps1):
 *   `/VERYSILENT /NORESTART /SUPPRESSMSGBOXES`. Fila lastes ned til en mappe under %LOCALAPPDATA%, som bare brukeren selv
 *   kan skrive i, så ingen andre kan bytte den ut mellom signaturkontrollen og kjøringen. Installasjonsprogrammet får
 *   Leivs Ollama-miljø (`ollamamiljo`: ingen nøkler, ingen skymodeller og Leivs adresse), fordi det starter Ollama-appen.
 *   Når installasjonsprogrammet først er startet, får det kjøre ferdig: å stoppe det midt i ville latt en halv
 *   installasjon bli liggende.
 * - Linux: Leiv installerer ikke selv (se `ollamaInstruks`).
 *
 * Svarer Ollama allerede på adressen, eller er Ollama installert (i /Programmer, ~/Applications,
 * %LOCALAPPDATA%\Programs\Ollama eller i PATH, se src/ollamasted.ts), lastes ingenting ned og ingenting overskrives:
 * Leiv starter den installerte i stedet, når signaturen eller plasseringen er godkjent. Nedlastingen kan avbrytes, og
 * ved en feil før installasjonen blir ingenting liggende.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { stier, sikreMappe } from "./stier.js";
import { godkjentOverstyring } from "./agenter/agentkopi.js";
import { kjorProgram } from "./agenter/prosess.js";
import { signaturkontroll, type Signaturavvik } from "./agenter/signatur.js";
import { egneModellnokler, kommandomiljo } from "./agenter/miljo.js";
import { lokalOllamaUrl, ollamamiljo, ollamaTilgjengelig, startOllamaTjeneste } from "./ollama.js";
import { BREWMAPPER, installertOllama, lokalAppdata, macApper, macTjeneste, windowsmappe, type InstallertOllama } from "./ollamasted.js";

/** Reserven brukeren får ved en feil: Ollamas egen nedlastingsside. */
export const OLLAMA_NEDLASTINGSSIDE = "https://ollama.com/download";

const STANDARD_UTGIVELSE = "https://api.github.com/repos/ollama/ollama/releases/latest";

/** Vertene GitHub sender en utgivelsesfil fra etter omdirigeringen fra github.com (sett 4.12.2026). */
export const GITHUB_NEDLASTING = ["release-assets.githubusercontent.com", "objects.githubusercontent.com"] as const;

/** Filen i utgivelsen for hver plattform. */
export const OLLAMA_FIL: Partial<Record<NodeJS.Platform, string>> = { darwin: "Ollama-darwin.zip", win32: "OllamaSetup.exe" };

/** Valgene Ollamas eget installasjonsskript bruker for en stille installasjon per bruker (scripts/install.ps1). */
export const WINDOWS_STILLE = ["/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES"];

/** Største fil Leiv laster ned når GitHub ikke oppgir størrelsen (OllamaSetup.exe er cirka 2 GB). */
const MAKS_NEDLASTING = 4 * 1024 ** 3;

/**
 * Miljøet til ditto og xattr: uten nøkler, også når brukeren har slått på «La kommandoer bruke nøkler fra miljøet».
 * Ingen av dem trenger nøkler.
 */
const rentMiljo = (env: NodeJS.ProcessEnv) => kommandomiljo(env, egneModellnokler(), false);

/** Ollama.app krever macOS 14 (LSMinimumSystemVersion i Info.plist i v0.40.21). macOS 14 er Darwin 23. */
const MINSTE_DARWIN = 23;

export type Ollamafeilkode = "plattform" | "pagar" | "nedlasting" | "kontrollsum" | "signatur" | "installasjon" | "start" | "plass";

export class Ollamafeil extends Error {
  constructor(
    readonly kode: Ollamafeilkode,
    melding: string,
  ) {
    super(melding);
    this.name = "Ollamafeil";
  }
}

export interface Ollamafremdrift {
  steg: "forbereder" | "laster-ned" | "kontrollerer" | "installerer" | "starter" | "ferdig";
  tekst: string;
  lastet?: number;
  totalt?: number;
}

/**
 * Det som avhenger av maskinen. Testene bytter det ut (falsk codesign, PowerShell og installasjonsprogram), slik
 * test/agentkopi-ekthet.test.ts gjør for agentene.
 */
export interface Ollamamaskin {
  plattform: NodeJS.Platform;
  /** Hjemmemappen (~/Applications ligger her). */
  hjem: string;
  /** Mappen for programmer for alle brukere på Mac: /Applications. */
  programmer: string;
  env: NodeJS.ProcessEnv;
  /** Homebrews mapper på Mac (se src/ollamasted.ts). */
  brewmapper: string[];
  /** Darwin-versjonen (os.release()). */
  osVersjon: string;
  /**
   * Signaturkontrollen (src/agenter/signatur.ts). Null når signaturen er godkjent, ellers grunnen og om kontrollen fikk
   * kjørt. `notarisert`: også Gatekeeper (Mac).
   */
  signatur: (filer: string[], valg: { dypt?: boolean; notarisert?: boolean }) => Promise<Signaturavvik | null>;
  /** Pakker ut zip-fila i mappen (Mac: /usr/bin/ditto -x -k). */
  pakkUt: (zip: string, mappe: string, signal?: AbortSignal) => Promise<void>;
  /** Kjører et program til det er ferdig (installasjonsprogrammet på Windows, xattr på Mac). Kaster aldri. */
  kjor: (fil: string, argumenter: string[], valg: { env: NodeJS.ProcessEnv; signal?: AbortSignal; tidsgrenseMs: number }) => Promise<{ kode: number | null }>;
  /** Starter Ollama-tjenesten i bakgrunnen (se `startOllamaTjeneste`). */
  start: (program: string, adresse: string) => void;
  /** Om Ollama svarer på adressen. */
  svarer: (adresse: string) => Promise<boolean>;
  vent: (ms: number) => Promise<void>;
  /** Brukeren Leiv kjører som (testene, se `trygPlassering` i src/ollamasted.ts). */
  uid?: number;
  /** Hvor lenge nedlastingen kan stå stille før den stoppes (testene). Standard: to minutter. */
  stilleMs?: number;
}

export function standardmaskin(): Ollamamaskin {
  return {
    plattform: process.platform,
    hjem: os.homedir(),
    programmer: "/Applications",
    env: process.env,
    brewmapper: BREWMAPPER,
    osVersjon: os.release(),
    signatur: (filer, valg) => signaturkontroll("ollama", filer, valg),
    pakkUt: async (zip, mappe, signal) => {
      const r = await kjorProgram("/usr/bin/ditto", ["-x", "-k", zip, mappe], { env: rentMiljo(process.env), tidsgrenseMs: 10 * 60_000, signal });
      if (r.kode !== 0) throw new Error((r.stderr || `kode ${r.kode}`).trim().slice(0, 200));
    },
    kjor: (fil, argumenter, valg) => kjorProgram(fil, argumenter, valg),
    start: (program, adresse) => void startOllamaTjeneste({ program, adresse }),
    svarer: ollamaTilgjengelig,
    vent: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

/* ---------- Adresser ---------- */

/** Kilden til utgivelsen. LEIV_OLLAMA_UTGIVELSE godtas bare som http://127.0.0.1:<port> (testene). */
export const ollamakilde = (env: NodeJS.ProcessEnv = process.env): string => godkjentOverstyring(env.LEIV_OLLAMA_UTGIVELSE) ?? STANDARD_UTGIVELSE;

/** Med en testkilde på 127.0.0.1 godtas bare den samme verten og porten. */
function testopprinnelse(kilde: string): string | null {
  return godkjentOverstyring(kilde) ? new URL(kilde).origin : null;
}

/**
 * Adressen til fila i utgivelsen: bare `https://github.com/ollama/ollama/releases/download/<versjon>/<fil>`, uten
 * brukernavn, port eller kodet skråstrek (den kunne blitt en ny mappe hos GitHub etter at stien er kontrollert her).
 */
export function godkjentOllamaadresse(url: string | undefined, kilde: string, fil: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const test = testopprinnelse(kilde);
    if (test) return u.origin === test && u.pathname.endsWith(`/${fil}`) ? u.href : null;
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hostname !== "github.com") return null;
    if (/%2f|%5c/i.test(u.pathname)) return null;
    const m = /^\/ollama\/ollama\/releases\/download\/([^/]+)\/([^/]+)$/.exec(u.pathname);
    if (m && m[1] !== ".." && m[1] !== "." && m[2] === fil) return u.href;
  } catch {}
  return null;
}

/**
 * En omdirigering godtas bare til en annen utgivelsesfil fra Ollama på github.com, eller til GitHubs egne
 * nedlastingsverter (`GITHUB_NEDLASTING`), alltid med https og uten brukernavn eller port.
 */
export function godkjentOmdirigering(url: string, kilde: string, fil: string): boolean {
  try {
    const u = new URL(url);
    const test = testopprinnelse(kilde);
    if (test) return u.origin === test;
    if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
    if (u.hostname === "github.com") return godkjentOllamaadresse(u.href, kilde, fil) !== null;
    return (GITHUB_NEDLASTING as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

const vertFor = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/* ---------- Nett ---------- */

const NEDLASTINGSFEIL = "Leiv fikk ikke lastet ned Ollama. Sjekk at du er koblet til internett, og prøv igjen.";
const PROV_SENERE = "Leiv fikk ikke lastet ned Ollama akkurat nå. Prøv igjen om litt.";
const PLASS = "Det er ikke nok ledig plass på disken til Ollama. Frigjør litt plass, og prøv igjen.";

/**
 * Henter `url` og følger høyst fem omdirigeringer, hver kontrollert med `godkjent` før den følges. fetch følger dem
 * ikke selv (`redirect: "manual"`), så ingen forespørsel går til en vert som ikke er godkjent.
 */
async function hentKontrollert(url: string, godkjent: (url: string) => boolean, signal: AbortSignal | undefined, tidsgrenseMs: number, accept?: string): Promise<Response> {
  const tid = AbortSignal.timeout(tidsgrenseMs);
  const samlet = signal ? AbortSignal.any([signal, tid]) : tid;
  let adresse = url;
  for (let hopp = 0; hopp <= 5; hopp++) {
    let svar: Response;
    try {
      svar = await fetch(adresse, { signal: samlet, redirect: "manual", headers: { "user-agent": "Leiv", ...(accept ? { accept } : {}) } });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new Ollamafeil("nedlasting", NEDLASTINGSFEIL);
    }
    if (svar.status >= 300 && svar.status < 400) {
      await svar.body?.cancel().catch(() => {});
      const neste = svar.headers.get("location");
      const absolutt = neste ? new URL(neste, adresse).href : "";
      if (!absolutt || !godkjent(absolutt)) {
        throw new Ollamafeil("nedlasting", `Nedlastingen ble sendt videre til et annet nettsted (${vertFor(absolutt) || "ukjent adresse"}), så Leiv stoppet den. Ingenting ble installert.`);
      }
      adresse = absolutt;
      continue;
    }
    if (!svar.ok) {
      await svar.body?.cancel().catch(() => {});
      // 403 og 429 fra api.github.com: for mange forespørsler fra samme adresse. Det går over av seg selv.
      throw new Ollamafeil("nedlasting", PROV_SENERE);
    }
    return svar;
  }
  throw new Ollamafeil("nedlasting", PROV_SENERE);
}

interface Utgivelsesfil {
  name?: string;
  browser_download_url?: string;
  digest?: string | null;
  size?: number;
}

/** Fila for plattformen i siste utgivelse, med adressen og SHA-256 kontrollert. */
export async function finnOllamautgivelse(plattform: NodeJS.Platform, signal?: AbortSignal, kilde = ollamakilde()): Promise<{ versjon: string; url: string; sha256: string; storrelse?: number; fil: string }> {
  const fil = OLLAMA_FIL[plattform];
  if (!fil) throw new Ollamafeil("plattform", "Leiv kan bare laste ned Ollama for deg på Mac og Windows.");
  const apiGodkjent = (url: string) => {
    const test = testopprinnelse(kilde);
    try {
      const u = new URL(url);
      return test ? u.origin === test : u.protocol === "https:" && u.hostname === "api.github.com" && !u.port && !u.username;
    } catch {
      return false;
    }
  };
  const svar = await hentKontrollert(kilde, apiGodkjent, signal, 30_000, "application/vnd.github+json");
  let utgivelse: { tag_name?: string; assets?: Utgivelsesfil[] };
  try {
    utgivelse = (await svar.json()) as typeof utgivelse;
  } catch {
    throw new Ollamafeil("nedlasting", PROV_SENERE);
  }
  const funnet = utgivelse.assets?.find((a) => a.name === fil);
  const url = godkjentOllamaadresse(funnet?.browser_download_url, kilde, fil);
  // Den nyeste utgivelsen kan være publisert før alle filene er lastet opp.
  if (!funnet || !url) throw new Ollamafeil("nedlasting", PROV_SENERE);
  const sha256 = String(funnet.digest ?? "").replace(/^sha256:/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Ollamafeil("kontrollsum", "Leiv fikk ikke kontrollert fila fra Ollama, så ingenting ble installert. Prøv igjen om litt.");
  }
  const versjon = String(utgivelse.tag_name ?? "").replace(/^v/, "");
  return { versjon, url, sha256, fil, ...(typeof funnet.size === "number" && funnet.size > 0 ? { storrelse: funnet.size } : {}) };
}

/** Stopper nedlastingen når det ikke har kommet noe på så lenge. Selve fila kan ta lang tid (cirka 2 GB på Windows). */
const STILLE_MS = 2 * 60_000;

/** Laster ned til `ut` og regner ut SHA-256 underveis. Fremdrift høyst hvert 250. ms. */
async function lastNed(url: string, ut: string, kilde: string, fil: string, valg: { signal?: AbortSignal; totalt?: number; stilleMs?: number; ved: (lastet: number, totalt?: number) => void }): Promise<string> {
  const stille = new AbortController();
  const STILLE = valg.stilleMs ?? STILLE_MS;
  let vakt = setTimeout(() => stille.abort(), STILLE);
  const signal = valg.signal ? AbortSignal.any([valg.signal, stille.signal]) : stille.signal;
  try {
    return await lastNedMedVakt(url, ut, kilde, fil, { ...valg, signal, bit: () => {
      clearTimeout(vakt);
      vakt = setTimeout(() => stille.abort(), STILLE);
    } });
  } catch (e) {
    if (stille.signal.aborted && !valg.signal?.aborted) throw new Ollamafeil("nedlasting", "Nedlastingen av Ollama stoppet opp. Sjekk at du er koblet til internett, og prøv igjen.");
    throw e;
  } finally {
    clearTimeout(vakt);
  }
}

/** For stor fil: mer enn GitHub oppga, eller mer enn `MAKS_NEDLASTING`. Stopper nedlastingen før disken fylles opp. */
const forStor = () => new Ollamafeil("kontrollsum", "Fila fra Ollama var større enn den skulle være, så Leiv stoppet nedlastingen. Ingenting ble installert.");

async function lastNedMedVakt(url: string, ut: string, kilde: string, fil: string, valg: { signal: AbortSignal; totalt?: number; ved: (lastet: number, totalt?: number) => void; bit: () => void }): Promise<string> {
  const svar = await hentKontrollert(url, (u) => godkjentOmdirigering(u, kilde, fil), valg.signal, 12 * 3_600_000);
  if (!svar.body) throw new Ollamafeil("nedlasting", NEDLASTINGSFEIL);
  const totalt = valg.totalt ?? (Number(svar.headers.get("content-length")) || undefined);
  const grense = Math.min(valg.totalt ?? MAKS_NEDLASTING, MAKS_NEDLASTING);
  if (Number(svar.headers.get("content-length")) > grense) {
    await svar.body.cancel().catch(() => {});
    throw forStor();
  }
  const hash = crypto.createHash("sha256");
  let lastet = 0;
  let sist = 0;
  const maaler = new Transform({
    transform(bit: Buffer, _k, ferdig) {
      if (lastet + bit.length > grense) return ferdig(forStor());
      hash.update(bit);
      lastet += bit.length;
      valg.bit();
      const naa = Date.now();
      if (naa - sist >= 250) {
        sist = naa;
        valg.ved(lastet, totalt);
      }
      ferdig(null, bit);
    },
  });
  try {
    await pipeline(Readable.fromWeb(svar.body as unknown as WebReadableStream<Uint8Array>), maaler, fs.createWriteStream(ut, { mode: 0o600 }), { signal: valg.signal });
  } catch (e) {
    if (valg.signal.aborted || e instanceof Ollamafeil) throw e;
    // Full disk er ikke en nettfeil. Andre feil fra disken heller ikke.
    const kode = (e as NodeJS.ErrnoException).code;
    if (kode === "ENOSPC" || kode === "EDQUOT") throw new Ollamafeil("plass", PLASS);
    if (kode === "EACCES" || kode === "EPERM" || kode === "EROFS") throw new Ollamafeil("installasjon", "Leiv fikk ikke lagret fila fra Ollama på disken. Ingenting ble installert.");
    throw new Ollamafeil("nedlasting", NEDLASTINGSFEIL);
  }
  valg.ved(lastet, totalt);
  return hash.digest("hex");
}

/* ---------- Zip ---------- */

export interface Zipoppforing {
  navn: string;
  lenke: boolean;
}

const lesFra = (fd: number, lengde: number, posisjon: number) => {
  const b = Buffer.alloc(lengde);
  if (fs.readSync(fd, b, 0, lengde, posisjon) !== lengde) throw new Error("ødelagt arkiv");
  return b;
};

/** Ekstrafeltene (id og innhold). Info-ZIP Unicode Path (0x7075) kunne gitt fila et annet navn hos en utpakker enn hos Leiv. */
function ekstrafelt(b: Buffer): Map<number, Buffer> {
  const ut = new Map<number, Buffer>();
  for (let p = 0; p + 4 <= b.length; ) {
    const id = b.readUInt16LE(p);
    const lengde = b.readUInt16LE(p + 2);
    if (p + 4 + lengde > b.length) throw new Error("ødelagt ekstrafelt");
    if (id === 0x7075) throw new Error("navn i ekstrafelt");
    ut.set(id, b.subarray(p + 4, p + 4 + lengde));
    p += 4 + lengde;
  }
  return ut;
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });

/**
 * Navnene i en zip-fil. Brukes til å kontrollere arkivet før `ditto` pakker det ut, og kaster en feil når fila ikke er en
 * zip-fil Leiv kan lese, eller når to utpakkere kunne sett forskjellig innhold:
 * - Navnene leses fra den sentrale katalogen (også zip64), og den lokale overskriften for hver fil må ha nøyaktig det
 *   samme navnet. En utpakker som leser arkivet forfra, ser da de samme navnene som en som leser katalogen.
 * - Oppføringene må ligge tett etter hverandre fra starten av fila fram til katalogen, uten hull eller overlapp, så
 *   ingen fil kan gjemme seg mellom to oppføringer.
 * - Navnene må være gyldig UTF-8 uten kontrolltegn (ASCII, eller UTF-8 med bit 11 satt), og ingen kryptering.
 */
export function zipoppforinger(fil: string): Zipoppforing[] {
  const fd = fs.openSync(fil, "r");
  try {
    const storrelse = fs.fstatSync(fd).size;
    const lengde = Math.min(storrelse, 65_557 + 20);
    const hale = lesFra(fd, lengde, storrelse - lengde);
    const slutt = hale.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (slutt < 0 || slutt + 22 > hale.length) throw new Error("ikke en zip-fil");
    let antall = hale.readUInt16LE(slutt + 10);
    let katalogStorrelse = hale.readUInt32LE(slutt + 12);
    let katalogStart = hale.readUInt32LE(slutt + 16);
    if (antall === 0xffff || katalogStorrelse === 0xffffffff || katalogStart === 0xffffffff) {
      // zip64: lokatoren ligger rett før slutten av katalogen og peker på zip64-slutten.
      const lokator = slutt - 20;
      if (lokator < 0 || hale.readUInt32LE(lokator) !== 0x07064b50) throw new Error("ukjent zip64");
      const z64 = Number(hale.readBigUInt64LE(lokator + 8));
      const b = lesFra(fd, 56, z64);
      if (b.readUInt32LE(0) !== 0x06064b50) throw new Error("ukjent zip64");
      antall = Number(b.readBigUInt64LE(32));
      katalogStorrelse = Number(b.readBigUInt64LE(40));
      katalogStart = Number(b.readBigUInt64LE(48));
    }
    if (katalogStart + katalogStorrelse > storrelse || katalogStorrelse > 64 * 1024 * 1024) throw new Error("ødelagt katalog");
    const katalog = lesFra(fd, katalogStorrelse, katalogStart);
    const oppforinger: (Zipoppforing & { rå: Buffer; start: number; komprimert: number; beskrivelse: boolean })[] = [];
    let p = 0;
    for (let i = 0; i < antall; i++) {
      if (p + 46 > katalog.length || katalog.readUInt32LE(p) !== 0x02014b50) throw new Error("ødelagt katalog");
      const laget = katalog.readUInt16LE(p + 4) >> 8;
      const flagg = katalog.readUInt16LE(p + 8);
      let komprimert = katalog.readUInt32LE(p + 20);
      let ukomprimert = katalog.readUInt32LE(p + 24);
      const navnLengde = katalog.readUInt16LE(p + 28);
      const ekstraLengde = katalog.readUInt16LE(p + 30);
      const kommentar = katalog.readUInt16LE(p + 32);
      const attributter = katalog.readUInt32LE(p + 38);
      let start = katalog.readUInt32LE(p + 42);
      if (p + 46 + navnLengde + ekstraLengde + kommentar > katalog.length) throw new Error("ødelagt katalog");
      const rå = katalog.subarray(p + 46, p + 46 + navnLengde);
      const ekstra = ekstrafelt(katalog.subarray(p + 46 + navnLengde, p + 46 + navnLengde + ekstraLengde));
      // zip64: de store verdiene står i ekstrafeltet 0x0001, i denne rekkefølgen, bare for dem som er 0xffffffff.
      const z = ekstra.get(0x0001);
      let zp = 0;
      const stor = (v: number) => {
        if (v !== 0xffffffff) return v;
        if (!z || zp + 8 > z.length) throw new Error("ødelagt zip64");
        const n = Number(z.readBigUInt64LE(zp));
        zp += 8;
        return n;
      };
      ukomprimert = stor(ukomprimert);
      komprimert = stor(komprimert);
      start = stor(start);
      if (flagg & 0x0001) throw new Error("kryptert");
      let navn: string;
      try {
        navn = UTF8.decode(rå);
      } catch {
        throw new Error("navn som ikke er UTF-8");
      }
      // Uten bit 11 er navnet i en gammel tegnkode (CP437), og da kunne utpakkeren lest et annet navn enn Leiv.
      if (!(flagg & 0x0800) && rå.some((x) => x >= 0x80)) throw new Error("navn uten UTF-8-merke");
      if (/[\u0000-\u001f\u007f]/.test(navn)) throw new Error("kontrolltegn i et navn");
      // Unix (3) og Mac OS X (19) lagrer filtypen i de øverste 16 bitene. 0o120000 er en symbolsk lenke.
      const lenke = (laget === 3 || laget === 19) && ((attributter >>> 16) & 0o170000) === 0o120000;
      oppforinger.push({ navn, lenke, rå, start, komprimert, beskrivelse: (flagg & 0x0008) !== 0 });
      p += 46 + navnLengde + ekstraLengde + kommentar;
    }

    // De lokale overskriftene, i rekkefølge fra starten av fila.
    const rekke = [...oppforinger].sort((a, b) => a.start - b.start);
    let neste = 0;
    for (const o of rekke) {
      if (o.start !== neste) throw new Error("hull eller overlapp i arkivet");
      const lokal = lesFra(fd, 30, o.start);
      if (lokal.readUInt32LE(0) !== 0x04034b50) throw new Error("ødelagt lokal overskrift");
      const ln = lokal.readUInt16LE(26);
      const le = lokal.readUInt16LE(28);
      if (!lesFra(fd, ln, o.start + 30).equals(o.rå)) throw new Error("ulike navn i katalogen og den lokale overskriften");
      if (le) ekstrafelt(lesFra(fd, le, o.start + 30 + ln));
      const dataSlutt = o.start + 30 + ln + le + o.komprimert;
      if (!o.beskrivelse) {
        neste = dataSlutt;
        continue;
      }
      // Databeskrivelsen etter fila (bit 3): valgfri signatur, CRC og størrelsene (4 eller 8 byte hver, med zip64).
      const deretter = rekke[rekke.indexOf(o) + 1]?.start ?? katalogStart;
      const signatur = dataSlutt + 4 <= storrelse && lesFra(fd, 4, dataSlutt).readUInt32LE(0) === 0x08074b50;
      const mulige = [12, 20].map((n) => dataSlutt + n + (signatur ? 4 : 0));
      if (!mulige.includes(deretter)) throw new Error("hull eller overlapp i arkivet");
      neste = deretter;
    }
    if (neste !== katalogStart) throw new Error("hull før katalogen");
    return oppforinger.map(({ navn, lenke }) => ({ navn, lenke }));
  } finally {
    fs.closeSync(fd);
  }
}

/** Navnet slik APFS sammenligner det: Unicode-normalisert (NFC) og uten forskjell på store og små bokstaver. */
const somApfs = (navn: string) => navn.normalize("NFC").toLowerCase();

/**
 * Hvorfor arkivet ikke kan pakkes ut trygt, eller null. Alt skal ligge under `Ollama.app/`, uten `..`, `.`, tomme
 * stideler (dobbel skråstrek), absolutte stier eller omvendt skråstrek, og ingen fil skal ligge bak en lenke i arkivet
 * (den kunne pekt ut av mappen). APFS skiller vanligvis ikke mellom store og små bokstaver eller mellom Unicode-formene
 * av samme tegn, så navnene sammenlignes på samme måte. To navn som blir like da, godtas heller ikke.
 */
export function zipfeil(oppforinger: Zipoppforing[]): string | null {
  if (!oppforinger.length) return "arkivet er tomt";
  const lenker = oppforinger.filter((o) => o.lenke).map((o) => somApfs(o.navn.replace(/\/$/, "")));
  const sett = new Set<string>();
  for (const o of oppforinger) {
    const deler = o.navn.split("/");
    // En mappe slutter med «/», og da er den siste delen tom. Ellers er en tom del en dobbel skråstrek.
    const tommeDeler = deler.slice(0, o.navn.endsWith("/") ? -1 : undefined).some((d) => d === "");
    if (deler[0] !== "Ollama.app" || tommeDeler || o.navn.includes("\\") || /[\u0000-\u001f\u007f]/.test(o.navn) || deler.some((d) => d === ".." || d === ".")) {
      return `uventet navn: ${o.navn.slice(0, 120)}`;
    }
    if (o.lenke && (deler.length < 3 || o.navn.endsWith("/"))) return `uventet lenke: ${o.navn.slice(0, 120)}`;
    const likt = somApfs(o.navn.replace(/\/$/, ""));
    if (sett.has(likt)) return `to like navn: ${o.navn.slice(0, 120)}`;
    sett.add(likt);
    if (lenker.some((l) => likt.startsWith(`${l}/`))) return `fil bak en lenke: ${o.navn.slice(0, 120)}`;
  }
  return null;
}

/* ---------- Installasjonen ---------- */

const finnes = (fil: string) => {
  try {
    return fs.statSync(fil).isFile();
  } catch {
    return false;
  }
};

let pagar = false;

/** Om en nedlasting av Ollama pågår nå. */
export const ollamaNedlastingPagar = () => pagar;

export interface Ollamaresultat {
  /** Tjenesteprogrammet. Tom når Ollama allerede svarte, uten at Leiv vet hvor den er installert. */
  program: string;
  /** true når Ollama var installert fra før, eller allerede kjørte, og ingenting ble lastet ned. */
  uendret?: boolean;
  versjon?: string;
}

/** Venter til Ollama svarer på adressen (høyst `sekunder`). `underveis.gjor` kjøres én gang etter `underveis.etter` sekunder. */
async function ventPaSvar(m: Ollamamaskin, adresse: string, sekunder: number, signal?: AbortSignal, underveis?: { etter: number; gjor: () => void }): Promise<boolean> {
  for (let i = 0; i < sekunder; i++) {
    signal?.throwIfAborted();
    if (await m.svarer(adresse)) return true;
    if (underveis && i === underveis.etter) underveis.gjor();
    await m.vent(1000);
  }
  return m.svarer(adresse);
}

/** Ollama er installert, men svarer ikke. Teksten viser til knappen brukeren trykket på, som prøver på nytt. */
export const SVARER_IKKE = "Ollama er installert, men svarer ikke ennå. Vent litt og trykk på knappen igjen.";

/** Signaturkontrollen fikk ikke kjørt (for eksempel fordi PowerShell er sperret). Da vet ikke Leiv om fila er ekte. */
const KONTROLL_KJORTE_IKKE = "Leiv fikk ikke kontrollert fila på denne maskinen, så ingenting ble installert. Last ned Ollama fra ollama.com i stedet.";

/** Signaturen er feil, eller Gatekeeper avviste appen. */
const IKKE_FRA_OLLAMA = "Fila var ikke som den skulle være, så Leiv installerte ingenting. Prøv igjen om litt, eller last ned Ollama fra ollama.com.";

const signaturfeilFor = (avvik: Signaturavvik) => new Ollamafeil("signatur", avvik.kjorte ? IKKE_FRA_OLLAMA : KONTROLL_KJORTE_IKKE);

/** Starter en Ollama som finnes, og venter til den svarer. */
async function startOgVent(m: Ollamamaskin, program: string, adresse: string, ved: (f: Ollamafremdrift) => void, signal?: AbortSignal): Promise<void> {
  ved({ steg: "starter", tekst: "Starter Ollama …" });
  if (await m.svarer(adresse)) return;
  m.start(program, adresse);
  if (!(await ventPaSvar(m, adresse, 30, signal))) throw new Ollamafeil("start", SVARER_IKKE);
}

/**
 * En Ollama som er installert fra før: signaturen kontrolleres før den startes, der den skal (Ollama-appen og alt på
 * Windows, se src/ollamasted.ts). Gir "last-ned" når Leiv heller skal installere Ollama selv:
 * - Windows: en `ollama.exe` som ikke er signert av Ollama (for eksempel en halv installasjon), startes ikke. Ollamas
 *   installasjonsprogram installerer da på nytt i %LOCALAPPDATA%\Programs\Ollama.
 * - Mac: Leiv overskriver aldri en app som finnes, og stopper med en forklaring.
 */
async function brukInstallert(m: Ollamamaskin, fra: InstallertOllama, adresse: string, ved: (f: Ollamafremdrift) => void, signal?: AbortSignal): Promise<Ollamaresultat | "last-ned"> {
  if (fra.kontroll === "signatur") {
    const avvik = await m.signatur([fra.program], {});
    if (avvik && !avvik.kjorte) throw new Ollamafeil("signatur", KONTROLL_KJORTE_IKKE);
    if (avvik && m.plattform === "win32") {
      ved({ steg: "forbereder", tekst: "Ollama på maskinen ser ikke ut til å være fra Ollama. Leiv installerer Ollama på nytt …" });
      return "last-ned";
    }
    if (avvik) {
      const mappe = fra.app ? path.dirname(fra.app) : path.dirname(fra.program);
      throw new Ollamafeil(
        "signatur",
        `Ollama i mappen ${mappe} er ikke signert av Ollama, så Leiv starter den ikke. Flytt den til papirkurven og trykk på knappen igjen, eller last ned Ollama fra ollama.com.`,
      );
    }
  }
  await startOgVent(m, fra.program, adresse, ved, signal);
  ved({ steg: "ferdig", tekst: "Ollama var allerede installert og kjører nå." });
  return { program: fra.program, uendret: true };
}

function ledigPlass(mappe: string): number | null {
  try {
    const s = fs.statfsSync(mappe);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** rename, og `ditto` når mappene er på hver sin disk (EXDEV). ditto tar med lenker og signaturene i appen. */
async function flyttApp(m: Ollamamaskin, fra: string, til: string, signal?: AbortSignal): Promise<void> {
  try {
    fs.renameSync(fra, til);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    const r = await m.kjor("/usr/bin/ditto", [fra, til], { env: rentMiljo(m.env), signal, tidsgrenseMs: 10 * 60_000 });
    if (r.kode !== 0) {
      fs.rmSync(til, { recursive: true, force: true });
      throw new Ollamafeil("installasjon", "Leiv fikk ikke lagt Ollama i mappen Programmer i hjemmemappen din. Ingenting ble installert.");
    }
  }
}

/**
 * Mappen nedlastingen legges i. Windows: under %LOCALAPPDATA%, som arver tilgangen til brukerens egen profil. Ligger
 * Leivs datamappe (LEIV_HJEM) på en annen disk, kan andre brukere ofte skrive der, og da kunne de byttet ut
 * OllamaSetup.exe etter at signaturen var godkjent. Mac: Leivs egen tmp-mappe (mkdtemp gir 0700).
 */
function stagingrot(m: Ollamamaskin): string {
  return m.plattform === "win32" ? path.join(lokalAppdata(m), "Leiv", "nedlasting") : stier.tmp;
}

/**
 * Laster ned, kontrollerer og installerer Ollama, og starter tjenesten på `adresse` (Leivs Ollama-adresse). Svarer
 * Ollama allerede, eller finnes Ollama fra før, lastes ingenting ned. Kaster `Ollamafeil` med en norsk tekst, eller en
 * AbortError når `signal` avbryter.
 */
export async function lastNedOllama(valg: { adresse: string; ved: (f: Ollamafremdrift) => void; signal?: AbortSignal; maskin?: Partial<Ollamamaskin>; kilde?: string }): Promise<Ollamaresultat> {
  const m: Ollamamaskin = { ...standardmaskin(), ...valg.maskin };
  const { signal, ved } = valg;
  const kilde = valg.kilde ?? ollamakilde(m.env);
  const fil = OLLAMA_FIL[m.plattform];
  if (!fil) throw new Ollamafeil("plattform", "Leiv kan bare laste ned Ollama for deg på Mac og Windows.");
  const adresse = lokalOllamaUrl(valg.adresse);
  if (!adresse) {
    throw new Ollamafeil("plattform", "Leiv er satt opp til å bruke Ollama på en annen maskin. Gå til Innstillinger › Språk og Borealis og velg Ollama på denne maskinen først.");
  }
  if (pagar) throw new Ollamafeil("pagar", "Leiv laster allerede ned Ollama. Vent til det er ferdig.");
  pagar = true;
  try {
    ved({ steg: "forbereder", tekst: "Gjør klar …" });
    const fra = installertOllama(m);
    // Ollama kjører allerede (for eksempel i Docker, eller startet fra en annen mappe): ingenting å laste ned.
    if (await m.svarer(adresse)) {
      ved({ steg: "ferdig", tekst: "Ollama kjører allerede." });
      return { program: fra?.program ?? "", uendret: true };
    }
    // En Ollama som finnes fra før, overskrives aldri. Den startes i stedet.
    if (fra) {
      const r = await brukInstallert(m, fra, adresse, ved, signal);
      if (r !== "last-ned") return r;
    }
    if (m.plattform === "darwin" && Number(m.osVersjon.split(".")[0]) < MINSTE_DARWIN) {
      throw new Ollamafeil("plattform", "Ollama krever macOS 14 (Sonoma) eller nyere. Oppdater macOS først.");
    }

    const utg = await finnOllamautgivelse(m.plattform, signal, kilde);
    const rot = sikreMappe(stagingrot(m));
    const plass = ledigPlass(rot);
    // Nedlastingen og det som pakkes ut eller installeres: cirka tre ganger fila (Mac) eller fire ganger (Windows).
    const trengs = (utg.storrelse ?? 0) * (m.plattform === "win32" ? 4 : 3);
    if (plass !== null && trengs > 0 && plass < trengs) {
      throw new Ollamafeil("plass", `Det er ikke nok ledig plass på disken. Ollama trenger cirka ${Math.ceil(trengs / 1e9)} GB. Frigjør litt plass, og prøv igjen.`);
    }
    const staging = fs.mkdtempSync(path.join(rot, "ollama-"));
    try {
      const nedlasting = path.join(staging, utg.fil);
      const tekst = "Laster ned Ollama …";
      ved({ steg: "laster-ned", tekst, lastet: 0, ...(utg.storrelse ? { totalt: utg.storrelse } : {}) });
      const sha = await lastNed(utg.url, nedlasting, kilde, utg.fil, {
        signal,
        totalt: utg.storrelse,
        stilleMs: m.stilleMs,
        ved: (lastet, totalt) => ved({ steg: "laster-ned", tekst, lastet, ...(totalt ? { totalt } : {}) }),
      });

      ved({ steg: "kontrollerer", tekst: "Kontrollerer at fila er hel og kommer fra Ollama …" });
      if (sha !== utg.sha256) {
        throw new Ollamafeil("kontrollsum", "Fila fra Ollama ble ikke lastet ned riktig, så Leiv installerte ingenting. Prøv igjen.");
      }
      const ikkeSomForventet = () => new Ollamafeil("installasjon", IKKE_FRA_OLLAMA);

      if (m.plattform === "darwin") {
        let feil: string | null;
        try {
          feil = zipfeil(zipoppforinger(nedlasting));
        } catch {
          feil = "kan ikke leses";
        }
        if (feil) throw ikkeSomForventet();
        const ut = path.join(staging, "ut");
        fs.mkdirSync(ut, { mode: 0o700 });
        ved({ steg: "kontrollerer", tekst: "Pakker ut og kontrollerer Ollama …" });
        try {
          await m.pakkUt(nedlasting, ut, signal);
        } catch (e) {
          if (signal?.aborted) throw e;
          throw new Ollamafeil("installasjon", "Leiv fikk ikke pakket ut Ollama, så ingenting ble installert. Prøv igjen, eller last ned Ollama fra ollama.com.");
        }
        fs.rmSync(nedlasting, { force: true });
        const app = path.join(ut, "Ollama.app");
        const innhold = fs.readdirSync(ut);
        const program = macTjeneste(app);
        if (innhold.length !== 1 || innhold[0] !== "Ollama.app" || !fs.lstatSync(app).isDirectory() || !fs.lstatSync(program, { throwIfNoEntry: false })?.isFile()) {
          throw ikkeSomForventet();
        }
        // Hele appen (`--deep`, og Gatekeeper: notarisering og tilbakekalling) og tjenesteprogrammet Leiv starter, før noe
        // av det kjøres. spctl vurderer appen slik Gatekeeper gjør når brukeren åpner en app fra nettet.
        const avvik = (await m.signatur([app], { dypt: true, notarisert: true })) ?? (await m.signatur([program], {}));
        if (avvik) throw signaturfeilFor(avvik);
        signal?.throwIfAborted();

        ved({ steg: "installerer", tekst: "Legger Ollama i Programmer …" });
        // Først nå, med godkjent signatur: macOS skal ikke spørre om appen fra nettet.
        await m.kjor("/usr/bin/xattr", ["-dr", "com.apple.quarantine", app], { env: rentMiljo(m.env), tidsgrenseMs: 60_000 }).catch(() => {});
        const mal = path.join(m.hjem, "Applications", "Ollama.app");
        // Kan ha kommet til mens Leiv lastet ned. Da beholdes den som er der.
        const kommetTil = macApper(m).some((a) => fs.existsSync(a)) ? installertOllama(m) : null;
        if (kommetTil) {
          const r = await brukInstallert(m, kommetTil, adresse, ved, signal);
          if (r !== "last-ned") return r;
        }
        fs.mkdirSync(path.dirname(mal), { recursive: true });
        await flyttApp(m, app, mal, signal);
        await startOgVent(m, macTjeneste(mal), adresse, ved, signal);
        ved({ steg: "ferdig", tekst: "Ollama er installert og kjører. Leiv starter Ollama når Leiv starter." });
        return { program: macTjeneste(mal), versjon: utg.versjon };
      }

      // Windows: installasjonsprogrammet startes ikke før signaturen er godkjent.
      const avvik = await m.signatur([nedlasting], {});
      if (avvik) throw signaturfeilFor(avvik);
      signal?.throwIfAborted();
      ved({ steg: "installerer", tekst: "Installerer Ollama. Dette kan ta noen minutter, og kan ikke avbrytes …" });
      // Uten `signal`: et installasjonsprogram som stoppes midt i, etterlater en halv installasjon uten avinstallering.
      // Miljøet er Ollamas (`ollamamiljo`), fordi installasjonsprogrammet starter Ollama-appen, som arver det.
      const r = await m.kjor(nedlasting, WINDOWS_STILLE, { env: ollamamiljo(adresse, m.env), tidsgrenseMs: 30 * 60_000 });
      if (r.kode !== 0) {
        throw new Ollamafeil("installasjon", "Installasjonen av Ollama stoppet, og Ollama kan være delvis installert. Trykk på knappen igjen for å installere på nytt, eller last ned Ollama fra ollama.com.");
      }
      signal?.throwIfAborted();
      const program = path.join(windowsmappe(m), "ollama.exe");
      ved({ steg: "starter", tekst: "Starter Ollama …" });
      // Installasjonsprogrammet starter Ollama-appen selv. Svarer den ikke etter 15 sekunder, starter Leiv tjenesten.
      const svarte = await ventPaSvar(m, adresse, 60, signal, { etter: 15, gjor: () => (finnes(program) ? m.start(program, adresse) : undefined) });
      if (!svarte) throw new Ollamafeil("start", SVARER_IKKE);
      ved({ steg: "ferdig", tekst: "Ollama er installert og kjører. Ollama starter av seg selv når du logger på Windows." });
      return { program, versjon: utg.versjon };
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  } finally {
    pagar = false;
  }
}
