/*
 * «Sende til sky?» i arbeidsloggen: Leiv har funnet noe som ser ut som fødselsnummer eller D-nummer i innhold som skal til
 * en skymodell, og spør først. Samme ramme som godkjenningskortene, og samme rolige tekst
 * som «Bytte til sky?» i modellvelgeren. Tekstene står i personverntekst.ts.
 *
 * - «Tillat» sender innholdet. Valget gjelder fila (og versjonen) resten av samtalen. Gjaldt kortet bare treff fra et søk
 *   eller noen av linjene, gjelder valget bare dem (`utdrag` i src/agent/personvern.ts).
 * - «Avslå» holder det tilbake. Agenten får beskjed om ikke å lese det på andre måter.
 * - «Bruk lokal modell» (når det finnes en) avslår og åpner modellvelgeren, så du kan bytte før neste melding.
 */
import { useId, useRef, useState } from "react";
import { IkonHake, IkonKryss, IkonSky } from "../Ikoner";
import { stoppGjentatteTaster, useKlikksperre } from "./klikksperre";
import { fokuserKort, nesteVentendeKort } from "./kortfokus";
import { MODELLVELGER_HENDELSE } from "./ModellVelger";
import { personverntekst } from "./personverntekst";
import type { Godkjenningsforesporsel } from "./typer";

type Valg = "ja" | "nei" | "lokal";

export function Personvernkort({ g, svar, fokusSkrivefelt }: {
  g: Godkjenningsforesporsel;
  svar?: (id: string, svar: "ja" | "nei" | "alltid") => Promise<unknown> | void;
  fokusSkrivefelt?: () => void;
}) {
  const t = personverntekst(g.input);
  const [sendt, settSendt] = useState<Valg | null>(null);
  const [svarfeil, settSvarfeil] = useState("");
  const [utlopt, settUtlopt] = useState(false);
  const kortRef = useRef<HTMLElement>(null);
  const tittelId = useId();
  const tekstId = useId();
  // Knappene virker først når de har stått synlige og stille en liten stund (klikksperre.ts).
  const knapper = useRef<HTMLDivElement>(null);
  const sperre = useKlikksperre(knapper, !g.besvart && !utlopt);

  if (g.besvart) {
    return (
      <div className="logg-svart" title={`${t.funn} ${t.mottaker}`}>
        <span className="logg-svart-merke">
          {g.godkjent ? <IkonHake str={14} /> : <IkonKryss str={14} />} {g.godkjent ? t.tillatt : t.avslatt}
        </span>
      </div>
    );
  }

  const velg = (v: Valg) => {
    if (sendt || utlopt) return;
    const aktivt = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const hadteFokus = !!aktivt && !!kortRef.current?.contains(aktivt);
    settSendt(v);
    settSvarfeil("");
    // Kortet forsvinner når svaret er registrert: flytt fokus før det skjer (til neste kort, ikke til «Tillat» på det, ellers
    // skrivefeltet). Med «Bruk lokal modell» får modellvelgeren fokus.
    if (hadteFokus && v !== "lokal") {
      const neste = nesteVentendeKort(document, kortRef.current);
      if (neste) fokuserKort(neste);
      else if (aktivt.matches(":focus-visible") || window.matchMedia("(pointer: fine)").matches) fokusSkrivefelt?.();
    }
    const svaret = svar?.(g.id, v === "ja" ? "ja" : "nei");
    if (v === "lokal") window.dispatchEvent(new Event(MODELLVELGER_HENDELSE));
    if (svaret instanceof Promise) {
      svaret.catch((e: Error) => {
        if (/ikke lenger aktiv/i.test(e.message)) settUtlopt(true);
        else {
          settSendt(null);
          settSvarfeil(e.message || "Svaret kom ikke fram");
        }
      });
    }
  };

  const spinner = (v: Valg) => (sendt === v ? <span className="spinner" aria-hidden="true" /> : null);
  return (
    <section ref={kortRef} className="logg-godkjenning logg-personvern" aria-labelledby={tittelId} aria-describedby={tekstId} tabIndex={-1} onKeyDown={stoppGjentatteTaster}>
      <div className="logg-godkjenning-topp">
        <span className="logg-godkjenning-tittel logg-personvern-tittel" id={tittelId}>
          <IkonSky str={15} /> {t.tittel}
        </span>
      </div>
      <p className="logg-personvern-tekst" id={tekstId}>
        {t.funn} {t.mottaker}
      </p>
      {utlopt ? (
        <p className="logg-godkjenning-utlopt">Ikke lenger aktiv</p>
      ) : (
        <div ref={knapper} className={`logg-godkjenning-knapper${sperre.klar ? "" : " sperret"}`}>
          <button type="button" className="knapp primar liten logg-tillat" onClick={(e) => sperre.godta(e) && velg("ja")} disabled={!!sendt} aria-disabled={sperre.klar ? undefined : true}>
            {spinner("ja")} Tillat
          </button>
          <button type="button" className="knapp tekst liten rod" onClick={(e) => sperre.godta(e) && velg("nei")} disabled={!!sendt} aria-disabled={sperre.klar ? undefined : true}>
            {spinner("nei")} Avslå
          </button>
          {t.lokal && (
            <button type="button" className="knapp tekst liten" onClick={(e) => sperre.godta(e) && velg("lokal")} disabled={!!sendt} aria-disabled={sperre.klar ? undefined : true} title="Avslår og åpner modellvelgeren">
              {spinner("lokal")} Bruk lokal modell
            </button>
          )}
          {svarfeil && (
            <span className="logg-godkjenning-feil" role="alert" title={svarfeil}>
              {svarfeil.length > 80 ? `${svarfeil.slice(0, 79)}…` : svarfeil}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
