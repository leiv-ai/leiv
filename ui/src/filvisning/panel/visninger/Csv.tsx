/*
 * CSV og TSV i panelet: papaparse finner `;` og `,` selv, og TSV
 * bruker tabulator. Første rad er overskriftene. Klikk på en overskrift sorterer (stigende, synkende, som i filen).
 * Desimalkomma vises som det står. Høyst 1 000 rader vises, og filer over 25 MB vises ikke.
 */
import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
import { endelse, formaterTall, visningsnavn } from "../../filtyper";
import { Henter, Tilstandslinje, useTekst, type Visningsprops } from "../felles";
import { forStorTekst } from "../hjelpere";
import { MAKS_RADER, MAKS_TABELL_BYTES, somTall, sorterRader } from "../hjelpere";
import { Tabell, type Celle } from "./Tabell";
import { FigurBygger } from "../FigurBygger";
import { TABELLTEKST, Tabellkontroller, sammendragsrader, useTabellanalyse } from "../Tabellkontroller";

export default function Csv(p: Visningsprops) {
  if (p.info.storrelse > MAKS_TABELL_BYTES) return <Tilstandslinje tekst={forStorTekst(p.info.storrelse)} />;
  return <CsvInnhold {...p} />;
}

function CsvInnhold({ info, oktId, last, settMeta, feilet }: Visningsprops) {
  const tekst = useTekst(info, last, MAKS_TABELL_BYTES);
  // Filtrer, Sammendrag og Lag figur: regnet ut av serveren over alle radene.
  const a = useTabellanalyse(oktId, info);
  const [sortering, settSortering] = useState<{ kolonne: number; synkende: boolean } | null>(null);
  const tsv = endelse(info.navn) === "tsv";

  const tolket = useMemo(() => {
    if (tekst.status !== "klar") return null;
    const r = Papa.parse<string[]>(tekst.verdi.tekst, { delimiter: tsv ? "\t" : "", skipEmptyLines: "greedy", preview: MAKS_RADER + 1 });
    const rader = r.data.filter((x) => Array.isArray(x));
    // Antall rader i hele filen (uten overskriften), regnet fra linjeskiftene.
    const linjer = tekst.verdi.tekst.split(/\r\n|\r|\n/).filter((l) => l.trim()).length;
    return { overskrifter: rader[0] ?? [], data: rader.slice(1), totalt: Math.max(rader.length - 1, linjer - 1) };
  }, [tekst, tsv]);

  useEffect(() => {
    if (tolket) settMeta({ saeregent: `${formaterTall(tolket.totalt)} ${tolket.totalt === 1 ? "rad" : "rader"}` });
  }, [tolket, settMeta]);
  useEffect(() => {
    if (tekst.status === "feil") feilet();
  }, [tekst.status, feilet]);

  const filtrert = a.filtrert && a.svar?.utdrag ? a.svar : undefined;
  const rader = useMemo<Celle[][]>(() => {
    const data = filtrert ? filtrert.utdrag ?? [] : tolket?.data;
    if (!data) return [];
    const ordnet = sortering ? sorterRader(data, sortering.kolonne, sortering.synkende) : data;
    return ordnet.slice(0, MAKS_RADER).map((r) => r.map((c) => ({ tekst: c, tall: somTall(c) !== null })));
  }, [tolket, filtrert, sortering]);

  if (tekst.status === "henter") return <Henter />;
  if (tekst.status === "feil" || !tolket) return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  const forste = filtrert ? filtrert.overskrifter : tolket.overskrifter;
  const bredest = Math.max(forste.length, ...rader.slice(0, 50).map((r) => r.length));
  const overskrifter = Array.from({ length: bredest }, (_, i) => forste[i] ?? "");
  return (
    <Tabell
      etikett={visningsnavn(info.navn)}
      overskrifter={overskrifter}
      rader={rader}
      totalt={filtrert ? filtrert.passer ?? rader.length : tolket.totalt}
      topp={<Tabellkontroller a={a} />}
      over={a.figur && a.svar ? <FigurBygger key={info.url} info={info} oktId={oktId} kolonner={a.svar.kolonner} /> : undefined}
      sammendrag={a.sammendrag ? sammendragsrader(a.svar, overskrifter.length) : undefined}
      tom={filtrert ? TABELLTEKST.ingenRader : undefined}
      sortering={sortering}
      sorter={(k) =>
        settSortering((s) => (s?.kolonne !== k ? { kolonne: k, synkende: false } : s.synkende ? null : { kolonne: k, synkende: true }))
      }
    />
  );
}
