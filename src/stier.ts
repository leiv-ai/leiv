import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { skjulHjemmemappe } from "../kjoretid/hjemmemappe.mjs";

/** Rotmappen til Leiv-pakken (der ferdigheter/, kurs/ og SYSTEM_PROMPT.md ligger). */
export const PAKKEROT = process.env.LEIV_PAKKEROT
  ? path.resolve(process.env.LEIV_PAKKEROT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Brukerens datamappe. Kan overstyres med LEIV_HJEM. */
export function gjeldendeDatamappe(): string {
  return process.env.LEIV_HJEM ? path.resolve(process.env.LEIV_HJEM) : path.join(os.homedir(), ".leiv");
}
export const DATAMAPPE = gjeldendeDatamappe();

export const stier = {
  konfig: path.join(DATAMAPPE, "konfig.json"),
  nokler: path.join(DATAMAPPE, "nokler.json"),
  okter: path.join(DATAMAPPE, "okter"),
  prosjekter: path.join(DATAMAPPE, "prosjekter.json"),
  kursfremdrift: path.join(DATAMAPPE, "kursfremdrift.json"),
  /** Retningen brukeren har valgt i Lær og Lær-mappen: { spor, endret, laermappe } (src/innhold.ts). */
  kursvalg: path.join(DATAMAPPE, "kursvalg.json"),
  /** Fremdriften i casene i Lær: «Prøvd» og «Prøvd og forbedret» per case og del (src/kurscaser.ts). */
  kurscaser: path.join(DATAMAPPE, "kurscaser.json"),
  lovdata: path.join(DATAMAPPE, "lovdata"),
  egneFerdigheter: path.join(DATAMAPPE, "ferdigheter"),
  tmp: path.join(DATAMAPPE, "tmp"),
  ferdigheter: path.join(PAKKEROT, "ferdigheter"),
  kurs: path.join(PAKKEROT, "kurs"),
  systemprompt: path.join(PAKKEROT, "SYSTEM_PROMPT.md"),
  /** Brukervilkårene (src/vilkar.ts). */
  vilkar: path.join(PAKKEROT, "BRUKERVILKAR.md"),
  /** Grensesnittet. Kan overstyres med LEIV_UI (nyttig under utvikling og testing). */
  ui: process.env.LEIV_UI ? path.resolve(process.env.LEIV_UI) : path.join(PAKKEROT, "dist", "ui"),
  /** Leivs kopier av Claude Code og Codex: agenter/<claude-code|codex>/<versjon>/ (src/agenter/agentkopi.ts). */
  agenter: path.join(DATAMAPPE, "agenter"),
  /** Python for Leiv: python/<id>/ (bin/, lib/) og python/aktiv.json (src/python/installasjon.ts). */
  python: path.join(DATAMAPPE, "python"),
  /** Bufret modellkatalog (src/modellkatalog.ts). Kan slettes; den hentes på nytt. */
  modellkatalog: path.join(DATAMAPPE, "modellkatalog.json"),
  /** «Om meg», det Leiv husker om brukeren og bryterne for minnet (src/minne.ts). Bare serveren skriver den, med 0600. */
  minne: path.join(DATAMAPPE, "minne.json"),
};

export function sikreMappe(mappe: string): string {
  fs.mkdirSync(mappe, { recursive: true });
  return mappe;
}

/** Filer som er sikkerhetskopiert fordi de ikke kunne tolkes (fil + endringstid), så hver versjon bare kopieres én gang. */
const kopiertOdelagt = new Set<string>();

/**
 * Leser en JSON-fil. Finnes den ikke, gis `standard`. Kan den ikke tolkes (for eksempel et komma for mye etter håndredigering),
 * gis også `standard`, men først tas en kopi (`<fil>.odelagt-<tid>`) og det skrives en advarsel. Neste lagring skriver da en ny
 * fil uten at det gamle innholdet går tapt for godt.
 */
export function lesJson<T>(fil: string, standard: T): T {
  let tekst: string;
  try {
    tekst = fs.readFileSync(fil, "utf8");
  } catch {
    return standard;
  }
  try {
    return JSON.parse(tekst) as T;
  } catch {
    sikkerhetskopierOdelagt(fil);
    return standard;
  }
}

function sikkerhetskopierOdelagt(fil: string): void {
  try {
    const { mtimeMs, size } = fs.statSync(fil);
    const nokkel = `${fil}:${mtimeMs}:${size}`;
    if (kopiertOdelagt.has(nokkel)) return;
    kopiertOdelagt.add(nokkel);
    const kopi = `${fil}.odelagt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.copyFileSync(fil, kopi, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(kopi, fs.statSync(fil).mode & 0o777);
    console.error(
      `Advarsel: «${path.basename(fil)}» kunne ikke leses (ugyldig JSON). Leiv bruker standardverdier til filen er rettet. ` +
        `En kopi av innholdet ligger i ${skjulHjemmemappe(kopi)}.`,
    );
  } catch {}
}

export function skrivJson(fil: string, data: unknown, privat = false): void {
  sikreMappe(path.dirname(fil));
  skrivAtomisk(fil, JSON.stringify(data, null, 2), privat ? 0o600 : 0o644);
}

/**
 * Skriver fila via en ny midlertidig fil i samme mappe og flytter den på plass. Den midlertidige fila har et tilfeldig navn
 * og opprettes alltid ny («wx», og O_NOFOLLOW der det finnes), så den kan ikke være en fil eller snarvei som lå der fra
 * før. Modusen settes på den åpne fila, så den gjelder uansett umask.
 */
export function skrivAtomisk(fil: string, innhold: string | Buffer, modus = 0o644): void {
  const tmp = `${fil}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  const flagg = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0);
  const fd = fs.openSync(tmp, flagg, modus);
  try {
    try {
      if (process.platform !== "win32") fs.fchmodSync(fd, modus);
      fs.writeFileSync(fd, innhold);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, fil);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
