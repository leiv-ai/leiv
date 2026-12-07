/*
 * Kanten mellom samtalen og Filer: dra for å endre bredden, ← og → gir
 * 24 px per trykk, og dobbeltklikk tilbakestiller. `role="separator"` med verdiene for skjermlesere. Treffsonen er 8 px
 * over hårstreken, og streken blir sterkere ved peker.
 */
import { useRef } from "react";
import { STEG } from "./oppsett";

export function Kant({ bredde, min, maks, sett, tilbakestill }: { bredde: number; min: number; maks: number; sett: (b: number, lagre: boolean) => void; tilbakestill: () => void }) {
  const dra = useRef<{ x: number; b: number } | null>(null);
  return (
    <div
      className="fv-kant"
      role="separator"
      aria-orientation="vertical"
      aria-label="Bredden på Filer"
      title="Dra for å endre bredden"
      aria-valuenow={Math.round(bredde)}
      aria-valuemin={min}
      aria-valuemax={maks}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dra.current = { x: e.clientX, b: bredde };
        e.currentTarget.setPointerCapture(e.pointerId);
        document.documentElement.classList.add("fv-drar");
      }}
      onPointerMove={(e) => {
        if (!dra.current) return;
        sett(dra.current.b + (dra.current.x - e.clientX), false);
      }}
      onPointerUp={(e) => {
        if (!dra.current) return;
        sett(dra.current.b + (dra.current.x - e.clientX), true);
        dra.current = null;
        document.documentElement.classList.remove("fv-drar");
      }}
      onPointerCancel={() => {
        dra.current = null;
        document.documentElement.classList.remove("fv-drar");
      }}
      onDoubleClick={tilbakestill}
      onKeyDown={(e) => {
        // Kanten står til venstre for Filer: ← gjør panelet bredere.
        if (e.key === "ArrowLeft") sett(bredde + STEG, true);
        else if (e.key === "ArrowRight") sett(bredde - STEG, true);
        else if (e.key === "Home") sett(maks, true);
        else if (e.key === "End") sett(min, true);
        else if (e.key === "Enter") tilbakestill();
        else return;
        e.preventDefault();
      }}
    />
  );
}
