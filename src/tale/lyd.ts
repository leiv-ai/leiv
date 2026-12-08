/**
 * Lyd inn til talegjenkjenningen: WAV-kontroll (16 kHz, mono, 16-bit PCM) og stillhetssperre.
 * Nettleseren tar opp og lager WAV selv (se ui/public/opptak-prosessor.js), så serveren godtar bare det formatet.
 */

/** Feil med en kort norsk melding som kan vises direkte, og HTTP-statusen den skal gi. */
export class Talefeil extends Error {
  constructor(
    melding: string,
    readonly status: 400 | 409 | 413 | 503 = 400,
  ) {
    super(melding);
    this.name = "Talefeil";
  }
}

export const SAMPLINGSRATE = 16_000;
/** Lengste opptak nettleseren lager er 3 minutter. Litt slingringsmonn for avrunding ved resampling. */
export const MAKS_SEKUNDER = 180;
const MARGIN_SEKUNDER = 2;

export interface Lyd {
  /** Lyden som flyttall i [-1, 1]. */
  samples: Float32Array;
  samplingsrate: number;
  sekunder: number;
}

/**
 * Leser en WAV-fil og sjekker at den er 16 kHz, mono, 16-bit PCM. Alt annet gir Talefeil (400).
 * Tåler ekstra deler (LIST o.l.), WAVE_FORMAT_EXTENSIBLE med PCM og en datadel med feil lengde (strømmede opptak).
 */
export function lesWav(buf: Buffer): Lyd {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Talefeil("Opptaket er ikke en WAV-fil.");
  }
  let fmt: { format: number; kanaler: number; rate: number; bits: number } | undefined;
  let data: Buffer | undefined;
  let o = 12;
  while (o + 8 <= buf.length) {
    const id = buf.toString("ascii", o, o + 4);
    const storrelse = buf.readUInt32LE(o + 4);
    const start = o + 8;
    const slutt = Math.min(buf.length, start + storrelse);
    if (id === "fmt " && slutt - start >= 16) {
      let format = buf.readUInt16LE(start);
      // WAVE_FORMAT_EXTENSIBLE: det egentlige formatet står først i SubFormat-GUID-en.
      if (format === 0xfffe && slutt - start >= 26) format = buf.readUInt16LE(start + 24);
      fmt = { format, kanaler: buf.readUInt16LE(start + 2), rate: buf.readUInt32LE(start + 4), bits: buf.readUInt16LE(start + 14) };
    } else if (id === "data" && !data) {
      data = buf.subarray(start, slutt);
    }
    o = start + storrelse + (storrelse & 1);
  }
  if (!fmt || !data) throw new Talefeil("Opptaket er ødelagt (mangler lyddata).");
  if (fmt.format !== 1 || fmt.kanaler !== 1 || fmt.rate !== SAMPLINGSRATE || fmt.bits !== 16) {
    const fikk = [
      fmt.format === 1 ? undefined : "ikke PCM",
      `${(fmt.rate / 1000).toLocaleString("nb-NO", { maximumFractionDigits: 1 })} kHz`,
      fmt.kanaler === 1 ? "mono" : `${fmt.kanaler} kanaler`,
      `${fmt.bits}-bit`,
    ].filter(Boolean);
    throw new Talefeil(`Feil lydformat (${fikk.join(", ")}). Leiv trenger WAV med 16 kHz, mono, 16-bit.`);
  }
  const antall = Math.floor(data.length / 2);
  if (antall === 0) throw new Talefeil("Opptaket er tomt.");
  const sekunder = antall / SAMPLINGSRATE;
  if (sekunder > MAKS_SEKUNDER + MARGIN_SEKUNDER) throw new Talefeil("Opptaket er for langt (maks 3 minutter).");
  const samples = new Float32Array(antall);
  for (let i = 0; i < antall; i++) samples[i] = data.readInt16LE(i * 2) / 32768;
  return { samples, samplingsrate: SAMPLINGSRATE, sekunder };
}

/** Lager en 16-bit mono WAV (44 byte header). Verdiene klippes til [-1, 1] før de gjøres om til heltall. */
export function lagWav(samples: Float32Array, samplingsrate = SAMPLINGSRATE): Buffer {
  const dataBytes = samples.length * 2;
  const b = Buffer.alloc(44 + dataBytes);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(36 + dataBytes, 4);
  b.write("WAVE", 8, "ascii");
  b.write("fmt ", 12, "ascii");
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(samplingsrate, 24);
  b.writeUInt32LE(samplingsrate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36, "ascii");
  b.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    b.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2);
  }
  return b;
}

/* ---------- Stillhetssperre ---------- */

/** Under dette nivået (RMS for hele opptaket) regnes alt som stillhet. Omtrent -54 dBFS. */
export const RMS_TERSKEL = 0.002;
/** Så mye tale må det minst være før opptaket sendes til gjenkjenning. */
export const MIN_TALE_SEKUNDER = 0.4;
/** Grensene for når et kort vindu regnes som tale (omtrent -44 og -34 dBFS). */
const VINDU_MIN = 0.006;
const VINDU_MAKS = 0.02;
const VINDU_SEKUNDER = 0.02;

export interface Talevurdering {
  /** RMS for hele opptaket. */
  rms: number;
  /** Hvor mange sekunder som ligger over taleterskelen. */
  taleSekunder: number;
  harTale: boolean;
}

/**
 * Sjekker om det er tale i opptaket før det går til modellen. Whisper finner gjerne på hele setninger når det er stille
 * (NB-Whisper base skrev «Hun har sagt ja til å følge med på regjeringen.» på 4 sekunder stillhet).
 *
 * Opptaket deles i vinduer på 20 ms. Et vindu er tale når det er tydelig sterkere enn bakgrunnen (3 ganger
 * 20-persentilen), men grensen holdes mellom -44 og -34 dBFS, slik at jevn tale uten pauser også teller.
 */
export function vurderTale(samples: Float32Array, samplingsrate = SAMPLINGSRATE): Talevurdering {
  if (!samples.length) return { rms: 0, taleSekunder: 0, harTale: false };
  const { vindu, nivaer, terskel, rms } = vinduer(samples, samplingsrate);
  const taleSekunder = (nivaer.filter((n) => n > terskel).length * vindu) / samplingsrate;
  return { rms, taleSekunder, harTale: rms >= RMS_TERSKEL && taleSekunder >= MIN_TALE_SEKUNDER };
}

/** Nivået i hvert 20 ms-vindu, og grensen for når et vindu regnes som tale (se vurderTale). */
function vinduer(samples: Float32Array, samplingsrate: number): { vindu: number; nivaer: number[]; terskel: number; rms: number } {
  const vindu = Math.max(1, Math.round(samplingsrate * VINDU_SEKUNDER));
  const nivaer: number[] = [];
  let sum = 0;
  for (let start = 0; start < samples.length; start += vindu) {
    const slutt = Math.min(samples.length, start + vindu);
    let s = 0;
    for (let i = start; i < slutt; i++) s += samples[i] * samples[i];
    sum += s;
    nivaer.push(Math.sqrt(s / (slutt - start)));
  }
  const rms = Math.sqrt(sum / samples.length);
  const sortert = [...nivaer].sort((a, b) => a - b);
  const gulv = sortert[Math.floor(sortert.length * 0.2)] ?? 0;
  const terskel = Math.min(VINDU_MAKS, Math.max(VINDU_MIN, gulv * 3));
  return { vindu, nivaer, terskel, rms };
}

/** Stillhet som får stå igjen før første og etter siste ord, så svake start- og sluttlyder ikke klippes. */
const MARGIN_FOR_SEKUNDER = 0.8;
const MARGIN_ETTER_SEKUNDER = 1.5;

/**
 * Klipper bort lang stillhet før første og etter siste ord, med god margin. Whisper skriver gjerne «.» for et stille
 * 30-sekundersstykke, som ga «Kari..» når opptaket gikk videre etter at brukeren hadde sluttet å snakke. Det sparer
 * også regnetid. Gir samme lyd tilbake når det ikke er noe å klippe.
 */
export function beskjaerStillhet(samples: Float32Array, samplingsrate = SAMPLINGSRATE): Float32Array {
  if (!samples.length) return samples;
  const { vindu, nivaer, terskel } = vinduer(samples, samplingsrate);
  const forste = nivaer.findIndex((n) => n > terskel);
  if (forste < 0) return samples;
  let siste = nivaer.length - 1;
  while (siste > forste && !(nivaer[siste] > terskel)) siste--;
  const start = Math.max(0, forste * vindu - Math.round(MARGIN_FOR_SEKUNDER * samplingsrate));
  const slutt = Math.min(samples.length, (siste + 1) * vindu + Math.round(MARGIN_ETTER_SEKUNDER * samplingsrate));
  return start === 0 && slutt === samples.length ? samples : samples.slice(start, slutt);
}

/** Lengste stykke modellen får om gangen. Whisper ser 30 s; resten er luft. */
export const MAKS_STYKKE_SEKUNDER = 28;
const MIN_STYKKE_SEKUNDER = 10;

/**
 * Deler et langt opptak i stykker på høyst 28 s, helst midt i den lengste pausen, og hopper over stykker uten tale.
 * Hvert stykke transkriberes for seg. Oppdelingen i transformers.js (chunk_length_s med overlapp) skjøter tekstene ved
 * å lete etter like ord i overlappen, og det slo feil med NB-Whisper small: et diktat på 3 minutter fra mikrofonen fikk
 * en bit tekst to ganger og mistet en setning. Korte opptak gir ett stykke. Gir [start, slutt] i samples.
 */
export function delOpp(samples: Float32Array, samplingsrate = SAMPLINGSRATE, maksSek = MAKS_STYKKE_SEKUNDER): Array<[number, number]> {
  const n = samples.length;
  const maks = Math.round(maksSek * samplingsrate);
  if (n <= maks) return [[0, n]];
  const { vindu, nivaer, terskel } = vinduer(samples, samplingsrate);
  const deler: Array<[number, number]> = [];
  let start = 0;
  while (n - start > maks) {
    const fra = Math.ceil((start + Math.min(MIN_STYKKE_SEKUNDER * samplingsrate, maks / 2)) / vindu);
    const til = Math.floor((start + maks) / vindu) - 1;
    // Lengste pause (vinduer under taleterskelen) i området, ved lik lengde den seneste. Uten pause: det svakeste vinduet.
    let pause = -1;
    let pauseLengde = 0;
    let lop = 0;
    let svakest = fra;
    for (let i = fra; i <= til; i++) {
      if (nivaer[i] < nivaer[svakest]) svakest = i;
      lop = nivaer[i] > terskel ? 0 : lop + 1;
      if (lop > 0 && lop >= pauseLengde) {
        pauseLengde = lop;
        pause = i - Math.floor((lop - 1) / 2);
      }
    }
    const kutt = (pause >= 0 ? pause : svakest) * vindu;
    deler.push([start, kutt]);
    start = kutt;
  }
  deler.push([start, n]);
  // Stykker uten tale (en lang pause midt i) ville blitt «.» eller noe modellen finner på. Samme terskel som for hele opptaket.
  return deler.filter(([a, b]) => {
    let tale = 0;
    for (let i = Math.floor(a / vindu); i < Math.ceil(b / vindu); i++) if (nivaer[i] > terskel) tale++;
    return (tale * vindu) / samplingsrate >= MIN_TALE_SEKUNDER;
  });
}

/** Rydder teksten fra modellen. Bare tegnsetting (small skriver «.» på stillhet) gir tom tekst. */
export function rensTekst(tekst: string): string {
  const ren = tekst
    .replace(/\s+/g, " ")
    .trim()
    // Et stille stykke midt i et langt opptak blir «.» hos Whisper: «Kari. . Neste» og «Kari..» (men «...» får stå).
    .replace(/([.!?])(?: \.)+(?= |$)/g, "$1")
    .replace(/(?<!\.)\.\.(?!\.)/g, ".");
  return /^[\p{P}\p{S}\s]*$/u.test(ren) ? "" : ren;
}
