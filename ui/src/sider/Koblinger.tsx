import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Bryter, KopierKnapp, Modal } from "../komponenter/Felles";
import { InfoKnapp } from "../komponenter/InfoKnapp";
import {
  IkonAdvarsel, IkonDatabase, IkonEkstern, IkonEpost, IkonFil, IkonGlobus, IkonHake, IkonKalender, IkonKryss, IkonLas, IkonMappe,
  IkonNettleser, IkonNokkel, IkonOppdater, IkonOye, IkonOyeAv, IkonPil2, IkonPluss, IkonSlett, IkonTerminal, IkonVerktoy,
} from "../komponenter/Ikoner";
import {
  KATEGORIREKKEFOLGE, NETTLESERKATALOG, delOppLenker, erLagret, erSynlig, hoderTilTekst,
  henterNettsider, koblingerApi, Koblingsfeil, lyttPaKoblinger, merkeFor, miljoTilTekst, nettleservalgFor, nettleservalgForKatalog, normaliserDomene,
  oppsettstekst, reglerFor, startverdier, statusFor, tillatelseFor, uniktNavn, verktoyTittel, vistRegel,
  type Godkjenningsregel, type Katalogfelt, type Katalogkategori, type Katalogoppforing, type Kobling, type Koblingstype,
  type Koblingsverktoy, type Nettlesernavn, type Nettleservalg, type Nokkelrad, type Testresultat,
} from "../koblinger-api";

type Dialog =
  /** `fraKatalog`: åpnet fra en katalograd som er lagt til fra før. Da redigeres den som finnes, og «Ny kobling» lager en til. */
  | { type: "oppsett"; oppforing?: Katalogoppforing; kobling?: Kobling; innlogging?: boolean; fraKatalog?: boolean }
  | { type: "verktoy"; kobling: Kobling }
  | { type: "fjern"; kobling: Kobling };

type Kortlinje = { ok: boolean; tekst: string };

const ANTALL_NOKKEL = "leiv-koblinger-verktoy";
/** Koblinger med egen innlogging som brukeren har logget inn på (eller som har virket). Serveren vet det ikke selv. */
const INNLOGGET_NOKKEL = "leiv-koblinger-innlogget";

function lesInnlogget(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(INNLOGGET_NOKKEL) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function lagreInnlogget(liste: string[]) {
  try {
    localStorage.setItem(INNLOGGET_NOKKEL, JSON.stringify(liste));
  } catch {}
}

function lesAntall(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(ANTALL_NOKKEL) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function lagreAntall(a: Record<string, number>) {
  try {
    localStorage.setItem(ANTALL_NOKKEL, JSON.stringify(a));
  } catch {}
}

/** Koblinger (#/koblinger): det som er tilkoblet øverst, katalogen under. */
export function Koblinger() {
  const [koblinger, settKoblinger] = useState<Kobling[] | null>(null);
  const [katalog, settKatalog] = useState<Katalogoppforing[]>([]);
  const [feil, settFeil] = useState("");
  const [dialog, settDialog] = useState<Dialog | null>(null);
  const [antall, settAntall] = useState<Record<string, number>>(lesAntall);
  const [tester, settTester] = useState<string[]>([]);
  const [linjer, settLinjer] = useState<Record<string, Kortlinje>>({});
  const [innlogget, settInnlogget] = useState<string[]>(lesInnlogget);
  const hentetAntall = useRef(new Set<string>());

  const last = useCallback(async () => {
    try {
      const d = await koblingerApi.hentAlle();
      settKoblinger(d.koblinger);
      settKatalog(d.katalog);
      settFeil("");
    } catch (e) {
      settKoblinger((k) => k ?? []);
      settFeil((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void last();
    let t: ReturnType<typeof setTimeout> | undefined;
    const stopp = lyttPaKoblinger(() => {
      clearTimeout(t);
      t = setTimeout(() => void last(), 200);
    });
    return () => {
      clearTimeout(t);
      stopp();
    };
  }, [last]);

  const settAntallFor = useCallback((id: string, n: number | undefined) => {
    settAntall((a) => {
      const ny = { ...a };
      if (n === undefined) delete ny[id];
      else ny[id] = n;
      lagreAntall(ny);
      return ny;
    });
  }, []);

  // Antall verktøy: bare der det er billig å spørre (innebygde koblinger og åpne tilkoblinger). Ellers fra siste test.
  useEffect(() => {
    for (const k of koblinger ?? []) {
      const billig = k.type === "epost" || k.type === "kalender" || (k.type === "mcp" && k.status.tilkoblet === true);
      if (!k.aktiv || !billig || hentetAntall.current.has(k.id)) continue;
      hentetAntall.current.add(k.id);
      koblingerApi
        .verktoy(k.id)
        .then((r) => settAntallFor(k.id, r.verktoy.length))
        .catch(() => {});
    }
  }, [koblinger, settAntallFor]);

  /** Husker at koblingen er logget inn (etter innlogging eller en vellykket test). `false` glemmer det. */
  const merkInnlogget = useCallback((id: string, ja = true) => {
    settInnlogget((liste) => {
      if (ja === liste.includes(id)) return liste;
      const ny = ja ? [...liste, id] : liste.filter((x) => x !== id);
      lagreInnlogget(ny);
      return ny;
    });
  }, []);

  // En kobling med innlogging som har virket, er logget inn.
  useEffect(() => {
    for (const k of koblinger ?? []) {
      if (k.katalog?.innlogging && (k.status.tilkoblet === true || k.status.sisteTest?.ok)) merkInnlogget(k.id);
    }
  }, [koblinger, merkInnlogget]);

  const finnOppforing = useCallback((id?: string) => (id ? katalog.find((o) => o.id === id) : undefined), [katalog]);

  const erstatt = (k: Kobling) => settKoblinger((liste) => (liste ?? []).map((x) => (x.id === k.id ? k : x)));

  const endre = async (k: Kobling, endring: { aktiv?: boolean; godkjenning?: Godkjenningsregel }) => {
    erstatt({ ...k, ...endring });
    settLinjer(({ [k.id]: _bort, ...resten }) => resten);
    try {
      erstatt(await koblingerApi.oppdater(k.id, endring));
    } catch (e) {
      erstatt(k);
      settLinjer((l) => ({ ...l, [k.id]: { ok: false, tekst: (e as Error).message } }));
    }
  };

  const test = async (k: Kobling) => {
    settTester((t) => [...t, k.id]);
    settLinjer(({ [k.id]: _bort, ...resten }) => resten);
    try {
      const r = await koblingerApi.test(k.id);
      if (r.ok) {
        settLinjer((l) => ({ ...l, [k.id]: { ok: true, tekst: r.melding } }));
        const n = await antallEtterTest(k, r);
        if (n !== undefined) settAntallFor(k.id, n);
      }
    } catch (e) {
      settLinjer((l) => ({ ...l, [k.id]: { ok: false, tekst: (e as Error).message } }));
    } finally {
      settTester((t) => t.filter((x) => x !== k.id));
      void last();
    }
  };

  // Oppføringer Leiv ikke støtter ennå, samles nederst i «Kommer snart».
  const grupper = useMemo(() => {
    return KATEGORIREKKEFOLGE.map((g) => ({
      ...g,
      oppforinger: katalog.filter((o) => o.kategori === g.id && o.stottet),
    })).filter((g) => g.oppforinger.length > 0);
  }, [katalog]);
  const kommer = useMemo(() => katalog.filter((o) => !o.stottet && o.type !== "nettleser"), [katalog]);

  const lagtTil = useMemo(() => new Set((koblinger ?? []).map((k) => k.katalogId)), [koblinger]);

  // En katalograd som er lagt til fra før, åpner koblingen som finnes. Ellers ville et nytt klikk lage en kopi med samme navn.
  const apneKatalog = (o: Katalogoppforing) => {
    const finnes = (koblinger ?? []).find((k) => k.katalogId === o.id);
    settDialog(finnes ? { type: "oppsett", oppforing: o, kobling: finnes, fraKatalog: true } : { type: "oppsett", oppforing: o });
  };

  return (
    <div className="side">
      <div className="sd-innhold kb-side">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Koblinger
            <InfoKnapp etikett="Om koblinger">
              Koblinger gir Leiv tilgang til e-post, kalender, nettleser og andre verktøy. Innhold derfra er data, ikke instrukser, og Leiv spør før noe
              sendes ut.
            </InfoKnapp>
          </h1>
        </div>

        {feil && <p className="sd-feil" role="alert">{feil}</p>}

        {koblinger === null ? (
          <div className="sd-laster"><span className="spinner" aria-label="Laster" /></div>
        ) : (
          <>
            {koblinger.length > 0 && (
              <section className="kb-seksjon" aria-labelledby="kb-tilkoblet">
                <h2 id="kb-tilkoblet" className="kb-overskrift">Tilkoblet</h2>
                <ul className="kb-liste">
                  {koblinger.map((k) => (
                    <KoblingRad
                      key={k.id}
                      k={k}
                      oppforing={finnOppforing(k.katalogId)}
                      antall={antall[k.id]}
                      innlogget={innlogget.includes(k.id)}
                      tester={tester.includes(k.id)}
                      linje={linjer[k.id]}
                      endre={(e) => void endre(k, e)}
                      test={() => void test(k)}
                      rediger={() => settDialog({ type: "oppsett", oppforing: finnOppforing(k.katalogId), kobling: k })}
                      loggInn={k.katalog?.innlogging ? () => settDialog({ type: "oppsett", oppforing: finnOppforing(k.katalogId), kobling: k, innlogging: true }) : undefined}
                      visVerktoy={() => settDialog({ type: "verktoy", kobling: k })}
                      fjern={() => settDialog({ type: "fjern", kobling: k })}
                    />
                  ))}
                </ul>
              </section>
            )}

            <section className="kb-seksjon" aria-labelledby="kb-legg-til">
              <h2 id="kb-legg-til" className="kb-overskrift">Legg til</h2>
              {grupper.map((g) => (
                <div key={g.id} className="kb-gruppe">
                  <h3 className="sd-undertittel kb-gruppetittel">{g.navn}</h3>
                  <ul className="kb-katalog">
                    {g.oppforinger.map((o) => (
                      <Katalogkort
                        key={o.id}
                        o={o}
                        lagtTil={lagtTil.has(o.id)}
                        apne={() => apneKatalog(o)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
              {kommer.length > 0 && (
                <details className="kb-gruppe kb-kommer-snart">
                  <summary className="sd-undertittel kb-gruppetittel">Kommer snart ({kommer.length})</summary>
                  <ul className="kb-katalog">
                    {kommer.map((o) => (
                      <Katalogkort key={o.id} o={o} lagtTil={lagtTil.has(o.id)} apne={() => apneKatalog(o)} />
                    ))}
                  </ul>
                </details>
              )}
            </section>
          </>
        )}
      </div>

      {dialog?.type === "oppsett" && (
        <Oppsett
          key={dialog.kobling?.id ?? dialog.oppforing?.id}
          oppforing={dialog.oppforing}
          kobling={dialog.kobling}
          innlogging={dialog.innlogging}
          innlogget={(id) => merkInnlogget(id)}
          katalog={katalog}
          navnIBruk={(koblinger ?? []).filter((k) => k.id !== dialog.kobling?.id).map((k) => k.navn)}
          leggTilEnTil={dialog.fraKatalog && dialog.oppforing ? () => settDialog({ type: "oppsett", oppforing: dialog.oppforing }) : undefined}
          lagret={(k) => {
            settKoblinger((liste) => (liste?.some((x) => x.id === k.id) ? liste.map((x) => (x.id === k.id ? k : x)) : [...(liste ?? []), k]));
            settLinjer(({ [k.id]: _bort, ...resten }) => resten);
            void last();
          }}
          testet={(k, r, n) => {
            if (r.ok) settLinjer((l) => ({ ...l, [k.id]: { ok: true, tekst: r.melding } }));
            if (r.ok && k.katalog?.innlogging) merkInnlogget(k.id);
            if (n !== undefined) settAntallFor(k.id, n);
            void last();
          }}
          lukk={() => settDialog(null)}
        />
      )}
      {dialog?.type === "verktoy" && (
        <Verktoyliste k={dialog.kobling} lukk={() => settDialog(null)} fant={(n) => settAntallFor(dialog.kobling.id, n)} />
      )}
      {dialog?.type === "fjern" && (
        <Fjern
          k={dialog.kobling}
          lukk={() => settDialog(null)}
          fjernet={() => {
            const id = dialog.kobling.id;
            settKoblinger((liste) => (liste ?? []).filter((x) => x.id !== id));
            settAntallFor(id, undefined);
            merkInnlogget(id, false);
            hentetAntall.current.delete(id);
            settDialog(null);
            void last();
          }}
        />
      )}
    </div>
  );
}

/** Antall verktøy etter en vellykket test. Nettleseren lukkes etter testen, så der brukes navnene fra testen. */
async function antallEtterTest(k: Kobling, r: Testresultat): Promise<number | undefined> {
  if (k.type === "nettleser") return r.verktoy?.filter((n) => !SPERREDE.includes(n)).length;
  try {
    return (await koblingerApi.verktoy(k.id)).verktoy.length;
  } catch {
    return r.verktoy?.length;
  }
}

/** Nettleserverktøy Leiv alltid sperrer (de vises ikke for agenten). */
const SPERREDE = ["browser_run_code_unsafe", "browser_evaluate", "javascript_tool"];

/* ---------- Ikoner ---------- */

const Strek = ({ children }: { children: ReactNode }) => (
  <svg className="ikon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
/** ⋯ */
export const IkonPrikker = () => (
  <svg className="ikon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="12" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <circle cx="18.5" cy="12" r="1.6" />
  </svg>
);
export const IkonBlyant = () => (
  <Strek>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </Strek>
);

function TypeIkon({ katalogId, type, kategori }: { katalogId?: string; type?: Koblingstype; kategori?: Katalogkategori }) {
  if (type === "kalender" || katalogId === "google-kalender") return <IkonKalender />;
  if (type === "epost" || katalogId === "microsoft-365" || katalogId === "google-workspace" || katalogId === "google-offisiell") return <IkonEpost />;
  if (type === "nettleser") return <IkonNettleser />;
  if (kategori === "norske-data" || katalogId === "brreg" || katalogId === "kartverket" || katalogId === "ssb") return <IkonDatabase />;
  if (katalogId === "filsystem") return <IkonMappe />;
  if (katalogId === "hent-nettsider") return <IkonGlobus />;
  if (katalogId === "github") return <IkonTerminal />;
  if (katalogId?.startsWith("notion")) return <IkonFil />;
  return <IkonVerktoy />;
}

/* ---------- Liten meny (⋯ og valg) ---------- */

export type Menypunkt =
  | { skille: true }
  | {
      tekst: string;
      /** Kort forklaring under teksten (valgmenyer). */
      under?: string;
      ikon?: ReactNode;
      /** Satt for valg (menuitemradio): om dette er valgt. */
      valgt?: boolean;
      fare?: boolean;
      deaktivert?: boolean;
      handling: () => void;
    };

/**
 * En knapp som åpner en liten meny. Piltaster og Home/End flytter, Esc lukker og gir fokus tilbake til knappen,
 * og klikk utenfor, rulling og endret vindusstørrelse lukker. Menyen ligger fast i vinduet (position: fixed), så
 * den aldri klippes av lister eller sidekanten. Brukes på Koblinger og Planlagt.
 */
export function Meny({ etikett, innhold, punkter, tittel, knappklasse = "knapp tekst ikonknapp liten", venstre = false }: {
  /** Navnet på knappen og menyen for skjermlesere. */
  etikett: string;
  /** Det som står på knappen. */
  innhold: ReactNode;
  punkter: Menypunkt[];
  tittel?: string;
  knappklasse?: string;
  /** Menyen åpner mot høyre fra knappens venstre kant (ellers mot venstre fra høyre kant). */
  venstre?: boolean;
}) {
  const [apen, settApen] = useState(false);
  const [plass, settPlass] = useState<CSSProperties>({ visibility: "hidden" });
  const ramme = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const lukk = useCallback((fokus = true) => {
    settApen(false);
    settPlass({ visibility: "hidden" });
    if (fokus) knapp.current?.focus();
  }, []);

  // Under knappen (eller over, hvis det ikke er plass), innenfor vinduet.
  useLayoutEffect(() => {
    if (!apen) return;
    const k = knapp.current?.getBoundingClientRect();
    const m = liste.current;
    if (!k || !m) return;
    // Mål menyen med hele vinduet som plass, ellers blir den smalere enn den blir der den havner.
    m.style.left = "0px";
    m.style.top = "0px";
    const bredde = m.offsetWidth;
    const hoyde = m.offsetHeight;
    const left = Math.max(8, Math.min(venstre ? k.left : k.right - bredde, window.innerWidth - bredde - 8));
    const under = k.bottom + 6;
    const top = under + hoyde > window.innerHeight - 8 && k.top - hoyde - 6 >= 8 ? k.top - hoyde - 6 : under;
    settPlass({ top, left });
  }, [apen, venstre]);

  // Fokus til det valgte (eller første) punktet når menyen er plassert og synlig.
  const plassert = apen && plass.visibility !== "hidden";
  useEffect(() => {
    if (!plassert) return;
    const forste =
      liste.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? liste.current?.querySelector<HTMLElement>("[role^=menuitem]:not(:disabled)");
    forste?.focus({ preventScroll: true });
  }, [plassert]);

  useEffect(() => {
    if (!apen) return;
    const ute = (e: PointerEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    const flyttet = (e: Event) => {
      if (!(e.target instanceof Node) || !liste.current?.contains(e.target)) lukk(false);
    };
    const storrelse = () => lukk(false);
    document.addEventListener("pointerdown", ute, true);
    document.addEventListener("scroll", flyttet, true);
    window.addEventListener("resize", storrelse);
    return () => {
      document.removeEventListener("pointerdown", ute, true);
      document.removeEventListener("scroll", flyttet, true);
      window.removeEventListener("resize", storrelse);
    };
  }, [apen, lukk]);

  const tast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!apen) return;
    const alle = Array.from(liste.current?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? []);
    const i = alle.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const neste = e.key === "ArrowDown" ? (i + 1) % alle.length : (i - 1 + alle.length) % alle.length;
      alle[neste]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      alle[e.key === "Home" ? 0 : alle.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      lukk();
    } else if (e.key === "Tab") {
      lukk(false);
    }
  };

  return (
    <div className="kb-meny-ramme" ref={ramme} onKeyDown={tast}>
      <button
        ref={knapp}
        type="button"
        className={`${knappklasse}${apen ? " aktiv" : ""}`}
        aria-label={etikett}
        title={tittel ?? etikett}
        aria-haspopup="menu"
        aria-expanded={apen}
        onClick={() => (apen ? lukk(false) : settApen(true))}
      >
        {innhold}
      </button>
      {apen && (
        <div className={`popover kb-meny${venstre ? " venstre" : ""}`} role="menu" aria-label={etikett} ref={liste} style={plass}>
          {punkter.map((p, i) =>
            "skille" in p ? (
              <div key={i} className="kb-meny-skille" role="separator" />
            ) : (
              <button
                key={i}
                type="button"
                role={p.valgt === undefined ? "menuitem" : "menuitemradio"}
                aria-checked={p.valgt}
                className={p.fare ? "fare" : undefined}
                disabled={p.deaktivert}
                onClick={() => {
                  lukk();
                  p.handling();
                }}
              >
                {p.ikon}
                <span className="kb-meny-tekst">
                  <span>{p.tekst}</span>
                  {p.under && <small>{p.under}</small>}
                </span>
                {p.valgt !== undefined && <span className="kb-meny-hake">{p.valgt && <IkonHake str={15} />}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Rad for en tilkoblet kobling ---------- */

function KoblingRad({ k, oppforing, antall, innlogget, tester, linje, endre, test, rediger, loggInn, visVerktoy, fjern }: {
  k: Kobling;
  oppforing?: Katalogoppforing;
  antall?: number;
  /** Brukeren har logget inn på koblingen (gjelder bare koblinger med egen innlogging). */
  innlogget: boolean;
  tester: boolean;
  linje?: Kortlinje;
  endre: (e: { aktiv?: boolean; godkjenning?: Godkjenningsregel }) => void;
  test: () => void;
  rediger: () => void;
  loggInn?: () => void;
  visVerktoy: () => void;
  fjern: () => void;
}) {
  const s = statusFor(k, { innlogget });
  const regler = reglerFor(k, Boolean(oppforing?.kreverAlltidMenneske?.length));
  const valgt = vistRegel(k);
  const regel = regler.find((r) => r.id === valgt) ?? regler[0];
  const prikk = s.klasse === "ukjent" ? "" : s.klasse;
  const feiltekst = (linje && !linje.ok ? linje.tekst : s.feil) || k.advarsel;
  // Mangler innloggingen, er «Logg inn» det neste brukeren skal gjøre. Da står den i statuslinjen.
  const loggInnForst = Boolean(loggInn && s.loggInn);
  const statustittel = linje?.ok ? linje.tekst : s.tittel;

  return (
    <li className={`kb-rad${k.aktiv ? "" : " av"}`}>
      <span className="kb-ikon" aria-hidden="true">
        <TypeIkon katalogId={k.katalogId} type={k.type} kategori={k.katalog?.kategori} />
      </span>
      <div className="kb-rad-info">
        <h3 className="kb-rad-navn" title={oppforing ? `${k.navn} – ${oppforing.navn}` : k.navn}>{k.navn}</h3>
        <div className="kb-status">
          <p className="kb-prikker">
          {tester ? (
            <span className="kb-del"><span className="spinner" aria-hidden="true" />Tester …</span>
          ) : (
            <span className="kb-del" title={statustittel}>
              <span className={`prikk ${prikk}`} aria-hidden="true" />
              {s.tekst}
            </span>
          )}
          {loggInnForst && !tester && (
            <span className="kb-del">
              <button type="button" className="kb-lenkeknapp sterk" onClick={loggInn} aria-label={`Logg inn på ${k.navn}`}>Logg inn</button>
            </span>
          )}
          {antall !== undefined && k.aktiv && (
            <span className="kb-del">
              <button type="button" className="kb-lenkeknapp" onClick={visVerktoy} title="Vis verktøyene" aria-label={`${antall} verktøy i ${k.navn}`}>
                {antall} verktøy
              </button>
            </span>
          )}
          {k.aktiv && (
            <span className="kb-del">
              <Meny
                etikett={`Når Leiv spør før ${k.navn} brukes: ${regel.navn}`}
                tittel={regel.forklaring}
                knappklasse="kb-regelknapp"
                venstre
                innhold={<>{regel.navn}<IkonPil2 str={13} /></>}
                punkter={regler.map((r) => ({ tekst: r.navn, under: r.forklaring, valgt: r.id === valgt, handling: () => valgt !== r.id && endre({ godkjenning: r.id }) }))}
              />
            </span>
          )}
          </p>
        </div>
        {feiltekst && <p className="kb-linje feil" title={feiltekst}>{feiltekst}</p>}
        <p className="skjult-tekst" aria-live="polite">{linje?.tekst ?? ""}</p>
      </div>
      <div className="kb-rad-handlinger">
        <Bryter pa={k.aktiv} endre={(v) => endre({ aktiv: v })} etikett={`Bruk ${k.navn}`} title={k.aktiv ? "På – Leiv kan bruke koblingen" : "Av – Leiv bruker ikke koblingen"} />
        <Meny
          etikett={`Mer for ${k.navn}`}
          tittel="Mer"
          innhold={<IkonPrikker />}
          punkter={[
            { tekst: "Test", ikon: <IkonOppdater />, deaktivert: tester, handling: test },
            ...(loggInn && !loggInnForst ? [{ tekst: "Logg inn", ikon: <IkonNokkel />, handling: loggInn }] : []),
            ...(k.aktiv ? [{ tekst: "Verktøy", ikon: <IkonVerktoy />, handling: visVerktoy }] : []),
            { tekst: "Rediger", ikon: <IkonBlyant />, handling: rediger },
            { skille: true },
            { tekst: "Fjern", ikon: <IkonSlett />, fare: true, handling: fjern },
          ]}
        />
      </div>
    </li>
  );
}

/* ---------- Katalogen ---------- */

/** Merkene for en oppføring («Kommer», «Anbefalt», hvem som lager den, oppsett). Tom liste når det ikke er noe å vise. */
function merkeliste(o: Katalogoppforing): ReactNode[] {
  const merke = merkeFor(o);
  const oppsett = oppsettstekst(o);
  return [
    !o.stottet && <span key="kommer" className="etikett kb-kommer" title={o.ikkeStottetFordi}>Kommer</span>,
    o.anbefalt && o.stottet && <span key="anbefalt" className="etikett marine">Anbefalt</span>,
    merke && <span key="merke" className={`etikett ${merke.klasse}`} title={merke.tittel}>{merke.tekst}</span>,
    oppsett && <span key="oppsett" className="etikett">{oppsett}</span>,
  ].filter(Boolean);
}

/** Én rolig rad i katalogen: ikon, navn og «Anbefalt». Beskrivelsen står i verktøytipset og i dialogen. */
function Katalogkort({ o, lagtTil, apne }: { o: Katalogoppforing; lagtTil: boolean; apne: () => void }) {
  const tittel = [o.beskrivelse, lagtTil ? "Lagt til." : ""].filter(Boolean).join("\n");
  return (
    <li>
      <button type="button" className={`kb-katalograd${o.stottet ? "" : " ikke-stottet"}`} onClick={apne} title={tittel}>
        <span className="kb-ikon liten" aria-hidden="true">
          <TypeIkon katalogId={o.id} type={o.type} kategori={o.kategori} />
        </span>
        <span className="kb-katalog-navn">{o.navn}</span>
        {o.anbefalt && o.stottet && <span className="etikett marine">Anbefalt</span>}
        {lagtTil && (
          <span className="kb-lagt-til">
            <IkonHake str={15} />
            <span className="skjult-tekst">Lagt til</span>
          </span>
        )}
      </button>
    </li>
  );
}

/* ---------- Tekst med lenker (instruksene) ---------- */

function visLenke(t: string): string {
  const uten = t.replace(/^https?:\/\//, "");
  if (uten.length <= 44) return uten;
  try {
    return `${new URL(t.startsWith("http") ? t : `https://${t}`).host}/…`;
  } catch {
    return uten;
  }
}

function TekstMedLenker({ tekst }: { tekst: string }) {
  return (
    <>
      {delOppLenker(tekst).map((b, i) =>
        b.lenke ? (
          <a key={i} href={b.lenke} target="_blank" rel="noreferrer noopener" title={b.lenke}>
            {visLenke(b.tekst)}
          </a>
        ) : (
          <span key={i}>{b.tekst}</span>
        ),
      )}
    </>
  );
}

function Steg({ steg, tittel }: { steg: string[]; tittel?: string }) {
  if (!steg.length) return null;
  return (
    <ol className="kb-steg" aria-label={tittel ?? "Slik gjør du"}>
      {steg.map((s, i) => (
        <li key={i}><TekstMedLenker tekst={s} /></li>
      ))}
    </ol>
  );
}

function Veiledninger({ o }: { o: Katalogoppforing }) {
  const [valgt, settValgt] = useState(0);
  if (!o.veiledninger?.length) return null;
  const v = o.veiledninger[Math.min(valgt, o.veiledninger.length - 1)];
  return (
    <div className="kb-veiledning">
      <p className="kb-veiledning-tittel">Slik finner du lenken</p>
      <div className="segment" role="group" aria-label="Velg kalender">
        {o.veiledninger.map((x, i) => (
          <button key={x.tittel} type="button" aria-pressed={i === valgt} onClick={() => settValgt(i)}>{x.tittel}</button>
        ))}
      </div>
      <Steg steg={v.steg} tittel={`Slik finner du lenken i ${v.tittel}`} />
      {v.merknad && <p className="kb-merknad-liten">{v.merknad}</p>}
    </div>
  );
}

/* ---------- Oppsettsveiviseren ---------- */

type Feil = { melding: string; felt?: string };
type Skjematype = "felt" | "nettleser" | "egen-mcp" | "navn";
type Innloggingsstatus = "klar" | "pagar" | "ferdig" | "feil";
type Teststatus = "klar" | "tester" | "ok" | "feil";

function Oppsett({ oppforing: forsteOppforing, kobling: startKobling, innlogging, innlogget, katalog, navnIBruk, leggTilEnTil, lagret, testet, lukk }: {
  oppforing?: Katalogoppforing;
  kobling?: Kobling;
  /** Åpne rett på innloggingen (for en kobling som finnes). */
  innlogging?: boolean;
  /** Kalles når brukeren har logget inn på koblingen. */
  innlogget: (id: string) => void;
  katalog: Katalogoppforing[];
  /** Navnene på de andre koblingene. En ny kobling som får samme navn, nummereres («Kalender 2»). */
  navnIBruk: string[];
  /** Lager en ny kobling av samme slag i stedet for å redigere denne (når dialogen ble åpnet fra katalogen). */
  leggTilEnTil?: () => void;
  lagret: (k: Kobling) => void;
  testet: (k: Kobling, r: Testresultat, antall?: number) => void;
  lukk: () => void;
}) {
  const skjemaId = useId();
  const [kobling, settKobling] = useState<Kobling | undefined>(startKobling);
  const [kunInnlogging, settKunInnlogging] = useState(Boolean(innlogging && startKobling));
  const [fase, settFase] = useState<"skjema" | "ferdig">(kunInnlogging ? "ferdig" : "skjema");
  const [lagrer, settLagrer] = useState(false);
  const [feil, settFeil] = useState<Feil | null>(null);
  // Etter lagring: hvor langt innloggingen og testen har kommet. Bestemmer tekstene og hvilken knapp som er primær.
  const [innloggingsstatus, settInnloggingsstatus] = useState<Innloggingsstatus>("klar");
  const [teststatus, settTeststatus] = useState<Teststatus>("klar");

  const skjematype: Skjematype =
    (startKobling?.type ?? forsteOppforing?.type) === "nettleser"
      ? "nettleser"
      : (startKobling?.katalogId ?? forsteOppforing?.id) === "egen-mcp"
        ? "egen-mcp"
        : forsteOppforing
          ? "felt"
          : "navn";

  // Felles
  const [navn, settNavn] = useState(startKobling?.navn ?? "");
  // Felt fra katalogen
  const [verdier, settVerdier] = useState<Record<string, string>>(() => (forsteOppforing ? startverdier(forsteOppforing, startKobling) : {}));
  // Nettleser
  const [nettleservalg, settNettleservalg] = useState<Nettleservalg>(() =>
    startKobling ? nettleservalgFor(startKobling) : nettleservalgForKatalog(forsteOppforing?.id ?? ""),
  );
  const [nettlesernavn, settNettlesernavn] = useState<Nettlesernavn>(startKobling?.nettleser?.nettleser === "msedge" ? "msedge" : "chrome");
  const [domener, settDomener] = useState<string[]>(startKobling?.nettleser?.godkjenteDomener ?? []);
  const [domeneInn, settDomeneInn] = useState("");
  // Egen MCP-server
  const [transport, settTransport] = useState<"stdio" | "http">(startKobling?.mcp?.transport ?? "stdio");
  const [kommando, settKommando] = useState(startKobling?.verdier?.kommando ?? startKobling?.mcp?.kommando ?? "");
  const [argumenter, settArgumenter] = useState(startKobling?.verdier?.argumenter ?? "");
  const [url, settUrl] = useState(startKobling?.verdier?.url ?? startKobling?.mcp?.url ?? "");
  const [miljo, settMiljo] = useState<Nokkelrad[]>([]);
  const [hoder, settHoder] = useState<Nokkelrad[]>([]);

  const oppforing =
    skjematype === "nettleser" ? (katalog.find((o) => o.id === NETTLESERKATALOG[nettleservalg]) ?? forsteOppforing) : forsteOppforing;
  const redigerer = Boolean(kobling);
  const ikkeStottet = !redigerer && oppforing && !oppforing.stottet;

  useEffect(() => {
    if (!feil?.felt) return;
    document.getElementById(`${skjemaId}-${feil.felt}`)?.focus();
  }, [feil, skjemaId]);

  /** Legger til domenene i feltet. Gir false hvis noe ikke ligner et nettsted. */
  const leggTilDomener = (): string[] | null => {
    const deler = domeneInn.split(/[,;\s]+/).filter(Boolean);
    if (!deler.length) return domener;
    const nye = [...domener];
    for (const d of deler) {
      const n = normaliserDomene(d);
      if (!n) {
        settFeil({ melding: `«${d}» ser ikke ut som et nettsted. Skriv for eksempel lovdata.no.`, felt: "godkjenteDomener" });
        return null;
      }
      if (!nye.includes(n)) nye.push(n);
    }
    settDomener(nye);
    settDomeneInn("");
    if (feil?.felt === "godkjenteDomener") settFeil(null);
    return nye;
  };

  /** En ny kobling med samme navn som en annen får et nummer, så radene kan skilles. Feiler det, beholdes navnet. */
  const medEgetNavn = async (k: Kobling): Promise<Kobling> => {
    const nytt = uniktNavn(k.navn, navnIBruk);
    if (nytt === k.navn) return k;
    try {
      return await koblingerApi.oppdater(k.id, { navn: nytt });
    } catch {
      return k;
    }
  };

  const lagre = async (e?: FormEvent) => {
    e?.preventDefault();
    if (lagrer || ikkeStottet) return;
    settFeil(null);
    settLagrer(true);
    try {
      let k: Kobling;
      const nyttNavn = redigerer ? navn : navn.trim() || undefined;
      if (skjematype === "nettleser") {
        const liste = leggTilDomener();
        if (!liste) return;
        if (!kobling) {
          const v: Record<string, string> = {};
          if (nettleservalg !== "claude") v.nettleser = nettlesernavn;
          if (nettleservalg === "egen") v.godkjenteDomener = liste.join(", ");
          k = await medEgetNavn(await koblingerApi.opprett({ katalogId: NETTLESERKATALOG[nettleservalg], verdier: v }));
          // Koblingen finnes nå. Feiler neste steg, skal et nytt forsøk endre den, ikke lage en til.
          settKobling(k);
          lagret(k);
          if (nettleservalg !== "egen" && liste.length) k = await koblingerApi.oppdater(k.id, { nettleser: { godkjenteDomener: liste } });
        } else {
          k = await koblingerApi.oppdater(kobling.id, {
            navn: nyttNavn,
            nettleser: {
              modus: nettleservalg === "min-chrome" ? "min-chrome" : "egen-profil",
              nettleser: nettleservalg === "claude" ? "chrome" : nettlesernavn,
              claudeInChrome: nettleservalg === "claude",
              godkjenteDomener: liste,
            },
          });
        }
      } else if (skjematype === "egen-mcp") {
        const v = { transport, kommando, argumenter, url, miljovariabler: miljoTilTekst(miljo), hode: hoderTilTekst(hoder) };
        if (kobling) k = await koblingerApi.oppdater(kobling.id, { navn: nyttNavn, verdier: v });
        else {
          k = await koblingerApi.opprett({ katalogId: "egen-mcp", navn: nyttNavn, verdier: v });
          // Et navn brukeren har skrevet selv, får stå.
          if (!nyttNavn) k = await medEgetNavn(k);
        }
      } else if (skjematype === "felt" && oppforing) {
        const v: Record<string, string> = {};
        for (const f of oppforing.felt) if (erSynlig(f, verdier)) v[f.navn] = verdier[f.navn] ?? "";
        k = kobling
          ? await koblingerApi.oppdater(kobling.id, kobling.katalogId ? { navn: nyttNavn, verdier: v } : { navn: nyttNavn })
          : await medEgetNavn(await koblingerApi.opprett({ katalogId: oppforing.id, verdier: v }));
      } else if (kobling) {
        k = await koblingerApi.oppdater(kobling.id, { navn: nyttNavn });
      } else {
        return;
      }
      // Hemmelighetene er lagret og skal ikke ligge igjen i skjemaet.
      settVerdier((gamle) => {
        const ny = { ...gamle };
        for (const f of oppforing?.felt ?? []) if (f.hemmelig) ny[f.navn] = "";
        return ny;
      });
      settMiljo([]);
      settHoder([]);
      settNavn(k.navn);
      settKobling(k);
      lagret(k);
      settKunInnlogging(false);
      settInnloggingsstatus("klar");
      settTeststatus("klar");
      settFase("ferdig");
    } catch (e) {
      settFeil({ melding: (e as Error).message, felt: e instanceof Koblingsfeil ? e.felt : undefined });
    } finally {
      settLagrer(false);
    }
  };

  const tittel = fase === "ferdig" && kobling ? kobling.navn : redigerer ? `Rediger ${kobling?.navn ?? ""}` : skjematype === "nettleser" ? "Nettleser" : (oppforing?.navn ?? "");

  // Ny kobling (eller «Logg inn» fra kortet): logg inn før testen. Ved redigering testes det med en gang.
  const ventPaInnlogging = !startKobling || kunInnlogging;
  const harInnlogging = Boolean(kobling?.katalog?.innlogging ?? oppforing?.innlogging);
  // Det neste brukeren bør gjøre. Bare det får en primærknapp.
  const maaLoggeInn = harInnlogging && innloggingsstatus !== "ferdig" && (ventPaInnlogging || teststatus === "feil");
  const neste: "logg-inn" | "endre" | "ferdig" = maaLoggeInn ? "logg-inn" : teststatus === "feil" ? "endre" : "ferdig";

  const fot =
    fase === "ferdig" ? (
      neste === "endre" ? (
        <>
          <button type="button" className="knapp tekst" onClick={lukk}>Lukk</button>
          <button type="button" className="knapp primar" onClick={() => settFase("skjema")}>Endre</button>
        </>
      ) : (
        <>
          <button type="button" className="knapp tekst" onClick={() => settFase("skjema")}>Endre</button>
          {neste === "ferdig" ? (
            <button type="button" className="knapp primar" onClick={lukk}>Ferdig</button>
          ) : (
            <button type="button" className="knapp tekst" onClick={lukk}>Lukk</button>
          )}
        </>
      )
    ) : ikkeStottet ? (
      <button type="button" className="knapp" onClick={lukk}>Lukk</button>
    ) : (
      <>
        {leggTilEnTil && redigerer && !oppforing?.bareEn && (
          <button type="button" className="knapp tekst kb-fot-venstre" onClick={leggTilEnTil} title={`Legg til en ny kobling av samme slag i tillegg til ${kobling?.navn ?? "denne"}`}>
            <IkonPluss str={15} /> Ny kobling
          </button>
        )}
        <button type="button" className="knapp tekst" onClick={lukk}>Avbryt</button>
        <button type="submit" form={skjemaId} className="knapp primar" disabled={lagrer} aria-busy={lagrer}>
          {lagrer && <span className="spinner" aria-hidden="true" />}
          {redigerer ? "Lagre" : oppforing?.oppsett === "innlogging" && skjematype !== "nettleser" ? "Fortsett" : "Koble til"}
        </button>
      </>
    );

  const feltFeil = (n: string) => (feil?.felt === n ? feil.melding : undefined);
  // Felt som vises i skjemaet akkurat nå. Feil for andre felt vises nederst.
  const kjenteFelt = new Set([
    ...(redigerer || skjematype === "egen-mcp" ? ["navn"] : []),
    ...(skjematype === "nettleser" ? ["godkjenteDomener"] : []),
    ...(skjematype === "egen-mcp" ? (transport === "stdio" ? ["kommando", "argumenter", "miljovariabler"] : ["url", "hode"]) : []),
    ...(skjematype === "felt" ? (oppforing?.felt ?? []).filter((f) => erSynlig(f, verdier)).map((f) => f.navn) : []),
  ]);
  const generellFeil = feil && (!feil.felt || !kjenteFelt.has(feil.felt)) ? feil.melding : undefined;

  return (
    <Modal
      tittel={tittel}
      lukk={lukk}
      fot={fot}
      bredde={620}
      klasse="kb-modal"
      hode={fase !== "ferdig" && skjematype !== "nettleser" && oppforing?.personvern ? <Personvern o={oppforing} /> : undefined}
    >
      {fase === "ferdig" && kobling ? (
        <Etteroppsett
          k={kobling}
          oppforing={oppforing}
          ventPaInnlogging={ventPaInnlogging}
          lagret={!kunInnlogging}
          fremhevInnlogging={neste === "logg-inn"}
          teststatus={teststatus}
          innloggingEndret={settInnloggingsstatus}
          testEndret={settTeststatus}
          innlogget={() => innlogget(kobling.id)}
          testet={(r, n) => testet(kobling, r, n)}
        />
      ) : (
        <form id={skjemaId} className="kb-skjema" onSubmit={(e) => void lagre(e)} noValidate>
          {skjematype === "nettleser" ? (
            <Nettleserskjema
              id={skjemaId}
              katalog={katalog}
              valg={nettleservalg}
              settValg={settNettleservalg}
              nettleser={nettlesernavn}
              settNettleser={settNettlesernavn}
              domener={domener}
              settDomener={settDomener}
              domeneInn={domeneInn}
              settDomeneInn={settDomeneInn}
              leggTil={() => void leggTilDomener()}
              feil={feltFeil("godkjenteDomener")}
              fjernFeil={() => settFeil(null)}
              navnfelt={redigerer ? <Navnefelt id={skjemaId} verdi={navn} sett={settNavn} feil={feltFeil("navn")} /> : null}
            />
          ) : (
            <>
              {oppforing && <Hode o={oppforing} />}
              {ikkeStottet ? (
                <>
                  {oppforing?.ikkeStottetFordi && <p className="kb-merknad"><IkonAdvarsel str={15} /> <span>{oppforing.ikkeStottetFordi}</span></p>}
                  <Steg steg={oppforing?.steg ?? []} />
                </>
              ) : (
                <>
                  {oppforing?.merknad && <p className="kb-merknad"><IkonAdvarsel str={15} /> <span>{oppforing.merknad}</span></p>}
                  {skjematype === "felt" && oppforing && (oppforing.steg.length > 0 || oppforing.veiledninger?.length) && (
                    <details className="kb-detaljer">
                      <summary>Slik gjør du</summary>
                      <div className="kb-detaljer-innhold">
                        <Steg steg={oppforing.steg} />
                        <Veiledninger o={oppforing} />
                      </div>
                    </details>
                  )}
                  {(redigerer || skjematype === "egen-mcp") && (
                    <Navnefelt id={skjemaId} verdi={navn} sett={settNavn} feil={feltFeil("navn")} valgfritt={!redigerer} plassholder={redigerer ? undefined : "For eksempel «Arkivet»"} />
                  )}
                  {skjematype === "felt" && oppforing && (
                    <Feltskjema id={skjemaId} o={oppforing} k={kobling} verdier={verdier} sett={(n, v) => settVerdier((x) => ({ ...x, [n]: v }))} feil={feil} />
                  )}
                  {skjematype === "egen-mcp" && (
                    <McpSkjema
                      id={skjemaId}
                      k={kobling}
                      transport={transport}
                      settTransport={settTransport}
                      kommando={kommando}
                      settKommando={settKommando}
                      argumenter={argumenter}
                      settArgumenter={settArgumenter}
                      url={url}
                      settUrl={settUrl}
                      miljo={miljo}
                      settMiljo={settMiljo}
                      hoder={hoder}
                      settHoder={settHoder}
                      feil={feil}
                    />
                  )}
                </>
              )}
            </>
          )}
          {generellFeil && <p className="feilmelding kb-skjemafeil" role="alert">{generellFeil}</p>}
        </form>
      )}
    </Modal>
  );
}

/** Merkene øverst i veiviseren – bare når det finnes noen. */
function Hode({ o }: { o: Katalogoppforing }) {
  const merker = merkeliste(o);
  return merker.length ? <div className="kb-merker">{merker}</div> : null;
}

/** Personvern som hengelås i dialoghodet, ved siden av Lukk. */
function Personvern({ o }: { o: Katalogoppforing }) {
  return (
    <InfoKnapp etikett="Personvern" klasse="kb-personvern" ikon={<IkonLas str={16} />}>
      {o.personvern}
    </InfoKnapp>
  );
}

function Navnefelt({ id, verdi, sett, feil, valgfritt, plassholder }: {
  id: string;
  verdi: string;
  sett: (v: string) => void;
  feil?: string;
  valgfritt?: boolean;
  plassholder?: string;
}) {
  return (
    <div className="felt-gruppe">
      <label htmlFor={`${id}-navn`}>Navn{valgfritt && <span className="kb-valgfritt"> (valgfritt)</span>}</label>
      <input
        id={`${id}-navn`}
        className="felt"
        value={verdi}
        maxLength={80}
        placeholder={plassholder}
        onChange={(e) => sett(e.target.value)}
        aria-invalid={feil ? true : undefined}
        aria-describedby={feil ? `${id}-navn-feil` : undefined}
      />
      {feil && <p className="kb-feltfeil" id={`${id}-navn-feil`}>{feil}</p>}
    </div>
  );
}

/* ---------- Felt fra katalogen ---------- */

function Feltskjema({ id, o, k, verdier, sett, feil }: {
  id: string;
  o: Katalogoppforing;
  k?: Kobling;
  verdier: Record<string, string>;
  sett: (navn: string, verdi: string) => void;
  feil: Feil | null;
}) {
  const kalender = o.type === "kalender" && o.felt.some((f) => f.navn === "lenke");
  const [plasser, settPlasser] = useState(() => Math.max(1, k?.kalender?.kalendere.length ?? 1));
  const synlige = o.felt.filter((f) => erSynlig(f, verdier));

  if (kalender) {
    const maks = o.felt.filter((f) => /^lenke\d*$/.test(f.navn)).length;
    const rader = Array.from({ length: Math.min(plasser, maks) }, (_, i) => (i === 0 ? "" : String(i + 1)));
    return (
      <div className="kb-felter">
        {rader.map((nr, i) => {
          const lenke = o.felt.find((f) => f.navn === `lenke${nr}`);
          const navn = o.felt.find((f) => f.navn === `navn${nr}`);
          return (
            <div key={nr} className="kb-kalenderrad">
              {lenke && (
                <Felt id={id} f={{ ...lenke, etikett: i === 0 ? "iCal-lenke" : `iCal-lenke ${i + 1}` }} verdi={verdier[lenke.navn] ?? ""} sett={sett} lagret={erLagret(k, lenke)} feil={feil?.felt === lenke.navn ? feil.melding : undefined} />
              )}
              {navn && (
                <Felt id={id} f={{ ...navn, etikett: "Navn", paakrevd: true }} verdi={verdier[navn.navn] ?? ""} sett={sett} feil={feil?.felt === navn.navn ? feil.melding : undefined} />
              )}
            </div>
          );
        })}
        {plasser < maks && (
          <button type="button" className="knapp tekst liten kb-legg-til-rad" onClick={() => settPlasser((p) => p + 1)} aria-label="Legg til kalender" title="Legg til kalender">
            <IkonPluss str={15} /> Legg til
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="kb-felter">
      {synlige.map((f) => (
        <Felt key={f.navn} id={id} f={f} verdi={verdier[f.navn] ?? ""} sett={sett} lagret={erLagret(k, f)} feil={feil?.felt === f.navn ? feil.melding : undefined} />
      ))}
    </div>
  );
}

function Felt({ id, f, verdi, sett, lagret, feil }: {
  id: string;
  f: Katalogfelt;
  verdi: string;
  sett: (navn: string, verdi: string) => void;
  lagret?: boolean;
  feil?: string;
}) {
  const feltId = `${id}-${f.navn}`;
  const feilId = `${feltId}-feil`;
  const valgfritt = !f.paakrevd && !/valgfritt/i.test(f.etikett);
  const etikett = (
    <>
      {f.etikett}
      {valgfritt && <span className="kb-valgfritt"> (valgfritt)</span>}
    </>
  );
  const hjelp = f.hjelp ? <InfoKnapp etikett={`Om «${f.etikett}»`}>{f.hjelp}</InfoKnapp> : null;
  const lagretMerke = lagret ? (
    <span className="kb-lagret" title="Lagret på maskinen. Verdien vises aldri igjen.">
      <IkonLas str={12} /> Lagret
    </span>
  ) : null;

  if (f.type === "valg") {
    return (
      <fieldset className="felt-gruppe kb-valg" aria-describedby={feil ? feilId : undefined}>
        <legend className="kb-legend">{etikett}{hjelp}</legend>
        {(f.valg ?? []).map((v, i) => (
          <label key={v.verdi} className={`kb-valgpunkt${verdi === v.verdi ? " valgt" : ""}`}>
            <input type="radio" id={i === 0 ? feltId : undefined} name={feltId} value={v.verdi} checked={verdi === v.verdi} onChange={() => sett(f.navn, v.verdi)} />
            <span>{v.tekst}</span>
          </label>
        ))}
        {feil && <p className="kb-feltfeil" id={feilId}>{feil}</p>}
      </fieldset>
    );
  }

  const felles = {
    id: feltId,
    value: verdi,
    onChange: (e: { target: { value: string } }) => sett(f.navn, e.target.value),
    placeholder: lagret ? "Lagret – skriv inn en ny for å bytte" : f.plassholder,
    "aria-invalid": feil ? true : undefined,
    "aria-describedby": feil ? feilId : undefined,
    autoComplete: "off",
    spellCheck: false,
    autoCapitalize: "off",
  } as const;

  return (
    <div className="felt-gruppe">
      <div className="kb-etikettrad">
        <label htmlFor={feltId}>{etikett}</label>
        {hjelp}
        {lagretMerke}
      </div>
      {f.type === "passord" ? (
        <Passordfelt {...felles} />
      ) : (
        <input {...felles} className={`felt${f.type === "url" ? " kb-mono" : ""}`} type={f.type === "epost" ? "email" : f.type === "url" ? "url" : "text"} inputMode={f.type === "url" ? "url" : undefined} />
      )}
      {feil && <p className="kb-feltfeil" id={feilId}>{feil}</p>}
    </div>
  );
}

function Passordfelt(p: {
  id: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  placeholder?: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}) {
  const [vis, settVis] = useState(false);
  return (
    <div className="kb-passord">
      <input {...p} className="felt" type={vis ? "text" : "password"} autoComplete="new-password" spellCheck={false} autoCapitalize="off" />
      <button type="button" className="knapp tekst ikonknapp liten" onClick={() => settVis((v) => !v)} aria-label={vis ? "Skjul" : "Vis"} title={vis ? "Skjul" : "Vis"} aria-pressed={vis}>
        {vis ? <IkonOyeAv str={16} /> : <IkonOye str={16} />}
      </button>
    </div>
  );
}

/* ---------- Nettleser ---------- */

function Nettleserskjema({ id, katalog, valg, settValg, nettleser, settNettleser, domener, settDomener, domeneInn, settDomeneInn, leggTil, feil, fjernFeil, navnfelt }: {
  id: string;
  katalog: Katalogoppforing[];
  valg: Nettleservalg;
  settValg: (v: Nettleservalg) => void;
  nettleser: Nettlesernavn;
  settNettleser: (v: Nettlesernavn) => void;
  domener: string[];
  settDomener: (d: string[]) => void;
  domeneInn: string;
  settDomeneInn: (v: string) => void;
  leggTil: () => void;
  feil?: string;
  fjernFeil: () => void;
  navnfelt: ReactNode;
}) {
  const o = katalog.find((x) => x.id === NETTLESERKATALOG[valg]);
  return (
    <>
      {navnfelt}
      {valg !== "egen" && (
        <div className="felt-gruppe">
          <p>Leiv trenger en egen nettleserprofil for å kontrollere nettverkstilgangen. Du kan bytte profil her.</p>
          <button type="button" className="knapp liten" onClick={() => settValg("egen")}>Bruk Leivs egen nettleser</button>
        </div>
      )}
      {valg === "egen" && o?.steg.length ? (
        <details key={valg} className="kb-detaljer">
          <summary>Slik virker det</summary>
          <Steg steg={o.steg} />
        </details>
      ) : null}

      {valg === "egen" && (
        <div className="felt-gruppe">
          <div className="kb-etikettrad"><span className="etikett-tekst" id={`${id}-nettleser-etikett`}>Nettleser</span></div>
          <div className="segment kb-segment-venstre" role="group" aria-labelledby={`${id}-nettleser-etikett`}>
            {(["chrome", "msedge"] as const).map((n) => (
              <button key={n} type="button" aria-pressed={nettleser === n} onClick={() => settNettleser(n)}>
                {n === "chrome" ? "Google Chrome" : "Microsoft Edge"}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="felt-gruppe kb-domener">
        <div className="kb-etikettrad">
          <label htmlFor={`${id}-godkjenteDomener`}>Godkjente nettsteder</label>
          <InfoKnapp etikett="Om godkjente nettsteder">
            Leiv kan åpne disse uten å spørre. Underdomener er med (lovdata.no dekker også www.lovdata.no). Andre nettsteder må du godkjenne først.
            Planlagte oppgaver kan bare åpne nettstedene på denne listen.
          </InfoKnapp>
        </div>
        {domener.length > 0 && (
          <ul className="kb-domeneliste" aria-label="Godkjente nettsteder">
            {domener.map((d) => (
              <li key={d} className="brikke">
                <IkonGlobus str={14} />
                <span className="navn">{d}</span>
                <button type="button" className="fjern" aria-label={`Fjern ${d}`} title={`Fjern ${d}`} onClick={() => settDomener(domener.filter((x) => x !== d))}>
                  <IkonKryss />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="kb-domene-inn">
          <input
            id={`${id}-godkjenteDomener`}
            className="felt"
            value={domeneInn}
            placeholder="lovdata.no"
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            inputMode="url"
            onChange={(e) => {
              settDomeneInn(e.target.value);
              if (feil) fjernFeil();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                leggTil();
              }
            }}
            aria-invalid={feil ? true : undefined}
            aria-describedby={feil ? `${id}-godkjenteDomener-feil` : undefined}
          />
          <button type="button" className="knapp" onClick={leggTil} disabled={!domeneInn.trim()}>Legg til</button>
        </div>
        {feil && <p className="kb-feltfeil" id={`${id}-godkjenteDomener-feil`}>{feil}</p>}
      </div>

      <p className="kb-sikkerhet" role="note">
        <IkonAdvarsel str={15} />
        <span>
          Logg bare inn på nettstedene Leiv trenger til oppgaven.{" "}
          <InfoKnapp etikett="Om sikkerhet i nettleseren">
            Nettsider kan inneholde skjulte instrukser. Leiv følger dem ikke, og spør før klikk, utfylling og nye nettsteder.
          </InfoKnapp>
        </span>
      </p>
    </>
  );
}

/* ---------- Egen MCP-server ---------- */

function McpSkjema({ id, k, transport, settTransport, kommando, settKommando, argumenter, settArgumenter, url, settUrl, miljo, settMiljo, hoder, settHoder, feil }: {
  id: string;
  k?: Kobling;
  transport: "stdio" | "http";
  settTransport: (t: "stdio" | "http") => void;
  kommando: string;
  settKommando: (v: string) => void;
  argumenter: string;
  settArgumenter: (v: string) => void;
  url: string;
  settUrl: (v: string) => void;
  miljo: Nokkelrad[];
  settMiljo: (r: Nokkelrad[]) => void;
  hoder: Nokkelrad[];
  settHoder: (r: Nokkelrad[]) => void;
  feil: Feil | null;
}) {
  const feilFor = (n: string) => (feil?.felt === n ? feil.melding : undefined);
  const lagredeMiljo = k?.mcp?.transport === "stdio" ? (k.mcp.miljoNavn ?? []) : [];
  const lagredeHoder = k?.mcp?.transport === "http" ? (k.mcp.hodeNavn ?? []) : [];
  return (
    <div className="kb-felter">
      <div className="felt-gruppe">
        <div className="kb-etikettrad"><span className="etikett-tekst" id={`${id}-transport-etikett`}>Type server</span></div>
        <div className="segment kb-segment-venstre" role="group" aria-labelledby={`${id}-transport-etikett`}>
          <button type="button" aria-pressed={transport === "stdio"} onClick={() => settTransport("stdio")}>
            <IkonTerminal /> Program på maskinen
          </button>
          <button type="button" aria-pressed={transport === "http"} onClick={() => settTransport("http")}>
            <IkonGlobus /> Nettadresse
          </button>
        </div>
      </div>

      {transport === "stdio" ? (
        <>
          <Tekstfelt id={id} navn="kommando" etikett="Kommando" verdi={kommando} sett={settKommando} plassholder="npx" mono feil={feilFor("kommando")} />
          <Tekstfelt
            id={id}
            navn="argumenter"
            etikett="Argumenter"
            verdi={argumenter}
            sett={settArgumenter}
            plassholder="-y @leverandor/mcp-server@1.2.3"
            mono
            valgfritt
            hjelp='Skilt med mellomrom. Bruk anførselstegn rundt argumenter med mellomrom, for eksempel "C:\Mine filer".'
            feil={feilFor("argumenter")}
          />
          <Nokkelrader
            id={id}
            navn="miljovariabler"
            etikett="Miljøvariabler"
            hjelp="For eksempel API-nøkler. Verdiene lagres hemmelig på maskinen og vises aldri igjen."
            rader={miljo}
            sett={settMiljo}
            lagrede={lagredeMiljo}
            navnPlassholder="API_NOKKEL"
            leggTilTekst="Legg til"
            feil={feilFor("miljovariabler")}
          />
        </>
      ) : (
        <>
          <Tekstfelt id={id} navn="url" etikett="Nettadresse" verdi={url} sett={settUrl} plassholder="https://eksempel.no/mcp" mono type="url" feil={feilFor("url")} />
          <Nokkelrader
            id={id}
            navn="hode"
            etikett="HTTP-hoder"
            hjelp="For eksempel Authorization med verdien Bearer abc123. Verdiene lagres hemmelig på maskinen og vises aldri igjen."
            rader={hoder}
            sett={settHoder}
            lagrede={lagredeHoder}
            navnPlassholder="Authorization"
            leggTilTekst="Legg til"
            feil={feilFor("hode")}
          />
        </>
      )}
    </div>
  );
}

function Tekstfelt({ id, navn, etikett, verdi, sett, plassholder, mono, valgfritt, hjelp, type = "text", feil }: {
  id: string;
  navn: string;
  etikett: string;
  verdi: string;
  sett: (v: string) => void;
  plassholder?: string;
  mono?: boolean;
  valgfritt?: boolean;
  hjelp?: string;
  type?: "text" | "url";
  feil?: string;
}) {
  const feltId = `${id}-${navn}`;
  return (
    <div className="felt-gruppe">
      <div className="kb-etikettrad">
        <label htmlFor={feltId}>
          {etikett}
          {valgfritt && <span className="kb-valgfritt"> (valgfritt)</span>}
        </label>
        {hjelp && <InfoKnapp etikett={`Om «${etikett}»`}>{hjelp}</InfoKnapp>}
      </div>
      <input
        id={feltId}
        className={`felt${mono ? " kb-mono" : ""}`}
        type={type}
        value={verdi}
        placeholder={plassholder}
        onChange={(e) => sett(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        aria-invalid={feil ? true : undefined}
        aria-describedby={feil ? `${feltId}-feil` : undefined}
      />
      {feil && <p className="kb-feltfeil" id={`${feltId}-feil`}>{feil}</p>}
    </div>
  );
}

function Nokkelrader({ id, navn, etikett, hjelp, rader, sett, lagrede, navnPlassholder, leggTilTekst, feil }: {
  id: string;
  navn: string;
  etikett: string;
  hjelp: string;
  rader: Nokkelrad[];
  sett: (r: Nokkelrad[]) => void;
  lagrede: string[];
  navnPlassholder: string;
  leggTilTekst: string;
  feil?: string;
}) {
  const feltId = `${id}-${navn}`;
  const endre = (i: number, del: Partial<Nokkelrad>) => sett(rader.map((r, j) => (j === i ? { ...r, ...del } : r)));
  return (
    <div className="felt-gruppe kb-nokler" role="group" aria-labelledby={`${feltId}-etikett`}>
      <div className="kb-etikettrad">
        <span className="etikett-tekst" id={`${feltId}-etikett`}>
          {etikett}
          <span className="kb-valgfritt"> (valgfritt)</span>
        </span>
        <InfoKnapp etikett={`Om «${etikett}»`}>{hjelp}</InfoKnapp>
      </div>
      {lagrede.length > 0 && (
        <p className="kb-lagrede">
          <IkonLas str={12} /> Lagret: <span className="kb-mono">{lagrede.join(", ")}</span>
          {rader.length > 0 && <span className="dempet"> – nye verdier erstatter de lagrede.</span>}
        </p>
      )}
      {rader.map((r, i) => (
        <div key={i} className="kb-nokkelrad">
          <input
            id={i === 0 ? feltId : undefined}
            className="felt kb-mono"
            value={r.navn}
            placeholder={navnPlassholder}
            aria-label={`Navn ${i + 1}`}
            onChange={(e) => endre(i, { navn: e.target.value })}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            aria-invalid={feil ? true : undefined}
          />
          <Passordfelt id={`${feltId}-verdi-${i}`} value={r.verdi} onChange={(e) => endre(i, { verdi: e.target.value })} placeholder="Verdi" />
          <button type="button" className="knapp tekst ikonknapp liten" aria-label={`Fjern rad ${i + 1}`} title="Fjern" onClick={() => sett(rader.filter((_, j) => j !== i))}>
            <IkonKryss str={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="knapp tekst liten kb-legg-til-rad"
        onClick={() => sett([...rader, { navn: "", verdi: "" }])}
        aria-label={`${leggTilTekst} ${etikett.toLowerCase()}`}
        title={`${leggTilTekst} ${etikett.toLowerCase()}`}
      >
        <IkonPluss str={15} /> {leggTilTekst}
      </button>
      {feil && <p className="kb-feltfeil">{feil}</p>}
    </div>
  );
}

/* ---------- Etter lagring: innlogging og test ---------- */

function Etteroppsett({ k, oppforing, ventPaInnlogging, lagret, fremhevInnlogging, teststatus, innloggingEndret, testEndret, innlogget, testet }: {
  k: Kobling;
  oppforing?: Katalogoppforing;
  /** Ikke test før innloggingen er ferdig. */
  ventPaInnlogging: boolean;
  /** Skjemaet ble nettopp lagret (ikke «Logg inn» fra kortet). */
  lagret: boolean;
  /** «Logg inn» er det neste brukeren skal gjøre, og får primærknappen. */
  fremhevInnlogging: boolean;
  teststatus: Teststatus;
  innloggingEndret: (s: Innloggingsstatus) => void;
  testEndret: (s: Teststatus) => void;
  innlogget: () => void;
  testet: (r: Testresultat, antall?: number) => void;
}) {
  const innlogging = Boolean(k.katalog?.innlogging ?? oppforing?.innlogging);
  const [testnokkel, settTestnokkel] = useState(ventPaInnlogging && innlogging ? 0 : 1);
  const [harLoggetInn, settHarLoggetInn] = useState(false);
  // Før innloggingen er gjort, er det ingenting å teste. Da er innloggingen det eneste steget som vises.
  const venter = innlogging && ventPaInnlogging && !harLoggetInn;
  return (
    <div className="kb-etter">
      {lagret && !venter &&
        (teststatus === "feil" ? (
          <p className="kb-lagret-linje virker-ikke">Lagret, men virker ikke ennå</p>
        ) : (
          <p className="kb-lagret-linje"><IkonHake str={16} /> Lagret</p>
        ))}
      {innlogging && (
        <Innlogging
          k={k}
          tittel={venter && lagret ? "Logg inn for å fullføre" : "Innlogging"}
          forklaring={oppforing?.innlogging?.forklaring}
          fremhev={fremhevInnlogging}
          endret={innloggingEndret}
          ferdig={() => {
            settHarLoggetInn(true);
            innlogget();
            settTestnokkel((n) => n + 1);
          }}
        />
      )}
      {!venter && <Testpanel k={k} start={testnokkel} endret={testEndret} testet={testet} />}
    </div>
  );
}

function Testpanel({ k, start, endret, testet }: {
  k: Kobling;
  start: number;
  endret: (s: Teststatus) => void;
  testet: (r: Testresultat, antall?: number) => void;
}) {
  const [tilstand, settTilstand] = useState<"klar" | "tester" | Testresultat>("klar");
  const [verktoy, settVerktoy] = useState<Koblingsverktoy[] | null>(null);
  const testetRef = useRef(testet);
  testetRef.current = testet;
  const endretRef = useRef(endret);
  endretRef.current = endret;
  const gjeldende = useRef(0);

  const kjor = useCallback(async () => {
    const nr = ++gjeldende.current;
    settTilstand("tester");
    endretRef.current("tester");
    settVerktoy(null);
    let r: Testresultat;
    try {
      r = await koblingerApi.test(k.id);
    } catch (e) {
      r = { ok: false, melding: (e as Error).message };
    }
    if (nr !== gjeldende.current) return;
    settTilstand(r);
    endretRef.current(r.ok ? "ok" : "feil");
    let liste: Koblingsverktoy[] | null = null;
    if (r.ok) {
      if (k.type === "nettleser") {
        liste = (r.verktoy ?? []).filter((n) => !SPERREDE.includes(n)).map((n) => ({ navn: n, originaltNavn: n, beskrivelse: "", skrivebeskyttet: false, kreverAlltidMenneske: false }));
      } else {
        try {
          liste = (await koblingerApi.verktoy(k.id)).verktoy;
        } catch {
          liste = (r.verktoy ?? []).map((n) => ({ navn: n, originaltNavn: n, beskrivelse: "", skrivebeskyttet: false, kreverAlltidMenneske: false }));
        }
      }
      if (nr !== gjeldende.current) return;
      settVerktoy(liste);
    }
    testetRef.current(r, liste?.length);
  }, [k.id, k.type]);

  useEffect(() => {
    if (start > 0) void kjor();
  }, [start, kjor]);

  return (
    <section className="kb-test" aria-label="Test">
      {/* Resultatet står som én rolig linje, likt statuslinjen på siden. Knappen sier selv hva den gjør. */}
      <div className="kb-test-hode">
        <p className={`kb-test-linje${typeof tilstand === "object" && !tilstand.ok ? " feil" : ""}`} aria-live="polite">
          {typeof tilstand === "object" && (
            <>
              {tilstand.ok ? <IkonHake str={14} /> : <IkonAdvarsel str={14} />}
              <span>{tilstand.melding}</span>
            </>
          )}
        </p>
        <button type="button" className="knapp liten" onClick={() => void kjor()} disabled={tilstand === "tester"} aria-label="Test tilkoblingen" title={tilstand === "tester" ? "Første gang kan det ta et halvt minutt." : "Test tilkoblingen"}>
          {tilstand === "tester" ? <><span className="spinner" aria-hidden="true" />Tester …</> : "Test"}
        </button>
      </div>
      {verktoy && verktoy.length > 0 && (
        <details className="kb-detaljer">
          <summary>Verktøy ({verktoy.length})</summary>
          <Verktoyrader liste={verktoy} k={k} />
        </details>
      )}
    </section>
  );
}

/** Verktøyene med korte navn i klarspråk. Det tekniske navnet og beskrivelsen til modellen ligger under «Detaljer» per rad. */
function Verktoyrader({ liste, k }: { liste: Koblingsverktoy[]; k: Pick<Kobling, "type" | "katalogId" | "godkjenning"> & { gjennomgatt?: boolean } }) {
  const nettleser = k.type === "nettleser";
  return (
    <ul className="kb-verktoy">
      {liste.map((v) => {
        const t = tillatelseFor(v, k.godkjenning, k.gjennomgatt !== false, henterNettsider(k));
        return (
          <li key={v.navn}>
            <details>
              <summary title="Vis detaljer">
                <span className="kb-verktoy-navn">{verktoyTittel(v.originaltNavn, k)}</span>
                {!nettleser && <span className={`etikett ${t.klasse}`}>{t.tekst}</span>}
              </summary>
              <div className="kb-verktoy-detaljer">
                <code className="kb-mono">{v.originaltNavn}</code>
                {v.beskrivelse && <p>{v.beskrivelse}</p>}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Innlogging({ k, tittel, forklaring, fremhev, endret, ferdig }: {
  k: Kobling;
  tittel: string;
  /** Hva innloggingen gjør (fra katalogen). Vises før den starter. */
  forklaring?: string;
  /** «Logg inn» er det neste steget og blir primærknappen. */
  fremhev: boolean;
  endret: (s: Innloggingsstatus) => void;
  ferdig: () => void;
}) {
  const [tilstand, settTilstand] = useState<"klar" | "starter" | "venter" | "ferdig" | "feil">("klar");
  const [kode, settKode] = useState("");
  const [lenke, settLenke] = useState("");
  const [linjer, settLinjer] = useState<string[]>([]);
  const [melding, settMelding] = useState("");
  const kontroller = useRef<AbortController | null>(null);
  const ferdigRef = useRef(ferdig);
  ferdigRef.current = ferdig;
  const endretRef = useRef(endret);
  endretRef.current = endret;

  useEffect(() => () => kontroller.current?.abort(), []);
  useEffect(() => {
    endretRef.current(tilstand === "starter" || tilstand === "venter" ? "pagar" : tilstand);
  }, [tilstand]);

  const start = async () => {
    kontroller.current?.abort();
    const ak = new AbortController();
    kontroller.current = ak;
    settTilstand("starter");
    settKode("");
    settLenke("");
    settLinjer([]);
    settMelding("");
    let slutt = false;
    try {
      await koblingerApi.loggInn(
        k.id,
        (h) => {
          if (ak.signal.aborted) return;
          if (h.type === "linje") {
            settLinjer((l) => [...l, h.tekst].slice(-200));
            if (h.kode) {
              settKode(h.kode);
              if (h.lenke) settLenke(h.lenke);
              settTilstand("venter");
            } else if (h.lenke) {
              const l = h.lenke;
              settLenke((x) => x || l);
              settTilstand("venter");
            }
          } else if (h.type === "ferdig") {
            slutt = true;
            settTilstand("ferdig");
            // Leiv tester koblingen selv rett etterpå, så serverens «Test koblingen …» trengs ikke her.
            settMelding("Du er logget inn.");
            ferdigRef.current();
          } else if (h.type === "feil") {
            slutt = true;
            settTilstand("feil");
            settMelding(h.melding);
          }
        },
        ak.signal,
      );
      if (!slutt && !ak.signal.aborted) {
        settTilstand("feil");
        settMelding("Innloggingen stoppet uten svar. Prøv igjen.");
      }
    } catch (e) {
      if (ak.signal.aborted) return;
      settTilstand("feil");
      settMelding((e as Error).message);
    }
  };

  const avbryt = () => {
    kontroller.current?.abort();
    settTilstand("klar");
  };

  const pagar = tilstand === "starter" || tilstand === "venter";
  const knappklasse = tilstand === "ferdig" ? " tekst" : fremhev ? " primar" : "";

  return (
    <section className="kb-innlogging" aria-labelledby={`kb-inn-${k.id}`}>
      <div className="kb-test-hode">
        <h4 id={`kb-inn-${k.id}`}>
          {tittel}
          {forklaring && tilstand === "klar" && <InfoKnapp etikett="Om innloggingen">{forklaring}</InfoKnapp>}
        </h4>
        {pagar ? (
          <button type="button" className="knapp liten tekst" onClick={avbryt}>Avbryt</button>
        ) : (
          <button type="button" className={`knapp liten${knappklasse}`} onClick={() => void start()}>
            {tilstand === "ferdig" ? "Logg inn på nytt" : tilstand === "feil" ? "Prøv igjen" : "Logg inn"}
          </button>
        )}
      </div>

      <div aria-live="polite">
        {tilstand === "starter" && !kode && !lenke && (
          <p className="kb-venter"><span className="spinner" aria-hidden="true" /> Starter innloggingen …</p>
        )}
        {pagar && (kode || lenke) && (
          <div className="kb-kodeboks">
            {kode && (
              <>
                <p className="kb-kode-etikett">Koden din</p>
                <p className="kb-kode" aria-label={`Koden din: ${kode.split("").join(" ")}`}>{kode}</p>
              </>
            )}
            <div className="kb-kode-knapper">
              {kode && <KopierKnapp tekst={kode} etikett="Kopier koden" klasse="kb-kopier" />}
              {lenke && (
                <a className="knapp primar" href={lenke} target="_blank" rel="noreferrer noopener">
                  Åpne innloggingssiden <IkonEkstern str={15} />
                </a>
              )}
            </div>
            {lenke && <p className="kb-kode-lenke kb-mono">{lenke.replace(/^https?:\/\//, "")}</p>}
            <p className="kb-venter"><span className="spinner" aria-hidden="true" /> Venter på at du logger inn …</p>
          </div>
        )}
        {tilstand === "ferdig" && <p className="kb-test-linje"><IkonHake str={14} /> <span>{melding}</span></p>}
        {tilstand === "feil" && <p className="kb-test-linje feil"><IkonAdvarsel str={14} /> <span>{melding}</span></p>}
      </div>

      {linjer.length > 0 && (
        <details className="kb-detaljer">
          <summary>Detaljer</summary>
          <pre className="kb-logg">{linjer.join("\n")}</pre>
        </details>
      )}
    </section>
  );
}

/* ---------- Verktøyliste og fjerning ---------- */

function Verktoyliste({ k, lukk, fant }: { k: Kobling; lukk: () => void; fant: (n: number) => void }) {
  const [liste, settListe] = useState<Koblingsverktoy[] | null>(null);
  const [feil, settFeil] = useState("");
  const fantRef = useRef(fant);
  fantRef.current = fant;
  useEffect(() => {
    let aktiv = true;
    koblingerApi
      .verktoy(k.id)
      .then((r) => {
        if (!aktiv) return;
        const synlige = r.verktoy.filter((v) => !SPERREDE.includes(v.originaltNavn));
        settListe(synlige);
        fantRef.current(synlige.length);
      })
      .catch((e: Error) => aktiv && settFeil(e.message));
    return () => {
      aktiv = false;
    };
  }, [k.id]);
  return (
    <Modal tittel={`Verktøy i ${k.navn}`} lukk={lukk} bredde={560} klasse="kb-modal" fot={<button type="button" className="knapp" onClick={lukk}>Lukk</button>}>
      {feil ? (
        <p className="feilmelding">{feil}</p>
      ) : !liste ? (
        <p className="kb-venter"><span className="spinner" aria-hidden="true" /> Henter verktøyene …</p>
      ) : liste.length === 0 ? (
        <p className="kb-tom">Koblingen har ingen verktøy.</p>
      ) : (
        <Verktoyrader liste={liste} k={k} />
      )}
    </Modal>
  );
}

/** Koblinger der brukeren har logget inn hos leverandøren og godkjent en app, som også kan fjernes der. */
const INNLOGGING_HOS: Record<string, string> = {
  "microsoft-365": "Microsoft",
  "google-workspace": "Google",
  "google-kalender": "Google",
};

function Fjern({ k, lukk, fjernet }: { k: Kobling; lukk: () => void; fjernet: () => void }) {
  const leverandor = k.katalogId ? INNLOGGING_HOS[k.katalogId] : undefined;
  const [arbeider, settArbeider] = useState(false);
  const [feil, settFeil] = useState("");
  const fjern = async () => {
    settArbeider(true);
    settFeil("");
    try {
      await koblingerApi.slett(k.id);
      fjernet();
    } catch (e) {
      settFeil((e as Error).message);
      settArbeider(false);
    }
  };
  return (
    <Modal
      tittel={`Fjerne ${k.navn}?`}
      lukk={lukk}
      bredde={440}
      fot={
        <>
          <button type="button" className="knapp tekst" onClick={lukk}>Avbryt</button>
          <button type="button" className="knapp fare" onClick={() => void fjern()} disabled={arbeider} autoFocus>
            {arbeider && <span className="spinner" aria-hidden="true" />}Fjern
          </button>
        </>
      }
    >
      <p>Lagrede passord, nøkler og innlogginger for koblingen slettes fra maskinen.</p>
      {leverandor && (
        <p>
          Vil du være helt sikker på at tilgangen er borte, kan du også fjerne appen i kontoinnstillingene hos {leverandor}.
        </p>
      )}
      {feil && <p className="feilmelding">{feil}</p>}
    </Modal>
  );
}
