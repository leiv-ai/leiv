/* =====================================================================
   Lyden i spilleren: bakgrunnsmusikken (lydfil, se lydfiler.ts) og lydeffektene (lages med Web Audio).

   - Ingenting lages eller lastes før brukeren trykker ▶: AudioContext lages i klikket (spill()), og musikken hentes da.
   - Spilleren eier klokken og kaller tikk(t) i hvert bilde. Effektene planlegges 0,25 s fram ut fra filmtiden og
     farten, så de treffer bildet også ved 0,75× og 1,25×. Musikken følger klokken og rettes når den driver.
   - Forsinkelsen ut til høyttaleren (outputLatency og baseLatency, mye med Bluetooth) trekkes fra: effektene planlegges
     så mye tidligere, og musikken ligger så mye foran, at lyden høres samtidig med bildet.
   - Farten endrer ikke tonearten: lydelementet bruker preservesPitch (strekker tiden i stedet).
   - Pause, hopp, ny fart, lyd av og fjern stopper lydene som er planlagt, med en kort uttoning (ingen klikk).
     Står filmen, hviler lydkonteksten (suspend) til neste ▶, så den ikke bruker strøm.
   - Lydeffektene lages litt etter litt i ledig tid etter første ▶ (lagLydbankSteg), så bildet ikke hakker.
   ===================================================================== */

import type { Snutt } from "./format";
import { HORISONT, musikkFart, musikkSteg, planlegg, startIndeks } from "./lyd";
import { lagLydbankSteg, lydFor, type Lydbank } from "./lydeffekter";
import { lydhendelser, type Lydhendelse, type Lydnavn } from "./lydhendelser";

export interface Lydspor {
  /** Filmen starter (eller fortsetter) fra t. Kalles fra brukerens klikk eller tast (▶, K, «Spill igjen»). */
  spill(t: number, fart: number): void;
  /** Filmen står (pause, slutt, dra i tidslinjen, filmen vises ikke, fanen er skjult, en annen film starter). */
  pause(): void;
  /** Hopp mens filmen spiller (piltaster, kapittel, tidslinjen, «Tekst»). */
  hopp(t: number): void;
  fart(f: number): void;
  /** Hvert bilde mens filmen spiller. */
  tikk(t: number): void;
  /** Lyd av eller på. Slås lyden på mens filmen spiller, skjer det i et klikk eller tastetrykk (M). */
  settPa(pa: boolean, t: number): void;
  fjern(): void;
}

type Lydkontekst = typeof AudioContext;

/** Lydene som AudioBuffer, én bank per samplingsfrekvens (bufferne kan brukes i alle kontekster). En lyd er med når alle
    variantene er laget. */
type Bufferbank = Partial<Record<Lydnavn, AudioBuffer[]>>;
const banker = new Map<number, Bufferbank>();

/** Kjør `f` i ledig tid mellom bildene (senest etter 50 ms). `igjen()` er millisekundene som er ledige nå. */
function ledig(f: (igjen: () => number) => void) {
  const w = window as Window & { requestIdleCallback?: (f: (d: { timeRemaining(): number }) => void, v?: { timeout: number }) => number };
  if (typeof w.requestIdleCallback === "function") w.requestIdleCallback((d) => f(() => d.timeRemaining()), { timeout: 50 });
  else
    setTimeout(() => {
      const slutt = performance.now() + 6;
      f(() => slutt - performance.now());
    }, 0);
}

/**
 * Lydbanken for konteksten. Den lages én gang per samplingsfrekvens, litt etter litt i ledig tid etter første ▶ (én lyd
 * eller deltone per steg, høyst noen millisekunder), så filmen ikke hakker når den starter. Til en lyd er klar, hoppes
 * den over (det gjelder bare de første tidelene av et sekund).
 */
function bufferbank(ctx: AudioContext): Bufferbank {
  const sr = ctx.sampleRate;
  const finnes = banker.get(sr);
  if (finnes) return finnes;
  const bank: Bufferbank = {};
  banker.set(sr, bank);
  const raa: Partial<Lydbank> = {};
  const steg = lagLydbankSteg(sr, undefined, raa);
  const buffer = (x: Float32Array) => {
    let buf: AudioBuffer;
    try {
      buf = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: sr });
    } catch {
      buf = ctx.createBuffer(1, x.length, sr);
    }
    buf.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
    return buf;
  };
  const kjor = (igjen: () => number) => {
    let ferdig = false;
    do {
      ferdig = !!steg.next().done;
      for (const navn of Object.keys(raa) as Lydnavn[]) bank[navn] ??= raa[navn]!.map(buffer);
    } while (!ferdig && igjen() > 1);
    if (!ferdig) ledig(kjor);
  };
  ledig(kjor);
  return bank;
}

/** Et stille lydklipp (WAV, 50 ms). Spilles i klikket så nettlesere som Safari godtar at musikken starter når den er hentet. */
function stilleKlipp(): Blob {
  const n = 400;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const tekst = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tekst(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  tekst(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tekst(36, "data");
  v.setUint32(40, n * 2, true);
  return new Blob([v.buffer], { type: "audio/wav" });
}

export function lagLydspor(snutt: Snutt, valg: { musikk: string | null; redusert: boolean }): Lydspor {
  let hendelser: Lydhendelse[] | null = null;
  let ctx: AudioContext | null = null;
  let hoved: GainNode | null = null;
  let bank: Bufferbank | null = null;
  /** Effektene som er planlagt i denne økten (fra start, hopp eller ny fart). */
  let buss: GainNode | null = null;
  let planlagte: { kilde: AudioBufferSourceNode; start: number; indeks: number }[] = [];
  let neste = 0;
  let spiller = false;
  let pa = true;
  let fart = 1;
  let t = 0;
  let fjernet = false;
  // Musikken
  let el: HTMLAudioElement | null = null;
  let musikkGain: GainNode | null = null;
  /** Forsterkningen musikken er på vei mot: 1 når den tones inn, 0 når den tones ut (pause, lyd av, flytt). */
  let musikkMal = 0;
  let musikkKlar = false;
  let musikkLengde = snutt.varighet;
  let sisteSjekk = 0;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let hvileTimer: ReturnType<typeof setTimeout> | undefined;
  const henting = typeof AbortController === "function" ? new AbortController() : null;
  const adresser: string[] = [];

  /** Lager lydkonteksten. Må skje i et klikk eller tastetrykk (nettleserne krever det). */
  function sikreKontekst(): boolean {
    clearTimeout(hvileTimer);
    if (ctx) {
      vekk(ctx);
      return true;
    }
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: Lydkontekst }).webkitAudioContext) as Lydkontekst | undefined;
    if (!AC) return false;
    try {
      ctx = new AC();
    } catch {
      return false;
    }
    hoved = ctx.createGain();
    hoved.connect(ctx.destination);
    vekk(ctx);
    // Lydene lages etter klikket, litt etter litt i ledig tid (bufferbank), ikke i det.
    bank = bufferbank(ctx);
    return true;
  }

  /** Starter konteksten igjen (i klikket). Effektene planlegges med en gang den går. */
  function vekk(c: AudioContext) {
    if (c.state !== "suspended") return;
    void c
      .resume()
      .then(() => {
        if (ctx === c && !fjernet) planleggEffekter();
      })
      .catch(() => {});
  }

  /** Står lyden (pause, slutt, lyd av), hviler konteksten etter uttoningen, så den ikke bruker strøm. spill() vekker den. */
  function hvil() {
    clearTimeout(hvileTimer);
    const c = ctx;
    if (!c) return;
    hvileTimer = setTimeout(() => {
      if (ctx === c && !fjernet && (!spiller || !pa) && c.state === "running") void c.suspend().catch(() => {});
    }, 300);
  }

  /**
   * Tiden fra lyden planlegges til den høres (s): lydtråden (baseLatency) og veien ut til høyttaleren (outputLatency,
   * 0,15–0,25 s med Bluetooth). Høyst 0,5 s. Nettlesere som ikke oppgir den, gir 0.
   */
  function forsinkelse(): number {
    const c = ctx as (AudioContext & { outputLatency?: number; baseLatency?: number }) | null;
    if (!c) return 0;
    const tall = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
    return Math.min(0.5, tall(c.outputLatency) + tall(c.baseLatency));
  }

  /* ----- Effektene ----- */

  /** Stopper effektene i økten med en kort uttoning. `bareFramtidige`: bare de som ikke har startet (ny fart). */
  function stoppEffekter(bareFramtidige = false) {
    if (!ctx || !buss) return;
    const naa = ctx.currentTime;
    if (bareFramtidige) {
      // Lydene som allerede høres, klinger ut.
      planlagte = planlagte.filter((p) => {
        if (p.start <= naa + 0.005) return true;
        try {
          p.kilde.stop();
        } catch {
          /* allerede stoppet */
        }
        return false;
      });
      return;
    }
    const gammel = buss;
    const kilder = planlagte;
    gammel.gain.setTargetAtTime(0, naa, 0.012);
    setTimeout(() => {
      for (const p of kilder) {
        try {
          p.kilde.stop();
        } catch {
          /* allerede stoppet */
        }
      }
      gammel.disconnect();
    }, 150);
    buss = null;
    planlagte = [];
  }

  function nyOkt(fra: number) {
    if (!ctx || !hoved) return;
    stoppEffekter();
    buss = ctx.createGain();
    buss.connect(hoved);
    hendelser ??= lydhendelser(snutt, { redusert: valg.redusert });
    neste = startIndeks(hendelser, fra);
  }

  function spillEffekt(h: Lydhendelse, indeks: number, om: number) {
    // Lyden er ikke laget ennå (bare de første tidelene etter første ▶): den hoppes over.
    if (!ctx || !buss || !bank?.[h.lyd]) return;
    const kilde = ctx.createBufferSource();
    kilde.buffer = lydFor(bank as Record<Lydnavn, AudioBuffer[]>, h);
    const g = ctx.createGain();
    const panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    // Uten panorering spilles monolyden like sterkt i begge kanaler: −3 dB, som midt i panoreringen.
    g.gain.value = h.styrke * (panner ? 1 : Math.SQRT1_2);
    kilde.connect(g);
    if (panner) {
      panner.pan.value = h.pan;
      g.connect(panner).connect(buss);
    } else g.connect(buss);
    const start = ctx.currentTime + Math.max(0, om);
    kilde.start(start);
    const post = { kilde, start, indeks };
    planlagte.push(post);
    kilde.onended = () => {
      planlagte = planlagte.filter((p) => p !== post);
      g.disconnect();
      panner?.disconnect();
    };
  }

  function planleggEffekter() {
    if (!pa || !spiller || !ctx || ctx.state !== "running" || !buss || !hendelser || !bank) return;
    // Lyden høres `l` s etter at den er planlagt: planlegg så mye lenger fram, og start hver lyd så mye tidligere.
    const l = forsinkelse();
    const p = planlegg(hendelser, neste, t, fart, HORISONT + l);
    neste = p.neste;
    for (const x of p.planlagt) spillEffekt(x.h, x.indeks, x.om - l);
  }

  /* ----- Musikken ----- */

  function tonInnMusikk() {
    if (!ctx || !musikkGain) return;
    musikkMal = 1;
    const g = musikkGain.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(1, ctx.currentTime + 0.08);
  }

  function stoppMusikk() {
    if (!el) return;
    clearTimeout(pauseTimer);
    musikkMal = 0;
    if (ctx && musikkGain) {
      const g = musikkGain.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(0, ctx.currentTime + 0.05);
      const e = el;
      pauseTimer = setTimeout(() => {
        if (!spiller || !pa) e.pause();
      }, 70);
    } else el.pause();
  }

  function lagMusikk() {
    if (el || !valg.musikk || !ctx || !hoved) return;
    const a = new Audio();
    a.preload = "auto";
    const p = a as HTMLAudioElement & { mozPreservesPitch?: boolean; webkitPreservesPitch?: boolean };
    p.preservesPitch = true;
    p.mozPreservesPitch = true;
    p.webkitPreservesPitch = true;
    el = a;
    try {
      musikkGain = ctx.createGain();
      musikkGain.gain.value = 0;
      ctx.createMediaElementSource(a).connect(musikkGain).connect(hoved);
    } catch {
      musikkGain = null;
    }
    a.addEventListener("seeked", () => spiller && pa && tonInnMusikk());
    a.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(a.duration) && a.duration > 0) musikkLengde = a.duration;
    });
    // Lås opp lydelementet i klikket (et stille klipp), så musikken kan starte når fila er hentet.
    const stille = URL.createObjectURL(stilleKlipp());
    adresser.push(stille);
    a.src = stille;
    void a.play().catch(() => {});
    fetch(valg.musikk, { signal: henting?.signal })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        if (fjernet || el !== a) return;
        // Serveren sender .webm som application/octet-stream: typen settes her, så alle nettlesere vet hva det er.
        const url = URL.createObjectURL(b.type.startsWith("audio/") ? b : new Blob([b], { type: "audio/webm" }));
        adresser.push(url);
        a.pause();
        a.src = url;
        a.playbackRate = fart;
        musikkKlar = true;
        sisteSjekk = 0;
        synkMusikk(true);
      })
      .catch(() => {
        /* uten musikk: effektene spilles likevel */
      });
  }

  function synkMusikk(tvang = false) {
    if (!el || !musikkKlar) return;
    const naa = performance.now();
    if (!tvang && naa - sisteSjekk < 250) return;
    sisteSjekk = naa;
    // Musikken ligger forsinkelsen foran klokken, så den høres i takt med bildet.
    const mal = t + forsinkelse() * fart;
    const s = musikkSteg({ tid: el.currentTime, pause: el.paused, lengde: musikkLengde }, { t: mal, spiller, lydPa: pa });
    // Små avvik tas igjen med litt endret fart, store med et hopp (flytt).
    const f = s.steg === null && !el.paused && !el.seeking ? musikkFart(el.currentTime - mal, fart) : fart;
    if (Math.abs(el.playbackRate - f) > 1e-4) el.playbackRate = f;
    if (s.steg === "spill") {
      clearTimeout(pauseTimer);
      el.currentTime = s.tid!;
      tonInnMusikk();
      void el.play().catch(() => {});
    } else if (s.steg === "flytt" && !el.seeking) {
      musikkMal = 0;
      if (ctx && musikkGain) musikkGain.gain.setTargetAtTime(0, ctx.currentTime, 0.008);
      el.currentTime = s.tid!;
    } else if (s.steg === "pause") stoppMusikk();
    else if (s.steg === null && spiller && pa && musikkMal === 0 && !el.paused && !el.seeking) {
      // Spill kom før lydelementet rakk å stoppe (pause og spill innen 70 ms, K K eller M M): ton musikken inn igjen.
      clearTimeout(pauseTimer);
      tonInnMusikk();
    }
  }

  function spill(fra: number, f: number) {
    t = fra;
    fart = f;
    spiller = true;
    // En pause som ikke er fullført (lydelementet stoppes 70 ms etter uttoningen), avbrytes.
    clearTimeout(pauseTimer);
    if (!pa || fjernet || !sikreKontekst() || !ctx || !hoved) return;
    hoved.gain.cancelScheduledValues(ctx.currentTime);
    hoved.gain.setValueAtTime(1, ctx.currentTime);
    nyOkt(fra);
    lagMusikk();
    synkMusikk(true);
    planleggEffekter();
  }

  return {
    spill,
    pause() {
      if (!spiller) return;
      spiller = false;
      stoppEffekter();
      stoppMusikk();
      hvil();
    },
    hopp(til) {
      t = til;
      if (!spiller || !pa || !ctx) return;
      nyOkt(til);
      synkMusikk(true);
    },
    fart(f) {
      if (f === fart) return;
      fart = f;
      if (el) el.playbackRate = f;
      if (!spiller || !ctx || !hendelser) return;
      // Effektene som ikke har startet, planlegges på nytt med den nye farten.
      const ikkeStartet = planlagte.filter((p) => ctx && p.start > ctx.currentTime + 0.005).map((p) => p.indeks);
      stoppEffekter(true);
      if (ikkeStartet.length) neste = Math.min(...ikkeStartet);
    },
    tikk(naa) {
      t = naa;
      if (!spiller || fjernet) return;
      synkMusikk();
      planleggEffekter();
    },
    settPa(ny, naa) {
      t = naa;
      if (ny === pa) return;
      pa = ny;
      if (!ny) {
        if (ctx && hoved) {
          hoved.gain.cancelScheduledValues(ctx.currentTime);
          hoved.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
        }
        stoppEffekter();
        stoppMusikk();
        hvil();
      } else if (spiller) {
        // Slås på mens filmen spiller (i klikket eller med M): som å trykke ▶ der filmen står.
        spill(naa, fart);
      }
    },
    fjern() {
      fjernet = true;
      spiller = false;
      clearTimeout(pauseTimer);
      clearTimeout(hvileTimer);
      henting?.abort();
      stoppEffekter();
      if (el) {
        el.pause();
        el.removeAttribute("src");
        try {
          el.load();
        } catch {
          /* ikke viktig */
        }
      }
      for (const a of adresser) URL.revokeObjectURL(a);
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
