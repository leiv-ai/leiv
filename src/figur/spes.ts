/**
 * Vasking og bygging av figurspesifikasjoner.
 *
 * Ren TypeScript uten avhengigheter. Brukes av serveren (`lag_figur`, visningstjeneren og eksporten), barneprosessen og
 * tegneren i visningsrammen, så den samme vaskingen gjelder overalt.
 *
 * Alt agenten lager, regnes som fiendtlig: en nettside, en e-post eller et regneark kan ha fått agenten til å skrive
 * spesifikasjonen. `vaskSpes` avviser derfor alt som kan hente noe (url), åpne noe (href), vise bilder, binde seg til
 * elementer utenfor figuren eller bruke rå Vega, og alt som er for stort til å tegnes raskt.
 */
import type { EnkelFigur, Figurtype, Kolonnesammendrag, Parameterverdier, Sammendragstype } from "../filvisning/typer.js";
import { dekodCss } from "./svg.js";

/** En figur Leiv ikke tegner. Meldingen går rett til agenten eller brukeren. */
export class Figurfeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "Figurfeil";
  }
}

export const SKJEMA_V6 = "https://vega.github.io/schema/vega-lite/v6.json";

export const FIGURGRENSER = {
  rader: 50_000,
  /** Kolonner i en rad (som tabellene), og rader × kolonner. Tomme rader koster ingen byte, men alle som viser dataene,
   * går gjennom hver kolonne for hver rad. */
  kolonner: 500,
  celler: 2_000_000,
  bytes: 5 * 1024 * 1024,
  nesting: 64,
  maal: 4_000,
  ruter: 100,
  menyvalg: 30,
} as const;

/** Feilmeldingene og advarslene til figurverktøyet (ordrett). */
export const FIGURTEKST = {
  f2: "Gi enten type, x og y (enkel form) eller spesifikasjon (full form), ikke begge.",
  f3: "Mangler figur. Gi type og x (enkel form) eller spesifikasjon (full form).",
  f5: "Mangler data. Gi data.fil (en CSV- eller Excel-fil i arbeidsmappen) eller data.verdier (radene).",
  f6: (sted: string) => `Leiv henter ikke data fra adresser (${sted}). Legg dataene i data.verdier, eller bruk data.fil.`,
  f7: (sted: string) => `Lenker (href) er ikke lov i figurer (${sted}).`,
  f8: (sted: string) => `Bilder er ikke lov i figurer (${sted}).`,
  f9: (sted: string) => `bind.element er ikke lov. Menyene i figuren lager Leiv selv (${sted}).`,
  f10: (sted: string) => `Teksten i ${sted} er ikke lov i en figur.`,
  f11: (antall: number) => `For mange rader (${tallTekst(antall)}). Høyst 50 000. Slå sammen dataene først, for eksempel med sammendrag.`,
  f26: (kolonner: number, rader: number) =>
    `For mange kolonner (${tallTekst(kolonner)} kolonner og ${tallTekst(rader)} rader). Høyst 500 kolonner og 2 000 000 celler. Ta bare med kolonnene figuren trenger.`,
  f12Storrelse: "Spesifikasjonen er for stor (over 5 MB).",
  f12Nesting: "Spesifikasjonen er for dypt nestet (over 64 nivåer).",
  f12Maal: "Bredde og høyde kan være høyst 4 000 px.",
  f12Ruter: "Figuren har for mange ruter (over 100).",
  f13: (felt: string) => `Bare Vega-Lite 6 støttes. Spesifikasjonen ser ut som Vega (har ${felt}).`,
  f14: (melding: string) => `Vega-Lite kunne ikke lese spesifikasjonen: ${melding}`,
  f15: (melding: string) => `Kunne ikke tegne figuren: ${melding}`,
  f15Tid: "Tegningen tok for lang tid (over 20 s). Gjør figuren enklere, eller bruk færre rader.",
  f1: (kolonne: string, fil: string, liste: string[]) => `Kolonnen «${kolonne}» finnes ikke i ${fil}. Kolonnene er: ${liste.join(", ")}.`,
  f4: (type: string, felt: string) => `${type} trenger ${felt}.`,
  f21: (kolonne: string) => `Kolonnen «${kolonne}» har ikke tall. Bruk sammendrag «antall», eller velg en kolonne med tall.`,
  f25: (kolonne: string, n: number) => `Kolonnen «${kolonne}» har for mange ulike verdier til en meny (${n}). Høyst 30.`,
  v1: (n: number, kolonne: string) => `${tallTekst(n)} rader mangler verdi for ${kolonne} og er utelatt.`,
  v2: "config i spesifikasjonen brukes ikke. Leiv bruker sitt eget tema.",
  v3: "To y-akser er vanskelige å lese. Lag heller to figurer.",
  v4: "En kake med mange deler er vanskelig å lese. Bruk heller liggende stolper.",
  v5: (n: number) => `${tallTekst(n)} rader har samme x-verdi og er slått sammen med snitt.`,
  v6: "Mange farger er vanskelige å skille. Slå sammen de minste gruppene til «Andre», eller lag én figur per gruppe.",
  v7: (melding: string) => `Vega-Lite: ${melding}`,
  // v8–v12: figuren viser færre rader enn dataene har (`dekning` i tegn.ts). `verdi` er startverdien i menyen, eller tom.
  v8: (vist: number, rader: number, parameter: string) =>
    `Figuren viser bare ${tallTekst(vist)} av ${tallTekst(rader)} rader i dataene, fordi et filter bruker parameteren «${parameter}». Fjern filteret eller parameteren, og lag figuren på nytt med alle radene.`,
  v9: (vist: number, rader: number, meny: string, verdi: string) =>
    `Figuren viser bare ${tallTekst(vist)} av ${tallTekst(rader)} rader i dataene. Menyen «${meny}» filtrerer bort resten, og PNG-filen viser bare startverdien${verdi ? ` (${verdi})` : ""}. Hvis brukeren ikke har bedt om en meny, fjerner du menyen og filteret og lager figuren på nytt med alle radene.`,
  v10: (meny: string, verdi: string) =>
    `Menyen «${meny}» filtrerer dataene, og PNG-filen viser bare startverdien${verdi ? ` (${verdi})` : ""}. Hvis brukeren ikke har bedt om en meny, fjerner du menyen og filteret, så figuren viser alle dataene.`,
  v11: (rader: number) =>
    rader === 1
      ? "Figuren viser ikke raden i dataene. Sjekk filtrene og feltnavnene, og at tallene er tall og ikke tekst. Lag så figuren på nytt."
      : `Figuren viser ingen av de ${tallTekst(rader)} radene i dataene. Sjekk filtrene og feltnavnene, og at tallene er tall og ikke tekst. Lag så figuren på nytt.`,
  v12: (vist: number, rader: number) =>
    `Figuren viser bare ${tallTekst(vist)} av ${tallTekst(rader)} rader i dataene. De andre radene mangler verdier, eller de har tekst der figuren trenger tall (som «1 234,5»). Gi tallene som tall, og lag figuren på nytt.`,
  // v13–v14: titlene og tallene på aksene er vanskelige å lese (`aksevarsler`). `hva` er «Tittelen på y-aksen»,
  // «Tittelen på forklaringen» eller «Overskriften over rutene», og `sti` er stedet i spesifikasjonen («encoding.y»).
  v13: (hva: string, felt: string, forslag: string, sti: string, akse: boolean) =>
    `${hva} viser kolonnenavnet «${felt}», som er vanskelig å lese. Skriv en lesbar tittel${akse ? " med enhet" : ""} i ${sti}.title, for eksempel «${forslag}», og lag figuren på nytt.`,
  v13Enkel: (hva: string, felt: string, forslag: string) =>
    `${hva} viser kolonnenavnet «${felt}», som er vanskelig å lese. I enkel form er tittelen navnet på kolonnen. Bruk full form med en lesbar tittel med enhet i title, for eksempel «${forslag}», eller gi kolonnen et lesbart navn i data.verdier. Lag så figuren på nytt.`,
  v14: (akse: string, storst: number) =>
    `Tallene på ${akse} er store (opptil ${tallTekst(storst)}), og tittelen eller kolonnenavnet sier at de er i millioner. Vurder å dele tallene på 1 000 og vise milliarder (for eksempel med calculate i full form og «mrd. kr» i tittelen), eller å bruke format på aksen. Sjekk at figuren og svaret ditt bruker samme enhet.`,
} as const;

/* ---------- Tall i tekst til agenten ---------- */

/**
 * Et tall i svartekster til agenten: vanlig mellomrom som tusenskille, desimalkomma og vanlig bindestrek som minus
 * («-3,0», «3 177,6»). `desimaler` gir fast antall desimaler. Uten den brukes høyst to, uten nuller på slutten.
 */
export function tallTekst(n: number, desimaler?: number): string {
  if (!Number.isFinite(n)) return String(n);
  const fast = desimaler !== undefined;
  let s = fast ? Math.abs(n).toFixed(Math.max(0, Math.min(10, desimaler))) : String(Math.round(Math.abs(n) * 100) / 100);
  if (!fast && /e/i.test(s)) s = Math.abs(n).toFixed(2).replace(/\.?0+$/, "");
  const [heltall, brok] = s.split(".");
  const gruppert = heltall!.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const minus = n < 0 && Number(s) !== 0 ? "-" : "";
  return `${minus}${gruppert}${brok ? `,${brok}` : ""}`;
}

/* ---------- Vasking ---------- */

const FORBUDTE_STARTER = /^(javascript:|vbscript:|data:|http:|https:|file:|\/\/)/i;
const LOVLIGE_INPUT = new Set(["select", "radio", "range", "checkbox"]);
const VEGA_TOPP = ["marks", "signals", "scales"];
const RUTEOPERATORER = new Set(["concat", "hconcat", "vconcat"]);

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const erObjekt = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const har = (o: object, k: string) => Object.hasOwn(o, k);

/** Dybden til et JSON-objekt, uten rekursjon (et svært dypt objekt skal ikke sprenge stakken). Stopper over `grense`. */
function dybde(v: unknown, grense: number): number {
  let maks = 0;
  const stakk: [unknown, number][] = [[v, 1]];
  while (stakk.length) {
    const [x, d] = stakk.pop()!;
    if (x === null || typeof x !== "object") continue;
    if (d > maks) maks = d;
    if (maks > grense) return maks;
    for (const k of Object.keys(x)) stakk.push([(x as Record<string, unknown>)[k], d + 1]);
  }
  return maks;
}

function byteLengde(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** Antall rader i `values` (liste, eller tekst som CSV med én rad per linje). */
function radtall(values: unknown): number {
  if (Array.isArray(values)) return values.length;
  if (typeof values === "string") return values.split("\n").length;
  return 0;
}

/** Antall verdier en `sequence` lager. */
function sekvenslengde(s: unknown): number {
  if (!erObjekt(s)) return 0;
  const start = typeof s.start === "number" ? s.start : 0;
  const stopp = typeof s.stop === "number" ? s.stop : NaN;
  const steg = typeof s.step === "number" ? s.step : 1;
  const n = (stopp - start) / steg;
  return Number.isFinite(n) ? Math.max(0, Math.ceil(n)) : Infinity;
}

/** Kopi av en verdi som JSON, med nye objekter (en nøkkel som «__proto__» blir en vanlig egenskap). */
function kopi<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export interface Vasket {
  spes: Record<string, unknown>;
  advarsler: string[];
}

/**
 * Vasker en Vega-Lite-spesifikasjon. Kaster `Figurfeil` for det som ikke er lov, og fjerner `usermeta`,
 * `config` (med advarselen V2) og `autosize` med `type: "none"` når bredden er `container`. Gir en ny kopi.
 */
export function vaskSpes(inn: unknown): Vasket {
  if (!erObjekt(inn)) throw new Figurfeil(FIGURTEKST.f14("Spesifikasjonen må være et objekt."));
  if (dybde(inn, FIGURGRENSER.nesting) > FIGURGRENSER.nesting) throw new Figurfeil(FIGURTEKST.f12Nesting);
  let tekst: string;
  try {
    tekst = JSON.stringify(inn);
  } catch {
    throw new Figurfeil(FIGURTEKST.f14("Spesifikasjonen er ikke gyldig JSON."));
  }
  if (byteLengde(tekst) > FIGURGRENSER.bytes) throw new Figurfeil(FIGURTEKST.f12Storrelse);
  const spes = JSON.parse(tekst) as Record<string, unknown>;
  for (const felt of VEGA_TOPP) if (har(spes, felt)) throw new Figurfeil(FIGURTEKST.f13(felt));

  const advarsler: string[] = [];
  if (har(spes, "config")) {
    delete spes.config;
    advarsler.push(FIGURTEKST.v2);
  }
  delete spes.usermeta;
  if (spes.width === "container" && erObjekt(spes.autosize) && spes.autosize.type === "none") delete spes.autosize;
  if (spes.autosize === "none" && spes.width === "container") delete spes.autosize;

  let rader = 0;
  let ruter = 0;
  let kolonner = 0;
  const radliste = (values: unknown) => {
    rader += radtall(values);
    if (Array.isArray(values)) for (const r of values) if (erObjekt(r)) kolonner = Math.max(kolonner, Object.keys(r).length);
  };

  /** Går gjennom spesifikasjonen. `sted` er stien til feilmeldingen («layer[1].encoding.href»). */
  const gaa = (v: unknown, sted: string, nokkel: string): void => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => gaa(x, `${sted}[${i}]`, nokkel));
      return;
    }
    if (erObjekt(v)) {
      for (const k of Object.keys(v)) {
        const x = v[k];
        const her = sted ? `${sted}.${k}` : k;
        if (k === "__proto__") {
          delete v[k];
          continue;
        }
        if (k === "url") throw new Figurfeil(FIGURTEKST.f6(her));
        if (k === "href") throw new Figurfeil(FIGURTEKST.f7(her));
        if (k === "usermeta") {
          delete v[k];
          continue;
        }
        if (k === "mark" && (x === "image" || (erObjekt(x) && x.type === "image"))) throw new Figurfeil(FIGURTEKST.f8(her));
        if (k === "bind" && erObjekt(x)) {
          if (har(x, "element")) throw new Figurfeil(FIGURTEKST.f9(`${her}.element`));
          if (har(x, "input") && !(typeof x.input === "string" && LOVLIGE_INPUT.has(x.input))) throw new Figurfeil(FIGURTEKST.f9(`${her}.input`));
        }
        if ((k === "width" || k === "height") && typeof x === "number" && x > FIGURGRENSER.maal) throw new Figurfeil(FIGURTEKST.f12Maal);
        // Dataene (radene) sjekkes ikke for adresser: en kolonne med nettadresser er vanlig, og den kan bare vises som
        // tekst, fordi url, href og image er avvist.
        if (k === "values" && nokkel === "data") {
          radliste(x);
          continue;
        }
        if (k === "datasets" && sted === "") {
          if (erObjekt(x)) for (const d of Object.values(x)) radliste(d);
          continue;
        }
        if (k === "sequence" && nokkel === "data") {
          const n = sekvenslengde(x);
          if (n > FIGURGRENSER.rader) throw new Figurfeil(FIGURTEKST.f11(n));
          rader += n;
        }
        if (RUTEOPERATORER.has(k) && Array.isArray(x)) ruter += x.length;
        if (k === "repeat") {
          if (Array.isArray(x)) ruter += x.length;
          else if (erObjekt(x)) {
            const lengde = (a: unknown) => (Array.isArray(a) ? Math.max(1, a.length) : 1);
            ruter += lengde(x.row) * lengde(x.column) * lengde(x.layer);
          }
        }
        if (k === "$schema" && sted === "") continue;
        gaa(x, her, k);
      }
      return;
    }
    // url( (også med CSS-escape, «u\72l(») kan hente noe når fargen havner i en SVG.
    if (typeof v === "string" && (FORBUDTE_STARTER.test(v.trimStart()) || (v.includes("(") && /url\s*\(/i.test(dekodCss(v))))) {
      throw new Figurfeil(FIGURTEKST.f10(sted || "spesifikasjonen"));
    }
  };
  gaa(spes, "", "");
  ruter += fasetter(spes);
  if (rader > FIGURGRENSER.rader) throw new Figurfeil(FIGURTEKST.f11(rader));
  if (kolonner > FIGURGRENSER.kolonner || rader * kolonner > FIGURGRENSER.celler) throw new Figurfeil(FIGURTEKST.f26(kolonner, rader));
  if (ruter > FIGURGRENSER.ruter) throw new Figurfeil(FIGURTEKST.f12Ruter);
  if (harUavhengigY(spes)) advarsler.push(FIGURTEKST.v3);
  spes.$schema = SKJEMA_V6;
  return { spes: kopi(spes), advarsler };
}

/** Antall ruter fra fasetter: antall ulike verdier i feltene for rad og kolonne, i dataene på øverste nivå. */
function fasetter(spes: Record<string, unknown>): number {
  const verdier = erObjekt(spes.data) && Array.isArray(spes.data.values) ? (spes.data.values as unknown[]) : [];
  const ulike = (def: unknown): number => {
    const felt = erObjekt(def) && typeof def.field === "string" ? def.field : null;
    if (!felt) return 1;
    const sett = new Set<unknown>();
    for (const r of verdier) if (erObjekt(r) && har(r, felt)) sett.add(r[felt]);
    return Math.max(1, sett.size);
  };
  let n = 0;
  if (har(spes, "facet")) {
    const f = spes.facet;
    if (erObjekt(f) && (har(f, "row") || har(f, "column"))) n += ulike(f.row) * ulike(f.column);
    else n += ulike(f);
  }
  const enc = erObjekt(spes.encoding) ? spes.encoding : null;
  if (enc && (har(enc, "facet") || har(enc, "row") || har(enc, "column"))) n += ulike(enc.facet) * ulike(enc.row) * ulike(enc.column);
  return n;
}

function harUavhengigY(spes: Record<string, unknown>): boolean {
  const r = spes.resolve;
  return erObjekt(r) && erObjekt(r.scale) && r.scale.y === "independent";
}

/* ---------- Kolonner og felt ---------- */

/** Transformasjonene som lager nye felt (`as`), og feltene de lager uten `as`. */
const LAGER_FELT = ["fold", "pivot", "aggregate", "window", "joinaggregate", "calculate", "bin", "timeUnit", "density", "regression", "loess", "quantile", "lookup", "stack", "impute", "flatten", "extent"];

/**
 * Felt som brukes i en full spesifikasjon (`field` i koding og transformasjoner), og felt transformasjonene lager.
 * Brukes til `f1`: et felt som verken finnes i dataene eller lages av en transformasjon.
 */
export function feltIBruk(spes: unknown): { brukt: Set<string>; laget: Set<string>; harTransform: boolean } {
  const brukt = new Set<string>();
  const laget = new Set<string>();
  let harTransform = false;
  const leggTilAs = (as: unknown) => {
    if (typeof as === "string") laget.add(as);
    else if (Array.isArray(as)) for (const a of as) if (typeof a === "string") laget.add(a);
  };
  const gaa = (v: unknown, nokkel: string) => {
    if (Array.isArray(v)) return v.forEach((x) => gaa(x, nokkel));
    if (!erObjekt(v)) return;
    if (nokkel === "transform") {
      harTransform = true;
      for (const k of Object.keys(v)) if (LAGER_FELT.includes(k)) laget.add(typeof v[k] === "string" ? (v[k] as string) : k);
      leggTilAs(v.as);
      if (Array.isArray(v.aggregate)) for (const a of v.aggregate) if (erObjekt(a)) leggTilAs(a.as);
      if (Array.isArray(v.window)) for (const a of v.window) if (erObjekt(a)) leggTilAs(a.as);
      if (Array.isArray(v.joinaggregate)) for (const a of v.joinaggregate) if (erObjekt(a)) leggTilAs(a.as);
      if (typeof v.pivot === "string") harTransform = true;
      // fold uten «as» gir «key» og «value».
      if (Array.isArray(v.fold) && !v.as) ["key", "value"].forEach((f) => laget.add(f));
    }
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (k === "values" && nokkel === "data") continue;
      if (k === "datasets") continue;
      if (k === "field" && typeof x === "string" && nokkel !== "transform") brukt.add(x.split(/(?<!\\)\./)[0]!.replace(/\\(.)/g, "$1"));
      gaa(x, k === "transform" ? "transform" : k);
    }
  };
  gaa(spes, "");
  return { brukt, laget, harTransform };
}

/* ---------- Parametre (menyene) ---------- */

export interface Menyparameter {
  name: string;
  input: "select" | "radio" | "range" | "checkbox";
  options?: unknown[];
  min?: number;
  max?: number;
  navn?: string;
}

/** Parameteren som meny, eller null når den ikke har `bind` med et skjemaelement Leiv lager. */
function somMeny(p: unknown): Menyparameter | null {
  if (!erObjekt(p) || typeof p.name !== "string" || !erObjekt(p.bind)) return null;
  const b = p.bind;
  if (typeof b.input !== "string" || !LOVLIGE_INPUT.has(b.input)) return null;
  return {
    name: p.name,
    input: b.input as Menyparameter["input"],
    ...(Array.isArray(b.options) ? { options: b.options } : {}),
    ...(typeof b.min === "number" ? { min: b.min } : {}),
    ...(typeof b.max === "number" ? { max: b.max } : {}),
    ...(typeof b.name === "string" ? { navn: b.name } : {}),
  };
}

/** Parametrene med `bind` i en vasket spesifikasjon (på øverste nivå og i lag). */
export function menyparametre(spes: unknown): Menyparameter[] {
  const ut: Menyparameter[] = [];
  const fra = (liste: unknown) => {
    if (!Array.isArray(liste)) return;
    for (const p of liste) {
      const m = somMeny(p);
      if (m) ut.push(m);
    }
  };
  if (erObjekt(spes)) {
    fra(spes.params);
    if (Array.isArray(spes.layer)) for (const l of spes.layer) if (erObjekt(l)) fra(l.params);
  }
  return ut;
}

/** Navnet på menyen i advarsler: etiketten uten «:» på slutten, ellers navnet på parameteren. */
export const menyetikett = (p: Menyparameter) => (p.navn ?? "").replace(/[:\s]+$/, "").trim() || p.name;

export interface Parameterfiltre {
  /** Parametre uten meny som et filter bruker (som `{"name": "år", "value": 2021}` med `datum.år == år`). */
  parametre: string[];
  /** Parametre med meny (`bind`) som et filter bruker. */
  menyer: Menyparameter[];
  /** Om spesifikasjonen har et filter eller et utvalg (`filter` eller `sample`) i en transformasjon. */
  harFilter: boolean;
}

/** Nøklene der en tekst i et filter er et uttrykk: filteret selv («»), `expr`, `signal` og de logiske operatorene. */
const UTTRYKKSNOKLER = new Set(["", "expr", "signal", "and", "or", "not"]);

/** Tekst i anførselstegn i et uttrykk («'år'» i `datum['år']`), som ikke er en parameter. */
const STRENGER = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g;

/**
 * Parametrene som filtrerer dataene: `filter` i en transformasjon (hvor som helst i spesifikasjonen) som bruker
 * parameteren med `{"param": navn}`, eller med navnet i et uttrykk (ikke etter et punktum, som i `datum.navn`).
 */
export function parameterfiltre(spes: unknown): Parameterfiltre {
  const alle = new Map<string, Menyparameter | null>();
  const filtre: unknown[] = [];
  let harFilter = false;
  const stakk: [unknown, string][] = [[spes, ""]];
  while (stakk.length) {
    const [v, nokkel] = stakk.pop()!;
    if (Array.isArray(v)) {
      if (nokkel === "params") for (const p of v) if (erObjekt(p) && typeof p.name === "string" && !alle.has(p.name)) alle.set(p.name, somMeny(p));
      if (nokkel === "transform") {
        for (const t of v) {
          if (!erObjekt(t)) continue;
          if (har(t, "filter")) filtre.push(t.filter);
          if (har(t, "filter") || har(t, "sample")) harFilter = true;
        }
      }
      for (const x of v) stakk.push([x, nokkel]);
      continue;
    }
    if (!erObjekt(v)) continue;
    for (const k of Object.keys(v)) {
      if ((k === "values" && nokkel === "data") || (k === "datasets" && nokkel === "")) continue;
      stakk.push([v[k], k]);
    }
  }
  const brukt = new Set<string>();
  const navn = [...alle.keys()];
  const iUttrykk = (uttrykk: string) => {
    const uten = uttrykk.replace(STRENGER, "''");
    for (const n of navn) {
      const s = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?<![\\w$.])${s}(?![\\w$])`, "u").test(uten)) brukt.add(n);
    }
  };
  const gaa = (f: unknown, nokkel: string): void => {
    if (typeof f === "string") {
      if (nokkel === "param") {
        if (alle.has(f)) brukt.add(f);
      } else if (UTTRYKKSNOKLER.has(nokkel)) iUttrykk(f);
      return;
    }
    if (Array.isArray(f)) return f.forEach((x) => gaa(x, nokkel));
    if (erObjekt(f)) for (const k of Object.keys(f)) gaa(f[k], k);
  };
  for (const f of filtre) gaa(f, "");
  const parametre: string[] = [];
  const menyer: Menyparameter[] = [];
  for (const n of brukt) {
    const m = alle.get(n);
    if (m) menyer.push(m);
    else parametre.push(n);
  }
  return { parametre, menyer, harFilter };
}

/**
 * Kontrollerer verdiene i menyene mot spesifikasjonen: bare parametre med `bind`, og bare verdier som står i
 * `options`, ligger mellom `min` og `max`, eller er true/false. Andre ignoreres. Gir et nytt kart uten prototype.
 */
export function kontrollerParametre(spes: unknown, inn: unknown): Map<string, string | number | boolean | null> {
  const ut = new Map<string, string | number | boolean | null>();
  if (!erObjekt(inn)) return ut;
  for (const p of menyparametre(spes)) {
    if (!har(inn, p.name)) continue;
    const v = inn[p.name];
    if (p.input === "checkbox") {
      if (typeof v === "boolean") ut.set(p.name, v);
    } else if (p.input === "range") {
      if (typeof v === "number" && Number.isFinite(v) && (p.min === undefined || v >= p.min) && (p.max === undefined || v <= p.max)) ut.set(p.name, v);
    } else if (p.options?.some((o) => o === v) && (v === null || ["string", "number", "boolean"].includes(typeof v))) {
      ut.set(p.name, v as string | number | boolean | null);
    }
  }
  return ut;
}

/** Teksten under tittelen i eksporten når menyene har andre verdier enn startverdien («Mål: Årlig vekst (%)»). */
export function menytekst(spes: unknown, verdier: Map<string, string | number | boolean | null>): string {
  const deler: string[] = [];
  for (const p of menyparametre(spes)) {
    if (!verdier.has(p.name)) continue;
    const etikett = (p.navn ?? p.name).replace(/[:\s]+$/, "");
    const v = verdier.get(p.name);
    deler.push(`${etikett}: ${typeof v === "number" ? tallTekst(v) : String(v)}`);
  }
  return deler.join(" · ");
}

/** Parameterverdier som et vanlig objekt (til JSON). */
export function parametreTilObjekt(m: Map<string, string | number | boolean | null>): Parameterverdier {
  const ut: Parameterverdier = {};
  for (const [k, v] of m) Object.defineProperty(ut, k, { value: v, enumerable: true, writable: true, configurable: true });
  return ut;
}

/* ---------- Titler og tall på aksene ---------- */

const AKSEKANALER = new Set(["x", "y"]);
const FORKLARINGSKANALER = new Set(["color", "fill", "stroke", "shape", "size", "opacity", "fillOpacity", "strokeOpacity", "strokeWidth", "strokeDash", "angle"]);
const OVERSKRIFTSKANALER = new Set(["row", "column", "facet"]);

type Tittelrolle = "akse" | "forklaring" | "overskrift";
const rolle = (kanal: string): Tittelrolle => (AKSEKANALER.has(kanal) ? "akse" : OVERSKRIFTSKANALER.has(kanal) ? "overskrift" : "forklaring");

export interface Kanalfelt {
  kanal: string;
  /** Feltet (kolonnen), uten skråstrekene foran punktum og klammer. */
  felt: string;
  /** Stedet i spesifikasjonen («encoding.y», «facet»). */
  sti: string;
  /**
   * Om aksen, forklaringen eller overskriften viser feltnavnet som tittel: ingen `title` på kanalen eller i `axis`,
   * `legend` eller `header`, og de er ikke slått av (null). I enkel form er `title` lik feltnavnet også feltnavnet.
   */
  feltnavnSomTittel: boolean;
}

/** Feltene i kodingene til en Vega-Lite-spesifikasjon (også i lag, fasetter og sammensatte figurer). */
export function kanalfelt(spes: unknown, enkel = false): Kanalfelt[] {
  const ut: Kanalfelt[] = [];
  const def = (kanal: string, d: unknown, sti: string) => {
    if (!erObjekt(d) || typeof d.field !== "string" || !d.field) return;
    const under = OVERSKRIFTSKANALER.has(kanal) ? d.header : AKSEKANALER.has(kanal) ? d.axis : d.legend;
    const satt = (har(d, "title") && !(enkel && d.title === d.field)) || (erObjekt(under) && har(under, "title"));
    ut.push({ kanal, felt: d.field.replace(/\\(.)/g, "$1"), sti, feltnavnSomTittel: under !== null && !satt });
  };
  const stakk: unknown[] = [spes];
  while (stakk.length) {
    const v = stakk.pop();
    if (Array.isArray(v)) {
      stakk.push(...v);
      continue;
    }
    if (!erObjekt(v)) continue;
    const enc = v.encoding;
    if (erObjekt(enc)) {
      for (const k of Object.keys(enc)) if (AKSEKANALER.has(k) || FORKLARINGSKANALER.has(k) || OVERSKRIFTSKANALER.has(k)) def(k, enc[k], `encoding.${k}`);
    }
    const f = v.facet;
    if (erObjekt(f) && har(v, "spec")) {
      if (har(f, "row") || har(f, "column")) {
        def("row", f.row, "facet.row");
        def("column", f.column, "facet.column");
      } else def("facet", f, "facet");
    }
    for (const k of ["layer", "spec", "concat", "hconcat", "vconcat"]) if (har(v, k)) stakk.push(v[k]);
  }
  return ut;
}

/**
 * Om en tittel ser ut som et rått kolonnenavn: den har understrek, eller den er lang, uten mellomrom og med
 * camelCase («bnpFastlandMill»). Vanlige ord som «år», «kommune», «verdi» og «arbeidsledighet» er ikke rå.
 */
export function rattFeltnavn(felt: string): boolean {
  if (felt.includes("_")) return true;
  return felt.length >= 6 && !/\s/.test(felt) && /\p{Ll}\p{Lu}/u.test(felt);
}

/** Et forslag til tittel fra et kolonnenavn: understrek og camelCase blir mellomrom («BNP_mill_kr» blir «BNP mill kr»). */
export function tittelforslag(felt: string): string {
  const s = felt
    .replace(/(\p{Ll})(\p{Lu})(?=\p{Ll})/gu, (_, a: string, b: string) => `${a} ${b.toLocaleLowerCase("nb")}`)
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s[0]!.toLocaleUpperCase("nb") + s.slice(1) : felt;
}

/** Ordene i en tittel eller et kolonnenavn, med små bokstaver (understrek og camelCase skiller ord). */
const ord = (s: string) => s.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLocaleLowerCase("nb").split(/[^\p{L}]+/u);
const MILLIONER = new Set(["mill", "millioner", "million", "mnok", "mln"]);
const MILLIARDER = new Set(["mrd", "milliarder", "milliard", "mrdnok"]);
const nevner = (s: string, sett: Set<string>) => ord(s).some((w) => sett.has(w));

/** Tallene på en akse regnes som store fra og med dette (med millioner som enhet er det 100 milliarder). */
const STORE_TALL = 100_000;

/** En tittel som vises i figuren (fra scenegrafen i tegn.ts). */
export interface VistTittel {
  rolle: Tittelrolle;
  /** Aksen (x eller y), når den kan leses av navnet på skalaen. */
  kanal?: "x" | "y";
  /** Teksten i tittelen, tom når aksen ikke har tittel. */
  tekst: string;
  /** Det største tallet (absoluttverdi) blant etikettene på aksen som vises med minst seks sifre («4 100 000»). */
  storst?: number;
}

const HVA: Record<Tittelrolle, (kanal: string) => string> = {
  akse: (k) => `Tittelen på ${k}-aksen`,
  forklaring: () => "Tittelen på forklaringen",
  overskrift: () => "Overskriften over rutene",
};

/**
 * Advarslene om akser som er vanskelige å lese, `FIGURTEKST.v13` og `v14`:
 *
 * - `v13`: en tittel som vises, er et rått kolonnenavn (se `rattFeltnavn`), fordi kanalen ikke har `title`. Høyst tre.
 * - `v14`: etikettene på en akse har store tall (minst 100 000), og tittelen eller feltet sier millioner, men tittelen
 *   nevner ikke milliarder.
 *
 * Bare titler som faktisk vises i figuren (`vist`), teller. En kanal med `title` (også `title: null`) gir ingen `v13`.
 */
export function aksevarsler(spes: unknown, vist: VistTittel[], enkel = false): string[] {
  const felt = kanalfelt(spes, enkel);
  const ut: string[] = [];
  const sett = new Set<string>();
  for (const f of felt) {
    if (!f.feltnavnSomTittel || !rattFeltnavn(f.felt)) continue;
    const r = rolle(f.kanal);
    const nokkel = `${r}:${f.kanal}:${f.felt}`;
    if (sett.has(nokkel) || !vist.some((t) => t.rolle === r && t.tekst.includes(f.felt))) continue;
    sett.add(nokkel);
    const hva = HVA[r](f.kanal);
    ut.push(enkel ? FIGURTEKST.v13Enkel(hva, f.felt, tittelforslag(f.felt)) : FIGURTEKST.v13(hva, f.felt, tittelforslag(f.felt), f.sti, r === "akse"));
    if (ut.length >= 3) break;
  }
  const akser = new Set<string>();
  for (const t of vist) {
    if (t.rolle !== "akse" || t.storst === undefined || t.storst < STORE_TALL || nevner(t.tekst, MILLIARDER)) continue;
    // Bare feltene som hører til denne aksen: navnet står i tittelen, eller aksen har ingen tittel og kanalen bare ett felt.
    // Ellers kunne et felt fra en annen delfigur (hconcat, vconcat) gi advarsel om feil akse.
    const kanalens = felt.filter((f) => t.kanal !== undefined && f.kanal === t.kanal).map((f) => f.felt);
    const iTittelen = kanalens.filter((f) => t.tekst.includes(f));
    const feltene = iTittelen.length ? iTittelen : !t.tekst.trim() && new Set(kanalens).size === 1 ? kanalens : [];
    if (!nevner(t.tekst, MILLIONER) && !feltene.some((f) => nevner(f, MILLIONER))) continue;
    const akse = t.kanal ? `${t.kanal}-aksen` : "aksen";
    if (akser.has(akse)) continue;
    akser.add(akse);
    ut.push(FIGURTEKST.v14(akse, t.storst));
  }
  return ut;
}

/* ---------- Enkel form ---------- */

export const TYPENAVN: Record<Figurtype, string> = {
  linje: "Linje",
  stolpe: "Stolper",
  liggende_stolpe: "Liggende stolper",
  punkt: "Punkter",
  areal: "Areal",
  kake: "Kake",
  histogram: "Histogram",
};
export const TELLING: Record<Figurtype, string> = {
  linje: "punkter",
  punkt: "punkter",
  areal: "punkter",
  stolpe: "stolper",
  liggende_stolpe: "stolper",
  histogram: "stolper",
  kake: "deler",
};
const OPERASJONER: Record<Sammendragstype, string> = { sum: "sum", snitt: "mean", median: "median", antall: "count", min: "min", maks: "max" };

export type Rad = Record<string, string | number | boolean | null>;

export interface Tabelldata {
  /** Navnet på kilden i feilmeldinger («data/bnp.csv» eller «dataene i kallet»). */
  kilde: string;
  kolonner: Kolonnesammendrag[];
  rader: Rad[];
  /** Antall desimaler per tallkolonne (for verktøytips og svartekst). */
  desimaler?: Record<string, number>;
}

export interface EnkelResultat {
  spes: Record<string, unknown>;
  advarsler: string[];
  /** Til svarteksten. */
  linje: string;
  antall: number;
}

/** Uttrykk for en tekst i Vegas uttrykksspråk («"mål"»), uten linjeskift som parseren ikke tåler. */
function strengUttrykk(s: string): string {
  return JSON.stringify(s).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const stor = (s: string) => (s ? s[0]!.toLocaleUpperCase("nb") + s.slice(1) : s);

/** Ulike verdier i en kolonne, i rekkefølgen fra filen. */
function ulikeVerdier(rader: Rad[], kolonne: string): (string | number | boolean)[] {
  const sett = new Set<string | number | boolean>();
  for (const r of rader) {
    const v = Object.hasOwn(r, kolonne) ? r[kolonne] : null;
    if (v !== null && v !== undefined && v !== "") sett.add(v);
  }
  return [...sett];
}

/** Tallformatet til en kolonne i verktøytips og kategorier («,.1f» for én desimal). */
function format(data: Tabelldata, kolonne: string): string {
  const d = data.desimaler && Object.hasOwn(data.desimaler, kolonne) ? data.desimaler[kolonne]! : 0;
  return `,.${Math.max(0, Math.min(4, d))}f`;
}

/**
 * Det minste steget mellom tallene på en akse: presisjonen i dataene (0,1 for én desimal). Formatet velger Vega etter
 * steget. Med et fast format fra dataene ble aksen «12,7 12,7 12,8 12,8».
 */
function steg(data: Tabelldata, kolonne: string): number {
  const d = data.desimaler && Object.hasOwn(data.desimaler, kolonne) ? data.desimaler[kolonne]! : 0;
  return 10 ** -Math.max(0, Math.min(4, d));
}

/** Om spennet i y er under 10 % av nivået i en av seriene (ett menyvalg eller alle radene). */
function liteSpenn(rader: Rad[], y: string, meny: string | undefined): boolean {
  const spenn = new Map<unknown, { min: number; maks: number }>();
  for (const r of rader) {
    const v = Object.hasOwn(r, y) ? r[y] : null;
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const g = meny && Object.hasOwn(r, meny) ? r[meny] : null;
    const s = spenn.get(g);
    if (!s) spenn.set(g, { min: v, maks: v });
    else {
      s.min = Math.min(s.min, v);
      s.maks = Math.max(s.maks, v);
    }
  }
  for (const { min, maks } of spenn.values()) {
    const niva = Math.max(Math.abs(min), Math.abs(maks));
    if (niva > 0 && min * maks > 0 && (maks - min) / niva < 0.1) return true;
  }
  return false;
}

/**
 * Etikettene på x for stolper med kategorier: vannrette når de får plass, ellers skrå (−40°) og avkortet. Med
 * «parity» forsvant annenhver kategori i et smalt panel. `width` er bredden på plottet i Vega.
 */
function kategorietiketter(navn: string[]): Record<string, unknown> {
  const n = Math.max(1, navn.length);
  // To naboetiketter deler plassen mellom stolpene: det største snittet av to naboer (anslått 6,5 px per tegn).
  const bredder = navn.map((s) => Math.min(140, s.length * 6.5));
  let behov = bredder.length === 1 ? bredder[0]! : 0;
  for (let i = 1; i < bredder.length; i++) behov = Math.max(behov, (bredder[i - 1]! + bredder[i]!) / 2);
  const plass = `width / ${n} >= ${Math.ceil(behov) + 8}`;
  return {
    labelAngle: { expr: `${plass} ? 0 : -40` },
    labelAlign: { expr: `${plass} ? 'center' : 'right'` },
    labelBaseline: "top",
    labelLimit: 140,
    // Skrå etiketter overlapper ikke før de står tettere enn 16 px. Da vises annenhver.
    labelOverlap: { expr: `width / ${n} < 16 ? 'parity' : false` },
  };
}

/** Spenn i en kolonne til svarteksten: «(2014–2025)», «(-3,0–3 177,6)» eller «(6 verdier)». */
function spenn(data: Tabelldata, rader: Rad[], kolonne: string, type: string): string {
  const verdier = rader.map((r) => (Object.hasOwn(r, kolonne) ? r[kolonne] : null)).filter((v) => v !== null && v !== "");
  if (!verdier.length) return "";
  if (type === "tall") {
    const tall = verdier.filter((v): v is number => typeof v === "number");
    if (!tall.length) return "";
    const d = data.desimaler && Object.hasOwn(data.desimaler, kolonne) ? data.desimaler[kolonne] : undefined;
    return ` (${tallTekst(Math.min(...tall), d)}–${tallTekst(Math.max(...tall), d)})`;
  }
  if (type === "arstall") {
    const tall = verdier.map(Number).filter(Number.isFinite);
    return tall.length ? ` (${Math.min(...tall)}–${Math.max(...tall)})` : "";
  }
  if (type === "dato") {
    const sortert = verdier.map(String).sort();
    const norsk = (iso: string) => iso.replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, "$3.$2.$1");
    return ` (${norsk(sortert[0]!)}–${norsk(sortert[sortert.length - 1]!)})`;
  }
  return ` (${tallTekst(new Set(verdier.map(String)).size)} verdier)`;
}

/**
 * Gjør enkel form om til en Vega-Lite-spesifikasjon. Kaster `Figurfeil` for kolonner som ikke finnes (`f1`),
 * felt som mangler (`f4`), y uten tall (`f21`) og menyer med for mange valg (`f25`). Samme funksjon brukes av `lag_figur` og
 * «Lag figur» i panelet.
 */
export function enkelFigur(e: EnkelFigur, data: Tabelldata): EnkelResultat {
  const type = e.type;
  if (!Object.hasOwn(TYPENAVN, type)) throw new Figurfeil(FIGURTEKST.f3);
  const navn = TYPENAVN[type];
  const kolonnenavn = data.kolonner.map((k) => k.navn);
  const kol = (k: string | undefined): Kolonnesammendrag | undefined => {
    if (k === undefined || k === "") return undefined;
    const funnet = data.kolonner.find((c) => c.navn === k);
    if (!funnet) throw new Figurfeil(FIGURTEKST.f1(k, data.kilde, kolonnenavn));
    return funnet;
  };
  const antallSomY = e.sammendrag === "antall";
  // Kontroller feltene typen trenger (`f4`).
  if (type === "histogram") {
    if (!e.x) throw new Figurfeil(FIGURTEKST.f4(navn, "x"));
  } else if (type === "kake") {
    if ((!e.y && !antallSomY) || !e.farge) throw new Figurfeil(FIGURTEKST.f4(navn, "y og farge"));
  } else if (!e.x || (!e.y && !antallSomY)) {
    throw new Figurfeil(FIGURTEKST.f4(navn, "x og y"));
  }
  const x = kol(type === "kake" ? undefined : e.x);
  const y = antallSomY ? undefined : kol(e.y);
  const farge = kol(e.farge);
  const meny = kol(e.meny);
  if (y && y.type !== "tall" && type !== "histogram") throw new Figurfeil(FIGURTEKST.f21(y.navn));
  if (type === "histogram" && x && x.type !== "tall" && x.type !== "arstall") throw new Figurfeil(FIGURTEKST.f21(x.navn));

  const advarsler: string[] = [];
  let rader = data.rader;
  // Rader uten verdi for x eller y utelates (`v1`).
  for (const k of [x, y].filter(Boolean) as Kolonnesammendrag[]) {
    const for_ = rader.length;
    rader = rader.filter((r) => Object.hasOwn(r, k.navn) && r[k.navn] !== null && r[k.navn] !== "");
    if (rader.length < for_) advarsler.push(FIGURTEKST.v1(for_ - rader.length, k.navn));
  }

  // Menyen: én parameter med valgene i rekkefølgen fra filen.
  const params: unknown[] = [];
  const transform: unknown[] = [];
  let menyvalg: (string | number | boolean)[] = [];
  if (meny) {
    menyvalg = ulikeVerdier(rader, meny.navn);
    if (menyvalg.length > FIGURGRENSER.menyvalg) throw new Figurfeil(FIGURTEKST.f25(meny.navn, menyvalg.length));
    params.push({ name: "meny", value: menyvalg[0] ?? null, bind: { input: "select", options: menyvalg, name: `${stor(meny.navn)}: ` } });
    transform.push({ filter: `datum[${strengUttrykk(meny.navn)}] === meny` });
  }

  // Sammendrag: eksplisitt, eller snitt når x har flere rader per verdi (`v5`).
  const nokler = [x?.navn, farge?.navn, meny?.navn].filter((k): k is string => Boolean(k));
  const unikeNokler = new Set(rader.map((r) => JSON.stringify(nokler.map((k) => (Object.hasOwn(r, k) ? r[k] : null)))));
  const dubletter = rader.length - unikeNokler.size;
  let sammendrag = e.sammendrag;
  const kanSlaSammen = type === "stolpe" || type === "liggende_stolpe" || ((type === "linje" || type === "areal") && !farge);
  if (!sammendrag && dubletter > 0 && kanSlaSammen) {
    sammendrag = "snitt";
    advarsler.push(FIGURTEKST.v5(dubletter));
  }
  if (!sammendrag && dubletter > 0 && (type === "linje" || type === "areal" || type === "kake")) sammendrag = "snitt";

  let yFelt = y?.navn ?? "Antall";
  let antall = rader.length;
  if (sammendrag && type !== "histogram") {
    const gruppe = [...nokler];
    const op = OPERASJONER[sammendrag];
    const as = sammendrag === "antall" ? "Antall" : y!.navn;
    transform.push({ aggregate: [sammendrag === "antall" ? { op: "count", as } : { op, field: y!.navn, as }], groupby: gruppe });
    yFelt = as;
    antall = unikeNokler.size;
  }

  // Typen til x: årstall som ordinal (2014 blir aldri «2 014»), dato som tid, tall som kvantitativ.
  const xType = (k: Kolonnesammendrag, kategori: boolean) =>
    k.type === "arstall" ? "ordinal" : k.type === "dato" ? "temporal" : k.type === "tall" ? (kategori ? "ordinal" : "quantitative") : "nominal";
  // Formatet fra dataene bare i verktøytips og kategorier. Tallaksene får det minste steget.
  const akse = (k: Kolonnesammendrag, kategori = false) =>
    k.type === "dato" ? { format: "%d.%m.%Y" } : k.type === "tall" ? (kategori ? { format: format(data, k.navn) } : { tickMinStep: steg(data, k.navn) }) : {};
  const yFormat = y ? format(data, y.navn) : ",d";
  const yAkse = { tickMinStep: y ? steg(data, y.navn) : 1 };
  const yTittel = meny ? null : yFelt;
  const fargedomene = farge ? ulikeVerdier(data.rader, farge.navn) : [];
  const fargeKoding = farge ? { field: farge.navn, type: "nominal", title: null, scale: { domain: fargedomene } } : undefined;
  const tips = (felt: { field: string; title: string; type?: string; format?: string }[]) => felt.map((f) => ({ type: "nominal", ...f }));
  const xTips = x ? { field: x.navn, title: x.navn, type: x.type === "dato" ? "temporal" : x.type === "tall" ? "quantitative" : "nominal", ...(x.type === "dato" ? { format: "%d.%m.%Y" } : x.type === "tall" ? { format: format(data, x.navn) } : {}) } : undefined;
  const yTips = { field: yFelt, title: yFelt, type: "quantitative", format: yFormat };
  const fTips = farge ? { field: farge.navn, title: farge.navn } : undefined;

  let kropp: Record<string, unknown>;
  if (type === "linje" || type === "areal") {
    const xEnc = { field: x!.navn, type: xType(x!, false), title: null, axis: akse(x!) };
    // En linje starter på null når spennet er lite i forhold til nivået, så små svingninger ikke ser store ut.
    const fraNull = type !== "linje" || (y !== undefined && liteSpenn(rader, y.navn, meny?.navn));
    const yEnc = { field: yFelt, type: "quantitative", title: yTittel, axis: yAkse, ...(fraNull ? {} : { scale: { zero: false } }), ...(type === "areal" && farge ? { stack: "zero" } : {}) };
    const hovedmerke = type === "linje" ? { type: "line" } : { type: "area", opacity: farge ? 0.85 : 0.75, line: !farge };
    const serier = farge
      ? {
          transform: [{ pivot: farge.navn, value: yFelt, groupby: [x!.navn] }],
          tooltip: [xTips!, ...fargedomene.map((v) => ({ field: String(v), title: String(v), type: "quantitative", format: yFormat }))],
        }
      : { transform: [], tooltip: tips([xTips!, yTips]) };
    kropp = {
      encoding: { x: xEnc },
      layer: [
        {
          encoding: { y: yEnc, ...(fargeKoding ? { color: fargeKoding } : {}) },
          layer: [
            { mark: hovedmerke },
            { transform: [{ filter: { param: "peker", empty: false } }], mark: { type: "point", size: 64, filled: true } },
          ],
        },
        {
          transform: serier.transform,
          mark: { type: "rule", strokeWidth: 1 },
          encoding: {
            opacity: { condition: { value: 0.5, param: "peker", empty: false }, value: 0 },
            tooltip: serier.tooltip,
          },
          params: [{ name: "peker", select: { type: "point", fields: [x!.navn], nearest: true, on: "pointerover", clear: "pointerout" } }],
        },
      ],
    };
  } else if (type === "stolpe") {
    kropp = {
      mark: { type: "bar", tooltip: true },
      encoding: {
        x: { field: x!.navn, type: xType(x!, true), title: null, sort: null, axis: x!.type === "tekst" ? kategorietiketter(ulikeVerdier(rader, x!.navn).map(String)) : akse(x!, true) },
        y: { field: yFelt, type: "quantitative", title: yTittel, axis: yAkse },
        ...(fargeKoding ? { color: fargeKoding, xOffset: { field: farge!.navn, type: "nominal", scale: { domain: fargedomene } } } : {}),
        tooltip: tips([xTips!, ...(fTips ? [fTips] : []), yTips]),
      },
    };
  } else if (type === "liggende_stolpe") {
    kropp = {
      mark: { type: "bar", tooltip: true },
      encoding: {
        y: { field: x!.navn, type: xType(x!, true) === "quantitative" ? "ordinal" : xType(x!, true), title: null, sort: "-x" },
        x: { field: yFelt, type: "quantitative", title: yTittel, axis: { ...yAkse, grid: true } },
        ...(fargeKoding ? { color: fargeKoding, yOffset: { field: farge!.navn, type: "nominal", scale: { domain: fargedomene } } } : {}),
        tooltip: tips([xTips!, ...(fTips ? [fTips] : []), yTips]),
      },
    };
  } else if (type === "punkt") {
    kropp = {
      mark: { type: "point", filled: true, size: 64, tooltip: true },
      encoding: {
        x: { field: x!.navn, type: x!.type === "tall" ? "quantitative" : xType(x!, false), title: x!.navn, axis: akse(x!), ...(x!.type === "tall" ? { scale: { zero: false } } : {}) },
        y: { field: yFelt, type: "quantitative", title: yFelt, axis: yAkse, scale: { zero: false } },
        ...(fargeKoding ? { color: fargeKoding } : {}),
        tooltip: tips([xTips!, ...(fTips ? [fTips] : []), yTips]),
      },
    };
  } else if (type === "kake") {
    kropp = {
      mark: { type: "arc", tooltip: true },
      encoding: {
        theta: { field: yFelt, type: "quantitative", stack: true },
        color: fargeKoding,
        tooltip: tips([fTips!, yTips]),
      },
    };
    const deler = new Set(rader.map((r) => String(Object.hasOwn(r, farge!.navn) ? r[farge!.navn] : ""))).size;
    if (deler > 6) advarsler.push(FIGURTEKST.v4);
    antall = deler;
  } else {
    // Histogram: x i intervaller, antall på y.
    kropp = {
      mark: { type: "bar", tooltip: true },
      encoding: {
        x: { field: x!.navn, type: "quantitative", bin: { maxbins: 20 }, title: x!.navn, axis: { format: format(data, x!.navn) } },
        y: { aggregate: "count", type: "quantitative", title: "Antall" },
        tooltip: [
          { field: x!.navn, bin: { maxbins: 20 }, type: "quantitative", title: x!.navn, format: format(data, x!.navn) },
          { aggregate: "count", type: "quantitative", title: "Antall" },
        ],
      },
    };
    antall = histogramstolper(rader, x!.navn);
  }

  const grupper = farge ? fargedomene.length : 0;
  if (farge && ((type === "punkt" && grupper > 3) || grupper > 8)) advarsler.push(FIGURTEKST.v6);

  const spes: Record<string, unknown> = {
    $schema: SKJEMA_V6,
    data: { values: rader },
    ...(params.length ? { params } : {}),
    ...(transform.length ? { transform } : {}),
    ...kropp,
  };
  // Linjen i svarteksten: «Linje med 23 punkter: x = år (2014–2025), y = verdi (-3,0–3 177,6), meny for mål (2 valg).»
  const deler: string[] = [];
  if (x) deler.push(`x = ${x.navn}${spenn(data, rader, x.navn, x.type)}`);
  if (type !== "histogram") deler.push(`y = ${y ? `${y.navn}${spenn(data, rader, y.navn, y.type)}` : "antall"}`);
  let linje = `${navn} med ${tallTekst(antall)} ${TELLING[type]}: ${deler.join(", ")}`;
  if (farge) linje += `, farge = ${farge.navn} (${tallTekst(grupper)} grupper)`;
  if (meny) linje += `, meny for ${meny.navn} (${tallTekst(menyvalg.length)} valg)`;
  return { spes, advarsler, linje: `${linje}.`, antall };
}

/** Antall stolper et histogram med høyst 20 «pene» intervaller får (som Vegas bin). */
function histogramstolper(rader: Rad[], kolonne: string): number {
  const tall = rader.map((r) => (Object.hasOwn(r, kolonne) ? Number(r[kolonne]) : NaN)).filter(Number.isFinite);
  if (!tall.length) return 0;
  const min = Math.min(...tall);
  const maks = Math.max(...tall);
  if (min === maks) return 1;
  const spennet = maks - min;
  const grunn = 10 ** Math.floor(Math.log10(spennet / 20));
  let steg = grunn;
  for (const d of [1, 2, 5, 10]) {
    steg = grunn * d;
    if (spennet / steg <= 20) break;
  }
  const start = Math.floor(min / steg) * steg;
  const slutt = Math.ceil(maks / steg) * steg;
  return Math.max(1, Math.round((slutt - start) / steg));
}
