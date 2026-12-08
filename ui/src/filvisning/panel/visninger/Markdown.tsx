/*
 * Markdown i panelet: «Visning | Kilde». Visning bruker samme komponent som
 * svarene (SvarMarkdown, med matematikk og bilder), med `grunnmappe` = mappen filen ligger i, så relative stier peker
 * riktig. Et enkelt linjeskift er et mellomrom, som i vanlig Markdown (`vanligeLinjeskift`). Kilde er kodevisningen med farger.
 */
import { useEffect, useRef, useState } from "react";
import { SvarMarkdown } from "../../../komponenter/samtale/svar/SvarMarkdown";
import { Henter, Kontrollrad, Segment, Tilstandslinje, useRulling, useTekst, type Visningsprops } from "../felles";
import Kode from "./Kode";

/** Mappen filen ligger i, relativt til roten («» for roten). */
export const mappenTil = (sti: string) => sti.split("/").slice(0, -1).join("/");

function Gjengitt({ info, last, posisjon, settPosisjon, feilet }: Visningsprops) {
  const tekst = useTekst(info, last);
  const rull = useRef<HTMLDivElement>(null);
  useRulling(rull, posisjon, settPosisjon, tekst.status === "klar");
  useEffect(() => {
    if (tekst.status === "feil") feilet();
  }, [tekst.status, feilet]);
  if (tekst.status === "henter") return <Henter />;
  if (tekst.status === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  return (
    <div className="fv-markdown-rull" ref={rull}>
      <div className="fv-markdown">
        <SvarMarkdown tekst={tekst.verdi.tekst} grunnmappe={mappenTil(info.sti)} vanligeLinjeskift />
      </div>
    </div>
  );
}

export default function Markdown(p: Visningsprops) {
  const [modus, settModus] = useState<"visning" | "kilde">("visning");
  return (
    <div className="fv-markdownvisning">
      <Kontrollrad>
        <Segment
          etikett="Visning"
          valg={[
            ["visning", "Visning"],
            ["kilde", "Kilde"],
          ]}
          verdi={modus}
          sett={settModus}
        />
      </Kontrollrad>
      {modus === "visning" ? <Gjengitt {...p} /> : <Kode {...p} sprak="markdown" />}
    </div>
  );
}
