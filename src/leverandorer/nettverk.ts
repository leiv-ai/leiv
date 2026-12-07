/**
 * Nettverksfeil fra fetch på norsk, og lengre ventetid for lokale modeller. Brukes av den OpenAI-kompatible klienten
 * (openai.ts) og av språkvasken mot Ollama (src/ollama.ts), så samtalen, Språkvask og «Vask med NB Borealis» gir samme tekst.
 * Importerer bare typene fra src/agent/typer.ts, så filen kan brukes overalt uten sirkulære importer.
 */
import { Turfeil } from "../agent/typer.js";
import { erLokalAdresse, kjentLokalTjeneste } from "../modelladresse.js";

/**
 * Skytilbyderne i modellkatalogen (src/modellkatalog.ts) som krever nøkkel, etter vertsnavnet. Feil fra dem blir `Turfeil`,
 * slik at samtalen kan vise «Legg til nøkkel» eller «Endre nøkkel».
 */
const SKYTILBYDERE: Record<string, { tilbyder: string; navn: string }> = {
  "api.openai.com": { tilbyder: "openai", navn: "OpenAI API" },
  "generativelanguage.googleapis.com": { tilbyder: "gemini", navn: "Google Gemini" },
  "api.mistral.ai": { tilbyder: "mistral", navn: "Mistral" },
  "openrouter.ai": { tilbyder: "openrouter", navn: "OpenRouter" },
};

export function skytilbyder(baseUrl: string): { tilbyder: string; navn: string } | undefined {
  try {
    return SKYTILBYDERE[new URL(baseUrl).hostname.toLowerCase()];
  } catch {
    return undefined;
  }
}

export { erLokalAdresse as paMaskinen };

export const MODELL_ADRESSE_ENDRET =
  "Modellen ba Leiv om å bruke en annen adresse. Sjekk adressen til modelltilbyderen og prøv på nytt.";

/** Modellkallet blir på adressen brukeren har valgt. Brukes sammen med `redirect: "manual"`. */
export async function kontrollerModellsvar(svar: Response, lokal: boolean): Promise<Response> {
  if (svar.status >= 300 && svar.status < 400) {
    await svar.body?.cancel().catch(() => {});
    throw new Error(
      lokal ? "Den lokale modellen ba Leiv bruke en annen adresse. Sjekk adressen under Innstillinger → KI-modeller og prøv igjen." : MODELL_ADRESSE_ENDRET,
    );
  }
  return svar;
}

/**
 * Ollama eller LM Studio på maskinen, etter tilbyderen i konfig. Porten alene avgjør ikke. Samme regel som personvernet
 * bruker (`kjentLokalTjeneste` i src/modelladresse.ts). Et eget endepunkt brukeren har merket som lokalt på Ollamas adresse,
 * kan i tillegg få Ollama-veien når Ollamas eget API svarer der (`kanVaereOllama` i src/modellkatalog.ts og
 * `gjenkjentOllama` i ollamachat.ts). Det endrer bare hvordan Leiv snakker med tjenesten, ikke om den regnes som lokal.
 */
export function lokalTjener(baseUrl: string, tilbyder?: string): "ollama" | "lmstudio" | undefined {
  return kjentLokalTjeneste({ baseUrl, tilbyder });
}

/** Feilkoden i en nettverksfeil fra fetch. Undici legger den i `cause`, av og til i en AggregateError. */
export function nettverkskode(e: unknown, dybde = 0): string | undefined {
  if (!e || typeof e !== "object" || dybde > 4) return undefined;
  const o = e as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof o.code === "string") return o.code;
  if (Array.isArray(o.errors)) {
    for (const f of o.errors) {
      const kode = nettverkskode(f, dybde + 1);
      if (kode) return kode;
    }
  }
  return nettverkskode(o.cause, dybde + 1);
}

const NETTVERKSKODER = /^(ECONNREFUSED|ECONNRESET|ECONNABORTED|EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|UND_ERR_[A-Z_]+)$/;

/** Tjenesten svarte ikke innen tidsgrensen: den kjører, men er treg (ikke det samme som at den er nede). */
const TIDSKODER = new Set(["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "ETIMEDOUT"]);

/** true når fetch gav opp fordi svaret ikke kom innen tidsgrensen (undici, ETIMEDOUT eller AbortSignal.timeout). */
export function erTidsavbrudd(e: unknown, dybde = 0): boolean {
  if (!e || typeof e !== "object" || e instanceof Turfeil || dybde > 4) return false;
  if ((e as { name?: unknown }).name === "TimeoutError") return true;
  const kode = nettverkskode(e);
  if (kode !== undefined && TIDSKODER.has(kode)) return true;
  return erTidsavbrudd((e as { cause?: unknown }).cause, dybde + 1);
}

/** true når fetch feilet fordi tjenesten ikke svarte eller forbindelsen ble brutt (ikke et HTTP-svar med feil). */
export function erNettverksfeil(e: unknown): boolean {
  if (e instanceof Turfeil) return false;
  if (erTidsavbrudd(e)) return true;
  const kode = nettverkskode(e);
  if (kode && NETTVERKSKODER.test(kode)) return true;
  return e instanceof TypeError && /fetch failed|terminated|other side closed|socket/i.test(e.message);
}

/** true når brukeren stoppet (Stopp), ikke når signalet gikk ut på tid (AbortSignal.timeout). */
export function stoppetAvBrukeren(signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted) && !erTidsavbrudd(signal!.reason);
}

/** Undicis standard for headersTimeout og bodyTimeout i Nodes fetch. */
export const STANDARD_TIDSGRENSE_MS = 300_000;

/**
 * Tidsgrensen for Ollama, LM Studio og andre modeller på maskinen: en stor modell kan bruke minutter på å lastes, og Ollama
 * setter forespørsler i kø når den er opptatt. Kan settes med LEIV_LOKAL_TIDSGRENSE_MS (millisekunder).
 */
export const LOKAL_TIDSGRENSE_MS = 15 * 60_000;

export function lokalTidsgrenseMs(): number {
  const t = Number(process.env.LEIV_LOKAL_TIDSGRENSE_MS);
  return Number.isFinite(t) && t > 0 ? t : LOKAL_TIDSGRENSE_MS;
}

type Dispatcherklasse = new (valg: { headersTimeout: number; bodyTimeout: number }) => object;
const dispatchere = new Map<number, object | null>();

/**
 * Tillegget til fetch for en modell på maskinen: en dispatcher med `lokalTidsgrenseMs()` som headersTimeout og bodyTimeout,
 * og tidsgrensen som faktisk gjelder (til feilmeldingen). Nodes fetch (undici) godtar `dispatcher` i RequestInit. undici er
 * ikke en egen avhengighet i Leiv: klassen hentes fra Nodes egen globale dispatcher (Symbol.for("undici.globalDispatcher.1")).
 * Finnes den ikke, gjelder standarden på 5 minutter.
 */
export function lokalFetch(): { init: { dispatcher?: object }; tidsgrenseMs: number } {
  const ms = lokalTidsgrenseMs();
  if (!dispatchere.has(ms)) {
    let d: object | null = null;
    try {
      const global = (globalThis as Record<symbol, unknown>)[Symbol.for("undici.globalDispatcher.1")] as { constructor?: unknown } | undefined;
      const Klasse = global?.constructor as Dispatcherklasse | undefined;
      if (typeof Klasse === "function" && Klasse.name === "Agent") d = new Klasse({ headersTimeout: ms, bodyTimeout: ms });
    } catch {
      d = null;
    }
    dispatchere.set(ms, d);
  }
  const d = dispatchere.get(ms) ?? null;
  return d ? { init: { dispatcher: d }, tidsgrenseMs: ms } : { init: {}, tidsgrenseMs: STANDARD_TIDSGRENSE_MS };
}

/** «15 minutter», «1 minutt», «30 sekunder». */
export function varighetstekst(ms: number): string {
  if (ms >= 60_000) {
    const m = Math.round(ms / 60_000);
    return `${m} ${m === 1 ? "minutt" : "minutter"}`;
  }
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s} ${s === 1 ? "sekund" : "sekunder"}`;
}

/**
 * Norsk tekst i stedet for «fetch failed». Ollama og LM Studio på maskinen gir en `Turfeil`: `lokal-treg`
 * når tidsgrensen gikk ut (tjenesten kjører, men er opptatt eller laster modellen), ellers `lokal-nede`. Andre adresser gir
 * en vanlig feil. `underveis`: forbindelsen ble brutt mens svaret kom. `feil` er feilen fra fetch, og `tidsgrenseMs`
 * tidsgrensen som gjaldt.
 */
export function nettverksfeil(base: string, tilbyder: string | undefined, underveis = false, valg: { feil?: unknown; tidsgrenseMs?: number } = {}): Error {
  let vert = base;
  try {
    vert = new URL(base).host;
  } catch {
    // ugyldig adresse: vis den som den er
  }
  const lokal = lokalTjener(base, tilbyder);
  const treg = valg.feil !== undefined && erTidsavbrudd(valg.feil);
  const tid = varighetstekst(valg.tidsgrenseMs ?? STANDARD_TIDSGRENSE_MS);
  if (lokal === "ollama") {
    if (treg) return new Turfeil(`Ollama har ikke svart på ${tid}. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.`, "lokal-treg", { tilbyder: "ollama" });
    const tekst = underveis ? `Ollama sluttet å svare underveis (${vert}). Start Ollama og prøv igjen.` : `Ollama svarer ikke på ${vert}. Start Ollama og prøv igjen.`;
    return new Turfeil(tekst, "lokal-nede", { tilbyder: "ollama" });
  }
  if (lokal === "lmstudio") {
    if (treg) return new Turfeil(`LM Studio har ikke svart på ${tid}. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.`, "lokal-treg", { tilbyder: "lmstudio" });
    const tekst = underveis
      ? `LM Studio sluttet å svare underveis (${vert}). Start serveren i LM Studio og prøv igjen.`
      : `LM Studio svarer ikke på ${vert}. Start serveren i LM Studio og prøv igjen.`;
    return new Turfeil(tekst, "lokal-nede", { tilbyder: "lmstudio" });
  }
  const hvem = skytilbyder(base)?.navn ?? "modellen";
  if (treg) return new Error(`${hvem.charAt(0).toUpperCase()}${hvem.slice(1)} på ${vert} har ikke svart på ${tid}. Prøv igjen.`);
  return new Error(
    underveis ? `Forbindelsen til ${hvem} på ${vert} ble brutt underveis. Prøv igjen.` : `Fikk ikke kontakt med ${hvem} på ${vert}. Sjekk adressen og nettforbindelsen, og prøv igjen.`,
  );
}
