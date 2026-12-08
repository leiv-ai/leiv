/*
 * Hva som står hvor under et svar. Ren TS, så testene kan bruke
 * den i Node.
 * - Høyst ett lysbildekort per svar, pptx før PDF. Et filkort i teksten vinner over filene fra turen.
 * - Filer-raden: filene fra turen, uten dem som alt står som bilde eller lysbildekort, ordnet med dokumenter først,
 *   så bilder, så kode og annet (nyeste først i hver gruppe). Fire vises, resten bak «Vis alle (n)».
 */
import { erFigurnavn, ordneFiler, visningFraNavn } from "../../../filvisning/filtyper";
import type { TurFil } from "../../../filvisning/typer";

/** Så mange filkort vises før «Vis alle (n)». */
export const KORT_FOR_VIS_ALLE = 4;

export type Lysbildevalg =
  /** Et filkort i teksten (strengen slik modellen skrev den) blir lysbildekortet. */
  | { kilde: "tekst"; streng: string }
  /** En fil fra turen blir lysbildekortet, over Filer-raden. */
  | { kilde: "filer"; fil: TurFil };

const visning = (sti: string) => visningFraNavn(sti.replace(/^<|>$/g, "").split(/[?#]/)[0]);

/** Velger lysbildekortet i et svar: først i teksten (pptx før PDF), ellers blant filene fra turen (pptx før PDF). */
export function velgLysbildekort(kortITeksten: readonly string[], filer: readonly TurFil[]): Lysbildevalg | undefined {
  for (const v of ["pptx", "pdf"] as const) {
    const streng = kortITeksten.find((s) => visning(s) === v);
    if (streng) return { kilde: "tekst", streng };
  }
  for (const v of ["pptx", "pdf"] as const) {
    const fil = filer.find((f) => visning(f.navn) === v);
    if (fil) return { kilde: "filer", fil };
  }
  return undefined;
}

/**
 * Filene i Filer-raden, i rekkefølge. `utelat` er stiene (relativ til arbeidsmappen) som alt vises i svaret. Vises en
 * figur som kort, står heller ikke søsknene med samme stamme i samme mappe der (`bnp.png` og `bnp.svg` ved siden av
 * `bnp.vl.json`).
 */
export function filerIRaden(filer: readonly TurFil[], utelat: ReadonlySet<string>): TurFil[] {
  const sosken = new Set<string>();
  for (const u of utelat) {
    if (!erFigurnavn(u)) continue;
    const stamme = u.replace(/\.vl\.json$/i, "");
    sosken.add(`${stamme}.png`);
    sosken.add(`${stamme}.svg`);
  }
  return ordneFiler(filer.filter((f) => !utelat.has(f.sti) && !sosken.has(f.sti)));
}

/* ---------- Figurer og HTML-sider ---------- */

/** Stien slik modellen skrev den, uten `<…>`, `./`, spørring og %-koder, med `/`. */
export function somSti(ra: string): string {
  let s = ra.trim().replace(/^<|>$/g, "").split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    // Løst %-tegn.
  }
  return s.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
}

/** «figur» for en `.vl.json`, «html» for en `.html` eller `.htm`, ellers undefined. Velger kortet i svaret. */
export function visningsart(ra: string): "figur" | "html" | undefined {
  const v = visningFraNavn(somSti(ra));
  return v === "figur" || v === "html" ? v : undefined;
}

/** Kortene i teksten som blir figurkort eller HTML-kort. De står ikke i Filer-raden. */
export function visningskort(kortITeksten: readonly string[]): string[] {
  return kortITeksten.filter((s) => visningsart(s) !== undefined);
}

/**
 * Figurkortet etter teksten: laget agenten en figur i turen uten å vise den (verken som bilde, lenke eller kort), står
 * kortet for den første slike figuren etter teksten, som lysbildekortet. Høyst ett per svar. `vistITeksten` er stiene
 * i teksten slik modellen skrev dem.
 */
export function velgFigurkort(vistITeksten: readonly string[], filer: readonly TurFil[]): TurFil | undefined {
  const vist = vistITeksten.map((s) => somSti(s).toLocaleLowerCase("nb"));
  // En absolutt sti i teksten («/Users/kari/BNP/figurer/bnp.vl.json») viser også filen.
  const erVist = (sti: string) => vist.some((v) => v === sti || v.endsWith(`/${sti}`));
  return filer.find((f) => erFigurnavn(f.navn) && !erVist(f.sti.toLocaleLowerCase("nb")));
}

/** Kortene som vises nå: fire, eller alle når listen er åpen. */
export function synligeKort<T>(filer: readonly T[], alle: boolean): T[] {
  return alle || filer.length <= KORT_FOR_VIS_ALLE ? [...filer] : filer.slice(0, KORT_FOR_VIS_ALLE);
}
