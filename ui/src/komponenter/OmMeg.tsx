/* Innstillinger › Om meg: det brukeren vil fortelle om seg selv. Lagres først når brukeren trykker «Lagre», så serveren
   kan si fra ved feltet før noe er lagret. Feltene, rådene og etikettene står i minnetekster.ts. */
import { useEffect, useId, useRef, useState } from "react";
import { Apifeil, minneApi, type Erfaring, type Minneoversikt, type OmMeg as OmMegData } from "../api";
import { hentMinne, omMegBlokk, settMinneoversikt, useMinneoversikt } from "../minne";
import { ANNET_FELT, ERFARINGSFELT, ERFARINGSVALG, OM_MEG, OM_MEG_ETIKETTER, TEKSTFELT, type Erfaringsfelt, type Omfelt } from "../minnetekster";
import { Bryter, Modal } from "./Felles";
import { Datalinje, Minnehjelp } from "./Datalinje";
import "../stiler/minne.css";

/** Tekstfelt med etikett, teller og feilmelding under. Brukes også i veiviseren. */
export function Omfeltet({ felt, linjer, plassholder, verdi, maks, feil, endre }: {
  felt: Omfelt;
  linjer: number;
  plassholder: string;
  verdi: string;
  maks: number;
  feil?: string;
  endre: (v: string) => void;
}) {
  const id = useId();
  const teller = `${id}-teller`;
  const feilId = `${id}-feil`;
  const felles = {
    id,
    className: `felt mi-felt${feil ? " feil" : ""}`,
    value: verdi,
    placeholder: plassholder,
    maxLength: maks,
    "aria-invalid": feil ? true : undefined,
    "aria-describedby": feil ? `${feilId} ${teller}` : teller,
  } as const;
  return (
    <div className="mi-feltgruppe">
      <label htmlFor={id} className="mi-etikett">
        {OM_MEG_ETIKETTER[felt]}
      </label>
      {linjer === 1 ? (
        <input {...felles} type="text" autoComplete={felt === "navn" ? "nickname" : "off"} onChange={(e) => endre(e.target.value.replace(/\n/g, " "))} />
      ) : (
        <textarea {...felles} rows={linjer} onChange={(e) => endre(e.target.value)} />
      )}
      {feil && (
        <p className="mi-feltfeil" id={feilId} role="alert">
          {feil}
        </p>
      )}
      <span className="mi-teller tall" id={teller}>
        {OM_MEG.teller(verdi.length, maks)}
      </span>
    </div>
  );
}

/** «Lite», «Noe», «Mye». Ingen er valgt fra start, og et nytt trykk på den valgte fjerner valget. */
export function Erfaringsrad({ felt, verdi, endre }: { felt: Erfaringsfelt; verdi?: Erfaring; endre: (v: Erfaring | undefined) => void }) {
  const id = useId();
  return (
    <div className="mi-erfaring">
      <span className="mi-etikett" id={id}>
        {OM_MEG_ETIKETTER[felt]}
      </span>
      <div className="segment" role="group" aria-labelledby={id}>
        {ERFARINGSVALG.map((v) => (
          <button key={v.verdi} type="button" aria-pressed={verdi === v.verdi} title={v.tittel} onClick={() => endre(verdi === v.verdi ? undefined : v.verdi)}>
            {v.navn}
          </button>
        ))}
      </div>
    </div>
  );
}

const TOM: OmMegData = {};
/** Bare feltene skjemaet eier (uten `endret`). */
const skjemaFra = (o: OmMegData): OmMegData => {
  const { endret: _, ...rest } = o;
  return rest;
};
const like = (a: OmMegData, b: OmMegData) => JSON.stringify(skjemaFra(a)) === JSON.stringify(skjemaFra(b));
/** Tomme felt sendes ikke. */
const rydd = (o: OmMegData): OmMegData => Object.fromEntries(Object.entries(skjemaFra(o)).filter(([, v]) => typeof v === "string" && v.trim() !== "")) as OmMegData;

export function OmMeg() {
  const oversikt = useMinneoversikt();
  // Skjemaet fylles fra serveren: med en gang når oversikten finnes, ellers første gang den kommer.
  const [skjema, settSkjema] = useState<OmMegData | null>(() => (oversikt ? rydd(oversikt.omMeg) : null));
  const [feil, settFeil] = useState<{ felt?: string; tekst: string } | null>(null);
  const [melding, settMelding] = useState("");
  const [lagrer, settLagrer] = useState(false);
  const [bekreftTom, settBekreftTom] = useState(false);
  const lagret = useRef<OmMegData>(oversikt ? rydd(oversikt.omMeg) : TOM);

  useEffect(() => {
    if (!oversikt || skjema) return;
    lagret.current = rydd(oversikt.omMeg);
    settSkjema(rydd(oversikt.omMeg));
  }, [oversikt, skjema]);

  if (!oversikt || !skjema) {
    return (
      <div className="in-rad">
        <span className="spinner" aria-label="Henter" />
      </div>
    );
  }

  const grenser = oversikt.grenser.omMeg;
  const endre = (f: keyof OmMegData, v: string | undefined) => {
    settMelding("");
    if (feil?.felt === f) settFeil(null);
    settSkjema((s) => ({ ...s, [f]: v }));
  };
  const endret = !like(rydd(skjema), lagret.current);
  const blokk = omMegBlokk(rydd(skjema));

  const oppdaterLokalt = (omMeg: OmMegData) => {
    lagret.current = rydd(omMeg);
    settSkjema(rydd(omMeg));
    settMinneoversikt({ ...(oversikt as Minneoversikt), omMeg });
    void hentMinne();
  };

  const lagre = async () => {
    settFeil(null);
    settMelding("");
    settLagrer(true);
    try {
      const svar = await minneApi.lagreOmMeg(rydd(skjema));
      oppdaterLokalt(svar.omMeg);
      settMelding(OM_MEG.lagret);
    } catch (e) {
      const felt = e instanceof Apifeil && typeof e.data.felt === "string" ? e.data.felt : undefined;
      settFeil({ felt, tekst: (e as Error).message });
    }
    settLagrer(false);
  };

  const tom = async () => {
    settBekreftTom(false);
    settFeil(null);
    try {
      await minneApi.tomOmMeg();
      oppdaterLokalt({});
      settMelding(OM_MEG.tomt);
    } catch (e) {
      settFeil({ tekst: (e as Error).message });
    }
  };

  const slaPa = async (pa: boolean) => {
    settFeil(null);
    try {
      await minneApi.innstillinger({ omMegPa: pa });
      settMinneoversikt({ ...oversikt, omMegPa: pa });
      void hentMinne();
    } catch (e) {
      settFeil({ tekst: (e as Error).message });
    }
  };

  const feltFeil = (f: string) => (feil?.felt === f ? feil.tekst : undefined);
  const tekstfelt = (t: { felt: Omfelt; linjer: number; plassholder: string }) => (
    <Omfeltet key={t.felt} {...t} verdi={skjema[t.felt] ?? ""} maks={grenser[t.felt]} feil={feltFeil(t.felt)} endre={(v) => endre(t.felt, v)} />
  );

  return (
    <>
      <p className="mi-innledning">{OM_MEG.innledning}</p>
      <div className="in-rad ko-rad">
        <div className="in-navn">
          {OM_MEG.bryter}
          <Minnehjelp omMeg />
        </div>
        <div className="in-kontroll">
          <Bryter pa={oversikt.omMegPa} endre={(v) => void slaPa(v)} etikett={OM_MEG.bryter} />
        </div>
      </div>
      <p className="ko-under in-merknad">{OM_MEG.bryterHjelp}</p>

      <form
        className={`mi-skjema${oversikt.omMegPa ? "" : " av"}`}
        aria-label={OM_MEG.tittel}
        onSubmit={(e) => {
          e.preventDefault();
          void lagre();
        }}
      >
        {TEKSTFELT.map(tekstfelt)}
        {ERFARINGSFELT.map((f) => (
          <Erfaringsrad key={f} felt={f} verdi={skjema[f]} endre={(v) => endre(f, v)} />
        ))}
        {feltFeil("erfaringKi") || feltFeil("erfaringProgrammering") || feltFeil("erfaringDigitalt") ? (
          <p className="mi-feltfeil" role="alert">
            {feil?.tekst}
          </p>
        ) : null}
        {tekstfelt(ANNET_FELT)}

        <p className="mi-merknad">{OM_MEG.merknad}</p>
        <Datalinje mottaker={oversikt.mottaker} />

        <details className="mi-forhand">
          <summary>{OM_MEG.seHva}</summary>
          {!oversikt.omMegPa ? <p className="mi-dempet">{OM_MEG.seHvaAv}</p> : blokk ? <pre>{blokk}</pre> : <p className="mi-dempet">{OM_MEG.seHvaTom}</p>}
        </details>

        {feil && !feil.felt && (
          <p className="sd-feil" role="alert">
            {feil.tekst}
          </p>
        )}
        <div className="mi-knapper">
          <button type="submit" className="knapp primar" disabled={lagrer || !endret}>
            {OM_MEG.lagre}
          </button>
          <button type="button" className="knapp tekst" onClick={() => settBekreftTom(true)} disabled={lagrer || Object.keys(lagret.current).length === 0}>
            {OM_MEG.tom}
          </button>
          <span className="mi-status" role="status" aria-live="polite">
            {melding}
          </span>
        </div>
      </form>

      {bekreftTom && (
        <Modal
          tittel={OM_MEG.tomTittel}
          lukk={() => settBekreftTom(false)}
          bredde={420}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settBekreftTom(false)} autoFocus>
                {OM_MEG.avbryt}
              </button>
              <button type="button" className="knapp fare" onClick={() => void tom()}>
                {OM_MEG.tom}
              </button>
            </>
          }
        >
          <p className="mi-dialogtekst">{OM_MEG.tomTekst}</p>
        </Modal>
      )}
    </>
  );
}
