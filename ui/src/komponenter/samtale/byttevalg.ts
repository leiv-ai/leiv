/* Modellbytte midt i samtalen: ren logikk for modellvelgeren og systemlinjene, uten React, så testene kan lese den.

   - «Byttet til …» bruker navnet fra oppsettet modellvelgeren nettopp la til (statusen er ikke hentet på nytt ennå), aldri
     reserven «Leiv».
   - Linjen under «Byttet til …» sier hva den nye modellen får med av samtalen så langt (serveren regner det ut, se
     `kontekstVedBytte` i src/agent/modellbytte.ts), og ber brukeren forklare sammenhengen når noe ikke følger med.
   - «Bytte til sky?» spør når samtalen har meldinger eller vedlegg og byttet går fra en lokal modell til en skymodell.
     «Bytt uten samtalen» holder samtalen så langt på maskinen.
   - «Bytte leverandør?» spør i samme stil når byttet går fra én skyleverandør til en annen, og brukeren har tillatt filer med
     fødselsnummer sendt til en annen mottaker i samtalen («Sende til sky?»). */
import type { Modelloppsett } from "../../api";
import { kortModellnavn } from "../../modellnavn";

/** Hva den nye modellen får med (samme verdier som `Byttekontekst` på serveren). */
export type Byttekontekst = "alt" | "utdrag" | "siste" | "ingen" | "lokal";

/** Svaret fra PATCH /api/okter/:id når modellen ble byttet i en samtale med meldinger. */
export interface Bytte {
  kontekst: Byttekontekst;
  /** Navnet på den nye modellen i konfig. */
  navn: string;
  /** Den nye modellen kan ikke bruke verktøy (NB Borealis), og kan derfor ikke lese filene på nytt. */
  utenVerktoy?: boolean;
}

/** Brukerens svar i «Bytte til sky?»: «Bytt» sender samtalen så langt, «Bytt uten samtalen» holder den på maskinen. */
export type Samtalevalg = "send" | "behold";

/** Det modellvelgeren sender med når brukeren bytter modell. */
export interface Byttevalg {
  /** Oppsettet til modellen, også når den nettopp er lagt til fra katalogen og statusen ikke er hentet på nytt. */
  oppsett?: Modelloppsett;
  /** Satt bare når brukeren har svart i «Bytte til sky?». */
  samtalen?: Samtalevalg;
  samtykkegrunnlag?: string;
}

/** Navnet i «Byttet til …»: oppsettet fra modellvelgeren, ellers modellene i statusen. Aldri «Leiv». */
export function navnVedBytte(mid: string, valg: Byttevalg | undefined, modeller: readonly Pick<Modelloppsett, "id" | "navn">[]): string {
  if (valg?.oppsett?.id === mid && valg.oppsett.navn) return valg.oppsett.navn;
  if (mid === "borealis") return "NB Borealis";
  return modeller.find((m) => m.id === mid)?.navn ?? "en annen modell";
}

/** Linjen under «Byttet til …». Modellnavnet uten tillegget i parentes («Claude Haiku 5.5», ikke «… (abonnement)»). */
export function byttelinje(b: Bytte): string {
  const navn = kortModellnavn(b.navn);
  switch (b.kontekst) {
    case "alt":
      return "Samtalen så langt følger med.";
    case "utdrag":
      return b.utenVerktoy
        ? "Samtalen følger med, men bare utdrag av filene som ble lest. Forklar sammenhengen hvis noe mangler."
        : `Samtalen følger med, men bare utdrag av filene som ble lest. Be ${navn} lese dem på nytt ved behov.`;
    case "siste":
      return "Bare de siste meldingene følger med. Forklar sammenhengen hvis noe eldre er viktig.";
    case "ingen":
      return `${navn} ser ikke samtalen så langt. Forklar sammenhengen i neste melding.`;
    case "lokal":
      return "Samtalen så langt blir på maskinen. Forklar sammenhengen i neste melding.";
  }
}

/** true når linjen ber brukeren gjøre noe (noe følger ikke med). Den står da med litt sterkere tekst. */
export function byttelinjeViktig(b: Bytte): boolean {
  return b.kontekst !== "alt";
}

/** Spørsmålet «Bytte til sky?» (eller «Bytte leverandør?»), eller null når byttet ikke trenger det. */
export interface Skyspor {
  /** «Bytte til sky?» fra en lokal modell, «Bytte leverandør?» fra én skyleverandør til en annen. */
  tittel: string;
  /** «Samtalen så langt sendes til Anthropic.» eller «Vedleggene sendes til Anthropic.» */
  tekst: string;
  /** Vis «Bytt uten samtalen» (bare når samtalen har meldinger). */
  utenSamtalen: boolean;
}

export const SKY_TITTEL = "Bytte til sky?";
export const LEVERANDOR_TITTEL = "Bytte leverandør?";

/** Teksten i «Bytte leverandør?». */
export const personvernVedBytteTekst = (mottaker: string): string =>
  `Samtalen så langt har filer med fødselsnummer eller D-nummer. Den sendes til ${mottaker}.`;

/**
 * Mottakerne brukeren har tillatt filer med fødselsnummer sendt til i samtalen: fra økten (`personvernTillatt`, nøklene
 * «<mottaker>|<fil og versjon>») og fra svarene i turen som går.
 */
export function personvernMottakere(tillatt: readonly string[] | undefined, iTuren: readonly string[] = []): string[] {
  return [...new Set([...(tillatt ?? []).filter((n) => n.includes("|")).map((n) => n.slice(0, n.indexOf("|"))), ...iTuren])];
}

export function skyspor(valg: {
  fraLokal: boolean;
  tilLokal: boolean;
  harMeldinger: boolean;
  harTilbakeholdte?: boolean;
  harVedlegg: boolean;
  mottaker: string;
  /** Mottakerne brukeren har tillatt filer med fødselsnummer sendt til i samtalen (`personvernMottakere`). */
  personvernTil?: readonly string[];
}): Skyspor | null {
  if (valg.tilLokal) return null;
  if (!valg.fraLokal) {
    // Fra sky til sky: spør bare når filer med fødselsnummer er tillatt sendt til en annen mottaker enn den nye.
    if (valg.harMeldinger && (valg.personvernTil ?? []).some((m) => m !== valg.mottaker)) {
      return { tittel: LEVERANDOR_TITTEL, tekst: personvernVedBytteTekst(valg.mottaker), utenSamtalen: true };
    }
    return null;
  }
  if (valg.harMeldinger) {
    const tilbakeholdte = valg.harTilbakeholdte ? " Dette gjelder også meldinger du tidligere valgte å beholde på maskinen." : "";
    return { tittel: SKY_TITTEL, tekst: `Samtalen så langt sendes til ${valg.mottaker}.${tilbakeholdte}`, utenSamtalen: true };
  }
  if (valg.harVedlegg) return { tittel: SKY_TITTEL, tekst: `Vedleggene sendes til ${valg.mottaker}.`, utenSamtalen: false };
  return null;
}
