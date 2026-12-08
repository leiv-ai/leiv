import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { holdInnenfor } from "../plassering";
import { IkonHjelp, IkonInfo } from "./Ikoner";

/** Holder en åpen boble innenfor vinduet (og beholdere som klipper), også når vinduet endrer størrelse. */
export function useHoldInnenfor(boble: RefObject<HTMLElement | null>, apen: boolean) {
  useLayoutEffect(() => {
    const el = boble.current;
    if (!apen || !el) return;
    const plasser = () => holdInnenfor(el);
    plasser();
    // Nederst i en dialog som ruller: rull akkurat nok til at hele boblen vises.
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    window.addEventListener("resize", plasser);
    return () => window.removeEventListener("resize", plasser);
  }, [boble, apen]);
}

/** Et trykk åpner forklaringen. Korte hjelpetekster kan også vises ved musepeking og tastaturfokus. */
export function InfoKnapp({ children, etikett = "Mer informasjon", klasse = "", ikon, forhandsvis = false }: {
  children: ReactNode;
  etikett?: string;
  klasse?: string;
  /** Annet ikon enn ⓘ, f.eks. hengelås for personvern. */
  ikon?: ReactNode;
  /** Vis korte forklaringer også ved musepeking og tastaturfokus. */
  forhandsvis?: boolean;
}) {
  const [visning, settVisning] = useState<"lukket" | "forhandsvisning" | "festet">("lukket");
  const apen = visning !== "lukket";
  const id = useId();
  const rot = useRef<HTMLSpanElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const boble = useRef<HTMLSpanElement>(null);
  useHoldInnenfor(boble, apen);
  const visKort = () => settVisning((v) => v === "lukket" ? "forhandsvisning" : v);
  const skjulKort = () => settVisning((v) => v === "forhandsvisning" ? "lukket" : v);

  useEffect(() => {
    if (!apen) return;
    const ute = (e: PointerEvent) => {
      if (rot.current && !rot.current.contains(e.target as Node)) settVisning("lukket");
    };
    const lukkMedEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      settVisning("lukket");
    };
    document.addEventListener("pointerdown", ute, true);
    if (forhandsvis) document.addEventListener("keydown", lukkMedEscape, true);
    return () => {
      document.removeEventListener("pointerdown", ute, true);
      document.removeEventListener("keydown", lukkMedEscape, true);
    };
  }, [apen, forhandsvis]);

  return (
    <span
      ref={rot}
      className={`info${forhandsvis ? " info-forhandsvis" : ""}${klasse ? ` ${klasse}` : ""}`}
      onPointerEnter={forhandsvis ? (e) => { if (e.pointerType === "mouse") visKort(); } : undefined}
      onPointerLeave={forhandsvis ? () => { if (!knapp.current?.matches(":focus-visible")) skjulKort(); } : undefined}
      onBlur={forhandsvis ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) settVisning("lukket"); } : undefined}
    >
      <button
        ref={knapp}
        type="button"
        className="info-knapp"
        aria-label={etikett}
        aria-expanded={apen}
        aria-controls={apen ? id : undefined}
        aria-describedby={forhandsvis ? id : undefined}
        title={forhandsvis ? undefined : etikett}
        onFocus={forhandsvis ? (e) => { if (e.currentTarget.matches(":focus-visible")) visKort(); } : undefined}
        onClick={() => settVisning((v) => v === "festet" ? "lukket" : "festet")}
        onKeyDown={(e) => {
          if (e.key === "Escape" && apen) {
            e.stopPropagation();
            settVisning("lukket");
          }
        }}
      >
        {ikon ?? (forhandsvis ? <IkonHjelp /> : <IkonInfo />)}
      </button>
      {(apen || forhandsvis) && (
        <span
          ref={boble}
          id={id}
          hidden={!apen}
          role={forhandsvis ? "tooltip" : "note"}
          className="info-boble"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              settVisning("lukket");
              knapp.current?.focus();
            }
          }}
        >
          {children}
        </span>
      )}
    </span>
  );
}
