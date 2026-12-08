/*
 * Valgene i «Lag figur»: figurtypene, «Slå sammen», standardvalgene og enkel form
 * for serveren. Ren TS uten React og DOM, så testene kan bruke den i Node. FigurBygger.tsx bruker den.
 */
import type { EnkelFigur, Figurtype, Kolonnesammendrag } from "../typer";

export const BYGGERTEKST = {
  tittel: "Lag figur",
  figurtype: "Figurtype",
  x: "X",
  y: "Y",
  farge: "Farge",
  slaSammen: "Slå sammen",
  ingen: "Ingen",
  lagre: "Lagre figur",
  lagret: "Lagret",
  sporLeiv: "Spør Leiv",
} as const;

export const FIGURTYPER: readonly [Figurtype, string][] = [
  ["stolpe", "Stolper"],
  ["liggende_stolpe", "Liggende stolper"],
  ["linje", "Linje"],
  ["punkt", "Punkter"],
  ["areal", "Areal"],
];

export type Slasammen = "" | "sum" | "snitt" | "antall";
export const SLA_SAMMEN: readonly [Slasammen, string][] = [
  ["", "Ingen"],
  ["sum", "Sum"],
  ["snitt", "Snitt"],
  ["antall", "Antall"],
];

export interface Byggervalg {
  type: Figurtype;
  x: string;
  y: string;
  farge: string;
  sammendrag: Slasammen;
}

/**
 * Standardvalgene: første tekst- eller årstallskolonne som X, første tallkolonne som Y, og «Snitt» når en x-verdi har
 * flere rader (tekstkolonner med færre unike verdier enn rader). Linje når X er årstall eller dato, ellers stolper.
 */
export function standardvalg(kolonner: readonly Kolonnesammendrag[]): Byggervalg {
  const x = kolonner.find((k) => k.type === "tekst" || k.type === "arstall") ?? kolonner[0];
  const y = kolonner.find((k) => k.type === "tall" && k !== x);
  const flere = x?.type === "tekst" && x.unike !== undefined && x.unike < x.antall;
  return {
    type: x && (x.type === "arstall" || x.type === "dato") ? "linje" : "stolpe",
    x: x?.navn ?? "",
    y: y?.navn ?? "",
    farge: "",
    sammendrag: flere ? "snitt" : y ? "" : "antall",
  };
}

/** Valgene som enkel form for serveren (som `lag_figur`). */
export function enkelFra(v: Byggervalg): EnkelFigur {
  return {
    type: v.type,
    x: v.x || undefined,
    ...(v.sammendrag !== "antall" && v.y ? { y: v.y } : {}),
    ...(v.farge ? { farge: v.farge } : {}),
    ...(v.sammendrag ? { sammendrag: v.sammendrag } : {}),
  };
}

/** Tittelen på en figur brukeren lager selv: «Fravær etter avdeling», «Antall etter kvartal». */
export function figurtittel(v: Byggervalg): string {
  const y = v.sammendrag === "antall" || !v.y ? "Antall" : v.y;
  return `${y.charAt(0).toLocaleUpperCase("nb")}${y.slice(1)} etter ${v.x}`;
}

/** Kan figuren tegnes med valgene? X trengs alltid, og Y med mindre radene telles. */
export const kanTegnes = (v: Byggervalg) => Boolean(v.x && (v.y || v.sammendrag === "antall"));

