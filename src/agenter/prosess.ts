/**
 * Små hjelpere for å kjøre Claude Code og Codex som barneprosesser.
 *
 * - Alltid absolutt sti og aldri et skall med tekst brukeren styrer. En `.cmd` fra npm på Windows kjøres med
 *   `cmd.exe /d /s /c` og sitering etter samme regler som cross-spawn (`kommandoFor`).
 * - Tidsgrensene står samlet i `TIDSGRENSER`. Testene kan korte dem ned.
 */
import { spawn, execFile, type ChildProcess, type SpawnOptions } from "node:child_process";
import { argumenterForProgram, nodeMiljo, systemmiljo } from "../../kjoretid/node.mjs";
import path from "node:path";
import { systemkall, windowsprogram } from "../systemprogram.js";

/** Tidsgrensene, i millisekunder. Testene kan endre verdiene. */
export const TIDSGRENSER = {
  skallmiljo: 5_000,
  versjon: 8_000,
  versjonEtterInstallasjon: 90_000,
  claudeStatus: 10_000,
  codexStatus: 5_000,
  appserverStart: 10_000,
  appserverKall: 3_000,
  oppslag: 30_000,
  nedlasting: 15 * 60_000,
  innlogging: 10 * 60_000,
  utlogging: 15_000,
};

/** Versjonsnummeret i en tekst som «2.1.332 (Claude Code)» eller «codex-cli 0.172.0». */
export function lesVersjon(tekst: string): string | undefined {
  return /(\d+\.\d+\.\d+)/.exec(tekst)?.[1];
}

/** Sammenligner to versjoner («2.1.332»). Negativ når a er eldre enn b. */
export function sammenlignVersjon(a: string, b: string): number {
  const da = a.split(".").map((d) => Number.parseInt(d, 10) || 0);
  const db = b.split(".").map((d) => Number.parseInt(d, 10) || 0);
  for (let i = 0; i < Math.max(da.length, db.length); i++) {
    const forskjell = (da[i] ?? 0) - (db[i] ?? 0);
    if (forskjell !== 0) return forskjell;
  }
  return 0;
}

/* ---------- Windows: .cmd fra npm ---------- */

const META = /([()\][%!^"`<>&|;, *?])/g;

/** Siterer ett argument for cmd.exe (som cross-spawn). `dobbelt` for .cmd-filer som sender argumentene videre med %*. */
export function siterForCmd(arg: string, dobbelt: boolean): string {
  let a = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  a = a.replace(/(?=(\\+?)?)\1$/, "$1$1");
  a = `"${a}"`.replace(META, "^$1");
  return dobbelt ? a.replace(META, "^$1") : a;
}

/**
 * Programmet og argumentene som faktisk startes. På Windows kjøres en `.cmd` eller `.bat` (npm sine snarveier)
 * gjennom `cmd.exe /d /s /c` med hvert argument sitert, aldri med `shell: true`.
 */
export function kommandoFor(fil: string, argumenter: string[], plattform: NodeJS.Platform = process.platform): {
  fil: string;
  argumenter: string[];
  windowsVerbatimArguments?: boolean;
} {
  if (plattform === "win32" && /\.(cmd|bat)$/i.test(fil)) {
    const linje = [fil.replace(META, "^$1"), ...argumenter.map((a) => siterForCmd(a, true))].join(" ");
    // Full sti til cmd.exe: et «cmd.exe» i arbeidsmappen skal aldri startes i stedet (se src/systemprogram.ts).
    return { fil: windowsprogram("cmd.exe"), argumenter: ["/d", "/s", "/c", `"${linje}"`], windowsVerbatimArguments: true };
  }
  return { fil, argumenter };
}

/**
 * Starter et program med absolutt sti, uten skall og uten vindu på Windows. En .cmd fra npm kjøres med
 * NoDefaultCurrentDirectoryInExePath, så cmd.exe ikke henter «node» fra arbeidsmappen (der agenten kan skrive).
 */
export function startProgram(fil: string, argumenter: string[], valg: SpawnOptions = {}): ChildProcess {
  const k = kommandoFor(fil, argumenterForProgram(fil, argumenter));
  const env = { ...nodeMiljo(valg.env ?? process.env), ...(k.windowsVerbatimArguments ? { NoDefaultCurrentDirectoryInExePath: "1" } : {}) };
  return spawn(k.fil, k.argumenter, {
    windowsHide: true,
    ...valg,
    env,
    shell: false,
    ...(k.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
  });
}

export interface Kjoreresultat {
  kode: number | null;
  stdout: string;
  stderr: string;
  /** true når prosessen ble stoppet fordi den brukte for lang tid. */
  tidsavbrudd: boolean;
  /** Feilen fra spawn (for eksempel ENOENT eller EACCES), hvis programmet ikke kunne startes. */
  startfeil?: NodeJS.ErrnoException;
}

/** Kjører et program til det er ferdig, uten stdin. Kaster aldri: feil står i resultatet. */
export function kjorProgram(
  fil: string,
  argumenter: string[],
  valg: { env?: NodeJS.ProcessEnv; cwd?: string; tidsgrenseMs: number; signal?: AbortSignal; maksTegn?: number },
): Promise<Kjoreresultat> {
  return new Promise((ferdig) => {
    const maks = valg.maksTegn ?? 1_000_000;
    let stdout = "";
    let stderr = "";
    let tidsavbrudd = false;
    let p: ChildProcess;
    try {
      p = startProgram(fil, argumenter, { env: valg.env ?? process.env, cwd: valg.cwd, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return ferdig({ kode: null, stdout, stderr, tidsavbrudd, startfeil: e as NodeJS.ErrnoException });
    }
    let startfeil: NodeJS.ErrnoException | undefined;
    const tidsur = setTimeout(() => {
      tidsavbrudd = true;
      drep(p, true);
    }, valg.tidsgrenseMs);
    const avbryt = () => drep(p, true);
    valg.signal?.addEventListener("abort", avbryt, { once: true });
    p.stdout?.on("data", (d: Buffer) => {
      if (stdout.length < maks) stdout += d.toString("utf8");
    });
    p.stderr?.on("data", (d: Buffer) => {
      if (stderr.length < maks) stderr += d.toString("utf8");
    });
    p.on("error", (e) => {
      startfeil = e as NodeJS.ErrnoException;
    });
    p.on("close", (kode) => {
      clearTimeout(tidsur);
      valg.signal?.removeEventListener("abort", avbryt);
      ferdig({ kode, stdout, stderr, tidsavbrudd, startfeil });
    });
  });
}

/**
 * Stopper en prosess. På Windows med `taskkill /T /F`, så barneprosessene også stopper (Claude Code starter egne).
 * Ellers SIGTERM, eller SIGKILL med `hardt`. Når prosessen er startet i en egen gruppe, stoppes hele gruppen.
 */
export function drep(p: ChildProcess, hardt = false, egenProsessgruppe = false): void {
  const signal = hardt ? "SIGKILL" : "SIGTERM";
  if (egenProsessgruppe && p.pid && process.platform !== "win32") {
    try {
      process.kill(-p.pid, signal);
    } catch {}
    return;
  }
  if (process.platform === "win32" && p.pid) {
    // Programmet som startet agenten kan ha avsluttet mens barneprosessene fortsatt arbeider.
    const k = systemkall("taskkill");
    execFile(k.fil, ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true, cwd: k.cwd, env: systemmiljo(process.env) }, (feil) => {
      if (feil && p.exitCode === null && p.signalCode === null) p.kill(signal);
    });
    return;
  }
  if (p.exitCode !== null || p.signalCode !== null) return;
  try {
    p.kill(signal);
  } catch {}
}

/** Om en prosess med denne pid-en lever (EPERM betyr at den lever, men tilhører en annen bruker). */
export function prosessLever(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/* ---------- Tekst fra agentene ---------- */

/** Fjerner ANSI-farger og OSC 8-lenker (beholder lenketeksten). */
export function utenAnsi(tekst: string): string {
  return tekst
    .replace(/\u001b\]8;[^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "");
}

/**
 * Vasker en feiltekst fra en agent før den vises: kjente hemmeligheter, nøkler som ser ut som API-nøkler, og lange
 * tokener og koder i adresser. Høyst `maks` tegn.
 */
export function vaskTekst(tekst: string, valg: { hemmelige?: readonly string[]; maks?: number } = {}): string {
  let ut = utenAnsi(tekst);
  for (const h of valg.hemmelige ?? []) if (h && h.length >= 4) ut = ut.split(h).join("•••");
  ut = ut
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-•••")
    .replace(/([?&](?:code|state|code_challenge|token|access_token|refresh_token|id_token)=)[^&\s"']+/gi, "$1•••")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1•••")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "•••")
    .replace(/\s+/g, " ")
    .trim();
  const maks = valg.maks ?? 300;
  return ut.length > maks ? `${ut.slice(0, maks - 1)}…` : ut;
}

/** Absolutt sti uten `..` og med riktig skilletegn (for sammenligning av kandidater). */
export function normaliser(sti: string): string {
  return path.resolve(sti);
}
