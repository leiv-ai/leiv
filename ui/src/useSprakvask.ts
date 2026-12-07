import { useEffect, useRef, useState } from "react";
import { api, type Malform, type Vaskeresultat } from "./api";

/** Hvert tekstfelt eller svar eier sitt eget kall. Serveren stopper Ollama når forbindelsen lukkes. */
export function useSprakvask() {
  const aktiv = useRef<AbortController | null>(null);
  const [tilstand, settTilstand] = useState<"klar" | "vasker" | "stoppet">("klar");

  useEffect(() => () => {
    aktiv.current?.abort();
    aktiv.current = null;
  }, []);

  function stopp() {
    if (!aktiv.current) return;
    aktiv.current.abort();
    aktiv.current = null;
    settTilstand("stoppet");
  }

  async function start(tekst: string, valg: { mal?: Malform; stil?: string } = {}) {
    if (aktiv.current) return;
    const jobb = new AbortController();
    aktiv.current = jobb;
    settTilstand("vasker");
    try {
      const svar = await api.send<Vaskeresultat>("/sprakvask", { tekst, ...valg }, "POST", jobb.signal);
      if (!jobb.signal.aborted) return svar;
    } catch (feil) {
      if (!jobb.signal.aborted) throw feil;
    } finally {
      if (aktiv.current === jobb) {
        aktiv.current = null;
        settTilstand("klar");
      }
    }
  }

  return { start, stopp, vasker: tilstand === "vasker", stoppet: tilstand === "stoppet" };
}
