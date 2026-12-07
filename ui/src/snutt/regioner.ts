/* =====================================================================
   Navngitte plasser og soner i scenen (1920 × 1080 sp). Ren TS uten DOM.
   Plassene står i format.ts (PLASSER). Her er boksene motoren trenger i tillegg:
   bildetekstsonen, sikker sone, smal visning, reserveplasser for primitiver som mangler,
   og flytt (translate + uniform skala fra én boks til en annen).
   ===================================================================== */

import type { Plass, Primitivtype } from "./format";
import { plassBoks } from "./regler";

/** [x, y, bredde, høyde] i sp. */
export type Boks = [number, number, number, number];

export const SCENE = { bredde: 1920, hoyde: 1080 } as const;

/** Bildetekstsonen nederst. Ingenting viktig skal stå der når en bildetekst vises. */
export const BILDETEKSTSONE: Boks = [0, 912, 1920, 128];
/** Ingen tekst nærmere kanten enn 96 sp (56 sp øverst). */
export const SIKKER_SONE: Boks = [96, 56, 1728, 968];
/** Smal spiller: verdenslaget skaleres 1,1 rundt [960, 472], så den tomme bildetekstsonen brukes til innhold. */
export const SMAL = { skala: 1.1, x: 960, y: 472 } as const;

/**
 * Bokser for elementene i tekstlaget (utenfor kameraet). Bildeteksten står alltid nederst og utsagnet over hele scenen.
 * Personkortet står øverst til venstre, med mindre det har egen `plass` (scenekoordinater, kameraet påvirker det ikke).
 * Uten egen plass dekker det de øverste 168 sp til venstre de første sekundene: la det stå over tom flate.
 */
export const TEKSTLAGBOKS: Partial<Record<Primitivtype, Boks>> = {
  bildetekst: [160, 864, 1600, 160],
  personkort: [96, 56, 1000, 112],
  utsagn: [0, 0, 1920, 1080],
};

/** Typene som står i tekstlaget: står stille når kameraet beveger seg, og har egen flate. */
export const TEKSTLAGTYPER: ReadonlySet<string> = new Set(["bildetekst", "utsagn", "personkort"]);

/**
 * Plassen en primitiv som ikke er laget ennå, vises på (en grå boks med typenavnet).
 * Når primitiven finnes, gjelder dens egen `standard.plass`.
 */
export const RESERVEPLASS: Record<string, Plass> = {
  leivVindu: "vindu",
  appvindu: "vindu",
  dokument: "midt",
  artikkel: "midt",
  tabell: "midt",
  regneark: "midt",
  innboks: "midt",
  epost: "midt",
  kalender: "midt",
  mappe: "venstre",
  kodeeditor: "midt",
  terminal: "midt",
  diagram: "midt",
  kort: [660, 340, 600, 360],
  varsel: [1400, 56, 424, 136],
  lovkort: "hoyre",
};

/** Boksen for et element: egen plass, ellers primitivens standard, ellers reserveplassen, ellers «midt». */
export function boksFor(type: string, plass: Plass | undefined, standard?: Plass): Boks {
  const fast = TEKSTLAGBOKS[type as Primitivtype];
  if (fast && !(type === "personkort" && plass !== undefined)) return fast;
  const p = plass ?? standard ?? RESERVEPLASS[type] ?? "midt";
  try {
    const b = plassBoks(p);
    if (Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n))) return [b[0], b[1], b[2], b[3]];
  } catch {
    /* ukjent plass: faller tilbake til midt */
  }
  return plassBoks("midt") as Boks;
}

/** CSS for en absolutt plassert boks. */
export function boksStil(b: Boks): { left: string; top: string; width: string; height: string } {
  return { left: `${b[0]}px`, top: `${b[1]}px`, width: `${b[2]}px`, height: `${b[3]}px` };
}

export const midten = (b: Boks): [number, number] => [b[0] + b[2] / 2, b[1] + b[3] / 2];

/** Er punktet inne i boksen (med `pad` sp slingringsmonn)? */
export function innenfor(p: [number, number], b: Boks, pad = 0): boolean {
  return p[0] >= b[0] - pad && p[0] <= b[0] + b[2] + pad && p[1] >= b[1] - pad && p[1] <= b[1] + b[3] + pad;
}

/** Hvor mye av boksen som ligger utenfor scenen (sp). 0 når den er helt inne. */
export function utenforScenen(b: Boks, toleranse = 1): number {
  const v = Math.max(0, -b[0]);
  const o = Math.max(0, -b[1]);
  const h = Math.max(0, b[0] + b[2] - SCENE.bredde);
  const u = Math.max(0, b[1] + b[3] - SCENE.hoyde);
  const m = Math.max(v, o, h, u);
  return m > toleranse ? m : 0;
}

/**
 * Flytt fra boksen `fra` til `til`: uniform skala (den minste av bredde- og høydeforholdet), og den skalerte boksen
 * sentreres i målboksen. Gir translate + skala for transform-origin 0 0 på elementet.
 */
export function flyttVerdier(fra: Boks, til: Boks): { tx: number; ty: number; skala: number } {
  const skala = Math.min(til[2] / fra[2], til[3] / fra[3]);
  const tx = til[0] + (til[2] - fra[2] * skala) / 2 - fra[0];
  const ty = til[1] + (til[3] - fra[3] * skala) / 2 - fra[1];
  return { tx, ty, skala };
}
