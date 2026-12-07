/**
 * Tilgang til filer fra grensesnittet: signerte adresser, tolking av stier
 * fra modellen, trygg åpning og selve filsvaret.
 *
 * - Grensesnittet ber om et oppslag med x-leiv-token og får en signert adresse per fil: /api/fil/<signatur>/<navn>.
 * - Adressen hentes uten hode (<img>, <iframe>, nedlasting). Signaturen binder økten, roten, den relative stien, utløpet
 *   og øktnøkkelen som ba om den, med en hemmelighet som lages ved hver oppstart.
 * - Stien kontrolleres på nytt ved hver henting (`trygSti` og `sperretGrunn`), og filen åpnes uten å følge en snarvei.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import { DinglendeLenkeFeil, SperretStiFeil, ekteMaalsti, harFlereNavn, trygSti } from "../agent/verktoy.js";
import { innholdstype, endelse } from "./filtyper.js";
import type { Filfeilkode } from "./typer.js";

/* ---------- Signering ---------- */

/** Nyttelasten for en fil i en rot. */
export interface Filkrav {
  /** Økt-id. */
  o: string;
  /** Roten: de første 16 hex-tegnene av sha256(ekte sti til roten). */
  r: string;
  /** Relativ sti i roten, med «/». */
  s: string;
  /** Utløp, millisekunder siden 1970. */
  u: number;
  /** Nøkkelen som ba om adressen: de første 16 hex-tegnene av sha256(øktnøkkel), eller «utv». */
  k: string;
  /** 1 for visningstjeneren. Filruta avviser en signatur med v, og omvendt. */
  v?: 1;
}

/** Nyttelasten for en fil i hurtigbufferen for forhåndsvisninger (kilde.pdf, s<n>.png, m<n>.png, figur.vl.json, eksport.*). */
export interface Bufferkrav {
  o: string;
  /** Mappen i hurtigbufferen: 64 hex-tegn. */
  b: string;
  /** Filen i mappen, se `BUFFERFIL`. */
  n: string;
  u: number;
  k: string;
  /** 1 for visningstjeneren, som i Filkrav. */
  v?: 1;
}

export type Krav = Filkrav | Bufferkrav;

/** Navnene på filer i en mappe i hurtigbufferen som kan hentes (info.json og jobbfiler kan ikke). */
export const BUFFERFIL = /^(s\d{1,4}\.png|m\d{1,4}\.png|kilde\.pdf|figur\.vl\.json|eksport\.(png|svg|csv))$/;
export const BUFFERNOKKEL = /^[0-9a-f]{64}$/;
/** k for hovednøkkelen og for utviklingsmodus uten nøkkel. Godtas bare i utviklingsmodus. */
export const UTVIKLINGSNOKKEL = "utv";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export interface Signer {
  signer(krav: Krav): string;
  /**
   * Gir kravet når signaturen stemmer, formen er riktig og utløpet ikke er passert. Ellers null. Med `visning: true`
   * (visningstjeneren) kreves `v: 1`. Uten (filruta) avvises en nyttelast med `v`.
   */
  verifiser(signatur: string, naa?: number, valg?: { visning?: boolean }): Krav | null;
}

/** Ny signerer. Hemmeligheten lages på nytt ved hver oppstart, så adressene dør når Leiv startes på nytt. */
export function lagSigner(hemmelighet: Buffer = crypto.randomBytes(32)): Signer {
  const mac = (data: string) => crypto.createHmac("sha256", hemmelighet).update(`leiv-fil:v1:${data}`).digest();
  return {
    signer(krav) {
      const data = b64(JSON.stringify(krav));
      return `${data}.${b64(mac(data))}`;
    },
    verifiser(signatur, naa = Date.now(), valg = {}) {
      if (typeof signatur !== "string" || signatur.length > 4096) return null;
      const [data, sig, ...rest] = signatur.split(".");
      if (!data || !sig || rest.length) return null;
      const venter = mac(data);
      const fikk = Buffer.from(sig, "base64url");
      if (fikk.length !== venter.length || !crypto.timingSafeEqual(fikk, venter)) return null;
      let krav: Record<string, unknown>;
      try {
        krav = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
      } catch {
        return null;
      }
      if (!krav || typeof krav !== "object") return null;
      if (typeof krav.o !== "string" || typeof krav.u !== "number" || typeof krav.k !== "string") return null;
      if (!(krav.u > naa)) return null;
      if (valg.visning ? krav.v !== 1 : Object.hasOwn(krav, "v")) return null;
      if (typeof krav.r === "string" && typeof krav.s === "string") return krav as unknown as Filkrav;
      if (typeof krav.b === "string" && typeof krav.n === "string" && BUFFERNOKKEL.test(krav.b) && BUFFERFIL.test(krav.n)) {
        return krav as unknown as Bufferkrav;
      }
      return null;
    },
  };
}

export const erBufferkrav = (k: Krav): k is Bufferkrav => "b" in k;

/** De første 16 hex-tegnene av sha256 (nøkkelhash og rothash). */
export const kortHash = (tekst: string) => crypto.createHash("sha256").update(tekst).digest("hex").slice(0, 16);

/**
 * Utløpet til en ny adresse: 12–13 timer fram, rundet til hele timer. Samme fil får da samme adresse i en hel time, og
 * nettleseren kan bruke svaret om igjen med 304.
 */
export function utlop(naa = Date.now()): number {
  return (Math.floor(naa / 3_600_000) + 13) * 3_600_000;
}

/* ---------- Stier fra modellen ---------- */

export type Tolketsti = { relativ: string } | { absolutt: string } | { feil: "ugyldig" | "utenfor" };

/**
 * Tolker en sti eller lenke fra et modellsvar (2.2, teknikk 1.7):
 * - relativ («fig.png», «./ut/fig.png», «ut\fig.png»), også prosentkodet («fig%20baner.png») og i vinkelparenteser
 * - absolutt («/Users/ola/Leiv/fig.png», «C:\Users\ola\Leiv\fig.png»), «file://…» og «~/…»
 * - «..» ut av roten gir «utenfor». http:, https:, data:, javascript:, mailto: og alt annet gir «ugyldig».
 */
export function tolkSti(inn: string, valg: { dekod?: boolean } = {}): Tolketsti {
  const dekod = valg.dekod !== false;
  let s = typeof inn === "string" ? inn.trim() : "";
  if (!s || s.length > 1024 || s.includes("\0")) return { feil: "ugyldig" };
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  if (!s) return { feil: "ugyldig" };
  if (/^file:/i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return { feil: "ugyldig" };
    }
    if (u.hostname && u.hostname !== "localhost") return { feil: "ugyldig" };
    let p: string;
    try {
      p = decodeURIComponent(u.pathname);
    } catch {
      return { feil: "ugyldig" };
    }
    if (/^\/[a-z]:[\\/]/i.test(p)) p = p.slice(1);
    return absolutt(p);
  }
  if (/^[a-z]:[\\/]/i.test(s)) return absolutt(s);
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return { feil: "ugyldig" };
  if (s.startsWith("\\\\") || s.startsWith("//")) return { feil: "ugyldig" };
  if (dekod) {
    s = s.replace(/[?#].*$/, "");
    try {
      s = decodeURIComponent(s);
    } catch {}
  }
  if (!s || s.includes("\0")) return { feil: "ugyldig" };
  if (s === "~" || s.startsWith("~/") || s.startsWith("~\\")) return absolutt(path.join(os.homedir(), s.slice(1)));
  if (s.startsWith("/") || path.isAbsolute(s)) return absolutt(s);
  const norm = path.posix.normalize(s.replace(/\\/g, "/")).replace(/^(\.\/)+/, "");
  if (norm === ".." || norm.startsWith("../")) return { feil: "utenfor" };
  return { relativ: norm.replace(/\/+$/, "") || "." };
}

function absolutt(p: string): Tolketsti {
  if (process.platform === "win32") return { absolutt: path.win32.resolve(p) };
  // En Windows-sti (C:\…) på Mac og Linux ligger ikke i noen rot her.
  if (/^[a-z]:[\\/]/i.test(p)) return { feil: "utenfor" };
  return { absolutt: path.posix.resolve(p) };
}

/**
 * En relativ sti slik den står i Filinfo.sti (rutene etter oppslaget): uten dekoding, normalisert med «/», uten «..» ut av
 * roten og uten absolutt sti. Gir null når stien ikke kan brukes. Tom sti eller «.» er roten.
 */
export function rensRelativ(sti: unknown): string | null {
  if (typeof sti !== "string" || sti.length > 1024 || sti.includes("\0")) return null;
  if (!sti || sti === ".") return ".";
  if (sti.includes("\\") || sti.startsWith("/") || /^[a-z]:/i.test(sti)) return null;
  const norm = path.posix.normalize(sti).replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  if (norm === ".." || norm.startsWith("../")) return null;
  return norm || ".";
}

/** Den relative stien (med «/») til `abs` i `rot` (oppgitt eller ekte sti), eller null når den ligger utenfor. */
export function relativIRot(abs: string, rotstier: string[]): string | null {
  for (const r of rotstier) {
    const rel = path.relative(r, abs);
    if (rel === "") return ".";
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
    return rel.split(path.sep).join("/");
  }
  return null;
}

/**
 * Stien fra modellen som relativ sti i én rot. Brukes av testene og der det bare finnes én rot (oppslaget prøver
 * flere røtter, se oppslag.ts).
 */
export function relativFraModell(inn: string, rot: string, ekteRot = rot): { sti: string } | { feil: "ugyldig" | "utenfor" } {
  const t = tolkSti(inn);
  if ("feil" in t) return t;
  if ("relativ" in t) return { sti: t.relativ };
  const rel = relativIRot(t.absolutt, [...new Set([rot, ekteRot])]);
  return rel === null ? { feil: "utenfor" } : { sti: rel };
}

/* ---------- Åpning ---------- */

/** En fil som ikke kan vises. `kode` går rett til grensesnittet (Filfeil), `status` til filruta. */
export class Filtilgangsfeil extends Error {
  constructor(
    readonly kode: Filfeilkode,
    melding: string = FEILTEKST[kode],
  ) {
    super(melding);
    this.name = "Filtilgangsfeil";
  }
  get status(): number {
    return this.kode === "finnes-ikke" ? 404 : this.kode === "ugyldig" ? 400 : 403;
  }
}

export const FEILTEKST: Record<Filfeilkode, string> = {
  utenfor: "Filen ligger utenfor arbeidsmappen.",
  sperret: "Leiv viser ikke denne filen.",
  "finnes-ikke": "Filen finnes ikke.",
  "ikke-fil": "Det er ikke en vanlig fil.",
  ugyldig: "Ugyldig sti.",
  hardlenke: "Filen har flere navn på disken (hardlenke), så Leiv viser den ikke.",
};

const { O_RDONLY } = fs.constants;
const O_NOFOLLOW = process.platform === "win32" ? 0 : (fs.constants.O_NOFOLLOW ?? 0);
const O_NONBLOCK = process.platform === "win32" ? 0 : (fs.constants.O_NONBLOCK ?? 0);

export interface Apnetfil {
  fd: number;
  /** Den ekte, absolutte stien (snarveier fulgt). */
  ekte: string;
  st: fs.Stats;
}

/**
 * Åpner en fil i `rot` for lesing (2.4, steg 4 og 5): `trygSti` (snarveier fulgt del for del, innenfor roten, ikke sperret),
 * så `open` med O_NOFOLLOW og O_NONBLOCK (en FIFO lagt inn i mellomtiden skal ikke henge serveren), så `fstat`: vanlig fil
 * med samme dev og ino som stien peker på når den kontrolleres på nytt med `trygSti` etter åpningen (også på Windows), og
 * med bare ett navn på disken (en hardlenke kan være en fil utenfor roten, se `harFlereNavn`). Kaster `Filtilgangsfeil`.
 * Den som kaller, lukker `fd`.
 */
export function apneTrygt(rot: string, relativ: string): Apnetfil {
  let ekte: string;
  try {
    ekte = trygSti(rot, relativ);
  } catch (e) {
    if (e instanceof SperretStiFeil) throw new Filtilgangsfeil("sperret");
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Filtilgangsfeil("finnes-ikke");
    // En snarvei som peker til noe som ikke finnes, er en fil som ikke finnes (ikke et forsøk på å komme ut).
    try {
      ekteMaalsti(path.resolve(fs.realpathSync(rot), relativ));
    } catch (f) {
      if (f instanceof DinglendeLenkeFeil) throw new Filtilgangsfeil("finnes-ikke");
    }
    throw new Filtilgangsfeil("utenfor");
  }
  let fd: number;
  try {
    fd = fs.openSync(ekte, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  } catch (e) {
    const kode = (e as NodeJS.ErrnoException).code;
    if (kode === "ENOENT" || kode === "ENOTDIR") throw new Filtilgangsfeil("finnes-ikke");
    if (kode === "EISDIR") throw new Filtilgangsfeil("ikke-fil");
    // ELOOP: stien ble byttet med en snarvei etter kontrollen.
    throw new Filtilgangsfeil(kode === "ELOOP" ? "utenfor" : "ikke-fil");
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Filtilgangsfeil("ikke-fil");
    // Stien kontrolleres på nytt etter åpningen: en mappe på veien kan ha blitt byttet med en snarvei ut av roten etter
    // `trygSti` (O_NOFOLLOW gjelder bare det siste leddet, og finnes ikke på Windows). Den åpne filen må være den filen
    // stien peker på nå, med samme ekte sti.
    let naa: string;
    try {
      naa = trygSti(rot, relativ);
    } catch {
      throw new Filtilgangsfeil("utenfor");
    }
    const lst = fs.lstatSync(naa, { throwIfNoEntry: false });
    if (naa !== ekte || !lst || lst.isSymbolicLink() || lst.ino !== st.ino || lst.dev !== st.dev) throw new Filtilgangsfeil("utenfor");
    // fstat på den åpne filen: en hardlenke lagt inn etter kontrollen blir også oppdaget.
    if (harFlereNavn(st)) throw new Filtilgangsfeil("hardlenke");
    return { fd, ekte, st };
  } catch (e) {
    fs.closeSync(fd);
    throw e;
  }
}

/** Versjonen til en fil: base36 av ino, mtimeMs og størrelse. Samme som ETag (uten anførselstegn). */
export function versjonFor(st: fs.Stats): string {
  return `${Number(st.ino).toString(36)}-${Math.floor(st.mtimeMs).toString(36)}-${st.size.toString(36)}`;
}

/* ---------- Svaret ---------- */

/** Sandkassen gjør at en side fra filruta (SVG, HTML, PDF) får en egen opprinnelse uten tilgang til Leivs nøkkel. */
export const CSP_FIL = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'";

/** RFC 6266 og 5987: filnavn med æøå. */
export function disposisjonshode(type: "inline" | "attachment", navn: string): string {
  const ascii = navn.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(navn).replace(/['()*]/g, (t) => `%${t.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** true når If-None-Match inneholder ETag-en (også svak, W/"…", eller *). */
function likEtag(hode: string | string[] | undefined, etag: string): boolean {
  if (!hode) return false;
  const verdier = (Array.isArray(hode) ? hode.join(",") : hode).split(",").map((v) => v.trim().replace(/^W\//, ""));
  return verdier.includes("*") || verdier.includes(etag);
}

/** Hodene på et filsvar. */
export function filhoder(navn: string, st: fs.Stats, valg: { lastNed: boolean; dest?: string }): Record<string, string> {
  const hoder: Record<string, string> = {
    "content-type": innholdstype(navn, valg.dest),
    "x-content-type-options": "nosniff",
    "content-disposition": disposisjonshode(valg.lastNed ? "attachment" : "inline", navn),
    "content-security-policy": CSP_FIL,
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "no-referrer",
    // Filinnholdet lagres ikke i nettleserens buffer på disk (i skrivebordsappen Electrons datamappe), der det ville ligget
    // igjen etter at filen, samtalen eller ~/.leiv er slettet.
    "cache-control": "no-store",
    etag: `"${versjonFor(st)}"`,
    "accept-ranges": "bytes",
  };
  // SVG får ulik type etter Sec-Fetch-Dest. Uten Vary kunne nettleseren brukt et bufret tekstsvar i <img>.
  if (endelse(navn) === "svg") hoder.vary = "Sec-Fetch-Dest";
  return hoder;
}

/** Tolker Range (bare ett område). null: ingen eller ugyldig Range (hele filen). «utenfor»: kan ikke oppfylles (416). */
export function tolkRange(hode: string | undefined, storrelse: number): { start: number; slutt: number } | "utenfor" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((hode ?? "").trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start: number;
  let slutt: number;
  if (!m[1]) {
    const antall = Number(m[2]);
    if (antall === 0) return "utenfor";
    start = Math.max(0, storrelse - antall);
    slutt = storrelse - 1;
  } else {
    start = Number(m[1]);
    slutt = m[2] ? Math.min(Number(m[2]), storrelse - 1) : storrelse - 1;
    if (m[2] && Number(m[2]) < start) return null;
  }
  if (start >= storrelse || start > slutt) return "utenfor";
  return { start, slutt };
}

/**
 * Sender en åpnet fil (2.4, steg 6): 304 ved lik ETag, 206 og 416 for Range, bare hodene for HEAD. Lukker `fd`.
 */
export function sendFil(req: http.IncomingMessage, res: http.ServerResponse, fil: { fd: number; st: fs.Stats }, navn: string, lastNed: boolean): void {
  const { fd, st } = fil;
  const dest = req.headers["sec-fetch-dest"];
  const hoder = filhoder(navn, st, { lastNed, dest: typeof dest === "string" ? dest : undefined });
  const lukk = () => {
    try {
      fs.closeSync(fd);
    } catch {}
  };
  if (likEtag(req.headers["if-none-match"], hoder.etag!)) {
    lukk();
    const { "content-type": _t, "content-disposition": _d, ...uten } = hoder;
    res.writeHead(304, uten);
    return void res.end();
  }
  const range = req.headers.range ? tolkRange(req.headers.range, st.size) : null;
  if (range === "utenfor") {
    lukk();
    res.writeHead(416, { ...hoder, "content-range": `bytes */${st.size}`, "content-length": "0" });
    return void res.end();
  }
  const start = range ? range.start : 0;
  const slutt = range ? range.slutt : st.size - 1;
  const lengde = st.size === 0 ? 0 : slutt - start + 1;
  res.writeHead(range ? 206 : 200, {
    ...hoder,
    "content-length": String(lengde),
    ...(range ? { "content-range": `bytes ${start}-${slutt}/${st.size}` } : {}),
  });
  if (req.method === "HEAD" || lengde === 0) {
    lukk();
    return void res.end();
  }
  const strom = fs.createReadStream("", { fd, start, end: slutt, autoClose: true });
  strom.on("error", () => res.destroy());
  res.on("close", () => strom.destroy());
  strom.pipe(res);
}

/** Feilsvar fra filruta: kort JSON, aldri bufret. */
export function filfeilsvar(res: http.ServerResponse, status: number, feil: string): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
    "content-security-policy": CSP_FIL,
  });
  res.end(JSON.stringify({ feil }));
}
