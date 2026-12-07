/*
 * Visningsrammen: figurer og agentens HTML-sider vises bare i en
 * `<iframe sandbox="allow-scripts">` fra visningstjeneren, aldri i Leivs egen opprinnelse.
 *
 * - `src` bygges av `visAdresse` (bare `/vis/figur/…` og `/vis/html/…` på visningstjeneren). Aldri `srcdoc`, `blob:` eller
 *   `data:`, og ingen `allow`, `allowfullscreen`, `csp` eller `credentialless`.
 * - Håndtrykket: ved `load` lages en `MessageChannel`. `port1` flyttes til Workeren (ramme.worker.ts) før første melding,
 *   og rammen får `port2` med «leiv-kanal». Hovedtråden leser aldri en melding fra rammen: Workeren tolker alt og sender
 *   bare små, kontrollerte objekter hit. Til rammen sendes bare temaet (gjennom Workeren).
 * - Den eneste `message`-lytteren på `window` (`vindusmelding`) sammenligner bare `e.source` og teller. Mer enn 20
 *   meldinger i sekundet fra én ramme fjerner rammen.
 * - Vakthunden er i Workeren (`klar` innen 10 s og livstegn minst hvert 5. sekund). Kommer ikke `load` innen 10 s, stopper
 *   rammen her. En stoppet ramme startes aldri på nytt av seg selv: kortet viser «Visningen svarte ikke og ble stoppet»
 *   med «Last inn på nytt».
 * - Stillbilde først: rammen lages når kortet er synlig (minst 25 %), budsjettet har plass (budsjett.ts) og nettleseren er
 *   Chromium. Ellers står «Start» på stillbildet. En ramme som har vært usynlig i 30 s, fjernes.
 * - Fokusvakten (fokusvakt.ts) gir fokus tilbake til Leiv når en ramme tar tastaturet uten at brukeren ba om det.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { visningsstatus } from "../filvisning/figurklient";
import type { Filinfo, Filvisningsstatus, Parameterverdier } from "../filvisning/typer";
import "../stiler/visning.css";
import { gyldigVissti, huskVert, lesHusketVert, nesteVert, velgVert, visAdresse, type Tema } from "./adresse";
import { budsjett, USYNLIG_MS, type Plass } from "./budsjett";
import { fokusvakt } from "./fokusvakt";
import { GRENSER, RAMME_SANDBOX } from "./protokoll";
import type { TilHovedtraad } from "./ramme.worker";

/* =====================================================================
   Workeren og meldingene (felles for alle rammer)
   ===================================================================== */

type Stoppgrunn = "svarer-ikke" | "for-mange-meldinger" | "ugyldig";
type Lytter = (m: TilHovedtraad) => void;

const lyttere = new Map<string, Lytter>();
let arbeider: Worker | undefined;

/** Meldingen fra Workeren (vår egen kode), kontrollert igjen før den brukes. */
function fraArbeider(m: unknown): TilHovedtraad | null {
  if (!m || typeof m !== "object") return null;
  const x = m as Record<string, unknown>;
  if (typeof x.id !== "string") return null;
  switch (x.type) {
    case "klar":
      return x.art === "figur" || x.art === "html" ? { id: x.id, type: "klar", art: x.art } : null;
    case "hoyde":
      return typeof x.px === "number" && Number.isFinite(x.px) ? { id: x.id, type: "hoyde", px: x.px } : null;
    case "parametre":
      return x.verdier && typeof x.verdier === "object" ? { id: x.id, type: "parametre", verdier: x.verdier as Parameterverdier } : null;
    case "feil":
      return typeof x.melding === "string" ? { id: x.id, type: "feil", melding: x.melding.slice(0, GRENSER.tekstMaks) } : null;
    case "sperret":
      return typeof x.direktiv === "string" ? { id: x.id, type: "sperret", direktiv: x.direktiv.slice(0, GRENSER.direktivMaks) } : null;
    case "stopp":
      return x.grunn === "svarer-ikke" || x.grunn === "for-mange-meldinger" || x.grunn === "ugyldig" ? { id: x.id, type: "stopp", grunn: x.grunn } : null;
    default:
      return null;
  }
}

/** Workeren startes første gang en ramme trengs. Krasjer den, stoppes alle rammer, og neste ramme starter en ny. */
function hentArbeider(): Worker {
  if (arbeider) return arbeider;
  const w = new Worker(new URL("./ramme.worker.ts", import.meta.url), { type: "module", name: "leiv-rammer" });
  w.onmessage = (e: MessageEvent) => {
    const m = fraArbeider(e.data);
    if (m) lyttere.get(m.id)?.(m);
  };
  const krasj = () => {
    if (arbeider !== w) return;
    arbeider = undefined;
    w.terminate();
    for (const [id, f] of [...lyttere]) f({ id, type: "stopp", grunn: "svarer-ikke" });
    lyttere.clear();
  };
  w.onerror = krasj;
  w.onmessageerror = krasj;
  arbeider = w;
  return w;
}

/* ---------- Meldinger fra rammene til window: bare avsender og antall ---------- */

interface Vindustelling {
  vindu: Window | null;
  sekund: number;
  antall: number;
  stopp(grunn: Stoppgrunn): void;
}
const vinduer = new Set<Vindustelling>();
let vinduslytter = false;

/** Den eneste lytteren på `window` for rammene. Leser aldri innholdet i meldingen, bare hvem som sendte den. */
function vindusmelding(e: MessageEvent): void {
  for (const v of vinduer) {
    if (!v.vindu || v.vindu !== e.source) continue;
    const sekund = Math.floor(Date.now() / 1000);
    if (sekund !== v.sekund) {
      v.sekund = sekund;
      v.antall = 0;
    }
    if (++v.antall > GRENSER.vindusmeldingerPerSekund) v.stopp("for-mange-meldinger");
    return;
  }
}

function tellVindu(v: Vindustelling): () => void {
  if (!vinduslytter) {
    window.addEventListener("message", vindusmelding);
    vinduslytter = true;
  }
  vinduer.add(v);
  return () => {
    vinduer.delete(v);
  };
}

/* =====================================================================
   Tema, nettleser og status
   ===================================================================== */

/** Temaet Leiv vises i nå: `data-tema` på <html>, ellers systemet. */
export function gjeldendeTema(): Tema {
  if (typeof document === "undefined") return "lys";
  const satt = document.documentElement.dataset.tema;
  if (satt === "mork" || satt === "lys") return satt;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "mork" : "lys";
}

/** Følger temaet (`data-tema` og `prefers-color-scheme`). */
export function useTema(): Tema {
  const [tema, settTema] = useState<Tema>(gjeldendeTema);
  useEffect(() => {
    const oppdater = () => settTema(gjeldendeTema());
    const mo = new MutationObserver(oppdater);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", oppdater);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", oppdater);
    };
  }, []);
  return tema;
}

/** Chromium (også Electron): rammen er en egen prosess, så den kan lages av seg selv. Andre nettlesere venter på «Start». */
export function erChromium(): boolean {
  const merker = (navigator as { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands;
  return Boolean(merker?.some((m) => m.brand === "Chromium"));
}

/** Statusen for visningstjeneren, hentet én gang per minutt. Undefined til den er hentet. */
export function useVisningsstatus(): Filvisningsstatus | undefined {
  const [s, settS] = useState<Filvisningsstatus>();
  useEffect(() => {
    let aktiv = true;
    void visningsstatus().then((v) => aktiv && settS(v));
    return () => {
      aktiv = false;
    };
  }, []);
  return s;
}

/** Har en ramme fått `klar` fra den første verten? Da virker den, og vi bytter aldri vert. */
let forsteVertVirker = false;

const sesjon = () => {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
};

/* =====================================================================
   Rammen
   ===================================================================== */

export type Rammetilstand = { type: "feil"; melding: string } | { type: "stoppet" } | { type: "tastatur" };

export const RAMMETEKST = {
  start: "Start",
  startTittel: "Kjøres uten nett og uten tilgang til Leiv",
  feil: "Kunne ikke tegne figuren",
  stoppet: "Visningen svarte ikke og ble stoppet",
  lastInn: "Last inn på nytt",
  tastatur: "Visningen prøvde å ta tastaturet og ble stoppet",
  bruk: "Bruk visningen",
  sperret: "Henting fra nettet er sperret",
} as const;

/** Høyden i kortet og panelet. */
export const HOYDE_MIN = 160;
export const HOYDE_KORT = 480;

/** Klemmer høyden rammen ber om, inn mellom min og maks. */
export function klemHoyde(px: number, min: number, maks: number): number {
  const m = Math.max(min, maks);
  return Math.round(Math.min(m, Math.max(min, Number.isFinite(px) ? px : min)));
}

export interface VisningsrammeProps {
  info: Filinfo;
  art: "figur" | "html";
  plass: Plass;
  /** Tittelen i rammens `title` (uten «Figur: »/«Interaktiv side: »). */
  tittel: string;
  /** Høyst så høy. Kortet: 480 px. Panelet: 85 % av flaten. */
  hoydeMaks?: number;
  hoydeMin?: number;
  /** Høyden før rammen har sagt noe (stillbildets høyde, når den er kjent). */
  hoydeStart?: number;
  /** Verdiene i menyene i figuren (for eksport). */
  onParametre?(v: Parameterverdier): void;
  /** Stillbildet (PNG) som vises før rammen lages, og når den ikke kan lages. */
  stillbilde?: ReactNode;
  /** Lages rammen av seg selv når kortet er synlig? Standard ja. */
  auto?: boolean;
  /** Rammen er levende og har sagt `klar`, eller ikke lenger. */
  onLevende?(levende: boolean): void;
  /** Selve `<iframe>` (for «Lagre bilde»). */
  rammeRef?(el: HTMLIFrameElement | null): void;
  klasse?: string;
}

let teller = 0;

export function Visningsramme({
  info,
  art,
  plass,
  tittel,
  hoydeMaks = HOYDE_KORT,
  hoydeMin = HOYDE_MIN,
  hoydeStart,
  onParametre,
  stillbilde,
  auto = true,
  onLevende,
  rammeRef,
  klasse = "",
}: VisningsrammeProps) {
  const reactId = useId();
  const [id] = useState(() => `${reactId.replace(/[^A-Za-z0-9]/g, "")}-${++teller}`);
  const status = useVisningsstatus();
  const tema = useTema();
  const boks = useRef<HTMLDivElement>(null);
  const ramme = useRef<HTMLIFrameElement | null>(null);
  const [levende, settLevende] = useState(false);
  const [klar, settKlar] = useState(false);
  const [tilstand, settTilstand] = useState<Rammetilstand | null>(null);
  const [sperret, settSperret] = useState(false);
  const [hoyde, settHoyde] = useState<number | undefined>(undefined);
  const [last, settLast] = useState(0);
  const [vert, settVert] = useState<string | null>(null);
  const rid = useRef<string | null>(null);
  const provdNeste = useRef(false);
  const fikkKlar = useRef(false);
  const synlig = useRef(false);
  const parametreRef = useRef(onParametre);
  parametreRef.current = onParametre;
  const levendeRef = useRef(onLevende);
  levendeRef.current = onLevende;
  const temaRef = useRef(tema);
  temaRef.current = tema;

  const egenVert = typeof location === "undefined" ? "" : location.hostname;
  const kanKjores = Boolean(status?.visning) && gyldigVissti(info.vis, art);
  const valgtVert = status ? vert ?? velgVert(status, egenVert, lesHusketVert(sesjon())) : null;
  // Adressen bygges én gang per lasting, så et temabytte ikke laster rammen på nytt (temaet sendes gjennom porten).
  const src = useRef<{ nokkel: string; url: string | null }>({ nokkel: "", url: null });
  const nokkel = `${info.vis}|${valgtVert}|${last}`;
  if (src.current.nokkel !== nokkel && status) {
    src.current = { nokkel, url: kanKjores ? visAdresse(status, info.vis, temaRef.current, { egenVert, vert: valgtVert ?? undefined }) : null };
  }
  const url = src.current.url;
  const maks = Math.max(hoydeMin, hoydeMaks);

  useEffect(() => {
    levendeRef.current?.(levende && klar);
  }, [levende, klar]);

  /* ---------- Budsjettet: plass når kortet er synlig ---------- */
  useEffect(() => budsjett.meld(id, plass, settLevende), [id, plass]);

  const vilAuto = auto && kanKjores && !tilstand && erChromium();
  useEffect(() => {
    const el = boks.current;
    if (!el) return;
    let usynligTid: ReturnType<typeof setTimeout> | undefined;
    const sett = (s: boolean) => {
      synlig.current = s;
      budsjett.settSynlig(id, s);
      clearTimeout(usynligTid);
      if (s) {
        if (vilAuto) budsjett.onsk(id);
      } else {
        // Usynlig i 30 s: rammen fjernes (prosessen avsluttes), og stillbildet kommer tilbake.
        usynligTid = setTimeout(() => {
          if (!synlig.current) budsjett.slipp(id);
        }, USYNLIG_MS);
      }
    };
    if (typeof IntersectionObserver === "undefined") {
      sett(true);
      return;
    }
    const io = new IntersectionObserver((e) => sett(e.some((x) => x.isIntersecting && x.intersectionRatio >= 0.25)), { threshold: [0, 0.25, 0.5, 1] });
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(usynligTid);
    };
  }, [id, vilAuto]);

  /* ---------- Stopp: rammen fjernes og kortet sier hvorfor ---------- */
  const stopp = useCallback(
    (grunn: Stoppgrunn) => {
      // vis.localhost svarte aldri (navnet virker kanskje ikke på denne maskinen): prøv den neste verten én gang.
      if (grunn === "svarer-ikke" && !fikkKlar.current && !forsteVertVirker && !provdNeste.current && status && valgtVert) {
        const neste = nesteVert(status, egenVert, valgtVert);
        if (neste) {
          provdNeste.current = true;
          huskVert(sesjon(), neste);
          settVert(neste);
          settKlar(false);
          return;
        }
      }
      settTilstand({ type: "stoppet" });
      budsjett.slipp(id);
    },
    [id, status, valgtVert, egenVert],
  );
  const stoppRef = useRef(stopp);
  stoppRef.current = stopp;

  /* ---------- Rammen lever: lasting, håndtrykk og vakthund ---------- */
  const synligRamme = levende && Boolean(url) && !(tilstand && tilstand.type !== "tastatur");
  useEffect(() => {
    if (!synligRamme) {
      settKlar(false);
      return;
    }
    // Kommer ikke `load` innen 10 s (et skript som henger før siden er lest), stoppes rammen.
    const t = setTimeout(() => {
      if (!rid.current) stoppRef.current("svarer-ikke");
    }, GRENSER.klarInnenMs);
    return () => {
      clearTimeout(t);
      if (rid.current) {
        lyttere.delete(rid.current);
        arbeider?.postMessage({ type: "fjern", id: rid.current });
        rid.current = null;
      }
    };
  }, [synligRamme, url]);

  const vedLast = useCallback(() => {
    const el = ramme.current;
    const vindu = el?.contentWindow;
    if (!el || !vindu) return;
    // Ny lasting gir ny kanal, og den gamle porten lukkes.
    if (rid.current) {
      lyttere.delete(rid.current);
      arbeider?.postMessage({ type: "fjern", id: rid.current });
    }
    const ny = `${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    rid.current = ny;
    settKlar(false);
    lyttere.set(ny, (m) => {
      if (rid.current !== ny) return;
      switch (m.type) {
        case "klar":
          fikkKlar.current = true;
          if (!provdNeste.current) forsteVertVirker = true;
          settKlar(true);
          // Temaet kan ha endret seg etter at adressen ble laget.
          arbeider?.postMessage({ type: "tema", id: ny, tema: temaRef.current });
          return;
        case "hoyde":
          settHoyde(m.px);
          return;
        case "parametre":
          parametreRef.current?.(m.verdier);
          return;
        case "feil":
          if (art === "figur") {
            settTilstand({ type: "feil", melding: m.melding });
            budsjett.slipp(id);
          }
          return;
        case "sperret":
          settSperret(true);
          return;
        case "stopp":
          stoppRef.current(m.grunn);
          return;
      }
    });
    const kanal = new MessageChannel();
    hentArbeider().postMessage({ type: "ny", id: ny, port: kanal.port1 }, [kanal.port1]);
    vindu.postMessage("leiv-kanal", "*", [kanal.port2]);
  }, [id, art]);

  // Tellingen av meldinger til window og fokusvakten følger selve <iframe>.
  const settRamme = useCallback(
    (el: HTMLIFrameElement | null) => {
      ramme.current = el;
      rammeRef?.(el);
    },
    [rammeRef],
  );
  useLayoutEffect(() => {
    const el = ramme.current;
    if (!synligRamme || !el) return;
    const telling: Vindustelling = { vindu: el.contentWindow, sekund: -1, antall: 0, stopp: (g) => stoppRef.current(g) };
    const avTelling = tellVindu(telling);
    const avVakt = fokusvakt().registrer(id, el, () => settTilstand({ type: "tastatur" }));
    return () => {
      avTelling();
      avVakt();
    };
  }, [synligRamme, url, id]);

  // Temaet sendes når det byttes (rammen tegner på nytt).
  useEffect(() => {
    if (klar && rid.current) arbeider?.postMessage({ type: "tema", id: rid.current, tema });
  }, [tema, klar]);

  /* ---------- Knappene ---------- */
  const start = () => {
    settTilstand(null);
    settSperret(false);
    settLast((n) => n + 1);
    budsjett.start(id);
  };
  const brukVisningen = () => {
    settTilstand(null);
    fokusvakt().frigi(id);
  };

  /* ---------- Tegning ---------- */
  const visRamme = synligRamme && url;
  const hoydeNaa = klemHoyde(hoyde ?? hoydeStart ?? (art === "figur" ? 360 : 320), hoydeMin, maks);
  const visStillbilde = !visRamme || !klar;
  const kanStarte = kanKjores && !levende && (!tilstand || tilstand.type === "feil");
  const tittelTekst = art === "figur" ? `Figur: ${tittel}` : `Interaktiv side: ${tittel}`;

  return (
    <div ref={boks} className={`vr${visRamme && klar ? " levende" : ""}${klasse ? ` ${klasse}` : ""}`} data-plass={plass}>
      {visStillbilde && (
        <div className="vr-stillbilde">
          {stillbilde}
          {kanStarte && !tilstand && (
            <button type="button" className="knapp liten vr-start" title={RAMMETEKST.startTittel} onClick={start}>
              <IkonStart />
              {RAMMETEKST.start}
            </button>
          )}
        </div>
      )}
      {visRamme && (
        <iframe
          key={nokkel}
          ref={settRamme}
          className={`vr-ramme${klar ? "" : " laster"}`}
          sandbox={RAMME_SANDBOX}
          src={url}
          referrerPolicy="no-referrer"
          title={tittelTekst}
          data-ramme-id={id}
          style={{ height: hoydeNaa } as CSSProperties}
          onLoad={vedLast}
        />
      )}
      {tilstand?.type === "feil" && (
        <p className="vr-tilstand" role="status" title={tilstand.melding}>
          {RAMMETEKST.feil}
        </p>
      )}
      {tilstand?.type === "stoppet" && (
        <p className="vr-tilstand" role="status">
          <span>{RAMMETEKST.stoppet}</span>
          <button type="button" className="knapp tekst liten" onClick={start}>
            {RAMMETEKST.lastInn}
          </button>
        </p>
      )}
      {tilstand?.type === "tastatur" && (
        <p className="vr-tilstand" role="status">
          <span>{RAMMETEKST.tastatur}</span>
          <button type="button" className="knapp tekst liten" onClick={brukVisningen}>
            {RAMMETEKST.bruk}
          </button>
        </p>
      )}
      {sperret && visRamme && (
        <p className="vr-tilstand" role="status">
          {RAMMETEKST.sperret}
        </p>
      )}
    </div>
  );
}

/** ▶ på «Start». */
function IkonStart() {
  return (
    <svg className="ikon" width={14} height={14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

export default Visningsramme;
