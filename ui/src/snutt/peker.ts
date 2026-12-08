/* =====================================================================
   Pekeren: bane, synlighet, mikrodrift, trykk, krusning, verktøytips og filkort ved dra og slipp.
   Ren TS uten DOM: lagPekerbane() regner ut banen én gang (når ankerne er målt), og pekerVed(t)
   gir tilstanden for et bilde. Alt er en funksjon av t.

   Reglene:
   - Pekeren er framme ved målet ved nøkkelens t. Ved klikk, dobbeltklikk og grip er t selve trykket,
     og pekeren kom fram 0,25 s før (ankomst()).
   - Reisen starter så sent som mulig: 0,45 s + avstand/2400, mellom 0,5 og 1,1 s (reisetid()).
     Kvadratisk Bézier med 8 % bue som veksler side, kurven «mjuk».
   - Vis/skjul: ton 0,3 s. Pekeren vises først når den skal gjøre noe.
   - Mikrodrift ±1,1 sp mens pekeren står, dempet til 0 innen 0,6 s fra et klikk.
   - Klikk: trykk (skala 0,86) og krusning (7 → 28 sp på 0,35 s).
   - Svev (nøkkel uten handling): `tips` vises 0,5 s etter ankomst og står til pekeren går videre.
   - Grip/slipp: et filkort følger pekeren, vippet −3°, og krymper inn i målet ved slipp (0,3 s).
   ===================================================================== */

import type { Pekernokkel, Sek } from "./format";
import { KURVER, PEKER, ankomst, clamp, kurve, lerp, pekerpunkt, reisetid, seg, trykkskala } from "./tid";

export const PEKERVALG = {
  /** Standardstart når scenen ikke har pekerStart. */
  start: [1480, 780] as [number, number],
  ton: 0.3,
  /** Tiden mellom de to trykkene i et dobbeltklikk. */
  dobbel: 0.2,
  /** Verktøytipset kommer så lenge etter ankomst, og tones inn/ut så raskt. */
  tipsEtter: 0.5,
  tipsTon: 0.15,
  /** Filkortet ved dra og slipp. */
  gripVipp: -3,
  gripForskyvning: [22, 26] as [number, number],
  slippTid: 0.3,
} as const;

interface Reise {
  start: Sek;
  slutt: Sek;
  fra: [number, number];
  til: [number, number];
  side: 1 | -1;
}

interface Ramme {
  /** Tidspunktet rampen starter, og hvor lang den er. */
  t: Sek;
  d: Sek;
  /** Synlighet etter rampen. */
  til: number;
}

export interface Pekerbane {
  nokler: Pekernokkel[];
  /** Målet for hver nøkkel (verden, sp), eller null for vis/skjul uten mål. */
  mal: ([number, number] | null)[];
  reiser: (Reise | null)[];
  /** Når pekeren er framme ved hver nøkkel, og når den går videre (Infinity = blir stående). */
  fram: Sek[];
  videre: Sek[];
  ramper: Ramme[];
  start: [number, number];
  /** Trykktider (klikk og dobbeltklikk) med nøkkelindeks. */
  trykk: { t: Sek; i: number }[];
  /** Grip → slipp med indeksene. */
  drag: { grip: number; slipp: number | null }[];
}

const avstand = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * Regner ut hele banen. `mal[i]` er målet for nøkkel i (null for vis/skjul uten mål).
 * Med `start` (scenens pekerStart) tones pekeren inn der og reiser til første mål. Uten den tones pekeren inn ved
 * første mål og står der til første nøkkel.
 */
export function lagPekerbane(nokler: Pekernokkel[], mal: ([number, number] | null)[], startInn?: [number, number]): Pekerbane {
  const n = nokler.length;
  const reiser: (Reise | null)[] = new Array(n).fill(null);
  const fram: Sek[] = new Array(n).fill(Infinity);
  const videre: Sek[] = new Array(n).fill(Infinity);
  const ramper: Ramme[] = [];
  const trykk: { t: Sek; i: number }[] = [];
  const drag: { grip: number; slipp: number | null }[] = [];

  // Uten pekerStart: startpunktet er første mål (pekeren reiser ikke dit, den tones inn der).
  const forsteMal = mal.find((m, i) => m && nokler[i].handling !== "skjul") ?? null;
  const start: [number, number] = startInn ?? forsteMal ?? PEKERVALG.start;
  let pos: [number, number] = start;
  let reistFor = !!startInn;
  let synlig = false;
  /** Tidligste tidspunkt pekeren kan begynne å tone inn igjen (etter at den er tonet ut). */
  let skjultTil = 0;
  let forrigeT = 0;
  let side: 1 | -1 = 1;
  let forrigeHvile = -1;

  for (let i = 0; i < n; i++) {
    const k = nokler[i];
    const h = k.handling;
    if (h === "skjul") {
      if (forrigeHvile >= 0) videre[forrigeHvile] = Math.min(videre[forrigeHvile], k.t);
      if (synlig) ramper.push({ t: k.t, d: PEKERVALG.ton, til: 0 });
      synlig = false;
      skjultTil = k.t + PEKERVALG.ton;
      forrigeT = k.t;
      continue;
    }
    const m = mal[i];
    if (h === "vis") {
      if (m) pos = m;
      reistFor = true;
      fram[i] = k.t;
      if (forrigeHvile >= 0) videre[forrigeHvile] = Math.min(videre[forrigeHvile], k.t);
      forrigeHvile = i;
      if (!synlig) ramper.push({ t: Math.max(k.t, skjultTil), d: PEKERVALG.ton, til: 1 });
      synlig = true;
      forrigeT = k.t;
      continue;
    }
    const mål = m ?? pos;
    const a = ankomst(k);
    if (!reistFor) {
      // Første nøkkel uten pekerStart. Pekeren tones inn ved målet og er synlig når den kommer fram.
      pos = mål;
      reistFor = true;
    }
    const d = avstand(pos, mål);
    let s = Math.max(forrigeT, a - reisetid(d));
    if (!synlig && d <= 0.5) {
      const tonStart = Math.max(skjultTil, a - PEKERVALG.ton, 0);
      ramper.push({ t: tonStart, d: PEKERVALG.ton, til: 1 });
      synlig = true;
      s = a;
    }
    if (!synlig) {
      // Tones inn før (eller mens) den begynner å reise. Aldri før den forrige uttoningen er ferdig.
      const tonStart = Math.max(skjultTil, s - PEKERVALG.ton, 0);
      if (s < tonStart) s = Math.min(a, tonStart);
      ramper.push({ t: tonStart, d: PEKERVALG.ton, til: 1 });
      synlig = true;
    }
    if (s > a) s = a;
    if (forrigeHvile >= 0) videre[forrigeHvile] = Math.min(videre[forrigeHvile], s);
    if (d > 0.5 && a > s) {
      reiser[i] = { start: s, slutt: a, fra: pos, til: mål, side };
      side = side === 1 ? -1 : 1;
    }
    fram[i] = a;
    forrigeHvile = i;
    pos = mål;
    forrigeT = k.t;
    if (h === "klikk") trykk.push({ t: k.t, i });
    if (h === "dobbeltklikk") trykk.push({ t: k.t - PEKERVALG.dobbel, i }, { t: k.t, i });
    if (h === "grip") drag.push({ grip: i, slipp: null });
    if (h === "slipp") {
      const apen = drag.find((g) => g.slipp === null);
      if (apen) apen.slipp = i;
    }
  }
  return { nokler, mal, reiser, fram, videre, ramper, start, trykk, drag };
}

export interface Pekertilstand {
  /** Opasitet 0–1. */
  synlig: number;
  x: number;
  y: number;
  /** Trykkskala (1 = ikke trykket). */
  skala: number;
  /** Nøkkelen pekeren står ved (framme og ikke gått videre), ellers -1. */
  hviler: number;
  /** Nøkkelen som trykkes akkurat nå, ellers -1. */
  trykket: number;
  krusninger: { x: number; y: number; r: number; opacity: number }[];
  tips: { tekst: string; opacity: number } | null;
  /** Filkortet som dras (i = grip-nøkkelen). */
  grip: { i: number; x: number; y: number; opacity: number; skala: number; fil: string; antall: number } | null;
}

function synlighet(ramper: Ramme[], t: Sek): number {
  let v = 0;
  for (const r of ramper) {
    if (t < r.t) break;
    const p = r.d > 0 ? KURVER.sine(seg(t, r.t, r.t + r.d)) : 1;
    v = lerp(v, r.til, p);
  }
  return clamp(v);
}

/** Mikrodrift: små, langsomme bevegelser (±1,1 sp). Glatt funksjon av t, samme i alle nettlesere. */
function drift(t: Sek): [number, number] {
  return [PEKER.drift * Math.sin(t * 1.37 + 0.6) * Math.cos(t * 0.53), PEKER.drift * Math.sin(t * 1.11 + 2.1) * Math.cos(t * 0.71 + 1)];
}

/** Pekeren ved scenetid t. */
export function pekerVed(b: Pekerbane, t: Sek, redusert = false): Pekertilstand {
  const ut: Pekertilstand = { synlig: synlighet(b.ramper, t), x: b.start[0], y: b.start[1], skala: 1, hviler: -1, trykket: -1, krusninger: [], tips: null, grip: null };

  // Posisjon: på reise, eller ved siste mål som er nådd.
  let pos: [number, number] = b.start;
  let pareise = false;
  for (let i = 0; i < b.nokler.length; i++) {
    const r = b.reiser[i];
    if (r && t >= r.start && t < r.slutt) {
      const p = redusert ? (t < (r.start + r.slutt) / 2 ? 0 : 1) : seg(t, r.start, r.slutt);
      pos = redusert ? (p < 1 ? r.fra : r.til) : pekerpunkt(r.fra, r.til, p, r.side);
      pareise = true;
      break;
    }
    const m = b.mal[i];
    if (m && b.fram[i] <= t) pos = m;
  }
  // Hviler ved en nøkkel? (skjul-nøkler er aldri «framme».)
  for (let i = 0; i < b.nokler.length; i++) {
    if (b.fram[i] <= t && t < b.videre[i]) ut.hviler = i;
  }
  if (!pareise && !redusert && ut.hviler >= 0) {
    // Drift, dempet rundt trykk og rett etter ankomst.
    let demp = clamp((t - b.fram[ut.hviler]) / PEKER.driftDemping);
    for (const k of b.trykk) demp = Math.min(demp, clamp(Math.abs(t - k.t) / PEKER.driftDemping));
    const [dx, dy] = drift(t);
    pos = [pos[0] + dx * demp, pos[1] + dy * demp];
  }
  ut.x = pos[0];
  ut.y = pos[1];

  // Trykk og krusning.
  for (const k of b.trykk) {
    ut.skala = Math.min(ut.skala, trykkskala(t, k.t));
    if (t >= k.t - PEKER.trykkInn && t <= k.t + PEKER.trykkUt) ut.trykket = k.i;
    const dt = t - k.t;
    if (dt >= 0 && dt <= PEKER.krusningTid) {
      const p = dt / PEKER.krusningTid;
      const m = b.mal[k.i] ?? pos;
      ut.krusninger.push({ x: m[0], y: m[1], r: lerp(PEKER.krusningFra, PEKER.krusningTil, kurve("ut", p)), opacity: 0.7 * (1 - KURVER.sine(p)) });
    }
  }

  // Dra og slipp.
  for (const d of b.drag) {
    const g = b.nokler[d.grip];
    const gt = g.t;
    const st = d.slipp !== null ? b.nokler[d.slipp].t : Infinity;
    if (t < gt - PEKER.trykkInn) continue;
    // Holdt nede fra grip til slipp.
    const ned = seg(t, gt - PEKER.trykkInn, gt);
    const opp = seg(t, st, st + PEKER.trykkUt);
    ut.skala = Math.min(ut.skala, lerp(1, PEKER.trykkSkala, KURVER.sine(ned) * (1 - KURVER.sine(opp))));
    if (t >= gt - PEKER.trykkInn && t <= st) ut.trykket = d.grip;
    if (!g.objekt || t > st + PEKERVALG.slippTid) continue;
    const innP = seg(t, gt, gt + 0.2);
    const slippP = seg(t, st, st + PEKERVALG.slippTid);
    const [fx, fy] = PEKERVALG.gripForskyvning;
    let x = pos[0] + fx;
    let y = pos[1] + fy;
    if (slippP > 0 && d.slipp !== null) {
      const m = b.mal[d.slipp] ?? pos;
      x = lerp(x, m[0], kurve("inn", slippP));
      y = lerp(y, m[1], kurve("inn", slippP));
    }
    ut.grip = {
      i: d.grip,
      x,
      y,
      opacity: kurve("ut", innP) * (1 - kurve("inn", slippP)),
      skala: redusert ? 1 : lerp(0.92, 1, kurve("pop", innP)) * lerp(1, 0.3, kurve("inn", slippP)),
      fil: g.objekt.fil,
      antall: Math.max(1, Math.round(g.objekt.antall ?? 1)),
    };
  }

  // Verktøytips: fra 0,5 s etter ankomst til pekeren går videre (eller skjules).
  if (ut.hviler >= 0) {
    const k = b.nokler[ut.hviler];
    if (k.tips) {
      const a = b.fram[ut.hviler] + PEKERVALG.tipsEtter;
      const slutt = b.videre[ut.hviler];
      const inn = seg(t, a, a + PEKERVALG.tipsTon);
      const vekk = Number.isFinite(slutt) ? seg(t, slutt - PEKERVALG.tipsTon, slutt) : 0;
      const o = Math.min(inn, 1 - vekk);
      if (o > 0.001) ut.tips = { tekst: k.tips, opacity: o };
    }
  }
  return ut;
}

/** Tidene for alle klikk (også grip), til kontaktarkets --klikk og kontrollen av treff. */
export function klikktider(b: Pekerbane): { t: Sek; i: number }[] {
  const ut = [...b.trykk];
  for (const d of b.drag) ut.push({ t: b.nokler[d.grip].t, i: d.grip });
  return ut.sort((a, c) => a.t - c.t);
}
