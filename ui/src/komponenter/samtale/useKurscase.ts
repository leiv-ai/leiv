/*
 * Casen samtalen hører til: henter GET /api/kurs/caser/:id og lager visningen av
 * casen eller delen med casevisning() fra kurscase.ts. Svaret huskes per case, så case-linjen står med en gang når
 * forsiden blir til en samtale etter Send.
 */
import { useEffect, useMemo, useState } from "react";
import { api, type Casesvar } from "../../api";
import { casevisning, type Casevisning } from "../../kurscase";
import { modulNummer, type Kurscasevalg } from "./caselinje-logikk";

const hentet = new Map<string, Casesvar>();

export interface Kurscasetilstand {
  svar?: Casesvar;
  /** Undefined til svaret er hentet, og når delen ikke finnes. */
  visning?: Casevisning;
  /** Plassen modulen har i retningen, til «Tilbake til modul {n}». */
  modulNr?: number;
  /** Serverens tekst når casen ikke kunne hentes («Fant ikke casen.»). */
  feil?: string;
  laster: boolean;
}

export function useKurscase(kc: Kurscasevalg | undefined): Kurscasetilstand {
  const id = kc?.id;
  const del = kc?.del;
  const [tilstand, settTilstand] = useState<{ id?: string; svar?: Casesvar; feil?: string; laster: boolean }>(() => ({
    id,
    svar: id ? hentet.get(id) : undefined,
    laster: !!id,
  }));

  useEffect(() => {
    if (!id) return;
    let aktiv = true;
    settTilstand((t) => (t.id === id ? { ...t, laster: true } : { id, svar: hentet.get(id), laster: true }));
    api
      .hent<Casesvar>(`/kurs/caser/${encodeURIComponent(id)}`)
      .then((svar) => {
        hentet.set(id, svar);
        if (aktiv) settTilstand({ id, svar, laster: false });
      })
      .catch((e: Error) => {
        if (aktiv) settTilstand((t) => ({ id, svar: t.id === id ? t.svar : undefined, feil: e.message, laster: false }));
      });
    return () => {
      aktiv = false;
    };
  }, [id]);

  const gjelder = !!id && tilstand.id === id;
  const svar = gjelder ? tilstand.svar : undefined;
  const visning = useMemo(() => (svar ? casevisning(svar.kurscase, del) : undefined), [svar, del]);
  return {
    svar,
    visning,
    // Plassen i retningen fra serveren. Eldre servere sendte den ikke: da nummeret i id-en.
    modulNr: svar ? (svar.modul?.nummer ?? modulNummer(svar.kurscase.modul)) : undefined,
    feil: gjelder && !svar ? tilstand.feil : undefined,
    laster: gjelder ? tilstand.laster : !!id,
  };
}
