/** Delt av samtalen, minnet og modellvelgeren. Bare disse adressene kontrolleres også for tjenesteeier. */
export function erLokalAdresse(adresse?: string): boolean {
  if (!adresse) return false;
  try {
    const u = new URL(adresse);
    return (u.protocol === "http:" || u.protocol === "https:") && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

interface Modelladresse {
  type: string;
  baseUrl?: string;
  /** Tilbyderen i modellkatalogen (src/modellkatalog.ts). */
  tilbyder?: string;
  /** Brukeren har bekreftet at et eget endepunkt på maskinen ikke sender data videre. */
  bekreftetLokal?: boolean;
}

/**
 * Tjenesten på maskinen Leiv kjenner igjen for et OpenAI-kompatibelt endepunkt, ellers undefined. Bare tilbyderen i
 * konfig avgjør: Ollama (også NB Borealis) og LM Studio. Leiv setter tilbyderen når tjenesten har svart på sitt eget API:
 * LM Studio i `hentLmStudio` og Ollama i `hentOllama` (se `knyttTilLmStudio` og `knyttTilOllama` i src/modellkatalog.ts).
 * Porten alene sier ikke hvilken tjeneste det er: andre programmer kan også lytte på 1234 eller 11434 og sende tekstene
 * videre. Klienten (src/leverandorer/openai.ts), modellvalget og personvernet bruker denne, så de gir samme svar for
 * samme adresse.
 */
export function kjentLokalTjeneste(m?: Pick<Modelladresse, "baseUrl" | "tilbyder">): "ollama" | "lmstudio" | undefined {
  if (!m || !erLokalAdresse(m.baseUrl)) return undefined;
  if (m.tilbyder === "ollama" || m.tilbyder === "borealis") return "ollama";
  if (m.tilbyder === "lmstudio") return "lmstudio";
  return undefined;
}

/**
 * Om data blir på maskinen. Ollama-klienten stanser hvis adressen ikke er på denne maskinen. Et OpenAI-kompatibelt
 * endepunkt på maskinen er bare lokalt når Leiv kjenner igjen tjenesten (`kjentLokalTjeneste`), eller når brukeren har
 * bekreftet det. Andre programmer på maskinen kan sende tekstene videre til en skytjeneste.
 */
export function erLokalModell(m?: Modelladresse): boolean {
  if (m?.type === "ollama") return true;
  if (m?.type !== "openai-kompatibel" || !erLokalAdresse(m.baseUrl)) return false;
  return kjentLokalTjeneste(m) !== undefined || m.bekreftetLokal === true;
}

/**
 * Et eget endepunkt på maskinen som Leiv ikke kjenner igjen, og som brukeren ikke har bekreftet som lokalt. Det får
 * samme regler som en skytjeneste, fordi programmet bak adressen kan sende tekstene videre.
 */
export function erUkjentEndepunkt(m?: Modelladresse): boolean {
  return m?.type === "openai-kompatibel" && erLokalAdresse(m.baseUrl) && !erLokalModell(m);
}

/** Om brukeren kan bekrefte at endepunktet er lokalt: et eget endepunkt på maskinen som Leiv ikke kjenner igjen. */
export function kanBekrefteLokal(m?: Modelladresse): boolean {
  return m?.type === "openai-kompatibel" && erLokalAdresse(m.baseUrl) && kjentLokalTjeneste(m) === undefined;
}

const kjenteMottakere = new Map([
  ["https://api.openai.com", "OpenAI"],
  ["https://api.anthropic.com", "Anthropic"],
  ["https://generativelanguage.googleapis.com", "Google"],
  ["https://api.mistral.ai", "Mistral AI"],
  ["https://openrouter.ai", "OpenRouter"],
]);

/** Navnet brukes også som mottaker i lagrede samtykker. En egen tjeneste identifiseres med protokoll, vert og port. */
export function mottakerForModell(m?: Modelladresse): string | undefined {
  if (!m || erLokalModell(m)) return undefined;
  if (m.type === "claude-code" || m.type === "anthropic" && !m.baseUrl) return "Anthropic";
  if (m.type === "codex" || m.type === "openai" && !m.baseUrl) return "OpenAI";
  try {
    const u = new URL(m.baseUrl ?? "");
    if (u.protocol === "https:" || u.protocol === "http:") return kjenteMottakere.get(u.origin) ?? u.origin;
  } catch {}
  return "leverandøren";
}

export function modelladresseFeil(adresse: string): string | undefined {
  try {
    const u = new URL(adresse);
    if (u.hostname === "0.0.0.0" || u.hostname.endsWith(".localhost")) return "Bruk localhost eller 127.0.0.1 for en modell på din egen maskin.";
    if (u.protocol === "https:" || erLokalAdresse(adresse)) return undefined;
  } catch {}
  return "Bruk en HTTPS-adresse for en modell på en annen maskin. HTTP kan brukes på din egen maskin.";
}

/**
 * Eldre utgaver merket også interne HTTP-tjenester og alle endepunkter på maskinen som lokale. Behold valget og beskytt
 * historikken når brukeren bytter.
 */
export function beholdModellvalg(m?: Modelladresse): boolean {
  if (erLokalModell(m) || erUkjentEndepunkt(m)) return true;
  return m?.type === "openai-kompatibel" && Boolean(modelladresseFeil(m.baseUrl ?? ""));
}

export const VENT_MED_MODELLBYTTE = "Vent til den lokale modellen er ferdig før du bytter modell.";

export const VELG_MODELL_PA_NYTT = "Samtalen har endret seg. Velg modell på nytt.";

/** Hva brukeren så da samtykkevinduet åpnet. Selve meldingene blir i samtalen. */
export function grunnlagForModellbytte(okt: { id: string; modellId?: string; meldinger: readonly { tid: string }[]; lokalTil?: string }): string {
  return JSON.stringify([okt.id, okt.modellId, okt.meldinger.length, okt.meldinger.at(-1)?.tid, okt.lokalTil]);
}
