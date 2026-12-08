/*
 * HTML-kortet i svaret: et bilde av eller en lenke alene i et avsnitt til en
 * `.html` eller `.htm`. Agentens HTML-side kjøres bare i skrivebordsappen, i visningsrammen, uten nett og uten tilgang
 * til Leiv. I nettleseren blir lenken et vanlig filkort som før.
 *
 * - Øverst en lav rad med «Vis | Kilde» og «Uten nett» dempet til høyre.
 * - Siden kjøres av seg selv bare når agenten laget eller endret filen i samtalen, og den ikke er endret siden
 *   (`skalKjores`). Ellers starter kortet på «Kilde». Brukerens valg huskes per fil og versjon.
 * - Før rammen lages, står de første 12 linjene av kilden dempet. «Kilde» viser koden og fjerner rammen.
 * - Foten: «bnp.html», «HTML · 3 kB». ⋯ har «Lagre bilde» i appen.
 */
import { useEffect, useRef, useState } from "react";
import { metalinje, visningsnavn } from "../../../filvisning/filtyper";
import { iAppen } from "../../../filvisning/handlinger";
import { hentTekst } from "../../../filvisning/klient";
import { useFil, useFilvisning } from "../../../filvisning/kontekst";
import type { Filinfo, TurFil } from "../../../filvisning/typer";
import "../../../stiler/svar.css";
import { Visningsramme } from "../../../visning/Visningsramme";
import { IkonKopier, IkonLastNed, IkonMappe, IkonSporLeiv } from "../../Ikoner";
import { apneIProgram, kopierTekst, visIMappeTekst } from "./filhandlinger";
import { Filkort } from "./Filkort";
import { IkonBilde, IkonVisIFiler } from "./ikoner";
import { Kildeutdrag, kanLagreBilde, Kortfot, lagreBildeAv } from "./kortdeler";
import { Flerevalg, type Menypunkt } from "./Meny";
import { useTurfiler } from "./turfiler";
import { HTMLTEKST, MAKS_HTML_BYTES, lagreValg, lesValg, skalKjores, type Htmlvalg } from "./htmlregler";

export { HTMLTEKST, MAKS_HTML_BYTES, lagreValg, lesValg, skalKjores, valgnokkel, type Htmlvalg } from "./htmlregler";

/** «Vis» eller «Kilde» for filen, og funksjonen som lagrer brukerens valg. */
export function useHtmlvalg(oktId: string | undefined, info: Filinfo): [Htmlvalg, (v: Htmlvalg) => void] {
  const turfiler = useTurfiler(oktId);
  const [valgt, settValgt] = useState<Htmlvalg | null>(() => lesValg(oktId, info));
  useEffect(() => settValgt(lesValg(oktId, info)), [oktId, info.rot, info.sti, info.versjon]); // eslint-disable-line react-hooks/exhaustive-deps
  const modus = skalKjores(info, turfiler, iAppen(), valgt);
  return [
    modus,
    (v) => {
      lagreValg(oktId, info, v);
      settValgt(v);
    },
  ];
}

/** Teksten i HTML-filen (høyst 2 MB). undefined mens den hentes, null ved feil. */
export function useKilde(info: Filinfo): string | null | undefined {
  const [kilde, settKilde] = useState<{ url: string; tekst: string | null }>();
  useEffect(() => {
    const k = new AbortController();
    hentTekst(info, MAKS_HTML_BYTES, k.signal).then(
      (t) => !k.signal.aborted && settKilde({ url: info.url, tekst: t.tekst }),
      () => !k.signal.aborted && settKilde({ url: info.url, tekst: null }),
    );
    return () => k.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.url]);
  return kilde ? kilde.tekst : undefined;
}

export interface HtmlKortProps {
  ra: string;
  grunnmappe?: string;
  turfil?: TurFil;
}

export function HtmlKort({ ra, grunnmappe, turfil }: HtmlKortProps) {
  const fv = useFilvisning();
  const fil = useFil(ra, grunnmappe);
  const info = fil.status === "klar" ? fil.info : undefined;
  // I nettleseren, uten samtale og for alt som ikke er en HTML-side: et vanlig filkort som før.
  if (!iAppen() || !fv.oktId || !info || info.visning !== "html" || info.storrelse > MAKS_HTML_BYTES) return <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} />;
  return <Kort key={`${info.rot}:${info.sti}`} info={info} turfil={turfil} />;
}

/** «Vis | Kilde» og «Uten nett» (kortet og panelet). */
export function Htmlbryter({ modus, sett }: { modus: Htmlvalg; sett: (v: Htmlvalg) => void }) {
  return (
    <>
      <div className="segment svar-htmlkort-segment" role="group" aria-label="Visning">
        <button type="button" aria-pressed={modus === "vis"} title={HTMLTEKST.visTittel} onClick={() => sett("vis")}>
          {HTMLTEKST.vis}
        </button>
        <button type="button" aria-pressed={modus === "kilde"} onClick={() => sett("kilde")}>
          {HTMLTEKST.kilde}
        </button>
      </div>
      <span className="svar-merke-dempet" title={HTMLTEKST.utenNettTittel}>
        {HTMLTEKST.utenNett}
      </span>
    </>
  );
}

function Kort({ info, turfil }: { info: Filinfo; turfil?: TurFil }) {
  const fv = useFilvisning();
  const [modus, settModus] = useHtmlvalg(fv.oktId, info);
  const kilde = useKilde(info);
  const ramme = useRef<HTMLIFrameElement | null>(null);
  const [levende, settLevende] = useState(false);
  const navn = info.navn.replace(/\.html?$/i, "");

  const meny: Menypunkt[] = [
    { etikett: "Vis", ikon: <IkonVisIFiler str={16} />, gjor: () => fv.vis(info) },
    ...(modus === "vis" && levende && kanLagreBilde() ? [{ etikett: HTMLTEKST.lagreBilde, ikon: <IkonBilde str={16} />, gjor: () => lagreBildeAv(ramme.current, navn) }] : []),
    { etikett: visIMappeTekst(), ikon: <IkonMappe str={16} />, gjor: () => apneIProgram(fv.oktId, info, "vis-i-mappe") },
    { etikett: "Last ned", ikon: <IkonLastNed str={16} />, href: info.nedlasting, lastNed: info.navn },
    { etikett: "Kopier sti", ikon: <IkonKopier str={16} />, gjor: () => kopierTekst(info.sti) },
    { etikett: "Spør Leiv om filen", ikon: <IkonSporLeiv str={16} />, gjor: () => fv.sporLeiv(info) },
  ];
  const utdrag =
    kilde === undefined ? (
      <div className="svar-htmlkort-tom">
        <span className="spinner" aria-hidden="true" />
      </div>
    ) : (
      <Kildeutdrag tekst={kilde ?? ""} sprak="xml" linjer={12} etikett={`Kilde: ${visningsnavn(info.navn)}`} klasse="utdrag" />
    );

  return (
    <div className="svar-figurkort svar-htmlkort" role="group" aria-label={`Interaktiv side: ${visningsnavn(info.navn)}`}>
      <div className="svar-htmlkort-topp">
        <Htmlbryter modus={modus} sett={settModus} />
      </div>
      <div className="svar-figurkort-flate">
        {modus === "vis" ? (
          <Visningsramme
            info={info}
            art="html"
            plass="samtale"
            tittel={visningsnavn(info.navn)}
            stillbilde={utdrag}
            onLevende={settLevende}
            rammeRef={(el) => {
              ramme.current = el;
            }}
          />
        ) : kilde === undefined ? (
          utdrag
        ) : (
          <Kildeutdrag tekst={kilde ?? ""} sprak="xml" etikett={`Kilde: ${visningsnavn(info.navn)}`} klasse="hel" />
        )}
      </div>
      <Kortfot info={info} meta={metalinje({ navn: info.navn, storrelse: info.storrelse, visning: info.visning, status: turfil?.status })}>
        <a className="knapp tekst ikonknapp liten svar-ikonknapp" href={info.nedlasting} download={info.navn} aria-label={`Last ned ${visningsnavn(info.navn)}`} title="Last ned">
          <IkonLastNed str={17} />
        </a>
        <Flerevalg etikett={`Flere valg for ${visningsnavn(info.navn)}`} punkter={meny} />
      </Kortfot>
    </div>
  );
}

export default HtmlKort;
