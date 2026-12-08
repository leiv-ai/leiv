/*
 * Ett lysbilde (eller én PDF-side) i lysbildekortet og i PowerPoint-visningen, i det laget useLysbilder
 * har funnet:
 * - lag 1: bildet fra serveren (1280 px, eller miniatyren på 240 px),
 * - lag 2: gjengitt av aiden i en egen beholder, først når flaten er synlig,
 * - lag 3: tittelen og punktene som tekst på en hvit flate.
 * Lysbildet beholder sine egne farger i begge temaer. Størrelsen settes utenfra (`bredde`), og høyden følger forholdet.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Lysbilder } from "../lysbilder";
import type { Lysbildetekst } from "../typer";

/** Forholdet bredde/høyde for lysbilde `nr`. 16:9 når det ikke er kjent. */
export function forhold(l: Lysbilder, nr: number): number {
  const b = l.forhandsvisning?.bilder[nr - 1] ?? l.forhandsvisning?.miniatyrer[nr - 1];
  if (b?.bredde && b.hoyde) return b.bredde / b.hoyde;
  if (l.aiden?.bredde && l.aiden.hoyde) return l.aiden.bredde / l.aiden.hoyde;
  return 16 / 9;
}

/** Måler en boks (bredde og høyde i piksler) og følger endringer. Gir en ref-funksjon til elementet. */
export function useBoks(): [(el: HTMLElement | null) => void, { b: number; h: number }] {
  const [el, settEl] = useState<HTMLElement | null>(null);
  const [boks, settBoks] = useState({ b: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const mal = () => settBoks((f) => (f.b === el.clientWidth && f.h === el.clientHeight ? f : { b: el.clientWidth, h: el.clientHeight }));
    mal();
    const ro = new ResizeObserver(mal);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [settEl, boks];
}

/** Største størrelse med forholdet `r` som får plass i boksen. */
export function innenfor(boks: { b: number; h: number }, r: number): { b: number; h: number } {
  if (!boks.b) return { b: 0, h: 0 };
  if (!boks.h || boks.b / boks.h <= r) return { b: Math.floor(boks.b), h: Math.floor(boks.b / r) };
  return { b: Math.floor(boks.h * r), h: Math.floor(boks.h) };
}

function useSynlig(ref: RefObject<HTMLElement | null>, aktiv: boolean): boolean {
  const [synlig, settSynlig] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!aktiv || !el || synlig) return;
    if (typeof IntersectionObserver === "undefined") {
      settSynlig(true);
      return;
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && settSynlig(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, aktiv, synlig]);
  return synlig;
}

function Tekstlysbilde({ tekst, liten }: { tekst?: Lysbildetekst; liten?: boolean }) {
  if (liten) return <span className="fv-lb-tekst liten" aria-hidden="true">{tekst?.tittel}</span>;
  return (
    <span className="fv-lb-tekst" aria-hidden="true">
      {tekst?.tittel && <span className="fv-lb-tekst-tittel">{tekst.tittel}</span>}
      {tekst?.punkter.length ? (
        <span className="fv-lb-tekst-punkter">
          {tekst.punkter.slice(0, 8).map((p, i) => (
            <span key={i} className="fv-lb-tekst-punkt">
              {p}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

export interface LysbildeflateProps {
  l: Lysbilder;
  /** Fra 1. */
  nr: number;
  /** Bredden i piksler. Høyden følger forholdet. */
  bredde: number;
  /** Miniatyr: bruker miniatyrbildet og ingen tekst. */
  liten?: boolean;
  /** Alt-teksten («Lysbilde 4 av 12: tittel»). Tom for miniatyrer som står i en knapp med egen etikett. */
  alt: string;
  /** Teksten på lysbildet, for aria-describedby. */
  beskrevetAv?: string;
}

export function Lysbildeflate({ l, nr, bredde, liten, alt, beskrevetAv }: LysbildeflateProps) {
  const r = forhold(l, nr);
  const hoyde = Math.round(bredde / r);
  const flate = useRef<HTMLSpanElement>(null);
  const synlig = useSynlig(flate, l.lag === 2);
  const tekst = l.disposisjon?.lysbilder[nr - 1];

  // Lag 2: tegn lysbildet når flaten er synlig, og på nytt når bredden endres.
  useEffect(() => {
    const el = flate.current;
    if (l.lag !== 2 || !l.aiden || !el || !synlig || bredde < 8) return;
    const aiden = l.aiden;
    let fjern: () => void = () => {};
    const t = setTimeout(
      () => {
        el.replaceChildren();
        fjern = aiden.tegn(nr, el, bredde);
      },
      liten ? 0 : 30,
    );
    return () => {
      clearTimeout(t);
      fjern();
    };
  }, [l.lag, l.aiden, nr, bredde, synlig, liten]);

  const stil = { width: bredde, height: hoyde };
  const bilde = l.lag === 1 ? (liten ? l.forhandsvisning?.miniatyrer[nr - 1] ?? l.forhandsvisning?.bilder[nr - 1] : l.forhandsvisning?.bilder[nr - 1]) : undefined;
  return (
    <span
      ref={flate}
      className={`fv-lb${liten ? " liten" : ""}${l.lag === 3 ? " tekst" : ""}`}
      style={stil}
      role={alt && !bilde ? "img" : undefined}
      aria-label={alt && !bilde ? alt : undefined}
      aria-describedby={beskrevetAv}
    >
      {bilde ? (
        <img src={bilde.url} alt={alt} width={bredde} height={hoyde} draggable={false} decoding="async" aria-describedby={beskrevetAv} />
      ) : l.lag === 3 || (l.lag === 1 && !bilde) ? (
        <Tekstlysbilde tekst={tekst} liten={liten} />
      ) : null}
    </span>
  );
}
