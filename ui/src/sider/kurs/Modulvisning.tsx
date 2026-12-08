import { useEffect, useMemo, useRef, useState } from "react";
import {
  api, Apifeil, type Casefremdrift, type Casefremdriftpost, type Casesammendrag, type Kursfremdrift, type Kursmodul, type Kursspor,
  type Laermappestatus, type SporId,
} from "../../api";
import type { Navigasjon } from "../../App";
import { Markdown } from "../../komponenter/Felles";
import { IkonHake, IkonHoyre, IkonVenstre } from "../../komponenter/Ikoner";
import { delOpp, filmtekster, modulOvertittel, naboer, nivanavn, nummerISpor, sporForModul } from "../../kurs";
import { antallCaser, gjelderRetning, lesTil, modulHarProvdAlle, tekst } from "../../kurscase";
import { useVistTema } from "../../tema";
import { Band } from "./Band";
import { Casekort } from "./Casekort";
import { Film, gaTilFilm } from "./Film";
import { Miniatyr } from "./Kursbilde";

/**
 * Modulsiden: overtittel med plassen i sporet, tittel, læringsmålet som én dempet linje, så teksten med
 * filmer, casen, øvelser og quiz. Foten følger sporets rekkefølge, og «Fullfør» på siste
 * modul går til sporsiden. Med ?til=<anker> i adressen (fra case-linjen) går siden til casekortet.
 *
 * Med nordlys og landskap: tilbakelenken, overtittelen og
 * tittelen står i et nordlysbånd med modulens motiv til høyre, og læringsmålet står først under båndet. Mens modulen
 * lastes og ved 404 står båndet uten motiv, så siden ikke hopper.
 */
export function Modulvisning({
  id, spor, moduler, valgtSpor, fremdrift, fullfort, tilSporsiden, nav, caser, laermappe, casefremdrift, hjem: hjemmemappe, oppdaterLaermappe, oppdaterCasefremdrift,
}: {
  id: string;
  spor: Kursspor[];
  moduler: Kursmodul[];
  valgtSpor: SporId | null;
  fremdrift: Kursfremdrift;
  fullfort: (id: string, resultat: Kursfremdrift[string]) => void;
  /** «Fullfør» på siste modul: til sporsiden, med fokus på tittelen der. */
  tilSporsiden: () => void;
  nav: Navigasjon;
  caser: Casesammendrag[];
  laermappe: Laermappestatus;
  casefremdrift: Casefremdrift;
  /** Hjemmemappen, så stiene kan vises med ~. */
  hjem?: string;
  oppdaterLaermappe: (l: Laermappestatus) => void;
  oppdaterCasefremdrift: (id: string, post: Casefremdriftpost | null) => void;
}) {
  const dag = useVistTema() === "lys";
  const [data, settData] = useState<{ modul: Kursmodul; innhold: string } | null>(null);
  const [feil, settFeil] = useState("");
  /** Modulen finnes ikke (404): en rolig, dempet linje, ikke en rød feil. Ingenting venter på brukeren. */
  const [finnesIkke, settFinnesIkke] = useState(false);
  const [svar, settSvar] = useState<Record<number, number>>({});
  const [lagringsfeil, settLagringsfeil] = useState(false);
  const lagring = useRef<Promise<boolean> | null>(null);
  const tittel = useRef<HTMLHeadingElement>(null);
  const forsteUbesvarte = useRef<HTMLElement | null>(null);

  useEffect(() => {
    settData(null);
    settFeil("");
    settFinnesIkke(false);
    settSvar({});
    api
      .hent<{ modul: Kursmodul; innhold: string }>(`/kurs/${encodeURIComponent(id)}`)
      .then(settData)
      .catch((e: Error) => {
        if (e instanceof Apifeil && e.status === 404) settFinnesIkke(true);
        else settFeil(e.message);
      });
    document.querySelector(".side")?.scrollTo(0, 0);
  }, [id]);

  // Ny modul lastet: fokus på tittelen, så tastatur og skjermleser starter øverst (ellers faller fokus til <body>).
  // Med ?til=<anker> (fra case-linjen): til casekortet, midt på skjermen, med fokus på kortet.
  useEffect(() => {
    if (!data) return;
    const tilKort = () => {
      const anker = lesTil(location.hash);
      const kort = anker ? document.getElementById(anker) : null;
      if (!kort) return false;
      kort.scrollIntoView({ block: "center" });
      kort.focus({ preventScroll: true });
      return true;
    };
    if (!tilKort()) tittel.current?.focus({ preventScroll: true });
    // Samme modul med nytt anker (adressen endres uten at modulen lastes på nytt).
    const ved = () => void tilKort();
    window.addEventListener("hashchange", ved);
    return () => window.removeEventListener("hashchange", ved);
  }, [data]);

  // Brede tabeller i teksten ruller sidelengs på smal skjerm (grunn.css). Da må de kunne få fokus, så de kan rulles med
  // tastaturet (WCAG 2.1.1, axe «scrollable-region-focusable»).
  useEffect(() => {
    if (!data) return;
    const merk = () =>
      document.querySelectorAll<HTMLTableElement>(".ku-tekst .markdown table").forEach((t) => {
        if (t.scrollWidth > t.clientWidth + 1) t.tabIndex = 0;
        else t.removeAttribute("tabindex");
      });
    merk();
    window.addEventListener("resize", merk);
    return () => window.removeEventListener("resize", merk);
  }, [data]);

  // Tittelen vises allerede som sidetittel: dropp en innledende «# Tittel» i innholdet.
  const segmenter = useMemo(() => (data ? delOpp(data.innhold.replace(/^\s*#\s+[^\n]*\n/, "")) : []), [data]);
  const quiz = segmenter.flatMap((s) => (s.type === "quiz" ? s.sporsmal : []));
  const riktige = quiz.filter((q, i) => svar[i] === q.riktig).length;
  const besvart = Object.keys(svar).length;

  const modul = data?.modul;
  const sporet = modul ? sporForModul(modul, spor, valgtSpor) : undefined;
  const nummer = modul ? nummerISpor(modul.id, sporet) : undefined;
  const { forrige, neste } = naboer(id, sporet, moduler);
  // «1 case» i overtittelen, med hake når casen (eller alle delene) er prøvd. Gjelder valgt retning.
  const caseretning = valgtSpor === null ? null : sporet?.id ?? null;
  const nCaser = modul ? antallCaser(modul, caser, caseretning) : 0;
  const caseProvd = modul ? nCaser > 0 && modulHarProvdAlle(modul, caser, casefremdrift, caseretning) : false;
  const casePerId = useMemo(() => new Map(caser.map((c) => [c.id, c])), [caser]);

  // Modulen regnes som fullført først når hele quizen er besvart.
  const quizFerdig = besvart >= quiz.length;
  const tidligere = fremdrift[id];

  const fullfor = (poeng: number) => {
    if (lagring.current) return lagring.current;
    settLagringsfeil(false);
    // Serveren tar vare på beste resultat. Samme innsending brukes også når brukeren går videre med én gang.
    lagring.current = api.send<{ fremdrift: Kursfremdrift }>(`/kurs/${encodeURIComponent(id)}/fullfort`, quiz.length ? { poeng, av: quiz.length } : {})
      .then(({ fremdrift }) => {
        fullfort(id, fremdrift[id]!);
        return true;
      })
      .catch(() => {
        lagring.current = null;
        settLagringsfeil(true);
        return false;
      });
    return lagring.current;
  };

  const besvar = (n: number, alternativ: number) => {
    if (svar[n] !== undefined) return;
    settSvar({ ...svar, [n]: alternativ });
    if (besvart + 1 === quiz.length) void fullfor(riktige + Number(quiz[n]!.riktig === alternativ));
  };

  const videre = async () => {
    if (quizFerdig && !(await fullfor(riktige))) return;
    if (!tittel.current) return;
    if (neste) nav.ga({ side: "kurs", id: neste.id });
    else if (quizFerdig) tilSporsiden();
    // Siste modul med ubesvarte spørsmål: «Fullfør» viser hva som gjenstår i stedet for å late som modulen er ferdig.
    else forsteUbesvarte.current?.focus();
  };

  // #/kurs er sporsiden for den valgte retningen (eller sporvalget når ingen er valgt). Lenken heter det den går til,
  // også når modulen bare står i den andre retningen.
  const hjem = spor.find((s) => s.id === valgtSpor);
  const tilbake = (
    <a className="knapp tekst liten ku-tilbake" href="#/kurs" onClick={(e) => {
      if (!quiz.length || !quizFerdig || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      void fullfor(riktige).then((ok) => { if (ok && tittel.current) tilSporsiden(); });
    }}>
      <IkonVenstre str={16} /> {hjem?.tittel ?? "Lær å bruke Leiv"}
    </a>
  );

  if (!data || !modul) {
    return (
      <div className={`side ku-side${dag ? " dag" : ""}`}>
        <Band variant="modul">{tilbake}</Band>
        <div className="sd-innhold bred ku-modul">
          <div className="ku-kolonne">
            {finnesIkke ? (
              <p className="sd-tom ku-finnes-ikke">Fant ikke kursmodulen. Velg en modul i listen.</p>
            ) : feil ? (
              <p className="sd-feil">{feil}</p>
            ) : (
              <div className="sd-laster" aria-busy="true"><span className="spinner" aria-label="Laster" /></div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const filmer = segmenter.flatMap((s) => (s.type === "snutt" ? [s] : []));
  let quizStart = 0;
  let forsteUbesvarteFunnet = false;

  return (
    <div className={`side ku-side${dag ? " dag" : ""}`}>
      <article className="ku-modulside">
        <Band variant="modul" motiv={modul.id}>
          {tilbake}
          <div className="ku-overtittel" title={nivanavn(sporet, modul.niva)}>
            <span>
              {modulOvertittel(modul, sporet, nCaser)}
              {caseProvd && <IkonHake str={13} aria-hidden="true" className="ku-case-hake" />}
              {caseProvd && <span className="skjult-tekst">{tekst("modulProvdSkjult")}</span>}
            </span>
            {tidligere && (
              <span className="ku-ferdig">
                <IkonHake str={13} /> Fullført
              </span>
            )}
          </div>
          <h1 ref={tittel} tabIndex={-1}>
            {modul.tittel}
          </h1>
        </Band>
        <div className="sd-innhold bred ku-modul">
          <div className="ku-kolonne">
            {modul.mal && <p className="ku-mal">{modul.mal}</p>}

            <div className="ku-tekst">
              {segmenter.map((s, i) => {
                if (s.type === "md") return <Markdown key={i} tekst={s.tekst} />;
                if (s.type === "snutt") {
                  // Tittel og varighet fra modullisten; en film som ikke står der (ny blokk), vises likevel.
                  const info = modul.snutter[s.indeks]?.id === s.id ? modul.snutter[s.indeks] : { id: s.id, tittel: s.id, varighet: 0 };
                  const { overtittel, teller } = filmtekster(modul.korttittel, nummer, s.indeks, filmer.length);
                  const nesteFilm = filmer[s.indeks + 1];
                  const nesteInfo = nesteFilm ? modul.snutter[nesteFilm.indeks] : undefined;
                  return (
                    <Film
                      key={`${s.id}-${s.indeks}`}
                      info={info}
                      overtittel={overtittel}
                      teller={teller}
                      neste={nesteFilm ? { tittel: nesteInfo?.tittel ?? nesteFilm.id, ga: () => gaTilFilm(nesteFilm.id) } : undefined}
                    />
                  );
                }
                if (s.type === "case") {
                  const sammendrag = casePerId.get(s.id);
                  // Modul 4 har én case per retning: bare den for valgt retning vises (begge når ingen er valgt).
                  if (sammendrag && !gjelderRetning(sammendrag, caseretning)) return null;
                  return (
                    <Casekort
                      key={`case-${s.id}-${s.del ?? 0}`}
                      id={s.id}
                      del={s.del}
                      sammendrag={sammendrag}
                      laermappe={laermappe}
                      hjem={hjemmemappe}
                      casefremdrift={casefremdrift}
                      oppdaterLaermappe={oppdaterLaermappe}
                      oppdaterCasefremdrift={oppdaterCasefremdrift}
                    />
                  );
                }
                if (s.type === "oppdrag") {
                  return (
                    <aside key={i} className="ku-oppdrag" aria-label="Øvelse">
                      <p>{s.tekst}</p>
                      <button type="button" className="knapp liten" onClick={() => nav.nySamtaleMed(s.tekst)} title="Åpne en ny samtale med oppdraget">
                        Prøv <IkonHoyre str={15} />
                      </button>
                    </aside>
                  );
                }
                const start = quizStart;
                quizStart += s.sporsmal.length;
                return (
                  <section key={i} className="ku-quiz" aria-label="Sjekk deg selv">
                    {s.sporsmal.map((q, j) => {
                      const n = start + j;
                      const valgt = svar[n];
                      const besvartHer = valgt !== undefined;
                      const merkForste = !besvartHer && !forsteUbesvarteFunnet;
                      if (merkForste) forsteUbesvarteFunnet = true;
                      return (
                        <fieldset key={j} className="ku-sporsmal">
                          <legend>{q.sporsmal}</legend>
                          <div className="ku-alternativer">
                            {q.alternativer.map((alt, a) => {
                              const klasse = !besvartHer ? "" : a === q.riktig ? " riktig" : a === valgt ? " galt" : " dempet";
                              return (
                                <button
                                  key={a}
                                  type="button"
                                  ref={merkForste && a === 0 ? (el) => void (forsteUbesvarte.current = el) : undefined}
                                  className={`ku-alternativ${klasse}`}
                                  // aria-disabled i stedet for disabled: knappen beholder fokus etter svaret.
                                  aria-disabled={besvartHer || undefined}
                                  aria-pressed={valgt === a}
                                  // Etter svaret står bare det valgte alternativet i tabulatorrekkefølgen.
                                  tabIndex={besvartHer && valgt !== a ? -1 : undefined}
                                  onClick={() => besvar(n, a)}
                                >
                                  <span className="ku-bokstav" aria-hidden="true">
                                    {besvartHer && a === q.riktig ? <IkonHake str={13} /> : String.fromCharCode(65 + a)}
                                  </span>
                                  <span>{alt}</span>
                                </button>
                              );
                            })}
                          </div>
                          {besvartHer && (
                            <p className={`ku-forklaring${valgt === q.riktig ? " riktig" : " galt"}`} aria-live="polite">
                              <strong>{valgt === q.riktig ? "Riktig." : "Ikke helt."}</strong> {q.forklaring}
                            </p>
                          )}
                        </fieldset>
                      );
                    })}
                  </section>
                );
              })}
            </div>

            <footer className="ku-fot">
              {forrige ? (
                <a className="knapp tekst" href={`#/kurs/${encodeURIComponent(forrige.id)}`} title={forrige.tittel}>
                  <IkonVenstre str={16} /> Forrige
                </a>
              ) : (
                <span />
              )}
              <span className="ku-resultat" aria-live="polite">
                {quiz.length > 0 && (besvart < quiz.length ? `${besvart} av ${quiz.length} besvart` : `${riktige} av ${quiz.length} riktige`)}
              </span>
              <button
                type="button"
                className={`knapp primar${neste ? " ku-neste" : ""}`}
                onClick={() => void videre()}
                title={neste ? `Neste: ${neste.tittel}` : quizFerdig ? undefined : "Svar på alle spørsmålene først"}
              >
                {neste && <Miniatyr id={neste.id} klasse="ku-neste-bilde" bredde={36} hoyde={24} />}
                {neste ? "Neste" : "Fullfør"} <IkonHoyre str={16} />
              </button>
            </footer>
            {lagringsfeil && (
              <div className="sd-feil" role="alert">
                Klarte ikke å lagre kursresultatet.{" "}
                <button type="button" className="knapp liten" onClick={() => void fullfor(riktige)}>Prøv igjen</button>
              </div>
            )}
            {feil && <p className="sd-feil">{feil}</p>}
          </div>
        </div>
      </article>
    </div>
  );
}
