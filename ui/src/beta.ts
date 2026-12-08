/*
 * Merknaden om at Leiv er en betaversjon. Den står på vilkårssiden, som nye brukere ser før alt annet, og på «Om Leiv».
 * Den vises bare når versjonen er en beta (for eksempel 0.3.0-beta.7), så den forsvinner av seg selv i en vanlig versjon.
 * Ligger utenfor komponentene, så testene kan lese den uten å laste dem.
 */

export const BETAMERKNAD = {
  tittel: "Dette er en betaversjon.",
  tekst: "Leiv testes fortsatt og kan ha feil. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer.",
} as const;

/** En betaversjon har tillegget «-beta.<nummer>» etter versjonsnummeret. */
export function erBetaversjon(versjon: string | undefined): boolean {
  return /^\d+\.\d+\.\d+-beta\.\d+$/.test(versjon ?? "");
}
