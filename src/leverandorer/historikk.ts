/**
 * Felles hjelpere for å gjøre Leivs samtalehistorikk om til formatet API-ene krever (se anthropic.ts og openai.ts).
 * - Svar fra Claude Code og Codex lagres som én assistentmelding med verktøykall og resultatene deres. API-ene godtar ikke
 *   det formatet, så slike meldinger sendes som ren tekst med et kort sammendrag av verktøyene.
 * - Hvert verktøykall må ha et resultat i neste melding. Mangler det (turen ble stoppet, eller Leiv krasjet midt i et
 *   verktøy), legges et syntetisk resultat inn, så gamle og avbrutte samtaler kan brukes videre.
 */
import type { Blokk, Melding } from "../agent/typer.js";

/** Resultatet som legges inn for et verktøykall som mangler svar i historikken. */
export const MANGLENDE_RESULTAT = "Verktøyet ble ikke kjørt ferdig (turen ble stoppet).";

const kapp = (tekst: string, maks: number) => (tekst.length > maks ? `${tekst.slice(0, maks - 1).trimEnd()}…` : tekst);

/** true for et svar fra Claude Code eller Codex: bare de legger verktøyresultater i assistentmeldingen. */
export function fraEksternAgent(m: Melding): boolean {
  return m.rolle === "assistent" && m.raa?.kilde !== "anthropic" && m.blokker.some((b) => b.type === "verktoyresultat");
}

/** Et svar fra en ekstern agent som ren tekst: teksten, og hvert verktøy som «[navn {input} → resultat]», kappet. */
export function somTekst(m: Melding): string {
  const resultater = new Map<string, Extract<Blokk, { type: "verktoyresultat" }>>();
  for (const b of m.blokker) if (b.type === "verktoyresultat") resultater.set(b.id, b);
  const deler: string[] = [];
  for (const b of m.blokker) {
    if (b.type === "tekst" && b.tekst.trim()) deler.push(b.tekst.trim());
    else if (b.type === "verktoykall") {
      const r = resultater.get(b.id);
      const svar = r ? ` → ${r.feil ? "feil: " : ""}${kapp(r.innhold.replace(/\s+/g, " ").trim(), 300)}` : "";
      deler.push(`[${b.navn} ${kapp(JSON.stringify(b.input), 200)}${svar}]`);
    }
  }
  return deler.join("\n\n");
}
