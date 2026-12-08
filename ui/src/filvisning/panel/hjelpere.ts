/*
 * Rene hjelpere for visningene i panelet «Filer». Uten React og DOM,
 * så testene kan bruke dem i Node.
 */
import { formaterStorrelse, formaterTall } from "../filtyper";
import type { Filfeilkode, Filinfo } from "../typer";

/** Teksten for en fil som ikke kan vises, i panelet og i «Alle filer». `undefined`: selve oppslaget mislyktes. */
export function filfeiltekst(kode: Filfeilkode | undefined): string {
  switch (kode) {
    case "finnes-ikke":
    case "ikke-fil":
      return "Finner ikke filen";
    case "sperret":
      return "Kan ikke vise denne filen";
    case "utenfor":
      return "Ligger utenfor arbeidsmappen";
    case "hardlenke":
      return "Filen har flere navn på disken (hardlenke), så Leiv viser den ikke";
    default:
      return "Kunne ikke vise filen";
  }
}

/* ---------- Grenser ---------- */
export const MAKS_LINJER = 10_000;
export const MAKS_FARGER_BYTES = 200 * 1024;
export const MAKS_RADER = 1000;
export const MAKS_TABELL_BYTES = 25 * 1024 * 1024;
const MAKS_BILDE_BYTES = 30 * 1024 * 1024;
const MAKS_BILDE_PIKSLER = 100_000_000;
const MAKS_PDF_BYTES = 200 * 1024 * 1024;
const MAKS_OFFICE_BYTES = 100 * 1024 * 1024;

/** Er filen for stor til å vises her? Bilder over 30 MB eller 100 megapiksler, PDF over 200 MB, Office over 100 MB. */
export function forStor(info: Pick<Filinfo, "visning" | "storrelse" | "bredde" | "hoyde">): boolean {
  if (info.visning === "bilde") return info.storrelse > MAKS_BILDE_BYTES || (info.bredde ?? 0) * (info.hoyde ?? 0) > MAKS_BILDE_PIKSLER;
  if (info.visning === "pdf") return info.storrelse > MAKS_PDF_BYTES;
  if (info.visning === "pptx" || info.visning === "docx") return info.storrelse > MAKS_OFFICE_BYTES;
  if (info.visning === "xlsx" || info.visning === "csv") return info.storrelse > MAKS_TABELL_BYTES;
  return false;
}

/** «For stor til å vises her (230 MB)». */
export const forStorTekst = (storrelse: number) => `For stor til å vises her (${formaterStorrelse(storrelse)})`;

/* ---------- Metalinjen i verktøylinjen ---------- */

/** «Brownsk bevegelse · 12 lysbilder · 1,4 MB», «48 linjer · 3 kB», «1600 × 1000 · 410 kB». Mappen først, når den finnes. */
export function metalinjePanel(info: Pick<Filinfo, "sti" | "storrelse">, saeregent?: string): string {
  const mappe = info.sti.split("/").slice(0, -1).join("/");
  return [mappe, saeregent, formaterStorrelse(info.storrelse)].filter(Boolean).join(" · ");
}

/** Filer som er tekst: «Kopier innhold» finnes. */
export const erTekstfil = (info: Pick<Filinfo, "visning">) => ["kode", "tekst", "markdown", "html", "csv"].includes(info.visning);

/* ---------- Kode og tekst ---------- */

/** Linjene i teksten (uten tom linje etter siste linjeskift). */
export function somLinjer(tekst: string): string[] {
  const linjer = tekst.split(/\r\n|\r|\n/);
  if (linjer.length > 1 && linjer[linjer.length - 1] === "") linjer.pop();
  return linjer;
}

/** Linjene som er endret mellom to versjoner: alt mellom felles begynnelse og felles slutt. Tom når over 200 er endret. */
export function endredeLinjer(gammel: readonly string[], ny: readonly string[]): Set<number> {
  let start = 0;
  while (start < gammel.length && start < ny.length && gammel[start] === ny[start]) start++;
  let slutt = 0;
  while (slutt < gammel.length - start && slutt < ny.length - start && gammel[gammel.length - 1 - slutt] === ny[ny.length - 1 - slutt]) slutt++;
  const ut = new Set<number>();
  const til = ny.length - slutt;
  if (til - start > 200) return ut;
  for (let i = start; i < til; i++) ut.add(i);
  return ut;
}

/* ---------- Tabeller ---------- */

/** «Viser 1 000 av 25 400 rader». Tom når alle vises. */
export function viserTekst(vist: number, totalt: number): string {
  return totalt > vist ? `Viser ${formaterTall(vist)} av ${formaterTall(totalt)} rader` : "";
}

/** Tallet i en celle («1 234,5», «-3.2», «12 %»), eller null når det ikke er et tall. */
export function somTall(tekst: string): number | null {
  const t = tekst.trim().replace(/[\s  ]/g, "").replace(/%$/, "");
  if (!/^[-+−]?(\d+([.,]\d+)?|[.,]\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t.replace("−", "-").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Sorterer radene etter en kolonne: tall som tall, ellers tekst (norsk rekkefølge). Tomme celler sist. */
export function sorterRader(rader: string[][], kolonne: number, synkende: boolean): string[][] {
  const tekst = new Intl.Collator("nb", { numeric: true, sensitivity: "base" });
  return [...rader].sort((a, b) => {
    const x = a[kolonne] ?? "";
    const y = b[kolonne] ?? "";
    if (!x.trim() !== !y.trim()) return x.trim() ? -1 : 1;
    const nx = somTall(x);
    const ny = somTall(y);
    const r = nx !== null && ny !== null ? nx - ny : tekst.compare(x, y);
    return synkende ? -r : r;
  });
}

/** Excel: teksten i en celle slik den vises. Tall uten format med norsk format, ellers den formaterte teksten. */
export interface Excelcelle {
  t?: string;
  v?: unknown;
  w?: string;
  f?: string;
  z?: string | number;
}
const norsk = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 10 });
export function celletekst(c: Excelcelle | undefined): { tekst: string; tall?: boolean; formel?: boolean } | undefined {
  if (!c) return undefined;
  const harVerdi = c.v !== undefined && c.v !== null && c.t !== "z";
  if (!harVerdi) return c.f ? { tekst: `=${c.f}`, formel: true } : undefined;
  if (c.t === "n") {
    const utenFormat = !c.z || c.z === "General";
    return { tekst: utenFormat ? norsk.format(Number(c.v)) : c.w ?? norsk.format(Number(c.v)), tall: true };
  }
  if (c.t === "b") return { tekst: c.w ?? (c.v ? "SANN" : "USANN") };
  return { tekst: c.w ?? String(c.v) };
}

/* ---------- Lysbildekortet ---------- */

/** Høyst så mange miniatyrer i stripen, så «+5». */
export const MAKS_MINIATYRER = 7;

/** Miniatyrene som står i stripen, og hvor mange som er igjen. */
export function stripe(antall: number): { vist: number[]; flere: number } {
  const vist = Array.from({ length: Math.min(Math.max(0, antall), MAKS_MINIATYRER) }, (_, i) => i + 1);
  return { vist, flere: Math.max(0, antall - MAKS_MINIATYRER) };
}

/* ---------- Word ---------- */

/** Lenker som får beholde `href` etter gjengivelsen: http, https, mailto og #. */
export const tryggLenke = (href: string) => /^(https?:|mailto:|#)/i.test(href.trim());
