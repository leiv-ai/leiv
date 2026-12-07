/*
 * Filer som eget skjermbilde under 860 px.
 * - Toppen (52 px): ‹ «Tilbake til samtalen», filnavnet med ⌄ (åpne filer og «Alle filer», i stedet for faner) og ⋯
 *   med «Vis i Finder» (app), «Kopier sti» og «Lukk fil».
 * - Nederst: «Spør Leiv», «Åpne» (bare i appen) og «Last ned», med ikon og ord.
 * - Adressen er `#/samtale/<id>/fil/<sti>`, så nettleserens tilbake-knapp går tilbake til samtalen.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IkonEkstern, IkonKopier, IkonKryss, IkonLastNed, IkonMappe, IkonPil2, IkonSporLeiv, IkonVenstre } from "../../komponenter/Ikoner";
import { Flerevalg, type Menypunkt } from "../../komponenter/samtale/svar/Meny";
import { ikonklasse } from "../filtyper";
import { apne, iAppen, kanLeggesVed, kopierSti, sporLeiv, visIMappe, visIMappeTekst } from "../handlinger";
import type { Filinfo } from "../typer";
import { FaneMeny } from "./Faner";
import type { Fane } from "./oppsett";

export function Mobilvisning({
  info,
  navn,
  faner,
  aktiv,
  velg,
  tilbake,
  lukkFil,
  oktId,
  arbeidsmappe,
  children,
}: {
  /** Filen som vises, når den er slått opp. */
  info?: Filinfo;
  /** Navnet i toppen («Alle filer» når ingen fil vises). */
  navn: string;
  faner: Fane[];
  aktiv: string;
  velg: (nokkel: string) => void;
  tilbake: () => void;
  lukkFil: () => void;
  oktId: string;
  arbeidsmappe?: string;
  children: ReactNode;
}) {
  const [liste, settListe] = useState(false);
  const ramme = useRef<HTMLDivElement>(null);
  const tilbakeKnapp = useRef<HTMLButtonElement>(null);
  const ikon = info ? ikonklasse(info.navn) : undefined;

  // Skjermbildet tar fokus når det åpnes (det dekker samtalen).
  useEffect(() => {
    tilbakeKnapp.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!liste) return;
    const klikk = (e: PointerEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) settListe(false);
    };
    document.addEventListener("pointerdown", klikk);
    return () => document.removeEventListener("pointerdown", klikk);
  }, [liste]);

  const meny: Menypunkt[] = info
    ? [
        ...(iAppen() ? [{ etikett: visIMappeTekst(), ikon: <IkonMappe str={16} />, gjor: () => void visIMappe(oktId, info) }] : []),
        { etikett: "Kopier sti", ikon: <IkonKopier str={16} />, gjor: () => kopierSti(info, arbeidsmappe) },
        { etikett: "Lukk fil", ikon: <IkonKryss str={16} />, gjor: lukkFil },
      ]
    : [];

  return (
    <div className="fv-mobil">
      <div className="fv-mobil-topp">
        <button ref={tilbakeKnapp} type="button" className="knapp tekst ikonknapp fv-ikonknapp" aria-label="Tilbake til samtalen" title="Tilbake til samtalen" onClick={tilbake}>
          <IkonVenstre str={20} />
        </button>
        <div className="fv-mobil-midt" ref={ramme}>
          <button type="button" className="fv-mobil-navn" aria-label="Åpne filer" aria-haspopup="menu" aria-expanded={liste} onClick={() => settListe(!liste)}>
            {ikon ? (
              <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
                {ikon.kort}
              </span>
            ) : (
              <IkonMappe str={17} />
            )}
            <span className="fv-mobil-navn-tekst">{navn}</span>
            <IkonPil2 str={16} />
          </button>
          {liste && (
            <FaneMeny
              faner={faner}
              aktiv={aktiv}
              velg={(n) => {
                settListe(false);
                velg(n);
              }}
              lukk={() => settListe(false)}
            />
          )}
        </div>
        {info ? <Flerevalg etikett="Flere valg" klasse="fv-flere" punkter={meny} /> : <span className="fv-mobil-luft" />}
      </div>
      <div className="fv-mobil-innhold">{children}</div>
      {info && (
        <div className="fv-mobil-bunn">
          {kanLeggesVed(info) && (
            <button type="button" className="fv-mobil-handling" onClick={() => sporLeiv(info)} title="Legg ved filen og spør Leiv">
              <IkonSporLeiv str={21} />
              Spør Leiv
            </button>
          )}
          {iAppen() && info.kanApnes && (
            <button type="button" className="fv-mobil-handling" onClick={() => void apne(oktId, info)} title="Åpne i standardprogrammet">
              <IkonEkstern str={21} />
              Åpne
            </button>
          )}
          <a className="fv-mobil-handling" href={info.nedlasting} download={info.navn}>
            <IkonLastNed str={21} />
            Last ned
          </a>
        </div>
      )}
    </div>
  );
}
