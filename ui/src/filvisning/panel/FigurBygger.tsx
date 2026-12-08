/*
 * «Lag figur» over en tabell i panelet: figurtype, X, Y, Farge og Slå sammen.
 * Forhåndsvisningen tegnes i en visningsramme under valgene, 300 ms etter siste endring, med den samme koden som
 * `lag_figur` (enkel form, `enkelFigur()` på serveren). «Lagre figur» lagrer figuren i figurer/ (brukeren har bedt om
 * det selv, så Leiv spør ikke), viser «Lagret» i 2 s og åpner figuren i en ny fane. «Spør Leiv» legger tabellen ved.
 */
import { useEffect, useId, useRef, useState } from "react";
import { IkonHake, IkonSporLeiv } from "../../komponenter/Ikoner";
import { Visningsramme } from "../../visning/Visningsramme";
import { forhandsvisFigur, lagreFigur } from "../figurklient";
import { kanLeggesVed, sporLeiv } from "../handlinger";
import { useFilvisning } from "../kontekst";
import { oppslag } from "../oppslag";
import type { Figurforhandsvisning, Filinfo, Kolonnesammendrag } from "../typer";
import { BYGGERTEKST, FIGURTYPER, SLA_SAMMEN, enkelFra, figurtittel, kanTegnes, standardvalg, type Byggervalg } from "./figurvalg";

export { BYGGERTEKST, FIGURTYPER, SLA_SAMMEN, enkelFra, figurtittel, kanTegnes, standardvalg, type Byggervalg, type Slasammen } from "./figurvalg";

export function FigurBygger({ info, oktId, ark, overskrift, kolonner }: { info: Filinfo; oktId: string; ark?: string; overskrift?: boolean; kolonner: readonly Kolonnesammendrag[] }) {
  const fv = useFilvisning();
  const [valg, settValg] = useState<Byggervalg>(() => standardvalg(kolonner));
  const [forhand, settForhand] = useState<Figurforhandsvisning>();
  const [feil, settFeil] = useState<string>();
  const [henter, settHenter] = useState(false);
  const [lagret, settLagret] = useState(false);
  const [lagrer, settLagrer] = useState(false);
  const id = useId();
  const tidtaker = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tidtaker.current), []);
  const sett = <K extends keyof Byggervalg>(k: K, v: Byggervalg[K]) => settValg((f) => ({ ...f, [k]: v }));
  const tall = kolonner.filter((k) => k.type === "tall");
  const nokkel = JSON.stringify(valg);

  // Forhåndsvisningen: 300 ms etter siste endring.
  useEffect(() => {
    if (!kanTegnes(valg)) return;
    const k = new AbortController();
    const t = setTimeout(() => {
      settHenter(true);
      forhandsvisFigur(oktId, { sti: info.sti, rot: info.rot, ark, overskrift, enkel: enkelFra(valg) }, k.signal).then(
        (f) => {
          if (k.signal.aborted) return;
          settForhand(f);
          settFeil(undefined);
          settHenter(false);
        },
        (e: Error) => {
          if (k.signal.aborted) return;
          settForhand(undefined);
          settFeil(e.message);
          settHenter(false);
        },
      );
    }, 300);
    return () => {
      clearTimeout(t);
      k.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nokkel, oktId, info.url, ark, overskrift]);

  const lagre = async () => {
    if (!kanTegnes(valg) || lagrer) return;
    settLagrer(true);
    try {
      const svar = await lagreFigur(oktId, { sti: info.sti, rot: info.rot, ark, overskrift, enkel: enkelFra(valg), tittel: figurtittel(valg) });
      settLagret(true);
      clearTimeout(tidtaker.current);
      tidtaker.current = setTimeout(() => settLagret(false), 2000);
      // Figuren åpnes i en ny fane.
      const sti = svar.filer.find((f) => /\.vl\.json$/i.test(f));
      if (sti) {
        const r = await oppslag.slaOpp(oktId, sti, true);
        if (r.status === "klar") fv.vis(r.info);
      }
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settLagrer(false);
    }
  };

  const velger = (navn: keyof Byggervalg, etikett: string, verdier: readonly [string, string][]) => (
    <label className="fv-velger">
      <span className="fv-velger-etikett" id={`${id}-${navn}`}>
        {etikett}
      </span>
      <select className="fv-velger-felt" aria-labelledby={`${id}-${navn}`} value={valg[navn]} onChange={(e) => sett(navn, e.target.value as never)}>
        {verdier.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
  const kolonnevalg = kolonner.map((k) => [k.navn, k.navn] as [string, string]);

  return (
    <section className="fv-figurbygger" aria-label={BYGGERTEKST.tittel}>
      <div className="fv-figurbygger-valg">
        {velger("type", BYGGERTEKST.figurtype, FIGURTYPER)}
        {velger("x", BYGGERTEKST.x, kolonnevalg)}
        {valg.sammendrag !== "antall" && velger("y", BYGGERTEKST.y, (tall.length ? tall : kolonner).map((k) => [k.navn, k.navn] as [string, string]))}
        {velger("farge", BYGGERTEKST.farge, [["", BYGGERTEKST.ingen], ...kolonnevalg.filter(([v]) => v !== valg.x)])}
        {velger("sammendrag", BYGGERTEKST.slaSammen, SLA_SAMMEN)}
      </div>
      <div className="fv-figurbygger-forhand" aria-busy={henter}>
        {forhand ? (
          <Visningsramme
            key={forhand.vis}
            info={{ ...info, vis: forhand.vis }}
            art="figur"
            plass="panel"
            tittel={figurtittel(valg)}
            hoydeMaks={360}
            hoydeStart={300}
            stillbilde={<div className="fv-figurbygger-tom">{henter && <span className="spinner" aria-hidden="true" />}</div>}
          />
        ) : (
          <div className="fv-figurbygger-tom">{henter ? <span className="spinner" aria-hidden="true" /> : feil ? <span role="status">{feil}</span> : null}</div>
        )}
        {forhand?.advarsler.map((a) => (
          <p key={a} className="fv-figurbygger-advarsel">
            {a}
          </p>
        ))}
      </div>
      <div className="fv-figurbygger-knapper">
        {kanLeggesVed(info) && (
          <button type="button" className="knapp tekst liten" onClick={() => sporLeiv(info)}>
            <IkonSporLeiv str={15} />
            {BYGGERTEKST.sporLeiv}
          </button>
        )}
        <button type="button" className="knapp liten" disabled={!kanTegnes(valg) || lagrer} onClick={() => void lagre()}>
          {lagret ? <IkonHake str={15} /> : lagrer ? <span className="spinner" aria-hidden="true" /> : null}
          {lagret ? BYGGERTEKST.lagret : BYGGERTEKST.lagre}
        </button>
      </div>
    </section>
  );
}

export default FigurBygger;
