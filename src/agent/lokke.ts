/**
 * Agentløkken. For API-modeller og lokale modeller driver Leiv løkken selv:
 * modell → verktøykall → godkjenning → resultat → modell … til oppgaven er løst.
 * For Claude Code og Codex delegeres løkken til agenten, mens Leiv
 * oversetter hendelsene og lagrer samtalen.
 *
 * Verktøy fra koblinger (e-post, kalender, nettleser, MCP-servere) legges til verktøylisten og godkjennes etter
 * reglene i src/koblinger/index.ts. I planlagte kjøringer er ingen bruker til stede: Leiv svarer selv på alle
 * godkjenninger etter oppgavens tillatelser («les», «skriv» eller «full»).
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { maVelgeVedleggPaNytt, SKJERMET_NYTT_FORSOK, VELG_VEDLEGG_PA_NYTT } from "../vedleggsmappe.js";
import { lesKonfig, finnModell, MODELL_FINNES_IKKE, sikreArbeidsmappe } from "../konfig.js";
import { borealisStatus, sprakvask, vaskefeil } from "../borealis.js";
import { lagLeverandor, utenVerktoyIKatalogen, type McpMiljo } from "../leverandorer/index.js";
import { styrkeinfoFor, tilbyderFor } from "../modellkatalog.js";
import { valgtStyrke, veiFor } from "../styrke.js";
import { lagreOkt, lagTittel, type Okt } from "../okter.js";
import { byggSystemprompt, MCP_MINNETILLEGG, MCP_TILLEGG, type Minneregler } from "./systemprompt.js";
import { ALLTID_IKKE_LAGRET, MINNEVERKTOY, VERKTOYGRUPPER, aktiveVerktoy, alltidNokkelFor, alltidRisikoFor, endrerFiler, endringssti, erAlltidTillatt, innholdForOverskriving, lagringsnokkel, snarveiTil, type Verktoykontekst, utforVerktoy } from "./verktoy.js";
import {
  erTryggtSteg,
  fjernetTekst,
  harInnholdUtenfra,
  lagUtdrag,
  lesMinne,
  nyMinnetilstand,
  utforGlem,
  utforHusk,
  type Minnetilstand,
  type Omfang,
} from "../minne.js";
import { byggKontekst, utenBlokktagger } from "../kontekst.js";
import { hentProsjekt } from "../prosjekter.js";
import {
  hentKoblingsverktoy,
  koblingsinnholdForPersonvern,
  koblingstekst,
  nettlesertilstand,
  kortvalgFor,
  listKoblinger,
  mcpTilkoblinger,
  opprinnelseINettleser,
  utforKoblingsverktoy,
  vurderGodkjenning,
  vurderPlanlagtInnebygd,
  type Koblingsoversikt,
  type Kortvalg,
} from "../koblinger/index.js";
import { LEIVS_NETTLESER, nettleserradForsteGang } from "../koblinger/leivs-nettleser.js";
import type { KoblingVerktoy } from "../koblinger/typer.js";
import { feilhendelse, Turfeil, type Blokk, type Hendelse, type Melding } from "./typer.js";
import { taStillbilde, turfiler, type Stillbilde } from "../filvisning/turfiler.js";
import { VASKER_NA, harVasket, ikkeVasket, norskeDokumenter, vaskepaminnelse } from "./vaskekontroll.js";
import { PERSONVERNKORT, lagPersonvernvakt, sjekkKoblingsresultat, sjekkResultat, skymottaker, vedleggsdeler } from "./personvern.js";
import { meldingSkjult, sladdHemmeligheter, vedleggSkjult } from "./hemmeligheter.js";
import type { Turtillegg } from "./turtillegg.js";
import { pythonlinjeForTur } from "../python/finn.js";
import {
  agentokt,
  erLokalModell,
  forModellen,
  kanKortes,
  kontekstFor,
  maksTegnFor,
  navnFraKonfig,
  ollamaUtenVerktoy,
  personvernVedBytte,
  samtalereferat,
  svarFraAgent,
  tilpassHistorikk,
  usetteMeldinger,
} from "./modellbytte.js";

const MAKS_RUNDER = 50;
/** Påminnelser om språkvask per tur før brukeren får beskjed om at dokumentene ikke er vasket (se vaskekontroll.ts). */
const MAKS_VASKEPAMINNELSER = 2;

/** Resultatet for verktøykall som ikke ble kjørt fordi turen ble stoppet. Hvert kall må ha et svar i historikken. */
export const AVBRUTT_KALL = "Avbrutt av brukeren før verktøyet ble kjørt.";

/** Sendes (uten å lagres) når modellen svarer tomt rett etter verktøyresultater, slik Anthropic anbefaler. */
const FORTSETT: Melding = { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Fortsett." }], tid: "" };

/** true hvis svaret verken har tekst eller verktøykall. */
function tomtSvar(blokker: Blokk[]): boolean {
  return !blokker.some((b) => b.type === "verktoykall" || (b.type === "tekst" && b.tekst.trim()));
}

/** Høyst så mange tegn fra et stoppet svar gjentas for Claude Code og Codex i neste melding (se `stoppetSvarMerknad`). */
const MAKS_STOPPET_TEKST = 4000;

/** Teksten i et svar (bare tekstblokkene). */
const svartekst = (m: Melding) =>
  m.blokker
    .filter((b): b is Extract<Blokk, { type: "tekst" }> => b.type === "tekst")
    .map((b) => b.tekst)
    .join("\n\n")
    .trim();

/**
 * Claude Code lagrer ikke et svar som stoppes midt i (økten den fortsetter med `--resume`, har bare brukermeldingen). Neste
 * melding får derfor en kort merknad med det agenten rakk å skrive, så «fortsett» har noe å bygge på.
 */
export function stoppetSvarMerknad(forrige: Melding | undefined): string {
  if (!forrige?.avbrutt || forrige.rolle !== "assistent") return "";
  const tekst = svartekst(forrige);
  if (!tekst) return "";
  // Svarteksten kan sitere filer og nettsider. Den skal ikke kunne lukke merknaden eller se ut som Leivs egne merker.
  const kappet = utenBlokktagger(tekst.length > MAKS_STOPPET_TEKST ? `…${tekst.slice(-MAKS_STOPPET_TEKST)}` : tekst);
  return `<leiv-merknad>\nBrukeren stoppet forrige svar før det var ferdig. Dette hadde du skrevet da:\n\n${kappet}\n</leiv-merknad>\n\n`;
}

/** Fingeravtrykk av instruksene til en ekstern agent (se `Okt.eksterneInstruks`). */
const fingeravtrykk = (tekst: string) => crypto.createHash("sha256").update(tekst).digest("hex").slice(0, 16);

/** Brukerens svar på en godkjenning: true (tillat én gang), false (avslå) eller «alltid» (tillat alltid i denne samtalen). */
export type Godkjenningssvar = boolean | "alltid";

export interface Godkjenningsbank {
  /**
   * Venter på brukerens svar. Svarer brukeren «alltid», legger agentløkken selv `alltidNokkel` til i økten den jobber i
   * (vanligvis verktøynavnet, `domene:<vert>` for nettsteder; tom tekst betyr at det aldri lagres, og svaret gjelder én gang).
   */
  vent(id: string, alltidNokkel: string, signal: AbortSignal): Promise<Godkjenningssvar>;
}

/** Valg for en planlagt kjøring (ingen bruker til stede). */
export interface Planlagtvalg {
  tillatelser: "les" | "skriv" | "full";
  /** Koblingene oppgaven får bruke. Udefinert betyr alle aktive. */
  koblinger?: string[];
  /** Oppgavens navn (til systemprompten). */
  navn?: string;
  /** Brukeren har slått på at oppgaven kan klikke og fylle ut på nettsider (standard av, se `vurderGodkjenning`). */
  nettleserhandlinger?: boolean;
}

export interface Turvalg {
  okt: Okt;
  tekst: string;
  innlimt?: boolean;
  modellId?: string;
  /** Relative stier til filer brukeren har lagt ved (opplastet eller nevnt med @). */
  vedlegg?: string[];
  /** Ferdighet brukeren har valgt med /. */
  ferdighet?: string;
  emit: (h: Hendelse) => void;
  signal: AbortSignal;
  godkjenninger: Godkjenningsbank;
  mcpMiljo: McpMiljo;
  /** Satt når turen er en planlagt oppgave. Godkjenninger besvares da automatisk etter tillatelsene. */
  planlagt?: Planlagtvalg;
  /**
   * «Prøv igjen» i grensesnittet: står siste brukermelding uten svar (turen feilet), erstattes den av denne i stedet for
   * at meldingen lagres to ganger. Uten flagget gjøres det samme når teksten er lik.
   */
  provIgjen?: boolean;
  /** Tiden til meldingen brukeren valgte. Eldre klienter sender bare teksten. */
  opprinneligTid?: string;
  /**
   * Tilstanden for minnet i turen (src/minne.ts). Server.ts deler den med `/api/intern/minne`, så `husk` fra Claude Code og
   * Codex vurderes likt med Leivs egen løkke. Uten feltet lages en ny.
   */
  minnetilstand?: Minnetilstand;
  tillegg?: Turtillegg;
}

/**
 * Én tur. Feiler turen, lagres feilen i økten (`okt.feil`), så den vises med «Prøv igjen» når samtalen åpnes igjen.
 * Feilen fjernes når neste tur starter.
 *
 * En stoppet tur lagrer det agenten rakk å skrive, merket `avbrutt`. Ble den stoppet før noe slikt ble
 * lagret, lagres i stedet `{ melding: "Stoppet.", kode: "stoppet" }`, så samtalen viser «Stoppet» med «Prøv igjen» også
 * etter ny innlasting. Ikke i planlagte kjøringer: der står grunnen på kjøringen.
 */
export async function kjorTur(valg: Turvalg): Promise<void> {
  const { okt, signal } = valg;
  if (valg.provIgjen) {
    const melding = okt.meldinger[sisteBrukermelding(okt.meldinger)];
    if (melding?.underveis) throw new Error("Denne oppgaven fikk flere beskjeder underveis. Send en ny melding for å fortsette samtalen.");
    if (!melding || (valg.opprinneligTid !== undefined ? valg.opprinneligTid !== melding.tid : brukertekst(melding).trim() !== valg.tekst.trim())) {
      throw new Error("Samtalen har endret seg. Åpne den på nytt før du prøver igjen.");
    }
    const konfig = lesKonfig();
    const til = finnModell(konfig, valg.modellId || okt.modellId || konfig.standardModell);
    if (!til) throw new Error(MODELL_FINNES_IKKE);
    // Modellvalget kan komme sammen med meldingen, før grensesnittets eget kall om modellbytte.
    const grense = { ...okt };
    if (okt.modellId !== til.id) personvernVedBytte(grense, okt.modellId ? finnModell(konfig, okt.modellId) : undefined, til);
    if (!erLokalModell(til) && grense.lokalTil && (!melding.tid || melding.tid <= grense.lokalTil)) throw new Error(SKJERMET_NYTT_FORSOK);
    if (maVelgeVedleggPaNytt(melding, okt)) throw new Error(VELG_VEDLEGG_PA_NYTT);
    valg = {
      ...valg, modellId: til.id, opprinneligTid: melding.tid, tekst: brukertekst(melding),
      innlimt: melding.innlimt, vedlegg: melding.vedlegg?.map((v) => v.sti), ferdighet: melding.ferdighet,
    };
  }
  const forrigeFeil = okt.feil;
  delete okt.feil;
  // Filene i arbeidsmappen før turen, så «Filer» under svaret kan vise det turen laget eller endret.
  const turStart = Date.now();
  const mappe = okt.arbeidsmappe;
  const meldingerFor = new Set(okt.meldinger);
  const for_ = await taStillbilde(mappe).catch(() => null);
  try {
    await kjorTurIndre(valg, Boolean(forrigeFeil), { for_, turStart });
  } catch (e) {
    if (!signal.aborted) {
      const h = feilhendelse(e);
      okt.feil = {
        melding: h.melding,
        ...(h.kode ? { kode: h.kode } : {}),
        ...(h.agent ? { agent: h.agent } : {}),
        ...(h.tilbyder ? { tilbyder: h.tilbyder } : {}),
        ...(okt.modellId ? { modellId: okt.modellId } : {}),
        tid: new Date().toISOString(),
      };
      lagreOkt(okt);
    }
    throw e;
  } finally {
    if (signal.aborted && !valg.planlagt && !svarITuren(okt.meldinger)) {
      okt.feil = { melding: "Stoppet.", kode: "stoppet", ...(okt.modellId ? { modellId: okt.modellId } : {}), tid: new Date().toISOString() };
      lagreOkt(okt);
    }
    if (for_) await meldTurfiler(okt, mappe, for_, turStart, meldingerFor, valg.emit);
  }
}

/** Svar fra språkvasken (autoVask). Filene i turen lagres ikke på dem, men på svaret de er en vasket utgave av. */
const vaskedeSvar = new WeakSet<Melding>();

/**
 * Sammenligner arbeidsmappen med stillbildet fra før turen. Filene som er nye eller endret, lagres på det siste svaret i
 * turen som ikke er en språkvasket utgave, og sendes som hendelsen `filer` (før `ferdig` eller `feil`, som server.ts
 * sender etter at kjorTur er ferdig). Ingen filer: ingen hendelse. Kaster aldri.
 */
async function meldTurfiler(okt: Okt, mappe: string, for_: Stillbilde, turStart: number, meldingerFor: Set<Melding>, emit: (h: Hendelse) => void): Promise<void> {
  try {
    const etter = await taStillbilde(mappe);
    const { filer, flere } = turfiler(for_, etter, turStart);
    if (!filer.length) return;
    const svar = okt.meldinger.filter((m) => !meldingerFor.has(m) && m.rolle === "assistent" && !vaskedeSvar.has(m)).at(-1);
    if (svar) {
      svar.filer = filer;
      lagreOkt(okt);
    }
    emit({ type: "filer", filer, ...(flere ? { flere } : {}) });
  } catch {}
}

/** Indeksen til den siste meldingen brukeren skrev (ikke verktøyresultater), eller -1. */
function sisteBrukermelding(meldinger: Melding[]): number {
  for (let i = meldinger.length - 1; i >= 0; i--) {
    const m = meldinger[i]!;
    if (m.rolle === "bruker" && m.blokker.some((b) => b.type === "tekst") && m.blokker.every((b) => b.type === "tekst" || b.type === "kontekst")) return i;
  }
  return -1;
}

/** true når siste tur har lagret tekst fra agenten, eller et svar merket `avbrutt` (det viser «Stoppet» selv). */
function svarITuren(meldinger: Melding[]): boolean {
  return meldinger
    .slice(sisteBrukermelding(meldinger) + 1)
    .some((m) => m.rolle === "assistent" && (m.avbrutt || m.blokker.some((b) => b.type === "tekst" && b.tekst.trim())));
}

/**
 * Bytter teksten i `husk`-kall som inneholder en hemmelighet eller et fødselsnummer, så den verken lagres i samtalen eller
 * sendes til modellen igjen. Gjelder også leverandørens råformat (`raa`). Gir den opprinnelige inputen per kall, så
 * kontrollen i `utforHusk` avviser kallet med riktig grunn.
 */
function vaskMinnekall(melding: Melding): Map<string, Record<string, unknown>> {
  const opprinnelig = new Map<string, Record<string, unknown>>();
  for (const b of melding.blokker) {
    if (b.type !== "verktoykall" || b.navn.replace(/^mcp__leiv__/, "") !== "husk") continue;
    const fra = typeof b.input?.tekst === "string" ? b.input.tekst : "";
    const til = fjernetTekst(fra);
    if (!til) continue;
    opprinnelig.set(b.id, b.input);
    b.input = { ...b.input, tekst: til };
    if (melding.raa) melding.raa = { ...melding.raa, innhold: byttOveralt(melding.raa.innhold, fra, til) };
  }
  return opprinnelig;
}

/** Bytter `fra` med `til` i alle tekster i en verdi, også JSON-escapet (argumenter som tekst). */
function byttOveralt(verdi: unknown, fra: string, til: string): unknown {
  if (!fra) return verdi;
  const escFra = JSON.stringify(fra).slice(1, -1);
  const escTil = JSON.stringify(til).slice(1, -1);
  if (typeof verdi === "string") return verdi.split(fra).join(til).split(escFra).join(escTil);
  if (Array.isArray(verdi)) return verdi.map((v) => byttOveralt(v, fra, til));
  if (verdi && typeof verdi === "object") return Object.fromEntries(Object.entries(verdi).map(([k, v]) => [k, byttOveralt(v, fra, til)]));
  return verdi;
}

/** Teksten i en brukermelding (uten konteksten fra vedlegg og ferdigheter). */
const brukertekst = (m: Melding) =>
  m.blokker
    .filter((b): b is Extract<Blokk, { type: "tekst" }> => b.type === "tekst")
    .map((b) => b.tekst)
    .join("\n");

/** `forrigeFeilet`: forrige tur i økten endte med en feil (eller ble stoppet før noe ble skrevet), se `okt.feil`. */
/** `tur`: arbeidsmappen før turen (se `kjorTur`), så vaskekontrollen ser hvilke dokumenter turen laget eller endret. */
async function kjorTurIndre(inn: Turvalg, forrigeFeilet: boolean, tur?: { for_: Stillbilde | null; turStart: number }): Promise<void> {
  // Nøkler og passord i meldingen skjules før den lagres og sendes (src/agent/hemmeligheter.ts), for alle modeller.
  // Samtalen lagrer bare teksten med markøren, og brukeren får en kort beskjed om hva som ble skjult.
  const sladdet = sladdHemmeligheter(inn.tekst);
  // Minnet (src/minne.ts): hvert steg som ikke er trygt, betyr at modellen har sett innhold utenfra, også steg fra Claude Code
  // og Codex. Et `husk`-kall med en hemmelighet eller et fødselsnummer vises ikke med teksten i grensesnittet.
  const minnetilstand = inn.minnetilstand ?? nyMinnetilstand();
  const emitMedMinne = (h: Hendelse) => {
    if (h.type === "verktoy_start") {
      if (!erTryggtSteg(h.navn)) minnetilstand.utenfra = true;
      const fjernet = h.navn.replace(/^mcp__leiv__/, "") === "husk" ? fjernetTekst(h.input?.tekst) : undefined;
      if (fjernet) h = { ...h, input: { ...h.input, tekst: fjernet } };
    }
    inn.emit(h);
  };
  const valg: Turvalg = { ...inn, tekst: sladdet.tekst, emit: emitMedMinne };
  const { okt, emit, signal, planlagt } = valg;
  if (sladdet.funn.length) emit({ type: "status", tekst: meldingSkjult(sladdet.funn) });
  const konfig = lesKonfig();
  const modellId = valg.modellId || okt.modellId || konfig.standardModell;
  const modell = finnModell(konfig, modellId);
  if (!modell && modellId) throw new Error(MODELL_FINNES_IKKE);
  if (!modell) throw new Error("Ingen modell er satt opp ennå. Gå til Innstillinger → KI-modeller og koble til en modell.");
  // Turen jobber i mappen den startet i. Bytter brukeren mappe underveis (PATCH på økten), gjelder det neste melding.
  const arbeidsmappe = okt.arbeidsmappe;
  if (valg.provIgjen && valg.vedlegg?.length && maVelgeVedleggPaNytt(okt.meldinger[sisteBrukermelding(okt.meldinger)], okt)) {
    throw new Error(VELG_VEDLEGG_PA_NYTT);
  }
  // Standardmappen ~/Leiv lages på nytt hvis den mangler (andre mapper lages ikke, se `sikreArbeidsmappe`).
  sikreArbeidsmappe(arbeidsmappe);
  if (!fs.existsSync(arbeidsmappe)) throw new Error(`Arbeidsmappen ${arbeidsmappe} finnes ikke lenger. Velg en ny arbeidsmappe.`);
  // Byttes modellen med selve meldingen (ikke i modellvelgeren først), gjelder det samme personvernet: fra lokal til sky
  // blir samtalen så langt på maskinen (se `personvernVedBytte`). Ultracode og Ultra slås av, som i PATCH-ruten:
  // ellers kjører en ny modell Ultracode når meldingen kommer før PATCH-en fra modellvelgeren.
  if (okt.modellId !== modell.id) {
    personvernVedBytte(okt, okt.modellId ? finnModell(konfig, okt.modellId) : undefined, modell);
    if (okt.modellId) delete okt.ultra;
  }
  okt.modellId = modell.id;
  if (valg.provIgjen && !erLokalModell(modell) && okt.lokalTil && (!valg.opprinneligTid || valg.opprinneligTid <= okt.lokalTil)) {
    throw new Error(SKJERMET_NYTT_FORSOK);
  }

  const borealis = await borealisStatus();
  // Styrken for turen: samtalens valg, ellers modellens standard, klippet til nivåene modellen
  // har. Ultracode og Ultra bare i samtaler (aldri i planlagte oppgaver), og bare for modeller som har det.
  const vei = veiFor(modell.type, tilbyderFor(modell));
  const onsket = okt.styrke ?? modell.styrke;
  // Ollama spørres (/api/show) bare når brukeren har valgt en styrke: uten valg sendes ingenting dit uansett.
  const info = vei && (onsket || vei !== "ollama") ? await styrkeinfoFor(modell, konfig, signal).catch(() => undefined) : undefined;
  const styrke = vei ? valgtStyrke({ okt: okt.styrke, modell: modell.styrke, info, vei }) : {};
  const ultra = okt.ultra === true && info?.ultra !== undefined && !planlagt;
  const leverandor = lagLeverandor(modell, konfig, valg.mcpMiljo, { planlagt: Boolean(planlagt), styrke: { ...styrke, ultra } });
  const avslatte = okt.avslatteVerktoy ?? [];
  const ekstern = leverandor.type === "ekstern";
  /**
   * Modellen kan ikke bruke verktøy (NB Borealis i katalogen, eller en lokal modell som har svart det før). Den får da ingen
   * verktøy fra første kall og den korte instruksen, se `kortSystemprompt`.
   */
  // Ollama sa i /api/show at modellen ikke har verktøy (spørres bare når historikken skal tilpasses, se `beOmSvar`).
  let ollamaUten: boolean | undefined;
  const utenVerktoy = () => leverandor.type === "modell" && (utenVerktoyIKatalogen(modell) || leverandor.utenVerktoy?.() === true || ollamaUten === true);

  // Koblinger: Leivs egen løkke henter verktøyene her (ikke for en modell uten verktøy). Claude Code og Codex får dem som
  // MCP-servere (se ekstern.ts).
  let oversikt: Koblingsoversikt[] = [];
  if (!ekstern && !utenVerktoy()) {
    const trengerTilkobling = listKoblinger().some(
      (k) => k.aktiv && (k.type === "mcp" || k.type === "nettleser") && !avslatte.includes(`kobling:${k.id}`) && !mcpTilkoblinger.status(k.id).tilkoblet,
    );
    if (trengerTilkobling) emit({ type: "status", tekst: "Kobler til koblingene dine …" });
    oversikt = await hentKoblingsverktoy({ planlagt: Boolean(planlagt), avslatteVerktoy: avslatte, koblinger: planlagt?.koblinger, signal });
    // Rådet om innlogging, én gang, når Leiv har lagt til nettleseren av seg selv (brukeren har ikke sett trinnene).
    if (!planlagt && oversikt.some((o) => o.kobling.katalogId === LEIVS_NETTLESER && o.verktoy?.length)) {
      const rad = nettleserradForsteGang();
      if (rad) emit({ type: "status", tekst: rad });
    }
  } else if (ekstern) {
    // Codex kan ikke bruke nettleseren (det kan ikke be om godkjenning underveis), se ekstern.ts.
    oversikt = listKoblinger()
      .filter((k) => k.aktiv && !avslatte.includes(`kobling:${k.id}`) && (!planlagt?.koblinger || planlagt.koblinger.includes(k.id)))
      .filter((k) => !(modell.type === "codex" && k.type === "nettleser"))
      .map((kobling) => ({ kobling, verktoy: [] }));
  }

  const prosjekt = okt.prosjektId ? hentProsjekt(okt.prosjektId) : undefined;
  const prosjekttillegg = prosjekt?.instruks
    ? `# Prosjekt: ${prosjekt.navn}\nBrukeren har gitt disse instruksene for alle samtaler i prosjektet. Følg dem:\n${prosjekt.instruks}`
    : undefined;
  // «Om meg» og minnet (src/minne.ts). Utdraget er fast gjennom samtalen. `husk` og `glem` bare i vanlige samtaler der brukeren
  // er til stede og ikke har slått av at Leiv husker nye ting. Gruppen «Om meg og minne» av: verken data, regler eller verktøy.
  const minnefil = lesMinne();
  const minnePa = !avslatte.includes("minne");
  const omfang: Omfang = planlagt ? "planlagt" : okt.kurscase ? "case" : "samtale";
  const lokalModell = !skymottaker(modell);
  const utdrag = lagUtdrag(okt, { fil: minnefil, lokal: lokalModell, omfang });
  const minneverktoy = minnePa && omfang === "samtale" && minnefil.laering !== "av";
  minnetilstand.verktoy = minneverktoy;
  minnetilstand.lokal = lokalModell;
  const minneregler: Minneregler | undefined = !minnePa ? undefined : omfang !== "samtale" ? "les" : minneverktoy ? "verktoy" : "uten-verktoy";
  const minnetillegg = minnePa && utdrag.tekst ? utdrag.tekst : undefined;
  const minnetilleggKort = minnePa && utdrag.kortTekst ? utdrag.kortTekst : undefined;
  // Claude Code og Codex: uten minneverktøy er gruppen av for dem (verktøyene nektes og listes ikke av Leivs MCP-server).
  const eksterneAvslatte = minneverktoy ? avslatte : [...new Set([...avslatte, "minne"])];
  const avslatteNavn = VERKTOYGRUPPER.filter((g) => avslatte.includes(g.id) && !g.fast).map((g) => g.navn);
  const avslattTillegg = avslatteNavn.length
    ? `# Slått av av brukeren\nBrukeren har slått av disse verktøyene i denne samtalen: ${avslatteNavn.join(", ")}. Ikke prøv å bruke dem. Si fra hvis oppgaven krever dem.`
    : undefined;
  const systemvalg = {
    konfig,
    arbeidsmappe,
    tilgang: okt.tilgang,
    leverandor: modell.type,
    lokal: erLokalModell(modell),
    borealisInstallert: borealis.installert,
    // Uten Leivs nettleser får modellen vite hvor brukeren slår den på. Ikke i planlagte oppgaver (ingen er til stede), for
    // Codex (kan ikke bruke nettleseren) eller for en modell uten verktøy.
    koblinger: koblingstekst(oversikt, { ekstern, nettleser: planlagt || modell.type === "codex" || utenVerktoy() ? undefined : nettlesertilstand(avslatte) }),
    // Oppdraget gjentas sist i instruksen for planlagte oppgaver (små lokale modeller holder seg da til det).
    planlagt: planlagt ? { navn: planlagt.navn, tillatelser: planlagt.tillatelser, oppdrag: valg.tekst } : undefined,
    minne: minneregler,
    // Mangler Python, eller mangler Python vanlige pakker, sier modellen fra til brukeren og hvor det installeres. Bare på
    // Mac (kommandoene kjører bare der), når modellen kan kjøre kommandoer, og ikke i planlagte oppgaver (ingen er til
    // stede). Codex får i stedet den fulle stien til Leivs Python når den er installert (se `pythonlinjeForTur`).
    python: pythonlinjeForTur({ planlagt: Boolean(planlagt), utenVerktoy: utenVerktoy(), avslatte, codex: modell.type === "codex" }),
  };
  // Tilleggene står før «# Oppdraget» i en planlagt oppgave, så oppdraget alltid står sist.
  // «Om brukeren» står etter prosjektinstruksen og før MCP-tillegget, merket som data (se `omBrukeren` i src/minne.ts).
  const system = byggSystemprompt({
    ...systemvalg,
    tillegg: [prosjekttillegg, avslattTillegg, minnetillegg, ekstern ? MCP_TILLEGG : undefined, ekstern && minneverktoy ? MCP_MINNETILLEGG : undefined],
  });
  /** Instruksen for en modell uten verktøy: uten verktøy, arbeidsmappe og koblinger, men med prosjektinstruksen og kortformen av «Om brukeren». */
  const systemUtenVerktoy = ekstern ? system : byggSystemprompt({ ...systemvalg, utenVerktoy: true, tillegg: [prosjekttillegg, minnetilleggKort] });

  // Personopplysninger før skyen (src/agent/personvern.ts): med en skymodell ser Leiv etter fødselsnummer og D-nummer i
  // vedlegg og i det verktøyene leser, og spør før det sendes. Lokale modeller spørres det ikke om. I en planlagt oppgave
  // holdes innholdet tilbake, og det står i resultatet.
  const mottaker = skymottaker(modell);
  const personvern = mottaker
    ? lagPersonvernvakt({
        okt,
        mottaker,
        planlagt: Boolean(planlagt),
        // «Bruk lokal modell» bare når en lokal modell kan lese filer (NB Borealis kan ikke bruke verktøy).
        lokalModell: konfig.modeller.some((m) => erLokalModell(m) && !utenVerktoyIKatalogen(m)),
        emit,
        spor: async (input, beskrivelse, beskjedSignal = signal) => {
          const id = crypto.randomUUID();
          if (beskjedSignal.aborted) return false;
          emit({ type: "godkjenning", id, navn: PERSONVERNKORT, input, beskrivelse, alltid: false });
          const svar = await valg.godkjenninger.vent(id, "", beskjedSignal);
          const godkjent = svar !== false && !beskjedSignal.aborted;
          emit({ type: "godkjenning_besvart", id, godkjent });
          return godkjent;
        },
      })
    : undefined;
  const kontekst = await byggKontekst({
    arbeidsmappe,
    vedlegg: valg.vedlegg,
    ferdighet: valg.ferdighet,
    skjult: (sti, funn) => emit({ type: "status", tekst: vedleggSkjult(sti, funn) }),
    ...(personvern
      ? {
          personvern: async (filer: { sti: string; tekst: string }[]) => {
            const s = await personvern.slipp("vedlegg", vedleggsdeler(arbeidsmappe, filer));
            return { holdt: s.holdt.map((d) => d.navn), melding: s.melding };
          },
        }
      : {}),
  });
  // Merknader om minner brukeren har endret siden forrige melding, som egen kontekst. Tømmes når de er sendt.
  const minnemerknader = minnePa && okt.minnemerknader?.length ? okt.minnemerknader.join("\n") : "";
  delete okt.minnemerknader;
  const brukermelding: Melding = {
    rolle: "bruker",
    ...(valg.innlimt || /[\r\n«»“”"]/.test(valg.tekst) || valg.tekst.length > 500 ? { innlimt: true as const } : {}),
    blokker: [
      { type: "tekst", tekst: valg.tekst },
      ...(kontekst ? [{ type: "kontekst" as const, tekst: kontekst }] : []),
      ...(minnemerknader ? [{ type: "kontekst" as const, tekst: minnemerknader }] : []),
    ],
    tid: new Date().toISOString(),
    ...(valg.vedlegg?.length ? { vedleggsmappe: arbeidsmappe, vedlegg: valg.vedlegg.map((sti) => ({ sti, navn: sti.split("/").pop() ?? sti })) } : {}),
    ...(valg.ferdighet ? { ferdighet: valg.ferdighet } : {}),
  };
  if (okt.meldinger.length === 0 && (!okt.tittel || okt.tittel === "Ny samtale")) {
    okt.tittel = lagTittel(valg.tekst, { vedlegg: valg.vedlegg, ferdighet: valg.ferdighet });
  }
  // Står den forrige brukermeldingen uten svar (turen feilet eller ble stoppet før noe kom), og dette er «Prøv igjen»
  // eller samme tekst, erstattes den. Ellers står meldingen to ganger, også for modellen.
  // Feilet forrige tur etter at noe av svaret var lagret (for eksempel verktøykall før Claude Code stoppet med en feil),
  // erstattes både brukermeldingen og det mislykkede svaret.
  const siste = okt.meldinger.at(-1);
  const forrigeSvar = siste?.rolle === "assistent" ? siste : undefined;
  const ubesvart = siste?.rolle === "bruker" && siste.blokker.every((b) => b.type === "tekst" || b.type === "kontekst");
  const forsok = forrigeFeilet ? sisteBrukermelding(okt.meldinger) : -1;
  const igjen = (m: Melding) => !m.underveis && (valg.provIgjen || brukertekst(m).trim() === valg.tekst.trim());
  if (forsok >= 0 && igjen(okt.meldinger[forsok]!)) {
    if (okt.meldinger[forsok]!.innlimt) brukermelding.innlimt = true;
    okt.meldinger.splice(forsok, okt.meldinger.length - forsok, brukermelding);
  } else if (ubesvart && igjen(siste!)) {
    if (siste!.innlimt) brukermelding.innlimt = true;
    okt.meldinger[okt.meldinger.length - 1] = brukermelding;
  } else {
    okt.meldinger.push(brukermelding);
  }
  lagreOkt(okt);
  // Forankringen av minner: brukerens egne ord i meldingen, og om samtalen allerede har gitt modellen innhold utenfra.
  minnetilstand.brukertekst = brukermelding.innlimt ? "" : valg.tekst;
  if (harInnholdUtenfra(okt.meldinger)) minnetilstand.utenfra = true;

  /**
   * Norske dokumenter turen har laget eller endret uten at agenten har kalt `sprakvask` (se vaskekontroll.ts). Tom liste
   * når Borealis ikke er installert, når brukeren har slått av språkvasken i samtalen, eller når modellen er uten verktøy.
   */
  const uvaskedeDokumenter = async (): Promise<string[]> => {
    if (!tur?.for_ || !borealis.installert || (okt.avslatteVerktoy ?? []).includes("sprakvask") || utenVerktoy()) return [];
    const fra = sisteBrukermelding(okt.meldinger);
    const turen = okt.meldinger.slice(fra + 1);
    if (harVasket(turen)) return [];
    const etter = await taStillbilde(arbeidsmappe).catch(() => null);
    if (!etter) return [];
    const { filer } = turfiler(tur.for_, etter, tur.turStart);
    const samtaletekst = [fra >= 0 ? brukertekst(okt.meldinger[fra]!) : "", ...turen.filter((m) => m.rolle === "assistent").map(svartekst)].join("\n");
    return norskeDokumenter(filer, arbeidsmappe, samtaletekst);
  };
  if (leverandor.type === "ekstern") {
    const instruks = fingeravtrykk(system);
    // Claude Code har én økt per samtale uansett modell, Codex én per modell (se `agentnokkel` i modellbytte.ts).
    const agent = agentokt(okt, modell);
    const eksternId = agent.eksternId;
    const agentens = svarFraAgent(konfig, agent.nokkel);
    // Forrige svar ble stoppet: agentens egen økt mangler det den rakk å skrive (se `stoppetSvarMerknad`). Bare når svaret
    // kom fra den samme agenten. Et stoppet svar fra en annen modell står i samtalereferatet.
    const merknad = eksternId && forrigeSvar && agentens(forrigeSvar) ? stoppetSvarMerknad(forrigeSvar) : "";
    // Samtalen så langt som agenten ikke har sett (modellbytte): alt i en ny økt, og det som skjedde etter agentens forrige
    // tur når økten fortsettes. En skymodell får ikke det brukeren holdt på maskinen (`okt.lokalTil`).
    const tidligere = forModellen(okt.meldinger.slice(0, -1), okt, modell);
    const navnFor = navnFraKonfig(konfig);
    const usette = usetteMeldinger(tidligere, { eksternId, sett: agent.sett, agentens });
    const referat = usette.length ? `${samtalereferat(usette, { modus: eksternId ? "fortsatt" : "ny", navnFor }).tekst}\n\n` : "";
    const ekstra = [kontekst, minnemerknader].filter(Boolean).join("\n\n");
    const melding = ekstra ? `${valg.tekst}\n\n${ekstra}` : valg.tekst;
    const tilgang = okt.tilgang;
    const grupper = JSON.stringify(okt.avslatteVerktoy ?? []);
    const gyldig = () => !signal.aborted && okt.modellId === modell.id && okt.arbeidsmappe === arbeidsmappe
      && okt.tilgang === tilgang && JSON.stringify(okt.avslatteVerktoy ?? []) === grupper;
    const tillegg = !planlagt && modell.type === "codex" && personvern ? valg.tillegg : undefined;
    let r = await leverandor.kjorTur({
      prompt: referat + merknad + melding,
      // Finnes ikke økten lenger, starter agenten på nytt med hele samtalen.
      promptNyOkt: eksternId && tidligere.length ? `${samtalereferat(tidligere, { modus: "ny", navnFor }).tekst}\n\n${melding}` : undefined,
      system,
      arbeidsmappe,
      tilgang,
      oktId: okt.id,
      eksternId,
      instruksEndret: Boolean(eksternId) && agent.instruks !== instruks,
      avslatteGrupper: eksterneAvslatte,
      planlagt: planlagt ? { tillatelser: planlagt.tillatelser, koblinger: planlagt.koblinger } : undefined,
      registrerTillegg: tillegg && personvern ? send => {
        if (!send) return tillegg.lukk();
        tillegg.registrer(async (tekst, signal, etterKvittering) => {
          const kvittering = await send(tekst, signal, etterKvittering);
          if (kvittering) vaskMinnekall({ rolle: "assistent", blokker: kvittering.forrigeBlokker, tid: "" });
          return kvittering;
        }, personvern, modell.id, gyldig);
      } : undefined,
      signal,
      emit,
    }).finally(() => tillegg?.avslutt());
    // Byttet brukeren mappe mens agenten jobbet, hører agentens økt til den gamle mappen og kan ikke fortsettes.
    const beholdOkt = Boolean(r.eksternId) && okt.arbeidsmappe === arbeidsmappe;
    if (beholdOkt) {
      okt.eksterne[agent.nokkel] = r.eksternId!;
      okt.eksterneInstruks = { ...okt.eksterneInstruks, [agent.nokkel]: instruks };
    }
    // Stoppet brukeren turen, lagres det agenten rakk, merket som avbrutt, og grensesnittet får meldingen.
    let avbrutt = signal.aborted && r.blokker.length > 0;
    let svar: Melding = { rolle: "assistent", blokker: r.blokker, modellId: modell.id, tid: new Date().toISOString(), ...(avbrutt ? { avbrutt: true as const } : {}) };
    vaskMinnekall(svar);
    if (r.blokker.length) okt.meldinger.push(svar);
    // Agenten har nå sett samtalen til og med sitt eget svar (eller meldingen, når det ikke kom noe svar).
    if (beholdOkt) okt.eksterneSett = { ...okt.eksterneSett, [agent.nokkel]: okt.meldinger.at(-1)!.tid };
    lagreOkt(okt);
    if (avbrutt) {
      emit({ type: "melding", melding: svar });
      return;
    }
    // Stoppet agenten med en feil etter å ha svart noe, er det den rakk lagret. Feilen vises, og en planlagt kjøring merkes som feilet.
    const kastFeil = (feil: string) => {
      const turfeil = (r as { turfeil?: unknown }).turfeil;
      throw turfeil instanceof Turfeil ? turfeil : new Error(feil);
    };
    if (r.feil) kastFeil(r.feil);
    // Når Borealis er installert, skal norske dokumenter alltid vaskes før de leveres (se vaskekontroll.ts). Har agenten
    // hoppet over det, fortsetter Leiv agentens økt med en påminnelse, høyst `MAKS_VASKEPAMINNELSER` ganger.
    let uvaskede = beholdOkt && !signal.aborted ? await uvaskedeDokumenter() : [];
    for (let i = 0; uvaskede.length && i < MAKS_VASKEPAMINNELSER && !signal.aborted; i++) {
      emit({ type: "status", tekst: VASKER_NA });
      const tekst = vaskepaminnelse(uvaskede);
      okt.meldinger.push({ rolle: "bruker", blokker: [{ type: "kontekst", tekst }], tid: new Date().toISOString() });
      lagreOkt(okt);
      r = await leverandor.kjorTur({
        prompt: tekst,
        system,
        arbeidsmappe,
        tilgang: okt.tilgang,
        oktId: okt.id,
        eksternId: okt.eksterne[agent.nokkel],
        instruksEndret: false,
        avslatteGrupper: eksterneAvslatte,
        planlagt: planlagt ? { tillatelser: planlagt.tillatelser, koblinger: planlagt.koblinger } : undefined,
        signal,
        emit,
      });
      if (r.eksternId && okt.arbeidsmappe === arbeidsmappe) okt.eksterne[agent.nokkel] = r.eksternId;
      avbrutt = signal.aborted && r.blokker.length > 0;
      if (r.blokker.length) {
        svar = { rolle: "assistent", blokker: r.blokker, modellId: modell.id, tid: new Date().toISOString(), ...(avbrutt ? { avbrutt: true as const } : {}) };
        vaskMinnekall(svar);
        okt.meldinger.push(svar);
      }
      okt.eksterneSett = { ...okt.eksterneSett, [agent.nokkel]: okt.meldinger.at(-1)!.tid };
      lagreOkt(okt);
      if (avbrutt) {
        emit({ type: "melding", melding: svar });
        return;
      }
      if (r.feil) kastFeil(r.feil);
      uvaskede = signal.aborted ? [] : await uvaskedeDokumenter();
    }
    if (uvaskede.length) emit({ type: "status", tekst: ikkeVasket(uvaskede) });
    if (!planlagt && !signal.aborted) {
      await autoVask(svar, okt, emit, signal);
      // Den språkvaskede utgaven av agentens eget svar skal ikke stå i referatet neste gang.
      const sett = okt.eksterneSett;
      const siste = okt.meldinger.at(-1);
      if (sett && sett[agent.nokkel] === svar.tid && siste?.modellId === "borealis") {
        sett[agent.nokkel] = siste.tid;
        lagreOkt(okt);
      }
    }
    return;
  }

  /** Verktøygruppene som er slått av nå. Brukeren kan endre dem mens agenten jobber (PATCH på økten). */
  const avslatteNa = () => okt.avslatteVerktoy ?? [];

  /**
   * Spør brukeren (interaktivt). Svarer brukeren «Tillat alltid», legges nøkkelen til i økten turen jobber i,
   * slik at neste kall til samme verktøy (eller nettsted) i turen ikke spør igjen, og lagringen ikke overskriver valget.
   */
  const sporBruker = async (navn: string, input: Record<string, unknown>, beskrivelse: string, alltidNokkel: string, kortvalg: Kortvalg = {}): Promise<boolean> => {
    const id = crypto.randomUUID();
    // skriv_fil over en fil som finnes: det som står der nå, så «Vis» kan vise hva som endres (− og +).
    const forrige = navn === "skriv_fil" && /^Overskrive /.test(beskrivelse) ? innholdForOverskriving(arbeidsmappe, String(input.sti ?? "")) : undefined;
    // En filendring gjennom en snarvei: kortet viser filen som faktisk endres (`snarveiTil`).
    const via = endrerFiler(navn) ? snarveiTil(arbeidsmappe, endringssti(input)) : undefined;
    // Uten nøkkel kan «Tillat alltid» ikke lagres, og kortet viser ikke valget (`alltid: false`). En kommando som kan kjøre
    // programmer (`KJORNOKKEL`), får `alltidRisiko` og eventuelle ekstra advarsler (`alltidRisikoFor`): grensesnittet viser
    // da en advarsel før valget sendes.
    // `kortvalg`: hva linjen «Mange spørsmål?» kan foreslå for et koblingsverktøy (se `kortvalgFor`).
    emit({ type: "godkjenning", id, navn, input, beskrivelse, ...(forrige !== undefined ? { forrige } : {}), ...(via ? { snarveiTil: via } : {}), ...(alltidNokkel ? {} : { alltid: false as const }), ...alltidRisikoFor(alltidNokkel, input, arbeidsmappe), ...kortvalg });
    const svar = await valg.godkjenninger.vent(id, alltidNokkel, signal);
    const godkjent = svar === true || svar === "alltid";
    if (svar === "alltid" && alltidNokkel && !signal.aborted) {
      // En kommando kontrolleres på nytt nå (`lagringsnokkel`). Får den ikke lenger valget, lagres det ikke. En kommando
      // med `KJORNOKKEL` kommer bare hit som «alltid» når brukeren har bekreftet advarselen (src/server.ts).
      const lagres = lagringsnokkel(alltidNokkel, arbeidsmappe, navn);
      if (!lagres) emit({ type: "status", tekst: ALLTID_IKKE_LAGRET });
      else if (!okt.alltidTillatt.includes(lagres)) {
        okt.alltidTillatt.push(lagres);
        lagreOkt(okt);
      }
    }
    emit({ type: "godkjenning_besvart", id, godkjent });
    return godkjent;
  };

  const ctx: Verktoykontekst = {
    arbeidsmappe,
    planlagt: Boolean(planlagt),
    // I planlagte kjøringer går alt via godkjenn(), som svarer etter oppgavens tillatelser.
    // Ellers leses tilgangen og de avslåtte gruppene fra økten ved hvert kall, så endringer underveis virker med en gang.
    get tilgang() {
      return planlagt ? "spor-forst" : okt.tilgang;
    },
    malform: konfig.malform,
    signal,
    get avslatteGrupper() {
      return avslatteNa();
    },
    // Koblingene oppgaven får bruke: nettstedene som er godkjent på forhånd i dem, kan `hent_nettside` hente uten kort.
    koblinger: planlagt?.koblinger,
    godkjenn: async (navn, input, beskrivelse, v) => {
      if (planlagt) {
        const r = vurderPlanlagtInnebygd(navn, input, { tillatelser: planlagt.tillatelser, arbeidsmappe, koblinger: planlagt.koblinger });
        if (r.utfall === "fri") return true;
        emit({ type: "status", tekst: `Avslått automatisk: ${beskrivelse}.` });
        throw new Error(r.grunn ?? "Handlingen er ikke tillatt i en planlagt oppgave.");
      }
      // «Tillat alltid» på en kommando gjelder bare den samme kommandoen i den samme arbeidsmappen (se `alltidNokkelFor`).
      const nokkel = v?.alltidNokkel ?? alltidNokkelFor(navn, input);
      const godkjent = erAlltidTillatt(okt.alltidTillatt, nokkel, arbeidsmappe, navn) || (await sporBruker(navn, input, beskrivelse, nokkel, v?.kort ?? {}));
      return Boolean(godkjent);
    },
  };

  const koblingskart = new Map<string, KoblingVerktoy>();
  for (const o of oversikt) for (const v of o.verktoy) koblingskart.set(v.definisjon.navn, v);
  const koblingAv = (v: KoblingVerktoy) => avslatteNa().includes(`kobling:${v.koblingId}`);
  /** Verktøylisten til modellen, ut fra det som er slått av nå. */
  const verktoyNa = () => [
    ...aktiveVerktoy(avslatteNa()).filter((v) => minneverktoy || !MINNEVERKTOY.has(v.navn)),
    ...[...koblingskart.values()].filter((v) => !koblingAv(v)).map((v) => v.definisjon),
  ];

  /** Godkjenning og utføring av et koblingsverktøy. */
  const kjorKoblingsverktoy = async (v: KoblingVerktoy, input: Record<string, unknown>): Promise<{ innhold: string; feil?: boolean }> => {
    if (koblingAv(v)) {
      return { innhold: "Koblingen er slått av av brukeren i denne samtalen. Løs oppgaven uten den, eller be brukeren slå den på.", feil: true };
    }
    const forventetOpprinnelse = opprinnelseINettleser(v.koblingId, Boolean(planlagt)) ?? null;
    const vurderingskontekst = {
      tilgang: okt.tilgang,
      alltidTillatt: okt.alltidTillatt,
      planlagt: Boolean(planlagt),
      tillatelser: planlagt?.tillatelser,
      nettleserhandlinger: planlagt?.nettleserhandlinger,
      arbeidsmappe,
    };
    const vurdering = vurderGodkjenning(v, input, vurderingskontekst);
    const beskrivelse = v.beskriv(input);
    // I en planlagt kjøring er ingen til stede for å svare: det som må godkjennes, avslås (og lagres på kjøringen).
    if (vurdering.utfall === "nekt" || (planlagt && vurdering.utfall === "spor")) {
      if (planlagt) emit({ type: "status", tekst: `Avslått automatisk: ${beskrivelse}.` });
      const grunn =
        vurdering.utfall === "nekt"
          ? vurdering.grunn
          : "Handlingen må godkjennes av brukeren, og ingen er til stede i en planlagt oppgave. Skriv heller i sammendraget hva brukeren bør gjøre.";
      return { innhold: grunn ?? "Handlingen er ikke tillatt.", feil: true };
    }
    if (vurdering.utfall === "spor") {
      const ok = await sporBruker(v.definisjon.navn, input, beskrivelse, vurdering.alltidNokkel, kortvalgFor(v, input, vurderingskontekst));
      if (!ok) return { innhold: "Brukeren avslo handlingen. Spør brukeren hva de ønsker i stedet, eller foreslå et alternativ.", feil: true };
    }
    return utforKoblingsverktoy(v, input, { planlagt: Boolean(planlagt), signal, arbeidsmappe, forventetOpprinnelse });
  };

  /** Kjører ett verktøykall. Kaster aldri: et unntak blir et feilresultat, så kallet alltid får et svar i historikken. */
  const kjorKall = async (k: Extract<Blokk, { type: "verktoykall" }>): Promise<{ innhold: string; feil?: boolean }> => {
    const input: unknown = k.input;
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return { innhold: "Ugyldig input til verktøyet: argumentene må være et JSON-objekt. Prøv igjen med riktig format.", feil: true };
    }
    if ("_valideringsfeil" in k.input || "_ugyldig_json" in k.input) {
      return { innhold: `Ugyldig input til verktøyet: ${String(k.input._valideringsfeil ?? "kunne ikke tolke JSON")}. Prøv igjen med riktig format.`, feil: true };
    }
    // `husk` og `glem` utføres her, med samtalen og tilstanden i turen (src/minne.ts). Ingen kort: brukeren ser linjen i
    // samtalen og kan angre.
    if (MINNEVERKTOY.has(k.navn)) {
      if (avslatteNa().includes("minne")) {
        return { innhold: `Verktøyet «${k.navn}» er slått av av brukeren i denne samtalen. Løs oppgaven uten det, eller be brukeren slå det på.`, feil: true };
      }
      const r = k.navn === "husk" ? utforHusk(k.input, { okt, tilstand: minnetilstand }) : utforGlem(k.input, { okt, tilstand: minnetilstand });
      return { innhold: r.innhold, ...(r.feil ? { feil: true } : {}) };
    }
    try {
      const koblingsverktoy = koblingskart.get(k.navn);
      if (koblingsverktoy) {
        const r = await kjorKoblingsverktoy(koblingsverktoy, k.input);
        // Innhold fra koblinger (unntatt e-post, kalender og nettsider) til en skymodell: samme sjekk som for filer.
        const innhold = personvern ? koblingsinnholdForPersonvern(koblingsverktoy, k.input) : undefined;
        return personvern && innhold ? await sjekkKoblingsresultat(personvern, innhold, r) : r;
      }
      const r = await utforVerktoy(k.navn, k.input, ctx);
      // Innhold fra filer til en skymodell: se etter personopplysninger før det går tilbake (src/agent/personvern.ts).
      return personvern ? await sjekkResultat(personvern, k.navn, k.input, r, arbeidsmappe) : r;
    } catch (e) {
      return { innhold: `Verktøyet feilet: ${e instanceof Error ? e.message : String(e)}`, feil: true };
    }
  };

  /** Teksten modellen har strømmet i kallet som pågår (lagres som et avbrutt svar hvis brukeren stopper midt i). */
  let lopende = "";
  // Lengdebudsjettet for modellen (modellbytte): konteksten i tokens, målt én gang per tur, og bare når samtalen har mer
  // enn to turer (før det er det ingenting å korte ned).
  let kontekstTokens: number | undefined;
  const beOmSvar = async (meldinger: Melding[]) => {
    lopende = "";
    // En skymodell får ikke det brukeren holdt på maskinen, og historikken kortes ned når den er for lang for modellen.
    // Økten endres ikke: det er bare forespørselen som får den kortere utgaven.
    const synlige = forModellen(meldinger, okt, modell);
    if (kontekstTokens === undefined && kanKortes(synlige)) {
      kontekstTokens = await kontekstFor(modell, konfig, signal);
      // En Ollama-modell uten verktøy (NB Borealis lagt til som vanlig Ollama-modell) får budsjettet for den korte instruksen.
      if (!utenVerktoy()) ollamaUten = await ollamaUtenVerktoy(modell, konfig, signal);
    }
    const uten = utenVerktoy();
    const instruks = uten ? systemUtenVerktoy : system;
    const verktoy = uten ? [] : verktoyNa();
    const historikk = tilpassHistorikk(synlige, {
      maksTegn: kontekstTokens === undefined ? Infinity : maksTegnFor(kontekstTokens, instruks.length + JSON.stringify(verktoy).length),
      utenVerktoy: uten,
    }).meldinger;
    const svar = await leverandor.kjor({
      system: instruks,
      systemUtenVerktoy,
      meldinger: historikk,
      verktoy,
      signal,
      onTekst: (delta) => {
        if (!delta) return;
        lopende += delta;
        emit({ type: "tekst", tekst: delta });
      },
      // Resonneringen vises som «Tenker …», men lagres ikke.
      onTenker: (delta) => delta && emit({ type: "tenker", tekst: delta }),
      onStatus: (tekst) => emit({ type: "status", tekst }),
    });
    // Svaret kom ferdig: teksten ligger i blokkene og lagres av løkken.
    lopende = "";
    return svar;
  };

  /** Hvor mange påminnelser om språkvask agenten har fått i denne turen (høyst `MAKS_VASKEPAMINNELSER`). */
  let vaskepaminnelser = 0;

  /** Leivs egen agentløkke: modell → verktøykall → godkjenning → resultat → modell … */
  const modellokke = async (): Promise<void> => {
    for (let runde = 0; runde < MAKS_RUNDER; runde++) {
      if (signal.aborted) return;
      let svar = await beOmSvar(okt.meldinger);
      // Claude kan svare tomt rett etter verktøyresultater. Da bes modellen fortsette (uten at forespørselen lagres).
      const etterResultater = okt.meldinger.at(-1)?.blokker.some((b) => b.type === "verktoyresultat") ?? false;
      if (tomtSvar(svar.blokker) && etterResultater && !signal.aborted) svar = await beOmSvar([...okt.meldinger, FORTSETT]);
      // Et tomt svar lagres ikke: API-ene godtar ikke tomme assistentmeldinger i historikken.
      if (tomtSvar(svar.blokker)) {
        if (!signal.aborted) emit({ type: "status", tekst: "Modellen ga et tomt svar. Skriv «fortsett» hvis den skal jobbe videre." });
        return;
      }
      const assistent: Melding = { rolle: "assistent", blokker: svar.blokker, modellId: modell.id, tid: new Date().toISOString(), raa: svar.raa };
      // Et `husk`-kall med en hemmelighet eller et fødselsnummer lagres ikke med teksten, og sendes ikke tilbake til modellen.
      const opprinneligMinnekall = vaskMinnekall(assistent);
      okt.meldinger.push(assistent);
      lagreOkt(okt);

      const kall = svar.blokker.filter((b): b is Extract<Blokk, { type: "verktoykall" }> => b.type === "verktoykall");
      if (svar.stopp !== "verktoy" || kall.length === 0) {
        if (svar.stopp === "lengde") emit({ type: "status", tekst: "Svaret ble avkortet fordi det ble for langt. Be agenten fortsette." });
        else if (!signal.aborted) {
          // Når Borealis er installert, skal norske dokumenter alltid vaskes før de leveres. Har agenten hoppet over det,
          // får den en påminnelse (som kontekst, den vises ikke i samtalen) og fortsetter turen. Hopper den over også etter
          // `MAKS_VASKEPAMINNELSER` påminnelser, får brukeren beskjed.
          const uvaskede = await uvaskedeDokumenter();
          if (uvaskede.length && vaskepaminnelser < MAKS_VASKEPAMINNELSER && runde < MAKS_RUNDER - 1) {
            vaskepaminnelser++;
            emit({ type: "status", tekst: VASKER_NA });
            okt.meldinger.push({ rolle: "bruker", blokker: [{ type: "kontekst", tekst: vaskepaminnelse(uvaskede) }], tid: new Date().toISOString() });
            lagreOkt(okt);
            continue;
          }
          if (uvaskede.length) emit({ type: "status", tekst: ikkeVasket(uvaskede) });
        }
        // I en planlagt kjøring er ingen til stede for å velge mellom svaret og en vasket utgave. Da lagres bare svaret.
        if (!planlagt && !signal.aborted) await autoVask(assistent, okt, emit, signal);
        return;
      }

      // Hvert kall får et resultat, også når turen stoppes midt i: Claude og OpenAI avviser ellers resten av samtalen.
      const resultater: Blokk[] = [];
      for (const k of kall) {
        if (signal.aborted) {
          resultater.push({ type: "verktoyresultat", id: k.id, navn: k.navn, innhold: AVBRUTT_KALL, feil: true });
          continue;
        }
        emit({ type: "verktoy_start", id: k.id, navn: k.navn, input: k.input });
        const kjort = await kjorKall(opprinneligMinnekall.has(k.id) ? { ...k, input: opprinneligMinnekall.get(k.id)! } : k);
        // Alle resultater, også fra koblinger og kommandoer, vaskes for nøkler og passord før de lagres og går til modellen.
        const r = { ...kjort, innhold: sladdHemmeligheter(kjort.innhold).tekst };
        resultater.push({ type: "verktoyresultat", id: k.id, navn: k.navn, innhold: r.innhold, feil: r.feil });
        emit({ type: "verktoy_resultat", id: k.id, navn: k.navn, resultat: r.innhold, feil: r.feil });
      }
      okt.meldinger.push({ rolle: "bruker", blokker: resultater, tid: new Date().toISOString() });
      lagreOkt(okt);
    }
    emit({ type: "status", tekst: `Agenten stoppet etter ${MAKS_RUNDER} runder. Skriv «fortsett» hvis den skal jobbe videre.` });
  };

  try {
    await modellokke();
  } catch (e) {
    // Stopp midt i et svar: teksten som allerede er vist, lagres som et avbrutt svar. Ingen halve verktøykall.
    if (signal.aborted && lopende.trim()) {
      const avbrutt: Melding = { rolle: "assistent", blokker: [{ type: "tekst", tekst: lopende }], modellId: modell.id, tid: new Date().toISOString(), avbrutt: true };
      okt.meldinger.push(avbrutt);
      lagreOkt(okt);
      emit({ type: "melding", melding: avbrutt });
    }
    throw e;
  }
}

/** Teksten i det siste svaret fra agenten i økten (til sammendrag av planlagte kjøringer). */
export function sisteSvar(okt: Okt): string {
  for (let i = okt.meldinger.length - 1; i >= 0; i--) {
    const m = okt.meldinger[i]!;
    if (m.rolle !== "assistent") continue;
    const tekst = m.blokker
      .filter((b): b is Extract<Blokk, { type: "tekst" }> => b.type === "tekst")
      .map((b) => b.tekst)
      .join("\n\n")
      .trim();
    if (tekst) return tekst;
  }
  return "";
}

/** Valgfri automatisk vask av sluttsvaret (Innstillinger → Språk). Vises som eget forslag. */
async function autoVask(m: Melding, okt: Okt, emit: (h: Hendelse) => void, signal: AbortSignal) {
  const k = lesKonfig();
  if (!k.autoVask || !k.borealis.aktiv) return;
  const tekst = m.blokker
    .filter((b) => b.type === "tekst")
    .map((b) => (b as { tekst: string }).tekst)
    .join("\n\n")
    .trim();
  if (tekst.length < 80) return;
  emit({ type: "status", tekst: "Språkvasker svaret med NB Borealis …" });
  // Går det ikke, står svaret som det er, med samme korte tekst som på Språkvask-siden (aldri «fetch failed»).
  const r = await sprakvask(tekst, { signal }).catch((e: unknown) => {
    if (!signal.aborted) emit({ type: "status", tekst: `Svaret ble ikke språkvasket. ${vaskefeil(e).feil}` });
    return null;
  });
  if (r && !r.vasket && !signal.aborted) emit({ type: "status", tekst: `Svaret ble ikke språkvasket. ${vaskefeil(r.kode).feil}` });
  if (r?.vasket) {
    const vasket: Melding = {
      rolle: "assistent",
      blokker: [{ type: "tekst", tekst: r.tekst + (r.advarsler.length ? `\n\n> **Kontroll:** ${r.advarsler.join(" ")}` : "") }],
      modellId: "borealis",
      tid: new Date().toISOString(),
    };
    vaskedeSvar.add(vasket);
    okt.meldinger.push(vasket);
    lagreOkt(okt);
    emit({ type: "melding", melding: vasket });
  }
}
