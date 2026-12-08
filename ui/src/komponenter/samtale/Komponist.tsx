/* Skrivefeltet (DESIGN.md §5.3): brikker for neste melding, tekstfelt med @- og /-omtaler,
   [+]-meny (opplasting, arbeidsmappen, ferdighet, Full tilgang), [⚙] Verktøy, modellvelger og
   rund Send/Stopp. Pluss slippsonen som vises når filer dras over samtalen. Minimalt: lite tekst,
   detaljer i title. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api, filtype, formaterStorrelse, type Ferdighet, type Filoppforing, type Verktoygruppe } from "../../api";
import { Fremdrift, Modal } from "../Felles";
import {
  IkonBokmerke, IkonEpost, IkonFerdighet, IkonFil, IkonGlobus, IkonHake, IkonHoyre, IkonInnstillinger, IkonKalender, IkonKobling, IkonKryss, IkonLas, IkonLasOpp, IkonLov, IkonMappe, IkonNettleser,
  IkonOppdater, IkonOpplasting, IkonPil, IkonPluss, IkonSky, IkonSok, IkonStopp, IkonTerminal, IkonVask, IkonVenstre,
} from "../Ikoner";
import { IkonNordlys, IkonSkyvere, MODELLVELGER_HENDELSE, ModellVelger, erLokalModell, fangTab, leverandorFor, mappeVisning, useKlikkUtenfor } from "./ModellVelger";
import type { KomponistProps, SlippsoneProps, VentendeVedlegg } from "./typer";
import { utenVerktoyTekst } from "./merker";
import { FULL_KNAPP_NAVN, FULL_KNAPP_TITTEL, FULL_TILGANG_MERKNAD, TILBAKE_TIL_SPOR_FORST, tilgangGjelder } from "./tilgangsvalg";
import { personvernVedFullTilgang } from "./personverntekst";
import { useKlikksperre } from "./klikksperre";
import { useModellkatalog } from "../../modellkatalog";
import {
  INGEN_TALE, MAKS_OPPTAK_SEK, formaterMB, formaterTid, hentTalestatus, hentUtkast, huskUtkast, lagreTale, settInnTale, taleSendesTil, taleSted, taleberedskap, taletiltak,
  useTale, useTaleinstallasjon, useTalestatus, type Taleinstallasjon, type Talemodell, type Talestatus, type Taletiltak,
} from "../../tale";

export { MODELLVELGER_HENDELSE };

/**
 * Be skrivefeltet åpne bekreftelsen for Full tilgang (f.eks. fra kontekstpanelet). Kan sendes som CustomEvent med
 * `TilgangHendelseDetalj`: da får `fokusEtterJa` fokus når du har gitt full tilgang (forslaget under godkjenningskortet
 * forsvinner, og kortet som venter, skal ha fokus, ikke skrivefeltet).
 */
export const TILGANG_HENDELSE = "leiv:apne-full-tilgang";
export type TilgangHendelseDetalj = { fokusEtterJa?: () => HTMLElement | null | undefined };

/** Sendes på window når brukeren slår verktøy av/på i [⚙]: detail = { avslatteVerktoy: string[] }. */
export const VERKTOY_HENDELSE = "leiv:verktoy-endret";
export type VerktoyEndretDetalj = { avslatteVerktoy: string[] };

/** Største vedlegg serveren tar imot (samme grense som i server.ts). */
export const MAKS_VEDLEGG = 50 * 1024 * 1024;

const MAKS_HOYDE = 260;
const ER_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const SNARVEI_OPPLASTING = ER_MAC ? "⌘U" : "Ctrl+U";

/* ---------- Små hjelpere ---------- */

function Filtype({ navn }: { navn: string }) {
  const t = filtype(navn);
  return (
    <span className={`filtype ${t.klasse}`} role="img" aria-label={t.navn}>
      {t.kort}
    </span>
  );
}

/** Uthever første forekomst av søkeordet med <mark>. */
function Uthev({ tekst, sok }: { tekst: string; sok: string }) {
  const s = sok.trim();
  if (!s) return <>{tekst}</>;
  const i = tekst.toLocaleLowerCase("nb").indexOf(s.toLocaleLowerCase("nb"));
  if (i < 0) return <>{tekst}</>;
  return (
    <>
      {tekst.slice(0, i)}
      <mark>{tekst.slice(i, i + s.length)}</mark>
      {tekst.slice(i + s.length)}
    </>
  );
}

/** Siste ledd i en sti («arbeid»). */
function mappeNavn(sti: string): string {
  return sti.split(/[\\/]/).filter(Boolean).pop() ?? sti;
}

/** Mappen filen ligger i («Søknader»), tom for filer rett i arbeidsmappen. */
function filmappe(f: Filoppforing): string {
  return f.sti.split("/").slice(0, -1).join(" › ");
}

function filtrerFerdigheter(liste: Ferdighet[], sok: string, maks: number): Ferdighet[] {
  const s = sok.trim().toLocaleLowerCase("nb");
  if (!s) return liste.slice(0, maks);
  const poeng = (f: Ferdighet) => {
    const tittel = f.tittel.toLocaleLowerCase("nb");
    const navn = f.navn.toLocaleLowerCase("nb");
    if (tittel.startsWith(s) || navn.startsWith(s)) return 0;
    if (tittel.includes(s) || navn.includes(s)) return 1;
    if (f.beskrivelse.toLocaleLowerCase("nb").includes(s) || f.kategori.toLocaleLowerCase("nb").includes(s)) return 2;
    return -1;
  };
  return liste
    .map((f) => ({ f, p: poeng(f) }))
    .filter((x) => x.p >= 0)
    .sort((a, b) => a.p - b.p)
    .slice(0, maks)
    .map((x) => x.f);
}

/** Finn en påbegynt omtale rett før markøren: @ etter mellomrom, / bare først i feltet eller på en linje (som i Claude). */
function finnOmtale(tekst: string, markor: number): { tegn: "@" | "/"; start: number; sok: string } | null {
  const foran = tekst.slice(0, markor);
  const at = /(^|\s)@([^\s@]*)$/.exec(foran);
  const skraa = /(^|\n)([ \t]*)\/([^\s/]*)$/.exec(foran);
  const kandidater = [
    at && { tegn: "@" as const, start: at.index + at[1].length, sok: at[2] },
    skraa && { tegn: "/" as const, start: skraa.index + skraa[1].length + skraa[2].length, sok: skraa[3] },
  ].filter((k): k is { tegn: "@" | "/"; start: number; sok: string } => !!k);
  if (kandidater.length === 0) return null;
  return kandidater.reduce((a, b) => (b.start > a.start ? b : a));
}

/** Søk i arbeidsmappen med litt forsinkelse, og bare det siste svaret teller. */
function useFilsok(sokFiler: (sok: string) => Promise<Filoppforing[]>, sok: string, aktiv: boolean) {
  const sokRef = useRef(sokFiler);
  useLayoutEffect(() => {
    sokRef.current = sokFiler;
  });
  const [svar, settSvar] = useState<{ sok: string; filer: Filoppforing[]; feil: boolean } | null>(null);
  useEffect(() => {
    if (!aktiv) return;
    let avbrutt = false;
    const t = setTimeout(
      () => {
        sokRef.current(sok).then(
          (filer) => !avbrutt && settSvar({ sok, filer, feil: false }),
          () => !avbrutt && settSvar({ sok, filer: [], feil: true }),
        );
      },
      sok ? 140 : 0,
    );
    return () => {
      avbrutt = true;
      clearTimeout(t);
    };
  }, [sok, aktiv]);
  return { filer: svar?.filer ?? [], laster: aktiv && svar?.sok !== sok, feil: svar?.feil ?? false };
}

/** Én linje for tom liste: «Søker …», «Ingen treff» osv. */
function tomTekst(type: "filer" | "ferdigheter", sok: string, laster: boolean, feil: boolean): string {
  if (type === "filer") {
    if (laster) return "Søker …";
    if (feil) return "Kunne ikke søke i mappen";
    return sok ? "Ingen treff" : "Mappen er tom";
  }
  return sok ? "Ingen treff" : "Ingen ferdigheter";
}

/* ---------- Verktøy (fra GET /api/verktoy) ---------- */

/** Kortnavn for verktøygruppene (brukes også i kontekstpanelet). */
export const VERKTOY_KORT: Record<string, string> = {
  "filer-les": "Lese filer",
  "filer-skriv": "Endre filer",
  kommandoer: "Kommandoer",
  lovdata: "Lovdata",
  nettsider: "Nettsider",
  sprakvask: "Språkvask",
  ferdigheter: "Ferdigheter",
  minne: "Om meg og minne",
};

export function VerktoyIkon({ g }: { g: Verktoygruppe }) {
  const id = g.id.toLowerCase();
  const n = `${id} ${g.navn}`.toLowerCase();
  if (id === "filer-les") return <IkonFil str={16} />;
  if (id === "filer-skriv") return <IkonVask str={16} />;
  if (id === "kommandoer") return <IkonTerminal str={16} />;
  if (id === "lovdata") return <IkonLov str={16} />;
  if (id === "nettsider") return <IkonGlobus str={16} />;
  if (id === "sprakvask") return <IkonNordlys str={16} />;
  if (id === "ferdigheter") return <IkonFerdighet str={16} />;
  if (id === "minne") return <IkonBokmerke str={16} />;
  if (/e-?post|mail/.test(n)) return <IkonEpost str={16} />;
  if (/kalender|calendar/.test(n)) return <IkonKalender str={16} />;
  if (/nettleser|browser|chrome/.test(n)) return <IkonNettleser str={16} />;
  return <IkonKobling str={16} />;
}

let verktoyLager: Verktoygruppe[] | null = null;

/* =====================================================================
   Komponist
   ===================================================================== */

type PlussVisning = "hoved" | "filer" | "ferdigheter";
type Pop = { type: "pluss"; visning: PlussVisning; sok: string } | { type: "verktoy" } | { type: "tale"; hoyre: number } | null;
type Treff = { type: "fil"; fil: Filoppforing } | { type: "ferdighet"; ferdighet: Ferdighet };

const POP_BREDDE = { pluss: 268, filer: 360, ferdigheter: 340, verktoy: 272 } as const;

export function Komponist(p: KomponistProps) {
  const { tekst, settTekst, tekstfelt, vedlegg, ferdighet, ferdigheter, arbeidsmappe, arbeider, kanSende, variant } = p;
  const id = useId();
  const omtaleListeId = `${id}-omtale`;
  const hintId = `${id}-hint`;

  const boks = useRef<HTMLDivElement>(null);
  const filvelger = useRef<HTMLInputElement>(null);
  const plussKnapp = useRef<HTMLButtonElement>(null);
  const verktoyKnapp = useRef<HTMLButtonElement>(null);
  const tilgangUtloser = useRef<HTMLElement | null>(null);
  const tilgangFokusEtterJa = useRef<TilgangHendelseDetalj["fokusEtterJa"]>(undefined);
  const kjenteFiler = useRef(new Map<string, File>());
  const ventendeMarkor = useRef<number | null>(null);
  const mikKnapp = useRef<HTMLButtonElement>(null);

  const [fokus, settFokus] = useState(false);
  const [markor, settMarkor] = useState(tekst.length);
  const [avvist, settAvvist] = useState<number | null>(null);
  const [aktivTreff, settAktivTreff] = useState(0);
  /** Brukeren har flyttet i lista med piltastene (da velger Enter, ellers sender den). */
  const [omtalePil, settOmtalePil] = useState(false);
  /** Musen styrer det aktive valget (da vises ingen fokusring). */
  const [omtaleMus, settOmtaleMus] = useState(false);
  const [pop, settPop] = useState<Pop>(null);
  const [venstre, settVenstre] = useState(0);
  const [bekreftFull, settBekreftFull] = useState(false);
  const [plass, settPlass] = useState({ ned: false, maks: 420 });
  const [kunngjoring, settKunngjoring] = useState("");
  // Modellen kan ikke bruke verktøy (NB Borealis 4B): én rolig linje under feltet i stedet for «Leiv kan ta feil.».
  const { katalog } = useModellkatalog();
  const utenVerktoy = utenVerktoyTekst(katalog?.modeller, p.modellId, p.status.konfig.modeller.find((m) => m.id === p.modellId)?.navn);

  /* ----- Popoverne åpnes dit det er mest plass ----- */
  const malPlass = useCallback(() => {
    const el = boks.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const over = r.top - 12;
    const under = window.innerHeight - r.bottom - 12;
    const ned = variant === "stor" ? under >= 300 || under > over : over < 300 && under > over;
    settPlass({ ned, maks: Math.max(180, Math.floor((ned ? under : over) - 8)) });
  }, [variant]);

  /** Plasser popoveren under/over knappen som åpnet den, innenfor boksen. */
  const apnePop = (ny: Exclude<Pop, null>, knapp: HTMLElement | null) => {
    malPlass();
    const bredde = ny.type === "pluss" ? POP_BREDDE[ny.visning === "hoved" ? "pluss" : ny.visning] : POP_BREDDE.verktoy;
    const plassBredde = boks.current?.clientWidth ?? 0;
    settVenstre(Math.max(0, Math.min((knapp?.offsetLeft ?? 0) - 4, plassBredde - bredde)));
    settPop(ny);
  };

  const vedModellApning = useCallback(() => {
    settPop(null);
    malPlass();
  }, [malPlass]);
  const vedModellValg = useCallback(() => tekstfelt.current?.focus(), [tekstfelt]);

  /* ----- Tekstfelt: auto-høyde og markør ----- */
  useLayoutEffect(() => {
    const el = tekstfelt.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAKS_HOYDE)}px`;
    el.style.overflowY = el.scrollHeight > MAKS_HOYDE ? "auto" : "hidden";
    if (ventendeMarkor.current !== null) {
      const m = ventendeMarkor.current;
      ventendeMarkor.current = null;
      el.setSelectionRange(m, m);
    }
  }, [tekst, variant, tekstfelt]);

  // Tom samtale: feltet er klart til å skrive i.
  useEffect(() => {
    if (variant === "stor") tekstfelt.current?.focus();
  }, [variant, tekstfelt]);

  // Teksten kan endres utenfra (snarveier, tom samtale) – hold markøren innenfor.
  useEffect(() => {
    settMarkor((m) => Math.min(m, tekst.length));
  }, [tekst]);

  /* ----- @- og /-omtaler ----- */
  const omtale = useMemo(() => finnOmtale(tekst, markor), [tekst, markor]);
  const omtaleApen = !!omtale && fokus && !pop && omtale.start !== avvist;
  const omtaleType = omtale?.tegn === "/" ? "ferdigheter" : "filer";
  const omtaleSok = omtale?.sok ?? "";
  const omtaleFiler = useFilsok(p.sokFiler, omtaleSok, omtaleApen && omtaleType === "filer");
  const treff: Treff[] = useMemo(
    () =>
      omtaleType === "filer"
        ? omtaleFiler.filer.slice(0, 8).map((fil) => ({ type: "fil" as const, fil }))
        : filtrerFerdigheter(ferdigheter, omtaleSok, 8).map((f) => ({ type: "ferdighet" as const, ferdighet: f })),
    [omtaleType, omtaleFiler.filer, ferdigheter, omtaleSok],
  );
  const aktiv = Math.max(0, Math.min(aktivTreff, treff.length - 1));
  /** Enter velger bare når brukeren har søkt eller brukt piltastene – «… 10 /» + Enter sender. */
  const enterVelger = omtaleSok !== "" || omtalePil;
  const omtaleRing = enterVelger && !omtaleMus && treff.length > 0;
  const aktivtTreff = treff[aktiv];
  const aktivtNavn = !aktivtTreff ? "" : aktivtTreff.type === "fil" ? aktivtTreff.fil.navn : aktivtTreff.ferdighet.tittel;

  useEffect(() => {
    if (!omtale) settAvvist(null);
  }, [omtale]);
  const omtaleNokkel = omtale ? `${omtale.tegn}${omtale.start}` : "";
  useEffect(() => {
    settOmtalePil(false);
    settOmtaleMus(false);
  }, [omtaleNokkel]);
  useEffect(() => {
    settAktivTreff(0);
  }, [omtaleSok, omtaleType]);
  useLayoutEffect(() => {
    if (omtaleApen) malPlass();
  }, [omtaleApen, malPlass]);
  useEffect(() => {
    if (omtaleApen) document.getElementById(`${omtaleListeId}-${aktiv}`)?.scrollIntoView({ block: "nearest" });
  }, [omtaleApen, aktiv, omtaleListeId]);

  /** Fjern «@søk» eller «/søk» fra teksten og sett markøren der den sto. */
  const fjernOmtaleTekst = () => {
    if (!omtale) return;
    const foran = tekst.slice(0, omtale.start);
    let etter = tekst.slice(markor);
    if ((foran === "" || /\s$/.test(foran)) && etter.startsWith(" ")) etter = etter.slice(1);
    ventendeMarkor.current = foran.length;
    settMarkor(foran.length);
    settTekst(foran + etter);
  };

  const ventendeStier = useMemo(() => new Set(vedlegg.map((v) => v.sti).filter((s): s is string => !!s)), [vedlegg]);

  const velgTreff = (t: Treff | undefined) => {
    if (!t) return;
    fjernOmtaleTekst();
    if (t.type === "fil") {
      if (!ventendeStier.has(t.fil.sti)) p.leggVedFraMappe(t.fil);
    } else p.settFerdighet(t.ferdighet);
  };

  /* ----- Opplasting ----- */
  const lastOpp = useCallback(
    (filer: File[]) => {
      if (filer.length === 0) return;
      for (const f of filer) kjenteFiler.current.set(`${f.name}|${f.size}`, f);
      p.lastOppFiler(filer);
    },
    [p],
  );

  const apneFilvelger = () => {
    settPop(null);
    filvelger.current?.click();
  };

  const provIgjen = (v: VentendeVedlegg) => {
    if (v.kilde === "arbeidsmappe" && v.sti) {
      p.fjernVedlegg(v.nokkel);
      p.leggVedFraMappe({ sti: v.sti, navn: v.navn, storrelse: v.storrelse, endret: "" });
      return;
    }
    const fil = kjenteFiler.current.get(`${v.navn}|${v.storrelse}`);
    p.fjernVedlegg(v.nokkel);
    if (fil) p.lastOppFiler([fil]);
    else filvelger.current?.click();
  };

  /** Legg ved eller fjern (klikk på en fil som allerede er lagt ved fjerner den). */
  const vekslFil = (f: Filoppforing) => {
    const finnes = vedlegg.find((v) => v.sti === f.sti);
    if (finnes) p.fjernVedlegg(finnes.nokkel);
    else p.leggVedFraMappe(f);
  };

  const limInn = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const data = e.clipboardData;
    if (data.types.includes("text/plain") || data.types.includes("text/html")) p.merkInnlimt();
    const filer = Array.from(data?.files ?? []);
    if (filer.length === 0) return;
    // Kopiert tekst fra Word/Excel har ofte et bilde av utvalget ved siden av – da vil brukeren ha teksten.
    if (data.types.includes("text/plain") && filer.every((f) => f.type.startsWith("image/"))) return;
    e.preventDefault();
    lastOpp(filer);
  };

  // Kunngjør når vedlegg blir klare eller feiler (skjermlesere).
  const forrigeStatus = useRef(new Map<string, VentendeVedlegg["status"]>());
  useEffect(() => {
    const ny = new Map<string, VentendeVedlegg["status"]>();
    const meldinger: string[] = [];
    for (const v of vedlegg) {
      const for_ = forrigeStatus.current.get(v.nokkel);
      if (for_ !== v.status) {
        if (v.status === "klar") meldinger.push(`${v.navn} er lagt ved.`);
        if (v.status === "feil") meldinger.push(`${v.navn} kunne ikke legges ved.`);
      }
      ny.set(v.nokkel, v.status);
    }
    forrigeStatus.current = ny;
    if (meldinger.length) settKunngjoring(meldinger.join(" "));
  }, [vedlegg]);

  /* ----- Tilgang ----- */
  const full = p.tilgang === "full";
  const standardTilgang = p.status.konfig.tilgang;
  // «Spør først i denne samtalen …»: bare når standarden for nye samtaler er full tilgang (tilgangsvalg.ts).
  const [tilgangsmelding, settTilgangsmelding] = useState(false);
  useEffect(() => {
    if (!tilgangsmelding) return;
    const t = setTimeout(() => {
      settTilgangsmelding(false);
      settKunngjoring((k) => (k === TILBAKE_TIL_SPOR_FORST ? "" : k));
    }, 7000);
    return () => clearTimeout(t);
  }, [tilgangsmelding]);
  // Knappen «Full tilgang» forsvinner når du går tilbake til «Spør først»: fokus går til [+], som i menyen, så tastaturet
  // ikke havner på body. Skjermleseren får beskjeden fra live-regionen som alltid står. Boblen er bare for synet.
  const tilbakeTilSporForst = () => {
    p.settTilgang("spor-forst");
    plussKnapp.current?.focus({ preventScroll: true });
    if (standardTilgang === "full") {
      settTilgangsmelding(true);
      settKunngjoring(TILBAKE_TIL_SPOR_FORST);
    }
  };
  const apneFullBekreftelse = useCallback((utloser: HTMLElement | null, fokusEtterJa?: TilgangHendelseDetalj["fokusEtterJa"]) => {
    tilgangUtloser.current = utloser;
    tilgangFokusEtterJa.current = fokusEtterJa;
    settBekreftFull(true);
  }, []);
  const lukkFullBekreftelse = (ja: boolean) => {
    settBekreftFull(false);
    if (ja) p.settTilgang("full");
    const el = tilgangUtloser.current;
    const etterJa = ja ? tilgangFokusEtterJa.current : undefined;
    tilgangFokusEtterJa.current = undefined;
    requestAnimationFrame(() => (etterJa?.() ?? (el && el.isConnected ? el : tekstfelt.current))?.focus());
  };
  const tilgangRef = useRef(p.tilgang);
  useLayoutEffect(() => {
    tilgangRef.current = p.tilgang;
  });
  useEffect(() => {
    const ved = (e: Event) => {
      const detalj = (e as CustomEvent<TilgangHendelseDetalj | null>).detail;
      if (tilgangRef.current !== "full") apneFullBekreftelse(document.activeElement as HTMLElement | null, detalj?.fokusEtterJa);
    };
    window.addEventListener(TILGANG_HENDELSE, ved);
    return () => window.removeEventListener(TILGANG_HENDELSE, ved);
  }, [apneFullBekreftelse]);

  // Modellvelgeren åpnes utenfra: lukk våre popovere så bare én er åpen.
  useEffect(() => {
    const ved = () => settPop(null);
    window.addEventListener(MODELLVELGER_HENDELSE, ved);
    return () => window.removeEventListener(MODELLVELGER_HENDELSE, ved);
  }, []);

  /* ----- Verktøy ----- */
  const [avslatte, settAvslatte] = useState<string[]>(p.avslatteVerktoy ?? []);
  const avslatteNokkel = (p.avslatteVerktoy ?? []).join("|");
  useEffect(() => {
    settAvslatte(avslatteNokkel ? avslatteNokkel.split("|") : []);
  }, [avslatteNokkel]);
  const endreVerktoy = (gruppe: string, pa: boolean) => {
    const ny = pa ? avslatte.filter((x) => x !== gruppe) : [...new Set([...avslatte, gruppe])];
    settAvslatte(ny);
    window.dispatchEvent(new CustomEvent<VerktoyEndretDetalj>(VERKTOY_HENDELSE, { detail: { avslatteVerktoy: ny } }));
  };

  /* ----- Tale (mikrofonen) ----- */
  const { status: taleStatus, feil: taleStatusFeil } = useTalestatus();
  const taleInstall = useTaleinstallasjon(taleStatus);
  const harOpenaiModell = p.status.konfig.modeller.some((m) => m.type === "openai");
  const tiltak = taleStatus ? taletiltak(taleStatus, harOpenaiModell) : null;
  const sendesTil = taleStatus ? taleSendesTil(taleStatus.motor) : null;
  const [talemelding, settTalemelding] = useState<{ tekst: string; feil: boolean } | null>(null);
  const harHattFokus = useRef(false);
  const talePopApen = useRef(false);
  talePopApen.current = pop?.type === "tale";
  useEffect(() => {
    if (!talemelding) return;
    const t = setTimeout(() => settTalemelding(null), talemelding.feil ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [talemelding]);

  // Teksten brukeren hadde skrevet før en tur til oppsettet fra mikrofonen (huskUtkast), kommer tilbake.
  useEffect(() => {
    const u = hentUtkast();
    if (!u || tekst) return;
    ventendeMarkor.current = u.length;
    settMarkor(u.length);
    settTekst(u);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Teksten settes inn ved markøren (eller etter teksten), og fokus går tilbake til feltet. */
  const settInnTekst = (ny: string) => {
    const el = tekstfelt.current;
    const start = el && harHattFokus.current ? el.selectionStart : tekst.length;
    const slutt = el && harHattFokus.current ? el.selectionEnd : tekst.length;
    const r = settInnTale(tekst, start, slutt, ny);
    ventendeMarkor.current = r.markor;
    settMarkor(r.markor);
    settTekst(r.tekst);
    el?.focus();
  };
  const tale = useTale({
    maksSek: MAKS_OPPTAK_SEK,
    vedResultat: (r) => {
      if (r.tekst.trim()) {
        settInnTekst(r.tekst);
        settKunngjoring("Teksten er satt inn.");
      } else {
        settTalemelding({ tekst: r.melding || INGEN_TALE, feil: false });
        tekstfelt.current?.focus();
      }
    },
    vedFeil: (melding) => {
      settTalemelding({ tekst: melding, feil: true });
      if (document.activeElement === document.body) tekstfelt.current?.focus();
    },
  });
  const ts = tale.tilstand;
  const taleAktiv = ts !== "klar";
  const avbrytTale = tale.avbryt;

  // Esc avbryter opptaket (og transkriberingen) uansett hvor fokus er.
  useEffect(() => {
    if (!taleAktiv) return;
    const ved = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      avbrytTale();
      settKunngjoring("Opptaket er avbrutt.");
      tekstfelt.current?.focus();
    };
    window.addEventListener("keydown", ved, true);
    return () => window.removeEventListener("keydown", ved, true);
  }, [taleAktiv, avbrytTale, tekstfelt]);

  /** Tale ble klar fra popoveren. Popoveren lukkes av effekten under når statusen sier klar. */
  const taleBleKlar = (melding: string) => {
    settTalemelding({ tekst: melding, feil: false });
    settKunngjoring(`${melding}.`);
  };
  const installerFraPop = (modell: Talemodell) => {
    settKunngjoring("Installerer talepakken.");
    return taleInstall.installer(modell).then((r) => {
      if (r.ferdig) taleBleKlar("Tale er klar");
      else if (!talePopApen.current) settTalemelding({ tekst: r.feil, feil: true });
      return r;
    });
  };
  const slaPaTale = (modell: Talemodell) =>
    lagreTale({ motor: "lokal", modell }).then(() => taleBleKlar("Tale er på"));

  const apneTalePop = (knapp: HTMLElement | null) => {
    // Høyrejustert under/over mikrofonen.
    malPlass();
    const r = knapp?.getBoundingClientRect();
    const ramme = boks.current?.getBoundingClientRect();
    settPop({ type: "tale", hoyre: r && ramme ? Math.max(0, Math.round(ramme.right - r.right - 4)) : 0 });
  };
  const brukTale = (s: Talestatus, knapp: HTMLElement | null) => {
    if (taleInstall.pagar || !taleberedskap(s, harOpenaiModell).klar) return apneTalePop(knapp);
    if (s.motor === "av") return;
    settPop(null);
    settTalemelding(null);
    settKunngjoring("Venter på mikrofonen.");
    tale.start(s.motor);
  };
  const klikkMikrofon = (knapp: HTMLElement) => {
    if (ts === "opptak") return tale.stopp();
    // Venter på mikrofonen (f.eks. et ubesvart spørsmål om tillatelse): et nytt klikk avbryter.
    if (ts === "starter") {
      tale.avbryt();
      settKunngjoring("Opptaket er avbrutt.");
      return;
    }
    if (taleAktiv) return;
    if (pop?.type === "tale") return settPop(null);
    if (taleStatus) return brukTale(taleStatus, knapp);
    hentTalestatus().then(
      (s) => brukTale(s, mikKnapp.current),
      () => settTalemelding({ tekst: "Tale er ikke tilgjengelig", feil: true }),
    );
  };
  // Kunngjør når opptaket faktisk går (etter tillatelsen).
  useEffect(() => {
    if (ts === "opptak") settKunngjoring("Tar opp. Klikk igjen for å stoppe, Esc avbryter.");
  }, [ts]);

  const pagar = taleInstall.pagar;
  const taleKlarNa = !!taleStatus && !tiltak && !pagar;
  useEffect(() => {
    if (pop?.type !== "tale" || !taleKlarNa) return;
    const a = document.activeElement;
    const iPop = !a || a === document.body || !!a.closest(".kp-talepop");
    settPop(null);
    if (iPop) mikKnapp.current?.focus();
  }, [pop?.type, taleKlarNa]);
  const mikTittel = talemelding
    ? talemelding.tekst
    : ts === "starter"
      ? "Venter på mikrofonen …\nKlikk for å avbryte"
      : ts === "opptak"
        ? `Stopp${sendesTil ? ` · ${sendesTil}` : ""}\nEsc avbryter`
        : ts === "skriver"
          ? `Skriver ned …${sendesTil ? ` · ${sendesTil}` : ""}\nEsc avbryter`
          : pagar
            ? `Snakk\nInstallerer talepakken${pagar.andel !== null ? ` · ${Math.round(pagar.andel * 100)} %` : " …"}`
            : tiltak
              ? `Snakk\n${tiltak.tittel}`
              : taleStatus
                ? `Snakk\n${taleSted(taleStatus.motor)}`
                : taleStatusFeil
                  ? "Snakk\nTale er ikke tilgjengelig"
                  : "Snakk";
  const mikIkkeKlar = ts === "klar" && !!taleStatus && (!!tiltak || !!pagar);

  /* ----- Tastatur ----- */
  const sendNa = () => {
    if (!kanSende || p.senderBeskjed) return;
    if (!arbeider) p.send();
    else if (!p.beskjedHinder) p.sendBeskjed?.();
  };

  const tastTekst = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (omtaleApen && omtale) {
      settOmtaleMus(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (treff.length) {
          settAktivTreff(e.key === "ArrowDown" ? (aktiv + 1) % treff.length : (aktiv - 1 + treff.length) % treff.length);
          settOmtalePil(true);
        }
        return;
      }
      if (e.key === "Tab" && !e.shiftKey && treff.length > 0) {
        e.preventDefault();
        velgTreff(treff[aktiv]);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        if (treff[aktiv] && enterVelger) {
          e.preventDefault();
          velgTreff(treff[aktiv]);
          return;
        }
        // Søket pågår fortsatt: vent på treffene i stedet for å sende «@not».
        if (!treff.length && omtaleType === "filer" && omtaleFiler.laster && omtaleSok) {
          e.preventDefault();
          return;
        }
        // Ellers lukkes lista, og Enter sender som vanlig.
        settAvvist(omtale.start);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        settAvvist(omtale.start);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (!e.repeat) sendNa();
    }
  };

  const tastRot = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      apneFilvelger();
    }
  };

  const oppdaterMarkor = (el: HTMLTextAreaElement) => settMarkor(el.selectionStart ?? el.value.length);

  const samletVedlegg = p.samtalenHarVedlegg || vedlegg.some((v) => v.status !== "feil");
  const antallBrikker = vedlegg.length + (ferdighet ? 1 : 0);
  const popStil = { ["--pop-maks" as string]: `${plass.maks}px` } as CSSProperties;

  return (
    <div className={`kp-ramme ${variant}`} onKeyDown={tastRot}>
      <div ref={boks} className={`kp-boks${fokus ? " fokus" : ""}${plass.ned ? " pop-ned" : ""}`} style={popStil}>
        {antallBrikker > 0 && (
          <div className="kp-brikker" role="list" aria-label="Følger neste melding">
            {ferdighet && (
              <span className="brikke ferdighet kp-brikke" role="listitem" title={ferdighet.beskrivelse}>
                <IkonFerdighet str={14} />
                <span className="navn">
                  <span className="skjult-tekst">Ferdighet: </span>
                  {ferdighet.tittel}
                </span>
                <button type="button" className="fjern" aria-label={`Fjern ferdigheten ${ferdighet.tittel}`} title="Fjern" onClick={() => p.settFerdighet(undefined)}>
                  <IkonKryss />
                </button>
              </span>
            )}
            {vedlegg.map((v) => (
              <VedleggBrikke key={v.nokkel} v={v} fjern={() => p.fjernVedlegg(v.nokkel)} provIgjen={() => provIgjen(v)} />
            ))}
          </div>
        )}

        <textarea
          ref={tekstfelt}
          className="kp-tekst"
          value={tekst}
          rows={variant === "stor" ? 2 : 1}
          placeholder={p.sendBeskjed && !p.beskjedHinder ? "Gi ChatGPT en beskjed underveis …" : "Skriv et oppdrag …"}
          aria-label="Melding til Leiv"
          aria-describedby={hintId}
          aria-autocomplete="list"
          aria-controls={omtaleApen ? omtaleListeId : undefined}
          aria-activedescendant={omtaleApen && treff.length ? `${omtaleListeId}-${aktiv}` : undefined}
          onChange={(e) => {
            settTekst(e.target.value);
            oppdaterMarkor(e.target);
          }}
          onSelect={(e) => oppdaterMarkor(e.currentTarget)}
          onKeyDown={tastTekst}
          onPaste={limInn}
          onDrop={() => p.merkInnlimt()}
          onFocus={(e) => {
            settFokus(true);
            harHattFokus.current = true;
            oppdaterMarkor(e.currentTarget);
          }}
          onBlur={() => settFokus(false)}
        />
        <span id={hintId} className="skjult-tekst">
          Enter sender, Shift+Enter gir ny linje. Skriv @ for en fil og / for en ferdighet.
        </span>
        {p.beskjedfeil ? <p className="kp-beskjed feil" role="alert">{p.beskjedfeil}</p>
          : p.senderBeskjed ? <p className="kp-beskjed" role="status">Venter på at ChatGPT skal ta imot beskjeden …</p>
          : p.sendBeskjed && p.beskjedHinder ? <p className="kp-beskjed" role="status">{p.beskjedHinder}</p> : null}
        {taleAktiv && tale.forelopig && (
          <p className="kp-forelopig">
            {tale.forelopig}
          </p>
        )}

        <div className="kp-rad">
          <button
            ref={plussKnapp}
            type="button"
            className={`kp-ikonknapp${pop?.type === "pluss" ? " apen" : ""}`}
            aria-label="Legg til"
            title="Legg til"
            aria-haspopup="menu"
            aria-expanded={pop?.type === "pluss"}
            onClick={(e) => (pop?.type === "pluss" ? settPop(null) : apnePop({ type: "pluss", visning: "hoved", sok: "" }, e.currentTarget))}
          >
            <IkonPluss str={18} />
          </button>
          <button
            ref={verktoyKnapp}
            type="button"
            className={`kp-ikonknapp${pop?.type === "verktoy" ? " apen" : ""}`}
            aria-label={avslatte.length ? `Verktøy, ${avslatte.length} slått av` : "Verktøy"}
            title="Verktøy"
            aria-haspopup="dialog"
            aria-expanded={pop?.type === "verktoy"}
            onClick={(e) => (pop?.type === "verktoy" ? settPop(null) : apnePop({ type: "verktoy" }, e.currentTarget))}
          >
            <IkonSkyvere str={17} />
            {avslatte.length > 0 && <i className="kp-merke" aria-hidden="true" />}
          </button>
          {full && (
            <button
              type="button"
              className="kp-ikonknapp kp-full"
              aria-label={FULL_KNAPP_NAVN}
              title={FULL_KNAPP_TITTEL}
              onClick={tilbakeTilSporForst}
            >
              <IkonLasOpp str={17} />
              <span className="kp-full-tekst">
                Full<span className="kp-full-tillegg"> tilgang</span>
              </span>
            </button>
          )}
          {tilgangsmelding && (
            <span className="kp-tilgangsmelding" aria-hidden="true">
              {TILBAKE_TIL_SPOR_FORST}
            </span>
          )}
          {variant === "stor" && arbeidsmappe && (
            <button
              type="button"
              className="kp-mappeknapp"
              aria-label={`Mappe: ${mappeNavn(arbeidsmappe)}. Bytt mappe`}
              title={`${arbeidsmappe}\nBytt mappe`}
              aria-haspopup="dialog"
              onClick={() => {
                settPop(null);
                p.apneMappevelger();
              }}
            >
              <IkonMappe str={16} />
              <span className="kp-mappenavn">{mappeNavn(arbeidsmappe)}</span>
            </button>
          )}

          <span className="mellom" />

          <ModellVelger
            status={p.status}
            modellId={p.modellId}
            velgModell={p.velgModell}
            harVedlegg={samletVedlegg}
            harMeldinger={p.samtalenHarMeldinger}
            harTilbakeholdte={p.harTilbakeholdte}
            samtykkegrunnlag={p.samtykkegrunnlag}
            lokalTurPagar={p.lokalTurPagar}
            personvernTil={p.personvernTil}
            vedApning={vedModellApning}
            vedValg={vedModellValg}
            styrke={p.styrke}
            ultra={p.ultra}
            velgStyrke={p.velgStyrke}
            velgUltra={p.velgUltra}
          />

          <span className="kp-tale">
            <button
              ref={mikKnapp}
              type="button"
              className={`kp-mikrofon${ts === "opptak" || ts === "skriver" ? ` pille${sendesTil ? " sky" : ""}` : ""}${ts === "opptak" ? " opptak" : ""}${ts === "skriver" ? " skriver" : ""}${ts === "starter" ? " starter" : ""}${mikIkkeKlar ? " ikke-klar" : ""}${pop?.type === "tale" ? " apen" : ""}${talemelding?.feil ? " feil" : ""}`}
              aria-label={ts === "opptak" ? "Stopp opptaket" : ts === "starter" ? "Avbryt opptaket" : ts === "skriver" ? "Skriver ned" : "Snakk"}
              aria-haspopup={mikIkkeKlar ? "dialog" : undefined}
              aria-expanded={pop?.type === "tale" ? true : undefined}
              aria-busy={ts === "skriver" || ts === "starter" || undefined}
              title={mikTittel}
              onClick={(e) => klikkMikrofon(e.currentTarget)}
            >
              {(ts === "klar" || ts === "starter") && (
                <span className="kp-mik-ikon">
                  <IkonMikrofon str={18} />
                  {/* Sky-merket: lyden forlater maskinen (prinsipp 5 i DESIGN.md). */}
                  {sendesTil && <IkonSky str={11} className="kp-mik-sky" />}
                </span>
              )}
              {/* Opptak og «skriver ned» bruker samme pille med samme bredde, så ingenting glir inn under pekeren. */}
              {(ts === "opptak" || ts === "skriver") && (
                <>
                  <i className="kp-tale-prikk" aria-hidden="true" />
                  <span className="kp-tale-tid" aria-hidden="true">
                    {formaterTid(tale.sekunder)}
                  </span>
                  {taleStatus?.motor !== "nettleser" && (
                    <span
                      className="kp-tale-niva"
                      aria-hidden="true"
                      ref={(el) => {
                        tale.nivaRef.current = el;
                      }}
                    >
                      <i />
                    </span>
                  )}
                  {sendesTil && <IkonSky str={12} className="kp-tale-sky" />}
                  {ts === "skriver" && (
                    <span className="kp-tale-vent" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </>
              )}
            </button>
            {talemelding && (
              <span className={`kp-talemelding${talemelding.feil ? " feil" : ""}`} role="status">
                {talemelding.tekst}
              </span>
            )}
          </span>

          {arbeider && (
            <button type="button" className="kp-send stopp" aria-label="Stopp" title="Stopp" onClick={p.stopp}>
              <IkonStopp str={14} />
            </button>
          )}
          {arbeider && p.sendBeskjed && (
            <button type="button" className="kp-send beskjed" title="Send beskjed (Enter)" disabled={!kanSende || !!p.beskjedHinder || p.senderBeskjed} onClick={sendNa}>
              <span>Send beskjed</span><IkonPil str={15} />
            </button>
          )}
          {!arbeider && (
            <button type="button" className="kp-send" aria-label="Send" title="Send (Enter)" disabled={!kanSende} onClick={sendNa}>
              <IkonPil str={17} />
            </button>
          )}
        </div>

        {pop?.type === "pluss" && (
          <PlussMeny
            visning={pop.visning}
            startSok={pop.sok}
            venstre={venstre}
            settVisning={(visning) => apnePop({ type: "pluss", visning, sok: "" }, plussKnapp.current)}
            lukk={(tilbake) => {
              settPop(null);
              if (tilbake) plussKnapp.current?.focus();
            }}
            ferdig={() => {
              settPop(null);
              tekstfelt.current?.focus();
            }}
            knapp={plussKnapp}
            ventendeStier={ventendeStier}
            ferdigheter={ferdigheter}
            valgtFerdighet={ferdighet}
            settFerdighet={p.settFerdighet}
            sokFiler={p.sokFiler}
            vekslFil={vekslFil}
            apneFilvelger={apneFilvelger}
            arbeidsmappe={arbeidsmappe}
            apneMappevelger={p.apneMappevelger}
            full={full}
            tilgangGjelder={tilgangGjelder(standardTilgang)}
            endreFull={(pa) => {
              settPop(null);
              if (pa) apneFullBekreftelse(plussKnapp.current);
              else tilbakeTilSporForst();
            }}
          />
        )}

        {pop?.type === "tale" && (
          <TalePop
            hoyre={pop.hoyre}
            knapp={mikKnapp}
            tiltak={tiltak}
            pagar={pagar}
            installer={installerFraPop}
            slaPa={slaPaTale}
            huskUtkast={() => huskUtkast(tekst)}
            lukk={(tilbake) => {
              settPop(null);
              if (tilbake) mikKnapp.current?.focus();
            }}
          />
        )}

        {pop?.type === "verktoy" && (
          <VerktoyPop
            venstre={venstre}
            knapp={verktoyKnapp}
            avslatte={avslatte}
            endre={endreVerktoy}
            lukk={(tilbake) => {
              settPop(null);
              if (tilbake) verktoyKnapp.current?.focus();
            }}
          />
        )}

        {omtaleApen && omtale && (
          <div className="popover kp-pop kp-omtale" onMouseDown={(e) => e.preventDefault()}>
            <div
              className={`kp-pop-kropp kp-liste${omtaleRing ? " ring" : ""}`}
              id={omtaleListeId}
              role="listbox"
              aria-label={omtaleType === "filer" ? `Filer i ${mappeVisning(arbeidsmappe)}` : "Ferdigheter"}
            >
              {treff.map((t, i) =>
                t.type === "fil" ? (
                  <Filrad
                    key={t.fil.sti}
                    id={`${omtaleListeId}-${i}`}
                    fil={t.fil}
                    sok={omtaleSok}
                    aktiv={i === aktiv}
                    lagtVed={ventendeStier.has(t.fil.sti)}
                    velg={() => velgTreff(t)}
                    pek={() => {
                      settOmtaleMus(true);
                      if (i !== aktiv) settAktivTreff(i);
                    }}
                  />
                ) : (
                  <Ferdighetrad
                    key={t.ferdighet.navn}
                    id={`${omtaleListeId}-${i}`}
                    ferdighet={t.ferdighet}
                    sok={omtaleSok}
                    aktiv={i === aktiv}
                    valgt={ferdighet?.navn === t.ferdighet.navn}
                    velg={() => velgTreff(t)}
                    pek={() => {
                      settOmtaleMus(true);
                      if (i !== aktiv) settAktivTreff(i);
                    }}
                  />
                ),
              )}
              {treff.length === 0 && <p className="kp-tom">{tomTekst(omtaleType, omtaleSok, omtaleFiler.laster, omtaleFiler.feil)}</p>}
            </div>
          </div>
        )}
      </div>

      {utenVerktoy ? (
        <p className="kp-forbehold kp-uten-verktoy" title={utenVerktoy}>
          {utenVerktoy}
        </p>
      ) : (
        variant === "normal" && <p className="kp-forbehold">Leiv kan ta feil.</p>
      )}

      <input
        ref={filvelger}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        onChange={(e) => {
          const filer = Array.from(e.target.files ?? []);
          e.target.value = "";
          lastOpp(filer);
          tekstfelt.current?.focus();
        }}
      />
      <div className="skjult-tekst" aria-live="polite">
        {!omtaleApen
          ? ""
          : treff.length === 0
            ? omtaleFiler.laster && omtaleType === "filer"
              ? ""
              : "Ingen treff."
            : enterVelger
              ? `${aktivtNavn}, ${aktiv + 1} av ${treff.length}`
              : `${treff.length} treff. Piltastene velger.`}
      </div>
      <div className="skjult-tekst" aria-live="polite">
        {kunngjoring}
      </div>

      {bekreftFull &&
        createPortal(
          <FullTilgangDialog
            arbeidsmappe={arbeidsmappe}
            merknad={personvernVedFullTilgang(p.status.konfig.modeller.find((m) => m.id === p.modellId)?.type)}
            bekreft={() => lukkFullBekreftelse(true)}
            avbryt={() => lukkFullBekreftelse(false)}
          />,
          document.body,
        )}
    </div>
  );
}

/* ---------- Rader i listene ---------- */

interface RadProps {
  id: string;
  sok: string;
  aktiv: boolean;
  velg: () => void;
  pek: () => void;
}

function Filrad({ fil, lagtVed, id, sok, aktiv, velg, pek }: RadProps & { fil: Filoppforing; lagtVed: boolean }) {
  const mappe = filmappe(fil);
  return (
    <div
      id={id}
      role="option"
      aria-selected={aktiv}
      aria-checked={lagtVed}
      className={`kp-valg${aktiv ? " aktiv" : ""}`}
      title={`${fil.sti} · ${formaterStorrelse(fil.storrelse)}${lagtVed ? " · lagt ved" : ""}`}
      onClick={velg}
      onMouseMove={pek}
    >
      <Filtype navn={fil.navn} />
      <span className="kp-valg-navn">
        <Uthev tekst={fil.navn} sok={sok} />
      </span>
      {mappe && <span className="kp-valg-sti">{mappe}</span>}
      {lagtVed ? <IkonHake str={15} className="kp-hake" /> : <span className="kp-hake-plass" />}
    </div>
  );
}

function Ferdighetrad({ ferdighet, valgt, id, sok, aktiv, velg, pek }: RadProps & { ferdighet: Ferdighet; valgt: boolean }) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={aktiv}
      aria-checked={valgt}
      className={`kp-valg${aktiv ? " aktiv" : ""}`}
      title={ferdighet.beskrivelse}
      onClick={velg}
      onMouseMove={pek}
    >
      <span className="kp-valg-ikon" aria-hidden="true">
        <IkonFerdighet str={15} />
      </span>
      <span className="kp-valg-navn">
        <Uthev tekst={ferdighet.tittel} sok={sok} />
      </span>
      {valgt ? <IkonHake str={15} className="kp-hake" /> : <span className="kp-hake-plass" />}
    </div>
  );
}

/* ---------- Vedleggsbrikke ---------- */

function VedleggBrikke({ v, fjern, provIgjen }: { v: VentendeVedlegg; fjern: () => void; provIgjen: () => void }) {
  const forStor = v.storrelse > MAKS_VEDLEGG;
  const feiltekst = forStor ? "For stor – legg filen i arbeidsmappen i stedet" : v.feil || "Kunne ikke legges ved";
  const prosent = Math.round((v.andel ?? 0) * 100);
  const tittel =
    v.status === "feil"
      ? `${v.navn}\n${feiltekst}`
      : v.status === "laster"
        ? `${v.navn}\nLaster opp … ${prosent} %`
        : `${v.sti ?? v.navn} · ${formaterStorrelse(v.storrelse)}`;
  return (
    <span className={`brikke kp-brikke${v.status === "feil" ? " feil" : ""}${v.status === "laster" ? " laster" : ""}`} role="listitem" title={tittel}>
      {v.status === "laster" ? <span className="spinner kp-brikke-spinner" aria-hidden="true" /> : <Filtype navn={v.navn} />}
      <span className="navn">{v.navn}</span>
      {v.status === "laster" && <span className="skjult-tekst">Laster opp, {prosent} prosent</span>}
      {v.status === "feil" && <span className="skjult-tekst">{feiltekst}</span>}
      {v.status === "feil" && !forStor && (
        <button type="button" className="fjern" onClick={provIgjen} aria-label={`Prøv igjen med ${v.navn}`} title="Prøv igjen">
          <IkonOppdater />
        </button>
      )}
      <button type="button" className="fjern" aria-label={`Fjern ${v.navn}`} title="Fjern" onClick={fjern}>
        <IkonKryss />
      </button>
      {v.status === "laster" && <span className="fremdrift-strek" style={{ width: `${Math.max(4, prosent)}%` }} aria-hidden="true" />}
    </span>
  );
}

/* ---------- [+]-menyen ---------- */

interface PlussMenyProps {
  visning: PlussVisning;
  startSok: string;
  venstre: number;
  settVisning: (v: PlussVisning) => void;
  /** Lukk menyen; tilbake = fokus tilbake til [+]. */
  lukk: (tilbake: boolean) => void;
  /** Lukk etter et valg; fokus går til tekstfeltet. */
  ferdig: () => void;
  knapp: RefObject<HTMLButtonElement | null>;
  ventendeStier: Set<string>;
  ferdigheter: Ferdighet[];
  valgtFerdighet?: Ferdighet;
  settFerdighet: (f?: Ferdighet) => void;
  sokFiler: (sok: string) => Promise<Filoppforing[]>;
  vekslFil: (fil: Filoppforing) => void;
  apneFilvelger: () => void;
  arbeidsmappe: string;
  apneMappevelger: () => void;
  full: boolean;
  /** Linjen under «Full tilgang»: valget gjelder bare den åpne samtalen (`tilgangGjelder` i tilgangsvalg.ts). */
  tilgangGjelder: string;
  endreFull: (pa: boolean) => void;
}

function Menyvalg({ ikon, tekst, hoyre, ...rest }: { ikon: ReactNode; tekst: string; hoyre?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" role="menuitem" data-nav className="kp-menyvalg" {...rest}>
      {ikon}
      <span>{tekst}</span>
      {hoyre}
    </button>
  );
}

function PlussMeny(p: PlussMenyProps) {
  const { visning } = p;
  const id = useId();
  const pop = useRef<HTMLDivElement>(null);
  const sokefelt = useRef<HTMLInputElement>(null);
  const forrige = useRef<PlussVisning>(visning);
  const [sok, settSok] = useState(p.startSok);
  const [aktiv, settAktiv] = useState(0);
  /** Musen styrer det aktive valget: da vises bakgrunn, ikke fokusring. */
  const [mus, settMus] = useState(false);

  useKlikkUtenfor(true, [pop, p.knapp], () => p.lukk(false));

  // Ny visning: nytt søk og fokus på riktig sted.
  useEffect(() => {
    settSok(p.startSok);
    settAktiv(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visning]);
  useEffect(() => {
    const rot = pop.current;
    if (!rot) return;
    if (visning === "hoved") {
      const fra = forrige.current;
      const mal = rot.querySelector<HTMLElement>(fra !== "hoved" ? `[data-valg="${fra}"]` : "[data-nav]");
      mal?.focus();
    } else sokefelt.current?.focus();
    forrige.current = visning;
  }, [visning]);

  const filsok = useFilsok(p.sokFiler, sok, visning === "filer");
  const filer = useMemo(() => filsok.filer.slice(0, 60), [filsok.filer]);
  const ferdigheter = useMemo(() => filtrerFerdigheter(p.ferdigheter, visning === "ferdigheter" ? sok : "", 60), [p.ferdigheter, sok, visning]);
  const antall = visning === "filer" ? filer.length : ferdigheter.length;
  const aktivIndeks = Math.max(0, Math.min(aktiv, antall - 1));
  useEffect(() => {
    settAktiv(0);
  }, [sok]);
  useEffect(() => {
    if (visning !== "hoved") document.getElementById(`${id}-valg-${aktivIndeks}`)?.scrollIntoView({ block: "nearest" });
  }, [visning, aktivIndeks, id]);

  const velgFerdighet = (f: Ferdighet | undefined) => {
    if (!f) return;
    p.settFerdighet(p.valgtFerdighet?.navn === f.navn ? undefined : f);
    p.ferdig();
  };

  const popTast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (visning !== "hoved") p.settVisning("hoved");
      else p.lukk(true);
      return;
    }
    const mal = e.target as HTMLElement;
    if (visning === "hoved") {
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        const liste = Array.from(pop.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? []);
        const i = liste.indexOf(mal);
        const ny = e.key === "Home" ? 0 : e.key === "End" ? liste.length - 1 : e.key === "ArrowDown" ? (i + 1) % liste.length : (i - 1 + liste.length) % liste.length;
        e.preventDefault();
        liste[ny]?.focus();
        return;
      }
      if (e.key === "ArrowRight" && mal.dataset.valg) {
        e.preventDefault();
        settMus(false);
        p.settVisning(mal.dataset.valg as PlussVisning);
        return;
      }
      // Tab lukker menyen; fokus går fra [+] videre (eller tilbake med Shift+Tab) som vanlig.
      if (e.key === "Tab") p.lukk(true);
      return;
    }
    fangTab(e, pop.current);
  };

  const sokTast = (e: KeyboardEvent<HTMLInputElement>) => {
    settMus(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (antall) settAktiv(e.key === "ArrowDown" ? (aktivIndeks + 1) % antall : (aktivIndeks - 1 + antall) % antall);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (visning === "filer") {
        const f = filer[aktivIndeks];
        if (f) p.vekslFil(f);
      } else velgFerdighet(ferdigheter[aktivIndeks]);
    }
  };

  const listeId = `${id}-liste`;
  const mappe = mappeVisning(p.arbeidsmappe);
  /** Klikk (ikke tastatur) på et punkt som åpner en undermeny: start uten fokusring. */
  const apneUndermeny = (v: PlussVisning, e: { detail: number }) => {
    settMus(e.detail > 0);
    p.settVisning(v);
  };
  const bredde = POP_BREDDE[visning === "hoved" ? "pluss" : visning];
  const stil = { left: p.venstre, width: `min(${bredde}px, calc(100vw - 24px))` };

  if (visning === "hoved") {
    return (
      <div ref={pop} className="popover kp-pop kp-meny" style={stil} role="menu" aria-label="Legg til" onKeyDown={popTast}>
        <Menyvalg ikon={<IkonOpplasting str={17} />} tekst="Last opp filer" title={`Fra datamaskinen (${SNARVEI_OPPLASTING})`} aria-keyshortcuts={ER_MAC ? "Meta+U" : "Control+U"} onClick={p.apneFilvelger} />
        <Menyvalg
          ikon={<IkonFil str={17} />}
          tekst="Fra arbeidsmappen"
          title={p.arbeidsmappe}
          aria-haspopup="dialog"
          data-valg="filer"
          hoyre={<IkonHoyre str={15} className="kp-pil-hoyre" />}
          onClick={(e) => apneUndermeny("filer", e)}
        />
        <Menyvalg
          ikon={<IkonFerdighet str={17} />}
          tekst="Ferdighet"
          title={p.valgtFerdighet ? `Valgt: ${p.valgtFerdighet.tittel}` : "Maler og fremgangsmåter Leiv følger"}
          aria-haspopup="dialog"
          data-valg="ferdigheter"
          hoyre={<IkonHoyre str={15} className="kp-pil-hoyre" />}
          onClick={(e) => apneUndermeny("ferdigheter", e)}
        />
        <div className="meny-skille" role="separator" />
        <Menyvalg
          ikon={<IkonMappe str={17} />}
          tekst="Mappe"
          title={`${p.arbeidsmappe}\nBytt mappe`}
          aria-haspopup="dialog"
          hoyre={<span className="kp-menyvalg-verdi">{mappeNavn(p.arbeidsmappe)}</span>}
          onClick={() => {
            p.lukk(false);
            p.apneMappevelger();
          }}
        />
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={p.full}
          data-nav
          className={`kp-menyvalg kp-menyvalg-tilgang${p.full ? " full" : ""}`}
          title={p.full ? "Leiv jobber uten å spørre. Slå av for å gå tilbake til Spør først." : "Leiv spør før den endrer filer eller kjører kommandoer."}
          aria-labelledby={`${id}-tilgang-navn`}
          aria-describedby={`${id}-tilgang`}
          onClick={() => p.endreFull(!p.full)}
        >
          {p.full ? <IkonLasOpp str={17} /> : <IkonLas str={17} />}
          <span className="kp-menyvalg-tekst">
            <span id={`${id}-tilgang-navn`}>Full tilgang</span>
            <small id={`${id}-tilgang`}>{p.tilgangGjelder}</small>
          </span>
          <span className={`bryter${p.full ? " pa" : ""}`} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const erFiler = visning === "filer";
  return (
    <div
      ref={pop}
      className="popover kp-pop kp-undermeny"
      style={stil}
      role="dialog"
      aria-label={erFiler ? "Fra arbeidsmappen" : "Ferdighet"}
      onKeyDown={popTast}
      // Klikk i lista skal ikke ta fokus fra søkefeltet (ellers virker ikke Esc og piltastene etterpå).
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest("input, button")) e.preventDefault();
      }}
    >
      <div className="kp-sokrad">
        <button type="button" className="kp-ikonknapp liten" aria-label="Tilbake" title="Tilbake" onClick={() => p.settVisning("hoved")}>
          <IkonVenstre str={16} />
        </button>
        <span className="kp-sokfelt">
          <IkonSok str={15} />
          <input
            ref={sokefelt}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listeId}
            aria-autocomplete="list"
            aria-activedescendant={antall ? `${id}-valg-${aktivIndeks}` : undefined}
            aria-label={erFiler ? `Søk i ${mappe}` : "Søk i ferdigheter"}
            placeholder={erFiler ? "Søk i filer" : "Søk i ferdigheter"}
            value={sok}
            onChange={(e) => settSok(e.target.value)}
            onKeyDown={sokTast}
          />
        </span>
        {erFiler && (
          <button
            type="button"
            className="kp-ikonknapp liten"
            aria-label={`Bytt mappe (nå: ${mappe})`}
            title={`${p.arbeidsmappe}\nBytt mappe`}
            onClick={() => {
              p.lukk(false);
              p.apneMappevelger();
            }}
          >
            <IkonMappe str={16} />
          </button>
        )}
      </div>
      <div
        className={`kp-pop-kropp kp-liste${mus ? "" : " ring"}`}
        id={listeId}
        role="listbox"
        aria-label={erFiler ? mappe : "Ferdigheter"}
        aria-multiselectable={erFiler || undefined}
      >
        {erFiler &&
          filer.map((f, i) => (
            <Filrad
              key={f.sti}
              id={`${id}-valg-${i}`}
              fil={f}
              sok={sok}
              aktiv={i === aktivIndeks}
              lagtVed={p.ventendeStier.has(f.sti)}
              velg={() => p.vekslFil(f)}
              pek={() => {
                settMus(true);
                if (i !== aktivIndeks) settAktiv(i);
              }}
            />
          ))}
        {!erFiler &&
          ferdigheter.map((f, i) => (
            <Ferdighetrad
              key={f.navn}
              id={`${id}-valg-${i}`}
              ferdighet={f}
              sok={sok}
              aktiv={i === aktivIndeks}
              valgt={p.valgtFerdighet?.navn === f.navn}
              velg={() => velgFerdighet(f)}
              pek={() => {
                settMus(true);
                if (i !== aktivIndeks) settAktiv(i);
              }}
            />
          ))}
        {antall === 0 && <p className="kp-tom">{tomTekst(erFiler ? "filer" : "ferdigheter", sok, filsok.laster, filsok.feil)}</p>}
      </div>
    </div>
  );
}

/* ---------- [⚙] Verktøy ---------- */

function VerktoyPop({ venstre, knapp, avslatte, endre, lukk }: {
  venstre: number;
  knapp: RefObject<HTMLButtonElement | null>;
  avslatte: string[];
  endre: (gruppe: string, pa: boolean) => void;
  lukk: (tilbake: boolean) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const [grupper, settGrupper] = useState<Verktoygruppe[] | null>(verktoyLager);
  const [feil, settFeil] = useState(false);

  useKlikkUtenfor(true, [pop, knapp], () => lukk(false));

  useEffect(() => {
    let avbrutt = false;
    api.hent<{ grupper: Verktoygruppe[] }>("/verktoy").then(
      (d) => {
        verktoyLager = d.grupper;
        if (!avbrutt) settGrupper(d.grupper);
      },
      () => !avbrutt && settFeil(true),
    );
    return () => {
      avbrutt = true;
    };
  }, []);

  // Fokus til første bryter når listen er klar.
  const harGrupper = !!grupper;
  useEffect(() => {
    if (harGrupper) pop.current?.querySelector<HTMLElement>("[data-nav]")?.focus();
    else pop.current?.focus();
  }, [harGrupper]);

  const tast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      lukk(true);
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      const liste = Array.from(pop.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? []);
      if (!liste.length) return;
      const i = liste.indexOf(e.target as HTMLElement);
      const ny = e.key === "Home" ? 0 : e.key === "End" ? liste.length - 1 : e.key === "ArrowDown" ? (i + 1) % liste.length : (i - 1 + liste.length) % liste.length;
      e.preventDefault();
      liste[ny]?.focus();
      return;
    }
    fangTab(e, pop.current);
  };

  return (
    <div
      ref={pop}
      className="popover kp-pop kp-verktoy"
      style={{ left: venstre, width: `min(${POP_BREDDE.verktoy}px, calc(100vw - 24px))` }}
      role="dialog"
      aria-label="Verktøy"
      tabIndex={-1}
      onKeyDown={tast}
    >
      <div className="kp-gruppetittel">Verktøy</div>
      {!grupper && !feil && (
        <div className="kp-tom">
          <span className="spinner" />
        </div>
      )}
      {!grupper && feil && <p className="kp-tom">Kunne ikke hente verktøyene</p>}
      {grupper?.map((g) => {
        const pa = g.fast || !avslatte.includes(g.id);
        const navn = VERKTOY_KORT[g.id] ?? g.navn;
        return (
          <button
            key={g.id}
            type="button"
            role="switch"
            aria-checked={pa}
            aria-disabled={g.fast || undefined}
            data-nav
            className={`kp-menyvalg kp-bryterrad${g.fast ? " fast" : ""}`}
            title={g.fast ? `${g.beskrivelse}\nAlltid på` : g.beskrivelse}
            onClick={() => !g.fast && endre(g.id, !pa)}
          >
            <VerktoyIkon g={g} />
            <span>{navn}</span>
            <span className={`bryter${pa ? " pa" : ""}`} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Tale ---------- */

export const IkonMikrofon = (p: { str?: number; className?: string }) => (
  <svg width={p.str ?? 18} height={p.str ?? 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={p.className}>
    <rect x="9" y="3" width="6" height="11.5" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
  </svg>
);

/**
 * Tale er ikke klar. «Installer» og «Slå på» virker rett her, så brukeren slipper å forlate feltet;
 * fremdriften vises i popoveren. Ellers en lenke til oppsettet (teksten i feltet huskes til hun er tilbake).
 */
function TalePop({ hoyre, knapp, tiltak, pagar, installer, slaPa, huskUtkast, lukk }: {
  hoyre: number;
  knapp: RefObject<HTMLButtonElement | null>;
  tiltak: Taletiltak | null;
  pagar: Taleinstallasjon | null;
  installer: (m: Talemodell) => Promise<{ ferdig: boolean; feil: string }>;
  slaPa: (m: Talemodell) => Promise<void>;
  huskUtkast: () => void;
  lukk: (tilbake: boolean) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const [feil, settFeil] = useState("");
  const [venter, settVenter] = useState(false);
  useKlikkUtenfor(true, [pop, knapp], () => lukk(false));
  useEffect(() => {
    (pop.current?.querySelector<HTMLElement>(".knapp") ?? pop.current)?.focus();
  }, []);
  // Knappen byttes med fremdriften (og tilbake ved feil): hold fokus i popoveren, så Esc og Tab virker.
  const installerer = !!pagar;
  useEffect(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a !== pop.current) return;
    (installerer ? pop.current : (pop.current?.querySelector<HTMLElement>(".knapp") ?? pop.current))?.focus();
  }, [installerer]);

  const tilOppsett = () => {
    huskUtkast();
    lukk(false);
  };
  const tittel = feil || tiltak?.tittel || "";
  const prosent = pagar && pagar.andel !== null ? Math.round(pagar.andel * 100) : null;
  return (
    <div
      ref={pop}
      className="popover kp-pop kp-talepop"
      style={{ right: hoyre }}
      role="dialog"
      aria-label={pagar ? "Installerer talepakken" : tittel || "Tale"}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          lukk(true);
        } else fangTab(e, pop.current);
      }}
    >
      {pagar ? (
        <>
          <span className="spinner" aria-hidden="true" />
          <span className="kp-talepop-tittel">Installerer</span>
          {prosent !== null && <Fremdrift andel={pagar.andel ?? 0} etikett="Installerer talepakken" />}
          <span className="kp-talepop-tall" title={pagar.tekst || undefined}>
            {prosent !== null ? `${prosent} %` : "…"}
          </span>
        </>
      ) : (
        <>
          <IkonMikrofon str={16} className="kp-talepop-ikon" />
          <span className={`kp-talepop-tittel${feil ? " feil" : ""}`} title={tittel} role={feil ? "alert" : undefined}>
            {tittel}
          </span>
          {tiltak?.type === "lenke" && (
            <a className="knapp liten primar" href={tiltak.lenke} onClick={tilOppsett}>
              {tiltak.knapp}
            </a>
          )}
          {tiltak?.type === "installer" && (
            <button
              type="button"
              className="knapp liten primar"
              title={`Last ned NB-Whisper · ca. ${formaterMB(tiltak.mb)}\nKjører lokalt etterpå`}
              onClick={() => {
                settFeil("");
                void installer(tiltak.modell).then((r) => !r.ferdig && settFeil(r.feil));
              }}
            >
              Installer
            </button>
          )}
          {tiltak?.type === "sla-pa" && (
            <button
              type="button"
              className="knapp liten primar"
              disabled={venter}
              title="Lokalt – lyden forlater ikke maskinen"
              onClick={() => {
                settFeil("");
                settVenter(true);
                slaPa(tiltak.modell)
                  .catch((e: Error) => settFeil(e?.message || "Kunne ikke slå på tale"))
                  .finally(() => settVenter(false));
              }}
            >
              Slå på
            </button>
          )}
          {tiltak && tiltak.type !== "lenke" && (
            <a className="kp-ikonknapp kp-talepop-mer" href="#/innstillinger/tale" aria-label="Flere valg" title="Flere valg i Innstillinger" onClick={tilOppsett}>
              <IkonInnstillinger str={16} />
            </a>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- Full tilgang ---------- */

/** Bekreftelsen før Leiv får full tilgang. Esc avbryter, fokus holdes i dialogen. */
export function FullTilgangDialog({ arbeidsmappe, merknad, bekreft, avbryt }: {
  arbeidsmappe: string;
  /** En ekstra linje om personopplysninger med Claude-abonnementet (`personvernVedFullTilgang`). */
  merknad?: string;
  bekreft: () => void;
  avbryt: () => void;
}) {
  const innhold = useRef<HTMLDivElement>(null);
  const avbrytKnapp = useRef<HTMLButtonElement>(null);
  // «Gi full tilgang» virker først når dialogen har stått stille en liten stund, så et klikk eller dobbeltklikk som var ment
  // for det som stod der før dialogen åpnet seg, ikke gir tilgang (klikksperre.ts).
  const giKnapp = useRef<HTMLButtonElement>(null);
  const sperre = useKlikksperre(giKnapp);
  const avbrytRef = useRef(avbryt);
  useLayoutEffect(() => {
    avbrytRef.current = avbryt;
  });
  useEffect(() => {
    const dialog = innhold.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    dialog?.setAttribute("aria-label", "Gi Leiv full tilgang?");
    avbrytKnapp.current?.focus();
    const tast = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        avbrytRef.current();
      } else fangTab(e, dialog);
    };
    document.addEventListener("keydown", tast, true);
    return () => document.removeEventListener("keydown", tast, true);
  }, []);
  return (
    <Modal
      tittel="Gi Leiv full tilgang?"
      lukk={avbryt}
      bredde={440}
      fot={
        <>
          <button ref={avbrytKnapp} type="button" className="knapp tekst" onClick={avbryt}>
            Avbryt
          </button>
          <button
            ref={giKnapp}
            type="button"
            className={`knapp fare kp-fulltilgang-gi${sperre.klar ? "" : " sperret"}`}
            aria-disabled={sperre.klar ? undefined : true}
            onClick={(e) => sperre.godta(e) && bekreft()}
          >
            Gi full tilgang
          </button>
        </>
      }
    >
      <div ref={innhold} className="kp-fulltilgang">
        <p>Uten å spørre kan Leiv da:</p>
        <ul>
          <li>
            Lage, endre og slette filer i <strong title={arbeidsmappe}>{mappeVisning(arbeidsmappe)}</strong>
          </li>
          <li>Kjøre kommandoer</li>
        </ul>
        <p>{FULL_TILGANG_MERKNAD}</p>
        {merknad && <p className="kp-fulltilgang-personvern">{merknad}</p>}
      </div>
    </Modal>
  );
}

/* =====================================================================
   Slippsone
   ===================================================================== */

export function Slippsone({ synlig, filnavn, arbeidsmappe, modell }: SlippsoneProps) {
  if (!synlig) return null;
  const sky = !!modell && !erLokalModell(modell);
  const antall = filnavn.length;
  return (
    <div className="kp-slippsone" role="status" aria-label={`Slipp for å legge ved i ${mappeVisning(arbeidsmappe)}`}>
      <div className="kp-slipp-innhold">
        <span className="kp-slipp-ikon" aria-hidden="true">
          <IkonOpplasting str={26} />
        </span>
        <strong>Slipp for å legge ved</strong>
        {antall > 1 && <span className="kp-slipp-antall">{antall} filer</span>}
        {sky && modell && (
          <span className="kp-slipp-sky">
            <IkonSky str={14} /> Sendes til {leverandorFor(modell)}
          </span>
        )}
      </div>
    </div>
  );
}
