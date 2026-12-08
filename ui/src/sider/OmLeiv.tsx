/*
 * «Om Leiv» (#/om, DESIGN.md 5.12): hvem som står bak Leiv, og hvorfor Leiv heter Leiv. Åpnes fra sidepanelet og fra
 * Innstillinger › Om (#/om?fra=innstillinger). Teksten står også i docs/om-leiv.md, og faktaene om navnet er kontrollert
 * mot kilden som står nederst. Bildet er appens egen natthimmel (assets/nordlys-hero.svg), ikke et historisk fotografi.
 * Det er pynt.
 */
import type { ReactNode } from "react";
import { Betamerknad } from "../komponenter/Betamerknad";
import { IkonSamtale, IkonVenstre } from "../komponenter/Ikoner";
import { apneTilbakemelding, TILBAKEMELDING_EPOST } from "../tilbakemelding-apne";
import { apneEpost } from "../skrivebord";
import himmel from "../assets/nordlys-hero.svg";
import "../stiler/om.css";

export const KILDE_DOI = "https://doi.org/10.5194/hgss-7-53-2016";
export const SURE_AI = "https://www.sure-ai.no";

/** Lenke ut av appen. Åpnes i nettleseren, som kilden nederst. */
const Ekstern = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/**
 * «Hvem står bak Leiv?»: ett avsnitt per person, i denne rekkefølgen. Skriv bare det eieren har gitt. Teksten om Erik
 * Almedal kommer når eieren har gitt den. Legg den da inn som `om`, og skriv det samme avsnittet i docs/om-leiv.md.
 */
export const FOLKENE: { navn: string; om?: ReactNode }[] = [
  {
    navn: "Fabian Harang",
    om: (
      <>
        Fabian Harang er professor i datavitenskap ved Handelshøyskolen BI og leder forskningssenteret AMOR. Han er også forskningsdirektør i
        det nasjonale KI-senteret <Ekstern href={SURE_AI}>SURE-AI</Ekstern>.
      </>
    ),
  },
  {
    navn: "Erik Almedal",
    om: <>Erik Almedal er teknologi- og produktleder med over 15 år i finansbransjen, der veien har gått fra produktutvikling til selskapsbygging, venture og ny teknologi. Han har fulgt KI-utviklingen tett og sett både potensialet og hvordan KI brukes i næringslivet i dag.</>,
  },
];

/** Siden brukeren var på før «Om Leiv» (App.tsx): adressen og navnet. Samtaler og forsiden har ikke noe navn. */
export type ForrigeSide = { adresse: string; navn?: string };

/**
 * Tilbakelenken går dit brukeren kom fra, og heter det den går til: Innstillinger › Om (`fra`), ellers siden brukeren var
 * på før (`tilbake`). «Tilbake» står bare når siden ikke har noe navn. Er siden åpnet direkte, går den til forsiden.
 * Under tittelen står merknaden om betaen når `versjon` er en betaversjon.
 */
export function OmLeiv({ fra, tilbake, versjon }: { fra?: "innstillinger"; tilbake?: ForrigeSide; versjon?: string } = {}) {
  return (
    <div className="side">
      <div className="sd-innhold om-innhold">
        {fra === "innstillinger" ? (
          <a className="knapp tekst liten om-tilbake" href="#/innstillinger/om">
            <IkonVenstre str={16} /> Innstillinger
          </a>
        ) : (
          <a className="knapp tekst liten om-tilbake" href={tilbake?.adresse ?? "#/"}>
            <IkonVenstre str={16} /> {tilbake?.navn ?? "Tilbake"}
          </a>
        )}
        <div className="om-himmel" aria-hidden="true">
          <img src={himmel} alt="" width={1400} height={340} decoding="async" />
        </div>
        <h1 className="sd-tittel">Om Leiv</h1>
        <Betamerknad versjon={versjon} klasse="om-beta" />
        <div className="om-tekst">
          <p>Fabian Harang og Erik Almedal har laget Leiv sammen som et frivillig initiativ. Målet er å gjøre det lettere å jobbe med KI-agenter på norsk, og å gjøre agentisk KI tilgjengelig for flere: med mange ulike modeller, også lokale, samlet i ett program.</p>
          <h2>Hvorfor heter appen Leiv?</h2>
          <p>
            Leiv er oppkalt etter Leiv Harang (1902–1970). Han var den første lederen av Nordlysobservatoriet i Tromsø, som sto
            ferdig i 1928. Harang ledet observatoriet de første 18 årene, fra 1928 til 1946.
          </p>
          <p>
            Ideen til navnet kom fra NB Borealis, språkmodellen til Nasjonalbiblioteket. Fabian Harang ser
            navnet Borealis som en hyllest til nordlyset. Derfor fikk Leiv navnet etter en nordlysforsker i familien: Leiv Harang
            var grandonkelen hans.
          </p>
          <h2>Hvem står bak Leiv?</h2>
          {FOLKENE.filter((p) => p.om).map((p) => (
            <p key={p.navn}>{p.om}</p>
          ))}
          <p>
            Du kan sende spørsmål og tilbakemeldinger til{" "}
            <a href={`mailto:${TILBAKEMELDING_EPOST}`} onClick={(e) => { e.preventDefault(); apneEpost(e.currentTarget.href); }}>{TILBAKEMELDING_EPOST}</a>.
          </p>
        </div>
        <p className="om-tilbakemelding">
          <button type="button" className="knapp liten" onClick={apneTilbakemelding} aria-haspopup="dialog">
            <IkonSamtale str={16} /> Gi tilbakemelding
          </button>
        </p>
        <p className="om-kilde">
          Kilde: Alv Egeland og William J. Burke, «
          <span lang="en">Auroral research at the Tromsø Northern Lights Observatory: the Harang directorship, 1928–1946</span>
          ». <cite lang="en">History of Geo- and Space Sciences</cite> 7, 53–61, 2016.{" "}
          <a href={KILDE_DOI} target="_blank" rel="noreferrer">
            doi:10.5194/hgss-7-53-2016
          </a>
        </p>
      </div>
    </div>
  );
}
