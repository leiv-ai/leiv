/** Felles, leverandørnøytrale typer for samtaler og hendelser. */

import type { TurFil } from "../filvisning/typer.js";
import { sladd } from "./hemmeligheter.js";

export type Blokk =
  | { type: "tekst"; tekst: string }
  /** Kontekst som sendes til modellen, men ikke vises i samtalen (innhold fra vedlegg, valgt ferdighet). */
  | { type: "kontekst"; tekst: string }
  | { type: "verktoykall"; id: string; navn: string; input: Record<string, unknown> }
  | { type: "verktoyresultat"; id: string; navn?: string; innhold: string; feil?: boolean };

export interface Melding {
  rolle: "bruker" | "assistent";
  /** En bekreftet beskjed brukeren ga mens agenten arbeidet i den samme turen. */
  underveis?: true;
  tilleggsId?: string;
  /** Minneforslag fra innlimt tekst skal bekreftes av brukeren. */
  innlimt?: true;
  blokker: Blokk[];
  /** Filer brukeren la ved meldingen (relative stier i arbeidsmappen). */
  vedlegg?: { sti: string; navn: string }[];
  vedleggsmappe?: string;
  /** Ferdighet brukeren valgte for meldingen. */
  ferdighet?: string;
  /** Hvilken modell som skrev meldingen (for assistentmeldinger). */
  modellId?: string;
  tid: string;
  /** Leverandørens råformat (f.eks. Anthropic-innhold med tenkeblokker), slik at det kan sendes uendret tilbake. */
  raa?: { kilde: string; innhold: unknown };
  /**
   * Satt på et svar som ble stoppet av brukeren før det var ferdig. Blokkene er det
   * modellen rakk å skrive. Grensesnittet viser «Stoppet» under meldingen.
   */
  avbrutt?: true;
  /**
   * Filene som ble laget eller endret i turen. Bare på den siste assistentmeldingen
   * i turen som ikke er en språkvasket versjon. Høyst 50, nyeste først.
   */
  filer?: TurFil[];
}

/** Hendelser som strømmes til grensesnittet mens agenten jobber. */
export type Hendelse =
  | { type: "tekst"; tekst: string }
  | { type: "tillegg_klart"; turId: string | null }
  | { type: "tillegg"; melding: Melding }
  /**
   * En bit av modellens resonnering (Ollama, LM Studio og OpenRouter strømmer den før svaret). Vises som
   * «Tenker …» mens turen går, og lagres aldri i økten.
   */
  | { type: "tenker"; tekst: string }
  | { type: "verktoy_start"; id: string; navn: string; input: Record<string, unknown> }
  | { type: "verktoy_resultat"; id: string; navn: string; resultat: string; feil?: boolean }
  /**
   * `forrige`: innholdet i filen som skal skrives over (skriv_fil eller Claude Codes Write), når den er en liten tekstfil i
   * arbeidsmappen. «Vis» på kortet sammenligner da med det nye innholdet (− og +).
   * `alltid: false`: «Tillat alltid i denne samtalen» kan ikke lagres for handlingen (filer utenfor arbeidsmappen, filer som
   * kan starte kode, e-post og lignende), så kortet viser ikke valget. Svaret «alltid» gjelder da bare denne gangen.
   * `full: false`: full tilgang fjerner ikke kortet. `ukjentKobling: true`: verktøyet kommer fra en kobling Leiv ikke har
   * gått gjennom, og «Tillat alltid» gjelder hele verktøyet (se `Kortvalg` i src/koblinger/index.ts).
   * `alltidRisiko: true`: kommandoen kan kjøre programmer. «Tillat alltid» lagres bare når svaret har `bekreftetRisiko: true`
   * (grensesnittet viser en advarsel først). `alltidAdvarsler`: ekstra linjer i advarselen, som da vises hver gang (se
   * `Alltidadvarsel` i src/agent/verktoy.ts).
   */
  | { type: "godkjenning"; id: string; navn: string; input: Record<string, unknown>; beskrivelse: string; forrige?: string; snarveiTil?: string; alltid?: false; alltidRisiko?: true; alltidAdvarsler?: ("hemmeligheter" | "tvil" | "mappe" | "usynlig" | "forveksling" | "alfabet" | "mellomrom" | "linjeskift" | "lang")[]; full?: false; ukjentKobling?: true; nettsted?: string; kallId?: string }
  | { type: "godkjenning_besvart"; id: string; godkjent: boolean }
  | { type: "status"; tekst: string }
  | { type: "melding"; melding: Melding }
  /**
   * Filene som ble laget eller endret i turen, sendt rett før `ferdig` (eller `feil`). Ingen filer: ingen hendelse.
   * `flere` er antallet som ble kuttet over grensen på 50.
   */
  | { type: "filer"; filer: TurFil[]; flere?: number }
  | { type: "ferdig" }
  /** `kode` og `agent`/`tilbyder` er satt når feilen kan rettes med en knapp. */
  | { type: "feil"; melding: string; kode?: Turfeilkode; agent?: "claude-code" | "codex"; tilbyder?: string };

/**
 * Feil i en tur som brukeren kan rette selv. Grensesnittet viser et kort med én knapp i stedet for en rød linje:
 * «Logg inn», «Installer», «Endre nøkkel» eller «Åpne Kontoer».
 */
export type Turfeilkode =
  | "mappe-utilgjengelig"
  | "ikke-innlogget" // agenten er ikke logget inn, eller innloggingen er utløpt
  | "ma-installeres" // agenten finnes ikke på maskinen
  | "trenger-tilsyn" // for eksempel Git for Windows mangler
  | "grense-nadd" // abonnementets eller API-ets grense er nådd
  | "betaling" // betalingsproblem hos leverandøren
  | "konto-sperret" // kontoen eller organisasjonen er sperret for dette
  | "mangler-nokkel" // API-tilbyderen har ingen nøkkel
  | "nokkel-avvist" // API-tilbyderen avviste nøkkelen
  | "lokal-nede" // Ollama eller LM Studio svarer ikke på maskinen
  | "lokal-treg" // Ollama eller LM Studio kjører, men svarte ikke innen tidsgrensen (opptatt eller laster modellen)
  | "abonnement-av" // modellen bruker Claude Code eller Codex, som ikke er med i denne utgaven (src/bygginnstillinger.ts)
  | "stoppet"; // brukeren stoppet turen før noe ble skrevet (bare lagret i økten, se `kjorTur` i lokke.ts)

/** Kastes av leverandørene (ekstern.ts, openai.ts, anthropic.ts). server.ts sender `kode` videre i hendelsen `feil`. */
export class Turfeil extends Error {
  constructor(
    melding: string,
    readonly kode: Turfeilkode,
    readonly hvem: { agent?: "claude-code" | "codex"; tilbyder?: string } = {},
  ) {
    super(melding);
    this.name = "Turfeil";
  }
}

/**
 * Hendelsen `feil` for en feil fra en tur, med kode når feilen er en `Turfeil`. Meldingen vaskes for hemmeligheter
 * (src/agent/hemmeligheter.ts) før den vises og lagres i samtalen: en feil fra leverandøren kan gjenta en nøkkel.
 */
export function feilhendelse(e: unknown, stoppet = false): Extract<Hendelse, { type: "feil" }> {
  if (stoppet) return { type: "feil", melding: "Stoppet." };
  if (e instanceof Turfeil) return { type: "feil", melding: sladd(e.message), kode: e.kode, ...e.hvem };
  return { type: "feil", melding: sladd(e instanceof Error ? e.message : String(e)) };
}

export interface VerktoyDefinisjon {
  navn: string;
  beskrivelse: string;
  /** JSON Schema for input. */
  skjema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties?: boolean;
  };
}
