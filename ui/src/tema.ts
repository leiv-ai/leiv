import { useSyncExternalStore } from "react";

/*
 * Temaet Leiv vises i: `data-tema` på <html> («lys» eller «mork»), ellers systemets valg. Én felles lytter for alle
 * komponentene som bruker useVistTema (for eksempel bildene i Lær), uansett hvor mange de er.
 */

export type VistTema = "lys" | "mork";

/** Temaet som vises nå. Uten dokument (tester og forhåndsvisning på serveren) er det lyst. */
export function vistTema(): VistTema {
  if (typeof document === "undefined") return "lys";
  const satt = document.documentElement.dataset.tema;
  if (satt === "lys" || satt === "mork") return satt;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "mork" : "lys";
}

const lyttere = new Set<() => void>();
let stopp: (() => void) | null = null;

function abonner(lytter: () => void): () => void {
  lyttere.add(lytter);
  if (!stopp && typeof document !== "undefined") {
    const varsle = () => lyttere.forEach((l) => l());
    const mo = typeof MutationObserver === "function" ? new MutationObserver(varsle) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    const mq = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
    mq?.addEventListener?.("change", varsle);
    stopp = () => {
      mo?.disconnect();
      mq?.removeEventListener?.("change", varsle);
    };
  }
  return () => {
    lyttere.delete(lytter);
    if (lyttere.size === 0 && stopp) {
      stopp();
      stopp = null;
    }
  };
}

/** Følger temaet: endres når brukeren bytter i Innstillinger eller systemet bytter mellom lyst og mørkt. */
export function useVistTema(): VistTema {
  return useSyncExternalStore(abonner, vistTema, () => "lys");
}
