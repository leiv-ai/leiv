/*
 * Bilde i panelet: bildet tilpasses panelet på lerretet, med hvit bakgrunn
 * bak bildet i begge temaer. Nederst «Zoom ut», «Tilpass» og «Zoom inn» (25–400 %). Forstørret kan bildet dras. + og −
 * zoomer, 0 tilpasser, ⌘ eller Ctrl og rullehjulet zoomer, og på berøringsskjerm zoomer man med to fingre og
 * dobbelttrykker for å tilpasse. Små bilder forstørres ikke når de tilpasses.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { IkonForstorr, IkonZoomUt } from "../../../komponenter/Ikoner";
import { oppslag } from "../../oppslag";
import { Tilstandslinje, type Visningsprops } from "../felles";
import { visningsnavn } from "../../filtyper";

const MIN = 25;
const MAKS = 400;
const TRINN = [25, 33, 50, 67, 80, 100, 125, 150, 200, 300, 400];

export default function Bilde({ info, oktId, posisjon, settPosisjon, settMeta, feilet }: Visningsprops) {
  const scene = useRef<HTMLDivElement>(null);
  const [mal, settMal] = useState<{ b: number; h: number } | null>(info.bredde && info.hoyde ? { b: info.bredde, h: info.hoyde } : null);
  const [plass, settPlass] = useState({ b: 0, h: 0 });
  /** null: tilpasset. Ellers prosent. */
  const [zoom, settZoomRa] = useState<number | null>(posisjon.zoom ?? null);
  const [lastet, settLastet] = useState(false);
  const [feil, settFeil] = useState(false);
  const feiletUrl = useRef<string | null>(null);

  useEffect(() => {
    settMeta({ saeregent: info.bredde && info.hoyde ? `${info.bredde} × ${info.hoyde}` : undefined });
  }, [info.bredde, info.hoyde, settMeta]);

  useLayoutEffect(() => {
    const el = scene.current;
    if (!el) return;
    const mal = () => settPlass({ b: el.clientWidth, h: el.clientHeight });
    mal();
    const ro = new ResizeObserver(mal);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const luft = 40;
  const tilpasset = mal && plass.b ? Math.min(1, (plass.b - luft) / mal.b, (plass.h - luft) / mal.h) * 100 : 100;
  const vist = zoom ?? tilpasset;

  const settZoom = useCallback(
    (z: number | null, sentrum?: { x: number; y: number }) => {
      const el = scene.current;
      const gammel = zoom ?? tilpasset;
      const ny = z === null ? null : Math.round(Math.min(MAKS, Math.max(MIN, z)));
      settZoomRa(ny);
      settPosisjon({ zoom: ny ?? undefined });
      // Hold punktet under pekeren (eller midten) på samme sted.
      if (el && ny !== null && mal) {
        const c = sentrum ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
        const fx = (el.scrollLeft + c.x) / ((mal.b * gammel) / 100 + luft);
        const fy = (el.scrollTop + c.y) / ((mal.h * gammel) / 100 + luft);
        requestAnimationFrame(() => {
          el.scrollLeft = fx * ((mal.b * ny) / 100 + luft) - c.x;
          el.scrollTop = fy * ((mal.h * ny) / 100 + luft) - c.y;
        });
      }
    },
    [zoom, tilpasset, mal, settPosisjon],
  );
  const inn = () => settZoom(TRINN.find((t) => t > vist + 0.5) ?? MAKS);
  const ut = () => settZoom([...TRINN].reverse().find((t) => t < vist - 0.5) ?? MIN);

  // ⌘/Ctrl + rullehjul zoomer (passive: false, så siden ikke zoomer).
  useEffect(() => {
    const el = scene.current;
    if (!el) return;
    const hjul = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      settZoom(vist * Math.exp(-e.deltaY / 300), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener("wheel", hjul, { passive: false });
    return () => el.removeEventListener("wheel", hjul);
  }, [vist, settZoom]);

  // Dra når forstørret, og knip med to fingre.
  const pekere = useRef(new Map<number, { x: number; y: number }>());
  const knip = useRef<{ avstand: number; zoom: number } | null>(null);
  const dra = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const ned = (e: React.PointerEvent) => {
    pekere.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pekere.current.size === 2) {
      const [a, b] = [...pekere.current.values()];
      knip.current = { avstand: Math.hypot(a.x - b.x, a.y - b.y), zoom: vist };
      dra.current = null;
    } else if (zoom !== null && scene.current) {
      dra.current = { x: e.clientX, y: e.clientY, l: scene.current.scrollLeft, t: scene.current.scrollTop };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };
  const flytt = (e: React.PointerEvent) => {
    if (!pekere.current.has(e.pointerId)) return;
    pekere.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (knip.current && pekere.current.size === 2) {
      const [a, b] = [...pekere.current.values()];
      settZoom((knip.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / knip.current.avstand);
    } else if (dra.current && scene.current) {
      scene.current.scrollLeft = dra.current.l - (e.clientX - dra.current.x);
      scene.current.scrollTop = dra.current.t - (e.clientY - dra.current.y);
    }
  };
  const opp = (e: React.PointerEvent) => {
    pekere.current.delete(e.pointerId);
    if (pekere.current.size < 2) knip.current = null;
    if (!pekere.current.size) dra.current = null;
  };

  const tast = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") inn();
    else if (e.key === "-") ut();
    else if (e.key === "0") settZoom(null);
    else return;
    e.preventDefault();
  };

  if (feil) return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  const b = mal ? (mal.b * vist) / 100 : undefined;
  const h = mal ? (mal.h * vist) / 100 : undefined;
  return (
    <div className="fv-bildevisning">
      <div
        ref={scene}
        className={`fv-bilde-scene${zoom !== null ? " forstorret" : ""}`}
        tabIndex={0}
        aria-label={`${visningsnavn(info.navn)}${mal ? `, ${mal.b} × ${mal.h}` : ""}`}
        onKeyDown={tast}
        onPointerDown={ned}
        onPointerMove={flytt}
        onPointerUp={opp}
        onPointerCancel={opp}
        onDoubleClick={() => settZoom(zoom === null ? 100 : null)}
      >
        <div className="fv-bilde-flate" style={b && h ? { width: b + luft, height: h + luft } : undefined}>
          <img
            className={`fv-bilde${lastet ? " lastet" : ""}`}
            src={info.url}
            alt={visningsnavn(info.navn)}
            width={b ? Math.round(b) : undefined}
            height={h ? Math.round(h) : undefined}
            draggable={false}
            decoding="async"
            onLoad={(e) => {
              const i = e.currentTarget;
              if (!mal && i.naturalWidth) settMal({ b: i.naturalWidth, h: i.naturalHeight });
              settLastet(true);
            }}
            onError={() => {
              // Lenken kan ha gått ut: slå opp én gang til. Gir samme adresse feil igjen, kan bildet ikke vises.
              if (feiletUrl.current === info.url) {
                settFeil(true);
                feilet();
              } else {
                feiletUrl.current = info.url;
                oppslag.feilet(oktId, info.sti);
              }
            }}
          />
        </div>
      </div>
      <div className="fv-zoom" role="group" aria-label="Zoom">
        <button type="button" className="knapp tekst ikonknapp liten" aria-label="Zoom ut" title="Zoom ut" onClick={ut} disabled={vist <= MIN}>
          <IkonZoomUt str={17} />
        </button>
        <button type="button" className="knapp tekst liten fv-tilpass" onClick={() => settZoom(null)} aria-pressed={zoom === null} title={`${Math.round(vist)} %`}>
          Tilpass
        </button>
        <button type="button" className="knapp tekst ikonknapp liten" aria-label="Zoom inn" title="Zoom inn" onClick={inn} disabled={vist >= MAKS}>
          <IkonForstorr str={17} />
        </button>
      </div>
    </div>
  );
}
