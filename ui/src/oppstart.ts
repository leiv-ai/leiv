/* Faste tekster og ren logikk for oppstartsveiviseren. Ligger utenfor Veiviser.tsx, så testene
   kan lese dem uten å laste komponentene. Veiviser.tsx eksporterer dem videre. */
import type { Konfig, Modelloppsett, Status } from "./api";
import type { Agentstatus } from "./kontoer";
import type { Modellkatalog, TilbyderId } from "./modellkatalog";
import { kortModellnavn } from "./modellnavn";

export const TRINN = ["Hva er Leiv?", "Hvordan virker modellene?", "Hvilke modeller kan jeg bruke?", "Arbeidsmappe", "KI", "NB Borealis", "Om deg", "Klar"] as const;

export const TEKSTER = {
  undertekst: "Leiv er en plattform for agentisk KI på norsk.",
  agentforklaring: "Du gir Leiv en oppgave. Leiv kan gjøre flere ting etter hverandre, for eksempel lese to dokumenter og lage et sammendrag. Du velger hva Leiv får gjøre.",
  komIGang: "Kom i gang",
  omNavnet:
    "Leiv Harang ledet Nordlysobservatoriet i Tromsø fra 1928 til 1946 og utforsket nordlyset – aurora borealis. Her leder Leiv agentene, og NB Borealis tar seg av språket.",
  kiTittel: "Velg hvilken KI Leiv skal jobbe med",
  kiMerknad: "Innloggingen skjer hos Anthropic eller OpenAI. Leiv ser aldri passordet ditt.",
  kiInfo:
    "Leiv bruker de offisielle programmene Claude Code og Codex på maskinen din. Finnes de ikke, laster Leiv ned leverandørens egen, uendrede utgivelse og kontrollerer at den er hel. Du logger inn hos leverandøren i nettleseren, og innloggingen lagres av programmet, ikke av Leiv. Bruken trekkes fra ditt eget abonnement eller din egen API-nøkkel etter vilkårene til leverandøren. Bruk bare din egen konto. Leiv er ikke laget av, godkjent av eller tilknyttet Anthropic, OpenAI eller Google. Navnene tilhører de respektive selskapene.",
  fortsett: "Fortsett",
  fortsettLast: "Velg «Senere» for å fortsette uten KI.",
  /** Når en lokal modell er markert i kortet, men ikke koblet til ennå. */
  fortsettBruk: "Trykk Bruk for å koble til modellen.",
  senere: "Senere",
  senereTittel: "Du kan koble til en KI i Innstillinger › Kontoer.",
  geminiNokkel: "API-nøkkel",
  geminiLenke: "Lag en nøkkel i Google AI Studio",
  geminiBetaling: "Gemini API er for utviklere fra 18 år som bruker tjenesten i arbeidet. I Norge trenger du et prosjekt med betaling slått på.",
  /** Under Gemini i listen over API-nøkler. Resten står i InfoKnapp-en. */
  geminiKort: "Krever et prosjekt med betaling hos Google.",
  geminiInfo:
    "Google krever betalt tilgang når programmer som Leiv brukes i EØS. Med betalt tilgang bruker ikke Google innholdet ditt til å forbedre produktene sine.",
  brukNokkel: "Bruk nøkkelen",
  ingenLokal: "Ingen lokal modell installert.",
  borealisSenere: "NB Borealis kan installeres i neste trinn.",
  egetEndepunkt: "Eget endepunkt …",
  borealisKrevende: "Krevende for denne maskinen: 27B bruker det meste av minnet og svarer tregere. 4B anbefales.",
} as const;

/**
 * Tekstene i veiviseren når `abonnement` er av i utgaven (alle offentlige utgaver,
 * se src/bygginnstillinger.ts). Hovedvalgene er da API-nøkler, OpenRouter og lokale modeller.
 */
export const NOKKELTEKSTER = {
  /** Trinnet «Hva gjør en KI-modell?». */
  modeller:
    "Du kan bruke en API-nøkkel fra leverandøren. Nøkkelen kobler Leiv til kontoen din der, og du betaler per bruk. Prisen avhenger ofte av antall små tekstbiter, kalt «tokens», i oppgaven og svaret.",
  /** Trinnet «Hvilke modeller kan jeg bruke?». */
  api: "Du kan bruke en nøkkel fra Anthropic, OpenAI, Google Gemini eller Mistral. Med OpenRouter får du mange modeller med én nøkkel. Med en skymodell får leverandøren teksten du sender til modellen.",
  /** Over kortene på KI-trinnet og øverst i Kontoer. */
  forklaring:
    "En API-nøkkel er en kode du lager hos leverandøren. Den kobler Leiv til kontoen din der, og du betaler per bruk. Bruken skjer på din egen konto, etter leverandørens vilkår. En lokal modell er gratis og privat: Teksten blir på maskinen din.",
  /** Kort anbefaling over kortene på KI-trinnet. */
  anbefaling: "Usikker? Har maskinen nok minne, kan du starte med en lokal modell. Ellers gir OpenRouter mange modeller med én nøkkel.",
  /** Hva en nøkkel koster, og at abonnementene ikke gir API-tilgang. */
  pris:
    "De fleste leverandører krever at du legger inn et betalingskort eller kjøper kreditt før nøkkelen virker. Prisen avhenger av modellen og av hvor mye tekst den leser og skriver. Lange dokumenter og store modeller koster mest. Sett gjerne en bruksgrense hos leverandøren. Et ChatGPT- eller Claude-abonnement gir ikke en API-nøkkel, så API-bruk betales for seg.",
  /** Trinnene for å lage en nøkkel. */
  trinn: ["Logg inn hos leverandøren.", "Legg inn betaling.", "Lag en nøkkel og kopier den.", "Lim den inn her."],
  /** Under kortene. */
  merknad: "Leiv lagrer nøkkelen kryptert på denne maskinen.",
  info:
    "Nøkkelen sendes bare til leverandøren den hører til. Du kan fjerne den under Innstillinger › Kontoer. Leiv er ikke laget av, godkjent av eller tilknyttet Anthropic, OpenAI, Google, Mistral eller OpenRouter. Navnene tilhører de respektive selskapene.",
  /** Raden «Modell» på Klar. */
  trengerModell: "Leiv trenger en språkmodell for å svare: en API-nøkkel eller en lokal modell.",
  /** Overskriften over nøkkelkortene. */
  nokler: "API-nøkler",
  /** Navnet på Gemini i listen over API-nøkler. */
  gemini: "Google Gemini",
} as const;

/** Om lokale modeller: gratis og privat, men krever minne. Gjelder alle utgaver. */
export const LOKALTEKSTER = {
  /** Trinnet «Hva gjør en KI-modell?». */
  modeller:
    "En lokal modell er gratis og privat: Teksten blir på maskinen din. Den krever en maskin med nok minne, og den svarer ofte tregere enn skymodellene. Du finner modellene under Innstillinger.",
  /** Trinnet «Hvilke modeller kan jeg bruke?». */
  valg: "En lokal modell er gratis, og teksten blir på maskinen din. Du kan for eksempel bruke en åpen modell i Ollama på Mac eller PC.",
  /** Det åpne kortet «Lokal modell» når ingen modell er installert. */
  hjelp: "Ollama er gratis. Installer programmet, last ned en modell i Ollama og trykk «Sjekk igjen».",
  /** Undertittelen på gruppen «Lokalt» i modellvelgeren. */
  gruppe: "Gratis, teksten blir på maskinen",
} as const;

/** Lenketeksten til nøkkelsiden hos hver API-tilbyder. */
export const NOKKELLENKER = {
  anthropic: "Lag en nøkkel hos Anthropic",
  openai: "Lag en nøkkel i OpenAI Platform",
  gemini: "Lag en nøkkel i Google AI Studio",
  mistral: "Lag en nøkkel hos Mistral",
  openrouter: "Lag en nøkkel hos OpenRouter",
} as const satisfies Partial<Record<TilbyderId, string>>;

export const NOKKELSIDER = {
  anthropic: "https://platform.claude.com/settings/keys",
  openai: "https://platform.openai.com/api-keys",
  mistral: "https://console.mistral.ai/api-keys",
  openrouter: "https://openrouter.ai/settings/keys",
  gemini: "https://aistudio.google.com/apikey",
  geminiVilkar: "https://ai.google.dev/gemini-api/terms",
  ollama: "https://ollama.com/download",
  lmstudio: "https://lmstudio.ai",
} as const;

/** API-tilbyderne under «Andre valg» (med `abonnement` på), i rekkefølge. */
export const ANDRE_TILBYDERE = ["anthropic", "openai", "mistral", "openrouter"] as const satisfies readonly TilbyderId[];

/** Listen «API-nøkler» med `abonnement` av (alle offentlige utgaver): Gemini står sammen med de andre. */
export const NOKKELTILBYDERE = ["openrouter", "anthropic", "openai", "gemini", "mistral"] as const satisfies readonly TilbyderId[];

/** Tilbyderen et modelloppsett hører til. Eldre oppsett uten `tilbyder` kobles slik serveren gjør det. */
export function tilbyderFor(m: Pick<Modelloppsett, "type" | "tilbyder" | "baseUrl" | "id" | "modell">): TilbyderId {
  // Claude Code og Codex bruker alltid abonnementet, uansett hva `tilbyder` sier (som på serveren).
  if (m.type === "claude-code") return "claude-abonnement";
  if (m.type === "codex") return "chatgpt-abonnement";
  if (m.tilbyder) return m.tilbyder;
  switch (m.type) {
    case "anthropic":
      return "anthropic";
    case "openai":
      return "openai";
    case "ollama":
      return m.id === "borealis" || /borealis/i.test(m.modell ?? "") ? "borealis" : "ollama";
    default: {
      let vert = "";
      try {
        vert = new URL(m.baseUrl ?? "").host.toLowerCase();
      } catch {}
      if (vert === "generativelanguage.googleapis.com") return "gemini";
      if (vert === "api.mistral.ai") return "mistral";
      if (vert === "openrouter.ai") return "openrouter";
      // Porten alene sier ikke at det er LM Studio (se tilbyderFor i src/modellkatalog.ts).
      return "egendefinert";
    }
  }
}

const AGENT_FOR_TILBYDER: Partial<Record<TilbyderId, Agentstatus["id"]>> = {
  "claude-abonnement": "claude-code",
  "chatgpt-abonnement": "codex",
};

/**
 * Sann når konfig har en modell med en tilbyder som er tilgjengelig nå.
 * - Abonnement: agenten må være `klar` (en klar agent teller bare når modellen er lagt til).
 * - Andre: tilbyderen i katalogen må være `tilgjengelig`. Uten katalog (ikke hentet ennå, eller feil) regnes de som
 *   tilgjengelige, så ingen låses ute av veiviseren fordi katalogen ikke svarer.
 */
export function kanFortsette(konfig: Pick<Konfig, "modeller">, katalog: Pick<Modellkatalog, "tilbydere"> | null, agenter: Pick<Agentstatus, "id" | "tilstand">[]): boolean {
  return konfig.modeller.some((m) => {
    const t = tilbyderFor(m);
    const agent = AGENT_FOR_TILBYDER[t];
    if (agent) return agenter.some((a) => a.id === agent && a.tilstand === "klar");
    if (!katalog) return true;
    return katalog.tilbydere.some((x) => x.id === t && x.tilgjengelig);
  });
}

/** Om modellen for en tilbyder allerede er lagt til. */
export function harModellFra(konfig: Pick<Konfig, "modeller">, tilbyder: TilbyderId): boolean {
  return konfig.modeller.some((m) => tilbyderFor(m) === tilbyder);
}

/** Borealis-trinnet: kan 27B velges, og er den i så fall krevende? (24 GB: 4B anbefales, 27B kan velges med advarsel.) */
export function borealisvalg(minneGB: number, niva: "27b" | "27b-tregt" | "4b" | "ingen", minne27b: number): { kan27b: boolean; krevende27b: boolean } {
  const anbefalt27b = niva === "27b" || niva === "27b-tregt";
  const kan27b = niva !== "ingen" && (anbefalt27b || minneGB >= Math.min(24, minne27b));
  return { kan27b, krevende27b: kan27b && niva !== "27b" };
}

/**
 * Borealis finnes i Ollama, men er ikke slått på. Veiviseren slår den på når Borealis-trinnet vises, slik
 * CLI-veiviseren gjør (src/oppstart.ts). Har brukeren sagt «Ikke nå» før, respekteres det.
 */
export function skalSlaPaBorealis(s: { borealis: Pick<Status["borealis"], "installert">; konfig: { borealis: Pick<Konfig["borealis"], "aktiv" | "avslatt"> } }): boolean {
  return s.borealis.installert && !s.konfig.borealis.aktiv && !s.konfig.borealis.avslatt;
}

/** NB Borealis er i bruk: installert i Ollama og slått på. */
export function borealisIBruk(s: { borealis: Pick<Status["borealis"], "installert">; konfig: { borealis: Pick<Konfig["borealis"], "aktiv"> } }): boolean {
  return s.borealis.installert && s.konfig.borealis.aktiv;
}

/**
 * Bryteren for automatisk språkvask i Borealis-trinnet. Den lagrer det samme konfigfeltet (`autoVask`) som bryteren
 * «Vask svar automatisk» i Innstillinger › Språk og Borealis.
 */
export const AUTOVASKTEKSTER = {
  navn: "Vask svar automatisk med NB Borealis",
  forklaring: "Når Leiv er ferdig, lager NB Borealis en språkvasket versjon av svaret i tillegg.",
  /** Etter modellnavnet i NB Borealis-raden på Klar, når bryteren er på. */
  klar: "automatisk språkvask",
} as const;

/**
 * Bryteren står i Borealis-trinnet mens NB Borealis lastes ned, og når den er klar (installert og slått på). Uten
 * Borealis gjør innstillingen ingenting, så da står den ikke der.
 */
export function visAutoVask(modus: string, s: Parameters<typeof borealisIBruk>[0]): boolean {
  return modus === "laster" || (modus === "ferdig" && borealisIBruk(s));
}

/**
 * Når brukeren velger å installere NB Borealis i veiviseren, slås automatisk språkvask på: hun har nettopp valgt
 * Borealis for å få godt norsk, og kan slå bryteren av. Leiv endrer den ikke når hun har brukt bryteren selv, og heller
 * ikke når Borealis var installert fra før (for eksempel når hun bytter størrelse).
 */
export function skalSlaPaAutoVask(s: { installertFraFor: boolean; autoVask: boolean; valgtSelv: boolean }): boolean {
  return !s.installertFraFor && !s.autoVask && !s.valgtSelv;
}

/**
 * Leivs nettleser på Klar. Bryteren er på som standard, og koblingen legges til når brukeren trykker Start (serveren,
 * se src/koblinger/leivs-nettleser.ts). Den lagrer konfigfeltet `leivsNettleser` («av» når bryteren er av).
 */
export const NETTLESERTEKSTER = {
  navn: "Leivs nettleser",
  forklaring: "Agenten kan lese og bruke nettsider. Den spør før den åpner et nytt nettsted.",
  /** I stedet for bryteren når verken Chrome eller Edge er installert. */
  mangler: "Leiv trenger Google Chrome eller Microsoft Edge for nettleseren.",
  lagtTil: "Lagt til",
  /** Leiv har lagt den til før, og brukeren har slettet den. */
  ikkeLagtTil: "Du kan legge den til under Koblinger.",
} as const;

export type Nettleservalg = { type: "skjult" } | { type: "bryter"; pa: boolean } | { type: "lagt-til" } | { type: "mangler" } | { type: "ikke-lagt-til" };

/**
 * Hva raden for Leivs nettleser på Klar viser. Uten `nettleser` i statusen (eldre server) står ingen rad. Leiv legger den
 * aldri til igjen etter at den er lagt til eller fantes fra før, så da står ingen bryter.
 */
export function nettleservalg(s: Pick<Status, "nettleser"> & { konfig: Pick<Konfig, "leivsNettleser"> }): Nettleservalg {
  if (!s.nettleser) return { type: "skjult" };
  if (s.nettleser.kobling) return { type: "lagt-til" };
  const valgt = s.konfig.leivsNettleser;
  if (valgt === "lagt-til" || valgt === "hadde") return { type: "ikke-lagt-til" };
  if (!s.nettleser.installert) return { type: "mangler" };
  return { type: "bryter", pa: valgt !== "av" };
}

/**
 * Advarselen serveren gir når arbeidsmappen inneholder Leivs egen datamappe (GET /api/status), for
 * eksempel «Mappen inneholder Leivs egne innstillinger. …». Tom når mappen er i orden.
 */
export function arbeidsmappeAdvarsel(s: Pick<Status, "arbeidsmappeAdvarsel">): string | undefined {
  const tekst = s.arbeidsmappeAdvarsel;
  return typeof tekst === "string" && tekst.trim() ? tekst : undefined;
}

export const RAD_OM_ARBEIDSMAPPE =
  "Velg en egen mappe til oppgaven. Legg bare filene Leiv trenger der. Du kan bytte arbeidsmappe senere.";

export const MAC_TILLATELSER = {
  overskrift: "Tillatelser på Mac",
  mapper: "Velger du en mappe under Dokumenter, kan macOS be om tilgang. Du kan avslå og velge en egen arbeidsmappe i hjemmemappen.",
  mikrofon: "Gi tilgang til mikrofonen når du vil snakke til Leiv.",
  terminal: "Velger du å logge inn i Claude Code via Terminal fra Leiv, kan macOS spørre om Leiv får styre Terminal.",
  avslag: "Velg «Ikke tillat» hvis forespørselen overrasker deg, for eksempel «Codex Computer Use» i en vanlig ChatGPT-samtale. La «Full disktilgang» være av.",
  innstillinger: "Endre mappetilgang under «Systeminnstillinger › Personvern og sikkerhet › Filer og mapper».",
} as const;

/** Forslaget når arbeidsmappen ikke passer: mappen «Leiv» i hjemmemappen (samme som standarden i src/konfig.ts). */
export const FORESLATT_MAPPE = "Leiv";

/** «~/Leiv» (eller «~\Leiv» på Windows) til knappen «Bruk ~/Leiv». */
export function foreslattMappeVisning(hjemmemappe: string): string {
  const skille = hjemmemappe.includes("\\") && !hjemmemappe.includes("/") ? "\\" : "/";
  return `~${skille}${FORESLATT_MAPPE}`;
}

/** Modell-linjen på Klar: «NB Borealis 4B · lokal». Navnet har ofte «(lokal)» fra før, så det kortes ned. */
export function modellsammendrag(navn: string, lokal: boolean): string {
  return `${kortModellnavn(navn)} · ${lokal ? "lokal" : "sky"}`;
}
