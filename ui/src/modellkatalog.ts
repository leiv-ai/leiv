/* Klient for modellkatalogen. Typene er kopiert for hånd fra src/modellkatalog.ts
   og må holdes like. Filen har også de rene hjelperne bak modellvelgeren (søk, «Ny», rekkefølge og gruppering), så de
   kan testes uten nettleser, og kroken `useModellkatalog` som deler én henting mellom alle som viser katalogen. */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api, Apifeil, type Konfig, type Modelloppsett } from "./api";
import { beholdModellvalg } from "../../src/modelladresse";
import { lyttPaHendelsestrom } from "./hendelsestrom";
import type { Styrkeinfo } from "./styrke";

export type TilbyderId =
  | "claude-abonnement"
  | "chatgpt-abonnement"
  | "anthropic"
  | "openai"
  | "gemini"
  | "mistral"
  | "openrouter"
  | "ollama"
  | "lmstudio"
  | "borealis"
  | "egendefinert";

export type Tilbydertype = "abonnement" | "api" | "lokal";

export type LabId =
  | "anthropic"
  | "openai"
  | "google"
  | "mistral"
  | "meta"
  | "qwen"
  | "deepseek"
  | "xai"
  | "moonshot"
  | "zhipu"
  | "microsoft"
  | "nvidia"
  | "cohere"
  | "amazon"
  | "minimax"
  | "ibm"
  | "nb"
  | "annen";

export type Ikonnavn = LabId | "openrouter" | "ollama" | "lmstudio";

export type Tilbyderhandling = "installer" | "logg-inn" | "legg-til-nokkel" | "start" | "last-ned" | "sjekk-igjen";

export interface Tilbydernokkel {
  kilde: "lagret" | "miljo";
  miljovariabel?: string;
  testet?: string;
  godtatt?: boolean;
  /** Lagret i Leiv, og miljøvariabelen er også satt: den brukes igjen når den lagrede nøkkelen fjernes. */
  ogsaIMiljo?: boolean;
}

export interface Tilbyder {
  id: TilbyderId;
  navn: string;
  under: string;
  type: Tilbydertype;
  ikon: Ikonnavn;
  lokal: boolean;
  mottaker: string;
  tilgjengelig: boolean;
  handling: Tilbyderhandling | null;
  merknad?: string;
  agent?: "claude-code" | "codex";
  nokkel?: Tilbydernokkel;
  miljovariabel?: string;
  nokkelside?: string;
  kilde: "fast" | "nett" | "lokal";
  hentet?: string;
  antall: number;
  feil?: string;
}

export interface Katalogmodell {
  nokkel: string;
  tilbyder: TilbyderId;
  modell: string;
  navn: string;
  lab: LabId;
  utgitt?: string;
  kontekst?: number;
  verktoy: boolean;
  gratis?: boolean;
  anbefalt?: boolean;
  eldre?: boolean;
  modellId?: string;
  standard?: boolean;
  /** Styrken modellen har (src/styrke.ts). Mangler: ingen styrke å velge (NB Borealis, LM Studio, ukjente modeller). */
  styrke?: Styrkeinfo;
  /** Lagt til med egen nøkkel (eldre oppsett), så modellen virker selv om tilbyderen mangler nøkkel. */
  egenNokkel?: boolean;
  /** Egne endepunkter: om akkurat dette endepunktet er lokalt. Går foran `Tilbyder.lokal` (se `erLokalRad`). */
  lokal?: boolean;
  /** Egne endepunkter: på maskinen, men ikke bekreftet som lokalt. Får samme regler som en skytjeneste. */
  ukjent?: boolean;
  /** Egne endepunkter: hvem innholdet sendes til, eller «maskinen din». */
  mottaker?: string;
}

export interface Modellkatalog {
  tilbydere: Tilbyder[];
  modeller: Katalogmodell[];
  favoritter: string[];
  offentligeOppslag: boolean;
  nyIDager: number;
  hentet: string;
  /** Om utgaven har Claude Code og Codex (`abonnement`). Mangler fra eldre servere: av. */
  abonnement?: boolean;
}

export interface Modellvalg {
  tilbyder: TilbyderId;
  modell?: string;
  standard?: boolean;
}

/**
 * Styrken til en modell i oppsettet, fra katalogen: raden med samme `modellId`, ellers samme
 * tilbyder og modellnavn. Undefined: modellen har ingen styrke, eller katalogen er ikke hentet ennå.
 */
export function styrkeFor(katalog: Modellkatalog | null | undefined, m: Pick<Konfig["modeller"][number], "id" | "modell" | "tilbyder"> | undefined): Styrkeinfo | undefined {
  if (!katalog || !m) return undefined;
  const rad = katalog.modeller.find((x) => x.modellId === m.id) ?? (m.tilbyder && m.modell ? katalog.modeller.find((x) => x.tilbyder === m.tilbyder && x.modell === m.modell) : undefined);
  return rad?.styrke?.nivaer.length ? rad.styrke : undefined;
}

/* ---------- Klientfunksjoner ---------- */

/** GET /api/modellkatalog. `frisk` henter listene fra tilbyderne på nytt (ellers brukes bufferen). */
export function hentModellkatalog(valg: { frisk?: boolean } = {}): Promise<Modellkatalog> {
  return api.hent<Modellkatalog>(`/modellkatalog${valg.frisk ? "?frisk=1" : ""}`);
}

/**
 * POST /api/modellkatalog/velg: sørger for at modellen finnes i konfig.modeller og gir id-en til økten. Med
 * `standard: true` svarer serveren 409 (`kode: "utilgjengelig"`) når modellen ikke virker ennå. Modellen er da lagt til,
 * men ble ikke standard: det er ingen feil, og grunnen står i `ikkeStandard`.
 */
export function velgKatalogmodell(valg: Modellvalg): Promise<{ modellId: string; konfig: Konfig; ikkeStandard?: string }> {
  return api
    .send<{ modellId: string; konfig: Konfig; ikkeStandard?: string }>("/modellkatalog/velg", valg)
    .catch((e: unknown) => {
      const lagtTil = ikkeStandardSvar(e);
      if (lagtTil) return lagtTil;
      throw e;
    })
    .then((svar) => {
      meldKonfigEndret(svar.konfig);
      return svar;
    });
}

/** 409 «utilgjengelig» fra /modellkatalog/velg: modellen ble lagt til, men ikke standard. Ellers undefined. */
export function ikkeStandardSvar(e: unknown): { modellId: string; konfig: Konfig; ikkeStandard: string } | undefined {
  if (!(e instanceof Apifeil) || e.status !== 409 || e.data.kode !== "utilgjengelig") return undefined;
  const { modellId, konfig } = e.data;
  if (typeof modellId !== "string" || !konfig || typeof konfig !== "object") return undefined;
  return { modellId, konfig: konfig as Konfig, ikkeStandard: e.message };
}

/** POST /api/modellkatalog/favoritt. */
export function settFavoritt(nokkel: string, favoritt: boolean): Promise<{ favoritter: string[] }> {
  return api.send<{ favoritter: string[] }>("/modellkatalog/favoritt", { nokkel, favoritt });
}

/** PUT /api/modellkatalog/nokler/:tilbyder: tester og lagrer nøkkelen. Avvist nøkkel gir en feil med norsk melding. */
export function lagreTilbydernokkel(tilbyder: TilbyderId, nokkel: string): Promise<{ tilbyder: Tilbyder }> {
  return api.send<{ tilbyder: Tilbyder }>(`/modellkatalog/nokler/${encodeURIComponent(tilbyder)}`, { nokkel }, "PUT");
}

/** DELETE /api/modellkatalog/nokler/:tilbyder. */
export function slettTilbydernokkel(tilbyder: TilbyderId): Promise<{ tilbyder: Tilbyder }> {
  return api.slett<{ tilbyder: Tilbyder }>(`/modellkatalog/nokler/${encodeURIComponent(tilbyder)}`);
}

/** POST /api/modellkatalog/nokler/:tilbyder/test: tester den lagrede nøkkelen på nytt. */
export function testTilbydernokkel(tilbyder: TilbyderId): Promise<{ tilbyder: Tilbyder }> {
  return api.send<{ tilbyder: Tilbyder }>(`/modellkatalog/nokler/${encodeURIComponent(tilbyder)}/test`);
}

/** PUT /api/modellkatalog/innstillinger. */
export function lagreKataloginnstillinger(endring: { offentligeOppslag?: boolean }): Promise<Modellkatalog> {
  return api.send<Modellkatalog>("/modellkatalog/innstillinger", endring, "PUT");
}

/** POST /api/modellkatalog/ollama/start: starter Ollama (svarer etter cirka 2,5 s). */
export function startOllama(): Promise<{ tilbyder: Tilbyder }> {
  return api.send<{ tilbyder: Tilbyder }>("/modellkatalog/ollama/start");
}

/**
 * Sendes på `window` når en modell er lagt til i konfig fra katalogen (detail: den nye konfigen), slik at den som eier
 * statusen (App.tsx) kan hente den på nytt. Uten det kjenner ikke samtalen igjen modellen før neste oppdatering.
 */
export const KONFIG_ENDRET_HENDELSE = "leiv:konfig-endret";

export function meldKonfigEndret(konfig: Konfig): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(KONFIG_ENDRET_HENDELSE, { detail: konfig }));
}

/* ---------- Faste tekster ---------- */

export const LABNAVN: Record<LabId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  mistral: "Mistral AI",
  meta: "Meta",
  qwen: "Qwen",
  deepseek: "DeepSeek",
  xai: "xAI",
  moonshot: "Moonshot AI",
  zhipu: "Z.ai",
  microsoft: "Microsoft",
  nvidia: "NVIDIA",
  cohere: "Cohere",
  amazon: "Amazon",
  minimax: "MiniMax",
  ibm: "IBM",
  nb: "Nasjonalbiblioteket",
  annen: "Annen lab",
};

/** Knappen for tilbyderens handling. «Installer og koble til»: installasjonen fortsetter rett til innloggingen. */
export const HANDLINGSKNAPP: Record<Tilbyderhandling, string> = {
  installer: "Installer og koble til",
  "logg-inn": "Logg inn",
  "legg-til-nokkel": "Legg til nøkkel",
  start: "Start",
  "last-ned": "Last ned",
  "sjekk-igjen": "Sjekk igjen",
};

export const OVERSKRIFTER: { id: Tilbydertype; tittel: string }[] = [
  { id: "abonnement", tittel: "Abonnement" },
  { id: "api", tittel: "API" },
  { id: "lokal", tittel: "Lokalt" },
];

/** Rekkefølgen i velgeren. Lokalt står sist, med NB Borealis først. */
const REKKEFOLGE: TilbyderId[] = ["claude-abonnement", "chatgpt-abonnement", "anthropic", "openai", "gemini", "mistral", "openrouter", "borealis", "ollama", "lmstudio", "egendefinert"];

/** Høyst så mange rader per gruppe uten søk, og høyst så mange treff i et søk. */
export const MAKS_RADER = 8;
export const MAKS_DEMPET = 3;
export const MAKS_TREFF = 50;
export const MAKS_TREFF_PER_GRUPPE = 25;

/* ---------- Rene hjelpere (testes i test/modellkatalog.test.ts) ---------- */

/** Små bokstaver uten aksenter. æ, ø og å beholdes som bokstaver, så «bokmål» finner «Bokmål». */
export function normaliser(tekst: string): string {
  return tekst.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("nb-NO");
}

export function sokeord(sok: string): string[] {
  return normaliser(sok).split(/\s+/).filter(Boolean);
}

/** Alle ordene må finnes i navnet, modell-id-en, labens navn eller tilbyderens navn. */
export function passer(m: Katalogmodell, tilbyder: Pick<Tilbyder, "navn"> | undefined, ord: string[]): boolean {
  if (!ord.length) return true;
  const tekst = normaliser([m.navn, m.modell, LABNAVN[m.lab] ?? "", tilbyder?.navn ?? ""].join(" "));
  return ord.every((o) => tekst.includes(o));
}

function lokalDato(utgitt: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(utgitt);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** «Ny»: utgitt innenfor `dager` dager før i dag (og ikke i fremtiden). */
export function erNy(utgitt: string | undefined, naa: Date, dager: number): boolean {
  if (!utgitt) return false;
  const d = lokalDato(utgitt);
  if (!d) return false;
  const idag = new Date(naa.getFullYear(), naa.getMonth(), naa.getDate());
  const diff = Math.round((idag.getTime() - d.getTime()) / 86_400_000);
  return diff >= 0 && diff <= dager;
}

const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

/** «2026-11-09» → «9. november 2026». */
export function formaterUtgitt(utgitt: string): string {
  const d = lokalDato(utgitt);
  return d ? `${d.getDate()}. ${MANEDER[d.getMonth()]} ${d.getFullYear()}` : utgitt;
}

/** «200 000 tokens». */
export function formaterKontekst(tokens: number): string {
  return `${tokens.toLocaleString("nb-NO").replace(/ |\s/g, " ")} tokens`;
}

/** Lagt til først, så tilbyderens standardmodell, så anbefalte, så nyeste, så navn. */
export function sammenlignModeller(a: Katalogmodell, b: Katalogmodell): number {
  return (
    Number(Boolean(b.modellId)) - Number(Boolean(a.modellId)) ||
    Number(Boolean(b.standard)) - Number(Boolean(a.standard)) ||
    Number(Boolean(b.anbefalt)) - Number(Boolean(a.anbefalt)) ||
    (b.utgitt ?? "").localeCompare(a.utgitt ?? "") ||
    a.navn.localeCompare(b.navn, "nb")
  );
}

/** Hvor tilbyderen står i velgeren: «Abonnement», «API» eller «Lokalt». Egne endepunkter på maskinen står under Lokalt. */
export function overskriftFor(t: Pick<Tilbyder, "type" | "lokal">): Tilbydertype {
  return t.lokal ? "lokal" : t.type;
}

/** Om raden er lokal: modellens eget svar for egne endepunkter, ellers tilbyderens. */
export function erLokalRad(m: Pick<Katalogmodell, "lokal">, t: Pick<Tilbyder, "lokal"> | undefined): boolean {
  return m.lokal ?? t?.lokal ?? false;
}

/** Om modellen kan brukes nå: tilbyderen er klar, eller modellen har sin egen nøkkel. */
export function kanBrukes(m: Katalogmodell, t: Pick<Tilbyder, "tilgjengelig"> | undefined): boolean {
  return Boolean(t?.tilgjengelig || (m.egenNokkel && m.modellId));
}

/** Tilbyderne velgeren viser: LM Studio og egne endepunkter bare når de har noe å vise. */
export function synligeTilbydere(k: Modellkatalog): Tilbyder[] {
  const harModell = (id: TilbyderId) => k.modeller.some((m) => m.tilbyder === id && m.modellId);
  return REKKEFOLGE.map((id) => k.tilbydere.find((t) => t.id === id))
    .filter((t): t is Tilbyder => Boolean(t))
    .filter((t) => (t.id === "lmstudio" ? t.tilgjengelig || harModell(t.id) : t.id === "egendefinert" ? k.modeller.some((m) => m.tilbyder === "egendefinert") : true));
}

/** Om modellen med denne id-en i konfig kan brukes nå, ut fra katalogen. `undefined` når katalogen ikke kjenner den. */
export function modellstatus(k: Modellkatalog | null | undefined, modellId: string): { virker: boolean; merknad?: string; tilbyder?: Tilbyder } | undefined {
  const m = k?.modeller.find((x) => x.modellId === modellId);
  if (!k || !m) return undefined;
  const t = k.tilbydere.find((x) => x.id === m.tilbyder);
  return { virker: kanBrukes(m, t), merknad: t?.merknad, tilbyder: t };
}

/**
 * En modell i konfig som virker nå: standardmodellen hvis den virker, ellers NB Borealis, så andre lokale modeller, så
 * resten. Brukes der et skjema ikke skal foreslå en modell som ikke virker (Planlagt).
 */
export function modellSomVirker<M extends { id: string }>(k: Modellkatalog, modeller: M[], standardId?: string): M | undefined {
  const virker = (m: M) => modellstatus(k, m.id)?.virker === true;
  const standard = modeller.find((m) => m.id === standardId);
  if (standard && virker(standard)) return standard;
  const rang = (m: M) => {
    const km = k.modeller.find((x) => x.modellId === m.id);
    return km?.tilbyder === "borealis" ? 0 : km && erLokalRad(km, k.tilbydere.find((t) => t.id === km.tilbyder)) ? 1 : 2;
  };
  return modeller.filter(virker).sort((a, b) => rang(a) - rang(b))[0];
}

/**
 * Modellen et nytt skjema (Planlagt) skal foreslå i stedet for standardmodellen, eller undefined når standarden skal stå.
 * Standarden står når den virker eller er fjernet. Den står også når den er lokal eller et eget endepunkt på maskinen
 * som ikke svarer (`beholdModellvalg`), som i modellvelgeren og på serveren: da velger brukeren selv en annen modell,
 * og Leiv foreslår ikke en skymodell i stedet.
 */
export function reservemodell<M extends Pick<Modelloppsett, "id" | "type" | "baseUrl" | "tilbyder" | "bekreftetLokal">>(
  k: Modellkatalog,
  modeller: M[],
  standardId?: string,
): M | undefined {
  const standard = standardId ? modeller.find((m) => m.id === standardId) : modeller[0];
  if ((standardId && !standard) || beholdModellvalg(standard)) return undefined;
  if (standard && modellstatus(k, standard.id)?.virker !== false) return undefined;
  return modellSomVirker(k, modeller, standardId);
}

export interface Visningsgruppe {
  /** Mangler for favorittene, som kan komme fra flere tilbydere. */
  tilbyder?: Tilbyder;
  rader: Katalogmodell[];
  /** Rader som ikke vises (bak «Vis alle (n)»). */
  skjulte: number;
  /** OpenRouter: «<n> til – søk for å finne» i stedet for «Vis alle». */
  sokForMer: boolean;
  /** Eldre versjoner som ikke vises (bak «Eldre versjoner»). */
  eldre: number;
}

export interface Visningsdel {
  id: "favoritter" | Tilbydertype | "treff";
  tittel: string;
  grupper: Visningsgruppe[];
}

export interface Visningsvalg {
  sok?: string;
  /** Modellen økten bruker nå (id i konfig). Vises alltid. */
  valgtModellId?: string;
  /** Grupper der «Vis alle» er trykket. */
  utvidet?: ReadonlySet<TilbyderId>;
  /** Grupper der «Eldre versjoner» er trykket. */
  visEldre?: ReadonlySet<TilbyderId>;
}

/**
 * Det velgeren viser: Favoritter, så Abonnement, API og Lokalt med én gruppe per tilbyder. Med søk: treffene (høyst 50)
 * under tilbyderens overskrift. `flat` er radene i samme rekkefølge som visningen, for piltastene.
 */
export function lagVisning(k: Modellkatalog, valg: Visningsvalg = {}): { deler: Visningsdel[]; flat: Katalogmodell[]; treff: number } {
  const tilbydere = synligeTilbydere(k);
  const ord = sokeord(valg.sok ?? "");
  const deler: Visningsdel[] = [];

  if (ord.length) {
    const grupper: Visningsgruppe[] = [];
    let igjen = MAKS_TREFF;
    let treff = 0;
    // Tilbydere som virker nå, først (en lokal Qwen før hundre Qwen-er hos OpenRouter). Høyst 25 treff per gruppe.
    const klare = [...tilbydere].sort((a, b) => Number(b.tilgjengelig) - Number(a.tilgjengelig));
    for (const t of klare) {
      const funnet = k.modeller.filter((m) => m.tilbyder === t.id && passer(m, t, ord)).sort((a, b) => Number(Boolean(a.eldre)) - Number(Boolean(b.eldre)) || sammenlignModeller(a, b));
      treff += funnet.length;
      if (!funnet.length || igjen <= 0) continue;
      const vis = Math.min(igjen, MAKS_TREFF_PER_GRUPPE);
      grupper.push({ tilbyder: t, rader: funnet.slice(0, vis), skjulte: Math.max(0, funnet.length - vis), sokForMer: true, eldre: 0 });
      igjen -= Math.min(vis, funnet.length);
    }
    if (grupper.length) deler.push({ id: "treff", tittel: "Treff", grupper });
    return { deler, flat: grupper.flatMap((g) => g.rader), treff };
  }

  const favoritter = k.favoritter.map((n) => k.modeller.find((m) => m.nokkel === n)).filter((m): m is Katalogmodell => Boolean(m) && tilbydere.some((t) => t.id === m!.tilbyder));
  if (favoritter.length) deler.push({ id: "favoritter", tittel: "Favoritter", grupper: [{ rader: favoritter, skjulte: 0, sokForMer: false, eldre: 0 }] });

  for (const o of OVERSKRIFTER) {
    const grupper: Visningsgruppe[] = [];
    for (const t of tilbydere.filter((x) => overskriftFor(x) === o.id)) {
      const alle = k.modeller.filter((m) => m.tilbyder === t.id).sort(sammenlignModeller);
      // Modeller som er lagt til (også den økten bruker), vises alltid.
      const viktig = (m: Katalogmodell) => Boolean(m.modellId);
      const kandidater = valg.visEldre?.has(t.id) ? alle : alle.filter((m) => !m.eldre || viktig(m));
      const eldre = valg.visEldre?.has(t.id) ? 0 : alle.filter((m) => m.eldre && !viktig(m)).length;
      const klar = t.tilgjengelig || alle.some((m) => kanBrukes(m, t));
      let rader: Katalogmodell[];
      if (valg.utvidet?.has(t.id)) rader = kandidater;
      else if (!klar) {
        const anbefalte = kandidater.filter((m) => m.anbefalt || viktig(m));
        rader = (anbefalte.length ? anbefalte : kandidater).slice(0, MAKS_DEMPET);
      } else rader = kandidater.slice(0, MAKS_RADER);
      for (const m of kandidater) if (viktig(m) && !rader.includes(m)) rader.push(m);
      // Grupper som ikke er klare, viser bare et utvalg: «Vis alle» først når tilbyderen er satt opp (OpenRouter: søk).
      const skjulte = klar || t.id === "openrouter" ? kandidater.length - rader.length : 0;
      grupper.push({ tilbyder: t, rader, skjulte, sokForMer: t.id === "openrouter" && skjulte > 0, eldre: klar ? eldre : 0 });
    }
    if (grupper.length) deler.push({ id: o.id, tittel: o.tittel, grupper });
  }
  const flat = deler.flatMap((d) => d.grupper.flatMap((g) => g.rader));
  return { deler, flat, treff: flat.length };
}

/* ---------- Kroken: én delt henting, og ny henting ved hendelser ---------- */

interface Lager {
  katalog: Modellkatalog | null;
  feil: string;
  hentet: number;
}

let lager: Lager = { katalog: null, feil: "", hentet: 0 };
const lyttere = new Set<() => void>();
let pagar: Promise<void> | null = null;
let pagarFrisk = false;

function settLager(ny: Partial<Lager>) {
  lager = { ...lager, ...ny };
  for (const f of lyttere) f();
}

/* Favorittene brukeren har endret i velgeren. En henting som startet før endringen, gir de gamle favorittene, så da
   brukes disse i stedet (ellers forsvinner en stjerne igjen, eller neste åpning starter med feil liste). */
let favorittversjon = 0;
let sisteFavoritter: string[] | null = null;

/** Velgeren har endret favorittene (straks, og igjen med svaret fra serveren). */
export function meldFavoritter(favoritter: string[]): void {
  favorittversjon++;
  sisteFavoritter = favoritter;
  if (lager.katalog) settLager({ katalog: { ...lager.katalog, favoritter } });
}

/** Henter katalogen til det delte lageret. Samtidige kall deler ett (et friskt kall venter ikke på et vanlig). */
export function oppdaterModellkatalog(frisk = false): Promise<void> {
  if (pagar && (pagarFrisk || !frisk)) return pagar;
  pagarFrisk = frisk;
  const versjon = favorittversjon;
  const p = hentModellkatalog({ frisk })
    .then((svar) => {
      const katalog = versjon !== favorittversjon && sisteFavoritter ? { ...svar, favoritter: sisteFavoritter } : svar;
      settLager({ katalog, feil: "", hentet: Date.now() });
    })
    .catch((e: Error) => settLager({ feil: e.message, hentet: Date.now() }))
    .finally(() => {
      if (pagar === p) pagar = null;
    });
  pagar = p;
  return p;
}

/** Katalogen i det delte lageret, utenom React (testene). */
export function lagretModellkatalog(): Modellkatalog | null {
  return lager.katalog;
}

/** Legger et svar fra serveren (for eksempel etter `lagreKataloginnstillinger`) i lageret. */
export function settModellkatalog(katalog: Modellkatalog): void {
  settLager({ katalog, feil: "", hentet: Date.now() });
}

/* Hendelsene kommer på den felles forbindelsen (hendelsestrom.ts). Flere hendelser tett etter hverandre gir én henting. */
let tidsur: ReturnType<typeof setTimeout> | undefined;
function vedKatalogHendelse(data: unknown) {
  const h = data as { type?: unknown } | null;
  if (h?.type !== "modellkatalog_endret" && h?.type !== "agenter_endret") return;
  clearTimeout(tidsur);
  tidsur = setTimeout(() => void oppdaterModellkatalog(), 150);
}

/**
 * Katalogen, delt mellom alle komponenter. Hentes når den mangler eller er eldre enn ett minutt. Med `lytt` hentes den
 * på nytt når serveren melder `modellkatalog_endret` eller `agenter_endret` (bare mens velgeren er åpen).
 */
export function useModellkatalog(valg: { lytt?: boolean } = {}): { katalog: Modellkatalog | null; feil: string; oppdater: (frisk?: boolean) => Promise<void> } {
  const tilstand = useSyncExternalStore(
    (f) => {
      lyttere.add(f);
      return () => lyttere.delete(f);
    },
    () => lager,
    () => lager,
  );
  useEffect(() => {
    if (!lager.katalog || Date.now() - lager.hentet > 60_000) void oppdaterModellkatalog();
  }, []);
  useEffect(() => (valg.lytt ? lyttPaHendelsestrom(vedKatalogHendelse) : undefined), [valg.lytt]);
  const oppdater = useCallback((frisk = false) => oppdaterModellkatalog(frisk), []);
  return { katalog: tilstand.katalog, feil: tilstand.feil, oppdater };
}
