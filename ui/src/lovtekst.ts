/* Lovtekst fra Lovdata-indeksen delt i ledd og punkter, så paragrafdialogen i Lovsøk kan vise
   ledd med luft imellom og bokstav- og nummerpunkter med innrykk. Ren TS, testes i Node. */

export interface Lovlinje {
  /** «a.», «b)», «1.» – bare for punkter. */
  merke?: string;
  tekst: string;
}

/** Et ledd: linjene i rekkefølge, der punktene har `merke`. */
export type Ledd = Lovlinje[];

/** Punkt i en liste: én bokstav eller et tall, så punktum eller parentes og mellomrom («a. …», «b) …», «12. …»). */
const PUNKT = /^((?:[a-zæøå]|\d{1,3})[.)])\s+(.*)$/;

function tolkLinje(linje: string): Lovlinje {
  const m = PUNKT.exec(linje);
  return m ? { merke: m[1], tekst: m[2] } : { tekst: linje };
}

/**
 * Deler paragrafteksten i ledd. Er leddene skilt med tom linje, brukes det. Ellers (eldre indeks der alt er
 * enkle linjeskift) regnes hver linje som ikke er et punkt, som starten på et nytt ledd – i Lovdata står
 * punktlister inne i leddet, og tekst etter en liste er nesten alltid et nytt ledd.
 */
export function delLovtekst(tekst: string): Ledd[] {
  const rent = tekst.replace(/\r\n?/g, "\n").trim();
  if (!rent) return [];
  const linjer = (blokk: string) => blokk.split("\n").map((l) => l.trim()).filter(Boolean).map(tolkLinje);

  if (/\n[ \t]*\n/.test(rent)) {
    return rent.split(/\n[ \t]*\n+/).map(linjer).filter((l) => l.length > 0);
  }

  const ledd: Ledd[] = [];
  for (const linje of linjer(rent)) {
    if (linje.merke && ledd.length) ledd[ledd.length - 1].push(linje);
    else ledd.push([linje]);
  }
  return ledd;
}
