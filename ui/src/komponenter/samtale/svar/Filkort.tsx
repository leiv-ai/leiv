/*
 * Filkort i svaret: hele kortet viser filen i Filer. Til høyre står
 * «Last ned» (lenke med download) og ⋯ med Vis, Åpne og Vis i Finder (i appen), Last ned, Kopier sti og Spør Leiv om
 * filen. Kortet for filen som vises i Filer, er markert og sier «Vises». Brukes for en lenke alene i et avsnitt, i
 * Filer-raden og som reserve for lysbildekortet.
 */
import { useId } from "react";
import { filnavn, formaterStorrelse, ikonklasse, metalinje, visningsnavn } from "../../../filvisning/filtyper";
import { useFil, useFilvisning } from "../../../filvisning/kontekst";
import type { Filinfo, TurFil } from "../../../filvisning/typer";
import { IkonEkstern, IkonKopier, IkonLastNed, IkonMappe, IkonSporLeiv } from "../../Ikoner";
import { apneIProgram, iAppen, kopierTekst, visIMappeTekst } from "./filhandlinger";
import { IkonVisIFiler } from "./ikoner";
import { Flerevalg, type Menypunkt } from "./Meny";

/** Bilder over dette vises som filkort. */
export const MAKS_BILDE_BYTES = 30 * 1024 * 1024;
export const MAKS_BILDE_PIKSLER = 100_000_000;

export const forStortBilde = (info: Pick<Filinfo, "storrelse" | "bredde" | "hoyde">) =>
  info.storrelse > MAKS_BILDE_BYTES || (info.bredde ?? 0) * (info.hoyde ?? 0) > MAKS_BILDE_PIKSLER;

/** Navnet fra en sti slik modellen skrev den («<ut/fig baner.png>», «ut/fig%20baner.png»). */
export function navnFraStreng(ra: string): string {
  let s = ra.trim().replace(/^<|>$/g, "").split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    // Løst %-tegn.
  }
  return filnavn(s) || ra;
}

/** Punktene under ⋯ for en fil (kortet og bildet deler dem). */
export function filmeny(
  info: Filinfo,
  oktId: string | undefined,
  valg: { vis?: () => void; kopierSti?: boolean; ekstra?: Menypunkt[]; sporLeiv: () => void; sporEtikett: string },
): Menypunkt[] {
  const app = iAppen();
  return [
    ...(valg.vis ? [{ etikett: "Vis", ikon: <IkonVisIFiler str={16} />, gjor: valg.vis }] : []),
    ...(app && info.kanApnes ? [{ etikett: "Åpne", ikon: <IkonEkstern str={16} />, gjor: () => apneIProgram(oktId, info, "apne") }] : []),
    ...(app ? [{ etikett: visIMappeTekst(), ikon: <IkonMappe str={16} />, gjor: () => apneIProgram(oktId, info, "vis-i-mappe") }] : []),
    { etikett: "Last ned", ikon: <IkonLastNed str={16} />, href: info.nedlasting, lastNed: info.navn },
    ...(valg.ekstra ?? []),
    ...(valg.kopierSti ? [{ etikett: "Kopier sti", ikon: <IkonKopier str={16} />, gjor: () => kopierTekst(info.sti) }] : []),
    { etikett: valg.sporEtikett, ikon: <IkonSporLeiv str={16} />, gjor: valg.sporLeiv },
  ];
}

export interface FilkortProps {
  /** Stien slik modellen skrev den, eller stien fra turen. */
  ra: string;
  grunnmappe?: string;
  /** Fra Filer-raden: navn og størrelse før oppslaget har svart, og «Ny» eller «Endret». */
  turfil?: TurFil;
  /** Lysbilder eller sider, når det er kjent. */
  antall?: number;
  /** Står i stedet for metalinjen («For stort til å vises her (48 MB)»). */
  merknad?: string;
  /** Turen pågår: en fil som ikke finnes ennå, er ikke en feil. */
  arbeider?: boolean;
}

export function Filkort({ ra, grunnmappe, turfil, antall, merknad, arbeider }: FilkortProps) {
  const fv = useFilvisning();
  const fil = useFil(ra, grunnmappe);
  const metaId = useId();
  const info = fil.status === "klar" ? fil.info : undefined;
  const navn = visningsnavn(info?.navn ?? turfil?.navn ?? navnFraStreng(ra));
  const ikon = ikonklasse(navn);
  const vises = Boolean(info && fv.vises && fv.vises.rot === info.rot && fv.vises.sti === info.sti);

  let meta: string;
  let dempet = false;
  if (info) meta = merknad ?? metalinje({ navn, storrelse: info.storrelse, visning: info.visning, bredde: info.bredde, hoyde: info.hoyde, antall, status: turfil?.status });
  else if (fil.status === "feil" && fil.feil) {
    dempet = true;
    if (fil.feil === "finnes-ikke" || fil.feil === "ikke-fil") meta = turfil ? "Slettet" : arbeider ? metalinje({ navn }) : "Finner ikke filen";
    else if (fil.feil === "utenfor") meta = "Ligger utenfor arbeidsmappen";
    else meta = "Kan ikke vise denne filen";
  } else {
    dempet = fil.status === "feil";
    meta = metalinje({ navn, storrelse: turfil?.storrelse, status: turfil?.status });
  }

  const miniatyr = info && info.visning === "bilde" && !forStortBilde(info);
  return (
    <div className={`svar-filkort${vises ? " vises" : ""}${dempet ? " dempet" : ""}${info ? "" : " uten-fil"}`}>
      {info && (
        <button type="button" className="svar-filkort-vis" aria-label={`Vis ${navn}`} aria-describedby={metaId} title={visningsnavn(info.sti)} onClick={() => fv.vis(info)} />
      )}
      {miniatyr ? (
        <span className="svar-miniatyr" aria-hidden="true">
          <img src={info.url} alt="" loading="lazy" decoding="async" draggable={false} />
        </span>
      ) : (
        <span className={`filtype ${ikon.klasse}`} aria-hidden="true">
          {ikon.kort}
        </span>
      )}
      <span className="svar-filkort-tekst">
        <span className="svar-filkort-navn">{navn}</span>
        <span className="svar-filkort-meta" id={metaId}>
          {meta}
        </span>
      </span>
      {info && (
        <>
          <span className="svar-filkort-status" aria-hidden="true">
            {vises ? "Vises" : "Vis"}
          </span>
          <a className="knapp tekst ikonknapp liten svar-ikonknapp" href={info.nedlasting} download={info.navn} aria-label={`Last ned ${navn}`} title="Last ned">
            <IkonLastNed str={17} />
          </a>
          <Flerevalg
            etikett={`Flere valg for ${navn}`}
            punkter={filmeny(info, fv.oktId, { vis: () => fv.vis(info), kopierSti: true, sporLeiv: () => fv.sporLeiv(info), sporEtikett: "Spør Leiv om filen" })}
          />
        </>
      )}
    </div>
  );
}

/** «For stort til å vises her (48 MB)». */
export const forStortTekst = (storrelse: number) => `For stort til å vises her (${formaterStorrelse(storrelse)})`;
