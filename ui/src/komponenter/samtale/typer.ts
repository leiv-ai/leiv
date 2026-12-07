/**
 * Kontrakt mellom samtalens deler. Samtale.tsx eier tilstanden og sender den ned
 * til Komponist (skrivefeltet), KontekstPanel (høyre panel) og Logg (arbeidsloggen).
 * Endre bare denne filen i samråd – alle tre delene bygger på den.
 */
import type { RefObject } from "react";
import type { Alltidadvarsel, Ferdighet, Filoppforing, Modelloppsett, Status, Tilgang, Verktoygruppe } from "../../api";
import type { TurFil } from "../../filvisning/typer";
import type { Styrke } from "../../styrke";
import type { Byttevalg } from "./byttevalg";

/** Et vedlegg som ligger klart i skrivefeltet og følger NESTE melding. */
export interface VentendeVedlegg {
  /** Lokal nøkkel (stabil mens filen lastes opp). */
  nokkel: string;
  navn: string;
  storrelse: number;
  /** Relativ sti i arbeidsmappen når filen er klar (opplastet eller valgt fra mappen). */
  sti?: string;
  /** Hvor filen kom fra: lastet opp nå, eller en fil som allerede ligger i arbeidsmappen. */
  kilde: "opplastet" | "arbeidsmappe";
  status: "laster" | "klar" | "feil";
  /** 0–1 under opplasting. */
  andel?: number;
  feil?: string;
}

export interface KomponistProps {
  tekst: string;
  settTekst: (t: string) => void;
  merkInnlimt: () => void;
  /** Ref til tekstfeltet, så Samtale kan sette fokus (f.eks. etter tom tilstand). */
  tekstfelt: RefObject<HTMLTextAreaElement | null>;

  vedlegg: VentendeVedlegg[];
  /** Last opp filer fra datamaskinen (knapp, dra og slipp, lim inn). */
  lastOppFiler: (filer: File[]) => void;
  /** Legg ved en fil som allerede ligger i arbeidsmappen (fra @ eller «Velg fra arbeidsmappen»). */
  leggVedFraMappe: (fil: Filoppforing) => void;
  fjernVedlegg: (nokkel: string) => void;
  /** Søk i arbeidsmappen (for @ og «Velg fra arbeidsmappen»). Tom streng gir nyeste filer. */
  sokFiler: (sok: string) => Promise<Filoppforing[]>;

  /** Ferdighet valgt for neste melding (med / eller fra Legg ved-menyen). */
  ferdighet?: Ferdighet;
  settFerdighet: (f?: Ferdighet) => void;
  ferdigheter: Ferdighet[];

  status: Status;
  modellId: string;
  /** `valg`: oppsettet til modellen og svaret i «Bytte til sky?» (se byttevalg.ts). */
  velgModell: (id: string, valg?: Byttevalg) => void;
  /** Styrken valgt i samtalen (eller i skrivefeltet før samtalen finnes). Mangler: modellens standard. */
  styrke?: Styrke;
  /** Ultracode (Claude Code) eller Ultra (Codex) er på. */
  ultra?: boolean;
  /** Nytt nivå under «Styrke» i modellvelgeren, eller `null` for modellens standard. */
  velgStyrke?: (s: Styrke | null) => void;
  velgUltra?: (pa: boolean) => void;
  /** Samtalen har vedlegg fra før – vis personvernvakt ved bytte fra lokal til sky. */
  samtalenHarVedlegg: boolean;
  /** Samtalen har meldinger – «Bytte til sky?» spør da også om samtalen så langt skal sendes (modellbytte). */
  samtalenHarMeldinger?: boolean;
  harTilbakeholdte?: boolean;
  samtykkegrunnlag?: string;
  lokalTurPagar?: boolean;
  /** Mottakerne brukeren har tillatt filer med fødselsnummer sendt til i samtalen («Bytte leverandør?», byttevalg.ts). */
  personvernTil?: readonly string[];

  tilgang: Tilgang;
  /** Kalles først etter at brukeren har bekreftet Full tilgang i dialogen. */
  settTilgang: (t: Tilgang) => void;

  arbeidsmappe: string;
  apneMappevelger: () => void;

  arbeider: boolean;
  kanSende: boolean;
  send: () => void;
  sendBeskjed?: () => void;
  beskjedHinder?: string;
  beskjedfeil?: string;
  senderBeskjed?: boolean;
  stopp: () => void;
  /** «stor» brukes i tom samtale (mer luft), «normal» ellers. */
  variant: "stor" | "normal";

  /**
   * Verktøygrupper som er slått av i samtalen (vises i [⚙]-popoveren). Endringer sendes som
   * window-hendelsen «leiv:verktoy-endret» (VERKTOY_HENDELSE i Komponist.tsx) med detail { avslatteVerktoy }.
   */
  avslatteVerktoy?: string[];
}

export interface SlippsoneProps {
  /** Vises mens brukeren drar filer over samtalen. */
  synlig: boolean;
  /** Filnavnene som dras (kan være tom liste hvis nettleseren ikke oppgir dem). */
  filnavn: string[];
  arbeidsmappe: string;
  /** Valgt modell – brukes til å minne om sky vs. lokal. */
  modell?: Modelloppsett;
}

export interface KontekstPanelProps {
  status: Status;
  modell?: Modelloppsett;
  /** Linjen under modellnavnet: «Styrke: Høy» eller «Styrke: Høy · Ultracode på». Tom uten styrke. */
  styrkelinje?: string;
  /** Åpner modellvelgeren i skrivefeltet. */
  byttModell: () => void;

  arbeidsmappe: string;
  /** Prosjektet samtalen hører til («Om deg» teller prosjektets minner). */
  prosjektId?: string;
  apneMappevelger: () => void;
  /** Øker når filer kan ha endret seg (etter hver tur), så panelet henter fillisten på nytt. */
  filversjon: number;
  /** Stier som allerede ligger i skrivefeltet (vis «Lagt ved»). */
  ventendeStier: string[];
  leggVedFraMappe: (fil: Filoppforing) => void;
  /** Filer som er lagt ved tidligere i samtalen (historikk). */
  vedleggISamtalen: { sti: string; navn: string }[];

  grupper: Verktoygruppe[];
  avslatteVerktoy: string[];
  settAvslatteVerktoy: (ids: string[]) => void;
  tilgang: Tilgang;
  /** Ber Komponist/Samtale om å åpne bekreftelsen for Full tilgang (eller gå tilbake til Spør først). */
  endreTilgang: (t: Tilgang) => void;

  /** «Tillat alltid i denne samtalen» som er gitt (verktøynavn). */
  alltidTillatt: string[];
  trekkTilbake: (navn: string) => void;

  /** Mobil/smal skjerm: panelet vises som ark og kan lukkes. */
  lukk: () => void;
}

/** Ett steg i arbeidsloggen (verktøykall med resultat). */
export interface LoggSteg {
  id: string;
  navn: string;
  input: Record<string, unknown>;
  resultat?: string;
  feil?: boolean;
}

/** Tillegg til svaret på et kort. `bekreftetRisiko`: du har bekreftet advarselen for «Tillat alltid» på en kommando. */
export interface Svarvalg {
  bekreftetRisiko?: true;
}

export interface Godkjenningsforesporsel {
  id: string;
  navn: string;
  input: Record<string, unknown>;
  beskrivelse: string;
  /** Innholdet i filen som skal skrives over. «Vis» sammenligner det med det nye innholdet (− og +). */
  forrige?: string;
  /** Filen som faktisk endres, når stien går gjennom en snarvei. Tittelen på kortet viser den. */
  snarveiTil?: string;
  /** false: «Tillat alltid i denne samtalen» kan ikke lagres for handlingen, så kortet viser ikke valget. */
  alltid?: false;
  /**
   * true: kommandoen kan kjøre programmer og skript. Første gang du velger «Tillat alltid» for en slik kommando i
   * samtalen, viser kortet en advarsel som må bekreftes (`KjorAlltidDialog` i Logg.tsx). Uten bekreftelsen lagres ikke valget.
   */
  alltidRisiko?: true;
  /**
   * Ekstra linjer i advarselen for «Tillat alltid» (passord og nøkler, tegn som ikke synes, lang kommando). Advarselen vises
   * da hver gang, ikke bare første gang i samtalen.
   */
  alltidAdvarsler?: Alltidadvarsel[];
  /** false: full tilgang fjerner ikke kortet (sending o.l.). Linjen «Mange spørsmål?» foreslår da ikke full tilgang. */
  full?: false;
  /** true: verktøyet kommer fra en kobling Leiv ikke har gått gjennom. «Tillat alltid» gjelder da hele verktøyet. */
  ukjentKobling?: true;
  /** Nettstedet Leiv vet at nettleseren står på (vertsnavnet). Nettleserkortet viser det i tittelen. */
  nettsted?: string;
  /** Id-en til verktøykallet kortet gjelder (fra Claude Code), den samme som steget har. */
  kallId?: string;
  besvart?: boolean;
  godkjent?: boolean;
}

/** Del av en tur fra Leiv, i rekkefølge. */
export type TurDel =
  | { type: "tekst"; tekst: string }
  /** Modellens tankegang mens turen pågår (hendelsen «tenker»). Lagres ikke, så den finnes bare i en live tur. */
  | { type: "tankegang"; tekst: string }
  | { type: "steg"; steg: LoggSteg }
  | { type: "godkjenning"; foresporsel: Godkjenningsforesporsel }
  | { type: "status"; tekst: string }
  /** Filene som ble laget eller endret i turen (hendelsen «filer» eller `Melding.filer`). Vises sist, som «Filer». */
  | { type: "filer"; filer: TurFil[]; flere?: number };

export interface AgentTurProps {
  /** Visningsnavn på modellen («Claude (abonnement)»). */
  modellnavn: string;
  lokal: boolean;
  deler: TurDel[];
  /** Turen pågår (strømmer). */
  strommer: boolean;
  tid?: string;
  /** Vaskes med Borealis (dette svaret er en språkvasket versjon). */
  borealisVersjon?: boolean;
  kanVaske: boolean;
  arbeidsmappe: string;
  svarGodkjenning?: (id: string, svar: "ja" | "nei" | "alltid", valg?: Svarvalg) => void;
}

export interface BrukerMeldingProps {
  tekst: string;
  tid?: string;
  underveis?: boolean;
  vedlegg?: { sti: string; navn: string }[];
  ferdighet?: string;
}
