/*
 * Landskapet på sporsiden: en rygg som stiger fra venstre
 * mot toppen til høyre, med én varde per modul. Grunnleggende står nede i dalen, Viderekommen i lia og Avansert mot
 * toppen. Ren geometri uten DOM og React, så testene kan bruke den direkte. Landskap.tsx tegner den.
 */
import type { Vardetilstand } from "../../kurs";

export type Landskapsvariant = "bred" | "smal";
type Punkt = readonly [number, number];

export interface Landskapsmal {
  /** viewBox: bredde og høyde. */
  w: number;
  h: number;
  /** Punktene ryggen går gjennom (glattes med glatt()). */
  kam: readonly Punkt[];
  /** De faste x-ene for tretten varder: seks i Grunnleggende, fire i Viderekommen og tre i Avansert. */
  x: readonly number[];
  /** Størrelsen på vardene og på varden på toppen. */
  s: number;
  topp: number;
  /** Granene: x og høyde. */
  graner: readonly (readonly [number, number])[];
}

/** Den brede tegningen (fra 641 px) og den smale (til og med 640 px). Tallene er fra skissen til forslag 1. */
export const LANDSKAP: Record<Landskapsvariant, Landskapsmal> = {
  bred: {
    w: 1200,
    h: 210,
    kam: [[0, 188], [160, 180], [420, 160], [640, 128], [840, 88], [1000, 44], [1022, 40], [1046, 46], [1200, 120]],
    x: [96, 170, 244, 318, 392, 466, 558, 632, 706, 780, 874, 948, 1022],
    s: 0.78,
    topp: 1.15,
    graner: [[30, 34], [52, 46], [470, 30], [488, 40], [1120, 34], [1142, 44], [1166, 30]],
  },
  smal: {
    w: 400,
    h: 180,
    kam: [[0, 160], [70, 152], [150, 136], [220, 114], [290, 82], [340, 46], [356, 40], [372, 46], [400, 72]],
    x: [22, 49, 75, 102, 129, 155, 189, 215, 242, 269, 302, 329, 356],
    s: 0.46,
    topp: 0.7,
    graner: [[386, 22], [8, 18]],
  },
};

const F = (n: number) => Math.round(n * 10) / 10;

/**
 * Glatter punktene (Catmull-Rom til kubiske Bézier-kurver). Gir stien `d` og `yVed(x)`, høyden på kurven i x, regnet
 * med lineær interpolasjon mellom tette prøvepunkter.
 */
export function glatt(pts: readonly Punkt[]): { d: string; yVed: (x: number) => number } {
  let d = `M${pts[0]![0]} ${pts[0]![1]}`;
  const prover: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6] as const;
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6] as const;
    d += `C${F(c1[0])} ${F(c1[1])} ${F(c2[0])} ${F(c2[1])} ${p2[0]} ${p2[1]}`;
    for (let k = i ? 1 : 0; k <= 40; k++) {
      const t = k / 40;
      const u = 1 - t;
      prover.push([
        u ** 3 * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * p2[0],
        u ** 3 * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * p2[1],
      ]);
    }
  }
  prover.sort((a, b) => a[0] - b[0]);
  const yVed = (x: number) => {
    if (x <= prover[0]![0]) return prover[0]![1];
    let lo = 0;
    let hi = prover.length - 1;
    if (x >= prover[hi]![0]) return prover[hi]![1];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (prover[m]![0] <= x) lo = m;
      else hi = m;
    }
    const [x0, y0] = prover[lo]!;
    const [x1, y1] = prover[hi]!;
    return x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  };
  return { d, yVed };
}

/** Ryggen for hver variant, regnet én gang. */
export const RYGG: Record<Landskapsvariant, ReturnType<typeof glatt>> = { bred: glatt(LANDSKAP.bred.kam), smal: glatt(LANDSKAP.smal.kam) };

/**
 * Hvor vardene står: de faste punktene for tretten varder, ellers jevnt fordelt langs ryggen mellom den første og den
 * siste faste x-en (retningene har nå 9, 14 og 19 moduler). Hver varde står på ryggen (y er yVed(x)).
 */
export function vardepunkter(antall: number, variant: Landskapsvariant): Punkt[] {
  const L = LANDSKAP[variant];
  const { yVed } = RYGG[variant];
  const fra = L.x[0]!;
  const til = L.x[L.x.length - 1]!;
  const xer = antall === L.x.length ? [...L.x] : Array.from({ length: Math.max(0, antall) }, (_, i) => (antall === 1 ? fra : fra + ((til - fra) * i) / (antall - 1)));
  return xer.map((x) => [x, yVed(x)] as const);
}

/** Størrelsen på varde `i`: den siste (toppen) er større. */
export function vardestorrelse(i: number, antall: number, variant: Landskapsvariant): number {
  const L = LANDSKAP[variant];
  return i === antall - 1 ? L.topp : L.s;
}

/**
 * Stien langs ryggen: heltrukket fram til neste varde (`gjort`) og stiplet videre opp til toppen (`igjen`). Når alt er
 * fullført, er hele stien `gjort`. Når ingenting er fullført, er hele stien `igjen`.
 */
export function stiDeler(variant: Landskapsvariant, tilstand: readonly Vardetilstand[]): { gjort?: string; igjen?: string } {
  const punkter = vardepunkter(tilstand.length, variant);
  if (!punkter.length) return {};
  const { yVed } = RYGG[variant];
  const neste = tilstand.indexOf("neste");
  const grense = neste >= 0 ? neste : tilstand.includes("framtid") ? tilstand.indexOf("framtid") : punkter.length - 1;
  const fra = punkter[0]![0];
  const til = punkter[grense]![0];
  const slutt = punkter[punkter.length - 1]![0];
  const sti = (a: number, b: number) => {
    const p: number[] = [];
    for (let x = a; x < b; x += 8) p.push(x);
    p.push(b);
    return p.map((x, i) => `${i ? "L" : "M"}${F(x)} ${F(yVed(x) - 1.5)}`).join("");
  };
  return { gjort: grense > 0 ? sti(fra, til) : undefined, igjen: til < slutt ? sti(til, slutt) : undefined };
}

/** Ringen rundt neste varde, i prosent av tegningen. Ingen ring når ingen modul er neste. */
export function ringplass(variant: Landskapsvariant, tilstand: readonly Vardetilstand[]): { left: number; top: number } | undefined {
  const i = tilstand.indexOf("neste");
  if (i < 0) return undefined;
  const L = LANDSKAP[variant];
  const [x, y] = vardepunkter(tilstand.length, variant)[i]!;
  const s = vardestorrelse(i, tilstand.length, variant);
  return { left: F((x / L.w) * 1000) / 10, top: F(((y - 14 * s) / L.h) * 1000) / 10 };
}

/**
 * Steinene i varden nedenfra: [bunn, topp, venstre, høyre, loddrett fuge (x) eller null]. Samme form som varde() i
 * scripts/laer-illustrasjoner.mjs.
 */
const STEINER: readonly (readonly [number, number, number, number, number | null])[] = [
  [0, 7.4, -10.4, 9.9, -1.4],
  [7.4, 13.6, -8.4, 9.0, 2.8],
  [13.6, 19.4, -7.9, 6.6, -2],
  [19.4, 25, -5.6, 6.4, 1.2],
  [25, 30.2, -4.9, 4, null],
  [30.2, 34.6, -3.1, 3.2, null],
];

/**
 * En varde: seks ujevne steiner stablet oppover, størst nederst. Hver stein buler ut på sidene, og omrisset går inn ved
 * fugene, så varden leses som en steinhaug. `kropp` er omrisset. `fuger` er linjene mellom steinene, bare når varden er
 * stor nok til at de synes.
 */
export function vardeform(x: number, y: number, s = 1): { kropp: string; fuger?: string } {
  // Stiene skrives relativt (l) og med korte tall, så landskapet holder seg lite i DOM også med 13 varder.
  const abs = ([dx, dy]: Punkt): Punkt => [F(x + dx * s), F(y - dy * s)];
  const relativ = (pts: Punkt[]) => {
    const a = pts.map(abs);
    return `M${tallrekke(a[0]!)}l${tallrekke(a.slice(1).flatMap(([px, py], i) => [px - a[i]![0], py - a[i]![1]]))}`;
  };
  const v: Punkt[] = [];
  const h: Punkt[] = [];
  STEINER.forEach(([b, t, l, r], i) => {
    const hoy = t - b;
    // Nederst står steinen bredt på bakken. Ellers er hjørnene avrundet inn mot fugen.
    v.push([l * (i ? 0.78 : 0.92), b + (i ? 0.5 : 0)], [l, b + hoy * 0.32], [l * 0.97, b + hoy * 0.68], [l * 0.8, t - 0.45]);
    h.unshift([r * 0.8, t - 0.45], [r * 0.98, b + hoy * 0.7], [r, b + hoy * 0.3], [r * (i ? 0.76 : 0.92), b + (i ? 0.5 : 0)]);
  });
  const [, t, l, r] = STEINER[STEINER.length - 1]!;
  const kropp = relativ([...v, [l * 0.45, t], [0.3, t + 0.3], [r * 0.45, t], ...h]) + "Z";
  if (s < 0.55) return { kropp };
  const linjer: [Punkt, Punkt][] = [];
  for (let i = 1; i < STEINER.length; i++) {
    const [b, , l2, r2] = STEINER[i]!;
    const [, , pl, pr] = STEINER[i - 1]!;
    // Fugen følger undersiden av steinen over, litt på skrå.
    linjer.push([[Math.max(l2, pl) * 0.8 + 0.4, b + (i % 2 ? 0.4 : -0.3)], [Math.min(r2, pr) * 0.8 - 0.4, b + (i % 2 ? -0.3 : 0.4)]]);
  }
  for (const [b, t2, , , fx] of STEINER) if (fx !== null) linjer.push([[fx, b + 0.7], [fx + 0.5, t2 - 0.7]]);
  return { kropp, fuger: linjer.map((linje) => relativ(linje)).join("") };
}

/** Et tall så kort som mulig i en sti: én desimal og uten 0 foran komma (-0.5 blir -.5). */
const kort = (n: number) => String(F(n)).replace(/^(-?)0\./, "$1.");
/** Tallene i en sti, med mellomrom bare der det trengs (ikke foran minus). */
function tallrekke(tall: readonly number[]): string {
  return tall.map(kort).reduce((ut, t, i) => ut + (i && !t.startsWith("-") ? " " : "") + t, "");
}

/** En gran: smal, lagdelt silhuett med foten i (x, y). */
export function granform(x: number, y: number, h: number): string {
  const w = h * 0.4;
  const p: Punkt[] = [
    [x, y - h], [x + w * 0.2, y - h * 0.74], [x + w * 0.1, y - h * 0.74], [x + w * 0.34, y - h * 0.48], [x + w * 0.18, y - h * 0.48],
    [x + w * 0.5, y - h * 0.14], [x + w * 0.06, y - h * 0.14], [x + w * 0.06, y], [x - w * 0.06, y], [x - w * 0.06, y - h * 0.14],
    [x - w * 0.5, y - h * 0.14], [x - w * 0.18, y - h * 0.48], [x - w * 0.34, y - h * 0.48], [x - w * 0.1, y - h * 0.74], [x - w * 0.2, y - h * 0.74],
  ];
  return p.map(([a, b], i) => `${i ? "L" : "M"}${F(a)} ${F(b)}`).join("") + "Z";
}

/** Gjør en verdi fra useId() om til en trygg del av en id i SVG (bare [A-Za-z0-9_-]). */
export function svgId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "");
}
