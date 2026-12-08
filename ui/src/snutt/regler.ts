/* =====================================================================
   Listen over elementtyper, plassene og tidsreglene: det motoren trenger av format.ts mens den kjører.
   Egen fil, så motorbiten i nettleseren ikke drar med seg valider(). format.ts eksporterer alt herfra.
   Ren TS uten DOM.
   ===================================================================== */

import type { Element, Plass, Sek } from "./format";


/** De 30 elementtypene i format 1, i samme rekkefølge som i skjemaet. */
export const PRIMITIVTYPER = [
  "tittelkort", "sluttkort", "personkort", "tidshopp", "bildetekst", "utsagn", "tekst", "ikon", "kort", "steg", "sjekkliste", "stempel", "gruppe",
  "leivVindu", "appvindu",
  "dokument", "artikkel", "tabell", "regneark", "innboks", "epost", "kalender", "mappe",
  "kodeeditor", "terminal", "diagram",
  "varsel", "lovkort",
  "utheving", "pil",
] as const satisfies readonly Element["type"][];
export type Primitivtype = (typeof PRIMITIVTYPER)[number];
/** Kompilatoren feiler her hvis en elementtype mangler i PRIMITIVTYPER. */
type ManglerIListen = Exclude<Element["type"], Primitivtype>;
const _alleTyperErMed: [ManglerIListen] extends [never] ? true : ManglerIListen = true;
void _alleTyperErMed;

/** Navngitte plasser: boks [x, y, bredde, høyde] i sp. Bildetekstsonen er y 912–1040. */
export const PLASSER: Record<Exclude<Plass, unknown[]>, [number, number, number, number]> = {
  hel: [96, 56, 1728, 820],
  vindu: [160, 40, 1600, 864],
  midt: [360, 96, 1200, 760],
  venstre: [96, 96, 840, 760],
  hoyre: [984, 96, 840, 760],
  topp: [160, 56, 1600, 176],
  "under-topp": [160, 248, 1600, 628],
};
/** Boksen til en plass (navngitt eller egen). */
export function plassBoks(p: Plass): [number, number, number, number] {
  return Array.isArray(p) ? p : PLASSER[p];
}

/** Tallene valider() og motoren bruker. Sekunder, tegn, ord og byte. */
export const TIDSREGLER = {
  minVarighet: 60,
  maksVarighet: 120,
  anbefaltMinVarighet: 70,
  /** Står en tekst kortere enn denne andelen av lesetiden, er det en feil. Under 100 % er en advarsel. */
  lesetidFeil: 0.85,
  bildetekstMaksOrd: 14,
  bildetekstMaksTegn: 90,
  bildetekstAnbefaltTegn: 60,
  bildetekstOverlapp: 0.3,
  /** Tiden tittel- og sluttkortet bruker på å komme inn. */
  kortInn: 0.9,
  tittelkortPust: 0.3,
  tittelkortMin: 4,
  tittelkortMaks: 6,
  sluttkortMin: 6,
  /** Med klikk er t selve klikket. Pekeren kom fram så mye før. */
  pekerForsprang: 0.25,
  minReise: 0.35,
  minKlikkavstand: 0.6,
  zoomMin: 1,
  zoomMaks: 1.6,
  zoomAnbefaltMaks: 1.4,
  altMaksTegn: 180,
  leivsvarMaksOrd: 60,
  tabellMaksRader: 12,
  advarselBytes: 32 * 1024,
  feilBytes: 64 * 1024,
  /** Sluttkortets oppfordring når feltet mangler. */
  standardOppfordring: "Prøv selv i øvelsen.",
} as const;

/** Antall ord (skilt med mellomrom). */
export function ordAntall(tekst: string): number {
  return tekst.trim().split(/\s+/).filter(Boolean).length;
}

/** Lesetid for en tekst: 1 s + 1 s per 3 ord, minst 2,5 s. */
export function lesetid(tekst: string): Sek {
  return Math.max(2.5, 1 + ordAntall(tekst) / 3);
}
