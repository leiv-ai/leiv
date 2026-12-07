/*
 * Når en HTML-side i svaret og i panelet kjøres, og tekstene i HTML-kortet. Ren TS
 * uten React og DOM, så testene kan bruke den i Node. HtmlKort.tsx bruker den.
 */
import type { Filinfo, TurFil } from "../../../filvisning/typer";

/** HTML-sider over 2 MB kjøres ikke (visningstjeneren sier det samme). */
export const MAKS_HTML_BYTES = 2 * 1024 * 1024;

export const HTMLTEKST = {
  vis: "Vis",
  kilde: "Kilde",
  visTittel: "Kjøres uten nett og uten tilgang til Leiv",
  utenNett: "Uten nett",
  utenNettTittel: "Siden er laget av agenten og kjøres isolert: uten nett og uten tilgang til Leiv eller filene dine.",
  bareIAppen: "Bare i appen",
  bareIAppenTittel: "Leiv kjører HTML-sider bare i skrivebordsappen, der alt nett er stengt for siden.",
  lagreBilde: "Lagre bilde",
} as const;

export type Htmlvalg = "vis" | "kilde";

/**
 * Skal HTML-siden kjøres? Utenfor appen aldri. Har brukeren valgt for denne filen og versjonen, gjelder det.
 * Står filen i `TurFil` på et svar i samtalen, med samme størrelse og endringstid som nå, kjøres den. Ellers «Kilde».
 */
export function skalKjores(
  info: Pick<Filinfo, "sti" | "storrelse" | "endret" | "gjeldende">,
  turfiler: readonly Pick<TurFil, "sti" | "storrelse" | "endret">[],
  iAppen: boolean,
  valgt: Htmlvalg | null,
): Htmlvalg {
  if (!iAppen) return "kilde";
  if (valgt) return valgt;
  const tid = Date.parse(info.endret);
  const fraAgenten =
    info.gjeldende &&
    !Number.isNaN(tid) &&
    turfiler.some((f) => f.sti === info.sti && f.storrelse === info.storrelse && Date.parse(f.endret) === tid);
  return fraAgenten ? "vis" : "kilde";
}

/** Nøkkelen for valget i localStorage: per samtale, rot, sti og versjon, så en endret fil starter på nytt. */
export const valgnokkel = (oktId: string, info: Pick<Filinfo, "rot" | "sti" | "versjon">) => `leiv-html-vis:${oktId}:${info.rot}:${info.sti}:${info.versjon}`;

export function lesValg(oktId: string | undefined, info: Pick<Filinfo, "rot" | "sti" | "versjon">): Htmlvalg | null {
  if (!oktId) return null;
  try {
    const v = localStorage.getItem(valgnokkel(oktId, info));
    return v === "vis" || v === "kilde" ? v : null;
  } catch {
    return null;
  }
}

export function lagreValg(oktId: string | undefined, info: Pick<Filinfo, "rot" | "sti" | "versjon">, v: Htmlvalg): void {
  if (!oktId) return;
  try {
    localStorage.setItem(valgnokkel(oktId, info), v);
  } catch {
    // Privat modus: valget gjelder til siden lastes på nytt.
  }
}

