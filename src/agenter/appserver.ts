/**
 * JSON-RPC til `codex app-server --listen stdio://`. Én JSON-melding per linje,
 * uten feltet «jsonrpc» (slik app-serveren selv skriver). Brukes til `account/read`, innloggingen, utloggingen og
 * `model/list`. `clientInfo.name` er alltid «leiv».
 *
 * Leiv svarer nei på alle forespørsler fra app-serveren (godkjenninger og lignende): Leiv starter aldri turer her.
 */
import type { ChildProcess } from "node:child_process";
import { TIDSGRENSER, drep, startProgram } from "./prosess.js";

export class Appserverfeil extends Error {
  constructor(
    melding: string,
    readonly tidsavbrudd = false,
  ) {
    super(melding);
    this.name = "Appserverfeil";
  }
}

/** Innstillinger for Codex-prosessene Leiv starter. */
export const CODEX_GRUNNOPPSETT = [
  "analytics.enabled=false",
  "feedback.enabled=false",
  'otel.exporter="none"',
  'otel.metrics_exporter="none"',
  'otel.trace_exporter="none"',
  // Leiv har egne koblinger. Codex trenger ikke hente sin egen katalog ved oppstart.
  "features.plugins=false",
  // Codex kan ellers starte programmer fra brukerens varseloppsett, blant annet når en tur er ferdig.
  "notify=[]",
  "features.computer_use=false",
] as const;

export function codexMedGrunnoppsett(...argumenter: string[]): string[] {
  return [...argumenter, ...CODEX_GRUNNOPPSETT.flatMap((verdi) => ["-c", verdi])];
}

type Varsel = (metode: string, params: Record<string, unknown>) => void;

export class Appserver {
  private neste = 1;
  private venter = new Map<number, { ok: (v: unknown) => void; feil: (e: Error) => void; tidsur: NodeJS.Timeout }>();
  private varsler = new Set<Varsel>();
  private buffer = "";
  private ferdig = false;
  /** Løses når prosessen har avsluttet. */
  readonly stoppet: Promise<void>;

  private constructor(private readonly p: ChildProcess) {
    this.stoppet = new Promise((r) => p.on("close", () => r()));
    p.stdout?.on("data", (d: Buffer) => this.mottatt(d.toString("utf8")));
    p.stderr?.resume();
    p.stdin?.on("error", () => {});
    const slutt = (grunn: string) => {
      if (this.ferdig) return;
      this.ferdig = true;
      for (const [, v] of this.venter) {
        clearTimeout(v.tidsur);
        v.feil(new Appserverfeil(grunn));
      }
      this.venter.clear();
    };
    p.on("error", (e) => slutt(`Codex app-server kunne ikke startes (${e.message}).`));
    p.on("close", () => slutt("Codex app-server avsluttet."));
  }

  /** Starter app-serveren og kjører `initialize` (10 s) og varselet `initialized`. */
  static async start(sti: string, env: NodeJS.ProcessEnv, valg: { tidsgrenseMs?: number } = {}): Promise<Appserver> {
    const args = [...codexMedGrunnoppsett("app-server"), "--listen", "stdio://"];
    const p = startProgram(sti, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    const a = new Appserver(p);
    try {
      await a.kall("initialize", { clientInfo: { name: "leiv", title: "Leiv", version: process.env.LEIV_APPVERSJON || "0.1.0" } }, valg.tidsgrenseMs ?? TIDSGRENSER.appserverStart);
      a.varsle("initialized");
      return a;
    } catch (e) {
      a.lukk();
      throw e;
    }
  }

  private skriv(melding: Record<string, unknown>): void {
    if (this.ferdig || !this.p.stdin?.writable) return;
    this.p.stdin.write(`${JSON.stringify(melding)}\n`);
  }

  private mottatt(tekst: string): void {
    this.buffer += tekst;
    if (this.buffer.length > 4_000_000) this.buffer = this.buffer.slice(-1_000_000);
    let i: number;
    while ((i = this.buffer.indexOf("\n")) >= 0) {
      const linje = this.buffer.slice(0, i).trim();
      this.buffer = this.buffer.slice(i + 1);
      if (!linje) continue;
      let m: Record<string, any>;
      try {
        m = JSON.parse(linje);
      } catch {
        continue;
      }
      if (typeof m.method === "string" && m.id !== undefined && m.id !== null) {
        // En forespørsel fra app-serveren (for eksempel en godkjenning). Leiv starter ingen turer her og sier nei.
        this.skriv({ id: m.id, error: { code: -32601, message: "Leiv støtter ikke denne forespørselen." } });
        continue;
      }
      if (typeof m.method === "string") {
        for (const f of this.varsler) {
          try {
            f(m.method, (m.params as Record<string, unknown>) ?? {});
          } catch {}
        }
        continue;
      }
      const v = typeof m.id === "number" ? this.venter.get(m.id) : undefined;
      if (!v) continue;
      this.venter.delete(m.id);
      clearTimeout(v.tidsur);
      if (m.error) v.feil(new Appserverfeil(String(m.error?.message ?? "Ukjent feil fra Codex.")));
      else v.ok(m.result);
    }
  }

  kall<T = Record<string, unknown>>(metode: string, params?: Record<string, unknown>, tidsgrenseMs = TIDSGRENSER.appserverKall): Promise<T> {
    if (this.ferdig) return Promise.reject(new Appserverfeil("Codex app-server kjører ikke."));
    const id = this.neste++;
    return new Promise<T>((ok, feil) => {
      const tidsur = setTimeout(() => {
        this.venter.delete(id);
        feil(new Appserverfeil(`Codex svarte ikke på ${metode} i tide.`, true));
      }, tidsgrenseMs);
      this.venter.set(id, { ok: ok as (v: unknown) => void, feil, tidsur });
      this.skriv({ id, method: metode, ...(params ? { params } : {}) });
    });
  }

  varsle(metode: string, params?: Record<string, unknown>): void {
    this.skriv({ method: metode, ...(params ? { params } : {}) });
  }

  /** Lytter på varsler. Gir en funksjon som slutter å lytte. */
  vedVarsel(f: Varsel): () => void {
    this.varsler.add(f);
    return () => this.varsler.delete(f);
  }

  get lever(): boolean {
    return !this.ferdig;
  }

  /** Lukker stdin og stopper prosessen. */
  lukk(): void {
    try {
      this.p.stdin?.end();
    } catch {}
    drep(this.p);
    const hardt = setTimeout(() => drep(this.p, true), 2_000);
    hardt.unref();
    void this.stoppet.then(() => clearTimeout(hardt));
  }
}

/** Kjører én funksjon mot en kortlivet app-server og lukker den etterpå. */
export async function medAppserver<T>(sti: string, env: NodeJS.ProcessEnv, f: (a: Appserver) => Promise<T>, valg: { tidsgrenseMs?: number } = {}): Promise<T> {
  const a = await Appserver.start(sti, env, valg);
  try {
    return await f(a);
  } finally {
    a.lukk();
  }
}
