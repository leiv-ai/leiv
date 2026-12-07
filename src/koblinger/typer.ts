/**
 * Kontrakt for koblinger (e-post, kalender, nettleser, MCP-servere) og verktøyene de gir agenten.
 * Modulene i src/koblinger/ bygger på denne filen. Endre den bare i samråd.
 */
import type { VerktoyDefinisjon } from "../agent/typer.js";

export type Koblingstype = "epost" | "kalender" | "nettleser" | "mcp";

/** Når Leiv må spørre brukeren før et verktøy fra koblingen brukes. */
export type Godkjenningsregel =
  /** Spør før handlinger som endrer noe eller sender noe ut (standard). Lesing er fri. */
  | "endringer"
  /** Spør før hver bruk. */
  | "alltid"
  /** Spør aldri (bare for koblinger brukeren stoler helt på). Sending av e-post krever likevel alltid et menneske. */
  | "aldri";

export interface EpostOppsett {
  /** Forhåndsvalg: "gmail" | "icloud" | "fastmail" | "annen". */
  leverandor: string;
  imapVert: string;
  imapPort: number;
  imapSikker: boolean;
  smtpVert: string;
  smtpPort: number;
  /** true = TLS fra start (465), false = STARTTLS (587). */
  smtpSikker: boolean;
  bruker: string;
  /** Avsenderadresse hvis ulik brukernavn. */
  fra?: string;
  /** Visningsnavn i Fra-feltet. */
  fraNavn?: string;
  // Passordet (app-passord) lagres i nokler.json under nøkkelen `kobling:<id>:passord`.
}

export interface KalenderOppsett {
  /** Navn per kalender. Selve ICS-lenkene er hemmelige og lagres i nokler.json under `kobling:<id>:kalender:<indeks>`. */
  kalendere: { navn: string }[];
}

export interface NettleserOppsett {
  /**
   * "egen-profil": Leiv åpner en egen Chrome-profil (~/.leiv/nettleser/profil). Brukeren logger inn der én gang.
   * "min-chrome": Kobler til brukerens egen, innloggede Chrome via utvidelsen «Playwright Extension».
   */
  modus: "egen-profil" | "min-chrome";
  nettleser: "chrome" | "msedge" | "chromium";
  /** Nettsteder (domener) brukeren har godkjent på forhånd, f.eks. ["lovdata.no", "regjeringen.no"]. */
  godkjenteDomener?: string[];
  /** For Claude-abonnement: bruk Claude in Chrome (claude --chrome) i stedet for Playwright. */
  claudeInChrome?: boolean;
}

export interface McpOppsett {
  transport: "stdio" | "http";
  kommando?: string;
  argumenter?: string[];
  url?: string;
  /** Navn på miljøvariabler/HTTP-hoder som skal settes. Verdiene er hemmelige og lagres i nokler.json under `kobling:<id>:env:<NAVN>` / `kobling:<id>:hode:<Navn>`. */
  miljoNavn?: string[];
  hodeNavn?: string[];
  /** Ikke-hemmelige miljøvariabler (f.eks. MS365_MCP_TENANT_ID=consumers). */
  miljo?: Record<string, string>;
  /**
   * Nettsteder (domener) verktøy som henter en adresse (for eksempel «Hent nettsider»), kan bruke uten å spørre.
   * Andre nettsteder må godkjennes, og i planlagte oppgaver kan bare disse brukes (se `vurderGodkjenning`).
   */
  godkjenteDomener?: string[];
  /** Bare under kjøring, lagres ikke: mappen Leiv oppgir som rot til serveren (se `McpTilkoblinger`). */
  rotmappe?: string;
}

export interface Kobling {
  id: string;
  navn: string;
  type: Koblingstype;
  aktiv: boolean;
  godkjenning: Godkjenningsregel;
  /** Id i katalogen hvis koblingen er laget fra et forhåndsvalg (f.eks. "microsoft-365"). */
  katalogId?: string;
  epost?: EpostOppsett;
  kalender?: KalenderOppsett;
  nettleser?: NettleserOppsett;
  mcp?: McpOppsett;
  opprettet: string;
}

/** Et verktøy en kobling gir agenten, med informasjon Leiv trenger for godkjenning. */
export interface KoblingVerktoy {
  /** Definisjonen modellen ser. Navnet er unikt på tvers av koblinger: `<koblingId>__<verktøy>`, maks 64 tegn, [a-zA-Z0-9_-]. */
  definisjon: VerktoyDefinisjon;
  koblingId: string;
  /** Verktøyets opprinnelige navn hos koblingen. */
  originaltNavn: string;
  /** true hvis verktøyet bare leser (trenger ikke godkjenning med regelen «endringer»). */
  skrivebeskyttet: boolean;
  /**
   * true for et lesende verktøy som når ut på nettet (openWorldHint). Har det en `url` i input, kan adressen brukes til å sende
   * data ut, så Leiv behandler kallet som å åpne et nettsted (se `vurderGodkjenning`).
   */
  apenVerden?: boolean;
  /** Krever alltid et menneske, uansett regel og tilgang (f.eks. send_epost). */
  kreverAlltidMenneske?: boolean;
  /**
   * Satt når verktøyet ikke kan brukes fordi det krever en nøkkel eller et passord som argument. Teksten er avslaget modellen
   * får (se `vurderGodkjenning`).
   */
  sperret?: string;
  /** Kort beskrivelse til godkjenningskortet, gitt input. */
  beskriv: (input: Record<string, unknown>) => string;
}

export interface Verktoyresultat {
  innhold: string;
  feil?: boolean;
}

/** Felles grensesnitt for en innebygd kobling (e-post, kalender). MCP-koblinger håndteres av mcp-klient.ts. */
export interface InnebygdKobling {
  type: "epost" | "kalender";
  /** Verktøyene koblingen gir (navn uten prefiks; index.ts legger på prefiks). */
  verktoy: (k: Kobling) => Omit<KoblingVerktoy, "koblingId">[];
  /** Utfører et verktøy (originaltNavn). Hemmeligheter hentes med `hemmelighet`. */
  utfor: (
    k: Kobling,
    navn: string,
    input: Record<string, unknown>,
    ctx: { hemmelighet: (nokkel: string) => string | undefined; signal: AbortSignal; arbeidsmappe: string },
  ) => Promise<Verktoyresultat>;
  /** Tester tilkoblingen og returnerer en kort norsk statusmelding. */
  test: (k: Kobling, ctx: { hemmelighet: (nokkel: string) => string | undefined }) => Promise<{ ok: boolean; melding: string }>;
}
