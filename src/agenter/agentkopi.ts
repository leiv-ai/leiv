/**
 * Leivs egne kopier av Claude Code og Codex. Leiv laster ned leverandørens *uendrede*
 * utgivelse fra leverandørens egen server, kontrollerer SHA-256 mot leverandørens kontrollsum, tester `--version` i et
 * tomt HOME og legger kopien i `~/.leiv/agenter/<agent>/<versjon>/`. Ingen installasjonsskript, ingen `npm install -g`
 * og ingen `claude install`: brukerens system endres ikke.
 *
 * - Claude Code: `downloads.claude.ai/claude-code-releases` → `stable` (reserve `latest`) → `manifest.json` og
 *   `manifest.zst.json` → `<plattform>/claude.zst` → SHA-256 av zst-fila → zstd → SHA-256 av programfila.
 * - Codex: `releases.openai.com/codex/channels/latest` → `codex-package-<arch>-<system>.tar.gz` → SHA-256 mot `digest`
 *   (og `codex-package_SHA256SUMS`) → egen tar-leser (tar.ts) → `codex-package.json` → `entrypoint`.
 * - PortableGit (bare Windows, bare Claude Code): `api.github.com/repos/git-for-windows/git/releases/latest` →
 *   `PortableGit-*.7z.exe` fra en utgivelse av git-for-windows/git → SHA-256 → Authenticode før arkivet startes.
 *
 * Én installasjon om gangen per agent (fillås `.las`), utpakking i `.staging-<tilfeldig>/`, `rename` på plass og
 * `aktiv.json` byttes med `rename`. Forrige versjon beholdes. Ved feil blir ingenting liggende.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import zlib from "node:zlib";
import { stier, lesJson, sikreMappe, skrivAtomisk } from "../stier.js";
import type { AgentId, Agentfeilkode, Agentfremdrift } from "./typer.js";
import { TIDSGRENSER, kjorProgram, lesVersjon, prosessLever, sammenlignVersjon, startProgram } from "./prosess.js";
import { claudeMiljo, codexMiljo, type PortableGit } from "./miljo.js";
import { pakkUtTar, Tarfeil } from "./tar.js";
import { UTGIVER, signaturfeil, type Utgiverid } from "./signatur.js";

/** Den eldste versjonen der det Leiv bruker, finnes. */
export const MINSTE_VERSJON: Record<AgentId, string> = {
  // `auth status --json` med `loginExpiresAt` kom i 2.1.318.
  "claude-code": "2.1.318",
  // `default_tools_approval_mode` og app-serverens innlogging er prøvd med 0.172.0 (…/innlogging/codex.md).
  codex: "0.172.0",
};

export const AGENTNAVN: Record<AgentId, "Claude Code" | "Codex"> = { "claude-code": "Claude Code", codex: "Codex" };

/** Plass som trengs under installasjonen (nedlasting + utpakket), i MB (cirka 400 og 500 MB utpakket). */
const PLASS_MB: Record<AgentId, number> = { "claude-code": 550, codex: 750 };
const PLASS_GIT_MB = 450;

export class Agentkopifeil extends Error {
  constructor(
    readonly kode: Agentfeilkode,
    melding: string,
  ) {
    super(melding);
    this.name = "Agentkopifeil";
  }
}

/* ---------- Kilder ---------- */

const STANDARD_KILDER = {
  claude: "https://downloads.claude.ai/claude-code-releases",
  codex: "https://releases.openai.com/codex/channels/latest",
  git: "https://api.github.com/repos/git-for-windows/git/releases/latest",
};

/** En overstyring godtas bare når den peker på http://127.0.0.1:<port> (testene). */
export function godkjentOverstyring(verdi: string | undefined): string | undefined {
  if (!verdi) return undefined;
  try {
    const u = new URL(verdi);
    if (u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port !== "" && !u.username && !u.password) return verdi.replace(/\/+$/, "");
  } catch {}
  return undefined;
}

export function kilder(env: NodeJS.ProcessEnv = process.env): { claude: string; codex: string; git: string } {
  return {
    claude: godkjentOverstyring(env.LEIV_CLAUDE_UTGIVELSER) ?? STANDARD_KILDER.claude,
    codex: godkjentOverstyring(env.LEIV_CODEX_KANAL) ?? STANDARD_KILDER.codex,
    git: godkjentOverstyring(env.LEIV_GIT_UTGIVELSER) ?? STANDARD_KILDER.git,
  };
}

const vertFor = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/* ---------- Plattform ---------- */

function erMusl(): boolean {
  if (process.platform !== "linux") return false;
  try {
    const rapport = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined;
    return !rapport?.header?.glibcVersionRuntime;
  } catch {
    return false;
  }
}

/** Plattformnøkkelen i Anthropics manifest: darwin-arm64, win32-x64, linux-x64-musl osv. Null når den ikke finnes. */
export function claudePlattform(plattform: NodeJS.Platform = process.platform, arch: string = process.arch, musl = erMusl()): string | null {
  const a = arch === "arm64" ? "arm64" : arch === "x64" ? "x64" : null;
  if (!a) return null;
  if (plattform === "darwin") return `darwin-${a}`;
  if (plattform === "win32") return `win32-${a}`;
  if (plattform === "linux") return `linux-${a}${musl ? "-musl" : ""}`;
  return null;
}

/** Målet i Codex-pakkene: codex-package-<mål>.tar.gz. */
export function codexMal(plattform: NodeJS.Platform = process.platform, arch: string = process.arch): string | null {
  const cpu = arch === "arm64" ? "aarch64" : arch === "x64" ? "x86_64" : null;
  if (!cpu) return null;
  if (plattform === "darwin") return `${cpu}-apple-darwin`;
  if (plattform === "win32") return `${cpu}-pc-windows-msvc`;
  if (plattform === "linux") return `${cpu}-unknown-linux-musl`;
  return null;
}

const exe = (navn: string) => (process.platform === "win32" ? `${navn}.exe` : navn);

/* ---------- Mapper og aktiv.json ---------- */

export const agentMappe = (id: AgentId) => path.join(stier.agenter, id);

export interface Aktivkopi {
  versjon: string;
  /** Absolutt sti til programfila. */
  sti: string;
  /** SHA-256 av det som ble lastet ned (Claude: programfila, Codex: tar.gz-pakken). */
  sha256: string;
  /** ISO 8601. */
  installert: string;
  /** Versjonen før denne. Beholdes for turer som fortsatt bruker den. */
  forrige?: string;
}

/** Leivs aktive kopi, eller null når den mangler eller programfila ikke finnes. */
export function lesAktiv(id: AgentId): Aktivkopi | null {
  const a = lesJson<Partial<Aktivkopi> | null>(path.join(agentMappe(id), "aktiv.json"), null);
  if (!a || typeof a.versjon !== "string" || typeof a.sti !== "string" || !/^\d+\.\d+\.\d+$/.test(a.versjon)) return null;
  const sti = path.resolve(a.sti);
  const inni = sti.startsWith(path.resolve(agentMappe(id)) + path.sep);
  if (!inni || !fs.existsSync(sti)) return null;
  return { versjon: a.versjon, sti, sha256: String(a.sha256 ?? ""), installert: String(a.installert ?? ""), ...(a.forrige ? { forrige: a.forrige } : {}) };
}

function skrivAktiv(id: AgentId, a: Aktivkopi): void {
  skrivAtomisk(path.join(agentMappe(id), "aktiv.json"), JSON.stringify(a, null, 2), 0o644);
}

/** Når Leiv sist sjekket nyeste versjon, og hva den var. */
export interface Sjekket {
  tid: string;
  nyeste?: string;
}

export function lesSjekket(id: AgentId): Sjekket | null {
  const s = lesJson<Partial<Sjekket> | null>(path.join(agentMappe(id), "sjekket.json"), null);
  return s && typeof s.tid === "string" ? { tid: s.tid, ...(typeof s.nyeste === "string" ? { nyeste: s.nyeste } : {}) } : null;
}

function skrivSjekket(id: AgentId, s: Sjekket): void {
  sikreMappe(agentMappe(id));
  skrivAtomisk(path.join(agentMappe(id), "sjekket.json"), JSON.stringify(s));
}

/* ---------- Lås ---------- */

const LAS_MAKS_ALDER_MS = 30 * 60_000;

/**
 * Tar låsen for en installasjon (`.las`, opprettet med `wx`, innhold `{ pid, tid }`). En lås fra en død prosess eller
 * eldre enn 30 minutter fjernes. Gir en funksjon som slipper låsen, eller null når en annen installasjon pågår.
 */
export function taLas(id: AgentId, navn = ".las"): (() => void) | null {
  return taLasIMappe(agentMappe(id), navn);
}

/** Som `taLas`, for en vilkårlig mappe (også Python for Leiv, src/python/installasjon.ts). */
export function taLasIMappe(mappe: string, navn = ".las"): (() => void) | null {
  const fil = path.join(sikreMappe(mappe), navn);
  for (let forsok = 0; forsok < 2; forsok++) {
    try {
      const fd = fs.openSync(fil, "wx", 0o600);
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, tid: new Date().toISOString() }));
      fs.closeSync(fd);
      let sluppet = false;
      return () => {
        if (sluppet) return;
        sluppet = true;
        try {
          const innhold = JSON.parse(fs.readFileSync(fil, "utf8")) as { pid?: number };
          if (innhold.pid === process.pid) fs.rmSync(fil, { force: true });
        } catch {}
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let gammel = true;
      try {
        const innhold = JSON.parse(fs.readFileSync(fil, "utf8")) as { pid?: number; tid?: string };
        const alder = Date.now() - Date.parse(innhold.tid ?? "");
        gammel = !(typeof innhold.pid === "number" && prosessLever(innhold.pid) && alder < LAS_MAKS_ALDER_MS);
      } catch {}
      if (!gammel) return null;
      fs.rmSync(fil, { force: true });
    }
  }
  return null;
}

/* ---------- Nett ---------- */

async function hent(url: string, signal: AbortSignal | undefined, tidsgrenseMs = TIDSGRENSER.oppslag): Promise<Response> {
  const tid = AbortSignal.timeout(tidsgrenseMs);
  let svar: Response;
  try {
    svar = await fetch(url, { signal: signal ? AbortSignal.any([signal, tid]) : tid, redirect: "follow", headers: { "user-agent": "Leiv" } });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Agentkopifeil("nedlasting-feilet", `Nedlastingen fra ${vertFor(url)} feilet. Sjekk nettet og prøv igjen.`);
  }
  if (!svar.ok) {
    await svar.body?.cancel().catch(() => {});
    throw new Agentkopifeil("nedlasting-feilet", `Nedlastingen fra ${vertFor(url)} feilet (HTTP ${svar.status}). Sjekk nettet og prøv igjen.`);
  }
  return svar;
}

const hentTekst = async (url: string, signal?: AbortSignal) => (await (await hent(url, signal)).text()).trim();
async function hentJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const tekst = await (await hent(url, signal)).text();
  try {
    return JSON.parse(tekst) as T;
  } catch {
    throw new Agentkopifeil("nedlasting-feilet", `${vertFor(url)} svarte med noe Leiv ikke forstår. Prøv igjen senere.`);
  }
}

/**
 * Laster ned `url` til `fil` og regner ut SHA-256 mens fila strømmer. Fremdrift høyst hvert 250. ms.
 * Tidsgrense 15 minutter for hele fila.
 */
async function lastNedFil(
  url: string,
  fil: string,
  valg: { signal?: AbortSignal; totalt?: number; ved?: (lastet: number, totalt?: number) => void },
): Promise<{ sha256: string; bytes: number }> {
  const svar = await hent(url, valg.signal, TIDSGRENSER.nedlasting);
  if (!svar.body) throw new Agentkopifeil("nedlasting-feilet", `Nedlastingen fra ${vertFor(url)} feilet. Sjekk nettet og prøv igjen.`);
  const totalt = valg.totalt ?? (Number(svar.headers.get("content-length")) || undefined);
  const hash = crypto.createHash("sha256");
  let lastet = 0;
  let sist = 0;
  const maaler = new Transform({
    transform(bit: Buffer, _k, ferdig) {
      hash.update(bit);
      lastet += bit.length;
      const naa = Date.now();
      if (naa - sist >= 250) {
        sist = naa;
        valg.ved?.(lastet, totalt);
      }
      ferdig(null, bit);
    },
  });
  try {
    await pipeline(Readable.fromWeb(svar.body as unknown as WebReadableStream<Uint8Array>), maaler, fs.createWriteStream(fil, { mode: 0o600 }), {
      signal: valg.signal,
    });
  } catch (e) {
    if (valg.signal?.aborted) throw e;
    throw new Agentkopifeil("nedlasting-feilet", `Nedlastingen fra ${vertFor(url)} feilet. Sjekk nettet og prøv igjen.`);
  }
  valg.ved?.(lastet, totalt);
  return { sha256: hash.digest("hex"), bytes: lastet };
}

const SHA256 = /^[a-f0-9]{64}$/;

function sjekkLedigPlass(mappe: string, mb: number): void {
  try {
    const s = fs.statfsSync(mappe);
    const ledig = Number(s.bavail) * Number(s.bsize);
    if (ledig < mb * 1024 * 1024) throw new Agentkopifeil("nedlasting-feilet", `Det er ikke nok ledig plass (trenger cirka ${mb} MB).`);
  } catch (e) {
    if (e instanceof Agentkopifeil) throw e;
  }
}

/** rename med nye forsøk på Windows: antivirus og søkeindeksen kan holde filer en kort stund. */
export async function flytt(fra: string, til: string): Promise<void> {
  const ventetider = process.platform === "win32" ? [100, 300, 800, 2000] : [];
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(fra, til);
      return;
    } catch (e) {
      if (i >= ventetider.length) throw e;
      await new Promise((r) => setTimeout(r, ventetider[i]));
    }
  }
}

/* ---------- Test etter installasjonen ---------- */

/** Kjører `<program> --version` i et tomt HOME. Utdataene må inneholde versjonen som ble lastet ned. */
export async function testProgram(id: AgentId, sti: string, versjon: string, signal?: AbortSignal): Promise<void> {
  const tom = fs.mkdtempSync(path.join(sikreMappe(stier.tmp), "test-"));
  try {
    const grunn = id === "claude-code" ? claudeMiljo({ kilde: "leiv" }) : codexMiljo();
    const env: NodeJS.ProcessEnv = {
      ...grunn,
      HOME: tom,
      USERPROFILE: tom,
      XDG_CONFIG_HOME: tom,
      CLAUDE_CONFIG_DIR: tom,
      CODEX_HOME: tom,
      DISABLE_AUTOUPDATER: "1",
    };
    const r = await kjorProgram(sti, ["--version"], { env, cwd: tom, tidsgrenseMs: TIDSGRENSER.versjonEtterInstallasjon, signal });
    if (signal?.aborted) throw new Error("Avbrutt.");
    if (r.kode !== 0 || lesVersjon(`${r.stdout}\n${r.stderr}`) !== versjon) {
      throw new Agentkopifeil("test-feilet", `${AGENTNAVN[id]} startet ikke etter installasjonen. Ingenting ble endret.`);
    }
  } finally {
    fs.rmSync(tom, { recursive: true, force: true });
  }
}

/* ---------- Signatur ---------- */

/** Signaturkontrollen (se signatur.ts). Testserveren på 127.0.0.1 (`godkjentOverstyring`) har ingen signerte filer. */
type Signaturkontroll = (id: Utgiverid, filer: string[], valg: { overstyrt: boolean }) => Promise<string | null>;
const standardSignaturkontroll: Signaturkontroll = (id, filer, valg) => (valg.overstyrt ? Promise.resolve(null) : signaturfeil(id, filer));
let signaturkontroll: Signaturkontroll = standardSignaturkontroll;

/** Bare for testene: bytter ut signaturkontrollen. Uten argument settes den vanlige tilbake. */
export function settSignaturkontroll(ny?: Signaturkontroll): void {
  signaturkontroll = ny ?? standardSignaturkontroll;
}

const PROGRAMNAVN: Record<Utgiverid, string> = { ...AGENTNAVN, git: "Git for Windows", ollama: "Ollama" };

/** Om signaturen på alle filene er godkjent. */
async function signert(id: Utgiverid, filer: string[], kilde: string): Promise<boolean> {
  return !(await signaturkontroll(id, filer, { overstyrt: godkjentOverstyring(kilde) !== undefined }));
}

/** Stopper installasjonen hvis en av filene ikke er signert av leverandøren. Kjøres før programmet startes første gang. */
async function kontrollerSignaturer(id: Utgiverid, filer: string[], kilde: string): Promise<void> {
  if (!(await signert(id, filer, kilde))) {
    throw new Agentkopifeil("kontrollsum", `${PROGRAMNAVN[id]} fra ${vertFor(kilde)} er ikke signert av ${UTGIVER[id].navn}. Ingenting ble installert.`);
  }
}

/** Starten på programfiler: ELF, Mach-O (også universell), PE (Windows) og skript (`#!`). */
const PROGRAMSTART = ["7f454c46", "feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe", "cafebabf", "4d5a", "2321"];
/** Filtyper Windows kan kjøre eller laste, også uten programstart (skript). */
const WINDOWS_KJORBAR = /\.(exe|dll|node|sys|com|scr|cpl|ocx|msi|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk)$/i;

/**
 * Alle filer i pakken som kan kjøres eller lastes som program eller bibliotek, med full sti (uten symbolske lenker).
 * Går gjennom hele mappen. En symbolsk lenke godtas bare når den peker på noe inne i pakken, og det den peker på, er
 * selv med i gjennomgangen. Filer med kjørerett som ikke er programmer (for eksempel JSON), mister kjøreretten, så de
 * ikke kan startes som skript. Kaster en feil når en lenke peker ut av pakken eller ikke peker på noe.
 */
export function kjorbareFiler(rot: string, plattform: NodeJS.Platform = process.platform): string[] {
  const ekteRot = fs.realpathSync(rot);
  const inni = (sti: string) => sti === ekteRot || sti.startsWith(ekteRot + path.sep);
  const funnet: string[] = [];
  const ga = (mappe: string) => {
    for (const d of fs.readdirSync(mappe, { withFileTypes: true })) {
      const sti = path.join(mappe, d.name);
      if (d.isSymbolicLink()) {
        let mal: string;
        try {
          mal = fs.realpathSync(sti);
        } catch {
          throw new Error(`Lenken ${path.relative(ekteRot, sti)} peker ikke på noe.`);
        }
        if (!inni(mal)) throw new Error(`Lenken ${path.relative(ekteRot, sti)} peker ut av pakken.`);
        continue;
      }
      if (d.isDirectory()) {
        ga(sti);
        continue;
      }
      if (!d.isFile()) throw new Error(`Pakken har en fil av ukjent type: ${path.relative(ekteRot, sti)}.`);
      const start = Buffer.alloc(4);
      const fd = fs.openSync(sti, "r");
      let lest = 0;
      try {
        lest = fs.readSync(fd, start, 0, 4, 0);
      } finally {
        fs.closeSync(fd);
      }
      const hex = start.subarray(0, lest).toString("hex");
      const kjorerett = plattform !== "win32" && (fs.statSync(sti).mode & 0o111) !== 0;
      if (PROGRAMSTART.some((p) => hex.startsWith(p)) || (plattform === "win32" && WINDOWS_KJORBAR.test(d.name))) funnet.push(sti);
      else if (kjorerett) fs.chmodSync(sti, fs.statSync(sti).mode & ~0o111);
    }
  };
  ga(ekteRot);
  return funnet;
}

/** En sti fra codex-package.json: relativ, uten `..` og bare vanlige tegn. */
const tryggPakkesti = (s: string) => /^[\w./-]+$/.test(s) && !s.split("/").includes("..") && !s.startsWith("/");

/** Om Leivs kopi svarer på --version (brukes før en ny nedlasting av samme versjon). */
async function virker(id: AgentId, aktiv: Aktivkopi, signal?: AbortSignal): Promise<boolean> {
  try {
    await testProgram(id, aktiv.sti, aktiv.versjon, signal);
    return true;
  } catch {
    return false;
  }
}

/* ---------- Felles for installasjonene ---------- */

export interface Installasjonsvalg {
  signal?: AbortSignal;
  ved: (f: Agentfremdrift) => void;
  /** true når installasjonen skal fullføre selv om den avbrytes (siste steg), se `stopp()` i ruter.ts. */
  nesten?: (ja: boolean) => void;
}

export interface Installasjonsresultat {
  aktiv: Aktivkopi;
  /** true når versjonen allerede var installert og ingenting ble lastet ned. */
  uendret?: boolean;
}

function lagStaging(id: AgentId): string {
  const rot = sikreMappe(agentMappe(id));
  const staging = path.join(rot, `.staging-${crypto.randomBytes(6).toString("hex")}`);
  fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
  return staging;
}

/** Fjerner staging-mapper som ble liggende (for eksempel etter at maskinen ble slått av midt i en installasjon). */
export function ryddStaging(id: AgentId): void {
  try {
    for (const navn of fs.readdirSync(agentMappe(id))) {
      if (navn.startsWith(".staging-")) fs.rmSync(path.join(agentMappe(id), navn), { recursive: true, force: true });
    }
  } catch {}
}

/** Legger en ferdig testet versjon på plass og bytter aktiv.json. */
async function taIBruk(id: AgentId, kilde: string, versjon: string, relativSti: string, sha256: string): Promise<Aktivkopi> {
  const mappe = path.join(agentMappe(id), versjon);
  const forrige = lesAktiv(id);
  if (fs.existsSync(mappe)) {
    // Samme versjon på nytt: den gamle mappen kan være i bruk. Flytt den unna først, så den kan slettes senere.
    const unna = path.join(agentMappe(id), `.gammel-${versjon}-${crypto.randomBytes(4).toString("hex")}`);
    await flytt(mappe, unna);
    fs.rm(unna, { recursive: true, force: true }, () => {});
  }
  await flytt(kilde, mappe);
  const aktiv: Aktivkopi = {
    versjon,
    sti: path.join(mappe, ...relativSti.split("/")),
    sha256,
    installert: new Date().toISOString(),
    ...(forrige && forrige.versjon !== versjon ? { forrige: forrige.versjon } : forrige?.forrige ? { forrige: forrige.forrige } : {}),
  };
  skrivAktiv(id, aktiv);
  return aktiv;
}

/**
 * Sletter eldre versjoner: ikke den aktive, ikke den forrige, ikke de som er i bruk av en tur, og bare når de er eldre
 * enn 7 dager.
 */
export function ryddGamleVersjoner(id: AgentId, iBruk: (sti: string) => boolean = () => false, naa = Date.now()): string[] {
  const aktiv = lesAktiv(id);
  const behold = new Set([aktiv?.versjon, aktiv?.forrige].filter(Boolean));
  const slettet: string[] = [];
  let navn: string[] = [];
  try {
    navn = fs.readdirSync(agentMappe(id));
  } catch {
    return slettet;
  }
  for (const n of navn) {
    const mappe = path.join(agentMappe(id), n);
    if (n.startsWith(".gammel-")) {
      fs.rmSync(mappe, { recursive: true, force: true });
      continue;
    }
    if (!/^\d+\.\d+\.\d+$/.test(n) || behold.has(n)) continue;
    try {
      if (naa - fs.statSync(mappe).mtimeMs < 7 * 24 * 3_600_000) continue;
    } catch {
      continue;
    }
    if (iBruk(mappe)) continue;
    fs.rmSync(mappe, { recursive: true, force: true });
    slettet.push(n);
  }
  return slettet;
}

/* ---------- Claude Code ---------- */

interface Claudemanifest {
  version?: string;
  platforms?: Record<string, { binary?: string; checksum?: string; size?: number }>;
}

/** Nyeste Claude Code fra `stable`, med `latest` som reserve. */
export async function nyesteClaude(signal?: AbortSignal): Promise<string> {
  const base = kilder().claude;
  for (const kanal of ["stable", "latest"]) {
    try {
      const v = await hentTekst(`${base}/${kanal}`, signal);
      if (/^\d+\.\d+\.\d+$/.test(v)) return v;
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  throw new Agentkopifeil("nedlasting-feilet", `Nedlastingen fra ${vertFor(base)} feilet. Sjekk nettet og prøv igjen.`);
}

export async function installerClaude(valg: Installasjonsvalg): Promise<Installasjonsresultat> {
  const { signal, ved } = valg;
  const base = kilder().claude;
  const vert = vertFor(base);
  ved({ steg: "forbereder", tekst: "Gjør klar installasjonen av Claude Code …" });
  const plattform = claudePlattform();
  if (!plattform) throw new Agentkopifeil("plattform-ikke-stottet", `Claude Code finnes ikke for denne maskinen (${process.platform}-${process.arch}).`);
  sjekkLedigPlass(sikreMappe(agentMappe("claude-code")), PLASS_MB["claude-code"]);
  const versjon = await nyesteClaude(signal);

  const aktiv = lesAktiv("claude-code");
  if (aktiv?.versjon === versjon && (await virker("claude-code", aktiv, signal))) return { aktiv, uendret: true };

  const manifest = await hentJson<Claudemanifest>(`${base}/${versjon}/manifest.json`, signal);
  const prog = manifest.platforms?.[plattform];
  if (!prog?.binary || !prog.checksum || !SHA256.test(prog.checksum)) {
    throw new Agentkopifeil("plattform-ikke-stottet", `Claude Code finnes ikke for denne maskinen (${plattform}).`);
  }
  const programnavn = exe("claude");
  const harZstd = typeof (zlib as { createZstdDecompress?: unknown }).createZstdDecompress === "function";
  const zst = harZstd ? await hentJson<Claudemanifest>(`${base}/${versjon}/manifest.zst.json`, signal).catch(() => null) : null;
  const z = zst?.platforms?.[plattform];
  const brukZst = Boolean(z?.binary && z.checksum && SHA256.test(z.checksum) && /^[\w.-]+$/.test(z.binary));
  if (!/^[\w.-]+$/.test(prog.binary)) throw new Agentkopifeil("plattform-ikke-stottet", `Claude Code finnes ikke for denne maskinen (${plattform}).`);

  const staging = lagStaging("claude-code");
  try {
    const nedlasting = path.join(staging, brukZst ? z!.binary! : `${prog.binary}.nedlasting`);
    const url = `${base}/${versjon}/${plattform}/${brukZst ? z!.binary : prog.binary}`;
    const tekst = `Laster ned Claude Code ${versjon} fra ${vert} …`;
    ved({ steg: "laster-ned", tekst, lastet: 0, totalt: (brukZst ? z!.size : prog.size) ?? undefined });
    const ned = await lastNedFil(url, nedlasting, {
      signal,
      totalt: (brukZst ? z!.size : prog.size) ?? undefined,
      ved: (lastet, totalt) => ved({ steg: "laster-ned", tekst, lastet, ...(totalt ? { totalt } : {}) }),
    });

    ved({ steg: "kontrollerer", tekst: "Kontrollerer Claude Code …" });
    if (ned.sha256 !== (brukZst ? z!.checksum : prog.checksum)) {
      throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
    }

    const pakke = path.join(staging, "pakke");
    fs.mkdirSync(pakke);
    const program = path.join(pakke, programnavn);
    if (brukZst) {
      ved({ steg: "pakker-ut", tekst: "Pakker ut Claude Code …" });
      const hash = crypto.createHash("sha256");
      const maaler = new Transform({
        transform(bit: Buffer, _k, ferdig) {
          hash.update(bit);
          ferdig(null, bit);
        },
      });
      try {
        await pipeline(fs.createReadStream(nedlasting), zlib.createZstdDecompress(), maaler, fs.createWriteStream(program, { mode: 0o755 }), { signal });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
      }
      if (hash.digest("hex") !== prog.checksum) {
        throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
      }
    } else {
      fs.renameSync(nedlasting, program);
    }
    fs.rmSync(nedlasting, { force: true });
    fs.chmodSync(program, 0o755);
    await kontrollerSignaturer("claude-code", [program], base);

    ved({ steg: "tester", tekst: "Tester Claude Code …" });
    await testProgram("claude-code", program, versjon, signal);
    valg.nesten?.(true);
    const ny = await taIBruk("claude-code", pakke, versjon, programnavn, prog.checksum);
    ved({ steg: "ferdig", tekst: `Claude Code ${versjon} er installert.` });
    return { aktiv: ny };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/* ---------- Codex ---------- */

interface Codexkanal {
  tag_name?: string;
  assets?: { name?: string; browser_download_url?: string; digest?: string; size?: number }[];
}

/**
 * Adressen til en fil i kanalen godtas bare under `/codex/` hos releases.openai.com eller som en utgivelse på GitHub
 * (`/openai/codex/releases/download/<versjon>/<fil>`), med https og uten brukernavn og port. Andre adresser under
 * `/openai/codex/` på GitHub (som `raw/<commit>/`) kan vise filer fra forgreninger og pull requests. Testserveren på
 * 127.0.0.1 (`godkjentOverstyring`) godtas på samme vert som kanalen.
 */
export function godkjentNedlastingsadresse(url: string | undefined, kanal: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (godkjentOverstyring(kanal) && u.origin === new URL(kanal).origin) return url;
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    // En kodet skråstrek kunne bli en ny mappe hos tjeneren, etter at stien er kontrollert her.
    if (/%2f|%5c/i.test(u.pathname)) return null;
    if (u.hostname === "releases.openai.com" && u.pathname.startsWith("/codex/")) return url;
    if (u.hostname === "github.com" && /^\/openai\/codex\/releases\/download\/[^/]+\/[^/]+$/.test(u.pathname)) return url;
  } catch {}
  return null;
}

export async function nyesteCodex(signal?: AbortSignal): Promise<string> {
  const kanal = await hentJson<Codexkanal>(kilder().codex, signal);
  const v = lesVersjon(String(kanal.tag_name ?? ""));
  if (!v) throw new Agentkopifeil("nedlasting-feilet", `${vertFor(kilder().codex)} ga ikke et versjonsnummer. Prøv igjen senere.`);
  return v;
}

export async function installerCodex(valg: Installasjonsvalg): Promise<Installasjonsresultat> {
  const { signal, ved } = valg;
  const kanalUrl = kilder().codex;
  const vert = vertFor(kanalUrl);
  ved({ steg: "forbereder", tekst: "Gjør klar installasjonen av Codex …" });
  const mal = codexMal();
  if (!mal) throw new Agentkopifeil("plattform-ikke-stottet", `Codex finnes ikke for denne maskinen (${process.platform}-${process.arch}).`);
  sjekkLedigPlass(sikreMappe(agentMappe("codex")), PLASS_MB.codex);
  const kanal = await hentJson<Codexkanal>(kanalUrl, signal);
  const versjon = lesVersjon(String(kanal.tag_name ?? ""));
  if (!versjon) throw new Agentkopifeil("nedlasting-feilet", `${vert} ga ikke et versjonsnummer. Prøv igjen senere.`);

  const aktiv = lesAktiv("codex");
  if (aktiv?.versjon === versjon && (await virker("codex", aktiv, signal))) return { aktiv, uendret: true };

  const navn = `codex-package-${mal}.tar.gz`;
  const pakkeinfo = kanal.assets?.find((a) => a.name === navn);
  const url = godkjentNedlastingsadresse(pakkeinfo?.browser_download_url, kanalUrl);
  if (!pakkeinfo || !url) throw new Agentkopifeil("plattform-ikke-stottet", `Codex finnes ikke for denne maskinen (${mal}).`);
  const sha = String(pakkeinfo.digest ?? "").replace(/^sha256:/, "");
  if (!SHA256.test(sha)) throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
  const sumsUrl = godkjentNedlastingsadresse(kanal.assets?.find((a) => a.name === "codex-package_SHA256SUMS")?.browser_download_url, kanalUrl);

  const staging = lagStaging("codex");
  try {
    const arkiv = path.join(staging, navn);
    const tekst = `Laster ned Codex ${versjon} fra ${vert} …`;
    ved({ steg: "laster-ned", tekst, lastet: 0, ...(pakkeinfo.size ? { totalt: pakkeinfo.size } : {}) });
    const ned = await lastNedFil(url, arkiv, {
      signal,
      totalt: pakkeinfo.size,
      ved: (lastet, totalt) => ved({ steg: "laster-ned", tekst, lastet, ...(totalt ? { totalt } : {}) }),
    });

    ved({ steg: "kontrollerer", tekst: "Kontrollerer Codex …" });
    const feilSum = () => new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
    if (ned.sha256 !== sha) throw feilSum();
    if (sumsUrl) {
      // Står pakken ikke i SHA256SUMS, stopper installasjonen (den hoppes ikke over).
      const sums = await hentTekst(sumsUrl, signal);
      const linje = sums
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/))
        .find(([, f]) => f?.replace(/^\*/, "") === navn);
      if (!linje || linje[0]!.toLowerCase() !== sha) throw feilSum();
    }

    ved({ steg: "pakker-ut", tekst: "Pakker ut Codex …" });
    const pakke = path.join(staging, "pakke");
    fs.mkdirSync(pakke);
    try {
      await pakkUtTar(fs.createReadStream(arkiv).pipe(zlib.createGunzip()), pakke, { signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new Agentkopifeil("kontrollsum", `Codex-pakken fra ${vert} kunne ikke pakkes ut trygt${e instanceof Tarfeil ? `: ${e.message}` : "."} Ingenting ble installert.`);
    }
    fs.rmSync(arkiv, { force: true });
    let info: { entrypoint?: unknown; execServer?: unknown; resourcesDir?: unknown; pathDir?: unknown; version?: string } = {};
    try {
      info = JSON.parse(fs.readFileSync(path.join(pakke, "codex-package.json"), "utf8"));
    } catch {}
    const ikkeSomForventet = () => new Agentkopifeil("kontrollsum", `Codex-pakken fra ${vert} er ikke som forventet. Ingenting ble installert.`);
    // Codex leser selv de andre stiene i manifestet (execServer, resourcesDir og pathDir). Alle må ligge i pakken.
    for (const felt of [info.execServer, info.resourcesDir, info.pathDir]) {
      if (felt !== undefined && (typeof felt !== "string" || !tryggPakkesti(felt))) throw ikkeSomForventet();
    }
    const inngang = String(info.entrypoint ?? "bin/codex");
    const relativ = process.platform === "win32" && !/\.exe$/i.test(inngang) ? `${inngang}.exe` : inngang;
    if (!tryggPakkesti(relativ)) throw ikkeSomForventet();
    const program = path.join(pakke, ...relativ.split("/"));
    if (!fs.existsSync(program)) throw new Agentkopifeil("test-feilet", "Codex startet ikke etter installasjonen. Ingenting ble endret.");
    // Hele pakken: programfila, hjelpeprogrammene og bibliotekene i alle mapper. Lenker må peke inn i pakken.
    let filer: string[];
    try {
      filer = kjorbareFiler(pakke);
    } catch {
      throw ikkeSomForventet();
    }
    const ekteProgram = fs.realpathSync(program);
    // Programmene i pathDir er hjelpere Codex finner i PATH (som rg). Er en av dem ikke signert, fjernes den, og Codex
    // bruker programmet fra systemet i stedet. Alt annet må være signert.
    const hjelpemappe = path.join(fs.realpathSync(pakke), ...String(info.pathDir ?? "codex-path").split("/")) + path.sep;
    const hjelpere = filer.filter((f) => f !== ekteProgram && f.startsWith(hjelpemappe));
    await kontrollerSignaturer("codex", [ekteProgram, ...filer.filter((f) => f !== ekteProgram && !hjelpere.includes(f))], kanalUrl);
    for (const f of hjelpere) if (!(await signert("codex", [f], kanalUrl))) fs.rmSync(f, { force: true });

    ved({ steg: "tester", tekst: "Tester Codex …" });
    await testProgram("codex", program, versjon, signal);
    valg.nesten?.(true);
    const ny = await taIBruk("codex", pakke, versjon, relativ, sha);
    ved({ steg: "ferdig", tekst: `Codex ${versjon} er installert.` });
    return { aktiv: ny };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/* ---------- PortableGit (bare Windows, bare for Claude Code) ---------- */

/** Mappen til Leivs PortableGit: %LOCALAPPDATA%\Leiv\PortableGit. */
export function portableGitMappe(env: NodeJS.ProcessEnv = process.env): string {
  const lokal = env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(lokal, "Leiv", "PortableGit");
}

/** Git for Windows som Claude Code kan bruke: `system` (git i PATH eller Program Files) eller Leivs PortableGit. */
export function finnGit(env: NodeJS.ProcessEnv = process.env): { kilde: "system" | "leiv"; portable?: PortableGit } | null {
  if (process.platform !== "win32") return { kilde: "system" };
  const pathVerdi = env[Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH"] ?? "";
  for (const m of pathVerdi.split(";").filter(Boolean)) if (fs.existsSync(path.join(m, "git.exe"))) return { kilde: "system" };
  for (const pf of [env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramW6432]) {
    if (pf && fs.existsSync(path.join(pf, "Git", "bin", "bash.exe"))) return { kilde: "system" };
  }
  const pg = portableGitMappe(env);
  if (fs.existsSync(path.join(pg, "cmd", "git.exe"))) return { kilde: "leiv", portable: { cmd: path.join(pg, "cmd"), bash: path.join(pg, "bin", "bash.exe") } };
  return null;
}

interface Githuburgivelse {
  assets?: { name?: string; browser_download_url?: string; digest?: string; size?: number }[];
}

/**
 * Adressen til PortableGit godtas bare som en utgivelse av git-for-windows/git på GitHub
 * (`/git-for-windows/git/releases/download/<versjon>/<fil>`), med https og uten brukernavn og port. Stien kontrolleres
 * etter at adressen er normalisert, og gis tilbake slik den ble kontrollert. Testserveren på 127.0.0.1
 * (`godkjentOverstyring`) godtas på samme vert som kilden.
 */
export function godkjentGitadresse(url: string | undefined, kilde: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (godkjentOverstyring(kilde)) return u.origin === new URL(kilde).origin ? u.href : null;
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hostname !== "github.com") return null;
    // En kodet skråstrek kunne bli en ny mappe hos tjeneren, etter at stien er kontrollert her.
    if (/%2f|%5c/i.test(u.pathname)) return null;
    if (/^\/git-for-windows\/git\/releases\/download\/[^/]+\/[^/]+$/.test(u.pathname)) return u.href;
  } catch {}
  return null;
}

export async function installerGit(valg: Installasjonsvalg): Promise<void> {
  const { signal, ved } = valg;
  if (process.platform !== "win32") return;
  const kilde = kilder().git;
  const vert = vertFor(kilde);
  const tekst = "Laster ned Git for Windows (Claude Code trenger det) …";
  ved({ steg: "git", tekst });
  const mal = portableGitMappe();
  sjekkLedigPlass(sikreMappe(path.dirname(mal)), PLASS_GIT_MB);
  const utg = await hentJson<Githuburgivelse>(kilde, signal);
  const assets = utg.assets ?? [];
  const arm = process.arch === "arm64" ? assets.find((a) => /^PortableGit-.*-arm64\.7z\.exe$/.test(a.name ?? "")) : undefined;
  const valgt = arm ?? assets.find((a) => /^PortableGit-.*-64-bit\.7z\.exe$/.test(a.name ?? ""));
  const url = godkjentGitadresse(valgt?.browser_download_url, kilde);
  const sha = String(valgt?.digest ?? "").replace(/^sha256:/, "");
  if (!valgt || !url) throw new Agentkopifeil("nedlasting-feilet", `Fant ikke Git for Windows hos ${vert}. Prøv igjen senere.`);
  if (!SHA256.test(sha)) throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);

  const staging = path.join(sikreMappe(path.dirname(mal)), `.staging-${crypto.randomBytes(6).toString("hex")}`);
  fs.mkdirSync(staging, { recursive: true });
  try {
    const arkiv = path.join(staging, "PortableGit.7z.exe");
    const ned = await lastNedFil(url, arkiv, { signal, totalt: valgt.size, ved: (lastet, totalt) => ved({ steg: "git", tekst, lastet, ...(totalt ? { totalt } : {}) }) });
    if (ned.sha256 !== sha) throw new Agentkopifeil("kontrollsum", `Nedlastingen stemte ikke med kontrollsummen fra ${vert}. Ingenting ble installert.`);
    // Kontrollsummen kommer fra samme sted som fila. Signaturen viser at den er laget av Git for Windows, og den
    // dekker hele arkivet som pakkes ut. Arkivet startes ikke før signaturen er godkjent.
    await kontrollerSignaturer("git", [arkiv], kilde);
    const ut = path.join(staging, "PortableGit");
    // 7-Zip leser -o"<mappe>", ikke et argument som er sitert som helhet: derfor windowsVerbatimArguments.
    await new Promise<void>((ferdig, feil) => {
      const p = startProgram(arkiv, [`-o"${ut}"`, "-y"], { stdio: "ignore", windowsVerbatimArguments: true, signal });
      const tidsur = setTimeout(() => p.kill(), 10 * 60_000);
      p.on("error", (e) => {
        clearTimeout(tidsur);
        feil(e);
      });
      p.on("close", (kode) => {
        clearTimeout(tidsur);
        kode === 0 ? ferdig() : feil(new Error(`kode ${kode}`));
      });
    }).catch(() => {
      if (signal?.aborted) throw new Error("Avbrutt.");
      throw new Agentkopifeil("test-feilet", "Git for Windows kunne ikke pakkes ut. Ingenting ble endret.");
    });
    const git = path.join(ut, "cmd", "git.exe");
    const r = await kjorProgram(git, ["--version"], { tidsgrenseMs: TIDSGRENSER.versjonEtterInstallasjon, signal });
    if (r.kode !== 0 || !/git version/i.test(r.stdout)) throw new Agentkopifeil("test-feilet", "Git for Windows startet ikke etter installasjonen. Ingenting ble endret.");
    if (fs.existsSync(mal)) {
      const unna = `${mal}.gammel-${crypto.randomBytes(4).toString("hex")}`;
      await flytt(mal, unna);
      fs.rm(unna, { recursive: true, force: true }, () => {});
    }
    await flytt(ut, mal);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/* ---------- Daglig sjekk ---------- */

/** Om Leiv skal sjekke nyeste versjon nå (høyst én gang i døgnet). */
export function trengerDagligSjekk(id: AgentId, naa = Date.now()): boolean {
  const s = lesSjekket(id);
  return !s || !(naa - Date.parse(s.tid) < 24 * 3_600_000);
}

/** Leser nyeste versjon hos leverandøren og lagrer den i sjekket.json. */
export async function sjekkNyeste(id: AgentId, signal?: AbortSignal): Promise<string> {
  const nyeste = id === "claude-code" ? await nyesteClaude(signal) : await nyesteCodex(signal);
  skrivSjekket(id, { tid: new Date().toISOString(), nyeste });
  return nyeste;
}

/** Om `versjon` er eldre enn det Leiv krever. */
export const forGammel = (id: AgentId, versjon: string) => sammenlignVersjon(versjon, MINSTE_VERSJON[id]) < 0;
