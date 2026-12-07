/**
 * Eksport og forhåndsvisning av figurer.
 *
 * Serveren lager PNG, SVG og CSV selv, fra den vaskede spesifikasjonen og verdiene i menyene. Leiv tar aldri imot bilder
 * eller filer fra en ramme. Resultatet legges i hurtigbufferen for forhåndsvisninger, og lastes ned med en signert
 * adresse til filruta (/api/fil/…), som andre filer.
 *
 * Denne modulen importerer aldri Vega, papaparse eller SheetJS.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buffermappe, merkBrukt } from "../filvisning/konvertering.js";
import { FIGURGRENSER, menyparametre, menytekst } from "./spes.js";

/* ---------- CSV ---------- */

/**
 * En tekstcelle som Excel ville tolket som en formel, får ' foran (OWASP). Det gjelder også hvert ledd etter komma,
 * semikolon, tabulator eller linjeskift: åpnes filen med et annet skilletegn, blir «Oslo,=HYPERLINK(…)» ellers to celler,
 * og den andre en formel.
 */
function cellerens(s: string): string {
  return (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/([,;\t\r\n][ ]*)([=+\-@])/g, "$1'$2");
}

/** Tekst står alltid i anførselstegn, så et komma i teksten aldri deler cellen. */
function csvCelle(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  const tekst = cellerens(typeof v === "string" ? v : JSON.stringify(v));
  return `"${tekst.replace(/"/g, '""')}"`;
}

/** Radene i en spesifikasjon: data.values, ellers det første datasettet. */
export function raderISpes(spes: Record<string, unknown>): Record<string, unknown>[] {
  const data = spes.data as { values?: unknown } | undefined;
  let rader: unknown = data && Array.isArray(data.values) ? data.values : undefined;
  if (!rader && spes.datasets && typeof spes.datasets === "object") rader = Object.values(spes.datasets as Record<string, unknown>).find(Array.isArray);
  return Array.isArray(rader) ? (rader.filter((r) => r && typeof r === "object" && !Array.isArray(r)) as Record<string, unknown>[]) : [];
}

/**
 * CSV fra Leiv: «;» som skilletegn, desimalkomma, UTF-8 med BOM og \r\n. Kolonnene i rekkefølgen fra første rad, høyst
 * 500 (som i figurene). Tekst står i anførselstegn, og tekst som begynner med =, +, -, @, tabulator eller vognretur,
 * får ' foran. Tall skrives som tall.
 */
export function csvFraRader(rader: Record<string, unknown>[]): string {
  const kolonner = rader.length ? Object.keys(rader[0]!).slice(0, FIGURGRENSER.kolonner) : [];
  const linjer = [kolonner.map(csvCelle).join(";")];
  for (const r of rader) linjer.push(kolonner.map((k) => csvCelle(Object.hasOwn(r, k) ? r[k] : null)).join(";"));
  return `\ufeff${linjer.join("\r\n")}\r\n`;
}

/* ---------- Hurtigbufferen ---------- */

/** Nøkkelen i hurtigbufferen: sha256("figur:1:" + hva + ":" + sha256(inndata)). */
export function figurnokkel(hva: string, inndata: string | Buffer): string {
  const indre = crypto.createHash("sha256").update(inndata).digest("hex");
  return crypto.createHash("sha256").update(`figur:1:${hva}:${indre}`).digest("hex");
}

/** Skriver en fil i en mappe i hurtigbufferen (atomisk) og gir mappens nøkkel. */
export function leggIBuffer(nokkel: string, navn: string, data: string | Buffer): string {
  const mappe = path.join(buffermappe(), nokkel);
  fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  const fil = path.join(mappe, navn);
  const tmp = `${fil}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, fil);
  merkBrukt(mappe);
  return nokkel;
}

/** Om en fil allerede ligger i hurtigbufferen. */
export function iBuffer(nokkel: string, navn: string): boolean {
  try {
    return fs.statSync(path.join(buffermappe(), nokkel, navn)).isFile();
  } catch {
    return false;
  }
}

/* ---------- Navn på eksporten ---------- */

/** «Årlig vekst (%)» blir «arlig-vekst». */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/**
 * Navnet på en eksport: «bnp.png», eller «bnp-arlig-vekst.png» når menyene har en annen verdi enn startverdien.
 */
export function eksportnavn(stamme: string, format: string, spes: unknown, verdier: Map<string, string | number | boolean | null>): string {
  const start = new Map<string, unknown>();
  if (spes && typeof spes === "object" && Array.isArray((spes as { params?: unknown }).params)) {
    for (const p of (spes as { params: { name?: unknown; value?: unknown }[] }).params) if (p && typeof p.name === "string") start.set(p.name, p.value);
  }
  const deler = menyparametre(spes)
    .filter((p) => verdier.has(p.name) && verdier.get(p.name) !== start.get(p.name))
    .map((p) => slug(String(verdier.get(p.name))))
    .filter(Boolean);
  return `${[stamme, ...deler].join("-")}.${format}`;
}

export { menytekst };
