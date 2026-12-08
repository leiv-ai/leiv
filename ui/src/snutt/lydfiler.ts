/* =====================================================================
   Musikken til filmene: én lydfil per film i ui/src/snutt/lyd/<id>.webm (Opus), laget av scripts/snutt-musikk.py.
   Vite gir hver fil en egen adresse i bygget (dist/ui/assets/…). Her står bare adressene: ingen fil lastes før
   brukeren trykker ▶ (lydspor.ts henter den da).
   ===================================================================== */

let filer: Record<string, string> = {};
try {
  filer = import.meta.glob("./lyd/*.webm", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
} catch {
  /* utenfor Vite (testene i Node): ingen musikk */
}

/** Adressen til musikken for filmen, eller null når filmen ikke har musikk (da spilles bare effektene). */
export function musikkFor(id: string): string | null {
  return filer[`./lyd/${id}.webm`] ?? null;
}
