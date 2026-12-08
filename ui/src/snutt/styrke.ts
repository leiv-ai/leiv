/* =====================================================================
   Delen «Styrke» i filmenes modellvelger: nivåene og linjen under bryteren, ordrett som i appen
   (ModellVelger.tsx). Egen fil, så primitivene kan bruke tekstene uten å hente
   format.ts når de kjører.
   ===================================================================== */

/** Nivåene i appen, fra lavest. Modeller med bare av og på har «Av» og «På». */
export const STYRKENIVAER = ["Av", "På", "Lav", "Middels", "Høy", "Ekstra høy", "Maks"] as const;
export type Styrkenivaa = (typeof STYRKENIVAER)[number];
/** Linjen under bryteren «Ultracode» eller «Ultra». */
export const ULTRATEKST = "Flere agenter deler opp og kontrollerer arbeidet. Tar lengre tid og bruker mer.";
