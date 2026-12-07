/**
 * Nøkkelen til arbeidsflaten. Serveren lager en ny nøkkel ved hver oppstart og lagrer den kryptert med en nøkkel fra systemets nøkkelring i
 * Leivs datamappe (som har modus 0700). Bare brukeren selv kan lese den. Andre brukere på samme maskin (terminalservere,
 * delte Linux-servere) når 127.0.0.1 like godt som eieren, så nøkkelen gis aldri ut over HTTP:
 * - Kommandoen «leiv» leser nøkkelen fra fila, bekrefter at det er Leiv som svarer på porten (se `tilgangsbevis`), og ber
 *   om en engangskode. Nettleseren åpnes med koden, og serveren bytter den mot en egen øktnøkkel i adressens fragment
 *   (/#okt=…). Arbeidsflaten sender øktnøkkelen i hodet x-leiv-token. Ingen nøkkel ligger i en informasjonskapsel.
 * - Koden gjelder ett minutt og én gang, men den står i adressen nettleseren åpnes med. På macOS åpnes adressen uten å stå
 *   i argumentene til noen prosess (src/apne-adresse.ts). På Linux kan alle brukere lese argumentene til xdg-open og
 *   nettleseren, så serveren godtar bare koden fra en forbindelse som eies av samme bruker (src/klientbruker.ts). På
 *   Windows kan andre brukere ikke lese argumentene uten å være administrator.
 * - Leivs MCP-server får nøkkelen i miljøet (LEIV_TOKEN), aldri i argumentene til en prosess.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { skrivBeskyttet, lesBeskyttet, medHvelvlas } from "./nokkelhvelv.js";
import { stier } from "./stier.js";

/** Fila med nøkkelen til Leiv på porten. */
export function nokkelfil(port: number): string {
  return path.join(stier.tmp, `nokkel-${port}`);
}

/** Skriver nøkkelen (modus 0600). Kalles først når serveren lytter, så en opptatt port ikke overskriver nøkkelen til den som kjører. */
export function skrivTilgangsnokkel(port: number, nokkel: string): void {
  fs.mkdirSync(stier.tmp, { recursive: true, mode: 0o700 });
  const fil = nokkelfil(port);
  medHvelvlas(fil, () => skrivBeskyttet(fil, nokkel));
}

/** Nøkkelen til Leiv på porten, eller null hvis ingen Leiv for denne brukeren har lyttet der. */
export function lesTilgangsnokkel(port: number): string | null {
  try {
    const nokkel = lesBeskyttet(nokkelfil(port)) ?? "";
    return /^[0-9a-f]{32,}$/.test(nokkel) ? nokkel : null;
  } catch {
    return null;
  }
}

/** Fjerner fila når serveren stopper, men bare hvis den fortsatt er vår (en ny Leiv kan ha tatt porten). */
export function fjernTilgangsnokkel(port: number, nokkel: string): void {
  const fil = nokkelfil(port);
  if (fs.existsSync(fil)) medHvelvlas(fil, () => {
    if (lesTilgangsnokkel(port) === nokkel) fs.rmSync(fil, { force: true });
  });
}

/**
 * Beviset på at den som svarer på porten, kjenner nøkkelen: HMAC av en tilfeldig utfordring fra «leiv». Et annet program
 * på porten (for eksempel fra en annen bruker) kan svare 200 på alt, men ikke regne ut dette.
 */
export function tilgangsbevis(nokkel: string, utfordring: string): string {
  return crypto.createHmac("sha256", nokkel).update(`leiv:${utfordring}`).digest("hex");
}

/** Lar CLI be om serverens bevis før den sender en tilgangsnøkkel til porten. */
export function klientbevis(nokkel: string, utfordring: string): string {
  return crypto.createHmac("sha256", nokkel).update(`leiv-klient:${utfordring}`).digest("hex");
}

/**
 * Sammenligner to nøkler uten å lekke noe gjennom tiden sammenligningen tar. Lengden sammenlignes i byte: en verdi med
 * tegn utenfor ASCII kan ha like mange tegn som nøkkelen, men flere byte.
 */
export function likNokkel(a: string | undefined, b: string): boolean {
  if (typeof a !== "string") return false;
  const oppgitt = Buffer.from(a);
  const riktig = Buffer.from(b);
  if (oppgitt.length !== riktig.length) return false;
  return crypto.timingSafeEqual(oppgitt, riktig);
}
