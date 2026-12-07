/** @jsxRuntime automatic */
/* =====================================================================
   Regi: utheving (ring, spotlight, markør, understrek) og pil.

   Begge følger ankere: de oppgir dem i maler(), står i regilaget over elementene, og motoren
   måler ankerne i hvert bilde før tegn() (tk.mal gir boksen i verdenskoordinater).
   Mangler ankeret, vises ingenting (og kontaktarket sier fra).
   En fast boks ([x, y, b, h]) eller faste punkter er scenekoordinater: begge står i regilaget også da (scene.ts),
   så plassen brukes ikke, og regien ligger over elementer med «lag».
   ===================================================================== */

import type { Pil, Utheving } from "../format";
import { registrer, type Primitiv } from "../primitiv";
import { settAttributt, settStil, settSynlig, settTekst } from "../stil";
import { clamp, kurve, lerp, seg } from "../tid";

type N = HTMLElement | SVGElement | null;
type Boks = [number, number, number, number];

const px = (n: number) => `${n.toFixed(2)}px`;

/** Boksen for målet: et anker (målt av motoren) eller en fast boks. */
function boksFor(mal: string | [number, number, number, number], finn?: (a: string) => Boks | null): Boks | null {
  if (Array.isArray(mal)) return mal.length === 4 ? [mal[0], mal[1], mal[2], mal[3]] : null;
  return finn?.(mal) ?? null;
}

/* =====================================================================
   utheving
   ===================================================================== */

/**
 * Standard luft over og under ringen etter ankerets høyde: 3 sp for én tekstlinje (høyst 44 sp), 8 sp fra 64 sp og
 * jevnt imellom. Da legger ikke ringen streken over naboteksten i tette lister (terminallinjer, valg med merknad under).
 * Til sidene er luften 8 sp som før.
 */
export function ringPad(hoyde: number): number {
  return clamp(3 + (hoyde - 44) / 4, 3, 8);
}

const utheving: Primitiv<Utheving> = {
  type: "utheving",
  // Står alltid i regilaget (scene.ts), også med fast boks: da er boksen i scenekoordinater, og plassen brukes ikke.
  standard: { inn: { type: "ton", varighet: 0.6 }, ut: { type: "ton", varighet: 0.35 }, plass: "hel" },
  maler: (e) => (typeof e.mal === "string" ? [e.mal] : []),
  bygg(e) {
    const stil = e.stil ?? "ring";
    const farge = e.farge ?? "fokus";
    let boks: N = null;
    let ring: N = null;
    let merkelapp: N = null;
    let merkelappTekst: N = null;
    return {
      node: (
        <div className={`sn-utheving ${stil} farge-${farge}${e.demp ? " demp" : ""}`} ref={(el) => void (boks = el)}>
          <div className="sn-ut-flate" ref={(el) => void (ring = el)} />
          {e.tekst && (
            <span className="sn-ut-merkelapp sn-linje" ref={(el) => void (merkelapp = el)}>
              <span ref={(el) => void (merkelappTekst = el)}>{e.tekst}</span>
            </span>
          )}
        </div>
      ),
      tegn(lokalT, tk) {
        const b = boksFor(e.mal, tk.mal);
        settSynlig(boks, !!b);
        if (!b) return;
        const t = lokalT - (e.fra ?? 0);
        const pad = e.pad ?? 8;
        // Ringen: luften over og under følger høyden på ankeret (naboteksten i tette lister), til sidene 8 sp.
        const padY = e.pad ?? (stil === "ring" ? ringPad(b[3]) : 8);
        let x = b[0] - pad;
        let y = b[1] - padY;
        let w = b[2] + 2 * pad;
        let h = b[3] + 2 * padY;
        if (stil === "understrek") {
          x = b[0];
          y = b[1] + b[3] + Math.max(2, pad / 2);
          w = b[2];
          h = 3;
        } else if (stil === "markor") {
          x = b[0] - 4;
          y = b[1] - 2;
          w = b[2] + 8;
          h = b[3] + 4;
        } else if (stil === "spotlight") {
          // Myk kant på 24 sp innenfor boksen.
          x -= 24;
          y -= 24;
          w += 48;
          h += 48;
        }
        settStil(boks, "transform", `translate(${px(x)}, ${px(y)})`);
        settStil(boks, "width", px(w));
        settStil(boks, "height", px(h));
        if (stil === "ring") {
          settStil(boks, "border-radius", px(Math.min(24, h / 2)));
          // Pust: opasitet 0,88–1 (2,4 rad/s) når ringen er inne.
          const pust = tk.redusert ? 1 : 0.94 + 0.06 * Math.sin(2.4 * t);
          settStil(ring, "opacity", lerp(1, pust, clamp((t - 0.6) / 0.4)).toFixed(4));
        } else if (stil === "markor" || stil === "understrek") {
          const d = stil === "markor" ? 0.5 : 0.4;
          const p = tk.redusert ? 1 : kurve("ut", seg(t, 0, d));
          const r = (1 - p) * 100;
          settStil(ring, "clip-path", r <= 0.01 ? "none" : `inset(0 ${r.toFixed(2)}% 0 0)`);
        }
        if (merkelapp) settTekst(merkelappTekst, e.tekst ?? "");
      },
    };
  },
};

/* =====================================================================
   pil
   ===================================================================== */

/** Punktet der linjen fra midten av boksen mot `mot` krysser kanten, pluss `luft` sp utenfor. */
export function kantpunkt(b: Boks, mot: [number, number], luft = 10): [number, number] {
  const cx = b[0] + b[2] / 2;
  const cy = b[1] + b[3] / 2;
  const dx = mot[0] - cx;
  const dy = mot[1] - cy;
  const l = Math.hypot(dx, dy) || 1;
  const sx = dx === 0 ? Infinity : b[2] / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : b[3] / 2 / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return [cx + dx * s + (dx / l) * luft, cy + dy * s + (dy / l) * luft];
}

/** Kvadratisk Bézier fra a til b med bue (−1 … 1, andel av lengden / 2). Gir kontrollpunktet. */
export function buepunkt(a: [number, number], b: [number, number], bue: number): [number, number] {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return [mx - dy * bue * 0.5, my + dx * bue * 0.5];
}

const pil: Primitiv<Pil> = {
  type: "pil",
  standard: { inn: "ingen", ut: { type: "ton", varighet: 0.25 }, plass: "hel" },
  maler: (e) => [e.start, e.mal].filter((x): x is string => typeof x === "string"),
  bygg(e) {
    let svg: N = null;
    let linje: N = null;
    let hode: N = null;
    let etikett: N = null;
    const punkt = (p: string | [number, number], finn?: (a: string) => Boks | null): Boks | null =>
      Array.isArray(p) ? [p[0], p[1], 0, 0] : finn?.(p) ?? null;
    return {
      node: (
        <div className="sn-pil">
          <svg width="1920" height="1080" viewBox="0 0 1920 1080" aria-hidden="true" ref={(el) => void (svg = el)}>
            <path className="sn-pil-linje" pathLength={1} ref={(el) => void (linje = el)} />
            <path className="sn-pil-hode" d="M-14 -8 L0 0 L-14 8" ref={(el) => void (hode = el)} />
          </svg>
          {e.tekst && (
            <span className="sn-pil-tekst sn-linje" ref={(el) => void (etikett = el)}>
              {e.tekst}
            </span>
          )}
        </div>
      ),
      tegn(lokalT, tk) {
        const a = punkt(e.start, tk.mal);
        const b = punkt(e.mal, tk.mal);
        settSynlig(svg, !!a && !!b);
        settSynlig(etikett, !!a && !!b);
        if (!a || !b) return;
        const ma: [number, number] = [a[0] + a[2] / 2, a[1] + a[3] / 2];
        const mb: [number, number] = [b[0] + b[2] / 2, b[1] + b[3] / 2];
        const p0 = a[2] > 0 ? kantpunkt(a, mb, 12) : ma;
        const p2 = b[2] > 0 ? kantpunkt(b, ma, 14) : mb;
        const k = buepunkt(p0, p2, e.bue ?? 0.25);
        settAttributt(linje, "d", `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} Q${k[0].toFixed(1)} ${k[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`);
        const t = lokalT - (e.fra ?? 0);
        const p = tk.redusert ? 1 : kurve("ut", seg(t, 0, 0.5));
        settStil(linje, "stroke-dashoffset", (1 - p).toFixed(4));
        // Pilhodet følger tangenten i enden og kommer når streken er nesten fram.
        const vinkel = (Math.atan2(p2[1] - k[1], p2[0] - k[0]) * 180) / Math.PI;
        settAttributt(hode, "transform", `translate(${p2[0].toFixed(1)} ${p2[1].toFixed(1)}) rotate(${vinkel.toFixed(2)})`);
        settStil(hode, "opacity", tk.redusert ? "1" : kurve("ut", seg(t, 0.35, 0.5)).toFixed(4));
        if (etikett) {
          const mx = 0.25 * p0[0] + 0.5 * k[0] + 0.25 * p2[0];
          const my = 0.25 * p0[1] + 0.5 * k[1] + 0.25 * p2[1];
          settStil(etikett, "transform", `translate(${px(mx)}, ${px(my - 16)}) translate(-50%, -100%)`);
          settStil(etikett, "opacity", (tk.redusert ? 1 : kurve("sine", seg(t, 0.3, 0.6))).toFixed(4));
        }
      },
    };
  },
};

registrer(utheving, pil);
