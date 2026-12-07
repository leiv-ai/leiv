/* =====================================================================
   Tid i snuttene: kurver, hjelpere for progresjon, deterministisk tilfeldighet, skrivetider,
   pekerens reisetid, kameraets zoom og klemming, og scenetider, overganger og kapitler.
   Ren TS uten DOM. Ingen Date.now(), performance.now() eller Math.random(): alt er en funksjon av t.
   ===================================================================== */

import type { Kapittel, Kurve, Overgang, Scene, Sek, Snutt } from "./format";
import { TIDSREGLER, lesetid } from "./regler";

export { lesetid };

/* ---------- Grunnfunksjoner ---------- */

export const clamp = (x: number, min = 0, max = 1) => (x < min ? min : x > max ? max : x);
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
/** Brøkdelen av x (alltid 0 ≤ … < 1, også for negative tall). */
export const frac = (x: number) => x - Math.floor(x);
/** Hvor langt t har kommet fra a til b, mellom 0 og 1. */
export function seg(t: number, a: number, b: number): number {
  if (b <= a) return t >= b ? 1 : 0;
  return clamp((t - a) / (b - a));
}
/**
 * Synlighet 0–1 for noe som står fra `fra` til `til`: stiger over `inn` s etter `fra` og faller over `ut` s før `til`.
 * Med kurve brukes den på begge sider (standard lineær).
 */
export function innUt(t: number, fra: number, til: number, inn: number, ut: number, kurve: (p: number) => number = (p) => p): number {
  if (t < fra || t > til) return 0;
  const a = inn > 0 ? kurve(seg(t, fra, fra + inn)) : 1;
  const b = ut > 0 ? kurve(1 - seg(t, til - ut, til)) : 1;
  return Math.min(a, b);
}

/* ---------- Kurver (0 → 0, 1 → 1) ---------- */

/** Overskuddet i «pop» er 2 %: c er valgt slik at maks er 1,02. */
const POP_C = 0.7426;

export const KURVER: Record<Kurve, (p: number) => number> = {
  lin: (p) => p,
  /** Som cubic-bezier(0.37, 0, 0.63, 1): uttoning, langsom drift, pust. */
  sine: (p) => (1 - Math.cos(Math.PI * p)) / 2,
  /** Som cubic-bezier(0.65, 0, 0.35, 1): kameraflytt. */
  cubic: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  /** Som cubic-bezier(0.33, 1, 0.68, 1): ting som kommer inn. */
  ut: (p) => 1 - Math.pow(1 - p, 3),
  /** Som cubic-bezier(0.25, 1, 0.5, 1): store ting som legger seg. */
  utmyk: (p) => 1 - Math.pow(1 - p, 4),
  /** Quintic smootherstep: pekerens reise. */
  mjuk: (p) => p * p * p * (p * (p * 6 - 15) + 10),
  /** Som cubic-bezier(0.32, 0, 0.67, 0): når noe forlater bildet raskt. */
  inn: (p) => p * p * p,
  /** Små haker og brikker: går 2 % forbi målet og tilbake. */
  pop: (p) => {
    const u = p - 1;
    return 1 + (POP_C + 1) * u * u * u + POP_C * u * u;
  },
};

/** Kurven med navnet, brukt på p (klemt til 0–1). */
export function kurve(navn: Kurve | undefined, p: number, standard: Kurve = "cubic"): number {
  const x = clamp(p);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return KURVER[navn ?? standard](x);
}

/** Standardvarighetene (sekunder). */
export const VARIGHET = {
  mikro: 0.15,
  inn: 0.35,
  kort: 0.5,
  vindu: 0.8,
  kamera: 1.2,
  pust: 0.5,
} as const;

/* ---------- Deterministisk tilfeldighet ---------- */

/** Heltallshash (32 bit) av et heltall. Samme svar i alle nettlesere. */
export function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}
/** hash(n) som et tall i [0, 1). */
export const hash01 = (n: number) => hash(n) / 4294967296;

/** Frø fra en tekst (FNV-1a), for eksempel elementets id. */
export function froFraTekst(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Liten, rask generator med frø. Gir tall i [0, 1). */
export function mulberry32(fro: number): () => number {
  let a = fro >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Skriving og ordstrøm ---------- */

export const SKRIVING = {
  /** Tegn per sekund når `fart` mangler. */
  fart: 18,
  /** ± andel av snittiden per tegn. */
  jitter: 0.35,
  mellomrom: 0.03,
  skilletegn: 0.18,
  /** Markøren står fast så lenge etter siste tast, og blinker så med denne perioden. */
  markorHold: 0.45,
  markorPeriode: 1.06,
  /** Tilbaketast og ord i strømmen. */
  slettFart: 30,
  ordPerSek: 14,
} as const;

const SKILLETEGN = /[.,;:!?…]/;

/**
 * Når hvert tegn i teksten kommer, i sekunder fra skrivestart. tider[0] = 0 (første tegn kommer straks).
 * Snittet er 1/fart per tegn, ±35 % jitter fra hash, +0,03 s før et mellomrom og +0,18 s etter skilletegn.
 */
export function skrivetider(tekst: string, fart: number = SKRIVING.fart, fro = 0): number[] {
  const tegn = Array.from(tekst);
  const snitt = 1 / (fart > 0 ? fart : SKRIVING.fart);
  const ut: number[] = [];
  let t = 0;
  for (let i = 0; i < tegn.length; i++) {
    if (i > 0) {
      let d = snitt * (1 + SKRIVING.jitter * (2 * hash01(fro + i * 7919) - 1));
      if (tegn[i] === " ") d += SKRIVING.mellomrom;
      if (SKILLETEGN.test(tegn[i - 1])) d += SKRIVING.skilletegn;
      t += d;
    }
    ut.push(t);
  }
  return ut;
}

/** Hvor mange tegn som står etter `dt` sekunder med skriving. */
export function tegnSkrevet(tider: number[], dt: number): number {
  if (dt < 0) return 0;
  let lo = 0;
  let hi = tider.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (tider[m] <= dt) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Synlig markør (blinker med periode 1,06 s når det er gått 0,45 s siden siste tast). */
export function markorSynlig(sidenSisteTast: number): boolean {
  if (sidenSisteTast < SKRIVING.markorHold) return true;
  return frac((sidenSisteTast - SKRIVING.markorHold) / SKRIVING.markorPeriode) < 0.5;
}

/** Når hvert ord i en strøm kommer (Leiv-svar). Snitt 1/ordPerSek, ±25 % jitter. 0 ord/s = alt med en gang. */
export function ordtider(tekst: string, ordPerSek: number = SKRIVING.ordPerSek, fro = 0): number[] {
  const ord = tekst.trim().split(/\s+/).filter(Boolean);
  if (!(ordPerSek > 0)) return ord.map(() => 0);
  const snitt = 1 / ordPerSek;
  const ut: number[] = [];
  let t = 0;
  for (let i = 0; i < ord.length; i++) {
    if (i > 0) t += snitt * (1 + 0.25 * (2 * hash01(fro + i * 104729) - 1));
    ut.push(t);
  }
  return ut;
}

/* ---------- Pekeren ---------- */

export const PEKER = {
  /** Reisetid = grunn + avstand / fart, mellom min og maks. */
  grunn: 0.45,
  fart: 2400,
  min: 0.5,
  maks: 1.1,
  /** Bue: kontrollpunktet ligger 8 % av avstanden til siden (siden veksler). */
  bue: 0.08,
  forsprang: TIDSREGLER.pekerForsprang,
  /** Mikrodrift ±1,1 sp, dempet til 0 innen 0,6 s fra et klikk. */
  drift: 1.1,
  driftDemping: 0.6,
  /** Trykk: skala 0,86, inn 0,08 s og ut 0,2 s. Krusning 7 → 28 sp på 0,35 s. */
  trykkSkala: 0.86,
  trykkInn: 0.08,
  trykkUt: 0.2,
  krusningFra: 7,
  krusningTil: 28,
  krusningTid: 0.35,
} as const;

/** Reisetiden for en avstand i sp: 0,45 s + avstand / 2400, mellom 0,5 og 1,1 s. */
export function reisetid(avstand: number): Sek {
  return clamp(PEKER.grunn + Math.abs(avstand) / PEKER.fart, PEKER.min, PEKER.maks);
}

/** Når pekeren må være framme for en nøkkel (med klikk 0,25 s før t). */
export function ankomst(n: { t: Sek; handling?: string }): Sek {
  return n.t - (n.handling === "klikk" || n.handling === "dobbeltklikk" || n.handling === "grip" ? PEKER.forsprang : 0);
}

/**
 * Reisen fra et punkt til et annet: starter så sent som mulig. Er det for lite tid, starter den
 * når forrige nøkkel er ferdig og går fortere.
 */
export function pekerreise(fraT: Sek, ankomstT: Sek, avstand: number): { start: Sek; slutt: Sek } {
  const r = reisetid(avstand);
  return { start: Math.max(fraT, ankomstT - r), slutt: ankomstT };
}

/** Punktet på pekerbanen (kvadratisk Bézier med bue på 8 % av avstanden). `side` er 1 eller −1. */
export function pekerpunkt(a: [number, number], b: [number, number], p: number, side: 1 | -1 = 1): [number, number] {
  const u = KURVER.mjuk(clamp(p));
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const kx = (a[0] + b[0]) / 2 - dy * PEKER.bue * side;
  const ky = (a[1] + b[1]) / 2 + dx * PEKER.bue * side;
  const v = 1 - u;
  return [v * v * a[0] + 2 * v * u * kx + u * u * b[0], v * v * a[1] + 2 * v * u * ky + u * u * b[1]];
}

/** Skala for trykket rundt et klikk ved `klikkT` (1 → 0,86 på 0,08 s, tilbake på 0,2 s). */
export function trykkskala(t: Sek, klikkT: Sek): number {
  const dt = t - klikkT;
  if (dt < -PEKER.trykkInn || dt > PEKER.trykkUt) return 1;
  const p = dt < 0 ? 1 - seg(dt, -PEKER.trykkInn, 0) : seg(dt, 0, PEKER.trykkUt);
  return lerp(PEKER.trykkSkala, 1, KURVER.sine(p));
}

/* ---------- Kameraet ---------- */

export const SCENE = { bredde: 1920, hoyde: 1080 } as const;

export interface Kamerastand {
  /** Fokuspunktet i sp (midten av det som vises). */
  x: number;
  y: number;
  zoom: number;
}
/** En kameranøkkel med målet ferdig målt (motoren slår opp ankeret). */
export interface MaltKameranokkel {
  t: Sek;
  x: number;
  y: number;
  zoom: number;
  kurve?: Kurve;
}

/** Zoom mellom to verdier, interpolert i log-rom (jevn opplevd fart). */
export function logZoom(z0: number, z1: number, p: number): number {
  return Math.exp(lerp(Math.log(z0), Math.log(z1), p));
}

/** Klemmer fokus slik at scenekanten aldri vises: x ∈ [960/z, 1920 − 960/z], y tilsvarende. Zoom under 1 blir 1. */
export function klemKamera(k: Kamerastand): Kamerastand {
  const zoom = Math.max(1, k.zoom);
  const hx = SCENE.bredde / 2 / zoom;
  const hy = SCENE.hoyde / 2 / zoom;
  return { x: clamp(k.x, hx, SCENE.bredde - hx), y: clamp(k.y, hy, SCENE.hoyde - hy), zoom };
}

/**
 * Kameraet ved t (scenetid). Før første nøkkel: første nøkkel. Etter siste: siste. Uten nøkler: hele scenen.
 * Bevegelsen mot en nøkkel bruker nøkkelens kurve (standard cubic). Redusert bevegelse: hopp midt mellom nøklene.
 */
export function kameraVed(nokler: MaltKameranokkel[], t: Sek, redusert = false): Kamerastand {
  if (!nokler.length) return { x: SCENE.bredde / 2, y: SCENE.hoyde / 2, zoom: 1 };
  if (t <= nokler[0].t) return klemKamera(nokler[0]);
  for (let i = 1; i < nokler.length; i++) {
    const a = nokler[i - 1];
    const b = nokler[i];
    if (t >= b.t) continue;
    const p = redusert ? (t < (a.t + b.t) / 2 ? 0 : 1) : kurve(b.kurve, seg(t, a.t, b.t), "cubic");
    return klemKamera({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), zoom: logZoom(a.zoom, b.zoom, p) });
  }
  return klemKamera(nokler[nokler.length - 1]);
}

/** CSS-transform for .sn-verden: translate(960, 540) scale(z) translate(−x, −y). */
export function kameraTransform(k: Kamerastand): string {
  const tx = SCENE.bredde / 2 - k.zoom * k.x;
  const ty = SCENE.hoyde / 2 - k.zoom * k.y;
  return `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${k.zoom.toFixed(4)})`;
}

/* ---------- Scener, overganger og kapitler ---------- */

export interface Scenetid {
  id: string;
  indeks: number;
  start: Sek;
  slutt: Sek;
}

/** Global start og slutt for hver scene. `start` kan utelates: da følger scenen rett etter forrige. */
export function scenetider(scener: Pick<Scene, "id" | "start" | "varighet">[]): Scenetid[] {
  let slutt = 0;
  return scener.map((s, indeks) => {
    const start = s.start ?? slutt;
    slutt = start + s.varighet;
    return { id: s.id, indeks, start, slutt };
  });
}

/** Indeksen til scenen som vises ved global tid t (siste scene etter slutten). */
export function sceneVed(tider: Scenetid[], t: Sek): number {
  for (let i = tider.length - 1; i >= 0; i--) if (t >= tider[i].start) return i;
  return 0;
}

export const OVERGANG = {
  via: 0.4,
  ton: 0.4,
  skyv: 0.4,
  gardin: 0.8,
  kutt: 0,
  /** «via»: gammel scene tones ut 0–42 %, ny tones inn 30–100 %. */
  viaUt: 0.42,
  viaInn: 0.3,
  /** «skyv»: den nye scenen glir så mange sp opp. */
  skyvAvstand: 24,
  /** «gardin»: myk maskekant (andel av bredden). */
  gardinKant: 0.14,
} as const;

/**
 * Overgangen inn i en scene med varighet. Første scene: kutt. Mellom natt og flate: gardin 0,8 s.
 * Ellers via 0,4 s. Oppgitt type uten varighet får standardvarigheten for typen.
 */
export function overgangFor(scene: Pick<Scene, "bakgrunn" | "overgang">, forrige?: Pick<Scene, "bakgrunn">): Required<Overgang> {
  if (scene.overgang) return { type: scene.overgang.type, varighet: scene.overgang.varighet ?? OVERGANG[scene.overgang.type] };
  if (!forrige) return { type: "kutt", varighet: 0 };
  const natt = (s: Pick<Scene, "bakgrunn">) => (s.bakgrunn ?? "flate") === "natt";
  return natt(scene) !== natt(forrige) ? { type: "gardin", varighet: OVERGANG.gardin } : { type: "via", varighet: OVERGANG.via };
}

/**
 * Hvordan den gamle og den nye scenen ser ut ved fremdrift p (0–1) i overgangen.
 * `gardin` er fremdriften for masken (motoren tegner kanten). `nyY` er forskyvningen i sp for «skyv».
 */
export function overgangsverdier(type: Overgang["type"], p: number): { gammel: number; ny: number; nyY: number; gardin?: number } {
  const x = clamp(p);
  switch (type) {
    case "kutt":
      return { gammel: 0, ny: 1, nyY: 0 };
    case "ton":
      return { gammel: 1 - KURVER.sine(x), ny: KURVER.sine(x), nyY: 0 };
    case "via":
      return { gammel: 1 - KURVER.sine(seg(x, 0, OVERGANG.viaUt)), ny: KURVER.sine(seg(x, OVERGANG.viaInn, 1)), nyY: 0 };
    case "skyv":
      return { gammel: 1, ny: KURVER.ut(x), nyY: OVERGANG.skyvAvstand * (1 - KURVER.ut(x)) };
    case "gardin":
      return { gammel: 1, ny: 1, nyY: 0, gardin: KURVER.cubic(x) };
  }
}

/** Indeksen til kapitlet ved global tid t. */
export function kapittelVed(kapitler: Pick<Kapittel, "start">[], t: Sek): number {
  for (let i = kapitler.length - 1; i >= 0; i--) if (t >= kapitler[i].start) return i;
  return 0;
}

/** Alle bildetekster med global tid. */
export function globaleBildetekster(snutt: Pick<Snutt, "scener">): { fra: Sek; til: Sek; tekst: string }[] {
  const tider = scenetider(snutt.scener);
  const ut: { fra: Sek; til: Sek; tekst: string }[] = [];
  snutt.scener.forEach((sc, i) => {
    const samle = (elementer: Scene["elementer"]) => {
      for (const e of elementer) {
        if (e.type === "bildetekst") ut.push({ fra: tider[i].start + (e.fra ?? 0), til: tider[i].start + (e.til ?? sc.varighet), tekst: e.tekst });
        if (e.type === "gruppe") samle(e.barn);
      }
    };
    samle(sc.elementer);
  });
  return ut.sort((a, b) => a.fra - b.fra);
}

/** Stillbildet for et kapittel: `stillbilde`, ellers midt i den siste bildeteksten som starter i kapitlet, ellers midt i kapitlet. */
export function stillbildeFor(snutt: Pick<Snutt, "scener" | "kapitler" | "varighet">, indeks: number): Sek {
  const k = snutt.kapitler[indeks];
  if (k.stillbilde !== undefined) return k.stillbilde;
  const slutt = snutt.kapitler[indeks + 1]?.start ?? snutt.varighet;
  const i = globaleBildetekster(snutt).filter((b) => b.fra >= k.start && b.fra < slutt);
  const siste = i[i.length - 1];
  // Midt i den delen av bildeteksten som ligger i kapitlet (en bildetekst kan vare litt inn i neste).
  return siste ? (siste.fra + Math.min(siste.til, slutt)) / 2 : (k.start + slutt) / 2;
}

/** Bildet før start: `plakat`, ellers slutten av tittelkortet − 0,5 s, ellers 0. */
export function plakatFor(snutt: Pick<Snutt, "scener" | "plakat">): Sek {
  if (snutt.plakat !== undefined) return snutt.plakat;
  const tider = scenetider(snutt.scener);
  for (let i = 0; i < snutt.scener.length; i++) {
    const sc = snutt.scener[i];
    const kort = sc.elementer.find((e) => e.type === "tittelkort");
    if (kort) return Math.max(0, tider[i].start + (kort.til ?? sc.varighet) - 0.5);
  }
  return 0;
}
