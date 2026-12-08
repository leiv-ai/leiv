/**
 * Filtyper for filvisningen: hvilken visning en filendelse får, språket for syntaksfarger, typen filen har, typen
 * filruta sender den med, og om filen kan åpnes i standardprogrammet.
 *
 * Listene er faste. En ukjent endelse gir visningen «annet», typen application/octet-stream og ingen «Åpne».
 */
import path from "node:path";
import type { Visning } from "./typer.js";

/** Visningen etter endelsen (uten punktum, små bokstaver). */
const VISNINGER: Record<Exclude<Visning, "annet">, string[]> = {
  bilde: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"],
  pdf: ["pdf"],
  pptx: ["pptx", "ppt", "odp"],
  docx: ["docx", "doc", "odt", "rtf"],
  xlsx: ["xlsx", "xlsm", "xls", "ods"],
  csv: ["csv", "tsv"],
  markdown: ["md", "markdown"],
  html: ["html", "htm"],
  // Figurer har den doble endelsen .vl.json, se `visningFor`.
  figur: [],
  kode: [
    "py", "r", "jl", "m", "ipynb", "js", "mjs", "cjs", "ts", "tsx", "jsx", "json", "yaml", "yml", "toml", "ini", "cfg",
    "sh", "bash", "zsh", "ps1", "sql", "css", "scss", "xml", "tex", "bib", "sty", "cls",
  ],
  tekst: ["txt", "log", "out"],
};

const VISNING_ETTER_ENDELSE = new Map<string, Visning>(
  Object.entries(VISNINGER).flatMap(([visning, endelser]) => endelser.map((e) => [e, visning as Visning] as const)),
);

/** highlight.js-språket for kode (og for kilden til HTML og Markdown). */
const SPRAK: Record<string, string> = {
  py: "python",
  r: "r",
  jl: "julia",
  m: "matlab",
  ipynb: "json",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  cfg: "ini",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  sql: "sql",
  css: "css",
  scss: "scss",
  xml: "xml",
  tex: "latex",
  bib: "latex",
  sty: "latex",
  cls: "latex",
  html: "xml",
  htm: "xml",
  md: "markdown",
  markdown: "markdown",
};

/** Typen filen egentlig har (Filinfo.mime). Filruta sender noen av dem som tekst, se `innholdstype`. */
const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppt: "application/vnd.ms-powerpoint",
  odp: "application/vnd.oasis.opendocument.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  odt: "application/vnd.oasis.opendocument.text",
  rtf: "application/rtf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xls: "application/vnd.ms-excel",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  htm: "text/html",
  json: "application/json",
  ipynb: "application/x-ipynb+json",
  xml: "application/xml",
  tex: "application/x-tex",
  heic: "image/heic",
  tif: "image/tiff",
  tiff: "image/tiff",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  mov: "video/quicktime",
  zip: "application/zip",
};

/**
 * Filtypene som «Åpne» (standardprogrammet) gjelder for. Samme liste som `kanApnes` i app/regler.ts, og testen sjekker
 * at de er like. Ikke skript og programmer (py, sh, command, exe …), og ikke Office med makroer (docm, xlsm, pptm …):
 * da kunne en fil agenten har laget, kjøre kode når brukeren trykker «Åpne». De får bare «Vis i Finder».
 *
 * Heller ikke de gamle binærformatene doc, xls, ppt og rtf: de kan ha makroer og innebygde objekter (OLE). En fil agenten
 * har laget på maskinen, mangler merket «lastet ned fra nettet», så Office åpner den uten beskyttet visning. De kan
 * fortsatt forhåndsvises i Leiv.
 *
 * Heller ikke nettsider og SVG (html, htm, svg): standardprogrammet er nettleseren, og der kjører siden med fullt nett,
 * uten Leivs isolerte visning. De vises i Leiv og får «Vis i Finder».
 */
export const KAN_APNES: readonly string[] = [
  "pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "txt", "md", "csv", "tsv",
  "png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "mp3", "wav", "m4a", "mp4", "mov",
  "tex", "bib",
];
const KAN_APNES_SETT = new Set(KAN_APNES);

/** Endelsen uten punktum, med små bokstaver («Rapport.PDF» gir «pdf»). */
export function endelse(navn: string): string {
  return path.extname(navn).slice(1).toLowerCase();
}

/** true for en interaktiv figur fra `lag_figur` («bnp.vl.json», uansett store og små bokstaver). */
export function erFigurfil(navn: string): boolean {
  return /\.vl\.json$/i.test(navn);
}

export function visningFor(navn: string): Visning {
  if (erFigurfil(navn)) return "figur";
  return VISNING_ETTER_ENDELSE.get(endelse(navn)) ?? "annet";
}

export function sprakFor(navn: string): string | undefined {
  return SPRAK[endelse(navn)];
}

export function mimeFor(navn: string): string {
  const e = endelse(navn);
  if (MIME[e]) return MIME[e];
  const v = visningFor(navn);
  return v === "kode" || v === "tekst" ? "text/plain" : "application/octet-stream";
}

export function kanApnes(navn: string): boolean {
  return KAN_APNES_SETT.has(endelse(navn));
}

/**
 * Content-Type i filruta. Bilder, PDF og Office med sin egen type. Kode, tekst, Markdown, CSV og HTML som
 * text/plain (HTML vises aldri som side fra Leivs opprinnelse). SVG som image/svg+xml bare når nettleseren henter den som
 * bilde (`Sec-Fetch-Dest: image`, der skript aldri kjører), ellers som tekst. Ukjent: application/octet-stream.
 */
export function innholdstype(navn: string, dest: string | undefined): string {
  const v = visningFor(navn);
  const e = endelse(navn);
  if (e === "svg") return dest === "image" ? "image/svg+xml" : "text/plain; charset=utf-8";
  if (v === "kode" || v === "tekst" || v === "markdown" || v === "csv" || v === "html" || v === "figur") return "text/plain; charset=utf-8";
  if (v === "annet") {
    // Lyd og video kan spilles av i <audio> og <video> (media-src 'self'). Resten lastes bare ned.
    return /^(audio|video)\//.test(MIME[e] ?? "") ? MIME[e]! : "application/octet-stream";
  }
  return MIME[e] ?? "application/octet-stream";
}

/** Office-filer LibreOffice gjør om til PDF. */
export const OFFICE_LYSBILDER = new Set(["pptx", "ppt", "odp"]);
export const OFFICE_DOKUMENTER = new Set(["docx", "doc", "odt", "rtf"]);
