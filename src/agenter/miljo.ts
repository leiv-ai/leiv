/**
 * Miljøet til Claude Code og Codex i alle kall: status, innlogging, utlogging og turer.
 *
 * | Variabel                                  | Claude Code                                     | Codex      |
 * |-------------------------------------------|-------------------------------------------------|------------|
 * | ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN   | Fjernes, med mindre `claudeBrukMiljonokkel`    | Fjernes (hele ANTHROPIC_*) |
 * | OPENAI_API_KEY, OPENAI_BASE_URL, CODEX_API_KEY | OPENAI_API_KEY og CODEX_API_KEY fjernes    | Fjernes    |
 * | GEMINI_API_KEY, MISTRAL_API_KEY, OPENROUTER_API_KEY | Fjernes                                | Fjernes (hele GEMINI_*, MISTRAL_*, OPENROUTER_*) |
 * | Nøklene til egne modeller (`apiNokkelEnv`) | Fjernes (ikke ANTHROPIC_* med `claudeBrukMiljonokkel`) | Fjernes |
 * | DISABLE_AUTOUPDATER=1                     | Når Leivs kopi kjøres                           | –          |
 * | CLAUDE_CODE_GIT_BASH_PATH, PortableGit    | Windows, når Leivs PortableGit brukes           | –          |
 * | ELECTRON_RUN_AS_NODE                      | Fjernes                                         | Fjernes    |
 * | LEIV_*                                    | Uendret                                         | Fjernes (ekstern.ts legger LEIV_TOKEN inn igjen) |
 * | MCP_TOOL_TIMEOUT                          | 900000 (15 min), også når miljøet har en annen  | – (`tool_timeout_sec=900` i ekstern.ts) |
 * | CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS        | 0: MCP-kall flyttes ikke til bakgrunnen         | –          |
 * | CLAUDE_AUTO_BACKGROUND_TASKS              | Fjernes                                         | –          |
 * | GIT_CONFIG_PARAMETERS                     | Git-herding (`medGitHerding`), også i `kjor_kommando` | Git-herding, og filterdriverne i depotet slås av (`gitFiltersperre`) |
 * | CLAUDE_CODE_DISABLE_AUTO_MEMORY           | 1: Claude Codes eget minne er av (Leiv har sitt eget, se src/minne.ts) | – |
 *
 * Leiv beholder brukerens innlogging. En valgt profilmappe får samme absolutte sti uansett arbeidsmappe.
 *
 * Nøklene til API-tilbyderne Leiv selv bruker (`TILBYDERINFO[*].miljovariabel` i src/modellkatalog.ts), går ikke videre til
 * agentene: med «Full tilgang» kunne en instruks gjemt i et dokument ellers få agenten til å lese dem i en kommando.
 * Andre variabler med hemmeligheter (navn med TOKEN, SECRET, PASSWORD, PASSPHRASE, API_KEY, DATABASE_URL, WEBHOOK, AUTH,
 * åpne økter i passordbehandlere og lignende, se `HEMMELIG_VARIABEL`, og adresser med passord) fjernes også, fra
 * kommandoer, Claude Code og Codex. Brukeren kan slå på at de beholdes
 * (Innstillinger › Kontoer, «La kommandoer bruke nøkler fra miljøet»), så `gh` og `aws` virker i oppgaver.
 *
 * Kommandoer får heller aldri spørre om passord: GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never og SSH_ASKPASS_REQUIRE=never.
 */
import { nodeMiljo } from "../../kjoretid/node.mjs";
import path from "node:path";
import type { Installasjonskilde } from "./typer.js";
import { pathNokkel } from "./skallmiljo.js";
import { lesKonfig } from "../konfig.js";
import { ADRESSE_MED_PASSORD, HEMMELIG_VARIABEL, PROXYVARIABEL } from "../hemmeligvariabel.js";

export const CLAUDE_NOKLER = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const;
export const CLAUDE_INNLOGGING = "CLAUDE_CODE_OAUTH_TOKEN";
export const CODEX_NOKLER = ["OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY"] as const;
/**
 * Nøklene til API-tilbyderne i modellkatalogen (alle `TILBYDERINFO[*].miljovariabel`, testen sjekker at listen er
 * fullstendig). Står her fordi src/modellkatalog.ts importerer agentmodulen.
 */
export const TILBYDERNOKLER = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"] as const;
/** Fjernes alltid fra Claude Code: nøklene Leiv forvalter for de andre tilbyderne. */
const ANDRE_ENN_ANTHROPIC = [...TILBYDERNOKLER.filter((n) => n !== "ANTHROPIC_API_KEY"), "CODEX_API_KEY"];
/** Fjernes fra Codex: alt fra de andre tilbyderne (nøkler, adresser og innstillinger), og Leivs egne variabler. */
const IKKE_FOR_CODEX = ["LEIV_", "ANTHROPIC_", "GEMINI_", "MISTRAL_", "OPENROUTER_"];

/**
 * Tidsgrensen for et kall til et MCP-verktøy: 15 minutter, for Claude Code og Codex. Språkvask med Borealis 27B og en
 * godkjenning som venter på brukeren kan ta flere minutter. Claude Code leser grensen fra MCP_TOOL_TIMEOUT
 * (code.claude.com/docs/en/env-vars), og et miljø kan ha satt den lavt (for eksempel 60 s).
 * Oppstartsgrensen (MCP_TIMEOUT, standard 30 s) holder for Leivs MCP-server og endres ikke.
 *
 * Claude Code kan også flytte et MCP-kall som har vart i to minutter, til bakgrunnen og fortsette uten svaret
 * (code.claude.com/docs/en/mcp, «Automatic backgrounding of long tool calls»). I `claude -p` skjer det bare når miljøet har
 * CLAUDE_AUTO_BACKGROUND_TASKS=1. I kontrollen av K1 ba agenten da om å lagre filen før språkvasken var ferdig, og svaret
 * kom som en ny runde etter at turen var slutt. Leiv slår det av (CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS=0), så Claude Code
 * venter på svaret innenfor tidsgrensen.
 */
export const MCP_VERKTOY_TIDSGRENSE_MS = 900_000;

/** Leivs PortableGit på Windows (se agentkopi.ts). */
export interface PortableGit {
  /** `<PortableGit>\cmd`, legges først i PATH. */
  cmd: string;
  /** `<PortableGit>\bin\bash.exe`. */
  bash: string;
}

/**
 * Navnene på miljøvariablene som holder nøklene til egne modeller (`apiNokkelEnv` i modelloppsettet). Leiv bruker dem
 * selv, og de går ikke videre til agentene eller til programmer Leiv starter. Tom liste når innstillingene ikke kan leses.
 */
export function egneModellnokler(): string[] {
  try {
    return lesKonfig()
      .modeller.map((m) => m.apiNokkelEnv?.trim() ?? "")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Git-innstillinger for alle kommandoer Leiv, Claude Code og Codex starter, lagt inn som om de var gitt med `git -c`
 * (GIT_CONFIG_PARAMETERS, den samme variabelen `git -c` gir videre til sine egne underprosesser), så de går foran
 * innstillingene i et depot:
 * - `safe.bareRepository=explicit`: git bruker bare et depot med en «.git»-mappe (eller et depot som oppgis med --git-dir).
 *   En vanlig mappe med filene HEAD, config, objects/ og refs/ blir da ikke et depot når git leter oppover fra en undermappe,
 *   og en `config` agenten har skrevet der, blir ikke lest.
 * - `core.fsmonitor=` (tom): git starter ikke et program for å overvåke filene, uansett hva depotets config sier.
 * Ikke GIT_CONFIG_COUNT/KEY/VALUE: Codex fjerner variabler med «KEY» i navnet fra kommandoene sine, og da stopper git.
 * Innstillinger som allerede står i variabelen, beholdes foran.
 */
const GIT_HERDING = ["'safe.bareRepository=explicit'", "'core.fsmonitor='"];

/** `ekstra`: flere innstillinger i samme form, for eksempel fra `gitFiltersperre` (src/agenter/gitsperre.ts). */
export function medGitHerding(ut: NodeJS.ProcessEnv, ekstra: readonly string[] = []): NodeJS.ProcessEnv {
  const fra = ut.GIT_CONFIG_PARAMETERS?.trim();
  ut.GIT_CONFIG_PARAMETERS = [...(fra ? [fra] : []), ...GIT_HERDING, ...ekstra].join(" ");
  return ut;
}

/** Navn på miljøvariabler som holder hemmeligheter (det samme mønsteret som for maskeringen, se src/hemmeligvariabel.ts). */
export { HEMMELIG_VARIABEL };
const ALLTID_BEHOLD = new Set(["SSH_AUTH_SOCK", "MCP_TOOL_TIMEOUT", "GIT_TERMINAL_PROMPT", "GCM_INTERACTIVE", "SSH_ASKPASS_REQUIRE"]);

/** Bare Claude Code trenger brukerens egen innlogging. Fanger også navnevarianter i et Windows-miljø. */
export function fjernClaudeInnlogging(env: NodeJS.ProcessEnv): void {
  for (const navn of Object.keys(env)) if (navn.toUpperCase() === CLAUDE_INNLOGGING) delete env[navn];
}

/** Om brukeren har slått på at kommandoer og agenter får beholde nøkler fra miljøet (standard av). */
export function miljonoklerTillatt(): boolean {
  try {
    return lesKonfig().agenter.miljonokler === true;
  } catch {
    return false;
  }
}

/**
 * Fjerner variabler med hemmeligheter (se `HEMMELIG_VARIABEL`), og variabler med en adresse med passord
 * (`ADRESSE_MED_PASSORD`, som REDIS_URL=redis://:passord@vert), unntatt dem i `behold`. Proxyvariabler med passord
 * fjernes bare med `medProxy`: Claude Code og Codex trenger dem for å nå nettet, kommandoene i sandkassen gjør ikke det.
 */
export function fjernHemmeligeVariabler(ut: NodeJS.ProcessEnv, behold: readonly string[] = [], medProxy = false): void {
  const beholdes = new Set([...ALLTID_BEHOLD, ...behold].map((n) => n.toUpperCase()));
  for (const n of Object.keys(ut)) {
    if (beholdes.has(n.toUpperCase())) continue;
    const adresse = ADRESSE_MED_PASSORD.test(ut[n] ?? "") && (medProxy || !PROXYVARIABEL.test(n));
    if (HEMMELIG_VARIABEL.test(n) || adresse) delete ut[n];
  }
}

/** Hindrer at kommandoer venter på et passord: git, Git Credential Manager og ssh spør ikke. */
const INGEN_SPORSMAL = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", SSH_ASKPASS_REQUIRE: "never" } as const;

/** Fjerner variablene i `navn` fra `ut`. Windows skiller ikke mellom store og små bokstaver i navnene. */
function fjernNavn(ut: NodeJS.ProcessEnv, navn: readonly string[]): void {
  const likt = (n: string) => process.platform === "win32" ? n.toUpperCase() : n;
  const fjern = new Set(navn.map(likt));
  for (const n of Object.keys(ut)) if (fjern.has(likt(n))) delete ut[n];
}

/**
 * Miljøet til kommandoer Leiv kjører selv (`kjor_kommando`) og til programmer som leser dokumenter fra andre (LibreOffice
 * og pdftotext). Samme opprydning som for Claude Code uten egen nøkkel: nøklene til API-tilbyderne, nøklene til egne
 * modeller og Leivs egen nøkkel til MCP-serveren (`LEIV_TOKEN`) fjernes, og ELECTRON_RUN_AS_NODE. Andre variabler med
 * hemmeligheter (GITHUB_TOKEN, AWS_*, DATABASE_URL, BW_SESSION og adresser med passord, også i proxyvariabler) fjernes
 * også, med mindre brukeren har slått på `miljonokler`.
 * Kommandoene får ikke spørre om passord (`INGEN_SPORSMAL`).
 */
export function kommandomiljo(
  env: NodeJS.ProcessEnv = process.env,
  egne: readonly string[] = egneModellnokler(),
  tillatNokler: boolean = miljonoklerTillatt(),
): NodeJS.ProcessEnv {
  const ut = nodeMiljo(env);
  fjernNavn(ut, [...CLAUDE_NOKLER, ...TILBYDERNOKLER, "CODEX_API_KEY", "LEIV_TOKEN", ...egne]);
  fjernClaudeInnlogging(ut);
  if (!tillatNokler) fjernHemmeligeVariabler(ut, [], true);
  return medGitHerding({ ...ut, ...INGEN_SPORSMAL });
}

/** Om serverens miljø har en Anthropic-nøkkel som Claude Code ville brukt i stedet for abonnementet. */
export function harAnthropicNokkelIMiljo(env: NodeJS.ProcessEnv = process.env): boolean {
  return CLAUDE_NOKLER.some((n) => Boolean(env[n]));
}

/** Relative profilmapper tolkes fra Leivs startmappe, slik at innloggingen og filvernet bruker samme sti. */
function medAbsolutteAgentmapper(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const ut = nodeMiljo(env);
  for (const navn of Object.keys(ut)) {
    const normalisert = process.platform === "win32" ? navn.toUpperCase() : navn;
    if ((normalisert === "CLAUDE_CONFIG_DIR" || normalisert === "CODEX_HOME") && ut[navn]) ut[navn] = path.resolve(ut[navn]);
  }
  return ut;
}

export function claudeMiljo(
  valg: {
    kilde?: Installasjonskilde;
    brukMiljonokkel?: boolean;
    git?: PortableGit | null;
    /**
     * Leiv sender styrken med `--effort`. `CLAUDE_CODE_EFFORT_LEVEL` går foran flagget (prøvd: g-env-over), så den fjernes
     * da. Uten styrke står den, og brukerens eget valg gjelder.
     */
    styrke?: boolean;
    /** Behold variabler med hemmeligheter (GITHUB_TOKEN, AWS_*). Uten: brukerens valg (`miljonoklerTillatt`). */
    tillatNokler?: boolean;
  } = {},
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const ut = medAbsolutteAgentmapper(env);
  if (!valg.brukMiljonokkel) fjernNavn(ut, CLAUDE_NOKLER);
  fjernNavn(ut, ANDRE_ENN_ANTHROPIC);
  if (!(valg.tillatNokler ?? miljonoklerTillatt())) fjernHemmeligeVariabler(ut, valg.brukMiljonokkel ? [...CLAUDE_NOKLER, CLAUDE_INNLOGGING] : [CLAUDE_INNLOGGING]);
  Object.assign(ut, INGEN_SPORSMAL);
  ut.DISABLE_TELEMETRY = "1";
  ut.DISABLE_ERROR_REPORTING = "1";
  ut.CLAUDE_CODE_ENABLE_TELEMETRY = "0";
  ut.OTEL_SDK_DISABLED = "true";
  fjernNavn(ut, egneModellnokler().filter((n) => !valg.brukMiljonokkel || !(CLAUDE_NOKLER as readonly string[]).includes(n)));
  if (valg.kilde === "leiv") ut.DISABLE_AUTOUPDATER = "1";
  ut.MCP_TOOL_TIMEOUT = String(MCP_VERKTOY_TIDSGRENSE_MS);
  delete ut.CLAUDE_AUTO_BACKGROUND_TASKS;
  if (valg.styrke) delete ut.CLAUDE_CODE_EFFORT_LEVEL;
  ut.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS = "0";
  // Claude Codes eget minne (under ~/.claude) slås av. Det Leiv husker om brukeren, går gjennom `husk` og `glem` på Leivs
  // MCP-server, der serveren kontrollerer det og brukeren ser og kan angre det (src/minne.ts).
  ut.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  // Tilbake til arbeidsmappen etter hver kommando: personvernsjekken etter godkjenningen (`tolkLesekommando` og
  // `tekstFraLesekommando` i src/agent/lesekommando.ts) leser relative stier fra arbeidsmappen, og må vite at de peker dit.
  ut.CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR = "1";
  if (valg.git && process.platform === "win32") {
    const nokkel = pathNokkel(ut, "win32");
    ut[nokkel] = [valg.git.cmd, ut[nokkel] ?? ""].filter(Boolean).join(path.win32.delimiter);
    ut.CLAUDE_CODE_GIT_BASH_PATH = valg.git.bash;
  }
  return medGitHerding(ut);
}

/**
 * Codex bruker alltid ChatGPT-innloggingen i Leiv, aldri en API-nøkkel, så OPENAI_API_KEY fjernes alltid. ANTHROPIC_* og de
 * andre tilbydernes nøkler fjernes også. `gitsperre` er innstillingene fra `gitFiltersperre` for arbeidsmappen i en tur.
 */
export function codexMiljo(valg: { kilde?: Installasjonskilde; tillatNokler?: boolean; gitsperre?: readonly string[] } = {}, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ut = medAbsolutteAgentmapper(env);
  fjernClaudeInnlogging(ut);
  fjernNavn(ut, [...CODEX_NOKLER, ...TILBYDERNOKLER]);
  for (const n of Object.keys(ut)) if (IKKE_FOR_CODEX.some((p) => n.toUpperCase().startsWith(p))) delete ut[n];
  fjernNavn(ut, egneModellnokler());
  if (!(valg.tillatNokler ?? miljonoklerTillatt())) fjernHemmeligeVariabler(ut);
  return medGitHerding({ ...ut, ...INGEN_SPORSMAL }, valg.gitsperre);
}
