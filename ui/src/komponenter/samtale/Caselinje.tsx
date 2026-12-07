/*
 * Case-linjen over skrivefeltet i en case-samtale.
 *
 * Linjen viser «Case · {tittel}». Etter første ferdige svar kommer «Neste steg» til høyre, med en prikk til panelet er
 * åpnet første gang. Panelet folder seg ut oppover fra linjen (høyst 50 vh, ruller inni seg selv) med «Et godt
 * resultat», «Forbedre», «Tenk over», filene og lenken tilbake til modulen. Under 860 px er panelet et ark nedenfra.
 * Panelet folder seg aldri ut av seg selv, og ingenting sendes: et forslag legges i feltet, og har feltet annen tekst,
 * spør linjen først. Alle tekster står i kurscase-tekst.json.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as TastHendelse, type ReactNode, type RefObject } from "react";
import { api, filtype, type Caseforslag, type Casesvar } from "../../api";
import { useFil, useFilvisning } from "../../filvisning/kontekst";
import { modulAdresse, tekst, type Casevisning } from "../../kurscase";
import { KopierKnapp } from "../Felles";
import { IkonHoyre, IkonInfo, IkonKryss, IkonKurs, IkonPil2 } from "../Ikoner";
import { caseEtikett, lagreHaker, leggIFelt, lesHaker, lesSett, merkSett, type Hintlinje, type Kurscasevalg } from "./caselinje-logikk";
import "../../stiler/caselinje.css";

/** Samme grense som skallet og Kontekst-arket: under den er panelet et ark nedenfra. */
const SMAL = "(max-width: 860px)";
const FOKUSERBARE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Det som nettopp ble foldet ut, rulles fram i panelet (uten glidning ved redusert bevegelse). */
function visFram(id: string) {
  requestAnimationFrame(() => {
    const rolig = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ block: "nearest", behavior: rolig ? "auto" : "smooth" });
  });
}

function useSmal(): boolean {
  const [smal, settSmal] = useState(() => typeof matchMedia === "function" && matchMedia(SMAL).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(SMAL);
    const ved = () => settSmal(mq.matches);
    ved();
    mq.addEventListener("change", ved);
    return () => mq.removeEventListener("change", ved);
  }, []);
  return smal;
}

/** Linjene under feltet på forsiden (hintlinjer), og serverens tekst når casen ikke kunne hentes. */
export function Casehint({ linjer, feil }: { linjer: Hintlinje[]; feil?: string }) {
  return (
    <>
      {feil && <p className="cl-hint">{feil}</p>}
      {linjer.map((l) => (
        <p key={l.nokkel} className="cl-hint">
          {l.deler.map((d, i) =>
            typeof d === "string" ? (
              <span key={i}>{d}</span>
            ) : d.lenke ? (
              <a key={i} href={d.lenke}>
                {d.tekst}
              </a>
            ) : (
              <span key={i}>{d.tekst}</span>
            ),
          )}
        </p>
      ))}
    </>
  );
}

/** En fil i casen. Når filen finnes i samtalens mappe, viser et klikk den i Filer. Ellers er brikken bare tekst. */
function Filbrikke({ navn, etterVis }: { navn: string; etterVis: () => void }) {
  const { vis } = useFilvisning();
  const fil = useFil(`kilde/${navn}`);
  const kort = navn.split("/").pop() ?? navn;
  const type = filtype(kort);
  const innhold = (
    <>
      <span className={`filtype ${type.klasse}`} aria-hidden="true">
        {type.kort}
      </span>
      <span className="navn">{kort}</span>
    </>
  );
  const info = fil.status === "klar" ? fil.info : undefined;
  return (
    <li className="cl-fil-punkt">
      {info ? (
        <button
          type="button"
          className="brikke cl-fil"
          aria-label={tekst("visFil", { navn: kort })}
          title={navn}
          onClick={() => {
            vis(info);
            etterVis();
          }}
        >
          {innhold}
        </button>
      ) : (
        <span className="brikke cl-fil" title={navn}>
          {innhold}
        </span>
      )}
    </li>
  );
}

export function Caselinje({ kurscase, svar, visning, modulNr, oktId, klar, arbeider, feltTekst, settTekst, tekstfelt }: {
  kurscase: Kurscasevalg;
  svar: Casesvar;
  visning: Casevisning;
  modulNr?: number;
  oktId?: string;
  /** Et ferdig svar finnes, og ingen tur går (harFerdigSvar). */
  klar: boolean;
  arbeider: boolean;
  /** Teksten i skrivefeltet nå. */
  feltTekst: string;
  settTekst: (t: string) => void;
  tekstfelt: RefObject<HTMLTextAreaElement | null>;
}) {
  const smal = useSmal();
  const grunnId = useId();
  const panelId = `${grunnId}-panel`;
  const [apen, settApen] = useState(false);
  const [sett, settSett] = useState(() => lesSett(oktId ?? ""));
  const [haker, settHaker] = useState<number[]>(() => lesHaker(oktId ?? ""));
  const [visFasit, settVisFasit] = useState(false);
  const [visForslag, settVisForslag] = useState(false);
  /** Forslaget av typen «kopier» eller «steg» som er foldet ut. */
  const [utfoldet, settUtfoldet] = useState<number | null>(null);
  /** Forslaget som venter på svar på «Feltet har tekst. Erstatte den?». */
  const [venterErstatt, settVenterErstatt] = useState<number | null>(null);
  /** Instruksen fra et forslag (`gjor`), som én linje over feltet til neste melding er sendt. */
  const [gjor, settGjor] = useState<string | null>(null);
  const [melding, settMelding] = useState("");
  const [apner, settApner] = useState(false);
  const [apneFeil, settApneFeil] = useState("");
  const rot = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const avbrytKnapp = useRef<HTMLButtonElement>(null);
  const forslagKnapper = useRef(new Map<number, HTMLButtonElement>());

  const etikett = caseEtikett(visning);
  const region = tekst("region", { tittel: visning.casetittel });

  /** Skjermleseren får teksten, også når den samme teksten kommer to ganger på rad. */
  const kunngjor = (t: string) => settMelding((m) => (m === t ? `${t} ` : t));

  // En annen samtale (samme komponent): hakene og prikken hører til samtalen.
  useEffect(() => {
    settHaker(lesHaker(oktId ?? ""));
    settSett(lesSett(oktId ?? ""));
  }, [oktId]);

  // «Neste steg» kom mens siden var åpen: si det én gang (etter «Leiv har svart …» i samtalens egen beskjed).
  const varKlar = useRef(klar);
  const kunngjort = useRef(false);
  useEffect(() => {
    const ny = klar && !varKlar.current && !kunngjort.current;
    varKlar.current = klar;
    if (!ny) return;
    kunngjort.current = true;
    const t = setTimeout(() => kunngjor(tekst("kunngjorNeste")), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klar]);

  const lukk = (fokus: boolean) => {
    settApen(false);
    settVenterErstatt(null);
    if (fokus) requestAnimationFrame(() => knapp.current?.focus({ preventScroll: true }));
  };
  const lukkRef = useRef(lukk);
  lukkRef.current = lukk;

  const apne = () => {
    settApen(true);
    if (!sett) {
      settSett(true);
      merkSett(oktId ?? "");
    }
  };

  // En ny melding er sendt: panelet lukkes, og instruksen over feltet er brukt.
  const varArbeider = useRef(arbeider);
  useEffect(() => {
    if (arbeider && !varArbeider.current) {
      settGjor(null);
      lukkRef.current(false);
    }
    varArbeider.current = arbeider;
  }, [arbeider]);

  // Esc lukker og gir fokus til «Neste steg». Klikk utenfor lukker, og det samme gjør fokus som går ut av linjen
  // med tastaturet (Tab fra panelet til skrivefeltet), så panelet ikke blir stående over samtalen mens du skriver.
  useEffect(() => {
    if (!apen) return;
    const tast = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || document.querySelector(".modal-bakgrunn")) return;
      e.preventDefault();
      lukkRef.current(true);
    };
    const utenfor = (mal: EventTarget | null) => !!rot.current && mal instanceof Node && mal !== document.body && !rot.current.contains(mal);
    const peker = (e: PointerEvent) => {
      if (utenfor(e.target)) lukkRef.current(false);
    };
    const fokus = (e: FocusEvent) => {
      if (utenfor(e.target)) lukkRef.current(false);
    };
    document.addEventListener("keydown", tast);
    document.addEventListener("pointerdown", peker);
    document.addEventListener("focusin", fokus);
    return () => {
      document.removeEventListener("keydown", tast);
      document.removeEventListener("pointerdown", peker);
      document.removeEventListener("focusin", fokus);
    };
  }, [apen]);

  // Arket på mobil er en dialog: fokus inn når det åpnes.
  useEffect(() => {
    if (apen && smal) requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
  }, [apen, smal]);

  // «Feltet har tekst. Erstatte den?»: fokus på «Avbryt», så ingenting erstattes ved et uhell.
  useEffect(() => {
    if (venterErstatt !== null) avbrytKnapp.current?.focus();
  }, [venterErstatt]);

  /** Tab holdes inne i arket på mobil. */
  const fangTab = (e: TastHendelse<HTMLDivElement>) => {
    if (!smal || e.key !== "Tab" || !panel.current) return;
    const alle = [...panel.current.querySelectorAll<HTMLElement>(FOKUSERBARE)].filter((el) => el.getClientRects().length > 0);
    if (!alle.length) return;
    const forste = alle[0];
    const siste = alle[alle.length - 1];
    const aktiv = document.activeElement;
    if (e.shiftKey && (aktiv === forste || aktiv === panel.current)) {
      e.preventDefault();
      siste.focus();
    } else if (!e.shiftKey && aktiv === siste) {
      e.preventDefault();
      forste.focus();
    }
  };

  const fokusFelt = (markorTilSlutt: boolean) =>
    requestAnimationFrame(() => {
      const el = tekstfelt.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      if (markorTilSlutt) el.setSelectionRange(el.value.length, el.value.length);
    });

  const hake = (i: number, pa: boolean) => {
    const ny = pa ? [...haker, i] : haker.filter((x) => x !== i);
    settHaker(ny);
    lagreHaker(oktId ?? "", ny);
  };

  /** Oppdraget legges i feltet. Ingenting sendes. */
  const leggInn = (f: Caseforslag) => {
    settTekst(f.oppdrag ?? "");
    settGjor(f.gjor ?? null);
    lukk(false);
    kunngjor(tekst("kunngjorForslag"));
    fokusFelt(true);
  };

  const velgForslag = (f: Caseforslag, i: number) => {
    const type = f.type ?? "felt";
    if (type !== "felt") {
      settUtfoldet((u) => (u === i ? null : i));
      if (utfoldet !== i) visFram(`${grunnId}-ut-${i}`);
      return;
    }
    if (leggIFelt(feltTekst, f.oppdrag ?? "") === "sett") leggInn(f);
    else settVenterErstatt(i);
  };

  const apneMappe = async () => {
    if (apner) return;
    settApner(true);
    settApneFeil("");
    try {
      await api.send(`/kurs/caser/${encodeURIComponent(kurscase.id)}/apne`);
    } catch (e) {
      settApneFeil((e as Error).message);
    } finally {
      settApner(false);
    }
  };

  const seksjon = (id: string, tittel: string, innhold: ReactNode) => (
    <section className="cl-seksjon" aria-labelledby={`${grunnId}-${id}`}>
      <h2 id={`${grunnId}-${id}`} className="cl-overskrift">
        {tittel}
      </h2>
      {innhold}
    </section>
  );

  const innhold = (
    <>
      {seksjon(
        "godt",
        tekst("godtResultat"),
        <>
          <ul className="cl-haker">
            {visning.godtResultat.map((punkt, i) => (
              <li key={i}>
                <label className="cl-hake">
                  <input type="checkbox" checked={haker.includes(i)} onChange={(e) => hake(i, e.currentTarget.checked)} />
                  <span>{punkt}</span>
                </label>
              </li>
            ))}
          </ul>
          {visning.fasit?.length ? (
            <>
              <button
                type="button"
                className="knapp lenke liten cl-fold"
                aria-expanded={visFasit}
                aria-controls={`${grunnId}-fasit`}
                onClick={() => {
                  settVisFasit((v) => !v);
                  if (!visFasit) visFram(`${grunnId}-fasit`);
                }}
              >
                {visFasit ? tekst("skjulFasit") : tekst("visFasit")}
                <IkonHoyre str={14} className={`ikon cl-fold-pil${visFasit ? " apen" : ""}`} />
              </button>
              {visFasit && (
                <ul className="cl-liste" id={`${grunnId}-fasit`}>
                  {visning.fasit.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </>,
      )}

      {seksjon(
        "forbedre",
        tekst("forbedre"),
        <>
          <div className="cl-endre">
            <span>{tekst("hvaEndre")}</span>
            <button
              type="button"
              className="knapp liten"
              onClick={() => {
                lukk(false);
                fokusFelt(true);
              }}
            >
              {tekst("skrivSelv")}
            </button>
          </div>
          {visning.iterasjoner.length > 0 && (
            <button
              type="button"
              className="knapp lenke liten cl-fold"
              aria-expanded={visForslag}
              aria-controls={`${grunnId}-forslag`}
              onClick={() => {
                settVisForslag((v) => !v);
                if (!visForslag) visFram(`${grunnId}-forslag`);
              }}
            >
              {tekst("forslag")}
              <IkonHoyre str={14} className={`ikon cl-fold-pil${visForslag ? " apen" : ""}`} />
            </button>
          )}
          {visForslag && (
            <ul className="cl-forslag" id={`${grunnId}-forslag`}>
              {visning.iterasjoner.map((f, i) => {
                const type = f.type ?? "felt";
                const hvorforId = `${grunnId}-hvorfor-${i}`;
                const utId = `${grunnId}-ut-${i}`;
                return (
                  <li key={i} className="cl-forslag-rad">
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) forslagKnapper.current.set(i, el);
                        else forslagKnapper.current.delete(i);
                      }}
                      className="knapp liten cl-forslag-knapp"
                      aria-describedby={hvorforId}
                      aria-expanded={type === "felt" ? undefined : utfoldet === i}
                      aria-controls={type === "felt" ? undefined : utId}
                      onClick={() => velgForslag(f, i)}
                    >
                      {f.knapp}
                    </button>
                    <span className="cl-hvorfor" id={hvorforId}>
                      {f.hvorfor}
                    </span>
                    {type === "felt" && venterErstatt === i && (
                      <div className="cl-erstatt" role="group" aria-labelledby={`${grunnId}-erstatt-${i}`}>
                        <span id={`${grunnId}-erstatt-${i}`}>{tekst("erstattSporsmal")}</span>
                        <span className="cl-erstatt-knapper">
                          <button type="button" className="knapp liten" onClick={() => leggInn(f)}>
                            {tekst("erstatt")}
                          </button>
                          <button
                            ref={avbrytKnapp}
                            type="button"
                            className="knapp tekst liten"
                            onClick={() => {
                              settVenterErstatt(null);
                              forslagKnapper.current.get(i)?.focus({ preventScroll: true });
                            }}
                          >
                            {tekst("avbryt")}
                          </button>
                        </span>
                      </div>
                    )}
                    {type !== "felt" && utfoldet === i && (
                      <div className="cl-utfoldet" id={utId}>
                        {f.gjor && <p className="cl-gjor-tekst">{f.gjor}</p>}
                        {type === "kopier" && f.oppdrag && (
                          <>
                            <blockquote className="cl-oppdrag">{f.oppdrag}</blockquote>
                            <span className="cl-utfoldet-knapper">
                              <KopierKnapp tekst={f.oppdrag} etikett={tekst("kopier")} />
                              {f.lenke === "planlagt" && (
                                <a className="knapp lenke liten" href="#/planlagt/ny">
                                  {tekst("apnePlanlagt")}
                                </a>
                              )}
                            </span>
                          </>
                        )}
                        {type === "steg" && f.lenke === "planlagt" && (
                          <a className="knapp lenke liten" href="#/planlagt">
                            {tekst("apnePlanlagt")}
                          </a>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>,
      )}

      {visning.refleksjon.length > 0 &&
        seksjon(
          "tenk",
          tekst("tenkOver"),
          <ul className="cl-liste">
            {visning.refleksjon.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>,
        )}

      {seksjon(
        "filer",
        tekst("filene"),
        <>
          <div className="cl-filer">
            {visning.filer.length > 0 && (
              <ul className="cl-filliste">
                {visning.filer.map((navn) => (
                  <Filbrikke key={navn} navn={navn} etterVis={() => smal && lukk(false)} />
                ))}
              </ul>
            )}
            <button type="button" className="knapp lenke liten" aria-busy={apner || undefined} onClick={() => void apneMappe()}>
              {tekst("apneMappen")}
            </button>
          </div>
          {apneFeil && (
            <p className="cl-feil" role="alert">
              {apneFeil}
            </p>
          )}
        </>,
      )}

      <a className="knapp lenke liten cl-tilbake" href={modulAdresse(svar.kurscase.modul, kurscase.id, kurscase.del)}>
        {tekst("tilbakeTilModul", { n: modulNr ?? "" })}
        <IkonHoyre str={14} />
      </a>
    </>
  );

  return (
    <div className={`cl${apen ? " apen" : ""}`} ref={rot} role="region" aria-label={region}>
      <div className="skjult-tekst" aria-live="polite">
        {melding}
      </div>
      <div className="cl-linje">
        <span className="cl-navn" title={etikett}>
          <IkonKurs str={15} />
          <span>{etikett}</span>
        </span>
        {klar && (
          <button
            ref={knapp}
            type="button"
            className={`knapp tekst liten cl-neste${apen ? " aktiv" : ""}`}
            aria-label={tekst("nesteSteg")}
            title={tekst("nesteSteg")}
            aria-expanded={apen}
            aria-controls={panelId}
            onClick={() => (apen ? lukk(true) : apne())}
          >
            {!sett && <i className="cl-prikk" aria-hidden="true" />}
            <span className="cl-neste-tekst">{tekst("nesteSteg")}</span>
            <IkonPil2 str={16} className={`ikon cl-pil${apen ? "" : " opp"}`} />
          </button>
        )}
      </div>

      {apen && smal && <div className="cl-bakgrunn" aria-hidden="true" onClick={() => lukk(true)} />}
      <div
        ref={panel}
        id={panelId}
        className={`cl-panel${smal ? " ark" : ""}`}
        hidden={!apen}
        role={smal && apen ? "dialog" : undefined}
        aria-modal={smal && apen ? true : undefined}
        aria-label={smal && apen ? region : undefined}
        tabIndex={-1}
        onKeyDown={fangTab}
      >
        {apen && (
          <>
            {smal && (
              <div className="cl-ark-hode">
                <span className="cl-ark-tittel">{etikett}</span>
                <button type="button" className="knapp tekst liten" onClick={() => lukk(true)}>
                  {tekst("lukk")}
                </button>
              </div>
            )}
            {innhold}
          </>
        )}
      </div>

      {gjor && (
        <div className="cl-gjor" role="status">
          <IkonInfo str={15} />
          <span className="cl-gjor-linje">{gjor}</span>
          <button
            type="button"
            className="knapp tekst ikonknapp liten cl-gjor-lukk"
            aria-label={tekst("lukk")}
            title={tekst("lukk")}
            onClick={() => {
              settGjor(null);
              fokusFelt(false);
            }}
          >
            <IkonKryss str={14} />
          </button>
        </div>
      )}
    </div>
  );
}
