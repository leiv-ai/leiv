/**
 * Lineær lesing av XML fra Office-dokumenter (docx, pptx og xlsx). Teksten kommer fra filer andre har laget. Regulære
 * uttrykk som `<navn[^>]*>([\s\S]*?)<\/navn>` prøver fra hver starttagg helt til slutten av teksten når sluttaggen mangler,
 * og tiden vokser da med kvadratet av antall tagger. Funksjonene her leter med `indexOf` fra der forrige treff sluttet, og
 * gir opp så snart det ikke finnes flere sluttagger, så hvert tegn leses et fast antall ganger.
 */

/** En tagg: `<navn attr>`, `</navn>` eller `<navn attr/>`. `fra` er plassen til «<», `til` plassen til «>». */
export interface Tagg {
  navn: string;
  slutt: boolean;
  selvlukket: boolean;
  attr: string;
  fra: number;
  til: number;
}

/** Om tegnkoden avslutter et taggnavn (mellomrom, «/» eller «>»). */
const avslutterNavn = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 47 || c === 62;

/** Neste tagg fra plassen `pos`, eller undefined når det ikke er flere. Tekst med «<» uten «>» etter regnes som tekst. */
export function nesteTagg(xml: string, pos: number): Tagg | undefined {
  const forste = xml.indexOf("<", pos);
  if (forste < 0) return undefined;
  const til = xml.indexOf(">", forste + 1);
  if (til < 0) return undefined;
  // Den siste «<» før «>»: i gyldig XML er det den samme.
  const fra = xml.lastIndexOf("<", til);
  let i = fra + 1;
  const slutt = xml.charCodeAt(i) === 47;
  if (slutt) i++;
  const navnStart = i;
  while (i < til && !avslutterNavn(xml.charCodeAt(i))) i++;
  const selvlukket = !slutt && til > i && xml.charCodeAt(til - 1) === 47;
  return { navn: xml.slice(navnStart, i), slutt, selvlukket, attr: xml.slice(i, selvlukket ? til - 1 : til), fra, til };
}

/** Om tegnet etter et navn er et ordtegn (som \b i et regulært uttrykk). */
const ordtegn = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/** Plassen til neste `<navn` fra `pos` der navnet ikke fortsetter (som `<navn\b`), eller -1. */
function finnStart(xml: string, navn: string, pos: number): number {
  const monster = `<${navn}`;
  for (let i = xml.indexOf(monster, pos); i >= 0; i = xml.indexOf(monster, i + 1)) {
    if (!ordtegn(xml.charCodeAt(i + monster.length))) return i;
  }
  return -1;
}

/** Et element fra `elementer`: hele elementet med taggene, attributtene og innholdet mellom taggene. */
export interface Element {
  navn: string;
  attr: string;
  indre: string;
  hele: string;
  selvlukket: boolean;
}

/**
 * Elementene med ett av navnene i `navn`, i rekkefølgen de står. Innholdet går fram til første sluttagg med samme navn,
 * som `<navn\b[^>]*>([\s\S]*?)<\/navn>`. Et element uten sluttagg tas ikke med. Et selvlukket element (`<navn/>`) har
 * tomt innhold.
 */
export function* elementer(xml: string, navn: readonly string[]): Generator<Element> {
  /** Neste start per navn (-1: ingen flere hele elementer med det navnet). */
  const neste = new Map<string, number>();
  let pos = 0;
  for (;;) {
    let start = -1;
    let valgt = "";
    for (const n of navn) {
      let s = neste.get(n);
      if (s === undefined || (s >= 0 && s < pos)) {
        s = finnStart(xml, n, pos);
        neste.set(n, s);
      }
      if (s >= 0 && (start < 0 || s < start)) {
        start = s;
        valgt = n;
      }
    }
    if (start < 0) return;
    const tagSlutt = xml.indexOf(">", start);
    if (tagSlutt < 0) return;
    const attr = xml.slice(start + 1 + valgt.length, tagSlutt);
    if (attr.endsWith("/")) {
      yield { navn: valgt, attr: attr.slice(0, -1), indre: "", hele: xml.slice(start, tagSlutt + 1), selvlukket: true };
      pos = tagSlutt + 1;
      continue;
    }
    const sluttagg = `</${valgt}>`;
    const lukk = xml.indexOf(sluttagg, tagSlutt + 1);
    if (lukk < 0) {
      // Ingen sluttagg etter denne starten, og da heller ingen etter senere starter med samme navn.
      neste.set(valgt, -1);
      continue;
    }
    yield { navn: valgt, attr, indre: xml.slice(tagSlutt + 1, lukk), hele: xml.slice(start, lukk + sluttagg.length), selvlukket: false };
    pos = lukk + sluttagg.length;
  }
}

/** Første element med navnet, eller undefined. */
export function forsteElement(xml: string, navn: string): Element | undefined {
  for (const e of elementer(xml, [navn])) return e;
  return undefined;
}
