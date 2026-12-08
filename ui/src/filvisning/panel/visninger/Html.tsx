/*
 * En HTML-side i panelet: i skrivebordsappen «Vis | Kilde» og «Uten nett», og siden
 * kjøres i visningsrammen etter de samme reglene som i kortet. I nettleseren står kilden med «Bare i appen».
 * ⋯ har «Lagre bilde» i appen.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { HTMLTEKST, Htmlbryter, MAKS_HTML_BYTES, useHtmlvalg, useKilde } from "../../../komponenter/samtale/svar/HtmlKort";
import { IkonBilde } from "../../../komponenter/samtale/svar/ikoner";
import { Kildeutdrag, kanLagreBilde, lagreBildeAv } from "../../../komponenter/samtale/svar/kortdeler";
import type { Menypunkt } from "../../../komponenter/samtale/svar/Meny";
import { Visningsramme } from "../../../visning/Visningsramme";
import { iAppen } from "../../handlinger";
import { Kontrollrad, type Visningsprops } from "../felles";
import Kode from "./Kode";
import { visningsnavn } from "../../filtyper";

export default function Html(p: Visningsprops) {
  if (!iAppen() || p.info.storrelse > MAKS_HTML_BYTES) {
    return (
      <div className="fv-htmlvisning">
        <Kode
          {...p}
          sprak="xml"
          etter={
            <span className="fv-merke-dempet" title={HTMLTEKST.bareIAppenTittel}>
              {HTMLTEKST.bareIAppen}
            </span>
          }
        />
      </div>
    );
  }
  return <IAppen {...p} />;
}

function IAppen(p: Visningsprops) {
  const { info, oktId, settMeta } = p;
  const [modus, settModus] = useHtmlvalg(oktId, info);
  const kilde = useKilde(info);
  const ramme = useRef<HTMLIFrameElement | null>(null);
  const lerret = useRef<HTMLDivElement>(null);
  const [levende, settLevende] = useState(false);
  const [hoydeMaks, settHoydeMaks] = useState(600);

  useEffect(() => {
    const e = lerret.current;
    if (!e || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => settHoydeMaks(Math.max(160, Math.floor(e.clientHeight * 0.85))));
    ro.observe(e);
    return () => ro.disconnect();
  }, [modus]);

  const meny = useMemo<Menypunkt[] | undefined>(
    () =>
      modus === "vis" && levende && kanLagreBilde()
        ? [{ etikett: HTMLTEKST.lagreBilde, ikon: <IkonBilde str={16} />, gjor: () => lagreBildeAv(ramme.current, info.navn.replace(/\.html?$/i, "")) }]
        : undefined,
    [modus, levende, info.navn],
  );
  useEffect(() => {
    settMeta({ meny });
  }, [meny, settMeta]);

  return (
    <div className="fv-htmlvisning">
      {modus === "vis" && (
        <Kontrollrad>
          <Htmlbryter modus={modus} sett={settModus} />
        </Kontrollrad>
      )}
      {modus === "vis" ? (
        <div className="fv-figur-lerret" ref={lerret}>
          <div className="fv-figur-flate">
            <Visningsramme
              info={info}
              art="html"
              plass="panel"
              tittel={visningsnavn(info.navn)}
              hoydeMaks={hoydeMaks}
              hoydeStart={hoydeMaks}
              onLevende={settLevende}
              stillbilde={kilde ? <Kildeutdrag tekst={kilde} sprak="xml" linjer={12} etikett={`Kilde: ${visningsnavn(info.navn)}`} klasse="utdrag" /> : undefined}
              rammeRef={(el) => {
                ramme.current = el;
              }}
            />
          </div>
        </div>
      ) : (
        <Kode {...p} sprak="xml" foran={<Htmlbryter modus={modus} sett={settModus} />} />
      )}
    </div>
  );
}
