/* Statusen til en nøkkelrad i Innstillinger › Kontoer (Kontoer.tsx). Ren logikk uten React, så testene kan lese den. */
import type { Tilbyder } from "../modellkatalog";

/**
 * Tekst og prikk for en nøkkelrad. En nøkkel fra miljøet (for eksempel ANTHROPIC_API_KEY) vises nøytralt som
 * «Fra ANTHROPIC_API_KEY», uten grønn eller rød prikk, til den er testet. Leiv tester den bare når brukeren trykker
 * Test eller velger tilbyderen. Kunne ikke testen kjøres, står «Kunne ikke teste ANTHROPIC_API_KEY nå».
 */
export function nokkelstatus(t: Pick<Tilbyder, "nokkel" | "miljovariabel" | "merknad"> | undefined, katalogfeil: string): { tekst: string; prikk: "ok" | "av" | "rod" } {
  if (!t) return katalogfeil ? { tekst: "Kunne ikke sjekke", prikk: "av" } : { tekst: "Sjekker …", prikk: "av" };
  if (!t.nokkel) return { tekst: "Ikke satt opp", prikk: "av" };
  if (t.nokkel.kilde === "miljo") {
    const variabel = t.nokkel.miljovariabel ?? t.miljovariabel;
    if (t.nokkel.godtatt === false) return { tekst: variabel ? `Nøkkelen i ${variabel} ble avvist` : "Nøkkelen fra miljøet ble avvist", prikk: "rod" };
    // Testen kunne ikke kjøres (ingen kontakt): si det på raden, ellers ser det ut som ingenting skjedde.
    if (t.nokkel.godtatt === undefined && t.merknad)
      return { tekst: /kunne ikke teste/i.test(t.merknad) ? `Kunne ikke teste ${variabel ?? "nøkkelen"} nå` : t.merknad, prikk: "av" };
    return { tekst: `Fra ${variabel ?? "miljøet"}`, prikk: t.nokkel.godtatt === true ? "ok" : "av" };
  }
  if (t.nokkel.godtatt === false) return { tekst: "Nøkkelen ble avvist", prikk: "rod" };
  return { tekst: t.merknad ?? "Nøkkel lagret", prikk: "ok" };
}
