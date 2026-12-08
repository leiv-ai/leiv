/** @jsxRuntime automatic */
/* =====================================================================
   «Tekst» – tekstversjonen av filmen (WCAG 1.2.1): alle bildetekster, titler og
   bildebeskrivelser per kapittel, med tider. Klikk på en tid hopper i filmen uten å starte den.
   Mens filmen spiller, er den aktive linjen markert. Panelet ruller bare av seg selv til brukeren har rullet selv.
   ===================================================================== */

import { useEffect, useMemo, useRef } from "react";
import { KopierKnapp } from "../komponenter/Felles";
import { klokkeslett, tekstversjon, type Transkripsjon as Tekstspor } from "./tekstspor";

/** Lite «Bilde»-ikon foran bildebeskrivelsene (samme strek som Ikoner.tsx). */
function IkonBilde() {
  return (
    <svg className="sn-tx-bildeikon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m20.5 16-5-5-8.5 8" />
    </svg>
  );
}

/** Indeksen (kapittel, bit) til den aktive teksten: den siste biten med samme tekst som har startet. */
export function aktivBit(t: Tekstspor, aktiv: { t: number; tekst: string } | null): [number, number] | null {
  if (!aktiv) return null;
  let beste: [number, number] | null = null;
  let besteT = -Infinity;
  t.kapitler.forEach((k, i) =>
    k.biter.forEach((b, j) => {
      if (b.rolle !== "alt" && b.tekst === aktiv.tekst && b.t <= aktiv.t + 0.05 && b.t >= besteT) {
        beste = [i, j];
        besteT = b.t;
      }
    }),
  );
  return beste;
}

export function Transkripsjon({ id, tittel, varighet, tekst, aktiv, hopp }: {
  id: string;
  tittel: string;
  varighet: number;
  tekst: Tekstspor;
  /** Teksten som vises nå, og tiden den ble aktiv. */
  aktiv: { t: number; tekst: string } | null;
  hopp: (t: number) => void;
}) {
  const rull = useRef<HTMLDivElement>(null);
  const selvRullet = useRef(false);
  const vaarRulling = useRef(false);
  const ren = useMemo(() => tekstversjon(tittel, varighet, tekst), [tittel, varighet, tekst]);
  const aktivNr = aktivBit(tekst, aktiv);
  const aktivNokkel = aktivNr ? `${aktivNr[0]}-${aktivNr[1]}` : "";

  // Følg den aktive linjen, men bare til brukeren har rullet selv.
  useEffect(() => {
    const boks = rull.current;
    if (!boks || !aktivNokkel || selvRullet.current) return;
    const linje = boks.querySelector<HTMLElement>(`[data-bit="${aktivNokkel}"]`);
    if (!linje) return;
    // .sn-tx-rull er posisjonert, så offsetTop er regnet fra toppen av lista.
    const topp = linje.offsetTop;
    if (topp < boks.scrollTop + 8 || topp + linje.offsetHeight > boks.scrollTop + boks.clientHeight - 8) {
      vaarRulling.current = true;
      boks.scrollTop = Math.max(0, topp - boks.clientHeight / 3);
    }
  }, [aktivNokkel]);

  return (
    <section className="sn-tekstpanel" aria-label={`Tekst: ${tittel}`} id={`sn-tekst-${id}`}>
      <div className="sn-tx-hode">
        <p className="sn-tx-tittel">
          {tittel} <span className="sn-tx-lengde tall">· {klokkeslett(varighet)}</span>
        </p>
        <KopierKnapp tekst={ren} />
      </div>
      <div
        className="sn-tx-rull"
        ref={rull}
        tabIndex={0}
        role="group"
        aria-label="Tekstversjonen av filmen"
        onScroll={() => {
          if (vaarRulling.current) vaarRulling.current = false;
          else selvRullet.current = true;
        }}
      >
        {tekst.kapitler.map((k, i) => (
          <div className="sn-tx-kapittel" key={i}>
            <h3>
              <span className="sn-tx-nr tall">{i + 1}</span>
              <span className="sn-tx-ktittel">{k.tittel || "Filmen"}</span>
              <button type="button" className="knapp lenke sn-tx-tid tall" onClick={() => hopp(k.start)} aria-label={`Gå til ${klokkeslett(k.start)}, kapittel ${i + 1}`}>
                {klokkeslett(k.start)}
              </button>
            </h3>
            <ul className="sn-tx-liste">
              {k.biter.map((b, j) =>
                b.rolle === "alt" ? (
                  <li key={j} className="sn-tx-bit alt" data-bit={`${i}-${j}`}>
                    <span className="sn-tx-tid-plass">
                      <IkonBilde />
                    </span>
                    <span className="sn-tx-tekst">
                      <span className="skjult-tekst">Bilde: </span>
                      {b.tekst}
                    </span>
                  </li>
                ) : (
                  <li key={j} className={`sn-tx-bit${b.rolle === "punkt" ? " punkt" : ""}${aktivNokkel === `${i}-${j}` ? " aktiv" : ""}`} data-bit={`${i}-${j}`}>
                    <span className="sn-tx-tid-plass">
                      <button type="button" className="knapp lenke sn-tx-tid tall" onClick={() => hopp(b.t)} aria-label={`Gå til ${klokkeslett(b.t)}`}>
                        {klokkeslett(b.t)}
                      </button>
                    </span>
                    <span className="sn-tx-tekst">{b.tekst}</span>
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
