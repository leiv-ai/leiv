/**
 * Tekst til Leivs logg (skrivebord.log, og tjenesteloggene ved automatisk oppstart). Loggen deles gjerne når noe går galt,
 * så den skal ikke ha oppgavenavn, filinnhold eller fulle stier under hjemmemappen. Hjemmemappen byttes ut med en
 * plassholder, og feil fra filsystemet skrives med feilkoden (se kjoretid/hjemmemappe.mjs).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { feilForLogg, skjulHjemmemappe } from "../kjoretid/hjemmemappe.mjs";

export { feilForLogg, skjulHjemmemappe };

/** Største tjenestelogg før den roteres, og hvor ofte størrelsen sjekkes mens tjenesten kjører. */
const TJENESTELOGG_MAKS = 1_000_000;
const TJENESTELOGG_SJEKK_MS = 60 * 60 * 1000;

/**
 * Lar alt som skrives til strømmen, gå gjennom `skjul` først. Tjenesten skriver rett til filene launchd har åpnet
 * (src/autostart.ts), uten skrivebordsappens loggfil imellom, så hjemmemappen må byttes ut her.
 */
export function vaskUtskrift(strom: NodeJS.WriteStream, skjul: (tekst: string) => string = skjulHjemmemappe): void {
  const skriv = strom.write.bind(strom) as (...a: unknown[]) => boolean;
  strom.write = ((data: unknown, ...resten: unknown[]) => {
    if (typeof data === "string") return skriv(skjul(data), ...resten);
    if (data instanceof Uint8Array) return skriv(Buffer.from(skjul(Buffer.from(data).toString("utf8")), "utf8"), ...resten);
    return skriv(data, ...resten);
  }) as typeof strom.write;
}

/**
 * Roterer en logg som en annen prosess har åpnet for oss (launchd åpner filen og gir den videre som `fd`). Filen kan ikke
 * flyttes, for da skriver tjenesten videre i den flyttede filen. Den siste delen kopieres derfor til `<fil>.1` (uten
 * hjemmemappen), og filen tømmes. launchd åpner filen for å legge til på slutten, så neste linje havner først i den tomme
 * filen. Gir true når loggen ble rotert.
 */
export function roterApenLogg(fd: number, fil: string, maks = TJENESTELOGG_MAKS, skjul: (tekst: string) => string = skjulHjemmemappe): boolean {
  try {
    const apen = fs.fstatSync(fd);
    const paDisk = fs.statSync(fil);
    if (!apen.isFile() || apen.ino !== paDisk.ino || apen.dev !== paDisk.dev || apen.size <= maks) return false;
    const lengde = Math.min(apen.size, maks);
    const del = Buffer.alloc(lengde);
    const kilde = fs.openSync(fil, "r");
    try {
      fs.readSync(kilde, del, 0, lengde, apen.size - lengde);
    } finally {
      fs.closeSync(kilde);
    }
    const gammel = `${fil}.1`;
    fs.rmSync(gammel, { force: true });
    fs.writeFileSync(gammel, skjul(del.toString("utf8")), { mode: 0o600 });
    fs.ftruncateSync(fd, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * For «leiv tjeneste»: hjemmemappen byttes ut i alt tjenesten skriver. På Mac skriver launchd utskriften til
 * ~/Library/Logs/Leiv/tjeneste.log og tjeneste.err.log. De roteres ved oppstart og deretter hver time.
 */
export function startTjenestelogg(valg: { plattform?: NodeJS.Platform; mappe?: string } = {}): void {
  vaskUtskrift(process.stdout);
  vaskUtskrift(process.stderr);
  if ((valg.plattform ?? process.platform) !== "darwin") return;
  const mappe = valg.mappe ?? path.join(os.homedir(), "Library", "Logs", "Leiv");
  const roter = () => {
    roterApenLogg(1, path.join(mappe, "tjeneste.log"));
    roterApenLogg(2, path.join(mappe, "tjeneste.err.log"));
  };
  roter();
  setInterval(roter, TJENESTELOGG_SJEKK_MS).unref();
}
