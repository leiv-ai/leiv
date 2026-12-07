/* =====================================================================
   Primitivkontrakten og registeret.

   En primitiv gjør én elementtype (for eksempel «bildetekst» eller «leivVindu») om til DOM:
   - bygg() kalles én gang. Den gir JSX som rendres én gang, og en tegnefunksjon.
   - tegn(lokalT, k) kalles for hvert bilde og skriver bare til DOM (med settStil/settTekst fra stil.ts).
     Ingen setState, ingen lesing av layout, ingen Date.now()/Math.random(). Alt er en funksjon av t.
   - tekster() gir teksten til «Tekst»-visningen, smal visning og WebVTT.

   Registrering: hver primitivfil kaller registrer(...) når den lastes, og primitiver/index.ts
   importerer fila (én linje per fil). Se kommentaren i primitiver/index.ts.
   Denne fila importerer ingen primitiver, så det blir ingen sirkulær import.
   ===================================================================== */

import type { ReactNode } from "react";
import type { Bevegelse, Element as Snuttelement, Plass, Primitivtype, Sek } from "./format";
import { PRIMITIVTYPER } from "./regler";

/** Elementtypen med navnet T («bildetekst» → Bildetekst). */
export type ElementAv<T extends Primitivtype> = Extract<Snuttelement, { type: T }>;

/** Tekst til «Tekst»-visningen (transkripsjonen), smal visning og WebVTT. Tider er scenetid. */
export interface Primitivtekst {
  t: Sek;
  til: Sek;
  tekst: string;
  rolle: "tittel" | "bildetekst" | "utsagn" | "punkt";
}

export interface Byggekontekst {
  /**
   * Registrer et anker («tillat», «celle:E2», «godkjenning.avsla»). Navnet er relativt til elementet:
   * motoren setter elementets id foran («app.godkjenning.tillat»). Kalles med null når noden fjernes.
   * Bruk helst ankerProps(), så står navnet også i markupen (testene med react-dom/server ser det).
   */
  anker(navn: string, el: HTMLElement | SVGElement | null): void;
  /**
   * `<span {...k.ankerProps("send")} />` gir data-anker="send" og registrerer ankeret når noden finnes.
   * Trenger du noden selv, gi en egen ref med: `{...k.ankerProps("send", (el) => (knapp = el))}` (ikke en ref ved siden av).
   */
  ankerProps(navn: string, egen?: (el: HTMLElement | SVGElement | null) => void): { "data-anker": string; ref: (el: HTMLElement | SVGElement | null) => void };
  /** Frø fra elementets id (samme hver gang). Brukes med mulberry32()/hash01() fra tid.ts. */
  fro: number;
  /** Elementets id, eller en id motoren har laget («e3») når forfatteren ikke har gitt en. */
  id: string;
  /** Scenens varighet i sekunder (standard for `til`). */
  sceneVarighet: Sek;
  modus: "spiller" | "render" | "forfatter";
  /** Fra spilleren: «4 · Personvern og modellvalg». */
  overtittel?: string;
  /** Fra spilleren: «Film 1 av 2». */
  teller?: string;
  /**
   * Feil som skal vises i forfattervisningen og kontaktarket (for eksempel et ukjent ikonnavn).
   * Primitiven krasjer aldri: den tegner noe rimelig og melder fra her.
   */
  meld(tekst: string): void;
  /**
   * Bygger et barneelement (brukes av «gruppe»): med omslag (inn/ut), egne ankere under barnets id
   * og en grå boks for typer som ikke er laget ennå. Motoren gir den. Uten motor (tester) mangler den.
   */
  byggBarn?(e: Snuttelement): { node: ReactNode; tegn(lokalT: Sek, k: Tegnekontekst): void };
  /**
   * Klikkene i scenen (klikk og dobbeltklikk, scenetid), med ankeret relativt til elementet («dialog.felt:2.info»),
   * eller null når pekeren klikker et annet sted. Brukes når et klikk skal endre noe i primitiven (tipsboblen ⓘ, X).
   */
  klikk?(): { t: Sek; mal: string | null }[];
}

export interface Tegnekontekst {
  /** Global tid i snutten. */
  t: Sek;
  /** Redusert bevegelse: ingen glid, ingen uskarphet, kameraet hopper. Skriving og strøm beholdes. */
  redusert: boolean;
  /**
   * Pekeren i sp (verdenskoordinater, uten kamera), for svevetilstand på knapper og rader. trykk: 0–1.
   * `mal` er ankeret pekeren står ved akkurat nå («app.send»). Motoren setter også klassene
   * `sn-svev` (pekeren står ved ankeret) og `sn-trykket` (trykket pågår) på ankerets node.
   */
  peker?: { x: number; y: number; trykk: number; mal?: string };
  /**
   * Boksen til et anker i verdenskoordinater [x, y, bredde, høyde], målt i dette bildet, eller null når ankeret mangler.
   * Bare for elementer som oppgir ankerne i `maler()` (utheving, pil, stempel med mål): motoren måler dem før tegn().
   */
  mal?(anker: string): [number, number, number, number] | null;
}

export interface Primitiv<E extends Snuttelement = Snuttelement> {
  type: E["type"];
  /** Standard inn, ut og plass når elementet ikke oppgir dem (omslaget i motoren tegner inn/ut). */
  standard: { inn: Bevegelse | "ingen"; ut: Bevegelse | "ingen"; plass: Plass };
  /**
   * Kalles én gang. Gir JSX (rendres én gang) og en tegnefunksjon som bare skriver til DOM.
   * `lokalT` i tegn() er scenetid (sekunder fra scenens start), som alle tider i elementet. Motoren kaller tegn()
   * bare mens elementet er synlig (fra `fra` til `til`), og omslaget (inn/ut, flytt) er allerede tegnet.
   */
  bygg(e: E, k: Byggekontekst): { node: ReactNode; tegn(lokalT: Sek, k: Tegnekontekst): void };
  /** Tekst til «Tekst»-visningen, smal visning og WebVTT. Tider i scenetid; `til` kan være Infinity (scenens slutt). */
  tekster?(e: E): Primitivtekst[];
  /**
   * Ankerne elementet følger i hvert bilde (regi). Har elementet slike, står det i regilaget over de andre
   * elementene, og motoren måler ankerne før tegn() (tk.mal). Ankere i primitiver som ikke er laget ennå, gir «mangler».
   */
  maler?(e: E): string[];
}

/** En primitiv for en hvilken som helst av de 30 typene (brukes i registeret). */
export type EnhverPrimitiv = { [T in Primitivtype]: Primitiv<ElementAv<T>> }[Primitivtype];

const register = new Map<string, EnhverPrimitiv>();

/**
 * Registrer én eller flere primitiver. Kalles på toppnivå i primitivfila:
 * `registrer(dokument, artikkel, tabell);`
 * En ny registrering av samme type erstatter den gamle (det skjer ved hot reload i Vite).
 */
export function registrer(...primitiver: EnhverPrimitiv[]): void {
  for (const p of primitiver) register.set(p.type, p);
}

/** Fjerner typer fra registeret (render-siden med ?uten=…: vis en primitiv som om den ikke var laget ennå). */
export function avregistrer(...typer: string[]): void {
  for (const t of typer) register.delete(t);
}

/** Primitiven for en type, eller undefined når den ikke er laget ennå. */
export function hentPrimitiv<T extends Primitivtype>(type: T): Primitiv<ElementAv<T>> | undefined {
  return register.get(type) as Primitiv<ElementAv<T>> | undefined;
}

/** Typene som er registrert, i samme rekkefølge som PRIMITIVTYPER. */
export function registrerteTyper(): Primitivtype[] {
  return PRIMITIVTYPER.filter((t) => register.has(t));
}

/** Typene som mangler en primitiv (kontaktarket og forfattervisningen viser dem som røde merker). */
export function manglendeTyper(): Primitivtype[] {
  return PRIMITIVTYPER.filter((t) => !register.has(t));
}

/**
 * En enkel byggekontekst for tester og forhåndsvisning uten motor: ankerne samles i `ankere`, meldingene i `meldinger`.
 * Med react-dom/server kalles ikke ref-callbacks; da finner du ankernavnene som data-anker i markupen.
 */
export function enkelByggekontekst(over: Partial<Byggekontekst> = {}): Byggekontekst & {
  ankere: Map<string, HTMLElement | SVGElement>;
  meldinger: string[];
} {
  const ankere = new Map<string, HTMLElement | SVGElement>();
  const meldinger: string[] = [];
  const anker = (navn: string, el: HTMLElement | SVGElement | null) => {
    if (el) ankere.set(navn, el);
    else ankere.delete(navn);
  };
  return {
    anker,
    ankerProps: (navn, egen) => ({
      "data-anker": navn,
      ref: (el) => {
        anker(navn, el);
        egen?.(el);
      },
    }),
    fro: 1,
    id: "test",
    sceneVarighet: 60,
    modus: "render",
    meld: (t) => meldinger.push(t),
    ...over,
    ankere,
    meldinger,
  };
}
