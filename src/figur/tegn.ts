/**
 * Tegning av figurer i figurbarnet: Vega-Lite → Vega →
 * `View` uten `eval` (vega-interpreter) → SVG → `sjekkSvg` → PNG med @napi-rs/canvas og Inter.
 *
 * Kjøres bare i barnet. Lasteren avviser alt, så en figur aldri kan hente noe, heller ikke en fil.
 */

import { plattformlerret } from "./lerret.js";
import * as vega from "vega";
import { View, parse, Warn } from "vega";
import { compile } from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { FIGURTEKST, Figurfeil, aksevarsler, menyetikett, menyparametre, parameterfiltre, tallTekst, type VistTittel } from "./spes.js";
import { sjekkSvg } from "./svg.js";
import { NB_TALL, NB_TID, SKRIFT, brytTittel, leivConfig, losBreddeuttrykk, tilpassKategoriakse, type Tema } from "./tema.js";

export type Format = "skjerm" | "lysbilde" | "dokument";

/** Plottet og bildet for hvert format. Skalaen er alltid 2. */
export const FORMATER: Record<Format, { bredde: number; hoyde: number }> = {
  skjerm: { bredde: 640, hoyde: 360 },
  lysbilde: { bredde: 960, hoyde: 540 },
  dokument: { bredde: 945, hoyde: 560 },
};
export const SKALA = 2;
const MAKS_PIKSLER = 8_000;

/** Lasteren Vega får: avviser alt (data fra adresser, filer og lenker). */
export const SPERRET_LASTER = {
  load: () => Promise.reject(new Error("Figurer i Leiv henter ingenting.")),
  sanitize: () => Promise.reject(new Error("Figurer i Leiv har ingen lenker.")),
  http: () => Promise.reject(new Error("Ingen nett.")),
  file: () => Promise.reject(new Error("Ingen filer.")),
  fileAccess: false,
};

const SAMMENSATT = ["facet", "repeat", "concat", "hconcat", "vconcat"];
const sammensatt = (spes: Record<string, unknown>) => SAMMENSATT.some((k) => Object.hasOwn(spes, k));

/** Et anslag for bredden på en tekst i Inter når skriften ikke kan måles (litt bredt, så linjene heller blir korte). */
export const anslattBredde = (tekst: string, storrelse: number, vekt: number) => tekst.length * storrelse * (vekt >= 600 ? 0.6 : 0.56);

/**
 * Spesifikasjonen klar for et stillbilde: fast størrelse i formatet, menyverdiene i undertittelen, og tittelen brutt i
 * linjer som får plass i bildet. `mal` gir bredden på en tekst i px.
 */
export function tilStillbilde(spes: Record<string, unknown>, format: Format, undertekst?: string, mal: (tekst: string, storrelse: number, vekt: number) => number = anslattBredde): Record<string, unknown> {
  let ut: Record<string, unknown> = { ...spes };
  if (!sammensatt(ut)) {
    const f = FORMATER[format];
    ut.width = f.bredde;
    ut.height = f.hoyde;
    ut.autosize = { type: "fit", contains: "padding" };
  } else {
    if (ut.width === "container") delete ut.width;
  }
  if (undertekst) {
    const t = ut.title;
    if (typeof t === "string") ut.title = { text: t, subtitle: undertekst };
    else if (t && typeof t === "object" && !Array.isArray(t)) {
      const tittel = t as Record<string, unknown>;
      const forrige = typeof tittel.subtitle === "string" ? tittel.subtitle : Array.isArray(tittel.subtitle) ? tittel.subtitle.join(" ") : "";
      ut.title = { ...tittel, subtitle: forrige ? [forrige, undertekst] : undertekst };
    } else ut.title = { text: "", subtitle: undertekst };
  }
  // Bildet er bredden i formatet, med 8 px luft på hver side (padding i temaet). Plottet er om lag 40 px smalere (y-aksen).
  if (!sammensatt(ut)) ut = tilpassKategoriakse(losBreddeuttrykk(brytTittel(ut, FORMATER[format].bredde - 16, mal), FORMATER[format].bredde - 56), FORMATER[format].bredde - 56, mal);
  // En facet har sin egen bredde per rute. Etikettene regnes ut for den.
  else ut = tilpassKategoriakse(ut, FORMATER[format].bredde - 56, mal);
  return ut;
}

type Tekstelement = { fontSize?: number | string; limit?: number | string };
type Tekstmaling = { width: (item: Tekstelement, text: unknown) => number };
let maleflate: { font: string; measureText(s: string): { width: number } } | null = null;

/** Bredden på en tekst i px med Inter (registrert i @napi-rs/canvas). */
function tekstbredde(skrift: string, tekst: string): number {
  maleflate!.font = skrift;
  return maleflate!.measureText(tekst).width;
}

/**
 * Vega i Node måler tekst med et grovt anslag (0,8 × skriftstørrelsen per tegn), så en undertittel på 85 tegn ble
 * regnet som 820 px og gjorde plottet smalere. Her måler Vega med @napi-rs/canvas og Inter, som i nettleseren.
 * Med `limit` gis høyst grensen, så Vega både avkorter og regner plassen riktig.
 */
function brukEkteTekstmaling(skrift: string | undefined): (tekst: string, storrelse: number, vekt: number) => number {
  if (!maleflate) {
    const { createCanvas } = lastLerret(skrift);
    maleflate = createCanvas(1, 1).getContext("2d") as unknown as typeof maleflate;
    const v = vega as unknown as { textMetrics: Tekstmaling; font: (item: Tekstelement) => string };
    v.textMetrics.width = (item, text) => {
      const s = text === null || text === undefined ? "" : String(text).trim();
      const storrelse = item.fontSize !== undefined && item.fontSize !== null ? Number(item.fontSize) || 0 : 11;
      if (storrelse <= 0 || !s) return 0;
      const bredde = tekstbredde(v.font(item), s);
      const grense = Number(item.limit);
      return grense > 0 ? Math.min(bredde, grense) : bredde;
    };
  }
  return (tekst, storrelse, vekt) => tekstbredde(`${vekt} ${storrelse}px ${SKRIFT}`, tekst);
}

export interface Tegnevalg {
  tema?: Tema;
  format: Format;
  /** Menyverdier (kontrollert av serveren). */
  parametre?: [string, string | number | boolean | null][];
  /** Lag også PNG (standard true). */
  png?: boolean;
  /** Bredden på et ekstra, mindre PNG-bilde til godkjenningskortet (640). */
  forhandsbredde?: number;
  /**
   * Tell radene som blir merker i figuren, og gi advarslene i `dekning` når figuren viser markant færre rader enn dataene.
   * «enkel» for enkel form (der Leiv lager menyen, og `v10` ikke gis), «full» for en spesifikasjon fra agenten.
   * Gir også advarslene i `akser` om titler og tall på aksene.
   */
  dekning?: "enkel" | "full";
}

export interface Tegning {
  svg: string;
  png?: Buffer;
  forhandsbilde?: Buffer;
  bredde: number;
  hoyde: number;
  advarsler: string[];
  /** Advarsler om rader som ikke vises (`FIGURTEKST.v8` til `v12`). Tom uten `dekning` i valgene. */
  dekning: string[];
  /** Advarsler om titler og tall på aksene som er vanskelige å lese (`FIGURTEKST.v13` og `v14`). Tom uten `dekning` i valgene. */
  akser: string[];
}


type Lerretmodul = typeof import("@napi-rs/canvas");
let lerret: Lerretmodul | null = null;

/** Laster @napi-rs/canvas og registrerer Inter (skriftfilen gis av serveren). */
export function lastLerret(skrift?: string): Lerretmodul {
  if (!lerret) {
    lerret = plattformlerret();
    if (skrift) {
      try {
        lerret.GlobalFonts.registerFromPath(skrift, "Inter Variable");
        lerret.GlobalFonts.registerFromPath(skrift, "Inter");
      } catch {}
    }
  }
  return lerret;
}

/** Oversetter advarslene fra Vega-Lite der det finnes en oversettelse (V7 ellers). */
function oversett(melding: string): string {
  return FIGURTEKST.v7(melding.slice(0, 300));
}

/** Advarsler som ikke sier agenten noe (et tomt utvalg før brukeren peker på figuren). */
const UNYTTIG = /Infinite extent|Dropping .* from channel .* since it does not contain any data field/i;

/** Tegner en vasket spesifikasjon til SVG og PNG. Kaster `Figurfeil` med F14 eller F15. */
export async function tegn(spes: Record<string, unknown>, valg: Tegnevalg & { skrift?: string; undertekst?: string }): Promise<Tegning> {
  const tema = valg.tema ?? "lys";
  let mal = anslattBredde;
  try {
    mal = brukEkteTekstmaling(valg.skrift);
  } catch {}
  const statisk = tilStillbilde(spes, valg.format, valg.undertekst, mal);
  const advarsler: string[] = [];
  const logger = {
    level(_?: number) {
      return this as never;
    },
    warn: (...m: unknown[]) => {
      const tekst = m.map(String).join(" ");
      if (!UNYTTIG.test(tekst) && advarsler.length < 10 && !advarsler.includes(oversett(tekst))) advarsler.push(oversett(tekst));
      return logger as never;
    },
    info: () => logger as never,
    debug: () => logger as never,
    error: (...m: unknown[]) => {
      throw new Figurfeil(FIGURTEKST.f14(m.map(String).join(" ").slice(0, 300)));
    },
  };
  let vg: unknown;
  try {
    vg = compile(statisk as never, { config: leivConfig(tema) as never, logger: logger as never }).spec;
  } catch (e) {
    if (e instanceof Figurfeil) throw e;
    throw new Figurfeil(FIGURTEKST.f14(String((e as Error)?.message ?? e).slice(0, 300)));
  }
  const vegalogger = { ...logger, error: (...m: unknown[]) => logger.warn(...m) };
  let view: View;
  try {
    view = await kjorView(vg, valg.parametre, vegalogger);
  } catch (e) {
    throw new Figurfeil(FIGURTEKST.f15(String((e as Error)?.message ?? e).slice(0, 300)));
  }
  let svg: string;
  let dekningstekst: string[] = [];
  let aksetekst: string[] = [];
  try {
    if (valg.dekning) {
      try {
        dekningstekst = await dekning(statisk, vg, view, valg, vegalogger);
      } catch {}
      try {
        aksetekst = aksevarsler(statisk, visteTitler(scenerot(view)), valg.dekning === "enkel");
      } catch {}
    }
    svg = await view.toSVG();
  } finally {
    view.finalize();
  }
  sjekkSvg(svg);
  const maal = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(svg);
  const bredde = maal ? Number(maal[1]) : FORMATER[valg.format].bredde;
  const hoyde = maal ? Number(maal[2]) : FORMATER[valg.format].hoyde;
  const ut: Tegning = { svg, bredde, hoyde, advarsler, dekning: dekningstekst, akser: aksetekst };
  if (valg.png !== false || valg.forhandsbredde) {
    const { createCanvas, loadImage } = lastLerret(valg.skrift);
    const bilde = await loadImage(Buffer.from(svg));
    const lag = async (skala: number) => {
      const b = Math.max(1, Math.min(MAKS_PIKSLER, Math.round(bredde * skala)));
      const h = Math.max(1, Math.min(MAKS_PIKSLER, Math.round(hoyde * skala)));
      const c = createCanvas(b, h);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, b, h);
      ctx.drawImage(bilde, 0, 0, b, h);
      return Buffer.from(await c.encode("png"));
    };
    if (valg.png !== false) ut.png = await lag(SKALA);
    if (valg.forhandsbredde) ut.forhandsbilde = await lag(valg.forhandsbredde / bredde);
  }
  return ut;
}

/** Lager og kjører et `View` uten `eval` og uten lasting, med menyverdiene satt. */
async function kjorView(vg: unknown, parametre: Tegnevalg["parametre"], logger: object): Promise<View> {
  const view = new View(parse(vg as never, undefined, { ast: true }), {
    expr: expressionInterpreter as never,
    renderer: "none",
    locale: { number: NB_TALL, time: NB_TID } as never,
    loader: SPERRET_LASTER as never,
    logger,
  } as never);
  view.logLevel(Warn);
  for (const [navn, verdi] of parametre ?? []) {
    try {
      view.signal(navn, verdi);
    } catch {}
  }
  await view.runAsync();
  return view;
}

/* ---------- Dekning: blir alle radene merker? ---------- */

/** Feltet som merker radene i kopien av dataene i den andre tegningen (`dekning`). Står aldri i figuren som lagres. */
const RADMERKE = "__leiv_rad__";
/** Flest rader `dekning` tegner på nytt for å telle dem. Over dette gis bare `v10` (som ikke trenger tellingen). */
const MAKS_TELLERADER = 5_000;

type Scenenode = { marktype?: string; role?: string; items?: unknown[] };

/**
 * Går gjennom scenegrafen og kaller `besok` med dataene (`datum`) til hvert merke for data (rollen «mark», ikke
 * akser, forklaringer eller titler). Et merke som peker på et annet merke (som cellene for «nearest»), gir det andre
 * merkets data.
 */
function besokMerker(rot: unknown, besok: (datum: unknown) => void): void {
  const stakk: unknown[] = [rot];
  while (stakk.length) {
    const node = stakk.pop() as Scenenode | null;
    if (!node || typeof node !== "object" || !Array.isArray(node.items)) continue;
    for (const element of node.items) {
      if (!element || typeof element !== "object") continue;
      if (node.marktype === "group") {
        const barn = (element as Scenenode).items;
        if (Array.isArray(barn)) stakk.push(...barn);
      } else if (node.role === "mark") {
        let d = (element as { datum?: unknown }).datum;
        for (let i = 0; i < 4 && d && typeof d === "object" && "mark" in d && "datum" in d; i++) d = (d as { datum: unknown }).datum;
        besok(d);
      }
    }
  }
}

/** Roten i scenegrafen (typene i Vega mangler `root`). */
const scenerot = (view: View): unknown => (view.scenegraph() as unknown as { root?: unknown }).root;

/** Startverdien i menyen som tekst («4,7», «Nivå»), eller tom når den ikke er en enkel verdi. */
function startverdi(view: View, navn: string): string {
  let v: unknown;
  try {
    v = view.signal(navn);
  } catch {
    return "";
  }
  if (typeof v === "number" && Number.isFinite(v)) return tallTekst(v);
  if (typeof v === "string") return v.slice(0, 80);
  if (typeof v === "boolean") return v ? "på" : "av";
  return "";
}

/**
 * Sammenligner radene i dataene med radene som blir merker i figuren, og gir advarslene `FIGURTEKST.v8` til `v12`:
 *
 * - `v11`: ingen merker for data, men dataene har rader.
 * - `v9`: en meny (parameter med `bind`) filtrerer dataene, og figuren viser høyst én av minst tre rader. Stillbildet viser
 *   bare startverdien, og menyen velger da én rad om gangen.
 * - `v10` (bare full form): en meny filtrerer dataene, og noen rader vises ikke (eller det kan ikke telles).
 * - `v8`: et filter med en parameter uten meny skjuler over halvparten av radene.
 * - `v12`: ingen filtre, men over halvparten av radene blir ikke merker (verdier som mangler, eller tekst der det skal stå tall).
 *
 * Et filter uten parameter (som `datum.år >= 2021`) er et bevisst utvalg og gir ingen advarsel. Det gjør heller ikke
 * figurer der merkene er laget av sammendrag (aggregate, bin, pivot, density og lignende): da kan radene ikke telles.
 *
 * Radene telles i en ny tegning av den samme Vega-spesifikasjonen, der hver rad i kopien av dataene har `RADMERKE`.
 * Den første tegningen (den som lagres) har ikke merket. Den nye tegningen lages bare når den første har færre merker
 * enn rader, eller et filter bruker en parameter, og bare med høyst `MAKS_TELLERADER` rader.
 */
async function dekning(statisk: Record<string, unknown>, vg: unknown, view: View, valg: Tegnevalg, logger: object): Promise<string[]> {
  const data = (vg as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  // Én kilde med rader (ikke lagrede utvalg, «…_store»). Med flere kilder (datasets, lookup, egne data i et lag) telles ikke radene.
  const kilder = data.filter((d): d is { name?: unknown; values: unknown[] } => d && typeof d === "object" && Array.isArray(d.values) && !/_store$/.test(String(d.name ?? "")));
  if (kilder.length !== 1) return [];
  const kilde = kilder[0]!;
  const rader = kilde.values.length;
  if (rader === 0) return [];
  let elementer = 0;
  besokMerker(scenerot(view), () => elementer++);
  if (elementer === 0) return [FIGURTEKST.v11(rader)];
  const filtre = parameterfiltre(statisk);
  const meny = filtre.menyer[0];
  const menytekst = () => (meny ? FIGURTEKST.v10(menyetikett(meny), startverdi(view, meny.name)) : "");

  // Telling: hvilke rader ble merker? null når merkene er sammendrag (data uten RADMERKE).
  let vist: number | null = null;
  const parameterfilter = filtre.menyer.length > 0 || filtre.parametre.length > 0;
  if (elementer >= rader && !parameterfilter) return [];
  if (rader <= MAKS_TELLERADER) {
    const merket = data.map((d) =>
      d === kilde ? { ...kilde, values: kilde.values.map((r, i) => (r && typeof r === "object" && !Array.isArray(r) ? { ...r, [RADMERKE]: i } : r)) } : d,
    );
    const telling = await kjorView({ ...(vg as object), data: merket }, valg.parametre, logger);
    try {
      const sett = new Set<number>();
      let avledet = 0;
      besokMerker(scenerot(telling), (d) => {
        const n = d && typeof d === "object" ? (d as Record<string, unknown>)[RADMERKE] : undefined;
        if (typeof n === "number") sett.add(n);
        else avledet++;
      });
      if (!avledet) vist = sett.size;
    } finally {
      telling.finalize();
    }
  }

  if (vist === 0) return [FIGURTEKST.v11(rader)];
  if (meny) {
    if (vist !== null && vist <= 1 && rader >= 3) return [FIGURTEKST.v9(vist, rader, menyetikett(meny), startverdi(view, meny.name))];
    if (valg.dekning === "full" && (vist === null || vist < rader)) return [menytekst()];
    return [];
  }
  if (vist === null) return [];
  if (filtre.parametre.length) return vist < rader / 2 ? [FIGURTEKST.v8(vist, rader, filtre.parametre[0]!)] : [];
  if (!filtre.harFilter && vist < rader / 2) return [FIGURTEKST.v12(vist, rader)];
  return [];
}

/* ---------- Titlene og tallene som vises på aksene ---------- */

type Tekstmerke = { text?: unknown; datum?: unknown };

/** Tekstene med rollen `rolle` under en node i scenegrafen. */
function tekstelementer(rot: unknown, rolle: string): Tekstmerke[] {
  const ut: Tekstmerke[] = [];
  const stakk: unknown[] = [rot];
  while (stakk.length) {
    const node = stakk.pop() as (Scenenode & { marktype?: string }) | null;
    if (!node || typeof node !== "object" || !Array.isArray(node.items)) continue;
    if (node.marktype === "text") {
      if (node.role === rolle) ut.push(...(node.items as Tekstmerke[]));
      continue;
    }
    for (const x of node.items) if (x && typeof x === "object" && Array.isArray((x as Scenenode).items)) stakk.push(x);
  }
  return ut;
}

/** Nodene (merkene) i scenegrafen som har en av rollene i `roller`. */
function noder(rot: unknown, roller: Set<string>): Scenenode[] {
  const ut: Scenenode[] = [];
  const stakk: unknown[] = [rot];
  while (stakk.length) {
    const node = stakk.pop() as Scenenode | null;
    if (!node || typeof node !== "object" || !Array.isArray(node.items)) continue;
    if (node.role && roller.has(node.role)) ut.push(node);
    for (const x of node.items) if (x && typeof x === "object" && Array.isArray((x as Scenenode).items)) stakk.push(x);
  }
  return ut;
}

const tekstAv = (e: Tekstmerke) => (Array.isArray(e.text) ? e.text.join(" ") : typeof e.text === "string" ? e.text : e.text === undefined || e.text === null ? "" : String(e.text));

/**
 * Titlene på aksene, forklaringene og overskriftene over rutene slik de vises i figuren, og det største tallet på hver
 * akse som vises med minst seks sifre (en etikett formatert som «4,1 mrd.» teller ikke).
 */
function visteTitler(rot: unknown): VistTittel[] {
  const ut: VistTittel[] = [];
  for (const node of noder(rot, new Set(["axis", "legend", "column-title", "row-title"]))) {
    if (node.role === "axis") {
      for (const akse of node.items ?? []) {
        const skala = (akse as { datum?: { scale?: unknown } }).datum?.scale;
        const kanal = typeof skala === "string" ? /(?:^|_)([xy])$/.exec(skala)?.[1] : undefined;
        let storst: number | undefined;
        for (const e of tekstelementer(akse, "axis-label")) {
          const v = (e.datum as { value?: unknown } | undefined)?.value;
          if (typeof v === "number" && Number.isFinite(v) && /\d{6,}/.test(tekstAv(e).replace(/[\s.,]/g, ""))) storst = Math.max(storst ?? 0, Math.abs(v));
        }
        const tekst = tekstelementer(akse, "axis-title").map(tekstAv).join(" ").trim();
        ut.push({ rolle: "akse", ...(kanal === "x" || kanal === "y" ? { kanal } : {}), tekst, ...(storst !== undefined ? { storst } : {}) });
      }
    } else if (node.role === "legend") {
      for (const e of tekstelementer(node, "legend-title")) ut.push({ rolle: "forklaring", tekst: tekstAv(e) });
    } else {
      for (const e of tekstelementer(node, "title-text")) ut.push({ rolle: "overskrift", tekst: tekstAv(e) });
    }
  }
  return ut;
}

/** Navnene på parametrene med meny i en spesifikasjon (for eksport). */
export function menynavn(spes: unknown): string[] {
  return menyparametre(spes).map((p) => p.name);
}
