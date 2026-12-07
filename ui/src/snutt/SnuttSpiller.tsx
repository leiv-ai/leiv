/** @jsxRuntime automatic */
/* =====================================================================
   Spilleren for filmene (snuttene i koden). Lastes med lazy() fra Lær-sidene:
     const SnuttSpiller = lazy(() => import("../snutt/SnuttSpiller"));
     <SnuttSpiller id="01-forste-oppdrag" overtittel="1 · Kom i gang" teller="Film 1 av 2" neste={{ tittel, ga }} />

   Spilleren har:
   - plakat med rund spill-knapp, «Fra start» når du har sett et stykke før, spill/pause og tidslinje med kapitler
   - kapittelmeny, «Tekst» (tekstversjonen), ⋯ med hastighet (0,75× · 1× · 1,25×) og hurtigtaster, fullskjerm
     (også pseudo-fullskjerm der elementfullskjerm mangler, som på iPhone)
   - smal visning under 560 px: bildeteksten står i en tekstlinje under bildet
   - stillbildemodus ved prefers-reduced-motion: ett bilde per kapittel, «Spill av» spiller med redusert bevegelse
   - hurtigtastene virker bare når fokus er i spilleren
   - bare én spiller spiller om gangen, og filmen settes på pause når den er mindre enn 25 % synlig eller fanen skjules
   - lyd (lydspor.ts): bakgrunnsmusikk og lydeffekter, aldri før brukeren trykker ▶. Én knapp (M) slår lyden av og på,
     og valget huskes til neste film. Lyden følger klokken ved pause, hopp, kapitler og hastighet

   Spilleren eier klokken: t = t0 + (nå − start) × hastighet i requestAnimationFrame, og motor.tegn(t).
   React rendrer bare kromen når tilstanden endres (spiller/pause, kapittel, tekst). Tiden i kontrollene
   og tidslinjen skrives direkte til DOM.
   ===================================================================== */

import "../stiler/snutt.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { kallApi } from "../api";
import { IkonFullskjerm, IkonFullskjermAv, IkonHake, IkonKryss, IkonListe, IkonOppdater, IkonPause, IkonPil2, IkonSpill } from "../komponenter/Ikoner";
import type { Snutt } from "./format";
import { lagMotor, type Motor } from "./motor";
import { lastPrimitiver, typerI } from "./primitiver/index";
import { TEKSTLAGBOKS } from "./regioner";
import { clamp, kapittelVed, plakatFor, scenetider, sceneVed, stillbildeFor } from "./tid";
import { klokkeslett, kortVarighet, varighetTekst, type Transkripsjon as Tekstspor } from "./tekstspor";
import { Tidslinje, type Tidsstyring } from "./Tidslinje";
import { Transkripsjon } from "./Transkripsjon";
import { kapitteltekster, Stillbilder } from "./Stillbilder";
import { lydvalg } from "./lyd";
import { musikkFor } from "./lydfiler";
import { lagLydspor, type Lydspor } from "./lydspor";

export interface SnuttSpillerProps {
  /** Filmens id (filnavnet i kurs/snutter/ uten .json). */
  id: string;
  /** Tittelkortets overtittel: «1 · Kom i gang» (plassen i retningen og modulens korttittel). */
  overtittel?: string;
  /** Tittelkortets teller: «Film 1 av 2». Brukes også i aria-label. */
  teller?: string;
  /** Neste film i modulen: «Neste film ›» når filmen er slutt. */
  neste?: { tittel: string; ga: () => void };
  /** Filmen direkte (render-siden og forfattervisningen). Uten den hentes /api/kurs/snutter/<id>. */
  snutt?: Snutt;
}

/* ---------- Hjelpere ---------- */

const HASTIGHETER = [0.75, 1, 1.25] as const;
const BILDE = 1 / 30;
const hastighetTekst = (h: number) => `${String(h).replace(".", ",")}×`;

type Lasting =
  | { status: "laster" }
  | { status: "feil"; tekst: string; prov?: boolean; liste?: string[] }
  | { status: "ok"; snutt: Snutt };

/**
 * Er filmen gyldig og i et format denne Leiv kan vise? Valideringsfeilene vises bare i utvikling.
 * Valideringen og primitivene filmen bruker, ligger i egne biter og lastes her, samtidig.
 */
async function vurder(kilde: unknown, tekst?: string): Promise<Lasting> {
  const s = kilde as Snutt | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.scener)) return { status: "feil", tekst: "Filmen kunne ikke vises." };
  if (typeof s.format === "number" && s.format > 1) return { status: "feil", tekst: "Denne filmen krever en nyere versjon av Leiv." };
  const [{ valider, meldingTilTekst }] = await Promise.all([import("./valider"), lastPrimitiver(typerI(s))]);
  const v = valider(tekst ?? s);
  if (v.feil.length) return { status: "feil", tekst: "Filmen kunne ikke vises.", liste: import.meta.env.DEV ? v.feil.map(meldingTilTekst) : undefined };
  return { status: "ok", snutt: s };
}

const POSISJON = (id: string) => `leiv.snutt.${id}`;
/** Posisjonen fra sist, når den er mellom 5 s og slutten − 5 s. */
function lesPosisjon(id: string, varighet: number): number | null {
  try {
    const t = Number(localStorage.getItem(POSISJON(id)));
    return Number.isFinite(t) && t > 5 && t < varighet - 5 ? t : null;
  } catch {
    return null;
  }
}
function lagrePosisjon(id: string, t: number | null) {
  try {
    if (t === null || t < 1) localStorage.removeItem(POSISJON(id));
    else localStorage.setItem(POSISJON(id), t.toFixed(1));
  } catch {
    /* privat modus eller full lagring: posisjonen huskes ikke */
  }
}

/** Står scenen ved t på natthimmelen (tittel- og sluttkort)? Avgjør stilen på spill-knappen. */
function nattVed(snutt: Snutt, t: number): boolean {
  const tider = scenetider(snutt.scener);
  const sc = snutt.scener[sceneVed(tider, t)];
  return !!sc && (sc.bakgrunn === "natt" || sc.elementer.some((e) => e.type === "tittelkort" || e.type === "sluttkort"));
}

const reduserBevegelse = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Bare én spiller spiller om gangen. */
const spillere = new Set<{ pause(): void }>();

/** Høyttaler med lydbølger (lyden er på) eller med kryss (lyden er av). Samme strek som Ikoner.tsx. */
function IkonLyd({ av }: { av: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6.5 9H3.5v6h3l4.5 4V5Z" />
      {av ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18.4 6a8.5 8.5 0 0 1 0 12" />}
    </svg>
  );
}

function IkonPrikker() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5.5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="18.5" cy="12" r="1.5" />
    </svg>
  );
}

/* ---------- Popover-meny (kapitler og ⋯) ---------- */

function Popmeny({ apen, lukk, knapp, etikett, klasse, rolle = "menu", children }: {
  apen: boolean;
  /** `tilbake`: fokus tilbake til knappen (Esc og valg). */
  lukk: (tilbake: boolean) => void;
  knapp: RefObject<HTMLButtonElement | null>;
  etikett: string;
  klasse?: string;
  /** «menu» med menypunkter og piltaster, eller «dialog» (bare innhold, Esc lukker). */
  rolle?: "menu" | "dialog";
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!apen) return;
    const ned = (e: PointerEvent) => {
      const mal = e.target as Node;
      if (!el.current?.contains(mal) && !knapp.current?.contains(mal)) lukk(false);
    };
    document.addEventListener("pointerdown", ned, true);
    const forste =
      el.current?.querySelector<HTMLElement>('[aria-current="true"], [aria-checked="true"]') ?? el.current?.querySelector<HTMLElement>('[role^="menuitem"]') ?? el.current;
    forste?.focus({ preventScroll: true });
    return () => document.removeEventListener("pointerdown", ned, true);
  }, [apen, lukk, knapp]);
  if (!apen) return null;
  const tast = (e: ReactKeyboardEvent) => {
    const punkter = [...(el.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const i = punkter.indexOf(document.activeElement as HTMLElement);
    const til = (j: number) => punkter[(j + punkter.length) % punkter.length]?.focus();
    if (e.key === "Tab") {
      lukk(false);
      return;
    }
    // Ingen hurtigtaster fra spilleren mens menyen er åpen.
    e.stopPropagation();
    if (e.key === "Escape") lukk(true);
    else if (!punkter.length) return;
    else if (e.key === "ArrowDown") til(i + 1);
    else if (e.key === "ArrowUp") til(i < 0 ? -1 : i - 1);
    else if (e.key === "Home") til(0);
    else if (e.key === "End") til(-1);
    else return;
    e.preventDefault();
  };
  return (
    <div ref={el} className={`popover sn-pop${klasse ? ` ${klasse}` : ""}`} role={rolle} aria-label={etikett} tabIndex={-1} onKeyDown={tast}>
      {children}
    </div>
  );
}

const TASTER: [string, string][] = [
  ["Mellomrom / K", "Spill av eller pause"],
  ["← / →", "5 sekunder tilbake eller fram"],
  ["Shift + ← / →", "Forrige eller neste kapittel"],
  ["Home / End", "Start eller slutt"],
  ["1–6", "Kapittel 1–6"],
  [", / .", "Ett bilde tilbake eller fram på pause"],
  ["T", "Tekst"],
  ["M", "Lyd av eller på"],
  ["F", "Fullskjerm"],
  ["Esc", "Lukk menyen eller fullskjerm"],
];

/* ---------- Spilleren ---------- */

export default function SnuttSpiller(p: SnuttSpillerProps) {
  const [lasting, settLasting] = useState<Lasting>({ status: "laster" });
  const [forsok, settForsok] = useState(0);

  useEffect(() => {
    let aktiv = true;
    if (p.snutt) {
      void vurder(p.snutt).then((l) => aktiv && settLasting(l));
      return () => {
        aktiv = false;
      };
    }
    settLasting({ status: "laster" });
    kallApi(`/kurs/snutter/${encodeURIComponent(p.id)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const tekst = await r.text();
        let json: unknown;
        try {
          json = JSON.parse(tekst);
        } catch {
          if (aktiv) settLasting({ status: "feil", tekst: "Filmen kunne ikke vises.", liste: import.meta.env.DEV ? ["Fila er ikke gyldig JSON."] : undefined });
          return;
        }
        const l = await vurder(json, tekst);
        if (aktiv) settLasting(l);
      })
      .catch(() => aktiv && settLasting({ status: "feil", tekst: "Filmen kunne ikke lastes.", prov: true }));
    return () => {
      aktiv = false;
    };
  }, [p.id, p.snutt, forsok]);

  if (lasting.status === "ok") return <Spiller key={lasting.snutt.id} {...p} snutt={lasting.snutt} />;
  const etikett = p.teller ? `${p.teller}` : "Film";
  return (
    <figure className="sn-spiller" aria-label={etikett} aria-busy={lasting.status === "laster" || undefined} data-tilstand={lasting.status} data-snutt={p.id}>
      <div className="sn-ramme sn-ramme-tom">
        {lasting.status === "laster" ? (
          <div className="sn-midt">
            <span className="spinner" role="img" aria-label="Laster filmen" />
          </div>
        ) : (
          <div className="sn-midt sn-melding" role="status">
            <p>{lasting.tekst}</p>
            {lasting.liste && (
              <ul className="sn-valideringsfeil">
                {lasting.liste.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
            {lasting.prov && (
              <button type="button" className="knapp liten" onClick={() => settForsok((n) => n + 1)}>
                Prøv igjen
              </button>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}

type Tilstand = "klar" | "spiller" | "pause" | "slutt";

function Spiller({ snutt, id, overtittel, teller, neste }: SnuttSpillerProps & { snutt: Snutt }) {
  const v = snutt.varighet;
  const kapitler = snutt.kapitler;
  const reduser = useMemo(reduserBevegelse, []);
  const fortsett = useMemo(() => lesPosisjon(id, v), [id, v]);
  /** Tiden før første avspilling: posisjonen fra sist, ellers 0. Filmen starter alltid herfra, ikke fra plakatbildet. */
  const forsteTid = useMemo(() => (reduser ? stillbildeFor(snutt, 0) : fortsett ?? 0), [reduser, fortsett, snutt]);
  /** Bildet på plakaten: rammen fra sist, ellers filmens plakatbilde. */
  const plakatTid = useMemo(() => (reduser || fortsett !== null ? forsteTid : plakatFor(snutt)), [reduser, fortsett, forsteTid, snutt]);

  const figur = useRef<HTMLElement>(null);
  const ramme = useRef<HTMLDivElement>(null);
  const sceneEl = useRef<HTMLDivElement>(null);
  const tidEl = useRef<HTMLSpanElement>(null);
  const kontrollblokk = useRef<HTMLDivElement>(null);
  const tekstknapp = useRef<HTMLButtonElement>(null);
  const kapKnapp = useRef<HTMLButtonElement>(null);
  const merKnapp = useRef<HTMLButtonElement>(null);
  const fullKnapp = useRef<HTMLButtonElement>(null);
  /** Fokus som skal flyttes etter neste rendring (når knappen som hadde fokus, forsvinner). */
  const fokusEtter = useRef<(() => HTMLElement | null) | null>(null);
  const motorRef = useRef<Motor | null>(null);
  const tidslinje = useRef<Tidsstyring | null>(null);
  const klokke = useRef({ t: forsteTid, t0: 0, start: 0, spiller: false, raf: 0, hastighet: 1, sisteSek: -1, sisteLagret: 0, kapittel: kapittelVed(kapitler, forsteTid), varSpillende: false, bildetider: [] as number[], lett: false });

  const [klar, settKlar] = useState(false);
  const [motorFeil, settMotorFeil] = useState(false);
  const [tilstand, settTilstand] = useState<Tilstand>("klar");
  const [kapittel, settKapittel] = useState(klokke.current.kapittel);
  const [tekstApen, settTekstApen] = useState(false);
  const [aktiv, settAktiv] = useState<{ t: number; tekst: string } | null>(null);
  const [tekstspor, settTekstspor] = useState<Tekstspor | null>(null);
  const [smal, settSmal] = useState(false);
  /** Stillbildemodus: kapitlet som vises, eller null når filmen spilles. */
  const [stillbilde, settStillbilde] = useState<number | null>(reduser ? 0 : null);
  const [hastighet, settHastighet] = useState(1);
  const [fullskjerm, settFullskjerm] = useState<false | "ekte" | "pseudo">(false);
  const [meny, settMeny] = useState<null | "kapitler" | "mer" | "taster">(null);
  const [skjul, settSkjul] = useState(false);
  const [plakatNatt, settPlakatNatt] = useState(() => nattVed(snutt, plakatTid));
  /** Lyd av eller på: delt mellom spillerne og husket til neste film (localStorage). Standard på. */
  const lydPa = useSyncExternalStore(lydvalg.abonner, lydvalg.les, () => true);
  const lyd = useRef<Lydspor | null>(null);
  /** Kort beskjed til skjermlesere når M slår lyden av eller på (knappen sier det selv med aria-pressed). */
  const [lydMelding, settLydMelding] = useState("");
  const lydMeldingTid = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tilstandRef = useRef(tilstand);
  tilstandRef.current = tilstand;
  const menyRef = useRef(meny);
  menyRef.current = meny;
  const smalRef = useRef(false);
  const koble = useCallback((s: Tidsstyring | null) => {
    tidslinje.current = s;
  }, []);
  // Etter hver rendring: flytt fokus dit det er bedt om (knappen som hadde fokus, er borte, eller fullskjermen er lukket).
  useEffect(() => {
    const f = fokusEtter.current;
    if (!f) return;
    fokusEtter.current = null;
    f()?.focus();
  });

  /* ----- Tegning og klokke ----- */

  const tegn = useCallback(
    (tt: number) => {
      const k = klokke.current;
      const t = clamp(tt, 0, v);
      k.t = t;
      const m = motorRef.current;
      if (m && k.spiller && !k.lett) {
        // Er bildetiden over 12 ms i snitt over 30 bilder, slås uskarphet og skygger av (.sn-lett).
        const for_ = performance.now();
        m.tegn(t);
        k.bildetider.push(performance.now() - for_);
        if (k.bildetider.length > 30) k.bildetider.shift();
        if (k.bildetider.length === 30 && k.bildetider.reduce((a, b) => a + b, 0) / 30 > 12) {
          k.lett = true;
          sceneEl.current?.classList.add("sn-lett");
        }
      } else m?.tegn(t);
      tidslinje.current?.sett(t);
      const s = Math.floor(t + 1e-6);
      if (s !== k.sisteSek && tidEl.current) {
        k.sisteSek = s;
        tidEl.current.textContent = `${klokkeslett(t)} / ${klokkeslett(v)}`;
      }
      const ki = kapittelVed(kapitler, t);
      if (ki !== k.kapittel) {
        k.kapittel = ki;
        settKapittel(ki);
      }
    },
    [v, kapitler],
  );

  const stoppKlokke = useCallback(() => {
    const k = klokke.current;
    k.spiller = false;
    cancelAnimationFrame(k.raf);
    // Står klokken, står lyden (pause, slutt, dra i tidslinjen, stillbilder, filmen fjernes).
    lyd.current?.pause();
  }, []);

  const ramme_ = useCallback(
    (na: number) => {
      const k = klokke.current;
      if (!k.spiller) return;
      const t = k.t0 + Math.max(0, (na - k.start) / 1000) * k.hastighet;
      if (t >= v) {
        tegn(v);
        stoppKlokke();
        lagrePosisjon(id, null);
        settTilstand("slutt");
        return;
      }
      tegn(t);
      lyd.current?.tikk(t);
      if (na - k.sisteLagret > 2000) {
        k.sisteLagret = na;
        lagrePosisjon(id, t);
      }
      k.raf = requestAnimationFrame(ramme_);
    },
    [v, id, tegn, stoppKlokke],
  );

  const pause = useCallback(() => {
    const k = klokke.current;
    if (!k.spiller) return;
    stoppKlokke();
    lagrePosisjon(id, k.t);
    settTilstand("pause");
  }, [id, stoppKlokke]);

  const selv = useMemo(() => ({ pause }), [pause]);
  useEffect(() => {
    spillere.add(selv);
    return () => {
      spillere.delete(selv);
    };
  }, [selv]);

  const spill = useCallback(
    (fra?: number) => {
      if (!motorRef.current) return;
      for (const s of spillere) if (s !== selv) s.pause();
      const k = klokke.current;
      let t = fra ?? k.t;
      if (t >= v - 0.01) t = 0;
      k.t0 = t;
      k.start = performance.now();
      k.spiller = true;
      cancelAnimationFrame(k.raf);
      tegn(t);
      // Lyden starter her, i brukerens klikk eller tastetrykk (nettleserne krever det). Aldri før ▶.
      lyd.current?.spill(t, k.hastighet);
      k.raf = requestAnimationFrame(ramme_);
      settTilstand("spiller");
    },
    [v, selv, tegn, ramme_],
  );

  const hopp = useCallback(
    (tt: number) => {
      const k = klokke.current;
      const t = clamp(tt, 0, v);
      if (k.spiller) {
        k.t0 = t;
        k.start = performance.now();
        lyd.current?.hopp(t);
      }
      tegn(t);
      if (!k.spiller) settTilstand(t >= v - 1e-3 ? "slutt" : "pause");
    },
    [v, tegn],
  );

  /* ----- Motoren ----- */

  useEffect(() => {
    let avbrutt = false;
    let m: Motor | null = null;
    // Motoren lager sin egen React-rot med flushSync. Det kan ikke skje midt i Reacts commit, så vent til etter.
    queueMicrotask(() => {
      if (avbrutt || !sceneEl.current) return;
      try {
        m = lagMotor(snutt, sceneEl.current, { modus: "spiller", smal: smalRef.current, redusert: reduser, peker: !reduser, overtittel, teller });
      } catch {
        settMotorFeil(true);
        return;
      }
      motorRef.current = m;
      settTekstspor(m.transkripsjon());
      m.vedTekst((tekst) => settAktiv(tekst ? { t: klokke.current.t, tekst } : null));
      // Plakaten viser plakatbildet, men klokken og tidslinjen står på starttiden.
      const forste = () => (tilstandRef.current === "klar" ? m!.tegn(plakatTid) : tegn(klokke.current.t));
      forste();
      m.klar
        .then(() => {
          if (avbrutt) return;
          forste();
          settKlar(true);
        })
        .catch(() => !avbrutt && settMotorFeil(true));
    });
    return () => {
      avbrutt = true;
      const k = klokke.current;
      if (k.spiller || tilstandRef.current === "pause") lagrePosisjon(id, k.t);
      stoppKlokke();
      m?.fjern();
      motorRef.current = null;
    };
    // Motoren bygges én gang per film. Overtittel og teller står på tittelkortet fra start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snutt]);

  /* ----- Lyden ----- */

  // Lydsporet lages med filmen, men ingenting lages eller lastes før brukeren trykker ▶ (lydspor.ts).
  useEffect(() => {
    const l = lagLydspor(snutt, { musikk: musikkFor(snutt.id), redusert: reduser });
    l.settPa(lydvalg.les(), klokke.current.t);
    lyd.current = l;
    return () => {
      l.fjern();
      if (lyd.current === l) lyd.current = null;
    };
  }, [snutt, reduser]);
  // Valget kan endres i en annen spiller eller fane.
  useEffect(() => {
    lyd.current?.settPa(lydPa, klokke.current.t);
  }, [lydPa]);

  /** Lyd av eller på (knappen og M). Skjer i klikket, så lyden kan starte med en gang hvis filmen spiller. */
  const vekslLyd = useCallback(() => {
    const ny = !lydvalg.les();
    lyd.current?.settPa(ny, klokke.current.t);
    lydvalg.sett(ny);
    return ny;
  }, []);
  /** M med fokus et annet sted enn lydknappen: skjermleseren får beskjed om hva lyden er nå. */
  const meldLyd = useCallback((pa: boolean) => {
    clearTimeout(lydMeldingTid.current);
    settLydMelding(pa ? "Lyden er på" : "Lyden er av");
    lydMeldingTid.current = setTimeout(() => settLydMelding(""), 3000);
  }, []);
  useEffect(() => () => clearTimeout(lydMeldingTid.current), []);

  /* ----- Størrelse: skala, smal visning ----- */

  /** I fullskjerm ligger kontrollene over bildet. Mens de vises, løftes bildeteksten over tidslinjen (--sn-loft i scenepunkter). */
  const maalLoft = useCallback(() => {
    const f = figur.current;
    const r = ramme.current;
    const s = sceneEl.current;
    if (!f || !r || !s) return;
    const kontroller = f.classList.contains("fullskjerm") ? f.querySelector<HTMLElement>(".sn-kontrollblokk .sn-tidslinje, .sn-stillbilder .sn-kontroller") : null;
    const rr = r.getBoundingClientRect();
    const skala = rr.width / 1920;
    let loft = 0;
    if (kontroller && skala > 0) {
      const boks = TEKSTLAGBOKS.bildetekst ?? [160, 864, 1600, 160];
      const luft = 1080 - (boks[1] + boks[3]);
      loft = Math.max(0, Math.round((rr.bottom - kontroller.getBoundingClientRect().top + 8) / skala - luft));
    }
    s.style.setProperty("--sn-loft", String(loft));
  }, []);

  useLayoutEffect(() => {
    const f = figur.current;
    const r = ramme.current;
    if (!f || !r) return;
    const mal = () => {
      sceneEl.current?.style.setProperty("--sn-skala", String(r.clientWidth / 1920 || 0));
      smalRef.current = f.clientWidth > 0 && f.clientWidth < 560 && !document.fullscreenElement;
      settSmal(f.clientWidth > 0 && f.clientWidth < 560);
      maalLoft();
    };
    mal();
    const ro = new ResizeObserver(mal);
    ro.observe(f);
    ro.observe(r);
    return () => ro.disconnect();
  }, [maalLoft]);

  const smalVisning = smal && !fullskjerm;
  useLayoutEffect(maalLoft, [maalLoft, fullskjerm, stillbilde, klar]);
  useEffect(() => {
    motorRef.current?.settValg({ smal: smalVisning });
  }, [smalVisning, klar]);

  /* ----- Stillbildemodus ----- */

  useEffect(() => {
    const m = motorRef.current;
    if (!m) return;
    if (stillbilde !== null) {
      stoppKlokke();
      m.settValg({ redusert: true, peker: false });
      tegn(stillbildeFor(snutt, stillbilde));
    } else {
      m.settValg({ redusert: reduser, peker: true });
    }
  }, [stillbilde, klar, snutt, reduser, tegn, stoppKlokke]);

  const spillAvFraStillbilde = () => {
    const fra = kapitler[stillbilde ?? 0]?.start ?? 0;
    // Stillbildekontrollene forsvinner. Fokus til pauseknappen, så tastaturet fortsatt er i spilleren.
    if (figur.current?.contains(document.activeElement)) fokusEtter.current = () => figur.current?.querySelector<HTMLElement>(".sn-spillknapp") ?? figur.current;
    settStillbilde(null);
    motorRef.current?.settValg({ redusert: true, peker: true });
    spill(fra);
  };

  /* ----- Pause når filmen ikke synes ----- */

  useEffect(() => {
    const f = figur.current;
    if (!f) return;
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(([e]) => e && e.intersectionRatio < 0.25 && pause(), { threshold: [0, 0.25] }) : null;
    io?.observe(f);
    const synlig = () => document.hidden && pause();
    document.addEventListener("visibilitychange", synlig);
    return () => {
      io?.disconnect();
      document.removeEventListener("visibilitychange", synlig);
    };
  }, [pause]);

  /* ----- Hastighet ----- */

  useEffect(() => {
    const k = klokke.current;
    if (k.spiller) {
      k.t0 = k.t;
      k.start = performance.now();
    }
    k.hastighet = hastighet;
    lyd.current?.fart(hastighet);
  }, [hastighet]);

  /* ----- Fullskjerm ----- */

  useEffect(() => {
    const endret = () => {
      const d = document as Document & { webkitFullscreenElement?: Element | null };
      const er = (document.fullscreenElement ?? d.webkitFullscreenElement) === figur.current;
      settFullskjerm((f) => (er ? "ekte" : f === "ekte" ? false : f));
    };
    document.addEventListener("fullscreenchange", endret);
    document.addEventListener("webkitfullscreenchange", endret);
    return () => {
      document.removeEventListener("fullscreenchange", endret);
      document.removeEventListener("webkitfullscreenchange", endret);
    };
  }, []);

  // Pseudo-fullskjerm: siden under rulles ikke.
  useEffect(() => {
    if (fullskjerm !== "pseudo") return;
    document.documentElement.classList.add("sn-helskjerm-apen");
    figur.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !figur.current?.contains(e.target as Node)) settFullskjerm(false);
    };
    document.addEventListener("keydown", esc);
    return () => {
      document.documentElement.classList.remove("sn-helskjerm-apen");
      document.removeEventListener("keydown", esc);
    };
  }, [fullskjerm]);

  const lukkFullskjerm = useCallback(async () => {
    if (fullskjerm === "ekte") {
      const d = document as Document & { webkitExitFullscreen?: () => void };
      try {
        await (document.exitFullscreen ? document.exitFullscreen() : d.webkitExitFullscreen?.());
      } catch {
        /* allerede ute */
      }
    }
    settFullskjerm(false);
  }, [fullskjerm]);

  const vekslFullskjerm = useCallback(async () => {
    if (fullskjerm) return lukkFullskjerm();
    const f = figur.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }) | null;
    if (!f) return;
    const d = document as Document & { webkitFullscreenEnabled?: boolean };
    if ((document.fullscreenEnabled || d.webkitFullscreenEnabled) && (f.requestFullscreen || f.webkitRequestFullscreen)) {
      try {
        await (f.requestFullscreen ? f.requestFullscreen() : f.webkitRequestFullscreen!());
        // Fokus på filmen (som i pseudo-fullskjermen): hurtigtastene virker, og kontrollene kan skjules mens filmen spiller.
        f.focus({ preventScroll: true });
        try {
          await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.("landscape");
        } catch {
          /* ikke telefon, eller nettleseren sier nei */
        }
        return;
      } catch {
        /* faller tilbake til pseudo-fullskjerm */
      }
    }
    settFullskjerm("pseudo");
  }, [fullskjerm, lukkFullskjerm]);

  // Kontrollene skjules etter 2,5 s uten aktivitet mens filmen spiller i fullskjerm (aldri på pause eller med tastaturfokus der).
  const skjulTid = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aktivitet = useCallback(() => {
    settSkjul(false);
    clearTimeout(skjulTid.current);
    if (!fullskjerm) return;
    skjulTid.current = setTimeout(() => {
      const k = kontrollblokk.current;
      const fokus = k?.querySelector(":focus-visible");
      // Pekeren over kontrollene holder dem framme (bare med mus: på berøringsskjerm henger :hover igjen etter et trykk).
      const svev = !!k?.matches(":hover") && matchMedia("(hover: hover)").matches;
      if (klokke.current.spiller && !fokus && !svev) {
        settSkjul(true);
        settMeny(null);
      }
    }, 2500);
  }, [fullskjerm]);
  useEffect(() => {
    aktivitet();
    return () => clearTimeout(skjulTid.current);
  }, [aktivitet, tilstand]);

  /* ----- Tekst ----- */

  const vekslTekst = useCallback(() => {
    const apnes = !tekstApen;
    if (apnes && fullskjerm) void lukkFullskjerm();
    if (!apnes && figur.current?.querySelector(".sn-tekstpanel")?.contains(document.activeElement)) tekstknapp.current?.focus();
    settTekstApen(apnes);
  }, [tekstApen, fullskjerm, lukkFullskjerm]);

  /* ----- Handlinger ----- */

  /**
   * Plakatknappene og «Spill igjen» forsvinner når filmen starter. Hadde knappen fokus, går fokus til pauseknappen.
   * Ellers (Safari gir ikke knapper fokus ved klikk) får spilleren fokus, som ved klikk i scenen, så hurtigtastene virker.
   */
  const spillFraKnapp = (fra?: number) => {
    const iSpilleren = !!figur.current?.contains(document.activeElement);
    fokusEtter.current = () => (iSpilleren ? figur.current?.querySelector<HTMLElement>(".sn-spillknapp") : null) ?? figur.current;
    spill(fra);
  };
  const spillPause = () => {
    if (stillbilde !== null) return spillAvFraStillbilde();
    if (klokke.current.spiller) pause();
    else spill();
  };
  const tilKapittel = (i: number) => {
    if (i < 0 || i >= kapitler.length) return;
    if (stillbilde !== null) settStillbilde(i);
    else hopp(kapitler[i].start);
  };
  const lukkMeny = useCallback((tilbake: boolean) => {
    const m = menyRef.current;
    settMeny(null);
    if (tilbake && m) (m === "kapitler" ? kapKnapp : merKnapp).current?.focus({ preventScroll: true });
  }, []);

  const tast = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const mal = e.target as HTMLElement;
    const iKnapp = !!mal.closest("button, a, input, textarea, select");
    const iTekst = !!mal.closest(".sn-tekstpanel");
    const k = klokke.current;
    const tid = (t: number) => {
      e.preventDefault();
      hopp(t);
    };
    // Holdes en av/på-tast inne, skal den ikke slå filmen, lyden eller teksten av og på mange ganger i sekundet.
    const veksler = [" ", "k", "K", "m", "M", "t", "T", "f", "F"].includes(e.key);
    if (veksler && e.repeat && !(e.key === " " && iKnapp)) {
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case " ":
        if (iKnapp) return;
        e.preventDefault();
        spillPause();
        return;
      case "k":
      case "K":
        e.preventDefault();
        spillPause();
        return;
      case "ArrowLeft":
      case "ArrowRight": {
        if (iTekst) return;
        const fram = e.key === "ArrowRight";
        if (stillbilde !== null) {
          e.preventDefault();
          settStillbilde(clamp(stillbilde + (fram ? 1 : -1), 0, kapitler.length - 1));
        } else if (e.shiftKey) {
          e.preventDefault();
          const i = kapittelVed(kapitler, k.t);
          // Shift + ←: til starten av kapitlet, eller forrige når du står helt i starten.
          tilKapittel(fram ? i + 1 : k.t - kapitler[i].start > 1.5 ? i : i - 1);
        } else tid(k.t + (fram ? 5 : -5));
        return;
      }
      case "Home":
        if (iTekst || stillbilde !== null) return;
        tid(0);
        return;
      case "End":
        if (iTekst || stillbilde !== null) return;
        tid(v);
        return;
      case ",":
      case ".":
        if (k.spiller || stillbilde !== null) return;
        tid(k.t + (e.key === "." ? BILDE : -BILDE));
        return;
      case "t":
      case "T":
        e.preventDefault();
        vekslTekst();
        return;
      case "f":
      case "F":
        e.preventDefault();
        void vekslFullskjerm();
        return;
      case "m":
      case "M": {
        e.preventDefault();
        const ny = vekslLyd();
        if (!mal.closest(".sn-lydknapp")) meldLyd(ny);
        return;
      }
      case "ArrowUp":
      case "ArrowDown":
        // Tidslinjen er en glidebryter: opp og ned virker som høyre og venstre (5 s).
        if (!mal.classList.contains("sn-tidslinje")) return;
        tid(k.t + (e.key === "ArrowUp" ? 5 : -5));
        return;
      case "PageUp":
      case "PageDown": {
        if (!mal.classList.contains("sn-tidslinje")) return;
        e.preventDefault();
        const i = kapittelVed(kapitler, k.t);
        tilKapittel(e.key === "PageUp" ? i + 1 : k.t - (kapitler[i]?.start ?? 0) > 1.5 ? i : i - 1);
        return;
      }
      case "Escape":
        if (meny) {
          e.preventDefault();
          lukkMeny(true);
        } else if (fullskjerm) {
          // Nettleseren lukker ekte fullskjerm selv, men ikke alle sender tasten videre. Pseudo-fullskjermen lukker vi.
          e.preventDefault();
          void lukkFullskjerm();
        }
        return;
      default:
        if (/^[1-6]$/.test(e.key)) {
          e.preventDefault();
          tilKapittel(Number(e.key) - 1);
        }
    }
  };

  /* ----- Visning ----- */

  const slutt = tilstand === "slutt";
  const spiller = tilstand === "spiller";
  const spillEtikett = slutt ? "Spill igjen (K)" : spiller ? "Pause (K)" : "Spill av (K)";
  // Fast navn med aria-pressed (WAI-ARIA APG): «Lyd, trykket» betyr at lyden er på. Ikonet viser det samme.
  const lydEtikett = "Lyd (M)";
  const etikett = `${teller ? `${teller}: ` : "Film: "}${snutt.tittel}, ${varighetTekst(v)}`;
  const tidTittel = `${teller ? `${teller} · ` : ""}${kortVarighet(v)}`;
  const visPlakat = klar && tilstand === "klar" && stillbilde === null;

  useEffect(() => {
    if (tilstand === "klar") settPlakatNatt(nattVed(snutt, plakatTid));
  }, [tilstand, snutt, klar, plakatTid]);

  const fullskjermknapp = (
    <button
      ref={fullKnapp}
      type="button"
      className="knapp tekst ikonknapp sn-fullknapp"
      aria-label={fullskjerm ? "Avslutt fullskjerm (F)" : "Fullskjerm (F)"}
      title={fullskjerm ? "Avslutt fullskjerm (F)" : "Fullskjerm (F)"}
      onClick={() => void vekslFullskjerm()}
    >
      {fullskjerm ? <IkonFullskjermAv /> : <IkonFullskjerm />}
    </button>
  );
  const tekstknappen = (
    <button
      ref={tekstknapp}
      type="button"
      className={`knapp tekst liten sn-tekstknapp${tekstApen ? " pa" : ""}`}
      aria-pressed={tekstApen}
      aria-label="Vis som tekst (T)"
      title="Vis som tekst (T)"
      onClick={vekslTekst}
    >
      <IkonListe str={16} />
      <span className="sn-tekstknapp-ord">Tekst</span>
    </button>
  );

  if (motorFeil) {
    return (
      <figure className="sn-spiller" aria-label={etikett} data-tilstand="feil" data-snutt={id}>
        <div className="sn-ramme sn-ramme-tom">
          <div className="sn-midt sn-melding" role="status">
            <p>Filmen kunne ikke vises.</p>
          </div>
        </div>
      </figure>
    );
  }

  return (
    <figure
      ref={figur}
      className={`sn-spiller${smalVisning ? " smal" : ""}${fullskjerm ? " fullskjerm" : ""}${fullskjerm === "pseudo" ? " helskjerm" : ""}${skjul ? " skjul-kontroller" : ""}${stillbilde !== null ? " stillbildemodus" : ""}`}
      aria-label={etikett}
      tabIndex={0}
      data-snutt={id}
      data-tilstand={klar ? (stillbilde !== null ? "stillbilde" : tilstand) : "laster"}
      onKeyDown={tast}
      onPointerMove={aktivitet}
      onPointerDown={aktivitet}
      onKeyUp={aktivitet}
    >
      <figcaption className="skjult-tekst">Bruk Tekst for å lese innholdet i filmen.</figcaption>
      <span className="skjult-tekst" role="status" aria-live="polite">
        {lydMelding}
      </span>
      <div
        ref={ramme}
        className="sn-ramme"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          figur.current?.focus({ preventScroll: true });
          if (!klar || slutt || stillbilde !== null) return;
          spillPause();
        }}
      >
        {/* inert: ingenting i scenen kan få fokus, selv om en primitiv tegner en lenke eller et felt. */}
        <div ref={sceneEl} className="sn-scene" aria-hidden="true" inert />
        {!klar && (
          <div className="sn-laster">
            <span className="spinner" role="img" aria-label="Laster filmen" />
          </div>
        )}
        {visPlakat && (
          <div className="sn-plakat">
            <button
              type="button"
              className={`sn-stor-spill${plakatNatt ? " natt" : ""}`}
              aria-label={fortsett !== null ? `Fortsett fra ${klokkeslett(fortsett)} (K)` : "Spill av (K)"}
              title={fortsett !== null ? `Fortsett fra ${klokkeslett(fortsett)} (K)` : "Spill av (K)"}
              onClick={() => spillFraKnapp()}
            >
              <IkonSpill str={28} />
            </button>
            {fortsett !== null && (
              <button type="button" className={`sn-fra-start${plakatNatt ? " natt" : ""}`} onClick={() => spillFraKnapp(0)}>
                Fra start
              </button>
            )}
          </div>
        )}
        {slutt && stillbilde === null && (
          <div className="sn-sluttknapper">
            <button type="button" className="sn-glass" onClick={() => spillFraKnapp(0)}>
              <IkonOppdater str={16} />
              Spill igjen
            </button>
            {neste && (
              <button type="button" className="sn-hvit" title={neste.tittel} onClick={neste.ga}>
                Neste film ›
              </button>
            )}
          </div>
        )}
        {fullskjerm === "pseudo" && (
          <button
            type="button"
            className="sn-lukk-helskjerm"
            aria-label="Lukk fullskjerm (Esc)"
            title="Lukk fullskjerm (Esc)"
            onClick={() => {
              // ×-knappen forsvinner: fokus til fullskjermknappen.
              fokusEtter.current = () => fullKnapp.current;
              settFullskjerm(false);
            }}
          >
            <IkonKryss />
          </button>
        )}
      </div>

      {smalVisning && stillbilde === null && (
        <div className="sn-tekstlinje" aria-hidden="true">
          <span key={aktiv?.tekst ?? ""}>{aktiv?.tekst ?? ""}</span>
        </div>
      )}

      {stillbilde !== null ? (
        <Stillbilder
          kapitler={kapitler}
          indeks={stillbilde}
          bla={(i) => settStillbilde(clamp(i, 0, kapitler.length - 1))}
          tekster={tekstspor ? kapitteltekster(tekstspor, stillbilde) : []}
          spillAv={spillAvFraStillbilde}
          tekstApen={tekstApen}
          vekslTekst={vekslTekst}
          fullskjermknapp={fullskjermknapp}
        />
      ) : (
        <div className="sn-kontrollblokk" ref={kontrollblokk}>
          <Tidslinje
            varighet={v}
            kapitler={kapitler}
            startTid={forsteTid}
            koble={koble}
            hopp={hopp}
            draStart={() => {
              const k = klokke.current;
              k.varSpillende = k.spiller;
              if (k.spiller) stoppKlokke();
            }}
            draSlutt={() => {
              const k = klokke.current;
              if (k.varSpillende) spill(k.t);
              else settTilstand(k.t >= v - 1e-3 ? "slutt" : "pause");
              k.varSpillende = false;
            }}
          />
          <div className="sn-kontroller">
            <button type="button" className="knapp tekst ikonknapp sn-spillknapp" aria-label={spillEtikett} title={spillEtikett} onClick={spillPause} disabled={!klar}>
              {slutt ? <IkonOppdater /> : spiller ? <IkonPause /> : <IkonSpill />}
            </button>
            <button
              type="button"
              className="knapp tekst ikonknapp sn-lydknapp"
              aria-pressed={lydPa}
              aria-label={lydEtikett}
              title={lydEtikett}
              onClick={vekslLyd}
            >
              <IkonLyd av={!lydPa} />
            </button>
            <span className="sn-tid tall" ref={tidEl} title={tidTittel}>
              {`${klokkeslett(forsteTid)} / ${klokkeslett(v)}`}
            </span>
            {kapitler.length > 0 && (
              <div className="sn-menyplass sn-kapplass">
                <button
                  ref={kapKnapp}
                  type="button"
                  className="knapp tekst liten sn-kapknapp"
                  aria-haspopup="menu"
                  aria-expanded={meny === "kapitler"}
                  aria-label={`Kapittel ${kapittel + 1} av ${kapitler.length}: ${kapitler[kapittel]?.tittel ?? ""}. Velg kapittel`}
                  title="Kapitler"
                  onClick={() => settMeny((m) => (m === "kapitler" ? null : "kapitler"))}
                >
                  <span className="sn-kapnavn">{kapitler[kapittel]?.tittel}</span>
                  <IkonPil2 str={14} />
                </button>
                <Popmeny apen={meny === "kapitler"} lukk={lukkMeny} knapp={kapKnapp} etikett="Kapitler" klasse="sn-kapmeny">
                  <div className="meny">
                    {kapitler.map((k, i) => (
                      <button
                        key={i}
                        type="button"
                        role="menuitem"
                        className={`meny-punkt sn-kap-punkt${i === kapittel ? " aktiv" : ""}`}
                        aria-current={i === kapittel ? "true" : undefined}
                        onClick={() => {
                          tilKapittel(i);
                          lukkMeny(true);
                        }}
                      >
                        <span className="sn-kap-nr tall">{i + 1}</span>
                        <strong>{k.tittel}</strong>
                        <span className="sn-kap-tid tall">{klokkeslett(k.start)}</span>
                        <span className="sn-kap-hake">{i === kapittel && <IkonHake str={16} />}</span>
                      </button>
                    ))}
                  </div>
                </Popmeny>
              </div>
            )}
            <span className="mellom" />
            {tekstknappen}
            <div className="sn-menyplass">
              <button
                ref={merKnapp}
                type="button"
                className="knapp tekst ikonknapp sn-merknapp"
                aria-haspopup="menu"
                aria-expanded={meny === "mer" || meny === "taster"}
                aria-label="Flere valg"
                title="Hastighet og hurtigtaster"
                onClick={() => settMeny((m) => (m === "mer" || m === "taster" ? null : "mer"))}
              >
                <IkonPrikker />
              </button>
              <Popmeny apen={meny === "mer"} lukk={lukkMeny} knapp={merKnapp} etikett="Flere valg" klasse="sn-mermeny">
                <div className="meny">
                  <div className="sn-menygruppe" role="group" aria-labelledby={`sn-hastighet-${id}`}>
                    <div className="meny-tittel" id={`sn-hastighet-${id}`}>
                      Hastighet
                    </div>
                    {HASTIGHETER.map((h) => (
                      <button
                        key={h}
                        type="button"
                        role="menuitemradio"
                        aria-checked={h === hastighet}
                        className="meny-punkt sn-mer-punkt"
                        onClick={() => {
                          settHastighet(h);
                          lukkMeny(true);
                        }}
                      >
                        <span className="sn-mer-hake">{h === hastighet && <IkonHake str={16} />}</span>
                        <strong>{hastighetTekst(h)}</strong>
                      </button>
                    ))}
                  </div>
                  <div className="meny-skille" role="separator" />
                  <button type="button" role="menuitem" className="meny-punkt sn-mer-punkt" onClick={() => settMeny("taster")}>
                    <span className="sn-mer-hake" />
                    <strong>Hurtigtaster</strong>
                  </button>
                  {reduser && (
                    <button
                      type="button"
                      role="menuitem"
                      className="meny-punkt sn-mer-punkt"
                      onClick={() => {
                        settMeny(null);
                        pause();
                        // Menyen og ⋯ forsvinner med kontrollene: fokus til filmen, så piltastene blar.
                        fokusEtter.current = () => figur.current;
                        settStillbilde(kapittelVed(kapitler, klokke.current.t));
                      }}
                    >
                      <span className="sn-mer-hake" />
                      <strong>Stillbilder</strong>
                    </button>
                  )}
                </div>
              </Popmeny>
              <Popmeny apen={meny === "taster"} lukk={lukkMeny} knapp={merKnapp} etikett="Hurtigtaster" klasse="sn-tastermeny" rolle="dialog">
                <div className="popover-hode">
                  <h3>Hurtigtaster</h3>
                  <p>Når filmen har fokus.</p>
                </div>
                <dl className="sn-taster">
                  {TASTER.map(([t, h]) => (
                    <div key={t}>
                      <dt>
                        {t.split(" / ").map((x, i) => (
                          <span key={i}>
                            {i > 0 && " "}
                            {x.split(" + ").map((y, j) => (
                              <span key={j}>
                                {j > 0 && " + "}
                                <kbd>{y}</kbd>
                              </span>
                            ))}
                          </span>
                        ))}
                      </dt>
                      <dd>{h}</dd>
                    </div>
                  ))}
                </dl>
              </Popmeny>
            </div>
            {fullskjermknapp}
          </div>
        </div>
      )}

      {tekstApen && tekstspor && (
        <Transkripsjon
          id={id}
          tittel={snutt.tittel}
          varighet={v}
          tekst={tekstspor}
          aktiv={aktiv}
          hopp={(t) => {
            if (stillbilde !== null) settStillbilde(kapittelVed(kapitler, t));
            else hopp(t);
          }}
        />
      )}
    </figure>
  );
}
