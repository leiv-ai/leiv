/**
 * Typene for filvisningen: filer i samtalen og panelet «Filer».
 *
 * ui/src/filvisning/typer.ts er en kopi (grensesnittet kompileres for seg). test/filvisning-typer.test.ts sjekker at
 * filene er like fra linjen «Felles typer» og ut. Endres begge steder. Typer bare serveren trenger, står over den linjen.
 */

/* ---- Felles typer ---- */
export type Visning = "bilde" | "pdf" | "pptx" | "docx" | "xlsx" | "csv" | "markdown" | "html" | "figur" | "kode" | "tekst" | "annet";
/** «hardlenke»: en vanlig fil med flere navn på disken. Den kan være en fil utenfor arbeidsmappen, så Leiv viser den ikke. */
export type Filfeilkode = "utenfor" | "sperret" | "finnes-ikke" | "ikke-fil" | "ugyldig" | "hardlenke";

export interface Filinfo {
  /** Relativ til roten, med «/». */
  sti: string;
  /** Hvilken rot filen ligger i: de første 16 hex-tegnene av sha256(ekte sti til roten). */
  rot: string;
  /** true når roten er gjeldende arbeidsmappe. */
  gjeldende: boolean;
  navn: string;
  storrelse: number;
  /** ISO. */
  endret: string;
  /** Samme som ETag, uten anførselstegn: base36 av ino, mtimeMs og størrelse. */
  versjon: string;
  mime: string;
  visning: Visning;
  /** highlight.js-språket for «kode» (python, latex, typescript …). */
  sprak?: string;
  /** Bilder: lest fra filhodet (PNG, JPEG, GIF, WebP, SVG med width/height eller viewBox). */
  bredde?: number;
  hoyde?: number;
  /** /api/fil/<signatur>/<navn>?v=<versjon> */
  url: string;
  /** Samme som url, med &last-ned=1. */
  nedlasting: string;
  /** Millisekunder siden 1970. */
  utloper: number;
  /** Filtypen står på listen for «Åpne». */
  kanApnes: boolean;
  /** Bare «figur» og «html»: stien på visningstjeneren, /vis/figur/<signatur>/<navn> eller /vis/html/<signatur>/<navn>. */
  vis?: string;
}
export interface Filfeil {
  feil: Filfeilkode;
}
export interface Oppslagssvar {
  /** Nøkkelen er strengen slik grensesnittet sendte den. */
  filer: Record<string, Filinfo | Filfeil>;
}

/** En fil som ble laget eller endret i en tur. */
export interface TurFil {
  sti: string;
  navn: string;
  storrelse: number;
  endret: string;
  status: "ny" | "endret";
}

export interface Sidebilde {
  url: string;
  bredde: number;
  hoyde: number;
}
export interface Forhandsvisning {
  /** «libreoffice»: konvertert Office-fil. «pdf»: PDF-filen selv. */
  kilde: "libreoffice" | "pdf";
  sider: number;
  /** PDF-en LibreOffice laget (for «Sidevisning» og som reserve). Mangler når kilden er en PDF (bruk Filinfo.url). */
  pdf?: { url: string; nedlasting: string };
  /** Én plass per side. null når siden ikke er rastrert (ikke bedt om, over grensen, eller rastrering mangler). 1280 px brede. */
  bilder: (Sidebilde | null)[];
  /** Samme, 240 px brede. */
  miniatyrer: (Sidebilde | null)[];
  utloper: number;
}
export type Forhandsvisningsfeil = Filfeilkode | "ingen-konverterer" | "for-stor" | "opptatt" | "kunne-ikke";
export type Forhandsvisningshendelse =
  | { type: "fremdrift"; ferdig: number; av: number }
  | { type: "klar"; forhandsvisning: Forhandsvisning }
  | { type: "feil"; kode: Forhandsvisningsfeil; melding: string };

export interface Lysbildetekst {
  nr: number;
  tittel: string;
  punkter: string[];
  notater: string;
}
export interface Disposisjon {
  lysbilder: Lysbildetekst[];
}
export interface Mappeinnhold {
  sti: string;
  mapper: { navn: string; sti: string }[];
  filer: { navn: string; sti: string; storrelse: number; endret: string }[];
}
export interface Filvisningsstatus {
  libreoffice: boolean;
  rastrering: boolean;
  /** Visningstjeneren. null: den kjører ikke, og figurer vises som stillbilde og HTML som kilde. */
  visning: { port: number; verter: string[] } | null;
  /** Tegning og tabeller i barneprosessen virker («figur-barn --sjekk»). */
  figurer: boolean;
}
export type Apnehandling = "apne" | "vis-i-mappe";

/* Figurer og tabeller. */
export type Kolonnetype = "tall" | "arstall" | "dato" | "tekst" | "tom";
export interface Kolonnesammendrag {
  navn: string;
  type: Kolonnetype;
  antall: number;
  tomme: number;
  sum?: number;
  snitt?: number;
  median?: number;
  /** Tall, eller dato som «2025-12-31». */
  min?: number | string;
  maks?: number | string;
  unike?: number;
}
export interface Tabellsammendrag {
  sti: string;
  ark?: string;
  arknavn?: string[];
  /** Alle radene i filen (uten overskriften). */
  rader: number;
  /** Radene som passet filteret, når filteret er gitt. Sammendraget gjelder dem. */
  passer?: number;
  overskrifter: string[];
  kolonner: Kolonnesammendrag[];
  /** Høyst 1 000 rader som tekst slik de står i filen, når `medRader` er satt. */
  utdrag?: string[][];
  skilletegn?: ";" | "," | "\t" | "|";
  desimaltegn?: "," | ".";
  merknader: string[];
}
export type Figurtype = "linje" | "stolpe" | "liggende_stolpe" | "punkt" | "areal" | "kake" | "histogram";
export type Sammendragstype = "sum" | "snitt" | "median" | "antall" | "min" | "maks";
export interface EnkelFigur {
  type: Figurtype;
  x?: string;
  y?: string;
  farge?: string;
  sammendrag?: Sammendragstype;
  meny?: string;
}
export type Parameterverdier = Record<string, string | number | boolean | null>;
export type Eksportformat = "png" | "svg" | "csv";
export interface Figurforhandsvisning {
  vis: string;
  rader: number;
  advarsler: string[];
}
export interface Figurlagring {
  filer: string[];
  vis: string;
  advarsler: string[];
}
export interface Eksportsvar {
  url: string;
  nedlasting: string;
  navn: string;
}
