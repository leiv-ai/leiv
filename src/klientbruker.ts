/**
 * Hvem eier programmet i den andre enden av en lokal forbindelse? Brukes når nettleseren løser inn en engangskode
 * (/?kode=…, se `statisk` i server.ts).
 *
 * «leiv» åpner nettleseren med koden i adressen. På Linux kan alle brukere på maskinen lese argumentene til en prosess
 * (/proc/<pid>/cmdline), også argumentene til xdg-open og nettleseren. En annen bruker kan da se koden og prøve å løse den
 * inn før nettleseren rekker det. Kjernen vet hvem som eier hver forbindelse: /proc/net/tcp og /proc/net/tcp6 har én rad
 * per socket, med eierens uid. Forbindelsen fra nettleseren har nettleserens adresse og port som lokal adresse og
 * serverens adresse og port som fjern adresse. Er eieren en annen bruker, avviser serveren koden uten å bruke den opp.
 *
 * Finnes ikke raden, eller kan /proc ikke leses, godtas koden (som før), og det skrives i loggen.
 * - macOS har ikke /proc. Der åpnes adressen uten å stå i argumentene til noen prosess (src/apne-adresse.ts).
 * - Windows: andre brukere kan ikke lese argumentene til prosessene dine uten å være administrator.
 */
import fs from "node:fs/promises";
import os from "node:os";
import { lagLoggtak } from "./tilgangslogg.js";

/** En rad i /proc/net/tcp eller /proc/net/tcp6. Adressene er på formen fra `kanoniskAdresse`. */
export interface Tcprad {
  lokal: string;
  lokalPort: number;
  fjern: string;
  fjernPort: number;
  /** Tilstanden (01 = ESTABLISHED, 0A = LISTEN, 06 = TIME_WAIT …). */
  tilstand: number;
  uid: number;
  /** 0 når socketen ikke lenger hører til noen prosess (lukket, eller TIME_WAIT). */
  inode: number;
}

/** Endene av en forbindelse, sett fra serveren (som `net.Socket`). */
export interface Forbindelse {
  remoteAddress?: string;
  remotePort?: number;
  localAddress?: string;
  localPort?: number;
}

function ipv4Bytes(a: string): number[] | null {
  const deler = a.split(".");
  if (deler.length !== 4 || !deler.every((d) => /^\d{1,3}$/.test(d) && Number(d) <= 255)) return null;
  return deler.map(Number);
}

/** De 16 bytene i en IPv6-adresse slik Node skriver dem («::1», «::ffff:127.0.0.1», «fe80::1%lo»). */
function ipv6Bytes(a: string): number[] | null {
  const s = a.replace(/%.*$/, "").toLowerCase();
  const dobbel = s.indexOf("::");
  if (dobbel >= 0 && s.indexOf("::", dobbel + 1) >= 0) return null;
  const hode = dobbel >= 0 ? s.slice(0, dobbel) : s;
  const hale = dobbel >= 0 ? s.slice(dobbel + 2) : "";
  const grupper = (t: string, sist: boolean): number[] | null => {
    if (!t) return [];
    const deler = t.split(":");
    const ut: number[] = [];
    for (let i = 0; i < deler.length; i++) {
      const d = deler[i]!;
      if (sist && i === deler.length - 1 && d.includes(".")) {
        const v4 = ipv4Bytes(d);
        if (!v4) return null;
        ut.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
      } else if (/^[0-9a-f]{1,4}$/.test(d)) ut.push(parseInt(d, 16));
      else return null;
    }
    return ut;
  };
  const forst = grupper(hode, dobbel < 0);
  const sist = grupper(hale, true);
  if (!forst || !sist) return null;
  const mangler = 8 - forst.length - sist.length;
  if (dobbel >= 0 ? mangler < 1 : mangler !== 0) return null;
  return [...forst, ...new Array<number>(dobbel >= 0 ? mangler : 0).fill(0), ...sist].flatMap((g) => [g >> 8, g & 0xff]);
}

/** IPv4 som «a.b.c.d», IPv6 som åtte grupper med fire sifre. En IPv4-adresse i IPv6 (::ffff:a.b.c.d) blir IPv4. */
function fraBytes(b: number[]): string {
  if (b.length === 4) return b.join(".");
  if (b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) return b.slice(12).join(".");
  const grupper: string[] = [];
  for (let i = 0; i < 16; i += 2) grupper.push(((b[i]! << 8) | b[i + 1]!).toString(16).padStart(4, "0"));
  return grupper.join(":");
}

/** Adressen på én felles form, så adressen fra Node og adressen fra /proc kan sammenlignes. null for noe annet enn IP. */
export function kanoniskAdresse(a: string | undefined): string | null {
  if (!a) return null;
  const v4 = ipv4Bytes(a);
  if (v4) return fraBytes(v4);
  const v6 = a.includes(":") ? ipv6Bytes(a) : null;
  return v6 ? fraBytes(v6) : null;
}

/**
 * En adresse fra /proc/net/tcp (8 heksadesimale sifre) eller /proc/net/tcp6 (32). Kjernen skriver hvert 32-biters ord i
 * maskinens byterekkefølge: på vanlige maskiner (little-endian) er 127.0.0.1 «0100007F» og ::1
 * «00000000000000000000000001000000».
 */
export function adresseFraProc(hex: string, endian: "LE" | "BE" = os.endianness()): string | null {
  if (!/^(?:[0-9A-Fa-f]{8}){1,4}$/.test(hex) || (hex.length !== 8 && hex.length !== 32)) return null;
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 8) {
    const ord = [0, 2, 4, 6].map((j) => parseInt(hex.slice(i + j, i + j + 2), 16));
    bytes.push(...(endian === "LE" ? ord.reverse() : ord));
  }
  return fraBytes(bytes);
}

const RAD =
  /^\s*\d+:\s+([0-9A-Fa-f]{8}|[0-9A-Fa-f]{32}):([0-9A-Fa-f]{4})\s+([0-9A-Fa-f]{8}|[0-9A-Fa-f]{32}):([0-9A-Fa-f]{4})\s+([0-9A-Fa-f]{2})\s+\S+\s+\S+\s+\S+\s+(\d+)\s+\d+\s+(\d+)/;

/** Radene i innholdet av /proc/net/tcp eller /proc/net/tcp6. Overskriften og linjer som ikke kan tolkes, hoppes over. */
export function tolkProcNetTcp(tekst: string, endian: "LE" | "BE" = os.endianness()): Tcprad[] {
  const rader: Tcprad[] = [];
  for (const linje of tekst.split("\n")) {
    const m = RAD.exec(linje);
    if (!m) continue;
    const lokal = adresseFraProc(m[1]!, endian);
    const fjern = adresseFraProc(m[3]!, endian);
    if (!lokal || !fjern) continue;
    rader.push({
      lokal,
      lokalPort: parseInt(m[2]!, 16),
      fjern,
      fjernPort: parseInt(m[4]!, 16),
      tilstand: parseInt(m[5]!, 16),
      uid: Number(m[6]),
      inode: Number(m[7]),
    });
  }
  return rader;
}

/** Raden for klientens socket: lokal ende er klientens adresse og port, fjern ende er serverens. */
export function finnKlientrad(rader: Tcprad[], f: Forbindelse): Tcprad | undefined {
  const klient = kanoniskAdresse(f.remoteAddress);
  const server = kanoniskAdresse(f.localAddress);
  if (!klient || !server || !f.remotePort || !f.localPort) return undefined;
  return rader.find((r) => r.lokal === klient && r.lokalPort === f.remotePort && r.fjern === server && r.fjernPort === f.localPort);
}

/**
 * «samme» når klientens socket eies av brukeren som kjører Leiv, «annen» når den eies av en annen bruker, og «ukjent» når
 * raden mangler. Root regnes som samme bruker: root kan uansett lese nøkkelfila i datamappen, og WSL videresender
 * localhost fra Windows gjennom en prosess som kjører som root. Men ikke en socket som ikke lenger hører til noen
 * prosess (inode 0): den kan ikke lese svaret, og koden skal ikke brukes opp av den.
 */
export function vurderEier(rad: Tcprad | undefined, egenUid: number): "samme" | "annen" | "ukjent" {
  if (!rad) return "ukjent";
  if (rad.uid === egenUid) return "samme";
  if (rad.uid === 0 && rad.inode !== 0) return "samme";
  return "annen";
}

const PROCFILER = ["/proc/net/tcp", "/proc/net/tcp6"];

export interface Klientsjekkvalg {
  plattform?: NodeJS.Platform;
  /** uid-en til Leiv. Standard: process.getuid(). */
  egenUid?: number;
  /** Leser en fil i /proc (kan byttes ut i tester). */
  les?: (fil: string) => Promise<string>;
  /** Skriver en linje i loggen (standard: Leivs logg med console.error, høyst 30 linjer i minuttet). */
  logg?: (tekst: string) => void;
}

/** Linjene om avviste og usjekkede lenker har et tak, så en annen bruker ikke kan fylle loggen og skyve ut eldre linjer. */
const standardlogg = lagLoggtak();

/**
 * Avgjør om en engangskode fra forbindelsen kan løses inn. «avvis» bare på Linux, og bare når kjernen sier at en annen
 * bruker eier klientens socket. Ellers «godta»: på andre systemer, og når raden ikke finnes eller /proc ikke kan leses
 * (da skrives det i loggen).
 */
export async function sjekkKlientbruker(f: Forbindelse, valg: Klientsjekkvalg = {}): Promise<"godta" | "avvis"> {
  const plattform = valg.plattform ?? process.platform;
  const egenUid = valg.egenUid ?? process.getuid?.();
  if (plattform !== "linux" || egenUid === undefined) return "godta";
  const les = valg.les ?? ((fil: string) => fs.readFile(fil, "latin1"));
  const logg = valg.logg ?? standardlogg;
  const hvor = `${f.remoteAddress ?? "?"}:${f.remotePort ?? "?"}`;

  const rader: Tcprad[] = [];
  const feil: string[] = [];
  for (const fil of PROCFILER) {
    try {
      rader.push(...tolkProcNetTcp(await les(fil)));
    } catch (e) {
      // /proc/net/tcp6 finnes ikke når IPv6 er slått av i kjernen.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || fil === PROCFILER[0]) feil.push(`${fil}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (feil.length && !rader.length) {
    logg(`Tilgang: kunne ikke lese ${feil.join("; ")}. Lenken fra ${hvor} ble godtatt uten å sjekke hvilken bruker som åpnet den.`);
    return "godta";
  }
  const rad = finnKlientrad(rader, f);
  const eier = vurderEier(rad, egenUid);
  if (eier === "ukjent") {
    logg(`Tilgang: fant ikke forbindelsen fra ${hvor} i /proc/net/tcp. Lenken ble godtatt uten å sjekke hvilken bruker som åpnet den.`);
    return "godta";
  }
  if (eier === "annen") {
    logg(`Tilgang: avviste en lenke til arbeidsflaten fra en annen bruker på maskinen (uid ${rad!.uid}, ${hvor}). Koden er ikke brukt opp.`);
    return "avvis";
  }
  return "godta";
}
