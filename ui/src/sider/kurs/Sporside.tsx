import { useCallback, useEffect, useRef, useState } from "react";
import type { Casefremdrift, Casesammendrag, Kursfremdrift, Kursmodul, Kursspor, Laermappestatus } from "../../api";
import { Fremdrift } from "../../komponenter/Felles";
import { IkonHake, IkonHoyre } from "../../komponenter/Ikoner";
import { InfoKnapp } from "../../komponenter/InfoKnapp";
import {
  SLIK_VIRKER_KURSET, SLIK_VIRKER_PERSONLIG, antallFullfort, fellesTittel, modulMeta, modulOvertittel, nesteSteg, nivagrupper, nivanavn, quizresultat, quizresultatTekst,
  vardetilstander,
} from "../../kurs";
import { antallCaser, modulHarProvdAlle, tekst } from "../../kurscase";
import { useVistTema } from "../../tema";
import { Band } from "./Band";
import { Miniatyr, illustrasjon } from "./Kursbilde";
import { Landskap } from "./Landskap";
import { Laermappekort, Laermappeknapp } from "./Laermappe";

/**
 * Sporsiden: sporets tittel, fremdrift, «Bytt retning», Lær-mappen og ⓘ, kortet «Lag en Lær-mappe?»,
 * én knapp «Fortsett med …» og modulene som en nummerert liste gruppert etter nivå.
 *
 * Med nordlys og landskap: tittelen og verktøyene står i
 * nordlysbåndet, med en varde per modul langs stien nederst. Knappen står i «Fortsett»-kortet med neste moduls motiv,
 * og hver rad har en miniatyr med nummeret eller haken.
 */
export function Sporside({ spor, moduler, fremdrift, fokusTittel, fokusBrukt, caser, laermappe, casefremdrift, hjem, oppdaterLaermappe }: {
  spor: Kursspor;
  moduler: Kursmodul[];
  fremdrift: Kursfremdrift;
  /** Rett etter valget i sporvalget og etter «Fullfør» på siste modul: fokus på h1 (én gang). */
  fokusTittel: boolean;
  fokusBrukt: () => void;
  caser: Casesammendrag[];
  laermappe: Laermappestatus;
  casefremdrift: Casefremdrift;
  hjem?: string;
  oppdaterLaermappe: (l: Laermappestatus) => void;
}) {
  const tittel = useRef<HTMLHeadingElement>(null);
  const fortsett = useRef<HTMLAnchorElement>(null);
  // «Ikke nå»: kortet er borte, så fokus går til «Start med …» (eller tittelen når alt er fullført).
  const etterAvsla = useCallback(() => {
    requestAnimationFrame(() => (fortsett.current ?? tittel.current)?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    if (!fokusTittel) return;
    tittel.current?.focus({ preventScroll: true });
    fokusBrukt();
  }, [fokusTittel, fokusBrukt]);

  const antall = spor.moduler.length;
  const ferdige = antallFullfort(spor, fremdrift);
  const neste = nesteSteg(spor, moduler, fremdrift);
  const grupper = nivagrupper(spor, moduler);
  const harCaser = grupper.some((g) => g.moduler.some(({ modul }) => antallCaser(modul, caser, spor.id) > 0));
  const kurshjelp = spor.id === "personlig" ? SLIK_VIRKER_PERSONLIG : SLIK_VIRKER_KURSET;
  const tilstand = vardetilstander(spor, moduler, fremdrift);
  const utsnitt = useBredtKort() ? "fortsett" : "kort";
  const tema = useVistTema();

  return (
    <div className={`side ku-side${tema === "lys" ? " dag" : ""}`}>
      <Band variant="spor" etter={<Landskap tilstand={tilstand} />}>
        <h1 ref={tittel} tabIndex={-1} className="sd-tittel">
          {spor.tittel}
        </h1>
        <div className="ku-spor-verktoy">
          <span className="ku-fremdrift">
            <span>
              {ferdige} av {antall} fullført
            </span>
            <Fremdrift andel={antall ? ferdige / antall : 0} etikett="Fullførte moduler" />
          </span>
          <a className="knapp lenke ku-bytt" href="#/kurs/retning">
            Bytt retning
          </a>
          {harCaser && <Laermappeknapp laermappe={laermappe} hjem={hjem} oppdater={oppdaterLaermappe} />}
          <InfoKnapp etikett="Slik virker kurset">
            <strong className="ku-info-tittel">Slik virker kurset</strong>
            <ul>
              {kurshjelp.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </InfoKnapp>
        </div>
      </Band>

      <div className="sd-innhold ku-spor">
        {harCaser && <Laermappekort laermappe={laermappe} valgt={spor.id} hjem={hjem} oppdater={oppdaterLaermappe} etterAvsla={etterAvsla} />}

        {neste && (
          <div className="ku-fortsett-kort">
            <div className="ku-fortsett-bilde ku-nattbilde" aria-hidden="true">
              <img key={utsnitt} src={`${illustrasjon(neste.modul.id, tema)}#${utsnitt}`} alt="" width={540} height={270} />
            </div>
            <div className="ku-fortsett-tekst">
              <p className="ku-fortsett-over">{modulOvertittel(neste.modul, spor, antallCaser(neste.modul, caser, spor.id))}</p>
              <p className="ku-fortsett-tittel">{neste.modul.tittel}</p>
              {neste.modul.mal && <p className="ku-fortsett-mal">{neste.modul.mal}</p>}
              <a ref={fortsett} className="knapp primar ku-fortsett" href={`#/kurs/${encodeURIComponent(neste.modul.id)}`}>
                {neste.tekst} <IkonHoyre str={16} />
              </a>
            </div>
          </div>
        )}

        {grupper.length === 0 && <p className="sd-tom">Modulene finnes ikke ennå.</p>}
        {grupper.map((g) => (
          <section key={g.niva} className="ku-gruppe" aria-labelledby={`ku-niva-${g.niva}`}>
            <h2 id={`ku-niva-${g.niva}`} className="ku-niva">
              {nivanavn(spor, g.niva)}
            </h2>
            <ol className="ku-liste" start={g.moduler[0]?.nummer}>
              {g.moduler.map(({ modul: m, nummer }) => {
                const f = fremdrift[m.id];
                const resultat = quizresultat(f);
                const nCaser = antallCaser(m, caser, spor.id);
                const provd = nCaser > 0 && modulHarProvdAlle(m, caser, casefremdrift, spor.id);
                const erNeste = tilstand[nummer - 1] === "neste";
                return (
                  <li key={m.id}>
                    <a className={`ku-rad${f ? " fullfort" : ""}${erNeste ? " neste" : ""}`} href={`#/kurs/${encodeURIComponent(m.id)}`} title={fellesTittel(m)}>
                      <Miniatyr id={m.id}>
                        <span className="ku-nummer" aria-hidden="true">
                          {f ? <IkonHake str={15} /> : nummer}
                        </span>
                      </Miniatyr>
                      {/* Nummeret leses opp også når haken står i stedet («4. Personvern …, fullført»). */}
                      <span className="skjult-tekst">{`${nummer}. `}</span>
                      <span className="ku-rad-tekst">
                        <span className="ku-navn">
                          <span>{m.tittel}</span>
                          {m.omfattende && <span className="etikett marine ku-alt-samlet">Alt samlet</span>}
                        </span>
                        <span className="ku-meta">
                          {modulMeta(m, nCaser)}
                          {provd && <IkonHake str={13} aria-hidden="true" className="ku-case-hake" />}
                          {provd && <span className="skjult-tekst">{tekst("modulProvdSkjult")}</span>}
                        </span>
                      </span>
                      {f && (
                        <span className="skjult-tekst">
                          {`, fullført${quizresultatTekst(f) ? `, ${quizresultatTekst(f)}` : ""}`}
                        </span>
                      )}
                      {resultat && (
                        <span className="ku-resultat-rad" aria-hidden="true" title="Riktige svar">
                          {resultat}
                        </span>
                      )}
                    </a>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Fra 861 px står bildet i «Fortsett»-kortet ved siden av teksten og er omtrent kvadratisk: utsnittet #fortsett viser hele
 * motivet. Smalere står bildet over teksten i 16:7, med #kort. Samme grense som i kurs-natt.css. (Ikke <picture> med
 * media: Chromium bytter ikke kilden når vinduet endrer bredde, når React setter media før kilden står i <picture>.)
 */
const BREDT_KORT = "not all and (max-width: 860px)";
function useBredtKort(): boolean {
  const [bred, settBred] = useState(() => typeof matchMedia === "function" && matchMedia(BREDT_KORT).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(BREDT_KORT);
    const ved = () => settBred(mq.matches);
    ved();
    mq.addEventListener("change", ved);
    return () => mq.removeEventListener("change", ved);
  }, []);
  return bred;
}
