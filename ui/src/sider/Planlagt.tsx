import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { abonnementTillatt, erAbonnementsmodell, type Modelloppsett, type Status } from "../api";
import type { Navigasjon } from "../App";
import { Bryter, Modal, kortSti } from "../komponenter/Felles";
import { InfoKnapp } from "../komponenter/InfoKnapp";
import { MappeVelger } from "../komponenter/MappeVelger";
import {
  IkonAdvarsel, IkonChip, IkonEpost, IkonFerdighet, IkonFil, IkonGlobus, IkonHake, IkonHoyre, IkonKalender, IkonKobling, IkonKryss,
  IkonLas, IkonListe, IkonLov, IkonMappe, IkonNettleser, IkonPil2, IkonPluss, IkonSky, IkonSlett, IkonSpill, IkonTerminal, IkonVask, IkonVenstre,
} from "../komponenter/Ikoner";
import { IkonBlyant, IkonPrikker, Meny } from "./Koblinger";
import { UKJENT_ENDEPUNKT, UkjenteEndepunkterMerknad } from "../komponenter/samtale/ModellVelger";
import { modellstatus, reservemodell, styrkeFor, useModellkatalog } from "../modellkatalog";
import { visUkjenteEndepunkter } from "../ukjente-endepunkter";
import { STYRKE_TITTEL, standardStyrke, styrkevalg, type Styrke } from "../styrke";
import { kortModellnavn } from "../modellnavn";
import {
  MALER, NETTLESERHANDLINGER, TILLATELSER, UKEDAGER, UTLOSNING, anbefaltTillatelse, visNettleserhandlinger, avslattTekst, avslattTittel, cronFraSkjema, fjernUtkast, formaterTidspunkt, kjoringsstatus, koblingsvarsel,
  lagreUtkast, lesUtkast, lyttPaHendelser, manglendeKoblinger, modellTilgjengelig, modellsted, planlagtApi, skjemaFraTidsplan, sperreFor,
  tidsplanFraSkjema, tomtTidsplanskjema, utkastnokkel, varighet,
  type Autostartstatus, type Forhandsvisning, type Kjoring, type Mal, type OppgaveMedStatus, type Oppgaveendring, type Oppgaveskjema,
  type Planleggerinfo, type Sperre, type Tidsplanskjema, type Tidsplantype, type Verktoyvalg,
} from "../planlagt-api";

/** Malen i adressen: #/planlagt/ny?mal=morgenbrief */
function lesMal(): string | undefined {
  const sporring = location.hash.split("?")[1] ?? "";
  return new URLSearchParams(sporring).get("mal") ?? undefined;
}

/** Henvisningen under modellen når den er et eget endepunkt på maskinen som ikke er bekreftet som lokalt. */
export const UKJENT_LOKAL_HENVISNING = "Kjører modellen bare på denne maskinen, kan du velge «Merk som lokal» under";

/** Hvor modellen kjører, med samme tekster som modellvelgeren og Innstillinger › KI-modeller. */
export function Stedmerke({ sted }: { sted: ReturnType<typeof modellsted> }) {
  const tittel =
    sted.sted === "lokal"
      ? "Lokal – data forlater ikke maskinen"
      : sted.sted === "nett"
        ? `Eget nettverk – sendes til ${sted.leverandor}`
        : sted.sted === "ukjent"
          ? UKJENT_ENDEPUNKT
          : `Sky – sendes til ${sted.leverandor}`;
  return (
    <span className={`sted ${sted.sted === "ukjent" ? "sky ukjent" : sted.sted}`} title={tittel}>
      {sted.sted === "lokal" ? <IkonChip className="ikon" /> : sted.sted === "nett" ? <IkonGlobus className="ikon" /> : <IkonSky className="ikon" />}
      {sted.sted === "lokal" ? "Lokal" : sted.sted === "nett" ? "Eget nett" : sted.sted === "ukjent" ? "Ukjent" : "Sky"}
    </span>
  );
}

/**
 * Under en modell som er et eget endepunkt på maskinen og ikke bekreftet som lokalt: meldingen fra modellvelgeren til
 * brukeren lukker den, deretter en kort henvisning til «Merk som lokal».
 */
export function UkjentEndepunkt({ modell }: { modell: Modelloppsett }) {
  const [lukket, settLukket] = useState(false);
  if (!lukket && visUkjenteEndepunkter([modell])) return <UkjenteEndepunkterMerknad modeller={[modell]} vedLukk={() => settLukket(true)} />;
  return (
    <p className="pl-koblingsvarsel" role="note">
      <IkonSky str={14} className="ikon" />
      <span>
        {UKJENT_LOKAL_HENVISNING}
        <a className="pl-koblingsvarsel-lenke" href="#/innstillinger/modeller" title="Det du har fylt ut her, blir tatt vare på.">
          Innstillinger › KI-modeller
        </a>
        .
      </span>
    </p>
  );
}

/** Planlagte oppgaver: liste (#/planlagt) og redigering (#/planlagt/<id> eller #/planlagt/ny). */
export function Planlagt({ id, status, nav }: { id?: string; status: Status; nav: Navigasjon }) {
  // Hendelser fra serveren (kjøringer, endringer) teller opp en puls som listene laster på nytt etter.
  const [puls, settPuls] = useState(0);
  const [koblingPuls, settKoblingPuls] = useState(0);
  const navRef = useRef(nav);
  navRef.current = nav;

  useEffect(
    () =>
      lyttPaHendelser((h) => {
        if (h.type === "koblinger_endret") {
          settKoblingPuls((p) => p + 1);
          return;
        }
        settPuls((p) => p + 1);
        if (h.type === "kjoring_okt" || h.type === "kjoring_ferdig" || h.type === "kjoring_feilet") navRef.current.oppdaterOkter();
      }),
    [],
  );

  if (!id) return <Oversikt puls={puls} />;
  const mal = id === "ny" ? lesMal() : undefined;
  return <Redigering key={`${id}:${mal ?? ""}`} id={id} mal={mal} status={status} nav={nav} puls={puls} koblingPuls={koblingPuls} />;
}

/** Kaller `fn` kort tid etter at `puls` endret seg (slår sammen hendelser som kommer tett). */
function useEtterPuls(puls: number, fn: () => void) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!puls) return;
    const t = setTimeout(() => fnRef.current(), 250);
    return () => clearTimeout(t);
  }, [puls]);
}

/* ====================================================================
   Oversikten
   ==================================================================== */

function Oversikt({ puls }: { puls: number }) {
  const [oppgaver, settOppgaver] = useState<OppgaveMedStatus[] | null>(null);
  const [planlegger, settPlanlegger] = useState<Planleggerinfo | null>(null);
  const [feil, settFeil] = useState("");
  const [radfeil, settRadfeil] = useState<Record<string, string>>({});
  const [opptatt, settOpptatt] = useState<Record<string, boolean>>({});
  const [slettes, settSlettes] = useState<OppgaveMedStatus | null>(null);
  const [sletter, settSletter] = useState(false);
  const autostart = useAutostart();

  const last = useCallback(
    () =>
      planlagtApi
        .liste()
        .then((d) => {
          settOppgaver(d.oppgaver);
          settPlanlegger(d.planlegger);
          settFeil("");
        })
        .catch((e: Error) => settFeil(e.message)),
    [],
  );

  useEffect(() => {
    void last();
    // «Neste: i dag kl. …» endrer seg med klokka.
    const t = setInterval(() => void last(), 60_000);
    return () => clearInterval(t);
  }, [last]);
  useEtterPuls(puls, () => void last());

  const erstatt = (ny: OppgaveMedStatus) => settOppgaver((liste) => liste?.map((x) => (x.id === ny.id ? ny : x)) ?? liste);
  const visFeil = (id: string, melding?: string) =>
    settRadfeil((r) => {
      const { [id]: _, ...resten } = r;
      return melding ? { ...resten, [id]: melding } : resten;
    });

  const settAktiv = async (o: OppgaveMedStatus, pa: boolean) => {
    visFeil(o.id);
    erstatt({ ...o, aktiv: pa });
    try {
      erstatt(await planlagtApi.oppdater(o.id, { aktiv: pa }));
    } catch (e) {
      erstatt(o);
      visFeil(o.id, (e as Error).message);
    }
  };

  const kjor = async (o: OppgaveMedStatus) => {
    visFeil(o.id);
    settOpptatt((x) => ({ ...x, [o.id]: true }));
    try {
      const { kjoring } = await planlagtApi.kjor(o.id);
      erstatt({ ...o, sisteKjoring: kjoring, kjorer: !kjoring.venter, venter: !!kjoring.venter });
    } catch (e) {
      visFeil(o.id, (e as Error).message);
    } finally {
      settOpptatt((x) => ({ ...x, [o.id]: false }));
      void last();
    }
  };

  const avbryt = async (o: OppgaveMedStatus, k: Kjoring) => {
    visFeil(o.id);
    try {
      await planlagtApi.avbryt(k.id);
    } catch (e) {
      visFeil(o.id, (e as Error).message);
    }
    void last();
  };

  const slett = async () => {
    if (!slettes) return;
    settSletter(true);
    try {
      await planlagtApi.slett(slettes.id);
      settOppgaver((liste) => liste?.filter((x) => x.id !== slettes.id) ?? liste);
      settSlettes(null);
    } catch (e) {
      visFeil(slettes.id, (e as Error).message);
      settSlettes(null);
    } finally {
      settSletter(false);
    }
  };

  const tidssone = planlegger?.tidssone;
  const auto = autostart.status;
  // Hvordan oppgavene blir kjørt. Står bak ⓘ ved tittelen.
  const drift = auto?.pa
    ? `Leiv starter når du logger inn, og kjører oppgavene i bakgrunnen${auto.kjorer ? " (kjører nå)" : ""}.`
    : planlegger && !planlegger.aktiv && planlegger.eierPid
      ? "Oppgavene kjøres av Leiv i bakgrunnen."
      : "Oppgavene kjører bare når Leiv er i gang.";

  return (
    <div className="side">
      <div className="sd-innhold pl-side">
        <div className="sd-topp">
          <h1 className="sd-tittel">
            Planlagt
            <InfoKnapp etikett="Om planlagte oppgaver">
              Leiv gjør oppdrag for deg til faste tider. {drift}
            </InfoKnapp>
          </h1>
          <a className="knapp primar pl-ny" href="#/planlagt/ny" aria-label="Ny oppgave" title="Ny oppgave">
            <IkonPluss str={16} /> Ny
          </a>
        </div>

        {feil && !oppgaver && (
          <p className="pl-feil" role="alert">
            {feil}
          </p>
        )}
        {!oppgaver && !feil && (
          <div className="pl-laster">
            <span className="spinner" aria-label="Laster" />
          </div>
        )}

        {oppgaver && oppgaver.length === 0 && <TomListe />}

        {oppgaver && oppgaver.length > 0 && (
          <ul className="pl-liste" aria-label="Planlagte oppgaver">
            {oppgaver.map((o) => (
              <Oppgaverad
                key={o.id}
                o={o}
                tidssone={tidssone}
                opptatt={!!opptatt[o.id]}
                feil={radfeil[o.id]}
                settAktiv={(pa) => void settAktiv(o, pa)}
                kjor={() => void kjor(o)}
                avbryt={(k) => void avbryt(o, k)}
                slett={() => settSlettes(o)}
              />
            ))}
          </ul>
        )}

        {oppgaver && <Autostartrad a={autostart} />}
      </div>

      {slettes && (
        <Modal
          tittel={`Slette «${slettes.navn}»?`}
          lukk={() => !sletter && settSlettes(null)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settSlettes(null)} disabled={sletter}>
                Avbryt
              </button>
              <button type="button" className="knapp fare" onClick={() => void slett()} disabled={sletter} autoFocus>
                Slett
              </button>
            </>
          }
        >
          <p>Samtalene fra tidligere kjøringer blir liggende.</p>
        </Modal>
      )}
    </div>
  );
}

/** Automatisk oppstart: status og bryter. */
function useAutostart() {
  const [status, settStatus] = useState<Autostartstatus | null>(null);
  const [jobber, settJobber] = useState(false);
  const [feil, settFeil] = useState("");

  useEffect(() => {
    planlagtApi
      .autostart()
      .then(settStatus)
      .catch(() => settStatus(null));
  }, []);

  const bytt = async (pa: boolean) => {
    settJobber(true);
    settFeil("");
    try {
      const r = await planlagtApi.settAutostart(pa);
      if (r.status) settStatus(r.status);
      if (!r.ok) settFeil(r.melding || "Det gikk ikke.");
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settJobber(false);
    }
  };

  return { status, jobber, feil, bytt };
}

/** Én rolig rad nederst: start Leiv i bakgrunnen ved innlogging, så oppgavene kjører selv om arbeidsflaten er lukket. */
function Autostartrad({ a }: { a: ReturnType<typeof useAutostart> }) {
  const id = useId();
  if (!a.status?.stottet) return null;
  const pa = a.status.pa;
  const tittel = [
    "Leiv starter da i bakgrunnen uten å åpne nettleseren, så oppgavene kjører selv om du lukker arbeidsflaten.",
    pa && a.status.kjorer ? "Kjører nå." : "",
    a.status.melding,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="pl-autostart">
      <div className="pl-rad-enkel">
        <label className="pl-rad-tekst" htmlFor={id} title={tittel}>
          Start Leiv når jeg logger inn
        </label>
        {a.jobber && <span className="spinner" aria-hidden="true" />}
        <Bryter id={id} pa={pa} endre={(v) => void a.bytt(v)} etikett="Start Leiv når jeg logger inn" disabled={a.jobber} title={tittel} />
      </div>
      {a.feil && (
        <p className="pl-feil" role="alert">
          {a.feil}
        </p>
      )}
    </div>
  );
}

const MALIKON: Record<Mal["ikon"], ReactNode> = {
  epost: <IkonEpost str={17} />,
  mappe: <IkonMappe str={17} />,
  liste: <IkonListe str={17} />,
};

function TomListe() {
  return (
    <div className="pl-tom">
      <p className="pl-tom-tekst">Ingen oppgaver ennå.</p>
      <h2 className="sd-undertittel">Eksempler</h2>
      <ul className="pl-eksempler">
        {MALER.map((m) => (
          <li key={m.id}>
            <a className="pl-eksempel" href={`#/planlagt/ny?mal=${m.id}`} title={m.oppdrag}>
              <span className="pl-eksempel-ikon">{MALIKON[m.ikon]}</span>
              <span className="pl-eksempel-navn">{m.navn}</span>
              <span className="pl-eksempel-plan">{m.beskrivelse}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** ✓ Fullført / ✗ Feilet / Kjører … */
function Statusmerke({ k }: { k: Pick<Kjoring, "status" | "venter" | "feil"> }) {
  const s = kjoringsstatus(k);
  return (
    <span className={`pl-status ${s.klasse}`} title={k.feil}>
      {s.klasse === "ok" && <IkonHake str={14} />}
      {s.klasse === "feil" && <IkonKryss str={14} />}
      {s.klasse === "kjorer" && <span className="spinner" aria-hidden="true" />}
      {s.tekst}
    </span>
  );
}

/** «2 handlinger avslått» som dempet tekst, med det som ble avslått i verktøytipset. */
function Avslatt({ liste }: { liste?: string[] }) {
  const tekst = avslattTekst(liste);
  if (!tekst) return null;
  return (
    <span className="pl-avslatt" title={avslattTittel(liste)}>
      <IkonLas str={13} />
      {tekst}
    </span>
  );
}

/** Setter «·» mellom delene. Skilletegnet foran en del som starter en ny linje, klippes bort (se planlagt.css). */
function Prikkliste({ children, klasse }: { children: ReactNode[]; klasse: string }) {
  const deler = children.filter((x) => x !== null && x !== undefined && x !== false && x !== "");
  return (
    <div className={klasse}>
      <div className="pl-prikker">
        {deler.map((d, i) => (
          <span key={i} className="pl-del">
            {d}
          </span>
        ))}
      </div>
    </div>
  );
}

function Oppgaverad({ o, tidssone, opptatt, feil, settAktiv, kjor, avbryt, slett }: {
  o: OppgaveMedStatus;
  tidssone?: string;
  opptatt: boolean;
  feil?: string;
  settAktiv: (pa: boolean) => void;
  kjor: () => void;
  avbryt: (k: Kjoring) => void;
  slett: () => void;
}) {
  const k = o.sisteKjoring;
  const iGang = o.kjorer || o.venter || k?.status === "kjorer";
  const neste = !o.aktiv ? "Av" : o.nesteTekst ? `Neste ${o.nesteTekst}` : "Ingen flere kjøringer";
  const lenke = `#/planlagt/${encodeURIComponent(o.id)}`;

  return (
    <li className={`pl-rad${o.aktiv ? "" : " av"}`}>
      <div className="pl-rad-info">
        <a className="pl-rad-navn" href={lenke}>
          {o.navn}
        </a>
        <Prikkliste klasse="pl-meta">{[o.beskrivelse, neste]}</Prikkliste>
        {k && (
          <Prikkliste klasse="pl-meta pl-siste">
            {[
              <Statusmerke key="s" k={o.venter && k.status === "kjorer" ? { ...k, venter: true } : k} />,
              k.status !== "kjorer" ? formaterTidspunkt(k.slutt ?? k.start, tidssone) : null,
              k.avslatt?.length ? <Avslatt key="v" liste={k.avslatt} /> : null,
              k.oktId ? (
                <a key="a" href={`#/samtale/${encodeURIComponent(k.oktId)}`} title="Åpne samtalen">
                  Åpne
                </a>
              ) : null,
              k.status === "kjorer" ? (
                <button key="b" type="button" className="pl-lenkeknapp" onClick={() => avbryt(k)}>
                  Stopp
                </button>
              ) : null,
            ]}
          </Prikkliste>
        )}
        {feil && (
          <p className="pl-feil" role="alert">
            {feil}
          </p>
        )}
      </div>

      <div className="pl-handlinger">
        <button
          type="button"
          className="knapp tekst ikonknapp liten pl-kjor"
          onClick={kjor}
          disabled={opptatt || iGang}
          aria-label={`Kjør «${o.navn}» nå`}
          title={iGang ? "Kjører" : "Kjør nå"}
        >
          {opptatt || iGang ? <span className="spinner" aria-hidden="true" /> : <IkonSpill str={16} />}
        </button>
        <Bryter pa={o.aktiv} endre={settAktiv} etikett={`Kjør «${o.navn}» etter tidsplanen`} title={o.aktiv ? "På – kjører etter tidsplanen" : "Av – kjører ikke etter tidsplanen"} />
        <Meny
          etikett={`Mer for «${o.navn}»`}
          tittel="Mer"
          innhold={<IkonPrikker />}
          punkter={[
            { tekst: "Rediger", ikon: <IkonBlyant />, handling: () => (location.hash = lenke) },
            { skille: true },
            { tekst: "Slett", ikon: <IkonSlett />, fare: true, handling: slett },
          ]}
        />
      </div>
    </li>
  );
}

/* ====================================================================
   Redigering (egen visning)
   ==================================================================== */

type Skjema = Oppgaveskjema;

const TYPER: { id: Tidsplantype; navn: string }[] = [
  { id: "en-gang", navn: "Én gang" },
  { id: "ukentlig", navn: "Ukentlig" },
  { id: "manedlig", navn: "Månedlig" },
  { id: "cron", navn: "Avansert" },
];

function nyttSkjema(status: Status, mal?: Mal): Skjema {
  const tom: Skjema = {
    navn: "",
    oppdrag: "",
    tid: tomtTidsplanskjema(),
    modellId: "",
    styrke: "",
    arbeidsmappe: status.konfig.arbeidsmappe,
    tillatelser: "les",
    nettleserhandlinger: false,
    kjorHvisGlemt: true,
    varsle: true,
  };
  if (!mal) return tom;
  return { ...tom, navn: mal.navn, oppdrag: mal.oppdrag, tid: skjemaFraTidsplan(mal.tidsplan), tillatelser: mal.tillatelser };
}

function skjemaFra(o: OppgaveMedStatus): Skjema {
  return {
    navn: o.navn,
    oppdrag: o.oppdrag,
    tid: skjemaFraTidsplan(o.tidsplan),
    modellId: o.modellId ?? "",
    styrke: o.styrke ?? "",
    arbeidsmappe: o.arbeidsmappe,
    tillatelser: o.tillatelser,
    nettleserhandlinger: o.nettleserhandlinger === true,
    kjorHvisGlemt: o.kjorHvisGlemt,
    varsle: o.varsle,
  };
}

const koblingId = (gruppeId: string) => gruppeId.slice("kobling:".length);


/** Standardvalget for en verktøygruppe: på for nye oppgaver, ellers slik oppgaven er lagret. */
function standardPa(g: Verktoyvalg, o: OppgaveMedStatus | null): boolean {
  if (g.fast || !o) return true;
  if (o.avslatteVerktoy?.includes(g.id)) return false;
  if (g.dynamisk && o.koblinger) return o.koblinger.includes(koblingId(g.id));
  return true;
}

function Redigering({ id, mal, status, nav, puls, koblingPuls }: {
  id: string;
  mal?: string;
  status: Status;
  nav: Navigasjon;
  puls: number;
  koblingPuls: number;
}) {
  const ny = id === "ny";
  const nokkel = utkastnokkel(id);
  // Et ulagret skjema fra sist (for eksempel før brukeren gikk til Koblinger). Leses én gang.
  const [utkast] = useState(() => {
    const u = lesUtkast(nokkel, nyttSkjema(status));
    // En ny oppgave fra et annet eksempel enn utkastet starter fra eksemplet. Utkastet blir liggende til brukeren endrer noe.
    return u && ny && mal && u.mal !== mal ? null : u;
  });
  const malen = ny ? MALER.find((m) => m.id === (mal ?? utkast?.mal)) : undefined;
  const [original, settOriginal] = useState<OppgaveMedStatus | null>(null);
  const [ikkeFunnet, settIkkeFunnet] = useState("");
  const [skjema, settSkjema] = useState<Skjema | null>(() => (ny ? (utkast?.skjema ?? nyttSkjema(status, malen)) : null));
  const [grupper, settGrupper] = useState<Verktoyvalg[] | null>(null);
  const [pa, settPa] = useState<Record<string, boolean>>(() => (ny && utkast ? utkast.pa : {}));
  // Om skjemaet har endringer som ikke er lagret (og derfor tas vare på som utkast).
  const [ulagret, settUlagret] = useState(ny && !!utkast);
  // Om skjemaet ble hentet fram fra et utkast. Da vises «Ikke lagret ennå · Forkast» under tittelen.
  const [fraUtkast, settFraUtkast] = useState(ny && !!utkast);
  const harSkjema = useRef(ny);
  const [forhandsvisning, settForhandsvisning] = useState<Forhandsvisning | null>(null);
  const [lagrer, settLagrer] = useState(false);
  const [feil, settFeil] = useState("");
  const [velgMappe, settVelgMappe] = useState(false);
  const [slettes, settSlettes] = useState(false);
  const [kjorer, settKjorer] = useState(false);
  const [kjorFeil, settKjorFeil] = useState("");
  const navnRef = useRef<HTMLInputElement>(null);
  const oppdragRef = useRef<HTMLTextAreaElement>(null);
  const tidRef = useRef<HTMLDivElement>(null);
  const mappeknapp = useRef<HTMLButtonElement>(null);
  const idNavn = useId();
  const idOppdrag = useId();
  const idModell = useId();
  const idMappe = useId();
  const idTid = useId();
  const idTilgang = useId();
  const idVerktoy = useId();

  const lastOppgave = useCallback(
    () =>
      ny
        ? Promise.resolve()
        : planlagtApi
            .hent(id)
            .then((o) => {
              settOriginal(o);
              settIkkeFunnet("");
              if (harSkjema.current) return;
              harSkjema.current = true;
              // Utkastet brukes bare hvis oppgaven ikke er endret siden.
              if (utkast && utkast.grunnlag === o.endret) {
                settSkjema(utkast.skjema);
                settPa(utkast.pa);
                settUlagret(true);
                settFraUtkast(true);
              } else {
                if (utkast) fjernUtkast(nokkel);
                settSkjema(skjemaFra(o));
              }
            })
            .catch((e: Error) => {
              if (!harSkjema.current) settIkkeFunnet(e.message);
            }),
    [id, ny, nokkel, utkast],
  );
  useEffect(() => {
    void lastOppgave();
  }, [lastOppgave]);
  useEtterPuls(puls, () => void lastOppgave());

  // Verktøy og koblinger (lastes på nytt når koblingene endrer seg).
  useEffect(() => {
    let aktiv = true;
    planlagtApi
      .verktoy()
      .then((r) => aktiv && settGrupper(r.grupper))
      .catch(() => aktiv && settGrupper((g) => g ?? []));
    return () => {
      aktiv = false;
    };
  }, [koblingPuls]);

  // Fyll inn standardvalgene for grupper vi ikke har sett før (brukerens valg blir stående).
  useEffect(() => {
    if (!grupper || (!ny && !original)) return;
    settPa((gammel) => {
      const neste = { ...gammel };
      let endret = false;
      for (const g of grupper) {
        if (!(g.id in neste)) {
          neste[g.id] = standardPa(g, original);
          endret = true;
        }
      }
      return endret ? neste : gammel;
    });
  }, [grupper, original, ny]);

  // Forhåndsvisning av tidsplanen (venter litt mens brukeren skriver).
  const tidsplanJson = skjema ? JSON.stringify(tidsplanFraSkjema(skjema.tid)) : "";
  useEffect(() => {
    if (!tidsplanJson) return;
    const kontroller = new AbortController();
    const t = setTimeout(() => {
      planlagtApi
        .forhandsvis(JSON.parse(tidsplanJson), 3, kontroller.signal)
        .then(settForhandsvisning)
        .catch((e: Error) => {
          if (e.name !== "AbortError") settForhandsvisning({ gyldig: false, feil: e.message, beskrivelse: "", tidssone: "", neste: [] });
        });
    }, 350);
    return () => {
      clearTimeout(t);
      kontroller.abort();
    };
  }, [tidsplanJson]);

  const endre = <K extends keyof Skjema>(felt: K, verdi: Skjema[K]) => {
    settUlagret(true);
    settSkjema((s) => (s ? { ...s, [felt]: verdi } : s));
  };
  const endreTid = (endring: Partial<Tidsplanskjema>) => {
    settUlagret(true);
    settSkjema((s) => (s ? { ...s, tid: { ...s.tid, ...endring } } : s));
  };
  const endrePa = (gruppeId: string, verdi: boolean) => {
    settUlagret(true);
    settPa((p) => ({ ...p, [gruppeId]: verdi }));
  };

  // Ta vare på ulagrede endringer, så de står urørt når brukeren kommer tilbake (også fra Koblinger).
  const grunnlag = original?.endret;
  const malId = malen?.id;
  useEffect(() => {
    if (!ulagret || !skjema) return;
    lagreUtkast(nokkel, { skjema, pa, ...(malId ? { mal: malId } : {}), ...(grunnlag ? { grunnlag } : {}) });
  }, [ulagret, skjema, pa, nokkel, malId, grunnlag]);

  const forkastUtkast = () => {
    fjernUtkast(nokkel);
    settUlagret(false);
    settFraUtkast(false);
    settSkjema(original ? skjemaFra(original) : nyttSkjema(status, malen));
    settPa(Object.fromEntries((grupper ?? []).map((g) => [g.id, standardPa(g, original)])));
  };

  const modeller = status.konfig.modeller;
  const standardId = status.konfig.standardModell;
  const standardmodell = standardId ? modeller.find((m) => m.id === standardId) : modeller[0];
  const valgtId = skjema?.modellId || standardId;
  const valgtModell = valgtId ? modeller.find((m) => m.id === valgtId) : standardmodell;
  const modellBorte = Boolean(valgtId) && !valgtModell;
  // Om modellen virker nå (abonnement: installert og logget inn), fra modellkatalogen. Uten katalog: statusen som før.
  const { katalog } = useModellkatalog();
  const virker = (m?: typeof valgtModell) => (m ? modellstatus(katalog, m.id)?.virker ?? modellTilgjengelig(m, status) : false);
  const valgtStatus = valgtModell ? modellstatus(katalog, valgtModell.id) : undefined;
  const valgtVirker = virker(valgtModell);
  // En ny oppgave skal ikke foreslå en standardmodell som ikke virker: velg en som virker (helst NB Borealis eller lokal).
  const foreslattModell = useRef(false);
  useEffect(() => {
    if (!ny || !katalog || !skjema || skjema.modellId || foreslattModell.current) return;
    foreslattModell.current = true;
    const reserve = reservemodell(katalog, modeller, standardId);
    if (reserve) settSkjema((s) => (s && !s.modellId ? { ...s, modellId: reserve.id } : s));
  }, [ny, katalog, skjema, modeller, standardId]);
  const sted = modellsted(valgtModell);
  // Styrken: modellens nivåer, med modellens standard fra Innstillinger først. Ingen Ultracode.
  const idStyrke = useId();
  const styrkeinfo = styrkeFor(katalog, valgtModell);
  const styrkestandard = styrkeinfo ? standardStyrke(valgtModell?.styrke, styrkeinfo) : undefined;
  /** Styrken som lagres: et nivå modellen har og som ikke er standarden. Uten katalog står valget som det er. */
  const styrkeTilLagring = (s: Styrke | ""): Styrke | undefined =>
    !s ? undefined : !styrkeinfo ? s : styrkeinfo.nivaer.includes(s) && s !== styrkestandard ? s : undefined;
  const tidssone = forhandsvisning?.tidssone || undefined;

  const lagre = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!skjema || lagrer) return;
    if (!skjema.navn.trim()) {
      settFeil("Gi oppgaven et navn.");
      navnRef.current?.focus();
      return;
    }
    if (!skjema.oppdrag.trim()) {
      settFeil("Skriv hva Leiv skal gjøre.");
      oppdragRef.current?.focus();
      return;
    }
    if (forhandsvisning && !forhandsvisning.gyldig && forhandsvisning.feil) {
      settFeil(forhandsvisning.feil);
      tidRef.current?.querySelector<HTMLElement>("button, input, select")?.focus();
      return;
    }
    settLagrer(true);
    settFeil("");

    const tidsplan = tidsplanFraSkjema(skjema.tid);
    const listede = new Set((grupper ?? []).map((g) => g.id));
    const avslatteVerktoy = grupper
      ? [...grupper.filter((g) => !g.fast && pa[g.id] === false).map((g) => g.id), ...(original?.avslatteVerktoy ?? []).filter((x) => !listede.has(x))]
      : undefined;
    // Har oppgaven en egen liste over koblinger, holdes den i takt med bryterne.
    const koblinger =
      grupper && original?.koblinger
        ? [
            ...grupper.filter((g) => g.dynamisk && pa[g.id] !== false).map((g) => koblingId(g.id)),
            ...original.koblinger.filter((k) => !listede.has(`kobling:${k}`)),
          ]
        : undefined;
    const felles = {
      navn: skjema.navn.trim(),
      oppdrag: skjema.oppdrag.trim(),
      arbeidsmappe: skjema.arbeidsmappe,
      tillatelser: skjema.tillatelser,
      // Lagres som av når bryteren ikke vises (tillatelsen er «les», eller oppgaven har ingen nettleser).
      nettleserhandlinger,
      kjorHvisGlemt: skjema.kjorHvisGlemt,
      varsle: skjema.varsle,
      ...(avslatteVerktoy ? { avslatteVerktoy } : {}),
      ...(koblinger ? { koblinger } : {}),
    };

    try {
      if (ny) {
        const styrke = styrkeTilLagring(skjema.styrke);
        await planlagtApi.opprett({ ...felles, tidsplan, aktiv: true, ...(skjema.modellId ? { modellId: skjema.modellId } : {}), ...(styrke ? { styrke } : {}) });
      } else if (original) {
        const endring: Oppgaveendring = { ...felles, modellId: skjema.modellId || null, styrke: styrkeTilLagring(skjema.styrke) ?? null };
        const forTidsplan = JSON.stringify(tidsplanFraSkjema(skjemaFraTidsplan(original.tidsplan)));
        if (JSON.stringify(tidsplan) !== forTidsplan) {
          endring.tidsplan = tidsplan;
          // Et nytt tidspunkt for en engangsoppgave som allerede har kjørt, betyr at den skal kjøre igjen.
          if (tidsplan.type === "en-gang" && !original.aktiv) endring.aktiv = true;
        }
        await planlagtApi.oppdater(original.id, endring);
      }
      fjernUtkast(nokkel);
      nav.ga({ side: "planlagt" });
    } catch (err) {
      settFeil((err as Error).message);
      settLagrer(false);
    }
  };

  const kjorNaa = async () => {
    if (!original) return;
    settKjorer(true);
    settKjorFeil("");
    try {
      await planlagtApi.kjor(original.id);
      await lastOppgave();
    } catch (e) {
      settKjorFeil((e as Error).message);
    } finally {
      settKjorer(false);
    }
  };

  const slett = async () => {
    if (!original) return;
    try {
      await planlagtApi.slett(original.id);
      fjernUtkast(nokkel);
      nav.ga({ side: "planlagt" });
    } catch (e) {
      settSlettes(false);
      settKjorFeil((e as Error).message);
    }
  };

  if (ikkeFunnet) {
    return (
      <div className="side">
        <div className="sd-innhold pl-side">
          <Tilbake />
          <p className="pl-tom-tekst">{ikkeFunnet}</p>
        </div>
      </div>
    );
  }
  if (!skjema) {
    return (
      <div className="side">
        <div className="sd-innhold pl-side">
          <Tilbake />
          <div className="pl-laster">
            <span className="spinner" aria-label="Laster" />
          </div>
        </div>
      </div>
    );
  }

  const iGang = !!original && (original.kjorer || original.venter);
  const statiske = (grupper ?? []).filter((g) => !g.dynamisk);
  const koblingsgrupper = (grupper ?? []).filter((g) => g.dynamisk);
  // Bare for nye oppgaver: Eksemplet oppgaven ble laget fra, lagres ikke, så ved redigering ville merket flyttet seg.
  const anbefalt = ny ? anbefaltTillatelse(malen) : undefined;
  const mangler = grupper ? koblingsvarsel(manglendeKoblinger(skjema.oppdrag, koblingsgrupper)) : "";
  const kommandoerFritt = skjema.tillatelser === "full" && pa.kommandoer !== false;
  // Klikk og utfylling på nettsider: bare når oppgaven har en nettleser og ikke bare leser.
  const nettleservalg = visNettleserhandlinger(skjema.tillatelser, koblingsgrupper.some((g) => g.type === "nettleser" && pa[g.id] !== false));
  const nettleserhandlinger = nettleservalg && skjema.nettleserhandlinger === true;
  const forlat = () => fjernUtkast(nokkel);
  const visUtkast = fraUtkast && ulagret;
  // Hvor mange verktøy som er på (låste brytere teller slik de vises).
  const vistPa = (g: Verktoyvalg) => {
    if (g.fast) return true;
    const sperre = g.dynamisk ? null : sperreFor(g.id, skjema.tillatelser);
    return sperre ? sperre.pa : pa[g.id] !== false;
  };
  const antallPa = (grupper ?? []).filter(vistPa).length;

  return (
    <div className="side">
      <form className="sd-innhold pl-side" onSubmit={(e) => void lagre(e)} noValidate>
        <Tilbake ved={forlat} />
        <div className="pl-topp">
          <div className="pl-topp-tekst">
            <h1 className="sd-tittel pl-tittel">{ny ? "Ny oppgave" : original?.navn}</h1>
            {(original || visUtkast) && (
              <Prikkliste klasse="pl-meta">
                {[
                  original?.beskrivelse,
                  original ? (original.aktiv ? (original.nesteTekst ? `Neste ${original.nesteTekst}` : "Ingen flere kjøringer") : "Av") : null,
                  visUtkast ? (ny ? "Ikke lagret ennå" : "Ulagrede endringer") : null,
                  visUtkast ? (
                    <button key="f" type="button" className="pl-lenkeknapp" onClick={forkastUtkast} title={ny ? "Start på nytt" : "Gå tilbake til det som er lagret"}>
                      Forkast
                    </button>
                  ) : null,
                ]}
              </Prikkliste>
            )}
          </div>
          {original && (
            <div className="pl-topp-handlinger">
              <button type="button" className="knapp liten" onClick={() => void kjorNaa()} disabled={kjorer || iGang} title="Kjører den lagrede versjonen nå" aria-label="Kjør nå">
                {kjorer || iGang ? <span className="spinner" aria-hidden="true" /> : <IkonSpill str={14} />}
                {iGang ? "Kjører …" : "Kjør"}
              </button>
              <button type="button" className="knapp tekst ikonknapp liten pl-slett" onClick={() => settSlettes(true)} aria-label="Slett oppgaven" title="Slett">
                <IkonSlett str={16} />
              </button>
            </div>
          )}
        </div>
        {kjorFeil && (
          <p className="pl-feil" role="alert">
            {kjorFeil}
          </p>
        )}

        <div className="pl-skjema">
          <div className="pl-felt">
            <label className="pl-etikett" htmlFor={idNavn}>
              Navn
            </label>
            <input
              ref={navnRef}
              id={idNavn}
              className="felt"
              value={skjema.navn}
              onChange={(e) => endre("navn", e.target.value)}
              maxLength={120}
              autoComplete="off"
              autoFocus={ny && !malen}
              placeholder="Morgenoversikt"
            />
          </div>

          <div className="pl-felt">
            <label className="pl-etikett" htmlFor={idOppdrag}>
              Oppdrag
            </label>
            <textarea
              ref={oppdragRef}
              id={idOppdrag}
              className="felt pl-oppdrag"
              value={skjema.oppdrag}
              onChange={(e) => endre("oppdrag", e.target.value)}
              rows={5}
              maxLength={20000}
              placeholder="Hva skal Leiv gjøre?"
            />
            {mangler && (
              <p className="pl-koblingsvarsel">
                <IkonKobling str={15} className="ikon" />
                <span>
                  {mangler}{" "}
                  <a className="pl-koblingsvarsel-lenke" href="#/koblinger" title="Det du har fylt ut her, blir tatt vare på.">
                    Legg til
                  </a>
                </span>
              </p>
            )}
          </div>

          <section className="pl-felt" aria-labelledby={idTid} ref={tidRef}>
            <h2 className="pl-etikett" id={idTid}>
              Tidsplan
            </h2>
            <Tidsvelger tid={skjema.tid} endre={endreTid} tidssone={tidssone} etikett={idTid} />
            <Forhandsvisningslinje f={forhandsvisning} />
          </section>

          <div className="pl-to">
            <div className="pl-felt">
              <label className="pl-etikett" htmlFor={idModell}>
                Modell
              </label>
              <div className="pl-modell">
                <select id={idModell} className="felt" value={skjema.modellId} onChange={(e) => endre("modellId", e.target.value)}>
                  <option value="">
                    {standardmodell ? `Standard (${kortModellnavn(standardmodell.navn)})` : "Standardmodellen"}
                    {standardId && !standardmodell ? " er fjernet" : standardmodell && !virker(standardmodell) ? " – virker ikke nå" : ""}
                  </option>
                  {/* Et lagret oppsett for Claude Code eller Codex er ikke et valg, bortsett fra når oppgaven allerede bruker det. */}
                  {modeller.filter((m) => abonnementTillatt(status) || !erAbonnementsmodell(m) || m.id === skjema.modellId).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.navn}
                      {virker(m) ? "" : " – virker ikke nå"}
                    </option>
                  ))}
                  {modellBorte && skjema.modellId && <option value={skjema.modellId}>Modellen finnes ikke lenger</option>}
                </select>
                {valgtModell && <Stedmerke sted={sted} />}
              </div>
              {styrkeinfo && (
                <div className="pl-styrke">
                  <label className="pl-etikett liten" htmlFor={idStyrke}>
                    {STYRKE_TITTEL}
                  </label>
                  <select
                    id={idStyrke}
                    className="felt"
                    value={styrkeTilLagring(skjema.styrke) ?? ""}
                    onChange={(e) => endre("styrke", e.target.value as Styrke | "")}
                  >
                    {styrkevalg(styrkeinfo, styrkestandard).map((v) => (
                      <option key={v.verdi || "standard"} value={v.verdi}>
                        {v.tekst}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {valgtModell && sted.sted === "ukjent" && <UkjentEndepunkt modell={valgtModell} />}
              {modellBorte && (
                <p className="pl-koblingsvarsel" role="status">
                  <IkonAdvarsel str={14} className="ikon" />
                  <span>Modellen oppgaven brukte, finnes ikke lenger, så oppgaven vil feile. Velg en annen modell.</span>
                </p>
              )}
              {valgtModell && !valgtVirker && (
                <p className="pl-koblingsvarsel" role="status">
                  <IkonAdvarsel str={14} className="ikon" />
                  <span>
                    «{kortModellnavn(valgtModell.navn)}» virker ikke nå{valgtStatus?.merknad ? ` (${valgtStatus.merknad.toLocaleLowerCase("nb-NO")})` : ""}, så oppgaven vil feile. Velg en annen modell, eller
                    <a className="pl-koblingsvarsel-lenke" href={valgtStatus?.tilbyder?.type === "lokal" ? "#/innstillinger/modeller" : "#/innstillinger/kontoer"} title="Det du har fylt ut her, blir tatt vare på.">
                      koble den til
                    </a>
                    .
                  </span>
                </p>
              )}
            </div>

            <div className="pl-felt">
              <span className="pl-etikett" id={idMappe}>
                Arbeidsmappe
              </span>
              <button
                ref={mappeknapp}
                type="button"
                className="pl-mappevalg"
                onClick={() => settVelgMappe(true)}
                title={skjema.arbeidsmappe}
                aria-labelledby={`${idMappe} ${idMappe}-sti`}
              >
                <IkonMappe str={17} />
                <span className="pl-mappe-sti" id={`${idMappe}-sti`}>
                  {kortSti(skjema.arbeidsmappe, status.hjemmemappe)}
                </span>
                <span className="pl-mappe-bytt">Bytt</span>
              </button>
            </div>
          </div>

          <section className="pl-felt" aria-labelledby={idTilgang}>
            <h2 className="pl-etikett pl-etikettrad" id={idTilgang}>
              Tilgang
              <InfoKnapp etikett="Om tilgangen">
                Hva Leiv kan gjøre når du ikke er der. E-post gjennom e-postkoblingen krever at du godkjenner sendingen.
              </InfoKnapp>
            </h2>
            <div className="pl-valg" role="radiogroup" aria-labelledby={idTilgang}>
              {TILLATELSER.map((t) => {
                const valgt = skjema.tillatelser === t.id;
                return (
                  <Fragment key={t.id}>
                    <label className={`pl-valgrad${valgt ? " valgt" : ""}${t.id === "full" ? " full" : ""}`} title={t.tekst}>
                      <input type="radio" name={`${idTilgang}-tilgang`} value={t.id} checked={valgt} onChange={() => endre("tillatelser", t.id)} />
                      <span className="pl-valg-tittel">{t.tittel}</span>
                      {t.id === anbefalt && <span className="etikett marine">Anbefalt</span>}
                    </label>
                    {/* Det valgte forklares på én linje rett under. */}
                    {valgt && <p className="pl-merknad">{t.tekst}</p>}
                  </Fragment>
                );
              })}
            </div>
            {kommandoerFritt && (
              <p className="pl-merknad advarsel">
                <IkonAdvarsel str={14} className="ikon" />
                <span>Kommandoer kan endre og slette filer i arbeidsmappen. Slå av «Kjøre kommandoer» under Verktøy hvis oppgaven ikke trenger det.</span>
              </p>
            )}
          </section>

          <ul className="pl-rader">
            {nettleservalg && (
              // Advarselen står rett under bryteren, så ingenting over den flytter seg når den slås på.
              <li className="pl-rad-enkel pl-rad-med-merknad">
                <div className="pl-rad-linje">
                  <label className="pl-rad-tekst" htmlFor={`${idTilgang}-nettleser`} title={skjema.nettleserhandlinger ? NETTLESERHANDLINGER.pa : NETTLESERHANDLINGER.av}>
                    {NETTLESERHANDLINGER.etikett}
                  </label>
                  <Bryter
                    id={`${idTilgang}-nettleser`}
                    pa={skjema.nettleserhandlinger === true}
                    endre={(v) => endre("nettleserhandlinger", v)}
                    etikett={NETTLESERHANDLINGER.etikett}
                    title={skjema.nettleserhandlinger ? NETTLESERHANDLINGER.pa : NETTLESERHANDLINGER.av}
                  />
                </div>
                {nettleserhandlinger && (
                  <p className="pl-merknad advarsel">
                    <IkonAdvarsel str={14} className="ikon" />
                    <span>{NETTLESERHANDLINGER.pa}</span>
                  </p>
                )}
              </li>
            )}
            <li className="pl-rad-enkel">
              <label className="pl-rad-tekst" htmlFor={`${idTid}-varsle`} title="Skrivebordsvarsel med de første setningene av svaret.">
                Varsle meg når den er ferdig
              </label>
              <Bryter id={`${idTid}-varsle`} pa={skjema.varsle} endre={(v) => endre("varsle", v)} etikett="Varsle meg når den er ferdig" />
            </li>
            <li className="pl-rad-enkel">
              <label className="pl-rad-tekst" htmlFor={`${idTid}-glemt`} title="Var Leiv slått av da oppgaven skulle kjøre, kjører den én gang ved neste oppstart (innen 12 timer).">
                Kjør hvis Leiv var slått av
              </label>
              <Bryter id={`${idTid}-glemt`} pa={skjema.kjorHvisGlemt} endre={(v) => endre("kjorHvisGlemt", v)} etikett="Kjør hvis Leiv var slått av" />
            </li>
            <li className="pl-verktoy-rad">
              <details className="pl-verktoy" aria-labelledby={idVerktoy}>
                <summary>
                  <span className="pl-rad-tekst" id={idVerktoy}>
                    Verktøy og koblinger
                  </span>
                  {grupper && (
                    <span className="pl-antall" title={`${antallPa} av ${grupper.length} er på`}>
                      {antallPa} av {grupper.length}
                    </span>
                  )}
                  <IkonPil2 str={16} className="pl-pil" />
                </summary>
                {!grupper ? (
                  <div className="pl-laster liten">
                    <span className="spinner" aria-label="Laster" />
                  </div>
                ) : (
                  <ul className="pl-verktoyliste">
                    {statiske.map((g) => (
                      <Verktoyrad
                        key={g.id}
                        g={g}
                        pa={g.fast ? true : pa[g.id] !== false}
                        sperre={sperreFor(g.id, skjema.tillatelser)}
                        endre={(v) => endrePa(g.id, v)}
                      />
                    ))}
                    {koblingsgrupper.map((g) => (
                      <Verktoyrad key={g.id} g={g} pa={pa[g.id] !== false} endre={(v) => endrePa(g.id, v)} />
                    ))}
                    {koblingsgrupper.length === 0 && (
                      <li className="pl-rad-enkel pl-ingen-koblinger">
                        <span className="pl-rad-ikon">
                          <IkonKobling str={16} />
                        </span>
                        <span className="pl-rad-tekst">Ingen koblinger</span>
                        <a className="knapp tekst liten" href="#/koblinger" title="Det du har fylt ut her, blir tatt vare på.">
                          Legg til
                        </a>
                      </li>
                    )}
                  </ul>
                )}
              </details>
            </li>
          </ul>

          <div className="pl-fot">
            {feil && (
              <p className="pl-feil pl-fot-feil" role="alert">
                {feil}
              </p>
            )}
            <a className="knapp tekst" href="#/planlagt" onClick={forlat}>
              Avbryt
            </a>
            <button type="submit" className="knapp primar" disabled={lagrer}>
              {lagrer && <span className="spinner" aria-hidden="true" />}
              Lagre
            </button>
          </div>
        </div>

        {original && <Historikk oppgaveId={original.id} tidssone={tidssone} puls={puls} />}
      </form>

      {velgMappe && (
        <MappeVelger
          start={skjema.arbeidsmappe}
          sist={skjema.arbeidsmappe === status.konfig.arbeidsmappe}
          lukk={() => {
            settVelgMappe(false);
            mappeknapp.current?.focus();
          }}
          velg={(sti) => {
            endre("arbeidsmappe", sti);
            settVelgMappe(false);
            mappeknapp.current?.focus();
          }}
        />
      )}

      {slettes && original && (
        <Modal
          tittel={`Slette «${original.navn}»?`}
          lukk={() => settSlettes(false)}
          bredde={440}
          fot={
            <>
              <button type="button" className="knapp tekst" onClick={() => settSlettes(false)}>
                Avbryt
              </button>
              <button type="button" className="knapp fare" onClick={() => void slett()} autoFocus>
                Slett
              </button>
            </>
          }
        >
          <p>Samtalene fra tidligere kjøringer blir liggende.</p>
        </Modal>
      )}
    </div>
  );
}

/** Tilbake til listen. `ved` kalles før navigeringen (forkaster utkastet). */
function Tilbake({ ved }: { ved?: () => void }) {
  return (
    <a className="knapp tekst liten pl-tilbake" href="#/planlagt" onClick={ved}>
      <IkonVenstre str={16} /> Planlagt
    </a>
  );
}

/* ---------- Tidsplanen ---------- */

function Tidsvelger({ tid, endre, tidssone, etikett }: { tid: Tidsplanskjema; endre: (e: Partial<Tidsplanskjema>) => void; tidssone?: string; etikett: string }) {
  const idDato = useId();
  const idKlokke = useId();
  const idDag = useId();
  const idCron = useId();
  const idHjelp = useId();
  const iDag = useMemo(() => formaterDatoMin(tidssone), [tidssone]);

  const velgType = (type: Tidsplantype) => {
    if (type === tid.type) return;
    // Første gang brukeren går til «Avansert», starter cron-feltet med det som er valgt nå.
    if (type === "cron" && !tid.uttrykk.trim()) endre({ type, uttrykk: cronFraSkjema(tid) });
    else endre({ type });
  };
  const byttDag = (nr: number) => endre({ dager: tid.dager.includes(nr) ? tid.dager.filter((d) => d !== nr) : [...tid.dager, nr] });
  const erHverdager = [...tid.dager].sort().join(",") === "1,2,3,4,5";
  const erHverDag = new Set(tid.dager).size === 7;

  const klokke = (
    <div className="pl-felt pl-smal">
      <label className="pl-etikett liten" htmlFor={idKlokke}>
        Klokkeslett
      </label>
      <input id={idKlokke} type="time" className="felt" value={tid.klokkeslett} onChange={(e) => endre({ klokkeslett: e.target.value })} required />
    </div>
  );

  return (
    <div className="pl-tidsvelger">
      <div className="segment pl-segment" role="group" aria-labelledby={etikett}>
        {TYPER.map((t) => (
          <button key={t.id} type="button" aria-pressed={tid.type === t.id} onClick={() => velgType(t.id)}>
            {t.navn}
          </button>
        ))}
      </div>

      {tid.type === "en-gang" && (
        <div className="pl-tidsfelt">
          <div className="pl-felt pl-smal">
            <label className="pl-etikett liten" htmlFor={idDato}>
              Dato
            </label>
            <input id={idDato} type="date" className="felt" value={tid.dato} min={iDag} onChange={(e) => endre({ dato: e.target.value })} required />
          </div>
          {klokke}
        </div>
      )}

      {tid.type === "ukentlig" && (
        <div className="pl-tidsfelt pl-ukentlig">
          <div className="pl-felt">
            <span className="pl-etikettrad">
              <span className="pl-etikett liten" id={`${idDag}-dager`}>
                Dager
              </span>
              <span className="pl-snarveier">
                <button type="button" className="pl-snarvei" aria-pressed={erHverdager} onClick={() => endre({ dager: [1, 2, 3, 4, 5] })}>
                  Hverdager
                </button>
                <button type="button" className="pl-snarvei" aria-pressed={erHverDag} onClick={() => endre({ dager: [1, 2, 3, 4, 5, 6, 7] })}>
                  Hver dag
                </button>
              </span>
            </span>
            <div className="pl-dager" role="group" aria-labelledby={`${idDag}-dager`}>
              {UKEDAGER.map((d) => (
                <button
                  key={d.nr}
                  type="button"
                  className="pl-dag"
                  aria-pressed={tid.dager.includes(d.nr)}
                  aria-label={d.navn}
                  title={d.navn.charAt(0).toUpperCase() + d.navn.slice(1)}
                  onClick={() => byttDag(d.nr)}
                >
                  {d.kort}
                </button>
              ))}
            </div>
          </div>
          {klokke}
        </div>
      )}

      {tid.type === "manedlig" && (
        <div className="pl-tidsfelt">
          <div className="pl-felt pl-smal">
            <label className="pl-etikett liten" htmlFor={idDag}>
              Dag i måneden
            </label>
            <select id={idDag} className="felt" value={tid.dag} onChange={(e) => endre({ dag: Number(e.target.value) })}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}.
                </option>
              ))}
            </select>
          </div>
          {klokke}
        </div>
      )}

      {tid.type === "cron" && (
        <div className="pl-felt">
          <span className="pl-etikettrad">
            <label className="pl-etikett liten" htmlFor={idCron}>
              Cron-uttrykk
            </label>
            <InfoKnapp etikett="Om cron-uttrykk">
              Fem felt: minutt, time, dag, måned og ukedag. <code>30 7 * * 1-5</code> er hverdager kl. 07.30.
            </InfoKnapp>
          </span>
          <input
            id={idCron}
            className="felt mono pl-cron"
            value={tid.uttrykk}
            onChange={(e) => endre({ uttrykk: e.target.value })}
            placeholder="30 7 * * 1-5"
            spellCheck={false}
            autoComplete="off"
            aria-describedby={idHjelp}
          />
          <span className="skjult-tekst" id={idHjelp}>
            Fem felt: minutt, time, dag, måned og ukedag. 30 7 * * 1-5 er hverdager kl. 07.30.
          </span>
        </div>
      )}
    </div>
  );
}

/** I dag (ÅÅÅÅ-MM-DD) i Leivs tidssone, som nedre grense for datofeltet. */
function formaterDatoMin(tidssone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tidssone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Én dempet linje under tidsplanen: hva den betyr og neste kjøring. De neste tre står i verktøytipset. */
function Forhandsvisningslinje({ f }: { f: Forhandsvisning | null }) {
  const neste = f?.gyldig ? f.neste : [];
  return (
    <p
      className={`pl-forhandsvisning${f && !f.gyldig ? " ugyldig" : ""}`}
      aria-live="polite"
      title={neste.length ? `Neste kjøringer:\n${neste.map((n) => n.tekst).join("\n")}` : undefined}
    >
      {!f ? (
        "Regner ut …"
      ) : f.gyldig ? (
        <>
          <span className="pl-beskrivelse">{f.beskrivelse}</span>
          {neste[0] && <span> · neste {neste[0].tekst}</span>}
          {!neste.length && <span> · ingen flere kjøringer</span>}
        </>
      ) : (
        <span className="pl-ugyldig">{f.feil}</span>
      )}
    </p>
  );
}

/* ---------- Verktøy ---------- */

/** Fil med blyant («Endre filer»), så raden ikke ligner «Språkvask». Samme strek som Ikoner.tsx. */
function IkonFilEndre({ str = 16 }: { str?: number }) {
  return (
    <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v3" />
      <path d="M14 3v5h5" />
      <path d="M15 21v-2.2l4.6-4.6a1.6 1.6 0 0 1 2.2 2.2L17.2 21H15Z" />
    </svg>
  );
}

function verktoyikon(g: Verktoyvalg): ReactNode {
  if (g.dynamisk) {
    if (g.type === "epost") return <IkonEpost str={16} />;
    if (g.type === "kalender") return <IkonKalender str={16} />;
    if (g.type === "nettleser") return <IkonNettleser str={16} />;
    return <IkonKobling str={16} />;
  }
  switch (g.id) {
    case "filer-les":
      return <IkonFil str={16} />;
    case "filer-skriv":
      return <IkonFilEndre str={16} />;
    case "kommandoer":
      return <IkonTerminal str={16} />;
    case "lovdata":
      return <IkonLov str={16} />;
    case "nettsider":
      return <IkonGlobus str={16} />;
    case "sprakvask":
      return <IkonVask str={16} />;
    case "ferdigheter":
      return <IkonFerdighet str={16} />;
    default:
      return <IkonHoyre str={16} />;
  }
}

/** Én verktøygruppe med bryter. Med `sperre` styrer tillatelsen bryteren: Den vises låst, og brukerens eget valg blir stående til neste gang. */
function Verktoyrad({ g, pa, sperre, endre }: { g: Verktoyvalg; pa: boolean; sperre?: Sperre | null; endre: (v: boolean) => void }) {
  const id = useId();
  const vist = sperre ? sperre.pa : pa;
  const laast = g.fast || !!sperre;
  const forklaring = g.fast ? "Er alltid på" : sperre ? sperre.grunn : g.beskrivelse;
  return (
    <li className={`pl-rad-enkel${vist ? "" : " av"}${laast ? " laast" : ""}`}>
      <span className="pl-rad-ikon">{verktoyikon(g)}</span>
      <label className="pl-rad-tekst" htmlFor={id} title={sperre ? `${g.beskrivelse} ${sperre.grunn}` : g.beskrivelse}>
        {g.navn}
      </label>
      {sperre && <IkonLas str={14} className="pl-rad-las" aria-hidden="true" />}
      <Bryter id={id} pa={vist} endre={endre} etikett={sperre ? `${g.navn}: ${sperre.grunn}` : g.navn} disabled={laast} title={forklaring} />
    </li>
  );
}

/* ---------- Kjøringshistorikk ---------- */

function Historikk({ oppgaveId, tidssone, puls }: { oppgaveId: string; tidssone?: string; puls: number }) {
  const [kjoringer, settKjoringer] = useState<Kjoring[] | null>(null);
  const [feil, settFeil] = useState("");
  const idTittel = useId();

  const last = useCallback(
    () =>
      planlagtApi
        .kjoringer(oppgaveId, 20)
        .then((r) => {
          settKjoringer(r.kjoringer);
          settFeil("");
        })
        .catch((e: Error) => settFeil(e.message)),
    [oppgaveId],
  );
  useEffect(() => {
    void last();
  }, [last]);
  useEtterPuls(puls, () => void last());

  const avbryt = async (k: Kjoring) => {
    try {
      await planlagtApi.avbryt(k.id);
    } catch (e) {
      settFeil((e as Error).message);
    }
    void last();
  };

  return (
    <section className="pl-historikk-seksjon" aria-labelledby={idTittel}>
      <h2 className="pl-seksjonstittel" id={idTittel}>
        Siste kjøringer
      </h2>
      {feil && (
        <p className="pl-feil" role="alert">
          {feil}
        </p>
      )}
      {!kjoringer ? (
        !feil && (
          <div className="pl-laster liten">
            <span className="spinner" aria-label="Laster" />
          </div>
        )
      ) : kjoringer.length === 0 ? (
        <p className="pl-tom-tekst liten">Ingen kjøringer ennå.</p>
      ) : (
        <ul className="pl-historikk">
          {kjoringer.map((k) => (
            <li key={k.id}>
              <Prikkliste klasse="pl-kjoring-linje">
                {[
                  <Statusmerke key="s" k={k} />,
                  <span key="t" title={UTLOSNING[k.utlost]}>
                    {formaterTidspunkt(k.start, tidssone)}
                  </span>,
                  k.status !== "kjorer" && k.slutt ? varighet(k.start, k.slutt) : null,
                  k.utlost !== "plan" ? <span key="u" className="pl-utlost">{UTLOSNING[k.utlost]}</span> : null,
                  k.oktId ? (
                    <a key="a" href={`#/samtale/${encodeURIComponent(k.oktId)}`} title="Åpne samtalen">
                      Åpne
                    </a>
                  ) : null,
                  k.status === "kjorer" ? (
                    <button key="b" type="button" className="pl-lenkeknapp" onClick={() => void avbryt(k)}>
                      Stopp
                    </button>
                  ) : null,
                ]}
              </Prikkliste>
              {k.status === "ferdig" && k.sammendrag && (
                <p className="pl-sammendrag" title={k.sammendrag}>
                  {k.sammendrag}
                </p>
              )}
              {k.status !== "ferdig" && k.feil && (
                <p className="pl-sammendrag pl-kjoring-feil" title={k.feil}>
                  {k.feil}
                </p>
              )}
              {k.avslatt?.length ? (
                <p className="pl-avslatt-linje">
                  <Avslatt liste={k.avslatt} />
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
