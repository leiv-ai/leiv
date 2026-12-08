/* =====================================================================
   Natthimmelen bak tittel- og sluttkortet: de tre stillbildene fra filmens nattscene
   (assets/oppstart/natt-{1,2,3}-{1600,2560}.webp, samme himmel og fjell, bare nordlyset er ulikt)
   og de faste blinkestjernene fra Nordlys.tsx.

   Alt regnes fra t (ingen CSS-animasjon): de to øverste bildene tones mot hverandre med langsomme
   sinuskurver, så nordlyset ser ut til å bevege seg, stjernene blinker rolig (under 0,2 Hz), og hele
   himmelen zoomer langsomt 1,00 → 1,03 over scenen. Redusert bevegelse: stillbilde.
   ===================================================================== */

import { createElement as h, type ReactNode } from "react";
import { BLINKESTJERNER } from "../komponenter/Nordlys";
import { settStil } from "./stil";
import { seg } from "./tid";

/** Bildene. new URL(…, import.meta.url) gjør at Vite tar dem med i bygget (og at fila kan lastes i Node uten Vite). */
const BILDER: Record<1600 | 2560, string[]> = {
  1600: [
    new URL("../assets/oppstart/natt-1-1600.webp", import.meta.url).href,
    new URL("../assets/oppstart/natt-2-1600.webp", import.meta.url).href,
    new URL("../assets/oppstart/natt-3-1600.webp", import.meta.url).href,
  ],
  2560: [
    new URL("../assets/oppstart/natt-1-2560.webp", import.meta.url).href,
    new URL("../assets/oppstart/natt-2-2560.webp", import.meta.url).href,
    new URL("../assets/oppstart/natt-3-2560.webp", import.meta.url).href,
  ],
};

export const NATT = {
  /** Langsom zoom over hele scenen. */
  zoom: 0.03,
  /** Periodene (s) for de to bildene som tones, og faseforskyvningen. Gir synlig, rolig bevegelse på et kort på 5 s. */
  periode2: 9,
  fase2: 2.5,
  periode3: 13,
  fase3: 6,
} as const;

/** Opasiteten til bilde 2 og 3 ved scenetid t. */
export function nordlysVed(t: number): [number, number] {
  const b = (t: number, p: number, f: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (t + f)) / p);
  return [b(t, NATT.periode2, NATT.fase2), b(t, NATT.periode3, NATT.fase3)];
}

/** Stjernens opasitet: 0,2–0,95, rolig (periode 2 × varigheten fra BLINKESTJERNER, 12–18 s). */
export function stjerneVed(t: number, varighet: number, forsinkelse: number): number {
  const p = (t - forsinkelse) / (2 * varighet);
  return 0.2 + 0.75 * (0.5 - 0.5 * Math.cos(2 * Math.PI * p));
}

export function nattBilder(oppl: 1600 | 2560 = 1600): string[] {
  return BILDER[oppl];
}

/** Laster og dekoder bildene, så første bilde er ferdig tegnet. Feil ignoreres (himmelen har en gradient under). */
export function forhandslastNatt(oppl: 1600 | 2560 = 1600): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  return Promise.all(
    BILDER[oppl].map((src) => {
      const i = new Image();
      i.src = src;
      return i.decode().catch(() => undefined);
    }),
  ).then(() => undefined);
}

export interface Natthimmel {
  node: ReactNode;
  tegn(lokalT: number, sceneVarighet: number, redusert: boolean): void;
}

/** Natthimmelen for én scene. Bygges én gang; tegn() skriver bare opacity og transform. */
export function lagNatthimmel(oppl: 1600 | 2560 = 1600): Natthimmel {
  const [b1, b2, b3] = BILDER[oppl];
  let bilde: HTMLElement | null = null;
  let lag2: HTMLElement | null = null;
  let lag3: HTMLElement | null = null;
  const stjerner: (HTMLElement | null)[] = [];
  const lag = (src: string, ref?: (el: HTMLElement | null) => void) =>
    h("div", { className: "sn-natt-lag", style: { backgroundImage: `url("${src}")` }, ref });
  const node = h(
    "div",
    { className: "sn-natt", "aria-hidden": true },
    h(
      "div",
      { className: "sn-natt-bilde", ref: (el: HTMLElement | null) => void (bilde = el) },
      lag(b1),
      lag(b2, (el) => void (lag2 = el)),
      lag(b3, (el) => void (lag3 = el)),
      h(
        "div",
        { className: "sn-natt-stjerner" },
        BLINKESTJERNER.map(([x, y, s], i) =>
          h("i", { key: i, style: { left: `${x}%`, top: `${y}%`, width: s * 1.5, height: s * 1.5 }, ref: (el: HTMLElement | null) => void (stjerner[i] = el) }),
        ),
      ),
    ),
    h("div", { className: "sn-natt-slor" }),
  );
  return {
    node,
    tegn(lokalT, sceneVarighet, redusert) {
      const t = redusert ? 0 : lokalT;
      const z = 1 + NATT.zoom * seg(t, 0, Math.max(1, sceneVarighet));
      settStil(bilde, "transform", z === 1 ? "none" : `scale(${z.toFixed(5)})`);
      const [o2, o3] = nordlysVed(t);
      settStil(lag2, "opacity", o2.toFixed(3));
      settStil(lag3, "opacity", o3.toFixed(3));
      BLINKESTJERNER.forEach(([, , , v, f], i) => settStil(stjerner[i], "opacity", stjerneVed(t, v, f).toFixed(3)));
    },
  };
}
