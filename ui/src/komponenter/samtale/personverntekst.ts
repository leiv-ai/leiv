/* «Sende til sky?»: kortet Leiv viser før innhold som ser ut til å ha fødselsnummer eller D-nummer, sendes til en skymodell
   (src/agent/personvern.ts). Ren logikk uten React, så testene kan lese den.

   Kortet kommer som en vanlig godkjenning med navnet «personopplysninger». `input` har `kilde` (fil, vedlegg, sok, sokfil,
   kommando, mappe, beskjed eller kobling), `filer`, `funn` («fødselsnummer og helseopplysninger»), `mottaker` («Anthropic») og `lokal` (det finnes en
   lokal modell å bytte til). Samme rolige stil som «Bytte til sky?» i modellvelgeren. */

/**
 * Hva leverandørene kan motta (docs/personvern.md). Står i verktøytipset i modellvelgeren, i «Gi Leiv full tilgang?» og i «Full tilgang som standard?».
 */
export const CODEX_PERSONVERN = "Codex leser filene selv, så Leiv kan ikke spørre før filer med fødselsnummer sendes til OpenAI.";
export const FULL_TILGANG_PERSONVERN =
  "Når Claude Code leser et dokument for å svare deg, kan Anthropic motta innholdet. Bruk en lokal modell for dokumenter som skal bli på maskinen.";

/**
 * Linjen om personopplysninger i «Gi Leiv full tilgang?», ut fra modellen samtalen bruker. Bare Claude-abonnementet endrer
 * seg med tilgangen. For Codex gjelder det uansett tilgang, og det står i modellvelgeren.
 */
export function personvernVedFullTilgang(modelltype?: string): string | undefined {
  return modelltype === "claude-code" ? FULL_TILGANG_PERSONVERN : undefined;
}

/** Navnet på kortet i hendelsen «godkjenning» (samme som `PERSONVERNKORT` på serveren). */
export const PERSONVERNKORT = "personopplysninger";

export const erPersonvernkort = (g: { navn: string }): boolean => g.navn === PERSONVERNKORT;

export interface Personverntekst {
  /** «Sende til sky?» */
  tittel: string;
  /** «brev.txt ser ut til å inneholde fødselsnummer.» */
  funn: string;
  /** «Fila sendes til Anthropic hvis du tillater det.» */
  mottaker: string;
  /** Vis «Bruk lokal modell». */
  lokal: boolean;
  /** Linjen etter svaret: «Sendt til Anthropic» eller «Ikke sendt». */
  tillatt: string;
  avslatt: string;
}

const tekst = (v: unknown): string => (typeof v === "string" ? v : "");

/** «brev.txt», «a.txt og b.txt», «a.txt, b.txt og c.txt». Bare filnavnet, ikke mappene. */
function filer(navn: string[]): string {
  const korte = [...new Set(navn.map((n) => n.split(/[\\/]/).pop() || n))];
  if (korte.length <= 1) return korte[0] ?? "";
  return `${korte.slice(0, -1).join(", ")} og ${korte.at(-1)}`;
}

export function personverntekst(input: Record<string, unknown>): Personverntekst {
  const kilde = tekst(input.kilde) || "fil";
  const navn = Array.isArray(input.filer) ? input.filer.filter((x): x is string => typeof x === "string" && x !== "") : [];
  const funn = tekst(input.funn) || "personopplysninger";
  const til = tekst(input.mottaker) || "leverandøren";
  const flere = new Set(navn).size > 1;
  let forst: string;
  let hva: string;
  if (kilde === "beskjed") {
    forst = "Beskjeden din";
    hva = "Beskjeden";
  } else if (kilde === "mappe") {
    // Filnavnene i en mappe (`filer` er mappen, tom for arbeidsmappen).
    forst = `Filnavnene i ${navn.length ? filer(navn) : "arbeidsmappen"}`;
    hva = "Filnavnene";
  } else if (kilde === "kobling") {
    // Innhold fra en kobling uten filsti (`filer` er navnet på koblingen).
    forst = `Innholdet fra ${navn[0] ?? "koblingen"}`;
    hva = "Det";
  } else if (kilde === "kommando" || !navn.length) {
    forst = kilde === "kommando" ? "Resultatet av kommandoen" : "Dette";
    hva = "Det";
  } else if (kilde === "vedlegg") {
    forst = `${flere ? "Vedleggene" : "Vedlegget"} ${filer(navn)}`;
    hva = flere ? "De" : "Det";
  } else if (kilde === "sok") {
    forst = `Treff i ${filer(navn)}`;
    hva = "Treffene";
  } else if (kilde === "sokfil") {
    // Leiv sjekket hele fila, fordi den ikke kan vite sikkert hvilke linjer søket sender.
    forst = filer(navn);
    hva = "Leiv kan ikke vite sikkert hva søket sender. Treffene";
  } else {
    forst = filer(navn);
    hva = flere ? "Filene" : "Fila";
  }
  return {
    tittel: "Sende til sky?",
    funn: `${forst} ser ut til å inneholde ${funn}.`,
    mottaker: `${hva} sendes til ${til} hvis du tillater det.`,
    lokal: input.lokal === true,
    tillatt: `Sendt til ${til}`,
    avslatt: "Ikke sendt",
  };
}
