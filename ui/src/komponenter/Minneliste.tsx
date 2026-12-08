/* Innstillinger › Minne: bryteren for å huske nye ting, forslagene som venter på svar, og alt Leiv husker, med kilde,
   «Endre» og «Glem». Serveren kontrollerer alt som lagres. Tekstene står i minnetekster.ts. */
import { useEffect, useId, useRef, useState } from "react";
import { api, minneApi, type Minne, type Minneoversikt, type Prosjekt } from "../api";
import { endreFraAdresse, grupperMinner, harPlass, hentMinne, settMinneoversikt, useMinneoversikt, type Minnegruppe } from "../minne";
import { MINNE, kildetekst } from "../minnetekster";
import { Bryter, Modal } from "./Felles";
import { Datalinje, Minnehjelp } from "./Datalinje";
import "../stiler/minne.css";

/** Hvor lenge «Glemt: …» med «Angre» står. */
const ANGRE_MS = 8000;

function useProsjekter(): Prosjekt[] {
  const [liste, settListe] = useState<Prosjekt[]>([]);
  useEffect(() => {
    let avbrutt = false;
    api.hent<{ prosjekter: Prosjekt[] }>("/prosjekter").then(
      (d) => !avbrutt && settListe(d.prosjekter ?? []),
      () => {},
    );
    return () => {
      avbrutt = true;
    };
  }, []);
  return liste;
}

/** «Gjelder: Alle samtaler / Prosjektet «…»». */
function Gjeldervalg({ verdi, endre, prosjekter }: { verdi: string; endre: (v: string) => void; prosjekter: { id: string; navn: string }[] }) {
  const id = useId();
  return (
    <span className="mi-gjelder">
      <label htmlFor={id}>{MINNE.gjelder}</label>
      <select id={id} className="felt mi-velg" value={verdi} onChange={(e) => endre(e.target.value)}>
        <option value="">{MINNE.alleSamtaler}</option>
        {prosjekter.map((p) => (
          <option key={p.id} value={p.id}>
            {MINNE.prosjektet(p.navn)}
          </option>
        ))}
      </select>
    </span>
  );
}

export function Minneliste() {
  const oversikt = useMinneoversikt();
  const prosjekter = useProsjekter();
  const [feil, settFeil] = useState("");
  const [redigerer, settRedigerer] = useState<string | undefined>(() => (typeof location === "undefined" ? undefined : endreFraAdresse(location.hash)));
  const [glemt, settGlemt] = useState<{ minne: Minne; frist: number } | null>(null);
  const [leggTil, settLeggTil] = useState(false);
  const [bekreftAlt, settBekreftAlt] = useState(false);
  const [melding, settMelding] = useState("");
  useEffect(() => {
    if (!glemt) return;
    const tidtaker = setTimeout(() => settGlemt(null), Math.max(0, glemt.frist - Date.now()));
    return () => clearTimeout(tidtaker);
  }, [glemt]);

  // «Endre» i samtalen åpner Innstillinger › Minne med minnet i redigering.
  useEffect(() => {
    const ved = () => {
      const id = endreFraAdresse(location.hash);
      if (id) settRedigerer(id);
    };
    ved();
    window.addEventListener("hashchange", ved);
    return () => window.removeEventListener("hashchange", ved);
  }, []);

  if (!oversikt) {
    return (
      <div className="in-rad">
        <span className="spinner" aria-label="Henter" />
      </div>
    );
  }

  const utfor = async (handling: () => Promise<unknown>): Promise<boolean> => {
    settFeil("");
    try {
      await handling();
      await hentMinne();
      return true;
    } catch (e) {
      settFeil((e as Error).message);
      void hentMinne();
      return false;
    }
  };

  const slaPa = (pa: boolean) =>
    void utfor(async () => {
      const svar = await minneApi.innstillinger({ laering: pa ? "pa" : "av" });
      settMinneoversikt({ ...oversikt, ...svar });
    });

  const glem = async (m: Minne) => {
    if (!(await utfor(() => minneApi.slett(m.id)))) return;
    settGlemt({ minne: m, frist: Date.now() + ANGRE_MS });
  };
  const angreGlem = async () => {
    if (!glemt || Date.now() >= glemt.frist) return;
    settGlemt(null);
    await utfor(() => minneApi.gjenopprett(glemt.minne));
  };

  const { forslag, grupper, aktive } = grupperMinner(oversikt);
  const ikkeMed = new Set(oversikt.ikkeMed);
  const brukesIkke = new Set(oversikt.brukesIkke);
  const valgbare = [...prosjekter.map((p) => ({ id: p.id, navn: p.navn }))];
  for (const g of grupper) if (g.prosjektId && !valgbare.some((p) => p.id === g.prosjektId)) valgbare.push({ id: g.prosjektId, navn: g.prosjektnavn ?? "" });
  const fulltAlle = !harPlass(oversikt);
  const hjelp = oversikt.laering === "pa" ? MINNE.hjelpPa : oversikt.laering === "av" ? MINNE.hjelpAv : MINNE.hjelpSpor;

  return (
    <>
      <p className="mi-innledning">{MINNE.innledning}</p>
      <div className="in-rad ko-rad">
        <div className="in-navn">
          {MINNE.bryter}
          <Minnehjelp />
        </div>
        <div className="in-kontroll">
          <Bryter pa={oversikt.laering === "pa"} endre={slaPa} etikett={MINNE.bryter} />
        </div>
      </div>
      <p className="ko-under in-merknad">{hjelp}</p>
      <Datalinje mottaker={oversikt.mottaker} klasse="mi-datalinje-minne" />

      {forslag.length > 0 && (
        <section className="mi-gruppe" aria-labelledby="mi-venter">
          <h3 id="mi-venter" className="mi-undertittel">
            {MINNE.venterTittel(forslag.length)}
          </h3>
          <p className="mi-dempet">{MINNE.venterTekst}</p>
          <ul className="mi-liste">
            {forslag.map((m) => (
              <li key={m.id} className="mi-minne forslag" title={m.grunn === "utenfra" ? MINNE.forslagUtenfraTittel : undefined}>
                <div className="mi-minne-tekst">
                  <span className="mi-tekst">{m.tekst}</span>
                  <Kilde m={m} />
                  {m.grunn === "helse" && <span className="mi-dempet">{MINNE.forslagHelse}</span>}
                </div>
                <div className="mi-minne-knapper">
                  <button type="button" className="knapp liten" aria-label={`${MINNE.husk}: ${m.tekst}`} onClick={() => void utfor(() => minneApi.endre(m.id, { status: "aktiv" }))}>
                    {MINNE.husk}
                  </button>
                  <button type="button" className="knapp tekst liten" aria-label={`${MINNE.neiTakk}: ${m.tekst}`} onClick={() => void utfor(() => minneApi.slett(m.id))}>
                    {MINNE.neiTakk}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mi-gruppe" aria-labelledby="mi-husker">
        <div className="mi-gruppe-topp">
          <h3 id="mi-husker" className="mi-undertittel">
            {MINNE.huskerTittel(aktive)}
          </h3>
          <span className="mi-handlinger">
            <button type="button" className="knapp liten" aria-expanded={leggTil} onClick={() => settLeggTil((v) => !v)}>
              {MINNE.leggTil}
            </button>
            {oversikt.minner.length > 0 && (
              <button type="button" className="knapp tekst liten mi-glem-alt" onClick={() => settBekreftAlt(true)}>
                {MINNE.glemAlt}
              </button>
            )}
          </span>
        </div>

        {leggTil && (
          <NyttMinne
            prosjekter={valgbare}
            oversikt={oversikt}
            lukk={() => settLeggTil(false)}
            lagre={async (tekst, prosjektId) => {
              const ok = await utfor(() => minneApi.leggTil(tekst, prosjektId ? { prosjektId } : {}));
              if (ok) settLeggTil(false);
              return ok;
            }}
          />
        )}
        {fulltAlle && <p className="mi-dempet">{MINNE.fullt}</p>}

        {aktive === 0 ? (
          <p className="mi-tom">{MINNE.tom}</p>
        ) : (
          grupper.map((g) =>
            g.minner.length === 0 ? null : (
              <Gruppe
                key={g.prosjektId ?? "alle"}
                g={g}
                oversikt={oversikt}
                ikkeMed={ikkeMed}
                brukesIkke={brukesIkke}
                redigerer={redigerer}
                settRedigerer={settRedigerer}
                prosjekter={valgbare}
                utfor={utfor}
                glem={glem}
              />
            ),
          )
        )}
      </section>

      <div className="mi-varsel" role="status" aria-live="polite">
        {glemt ? (
          <>
            <span>{MINNE.glemt(glemt.minne.tekst)}</span>
            <button type="button" className="knapp tekst liten" onClick={() => void angreGlem()}>
              {MINNE.angre}
            </button>
          </>
        ) : (
          melding
        )}
      </div>
      {feil && (
        <p className="sd-feil" role="alert">
          {feil}
        </p>
      )}

      {bekreftAlt && (
        <Modal
          tittel={MINNE.glemAltTittel}
          lukk={() => settBekreftAlt(false)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settBekreftAlt(false)} autoFocus>
                {MINNE.avbryt}
              </button>
              <button
                type="button"
                className="knapp fare"
                onClick={async () => {
                  settBekreftAlt(false);
                  settGlemt(null);
                  if (await utfor(() => minneApi.glemAlt())) settMelding(MINNE.glemtAlt);
                }}
              >
                {MINNE.glemAlt}
              </button>
            </>
          }
        >
          <p className="mi-dialogtekst">{MINNE.glemAltTekst}</p>
        </Modal>
      )}
    </>
  );
}

function Kilde({ m }: { m: Minne }) {
  const tekst = kildetekst(m);
  return m.kilde === "samtale" && m.oktId ? (
    <a className="mi-kilde" href={`#/samtale/${encodeURIComponent(m.oktId)}`}>
      {tekst}
    </a>
  ) : (
    <span className="mi-kilde">{tekst}</span>
  );
}

function Gruppe({ g, oversikt, ikkeMed, brukesIkke, redigerer, settRedigerer, prosjekter, utfor, glem }: {
  g: Minnegruppe;
  oversikt: Minneoversikt;
  ikkeMed: Set<string>;
  brukesIkke: Set<string>;
  redigerer?: string;
  settRedigerer: (id: string | undefined) => void;
  prosjekter: { id: string; navn: string }[];
  utfor: (f: () => Promise<unknown>) => Promise<boolean>;
  glem: (m: Minne) => Promise<void>;
}) {
  const id = useId();
  const maks = g.prosjektId ? oversikt.grenser.aktivePerProsjekt : oversikt.grenser.aktiveAlle;
  return (
    <div className="mi-delgruppe" role="group" aria-labelledby={id}>
      <h4 id={id} className="mi-gruppenavn">
        <span>{g.prosjektId ? MINNE.prosjektet(g.prosjektnavn ?? "") : MINNE.alleSamtaler}</span>
        <span className="mi-teller tall">{MINNE.teller(g.minner.length, maks)}</span>
      </h4>
      <ul className="mi-liste">
        {g.minner.map((m) =>
          redigerer === m.id ? (
            <Redigering
              key={m.id}
              m={m}
              prosjekter={prosjekter}
              avbryt={() => settRedigerer(undefined)}
              lagre={async (tekst, prosjektId) => {
                const endring: { tekst?: string; prosjektId?: string | null } = {};
                if (tekst !== m.tekst) endring.tekst = tekst;
                if (prosjektId !== (m.prosjektId ?? "")) endring.prosjektId = prosjektId || null;
                const ok = Object.keys(endring).length === 0 || (await utfor(() => minneApi.endre(m.id, endring)));
                if (ok) settRedigerer(undefined);
              }}
            />
          ) : (
            <li key={m.id} className="mi-minne">
              <div className="mi-minne-tekst">
                <span className="mi-tekst">{m.tekst}</span>
                <span className="mi-under">
                  <Kilde m={m} />
                  {m.bareLokalt && (
                    <span className="etikett mi-merke" title={MINNE.merkeLokalTittel}>
                      {MINNE.merkeLokal}
                    </span>
                  )}
                  {brukesIkke.has(m.id) ? (
                    <span className="etikett rod mi-merke" title={MINNE.merkeBrukesIkkeTittel}>
                      {MINNE.merkeBrukesIkke}
                    </span>
                  ) : (
                    ikkeMed.has(m.id) && (
                      <span className="etikett mi-merke" title={MINNE.merkeIkkeMedTittel}>
                        {MINNE.merkeIkkeMed}
                      </span>
                    )
                  )}
                </span>
              </div>
              <div className="mi-minne-knapper">
                {m.bareLokalt && (
                  <button
                    type="button"
                    className="knapp tekst liten"
                    title={MINNE.merkeLokalTittel}
                    aria-label={`${MINNE.tillatSky}: ${m.tekst}`}
                    onClick={() => void utfor(() => minneApi.endre(m.id, { bareLokalt: false }))}
                  >
                    {MINNE.tillatSky}
                  </button>
                )}
                <button type="button" className="knapp tekst liten" aria-label={`${MINNE.endre}: ${m.tekst}`} onClick={() => settRedigerer(m.id)}>
                  {MINNE.endre}
                </button>
                <button type="button" className="knapp tekst liten" aria-label={`${MINNE.glem}: ${m.tekst}`} onClick={() => void glem(m)}>
                  {MINNE.glem}
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function Redigering({ m, prosjekter, avbryt, lagre }: {
  m: Minne;
  prosjekter: { id: string; navn: string }[];
  avbryt: () => void;
  lagre: (tekst: string, prosjektId: string) => Promise<void>;
}) {
  const [tekst, settTekst] = useState(m.tekst);
  const [prosjekt, settProsjekt] = useState(m.prosjektId ?? "");
  const id = useId();
  const rad = useRef<HTMLLIElement>(null);
  useEffect(() => {
    rad.current?.scrollIntoView({ block: "nearest" });
    rad.current?.querySelector("textarea")?.focus();
  }, []);
  return (
    <li ref={rad} className="mi-minne redigerer">
      <form
        className="mi-rediger"
        onSubmit={(e) => {
          e.preventDefault();
          void lagre(tekst.trim(), prosjekt);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            avbryt();
          }
        }}
      >
        <label htmlFor={id} className="skjult-tekst">
          {MINNE.tekstfelt}
        </label>
        <textarea id={id} className="felt mi-felt" rows={2} maxLength={200} value={tekst} onChange={(e) => settTekst(e.target.value.replace(/\n/g, " "))} />
        <div className="mi-rediger-fot">
          <Gjeldervalg verdi={prosjekt} endre={settProsjekt} prosjekter={prosjekter} />
          <span className="mi-mellom" />
          <button type="button" className="knapp tekst liten" onClick={avbryt}>
            {MINNE.avbryt}
          </button>
          <button type="submit" className="knapp primar liten" disabled={!tekst.trim()}>
            {MINNE.lagre}
          </button>
        </div>
      </form>
    </li>
  );
}

function NyttMinne({ prosjekter, oversikt, lukk, lagre }: {
  prosjekter: { id: string; navn: string }[];
  oversikt: Minneoversikt;
  lukk: () => void;
  lagre: (tekst: string, prosjektId: string) => Promise<boolean>;
}) {
  const [tekst, settTekst] = useState("");
  const [prosjekt, settProsjekt] = useState("");
  const id = useId();
  const plass = harPlass(oversikt, prosjekt || undefined);
  return (
    <form
      className="mi-rediger mi-ny"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await lagre(tekst.trim(), prosjekt)) settTekst("");
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          lukk();
        }
      }}
    >
      <label htmlFor={id} className="mi-etikett">
        {MINNE.huskFelt}
      </label>
      <textarea
        id={id}
        className="felt mi-felt"
        rows={2}
        maxLength={oversikt.grenser.tegn}
        placeholder={MINNE.huskPlassholder}
        value={tekst}
        autoFocus
        onChange={(e) => settTekst(e.target.value.replace(/\n/g, " "))}
      />
      <div className="mi-rediger-fot">
        <Gjeldervalg verdi={prosjekt} endre={settProsjekt} prosjekter={prosjekter} />
        <span className="mi-mellom" />
        <button type="button" className="knapp tekst liten" onClick={lukk}>
          {MINNE.avbryt}
        </button>
        <button type="submit" className="knapp primar liten" disabled={!tekst.trim() || !plass}>
          {MINNE.husk}
        </button>
      </div>
      {!plass && <p className="mi-dempet">{MINNE.fullt}</p>}
    </form>
  );
}
