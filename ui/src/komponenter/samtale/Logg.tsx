/*
 * Arbeidsloggen i samtalen (DESIGN.md §5.2): svar fra Leiv som ren tekst, verktøybruk
 * sammenfoldet til én linje, kompakte godkjenningskort, brukermeldinger som bobler
 * og små systemlinjer. Tilstanden eies av sider/Samtale.tsx – her er det bare visning
 * (og lokal visningstilstand som åpne linjer og vaskeforslag).
 */
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode, type SVGProps } from "react";
import { createPortal } from "react-dom";
import { filtype, type Vaskeresultat } from "../../api";
import { useSprakvask } from "../../useSprakvask";
import { startOllama } from "../../modellkatalog";
import { VASKETEKST, tolkVaskefeil, uvasket, type Vaskefeil } from "../../sprakvask";
import { Logo, Markdown, Modal } from "../Felles";
import { useFilvisning } from "../../filvisning/kontekst";
import { diff } from "./diff";
import { lokaleFiler } from "../../markdown";
import { useForsteBilder } from "./svar/bilderISamtalen";
import { FilerRad, useLosteStier } from "./svar/FilerRad";
import { FilLenke } from "./svar/FilLenke";
import { Figurplass, Lysbildeplass } from "./svar/fraPanelet";
import { erFigurgodkjenning, godkjenningsbilde, godkjenningsbildeAlt } from "./svar/godkjenningsbilde";
import { SvarMarkdown } from "./svar/SvarMarkdown";
import { velgFigurkort, velgLysbildekort, visningskort } from "./svar/utvalg";
import { IkonAdvarsel, IkonFerdighet, IkonHake, IkonHoyre, IkonKopier, IkonKryss, IkonOppdater } from "../Ikoner";
import type { AgentTurProps, BrukerMeldingProps, Godkjenningsforesporsel, LoggSteg, Svarvalg, TurDel } from "./typer";
// Teksten for verktøylinjer og godkjenninger ligger i stegtekst.ts (brukes også av filmene i ui/src/snutt).
import {
  ALFABET_MERKNAD, ENDRE, FORVEKSLING_MERKNAD, KOMMANDOGRENSER, SKRIV, USYNLIGE_TEGN_I_TEKST, USYNLIGE_TEGN_MERKNAD, arbeidsflytForhandsvisning, avslattAvBruker, beskriv, kortForStegene, epostForhandsvisning, erVask, filSti, handling, harBlandetAlfabet, harForvekslingstegn, harUsynligeTegn, kommandoFra, kommandorader, medMappe, medSynligeTegn, sisteLedd, stegDetalj, stegFil, stegTekst, stoppetAvBruker, synligeTegn, tall, tekstAv, tolkNavn,
  type Handlingstype,
} from "./stegtekst";
import { kortStatuslinje, varighet } from "./merker";
import { forvekslingstreff, type Forvekslingskart } from "../../usynligetegn";
import { KJOR_ALLTID_AVBRYT, KJOR_ALLTID_KNAPP, KJOR_ALLTID_KOMMANDO, KJOR_ALLTID_TITTEL, MENY_NAVN, MENY_TEGN, erLangKommando, forslagsbiter, kjorAlltidGodtatt, kjorAlltidLinjer, kjorAlltidSteg, synligeMellomromBiter, type Forslagsvalg } from "./tilgangsvalg";
import { Personvernkort } from "./Personvernkort";
import { fokuserKort, nesteVentendeKort } from "./kortfokus";
import { stoppGjentatteTaster, useKlikksperre } from "./klikksperre";
import { erPersonvernkort } from "./personverntekst";
import { Minnelinje } from "./Minnelinje";
import { tolkMinnesteg, type Minnesteg } from "../../minne";

export { sisteLedd };

/* ---------- Små lokale ikoner (samme strekstil som Ikoner.tsx) ---------- */
type IkonP = SVGProps<SVGSVGElement> & { str?: number };
function Strek({ str = 16, children, ...p }: IkonP & { children: ReactNode }) {
  return (
    <svg className="ikon" width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}
export const IkonPrikker = (p: IkonP) => (
  <Strek {...p}>
    <circle cx="5.5" cy="12" r="1.1" fill="currentColor" />
    <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.1" fill="currentColor" />
  </Strek>
);
export const IkonBlyant = (p: IkonP) => <Strek {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Strek>;
const IkonNordlys = (p: IkonP) => <Strek {...p}><path d="M3 15c3-6 6-6 9-3s6 3 9-3" /><path d="M3 19c3-4 6-4 9-2s6 2 9-2" /><path d="M6 9.5V6M10 8V4.5M14 9V5.5M18 8V5" /></Strek>;

/* ---------- Hjelpere ---------- */
const kort = (t: string, maks: number) => (t.length > maks ? `${t.slice(0, maks - 1)}…` : t);

/** Klokkeslett som «10.42» (i dag) eller «28. nov. 10.42». */
export function klokkeslett(iso?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const tid = `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date().toDateString()) return tid;
  return `${d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" })} ${tid}`;
}

/** Glatt rulling – men ikke når brukeren har bedt om mindre bevegelse. */
export function rulleatferd(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function formaterInput(input: Record<string, unknown>): string {
  return Object.entries(input)
    .map(([k, v]) => {
      if (typeof v === "string") return v.includes("\n") ? `${k}:\n${v.replace(/^/gm, "  ")}` : `${k}: ${v}`;
      return `${k}: ${JSON.stringify(v, null, 2)}`;
    })
    .join("\n");
}

/* ---------- Del opp en tur: tekst før verktøy, verktøy (med mellomtekst), tekst etter ---------- */
type Rad = { type: "steg"; steg: LoggSteg } | { type: "notat"; tekst: string } | { type: "status"; tekst: string } | { type: "tankegang"; tekst: string };

function delOppTur(deler: TurDel[]) {
  const erVerktoy = (d: TurDel) => d.type === "steg" || d.type === "godkjenning";
  const forste = deler.findIndex(erVerktoy);
  if (forste < 0) return { forLogg: deler, rader: [] as Rad[], godkjenninger: [] as Godkjenningsforesporsel[], kortene: new Map<string, Godkjenningsforesporsel>(), etterLogg: [] as TurDel[] };
  let siste = forste;
  deler.forEach((d, i) => {
    if (erVerktoy(d)) siste = i;
  });
  const rader: Rad[] = [];
  const godkjenninger: Godkjenningsforesporsel[] = [];
  for (const d of deler.slice(forste, siste + 1)) {
    if (d.type === "steg") rader.push({ type: "steg", steg: d.steg });
    else if (d.type === "godkjenning") godkjenninger.push(d.foresporsel);
    else if (d.type === "tekst") {
      if (d.tekst.trim()) rader.push({ type: "notat", tekst: d.tekst });
    } else if (d.type === "tankegang") {
      if (d.tekst.trim()) rader.push({ type: "tankegang", tekst: d.tekst });
    } else if (d.type === "status") rader.push({ type: "status", tekst: d.tekst });
    // «filer» står alltid sist i turen og vises etter loggen.
  }
  return { forLogg: deler.slice(0, forste), rader, godkjenninger, kortene: kortForStegene(deler.slice(forste, siste + 1)), etterLogg: deler.slice(siste + 1) };
}

const tekstFra = (deler: TurDel[]) =>
  deler
    .flatMap((d) => (d.type === "tekst" ? [d.tekst] : []))
    .join("\n\n")
    .trim();

/** Lukk en liten popover ved klikk utenfor eller Esc. */
function useLukkUtenfor(apen: boolean, ramme: React.RefObject<HTMLElement | null>, lukk: (tilbake: boolean) => void) {
  useEffect(() => {
    if (!apen) return;
    const klikk = (e: MouseEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    const tast = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        lukk(true);
      }
    };
    document.addEventListener("mousedown", klikk);
    document.addEventListener("keydown", tast, true);
    return () => {
      document.removeEventListener("mousedown", klikk);
      document.removeEventListener("keydown", tast, true);
    };
  }, [apen, ramme, lukk]);
}

/* =====================================================================
   AgentTur – én tur fra Leiv
   ===================================================================== */
/**
 * Svar på en godkjenning. Promise-et avvises hvis svaret ikke kom fram (kortet viser det). `valg.bekreftetRisiko`: du har
 * bekreftet advarselen for «Tillat alltid» på en kommando som kan kjøre programmer (`KjorAlltidDialog`).
 */
export type SvarGodkjenning = (id: string, svar: "ja" | "nei" | "alltid", valg?: Svarvalg) => Promise<unknown> | void;

export function AgentTur({
  modellnavn, lokal, deler, strommer, tid, borealisVersjon, kanVaske, arbeidsmappe, svarGodkjenning, provIgjen, siste, fokusSkrivefelt, tilgangsforslag, startet,
}: Omit<AgentTurProps, "svarGodkjenning"> & {
  /** Da meldingen ble sendt (ms). Tiden i «Arbeider …» regnes herfra. Mangler: fra turen ble vist. */
  startet?: number;
  svarGodkjenning?: SvarGodkjenning;
  /** Send forrige melding på nytt (bare på siste svar). */
  provIgjen?: () => void;
  /** Siste svar i samtalen: handlingene vises alltid, ikke bare ved pekeren. */
  siste?: boolean;
  /** Flytter fokus til skrivefeltet (etter svar på siste godkjenning med tastatur). */
  fokusSkrivefelt?: () => void;
  /** «Mange spørsmål? …» under kortet (visForslag i tilgangsvalg.ts). Vises bare mens et kort venter. */
  tilgangsforslag?: Tilgangsforslag;
}) {
  const { forLogg, rader, godkjenninger, kortene, etterLogg } = useMemo(() => delOppTur(deler), [deler]);
  // Det Leiv husker eller glemmer, står som egne linjer med «Angre», ikke inne i den sammenfoldede verktøylinjen.
  const { minnelinjer, verktoyrader } = useMemo(() => {
    const linjer: { id: string; minne: Minnesteg }[] = [];
    for (const r of rader) {
      const m = r.type === "steg" ? tolkMinnesteg(r.steg) : undefined;
      if (m && r.type === "steg") linjer.push({ id: r.steg.id, minne: m });
    }
    const ider = new Set(linjer.map((l) => l.id));
    return { minnelinjer: linjer, verktoyrader: ider.size ? rader.filter((r) => !(r.type === "steg" && ider.has(r.steg.id))) : rader };
  }, [rader]);
  // Svaret er teksten etter verktøybruken (det før er bare «Jeg leser notatene …»).
  const svartekst = tekstFra(etterLogg) || tekstFra(forLogg);
  const rot = useRef<HTMLElement>(null);
  const { oktId } = useFilvisning();

  /* Filer i svaret: hvert bilde stort én gang i samtalen, høyst ett lysbildekort
     (et filkort i teksten vinner over filene fra turen), og «Filer» uten det som alt står som bilde eller lysbildekort. */
  const tekstdeler = useMemo(() => [...forLogg, ...etterLogg].flatMap((d) => (d.type === "tekst" && d.tekst.trim() ? [d] : [])), [forLogg, etterLogg]);
  const tekster = useMemo(() => tekstdeler.map((d) => d.tekst), [tekstdeler]);
  const forste = useForsteBilder(oktId, tekster, rot);
  const filerDel = useMemo(() => deler.findLast((d): d is Extract<TurDel, { type: "filer" }> => d.type === "filer"), [deler]);
  const lysbilde = useMemo(() => velgLysbildekort(tekster.flatMap((t) => lokaleFiler(t).kort), filerDel?.filer ?? []), [tekster, filerDel]);
  // Figuren agenten laget uten å vise den, står etter teksten (høyst én).
  const figurfil = useMemo(() => velgFigurkort(tekster.flatMap((t) => [...lokaleFiler(t).bilder, ...lokaleFiler(t).kort]), filerDel?.filer ?? []), [tekster, filerDel]);
  const lysbildeTekst = lysbilde?.kilde === "tekst" ? tekster.findIndex((t) => lokaleFiler(t).kort.includes(lysbilde.streng)) : -1;
  const visteStrenger = useMemo(
    () => [
      ...tekster.flatMap((t, i) => lokaleFiler(t).bilder.filter((_, b) => forste[i]?.has(b))),
      ...(lysbilde?.kilde === "tekst" ? [lysbilde.streng] : []),
      ...tekster.flatMap((t) => visningskort(lokaleFiler(t).kort)),
    ],
    [tekster, forste, lysbilde],
  );
  const loste = useLosteStier(visteStrenger);
  const utelat = useMemo(
    () => (lysbilde?.kilde === "filer" || figurfil ? new Set([...loste, ...(lysbilde?.kilde === "filer" ? [lysbilde.fil.sti] : []), ...(figurfil ? [figurfil.sti] : [])]) : loste),
    [loste, lysbilde, figurfil],
  );
  const venter = godkjenninger.some((g) => !g.besvart);
  const sisteDel = deler[deler.length - 1];
  const skriver = strommer && sisteDel?.type === "tekst";
  // Leiv arbeider uten at noe annet i turen viser det: ingen tekst strømmer, intet steg pågår (spinner), ingen tankegang
  // («Tenker …») og intet kort venter. Da står «Arbeider …» med tiden som har gått.
  const stegPagar = rader.some((r) => r.type === "steg" && r.steg.resultat === undefined);
  const stille = strommer && !borealisVersjon && !skriver && !venter && !stegPagar && sisteDel?.type !== "tankegang";
  const vistFra = useRef(Date.now());
  const merkeTittel = `${modellnavn} · ${lokal ? "Lokal – data forlater ikke maskinen" : "Sky"}${tid ? ` · ${tid}` : ""}`;

  const visDel = (d: TurDel, i: number) => {
    if (d.type === "tekst") {
      if (!d.tekst.trim()) return null;
      const t = tekstdeler.indexOf(d);
      return (
        <SvarMarkdown
          key={i}
          tekst={d.tekst}
          strommer={strommer && d === sisteDel}
          arbeider={strommer}
          forste={forste[t]}
          lysbildekort={t >= 0 && t === lysbildeTekst && lysbilde?.kilde === "tekst" ? lysbilde.streng : undefined}
        />
      );
    }
    if (d.type === "tankegang") return <Tankegang key={i} tekst={d.tekst} tenker={strommer && d === sisteDel} />;
    if (d.type === "status") {
      // «Claude Code med Claude Opus 5.5 jobber i Leiv»: bare mappenavnet, hele stien i title.
      const s = kortStatuslinje(d.tekst);
      return <Systemlinje key={i} tekst={s.tekst} title={s.title} />;
    }
    return null;
  };

  return (
    <article ref={rot} className={`logg-tur${borealisVersjon ? " borealis" : ""}`} aria-label={borealisVersjon ? "Språkvasket versjon" : "Svar fra Leiv"}>
      {borealisVersjon ? (
        <div className="logg-merke borealis" title={merkeTittel}>
          <span className="prikk nordlys" aria-hidden="true" /> Språkvasket med NB Borealis
        </div>
      ) : (
        // I smal strøm vises merket bare mens turen ennå er tom (som tegn på at Leiv tenker).
        <div className={`logg-merke${strommer && !skriver && !venter ? " tenker" : ""}${deler.length === 0 ? " alene" : ""}`} title={merkeTittel}>
          <Logo str={18} etikett="Leiv" />
          {strommer && <span className="skjult-tekst">Leiv arbeider</span>}
        </div>
      )}
      {forLogg.map(visDel)}
      {(minnelinjer.length ? verktoyrader.some((r) => r.type === "steg") : rader.length > 0) && (
        <Verktoylinje rader={verktoyrader} strommer={strommer} venter={venter} godkjenninger={godkjenninger} kortene={kortene} arbeidsmappe={arbeidsmappe} />
      )}
      {minnelinjer.length > 0 && (
        <div className="mi-linjer" aria-live="polite">
          {minnelinjer.map((l) => (
            <Minnelinje key={l.id} stegId={l.id} minne={l.minne} oktId={oktId} lokal={lokal} />
          ))}
        </div>
      )}
      {(strommer || godkjenninger.length > 0) && (
        <div className="logg-godkjenninger" aria-live="polite">
          {godkjenninger.map((g) =>
            // «Sende til sky?»: innhold med fødselsnummer eller D-nummer til en skymodell (Personvernkort.tsx).
            erPersonvernkort(g) ? (
              <Personvernkort key={g.id} g={g} svar={svarGodkjenning} fokusSkrivefelt={fokusSkrivefelt} />
            ) : g.besvart ? (
              <Svartlinje key={g.id} g={g} arbeidsmappe={arbeidsmappe} />
            ) : (
              <Godkjenningskort key={g.id} g={g} svar={svarGodkjenning} arbeidsmappe={arbeidsmappe} samtale={oktId} fokusSkrivefelt={fokusSkrivefelt} />
            ),
          )}
          {tilgangsforslag && venter && <Forslagslinje {...tilgangsforslag} fokusSkrivefelt={fokusSkrivefelt} />}
        </div>
      )}
      {etterLogg.map((d, i) => visDel(d, i + 100_000))}
      {lysbilde?.kilde === "filer" && <Lysbildeplass ra={lysbilde.fil.sti} turfil={lysbilde.fil} />}
      {figurfil && <Figurplass ra={figurfil.sti} turfil={figurfil} arbeider={strommer} />}
      {filerDel && <FilerRad filer={filerDel.filer} utelat={utelat} arbeider={strommer} />}
      {stille && <Arbeider fra={startet ?? vistFra.current} />}
      {!strommer && svartekst && <Handlinger tekst={svartekst} kanVaske={kanVaske && !borealisVersjon} provIgjen={provIgjen} siste={siste} />}
    </article>
  );
}

/**
 * «Arbeider … 0:42» nederst i turen mens Leiv jobber uten at noe annet beveger seg. Tre prikker tones
 * rolig (står stille med redusert bevegelse). Ingen live-region: skjermleseren fikk «Leiv arbeider …» da turen startet, og
 * tiden er skjult for den, så den ikke får en ny melding hvert sekund.
 */
function Arbeider({ fra }: { fra: number }) {
  const [na, settNa] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => settNa(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sekunder = (na - fra) / 1000;
  return (
    <p className="logg-arbeider">
      <span className="logg-arbeider-prikker" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      Arbeider …
      {sekunder >= 1 && (
        <span className="logg-arbeider-tid" aria-hidden="true">
          {varighet(sekunder)}
        </span>
      )}
    </p>
  );
}

/* ---------- Tankegang: «Tenker …» og sammenfoldet tekst, bare mens turen pågår ---------- */
function Tankegang({ tekst, tenker }: { tekst: string; tenker: boolean }) {
  const [apen, settApen] = useState(false);
  const tekstId = useId();
  const boks = useRef<HTMLDivElement>(null);
  // Mens modellen tenker, følger den åpne teksten med nederst (som strømmen ellers).
  useEffect(() => {
    const el = boks.current;
    if (apen && tenker && el) el.scrollTop = el.scrollHeight;
  }, [apen, tenker, tekst]);
  const innhold = tekst.trim();
  if (!innhold && !tenker) return null;
  return (
    <div className={`logg-tanker${tenker ? " tenker" : ""}`}>
      <div className="logg-tanker-linje">
        {tenker && (
          <span className="logg-tanker-status">
            <span className="spinner" aria-hidden="true" />
            Tenker …
          </span>
        )}
        {innhold && (
          <button type="button" className="logg-tanker-knapp" aria-expanded={apen} aria-controls={tekstId} onClick={() => settApen(!apen)}>
            {apen ? "Skjul tankegang" : "Vis tankegang"}
            <IkonHoyre str={13} className="ikon logg-pil" />
          </button>
        )}
      </div>
      {apen && innhold && (
        <div ref={boks} className="logg-tanker-tekst" id={tekstId}>
          {innhold}
        </div>
      )}
    </div>
  );
}

/* ---------- Verktøybruk: én sammenfoldet linje ---------- */
function Verktoylinje({ rader, strommer, venter, godkjenninger, kortene, arbeidsmappe }: {
  rader: Rad[];
  strommer: boolean;
  venter: boolean;
  godkjenninger: Godkjenningsforesporsel[];
  /** Kortet som hører til hvert steg (`kortForStegene`). */
  kortene: Map<string, Godkjenningsforesporsel>;
  arbeidsmappe: string;
}) {
  const [apen, settApen] = useState(false);
  const listeId = useId();
  const steg = rader.flatMap((r) => (r.type === "steg" ? [r.steg] : []));
  // Mens Leiv venter på svar, bærer godkjenningskortet beskjeden: linjen viser bare det som er ferdig.
  const vises = venter ? steg.filter((s) => s.resultat !== undefined) : steg;
  const aktivt = strommer && !venter ? [...steg].reverse().find((s) => s.resultat === undefined) : undefined;
  if (venter && vises.length === 0) return null;

  let innhold: ReactNode;
  if (aktivt) {
    const b = beskriv(aktivt);
    innhold = (
      <>
        <span className="spinner" aria-hidden="true" />
        {erVask(aktivt) && <span className="prikk nordlys" aria-hidden="true" />}
        <span className="logg-verktoy-tekst">
          {b.pagar}
          {b.objekt && <> {b.objekt}</>} …
        </span>
      </>
    );
  } else {
    const vasket = vises.some((s) => erVask(s) && s.resultat !== undefined && !s.feil);
    const andre = vises.filter((s) => !erVask(s));
    const avslatte = andre.filter(avslattAvBruker);
    const stoppede = andre.filter((s) => stoppetAvBruker(s) || (s.resultat === undefined && !strommer));
    const feilet = andre.filter((s) => s.feil && !avslattAvBruker(s) && !stoppetAvBruker(s)).length;
    const brukte = andre.length - avslatte.length - stoppede.length;
    const alene = (s: LoggSteg) => stegTekst(s, strommer, godkjenninger, arbeidsmappe, kortene);
    const biter: string[] = [];
    if (brukte > 0) biter.push(`Brukte ${brukte} verktøy`);
    if (avslatte.length) biter.push(biter.length === 0 && avslatte.length === 1 && !stoppede.length ? alene(avslatte[0]) : `${avslatte.length} avslått`);
    if (stoppede.length) biter.push(biter.length === 0 && stoppede.length === 1 ? alene(stoppede[0]) : `${stoppede.length} stoppet`);
    if (feilet) biter.push(`${feilet} feilet`);
    const ikon = avslatte.length || feilet ? <IkonKryss str={15} /> : stoppede.length ? <span className="logg-strek" aria-hidden="true" /> : <IkonHake str={15} />;
    innhold = (
      <>
        {ikon}
        <span className="logg-verktoy-tekst">
          {biter.join(" · ")}
          {biter.length > 0 && vasket && <span aria-hidden="true"> · </span>}
          {vasket && (
            <>
              <span className="prikk nordlys" aria-hidden="true" /> Språkvasket med NB Borealis
            </>
          )}
          {biter.length === 0 && !vasket && "Ferdig"}
        </span>
      </>
    );
  }

  return (
    <div className="logg-verktoy">
      <button type="button" className="logg-verktoy-linje" aria-expanded={apen} aria-controls={listeId} onClick={() => settApen(!apen)}>
        {innhold}
        <IkonHoyre str={14} className="ikon logg-pil" />
      </button>
      {apen && (
        <ul className="logg-steg-liste" id={listeId}>
          {rader.map((r, i) =>
            r.type === "steg" ? (
              <StegRad key={r.steg.id || i} steg={r.steg} strommer={strommer} godkjenninger={godkjenninger} kortene={kortene} arbeidsmappe={arbeidsmappe} />
            ) : (
              <li key={i} className="logg-notat">
                {r.type === "notat" ? <SvarMarkdown tekst={r.tekst} /> : r.type === "tankegang" ? <Tankegang tekst={r.tekst} tenker={false} /> : r.tekst}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function StegRad({ steg, strommer, godkjenninger, kortene, arbeidsmappe }: { steg: LoggSteg; strommer: boolean; godkjenninger: Godkjenningsforesporsel[]; kortene: Map<string, Godkjenningsforesporsel>; arbeidsmappe: string }) {
  const [apen, settApen] = useState(false);
  const [raa, settRaa] = useState(false);
  const detaljId = useId();
  const pagar = steg.resultat === undefined;
  const avslatt = avslattAvBruker(steg);
  const stoppet = stoppetAvBruker(steg);
  const tekst = stegTekst(steg, strommer, godkjenninger, arbeidsmappe, kortene);
  const harDetaljer = Object.keys(steg.input).length > 0 || steg.resultat !== undefined;
  // «Opprettet lag_figurer.py»: filnavnet er en lenke som viser filen i Filer.
  const medFil = avslatt || stoppet ? undefined : stegFil(steg, tekst);
  // «Kjørte en kommando»: hele kommandoen står under linjen, også i en lagret samtale.
  const { kommando, linjeskift } = handling({ navn: steg.navn, input: steg.input }, arbeidsmappe);

  // Filer Leiv skrev eller endret: vis innholdet slik brukeren leser det, rådata bak «Detaljer».
  const { navn } = tolkNavn(steg.navn);
  const visning = SKRIV.has(navn) ? (
    <Filinnhold navn={sisteLedd(filSti(steg.input))} tekst={tekstAv(steg.input.innhold) || tekstAv(steg.input.content)} />
  ) : ENDRE.has(navn) ? (
    <Diff input={steg.input} />
  ) : null;
  const radata = (
    <>
      {Object.keys(steg.input).length > 0 && <pre>{kort(formaterInput(steg.input), 20_000)}</pre>}
      {steg.resultat !== undefined && <pre className={steg.feil ? "feil" : undefined}>{kort(steg.resultat, 20_000) || "(tomt)"}</pre>}
    </>
  );

  const knapp = (
    <button
      type="button"
      className="logg-steg-knapp"
      aria-expanded={apen}
      aria-controls={detaljId}
      onClick={() => settApen(!apen)}
      disabled={!harDetaljer}
      title={stegDetalj(steg) || undefined}
      aria-label={medFil ? `${tekst}${steg.feil && !avslatt && !stoppet ? " (feilet)" : ""}` : undefined}
    >
      <span className="logg-steg-status" aria-hidden="true">
        {pagar ? strommer ? <span className="spinner" /> : <span className="logg-strek" /> : stoppet ? <span className="logg-strek" /> : steg.feil ? <IkonKryss str={13} /> : <IkonHake str={13} />}
      </span>
      {erVask(steg) && <span className="prikk nordlys" aria-hidden="true" />}
      <span className="logg-steg-tekst">{medFil ? medFil.for.trimEnd() : tekst}</span>
      {steg.feil && !avslatt && !stoppet && <span className="skjult-tekst">(feilet)</span>}
    </button>
  );

  return (
    <li className={`logg-steg${steg.feil && !stoppet ? " feil" : ""}`}>
      {medFil ? (
        <div className={`logg-steg-rad${harDetaljer ? "" : " uten-detaljer"}`}>
          {knapp}
          <FilLenke ra={medFil.sti} etikett={medFil.fil} />
        </div>
      ) : (
        knapp
      )}
      {kommando && !apen && <Kommando tekst={kommando} linjeskift={linjeskift} className="logg-steg-kommando" form="steg" />}
      {apen && (
        <div className="logg-steg-detaljer" id={detaljId}>
          {visning ? (
            <>
              {visning}
              {steg.feil && !avslatt && !stoppet && <p className="logg-steg-feil">{kort(steg.resultat ?? "", 300)}</p>}
              <button type="button" className="knapp tekst liten logg-detaljer-knapp" aria-expanded={raa} onClick={() => settRaa(!raa)}>
                Detaljer
              </button>
              {raa && radata}
            </>
          ) : (
            radata
          )}
        </div>
      )}
    </li>
  );
}

/* ---------- Innhold i en fil, slik brukeren leser den ---------- */
const KODE_FIL = /\.(json|js|mjs|cjs|ts|tsx|jsx|py|sh|bash|ps1|bat|css|s?html?|xml|ya?ml|toml|ini|cfg|sql|csv|tsv|java|kt|c|cc|cpp|h|hpp|cs|go|rs|rb|php|swift|r|lua|pl|diff|patch)$/i;
/** Så mange tegn står i «Vis» før «… N tegn til» og «Vis alle». */
const MAKS_FILVISNING = 12_000;

/**
 * Filen slik den lagres: ren tekst, også Markdown, så ingenting i filen er skjult av formateringen (lenkedefinisjoner og
 * kommentarer synes ikke når Markdown gjengis). Usynlige tegn og retningstegn står som ⟨U+202E⟩, som i kommandokortet. En
 * lang fil vises med «… N tegn til» og «Vis alle», så det står hvor mye som ikke vises.
 */
export function Filinnhold({ navn, tekst }: { navn: string; tekst: string }) {
  const [alle, settAlle] = useState(false);
  if (!tekst) return <p className="logg-forhand-tom">Tom fil</p>;
  const kuttet = !alle && tekst.length > MAKS_FILVISNING;
  return (
    <>
      <pre className={`logg-forhand${KODE_FIL.test(navn) ? "" : " logg-forhand-tekst"}`} tabIndex={0} aria-label="Innholdet i filen">
        <SynligTekst tekst={kuttet ? tekst.slice(0, MAKS_FILVISNING) : tekst} />
      </pre>
      {kuttet && (
        <p className="logg-kommando-hint">
          … {tall(tekst.length - MAKS_FILVISNING)} tegn til.{" "}
          <button type="button" className="knapp tekst liten" onClick={() => settAlle(true)}>
            Vis alle
          </button>
        </p>
      )}
      {harUsynligeTegn(tekst) && <p className="logg-kommando-hint">{USYNLIGE_TEGN_I_TEKST}</p>}
    </>
  );
}

export function Diff({ input }: { input: Record<string, unknown> }) {
  const biter: { fra: string; til: string }[] = Array.isArray(input.edits)
    ? (input.edits as Record<string, unknown>[]).map((e) => ({ fra: tekstAv(e.old_string), til: tekstAv(e.new_string) }))
    : [{ fra: tekstAv(input.gammel_tekst) || tekstAv(input.old_string), til: tekstAv(input.ny_tekst) || tekstAv(input.new_string) || tekstAv(input.new_source) }];
  return (
    <>
      <div className="logg-diff" role="group" aria-label="Endringer">
        {biter.map((b, i) => (
          <div key={i} className="logg-diff-del">
            {diff(b.fra ? b.fra.split("\n") : [], b.til ? b.til.split("\n") : []).map((op, j) => (
              <div key={j} className={`logg-diff-linje ${op.t}`}>
                <span className="logg-diff-tegn" aria-hidden="true">{op.t === "ut" ? "−" : op.t === "inn" ? "+" : " "}</span>
                <span className="skjult-tekst">{op.t === "ut" ? "Fjernes: " : op.t === "inn" ? "Legges til: " : ""}</span>
                {/* Usynlige tegn og retningstegn står som ⟨U+202E⟩, som i kommandokortet. */}
                <span>{op.v ? <SynligTekst tekst={op.v} /> : " "}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {biter.some((b) => harUsynligeTegn(b.fra) || harUsynligeTegn(b.til)) && <p className="logg-kommando-hint">{USYNLIGE_TEGN_I_TEKST}</p>}
    </>
  );
}

/* ---------- Godkjenning: kompakt kort ---------- */

/** `title` på «✓ Tillatt» / «✗ Avslått»: spørsmålet, og kommandoen når det var en (usynlige tegn står som ⟨U+202E⟩). */
function svartTittel(g: Godkjenningsforesporsel, arbeidsmappe: string): string {
  const h = handling(g, arbeidsmappe);
  return `${medMappe(h)}?${h.kommando ? `\n${medSynligeTegn(kommandoFra(g.input))}` : ""}`;
}

/**
 * Tekst der usynlige tegn står som ⟨U+202E⟩ eller ⟨CR⟩, merket så de skiller seg fra resten. Med `mellomrom` står hvert
 * mellomrom i en `logg-kommando-mellomrom` med en svak prikk (samtale.css), og en tabulator med en prikk for hver
 * tegnbredde. I en kommando kan linjen brytes akkurat ved et mellomrom, og uten prikken ser `rm -rf ~/ prosjekt` da ut
 * som `rm -rf ~/prosjekt`. Et mellomrom eller en tabulator etter \ sist på en linje (`echo a\ `) synes også. Teksten er
 * den samme, så kopiering gir mellomrommene. Med `forveksling` (kommandoer) står tegn som ligner på tegn skallet bruker
 * (`FORVEKSLING` i usynligetegn.ts, som ∖ for \) og bokstaver fra andre alfabeter som ligner på latinske
 * (`blandetAlfabet`, som kyrillisk і i gіthub), i en stiplet ramme (`logg-kommando-forveksling`) med kodepunktet i `title`. Er teksten en bit av kommandoen
 * (en linje, en del av en kuttet linje eller en bit mellom merkene i advarselen), får `forveksling` treffene for hele
 * kommandoen og hvor biten starter (`Forvekslingskart`), så rammen står der den står for hele kommandoen.
 */
function SynligTekst({ tekst, mellomrom, forveksling }: { tekst: string; mellomrom?: boolean; forveksling?: boolean | Forvekslingskart }) {
  // All teksten her er kommandoens egne tegn. Merkene Leiv setter inn (␣, ⟨TAB⟩ og ⏎), står utenfor (`Kommando` og
  // `KjorAlltidDialog`), så en ⏎ i selve kommandoen alltid får rammen.
  return (
    <>
      {synligeTegn(tekst, { forveksling }).map((d, i) =>
        d.usynlig ? (
          <span key={i} className="logg-kommando-usynlig">
            {d.tekst}
          </span>
        ) : d.forveksling ? (
          <span key={i} className="logg-kommando-forveksling" title={d.kode}>
            {d.tekst}
          </span>
        ) : mellomrom ? (
          <Fragment key={i}>
            {d.tekst.split(/( +|\t+)/).map((del, j) =>
              del.startsWith(" ") || del.startsWith("\t") ? (
                <span key={j} className="logg-kommando-mellomrom">
                  {del}
                </span>
              ) : (
                del
              ),
            )}
          </Fragment>
        ) : (
          d.tekst
        ),
      )}
    </>
  );
}

/**
 * Kommandoen i kortet, i stegene og i linjen etter svaret: i mono, brutt over så
 * mange linjer som trengs, og aldri avkortet uten at det står hvor mye som mangler. Flere tomme linjer står som
 * «… 18 tomme linjer …». Er kommandoen lang, står starten og slutten med «… 25 linjer til» og «Vis alle» imellom, så
 * det som kjøres til slutt, alltid synes (`kommandorader`). Usynlige tegn står som ⟨U+202E⟩. Linjeskift etter \ til
 * slutt står som ⏎ sist, uten ramme (`linjeskift`).
 */
function Kommando({ tekst, linjeskift = 0, title, className, skjult, form }: {
  tekst: string;
  /** Hvor mange av tegnene sist i `tekst` som er merket ⏎ for linjeskift etter \ til slutt (`Handling.linjeskift`). */
  linjeskift?: number;
  title?: string;
  className?: string;
  /**
   * Skjult for skjermlesere, uten knapper: linjen står i en live-region, og kommandoen er lest opp med kortet. Den står
   * også under «Kjørte en kommando».
   */
  skjult?: boolean;
  /** Hvor mye som står før «… N linjer til»: kortet, stegene eller linjen etter svaret (KOMMANDOGRENSER). */
  form: keyof typeof KOMMANDOGRENSER;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [alle, settAlle] = useState(false);
  // Merkene ⏎ står for seg sist i den siste raden, aldri i teksten som får rammen for tegn som ligner på andre.
  const grunn = linjeskift ? tekst.slice(0, -linjeskift) : tekst;
  const rader = kommandorader(grunn, KOMMANDOGRENSER[form], alle);
  // Rammen for tegn som ligner på andre regnes ut for hele kommandoen, ikke for hver linje eller del for seg: et ord
  // som deles av et usynlig tegn eller et kutt, er fortsatt ett ord.
  const treff = useMemo(() => forvekslingstreff(grunn), [grunn]);
  const hale = "⏎".repeat(linjeskift);
  const visAlle = () => {
    settAlle(true);
    // Knappen forsvinner: fokus til kommandoen, så tastaturet ikke mister plassen.
    requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
  };
  const merke = (tekst: string, knapp: string, blokk?: boolean) => (
    <span className={`logg-kommando-merke${blokk ? " blokk" : ""}`}>
      {tekst}
      {!skjult && (
        <>
          {" "}
          <button type="button" className="logg-kommando-vis" onClick={visAlle}>
            {knapp}
          </button>
        </>
      )}
    </span>
  );
  return (
    <div
      ref={ref}
      className={`logg-kommando${className ? ` ${className}` : ""}`}
      title={title}
      {...(skjult ? { "aria-hidden": true } : { tabIndex: -1, role: "group", "aria-label": "Kommandoen" })}
    >
      {/* Hver linje for seg, med hengende innrykk: en linje som brytes, fortsetter litt inn, så du ser hvor de ekte
          linjeskiftene i kommandoen er. */}
      <code>
        {rader.map((r, i) => (
          <span key={i} className={`logg-kommando-linje${r.type === "linje" ? "" : " merket"}`}>
            {r.type === "linje" ? (
              r.tekst || (hale && i === rader.length - 1) ? (
                <>
                  <SynligTekst tekst={r.tekst} mellomrom forveksling={{ treff, fra: r.fra }} />
                  {i === rader.length - 1 && hale}
                </>
              ) : (
                " "
              )
            ) : r.type === "tomme" ? (
              <span className="logg-kommando-merke">… {r.antall} tomme linjer …</span>
            ) : r.type === "skjult" ? (
              merke(`… ${tall(r.antall)} ${r.antall === 1 ? "linje" : "linjer"} til`, "Vis alle")
            ) : (
              // Én svært lang linje: starten, så «… 1 969 tegn til i samme linje» og slutten for seg, med samme innrykk
              // som resten av linjen.
              <>
                <SynligTekst tekst={r.for} mellomrom forveksling={{ treff, fra: r.fra }} />
                {merke(`… ${tall(r.tegn)} tegn til i samme linje`, "Vis hele", true)}
                <span className="logg-kommando-blokk">
                  <SynligTekst tekst={r.etter} mellomrom forveksling={{ treff, fra: r.fra + r.for.length + r.tegn }} />
                  {i === rader.length - 1 && hale}
                </span>
              </>
            )}
          </span>
        ))}
      </code>
    </div>
  );
}

/**
 * «✓ Tillatt» / «✗ Avslått» der kortet sto. For en kommando står kommandoen dempet etter: kort, med første og siste
 * linje og «… N linjer til» imellom. Hele står under «Kjørte en kommando». Linjen står i live-regionen:
 * skjermleseren får bare «Tillatt» (kommandoen ble lest opp med kortet, og står i stegene).
 */
function Svartlinje({ g, arbeidsmappe }: { g: Godkjenningsforesporsel; arbeidsmappe: string }) {
  const h = handling(g, arbeidsmappe);
  return (
    <div className={`logg-svart${h.kommando ? " med-kommando" : ""}`} title={svartTittel(g, arbeidsmappe)}>
      <span className="logg-svart-merke">
        {g.godkjent ? <IkonHake str={14} /> : <IkonKryss str={14} />} {g.godkjent ? "Tillatt" : "Avslått"}
      </span>
      {h.kommando && <Kommando tekst={h.kommando} linjeskift={h.linjeskift} skjult form="svar" />}
    </div>
  );
}

export interface Tilgangsforslag {
  /** Valgene som hjelper for kortet som venter (`forslagsvalg` i tilgangsvalg.ts). */
  valg: Forslagsvalg;
  /**
   * Åpner bekreftelsen «Gi Leiv full tilgang?» (samme som i skrivefeltet). `fokusEtterJa` gir elementet som skal ha fokus
   * når du har sagt ja: linjen forsvinner da, og kortet som venter skal ha fokus, ikke skrivefeltet.
   */
  gi: (fokusEtterJa: () => HTMLElement | null | undefined) => void;
  /** Lukker forslaget for godt. */
  lukk: () => void;
}

/** «Mange spørsmål? …» (`forslagsbiter` i tilgangsvalg.ts). Rolig og dempet, også lenken, med ✕ som lukker den for godt. */
function Forslagslinje({ valg, gi, lukk, fokusSkrivefelt }: Tilgangsforslag & { fokusSkrivefelt?: () => void }) {
  const rot = useRef<HTMLParagraphElement>(null);
  // Kortet som venter (selve kortet, ikke «Tillat»). Rammen rundt kortene blir stående når linjen forsvinner.
  const ventendeKort = () => {
    const ramme = rot.current?.parentElement;
    return () => {
      const kort = ramme ? nesteVentendeKort(ramme) : null;
      if (kort && !kort.hasAttribute("tabindex")) kort.tabIndex = -1;
      return kort;
    };
  };
  const lukkOgFlyttFokus = () => {
    // Knappen forsvinner: fokus til kortet som venter, ellers skrivefeltet.
    const kort = ventendeKort()();
    lukk();
    if (kort) fokuserKort(kort);
    else fokusSkrivefelt?.();
  };
  return (
    <p ref={rot} className="logg-forslag">
      <span>
        {forslagsbiter(valg).map((b, i) =>
          "tekst" in b ? (
            b.tekst
          ) : "lenke" in b ? (
            <button key={i} type="button" className="logg-forslag-lenke" onClick={() => gi(ventendeKort())}>
              {b.lenke}
            </button>
          ) : (
            // ⋯ heter «Flere valg» for skjermlesere, som knappen på kortet.
            <span key={i} role="img" aria-label={MENY_NAVN}>
              {MENY_TEGN}
            </span>
          ),
        )}
      </span>
      <button type="button" className="knapp tekst ikonknapp liten logg-forslag-lukk" aria-label="Lukk forslaget" title="Lukk" onClick={lukkOgFlyttFokus}>
        <IkonKryss str={14} />
      </button>
    </p>
  );
}
function Godkjenningskort({ g, svar, arbeidsmappe, samtale, fokusSkrivefelt }: {
  g: Godkjenningsforesporsel;
  svar?: SvarGodkjenning;
  arbeidsmappe: string;
  /** Samtalen kortet står i. Bekreftelsen for «Tillat alltid» på en kommando gjelder samtalen (`kjorAlltidSteg`). */
  samtale?: string;
  fokusSkrivefelt?: () => void;
}) {
  // En e-post vises åpen fra start: mottakerne og hele teksten skal sees før brukeren svarer.
  const [vis, settVis] = useState(() => handling(g, arbeidsmappe).type === "epost");
  const [meny, settMeny] = useState(false);
  // Advarselen før «Tillat alltid» lagres for en kommando som kan kjøre programmer (`KjorAlltidDialog`).
  const [advarsel, settAdvarsel] = useState(false);
  const [sendt, settSendt] = useState<"ja" | "nei" | "alltid" | null>(null);
  const [svarfeil, settSvarfeil] = useState("");
  const [utlopt, settUtlopt] = useState(false);
  const forhandId = useId();
  const kortRef = useRef<HTMLElement>(null);
  const menyRamme = useRef<HTMLDivElement>(null);
  const menyKnapp = useRef<HTMLButtonElement>(null);
  // Knappene og «Tillat alltid» virker først når de har stått synlige og stille en liten stund (klikksperre.ts).
  const knapper = useRef<HTMLDivElement>(null);
  const menyListe = useRef<HTMLDivElement>(null);
  const sperre = useKlikksperre(knapper, !utlopt);
  const menySperre = useKlikksperre(menyListe, meny);
  const h = handling(g, arbeidsmappe);
  // «Vis» står på alle kort (også når kortet viser hele kommandoen), som kurset og filmene viser. For en kommando viser
  // den kommandoen ordrett, også med en cd til arbeidsmappen foran.
  const visKnapp = !erFigurgodkjenning(g);
  const lukkMeny = useCallback((tilbake: boolean) => {
    settMeny(false);
    if (tilbake) menyKnapp.current?.focus();
  }, []);
  useLukkUtenfor(meny, menyRamme, lukkMeny);

  const velg = (s: "ja" | "nei" | "alltid", valg?: Svarvalg) => {
    if (sendt || utlopt) return;
    const aktivt = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const hadteFokus = !!aktivt && !!kortRef.current?.contains(aktivt);
    settSendt(s);
    settMeny(false);
    settSvarfeil("");
    // Kortet forsvinner når svaret er registrert: flytt fokus før det skjer (til neste kort, ikke til «Tillat» på det, ellers
    // skrivefeltet).
    if (hadteFokus) {
      const neste = nesteVentendeKort(document, kortRef.current);
      if (neste) fokuserKort(neste);
      else if (aktivt.matches(":focus-visible") || window.matchMedia("(pointer: fine)").matches) fokusSkrivefelt?.();
    }
    const svaret = valg ? svar?.(g.id, s, valg) : svar?.(g.id, s);
    if (svaret instanceof Promise) {
      svaret.catch((e: Error) => {
        if (/ikke lenger aktiv/i.test(e.message)) settUtlopt(true);
        else {
          settSendt(null);
          settSvarfeil(e.message || "Svaret kom ikke fram");
        }
      });
    }
  };

  /**
   * «Tillat alltid». En kommando som kan kjøre programmer (`alltidRisiko`), får først advarselen. Har du bekreftet den
   * før i samtalen, og kommandoen ikke har en ekstra advarsel, sendes svaret med en gang (`kjorAlltidSteg`).
   */
  const velgAlltid = () => {
    if (sendt || utlopt) return;
    const steg = kjorAlltidSteg(g, samtale);
    if (steg === "advar") {
      settMeny(false);
      settAdvarsel(true);
      return;
    }
    velg("alltid", steg === "bekreftet" ? { bekreftetRisiko: true } : undefined);
  };

  return (
    // tabIndex -1: «1 venter på deg» gir fokus til kortet, ikke til Tillat, så et Enter til ikke godkjenner før kortet
    // er lest.
    <section ref={kortRef} className="logg-godkjenning" aria-label={`${medMappe(h)}?`} tabIndex={-1} onKeyDown={stoppGjentatteTaster}>
      <div className="logg-godkjenning-topp">
        <span className="logg-godkjenning-tittel">
          {h.setning}
          {h.mappe && (
            <span className="logg-godkjenning-mappe" title={h.mappe}>
              {" "}i {h.mappe}
            </span>
          )}
          ?
        </span>
        {visKnapp && (
          <button type="button" className="knapp tekst liten" aria-expanded={vis} aria-controls={forhandId} onClick={() => settVis(!vis)}>
            {vis ? "Skjul" : "Vis"}
          </button>
        )}
      </div>
      {/* Figuren Leiv har tegnet, når bildet er en PNG på høyst 400 000 tegn. */}
      {godkjenningsbilde(g) && <img className="logg-godkjenning-bilde" src={godkjenningsbilde(g)} alt={godkjenningsbildeAlt(g)} />}
      {h.kommando && !vis && <Kommando tekst={h.kommando} linjeskift={h.linjeskift} title={medSynligeTegn(kommandoFra(g.input))} className="logg-godkjenning-kommando" form="kort" />}
      {vis && (
        <div id={forhandId}>
          <Forhandsvisning g={g} type={h.type} />
        </div>
      )}
      {h.kommando && harUsynligeTegn(kommandoFra(g.input)) && <p className="logg-kommando-hint">{USYNLIGE_TEGN_MERKNAD}</p>}
      {h.kommando && harForvekslingstegn(kommandoFra(g.input)) && <p className="logg-kommando-hint">{FORVEKSLING_MERKNAD}</p>}
      {h.kommando && harBlandetAlfabet(kommandoFra(g.input)) && <p className="logg-kommando-hint">{ALFABET_MERKNAD}</p>}
      {utlopt ? (
        <p className="logg-godkjenning-utlopt">Ikke lenger aktiv</p>
      ) : (
        <div ref={knapper} className={`logg-godkjenning-knapper${sperre.klar ? "" : " sperret"}`}>
          <button type="button" className="knapp primar liten logg-tillat" onClick={(e) => sperre.godta(e) && velg("ja")} disabled={!!sendt} aria-disabled={sperre.klar ? undefined : true}>
            {sendt === "ja" || sendt === "alltid" ? <span className="spinner" aria-hidden="true" /> : null} Tillat
          </button>
          <button type="button" className="knapp tekst liten rod" onClick={(e) => sperre.godta(e) && velg("nei")} disabled={!!sendt} aria-disabled={sperre.klar ? undefined : true}>
            {sendt === "nei" ? <span className="spinner" aria-hidden="true" /> : null} Avslå
          </button>
          {/* «Tillat alltid» vises bare når valget kan lagres: ikke for filer som kan starte kode, filer utenfor arbeidsmappen o.l.
              For kommandoer bare i Leivs eget kommandoverktøy (alltidNokkelFor i src/agent/verktoy.ts). En kommando som kan
              kjøre programmer, får først advarselen (KjorAlltidDialog). Claude Codes Bash får aldri valget. */}
          {g.alltid !== false && (
          <div className="logg-meny-ramme" ref={menyRamme}>
            <button
              ref={menyKnapp}
              type="button"
              className="knapp tekst ikonknapp liten"
              aria-label="Flere valg"
              title="Flere valg"
              aria-haspopup="menu"
              aria-expanded={meny}
              disabled={!!sendt}
              aria-disabled={sperre.klar ? undefined : true}
              onClick={(e) => sperre.godta(e) && settMeny(!meny)}
            >
              <IkonPrikker />
            </button>
            {meny && (
              <div ref={menyListe} className={`popover logg-meny${menySperre.klar ? "" : " sperret"}`} role="menu">
                <button type="button" role="menuitem" autoFocus aria-disabled={menySperre.klar ? undefined : true} onClick={(e) => menySperre.godta(e) && velgAlltid()}>
                  Tillat alltid i denne samtalen
                </button>
              </div>
            )}
          </div>
          )}
          {svarfeil && (
            <span className="logg-godkjenning-feil" role="alert" title={svarfeil}>
              {kort(svarfeil, 80)}
            </span>
          )}
        </div>
      )}
      {/* I document.body: rammen rundt kortene har sin egen stabel (isolation), så dialogen må stå utenfor den. */}
      {advarsel &&
        createPortal(
        <KjorAlltidDialog
          g={g}
          bekreft={() => {
            settAdvarsel(false);
            kjorAlltidGodtatt(g, samtale);
            // Fokus tilbake til kortet først, så `velg` flytter det videre til neste kort eller skrivefeltet.
            menyKnapp.current?.focus();
            velg("alltid", { bekreftetRisiko: true });
          }}
          avbryt={() => {
            settAdvarsel(false);
            menyKnapp.current?.focus();
          }}
        />,
          document.body,
        )}
    </section>
  );
}

/**
 * Advarselen før «Tillat alltid» lagres for en kommando som kan kjøre programmer (tekstene i tilgangsvalg.ts). Viser hele
 * kommandoen ordrett (`OrdrettKommando`, som «Vis»), med usynlige tegn som ⟨U+202E⟩, tegn som ligner på tegn skallet
 * bruker og tegn som ser ut som vanlige bokstaver eller tall, men er andre tegn (`blandetAlfabet`), i en stiplet ramme,
 * mellomrom som ellers ikke synes som ␣ og ⟨TAB⟩, linjeskift etter \ til slutt som ⏎ (`synligeMellomrom`) og de andre
 * mellomrommene med en svak prikk, i et felt som ruller. Ekstra linjer (passord og nøkler, tegn som ikke synes eller ligner på andre
 * tegn, bokstaver fra andre alfabeter, lang kommando) står først. «Avbryt» har fokus, og «Tillat alltid» virker først
 * når dialogen har stått stille en liten stund (klikksperre.ts). Esc og et klikk utenfor avbryter.
 */
export function KjorAlltidDialog({ g, bekreft, avbryt }: {
  g: Pick<Godkjenningsforesporsel, "input" | "alltidRisiko" | "alltidAdvarsler">;
  bekreft: () => void;
  avbryt: () => void;
}) {
  const avbrytKnapp = useRef<HTMLButtonElement>(null);
  const tillatKnapp = useRef<HTMLButtonElement>(null);
  const sperre = useKlikksperre(tillatKnapp);
  useEffect(() => {
    avbrytKnapp.current?.focus();
  }, []);
  const { ekstra, vanlige } = kjorAlltidLinjer(g);
  const kommando = kommandoFra(g.input);
  // Skjermlesere leser advarselen etter tittelen, før knappen som har fokus.
  const advarselId = useId();
  return (
    <Modal
      tittel={KJOR_ALLTID_TITTEL}
      lukk={avbryt}
      bredde={500}
      klasse="logg-kjoralltid"
      beskrevetAv={advarselId}
      fot={
        <>
          <button ref={avbrytKnapp} type="button" className="knapp tekst" onClick={avbryt}>
            {KJOR_ALLTID_AVBRYT}
          </button>
          <button
            ref={tillatKnapp}
            type="button"
            className={`knapp fare logg-kjoralltid-tillat${sperre.klar ? "" : " sperret"}`}
            aria-disabled={sperre.klar ? undefined : true}
            onClick={(e) => sperre.godta(e) && bekreft()}
          >
            {KJOR_ALLTID_KNAPP}
          </button>
        </>
      }
    >
      {/* Feltet ruller bare for en lang kommando, som har linjen «lang». Ellers står hele kommandoen uten rulling. */}
      <pre className={`logg-forhand logg-forhand-kommando logg-kjoralltid-kommando${erLangKommando(kommando) ? "" : " hel"}`} tabIndex={0} aria-label={KJOR_ALLTID_KOMMANDO}>
        $ <OrdrettKommando kommando={kommando} />
      </pre>
      <div id={advarselId}>
        {ekstra.map((t) => (
          <p key={t} className="logg-kjoralltid-ekstra">
            <IkonAdvarsel str={15} /> <strong>{t}</strong>
          </p>
        ))}
        {vanlige.map((t, i) => (
          <p key={t}>{i === 0 ? <strong>{t}</strong> : t}</p>
        ))}
      </div>
    </Modal>
  );
}

/**
 * Hele kommandoen ordrett, for «Vis» og advarselen før «Tillat alltid»: mellomrom som ellers ikke synes, som ␣ og ⟨TAB⟩,
 * linjeskift etter \ til slutt som ⏎ (`synligeMellomromBiter`), og de andre mellomrommene med en svak prikk. Merkene
 * Leiv setter inn, står uten ramme. Bare tegnene i kommandoen kan få rammen for tegn som ligner på andre, så en ⏎ i selve
 * kommandoen får den.
 */
function OrdrettKommando({ kommando }: { kommando: string }) {
  const treff = useMemo(() => forvekslingstreff(kommando), [kommando]);
  return (
    <>
      {synligeMellomromBiter(kommando).map((b, i) => (b.merke ? <Fragment key={i}>{b.tekst}</Fragment> : <SynligTekst key={i} tekst={b.tekst} mellomrom forveksling={{ treff, fra: b.fra }} />))}
    </>
  );
}

export function Forhandsvisning({ g, type }: { g: Godkjenningsforesporsel; type: Handlingstype }) {
  const inn = g.input;
  // En fil som skrives over: linjene som fjernes (−) og legges til (+), som for «Endre …?». Ellers hele den nye filen.
  if (type === "fil" && typeof g.forrige === "string") {
    return <Diff input={{ old_string: g.forrige, new_string: tekstAv(inn.innhold) || tekstAv(inn.content) }} />;
  }
  if (type === "fil") return <Filinnhold navn={sisteLedd(filSti(inn))} tekst={tekstAv(inn.innhold) || tekstAv(inn.content)} />;
  if (type === "endring") return <Diff input={inn} />;
  // Hele kommandoen, også `cd` foran, med usynlige tegn som ⟨U+202E⟩ og linjeskift etter \ til slutt som ⏎, som i
  // advarselen. En lang kommando ruller i feltet, så det må kunne nås med tastaturet.
  if (type === "kommando") {
    return (
      <pre className="logg-forhand logg-forhand-kommando" tabIndex={0} aria-label="Hele kommandoen">
        $ <OrdrettKommando kommando={kommandoFra(inn)} />
      </pre>
    );
  }
  if (type === "nett") return <pre className="logg-forhand">{tekstAv(inn.adresse) || tekstAv(inn.url) || tekstAv(inn.query)}</pre>;
  // Ultracode: beskrivelsen og fasene fra skriptet over selve skriptet. Skriptet er langt, så
  // feltet ruller og må kunne nås med tastaturet (axe: scrollable-region-focusable).
  if (tolkNavn(g.navn).navn === "Workflow" && typeof inn.script === "string") {
    return (
      <pre className="logg-forhand" tabIndex={0} aria-label="Skriptet for arbeidsflyten">
        {arbeidsflytForhandsvisning(inn)}
      </pre>
    );
  }
  if (type === "epost") {
    // Alle mottakerne (også kopi og blindkopi), emnet og hele teksten.
    return <pre className="logg-forhand logg-forhand-tekst">{epostForhandsvisning(inn) ?? formaterInput(inn)}</pre>;
  }
  return <pre className="logg-forhand">{Object.keys(inn).length ? kort(formaterInput(inn), 6000) : g.beskrivelse}</pre>;
}

/* ---------- Under ferdig svar: kopier, vask, prøv igjen ---------- */
function Handlinger({ tekst, kanVaske, provIgjen, siste }: { tekst: string; kanVaske: boolean; provIgjen?: () => void; siste?: boolean }) {
  const [kopiert, settKopiert] = useState(false);
  const [vask, settVask] = useState<Vaskeresultat | null>(null);
  const { start, stopp, vasker, stoppet } = useSprakvask();
  // Vasken kunne ikke gjøres: teksten til brukeren (aldri instruksen til agenten), dempet, ikke rød.
  const [feil, settFeil] = useState<Vaskefeil | null>(null);
  const [starter, settStarter] = useState(false);
  const [vaskKopiert, settVaskKopiert] = useState(false);
  const vaskboks = useRef<HTMLElement>(null);
  const visVask = vasker || !!vask || !!feil;
  useEffect(() => {
    if (visVask) vaskboks.current?.scrollIntoView({ block: "nearest", behavior: rulleatferd() });
  }, [visVask, vask]);

  const kopier = (t: string, ferdig: (v: boolean) => void) => {
    void navigator.clipboard?.writeText(t).catch(() => {});
    ferdig(true);
    setTimeout(() => ferdig(false), 1500);
  };

  const vaskTekst = async () => {
    settFeil(null);
    try {
      const r = await start(tekst);
      if (!r) return;
      const ikke = uvasket(r);
      if (ikke) {
        settVask(null);
        settFeil(ikke);
      } else settVask(r);
    } catch (e) {
      settVask(null);
      settFeil(tolkVaskefeil(e));
    }
  };
  /** «Start Ollama» når Ollama ikke kjører: start den, og vask på nytt. */
  const startOgVask = async () => {
    if (starter) return;
    settStarter(true);
    try {
      await startOllama();
      if (vaskboks.current) await vaskTekst();
    } catch (e) {
      settFeil({ tekst: (e as Error).message || VASKETEKST["ollama-nede"], kode: "ollama-nede" });
    } finally {
      settStarter(false);
    }
  };

  return (
    <>
      <div className={`logg-handlinger${siste || vasker || vask || feil ? " synlig" : ""}`}>
        <button type="button" className="logg-ikonknapp" onClick={() => kopier(tekst, settKopiert)} aria-label={kopiert ? "Kopiert" : "Kopier"} title={kopiert ? "Kopiert" : "Kopier"}>
          {kopiert ? <IkonHake str={16} /> : <IkonKopier str={16} />}
        </button>
        {kanVaske && (
          <button type="button" className={vasker ? "knapp tekst liten" : "logg-ikonknapp"} onClick={vasker ? stopp : vaskTekst} aria-label={vasker ? "Stopp språkvask" : "Vask med NB Borealis"} title={vasker ? undefined : "Vask med NB Borealis"}>
            {vasker ? "Stopp språkvask" : <IkonNordlys />}
          </button>
        )}
        {provIgjen && (
          <button type="button" className="logg-ikonknapp" onClick={provIgjen} aria-label="Prøv igjen" title="Prøv igjen">
            <IkonOppdater str={16} />
          </button>
        )}
      </div>
      {stoppet && <p className="logg-vask-tom" role="status">Språkvasken er stoppet.</p>}
      {visVask && (
        <section ref={vaskboks} className="logg-vask" aria-label="Språkvask med NB Borealis" aria-busy={vasker}>
          <div className="logg-vask-hode">
            <span className="prikk nordlys" aria-hidden="true" />
            <span>NB Borealis</span>
            <span className="mellom" />
            {vask?.vasket && (
              <button type="button" className="knapp tekst liten" onClick={() => kopier(vask.tekst, settVaskKopiert)}>
                {vaskKopiert ? "Kopiert" : "Kopier"}
              </button>
            )}
            {!vasker && (
              <button type="button" className="logg-ikonknapp" aria-label="Lukk" title="Lukk" onClick={() => { settVask(null); settFeil(null); }}>
                <IkonKryss str={15} />
              </button>
            )}
          </div>
          {vasker && <div className="nordlyslinje aktiv" />}
          {feil && (
            <p className="logg-vask-tom" role="status">
              {feil.tekst}
              {feil.kode === "ollama-nede" && (
                <button type="button" className="knapp lenke liten" onClick={() => void startOgVask()} aria-disabled={starter || undefined}>
                  {starter && <span className="spinner" aria-hidden="true" />} Start Ollama
                </button>
              )}
            </p>
          )}
          {vask?.vasket && <Markdown tekst={vask.tekst} />}
          {vask && vask.advarsler.length > 0 && (
            <p className="logg-vask-varsel">
              <IkonAdvarsel str={15} /> <span>{vask.advarsler.join(" · ")}</span>
            </p>
          )}
        </section>
      )}
    </>
  );
}

/* =====================================================================
   BrukerMelding – høyrejustert boble
   ===================================================================== */
export function BrukerMelding({ tekst, tid, vedlegg = [], ferdighet, underveis }: BrukerMeldingProps) {
  return (
    <article className="logg-bruker" aria-label="Din melding">
      {(vedlegg.length > 0 || ferdighet) && (
        <ul className="logg-bruker-vedlegg" aria-label="Lagt ved">
          {ferdighet && (
            <li className="brikke ferdighet" title="Ferdighet">
              <IkonFerdighet str={14} />
              <span className="navn">{ferdighet}</span>
            </li>
          )}
          {vedlegg.map((v) => {
            const ft = filtype(v.navn);
            return (
              <li key={v.sti} className="brikke" title={v.sti}>
                <span className={`filtype ${ft.klasse}`} role="img" aria-label={ft.navn}>{ft.kort}</span>
                <span className="navn">{v.navn}</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="logg-boble" title={tid}>{tekst}</div>
      {underveis && <small className="logg-underveis">Sendt underveis</small>}
    </article>
  );
}

/* =====================================================================
   Systemlinje – «Byttet til NB Borealis 4B»
   ===================================================================== */
/** `viktig`: linjen ber brukeren gjøre noe (for eksempel forklare sammenhengen etter et modellbytte). Litt sterkere tekst. */
export function Systemlinje({ tekst, tid, arbeider, title, viktig }: { tekst: string; tid?: string; arbeider?: boolean; title?: string; viktig?: boolean }) {
  return (
    <div className={`logg-system${viktig ? " viktig" : ""}`} role="note" title={title ?? tid}>
      {arbeider && <span className="spinner" aria-hidden="true" />}
      {tekst}
    </div>
  );
}
