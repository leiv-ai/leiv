/*
 * Forstørr (lysboks) for bilder i svaret. Mørkt slør i begge
 * temaer, bildet tilpasset vinduet, zoom 25–400 % med knapper, ⌘/Ctrl + rullehjul og knip, og dra når bildet er
 * forstørret. ← og → blar mellom bildene i samme svar. Esc lukker, og fokus går tilbake dit det var. Fokus holdes inne.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Filinfo } from "../../../filvisning/typer";
import { IkonForstorr, IkonHoyre, IkonKryss, IkonLastNed, IkonVenstre, IkonZoomUt } from "../../Ikoner";
import { IkonVisIFiler } from "./ikoner";
import { visningsnavn } from "../../../filvisning/filtyper";

export interface Lysboksbilde {
  info: Filinfo;
  tittel?: string;
  alt?: string;
}

const MIN = 0.25;
const MAKS = 4;
const STEG = 1.25;
/** Små bilder forstørres høyst så mye når de tilpasses vinduet. */
const MAKS_TILPASS = 2;
const FOKUSERBARE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

const begrens = (s: number) => Math.min(MAKS, Math.max(MIN, s));

export function Lysboks({ bilder, start, lukk, vis }: {
  bilder: Lysboksbilde[];
  start: number;
  lukk: () => void;
  /** «Vis i Filer». */
  vis: (info: Filinfo) => void;
}) {
  const [indeks, settIndeks] = useState(() => Math.min(Math.max(0, start), bilder.length - 1));
  /** null: tilpasset vinduet. */
  const [zoom, settZoom] = useState<number | null>(null);
  const [flytt, settFlytt] = useState({ x: 0, y: 0 });
  const [flate, settFlate] = useState({ b: 0, h: 0 });
  const dialog = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const pekere = useRef(new Map<number, { x: number; y: number }>());
  const knip = useRef<{ avstand: number; skala: number } | null>(null);
  const dra = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const [forrigeFokus] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));

  const bilde = bilder[indeks];
  const info = bilde?.info;
  const bredde = info?.bredde ?? 1200;
  const hoyde = info?.hoyde ?? 800;
  const tilpass = flate.b && flate.h ? Math.min(MAKS_TILPASS, flate.b / bredde, flate.h / hoyde) : 1;
  const skala = zoom ?? tilpass;
  const forstorret = skala > tilpass + 0.001;

  // Flaten bildet tilpasses (scenen minus luft rundt). Med flere bilder og bred skjerm får pilene ‹ › egen plass ved
  // siden av bildet, så de ikke dekker aksene i en figur. På smale skjermer fyller bildet bredden, og pilene ligger over.
  const flere = bilder.length > 1;
  useLayoutEffect(() => {
    const el = scene.current;
    if (!el) return;
    const mal = () => {
      const luft = flere && el.clientWidth >= 700 ? 136 : 48;
      settFlate({ b: Math.max(40, el.clientWidth - luft), h: Math.max(40, el.clientHeight - 32) });
    };
    mal();
    const obs = new ResizeObserver(mal);
    obs.observe(el);
    return () => obs.disconnect();
  }, [flere]);

  const tilbakestill = useCallback(() => {
    settZoom(null);
    settFlytt({ x: 0, y: 0 });
  }, []);
  const bla = useCallback(
    (retning: number) => {
      if (bilder.length < 2) return;
      settIndeks((i) => (i + retning + bilder.length) % bilder.length);
      tilbakestill();
    },
    [bilder.length, tilbakestill],
  );
  /** Ny skala med et fast punkt (relativt til midten av scenen), så det under pekeren blir stående. */
  const zoomTil = useCallback(
    (ny: number, punkt = { x: 0, y: 0 }) => {
      const s = begrens(ny);
      settFlytt((f) => ({ x: punkt.x - ((punkt.x - f.x) * s) / skala, y: punkt.y - ((punkt.y - f.y) * s) / skala }));
      settZoom(s);
    },
    [skala],
  );

  // Fokus inn i dialogen, og tilbake dit det var når den lukkes.
  useEffect(() => {
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (forrigeFokus?.isConnected) forrigeFokus.focus({ preventScroll: true });
    };
  }, [forrigeFokus]);

  // ⌘/Ctrl + rullehjul og knip på pekeflaten (gir ctrlKey) zoomer. Må være en lytter som ikke er passiv.
  useEffect(() => {
    const el = scene.current;
    if (!el) return;
    const hjul = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTil(skala * Math.exp(-e.deltaY / 300), { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 });
    };
    el.addEventListener("wheel", hjul, { passive: false });
    return () => el.removeEventListener("wheel", hjul);
  }, [skala, zoomTil]);

  const tast = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      lukk();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      bla(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      bla(1);
    } else if (e.key === "+" || e.key === "=") zoomTil(skala * STEG);
    else if (e.key === "-") zoomTil(skala / STEG);
    else if (e.key === "0") tilbakestill();
    else if (e.key === "Tab") {
      const alle = [...(dialog.current?.querySelectorAll<HTMLElement>(FOKUSERBARE) ?? [])];
      if (!alle.length) return;
      const i = alle.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        alle[alle.length - 1].focus();
      } else if (!e.shiftKey && i === alle.length - 1) {
        e.preventDefault();
        alle[0].focus();
      }
    }
  };

  /* ---------- Dra og knip ---------- */
  const ned = (e: ReactPointerEvent) => {
    // Pilene ligger i scenen: et klikk på dem skal ikke fanges (da kommer ikke klikket fram til knappen).
    if ((e.target as HTMLElement).closest("button")) return;
    pekere.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (pekere.current.size === 2) {
      const [a, b] = [...pekere.current.values()];
      knip.current = { avstand: Math.hypot(a.x - b.x, a.y - b.y), skala };
      dra.current = null;
    } else if (forstorret) dra.current = { x: e.clientX, y: e.clientY, fx: flytt.x, fy: flytt.y };
  };
  const beveg = (e: ReactPointerEvent) => {
    if (!pekere.current.has(e.pointerId)) return;
    pekere.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (knip.current && pekere.current.size === 2) {
      const [a, b] = [...pekere.current.values()];
      const avstand = Math.hypot(a.x - b.x, a.y - b.y);
      if (knip.current.avstand > 0) settZoom(begrens((knip.current.skala * avstand) / knip.current.avstand));
    } else if (dra.current) {
      settFlytt({ x: dra.current.fx + e.clientX - dra.current.x, y: dra.current.fy + e.clientY - dra.current.y });
    }
  };
  const opp = (e: ReactPointerEvent) => {
    pekere.current.delete(e.pointerId);
    if (pekere.current.size < 2) knip.current = null;
    if (pekere.current.size === 0) dra.current = null;
  };

  if (!info) return null;
  const teller = bilder.length > 1 ? ` · ${indeks + 1} av ${bilder.length}` : "";

  return createPortal(
    <div className="svar-lysboks" onMouseDown={(e) => e.target === e.currentTarget && lukk()}>
      <div ref={dialog} className="svar-lysboks-dialog" role="dialog" aria-modal="true" aria-label={`Forstørret bilde: ${visningsnavn(info.navn)}`} tabIndex={-1} onKeyDown={tast}>
        <div className="svar-lysboks-topp">
          <span className="svar-lysboks-tittel" title={visningsnavn(info.sti)}>
            {visningsnavn(info.navn)}
            {teller}
          </span>
          <button
            type="button"
            className="svar-lysboks-knapp med-tekst"
            onClick={() => {
              vis(info);
              lukk();
            }}
          >
            <IkonVisIFiler str={17} />
            <span>Vis i Filer</span>
          </button>
          <a className="svar-lysboks-knapp" href={info.nedlasting} download={info.navn} aria-label="Last ned" title="Last ned">
            <IkonLastNed str={18} />
          </a>
          <button type="button" className="svar-lysboks-knapp" aria-label="Lukk" title="Lukk (Esc)" onClick={lukk}>
            <IkonKryss str={18} />
          </button>
        </div>
        <div
          ref={scene}
          className={`svar-lysboks-scene${forstorret ? " forstorret" : ""}`}
          onPointerDown={ned}
          onPointerMove={beveg}
          onPointerUp={opp}
          onPointerCancel={opp}
          onDoubleClick={(e) => {
            if (forstorret) tilbakestill();
            else {
              const r = e.currentTarget.getBoundingClientRect();
              zoomTil(tilpass * 2, { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 });
            }
          }}
          onMouseDown={(e) => {
            // Klikk på sløret rundt bildet lukker, som i andre lysbokser.
            if (e.target === e.currentTarget && !forstorret) lukk();
          }}
        >
          <img
            key={info.url}
            className="svar-lysboks-bilde"
            src={info.url}
            alt={bilde.alt || `Bilde: ${visningsnavn(info.navn)}`}
            draggable={false}
            style={{ width: bredde * skala, height: hoyde * skala, transform: `translate(-50%, -50%) translate(${flytt.x}px, ${flytt.y}px)` }}
          />
          {bilder.length > 1 && (
            <>
              <button type="button" className="svar-lysboks-pil venstre" aria-label="Forrige bilde" title="Forrige bilde" onClick={() => bla(-1)}>
                <IkonVenstre str={20} />
              </button>
              <button type="button" className="svar-lysboks-pil hoyre" aria-label="Neste bilde" title="Neste bilde" onClick={() => bla(1)}>
                <IkonHoyre str={20} />
              </button>
            </>
          )}
        </div>
        <div className="svar-lysboks-bunn">
          <span className="svar-lysboks-figurtekst">{bilde.tittel}</span>
          <div className="svar-lysboks-zoom">
            <button type="button" className="svar-lysboks-knapp" aria-label="Zoom ut" title="Zoom ut" onClick={() => zoomTil(skala / STEG)} disabled={skala <= MIN + 0.001}>
              <IkonZoomUt str={18} />
            </button>
            <button type="button" className="svar-lysboks-knapp med-tekst" onClick={tilbakestill} aria-pressed={zoom === null}>
              Tilpass
            </button>
            <button type="button" className="svar-lysboks-knapp" aria-label="Zoom inn" title="Zoom inn" onClick={() => zoomTil(skala * STEG)} disabled={skala >= MAKS - 0.001}>
              <IkonForstorr str={18} />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
