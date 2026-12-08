/* Innstillinger › Python: status, Installer, Oppdater, Avbryt og Fjern. Pythonrader er bare visningen, så testene kan gjengi hver
   tilstand uten server. Installasjonen og tekstene står i ../python.ts. */
import type { Pythonstatus } from "../api";
import { Fremdrift } from "./Felles";
import { PYTHONTEKSTER, prosent, pythonvisning, usePythoninstallasjon, type Pythoninstallasjon } from "../python";

export function PythonInnstillinger({ python, oppdater }: { python: Pythonstatus | undefined; oppdater: () => Promise<unknown> }) {
  const inst = usePythoninstallasjon(python, oppdater);
  return <Pythonrader python={python} inst={inst} />;
}

export function Pythonrader({ python, inst }: { python: Pythonstatus | undefined; inst: Pythoninstallasjon }) {
  const v = pythonvisning(python, inst.pagar);
  if (v.type === "skjult") return null;
  if (v.type === "ikke-mac") return <p className="ko-under in-merknad">{PYTHONTEKSTER.ikkeMac}</p>;
  return (
    <>
      <div className="in-rad">
        <div className="in-navn" title={PYTHONTEKSTER.kilde}>
          <span className="in-navn-tekst">
            <span>{PYTHONTEKSTER.navn}</span>
            <span className="in-beskrivelse">
              {v.type === "installert"
                ? v.oppdatering
                  ? `${PYTHONTEKSTER.pakker(v.versjon)} ${PYTHONTEKSTER.oppdatering(v.mb)}`
                  : PYTHONTEKSTER.pakker(v.versjon)
                : v.type === "ikke-installert"
                  ? `${PYTHONTEKSTER.anbefaling} Cirka ${v.mb} MB.`
                  : PYTHONTEKSTER.lasterNed}
            </span>
          </span>
        </div>
        <div className="in-kontroll">
          {/* En ny versjon fra en ny Leiv: Oppdater installerer den og erstatter den gamle når den er ferdig. */}
          {v.type === "installert" && v.oppdatering && (
            <button type="button" className="knapp liten primar" disabled={inst.fjerner} onClick={() => void inst.installer()}>
              {PYTHONTEKSTER.oppdater}
            </button>
          )}
          {v.type === "installert" && (
            <button type="button" className="knapp liten" disabled={inst.fjerner} onClick={() => void inst.fjern()}>
              {PYTHONTEKSTER.fjern}
            </button>
          )}
          {v.type === "ikke-installert" && (
            <button type="button" className="knapp liten primar" onClick={() => void inst.installer()}>
              {PYTHONTEKSTER.installer}
            </button>
          )}
        </div>
      </div>
      {v.type === "installerer" && (
        <div className="in-nedlasting" aria-live="polite">
          <Fremdrift andel={v.andel} etikett={`${PYTHONTEKSTER.lasterNed} ${PYTHONTEKSTER.navn}`} />
          <span className="tall" title={v.tekst || undefined}>
            {prosent(v.andel)}
          </span>
          <button type="button" className="knapp liten" onClick={() => void inst.avbryt()}>
            {PYTHONTEKSTER.avbryt}
          </button>
        </div>
      )}
      {/* Står alltid, så skjermlesere leser opp meldingen når den kommer. */}
      <div role="status">{inst.avbrutt && v.type !== "installerer" && <p className="ko-under in-merknad">{PYTHONTEKSTER.avbrutt}</p>}</div>
      {inst.feil && v.type !== "installerer" && (
        <p className="sd-feil in-feil" role="alert">
          {inst.feil}
        </p>
      )}
    </>
  );
}
