/**
 * Talearbeideren: kjører NB-Whisper med transformers.js i en egen prosess, slik at serveren svarer mens modellen jobber.
 * Modellen lastes én gang og holdes varm. Prosessen startes og stoppes av src/tale/tale.ts.
 *
 * transformers.js lastes med dynamisk import fra talepakken (adressen kommer fra serveren), og alt leses fra disken:
 * env.allowRemoteModels=false og env.localModelPath. Bare cacheDir ville fortsatt gjort nettverkskall ved hver lasting.
 */


export interface Arbeiderdata {
  /** file://-adressen til transformers.js (eller en erstatning i tester). */
  modulUrl: string;
  /** Mappen modellene ligger i, med skråstrek til slutt. Modellen ligger i <mappe>/<repo>/. */
  modellmappe: string;
  repo: string;
  dtype: { encoder_model: string; decoder_model_merged: string };
}

/** `deler` er stykkene ([start, slutt] i samples) som transkriberes hver for seg (se delOpp i lyd.ts). Uten: hele lyden. */
export type TilArbeider = { type: "start"; data: Arbeiderdata } | { type: "transkriber"; id: number; lyd: Float32Array; deler?: Array<[number, number]> } | { type: "avslutt" };
export type FraArbeider = { type: "svar"; id: number; tekst: string } | { type: "feil"; id: number; melding: string; lastefeil?: boolean } | { type: "lastet"; ms: number };

let data: Arbeiderdata;
const send = (m: FraArbeider) => process.send?.(m);
process.once("disconnect", () => process.exit(0));

type Gjenkjenner = ((lyd: Float32Array, valg: Record<string, unknown>) => Promise<{ text?: unknown } | Array<{ text?: unknown }>>) & {
  dispose?: () => Promise<void>;
};

let gjenkjenner: Promise<Gjenkjenner> | undefined;

function last(): Promise<Gjenkjenner> {
  gjenkjenner ??= (async () => {
    const t0 = performance.now();
    const tjs = await import(data.modulUrl);
    tjs.env.allowRemoteModels = false;
    tjs.env.allowLocalModels = true;
    tjs.env.localModelPath = data.modellmappe;
    tjs.env.useFSCache = false;
    const g = (await tjs.pipeline("automatic-speech-recognition", data.repo, { device: "cpu", dtype: data.dtype })) as Gjenkjenner;
    send({ type: "lastet", ms: Math.round(performance.now() - t0) } satisfies FraArbeider);
    return g;
  })();
  return gjenkjenner;
}

// Én jobb om gangen: modellen er ikke laget for samtidige kall.
let ko: Promise<void> = Promise.resolve();

process.on("message", (m: TilArbeider) => {
  if (m.type === "start" && !data) {
    data = m.data;
    void last().catch(() => {});
    return;
  }
  if (m.type === "avslutt") {
    ko = ko.then(async () => {
      try {
        if (gjenkjenner) await (await gjenkjenner).dispose?.();
      } catch {}
      process.disconnect?.();
    });
    return;
  }
  if (m.type !== "transkriber") return;
  ko = ko.then(async () => {
    let g: Gjenkjenner;
    try {
      g = await last();
    } catch (e) {
      send({ type: "feil", id: m.id, melding: feiltekst(e), lastefeil: true } satisfies FraArbeider);
      return;
    }
    try {
      // Whisper ser 30 s om gangen. Lange opptak er alt delt i pauser (delOpp), og hvert stykke gjøres om for seg.
      const tekster: string[] = [];
      for (const [a, b] of m.deler ?? [[0, m.lyd.length]]) {
        const lyd = m.lyd.subarray(a, b);
        const lang = lyd.length / 16_000 > 30;
        const ut = await g(lyd, { language: "no", task: "transcribe", ...(lang ? { chunk_length_s: 30, stride_length_s: 5 } : {}) });
        tekster.push(Array.isArray(ut) ? ut.map((x) => String(x?.text ?? "")).join(" ") : String(ut?.text ?? ""));
      }
      send({ type: "svar", id: m.id, tekst: tekster.map((t) => t.trim()).filter(Boolean).join(" ") } satisfies FraArbeider);
    } catch (e) {
      send({ type: "feil", id: m.id, melding: feiltekst(e) } satisfies FraArbeider);
    }
  });
});

function feiltekst(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 500);
}
