/*
 * Excel i panelet: SheetJS CE leser filen i grensesnittet. Tabell med
 * kolonnebokstaver og radnumre, fast overskriftsrad og første kolonne, og arkfaner nederst som heter som arkene. Tall
 * uten format står med norsk format (1 234,5), ellers den formaterte teksten. Mangler verdien, vises formelen dempet.
 * Høyst 1 000 rader vises, og filer over 25 MB vises ikke.
 */
import { useEffect, useMemo, useState } from "react";
import { read, utils, type CellObject, type WorkBook } from "xlsx";
import { antallTekst, visningsnavn } from "../../filtyper";
import { Henter, Tilstandslinje, useBytes, type Visningsprops } from "../felles";
import { MAKS_RADER, MAKS_TABELL_BYTES, celletekst, forStorTekst } from "../hjelpere";
import { Tabell, type Celle } from "./Tabell";
import { erZip, sjekkZip } from "../zipgrense";
import { FigurBygger } from "../FigurBygger";
import { TABELLTEKST, Tabellkontroller, erBokstaver, sammendragsrader, useTabellanalyse } from "../Tabellkontroller";
import { somTall } from "../hjelpere";


interface Ark {
  navn: string;
  overskrifter: string[];
  radnumre: number[];
  rader: Celle[][];
  totalt: number;
}

function lesArk(wb: WorkBook, navn: string): Ark {
  const ws = wb.Sheets[navn];
  const ref = ws?.["!ref"];
  if (!ws || !ref) return { navn, overskrifter: [], radnumre: [], rader: [], totalt: 0 };
  const r = utils.decode_range(ref);
  const full = utils.decode_range((ws["!fullref"] as string | undefined) ?? ref);
  const kolonner = Math.min(r.e.c, r.s.c + 199) - r.s.c + 1;
  const overskrifter = Array.from({ length: kolonner }, (_, i) => utils.encode_col(r.s.c + i));
  const rader: Celle[][] = [];
  const radnumre: number[] = [];
  for (let rad = r.s.r; rad <= r.e.r && rader.length < MAKS_RADER; rad++) {
    const celler: Celle[] = [];
    for (let k = 0; k < kolonner; k++) {
      const c = celletekst(ws[utils.encode_cell({ r: rad, c: r.s.c + k })] as CellObject | undefined);
      celler.push(c ?? { tekst: "" });
    }
    rader.push(celler);
    radnumre.push(rad + 1);
  }
  return { navn, overskrifter, radnumre, rader, totalt: full.e.r - full.s.r + 1 };
}

export default function Xlsx(p: Visningsprops) {
  if (p.info.storrelse > MAKS_TABELL_BYTES) return <Tilstandslinje tekst={forStorTekst(p.info.storrelse)} />;
  return <Regneark {...p} />;
}

function Regneark({ info, oktId, last, settMeta, feilet }: Visningsprops) {
  const bytes = useBytes(info, last);
  const [aktivt, settAktivt] = useState(0);
  const [arknavn, settArknavn] = useState<string | undefined>(undefined);
  // Filtrer, Sammendrag, Lag figur og «Første rad er overskrift», for arket som vises.
  const analyse = useTabellanalyse(oktId, info, arknavn);
  // xlsx og ods er zip-filer: grensene for utpakket størrelse sjekkes før SheetJS pakker dem ut (en zip-bombe krasjet
  // ellers fanen). xls (BIFF) er ikke komprimert.
  const [sjekket, settSjekket] = useState<{ verdi: unknown; ok: boolean } | null>(null);
  useEffect(() => {
    if (bytes.status !== "klar") return;
    let aktiv = true;
    const verdi = bytes.verdi;
    (erZip(verdi) ? sjekkZip(verdi) : Promise.resolve()).then(
      () => aktiv && settSjekket({ verdi, ok: true }),
      () => aktiv && settSjekket({ verdi, ok: false }),
    );
    return () => {
      aktiv = false;
    };
  }, [bytes]);
  const bok = useMemo(() => {
    if (bytes.status !== "klar" || sjekket?.verdi !== bytes.verdi) return null;
    if (!sjekket.ok) return undefined;
    try {
      return read(bytes.verdi, { type: "array", cellFormula: true, cellNF: true, cellText: true, sheetRows: MAKS_RADER + 1 });
    } catch {
      return undefined;
    }
  }, [bytes, sjekket]);
  const ark = useMemo(() => (bok ? bok.SheetNames.map((n) => lesArk(bok, n)) : []), [bok]);

  useEffect(() => {
    if (bok) settMeta({ saeregent: antallTekst("xlsx", bok.SheetNames.length) });
  }, [bok, settMeta]);
  const valgtNavn = ark[Math.min(aktivt, ark.length - 1)]?.navn;
  useEffect(() => settArknavn(valgtNavn), [valgtNavn]);
  useEffect(() => {
    if (bytes.status === "feil" || bok === undefined) feilet();
  }, [bytes.status, bok, feilet]);

  if (bytes.status === "feil" || bok === undefined) return <Tilstandslinje tekst="Kunne ikke vise filen" />;
  if (bytes.status === "henter" || !bok) return <Henter />;
  const valgt = ark[Math.min(aktivt, ark.length - 1)];
  if (!valgt) return <Tilstandslinje tekst="Kan ikke vises her" />;

  const faner =
    ark.length > 1 ? (
      <div className="fv-arkfaner" role="tablist" aria-label="Ark">
        {ark.map((a, i) => (
          <button
            key={a.navn}
            type="button"
            role="tab"
            aria-selected={i === aktivt}
            tabIndex={i === aktivt ? 0 : -1}
            className={`fv-arkfane${i === aktivt ? " aktiv" : ""}`}
            onClick={() => settAktivt(i)}
            onKeyDown={(e) => {
              const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? ark.length - 1 : null;
              if (n === null) return;
              e.preventDefault();
              const ny = (n + ark.length) % ark.length;
              settAktivt(ny);
              (e.currentTarget.parentElement?.children[ny] as HTMLElement | undefined)?.focus();
            }}
          >
            {a.navn}
          </button>
        ))}
      </div>
    ) : null;

  // Filteret viser radene serveren fant, med overskriftene den fant. Ellers arket som før, med første rad som
  // overskrift når den er det (valgt av brukeren, eller funnet av serveren).
  const svar = analyse.svar?.ark === undefined || analyse.svar.ark === valgt.navn ? analyse.svar : undefined;
  const filtrert = analyse.filtrert && svar?.utdrag ? svar : undefined;
  const harOverskrift = analyse.overskrift ?? (svar ? !erBokstaver(svar.overskrifter) : false);
  const overskrifter = filtrert ? filtrert.overskrifter : harOverskrift ? (valgt.rader[0] ?? []).map((c) => c.tekst) : valgt.overskrifter;
  const rader = filtrert
    ? (filtrert.utdrag ?? []).map((r) => r.map((c) => ({ tekst: c, tall: somTall(c) !== null })))
    : harOverskrift
      ? valgt.rader.slice(1)
      : valgt.rader;
  return (
    <Tabell
      key={valgt.navn}
      etikett={`${visningsnavn(info.navn)}, ${valgt.navn}`}
      overskrifter={overskrifter}
      radnumre={filtrert ? undefined : harOverskrift ? valgt.radnumre.slice(1) : valgt.radnumre}
      bokstaver={!filtrert && !harOverskrift}
      rader={rader}
      totalt={filtrert ? filtrert.passer ?? rader.length : harOverskrift ? Math.max(0, valgt.totalt - 1) : valgt.totalt}
      bunn={faner}
      topp={<Tabellkontroller a={analyse} excel />}
      over={
        analyse.figur && svar ? (
          <FigurBygger key={`${info.url}:${valgt.navn}`} info={info} oktId={oktId} ark={valgt.navn} overskrift={analyse.overskrift} kolonner={svar.kolonner} />
        ) : undefined
      }
      sammendrag={analyse.sammendrag ? sammendragsrader(svar, overskrifter.length) : undefined}
      tom={filtrert ? TABELLTEKST.ingenRader : undefined}
    />
  );
}
