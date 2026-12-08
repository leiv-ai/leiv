/*
 * Lysbildekortet i svaret: én pptx eller PDF per svar.
 * - Det store lysbildet står i spaltebredden i 16:9, høyst 400 px høyt, på lerretet, med en svak skygge.
 * - Stripen har høyst sju miniatyrer (64 × 36), så «+5». ‹ og › vises ved peker eller fokus, og ← og → blar når kortet
 *   har fokus. Klikk på lysbildet viser filen i Filer på samme lysbilde.
 * - Foten er et vanlig filkort med «Vis» (også på samme lysbilde).
 * - Mens bildene lages: et tomt 16:9-felt med spinner og «Lager forhåndsvisning …», så «3 av 12».
 * - Lag 2 gjengis først når kortet er synlig. Lag 3: tittelen og punktene på lysbildet som tekst.
 * Brukes av svarene gjennom `Lysbildeplass`, som viser et filkort til kortet er lastet.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { IkonHoyre, IkonVenstre } from "../komponenter/Ikoner";
import { Filkort } from "../komponenter/samtale/svar/Filkort";
import "../stiler/filvisning.css";
import { FilvisningKontekst, useFil, useFilvisning, type Filvisning, type Posisjon } from "./kontekst";
import { useLysbilder } from "./lysbilder";
import { Lysbildeflate, forhold, innenfor, useBoks } from "./panel/Lysbildeflate";
import { MAKS_MINIATYRER, stripe } from "./panel/hjelpere";
import { lysbildeAlt } from "./panel/oppsett";
import type { Filinfo, TurFil } from "./typer";
import { visningsnavn } from "./filtyper";

export interface LysbildekortProps {
  /** Stien slik modellen skrev den, eller stien fra turen. */
  ra: string;
  grunnmappe?: string;
  /** Fra Filer-raden: navn, størrelse og «Ny» eller «Endret». */
  turfil?: TurFil;
}

const MAKS_HOYDE = 400;

function useSynlig(ref: React.RefObject<HTMLElement | null>): boolean {
  const [synlig, settSynlig] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || synlig) return;
    if (typeof IntersectionObserver === "undefined") {
      settSynlig(true);
      return;
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && settSynlig(true), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, synlig]);
  return synlig;
}

function Kort({ info, ra, grunnmappe, turfil }: LysbildekortProps & { info: Filinfo }) {
  const fv = useFilvisning();
  const kort = useRef<HTMLDivElement>(null);
  const synlig = useSynlig(kort);
  const erPdf = info.visning === "pdf";
  const l = useLysbilder(fv.oktId, info, { synlig, sider: erPdf ? "1-7" : "alle", vilHaBilder: true });
  const [nr, settNr] = useState(1);
  const [stor, boks] = useBoks();
  const antall = l.antall;
  const vist = antall ? Math.min(nr, antall) : nr;
  const tekst = l.disposisjon?.lysbilder[vist - 1];
  const ord = erPdf ? { en: "Side", forrige: "Forrige side", neste: "Neste side", til: (n: number) => `${n} ${n === 1 ? "side" : "sider"} til` } : { en: "Lysbilde", forrige: "Forrige lysbilde", neste: "Neste lysbilde", til: (n: number) => `${n} ${n === 1 ? "lysbilde" : "lysbilder"} til` };
  const alt = (n: number, t?: string) => (erPdf ? `Side ${n} av ${antall || n}` : lysbildeAlt(n, antall || n, t));

  // «Vis» og klikk på lysbildet åpner Filer på samme lysbilde.
  const visHer = useMemo<Filvisning>(() => ({ ...fv, vis: (f, p?: Posisjon) => fv.vis(f, { side: vist, ...p }) }), [fv, vist]);
  const ga = (n: number) => settNr(Math.max(1, antall ? Math.min(n, antall) : n));
  const tast = (e: React.KeyboardEvent) => {
    if (e.target !== kort.current && !(e.target as HTMLElement).closest(".fv-lbkort-scene")) return;
    if (e.key === "ArrowRight") ga(vist + 1);
    else if (e.key === "ArrowLeft") ga(vist - 1);
    else return;
    e.preventDefault();
  };

  // Uten rastrering for PDF (eller feil): et vanlig filkort.
  const reserve = l.tilstand === "feil" && !l.lag;
  if (reserve) return <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} antall={antall || undefined} />;

  const r = forhold(l, vist);
  const flate = innenfor({ b: boks.b, h: boks.h }, r);
  const { vist: miniatyrer, flere } = stripe(antall);
  const klar = Boolean(l.lag);

  return (
    <div ref={kort} className="fv-lbkort" role="group" aria-label={`${erPdf ? "Sider" : "Lysbilder"}: ${visningsnavn(info.navn)}`} tabIndex={-1} onKeyDown={tast}>
      <div className="fv-lbkort-scene" tabIndex={klar ? 0 : -1} aria-label={klar ? alt(vist, tekst?.tittel) : undefined}>
        <div className="fv-lbkort-stor" ref={stor} style={{ maxHeight: MAKS_HOYDE }}>
          {!klar ? (
            <div className="fv-lbkort-lager" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>{l.fremdrift ? `Lager forhåndsvisning … ${l.fremdrift.ferdig} av ${l.fremdrift.av}` : "Lager forhåndsvisning …"}</span>
            </div>
          ) : (
            flate.b > 0 && (
              <button type="button" className="fv-lbkort-vis" tabIndex={-1} aria-label={`Vis ${visningsnavn(info.navn)}`} onClick={() => fv.vis(info, { side: vist })}>
                <Lysbildeflate l={l} nr={vist} bredde={flate.b} alt={alt(vist, tekst?.tittel)} />
              </button>
            )
          )}
          {klar && antall > 1 && (
            <>
              <button type="button" className="fv-lbkort-pil venstre" aria-label={ord.forrige} title={ord.forrige} onClick={() => ga(vist - 1)} disabled={vist <= 1}>
                <IkonVenstre str={16} />
              </button>
              <button type="button" className="fv-lbkort-pil hoyre" aria-label={ord.neste} title={ord.neste} onClick={() => ga(vist + 1)} disabled={vist >= antall}>
                <IkonHoyre str={16} />
              </button>
            </>
          )}
        </div>
        {klar && antall > 1 && (
          <ol className="fv-lbkort-stripe" aria-label={erPdf ? "Sider" : "Lysbilder"}>
            {miniatyrer.map((n) => {
              const b = innenfor({ b: 64, h: 36 }, forhold(l, n));
              return (
                <li key={n}>
                  <button type="button" className={`fv-lbkort-mini${n === vist ? " valgt" : ""}`} aria-label={alt(n, l.disposisjon?.lysbilder[n - 1]?.tittel)} aria-current={n === vist || undefined} onClick={() => ga(n)}>
                    <Lysbildeflate l={l} nr={n} bredde={b.b} liten alt="" />
                  </button>
                </li>
              );
            })}
            {flere > 0 && (
              <li>
                <button type="button" className="fv-lbkort-flere" aria-label={ord.til(flere)} title={ord.til(flere)} onClick={() => fv.vis(info, { side: MAKS_MINIATYRER + 1 })}>
                  +{flere}
                </button>
              </li>
            )}
          </ol>
        )}
        {klar && (
          <span className={l.lag === 3 ? "fv-lbkort-teller" : "skjult-tekst"} aria-live="polite">
            {ord.en} {vist} av {antall || "…"}
          </span>
        )}
      </div>
      <FilvisningKontekst.Provider value={visHer}>
        <Filkort ra={ra} grunnmappe={grunnmappe} turfil={turfil} antall={antall || undefined} />
      </FilvisningKontekst.Provider>
    </div>
  );
}

/** Lysbildekortet for én pptx eller PDF. Er filen noe annet, eller finnes den ikke, står et vanlig filkort. */
export function Lysbildekort(p: LysbildekortProps) {
  const fil = useFil(p.ra, p.grunnmappe);
  const info = fil.status === "klar" ? fil.info : undefined;
  if (!info || (info.visning !== "pptx" && info.visning !== "pdf")) return <Filkort ra={p.ra} grunnmappe={p.grunnmappe} turfil={p.turfil} />;
  return <Kort key={`${info.rot}:${info.sti}`} {...p} info={info} />;
}

export default Lysbildekort;
