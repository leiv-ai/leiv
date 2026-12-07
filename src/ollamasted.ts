/**
 * Hvor Ollama er installert. Brukes når Leiv starter Ollama (`startOllamaTjeneste` i ollama.ts), i modellkatalogen og før
 * «Last ned Ollama for meg» (ollamanedlasting.ts), som aldri overskriver en Ollama som finnes.
 *
 * Leiv starter et program med full sti fra disse stedene, ikke bare «ollama» fra PATH: på Windows står Ollama ikke i
 * PATH til Leiv før Leiv er startet på nytt etter installasjonen, og på Mac er appen ikke i PATH i det hele tatt.
 *
 * Leiv starter programmet med brukerens rettigheter, så et sted godtas bare når ingen andre brukere kan ha lagt fila der:
 * - Ollama-appen (Mac) og alt på Windows: signaturen må være Ollamas før programmet startes (`kontroll: "signatur"`,
 *   kontrolleres i `startOllamaTjeneste` og `lastNedOllama`). Ollamas egne filer er signert.
 * - `ollama` i PATH og i Homebrews mapper (Mac og Linux): Homebrew bygger Ollama selv, så fila er ikke signert av Ollama.
 *   Fila og hver mappe over den må da eies av brukeren selv eller root, og ingen andre kan skrive der
 *   (`trygPlassering`). På en Mac med flere brukere eies /opt/homebrew av den som installerte Homebrew, og da godtas den
 *   ikke. Leiv laster heller ned sin egen kopi.
 * - Windows: `ollama.exe` i PATH godtas bare under %LOCALAPPDATA% eller Programfiler. Mapper rett under C:\ (for eksempel
 *   C:\tools) kan ofte endres av alle som logger på maskinen.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { programIPath } from "./systemprogram.js";

export interface Ollamasted {
  plattform: NodeJS.Platform;
  /** Hjemmemappen (~/Applications ligger her). */
  hjem: string;
  /** Mappen for programmer for alle brukere på Mac: /Applications. */
  programmer: string;
  env: NodeJS.ProcessEnv;
  /** Homebrews mapper på Mac. De står ikke i PATH når Leiv er startet fra Programmer. */
  brewmapper: string[];
  /** Brukeren Leiv kjører som (testene). Standard: process.getuid(). */
  uid?: number;
}

export const BREWMAPPER = ["/opt/homebrew/bin", "/usr/local/bin"];

export const standardsted = (): Ollamasted => ({ plattform: process.platform, hjem: os.homedir(), programmer: "/Applications", env: process.env, brewmapper: BREWMAPPER });

/** Stedene Ollama-appen kan ligge på en Mac: /Applications og ~/Applications. */
export const macApper = (m: Pick<Ollamasted, "hjem" | "programmer">) => [path.join(m.programmer, "Ollama.app"), path.join(m.hjem, "Applications", "Ollama.app")];

/** Tjenesteprogrammet inne i appen. */
export const macTjeneste = (app: string) => path.join(app, "Contents", "Resources", "ollama");

/** `%LOCALAPPDATA%`, eller `<hjem>\AppData\Local` når variabelen mangler eller ikke er en absolutt sti. */
export function lokalAppdata(m: Pick<Ollamasted, "hjem" | "env">): string {
  return m.env.LOCALAPPDATA && path.isAbsolute(m.env.LOCALAPPDATA) ? m.env.LOCALAPPDATA : path.join(m.hjem, "AppData", "Local");
}

/** `%LOCALAPPDATA%\Programs\Ollama`, der OllamaSetup.exe installerer per bruker (DefaultDirName i Ollamas app/ollama.iss). */
export function windowsmappe(m: Pick<Ollamasted, "hjem" | "env">): string {
  return path.join(lokalAppdata(m), "Programs", "Ollama");
}

const erFil = (fil: string) => {
  try {
    return fs.statSync(fil).isFile();
  } catch {
    return false;
  }
};

/** Gruppene som får skrive i en mappe Leiv starter programmer fra: root/wheel (0), og admin (80) på Mac, som kan bruke sudo uansett. */
const godkjentGruppe = (gid: number, plattform: NodeJS.Platform) => gid === 0 || (plattform === "darwin" && gid === 80);

/**
 * Om ingen andre enn brukeren selv (og root) kan ha lagt `fil` der den ligger: fila og hver mappe over den, både der
 * den står og der en lenke peker, eies av brukeren eller root, og ingen andre kan skrive der. En mappe som alle kan
 * skrive i, godtas bare med «sticky bit» (som /tmp): der kan ingen bytte ut en fil eller mappe de ikke eier selv, og
 * eieren av neste ledd kontrolleres uansett. Gjelder ikke Windows (se `installertOllama`).
 */
export function trygPlassering(fil: string, valg: { uid?: number; plattform?: NodeJS.Platform } = {}): boolean {
  const plattform = valg.plattform ?? process.platform;
  const uid = valg.uid ?? process.getuid?.();
  if (uid === undefined) return false;
  const godkjent = (s: fs.Stats) => {
    if (s.uid !== uid && s.uid !== 0) return false;
    if (s.mode & 0o002 && !(s.isDirectory() && s.mode & 0o1000)) return false;
    if (s.mode & 0o020 && !godkjentGruppe(s.gid, plattform) && !(s.isDirectory() && s.mode & 0o1000)) return false;
    return true;
  };
  const kjede = (start: string) => {
    for (let p = start; ; p = path.dirname(p)) {
      if (!godkjent(fs.statSync(p))) return false;
      if (path.dirname(p) === p) return true;
    }
  };
  try {
    // Mappen lenken står i (den som kan bytte ut lenken), og fila lenken peker på, med mappene over.
    return kjede(fs.realpathSync(path.dirname(fil))) && kjede(fs.realpathSync(fil));
  } catch {
    return false;
  }
}

/** På Windows: bare under %LOCALAPPDATA% og Programfiler, der bare brukeren selv eller administratorer kan skrive. */
function windowsGodkjentMappe(fil: string, m: Ollamasted): boolean {
  const hent = (n: string) => m.env[Object.keys(m.env).find((k) => k.toUpperCase() === n) ?? n];
  const rotter = [lokalAppdata(m), hent("PROGRAMFILES"), hent("PROGRAMW6432"), hent("PROGRAMFILES(X86)")].filter((r): r is string => Boolean(r && path.win32.isAbsolute(r)));
  const f = path.win32.normalize(fil).toLowerCase();
  return rotter.some((r) => f.startsWith(path.win32.normalize(r).replace(/\\+$/, "").toLowerCase() + "\\"));
}

export interface InstallertOllama {
  /** Tjenesteprogrammet med full sti. */
  program: string;
  /** Appen på Mac. */
  app?: string;
  /**
   * `signatur`: Ollamas egen app eller installasjon, og signaturen må kontrolleres før programmet startes. `eier`: fra PATH
   * eller Homebrew, og plasseringen er allerede kontrollert (`trygPlassering`).
   */
  kontroll: "signatur" | "eier";
}

/**
 * Ollama som allerede er installert: appen (Mac) eller mappen installasjonsprogrammet bruker (Windows), ellers `ollama`
 * i PATH (for eksempel fra Homebrew eller winget). Gir tjenesteprogrammet med full sti, eller null.
 */
export function installertOllama(m: Ollamasted = standardsted()): InstallertOllama | null {
  if (m.plattform === "darwin") {
    for (const app of macApper(m)) if (fs.existsSync(app)) return { program: macTjeneste(app), app, kontroll: "signatur" };
  }
  if (m.plattform === "win32") {
    const exe = path.join(windowsmappe(m), "ollama.exe");
    if (erFil(exe)) return { program: exe, kontroll: "signatur" };
    const iPath = programIPath("ollama", m.env, "win32");
    return iPath && iPath !== "ollama" && windowsGodkjentMappe(iPath, m) ? { program: iPath, kontroll: "signatur" } : null;
  }
  // Bare absolutte mapper i PATH: en relativ mappe ville gjort arbeidsmappen til Leiv til et sted å lete. På Mac også
  // Homebrews mapper.
  const homebrew = m.plattform === "darwin" ? m.brewmapper : [];
  for (const del of [...(m.env.PATH ?? "").split(path.delimiter), ...homebrew]) {
    const fil = del && path.isAbsolute(del) ? path.join(del, "ollama") : "";
    if (fil && erFil(fil) && trygPlassering(fil, { uid: m.uid, plattform: m.plattform })) return { program: fil, kontroll: "eier" };
  }
  return null;
}
