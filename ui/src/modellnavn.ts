/* Visningsnavn for modeller. Navnet i konfig har ofte et tillegg i parentes («Claude (abonnement)», «NB Borealis 4B
   (lokal)»). Der lokal/sky allerede står ved siden av, vises bare hovednavnet. Ren logikk uten React, så testene kan
   lese den. */

/** «Claude (abonnement)» → { navn: «Claude», tillegg: «abonnement» }. Uten parentes: bare navnet. */
export function delModellnavn(navn: string): { navn: string; tillegg?: string } {
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(navn);
  return m && m[1] ? { navn: m[1], tillegg: m[2] } : { navn };
}

/** «NB Borealis 4B (lokal)» → «NB Borealis 4B». Et navn som bare er en parentes, beholdes. */
export function kortModellnavn(navn: string): string {
  return delModellnavn(navn).navn;
}
