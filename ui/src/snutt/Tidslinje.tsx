/** @jsxRuntime automatic */
/* =====================================================================
   Tidslinjen i spilleren: sporet delt i kapitler, spilt del, svevet posisjon, tommel og
   et lite verktøytips («Godkjenning · 0:18»). Klikk hopper, og dra tegner fortløpende.

   Tiden settes utenfra hvert bilde med `sett(t)` (en CSS-variabel, ingen React-rendring). aria-valuenow og
   aria-valuetext skrives bare når hele sekunder skifter. Tastaturet (← → Home End) håndteres av spilleren,
   som fanger tastene når fokus er i figuren.
   ===================================================================== */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { kapittelVed } from "./tid";
import { klokkeslett } from "./tekstspor";

export interface Tidsstyring {
  /** Kalles for hvert bilde med global tid i sekunder. */
  sett(t: number): void;
}

export interface Segment {
  start: number;
  slutt: number;
  tittel: string;
  /** Venstre kant og bredde som andel av hele sporet (0–1). */
  venstre: number;
  bredde: number;
}

/** Kapitlene som segmenter på sporet. Uten kapitler er hele filmen ett segment. */
export function segmenter(kapitler: { start: number; tittel: string }[], varighet: number): Segment[] {
  const v = varighet > 0 ? varighet : 1;
  const liste = kapitler.length ? kapitler : [{ start: 0, tittel: "" }];
  return liste.map((k, i) => {
    const start = Math.max(0, Math.min(v, k.start));
    const slutt = Math.max(start, Math.min(v, liste[i + 1]?.start ?? v));
    return { start, slutt, tittel: k.tittel, venstre: start / v, bredde: (slutt - start) / v };
  });
}

/** Tiden for en x-posisjon på sporet (0–1 av bredden). */
export function tidFraAndel(andel: number, varighet: number): number {
  return Math.max(0, Math.min(varighet, andel * varighet));
}

/** «0:18 av 1:10, kapittel 2: Godkjenning» */
export function verditekst(t: number, varighet: number, kapitler: { start: number; tittel: string }[]): string {
  const base = `${klokkeslett(t)} av ${klokkeslett(varighet)}`;
  if (!kapitler.length) return base;
  const i = kapittelVed(kapitler, t);
  return `${base}, kapittel ${i + 1}: ${kapitler[i].tittel}`;
}

export function Tidslinje({ varighet, kapitler, startTid, koble, hopp, draStart, draSlutt }: {
  varighet: number;
  kapitler: { start: number; tittel: string }[];
  /** Tiden ved første visning (før første `sett`). */
  startTid: number;
  /** Gir spilleren funksjonen som oppdaterer tiden hvert bilde. */
  koble: (s: Tidsstyring | null) => void;
  /** Hopp til t (klikk, og fortløpende mens brukeren drar). */
  hopp: (t: number) => void;
  draStart: () => void;
  draSlutt: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const sisteSek = useRef(-1);
  const [svev, settSvev] = useState<{ t: number; x: number; bredde: number } | null>(null);
  const [drar, settDrar] = useState(false);
  const segs = useMemo(() => segmenter(kapitler, varighet), [kapitler, varighet]);

  const sett = useCallback(
    (t: number) => {
      const node = el.current;
      if (!node) return;
      node.style.setProperty("--sn-tid", t.toFixed(3));
      const s = Math.floor(t + 1e-6);
      if (s !== sisteSek.current) {
        sisteSek.current = s;
        node.setAttribute("aria-valuenow", String(s));
        node.setAttribute("aria-valuetext", verditekst(t, varighet, kapitler));
      }
    },
    [varighet, kapitler],
  );

  useEffect(() => {
    koble({ sett });
    sett(startTid);
    return () => koble(null);
    // startTid er bare tiden ved første visning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [koble, sett]);

  /** Tid og x (px fra venstre kant) for en pekerposisjon. */
  const tidVed = (klientX: number) => {
    const r = el.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, klientX - r.left));
    return { t: tidFraAndel(r.width ? x / r.width : 0, varighet), x, bredde: r.width };
  };

  const ned = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.current?.focus({ preventScroll: true });
    el.current?.setPointerCapture(e.pointerId);
    settDrar(true);
    draStart();
    const p = tidVed(e.clientX);
    settSvev(p);
    hopp(p.t);
  };
  // Under dra tegnes ett bilde per animasjonsramme: det siste ønskede tidspunktet.
  const venter = useRef<{ t: number; raf: number } | null>(null);
  const flytt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = tidVed(e.clientX);
    if (e.pointerType === "mouse" || drar) settSvev(p);
    if (!drar) return;
    if (venter.current) venter.current.t = p.t;
    else
      venter.current = {
        t: p.t,
        raf: requestAnimationFrame(() => {
          const v = venter.current;
          venter.current = null;
          if (v) hopp(v.t);
        }),
      };
  };
  const opp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drar) return;
    if (venter.current) {
      cancelAnimationFrame(venter.current.raf);
      hopp(venter.current.t);
      venter.current = null;
    }
    el.current?.releasePointerCapture?.(e.pointerId);
    settDrar(false);
    if (e.pointerType !== "mouse") settSvev(null);
    draSlutt();
  };

  const tipsTekst = svev ? `${kapitler.length ? `${kapitler[kapittelVed(kapitler, svev.t)].tittel} · ` : ""}${klokkeslett(svev.t)}` : "";

  return (
    <div
      ref={el}
      className={`sn-tidslinje${drar ? " dra" : ""}${svev ? " svev" : ""}`}
      role="slider"
      tabIndex={0}
      aria-label="Tidslinje"
      aria-valuemin={0}
      aria-valuemax={Math.round(varighet)}
      aria-valuenow={Math.floor(startTid)}
      aria-valuetext={verditekst(startTid, varighet, kapitler)}
      style={{ "--sn-v": varighet || 1, "--sn-tid": startTid, "--sn-svev": svev ? svev.t : -1 } as CSSProperties}
      onPointerDown={ned}
      onPointerMove={flytt}
      onPointerUp={opp}
      onPointerCancel={opp}
      onPointerLeave={() => !drar && settSvev(null)}
    >
      <div className="sn-tl-spor">
        {segs.map((s, i) => (
          <div
            key={i}
            className="sn-tl-seg"
            style={{ left: `${s.venstre * 100}%`, width: i < segs.length - 1 ? `calc(${s.bredde * 100}% - 2px)` : `${s.bredde * 100}%`, "--s": s.start, "--l": Math.max(s.slutt - s.start, 0.001) } as CSSProperties}
          >
            <i className="sn-tl-svevdel" />
            <i className="sn-tl-spilt" />
          </div>
        ))}
      </div>
      <div className="sn-tl-tommel" aria-hidden="true" />
      {svev && (
        <div className="sn-tl-tips" aria-hidden="true" style={{ left: `${Math.max(56, Math.min(svev.bredde - 56, svev.x))}px` }}>
          {tipsTekst}
        </div>
      )}
    </div>
  );
}
