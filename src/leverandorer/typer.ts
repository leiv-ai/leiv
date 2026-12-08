import type { Blokk, Hendelse, Melding, VerktoyDefinisjon } from "../agent/typer.js";
import type { Tilgang } from "../konfig.js";

export interface Modellsvar {
  blokker: Blokk[];
  stopp: "ferdig" | "verktoy" | "lengde" | "avvist" | "annet";
  raa?: { kilde: string; innhold: unknown };
}

/** En modell Leiv selv driver agentløkken for (API-er og lokale modeller). */
export interface Modellklient {
  type: "modell";
  /**
   * true når klienten vet at modellen ikke kan bruke verktøy (svaret «does not support tools» fra Ollama er sett i denne
   * prosessen). Agentløkken sender da den korte instruksen uten verktøy fra første kall.
   */
  utenVerktoy?: () => boolean;
  kjor(valg: {
    system: string;
    /**
     * Instruksen for en modell uten verktøy (se `byggSystemprompt` med `utenVerktoy`). Brukes når modellen svarer at den
     * ikke støtter verktøy, så kallet gjøres på nytt uten dem.
     */
    systemUtenVerktoy?: string;
    meldinger: Melding[];
    verktoy: VerktoyDefinisjon[];
    signal: AbortSignal;
    onTekst: (delta: string) => void;
    /** Resonnering som strømmes før svaret. Den hører ikke til svaret og lagres ikke. */
    onTenker?: (delta: string) => void;
    /** En statuslinje i samtalen (for eksempel at modellen ikke kan styre tenkingen). */
    onStatus?: (tekst: string) => void;
  }): Promise<Modellsvar>;
}

/** Svaret fra en tur hos en ekstern agent. */
export interface Eksterntursvar {
  /** Agentens egen økt-id, for å fortsette samtalen neste gang. */
  eksternId?: string;
  blokker: Blokk[];
  /** Satt når agenten stoppet med en feil etter å ha svart noe (blokkene er det den rakk). */
  feil?: string;
}

/** Kvitterer først når agenten har begynt å behandle beskjeden i den samme samtalen. */
export type SendTurtillegg = (tekst: string, signal: AbortSignal, etterKvittering?: Promise<void>) => Promise<void | { forrigeBlokker: Blokk[] }>;

/** En ekstern agent med egen agentløkke (Claude Code, Codex), brukt via brukerens abonnement. */
export interface EksternAgent {
  type: "ekstern";
  kjorTur(valg: {
    prompt: string;
    system: string;
    arbeidsmappe: string;
    tilgang: Tilgang;
    oktId: string;
    /** Agentens egen økt-id fra forrige tur, for å fortsette samtalen. */
    eksternId?: string;
    /**
     * Meldingen når økten `eksternId` ikke finnes lenger og agenten må starte på nytt: samtalereferatet over hele samtalen og
     * den nye meldingen (modellbytte). Mangler: `prompt`.
     */
    promptNyOkt?: string;
    /** true når Leivs instrukser er endret siden agenten fikk dem i økten `eksternId` (de sendes da på nytt). */
    instruksEndret?: boolean;
    /** Verktøygrupper brukeren har slått av (også koblinger, som `kobling:<id>`). */
    avslatteGrupper: string[];
    /** Satt når turen er en planlagt oppgave uten bruker til stede. Godkjenninger besvares da automatisk. */
    planlagt?: { tillatelser: "les" | "skriv" | "full"; koblinger?: string[] };
    signal: AbortSignal;
    registrerTillegg?: (send?: SendTurtillegg) => void;
    emit: (h: Hendelse) => void;
  }): Promise<Eksterntursvar>;
}

export type Leverandor = Modellklient | EksternAgent;
