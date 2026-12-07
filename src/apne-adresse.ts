/**
 * Åpner en adresse i standardnettleseren. Adressen «leiv» åpner, har en engangskode (/?kode=…), og argumentene til en
 * prosess kan ofte leses av alle brukere på maskinen. Derfor, per system:
 * - macOS: `ps` viser argumentene til alle prosesser. osascript leser skriptet fra stdin («open location "<adresse>"»), og
 *   LaunchServices gir adressen til nettleseren som en Apple Event, ikke som argument. Feiler osascript, brukes
 *   `open <adresse>` som før.
 * - Linux: xdg-open og nettleseren får adressen som argument, og /proc/<pid>/cmdline kan leses av alle. Serveren godtar
 *   derfor bare koden fra en forbindelse som eies av samme bruker (src/klientbruker.ts).
 * - Windows: andre brukere kan ikke lese argumentene til prosessene dine uten å være administrator, så `start` brukes
 *   som før.
 */
import { systemmiljo } from "../kjoretid/node.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { systemkall } from "./systemprogram.js";

/** Hvor lenge «leiv» venter på osascript før den lar det gå videre på egen hånd (og ikke prøver `open` i tillegg). */
const OSASCRIPT_FRIST_MS = 15_000;

/** En AppleScript-streng: anførselstegn og omvendt skråstrek skjermes. Linjeskift kan ikke stå i adressen. */
export function appleScriptStreng(s: string): string {
  return `"${s.replace(/[\r\n]/g, "").replace(/[\\"]/g, (t) => `\\${t}`)}"`;
}

/** Starter et program løsrevet og venter ikke på det (som før: nettleseren skal leve videre når «leiv» avslutter). */
function startLosrevet(kommando: string, argumenter: string[]): boolean {
  try {
    // Windows: cmd og explorer.exe med full sti og fra System32, aldri fra arbeidsmappen til prosessen.
    const k = systemkall(kommando);
    const p = spawn(k.fil, argumenter, { env: systemmiljo(process.env), detached: true, stdio: "ignore", ...(k.cwd ? { cwd: k.cwd } : {}) });
    p.on("error", () => {});
    p.unref();
    return true;
  } catch {
    return false;
  }
}

/** Kjører osascript med skriptet på stdin. true når osascript avsluttet med kode 0 (eller fortsatt jobber etter fristen). */
function osascript(skript: string): Promise<boolean> {
  return new Promise((resolve) => {
    let p: ReturnType<typeof spawn> | undefined;
    let svart = false;
    const svar = (ok: boolean) => {
      if (svart) return;
      svart = true;
      clearTimeout(frist);
      resolve(ok);
    };
    const frist = setTimeout(() => {
      // Svarer ikke osascript, får det fortsette alene. `open` i tillegg kunne åpnet adressen to ganger.
      p?.unref();
      svar(true);
    }, OSASCRIPT_FRIST_MS);
    frist.unref();
    try {
      p = spawn("osascript", ["-"], { env: systemmiljo(process.env), stdio: ["pipe", "ignore", "ignore"] });
    } catch {
      return svar(false);
    }
    p.on("error", () => svar(false));
    p.on("close", (kode) => svar(kode === 0));
    p.stdin?.on("error", () => {});
    p.stdin?.end(skript);
  });
}

/**
 * Åpner adressen og sier hvordan: «osascript» (macOS, adressen bare på stdin), «open», «xdg-open» eller «start», eller
 * null når ingenting kunne startes. `plattform` kan settes i tester.
 */
export async function apneAdresse(url: string, valg: { plattform?: NodeJS.Platform } = {}): Promise<"osascript" | "open" | "xdg-open" | "start" | null> {
  const plattform = valg.plattform ?? process.platform;
  if (plattform === "darwin") {
    if (await osascript(`open location ${appleScriptStreng(url)}\n`)) return "osascript";
    return startLosrevet("open", [url]) ? "open" : null;
  }
  if (plattform === "win32") return startLosrevet("cmd", ["/c", "start", "", url]) ? "start" : null;
  return startLosrevet("xdg-open", [url]) ? "xdg-open" : null;
}

/** Åpner adressen i nettleseren uten å vente (se `apneAdresse`). Feil ignoreres, som før. */
export function apneAdresseSikkert(url: string): void {
  void apneAdresse(url).catch(() => {});
}

/**
 * Åpner en mappe i Finder, Utforsker eller filbehandleren («Åpne mappen» i Lær). Stien må
 * være absolutt og en ekte mappe: ikke en snarvei, ikke en fil og ikke et program på macOS (en mappe som slutter på
 * .app). `open` på en fil eller en .app ville startet et program. Gir false når stien ikke er en slik mappe, eller når
 * ingenting kunne startes. Utforsker avslutter med kode 1 også når det går bra, så utgangskoden sjekkes ikke.
 * `plattform` og `start` kan settes i tester.
 */
export async function apneMappe(
  sti: string,
  valg: { plattform?: NodeJS.Platform; start?: (kommando: string, argumenter: string[]) => boolean } = {},
): Promise<boolean> {
  if (!path.isAbsolute(sti) || path.basename(sti).toLowerCase().endsWith(".app")) return false;
  let info: fs.Stats;
  try {
    info = await fs.promises.lstat(sti);
  } catch {
    return false;
  }
  if (!info.isDirectory()) return false;
  const plattform = valg.plattform ?? process.platform;
  const start = valg.start ?? startLosrevet;
  if (plattform === "darwin") return start("open", [sti]);
  if (plattform === "win32") return start("explorer.exe", [sti]);
  return start("xdg-open", [sti]);
}
