/**
 * Tale til tekst i Leiv. Nettleseren tar opp og sender 16 kHz mono WAV til POST /api/tale. Motoren er alltid den som er
 * lagret i oppsettet (se transkriber):
 * - «lokal»: NB-Whisper i talepakken, i en egen prosess som holder modellen varm (frigjøres etter 10 minutter uten bruk).
 * - «openai»: gpt-transcribe med nøkkelen til en OpenAI-modell i oppsettet. Nøkkelen forlater aldri serveren.
 * - «nettleser»: Web Speech API i nettleseren. Serveren er ikke med.
 * Leiv faller aldri stille over fra lokal til sky.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { nodeArgumenter, nodeMiljo, systemmiljo } from "../../kjoretid/node.mjs";
import { lesKonfig, oppdaterKonfig, hentNokkel, ukryptertNokkelGrunn, TALEMOTORER, type Konfig, type Modelloppsett, type Talemodell, type Talemotor } from "../konfig.js";
import { Talefeil, beskjaerStillhet, delOpp, lesWav, vurderTale, rensTekst } from "./lyd.js";
import {
  installerTalepakke,
  kontrollerVedLasting,
  modelldefinisjon,
  modellInstallert,
  modellRot,
  talepakkeStatus,
  transformersInstallert,
  transformersModulUrl,
  TALEMODELLER,
  type Installasjonshendelse,
  type Installasjonsverktoy,
  type Talepakkestatus,
} from "./talepakke.js";
import type { Arbeiderdata, FraArbeider, TilArbeider } from "./arbeider.js";

export { Talefeil } from "./lyd.js";

/** Største opptak serveren tar imot (også grensen hos OpenAI). 16 kHz mono 16-bit gir omtrent 13 minutter. */
export const MAKS_TALE_BYTES = 25 * 1024 * 1024;
export const HORTE_INGEN_TALE = "Hørte ingen tale";
export const OPENAI_URL = "https://api.openai.com/v1";
export const OPENAI_TALEMODELL = "gpt-transcribe";

/* ---------- Avhengigheter som kan byttes ut i tester ---------- */

interface Taleavhengigheter {
  /** fetch mot OpenAI. */
  hent: typeof fetch;
  /** npm og nedlasting ved installasjon av talepakken. */
  installasjon: Partial<Installasjonsverktoy>;
  /** Hvor lenge modellen holdes varm uten bruk. */
  tomgangMs: number;
  /** Lengste tid ett opptak kan ta, medregnet første lasting av modellen. */
  tidsavbruddMs: number;
  /** Adressen talearbeideren laster transformers.js fra. Standard er talepakken. */
  modulUrl?: () => string;
}

const STANDARD: Taleavhengigheter = { hent: (...a) => fetch(...a), installasjon: {}, tomgangMs: 10 * 60_000, tidsavbruddMs: 5 * 60_000 };
let avh: Taleavhengigheter = { ...STANDARD };

/** Bytter ut avhengigheter (for tester). Uten argument settes standarden tilbake. */
export function settTaleavhengigheter(endring?: Partial<Taleavhengigheter>): void {
  avh = endring ? { ...avh, ...endring } : { ...STANDARD };
}

/* ---------- Status ---------- */

export interface Talestatus {
  motor: Talemotor;
  modell: Talemodell;
  talepakke: Talepakkestatus & { installerer?: { modell: Talemodell; andel: number } };
  /** Om det finnes en OpenAI-nøkkel i oppsettet. */
  openai: boolean;
  /** Om whisper.cpp (whisper-cli eller whisper-server) finnes på maskinen. */
  whisperCpp: boolean;
}

export function taleStatus(k: Konfig = lesKonfig()): Talestatus {
  const pagar = installasjon ? { installerer: { modell: installasjon.modell, andel: installasjon.andel } } : {};
  return {
    motor: k.tale.motor,
    modell: k.tale.modell,
    talepakke: { ...talepakkeStatus(), ...pagar },
    openai: Boolean(openaiOppsett(k)),
    whisperCpp: whisperCppFinnes(),
  };
}

let whisperCache: { tid: number; finnes: boolean } | undefined;
function whisperCppFinnes(): boolean {
  if (whisperCache && Date.now() - whisperCache.tid < 60_000) return whisperCache.finnes;
  const navn = process.platform === "win32" ? ["whisper-cli.exe", "whisper-server.exe"] : ["whisper-cli", "whisper-server"];
  const mapper = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const finnes = mapper.some((m) => navn.some((n) => {
    try {
      return fs.statSync(path.join(m, n)).isFile();
    } catch {
      return false;
    }
  }));
  whisperCache = { tid: Date.now(), finnes };
  return finnes;
}

/* ---------- Transkripsjon ---------- */

export interface Taleresultat {
  tekst: string;
  motor: "lokal" | "openai";
  ms: number;
  /** Satt når teksten er tom, f.eks. «Hørte ingen tale». */
  melding?: string;
}

export const TALEVALG_ENDRET = "Talevalget er endret. Prøv igjen.";

/**
 * Gjør et WAV-opptak om til tekst med motoren som er lagret i oppsettet. `motor` er motoren klienten tror er valgt.
 * Er den en annen (valget er endret i en annen fane), svarer serveren 409 uten å sende lyden noe sted, så en gammel
 * fane aldri kan sende lyd til en sky brukeren har valgt bort.
 * Kaster Talefeil med status 400 (feil i forespørselen), 409 (valget er endret) eller 503 (motoren er ikke klar eller
 * svarte med feil).
 */
export async function transkriber(wav: Buffer, valg: { motor?: string | null } = {}): Promise<Taleresultat> {
  const t0 = performance.now();
  const k = lesKonfig();
  const lagret = k.tale.motor;
  if (valg.motor && !TALEMOTORER.includes(valg.motor as Talemotor)) throw new Talefeil("Ukjent talemotor.");
  if (valg.motor && valg.motor !== lagret) throw new Talefeil(TALEVALG_ENDRET, 409);
  if (lagret === "av") throw new Talefeil("Tale er slått av.");
  if (lagret === "nettleser") throw new Talefeil("Med nettleseren som motor gjenkjennes talen i nettleseren, ikke i Leiv.");
  const motor = lagret;

  // Sjekk at motoren er klar før lyden leses, så «Hørte ingen tale» ikke skjuler at noe mangler.
  const oa = motor === "openai" ? openaiOppsett(k) : undefined;
  if (motor === "openai" && !oa) throw new Talefeil("Fant ingen OpenAI-nøkkel. Legg til OpenAI under Modeller.", 503);
  if (motor === "lokal") {
    if (!transformersInstallert()) throw new Talefeil("Talepakken er ikke installert.", 503);
    if (!modellInstallert(k.tale.modell)) throw new Talefeil(`Talemodellen «${modelldefinisjon(k.tale.modell).navn}» er ikke lastet ned.`, 503);
  }

  const lyd = lesWav(wav);
  const ms = () => Math.round(performance.now() - t0);
  if (!vurderTale(lyd.samples, lyd.samplingsrate).harTale) return { tekst: "", motor, ms: ms(), melding: HORTE_INGEN_TALE };

  // OpenAI får opptaket uendret. Lokalt klippes lang stillhet i start og slutt bort først (se beskjaerStillhet).
  const ra = motor === "lokal" ? await lokal.transkriber(beskjaerStillhet(lyd.samples, lyd.samplingsrate), k.tale.modell) : await openaiTranskriber(wav, oa!);
  const tekst = rensTekst(ra);
  return tekst ? { tekst, motor, ms: ms() } : { tekst: "", motor, ms: ms(), melding: HORTE_INGEN_TALE };
}

/* ---------- OpenAI ---------- */

interface OpenAIOppsett {
  baseUrl: string;
  nokkel: string;
}

/** Første OpenAI-modell med nøkkel. Adressen er modellens egen (standard api.openai.com), så nøkkelen går dit den hører hjemme. */
function openaiOppsett(k: Konfig): OpenAIOppsett | undefined {
  const kandidater = k.modeller.filter((m: Modelloppsett) => m.type === "openai");
  // Foretrekk OpenAI selv framfor en egen adresse.
  kandidater.sort((a, b) => Number(Boolean(a.baseUrl && !a.baseUrl.startsWith(OPENAI_URL))) - Number(Boolean(b.baseUrl && !b.baseUrl.startsWith(OPENAI_URL))));
  for (const m of kandidater) {
    const nokkel = hentNokkel(m);
    // Nøkkelen (og lyden) går aldri ukryptert til en annen maskin.
    if (nokkel && !ukryptertNokkelGrunn(m.baseUrl || OPENAI_URL)) return { baseUrl: (m.baseUrl || OPENAI_URL).replace(/\/+$/, ""), nokkel };
  }
  return undefined;
}

async function openaiTranskriber(wav: Buffer, oa: OpenAIOppsett): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(wav)], { type: "audio/wav" }), "opptak.wav");
  form.append("model", OPENAI_TALEMODELL);
  // gpt-transcribe tar språk som liste (`languages`). Det gamle feltet `language` gjelder bare de avviklede modellene.
  form.append("languages[]", "no");
  form.append("response_format", "json");
  let svar: Response;
  try {
    svar = await avh.hent(`${oa.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${oa.nokkel}` },
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    const grunn = e instanceof Error && e.name === "TimeoutError" ? "svarte ikke i tide" : vask(e instanceof Error ? e.message : String(e), oa.nokkel);
    throw new Talefeil(`Fikk ikke kontakt med OpenAI (${grunn}).`, 503);
  }
  const tekst = await svar.text().catch(() => "");
  let data: any;
  try {
    data = JSON.parse(tekst);
  } catch {}
  if (!svar.ok) {
    const melding = typeof data?.error?.message === "string" ? vask(data.error.message, oa.nokkel).slice(0, 300) : "";
    const hva = svar.status === 401 ? "Nøkkelen ble avvist" : svar.status === 429 ? "For mange forespørsler eller tom kvote" : `Feil ${svar.status}`;
    throw new Talefeil(`OpenAI: ${hva}.${melding ? ` ${melding}` : ""}`, 503);
  }
  if (typeof data?.text !== "string") throw new Talefeil("OpenAI ga et svar uten tekst.", 503);
  return data.text;
}

/** Fjerner nøkkelen og alt som ligner en OpenAI-nøkkel (også maskerte, «sk-proj-****abcd») fra en melding. */
function vask(tekst: string, nokkel: string): string {
  let ut = nokkel ? tekst.split(nokkel).join("•••") : tekst;
  for (const del of nokkel.split(/[-_]/)) if (del.length >= 8) ut = ut.split(del).join("•••");
  return ut.replace(/\bsk-[A-Za-z0-9_*.-]{4,}/g, "•••");
}

/* ---------- Lokal motor (talearbeideren) ---------- */

const ARBEIDER = new URL(import.meta.url.endsWith(".ts") ? "./arbeider.ts" : "./arbeider.js", import.meta.url);

interface Jobb {
  resolve: (tekst: string) => void;
  reject: (e: Error) => void;
  tid: NodeJS.Timeout;
}

class Lokalmotor {
  private arbeider?: ChildProcess;
  private oppstart?: Promise<ChildProcess>;
  private modell?: Talemodell;
  private jobber = new Map<number, Jobb>();
  private nesteId = 1;
  private tomgang?: NodeJS.Timeout;

  /** Om modellen er lastet i minnet (prosessen kjører). */
  get varm(): boolean {
    return Boolean(this.arbeider);
  }

  async transkriber(lyd: Float32Array, modell: Talemodell): Promise<string> {
    const deler = delOpp(lyd);
    clearTimeout(this.tomgang);
    if (this.modell !== undefined && this.modell !== modell) await this.stopp();
    if (!this.arbeider && !this.oppstart) {
      this.modell = modell;
      this.oppstart = kontrollerVedLasting(modell).then(() => this.start(modell))
        .catch((e: Error) => { throw new Talefeil(e.message, 503); })
        .finally(() => { this.oppstart = undefined; });
    }
    const arbeider = this.arbeider ?? await this.oppstart!;
    const id = this.nesteId++;
    try {
      return await new Promise<string>((resolve, reject) => {
        const tid = setTimeout(() => {
          this.jobber.delete(id);
          reject(new Talefeil("Talegjenkjenningen tok for lang tid.", 503));
          void this.stopp();
        }, avh.tidsavbruddMs);
        this.jobber.set(id, { resolve, reject, tid });
        arbeider.send({ type: "transkriber", id, lyd, deler } satisfies TilArbeider, (e) => {
          if (e && this.jobber.delete(id)) { clearTimeout(tid); reject(new Talefeil("Talemotoren stoppet.", 503)); }
        });
      });
    } finally {
      this.planleggTomgang();
    }
  }

  private start(modell: Talemodell): ChildProcess {
    const def = modelldefinisjon(modell);
    const data: Arbeiderdata = {
      modulUrl: (avh.modulUrl ?? transformersModulUrl)(),
      // transformers.js setter sammen stier med «/». Det virker også på Windows.
      modellmappe: `${modellRot().split(path.sep).join("/")}/`,
      repo: def.repo,
      dtype: def.dtype,
    };
    const erMacapp = process.platform === "darwin" && process.execPath.endsWith("/Contents/Resources/node/node");
    const program = erMacapp ? path.resolve(path.dirname(process.execPath), "../tale/leiv-tale") : process.execPath;
    const arbeider = spawn(program, nodeArgumenter([fileURLToPath(ARBEIDER)]), {
      env: nodeMiljo(systemmiljo(process.env)), cwd: path.dirname(fileURLToPath(ARBEIDER)),
      stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "advanced", windowsHide: true,
    });
    arbeider.send({ type: "start", data } satisfies TilArbeider);
    arbeider.unref();
    this.arbeider = arbeider;
    this.modell = modell;
    arbeider.on("message", (m: FraArbeider) => {
      if (m.type === "lastet") return;
      const jobb = this.jobber.get(m.id);
      if (!jobb) return;
      clearTimeout(jobb.tid);
      this.jobber.delete(m.id);
      if (m.type === "svar") return jobb.resolve(m.tekst);
      jobb.reject(new Talefeil(m.lastefeil ? `Kunne ikke laste talemodellen: ${m.melding}` : `Talegjenkjenningen feilet: ${m.melding}`, 503));
      if (m.lastefeil && this.arbeider === arbeider) void this.stopp();
    });
    arbeider.on("error", (e: unknown) => {
      if (this.arbeider !== arbeider) return;
      this.arbeider = undefined;
      this.avvisAlle(`Talemotoren stoppet: ${e instanceof Error ? e.message : String(e)}`);
    });
    arbeider.on("close", () => {
      if (this.arbeider !== arbeider) return;
      this.arbeider = undefined;
      this.avvisAlle("Talemotoren stoppet uventet.");
    });
    return arbeider;
  }

  private avvisAlle(melding: string): void {
    for (const [id, j] of this.jobber) {
      clearTimeout(j.tid);
      j.reject(new Talefeil(melding, 503));
      this.jobber.delete(id);
    }
  }

  private planleggTomgang(): void {
    clearTimeout(this.tomgang);
    if (this.jobber.size || !this.arbeider) return;
    this.tomgang = setTimeout(() => void this.stopp(), avh.tomgangMs);
    this.tomgang.unref();
  }

  /** Prosesser som er på vei ned (etter tomgang, modellbytte eller tidsavbrudd). */
  private avsluttende = new Set<Promise<void>>();

  /** Frigjør modellen: ber prosessen rydde selv, og stopper den etter 3 sekunder hvis den ikke er ferdig. */
  async stopp(): Promise<void> {
    clearTimeout(this.tomgang);
    if (this.oppstart) await this.oppstart.catch(() => {});
    const arbeider = this.arbeider;
    this.arbeider = undefined;
    this.modell = undefined;
    if (!arbeider) return;
    this.avvisAlle("Talemotoren ble stoppet.");
    const ferdig = new Promise<void>((r) => arbeider.once("close", () => r()));
    try {
      arbeider.send({ type: "avslutt" } satisfies TilArbeider, () => {});
    } catch {}
    const tid = setTimeout(() => arbeider.kill("SIGKILL"), 3_000);
    const ned = ferdig.finally(() => {
      clearTimeout(tid);
      this.avsluttende.delete(ned);
    });
    this.avsluttende.add(ned);
    await ned;
  }

  /** Stopper prosessen som er i bruk, og venter på dem som allerede er på vei ned. */
  async stoppAlle(): Promise<void> {
    await this.stopp();
    await Promise.all([...this.avsluttende]);
  }
}

const lokal = new Lokalmotor();

/** Om den lokale modellen er lastet i minnet nå. */
export const lokalModellVarm = () => lokal.varm;

/* ---------- Installasjon (én om gangen) ---------- */

export type Taleinstallasjonshendelse =
  | Installasjonshendelse
  | { type: "ferdig"; talepakke: Talepakkestatus }
  | { type: "feil"; melding: string };

interface Pagaende {
  modell: Talemodell;
  andel: number;
  siste?: Installasjonshendelse;
  lyttere: Set<(h: Taleinstallasjonshendelse) => void>;
}
let installasjon: Pagaende | null = null;

/** Modellen som installeres nå, eller null. */
export const pagaendeTaleinstallasjon = (): Talemodell | null => installasjon?.modell ?? null;

export function gyldigTalemodell(v: unknown): v is Talemodell {
  return TALEMODELLER.includes(v as Talemodell);
}

/**
 * Starter installasjonen av talepakken og `modell`, eller følger med på den som allerede går (samme modell).
 * Installasjonen fortsetter selv om den som startet den, kobler fra. Gir et løfte som innfris når `lytter` har fått
 * «ferdig» eller «feil», og en funksjon som melder lytteren av. Når den er ferdig, settes motoren til «lokal» med denne modellen.
 */
export function folgInstallasjon(modell: Talemodell, lytter: (h: Taleinstallasjonshendelse) => void): { ferdig: Promise<void>; avmeld: () => void } {
  if (installasjon && installasjon.modell !== modell) throw new Talefeil("En annen installasjon av talepakken pågår.", 409);
  let slutt!: () => void;
  const ferdig = new Promise<void>((r) => (slutt = r));
  const egen = (h: Taleinstallasjonshendelse) => {
    lytter(h);
    if (h.type === "ferdig" || h.type === "feil") slutt();
  };
  if (!installasjon) {
    const p: Pagaende = { modell, andel: 0, lyttere: new Set([egen]) };
    installasjon = p;
    const send = (h: Taleinstallasjonshendelse) => {
      if (h.type === "fremdrift") {
        p.andel = h.andel;
        p.siste = h;
      }
      for (const f of p.lyttere) {
        try {
          f(h);
        } catch {}
      }
    };
    const nokkelnavn = lesKonfig().modeller.map((m) => m.apiNokkelEnv ?? "").filter(Boolean);
    void installerTalepakke(modell, send, { hemmeligeMiljonavn: nokkelnavn, ...avh.installasjon })
      .then(() => {
        oppdaterKonfig((k) => {
          // Et uttrykkelig valg av OpenAI eller nettleseren beholdes; ellers tas den lokale motoren i bruk.
          const motor = k.tale?.motor === "openai" || k.tale?.motor === "nettleser" ? k.tale.motor : "lokal";
          k.tale = { motor, modell };
        });
        installasjon = null;
        send({ type: "ferdig", talepakke: talepakkeStatus() });
      })
      .catch((e) => {
        installasjon = null;
        send({ type: "feil", melding: e instanceof Error ? e.message : String(e) });
      });
  } else {
    installasjon.lyttere.add(egen);
    if (installasjon.siste) egen(installasjon.siste);
  }
  const p = installasjon;
  return { ferdig, avmeld: () => p?.lyttere.delete(egen) };
}

/** Stopper talearbeideren (ved avslutning av serveren). */
export async function stoppTale(): Promise<void> {
  await lokal.stoppAlle();
}
