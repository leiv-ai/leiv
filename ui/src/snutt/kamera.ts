/* =====================================================================
   Kameraet: nøkler → transform på .sn-verden. Ren TS uten DOM.
   Zoom interpoleres i log-rom, fokus klemmes så scenekanten aldri vises (tid.ts).
   Smal spiller: en fast ekstra skalering på 1,1 rundt [960, 472] legges utenpå kameraet.
   Koordinater: verden = sp i scenen uten kamera. Skjerm = sp i scenen med kamera.
   ===================================================================== */

import type { Anker, Kameranokkel, Sek } from "./format";
import { SCENE, kameraVed, type Kamerastand, type MaltKameranokkel } from "./tid";
import { SMAL } from "./regioner";

export type { Kamerastand, MaltKameranokkel };

/**
 * Gjør kameranøklene om til målte nøkler. `finn(anker, t)` gir midten av ankeret i verdenskoordinater
 * (motoren måler det med kameraet av). Uten mål og fokus står kameraet midt i scenen.
 * `midt: "flate"` midtstiller målet (eller fokus) i flaten over bildetekstsonen, i y = 472 (som smal visning),
 * i stedet for midt i scenen (y = 540). Da havner det som står under målet, ikke bak bildeteksten.
 */
export function maalKamera(nokler: Kameranokkel[] | undefined, finn: (anker: Anker, t: Sek) => [number, number]): MaltKameranokkel[] {
  return (nokler ?? []).map((n) => {
    const [x, y] = n.mal ? finn(n.mal, n.t) : n.fokus ?? [SCENE.bredde / 2, SCENE.hoyde / 2];
    const zoom = n.zoom ?? 1;
    const flate = n.midt === "flate" && (n.mal || n.fokus) ? (SCENE.hoyde / 2 - SMAL.y) / Math.max(1, zoom) : 0;
    return { t: n.t, x, y: y + flate, zoom, kurve: n.kurve };
  });
}

/** Lineær avbildning verden → skjerm: skjerm = t + s · verden (samme s i x og y). */
export interface Verdensmatrise {
  s: number;
  tx: number;
  ty: number;
}

export const IDENTITET: Verdensmatrise = { s: 1, tx: 0, ty: 0 };

/** Matrisen for kameraet ved en stand, med eller uten smal-justeringen. */
export function verdensmatrise(k: Kamerastand, smal = false): Verdensmatrise {
  let s = k.zoom;
  let tx = SCENE.bredde / 2 - k.zoom * k.x;
  let ty = SCENE.hoyde / 2 - k.zoom * k.y;
  if (smal) {
    tx = SMAL.x + SMAL.skala * (tx - SMAL.x);
    ty = SMAL.y + SMAL.skala * (ty - SMAL.y);
    s *= SMAL.skala;
  }
  return { s, tx, ty };
}

/** CSS-transform for .sn-verden (transform-origin 0 0). */
export function matriseTransform(m: Verdensmatrise): string {
  if (Math.abs(m.s - 1) < 1e-6 && Math.abs(m.tx) < 0.005 && Math.abs(m.ty) < 0.005) return "none";
  return `translate(${m.tx.toFixed(2)}px, ${m.ty.toFixed(2)}px) scale(${m.s.toFixed(5)})`;
}

/** Kameraets matrise ved scenetid t. */
export function kameraMatrise(nokler: MaltKameranokkel[], t: Sek, valg: { smal?: boolean; redusert?: boolean } = {}): Verdensmatrise {
  return verdensmatrise(kameraVed(nokler, t, !!valg.redusert), !!valg.smal);
}

/** Skjerm → verden. */
export function tilVerden(m: Verdensmatrise, x: number, y: number): [number, number] {
  return [(x - m.tx) / m.s, (y - m.ty) / m.s];
}
/** Verden → skjerm. */
export function tilSkjerm(m: Verdensmatrise, x: number, y: number): [number, number] {
  return [m.tx + m.s * x, m.ty + m.s * y];
}
