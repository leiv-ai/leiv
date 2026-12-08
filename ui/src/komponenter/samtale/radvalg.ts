/* Ren logikk for listen i modellvelgeren (Katalogliste i ModellVelger.tsx): hvilken rad som er aktiv, og hva Enter
   eller et klikk på en rad gjør. Uten React, så testene kan lese den.

   Aktiv rad holdes som en nøkkel (del + modellnøkkel), ikke som en indeks. Listen kan endre seg mens velgeren er åpen
   (katalogen hentes på nytt når den åpnes, og en favoritt legger til en rad øverst). Indeksen regnes da ut på nytt fra
   nøkkelen, så markeringen og Enter alltid gjelder samme rad. */
import type { Tilbyderhandling } from "../../modellkatalog";

/** Raden som er aktiv når listen åpnes: den valgte modellen, ellers første rad. */
export function startrad(rader: readonly { modellId?: string }[], valgtModellId: string | undefined): number {
  if (!valgtModellId) return 0;
  return Math.max(0, rader.findIndex((m) => m.modellId === valgtModellId));
}

/**
 * Hvilken rad som er aktiv.
 * - «valgt»: den valgte modellen. Gjelder fra åpning til brukeren flytter markeringen selv, også når listen endres.
 * - «forste»: første rad (etter et nytt søk).
 * - «rad»: raden brukeren flyttet til (piltast, Home/End, mus, F eller stjerne). `indeks` er der raden sto sist,
 *   og brukes bare når raden er borte fra listen.
 */
export type Aktivvalg = { type: "valgt" } | { type: "forste" } | { type: "rad"; nokkel: string; indeks: number };

export const FOLG_VALGT: Aktivvalg = { type: "valgt" };

/** Delene i listen slik `lagVisning` gir dem: favorittene har id «favoritter». */
interface Del {
  id: string;
  grupper: readonly { rader: readonly { nokkel: string }[] }[];
}

/** Nøkkelen til en rad: «f:» i Favoritter, ellers «g:», så samme modell kan stå både som favoritt og i gruppen. */
export function radnokkel(del: string, modellnokkel: string): string {
  return `${del === "favoritter" ? "f" : "g"}:${modellnokkel}`;
}

const modelldel = (radnokkel: string) => radnokkel.slice(2).replace(/#\d+$/, "");

/**
 * Én nøkkel per rad, i samme rekkefølge som `flat` fra `lagVisning`. Står samme modellnøkkel flere ganger i samme del
 * (to egne endepunkter med samme modellnavn), får de neste et løpenummer, så nøklene alltid er entydige.
 */
export function radnokler(deler: readonly Del[]): string[] {
  const sett = new Map<string, number>();
  const ut: string[] = [];
  for (const d of deler)
    for (const g of d.grupper)
      for (const m of g.rader) {
        const n = radnokkel(d.id, m.nokkel);
        const antall = sett.get(n) ?? 0;
        sett.set(n, antall + 1);
        ut.push(antall ? `${n}#${antall + 1}` : n);
      }
  return ut;
}

/**
 * Indeksen til den aktive raden i listen slik den er nå. `nokler` og `rader` er like lange (radnokler og flat).
 * En rad brukeren valgte, men som er borte (favoritten ble fjernet), går over til samme modell i en annen del, og
 * ellers til raden som nå står på samme plass.
 */
export function aktivRad(nokler: readonly string[], rader: readonly { modellId?: string }[], valg: Aktivvalg, valgtModellId: string | undefined): number {
  if (!nokler.length) return 0;
  if (valg.type === "valgt") return startrad(rader, valgtModellId);
  if (valg.type === "forste") return 0;
  const her = nokler.indexOf(valg.nokkel);
  if (her >= 0) return her;
  const modell = modelldel(valg.nokkel);
  const annen = nokler.findIndex((n) => modelldel(n) === modell);
  if (annen >= 0) return annen;
  return Math.min(Math.max(0, valg.indeks), nokler.length - 1);
}

/** Valget som gjør rad `indeks` aktiv (brukeren flyttet selv). */
export function velgRadNr(nokler: readonly string[], indeks: number): Aktivvalg {
  return nokler[indeks] === undefined ? FOLG_VALGT : { type: "rad", nokkel: nokler[indeks], indeks };
}

/**
 * Hva et valg av en rad gjør.
 * - «velg»: modellen kan brukes og velges.
 * - «kjor»: handlingen er trygg å kjøre straks («Legg til nøkkel» folder bare ut et felt).
 * - «fokuser-handling»: handlingen installerer, logger inn, starter et program eller åpner en side. Den kjøres ikke av
 *   Enter eller et klikk på raden. Fokus går til knappen i gruppeoverskriften, så brukeren må velge den selv.
 * - «ingen»: modellen kan ikke brukes, og tilbyderen har ingen handling.
 */
export type Radvalg = "velg" | "kjor" | "fokuser-handling" | "ingen";

export function radvalg(brukbar: boolean, handling: Tilbyderhandling | null | undefined): Radvalg {
  if (brukbar) return "velg";
  if (!handling) return "ingen";
  return handling === "legg-til-nokkel" ? "kjor" : "fokuser-handling";
}
