/*
 * Oppsettet for panelet «Filer»: modus og bredde etter plassen, fanene per samtale
 * og hva som huskes på maskinen. Ren TS uten React og DOM, så testene kan bruke den i Node. Lageret sendes inn
 * (`Lager`), så testene kan bruke et lager i minnet.
 */
import type { Posisjon } from "../kontekst";

/* =====================================================================
   Modus og bredde
   ===================================================================== */

/** «fast»: kolonne til høyre. «flytende»: over samtalen fra høyre. «skjerm»: eget skjermbilde (mobil). */
export type Filermodus = "fast" | "flytende" | "skjerm";

/** Under denne vindusbredden er Filer et eget skjermbilde, og sidepanelet er en skuff. */
export const SKJERMGRENSE = 860;
/** Samtalen beholder minst så mye plass ved siden av Filer. */
export const MIN_SAMTALE = 440;
/** Filer er aldri smalere enn dette. */
export const MIN_BREDDE = 360;
/** Standardbredden er minst dette, og Filer står ikke fast med mindre enn dette (eller brukerens valgte bredde). */
export const STANDARD_MIN = 400;
/** Standardbredden er høyst dette. Flytende Filer er heller ikke bredere. */
export const STANDARD_MAKS = 640;
/** Piltastene på kanten flytter så mange piksler. */
export const STEG = 24;
/** Bredden på sidepanelet i skall.css: åpent og sammenslått. */
export const SIDEPANEL = { apen: 260, sammenslatt: 56 } as const;

const klem = (v: number, min: number, maks: number) => Math.min(Math.max(v, min), maks);

/** Bredden `.samtale` får i et vindu (til testene). Under 860 px er sidepanelet en skuff. */
export function samtalebredde(vindu: number, sammenslatt = false): number {
  if (vindu < SKJERMGRENSE) return vindu;
  return vindu - (sammenslatt ? SIDEPANEL.sammenslatt : SIDEPANEL.apen);
}

/** `clamp(400px, 40 % av .samtale, 640px)`. */
export function standardBredde(samtale: number): number {
  return Math.round(klem(samtale * 0.4, STANDARD_MIN, STANDARD_MAKS));
}

/** Største bredde brukeren kan dra til: samtalen beholder 440 px, men aldri under 360. */
export function maksBredde(samtale: number): number {
  return Math.max(MIN_BREDDE, Math.floor(samtale - MIN_SAMTALE));
}

export interface Oppsett {
  modus: Filermodus;
  /** Bredden på panelet i piksler. I «skjerm» er det hele vinduet. */
  bredde: number;
  /** Grensene for kanten (aria-valuemin og aria-valuemax). */
  min: number;
  maks: number;
}

/**
 * Modus og bredde. `onsket` er bredden brukeren har dratt til (lagret), ellers standardbredden.
 * - `skjerm`: vinduet er under 860 px.
 * - `fast`: samtalen får 440 px og Filer minst 400 px (eller den mindre bredden brukeren har valgt, minst 360).
 * - `flytende`: ellers. Bredden er `min(640px, 100 % − 48px)`.
 */
export function beregnOppsett(valg: { vindu: number; samtale: number; onsket?: number | null }): Oppsett {
  const { vindu, samtale } = valg;
  if (vindu < SKJERMGRENSE) return { modus: "skjerm", bredde: vindu, min: vindu, maks: vindu };
  const onsket = valg.onsket && Number.isFinite(valg.onsket) ? klem(Math.round(valg.onsket), MIN_BREDDE, 4000) : standardBredde(samtale);
  const plass = samtale - MIN_SAMTALE;
  const maks = maksBredde(samtale);
  if (plass >= Math.min(onsket, STANDARD_MIN) && plass >= MIN_BREDDE) {
    return { modus: "fast", bredde: Math.min(onsket, plass), min: MIN_BREDDE, maks };
  }
  const bredde = Math.max(280, Math.min(STANDARD_MAKS, samtale - 48));
  return { modus: "flytende", bredde, min: bredde, maks: bredde };
}

/** Ny bredde etter piltast eller draging, innenfor grensene. */
export function nyBredde(bredde: number, samtale: number): number {
  return klem(Math.round(bredde), MIN_BREDDE, maksBredde(samtale));
}

/* =====================================================================
   Lageret
   ===================================================================== */

/** Det `localStorage` kan, så testene kan bruke et lager i minnet. */
export interface Lager {
  getItem(n: string): string | null;
  setItem(n: string, v: string): void;
  removeItem(n: string): void;
  readonly length: number;
  key(i: number): string | null;
}

/** `localStorage`, eller undefined når det ikke finnes eller er stengt (privat modus, tester). */
export function lokaltLager(): Lager | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function les(lager: Lager | undefined, n: string): string | null {
  try {
    return lager?.getItem(n) ?? null;
  } catch {
    return null;
  }
}
function skriv(lager: Lager | undefined, n: string, v: string | null) {
  try {
    if (v === null) lager?.removeItem(n);
    else lager?.setItem(n, v);
  } catch {
    // Fullt eller stengt lager: ikke husket.
  }
}

export const NOKKEL_HOYREPANEL = "leiv-hoyrepanel";
export const NOKKEL_BREDDE = "leiv-filer-bredde";
export const NOKKEL_NOTATER = "leiv-filer-notater";
export const FANER_PREFIKS = "leiv-filer-faner:";
/** Så mange samtaler huskes fanene for. Den eldste fjernes. */
export const MAKS_SAMTALER = 50;

export type Hoyrepanel = "kontekst" | "filer" | "lukket";

/**
 * Hvilket panel som står til høyre. `leiv-kontekst = "apen"` (før Filer fantes) leses én gang som «kontekst» og lagres
 * med den nye nøkkelen.
 */
export function lesHoyrepanel(lager = lokaltLager()): Hoyrepanel {
  const v = les(lager, NOKKEL_HOYREPANEL);
  if (v === "kontekst" || v === "filer" || v === "lukket") return v;
  const gammel = les(lager, "leiv-kontekst");
  const ny: Hoyrepanel = gammel === "apen" ? "kontekst" : "lukket";
  if (gammel !== null) skriv(lager, NOKKEL_HOYREPANEL, ny);
  return ny;
}
export function lagreHoyrepanel(v: Hoyrepanel, lager = lokaltLager()) {
  skriv(lager, NOKKEL_HOYREPANEL, v);
}

export function lesBredde(lager = lokaltLager()): number | null {
  const n = Number(les(lager, NOKKEL_BREDDE));
  return Number.isFinite(n) && n >= MIN_BREDDE ? n : null;
}
/** `null` tilbakestiller til standardbredden (dobbeltklikk på kanten). */
export function lagreBredde(bredde: number | null, lager = lokaltLager()) {
  skriv(lager, NOKKEL_BREDDE, bredde === null ? null : String(Math.round(bredde)));
}

export function lesNotaterApne(lager = lokaltLager()): boolean {
  return les(lager, NOKKEL_NOTATER) !== "lukket";
}
export function lagreNotaterApne(apne: boolean, lager = lokaltLager()) {
  skriv(lager, NOKKEL_NOTATER, apne ? "apne" : "lukket");
}

/* =====================================================================
   Fanene
   ===================================================================== */

/** Høyst så mange filfaner (i tillegg til «Alle filer»). */
export const MAKS_FANER = 8;

export interface Fane {
  rot: string;
  sti: string;
  /** Sist brukt (ms). Fanen som har vært ubrukt lengst, lukkes når det blir for mange. */
  brukt?: number;
}

export interface Fanetilstand {
  faner: Fane[];
  /** Nøkkelen til den aktive fanen, eller "" for «Alle filer». */
  aktiv: string;
  posisjon: Record<string, Posisjon>;
}

export const TOM_FANETILSTAND: Fanetilstand = Object.freeze({ faner: [], aktiv: "", posisjon: {} }) as Fanetilstand;

/** Nøkkelen til en fane: rot og sti. */
export const fanenokkel = (f: { rot: string; sti: string }) => `${f.rot}:${f.sti}`;

/**
 * Åpner en fil i en fane, eller gjør fanen aktiv når filen alt er åpen. Nye faner legges til høyre for den aktive. Blir
 * det mer enn åtte, lukkes den som har vært ubrukt lengst (aldri den nye).
 */
export function apneFane(t: Fanetilstand, fil: { rot: string; sti: string }, naa = Date.now(), posisjon?: Posisjon): Fanetilstand {
  const n = fanenokkel(fil);
  const finnes = t.faner.some((f) => fanenokkel(f) === n);
  let faner: Fane[];
  if (finnes) faner = t.faner.map((f) => (fanenokkel(f) === n ? { ...f, brukt: naa } : f));
  else {
    const i = t.faner.findIndex((f) => fanenokkel(f) === t.aktiv);
    const ny: Fane = { rot: fil.rot, sti: fil.sti, brukt: naa };
    faner = i < 0 ? [...t.faner, ny] : [...t.faner.slice(0, i + 1), ny, ...t.faner.slice(i + 1)];
  }
  const pos = { ...t.posisjon };
  while (faner.length > MAKS_FANER) {
    const kandidater = faner.filter((f) => fanenokkel(f) !== n);
    const eldst = kandidater.reduce((a, b) => ((b.brukt ?? 0) < (a.brukt ?? 0) ? b : a));
    faner = faner.filter((f) => f !== eldst);
    delete pos[fanenokkel(eldst)];
  }
  if (posisjon) pos[n] = { ...pos[n], ...posisjon };
  return { faner, aktiv: n, posisjon: pos };
}

/** Gjør en fane aktiv ("" er «Alle filer»). */
export function aktiverFane(t: Fanetilstand, nokkel: string, naa = Date.now()): Fanetilstand {
  if (nokkel === "") return t.aktiv === "" ? t : { ...t, aktiv: "" };
  if (!t.faner.some((f) => fanenokkel(f) === nokkel)) return t;
  return { ...t, aktiv: nokkel, faner: t.faner.map((f) => (fanenokkel(f) === nokkel ? { ...f, brukt: naa } : f)) };
}

/** Lukker en fane. Var den aktiv, vises fanen du så på før (sist brukt), ellers «Alle filer». */
export function lukkFane(t: Fanetilstand, nokkel: string): Fanetilstand {
  const faner = t.faner.filter((f) => fanenokkel(f) !== nokkel);
  if (faner.length === t.faner.length) return t;
  const posisjon = { ...t.posisjon };
  delete posisjon[nokkel];
  let aktiv = t.aktiv;
  if (aktiv === nokkel) {
    const forrige = faner.reduce<Fane | undefined>((a, b) => (!a || (b.brukt ?? 0) > (a.brukt ?? 0) ? b : a), undefined);
    aktiv = forrige ? fanenokkel(forrige) : "";
  }
  return { faner, aktiv, posisjon };
}

/** Husker posisjonen i en fil (lysbilde, side, rulling, zoom). */
export function settPosisjon(t: Fanetilstand, nokkel: string, p: Posisjon): Fanetilstand {
  const gammel = t.posisjon[nokkel] ?? {};
  const ny = { ...gammel, ...p };
  if (Object.keys(ny).every((k) => (ny as Record<string, unknown>)[k] === (gammel as Record<string, unknown>)[k])) return t;
  return { ...t, posisjon: { ...t.posisjon, [nokkel]: ny } };
}

function gyldigTilstand(v: unknown): Fanetilstand | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.faner)) return null;
  const faner = o.faner
    .filter((f): f is Fane => !!f && typeof f === "object" && typeof (f as Fane).rot === "string" && typeof (f as Fane).sti === "string")
    .slice(0, MAKS_FANER)
    .map((f) => ({ rot: f.rot, sti: f.sti, ...(typeof f.brukt === "number" ? { brukt: f.brukt } : {}) }));
  const aktiv = typeof o.aktiv === "string" && (o.aktiv === "" || faner.some((f) => fanenokkel(f) === o.aktiv)) ? o.aktiv : "";
  const posisjon: Record<string, Posisjon> = {};
  if (o.posisjon && typeof o.posisjon === "object") {
    for (const [k, p] of Object.entries(o.posisjon as Record<string, unknown>)) {
      if (!faner.some((f) => fanenokkel(f) === k) || !p || typeof p !== "object") continue;
      const q = p as Record<string, unknown>;
      const ut: Posisjon = {};
      for (const felt of ["side", "rulling", "zoom"] as const) if (typeof q[felt] === "number" && Number.isFinite(q[felt])) ut[felt] = q[felt] as number;
      posisjon[k] = ut;
    }
  }
  return { faner, aktiv, posisjon };
}

/** Fanene for en samtale. Uten faner åpner panelet på «Alle filer». */
export function lesFaner(oktId: string, lager = lokaltLager()): Fanetilstand {
  const raa = les(lager, FANER_PREFIKS + oktId);
  if (!raa) return TOM_FANETILSTAND;
  try {
    return gyldigTilstand(JSON.parse(raa)) ?? TOM_FANETILSTAND;
  } catch {
    return TOM_FANETILSTAND;
  }
}

/** Lagrer fanene for en samtale. Høyst 50 samtaler huskes: den som ble lagret for lengst siden, fjernes. */
export function lagreFaner(oktId: string, t: Fanetilstand, lager = lokaltLager(), naa = Date.now()) {
  if (!lager) return;
  if (!t.faner.length && t.aktiv === "") {
    skriv(lager, FANER_PREFIKS + oktId, null);
    return;
  }
  skriv(lager, FANER_PREFIKS + oktId, JSON.stringify({ ...t, lagret: naa }));
  const alle: { nokkel: string; lagret: number }[] = [];
  try {
    for (let i = 0; i < lager.length; i++) {
      const n = lager.key(i);
      if (!n?.startsWith(FANER_PREFIKS)) continue;
      let lagret = 0;
      try {
        lagret = Number((JSON.parse(lager.getItem(n) ?? "{}") as { lagret?: number }).lagret) || 0;
      } catch {
        lagret = 0;
      }
      alle.push({ nokkel: n, lagret });
    }
  } catch {
    return;
  }
  if (alle.length <= MAKS_SAMTALER) return;
  alle.sort((a, b) => a.lagret - b.lagret);
  for (const g of alle.slice(0, alle.length - MAKS_SAMTALER)) skriv(lager, g.nokkel, null);
}

/* =====================================================================
   Tekster som regnes ut
   ===================================================================== */

const MANEDER = ["jan.", "feb.", "mars", "apr.", "mai", "juni", "juli", "aug.", "sep.", "okt.", "nov.", "des."];
const to = (n: number) => String(n).padStart(2, "0");

/** Tiden i «Alle filer»: «14:32» (i dag), «i går», «28. nov.» (i år), «28.11.2025» (eldre). Lokal tid. */
export function tidTekst(iso: string, naa: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dag = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const forskjell = Math.round((dag(naa) - dag(d)) / 86_400_000);
  if (forskjell <= 0) return `${to(d.getHours())}:${to(d.getMinutes())}`;
  if (forskjell === 1) return "i går";
  if (d.getFullYear() === naa.getFullYear()) return `${d.getDate()}. ${MANEDER[d.getMonth()]}`;
  return `${to(d.getDate())}.${to(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** «Lysbilde 4 av 12» med tittel som alt-tekst: «Lysbilde 4 av 12: Fordelingen ved T = 10». */
export function lysbildeAlt(nr: number, av: number, tittel?: string): string {
  const grunn = `Lysbilde ${nr} av ${av}`;
  return tittel?.trim() ? `${grunn}: ${tittel.trim()}` : grunn;
}
