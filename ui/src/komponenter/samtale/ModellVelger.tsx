import { VELG_MODELL_PA_NYTT, VENT_MED_MODELLBYTTE, beholdModellvalg, mottakerForModell } from "../../../../src/modelladresse";
/* Modellvelgeren i skrivefeltet: liten tekstknapp ([lab-ikon] Navn [sted-ikon] ⌄) og en
   popover med søk, favoritter og modellene gruppert per tilbyder under «Abonnement», «API» og «Lokalt», med små
   lab-ikoner, «Ny» og «Installer og koble til», «Logg inn», «Legg til nøkkel» og «Start» rett i listen (som i
   OpenResearch). Listen (`Katalogliste`) brukes også i Innstillinger › Modeller. Filen har også små felles hjelpere for
   popoverne i skrivefeltet (klikk utenfor, fokusfelle, mappevisning). */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject, type SVGProps } from "react";
import { abonnementTillatt, erLokal, erUkjentEndepunkt, type Modelloppsett, type Status } from "../../api";
import { useAgentoppsett, type AgentId, type Agentoppsett } from "../../kontoer";
import {
  HANDLINGSKNAPP,
  LABNAVN,
  erLokalRad,
  erNy,
  formaterKontekst,
  formaterUtgitt,
  kanBrukes,
  lagVisning,
  lagreTilbydernokkel,
  meldFavoritter,
  settFavoritt,
  startOllama,
  styrkeFor,
  useModellkatalog,
  velgKatalogmodell,
  type Ikonnavn,
  type Katalogmodell,
  type LabId,
  type Modellkatalog,
  type Tilbyder,
  type TilbyderId,
  type Visningsgruppe,
} from "../../modellkatalog";
import { IkonChip, IkonHake, IkonPil2, IkonPluss, IkonSky, IkonSok, IkonStjerne } from "../Ikoner";
import { UKJENTE_ENDEPUNKTER, UKJENTE_ENDEPUNKTER_LUKK, lukkUkjenteEndepunkter, visUkjenteEndepunkter } from "../../ukjente-endepunkter";
import { IkonNordlys, LabIkon } from "../LabIkon";
import { delModellnavn } from "../../modellnavn";
import { FOLG_VALGT, aktivRad, radnokkel, radnokler, radvalg, velgRadNr, type Aktivvalg } from "./radvalg";
import { skyspor, type Byttevalg, type Samtalevalg, type Skyspor } from "./byttevalg";
import { CODEX_PERSONVERN } from "./personverntekst";
import { Bryter } from "../Felles";
import { InfoKnapp } from "../InfoKnapp";
import { LOKALTEKSTER } from "../../oppstart";
import {
  STYRKENAVN,
  STYRKE_INFO,
  STYRKE_TITTEL,
  ULTRANAVN,
  ULTRATEKST,
  ULTRATITTEL,
  ULTRA_LAST,
  ariaTillegg,
  gjeldendeStyrke,
  klikkStyrke,
  knappTillegg,
  nivaTittel,
  standardStyrke,
  styrkeLinje,
  ultraLinje,
  visStyrke,
  type Styrke,
  type Styrkeinfo,
} from "../../styrke";

export { IkonNordlys };

/** Åpne modellvelgeren programmatisk (fra «Bytt modell» i kontekstpanelet). */
export const MODELLVELGER_HENDELSE = "leiv:apne-modellvelger";

/* ---------- Små ikoner som bare brukes i skrivefeltet ---------- */
type IkonP = SVGProps<SVGSVGElement> & { str?: number };
function SmaIkon({ str = 18, children, ...p }: IkonP & { children: ReactNode }) {
  return (
    <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}
/** Skjerm – «kjører på maskinen din». */
export const IkonMaskin = (p: IkonP) => (
  <SmaIkon {...p}>
    <rect x="4" y="5" width="16" height="10.5" rx="1.5" />
    <path d="M2.5 19h19" />
  </SmaIkon>
);
export const IkonAt = (p: IkonP) => (
  <SmaIkon {...p}>
    <circle cx="12" cy="12" r="3.8" />
    <path d="M15.8 8.2v4.6a2.8 2.8 0 0 0 5.6 0V12a9.4 9.4 0 1 0-3.7 7.5" />
  </SmaIkon>
);
/** Skyveknapper – «Verktøy» i skrivefeltet (ikke tannhjulet, som betyr Innstillinger). */
export const IkonSkyvere = (p: IkonP) => (
  <SmaIkon {...p}>
    <path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20" />
    <circle cx="15" cy="8" r="2.5" />
    <circle cx="9" cy="16" r="2.5" />
  </SmaIkon>
);
export const IkonSkraastrek = (p: IkonP) => (
  <SmaIkon {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M14.5 7.5 9.5 16.5" />
  </SmaIkon>
);

/* ---------- Felles hjelpere for popoverne ---------- */

/** «Byggesak › Møter»: de to siste leddene i en sti. */
export function mappeVisning(sti: string): string {
  const deler = sti.split(/[\\/]/).filter(Boolean);
  return deler.slice(-2).join(" › ") || sti;
}

/** Lukk når brukeren trykker et sted utenfor alle de oppgitte elementene. */
export function useKlikkUtenfor(aktiv: boolean, refs: RefObject<HTMLElement | null>[], ved: () => void) {
  const vedRef = useRef(ved);
  const refsRef = useRef(refs);
  useLayoutEffect(() => {
    vedRef.current = ved;
    refsRef.current = refs;
  });
  useEffect(() => {
    if (!aktiv) return;
    const h = (e: PointerEvent) => {
      const mal = e.target as Node | null;
      if (mal && refsRef.current.every((r) => !r.current?.contains(mal))) vedRef.current();
    };
    document.addEventListener("pointerdown", h, true);
    return () => document.removeEventListener("pointerdown", h, true);
  }, [aktiv]);
}

const FOKUSERBARE = 'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function fokuserbare(rot: HTMLElement): HTMLElement[] {
  return Array.from(rot.querySelectorAll<HTMLElement>(FOKUSERBARE)).filter((el) => el.getClientRects().length > 0);
}

/** Tastetrykk fra React eller DOM – fangTab trenger bare disse feltene. */
export interface Tastetrykk {
  key: string;
  shiftKey: boolean;
  preventDefault: () => void;
}

/** Fokusfelle: Tab og Shift+Tab går i ring innenfor rot. */
export function fangTab(e: Tastetrykk, rot: HTMLElement | null) {
  if (e.key !== "Tab" || !rot) return;
  const liste = fokuserbare(rot);
  if (liste.length === 0) {
    e.preventDefault();
    return;
  }
  const forste = liste[0];
  const siste = liste[liste.length - 1];
  const aktiv = document.activeElement;
  if (e.shiftKey && (aktiv === forste || !rot.contains(aktiv))) {
    e.preventDefault();
    siste.focus();
  } else if (!e.shiftKey && (aktiv === siste || !rot.contains(aktiv))) {
    e.preventDefault();
    forste.focus();
  }
}

/* ---------- Modellinformasjon ---------- */

export type Modellgruppe = "abonnement" | "api" | "lokal";

export interface Modellinfo {
  modell: Modelloppsett;
  gruppe: Modellgruppe;
  lokal: boolean;
  borealis: boolean;
  tilgjengelig: boolean;
  /** Hovednavnet («Claude»). */
  navn: string;
  /** Tillegg fra parentesen i navnet («abonnement»). */
  tillegg?: string;
  /** Kort beskrivelse (brukes i title). */
  under: string;
  /** Hvem innholdet sendes til («Anthropic»), eller «maskinen din» for lokale. */
  leverandor: string;
  standard: boolean;
  /** Et eget endepunkt på maskinen som ikke er bekreftet som lokalt. Det får samme regler som en skytjeneste. */
  ukjent?: boolean;
}

function vertsnavn(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return undefined;
  }
}

/** Om modellen kjører på maskinen (lokal) eller sender data ut (sky). Se `erLokal` i api.ts. */
export const erLokalModell = erLokal;

function erBorealis(m: Modelloppsett): boolean {
  return m.id === "borealis" || /borealis/i.test(m.modell ?? "") || /borealis/i.test(m.navn);
}

/** Samme mottaker som samtykkekortet på serveren. */
export function leverandorFor(m: Modelloppsett): string {
  return m.mottaker ?? mottakerForModell(m) ?? "maskinen din";
}

/** Katalogmodellen og tilbyderen til en modell i konfig, når katalogen er hentet. */
export function iKatalogen(katalog: Modellkatalog | null | undefined, modellId: string): { modell: Katalogmodell; tilbyder: Tilbyder | undefined } | undefined {
  const modell = katalog?.modeller.find((x) => x.modellId === modellId);
  return modell ? { modell, tilbyder: katalog!.tilbydere.find((t) => t.id === modell.tilbyder) } : undefined;
}

/**
 * Informasjon om en modell i konfig. Med katalogen er «tilgjengelig» det tilbyderen melder (abonnement: bare når
 * agenten er klar, det vil si installert og logget inn). Uten katalog brukes statusen som før.
 */
export function modellinfo(m: Modelloppsett, status: Status, katalog?: Modellkatalog | null): Modellinfo {
  const lokal = erLokalModell(m);
  const ukjent = erUkjentEndepunkt(m);
  const borealis = erBorealis(m);
  const { navn, tillegg } = delModellnavn(m.navn);
  const standard = status.konfig.standardModell === m.id;
  const vert = vertsnavn(m.baseUrl);
  const leverandor = leverandorFor(m);
  let gruppe: Modellgruppe = lokal ? "lokal" : "api";
  let tilgjengelig = true;
  let under = "";

  switch (m.type) {
    case "claude-code":
      gruppe = "abonnement";
      tilgjengelig = status.clier.claude.finnes;
      under = tilgjengelig ? "Via Claude Code" : "Claude Code er ikke installert";
      break;
    case "codex":
      gruppe = "abonnement";
      tilgjengelig = status.clier.codex.finnes;
      under = tilgjengelig ? "Via Codex" : "Codex er ikke installert";
      break;
    case "anthropic":
    case "openai": {
      const nokkel = m.harLagretNokkel ? "nøkkel lagret på maskinen" : m.apiNokkelEnv ? "nøkkel fra miljøvariabel" : "";
      under = [m.modell, nokkel].filter(Boolean).join(" · ") || leverandor;
      break;
    }
    case "ollama":
      tilgjengelig = status.ollama.tilgjengelig;
      under = !tilgjengelig ? "Ollama kjører ikke" : borealis ? "Ollama · Nasjonalbibliotekets norske modell" : `Ollama${m.modell ? ` · ${m.modell}` : ""}`;
      break;
    case "openai-kompatibel":
      under = lokal ? `Kjører på maskinen din${m.modell ? ` · ${m.modell}` : ""}` : [vert, m.modell].filter(Boolean).join(" · ");
      break;
  }
  const fra = iKatalogen(katalog, m.id);
  if (fra?.tilbyder) {
    tilgjengelig = kanBrukes(fra.modell, fra.tilbyder);
    under = [fra.tilbyder.navn, tilgjengelig ? fra.tilbyder.under : fra.tilbyder.merknad].filter(Boolean).join(" · ");
  }
  // Et lagret oppsett for Claude Code eller Codex: står i konfig, men kan ikke brukes i denne utgaven.
  if (gruppe === "abonnement" && !abonnementTillatt(status)) {
    tilgjengelig = false;
    under = ABONNEMENT_IKKE_MED;
  }
  return { modell: m, gruppe, lokal, borealis, tilgjengelig, navn, tillegg, under, leverandor, standard, ...(ukjent ? { ukjent } : {}) };
}

/** Andrelinjen for en modell for Claude Code eller Codex, i en utgave med `abonnement` av. */
export const ABONNEMENT_IKKE_MED = "Ikke med i denne utgaven";

/** Et eget endepunkt på maskinen som ikke er bekreftet som lokalt (se `erUkjentEndepunkt` i src/modelladresse.ts). */
export const UKJENT_ENDEPUNKT = "Ukjent – programmet på maskinen kan sende data videre. Leiv behandler det som en skytjeneste.";

/** «Lokal – data forlater ikke maskinen» / «Ukjent – …» / «Sky – sendes til Anthropic». */
export function stedTekst(info: Pick<Modellinfo, "lokal" | "leverandor" | "ukjent">): string {
  if (info.lokal) return "Lokal – data forlater ikke maskinen";
  return info.ukjent ? UKJENT_ENDEPUNKT : `Sky – sendes til ${info.leverandor}`;
}

/**
 * Meldingen om egne endepunkter på maskinen som ikke er bekreftet som lokale (se ukjente-endepunkter.ts). Vises til
 * brukeren lukker den. `vedLukk` får siden vite at meldingen er lukket.
 */
export function UkjenteEndepunkterMerknad({ modeller, vedLukk }: { modeller: readonly Modelloppsett[]; vedLukk?: () => void }) {
  const [lukket, settLukket] = useState(false);
  if (lukket || !visUkjenteEndepunkter(modeller)) return null;
  return (
    <div className="ukjente-endepunkter" role="note">
      <p>{UKJENTE_ENDEPUNKTER}</p>
      <button
        type="button"
        className="knapp tekst liten"
        onClick={() => {
          lukkUkjenteEndepunkter();
          settLukket(true);
          vedLukk?.();
        }}
      >
        {UKJENTE_ENDEPUNKTER_LUKK}
      </button>
    </div>
  );
}

/** Brikke = lokal, sky = skytjeneste, nordlys = NB Borealis. */
export function StedIkon({ lokal, borealis, str = 14 }: { lokal: boolean; borealis?: boolean; str?: number }) {
  if (borealis) return <IkonNordlys str={str} className="kp-sted borealis" />;
  return lokal ? <IkonChip str={str} className="kp-sted lokal" /> : <IkonSky str={str} className="kp-sted sky" />;
}

export function StedMerke({ lokal }: { lokal: boolean }) {
  return lokal ? (
    <span className="sted lokal" title="Lokal – data forlater ikke maskinen">
      <IkonChip str={12} /> Lokalt
    </span>
  ) : (
    <span className="sted sky" title="Sky – sendes til leverandøren">
      <IkonSky str={12} /> Sky
    </span>
  );
}

/** Laben til en modell i konfig når katalogen ikke kjenner den. */
function labFraOppsett(m: Modelloppsett): Ikonnavn {
  if (erBorealis(m)) return "nb";
  if (m.type === "claude-code" || m.type === "anthropic") return "anthropic";
  if (m.type === "codex" || m.type === "openai") return "openai";
  return "annen";
}

/* ---------- Listen: søk, grupper, rader og handlingene i gruppene ---------- */

const gaTil = (hash: string) => {
  location.hash = hash;
};

/** Radens verktøytips: navn, tilbyder og mottaker, kontekst, lokal/sky og «Standardmodell». */
export function radtittel(m: Katalogmodell, t: Tilbyder | undefined, standard: boolean): string {
  // Egne endepunkter vurderes hver for seg (lokal, ukjent eller sky), som i Innstillinger › Modeller.
  const lokal = erLokalRad(m, t);
  return [
    m.navn,
    `${LABNAVN[m.lab]}${t ? ` · ${t.navn}` : ""}`,
    m.kontekst ? formaterKontekst(m.kontekst) : "",
    stedTekst({ lokal, ukjent: m.ukjent, leverandor: m.mottaker ?? t?.mottaker ?? "leverandøren" }),
    // Personopplysninger før skyen: Codex leser filene selv, og Leiv kan ikke spørre først (docs/personvern.md).
    t?.agent === "codex" ? CODEX_PERSONVERN : "",
    !m.verktoy ? "Kan ikke bruke verktøy (bare samtale)" : "",
    standard ? "Standardmodell" : "",
    t && !kanBrukes(m, t) ? `${t.merknad ?? "Ikke klar"}${t.handling ? ` – ${HANDLINGSKNAPP[t.handling]} først` : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Fremdriften i prosent, når den er kjent. */
function prosent(a: Agentoppsett["agent"]): string {
  const f = a?.fremdrift;
  return f?.totalt && f.lastet !== undefined ? `${Math.min(100, Math.round((f.lastet / f.totalt) * 100))} %` : "";
}

export interface KatalogvalgProps {
  katalog: Modellkatalog;
  oppdater: (frisk?: boolean) => Promise<void>;
  /** Modellen økten bruker nå (id i konfig). */
  valgtModellId?: string;
  standardModellId?: string;
  /** Kalles når brukeren velger en modell som kan brukes. */
  vedVelg: (m: Katalogmodell, t: Tilbyder) => void;
  /** «felt»: «Legg til nøkkel» folder ut et felt i gruppen. «kontoer»: går til Innstillinger › Kontoer. */
  nokler?: "felt" | "kontoer";
  /** Kalles før velgeren navigerer bort (lenker til Innstillinger). */
  vedNavigering?: () => void;
  /** Søkefeltet får fokus når listen vises. */
  autoFokus?: boolean;
  /** Ref til listboksen, så forelderen kan sette fokus tilbake. */
  listeRef?: RefObject<HTMLDivElement | null>;
  /** Høyre side av raden: hake for valgt («velger») eller «Lagt til» (Innstillinger › Modeller). */
  visning?: "velger" | "oppsett";
}

/** Søk, favoritter og modellene gruppert per tilbyder. Brukes i popoveren og i Innstillinger › Modeller. */
export function Katalogliste({ katalog, oppdater, valgtModellId, standardModellId, vedVelg, nokler = "felt", vedNavigering, autoFokus, listeRef, visning = "velger" }: KatalogvalgProps) {
  const id = useId();
  const [sok, settSok] = useState("");
  const [aktivvalg, settAktivvalg] = useState<Aktivvalg>(FOLG_VALGT);
  const [utvidet, settUtvidet] = useState<ReadonlySet<TilbyderId>>(() => new Set());
  const [visEldre, settVisEldre] = useState<ReadonlySet<TilbyderId>>(() => new Set());
  const [nokkelApen, settNokkelApen] = useState<TilbyderId | null>(null);
  const [arbeider, settArbeider] = useState<TilbyderId | null>(null);
  const [feil, settFeil] = useState<{ tilbyder: TilbyderId; melding: string } | null>(null);
  const [favoritter, settFavoritter] = useState<string[]>(katalog.favoritter);
  const sokefelt = useRef<HTMLInputElement>(null);
  const egenListe = useRef<HTMLDivElement>(null);
  const liste = listeRef ?? egenListe;

  useEffect(() => settFavoritter(katalog.favoritter), [katalog.favoritter]);
  useEffect(() => {
    if (autoFokus) sokefelt.current?.focus();
  }, [autoFokus]);

  const vedKlar = useCallback(() => void oppdater(true), [oppdater]);
  // Når `abonnement` er av, har katalogen ikke Claude Code og Codex, og agentene sjekkes ikke.
  const abonnement = katalog.abonnement === true;
  const claude = useAgentoppsett("claude-code", { vedKlar, aktiv: abonnement });
  const codex = useAgentoppsett("codex", { vedKlar, aktiv: abonnement });
  const oppsettFor = (agent?: AgentId) => (agent === "claude-code" ? claude : agent === "codex" ? codex : undefined);

  const medFavoritter = useMemo(() => ({ ...katalog, favoritter }), [katalog, favoritter]);
  const { deler, flat, treff } = useMemo(() => lagVisning(medFavoritter, { sok, valgtModellId, utvidet, visEldre }), [medFavoritter, sok, valgtModellId, utvidet, visEldre]);
  const tilbyderFor = useCallback((tid: TilbyderId) => katalog.tilbydere.find((t) => t.id === tid), [katalog.tilbydere]);
  const naa = useMemo(() => new Date(), [katalog]);

  // Aktiv rad holdes som nøkkel (radvalg.ts). Til brukeren flytter selv, er den valgte modellen aktiv, også når listen
  // endres etter åpning (katalogen hentes på nytt, en favoritt kommer til). Indeksen regnes ut fra listen slik den er
  // nå, så markeringen, aria-activedescendant og Enter alltid gjelder samme rad.
  const radNokler = useMemo(() => radnokler(deler), [deler]);
  const aktiv = aktivRad(radNokler, flat, aktivvalg, valgtModellId);
  const settAktiv = (i: number) => settAktivvalg(velgRadNr(radNokler, i));
  // Nytt søk: til første treff. Bare når søket faktisk endres, ikke når listen åpnes (da er den valgte raden aktiv).
  const endreSok = (ny: string | ((s: string) => string)) => {
    settSok(ny);
    settAktivvalg({ type: "forste" });
    if (liste.current) liste.current.scrollTop = 0;
  };
  const aktivNokkel = radNokler[aktiv];
  useEffect(() => {
    document.getElementById(`${id}-r-${aktiv}`)?.scrollIntoView({ block: "nearest" });
  }, [aktiv, aktivNokkel, id]);

  /* ----- Handlingene i gruppene ----- */

  const kjorHandling = async (t: Tilbyder) => {
    settFeil(null);
    const h = t.handling;
    if (!h) return;
    if (t.agent && (h === "installer" || h === "logg-inn" || h === "sjekk-igjen")) {
      const oppsett = oppsettFor(t.agent);
      await oppsett?.kjor(h);
      void oppdater(true);
      return;
    }
    if (h === "legg-til-nokkel") {
      if (nokler === "kontoer") {
        vedNavigering?.();
        gaTil("#/innstillinger/kontoer");
      } else settNokkelApen((v) => (v === t.id ? null : t.id));
      return;
    }
    if (h === "start") {
      settArbeider(t.id);
      try {
        await startOllama();
        await oppdater(true);
      } catch (e) {
        settFeil({ tilbyder: t.id, melding: (e as Error).message });
      } finally {
        settArbeider(null);
      }
      return;
    }
    if (h === "last-ned") {
      // Ollama og NB Borealis: Innstillinger › Språk har «Installer Ollama og NB Borealis for meg» (og «Bare Ollama»)
      // på Mac og Windows, og veiledningen og lenken til ollama.com på Linux.
      vedNavigering?.();
      gaTil("#/innstillinger/sprak");
      return;
    }
    settArbeider(t.id);
    await oppdater(true);
    settArbeider(null);
  };

  // En rad som ikke kan brukes, installerer eller logger aldri inn av seg selv: fokus går til knappen i gruppen.
  const velgRad = (m: Katalogmodell | undefined) => {
    if (!m) return;
    const t = tilbyderFor(m.tilbyder);
    if (!t) return;
    const valg = radvalg(kanBrukes(m, t), t.handling);
    if (valg === "velg") vedVelg(m, t);
    else if (valg === "kjor") void kjorHandling(t);
    else if (valg === "fokuser-handling") {
      const knapp = document.getElementById(`${id}-h-${t.id}`);
      knapp?.scrollIntoView({ block: "nearest" });
      knapp?.focus();
    }
  };

  // F eller stjerne: markeringen blir på raden man trykket på (samme nøkkel, også når Favoritter får en rad til
  // øverst). Fjernes favoritten fra Favoritter-delen, går markeringen til samme modell i gruppen. Det delte lageret
  // oppdateres også, så neste åpning starter med riktige favoritter.
  const byttFavoritt = (m: Katalogmodell, i: number) => {
    settAktivvalg(velgRadNr(radNokler, i));
    // Stjernen i Favoritter forsvinner med raden. Da går fokus til listen, ikke til <body>, så Esc og piltastene virker.
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!a || a === document.body || !a.isConnected) liste.current?.focus();
    });
    const forrige = favoritter;
    const pa = !forrige.includes(m.nokkel);
    const ny = pa ? [...forrige, m.nokkel] : forrige.filter((x) => x !== m.nokkel);
    settFavoritter(ny);
    meldFavoritter(ny);
    settFavoritt(m.nokkel, pa)
      .then((r) => {
        settFavoritter(r.favoritter);
        meldFavoritter(r.favoritter);
      })
      .catch(() => {
        settFavoritter(forrige);
        meldFavoritter(forrige);
      });
  };

  /* ----- Tastatur ----- */

  const flytt = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (!flat.length) return false;
    let ny = aktiv;
    if (e.key === "ArrowDown") ny = (aktiv + 1) % flat.length;
    else if (e.key === "ArrowUp") ny = (aktiv - 1 + flat.length) % flat.length;
    else return false;
    e.preventDefault();
    settAktiv(ny);
    return true;
  };

  const sokTast = (e: KeyboardEvent<HTMLInputElement>) => {
    if (flytt(e)) {
      if (e.key === "ArrowDown" && !sok) liste.current?.focus();
      return;
    }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      velgRad(flat[aktiv]);
    }
  };

  const listeTast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return; // knapper og felt inni listen håndterer sine egne taster
    if (flytt(e)) return;
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      settAktiv(e.key === "Home" ? 0 : Math.max(0, flat.length - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      velgRad(flat[aktiv]);
    } else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (flat[aktiv]) byttFavoritt(flat[aktiv], aktiv);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Bokstaver går til søkefeltet.
      e.preventDefault();
      endreSok((s) => s + e.key);
      sokefelt.current?.focus();
    } else if (e.key === "Backspace") {
      e.preventDefault();
      endreSok((s) => s.slice(0, -1));
      sokefelt.current?.focus();
    }
  };

  /* ----- Visning ----- */

  let indeks = -1;
  const rad = (m: Katalogmodell, iFavoritter: boolean) => {
    indeks++;
    const i = indeks;
    const nokkel = radNokler[i] ?? radnokkel(iFavoritter ? "favoritter" : "", m.nokkel);
    const t = tilbyderFor(m.tilbyder);
    const brukbar = kanBrukes(m, t);
    const valgt = Boolean(m.modellId) && m.modellId === valgtModellId;
    const fav = favoritter.includes(m.nokkel);
    const ny = erNy(m.utgitt, naa, katalog.nyIDager);
    const erAktiv = i === aktiv;
    return (
      <div
        key={nokkel}
        id={`${id}-r-${i}`}
        role="option"
        aria-selected={valgt}
        aria-disabled={!brukbar || undefined}
        title={radtittel(m, t, m.modellId === standardModellId)}
        className={`mv-rad${valgt ? " valgt" : ""}${erAktiv ? " aktiv" : ""}${brukbar ? "" : " dempet"}`}
        onClick={() => velgRad(m)}
        onMouseMove={(e) => {
          // Bare når musen faktisk flytter seg: en rad som glir inn under en musepeker som står stille (listen
          // rulles til valgt modell ved åpning), skal ikke ta over markeringen.
          if (i !== aktiv && (e.movementX || e.movementY)) settAktiv(i);
        }}
      >
        <LabIkon ikon={m.lab} str={16} />
        <span className="mv-navn">{m.navn}</span>
        {iFavoritter && t && <span className="mv-hvor">{t.navn}</span>}
        {ny && m.utgitt && (
          <span className="mv-merke ny" title={`Ny fra ${LABNAVN[m.lab]}, kom ${formaterUtgitt(m.utgitt)}`}>
            Ny
          </span>
        )}
        {m.gratis && <span className="mv-merke gratis">Gratis</span>}
        <button
          type="button"
          className={`mv-stjerne${fav ? " pa" : ""}`}
          tabIndex={erAktiv ? 0 : -1}
          aria-label={fav ? "Fjern fra favoritter" : "Legg til i favoritter"}
          aria-pressed={fav}
          title={fav ? "Fjern fra favoritter" : "Legg til i favoritter"}
          onClick={(e) => {
            e.stopPropagation();
            byttFavoritt(m, i);
          }}
        >
          <IkonStjerne str={14} fill={fav ? "currentColor" : "none"} />
        </button>
        {visning === "oppsett" ? (
          <span className="mv-lagt-til">{m.modellId ? <IkonHake str={15} aria-label="Lagt til" /> : null}</span>
        ) : valgt ? (
          <IkonHake str={16} className="mv-hake" />
        ) : (
          <span className="mv-hake-plass" />
        )}
      </div>
    );
  };

  const gruppe = (g: Visningsgruppe, iFavoritter: boolean, sokVisning: boolean) => {
    const t = g.tilbyder;
    if (!t) return <div key="favoritter">{g.rader.map((m) => rad(m, true))}</div>;
    const hid = `${id}-g-${t.id}`;
    const oppsett = oppsettFor(t.agent);
    const agent = oppsett?.agent;
    const installerer = agent?.tilstand === "installerer" || (oppsett?.arbeider && agent?.tilstand !== "logger-inn");
    const loggerInn = agent?.tilstand === "logger-inn";
    const gruppefeil = feil?.tilbyder === t.id ? feil.melding : oppsett?.feil;
    const klar = t.tilgjengelig;
    return (
      <div key={t.id} role="group" aria-labelledby={hid} className={`mv-gruppe${klar ? "" : " ikke-klar"}`}>
        <div className="mv-gruppehode">
          <span id={hid} className="mv-gruppenavn" title={[t.under, klar ? "" : t.merknad, t.feil].filter(Boolean).join("\n")}>
            <LabIkon ikon={t.ikon} str={14} />
            <span>{t.navn}</span>
          </span>
          {!klar && t.merknad && !installerer && !loggerInn && !t.handling && <span className="mv-merknad">· {t.merknad}</span>}
          <span className="mv-gruppehandling" aria-live="polite">
            {installerer ? (
              <>
                <span className="mv-fremdrift" title={agent?.fremdrift?.tekst}>
                  {prosent(agent) || "Installerer …"}
                </span>
                <button type="button" className="knapp tekst liten" onClick={() => oppsett?.avbryt()}>
                  Avbryt
                </button>
              </>
            ) : loggerInn ? (
              <>
                <span className="mv-fremdrift">Fullfør i nettleseren</span>
                {agent?.innloggingsside && (
                  <a className="knapp liten" href={agent.innloggingsside.url} target="_blank" rel="noreferrer" title={agent.innloggingsside.vert}>
                    Åpne
                  </a>
                )}
                <button type="button" className="knapp tekst liten" onClick={() => oppsett?.avbryt()}>
                  Avbryt
                </button>
              </>
            ) : arbeider === t.id ? (
              <span className="spinner" aria-label="Arbeider" />
            ) : t.handling ? (
              <button type="button" id={`${id}-h-${t.id}`} className="knapp liten mv-handling" onClick={() => void kjorHandling(t)}>
                {HANDLINGSKNAPP[t.handling]}
              </button>
            ) : null}
          </span>
        </div>
        {gruppefeil && (
          <p className="mv-feil" role="alert">
            {gruppefeil}
          </p>
        )}
        {nokkelApen === t.id && (
          <Nokkelfelt
            tilbyder={t}
            lukk={() => {
              settNokkelApen(null);
              liste.current?.focus();
            }}
            lagret={async () => {
              settNokkelApen(null);
              await oppdater(true);
              liste.current?.focus();
            }}
          />
        )}
        {g.rader.map((m) => rad(m, iFavoritter))}
        {g.skjulte > 0 &&
          (g.sokForMer || sokVisning ? (
            <div className="mv-mer">{g.skjulte} til – {sokVisning ? "søk mer presist" : "søk for å finne"}</div>
          ) : (
            <button type="button" className="mv-mer" onClick={() => settUtvidet((s) => new Set(s).add(t.id))}>
              Vis alle ({g.rader.length + g.skjulte})
            </button>
          ))}
        {g.eldre > 0 && !sokVisning && (
          <button type="button" className="mv-mer" onClick={() => settVisEldre((s) => new Set(s).add(t.id))}>
            Eldre versjoner ({g.eldre})
          </button>
        )}
      </div>
    );
  };

  const sokVisning = sok.trim().length > 0;
  return (
    <div className="mv-katalog">
      <div className="mv-sok">
        <IkonSok str={16} />
        <input
          ref={sokefelt}
          type="search"
          className="mv-sokefelt"
          placeholder="Søk etter modell"
          aria-label="Søk etter modell"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={`${id}-liste`}
          aria-activedescendant={flat.length ? `${id}-r-${aktiv}` : undefined}
          value={sok}
          onChange={(e) => endreSok(e.target.value)}
          onKeyDown={sokTast}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div
        ref={liste}
        id={`${id}-liste`}
        className="mv-rader"
        role="listbox"
        tabIndex={0}
        aria-label="Modeller"
        aria-activedescendant={flat.length ? `${id}-r-${aktiv}` : undefined}
        onKeyDown={listeTast}
      >
        {deler.map((d) => (
          <div key={d.id} className="mv-del">
            {d.id !== "treff" && (
              <div className="mv-deltittel">
                {d.tittel}
                {d.id === "lokal" && <span className="mv-deltittel-under">{LOKALTEKSTER.gruppe}</span>}
              </div>
            )}
            {d.grupper.map((g) => gruppe(g, d.id === "favoritter", d.id === "treff"))}
          </div>
        ))}
        {sokVisning && treff === 0 && <p className="mv-ingen">Ingen modeller passer «{sok.trim()}».</p>}
      </div>
    </div>
  );
}

/** «Legg til nøkkel» i gruppen: passordfelt, [Lagre] og lenken til nøkkelsiden. Serveren tester nøkkelen først. */
function Nokkelfelt({ tilbyder, lukk, lagret }: { tilbyder: Tilbyder; lukk: () => void; lagret: () => void }) {
  const [verdi, settVerdi] = useState("");
  const [sender, settSender] = useState(false);
  const [feil, settFeil] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!verdi.trim() || sender) return;
    settSender(true);
    settFeil("");
    try {
      await lagreTilbydernokkel(tilbyder.id, verdi.trim());
      settVerdi("");
      lagret();
    } catch (err) {
      settFeil((err as Error).message);
    } finally {
      settSender(false);
    }
  };
  return (
    <form
      className="mv-nokkel"
      onSubmit={send}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          lukk();
        }
      }}
    >
      <div className="mv-nokkel-rad">
        <input
          className="felt mv-nokkel-felt"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="API-nøkkel"
          aria-label={`API-nøkkel for ${tilbyder.navn}`}
          value={verdi}
          onChange={(e) => settVerdi(e.target.value)}
          autoFocus
        />
        <button type="submit" className="knapp primar liten" disabled={!verdi.trim() || sender}>
          {sender ? <span className="spinner" aria-label="Tester nøkkelen" /> : "Lagre"}
        </button>
      </div>
      {tilbyder.nokkelside && (
        <a className="mv-nokkel-lenke" href={tilbyder.nokkelside} target="_blank" rel="noreferrer" title="Leiv lagrer nøkkelen kryptert på denne maskinen.">
          Lag en nøkkel
        </a>
      )}
      {feil && (
        <p className="mv-feil" role="alert">
          {feil}
        </p>
      )}
    </form>
  );
}

/* ---------- Modellvelgeren ---------- */

export interface ModellVelgerProps {
  status: Status;
  modellId: string;
  /** `valg`: oppsettet til modellen (også når den nettopp er lagt til fra katalogen) og svaret i «Bytte til sky?». */
  velgModell: (id: string, valg?: Byttevalg) => void;
  /** Samtalen (eller skrivefeltet) har vedlegg – spør før bytte fra lokal til sky. */
  harVedlegg: boolean;
  /** Samtalen har meldinger – spør før bytte fra lokal til sky, med «Bytt uten samtalen» (modellbytte). */
  harMeldinger?: boolean;
  harTilbakeholdte?: boolean;
  samtykkegrunnlag?: string;
  lokalTurPagar?: boolean;
  /** Mottakerne brukeren har tillatt filer med fødselsnummer sendt til i samtalen – spør før bytte til en annen («Bytte leverandør?»). */
  personvernTil?: readonly string[];
  /** Kalles rett før popoveren åpnes (skrivefeltet måler plassen over og under). */
  vedApning?: () => void;
  /** Kalles når popoveren lukkes etter et valg (skrivefeltet tar fokus tilbake). */
  vedValg?: () => void;
  /** Styrken valgt i samtalen (eller i skrivefeltet før samtalen finnes). Mangler: modellens standard. */
  styrke?: Styrke;
  /** Ultracode eller Ultra er på. */
  ultra?: boolean;
  /** Nytt nivå, eller `null` for å følge modellens standard igjen. Uten den vises ikke delen «Styrke». */
  velgStyrke?: (s: Styrke | null) => void;
  velgUltra?: (pa: boolean) => void;
}

/**
 * Delen «Styrke» nederst i modellvelgeren: nivåene modellen har, og bryteren «Ultracode»
 * eller «Ultra» under abonnementene. Klassene er faste, fordi filmene i Lær tegner den samme delen.
 */
export function StyrkeDel({ id, info, styrke, modellStyrke, ultra, velgStyrke, velgUltra }: {
  id: string;
  info: Styrkeinfo;
  styrke?: Styrke;
  /** Modellens standard fra Innstillinger › Modeller. */
  modellStyrke?: Styrke;
  ultra: boolean;
  velgStyrke: (s: Styrke | null) => void;
  velgUltra?: (pa: boolean) => void;
}) {
  const gjeldende = gjeldendeStyrke(styrke, modellStyrke, info);
  const standard = standardStyrke(modellStyrke, info);
  // Ultra i Codex bruker alltid høyeste styrke: «Maks» er markert, og nivåene kan ikke velges så lenge den er på.
  const last = info.ultra === "ultra" && ultra;
  const vist = visStyrke(gjeldende, info, ultra);
  return (
    <div className="mv-styrke" role="group" aria-labelledby={`${id}-styrke`}>
      <div className="mv-styrke-hode">
        <span className="mv-styrke-tittel" id={`${id}-styrke`}>
          {STYRKE_TITTEL}
        </span>
        <InfoKnapp etikett="Om styrke" klasse="mv-styrke-info">
          {STYRKE_INFO}
        </InfoKnapp>
      </div>
      <div className="segment mv-styrke-valg">
        {info.nivaer.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={vist === n}
            aria-disabled={last || undefined}
            title={last ? ULTRA_LAST : nivaTittel(n, { gjeldende, standard })}
            onClick={() => {
              if (!last) velgStyrke(klikkStyrke(n, { okt: styrke, modell: modellStyrke, info }));
            }}
          >
            {STYRKENAVN[n]}
          </button>
        ))}
      </div>
      {info.ultra && velgUltra && (
        <div className="mv-ultra">
          <label className="bryter-ramme">
            <Bryter pa={ultra} endre={velgUltra} etikett={ULTRANAVN[info.ultra]} title={ULTRATITTEL[info.ultra]} />
            <span>{ULTRANAVN[info.ultra]}</span>
          </label>
          <p className="mv-ultra-tekst">{ULTRATEKST}</p>
        </div>
      )}
    </div>
  );
}

export function ModellVelger({ status, modellId, velgModell, harVedlegg, harMeldinger = false, harTilbakeholdte, samtykkegrunnlag, lokalTurPagar, personvernTil, vedApning, vedValg, styrke, ultra = false, velgStyrke, velgUltra }: ModellVelgerProps) {
  const id = useId();
  const [apen, settApen] = useState(false);
  const [bekreft, settBekreft] = useState<{ m: Katalogmodell; spor: Skyspor; grunnlag?: string } | null>(null);
  const [legger, settLegger] = useState(false);
  const [feil, settFeil] = useState("");
  /** Modeller lagt til fra katalogen før statusen er hentet på nytt. */
  const [lagtTil, settLagtTil] = useState<Modelloppsett[]>([]);
  const knapp = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const bekreftKnapp = useRef<HTMLButtonElement>(null);
  const { katalog, feil: katalogfeil, oppdater } = useModellkatalog({ lytt: apen });

  const modeller = useMemo(() => [...status.konfig.modeller, ...lagtTil.filter((m) => !status.konfig.modeller.some((x) => x.id === m.id))], [status.konfig.modeller, lagtTil]);
  const gjeldendeOppsett = modeller.find((m) => m.id === modellId);
  const gjeldende = gjeldendeOppsett ? modellinfo(gjeldendeOppsett, status, katalog) : undefined;
  const gjeldendeLab: Ikonnavn | undefined = gjeldendeOppsett ? (iKatalogen(katalog, gjeldendeOppsett.id)?.modell.lab as LabId | undefined) ?? labFraOppsett(gjeldendeOppsett) : undefined;

  const apne = useCallback(() => {
    vedApning?.();
    settBekreft(null);
    settFeil("");
    settApen(true);
    void oppdater();
  }, [vedApning, oppdater]);

  const lukk = useCallback((tilbake: boolean) => {
    settApen(false);
    settBekreft(null);
    if (tilbake) knapp.current?.focus();
  }, []);

  // Åpnes også fra kontekstpanelet («Bytt modell»).
  useEffect(() => {
    const ved = () => {
      apne();
      knapp.current?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener(MODELLVELGER_HENDELSE, ved);
    return () => window.removeEventListener(MODELLVELGER_HENDELSE, ved);
  }, [apne]);

  useKlikkUtenfor(apen, [pop, knapp], () => lukk(false));

  useEffect(() => {
    if (!apen || !bekreft) return;
    if (lokalTurPagar || bekreft.grunnlag !== samtykkegrunnlag) {
      settBekreft(null);
      settFeil(lokalTurPagar ? VENT_MED_MODELLBYTTE : VELG_MODELL_PA_NYTT);
      liste.current?.focus();
    } else {
      bekreftKnapp.current?.focus();
    }
  }, [apen, bekreft, lokalTurPagar, samtykkegrunnlag]);

  const ferdig = () => {
    lukk(false);
    if (vedValg) vedValg();
    else knapp.current?.focus();
  };

  /** `samtalen`: svaret i «Bytte til sky?» (serveren holder ellers samtalen på maskinen ved bytte fra lokal til sky). */
  const bytt = async (m: Katalogmodell, samtalen?: Samtalevalg) => {
    if (lokalTurPagar) return settFeil(VENT_MED_MODELLBYTTE);
    let mid = m.modellId;
    // Oppsettet sendes med, så «Byttet til …» får riktig navn før statusen er hentet på nytt (aldri «Leiv»).
    let oppsett = mid ? modeller.find((x) => x.id === mid) : undefined;
    if (!mid) {
      settLegger(true);
      settFeil("");
      try {
        const svar = await velgKatalogmodell({ tilbyder: m.tilbyder, modell: m.modell });
        mid = svar.modellId;
        oppsett = svar.konfig.modeller.find((x) => x.id === mid);
        settLagtTil(svar.konfig.modeller);
        void oppdater();
      } catch (e) {
        settFeil((e as Error).message);
        return;
      } finally {
        settLegger(false);
      }
    }
    if (mid !== modellId) velgModell(mid, { ...(oppsett ? { oppsett } : {}), ...(samtalen ? { samtalen, samtykkegrunnlag: bekreft?.grunnlag } : {}) });
    ferdig();
  };

  const vedVelg = (m: Katalogmodell, t: Tilbyder) => {
    if (m.modellId && m.modellId === modellId) return ferdig();
    if (lokalTurPagar) return settFeil(VENT_MED_MODELLBYTTE);
    const oppsett = m.modellId ? modeller.find((x) => x.id === m.modellId) : undefined;
    const tilLokal = oppsett ? erLokalModell(oppsett) : erLokalRad(m, t);
    const fraLokal = !gjeldende || beholdModellvalg(gjeldende.modell);
    const spor = skyspor({ fraLokal, tilLokal, harMeldinger, harTilbakeholdte, harVedlegg, mottaker: oppsett ? leverandorFor(oppsett) : t.mottaker, personvernTil });
    if (spor) return settBekreft({ m, spor, grunnlag: samtykkegrunnlag });
    void bytt(m);
  };

  const popTast = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (bekreft) {
        settBekreft(null);
        liste.current?.focus();
      } else lukk(true);
      return;
    }
    fangTab(e, pop.current);
  };

  const ingen = modeller.length === 0;
  // Styrken for modellen samtalen bruker (ikke raden som er markert i listen).
  const styrkeinfo = velgStyrke ? styrkeFor(katalog, gjeldendeOppsett) : undefined;
  const ultraPa = ultra && !!styrkeinfo?.ultra;
  const styrkeNa = visStyrke(gjeldendeStyrke(styrke, gjeldendeOppsett?.styrke, styrkeinfo), styrkeinfo, ultraPa);
  const tillegg = knappTillegg({ styrke: styrkeNa, ultra: styrkeinfo?.ultra, ultraPa });
  const styrkelinjer = [styrkeNa ? styrkeLinje(styrkeNa) : "", ultraPa && styrkeinfo?.ultra ? ultraLinje(styrkeinfo.ultra, true) : ""].filter(Boolean);
  const utenModellTekst = modellId ? "Modellen finnes ikke lenger" : ingen ? "Legg til modell" : "Velg modell";
  const knappTittel = gjeldende
    ? `${gjeldende.modell.navn}\n${stedTekst(gjeldende)}${styrkelinjer.map((l) => `\n${l}`).join("")}${gjeldende.tilgjengelig ? "" : `\nIkke tilgjengelig${gjeldende.under ? ` (${gjeldende.under})` : ""}${gjeldende.under === ABONNEMENT_IKKE_MED ? " – velg en annen modell" : " – velg for å sette opp"}`}`
    : utenModellTekst;
  const knappEtikett = gjeldende
    ? `Modell: ${gjeldende.modell.navn}, ${gjeldende.lokal ? "lokal" : "sky"}${ariaTillegg({ styrke: styrkeNa, ultra: styrkeinfo?.ultra, ultraPa })}${gjeldende.tilgjengelig ? "" : ", ikke tilgjengelig"}. Bytt modell`
    : utenModellTekst;

  return (
    <span className="kp-anker kp-anker-hoyre">
      <button
        ref={knapp}
        type="button"
        className={`kp-modellknapp mv-knapp${apen ? " apen" : ""}${gjeldende && !gjeldende.tilgjengelig ? " utilgjengelig" : ""}${gjeldende && tillegg ? " med-tillegg" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={apen}
        aria-controls={apen ? `${id}-pop` : undefined}
        aria-label={knappEtikett}
        title={knappTittel}
        onClick={() => (apen ? lukk(false) : apne())}
      >
        {gjeldendeLab && <LabIkon ikon={gjeldendeLab} str={14} className="mv-knapp-lab" />}
        <span className="kp-modellnavn">{gjeldende?.navn ?? utenModellTekst}</span>
        {gjeldende && tillegg && <span className="kp-modelltillegg">{tillegg}</span>}
        {gjeldende && <StedIkon lokal={gjeldende.lokal} borealis={gjeldende.borealis} str={14} />}
        <IkonPil2 str={14} className="kp-pil" />
      </button>

      {apen && (
        <div ref={pop} id={`${id}-pop`} className="popover kp-pop kp-modellpop mv-pop" role="dialog" aria-label="Modell" onKeyDown={popTast}>
          {gjeldende?.ukjent && <UkjenteEndepunkterMerknad modeller={[gjeldende.modell]} />}
          {katalog ? (
            <Katalogliste
              katalog={katalog}
              oppdater={oppdater}
              valgtModellId={modellId}
              standardModellId={status.konfig.standardModell}
              vedVelg={vedVelg}
              vedNavigering={() => lukk(false)}
              autoFokus={!bekreft}
              listeRef={liste}
            />
          ) : (
            <div className="mv-henter">{katalogfeil ? <p className="mv-feil">{katalogfeil}</p> : <span className="spinner" aria-label="Henter modeller" />}</div>
          )}

          {(feil || legger) && (
            <p className={legger ? "mv-status" : "mv-feil mv-feil-bunn"} role={feil ? "alert" : "status"}>
              {legger ? "Legger til modellen …" : feil}
            </p>
          )}

          {bekreft && (
            <div className="kp-modellbekreft" role="group" aria-labelledby={`${id}-bekreft`}>
              <strong id={`${id}-bekreft`}>
                <IkonSky str={15} /> {bekreft.spor.tittel}
              </strong>
              <p>{bekreft.spor.tekst}</p>
              {bekreft.spor.utenSamtalen && (
                <p>Velg «Bytt uten samtalen» for å holde tidligere meldinger tilbake. «Om meg» og minner du deler med skymodeller, kan fortsatt følge med.</p>
              )}
              <div className="kp-knapperad">
                <button
                  ref={bekreftKnapp}
                  type="button"
                  className="knapp tekst liten"
                  onClick={() => {
                    settBekreft(null);
                    liste.current?.focus();
                  }}
                >
                  Avbryt
                </button>
                {bekreft.spor.utenSamtalen && (
                  <button
                    type="button"
                    className="knapp tekst liten"
                    onClick={() => {
                      const m = bekreft.m;
                      settBekreft(null);
                      void bytt(m, "behold");
                    }}
                  >
                    Bytt uten samtalen
                  </button>
                )}
                <button
                  type="button"
                  className="knapp primar liten"
                  onClick={() => {
                    const m = bekreft.m;
                    settBekreft(null);
                    void bytt(m, "send");
                  }}
                >
                  Bytt
                </button>
              </div>
            </div>
          )}

          {styrkeinfo && velgStyrke && (
            <StyrkeDel id={id} info={styrkeinfo} styrke={styrke} modellStyrke={gjeldendeOppsett?.styrke} ultra={ultraPa} velgStyrke={velgStyrke} velgUltra={velgUltra} />
          )}

          <div className="kp-pop-bunn">
            <button
              type="button"
              className="kp-menyvalg"
              onClick={() => {
                lukk(false);
                gaTil("#/innstillinger/modeller");
              }}
            >
              <IkonPluss str={16} />
              <span>Legg til modell</span>
            </button>
          </div>
        </div>
      )}
    </span>
  );
}

