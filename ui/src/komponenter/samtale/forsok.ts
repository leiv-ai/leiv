/* «Prøv igjen» i samtalen: hvilken del av økten serveren erstatter, så den levende turen viser samtalen slik den blir
   lagret. Ren logikk uten React, så testene kan lese den. Reglene er de samme som i
   `kjorTurIndre` i src/agent/lokke.ts. */
import type { Melding } from "../../api";

/** Teksten i en brukermelding, uten konteksten fra vedlegg og ferdigheter (som `brukertekst` i lokke.ts). */
function brukertekst(m: Melding): string {
  return m.blokker
    .flatMap((b) => (b.type === "tekst" ? [b.tekst] : []))
    .join("\n");
}

/** En melding brukeren skrev selv: tekst (og skjult kontekst), ikke verktøyresultater. */
function skrevetAvBrukeren(m: Melding): boolean {
  return m.rolle === "bruker" && m.blokker.some((b) => b.type === "tekst") && m.blokker.every((b) => b.type === "tekst" || b.type === "kontekst");
}

/** Indeksen til den siste meldingen brukeren skrev, eller -1 (som `sisteBrukermelding` i lokke.ts). */
export function sisteBrukermelding(meldinger: Melding[]): number {
  for (let i = meldinger.length - 1; i >= 0; i--) if (skrevetAvBrukeren(meldinger[i]!)) return i;
  return -1;
}

/**
 * Fra hvilken melding serveren erstatter økten når `tekst` sendes, eller -1 når meldingen bare legges til. Bare ved «Prøv
 * igjen» eller når teksten er den samme som sist:
 * - Endte forrige tur med en lagret feil (`okt.feil`), erstattes siste brukermelding og alt etter den, også et delvis svar
 *   som ble lagret før feilen.
 * - Ellers erstattes en brukermelding som står ubesvart sist i økten.
 */
export function erstattesFra(okt: { meldinger: Melding[]; feil?: unknown }, tekst: string, provIgjen: boolean): number {
  const igjen = (m: Melding) => !m.underveis && (provIgjen || brukertekst(m).trim() === tekst.trim());
  if (okt.feil) {
    const i = sisteBrukermelding(okt.meldinger);
    if (i >= 0 && igjen(okt.meldinger[i]!)) return i;
  }
  const n = okt.meldinger.length - 1;
  const siste = okt.meldinger[n];
  return siste?.rolle === "bruker" && siste.blokker.every((b) => b.type === "tekst" || b.type === "kontekst") && igjen(siste) ? n : -1;
}
