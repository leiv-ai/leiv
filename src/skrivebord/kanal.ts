/**
 * Kanalen fra Leiv-serveren til skrivebordsappen (Nodes IPC, se protokoll.ts). Finnes bare når serveren er startet
 * av appen («start --skrivebord»): LEIV_SKRIVEBORD=1 og process.send. Ellers gjør funksjonene her ingenting.
 */
import crypto from "node:crypto";
import type { MeldingFraApp, MeldingTilApp } from "./protokoll.js";

/** Om denne prosessen er serveren i skrivebordsappen, med en åpen kanal til hovedprosessen. */
export function iSkrivebordsapp(): boolean {
  return process.env.LEIV_SKRIVEBORD === "1" && typeof process.send === "function" && process.connected !== false;
}

/** Sender en melding til appen. Gir false når det ikke finnes noen app å sende til. */
export function sendTilApp(melding: MeldingTilApp): boolean {
  if (!iSkrivebordsapp()) return false;
  try {
    return process.send!(melding);
  } catch {
    return false;
  }
}

type Svar = Extract<MeldingFraApp, { id: string }>;

/**
 * Sender en forespørsel med ny id og venter på svaret med samme id og typen `svarType`. Gir null når det ikke finnes
 * noen app, eller når svaret ikke kommer innen `tidsfristMs`.
 */
export function sporApp<T extends Svar["type"]>(
  lag: (id: string) => MeldingTilApp,
  svarType: T,
  tidsfristMs = 5_000,
): Promise<Extract<Svar, { type: T }> | null> {
  if (!iSkrivebordsapp()) return Promise.resolve(null);
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const lytter = (m: unknown) => {
      const svar = m as Partial<Svar> | null;
      if (!svar || svar.type !== svarType || svar.id !== id) return;
      ferdig(svar as Extract<Svar, { type: T }>);
    };
    const tidsfrist = setTimeout(() => ferdig(null), tidsfristMs);
    tidsfrist.unref();
    const ferdig = (svar: Extract<Svar, { type: T }> | null) => {
      clearTimeout(tidsfrist);
      process.off("message", lytter);
      resolve(svar);
    };
    process.on("message", lytter);
    if (!sendTilApp(lag(id))) ferdig(null);
  });
}
