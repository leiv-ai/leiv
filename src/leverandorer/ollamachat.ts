/**
 * Ollamas eget chat-API (`/api/chat`) for Ollama-modeller med verktøy, så Leiv kan be om nok kontekst (`num_ctx`).
 *
 * `/v1/chat/completions` ignorerer `num_ctx` (prøvd med Ollama 0.40.19). Der bruker Ollama sin standard, 4 096 tokens på
 * maskiner uten et stort skjermkort, og Leivs instruks og verktøyliste er alene lengre enn det. Ollama kuttet da instruksen
 * og kastet hele samtalen («truncating input prompt limit=2050 prompt=4659»). Et kall til
 * /v1 laster dessuten modellen på nytt med standarden, så alle kall til en modell må gå samme vei.
 *
 * Bare modeller med verktøy (`capabilities` i /api/show) og en kjent grense (`<arkitektur>.context_length`) bruker denne
 * veien. Modeller uten verktøy (NB Borealis) har en kort instruks og bruker /v1 som før, med Ollamas standard. Da laster
 * ikke språkvasken (som også bruker standarden) Borealis på nytt etter hvert svar.
 */
import { lokalOllamaUrl } from "../ollama.js";

/**
 * Høyst så mange tokens Leiv ber om. Minnet til konteksten blir da cirka 1,8 GB for
 * qwen3:1.7b og 2,4 GB for en 8B-modell.
 */
export const OLLAMA_MAKS_KONTEKST = 16_384;

/** Det Leiv trenger å vite om en Ollama-modell fra /api/show. */
export interface Ollamainfo {
  /** Modellen kan bruke verktøy. */
  verktoy: boolean;
  /** Konteksten modellen er laget for, i tokens. */
  maks?: number;
}

/** Svarene fra /api/show per adresse og modell, så lenge Leiv kjører. Bare svar som kunne leses, huskes. */
const INFO = new Map<string, Ollamainfo>();

/**
 * Adresser og modeller der Ollamas eget API ikke svarte da Leiv spurte (`gjenkjentOllama`), med tidspunktet. Leiv spør
 * ikke på nytt før `IKKE_OLLAMA_MS` har gått, så et endepunkt som ikke er Ollama, ikke får et ekstra kall hver tur.
 */
const IKKE_OLLAMA = new Map<string, number>();
const IKKE_OLLAMA_MS = 5 * 60_000;

/** Bare for tester: glem svarene fra /api/show. */
export function glemOllamainfo(): void {
  INFO.clear();
  IKKE_OLLAMA.clear();
}

const kortTid = (signal?: AbortSignal) => AbortSignal.any([AbortSignal.timeout(1500), ...(signal ? [signal] : [])]);

/** Ollama på denne maskinen bak en OpenAI-kompatibel adresse (`http://127.0.0.1:11434/v1`), ellers undefined. */
export function ollamaRot(base: string): string | undefined {
  try {
    const u = new URL(base);
    if (!/^\/v1\/?$/.test(u.pathname)) return undefined;
    return lokalOllamaUrl(u.origin) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Ollama bak et eget endepunkt Leiv ikke har knyttet til Ollama: adressen til Ollamas eget API når det svarer for modellen
 * på samme adresse (/api/show med `capabilities`), ellers undefined. Da gjelder Ollama-veien. Kalleren avgjør hvilke
 * endepunkter som spørres (`kanVaereOllama` i src/modellkatalog.ts). Svaret gjør ikke endepunktet lokalt.
 */
export async function gjenkjentOllama(base: string, modell: string, signal?: AbortSignal): Promise<string | undefined> {
  if (!modell) return undefined;
  const url = ollamaRot(base);
  if (!url) return undefined;
  const nokkel = `${url}|${modell}`;
  const sist = IKKE_OLLAMA.get(nokkel);
  if (sist !== undefined && Date.now() - sist < IKKE_OLLAMA_MS) return undefined;
  if (await ollamainfo(url, modell, signal)) {
    IKKE_OLLAMA.delete(nokkel);
    return url;
  }
  if (!signal?.aborted) IKKE_OLLAMA.set(nokkel, Date.now());
  return undefined;
}

/** Om modellen kan bruke verktøy, og konteksten den er laget for (/api/show). Undefined når Ollama ikke svarte. */
export async function ollamainfo(url: string, modell: string, signal?: AbortSignal): Promise<Ollamainfo | undefined> {
  const nokkel = `${url}|${modell}`;
  const kjent = INFO.get(nokkel);
  if (kjent) return kjent;
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: modell }),
      redirect: "error",
      signal: kortTid(signal),
    });
    if (!r.ok) return undefined;
    const d = (await r.json()) as { capabilities?: unknown; model_info?: Record<string, unknown>; details?: { context_length?: unknown } };
    if (!Array.isArray(d.capabilities)) return undefined;
    const fraInfo = Object.entries(d.model_info ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1];
    const maks = [fraInfo, d.details?.context_length].find((v): v is number => typeof v === "number" && v > 0);
    const info: Ollamainfo = { verktoy: d.capabilities.includes("tools"), ...(maks ? { maks } : {}) };
    INFO.set(nokkel, info);
    return info;
  } catch {
    return undefined;
  }
}

/** Konteksten modellen er lastet med nå (`context_length` i /api/ps), ellers undefined. */
export async function ollamaLastetKontekst(url: string, modell: string, signal?: AbortSignal): Promise<number | undefined> {
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/api/ps`, { redirect: "error", signal: kortTid(signal) });
    if (!r.ok) return undefined;
    const d = (await r.json()) as { models?: { name?: string; model?: string; context_length?: unknown }[] };
    const treff = d.models?.find((x) => x.name === modell || x.model === modell);
    return typeof treff?.context_length === "number" && treff.context_length > 0 ? treff.context_length : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Konteksten Leiv ber Ollama om for en modell med verktøy: modellens egen grense, men høyst `OLLAMA_MAKS_KONTEKST`. Er
 * modellen allerede lastet med mer (brukeren har satt `OLLAMA_CONTEXT_LENGTH` høyere, eller maskinen har et stort
 * skjermkort), brukes det, så modellen ikke lastes på nytt med mindre plass. Undefined for modeller uten verktøy, når
 * grensen ikke er kjent og når Ollama ikke svarte: da går kallet til /v1 som før.
 */
export async function ollamaNumCtx(url: string, modell: string, signal?: AbortSignal): Promise<number | undefined> {
  const info = await ollamainfo(url, modell, signal);
  if (!info?.verktoy || !info.maks) return undefined;
  const onsket = Math.min(info.maks, OLLAMA_MAKS_KONTEKST);
  const lastet = await ollamaLastetKontekst(url, modell, signal);
  return lastet !== undefined && lastet > onsket ? lastet : onsket;
}

/* =====================================================================
   Forespørselen og svaret
   ===================================================================== */

/** Meldingene i OpenAI-formatet (`tilOpenAI` i openai.ts, der hvert kall allerede har et resultat). */
export interface OpenAIMelding {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface OllamaMelding {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; function: { name: string; arguments: Record<string, unknown> } }[];
  tool_call_id?: string;
  tool_name?: string;
}

/** Argumentene som objekt (Ollama vil ha et objekt, ikke en JSON-streng). */
function argumentobjekt(arg: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(arg);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Fra OpenAI-formatet til Ollamas: argumentene som objekt, og navnet på verktøyet i hvert resultat (`tool_name`). */
export function tilOllama(meldinger: readonly OpenAIMelding[]): OllamaMelding[] {
  const navn = new Map<string, string>();
  return meldinger.map((m): OllamaMelding => {
    if (m.role === "assistant" && m.tool_calls?.length) {
      for (const k of m.tool_calls) navn.set(k.id, k.function.name);
      return {
        role: "assistant",
        content: m.content ?? "",
        tool_calls: m.tool_calls.map((k) => ({ id: k.id, function: { name: k.function.name, arguments: argumentobjekt(k.function.arguments) } })),
      };
    }
    if (m.role === "tool") {
      const verktoy = m.tool_call_id ? navn.get(m.tool_call_id) : undefined;
      return { role: "tool", content: m.content ?? "", ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}), ...(verktoy ? { tool_name: verktoy } : {}) };
    }
    return { role: m.role, content: m.content ?? "" };
  });
}

/**
 * Kroppen til /api/chat. Temperaturen og `num_ctx` står i `options`. Styrken heter `think` her: de samme nivåene som
 * `reasoning_effort` på /v1, men «Av» (`none`) er `false`.
 */
export function ollamaKropp(v: { modell: string; meldinger: OllamaMelding[]; numCtx: number; temperatur?: number; styrke?: string }): Record<string, unknown> {
  return {
    model: v.modell,
    messages: v.meldinger,
    stream: true,
    options: { num_ctx: v.numCtx, ...(v.temperatur !== undefined ? { temperature: v.temperatur } : {}) },
    ...(v.styrke ? { think: v.styrke === "none" ? false : v.styrke } : {}),
  };
}

export interface Ollamasvar {
  tekst: string;
  /** Verktøykallene, med argumentene som JSON-tekst (som i /v1, så `tolkArgumenter` kan kontrollere dem). */
  kall: { id: string; navn: string; arg: string }[];
  /** `done_reason` i siste linje («stop», «length» …). */
  ferdigGrunn: string;
}

/**
 * Leser svaret fra /api/chat: én JSON-linje per bit (NDJSON). Teksten står i `message.content`, resonneringen i
 * `message.thinking`, og verktøykallene kommer hele i `message.tool_calls`. En linje med `error` gir en feil.
 */
export async function lesOllamastrom(
  kropp: AsyncIterable<Uint8Array>,
  cb: { onTekst: (tekst: string) => void; onTenker?: (tekst: string) => void },
): Promise<Ollamasvar> {
  let tekst = "";
  const kall: Ollamasvar["kall"] = [];
  let ferdigGrunn = "";
  const linje = (l: string) => {
    if (!l.trim()) return;
    let h: {
      error?: unknown;
      message?: { content?: unknown; thinking?: unknown; tool_calls?: { id?: unknown; function?: { name?: unknown; arguments?: unknown } }[] };
      done?: boolean;
      done_reason?: unknown;
    };
    try {
      h = JSON.parse(l);
    } catch {
      return;
    }
    if (h.error !== undefined) {
      const melding = typeof h.error === "string" ? h.error : (h.error as { message?: unknown } | null)?.message;
      throw new Error(`Modellen svarte med feil: ${(typeof melding === "string" && melding ? melding : "ukjent feil").slice(0, 500)}`);
    }
    const m = h.message;
    if (typeof m?.thinking === "string" && m.thinking) cb.onTenker?.(m.thinking);
    if (typeof m?.content === "string" && m.content) {
      tekst += m.content;
      cb.onTekst(m.content);
    }
    for (const k of Array.isArray(m?.tool_calls) ? m.tool_calls : []) {
      const a = k.function?.arguments;
      kall.push({
        id: typeof k.id === "string" && k.id ? k.id : `kall_${Date.now()}_${kall.length}`,
        navn: typeof k.function?.name === "string" ? k.function.name : "",
        arg: typeof a === "string" ? a : JSON.stringify(a ?? {}),
      });
    }
    if (h.done && typeof h.done_reason === "string") ferdigGrunn = h.done_reason;
  };
  const dekoder = new TextDecoder();
  let buffer = "";
  for await (const bit of kropp) {
    buffer += dekoder.decode(bit, { stream: true });
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const l = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      linje(l);
    }
  }
  linje(buffer + dekoder.decode());
  return { tekst, kall, ferdigGrunn };
}
