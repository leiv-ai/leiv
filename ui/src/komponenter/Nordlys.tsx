import { useEffect, useState } from "react";

/* =====================================================================
   Nordlyset bak oppstartsveiviseren. Grunnlaget er tre
   stillbilder fra filmens nattscene (natt.js, samme himmel og fjell, bare
   nordlyset er ulikt). De to øverste tones rolig inn og ut med opacity, så
   nordlyset ser ut til å bevege seg. Ingen canvas, rAF eller filter.
   Bildene og stilene ligger i veiviser.css (.nl-himmel …).
   ===================================================================== */

type MatchMedia = (sporring: string) => { matches: boolean };

/** Om nordlyset skal bevege seg: nei når brukeren har bedt om redusert bevegelse (eller nettleseren ikke kan svare). */
export function skalAnimere(matchMedia?: MatchMedia | null): boolean {
  if (typeof matchMedia !== "function") return false;
  try {
    return !matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Stjerner som blinker sakte over bildet: [venstre %, topp %, størrelse px, varighet s, forsinkelse s]. Faste verdier. */
export const BLINKESTJERNER: readonly (readonly [number, number, number, number, number])[] = (() => {
  // Fast frø (mulberry32), så stjernene står likt hver gang.
  let a = 1928;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: 14 }, () => {
    const x = Math.round(r() * 960) / 10;
    const y = Math.round((2 + r() * 58) * 10) / 10;
    return [x, y, r() < 0.3 ? 3 : 2, Math.round((6 + r() * 3) * 10) / 10, -Math.round(r() * 90) / 10] as const;
  });
})();

/**
 * Natthimmelen med nordlys. `dempet` legger et mørkt slør over (trinnene med kort og tekst), med en myk overgang.
 * Pauser når fanen er skjult, og når `pause` er sann (båndene i Lær når de er rullet ut av syne). Med redusert bevegelse
 * vises bare det første bildet.
 */
export function Nordlys({ dempet = false, pause = false }: { dempet?: boolean; pause?: boolean }) {
  const [animer, settAnimer] = useState(() => skalAnimere(typeof window === "undefined" ? null : window.matchMedia?.bind(window)));
  const [skjult, settSkjult] = useState(() => typeof document !== "undefined" && document.hidden);

  useEffect(() => {
    const synlighet = () => settSkjult(document.hidden);
    document.addEventListener("visibilitychange", synlighet);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const bevegelse = () => settAnimer(skalAnimere(window.matchMedia.bind(window)));
    mq?.addEventListener?.("change", bevegelse);
    return () => {
      document.removeEventListener("visibilitychange", synlighet);
      mq?.removeEventListener?.("change", bevegelse);
    };
  }, []);

  return (
    <div className={`nl-himmel${animer ? " animert" : ""}${skjult || pause ? " pause" : ""}${dempet ? " dempet" : ""}`} aria-hidden="true">
      <div className="nl-lag nl-1" />
      {animer && (
        <>
          <div className="nl-lag nl-2" />
          <div className="nl-lag nl-3" />
          <div className="nl-stjerner">
            {BLINKESTJERNER.map(([x, y, s, v, f], i) => (
              <i key={i} style={{ left: `${x}%`, top: `${y}%`, width: s, height: s, animationDuration: `${v}s`, animationDelay: `${f}s` }} />
            ))}
          </div>
        </>
      )}
      <div className="nl-slor" />
    </div>
  );
}
