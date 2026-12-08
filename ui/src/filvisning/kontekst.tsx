/*
 * Konteksten for filvisningen. Samtale.tsx gir verdien med
 * `FilvisningKontekst.Provider` rundt samtalen. Svarene (bilder, fil-lenker, filkort, lysbildekort) og panelet «Filer»
 * leser den med `useFilvisning()` og slår opp filer med `useFil()`.
 *
 * Uten Provider (Ferdigheter, Kurs, tester) gjelder standardverdien: ingen samtale, og `vis` og `sporLeiv` gjør
 * ingenting. Da viser svarene et vanlig filkort.
 */
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { medGrunnmappe, oppslag, type Oppslagsresultat } from "./oppslag";
import type { Filfeilkode, Filinfo } from "./typer";

export interface Posisjon {
  /** Lysbilde eller side, fra 1. */
  side?: number;
  /** Rulleposisjon i piksler. */
  rulling?: number;
  /** Zoom i prosent. */
  zoom?: number;
}

export interface Filvisning {
  oktId?: string;
  /** Turen pågår: et bilde som mangler, viser «Venter på …». */
  arbeider: boolean;
  /** Øker når filer kan ha endret seg. oppslag.ts fornyer da det som er montert. */
  revisjon: number;
  /** Åpner filen i Filer, eller som eget skjermbilde under 860 px. */
  vis(fil: Filinfo, posisjon?: Posisjon): void;
  /** Filen som vises i Filer nå (rot + sti), for «Vises» på kortet. */
  vises?: { rot: string; sti: string };
  /** «Spør Leiv om filen»: legger filen ved i skrivefeltet og flytter fokus dit. */
  sporLeiv(fil: Filinfo): void;
}

/** Standardverdien: ingen samtale, og `vis` og `sporLeiv` gjør ingenting. */
export const STANDARD_FILVISNING: Filvisning = Object.freeze({
  oktId: undefined,
  arbeider: false,
  revisjon: 0,
  vis: () => {},
  vises: undefined,
  sporLeiv: () => {},
});

export const FilvisningKontekst = createContext<Filvisning>(STANDARD_FILVISNING);
FilvisningKontekst.displayName = "FilvisningKontekst";

export function useFilvisning(): Filvisning {
  return useContext(FilvisningKontekst);
}

export interface Filtilstand {
  status: "henter" | "klar" | "feil";
  info?: Filinfo;
  /** Mangler når selve oppslaget mislyktes (nettverket eller serveren), ikke filen. */
  feil?: Filfeilkode;
}

const HENTER: Filtilstand = { status: "henter" };
const tilTilstand = (r: Oppslagsresultat): Filtilstand => (r.status === "klar" ? { status: "klar", info: r.info } : { status: "feil", feil: r.feil });

/**
 * Slår opp en fil slik modellen skrev den (`ra`: «fig.png», «<min figur.png>», en absolutt sti …) i samtalen fra
 * konteksten. `grunnmappe` er mappen til Markdown-filen i panelet: relative stier slås da sammen med den. Slås opp på
 * nytt når `revisjon` øker. Uten samtale: «henter» til en samtale finnes. Uten `ra`: «feil» med «ugyldig».
 */
export function useFil(ra: string | undefined, grunnmappe?: string): Filtilstand {
  const { oktId, revisjon } = useFilvisning();
  const nokkel = ra === undefined ? undefined : medGrunnmappe(grunnmappe, ra);
  const fraBuffer = (): Filtilstand => {
    if (nokkel === undefined) return { status: "feil", feil: "ugyldig" };
    const r = oktId ? oppslag.iBuffer(oktId, nokkel) : undefined;
    return r ? tilTilstand(r) : HENTER;
  };
  const [tilstand, settTilstand] = useState<Filtilstand>(fraBuffer);

  useEffect(() => {
    settTilstand(fraBuffer());
    if (!oktId || nokkel === undefined) return;
    return oppslag.lytt(oktId, nokkel, (r) => settTilstand(tilTilstand(r)));
    // fraBuffer leser bare oktId og nokkel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oktId, nokkel]);

  const forrige = useRef(revisjon);
  useEffect(() => {
    if (forrige.current === revisjon) return;
    forrige.current = revisjon;
    if (oktId && nokkel !== undefined) oppslag.forny(oktId, nokkel);
  }, [revisjon, oktId, nokkel]);

  return tilstand;
}
