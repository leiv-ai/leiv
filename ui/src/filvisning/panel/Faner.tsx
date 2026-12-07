/*
 * Fanene i panelet «Filer».
 * - Første fane er alltid «Alle filer» (mappeikon). Den kan ikke lukkes.
 * - En fane har filtypeikon og navn (høyst 150 px), og en grå prikk når filen er endret siden du så den.
 * - × står på den aktive fanen og ved peker eller fokus. Midtklikk og Delete lukker også.
 * - `role="tablist"`: ← og → flytter (og aktiverer), Home og End går til første og siste, Enter og mellomrom aktiverer.
 * - Hver fane er en ramme (`role="presentation"`) med selve fanen (`role="tab"`) og × ved siden av. × kan ikke ligge inni
 *   fanen (axe: nested-interactive), og en synlig knapp i fanelisten er ikke lov (aria-required-children). × er derfor
 *   bare for pekeren (`aria-hidden`, `tabIndex={-1}`). Med tastatur og skjermleser lukker Delete fanen
 *   (`aria-keyshortcuts`), slik det var før.
 * - Får ikke fanene plass, ruller stripen sidelengs, og ⌄ viser en liste over alle fanene.
 * - Til høyre: Utvid / Gjenopprett og Lukk.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IkonFullskjerm, IkonFullskjermAv, IkonKryss, IkonMappe, IkonPil2 } from "../../komponenter/Ikoner";
import { filnavn, ikonklasse, visningsnavn } from "../filtyper";
import { fanenokkel, type Fane } from "./oppsett";

export interface Fanevisning extends Fane {
  /** Endret siden du så den: grå prikk. */
  endret: boolean;
}

/** id-en til en fane (aria-controls og aria-labelledby). */
export const faneId = (panelId: string, nokkel: string) => `${panelId}-fane-${nokkel === "" ? "alle" : encodeURIComponent(nokkel).replace(/%/g, "_")}`;

export function Faner({
  panelId,
  faner,
  aktiv,
  aktiver,
  lukkFane,
  utvidet,
  settUtvidet,
  lukk,
  fokus,
}: {
  panelId: string;
  faner: Fanevisning[];
  aktiv: string;
  aktiver: (nokkel: string) => void;
  lukkFane: (nokkel: string) => void;
  utvidet: boolean;
  settUtvidet: (u: boolean) => void;
  lukk: () => void;
  /** Øker når en fil åpnes: den aktive fanen får fokus. */
  fokus: number;
}) {
  const rad = useRef<HTMLDivElement>(null);
  const [flyter, settFlyter] = useState(false);
  const [liste, settListe] = useState(false);
  const listeRamme = useRef<HTMLDivElement>(null);
  const nokler = ["", ...faner.map(fanenokkel)];

  // Får fanene plass? Ellers ⌄ og en uttoning mot høyre.
  useLayoutEffect(() => {
    const el = rad.current;
    if (!el) return;
    const mal = () => settFlyter(el.scrollWidth > el.clientWidth + 1);
    mal();
    const ro = new ResizeObserver(mal);
    ro.observe(el);
    return () => ro.disconnect();
  }, [faner.length]);

  // Den aktive fanen er alltid synlig, med × (hele rammen).
  useEffect(() => {
    const el = rad.current?.querySelector<HTMLElement>(`[aria-selected="true"]`);
    (el?.closest<HTMLElement>(".fv-faneramme") ?? el)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [aktiv, faner.length]);

  // Når en fil åpnes, får fanen fokus (synlig bare med tastatur, via :focus-visible).
  const forsteFokus = useRef(fokus);
  useEffect(() => {
    if (fokus === forsteFokus.current) return;
    rad.current?.querySelector<HTMLElement>(`[aria-selected="true"]`)?.focus({ preventScroll: true });
  }, [fokus]);

  useEffect(() => {
    if (!liste) return;
    const klikk = (e: PointerEvent) => {
      if (listeRamme.current && !listeRamme.current.contains(e.target as Node)) settListe(false);
    };
    document.addEventListener("pointerdown", klikk);
    return () => document.removeEventListener("pointerdown", klikk);
  }, [liste]);

  const flyttFokus = (fra: string, steg: number | "forst" | "sist") => {
    const i = nokler.indexOf(fra);
    const til = steg === "forst" ? 0 : steg === "sist" ? nokler.length - 1 : (i + steg + nokler.length) % nokler.length;
    const n = nokler[til];
    aktiver(n);
    requestAnimationFrame(() => document.getElementById(faneId(panelId, n))?.focus());
  };

  const tast = (e: React.KeyboardEvent, nokkel: string) => {
    if (e.key === "ArrowRight") flyttFokus(nokkel, 1);
    else if (e.key === "ArrowLeft") flyttFokus(nokkel, -1);
    else if (e.key === "Home") flyttFokus(nokkel, "forst");
    else if (e.key === "End") flyttFokus(nokkel, "sist");
    else if (e.key === "Enter" || e.key === " ") aktiver(nokkel);
    else if ((e.key === "Delete" || e.key === "Backspace") && nokkel !== "") {
      const i = nokler.indexOf(nokkel);
      lukkFane(nokkel);
      const neste = nokler[i + 1] ?? nokler[i - 1] ?? "";
      requestAnimationFrame(() => (document.getElementById(faneId(panelId, neste)) ?? document.getElementById(faneId(panelId, "")))?.focus());
    } else return;
    e.preventDefault();
  };

  return (
    <div className="fv-faner">
      <div ref={rad} className={`fv-fanerad${flyter ? " flyter" : ""}`} role="tablist" aria-label="Åpne filer">
        <div className={`fv-faneramme hjem${aktiv === "" ? " aktiv" : ""}`} role="presentation" onClick={() => aktiver("")}>
          <div
            id={faneId(panelId, "")}
            role="tab"
            aria-selected={aktiv === ""}
            aria-controls={`${panelId}-innhold`}
            tabIndex={aktiv === "" ? 0 : -1}
            className={`fv-fane hjem${aktiv === "" ? " aktiv" : ""}`}
            aria-label="Alle filer"
            title="Alle filer"
            onKeyDown={(e) => tast(e, "")}
          >
            <IkonMappe str={17} />
          </div>
        </div>
        {faner.map((f) => {
          const n = fanenokkel(f);
          const navn = visningsnavn(filnavn(f.sti));
          const ikon = ikonklasse(navn);
          const er = aktiv === n;
          return (
            // Klikk hvor som helst i rammen aktiverer fanen, og midtklikk lukker den (som før).
            <div
              key={n}
              className={`fv-faneramme${er ? " aktiv" : ""}`}
              role="presentation"
              onClick={() => aktiver(n)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  lukkFane(n);
                }
              }}
            >
              <div
                id={faneId(panelId, n)}
                role="tab"
                aria-selected={er}
                aria-controls={`${panelId}-innhold`}
                tabIndex={er ? 0 : -1}
                aria-keyshortcuts="Delete"
                className={`fv-fane${er ? " aktiv" : ""}`}
                title={visningsnavn(f.sti)}
                onKeyDown={(e) => tast(e, n)}
              >
                <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
                  {ikon.kort}
                </span>
                <span className="fv-fane-navn">{navn}</span>
                {f.endret && !er && <span className="fv-fane-prikk" role="img" aria-label="Endret" />}
              </div>
              <button
                type="button"
                className="fv-fane-lukk"
                tabIndex={-1}
                aria-hidden="true"
                title="Lukk fane"
                onClick={(e) => {
                  e.stopPropagation();
                  lukkFane(n);
                }}
              >
                <IkonKryss str={13} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="fv-faner-hoyre">
        {flyter && (
          <div className="fv-faneliste-ramme" ref={listeRamme}>
            <button
              type="button"
              className={`knapp tekst ikonknapp liten fv-ikonknapp${liste ? " aktiv" : ""}`}
              aria-label="Alle åpne filer"
              title="Alle åpne filer"
              aria-haspopup="menu"
              aria-expanded={liste}
              onClick={() => settListe(!liste)}
            >
              <IkonPil2 str={16} />
            </button>
            {liste && (
              <FaneMeny
                faner={faner}
                aktiv={aktiv}
                velg={(n) => {
                  settListe(false);
                  aktiver(n);
                  requestAnimationFrame(() => document.getElementById(faneId(panelId, n))?.focus());
                }}
                lukk={() => settListe(false)}
              />
            )}
          </div>
        )}
        <button
          type="button"
          className="knapp tekst ikonknapp liten fv-ikonknapp"
          aria-label={utvidet ? "Gjenopprett" : "Utvid"}
          title={utvidet ? "Gjenopprett" : "Utvid"}
          onClick={() => settUtvidet(!utvidet)}
        >
          {utvidet ? <IkonFullskjermAv str={16} /> : <IkonFullskjerm str={16} />}
        </button>
        <button type="button" className="knapp tekst ikonknapp liten fv-ikonknapp" aria-label="Lukk" title="Lukk" onClick={lukk}>
          <IkonKryss str={17} />
        </button>
      </div>
    </div>
  );
}

/** Listen over åpne filer (⌄ i fanestripen og ved filnavnet på mobil), med «Alle filer» først. */
export function FaneMeny({ faner, aktiv, velg, lukk }: { faner: Fane[]; aktiv: string; velg: (nokkel: string) => void; lukk: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus() ?? ref.current?.querySelector<HTMLElement>("[role='menuitemradio']")?.focus();
  }, []);
  const tast = (e: React.KeyboardEvent) => {
    const alle = [...(ref.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? [])];
    const i = alle.indexOf(document.activeElement as HTMLElement);
    const til = (n: number) => {
      e.preventDefault();
      alle[(n + alle.length) % alle.length]?.focus();
    };
    if (e.key === "ArrowDown") til(i + 1);
    else if (e.key === "ArrowUp") til(i - 1);
    else if (e.key === "Home") til(0);
    else if (e.key === "End") til(alle.length - 1);
    else if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
      lukk();
    }
  };
  const punkt = (n: string, navn: string, ikon: React.ReactNode) => (
    <button key={n || "alle"} type="button" role="menuitemradio" aria-checked={aktiv === n} tabIndex={-1} onClick={() => velg(n)}>
      {ikon}
      <span className="fv-faneliste-navn">{navn}</span>
    </button>
  );
  return (
    <div ref={ref} className="popover fv-faneliste" role="menu" aria-label="Åpne filer" onKeyDown={tast}>
      {punkt("", "Alle filer", <IkonMappe str={16} />)}
      {faner.map((f) => {
        const navn = visningsnavn(filnavn(f.sti));
        const ikon = ikonklasse(navn);
        return punkt(
          fanenokkel(f),
          navn,
          <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
            {ikon.kort}
          </span>,
        );
      })}
    </div>
  );
}
