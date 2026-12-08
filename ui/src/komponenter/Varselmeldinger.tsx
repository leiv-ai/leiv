import { useEffect, useRef, useState } from "react";
import { lyttPaVarsler, type Varselhendelse } from "../varsler";
import "../stiler/varsler.css";

/* Varsler fra Leiv som meldinger øverst til høyre i arbeidsflaten (se ../varsler.ts). Monteres én gang i
   App.tsx: <Varselmeldinger />. Hver melding står i 12 sekunder (lenger mens musen er over den) og kan lukkes. */

const VISNINGSTID_MS = 12_000;
const MAKS = 3;

export function Varselmeldinger() {
  const [varsler, settVarsler] = useState<Varselhendelse[]>([]);
  const tidtakere = useRef(new Map<string, number>());

  const fjern = (id: string) => {
    window.clearTimeout(tidtakere.current.get(id));
    tidtakere.current.delete(id);
    settVarsler((v) => v.filter((x) => x.id !== id));
  };
  const planleggFjerning = (id: string) => {
    window.clearTimeout(tidtakere.current.get(id));
    tidtakere.current.set(id, window.setTimeout(() => fjern(id), VISNINGSTID_MS));
  };

  useEffect(() => {
    const slutt = lyttPaVarsler((h) => {
      settVarsler((v) => [...v.filter((x) => x.id !== h.id), h].slice(-MAKS));
      planleggFjerning(h.id);
    });
    const alle = tidtakere.current;
    return () => {
      slutt();
      for (const t of alle.values()) window.clearTimeout(t);
      alle.clear();
    };
  }, []);

  return (
    <div className="vm-liste" role="status" aria-live="polite">
      {varsler.map((v) => (
        <div
          key={v.id}
          className="vm-melding"
          onMouseEnter={() => window.clearTimeout(tidtakere.current.get(v.id))}
          onMouseLeave={() => planleggFjerning(v.id)}
        >
          <div className="vm-tekst">
            <div className="vm-tittel">{v.tittel}</div>
            {v.tekst && <div className="vm-brod">{v.tekst}</div>}
          </div>
          <button type="button" className="knapp tekst liten vm-lukk" onClick={() => fjern(v.id)} aria-label="Lukk varselet" title="Lukk">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
