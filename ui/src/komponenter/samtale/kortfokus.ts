/**
 * Fokus etter et svar på et godkjenningskort. Kortet forsvinner når svaret er registrert, og fokus må flyttes før det skjer.
 * Fokus går til selve kortet som venter (tabIndex -1, med tittelen som navn), aldri til «Tillat» på det. Ellers godkjenner
 * et Enter til det neste kortet før det er lest.
 */

/** Det første kortet som venter på svar, utenom `unntatt` (kortet som nettopp ble besvart). Null når ingen venter. */
export function nesteVentendeKort(rot: ParentNode, unntatt?: Element | null): HTMLElement | null {
  const knapp = Array.from(rot.querySelectorAll<HTMLButtonElement>(".logg-godkjenning .logg-tillat")).find(
    (b) => !b.disabled && !unntatt?.contains(b),
  );
  return knapp?.closest<HTMLElement>(".logg-godkjenning") ?? null;
}

/** Gir kortet fokus. Et kort uten tabIndex får -1, så fokus ikke havner på siden. */
export function fokuserKort(kort: HTMLElement): void {
  if (!kort.hasAttribute("tabindex")) kort.tabIndex = -1;
  kort.focus({ preventScroll: true });
}
