/* «Last ned Ollama for meg» og «Installer Ollama og NB Borealis for meg»: tekstene og tilstanden, uten React, så testene
   kan lese dem. Komponenten står i komponenter/LastNedOllama.tsx, og serveren i src/ollamanedlasting.ts. */

export const OLLAMA_SIDE = "https://ollama.com/download";

export const OLLAMATEKSTER = {
  hvaErOllama: "Ollama er et gratis program som kjører språkmodeller på din egen maskin.",
  /** Under spørsmålet om NB Borealis: forklaringen uten å gjenta at Borealis kjører i Ollama. */
  hvaErOllamaBorealis: "Ollama er et gratis program som kjører språkmodeller på din egen maskin. NB Borealis trenger det.",
  knappBegge: "Installer Ollama og NB Borealis for meg",
  knappOllama: "Last ned Ollama for meg",
  knappBareOllama: "Bare Ollama (uten NB Borealis)",
  avbrytes: "Du kan avbryte når som helst.",
  personvern: "Når NB Borealis kjører, sendes ingenting ut av maskinen.",
  kontroll: "Leiv henter Ollama fra Ollamas egen side og kontrollerer at filen er hel og kommer fra Ollama, før den installeres.",
  avbryt: "Avbryt",
  avbrutt: "Avbrutt. Ingenting ble installert.",
  reserve: "Last ned fra ollama.com i stedet",
  klar: "Ollama er klar.",
  ukjentFeil: "Leiv fikk ikke installert Ollama.",
  stoppet: "Nedlastingen stoppet. Prøv igjen.",
  gaVidere: "Du kan gå videre imens. Leiv fortsetter nedlastingen.",
  trinn1: "Trinn 1 av 2: Ollama",
  trinn2: "Trinn 2 av 2: NB Borealis",
  andreMater: "Andre måter",
  sjekkIgjen: "Jeg har installert Ollama selv, sjekk igjen",
  finnerIkke: "Leiv finner fortsatt ikke Ollama.",
  installerer: "Installasjonen fullføres. Den kan ikke avbrytes.",
  borealisAvbrutt: "Nedlastingen av NB Borealis er avbrutt. Du kan starte den igjen når du vil.",
} as const;

const tall = (n: number, desimaler = 1) => n.toFixed(desimaler).replace(".", ",").replace(/,0$/, "");

/**
 * Et grovt anslag for hvor lang tid nedlastingen tar med vanlig bredbånd (cirka 35–90 Mbit/s): «Med vanlig bredbånd tar
 * det ofte 5–15 minutter.»
 */
export function tidsanslag(gb: number): string {
  const avrund = (min: number) => (min < 5 ? Math.max(1, Math.round(min)) : Math.round(min / 5) * 5);
  const lav = avrund(gb * 1.5);
  const hoy = avrund(gb * 4);
  if (hoy <= 5) return "Med vanlig bredbånd tar det ofte under 5 minutter.";
  return `Med vanlig bredbånd tar det ofte ${lav}–${hoy} minutter.`;
}

/**
 * «Leiv laster ned Ollama (cirka 250 MB) og deretter NB Borealis 4B (cirka 3,3 GB). Cirka 3,5 GB i alt. Med vanlig
 * bredbånd tar det ofte 5–15 minutter.» `ollamaGB` er størrelsen på Ollama i GB.
 */
export function storrelsestekst(ollama: string, ollamaGB: number, borealis?: { variant: "4b" | "27b"; nedlastingGB: number }): string {
  if (!borealis) return `Leiv laster ned Ollama (${ollama}). ${tidsanslag(ollamaGB)}`;
  const sum = ollamaGB + borealis.nedlastingGB;
  return (
    `Leiv laster ned Ollama (${ollama}) og deretter NB Borealis ${borealis.variant.toUpperCase()} (cirka ${tall(borealis.nedlastingGB)} GB). ` +
    `Cirka ${tall(sum)} GB i alt. ${tidsanslag(sum)}`
  );
}

/** «75 av 234 MB» eller «1,2 av 2 GB» under nedlastingen. Tom når størrelsen ikke er kjent. */
export function mengdetekst(lastet?: number, totalt?: number): string {
  if (!totalt) return "";
  const ferdig = lastet ?? 0;
  if (totalt >= 1e9) return `${tall(ferdig / 1e9)} av ${tall(totalt / 1e9)} GB`;
  return `${Math.round(ferdig / 1e6)} av ${Math.round(totalt / 1e6)} MB`;
}

/** Hendelsene fra POST /api/ollama/last-ned. `kode` er feilkoden fra serveren (for eksempel «start» når Ollama ikke svarer). */
export type Ollamahendelse =
  | { type: "fremdrift"; steg: string; tekst: string; lastet?: number; totalt?: number }
  | { type: "ferdig"; uendret?: boolean }
  | { type: "feil"; melding: string; lenke?: string; kode?: string };

export interface Ollamatilstand {
  fase: "klar" | "arbeider" | "ferdig" | "feil";
  /** 0–1 under nedlastingen, ellers null (ingen prosent å vise). */
  andel: number | null;
  tekst: string;
  /** Steget fra serveren (for eksempel «installerer», som ikke kan avbrytes). */
  steg?: string;
  lastet?: number;
  totalt?: number;
  /**
   * Hva brukeren bestilte: bare Ollama, eller Ollama og så NB Borealis. Nedlastingen er felles for alle stedene knappen
   * står, så teksten følger bestillingen, ikke stedet den vises.
   */
  bestilt?: "ollama" | "begge";
  feil?: string;
  /** Feilkoden fra serveren. */
  kode?: string;
  /** Lenken til ollama.com ved en feil. Mangler når feilen ikke gjelder installasjonen av Ollama. */
  lenke?: string;
}

export const START: Ollamatilstand = { fase: "klar", andel: null, tekst: "" };

/** Neste tilstand etter en hendelse fra serveren. */
export function nesteTilstand(t: Ollamatilstand, h: Ollamahendelse): Ollamatilstand {
  const bestilt = t.bestilt ? { bestilt: t.bestilt } : {};
  if (h.type === "fremdrift") {
    const andel = h.steg === "laster-ned" && h.totalt ? Math.min(1, (h.lastet ?? 0) / h.totalt) : null;
    return {
      fase: "arbeider",
      andel,
      tekst: h.tekst,
      steg: h.steg,
      ...bestilt,
      ...(h.steg === "laster-ned" && h.totalt ? { lastet: h.lastet ?? 0, totalt: h.totalt } : {}),
    };
  }
  if (h.type === "ferdig") return { fase: "ferdig", andel: null, tekst: OLLAMATEKSTER.klar, ...bestilt };
  return { fase: "feil", andel: null, tekst: "", ...bestilt, feil: h.melding || OLLAMATEKSTER.ukjentFeil, lenke: h.lenke ?? OLLAMA_SIDE, ...(h.kode ? { kode: h.kode } : {}) };
}

/** «42 %» under nedlastingen, ellers tom. */
export function prosenttekst(andel: number | null): string {
  return andel === null ? "" : `${Math.round(andel * 100)} %`;
}

/** Om brukeren kan avbryte nå. Installasjonsprogrammet på Windows får kjøre ferdig (se src/ollamanedlasting.ts). */
export const kanAvbryte = (t: Ollamatilstand) => t.fase === "arbeider" && t.steg !== "installerer";
