/*
 * Filtyper i grensesnittet: typenavn, metalinje, rekkefølge og
 * ikonklasse. Felles for samtalen (filkort, fil-lenker, Filer-raden) og panelet «Filer». Ren TS uten React og DOM, så
 * testene kan bruke den i Node.
 *
 * `visningFraNavn` følger den faste listen serveren bruker. Serverens `Filinfo.visning` gjelder når den finnes;
 * denne brukes før oppslaget har svart, og for å velge lysbildekort.
 */
import { medSynligeTegn } from "../usynligetegn";
import type { Visning } from "./typer";

/** Endelsen med små bokstaver, uten punktum («pptx»). Tom når navnet ikke har noen. */
export function endelse(navn: string): string {
  const siste = navn.split(/[\\/]/).pop() ?? navn;
  const i = siste.lastIndexOf(".");
  return i > 0 ? siste.slice(i + 1).toLowerCase() : "";
}

/** Siste ledd i en sti («fig.png» for «figurer/fig.png»). */
export function filnavn(sti: string): string {
  const ledd = sti.split(/[\\/]/).filter(Boolean);
  return ledd[ledd.length - 1] ?? sti;
}

/**
 * Et filnavn eller en sti slik Leiv viser den: tegn som ikke synes eller snur skriveretningen (som U+202E), står som
 * ⟨U+202E⟩, så endelsen alltid vises slik den er. Brukes i all tekst, `title` og `aria-label` med filnavn, aldri til
 * oppslag eller nedlasting.
 */
export const visningsnavn = (navn: string): string => medSynligeTegn(navn);

const VISNINGER: Record<Exclude<Visning, "annet">, string[]> = {
  bilde: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"],
  pdf: ["pdf"],
  pptx: ["pptx", "ppt", "odp"],
  docx: ["docx", "doc", "odt", "rtf"],
  xlsx: ["xlsx", "xlsm", "xls", "ods"],
  csv: ["csv", "tsv"],
  markdown: ["md", "markdown"],
  html: ["html", "htm"],
  // Figurer har den doble endelsen .vl.json, se `visningFraNavn`.
  figur: [],
  kode: ["py", "r", "jl", "m", "ipynb", "js", "mjs", "cjs", "ts", "tsx", "jsx", "json", "yaml", "yml", "toml", "ini", "cfg", "sh", "bash", "zsh", "ps1", "sql", "css", "scss", "xml", "tex", "bib", "sty", "cls"],
  tekst: ["txt", "log", "out"],
};
const VISNING_FOR = new Map<string, Visning>(Object.entries(VISNINGER).flatMap(([v, liste]) => liste.map((e) => [e, v as Visning] as const)));

/** En interaktiv figur fra `lag_figur`: navnet slutter på `.vl.json`, uansett store og små bokstaver. */
export function erFigurnavn(navn: string): boolean {
  return /\.vl\.json$/i.test(navn.split(/[\\/]/).pop() ?? navn);
}

/** Visningen etter filendelsen, som serveren. `.vl.json` er «figur». */
export function visningFraNavn(navn: string): Visning {
  if (erFigurnavn(navn)) return "figur";
  return VISNING_FOR.get(endelse(navn)) ?? "annet";
}

/* ---------- Typenavn ---------- */
const TYPENAVN: [string, string[]][] = [
  ["PowerPoint", VISNINGER.pptx],
  ["Word", VISNINGER.docx],
  ["Excel", VISNINGER.xlsx],
  ["PDF", ["pdf"]],
  ["Bilde", [...VISNINGER.bilde, "tif", "tiff", "heic"]],
  ["CSV", VISNINGER.csv],
  ["Markdown", VISNINGER.markdown],
  ["LaTeX", ["tex", "bib", "sty", "cls"]],
  ["Python", ["py"]],
  ["R", ["r"]],
  ["JavaScript", ["js", "mjs", "cjs", "jsx"]],
  ["TypeScript", ["ts", "tsx"]],
  ["HTML", VISNINGER.html],
  ["Tekst", VISNINGER.tekst],
];
const TYPENAVN_FOR = new Map<string, string>(TYPENAVN.flatMap(([navn, liste]) => liste.map((e) => [e, navn] as const)));

/** «PowerPoint», «Word», «Excel», «PDF», «Bilde», «CSV», «Markdown», «LaTeX», «Python», «R», «JavaScript», «TypeScript», «HTML», «Tekst», «Figur», «Kode» eller «Fil». */
export function typenavn(navn: string): string {
  if (erFigurnavn(navn)) return "Figur";
  const e = endelse(navn);
  return TYPENAVN_FOR.get(e) ?? (VISNING_FOR.get(e) === "kode" ? "Kode" : "Fil");
}

/* ---------- Ikon (.filtype i grunn.css og svar.css) ---------- */
export interface Filikon {
  /** Klassen ved siden av `.filtype`: pptx, docx, xlsx, csv, pdf, md, txt, py, tex, bilde, kode eller annet. */
  klasse: string;
  /** Kort tekst i ikonet: «PPT», «PY», «PNG» … */
  kort: string;
}

const IKONKLASSE: Record<string, string> = {
  PowerPoint: "pptx",
  Word: "docx",
  Excel: "xlsx",
  CSV: "csv",
  PDF: "pdf",
  Markdown: "md",
  Tekst: "txt",
  Python: "py",
  LaTeX: "tex",
  Bilde: "bilde",
  R: "kode",
  JavaScript: "kode",
  TypeScript: "kode",
  HTML: "kode",
  Kode: "kode",
  Figur: "figur",
};
const KORT: Record<string, string> = { pptx: "PPT", ppt: "PPT", odp: "ODP", docx: "DOC", doc: "DOC", xlsx: "XLS", xlsm: "XLS", xls: "XLS", jpeg: "JPG", markdown: "MD", yaml: "YML", html: "HTML" };

export function ikonklasse(navn: string): Filikon {
  // Figurer har et tegnet ikon (en linje i et diagram, svar.css og filvisning.css), ikke tekst.
  if (erFigurnavn(navn)) return { klasse: "figur", kort: "" };
  const e = endelse(navn);
  const klasse = IKONKLASSE[typenavn(navn)] ?? "annet";
  const kort = KORT[e] ?? (e.slice(0, 4).toUpperCase() || "FIL");
  return { klasse, kort };
}

/* ---------- Størrelse og tall ---------- */

/** «512 B», «3 kB», «1,4 MB», «48 MB», «1,2 GB». Én desimal under 10, ellers hele tall. */
export function formaterStorrelse(b: number): string {
  if (!Number.isFinite(b) || b < 0) return "";
  if (b < 1024) return `${Math.round(b)} B`;
  const enheter = ["kB", "MB", "GB", "TB"];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < enheter.length - 1) {
    v /= 1024;
    i++;
  }
  if (i === 0) return `${Math.max(1, Math.round(v))} kB`;
  const tekst = v < 10 ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v));
  return `${tekst.replace(".", ",")} ${enheter[i]}`;
}

/** «1 000», «25 400»: tusenskille med mellomrom (som `Intl.NumberFormat("nb-NO")`, men med vanlig mellomrom). */
export function formaterTall(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** «12 lysbilder», «1 lysbilde», «8 sider», «1 side», «3 ark». Tom for andre visninger. */
export function antallTekst(visning: Visning, n: number): string {
  if (visning === "pptx") return `${formaterTall(n)} ${n === 1 ? "lysbilde" : "lysbilder"}`;
  if (visning === "pdf" || visning === "docx") return `${formaterTall(n)} ${n === 1 ? "side" : "sider"}`;
  if (visning === "xlsx") return `${formaterTall(n)} ark`;
  return "";
}

/* ---------- Metalinjen på filkort ---------- */
export interface Metavalg {
  navn: string;
  storrelse?: number;
  visning?: Visning;
  bredde?: number;
  hoyde?: number;
  /** Lysbilder, sider eller ark, når det er kjent. */
  antall?: number;
  status?: "ny" | "endret";
  slettet?: boolean;
}

/**
 * «Python · 3 kB · Ny», «Bilde · 1600 × 1000 · Ny», «PowerPoint · 12 lysbilder · 1,4 MB · Endret», «PDF · 8 sider ·
 * 230 kB», «Slettet». Bilder med kjente mål viser målene i stedet for størrelsen.
 */
export function metalinje(m: Metavalg): string {
  if (m.slettet) return "Slettet";
  const visning = m.visning ?? visningFraNavn(m.navn);
  const deler = [typenavn(m.navn)];
  if (visning === "bilde" && m.bredde && m.hoyde) deler.push(`${m.bredde} × ${m.hoyde}`);
  else {
    if (m.antall !== undefined && m.antall > 0) {
      const a = antallTekst(visning, m.antall);
      if (a) deler.push(a);
    }
    if (m.storrelse !== undefined) deler.push(formaterStorrelse(m.storrelse));
  }
  if (m.status) deler.push(m.status === "ny" ? "Ny" : "Endret");
  return deler.filter(Boolean).join(" · ");
}

/* ---------- Rekkefølge i Filer-raden ---------- */

/** 0: dokumenter (pptx, docx, pdf, xlsx). 1: bilder. 2: kode og annet. */
export function gruppe(navn: string): 0 | 1 | 2 {
  const v = visningFraNavn(navn);
  if (v === "pptx" || v === "docx" || v === "pdf" || v === "xlsx") return 0;
  if (v === "bilde") return 1;
  return 2;
}

/** Dokumenter først, så bilder, så kode og annet. Nyeste først i hver gruppe, og så navnet. Endrer ikke listen. */
export function ordneFiler<T extends { navn: string; endret: string }>(filer: readonly T[]): T[] {
  const tid = (t: T) => {
    const ms = Date.parse(t.endret);
    return Number.isNaN(ms) ? 0 : ms;
  };
  return [...filer].sort((a, b) => gruppe(a.navn) - gruppe(b.navn) || tid(b) - tid(a) || a.navn.localeCompare(b.navn, "nb"));
}
