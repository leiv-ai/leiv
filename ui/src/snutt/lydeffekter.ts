/* =====================================================================
   Lydeffektene, laget fra bunnen: ingen lydfiler, bare tall (som i scripts/snutt-musikk.py).
   Ren TS uten Web Audio, så den samme koden lager lyden i spilleren (AudioBuffer) og på MP4-opptaket (effektspor).

   - tast / tastLav: filtrert støy + en dyp «kropp» + et lite etterklapp når tasten slippes (60 ms)
   - enter: det dype tastetrykket (spilles sterkere)
   - tikk: 1760 Hz, 10 ms
   - pling: A5 og så D6 (kvart opp), som en myk klokke i musikkens toneart
   - klikk: kort støy + 2300 Hz og 900 Hz
   - pop: en kort tone som glir ned (700 → 520 Hz for kort, 600 → 430 Hz for vinduer)
   - sus: filtrert støy som stiger (opp) eller faller (ned): overganger, vinduer som glir, melding sendt
   ===================================================================== */

import { VARIANTER, type Lydhendelse, type Lydnavn } from "./lydhendelser";
import { mulberry32 } from "./tid";

/** Hver lyd i flere varianter. For sus: [opp, ned] for hver variant etter hverandre. */
export type Lydbank = Record<Lydnavn, Float32Array[]>;

/* ---------- Hjelpere: støy og filtre ---------- */

/** Normalfordelt støy (Box–Muller) fra en generator med frø. */
function stoy(n: number, r: () => number): Float64Array {
  const x = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(1e-12, r());
    const v = r();
    const m = Math.sqrt(-2 * Math.log(u));
    x[i] = m * Math.cos(2 * Math.PI * v);
    if (i + 1 < n) x[i + 1] = m * Math.sin(2 * Math.PI * v);
  }
  return x;
}

/** Biquad (RBJ). Butterworth av andre orden med Q = 1/√2, som butter(2, …) i scipy. */
function biquad(x: Float64Array, type: "lav" | "hoy", fc: number, sr: number): Float64Array {
  const w = (2 * Math.PI * Math.min(fc, sr * 0.45)) / sr;
  const cos = Math.cos(w);
  const alfa = Math.sin(w) / (2 * Math.SQRT1_2);
  const a0 = 1 + alfa;
  const b1 = type === "lav" ? 1 - cos : -(1 + cos);
  const b0 = type === "lav" ? b1 / 2 : (1 + cos) / 2;
  const [B0, B1, B2, A1, A2] = [b0 / a0, b1 / a0, b0 / a0, (-2 * cos) / a0, (1 - alfa) / a0];
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = B0 * x[i] + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}
const lp = (x: Float64Array, fc: number, sr: number) => biquad(x, "lav", fc, sr);
const bp = (x: Float64Array, lo: number, hi: number, sr: number) => biquad(biquad(x, "hoy", lo, sr), "lav", hi, sr);
const lik = (r: () => number, a: number, b: number) => a + (b - a) * r();

/* ---------- Lydene (samme formler og tall som prøven) ---------- */

function tast(sr: number, r: () => number, lav: boolean): Float64Array {
  const n = Math.round(0.06 * sr);
  const fc = lav ? lik(r, 900, 1200) : lik(r, 1800, 2600);
  const tau = lik(r, 0.006, 0.01);
  const s = bp(stoy(n, r), fc * 0.6, fc * 1.6, sr);
  const kropp = lik(r, 300, 380);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    s[i] = s[i] * Math.exp(-t / tau) + Math.sin(2 * Math.PI * kropp * t) * Math.exp(-t / 0.015) * (lav ? 0.45 : 0.25);
  }
  // Et lite etterklapp når tasten slippes.
  const k = Math.round(lik(r, 0.028, 0.04) * sr);
  const klapp = bp(stoy(n - k, r), 2500, 7000, sr);
  for (let i = 0; i < n - k; i++) s[k + i] += klapp[i] * Math.exp(-i / sr / 0.003) * 0.25;
  const styrke = lik(r, 0.7, 1.0);
  for (let i = 0; i < n; i++) s[i] *= styrke;
  return s;
}

function tikk(sr: number): Float64Array {
  const n = Math.round(0.04 * sr);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    s[i] = Math.sin(2 * Math.PI * 1760 * t) * Math.exp(-t / 0.01) * Math.min(1, t / 0.002);
  }
  return s;
}

/** Myk klokke: nesten harmoniske deltoner med ulik demping (klokke() i prøven). Ett steg per deltone (lagLydbankSteg). */
function* klokke(sr: number, r: () => number, midi: number, styrke: number, lengde: number, tau: number): Generator<void, Float64Array> {
  const f = 440 * 2 ** ((midi - 69) / 12);
  const n = Math.round(lengde * sr);
  const s = new Float64Array(n);
  for (const [forhold, amp, dm] of [[1, 1, 1], [2, 0.28, 1.7], [3, 0.08, 2.6], [4.07, 0.06, 3.4], [5.43, 0.025, 4.5]]) {
    if (f * forhold > 12000) continue;
    const fase = lik(r, 0, 6.3);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      s[i] += amp * Math.sin(2 * Math.PI * f * forhold * t + fase) * Math.exp((-t * dm) / tau);
    }
    yield;
  }
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    s[i] *= Math.min(1, t / 0.006) * Math.max(0, Math.min(1, (lengde - t) / 0.3)) * styrke;
  }
  return s;
}

function* pling(sr: number, r: () => number): Generator<void, Float64Array> {
  const s = new Float64Array(Math.round(2.2 * sr));
  for (const [dt, midi, v] of [[0, 81, 0.7], [0.09, 86, 0.55]]) {
    const k = yield* klokke(sr, r, midi, v, 2.0, 0.7);
    const i0 = Math.round(dt * sr);
    for (let i = 0; i < k.length && i0 + i < s.length; i++) s[i0 + i] += k[i];
  }
  return s;
}

function klikk(sr: number, r: () => number): Float64Array {
  const n = Math.round(0.05 * sr);
  const s = bp(stoy(n, r), 1500, 6000, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    s[i] = s[i] * Math.exp(-t / 0.004) * 0.8 + Math.sin(2 * Math.PI * 2300 * t) * Math.exp(-t / 0.006) * 0.35 + Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t / 0.012) * 0.25;
  }
  return s;
}

function pop(sr: number, f0: number, f1: number): Float64Array {
  const n = Math.round(0.09 * sr);
  const s = new Float64Array(n);
  let fase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    fase += (2 * Math.PI * (f0 + ((f1 - f0) * i) / (n - 1))) / sr;
    s[i] = Math.sin(fase) * Math.exp(-t / 0.025) * Math.min(1, t / 0.003);
  }
  return s;
}

/** Pust av filtrert støy: vinduer som glir, overganger og meldinger som sendes (sus() i prøven). */
function sus(sr: number, r: () => number, varighet: number, lo: number, hi: number, opp: boolean): Float64Array {
  const n = Math.round(varighet * sr);
  const st = stoy(n, r);
  const a = lp(st, hi, sr);
  const b = lp(st, lo, sr);
  const blank = opp ? bp(st, hi * 0.7, hi * 1.6, sr) : bp(st, lo * 1.5, lo * 3, sr);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = i / sr / varighet;
    const env = Math.sin(Math.PI * Math.min(1, p)) ** 2;
    s[i] = ((a[i] - b[i]) * 0.6 + blank[i] * (opp ? p : 1 - p) * 0.4) * env;
  }
  return s;
}

const SUS: Record<"susOvergang" | "susVindu" | "susKort" | "susSendt", [number, number, number]> = {
  susOvergang: [1.0, 200, 3000],
  susVindu: [0.8, 250, 2400],
  susKort: [0.5, 300, 2600],
  susSendt: [0.45, 600, 4000],
};

/**
 * Lydbanken litt etter litt: én lyd per steg, i samme rekkefølge og med samme frø som lagLydbank (samme lyd). Hver lyd
 * legges i `bank` når alle variantene er laget. Spilleren lager banken slik mellom bildene, så filmen ikke hakker.
 */
export function* lagLydbankSteg(sr: number, fro = 20261201, bank: Partial<Lydbank> = {}): Generator<void, Lydbank> {
  const r = mulberry32(fro);
  function* flere(navn: Lydnavn, n: number, lag: (i: number) => Float64Array | Generator<void, Float64Array>): Generator<void> {
    const liste: Float32Array[] = [];
    for (let i = 0; i < n; i++) {
      if (i > 0) yield;
      const x = lag(i);
      liste.push(Float32Array.from(x instanceof Float64Array ? x : yield* x));
    }
    bank[navn] = liste;
    yield;
  }
  yield* flere("tast", VARIANTER.tast, () => tast(sr, r, false));
  yield* flere("tastLav", VARIANTER.tastLav, () => tast(sr, r, true));
  yield* flere("enter", VARIANTER.enter, () => tast(sr, r, true));
  yield* flere("tikk", 1, () => tikk(sr));
  yield* flere("pling", 1, () => pling(sr, r));
  yield* flere("klikk", VARIANTER.klikk, () => klikk(sr, r));
  const pops: [number, number][] = [[700, 520], [600, 430]];
  yield* flere("pop", pops.length, (i) => pop(sr, ...pops[i]));
  for (const navn of Object.keys(SUS) as (keyof typeof SUS)[]) {
    const [v, lo, hi] = SUS[navn];
    // [opp, ned] for hver variant.
    yield* flere(navn, VARIANTER[navn] * 2, (i) => sus(sr, r, v, lo, hi, i % 2 === 0));
  }
  return bank as Lydbank;
}

/** Alle lydene ved samplingsfrekvensen `sr`. Samme frø gir samme lyd. */
export function lagLydbank(sr: number, fro = 20261201): Lydbank {
  const steg = lagLydbankSteg(sr, fro);
  for (;;) {
    const x = steg.next();
    if (x.done) return x.value;
  }
}

/** Lyden til en hendelse (fra lydbanken her, eller den samme banken som AudioBuffer i spilleren). */
export function lydFor<T>(bank: Record<Lydnavn, T[]>, h: Pick<Lydhendelse, "lyd" | "variant" | "opp">): T {
  const liste = bank[h.lyd];
  if (h.lyd.startsWith("sus")) return liste[(h.variant % (liste.length / 2)) * 2 + (h.opp === false ? 1 : 0)];
  return liste[h.variant % liste.length];
}

/** Konstant-effekt panorering, som StereoPannerNode for en monolyd (og legg() i prøven). */
export function panorering(pan: number): [number, number] {
  const x = ((Math.max(-1, Math.min(1, pan)) + 1) / 2) * (Math.PI / 2);
  return [Math.cos(x), Math.sin(x)];
}

/**
 * Hele effektsporet for filmen (eller et utsnitt fra `fra` til `til`) som to kanaler ved `sr`. Brukes på MP4-opptaket,
 * der lyden må ligge ferdig i en fil. I spilleren spilles de samme lydene med Web Audio i takt med klokken.
 */
export function effektspor(hendelser: readonly Lydhendelse[], fra: number, til: number, sr: number, bank: Lydbank = lagLydbank(sr)): [Float32Array, Float32Array] {
  const n = Math.max(0, Math.round((til - fra) * sr));
  const v = new Float32Array(n);
  const h = new Float32Array(n);
  for (const e of hendelser) {
    const lyd = lydFor(bank, e);
    const i0 = Math.round((e.t - fra) * sr);
    if (i0 >= n || i0 + lyd.length <= 0) continue;
    const [gv, gh] = panorering(e.pan);
    for (let i = Math.max(0, -i0); i < lyd.length && i0 + i < n; i++) {
      v[i0 + i] += lyd[i] * e.styrke * gv;
      h[i0 + i] += lyd[i] * e.styrke * gh;
    }
  }
  return [v, h];
}

/** To kanaler som 16-bit PCM (little-endian, flettet), for ffmpeg (-f s16le -ac 2). */
export function pcm16(kanaler: [Float32Array, Float32Array]): Uint8Array {
  const [v, h] = kanaler;
  const ut = new DataView(new ArrayBuffer(v.length * 4));
  for (let i = 0; i < v.length; i++) {
    ut.setInt16(i * 4, Math.round(Math.max(-1, Math.min(1, v[i])) * 32767), true);
    ut.setInt16(i * 4 + 2, Math.round(Math.max(-1, Math.min(1, h[i])) * 32767), true);
  }
  return new Uint8Array(ut.buffer);
}
