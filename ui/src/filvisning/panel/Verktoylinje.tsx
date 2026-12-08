/*
 * Verktøylinjen over filen i panelet: filtypeikon, navnet (hele stien i
 * `title`), «Oppdatert» en kort stund, og metalinjen (mappe · det særegne for typen · størrelse). Til høyre: Spør Leiv,
 * Åpne (bare i appen), Last ned og ⋯ med Vis i Finder, Kopier sti, Kopier innhold, Last inn på nytt og Lukk fane.
 */
import { IkonEkstern, IkonHake, IkonKopier, IkonKryss, IkonLastNed, IkonMappe, IkonOppdater, IkonSporLeiv } from "../../komponenter/Ikoner";
import { Flerevalg, type Menypunkt } from "../../komponenter/samtale/svar/Meny";
import { ikonklasse, visningsnavn } from "../filtyper";
import { apne, fullSti, iAppen, kanLeggesVed, kopierInnhold, kopierSti, sporLeiv, visIMappe, visIMappeTekst } from "../handlinger";
import type { Filinfo } from "../typer";
import type { Visningsmeta } from "./felles";
import { erTekstfil, metalinjePanel } from "./hjelpere";

/** Punktene under ⋯ i panelet. */
export function panelmeny(
  info: Filinfo,
  valg: { oktId: string; arbeidsmappe?: string; lastInn: () => void; lukkFane: () => void; lukkEtikett?: string; ekstra?: Menypunkt[] },
): Menypunkt[] {
  return [
    ...(valg.ekstra ?? []),
    ...(iAppen() ? [{ etikett: visIMappeTekst(), ikon: <IkonMappe str={16} />, gjor: () => void visIMappe(valg.oktId, info) }] : []),
    { etikett: "Kopier sti", ikon: <IkonKopier str={16} />, gjor: () => kopierSti(info, valg.arbeidsmappe) },
    ...(erTekstfil(info) ? [{ etikett: "Kopier innhold", ikon: <IkonKopier str={16} />, gjor: () => kopierInnhold(info) }] : []),
    { etikett: "Last inn på nytt", ikon: <IkonOppdater str={16} />, gjor: valg.lastInn },
    { etikett: valg.lukkEtikett ?? "Lukk fane", ikon: <IkonKryss str={16} />, gjor: valg.lukkFane },
  ];
}

export function Verktoylinje({
  info,
  meta,
  oppdatert,
  oktId,
  arbeidsmappe,
  lastInn,
  lukkFane,
}: {
  info: Filinfo;
  meta: Visningsmeta;
  oppdatert: boolean;
  oktId: string;
  arbeidsmappe?: string;
  lastInn: () => void;
  lukkFane: () => void;
}) {
  const ikon = ikonklasse(info.navn);
  return (
    <div className="fv-verktoy">
      <span className={`filtype ${ikon.klasse} fv-verktoy-ikon`} aria-hidden="true">
        {ikon.kort}
      </span>
      <div className="fv-verktoy-tekst">
        <div className="fv-verktoy-navnerad">
          <h2 className="fv-verktoy-navn" title={visningsnavn(fullSti(info, arbeidsmappe))}>
            {visningsnavn(info.navn)}
          </h2>
          <span className={`fv-oppdatert${oppdatert ? " synlig" : ""}`} aria-hidden={!oppdatert}>
            <IkonHake str={13} />
            Oppdatert
          </span>
        </div>
        <div className="fv-verktoy-meta" title={meta.tittel}>
          {metalinjePanel(info, meta.saeregent)}
        </div>
      </div>
      <div className="fv-verktoy-knapper">
        {kanLeggesVed(info) && (
          <button type="button" className="knapp tekst ikonknapp liten fv-ikonknapp" aria-label="Spør Leiv" title="Legg ved filen og spør Leiv" onClick={() => sporLeiv(info)}>
            <IkonSporLeiv str={17} />
          </button>
        )}
        {iAppen() && info.kanApnes && (
          <button type="button" className="knapp tekst ikonknapp liten fv-ikonknapp" aria-label="Åpne" title="Åpne i standardprogrammet" onClick={() => void apne(oktId, info)}>
            <IkonEkstern str={17} />
          </button>
        )}
        {meta.lastNed?.length ? (
          <Flerevalg etikett="Last ned" tittel="Last ned" klasse="fv-flere fv-lastned" ikon={<IkonLastNed str={17} />} punkter={meta.lastNed} />
        ) : (
          <a className="knapp tekst ikonknapp liten fv-ikonknapp" href={info.nedlasting} download={info.navn} aria-label="Last ned" title="Last ned">
            <IkonLastNed str={17} />
          </a>
        )}
        <Flerevalg etikett="Flere valg" klasse="fv-flere" punkter={panelmeny(info, { oktId, arbeidsmappe, lastInn, lukkFane, ekstra: meta.meny })} />
      </div>
    </div>
  );
}
