import { useId } from "react";
import type { Vardetilstand } from "../../kurs";
import { LANDSKAP, RYGG, granform, ringplass, stiDeler, svgId, vardeform, vardepunkter, vardestorrelse, type Landskapsvariant } from "./landskapsgeometri";

/*
 * Landskapet nederst i nordlysbåndet på sporsiden: ryggen, landet,
 * granene, stien og én varde per modul. Fullført varde er nordlysgrønn, neste er hvit med en ring rundt, og de andre er
 * mørke. Fargene er CSS-variabler (--ls-*, kurs-natt.css), så landskapet følger temaet: natt i mørkt, snø i lyst. Begge tegningene ligger i siden: den brede vises fra 641 px, den smale til og med 640 px (kurs-natt.css).
 *
 * Landskapet er pynt (aria-hidden): fremdriften står som tekst i «4 av 14 fullført» og i listen. Vardene er ikke lenker.
 * Alle id-er i SVG-ene er unike for hver tegning (useId og et eget suffiks), så url(#…) aldri peker inn i den skjulte
 * tegningen.
 */
export function Landskap({ tilstand }: { tilstand: Vardetilstand[] }) {
  const id = svgId(useId());
  return (
    <div aria-hidden="true">
      <Tegning variant="bred" tilstand={tilstand} id={`${id}-bred`} />
      <Tegning variant="smal" tilstand={tilstand} id={`${id}-smal`} />
    </div>
  );
}

function Tegning({ variant, tilstand, id }: { variant: Landskapsvariant; tilstand: Vardetilstand[]; id: string }) {
  const L = LANDSKAP[variant];
  const { d, yVed } = RYGG[variant];
  const bred = variant === "bred";
  const land = `ls-land-${id}`;
  const kam = `ls-kam-${id}`;
  const glod = `ls-glod-${id}`;
  const { gjort, igjen } = stiDeler(variant, tilstand);
  const punkter = vardepunkter(tilstand.length, variant);
  const ring = ringplass(variant, tilstand);
  return (
    <div className={`ku-landskap ${variant}`}>
      <svg viewBox={`0 0 ${L.w} ${L.h}`} width="100%" preserveAspectRatio="xMidYMax meet" focusable="false">
        <defs>
          <linearGradient id={land} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--ls-land-topp)" }} />
            <stop offset="1" style={{ stopColor: "var(--ls-land-bunn)" }} />
          </linearGradient>
          <linearGradient id={kam} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopOpacity=".08" style={{ stopColor: "var(--ls-kant)" }} />
            <stop offset=".6" stopOpacity=".3" style={{ stopColor: "var(--ls-kant)" }} />
            <stop offset=".85" stopOpacity=".5" style={{ stopColor: "var(--ls-kant)" }} />
            <stop offset="1" stopOpacity=".2" style={{ stopColor: "var(--ls-kant)" }} />
          </linearGradient>
          <radialGradient id={glod}>
            <stop offset="0" stopOpacity=".6" style={{ stopColor: "var(--ls-tent)" }} />
            <stop offset=".35" stopOpacity=".2" style={{ stopColor: "var(--ls-glod)" }} />
            <stop offset="1" stopOpacity="0" style={{ stopColor: "var(--ls-glod)" }} />
          </radialGradient>
        </defs>
        <path className="ku-land" d={`${d}V${L.h}H0Z`} fill={`url(#${land})`} />
        <path d={d} fill="none" stroke={`url(#${kam})`} strokeWidth="1.4" />
        {L.graner.map(([x, h]) => (
          <path key={x} d={granform(x, yVed(x) + 2, h)} className="ls-g" strokeOpacity=".22" strokeWidth=".9" />
        ))}
        {gjort && <path d={gjort} className="ls-gj" fill="none" strokeOpacity=".75" strokeWidth={bred ? 2 : 1.4} strokeLinecap="round" />}
        {igjen && (
          <path d={igjen} className="ls-i" fill="none" strokeOpacity=".45" strokeWidth={bred ? 1.6 : 1.2} strokeLinecap="round" strokeDasharray={`1.5 ${bred ? 6 : 4}`} />
        )}
        {punkter.map(([x, y], i) => {
          const t = tilstand[i]!;
          const s = vardestorrelse(i, punkter.length, variant);
          const { kropp, fuger } = vardeform(x, y + 1, s);
          return (
            <g key={i} className={`ku-varde ${t}`}>
              {t === "fullfort" && <circle cx={x} cy={y + 1 - 15 * s} r={38 * s} fill={`url(#${glod})`} />}
              {t === "fullfort" ? (
                <path d={kropp} className="ls-t" />
              ) : t === "neste" ? (
                <path d={kropp} className="ls-n" strokeWidth={Math.max(0.8, 0.9 * s)} />
              ) : (
                <path d={kropp} className="ls-g" strokeOpacity=".5" strokeWidth={Math.max(0.8, 0.9 * s)} />
              )}
              {fuger && (
                <path
                  d={fuger}
                  fill="none"
                  className={t === "framtid" ? "ls-k" : undefined}
                  stroke={t === "fullfort" ? "#0B3B2A" : t === "neste" ? "#0B1828" : undefined}
                  strokeOpacity={t === "framtid" ? 0.28 : 0.6}
                  strokeWidth={Math.max(0.6, 0.8 * s)}
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}
      </svg>
      {ring && <span className="ku-her" style={{ left: `${ring.left}%`, top: `${ring.top}%` }} />}
    </div>
  );
}
