/*
 * En figur (`.vl.json`) i panelet: «Figur | Data | Kilde» i raden for kontroller.
 *
 * - «Figur»: visningsrammen på lerretet, med flaten i temaet. Panelets eneste levende ramme. Uten visningstjeneren står
 *   stillbildet (PNG).
 * - «Data»: tabellen bak figuren (sortering, høyst 1 000 rader). Radene kommer fra `data.values` med `JSON.parse`, og
 *   kolonnene fra nøklene i første rad. Tall står til høyre i norsk format. Tallene kan leses uten pekeren.
 * - «Kilde»: JSON med farger.
 * Metalinjen: «figurer · Figur · 23 rader · 4 kB». «Last ned» er en meny (PNG, SVG, CSV og selve filen), og ⋯ har
 * «Kopier bilde».
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { IkonKopier, IkonLastNed } from "../../../komponenter/Ikoner";
import { FIGURTEKST, MAKS_FIGUR_BYTES, nedlastingsmeny, useStillbilde } from "../../../komponenter/samtale/svar/Figurkort";
import { kopierPng } from "../../../komponenter/samtale/svar/kortdeler";
import type { Menypunkt } from "../../../komponenter/samtale/svar/Meny";
import { useVisningsstatus, Visningsramme } from "../../../visning/Visningsramme";
import { eksporterFigur, figurdata, figurmeta, lesFigur } from "../../figurklient";
import type { Eksportformat, Parameterverdier } from "../../typer";
import { Henter, Kontrollrad, Segment, Tilstandslinje, useTekst, type Visningsprops } from "../felles";
import { MAKS_RADER } from "../hjelpere";
import Kode from "./Kode";
import { Tabell, type Celle } from "./Tabell";
import { visningsnavn } from "../../filtyper";

type Fane = "figur" | "data" | "kilde";

/** Høyden rammen kan få i panelet: 85 % av lerretet. */
function useLerretshoyde(el: React.RefObject<HTMLElement | null>, aktiv: boolean): number {
  const [h, settH] = useState(480);
  useEffect(() => {
    const e = el.current;
    if (!e || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => settH(Math.max(160, Math.floor(e.clientHeight * 0.85))));
    ro.observe(e);
    return () => ro.disconnect();
  }, [el, aktiv]);
  return h;
}

export default function Figur(p: Visningsprops) {
  const { info, oktId, last, settMeta, feilet } = p;
  const [fane, settFane] = useState<Fane>("figur");
  const tekst = useTekst(info, last, MAKS_FIGUR_BYTES);
  const innhold = useMemo(() => (tekst.status === "klar" ? lesFigur(tekst.verdi.tekst) : undefined), [tekst]);
  const status = useVisningsstatus();
  const still = useStillbilde(info, oktId, status);
  const parametre = useRef<Parameterverdier | undefined>(undefined);
  const lerret = useRef<HTMLDivElement>(null);
  const hoydeMaks = useLerretshoyde(lerret, fane === "figur");
  const [sortering, settSortering] = useState<{ kolonne: number; synkende: boolean } | null>(null);
  const tittel = innhold?.tittel ?? visningsnavn(info.navn);
  const kanEksportere = Boolean(status?.figurer);

  // «Last ned» og «Kopier bilde» i verktøylinjen. Eksporten bruker de siste valgene i menyene i figuren.
  const eksport = useRef((format: Eksportformat) => eksporterFigur(oktId, { sti: info.sti, rot: info.rot, format, parametre: parametre.current }));
  eksport.current = (format: Eksportformat) => eksporterFigur(oktId, { sti: info.sti, rot: info.rot, format, parametre: parametre.current });
  const stillUrl = useRef(still?.url);
  stillUrl.current = still?.url;
  const lastNed = useMemo<Menypunkt[] | undefined>(
    () =>
      kanEksportere
        ? [...nedlastingsmeny((f) => eksport.current(f)), { etikett: info.navn, ikon: <IkonLastNed str={16} />, href: info.nedlasting, lastNed: info.navn }]
        : undefined,
    [kanEksportere, info.navn, info.nedlasting],
  );
  const meny = useMemo<Menypunkt[] | undefined>(
    () =>
      kanEksportere || still
        ? [
            {
              etikett: FIGURTEKST.kopierBilde,
              ikon: <IkonKopier str={16} />,
              kopiertMs: 2000,
              gjor: () => kopierPng(kanEksportere ? eksport.current("png").then((s) => s.url) : Promise.resolve(stillUrl.current ?? "")),
            },
          ]
        : undefined,
    [kanEksportere, still],
  );

  useEffect(() => {
    if (tekst.status === "klar") settMeta({ saeregent: figurmeta(innhold ? innhold.rader.length : undefined), lastNed, meny });
  }, [tekst.status, innhold, lastNed, meny, settMeta]);
  useEffect(() => {
    if (tekst.status === "feil") feilet();
  }, [tekst.status, feilet]);

  // Bare på fanen «Data», og bare radene som vises.
  const data = useMemo<{ overskrifter: string[]; rader: Celle[][] }>(
    () => (innhold && fane === "data" ? figurdata(innhold, sortering, MAKS_RADER) : { overskrifter: [], rader: [] }),
    [innhold, sortering, fane],
  );

  if (tekst.status === "henter") return <Henter />;
  if (tekst.status === "feil") return <Tilstandslinje tekst="Kunne ikke vise filen" />;

  const segment = (
    <Segment
      etikett="Visning"
      valg={[
        ["figur", "Figur"],
        ["data", "Data"],
        ["kilde", "Kilde"],
      ]}
      verdi={fane}
      sett={settFane}
    />
  );
  const stillbilde = still ? <img className="fv-figur-bilde" src={still.url} alt={innhold?.beskrivelse ?? `Figur: ${tittel}`} draggable={false} /> : <div className="fv-figur-tom">{tittel}</div>;

  return (
    <div className="fv-figurvisning">
      {fane !== "kilde" && <Kontrollrad>{segment}</Kontrollrad>}
      {fane === "figur" && (
        <div className="fv-figur-lerret" ref={lerret}>
          <div className="fv-figur-flate">
            {status?.visning ? (
              <Visningsramme
                info={info}
                art="figur"
                plass="panel"
                tittel={tittel}
                hoydeMaks={hoydeMaks}
                onParametre={(v) => {
                  parametre.current = v;
                }}
                stillbilde={stillbilde}
              />
            ) : (
              stillbilde
            )}
          </div>
        </div>
      )}
      {fane === "data" &&
        (innhold && innhold.kolonner.length ? (
          <Tabell
            etikett={`Data: ${tittel}`}
            overskrifter={data.overskrifter}
            rader={data.rader}
            totalt={innhold.rader.length}
            sortering={sortering}
            sorter={(k) => settSortering((s) => (s?.kolonne !== k ? { kolonne: k, synkende: false } : s.synkende ? null : { kolonne: k, synkende: true }))}
          />
        ) : (
          <Tilstandslinje tekst="Kan ikke vises her" />
        ))}
      {fane === "kilde" && <Kode {...p} sprak="json" foran={segment} />}
    </div>
  );
}
