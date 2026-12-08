/* =====================================================================
   Omslaget: felles inn og ut for alle elementer (ton, glid, løft, skaler, tegn) og flytt.
   Ren TS uten DOM. Motoren skriver verdiene til elementets ytre div (.sn-el) med settStil.

   Tider er scenetid. Et element står fra `fra` (standard 0) til `til`. Uten `til` står det ut scenen,
   og da er det ingen ut-bevegelse: sceneovergangen tar seg av det.
   Redusert bevegelse: alle glid, løft og skaleringer blir ren toning, og ingen uskarphet.
   ===================================================================== */

import type { Bevegelse, Felles, Kurve, Sek } from "./format";
import { clamp, kurve, lerp, seg } from "./tid";
import { flyttVerdier, type Boks } from "./regioner";

/** Standardvarighet når bevegelsen ikke har `varighet`. */
export const STANDARDVARIGHET: Record<Bevegelse["type"], Sek> = { ton: 0.3, glid: 0.35, loft: 0.5, skaler: 0.18, tegn: 0.5 };
/** Standardavstand i sp. */
export const STANDARDAVSTAND: Record<Bevegelse["type"], number> = { ton: 0, glid: 12, loft: 24, skaler: 0, tegn: 0 };
/** Uskarphet på tekst ved inngang: 3 sp → 0 de første 0,3 s (aldri i redusert modus). */
export const USKARPHET = { fra: 3, varighet: 0.3 } as const;

export interface Elementtider {
  fra: Sek;
  /** Infinity når elementet står ut scenen. */
  til: Sek;
  inn: Bevegelse | null;
  ut: Bevegelse | null;
}

/** «ingen» → null, manglende → standard. */
export function velgBevegelse(b: Bevegelse | "ingen" | undefined, standard: Bevegelse | "ingen"): Bevegelse | null {
  const v = b ?? standard;
  return v === "ingen" ? null : v;
}

/** Tidene for et element. `til` som er lik eller etter scenens slutt, gir ingen ut-bevegelse. */
export function elementtider(e: Pick<Felles, "fra" | "til" | "inn" | "ut">, standard: { inn: Bevegelse | "ingen"; ut: Bevegelse | "ingen" }, sceneVarighet: Sek): Elementtider {
  const fra = Math.max(0, e.fra ?? 0);
  const harTil = typeof e.til === "number" && e.til < sceneVarighet - 1e-6;
  return {
    fra,
    til: harTil ? (e.til as number) : Infinity,
    inn: velgBevegelse(e.inn, standard.inn),
    ut: harTil ? velgBevegelse(e.ut, standard.ut) : null,
  };
}

export interface Omslagsverdier {
  opacity: number;
  /** Forskyvning i sp. */
  x: number;
  y: number;
  /** Skala rundt elementets midte. */
  skala: number;
  /** Uskarphet i sp. */
  blur: number;
  /** clip-path for «tegn», ellers undefined. */
  klipp?: string;
}

export const HVILE: Omslagsverdier = { opacity: 1, x: 0, y: 0, skala: 1, blur: 0 };

function retning(side: Bevegelse["side"], standard: NonNullable<Bevegelse["side"]>): [number, number] {
  switch (side ?? standard) {
    case "under": return [0, 1];
    case "over": return [0, -1];
    case "venstre": return [-1, 0];
    case "hoyre": return [1, 0];
  }
}

/** En bevegelse ved fremdrift e (0 = start/borte, 1 = på plass). `inn` styrer standardkurver og retning. */
function bevegelseVerdier(b: Bevegelse, p: number, inn: boolean, redusert: boolean): Omslagsverdier {
  const type = redusert ? "ton" : b.type;
  const standardKurve: Kurve = inn ? (type === "loft" ? "utmyk" : type === "skaler" || type === "glid" ? "ut" : type === "tegn" ? "ut" : "sine") : "sine";
  const e = kurve(b.kurve, p, standardKurve);
  // Opasiteten følger en mykere kurve enn bevegelsen, så ting ikke «popper» inn (og pop-kurvens overskudd ikke gir opasitet > 1).
  const ton = clamp(inn ? kurve("ut", p) : kurve("sine", p));
  const v: Omslagsverdier = { opacity: ton, x: 0, y: 0, skala: 1, blur: 0 };
  const avstand = b.avstand ?? STANDARDAVSTAND[type];
  if (type === "glid" || type === "loft") {
    const [dx, dy] = retning(b.side, inn ? "under" : "over");
    v.x = dx * avstand * (1 - e);
    v.y = dy * avstand * (1 - e);
    if (type === "loft") v.skala = lerp(avstand >= 40 ? 0.97 : 0.98, 1, e);
  } else if (type === "skaler") {
    v.skala = lerp(b.kurve === "pop" ? 0.9 : 0.96, 1, e);
  } else if (type === "tegn") {
    v.opacity = 1;
    const rest = (1 - clamp(e)) * 100;
    const side = b.side ?? (inn ? "venstre" : "hoyre");
    // «tegn» avdukes fra siden: fra venstre betyr at høyre del er skjult først.
    v.klipp = side === "hoyre" ? `inset(0 0 0 ${rest.toFixed(2)}%)` : side === "over" ? `inset(0 0 ${rest.toFixed(2)}% 0)` : side === "under" ? `inset(${rest.toFixed(2)}% 0 0 0)` : `inset(0 ${rest.toFixed(2)}% 0 0)`;
  }
  return v;
}

/**
 * Omslaget ved scenetid t. null = elementet er ikke synlig (før `fra`, etter `til`, eller helt uttonet).
 * `uskarphet` gir 3 → 0 sp uskarphet de første 0,3 s (tekst i tekstlaget).
 */
export function omslagVed(t: Sek, tider: Elementtider, redusert = false, uskarphet = false): Omslagsverdier | null {
  if (t < tider.fra - 1e-9 || t > tider.til + 1e-9) return null;
  let v: Omslagsverdier = { ...HVILE };
  if (tider.inn) {
    const d = tider.inn.varighet ?? STANDARDVARIGHET[tider.inn.type];
    const p = d > 0 ? seg(t, tider.fra, tider.fra + d) : 1;
    if (p < 1) v = bevegelseVerdier(tider.inn, p, true, redusert);
    if (uskarphet && !redusert) {
      const q = seg(t, tider.fra, tider.fra + USKARPHET.varighet);
      v.blur = USKARPHET.fra * (1 - kurve("ut", q));
    }
  }
  if (tider.ut && Number.isFinite(tider.til)) {
    const d = tider.ut.varighet ?? STANDARDVARIGHET[tider.ut.type];
    const q = d > 0 ? seg(t, tider.til - d, tider.til) : t >= tider.til ? 1 : 0;
    if (q > 0) {
      const u = bevegelseVerdier(tider.ut, 1 - q, false, redusert);
      v = {
        opacity: Math.min(v.opacity, u.opacity),
        x: v.x + u.x,
        y: v.y + u.y,
        skala: v.skala * u.skala,
        blur: v.blur,
        klipp: u.klipp ?? v.klipp,
      };
    }
  }
  if (v.opacity <= 0.001 && !v.klipp) return null;
  return v;
}

/** Ferdig fremme (ingen inn eller ut i gang)? Brukes av kontrollen av overflyt. */
export function iRo(v: Omslagsverdier | null): boolean {
  return !!v && v.opacity >= 0.999 && Math.abs(v.x) < 0.01 && Math.abs(v.y) < 0.01 && Math.abs(v.skala - 1) < 0.001 && !v.klipp;
}

/* ---------- Flytt ---------- */

export interface Flyttnokkel { t: Sek; plass: Boks; varighet: Sek; kurve: Kurve }

/** translate + uniform skala for elementet ved t (transform-origin 0 0). Ingen flytt: null. */
export function flyttVed(t: Sek, boks: Boks, nokler: Flyttnokkel[], redusert = false): { tx: number; ty: number; skala: number } | null {
  if (!nokler.length || t < nokler[0].t) return null;
  let fra = { tx: 0, ty: 0, skala: 1 };
  for (const n of nokler) {
    const mal = flyttVerdier(boks, n.plass);
    if (t >= n.t + n.varighet) {
      fra = mal;
      continue;
    }
    if (t < n.t) break;
    const p = redusert ? (t < n.t + n.varighet / 2 ? 0 : 1) : kurve(n.kurve, seg(t, n.t, n.t + n.varighet), "cubic");
    return { tx: lerp(fra.tx, mal.tx, p), ty: lerp(fra.ty, mal.ty, p), skala: lerp(fra.skala, mal.skala, p) };
  }
  return fra;
}

/**
 * Hele transformen for .sn-el (transform-origin 0 0): først flytt, så omslagets forskyvning og skala rundt midten.
 * Gir "none" når elementet står i ro.
 */
export function omslagTransform(v: Omslagsverdier, boks: Boks, flytt: { tx: number; ty: number; skala: number } | null): string {
  const deler: string[] = [];
  if (flytt && (Math.abs(flytt.tx) > 0.005 || Math.abs(flytt.ty) > 0.005 || Math.abs(flytt.skala - 1) > 1e-5)) {
    deler.push(`translate(${flytt.tx.toFixed(2)}px, ${flytt.ty.toFixed(2)}px) scale(${flytt.skala.toFixed(5)})`);
  }
  if (Math.abs(v.x) > 0.005 || Math.abs(v.y) > 0.005) deler.push(`translate(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px)`);
  if (Math.abs(v.skala - 1) > 1e-5) {
    const cx = boks[2] / 2;
    const cy = boks[3] / 2;
    deler.push(`translate(${(cx * (1 - v.skala)).toFixed(2)}px, ${(cy * (1 - v.skala)).toFixed(2)}px) scale(${v.skala.toFixed(5)})`);
  }
  return deler.length ? deler.join(" ") : "none";
}

/* ---------- Gardin (natt ↔ flate) ---------- */

/** Gardinens myke kant (andel av høyden, %). */
export const GARDINKANT = 14;

/** Masken for scenen som kommer inn med gardin ved fremdrift p. Natt faller ovenfra, flaten stiger nedenfra. */
export function gardinMaske(p: number, nyErNatt: boolean): string {
  if (p >= 1) return "none";
  const kant = lerp(0, 100 + GARDINKANT, clamp(p));
  const retning = nyErNatt ? "180deg" : "0deg";
  return `linear-gradient(${retning}, #000 ${(kant - GARDINKANT).toFixed(2)}%, rgba(0, 0, 0, 0) ${kant.toFixed(2)}%)`;
}
