/*
 * Figurkortet i svaret: et bilde av eller en lenke alene i et avsnitt
 * til en `.vl.json`. Leiv tegner figuren selv i visningsrammen, med verktøytips og menyer.
 *
 * - Ramme 1 px `--linje` med hjørner på 14 px, som lysbildekortet. Figuren står på `--flate`.
 * - Stillbilde først: `<navn>.png` ved siden av figuren når den finnes (og ikke er eldre enn figuren), ellers PNG fra
 *   eksportruta. Rammen lages når kortet er synlig og det er plass (Visningsramme).
 * - Foten er et filkort: `IkonFigur`, navnet, «Figur · 23 rader», «Vis» (eller «Vises»), «Last ned» (PNG, SVG og CSV
 *   med valgene i menyene) og ⋯ («Vis», «Kopier bilde», «Last ned», «Kopier sti», «Spør Leiv om figuren»).
 * Lastes for seg selv (Figurplass i fraPanelet.tsx), så hovedbunten ikke blir tyngre.
 */
import { useEffect, useRef, useState } from "react";
import { eksporterFigur, figurmeta, lesFigur, type Figurinnhold } from "../../../filvisning/figurklient";
import { lastNed } from "../../../filvisning/handlinger";
import { hentTekst } from "../../../filvisning/klient";
import { useFil, useFilvisning } from "../../../filvisning/kontekst";
import type { Eksportformat, Filinfo, Filvisningsstatus, Parameterverdier, TurFil } from "../../../filvisning/typer";
import "../../../stiler/svar.css";
import { useVisningsstatus, Visningsramme } from "../../../visning/Visningsramme";
import { IkonEkstern, IkonKopier, IkonLastNed, IkonMappe, IkonSporLeiv } from "../../Ikoner";
import { Bildefeil } from "./Bilde";
import { apneIProgram, iAppen, kopierTekst, visIMappeTekst } from "./filhandlinger";
import { Filkort, navnFraStreng } from "./Filkort";
import { IkonVisIFiler } from "./ikoner";
import { kopierPng, Kortfot } from "./kortdeler";
import { Flerevalg, type Menypunkt } from "./Meny";
import { visningsnavn } from "../../../filvisning/filtyper";

/** Figurer over 5 MB tegnes ikke (visningstjeneren sier det samme). */
export const MAKS_FIGUR_BYTES = 5 * 1024 * 1024;

export const FIGURTEKST = {
  png: "PNG",
  svg: "SVG",
  csv: "CSV",
  kopierBilde: "Kopier bilde",
  sporLeiv: "Spør Leiv om figuren",
} as const;

/** Stien uten `.vl.json` («figurer/bnp»). */
export const stammeFor = (sti: string) => sti.replace(/\.vl\.json$/i, "");

/** Spesifikasjonen i en figur: undefined mens den hentes, null når den ikke kan leses. */
export function useFigurinnhold(info: Filinfo | undefined): Figurinnhold | null | undefined {
  const [innhold, settInnhold] = useState<{ url: string; verdi: Figurinnhold | null }>();
  useEffect(() => {
    if (!info || info.storrelse > MAKS_FIGUR_BYTES) return;
    const k = new AbortController();
    hentTekst(info, MAKS_FIGUR_BYTES, k.signal).then(
      (t) => !k.signal.aborted && settInnhold({ url: info.url, verdi: lesFigur(t.tekst) }),
      () => !k.signal.aborted && settInnhold({ url: info.url, verdi: null }),
    );
    return () => k.abort();
    // Adressen endres med versjonen (?v=).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.url]);
  if (!info) return undefined;
  if (info.storrelse > MAKS_FIGUR_BYTES) return null;
  return innhold?.verdi ?? (innhold ? null : undefined);
}

/** Stillbilder fra eksportruta, per fil og versjon (så samme figur ikke tegnes på nytt). */
const eksportbilder = new Map<string, Promise<string>>();

export interface Stillbilde {
  url: string;
  bredde?: number;
  hoyde?: number;
}

/**
 * Stillbildet til en figur: `<navn>.png` ved siden av den (når den ikke er mer enn ett minutt eldre enn figuren), ellers
 * PNG fra eksportruta (når figurbarnet virker). Undefined til det er klart, eller når det ikke finnes.
 */
export function useStillbilde(info: Filinfo, oktId: string | undefined, status: Filvisningsstatus | undefined): Stillbilde | undefined {
  const sosken = useFil(info.gjeldende ? `${stammeFor(info.sti)}.png` : undefined);
  const png = sosken.status === "klar" ? sosken.info : undefined;
  const ferskPng = png && png.visning === "bilde" && Date.parse(png.endret) >= Date.parse(info.endret) - 60_000 ? png : undefined;
  const trengerEksport = !ferskPng && sosken.status !== "henter" && Boolean(oktId && status?.figurer);
  const [eksportert, settEksportert] = useState<{ nokkel: string; url: string }>();
  const nokkel = `${oktId}:${info.rot}:${info.sti}:${info.versjon}`;
  useEffect(() => {
    if (!trengerEksport || !oktId) return;
    let aktiv = true;
    let svar = eksportbilder.get(nokkel);
    if (!svar) {
      svar = eksporterFigur(oktId, { sti: info.sti, rot: info.rot, format: "png" }).then((s) => s.url);
      svar.catch(() => eksportbilder.delete(nokkel));
      eksportbilder.set(nokkel, svar);
    }
    svar.then(
      (url) => aktiv && settEksportert({ nokkel, url }),
      () => {},
    );
    return () => {
      aktiv = false;
    };
  }, [trengerEksport, oktId, nokkel, info.sti, info.rot]);
  if (ferskPng) return { url: ferskPng.url, bredde: ferskPng.bredde, hoyde: ferskPng.hoyde };
  if (eksportert?.nokkel === nokkel) return { url: eksportert.url, bredde: 1280, hoyde: 720 };
  return undefined;
}

/** «Last ned» som meny: PNG, SVG og CSV fra eksportruta, med valgene i menyene i figuren. */
export function nedlastingsmeny(eksport: (f: Eksportformat) => Promise<{ nedlasting: string; navn: string }>): Menypunkt[] {
  const last = (f: Eksportformat) => async () => {
    try {
      const s = await eksport(f);
      lastNed({ nedlasting: s.nedlasting, navn: s.navn });
    } catch (e) {
      console.warn("Kunne ikke lage filen", e);
    }
  };
  return [
    { etikett: FIGURTEKST.png, ikon: <IkonLastNed str={16} />, gjor: last("png") },
    { etikett: FIGURTEKST.svg, ikon: <IkonLastNed str={16} />, gjor: last("svg") },
    { etikett: FIGURTEKST.csv, ikon: <IkonLastNed str={16} />, gjor: last("csv") },
  ];
}

export interface FigurkortProps {
  /** Stien slik modellen skrev den, eller stien fra turen. */
  ra: string;
  grunnmappe?: string;
  /** Fra turen: «Ny» eller «Endret». */
  turfil?: TurFil;
  /** Tittelen fra Markdown («Figur 1: …»). */
  tittel?: string;
  /** Teksten i hakeparentesene (beskrivelsen). Blir alt-teksten på stillbildet. */
  alt?: string;
  arbeider?: boolean;
}

export function Figurkort({ ra, grunnmappe, turfil, tittel, alt, arbeider }: FigurkortProps) {
  const fv = useFilvisning();
  const fil = useFil(ra, grunnmappe);
  const navn = visningsnavn(fil.info?.navn ?? navnFraStreng(ra));
  const venter = arbeider ?? fv.arbeider;

  // Uten samtale (standardkonteksten) kan ingenting slås opp: vis et vanlig filkort.
  if (!fv.oktId) return <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} />;
  if (fil.status === "henter") {
    return (
      <figure className="svar-figur henter" aria-hidden="true">
        <div className="svar-bilde tom" />
      </figure>
    );
  }
  if (fil.status === "feil") {
    if (fil.feil === "ugyldig") return <span>{alt || navn}</span>;
    if ((fil.feil === "finnes-ikke" || fil.feil === "ikke-fil") && venter) {
      return (
        <figure className="svar-figur venter">
          <div className="svar-bilde tom" />
          <figcaption className="svar-figurtekst">
            <span className="spinner" aria-hidden="true" />
            Venter på {navn}
          </figcaption>
        </figure>
      );
    }
    if (turfil) return <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} />;
    const tekst = fil.feil === "finnes-ikke" || fil.feil === "ikke-fil" ? `Finner ikke ${navn}` : fil.feil === "utenfor" ? "Ligger utenfor arbeidsmappen" : fil.feil === "sperret" ? "Kan ikke vise denne filen" : "Kunne ikke vise filen";
    return <Bildefeil tekst={tekst} />;
  }
  const info = fil.info!;
  if (info.visning !== "figur" || info.storrelse > MAKS_FIGUR_BYTES) return <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} />;
  return <Kort key={`${info.rot}:${info.sti}`} info={info} turfil={turfil} mdTittel={tittel} alt={alt} />;
}

function Kort({ info, turfil, mdTittel, alt }: { info: Filinfo; turfil?: TurFil; mdTittel?: string; alt?: string }) {
  const fv = useFilvisning();
  const status = useVisningsstatus();
  const innhold = useFigurinnhold(info);
  const still = useStillbilde(info, fv.oktId, status);
  const parametre = useRef<Parameterverdier | undefined>(undefined);
  const [stillHoyde, settStillHoyde] = useState<number>();
  const tittel = innhold?.tittel ?? mdTittel ?? visningsnavn(info.navn);
  const altTekst = alt?.trim() || innhold?.beskrivelse || `Figur: ${tittel}`;
  const kanEksportere = Boolean(fv.oktId && status?.figurer);

  const eksport = (format: Eksportformat) => eksporterFigur(fv.oktId!, { sti: info.sti, rot: info.rot, format, parametre: parametre.current });
  const kopierBilde = () => kopierPng(kanEksportere ? eksport("png").then((s) => s.url) : Promise.resolve(still?.url ?? Promise.reject(new Error("Ingen PNG"))));

  const meta = [figurmeta(innhold ? innhold.rader.length : undefined), turfil ? (turfil.status === "ny" ? "Ny" : "Endret") : ""].filter(Boolean).join(" · ");
  const app = iAppen();
  const meny: Menypunkt[] = [
    { etikett: "Vis", ikon: <IkonVisIFiler str={16} />, gjor: () => fv.vis(info) },
    ...(kanEksportere || still ? [{ etikett: FIGURTEKST.kopierBilde, ikon: <IkonKopier str={16} />, gjor: kopierBilde, kopiertMs: 2000 }] : []),
    ...(app && info.kanApnes ? [{ etikett: "Åpne", ikon: <IkonEkstern str={16} />, gjor: () => apneIProgram(fv.oktId, info, "apne") }] : []),
    ...(app ? [{ etikett: visIMappeTekst(), ikon: <IkonMappe str={16} />, gjor: () => apneIProgram(fv.oktId, info, "vis-i-mappe") }] : []),
    { etikett: "Last ned", ikon: <IkonLastNed str={16} />, href: info.nedlasting, lastNed: info.navn },
    { etikett: "Kopier sti", ikon: <IkonKopier str={16} />, gjor: () => kopierTekst(info.sti) },
    { etikett: FIGURTEKST.sporLeiv, ikon: <IkonSporLeiv str={16} />, gjor: () => fv.sporLeiv(info) },
  ];

  const stillbilde = still ? (
    <img
      className="svar-figurkort-bilde"
      src={still.url}
      alt={altTekst}
      width={still.bredde}
      height={still.hoyde}
      decoding="async"
      draggable={false}
      onLoad={(e) => settStillHoyde(e.currentTarget.clientHeight)}
    />
  ) : (
    <div className="svar-figurkort-tom">
      {innhold === undefined && status === undefined ? <span className="spinner" aria-hidden="true" /> : <span className="svar-figurkort-tomtittel">{tittel}</span>}
    </div>
  );

  return (
    <div className="svar-figurkort" role="group" aria-label={`Figur: ${tittel}`} title={mdTittel || undefined}>
      <div className={`svar-figurkort-flate${still ? " med-bilde" : ""}`}>
        <Visningsramme
          info={info}
          art="figur"
          plass="samtale"
          tittel={tittel}
          hoydeStart={stillHoyde}
          onParametre={(v) => {
            parametre.current = v;
          }}
          stillbilde={stillbilde}
        />
      </div>
      <Kortfot info={info} meta={meta}>
        {kanEksportere ? (
          <Flerevalg etikett={`Last ned ${visningsnavn(info.navn)}`} tittel="Last ned" ikon={<IkonLastNed str={17} />} punkter={nedlastingsmeny(eksport)} />
        ) : (
          <a className="knapp tekst ikonknapp liten svar-ikonknapp" href={info.nedlasting} download={info.navn} aria-label={`Last ned ${visningsnavn(info.navn)}`} title="Last ned">
            <IkonLastNed str={17} />
          </a>
        )}
        <Flerevalg etikett={`Flere valg for ${visningsnavn(info.navn)}`} punkter={meny} />
      </Kortfot>
    </div>
  );
}

export default Figurkort;
