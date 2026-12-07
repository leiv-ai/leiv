/**
 * Mappevelgeren i Leiv (GET /api/mapper): hvilke mapper som vises, og sist brukte mappe.
 * - Skjulte mapper (navn som begynner med punktum) og systemmapper skjules som standard: Library i hjemmemappen på Mac,
 *   AppData og de gamle snarveiene i brukermappen på Windows, og systemmappene øverst på disken (det Finder og
 *   Filutforsker også skjuler). «Vis skjulte mapper» viser alt.
 * - Velgeren starter i mappen brukeren sist valgte, når den finnes (lagret i mappevelger.json i datamappen).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATAMAPPE, lesJson, skrivJson } from "./stier.js";

const SIST_FIL = () => path.join(DATAMAPPE, "mappevelger.json");

/** Systemmapper i hjemmemappen. På Windows er de gamle navnene snarveier (koblingspunkter) til AppData og Dokumenter. */
const I_HJEM: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["Library"],
  win32: [
    "AppData",
    "Application Data",
    "Cookies",
    "Local Settings",
    "My Documents",
    "NetHood",
    "PrintHood",
    "Recent",
    "SendTo",
    "Start Menu",
    "Templates",
  ],
};

/** Systemmapper øverst på disken («/» på Mac, «C:\» på Windows). Mappene som begynner med $ på Windows, skjules også. */
const PA_ROT: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["bin", "cores", "dev", "etc", "opt", "private", "sbin", "tmp", "usr", "var"],
  win32: ["System Volume Information", "Recovery", "Config.Msi", "ProgramData", "Documents and Settings", "MSOCache", "OneDriveTemp"],
};

/** Mac og Windows skiller ikke store og små bokstaver i filnavn. */
const sammenlign = (a: string, b: string, plattform: NodeJS.Platform) =>
  plattform === "linux" ? a === b : a.toLowerCase() === b.toLowerCase();

/**
 * Om mappen `navn` i `forelder` er skjult eller en systemmappe som velgeren ikke viser som standard. `forelder` er en
 * absolutt sti på plattformen. `plattform` og `hjem` kan settes i tester.
 */
export function erSkjultMappe(
  forelder: string,
  navn: string,
  valg: { plattform?: NodeJS.Platform; hjem?: string } = {},
): boolean {
  const plattform = valg.plattform ?? process.platform;
  if (navn.startsWith(".")) return true;
  const sti = plattform === "win32" ? path.win32 : path.posix;
  const her = sti.resolve(forelder);
  const hjem = sti.resolve(valg.hjem ?? os.homedir());
  if (sammenlign(her, hjem, plattform) && (I_HJEM[plattform] ?? []).some((n) => sammenlign(n, navn, plattform))) return true;
  if (sti.parse(her).root === her) {
    if (plattform === "win32" && navn.startsWith("$")) return true;
    if ((PA_ROT[plattform] ?? []).some((n) => sammenlign(n, navn, plattform))) return true;
  }
  return false;
}

/** Undermappene i `sti`, sortert på norsk. Skjulte mapper og systemmapper bare med `skjulte`. Kaster hvis mappen ikke kan leses. */
export function listMapper(sti: string, skjulte = false): string[] {
  return fs
    .readdirSync(sti, { withFileTypes: true })
    .filter((e) => e.isDirectory() && (skjulte || !erSkjultMappe(sti, e.name)))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, "nb"));
}

const erMappe = (sti: string) => {
  try {
    return fs.statSync(sti).isDirectory();
  } catch {
    return false;
  }
};

/** Mappen brukeren sist valgte i velgeren, når den fortsatt finnes. */
export function sistBrukteMappe(): string | undefined {
  const sti = lesJson<{ sti?: unknown }>(SIST_FIL(), {}).sti;
  return typeof sti === "string" && path.isAbsolute(sti) && erMappe(sti) ? sti : undefined;
}

/** Husker mappen brukeren valgte. Gir false (og lagrer ingenting) når stien ikke er en mappe som finnes. */
export function huskMappe(sti: unknown): boolean {
  if (typeof sti !== "string" || sti.length > 4096 || !path.isAbsolute(sti) || !erMappe(sti)) return false;
  skrivJson(SIST_FIL(), { sti: path.resolve(sti) });
  return true;
}

/** Kontrollerer at serveren kan åpne en valgt arbeidsmappe uten å lese innholdet. */
export function kanApneArbeidsmappe(sti: unknown): sti is string {
  if (typeof sti !== "string" || !path.isAbsolute(sti)) return false;
  try {
    fs.opendirSync(sti).closeSync();
    return true;
  } catch {
    return false;
  }
}

/** Oppretter bare den nye undermappen. En eksisterende mappe må velges uttrykkelig. */
export function opprettLeivmappe(forelder: unknown): string {
  if (typeof forelder !== "string" || !path.isAbsolute(forelder)) throw new Error("Velg mappen der Leiv skal opprette arbeidsmappen.");
  const sti = path.join(forelder, "Leiv");
  try {
    fs.mkdirSync(sti, { mode: 0o700 });
  } catch (feil) {
    if ((feil as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("Det finnes allerede noe som heter «Leiv» her. Velg den eksisterende mappen eller en annen arbeidsmappe.");
    }
    throw new Error("Leiv får ikke opprette en mappe her. Velg en annen arbeidsmappe.");
  }
  return sti;
}
