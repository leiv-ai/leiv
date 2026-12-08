import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Nordlys } from "../../komponenter/Nordlys";
import { useVistTema } from "../../tema";
import { Bandmotiv } from "./Kursbilde";

/*
 * Nordlysbåndet øverst på sporsiden og modulsiden.
 *
 *   header.ku-band.ku-band-<variant>
 *     div.ku-band-himmel   klipper himmelen: nordlyset, modulens motiv og sløret bak teksten
 *     div.ku-band-innhold  tittelen og kontrollene (natt-verdiene står på kontrollene, ikke her)
 *     etter                landskapet på sporsiden
 *
 * Båndet selv klipper ikke, så popoverne fra verktøyraden kan gå ut over det. Nordlyset står stille når båndet er rullet
 * helt ut av syne. I lyst tema er himmelen en lys vinterhimmel uten nordlys (klassen «dag», kurs-natt.css).
 */
export function Band({ variant, motiv, etter, children }: {
  variant: "spor" | "modul";
  /** Modul-id-en til motivet til høyre i båndet (modulsiden). Uten motiv mens modulen lastes og ved 404. */
  motiv?: string;
  /** Det som står nederst i båndet, etter innholdet (landskapet). */
  etter?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const iSyne = useISyne(ref);
  const dag = useVistTema() === "lys";
  return (
    <header ref={ref} className={`ku-band ku-band-${variant}${dag ? " dag" : ""}`}>
      <div className="ku-band-himmel" aria-hidden="true">
        {!dag && <Nordlys pause={!iSyne} />}
        {motiv && <Bandmotiv id={motiv} />}
        <div className="ku-band-slor" />
      </div>
      <div className="ku-band-innhold">{children}</div>
      {etter}
    </header>
  );
}

/** Om elementet er synlig i vinduet (IntersectionObserver, terskel 0). Uten observatøren regnes det som synlig. */
export function useISyne(ref: RefObject<HTMLElement | null>): boolean {
  const [iSyne, settISyne] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observator = new IntersectionObserver((oppforinger) => {
      const siste = oppforinger[oppforinger.length - 1];
      if (siste) settISyne(siste.isIntersecting);
    }, { threshold: 0 });
    observator.observe(el);
    return () => observator.disconnect();
  }, [ref]);
  return iSyne;
}
