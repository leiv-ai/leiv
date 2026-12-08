/*
 * Forsiden («Hva skal vi jobbe med i dag?») og samtalen (DESIGN.md §5.1–5.2).
 * Denne siden eier all tilstand: økten, strømmen av hendelser, vedlegg, ferdighet,
 * modell, tilgang, verktøy, tillatelser, godkjenninger og kontekstpanelet.
 * Skrivefeltet (Komponist), kontekstpanelet og loggen får tilstanden ned via typer.ts.
 */
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent as TastHendelse, type ReactNode } from "react";
import { FilvisningKontekst, type Filvisning, type Posisjon } from "../filvisning/kontekst";
import { LEGG_VED_HENDELSE, Nedlastingsmelding, nedlastingsbro, sporLeiv as sporLeivOmFil } from "../filvisning/handlinger";
import { oppslag } from "../filvisning/oppslag";
import { lagreHoyrepanel, lesHoyrepanel, type Hoyrepanel } from "../filvisning/panel/oppsett";
import type { Samtalefil, Visforesporsel } from "../filvisning/panel/FilerPanel";
import type { Filinfo } from "../filvisning/typer";
import {
  abonnementTillatt, api, erLokal, kallApi, LEVERANDORNAVN, type Blokk, type Ferdighet, type Filoppforing, type Hendelse, type Melding, type Modelloppsett, type Okt, type Prosjekt, type Status, type Tilgang, type Verktoygruppe,
} from "../api";
import type { Navigasjon } from "../App";
import { Fremdrift, Modal } from "../komponenter/Felles";
import { MappeVelger } from "../komponenter/MappeVelger";
import { IkonFil, IkonHake, IkonHoyre, IkonListe, IkonLov, IkonMappe, IkonPil2, IkonSidepanel, IkonSlett, IkonVenstre } from "../komponenter/Ikoner";
import { IkonKurs } from "../komponenter/Ikoner"; // Case (kurscase)
import { Caselinje, Casehint } from "../komponenter/samtale/Caselinje"; // Case (kurscase)
import { caseEtikett, harFerdigSvar, hintlinjer } from "../komponenter/samtale/caselinje-logikk"; // Case (kurscase)
import { useKurscase } from "../komponenter/samtale/useKurscase"; // Case (kurscase)
import { modulAdresse, tekst as casetekst } from "../kurscase"; // Case (kurscase)
import {
  Komponist, MODELLVELGER_HENDELSE, Slippsone, TILGANG_HENDELSE, VERKTOY_HENDELSE, VERKTOY_KORT, type TilgangHendelseDetalj, type VerktoyEndretDetalj,
} from "../komponenter/samtale/Komponist";
import { KontekstPanel } from "../komponenter/samtale/KontekstPanel";
import { AgentTur, BrukerMelding, IkonBlyant, IkonPrikker, Systemlinje, klokkeslett, rulleatferd, sisteLedd, type Tilgangsforslag } from "../komponenter/samtale/Logg";
import { VENT_MED_MODELLBYTTE, beholdModellvalg, grunnlagForModellbytte } from "../../../src/modelladresse";
import { maVelgeVedleggPaNytt, SKJERMET_NYTT_FORSOK, VELG_VEDLEGG_PA_NYTT } from "../../../src/vedleggsmappe";
import { erstattesFra } from "../komponenter/samtale/forsok";
import { bekreftBeskjed, beskjedutkast, sjekkLagredeBeskjeder } from "../komponenter/samtale/beskjedutkast";
import { byttelinje, byttelinjeViktig, navnVedBytte, personvernMottakere, type Bytte, type Byttevalg } from "../komponenter/samtale/byttevalg";
import { erVasketSvar } from "../komponenter/samtale/merker";
import { antallGodkjent, forslagLukket, forslagsvalg, godkjentITuren, lukkForslag, tellGodkjenning, visForslag } from "../komponenter/samtale/tilgangsvalg";
import { erPersonvernkort } from "../komponenter/samtale/personverntekst";
import type { LoggSteg, Svarvalg, TurDel, VentendeVedlegg } from "../komponenter/samtale/typer";
import { FEILKORT, INNLOGGINGSTEKST, feilkode, lagretFeil, prosent, useAgentoppsett, type AgentId, type Visfeil } from "../kontoer";
import { lesJsonHendelser } from "../hendelsestrom";
import type { Turfeilkode } from "../api";
import { styrkeFor, useModellkatalog } from "../modellkatalog";
import { erStyrke, gjeldendeStyrke, kontekstLinje, styrkeLinje, ultraLinje, visStyrke, type Styrke } from "../styrke";

/** Største vedlegg serveren tar imot (samme grense som i server.ts). */
const MAKS_VEDLEGG = 50 * 1024 * 1024;

/* Panelet «Filer» lastes først når det åpnes. */
const FilerPanel = lazy(() => import("../filvisning/panel/FilerPanel"));

/* Hendelser fra turen som betyr at filer kan ha endret seg: siden slår opp det som vises, på nytt. */
type Filsignal = "verktoy_resultat" | "filer" | "ferdig";
const filLyttere = new Map<string, Set<(s: Filsignal) => void>>();
function varsleFiler(oktId: string, s: Filsignal) {
  filLyttere.get(oktId)?.forEach((f) => f(s));
}
/** `#/samtale/<id>/fil/<sti>`: Filer som eget skjermbilde på mobil. Undefined når adressen ikke viser en fil. */
function filFraAdresse(id?: string): string | undefined {
  if (!id || typeof location === "undefined") return undefined;
  const sti = location.hash.replace(/^#/, "").split("?")[0];
  const prefiks = `/samtale/${id}/fil/`;
  if (!sti.startsWith(prefiks)) return sti === `/samtale/${id}/fil` ? "" : undefined;
  try {
    return decodeURIComponent(sti.slice(prefiks.length));
  } catch {
    return undefined;
  }
}

/* =====================================================================
   Turer som pågår. De lever i modulen, ikke i komponenten, slik at Leiv
   fortsetter å arbeide når du går til en annen side – og slik at en ny
   samtale sender den første meldingen nøyaktig én gang (også i StrictMode).
   ===================================================================== */
interface Innhold {
  tekst: string;
  opprinneligTid?: string;
  innlimt?: boolean;
  vedlegg: { sti: string; navn: string }[];
  ferdighet?: string;
  modellId: string;
}

interface LiveTur {
  oktId: string;
  /** Økten slik den var da turen startet (vises før den er hentet på nytt). */
  okt: Okt;
  /** Antall meldinger før turen – alt etter dette vises fra strømmen. */
  start: number;
  bruker: Melding;
  modellId: string;
  /** Da meldingen ble sendt (ms): tiden i «Arbeider …» (Logg.tsx). */
  startet: number;
  deler: TurDel[];
  tilleggsTurId?: string;
  tillegg: { melding: Melding; etterDel: number }[];
  /** Ekstra meldinger under turen (språkvasket versjon fra Borealis). */
  ekstra: Melding[];
  feil?: Visfeil;
  ferdig: boolean;
  kontroller: AbortController;
  lyttere: Set<() => void>;
  /** Brukeren trykket Stopp. */
  stoppet?: boolean;
  /** Serveren lagret teksten som var skrevet før Stopp (melding med `avbrutt`). Den viser selv «Stoppet». */
  avbruttLagret?: boolean;
  /** Godkjenninger brukeren har svart på her (skiller «Avslå» fra Stopp). */
  besvart: Map<string, "ja" | "nei" | "alltid">;
}

const turer = new Map<string, LiveTur>();

const lokaleSystemlinjer = new Map<string, Linje[]>();
/**
 * Steg som ble avbrutt av Stopp mens de ventet på svar (serveren lagrer dem som avslått).
 * Nøkkel: økt, verktøykall-id og hvilken forekomst av id-en det er (noen modeller gjenbruker id-er).
 */
const stoppedeSteg = new Set<string>();
const STOPPET_RESULTAT = "Stoppet av brukeren.";
/** Linjen under et svar som ble stoppet, både mens turen pågår og når samtalen åpnes igjen. */
const STOPPET = "Stoppet";
const stoppNokkel = (oktId: string, kallId: string, forekomst: number) => `${oktId}:${kallId}:${forekomst}`;
const forekomster = (meldinger: Melding[], kallId: string) =>
  meldinger.reduce((n, m) => n + m.blokker.filter((b) => b.type === "verktoykall" && b.id === kallId).length, 0);
let ferdighetLager: Ferdighet[] | null = null;
let grupperLager: Verktoygruppe[] | null = null;

interface Linje {
  tid: string;
  tekst: string;
  /** Linjen ber brukeren gjøre noe (for eksempel forklare sammenhengen etter et modellbytte). Litt sterkere tekst. */
  viktig?: boolean;
}

function leggTilSystemlinje(oktId: string, tekst: string, viktig = false): Linje[] {
  const liste = [...(lokaleSystemlinjer.get(oktId) ?? []), { tid: new Date().toISOString(), tekst, ...(viktig ? { viktig } : {}) }];
  lokaleSystemlinjer.set(oktId, liste);
  return liste;
}

/**
 * Systemlinjene etter en lagret endring. Rett under «Byttet til …» står det hva den nye modellen får med av samtalen så
 * langt (`bytte` fra serveren, se byttevalg.ts).
 */
function skrivLinjer(oktId: string, linjer: Iterable<[string, string | null]>, bytte?: Bytte) {
  for (const [nokkel, tekst] of linjer) {
    if (!tekst) continue;
    leggTilSystemlinje(oktId, tekst);
    if (nokkel === "modell" && bytte) leggTilSystemlinje(oktId, byttelinje(bytte), byttelinjeViktig(bytte));
  }
}

function brukHendelse(tur: LiveTur, h: Hendelse) {
  const deler = [...tur.deler];
  const siste = tur.tillegg.at(-1)?.etterDel === deler.length ? undefined : deler.at(-1);
  switch (h.type) {
    case "tillegg_klart":
      tur.tilleggsTurId = h.turId ?? undefined;
      return;
    case "tillegg":
      if (!tur.tillegg.some((t) => t.melding.tilleggsId === h.melding.tilleggsId)) {
        tur.tillegg = [...tur.tillegg, { melding: h.melding, etterDel: deler.length }];
      }
      bekreftBeskjed(tur.oktId, h.melding);
      return;
    case "ferdig":
      tur.tilleggsTurId = undefined;
      return;
    case "tekst":
      if (!h.tekst) return;
      if (siste?.type === "tekst") deler[deler.length - 1] = { type: "tekst", tekst: siste.tekst + h.tekst };
      else deler.push({ type: "tekst", tekst: h.tekst });
      break;
    // Tankegangen vises bare mens turen pågår («Tenker …»). Den lagres ikke i økten.
    case "tenker":
      if (!h.tekst) return;
      if (siste?.type === "tankegang") deler[deler.length - 1] = { type: "tankegang", tekst: siste.tekst + h.tekst };
      else deler.push({ type: "tankegang", tekst: h.tekst });
      break;
    case "verktoy_start":
      if (deler.some((d) => d.type === "steg" && d.steg.id === h.id)) return;
      deler.push({ type: "steg", steg: { id: h.id, navn: h.navn, input: h.input ?? {} } });
      break;
    case "verktoy_resultat": {
      let resultat = h.resultat;
      // Stopp mens Leiv ventet på svar: serveren svarer «avslått», men det var brukeren som stoppet.
      if (tur.stoppet && h.feil && /^Brukeren avslo/.test(resultat ?? "")) {
        resultat = STOPPET_RESULTAT;
        stoppedeSteg.add(stoppNokkel(tur.oktId, h.id, forekomster(tur.okt.meldinger, h.id)));
      }
      const i = deler.findIndex((d) => d.type === "steg" && d.steg.id === h.id);
      if (i >= 0) {
        const d = deler[i] as Extract<TurDel, { type: "steg" }>;
        deler[i] = { type: "steg", steg: { ...d.steg, resultat, feil: h.feil } };
      } else deler.push({ type: "steg", steg: { id: h.id, navn: h.navn, input: {}, resultat, feil: h.feil } });
      break;
    }
    case "godkjenning":
      deler.push({ type: "godkjenning", foresporsel: { id: h.id, navn: h.navn, input: h.input ?? {}, beskrivelse: h.beskrivelse, ...(typeof h.forrige === "string" ? { forrige: h.forrige } : {}), ...(typeof h.snarveiTil === "string" ? { snarveiTil: h.snarveiTil } : {}), ...(h.alltid === false ? { alltid: false as const } : {}), ...(h.alltidRisiko === true ? { alltidRisiko: true as const, ...(Array.isArray(h.alltidAdvarsler) ? { alltidAdvarsler: h.alltidAdvarsler } : {}) } : {}), ...(h.full === false ? { full: false as const } : {}), ...(h.ukjentKobling === true ? { ukjentKobling: true as const } : {}), ...(typeof h.nettsted === "string" ? { nettsted: h.nettsted } : {}), ...(typeof h.kallId === "string" ? { kallId: h.kallId } : {}) } });
      break;
    case "godkjenning_besvart": {
      const i = deler.findIndex((d) => d.type === "godkjenning" && d.foresporsel.id === h.id);
      if (i < 0) return;
      // Avbrutt av Stopp (ikke avslått av brukeren): kortet forsvinner, steget viser «Stoppet».
      if (!h.godkjent && tur.stoppet && !tur.besvart.has(h.id)) {
        deler.splice(i, 1);
        break;
      }
      const d = deler[i] as Extract<TurDel, { type: "godkjenning" }>;
      deler[i] = { type: "godkjenning", foresporsel: { ...d.foresporsel, besvart: true, godkjent: h.godkjent } };
      break;
    }
    case "status":
      // Claude Code og Codex: serveren melder Stopp som status «Stoppet.» før `ferdig` (ikke som feil). Den vises som
      // «Stoppet», én gang, slik den lagrede meldingen viser den etterpå.
      if (/^Stoppet\.?$/.test(h.tekst)) {
        if (deler.some((d) => d.type === "status" && d.tekst === STOPPET)) return;
        deler.push({ type: "status", tekst: STOPPET });
        break;
      }
      deler.push({ type: "status", tekst: h.tekst });
      break;
    // Filene som ble laget eller endret i turen, som «Filer» under svaret.
    case "filer":
      if (!h.filer?.length) return;
      deler.push({ type: "filer", filer: h.filer, ...(h.flere ? { flere: h.flere } : {}) });
      break;
    case "melding":
      // Teksten skrevet før Stopp er lagret. Den står allerede i strømmen, så den vises ikke en gang til.
      if (h.melding.avbrutt) {
        tur.avbruttLagret = true;
        return;
      }
      tur.ekstra = [...tur.ekstra, h.melding];
      return;
    case "feil":
      if (/^Stoppet\.?$/.test(h.melding)) {
        if (!deler.some((d) => d.type === "status" && d.tekst === STOPPET)) deler.push({ type: "status", tekst: STOPPET });
      } else tur.feil = { melding: h.melding, kode: feilkode(h.kode), agent: h.agent, tilbyder: h.tilbyder };
      break;
    default:
      return;
  }
  tur.deler = deler;
}

/**
 * Starter en tur. `provIgjen`: samme melding sendes på nytt etter en feil, og serveren får beskjed om at det er et nytt
 * forsøk. Serveren erstatter da brukermeldingen, og etter en lagret feil også det mislykkede svaret etter den. Turen
 * viser samtalen slik den blir lagret: fra den meldingen som erstattes, så brukermeldingen ikke står to ganger og det
 * gamle svaret ikke står over det nye. En «Stoppet»-linje fra forsøket som erstattes, fjernes også.
 */
function startTur(okt: Okt, innhold: Innhold, ferdig: () => void, valg: { provIgjen?: boolean } = {}): LiveTur {
  const fra = erstattesFra(okt, innhold.tekst, !!valg.provIgjen);
  const forrige = fra >= 0 ? okt.meldinger[fra] : undefined;
  if (forrige) {
    const linjer = lokaleSystemlinjer.get(okt.id)?.filter((l) => !(l.tekst === STOPPET && l.tid >= forrige.tid));
    if (linjer) lokaleSystemlinjer.set(okt.id, linjer);
  }
  const bruker: Melding = {
    rolle: "bruker",
    blokker: [{ type: "tekst", tekst: innhold.tekst }],
    tid: forrige ? forrige.tid : new Date().toISOString(),
    ...(innhold.vedlegg.length ? { vedlegg: innhold.vedlegg, vedleggsmappe: okt.arbeidsmappe } : {}),
    ...(innhold.ferdighet ? { ferdighet: innhold.ferdighet } : {}),
  };
  const tur: LiveTur = {
    oktId: okt.id, okt, start: fra >= 0 ? fra : okt.meldinger.length, bruker, modellId: innhold.modellId, startet: Date.now(),
    deler: [], tillegg: [], ekstra: [], ferdig: false, kontroller: new AbortController(), lyttere: new Set(), besvart: new Map(),
  };
  turer.set(okt.id, tur);
  const varsle = () => tur.lyttere.forEach((l) => l());
  let forste = true;
  void (async () => {
    try {
      await api.strom<Hendelse>(
        `/okter/${okt.id}/melding`,
        {
          tekst: innhold.tekst, modellId: innhold.modellId, vedlegg: innhold.vedlegg.map((v) => v.sti), ferdighet: innhold.ferdighet,
          innlimt: innhold.innlimt !== false,
          ...(valg.provIgjen ? { provIgjen: true, opprinneligTid: innhold.opprinneligTid } : {}),
        },
        (h) => {
          brukHendelse(tur, h);
          varsle();
          if (h.type === "verktoy_resultat" || h.type === "filer" || h.type === "ferdig") varsleFiler(okt.id, h.type);
          // Sidepanelet: ny tittel, og rød prikk når Leiv venter på svar.
          if (forste || h.type === "godkjenning" || h.type === "godkjenning_besvart") {
            forste = false;
            ferdig();
          }
        },
        tur.kontroller.signal,
      );
    } catch (e) {
      if (!tur.kontroller.signal.aborted) tur.feil = { melding: (e as Error).message };
    }
    // Ble ingenting lagret før Stopp (ingen tekst ennå), behold «Stoppet» som en systemlinje (også når ingen ser på
    // samtalen). Ellers viser den lagrede meldingen «Stoppet» selv.
    const stoppet = tur.stoppet || tur.deler.some((d) => d.type === "status" && /^Stoppet/.test(d.tekst));
    if (stoppet && !tur.avbruttLagret) leggTilSystemlinje(okt.id, STOPPET);
    // Endringer gjort mens Leiv arbeidet, lagres først nå (ellers overskriver turen dem).
    await tomKo(okt.id);
    tur.ferdig = true;
    ferdig();
    varsle();
    // Ingen ser på samtalen nå: rydd opp. Ellers rydder siden når den har hentet økten på nytt.
    if (tur.lyttere.size === 0 && turer.get(okt.id) === tur) turer.delete(okt.id);
  })();
  return tur;
}

/* =====================================================================
   Endringer mens Leiv arbeider. Turen lagrer økten underveis og ville
   overskrevet dem, så de samles per samtale og lagres når turen er ferdig –
   også om du har gått til en annen side imens.
   ===================================================================== */
interface Ko {
  endring: Record<string, unknown>;
  /** Systemlinjer som skrives når endringen er lagret (nøkkel → tekst). */
  linjer: Map<string, string>;
}
type KoHendelse = "endret" | "lagret";
const koer = new Map<string, Ko>();
const koLyttere = new Map<string, Set<(h: KoHendelse) => void>>();
const koLagres = new Map<string, Promise<void>>();
const koVakter = new Set<string>();

function varsleKo(oktId: string, h: KoHendelse) {
  koLyttere.get(oktId)?.forEach((f) => f(h));
}

/** Linje med tekst `null` betyr «tilbake til det som er lagret» – den fjernes. */
function leggIKo(oktId: string, endring: Record<string, unknown>, linjer: [string, string | null][]) {
  const ko = koer.get(oktId) ?? { endring: {}, linjer: new Map<string, string>() };
  ko.endring = { ...ko.endring, ...endring };
  for (const [nokkel, tekst] of linjer) {
    ko.linjer.delete(nokkel);
    if (tekst) ko.linjer.set(nokkel, tekst);
  }
  koer.set(oktId, ko);
  varsleKo(oktId, "endret");
  vaktKo(oktId);
}

/** Tar en endring ut av køen fordi den er lagret på annen måte (full tilgang gjelder med en gang, også i en tur). */
function taUtAvKo(oktId: string, felt: string) {
  const ko = koer.get(oktId);
  if (!ko || !(felt in ko.endring)) return;
  delete ko.endring[felt];
  ko.linjer.delete(felt);
  if (!Object.keys(ko.endring).length && !ko.linjer.size) koer.delete(oktId);
  varsleKo(oktId, "endret");
}

/** Lagrer køen for samtalen (én gang, selv om flere ber om det samtidig). */
function tomKo(oktId: string): Promise<void> {
  const pagar = koLagres.get(oktId);
  if (pagar) return pagar;
  const ko = koer.get(oktId);
  if (!ko) return Promise.resolve();
  koer.delete(oktId);
  const p = (async () => {
    try {
      const o = Object.keys(ko.endring).length ? await api.send<Okt & { bytte?: Bytte }>(`/okter/${oktId}`, ko.endring, "PATCH") : undefined;
      skrivLinjer(oktId, ko.linjer.entries(), o?.bytte);
    } catch {
      leggTilSystemlinje(oktId, "Endringen ble ikke lagret");
    } finally {
      koLagres.delete(oktId);
      varsleKo(oktId, "lagret");
    }
  })();
  koLagres.set(oktId, p);
  return p;
}

/** Leiv arbeider uten at denne fanen har strømmen (annen fane, planlagt kjøring): lagre køen når turen er ferdig. */
function vaktKo(oktId: string) {
  if (koVakter.has(oktId)) return;
  koVakter.add(oktId);
  let feil = 0;
  const sjekk = async () => {
    if (!koer.has(oktId)) {
      koVakter.delete(oktId);
      return;
    }
    const tur = turer.get(oktId);
    // En tur med strøm i denne fanen lagrer køen selv når den er ferdig.
    if (!tur || tur.ferdig) {
      const o = await api.hent<Okt>(`/okter/${oktId}`).catch(() => null);
      const naa = turer.get(oktId);
      if (o && !o.aktiv && (!naa || naa.ferdig)) {
        koVakter.delete(oktId);
        await tomKo(oktId);
        return;
      }
      if (!o && ++feil >= 5) {
        koVakter.delete(oktId);
        koer.delete(oktId);
        return;
      }
    }
    setTimeout(() => void sjekk(), 2000);
  };
  setTimeout(() => void sjekk(), 2000);
}

/* Filer som slippes utenfor slippsonen, ville fått nettleseren til å åpne filen og forlate Leiv
   (og avbryte turen). Slippsonen kaller preventDefault selv; her stoppes resten. */
if (typeof window !== "undefined") {
  const vakt = (e: globalThis.DragEvent) => {
    if (e.defaultPrevented || !Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
    e.preventDefault();
    if (e.type === "dragover" && e.dataTransfer) e.dataTransfer.dropEffect = "none";
  };
  window.addEventListener("dragover", vakt);
  window.addEventListener("drop", vakt);
}

/** Følger en tur som går uten strøm her (annen fane, planlagt kjøring) – for å kunne svare på godkjenninger. */
async function folgHendelser(oktId: string, ved: (h: Hendelse) => void, signal: AbortSignal): Promise<void> {
  const r = await kallApi(`/okter/${encodeURIComponent(oktId)}/hendelser`, { signal });
  if (!r.ok || !r.body) return;
  await lesJsonHendelser<Hendelse>(r, ved);
}

/* =====================================================================
   Fra lagrede meldinger til visning
   ===================================================================== */
type Ledd =
  | { type: "bruker"; tid: string; tekst: string; vedlegg?: { sti: string; navn: string }[]; vedleggsmappe?: string; ferdighet?: string; underveis?: boolean }
  /**
   * `avbrutt`: turen ble stoppet, og det siste svaret har «Stoppet» under seg. `vasket`: den språkvaskede utgaven av
   * svaret før (se erVasketSvar), med merket «Språkvasket med NB Borealis».
   */
  | { type: "agent"; tid: string; deler: TurDel[]; modellId?: string; avbrutt?: boolean; vasket?: boolean };

function tilLedd(meldinger: Melding[], oktId = ""): Ledd[] {
  const ut: Ledd[] = [];
  // Et resultat hører til det siste kallet med samme id som ennå ikke har fått svar.
  const apne = new Map<string, { steg: LoggSteg; nokkel: string }>();
  const antall = new Map<string, number>();
  const tildel = (b: Extract<Blokk, { type: "verktoyresultat" }>) => {
    const k = apne.get(b.id);
    if (!k) return;
    apne.delete(b.id);
    const stoppet = !!b.feil && /^Brukeren avslo/.test(b.innhold) && stoppedeSteg.has(k.nokkel);
    k.steg.resultat = stoppet ? STOPPET_RESULTAT : b.innhold;
    k.steg.feil = b.feil;
  };
  meldinger.forEach((m, mi) => {
    const deler: TurDel[] = [];
    const tekster: string[] = [];
    for (const b of m.blokker) {
      if (b.type === "verktoyresultat") tildel(b);
      else if (m.rolle === "bruker") {
        if (b.type === "tekst") tekster.push(b.tekst);
      } else if (b.type === "tekst") {
        if (b.tekst.trim()) deler.push({ type: "tekst", tekst: b.tekst });
      } else if (b.type === "verktoykall") {
        const n = antall.get(b.id) ?? 0;
        antall.set(b.id, n + 1);
        const steg: LoggSteg = { id: b.id, navn: b.navn, input: b.input ?? {} };
        apne.set(b.id, { steg, nokkel: stoppNokkel(oktId, b.id, n) });
        deler.push({ type: "steg", steg });
      }
    }
    if (m.rolle === "bruker") {
      const tekst = tekster.join("\n");
      if (tekst) ut.push({ type: "bruker", tid: m.tid, tekst, vedlegg: m.vedlegg, vedleggsmappe: m.vedleggsmappe, ferdighet: m.ferdighet, underveis: m.underveis });
      return;
    }
    // Stoppet underveis: teksten som var skrevet, med «Stoppet» under.
    if (m.avbrutt) deler.push({ type: "status", tekst: STOPPET });
    // Filene som ble laget eller endret i turen står sist i meldingen.
    if (m.filer?.length) deler.push({ type: "filer", filer: m.filer });
    // Den språkvaskede utgaven står for seg, under svaret den vasket.
    if (erVasketSvar(meldinger, mi)) {
      ut.push({ type: "agent", tid: m.tid, deler, modellId: m.modellId, vasket: true });
      return;
    }
    // Slå sammen verktøyrundene i én tur (de skilles bare av verktøyresultater).
    const forrige = ut[ut.length - 1];
    if (forrige?.type === "agent" && forrige.modellId === m.modellId && !forrige.vasket && !forrige.avbrutt) {
      forrige.deler.push(...deler);
      if (m.avbrutt) forrige.avbrutt = true;
    } else ut.push({ type: "agent", tid: m.tid, deler, modellId: m.modellId, ...(m.avbrutt ? { avbrutt: true } : {}) });
  });
  return ut.filter((l) => l.type === "bruker" || l.deler.length > 0);
}

/* =====================================================================
   Små hjelpere
   ===================================================================== */
type Kontekstmodus = "apen" | "overlegg" | "ark";
function lesModus(): Kontekstmodus {
  if (typeof window === "undefined") return "apen";
  if (window.matchMedia("(min-width: 1280px)").matches) return "apen";
  if (window.matchMedia("(min-width: 860px)").matches) return "overlegg";
  return "ark";
}
function useKontekstmodus(): Kontekstmodus {
  const [modus, settModus] = useState(lesModus);
  useEffect(() => {
    const ved = () => settModus(lesModus());
    window.addEventListener("resize", ved);
    return () => window.removeEventListener("resize", ved);
  }, []);
  return modus;
}

const nyNokkel = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const forelopigTittel = (t: string) => {
  const linje = t.trim().split("\n")[0];
  return linje.length > 60 ? `${linje.slice(0, 59)}…` : linje;
};
const harFiler = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/* ---------- Ikoner som bare brukes her ---------- */
const IkonSprak = () => (
  <svg className="ikon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 19 8 6l5 13M5 14.5h6" />
    <path d="M14 7h7M17.5 5v2c0 4-1.6 7.5-4 9.5M15.5 11.5c1.2 2.4 3 4.2 5.5 5.5" />
  </svg>
);

const IkonFlytt = () => (
  <svg className="ikon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
    <path d="M9 13h6M13 11l2 2-2 2" />
  </svg>
);

/* ---------- Snarveier på forsiden: ett ord, setter ferdigheten ---------- */
const SNARVEIER: { navn: string; tekst: string; start: string; ikon: ReactNode }[] = [
  { navn: "klarsprak", tekst: "Skriv", start: "Hjelp meg å skrive ", ikon: <IkonBlyant /> },
  { navn: "dokumentgjennomgang", tekst: "Oppsummer", start: "Oppsummer ", ikon: <IkonFil str={16} /> },
  { navn: "moetereferat", tekst: "Referat", start: "Lag et referat fra ", ikon: <IkonListe str={16} /> },
  { navn: "lovsok", tekst: "Lovverk", start: "Hva sier loven om ", ikon: <IkonLov str={16} /> },
  { navn: "nynorsk", tekst: "Nynorsk", start: "Skriv om til nynorsk: ", ikon: <IkonSprak /> },
];

/* =====================================================================
   Samtale
   ===================================================================== */
export function Samtale({ id, prosjektId, prosjekter, kurscase, status, utkast, sendUtkast, utkastFerdighet, bruktUtkast, nav }: {
  id?: string;
  prosjektId?: string;
  prosjekter: Prosjekt[] | null;
  /** Case (kurscase): casen fra «Start case» (#/?case=<id>&del=<n>). En ny samtale med oppdraget i feltet. */
  kurscase?: { id: string; del?: number };
  status: Status;
  utkast: string;
  /** Send utkastet med en gang (f.eks. fra feltet på prosjektsiden). */
  sendUtkast?: boolean;
  /** Ferdighet som skal ligge som brikke over skrivefeltet (fra «Bruk» på Ferdigheter). */
  utkastFerdighet?: string;
  bruktUtkast: () => void;
  nav: Navigasjon;
  oppdaterStatus: () => Promise<unknown>;
}) {
  const k = status.konfig;
  // En samtale med en modell som er fjernet fra oppsettet, beholder id-en: modellvelgeren viser «Velg modell» og regner
  // samtalen som lokal, så bytte til en skymodell gir «Bytte til sky?». Uten modell: standardmodellen.
  const gyldigModell = useCallback((mid?: string) => mid || (k.standardModell ?? k.modeller[0]?.id ?? ""), [k.standardModell, k.modeller]);

  /* ----- Økt og tur ----- */
  const [tur, settTur] = useState<LiveTur | undefined>(() => (id ? turer.get(id) : undefined));
  const [okt, settOkt] = useState<Okt | null>(() => tur?.okt ?? null);
  const [lastefeil, settLastefeil] = useState("");
  const [feil, settFeil] = useState<Visfeil | null>(null);
  const [, tving] = useReducer((x: number) => x + 1, 0);

  /* ----- Valg for samtalen ----- */
  const [modellId, settModellId] = useState(() => gyldigModell(tur?.okt.modellId));
  const [arbeidsmappe, settArbeidsmappe] = useState(() => tur?.okt.arbeidsmappe ?? k.arbeidsmappe);
  const [tilgang, settTilgangLokalt] = useState<Tilgang>(() => tur?.okt.tilgang ?? k.tilgang);
  const [avslatte, settAvslatte] = useState<string[]>(() => tur?.okt.avslatteVerktoy ?? []);
  // Styrken og Ultracode for samtalen. På forsiden holdes de her og sendes når samtalen lages.
  const [styrke, settStyrke] = useState<Styrke | undefined>(() => tur?.okt.styrke);
  const [ultra, settUltra] = useState(() => tur?.okt.ultra === true);
  const [mappeEndret, settMappeEndret] = useState(false);

  /* ----- Neste melding ----- */
  const [felt] = useState(() => beskjedutkast(id));
  const { tekst, sender: senderBeskjed, feil: beskjedfeil } = useSyncExternalStore(felt.lytt, felt.les, felt.les);
  const settTekst = felt.settTekst;
  useEffect(() => { if (okt) sjekkLagredeBeskjeder(okt.id, okt.meldinger); }, [okt]);
  const [vedlegg, settVedlegg] = useState<VentendeVedlegg[]>([]);
  const [ferdighet, settFerdighet] = useState<Ferdighet | undefined>();
  const [ferdigheter, settFerdigheter] = useState<Ferdighet[]>(() => ferdighetLager ?? []);
  const [grupper, settGrupper] = useState<Verktoygruppe[]>(() => grupperLager ?? []);
  const tekstfelt = useRef<HTMLTextAreaElement>(null);

  /* ----- Visning ----- */
  const [linjer, settLinjer] = useState<Linje[]>(() => (id ? lokaleSystemlinjer.get(id) ?? [] : []));
  const [filversjon, settFilversjon] = useState(0);
  const [velgMappe, settVelgMappe] = useState(false);
  const [dra, settDra] = useState<{ filnavn: string[] } | null>(null);
  const draTeller = useRef(0);
  const modus = useKontekstmodus();
  // Kontekst hører til en samtale: forsiden er bare spørsmålet, feltet og snarveiene.
  // Kontekst og Filer deler plassen til høyre, og bare ett av dem er åpent.
  const [hoyre, settHoyre] = useState<Hoyrepanel>(() => {
    if (!id) return "lukket";
    const v = lesHoyrepanel();
    if (v === "kontekst") return lesModus() === "apen" ? "kontekst" : "lukket";
    if (v === "filer") return lesModus() === "ark" ? "lukket" : "filer";
    return "lukket";
  });
  const kontekstApen = !!id && hoyre === "kontekst";
  const kontekstKnapp = useRef<HTMLButtonElement>(null);
  const kontekstRamme = useRef<HTMLDivElement>(null);
  const [kunngjoring, settKunngjoring] = useState("");
  const [folgDeler, settFolgDeler] = useState<TurDel[]>([]);
  const [folgTurId, settFolgTurId] = useState<string>();

  const oppretter = useRef(false);
  const mappeRef = useRef(arbeidsmappe);
  mappeRef.current = arbeidsmappe;
  const gjeldendeId = useRef(id);
  gjeldendeId.current = id;
  const turRef = useRef(tur);
  turRef.current = tur;
  const stoppetRef = useRef(false);

  // Turen regnes som pågående til økten er hentet på nytt – ellers kan en rask oppfølging bygge på en gammel økt.
  const arbeider = !!tur || !!okt?.aktiv;

  /** Tar over valgene fra en hentet økt. */
  const taImot = useCallback(
    (o: Okt) => {
      // Endringer som venter på at turen blir ferdig, gjelder foran det serveren har lagret.
      const ko = koer.get(o.id)?.endring ?? {};
      settOkt(o);
      // Feilen fra en tur som feilet tidligere (lagret i økten): vis den igjen, med «Prøv igjen».
      if (!turer.has(o.id)) settFeil(lagretFeil(o));
      settModellId(gyldigModell(typeof ko.modellId === "string" ? ko.modellId : o.modellId));
      settArbeidsmappe(typeof ko.arbeidsmappe === "string" ? ko.arbeidsmappe : o.arbeidsmappe);
      settTilgangLokalt(ko.tilgang === "full" || ko.tilgang === "spor-forst" ? ko.tilgang : o.tilgang);
      settAvslatte(Array.isArray(ko.avslatteVerktoy) ? (ko.avslatteVerktoy as string[]) : o.avslatteVerktoy ?? []);
      settStyrke("styrke" in ko ? (erStyrke(ko.styrke) ? ko.styrke : undefined) : o.styrke);
      settUltra(typeof ko.ultra === "boolean" ? ko.ultra : o.ultra === true);
    },
    [gyldigModell],
  );

  /* ----- Hent økten (én gang per samtale – ikke på nytt når status oppdateres) ----- */
  const taImotRef = useRef(taImot);
  taImotRef.current = taImot;
  useEffect(() => {
    if (!id) return;
    let aktiv = true;
    api
      .hent<Okt>(`/okter/${id}`)
      .then((o) => aktiv && taImotRef.current(o))
      .catch((e: Error) => aktiv && settLastefeil(e.message));
    return () => {
      aktiv = false;
    };
  }, [id]);

  /* ----- Ferdigheter og verktøygrupper (hentes én gang) ----- */
  useEffect(() => {
    if (!ferdighetLager) {
      api
        .hent<{ ferdigheter: Ferdighet[] }>("/ferdigheter")
        .then((r) => {
          ferdighetLager = r.ferdigheter;
          settFerdigheter(r.ferdigheter);
        })
        .catch(() => {});
    }
    if (!grupperLager) {
      api
        .hent<{ grupper: Verktoygruppe[] }>("/verktoy")
        .then((r) => {
          grupperLager = r.grupper;
          settGrupper(r.grupper);
        })
        .catch(() => {});
    }
  }, []);

  /* ----- Prosjektet (ny samtale i prosjekt, eller samtale som hører til et) ----- */
  const koEndring = (okt && koer.get(okt.id)?.endring) || undefined;
  const valgtProsjektId = okt ? (koEndring && "prosjektId" in koEndring ? (koEndring.prosjektId as string | null) ?? undefined : okt.prosjektId) : prosjektId;
  const prosjekt = prosjekter?.find((p) => p.id === valgtProsjektId);
  const prosjektIdNa = prosjekter === null ? valgtProsjektId : prosjekt?.id;

  // Ny samtale i et prosjekt: bruk prosjektets mappe (med mindre du har valgt en annen).
  useEffect(() => {
    if (!okt && prosjekt && !mappeEndret) settArbeidsmappe(prosjekt.mappe);
  }, [okt, prosjekt, mappeEndret]);

  // Case (kurscase): casen samtalen hører til, eller casen fra «Start case» på forsiden.
  const kc = okt?.kurscase ?? kurscase;
  const sak = useKurscase(kc);

  // Case (kurscase): ny samtale med case, én gang når casen er hentet og casemappen finnes. Casemappen, oppdraget i
  // feltet, ferdigheten som brikke og «Spør først». Ingenting sendes: brukeren leser oppdraget og sender selv.
  const caseFylt = useRef(false);
  useEffect(() => {
    const svar = sak.svar;
    const v = sak.visning;
    if (okt || id || !kc || caseFylt.current || !svar || !v || svar.status === "mangler" || svar.status === "ingen-laermappe") return;
    caseFylt.current = true;
    if (!mappeEndret && svar.mappe) settArbeidsmappe(svar.mappe);
    settTekst((t) => (t.trim() ? t : v.oppdrag));
    if (v.ferdighet) {
      const navn = v.ferdighet;
      const kjent = ferdighetLager?.find((f) => f.navn === navn);
      if (kjent) settFerdighet(kjent);
      else
        api
          .hent<{ ferdighet: Ferdighet }>(`/ferdigheter/${encodeURIComponent(navn)}`)
          .then((r) => settFerdighet(r.ferdighet))
          .catch(() => settFerdighet({ navn, tittel: navn, beskrivelse: "", kategori: "", kilder: "", egen: false }));
    }
    settTilgangLokalt("spor-forst");
    settKunngjoring(casetekst("kunngjorFelt"));
    // Fokus i feltet, med markøren først, så oppdraget leses fra starten.
    requestAnimationFrame(() => {
      const el = tekstfelt.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(0, 0);
      el.scrollTop = 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [okt, id, kc, sak.svar, sak.visning, mappeEndret]);

  /* ----- Utkast fra en annen side (f.eks. feltet på prosjektsiden) ----- */
  const sendRef = useRef<(gitt?: Innhold) => Promise<void>>(async () => {});
  useEffect(() => {
    if (!utkast && !utkastFerdighet) return;
    bruktUtkast();
    if (sendUtkast && modellId && !id && utkast.trim()) {
      void sendRef.current({ tekst: utkast.trim(), vedlegg: [], modellId, ...(utkastFerdighet ? { ferdighet: utkastFerdighet } : {}) });
      return;
    }
    if (utkastFerdighet) {
      const navn = utkastFerdighet;
      const kjent = ferdighetLager?.find((f) => f.navn === navn);
      if (kjent) settFerdighet(kjent);
      else
        api
          .hent<{ ferdighet: Ferdighet }>(`/ferdigheter/${encodeURIComponent(navn)}`)
          .then((r) => settFerdighet(r.ferdighet))
          .catch(() => settFerdighet({ navn, tittel: navn, beskrivelse: "", kategori: "", kilder: "", egen: false }));
    }
    felt.innlimt = true;
    settTekst(utkast);
    requestAnimationFrame(() => tekstfelt.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [utkast, utkastFerdighet, bruktUtkast]);

  // Sendt fra forsiden: skrivefeltet beholder fokus når samtalen åpnes.
  useEffect(() => {
    const aktivt = document.activeElement;
    if (tur && !tur.ferdig && (!aktivt || aktivt === document.body)) requestAnimationFrame(() => tekstfelt.current?.focus({ preventScroll: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- Følg turen som pågår ----- */
  useEffect(() => {
    if (!tur) return;
    tur.lyttere.add(tving);
    tving();
    return () => {
      tur.lyttere.delete(tving);
    };
  }, [tur]);

  const turFerdig = !!tur?.ferdig;
  useEffect(() => {
    if (!tur || !turFerdig) return;
    let aktiv = true;
    const oid = tur.oktId;
    void (async () => {
      // Køen med endringer er allerede lagret (startTur), så økten er oppdatert.
      const o = await api.hent<Okt>(`/okter/${oid}`).catch(() => null);
      if (!aktiv) return;
      if (o) settOkt(o);
      settFeil(tur.feil ?? (o ? lagretFeil(o) : null));
      settLinjer(lokaleSystemlinjer.get(oid) ?? []);
      if (turer.get(oid) === tur) turer.delete(oid);
      settTur(undefined);
      settFilversjon((v) => v + 1);
      nav.oppdaterOkter();
    })();
    return () => {
      aktiv = false;
    };
    // nav er et nytt objekt for hver gjengivelse i App – oppdaterOkter er stabil nok.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tur, turFerdig]);

  // Leiv arbeider i en samtale vi ikke har strømmen til (annen fane, planlagt kjøring, omlasting): følg med til den er ferdig.
  const aktivUtenStrom = !tur && !!okt?.aktiv;
  // Tiden i «Arbeider …» regnes fra meldingen brukeren sendte (siste brukermelding med tekst), også etter omlasting.
  const folgStartet = useMemo(() => {
    if (!aktivUtenStrom) return undefined;
    const sendt = okt?.meldinger.findLast((m) => m.rolle === "bruker" && !m.underveis && m.blokker.some((b) => b.type === "tekst"));
    const t = sendt ? Date.parse(sendt.tid) : NaN;
    return Number.isFinite(t) ? t : undefined;
  }, [okt, aktivUtenStrom]);
  useEffect(() => {
    if (!id || !aktivUtenStrom) return;
    let aktiv = true;
    const t = setInterval(() => {
      api
        .hent<Okt>(`/okter/${id}`)
        .then(async (o) => {
          if (!aktiv) return;
          if (o.aktiv) {
            settOkt(o);
            return;
          }
          // Ferdig: lagre endringer gjort imens, og vis resultatet.
          if (koer.has(id) || koLagres.has(id)) {
            await tomKo(id);
            o = (await api.hent<Okt>(`/okter/${id}`).catch(() => null)) ?? o;
            if (!aktiv) return;
          }
          settOkt(o);
          settFeil(lagretFeil(o));
          settLinjer(lokaleSystemlinjer.get(id) ?? []);
          settFilversjon((v) => v + 1);
          nav.oppdaterOkter();
        })
        .catch(() => {});
    }, 2000);
    return () => {
      aktiv = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, aktivUtenStrom]);

  // … og vis godkjenninger fra den turen, så de kan besvares her.
  useEffect(() => {
    if (!id || !aktivUtenStrom) return;
    const kontroller = new AbortController();
    let deler: TurDel[] = [];
    void folgHendelser(
      id,
      (h) => {
        if (kontroller.signal.aborted) return;
        if (h.type === "tillegg_klart" || h.type === "ferdig") {
          settFolgTurId(h.type === "tillegg_klart" ? h.turId ?? undefined : undefined);
          return;
        }
        if (h.type === "tillegg") {
          bekreftBeskjed(id, h.melding);
          void api.hent<Okt>(`/okter/${id}`).then((o) => { if (!kontroller.signal.aborted) settOkt(o); }).catch(() => {});
          return;
        }
        if (h.type === "godkjenning") {
          if (deler.some((d) => d.type === "godkjenning" && d.foresporsel.id === h.id)) return;
          deler = [...deler, { type: "godkjenning", foresporsel: { id: h.id, navn: h.navn, input: h.input ?? {}, beskrivelse: h.beskrivelse, ...(typeof h.forrige === "string" ? { forrige: h.forrige } : {}), ...(typeof h.snarveiTil === "string" ? { snarveiTil: h.snarveiTil } : {}), ...(h.alltid === false ? { alltid: false as const } : {}), ...(h.alltidRisiko === true ? { alltidRisiko: true as const, ...(Array.isArray(h.alltidAdvarsler) ? { alltidAdvarsler: h.alltidAdvarsler } : {}) } : {}), ...(h.full === false ? { full: false as const } : {}), ...(h.ukjentKobling === true ? { ukjentKobling: true as const } : {}), ...(typeof h.nettsted === "string" ? { nettsted: h.nettsted } : {}), ...(typeof h.kallId === "string" ? { kallId: h.kallId } : {}) } }];
        } else if (h.type === "godkjenning_besvart") {
          deler = deler.map((d) => (d.type === "godkjenning" && d.foresporsel.id === h.id ? { ...d, foresporsel: { ...d.foresporsel, besvart: true, godkjent: h.godkjent } } : d));
        } else return;
        settFolgDeler(deler);
        nav.oppdaterOkter();
      },
      kontroller.signal,
    ).catch(() => {}).finally(() => { if (!kontroller.signal.aborted) settFolgTurId(undefined); });
    return () => {
      kontroller.abort();
      settFolgTurId(undefined);
      settFolgDeler([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, aktivUtenStrom]);

  // Endringer i kø: vis «gjelder fra neste melding», og ta inn systemlinjene når de er lagret.
  useEffect(() => {
    if (!id) return;
    const ved = (h: KoHendelse) => {
      tving();
      if (h !== "lagret") return;
      settLinjer(lokaleSystemlinjer.get(id) ?? []);
      if (!turRef.current) api.hent<Okt>(`/okter/${id}`).then(settOkt).catch(() => {});
    };
    const lyttere = koLyttere.get(id) ?? new Set();
    lyttere.add(ved);
    koLyttere.set(id, lyttere);
    return () => {
      lyttere.delete(ved);
    };
  }, [id]);

  // Serveren gir samtalen tittel når turen starter. Er økten hentet før det, vis den foreløpige tittelen.
  let visOkt = okt && tur && okt.meldinger.length <= tur.start && tur.okt.tittel !== okt.tittel ? { ...okt, tittel: tur.okt.tittel } : okt;
  // Nytt navn og prosjekt gitt mens Leiv arbeidet, vises før de er lagret.
  if (visOkt && koEndring) {
    if (typeof koEndring.tittel === "string") visOkt = { ...visOkt, tittel: koEndring.tittel };
  }
  if (visOkt && visOkt.prosjektId !== prosjektIdNa) visOkt = { ...visOkt, prosjektId: prosjektIdNa };
  const alltidTillatt = (Array.isArray(koEndring?.alltidTillatt) ? (koEndring.alltidTillatt as string[]) : okt?.alltidTillatt) ?? [];

  /* ----- Vindustittel ----- */
  const vindustittel = visOkt && (visOkt.meldinger.length || tur) ? visOkt.tittel : "";
  useEffect(() => {
    document.title = vindustittel ? `${vindustittel} – Leiv` : "Leiv";
    return () => {
      document.title = "Leiv";
    };
  }, [vindustittel]);

  /* ----- Endringer i økten ----- */
  /**
   * Lagrer en endring. Mens Leiv arbeider, legges den i kø til turen er ferdig (ellers overskriver turen den),
   * og systemlinjene skrives først når endringen faktisk er lagret. `null` som linjetekst: tilbake til det lagrede.
   */
  const endreOkt = async (endring: Record<string, unknown>, linjer: [string, string | null][] = []) => {
    if (!okt) return;
    // Navn og prosjekt vises med en gang.
    const synlig: Partial<Okt> = {};
    if (typeof endring.tittel === "string") synlig.tittel = endring.tittel;
    if ("prosjektId" in endring) synlig.prosjektId = (endring.prosjektId as string | null) ?? undefined;
    if (Object.keys(synlig).length) {
      settOkt((f) => (f ? { ...f, ...synlig } : f));
      if (tur && synlig.tittel) tur.okt = { ...tur.okt, tittel: synlig.tittel };
    }
    // Ingen systemlinjer i en tom samtale.
    const medLinjer = okt.meldinger.length > 0 || !!tur;
    if (arbeider) {
      leggIKo(okt.id, endring, medLinjer ? linjer : []);
      return;
    }
    try {
      const { bytte, ...o } = await api.send<Okt & { bytte?: Bytte }>(`/okter/${okt.id}`, endring, "PATCH");
      settOkt((f) => (f ? { ...o, aktiv: f.aktiv } : o));
      if (medLinjer && linjer.some(([, t]) => t)) {
        skrivLinjer(okt.id, linjer, bytte);
        settLinjer(lokaleSystemlinjer.get(okt.id) ?? []);
      }
      nav.oppdaterOkter();
    } catch (e) {
      if (typeof endring.modellId === "string") {
        const o = await api.hent<Okt>(`/okter/${okt.id}`).catch(() => okt);
        if (gjeldendeId.current !== okt.id) return;
        taImot(o);
      }
      settFeil({ melding: (e as Error).message });
    }
  };

  const modellFor = (mid?: string) => k.modeller.find((m) => m.id === mid);
  const modellnavn = (mid?: string) => (mid === "borealis" ? "NB Borealis" : modellFor(mid)?.navn ?? "Leiv");
  // Samme vurdering som modellvelgeren: en OpenAI-kompatibel adresse på nettet (OpenRouter, Azure …) er sky.
  const erLokalModell = (mid?: string) => mid === "borealis" || erLokal(modellFor(mid));
  const modell = modellFor(modellId);
  const turmodell = modellFor(tur?.modellId ?? okt?.modellId ?? k.standardModell);
  const lokalTurPagar = arbeider && (!turmodell || beholdModellvalg(turmodell));
  const lokalTurRef = useRef(lokalTurPagar);
  lokalTurRef.current = lokalTurPagar;

  // Styrken for modellen samtalen bruker (fra modellkatalogen). Uten styrke vises ingenting.
  const { katalog } = useModellkatalog();
  const styrkeinfo = styrkeFor(katalog, modell);
  const ultraPa = ultra && !!styrkeinfo?.ultra;
  const styrkeNa = visStyrke(gjeldendeStyrke(styrke, modell?.styrke, styrkeinfo), styrkeinfo, ultraPa);

  /**
   * `valg` fra modellvelgeren: oppsettet (navnet i «Byttet til …» før statusen er hentet på nytt) og svaret i «Bytte til
   * sky?». `samtalen` sendes alltid med, så et senere bytte i køen ikke arver et tidligere ja.
   */
  const velgModell = (mid: string, valg?: Byttevalg) => {
    if (mid === modellId) return;
    if (lokalTurRef.current) return settFeil({ melding: VENT_MED_MODELLBYTTE });
    settModellId(mid);
    // Ultracode og Ultra gjelder bare modellen de ble slått på for. Serveren slår dem av ved modellbytte, og linjen
    // «Ultracode av» kommer etter «Byttet til …». Styrken står som brukerens ønske og klippes til den nye modellen.
    const ultraAv = ultraPa && styrkeinfo?.ultra ? ultraLinje(styrkeinfo.ultra, false) : null;
    if (ultra) settUltra(false);
    void endreOkt({ modellId: mid, samtalen: valg?.samtalen, samtykkegrunnlag: valg?.samtykkegrunnlag, ...(ultra ? { ultra: false } : {}) }, [
      ["modell", arbeider && mid === okt?.modellId ? null : `Byttet til ${navnVedBytte(mid, valg, k.modeller)}`],
      ["ultra", arbeider && okt?.ultra !== true ? null : ultraAv],
    ]);
  };

  /** «Styrke» i modellvelgeren: `null` følger modellens standard igjen. Gjelder fra neste melding. */
  const velgStyrke = (s: Styrke | null) => {
    const ny = s ?? undefined;
    if (ny === styrke) return;
    settStyrke(ny);
    if (!styrkeinfo) return;
    void endreOkt({ styrke: s }, [["styrke", arbeider && ny === okt?.styrke ? null : styrkeLinje(gjeldendeStyrke(ny, modell?.styrke, styrkeinfo))]]);
  };

  /** Bryteren «Ultracode» eller «Ultra». Gjelder bare samtalen. */
  const velgUltra = (pa: boolean) => {
    if (!styrkeinfo?.ultra || pa === ultra) return;
    settUltra(pa);
    void endreOkt({ ultra: pa }, [["ultra", arbeider && pa === (okt?.ultra === true) ? null : ultraLinje(styrkeinfo.ultra, pa)]]);
  };

  const endreTilgang = (t: Tilgang) => {
    if (t === tilgang) return;
    settTilgangLokalt(t);
    // Full tilgang gjelder med en gang, også i turen som går: serveren endrer økten turen jobber i, så de neste
    // handlingene spør ikke (test/godkjenning-tur.test.ts). Kortet som allerede venter, svarer du på som før.
    // Tilbake til Spør først venter til turen er ferdig: Claude Code og Codex fikk tillatelsene sine da turen startet.
    // Codex kan heller ikke få mer tilgang midt i en tur (sandkassen er satt da turen startet): den går også via køen,
    // så linjen «Endringene gjelder fra neste melding» stemmer.
    if (t === "full" && arbeider && okt && modellFor(tur?.modellId ?? okt.modellId)?.type !== "codex") {
      void fullTilgangNa(okt.id, tilgang, okt.tilgang);
      return;
    }
    void endreOkt({ tilgang: t }, [["tilgang", arbeider && t === okt?.tilgang ? null : t === "full" ? "Full tilgang på" : "Full tilgang av"]]);
  };

  const fullTilgangNa = async (oktId: string, forrige: Tilgang, lagret: Tilgang) => {
    // En tidligere endring av tilgangen i køen (f.eks. «Spør først» i samme tur) gjelder ikke lenger.
    taUtAvKo(oktId, "tilgang");
    try {
      await api.send<Okt>(`/okter/${oktId}`, { tilgang: "full" }, "PATCH");
      settOkt((f) => (f && f.id === oktId ? { ...f, tilgang: "full" } : f));
      if (lagret !== "full") settLinjer(leggTilSystemlinje(oktId, "Full tilgang på"));
    } catch (e) {
      settTilgangLokalt(forrige);
      settFeil({ melding: (e as Error).message });
    }
  };

  const endreAvslatte = (ids: string[]) => {
    if (ids.length === avslatte.length && ids.every((x) => avslatte.includes(x))) return;
    // Samme navn som bryterne i [⚙] og kontekstpanelet.
    const navn = (gid: string) => VERKTOY_KORT[gid] ?? grupper.find((g) => g.id === gid)?.navn ?? gid;
    const lagret = okt?.avslatteVerktoy ?? [];
    const linjer: [string, string | null][] = [];
    for (const gid of new Set([...ids, ...avslatte])) {
      const av = ids.includes(gid);
      if (av === avslatte.includes(gid)) continue;
      linjer.push([`verktoy:${gid}`, arbeider && av === lagret.includes(gid) ? null : `${navn(gid)} slått ${av ? "av" : "på"}`]);
    }
    settAvslatte(ids);
    void endreOkt({ avslatteVerktoy: ids }, linjer);
  };

  // [⚙] i skrivefeltet melder endringer som en window-hendelse.
  const endreAvslatteRef = useRef(endreAvslatte);
  endreAvslatteRef.current = endreAvslatte;
  useEffect(() => {
    const ved = (e: Event) => {
      const ids = (e as CustomEvent<VerktoyEndretDetalj>).detail?.avslatteVerktoy;
      if (Array.isArray(ids)) endreAvslatteRef.current(ids);
    };
    window.addEventListener(VERKTOY_HENDELSE, ved);
    return () => window.removeEventListener(VERKTOY_HENDELSE, ved);
  }, []);

  const trekkTilbake = (navn: string) => {
    if (!okt) return;
    const rest = alltidTillatt.filter((n) => n !== navn);
    settOkt({ ...okt, alltidTillatt: rest });
    void endreOkt({ alltidTillatt: rest });
  };

  const byttMappe = (sti: string) => {
    settVelgMappe(false);
    if (sti === arbeidsmappe) return;
    settArbeidsmappe(sti);
    settMappeEndret(true);
    // Vedleggene har stier i den gamle mappen.
    avbrytOpplastinger();
    settVedlegg([]);
    settFilversjon((v) => v + 1);
    void endreOkt({ arbeidsmappe: sti }, [["mappe", arbeider && sti === okt?.arbeidsmappe ? null : `Mappe: ${sisteLedd(sti)}`]]);
  };

  /* ----- Vedlegg ----- */
  const oppdaterVedlegg = (nokkel: string, endring: Partial<VentendeVedlegg>) =>
    settVedlegg((vs) => vs.map((v) => (v.nokkel === nokkel ? { ...v, ...endring } : v)));

  // Opplastinger som pågår: fjernes brikken (eller byttes mappen), avbrytes opplastingen, så fila ikke havner i mappen likevel.
  const opplastinger = useRef(new Map<string, AbortController>());
  const avbrytOpplastinger = () => {
    for (const k of opplastinger.current.values()) k.abort();
    opplastinger.current.clear();
  };
  useEffect(() => avbrytOpplastinger, []);

  const lastOppFiler = useCallback((filer: File[]) => {
    for (const fil of filer) {
      const nokkel = nyNokkel();
      const grunn: VentendeVedlegg = { nokkel, navn: fil.name, storrelse: fil.size, kilde: "opplastet", status: "laster", andel: 0 };
      if (fil.size > MAKS_VEDLEGG) {
        settVedlegg((vs) => [...vs, { ...grunn, status: "feil", feil: "For stor (maks 50 MB)" }]);
        continue;
      }
      settVedlegg((vs) => [...vs, grunn]);
      const kontroll = new AbortController();
      opplastinger.current.set(nokkel, kontroll);
      api
        .lastOpp(fil, mappeRef.current, (andel) => oppdaterVedlegg(nokkel, { andel }), kontroll.signal)
        .then((f) => {
          oppdaterVedlegg(nokkel, { status: "klar", sti: f.sti, navn: f.navn, storrelse: f.storrelse, andel: 1 });
          settFilversjon((v) => v + 1);
        })
        .catch((e: Error) => {
          if (!kontroll.signal.aborted) oppdaterVedlegg(nokkel, { status: "feil", feil: e.message });
        })
        .finally(() => opplastinger.current.delete(nokkel));
    }
  }, []);

  const leggVedFraMappe = useCallback((fil: Filoppforing) => {
    settVedlegg((vs) =>
      vs.some((v) => v.sti === fil.sti)
        ? vs
        : [...vs, { nokkel: nyNokkel(), navn: fil.navn, storrelse: fil.storrelse, sti: fil.sti, kilde: "arbeidsmappe", status: "klar" }],
    );
  }, []);

  const fjernVedlegg = useCallback((nokkel: string) => {
    opplastinger.current.get(nokkel)?.abort();
    opplastinger.current.delete(nokkel);
    settVedlegg((vs) => vs.filter((v) => v.nokkel !== nokkel));
  }, []);

  const sokFiler = useCallback(
    (sok: string) =>
      api
        .hent<{ filer: Filoppforing[] }>(`/filer?mappe=${encodeURIComponent(arbeidsmappe)}&sok=${encodeURIComponent(sok)}&maks=30`)
        .then((r) => r.filer)
        .catch(() => [] as Filoppforing[]),
    [arbeidsmappe],
  );

  /* ----- Send ----- */
  // Et vedlegg som feilet, må fjernes (eller lastes opp igjen) – ellers ville meldingen gått uten filen.
  const mottakerLastet = id ? okt?.id === id : !okt;
  const kanSende = mottakerLastet && !senderBeskjed && !!tekst.trim() && !!modell && !vedlegg.some((v) => v.status === "laster" || v.status === "feil");
  const tilleggsTurId = tur ? (!tur.ferdig && !tur.stoppet ? tur.tilleggsTurId : undefined) : (aktivUtenStrom ? folgTurId : undefined);
  const endretOppsett = !!koEndring && Object.keys(koEndring).some((felt) => felt !== "tittel" && felt !== "prosjektId");
  const tilleggsHinder = endretOppsett ? "De nye innstillingene gjelder fra neste melding."
    : vedlegg.length || ferdighet ? "Vent til ChatGPT er ferdig før du sender vedlegg eller en ferdighet." : undefined;
  const sendBeskjed = () => {
    if (!okt || !tilleggsTurId || tilleggsHinder || !kanSende || !nav.erGjeldende()) return;
    void felt.send(tilleggsTurId, async (kropp) => {
      const { melding } = await api.send<{ melding: Melding }>(`/okter/${encodeURIComponent(okt.id)}/tillegg`, kropp);
      return melding;
    });
  };

  const send = async (gitt?: Innhold, valg: { provIgjen?: boolean } = {}) => {
    const innhold: Innhold = gitt ?? {
      tekst: tekst.trim(),
      innlimt: felt.innlimt,
      vedlegg: vedlegg.flatMap((v) => (v.status === "klar" && v.sti ? [{ sti: v.sti, navn: v.navn }] : [])),
      ferdighet: ferdighet?.navn,
      modellId,
    };
    if (!mottakerLastet || !nav.erGjeldende() || !innhold.tekst || !innhold.modellId || arbeider || oppretter.current || felt.les().sender) return;
    settFeil(null);
    const tomFelt = () => {
      if (gitt) return;
      settTekst("");
      settVedlegg([]);
      settFerdighet(undefined);
    };

    if (!okt) {
      // Ny samtale: opprett økten, start turen og gå til samtalen. Turen lever i modulen,
      // så den nye siden viser den med én gang – meldingen sendes nøyaktig én gang.
      oppretter.current = true;
      try {
        const ny = await api.send<Okt>("/okter", {
          tilgang,
          modellId: innhold.modellId,
          avslatteVerktoy: avslatte,
          // Styrke og Ultracode fra skrivefeltet. Uten valg følger samtalen standarden.
          ...(styrke ? { styrke } : {}),
          ...(ultraPa && innhold.modellId === modellId ? { ultra: true } : {}),
          ...(prosjektIdNa ? { prosjektId: prosjektIdNa } : {}),
          ...(prosjektIdNa && !mappeEndret ? {} : { arbeidsmappe }),
          // Case (kurscase): casen og mappen (casemappen, eller den brukeren valgte). Fant ikke forsiden casemappen,
          // sendes ingen mappe, og serveren svarer «Fant ikke casemappen …» i stedet for å bruke standardmappen.
          ...(kc ? { kurscase: kc, arbeidsmappe: caseFylt.current || mappeEndret ? arbeidsmappe : undefined } : {}),
        });
        // Case (kurscase): tittelen fra serveren («Case · …») når den har gitt en.
        startTur({ ...ny, tittel: ny.tittel !== "Ny samtale" ? ny.tittel : forelopigTittel(innhold.tekst) }, innhold, nav.oppdaterOkter);
        tomFelt();
        nav.oppdaterOkter();
        nav.ga({ side: "samtale", id: ny.id });
      } catch (e) {
        settFeil({ melding: (e as Error).message });
      } finally {
        oppretter.current = false;
      }
      return;
    }

    tomFelt();
    nederst.current = true;
    settTur(startTur(okt, innhold, nav.oppdaterOkter, { provIgjen: valg.provIgjen }));
    // startTur kan ha fjernet «Stoppet» fra forsøket som erstattes.
    settLinjer(lokaleSystemlinjer.get(okt.id) ?? []);
    nav.oppdaterOkter();
  };
  sendRef.current = send;

  const stopp = () => {
    const oid = tur?.oktId ?? okt?.id;
    if (!oid) return;
    if (tur) {
      tur.stoppet = true;
      tur.lyttere.forEach((l) => l());
    }
    settFolgTurId(undefined);
    stoppetRef.current = true;
    const kontroller = tur?.kontroller;
    api.send(`/okter/${oid}/avbryt`).catch(() => kontroller?.abort());
  };

  /**
   * Svaret går til serveren; feiler det, viser kortet det selv (promise-et avvises). `bekreftetRisiko`: du har bekreftet
   * advarselen for «Tillat alltid» på en kommando som kan kjøre programmer. Uten den lagrer ikke serveren valget.
   */
  const svarGodkjenning = (gid: string, svar: "ja" | "nei" | "alltid", valg?: Svarvalg) => {
    tur?.besvart.set(gid, svar);
    // Til forslaget om full tilgang etter mange spørsmål (tilgangsvalg.ts).
    const gjelder = tur?.oktId ?? okt?.id ?? id;
    // «Sende til sky?» telles ikke: full tilgang fjerner ikke det kortet (personverntekst.ts).
    const kortet = [...(tur?.deler ?? []), ...folgDeler].find((d) => d.type === "godkjenning" && d.foresporsel.id === gid);
    const personvern = kortet?.type === "godkjenning" && erPersonvernkort(kortet.foresporsel);
    if (svar !== "nei" && gjelder && !personvern) tellGodkjenning(gjelder);
    return api.send(`/godkjenning/${gid}`, { svar, ...(svar === "alltid" && valg?.bekreftetRisiko ? { bekreftetRisiko: true } : {}) }).then(() => {
      // «Tillat» i «Sende til sky?»: modellvelgeren spør da før bytte til en annen skyleverandør («Bytte leverandør?»).
      // Serveren har de ekte nøklene, som kommer med neste gang økten hentes.
      const mottaker = personvern && svar === "ja" ? kortet.foresporsel.input.mottaker : undefined;
      if (typeof mottaker === "string" && mottaker) settOkt((f) => (f ? { ...f, personvernTillatt: [...(f.personvernTillatt ?? []), `${mottaker}|turen`] } : f));
      if (svar !== "alltid") return;
      // Vis tillatelsen i kontekstpanelet med en gang (serveren har den allerede).
      const g = [...(tur?.deler ?? []), ...folgDeler].find((d) => d.type === "godkjenning" && d.foresporsel.id === gid);
      if (g?.type !== "godkjenning") return;
      // En kommando lagres under sin egen nøkkel (kommandoteksten og arbeidsmappen), ikke under verktøyet. Den hentes fra
      // serveren, så Kontekst viser akkurat den kommandoen.
      if (g.foresporsel.navn === "kjor_kommando" || g.foresporsel.navn === "mcp__leiv__kjor_kommando") {
        if (gjelder) void api.hent<Okt>(`/okter/${gjelder}`).then((o) => settOkt((f) => (f && f.id === o.id ? { ...f, alltidTillatt: o.alltidTillatt } : f))).catch(() => {});
        return;
      }
      const navn = g.foresporsel.navn;
      settOkt((f) => (f && !f.alltidTillatt.includes(navn) ? { ...f, alltidTillatt: [...f.alltidTillatt, navn] } : f));
    });
  };
  const fokusSkrivefelt = () => tekstfelt.current?.focus({ preventScroll: true });

  /* ----- «Mange spørsmål? …» (`forslagsvalg` og `forslagsbiter` i tilgangsvalg.ts) ----- */
  const turDeler = tur?.deler ?? folgDeler;
  // Bare valgene som hjelper for kortet som venter. Hjelper ingen av dem, vises ikke linjen.
  const valg = forslagsvalg(turDeler);
  const tilgangsforslag: Tilgangsforslag | undefined = visForslag({
    tilgang,
    iTuren: godkjentITuren(turDeler, tur?.besvart),
    iSamtalen: antallGodkjent(tur?.oktId ?? okt?.id ?? id ?? ""),
    venter: valg.alltid || valg.full,
    lukket: forslagLukket(),
    iCase: Boolean(kc),
  })
    ? {
        valg,
        gi: (fokusEtterJa) => window.dispatchEvent(new CustomEvent<TilgangHendelseDetalj>(TILGANG_HENDELSE, { detail: { fokusEtterJa } })),
        lukk: () => {
          lukkForslag();
          tving();
        },
      }
    : undefined;

  /* ----- Visning av meldingene ----- */
  const meldinger = useMemo(() => {
    const alle = okt?.meldinger ?? [];
    return tur ? [...alle.slice(0, tur.start), tur.bruker] : alle;
  }, [okt, tur]);
  const oktIdNa = okt?.id ?? id ?? "";
  const ledd = useMemo(() => tilLedd(meldinger, oktIdNa), [meldinger, oktIdNa]);
  const vedleggISamtalen = useMemo(() => {
    const sett = new Map<string, { sti: string; navn: string }>();
    for (const m of meldinger) for (const v of m.vedlegg ?? []) sett.set(v.sti, v);
    return [...sett.values()];
  }, [meldinger]);
  const ferdighetstittel = (navn?: string) => (navn ? ferdigheter.find((f) => f.navn === navn)?.tittel ?? navn : undefined);
  const kanVaske = k.borealis.aktiv && status.borealis.installert;
  const sisteBruker = [...ledd].reverse().find((l): l is Extract<Ledd, { type: "bruker" }> => l.type === "bruker");
  const provIgjen =
    sisteBruker && !sisteBruker.underveis && !arbeider && okt?.arbeidsmappe === arbeidsmappe
      ? () => {
          if (okt.lokalTil && sisteBruker.tid <= okt.lokalTil && !erLokal(modell)) {
            settFeil({ melding: SKJERMET_NYTT_FORSOK });
            fokusSkrivefelt();
            return;
          }
          if (maVelgeVedleggPaNytt(sisteBruker, okt)) {
            felt.innlimt = true;
            settTekst((utkast) => utkast || sisteBruker.tekst);
            settFeil({ melding: VELG_VEDLEGG_PA_NYTT });
            fokusSkrivefelt();
            return;
          }
          void send({ tekst: sisteBruker.tekst, opprinneligTid: sisteBruker.tid, vedlegg: sisteBruker.vedlegg ?? [], ferdighet: sisteBruker.ferdighet, modellId }, { provIgjen: true });
        }
      : undefined;

  const tom = !tur && (!id || (!!okt && okt.meldinger.length === 0 && !okt.aktiv));

  /* ----- Rulling ----- */
  const strom = useRef<HTMLDivElement>(null);
  const nederst = useRef(true);
  const [visNed, settVisNed] = useState(false);
  const arbeiderRef = useRef(arbeider);
  arbeiderRef.current = arbeider;
  // Etter at samtalen er åpnet og etter at en tur er ferdig, vokser innholdet en stund til uten at noe nytt kommer:
  // bildene får plass når oppslaget svarer, og KaTeX, Filer-raden og lysbildekortet lastes (filvisning, krav 4). Bunnen
  // følges da i noen sekunder, til brukeren ruller, klikker eller trykker på en tast i samtalen.
  const folgTil = useRef(0);
  const folgEnStund = () => (folgTil.current = Date.now() + 5_000);
  const sistBrukerInput = useRef(0);
  const slippBunnen = () => {
    sistBrukerInput.current = Date.now();
    folgTil.current = 0;
  };
  const vedRulling = () => {
    const el = strom.current;
    if (!el) return;
    const avstand = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Mens bunnen følges, kan rullingen Leiv selv satte i gang, komme fram etter at innholdet har vokst videre (et
    // bilde, en formel). Den regnes ikke som at brukeren har rullet opp, med mindre hjulet, pekeren eller tastaturet er
    // brukt i samtalen det siste sekundet.
    const folger = arbeiderRef.current || Date.now() < folgTil.current;
    const egen = folger && nederst.current && Date.now() - sistBrukerInput.current > 1_000;
    if (!egen) nederst.current = avstand < 80;
    settVisNed(avstand > 160);
    tellSkjulteKort();
  };
  /* Kort som venter på svar, men står utenfor synet. Følger visningen bunnen, kommer et nytt kort til
     syne av seg selv. Har du rullet opp for å lese, rives ikke visningen ned: da står «1 venter på deg ↓» der «Til bunnen»
     står. Fokus flyttes aldri av seg selv, så skrivefeltet beholder det. */
  const [skjulteKort, settSkjulteKort] = useState(0);
  const ventendeUtenforSyn = () => {
    const el = strom.current;
    if (!el) return [];
    const r = el.getBoundingClientRect();
    return [...el.querySelectorAll<HTMLButtonElement>(".logg-godkjenning .logg-tillat:not(:disabled)")].filter((b) => {
      const k = b.getBoundingClientRect();
      return k.height > 0 && (k.top < r.top || k.bottom > r.bottom);
    });
  };
  const tellSkjulteKort = () => settSkjulteKort(ventendeUtenforSyn().length);
  const visVentendeKort = () => {
    const knapp = ventendeUtenforSyn()[0];
    const kort = knapp?.closest<HTMLElement>(".logg-godkjenning");
    if (!knapp || !kort) return;
    kort.scrollIntoView({ block: "nearest", behavior: rulleatferd() });
    // Knappen forsvinner når kortet er synlig: fokus til selve kortet (tabIndex -1, med tittelen som navn), så tastaturet
    // ikke mister plassen. Ikke til Tillat: et Enter til skal ikke godkjenne før kortet er lest. Et kort uten
    // tabIndex får -1 her, så fokus ikke havner på body.
    if (!kort.hasAttribute("tabindex")) kort.tabIndex = -1;
    kort.focus({ preventScroll: true });
  };
  const ventendeIder = turDeler.flatMap((d) => (d.type === "godkjenning" && !d.foresporsel.besvart ? [d.foresporsel.id] : [])).join(" ");
  useLayoutEffect(() => {
    tellSkjulteKort();
    if (!ventendeIder) return;
    // Noe i kortet kan få plass litt senere (en figur, forhåndsvisningen av en e-post): rull fram én gang til.
    const ramme = requestAnimationFrame(() => {
      const el = strom.current;
      if (el && nederst.current) el.scrollTop = el.scrollHeight;
      tellSkjulteKort();
    });
    return () => cancelAnimationFrame(ramme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ventendeIder]);
  useEffect(() => {
    folgEnStund();
  }, [id]);
  const varArbeiderForRulling = useRef(arbeider);
  useEffect(() => {
    if (varArbeiderForRulling.current && !arbeider) folgEnStund();
    varArbeiderForRulling.current = arbeider;
  }, [arbeider]);
  useLayoutEffect(() => {
    const el = strom.current;
    if (el && nederst.current) el.scrollTop = el.scrollHeight;
  }, [ledd, tur?.deler, tur?.ekstra, linjer, feil, tom]);
  // Innholdet vokser (strømming, utfoldede linjer): følg bunnen mens Leiv arbeider (og en kort stund etterpå, se
  // `folgTil`), ellers bare oppdater «Til bunnen».
  useEffect(() => {
    const el = strom.current;
    const innhold = el?.firstElementChild;
    if (!el || !innhold || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if ((arbeiderRef.current || Date.now() < folgTil.current) && nederst.current) el.scrollTop = el.scrollHeight;
      settVisNed(el.scrollHeight - el.scrollTop - el.clientHeight > 160);
      tellSkjulteKort();
    });
    ro.observe(innhold);
    return () => ro.disconnect();
  }, [tom, lastefeil]);

  /* ----- Skjermlesere: kort beskjed når Leiv begynner, er ferdig eller feiler ----- */
  const varArbeider = useRef(false);
  useEffect(() => {
    if (arbeider === varArbeider.current) return;
    varArbeider.current = arbeider;
    if (arbeider) {
      stoppetRef.current = false;
      settKunngjoring("Leiv arbeider …");
    } else if (feil) settKunngjoring(`Feil: ${kortFeil(feil.melding)}`);
    else if (stoppetRef.current) settKunngjoring("Stoppet");
    else {
      const siste = [...ledd].reverse().find((l): l is Extract<Ledd, { type: "agent" }> => l.type === "agent");
      const forste = siste ? forsteSetning(siste.deler) : "";
      settKunngjoring(forste ? `Leiv har svart: ${forste}` : "Leiv har svart.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arbeider]);

  /* ----- Kontekstpanelet ----- */
  const visKontekst = (apen: boolean, fokusTilbake = true) => {
    settHoyre((h) => (apen ? "kontekst" : h === "kontekst" ? "lukket" : h));
    if (modus === "apen") lagreHoyrepanel(apen ? "kontekst" : "lukket");
    if (!apen && fokusTilbake && modus !== "apen") requestAnimationFrame(() => kontekstKnapp.current?.focus());
  };

  /* ----- Panelet «Filer» ----- */
  const filerKnapp = useRef<HTMLButtonElement>(null);
  const smalt = modus === "ark";
  const [mobilSti, settMobilSti] = useState<string | undefined>(() => filFraAdresse(id));
  const filerApen = !!id && (smalt ? mobilSti !== undefined : hoyre === "filer");
  const [foresporsel, settForesporsel] = useState<Visforesporsel | null>(null);
  const [vises, settVises] = useState<{ rot: string; sti: string } | undefined>();
  const [utvidet, settUtvidet] = useState(false);
  const [revisjon, settRevisjon] = useState(0);
  /** Der filen ble åpnet fra: Esc i fast kolonne sender fokus tilbake dit. */
  const apnetFra = useRef<HTMLElement | null>(null);
  const forespN = useRef(0);
  const visFiler = (apen: boolean) => {
    // Åpnes panelet med knappen, vises fanene slik de var (ikke filen som sist ble bedt om).
    settForesporsel(null);
    if (!apen) settUtvidet(false);
    settHoyre((h) => (apen ? "filer" : h === "filer" ? "lukket" : h));
    if (!smalt) lagreHoyrepanel(apen ? "filer" : "lukket");
  };
  const lukkFiler = useCallback(() => {
    if (smalt) {
      // Mobil: tilbake til samtalen (adressen uten /fil/…).
      if (history.state?.leivFil) history.back();
      else location.hash = `#/samtale/${id}`;
      return;
    }
    settUtvidet(false);
    settForesporsel(null);
    settHoyre((h) => (h === "filer" ? "lukket" : h));
    lagreHoyrepanel("lukket");
    requestAnimationFrame(() => (apnetFra.current?.isConnected ? apnetFra.current : filerKnapp.current)?.focus({ preventScroll: true }));
  }, [smalt, id]);
  const fokusTilbake = useCallback(() => (apnetFra.current?.isConnected ? apnetFra.current : filerKnapp.current)?.focus({ preventScroll: true }), []);
  const mobilVelg = useCallback(
    (sti: string) => {
      if (!id) return;
      const ny = `#/samtale/${id}/fil/${encodeURIComponent(sti)}`;
      if (filFraAdresse(id) !== undefined) history.replaceState({ leivFil: true }, "", ny);
      else history.pushState({ leivFil: true }, "", ny);
      settMobilSti(sti);
    },
    [id],
  );
  // Adressen på mobil: tilbake-knappen i nettleseren lukker Filer.
  useEffect(() => {
    const ved = () => settMobilSti(filFraAdresse(id));
    window.addEventListener("hashchange", ved);
    window.addEventListener("popstate", ved);
    return () => {
      window.removeEventListener("hashchange", ved);
      window.removeEventListener("popstate", ved);
    };
  }, [id]);
  /** Viser en fil i Filer (eller som eget skjermbilde under 860 px). */
  const visFil = useCallback(
    (fil: Filinfo, posisjon?: Posisjon) => {
      if (!id) return;
      const aktivt = document.activeElement;
      if (aktivt instanceof HTMLElement && aktivt !== document.body && !aktivt.closest(".fv-panel")) apnetFra.current = aktivt;
      settForesporsel({ fil, posisjon, n: ++forespN.current });
      if (smalt) {
        settHoyre((h) => (h === "kontekst" ? "lukket" : h));
        mobilVelg(fil.sti);
      } else {
        settHoyre("filer");
        lagreHoyrepanel("filer");
      }
    },
    [id, smalt, mobilVelg],
  );
  const visSti = (sti: string) => {
    if (!id) return;
    void oppslag.slaOpp(id, sti).then((r) => r.status === "klar" && visFil(r.info));
  };
  /** «Alle filer» (Kontekst og knappen på mobil): Filer på fanen «Alle filer». */
  const alleFiler = () => {
    if (smalt) {
      visKontekst(false, false);
      mobilVelg("");
      return;
    }
    visFiler(true);
    settForesporsel({ n: ++forespN.current });
  };
  // Filer laget, endret eller lagt ved i samtalen («I denne samtalen» under «Alle filer»).
  const iSamtalen = useMemo<Samtalefil[]>(() => {
    const ut: Samtalefil[] = [];
    for (const m of okt?.meldinger ?? []) {
      for (const f of m.filer ?? []) ut.push({ sti: f.sti, navn: f.navn, endret: f.endret, status: f.status });
      for (const v of m.vedlegg ?? []) ut.push({ sti: v.sti, navn: v.navn, endret: m.tid });
    }
    return ut;
  }, [okt]);
  // Filer kan ha endret seg: 400 ms etter siste verktøyresultat, ved «filer» og «ferdig», og når vinduet får fokus.
  useEffect(() => {
    if (!id) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ved = (s: Filsignal) => {
      clearTimeout(t);
      if (s === "verktoy_resultat") t = setTimeout(() => settRevisjon((r) => r + 1), 400);
      else {
        settRevisjon((r) => r + 1);
        if (s === "filer") settFilversjon((v) => v + 1);
      }
    };
    const lyttere = filLyttere.get(id) ?? new Set();
    lyttere.add(ved);
    filLyttere.set(id, lyttere);
    const fokus = () => document.visibilityState !== "hidden" && settRevisjon((r) => r + 1);
    window.addEventListener("focus", fokus);
    document.addEventListener("visibilitychange", fokus);
    return () => {
      clearTimeout(t);
      lyttere.delete(ved);
      window.removeEventListener("focus", fokus);
      document.removeEventListener("visibilitychange", fokus);
    };
  }, [id]);
  // Ferdig uten strøm i denne fanen (annen fane, planlagt kjøring): slå opp på nytt når samtalen er hentet igjen.
  useEffect(() => {
    if (filversjon) settRevisjon((r) => r + 1);
  }, [filversjon]);
  // ⌘/Ctrl + Shift + E viser eller skjuler Filer.
  const visFilerRef = useRef(visFiler);
  visFilerRef.current = visFiler;
  useEffect(() => {
    if (!id) return;
    const tast = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "e") return;
      e.preventDefault();
      if (smalt) return;
      visFilerRef.current(hoyre !== "filer");
    };
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
  }, [id, smalt, hoyre]);
  // «Spør Leiv om filen»: legg ved og flytt fokus til skrivefeltet.
  useEffect(() => {
    const ved = (e: Event) => {
      const fil = (e as CustomEvent<Filoppforing>).detail;
      if (!fil?.sti) return;
      leggVedFraMappe(fil);
      requestAnimationFrame(() => tekstfelt.current?.focus({ preventScroll: true }));
    };
    window.addEventListener(LEGG_VED_HENDELSE, ved);
    return () => window.removeEventListener(LEGG_VED_HENDELSE, ved);
  }, [leggVedFraMappe]);
  const filvisning = useMemo<Filvisning>(
    () => ({ oktId: id, arbeider, revisjon, vis: visFil, vises: filerApen ? vises : undefined, sporLeiv: (f: Filinfo) => void sporLeivOmFil(f) }),
    [id, arbeider, revisjon, visFil, filerApen, vises],
  );
  // Utvid: samtalen skjules, og rulleposisjonen settes tilbake etterpå.
  const rullFor = useRef(0);
  useLayoutEffect(() => {
    if (utvidet && filerApen) return;
    if (rullFor.current && strom.current) strom.current.scrollTop = rullFor.current;
  }, [utvidet, filerApen]);
  const settUtvidetMedRulling = useCallback((u: boolean) => {
    if (u) rullFor.current = strom.current?.scrollTop ?? 0;
    settUtvidet(u);
  }, []);
  const flytende = kontekstApen && modus !== "apen";
  useEffect(() => {
    if (!flytende) return;
    requestAnimationFrame(() => kontekstRamme.current?.focus());
    const tast = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".modal-bakgrunn")) visKontekst(false);
    };
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flytende]);

  /* ----- Dra og slipp ----- */
  const draInn = (e: DragEvent) => {
    if (!harFiler(e)) return;
    e.preventDefault();
    draTeller.current++;
    // Under dragenter oppgir nettleseren bare antallet (items), ikke navnene.
    if (!dra) settDra({ filnavn: Array.from(e.dataTransfer.items ?? []).flatMap((i) => (i.kind === "file" ? [""] : [])) });
  };
  const draOver = (e: DragEvent) => {
    if (!harFiler(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const draUt = (e: DragEvent) => {
    if (!harFiler(e)) return;
    draTeller.current = Math.max(0, draTeller.current - 1);
    if (draTeller.current === 0) settDra(null);
  };
  const slipp = (e: DragEvent) => {
    if (!harFiler(e)) return;
    e.preventDefault();
    draTeller.current = 0;
    settDra(null);
    const filer = Array.from(e.dataTransfer.files ?? []);
    if (filer.length) lastOppFiler(filer);
  };

  /* ----- Snarveier ----- */
  const velgSnarvei = (s: (typeof SNARVEIER)[number]) => {
    const forrige = SNARVEIER.find((x) => x.navn === ferdighet?.navn);
    const tekstErStart = !tekst.trim() || tekst === forrige?.start;
    if (ferdighet?.navn === s.navn) {
      settFerdighet(undefined);
      if (tekst === s.start) settTekst("");
    } else {
      settFerdighet(ferdigheter.find((f) => f.navn === s.navn) ?? { navn: s.navn, tittel: s.tekst, beskrivelse: "", kategori: "", kilder: "", egen: false });
      if (tekstErStart) settTekst(s.start);
    }
    requestAnimationFrame(() => {
      const el = tekstfelt.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  /* ----- Skrivefeltet ----- */
  const komponist = (
    <Komponist
      tekst={tekst}
      settTekst={settTekst}
      merkInnlimt={() => { felt.innlimt = true; }}
      tekstfelt={tekstfelt}
      vedlegg={vedlegg}
      lastOppFiler={lastOppFiler}
      leggVedFraMappe={leggVedFraMappe}
      fjernVedlegg={fjernVedlegg}
      sokFiler={sokFiler}
      ferdighet={ferdighet}
      settFerdighet={settFerdighet}
      ferdigheter={ferdigheter}
      status={status}
      modellId={modellId}
      velgModell={velgModell}
      styrke={styrke}
      ultra={ultraPa}
      velgStyrke={velgStyrke}
      velgUltra={velgUltra}
      samtalenHarVedlegg={vedleggISamtalen.length > 0 || vedlegg.length > 0}
      samtalenHarMeldinger={(okt?.meldinger.length ?? 0) > 0 || arbeider}
      harTilbakeholdte={Boolean(okt?.lokalTil)}
      samtykkegrunnlag={okt ? grunnlagForModellbytte(okt) : undefined}
      lokalTurPagar={lokalTurPagar}
      personvernTil={personvernMottakere(okt?.personvernTillatt)}
      tilgang={tilgang}
      settTilgang={endreTilgang}
      arbeidsmappe={arbeidsmappe}
      apneMappevelger={() => settVelgMappe(true)}
      arbeider={arbeider}
      kanSende={kanSende}
      sendBeskjed={tilleggsTurId ? sendBeskjed : undefined}
      beskjedHinder={tilleggsHinder}
      beskjedfeil={beskjedfeil}
      senderBeskjed={senderBeskjed}
      send={() => void send()}
      stopp={stopp}
      variant={tom ? "stor" : "normal"}
      avslatteVerktoy={avslatte}
    />
  );

  /* ----- Loggen: ledd, live tur og systemlinjer i tidsrekkefølge ----- */
  const elementer: ReactNode[] = [];
  let li = 0;
  // Rett etter et svar som ble stoppet og lagret, står «Stoppet» allerede under svaret: ikke vis linjen to ganger.
  let etterAvbrutt = false;
  // Stoppet før noe ble skrevet: serveren har lagret feilen «stoppet», som vises nederst med «Prøv igjen». Linjen
  // «Stoppet» som ble lagt til lokalt etter turen, vises da ikke i tillegg.
  let skjulStoppet = false;
  const linjerFor = (tid: string) => {
    while (li < linjer.length && linjer[li].tid < tid) {
      const l = linjer[li++];
      if ((etterAvbrutt || skjulStoppet) && l.tekst === STOPPET) continue;
      etterAvbrutt = false;
      elementer.push(<Systemlinje key={`l-${l.tid}-${li}`} tekst={l.tekst} tid={klokkeslett(l.tid)} viktig={l.viktig} />);
    }
  };
  const sisteAgent = tur ? -1 : ledd.map((l) => l.type).lastIndexOf("agent");
  ledd.forEach((l, i) => {
    linjerFor(l.tid);
    etterAvbrutt = l.type === "agent" && !!l.avbrutt;
    if (l.type === "bruker") {
      elementer.push(<BrukerMelding key={`m-${i}`} tekst={l.tekst} tid={klokkeslett(l.tid)} vedlegg={l.vedlegg} ferdighet={ferdighetstittel(l.ferdighet)} underveis={l.underveis} />);
    } else {
      elementer.push(
        <AgentTur
          key={`m-${i}`}
          modellnavn={l.vasket ? "NB Borealis" : modellnavn(l.modellId)}
          lokal={l.vasket || erLokalModell(l.modellId)}
          deler={l.deler}
          strommer={false}
          tid={klokkeslett(l.tid)}
          borealisVersjon={!!l.vasket}
          kanVaske={kanVaske}
          arbeidsmappe={arbeidsmappe}
          siste={i === sisteAgent}
          provIgjen={i === sisteAgent ? provIgjen : undefined}
        />,
      );
    }
  });
  if (tur) {
    let fra = 0;
    for (const { melding, etterDel } of tur.tillegg) {
      if (etterDel > fra) elementer.push(
        <AgentTur key={`for-${melding.tilleggsId}`} modellnavn={modellnavn(tur.modellId)} lokal={erLokalModell(tur.modellId)}
          deler={tur.deler.slice(fra, etterDel)} strommer={false} kanVaske={false} arbeidsmappe={arbeidsmappe}
          svarGodkjenning={svarGodkjenning} fokusSkrivefelt={fokusSkrivefelt} />,
      );
      const tekst = melding.blokker.flatMap((b) => b.type === "tekst" ? [b.tekst] : []).join("\n");
      elementer.push(<BrukerMelding key={melding.tilleggsId} tekst={tekst} tid={klokkeslett(melding.tid)} underveis />);
      fra = etterDel;
    }
    elementer.push(
      <AgentTur
        key="live"
        modellnavn={modellnavn(tur.modellId)}
        lokal={erLokalModell(tur.modellId)}
        deler={fra ? tur.deler.slice(fra) : tur.deler}
        strommer={!tur.ferdig}
        startet={tur.startet}
        kanVaske={kanVaske}
        arbeidsmappe={arbeidsmappe}
        svarGodkjenning={svarGodkjenning}
        fokusSkrivefelt={fokusSkrivefelt}
        tilgangsforslag={tilgangsforslag}
      />,
    );
    tur.ekstra.forEach((m, i) => {
      const deler = tilLedd([m], tur.oktId).flatMap((l) => (l.type === "agent" ? l.deler : []));
      elementer.push(
        <AgentTur key={`ekstra-${i}`} modellnavn="NB Borealis" lokal deler={deler} strommer={false} borealisVersjon kanVaske={false} arbeidsmappe={arbeidsmappe} />,
      );
    });
  } else if (aktivUtenStrom) {
    elementer.push(
      folgDeler.length > 0 ? (
        <AgentTur
          key="folger"
          modellnavn={modellnavn(okt?.modellId)}
          lokal={erLokalModell(okt?.modellId)}
          deler={folgDeler}
          startet={folgStartet}
          strommer
          kanVaske={false}
          arbeidsmappe={arbeidsmappe}
          svarGodkjenning={svarGodkjenning}
          fokusSkrivefelt={fokusSkrivefelt}
          tilgangsforslag={tilgangsforslag}
        />
      ) : (
        <Systemlinje key="arbeider" tekst="Leiv arbeider …" arbeider />
      ),
    );
  }
  skjulStoppet = !tur && feil?.kode === "stoppet";
  linjerFor("￿");
  // Endringer gjort under turen lagres når den er ferdig – si det, kort.
  const ko = id ? koer.get(id) : undefined;
  if (ko && Object.keys(ko.endring).some((n) => n !== "tittel" && n !== "prosjektId")) {
    elementer.push(<Systemlinje key="ko" tekst="Endringene gjelder fra neste melding" tid={[...ko.linjer.values()].join(" · ") || undefined} />);
  }

  /* ----- Hode ----- */
  const sted = prosjekt ? (
    <a className="samtale-sted" href={`#/prosjekt/${encodeURIComponent(prosjekt.id)}`} title={prosjekt.mappe}>
      <IkonMappe str={13} />
      <span>{prosjekt.navn}</span>
    </a>
  ) : (
    <span className="samtale-sted" title={arbeidsmappe}>
      <IkonMappe str={13} />
      <span>{sisteLedd(arbeidsmappe)}</span>
    </span>
  );

  const kontekstknapp = (
    <button
      ref={kontekstKnapp}
      type="button"
      className={`knapp tekst ikonknapp liten${kontekstApen ? " aktiv" : ""}`}
      aria-label="Kontekst"
      title="Kontekst"
      aria-pressed={kontekstApen}
      onClick={() => visKontekst(!kontekstApen)}
    >
      <IkonSidepanel className="ikon speilet" />
    </button>
  );

  const filerknapp = (
    <button
      ref={filerKnapp}
      type="button"
      className={`knapp tekst ikonknapp liten${filerApen ? " aktiv" : ""}`}
      aria-label="Filer"
      title="Filer"
      aria-pressed={filerApen}
      onClick={() => (smalt ? alleFiler() : visFiler(!filerApen))}
    >
      <IkonFil str={17} />
    </button>
  );

  const ingenModell = k.modeller.length === 0;

  return (
    <FilvisningKontekst.Provider value={filvisning}>
    <div className="samtale" onDragEnter={draInn} onDragOver={draOver} onDragLeave={draUt} onDrop={slipp}>
      <div className="samtale-hoved" hidden={filerApen && utvidet && !smalt}>
        {id && (
          <Samtalehode
            okt={visOkt}
            sted={sted}
            kontekstknapp={
              <>
                {filerknapp}
                {kontekstknapp}
              </>
            }
            nav={nav}
            endreOkt={endreOkt}
            prosjekter={prosjekter}
            apneMappevelger={() => settVelgMappe(true)}
          />
        )}
        <div className="skjult-tekst" role="status" aria-live="polite">
          {kunngjoring}
        </div>

        {lastefeil ? (
          <div className="samtale-ikke-funnet">
            <span>Fant ikke samtalen.</span> <a href="#/">Ny samtale</a>
          </div>
        ) : tom ? (
          <div className="forside">
            <div className="forside-midt">
              {/* Case (kurscase): etiketten «Case · …» i stedet for prosjektet, som lenke tilbake til kortet i modulen. */}
              {kc ? (
                sak.svar &&
                sak.visning && (
                  <a
                    className="forside-prosjekt cl-etikett"
                    href={modulAdresse(sak.svar.kurscase.modul, kc.id, kc.del)}
                    title={casetekst("tilbakeTilModul", { n: sak.modulNr ?? "" })}
                  >
                    <IkonKurs str={14} /> <span>{caseEtikett(sak.visning)}</span>
                  </a>
                )
              ) : (
                prosjekt && (
                  <a className="forside-prosjekt" href={`#/prosjekt/${encodeURIComponent(prosjekt.id)}`} title={prosjekt.mappe}>
                    <IkonMappe str={14} /> {prosjekt.navn}
                  </a>
                )
              )}
              <h1 className="forside-sporsmal">Hva skal vi jobbe med i dag?</h1>
              <div className="forside-felt">{komponist}</div>
              {/* Case (kurscase): linjene under feltet (høyst to). Snarveiene skjules, fordi de bytter ferdighet og tekst. */}
              {kc && (
                <Casehint
                  feil={sak.feil}
                  linjer={hintlinjer(
                    sak.visning,
                    modellId ? { type: modell?.type, lokal: erLokalModell(modellId) } : undefined,
                    sak.svar?.status,
                    status.lovdata.lastetNed,
                    { tilgang, modulAdresse: sak.svar ? modulAdresse(sak.svar.kurscase.modul, kc.id, kc.del) : undefined },
                  )}
                />
              )}
              {ingenModell ? (
                <p className="forside-mangler">
                  <a href="#/innstillinger/modeller">Koble til en modell for å starte</a>
                </p>
              ) : kc ? null : (
                <div className="snarveier" role="group" aria-label="Snarveier">
                  {SNARVEIER.map((s) => (
                    <button key={s.navn} type="button" className="knapp liten snarvei" aria-pressed={ferdighet?.navn === s.navn} onClick={() => velgSnarvei(s)}>
                      {s.ikon}
                      {s.tekst}
                    </button>
                  ))}
                </div>
              )}
              {feil && <Feilvisning byttMappe={() => settVelgMappe(true)} feil={feil} modell={modell} abonnement={abonnementTillatt(status)} />}
            </div>
          </div>
        ) : (
          <>
            <div className="samtale-strom" ref={strom} onScroll={vedRulling} onPointerDown={slippBunnen} onKeyDown={slippBunnen} onWheel={slippBunnen}>
              <div className="samtale-logg">
                {elementer}
                {feil && <Feilvisning byttMappe={() => settVelgMappe(true)} feil={feil} provIgjen={provIgjen} modell={modell} abonnement={abonnementTillatt(status)} />}
              </div>
            </div>
            <div className="samtale-bunn">
              {skjulteKort > 0 ? (
                <button
                  type="button"
                  className="samtale-venter"
                  title={skjulteKort === 1 ? "Vis spørsmålet som venter på svar" : "Vis spørsmålene som venter på svar"}
                  onClick={visVentendeKort}
                >
                  <i className="samtale-venter-prikk" aria-hidden="true" />
                  {skjulteKort} venter på deg
                  <IkonPil2 str={15} />
                </button>
              ) : visNed && (
                <button
                  type="button"
                  className="samtale-ned"
                  aria-label="Til bunnen"
                  title="Til bunnen"
                  onClick={() => strom.current?.scrollTo({ top: strom.current.scrollHeight, behavior: rulleatferd() })}
                >
                  <IkonPil2 str={18} />
                </button>
              )}
              {/* Case (kurscase): case-linjen over skrivefeltet, med «Neste steg» etter første ferdige svar. */}
              {kc && sak.svar && sak.visning && (
                <Caselinje
                  kurscase={kc}
                  svar={sak.svar}
                  visning={sak.visning}
                  modulNr={sak.modulNr}
                  oktId={okt?.id ?? id}
                  klar={harFerdigSvar(okt, arbeider)}
                  arbeider={arbeider}
                  feltTekst={tekst}
                  settTekst={settTekst}
                  tekstfelt={tekstfelt}
                />
              )}
              <div className="samtale-bunn-indre">{komponist}</div>
            </div>
          </>
        )}

        <Slippsone synlig={!!dra} filnavn={dra?.filnavn ?? []} arbeidsmappe={arbeidsmappe} modell={modell} />
      </div>

      {kontekstApen && flytende && <div className={`kontekst-bakgrunn ${modus}`} onClick={() => visKontekst(false)} aria-hidden="true" />}
      {kontekstApen && (
        <div
          ref={kontekstRamme}
          className={`kontekst-ramme ${modus}`}
          tabIndex={-1}
          role={flytende ? "dialog" : undefined}
          aria-modal={flytende || undefined}
          aria-label="Kontekst"
        >
          <KontekstPanel
            status={status}
            modell={modell}
            styrkelinje={kontekstLinje({ styrke: styrkeNa, ultra: styrkeinfo?.ultra, ultraPa })}
            byttModell={() => {
              // Modellvelgeren tar fokus selv – ikke send det tilbake til Kontekst-knappen.
              if (flytende) visKontekst(false, false);
              window.dispatchEvent(new Event(MODELLVELGER_HENDELSE));
            }}
            arbeidsmappe={arbeidsmappe}
            prosjektId={prosjektIdNa}
            apneMappevelger={() => settVelgMappe(true)}
            filversjon={filversjon}
            ventendeStier={vedlegg.flatMap((v) => (v.sti ? [v.sti] : []))}
            leggVedFraMappe={leggVedFraMappe}
            visFil={(f) => visSti(f.sti)}
            alleFiler={alleFiler}
            vedleggISamtalen={vedleggISamtalen}
            grupper={grupper}
            avslatteVerktoy={avslatte}
            settAvslatteVerktoy={endreAvslatte}
            tilgang={tilgang}
            endreTilgang={(t) => (t === "full" ? window.dispatchEvent(new Event(TILGANG_HENDELSE)) : endreTilgang(t))}
            alltidTillatt={alltidTillatt}
            trekkTilbake={trekkTilbake}
            lukk={() => visKontekst(false)}
          />
        </div>
      )}

      {filerApen && id && (
        <Suspense fallback={null}>
          <FilerPanel
            key={id}
            oktId={id}
            arbeidsmappe={arbeidsmappe}
            foresporsel={foresporsel}
            mobilSti={smalt ? mobilSti : undefined}
            iSamtalen={iSamtalen}
            revisjon={revisjon}
            filversjon={filversjon}
            utvidet={utvidet}
            settUtvidet={settUtvidetMedRulling}
            settVises={settVises}
            lukk={lukkFiler}
            fokusTilbake={fokusTilbake}
            mobilVelg={mobilVelg}
          />
        </Suspense>
      )}

      {/* Står samtalen i standardmappen, starter velgeren i mappen brukeren sist valgte. */}
      {velgMappe && <MappeVelger start={arbeidsmappe} sist={arbeidsmappe === k.arbeidsmappe} lukk={() => settVelgMappe(false)} velg={byttMappe} />}
      {nedlastingsbro()?.onNedlastet && (
        <Suspense fallback={null}>
          <Nedlastingsmelding />
        </Suspense>
      )}
    </div>
    </FilvisningKontekst.Provider>
  );
}

/** Feil på én linje: rå JSON fra leverandøren kortes ned (hele teksten ligger i title). */
function kortFeil(melding: string): string {
  let tekst = melding.trim();
  const start = tekst.indexOf("{");
  if (start > 0) {
    const foran = tekst.slice(0, start).trim().replace(/:$/, "");
    try {
      const o = JSON.parse(tekst.slice(start)) as { error?: { message?: unknown } | string; message?: unknown };
      const m = typeof o.error === "string" ? o.error : o.error?.message ?? o.message;
      tekst = typeof m === "string" ? `${foran}: ${m.split(/(?<=\.)\s/)[0]}` : foran;
    } catch {
      tekst = foran;
    }
  }
  return tekst.length > 180 ? `${tekst.slice(0, 179)}…` : tekst;
}

/** Manglende eller ugyldig nøkkel / innlogging – «Prøv igjen» hjelper ikke da. */
function erNokkelfeil(melding: string): boolean {
  return /svarte med feil (401|403)\b/.test(melding) || /api[ _-]?key|x-api-key|unauthori[sz]ed|authentication[_ ]error|invalid[_ ]bearer/i.test(melding);
}

function nokkelTekst(m?: Modelloppsett): string {
  const navn = m ? LEVERANDORNAVN[m.type] ?? m.navn : "modellen";
  if (m?.type === "claude-code" || m?.type === "codex") return `Ikke logget inn (${navn}).`;
  return `Nøkkelen til ${navn} mangler eller er feil.`;
}

/** Første setning av svaret (teksten etter verktøybruken), uten Markdown-tegn – til skjermleserbeskjeden. */
function forsteSetning(deler: TurDel[]): string {
  const sisteVerktoy = deler.map((d) => d.type).lastIndexOf("steg");
  const etter = deler.slice(sisteVerktoy + 1).filter((d) => d.type === "tekst");
  const tekst = (etter.length ? etter : deler)
    .flatMap((d) => (d.type === "tekst" ? [d.tekst] : []))
    .join(" ")
    .replace(/[#*_`>|]+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const setning = /^.+?[.!?](?=\s|$)/.exec(tekst)?.[0] ?? tekst;
  return setning.length > 160 ? `${setning.slice(0, 159)}…` : setning;
}

/** Feil med kode: kort med én knapp. Ellers én rød linje. */
function Feilvisning({ feil, provIgjen, byttMappe, modell, abonnement }: { byttMappe: () => void; feil: Visfeil; provIgjen?: () => void; modell?: Modelloppsett; abonnement: boolean }) {
  if (feil.kode === "stoppet") return <StoppetLinje provIgjen={provIgjen} />;
  if (feil.kode) return <Feilkort feil={feil} kode={feil.kode} provIgjen={provIgjen} byttMappe={byttMappe} abonnement={abonnement} />;
  return <FeilLinje feil={feil.melding} provIgjen={feil.melding === SKJERMET_NYTT_FORSOK ? undefined : provIgjen} modell={modell} />;
}

/**
 * Turen ble stoppet før noe ble skrevet. Serveren lagrer det som feilen «stoppet», så linjen står også når
 * samtalen åpnes igjen. Den vises som den rolige linjen «Stoppet» med «Prøv igjen», ikke som et rødt kort.
 */
function StoppetLinje({ provIgjen }: { provIgjen?: () => void }) {
  return (
    <div className="logg-system samtale-stoppet" role="note">
      <span>{STOPPET}</span>
      {provIgjen && (
        <button type="button" className="knapp lenke liten" onClick={provIgjen}>
          Prøv igjen
        </button>
      )}
    </div>
  );
}

/**
 * Kortet for feil som kan rettes: tynn rød venstrekant, meldingen og én knapp. «Koble til» installerer
 * agenten om nødvendig og logger inn i leverandørens egen flyt. Når agenten er klar, sender «Prøv igjen» meldingen på nytt.
 */
function Feilkort({ feil, kode, provIgjen, byttMappe, abonnement }: { byttMappe: () => void; feil: Visfeil; kode: Turfeilkode; provIgjen?: () => void; abonnement: boolean }) {
  // Når `abonnement` er av, kan Claude Code og Codex ikke kobles til (en lagret feil fra før). Da peker kortet
  // på KI-modeller, som for «abonnement-av», og /api/agenter kalles ikke.
  const k = kode !== "abonnement-av" && FEILKORT[kode].handling === "koble-til" && feil.agent && !abonnement ? FEILKORT["abonnement-av"] : FEILKORT[kode];
  return (
    <div className="sa-feilkort" role="alert">
      <p className="sa-feilkort-tekst" title={feil.melding}>
        {/* Meldingen om abonnement sier hva som virker i stedet, så den vises hel. */}
        {kode === "abonnement-av" ? feil.melding : kortFeil(feil.melding)}
      </p>
      {k.handling === "bytt-mappe" ? (
        <div className="sa-feilkort-handling">
          <button type="button" className="knapp liten primar" onClick={byttMappe}>{k.knapp}</button>
          {provIgjen && <button type="button" className="knapp liten" onClick={provIgjen}>Prøv igjen</button>}
        </div>
      ) : k.handling === "koble-til" && feil.agent ? (
        <KobleTil agent={feil.agent} knapp={k.knapp} provIgjen={provIgjen} abonnement={abonnement} />
      ) : k.handling === "prov-igjen" ? (
        provIgjen && (
          <div className="sa-feilkort-handling">
            <button type="button" className="knapp liten primar" onClick={provIgjen}>
              {k.knapp}
            </button>
          </div>
        )
      ) : (
        <div className="sa-feilkort-handling">
          <a className="knapp liten primar" href={k.handling === "modeller" ? "#/innstillinger/modeller" : "#/innstillinger/kontoer"}>
            {k.knapp}
          </a>
        </div>
      )}
    </div>
  );
}

/** «Koble til» i feilkortet: én knapp som installerer og logger inn, med fremdrift og innloggingslenken i kortet. */
function KobleTil({ agent, knapp, provIgjen, abonnement }: { agent: AgentId; knapp: string; provIgjen?: () => void; abonnement: boolean }) {
  const o = useAgentoppsett(agent, { aktiv: abonnement });
  const a = o.agent;
  if (a?.tilstand === "klar") {
    return (
      <div className="sa-feilkort-handling">
        <span className="sa-feilkort-ok">{a.navn} er klar.</span>
        {provIgjen && (
          <button type="button" className="knapp liten primar" onClick={provIgjen} autoFocus>
            Prøv igjen
          </button>
        )}
      </div>
    );
  }
  if (a?.tilstand === "installerer") {
    const p = prosent(a.fremdrift);
    return (
      <div className="sa-feilkort-handling" aria-live="polite">
        <Fremdrift andel={(p ?? 0) / 100} nordlys etikett={`Installerer ${a.navn}`} />
        <span className="tall" title={a.fremdrift?.tekst}>{p === null ? "…" : `${p} %`}</span>
        <button type="button" className="knapp tekst liten" onClick={o.avbryt}>
          Avbryt
        </button>
      </div>
    );
  }
  if (a?.tilstand === "logger-inn") {
    return (
      <div className="sa-feilkort-handling" aria-live="polite">
        <span>{INNLOGGINGSTEKST.fullfor}</span>
        {a.innloggingsside && (
          <a className="knapp liten primar" href={a.innloggingsside.url} target="_blank" rel="noreferrer">
            {INNLOGGINGSTEKST.apne}
          </a>
        )}
        <button type="button" className="knapp tekst liten" onClick={o.avbryt}>
          Avbryt
        </button>
      </div>
    );
  }
  const handling = a?.handling === "installer" || a?.handling === "logg-inn" || a?.handling === "oppdater" ? a.handling : undefined;
  return (
    <div className="sa-feilkort-handling">
      <button type="button" className="knapp liten primar" disabled={o.arbeider} onClick={() => void (a ? o.kjor(handling) : o.oppdater(true))}>
        {o.arbeider ? <span className="spinner" aria-label="Arbeider" /> : knapp}
      </button>
      {a?.tilstand === "trenger-tilsyn" || a?.tilstand === "ukjent" ? (
        <a className="knapp lenke liten" href="#/innstillinger/kontoer">
          Åpne Kontoer
        </a>
      ) : null}
      {o.feil && <span className="sa-feilkort-feil">{o.feil}</span>}
    </div>
  );
}

function FeilLinje({ feil, provIgjen, modell }: { feil: string; provIgjen?: () => void; modell?: Modelloppsett }) {
  const nokkel = erNokkelfeil(feil);
  return (
    <div className="samtale-feil" role="alert">
      <span title={feil}>{nokkel ? nokkelTekst(modell) : kortFeil(feil)}</span>
      {nokkel ? (
        <a className="knapp lenke liten" href="#/innstillinger/kontoer">
          Kontoer
        </a>
      ) : (
        provIgjen && (
          <button type="button" className="knapp lenke liten" onClick={provIgjen}>
            Prøv igjen
          </button>
        )
      )}
    </div>
  );
}

/* =====================================================================
   Hode: tittel, sted, Kontekst og ⋯-meny
   ===================================================================== */
function Samtalehode({ okt, sted, kontekstknapp, nav, endreOkt, prosjekter, apneMappevelger }: {
  okt: Okt | null;
  sted: ReactNode;
  kontekstknapp: ReactNode;
  nav: Navigasjon;
  endreOkt: (endring: Record<string, unknown>) => Promise<void>;
  prosjekter: Prosjekt[] | null;
  apneMappevelger: () => void;
}) {
  const [meny, settMeny] = useState<null | "hoved" | "prosjekt">(null);
  const [nyttNavn, settNyttNavn] = useState<string | null>(null);
  const [slett, settSlett] = useState(false);
  const knapp = useRef<HTMLButtonElement>(null);
  const ramme = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);

  const lukk = useCallback((tilbake = true) => {
    settMeny(null);
    if (tilbake) requestAnimationFrame(() => knapp.current?.focus());
  }, []);

  // Klikk utenfor lukker menyen.
  useEffect(() => {
    if (!meny) return;
    const klikk = (e: MouseEvent) => {
      if (ramme.current && !ramme.current.contains(e.target as Node)) lukk(false);
    };
    document.addEventListener("mousedown", klikk);
    return () => document.removeEventListener("mousedown", klikk);
  }, [meny, lukk]);

  // Fokus på første punkt når menyen (eller undermenyen) åpnes.
  useEffect(() => {
    if (meny) requestAnimationFrame(() => liste.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus());
  }, [meny]);

  const tast = (e: TastHendelse<HTMLDivElement>) => {
    const punkter = Array.from(liste.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []);
    const i = punkter.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const neste = e.key === "ArrowDown" ? (i + 1) % punkter.length : (i - 1 + punkter.length) % punkter.length;
      punkter[neste]?.focus();
    } else if ((e.key === "Home" || e.key === "End") && meny) {
      e.preventDefault();
      punkter[e.key === "Home" ? 0 : punkter.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (meny === "prosjekt") settMeny("hoved");
      else lukk();
    } else if (e.key === "Tab") lukk(false);
  };

  // Enter, Esc og blur kan alle avslutte redigeringen – bare den første teller.
  const redigerer = useRef(false);
  const startRedigering = (tittel: string) => {
    redigerer.current = true;
    settNyttNavn(tittel);
  };
  /** `fokus`: Enter/Esc – fokus tilbake til ⋯ (ved blur har brukeren selv flyttet det). */
  const avsluttRedigering = async (lagre: boolean, fokus = false) => {
    if (!redigerer.current) return;
    redigerer.current = false;
    const navn = nyttNavn?.trim();
    settNyttNavn(null);
    if (fokus) requestAnimationFrame(() => knapp.current?.focus());
    if (lagre && okt && navn && navn !== okt.tittel) await endreOkt({ tittel: navn });
  };
  /** Lukk menyen og åpne en dialog: fokus på ⋯ først, så dialogen kan gi det tilbake dit. */
  const tilDialog = (apne: () => void) => {
    knapp.current?.focus();
    lukk(false);
    apne();
  };

  const flytt = async (p: Prosjekt | null) => {
    lukk();
    if (!okt || (p?.id ?? null) === (okt.prosjektId ?? null)) return;
    await endreOkt({ prosjektId: p ? p.id : null });
  };

  const slettSamtale = async () => {
    if (!okt) return;
    settSlett(false);
    await api.slett(`/okter/${okt.id}`).then(() => beskjedutkast(okt.id).tom()).catch(() => {});
    lokaleSystemlinjer.delete(okt.id);
    nav.oppdaterOkter();
    nav.ga(okt.prosjektId ? { side: "prosjekt", id: okt.prosjektId } : { side: "samtale" });
  };

  return (
    <header className="samtale-hode">
      <div className="samtale-tittel">
        {nyttNavn !== null ? (
          <input
            className="samtale-navnefelt"
            value={nyttNavn}
            aria-label="Navn på samtalen"
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => settNyttNavn(e.target.value)}
            onBlur={() => void avsluttRedigering(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void avsluttRedigering(true, true);
              } else if (e.key === "Escape") {
                e.preventDefault();
                void avsluttRedigering(false, true);
              }
            }}
            maxLength={120}
          />
        ) : (
          <h1 title={okt?.tittel}>{okt?.tittel ?? ""}</h1>
        )}
        {okt && sted}
      </div>
      <div className="samtale-hode-knapper">
        {kontekstknapp}
        {okt && (
          <div className="samtale-meny-ramme" ref={ramme} onKeyDown={tast}>
            <button
              ref={knapp}
              type="button"
              className={`knapp tekst ikonknapp liten${meny ? " aktiv" : ""}`}
              aria-label="Mer"
              title="Mer"
              aria-haspopup="menu"
              aria-expanded={!!meny}
              onClick={() => (meny ? lukk(false) : settMeny("hoved"))}
            >
              <IkonPrikker />
            </button>
            {meny && (
              <div className="popover samtale-meny" role="menu" ref={liste} aria-label={meny === "prosjekt" ? "Flytt til prosjekt" : "Samtale"}>
                {meny === "hoved" ? (
                  <>
                    <button type="button" role="menuitem" onClick={() => { lukk(false); startRedigering(okt.tittel); }}>
                      <IkonBlyant /> Gi nytt navn
                    </button>
                    <button type="button" role="menuitem" onClick={() => tilDialog(apneMappevelger)}>
                      <IkonMappe str={16} /> Bytt mappe
                    </button>
                    <button type="button" role="menuitem" aria-haspopup="menu" onClick={() => { nav.oppdaterProsjekter(); settMeny("prosjekt"); }}>
                      <IkonFlytt /> Flytt til prosjekt <IkonHoyre str={14} className="ikon samtale-meny-pil" />
                    </button>
                    <div className="samtale-meny-skille" role="separator" />
                    <button type="button" role="menuitem" onClick={() => tilDialog(() => settSlett(true))}>
                      <IkonSlett str={16} /> Slett
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" role="menuitem" className="samtale-meny-tilbake" onClick={() => settMeny("hoved")}>
                      <IkonVenstre str={16} /> Flytt til prosjekt
                    </button>
                    <div className="samtale-meny-skille" role="separator" />
                    {prosjekter === null && <div className="samtale-meny-tom"><span className="spinner" aria-label="Henter" /></div>}
                    {prosjekter?.length === 0 && (
                      <a role="menuitem" className="samtale-meny-lenke" href="#/prosjekt/ny">
                        Nytt prosjekt
                      </a>
                    )}
                    {prosjekter?.map((p) => (
                      <button key={p.id} type="button" role="menuitem" aria-current={p.id === okt.prosjektId || undefined} onClick={() => void flytt(p)} title={p.mappe}>
                        <IkonMappe str={16} /> <span className="samtale-meny-tekst">{p.navn}</span>
                        {p.id === okt.prosjektId && <IkonHake str={15} className="ikon samtale-meny-pil" />}
                      </button>
                    ))}
                    {okt.prosjektId && (
                      <>
                        <div className="samtale-meny-skille" role="separator" />
                        <button type="button" role="menuitem" onClick={() => void flytt(null)}>
                          <span className="samtale-meny-luft" /> Ingen prosjekt
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {slett && okt && (
        <Modal
          tittel="Slette samtalen?"
          lukk={() => settSlett(false)}
          bredde={420}
          fot={
            <>
              <button type="button" className="knapp" onClick={() => settSlett(false)} autoFocus>
                Avbryt
              </button>
              <button type="button" className="knapp fare" onClick={() => void slettSamtale()}>
                Slett
              </button>
            </>
          }
        >
          <p className="samtale-slett-navn">{okt.tittel}</p>
          <p className="samtale-slett-info">
            Samtalen slettes fra Leiv, sammen med det Claude Code og Codex har lagret om den på maskinen. Filer agenten har
            laget eller endret, blir liggende. Det samme gjelder forhåndsvisninger og nedlastinger fra nettleseren. Se Trygghet
            og personvern.
          </p>
        </Modal>
      )}
    </header>
  );
}
