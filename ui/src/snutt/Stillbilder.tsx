/** @jsxRuntime automatic */
/* =====================================================================
   Stillbildemodus: med prefers-reduced-motion viser spilleren ett bilde per
   kapittel, uten peker og krusning, med kapitlets tekster under. ‹ › og piltastene blar. «Spill av» er et
   bevisst valg og spiller filmen med redusert bevegelse (ingen glid, ingen uskarphet, kameraet hopper).
   ===================================================================== */

import type { ReactNode } from "react";
import { IkonHoyre, IkonListe, IkonSpill, IkonVenstre } from "../komponenter/Ikoner";
import type { Transkripsjon } from "./tekstspor";

/** Tekstene i et kapittel (titler, bildetekster, utsagn og punkter), uten bildebeskrivelser. */
export function kapitteltekster(t: Transkripsjon, indeks: number): string[] {
  const k = t.kapitler[indeks];
  if (!k) return [];
  const ut: string[] = [];
  for (const b of k.biter) if (b.rolle !== "alt" && !ut.includes(b.tekst)) ut.push(b.tekst);
  return ut;
}

export function Stillbilder({ kapitler, indeks, bla, tekster, spillAv, tekstApen, vekslTekst, fullskjermknapp }: {
  kapitler: { tittel: string }[];
  indeks: number;
  bla: (indeks: number) => void;
  /** Kapitlets tekster. */
  tekster: string[];
  spillAv: () => void;
  tekstApen: boolean;
  vekslTekst: () => void;
  fullskjermknapp: ReactNode;
}) {
  const n = kapitler.length;
  const k = kapitler[indeks];
  return (
    <div className="sn-stillbilder">
      <div className="sn-kontroller sn-sb-kontroller">
        {/* aria-disabled i stedet for disabled: knappen beholder fokus når du blar til første eller siste bilde. */}
        <button type="button" className="knapp tekst ikonknapp" aria-label="Forrige bilde" title="Forrige bilde (←)" aria-disabled={indeks <= 0} onClick={() => indeks > 0 && bla(indeks - 1)}>
          <IkonVenstre />
        </button>
        <span className="sn-sb-plass" aria-live="polite">
          <span className="tall">
            {indeks + 1} av {n}
          </span>
          {k?.tittel ? <span className="sn-sb-kapittel"> · {k.tittel}</span> : null}
        </span>
        <button type="button" className="knapp tekst ikonknapp" aria-label="Neste bilde" title="Neste bilde (→)" aria-disabled={indeks >= n - 1} onClick={() => indeks < n - 1 && bla(indeks + 1)}>
          <IkonHoyre />
        </button>
        <span className="mellom" />
        <button type="button" className="knapp tekst liten sn-sb-spill" title="Spill av filmen med bevegelse" onClick={spillAv}>
          <IkonSpill str={16} />
          Spill av
        </button>
        <button
          type="button"
          className={`knapp tekst liten sn-tekstknapp${tekstApen ? " pa" : ""}`}
          aria-pressed={tekstApen}
          aria-label="Vis som tekst (T)"
          title="Vis som tekst (T)"
          onClick={vekslTekst}
        >
          <IkonListe str={16} />
          <span className="sn-tekstknapp-ord">Tekst</span>
        </button>
        {fullskjermknapp}
      </div>
      {tekster.length > 0 && (
        <ul className="sn-sb-tekster" aria-label={`Tekstene i kapittel ${indeks + 1}`}>
          {tekster.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
