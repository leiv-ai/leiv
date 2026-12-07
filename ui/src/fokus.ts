/**
 * Knapper som forsvinner når de har gjort jobben sin («Slå på», «Bruk ~/Leiv», Avbryt under en nedlasting): fokus ville
 * da falt til <body>. Når knappen er borte og fokuset ikke er flyttet et annet sted, går det til det første elementet
 * `mal` finner. Venter i høyst `rammer` skjermbilder på at knappen forsvinner.
 */
export function fokusNarBorte(knapp: HTMLElement | null, mal: () => HTMLElement | null | undefined, rammer = 120) {
  if (!knapp) return;
  let bilder = 0;
  const sjekk = () => {
    if (knapp.isConnected) {
      if (++bilder < rammer) requestAnimationFrame(sjekk);
      return;
    }
    const naa = document.activeElement;
    if (naa && naa !== document.body && naa.isConnected) return;
    mal()?.focus();
  };
  requestAnimationFrame(sjekk);
}
