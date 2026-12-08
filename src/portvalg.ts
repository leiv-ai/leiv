/**
 * Første port fra flagget `--port` eller miljøvariabelen LEIV_PORT. Brukes av «leiv start», «leiv tjeneste»,
 * skrivebordsappen og automatisk oppstart (som tar LEIV_PORT med inn i tjenesten). Ingen andre avhengigheter, så
 * autostart.ts kan bruke den uten å laste serveren.
 */

/** Hvor porten kom fra: flagget `--port` eller miljøvariabelen LEIV_PORT. */
export type Portkilde = "--port" | "LEIV_PORT";

/** Standardporten (samme som STANDARD_PORT i server.ts). */
const STANDARD = 4790;
/** Laveste port Leiv godtar. Lavere porter krever administrator på Mac og Linux. */
export const MINSTE_PORT = 1024;

/**
 * Første port fra `--port` eller LEIV_PORT (`--port` går foran). Uten noen av dem: `standard`. Med `ti` (standard) prøver
 * Leiv porten og de ni neste, så den høyeste første porten er 65526. Kaster en norsk feil for en verdi som ikke er en port.
 */
export function lesForstePort(
  fraFlagg: string | undefined,
  fraMiljo: string | undefined,
  valg: { standard?: number; ti?: boolean } = {},
): { port: number; kilde: Portkilde | null } {
  const kilde: Portkilde | null = fraFlagg !== undefined ? "--port" : fraMiljo !== undefined && fraMiljo.trim() !== "" ? "LEIV_PORT" : null;
  if (!kilde) return { port: valg.standard ?? STANDARD, kilde: null };
  const verdi = (kilde === "--port" ? fraFlagg! : fraMiljo!).trim();
  const hoyeste = valg.ti === false ? 65_535 : 65_526;
  const port = /^\d{1,5}$/.test(verdi) ? Number(verdi) : NaN;
  if (port >= MINSTE_PORT && port <= hoyeste) return { port, kilde };
  const vist = verdi.replace(/[^\x20-\x7e]/g, "?").slice(0, 20) || "tom";
  const ti = valg.ti === false ? "" : " Leiv prøver porten og de ni neste.";
  throw new Error(`${kilde} må være et helt tall fra ${MINSTE_PORT} til ${hoyeste}, men er «${vist}».${ti}`);
}
