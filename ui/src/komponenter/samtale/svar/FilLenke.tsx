/*
 * Fil-lenke i svaret og i steglinjen: klikk viser filen i Filer. `title` er den
 * relative stien og størrelsen. Ligger filen utenfor arbeidsmappen, er sperret eller finnes ikke, blir det vanlig tekst
 * med en `title` som sier hvorfor.
 */
import { formaterStorrelse, visningsnavn } from "../../../filvisning/filtyper";
import { useFil, useFilvisning } from "../../../filvisning/kontekst";
import { IkonDokument } from "./ikoner";

const GRUNN: Partial<Record<string, string>> = {
  utenfor: "Ligger utenfor arbeidsmappen",
  "finnes-ikke": "Finnes ikke lenger",
  "ikke-fil": "Finnes ikke lenger",
  sperret: "Kan ikke vise denne filen",
};

export function FilLenke({ ra, etikett, etikettHtml, grunnmappe, ikon = false }: {
  /** Stien slik modellen eller verktøyet skrev den. */
  ra: string;
  /** Teksten i lenken. */
  etikett?: string;
  /** Teksten som ferdig HTML (fra Markdown, alt gjort trygt). Brukes foran `etikett`. */
  etikettHtml?: string;
  grunnmappe?: string;
  /** Lite filikon foran (i svaret, ikke i steglinjen). */
  ikon?: boolean;
}) {
  const { vis } = useFilvisning();
  const fil = useFil(ra, grunnmappe);
  const innhold = etikettHtml !== undefined ? <span dangerouslySetInnerHTML={{ __html: etikettHtml }} /> : <span>{visningsnavn(etikett ?? ra)}</span>;

  if (fil.status === "klar" && fil.info) {
    const info = fil.info;
    return (
      <button type="button" className={`svar-fillenke${ikon ? " med-ikon" : ""}`} title={`${visningsnavn(info.sti)} · ${formaterStorrelse(info.storrelse)}`} onClick={() => vis(info)}>
        {ikon && <IkonDokument str={14} className="ikon svar-fillenke-ikon" />}
        {innhold}
      </button>
    );
  }
  const grunn = fil.status === "feil" && fil.feil ? GRUNN[fil.feil] : undefined;
  return (
    <span className={`svar-fillenke-tekst${fil.status === "henter" ? " henter" : ""}`} title={grunn}>
      {innhold}
    </span>
  );
}
