/**
 * Logger 401-svar fra API-et. I skrivebordsappen skriver app/main.ts alt serveren skriver ut, til
 * loggfila skrivebord.log i datamappen (~/.leiv/logg/skrivebord.log). Uten denne linjen viste loggen ingenting når
 * arbeidsflaten fikk «Leiv må åpnes på nytt».
 *
 * Linjen har tidspunktet, metoden, stien og om hodet x-leiv-token var med. Aldri selve nøkkelen, og ikke spørrestrengen.
 * Samme linje skrives høyst én gang per 10 sekunder, og høyst 30 linjer per minutt, så et program som spør om og om igjen,
 * ikke fyller loggen. Svar som ble holdt tilbake, telles i neste linje.
 */

const LIKE_MS = 10_000;
const MINUTT_MS = 60_000;
const MAKS_PER_MINUTT = 30;
const MAKS_STI = 160;

export type Tilgangslogg = (metode: string, sti: string, medHode: boolean) => void;

/**
 * Et tak for andre linjer om tilgang (for eksempel avviste lenker, se klientbruker.ts): høyst 30 linjer per minutt.
 * Linjer som ble holdt tilbake, telles i neste linje som skrives (`tilbake` gir teksten for det, se svarUventetFeil i
 * server.ts).
 */
export function lagLoggtak(
  valg: { skriv?: (linje: string) => void; naa?: () => number; tilbake?: (antall: number) => string } = {},
): (linje: string) => void {
  const skriv = valg.skriv ?? ((linje: string) => console.error(linje));
  const tilbaketekst = valg.tilbake ?? ((n: number) => `${n} ${n === 1 ? "linje" : "linjer"} til om tilgang er ikke logget siden forrige linje.`);
  const naa = valg.naa ?? Date.now;
  let minuttStart = -Infinity;
  let iMinuttet = 0;
  let holdtTilbake = 0;
  return (linje) => {
    const t = naa();
    if (t - minuttStart >= MINUTT_MS) {
      minuttStart = t;
      iMinuttet = 0;
    }
    if (iMinuttet >= MAKS_PER_MINUTT) {
      holdtTilbake++;
      return;
    }
    iMinuttet++;
    const tilbake = holdtTilbake ? ` ${tilbaketekst(holdtTilbake)}` : "";
    holdtTilbake = 0;
    skriv(`${linje}${tilbake}`);
  };
}

export function lagTilgangslogg(valg: { skriv?: (linje: string) => void; naa?: () => number } = {}): Tilgangslogg {
  const skriv = valg.skriv ?? ((linje: string) => console.warn(linje));
  const naa = valg.naa ?? Date.now;
  const sist = new Map<string, number>();
  let minuttStart = -Infinity;
  let iMinuttet = 0;
  let holdtTilbake = 0;
  return (metode, sti, medHode) => {
    const t = naa();
    if (t - minuttStart >= MINUTT_MS) {
      minuttStart = t;
      iMinuttet = 0;
    }
    // Bare synlige ASCII-tegn (stien fra URL er allerede prosentkodet), og ikke for lang.
    const ren = `${metode.replace(/[^A-Z]/g, "").slice(0, 10) || "?"} ${sti.replace(/[^\x21-\x7e]/g, "?").slice(0, MAKS_STI)}`;
    const nokkel = `${ren} ${medHode}`;
    const forrige = sist.get(nokkel);
    if ((forrige !== undefined && t - forrige < LIKE_MS) || iMinuttet >= MAKS_PER_MINUTT) {
      holdtTilbake++;
      return;
    }
    sist.delete(nokkel);
    sist.set(nokkel, t);
    if (sist.size > 200) sist.delete(sist.keys().next().value as string);
    iMinuttet++;
    const hode = medHode ? "med x-leiv-token, men nøkkelen gjelder ikke her" : "uten x-leiv-token";
    const tilbake = holdtTilbake ? ` ${holdtTilbake} svar til med 401 er ikke logget siden forrige linje.` : "";
    holdtTilbake = 0;
    skriv(`${new Date(t).toISOString()} Tilgang: 401 på ${ren} (${hode}).${tilbake}`);
  };
}
