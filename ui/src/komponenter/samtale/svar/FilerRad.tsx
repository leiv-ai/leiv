/*
 * «Filer» nederst i svaret: filene som ble laget eller endret
 * i turen, også av skript. Dokumenter først, så bilder, så kode og annet. Fire kort vises, resten bak «Vis alle (n)».
 * Filer som alt står som bilde eller lysbildekort i svaret, står ikke her.
 */
import { useEffect, useId, useMemo, useState } from "react";
import { useFilvisning } from "../../../filvisning/kontekst";
import { oppslag } from "../../../filvisning/oppslag";
import type { TurFil } from "../../../filvisning/typer";
import { Filkort } from "./Filkort";
import { meldTurfiler } from "./turfiler";
import { KORT_FOR_VIS_ALLE, filerIRaden, synligeKort } from "./utvalg";

/** Stien slik den står i turen, når modellen skrev den relativt («./fig.png», «fig%20a.png» → «fig.png», «fig a.png»). */
function somRelativ(ra: string): string {
  let s = ra.trim().replace(/^<|>$/g, "");
  try {
    s = decodeURIComponent(s);
  } catch {
    // Løst %-tegn.
  }
  return s.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
}

const like = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * Stiene (relativ til arbeidsmappen) som strengene fra modellen peker på. Før oppslaget har svart, brukes strengen
 * selv, så en fil ikke først står i raden og så forsvinner.
 */
export function useLosteStier(strenger: readonly string[]): ReadonlySet<string> {
  const { oktId } = useFilvisning();
  const nokkel = strenger.join("\u0000");
  const [stier, settStier] = useState<ReadonlySet<string>>(() => new Set(strenger.map(somRelativ)));
  useEffect(() => {
    const liste = nokkel ? nokkel.split("\u0000") : [];
    const svar = new Map<string, string>(liste.map((s) => [s, somRelativ(s)]));
    const oppdater = () => settStier((forrige) => {
      const ny = new Set(svar.values());
      return like(forrige, ny) ? forrige : ny;
    });
    oppdater();
    if (!oktId) return;
    const av = liste.map((s) =>
      oppslag.lytt(oktId, s, (r) => {
        if (r.status === "klar") {
          if (r.info.gjeldende) svar.set(s, r.info.sti);
          else svar.delete(s);
        }
        oppdater();
      }),
    );
    return () => av.forEach((f) => f());
  }, [oktId, nokkel]);
  return stier;
}

export function FilerRad({ filer, utelat, arbeider }: { filer: readonly TurFil[]; utelat: ReadonlySet<string>; arbeider?: boolean }) {
  const [alle, settAlle] = useState(false);
  const tittelId = useId();
  const rad = useMemo(() => filerIRaden(filer, utelat), [filer, utelat]);
  // Turens filer gjelder for hele samtalen: HTML-kortet kjører bare sider agenten laget.
  const { oktId } = useFilvisning();
  const tur = useId();
  useEffect(() => (oktId ? meldTurfiler(oktId, tur, filer) : undefined), [oktId, tur, filer]);
  if (rad.length === 0) return null;
  const synlige = synligeKort(rad, alle);
  return (
    <section className="svar-filer" aria-labelledby={tittelId}>
      <h3 className="svar-filer-tittel" id={tittelId}>
        Filer
      </h3>
      <ul className="svar-filer-liste">
        {synlige.map((f) => (
          <li key={f.sti}>
            <Filkort ra={f.sti} turfil={f} arbeider={arbeider} />
          </li>
        ))}
      </ul>
      {rad.length > KORT_FOR_VIS_ALLE && (
        <button type="button" className="knapp lenke liten svar-vis-alle" aria-expanded={alle} onClick={() => settAlle(!alle)}>
          {alle ? "Vis færre" : `Vis alle (${rad.length})`}
        </button>
      )}
    </section>
  );
}
