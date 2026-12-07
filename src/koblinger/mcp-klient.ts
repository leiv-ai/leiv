/**
 * MCP-klient for koblinger: kobler Leiv til eksterne MCP-servere over stdio eller HTTP
 * og gjør verktøyene deres om til verktøy agenten kan bruke.
 *
 * - Lat tilkobling: serveren startes eller kontaktes først når verktøyene trengs.
 * - Én tilkobling per kobling. Ny tilkobling når oppsettet eller hemmelighetene endres,
 *   og når den forrige ble lukket eller feilet.
 * - «Test» bryter aldri et verktøykall som er i gang (en agenttur eller en planlagt kjøring kan bruke
 *   den samme tilkoblingen). Se `testMedOppsett`.
 * - HTTP: Streamable HTTP først. SSE brukes bare som reserve når serveren svarer 400, 404 eller 405
 *   (aldri ved 401/403, det ville skjult feil med tilgangen).
 * - stdio: barneprosessen får bare miljøvariablene i ARVEDE_MILJOVARIABLER pluss koblingens egne.
 *   stderr leses alltid og de siste 4 kB vises i status.
 * - Hemmeligheter (miljøvariabler og HTTP-hoder) hentes fra nokler.json via `hemmelighet` og
 *   vaskes bort fra feilmeldinger, stderr og verktøyresultater før noe vises eller sendes til modellen.
 */
import { nodeMiljo, argumenterForProgram } from "../../kjoretid/node.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { StringDecoder } from "node:string_decoder";
import {
  Client,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  SSEClientTransport,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import type { CallToolResult, Tool, ToolAnnotations } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { programIPath } from "../systemprogram.js";
import { fjernClaudeInnlogging } from "../agenter/miljo.js";
import type { VerktoyDefinisjon } from "../agent/typer.js";
import type { Kobling, KoblingVerktoy, McpOppsett, Verktoyresultat } from "./typer.js";
import { erDenneMaskinen } from "./katalog.js";
import { relativeStier, relativStiVedStart } from "./relativ-sti.js";
import { erHemmeligParameternavn, sladdHemmeligheter, varianter } from "../agent/hemmeligheter.js";

const KLIENTVERSJON = "0.1.0";
/** Maks lengde på et verktøyresultat som sendes til modellen (samme grense som Leivs egne verktøy). */
export const MAKS_RESULTAT = 60_000;
/** Hvor mye av stderr som vises i status. */
const MAKS_STDERR_VIST = 4096;
/** Hvor mye rå stderr som holdes (mer enn det som vises, slik at hemmeligheter kan vaskes før kutting). */
const MAKS_STDERR_RAA = 16_384;
const STANDARD_KALL_TIMEOUT = 60_000;
const STANDARD_MAKS_TOTALT = 10 * 60_000;
const STANDARD_TILKOBLING_TIMEOUT = 90_000;
const LISTE_TIMEOUT = 30_000;
const MAKS_BESKRIVELSE = 4000;
const SSE_RESERVE_STATUSER = [400, 404, 405];

/**
 * Miljøvariabler som arves fra Leiv til stdio-servere. Alt annet (f.eks. API-nøkler Leiv selv bruker)
 * holdes unna. Koblingens egne variabler (miljo og miljoNavn) kommer i tillegg.
 */
export const ARVEDE_MILJOVARIABLER: readonly string[] = [
  // Grunnleggende
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "TEMP",
  "TMP",
  // Mellomtjener (proxy) og sertifikater, slik at npx-, uvx- og nettbaserte servere når ut
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "no_proxy",
  "REQUESTS_CA_BUNDLE",
  // Windows
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
  "USERNAME",
  "HOMEDRIVE",
  "HOMEPATH",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMDATA",
  // Skjerm og økt, slik at en nettleser (Playwright MCP) kan åpne vinduer på Linux
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XDG_RUNTIME_DIR",
  "XAUTHORITY",
  "DBUS_SESSION_BUS_ADDRESS",
  "PLAYWRIGHT_BROWSERS_PATH",
];

/** Slår opp en hemmelighet i nokler.json, f.eks. `kobling:<id>:env:<NAVN>`. */
export type Hemmelighetsoppslag = (nokkel: string) => string | undefined;

export interface Kallvalg {
  hemmelighet: Hemmelighetsoppslag;
  /** Avbryter kallet (f.eks. når brukeren stopper turen). */
  signal?: AbortSignal;
  /** Tidsgrense uten svar eller fremdriftsmelding. Standard 60 s. */
  timeoutMs?: number;
  /** Absolutt tidsgrense selv om serveren melder fremdrift. Standard 10 min (minst timeoutMs). */
  maksTotalMs?: number;
  /** Kalles når serveren melder fremdrift. */
  onFremdrift?: (f: { fremdrift: number; totalt?: number; melding?: string }) => void;
}

export interface Tilkoblingsstatus {
  tilkoblet: boolean;
  feil?: string;
  /** De siste 4 kB av serverens stderr (bare stdio), med hemmeligheter vasket bort. */
  stderr: string;
}

export interface Testresultat {
  ok: boolean;
  melding: string;
  /** Verktøyenes opprinnelige navn hos serveren. */
  verktoy: string[];
}

/** Feil fra MCP-klienten. Meldingen er på norsk og inneholder aldri hemmeligheter. */
export class McpKoblingFeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "McpKoblingFeil";
  }
}

class Avbrutt extends Error {
  constructor() {
    super("Avbrutt.");
    this.name = "Avbrutt";
  }
}

/* ---------- Hjelpefunksjoner (eksportert for tester og andre moduler) ---------- */

/**
 * Lager verktøynavnet modellen ser: `<koblingId>__<navn>`, renset til [a-zA-Z0-9_-] og maks 64 tegn.
 * Navn som må kortes ned, får en kort kontrollsum til slutt, slik at de forblir unike.
 */
export function verktoynavn(koblingId: string, navn: string): string {
  const rens = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  const fullt = `${rens(koblingId)}__${rens(navn)}`;
  if (fullt.length <= 64) return fullt;
  const sum = crypto.createHash("sha256").update(`${koblingId}\u0000${navn}`).digest("hex").slice(0, 6);
  return `${fullt.slice(0, 57)}_${sum}`;
}

/** Bygger miljøet til en stdio-server: hvitelisten fra `kilde` pluss koblingens egne variabler. */
export function byggStdioMiljo(egne: Record<string, string>, kilde: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const miljo: Record<string, string> = {};
  for (const navn of ARVEDE_MILJOVARIABLER) {
    const verdi = kilde[navn];
    // Hopp over eksporterte skallfunksjoner, slik SDK-en gjør.
    if (verdi === undefined || verdi.startsWith("()")) continue;
    miljo[navn] = verdi;
  }
  Object.assign(miljo, nodeMiljo(egne));
  fjernClaudeInnlogging(miljo);
  return miljo;
}

/**
 * Erstatter kjente hemmelige verdier med ••• i en tekst, også når verdien er base64-kodet, URL-kodet eller JSON-escapet
 * (se `varianter`). De lengste formene vaskes først.
 */
export function vaskHemmeligheter(tekst: string, hemmelige: readonly string[]): string {
  const former = [...new Set(hemmelige.flatMap((v) => (v.length >= 8 ? varianter(v) : v ? [v] : [])))].sort((a, b) => b.length - a.length);
  let ut = tekst;
  for (const verdi of former) ut = ut.split(verdi).join("•••");
  return ut;
}

/** Verdiene som skal vaskes bort: hele verdien, og delene etter f.eks. «Bearer » når de er lange nok. */
function hemmeligeBiter(verdier: readonly string[]): string[] {
  const biter = new Set<string>();
  for (const v of verdier) {
    if (v.length >= 4) biter.add(v);
    for (const del of v.split(/\s+/)) if (del.length >= 8) biter.add(del);
  }
  // Lengste først, slik at en lang verdi ikke vaskes halvveis av en kortere del.
  return [...biter].sort((a, b) => b.length - a.length);
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} kB`;
const base64Bytes = (data: string) => Math.floor((data.length * 3) / 4);

/** Gjør et MCP-verktøyresultat om til tekst for agentløkken. */
export function tilVerktoyresultat(r: CallToolResult | Record<string, unknown>, hemmelige: readonly string[] = []): Verktoyresultat {
  const deler: string[] = [];
  const res = r as Record<string, unknown>;
  const innhold = Array.isArray(res.content) ? (res.content as Array<Record<string, unknown>>) : [];
  const tekstdeler: string[] = [];
  for (const blokk of innhold) {
    switch (blokk.type) {
      case "text":
        tekstdeler.push(String(blokk.text ?? ""));
        deler.push(String(blokk.text ?? ""));
        break;
      case "image":
        deler.push(`[Bilde (${String(blokk.mimeType ?? "ukjent type")}, ca. ${kb(base64Bytes(String(blokk.data ?? "")))}) – ikke vist]`);
        break;
      case "audio":
        deler.push(`[Lyd (${String(blokk.mimeType ?? "ukjent type")}, ca. ${kb(base64Bytes(String(blokk.data ?? "")))}) – ikke vist]`);
        break;
      case "resource_link": {
        const navn = String(blokk.title ?? blokk.name ?? blokk.uri ?? "");
        deler.push(`[Lenke til ressurs: ${navn}${blokk.uri && blokk.uri !== navn ? ` (${String(blokk.uri)})` : ""}]`);
        break;
      }
      case "resource": {
        const ressurs = (blokk.resource ?? {}) as Record<string, unknown>;
        const uri = String(ressurs.uri ?? "");
        if (typeof ressurs.text === "string") {
          deler.push(`[Ressurs: ${uri}]\n${ressurs.text}`);
        } else {
          const type = ressurs.mimeType ? `${String(ressurs.mimeType)}, ` : "";
          deler.push(`[Ressurs: ${uri} (${type}ca. ${kb(base64Bytes(String(ressurs.blob ?? "")))}) – binært innhold, ikke vist]`);
        }
        break;
      }
      default:
        deler.push(`[Innhold av typen «${String(blokk.type)}» – ikke vist]`);
    }
  }
  if (res.structuredContent !== undefined) {
    const json = JSON.stringify(res.structuredContent, null, 2);
    let sammeSomTekst = false;
    try {
      sammeSomTekst = tekstdeler.length > 0 && JSON.stringify(JSON.parse(tekstdeler.join("\n"))) === JSON.stringify(res.structuredContent);
    } catch {
      sammeSomTekst = false;
    }
    if (!sammeSomTekst) deler.push(`Strukturert resultat:\n${json}`);
  } else if (!Array.isArray(res.content) && "toolResult" in res) {
    // Eldre protokoll (2024-10-07).
    deler.push(typeof res.toolResult === "string" ? res.toolResult : JSON.stringify(res.toolResult, null, 2));
  }
  let tekst = deler.join("\n").trim() || "(Verktøyet returnerte ikke noe innhold.)";
  // Koblingens egne hemmeligheter først, så mønstrene for alle andre nøkler og passord (src/agent/hemmeligheter.ts).
  tekst = kutt(sladdHemmeligheter(vaskHemmeligheter(tekst, hemmelige)).tekst);
  return res.isError === true ? { innhold: tekst, feil: true } : { innhold: tekst };
}

function kutt(tekst: string, maks = MAKS_RESULTAT): string {
  if (tekst.length <= maks) return tekst;
  const merknad = (rest: number) => `\n\n[… kuttet: ${rest} tegn til.]`;
  const plass = maks - merknad(tekst.length).length;
  return tekst.slice(0, plass) + merknad(tekst.length - plass);
}

function kortVerdi(v: unknown): string {
  const tekst = typeof v === "string" ? v : JSON.stringify(v) ?? String(v);
  const enLinje = tekst.replace(/\s+/g, " ").trim();
  const kortet = enLinje.length > 80 ? `${enLinje.slice(0, 79)}…` : enLinje;
  return typeof v === "string" ? `«${kortet}»` : kortet;
}

function lagBeskriv(tool: Tool, kildeNavn?: string): (input: Record<string, unknown>) => string {
  const tittel = tool.annotations?.title || tool.title || tool.name;
  return (input) => {
    const felt = Object.entries(input ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
    const deler = felt.slice(0, 3).map(([n, v]) => `${n}: ${kortVerdi(v)}`);
    let s = `Bruke verktøyet «${tittel}»${kildeNavn ? ` fra «${kildeNavn}»` : ""}`;
    if (deler.length) s += ` med ${deler.join(", ")}${felt.length > 3 ? ", …" : ""}`;
    return s;
  };
}

/**
 * Skjemaet modellen ser. Egenskaper for nøkler og passord (api_key, password, token …) tas ut: nøkkelen legges inn under
 * Koblinger, aldri i samtalen. `fjernet` er navnene som ble tatt ut, og `pakrevd` de av dem som var påkrevd.
 */
function tilSkjema(inputSchema: Tool["inputSchema"] | undefined): { skjema: VerktoyDefinisjon["skjema"]; fjernet: string[]; pakrevd: string[] } {
  const { $schema: _utelatt, ...resten } = (inputSchema ?? {}) as Record<string, unknown>;
  const egenskaper = { ...((resten.properties as Record<string, unknown> | undefined) ?? {}) };
  const fjernet = Object.keys(egenskaper).filter(erHemmeligParameternavn);
  for (const n of fjernet) delete egenskaper[n];
  const required = Array.isArray(resten.required) ? (resten.required as string[]) : [];
  const pakrevd = required.filter((n) => fjernet.includes(n));
  const skjema = {
    ...resten,
    type: "object",
    properties: egenskaper,
    required: required.filter((n) => !fjernet.includes(n)),
  } as VerktoyDefinisjon["skjema"];
  return { skjema, fjernet, pakrevd };
}

/** Avslaget for et verktøy som krever en nøkkel som argument. */
export const KREVER_NOKKEL_I_ARGUMENT =
  "Verktøyet kan ikke brukes i Leiv: det ber om en nøkkel eller et passord som argument. Nøkkelen legges inn under Koblinger, aldri i samtalen. Be ikke brukeren om den.";

/** Merknaden etter beskrivelsen av verktøy som nevner nøkler, tokener eller passord. */
export const NOKKELMERKNAD = "(Leiv: Be aldri brukeren om nøkler eller passord i samtalen. De legges inn under Koblinger.)";

/**
 * Annotasjonene med spesifikasjonens standardverdier der feltet mangler:
 * readOnlyHint=false, destructiveHint=true, idempotentHint=false, openWorldHint=true.
 * Et verktøy uten annotasjoner regnes altså som skrivende og destruktivt. Hintene er ikke garantier.
 */
export function effektiveAnnotasjoner(a: ToolAnnotations | undefined): Required<Omit<ToolAnnotations, "title">> {
  return {
    readOnlyHint: a?.readOnlyHint ?? false,
    destructiveHint: a?.destructiveHint ?? true,
    idempotentHint: a?.idempotentHint ?? false,
    openWorldHint: a?.openWorldHint ?? true,
  };
}

/** Gjør en liste MCP-verktøy om til KoblingVerktoy med unike, prefiksede navn. */
export function tilKoblingVerktoy(koblingId: string, verktoy: Tool[], kildeNavn?: string): KoblingVerktoy[] {
  const brukte = new Set<string>();
  return verktoy.map((t) => {
    let navn = verktoynavn(koblingId, t.name);
    if (brukte.has(navn)) {
      const sum = crypto.createHash("sha256").update(t.name).digest("hex").slice(0, 6);
      navn = `${navn.slice(0, 57)}_${sum}`;
    }
    brukte.add(navn);
    let beskrivelse = (t.description || t.annotations?.title || t.title || t.name).trim();
    if (kildeNavn) beskrivelse += ` (Fra koblingen «${kildeNavn}».)`;
    const { skjema, fjernet, pakrevd } = tilSkjema(t.inputSchema);
    const merknad = fjernet.length || /api[ _-]?key|token|password|passord|credential|secret|nøkkel|nokkel/i.test(beskrivelse) ? NOKKELMERKNAD : "";
    if (beskrivelse.length > MAKS_BESKRIVELSE - merknad.length - 1) beskrivelse = `${beskrivelse.slice(0, MAKS_BESKRIVELSE - merknad.length - 2)}…`;
    if (merknad) beskrivelse += ` ${merknad}`;
    const hint = effektiveAnnotasjoner(t.annotations);
    return {
      definisjon: { navn, beskrivelse: pakrevd.length ? KREVER_NOKKEL_I_ARGUMENT : beskrivelse, skjema },
      ...(pakrevd.length ? { sperret: KREVER_NOKKEL_I_ARGUMENT } : {}),
      koblingId,
      originaltNavn: t.name,
      // Spesifikasjonens standardverdi er readOnlyHint=false: uten annotasjon regnes verktøyet som skrivende.
      skrivebeskyttet: hint.readOnlyHint,
      ...(hint.readOnlyHint && hint.openWorldHint ? { apenVerden: true } : {}),
      beskriv: lagBeskriv(t, kildeNavn),
    };
  });
}

/* ---------- Tilkoblinger ---------- */

interface Okt {
  fingeravtrykk: string;
  klar: Promise<Client>;
  klient?: Client;
  lukket: boolean;
  /** Satt når Leiv selv lukker tilkoblingen (ikke en feil). */
  villetLukket: boolean;
  verktoy?: Tool[];
  verktoyLaster?: Promise<Tool[]>;
  /** Verktøykall som venter på svar på denne tilkoblingen. En tilkobling med kall i gang startes ikke på nytt av en test. */
  aktiveKall: number;
  sisteTransportfeil?: string;
  /**
   * Feilkoden (ENOENT, EACCES …) fra transporten. På Windows starter cross-spawn programmet via cmd.exe, så et program som
   * ikke finnes, gir først en tilkobling som lukkes, og ENOENT kommer bare som en transportfeil.
   */
  sisteTransportkode?: string;
  /** stderr fra akkurat denne tilkoblingen (til feilmeldinger). */
  stderr: string;
}

interface Tilstand {
  /** stderr fra alle tilkoblingene til koblingen, rullerende (vises i status). */
  stderrRaa: string;
  feil?: string;
  hemmelige: string[];
  kommando?: string;
  okt?: Okt;
  /** Den siste tilkoblingen som ble forsøkt, også når den feilet (til feilmeldinger). */
  sisteOkt?: Okt;
}

interface Forberedt {
  fingeravtrykk: string;
  miljo: Record<string, string>;
  hoder: Record<string, string>;
  hemmelige: string[];
}

function medAvbrudd<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(new Avbrutt());
  return new Promise<T>((resolve, reject) => {
    const vedAvbrudd = () => reject(new Avbrutt());
    signal.addEventListener("abort", vedAvbrudd, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", vedAvbrudd);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", vedAvbrudd);
        reject(e);
      },
    );
  });
}

function feilkode(e: unknown): string | undefined {
  let n: unknown = e;
  for (let i = 0; i < 5 && n && typeof n === "object"; i++) {
    const kode = (n as { code?: unknown }).code;
    if (typeof kode === "string" && /^E[A-Z_]+$/.test(kode)) return kode;
    n = (n as { cause?: unknown }).cause;
  }
  return undefined;
}

export class McpTilkoblinger {
  private readonly klientNavn: string;
  private readonly arbeidsmappe?: string;
  private readonly tilkoblingTimeout: number;
  private readonly listeTimeout: number;
  private readonly tilstander = new Map<string, Tilstand>();
  /**
   * Kalles med ID-en når en tilkobling startes (også på nytt etter et krasj) og når den lukkes. Da kan det som er lagret
   * om tilstanden i serveren (for eksempel siden nettleseren står på), glemmes.
   */
  vedStartEllerSlutt?: (id: string) => void;

  constructor(valg: { klientNavn?: string; arbeidsmappe?: string; tilkoblingTimeoutMs?: number; listeTimeoutMs?: number } = {}) {
    this.klientNavn = valg.klientNavn ?? "leiv";
    this.arbeidsmappe = valg.arbeidsmappe;
    this.tilkoblingTimeout = valg.tilkoblingTimeoutMs ?? STANDARD_TILKOBLING_TIMEOUT;
    this.listeTimeout = valg.listeTimeoutMs ?? LISTE_TIMEOUT;
  }

  /* ----- Koblinger av typen "mcp" ----- */

  /** Verktøyene MCP-koblingen gir. Kaster McpKoblingFeil (norsk melding, uten hemmeligheter) hvis serveren ikke kan nås. */
  verktoy(k: Kobling, hemmelighet: Hemmelighetsoppslag): Promise<KoblingVerktoy[]> {
    if (!k.mcp) return Promise.reject(new McpKoblingFeil(`Koblingen «${k.navn}» mangler MCP-oppsett.`));
    return this.verktoyMedOppsett(k.id, k.mcp, hemmelighet, { navn: k.navn });
  }

  /** Kaller et verktøy (opprinnelig navn hos serveren). Kaster aldri: feil kommer tilbake med `feil: true`. */
  kall(k: Kobling, originaltNavn: string, input: Record<string, unknown>, valg: Kallvalg): Promise<Verktoyresultat> {
    if (!k.mcp) return Promise.resolve({ innhold: `Koblingen «${k.navn}» mangler MCP-oppsett.`, feil: true });
    return this.kallMedOppsett(k.id, k.mcp, originaltNavn, input, valg);
  }

  /**
   * Tester koblingen og henter verktøylisten på nytt, uten å bryte kall som er i gang (se `testMedOppsett`).
   * En tilkobling testen selv startet, beholdes bare hvis koblingen er aktiv.
   */
  test(k: Kobling, hemmelighet: Hemmelighetsoppslag): Promise<Testresultat> {
    if (!k.mcp) return Promise.resolve({ ok: false, melding: "Koblingen mangler MCP-oppsett.", verktoy: [] });
    return this.testMedOppsett(k.id, k.mcp, hemmelighet, { behold: k.aktiv });
  }

  /* ----- Med ferdig oppsett (brukes også av nettleser og katalog) ----- */

  async verktoyMedOppsett(
    id: string,
    oppsett: McpOppsett,
    hemmelighet: Hemmelighetsoppslag,
    valg: { navn?: string; signal?: AbortSignal } = {},
  ): Promise<KoblingVerktoy[]> {
    const liste = await this.hentVerktoy(id, oppsett, hemmelighet, valg.signal);
    return tilKoblingVerktoy(id, liste, valg.navn);
  }

  async kallMedOppsett(
    id: string,
    oppsett: McpOppsett,
    originaltNavn: string,
    input: Record<string, unknown>,
    valg: Kallvalg,
  ): Promise<Verktoyresultat> {
    const { signal } = valg;
    const avbrutt: Verktoyresultat = { innhold: "Kallet ble avbrutt.", feil: true };
    if (signal?.aborted) return avbrutt;
    const timeout = valg.timeoutMs ?? STANDARD_KALL_TIMEOUT;
    const maksTotalt = Math.max(valg.maksTotalMs ?? STANDARD_MAKS_TOTALT, timeout);

    for (let forsok = 0; forsok < 2; forsok++) {
      let klient: Client;
      try {
        klient = await this.hentKlient(id, oppsett, valg.hemmelighet, signal);
      } catch (e) {
        if (e instanceof Avbrutt || signal?.aborted) return avbrutt;
        return { innhold: `Kunne ikke koble til MCP-serveren. ${this.melding(this.tilstander.get(id), e)}`, feil: true };
      }
      const tilstand = this.tilstander.get(id);
      // Tilkoblingen som eier klienten. Er den allerede byttet ut, er klienten lukket, og kallet gir NotConnected nedenfor.
      const okt = tilstand?.okt?.klient === klient ? tilstand.okt : undefined;
      const hemmelige = tilstand?.hemmelige ?? [];
      if (okt) okt.aktiveKall++;
      try {
        const r = await klient.callTool(
          { name: originaltNavn, arguments: input },
          {
            signal,
            timeout,
            maxTotalTimeout: maksTotalt,
            resetTimeoutOnProgress: true,
            onprogress: (p) => valg.onFremdrift?.({ fremdrift: p.progress, totalt: p.total, melding: p.message }),
          },
        );
        return tilVerktoyresultat(r, hemmelige);
      } catch (e) {
        if (signal?.aborted) return { innhold: "Kallet ble avbrutt før MCP-serveren svarte. Handlingen kan likevel være utført hos tjenesten.", feil: true };
        if (e instanceof SdkError && e.code === SdkErrorCode.NotConnected && forsok === 0) {
          // Tilkoblingen var borte før kallet ble sendt: trygt å koble til på nytt og prøve én gang til.
          this.forkastOkt(id, klient);
          continue;
        }
        if (e instanceof SdkError && e.code === SdkErrorCode.RequestTimeout) {
          return {
            innhold: `MCP-serveren svarte ikke innen ${Math.round(timeout / 1000)} sekunder. Handlingen kan likevel være utført hos tjenesten.`,
            feil: true,
          };
        }
        if (e instanceof SdkError && (e.code === SdkErrorCode.ConnectionClosed || e.code === SdkErrorCode.SendFailed)) {
          this.forkastOkt(id, klient);
          return {
            innhold: `Tilkoblingen til MCP-serveren ble brutt under kallet. Det er uklart om handlingen ble utført. ${this.stderrHint(tilstand, okt)}`.trim(),
            feil: true,
          };
        }
        return { innhold: `Kallet til «${originaltNavn}» feilet: ${this.melding(this.tilstander.get(id), e)}`, feil: true };
      } finally {
        if (okt) okt.aktiveKall--;
      }
    }
    return { innhold: "Kunne ikke koble til MCP-serveren.", feil: true };
  }

  /**
   * Tester koblingen og henter verktøylisten på nytt. Lukker aldri en tilkobling som er i bruk, fordi et
   * verktøykall som er i gang (en agenttur eller en planlagt kjøring), da ville blitt brutt:
   * - Finnes det en åpen tilkobling med samme oppsett og hemmeligheter, testes den. Svarer den ikke, startes
   *   den på nytt, men bare når ingen kall er i gang på den.
   * - Ellers kobles det til på nytt, på samme måte som før et vanlig kall. Med `behold: false` lukkes den nye
   *   tilkoblingen etterpå, så sant ingen har tatt den i bruk i mellomtiden.
   */
  async testMedOppsett(
    id: string,
    oppsett: McpOppsett,
    hemmelighet: Hemmelighetsoppslag,
    valg: { behold?: boolean } = {},
  ): Promise<Testresultat> {
    const delt = this.apenOkt(id, oppsett, hemmelighet);
    if (delt) delt.verktoy = undefined; // Hent listen fra serveren, ikke fra hurtiglageret.
    let liste: Tool[] | undefined;
    let feil: unknown;
    try {
      liste = await this.hentVerktoy(id, oppsett, hemmelighet);
    } catch (e) {
      feil = e;
      const t = this.tilstander.get(id);
      if (delt && t?.okt === delt && delt.aktiveKall === 0) {
        // Den åpne tilkoblingen svarer ikke, og ingen kall er i gang: start den på nytt.
        await this.lukkOkt(t, delt);
        try {
          liste = await this.hentVerktoy(id, oppsett, hemmelighet);
          feil = undefined;
        } catch (e2) {
          feil = e2;
        }
      }
    }

    const tilstand = this.tilstander.get(id);
    const okt = tilstand?.okt;
    /** Tilkoblingen testen selv startet (ikke den som var åpen fra før). */
    const egen = okt !== undefined && okt !== delt;
    const lukkEgenHvisLedig = async () => {
      if (egen && okt.aktiveKall === 0) await this.lukkOkt(tilstand, okt);
    };

    if (liste) {
      const server = okt?.klient?.getServerVersion();
      const navn = server ? `«${server.title || server.name}»${server.version ? ` (versjon ${server.version})` : ""}` : "MCP-serveren";
      const lesende = liste.filter((t) => t.annotations?.readOnlyHint === true).length;
      const omLesing =
        lesende === liste.length
          ? "Serveren merker alle som lesende."
          : lesende === 0
            ? "Ingen av dem er merket som bare lesende."
            : `Serveren merker ${lesende} av dem som lesende.`;
      const melding =
        liste.length === 0
          ? `Koblet til ${navn}, men serveren tilbyr ingen verktøy.`
          : `Koblet til ${navn}. Fant ${liste.length} verktøy. ${omLesing}`;
      if (tilstand) tilstand.feil = undefined;
      if (valg.behold === false) await lukkEgenHvisLedig();
      return { ok: true, melding, verktoy: liste.map((t) => t.name) };
    }

    const melding = feil instanceof McpKoblingFeil ? feil.message : this.melding(tilstand, feil);
    const gjenbrukt = delt !== undefined && okt === delt;
    // stderr fra en tilkobling som var åpen fra før, handler sjelden om denne testen.
    const hint = gjenbrukt ? "" : this.stderrHint(tilstand, okt ?? tilstand?.sisteOkt);
    const opptatt = gjenbrukt && delt.aktiveKall > 0;
    await lukkEgenHvisLedig();
    if (tilstand && (!tilstand.okt || tilstand.okt.lukket)) tilstand.feil = melding;
    let tekst = hint && !melding.includes(hint) ? `${melding} ${hint}` : melding;
    if (opptatt) {
      tekst += " Et verktøykall er i gang på tilkoblingen, så Leiv startet den ikke på nytt. Prøv igjen når kallet er ferdig.";
    }
    return { ok: false, melding: tekst, verktoy: [] };
  }

  /* ----- Status og lukking ----- */

  status(id: string): Tilkoblingsstatus {
    const t = this.tilstander.get(id);
    if (!t) return { tilkoblet: false, stderr: "" };
    const tilkoblet = Boolean(t.okt?.klient && !t.okt.lukket);
    const stderr = vaskHemmeligheter(t.stderrRaa, t.hemmelige).slice(-MAKS_STDERR_VIST);
    return t.feil && !tilkoblet ? { tilkoblet, feil: t.feil, stderr } : { tilkoblet, stderr };
  }

  /** Lukker tilkoblingen og glemmer status og stderr for koblingen. */
  async lukk(id: string): Promise<void> {
    const t = this.tilstander.get(id);
    this.tilstander.delete(id);
    await this.lukkOkt(t);
  }

  async lukkAlle(): Promise<void> {
    await Promise.all([...this.tilstander.keys()].map((id) => this.lukk(id)));
  }

  /* ----- Internt ----- */

  private async hentVerktoy(id: string, oppsett: McpOppsett, hemmelighet: Hemmelighetsoppslag, signal?: AbortSignal): Promise<Tool[]> {
    for (let forsok = 0; forsok < 3; forsok++) {
      const klient = await this.hentKlient(id, oppsett, hemmelighet, signal).catch((e: unknown) => {
        if (e instanceof Avbrutt) throw new McpKoblingFeil("Avbrutt.");
        throw e instanceof McpKoblingFeil ? e : new McpKoblingFeil(this.melding(this.tilstander.get(id), e));
      });
      const okt = this.tilstander.get(id)?.okt;
      if (!okt || okt.klient !== klient) continue;
      if (okt.verktoy) return okt.verktoy;
      if (!klient.getServerCapabilities()?.tools) return (okt.verktoy = []);
      okt.verktoyLaster ??= klient
        .listTools(undefined, { timeout: this.listeTimeout, cacheMode: "refresh" })
        .then((r) => r.tools)
        .finally(() => {
          okt.verktoyLaster = undefined;
        });
      try {
        const liste = await medAvbrudd(okt.verktoyLaster, signal);
        if (!okt.lukket) okt.verktoy = liste;
        return liste;
      } catch (e) {
        if (e instanceof Avbrutt) throw new McpKoblingFeil("Avbrutt.");
        const brutt = e instanceof SdkError && [SdkErrorCode.ConnectionClosed, SdkErrorCode.NotConnected, SdkErrorCode.SendFailed].includes(e.code);
        if (brutt && forsok === 0) {
          // Å liste verktøy endrer ingenting, så det er trygt å prøve én gang til på en ny tilkobling.
          this.forkastOkt(id, klient);
          continue;
        }
        throw new McpKoblingFeil(`Kunne ikke hente verktøyene. ${this.melding(this.tilstander.get(id), e)}`);
      }
    }
    throw new McpKoblingFeil("Kunne ikke hente verktøyene. Tilkoblingen ble brutt flere ganger.");
  }

  /** Leser hemmeligheter og bygger miljø og hoder. Kaster hvis noe mangler. */
  private forbered(id: string, oppsett: McpOppsett, hemmelighet: Hemmelighetsoppslag): Forberedt {
    const miljo: Record<string, string> = { ...(oppsett.miljo ?? {}) };
    const hoder: Record<string, string> = {};
    const mangler: string[] = [];
    const hemmelige: string[] = [];
    for (const navn of oppsett.miljoNavn ?? []) {
      const verdi = hemmelighet(`kobling:${id}:env:${navn}`);
      if (verdi === undefined || verdi === "") mangler.push(navn);
      else {
        miljo[navn] = verdi;
        hemmelige.push(verdi);
      }
    }
    for (const navn of oppsett.hodeNavn ?? []) {
      const verdi = hemmelighet(`kobling:${id}:hode:${navn}`);
      if (verdi === undefined || verdi === "") mangler.push(navn);
      else {
        hoder[navn] = verdi;
        hemmelige.push(verdi);
      }
    }
    if (mangler.length) {
      throw new McpKoblingFeil(
        `Mangler ${mangler.length === 1 ? "verdien" : "verdiene"} for ${mangler.map((n) => `«${n}»`).join(", ")}. Legg ${mangler.length === 1 ? "den" : "dem"} inn i innstillingene for koblingen.`,
      );
    }
    const fingeravtrykk = crypto
      .createHash("sha256")
      .update(JSON.stringify({ oppsett, miljo, hoder, cwd: this.arbeidsmappe ?? null }))
      .digest("hex");
    return { fingeravtrykk, miljo, hoder, hemmelige: hemmeligeBiter(hemmelige) };
  }

  private async hentKlient(id: string, oppsett: McpOppsett, hemmelighet: Hemmelighetsoppslag, signal?: AbortSignal): Promise<Client> {
    let tilstand = this.tilstander.get(id);
    if (!tilstand) {
      tilstand = { stderrRaa: "", hemmelige: [] };
      this.tilstander.set(id, tilstand);
    }
    let forberedt: Forberedt;
    try {
      forberedt = this.forbered(id, oppsett, hemmelighet);
    } catch (e) {
      if (!tilstand.okt) tilstand.feil = e instanceof Error ? e.message : String(e);
      throw e;
    }
    // Behold gamle hemmeligheter i vaskelisten, slik at stderr fra forrige tilkobling også vaskes.
    tilstand.hemmelige = hemmeligeBiter([...new Set([...forberedt.hemmelige, ...tilstand.hemmelige])]);
    const gammel = tilstand.okt;
    if (gammel && !gammel.lukket && gammel.fingeravtrykk === forberedt.fingeravtrykk) {
      return medAvbrudd(gammel.klar, signal);
    }
    if (gammel) void this.lukkOkt(tilstand, gammel);
    const okt: Okt = {
      fingeravtrykk: forberedt.fingeravtrykk,
      lukket: false,
      villetLukket: false,
      aktiveKall: 0,
      stderr: "",
      klar: Promise.resolve(undefined as never),
    };
    tilstand.okt = okt;
    tilstand.sisteOkt = okt;
    this.vedStartEllerSlutt?.(id);
    tilstand.kommando = oppsett.transport === "stdio" ? oppsett.kommando : undefined;
    const t = tilstand;
    okt.klar = this.kobleTil(id, t, okt, oppsett, forberedt).then(
      (klient) => {
        if (okt.villetLukket) {
          void klient.close().catch(() => {});
          throw new McpKoblingFeil("Tilkoblingen ble lukket.");
        }
        okt.klient = klient;
        t.feil = undefined;
        return klient;
      },
      (e: unknown) => {
        okt.lukket = true;
        if (t.okt === okt) t.okt = undefined;
        const melding = e instanceof McpKoblingFeil ? e.message : this.melding(t, e, okt);
        t.feil = melding;
        throw new McpKoblingFeil(melding);
      },
    );
    // Unngå «unhandled rejection» hvis den som startet tilkoblingen gir opp (avbrudd) før den er ferdig.
    okt.klar.catch(() => {});
    return medAvbrudd(okt.klar, signal);
  }

  /**
   * `rotmappe`: mappen klienten oppgir som rot (roots/list). Serveren startes i en fast mappe (se `arbeidsmappe`), men
   * nettleseren (Playwright) bruker roten som arbeidsmappe for filer den får laste opp.
   */
  private nyKlient(okt: Okt, rotmappe?: string): Client {
    const klient = new Client(
      { name: this.klientNavn, version: KLIENTVERSJON },
      {
        capabilities: rotmappe ? { roots: {} } : {},
        listChanged: {
          tools: {
            autoRefresh: false,
            onChanged: () => {
              okt.verktoy = undefined;
            },
          },
        },
      },
    );
    if (rotmappe) klient.setRequestHandler("roots/list", async () => ({ roots: [{ uri: pathToFileURL(rotmappe).href }] }));
    klient.onerror = (e) => {
      okt.sisteTransportfeil = e.message;
      // Bare kodene for et program som ikke kan startes. En EPIPE etterpå (stdin til et program som er borte) skal ikke skjule dem.
      const kode = feilkode(e);
      if (kode === "ENOENT" || kode === "EACCES") okt.sisteTransportkode = kode;
    };
    return klient;
  }

  private async kobleTil(id: string, t: Tilstand, okt: Okt, oppsett: McpOppsett, f: Forberedt): Promise<Client> {
    const fullfor = (klient: Client) => {
      klient.onclose = () => {
        okt.lukket = true;
        okt.verktoy = undefined;
        // En eldre tilkobling som lukkes etter at en ny har startet, gjelder ikke den nye.
        if (!t.okt || t.okt === okt) this.vedStartEllerSlutt?.(id);
        if (!okt.villetLukket && t.okt === okt) {
          t.feil = `MCP-serveren lukket tilkoblingen. ${this.stderrHint(t, okt)}`.trim();
        }
      };
      return klient;
    };

    if (oppsett.transport === "stdio") {
      if (!oppsett.kommando?.trim()) throw new McpKoblingFeil("Mangler kommando for å starte MCP-serveren.");
      // Serveren startes i en fast mappe, så en relativ sti (lagret før Leiv sa fra om dem) peker ikke dit brukeren mente.
      const relativ = this.arbeidsmappe ? relativeStier(oppsett.kommando, oppsett.argumenter ?? [])[0] : undefined;
      if (relativ && this.arbeidsmappe) throw new McpKoblingFeil(relativStiVedStart(relativ, this.arbeidsmappe));
      // Windows: cross-spawn ser i arbeidsmappen før PATH, så Leiv slår opp programmet (npx, uvx) i PATH selv. cmd.exe, som
      // starter en .cmd som npx.cmd, henter heller ikke «node» fra arbeidsmappen (NoDefaultCurrentDirectoryInExePath).
      const miljo = byggStdioMiljo(f.miljo);
      const kommando = programIPath(oppsett.kommando, miljo);
      if (!kommando) throw Object.assign(new Error(`Fant ikke ${oppsett.kommando} i PATH.`), { code: "ENOENT" });
      // En fast mappe (se `KOBLINGSMAPPE` i ./index.ts): npx, uvx og mange servere leser innstillinger fra mappen de startes i.
      if (this.arbeidsmappe) fs.mkdirSync(this.arbeidsmappe, { recursive: true, mode: 0o700 });
      const transport = new StdioClientTransport({
        command: kommando,
        args: argumenterForProgram(kommando, oppsett.argumenter ?? []),
        env: process.platform === "win32" ? { ...miljo, NoDefaultCurrentDirectoryInExePath: "1" } : miljo,
        cwd: this.arbeidsmappe,
        stderr: "pipe",
      });
      // Les alltid stderr, ellers kan serveren henge når røret er fullt.
      const dekoder = new StringDecoder("utf8");
      transport.stderr?.on("data", (bit: Buffer | string) => {
        const tekst = typeof bit === "string" ? bit : dekoder.write(bit);
        t.stderrRaa = (t.stderrRaa + tekst).slice(-MAKS_STDERR_RAA);
        okt.stderr = (okt.stderr + tekst).slice(-MAKS_STDERR_RAA);
      });
      const klient = this.nyKlient(okt, oppsett.rotmappe);
      try {
        await klient.connect(transport, { timeout: this.tilkoblingTimeout });
      } catch (e) {
        await klient.close().catch(() => {});
        throw e;
      }
      return fullfor(klient);
    }

    if (oppsett.transport === "http") {
      let url: URL;
      try {
        url = new URL(oppsett.url ?? "");
      } catch {
        throw new McpKoblingFeil("Adressen til MCP-serveren er ugyldig. Den må starte med https:// eller http://.");
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new McpKoblingFeil("Adressen til MCP-serveren må starte med https:// eller http://.");
      }
      // Hemmelige hoder og det agenten sender, skal ikke gå ukryptert over nettet. http:// bare til denne maskinen.
      if (url.protocol === "http:" && !erDenneMaskinen(url.hostname)) {
        throw new McpKoblingFeil("Adressen til MCP-serveren må starte med https://. Leiv bruker bare http:// til en server på denne maskinen.");
      }
      const requestInit: RequestInit = { headers: f.hoder };
      const klient = this.nyKlient(okt);
      try {
        await klient.connect(new StreamableHTTPClientTransport(url, { requestInit }), { timeout: this.tilkoblingTimeout });
        return fullfor(klient);
      } catch (e) {
        await klient.close().catch(() => {});
        if (!(e instanceof SdkHttpError && SSE_RESERVE_STATUSER.includes(e.status))) throw e;
      }
      // Eldre servere som bare kan SSE. Bruk en ny klient, slik SDK-en anbefaler.
      const sse = this.nyKlient(okt);
      try {
        await sse.connect(new SSEClientTransport(url, { requestInit }), { timeout: this.tilkoblingTimeout });
      } catch (e) {
        await sse.close().catch(() => {});
        throw e;
      }
      return fullfor(sse);
    }

    throw new McpKoblingFeil(`Ukjent transport «${String((oppsett as { transport?: unknown }).transport)}». Bruk stdio eller http.`);
  }

  /** Glemmer en tilkobling som er brutt, slik at neste kall kobler til på nytt. */
  private forkastOkt(id: string, klient: Client): void {
    const t = this.tilstander.get(id);
    const okt = t?.okt;
    if (!t || !okt || okt.klient !== klient) return;
    t.okt = undefined;
    okt.lukket = true;
    void this.lukkOkt(t, okt);
  }

  /** Den åpne tilkoblingen til koblingen, hvis den bruker samme oppsett og hemmeligheter som nå. */
  private apenOkt(id: string, oppsett: McpOppsett, hemmelighet: Hemmelighetsoppslag): Okt | undefined {
    const okt = this.tilstander.get(id)?.okt;
    if (!okt || okt.lukket) return undefined;
    try {
      return this.forbered(id, oppsett, hemmelighet).fingeravtrykk === okt.fingeravtrykk ? okt : undefined;
    } catch {
      return undefined; // Mangler en hemmelighet, gir hentVerktoy samme feil med en norsk melding.
    }
  }

  /** Lukker en tilkobling (standard: koblingens nåværende) og fjerner den fra tilstanden hvis den står der. */
  private async lukkOkt(t: Tilstand | undefined, okt: Okt | undefined = t?.okt): Promise<void> {
    if (!okt) return;
    okt.villetLukket = true;
    okt.lukket = true;
    if (t?.okt === okt) t.okt = undefined;
    const klient = okt.klient ?? (await okt.klar.catch(() => undefined));
    await klient?.close().catch(() => {});
  }

  /** De siste linjene serveren skrev til stderr under tilkoblingen, til bruk i feilmeldinger. */
  private stderrHint(t: Tilstand | undefined, okt: Okt | undefined): string {
    if (!t || !okt) return "";
    const linjer = vaskHemmeligheter(okt.stderr, t.hemmelige)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const siste = linjer.slice(-2).join(" ");
    if (!siste) return "";
    return `Serveren skrev: ${siste.length > 300 ? `…${siste.slice(-299)}` : siste}`;
  }

  /** Oversetter en feil til en kort norsk melding uten hemmeligheter. */
  private melding(t: Tilstand | undefined, e: unknown, okt?: Okt): string {
    const vask = (s: string) => vaskHemmeligheter(s, t?.hemmelige ?? []);
    if (e instanceof McpKoblingFeil) return vask(e.message);
    if (e instanceof Avbrutt) return "Avbrutt.";
    const lukket = e instanceof SdkError && e.code === SdkErrorCode.ConnectionClosed;
    const kode = feilkode(e) ?? (lukket ? (okt ?? t?.okt ?? t?.sisteOkt)?.sisteTransportkode : undefined);
    if (kode === "ENOENT" && t?.kommando) return `Fant ikke programmet «${t.kommando}». Sjekk at det er installert og ligger i PATH.`;
    if (kode === "EACCES" && t?.kommando) return `Har ikke lov til å kjøre «${t.kommando}».`;
    if (e instanceof UnauthorizedError) {
      return "MCP-serveren krever innlogging (OAuth). Leiv støtter foreløpig bare faste nøkler og tokener for HTTP-koblinger.";
    }
    if (e instanceof SdkHttpError) {
      const status = e.status;
      if (status === 401 || status === 403) {
        return `MCP-serveren avviste tilgangen (HTTP ${status}). Sjekk nøkkelen eller tokenet i innstillingene for koblingen.`;
      }
      if (status === 404) return "Fant ingen MCP-server på adressen (HTTP 404).";
      return `MCP-serveren svarte med HTTP ${status}${e.statusText ? ` (${vask(e.statusText)})` : ""}.`;
    }
    if (e instanceof SdkError) {
      switch (e.code) {
        case SdkErrorCode.RequestTimeout:
          return "MCP-serveren svarte ikke i tide.";
        case SdkErrorCode.ConnectionClosed:
          return `MCP-serveren lukket tilkoblingen. ${this.stderrHint(t, okt ?? t?.okt ?? t?.sisteOkt)}`.trim();
        case SdkErrorCode.NotConnected:
          return "Ikke koblet til MCP-serveren.";
        default:
          return vask(e.message);
      }
    }
    if (e instanceof ProtocolError) return vask(e.message);
    if (kode === "ECONNREFUSED") return "Ingen svarte på adressen. Sjekk at MCP-serveren kjører.";
    if (kode === "ENOTFOUND" || kode === "EAI_AGAIN") return "Fant ikke vertsnavnet. Sjekk adressen og nettforbindelsen.";
    if (kode === "ECONNRESET") return "Forbindelsen ble brutt.";
    if (kode === "ETIMEDOUT") return "Tidsavbrudd mot MCP-serveren.";
    const tekst = e instanceof Error ? e.message : String(e);
    if (/fetch failed/i.test(tekst)) return "Fikk ikke kontakt med MCP-serveren.";
    return vask(tekst);
  }
}
