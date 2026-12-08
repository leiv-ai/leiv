/* Klient mot Leivs lokale API. */
export { erLokalAdresse, erLokalModell as erLokal, erUkjentEndepunkt, kanBekrefteLokal } from "../../src/modelladresse";
import { lesJsonHendelser } from "./hendelsestrom";
import type { TurFil } from "./filvisning/typer";
import type { TilbyderId } from "./modellkatalog";
import { merkSvar, meldUtenTilgang, telle401, tilgangKlar, TILGANGSHODE, tilgangshoder } from "./tilgang";
import type { Styrke } from "./styrke";
import { erVilkarsvar, meldVilkar } from "./vilkar";

export type Leverandortype = "ollama" | "openai-kompatibel" | "openai" | "anthropic" | "claude-code" | "codex";
export type Tilgang = "spor-forst" | "full";
export type Malform = "bokmål" | "nynorsk";

export interface Modelloppsett {
  /** Den faktiske mottakeren fra serveren, også når adressen kommer fra miljøet. */
  mottaker?: string;
  id: string;
  navn: string;
  type: Leverandortype;
  modell?: string;
  baseUrl?: string;
  apiNokkelEnv?: string;
  harLagretNokkel?: boolean;
  /** Tilbyderen i modellkatalogen, for modeller valgt i modellvelgeren (se ui/src/modellkatalog.ts). */
  tilbyder?: TilbyderId;
  /** Brukeren har bekreftet at et eget endepunkt på maskinen ikke sender data videre (se src/konfig.ts). */
  bekreftetLokal?: boolean;
  /** Styrken i nye samtaler (Innstillinger › Modeller). Mangler: katalogens standard (ui/src/styrke.ts). */
  styrke?: Styrke;
}

export interface Konfig {
  oppsettFullfort: boolean;
  borealis: { aktiv: boolean; modell: string; ollamaUrl: string; avslatt: boolean };
  modeller: Modelloppsett[];
  standardModell?: string;
  arbeidsmappe: string;
  tilgang: Tilgang;
  malform: Malform;
  autoVask: boolean;
  /** Se Agentinnstillinger i src/konfig.ts. */
  agenter: { autoOppdater: boolean; claudeBrukMiljonokkel: boolean; miljonokler?: boolean };
  /** Se Kataloginnstillinger i src/konfig.ts. Mangler fra eldre servere uten modellkatalog. */
  modellkatalog?: { offentligeOppslag: boolean; favoritter: string[] };
  /** Hva Leiv har gjort med Leivs nettleser (src/koblinger/leivs-nettleser.ts). Mangler: ikke tatt stilling ennå. */
  leivsNettleser?: "lagt-til" | "hadde" | "av";
  /** Python for Leiv (src/python/installasjon.ts): «ja» i veiviseren eller fra Innstillinger, «nei» når den er slått av. */
  leivsPython?: "ja" | "nei";
}

export interface Status {
  versjon: string;
  konfig: Konfig;
  maskinvare: { plattform: string; arkitektur: string; minneGB: number; gpuMinneGB: number; gpuNavn?: string; appleSilicon: boolean; ledigDiskGB: number };
  anbefaling: { niva: "27b" | "27b-tregt" | "4b" | "ingen"; forklaring: string; krav: string };
  borealisKrav: Record<"27b" | "4b", { nedlastingGB: number; minneGB: number; diskGB: number }>;
  borealis: { ollama: boolean; installert: boolean; modell?: string; storrelseGB?: number; varianter?: Partial<Record<"4b" | "27b", string>> };
  ollama: {
    tilgjengelig: boolean;
    url: string;
    /** `lastNedForDeg`: Leiv kan laste ned og installere Ollama for deg (Mac og Windows, se src/ollamanedlasting.ts). */
    instruks: { kommando?: { visning: string }; lastNedForDeg?: { omtrentlig: string; gb: number }; manuelt: string; lenke: string };
  };
  clier: { claude: { finnes: boolean; versjon?: string }; codex: { finnes: boolean; versjon?: string } };
  modellforslag: (Omit<Modelloppsett, "id"> & { forklaring: string })[];
  lovdata: { lastetNed: boolean; hentet?: string; antallLover?: number };
  hjemmemappe: string;
  /** Satt når arbeidsmappen inneholder Leivs egen datamappe. Veiviseren viser teksten. */
  arbeidsmappeAdvarsel?: string;
  /**
   * Byggeinnstillingen (src/bygginnstillinger.ts): true når denne utgaven har Claude Code og Codex (private
   * testbygg). Mangler eller false: av, som i offentlige utgaver.
   */
  abonnement?: boolean;
  /** Brukervilkårene (src/vilkar.ts). `godtatt: false`: App viser vilkårssiden. Mangler fra servere uten vilkår. */
  vilkar?: { versjon: string; godtatt: boolean };
  /**
   * Leivs nettleser i veiviseren: `installert` er nettleseren Leiv vil bruke (Chrome før Edge, null: ingen av dem), `kobling`
   * om en nettleserkobling finnes. Mangler fra eldre servere.
   */
  nettleser?: { installert: "chrome" | "msedge" | null; kobling: boolean };
  /** Python for Leiv (src/python/installasjon.ts). Mangler fra eldre servere. */
  python?: Pythonstatus;
}

/**
 * Python for Leiv. `tilgjengelig`: Leiv tilbyr det her (bare Mac). `tilstand`: hva som finnes på maskinen (src/python/finn.ts).
 * `installerer`: installasjonen som pågår (andel 0–1). `feil`: meldingen fra forrige forsøk.
 */
export interface Pythonstatus {
  tilgjengelig: boolean;
  tilstand: "leiv" | "annen-med-pakker" | "uten-pakker" | "ingen" | "ikke-aktuelt";
  installert: { versjon: string; pakker: Record<string, string> } | null;
  /** Leiv har en nyere versjon av Python og pakkene enn den som er installert. Mangler fra eldre servere. */
  oppdatering?: boolean;
  nedlastingMB: number;
  diskMB: number;
  installerer: { steg: string; andel: number; tekst: string } | null;
  feil: string | null;
}

/** GET /api/vilkar, og svaret fra POST /api/vilkar. `tekst` er BRUKERVILKAR.md (Markdown), `godtattDato` en ISO-tid. */
export interface Vilkarsvar {
  versjon: string;
  tekst: string;
  godtatt: boolean;
  godtattDato?: string;
}

/** Om utgaven har Claude Code og Codex (`abonnement`). Standard: nei. */
export function abonnementTillatt(s: { abonnement?: boolean } | null | undefined): boolean {
  return s?.abonnement === true;
}

/** Modelltypene som bruker abonnementet (Claude Code og Codex). */
export function erAbonnementsmodell(m: Pick<Modelloppsett, "type"> | undefined): boolean {
  return m?.type === "claude-code" || m?.type === "codex";
}

/** Meldingen for et lagret oppsett for Claude Code eller Codex (samme tekst som `abonnementAvFor` i src/bygginnstillinger.ts). */
export function abonnementAvFor(m: Pick<Modelloppsett, "navn" | "type">): string {
  const hva = m.type === "codex" ? "Codex" : "Claude Code";
  return `${m.navn} bruker ${hva}, men det er ikke med i denne utgaven av Leiv. Bruk en API-nøkkel, OpenRouter eller en lokal modell i stedet. Du velger modell under Innstillinger › KI-modeller.`;
}

export type Blokk =
  | { type: "tekst"; tekst: string }
  /** Skjult kontekst (innhold fra vedlegg/ferdighet) – vises ikke i samtalen. */
  | { type: "kontekst"; tekst: string }
  | { type: "verktoykall"; id: string; navn: string; input: Record<string, unknown> }
  | { type: "verktoyresultat"; id: string; navn?: string; innhold: string; feil?: boolean };

export interface Melding {
  rolle: "bruker" | "assistent";
  blokker: Blokk[];
  underveis?: boolean;
  tilleggsId?: string;
  /** Filer brukeren la ved meldingen. */
  vedlegg?: { sti: string; navn: string }[];
  vedleggsmappe?: string;
  /** Ferdighet brukeren valgte for meldingen. */
  ferdighet?: string;
  modellId?: string;
  tid: string;
  /** Svaret ble stoppet underveis. Teksten som var skrevet, er lagret, og «Stoppet» vises under. */
  avbrutt?: boolean;
  /** Filene som ble laget eller endret i turen (bare assistentmeldinger). Vises som «Filer» under svaret. */
  filer?: TurFil[];
}

export interface Okt {
  id: string;
  tittel: string;
  opprettet: string;
  oppdatert: string;
  modellId?: string;
  /** Styrken valgt i samtalen. Mangler: modellens standard. */
  styrke?: Styrke;
  /** Ultracode (Claude Code) eller Ultra (Codex) er på i samtalen. */
  ultra?: boolean;
  arbeidsmappe: string;
  tidligereMapper?: string[];
  lokalTil?: string;
  tilgang: Tilgang;
  meldinger: Melding[];
  /** Verktøy Leiv har fått «Tillat alltid» for i denne samtalen (interne navn eller Claude Code-navn). */
  alltidTillatt: string[];
  /** Filer brukeren har tillatt sendt til en skymodell i «Sende til sky?» («<mottaker>|<fil og versjon>», src/agent/personvern.ts). */
  personvernTillatt?: string[];
  /** Verktøygrupper som er slått av i denne samtalen. */
  avslatteVerktoy?: string[];
  /** Prosjektet samtalen hører til. */
  prosjektId?: string;
  aktiv?: boolean;
  /** Feilen forrige tur endte med (src/agent/lokke.ts). Les den med `lagretFeil` i kontoer.ts. */
  feil?: unknown;
  /** Casen i Lær samtalen hører til. Settes når samtalen lages, og kan ikke endres. */
  kurscase?: { id: string; del?: number }; // kurscaser
}

export type Oktsammendrag = Pick<Okt, "id" | "tittel" | "oppdatert" | "modellId" | "arbeidsmappe" | "prosjektId" | "kurscase"> & { // kurscaser: "kurscase"
  /** Satt for kjøringer av planlagte oppgaver (Oktplanlegging i src/okter.ts). De står ikke blant samtalene. */
  planlagt?: { oppgaveId: string; kjoringId: string; tillatelser: "les" | "skriv" | "full" };
};

/** Et prosjekt: arbeidsmappe + instrukser, der samtaler om samme sak samles. */
export interface Prosjekt {
  id: string;
  navn: string;
  mappe: string;
  instruks?: string;
  opprettet: string;
  endret: string;
}

/** En fil i arbeidsmappen (fra GET /api/filer) eller et opplastet vedlegg. */
export interface Filoppforing {
  /** Relativ sti fra arbeidsmappen, med «/». */
  sti: string;
  navn: string;
  storrelse: number;
  endret: string;
}

/** Verktøygruppe som kan slås av/på per samtale (fra GET /api/verktoy). */
export interface Verktoygruppe {
  id: "filer-les" | "filer-skriv" | "kommandoer" | "lovdata" | "nettsider" | "sprakvask" | "ferdigheter" | string;
  navn: string;
  beskrivelse: string;
  /** Kan ikke slås av. */
  fast?: boolean;
}

/**
 * En ekstra linje i advarselen for «Tillat alltid» på en kommando som kan kjøre programmer (se `Alltidadvarsel` i
 * src/agent/verktoy.ts): passord og nøkler, tvil om passord og nøkler, sperrede mapper i arbeidsmappen, tegn som ikke
 * synes, tegn som ligner på tegn skallet bruker, tegn som ser ut som vanlige bokstaver eller tall, men er andre tegn, mellomrom kortet ikke viser, \ til slutt (med eller uten linjeskift), eller en lang kommando eller en over flere
 * linjer.
 */
export type Alltidadvarsel = "hemmeligheter" | "tvil" | "mappe" | "usynlig" | "forveksling" | "alfabet" | "mellomrom" | "linjeskift" | "lang";

export type Hendelse =
  | { type: "tekst"; tekst: string }
  | { type: "tillegg_klart"; turId: string | null }
  | { type: "tillegg"; melding: Melding }
  /** En bit av modellens tankegang (Ollama, LM Studio, OpenRouter). Lagres ikke i økten. */
  | { type: "tenker"; tekst: string }
  | { type: "verktoy_start"; id: string; navn: string; input: Record<string, unknown> }
  | { type: "verktoy_resultat"; id: string; navn: string; resultat: string; feil?: boolean }
  /**
   * `forrige`: innholdet i filen som skal skrives over, når serveren kunne lese det. `alltid: false`: «Tillat alltid» kan
   * ikke lagres for handlingen, så kortet viser ikke valget (se src/agent/typer.ts). `full: false`: full tilgang fjerner
   * ikke kortet. `ukjentKobling: true`: «Tillat alltid» gjelder hele verktøyet fra en kobling Leiv ikke har gått gjennom.
   * `alltidRisiko: true`: kommandoen kan kjøre programmer, og «Tillat alltid» lagres bare når svaret har
   * `bekreftetRisiko: true` (kortet viser advarselen først, se `KJOR_ALLTID_ADVARSEL` i komponenter/samtale/tilgangsvalg.ts).
   * `alltidAdvarsler`: ekstra linjer i advarselen, som da vises hver gang (`KJOR_ALLTID_EKSTRA`).
   */
  | { type: "godkjenning"; id: string; navn: string; input: Record<string, unknown>; beskrivelse: string; forrige?: string; snarveiTil?: string; alltid?: false; alltidRisiko?: true; alltidAdvarsler?: Alltidadvarsel[]; full?: false; ukjentKobling?: true; nettsted?: string; kallId?: string }
  | { type: "godkjenning_besvart"; id: string; godkjent: boolean }
  | { type: "status"; tekst: string }
  | { type: "melding"; melding: Melding }
  /** Filene som ble laget eller endret i turen, rett før `ferdig`. `flere`: antallet over grensen på 50. */
  | { type: "filer"; filer: TurFil[]; flere?: number }
  | { type: "ferdig" }
  /** `kode` og `agent`/`tilbyder` er satt når feilen kan rettes med en knapp (se Turfeilkode i src/agent/typer.ts). */
  | { type: "feil"; melding: string; kode?: Turfeilkode; agent?: "claude-code" | "codex"; tilbyder?: string };

export type Turfeilkode =
  | "mappe-utilgjengelig"
  | "ikke-innlogget"
  | "ma-installeres"
  | "trenger-tilsyn"
  | "grense-nadd"
  | "betaling"
  | "konto-sperret"
  | "mangler-nokkel"
  | "nokkel-avvist"
  /** Ollama eller LM Studio svarer ikke på maskinen. `tilbyder` er «ollama» eller «lmstudio», og meldingen sier hva som må startes. */
  | "lokal-nede"
  /** Ollama eller LM Studio kjører, men svarte ikke innen tidsgrensen (opptatt, eller modellen lastes). */
  | "lokal-treg"
  /** Brukeren stoppet turen før noe ble skrevet. Bare lagret i økten (`okt.feil`), vises som «Stoppet». */
  | "stoppet"
  /** Modellen bruker Claude Code eller Codex, som ikke er med i denne utgaven. */
  | "abonnement-av";

export interface Ferdighet {
  navn: string;
  tittel: string;
  beskrivelse: string;
  kategori: string;
  kilder: string;
  /** Brukerens egen ferdighet (~/.leiv/ferdigheter). */
  egen: boolean;
  /** Hvor ferdigheten kommer fra: Leiv selv, brukerens egne eller arbeidsmappen (.leiv/ferdigheter). Samme som i src/innhold.ts. */
  kilde?: "innebygd" | "egen" | "prosjekt";
  /** Det Leiv ikke kunne lese i toppen av SKILL.md. */
  advarsler?: string[];
}

/* ---------- Kurs (Lær). Samme form som i src/innhold.ts. «Spor» heter «retning» og «snutt» heter «film» for brukeren. ---------- */
export type SporId = "forskning" | "administrasjon" | "personlig";
export type Niva = "Grunnleggende" | "Viderekommen" | "Avansert";
/** En film i en modul. `mangler` når filen ikke finnes ennå. Varighet i sekunder. */
export interface Snuttinfo { id: string; tittel: string; varighet: number; mangler?: true }
export interface Kursmodul {
  id: string;
  tittel: string;
  /** ≤ 28 tegn: tittelkortet og «Fortsett med …». */
  korttittel: string;
  /** Minutter. */
  varighet: number;
  niva: Niva;
  mal: string;
  omfattende: boolean;
  /** Sporene modulen står i, i spor.json-rekkefølge. */
  spor: SporId[];
  /** Filmene i rekkefølge. */
  snutter: Snuttinfo[];
  /** Casene fra ```case-blokkene i rekkefølge. `del` bare i de omfattende modulene. */
  caser: { id: string; del?: number }[]; // kurscaser
}
export interface Kursspor {
  id: SporId;
  tittel: string;
  linje: string;
  laerer: string[];
  moduler: string[];
  minutter: number;
  filmer: number;
  /** Navnet brukeren ser på et nivå i denne retningen («Kontorarbeid» for Viderekommen). Mangler: nivået selv. */
  nivanavn?: Partial<Record<Niva, string>>;
}
export type Kursfremdrift = Record<string, { fullfort: string; poeng?: number; av?: number }>;
/** GET /api/kurs. `caser`, `laermappe` og `casefremdrift` kommer fra src/kurscaser.ts (kurscaser). */
export interface Kursoversikt {
  spor: Kursspor[];
  moduler: Kursmodul[];
  fremdrift: Kursfremdrift;
  valgtSpor: SporId | null;
  caser: Casesammendrag[];
  laermappe: Laermappestatus;
  casefremdrift: Casefremdrift;
}

/* ---------- kurscaser: caser i Lær. Samme form som i src/kurscaser.ts. ---------- */
export type Casedata = "oppdiktet" | "offentlig" | "blandet";
export interface Casekilde {
  navn: string;
  /** https-adresse. */
  url: string;
  lisens: "CC BY 4.0" | "NLOD 2.0";
  /** ÅÅÅÅ-MM-DD */
  hentet: string;
}
export interface Casefil {
  /** Relativ til filer/ i repoet og kilde/ i casemappen, med «/». */
  navn: string;
  sprakvask?: false;
  grunn?: string;
  tekstkilde?: string;
  laget?: "generator" | "ssb";
}
/** Hva modellen må kunne. Alle caser trenger verktøy for å lese filer. */
export interface Casekrav { skrive?: true; kommandoer?: true; lovdata?: true }
export type Forslagstype = "felt" | "kopier" | "steg";
/** Ett forslag under «Forbedre». I koden heter listen `iterasjoner`. */
export interface Caseforslag {
  /** Knappeteksten, høyst 32 tegn. */
  knapp: string;
  /** "felt" (standard): oppdraget legges i skrivefeltet. "kopier": oppdraget vises med «Kopier». "steg": bare instruksen i `gjor`. */
  type?: Forslagstype;
  oppdrag?: string;
  /** En instruks til brukeren, vist i case-linjen. */
  gjor?: string;
  /** Én dempet linje under knappen. */
  hvorfor: string;
  /** Gir lenken «Åpne Planlagt». */
  lenke?: "planlagt";
}
export interface Casedel {
  tittel: string;
  kort: string;
  /** Minutter. */
  tid: number;
  /** Filene delen bruker: filnavn eller mapper med «/» til slutt. */
  filer: string[];
  ferdighet?: string;
  krav?: Casekrav;
  anbefaltModell?: "lokal";
  oppdrag: string;
  godtResultat: string[];
  fasit?: string[];
  iterasjoner: Caseforslag[];
  refleksjon?: string[];
}
export interface Kurscase {
  format: 1;
  versjon: number;
  /** Modul-id. */
  modul: string;
  /** Bare i en felles modul med én case per retning (modul 4). */
  spor?: SporId;
  /** Mappenavnet i Lær: «Case NN Tittel». */
  mappe: string;
  tittel: string;
  kort: string;
  /** Minutter. Med deler: summen av delene. */
  tid: number;
  data: Casedata;
  kilder?: Casekilde[];
  filer: Casefil[];
  ferdighet?: string;
  krav?: Casekrav;
  anbefaltModell?: "lokal";
  oppdrag?: string;
  godtResultat?: string[];
  fasit?: string[];
  iterasjoner?: Caseforslag[];
  /** «Tenk over». Med deler: for hele løpet, vist i siste del. */
  refleksjon: string[];
  deler?: Casedel[];
}
export type Laermappestatus =
  /** `forslag`: hele stien til ~/Leiv/Lær. */
  | { valgt: false; avslatt: boolean; forslag: string }
  /** `antall`: casemapper som finnes. */
  | { valgt: true; sti: string; finnes: boolean; antall: number };
/** POST /api/kurs/laermappe */
export interface Laermapperesultat {
  laermappe: Laermappestatus;
  /** Case-id-er som ble kopiert nå. */
  laget: string[];
  /** Case-id-er der casemappen fantes fra før. */
  fantes: string[];
  /** Sti relativt til Lær-mappen. */
  hoppet: { sti: string; grunn: "snarvei" | "finnes" | "ikke-mappe" }[];
}
export type Casestatus = "ingen-laermappe" | "mangler" | "klar" | "endret" | "ny-versjon";
export interface Casefilstatus {
  navn: string;
  /** Originalens størrelse i byte. */
  storrelse: number;
  finnes: boolean;
  /** null når filen ikke ble sjekket innen tidsgrensen. */
  endret: boolean | null;
}
export interface Casesammendrag {
  id: string;
  modul: string;
  spor?: SporId;
  mappe: string;
  tittel: string;
  kort: string;
  tid: number;
  data: Casedata;
  kilder: Casekilde[];
  /** filer[].navn i rekkefølge. */
  filer: string[];
  krav: Casekrav;
  anbefaltModell?: "lokal";
  ferdighet?: string;
  deler?: { tittel: string; kort: string; tid: number; filer: string[]; ferdighet?: string; krav: Casekrav; anbefaltModell?: "lokal" }[];
}
/** GET /api/kurs/caser/:id */
export interface Casesvar {
  kurscase: Kurscase;
  /** `nummer` er plassen i retningen («Tilbake til modul 18»), ikke nummeret i id-en. */
  modul: { id: string; tittel: string; korttittel: string; nummer?: number } | null;
  /** Stien til casemappen når Lær-mappen er valgt, ellers null. */
  mappe: string | null;
  status: Casestatus;
  filer: Casefilstatus[];
  fremdrift: Casefremdriftpost | null;
}
/** ISO-tider og samtale-id. */
export interface Fremdriftsmerke { provd: string; forbedret?: string; samtale: string }
export interface Casefremdriftpost { provd?: string; forbedret?: string; samtale?: string; deler?: Record<string, Fremdriftsmerke> }
export type Casefremdrift = Record<string, Casefremdriftpost>;
/** Feilkodene fra rutene for caser (`{ feil, kode, sti? }`). */
export type Laermappekode =
  | "ukjent-case" | "ukjent-del" | "ingen-laermappe" | "mangler" | "casemappe-mangler" | "forelder-mangler" | "ikke-mappe"
  | "snarvei" | "datamappe" | "sperret" | "skjult" | "pakkerot" | "arbeider" | "opptatt" | "apne";
/* ---------- slutt på kurscaser ---------- */

export interface Vaskeresultat {
  vasket: boolean;
  tekst: string;
  modell?: string;
  advarsler: string[];
  /** Instruksen til agenten når teksten ikke ble vasket. Vises aldri til brukeren (se sprakvask.ts). */
  melding?: string;
  /** Hvorfor teksten ikke ble vasket (eldre server; nå svarer POST /api/sprakvask med { feil, kode }). */
  kode?: "ollama-nede" | "ikke-installert" | "ikke-lokal" | "annen-bruker";
}

/** Feil fra API-et, med HTTP-statusen og hele svaret (for eksempel `kode: "utilgjengelig"` ved 409). */
export class Apifeil extends Error {
  constructor(
    melding: string,
    readonly status: number,
    readonly data: Record<string, unknown> = {},
  ) {
    super(melding);
    this.name = "Apifeil";
  }
}

async function behandle<T>(r: Response): Promise<T> {
  const data: unknown = await r.json().catch(() => ({}));
  if (!r.ok) {
    const svar = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    throw new Apifeil(typeof svar.feil === "string" ? svar.feil : `Feil ${r.status}`, r.status, svar);
  }
  return data as T;
}

/**
 * fetch mot /api med tilgangsnøkkelen i x-leiv-token. API-et godtar ingen
 * informasjonskapsel, så ingen sendes. 401 betyr at nøkkelen mangler eller ikke gjelder lenger (Leiv er startet på nytt):
 * da viser main.tsx «Leiv må åpnes på nytt». Alle kall mot /api i grensesnittet går hit (eller gjennom `api`).
 * Kallet venter til tilgangssjekken ved oppstart er ferdig (tilgangKlar), så det sendes med nøkkelen serveren har
 * godtatt. GET /api/tilgang er selve sjekken og venter ikke.
 */
export async function kallApi(sti: string, init: RequestInit = {}): Promise<Response> {
  if (!/^\/tilgang(?:[?#]|$)/.test(sti)) await tilgangKlar();
  const hoder = new Headers(init.headers);
  const tilgang = tilgangshoder();
  for (const [navn, verdi] of Object.entries(tilgang)) hoder.set(navn, verdi);
  const r = await fetch(`/api${sti}`, { ...init, headers: hoder, credentials: "omit" });
  merkSvar(r, tilgang[TILGANGSHODE] ?? "");
  merkVilkar(r);
  return r;
}

/**
 * 403 med koden «vilkar»: brukervilkårene må godtas først, og App viser vilkårssiden (meldVilkar). Svaret leses fra en
 * kopi, så den som kalte, kan lese det selv.
 */
function merkVilkar(r: Response): void {
  if (r.status !== 403 || typeof r.clone !== "function") return;
  r.clone()
    .json()
    .then((d: unknown) => {
      if (erVilkarsvar(r.status, d)) meldVilkar();
    })
    .catch(() => {});
}

const json = (kropp: unknown): RequestInit => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(kropp) });

export const api = {
  hent: <T>(sti: string) => kallApi(sti).then((r) => behandle<T>(r)),
  send: <T>(sti: string, kropp: unknown = {}, metode = "POST", signal?: AbortSignal) => kallApi(sti, { method: metode, ...json(kropp), signal }).then((r) => behandle<T>(r)),
  slett: <T>(sti: string) => kallApi(sti, { method: "DELETE" }).then((r) => behandle<T>(r)),

  /** Laster opp en fil til <mappe>/vedlegg/ med fremdrift (0–1). `signal` avbryter (avvises med AbortError). */
  async lastOpp(fil: File, mappe: string, fremdrift?: (andel: number) => void, signal?: AbortSignal): Promise<Filoppforing> {
    await tilgangKlar();
    return new Promise((resolve, reject) => {
      const avbrutt = () => reject(new DOMException("Opplastingen ble avbrutt.", "AbortError"));
      if (signal?.aborted) return avbrutt();
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/vedlegg?mappe=${encodeURIComponent(mappe)}&navn=${encodeURIComponent(fil.name)}`);
      const nokkel = tilgangshoder()[TILGANGSHODE] ?? "";
      if (nokkel) xhr.setRequestHeader(TILGANGSHODE, nokkel);
      xhr.onabort = avbrutt;
      signal?.addEventListener("abort", () => xhr.abort(), { once: true });
      xhr.upload.onprogress = (e) => e.lengthComputable && fremdrift?.(e.loaded / e.total);
      xhr.onload = () => {
        let data: unknown = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {}
        const feil = (data as { feil?: string }).feil;
        if (xhr.status === 401 && telle401(nokkel)) meldUtenTilgang(feil ?? "");
        if (erVilkarsvar(xhr.status, data)) meldVilkar();
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as Filoppforing);
        else reject(new Error(feil ?? `Opplastingen feilet (${xhr.status}).`));
      };
      xhr.onerror = () => reject(new Error("Opplastingen feilet. Sjekk at Leiv kjører."));
      xhr.send(fil);
    });
  },

  /** POST som svarer med en strøm av hendelser (server-sent events). */
  async strom<H>(sti: string, kropp: unknown, ved: (h: H) => void, signal?: AbortSignal): Promise<void> {
    const r = await kallApi(sti, { method: "POST", ...json(kropp), signal });
    if (!r.ok || !r.body) {
      const d = await r.json().catch(() => ({}));
      throw new Error((d as { feil?: string }).feil ?? `Feil ${r.status}`);
    }
    await lesJsonHendelser<H>(r, ved);
  },
};

/** Rutene for brukervilkårene. `godta` svarer 409 med `kode: "vilkar-versjon"` når versjonen ikke gjelder lenger. */
export const vilkarApi = {
  hent: () => api.hent<Vilkarsvar>("/vilkar"),
  godta: (versjon: string) => api.send<Vilkarsvar>("/vilkar", { versjon }),
};

/* ---------- «Om meg» og minnet (src/minne.ts og src/minne-ruter.ts) ---------- */

export type Erfaring = "lite" | "noe" | "mye";
/** «spor»: brukeren har ikke valgt ennå, og Leiv spør første gang den vil huske noe. */
export type Laering = "pa" | "av" | "spor";

export interface OmMeg {
  navn?: string;
  jobb?: string;
  arbeidsmate?: string;
  erfaringKi?: Erfaring;
  erfaringProgrammering?: Erfaring;
  erfaringDigitalt?: Erfaring;
  annet?: string;
  endret?: string;
}

export interface Minne {
  id: string;
  tekst: string;
  status: "aktiv" | "forslag";
  kilde: "samtale" | "bruker";
  prosjektId?: string;
  /** Navnet på prosjektet (bare i svaret fra GET /api/minne). */
  prosjektnavn?: string;
  /** Husket med en lokal modell: sendes ikke til skymodeller før brukeren trykker «Tillat sky». */
  bareLokalt: boolean;
  /** Bare forslag: hvorfor Leiv spør. */
  grunn?: "utenfra" | "helse" | "forste";
  /** Bare forslag: minnet som byttes ut når brukeren sier ja. */
  erstatter?: string;
  oktId?: string;
  oktTittel?: string;
  opprettet: string;
  endret: string;
}

/** GET /api/minne. */
export interface Minneoversikt {
  laering: Laering;
  omMegPa: boolean;
  omMeg: OmMeg;
  minner: Minne[];
  /** Minnene som får plass i instruksen med standardmodellen nå. */
  iBruk: string[];
  /** Aktive minner som ikke får plass nå («Ikke med nå»). */
  ikkeMed: string[];
  /** Minner som ser ut som et passord, en nøkkel eller et fødselsnummer, og som Leiv ikke sender («Brukes ikke»). */
  brukesIkke: string[];
  /** Minner agenten har glemt mens Leiv har kjørt, så «Angre» i samtalen kan legge dem tilbake. */
  glemt: Minne[];
  /** Standardmodellen, til linjen «Nå: …». `til` er leverandøren for en skymodell. */
  mottaker: { navn: string; til?: string; lokal: boolean };
  grenser: { tegn: number; aktiveAlle: number; aktivePerProsjekt: number; omMeg: { navn: number; jobb: number; arbeidsmate: number; annet: number } };
}

/** Kall mot rutene for minnet. 400 med `felt` (Apifeil.data.felt) når et felt i «Om meg» avvises. */
export const minneApi = {
  hent: () => api.hent<Minneoversikt>("/minne"),
  lagreOmMeg: (omMeg: OmMeg) => api.send<{ omMeg: OmMeg }>("/minne/om-meg", omMeg, "PUT"),
  tomOmMeg: () => api.slett<{ ok: true }>("/minne/om-meg"),
  innstillinger: (endring: { laering?: Laering; omMegPa?: boolean }) => api.send<{ laering: Laering; omMegPa: boolean }>("/minne/innstillinger", endring, "PATCH"),
  leggTil: (tekst: string, valg: { prosjektId?: string; bareLokalt?: boolean } = {}) => api.send<Minne>("/minne", { tekst, ...valg }),
  /** «Husk likevel» og «Angre» etter «Glem»: legger minnet tilbake med samme id. */
  gjenopprett: (minne: Minne) => api.send<Minne>("/minne", { gjenopprett: minne }),
  endre: (id: string, endring: { tekst?: string; prosjektId?: string | null; bareLokalt?: boolean; status?: "aktiv" }) =>
    api.send<Minne>(`/minne/${encodeURIComponent(id)}`, endring, "PATCH"),
  /** `angre`: «Angre» i samtalen (merknaden til modellen sier da «angret»). */
  slett: (id: string, valg: { angre?: boolean } = {}) => api.slett<{ ok: true; minne: Minne }>(`/minne/${encodeURIComponent(id)}${valg.angre ? "?angre=1" : ""}`),
  glemAlt: () => api.send<{ ok: true; antall: number }>("/minne", { bekreft: true }, "DELETE"),
};

export const LEVERANDORNAVN: Record<Leverandortype, string> = {
  "claude-code": "Claude-abonnement",
  codex: "ChatGPT-abonnement",
  anthropic: "Claude API",
  openai: "OpenAI API",
  ollama: "Ollama (lokal)",
  "openai-kompatibel": "OpenAI-kompatibel",
};

/** Forkortelse for filtypen, brukt i filtypeikonet («DOC», «PDF» …). */
export function filtype(navn: string): { klasse: string; kort: string; navn: string } {
  const ext = (navn.split(".").pop() ?? "").toLowerCase();
  const kart: Record<string, [string, string, string]> = {
    docx: ["docx", "DOC", "Word-dokument"],
    doc: ["docx", "DOC", "Word-dokument"],
    pdf: ["pdf", "PDF", "PDF-dokument"],
    xlsx: ["xlsx", "XLS", "Excel-regneark"],
    xls: ["xlsx", "XLS", "Excel-regneark"],
    csv: ["csv", "CSV", "CSV-fil"],
    pptx: ["pptx", "PPT", "PowerPoint-presentasjon"],
    md: ["md", "MD", "Markdown-fil"],
    txt: ["txt", "TXT", "Tekstfil"],
  };
  const [klasse, kort, beskrivelse] = kart[ext] ?? ["annet", ext.slice(0, 3).toUpperCase() || "FIL", "Fil"];
  return { klasse, kort, navn: beskrivelse };
}

export function formaterStorrelse(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${Math.round(b / 1024)} kB`;
  return `${(b / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;
}
