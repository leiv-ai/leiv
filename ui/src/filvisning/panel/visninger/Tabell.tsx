/*
 * Tabellen for Excel og CSV i panelet: en ekte <table> med <th scope>,
 * fast overskriftsrad og første kolonne. Tall står til høyre. React escaper alt (aldri sheet_to_html).
 * Sammendraget er fem rader øverst, med radnavnet i første kolonne. Tabellen bak en figur
 * («Data») bruker den samme tabellen.
 */
import type { ReactNode } from "react";
import { viserTekst } from "../hjelpere";

export interface Celle {
  tekst: string;
  /** Tall: høyrejustert. */
  tall?: boolean;
  /** Formel uten lagret verdi: vises dempet. */
  formel?: boolean;
}

export interface Tabellprops {
  /** Overskriftene. Excel: kolonnebokstavene. CSV: første rad. */
  overskrifter: string[];
  rader: Celle[][];
  /** Første kolonne er radnumre (Excel). */
  radnumre?: number[];
  /** Sortering (CSV): kolonne og retning. */
  sortering?: { kolonne: number; synkende: boolean } | null;
  sorter?: (kolonne: number) => void;
  /** «Viser 1 000 av 25 400 rader». */
  totalt: number;
  etikett: string;
  bunn?: ReactNode;
  /** Over tabellen: «Filtrer», «Sammendrag» og «Lag figur». */
  topp?: ReactNode;
  /** Over tabellen, men inni rullefeltet («Lag figur»): ruller bort, så tabellen får plassen. */
  over?: ReactNode;
  /** Sammendragsradene øverst («Antall», «Sum», «Snitt», «Min», «Maks»), med en celle per kolonne. */
  sammendrag?: { navn: string; celler: Celle[] }[];
  /** Står i stedet for radene når det ikke er noen («Ingen rader passer»). */
  tom?: string;
  /** Overskriftene er kolonnebokstaver (Excel uten overskriftsrad): midtstilt og dempet. */
  bokstaver?: boolean;
}

export function Tabell({ overskrifter, rader, radnumre, sortering, sorter, totalt, etikett, bunn, topp, over, sammendrag, tom, bokstaver = Boolean(radnumre) }: Tabellprops) {
  const viser = viserTekst(rader.length, totalt);
  // Med sammendrag trengs en første kolonne til radnavnene. Excel har den alt (radnumrene).
  const nrKolonne = Boolean(radnumre || sammendrag?.length);
  return (
    <div className="fv-tabellvisning">
      {topp}
      <div className="fv-tabell-rull" tabIndex={0} role="region" aria-label={etikett}>
        {over}
        <table className={`fv-tabell${nrKolonne ? " med-nr" : ""}${bokstaver ? " bokstaver" : ""}`}>
          <thead>
            <tr>
              {nrKolonne && <td className="fv-tabell-hjorne" aria-hidden="true" />}
              {overskrifter.map((o, i) => {
                const sortert = sortering?.kolonne === i ? (sortering.synkende ? "descending" : "ascending") : undefined;
                return (
                  <th key={i} scope="col" aria-sort={sorter ? sortert ?? "none" : undefined}>
                    {sorter ? (
                      <button type="button" className="fv-sorter" onClick={() => sorter(i)}>
                        <span>{o}</span>
                        <span className={`fv-sorter-pil${sortert ? " pa" : ""}${sortering?.synkende ? " ned" : ""}`} aria-hidden="true">
                          ▲
                        </span>
                      </button>
                    ) : (
                      o
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sammendrag?.map((s) => (
              <tr key={`s-${s.navn}`} className="fv-sammendrag">
                <th scope="row" className="fv-tabell-nr">
                  {s.navn}
                </th>
                {overskrifter.map((_, k) => {
                  const c = s.celler[k];
                  return (
                    <td key={k} className={c?.tall ? "tall" : ""}>
                      {c?.tekst ?? ""}
                    </td>
                  );
                })}
              </tr>
            ))}
            {rader.map((rad, r) => (
              <tr key={r}>
                {nrKolonne && (
                  <th scope="row" className="fv-tabell-nr">
                    {radnumre ? radnumre[r] : r + 1}
                  </th>
                )}
                {overskrifter.map((_, k) => {
                  const c = rad[k];
                  return (
                    <td key={k} className={`${c?.tall ? "tall" : ""}${c?.formel ? " formel" : ""}`} title={c && c.tekst.length > 40 ? c.tekst : undefined}>
                      {c?.tekst ?? ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {tom && rader.length === 0 && (
          <p className="fv-tabell-tom" role="status">
            {tom}
          </p>
        )}
        {viser && <p className="fv-avkortet">{viser}</p>}
      </div>
      {bunn}
    </div>
  );
}
