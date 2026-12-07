/**
 * Modellkatalogen: alle modellene Leiv kan bruke, gruppert per tilbyder
 * (abonnement, API med nøkkel, lokalt), med laben som har laget modellen, utgivelsesdato («Ny»), favoritter og søk.
 *
 * Typene kopieres for hånd til ui/src/modellkatalog.ts og må holdes like.
 *
 * Personvern: ingenting sendes til en tilbyder før brukeren har lagt inn en nøkkel der, bortsett fra
 * OpenRouters offentlige modelliste (GET /api/v1/models, uten nøkkel), og den kan slås av (`offentligeOppslag`).
 * Lokale tjenere (Ollama, LM Studio) spørres bare på 127.0.0.1 og localhost. Før brukervilkårene er godtatt
 * (src/vilkar.ts), spørres ingen tilbyder på nettet, heller ikke OpenRouters offentlige liste, og ingen nøkkel testes.
 *
 * Tilbyderne «claude-abonnement» og «chatgpt-abonnement» er bare med når bygget har `abonnement` på
 * (src/bygginnstillinger.ts). Ellers er de borte fra katalogen, agentene sjekkes ikke, og de kan ikke velges.
 *
 * Bufring: listene fra nettet ligger i ~/.leiv/modellkatalog.json (gammel etter 24 timer, OpenRouter 6 timer). Lokale
 * tjenere og agentstatusen holdes bare i minnet (15 s og A sin buffer på 60 s). GET svarer innen cirka 2 s med det som
 * finnes, og sender `modellkatalog_endret` når nye data kommer etterpå.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Rute, Rutehjelp } from "./rutekontekst.js";
import type { AgentId, Agentmodell, Agentstatus } from "./agenter/typer.js";
import { agentModeller, listAgentstatus } from "./agenter/index.js";
import { erLokalModell } from "./agent/modellbytte.js";
import { erUkjentEndepunkt, mottakerForModell } from "./modelladresse.js";
import { kanBliStandard, type Modelltilgang } from "./agenter/tilgjengelighet.js";
import {
  BOREALIS_27B,
  BOREALIS_4B,
  erLoopbackUrl,
  hentLagretNokkel,
  normaliserOllamaUrl,
  lagreNokler,
  lesKonfig,
  oppdaterKonfig,
  slettNokkel,
  tilbyderNokkelnavn,
  type Konfig,
  type Leverandortype,
  type Modelloppsett,
} from "./konfig.js";
import { lesJson, skrivJson, stier } from "./stier.js";
import { harOllamaSkytagg, OLLAMA_IKKE_LOKAL, sammeOllamaModell, startOllamaTjeneste } from "./ollama.js";
import { installertOllama } from "./ollamasted.js";
import { vaskHemmeligheter } from "./koblinger/mcp-klient.js";
import { arbeidsflyterAv, fastStyrke, styrkeFraOllama, styrkeFraOpenRouter, type Styrkeinfo } from "./styrke.js";
import { ABONNEMENT_AV, ABONNEMENT_AV_KODE, abonnementTillatt } from "./bygginnstillinger.js";
import { VILKAR_KODE, VILKAR_MELDING, vilkarErGodtatt } from "./vilkar.js";

/** Tilbyderen er den som kjører modellen og får innholdet (eller maskinen selv). Én gruppe i modellvelgeren per tilbyder. */
export type TilbyderId =
  | "claude-abonnement" // Claude Code med brukerens Claude-abonnement
  | "chatgpt-abonnement" // Codex med brukerens ChatGPT-abonnement
  | "anthropic" // Claude API med nøkkel
  | "openai" // OpenAI API med nøkkel
  | "gemini" // Google Gemini API med nøkkel fra Google AI Studio (OpenAI-kompatibelt endepunkt)
  | "mistral"
  | "openrouter" // hundrevis av modeller med én nøkkel
  | "ollama" // lokal, 127.0.0.1:11434
  | "lmstudio" // lokal, 127.0.0.1:1234
  | "borealis" // NB Borealis i Ollama
  | "egendefinert"; // egne OpenAI-kompatible endepunkter fra «Legg til modell»

export const TILBYDERE: readonly TilbyderId[] = [
  "claude-abonnement",
  "chatgpt-abonnement",
  "anthropic",
  "openai",
  "gemini",
  "mistral",
  "openrouter",
  "ollama",
  "lmstudio",
  "borealis",
  "egendefinert",
];

export type Tilbydertype = "abonnement" | "api" | "lokal";

/** Laben som har laget modellen. Vises som et lite ikon på hver rad (ui/src/assets/leverandorer/<lab>.svg). */
export type LabId =
  | "anthropic"
  | "openai"
  | "google"
  | "mistral"
  | "meta"
  | "qwen"
  | "deepseek"
  | "xai"
  | "moonshot"
  | "zhipu"
  | "microsoft"
  | "nvidia"
  | "cohere"
  | "amazon"
  | "minimax"
  | "ibm"
  | "nb" // Nasjonalbiblioteket (NB Borealis): Leivs eget nordlysikon, ikke en fil fra LobeHub
  | "annen"; // ukjent lab: et nøytralt ikon

/** Ikonet til en gruppe eller rad: en lab, eller en tilbyder som ikke lager modeller selv. */
export type Ikonnavn = LabId | "openrouter" | "ollama" | "lmstudio";

/** Den ene handlingen modellvelgeren og Kontoer viser for en tilbyder som ikke er klar. */
export type Tilbyderhandling =
  | "installer" // abonnement: agenten må installeres
  | "logg-inn" // abonnement: agenten må logges inn
  | "legg-til-nokkel" // API: ingen nøkkel
  | "start" // Ollama kjører ikke, men er installert
  | "last-ned" // NB Borealis er ikke lastet ned (eller Ollama er ikke installert)
  | "sjekk-igjen"; // ukjent tilstand, eller noe brukeren må gjøre selv (starte LM Studio)

export interface Tilbydernokkel {
  /** `lagret`: i ~/.leiv/nokler.json under «tilbyder:<id>». `miljo`: fra miljøvariabelen. Verdien sendes aldri. */
  kilde: "lagret" | "miljo";
  miljovariabel?: string;
  /** Siste test av nøkkelen (GET <base>/models), ISO 8601. */
  testet?: string;
  /** false når tilbyderen avviste nøkkelen (401/403) ved siste test. */
  godtatt?: boolean;
  /** Kilde `lagret`, og miljøvariabelen er også satt. Den lagrede går foran, og miljønøkkelen brukes igjen når den fjernes. */
  ogsaIMiljo?: boolean;
}

export interface Tilbyder {
  id: TilbyderId;
  /** «Claude-abonnementet», «ChatGPT-abonnementet», «Anthropic API», «OpenAI API», «Google Gemini», «Mistral», «OpenRouter», «Ollama», «LM Studio», «NB Borealis», «Egne endepunkter». */
  navn: string;
  /** Kort andrelinje: «via Claude Code», «via Codex», «API-nøkkel», «på maskinen». */
  under: string;
  type: Tilbydertype;
  ikon: Ikonnavn;
  /** Data forlater ikke maskinen. */
  lokal: boolean;
  /** Hvem innholdet sendes til («Anthropic», «Google», «OpenRouter»), eller «maskinen din». */
  mottaker: string;
  /** Modellene kan brukes nå. */
  tilgjengelig: boolean;
  /** Neste handling, eller null når tilbyderen er klar. */
  handling: Tilbyderhandling | null;
  /** Kort norsk status når den ikke er klar: «Ikke logget inn», «Må installeres», «Mangler nøkkel», «Kjører ikke». */
  merknad?: string;
  /** Abonnement: agenten som kjører modellene. Statusen hentes med GET /api/agenter/:id. */
  agent?: AgentId;
  /** API: nøkkelen (aldri verdien). Mangler når ingen nøkkel finnes. */
  nokkel?: Tilbydernokkel;
  /** API: standard miljøvariabel, for eksempel «GEMINI_API_KEY». */
  miljovariabel?: string;
  /** API: https-lenke til siden der brukeren lager en nøkkel. */
  nokkelside?: string;
  /** Hvor modellisten kommer fra: `fast` = innebygd i Leiv, `nett` = hentet fra tilbyderen, `lokal` = tjeneren på maskinen. */
  kilde: "fast" | "nett" | "lokal";
  /** Når listen sist ble hentet (ISO 8601). Mangler for `fast`. */
  hentet?: string;
  /** Antall modeller hos tilbyderen (også dem som ikke er med i `modeller` fordi de ikke støtter verktøy). */
  antall: number;
  /** Norsk feilmelding når listen ikke kunne hentes (den bufrede eller faste listen vises da). */
  feil?: string;
}

export interface Katalogmodell {
  /** Unik nøkkel: «<tilbyder>/<modell>», for eksempel «openrouter/qwen/qwen3-coder». Brukes for favoritter. */
  nokkel: string;
  tilbyder: TilbyderId;
  /** Modellnavnet hos tilbyderen. Blir `Modelloppsett.modell`. */
  modell: string;
  /** Visningsnavn, for eksempel «Claude Opus 5.5». */
  navn: string;
  lab: LabId;
  /** Utgivelsesdato (YYYY-MM-DD) når katalogen kjenner den. Gir «Ny» i `nyIDager` dager. */
  utgitt?: string;
  /** Kontekstvindu i tokens. */
  kontekst?: number;
  /** Modellen støtter verktøykall. Leiv viser bare slike for API-modeller (agentløkken trenger verktøy). */
  verktoy: boolean;
  /** Gratis hos tilbyderen (OpenRouter «:free»). */
  gratis?: boolean;
  /** Vises først i gruppen og uten søk når gruppen er lang. */
  anbefalt?: boolean;
  /** En nyere versjon i samme serie finnes. Vises under «Eldre versjoner». */
  eldre?: boolean;
  /** Id-en i konfig.modeller når modellen allerede er lagt til. */
  modellId?: string;
  /** Tilbyderens standardmodell (abonnement: det agenten bruker uten --model). */
  standard?: boolean;
  /**
   * Styrken modellen har (nivåene, standarden og om Ultracode eller Ultra finnes), se src/styrke.ts. Mangler: modellen
   * har ingen styrke Leiv kan velge (NB Borealis, LM Studio, egne endepunkter, modeller Leiv ikke kjenner).
   */
  styrke?: Styrkeinfo;
  /**
   * Modellen er lagt til med sin egen nøkkel (eldre oppsett: nøkkel på modellen eller en miljøvariabel), så den kan
   * brukes selv om tilbyderen mangler nøkkel.
   */
  egenNokkel?: boolean;
  /**
   * Egne endepunkter: om akkurat dette endepunktet er lokalt (`erLokalModell`). Gruppen «Egne endepunkter» kan ha både
   * lokale endepunkter og endepunkter som sender data ut, så `Tilbyder.lokal` gjelder ikke hver modell der.
   */
  lokal?: boolean;
  /** Egne endepunkter: et endepunkt på maskinen som ikke er bekreftet som lokalt. Det får samme regler som en skytjeneste. */
  ukjent?: boolean;
  /** Egne endepunkter: hvem innholdet sendes til (adressen til tjenesten), eller «maskinen din». */
  mottaker?: string;
}

/** Svaret på GET /api/modellkatalog. */
export interface Modellkatalog {
  tilbydere: Tilbyder[];
  modeller: Katalogmodell[];
  /** Nøklene (`Katalogmodell.nokkel`) brukeren har merket med stjerne. */
  favoritter: string[];
  offentligeOppslag: boolean;
  /** Hvor mange dager etter `utgitt` en modell har «Ny»-merket. */
  nyIDager: number;
  /** Når katalogen ble satt sammen (ISO 8601). */
  hentet: string;
  /** Om denne utgaven har Claude Code og Codex (`abonnement`, src/bygginnstillinger.ts). */
  abonnement: boolean;
}

/** Om tilbyderen kan vises og velges i denne utgaven. Claude Code og Codex bare med `abonnement` på. */
export function tilbyderMed(id: TilbyderId): boolean {
  return TILBYDERINFO[id].type !== "abonnement" || abonnementTillatt();
}

export const NY_I_DAGER = 14;

/** Kroppen til POST /api/modellkatalog/velg. Svaret er { modellId, konfig }. */
export interface Modellvalg {
  tilbyder: TilbyderId;
  /** Mangler: tilbyderens standardmodell. */
  modell?: string;
  /** Gjør modellen til standardmodell. Standardmodellen settes uansett når ingen er satt. */
  standard?: boolean;
}

/** Kroppen til PUT /api/modellkatalog/nokler/:tilbyder. */
export interface Nokkelendring {
  nokkel: string;
}

/** Hendelser på GET /api/hendelser fra modellkatalogen. */
export type Katalogendring = { type: "modellkatalog_endret" };

export interface Katalogkontekst {
  sendHendelse: (data: unknown) => void;
  /** Bare for tester: agentstatusen og Codex-modellene (standard: src/agenter/index.ts). */
  agenter?: {
    liste: (valg: { maksAlderMs?: number }) => Promise<Agentstatus[]>;
    modeller: (id: AgentId) => Promise<Agentmodell[] | null>;
  };
  /** Bare for tester: kortere ventetid i GET (standard 1600 ms) og ved `?frisk=1` (standard 6000 ms). */
  ventMs?: { vanlig?: number; frisk?: number };
  /** Bare for tester: om en modell kan bli standard nå (standard: `kanBliStandard` i src/agenter/tilgjengelighet.ts). */
  kanBliStandard?: (m: Modelloppsett, k: Konfig) => Promise<Modelltilgang>;
}

export interface Katalogruter {
  rute: Rute;
  stopp: () => Promise<void>;
}

/* =====================================================================
   Tilbyderne
   ===================================================================== */

interface Tilbyderinfo {
  id: TilbyderId;
  navn: string;
  under: string;
  type: Tilbydertype;
  ikon: Ikonnavn;
  lokal: boolean;
  mottaker: string;
  /** Typen modellen får i konfig.modeller. */
  modelltype: Leverandortype;
  baseUrl?: string;
  miljovariabel?: string;
  nokkelside?: string;
  agent?: AgentId;
  /** Tillegget i navnet på modellen i konfig («Claude Opus 5.5 (abonnement)»), slik resten av Leiv viser det. */
  tillegg: string;
}

export const TILBYDERINFO: Record<TilbyderId, Tilbyderinfo> = {
  "claude-abonnement": { id: "claude-abonnement", navn: "Claude-abonnementet", under: "via Claude Code", type: "abonnement", ikon: "anthropic", lokal: false, mottaker: "Anthropic", modelltype: "claude-code", agent: "claude-code", tillegg: "abonnement" },
  "chatgpt-abonnement": { id: "chatgpt-abonnement", navn: "ChatGPT-abonnementet", under: "via Codex", type: "abonnement", ikon: "openai", lokal: false, mottaker: "OpenAI", modelltype: "codex", agent: "codex", tillegg: "abonnement" },
  // Nøkkelsiden: «Create an API key» i https://platform.claude.com/docs/en/get-started (kontrollert 29.11.2026).
  anthropic: { id: "anthropic", navn: "Anthropic API", under: "API-nøkkel", type: "api", ikon: "anthropic", lokal: false, mottaker: "Anthropic", modelltype: "anthropic", miljovariabel: "ANTHROPIC_API_KEY", nokkelside: "https://platform.claude.com/settings/keys", tillegg: "API" },
  openai: { id: "openai", navn: "OpenAI API", under: "API-nøkkel", type: "api", ikon: "openai", lokal: false, mottaker: "OpenAI", modelltype: "openai", baseUrl: "https://api.openai.com/v1", miljovariabel: "OPENAI_API_KEY", nokkelside: "https://platform.openai.com/api-keys", tillegg: "API" },
  // Endepunktet: https://aistudio.google.com/docs/openai (kontrollert 29.11.2026).
  gemini: { id: "gemini", navn: "Google Gemini", under: "API-nøkkel fra Google AI Studio", type: "api", ikon: "google", lokal: false, mottaker: "Google", modelltype: "openai-kompatibel", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", miljovariabel: "GEMINI_API_KEY", nokkelside: "https://aistudio.google.com/apikey", tillegg: "API" },
  // Nøkkelsiden: https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key (29.11.2026).
  mistral: { id: "mistral", navn: "Mistral", under: "API-nøkkel", type: "api", ikon: "mistral", lokal: false, mottaker: "Mistral AI", modelltype: "openai-kompatibel", baseUrl: "https://api.mistral.ai/v1", miljovariabel: "MISTRAL_API_KEY", nokkelside: "https://console.mistral.ai/api-keys", tillegg: "API" },
  openrouter: { id: "openrouter", navn: "OpenRouter", under: "Mange modeller, én nøkkel", type: "api", ikon: "openrouter", lokal: false, mottaker: "OpenRouter", modelltype: "openai-kompatibel", baseUrl: "https://openrouter.ai/api/v1", miljovariabel: "OPENROUTER_API_KEY", nokkelside: "https://openrouter.ai/settings/keys", tillegg: "OpenRouter" },
  ollama: { id: "ollama", navn: "Ollama", under: "på maskinen", type: "lokal", ikon: "ollama", lokal: true, mottaker: "maskinen din", modelltype: "ollama", tillegg: "lokal" },
  lmstudio: { id: "lmstudio", navn: "LM Studio", under: "på maskinen", type: "lokal", ikon: "lmstudio", lokal: true, mottaker: "maskinen din", modelltype: "openai-kompatibel", baseUrl: "http://127.0.0.1:1234/v1", tillegg: "lokal" },
  borealis: { id: "borealis", navn: "NB Borealis", under: "Nasjonalbiblioteket · på maskinen", type: "lokal", ikon: "nb", lokal: true, mottaker: "maskinen din", modelltype: "ollama", tillegg: "lokal" },
  egendefinert: { id: "egendefinert", navn: "Egne endepunkter", under: "Eget endepunkt", type: "api", ikon: "annen", lokal: false, mottaker: "leverandøren", modelltype: "openai-kompatibel", tillegg: "" },
};

/** Tilbyderne der brukeren kan legge inn en nøkkel (PUT /api/modellkatalog/nokler/:tilbyder). */
export const NOKKELTILBYDERE: readonly TilbyderId[] = ["anthropic", "openai", "gemini", "mistral", "openrouter"];

/* =====================================================================
   Faste lister. Leiv dikter ikke opp modellnavn: alt her er kontrollert mot leverandørens dokumentasjon 29.11.2026.
   ===================================================================== */

interface Kildemodell {
  modell: string;
  navn: string;
  lab?: LabId;
  utgitt?: string;
  kontekst?: number;
  verktoy: boolean;
  gratis?: boolean;
  anbefalt?: boolean;
  standard?: boolean;
  /** Fra tjenesten (OpenRouter og Ollama). For de faste listene står styrken i src/styrke.ts. */
  styrke?: Styrkeinfo;
}

/**
 * Claude. Kilder: https://platform.claude.com/docs/en/about-claude/models/overview (id-er, 1M kontekst) og sidene for hver
 * modell («Released …»), https://code.claude.com/docs/en/model-config («Pro, Max, Ultra, Team, Enterprise, and Anthropic
 * API: defaults to Opus 5.5»). Kontrollert 29.11.2026.
 */
const CLAUDE: Kildemodell[] = [
  { modell: "claude-opus-5-5", navn: "Claude Opus 5.5", utgitt: "2026-09-22", kontekst: 1_000_000, verktoy: true, anbefalt: true, standard: true },
  { modell: "claude-fable-5-2", navn: "Claude Fable 5.2", utgitt: "2026-11-09", kontekst: 1_000_000, verktoy: true, anbefalt: true },
  { modell: "claude-sonnet-5-5", navn: "Claude Sonnet 5.5", utgitt: "2026-09-28", kontekst: 1_000_000, verktoy: true },
  { modell: "claude-haiku-5-5", navn: "Claude Haiku 5.5", utgitt: "2026-10-07", kontekst: 1_000_000, verktoy: true },
];

/**
 * OpenAI. Kilder: https://learn.chatgpt.com/docs/models (Codex, `codex -m <id>`) og https://developers.openai.com/api/docs/models
 * («Flagship models», 1,05M kontekst). Ingen utgivelsesdatoer der. Kontrollert 29.11.2026.
 */
const OPENAI_API: Kildemodell[] = [
  { modell: "gpt-6.2-sol", navn: "GPT-6.2 Sol", kontekst: 1_050_000, verktoy: true, anbefalt: true },
  { modell: "gpt-6.2-astra", navn: "GPT-6.2 Astra", kontekst: 1_050_000, verktoy: true, anbefalt: true },
  { modell: "gpt-6.1-terra", navn: "GPT-6.1 Terra", kontekst: 1_050_000, verktoy: true },
  { modell: "gpt-6-luna", navn: "GPT-6 Luna", kontekst: 1_050_000, verktoy: true },
];
const CODEX: Kildemodell[] = [
  { modell: "gpt-6.2-sol", navn: "GPT-6.2 Sol", verktoy: true, anbefalt: true },
  { modell: "gpt-6.2-astra", navn: "GPT-6.2 Astra", verktoy: true, anbefalt: true },
  { modell: "gpt-6.1-terra", navn: "GPT-6.1 Terra", verktoy: true },
  { modell: "gpt-6.1-sol", navn: "GPT-6.1 Sol", verktoy: true },
  { modell: "gpt-6-luna", navn: "GPT-6 Luna", verktoy: true },
];

/**
 * Gemini. Kilde: https://aistudio.google.com/docs/models («use our latest models: Gemini 4 Hydrogen or 3.5 Flash-Lite»,
 * Gemini 4 med 1M kontekst). Ingen utgivelsesdatoer der. Kontrollert 29.11.2026.
 */
const GEMINI: Kildemodell[] = [
  { modell: "gemini-4-hydrogen", navn: "Gemini 4 Hydrogen", kontekst: 1_000_000, verktoy: true, anbefalt: true },
  { modell: "gemini-4-argon", navn: "Gemini 4 Argon", kontekst: 1_000_000, verktoy: true },
  { modell: "gemini-4-neon", navn: "Gemini 4 Neon", kontekst: 1_000_000, verktoy: true },
  { modell: "gemini-4-carbon", navn: "Gemini 4 Carbon", kontekst: 1_000_000, verktoy: true },
  { modell: "gemini-3.5-flash-lite", navn: "Gemini 3.5 Flash-Lite", verktoy: true },
];

/**
 * Mistral. Kilder: https://docs.mistral.ai/getting-started/models/ (`mistral-medium-latest` = Mistral Medium 3.5) og
 * https://docs.mistral.ai/models/mistral-small-4-0-26-03 (`mistral-small-latest`, 256K, function calling). Mistral Large 4 har
 * ikke noe API-navn i dokumentasjonen ennå, så den står ikke her. Kontrollert 29.11.2026.
 */
const MISTRAL: Kildemodell[] = [
  { modell: "mistral-medium-latest", navn: "Mistral Medium 3.5", verktoy: true, anbefalt: true },
  { modell: "mistral-small-latest", navn: "Mistral Small 4", kontekst: 256_000, verktoy: true },
];

/** NB Borealis (src/konfig.ts). Vises dempet når den ikke er lastet ned. */
const BOREALIS: Kildemodell[] = [
  { modell: BOREALIS_4B, navn: "NB Borealis 4B", lab: "nb", verktoy: false, anbefalt: true },
  { modell: BOREALIS_27B, navn: "NB Borealis 27B", lab: "nb", verktoy: false },
];

export const FASTE_MODELLER: Partial<Record<TilbyderId, readonly Kildemodell[]>> = {
  "claude-abonnement": CLAUDE,
  "chatgpt-abonnement": CODEX,
  anthropic: CLAUDE.map(({ standard: _s, ...m }) => m),
  openai: OPENAI_API,
  gemini: GEMINI,
  mistral: MISTRAL,
  borealis: BOREALIS,
};

/** Visningsnavn for modell-id-er Leiv kjenner fra de faste listene. */
const KJENTE_NAVN = new Map(Object.values(FASTE_MODELLER).flatMap((l) => (l ?? []).map((m) => [m.modell, m.navn] as const)));

/* =====================================================================
   Lab, id, eldre versjoner og eldre oppsett
   ===================================================================== */

/** Prefikset i OpenRouter-id-en («anthropic/…») sier hvem som har laget modellen. */
const PREFIKS: Record<string, LabId> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  mistralai: "mistral",
  "meta-llama": "meta",
  meta: "meta",
  qwen: "qwen",
  deepseek: "deepseek",
  "x-ai": "xai",
  moonshotai: "moonshot",
  "z-ai": "zhipu",
  thudm: "zhipu",
  microsoft: "microsoft",
  nvidia: "nvidia",
  cohere: "cohere",
  amazon: "amazon",
  minimax: "minimax",
  "ibm-granite": "ibm",
};

/** Etter mønster fra OpenResearch (`HarnessLogo.tsx`, MODEL_LABS). Rekkefølgen betyr noe: Borealis bygger på Gemma. */
const LABMONSTER: [RegExp, LabId][] = [
  [/borealis/, "nb"],
  [/claude|opus|sonnet|haiku|fable|mythos/, "anthropic"],
  [/gpt|\bo\d\b|codex/, "openai"],
  [/gemini|gemma/, "google"],
  [/mistral|mixtral|codestral|devstral|magistral|ministral|pixtral|voxtral/, "mistral"],
  [/llama|\bmeta\b/, "meta"],
  [/qwen|qwq/, "qwen"],
  [/deepseek/, "deepseek"],
  [/grok|\bxai\b|x-ai/, "xai"],
  [/kimi|moonshot/, "moonshot"],
  [/glm|zhipu|z-ai|\bzai\b/, "zhipu"],
  [/\bphi\b|\bphi-?\d|microsoft/, "microsoft"],
  [/nemotron|nvidia/, "nvidia"],
  [/\bcommand\b|cohere|\baya\b/, "cohere"],
  [/\bnova\b|amazon/, "amazon"],
  [/minimax/, "minimax"],
  [/granite|\bibm\b/, "ibm"],
];

/** Laben som har laget modellen, ut fra id og navn. For OpenRouter brukes prefikset i id-en først. */
export function labFor(modell: { modell: string; navn?: string }, tilbyder?: TilbyderId): LabId {
  const id = modell.modell.toLowerCase();
  if (tilbyder === "borealis") return "nb";
  if (tilbyder === "openrouter" || id.includes("/")) {
    // «~anthropic/…» er OpenRouters snarvei til nyeste versjon fra samme lab.
    const prefiks = id.split("/")[0]?.replace(/^~/, "");
    if (prefiks && PREFIKS[prefiks] && !id.startsWith("hf.co/")) return PREFIKS[prefiks];
  }
  const tekst = `${id.replace(/^hf\.co\/[^/]+\//, "")} ${(modell.navn ?? "").toLowerCase()}`;
  return LABMONSTER.find(([m]) => m.test(tekst))?.[1] ?? "annen";
}

/** Små bokstaver, a–z, 0–9 og bindestrek. */
function slug(tekst: string): string {
  return (
    tekst
      .toLowerCase()
      .replace(/æ/g, "ae")
      .replace(/ø/g, "o")
      .replace(/å/g, "a")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "standard"
  );
}

/** Id-en en katalogmodell får i konfig.modeller: den samme hver gang, og aldri med «/». */
export function modellIdFor(tilbyder: TilbyderId, modell: string): string {
  const hash = crypto.createHash("sha256").update(`${tilbyder}/${modell}`).digest("hex").slice(0, 6);
  return `k-${tilbyder}-${slug(modell)}-${hash}`;
}

/**
 * Serien og versjonen i et modellnavn: «Claude Opus 5.5» → serie «claude opus #», versjon [5, 5]. Tall som er størrelser
 * («480B», «128k») eller datoer («2512»), regnes ikke som versjon.
 */
export function serieOgVersjon(navn: string): { serie: string; versjon: number[] } | null {
  const ren = navn.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/^[^:]+:\s*/, "").replace(/\s+/g, " ").trim();
  const m = /(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)(?![\d.])(?![a-z]*\d*[bkm]\b)/.exec(ren);
  if (!m) return null;
  const serie = `${ren.slice(0, m.index)}#${ren.slice(m.index + m[1]!.length)}`.trim();
  return { serie, versjon: m[1]!.split(".").map(Number) };
}

function sammenlign(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Setter `eldre` på modeller der en nyere versjon i samme serie finnes hos samme tilbyder. */
export function merkEldre(modeller: Katalogmodell[]): void {
  const nyeste = new Map<string, number[]>();
  const serier = modeller.map((m) => {
    const s = serieOgVersjon(m.navn);
    if (!s) return null;
    const nokkel = `${m.tilbyder}\u0000${s.serie}`;
    const best = nyeste.get(nokkel);
    if (!best || sammenlign(s.versjon, best) > 0) nyeste.set(nokkel, s.versjon);
    return { nokkel, versjon: s.versjon };
  });
  modeller.forEach((m, i) => {
    const s = serier[i];
    if (s && sammenlign(s.versjon, nyeste.get(s.nokkel)!) < 0) m.eldre = true;
    else delete m.eldre;
  });
}

function vertsnavn(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

/** Tilbyderen til en modell i konfig. Eldre oppsett uten `tilbyder` knyttes til en tilbyder uten at konfig endres. */
export function tilbyderFor(m: Pick<Modelloppsett, "type" | "baseUrl" | "modell" | "navn" | "id" | "tilbyder">): TilbyderId {
  // Claude Code og Codex bruker alltid abonnementet, uansett hva `tilbyder` sier (en håndredigert konfig).
  if (m.type === "claude-code") return "claude-abonnement";
  if (m.type === "codex") return "chatgpt-abonnement";
  if (m.tilbyder && TILBYDERE.includes(m.tilbyder)) return m.tilbyder;
  switch (m.type) {
    case "anthropic":
      return "anthropic";
    case "openai":
      return "openai";
    case "ollama":
      return /borealis/i.test(`${m.modell ?? ""} ${m.navn} ${m.id}`) ? "borealis" : "ollama";
    case "openai-kompatibel": {
      const vert = vertsnavn(m.baseUrl);
      const navn = vert.replace(/:\d+$/, "");
      if (navn === "generativelanguage.googleapis.com") return "gemini";
      if (navn === "api.mistral.ai") return "mistral";
      if (navn === "openrouter.ai") return "openrouter";
      // Porten alene sier ikke at det er LM Studio. Et eget endepunkt uten tilbyder er et eget endepunkt.
      return "egendefinert";
    }
  }
  return "egendefinert";
}

/** Adressen LM Studio bruker (127.0.0.1:1234 eller localhost:1234). */
export function paLmStudioAdresse(baseUrl?: string): boolean {
  const vert = vertsnavn(baseUrl);
  return (vert === "127.0.0.1:1234" || vert === "localhost:1234") && baseUrl!.startsWith("http:");
}

/**
 * Et eget endepunkt på LM Studios adresse fra eldre utgaver, uten tilbyder. Der regnet Leiv adressen som LM Studio og
 * lagret stjernen som «lmstudio/<modell>». Nå er det et eget endepunkt til Leiv har kjent igjen LM Studio der.
 */
function gammeltLmStudioOppsett(m: Modelloppsett): boolean {
  return m.type === "openai-kompatibel" && !m.tilbyder && Boolean(m.modell) && paLmStudioAdresse(m.baseUrl);
}

/**
 * Knytter egne endepunkter på LM Studios adresse til LM Studio når Leiv har kjent igjen LM Studio der (se `hentLmStudio`)
 * og LM Studio har modellen. Da er de lokale igjen uten at brukeren må bekrefte det. Gir true når konfig ble endret.
 */
export function knyttTilLmStudio(k: Pick<Konfig, "modeller">, lmStudioModeller: readonly string[]): boolean {
  const finnes = new Set(lmStudioModeller);
  let endret = false;
  for (const m of k.modeller) {
    if (!gammeltLmStudioOppsett(m) || !finnes.has(m.modell!)) continue;
    m.tilbyder = "lmstudio";
    endret = true;
  }
  return endret;
}

/**
 * Verten i en adresse på maskinen, der localhost regnes som 127.0.0.1. [::1] er en annen vert: et annet program kan lytte
 * der enn på 127.0.0.1.
 */
function lokalVert(u: URL): string {
  return u.hostname === "localhost" ? "127.0.0.1" : u.hostname;
}

/**
 * Et eget endepunkt på Ollamas adresse på maskinen: samme vert og port som Ollama-adressen i konfig (localhost og
 * 127.0.0.1 regnes som samme vert, slik `paLmStudioAdresse` gjør), og stien /v1 (Ollamas OpenAI-kompatible API).
 * Adressen alene sier ikke at det er Ollama.
 */
export function paOllamaAdresse(baseUrl: string | undefined, ollamaUrl: string): boolean {
  if (!baseUrl || !erLoopbackUrl(baseUrl)) return false;
  const ollama = normaliserOllamaUrl(ollamaUrl);
  if (!erLoopbackUrl(ollama)) return false;
  try {
    const u = new URL(baseUrl);
    const o = new URL(ollama);
    return (
      u.protocol === "http:" &&
      o.protocol === "http:" &&
      lokalVert(u) === lokalVert(o) &&
      u.port === o.port &&
      /^\/v1\/?$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Et eget endepunkt uten tilbyder som brukeren har merket som lokalt, på Ollamas adresse (`paOllamaAdresse`). Det kan være
 * Ollama selv om Leiv ikke har knyttet det til Ollama (`knyttTilOllama`), for eksempel når katalogen ikke er hentet ennå,
 * eller modellnavnet er skrevet litt annerledes enn i Ollama. Klienten spør da Ollamas eget API på adressen
 * (`gjenkjentOllama` i src/leverandorer/ollamachat.ts) og bruker Ollama-veien (`num_ctx`, temperaturen, «:local») bare når
 * Ollama svarer. Et endepunkt brukeren ikke har merket som lokalt, spørres ikke. Ingen av dem blir lokale av dette.
 */
export function kanVaereOllama(m: Pick<Modelloppsett, "type" | "baseUrl" | "modell" | "tilbyder" | "bekreftetLokal">, ollamaUrl: string): boolean {
  if (m.type !== "openai-kompatibel" || m.bekreftetLokal !== true || !m.modell || harOllamaSkytagg(m.modell)) return false;
  return (!m.tilbyder || m.tilbyder === "egendefinert") && paOllamaAdresse(m.baseUrl, ollamaUrl);
}

/**
 * Knytter egne endepunkter uten tilbyder på Ollamas adresse til Ollama når Ollama har svart på sitt eget API der for
 * modellen (`adresse` og `bekreftet` fra `hentOllama`). Da er de lokale uten at brukeren må bekrefte det, og klienten ber
 * Ollama kjøre modellen på maskinen. Navnene sammenlignes slik Ollama leser dem: /api/tags gir alltid en tagg, og et navn
 * uten tagg («llama3.2») er samme modell som «llama3.2:latest» (`sammeOllamaModell` i src/ollama.ts). Ellers må navnet
 * stå slik Ollama har bekreftet det. Gir true når konfig ble endret.
 */
export function knyttTilOllama(k: Pick<Konfig, "modeller">, ollamaUrl: string, bekreftet: readonly string[]): boolean {
  let endret = false;
  for (const m of k.modeller) {
    if (m.type !== "openai-kompatibel" || m.tilbyder || !m.modell) continue;
    const modell = m.modell;
    if (!bekreftet.some((b) => sammeOllamaModell(b, modell))) continue;
    if (harOllamaSkytagg(m.modell) || !paOllamaAdresse(m.baseUrl, ollamaUrl)) continue;
    m.tilbyder = /borealis/i.test(m.modell) ? "borealis" : "ollama";
    endret = true;
  }
  return endret;
}

/**
 * De gamle favorittnøklene til et eget endepunkt med nøkkelen «egendefinert/<id>»: «egendefinert/<modell>», og
 * «lmstudio/<modell>» for et endepunkt på LM Studios adresse. Begge gjaldt det første endepunktet med modellen.
 */
function gamleEgneNokler(k: Konfig, nokkel: string): string[] {
  if (!nokkel.startsWith("egendefinert/")) return [];
  const egne = k.modeller.filter((x) => tilbyderFor(x) === "egendefinert");
  const m = egne.find((x) => `egendefinert/${x.id}` === nokkel);
  if (!m?.modell) return [];
  const ut: string[] = [];
  if (egne.find((x) => x.modell === m.modell) === m) ut.push(`egendefinert/${m.modell}`);
  if (paLmStudioAdresse(m.baseUrl) && egne.find((x) => x.modell === m.modell && paLmStudioAdresse(x.baseUrl)) === m) ut.push(`lmstudio/${m.modell}`);
  return ut;
}

/**
 * Favorittene slik grensesnittet bruker dem. En favoritt med den gamle nøkkelen for et eget endepunkt
 * («egendefinert/<modell>») gjelder det første endepunktet med den modellen. En favoritt «lmstudio/<modell>» som ikke
 * finnes i LM Studio-gruppen, gjelder det første egne endepunktet med modellen på LM Studios adresse. Konfig endres ikke.
 */
function favoritterMedEgne(k: Konfig, modeller: Katalogmodell[]): string[] {
  const finnes = new Set(modeller.map((m) => m.nokkel));
  const adresse = (km: Katalogmodell) => k.modeller.find((x) => x.id === km.modellId)?.baseUrl;
  const ut = k.modellkatalog.favoritter.map((f) => {
    if (finnes.has(f)) return f;
    const egne = modeller.filter((m) => m.tilbyder === "egendefinert");
    if (f.startsWith("egendefinert/")) {
      // Et eget endepunkt som Leiv senere har knyttet til Ollama eller LM Studio, står i den gruppen.
      const knyttet = k.modeller.find((x) => `egendefinert/${x.id}` === f && x.modell && tilbyderFor(x) !== "egendefinert");
      const ny = knyttet ? nokkelForKnyttet(knyttet) : undefined;
      if (ny && finnes.has(ny)) return ny;
      const rad = knyttet && modeller.find((m) => m.tilbyder === tilbyderFor(knyttet) && sammeModellIRad(m.tilbyder, m.modell, knyttet.modell!));
      if (rad) return rad.nokkel;
      return egne.find((m) => `egendefinert/${m.modell}` === f)?.nokkel ?? f;
    }
    if (f.startsWith("lmstudio/")) return egne.find((m) => `lmstudio/${m.modell}` === f && paLmStudioAdresse(adresse(m)))?.nokkel ?? f;
    return f;
  });
  return [...new Set(ut)];
}

/**
 * Om et modellnavn i konfig hører til en rad i katalogen. For Ollama og NB Borealis er «llama3.2» samme modell som
 * «llama3.2:latest» fra /api/tags (`sammeOllamaModell`). Ellers må navnet være det samme.
 */
function sammeModellIRad(t: TilbyderId, rad: string, modell: string): boolean {
  return rad === modell || ((t === "ollama" || t === "borealis") && sammeOllamaModell(rad, modell));
}

/** Nøkkelen til raden for et eget endepunkt som er knyttet til en tilbyder («ollama/<modell>»). */
function nokkelForKnyttet(m: Modelloppsett): string {
  return `${tilbyderFor(m)}/${m.modell}`;
}

/** «Claude (abonnement)» → «Claude». */
function utenTillegg(navn: string): string {
  return navn.replace(/\s*\([^)]*\)\s*$/, "") || navn;
}

/** «gpt-6.2-sol» → «GPT-6.2 Sol», «qwen3:1.7b» → «Qwen3 1.7B». Kjente id-er får navnet fra de faste listene. */
export function pentNavn(id: string): string {
  const kjent = KJENTE_NAVN.get(id);
  if (kjent) return kjent;
  const [hode, tagg] = id.replace(/^hf\.co\/[^/]+\//, "").split(":");
  const ord = (hode ?? id)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((o) => (/^(gpt|glm|llm|ai|vl|moe)$/i.test(o) ? o.toUpperCase() : /^\d+(\.\d+)?[bkm]$/i.test(o) ? o.toUpperCase() : o[0]!.toUpperCase() + o.slice(1)));
  const navn = ord.join(" ").replace(/^GPT (\d)/, "GPT-$1");
  return tagg && tagg !== "latest" ? `${navn} ${/^\d+(\.\d+)?[bkm]$/i.test(tagg) ? tagg.toUpperCase() : tagg}` : navn;
}

/* =====================================================================
   Nett: hent JSON med tidsgrense
   ===================================================================== */

const NETT_MS = 5_000;
const LOKAL_MS = 1_500;
const NOKKELTEST_MS = 10_000;
const GAMMEL_MS = 24 * 3600_000;
const GAMMEL_OPENROUTER_MS = 6 * 3600_000;
const NYTT_FORSOK_MS = 5 * 60_000;
const LOKAL_BUFFER_MS = 15_000;

class Nettfeil extends Error {}

async function hentJson(url: string, valg: { headers?: Record<string, string>; ms: number; signal?: AbortSignal }): Promise<{ status: number; data: unknown; tekst: string }> {
  // Ingen oppslag på nettet før brukervilkårene er godtatt, uansett hvem som spør.
  if (!vilkarErGodtatt()) throw new Nettfeil("brukervilkårene er ikke godtatt");
  const signaler = [AbortSignal.timeout(valg.ms), ...(valg.signal ? [valg.signal] : [])];
  let r: Response;
  try {
    r = await fetch(url, { headers: { accept: "application/json", ...valg.headers }, signal: AbortSignal.any(signaler), redirect: "error" });
  } catch (e) {
    throw new Nettfeil((e as Error).name === "TimeoutError" ? "tidsavbrudd" : "ingen kontakt");
  }
  const tekst = await r.text().catch(() => "");
  let data: unknown = null;
  try {
    data = tekst ? JSON.parse(tekst) : null;
  } catch {}
  return { status: r.status, data, tekst };
}

const liste = (data: unknown, felt = "data"): Record<string, unknown>[] => {
  const v = data && typeof data === "object" ? (data as Record<string, unknown>)[felt] : undefined;
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : [];
};
const tekstfelt = (o: Record<string, unknown>, felt: string): string | undefined => (typeof o[felt] === "string" ? (o[felt] as string) : undefined);
const tallfelt = (o: Record<string, unknown>, felt: string): number | undefined => (typeof o[felt] === "number" && Number.isFinite(o[felt]) ? (o[felt] as number) : undefined);
const dato = (sekunder?: number): string | undefined => (sekunder && sekunder > 1e9 ? new Date(sekunder * 1000).toISOString().slice(0, 10) : undefined);

/** Hodene for en tilbyders modelliste. */
function nokkelhoder(id: TilbyderId, nokkel: string): Record<string, string> {
  return id === "anthropic" ? { "x-api-key": nokkel, "anthropic-version": "2023-06-01" } : { authorization: `Bearer ${nokkel}` };
}

function modelladresse(id: TilbyderId): string {
  if (id === "anthropic") return "https://api.anthropic.com/v1/models?limit=1000";
  return `${TILBYDERINFO[id].baseUrl}/models`;
}

interface Liste {
  modeller: Kildemodell[];
  antall: number;
}

const anbefaltI = (id: TilbyderId) => new Set((FASTE_MODELLER[id] ?? []).filter((m) => m.anbefalt).map((m) => m.modell));

/** Gjør svaret fra tilbyderens modelliste om til katalogmodeller. Bare samtalemodeller med verktøy. */
export function tolkModelliste(id: TilbyderId, data: unknown): Liste {
  const rader = liste(data);
  const anbefalt = anbefaltI(id);
  const fast = new Map((FASTE_MODELLER[id] ?? []).map((m) => [m.modell, m]));
  switch (id) {
    case "anthropic": {
      const modeller = rader
        .map((r) => ({ id: tekstfelt(r, "id") ?? "", navn: tekstfelt(r, "display_name"), opprettet: tekstfelt(r, "created_at"), kontekst: tallfelt(r, "max_input_tokens") }))
        .filter((r) => r.id.startsWith("claude"))
        .map((r): Kildemodell => ({ modell: r.id, navn: r.navn || pentNavn(r.id), utgitt: r.opprettet?.slice(0, 10), kontekst: r.kontekst ?? fast.get(r.id)?.kontekst, verktoy: true, anbefalt: anbefalt.has(r.id) || undefined }));
      return { modeller, antall: rader.length };
    }
    case "openai": {
      const bort = /(audio|realtime|transcribe|tts|image|embed|search|moderation|instruct|dall-e|whisper|sora|codex|computer-use)/;
      const modeller = rader
        .map((r) => ({ id: tekstfelt(r, "id") ?? "", opprettet: tallfelt(r, "created") }))
        .filter((r) => /^(gpt-|o\d|chatgpt-)/.test(r.id) && !bort.test(r.id))
        .map((r): Kildemodell => ({ modell: r.id, navn: pentNavn(r.id), utgitt: fast.has(r.id) ? undefined : dato(r.opprettet), kontekst: fast.get(r.id)?.kontekst, verktoy: true, anbefalt: anbefalt.has(r.id) || undefined }));
      return { modeller, antall: rader.length };
    }
    case "gemini": {
      const bort = /(image|tts|live|embed|transcribe|aqa|imagen|veo|lyria|banana|translate|omni|robotics|computer-use)/;
      const modeller = rader
        .map((r) => (tekstfelt(r, "id") ?? "").replace(/^models\//, ""))
        .filter((m) => /^(gemini|gemma)/.test(m) && !bort.test(m))
        .map((m): Kildemodell => ({ modell: m, navn: pentNavn(m), kontekst: fast.get(m)?.kontekst, verktoy: true, anbefalt: anbefalt.has(m) || undefined }));
      return { modeller, antall: rader.length };
    }
    case "mistral": {
      const sett = new Map<string, Kildemodell>();
      for (const r of rader) {
        const mid = tekstfelt(r, "id") ?? "";
        const evner = (r.capabilities && typeof r.capabilities === "object" ? r.capabilities : {}) as Record<string, unknown>;
        if (!mid || evner.function_calling !== true || evner.completion_chat === false) continue;
        const utfaset = tekstfelt(r, "deprecation");
        if (utfaset && Date.parse(utfaset) < Date.now()) continue;
        // Mistral lister både «-latest» og den daterte versjonen. Én rad per modell, helst «-latest».
        const navn = tekstfelt(r, "name") || mid;
        const forrige = sett.get(navn);
        if (forrige && !mid.endsWith("-latest")) continue;
        sett.set(navn, { modell: mid, navn: pentNavn(mid), kontekst: tallfelt(r, "max_context_length"), verktoy: true, anbefalt: anbefalt.has(mid) || undefined });
      }
      return { modeller: [...sett.values()], antall: rader.length };
    }
    case "openrouter": {
      const modeller: Kildemodell[] = [];
      for (const r of rader) {
        const mid = tekstfelt(r, "id") ?? "";
        const parametre = Array.isArray(r.supported_parameters) ? r.supported_parameters : [];
        if (!mid || !parametre.includes("tools")) continue;
        const pris = (r.pricing && typeof r.pricing === "object" ? r.pricing : {}) as Record<string, unknown>;
        const gratis = mid.endsWith(":free") || (pris.prompt === "0" && pris.completion === "0");
        const navn = (tekstfelt(r, "name") ?? mid).replace(/^[^:]{1,40}:\s+/, "");
        const styrke = styrkeFraOpenRouter(parametre);
        modeller.push({ modell: mid, navn, lab: labFor({ modell: mid, navn }, "openrouter"), utgitt: dato(tallfelt(r, "created")), kontekst: tallfelt(r, "context_length"), verktoy: true, gratis: gratis || undefined, ...(styrke ? { styrke } : {}) });
      }
      merkAnbefaltOpenRouter(modeller);
      return { modeller, antall: rader.length };
    }
    default:
      return { modeller: [], antall: 0 };
  }
}

/** De store labene: den nyeste modellen fra hver (ikke gratis) er anbefalt hos OpenRouter. */
const STORE_LABER: LabId[] = ["anthropic", "openai", "google", "mistral", "qwen", "deepseek", "moonshot", "zhipu", "xai", "meta"];
function merkAnbefaltOpenRouter(modeller: Kildemodell[]): void {
  for (const lab of STORE_LABER) {
    const nyeste = modeller
      .filter((m) => m.lab === lab && !m.gratis && m.utgitt && !/preview|beta|exp/i.test(m.modell))
      .sort((a, b) => (b.utgitt ?? "").localeCompare(a.utgitt ?? ""))[0];
    if (nyeste) nyeste.anbefalt = true;
  }
}

type Nokkeltest = { utfall: "godtatt" | "avvist" | "ukjent"; liste?: Liste };

/** Tester nøkkelen med GET <base>/models (OpenRouter: GET /api/v1/key, fordi modellisten er offentlig). */
async function testNokkel(id: TilbyderId, nokkel: string, signal?: AbortSignal): Promise<Nokkeltest> {
  try {
    const url = id === "openrouter" ? "https://openrouter.ai/api/v1/key" : modelladresse(id);
    const svar = await hentJson(url, { headers: nokkelhoder(id, nokkel), ms: NOKKELTEST_MS, signal });
    if (svar.status === 401 || svar.status === 403) return { utfall: "avvist" };
    // Google svarer 400 «Please pass a valid API key» på en ugyldig nøkkel.
    if (svar.status === 400 && /api[_ ]?key/i.test(svar.tekst)) return { utfall: "avvist" };
    if (svar.status < 200 || svar.status >= 300) return { utfall: "ukjent" };
    return { utfall: "godtatt", liste: id === "openrouter" ? undefined : tolkModelliste(id, svar.data) };
  } catch {
    return { utfall: "ukjent" };
  }
}

/* =====================================================================
   Lokale tjenere
   ===================================================================== */

/** Bare 127.0.0.1 og localhost. */
export function erLoopback(url: string): boolean {
  return erLoopbackUrl(url);
}

interface Ollamamodell {
  name: string;
  size?: number;
  digest?: string;
  remote_host?: string;
  remote_model?: string;
  details?: { context_length?: number; parameter_size?: string; family?: string };
  capabilities?: string[];
  /** Fra /api/show → `thinking` (src/styrke.ts). */
  styrke?: Styrkeinfo;
}

/**
 * Svaret fra Ollamas /api/show per modellnavn og digest: evnene og styrken (`thinking`). Samme modell spørres ikke på nytt
 * før den er lastet ned på nytt (ny digest). `ollamaStyrke` leser herfra når en tur starter.
 */
type Ollamavis = { capabilities?: string[]; styrke?: Styrkeinfo; ekstern: boolean };
const ollamaVis = new Map<string, Ollamavis & { digest: string }>();

/** Spør Ollamas /api/show om én modell (evner og tenking). Undefined når Ollama ikke svarte. */
async function visOllamamodell(url: string, navn: string, signal?: AbortSignal): Promise<Ollamavis | undefined> {
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: navn }), redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(LOKAL_MS), ...(signal ? [signal] : [])]) });
    if (!r.ok) return undefined;
    const d = (await r.json()) as { capabilities?: unknown; thinking?: unknown; remote_host?: string; remote_model?: string };
    const capabilities = Array.isArray(d.capabilities) ? d.capabilities.filter((x): x is string => typeof x === "string") : undefined;
    const styrke = styrkeFraOllama(d.thinking);
    return { ekstern: Boolean(d.remote_host || d.remote_model), ...(capabilities ? { capabilities } : {}), ...(styrke ? { styrke } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * Styrken til en Ollama-modell. Fra bufferen når modellkatalogen har spurt, ellers spørres
 * /api/show nå (høyst 1,5 s). Undefined: modellen har ingen styrke, eller Ollama svarte ikke.
 */
export async function ollamaStyrke(adresse: string, navn: string, signal?: AbortSignal): Promise<Styrkeinfo | undefined> {
  const b = ollamaVis.get(navn);
  if (b) return b.styrke;
  const url = normaliserOllamaUrl(adresse);
  if (!erLoopback(url) || !navn) return undefined;
  const v = await visOllamamodell(url, navn, signal);
  if (v) ollamaVis.set(navn, { digest: "", ...v });
  return v?.styrke;
}

/** Bare for tester: tøm bufferen for /api/show. */
export function tomOllamaBuffer(): void {
  ollamaVis.clear();
}

interface Lokaltilstand {
  tid: number;
  kjorer: boolean;
  modeller: Kildemodell[];
  /** Borealis-modellene i Ollama (bare for Ollama). */
  borealis?: Kildemodell[];
  /**
   * Modellene Ollama selv har beskrevet som lokale (bare for Ollama): /api/tags ga en digest, og /api/show svarte for den
   * samme digesten med evner og uten ekstern vert. Se `knyttTilOllama`.
   */
  bekreftet?: string[];
  /** Adressen Ollama svarte på (bare for Ollama). */
  adresse?: string;
  antall: number;
  hentet: string;
}

function borealisnavn(name: string): string {
  if (name === BOREALIS_4B) return "NB Borealis 4B";
  if (name === BOREALIS_27B) return "NB Borealis 27B";
  const str = /borealis-(\d+b)/i.exec(name)?.[1]?.toUpperCase();
  const tagg = name.split(":")[1];
  return `NB Borealis${str ? ` ${str}` : ""}${tagg && tagg !== "Q4_K_M" && tagg !== "latest" ? ` ${tagg}` : ""}`;
}

/** Merknaden i katalogen når Ollama-adressen er en annen maskin (den lange grunnen står i `feil`). */
const OLLAMA_UTENFOR = "Adressen er ikke på denne maskinen";

async function hentOllama(adresse: string, signal?: AbortSignal): Promise<Lokaltilstand> {
  const naa = new Date();
  const tom = { tid: naa.getTime(), kjorer: false, modeller: [], borealis: [], antall: 0, hentet: naa.toISOString() };
  // Samme regel som /api/status og språkvasken (src/ollama.ts): bare Ollama på denne maskinen.
  const url = normaliserOllamaUrl(adresse);
  if (!erLoopback(url)) return tom;
  try {
    const svar = await hentJson(`${url.replace(/\/$/, "")}/api/tags`, { ms: LOKAL_MS, signal });
    if (svar.status !== 200) return tom;
    const alle = liste(svar.data, "models") as unknown as Ollamamodell[];
    // /api/show gir `thinking` (styrken), og `capabilities` for eldre Ollama som ikke har dem i /api/tags (uten svar
    // regnes verktøy som støttet). Svaret bufres per modellnavn og digest, så hver modell spørres bare én gang.
    const navngitte = alle.filter((m) => typeof m.name === "string" && !harOllamaSkytagg(m.name) && !m.remote_host && !m.remote_model);
    const uten = navngitte.filter((m) => {
      const b = ollamaVis.get(m.name);
      return !b || b.digest !== (m.digest ?? "");
    });
    await Promise.all(
      uten.slice(0, 24).map(async (m) => {
        const v = await visOllamamodell(url, m.name, signal);
        if (v) ollamaVis.set(m.name, { digest: m.digest ?? "", ...v });
      }),
    );
    for (const m of navngitte) {
      const b = ollamaVis.get(m.name);
      if (!b) continue;
      if (!Array.isArray(m.capabilities) && b.capabilities) m.capabilities = b.capabilities;
      if (b.styrke) m.styrke = b.styrke;
    }
    const modeller: Kildemodell[] = [];
    const borealis: Kildemodell[] = [];
    for (const m of navngitte) {
      const visning = ollamaVis.get(m.name);
      if (visning?.digest === (m.digest ?? "") && visning.ekstern) continue;
      const evner = Array.isArray(m.capabilities) ? m.capabilities : undefined;
      if (evner && !evner.includes("completion")) continue; // innbyggingsmodeller
      const km: Kildemodell = { modell: m.name, navn: /borealis/i.test(m.name) ? borealisnavn(m.name) : pentNavn(m.name), kontekst: m.details?.context_length, verktoy: evner ? evner.includes("tools") : true };
      // NB Borealis tenker ikke og får aldri styrke (Ollama svarer 400 på `reasoning_effort`).
      if (/borealis/i.test(m.name)) borealis.push({ ...km, lab: "nb", anbefalt: m.name === BOREALIS_4B || m.name === BOREALIS_27B || undefined });
      else modeller.push(m.styrke ? { ...km, styrke: m.styrke } : km);
    }
    const bekreftet = navngitte
      .filter((m) => {
        const v = ollamaVis.get(m.name);
        return typeof m.digest === "string" && m.digest !== "" && v?.digest === m.digest && !v.ekstern && Array.isArray(v.capabilities);
      })
      .map((m) => m.name);
    return { ...tom, kjorer: true, modeller, borealis, bekreftet, adresse: url, antall: modeller.length + borealis.length };
  } catch {
    return tom;
  }
}

/**
 * Felt som bare LM Studios eget API har: /api/v0/models gir `compatibility_type` og `state`, /api/v1/models (nyere
 * utgaver) gir `key` og `format`. Et annet program på samme port (en gateway, Jan, Msty) svarer bare på /v1/models.
 */
const LMSTUDIO_API = [
  { sti: "/api/v0/models", felt: "data", id: "id", kjennetegn: ["compatibility_type", "state"] },
  { sti: "/api/v1/models", felt: "models", id: "key", kjennetegn: ["format"] },
] as const;

/**
 * LM Studio på 127.0.0.1:1234. Porten alene sier ikke at det er LM Studio, så Leiv spør LM Studios eget API og godtar
 * bare et svar der hver modell har feltene over. Et annet program på porten gir «Kjører ikke» og ingen modeller, så
 * modellene der aldri vises som lokale. Innbyggingsmodeller og modeller med Ollamas skytagg er ikke med.
 */
async function hentLmStudio(signal?: AbortSignal): Promise<Lokaltilstand> {
  const naa = new Date();
  const tom = { tid: naa.getTime(), kjorer: false, modeller: [], antall: 0, hentet: naa.toISOString() };
  const rot = TILBYDERINFO.lmstudio.baseUrl!.replace(/\/v1$/, "");
  for (const api of LMSTUDIO_API) {
    let svar: Awaited<ReturnType<typeof hentJson>>;
    try {
      svar = await hentJson(`${rot}${api.sti}`, { ms: LOKAL_MS, signal });
    } catch {
      return tom;
    }
    const rader = svar.status === 200 && svar.data && typeof svar.data === "object" ? (svar.data as Record<string, unknown>)[api.felt] : undefined;
    if (!Array.isArray(rader)) continue;
    const gyldige = liste(svar.data, api.felt).filter((r) => tekstfelt(r, api.id) && api.kjennetegn.every((f) => r[f] !== undefined));
    if (gyldige.length !== rader.length) continue;
    const ider = gyldige
      .filter((r) => tekstfelt(r, "type") !== "embeddings" && !/embed/i.test(tekstfelt(r, api.id)!))
      .map((r) => tekstfelt(r, api.id)!)
      .filter((m) => !harOllamaSkytagg(m));
    return { ...tom, kjorer: true, modeller: ider.map((m) => ({ modell: m, navn: pentNavn(m.split("/").pop() ?? m), verktoy: true })), antall: ider.length };
  }
  return tom;
}

/**
 * Om Ollama er installert: de samme stedene og kontrollene som når Leiv starter Ollama (`installertOllama` i
 * src/ollamasted.ts), også ~/Applications/Ollama.app, der «Last ned Ollama for meg» legger appen. Bufret i 30 s.
 */
let ollamabuffer: { tid: number; finnes: boolean } | null = null;
function ollamaInstallert(): boolean {
  if (ollamabuffer && Date.now() - ollamabuffer.tid < 30_000) return ollamabuffer.finnes;
  const finnes = installertOllama() !== null;
  ollamabuffer = { tid: Date.now(), finnes };
  return finnes;
}

/* =====================================================================
   Bufferen på disk
   ===================================================================== */

interface Kildebuffer {
  /** Siste vellykkede henting (ISO 8601). */
  hentet?: string;
  /** Siste forsøk (ms siden 1970), også når det feilet. */
  forsokt?: number;
  modeller: Kildemodell[];
  antall: number;
  feil?: string;
  /** Kort sha256 av nøkkelen listen ble hentet med («» for offentlig liste). En ny nøkkel gir ny liste. */
  nokkel?: string;
}

interface Bufferfil {
  versjon: 1;
  kilder: Partial<Record<TilbyderId, Kildebuffer>>;
  /** Siste test av nøkkelen. `nokkel` er den korte sha256-en av nøkkelen som ble testet. */
  nokler: Partial<Record<TilbyderId, { testet: string; godtatt?: boolean; merknad?: string; nokkel?: string }>>;
  /**
   * Nøkler fra miljøet brukeren har tatt i bruk (Test, eller valgt en modell fra tilbyderen), som kort sha256. Før det
   * sender ikke katalogen nøkkelen noe sted (se `automatiskNokkel`).
   */
  miljoIBruk: Partial<Record<TilbyderId, string>>;
}

const nokkelhash = (nokkel: string) => (nokkel ? crypto.createHash("sha256").update(nokkel).digest("hex").slice(0, 12) : "");

function lesBuffer(): Bufferfil {
  const fil = lesJson<Partial<Bufferfil>>(stier.modellkatalog, {});
  return {
    versjon: 1,
    kilder: fil.kilder && typeof fil.kilder === "object" ? fil.kilder : {},
    nokler: fil.nokler && typeof fil.nokler === "object" ? fil.nokler : {},
    miljoIBruk: fil.miljoIBruk && typeof fil.miljoIBruk === "object" ? fil.miljoIBruk : {},
  };
}

/* =====================================================================
   Selve katalogen
   ===================================================================== */

/**
 * Tilbyderens nøkkel: den lagrede først, så miljøvariabelen (som `hentNokkel`). En nøkkel brukeren har lagret med
 * «Endre», brukes da også når miljøvariabelen er satt.
 */
function tilbyderNokkel(id: TilbyderId): { verdi: string; kilde: "lagret" | "miljo" } | undefined {
  const lagret = hentLagretNokkel(tilbyderNokkelnavn(id));
  if (lagret) return { verdi: lagret, kilde: "lagret" };
  const env = TILBYDERINFO[id].miljovariabel;
  return env && process.env[env] ? { verdi: process.env[env]!, kilde: "miljo" } : undefined;
}

function abonnementstilstand(a: Agentstatus | undefined): Pick<Tilbyder, "tilgjengelig" | "handling" | "merknad" | "feil"> {
  if (!a) return { tilgjengelig: false, handling: null, merknad: "Sjekker …" };
  switch (a.tilstand) {
    case "klar":
      return { tilgjengelig: true, handling: null };
    case "ma-installeres":
      return { tilgjengelig: false, handling: "installer", merknad: "Må installeres" };
    case "installerer":
      return { tilgjengelig: false, handling: null, merknad: "Installerer …" };
    case "ikke-innlogget":
      return { tilgjengelig: false, handling: "logg-inn", merknad: "Ikke logget inn" };
    case "logger-inn":
      return { tilgjengelig: false, handling: null, merknad: "Logger inn …" };
    case "trenger-tilsyn":
      return { tilgjengelig: false, handling: a.handling === "logg-inn" ? "logg-inn" : "installer", merknad: "Trenger tilsyn", feil: a.advarsler[0]?.melding ?? a.feil };
    case "ukjent":
      return { tilgjengelig: false, handling: "sjekk-igjen", merknad: "Kunne ikke sjekke", feil: a.feil };
    default:
      return { tilgjengelig: false, handling: null, merknad: "Sjekker …" };
  }
}

/** Modellen som skal lages i konfig for en katalogmodell. */
export function lagModelloppsett(km: Pick<Katalogmodell, "tilbyder" | "modell" | "navn">): Modelloppsett {
  const info = TILBYDERINFO[km.tilbyder];
  return {
    id: modellIdFor(km.tilbyder, km.modell),
    navn: info.tillegg ? `${km.navn} (${info.tillegg})` : km.navn,
    tilbyder: km.tilbyder,
    type: info.modelltype,
    ...(km.modell ? { modell: km.modell } : {}),
    ...(info.baseUrl ? { baseUrl: info.baseUrl } : {}),
    ...(info.miljovariabel ? { apiNokkelEnv: info.miljovariabel } : {}),
  };
}

const vent = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());

export function lagModellkatalog(ctx: Katalogkontekst) {
  const agenter = ctx.agenter ?? { liste: listAgentstatus, modeller: agentModeller };
  const kontroll = new AbortController();
  let stoppet = false;
  let buffer: Bufferfil | null = null;
  const lokalt: Partial<Record<"ollama" | "lmstudio", Lokaltilstand>> = {};
  let agentstatus: Agentstatus[] | null = null;
  let codexModeller: Agentmodell[] | null = null;
  /** Kall som pågår, slått sammen per kilde. */
  const pagar = new Map<string, Promise<unknown>>();
  let sistSendt = "";

  const buf = () => (buffer ??= lesBuffer());
  const lagreBuffer = () => {
    try {
      skrivJson(stier.modellkatalog, buf());
    } catch {}
  };

  function enGang<T>(nokkel: string, fn: () => Promise<T>): Promise<T> {
    const finnes = pagar.get(nokkel) as Promise<T> | undefined;
    if (finnes) return finnes;
    const p = fn().finally(() => pagar.delete(nokkel));
    pagar.set(nokkel, p);
    return p;
  }

  /**
   * Nøkkelen katalogen kan bruke av seg selv (modelliste, test): en lagret nøkkel, eller en nøkkel fra miljøet som
   * brukeren har tatt i bruk. En nøkkel i miljøet kan være satt for et annet program (ANTHROPIC_API_KEY for Claude Code,
   * OPENAI_API_KEY for Codex), så den sendes ikke til tilbyderen før brukeren trykker Test eller velger en modell derfra.
   */
  const automatiskNokkel = (id: TilbyderId, k: Konfig): ReturnType<typeof tilbyderNokkel> => {
    const nokkel = tilbyderNokkel(id);
    if (!nokkel || nokkel.kilde === "lagret") return nokkel;
    const iBruk = buf().miljoIBruk[id] === nokkelhash(nokkel.verdi) || k.modeller.some((m) => tilbyderFor(m) === id);
    return iBruk ? nokkel : undefined;
  };
  /** Brukeren har tatt i bruk nøkkelen fra miljøet (Test, eller valgt en modell). */
  const taIBrukMiljonokkel = (id: TilbyderId) => {
    const nokkel = tilbyderNokkel(id);
    if (nokkel?.kilde === "miljo") buf().miljoIBruk[id] = nokkelhash(nokkel.verdi);
  };

  /* ----- Kildene ----- */

  const oppdaterAgenter = (frisk: boolean) =>
    enGang(`agenter${frisk ? "-frisk" : ""}`, async () => {
      // Når `abonnement` er av, startes ikke Claude Code eller Codex, heller ikke for å sjekke status.
      if (!abonnementTillatt()) {
        agentstatus = null;
        codexModeller = null;
        return;
      }
      try {
        agentstatus = await agenter.liste({ maksAlderMs: frisk ? 0 : 60_000 });
        const codex = agentstatus.find((a) => a.id === "codex");
        codexModeller = codex?.tilstand === "klar" ? await agenter.modeller("codex").catch(() => null) : null;
      } catch {}
    });

  const oppdaterLokalt = (frisk: boolean) =>
    enGang("lokalt", async () => {
      const naa = Date.now();
      const k = lesKonfig();
      const jobber: Promise<void>[] = [];
      if (frisk || !lokalt.ollama || naa - lokalt.ollama.tid > LOKAL_BUFFER_MS) jobber.push(hentOllama(k.borealis.ollamaUrl, kontroll.signal).then((t) => void (lokalt.ollama = t)));
      if (frisk || !lokalt.lmstudio || naa - lokalt.lmstudio.tid > LOKAL_BUFFER_MS) jobber.push(hentLmStudio(kontroll.signal).then((t) => void (lokalt.lmstudio = t)));
      await Promise.all(jobber);
      // Ollama er kjent igjen: egne endepunkter på Ollamas adresse med en modell Ollama har beskrevet som lokal, er Ollama.
      const ol = lokalt.ollama;
      if (ol?.kjorer && ol.adresse && ol.bekreftet?.length && !stoppet) {
        const { adresse, bekreftet } = ol;
        if (knyttTilOllama(structuredClone(lesKonfig()), adresse, bekreftet)) oppdaterKonfig((k) => void knyttTilOllama(k, adresse, bekreftet));
      }
      // LM Studio er kjent igjen: egne endepunkter fra eldre utgaver på samme adresse og med en modell der, er LM Studio.
      const lm = lokalt.lmstudio;
      if (lm?.kjorer && !stoppet) {
        const funnet = lm.modeller.map((m) => m.modell);
        if (knyttTilLmStudio(structuredClone(lesKonfig()), funnet)) oppdaterKonfig((k) => void knyttTilLmStudio(k, funnet));
      }
    });

  /** Henter listen til én nett-tilbyder når den mangler, er gammel eller nøkkelen er ny. */
  const oppdaterNett = (id: TilbyderId, frisk: boolean, k: Konfig) => {
    // Før brukervilkårene er godtatt, brukes bare de faste listene (ingen feil lagres i bufferen).
    if (!vilkarErGodtatt(k)) return Promise.resolve();
    const nokkel = automatiskNokkel(id, k);
    const offentlig = id === "openrouter" && !nokkel && k.modellkatalog.offentligeOppslag;
    if (!nokkel && !offentlig) return Promise.resolve();
    const hash = nokkelhash(nokkel?.verdi ?? "");
    const b = buf().kilder[id];
    const gammel = id === "openrouter" ? GAMMEL_OPENROUTER_MS : GAMMEL_MS;
    const ferskNok = b && b.nokkel === hash && b.hentet && Date.now() - Date.parse(b.hentet) < gammel;
    const nyligForsokt = b && b.nokkel === hash && b.forsokt && Date.now() - b.forsokt < NYTT_FORSOK_MS && b.feil;
    if (!frisk && (ferskNok || nyligForsokt)) return Promise.resolve();
    return enGang(`nett-${id}`, async () => {
      const forrige = buf().kilder[id];
      const samme = forrige?.nokkel === hash;
      try {
        // OpenRouters liste er den samme med og uten nøkkel, så den hentes uten (nøkkelen sendes bare til chat).
        const headers = nokkel && id !== "openrouter" ? nokkelhoder(id, nokkel.verdi) : undefined;
        const svar = await hentJson(modelladresse(id), { headers, ms: NETT_MS, signal: kontroll.signal });
        if (svar.status === 401 || svar.status === 403) {
          buf().nokler[id] = { testet: new Date().toISOString(), godtatt: false, nokkel: hash };
          throw new Error(`${TILBYDERINFO[id].navn} avviste nøkkelen.`);
        }
        if (svar.status !== 200) throw new Error(`${TILBYDERINFO[id].navn} svarte med feil ${svar.status}.`);
        const l = tolkModelliste(id, svar.data);
        buf().kilder[id] = { hentet: new Date().toISOString(), forsokt: Date.now(), modeller: l.modeller, antall: l.antall, nokkel: hash };
      } catch (e) {
        const melding = e instanceof Nettfeil ? `Kunne ikke hente listen fra ${TILBYDERINFO[id].navn} (${e.message}).` : vaskHemmeligheter((e as Error).message, nokkel ? [nokkel.verdi] : []);
        buf().kilder[id] = { ...(samme && forrige ? forrige : { modeller: [], antall: 0 }), forsokt: Date.now(), feil: melding, nokkel: hash };
      }
      lagreBuffer();
    });
  };

  /** Oppdaterer alle kildene som trenger det. Løses når alle er ferdige (eller har feilet). */
  function oppdaterKilder(frisk: boolean): Promise<void> {
    const k = lesKonfig();
    const jobber: Promise<unknown>[] = [oppdaterAgenter(frisk), oppdaterLokalt(frisk)];
    for (const id of NOKKELTILBYDERE) jobber.push(oppdaterNett(id, frisk, k));
    return Promise.allSettled(jobber).then(() => {});
  }

  /* ----- Sette sammen katalogen ----- */

  function byggTilbyder(id: TilbyderId, k: Konfig): { tilbyder: Tilbyder; modeller: Kildemodell[] } {
    const info = TILBYDERINFO[id];
    const grunn: Tilbyder = {
      id,
      navn: info.navn,
      under: info.under,
      type: info.type,
      ikon: info.ikon,
      lokal: info.lokal,
      mottaker: info.mottaker,
      tilgjengelig: false,
      handling: null,
      kilde: "fast",
      antall: 0,
      ...(info.agent ? { agent: info.agent } : {}),
      ...(info.miljovariabel ? { miljovariabel: info.miljovariabel } : {}),
      ...(info.nokkelside ? { nokkelside: info.nokkelside } : {}),
    };
    const fast = [...(FASTE_MODELLER[id] ?? [])];

    if (info.type === "abonnement") {
      const a = agentstatus?.find((x) => x.id === info.agent);
      let modeller = fast;
      let kilde: Tilbyder["kilde"] = "fast";
      if (id === "chatgpt-abonnement" && codexModeller?.length) {
        modeller = codexModeller.map((m) => ({ modell: m.modell, navn: m.navn || pentNavn(m.modell), verktoy: true, standard: m.standard || undefined, anbefalt: anbefaltI(id).has(m.modell) || m.standard || undefined }));
        kilde = "nett";
      }
      return { tilbyder: { ...grunn, ...abonnementstilstand(a), kilde, antall: modeller.length }, modeller };
    }

    if (id === "egendefinert") return { tilbyder: { ...grunn, tilgjengelig: true }, modeller: [] };

    if (info.type === "api") {
      const nokkel = tilbyderNokkel(id);
      // En nøkkel fra miljøet som ikke er tatt i bruk, er verken testet eller brukt til listen (se `automatiskNokkel`).
      // Eldre testresultater for den (fra før denne regelen) vises ikke.
      const iBruk = automatiskNokkel(id, k);
      const hash = nokkelhash(nokkel?.verdi ?? "");
      const listehash = nokkelhash(iBruk?.verdi ?? "");
      const lagretTest = buf().nokler[id];
      const test = iBruk && lagretTest && lagretTest.nokkel === hash ? lagretTest : undefined;
      const b = buf().kilder[id];
      const offentlig = id === "openrouter" && !iBruk && k.modellkatalog.offentligeOppslag;
      const brukbar = b && b.nokkel === listehash && (iBruk || offentlig) && b.modeller.length ? b : undefined;
      const modeller = brukbar ? brukbar.modeller : fast;
      const avvist = nokkel && test?.godtatt === false;
      const t: Tilbyder = {
        ...grunn,
        kilde: brukbar ? "nett" : "fast",
        antall: brukbar ? brukbar.antall : modeller.length,
        ...(brukbar?.hentet ? { hentet: brukbar.hentet } : {}),
        ...(b && b.nokkel === listehash && (iBruk || offentlig) && b.feil ? { feil: b.feil } : {}),
        tilgjengelig: Boolean(nokkel) && !avvist,
        handling: nokkel && !avvist ? null : "legg-til-nokkel",
        ...(nokkel
          ? {
              nokkel: {
                kilde: nokkel.kilde,
                ...(nokkel.kilde === "miljo" ? { miljovariabel: info.miljovariabel } : {}),
                ...(test?.testet ? { testet: test.testet } : {}),
                ...(test?.godtatt !== undefined ? { godtatt: test.godtatt } : {}),
                ...(nokkel.kilde === "lagret" && info.miljovariabel && process.env[info.miljovariabel] ? { ogsaIMiljo: true } : {}),
              },
            }
          : {}),
        ...(!nokkel
          ? { merknad: "Mangler nøkkel" }
          : avvist
            ? { merknad: nokkel.kilde === "miljo" ? `Nøkkelen i ${info.miljovariabel} ble avvist` : "Nøkkelen ble avvist" }
            : test?.merknad
              ? { merknad: test.merknad }
              : {}),
      };
      return { tilbyder: t, modeller };
    }

    // Lokalt
    if (id === "lmstudio") {
      const l = lokalt.lmstudio;
      const kjorer = Boolean(l?.kjorer);
      return {
        tilbyder: { ...grunn, kilde: "lokal", tilgjengelig: kjorer, handling: kjorer ? null : "sjekk-igjen", ...(kjorer ? {} : { merknad: "Kjører ikke" }), antall: l?.antall ?? 0, ...(l ? { hentet: l.hentet } : {}) },
        modeller: l?.modeller ?? [],
      };
    }
    // Ollama-adressen (OLLAMA_HOST eller Innstillinger) er ikke på denne maskinen. Leiv spør den ikke (src/ollama.ts), og
    // «Start» eller «Last ned» av en lokal Ollama hjelper ikke. Samme grunn som samtalen gir.
    if (!erLoopback(normaliserOllamaUrl(k.borealis.ollamaUrl))) {
      return {
        tilbyder: { ...grunn, kilde: id === "ollama" ? "lokal" : "fast", tilgjengelig: false, handling: null, merknad: OLLAMA_UTENFOR, feil: OLLAMA_IKKE_LOKAL, antall: 0 },
        modeller: id === "ollama" ? [] : fast,
      };
    }
    const o = lokalt.ollama;
    const kjorer = Boolean(o?.kjorer);
    const installert = kjorer || ollamaInstallert();
    if (id === "ollama") {
      return {
        tilbyder: {
          ...grunn,
          kilde: "lokal",
          tilgjengelig: kjorer,
          handling: kjorer ? null : installert ? "start" : "last-ned",
          ...(kjorer ? {} : { merknad: installert ? "Kjører ikke" : "Ikke installert" }),
          antall: o?.modeller.length ?? 0,
          ...(o ? { hentet: o.hentet } : {}),
        },
        modeller: o?.modeller ?? [],
      };
    }
    // NB Borealis
    const funnet = o?.borealis ?? [];
    const lagtTil = k.modeller.some((m) => tilbyderFor(m) === "borealis");
    const lastetNed = funnet.length > 0;
    // Er en Borealis lastet ned, vises bare de som finnes i Ollama (en modell som ikke er lastet ned, ville feilet).
    const modeller = lastetNed ? funnet : fast;
    return {
      tilbyder: {
        ...grunn,
        kilde: lastetNed ? "lokal" : "fast",
        tilgjengelig: kjorer && lastetNed,
        handling: kjorer ? (lastetNed ? null : "last-ned") : installert && (lagtTil || lastetNed) ? "start" : "last-ned",
        ...(kjorer && lastetNed ? {} : { merknad: kjorer || !(lagtTil && installert) ? "Ikke lastet ned" : "Ollama kjører ikke" }),
        antall: funnet.length,
        ...(o ? { hentet: o.hentet } : {}),
      },
      modeller,
    };
  }

  /** Nøkkelen til en modell (favoritter): «<tilbyder>/<modell>». */
  const nokkelFor = (tilbyder: TilbyderId, modell: string) => `${tilbyder}/${modell}`;

  function bygg(): Modellkatalog {
    const k = lesKonfig();
    const tilbydere: Tilbyder[] = [];
    const modeller: Katalogmodell[] = [];
    const utenUltracode = arbeidsflyterAv(process.env);
    for (const id of TILBYDERE) {
      if (!tilbyderMed(id)) continue;
      const { tilbyder, modeller: kilde } = byggTilbyder(id, k);
      tilbydere.push(tilbyder);
      const sett = new Set<string>();
      for (const m of kilde) {
        if (sett.has(m.modell)) continue;
        sett.add(m.modell);
        modeller.push({
          nokkel: nokkelFor(id, m.modell),
          tilbyder: id,
          modell: m.modell,
          navn: m.navn,
          lab: m.lab ?? labFor(m, id),
          verktoy: m.verktoy,
          ...(m.utgitt ? { utgitt: m.utgitt } : {}),
          ...(m.kontekst ? { kontekst: m.kontekst } : {}),
          ...(m.gratis ? { gratis: true } : {}),
          ...(m.anbefalt ? { anbefalt: true } : {}),
          ...(m.standard ? { standard: true } : {}),
          ...styrkeFelt(id, m, utenUltracode),
        });
      }
    }

    // Modellene som er lagt til. Eldre oppsett uten `tilbyder` knyttes til en tilbyder uten at konfig endres.
    for (const m of k.modeller) {
      const t = tilbyderFor(m);
      // Et lagret oppsett for Claude Code eller Codex står i konfig, men ikke i katalogen (Innstillinger › KI-modeller viser det).
      if (!tilbyderMed(t)) continue;
      // Egne endepunkter får én rad hver, med id-en fra konfig i nøkkelen og navnet derfra. To endepunkter kan ha samme
      // modellnavn (LM Studio og en vLLM-tjener med samme modell), og ble før slått sammen til én rad.
      const egen = t === "egendefinert";
      let km = egen ? undefined : modeller.find((x) => x.tilbyder === t && (m.modell ? sammeModellIRad(t, x.modell, m.modell) : x.standard));
      if (!km) {
        const modell = m.modell ?? "";
        km = { nokkel: nokkelFor(t, egen ? m.id : modell || m.id), tilbyder: t, modell, navn: utenTillegg(m.navn), lab: labFor({ modell, navn: m.navn }, t), verktoy: true };
        modeller.push(km);
      }
      if (!km.modellId || m.id === k.standardModell) km.modellId = m.id;
      if (m.harLagretNokkel || (m.apiNokkelEnv && process.env[m.apiNokkelEnv])) km.egenNokkel = true;
      if (egen) {
        km.lokal = erLokalModell(m);
        km.mottaker = mottakerForModell(m) ?? "maskinen din";
        if (erUkjentEndepunkt(m)) km.ukjent = true;
      }
    }
    for (const t of tilbydere) {
      if (t.id === "egendefinert") {
        const egne = modeller.filter((m) => m.tilbyder === "egendefinert");
        t.antall = egne.length;
        // Gruppen er lokal bare når hvert endepunkt i den er lokalt. Hver rad har i tillegg sitt eget svar (`lokal`).
        t.lokal = egne.length > 0 && egne.every((m) => m.lokal === true);
        if (t.lokal) t.mottaker = "maskinen din";
      }
    }
    merkEldre(modeller);
    return {
      tilbydere,
      modeller,
      favoritter: favoritterMedEgne(k, modeller),
      offentligeOppslag: k.modellkatalog.offentligeOppslag,
      nyIDager: NY_I_DAGER,
      hentet: new Date().toISOString(),
      abonnement: abonnementTillatt(),
    };
  }

  /** Det som avgjør om grensesnittet må hente katalogen på nytt (uten tidsstempler). */
  function fingeravtrykk(katalog: Modellkatalog): string {
    const t = katalog.tilbydere.map(({ hentet: _h, ...rest }) => rest);
    const m = katalog.modeller.map((x) => [x.nokkel, x.modellId ?? "", x.eldre ? 1 : 0, x.anbefalt ? 1 : 0, x.styrke ?? 0]);
    return crypto.createHash("sha1").update(JSON.stringify([t, m, katalog.favoritter, katalog.offentligeOppslag])).digest("hex");
  }

  /** Henter katalogen. Venter høyst `ventMs` på nye data, og varsler (`modellkatalog_endret`) når resten kommer. */
  async function hent(frisk: boolean): Promise<Modellkatalog> {
    const arbeid = oppdaterKilder(frisk);
    const ventMs = frisk ? ctx.ventMs?.frisk ?? 6_000 : ctx.ventMs?.vanlig ?? 1_600;
    await Promise.race([arbeid, vent(ventMs)]);
    const katalog = bygg();
    sistSendt = fingeravtrykk(katalog);
    void arbeid.then(() => varsleOmEndret());
    return katalog;
  }

  function varsleOmEndret(tving = false) {
    if (stoppet) return;
    const ny = fingeravtrykk(bygg());
    if (!tving && ny === sistSendt) return;
    sistSendt = ny;
    ctx.sendHendelse({ type: "modellkatalog_endret" } satisfies Katalogendring);
  }

  /* ----- Nøkler ----- */

  /** Svaret når en nøkkel skal lagres eller testes før brukervilkårene er godtatt. */
  const vilkarSperre = { status: 403, data: { feil: VILKAR_MELDING, kode: VILKAR_KODE } };

  async function lagreNokkel(id: TilbyderId, nokkel: string): Promise<{ status: number; data: unknown }> {
    if (!vilkarErGodtatt()) return vilkarSperre;
    const test = await testNokkel(id, nokkel, kontroll.signal);
    if (test.utfall === "avvist") return { status: 400, data: { feil: `${TILBYDERINFO[id].navn} avviste nøkkelen.` } };
    lagreNokler({ [tilbyderNokkelnavn(id)]: nokkel });
    const naa = new Date().toISOString();
    buf().nokler[id] = { testet: naa, nokkel: nokkelhash(nokkel), ...(test.utfall === "godtatt" ? { godtatt: true } : { merknad: "Kunne ikke teste nøkkelen nå" }) };
    if (test.liste) buf().kilder[id] = { hentet: naa, forsokt: Date.now(), modeller: test.liste.modeller, antall: test.liste.antall, nokkel: nokkelhash(nokkel) };
    lagreBuffer();
    // Listen hentes med den nye nøkkelen (OpenRouter: den offentlige listen).
    await Promise.race([oppdaterNett(id, false, lesKonfig()), vent(ctx.ventMs?.vanlig ?? 1_600)]);
    varsleOmEndret(true);
    return { status: 200, data: { tilbyder: byggTilbyder(id, lesKonfig()).tilbyder } };
  }

  async function testLagret(id: TilbyderId): Promise<{ status: number; data: unknown }> {
    if (!vilkarErGodtatt()) return vilkarSperre;
    const nokkel = tilbyderNokkel(id);
    if (!nokkel) return { status: 400, data: { feil: "Ingen nøkkel å teste." } };
    // Brukeren ba om testen: en nøkkel fra miljøet er da tatt i bruk.
    taIBrukMiljonokkel(id);
    const test = await testNokkel(id, nokkel.verdi, kontroll.signal);
    buf().nokler[id] = { testet: new Date().toISOString(), nokkel: nokkelhash(nokkel.verdi), ...(test.utfall === "godtatt" ? { godtatt: true } : test.utfall === "avvist" ? { godtatt: false } : { merknad: "Kunne ikke teste nøkkelen nå" }) };
    if (test.liste) buf().kilder[id] = { hentet: new Date().toISOString(), forsokt: Date.now(), modeller: test.liste.modeller, antall: test.liste.antall, nokkel: nokkelhash(nokkel.verdi) };
    lagreBuffer();
    varsleOmEndret();
    return { status: 200, data: { tilbyder: byggTilbyder(id, lesKonfig()).tilbyder } };
  }

  function slettTilbydernokkel(id: TilbyderId) {
    slettNokkel(tilbyderNokkelnavn(id));
    delete buf().nokler[id];
    const b = buf().kilder[id];
    if (b && b.nokkel) delete buf().kilder[id];
    lagreBuffer();
    varsleOmEndret();
  }

  /* ----- Valg av modell ----- */

  async function velg(valg: Modellvalg): Promise<{ status: number; data: unknown }> {
    await Promise.race([oppdaterKilder(false), vent(ctx.ventMs?.vanlig ?? 1_600)]);
    const katalog = bygg();
    const kandidater = katalog.modeller.filter((m) => m.tilbyder === valg.tilbyder);
    const km = valg.modell
      ? kandidater.find((m) => m.modell === valg.modell)
      : kandidater.find((m) => m.standard) ?? kandidater.find((m) => m.anbefalt && !m.eldre) ?? kandidater.find((m) => !m.eldre) ?? kandidater[0];
    if (!km) return { status: 400, data: { feil: valg.modell ? "Ukjent modell." : "Fant ingen modell hos denne tilbyderen." } };
    // Brukeren valgte en modell fra tilbyderen: en nøkkel fra miljøet er da tatt i bruk.
    if (TILBYDERINFO[valg.tilbyder].type === "api") {
      taIBrukMiljonokkel(valg.tilbyder);
      lagreBuffer();
    }
    // En modell som ikke virker nå, blir ikke standard (som POST /api/konfig). Den legges til likevel. Katalogen har
    // nettopp hentet listene, så sier den at tilbyderen virker, gjelder det (en lokal modell som nettopp er lastet ned,
    // er ikke alltid i bufferen til kanBliStandard ennå). Ellers gir kanBliStandard grunnen.
    const forKonfig = lesKonfig();
    const oppsett = (km.modellId && forKonfig.modeller.find((m) => m.id === km.modellId)) || lagModelloppsett(km);
    const virkerIKatalogen = katalog.tilbydere.find((t) => t.id === valg.tilbyder)?.tilgjengelig === true;
    const kanVaere: Modelltilgang = ctx.kanBliStandard
      ? await ctx.kanBliStandard(oppsett, forKonfig)
      : virkerIKatalogen
        ? { tilgjengelig: true }
        : await kanBliStandard(oppsett, forKonfig);
    let modellId = km.modellId;
    const konfig = oppdaterKonfig((k) => {
      const utenStandard = !k.standardModell && (!k.modeller[0] || !erLokalModell(k.modeller[0]));
      if (!modellId || !k.modeller.some((m) => m.id === modellId)) {
        const ny = lagModelloppsett(km);
        if (!k.modeller.some((m) => m.id === ny.id)) k.modeller.push(ny);
        modellId = ny.id;
      }
      if (kanVaere.tilgjengelig && (valg.standard === true || utenStandard)) k.standardModell = modellId;
    });
    varsleOmEndret();
    if (valg.standard === true && !kanVaere.tilgjengelig) {
      return {
        status: 409,
        data: {
          feil: `${oppsett.navn} kan ikke være standard ennå. ${kanVaere.grunn ?? ""}`.trim(),
          kode: "utilgjengelig",
          ...(kanVaere.agent ? { agent: kanVaere.agent } : {}),
          modellId,
          konfig,
        },
      };
    }
    return { status: 200, data: { modellId, konfig } };
  }

  /* ----- Ruten ----- */

  const rute: Rute = async (f, h: Rutehjelp) => {
    const [, , a, b, c] = f.del;
    const m = f.metode;
    const tilbyderFraSti = (v?: string): TilbyderId | undefined => (v && (NOKKELTILBYDERE as readonly string[]).includes(v) ? (v as TilbyderId) : undefined);

    if (m === "GET" && !a) return h.json(200, await hent(f.url.searchParams.get("frisk") === "1"));

    if (m === "POST" && a === "velg" && !b) {
      const tilbyder = f.kropp.tilbyder;
      if (typeof tilbyder !== "string" || !TILBYDERE.includes(tilbyder as TilbyderId) || tilbyder === "egendefinert") return h.json(400, { feil: "Ukjent tilbyder." });
      if (!tilbyderMed(tilbyder as TilbyderId)) return h.json(403, { feil: ABONNEMENT_AV, kode: ABONNEMENT_AV_KODE });
      const modell = f.kropp.modell;
      if (modell !== undefined && (typeof modell !== "string" || !modell || modell.length > 300)) return h.json(400, { feil: "Ukjent modell." });
      const svar = await velg({ tilbyder: tilbyder as TilbyderId, modell: modell as string | undefined, standard: f.kropp.standard === true });
      return h.json(svar.status, svar.data);
    }

    if (m === "POST" && a === "favoritt" && !b) {
      const { nokkel, favoritt } = f.kropp;
      if (typeof nokkel !== "string" || !nokkel || nokkel.length > 300 || typeof favoritt !== "boolean") return h.json(400, { feil: "Ugyldig favoritt." });
      const k = oppdaterKonfig((k) => {
        // Et eget endepunkt kan stå som favoritt med en gammel nøkkel (se `gamleEgneNokler`). Den går ut sammen med den nye.
        const gamle = gamleEgneNokler(k, nokkel);
        const sett = new Set(k.modellkatalog.favoritter.filter((x) => x !== nokkel && !gamle.includes(x)));
        if (favoritt) sett.add(nokkel);
        k.modellkatalog.favoritter = [...sett].slice(-200);
      });
      return h.json(200, { favoritter: favoritterMedEgne(k, bygg().modeller) });
    }

    if (a === "nokler") {
      const id = tilbyderFraSti(b);
      if (!id) return h.json(400, { feil: "Denne tilbyderen bruker ikke nøkkel." });
      if (m === "PUT" && !c) {
        const nokkel = typeof f.kropp.nokkel === "string" ? f.kropp.nokkel.trim() : "";
        if (!nokkel || nokkel.length > 1000 || /\s/.test(nokkel)) return h.json(400, { feil: "Lim inn hele nøkkelen." });
        const svar = await lagreNokkel(id, nokkel);
        return h.json(svar.status, svar.data);
      }
      if (m === "DELETE" && !c) {
        slettTilbydernokkel(id);
        return h.json(200, { tilbyder: byggTilbyder(id, lesKonfig()).tilbyder });
      }
      if (m === "POST" && c === "test") {
        const svar = await testLagret(id);
        return h.json(svar.status, svar.data);
      }
    }

    if (m === "PUT" && a === "innstillinger" && !b) {
      if (typeof f.kropp.offentligeOppslag === "boolean") {
        const pa = f.kropp.offentligeOppslag;
        oppdaterKonfig((k) => void (k.modellkatalog.offentligeOppslag = pa));
      }
      return h.json(200, await hent(false));
    }

    if (m === "POST" && a === "ollama" && b === "start" && !c) {
      const url = lesKonfig().borealis.ollamaUrl;
      // En lokal Ollama hjelper ikke når adressen er en annen maskin.
      if (!erLoopback(normaliserOllamaUrl(url))) return h.json(409, { feil: OLLAMA_IKKE_LOKAL, tilbyder: byggTilbyder("ollama", lesKonfig()).tilbyder });
      await startOllamaTjeneste({ adresse: url });
      for (let i = 0; i < 10; i++) {
        await vent(250);
        const t = await hentOllama(url, kontroll.signal);
        if (t.kjorer) {
          lokalt.ollama = t;
          break;
        }
      }
      if (!lokalt.ollama?.kjorer) delete lokalt.ollama;
      await oppdaterLokalt(false);
      varsleOmEndret();
      return h.json(200, { tilbyder: byggTilbyder("ollama", lesKonfig()).tilbyder });
    }

    return h.json(404, { feil: "Ukjent rute." });
  };

  return {
    rute,
    hent,
    bygg,
    stopp: async () => {
      stoppet = true;
      kontroll.abort();
      await Promise.allSettled([...pagar.values()]);
    },
  };
}

/** `styrke` til en katalogmodell: fra tabellen i src/styrke.ts for de faste tilbyderne, ellers fra tjenesten. */
function styrkeFelt(id: TilbyderId, m: Kildemodell, utenUltracode: boolean): { styrke?: Styrkeinfo } {
  if (id === "borealis" || id === "lmstudio" || id === "egendefinert") return {};
  const styrke = FASTE_STYRKER_FOR.has(id) ? fastStyrke(id, m.modell, { utenUltracode }) : id === "openrouter" || id === "ollama" ? m.styrke : undefined;
  return styrke ? { styrke } : {};
}
const FASTE_STYRKER_FOR = new Set<TilbyderId>(["claude-abonnement", "chatgpt-abonnement", "anthropic", "openai", "gemini", "mistral"]);

/**
 * Styrken til en modell i oppsettet når en tur starter: fra tabellen for de faste
 * tilbyderne, fra den bufrede OpenRouter-listen, eller fra Ollamas /api/show. Mangler `modell` (agentens egen standard),
 * gjelder katalogradens standardmodell. Undefined: modellen har ingen styrke.
 */
export async function styrkeinfoFor(m: Modelloppsett, konfig: Pick<Konfig, "borealis">, signal?: AbortSignal): Promise<Styrkeinfo | undefined> {
  const id = tilbyderFor(m);
  const modell = m.modell || FASTE_MODELLER[id]?.find((x) => x.standard)?.modell;
  if (FASTE_STYRKER_FOR.has(id)) return fastStyrke(id, modell, { utenUltracode: arbeidsflyterAv(process.env) });
  if (!modell) return undefined;
  if (id === "openrouter") return lesBuffer().kilder.openrouter?.modeller.find((x) => x.modell === modell)?.styrke;
  if (id === "ollama") return ollamaStyrke(m.baseUrl || konfig.borealis.ollamaUrl, modell, signal);
  return undefined;
}

/** server.ts kaller denne én gang og sender alle forespørsler der del[1] === "modellkatalog" hit. */
export function monterModellkatalog(ctx: Katalogkontekst): Katalogruter {
  const k = lagModellkatalog(ctx);
  return { rute: k.rute, stopp: k.stopp };
}
