import type { Sprakvaskutkast } from "./sider/Sprakvask";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { api, type Oktsammendrag, type Prosjekt, type Status } from "./api";
import { Logo, Ordmerke } from "./komponenter/Felles";
import {
  IkonPluss, IkonFerdighet, IkonKurs, IkonLov, IkonVask, IkonInnstillinger, IkonSok, IkonKalender, IkonKobling, IkonMappe, IkonMeny, IkonSidepanel, IkonPil2, IkonSamtale, IkonInfo,
} from "./komponenter/Ikoner";
import { Samtale } from "./sider/Samtale";
import type { ForrigeSide } from "./sider/OmLeiv";
import { Varselmeldinger } from "./komponenter/Varselmeldinger";
import { Flerevalg } from "./komponenter/samtale/svar/Meny";
import { BekreftSlettProsjekt, EndreProsjektnavn, type Prosjekthandling } from "./komponenter/Prosjekthandlinger";
import { KONFIG_ENDRET_HENDELSE } from "./modellkatalog";
import { erPlanlagt, sisteKjoringer } from "./komponenter/samtaleliste";
import { caseAdresse } from "./kurscase"; // Case (kurscase)
import { lesKurscase } from "./komponenter/samtale/caselinje-logikk"; // Case (kurscase)
import { TILBAKEMELDING_HENDELSE, apneTilbakemelding } from "./tilbakemelding-apne";
import { lyttPaVilkar, vilkarGodtatt } from "./vilkar";

/* Sidene utenom samtalen lastes først når de åpnes (egne filer i bygget, så hovedpakken holder seg liten). */
const Vilkar = lazy(() => import("./sider/Vilkar").then((m) => ({ default: m.Vilkar })));
const Veiviser = lazy(() => import("./sider/Veiviser").then((m) => ({ default: m.Veiviser })));
const Ferdigheter = lazy(() => import("./sider/Ferdigheter").then((m) => ({ default: m.Ferdigheter })));
const Kurs = lazy(() => import("./sider/Kurs").then((m) => ({ default: m.Kurs })));
const Lovsok = lazy(() => import("./sider/Lovsok").then((m) => ({ default: m.Lovsok })));
const Sprakvask = lazy(() => import("./sider/Sprakvask").then((m) => ({ default: m.Sprakvask })));
const Innstillinger = lazy(() => import("./sider/Innstillinger").then((m) => ({ default: m.Innstillinger })));
const Planlagt = lazy(() => import("./sider/Planlagt").then((m) => ({ default: m.Planlagt })));
const Koblinger = lazy(() => import("./sider/Koblinger").then((m) => ({ default: m.Koblinger })));
const ProsjektSide = lazy(() => import("./sider/Prosjekt").then((m) => ({ default: m.ProsjektSide })));
const Sok = lazy(() => import("./sider/Sok").then((m) => ({ default: m.Sok })));
const OmLeiv = lazy(() => import("./sider/OmLeiv").then((m) => ({ default: m.OmLeiv })));
/* «Gi tilbakemelding» åpnes fra sidepanelet, Innstillinger › Om og «Om Leiv» (apneTilbakemelding i tilbakemelding-apne.ts). */
const Tilbakemelding = lazy(() => import("./komponenter/Tilbakemelding").then((m) => ({ default: m.Tilbakemelding })));

/** Mens en side lastes: en rolig, tom flate (ingen spinner som blinker forbi). */
function Laster({ mork = false }: { mork?: boolean }) {
  return <div className={mork ? "side-laster mork" : "side-laster"} aria-busy="true" />;
}

export type Rute =
  // Case (kurscase): `kurscase` åpner forsiden med casen (#/?case=<id>&del=<n>).
  | { side: "samtale"; id?: string; prosjektId?: string; kurscase?: { id: string; del?: number } }
  | { side: "prosjekt"; id: string }
  | { side: "sok" }
  | { side: "planlagt"; id?: string }
  | { side: "koblinger" }
  | { side: "ferdigheter" }
  | { side: "kurs"; id?: string; snutt?: string }
  | { side: "lov" }
  | { side: "vask" }
  | { side: "innstillinger"; del?: string }
  /** `fra: "innstillinger"` når siden er åpnet fra Innstillinger › Om, så tilbakelenken går dit. */
  | { side: "om"; fra?: "innstillinger" };

export function lesRute(hash = location.hash): Rute {
  const [sti, sporring = ""] = hash.replace(/^#/, "").split("?");
  const [, side, id] = sti.split("/");
  const d = id ? decodeURIComponent(id) : undefined;
  const q = new URLSearchParams(sporring);
  switch (side) {
    case "prosjekt": return d ? { side, id: d } : { side: "samtale" };
    case "sok": return { side };
    case "planlagt": return { side, id: d };
    case "koblinger": return { side };
    case "ferdigheter": return { side };
    case "kurs": {
      // #/kurs/snutt/<id> er forfattervisningen av en film. Ellers er id en modul eller «retning».
      const [, , forste, snutt] = sti.split("/");
      return forste === "snutt" && snutt ? { side, snutt: decodeURIComponent(snutt) } : { side, id: d };
    }
    case "lov": return { side };
    case "vask": return { side };
    case "innstillinger": return { side, del: d };
    case "om": return q.get("fra") === "innstillinger" ? { side, fra: "innstillinger" } : { side };
    default: {
      // Case (kurscase): #/?case=<id>&del=<n> fra «Start case». En id som ikke passer, gir en vanlig forside.
      const kurscase = side === "samtale" ? undefined : lesKurscase(q);
      return { side: "samtale", id: side === "samtale" ? d : undefined, prosjektId: q.get("prosjekt") ?? undefined, ...(kurscase ? { kurscase } : {}) };
    }
  }
}

export function ruteTilHash(r: Rute): string {
  switch (r.side) {
    case "samtale":
      if (!r.id && r.kurscase) return caseAdresse(r.kurscase.id, r.kurscase.del); // Case (kurscase)
      return r.id ? `#/samtale/${r.id}` : r.prosjektId ? `#/?prosjekt=${encodeURIComponent(r.prosjektId)}` : "#/";
    case "prosjekt":
      return `#/prosjekt/${encodeURIComponent(r.id)}`;
    case "kurs":
      if (r.snutt) return `#/kurs/snutt/${encodeURIComponent(r.snutt)}`;
      return r.id ? `#/kurs/${encodeURIComponent(r.id)}` : "#/kurs";
    case "planlagt":
      return r.id ? `#/${r.side}/${encodeURIComponent(r.id)}` : `#/${r.side}`;
    case "innstillinger":
      return r.del ? `#/innstillinger/${r.del}` : "#/innstillinger";
    case "om":
      return r.fra ? `#/om?fra=${r.fra}` : "#/om";
    default:
      return `#/${r.side}`;
  }
}

export interface Navigasjon {
  ga: (r: Rute) => void;
  /** Sjekkes ved sending: adressen kan ha endret seg før React har vist den nye siden. */
  erGjeldende: () => boolean;
  /** Start ny samtale med ferdig utfylt tekst i skrivefeltet (valgfritt i et prosjekt). `send` sender teksten med en gang; `ferdighet` legges som brikke over feltet. */
  nySamtaleMed: (tekst: string, prosjektId?: string, valg?: { send?: boolean; ferdighet?: string }) => void;
  /** Mobil: åpne sidepanelet (meny, prosjekter og samtaler). */
  visSamtaleliste: () => void;
  /** Oppdater samtalelisten (etter ny melding, ny samtale osv.). */
  oppdaterOkter: () => void;
  /** Oppdater prosjektlisten. */
  oppdaterProsjekter: () => void;
}

const ER_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** Ctrl/Cmd + Shift + O: ny samtale (Ctrl/Cmd + N er reservert av nettleseren). Ctrl/Cmd + K: søk. */
const SNARVEI_NY = ER_MAC ? "⇧⌘O" : "Ctrl+Shift+O";
const SNARVEI_SOK = ER_MAC ? "⌘K" : "Ctrl+K";

export const MENY: { side: Rute["side"]; tekst: string; ikon: ReactNode; snarvei?: string }[] = [
  { side: "sok", tekst: "Søk", ikon: <IkonSok />, snarvei: SNARVEI_SOK },
  { side: "planlagt", tekst: "Planlagt", ikon: <IkonKalender /> },
  { side: "koblinger", tekst: "Koblinger", ikon: <IkonKobling /> },
  { side: "ferdigheter", tekst: "Ferdigheter", ikon: <IkonFerdighet /> },
  { side: "lov", tekst: "Lovsøk", ikon: <IkonLov /> },
  { side: "vask", tekst: "Språkvask", ikon: <IkonVask /> },
  { side: "kurs", tekst: "Lær å bruke Leiv", ikon: <IkonKurs /> },
  { side: "om", tekst: "Om Leiv", ikon: <IkonInfo /> },
];

/** Fanetittel per side. Samtalesiden setter tittelen selv, prosjektsiden får prosjektnavnet. */
const SIDETITTEL: Partial<Record<Rute["side"], string>> = {
  ...Object.fromEntries(MENY.map((m) => [m.side, m.tekst])),
  innstillinger: "Innstillinger",
};

/** Smal skjerm (≤ 860 px): sidepanelet er en skuff. Samme grense som i skall.css. */
const SMAL_SKJERM = "(max-width: 860px)";
function useSmalSkjerm(): boolean {
  const [smal, settSmal] = useState(() => typeof matchMedia === "function" && matchMedia(SMAL_SKJERM).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(SMAL_SKJERM);
    const ved = () => settSmal(mq.matches);
    ved();
    mq.addEventListener("change", ved);
    return () => mq.removeEventListener("change", ved);
  }, []);
  return smal;
}

function lesLagret(nokkel: string): string | null {
  try {
    return localStorage.getItem(nokkel);
  } catch {
    return null;
  }
}
function lagre(nokkel: string, verdi: string) {
  try {
    localStorage.setItem(nokkel, verdi);
  } catch {}
}

export function App() {
  const [status, settStatus] = useState<Status | null>(null);
  const [feil, settFeil] = useState("");
  const [rute, settRute] = useState<Rute>(lesRute);
  const [okter, settOkter] = useState<Oktsammendrag[]>([]);
  const [prosjekter, settProsjekter] = useState<Prosjekt[]>([]);
  const [aktive, settAktive] = useState<string[]>([]);
  const [venter, settVenter] = useState<string[]>([]);
  const [utkast, settUtkast] = useState("");
  const [sendUtkast, settSendUtkast] = useState(false);
  const [utkastFerdighet, settUtkastFerdighet] = useState("");
  const sprakvaskutkast = useRef<Sprakvaskutkast | null>(null);
  const [skuffApen, settSkuffApen] = useState(false);
  const [visTilbakemelding, settVisTilbakemelding] = useState(false);
  const [prosjekthandling, settProsjekthandling] = useState<{ prosjekt: Prosjekt; handling: Prosjekthandling } | null>(null);
  const [sammenslatt, settSammenslatt] = useState(() => lesLagret("leiv-sidepanel") === "lukket");
  const [prosjekterHentet, settProsjekterHentet] = useState(false);
  /** Prosjekt-id-er som samtaler peker på, men som ikke finnes (prosjektet er slettet). */
  const [foreldrelose, settForeldrelose] = useState<ReadonlySet<string>>(() => new Set());
  const sjekkerProsjekter = useRef(false);
  const smal = useSmalSkjerm();
  const skuff = smal && skuffApen;
  const menyKnapp = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  const oppdaterStatus = useCallback(() => api.hent<Status>("/status").then(settStatus).catch((e: Error) => settFeil(e.message)), []);
  const oppdaterOkter = useCallback(
    () =>
      api
        .hent<{ okter: Oktsammendrag[]; aktive: string[]; venter: string[] }>("/okter")
        .then((r) => {
          settOkter(r.okter);
          settAktive(r.aktive);
          settVenter(r.venter ?? []);
        })
        .catch(() => {}),
    [],
  );
  const oppdaterProsjekter = useCallback(
    () =>
      api
        .hent<{ prosjekter: Prosjekt[] }>("/prosjekter")
        .then((r) => {
          settProsjekter(r.prosjekter);
          settProsjekterHentet(true);
        })
        .catch(() => {}),
    [],
  );

  useEffect(() => {
    void oppdaterStatus();
    const ved = () => {
      settRute(lesRute());
      settSkuffApen(false);
    };
    window.addEventListener("hashchange", ved);
    // En modell lagt til fra modellkatalogen (velgeren, veiviseren, Kontoer): hent status på nytt.
    const konfigEndret = () => void oppdaterStatus();
    window.addEventListener(KONFIG_ENDRET_HENDELSE, konfigEndret);
    // Serveren avviste et kall fordi vilkårene ikke er godtatt (for eksempel fra en fane som var åpen fra før):
    // status sier det samme, og vilkårssiden vises.
    const slutt = lyttPaVilkar(() => void oppdaterStatus());
    return () => {
      window.removeEventListener("hashchange", ved);
      window.removeEventListener(KONFIG_ENDRET_HENDELSE, konfigEndret);
      slutt();
    };
  }, [oppdaterStatus]);

  // Samtaler og prosjekter hentes først når vilkårene er godtatt. Før det avviser serveren kallene.
  const vilkarOk = vilkarGodtatt(status);
  useEffect(() => {
    if (!vilkarOk) return;
    void oppdaterOkter();
    void oppdaterProsjekter();
    const t = setInterval(() => void oppdaterOkter(), 4000);
    return () => clearInterval(t);
  }, [vilkarOk, oppdaterOkter, oppdaterProsjekter]);

  // Siden brukeren var på før «Om Leiv», så tilbakelenken der går dit og heter det samme (åpnet fra sidepanelet).
  // Samtaler og prosjekter har ikke noe fast navn, og da heter lenken «Tilbake». Tom når #/om ble åpnet direkte.
  const forrigeSide = useRef<ForrigeSide | undefined>(undefined);
  useEffect(() => {
    if (rute.side !== "om") forrigeSide.current = { adresse: ruteTilHash(rute), navn: SIDETITTEL[rute.side] };
  }, [rute]);

  // «Gi tilbakemelding» kan åpnes fra flere steder (apneTilbakemelding).
  useEffect(() => {
    const apne = () => {
      settSkuffApen(false);
      settVisTilbakemelding(true);
    };
    window.addEventListener(TILBAKEMELDING_HENDELSE, apne);
    return () => window.removeEventListener(TILBAKEMELDING_HENDELSE, apne);
  }, []);

  // Ctrl/Cmd + Shift + O: ny samtale. Ctrl/Cmd + K: søk.
  useEffect(() => {
    const tast = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === "o") {
        e.preventDefault();
        location.hash = "#/";
      } else if (!e.shiftKey && k === "k") {
        e.preventDefault();
        location.hash = "#/sok";
      }
    };
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
  }, []);

  // En samtale kan peke på et prosjekt som ikke (lenger) finnes – f.eks. slettet mens samtalen arbeidet,
  // eller opprettet i en annen fane. Hent prosjektene på nytt; finnes det fortsatt ikke, vises samtalen
  // blant Samtaler i stedet for å forsvinne fra sidepanelet.
  useEffect(() => {
    if (!prosjekterHentet || sjekkerProsjekter.current) return;
    const kjente = new Set(prosjekter.map((p) => p.id));
    const ukjente = [...new Set(okter.flatMap((o) => (o.prosjektId && !kjente.has(o.prosjektId) && !foreldrelose.has(o.prosjektId) ? [o.prosjektId] : [])))];
    if (!ukjente.length) return;
    sjekkerProsjekter.current = true;
    api
      .hent<{ prosjekter: Prosjekt[] }>("/prosjekter")
      .then((r) => {
        settProsjekter(r.prosjekter);
        const finnes = new Set(r.prosjekter.map((p) => p.id));
        const borte = ukjente.filter((id) => !finnes.has(id));
        if (borte.length) settForeldrelose((f) => new Set([...f, ...borte]));
      })
      .catch(() => {})
      .finally(() => {
        sjekkerProsjekter.current = false;
      });
  }, [okter, prosjekter, prosjekterHentet, foreldrelose]);

  // Fanetittel: «Søk – Leiv», «Byggesak Storgata – Leiv» … (samtalesiden setter sin egen).
  const sidetittel =
    rute.side === "samtale" ? null : rute.side === "prosjekt" ? (rute.id === "ny" ? "Nytt prosjekt" : prosjekter.find((p) => p.id === rute.id)?.navn ?? "") : SIDETITTEL[rute.side] ?? "";
  useEffect(() => {
    if (sidetittel === null) return;
    document.title = sidetittel ? `${sidetittel} – Leiv` : "Leiv";
  }, [sidetittel]);

  // Venter Leiv på deg et sted, står antallet først i fanetittelen: «(1) Søk – Leiv».
  // Følger med når andre sider (samtalen) endrer tittelen.
  const antallVenter = venter.length;
  useEffect(() => {
    const merk = () => {
      const ren = document.title.replace(/^\(\d+\) /, "");
      const ny = antallVenter ? `(${antallVenter}) ${ren}` : ren;
      if (document.title !== ny) document.title = ny;
    };
    merk();
    const tittel = document.querySelector("title");
    if (!tittel || typeof MutationObserver === "undefined") return;
    const obs = new MutationObserver(merk);
    obs.observe(tittel, { childList: true, characterData: true, subtree: true });
    return () => obs.disconnect();
  }, [antallVenter]);

  // Skuffen (smal skjerm) er en modal: fokus inn ved åpning, Tab holdes inne, Esc lukker, fokus tilbake til Meny ved lukking.
  const varApen = useRef(false);
  useEffect(() => {
    if (skuff) {
      varApen.current = true;
      panel.current?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus({ preventScroll: true });
      const tast = (e: KeyboardEvent) => {
        if (e.defaultPrevented) return;
        if (e.key === "Escape") {
          e.preventDefault();
          settSkuffApen(false);
          return;
        }
        // Tab og Shift+Tab går i ring i skuffen (innholdet bak er inert).
        const rot = panel.current;
        if (e.key !== "Tab" || !rot) return;
        const alle = [...rot.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter((el) => el.getClientRects().length > 0);
        if (!alle.length) return;
        const aktiv = document.activeElement;
        if (e.shiftKey && (aktiv === alle[0] || !rot.contains(aktiv))) {
          e.preventDefault();
          alle[alle.length - 1].focus();
        } else if (!e.shiftKey && (aktiv === alle[alle.length - 1] || !rot.contains(aktiv))) {
          e.preventDefault();
          alle[0].focus();
        }
      };
      document.addEventListener("keydown", tast);
      return () => document.removeEventListener("keydown", tast);
    }
    if (!varApen.current) return;
    varApen.current = false;
    // Bare når fokus ble liggende i den lukkede skuffen (eller falt ut) – ikke når en ny side har tatt fokus.
    const aktiv = document.activeElement;
    if (!aktiv || aktiv === document.body || panel.current?.contains(aktiv)) menyKnapp.current?.focus({ preventScroll: true });
  }, [skuff]);

  // Fra smal til bred skjerm: ingen skuff å holde åpen.
  useEffect(() => {
    if (!smal) settSkuffApen(false);
  }, [smal]);

  const nav: Navigasjon = {
    erGjeldende: () => ruteTilHash(lesRute()) === ruteTilHash(rute),
    ga: (r) => {
      location.hash = ruteTilHash(r);
    },
    nySamtaleMed: (tekst, prosjektId, valg) => {
      settUtkast(tekst);
      settSendUtkast(!!valg?.send && !!tekst.trim());
      settUtkastFerdighet(valg?.ferdighet ?? "");
      location.hash = ruteTilHash({ side: "samtale", prosjektId });
    },
    visSamtaleliste: () => settSkuffApen(true),
    oppdaterOkter: () => void oppdaterOkter(),
    oppdaterProsjekter: () => void oppdaterProsjekter(),
  };

  if (feil && !status) {
    return (
      <main className="tom-tilstand" style={{ paddingTop: 120 }}>
        <Logo str={44} />
        {/* Sidens eneste overskrift, så h1 (axe). Samme utseende som h3 i .tom-tilstand. */}
        <h1 style={{ margin: "16px 0 4px", fontSize: 16, letterSpacing: "-0.015em" }}>Fikk ikke kontakt med Leiv</h1>
        <button className="knapp" onClick={() => location.reload()}>Prøv igjen</button>
      </main>
    );
  }
  if (!status) {
    return (
      <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
        <Logo str={48} />
      </div>
    );
  }

  // Brukervilkårene før alt annet: nye brukere, brukere med fullført oppsett og introduksjonen.
  if (!vilkarOk) {
    return (
      <Suspense fallback={<Laster mork />}>
        <Vilkar modus="godta" status={status} oppdater={oppdaterStatus} />
      </Suspense>
    );
  }

  const lesIntroduksjon = status.konfig.oppsettFullfort && rute.side === "innstillinger" && rute.del === "introduksjon";
  if (!status.konfig.oppsettFullfort || lesIntroduksjon) {
    return (
      <Suspense fallback={<Laster mork />}>
        <Veiviser
          status={status}
          oppdater={oppdaterStatus}
          lukkIntroduksjon={lesIntroduksjon ? () => nav.ga({ side: "innstillinger", del: "om" }) : undefined}
          ferdig={async (tilKurs) => {
            await api.send("/konfig", { oppsettFullfort: true });
            await oppdaterStatus();
            nav.ga(tilKurs ? { side: "kurs" } : { side: "samtale" });
          }}
        />
      </Suspense>
    );
  }

  const byttSammenslatt = () => {
    settSammenslatt((v) => {
      lagre("leiv-sidepanel", v ? "apent" : "lukket");
      return !v;
    });
  };
  const lukkProsjekthandling = () => {
    settProsjekthandling(null);
    if (smal) requestAnimationFrame(() => menyKnapp.current?.focus({ preventScroll: true }));
  };

  const venterTekst = venter.length ? ` – ${venter.length} venter på deg` : "";

  return (
    <div className={`app${sammenslatt ? " sammenslatt" : ""}`}>
      {!skuff && (
        <a
          className="hopp-lenke"
          href="#innhold"
          onClick={(e) => {
            // Ikke endre adressen (#innhold er ingen rute) – bare flytt fokus.
            e.preventDefault();
            document.getElementById("innhold")?.focus();
          }}
        >
          Hopp til innhold
        </a>
      )}
      <Sidepanel
        rute={rute}
        okter={okter}
        prosjekter={prosjekter}
        foreldrelose={foreldrelose}
        aktive={aktive}
        venter={venter}
        status={status}
        smal={smal}
        apen={skuffApen}
        lukk={() => settSkuffApen(false)}
        sammenslatt={sammenslatt}
        byttSammenslatt={byttSammenslatt}
        panel={panel}
        velgProsjekthandling={(prosjekt, handling) => {
          settSkuffApen(false);
          settProsjekthandling({ prosjekt, handling });
        }}
      />
      {skuffApen && <div className="skuff-bakgrunn" onClick={() => settSkuffApen(false)} />}

      <main className="hovedinnhold" id="innhold" tabIndex={-1} inert={skuff}>
        <div className="mobiltopp">
          <button
            ref={menyKnapp}
            className={`knapp tekst ikonknapp${venter.length ? " venter-merke" : ""}`}
            onClick={() => settSkuffApen(true)}
            aria-label={`Meny${venterTekst}`}
            title={`Meny${venterTekst}`}
            aria-expanded={skuff}
            aria-controls="sidepanel"
          >
            <IkonMeny />
          </button>
          <a className="merke" href="#/" aria-label="Leiv – ny samtale">
            <Logo str={24} />
            <span className="merke-navn"><Ordmerke hoyde={17} /></span>
          </a>
          <a className="knapp tekst ikonknapp" href="#/" aria-label="Ny samtale" title="Ny samtale">
            <IkonPluss />
          </a>
        </div>
        {rute.side === "samtale" && (
          <Samtale
            // Case (kurscase): en annen case gir en ny forside.
            key={rute.id ?? `ny-${rute.prosjektId ?? ""}-${rute.kurscase ? `${rute.kurscase.id}-${rute.kurscase.del ?? 0}` : ""}`}
            id={rute.id}
            prosjektId={rute.prosjektId}
            prosjekter={prosjekterHentet ? prosjekter : null}
            kurscase={rute.kurscase} // Case (kurscase)
            status={status}
            utkast={utkast}
            sendUtkast={sendUtkast}
            utkastFerdighet={utkastFerdighet}
            bruktUtkast={() => {
              settUtkast("");
              settSendUtkast(false);
              settUtkastFerdighet("");
            }}
            nav={nav}
            oppdaterStatus={oppdaterStatus}
          />
        )}
        <Suspense fallback={<Laster />}>
        {rute.side === "prosjekt" && <ProsjektSide key={rute.id} id={rute.id} status={status} nav={nav} okter={okter} sidenavn={prosjekter.find((p) => p.id === rute.id)?.navn} />}
        {rute.side === "sok" && <Sok okter={okter} prosjekter={prosjekter} nav={nav} />}
        {rute.side === "planlagt" && <Planlagt id={rute.id} status={status} nav={nav} />}
        {rute.side === "koblinger" && <Koblinger />}
        {rute.side === "ferdigheter" && <Ferdigheter nav={nav} />}
        {rute.side === "kurs" && <Kurs id={rute.id} snutt={rute.snutt} nav={nav} />}
        {rute.side === "lov" && <Lovsok status={status} oppdater={oppdaterStatus} />}
        {rute.side === "vask" && <Sprakvask status={status} utkast={sprakvaskutkast} />}
        {rute.side === "innstillinger" && <Innstillinger status={status} oppdater={oppdaterStatus} del={rute.del} />}
        {rute.side === "om" && <OmLeiv fra={rute.fra} tilbake={forrigeSide.current} versjon={status.versjon} />}
        </Suspense>
      </main>
      {visTilbakemelding && (
        <Suspense fallback={null}>
          <Tilbakemelding status={status} lukk={() => settVisTilbakemelding(false)} />
        </Suspense>
      )}
      {prosjekthandling?.handling === "navn" && (
        <EndreProsjektnavn
          prosjekt={prosjekthandling.prosjekt}
          lukk={lukkProsjekthandling}
          lagret={() => {
            lukkProsjekthandling();
            void oppdaterProsjekter();
          }}
        />
      )}
      {prosjekthandling?.handling === "slett" && (
        <BekreftSlettProsjekt
          prosjekt={prosjekthandling.prosjekt}
          lukk={lukkProsjekthandling}
          slettet={() => {
            const id = prosjekthandling.prosjekt.id;
            lukkProsjekthandling();
            void oppdaterProsjekter();
            void oppdaterOkter();
            if (rute.side === "prosjekt" && rute.id === id) nav.ga({ side: "samtale" });
          }}
        />
      )}
      <Varselmeldinger />
    </div>
  );
}

/* ---------- Sidepanelet: Leiv øverst, meny, prosjekter og samtaler ---------- */
export function Sidepanel({ rute, okter, prosjekter, foreldrelose, aktive, venter, status, smal, apen, lukk, sammenslatt, byttSammenslatt, panel, velgProsjekthandling }: {
  rute: Rute;
  okter: Oktsammendrag[];
  prosjekter: Prosjekt[];
  foreldrelose: ReadonlySet<string>;
  aktive: string[];
  venter: string[];
  status: Status;
  smal: boolean;
  apen: boolean;
  lukk: () => void;
  sammenslatt: boolean;
  byttSammenslatt: () => void;
  panel: RefObject<HTMLElement | null>;
  velgProsjekthandling: (prosjekt: Prosjekt, handling: Prosjekthandling) => void;
}) {
  const [visAlle, settVisAlle] = useState(false);
  const [visPlanlagte, settVisPlanlagte] = useState(false);
  const valgtOkt = rute.side === "samtale" ? rute.id : undefined;
  // Samtaler i et prosjekt står under prosjektet. Peker en samtale på et prosjekt som ikke finnes, står den her.
  // Kjøringer av planlagte oppgaver står ikke blant samtalene, men under oppgaven i Planlagt og i en sammenfoldet gruppe.
  const { samtaler, planlagte } = useMemo(() => {
    const kjente = new Set(prosjekter.map((p) => p.id));
    const her = okter.filter((o) => !o.prosjektId || (foreldrelose.has(o.prosjektId) && !kjente.has(o.prosjektId)));
    return { samtaler: her.filter((o) => !erPlanlagt(o)), planlagte: sisteKjoringer(her.filter(erPlanlagt), valgtOkt) };
  }, [okter, prosjekter, foreldrelose, valgtOkt]);
  const synlige = visAlle ? samtaler : samtaler.slice(0, 30);
  const iPlanlagt = planlagte.some((o) => o.id === valgtOkt);
  const planlagteApen = visPlanlagte || iPlanlagt;
  const planlagtVenter = planlagte.some((o) => venter.includes(o.id));
  const planlagtArbeider = planlagte.some((o) => aktive.includes(o.id));
  // Samtaler i et prosjekt står ikke i samtalelisten: vis tilstanden deres (og hvor du er) på prosjektet.
  const valgtProsjekt =
    rute.side === "prosjekt" ? rute.id : rute.side === "samtale" ? (rute.id ? okter.find((o) => o.id === rute.id)?.prosjektId : rute.prosjektId) : undefined;
  const borealisKlar = status.konfig.borealis.aktiv && status.borealis.installert;
  const borealisTekst = borealisKlar ? "NB Borealis er klar" : "NB Borealis er ikke i bruk";
  // Sammenslått panel viser ikke samtalene: den røde prikken flytter til knappen som viser panelet igjen.
  const visPanelTekst = `Vis sidepanelet${venter.length ? ` – ${venter.length} venter på deg` : ""}`;
  const lukket = smal && !apen;

  return (
    <aside
      ref={panel}
      id="sidepanel"
      className={`sidepanel${apen ? " apen" : ""}`}
      aria-label="Meny"
      // Smal skjerm: lukket skuff er utenfor rekkevidde for tastatur og skjermleser, åpen skuff er en modal.
      inert={lukket}
      role={smal ? "dialog" : undefined}
      aria-modal={smal && apen ? true : undefined}
    >
      <div className="sidepanel-topp">
        <a className="merke" href="#/" onClick={lukk} title="Leiv" aria-label="Leiv – ny samtale">
          <Logo str={30} />
          <span className="merke-navn"><Ordmerke hoyde={22} /></span>
        </a>
        <button
          type="button"
          className={`knapp tekst ikonknapp liten sammenslaa${sammenslatt && venter.length ? " venter-merke" : ""}`}
          onClick={byttSammenslatt}
          aria-label={sammenslatt ? visPanelTekst : "Skjul sidepanelet"}
          title={sammenslatt ? visPanelTekst : "Skjul sidepanelet"}
        >
          <IkonSidepanel />
        </button>
      </div>

      <nav className="meny-hoved" aria-label="Hovedmeny">
        <a href="#/" className={`menypunkt ny${rute.side === "samtale" && !rute.id ? " aktiv" : ""}`} onClick={lukk} title={`Ny samtale (${SNARVEI_NY})`} aria-keyshortcuts={ER_MAC ? "Meta+Shift+O" : "Control+Shift+O"}>
          <span className="pluss-sirkel"><IkonPluss /></span>
          <span className="tekst">Ny samtale</span>
        </a>
        {MENY.map((m) => (
          <a key={m.side} href={ruteTilHash({ side: m.side } as Rute)} className={`menypunkt${rute.side === m.side ? " aktiv" : ""}`} aria-current={rute.side === m.side ? "page" : undefined} onClick={lukk} title={m.snarvei ? `${m.tekst} (${m.snarvei})` : m.tekst}>
            {m.ikon}
            <span className="tekst">{m.tekst}</span>
          </a>
        ))}
      </nav>

      <div className="sidepanel-lister">
        <section className="liste-seksjon">
          <div className="liste-hode">
            <h2>Prosjekter</h2>
            <a className="knapp tekst ikonknapp liten" href="#/prosjekt/ny" onClick={lukk} aria-label="Nytt prosjekt" title="Nytt prosjekt">
              <IkonPluss />
            </a>
          </div>
          {prosjekter.map((p) => {
            const ider = okter.filter((o) => o.prosjektId === p.id).map((o) => o.id);
            const valgt = valgtProsjekt === p.id;
            return (
              <div key={p.id} className={`sidepanel-prosjekt${valgt ? " aktiv" : ""}`}>
                <a href={`#/prosjekt/${p.id}`} className={`listepunkt${valgt ? " aktiv" : ""}`} onClick={lukk} aria-current={rute.side === "prosjekt" && valgt ? "page" : undefined} title={p.mappe}>
                  <IkonMappe />
                  <span className="tekst">{p.navn}</span>
                  {ider.some((id) => venter.includes(id)) ? (
                    <span className="prikk rod" role="img" aria-label="Venter på deg" title="Venter på deg" />
                  ) : ider.some((id) => aktive.includes(id)) ? (
                    <span className="spinner" role="img" aria-label="Arbeider" title="Arbeider" />
                  ) : null}
                </a>
                <Flerevalg
                  etikett={`Flere valg for ${p.navn}`}
                  punkter={[
                    { etikett: "Endre navn", gjor: () => velgProsjekthandling(p, "navn") },
                    { etikett: "Slett prosjekt", gjor: () => velgProsjekthandling(p, "slett") },
                  ]}
                />
              </div>
            );
          })}
        </section>

        {samtaler.length > 0 && (
          <section className="liste-seksjon">
            <div className="liste-hode">
              <h2>Samtaler</h2>
            </div>
            {synlige.map((o) => (
              <a key={o.id} href={`#/samtale/${o.id}`} className={`listepunkt samtalepunkt${valgtOkt === o.id ? " aktiv" : ""}`} onClick={lukk} aria-current={valgtOkt === o.id ? "page" : undefined} title={o.tittel}>
                <span className="tekst">{o.tittel}</span>
                {venter.includes(o.id) ? (
                  <span className="prikk rod" role="img" aria-label="Venter på deg" title="Venter på deg" />
                ) : aktive.includes(o.id) ? (
                  <span className="spinner" role="img" aria-label="Arbeider" title="Arbeider" />
                ) : null}
              </a>
            ))}
            {samtaler.length > synlige.length && (
              <button type="button" className="listepunkt mer" onClick={() => settVisAlle(true)}>Vis alle</button>
            )}
          </section>
        )}

        {planlagte.length > 0 && (
          <section className="liste-seksjon">
            <div className="liste-hode">
              <h2>
                <button
                  type="button"
                  className={`liste-fold${planlagteApen ? " apen" : ""}`}
                  aria-expanded={planlagteApen}
                  aria-controls="planlagte-kjoringer"
                  onClick={() => settVisPlanlagte(!planlagteApen)}
                  title="Siste kjøring av hver planlagte oppgave. Alle kjøringene står under oppgaven i Planlagt."
                >
                  Planlagte kjøringer
                  <IkonPil2 className="ikon" />
                </button>
              </h2>
              {!planlagteApen && planlagtVenter ? (
                <span className="prikk rod" role="img" aria-label="Venter på deg" title="Venter på deg" />
              ) : !planlagteApen && planlagtArbeider ? (
                <span className="spinner" role="img" aria-label="Arbeider" title="Arbeider" />
              ) : null}
            </div>
            {planlagteApen && (
              <div id="planlagte-kjoringer">
                {planlagte.map((o) => (
                  <a key={o.id} href={`#/samtale/${o.id}`} className={`listepunkt samtalepunkt${valgtOkt === o.id ? " aktiv" : ""}`} onClick={lukk} aria-current={valgtOkt === o.id ? "page" : undefined} title={o.tittel}>
                    <span className="tekst">{o.tittel}</span>
                    {venter.includes(o.id) ? (
                      <span className="prikk rod" role="img" aria-label="Venter på deg" title="Venter på deg" />
                    ) : aktive.includes(o.id) ? (
                      <span className="spinner" role="img" aria-label="Arbeider" title="Arbeider" />
                    ) : null}
                  </a>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <div className="sidepanel-bunn">
        {/* Åpner et vindu. Leiv sender ingenting selv (docs/personvern.md#tilbakemelding). */}
        <button
          type="button"
          className="menypunkt"
          onClick={() => {
            lukk();
            apneTilbakemelding();
          }}
          title="Gi tilbakemelding"
          aria-label="Gi tilbakemelding"
          aria-haspopup="dialog"
        >
          <IkonSamtale />
          <span className="tekst">Gi tilbakemelding</span>
        </button>
        {/* Navnet er alltid «Innstillinger» (også sammenslått, når teksten er skjult); Borealis-statusen er beskrivelsen. */}
        <a
          href="#/innstillinger"
          className={`menypunkt${rute.side === "innstillinger" ? " aktiv" : ""}`}
          onClick={lukk}
          title="Innstillinger"
          aria-label="Innstillinger"
          aria-describedby="borealis-status"
          aria-current={rute.side === "innstillinger" ? "page" : undefined}
        >
          <IkonInnstillinger />
          <span className="tekst">Innstillinger</span>
          <span id="borealis-status" className={`prikk ${borealisKlar ? "nordlys" : "av"} borealis-prikk`} role="img" title={borealisTekst} aria-label={borealisTekst} />
        </a>
      </div>
    </aside>
  );
}
