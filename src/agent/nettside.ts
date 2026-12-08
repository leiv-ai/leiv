/**
 * `hent_nettside`: henter én åpen nettside og gir innholdet som lesbar tekst, uten nettleser, kobling eller tilleggsprogram.
 *
 * Trygghet (de samme reglene som Leivs nettleser, se src/koblinger/nettlesernett.ts):
 * - Bare http og https, uten brukernavn eller passord i adressen og uten porter nettlesere sperrer.
 * - Vertsnavnet slås opp i DNS ved hver tilkobling (også etter hver videresending), og alle IP-adressene må være offentlige
 *   (`velgNettleseradresse`). Tilkoblingen går til den kontrollerte IP-adressen, så et nytt oppslag ikke kan gi en annen.
 * - HTTPS kontrollerer sertifikatet mot vertsnavnet som vanlig.
 * - Ingen informasjonskapsler, ingen innloggingsdata, ingen Referer og ingen proxy (forespørselen går direkte).
 * - Grenser for tid, størrelse (også etter utpakking), antall videresendinger og innholdstype.
 * - Et nytt nettsted godkjennes som i nettleseren (`vurderNettsidehenting` i src/koblinger/index.ts), også når en side
 *   sender videre til et annet nettsted.
 * Innholdet merkes som data, ikke instrukser, med adressen og tidspunktet.
 */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import zlib from "node:zlib";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { velgNettleseradresse } from "../koblinger/nettlesernett.js";
import { DATAMERKE, lokalAdresse, nettsideadresse, vurderNettsidehenting } from "../koblinger/index.js";
import { normaliserDomene } from "../koblinger/nettleser.js";
import { htmlTilTekst, htmlTittel } from "../htmltekst.js";
import { VERSJON } from "../versjon.js";
import type { Verktoykontekst } from "./verktoy.js";

/** Grensene for én henting. */
export const NETTSIDEGRENSER = {
  /** Hele hentingen: DNS, tilkobling, svar og innhold. Tiden begynner på nytt etter at brukeren har godkjent en videresending. */
  tidMs: 20_000,
  /** Største innhold, både slik det kommer og etter utpakking. */
  maksBytes: 5 * 1024 * 1024,
  maksOmdirigeringer: 5,
  /** Tegn modellen får per kall. Resten hentes med `fra_tegn`. */
  maksTegn: 40_000,
  maksAdresselengde: 2048,
};
export type Nettsidegrenser = typeof NETTSIDEGRENSER;

/**
 * Porter nettlesere ikke kobler til («bad port» i WHATWG Fetch-standarden, https://fetch.spec.whatwg.org/#port-blocking).
 * Der kjører e-post, filoverføring, SSH og andre tjenester som kan misbrukes med en vanlig HTTP-forespørsel.
 */
const SPERREDE_PORTER = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113,
  115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556,
  563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667,
  6668, 6669, 6679, 6697, 10080,
]);

const VIDERESENDING = new Set([301, 302, 303, 307, 308]);
const ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,application/json;q=0.8,text/csv;q=0.8,application/pdf;q=0.7,*/*;q=0.1";
const BRUKERAGENT = `Leiv/${VERSJON} (+https://github.com/leiv-ai/leiv)`;
const KUTTET_SIDE = "[Resten av siden er ikke tatt med, fordi den er svært stor.]";

/** En feil med en norsk melding agenten kan vise brukeren. */
export class Nettsidefeil extends Error {}

/** Valg for `hentNettside`. Bare Leivs egen kode setter dem. Modellen kan ikke sette hoder, porter eller kroker. */
export interface Hentevalg {
  signal?: AbortSignal;
  /** Godkjenning når siden sender videre til et annet nettsted. Uten den stoppes slike videresendinger. */
  godkjennVidere?: (nyAdresse: string, fra: string) => Promise<boolean>;
  /** Bare for tester: navneoppslaget (se `velgNettleseradresse`). */
  oppslag?: (vert: string) => Promise<string[]>;
  /** Bare for tester: tilkoblingen til den kontrollerte IP-adressen (TCP). TLS legges over som ellers. */
  koble?: (ip: string, port: number) => net.Socket;
  /** Bare for tester: sertifikatene HTTPS stoler på (i stedet for de vanlige). */
  ca?: string | Buffer;
  /** Bare for tester: navnet sertifikatet kontrolleres mot (i stedet for vertsnavnet). */
  sertifikatnavn?: string;
  /** Bare for tester: lavere grenser. */
  grenser?: Partial<Nettsidegrenser>;
}

/**
 * Krokene `hent_nettside` bruker når verktøyet kjøres gjennom `utforVerktoy`. BARE FOR TESTER: produksjonskoden setter dem
 * aldri, og de kan ikke settes fra inndataene, miljøvariabler eller innstillingene, bare av kode i samme prosess (som
 * `navneoppslag` i src/koblinger/index.ts).
 */
export const nettsidekroker: Pick<Hentevalg, "oppslag" | "koble" | "ca" | "sertifikatnavn" | "grenser"> = {};

/** Svaret fra en henting. */
export interface Nettsidesvar {
  /** Den endelige adressen. */
  adresse: string;
  /** Alle adressene, fra den første til den endelige. */
  ledd: string[];
  status: number;
  /** Content-Type slik nettstedet sendte den. */
  innholdstype: string;
  data: Buffer;
  hentet: Date;
  /** Siden kom over http etter en videresending fra https. */
  ukryptert?: boolean;
  /** Adressen i Refresh-hodet, når nettstedet ber nettleseren gå videre. */
  refresh?: string;
}

/**
 * Kontrollerer en adresse før den hentes: bare http og https, ingen brukernavn eller passord, ingen sperret port, ingen
 * adresse på denne maskinen eller i det lokale nettverket, høyst `maksAdresselengde` tegn og uten tabulator og linjeskift.
 * `#fragment` fjernes. URL-tolkeren normaliserer vertsnavnet (IDN blir punycode, og 0x7f.1 blir 127.0.0.1).
 */
export function kontrollerAdresse(adresse: string, grenser: Pick<Nettsidegrenser, "maksAdresselengde"> = NETTSIDEGRENSER): URL {
  if (adresse.length > grenser.maksAdresselengde) throw new Nettsidefeil(`Adressen er for lang (over ${grenser.maksAdresselengde} tegn).`);
  if (/[\t\r\n]/.test(adresse)) throw new Nettsidefeil("Adressen kan ikke inneholde tabulator eller linjeskift.");
  let url: URL;
  try {
    url = new URL(adresse);
  } catch {
    throw new Nettsidefeil("Det er ikke en gyldig nettadresse.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Nettsidefeil("hent_nettside kan bare hente vanlige nettsider (adresser som starter med http:// eller https://).");
  }
  if (url.username || url.password) throw new Nettsidefeil("Adressen inneholder brukernavn eller passord. Leiv sender ikke innloggingsdata til nettsider.");
  if (url.port && SPERREDE_PORTER.has(Number(url.port))) throw new Nettsidefeil(`Port ${url.port} er sperret. Den brukes av andre tjenester enn nettsider.`);
  const vert = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!vert) throw new Nettsidefeil("Adressen mangler nettsted.");
  if (lokalAdresse(vert)) throw new Nettsidefeil(lokalMelding(vert));
  url.hash = "";
  return url;
}

const lokalMelding = (vert: string) =>
  `Leiv henter bare fra offentlige nettsteder. ${vert} peker til denne maskinen, et lokalt nettverk eller en annen adresse som ikke er offentlig.`;

/** Samme nettsted: likt vertsnavn, eller bare «www.» lagt til eller fjernet. */
function sammeNettsted(a: string, b: string): boolean {
  if (a === b) return true;
  const na = normaliserDomene(a);
  return Boolean(na) && na === normaliserDomene(b);
}

/** Venter på `p`, men gir opp når `signal` avbrytes (et DNS-oppslag kan ikke avbrytes). */
function medAvbrudd<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((ok, feil) => {
    const avbryt = () => feil(signal.reason);
    signal.addEventListener("abort", avbryt, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", avbryt);
        ok(v);
      },
      (e) => {
        signal.removeEventListener("abort", avbryt);
        feil(e);
      },
    );
  });
}

/** En norsk melding for en feil fra DNS, tilkoblingen, TLS eller HTTP-tolkeren. */
function oversettFeil(e: unknown, vert: string): Error {
  if (e instanceof Nettsidefeil) return e;
  const kode = String((e as NodeJS.ErrnoException)?.code ?? "");
  const melding = String((e as Error)?.message ?? "");
  if (/^(ENOTFOUND|EAI_AGAIN|EAI_FAIL|EAI_NONAME|ENODATA|ESERVFAIL|ENONAME)$/.test(kode)) return new Nettsidefeil(`Fant ikke nettstedet ${vert}.`);
  if (kode === "ECONNREFUSED") return new Nettsidefeil(`${vert} tok ikke imot forbindelsen.`);
  if (kode === "ECONNRESET" || kode === "EPIPE" || /socket hang up/i.test(melding)) return new Nettsidefeil(`Forbindelsen til ${vert} ble brutt.`);
  if (kode === "EHOSTUNREACH" || kode === "ENETUNREACH" || kode === "ETIMEDOUT") return new Nettsidefeil(`Leiv fikk ikke kontakt med ${vert}.`);
  if (/CERT|SELF_SIGNED|VERIFY|ISSUER|ERR_TLS|ERR_SSL|ALTNAME/.test(kode) || /certificate|ssl|tls/i.test(melding)) {
    return new Nettsidefeil(`Leiv kunne ikke bekrefte sertifikatet til ${vert}, så siden ble ikke hentet.`);
  }
  if (kode.startsWith("HPE_") || kode === "ERR_INVALID_CHAR" || kode === "ERR_INVALID_HTTP_TOKEN") return new Nettsidefeil(`Svaret fra ${vert} kunne ikke tolkes.`);
  if (/^Z_|BROTLI/.test(kode)) return new Nettsidefeil(`Leiv kunne ikke pakke ut svaret fra ${vert}.`);
  return new Nettsidefeil(`Leiv kunne ikke hente siden fra ${vert}.`);
}

/** Én forespørsel: DNS-oppslag og kontroll, tilkobling til den kontrollerte IP-adressen, og svarhodene. */
async function ettLedd(url: URL, valg: Hentevalg, signal: AbortSignal): Promise<http.IncomingMessage> {
  const vert = url.hostname.replace(/^\[(.*)\]$/, "$1");
  let ip: string;
  try {
    ip = await medAvbrudd(velgNettleseradresse(url.hostname, undefined, valg.oppslag), signal);
  } catch (e) {
    if (signal.aborted) throw e;
    // `velgNettleseradresse` gir en feil uten kode når en adresse ikke er offentlig. DNS-feil har kode.
    if ((e as NodeJS.ErrnoException)?.code) throw oversettFeil(e, vert);
    throw new Nettsidefeil(lokalMelding(vert));
  }
  const https = url.protocol === "https:";
  const port = Number(url.port) || (https ? 443 : 80);
  return new Promise<http.IncomingMessage>((ok, feil) => {
    const req = http.request(
      {
        method: "GET",
        host: ip,
        port,
        path: `${url.pathname}${url.search}`,
        signal,
        setHost: false,
        insecureHTTPParser: false,
        headers: {
          host: url.host,
          "user-agent": BRUKERAGENT,
          accept: ACCEPT,
          "accept-language": "nb-NO,nb;q=0.9,no;q=0.8,nn;q=0.7,en;q=0.5",
          "accept-encoding": "gzip, deflate, br",
          connection: "close",
        },
        // Ingen agent: ingen gjenbruk av forbindelser, ingen proxy fra miljøet og ingen nye DNS-oppslag. Forbindelsen går
        // til den kontrollerte IP-adressen.
        createConnection: () => {
          const raa = valg.koble ? valg.koble(ip, port) : net.connect({ host: ip, port, autoSelectFamily: false });
          if (!https) return raa;
          return tls.connect({
            socket: raa,
            // Sertifikatet kontrolleres mot vertsnavnet (SNI). En IP-adresse sendes ikke som SNI.
            ...(net.isIP(vert) ? { host: vert } : { host: vert, servername: vert }),
            rejectUnauthorized: true,
            ALPNProtocols: ["http/1.1"],
            ...(valg.ca ? { ca: valg.ca } : {}),
            ...(valg.sertifikatnavn ? { checkServerIdentity: (_v: string, s: tls.PeerCertificate) => tls.checkServerIdentity(valg.sertifikatnavn!, s) } : {}),
          });
        },
      },
      ok,
    );
    req.on("error", feil);
    req.end();
  });
}

/** Teller bytene som går gjennom, og stopper over `maks`. */
function teller(maks: number): Transform {
  let n = 0;
  return new Transform({
    transform(bit: Buffer, _koding, ferdig) {
      n += bit.length;
      if (n > maks) ferdig(new Nettsidefeil(`Siden er for stor (over ${Math.round(maks / 1024 / 1024)} MB).`));
      else ferdig(null, bit);
    },
  });
}

/** Leser innholdet, med grense før og etter utpakking. */
async function lesInnhold(svar: http.IncomingMessage, grenser: Nettsidegrenser, signal: AbortSignal): Promise<Buffer> {
  const lengde = Number(svar.headers["content-length"]);
  if (Number.isFinite(lengde) && lengde > grenser.maksBytes) {
    svar.destroy();
    throw new Nettsidefeil(`Siden er for stor (over ${Math.round(grenser.maksBytes / 1024 / 1024)} MB).`);
  }
  const koding = String(svar.headers["content-encoding"] ?? "").trim().toLowerCase();
  let utpakking: Transform | undefined;
  if (koding === "gzip" || koding === "x-gzip") utpakking = zlib.createGunzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH });
  else if (koding === "deflate") utpakking = zlib.createInflate({ finishFlush: zlib.constants.Z_SYNC_FLUSH });
  else if (koding === "br") utpakking = zlib.createBrotliDecompress();
  else if (koding && koding !== "identity") {
    svar.destroy();
    throw new Nettsidefeil("Nettstedet pakket siden på en måte Leiv ikke kan lese.");
  }
  const deler: Buffer[] = [];
  const samle = async (kilde: AsyncIterable<Buffer>) => {
    for await (const d of kilde) deler.push(d);
  };
  if (utpakking) await pipeline(svar, teller(grenser.maksBytes), utpakking, teller(grenser.maksBytes), samle, { signal });
  else await pipeline(svar, teller(grenser.maksBytes), samle, { signal });
  return Buffer.concat(deler);
}

/** Kort beskrivelse av en HTTP-status. */
function statustekst(status: number): string {
  const kjente: Record<number, string> = { 400: "ugyldig forespørsel", 404: "finnes ikke", 410: "fjernet", 429: "for mange forespørsler", 500: "feil hos nettstedet", 502: "feil hos nettstedet", 503: "ikke tilgjengelig nå", 504: "svarte ikke i tide" };
  return kjente[status] ?? (status >= 500 ? "feil hos nettstedet" : "feil");
}

/**
 * Henter en nettside med alle kontrollene (se toppen av filen). Kaster `Nettsidefeil` med en norsk melding. Følger
 * videresendinger (høyst `maksOmdirigeringer`): samme nettsted følges, et annet går gjennom `godkjennVidere`.
 */
export async function hentNettside(start: string, valg: Hentevalg = {}): Promise<Nettsidesvar> {
  const grenser: Nettsidegrenser = { ...NETTSIDEGRENSER, ...valg.grenser };
  const lagFrist = () => (valg.signal ? AbortSignal.any([valg.signal, AbortSignal.timeout(grenser.tidMs)]) : AbortSignal.timeout(grenser.tidMs));
  let frist = lagFrist();
  const avbrutt = () =>
    valg.signal?.aborted ? new Nettsidefeil("Hentingen ble stoppet.") : new Nettsidefeil(`Nettstedet svarte ikke innen ${Math.round(grenser.tidMs / 1000)} sekunder.`);
  let url = kontrollerAdresse(start, grenser);
  const ledd = [url.href];
  let ukryptert = false;
  for (let n = 0; ; n++) {
    const vert = url.hostname;
    let svar: http.IncomingMessage;
    try {
      svar = await ettLedd(url, valg, frist);
    } catch (e) {
      throw frist.aborted ? avbrutt() : oversettFeil(e, vert);
    }
    const status = svar.statusCode ?? 0;
    if (VIDERESENDING.has(status)) {
      svar.destroy();
      const location = svar.headers.location;
      if (!location) throw new Nettsidefeil(`${vert} sendte videre uten å oppgi en ny adresse.`);
      if (n >= grenser.maksOmdirigeringer) throw new Nettsidefeil(`${vert} sendte videre mer enn ${grenser.maksOmdirigeringer} ganger. Hentingen ble stoppet.`);
      let ny: URL;
      try {
        ny = kontrollerAdresse(new URL(location, url).href, grenser);
      } catch (e) {
        throw new Nettsidefeil(`${vert} sendte videre til en adresse Leiv ikke henter. ${e instanceof Nettsidefeil ? e.message : ""}`.trim());
      }
      if (ledd.includes(ny.href)) throw new Nettsidefeil(`${vert} sender videre i en løkke. Hentingen ble stoppet.`);
      if (!sammeNettsted(url.hostname, ny.hostname)) {
        const ok = valg.godkjennVidere ? await valg.godkjennVidere(ny.href, url.href) : false;
        if (!ok) throw new Nettsidefeil(`${vert} sendte videre til ${ny.hostname}, og det nettstedet er ikke godkjent. Adressen var ${ny.href}.`);
        // Tiden brukeren brukte på kortet, teller ikke.
        frist = lagFrist();
      }
      if (url.protocol === "https:" && ny.protocol === "http:") ukryptert = true;
      ledd.push(ny.href);
      url = ny;
      continue;
    }
    if (status === 401 || status === 403 || status === 407) {
      svar.destroy();
      throw new Nettsidefeil(
        `${vert} svarte med status ${status}: siden krever innlogging eller stenger ute forespørsler som ikke kommer fra en nettleser. ` +
          "Bruk nettleseren hvis du har den, så brukeren kan logge inn selv.",
      );
    }
    if (status < 200 || status >= 300) {
      let utdrag = "";
      try {
        const data = await lesInnhold(svar, { ...grenser, maksBytes: Math.min(grenser.maksBytes, 512 * 1024) }, frist);
        const typ = String(svar.headers["content-type"] ?? "");
        const tekst = dekod(data, tegnsett(typ), /html/i.test(typ));
        utdrag = (/html/i.test(typ) ? htmlTilTekst(tekst, { nett: true, base: url.href }) : tekst).slice(0, 2000).trim();
      } catch {
        svar.destroy();
      }
      throw new Nettsidefeil(
        `${vert} svarte med status ${status} (${statustekst(status)}). Adressen var ${url.href}.` +
          (utdrag ? `\n\n${DATAMERKE(`nettsiden ${vert}`)}\n${noytraliser(utdrag)}` : ""),
      );
    }
    let data: Buffer;
    try {
      data = await lesInnhold(svar, grenser, frist);
    } catch (e) {
      svar.destroy();
      throw frist.aborted ? avbrutt() : oversettFeil(e, vert);
    }
    const refreshHode = String(svar.headers.refresh ?? "");
    return {
      adresse: url.href,
      ledd,
      status,
      innholdstype: String(svar.headers["content-type"] ?? ""),
      data,
      hentet: new Date(),
      ...(ukryptert ? { ukryptert } : {}),
      ...(refreshHode ? { refresh: refreshAdresse(refreshHode, url) } : {}),
    };
  }
}

/** Adressen i et Refresh-hode eller en <meta http-equiv="refresh">, når den er http eller https. */
function refreshAdresse(verdi: string, base: URL): string | undefined {
  const m = /url\s*=\s*['"]?([^'"\s>]+)/i.exec(verdi.slice(0, 2048));
  if (!m) return undefined;
  try {
    const url = new URL(m[1]!, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Tegnsettet i Content-Type. */
function tegnsett(innholdstype: string): string | undefined {
  return /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(innholdstype)?.[1];
}

/**
 * Teksten i innholdet. Rekkefølgen er BOM, tegnsettet i Content-Type, og (for HTML) <meta charset> i de første 4 kB.
 * Ukjent tegnsett gir UTF-8. Ugyldige tegn blir erstatningstegn.
 */
function dekod(data: Buffer, fraHode: string | undefined, html: boolean): string {
  let navn: string | undefined;
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) navn = "utf-8";
  else if (data[0] === 0xff && data[1] === 0xfe) navn = "utf-16le";
  else if (data[0] === 0xfe && data[1] === 0xff) navn = "utf-16be";
  navn ??= fraHode;
  if (!navn && html) {
    const start = data.subarray(0, 4096).toString("latin1");
    navn = /<meta[^>]{0,300}?charset\s*=\s*["']?\s*([a-z0-9_:.-]+)/i.exec(start)?.[1];
  }
  try {
    return new TextDecoder(navn ?? "utf-8", { fatal: false }).decode(data);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(data);
  }
}

type Innholdsart = "html" | "tekst" | "csv" | "json" | "xml" | "pdf";
const ARTNAVN: Record<Innholdsart, string> = { html: "HTML gjort om til tekst", tekst: "Ren tekst", csv: "CSV", json: "JSON", xml: "XML", pdf: "PDF" };

/** Arten ut fra de første bytene, når nettstedet ikke oppga en type, eller oppga en generell binær type. */
function snus(data: Buffer): Innholdsart | undefined {
  const start = data.subarray(0, 1024).toString("latin1").replace(/^﻿|^\xef\xbb\xbf/, "").trimStart().toLowerCase();
  if (start.startsWith("%pdf-")) return "pdf";
  if (start.startsWith("<!doctype html") || start.startsWith("<html")) return "html";
  return undefined;
}

function innholdsart(innholdstype: string, data: Buffer): Innholdsart | undefined {
  const mt = innholdstype.split(";")[0]!.trim().toLowerCase();
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (!mt || mt === "application/octet-stream" || mt === "binary/octet-stream") return snus(data);
  if (mt === "text/html" || mt === "application/xhtml+xml") return "html";
  if (mt === "application/pdf" || mt === "application/x-pdf") return "pdf";
  if (mt === "application/json" || mt === "text/json" || mt.endsWith("+json")) return "json";
  if (mt === "application/xml" || mt === "text/xml" || mt.endsWith("+xml")) return "xml";
  if (mt === "text/csv") return "csv";
  if (mt.startsWith("text/")) return "tekst";
  return undefined;
}

/** Teksten fra en nettside, med arten, tittelen og Leivs merknader. */
export interface Nettsidetekst {
  art: Innholdsart;
  tekst: string;
  tittel?: string;
  merknader: string[];
}

/** Gjør innholdet om til tekst etter innholdstypen (se `innholdsart`). Andre typer gir en feil. */
export async function nettsideSomTekst(svar: Nettsidesvar, valg: { tidsgrenseMs?: number } = {}): Promise<Nettsidetekst> {
  const art = innholdsart(svar.innholdstype, svar.data);
  if (!art) {
    const mt = svar.innholdstype.split(";")[0]!.trim() || "en ukjent type";
    throw new Nettsidefeil(
      `Leiv leser bare tekst, HTML, JSON, XML, CSV og PDF, og denne adressen ga ${mt.slice(0, 80)}. Bruk nettleseren hvis du trenger innholdet.`,
    );
  }
  const merknader: string[] = [];
  if (art === "pdf") return { art, tekst: await pdfSomTekst(svar.data, valg.tidsgrenseMs), merknader };
  const raa = dekod(svar.data, tegnsett(svar.innholdstype), art === "html");
  if (art === "html") {
    const tekst = htmlTilTekst(raa, { nett: true, base: svar.adresse, maksHtml: NETTSIDEGRENSER.maksBytes, kuttetTekst: KUTTET_SIDE });
    const tittel = htmlTittel(raa);
    if (tekst.length < 200 && /<script/i.test(raa)) {
      merknader.push("[Leiv: Siden gir lite tekst. Den bruker trolig JavaScript. Bruk nettleseren hvis du har den.]");
    }
    const meta = /<meta[^>]{0,200}?http-equiv\s*=\s*["']?refresh["']?[^>]{0,300}>/i.exec(raa.slice(0, 16_384))?.[0];
    const videre = svar.refresh ?? (meta ? refreshAdresse(/content\s*=\s*["']([^"']*)["']/i.exec(meta)?.[1] ?? "", new URL(svar.adresse)) : undefined);
    if (videre) merknader.push(`[Leiv: Siden ber nettleseren gå videre til ${videre}. Hent adressen hvis du trenger den.]`);
    return { art, tekst, ...(tittel ? { tittel } : {}), merknader };
  }
  if (art === "json" && svar.data.length < 1024 * 1024) {
    try {
      return { art, tekst: JSON.stringify(JSON.parse(raa.replace(/^﻿/, "")), null, 2), merknader };
    } catch {
      // Ikke gyldig JSON: teksten som den er.
    }
  }
  return { art, tekst: raa, merknader };
}

/** Teksten i en PDF, lest med pdf.js i en egen prosess med minne- og tidsgrense (`pdfTekst`). */
async function pdfSomTekst(data: Buffer, tidsgrenseMs = 10_000): Promise<string> {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettside-"));
  try {
    const fil = path.join(mappe, "side.pdf");
    fs.writeFileSync(fil, data, { mode: 0o600 });
    const { pdfTekst } = await import("../filvisning/rastrer.js");
    const tekst = await pdfTekst(fil, { tidsgrenseMs: Math.max(10_000, tidsgrenseMs) });
    return tekst.trim() ? tekst : "[Leiv: PDF-en har ingen tekst Leiv kan lese. Den kan være skannet.]";
  } catch {
    throw new Nettsidefeil("Leiv kunne ikke lese teksten i PDF-en.");
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
}

/** Linjer i innholdet som ser ut som Leivs egne merknader, får et mellomrom foran. */
function noytraliser(tekst: string): string {
  return tekst.replace(/^(?=\[(?:Leiv:|Innhold fra))/gm, " ");
}

function to(n: number): string {
  return String(n).padStart(2, "0");
}

/** «08.12.2026 kl. 14.03» (lokal tid). */
function tidspunkt(d: Date): string {
  return `${to(d.getDate())}.${to(d.getMonth() + 1)}.${d.getFullYear()} kl. ${to(d.getHours())}.${to(d.getMinutes())}`;
}

/**
 * Svaret modellen får: merket som data, med adressen, tidspunktet, tittelen og typen, og høyst `maksTegn` tegn fra
 * `fraTegn` (1 er første tegn).
 */
export function pakkInn(svar: Nettsidesvar, innhold: Nettsidetekst, valg: { fraTegn?: number; maksTegn?: number } = {}): string {
  const maks = valg.maksTegn ?? NETTSIDEGRENSER.maksTegn;
  const alt = innhold.tekst;
  const fra = Math.max(1, Math.floor(valg.fraTegn ?? 1));
  if (alt.length && fra > alt.length) throw new Nettsidefeil(`Siden har bare ${alt.length} tegn. Bruk et lavere fra_tegn.`);
  const del = alt.slice(fra - 1, fra - 1 + maks);
  const til = fra - 1 + del.length;
  const vert = new URL(svar.adresse).hostname;
  const linjer = [
    DATAMERKE(`nettsiden ${vert}`),
    `Adresse: ${svar.adresse}`,
    `Hentet: ${tidspunkt(svar.hentet)}`,
    ...(innhold.tittel ? [`Tittel: ${innhold.tittel.replace(/\s+/g, " ").slice(0, 200)}`] : []),
    `Type: ${ARTNAVN[innhold.art]}`,
  ];
  if (svar.ledd.length > 1) linjer.push(`[Leiv: Sendt videre fra ${svar.ledd.slice(0, -1).join(" → ")}.]`);
  if (svar.ukryptert) linjer.push("[Leiv: Nettstedet sendte videre fra https til http, så siden ble hentet uten kryptering.]");
  if (fra > 1 || til < alt.length) {
    linjer.push(`[Leiv: Tegn ${fra}–${til} av ${alt.length}.${til < alt.length ? ` Hent resten med fra_tegn: ${til + 1}.` : ""}]`);
  }
  const tekst = noytraliser(del.trim()) || "[Leiv: Siden har ingen tekst.]";
  return [...linjer, "", tekst, ...(innhold.merknader.length ? ["", ...innhold.merknader] : [])].join("\n");
}

const AVSLATT = "Brukeren avslo handlingen. Spør brukeren hva de ønsker i stedet, eller foreslå et alternativ.";

/**
 * Utfører `hent_nettside` for Leivs egen løkke og Leivs MCP-server. Godkjenningen skjer her, ikke med `krevGodkjenning`:
 * et nytt nettsted gir kort også med full tilgang, som i nettleseren og for WebFetch.
 */
export async function utforHentNettside(input: Record<string, unknown>, ctx: Verktoykontekst): Promise<string> {
  const adresse = nettsideadresse(input);
  if (!adresse) throw new Error("Oppgi adressen til nettsiden i feltet «adresse», for eksempel «https://www.regjeringen.no».");
  const url = kontrollerAdresse(adresse);
  const fraTegn = typeof input.fra_tegn === "number" && Number.isFinite(input.fra_tegn) ? input.fra_tegn : undefined;
  const godkjenn = async (a: string, fra?: string): Promise<void> => {
    const v = vurderNettsidehenting(a, { planlagt: Boolean(ctx.planlagt), koblinger: ctx.koblinger, avslatteVerktoy: ctx.avslatteGrupper });
    if (v.utfall === "fri") return;
    const beskrivelse = fra ? `Hente nettsiden ${a} (sendt videre fra ${fra})` : `Hente nettsiden ${a}`;
    const inn = { adresse: a, ...(fra ? { fra } : {}) };
    if (v.utfall === "nekt") {
      // I en planlagt oppgave svarer Leiv selv. Da vises årsaken som «Avslått automatisk: …» (lokke.ts og interngodkjenning.ts).
      if (v.ikkeForhandsgodkjent) await ctx.godkjenn("hent_nettside", inn, beskrivelse, { alltidNokkel: "" });
      throw new Error(v.grunn ?? "Leiv henter ikke denne adressen.");
    }
    const ok = await ctx.godkjenn("hent_nettside", inn, beskrivelse, { alltidNokkel: v.alltidNokkel, kort: { full: false } });
    if (!ok) throw new Error(AVSLATT);
  };
  await godkjenn(url.href);
  const svar = await hentNettside(url.href, {
    ...nettsidekroker,
    signal: ctx.signal,
    godkjennVidere: async (ny, fra) => {
      await godkjenn(ny, fra);
      return true;
    },
  });
  const innhold = await nettsideSomTekst(svar);
  return pakkInn(svar, innhold, { fraTegn });
}
