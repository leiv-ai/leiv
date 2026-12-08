/**
 * Felles typer for agentene Leiv starter med brukerens eget abonnement: Claude Code og Codex.
 *
 * Typene kopieres for hånd til ui/src/kontoer.ts. Modellkatalogen og grensesnittet bygger på de samme typene, så en
 * endring her må gjøres begge steder.
 *
 * Faste regler:
 * - Leiv leser aldri innloggingsfilene til agentene (~/.claude/.credentials.json, Nøkkelring, ~/.codex/auth.json).
 *   Status kommer bare fra `claude auth status --json` og Codex app-server (`account/read`).
 * - Plan og e-post vises bare på skjermen. De skrives aldri til konfig.json, logger eller kjøringer.
 * - Leiv har aldri et felt der brukeren limer inn en innloggingskode.
 */

export type AgentId = "claude-code" | "codex";
export const AGENTER: readonly AgentId[] = ["claude-code", "codex"];

/**
 * Tilstanden grensesnittet viser for en agent. Bare én gjelder om gangen, og den sier hva som er neste steg:
 * - `sjekker`: første sjekk etter oppstart pågår (skallmiljøet, --version og innloggingsstatus).
 * - `ma-installeres`: verken brukerens egen installasjon eller Leivs kopi virker.
 * - `installerer`: Leiv laster ned, kontrollerer og tester leverandørens utgivelse (se `fremdrift`).
 * - `ikke-innlogget`: programmet virker, men er ikke logget inn (eller innloggingen er utløpt).
 * - `logger-inn`: innloggingen i leverandørens egen flyt pågår (se `innloggingsside` og `enhetskode`).
 * - `klar`: kan brukes nå.
 * - `trenger-tilsyn`: installert og logget inn, men noe må rettes før agenten kan brukes trygt (se `advarsler` og
 *   `handling`), for eksempel en versjon som er eldre enn Leiv støtter. Advarsler som ikke stopper bruken (API-nøkkel i
 *   miljøet, innlogging som snart utløper), gir fortsatt `klar`.
 * - `ukjent`: sjekken feilet eller tok for lang tid. Det betyr ikke «ikke innlogget».
 */
export type Agenttilstand =
  | "sjekker"
  | "ma-installeres"
  | "installerer"
  | "ikke-innlogget"
  | "logger-inn"
  | "klar"
  | "trenger-tilsyn"
  | "ukjent";

/** Den ene handlingen grensesnittet tilbyr som knapp for tilstanden. */
export type Agenthandling = "installer" | "logg-inn" | "oppdater" | "sjekk-igjen" | "avbryt";

/** `egen`: brukerens egen installasjon (PATH eller kjente mapper). `leiv`: Leivs kopi i ~/.leiv/agenter/<agent>/<versjon>/. */
export type Installasjonskilde = "egen" | "leiv";

export interface Agentinstallasjon {
  kilde: Installasjonskilde;
  /** Absolutt sti til programfila. Vises bare i `title`. */
  sti: string;
  /** For eksempel «2.1.332». */
  versjon: string;
  /** Nyeste versjon hos leverandøren, når Leiv har sjekket (høyst én gang i døgnet). */
  nyeste?: string;
}

/** Hvordan agenten er logget inn, slik agenten selv melder det. */
export type Agentinnloggingsmetode =
  | "abonnement" // Claude: authMethod "claude.ai" · Codex: authMode "chatgpt"
  | "api-nokkel" // Claude: "api_key" | "api_key_helper" · Codex: "apikey"
  | "token" // Claude: "oauth_token"
  | "skyleverandor"; // Claude: "third_party"

export interface Agentinnlogging {
  metode: Agentinnloggingsmetode;
  /** Bare visning, aldri lagret. For eksempel «Claude Max» eller «Plus». */
  plan?: string;
  /** Bare visning, aldri lagret. */
  epost?: string;
  /** ISO 8601. Claude: `loginExpiresAt`. */
  utloper?: string;
}

export type Agentadvarselkode =
  /** ANTHROPIC_API_KEY eller ANTHROPIC_AUTH_TOKEN finnes i miljøet. Leiv fjerner dem for Claude Code (med mindre brukeren har valgt nøkkelen). */
  | "api-nokkel-i-miljo"
  /** Agenten er logget inn med noe annet enn abonnementet (API-nøkkel, token eller skyleverandør). */
  | "annen-innlogging"
  /** Innloggingen slutter å virke innen 14 dager. */
  | "utloper-snart"
  /**
   * Windows: verken brukerens Git Bash eller Leivs PortableGit finnes. Gir `trenger-tilsyn` hvis Claude Code ikke
   * virker uten (avgjøres etter prøve på Windows), ellers bare advarselen.
   */
  | "trenger-git"
  /** En nyere versjon finnes, og Leiv har ikke fått oppdatert sin kopi. */
  | "gammel-versjon"
  /** Brukerens egen installasjon svarte ikke på --version. Leivs kopi brukes i stedet (eller må installeres). */
  | "egen-installasjon-virker-ikke";

export interface Agentadvarsel {
  kode: Agentadvarselkode;
  /** Norsk, én kort setning. */
  melding: string;
}

export type Installasjonssteg = "forbereder" | "git" | "laster-ned" | "kontrollerer" | "pakker-ut" | "tester" | "ferdig";

export interface Agentfremdrift {
  steg: Installasjonssteg;
  /** Norsk, for eksempel «Laster ned Claude Code 2.1.332 fra downloads.claude.ai …». */
  tekst: string;
  /** Byte lastet ned i dette steget. */
  lastet?: number;
  /** Byte totalt i dette steget, når det er kjent. */
  totalt?: number;
}

/** Adressen til leverandørens innloggingsside. Bare https på leverandørens egne domener. */
export interface Innloggingsside {
  url: string;
  /** Vertsnavnet, for eksempel «claude.ai» eller «auth.openai.com». Vises ved siden av knappen. */
  vert: string;
  /** true når agenten eller Leiv-serveren allerede har åpnet siden i systemnettleseren. */
  apnet: boolean;
}

/** Codex: engangskode (enhetsinnlogging) som reserve. */
export interface Enhetskode {
  url: string;
  kode: string;
  /** ISO 8601. */
  utloper: string;
}

export interface Agentstatus {
  id: AgentId;
  navn: "Claude Code" | "Codex";
  /** Abonnementet agenten bruker. */
  konto: "Claude" | "ChatGPT";
  tilstand: Agenttilstand;
  /** Neste handling som knapp, eller null når ingenting trengs (klar) eller ingenting kan gjøres. */
  handling: Agenthandling | null;
  /** Programmet Leiv bruker nå. Mangler når tilstanden er `ma-installeres` (eller `sjekker`). */
  installasjon?: Agentinstallasjon;
  innlogging?: Agentinnlogging;
  advarsler: Agentadvarsel[];
  /** Satt mens tilstanden er `installerer`. */
  fremdrift?: Agentfremdrift;
  /** Satt mens tilstanden er `logger-inn`, når adressen er kjent. */
  innloggingsside?: Innloggingsside;
  /** Satt mens tilstanden er `logger-inn` med enhetskode (bare Codex). */
  enhetskode?: Enhetskode;
  /** Norsk forklaring ved `ukjent`, `trenger-tilsyn` eller etter en feil. */
  feil?: string;
  /** Når statusen sist ble sjekket (ISO 8601). */
  sjekket: string;
}

export type Agentfeilkode =
  | "plattform-ikke-stottet"
  | "nedlasting-feilet"
  | "kontrollsum"
  | "test-feilet"
  | "opptatt"
  | "ikke-installert"
  | "avvist"
  | "tidsavbrudd"
  | "avbrutt-av-annen"
  | "abonnement-av" // `abonnement` er av i denne utgaven (src/bygginnstillinger.ts)
  | "ukjent";

/**
 * Hendelsene i SSE-strømmene fra POST /api/agenter/:id/installer og /logg-inn.
 * Strømmen slutter alltid med `ferdig`, `feil` eller `avbrutt`.
 */
export type Agenthendelse =
  | { type: "status"; agent: Agentstatus }
  | { type: "fremdrift"; fremdrift: Agentfremdrift }
  | { type: "innloggingsside"; side: Innloggingsside }
  | { type: "enhetskode"; enhetskode: Enhetskode }
  | { type: "ferdig"; agent: Agentstatus }
  | { type: "feil"; kode: Agentfeilkode; melding: string; agent?: Agentstatus }
  | { type: "avbrutt"; agent?: Agentstatus };

/** Kroppen til POST /api/agenter/:id/logg-inn. */
export interface Innloggingsvalg {
  /** Standard «nettleser». «enhetskode» finnes bare for Codex. */
  metode?: "nettleser" | "enhetskode";
}

/** Kroppen til PUT /api/agenter/innstillinger. Alle felt er valgfrie. */
export interface Agentinnstillingsendring {
  autoOppdater?: boolean;
  claudeBrukMiljonokkel?: boolean;
  /** Kommandoer og agenter får beholde nøkler fra miljøet (GITHUB_TOKEN, AWS_*). */
  miljonokler?: boolean;
}

/** En modell som agenten selv melder at kontoen har (Codex app-server `model/list`). Brukes av modellkatalogen. */
export interface Agentmodell {
  modell: string;
  navn: string;
  standard?: boolean;
}

/** Hendelser på GET /api/hendelser fra agentmodulen. */
export type Agentendring = { type: "agenter_endret"; id: AgentId };
