/**
 * Skallmiljøet. En app som er startet fra Finder, Dock eller Start-menyen får en kort PATH
 * (`/usr/bin:/bin:/usr/sbin:/sbin` på Mac) og leser ingen skallprofil. Da finnes ikke `claude` i `~/.local/bin` eller
 * `codex` i `/opt/homebrew/bin`, og resultatet er «spawn claude ENOENT». Leiv spør derfor brukerens innloggingsskall én
 * gang ved oppstart (`$SHELL -ilc`, slik T3 Code og OpenResearch gjør), og på Windows registeret.
 *
 * - Når: alltid på macOS og Windows, på Linux bare i skrivebordsappen (`LEIV_SKRIVEBORD=1`). Aldri med
 *   `LEIV_INGEN_SKALLMILJO=1` (testene).
 * - Hva: PATH (skallets først, så den arvede, så de kjente mappene som finnes) og noen få variabler som bare tas inn når
 *   de mangler (`HVITELISTE`). Aldri API-nøkler eller andre hemmeligheter fra skallet.
 * - Grunnlag: utkastet `…/app/utkast/app/skallmiljo.ts` [Prøvd, 24 ms].
 */
import { spawn } from "node:child_process";
import { nodeMiljo } from "../../kjoretid/node.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TIDSGRENSER } from "./prosess.js";

/** Variablene som tas fra skallet når serveren ikke har dem fra før. */
export const HVITELISTE = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "no_proxy",
  "LANG",
  "LC_ALL",
] as const;

/** Om skallmiljøet skal hentes på denne maskinen. */
export function skalHenteSkallmiljo(env: NodeJS.ProcessEnv = process.env, plattform: NodeJS.Platform = process.platform): boolean {
  if (env.LEIV_INGEN_SKALLMILJO === "1") return false;
  if (plattform === "darwin" || plattform === "win32") return true;
  return env.LEIV_SKRIVEBORD === "1";
}

/** Navnet på PATH-variabelen i miljøet (Windows skiller ikke på store og små bokstaver: «Path»). */
export function pathNokkel(env: NodeJS.ProcessEnv, plattform: NodeJS.Platform = process.platform): string {
  if (plattform !== "win32") return "PATH";
  return Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "Path";
}

/** Mappene installasjonsprogrammene legger kommandoer i, også når de ikke står i PATH. */
export function kjenteMapper(env: NodeJS.ProcessEnv = process.env, plattform: NodeJS.Platform = process.platform, hjem = os.homedir()): string[] {
  if (plattform === "win32") {
    const p = path.win32;
    const profil = env.USERPROFILE || hjem;
    return [
      p.join(profil, ".local", "bin"),
      env.APPDATA ? p.join(env.APPDATA, "npm") : "",
      env.LOCALAPPDATA ? p.join(env.LOCALAPPDATA, "Programs", "Ollama") : "",
    ].filter(Boolean);
  }
  // POSIX-stier også når testene ber om macOS eller Linux på en Windows-maskin.
  const p = path.posix;
  return [
    p.join(hjem, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    p.join(hjem, ".npm-global", "bin"),
    p.join(hjem, ".claude", "local"),
  ];
}

/**
 * Bare absolutte mapper fra en PATH-liste. En relativ oppføring («.», «bin», «node_modules/.bin») gjør at programmet som
 * kjøres, avhenger av gjeldende mappe: for agentenes kommandoer er det arbeidsmappen, der dokumentene ofte kommer fra andre.
 * Samme regel som `egneKandidater()` i finn.ts.
 */
export function absoluttePathLedd(liste: string | null | undefined, plattform: NodeJS.Platform = process.platform): string {
  const skilletegn = plattform === "win32" ? ";" : ":";
  const absolutt = plattform === "win32" ? path.win32.isAbsolute : path.posix.isAbsolute;
  return (liste ?? "")
    .split(skilletegn)
    .map((m) => m.trim())
    .filter((m) => m && absolutt(m))
    .join(skilletegn);
}

/** Slår sammen PATH-lister i rekkefølge og fjerner duplikater og tomme ledd. */
export function slaSammenPath(skilletegn: string, ...lister: (string | null | undefined)[]): string {
  const sett = new Set<string>();
  for (const liste of lister) for (const m of (liste ?? "").split(skilletegn)) if (m.trim()) sett.add(m.trim());
  return [...sett].join(skilletegn);
}

/** Det skallet (eller registeret) svarte. `null` når det ikke svarte i tide eller ikke kunne startes. */
export type Skallsvar = Record<string, string> | null;

/** Skriptet som kjøres av /bin/sh inne i innloggingsskallet. Det skriver variablene mellom to markører, skilt med NUL. */
const INDRE_SKRIPT = [
  'm="$LEIV_SKALLMERKE"',
  'printf "%s" "$m"',
  "for n in $LEIV_SKALLNAVN; do",
  '  eval "s=\\${$n+1}"',
  '  if [ "$s" = 1 ]; then eval "v=\\$$n"; printf "%s=%s\\000" "$n" "$v"; fi',
  "done",
  'printf "%s" "$m"',
].join("\n");

/** Kjører et program med tidsgrense og SIGKILL på hele prosessgruppen etterpå. Gir stdout, eller null. */
function kjorMedTidsgrense(fil: string, argumenter: string[], env: NodeJS.ProcessEnv, tidsgrenseMs: number): Promise<string | null> {
  return new Promise((ferdig) => {
    let ut = "";
    let ferdigSatt = false;
    const slutt = (v: string | null) => {
      if (ferdigSatt) return;
      ferdigSatt = true;
      clearTimeout(tidsur);
      ferdig(v);
    };
    let p: ReturnType<typeof spawn>;
    try {
      p = spawn(fil, argumenter, { env: nodeMiljo(env), stdio: ["ignore", "pipe", "ignore"], windowsHide: true, detached: process.platform !== "win32" });
    } catch {
      return ferdig(null);
    }
    const tidsur = setTimeout(() => {
      try {
        if (p.pid && process.platform !== "win32") process.kill(-p.pid, "SIGKILL");
        else p.kill("SIGKILL");
      } catch {}
      slutt(null);
    }, tidsgrenseMs);
    p.stdout?.on("data", (d: Buffer) => {
      if (ut.length < 1_000_000) ut += d.toString("utf8");
    });
    p.on("error", () => slutt(null));
    p.on("close", () => slutt(ut));
  });
}

/** Leser variablene mellom markørene. */
export function tolkSkallsvar(ut: string, merke: string): Skallsvar {
  const deler = ut.split(merke);
  if (deler.length < 3) return null;
  const svar: Record<string, string> = {};
  for (const linje of deler[1]!.split("\0")) {
    const i = linje.indexOf("=");
    if (i > 0) svar[linje.slice(0, i)] = linje.slice(i + 1);
  }
  return svar;
}

/** Spør brukerens innloggingsskall (macOS og Linux). `skall` kan overstyres (testene). */
export async function sporSkallet(valg: {
  env?: NodeJS.ProcessEnv;
  skall?: string;
  tidsgrenseMs?: number;
} = {}): Promise<Skallsvar> {
  const env = valg.env ?? process.env;
  const skall = valg.skall || env.SHELL || safeShell() || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
  const merke = `__LEIV_${crypto.randomBytes(8).toString("hex")}__`;
  const barnemiljo: NodeJS.ProcessEnv = {
    ...env,
    LEIV_SKALLMERKE: merke,
    LEIV_SKALLSKRIPT: INDRE_SKRIPT,
    LEIV_SKALLNAVN: ["PATH", ...HVITELISTE].join(" "),
  };
  // -i: zsh leser .zshrc bare i interaktive skall, og det er der PATH ofte settes. Det indre /bin/sh skriver likt
  // uansett skall (også fish, som lagrer PATH som en liste).
  const ut = await kjorMedTidsgrense(skall, ["-ilc", '/bin/sh -c "$LEIV_SKALLSKRIPT"'], barnemiljo, valg.tidsgrenseMs ?? TIDSGRENSER.skallmiljo);
  return ut === null ? null : tolkSkallsvar(ut, merke);
}

function safeShell(): string | undefined {
  try {
    return os.userInfo().shell ?? undefined;
  } catch {
    return undefined;
  }
}

/** Reserve på Mac når skallet ikke svarer: PATH fra launchd. */
async function launchctlPath(env: NodeJS.ProcessEnv): Promise<Skallsvar> {
  const ut = await kjorMedTidsgrense("/bin/launchctl", ["getenv", "PATH"], env, 2_000);
  return ut && ut.trim() ? { PATH: ut.trim() } : null;
}

/** PATH for bruker og maskin fra registeret (Windows). */
async function registeretsPath(env: NodeJS.ProcessEnv, tidsgrenseMs: number): Promise<Skallsvar> {
  const ps = path.win32.join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const ut = await kjorMedTidsgrense(
    ps,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')",
    ],
    env,
    tidsgrenseMs,
  );
  return ut && ut.trim() ? { PATH: ut.trim() } : null;
}

/**
 * Fletter skallets svar inn i `env` (endrer objektet). PATH: skallets først, så den arvede, så de kjente mappene som
 * finnes, bare med absolutte mapper (se `absoluttePathLedd`). Hvitelisten tas bare inn når variabelen mangler. Gir true
 * når PATH ble endret.
 */
export function flettSkallmiljo(
  env: NodeJS.ProcessEnv,
  svar: Skallsvar,
  valg: { plattform?: NodeJS.Platform; hjem?: string; finnes?: (mappe: string) => boolean } = {},
): boolean {
  const plattform = valg.plattform ?? process.platform;
  const skilletegn = plattform === "win32" ? ";" : ":";
  const finnes = valg.finnes ?? ((m: string) => fs.existsSync(m));
  const nokkel = pathNokkel(env, plattform);
  const for_ = env[nokkel] ?? "";
  const kjente = kjenteMapper(env, plattform, valg.hjem).filter(finnes);
  const ny = slaSammenPath(skilletegn, absoluttePathLedd(svar?.PATH, plattform), absoluttePathLedd(for_, plattform), kjente.join(skilletegn));
  env[nokkel] = ny;
  for (const navn of HVITELISTE) {
    const verdi = svar?.[navn];
    if (verdi !== undefined && verdi !== "" && env[navn] === undefined) env[navn] = verdi;
  }
  return ny !== for_;
}

/** Henter skallmiljøet for denne plattformen. */
export async function hentSkallmiljo(env: NodeJS.ProcessEnv = process.env, plattform: NodeJS.Platform = process.platform): Promise<Skallsvar> {
  if (plattform === "win32") return registeretsPath(env, TIDSGRENSER.skallmiljo);
  const svar = await sporSkallet({ env });
  if (svar?.PATH) return svar;
  if (plattform === "darwin") return (await launchctlPath(env)) ?? svar;
  return svar;
}

let pagar: Promise<void> | null = null;

/**
 * Starter hentingen av skallmiljøet én gang (kalles av `startServer()` uten å vente). `vedEndring` kalles når PATH
 * endret seg, så statusbufferen kan tømmes og grensesnittet få beskjed.
 */
export function startSkallmiljo(vedEndring?: () => void): Promise<void> {
  if (pagar) return pagar;
  if (!skalHenteSkallmiljo()) return (pagar = Promise.resolve());
  pagar = (async () => {
    try {
      const svar = await hentSkallmiljo();
      if (flettSkallmiljo(process.env, svar)) vedEndring?.();
    } catch {}
  })();
  return pagar;
}

/** Venter på at skallmiljøet er hentet, i høyst `maksMs` (standard 5 s). Statussjekkene kaller den først. */
export async function skallmiljoKlart(maksMs = TIDSGRENSER.skallmiljo): Promise<void> {
  if (!pagar) return;
  let tidsur: NodeJS.Timeout | undefined;
  await Promise.race([pagar, new Promise<void>((r) => (tidsur = setTimeout(r, maksMs)))]);
  clearTimeout(tidsur);
}
