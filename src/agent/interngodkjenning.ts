/**
 * Godkjenningene Leivs MCP-server ber om for Claude Code og Codex (POST /api/intern/godkjenning): Claude Codes
 * tillatelsesforespørsler (mcp__leiv__godkjenn) og koblingsverktøy som skal godkjennes før de kjøres.
 *
 * Arbeidsflaten (src/server.ts) og «leiv kjor» i terminalen bruker de samme reglene. «leiv kjor» starter sin egen,
 * midlertidige tjeneste for turen (`startGodkjenningstjeneste`) og spør i terminalen. Uten den fikk MCP-serveren ingen
 * adresse, og alle skrivinger ble avslått med «Kunne ikke nå Leiv for godkjenning». Samme sikkerhet som
 * /api/intern i arbeidsflaten: en tilfeldig nøkkel i x-leiv-token, bare 127.0.0.1, og ingen forespørsler fra nettsider.
 */
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { finnKoblingsverktoy, koblingsverktoy, kontrollEtterJa, lokalAdresse, sjekkFilstier, utforKoblingsverktoy, vurderPlanlagtInnebygd, vurderVerktoykall, type Kortvalg } from "../koblinger/index.js";
import type { KoblingVerktoy } from "../koblinger/typer.js";
import { lagreOkt, type Okt } from "../okter.js";
import { likNokkel } from "../tilgang.js";
import { ALLTID_IKKE_LAGRET, CLAUDE_KOMMANDOVERKTOY_MED_BRUKER, SKJULT_I_SKRIVING, absoluttUtenNormalisering, advarselOmHemmeligheter, alltidNokkelFor, alltidRisikoFor, erAlltidTillatt, autokjoringGjennomSnarvei, endrerFiler, endringssti, innholdForOverskriving, kommandoRorHemmeligheter, lagringsnokkel, lesTekstForMarkor, nettstedIHenting, nyMarkor, snarveiTil, trygSti } from "./verktoy.js";
import { lesArbeidsflyt } from "../styrke.js";
import { finnModell, lesKonfig } from "../konfig.js";
import { erLokalModell } from "./modellbytte.js";
import { utenVerktoyIKatalogen } from "../leverandorer/index.js";
import {
  PERSONVERNKORT,
  UTEN_TEKST,
  filnavnIMappe,
  filversjon,
  lagPersonvernvakt,
  sjekkFilnavn,
  sjekkResultat,
  skymottaker,
  tekstForLesing,
  visningssti,
  type Personvernvakt,
} from "./personvern.js";
import { lesekommandoFraGrep, tekstFraLesekommando, tolkLesekommando, type Lesekommando } from "./lesekommando.js";
import { erNettverkssti } from "./verktoy.js";
import type { Godkjenningssvar } from "./lokke.js";
import type { Hendelse } from "./typer.js";
import { registrerHemmelighet, sladd, sladdVerdi } from "./hemmeligheter.js";

/** Turen godkjenningen gjelder. */
export interface Godkjenningstur {
  /** Økten agenten jobber i. «Tillat alltid» lagres her. */
  okt: Okt;
  /** Mappen turen startet i. */
  arbeidsmappe: string;
  /** Satt for planlagte kjøringer: godkjenninger besvares automatisk etter tillatelsene. */
  planlagt?: { tillatelser: "les" | "skriv" | "full"; koblinger?: string[]; nettleserhandlinger?: boolean };
  /** Stoppes turen, avslås godkjenningen som venter. */
  signal: AbortSignal;
  emit: (h: Hendelse) => void;
  /**
   * Venter på brukerens svar på godkjenningen med denne id-en. Kalles før hendelsen «godkjenning» sendes, så svaret
   * ikke kan komme før noen venter på det. `alltidNokkel` er nøkkelen «Tillat alltid» lagres under (tom: gjelder én gang).
   */
  vent: (id: string, alltidNokkel: string) => Promise<Godkjenningssvar>;
}

export interface Godkjenningsresultat {
  godkjent: boolean;
  melding?: string;
}

export const AVSLATT_AV_BRUKEREN = "Brukeren avslo handlingen i Leiv. Spør hva de ønsker i stedet.";

/** Claude Codes leseverktøy. De er frie i arbeidsmappen og trenger et kort utenfor. */
const LESEVERKTOY_CLAUDE = new Set(["Read", "Grep", "Glob"]);

/**
 * Svaret når Claude Code vil stille et spørsmål med AskUserQuestion. Leiv kan ikke vise skjemaet, og brukeren skal ikke få
 * «Bruke verktøyet AskUserQuestion. Tillate?». Verktøyet er også sperret i argumentene til Claude Code.
 */
export const STILL_SPORSMALET_I_SVARET =
  "Leiv kan ikke vise spørsmål med svaralternativer. Still spørsmålet i svaret ditt, gjerne med alternativene som en liste. Brukeren svarer i neste melding.";

/**
 * Kortet som én setning («Kjøre kommandoen: …», «Overskrive filen …»). Med `arbeidsmappe` sier Write om filen finnes fra
 * før («Overskrive») eller er ny («Opprette»), som Leivs egen skriv_fil. Uten den heter kortet «Lagre …» (case 02).
 */
export function beskrivHandling(navn: string, input: Record<string, unknown>, arbeidsmappe?: string): string {
  if (navn === "kjor_kommando" || navn === "Bash" || navn === "Monitor" || navn === "PowerShell") {
    const kommando = String(input.kommando ?? input.command ?? "");
    const hemmelig = kommandoRorHemmeligheter(kommando);
    return `Kjøre kommandoen: ${kommando}${hemmelig ? `\n\n${advarselOmHemmeligheter(hemmelig)}` : ""}`;
  }
  if (navn === "Read") return `Lese filen ${String(input.file_path ?? "")}`;
  if (navn === "Grep") return `Søke etter «${String(input.pattern ?? "")}» i ${String(input.path ?? "arbeidsmappen")}`;
  if (navn === "Glob") return `Finne filer som passer «${String(input.pattern ?? "")}» i ${String(input.path ?? "arbeidsmappen")}`;
  if (navn === "NotebookEdit") return `Endre notatboken ${String(input.notebook_path ?? "")}`;
  if (navn === "Write") {
    const sti = String(input.file_path ?? "");
    if (arbeidsmappe === undefined || !sti) return `Skrive filen ${sti}`;
    return `${fs.existsSync(path.resolve(arbeidsmappe, sti)) ? "Overskrive" : "Opprette"} filen ${sti}`;
  }
  if (navn === "Edit" || navn === "MultiEdit") return `Endre filen ${String(input.file_path ?? "")}`;
  if (navn === "WebFetch") return `Hente nettsiden ${String(input.url ?? "")}`;
  // `hent_nettside` fra Leivs MCP-server: samme kort som i Leivs løkke (src/agent/nettside.ts), også ved videresending.
  if (navn === "hent_nettside") {
    const adresse = String(input.adresse ?? input.url ?? "");
    return typeof input.fra === "string" && input.fra ? `Hente nettsiden ${adresse} (sendt videre fra ${input.fra})` : `Hente nettsiden ${adresse}`;
  }
  // lag_figur fra MCP (POST /api/intern/figur): samme kort som i Leivs løkke.
  // Hele stien i arbeidsmappen, så beskrivelsen viser mappen figuren lagres i (`sti` er satt av Leiv, se lag-figur.ts).
  if (navn === "lag_figur") return `Lagre figuren «${String(input.sti ?? "")}»`;
  // Ultracode: Claude Code vil starte en arbeidsflyt med flere agenter. Beskrivelsen står i skriptets `meta`.
  if (navn === "Workflow") {
    const beskrivelse = lesArbeidsflyt(input.script).beskrivelse;
    return beskrivelse ? `Starte en arbeidsflyt: ${beskrivelse}` : "Starte en arbeidsflyt";
  }
  return `Bruke verktøyet ${navn}`;
}

/**
 * «Tillat alltid» fra Claude Code: lagres i økten turen jobber i, under `lagringsnokkel`. Claude Codes kommandoer får aldri
 * en nøkkel (se `alltidNokkelFor`), men Leivs `kjor_kommando` gjennom Leivs MCP-server gjør det. En kommando med
 * `KJORNOKKEL` kommer bare hit som «alltid» når brukeren har bekreftet advarselen (src/server.ts). Gir `lagringsnokkel`
 * ingen nøkkel for en kommando, lagres ikke valget, og `ALLTID_IKKE_LAGRET` vises.
 */
function leggTilAlltid(okt: Okt, nokkel: string, arbeidsmappe: string, navn: string, emit: Godkjenningstur["emit"]): void {
  if (!nokkel) return;
  const lagres = lagringsnokkel(nokkel, arbeidsmappe, navn);
  if (!lagres) return emit({ type: "status", tekst: ALLTID_IKKE_LAGRET });
  if (okt.alltidTillatt.includes(lagres)) return;
  okt.alltidTillatt.push(lagres);
  lagreOkt(okt);
}

/**
 * Avgjør en forespørsel fra Leivs MCP-server (se `vurderUtenPersonvern`), med personopplysninger før skyen
 * (src/agent/personvern.ts) i tillegg:
 * - Claude Codes `Read` som ellers ville blitt godkjent: Leiv leser fila selv, og ser den ut til å inneholde fødselsnummer
 *   eller D-nummer, viser Leiv kortet i stedet (eller avslår i en planlagt oppgave).
 * - `personvern: true` fra MCP-serveren: resultatet fra `les_fil`, `les_tabell` eller `forhandsvis_fil` (i `tekst`) har
 *   funn, og MCP-serveren spør før det går tilbake til Claude Code eller Codex.
 * - Claude Codes kommandoer (`Bash` og `Monitor`): de får alltid kortet i «Spør først», og aldri «Tillat alltid». Er en
 *   godkjent kommando en enkel lesende kommando (`head`, `grep` …, se src/agent/lesekommando.ts), ser Leiv etter
 *   personopplysninger i det den vil skrive ut, som for `Read`.
 */
export async function vurderInternGodkjenning(
  kropp: Record<string, unknown>,
  tur: Godkjenningstur | undefined,
  figurbilde?: string,
): Promise<Godkjenningsresultat> {
  if (tur && kropp.personvern === true) return personvernFraMcp(kropp, tur);
  // Kontroller prosjektgrensen før Leiv leser filinnhold for forhåndsvisning eller personvern.
  if (tur && kropp.kobling !== true && (tur.planlagt || tur.okt.tilgang === "full")) {
    const grunn = sjekkFilstier(String(kropp.navn ?? ""), objekt(kropp.input), { arbeidsmappe: tur.arbeidsmappe, bareArbeidsmappen: true });
    if (grunn) {
      if (tur.planlagt) tur.emit({ type: "status", tekst: `Avslått automatisk: ${grunn}` });
      return { godkjent: false, melding: grunn };
    }
  }
  // Claude Codes Write og Edit: en markør for en skjult nøkkel («[skjult: …]») skrives ikke inn i en fil (se `SKJULT_I_SKRIVING`).
  if (kropp.kobling !== true && skriverMarkor(String(kropp.navn ?? ""), objekt(kropp.input))) return { godkjent: false, melding: SKJULT_I_SKRIVING };
  // Bash og Monitor: kortet først, og personvernsjekken etter. PowerShell har egen syntaks og får vanlig godkjenning.
  const verktoynavn = String(kropp.navn ?? "");
  if (tur && kropp.kobling !== true && (verktoynavn === "Bash" || verktoynavn === "Monitor")) return vurderKommando(kropp, tur);
  // Claude Codes Glob, og Grep uten linjene (bare filnavn eller antall): svaret er filnavn. Leiv sjekker navnene på filene
  // i mappen det søkes i, før søket godkjennes.
  if (tur && kropp.kobling !== true && (verktoynavn === "Glob" || (verktoynavn === "Grep" && objekt(kropp.input).output_mode !== "content"))) {
    const r = await vurderUtenPersonvern(kropp, tur, figurbilde);
    if (!r.godkjent) return r;
    const sti = objekt(kropp.input).path;
    return (await personvernForFilnavn([typeof sti === "string" && sti.trim() ? sti : "."], tur)) ?? r;
  }
  // Claude Codes Grep (i versjonene som har det): treffene sjekkes som for grep -r. Kan ikke Leiv
  // vite hva søket skriver ut (for mange filer, eller en sperret fil i mappen), og går svaret til skyen, får søket kortet
  // også i arbeidsmappen.
  if (tur && kropp.kobling !== true && String(kropp.navn ?? "") === "Grep") {
    const les = lesekommandoFraGrep(objekt(kropp.input));
    const lest = personvernvakt(tur) ? tekstFraLesekommando(les, tur.arbeidsmappe) : [];
    const r = await vurderUtenPersonvern(kropp, tur, figurbilde, { lesingMedKort: lest === undefined });
    if (!r.godkjent || !lest) return r;
    return (await personvernForKommando(les, tur, lest)) ?? r;
  }
  // Claude Codes Read utenfor arbeidsmappen: kortet kommer først, og Leiv leser fila først når lesingen er godkjent.
  if (tur && kropp.kobling !== true && verktoynavn === "Read" && !iArbeidsmappen(tur.arbeidsmappe, objekt(kropp.input).file_path)) {
    const r = await vurderUtenPersonvern(kropp, tur, figurbilde);
    if (!r.godkjent) return r;
    const lesing = await lesingForPersonvern(kropp, tur);
    return lesing ? personvernForLesing(lesing, tur) : r;
  }
  // Claude Codes Read i arbeidsmappen: Leiv leser fila først. Kan den ikke leses som tekst, får lesingen kortet.
  const lesing = tur && kropp.kobling !== true && verktoynavn === "Read" ? await lesingForPersonvern(kropp, tur) : undefined;
  const r = await vurderUtenPersonvern(kropp, tur, figurbilde, { lesingMedKort: lesing !== undefined && lesing.tekst === undefined });
  if (!r.godkjent || !tur || !lesing) return r;
  return personvernForLesing(lesing, tur);
}

/** true når `sti` er en fil i arbeidsmappen som Leivs filverktøy kan bruke (`trygSti`). */
function iArbeidsmappen(arbeidsmappe: string, sti: unknown): boolean {
  if (typeof sti !== "string" || !sti.trim()) return false;
  try {
    trygSti(arbeidsmappe, sti);
    return true;
  } catch {
    return false;
  }
}

/** true når Claude Codes Write, Edit eller MultiEdit vil skrive en markør for en skjult hemmelighet som ikke står i filen. */
function skriverMarkor(navn: string, input: Record<string, unknown>): boolean {
  if (navn !== "Write" && navn !== "Edit" && navn !== "MultiEdit") return false;
  const tekst = (v: unknown) => (typeof v === "string" ? v : "");
  const endringer = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input];
  const ny = [tekst(input.content), ...endringer.map((e) => `${tekst(e?.old_string)}\n${tekst(e?.new_string)}`)].join("\n");
  if (!ny.includes("[skjult: ")) return false;
  return nyMarkor(ny, typeof input.file_path === "string" ? lesTekstForMarkor(input.file_path) : "");
}

/** Personvernvakten for turen, eller undefined når modellen er lokal. Kortet går gjennom `tur.vent`, som andre godkjenninger. */
function personvernvakt(tur: Godkjenningstur): Personvernvakt | undefined {
  const konfig = lesKonfig();
  // En modell som er fjernet fra oppsettet underveis, regnes som sky: vakten gjelder til Leiv vet at modellen er lokal.
  const modell = finnModell(konfig, tur.okt.modellId);
  const mottaker = modell ? skymottaker(modell) : "leverandøren";
  if (!mottaker) return undefined;
  return lagPersonvernvakt({
    okt: tur.okt,
    mottaker,
    planlagt: Boolean(tur.planlagt),
    // «Bruk lokal modell» bare når en lokal modell kan lese filer (NB Borealis kan ikke bruke verktøy).
    lokalModell: konfig.modeller.some((m) => erLokalModell(m) && !utenVerktoyIKatalogen(m)),
    emit: tur.emit,
    spor: async (input, beskrivelse) => {
      if (tur.signal.aborted) return false;
      const id = crypto.randomUUID();
      const venter = tur.vent(id, "");
      tur.emit({ type: "godkjenning", id, navn: PERSONVERNKORT, input, beskrivelse, alltid: false });
      const godkjent = (await venter) !== false;
      tur.emit({ type: "godkjenning_besvart", id, godkjent });
      return godkjent;
    },
  });
}

const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Meldingen til agenten når Leiv ikke kunne sjekke fila i en planlagt oppgave. */
export const KAN_IKKE_SJEKKE_FILA =
  "Ikke lest: Leiv kunne ikke lese fila som tekst og se etter personopplysninger. I en planlagt oppgave er ingen til stede for å godkjenne at den sendes. " +
  "Ikke prøv å lese den på andre måter. Skriv i sammendraget at brukeren bør arbeide med fila i en samtale.";

/** Fila Claude Code vil lese med `Read`, og teksten Leiv fikk ut av den (undefined: Leiv kunne ikke lese den som tekst). */
interface Lesing {
  vakt: Personvernvakt;
  sti: string;
  input: Record<string, unknown>;
  tekst: string | undefined;
}

/** Leiv leser fila før lesingen vurderes. Undefined når den ikke skal sjekkes: lokal modell, ingen sti, eller et bilde (`UTEN_TEKST`). */
async function lesingForPersonvern(kropp: Record<string, unknown>, tur: Godkjenningstur): Promise<Lesing | undefined> {
  const vakt = personvernvakt(tur);
  const input = objekt(kropp.input);
  const sti = typeof input.file_path === "string" ? input.file_path : "";
  if (!vakt || !sti || UTEN_TEKST.test(sti)) return undefined;
  return { vakt, sti, input, tekst: await tekstForLesing(tur.arbeidsmappe, sti, input) };
}

/**
 * Claude Codes `Read`, etter at lesingen er godkjent: teksten sjekkes for personopplysninger. Kunne ikke Leiv lese fila som
 * tekst (binær, for stor, ukjent koding eller en feil), vet den ikke hva som sendes. Da har lesingen allerede fått kortet
 * (`lesingMedKort`), og i en planlagt oppgave avslås den.
 */
async function personvernForLesing(lesing: Lesing, tur: Godkjenningstur): Promise<Godkjenningsresultat> {
  const { vakt, sti, input, tekst } = lesing;
  if (tekst === undefined) {
    if (!tur.planlagt) return { godkjent: true };
    tur.emit({ type: "status", tekst: `Avslått automatisk: ${beskrivHandling("Read", input)} (Leiv kunne ikke se etter personopplysninger i fila).` });
    return { godkjent: false, melding: KAN_IKKE_SJEKKE_FILA };
  }
  const full = absoluttUtenNormalisering(sti, tur.arbeidsmappe);
  // `Read` med `offset` eller `limit` leser bare noen av linjene: «Tillat» gjelder da bare dem (`utdrag`).
  const utdrag = typeof input.offset === "number" || typeof input.limit === "number";
  const s = await vakt.slipp("fil", [{ navn: visningssti(tur.arbeidsmappe, full), versjon: filversjon(tur.arbeidsmappe, full, tekst), tekst, ...(utdrag ? { utdrag: true } : {}) }]);
  return s.holdt.length ? { godkjent: false, melding: s.melding } : { godkjent: true };
}

/**
 * Filnavnene et søk eller en lesende kommando kan skrive ut: navnene på alle filene i mappene den får (og navnet på hver
 * fil den får). Gjelder Claude Codes `Glob` og `Grep`, og kommandoer som `ls`, `find` og `grep -l`. Undefined når
 * modellen er lokal eller ingenting kan leses.
 */
async function personvernForFilnavn(stier: string[], tur: Godkjenningstur): Promise<Godkjenningsresultat | undefined> {
  const vakt = personvernvakt(tur);
  if (!vakt) return undefined;
  const lister = [...new Set(stier)]
    .filter((sti) => sti && !erNettverkssti(sti))
    .map((sti) => ({ sti, tekst: filnavnIMappe(absoluttUtenNormalisering(sti, tur.arbeidsmappe)) }));
  const melding = await sjekkFilnavn(vakt, tur.arbeidsmappe, lister);
  return melding ? { godkjent: false, melding } : { godkjent: true };
}

/**
 * Personopplysninger i det en enkel lesende kommando vil skrive ut. `{ godkjent: true }` når ingenting ble funnet (eller
 * brukeren tillot det), et avslag når innholdet holdes tilbake, og undefined når Leiv ikke kan vite hva kommandoen skriver
 * ut (for mange filer i `grep -r`, eller en sperret fil i mappen).
 */
async function personvernForKommando(
  les: Lesekommando,
  tur: Godkjenningstur,
  lest = tekstFraLesekommando(les, tur.arbeidsmappe),
): Promise<Godkjenningsresultat | undefined> {
  if (!lest) return undefined;
  const vakt = personvernvakt(tur);
  if (!vakt) return { godkjent: true };
  const deler = lest.map((l) => ({
    navn: visningssti(tur.arbeidsmappe, l.fil),
    versjon: filversjon(tur.arbeidsmappe, l.fil, l.tekst),
    tekst: l.tekst,
    // Treff fra et søk og noen av linjene (`head`, `tail`): «Tillat» gjelder bare dem, ikke hele fila.
    ...(l.treff && l.heleFila ? { heleFila: true } : l.treff || l.utdrag ? { utdrag: true } : {}),
  }));
  const s = deler.length ? await vakt.slipp(lest.some((l) => l.treff) ? "sok" : "fil", deler) : { holdt: [] };
  if (s.holdt.length) return { godkjent: false, melding: s.melding };
  // Kommandoen kan også skrive ut filnavn (`ls`, `find`, `grep -l`): navnene i mappene og på filene den får, sjekkes også.
  return (await personvernForFilnavn(les.ord, tur)) ?? { godkjent: true };
}

/**
 * Claude Codes `Bash` og `Monitor`. Kommandoen får de vanlige reglene (`vurderUtenPersonvern`): i «Spør først» alltid
 * kortet, også for enkle lesende kommandoer, og aldri «Tillat alltid». Claude Codes `Bash` kjører med brukerens
 * skalloppsett, der et programnavn som `cat` kan være en funksjon eller et alias, så Leiv kan ikke vite sikkert at en
 * kommando bare leser. Er en godkjent kommando en enkel lesende kommando, ser Leiv etter personopplysninger i det den vil
 * skrive ut (ellers vises «Sende til sky?»), som for `Read`. Med full tilgang fra starten av turen spør ikke Claude Code
 * Leiv om lesende kommandoer, og da sjekkes de ikke (docs/personvern.md).
 */
async function vurderKommando(kropp: Record<string, unknown>, tur: Godkjenningstur): Promise<Godkjenningsresultat> {
  const r = await vurderUtenPersonvern(kropp, tur);
  if (!r.godkjent) return r;
  const input = objekt(kropp.input);
  const les = tolkLesekommando(typeof input.command === "string" ? input.command : "");
  return les ? ((await personvernForKommando(les, tur)) ?? r) : r;
}

/** Resultatet fra et av Leivs MCP-verktøy, sendt fra MCP-serveren fordi det ser ut til å ha personopplysninger. */
async function personvernFraMcp(kropp: Record<string, unknown>, tur: Godkjenningstur): Promise<Godkjenningsresultat> {
  const vakt = personvernvakt(tur);
  const tekst = typeof kropp.tekst === "string" ? kropp.tekst : "";
  if (!vakt || !tekst) return { godkjent: true };
  const r = await sjekkResultat(vakt, String(kropp.navn ?? ""), objekt(kropp.input), { innhold: tekst }, tur.arbeidsmappe);
  // Et søk der bare noen av filene holdes tilbake, gir resten av treffene med meldingen, uten `feil`. Også da sendes det
  // nye resultatet, ikke det opprinnelige.
  return r.feil || r.innhold !== tekst ? { godkjent: false, melding: r.innhold } : { godkjent: true };
}

/**
 * Avgjør en forespørsel fra Leivs MCP-server (kroppen til POST /api/intern/godkjenning: `okt`, `navn`, `input` og
 * `kobling`). `tur` er turen som er aktiv i økten, eller undefined når ingen tur er aktiv der.
 *
 * `bilde` i `input` fjernes alltid: kortet for `lag_figur` viser bildet, og det skal bare lages av Leivs tegner. Ellers
 * kunne den som har MCP-nøkkelen (eller agenten, gjennom Claude Codes tillatelsesforespørsel) vise et vilkårlig bilde i
 * Leivs eget kort. Ruta for `lag_figur` gir bildet med `figurbilde`.
 */
async function vurderUtenPersonvern(
  kropp: Record<string, unknown>,
  tur: Godkjenningstur | undefined,
  figurbilde?: string,
  /** `lesingMedKort`: også lesing i arbeidsmappen får kortet (Leiv kan ikke sjekke hva den sender til skyen). */
  valg: { lesingMedKort?: boolean } = {},
): Promise<Godkjenningsresultat> {
  const navn = String(kropp.navn ?? "");
  const { bilde: _bilde, ...input }: Record<string, unknown> =
    kropp.input && typeof kropp.input === "object" && !Array.isArray(kropp.input) ? (kropp.input as Record<string, unknown>) : {};
  if (figurbilde !== undefined) input.bilde = figurbilde;
  if (!tur) return { godkjent: false, melding: "Samtalen i Leiv er ikke aktiv lenger." };
  // Claude Codes spørreskjema: avslås uten å spørre brukeren, med beskjed om å spørre i svaret.
  if (navn === "AskUserQuestion" && kropp.kobling !== true) return { godkjent: false, melding: STILL_SPORSMALET_I_SVARET };
  // Økten turen jobber i (samme objekt som agentløkken lagrer), og mappen turen startet i.
  const { okt, arbeidsmappe, planlagt } = tur;
  const avslatt = (grunn: string, beskrivelse: string): Godkjenningsresultat => {
    if (planlagt) tur.emit({ type: "status", tekst: `Avslått automatisk: ${beskrivelse}.` });
    return { godkjent: false, melding: grunn };
  };

  const skjermetKommando = navn === "kjor_kommando" && Boolean(kommandoRorHemmeligheter(String(input.kommando ?? "")));
  const kreverBruker = kropp.kobling !== true && (CLAUDE_KOMMANDOVERKTOY_MED_BRUKER.includes(navn) || skjermetKommando);
  if (planlagt && kreverBruker) {
    return avslatt("Denne kommandoen må godkjennes av brukeren. Kjør den i en samtale i stedet.", navn);
  }

  let beskrivelse: string;
  let alltidNokkel: string;
  // Hva kortet kan foreslå i linjen «Mange spørsmål?» (koblingsverktøy). Leivs og Claude Codes egne verktøy: full tilgang fjerner kortet.
  let kortvalg: Kortvalg = {};
  const kallkontekst = {
    tilgang: okt.tilgang,
    alltidTillatt: okt.alltidTillatt,
    planlagt: Boolean(planlagt),
    tillatelser: planlagt?.tillatelser,
    koblinger: planlagt?.koblinger,
    nettleserhandlinger: planlagt?.nettleserhandlinger,
    fraLeiv: kropp.kobling === true,
    arbeidsmappe,
    // Leivs MCP-server oppgir nettstedet dens egen nettleser står på (se `nettstedINettleser`).
    ...(kropp.kobling === true && typeof kropp.nettsted === "string" ? { nettsted: kropp.nettsted } : {}),
  };
  const vurdering = await vurderVerktoykall(navn, input, kallkontekst);
  if (vurdering) {
    if (vurdering.utfall === "fri") return { godkjent: true };
    if (vurdering.utfall === "nekt" || planlagt) return avslatt(vurdering.grunn ?? "Handlingen er ikke tillatt.", vurdering.beskrivelse);
    beskrivelse = vurdering.beskrivelse;
    alltidNokkel = vurdering.alltidNokkel;
    kortvalg = vurdering.kort ?? {};
  } else {
    beskrivelse = beskrivHandling(navn, input, arbeidsmappe);
    // Leivs datamappe og filer med passord og nøkler er sperret for Claude Codes filverktøy, også med full tilgang.
    const sperret = sjekkFilstier(navn, input, { arbeidsmappe });
    if (sperret) return avslatt(sperret, beskrivelse);
    if (planlagt) {
      const v = vurderPlanlagtInnebygd(navn, input, { tillatelser: planlagt.tillatelser, arbeidsmappe, koblinger: planlagt.koblinger });
      return v.utfall === "fri" ? { godkjent: true } : avslatt(v.grunn ?? "Handlingen er ikke tillatt.", beskrivelse);
    }
    // Uten full tilgang endres ingen fil som kan starte kode gjennom en snarvei: kortet ville vist navnet på snarveien.
    const gjennomSnarvei = okt.tilgang !== "full" && endrerFiler(navn) ? autokjoringGjennomSnarvei(arbeidsmappe, endringssti(input)) : null;
    if (gjennomSnarvei) return avslatt(gjennomSnarvei, beskrivelse);
    // Claude Code spør om all lesing (`CLAUDE_SPOR_ALLTID` i ekstern.ts). Lesing i arbeidsmappen er fri, utenfor spør Leiv.
    if (!valg.lesingMedKort && LESEVERKTOY_CLAUDE.has(navn) && sjekkFilstier(navn, input, { arbeidsmappe, bareArbeidsmappen: true }) === null) return { godkjent: true };
    // Claude Codes kommandoer får aldri «Tillat alltid». På WebFetch gjelder valget bare det samme nettstedet, og på et
    // filverktøy bare i arbeidsmappen og aldri for filer som kan starte kode, som .git/hooks, skallprofiler og
    // LaunchAgents. Verktøy Leiv ikke kjenner, får ingen nøkkel (se `alltidNokkelFor`).
    alltidNokkel = alltidNokkelFor(navn, input, arbeidsmappe);
    // WebFetch til en adresse på denne maskinen eller i det lokale nettverket: Leiv spør hver gang, som i nettleseren.
    // Et vertsnavn som er godkjent i økten, er allerede slått opp i DNS (`vurderVerktoykall`). Andre slås opp når brukeren
    // har sagt ja (`kontrollEtterJa`), og da lagres ikke valget for et navn som peker hit.
    // Nøkkelen er uten «www.» (`nettstedsnokkel`), så det ekte vertsnavnet kontrolleres også.
    const vert = nettstedIHenting(navn, input);
    if (alltidNokkel.startsWith("domene:") && (lokalAdresse(alltidNokkel.slice("domene:".length)) || (vert && lokalAdresse(vert)))) alltidNokkel = "";
    // Kunne ikke Leiv sjekke fila (eller treffene), gjelder svaret bare denne gangen: en regel for hele mappen ville
    // slippe gjennom andre filer Leiv ikke kan lese, også filer med personopplysninger. Kortet viser ikke «Tillat alltid».
    // Claude Codes PowerShell og Monitor får heller aldri valget (`alltidNokkelFor` gir dem, og Bash, allerede tom nøkkel).
    // En kommando i Leivs eget kommandoverktøy som nevner passord og nøkler (`skjermetKommando`), får kortet også med full
    // tilgang, men brukeren kan velge «Tillat alltid» etter en advarsel hver gang (`alltidAdvarsler`).
    if (valg.lesingMedKort || CLAUDE_KOMMANDOVERKTOY_MED_BRUKER.includes(navn)) alltidNokkel = "";
    // WebFetch og `hent_nettside`: adressen kan bære opplysninger fra samtalen ut. Et nettsted brukeren ikke har godkjent i
    // samtalen, gir derfor kort også med full tilgang, slik som for «Hent nettsider» (se `vurderNettadresse` i
    // src/koblinger/index.ts). Kortet foreslår da ikke full tilgang som løsning.
    const nyttNettsted = (navn === "WebFetch" || navn === "hent_nettside") && !erAlltidTillatt(okt.alltidTillatt, alltidNokkel, arbeidsmappe, navn);
    if (nyttNettsted) kortvalg = { full: false };
    // Et lagret kommandovalg gjelder aldri Claude Codes kommandoer (`erAlltidTillatt`).
    if ((!skjermetKommando && !nyttNettsted && okt.tilgang === "full") || erAlltidTillatt(okt.alltidTillatt, alltidNokkel, arbeidsmappe, navn)) return { godkjent: true };
  }
  const id = crypto.randomUUID();
  let svar: Godkjenningssvar = false;
  if (!tur.signal.aborted) {
    const venter = tur.vent(id, alltidNokkel);
    // Write over en fil som finnes: det som står der nå, så «Vis» kan vise linjene som fjernes og legges til.
    const forrige = navn === "Write" && /^Overskrive /.test(beskrivelse) ? innholdForOverskriving(arbeidsmappe, String(input.file_path ?? "")) : undefined;
    // Uten nøkkel kan «Tillat alltid» ikke lagres, og kortet viser ikke valget (`alltid: false`). En kommando som kan kjøre
    // programmer (`KJORNOKKEL`), får `alltidRisiko` og eventuelle ekstra advarsler (`alltidRisikoFor`): grensesnittet viser
    // da en advarsel før valget sendes.
    // `kallId`: id-en til kallet fra Claude Code, så grensesnittet viser kortet ved det samme steget.
    const kallId = typeof kropp.kallId === "string" && /^[\w-]{1,200}$/.test(kropp.kallId) ? { kallId: kropp.kallId } : {};
    // En filendring gjennom en snarvei: kortet viser filen som faktisk endres.
    const via = endrerFiler(navn) ? snarveiTil(arbeidsmappe, endringssti(input)) : undefined;
    tur.emit({ type: "godkjenning", id, navn, input, beskrivelse, ...(forrige !== undefined ? { forrige } : {}), ...(via ? { snarveiTil: via } : {}), ...kallId, ...(alltidNokkel ? {} : { alltid: false as const }), ...alltidRisikoFor(alltidNokkel, input, arbeidsmappe), ...kortvalg });
    svar = await venter;
  }
  // Vertsnavn i kallet som ikke var godkjent, ble ikke slått opp i DNS før kortet ble vist. Det gjøres nå, før kallet
  // godkjennes. Peker et av dem til denne maskinen eller det lokale nettverket, kjøres ikke kallet, og valget lagres ikke.
  const etterJa: { grunn?: string } = svar === false ? {} : await kontrollEtterJa(navn, input, kallkontekst);
  if (svar === "alltid" && !etterJa.grunn) leggTilAlltid(okt, alltidNokkel, arbeidsmappe, navn, tur.emit);
  const godkjent = svar !== false && !etterJa.grunn;
  tur.emit({ type: "godkjenning_besvart", id, godkjent });
  if (etterJa.grunn) return { godkjent: false, melding: etterJa.grunn };
  return godkjent ? { godkjent: true } : { godkjent: false, melding: AVSLATT_AV_BRUKEREN };
}

/** Største kropp tjenesten tar imot (som i arbeidsflaten): Write sender hele filen. */
const MAKS_KROPP = 20 * 1024 * 1024;
export type McpKoblingsbeskrivelse = Pick<KoblingVerktoy, "definisjon" | "skrivebeskyttet" | "kreverAlltidMenneske">;

/** Hvelvet brukes bare i Leiv-prosessen. MCP får et kontrollert verktøysvar for den aktive samtalen sin. */
export async function interntMcpSvar(
  handling: "sladd" | "koblingskall",
  kropp: Record<string, unknown>,
  tur: Godkjenningstur | undefined,
  fortsattAktiv: () => boolean,
): Promise<{ tekst: string; feil?: boolean; verktoy?: McpKoblingsbeskrivelse[] }> {
  const inaktiv = { tekst: "Samtalen i Leiv er ikke aktiv lenger.", feil: true };
  if (!tur || tur.okt.id !== kropp.okt || tur.signal.aborted || !fortsattAktiv()) return inaktiv;
  try {
    if (handling === "sladd") {
      return typeof kropp.tekst === "string" ? { tekst: sladd(kropp.tekst) } : { tekst: "Verktøysvaret mangler tekst.", feil: true };
    }
    const utvalg = () => ({
      planlagt: Boolean(tur.planlagt), koblinger: tur.planlagt?.koblinger,
      avslatteVerktoy: tur.okt.avslatteVerktoy ?? [], viaLeiv: true,
    });
    if (kropp.liste === true) {
      const verktoy = await koblingsverktoy({ ...utvalg(), signal: tur.signal });
      if (tur.signal.aborted || !fortsattAktiv()) return inaktiv;
      return { tekst: "", verktoy: sladdVerdi(verktoy.map(({ definisjon, skrivebeskyttet, kreverAlltidMenneske }) => ({ definisjon, skrivebeskyttet, kreverAlltidMenneske }))) };
    }
    const navn = String(kropp.navn ?? "");
    const input = objekt(kropp.input);
    const finnVerktoy = () => finnKoblingsverktoy(navn, utvalg());
    const utilgjengelig = { tekst: "Verktøyet er ikke tilgjengelig i denne samtalen.", feil: true };
    if (!(await finnVerktoy())) return utilgjengelig;
    const valg = await vurderInternGodkjenning({ navn, input, kobling: true, kallId: kropp.kallId }, tur);
    if (!valg.godkjent) return { tekst: sladd(valg.melding ?? AVSLATT_AV_BRUKEREN), feil: true };
    const v = await finnVerktoy();
    if (!v) return utilgjengelig;
    if (tur.signal.aborted || !fortsattAktiv()) return inaktiv;
    const svar = await utforKoblingsverktoy(v, input, { planlagt: Boolean(tur.planlagt), arbeidsmappe: tur.arbeidsmappe, signal: tur.signal });
    if (tur.signal.aborted || !fortsattAktiv()) return inaktiv;
    return { tekst: sladd(svar.innhold), feil: svar.feil };
  } catch {
    return { tekst: "Leiv kunne ikke kontrollere verktøysvaret. Innholdet er holdt tilbake.", feil: true };
  }
}

export interface Godkjenningstjeneste {
  /** Adressen MCP-serveren skal bruke (LEIV_URL). */
  url: string;
  /** Nøkkelen MCP-serveren sender i x-leiv-token (LEIV_TOKEN). */
  token: string;
  lukk: () => Promise<void>;
}

/**
 * En midlertidig godkjenningstjeneste for én tur utenfor arbeidsflaten («leiv kjor»). Den svarer bare på
 * POST /api/intern/godkjenning med riktig nøkkel og riktig økt, lytter bare på 127.0.0.1, og avviser forespørsler fra
 * nettsider (Origin eller Sec-Fetch-Site). `tur` gir turen når forespørselen gjelder den aktive økten.
 */
export async function startGodkjenningstjeneste(tur: () => Godkjenningstur | undefined): Promise<Godkjenningstjeneste> {
  const token = crypto.randomBytes(24).toString("base64url");
  registrerHemmelighet(token);
  const svar = (res: http.ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(data));
  };
  const server = http.createServer(async (req, res) => {
    try {
      const oppgitt = req.headers["x-leiv-token"];
      if (!likNokkel(typeof oppgitt === "string" ? oppgitt : undefined, token)) return svar(res, 401, { feil: "Mangler tilgang." });
      // MCP-serveren er et program, ikke en nettside: den sender verken Origin eller Sec-Fetch-Site.
      const nettsted = req.headers["sec-fetch-site"];
      if (req.headers.origin || (nettsted && nettsted !== "none")) return svar(res, 403, { feil: "Ugyldig opprinnelse." });
      const sti = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.method !== "POST" || !["/api/intern/godkjenning", "/api/intern/sladd", "/api/intern/koblingskall", "/api/intern/kommando"].includes(sti)) return svar(res, 404, { feil: "Ukjent adresse." });
      const deler: Buffer[] = [];
      let storrelse = 0;
      for await (const d of req) {
        storrelse += (d as Buffer).length;
        if (storrelse > MAKS_KROPP) return svar(res, 413, { feil: "Forespørselen er for stor." });
        deler.push(d as Buffer);
      }
      let kropp: unknown;
      try {
        kropp = JSON.parse(Buffer.concat(deler).toString("utf8") || "{}");
      } catch {
        return svar(res, 400, { feil: "Innholdet i forespørselen er ikke gyldig JSON." });
      }
      if (!kropp || typeof kropp !== "object" || Array.isArray(kropp)) return svar(res, 400, { feil: "Innholdet i forespørselen må være et JSON-objekt." });
      const k = kropp as Record<string, unknown>;
      const aktiv = tur();
      if (sti !== "/api/intern/godkjenning") {
        if (!aktiv || aktiv.okt.id !== k.okt) return svar(res, 403, { feil: "Nøkkelen gjelder ikke denne samtalen." });
        // Start og slutt på `kjor_kommando` fra MCP-serveren. Her er det ingen «Åpne» som må vente (se server.ts).
        if (sti === "/api/intern/kommando") return svar(res, 200, { ok: true });
        return svar(res, 200, await interntMcpSvar(sti === "/api/intern/sladd" ? "sladd" : "koblingskall", k, aktiv, () => tur()?.signal === aktiv.signal));
      }
      return svar(res, 200, await vurderInternGodkjenning(k, aktiv && aktiv.okt.id === String(k.okt ?? "") ? aktiv : undefined));
    } catch (e) {
      if (!res.headersSent) svar(res, 500, { feil: e instanceof Error ? e.message : String(e) });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    lukk: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
