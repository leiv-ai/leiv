/**
 * Hvem eier tjenesten på en lokal port? Brukes før Leiv sender tekst eller en nøkkel til Ollama, LM Studio eller en annen
 * modell på 127.0.0.1, localhost eller ::1.
 *
 * Adressen alene sier ikke hvem som svarer. På en maskin som deles med andre (en terminalserver, en delt Linux-server)
 * kan en annen bruker ha startet sin egen Ollama på 11434 før din. Da ville tekstene dine, også det du språkvasker, gått
 * til den andre brukerens prosess, og svarene kommet derfra. Leiv godtar derfor bare en tjeneste som kjører under din
 * egen brukerkonto eller som en systemtjeneste:
 *
 * - Linux: kjernen viser eieren (uid) av hver socket som lytter, i /proc/net/tcp og /proc/net/tcp6 (se klientbruker.ts).
 *   Godtatt: din egen uid, og systemkontoer (uid under UID_MIN i /etc/login.defs, vanligvis 1000, og «nobody»). En
 *   Ollama som er installert som systemtjeneste, kjører som brukeren «ollama» eller root.
 * - macOS: `lsof` viser eieren av porten. Systemkontoer har uid under 500.
 * - Windows: PowerShell viser prosessen som lytter (Get-NetTCPConnection) og hvilken Windows-økt den kjører i. Godtatt:
 *   din egen økt, og økt 0 (tjenester). På en terminalserver har hver innlogget bruker sin egen økt.
 *
 * Lytter ingen på porten, eller kan eieren ikke leses, godtas adressen: da er det ingen annen tjeneste å sende til, eller
 * Leiv kan ikke vite mer. Dette skrives i loggen.
 */
import { execFile } from "node:child_process";
import { systemmiljo } from "../kjoretid/node.mjs";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import { kanoniskAdresse, tolkProcNetTcp, type Tcprad } from "./klientbruker.js";
import { paMaskinen } from "./leverandorer/nettverk.js";
import { lagLoggtak } from "./tilgangslogg.js";
import { systemkall } from "./systemprogram.js";

export interface Tjenesteeier {
  /** «godta»: din egen tjeneste eller en systemtjeneste. «avvis»: en annen bruker eier porten. «ukjent»: ingen lytter, eller eieren kunne ikke leses. */
  vurdering: "godta" | "avvis" | "ukjent";
  /** Eieren av porten (Linux og macOS). */
  uid?: number;
  /** Windows-økten til prosessen som lytter. */
  okt?: number;
}

export interface Eiervalg {
  plattform?: NodeJS.Platform;
  /** uid-en til Leiv. Standard: process.getuid(). */
  egenUid?: number;
  /** Laveste uid for vanlige brukere. Standard: UID_MIN i /etc/login.defs, ellers 1000 (Linux) og 500 (macOS). */
  uidMin?: number;
  /** Leser en fil i /proc (kan byttes ut i tester). */
  les?: (fil: string) => Promise<string>;
  /** Kjører et program og gir utdata (kan byttes ut i tester). */
  kjor?: (fil: string, argumenter: string[]) => Promise<string>;
  /** Skriver en linje i loggen. */
  logg?: (tekst: string) => void;
}

const LYTTER = 0x0a;
/** «nobody»: brukes av systemtjenester, og ingen vanlig bruker logger inn som den. */
const NOBODY = 65534;
/** Adressene som når en tjeneste på 127.0.0.1, localhost eller ::1: loopback og «alle adresser», i begge familier. */
const RELEVANTE = new Set(["127.0.0.1", "0.0.0.0", kanoniskAdresse("::1")!, kanoniskAdresse("::")!]);

const standardlogg = lagLoggtak();

/** Porten i adressen, med standarden for skjemaet når den ikke står der. */
export function portFraUrl(url: string): number | undefined {
  try {
    const u = new URL(url);
    if (u.port) return Number(u.port);
    return u.protocol === "https:" ? 443 : u.protocol === "http:" ? 80 : undefined;
  } catch {
    return undefined;
  }
}

/** Radene som lytter på porten på en adresse Leiv kan nå som 127.0.0.1, localhost eller ::1. */
export function lyttereForPort(rader: Tcprad[], port: number): Tcprad[] {
  return rader.filter((r) => r.tilstand === LYTTER && r.lokalPort === port && RELEVANTE.has(r.lokal));
}

/** Godtas en tjeneste som kjører med denne uid-en? Din egen uid og systemkontoer godtas. */
export function godtattUid(uid: number, egenUid: number, uidMin: number): boolean {
  return uid === egenUid || uid < uidMin || uid === NOBODY;
}

let lestUidMin: number | undefined;
/** UID_MIN fra /etc/login.defs (Linux), ellers 1000. */
function uidMinLinux(): number {
  if (lestUidMin !== undefined) return lestUidMin;
  lestUidMin = 1000;
  try {
    const m = /^\s*UID_MIN\s+(\d+)/m.exec(readFileSync("/etc/login.defs", "utf8"));
    if (m && Number(m[1]) > 0) lestUidMin = Number(m[1]);
  } catch {
    // filen finnes ikke: standarden gjelder
  }
  return lestUidMin;
}

/** uid-ene i utdata fra `lsof -F u` (linjer som «u501»). */
export function uidFraLsof(tekst: string): number[] {
  return tekst
    .split("\n")
    .map((l) => /^u(\d+)$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => Number(m[1]));
}

/** Linjene «adresse|økt|egen økt» fra PowerShell-kommandoen i `sjekkWindows`. */
export function tolkWindowslyttere(tekst: string): { adresse: string; okt?: number; egen?: number }[] {
  const ut: { adresse: string; okt?: number; egen?: number }[] = [];
  for (const linje of tekst.split(/\r?\n/)) {
    const [adresse, okt, egen] = linje.trim().split("|");
    if (!adresse || egen === undefined) continue;
    const tall = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : undefined);
    ut.push({ adresse, okt: tall(okt), egen: tall(egen) });
  }
  return ut;
}

function standardKjor(fil: string, argumenter: string[]): Promise<string> {
  const kall = systemkall(fil === "lsof" && process.platform === "darwin" ? "/usr/sbin/lsof" : fil);
  return new Promise<string>((resolve, reject) =>
    execFile(kall.fil, argumenter, { cwd: kall.cwd, env: systemmiljo(process.env), timeout: 5000, windowsHide: true, maxBuffer: 1024 * 1024 }, (feil, stdout) =>
      // lsof avslutter med 1 når ingen lytter: det er et svar, ikke en feil.
      feil && !stdout ? reject(feil) : resolve(String(stdout)),
    ),
  );
}

async function sjekkLinux(port: number, valg: Eiervalg, egenUid: number): Promise<Tjenesteeier> {
  const les = valg.les ?? ((fil: string) => fs.readFile(fil, "latin1"));
  const rader: Tcprad[] = [];
  for (const fil of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    try {
      rader.push(...tolkProcNetTcp(await les(fil)));
    } catch {
      // /proc/net/tcp6 finnes ikke når IPv6 er slått av
    }
  }
  const lyttere = lyttereForPort(rader, port);
  if (!lyttere.length) return { vurdering: "ukjent" };
  const uidMin = valg.uidMin ?? uidMinLinux();
  const fremmed = lyttere.find((r) => !godtattUid(r.uid, egenUid, uidMin));
  return fremmed ? { vurdering: "avvis", uid: fremmed.uid } : { vurdering: "godta", uid: lyttere[0]!.uid };
}

async function sjekkMac(port: number, valg: Eiervalg, egenUid: number): Promise<Tjenesteeier> {
  const kjor = valg.kjor ?? standardKjor;
  const uider = uidFraLsof(await kjor("lsof", ["-nP", "-a", `-iTCP:${port}`, "-sTCP:LISTEN", "-F", "u"]));
  if (!uider.length) return { vurdering: "ukjent" };
  const uidMin = valg.uidMin ?? 500;
  const fremmed = uider.find((u) => !godtattUid(u, egenUid, uidMin));
  return fremmed !== undefined ? { vurdering: "avvis", uid: fremmed } : { vurdering: "godta", uid: uider[0] };
}

async function sjekkWindows(port: number, valg: Eiervalg): Promise<Tjenesteeier> {
  const kjor = valg.kjor ?? standardKjor;
  // Økten (SessionId) kan leses for alle prosesser uten administratorrettigheter. Porten og prosessnummeret er tall.
  const skript =
    `$e=(Get-Process -Id ${Number(process.pid)}).SessionId;` +
    `Get-NetTCPConnection -State Listen -LocalPort ${Number(port)} -ErrorAction SilentlyContinue | ForEach-Object {` +
    `$p=Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; "$($_.LocalAddress)|$($p.SessionId)|$e" }`;
  const lyttere = tolkWindowslyttere(await kjor("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", skript])).filter((l) =>
    RELEVANTE.has(kanoniskAdresse(l.adresse) ?? ""),
  );
  if (!lyttere.length) return { vurdering: "ukjent" };
  const fremmed = lyttere.find((l) => l.okt === undefined || l.egen === undefined || (l.okt !== l.egen && l.okt !== 0));
  if (!fremmed) return { vurdering: "godta", okt: lyttere[0]!.okt };
  // Økten kunne ikke leses: Leiv vet ikke hvem som eier prosessen.
  if (fremmed.okt === undefined || fremmed.egen === undefined) return { vurdering: "ukjent" };
  return { vurdering: "avvis", okt: fremmed.okt };
}

/**
 * Hvem eier tjenesten som lytter på porten i adressen? Bare for adresser på denne maskinen: andre adresser gir «ukjent».
 * Feil underveis gir «ukjent» og en linje i loggen.
 */
export async function sjekkTjenesteeier(url: string, valg: Eiervalg = {}): Promise<Tjenesteeier> {
  const plattform = valg.plattform ?? process.platform;
  const port = portFraUrl(url);
  const logg = valg.logg ?? standardlogg;
  if (!port || !paMaskinen(url)) return { vurdering: "ukjent" };
  // På Windows og macOS starter kontrollen et program. Et godkjent svar huskes en kort stund, så ikke hvert kall venter.
  const huskes = !valg.kjor && (plattform === "win32" || plattform === "darwin");
  const husket = huskes ? godkjent.get(port) : undefined;
  if (husket !== undefined && Date.now() - husket < HUSK_MS) return { vurdering: "godta" };
  const svar = await sjekk(plattform, port, valg, logg);
  if (huskes && svar.vurdering === "godta") godkjent.set(port, Date.now());
  else godkjent.delete(port);
  return svar;
}

/** Porter der eieren nylig ble godkjent (Windows og macOS), med tidspunktet. */
const godkjent = new Map<number, number>();
const HUSK_MS = 30_000;

async function sjekk(plattform: NodeJS.Platform, port: number, valg: Eiervalg, logg: (tekst: string) => void): Promise<Tjenesteeier> {
  try {
    if (plattform === "win32") return await sjekkWindows(port, valg);
    const egenUid = valg.egenUid ?? process.getuid?.();
    if (egenUid === undefined) return { vurdering: "ukjent" };
    if (plattform === "linux") return await sjekkLinux(port, valg, egenUid);
    if (plattform === "darwin") return await sjekkMac(port, valg, egenUid);
  } catch (e) {
    logg(`Lokal tjeneste: kunne ikke se hvem som eier port ${port} (${e instanceof Error ? e.message : String(e)}). Adressen ble brukt uten denne kontrollen.`);
  }
  return { vurdering: "ukjent" };
}

/** Feilen når en annen bruker på maskinen eier porten. */
export class AnnenBrukerFeil extends Error {
  readonly kode = "annen-bruker";
  constructor(melding: string) {
    super(melding);
    this.name = "AnnenBrukerFeil";
  }
}

/** Teksten brukeren ser når en annen bruker eier porten. `navn`: «Ollama», «LM Studio» eller «modellen». */
export function annenBrukerTekst(url: string, navn: string): string {
  let vert = url;
  try {
    vert = new URL(url).host;
  } catch {
    // ugyldig adresse: vis den som den er
  }
  return (
    `${navn} på ${vert} kjører under en annen brukerkonto på denne maskinen, ikke under din. ` +
    `Leiv sender ikke tekst eller nøkler dit, for da kunne den andre brukeren lese dem og styre svarene. ` +
    `Start ${navn === "modellen" ? "tjenesten" : navn} på din egen konto på en annen port, og endre adressen i Leiv.`
  );
}

/**
 * Kaster `AnnenBrukerFeil` når en annen bruker på maskinen eier tjenesten på adressen. Kalles rett før Leiv sender tekst
 * eller en nøkkel til en modell på 127.0.0.1, localhost eller ::1.
 */
export async function kontrollerLokalTjeneste(url: string, navn: string, valg: Eiervalg = {}): Promise<void> {
  const eier = await sjekkTjenesteeier(url, valg);
  if (eier.vurdering !== "avvis") return;
  (valg.logg ?? standardlogg)(
    `Lokal tjeneste: avviste ${url}, porten eies av en annen bruker (${eier.uid !== undefined ? `uid ${eier.uid}` : `Windows-økt ${eier.okt}`}).`,
  );
  throw new AnnenBrukerFeil(annenBrukerTekst(url, navn));
}
