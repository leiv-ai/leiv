/*
 * Kontrollene over en tabell i panelet: søkefeltet «Filtrer», bryteren «Sammendrag»,
 * «Første rad er overskrift» under ⋯ (Excel) og knappen «Lag figur».
 *
 * Filter og sammendrag regnes ut av serveren over alle radene i filen (i barneprosessen, med tids- og minnegrense), med
 * den samme koden agenten bruker i `les_tabell`. Filteret sendes 300 ms etter siste tast.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { IkonFigur, IkonSok } from "../../komponenter/Ikoner";
import { Flerevalg } from "../../komponenter/samtale/svar/Meny";
import { hentTabell, SAMMENDRAGSRADER, sammendragstekst } from "../figurklient";
import type { Filinfo, Tabellsammendrag } from "../typer";
import type { Celle } from "./visninger/Tabell";

export const TABELLTEKST = {
  filtrer: "Filtrer",
  sammendrag: "Sammendrag",
  lagFigur: "Lag figur",
  ingenRader: "Ingen rader passer",
  forsteRad: "Første rad er overskrift",
} as const;

/** Kolonnebokstavene i Excel («A», «B» …, «AA»). */
export function kolonnebokstav(i: number): string {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Er overskriftene bare kolonnebokstaver (A, B, C …)? Da fant serveren ingen overskriftsrad. */
export const erBokstaver = (o: readonly string[]) => o.length > 0 && o.every((x, i) => x === kolonnebokstav(i));

export interface Tabellanalyse {
  filter: string;
  settFilter(s: string): void;
  sammendrag: boolean;
  settSammendrag(b: boolean): void;
  figur: boolean;
  settFigur(b: boolean): void;
  /** Excel: valgt av brukeren, ellers undefined (serveren avgjør). */
  overskrift?: boolean;
  settOverskrift(b: boolean): void;
  /** Siste svar fra serveren (sammendrag, typer og radene som passet filteret). */
  svar?: Tabellsammendrag;
  /** Svaret gjelder filteret som står i feltet nå. */
  filtrert: boolean;
  henter: boolean;
  feil?: string;
}

/** Kaller tabellruta når filteret, sammendraget eller «Lag figur» trenger det. */
export function useTabellanalyse(oktId: string, info: Filinfo, ark?: string): Tabellanalyse {
  const [filter, settFilter] = useState("");
  const [sammendrag, settSammendrag] = useState(false);
  const [figur, settFigur] = useState(false);
  const [overskrift, settOverskrift] = useState<boolean | undefined>(undefined);
  const [svar, settSvar] = useState<{ nokkel: string; verdi: Tabellsammendrag }>();
  const [henter, settHenter] = useState(false);
  const [feil, settFeil] = useState<string>();
  const tekst = filter.trim().slice(0, 200);
  const trengs = Boolean(tekst || sammendrag || figur);
  const nokkel = JSON.stringify([info.url, ark ?? "", overskrift ?? null, tekst]);
  const forrigeTekst = useRef(tekst);

  useEffect(() => {
    if (!trengs) return;
    const k = new AbortController();
    // Filteret venter til brukeren har sluttet å skrive (300 ms). Brytere og ark svarer med en gang.
    const vent = forrigeTekst.current !== tekst ? 300 : 0;
    forrigeTekst.current = tekst;
    const t = setTimeout(
      () => {
        settHenter(true);
        hentTabell(oktId, { sti: info.sti, rot: info.rot, ark, overskrift, ...(tekst ? { filter: { tekst }, medRader: true } : {}) }, k.signal).then(
          (v) => {
            if (k.signal.aborted) return;
            settSvar({ nokkel, verdi: v });
            settFeil(undefined);
            settHenter(false);
          },
          (e: Error) => {
            if (k.signal.aborted) return;
            settFeil(e.message);
            settHenter(false);
          },
        );
      },
      vent,
    );
    return () => {
      clearTimeout(t);
      k.abort();
    };
  }, [trengs, nokkel, oktId, info.sti, info.rot, ark, overskrift, tekst]);

  return {
    filter,
    settFilter,
    sammendrag,
    settSammendrag,
    figur,
    settFigur,
    overskrift,
    settOverskrift,
    svar: svar?.verdi,
    filtrert: Boolean(tekst && svar?.nokkel === nokkel),
    henter,
    feil: trengs ? feil : undefined,
  };
}

/** Sammendragsradene til tabellen: én celle per kolonne, i samme rekkefølge som overskriftene. */
export function sammendragsrader(svar: Tabellsammendrag | undefined, antallKolonner: number): { navn: string; celler: Celle[] }[] | undefined {
  if (!svar) return undefined;
  return SAMMENDRAGSRADER.map(([rad, navn]) => ({
    navn,
    celler: Array.from({ length: antallKolonner }, (_, i) => sammendragstekst(svar.kolonner[i], rad)),
  }));
}

export function Tabellkontroller({ a, excel = false }: { a: Tabellanalyse; excel?: boolean }) {  const harOverskrift = a.overskrift ?? (a.svar ? !erBokstaver(a.svar.overskrifter) : false);
  const meny = useMemo(
    () => [{ etikett: TABELLTEKST.forsteRad, valgt: harOverskrift, gjor: () => a.settOverskrift(!harOverskrift) }],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [harOverskrift, a.settOverskrift],
  );
  return (
    <>
      <div className="fv-kontroller fv-tabellkontroller">
        <label className="fv-filtrer">
          <IkonSok str={15} />
          <input type="search" className="fv-filtrer-felt" placeholder={TABELLTEKST.filtrer} aria-label={TABELLTEKST.filtrer} value={a.filter} maxLength={200} onChange={(e) => a.settFilter(e.target.value)} />
          {a.henter && <span className="spinner" aria-hidden="true" />}
        </label>
        <label className="bryter-ramme fv-bryt">
          <button type="button" role="switch" className="bryter" aria-checked={a.sammendrag} onClick={() => a.settSammendrag(!a.sammendrag)} />
          {TABELLTEKST.sammendrag}
        </label>
        {excel && <Flerevalg etikett="Flere valg for tabellen" klasse="fv-tabellmeny" punkter={meny} />}
        <span className="fv-kontroller-fyll" />
        <button type="button" className="knapp liten fv-kontrollknapp fv-lagfigur" aria-pressed={a.figur} onClick={() => a.settFigur(!a.figur)}>
          <IkonFigur str={15} />
          {TABELLTEKST.lagFigur}
        </button>
      </div>
      {a.feil && (
        <p className="fv-tabell-melding" role="status">
          {a.feil}
        </p>
      )}
    </>
  );
}
