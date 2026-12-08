import { useEffect, useRef, useState } from "react";
import type { Kursspor, SporId } from "../../api";
import { Nordlys } from "../../komponenter/Nordlys";
import { fellesStartTekst, sporMeta } from "../../kurs";
import { useVistTema } from "../../tema";
import { illustrasjon } from "./Kursbilde";

/**
 * Sporvalget: «Lær å jobbe med Leiv» med ett kort per retning. Vises første gang og under
 * «Bytt retning». Hvert kort er én knapp med navn; knappens flate dekker hele kortet.
 * Hele innholdsflaten er natt med nordlyset bak i mørkt tema, og en lys vinterhimmel i lyst tema. Hvert kort har
 * retningens motiv øverst.
 * Himmelen står stille mens kortene ruller.
 */
export function Sporvalg({ spor, valgt, velg, fokusTittel = false }: {
  spor: Kursspor[];
  valgt: SporId | null;
  velg: (id: SporId) => Promise<void>;
  /** Åpnet med «Bytt retning» (#/kurs/retning): tittelen får fokus når lenken du sto på, er borte. */
  fokusTittel?: boolean;
}) {
  const [venter, settVenter] = useState<SporId | null>(null);
  const [feil, settFeil] = useState("");
  const tittel = useRef<HTMLHeadingElement>(null);
  const tema = useVistTema();

  // Etter «Bytt retning» forsvant lenken du sto på, og fokus falt til <body>: da får tittelen fokus, så tastaturet
  // fortsetter her og ikke øverst i sidepanelet. Kommer du fra sidepanelet, blir fokus der.
  useEffect(() => {
    if (fokusTittel && (!document.activeElement || document.activeElement === document.body)) tittel.current?.focus({ preventScroll: true });
  }, [fokusTittel]);

  const trykk = async (id: SporId) => {
    if (venter) return;
    settVenter(id);
    settFeil("");
    try {
      await velg(id);
    } catch (e) {
      settFeil((e as Error).message);
      settVenter(null);
    }
  };

  return (
    <div className={`ku-natt${tema === "lys" ? " dag" : ""}`}>
      {tema === "mork" && <Nordlys dempet />}
      <div className="side ku-side">
        <div className="sd-innhold ku-valg">
          <header className="ku-valg-hode">
            <h1 ref={tittel} tabIndex={-1} className="sd-tittel">
              Lær å jobbe med Leiv
            </h1>
            <p>Hva vil du bruke Leiv til? Velg en retning. Du kan bytte senere.</p>
          </header>

          {spor.length === 0 ? (
            <p className="sd-tom ku-valg-fot">Kurset finnes ikke i denne installasjonen.</p>
          ) : (
            <ul className="ku-retninger">
              {spor.map((s) => {
                const er = s.id === valgt;
                const hodeId = `ku-retning-${s.id}`;
                return (
                  <li key={s.id} className="ku-retning" aria-current={er ? "true" : undefined}>
                    <div className="ku-retning-bilde ku-nattbilde" aria-hidden="true">
                      <img src={`${illustrasjon(`retning-${s.id}`, tema)}#kort`} alt="" width={540} height={270} />
                    </div>
                    <div className="ku-retning-hode">
                      <h2 id={hodeId}>{s.tittel}</h2>
                      {er && <span className="etikett marine">Valgt</span>}
                    </div>
                    <p className="ku-retning-linje">{s.linje}</p>
                    {s.laerer.length > 0 && (
                      <>
                        <p className="ku-laerer-tittel">Du lærer å:</p>
                        <ul className="ku-laerer">
                          {s.laerer.map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    <div className="ku-retning-fot">
                      <span className="ku-retning-meta">{sporMeta(s)}</span>
                      <button
                        type="button"
                        className={`knapp ku-velg${er ? " primar" : ""}`}
                        aria-label={`${er ? "Fortsett med" : "Velg"} ${s.tittel}`}
                        aria-busy={venter === s.id || undefined}
                        onClick={() => void trykk(s.id)}
                      >
                        {venter === s.id ? <span className="spinner" aria-hidden="true" /> : er ? "Fortsett" : "Velg"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {fellesStartTekst(spor) && <p className="ku-valg-fot">{fellesStartTekst(spor)}</p>}
          {feil && <p className="sd-feil ku-valg-feil" role="alert">{feil}</p>}
        </div>
      </div>
    </div>
  );
}
