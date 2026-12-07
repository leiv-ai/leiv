/* Tale som inndata: opptak i nettleseren (AudioWorklet → 16 kHz mono 16-bit WAV), nettleserens
   egen talegjenkjenning (Web Speech API) og kall mot /api/tale. Brukes av mikrofonknappen i
   skrivefeltet og «Prøv» i Innstillinger › Tale. Lyden lagres ikke i nettleseren. */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, kallApi } from "./api";

export type Talemotor = "lokal" | "openai" | "nettleser" | "av";
export type Talemodell = "small" | "base";

/** GET /api/tale/status */
export interface Talestatus {
  motor: Talemotor;
  modell: Talemodell;
  talepakke: {
    installert: boolean;
    modeller: Record<Talemodell, boolean>;
    storrelseMB?: number;
    /** En installasjon pågår (følg den med POST /api/tale/installer). */
    installerer?: { modell: Talemodell; andel: number };
  };
  /** Det finnes en OpenAI-nøkkel på serveren. */
  openai: boolean;
  whisperCpp: boolean;
}

/** POST /api/tale */
export interface Taleresultat {
  tekst: string;
  motor: Talemotor;
  ms: number;
  /** F.eks. «Hørte ingen tale» når teksten er tom. */
  melding?: string;
}

/** Hendelser fra POST /api/tale/installer (SSE). */
export type TaleInstallHendelse =
  | { type: "logg"; tekst?: string }
  | { type: "fremdrift"; andel?: number; tekst?: string }
  | { type: "ferdig"; talepakke?: Talestatus["talepakke"] }
  | { type: "feil"; feil?: string; melding?: string };

export const MAKS_OPPTAK_SEK = 180;
/** Samme grense som serveren og OpenAI. */
export const MAKS_WAV_BYTE = 25 * 1024 * 1024;
/** Sendes på window når talestatusen er hentet på nytt: detail = Talestatus. */
export const TALE_HENDELSE = "leiv:tale-endret";
export const INGEN_TALE = "Hørte ingen tale";

const MALRATE = 16000;

/* =====================================================================
   Lyd: sammenslåing, nedsampling og WAV-koding (rene funksjoner, testes i test/tale-opptak.test.ts)
   ===================================================================== */

export function slaaSammen(biter: Float32Array[]): Float32Array {
  const ut = new Float32Array(biter.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of biter) {
    ut.set(b, o);
    o += b.length;
  }
  return ut;
}

/** Enkel nedsampling (snitt per vindu, lineær interpolasjon oppover). Reserve når OfflineAudioContext ikke virker. */
export function nedsample(inn: Float32Array, fra: number, til: number): Float32Array {
  if (fra === til || inn.length === 0) return inn.slice();
  const forhold = fra / til;
  const ut = new Float32Array(Math.max(1, Math.round(inn.length / forhold)));
  if (forhold < 1) {
    for (let i = 0; i < ut.length; i++) {
      const x = i * forhold;
      const a = Math.floor(x);
      const b = Math.min(inn.length - 1, a + 1);
      ut[i] = inn[a] + (inn[b] - inn[a]) * (x - a);
    }
    return ut;
  }
  for (let i = 0; i < ut.length; i++) {
    const start = Math.floor(i * forhold);
    const slutt = Math.min(inn.length, Math.max(start + 1, Math.floor((i + 1) * forhold)));
    let sum = 0;
    for (let j = start; j < slutt; j++) sum += inn[j];
    ut[i] = sum / (slutt - start);
  }
  return ut;
}

/** 16-bit PCM WAV (mono). Verdiene klippes til [-1, 1] før Int16, ellers gir toppene støy. */
export function lagWav(samples: Float32Array, rate: number): ArrayBuffer {
  const dataByte = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataByte);
  const v = new DataView(buf);
  const skriv = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  skriv(0, "RIFF");
  v.setUint32(4, 36 + dataByte, true);
  skriv(8, "WAVE");
  skriv(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  skriv(36, "data");
  v.setUint32(40, dataByte, true);
  for (let i = 0, o = 44; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    v.setInt16(o, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
  }
  return buf;
}

/** Høyeste utslag (0–1). */
export function topp(samples: Float32Array): number {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > m) m = a;
  }
  return m;
}

/** RMS → 0–1 for nivåmåleren (-55 dB gir 0, -12 dB gir 1). */
export function nivaFraRms(rms: number): number {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db + 55) / 43));
}

/** «0:07», «2:59». */
export function formaterTid(sek: number): string {
  const s = Math.max(0, Math.floor(sek));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Sett inn transkribert tekst ved markøren (erstatter et eventuelt utvalg), med mellomrom mot
 * teksten rundt. Gir ny tekst og markørens plass etter det innsatte.
 */
export function settInnTale(tekst: string, start: number, slutt: number, ny: string): { tekst: string; markor: number } {
  const ren = ny.replace(/\s+/g, " ").trim();
  const a = Math.max(0, Math.min(start, tekst.length));
  const b = Math.max(a, Math.min(slutt, tekst.length));
  if (!ren) return { tekst, markor: b };
  const foran = tekst.slice(0, a);
  const etter = tekst.slice(b);
  const for_ = foran && !/\s$/.test(foran) ? " " : "";
  const bak = etter && !/^[\s.,;:!?)»”]/.test(etter) ? " " : "";
  return { tekst: foran + for_ + ren + bak + etter, markor: foran.length + for_.length + ren.length + bak.length };
}

/** Til 16 kHz med OfflineAudioContext (god kvalitet), ellers enkel nedsampling. */
export async function til16k(samples: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === MALRATE || samples.length === 0) return samples;
  try {
    const lengde = Math.max(1, Math.ceil((samples.length * MALRATE) / rate));
    const off = new OfflineAudioContext(1, lengde, MALRATE);
    const buf = off.createBuffer(1, samples.length, rate);
    buf.getChannelData(0).set(samples);
    const kilde = off.createBufferSource();
    kilde.buffer = buf;
    kilde.connect(off.destination);
    kilde.start();
    const ut = await off.startRendering();
    return ut.getChannelData(0).slice();
  } catch {
    return nedsample(samples, rate, MALRATE);
  }
}

/* =====================================================================
   Opptak i nettleseren
   ===================================================================== */

export interface Lydopptak {
  /** Lydnivå 0–1. */
  niva(): number;
  /** Stopp og lag WAV (16 kHz, mono, 16-bit). */
  stopp(): Promise<{ wav: Blob; sekunder: number; topp: number }>;
  avbryt(): void;
}

function vent(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

/** Avvis med `melding` hvis `p` ikke er ferdig innen `ms`. */
function medFrist<T>(p: Promise<T>, ms: number, melding: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const frist = new Promise<never>((_, rej) => (t = setTimeout(() => rej(new Error(melding)), ms)));
  return Promise.race([p, frist]).finally(() => clearTimeout(t));
}

const avbruttFeil = () => new DOMException("Opptaket ble avbrutt.", "AbortError");

/** Om brukeren allerede har gitt mikrofontillatelse («ukjent» der nettleseren ikke sier det). */
async function mikrofontillatelse(): Promise<"granted" | "prompt" | "denied" | "ukjent"> {
  try {
    const s = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return s?.state ?? "ukjent";
  } catch {
    return "ukjent";
  }
}

function prosessorUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  return `${base.endsWith("/") ? base : `${base}/`}opptak-prosessor.js`;
}

/** Med tiltaket: en ikke-teknisk bruker vet ellers ikke hva hun skal gjøre. */
export const BLOKKERT = "Mikrofonen er blokkert – tillat den i adressefeltet";

/** Feil fra getUserMedia/AudioContext som én kort linje. */
export function mikrofonfeil(e: unknown): Error {
  const navn = (e as { name?: string } | null)?.name;
  if (navn === "NotAllowedError" || navn === "PermissionDeniedError") return new Error(BLOKKERT);
  if (navn === "NotFoundError" || navn === "OverconstrainedError" || navn === "DevicesNotFoundError") return new Error("Fant ingen mikrofon");
  if (navn === "NotReadableError" || navn === "TrackStartError") return new Error("Mikrofonen er i bruk");
  if (navn === "SecurityError") return new Error("Åpne Leiv på 127.0.0.1 for å bruke mikrofonen");
  if (navn === "NotSupportedError") return new Error("Mikrofonen er ikke tilgjengelig");
  return new Error("Kunne ikke starte opptaket");
}

type AudioContextKlasse = typeof AudioContext;

/**
 * Start opptak. Kall den direkte i et klikk: AudioContext lages og startes før første await
 * (nettleserne krever en brukerhandling for lyd). `signal` avbryter oppstarten: mikrofonsporet
 * lukkes med en gang, også mens et steg (tillatelsen, prosessoren) fortsatt venter.
 */
export function startLydopptak(vedBrudd?: (melding: string) => void, signal?: AbortSignal): Promise<Lydopptak> {
  if (typeof window === "undefined" || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new Error("Åpne Leiv på 127.0.0.1 for å bruke mikrofonen"));
  }
  const Klasse: AudioContextKlasse | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextKlasse }).webkitAudioContext;
  if (!Klasse || typeof AudioWorkletNode === "undefined") return Promise.reject(new Error("Nettleseren kan ikke ta opp lyd"));
  if (signal?.aborted) return Promise.reject(avbruttFeil());
  let ctx: AudioContext;
  try {
    ctx = new Klasse();
  } catch (e) {
    return Promise.reject(mikrofonfeil(e));
  }
  const gjenopptatt = ctx.state === "suspended" ? ctx.resume().catch(() => {}) : Promise.resolve();

  return (async () => {
    let stream: MediaStream | undefined;
    let lukket = false;
    const lukk = () => {
      if (lukket) return;
      lukket = true;
      stream?.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => {});
    };
    let vedAvbrudd = () => {};
    const avbrutt = new Promise<never>((_, rej) => {
      vedAvbrudd = () => {
        lukk();
        rej(avbruttFeil());
      };
    });
    avbrutt.catch(() => {});
    signal?.addEventListener("abort", vedAvbrudd, { once: true });
    /** Hvert steg i oppstarten kan avbrytes. */
    const steg = <T>(p: Promise<T>): Promise<T> => Promise.race([p, avbrutt]);
    try {
      // Sporet kan komme etter at oppstarten er avbrutt (tillatelsen ble gitt sent): lukk det da straks.
      const spor = await steg(
        navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then((s) => {
          stream = s;
          if (lukket) s.getTracks().forEach((t) => t.stop());
          return s;
        }),
      );
      // Noen nettlesere lar lyden stå «suspended» uten å si fra: vent litt, men ikke for alltid.
      await steg(Promise.race([gjenopptatt, vent(1500)]));
      if (ctx.state !== "running") await steg(Promise.race([ctx.resume().catch(() => {}), vent(1500)]));
      if (ctx.state !== "running") throw new Error("Nettleseren startet ikke lydopptaket");
      // Prosessoren lastes fra serveren. Henger den, står mikrofonen ellers på for alltid.
      await steg(medFrist(ctx.audioWorklet.addModule(prosessorUrl()), 5000, "Kunne ikke starte opptaket"));
      signal?.removeEventListener("abort", vedAvbrudd);
      const kilde = ctx.createMediaStreamSource(spor);
      // Utgangen kobles til høyttaleren (stille) så grafen prosesseres i alle nettlesere.
      const node = new AudioWorkletNode(ctx, "opptak-prosessor", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const biter: Float32Array[] = [];
      let niva = 0;
      let ferdig: () => void = () => {};
      const ferdigLofte = new Promise<void>((r) => (ferdig = r));
      node.port.onmessage = (e: MessageEvent<{ type: string; data?: Float32Array; rms?: number }>) => {
        const d = e.data;
        if (d.type === "lyd" && d.data) biter.push(d.data);
        else if (d.type === "niva") niva = nivaFraRms(d.rms ?? 0);
        else if (d.type === "ferdig") ferdig();
      };
      kilde.connect(node);
      node.connect(ctx.destination);

      let avsluttet = false;
      const rydd = () => {
        try {
          kilde.disconnect();
          node.disconnect();
        } catch {}
        node.port.onmessage = null;
        for (const t of spor.getTracks()) {
          t.onended = null;
          t.stop();
        }
        void ctx.close().catch(() => {});
      };
      for (const t of spor.getAudioTracks()) t.onended = () => !avsluttet && vedBrudd?.("Mikrofonen ble koblet fra");

      return {
        niva: () => niva,
        avbryt() {
          if (avsluttet) return;
          avsluttet = true;
          rydd();
        },
        async stopp() {
          if (avsluttet) throw new DOMException("Opptaket er avsluttet.", "AbortError");
          avsluttet = true;
          node.port.postMessage("tom");
          await Promise.race([ferdigLofte, vent(1000)]);
          const rate = ctx.sampleRate;
          rydd();
          const s16 = await til16k(slaaSammen(biter), rate);
          return { wav: new Blob([lagWav(s16, MALRATE)], { type: "audio/wav" }), sekunder: s16.length / MALRATE, topp: topp(s16) };
        },
      };
    } catch (e) {
      signal?.removeEventListener("abort", vedAvbrudd);
      lukk();
      if (signal?.aborted) throw avbruttFeil();
      throw e instanceof Error && !(e instanceof DOMException) ? e : mikrofonfeil(e);
    }
  })();
}

/* =====================================================================
   Nettleserens talegjenkjenning (Web Speech API)
   ===================================================================== */

interface SrResultat {
  readonly isFinal: boolean;
  readonly length: number;
  [i: number]: { transcript: string };
}
interface SrHendelse {
  readonly results: { readonly length: number; [i: number]: SrResultat };
}
interface SrInstans {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onresult: ((e: SrHendelse) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SrKlasse = new () => SrInstans;

/** Konstruktøren for SpeechRecognition, eller null (krever sikker kontekst). */
export function nettleserTale(): SrKlasse | null {
  if (typeof window === "undefined" || !window.isSecureContext) return null;
  const w = window as unknown as { SpeechRecognition?: SrKlasse; webkitSpeechRecognition?: SrKlasse };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Hvem nettleseren sender talen til. */
export function nettleserMottaker(): "Google" | "Microsoft" | "Apple" | "Firefox" | "nettleserens leverandør" {
  if (typeof navigator === "undefined") return "nettleserens leverandør";
  const ua = navigator.userAgent;
  const merker = ((navigator as unknown as { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands ?? []).map((b) => b.brand).join(" ");
  if (/Edg\//.test(ua) || /Microsoft Edge/.test(merker)) return "Microsoft";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\/|Chromium\//.test(ua) || /Google Chrome|Chromium/.test(merker)) return "Google";
  if (/Safari\//.test(ua)) return "Apple";
  return "nettleserens leverandør";
}

function srFeil(kode: string): string {
  switch (kode) {
    case "not-allowed":
      return BLOKKERT;
    case "service-not-allowed":
      return "Nettleseren tillater ikke talegjenkjenning";
    case "audio-capture":
      return "Fant ingen mikrofon";
    case "network":
      return "Fikk ikke kontakt med talegjenkjenningen";
    case "language-not-supported":
      return "Norsk støttes ikke i denne nettleseren";
    case "no-speech":
      return INGEN_TALE;
    default:
      return "Talegjenkjenningen feilet";
  }
}

/** Én økt fra mikrofonknappen: opptak → tekst. */
export interface Taleokt {
  /** Lydnivå 0–1, eller -1 når det ikke er kjent (nettlesermotoren). */
  niva(): number;
  stopp(): Promise<Taleresultat>;
  avbryt(): void;
}

/**
 * Nettleserens talegjenkjenning. `signal` avbryter oppstarten (rec.abort()). Kommer ikke `onstart`,
 * gis det opp: etter 6 s når tillatelsen alt er gitt, ellers etter 30 s (brukeren svarer kanskje på spørsmålet).
 */
function startNettleser(forelopig: (t: string) => void, vedBrudd: () => void, signal?: AbortSignal): Promise<Taleokt> {
  const Klasse = nettleserTale();
  if (!Klasse) return Promise.reject(new Error("Nettleseren støtter ikke tale"));
  if (signal?.aborted) return Promise.reject(avbruttFeil());
  const rec = new Klasse();
  rec.lang = "nb-NO";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  // Firefox gjenkjenner bare på enheten.
  if (nettleserMottaker() === "Firefox" && "processLocally" in rec) rec.processLocally = true;

  const t0 = performance.now();
  let endelig = "";
  let mellom = "";
  let feil: string | null = null;
  let startet = false;
  let slutt = false;
  let stopper: (() => void) | null = null;

  return new Promise<Taleokt>((resolve, rejectInn) => {
    let frist: ReturnType<typeof setTimeout> | undefined;
    let avgjort = false;
    const avAbort = () => signal?.removeEventListener("abort", vedAvbrudd);
    const reject = (e: Error) => {
      if (avgjort) return;
      avgjort = true;
      clearTimeout(frist);
      avAbort();
      rejectInn(e);
    };
    /** Oppstarten er avbrutt eller gitt opp: stopp gjenkjenningen (og mikrofonen) med en gang. */
    const giOpp = (e: Error) => {
      slutt = true;
      try {
        rec.abort();
      } catch {}
      reject(e);
    };
    function vedAvbrudd() {
      giOpp(avbruttFeil());
    }
    signal?.addEventListener("abort", vedAvbrudd, { once: true });
    void mikrofontillatelse().then((t) => {
      if (startet || avgjort) return;
      frist = setTimeout(() => !startet && giOpp(new Error("Talegjenkjenningen svarte ikke")), t === "granted" ? 6000 : 30000);
    });
    const okt: Taleokt = {
      niva: () => -1,
      avbryt() {
        stopper = null;
        slutt = true;
        try {
          rec.abort();
        } catch {}
      },
      stopp() {
        return new Promise<Taleresultat>((res, rej) => {
          const ferdig = () => {
            stopper = null;
            clearTimeout(tid);
            const tekst = `${endelig} ${mellom}`.replace(/\s+/g, " ").trim();
            if (!tekst && feil && feil !== INGEN_TALE) rej(new Error(feil));
            else res({ tekst, motor: "nettleser", ms: Math.round(performance.now() - t0), melding: tekst ? undefined : INGEN_TALE });
          };
          const tid = setTimeout(ferdig, 4000);
          if (slutt) return ferdig();
          stopper = ferdig;
          try {
            rec.stop();
          } catch {
            ferdig();
          }
        });
      },
    };
    rec.onstart = () => {
      if (avgjort) return;
      startet = true;
      avgjort = true;
      clearTimeout(frist);
      avAbort();
      resolve(okt);
    };
    rec.onresult = (e) => {
      let a = "";
      let b = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r[0]?.transcript ?? "";
        if (r.isFinal) a += ` ${t}`;
        else b += ` ${t}`;
      }
      endelig = a;
      mellom = b;
      forelopig(`${a} ${b}`.replace(/\s+/g, " ").trim());
    };
    rec.onerror = (e) => {
      feil = srFeil(e.error);
      if (!startet) reject(new Error(feil));
    };
    rec.onend = () => {
      slutt = true;
      if (!startet) return reject(new Error(feil ?? "Kunne ikke starte talegjenkjenningen"));
      if (stopper) stopper();
      else vedBrudd();
    };
    try {
      rec.start();
    } catch (e) {
      reject(e instanceof Error ? e : new Error("Kunne ikke starte talegjenkjenningen"));
    }
  });
}

/* =====================================================================
   API
   ===================================================================== */

/** Send WAV til Leiv (POST /api/tale). Nøkler og modeller blir på serveren. */
export async function transkriber(wav: Blob, motor?: Talemotor, signal?: AbortSignal): Promise<Taleresultat> {
  if (wav.size > MAKS_WAV_BYTE) throw new Error("Opptaket er for langt");
  const r = await kallApi(`/tale${motor ? `?motor=${encodeURIComponent(motor)}` : ""}`, {
    method: "POST",
    headers: { "content-type": "audio/wav" },
    body: wav,
    signal,
  });
  const d = (await r.json().catch(() => ({}))) as Partial<Taleresultat> & { feil?: string };
  // 409: valget er endret i en annen fane. Hent det nye, så mikrofonen (og sky-merket) viser riktig motor.
  if (r.status === 409) void hentTalestatus(true).catch(() => {});
  if (!r.ok) throw new Error(d.feil ?? (r.status === 404 ? "Tale er ikke tilgjengelig" : `Feil ${r.status}`));
  const tekst = typeof d.tekst === "string" ? d.tekst : "";
  return { tekst, motor: d.motor ?? motor ?? "lokal", ms: d.ms ?? 0, melding: d.melding ?? (tekst.trim() ? undefined : INGEN_TALE) };
}

let statusLofte: Promise<Talestatus> | null = null;
let sisteStatus: Talestatus | null = null;

/** GET /api/tale/status (deles mellom komponentene; tving = hent på nytt). */
export function hentTalestatus(tving = false): Promise<Talestatus> {
  if (statusLofte && !tving) return statusLofte;
  const lofte = api.hent<Talestatus>("/tale/status").then(
    (s) => {
      sisteStatus = s;
      window.dispatchEvent(new CustomEvent<Talestatus>(TALE_HENDELSE, { detail: s }));
      return s;
    },
    (e: unknown) => {
      if (statusLofte === lofte) statusLofte = null;
      throw e;
    },
  );
  statusLofte = lofte;
  return lofte;
}

/* Valget kan endres i en annen fane: hent status på nytt når fanen blir synlig igjen
   (én lytter for hele siden, høyst én gang per 2 s). */
let sistFokus = 0;
function vedFokus() {
  if (document.visibilityState !== "visible" || Date.now() - sistFokus < 2000) return;
  sistFokus = Date.now();
  void hentTalestatus(true).catch(() => {});
}
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", vedFokus);
  window.addEventListener("focus", vedFokus);
}

/** Lagre valg (POST /api/konfig { tale }) og hent status på nytt. */
export async function lagreTale(endring: Partial<Pick<Talestatus, "motor" | "modell">>): Promise<Talestatus> {
  const naa = sisteStatus;
  await api.send("/konfig", { tale: { motor: endring.motor ?? naa?.motor ?? "av", modell: endring.modell ?? naa?.modell ?? "small" } });
  return hentTalestatus(true);
}

/** Installer talepakken (og modellen) med fremdrift. */
export function installerTalepakke(modell: Talemodell, ved: (h: TaleInstallHendelse) => void, signal?: AbortSignal) {
  return api.strom<TaleInstallHendelse>("/tale/installer", { modell }, ved, signal);
}

/** Talestatusen, hentet ved montering og oppdatert når noen henter den på nytt. */
export function useTalestatus(): { status: Talestatus | null; feil: string } {
  const [status, settStatus] = useState<Talestatus | null>(sisteStatus);
  const [feil, settFeil] = useState("");
  useEffect(() => {
    let aktiv = true;
    const ved = (e: Event) => {
      settStatus((e as CustomEvent<Talestatus>).detail);
      settFeil("");
    };
    window.addEventListener(TALE_HENDELSE, ved);
    hentTalestatus(true).catch((e: Error) => aktiv && settFeil(e.message || "Tale er ikke tilgjengelig"));
    return () => {
      aktiv = false;
      window.removeEventListener(TALE_HENDELSE, ved);
    };
  }, []);
  return { status, feil };
}

/* =====================================================================
   Personvern og beredskap
   ===================================================================== */

/** Hvor lyden går, til title på mikrofonen og motorvalget. */
export function taleSted(motor: Talemotor): string {
  if (motor === "lokal") return "Lokalt – lyden forlater ikke maskinen";
  if (motor === "openai") return "Sky – sendes til OpenAI med din nøkkel";
  if (motor === "nettleser") {
    const m = nettleserMottaker();
    if (m === "Firefox") return "Lokalt i Firefox";
    if (m === "Apple") return "Nettleseren – kan sendes til Apple";
    return `Sky – sendes til ${m} via nettleseren`;
  }
  return "Tale er av";
}

/**
 * Hvem lyden sendes til, kort («sendes til Google»), eller null når den blir på maskinen.
 * Brukes til sky-merket på mikrofonen og i title under opptaket.
 */
export function taleSendesTil(motor: Talemotor): string | null {
  if (motor === "openai") return "sendes til OpenAI";
  if (motor === "nettleser") {
    const m = nettleserMottaker();
    if (m === "Firefox") return null;
    return m === "Apple" ? "kan sendes til Apple" : `sendes til ${m}`;
  }
  return null;
}

/**
 * Om mikrofonen kan brukes nå, ellers hva som mangler (tittel + knapp). `harOpenaiModell` skiller
 * «ingen OpenAI-modell» fra «modellen mangler nøkkel» (status sier bare om det finnes en nøkkel).
 */
export function taleberedskap(s: Talestatus, harOpenaiModell = true): { klar: true } | { klar: false; tittel: string; knapp: string } {
  switch (s.motor) {
    case "lokal":
      // whisperCpp sier bare at whisper.cpp finnes på maskinen. Serveren har ingen motor for den ennå.
      return s.talepakke.installert && s.talepakke.modeller[s.modell] !== false ? { klar: true } : { klar: false, tittel: "Talepakken mangler", knapp: "Installer" };
    case "openai":
      if (s.openai) return { klar: true };
      return { klar: false, tittel: harOpenaiModell ? "Mangler OpenAI-nøkkel" : "Mangler OpenAI-modell", knapp: "Sett opp" };
    case "nettleser":
      return nettleserTale() ? { klar: true } : { klar: false, tittel: "Nettleseren mangler tale", knapp: "Bytt" };
    default:
      return { klar: false, tittel: "Tale er av", knapp: "Slå på" };
  }
}

/* ----- Talepakken: størrelser ----- */

export const TALEMODELL_INFO: Record<Talemodell, { navn: string; tittel: string; mb: number }> = {
  small: { navn: "Standard", tittel: "NB-Whisper small – best kvalitet · ca. 300 MB", mb: 300 },
  base: { navn: "Lett", tittel: "NB-Whisper base – raskere på svake maskiner · ca. 250 MB", mb: 250 },
};
/** Programpakken (transformers.js + ONNX Runtime), omtrent. */
export const TALEPAKKE_MB = 500;

export function formaterMB(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toFixed(1).replace(".", ",")} GB` : `${Math.round(mb)} MB`;
}

/** Om modellen kan brukes uten nedlasting. */
export function modellKlar(s: Talestatus, m: Talemodell): boolean {
  return s.talepakke.installert && !!s.talepakke.modeller[m];
}

/** Hva som må lastes ned for `modell`, omtrent (MB). */
export function nedlastingMB(s: Talestatus, modell: Talemodell): number {
  return (s.talepakke.installert ? 0 : TALEPAKKE_MB) + (s.talepakke.modeller[modell] ? 0 : TALEMODELL_INFO[modell].mb);
}

/**
 * Hva mikrofonknappen tilbyr når tale ikke er klar. «installer» og «sla-pa» gjøres rett i
 * popoveren, så brukeren slipper å forlate skrivefeltet. «lenke» åpner oppsettet.
 */
export type Taletiltak =
  | { type: "installer"; tittel: string; knapp: "Installer"; modell: Talemodell; mb: number }
  | { type: "sla-pa"; tittel: string; knapp: "Slå på"; modell: Talemodell }
  | { type: "lenke"; tittel: string; knapp: string; lenke: string };

export function taletiltak(s: Talestatus, harOpenaiModell = true): Taletiltak | null {
  const b = taleberedskap(s, harOpenaiModell);
  if (b.klar) return null;
  if (s.motor === "av" || s.motor === "lokal") {
    // Av, men en modell er lastet ned: slå på med den.
    const klar = s.motor === "av" ? ([s.modell, ...(["small", "base"] as Talemodell[])].find((m) => modellKlar(s, m)) ?? null) : null;
    if (klar) return { type: "sla-pa", tittel: b.tittel, knapp: "Slå på", modell: klar };
    return { type: "installer", tittel: b.tittel, knapp: "Installer", modell: s.modell, mb: nedlastingMB(s, s.modell) };
  }
  if (s.motor === "openai") return { type: "lenke", tittel: b.tittel, knapp: b.knapp, lenke: harOpenaiModell ? "#/innstillinger/kontoer" : "#/innstillinger/modeller" };
  return { type: "lenke", tittel: b.tittel, knapp: b.knapp, lenke: "#/innstillinger/tale" };
}

/* ----- Installasjonen deles mellom skrivefeltet og Innstillinger ----- */

export interface Taleinstallasjon {
  modell: Talemodell;
  /** 0–1, eller null før fremdriften er kjent. */
  andel: number | null;
  tekst: string;
}
const INSTALL_HENDELSE = "leiv:tale-installasjon";
let installasjon: Taleinstallasjon | null = null;
let installasjonFeil = "";
/** Resultatet av en installasjon: `feil` er tom når den gikk bra. */
export type Installasjonsresultat = { ferdig: boolean; feil: string };
let installasjonLofte: Promise<Installasjonsresultat> | null = null;
const meldInstallasjon = () => typeof window !== "undefined" && window.dispatchEvent(new Event(INSTALL_HENDELSE));

/**
 * Installer talepakken og `modell` (eller følg installasjonen som pågår). Fortsetter selv om
 * komponenten som startet den, forsvinner. Serveren slår på «lokal» med modellen når den er ferdig.
 */
export function installerTale(modell: Talemodell, andel: number | null = null): Promise<Installasjonsresultat> {
  if (installasjonLofte) return installasjonLofte;
  installasjon = { modell, andel, tekst: "" };
  installasjonFeil = "";
  meldInstallasjon();
  const lofte = (async () => {
    let ferdig = false;
    let feil = "";
    try {
      await installerTalepakke(modell, (h) => {
        // Loggen (npm og filnavn) vises ikke – bare fremdriften.
        if (h.type === "fremdrift") {
          installasjon = { modell, andel: typeof h.andel === "number" ? h.andel : (installasjon?.andel ?? null), tekst: h.tekst ?? installasjon?.tekst ?? "" };
          meldInstallasjon();
        } else if (h.type === "ferdig") ferdig = true;
        else if (h.type === "feil") feil = h.melding ?? h.feil ?? "Installasjonen feilet";
      });
    } catch (e) {
      feil = (e as Error)?.message || "Installasjonen feilet";
    }
    if (!ferdig && !feil) feil = "Installasjonen stoppet";
    await hentTalestatus(true).catch(() => {});
    installasjon = null;
    installasjonFeil = feil;
    installasjonLofte = null;
    meldInstallasjon();
    return { ferdig: !feil, feil };
  })();
  installasjonLofte = lofte;
  return lofte;
}

/** Installasjonen som pågår (også en som ble startet før siden ble lastet på nytt) og siste feil. */
export function useTaleinstallasjon(status: Talestatus | null): {
  pagar: Taleinstallasjon | null;
  feil: string;
  installer: (m: Talemodell) => Promise<Installasjonsresultat>;
} {
  const [, settTikk] = useState(0);
  useEffect(() => {
    const ved = () => settTikk((t) => t + 1);
    window.addEventListener(INSTALL_HENDELSE, ved);
    return () => window.removeEventListener(INSTALL_HENDELSE, ved);
  }, []);
  // Serveren installerer allerede (startet i en annen fane eller før omlasting): følg med.
  const serverens = status?.talepakke.installerer;
  useEffect(() => {
    if (serverens && !installasjonLofte) void installerTale(serverens.modell, serverens.andel);
  }, [serverens]);
  return { pagar: installasjon, feil: installasjonFeil, installer: installerTale };
}

/* ----- Utkastet i skrivefeltet overlever en tur til Innstillinger ----- */

const UTKAST_NOKKEL = "leiv:tale-utkast";
const UTKAST_LEVETID = 30 * 60 * 1000;

/** Husk teksten i feltet før mikrofonknappen sender brukeren til oppsettet (per side i adressen). */
export function huskUtkast(tekst: string) {
  if (!tekst.trim()) return;
  try {
    sessionStorage.setItem(`${UTKAST_NOKKEL}:${location.hash || "#/"}`, JSON.stringify({ tekst, tid: Date.now() }));
  } catch {}
}

/** Hent (og glem) utkastet for siden vi er på. */
export function hentUtkast(): string {
  try {
    const nokkel = `${UTKAST_NOKKEL}:${location.hash || "#/"}`;
    const d = JSON.parse(sessionStorage.getItem(nokkel) ?? "null") as { tekst?: string; tid?: number } | null;
    sessionStorage.removeItem(nokkel);
    return d && typeof d.tekst === "string" && Date.now() - (d.tid ?? 0) < UTKAST_LEVETID ? d.tekst : "";
  } catch {
    return "";
  }
}

/* =====================================================================
   Økt: opptak (eller nettleser) → tekst
   ===================================================================== */

/**
 * Start tale med valgt motor. Kall direkte i et klikk. `vedBrudd` kalles hvis opptaket stopper av
 * seg selv (mikrofonen forsvinner, nettleseren avslutter); da bør `stopp()` kalles for å få teksten.
 */
export function startTale(
  motor: Exclude<Talemotor, "av">,
  valg: { forelopig?: (t: string) => void; vedBrudd?: (melding?: string) => void; signal?: AbortSignal } = {},
): Promise<Taleokt> {
  if (motor === "nettleser") return startNettleser(valg.forelopig ?? (() => {}), () => valg.vedBrudd?.(), valg.signal);
  return startLydopptak((m) => valg.vedBrudd?.(m), valg.signal).then((opptak) => {
    const kontroll = new AbortController();
    return {
      niva: () => opptak.niva(),
      avbryt() {
        kontroll.abort();
        opptak.avbryt();
      },
      async stopp() {
        const t0 = performance.now();
        const { wav, sekunder, topp: maks } = await opptak.stopp();
        // Stillhetssperre også her: ingen grunn til å sende stillhet (serveren sjekker også).
        if (sekunder < 0.3 || maks < 0.004) return { tekst: "", motor, ms: Math.round(performance.now() - t0), melding: INGEN_TALE };
        return transkriber(wav, motor, kontroll.signal);
      },
    };
  });
}

export type Taletilstand = "klar" | "starter" | "opptak" | "skriver";

/**
 * Tilstanden rundt én mikrofonknapp: start (i klikket), stopp, avbryt (Esc), tidteller,
 * nivåmåler og foreløpig tekst. Nivået skrives rett til CSS-variabelen --niva på `nivaRef`
 * (ingen ny render per bilde).
 */
export function useTale({ maksSek = MAKS_OPPTAK_SEK, vedResultat, vedFeil }: { maksSek?: number; vedResultat: (r: Taleresultat) => void; vedFeil: (melding: string) => void }) {
  const [tilstand, settTilstand] = useState<Taletilstand>("klar");
  const [sekunder, settSekunder] = useState(0);
  const [forelopig, settForelopig] = useState("");
  const okt = useRef<Taleokt | null>(null);
  /** Avbryter oppstarten («starter»): lukker mikrofonen selv om et steg henger. */
  const oppstart = useRef<AbortController | null>(null);
  const generasjon = useRef(0);
  const nivaRef = useRef<HTMLElement | null>(null);
  const tilstandRef = useRef<Taletilstand>("klar");
  const tilbake = useRef({ vedResultat, vedFeil });
  useEffect(() => {
    tilbake.current = { vedResultat, vedFeil };
  });
  const sett = (t: Taletilstand) => {
    tilstandRef.current = t;
    settTilstand(t);
  };

  const stopp = useCallback(() => {
    const o = okt.current;
    if (!o || tilstandRef.current !== "opptak") return;
    const gen = generasjon.current;
    sett("skriver");
    o.stopp().then(
      (r) => {
        if (gen !== generasjon.current) return;
        okt.current = null;
        sett("klar");
        settForelopig("");
        tilbake.current.vedResultat(r);
      },
      (e: Error) => {
        if (gen !== generasjon.current) return;
        okt.current = null;
        sett("klar");
        settForelopig("");
        if (e?.name !== "AbortError") tilbake.current.vedFeil(e?.message || "Kunne ikke gjøre om talen til tekst");
      },
    );
  }, []);

  const start = useCallback(
    (motor: Exclude<Talemotor, "av">) => {
      if (tilstandRef.current !== "klar") return;
      const gen = ++generasjon.current;
      const kontroll = new AbortController();
      oppstart.current = kontroll;
      sett("starter");
      settSekunder(0);
      settForelopig("");
      startTale(motor, {
        signal: kontroll.signal,
        forelopig: (t) => gen === generasjon.current && settForelopig(t),
        vedBrudd: (melding) => {
          if (gen !== generasjon.current) return;
          if (melding) tilbake.current.vedFeil(melding);
          stopp();
        },
      }).then(
        (o) => {
          if (oppstart.current === kontroll) oppstart.current = null;
          if (gen !== generasjon.current) return o.avbryt();
          okt.current = o;
          sett("opptak");
        },
        (e: Error) => {
          if (oppstart.current === kontroll) oppstart.current = null;
          if (gen !== generasjon.current) return;
          sett("klar");
          if (e?.name !== "AbortError") tilbake.current.vedFeil(e?.message || "Kunne ikke starte opptaket");
        },
      );
    },
    [stopp],
  );

  const avbryt = useCallback(() => {
    generasjon.current++;
    oppstart.current?.abort();
    oppstart.current = null;
    okt.current?.avbryt();
    okt.current = null;
    sett("klar");
    settForelopig("");
  }, []);

  // Tidteller, nivåmåler og maks lengde mens opptaket går.
  useEffect(() => {
    if (tilstand !== "opptak") return;
    const t0 = performance.now();
    let bilde = 0;
    const tegn = () => {
      const n = okt.current?.niva() ?? 0;
      nivaRef.current?.style.setProperty("--niva", n < 0 ? "0" : n.toFixed(3));
      bilde = requestAnimationFrame(tegn);
    };
    bilde = requestAnimationFrame(tegn);
    const klokke = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      settSekunder(Math.floor(s));
      if (s >= maksSek) stopp();
    }, 200);
    return () => {
      cancelAnimationFrame(bilde);
      clearInterval(klokke);
    };
  }, [tilstand, maksSek, stopp]);

  // Avbryt når komponenten forsvinner.
  useEffect(
    () => () => {
      generasjon.current++;
      oppstart.current?.abort();
      oppstart.current = null;
      okt.current?.avbryt();
      okt.current = null;
    },
    [],
  );

  return { tilstand, sekunder, forelopig, start, stopp, avbryt, nivaRef };
}
