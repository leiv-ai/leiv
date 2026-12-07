/* Merket på en ferdighet på siden Ferdigheter. Ren TS, så testene kan bruke det. */
import type { Ferdighet } from "./api";

/**
 * Hvor ferdigheten kommer fra, når den ikke er en av Leivs egne: «Egen» (~/.leiv/ferdigheter, laget av deg) eller
 * «Arbeidsmappe» (.leiv/ferdigheter i arbeidsmappen, kanskje laget av andre). Leivs egne ferdigheter får ikke merke.
 */
export function ferdighetsmerke(f: Pick<Ferdighet, "egen" | "kilde">): { tekst: string; forklaring: string } | null {
  const kilde = f.kilde ?? (f.egen ? "egen" : "innebygd");
  if (kilde === "egen") return { tekst: "Egen", forklaring: "Laget av deg, i ~/.leiv/ferdigheter" };
  if (kilde === "prosjekt") return { tekst: "Arbeidsmappe", forklaring: "Fra .leiv/ferdigheter i arbeidsmappen" };
  return null;
}
