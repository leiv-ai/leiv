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
import { FIGURTEKST, Figurfeil, menyparametre } from "./spes.js";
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
}

export interface Tegning {
  svg: string;
  png?: Buffer;
  forhandsbilde?: Buffer;
  bredde: number;
  hoyde: number;
  advarsler: string[];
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
  let view: View;
  try {
    view = new View(parse(vg as never, undefined, { ast: true }), {
      expr: expressionInterpreter as never,
      renderer: "none",
      locale: { number: NB_TALL, time: NB_TID } as never,
      loader: SPERRET_LASTER as never,
      logger: { ...logger, error: (...m: unknown[]) => logger.warn(...m) },
    } as never);
    view.logLevel(Warn);
    for (const [navn, verdi] of valg.parametre ?? []) {
      try {
        view.signal(navn, verdi);
      } catch {}
    }
    await view.runAsync();
  } catch (e) {
    throw new Figurfeil(FIGURTEKST.f15(String((e as Error)?.message ?? e).slice(0, 300)));
  }
  let svg: string;
  try {
    svg = await view.toSVG();
  } finally {
    view.finalize();
  }
  sjekkSvg(svg);
  const maal = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(svg);
  const bredde = maal ? Number(maal[1]) : FORMATER[valg.format].bredde;
  const hoyde = maal ? Number(maal[2]) : FORMATER[valg.format].hoyde;
  const ut: Tegning = { svg, bredde, hoyde, advarsler };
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

/** Navnene på parametrene med meny i en spesifikasjon (for eksport). */
export function menynavn(spes: unknown): string[] {
  return menyparametre(spes).map((p) => p.name);
}
