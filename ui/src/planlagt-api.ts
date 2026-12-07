/* Typer og hjelpere for planlagte oppgaver (sider/Planlagt.tsx). Speiler src/planlegger/*.ts og API-et i server.ts. */
import { api, kallApi, type Modelloppsett, type Status, type Verktoygruppe } from "./api";
import { erLokalAdresse, erLokalModell, erUkjentEndepunkt, mottakerForModell } from "../../src/modelladresse";
import { lyttPaHendelsestrom } from "./hendelsestrom";
import { erStyrke, type Styrke } from "./styrke";

export type Tillatelser = "les" | "skriv" | "full";

export type Tidsplan =
  /** `tidspunkt` er ISO 8601. Uten tidssone («2026-12-03T14:00») leses den i Leivs tidssone. */
  | { type: "en-gang"; tidspunkt: string; tidssone?: string }
  /** `dager`: 1 = mandag … 7 = søndag. */
  | { type: "ukentlig"; klokkeslett: string; dager: number[]; tidssone?: string }
  | { type: "manedlig"; dag: number; klokkeslett: string; tidssone?: string }
  | { type: "cron"; uttrykk: string; tidssone?: string };

export type Tidsplantype = Tidsplan["type"];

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
  avslatteVerktoy?: string[];
  /** Koblinger (id-er) oppgaven får bruke. Mangler den, får oppgaven bruke alle aktive koblinger. */
  koblinger?: string[];
  /** Oppgaven kan klikke, fylle ut og sende inn skjemaer på godkjente nettsteder. Mangler: av (se `NETTLESERHANDLINGER`). */
  nettleserhandlinger?: boolean;
  aktiv: boolean;
  kjorHvisGlemt: boolean;
  varsle: boolean;
  opprettet: string;
  endret: string;
  sistKjort?: string;
}

export type Kjoringsstatus = "kjorer" | "ferdig" | "feil" | "avbrutt" | "hoppet-over";
export type Utlosning = "plan" | "manuelt" | "etterkjoring";

export interface Kjoring {
  id: string;
  oppgaveId: string;
  navn?: string;
  start: string;
  slutt?: string;
  status: Kjoringsstatus;
  /** true mens kjøringen venter i kø (status er da «kjorer»). */
  venter?: boolean;
  oktId?: string;
  sammendrag?: string;
  feil?: string;
  utlost: Utlosning;
  planlagt?: string;
  /** Handlinger som ble avslått fordi oppgavens tillatelser ikke dekket dem (korte beskrivelser, f.eks. «Opprett referat.md»). */
  avslatt?: string[];
}

/** Oppgaven slik API-et gir den: med beskrivelse, neste kjøring og siste kjøring. */
export interface OppgaveMedStatus extends PlanlagtOppgave {
  beskrivelse: string;
  neste: string | null;
  nesteTekst: string | null;
  kjorer: boolean;
  venter: boolean;
  sisteKjoring: Kjoring | null;
}

export interface Planleggerinfo {
  /** true hvis Leiv-prosessen som svarer, kjører planleggeren. */
  aktiv: boolean;
  eierPid: number | null;
  tidssone: string;
  maksSamtidige: number;
  kjorer: number;
  venter: number;
}

export interface Forhandsvisning {
  gyldig: boolean;
  feil?: string;
  beskrivelse: string;
  tidssone: string;
  neste: { iso: string; tidspunkt: string; tekst: string }[];
}

export interface Autostartstatus {
  plattform: string;
  stottet: boolean;
  pa: boolean;
  /** Om tjenesten kjører nå (null hvis det ikke kan sjekkes). */
  kjorer: boolean | null;
  metode: string | null;
  fil?: string;
  melding: string;
}

export type Koblingstype = "epost" | "kalender" | "nettleser" | "mcp";

/** Verktøygruppe fra GET /api/verktoy. Koblinger har `dynamisk` og id-en `kobling:<id>`. */
export interface Verktoyvalg extends Verktoygruppe {
  dynamisk?: boolean;
  type?: Koblingstype;
}

export type Planleggerhendelse =
  | { type: "tilkoblet"; planlegger?: Planleggerinfo }
  | {
      type: "kjoring_startet" | "kjoring_ferdig" | "kjoring_feilet";
      oppgaveId: string;
      navn: string;
      kjoringId: string;
      oktId?: string;
      melding?: string;
      status?: Kjoringsstatus;
      utlost?: Utlosning;
      /** Antall avslåtte handlinger (bare når det er noen). */
      avslatt?: number;
    }
  | { type: "kjoring_okt"; oppgaveId: string; kjoringId: string; oktId: string; navn: string }
  | { type: "planlagte_endret" }
  | { type: "koblinger_endret" };

export type NyOppgave = Omit<PlanlagtOppgave, "id" | "opprettet" | "endret" | "sistKjort" | "aktiv" | "kjorHvisGlemt" | "varsle"> &
  Partial<Pick<PlanlagtOppgave, "aktiv" | "kjorHvisGlemt" | "varsle">>;

/** Endring som PATCH godtar. `null` fjerner modellvalget (standardmodellen brukes), styrken (modellens standard) eller koblingslisten. */
export type Oppgaveendring = Partial<Omit<NyOppgave, "modellId" | "koblinger" | "styrke">> & { modellId?: string | null; koblinger?: string[] | null; styrke?: Styrke | null };

const enc = encodeURIComponent;

/** Vises når Leiv ikke svarer (stoppet, startet på nytt eller nettverket er borte). */
export const INGEN_KONTAKT = "Fikk ikke kontakt med Leiv. Sjekk at Leiv kjører.";

/**
 * fetch avviser med en TypeError («Failed to fetch», «Load failed» …) når serveren ikke svarer.
 * Gjør den om til en norsk melding. Feil fra serveren og avbrudd (AbortError) slipper gjennom som de er.
 */
function medKontakt<T>(p: Promise<T>): Promise<T> {
  return p.catch((e: unknown) => {
    throw e instanceof TypeError ? new Error(INGEN_KONTAKT) : e;
  });
}

async function postJson<T>(sti: string, kropp: unknown, signal?: AbortSignal): Promise<{ ok: boolean; status: number; data: T & { feil?: string } }> {
  const r = await medKontakt(
    kallApi(sti, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(kropp),
      signal,
    }),
  );
  const data = (await r.json().catch(() => ({}))) as T & { feil?: string };
  return { ok: r.ok, status: r.status, data };
}

export const planlagtApi = {
  liste: () => medKontakt(api.hent<{ oppgaver: OppgaveMedStatus[]; planlegger: Planleggerinfo }>("/planlagte")),
  hent: (id: string) => medKontakt(api.hent<OppgaveMedStatus>(`/planlagte/${enc(id)}`)),
  opprett: (data: NyOppgave) => medKontakt(api.send<OppgaveMedStatus>("/planlagte", data)),
  oppdater: (id: string, endring: Oppgaveendring) => medKontakt(api.send<OppgaveMedStatus>(`/planlagte/${enc(id)}`, endring, "PATCH")),
  slett: (id: string) => medKontakt(api.slett<{ ok: boolean }>(`/planlagte/${enc(id)}`)),
  kjor: (id: string) => medKontakt(api.send<{ kjoring: Kjoring }>(`/planlagte/${enc(id)}/kjor`)),
  kjoringer: (id: string, maks = 20) => medKontakt(api.hent<{ kjoringer: Kjoring[] }>(`/planlagte/${enc(id)}/kjoringer?maks=${maks}`)),
  avbryt: (kjoringId: string) => medKontakt(api.send<{ ok: boolean }>(`/kjoringer/${enc(kjoringId)}/avbryt`)),
  verktoy: () => medKontakt(api.hent<{ grupper: Verktoyvalg[] }>("/verktoy")),
  autostart: () => medKontakt(api.hent<Autostartstatus>("/autostart")),

  async forhandsvis(tidsplan: Tidsplan, antall = 3, signal?: AbortSignal): Promise<Forhandsvisning> {
    const r = await postJson<Forhandsvisning>("/tidsplan/forhandsvis", { tidsplan, antall }, signal);
    if (!r.ok) throw new Error(r.data.feil ?? `Feil ${r.status}`);
    return r.data;
  },

  /** Slår automatisk oppstart av eller på. Gir alltid den nye statusen når serveren sender den, også ved feil. */
  async settAutostart(pa: boolean): Promise<{ ok: boolean; melding: string; status?: Autostartstatus }> {
    const r = await postJson<{ ok?: boolean; melding?: string; status?: Autostartstatus }>("/autostart", { pa });
    const ok = r.ok && r.data.ok !== false;
    return { ok, melding: (ok ? r.data.melding : r.data.feil ?? r.data.melding) ?? (ok ? "" : `Feil ${r.status}`), status: r.data.status };
  },
};

/** Lytter på GET /api/hendelser (den felles forbindelsen, som kobler til igjen av seg selv). Gir en funksjon som slutter å lytte. */
export function lyttPaHendelser(ved: (h: Planleggerhendelse) => void): () => void {
  return lyttPaHendelsestrom((data) => {
    if (data && typeof (data as { type?: unknown }).type === "string") ved(data as Planleggerhendelse);
  });
}

/* ---------- Skjema for tidsplanen ---------- */

/** Alle feltene samtidig, så verdiene blir stående når brukeren bytter type. */
export interface Tidsplanskjema {
  type: Tidsplantype;
  /** ÅÅÅÅ-MM-DD (én gang). */
  dato: string;
  /** TT:MM (én gang, ukentlig og månedlig). */
  klokkeslett: string;
  dager: number[];
  dag: number;
  uttrykk: string;
  tidssone?: string;
}

const to = (n: number) => String(n).padStart(2, "0");

/** Deler av et tidspunkt i en tidssone. Ukjent tidssone gir nettleserens. */
function deler(d: Date, tidssone?: string) {
  const valg: Intl.DateTimeFormatOptions = { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-GB", { ...valg, timeZone: tidssone });
  } catch {
    f = new Intl.DateTimeFormat("en-GB", valg);
  }
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value])) as Record<string, string>;
  return { aar: Number(p.year), maned: Number(p.month), dag: Number(p.day), time: Number(p.hour) % 24, minutt: Number(p.minute) };
}

/** Datoen (ÅÅÅÅ-MM-DD) for et tidspunkt i tidssonen. */
export function datoI(d: Date, tidssone?: string): string {
  const l = deler(d, tidssone);
  return `${l.aar}-${to(l.maned)}-${to(l.dag)}`;
}

export function tomtTidsplanskjema(tidssone?: string): Tidsplanskjema {
  return {
    type: "ukentlig",
    dato: datoI(new Date(Date.now() + 86_400_000), tidssone),
    klokkeslett: "07:30",
    dager: [1, 2, 3, 4, 5],
    dag: 1,
    uttrykk: "",
  };
}

export function skjemaFraTidsplan(t: Tidsplan, tidssone?: string): Tidsplanskjema {
  const s: Tidsplanskjema = { ...tomtTidsplanskjema(tidssone), type: t.type, ...(t.tidssone ? { tidssone: t.tidssone } : {}) };
  switch (t.type) {
    case "en-gang": {
      const lokal = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/.exec(String(t.tidspunkt).trim());
      if (lokal) return { ...s, dato: lokal[1], klokkeslett: lokal[2] };
      const d = new Date(t.tidspunkt);
      if (Number.isNaN(d.getTime())) return s;
      const l = deler(d, t.tidssone || tidssone);
      return { ...s, dato: `${l.aar}-${to(l.maned)}-${to(l.dag)}`, klokkeslett: `${to(l.time)}:${to(l.minutt)}` };
    }
    case "ukentlig":
      return { ...s, klokkeslett: t.klokkeslett, dager: [...t.dager] };
    case "manedlig":
      return { ...s, klokkeslett: t.klokkeslett, dag: t.dag };
    case "cron":
      return { ...s, uttrykk: t.uttrykk };
  }
}

export function tidsplanFraSkjema(s: Tidsplanskjema): Tidsplan {
  const sone = s.tidssone ? { tidssone: s.tidssone } : {};
  switch (s.type) {
    case "en-gang":
      return { type: "en-gang", tidspunkt: `${s.dato}T${s.klokkeslett.slice(0, 5)}`, ...sone };
    case "ukentlig":
      return { type: "ukentlig", klokkeslett: s.klokkeslett.slice(0, 5), dager: [...new Set(s.dager)].sort((a, b) => a - b), ...sone };
    case "manedlig":
      return { type: "manedlig", dag: s.dag, klokkeslett: s.klokkeslett.slice(0, 5), ...sone };
    case "cron":
      return { type: "cron", uttrykk: s.uttrykk.trim().replace(/\s+/g, " "), ...sone };
  }
}

/** Cron-uttrykk for skjemaet (brukes som utgangspunkt når brukeren bytter til «Avansert»). */
export function cronFraSkjema(s: Tidsplanskjema): string {
  const [t, m] = s.klokkeslett.split(":").map((x) => Number(x));
  const tid = Number.isFinite(t) && Number.isFinite(m) ? `${m} ${t}` : "30 7";
  if (s.type === "manedlig") return `${tid} ${s.dag} * *`;
  const dager = [...new Set(s.dager)].sort((a, b) => a - b);
  if (!dager.length || dager.length === 7) return `${tid} * * *`;
  if (dager.join(",") === "1,2,3,4,5") return `${tid} * * 1-5`;
  return `${tid} * * ${dager.map((d) => (d === 7 ? 0 : d)).join(",")}`;
}

export const UKEDAGER: { nr: number; kort: string; navn: string }[] = [
  { nr: 1, kort: "Man", navn: "mandag" },
  { nr: 2, kort: "Tir", navn: "tirsdag" },
  { nr: 3, kort: "Ons", navn: "onsdag" },
  { nr: 4, kort: "Tor", navn: "torsdag" },
  { nr: 5, kort: "Fre", navn: "fredag" },
  { nr: 6, kort: "Lør", navn: "lørdag" },
  { nr: 7, kort: "Søn", navn: "søndag" },
];

/* ---------- Tekster ---------- */

const UKEDAG_JS = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

/** «i dag kl. 07.30», «i går kl. 18.00», «fredag 27. november kl. 07.30» eller «27. november 2025 kl. 07.30». */
export function formaterTidspunkt(iso: string, tidssone?: string, naa: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const l = deler(d, tidssone);
  const n = deler(naa, tidssone);
  const dagnr = (x: { aar: number; maned: number; dag: number }) => Math.round(Date.UTC(x.aar, x.maned - 1, x.dag) / 86_400_000);
  const klokke = `kl. ${to(l.time)}.${to(l.minutt)}`;
  const forskjell = dagnr(l) - dagnr(n);
  if (forskjell === 0) return `i dag ${klokke}`;
  if (forskjell === 1) return `i morgen ${klokke}`;
  if (forskjell === -1) return `i går ${klokke}`;
  const ukedag = UKEDAG_JS[new Date(Date.UTC(l.aar, l.maned - 1, l.dag)).getUTCDay()];
  return l.aar === n.aar ? `${ukedag} ${l.dag}. ${MANEDER[l.maned - 1]} ${klokke}` : `${l.dag}. ${MANEDER[l.maned - 1]} ${l.aar} ${klokke}`;
}

/** «45 s», «3 min», «1 t 5 min». */
export function varighet(start: string, slutt?: string, naa: number = Date.now()): string {
  const ms = (slutt ? Date.parse(slutt) : naa) - Date.parse(start);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const t = Math.floor(min / 60);
  return min % 60 ? `${t} t ${min % 60} min` : `${t} t`;
}

export type Statusklasse = "ok" | "feil" | "kjorer" | "noytral";

export function kjoringsstatus(k: Pick<Kjoring, "status" | "venter">): { tekst: string; klasse: Statusklasse } {
  switch (k.status) {
    case "kjorer":
      return k.venter ? { tekst: "Venter i kø", klasse: "kjorer" } : { tekst: "Kjører …", klasse: "kjorer" };
    case "ferdig":
      return { tekst: "Fullført", klasse: "ok" };
    case "feil":
      return { tekst: "Feilet", klasse: "feil" };
    case "avbrutt":
      return { tekst: "Avbrutt", klasse: "noytral" };
    case "hoppet-over":
      return { tekst: "Hoppet over", klasse: "noytral" };
  }
}

/** «1 handling avslått» / «2 handlinger avslått», eller "" når ingen ble avslått. */
export function avslattTekst(avslatt?: readonly string[]): string {
  const n = avslatt?.length ?? 0;
  return n ? `${n} ${n === 1 ? "handling" : "handlinger"} avslått` : "";
}

/** Detaljene til verktøytipset: hva oppgaven ikke fikk gjøre. */
export function avslattTittel(avslatt?: readonly string[]): string {
  return avslatt?.length ? `Oppgaven har ikke tillatelse til dette:\n${avslatt.map((a) => `• ${a}`).join("\n")}` : "";
}

export const UTLOSNING: Record<Utlosning, string> = {
  plan: "Etter tidsplanen",
  manuelt: "Manuelt",
  etterkjoring: "Etter oppstart",
};

/* ---------- Tillatelser ---------- */

/** Speiler `vurderPlanlagtInnebygd` og `vurderGodkjenning` i src/koblinger/index.ts. */
export const TILLATELSER: { id: Tillatelser; tittel: string; tekst: string }[] = [
  { id: "les", tittel: "Bare lese og lage utkast", tekst: "Leser filer, e-post og kalender. Svaret blir et utkast i samtalen." },
  {
    id: "skriv",
    tittel: "Lage og endre filer i arbeidsmappen",
    tekst: "Kan også lage e-postutkast. Kjører ingen kommandoer.",
  },
  {
    id: "full",
    tittel: "Full tilgang",
    tekst: "Kan kjøre kommandoer i arbeidsmappen og gjøre endringer i tilkoblede tjenester. Velg en egen mappe for oppgaven.",
  },
];

/**
 * Bryteren under Tilgang: uten den kan en planlagt oppgave bare lese og åpne godkjente
 * nettsteder. Klikk, utfylling og innsending krever at du slår den på for oppgaven, og bare med «Lage og endre filer» eller
 * «Full tilgang». Speiler `vurderGodkjenning` i src/koblinger/index.ts.
 */
export const NETTLESERHANDLINGER = {
  etikett: "Klikke og fylle ut på nettsider",
  pa: "Kan klikke, fylle ut og sende inn skjemaer på nettsteder du har godkjent, uten at noen følger med.",
  av: "Av: Oppgaven kan bare lese og åpne nettsteder du har godkjent.",
} as const;

/** Om bryteren for nettleserhandlinger vises: tillatelsen er ikke «les», og oppgaven har en nettleser slått på. */
export function visNettleserhandlinger(tillatelser: Tillatelser, harNettleser: boolean): boolean {
  return tillatelser !== "les" && harNettleser;
}

/** Tillatelsen som merkes «Anbefalt» i en ny oppgave: det eksemplet trenger, ellers den tryggeste. Vises ikke ved redigering. */
export function anbefaltTillatelse(mal?: Pick<Mal, "tillatelser">): Tillatelser {
  return mal?.tillatelser ?? "les";
}

/** En verktøygruppe som tillatelsen styrer. Bryteren vises da låst i denne stillingen. */
export interface Sperre {
  pa: boolean;
  grunn: string;
}

/**
 * «Endre filer» og «Kjøre kommandoer» følger tillatelsen: Serveren avslår dem uansett bryter når tillatelsen ikke gir lov
 * (`vurderPlanlagtInnebygd`).
 */
export function sperreFor(gruppeId: string, tillatelser: Tillatelser): Sperre | null {
  if (gruppeId === "filer-skriv" && tillatelser === "les") return { pa: false, grunn: "Krever «Lage og endre filer» eller «Full tilgang»." };
  if (gruppeId !== "kommandoer") return null;
  return tillatelser === "full" ? null : { pa: false, grunn: "Krever «Full tilgang»." };
}

/* ---------- Koblinger oppdraget trenger ---------- */

export type Koblingsbehov = "e-post" | "kalender";

type Koblingsgruppe = Pick<Verktoyvalg, "navn" | "beskrivelse" | "dynamisk" | "type">;

/** Hva oppdraget ser ut til å trenge av koblinger, ut fra ordene i det. */
export function koblingsbehov(oppdrag: string): Koblingsbehov[] {
  const behov: Koblingsbehov[] = [];
  if (/\be-?post|\binnboks|\bgmail\b|\boutlook\b/i.test(oppdrag)) behov.push("e-post");
  if (/kalender/i.test(oppdrag)) behov.push("kalender");
  return behov;
}

function dekker(g: Koblingsgruppe, behov: Koblingsbehov): boolean {
  if (!g.dynamisk) return false;
  const tekst = `${g.navn} ${g.beskrivelse}`;
  if (behov === "e-post") return g.type === "epost" || (g.type === "mcp" && /e-?post|gmail|outlook/i.test(tekst));
  return g.type === "kalender" || (g.type === "mcp" && /kalender/i.test(tekst));
}

/** Koblinger oppdraget nevner, men som ikke finnes (blant de aktive koblingene i `grupper`). */
export function manglendeKoblinger(oppdrag: string, grupper: Koblingsgruppe[]): Koblingsbehov[] {
  return koblingsbehov(oppdrag).filter((b) => !grupper.some((g) => dekker(g, b)));
}

/** Én linje til skjemaet, eller "" når ingenting mangler. */
export function koblingsvarsel(mangler: Koblingsbehov[]): string {
  if (mangler.length > 1) return "Oppdraget nevner e-post og kalender, men ingen av dem er koblet til.";
  if (mangler[0] === "e-post") return "Oppdraget nevner e-post, men ingen e-post er koblet til.";
  if (mangler[0] === "kalender") return "Oppdraget nevner kalender, men ingen kalender er koblet til.";
  return "";
}

/* ---------- Skjemaet og utkastet ---------- */

/** Feltene i redigeringsskjemaet. */
export interface Oppgaveskjema {
  navn: string;
  oppdrag: string;
  tid: Tidsplanskjema;
  modellId: string;
  /** Styrken for oppgaven. "" er modellens standard. */
  styrke: Styrke | "";
  arbeidsmappe: string;
  tillatelser: Tillatelser;
  /** Klikke og fylle ut på nettsider (se `NETTLESERHANDLINGER`). Mangler i eldre utkast: av. */
  nettleserhandlinger?: boolean;
  kjorHvisGlemt: boolean;
  varsle: boolean;
}

/**
 * Et ulagret skjema, tatt vare på i sessionStorage så det står urørt når brukeren kommer tilbake
 * (for eksempel etter å ha lagt til en kobling). `grunnlag` er `endret` på oppgaven utkastet bygger på.
 */
export interface Utkast {
  skjema: Oppgaveskjema;
  pa: Record<string, boolean>;
  mal?: string;
  grunnlag?: string;
}

/** Nye oppgaver deler én nøkkel. Malen ligger i utkastet. */
export const utkastnokkel = (id: string) => `leiv.planlagt.utkast.${id === "ny" ? "ny" : `oppgave.${id}`}`;

function lager(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

const erTekst = (x: unknown): x is string => typeof x === "string";
const erBoolsk = (x: unknown): x is boolean => typeof x === "boolean";
const erObjekt = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const TIDSPLANTYPER: readonly Tidsplantype[] = ["en-gang", "ukentlig", "manedlig", "cron"];
const TILLATELSESNAVN: readonly Tillatelser[] = ["les", "skriv", "full"];

/** Leser utkastet. Felt som mangler eller ser feil ut, hentes fra `standard`. */
export function lesUtkast(nokkel: string, standard: Oppgaveskjema): Utkast | null {
  let r: unknown;
  try {
    const tekst = lager()?.getItem(nokkel);
    if (!tekst) return null;
    r = JSON.parse(tekst);
  } catch {
    return null;
  }
  if (!erObjekt(r) || !erObjekt(r.skjema)) return null;
  const s = r.skjema;
  const t = erObjekt(s.tid) ? s.tid : {};
  const tid: Tidsplanskjema = {
    type: TIDSPLANTYPER.includes(t.type as Tidsplantype) ? (t.type as Tidsplantype) : standard.tid.type,
    dato: erTekst(t.dato) ? t.dato : standard.tid.dato,
    klokkeslett: erTekst(t.klokkeslett) ? t.klokkeslett : standard.tid.klokkeslett,
    dager: Array.isArray(t.dager) ? t.dager.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7) : standard.tid.dager,
    dag: Number.isInteger(t.dag) && (t.dag as number) >= 1 && (t.dag as number) <= 31 ? (t.dag as number) : standard.tid.dag,
    uttrykk: erTekst(t.uttrykk) ? t.uttrykk : standard.tid.uttrykk,
    ...(erTekst(t.tidssone) && t.tidssone ? { tidssone: t.tidssone } : standard.tid.tidssone ? { tidssone: standard.tid.tidssone } : {}),
  };
  const skjema: Oppgaveskjema = {
    navn: erTekst(s.navn) ? s.navn : standard.navn,
    oppdrag: erTekst(s.oppdrag) ? s.oppdrag : standard.oppdrag,
    tid,
    modellId: erTekst(s.modellId) ? s.modellId : standard.modellId,
    styrke: erStyrke(s.styrke) || s.styrke === "" ? s.styrke : standard.styrke,
    arbeidsmappe: erTekst(s.arbeidsmappe) && s.arbeidsmappe ? s.arbeidsmappe : standard.arbeidsmappe,
    tillatelser: TILLATELSESNAVN.includes(s.tillatelser as Tillatelser) ? (s.tillatelser as Tillatelser) : standard.tillatelser,
    ...(s.nettleserhandlinger === true ? { nettleserhandlinger: true } : {}),
    kjorHvisGlemt: erBoolsk(s.kjorHvisGlemt) ? s.kjorHvisGlemt : standard.kjorHvisGlemt,
    varsle: erBoolsk(s.varsle) ? s.varsle : standard.varsle,
  };
  const pa = erObjekt(r.pa) ? Object.fromEntries(Object.entries(r.pa).filter((x): x is [string, boolean] => erBoolsk(x[1]))) : {};
  return { skjema, pa, ...(erTekst(r.mal) ? { mal: r.mal } : {}), ...(erTekst(r.grunnlag) ? { grunnlag: r.grunnlag } : {}) };
}

export function lagreUtkast(nokkel: string, utkast: Utkast): void {
  try {
    lager()?.setItem(nokkel, JSON.stringify(utkast));
  } catch {}
}

export function fjernUtkast(nokkel: string): void {
  try {
    lager()?.removeItem(nokkel);
  } catch {}
}

/* ---------- Ferdige eksempler ---------- */

export interface Mal {
  id: string;
  navn: string;
  oppdrag: string;
  tidsplan: Tidsplan;
  beskrivelse: string;
  tillatelser: Tillatelser;
  ikon: "epost" | "mappe" | "liste";
}

export const MALER: Mal[] = [
  {
    // Id-en står i adressen (#/planlagt/ny?mal=morgenbrief) og i lagrede utkast, så den beholdes.
    id: "morgenbrief",
    navn: "Morgenoversikt",
    oppdrag: "Les e-posten og kalenderen min for i dag og lag en kort oversikt over møter, frister og det som haster. Lagre den som dagsoversikt.md.",
    tidsplan: { type: "ukentlig", klokkeslett: "07:30", dager: [1, 2, 3, 4, 5] },
    beskrivelse: "Hverdager kl. 07.30",
    tillatelser: "skriv",
    ikon: "epost",
  },
  {
    id: "innsyn",
    navn: "Nye innsynskrav",
    oppdrag: "Sjekk mappen Innsyn for nye innsynskrav og lag svarutkast.",
    tidsplan: { type: "ukentlig", klokkeslett: "08:00", dager: [1] },
    beskrivelse: "Hver mandag kl. 08.00",
    tillatelser: "skriv",
    ikon: "mappe",
  },
  {
    id: "manedsrapport",
    navn: "Månedsrapport",
    oppdrag: "Lag månedsrapport om saksbehandlingstid fra regnearket.",
    tidsplan: { type: "manedlig", dag: 1, klokkeslett: "09:00" },
    beskrivelse: "Den 1. hver måned kl. 09.00",
    tillatelser: "skriv",
    ikon: "liste",
  },
];

/* ---------- Modeller ---------- */

/**
 * «lokal»: denne maskinen. «nett»: en privat adresse i ditt eget nettverk. «sky»: alt annet. «ukjent»: et eget endepunkt
 * på maskinen som ikke er bekreftet som lokalt (se `erUkjentEndepunkt` i src/modelladresse.ts). Det får samme regler som sky.
 */
export type Sted = "lokal" | "nett" | "sky" | "ukjent";

/** «Lokal» har samme grense som samtalen og minnet. */
export function adressested(url: string): { sted: Exclude<Sted, "ukjent">; vert: string } {
  let vert: string;
  try {
    vert = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return { sted: "sky", vert: "" };
  }
  if (!vert) return { sted: "sky", vert };
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(vert)?.slice(1).map(Number);
  if (erLokalAdresse(url)) return { sted: "lokal", vert };
  if (ipv4) {
    const [a, b] = ipv4;
    const privat = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
    return { sted: privat ? "nett" : "sky", vert };
  }
  if (vert.includes(":")) return { sted: /^(f[cd]|fe[89ab])/.test(vert) ? "nett" : "sky", vert };
  // Navn uten punktum (http://gpu-boks) og interne toppdomener finnes bare i lokale nett.
  if (!vert.includes(".") || /\.(local|lan|internal|intranet|home\.arpa)$/.test(vert)) return { sted: "nett", vert };
  return { sted: "sky", vert };
}

/** Hvor modellen kjører, og hvem innholdet sendes til. `lokal` er true bare når data ikke forlater maskinen. */
export function modellsted(m?: Modelloppsett): { sted: Sted; lokal: boolean; leverandor: string } {
  const svar = (sted: Sted, leverandor: string) => ({ sted, lokal: sted === "lokal", leverandor });
  if (!m) return svar("sky", "leverandøren");
  switch (m.type) {
    case "ollama":
    case "openai-kompatibel": {
      // Ollama uten egen adresse kjører på maskinen. En OpenAI-kompatibel modell uten adresse vet vi ikke hvor er.
      if (!m.baseUrl) return m.type === "ollama" ? svar("lokal", "maskinen din") : svar("sky", "leverandøren");
      const a = adressested(m.baseUrl);
      if (a.sted === "lokal" && erLokalModell(m)) return svar("lokal", "maskinen din");
      // Et eget endepunkt på maskinen som ikke er bekreftet som lokalt, kan sende videre. Det vises som ukjent, som i
      // modellvelgeren og Innstillinger, og får samme regler som sky.
      const leverandor = m.mottaker ?? mottakerForModell(m) ?? a.vert;
      if (erUkjentEndepunkt(m)) return svar("ukjent", leverandor);
      return svar(a.sted === "lokal" ? "sky" : a.sted, leverandor);
    }
    case "claude-code":
    case "anthropic":
    case "codex":
    case "openai":
      return svar("sky", m.mottaker ?? mottakerForModell(m) ?? "leverandøren");
  }
}

/**
 * Om modellen kan brukes nå (Claude Code og Codex krever at agenten er installert, og at utgaven har `abonnement`
 * på).
 */
export function modellTilgjengelig(m: Modelloppsett, status: Status): boolean {
  if ((m.type === "claude-code" || m.type === "codex") && status.abonnement !== true) return false;
  if (m.type === "claude-code") return status.clier.claude.finnes;
  if (m.type === "codex") return status.clier.codex.finnes;
  if (m.type === "ollama") return status.ollama.tilgjengelig;
  return true;
}
