/* Meldingen om egne endepunkter på maskinen som ikke er bekreftet som lokale. Slike endepunkter får samme regler som en
   skytjeneste, også når de ble lagt til i en eldre utgave som regnet dem som lokale. Meldingen vises i Innstillinger ›
   KI-modeller, i modellvelgeren og i Planlagt til brukeren lukker den. Valget huskes bare i denne nettleseren. */
import { erUkjentEndepunkt, type Modelloppsett } from "./api";

export const UKJENTE_ENDEPUNKTER =
  "Leiv behandler nå egne endepunkter på denne maskinen som skytjenester, fordi programmet bak kan sende tekstene videre. Kjører modellen bare her, velger du «Merk som lokal» under Innstillinger › KI-modeller.";

export const UKJENTE_ENDEPUNKTER_LUKK = "Greit";

const NOKKEL = "leiv.ukjenteEndepunkter.lukket";

type Lager = Pick<Storage, "getItem" | "setItem">;

function standardlager(): Lager | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Om meldingen skal vises: minst ett eget endepunkt på maskinen er ikke bekreftet, og brukeren har ikke lukket den. */
export function visUkjenteEndepunkter(modeller: readonly Pick<Modelloppsett, "type" | "baseUrl" | "tilbyder" | "bekreftetLokal">[], lager: Lager | undefined = standardlager()): boolean {
  if (!modeller.some((m) => erUkjentEndepunkt(m))) return false;
  try {
    return lager?.getItem(NOKKEL) !== "1";
  } catch {
    return true;
  }
}

/** Brukeren har lest meldingen. */
export function lukkUkjenteEndepunkter(lager: Lager | undefined = standardlager()): void {
  try {
    lager?.setItem(NOKKEL, "1");
  } catch {}
}
