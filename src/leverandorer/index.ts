import { hentNokkel, ukryptertNokkelGrunn, type Konfig, type Modelloppsett } from "../konfig.js";
import { FASTE_MODELLER, kanVaereOllama, tilbyderFor } from "../modellkatalog.js";
import { lagAnthropicKlient } from "./anthropic.js";
import { lagOpenAIKlient } from "./openai.js";
import { lagClaudeCode, lagCodex, type MiljoForMcp } from "./ekstern.js";
import type { Leverandor } from "./typer.js";
import type { Melding } from "../agent/typer.js";
import { kjenteHemmeligheter, sladdHemmeligheter, sladdVerdi } from "../agent/hemmeligheter.js";
import { lokalOllamaUrl, OLLAMA_IKKE_LOKAL } from "../ollama.js";
import { Turfeil } from "../agent/typer.js";
import type { Turstyrke } from "../styrke.js";
import { erLokalModell } from "../agent/modellbytte.js";
import { abonnementAvFor, abonnementTillatt } from "../bygginnstillinger.js";

export type McpMiljo = () => Omit<MiljoForMcp, "LEIV_OKT" | "LEIV_ARBEIDSMAPPE">;

/**
 * true når modellkatalogen (de faste listene i src/modellkatalog.ts) sier at modellen ikke kan bruke verktøy, for eksempel
 * NB Borealis. Står modellen ikke i listen, men alle tilbyderens kjente modeller er uten verktøy (Borealis med en annen
 * kvantisering), gjelder det samme. Andre lokale modeller uten verktøy oppdages på første svar (se openai.ts).
 */
export function utenVerktoyIKatalogen(m: Modelloppsett): boolean {
  if (m.type === "claude-code" || m.type === "codex") return false;
  const liste = FASTE_MODELLER[tilbyderFor(m)];
  if (!liste?.length) return false;
  const treff = liste.find((x) => x.modell === m.modell);
  return treff ? !treff.verktoy : liste.every((x) => !x.verktoy);
}

/**
 * `planlagt`: turen er en planlagt kjøring (lokale modeller får da lavere temperatur, se `PLANLAGT_TEMPERATUR`).
 * `styrke`: styrken for turen (`valgtStyrke` i src/styrke.ts), og om Ultracode eller Ultra er på.
 */
export function lagLeverandor(m: Modelloppsett, konfig: Konfig, mcpMiljo: McpMiljo, valg: { planlagt?: boolean; styrke?: Turstyrke } = {}): Leverandor {
  return medHemmelighetsvask(lagUvasket(m, konfig, mcpMiljo, valg));
}

/**
 * Den siste vasken før noe går til en leverandør (src/agent/hemmeligheter.ts): instruksen, hele historikken (også eldre
 * samtaler og det en annen modell har lest før et modellbytte), og for Claude Code og Codex oppdraget og
 * samtalereferatet. Nøkler, passord og kjente verdier byttes med en markør. Gjelder alle modeller, også lokale.
 */
export function medHemmelighetsvask(l: Leverandor): Leverandor {
  if (l.type === "modell") {
    const kjor = l.kjor.bind(l);
    l.kjor = (v) => {
      const kjente = kjenteHemmeligheter();
      const s = (t: string) => sladdHemmeligheter(t, kjente).tekst;
      return kjor({
        ...v,
        system: s(v.system),
        ...(v.systemUtenVerktoy !== undefined ? { systemUtenVerktoy: s(v.systemUtenVerktoy) } : {}),
        meldinger: sladdMeldinger(v.meldinger, kjente),
      });
    };
    return l;
  }
  const kjorTur = l.kjorTur.bind(l);
  l.kjorTur = (v) => {
    const kjente = kjenteHemmeligheter();
    const s = (t: string) => sladdHemmeligheter(t, kjente).tekst;
    return kjorTur({ ...v, prompt: s(v.prompt), system: s(v.system), ...(v.promptNyOkt !== undefined ? { promptNyOkt: s(v.promptNyOkt) } : {}) });
  };
  return l;
}

/** Skjul hemmeligheter i historikken. Bruk de rensede blokkene hvis råformatet må utelates. */
export function sladdMeldinger(meldinger: Melding[], kjente: readonly string[] = kjenteHemmeligheter()): Melding[] {
  return meldinger.map(({ raa, ...m }) => ({
    ...m,
    ...(raa && JSON.stringify(sladdVerdi(raa.innhold, kjente)) === JSON.stringify(raa.innhold) ? { raa } : {}),
    blokker: m.blokker.map((b) => {
      switch (b.type) {
        case "tekst":
        case "kontekst":
          return { ...b, tekst: sladdHemmeligheter(b.tekst, kjente).tekst };
        case "verktoyresultat":
          return { ...b, innhold: sladdHemmeligheter(b.innhold, kjente).tekst };
        case "verktoykall":
          return { ...b, input: sladdVerdi(b.input, kjente) };
      }
    }),
  }));
}

function lagUvasket(m: Modelloppsett, konfig: Konfig, mcpMiljo: McpMiljo, valg: { planlagt?: boolean; styrke?: Turstyrke } = {}): Leverandor {
  const planlagt = Boolean(valg.planlagt);
  const styrke: Turstyrke = { ...valg.styrke, ...(planlagt ? { ultra: false } : {}) };
  // Et lagret oppsett for Claude Code eller Codex: vennlig melding, og ingen agent startes. Oppsettet blir stående.
  if ((m.type === "claude-code" || m.type === "codex") && !abonnementTillatt()) throw new Turfeil(abonnementAvFor(m), "abonnement-av");
  switch (m.type) {
    case "claude-code":
      return lagClaudeCode(mcpMiljo, m.modell, styrke);
    case "codex":
      return lagCodex(mcpMiljo, m.modell, styrke);
    case "anthropic": {
      const nokkel = hentNokkel(m);
      return lagAnthropicKlient({ apiNokkel: nokkel, modell: m.modell, effort: styrke.verdi });
    }
    case "openai": {
      const baseUrl = m.baseUrl || "https://api.openai.com/v1";
      return lagOpenAIKlient({ baseUrl, modell: m.modell || "gpt-5", apiNokkel: nokkelTil(m, baseUrl), planlagt, styrke: styrke.verdi });
    }
    case "ollama": {
      // Samme regel som modellkatalogen, status og språkvask: Leiv spør bare Ollama på denne maskinen.
      const url = lokalOllamaUrl(m.baseUrl || konfig.borealis.ollamaUrl);
      if (!url) throw new Turfeil(OLLAMA_IKKE_LOKAL, "trenger-tilsyn", { tilbyder: "ollama" });
      return lagOpenAIKlient({ baseUrl: `${url}/v1`, modell: m.modell || "", tilbyder: "ollama", planlagt, styrke: styrke.verdi, modellnavn: m.navn });
    }
    case "openai-kompatibel":
      if (!m.baseUrl) throw new Error(`Modellen «${m.navn}» mangler adresse (baseUrl).`);
      return lagOpenAIKlient({
        baseUrl: m.baseUrl,
        modell: m.modell || "",
        apiNokkel: nokkelTil(m, m.baseUrl),
        tilbyder: m.tilbyder,
        planlagt,
        styrke: styrke.verdi,
        modellnavn: m.navn,
        lokalModell: erLokalModell(m),
        kanVaereOllama: kanVaereOllama(m, konfig.borealis.ollamaUrl),
      });
  }
}

/** API-nøkkelen til modellen, men aldri over en ukryptert forbindelse (http) til en annen maskin (se `ukryptertNokkelGrunn`). */
function nokkelTil(m: Modelloppsett, adresse: string): string | undefined {
  const nokkel = hentNokkel(m);
  const grunn = nokkel ? ukryptertNokkelGrunn(adresse) : undefined;
  if (grunn) throw new Turfeil(grunn, "trenger-tilsyn", { tilbyder: m.tilbyder });
  return nokkel;
}

/**
 * Ferdige forslag som vises i oppsettet. Modellnavnene er de samme som i de faste listene i src/modellkatalog.ts
 * (kontrollert mot leverandørenes dokumentasjon 29.11.2026). Claude Code og Codex installeres og logges inn av Leiv, men
 * bare i utgaver med `abonnement` på (se `modellforslag`).
 */
export const ALLE_MODELLFORSLAG: (Omit<Modelloppsett, "id"> & { forklaring: string })[] = [
  { navn: "Claude (abonnement)", type: "claude-code", tilbyder: "claude-abonnement", forklaring: "Bruker Claude Pro, Max, Team eller Enterprise via Claude Code. Leiv installerer og logger inn under Innstillinger › Kontoer." },
  { navn: "ChatGPT (abonnement)", type: "codex", tilbyder: "chatgpt-abonnement", forklaring: "Bruker ChatGPT Plus, Pro, Business eller Enterprise via Codex. Leiv installerer og logger inn under Innstillinger › Kontoer." },
  { navn: "Claude API", type: "anthropic", tilbyder: "anthropic", modell: "claude-opus-5-5", apiNokkelEnv: "ANTHROPIC_API_KEY", forklaring: "Betal per bruk med API-nøkkel fra Anthropic." },
  { navn: "OpenAI API", type: "openai", tilbyder: "openai", modell: "gpt-6.2-sol", apiNokkelEnv: "OPENAI_API_KEY", baseUrl: "https://api.openai.com/v1", forklaring: "Betal per bruk med API-nøkkel fra OpenAI." },
  { navn: "Google Gemini", type: "openai-kompatibel", tilbyder: "gemini", modell: "gemini-4-hydrogen", apiNokkelEnv: "GEMINI_API_KEY", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", forklaring: "Betal per bruk med API-nøkkel fra Google AI Studio." },
  { navn: "Mistral", type: "openai-kompatibel", tilbyder: "mistral", modell: "mistral-medium-latest", apiNokkelEnv: "MISTRAL_API_KEY", baseUrl: "https://api.mistral.ai/v1", forklaring: "Betal per bruk med API-nøkkel fra Mistral AI." },
  { navn: "OpenRouter", type: "openai-kompatibel", tilbyder: "openrouter", apiNokkelEnv: "OPENROUTER_API_KEY", baseUrl: "https://openrouter.ai/api/v1", forklaring: "Hundrevis av modeller fra mange laber med én nøkkel fra OpenRouter." },
  { navn: "Ollama (lokal)", type: "ollama", tilbyder: "ollama", forklaring: "Kjør åpne modeller lokalt på maskinen din. Ingen data forlater maskinen." },
  { navn: "LM Studio (lokal)", type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", forklaring: "Lokale modeller via LM Studio sin server." },
  { navn: "Annet OpenAI-kompatibelt API", type: "openai-kompatibel", forklaring: "For eksempel vLLM, llama.cpp, Azure eller virksomhetens egen modellserver." },
];

/** Forslagene for denne utgaven: uten Claude Code og Codex når `abonnement` er av. */
export function modellforslag(): typeof ALLE_MODELLFORSLAG {
  return abonnementTillatt() ? ALLE_MODELLFORSLAG : ALLE_MODELLFORSLAG.filter((f) => f.type !== "claude-code" && f.type !== "codex");
}
