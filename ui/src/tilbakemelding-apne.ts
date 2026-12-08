/* Åpner «Gi tilbakemelding» (DESIGN.md 5.13). Egen liten fil, så hovedpakken ikke får med logikken i tilbakemelding.ts:
   den lastes først sammen med vinduet. */

/** Hendelsen som åpner vinduet (App.tsx lytter). Sendes av `apneTilbakemelding`. */
export const TILBAKEMELDING_HENDELSE = "leiv-tilbakemelding";
export const TILBAKEMELDING_EPOST = "hei@hentleiv.no";

/** Åpner «Gi tilbakemelding» fra hvor som helst i grensesnittet (sidepanelet, Innstillinger, «Om Leiv»). */
export function apneTilbakemelding(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TILBAKEMELDING_HENDELSE));
}
