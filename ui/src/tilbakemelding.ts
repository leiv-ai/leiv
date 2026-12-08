/* «Gi tilbakemelding» (DESIGN.md 5.13): ren logikk uten React, så testene kan lese den.

   Leiv sender ingenting av seg selv. Brukeren ser nøyaktig hva meldingen inneholder, og velger selv om den skal bli en
   sak på GitHub (et utkast i nettleseren, som brukeren må sende der), en e-post til prosjektet (åpnes i
   e-postprogrammet, som brukeren må sende der) eller kopieres til utklippstavlen.

   Meldingen har bare disse feltene: typen brukeren valgte, teksten brukeren skrev, versjonen av Leiv, operativsystemet og
   arkitekturen, og (bare når brukeren krysser av) hvilke typer KI som er lagt inn («lokal», «Claude-abonnement» …). Aldri
   nøkler, modellnavn, adresser, filnavn eller samtaler. Se docs/personvern.md#tilbakemelding. */

import { finnPersonopplysninger } from "../../src/personopplysninger";
import { erLokal, type Modelloppsett } from "./api";
import { TILBAKEMELDING_EPOST } from "./tilbakemelding-apne";

/* Vinduet åpnes med `apneTilbakemelding` i tilbakemelding-apne.ts. */

/** Repoet sakene havner i. Samme som `bugs.url` i package.json. */
export const REPO = "https://github.com/leiv-ai/leiv";
const BETAREPO = "https://github.com/leiv-ai/leiv-beta";

/** Privat betatilbakemelding krever både betaversjon og et bevisst valg ved bygging. */
export function erPrivatBetabygg(versjon: string, byggvalg?: string): boolean {
  return byggvalg === "1" && /^\d+\.\d+\.\d+-beta\.\d+$/.test(versjon);
}

/**
 * Adressen «Send på e-post» skriver til. Skrivebordsappen åpner bare mailto-adresser til nøyaktig denne adressen
 * (`TILBAKEMELDING_EPOST` og `adresseFraSiden` i app/regler.ts).
 */
export { TILBAKEMELDING_EPOST };

/**
 * Lengste mailto-adresse Leiv lager. Windows og flere e-postprogrammer kutter eller avviser adresser over rundt 2000 tegn,
 * så 1800 gir litt luft.
 */
export const MAKS_EPOST_URL = 1800;

/**
 * Lengste adresse Leiv åpner. GitHub avviser svært lange adresser, og skrivebordsappen åpner ingen adresse over 8192 tegn
 * (`eksternAdresse` i app/regler.ts). 8000 gir litt luft.
 */
export const MAKS_URL = 8000;

/** Lengste tekst i feltet. Lengre tekst blir uansett kappet i adressen til GitHub, men kan kopieres. */
export const MAKS_TEKST = 6000;

export type Tilbakemeldingstype = "feil" | "forslag" | "annet";

export const TYPER: { v: Tilbakemeldingstype; navn: string; plassholder: string }[] = [
  { v: "feil", navn: "Noe virker ikke", plassholder: "Hva gjorde du, og hva skjedde? Skriv gjerne av feilmeldingen hvis du fikk en." },
  { v: "forslag", navn: "Forslag", plassholder: "Hva trenger du? Beskriv oppgaven du vil løse." },
  { v: "annet", navn: "Annet", plassholder: "Hva vil du fortelle oss?" },
];

/**
 * Malen i .github/ISSUE_TEMPLATE for hver type, og id-en til tekstfeltet meldingen skal stå i. GitHub fyller ut felt i et
 * skjema fra adressen når parameteren har samme navn som id-en til feltet. Et skjema bruker ikke parameteren `body`.
 */
export const MALER: Record<Tilbakemeldingstype, { fil: string; felt: string }> = {
  feil: { fil: "feil.yml", felt: "hva-skjedde" },
  forslag: { fil: "onske.yml", felt: "behov" },
  annet: { fil: "annet.yml", felt: "melding" },
};

/** Det Leiv vet om maskinen og oppsettet. Hentes fra /api/status, som Leiv har fra før. */
export interface Systeminfo {
  versjon: string;
  /** `process.platform` på serveren: «darwin», «win32», «linux» … */
  plattform: string;
  /** `process.arch` på serveren: «arm64», «x64» … */
  arkitektur: string;
}

export interface Tilbakemelding {
  type: Tilbakemeldingstype;
  tekst: string;
  system: Systeminfo;
  /** Typene modeller (`modelltyper`), bare når brukeren har krysset av. */
  modelltyper?: string[];
}

/** Operativsystemet med vanlig navn. Ukjente verdier står som de er, renset for alt annet enn bokstaver og tall. */
export function operativsystem(plattform: string): string {
  const kjente: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };
  return kjente[plattform] ?? (plattform.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 20) || "ukjent");
}

function renVerdi(v: string, ukjent = "ukjent"): string {
  return v.replace(/[^A-Za-z0-9_.+-]/g, "").slice(0, 40) || ukjent;
}

/**
 * Typen KI, uten navn, adresse eller nøkkel: «lokal», «skytjeneste med egen nøkkel», «Claude-abonnement» eller
 * «ChatGPT-abonnement». Ordet «nøkkel» står i typen, men selve nøkkelen kommer aldri med.
 */
export function modelltype(m: Pick<Modelloppsett, "type" | "baseUrl" | "tilbyder" | "bekreftetLokal">): string {
  if (m.type === "claude-code") return "Claude-abonnement";
  if (m.type === "codex") return "ChatGPT-abonnement";
  if (erLokal(m)) return "lokal";
  return "skytjeneste med egen nøkkel";
}

/** Typene modeller som er lagt inn, hver bare én gang, med standardmodellen først. */
export function modelltyper(modeller: Pick<Modelloppsett, "id" | "type" | "baseUrl" | "tilbyder" | "bekreftetLokal">[], standard?: string): string[] {
  const sortert = [...modeller].sort((a, b) => Number(b.id === standard) - Number(a.id === standard));
  return [...new Set(sortert.map(modelltype))];
}

/**
 * Renser teksten før den vises og sendes: linjeskift blir \n, og tegn som ikke synes (kontrolltegn, tegn som snur
 * skriveretningen og tegn uten bredde), fjernes. Tomme linjer i starten og mellomrom på slutten av linjene fjernes også.
 * Halve surrogatpar (fra innlimt eller ødelagt tekst) fjernes, ellers kaster `encodeURIComponent` når adressen lages.
 */
export function rensTekst(tekst: string): string {
  return tekst
    .replace(/\r\n?/g, "\n")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+/, "")
    .trimEnd();
}

/** Enkle mønstre for nøkler som ofte limes inn ved en feil. Det er ikke en fullstendig liste. */
const NOKKELMONSTRE: RegExp[] = [
  /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{8,}/,
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}/,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20,}/,
  /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{20,}/,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])/,
  /(?<![A-Za-z0-9])xox[abpr]-[A-Za-z0-9-]{10,}/,
];

export type Advarselstype = "fodselsnummer" | "nokkel";

export const ADVARSLER: Record<Advarselstype, string> = {
  fodselsnummer: "Teksten ser ut til å inneholde et fødselsnummer eller D-nummer. Fjern det, så kan du sende.",
  nokkel: "Teksten ser ut til å inneholde en API-nøkkel eller en privat nøkkel. Fjern den, så kan du sende.",
};

/** Advarslene for teksten: fødselsnummer (samme sjekk som før skyen, src/personopplysninger.ts) og nøkler. */
export function finnAdvarsler(tekst: string): Advarselstype[] {
  const ut: Advarselstype[] = [];
  if (finnPersonopplysninger(tekst)) ut.push("fodselsnummer");
  if (NOKKELMONSTRE.some((m) => m.test(tekst))) ut.push("nokkel");
  return ut;
}

/**
 * Tittelen på saken og emnet i e-posten: første linje av teksten, høyst 80 tegn. Tabulator blir mellomrom, og tegnene for
 * linje- og avsnittsskift (U+2028, U+2029) avslutter linjen, ellers avviser skrivebordsappen e-postadressen
 * (`adresseFraSiden` i app/regler.ts godtar ingen slike tegn i emnet).
 */
export function lagTittel(tekst: string): string {
  const forste = rensTekst(tekst).split(/[\n\u2028\u2029]/)[0]?.replace(/\t/g, " ").trim() ?? "";
  if (!forste) return "Tilbakemelding fra Leiv";
  const tegn = Array.from(forste);
  return tegn.length > 80 ? `${tegn.slice(0, 79).join("").trimEnd()}…` : forste;
}

const kityper = (typer: string[]) => (typer.length ? typer.join(", ") : "ingen");

/** Linjene under teksten. Dette er alt Leiv legger til. */
export function systemlinjer(t: Pick<Tilbakemelding, "type" | "system" | "modelltyper">): string[] {
  const linjer = [
    `Type: ${TYPER.find((x) => x.v === t.type)?.navn ?? "Annet"}`,
    `Versjon av Leiv: ${renVerdi(t.system.versjon)}`,
    `Operativsystem: ${operativsystem(t.system.plattform)} (${renVerdi(t.system.arkitektur)})`,
  ];
  if (t.modelltyper) linjer.push(`Type KI: ${kityper(t.modelltyper)}`);
  return linjer;
}

/** Selve meldingen: teksten, en skillelinje og systemlinjene. */
export function lagKropp(t: Tilbakemelding, tekst = rensTekst(t.tekst)): string {
  return `${tekst}\n\n---\n${systemlinjer(t).join("\n")}`;
}

/**
 * Det «Kopier tekst» legger på utklippstavlen: meldingen, nøyaktig som i forhåndsvisningen. Tittelen er bare første linje
 * av teksten, så den står ikke to ganger.
 */
export function lagKopi(t: Tilbakemelding): string {
  return lagKropp(t);
}

/** Som encodeURIComponent, men koder også !'()*, så adressen er den samme etter `new URL(...)` (også i appen). */
function kod(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Valget i nedtrekkslisten «Operativsystem» i feil.yml, når Leiv vet det sikkert. Windows 10 og 11 skilles ikke. */
function systemvalg(s: Systeminfo): string | undefined {
  if (s.plattform === "darwin") return s.arkitektur === "arm64" ? "macOS med Apple-brikke" : s.arkitektur === "x64" ? "macOS med Intel" : undefined;
  if (s.plattform === "linux") return "Linux (fra kildekoden)";
  return undefined;
}

export const KAPPET_MERKNAD = "[Resten av teksten fikk ikke plass i lenken. Lim inn resten fra «Kopier tekst».]";

/**
 * Feilmalen har egne felt for versjon, operativsystem og modell, som adressen også fyller ut: id-en, navnet på feltet i
 * feil.yml og verdien. Verdiene er de samme som står i systemlinjene, og vinduet sier hvilke felt som fylles ut.
 */
export function ekstraFelt(t: Pick<Tilbakemelding, "type" | "system" | "modelltyper">): { id: string; navn: string; verdi: string }[] {
  if (t.type !== "feil") return [];
  const ut = [{ id: "versjon", navn: "Versjon av Leiv", verdi: renVerdi(t.system.versjon) }];
  const valg = systemvalg(t.system);
  if (valg) ut.push({ id: "system", navn: "Operativsystem", verdi: valg });
  if (t.modelltyper) ut.push({ id: "modell", navn: "Modell og tilbyder", verdi: kityper(t.modelltyper) });
  return ut;
}

function adresse(t: Tilbakemelding, tekst: string, privatBeta: boolean): string {
  if (privatBeta) {
    // Det private testområdet bruker vanlige GitHub-saker uten skjema.
    return `${BETAREPO}/issues/new?title=${kod(lagTittel(t.tekst))}&body=${kod(lagKropp(t, tekst))}`;
  }
  const mal = MALER[t.type];
  const deler: [string, string][] = [
    ["template", mal.fil],
    ["title", lagTittel(t.tekst)],
    [mal.felt, lagKropp(t, tekst)],
    ...ekstraFelt(t).map((f): [string, string] => [f.id, f.verdi]),
  ];
  return `${REPO}/issues/new?${deler.map(([k, v]) => `${kod(k)}=${kod(v)}`).join("&")}`;
}

/**
 * Adressen til et ferdig utfylt utkast på GitHub, med malen og etiketten for typen. Blir adressen lengre enn `MAKS_URL`,
 * kappes teksten, og `KAPPET_MERKNAD` står der den slutter (`kappet` er da sann).
 */
export function githubAdresse(t: Tilbakemelding, privatBeta = false): { url: string; kappet: boolean } {
  const tekst = rensTekst(t.tekst);
  const hel = adresse(t, tekst, privatBeta);
  if (hel.length <= MAKS_URL) return { url: hel, kappet: false };
  const tegn = Array.from(tekst);
  // Binærsøk etter det lengste stykket av teksten som får plass sammen med merknaden.
  let lav = 0;
  let hoy = tegn.length;
  const med = (n: number) => adresse(t, `${tegn.slice(0, n).join("").trimEnd()}\n\n${KAPPET_MERKNAD}`, privatBeta);
  while (lav < hoy) {
    const midt = Math.ceil((lav + hoy) / 2);
    if (med(midt).length <= MAKS_URL) lav = midt;
    else hoy = midt - 1;
  }
  return { url: med(lav), kappet: true };
}

export const EPOST_KAPPET_MERKNAD = "[Resten av teksten fikk ikke plass i e-posten. Lim inn resten fra «Kopier tekst».]";

/** Linjeskift i teksten skal være %0D%0A i en mailto-adresse (RFC 6068). */
function epostAdresseMed(t: Tilbakemelding, tekst: string): string {
  const kropp = lagKropp(t, tekst).replace(/\n/g, "\r\n");
  return `mailto:${TILBAKEMELDING_EPOST}?subject=${kod(lagTittel(t.tekst))}&body=${kod(kropp)}`;
}

/**
 * Adressen «Send på e-post» åpner: til `TILBAKEMELDING_EPOST`, med tittelen som emne og meldingen fra forhåndsvisningen
 * som tekst. Blir adressen lengre enn `MAKS_EPOST_URL`, kappes teksten, og `EPOST_KAPPET_MERKNAD` står der den slutter
 * (`kappet` er da sann). «Kopier tekst» tar alltid med alt.
 */
export function epostAdresse(t: Tilbakemelding): { url: string; kappet: boolean } {
  const tekst = rensTekst(t.tekst);
  const hel = epostAdresseMed(t, tekst);
  if (hel.length <= MAKS_EPOST_URL) return { url: hel, kappet: false };
  const tegn = Array.from(tekst);
  let lav = 0;
  let hoy = tegn.length;
  const med = (n: number) => epostAdresseMed(t, `${tegn.slice(0, n).join("").trimEnd()}\n\n${EPOST_KAPPET_MERKNAD}`);
  while (lav < hoy) {
    const midt = Math.ceil((lav + hoy) / 2);
    if (med(midt).length <= MAKS_EPOST_URL) lav = midt;
    else hoy = midt - 1;
  }
  return { url: med(lav), kappet: true };
}
