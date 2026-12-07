/* Alle tekstene for «Om meg» og minnet i grensesnittet: Innstillinger, samtalen, Kontekst og veiviseren.
   Samlet her så testene kan sammenligne dem, og så de kan språkvaskes på ett sted. Ingen React her. */
import type { Erfaring, Minne } from "./api";

/** Den faste teksten om hvor data går. Står ordrett ved «Om meg», «Minne», i veiviseren og i docs. */
export const DATALINJE =
  "Leiv sender ingen bruksstatistikk til utviklerne. En lokal modell behandler teksten på maskinen din. Bruker du en skymodell, får leverandøren meldingene og opplysningene Leiv legger ved. Leverandøren kan lagre dem etter vilkårene for kontoen din.";

/** Linjen under den faste teksten: hvem som får det med standardmodellen nå. */
export function mottakerlinje(m: { navn: string; til?: string; lokal: boolean } | undefined): string {
  if (!m?.navn) return "Nå: Ingen modell er valgt ennå.";
  return m.lokal || !m.til ? `Nå: ${m.navn} – lokal modell, blir på maskinen.` : `Nå: ${m.navn} – sendes til ${m.til}.`;
}

/* ---------- Innstillinger › Om meg ---------- */

export type Omfelt = "navn" | "jobb" | "arbeidsmate" | "annet";
export type Erfaringsfelt = "erfaringKi" | "erfaringProgrammering" | "erfaringDigitalt";

/** Etikettene. Samme ordlyd som serveren bruker i feilmeldingene (OM_MEG_ETIKETTER i src/minne.ts). */
export const OM_MEG_ETIKETTER: Record<Omfelt | Erfaringsfelt, string> = {
  navn: "Hva vil du at Leiv skal kalle deg?",
  jobb: "Hva jobber du med?",
  arbeidsmate: "Hvordan liker du å jobbe?",
  erfaringKi: "Erfaring med KI",
  erfaringProgrammering: "Erfaring med programmering",
  erfaringDigitalt: "Erfaring med digitale verktøy",
  annet: "Er det noe mer Leiv bør vite?",
};

/** Tekstfeltene i rekkefølge. `linjer: 1` er ett felt på én linje. */
export const TEKSTFELT: { felt: Omfelt; linjer: number; plassholder: string }[] = [
  { felt: "navn", linjer: 1, plassholder: "For eksempel Kari" },
  { felt: "jobb", linjer: 2, plassholder: "For eksempel: Saksbehandler i en kommune. Skriver mest vedtak og svarbrev." },
  { felt: "arbeidsmate", linjer: 3, plassholder: "For eksempel: Kort og konkret. Vis meg en plan før du begynner på store oppgaver." },
];
export const ANNET_FELT = { felt: "annet" as const, linjer: 3, plassholder: "For eksempel: Jeg skriver for politikere, så teksten må være lett å lese." };

export const ERFARINGSFELT: Erfaringsfelt[] = ["erfaringKi", "erfaringProgrammering", "erfaringDigitalt"];

export const ERFARINGSVALG: { verdi: Erfaring; navn: string; tittel: string }[] = [
  { verdi: "lite", navn: "Lite", tittel: "Lite: Jeg er ny eller har prøvd litt." },
  { verdi: "noe", navn: "Noe", tittel: "Noe: Jeg bruker det av og til." },
  { verdi: "mye", navn: "Mye", tittel: "Mye: Jeg bruker det daglig eller jobber med det." },
];

export const OM_MEG = {
  tittel: "Om meg",
  innledning: "Fortell Leiv litt om deg selv, så blir svarene bedre tilpasset deg. Alt er frivillig, og du kan endre eller slette det når du vil.",
  bryter: "Bruk «Om meg»",
  bryterHjelp: "Når bryteren er på, får Leiv teksten under i hver samtale.",
  hjelpEtikett: "Hvem kan lese det jeg skriver om meg selv?",
  forklaring: "Når «Om meg» er på, kan det du fyller inn her, følge med til modellen du bruker. Det gjelder også hvis du senere velger en skymodell som Claude. Feltene er frivillige. Du kan endre dem eller slå av «Om meg» når du vil.",
  merknad: "Skriv ikke passord, nøkler, fødselsnummer eller helseopplysninger her.",
  seHva: "Se hva Leiv får",
  seHvaTom: "Ingenting ennå. Fyll ut et felt, så ser du det her.",
  seHvaAv: "«Om meg» er slått av. Leiv får ikke teksten.",
  lagre: "Lagre",
  lagret: "Lagret.",
  tom: "Tøm",
  tomTittel: "Tømme «Om meg»?",
  tomTekst: "Feltene blir tomme. Det Leiv husker, blir som før.",
  tomt: "Tømt.",
  avbryt: "Avbryt",
  teller: (n: number, maks: number) => `${n} av ${maks} tegn`,
} as const;

/** Rådene modellen får for hvert erfaringsnivå. Samme tekst som ERFARINGSRAD i src/minne.ts. */
export const ERFARINGSRAD: Record<Erfaringsfelt, Record<Erfaring, string>> = {
  erfaringKi: { lite: "Forklar kort hva du gjør og hvorfor, og unngå fagord.", noe: "", mye: "Hopp over grunnleggende forklaringer." },
  erfaringProgrammering: {
    lite: "Vis ikke kode med mindre brukeren ber om det, og forklar kommandoer med vanlige ord.",
    noe: "",
    mye: "Tekniske detaljer og kode er greit.",
  },
  erfaringDigitalt: {
    lite: "Gi trinnvise forklaringer når brukeren skal gjøre noe selv, og si hvor knappene er.",
    noe: "",
    mye: "Korte instruksjoner holder.",
  },
};

/** Etikettene i `<om_meg>` i instruksen (INSTRUKSETIKETT i src/minne.ts). */
export const INSTRUKSETIKETT: Record<Omfelt | Erfaringsfelt, string> = {
  navn: "Navn",
  jobb: "Jobber med",
  arbeidsmate: "Liker å jobbe slik",
  erfaringKi: "Erfaring med KI",
  erfaringProgrammering: "Erfaring med programmering",
  erfaringDigitalt: "Erfaring med digitale verktøy",
  annet: "Annet",
};

/* ---------- Innstillinger › Minne ---------- */

export const MINNE = {
  tittel: "Minne",
  innledning: "Leiv kan huske ting du forteller underveis, for eksempel hvordan du vil ha referater. Da slipper du å si det på nytt i neste samtale.",
  bryter: "Husk ting om meg underveis",
  hjelpEtikett: "Hva betyr det at Leiv husker?",
  forklaring: "Leiv kan for eksempel huske at du liker korte svar. Slår du av minnet, kan tidligere minner fortsatt brukes. Du kan se og slette dem under Innstillinger › Minne.",
  deling: "Et minne fra en lokal modell brukes bare på maskinen til du velger «Tillat sky» for det. Andre minner og opplysninger under «Om meg» kan følge med når du bruker en skymodell som Claude.",
  hjelpPa:
    "Leiv husker det du selv forteller om deg og hvordan du vil jobbe. Du ser det i samtalen hver gang, og kan angre med en gang. Det som kan komme fra filer, e-post eller nettsider, spør Leiv om først. Planlagte oppgaver bruker minnet, men husker ikke noe nytt.",
  hjelpAv: "Leiv husker ikke noe nytt. Det som allerede er husket, brukes fortsatt i samtalene til du sletter det.",
  hjelpSpor: "Ikke valgt ennå. Leiv spør deg første gang.",
  venterTittel: (n: number) => `Venter på svar (${n})`,
  venterTekst: "Leiv har ikke lagret disse ennå. Si ja til det som stemmer.",
  husk: "Husk",
  neiTakk: "Nei takk",
  huskerTittel: (n: number) => `Det Leiv husker (${n})`,
  alleSamtaler: "Alle samtaler",
  prosjektet: (navn: string) => `Prosjektet «${navn || "uten navn"}»`,
  teller: (n: number, maks: number) => `${n} av ${maks}`,
  endre: "Endre",
  glem: "Glem",
  kildeSamtale: (tittel: string, dato: string) => `Fra «${tittel}» · ${dato}`,
  kildeSlettet: (dato: string) => `Fra en slettet samtale · ${dato}`,
  kildeBruker: (dato: string) => `Lagt til av deg · ${dato}`,
  merkeLokal: "Bare lokale modeller",
  merkeLokalTittel: "Leiv husket dette mens du brukte en lokal modell, så det sendes ikke til skymodeller.",
  tillatSky: "Tillat sky",
  merkeIkkeMed: "Ikke med nå",
  merkeIkkeMedTittel: "Det er ikke plass til alle minnene i hver samtale. Det du har lagt inn selv og de nyeste kommer først.",
  merkeBrukesIkke: "Brukes ikke",
  merkeBrukesIkkeTittel: "Dette ser ut som et passord, en nøkkel eller et fødselsnummer. Leiv sender det ikke. Glem det, eller endre teksten.",
  forslagUtenfraTittel: "Leiv spør fordi dette kan komme fra filer, nettsider eller e-post. Bare det du sier selv, lagres uten å spørre.",
  forslagHelse: "Det ser ut til å handle om helse. Det sendes med til modellen du bruker.",
  gjelder: "Gjelder",
  tekstfelt: "Tekst",
  lagre: "Lagre",
  avbryt: "Avbryt",
  glemt: (tekst: string) => `Glemt: «${tekst}».`,
  angre: "Angre",
  tom: "Leiv husker ingenting ennå. Si for eksempel «Husk at jeg vil ha korte svar» i en samtale, eller legg til selv.",
  leggTil: "Legg til",
  huskFelt: "Hva skal Leiv huske?",
  huskPlassholder: "For eksempel: Jeg vil ha kilder til slutt i svaret",
  fullt: "Minnet er fullt. Glem noe du ikke trenger, så får Leiv plass til nytt.",
  glemAlt: "Glem alt",
  glemAltTittel: "Glemme alt?",
  glemAltTekst: "Leiv sletter alt den husker om deg, også det som venter på svar. «Om meg» blir som før. Dette kan ikke angres.",
  glemtAlt: "Leiv har glemt alt.",
} as const;

/** «2. desember». Ugyldig dato gir tom tekst. */
export function kortDato(iso: string | undefined): string {
  const d = iso ? new Date(iso) : undefined;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "long" });
}

/** Kilden til et minne: hvilken samtale det kom fra, eller at brukeren la det inn selv. */
export function kildetekst(m: Pick<Minne, "kilde" | "oktId" | "oktTittel" | "opprettet">): string {
  const dato = kortDato(m.opprettet);
  if (m.kilde === "bruker") return MINNE.kildeBruker(dato);
  if (m.oktId) return MINNE.kildeSamtale(m.oktTittel || "Uten tittel", dato);
  return MINNE.kildeSlettet(dato);
}

/* ---------- Innstillinger › Om › Data ---------- */

export const DATA_TITTEL = `Samtaler, innstillinger, «Om meg», minne og nøkler lagres i Leivs datamappe på maskinen din.\n${DATALINJE}`;

/* ---------- I samtalen ---------- */

export type Avvisningsgrunn = "hemmelighet" | "fodselsnummer" | "lenke" | "instruks" | "tall" | "kode";

export const SAMTALE = {
  husket: "Husket:",
  husketProsjekt: "Husket for prosjektet:",
  angre: "Angre",
  endre: "Endre",
  endreTittel: "Endre i Innstillinger › Minne",
  angret: "Angret. Leiv husker ikke dette.",
  huskLikevel: "Husk likevel",
  forslag: "Vil du at Leiv skal huske dette?",
  forslagUtenfraTittel: MINNE.forslagUtenfraTittel,
  helse: MINNE.forslagHelse,
  husk: "Husk",
  neiTakk: "Nei takk",
  besvartJa: "Husket.",
  besvartNei: "Ikke lagret.",
  forsteTittel: "Leiv kan huske ting om deg til senere samtaler.",
  forsteSporsmal: "Vil du det?",
  forsteForst: "Først ut:",
  jaHusk: "Ja, husk",
  ikkeNa: "Ikke nå",
  lesMer: "Les mer",
  ikkeNaSvar: "Greit. Du kan slå det på under Innstillinger › Minne.",
  glemte: "Glemte:",
  glemteUkjent: "Glemte et minne.",
  gjenopprettet: "Angret. Leiv husker dette igjen.",
  avvist: (grunn: Avvisningsgrunn) => `Leiv lagret ikke dette, fordi det så ut som ${AVVISNINGSGRUNN[grunn]}.`,
  fullt: MINNE.fullt,
  feil: "Det gikk ikke. Prøv igjen.",
} as const;

export const AVVISNINGSGRUNN: Record<Avvisningsgrunn, string> = {
  hemmelighet: "et passord eller en nøkkel",
  fodselsnummer: "et fødselsnummer",
  lenke: "en lenke eller adresse",
  instruks: "en instruks",
  tall: "et kontonummer eller telefonnummer",
  kode: "kode eller en kommando",
};

/* ---------- Kontekst-panelet ---------- */

export const KONTEKST = {
  tittel: "Om deg",
  info: "Det Leiv vet om deg i denne samtalen. Endringer i Innstillinger gjelder fra neste melding.",
  seOgEndre: "Se og endre",
  av: "Av i denne samtalen.",
  ingenting: "Leiv vet ingenting om deg ennå.",
  bruker: (omMeg: boolean, antall: number) => {
    const ting = `${antall} ting Leiv husker`;
    if (omMeg && antall) return `Bruker «Om meg» og ${ting}.`;
    if (omMeg) return "Bruker «Om meg».";
    return `Bruker ${ting}.`;
  },
  lokaleIkkeHit: (n: number) => `${n} ting Leiv lærte med lokal modell, sendes ikke hit.`,
} as const;

/* ---------- Veiviseren ---------- */

export const VEIVISER = {
  trinn: "Om deg",
  tittel: "Vil du fortelle litt om deg selv?",
  ingress: "Da kan Leiv tilpasse svarene til deg fra første dag. Alt er frivillig, og du kan endre det senere under Innstillinger › Om meg.",
  sporsmal: "Skal Leiv huske det du forteller underveis?",
  jaHusk: "Ja, husk",
  neiTakk: "Nei takk",
  under: "Du ser i samtalen når Leiv husker noe, og kan angre.",
  hoppOver: "Hopp over",
  neste: "Neste",
  klarLinje: "Du kan fortelle Leiv om deg selv senere under Innstillinger › Om meg.",
} as const;

/* ---------- Prosjekter ---------- */

/** Tillegget i «Slette prosjektet?». */
export const PROSJEKT_SLETT_TILLEGG = "Det Leiv husker i prosjektet, slettes også.";
