/**
 * Vaskekontrollen. Norsk tekst som skal leveres til mennesker, skal vaskes med NB Borealis før den leveres (se «Språkvask
 * med NB Borealis» i SYSTEM_PROMPT.md). Instruksen alene holder ikke for alle modeller: noen lager en rapport og leverer
 * den uten å kalle `sprakvask`. Avslutter modellen en tur der den har laget eller endret norske dokumenter uten å ha
 * kalt `sprakvask`, får den derfor én påminnelse før svaret regnes som levert (se `modellokke` i lokke.ts).
 */
import fs from "node:fs";
import path from "node:path";
import type { TurFil } from "../filvisning/typer.js";
import type { Melding } from "./typer.js";
import { finnPersonopplysninger } from "../personopplysninger.js";

/** Filtyper med tekst for mennesker. Kode, data og bilder er ikke med. */
export const DOKUMENTENDELSER = new Set([".md", ".markdown", ".txt", ".html", ".htm", ".rtf", ".tex", ".eml", ".docx", ".odt", ".pdf", ".pptx", ".odp"]);

/** Dokumenttypene som kan leses som tekst. De andre (docx, pdf, pptx …) bedømmes ut fra samtalen. */
const TEKSTENDELSER = new Set([".md", ".markdown", ".txt", ".html", ".htm", ".rtf", ".tex", ".eml"]);

/** Kontrolltegn, linje- og avsnittsskille og retningstegn. Et filnavn med slike tegn nevnes ikke i påminnelsen. */
const STYRETEGN = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/** Lengste sti som nevnes i påminnelsen og statusen. Lengre stier kappes. */
const MAKS_NAVN = 120;

/** Hvor mye av en tekstfil som leses for å avgjøre språket. */
const MAKS_LEST = 200_000;

/** Vanlige småord i bokmål og nynorsk som sjelden står i engelsk tekst. */
const NORSKE_ORD = new Set([
  "og", "ikke", "ikkje", "som", "det", "er", "til", "med", "på", "av", "å", "har", "kan", "vi", "jeg", "eg", "de", "dei",
  "den", "fra", "frå", "ble", "vart", "blir", "vert", "skal", "eller", "også", "òg", "når", "etter", "mellom", "enn",
  "hadde", "var", "sin", "sitt", "sine", "seg", "hvor", "kor", "hva", "kva", "berre", "bare", "mye", "mykje", "år",
]);

/** true når teksten ser ut til å være norsk prosa (minst 20 ord, og mange av dem norske småord). */
export function serNorskUt(tekst: string): boolean {
  const ord = tekst.toLowerCase().match(/[a-zæøåéèêóòâô]+/g) ?? [];
  if (ord.length < 20) return false;
  let treff = 0;
  for (const o of ord) if (NORSKE_ORD.has(o)) treff++;
  return treff >= 5 && treff / ord.length >= 0.08;
}

/** Teksten i en HTML-fil uten skript, stiler og merker. */
function utenMerker(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ");
}

/** Begynnelsen av en tekstfil i arbeidsmappen, eller tom tekst når den ikke kan leses. */
function lesBegynnelse(fil: string): string {
  let fd: number | undefined;
  try {
    fd = fs.openSync(fil, "r");
    const buf = Buffer.alloc(MAKS_LEST);
    const n = fs.readSync(fd, buf, 0, MAKS_LEST, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Stiene (relativt til arbeidsmappen) til dokumentene i turen som ser ut til å inneholde norsk tekst. Filnavnene er data
 * fra arbeidsmappen: et navn med kontrolltegn, linjeskift eller retningstegn tas ikke med, så påminnelsen alltid er
 * Leivs egen tekst. Tekstfiler bedømmes ut fra innholdet. Word, PDF
 * og presentasjoner bedømmes ut fra `samtaletekst` (brukerens melding og svarene i turen), siden innholdet er pakket.
 */
export function norskeDokumenter(filer: TurFil[], mappe: string, samtaletekst: string): string[] {
  const navn: string[] = [];
  let samtaleNorsk: boolean | undefined;
  for (const f of filer) {
    const endelse = path.extname(f.navn).toLowerCase();
    if (!DOKUMENTENDELSER.has(endelse)) continue;
    if (f.sti.split("/").some((del) => del.startsWith("."))) continue;
    if (STYRETEGN.test(f.sti)) continue;
    let norsk: boolean;
    if (TEKSTENDELSER.has(endelse)) {
      const tekst = lesBegynnelse(path.join(mappe, ...f.sti.split("/")));
      norsk = serNorskUt(endelse === ".html" || endelse === ".htm" ? utenMerker(tekst) : tekst);
    } else {
      samtaleNorsk ??= serNorskUt(samtaletekst);
      norsk = samtaleNorsk;
    }
    if (norsk) navn.push(f.sti);
  }
  return navn;
}

/** true når agenten har kalt `sprakvask` i meldingene (uansett utfall: feilet vasken, skal agenten si fra selv). */
export function harVasket(meldinger: Melding[]): boolean {
  return meldinger.some((m) => m.rolle === "assistent" && m.blokker.some((b) => b.type === "verktoykall" && b.navn === "sprakvask"));
}

/** «a», «a og b», «a, b og c», og «a, b, c og 2 til» når det er mange. */
export function liste(navn: string[], maks = 4): string {
  const vist = navn.slice(0, maks);
  const rest = navn.length - vist.length;
  if (rest > 0) return `${vist.join(", ")} og ${rest} til`;
  if (vist.length < 2) return vist.join("");
  return `${vist.slice(0, -1).join(", ")} og ${vist.at(-1)}`;
}

/** Et dokumentnavn i «», på én linje og kappet. */
function sitert(navn: string): string {
  const t = navn.replace(new RegExp(STYRETEGN.source, "g"), " ").replace(/\s+/g, " ").trim();
  return `«${t.length > MAKS_NAVN ? `${t.slice(0, MAKS_NAVN - 1)}…` : t}»`;
}

/**
 * Påminnelsen modellen får. Den sendes som kontekst og vises ikke i samtalen. Navnene kommer fra mappen, ikke fra modellen,
 * og kan være filer den aldri har sett (fra en kommando, synkronisering eller brukeren). Et navn som ser ut til å inneholde
 * fødselsnummer eller D-nummer, står derfor bare som et antall («ett dokument til»), som i meldingene fra
 * personopplysningsvernet (src/agent/personvern.ts).
 */
export function vaskepaminnelse(dokumenter: string[]): string {
  const vist = dokumenter.filter((d) => !finnPersonopplysninger(d)).slice(0, 8).map(sitert);
  const rest = dokumenter.length - vist.length;
  const ord = rest === 1 ? "ett dokument" : `${rest} dokumenter`;
  const deler = rest ? [...vist, vist.length ? `${ord} til` : ord] : vist;
  const utenNavn = dokumenter.some((d) => finnPersonopplysninger(d)) ? " Navn som ser ut til å inneholde fødselsnummer, er ikke tatt med her." : "";
  return [
    "<leiv-merknad>",
    `Du har laget eller endret disse dokumentene i denne turen uten å språkvaske dem med NB Borealis: ${liste(deler, deler.length)}.${utenNavn}`,
    "Norsk tekst som skal leveres til mennesker, skal vaskes før du leverer den (se «Språkvask med NB Borealis»).",
    "",
    "Gjør det nå:",
    "1. Send teksten til `sprakvask` i sammenhengende deler, for eksempel ett avsnitt eller én seksjon om gangen. Korte biter og enkeltord gir dårlig vask.",
    "2. Kontroller at tall, datoer, navn og henvisninger er uendret. Bruk din egen formulering der vasken har endret noe av dette eller gjort feil.",
    "3. Sett den vaskede teksten inn i dokumentene, og lag PDF-er og andre avledede filer på nytt.",
    "4. Gi et kort, oppdatert svar.",
    "",
    "Er dokumentene ikke ment for mennesker (for eksempel kode eller data), sier du det kort i stedet.",
    "</leiv-merknad>",
  ].join("\n");
}

/** Statusen brukeren ser når Leiv ber agenten vaske. */
export const VASKER_NA = "Dokumentene er ikke språkvasket ennå. Leiv ber agenten vaske dem med NB Borealis før den leverer.";

/** Statusen brukeren ser når agenten leverer uten vask også etter påminnelsen. */
export function ikkeVasket(dokumenter: string[]): string {
  return `Disse dokumentene er ikke språkvasket med NB Borealis: ${liste(dokumenter.map(sitert))}. Be agenten vaske dem, eller kontroller språket selv.`;
}
