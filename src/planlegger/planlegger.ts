/**
 * Planlagte oppgaver: lagring, kjøring etter tidsplan, kø, etterkjøring og prosess-lås.
 *
 * - Oppgavene ligger i ~/.leiv/planlagte.json og kjøringene i ~/.leiv/kjoringer.json (de siste 500).
 * - Bare én prosess om gangen kjører planleggeren (lås i ~/.leiv/planlegger.lock). Eieren fornyer låsen
 *   (endringstiden på filen) ved hver sjekk. Andre prosesser følger med på kjøringene fra filen, og tar over når
 *   eieren avslutter: straks hvis prosessen ikke finnes lenger, ellers når låsen ikke er fornyet på ett minutt
 *   (etter krasj eller strømbrudd kan pid-en være gjenbrukt av en annen prosess, og datamappen kan være delt).
 * - Høyst to kjøringer går samtidig. Resten venter i kø.
 * - Var Leiv lukket da en oppgave skulle kjøre, kjøres den én gang ved oppstart hvis det er under 12 timer siden
 *   og oppgaven tillater det («kjør hvis glemt»).
 * - Selve agentkjøringen er injisert (`kjor`), slik at modulen ikke kjenner agentløkken.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Cron } from "croner";
import { DATAMAPPE, lesJson, skrivJson, sikreMappe } from "../stier.js";
import { feilForLogg } from "../loggvask.js";
import { erStyrke, type Styrke } from "../styrke.js";
import { erInstruksvarsel } from "./sammendrag.js";
import { vilkarErGodtatt } from "../vilkar.js";
import {
  TIDSSONE,
  beskrivTidsplan,
  cronOppsett,
  engangstidspunkt,
  forrigeKjoring,
  formaterTidspunkt,
  nesteKjoringer,
  validerTidsplan,
  type Tidsplan,
} from "./tidsplan.js";

export type { Tidsplan } from "./tidsplan.js";

export const planleggerStier = {
  oppgaver: path.join(DATAMAPPE, "planlagte.json"),
  kjoringer: path.join(DATAMAPPE, "kjoringer.json"),
  las: path.join(DATAMAPPE, "planlegger.lock"),
};

export const MAKS_KJORINGER = 500;
export const MAKS_SAMTIDIGE = 2;
export const ETTERKJORING_TIMER = 12;
export const MAKS_VARIGHET_MINUTTER = 120;
/** En lås som ikke er fornyet på så lenge, kan tas over (eieren fornyer den ved hver sjekk). */
export const LAS_FORELDET_MS = 60_000;
/** En kjøring som starter mer enn så mye etter tidspunktet (f.eks. etter hvilemodus), regnes som glemt. */
const FOR_SENT_MS = 5 * 60_000;
/** Lengste tid mellom to sjekker, så låsen alltid fornyes i god tid før den regnes som foreldet. */
const MAKS_SJEKK_INTERVALL_MS = 20_000;
const MAKS_AVSLATTE = 20;

/** Hva agenten får gjøre når ingen er til stede for å godkjenne. */
export type Tillatelser = "les" | "skriv" | "full";

export interface PlanlagtOppgave {
  id: string;
  navn: string;
  oppdrag: string;
  modellId?: string;
  /** Styrken for oppgaven. Mangler: modellens standard. Aldri Ultracode eller Ultra. */
  styrke?: Styrke;
  arbeidsmappe: string;
  tidsplan: Tidsplan;
  tillatelser: Tillatelser;
  /** Verktøygrupper som er slått av for oppgaven (se VERKTOYGRUPPER). */
  avslatteVerktoy?: string[];
  /** Koblinger (id-er) oppgaven får bruke. */
  koblinger?: string[];
  /**
   * Oppgaven kan klikke, fylle ut og sende inn skjemaer på nettsteder brukeren har godkjent.
   * Bare med «skriv» eller «full». Mangler: av. Lagres bare når den er på.
   */
  nettleserhandlinger?: boolean;
  aktiv: boolean;
  /** Kjør én gang ved oppstart hvis Leiv var lukket da oppgaven skulle kjøre (innen 12 timer). */
  kjorHvisGlemt: boolean;
  /** Vis et skrivebordsvarsel når kjøringen er ferdig eller feiler. */
  varsle: boolean;
  opprettet: string;
  endret: string;
  /** Når oppgaven sist startet (ISO). */
  sistKjort?: string;
}

export type Kjoringsstatus = "kjorer" | "ferdig" | "feil" | "avbrutt" | "hoppet-over";
export type Utlosning = "plan" | "manuelt" | "etterkjoring";

export interface Kjoring {
  id: string;
  oppgaveId: string;
  /** Oppgavens navn da kjøringen startet. */
  navn?: string;
  start: string;
  slutt?: string;
  status: Kjoringsstatus;
  /** true mens kjøringen venter i kø (status er da "kjorer"). */
  venter?: boolean;
  oktId?: string;
  sammendrag?: string;
  /** Hindrer at en kjøring som fortsatt pågår, skriver tilbake en slettet samtale. */
  oktSlettet?: true;
  feil?: string;
  utlost: Utlosning;
  /** Det planlagte tidspunktet kjøringen hører til (ISO), for plan og etterkjøring. */
  planlagt?: string;
  /**
   * Handlinger agenten ikke fikk gjøre fordi oppgavens tillatelser ikke dekket dem (korte beskrivelser,
   * f.eks. «Opprett referat.md»). Kjøringen kan likevel være «ferdig»: Vis da «Fullført · 1 handling avslått».
   */
  avslatt?: string[];
  /** Prosessen som kjører den. */
  pid?: number;
}

export interface NyPlanlagtOppgave {
  navn: string;
  oppdrag: string;
  modellId?: string;
  styrke?: Styrke;
  arbeidsmappe: string;
  tidsplan: Tidsplan;
  tillatelser?: Tillatelser;
  avslatteVerktoy?: string[];
  koblinger?: string[];
  nettleserhandlinger?: boolean;
  aktiv?: boolean;
  kjorHvisGlemt?: boolean;
  varsle?: boolean;
}

export type Oppgaveendring = Partial<NyPlanlagtOppgave>;

/** Feil i data fra brukeren. Meldingen er på norsk og kan vises direkte (HTTP 400). */
export class Valideringsfeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "Valideringsfeil";
  }
}

/* ---------- Lagring ---------- */

const tid = (iso?: string) => (iso ? Date.parse(iso) || 0 : 0);

function lesOppgaver(): PlanlagtOppgave[] {
  const d = lesJson<{ oppgaver?: PlanlagtOppgave[] } | PlanlagtOppgave[] | null>(planleggerStier.oppgaver, null);
  const liste = Array.isArray(d) ? d : d?.oppgaver;
  return Array.isArray(liste) ? liste.filter((o) => o && typeof o.id === "string") : [];
}

function skrivOppgaver(oppgaver: PlanlagtOppgave[]): void {
  skrivJson(planleggerStier.oppgaver, { versjon: 1, oppgaver }, true);
}

function lesKjoringer(): Kjoring[] {
  const d = lesJson<{ kjoringer?: Kjoring[] } | Kjoring[] | null>(planleggerStier.kjoringer, null);
  const liste = Array.isArray(d) ? d : d?.kjoringer;
  return Array.isArray(liste) ? liste.filter((k) => k && typeof k.id === "string") : [];
}

function skrivKjoringer(kjoringer: Kjoring[]): void {
  const ut = kjoringer.length > MAKS_KJORINGER ? kjoringer.slice(kjoringer.length - MAKS_KJORINGER) : kjoringer;
  skrivJson(planleggerStier.kjoringer, { versjon: 1, kjoringer: ut }, true);
}

/** Legger til eller oppdaterer én kjøring (les–endre–skriv, så andre prosessers kjøringer beholdes). */
function lagreKjoring(k: Kjoring): void {
  const alle = lesKjoringer();
  const i = alle.findIndex((x) => x.id === k.id);
  if (k.oktSlettet || alle[i]?.oktSlettet) {
    delete k.oktId;
    delete k.sammendrag;
    k.oktSlettet = true;
  }
  const kopi = { ...k };
  if (kopi.venter !== true) delete kopi.venter;
  if (kopi.status !== "kjorer") delete kopi.oktSlettet;
  if (i >= 0) alle[i] = kopi;
  else alle.push(kopi);
  skrivKjoringer(alle);
}

/** Endrer felt som planleggeren selv styrer (sistKjort, aktiv), uten å røre `endret`. */
function endreInternt(id: string, endring: (o: PlanlagtOppgave) => void): void {
  const alle = lesOppgaver();
  const o = alle.find((x) => x.id === id);
  if (!o) return;
  endring(o);
  skrivOppgaver(alle);
}

/* ---------- Validering ---------- */

const TILLATELSER: Tillatelser[] = ["les", "skriv", "full"];
const MAKS_NAVN = 120;
const MAKS_OPPDRAG = 20_000;

function renTidsplan(t: Tidsplan): Tidsplan {
  const sone = t.tidssone ? { tidssone: t.tidssone.trim() } : {};
  switch (t.type) {
    case "en-gang":
      return { type: "en-gang", tidspunkt: String(t.tidspunkt).trim(), ...sone };
    case "ukentlig":
      return { type: "ukentlig", klokkeslett: String(t.klokkeslett).trim(), dager: [...new Set(t.dager)].sort((a, b) => a - b), ...sone };
    case "manedlig":
      return { type: "manedlig", dag: t.dag, klokkeslett: String(t.klokkeslett).trim(), ...sone };
    case "cron":
      return { type: "cron", uttrykk: String(t.uttrykk).trim().replace(/\s+/g, " "), ...sone };
  }
}

function strengliste(v: unknown, navn: string): string[] | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Valideringsfeil(`${navn} må være en liste med tekster.`);
  return [...new Set(v.map((x) => x.trim()).filter(Boolean))];
}

/** Sjekker og rydder en hel oppgave. Kaster Valideringsfeil med norsk melding. */
function validerOgRydd(o: PlanlagtOppgave, naa: Date, sjekkTidsplan: boolean): PlanlagtOppgave {
  const navn = typeof o.navn === "string" ? o.navn.trim() : "";
  if (!navn) throw new Valideringsfeil("Gi oppgaven et navn.");
  if (navn.length > MAKS_NAVN) throw new Valideringsfeil(`Navnet kan ikke være lengre enn ${MAKS_NAVN} tegn.`);
  const oppdrag = typeof o.oppdrag === "string" ? o.oppdrag.trim() : "";
  if (!oppdrag) throw new Valideringsfeil("Skriv hva agenten skal gjøre.");
  if (oppdrag.length > MAKS_OPPDRAG) throw new Valideringsfeil(`Oppdraget kan ikke være lengre enn ${MAKS_OPPDRAG} tegn.`);
  if (typeof o.arbeidsmappe !== "string" || !o.arbeidsmappe.trim()) throw new Valideringsfeil("Velg en arbeidsmappe.");
  const arbeidsmappe = path.resolve(o.arbeidsmappe.trim());
  let erMappe = false;
  try {
    erMappe = fs.statSync(arbeidsmappe).isDirectory();
  } catch {}
  if (!erMappe) throw new Valideringsfeil(`Arbeidsmappen «${arbeidsmappe}» finnes ikke.`);
  if (!TILLATELSER.includes(o.tillatelser)) throw new Valideringsfeil("Tillatelsene må være «les», «skriv» eller «full».");
  if (!o.tidsplan || typeof o.tidsplan !== "object") throw new Valideringsfeil("Velg når oppgaven skal kjøre.");
  if (sjekkTidsplan) {
    const feil = validerTidsplan(o.tidsplan, naa);
    if (feil) throw new Valideringsfeil(feil);
  } else if (!["en-gang", "ukentlig", "manedlig", "cron"].includes(o.tidsplan.type)) {
    throw new Valideringsfeil("Ukjent type tidsplan.");
  }
  if (o.modellId !== undefined && typeof o.modellId !== "string") throw new Valideringsfeil("Ugyldig modell.");
  if (o.styrke !== undefined && !erStyrke(o.styrke)) throw new Valideringsfeil("Ukjent styrke.");
  for (const felt of ["aktiv", "kjorHvisGlemt", "varsle"] as const) {
    if (typeof o[felt] !== "boolean") throw new Valideringsfeil(`Feltet «${felt}» må være sant eller usant.`);
  }
  if (o.nettleserhandlinger !== undefined && typeof o.nettleserhandlinger !== "boolean") {
    throw new Valideringsfeil("Feltet «nettleserhandlinger» må være sant eller usant.");
  }
  const ut: PlanlagtOppgave = {
    ...o,
    navn,
    oppdrag,
    arbeidsmappe,
    tidsplan: renTidsplan(o.tidsplan),
    avslatteVerktoy: strengliste(o.avslatteVerktoy, "Avslåtte verktøy") ?? [],
  };
  const koblinger = strengliste(o.koblinger, "Koblinger");
  if (koblinger) ut.koblinger = koblinger;
  else delete ut.koblinger;
  if (ut.modellId?.trim()) ut.modellId = ut.modellId.trim();
  else delete ut.modellId;
  // Klikk og utfylling på nettsider krever «skriv» eller «full», og står bare i fila når det er slått på.
  if (ut.nettleserhandlinger !== true || ut.tillatelser === "les") delete ut.nettleserhandlinger;
  return ut;
}

/* ---------- CRUD ---------- */

export function listOppgaver(): PlanlagtOppgave[] {
  return lesOppgaver().sort((a, b) => tid(a.opprettet) - tid(b.opprettet));
}

export function hentOppgave(id: string): PlanlagtOppgave | undefined {
  return lesOppgaver().find((o) => o.id === id);
}

/** Lager en ny planlagt oppgave. Kaster Valideringsfeil hvis noe er feil. */
export function opprettOppgave(data: NyPlanlagtOppgave, naa: Date = new Date()): PlanlagtOppgave {
  if (!data || typeof data !== "object") throw new Valideringsfeil("Mangler opplysninger om oppgaven.");
  const iso = naa.toISOString();
  const utkast: PlanlagtOppgave = {
    id: crypto.randomUUID(),
    navn: data.navn,
    oppdrag: data.oppdrag,
    modellId: data.modellId,
    ...(data.styrke !== undefined ? { styrke: data.styrke } : {}),
    arbeidsmappe: data.arbeidsmappe,
    tidsplan: data.tidsplan,
    tillatelser: data.tillatelser ?? "les",
    avslatteVerktoy: data.avslatteVerktoy,
    koblinger: data.koblinger,
    ...(data.nettleserhandlinger !== undefined ? { nettleserhandlinger: data.nettleserhandlinger } : {}),
    aktiv: data.aktiv ?? true,
    kjorHvisGlemt: data.kjorHvisGlemt ?? true,
    varsle: data.varsle ?? true,
    opprettet: iso,
    endret: iso,
  };
  const oppgave = validerOgRydd(utkast, naa, true);
  const alle = lesOppgaver();
  alle.push(oppgave);
  skrivOppgaver(alle);
  return oppgave;
}

const ENDRBARE: (keyof NyPlanlagtOppgave)[] = [
  "navn", "oppdrag", "modellId", "styrke", "arbeidsmappe", "tidsplan", "tillatelser", "avslatteVerktoy", "koblinger", "nettleserhandlinger", "aktiv", "kjorHvisGlemt", "varsle",
];

/**
 * Endrer en oppgave. Bare feltene i `endring` endres (id, opprettet og sistKjort kan ikke endres).
 * Tidsplanen valideres når den endres, og når en inaktiv oppgave slås på igjen.
 */
export function oppdaterOppgave(id: string, endring: Oppgaveendring, naa: Date = new Date()): PlanlagtOppgave {
  const alle = lesOppgaver();
  const i = alle.findIndex((o) => o.id === id);
  if (i < 0) throw new Valideringsfeil("Fant ikke den planlagte oppgaven.");
  const gammel = alle[i];
  const ny: PlanlagtOppgave = { ...gammel };
  const rad = ny as unknown as Record<string, unknown>;
  for (const felt of ENDRBARE) {
    if (!endring || !(felt in endring)) continue;
    const verdi = (endring as Record<string, unknown>)[felt];
    if (verdi === undefined) continue;
    if (verdi === null && (felt === "modellId" || felt === "koblinger" || felt === "styrke")) delete rad[felt];
    else rad[felt] = verdi;
  }
  const sjekkTidsplan = endring?.tidsplan !== undefined || (endring?.aktiv === true && !gammel.aktiv);
  const oppgave = validerOgRydd(ny, naa, sjekkTidsplan);
  oppgave.endret = naa.toISOString();
  alle[i] = oppgave;
  skrivOppgaver(alle);
  return oppgave;
}

/** Sletter oppgaven og kjøringene dens. Gir false hvis den ikke fantes. */
export function slettOppgave(id: string): boolean {
  const alle = lesOppgaver();
  const igjen = alle.filter((o) => o.id !== id);
  if (igjen.length === alle.length) return false;
  skrivOppgaver(igjen);
  const kjoringer = lesKjoringer();
  const beholdte = kjoringer.filter((k) => k.oppgaveId !== id || k.status === "kjorer");
  if (beholdte.length !== kjoringer.length) skrivKjoringer(beholdte);
  return true;
}

/** Fjerner sammendraget og koblingen til samtalen fra kjøringene som hørte til en slettet samtale. */
export function glemOktIKjoringer(oktId: string): void {
  const kjoringer = lesKjoringer();
  let endret = false;
  for (const k of kjoringer) {
    if (k.oktId !== oktId) continue;
    delete k.oktId;
    delete k.sammendrag;
    if (k.status === "kjorer") k.oktSlettet = true;
    endret = true;
  }
  if (endret) skrivKjoringer(kjoringer);
}

/** Kjøringer, nyeste først. Med `oppgaveId` bare for den oppgaven. */
export function listKjoringer(oppgaveId?: string, maks = 50): Kjoring[] {
  return lesKjoringer()
    .filter((k) => !oppgaveId || k.oppgaveId === oppgaveId)
    .sort((a, b) => tid(b.start) - tid(a.start))
    .slice(0, Math.max(0, maks));
}

export function hentKjoring(id: string): Kjoring | undefined {
  return lesKjoringer().find((k) => k.id === id);
}

/* ---------- Prosess-lås ---------- */

interface Lasinnhold {
  pid: number;
  start: string;
  vert: string;
  /** Tilfeldig id for prosessen som eier låsen (pid-er gjenbrukes, og kan være like på to maskiner). */
  id?: string;
}

/** Låsen slik den ligger på disk: innholdet, teksten og endringstiden (hjerteslaget). */
interface Lasfil {
  innhold: Lasinnhold | null;
  tekst: string;
  mtimeMs: number;
}

/** Grenser for når en annen prosess sin lås kan tas over. */
interface Lasgrenser {
  /** Låsen regnes som foreldet når hjerteslaget er eldre enn dette. */
  foreldetMs: number;
  /** Så lenge må denne prosessen selv ha sett hjerteslaget stå stille før den tar over. */
  ventMs: number;
  /** Lengre pause enn dette mellom to sjekker betyr at denne prosessen har sovet (hvilemodus). */
  pauseMs: number;
}

const PROSESS_ID = crypto.randomUUID();

function lever(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function lesLasfil(): Lasfil | null {
  try {
    const tekst = fs.readFileSync(planleggerStier.las, "utf8");
    const mtimeMs = fs.statSync(planleggerStier.las).mtimeMs;
    let innhold: Lasinnhold | null = null;
    try {
      const d = JSON.parse(tekst) as Lasinnhold;
      if (typeof d?.pid === "number") innhold = d;
    } catch {}
    return { innhold, tekst, mtimeMs };
  } catch {
    return null;
  }
}

function lesLas(): Lasinnhold | null {
  return lesLasfil()?.innhold ?? null;
}

const sammeVert = (l: Lasinnhold) => !l.vert || l.vert === os.hostname();

/** Om låsen tilhører denne prosessen. Eldre låser uten id gjenkjennes på pid og maskinnavn. */
function erEgenLas(l: Lasinnhold): boolean {
  if (l.id) return l.id === PROSESS_ID;
  return l.pid === process.pid && sammeVert(l);
}

/** Om eieren av låsen ser ut til å være i gang (for status). */
function lasSerLevendeUt(f: Lasfil, foreldetMs: number): boolean {
  const l = f.innhold;
  if (!l) return false;
  if (erEgenLas(l)) return true;
  if (sammeVert(l) && (l.pid === process.pid || !lever(l.pid))) return false;
  return Date.now() - f.mtimeMs <= foreldetMs;
}

/** Hva denne prosessen har sett av låsen til en annen prosess: samme hjerteslag fra `siden` til `sist`. */
let observert: { nokkel: string; siden: number; sist: number } | null = null;

/**
 * Om låsen til en annen prosess kan tas over:
 * - Prosessen finnes ikke lenger (samme maskin): straks.
 * - Ellers når hjerteslaget er eldre enn `foreldetMs`, og denne prosessen selv har vært våken og sett det stå
 *   stille i minst `ventMs`. Da får en eier som nettopp våknet fra hvilemodus, tid til å fornye låsen først.
 *   Dette dekker gjenbrukte pid-er (etter krasj, strømbrudd eller en hard stopp) og datamapper som deles mellom maskiner.
 */
function lasErForeldet(f: Lasfil, g: Lasgrenser): boolean {
  const l = f.innhold;
  if (!l) return false;
  // Samme maskin: Prosessen finnes ikke, eller pid-en er denne prosessen (som ikke skrev låsen).
  if (sammeVert(l) && (l.pid === process.pid || !lever(l.pid))) return true;
  const naa = Date.now();
  const nokkel = `${f.tekst}|${f.mtimeMs}`;
  if (!observert || observert.nokkel !== nokkel || naa - observert.sist > g.pauseMs || naa < observert.sist) {
    observert = { nokkel, siden: naa, sist: naa };
  } else {
    observert.sist = naa;
  }
  const settStille = naa - observert.siden;
  return settStille >= g.ventMs && Math.max(naa - f.mtimeMs, settStille) > g.foreldetMs;
}

/** Planleggeren i denne prosessen som har låsen (låsen gjelder per prosess). */
let lasholder: Planlegger | null = null;

/**
 * Prøver å ta låsen. Gir den forrige eieren når en foreldet lås ble tatt over (så kjøringene dens kan ryddes),
 * `true` når låsen ble tatt uten at noen hadde den, og `false` når en annen prosess har den.
 */
function taLas(eier: Planlegger, g: Lasgrenser): Lasinnhold | boolean {
  if (lasholder) return lasholder === eier;
  sikreMappe(path.dirname(planleggerStier.las));
  let forrige: Lasinnhold | null = null;
  for (let forsok = 0; forsok < 3; forsok++) {
    try {
      const fd = fs.openSync(planleggerStier.las, "wx", 0o600);
      try {
        const innhold: Lasinnhold = { pid: process.pid, start: new Date().toISOString(), vert: os.hostname(), id: PROSESS_ID };
        fs.writeSync(fd, JSON.stringify(innhold));
      } finally {
        fs.closeSync(fd);
      }
      lasholder = eier;
      observert = null;
      return forrige ?? true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") return false;
    }
    const fil = lesLasfil();
    if (!fil) continue; // Fjernet i mellomtiden: prøv igjen.
    if (fil.innhold && erEgenLas(fil.innhold)) {
      lasholder = eier;
      return true;
    }
    if (fil.innhold) {
      if (!lasErForeldet(fil, g)) return false;
    } else if (Date.now() - fil.mtimeMs < 5_000) {
      // Tom eller ødelagt fil: en annen prosess kan være midt i å skrive den.
      return false;
    }
    // Fjern bare låsen vi vurderte. En annen prosess kan ha tatt over i mellomtiden.
    const igjen = lesLasfil();
    if (igjen && (igjen.tekst !== fil.tekst || igjen.mtimeMs !== fil.mtimeMs)) return false;
    try {
      fs.rmSync(planleggerStier.las, { force: true });
    } catch {}
    forrige = fil.innhold;
  }
  return false;
}

/** Eieren fornyer låsen (hjerteslag), så andre prosesser ser at den fortsatt er i gang. */
function fornyLas(): void {
  try {
    const naa = new Date();
    fs.utimesSync(planleggerStier.las, naa, naa);
  } catch {}
}

function frigiLas(eier: Planlegger): void {
  if (lasholder !== eier) return;
  lasholder = null;
  try {
    const l = lesLas();
    if (l && erEgenLas(l)) fs.rmSync(planleggerStier.las, { force: true });
  } catch {}
}

/* ---------- Planleggeren ---------- */

export interface Planleggerhendelse {
  type: "kjoring_startet" | "kjoring_ferdig" | "kjoring_feilet";
  oppgaveId: string;
  navn: string;
  kjoringId: string;
  oktId?: string;
  /** Sammendraget (ferdig) eller feilmeldingen (feilet). */
  melding?: string;
  status?: Kjoringsstatus;
  utlost?: Utlosning;
  /** Antall handlinger som ble avslått fordi oppgavens tillatelser ikke dekket dem (bare når det er noen). */
  avslatt?: number;
}

export interface Kjorekontekst {
  /** Avbrytes når brukeren stopper kjøringen, når den tar for lang tid, eller når Leiv avslutter. */
  signal: AbortSignal;
  /** Meld fra om økten så snart den er laget, så grensesnittet kan lenke til den mens agenten jobber. */
  meldOkt: (oktId: string) => void;
  /**
   * Meld fra hver gang en handling avslås automatisk fordi oppgavens tillatelser ikke dekker den
   * (f.eks. «Opprett referat.md»). Lagres på kjøringen og vises i varselet.
   */
  meldAvslatt: (beskrivelse: string) => void;
}

export interface PlanleggerValg {
  /** Kjører oppgaven (én agenttur uten bruker til stede) og gir økt-id og et kort sammendrag. */
  kjor: (o: PlanlagtOppgave, kjoring: Kjoring, kontekst: Kjorekontekst) => Promise<{ oktId: string; sammendrag: string }>;
  varsle: (tittel: string, tekst: string) => void;
  hendelse: (h: Planleggerhendelse) => void;
  /** Standard 2. */
  maksSamtidige?: number;
  /** Klokke for etterkjøring og status (for tester). Selve tidsplanene følger systemklokka. */
  naa?: () => Date;
  /** Standard 12. */
  etterkjoringTimer?: number;
  /** Lengste tillatte kjøring før den stoppes. Standard 120. */
  maksVarighetMinutter?: number;
  /**
   * Hvor ofte planleggeren ser etter endringer fra andre prosesser, fornyer låsen og prøver å ta den.
   * Standard 10 000, høyst 20 000.
   */
  sjekkIntervallMs?: number;
  /** Når en lås som ikke er fornyet, regnes som foreldet og kan tas over. Standard 60 000 (for tester). */
  lasForeldetMs?: number;
  /** Hold prosessen i live selv om ingen oppgaver venter (for «leiv tjeneste»). Standard false. */
  holdILive?: boolean;
  /** Om brukervilkårene er godtatt (for tester). Standard: `vilkarErGodtatt` i src/vilkar.ts. */
  vilkarGodtatt?: () => boolean;
}

/** Til loggen og kjøringer som hoppes over før brukervilkårene er godtatt. Nevner ingen oppgaver. */
export const VENTER_PA_VILKAR = "Planlagte oppgaver venter til brukervilkårene for Leiv er godtatt.";
export const HOPPET_OVER_VILKAR = "Brukervilkårene for Leiv var ikke godtatt.";

export interface Oppgavestatus {
  id: string;
  navn: string;
  aktiv: boolean;
  beskrivelse: string;
  /** Neste kjøring (ISO), eller null. */
  neste: string | null;
  /** «i morgen kl. 07.30» osv. */
  nesteTekst: string | null;
  sistKjort?: string;
  kjorer: boolean;
  venter: boolean;
}

export interface Planleggerstatus {
  /** true hvis denne prosessen kjører planleggeren. */
  aktiv: boolean;
  /** Prosessen som har låsen, eller null. */
  eierPid: number | null;
  tidssone: string;
  maksSamtidige: number;
  /** Kjøringer i gang og i kø i denne prosessen. */
  kjorer: number;
  venter: number;
  oppgaver: Oppgavestatus[];
}

interface Post {
  kjoring: Kjoring;
  kontroller: AbortController;
  grunn?: string;
  ferdig: (k: Kjoring) => void;
}

const kort = (s: string, maks: number) => {
  const r = s.replace(/\s+/g, " ").trim();
  return r.length > maks ? `${r.slice(0, maks - 1).trimEnd()}…` : r;
};

/** Det planlagte tidspunktet croner fyrer for nå (med litt slingringsmonn, siden croner kan fyre et øyeblikk før). */
function planlagtNaa(o: PlanlagtOppgave): string | undefined {
  return forrigeKjoring(o.tidsplan, new Date(Date.now() + 1_000))?.toISOString();
}

/** «1 handling» / «3 handlinger». */
const handlinger = (n: number) => `${n} ${n === 1 ? "handling" : "handlinger"}`;

export class Planlegger {
  private readonly valg: PlanleggerValg;
  private readonly maks: number;
  private readonly naa: () => Date;
  private jobber = new Map<string, { cron: Cron; noekkel: string }>();
  private aktive = new Map<string, Post>();
  private ko: Post[] = [];
  private harLas = false;
  private startet = false;
  private tidtaker: NodeJS.Timeout | null = null;
  private sistLestOppgaver = -1;
  /** Kjøringer fra andre prosesser vi har sett (id → tilstand), for hendelser i følgemodus. */
  private sett: Map<string, string> | null = null;
  private readonly vedAvslutning = () => frigiLas(this);
  private readonly intervall: number;
  private readonly lasgrenser: Lasgrenser;
  /** Har meldt i loggen at oppgavene venter på brukervilkårene (én gang til de er godtatt). */
  private ventetPaVilkar = false;

  constructor(valg: PlanleggerValg) {
    this.valg = valg;
    this.maks = Math.max(1, valg.maksSamtidige ?? MAKS_SAMTIDIGE);
    this.naa = valg.naa ?? (() => new Date());
    this.intervall = Math.min(Math.max(10, valg.sjekkIntervallMs ?? 10_000), MAKS_SJEKK_INTERVALL_MS);
    const foreldetMs = Math.max(valg.lasForeldetMs ?? LAS_FORELDET_MS, 2 * this.intervall);
    this.lasgrenser = {
      foreldetMs,
      ventMs: Math.max(3 * this.intervall, foreldetMs / 2),
      pauseMs: Math.max(3 * this.intervall, 1_000),
    };
  }

  /**
   * Starter planleggeren. Tar låsen, rydder opp etter avbrutte kjøringer, planlegger alle aktive oppgaver
   * og tar igjen glemte kjøringer. Har en annen prosess låsen, gir den false: Da følger denne prosessen bare med
   * (hendelser for kjøringer i den andre prosessen) og tar over når den andre avslutter eller slutter å fornye låsen.
   */
  start(): boolean {
    if (this.startet) return this.harLas;
    this.startet = true;
    this.tidtaker = setInterval(() => this.sjekk(), this.intervall);
    if (!this.valg.holdILive) this.tidtaker.unref();
    // Før brukervilkårene er godtatt, planlegges ingenting. Sjekken over prøver igjen til de er godtatt.
    if (!this.vilkarOk()) return false;
    if (!this.taOver()) this.folgAndre();
    return this.harLas;
  }

  /** Stopper planleggeren, avbryter kjøringer i gang og i kø, og slipper låsen. */
  stopp(): void {
    if (this.tidtaker) clearInterval(this.tidtaker);
    this.tidtaker = null;
    for (const j of this.jobber.values()) j.cron.stop();
    this.jobber.clear();
    const slutt = this.naa().toISOString();
    for (const post of this.ko.splice(0)) {
      Object.assign(post.kjoring, { status: "avbrutt", slutt, feil: "Leiv ble avsluttet før kjøringen startet.", venter: undefined });
      lagreKjoring(post.kjoring);
      post.ferdig(post.kjoring);
    }
    for (const post of this.aktive.values()) {
      post.grunn = "Leiv ble avsluttet før kjøringen var ferdig.";
      // Skriv statusen straks: prosessen kan avslutte før kjøringen rekker å rydde selv.
      Object.assign(post.kjoring, { status: "avbrutt", slutt, feil: post.grunn });
      lagreKjoring(post.kjoring);
      post.kontroller.abort();
    }
    process.removeListener("exit", this.vedAvslutning);
    frigiLas(this);
    this.harLas = false;
    this.startet = false;
    this.sett = null;
  }

  /** Ser etter med en gang (for eksempel når brukervilkårene nettopp er godtatt), i stedet for ved neste sjekk. */
  vekk(): void {
    if (this.startet) this.sjekk();
  }

  /** Planlegger oppgavene på nytt fra filen. Kall etter endringer (opprett, endre, slett). */
  synkroniser(): void {
    if (!this.harLas) return;
    this.sistLestOppgaver = mtime(planleggerStier.oppgaver);
    const naa = this.naa();
    const beholdes = new Set<string>();
    for (const o of lesOppgaver()) {
      if (!o.aktiv) continue;
      const noekkel = JSON.stringify(o.tidsplan);
      const gammel = this.jobber.get(o.id);
      if (gammel && gammel.noekkel === noekkel && !gammel.cron.isStopped()) {
        beholdes.add(o.id);
        continue;
      }
      gammel?.cron.stop();
      this.jobber.delete(o.id);
      // Ny eller endret plan, for eksempel lagret fra en annen Leiv-prosess: Har tidspunktet passert før
      // planleggeren fikk vite om det, tas det igjen (croner fyrer ikke for tidspunkter som har passert).
      this.taIgjen(o, naa, "forsinket");
      const oppsett = cronOppsett(o.tidsplan);
      if (!oppsett) continue;
      if (oppsett.monster instanceof Date && (oppsett.monster.getTime() <= Date.now() || oppsett.monster.getTime() <= naa.getTime())) continue;
      try {
        const id = o.id;
        const cron = new Cron(
          oppsett.monster,
          {
            ...oppsett.valg,
            unref: true,
            protect: () => {
              const naavaerende = hentOppgave(id);
              if (naavaerende) this.hoppOver(naavaerende, "Forrige kjøring av oppgaven var ikke ferdig ennå.", planlagtNaa(naavaerende));
            },
            catch: (e) => console.error(`Planlagt oppgave ${id}: ${feilForLogg(e)}`),
          },
          () => this.vedTidspunkt(id),
        );
        this.jobber.set(o.id, { cron, noekkel });
        beholdes.add(o.id);
      } catch (e) {
        // Id-en, ikke navnet: navnet kan ha personopplysninger i seg, og loggen deles gjerne når noe går galt.
        console.error(`Kunne ikke planlegge oppgaven ${o.id}: ${feilForLogg(e)}`);
      }
    }
    for (const [id, j] of this.jobber) {
      if (!beholdes.has(id)) {
        j.cron.stop();
        this.jobber.delete(id);
      }
    }
  }

  /**
   * Kjører oppgaven nå (også når den er slått av). Gir kjøringen straks; den kan vente i kø (venter: true).
   * Kjører oppgaven allerede i denne prosessen, gis den pågående kjøringen.
   */
  kjorNaa(id: string): Kjoring {
    const o = hentOppgave(id);
    if (!o) throw new Valideringsfeil("Fant ikke den planlagte oppgaven.");
    const pagaende = this.finnPost(id);
    if (pagaende) return { ...pagaende.kjoring };
    return { ...this.settIKo(o, "manuelt").kjoring };
  }

  /** Avbryter en kjøring i gang eller i kø. Gir false hvis den ikke finnes i denne prosessen. */
  avbryt(kjoringId: string): boolean {
    const i = this.ko.findIndex((p) => p.kjoring.id === kjoringId);
    if (i >= 0) {
      const [post] = this.ko.splice(i, 1);
      Object.assign(post.kjoring, { status: "avbrutt", slutt: this.naa().toISOString(), feil: "Kjøringen ble avbrutt før den startet.", venter: undefined });
      lagreKjoring(post.kjoring);
      this.send("kjoring_feilet", post.kjoring, post.kjoring.feil);
      post.ferdig(post.kjoring);
      return true;
    }
    const aktiv = this.aktive.get(kjoringId);
    if (!aktiv) return false;
    aktiv.grunn = "Kjøringen ble avbrutt.";
    aktiv.kontroller.abort();
    return true;
  }

  /** Neste kjøring per oppgave, og om planleggeren kjører i denne prosessen. */
  status(): Planleggerstatus {
    const naa = this.naa();
    const las = lesLasfil();
    const iGang = lesKjoringer().filter((k) => k.status === "kjorer" && lever(k.pid));
    return {
      aktiv: this.harLas,
      eierPid: this.harLas ? process.pid : las?.innhold && lasSerLevendeUt(las, this.lasgrenser.foreldetMs) ? las.innhold.pid : null,
      tidssone: TIDSSONE,
      maksSamtidige: this.maks,
      kjorer: this.aktive.size,
      venter: this.ko.length,
      oppgaver: listOppgaver().map((o) => {
        const neste = o.aktiv ? nesteKjoringer(o.tidsplan, 1, naa)[0] : undefined;
        const egne = iGang.filter((k) => k.oppgaveId === o.id);
        return {
          id: o.id,
          navn: o.navn,
          aktiv: o.aktiv,
          beskrivelse: beskrivTidsplan(o.tidsplan),
          neste: neste ? neste.toISOString() : null,
          nesteTekst: neste ? formaterTidspunkt(neste, naa, o.tidsplan.tidssone || TIDSSONE) : null,
          ...(o.sistKjort ? { sistKjort: o.sistKjort } : {}),
          kjorer: egne.some((k) => !k.venter),
          venter: egne.some((k) => k.venter === true),
        };
      }),
    };
  }

  /* ----- Internt ----- */

  private taOver(): boolean {
    if (this.harLas) return true;
    const r = taLas(this, this.lasgrenser);
    if (r === false) return false;
    this.harLas = true;
    this.sett = null;
    process.once("exit", this.vedAvslutning);
    this.ryddForeldede(typeof r === "object" ? r : undefined);
    // Først etterkjøring (Leiv var ikke i gang), så planlegging av resten.
    this.etterkjor();
    this.synkroniser();
    return true;
  }

  /** Om brukervilkårene er godtatt. Meldes én gang i loggen mens oppgavene venter. */
  private vilkarOk(): boolean {
    let ok: boolean;
    try {
      ok = (this.valg.vilkarGodtatt ?? vilkarErGodtatt)();
    } catch {
      ok = false;
    }
    if (ok) this.ventetPaVilkar = false;
    else if (!this.ventetPaVilkar) {
      this.ventetPaVilkar = true;
      console.log(VENTER_PA_VILKAR);
    }
    return ok;
  }

  private sjekk(): void {
    try {
      if (!this.harLas) {
        if (!this.vilkarOk()) return;
        if (!this.taOver()) this.folgAndre();
        return;
      }
      const eier = lesLas();
      if (!eier) {
        // Låsfilen er borte (slettet for hånd): skriv den på nytt.
        frigiLas(this);
        if (taLas(this, this.lasgrenser) === false) return this.mistLas();
      } else if (!erEgenLas(eier)) {
        // En annen prosess har tatt låsen (den mente denne var foreldet). Gi slipp, og vurder låsen på nytt ved neste sjekk.
        return this.mistLas();
      } else {
        fornyLas();
      }
      if (mtime(planleggerStier.oppgaver) !== this.sistLestOppgaver) this.synkroniser();
    } catch (e) {
      console.error(`Planleggeren: ${feilForLogg(e)}`);
    }
  }

  /** En annen prosess har tatt låsen: slutt å planlegge her (kjøringer i gang får fullføre). */
  private mistLas(): void {
    for (const j of this.jobber.values()) j.cron.stop();
    this.jobber.clear();
    if (lasholder === this) lasholder = null;
    process.removeListener("exit", this.vedAvslutning);
    this.harLas = false;
  }

  /**
   * Kjøringer som står som «kjorer» fra en prosess som ikke lever lenger, merkes som avbrutt. Det gjelder også
   * kjøringene til eieren av en foreldet lås (pid-en kan være gjenbrukt av en annen prosess).
   */
  private ryddForeldede(forrigeEier?: Lasinnhold): void {
    const alle = lesKjoringer();
    let endret = false;
    const slutt = this.naa().toISOString();
    for (const k of alle) {
      if (k.status !== "kjorer" || this.aktive.has(k.id) || this.ko.some((p) => p.kjoring.id === k.id)) continue;
      const fraForrigeEier = forrigeEier !== undefined && k.pid === forrigeEier.pid && k.pid !== process.pid;
      if (!fraForrigeEier && k.pid !== process.pid && lever(k.pid)) continue;
      k.status = "avbrutt";
      k.slutt = slutt;
      k.feil = k.venter ? "Leiv ble avsluttet før kjøringen startet." : "Leiv ble avsluttet før kjøringen var ferdig.";
      delete k.venter;
      endret = true;
    }
    if (endret) skrivKjoringer(alle);
  }

  /** Tar igjen kjøringer som ble glemt mens Leiv var lukket. */
  private etterkjor(): void {
    const naa = this.naa();
    for (const o of lesOppgaver()) this.taIgjen(o, naa, "oppstart");
  }

  /**
   * Kjører eller hopper over den siste planlagte kjøringen (`forrige`) for en oppgave:
   * - «oppstart»: Leiv var ikke i gang på tidspunktet.
   * - «forsinket»: Planen nådde planleggeren først etter tidspunktet (f.eks. lagret fra en annen prosess).
   * - «hvilemodus»: Croner fyrte, men kanskje mye for sent fordi maskinen sov.
   * Er den under 5 minutter for sent («forsinket» og «hvilemodus»), kjøres den som vanlig. Ellers kjøres den én gang
   * hvis det er under 12 timer siden og oppgaven tillater det, og registreres ellers som hoppet over.
   * En engangsoppgave slås av når tidspunktet er tatt hånd om.
   */
  private taIgjen(
    o: PlanlagtOppgave,
    naa: Date,
    arsak: "oppstart" | "forsinket" | "hvilemodus",
    forrige: Date | null = forrigeKjoring(o.tidsplan, naa),
  ): { kjoring: Kjoring; ferdig: Promise<Kjoring> } | null {
    if (!o.aktiv || !forrige || this.finnPost(o.id)) return null;
    // Tidspunkter før oppgaven sist ble kjørt, laget eller endret, regnes ikke som glemt.
    if (arsak !== "hvilemodus" && forrige.getTime() <= Math.max(tid(o.sistKjort), tid(o.opprettet), tid(o.endret))) return null;
    const planlagt = forrige.toISOString();
    const engang = o.tidsplan.type === "en-gang";
    // Allerede kjørt eller hoppet over (f.eks. fordi forrige kjøring ikke var ferdig ennå).
    if (lesKjoringer().some((k) => k.oppgaveId === o.id && k.planlagt === planlagt && k.status !== "avbrutt")) {
      if (engang) this.slaAvEngang(o.id);
      return null;
    }
    const forsinkelse = naa.getTime() - forrige.getTime();
    if (arsak !== "oppstart" && forsinkelse <= FOR_SENT_MS) return this.settIKo(o, "plan", planlagt);
    const timer = this.valg.etterkjoringTimer ?? ETTERKJORING_TIMER;
    if (o.kjorHvisGlemt && forsinkelse <= timer * 3_600_000) return this.settIKo(o, "etterkjoring", planlagt);
    const da = formaterTidspunkt(forrige, naa, o.tidsplan.tidssone || TIDSSONE);
    const hvorfor =
      arsak === "oppstart"
        ? `Leiv var ikke i gang ${da}`
        : arsak === "hvilemodus"
          ? `Oppgaven skulle ha kjørt ${da}, men maskinen var i hvilemodus`
          : `Oppgaven skulle ha kjørt ${da}, men Leiv fikk ikke planlagt den i tide`;
    this.hoppOver(o, `${hvorfor}${o.kjorHvisGlemt ? `, og det er mer enn ${timer} timer siden` : ""}.`, planlagt);
    if (engang) this.slaAvEngang(o.id);
    return null;
  }

  /** Slår av en engangsoppgave som er ferdig (kjørt eller hoppet over), og stopper jobben dens. */
  private slaAvEngang(id: string): void {
    endreInternt(id, (x) => (x.aktiv = false));
    this.jobber.get(id)?.cron.stop();
    this.jobber.delete(id);
  }

  /** Kalles av croner på det planlagte tidspunktet. Løftet varer til kjøringen er ferdig (protect hindrer overlapp). */
  private async vedTidspunkt(id: string): Promise<void> {
    const o = hentOppgave(id);
    if (!o || !o.aktiv) return;
    const naa = new Date();
    const forrige = forrigeKjoring(o.tidsplan, new Date(naa.getTime() + 1_000));
    if (this.finnPost(id)) {
      this.hoppOver(o, "Oppgaven kjørte allerede.", forrige?.toISOString());
      return;
    }
    if (!forrige) {
      await this.settIKo(o, "plan").ferdig;
      return;
    }
    // Croner slår sammen kjøringer som ble borte mens maskinen sov, og fyrer én gang ved oppvåkning.
    // Kommer kjøringen mye for sent, gjelder de samme reglene som for etterkjøring ved oppstart.
    const r = this.taIgjen(o, naa, "hvilemodus", forrige);
    if (r) await r.ferdig;
  }

  private finnPost(oppgaveId: string): Post | undefined {
    for (const p of this.aktive.values()) if (p.kjoring.oppgaveId === oppgaveId) return p;
    return this.ko.find((p) => p.kjoring.oppgaveId === oppgaveId);
  }

  private settIKo(o: PlanlagtOppgave, utlost: Utlosning, planlagt?: string): { kjoring: Kjoring; ferdig: Promise<Kjoring> } {
    const kjoring: Kjoring = {
      id: crypto.randomUUID(),
      oppgaveId: o.id,
      navn: o.navn,
      start: this.naa().toISOString(),
      status: "kjorer",
      venter: true,
      utlost,
      ...(planlagt ? { planlagt } : {}),
      pid: process.pid,
    };
    lagreKjoring(kjoring);
    let ferdig!: (k: Kjoring) => void;
    const lofte = new Promise<Kjoring>((r) => (ferdig = r));
    this.ko.push({ kjoring, kontroller: new AbortController(), ferdig });
    this.pump();
    return { kjoring, ferdig: lofte };
  }

  private pump(): void {
    while (this.aktive.size < this.maks && this.ko.length) {
      const post = this.ko.shift() as Post;
      this.aktive.set(post.kjoring.id, post);
      void this.utfor(post);
    }
  }

  private async utfor(post: Post): Promise<void> {
    const { kjoring, kontroller } = post;
    const o = hentOppgave(kjoring.oppgaveId);
    let tidsfrist: NodeJS.Timeout | undefined;
    try {
      if (!o) {
        Object.assign(kjoring, { status: "avbrutt", feil: "Oppgaven er slettet.", venter: undefined, slutt: this.naa().toISOString() });
        lagreKjoring(kjoring);
        return;
      }
      // Kjøres aldri før brukervilkårene er godtatt (også en kjøring som sto i kø).
      if (!this.vilkarOk()) {
        Object.assign(kjoring, { status: "hoppet-over", feil: HOPPET_OVER_VILKAR, venter: undefined, slutt: this.naa().toISOString() });
        lagreKjoring(kjoring);
        this.send("kjoring_feilet", kjoring, kjoring.feil);
        return;
      }
      const start = this.naa().toISOString();
      kjoring.start = start;
      delete kjoring.venter;
      kjoring.navn = o.navn;
      lagreKjoring(kjoring);
      endreInternt(o.id, (x) => (x.sistKjort = start));
      this.send("kjoring_startet", kjoring);

      const minutter = this.valg.maksVarighetMinutter ?? MAKS_VARIGHET_MINUTTER;
      tidsfrist = setTimeout(() => {
        post.grunn = `Kjøringen tok mer enn ${minutter} minutter og ble stoppet.`;
        kontroller.abort();
      }, minutter * 60_000);
      tidsfrist.unref();

      const avbrudd = new Promise<never>((_, avvis) => {
        if (kontroller.signal.aborted) avvis(new Error("avbrutt"));
        kontroller.signal.addEventListener("abort", () => avvis(new Error("avbrutt")), { once: true });
      });
      avbrudd.catch(() => {});
      const kontekst: Kjorekontekst = {
        signal: kontroller.signal,
        meldOkt: (oktId) => {
          if (typeof oktId !== "string" || kjoring.slutt) return;
          kjoring.oktId = oktId;
          lagreKjoring(kjoring);
        },
        meldAvslatt: (beskrivelse) => {
          if (typeof beskrivelse !== "string" || kjoring.slutt) return;
          const tekst = kort(beskrivelse, 200).replace(/\.$/, "") || "En handling";
          const liste = (kjoring.avslatt ??= []);
          if (liste.includes(tekst) || liste.length >= MAKS_AVSLATTE) return;
          liste.push(tekst);
          lagreKjoring(kjoring);
        },
      };
      try {
        const r = await Promise.race([Promise.resolve().then(() => this.valg.kjor(o, kjoring, kontekst)), avbrudd]);
        if (kontroller.signal.aborted) throw new Error("avbrutt");
        kjoring.status = "ferdig";
        if (r?.oktId) kjoring.oktId = r.oktId;
        if (r?.sammendrag) kjoring.sammendrag = kort(String(r.sammendrag), 2_000);
      } catch (e) {
        if (kontroller.signal.aborted) {
          kjoring.status = "avbrutt";
          kjoring.feil = post.grunn ?? "Kjøringen ble avbrutt.";
        } else {
          kjoring.status = "feil";
          kjoring.feil = kort(e instanceof Error ? e.message : String(e), 2_000) || "Ukjent feil.";
        }
      }
      kjoring.slutt = this.naa().toISOString();
      lagreKjoring(kjoring);

      if (kjoring.status === "ferdig") {
        this.send("kjoring_ferdig", kjoring, kjoring.sammendrag);
        const avslatt = kjoring.avslatt ?? [];
        // Varselet vises på skjermen og i varslingssenteret, også når andre ser skjermen. Det har derfor bare faste tekster
        // fra Leiv, aldri tekst fra svaret eller det agenten leste. Sammendraget står under «Siste kjøringer».
        if (o.varsle && avslatt.length) {
          this.varsle(
            `Leiv: «${o.navn}» er ferdig – ${handlinger(avslatt.length)} avslått`,
            "Oppgaven har ikke tillatelse til alt den prøvde å gjøre. Åpne Leiv for å se hva som ble avslått.",
          );
        } else if (o.varsle) {
          this.varsle(
            `Leiv: «${o.navn}» er ferdig`,
            kjoring.sammendrag && erInstruksvarsel(kjoring.sammendrag)
              ? "Agenten sier fra om instrukser i det den leste. Åpne Leiv for å se resultatet."
              : "Åpne Leiv for å se resultatet.",
          );
        }
      } else {
        this.send("kjoring_feilet", kjoring, kjoring.feil);
        if (o.varsle && kjoring.status === "feil") {
          this.varsle(`Leiv: «${o.navn}» stoppet med en feil`, "Åpne Leiv for å se hva som gikk galt.");
        }
      }

      // En engangsoppgave er ferdig når den har kjørt på (eller etter) tidspunktet sitt.
      if (o.tidsplan.type === "en-gang") {
        const tidspunkt = engangstidspunkt(o.tidsplan);
        if (kjoring.utlost !== "manuelt" || !tidspunkt || tidspunkt.getTime() <= this.naa().getTime()) this.slaAvEngang(o.id);
      }
    } catch (e) {
      console.error(`Planlagt kjøring ${kjoring.id}: ${feilForLogg(e)}`);
    } finally {
      if (tidsfrist) clearTimeout(tidsfrist);
      this.aktive.delete(kjoring.id);
      post.ferdig(kjoring);
      this.pump();
    }
  }

  private hoppOver(o: PlanlagtOppgave, grunn: string, planlagt?: string): void {
    const naa = this.naa().toISOString();
    lagreKjoring({
      id: crypto.randomUUID(),
      oppgaveId: o.id,
      navn: o.navn,
      start: naa,
      slutt: naa,
      status: "hoppet-over",
      feil: grunn,
      utlost: "plan",
      ...(planlagt ? { planlagt } : {}),
      pid: process.pid,
    });
  }

  private send(type: Planleggerhendelse["type"], k: Kjoring, melding?: string): void {
    try {
      this.valg.hendelse({
        type,
        oppgaveId: k.oppgaveId,
        navn: k.navn ?? "",
        kjoringId: k.id,
        ...(k.oktId ? { oktId: k.oktId } : {}),
        ...(melding ? { melding } : {}),
        status: k.status,
        utlost: k.utlost,
        ...(k.avslatt?.length ? { avslatt: k.avslatt.length } : {}),
      });
    } catch (e) {
      console.error(`Planleggerhendelse: ${feilForLogg(e)}`);
    }
  }

  private varsle(tittel: string, tekst: string): void {
    try {
      this.valg.varsle(tittel, tekst);
    } catch {}
  }

  /** Følgemodus: gir hendelser for kjøringer som en annen prosess (med låsen) starter og avslutter. */
  private folgAndre(): void {
    const forste = this.sett === null;
    const sett = (this.sett ??= new Map());
    const naa = new Set<string>();
    for (const k of lesKjoringer()) {
      if (k.pid === process.pid || k.status === "hoppet-over") continue;
      naa.add(k.id);
      const tilstand = k.status === "kjorer" ? (k.venter ? "venter" : "kjorer") : "slutt";
      const for_ = sett.get(k.id);
      sett.set(k.id, tilstand);
      if (forste || for_ === tilstand || for_ === "slutt") continue;
      if (tilstand === "kjorer") this.send("kjoring_startet", k);
      else if (tilstand === "slutt") {
        if (k.status === "ferdig") this.send("kjoring_ferdig", k, k.sammendrag);
        else this.send("kjoring_feilet", k, k.feil);
      }
    }
    for (const id of sett.keys()) if (!naa.has(id)) sett.delete(id);
  }
}

function mtime(fil: string): number {
  try {
    return fs.statSync(fil).mtimeMs;
  } catch {
    return 0;
  }
}
