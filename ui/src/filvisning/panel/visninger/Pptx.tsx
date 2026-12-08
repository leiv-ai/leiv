/*
 * PowerPoint i panelet: lysbildene i lag 1, 2 eller 3 (lysbilder.ts).
 * - Miniatyrkolonne (80 × 45, nummerert) når panelet er minst 520 px, ellers en stripe under lysbildet.
 * - «Lysbilde 4 av 12» med ‹ og ›, «Notater» sammenfoldet under (husket), og «Disposisjon» i kontrollraden.
 * - Taster: ← → PageUp PageDown Home End, og N for notater. Sveip bytter lysbilde på berøringsskjerm.
 * - Lag 1 uten rastrering: PDF-en fra LibreOffice i en <iframe>.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { IkonHoyre, IkonInfo, IkonListe, IkonPil2, IkonVenstre } from "../../../komponenter/Ikoner";
import { antallTekst, visningsnavn } from "../../filtyper";
import { useLysbilder, type Lysbilder } from "../../lysbilder";
import { lesNotaterApne, lagreNotaterApne, lysbildeAlt } from "../oppsett";
import { Henter, Kontrollrad, Tilstandslinje, type Visningsprops } from "../felles";
import { Lysbildeflate, forhold, innenfor, useBoks } from "../Lysbildeflate";
import { PdfRamme } from "./Pdf";

export const GJENGITT_TITTEL = "Gjengitt av Leiv – kan avvike litt fra PowerPoint";
export const FORENKLET_TITTEL = "Leiv viser teksten i presentasjonen. Med LibreOffice installert vises lysbildene slik de ser ut.";

/** «Lager forhåndsvisning …» og så «3 av 12». */
export function Lagerlinje({ l }: { l: Lysbilder }) {
  return <Tilstandslinje spinner tekst={l.fremdrift ? `Lager forhåndsvisning … ${l.fremdrift.ferdig} av ${l.fremdrift.av}` : "Lager forhåndsvisning …"} />;
}

/** «Forenklet visning» med ⓘ (lag 3). */
export function Forenklet() {
  return (
    <span className="fv-forenklet" title={FORENKLET_TITTEL}>
      Forenklet visning
      <span className="fv-forenklet-ikon" role="img" aria-label={FORENKLET_TITTEL}>
        <IkonInfo str={14} />
      </span>
    </span>
  );
}

function Miniatyr({ l, nr, valgt, gaTil, bredde }: { l: Lysbilder; nr: number; valgt: boolean; gaTil: (n: number) => void; bredde: number }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (valgt) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [valgt]);
  const r = forhold(l, nr);
  const boks = innenfor({ b: bredde, h: Math.round((bredde * 9) / 16) }, r);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        className={`fv-miniatyr${valgt ? " valgt" : ""}`}
        aria-label={lysbildeAlt(nr, l.antall, l.disposisjon?.lysbilder[nr - 1]?.tittel)}
        aria-current={valgt || undefined}
        onClick={() => gaTil(nr)}
      >
        <span className="fv-miniatyr-nr" aria-hidden="true">
          {nr}
        </span>
        <span className="fv-miniatyr-ramme" style={{ width: bredde, height: Math.round((bredde * 9) / 16) }}>
          <Lysbildeflate l={l} nr={nr} bredde={boks.b} liten alt="" />
        </span>
      </button>
    </li>
  );
}

function Disposisjonsliste({ l, gaTil }: { l: Lysbilder; gaTil: (n: number) => void }) {
  if (!l.disposisjon) return <Henter />;
  return (
    <ol className="fv-disposisjon">
      {l.disposisjon.lysbilder.map((s) => (
        <li key={s.nr}>
          <button type="button" className="fv-disposisjon-lysbilde" onClick={() => gaTil(s.nr)}>
            <span className="fv-disposisjon-nr">{s.nr}</span>
            <span className="fv-disposisjon-tekst">
              <span className="fv-disposisjon-tittel">{s.tittel || `Lysbilde ${s.nr}`}</span>
              {s.punkter.length > 0 && (
                <span className="fv-disposisjon-punkter">
                  {s.punkter.map((p, i) => (
                    <span key={i}>{p}</span>
                  ))}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export default function Pptx({ info, oktId, posisjon, settPosisjon, smal, mobil, settMeta, feilet }: Visningsprops) {
  const l = useLysbilder(oktId, info, { sider: "alle" });
  const antall = l.antall;
  const [nr, settNr] = useState(() => Math.max(1, posisjon.side ?? 1));
  const [disposisjon, settDisposisjon] = useState(false);
  const [notater, settNotater] = useState(lesNotaterApne);
  const [scene, boks] = useBoks();
  const beskrivelse = useId();
  const notatId = useId();

  // Færre lysbilder enn før: vis det siste.
  const vist = antall ? Math.min(nr, antall) : nr;
  const gaTil = useCallback(
    (n: number) => {
      const ny = Math.max(1, antall ? Math.min(n, antall) : n);
      settNr(ny);
      settPosisjon({ side: ny });
    },
    [antall, settPosisjon],
  );

  useEffect(() => {
    if (l.lag === 2) settMeta({ saeregent: antall ? antallTekst("pptx", antall) : undefined, tittel: GJENGITT_TITTEL });
    else settMeta({ saeregent: antall ? antallTekst("pptx", antall) : undefined });
  }, [l.lag, antall, settMeta]);
  useEffect(() => {
    if (l.tilstand === "feil") feilet();
  }, [l.tilstand, feilet]);

  const veksleNotater = () => {
    settNotater((n) => {
      lagreNotaterApne(!n);
      return !n;
    });
  };

  const tast = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea")) return;
    const k = e.key;
    if (k === "ArrowRight" || k === "PageDown") gaTil(vist + 1);
    else if (k === "ArrowLeft" || k === "PageUp") gaTil(vist - 1);
    else if (k === "Home") gaTil(1);
    else if (k === "End") gaTil(antall || vist);
    else if (k === "n" || k === "N") veksleNotater();
    else return;
    e.preventDefault();
  };

  // Sveip til siden bytter lysbilde.
  const sveip = useRef<{ x: number; y: number } | null>(null);
  const ned = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") sveip.current = { x: e.clientX, y: e.clientY };
  };
  const opp = (e: React.PointerEvent) => {
    const s = sveip.current;
    sveip.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) gaTil(vist + (dx < 0 ? 1 : -1));
  };

  const tekst = l.disposisjon?.lysbilder[vist - 1];
  const notat = tekst?.notater?.trim();
  const harBilder = l.lag === 1 && l.forhandsvisning?.bilder.some(Boolean);
  const pdfUten = l.lag === 1 && !harBilder && l.forhandsvisning?.pdf;
  const r = forhold(l, vist);
  // Lysbildet fyller bredden, men gir plass til telleren, stripen og overskriften «Notater» under seg.
  const storBoks = useMemo(() => {
    const luft = mobil ? 24 : 32;
    const under = 44 + (smal ? 58 : 0) + (notat ? 52 : 0);
    return innenfor({ b: Math.max(0, boks.b - luft), h: Math.max(140, boks.h - luft - under) }, r);
  }, [boks, r, mobil, smal, notat]);

  if (!l.lag) {
    if (l.tilstand === "lager") return <Lagerlinje l={l} />;
    if (l.tilstand === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;
    return <Henter />;
  }

  const kontroller = (
    <Kontrollrad>
      {l.lag === 3 && <Forenklet />}
      <span className="fv-kontroller-fyll" />
      <button type="button" className="knapp tekst liten fv-kontrollknapp" aria-pressed={disposisjon} onClick={() => settDisposisjon(!disposisjon)}>
        <IkonListe str={15} />
        Disposisjon
      </button>
    </Kontrollrad>
  );

  if (disposisjon) {
    return (
      <div className="fv-pptx">
        {kontroller}
        <div className="fv-pptx-rull">
          <Disposisjonsliste
            l={l}
            gaTil={(n) => {
              gaTil(n);
              settDisposisjon(false);
            }}
          />
        </div>
      </div>
    );
  }

  if (pdfUten && l.forhandsvisning?.pdf) {
    return (
      <div className="fv-pptx">
        {kontroller}
        <div className="fv-pdfvisning">
          <PdfRamme url={l.forhandsvisning.pdf.url} side={vist} tittel={visningsnavn(info.navn)} />
        </div>
      </div>
    );
  }

  const tall = Array.from({ length: antall }, (_, i) => i + 1);
  const stripe = (
    <ol className="fv-pptx-stripe" aria-label="Lysbilder">
      {tall.map((n) => (
        <Miniatyr key={n} l={l} nr={n} valgt={n === vist} gaTil={gaTil} bredde={mobil ? 72 : 64} />
      ))}
    </ol>
  );

  return (
    <div className={`fv-pptx${smal ? " smal" : ""}`}>
      {kontroller}
      <div className="fv-pptx-hoved">
        {!smal && antall > 0 && (
          <ol className="fv-pptx-kolonne" aria-label="Lysbilder">
            {tall.map((n) => (
              <Miniatyr key={n} l={l} nr={n} valgt={n === vist} gaTil={gaTil} bredde={80} />
            ))}
          </ol>
        )}
        <div className="fv-pptx-scene" ref={scene} tabIndex={0} aria-label={visningsnavn(info.navn)} onKeyDown={tast} onPointerDown={ned} onPointerUp={opp}>
          <div className="fv-pptx-stor" style={storBoks.b ? { width: storBoks.b, height: storBoks.h } : undefined}>
            {storBoks.b > 0 && (
              <Lysbildeflate l={l} nr={vist} bredde={storBoks.b} alt={lysbildeAlt(vist, antall || vist, tekst?.tittel)} beskrevetAv={tekst ? beskrivelse : undefined} />
            )}
          </div>
          {tekst && (
            <span id={beskrivelse} className="skjult-tekst">
              {[tekst.tittel, ...tekst.punkter].filter(Boolean).join(". ")}
            </span>
          )}
          <div className="fv-teller">
            <button type="button" className="knapp tekst ikonknapp liten" aria-label="Forrige lysbilde" title="Forrige lysbilde" onClick={() => gaTil(vist - 1)} disabled={vist <= 1}>
              <IkonVenstre str={16} />
            </button>
            <span className="fv-teller-tekst" aria-live="polite">
              Lysbilde {vist} av {antall || "…"}
            </span>
            <button type="button" className="knapp tekst ikonknapp liten" aria-label="Neste lysbilde" title="Neste lysbilde" onClick={() => gaTil(vist + 1)} disabled={!!antall && vist >= antall}>
              <IkonHoyre str={16} />
            </button>
          </div>
          {smal && antall > 0 && stripe}
          {notat && (
            <div className={`fv-notater${notater ? " apen" : ""}`}>
              <button type="button" className="fv-notater-knapp" aria-expanded={notater} aria-controls={notatId} onClick={veksleNotater}>
                <IkonPil2 str={14} className="ikon fv-notater-pil" />
                Notater
              </button>
              {notater && (
                <p id={notatId} className="fv-notater-tekst">
                  {notat}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
