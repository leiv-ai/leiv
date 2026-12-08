/**
 * Finnes en Python kommandoene i Leiv kan bruke? Leiv ser bare etter filer og starter aldri noe program. Særlig ikke
 * /usr/bin/python3 på Mac: uten Apples utviklerverktøy er den bare en stubb som åpner dialogen for å installere dem.
 *
 * Bare Mac: kommandoer kjører bare i sandkassen der (src/agent/kommandosandkasse.ts), og den lar kommandoene bruke
 * programmer fra Apples mapper, Homebrew, python.org og Leivs egen Python.
 */
import fs from "node:fs";
import path from "node:path";
import { lesAktivPython } from "./installasjon.js";

/**
 * - `leiv`: Leivs egen Python med pakkene (src/python/installasjon.ts).
 * - `annen-med-pakker`: en annen Python med pandas, som kommandoene kan bruke (python.org, Homebrew på Intel).
 * - `uten-pakker`: en Python uten vanlige pakker, eller med pakker sandkassen ikke kan lese (Homebrew på Apple-brikke har
 *   dem i /opt/homebrew/lib, som sandkassen ikke åpner).
 * - `ingen`: ingen Python kommandoene kan bruke.
 * - `ikke-aktuelt`: ikke Mac. Leiv kjører ikke kommandoer der.
 */
export type Pythontilstand = "leiv" | "annen-med-pakker" | "uten-pakker" | "ingen" | "ikke-aktuelt";

function finnes(sti: string): boolean {
  try {
    return fs.statSync(sti).isFile();
  } catch {
    return false;
  }
}

function mapper(sti: string): string[] {
  try {
    return fs.readdirSync(sti);
  } catch {
    return [];
  }
}

/** Om en av mappene `lib/python3.*` under `prefiks` har pandas i site-packages. */
function harPakker(prefiks: string): boolean {
  const lib = path.join(prefiks, "lib");
  return mapper(lib).some((m) => /^python3\.\d+$/.test(m) && fs.existsSync(path.join(lib, m, "site-packages", "pandas")));
}

/**
 * Tilstanden for Python på maskinen. `rot` er roten i filsystemet (testene bruker en egen mappe), `leiv` om Leivs egen
 * Python er installert.
 */
export function pythontilstand(valg: { plattform?: NodeJS.Platform; rot?: string; leiv?: boolean } = {}): Pythontilstand {
  const plattform = valg.plattform ?? process.platform;
  if (plattform !== "darwin") return "ikke-aktuelt";
  if (valg.leiv ?? lesAktivPython() !== null) return "leiv";
  const rot = valg.rot ?? "/";
  const s = (...deler: string[]) => path.join(rot, ...deler);
  let utenPakker = false;
  // python.org: /Library/Frameworks/Python.framework/Versions/3.x/bin/python3.
  const versjoner = s("Library", "Frameworks", "Python.framework", "Versions");
  for (const v of mapper(versjoner)) {
    if (!/^3\.\d+$/.test(v) || !finnes(path.join(versjoner, v, "bin", "python3"))) continue;
    if (harPakker(path.join(versjoner, v))) return "annen-med-pakker";
    utenPakker = true;
  }
  // Homebrew på Intel (og lenkene fra python.org): /usr/local/bin/python3, pakkene i /usr/local/lib/python3.x.
  if (finnes(s("usr", "local", "bin", "python3"))) {
    if (harPakker(s("usr", "local"))) return "annen-med-pakker";
    utenPakker = true;
  }
  // Homebrew på Apple-brikke og Apples utviklerverktøy: Python starter, men uten vanlige pakker i sandkassen.
  if (finnes(s("opt", "homebrew", "bin", "python3")) || finnes(s("Library", "Developer", "CommandLineTools", "usr", "bin", "python3"))) utenPakker = true;
  return utenPakker ? "uten-pakker" : "ingen";
}

/**
 * Linjen om Python i instruksen (`{python}` i SYSTEM_PROMPT.md, se src/agent/systemprompt.ts):
 * - `ingen`: ingen Python (`UTEN_PYTHON`).
 * - `uten-pakker`: Python uten vanlige pakker, for eksempel bare Apples utviklerverktøy eller Homebrew på Apple-brikke
 *   (`UTEN_PAKKER`).
 * - `{ bin }`: Codex med Leivs Python. Codex kjører kommandoene i et innloggingsskall, og der flytter macOS (path_helper i
 *   /etc/profile og /etc/zprofile) /usr/bin foran Leivs bin-mappe i PATH. Codex får derfor den fulle stien (`LEIVS_PYTHON`).
 */
export type Pythonlinje = "ingen" | "uten-pakker" | { bin: string };

/**
 * Hvilken linje om Python instruksen skal ha, eller undefined for ingen linje. Bare på Mac, og bare når modellen kan kjøre
 * kommandoer (verktøy, og gruppen «kommandoer» er ikke slått av). Linjene om at Python mangler kommer ikke i planlagte
 * oppgaver, der ingen er til stede. Stien til Leivs Python får Codex også der.
 */
export function pythonlinjeForTur(valg: {
  planlagt: boolean;
  utenVerktoy: boolean;
  avslatte: readonly string[];
  /** Turen kjører i Codex. */
  codex?: boolean;
  plattform?: NodeJS.Platform;
  tilstand?: () => Pythontilstand;
  /** bin-mappen til Leivs Python (ekte sti), eller null når den ikke er installert. */
  leivsBin?: () => string | null;
}): Pythonlinje | undefined {
  if (valg.utenVerktoy || valg.avslatte.includes("kommandoer")) return undefined;
  const plattform = valg.plattform ?? process.platform;
  if (plattform !== "darwin") return undefined;
  if (valg.codex) {
    const bin = (valg.leivsBin ?? leivsBin)();
    if (bin) return { bin };
  }
  if (valg.planlagt) return undefined;
  const tilstand = (valg.tilstand ?? (() => pythontilstand({ plattform })))();
  return tilstand === "ingen" || tilstand === "uten-pakker" ? tilstand : undefined;
}

/** bin-mappen til Leivs Python som ekte sti (uten lenker), eller null. */
function leivsBin(): string | null {
  const aktiv = lesAktivPython();
  if (!aktiv) return null;
  try {
    return fs.realpathSync(aktiv.bin);
  } catch {
    return null;
  }
}
