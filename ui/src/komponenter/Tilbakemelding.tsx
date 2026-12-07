/*
 * «Gi tilbakemelding» (DESIGN.md 5.13). Et vindu der brukeren velger type, skriver en melding og ser nøyaktig hva som blir
 * med. Leiv sender ingenting av seg selv: «Lag offentlig sak på GitHub» åpner et utfylt utkast i nettleseren, «Send på
 * e-post» åpner meldingen i e-postprogrammet, og «Kopier tekst» legger meldingen på utklippstavlen. Logikken står i ../tilbakemelding.ts. Vinduet gjør ingen kall,
 * heller ikke til Leivs egen server.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Status } from "../api";
import { apneEksternt, apneEpost } from "../skrivebord";
import { Modal, kopierTekst } from "./Felles";
import { IkonAdvarsel, IkonEkstern, IkonEpost, IkonGlobus, IkonHake, IkonKopier } from "./Ikoner";
import {
  ADVARSLER, MAKS_TEKST, TILBAKEMELDING_EPOST, TYPER, ekstraFelt, epostAdresse, erPrivatBetabygg, finnAdvarsler, githubAdresse, lagKopi, lagKropp,
  lagTittel, modelltyper, rensTekst,
  type Tilbakemelding as Melding, type Tilbakemeldingstype,
} from "../tilbakemelding";
import "../stiler/tilbakemelding.css";

/** Varselet under tekstfeltet: første del står i fet skrift. */
export const PERSONVERN_TEKST = {
  offentlig: "Alle kan lese saker på GitHub.",
  rad: "Ikke skriv navn på personer, fødselsnumre, passord, nøkler eller tekst fra dokumentene dine.",
  epost: `E-post til ${TILBAKEMELDING_EPOST} er ikke offentlig, men den skal heller ikke inneholde personopplysninger, passord eller nøkler.`,
  ingenInnsamling: "Du velger selv hva du deler i tilbakemeldingen. Leiv legger ikke ved samtalene dine.",
};

export const FOTTEKST = {
  tom: "Skriv en melding først.",
  konto: "Du trenger en gratis konto på GitHub for å lage en sak. Siden er på engelsk.",
  kopiert: "Kopiert. Du kan lime teksten inn der du vil.",
  epost: "E-postprogrammet ditt er åpnet med meldingen. Den blir først sendt når du trykker Send der.",
  // Navnet på den grønne knappen («Create») må kontrolleres mot GitHub før publisering.
  apnet: "Utkastet er åpnet i nettleseren. Logg inn på GitHub, kryss av nederst i skjemaet og trykk den grønne knappen «Create». Først da blir saken laget, og den blir offentlig.",
  kopifeil: "Fikk ikke kopiert. Merk teksten under «Slik ser meldingen ut», og kopier den selv.",
};

/** «a», «b» og «c». */
const oppramsing = (ord: string[]) => {
  const s = ord.map((o) => `«${o}»`);
  return s.length > 1 ? `${s.slice(0, -1).join(", ")} og ${s[s.length - 1]}` : (s[0] ?? "");
};

const PRIVAT_BETA = {
  knapp: "Lag sak i betatesten",
  tittel: "Åpner et utkast i det private testområdet på GitHub.",
  synlighet: "Personer med tilgang til betatesten på GitHub kan lese saken.",
  konto: "Logg inn på GitHub med kontoen du bruker til betatesten.",
  apnet: "Utkastet er åpnet på GitHub. Saken blir synlig for betatesterne når du sender den der.",
};

export function Tilbakemelding({ status, lukk, start, byggvalg = import.meta.env?.VITE_LEIV_PRIVAT_BETA }: { byggvalg?: string; status: Pick<Status, "versjon" | "maskinvare" | "konfig">; lukk: () => void; start?: { type?: Tilbakemeldingstype; tekst?: string; medModell?: boolean } }) {
  const privatBeta = erPrivatBetabygg(status.versjon, byggvalg);
  const [type, settType] = useState<Tilbakemeldingstype>(start?.type ?? "feil");
  const [tekst, settTekst] = useState(start?.tekst ?? "");
  const [medModell, settMedModell] = useState(start?.medModell ?? false);
  const [kvittering, settKvittering] = useState<"" | "kopiert" | "apnet" | "epost" | "kopifeil">("");
  const tidtaker = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tidtaker.current), []);
  const id = useId();

  const ren = rensTekst(tekst);
  const advarsler = useMemo(() => finnAdvarsler(ren), [ren]);
  const typer = useMemo(() => modelltyper(status.konfig.modeller, status.konfig.standardModell), [status.konfig.modeller, status.konfig.standardModell]);
  const melding: Melding = {
    type,
    tekst: ren,
    system: { versjon: status.versjon, plattform: status.maskinvare.plattform, arkitektur: status.maskinvare.arkitektur },
    ...(medModell ? { modelltyper: typer } : {}),
  };
  const tittel = lagTittel(ren);
  const kropp = lagKropp(melding);
  const ekstra = privatBeta ? [] : ekstraFelt(melding);
  const { url, kappet } = githubAdresse(melding, privatBeta);
  const epost = epostAdresse(melding);
  // GitHub tar lengre adresser enn e-post, så er GitHub-utkastet kappet, er e-posten det også.
  const kappetHvor = kappet ? "På GitHub og i e-posten" : epost.kappet ? "I e-posten" : "";
  const kanSende = !!ren && advarsler.length === 0;
  const valgt = TYPER.find((t) => t.v === type) ?? TYPER[0];

  const kvitter = (k: typeof kvittering) => {
    settKvittering(k);
    clearTimeout(tidtaker.current);
    if (k === "kopiert") tidtaker.current = setTimeout(() => settKvittering(""), 4000);
  };

  // Linjen under knappene står alltid, så knappene ikke flytter seg når en kvittering kommer.
  const fottekst = privatBeta ? { ...FOTTEKST, konto: PRIVAT_BETA.konto, apnet: PRIVAT_BETA.apnet } : FOTTEKST;
  const fotlinje = kvittering ? fottekst[kvittering] : !ren ? fottekst.tom : advarsler.length ? "" : fottekst.konto;

  return (
    <Modal
      tittel="Gi tilbakemelding"
      lukk={lukk}
      bredde={680}
      klasse="tb-modal"
      fot={
        <>
          <button type="button" className="knapp tekst" onClick={lukk}>
            Lukk
          </button>
          <button
            type="button"
            className="knapp"
            disabled={!kanSende}
            onClick={async () => kvitter((await kopierTekst(lagKopi(melding))) ? "kopiert" : "kopifeil")}
          >
            {kvittering === "kopiert" ? <IkonHake str={16} /> : <IkonKopier str={16} />}
            Kopier tekst
          </button>
          <button
            type="button"
            className="knapp"
            disabled={!kanSende}
            title={`Åpner meldingen i e-postprogrammet ditt, til ${TILBAKEMELDING_EPOST}.`}
            onClick={() => {
              apneEpost(epost.url);
              kvitter("epost");
            }}
          >
            <IkonEpost str={16} />
            Send på e-post
          </button>
          <button
            type="button"
            className="knapp primar"
            disabled={!kanSende}
            title={privatBeta ? PRIVAT_BETA.tittel : "Åpner et utkast på github.com. Saken blir offentlig når du sender den der."}
            onClick={() => {
              apneEksternt(url);
              kvitter("apnet");
            }}
          >
            <IkonEkstern str={16} />
            {privatBeta ? PRIVAT_BETA.knapp : "Lag offentlig sak på GitHub"}
          </button>
          <p className="tb-fot-linje" aria-live="polite">
            {fotlinje}
          </p>
        </>
      }
    >
      <p className="tb-innledning">Si fra om noe som ikke virker, eller foreslå noe nytt. Velger du GitHub, får GitHub teksten når utkastet åpnes. Du bestemmer der om du vil sende inn saken.</p>

      <div className="segment tb-type" role="group" aria-label="Type">
        {TYPER.map((t) => (
          <button key={t.v} type="button" aria-pressed={type === t.v} onClick={() => settType(t.v)}>
            {t.navn}
          </button>
        ))}
      </div>

      <label className="skjult-tekst" htmlFor={`${id}-tekst`}>
        Melding
      </label>
      <textarea
        id={`${id}-tekst`}
        className="felt tb-tekst"
        value={tekst}
        maxLength={MAKS_TEKST}
        placeholder={valgt.plassholder}
        aria-describedby={`${advarsler.length ? `${id}-advarsel ` : ""}${id}-personvern`}
        aria-invalid={advarsler.length ? true : undefined}
        onChange={(e) => {
          settTekst(e.currentTarget.value);
          if (kvittering) settKvittering("");
        }}
      />

      {advarsler.length > 0 && (
        <div className="varsel gul tb-advarsel" id={`${id}-advarsel`} role="alert">
          <IkonAdvarsel str={18} />
          <div>
            {advarsler.map((a) => (
              <p key={a}>{ADVARSLER[a]}</p>
            ))}
          </div>
        </div>
      )}

      <div className="varsel tb-personvern" id={`${id}-personvern`}>
        <IkonGlobus str={18} />
        <div>
          <p>
            <strong>{privatBeta ? PRIVAT_BETA.synlighet : PERSONVERN_TEKST.offentlig}</strong> {PERSONVERN_TEKST.rad}
          </p>
          <p>{PERSONVERN_TEKST.epost}</p>
          <p>{PERSONVERN_TEKST.ingenInnsamling}</p>
        </div>
      </div>

      <label className="tb-avkryss">
        <input type="checkbox" checked={medModell} onChange={(e) => settMedModell(e.currentTarget.checked)} />
        <span>Ta med hva slags KI jeg bruker, for eksempel «lokal» eller «skytjeneste med egen nøkkel». Nøkler og navn på modeller kommer aldri med.</span>
      </label>

      <section className="tb-forhand" aria-labelledby={`${id}-forhand`}>
        <h4 id={`${id}-forhand`}>Slik ser meldingen ut</h4>
        <div className="tb-forhand-boks" tabIndex={0} aria-label="Meldingen slik den blir">
          <div className="tb-forhand-etikett">Tittel (første linje)</div>
          <div className="tb-forhand-tittel">{tittel}</div>
          <div className="tb-forhand-etikett">Melding</div>
          {/* Teksten vises som ren tekst, aldri som Markdown eller HTML. Er feltet tomt, står en plassholder i stedet. */}
          <pre className="tb-forhand-kropp">{ren ? kropp : <><span className="tb-tom">Teksten din</span>{kropp}</>}</pre>
        </div>
        {ekstra.length > 0 && (
          <p className="tb-ekstra">
            På GitHub fylles også {ekstra.length > 1 ? "feltene" : "feltet"} {oppramsing(ekstra.map((f) => f.navn))} ut med de samme opplysningene.
          </p>
        )}
        {kappetHvor && <p className="tb-merknad">Teksten er for lang for en lenke. {kappetHvor} kommer bare starten med. «Kopier tekst» tar med alt.</p>}
      </section>
    </Modal>
  );
}
