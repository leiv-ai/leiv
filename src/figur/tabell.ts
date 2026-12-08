/**
 * Lesing av CSV- og Excel-filer. Kjøres bare i figurbarnet (barn.ts), med
 * tids- og minnegrense, så et ondsinnet regneark ikke kan fryse serveren.
 *
 * - CSV og TSV med papaparse. UTF-8 (BOM fjernes), ellers Windows-1252. Skilletegnet finnes blant ; , tabulator og |.
 * - Excel (xlsx, xlsm, xls, ods) med SheetJS, uten formler, HTML og stiler. Zip-formatene sjekkes mot zip-grensene først.
 * - Norske tall: «1 234,5», «−3», «12 %», «kr 1 200». Desimaltegnet bestemmes per kolonne.
 * - SSB-tegnene «.», «..», «...», «:» og «-» er tomme celler.
 *
 * Kolonnenavn kommer fra filen og kan være «__proto__» eller «constructor»: radene bygges med Object.create(null).
 */
import zlib from "node:zlib";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import type { Kolonnesammendrag, Kolonnetype, Sammendragstype, Tabellsammendrag } from "../filvisning/typer.js";
import { Figurfeil, type Rad } from "./spes.js";
import { bomtekst, dekodBom, kodingFraBom } from "../agent/bomkoding.js";
import { gyldigPersonnummer } from "../personopplysninger.js";

export const TABELLGRENSER = {
  bytes: 25 * 1024 * 1024,
  rader: 200_000,
  kolonner: 500,
  celle: 10_000,
  utdrag: 1_000,
  filter: 200,
  grupper: 50,
} as const;

export const TABELLTEKST = {
  f18: (sti: string) => `Filen «${sti}» er ikke en tabell. Bruk en CSV-, TSV- eller Excel-fil (csv, tsv, xlsx, xlsm, xls eller ods).`,
  binaer: (sti: string) => `Filen «${sti}» ser ut til å være binær og kan ikke leses som tabell.`,
  f19Storrelse: "Tabellen er for stor (over 25 MB).",
  f19Rader: "Tabellen har for mange rader (over 200 000).",
  f20: (ark: string, liste: string[]) => `Fant ikke arket «${ark}». Arkene er: ${liste.join(", ")}.`,
  odelagt: "Dokumentet er for stort eller ødelagt.",
  windows: "Filen er lest som Windows-1252.",
  hoppetOver: (linje: string) => `Linjen over overskriftene er hoppet over: «${linje}».`,
  ssb: (n: number) => `${n} ${n === 1 ? "celle" : "celler"} med «..», «:» eller «-» er lest som ${n === 1 ? "tom" : "tomme"}.`,
} as const;

export const TABELLENDELSER = ["csv", "tsv", "xlsx", "xlsm", "xls", "ods"] as const;

/** En celle: teksten slik den står i filen, og verdien når Excel har lagret et tall eller en dato. */
interface Celle {
  tekst: string;
  tall?: number;
  dato?: string;
  /** Excel viser tallet med et nummerformat («000000 00000», «0000»), og teksten har nøyaktig sifrene i tallet. */
  idformat?: true;
}

export interface Lesevalg {
  ark?: string;
  /** Første rad er overskrift (panelets bryter). Bare Excel. */
  overskrift?: boolean;
}

/** En tabell slik den er lest, før typene er bestemt. */
export interface RaaTabell {
  overskrifter: string[];
  celler: Celle[][];
  ark?: string;
  arknavn?: string[];
  skilletegn?: ";" | "," | "\t" | "|";
  merknader: string[];
}

const endelseAv = (navn: string) => (/\.([a-z0-9]+)$/i.exec(navn)?.[1] ?? "").toLowerCase();

/* ---------- Zip-grensene (samme som lesZip i src/agent/dokumenter.ts) ---------- */

const ZIP = { perFil: 50 * 1024 * 1024, samlet: 200 * 1024 * 1024, oppforinger: 10_000 };

/** Pakker ut alle oppføringene med grensene, og kaster «Dokumentet er for stort eller ødelagt.» over dem. */
export function sjekkZip(buf: Buffer): void {
  const odelagt = () => new Figurfeil(TABELLTEKST.odelagt);
  const tall = (pos: number, bytes: 2 | 4) => {
    if (pos < 0 || pos + bytes > buf.length) throw odelagt();
    return bytes === 2 ? buf.readUInt16LE(pos) : buf.readUInt32LE(pos);
  };
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw odelagt();
  const antall = tall(eocd + 10, 2);
  if (antall > ZIP.oppforinger) throw odelagt();
  let pos = tall(eocd + 16, 4);
  let samlet = 0;
  for (let n = 0; n < antall; n++) {
    if (tall(pos, 4) !== 0x02014b50) break;
    const metode = tall(pos + 10, 2);
    const komprimert = tall(pos + 20, 4);
    const ukomprimert = tall(pos + 24, 4);
    const navnLengde = tall(pos + 28, 2);
    const ekstra = tall(pos + 30, 2);
    const kommentar = tall(pos + 32, 2);
    const lokal = tall(pos + 42, 4);
    pos += 46 + navnLengde + ekstra + kommentar;
    const start = lokal + 30 + tall(lokal + 26, 2) + tall(lokal + 28, 2);
    if (start + komprimert > buf.length) throw odelagt();
    const grense = Math.min(ZIP.perFil, ZIP.samlet - samlet);
    if (ukomprimert > grense) throw odelagt();
    let lengde: number;
    if (metode === 8) {
      try {
        lengde = zlib.inflateRawSync(buf.subarray(start, start + komprimert), { maxOutputLength: Math.max(1, ukomprimert || grense) }).length;
      } catch {
        throw odelagt();
      }
    } else if (metode === 0) lengde = komprimert;
    else throw odelagt();
    samlet += lengde;
    if (samlet > ZIP.samlet) throw odelagt();
  }
}

/* ---------- Lesing ---------- */

const kort = (s: string) => (s.length > TABELLGRENSER.celle ? `${s.slice(0, TABELLGRENSER.celle - 1)}…` : s);

/**
 * Tekst fra bytes: UTF-16 eller UTF-32 med BOM (som «Unicode-tekst» fra Excel, samme dekoding som personvernsjekken), UTF-8,
 * eller Windows-1252 når filen ikke er gyldig UTF-8.
 */
function dekod(bytes: Uint8Array, merknader: string[]): string {
  const koding = kodingFraBom(bytes);
  if (koding) return dekodBom(bytes, koding);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    merknader.push(TABELLTEKST.windows);
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Linjene før den første med minst to ikke-tomme celler hoppes over (tittelen i SSB-filer). */
function finnOverskrift(rader: string[][], merknader: string[]): number {
  for (let i = 0; i < rader.length; i++) {
    const fylt = rader[i]!.filter((c) => c.trim() !== "").length;
    if (fylt >= 2) {
      if (i > 0) {
        const forste = rader.slice(0, i).find((r) => r.some((c) => c.trim() !== ""));
        if (forste) merknader.push(TABELLTEKST.hoppetOver(forste.filter((c) => c.trim() !== "").join(" ").trim().slice(0, 200)));
      }
      return i;
    }
  }
  return 0;
}

/** Tomme overskrifter blir «kolonne 3», og like får « (2)». */
function rensOverskrifter(raa: string[]): string[] {
  const brukt = new Map<string, number>();
  return raa.map((h, i) => {
    let navn = kort(String(h ?? "").replace(/\s+/g, " ").trim()) || `kolonne ${i + 1}`;
    const n = (brukt.get(navn) ?? 0) + 1;
    brukt.set(navn, n);
    if (n > 1) {
      let k = n;
      while (brukt.has(`${navn} (${k})`)) k++;
      navn = `${navn} (${k})`;
      brukt.set(navn, 1);
    }
    return navn;
  });
}

function lesCsv(navn: string, bytes: Uint8Array): RaaTabell {
  const merknader: string[] = [];
  // Samme regel som les_fil (`lesDokument`): med BOM må teksten dekodes uten NUL og ugyldige tegn, og uten BOM er en fil
  // med NUL ikke tekst (for eksempel UTF-16 uten BOM).
  if (kodingFraBom(bytes) ? bomtekst(bytes) === undefined : bytes.includes(0)) throw new Figurfeil(TABELLTEKST.binaer(navn));
  let tekst = dekod(bytes, merknader);
  if (tekst.charCodeAt(0) === 0xfeff) tekst = tekst.slice(1);
  // En tekstfil (txt) leses som TSV, slik Excel lagrer «Unicode-tekst» og «Tekst (tabulatordelt)». Uten tabulator er den
  // ikke en tabell.
  const txt = endelseAv(navn) === "txt";
  if (txt && !tekst.includes("\t")) throw new Figurfeil(TABELLTEKST.f18(navn));
  const tsv = txt || endelseAv(navn) === "tsv";
  const res = Papa.parse<string[]>(tekst, {
    delimiter: tsv ? "\t" : "",
    delimitersToGuess: [";", ",", "\t", "|"],
    skipEmptyLines: "greedy",
    preview: TABELLGRENSER.rader + 50,
  });
  const alle = res.data as string[][];
  const start = finnOverskrift(alle, merknader);
  const overskrifter = alle[start] ?? [];
  const rader = alle.slice(start + 1);
  if (rader.length > TABELLGRENSER.rader) throw new Figurfeil(TABELLTEKST.f19Rader);
  const skilletegn = (tsv ? "\t" : res.meta.delimiter) as RaaTabell["skilletegn"];
  return byggRaa(overskrifter, rader.map((r) => r.map((c) => ({ tekst: c }))), { merknader, skilletegn: [";", ",", "\t", "|"].includes(skilletegn!) ? skilletegn : undefined });
}

function byggRaa(raaOverskrifter: string[], rader: Celle[][], ekstra: Partial<RaaTabell>): RaaTabell {
  const bredde = Math.max(raaOverskrifter.length, ...rader.slice(0, 1000).map((r) => r.length), 0);
  const kolonner = Math.min(bredde, TABELLGRENSER.kolonner);
  const overskrifter = rensOverskrifter(Array.from({ length: kolonner }, (_, i) => raaOverskrifter[i] ?? ""));
  const celler = rader.map((r) => Array.from({ length: kolonner }, (_, i) => {
    const c = r[i];
    return c ? { ...c, tekst: kort(c.tekst) } : { tekst: "" };
  }));
  return { overskrifter, celler, merknader: [], ...ekstra };
}

/**
 * Om Excel viser et heltall med et nummerformat: bare nuller (minst fire) og skilletegn (mellomrom, punktum, bindestrek,
 * skråstrek), slik Excel tilbyr for personnummer og telefonnummer. Formater med #, komma, valuta eller desimaler er
 * beløp. Gir teksten Excel viser, når den har nøyaktig sifrene i tallet (med eller uten nuller foran), ellers null.
 */
function idformat(z: unknown, v: number): string | null {
  if (typeof z !== "string" || !Number.isInteger(v) || v < 0 || v >= 1e21) return null;
  // Språkkoden først («[$-414]») endrer ikke visningen.
  const format = z.replace(/^\[\$-[0-9a-f]+\]/i, "");
  const f = format.replace(/\\[\s.\-/]|"[\s.\-/]*"/g, " ");
  if (!/^[0\s.\-/]+$/.test(f) || (f.match(/0/g)?.length ?? 0) < 4) return null;
  let t: string;
  try {
    t = XLSX.SSF.format(format, v).trim();
  } catch {
    return null;
  }
  return /^\d[\d\s.\-/]*$/.test(t) && t.replace(/\D/g, "").replace(/^0+/, "") === String(v).replace(/^0+/, "") ? t : null;
}

const iso = (d: Date) => `${d.getUTCFullYear().toString().padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

function lesExcel(navn: string, bytes: Uint8Array, valg: Lesevalg): RaaTabell {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const e = endelseAv(navn);
  if (e === "xlsx" || e === "xlsm" || e === "ods") sjekkZip(buf);
  let bok: XLSX.WorkBook;
  try {
    bok = XLSX.read(buf, {
      type: "buffer",
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      cellDates: true,
      cellNF: true,
      dense: true,
      sheetRows: TABELLGRENSER.rader + 2,
    });
  } catch {
    throw new Figurfeil(TABELLTEKST.odelagt);
  }
  const arknavn = bok.SheetNames.slice();
  const ark = valg.ark ?? arknavn[0];
  if (!ark || !arknavn.includes(ark)) throw new Figurfeil(TABELLTEKST.f20(valg.ark ?? "", arknavn));
  const blad = bok.Sheets[ark]!;
  const omrade = blad["!ref"] ? XLSX.utils.decode_range(blad["!ref"]) : { s: { r: 0, c: 0 }, e: { r: -1, c: -1 } };
  const data = (blad as unknown as { "!data"?: (XLSX.CellObject | undefined)[][] })["!data"] ?? [];
  const rader: Celle[][] = [];
  for (let r = omrade.s.r; r <= omrade.e.r; r++) {
    const rad = data[r] ?? [];
    const ut: Celle[] = [];
    for (let c = omrade.s.c; c <= Math.min(omrade.e.c, omrade.s.c + TABELLGRENSER.kolonner - 1); c++) {
      const celle = rad[c];
      if (!celle || celle.v === undefined || celle.v === null) {
        ut.push({ tekst: "" });
        continue;
      }
      if (celle.t === "n" && typeof celle.v === "number") {
        const id = idformat(celle.z, celle.v);
        ut.push(id !== null ? { tekst: id, tall: celle.v, idformat: true } : { tekst: celle.w ?? String(celle.v), tall: celle.v });
      }
      else if (celle.t === "d" && celle.v instanceof Date) ut.push({ tekst: celle.w ?? iso(celle.v), dato: iso(celle.v) });
      else if (celle.t === "b") ut.push({ tekst: celle.v ? "SANN" : "USANN" });
      else ut.push({ tekst: String(celle.w ?? celle.v) });
    }
    rader.push(ut);
  }
  while (rader.length && rader[rader.length - 1]!.every((c) => c.tekst.trim() === "")) rader.pop();
  // Første rad er overskrifter når den bare har tekst og raden under har minst ett tall. Ellers kolonnebokstavene.
  const forste = rader[0] ?? [];
  const andre = rader[1] ?? [];
  const autoOverskrift =
    forste.some((c) => c.tekst.trim() !== "") && forste.every((c) => c.tall === undefined && c.dato === undefined) && andre.some((c) => c.tall !== undefined);
  const medOverskrift = valg.overskrift ?? autoOverskrift;
  const bredde = Math.max(0, ...rader.slice(0, 1000).map((r) => r.length));
  const bokstaver = Array.from({ length: bredde }, (_, i) => XLSX.utils.encode_col(omrade.s.c + i));
  const kropp = medOverskrift ? rader.slice(1) : rader;
  if (kropp.length > TABELLGRENSER.rader) throw new Figurfeil(TABELLTEKST.f19Rader);
  return byggRaa(medOverskrift ? forste.map((c) => c.tekst) : bokstaver, kropp, { ark, arknavn, merknader: [] });
}

/**
 * Leser en tabell. Kaster `Figurfeil` med teksten i `FIGURTEKST`. En tekstfil (txt) med tabulator leses som TSV, likt for
 * `les_tabell`, `lag_figur` og panelet (`lesTabellfil` i lag-figur.ts).
 */
export function lesRaaTabell(navn: string, bytes: Uint8Array, valg: Lesevalg = {}): RaaTabell {
  const e = endelseAv(navn);
  if (!(TABELLENDELSER as readonly string[]).includes(e) && e !== "txt") throw new Figurfeil(TABELLTEKST.f18(navn));
  if (bytes.byteLength > TABELLGRENSER.bytes) throw new Figurfeil(TABELLTEKST.f19Storrelse);
  return e === "csv" || e === "tsv" || e === "txt" ? lesCsv(navn, bytes) : lesExcel(navn, bytes, valg);
}

/* ---------- Norske tall og typer ---------- */

const TOMME = new Set(["", ".", "..", "...", ":", "-", "–"]);
const SSB = new Set([".", "..", "...", ":", "-"]);
const MELLOMROM = /[    ]/g;

/** Rens rundt et tall: kr, NOK, %, minus. Gir tallteksten uten fortegn, fortegnet og om det var prosent. */
function forbered(s: string): { kjerne: string; negativ: boolean } | null {
  let t = s.trim();
  if (!t) return null;
  t = t.replace(/^(kr\.?|nok)\s*/i, "").replace(/\s*(kr\.?|nok|,-)$/i, "").trim();
  t = t.replace(/\s*%$/, "").trim();
  let negativ = false;
  if (/^[-−–]/.test(t)) {
    negativ = true;
    t = t.slice(1).trim();
  } else if (t.startsWith("+")) t = t.slice(1).trim();
  if (!t || !/^[\d.,     ]+$/.test(t) || !/\d/.test(t)) return null;
  return { kjerne: t, negativ };
}

/** Om teksten bruker komma («12,5» eller «1.234,5») eller punktum («12.5») som desimaltegn, eller ingen av delene. */
function desimalspor(kjerne: string): "," | "." | null {
  const k = kjerne.replace(MELLOMROM, "");
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(k) || /^\d+,\d+$/.test(k)) return ",";
  if (/^\d+\.\d+$/.test(k) && !/^\d{1,3}\.\d{3}$/.test(k)) return ".";
  return null;
}

/** Tolker et norsk tall med gitt desimaltegn. null når teksten ikke er et tall. */
export function tolkTall(s: string, desimal: "," | "." = ","): { verdi: number; desimaler: number } | null {
  const f = forbered(s);
  if (!f) return null;
  let k = f.kjerne;
  // Tusenskille med mellomrom: grupper på tre.
  if (MELLOMROM.test(k)) {
    MELLOMROM.lastIndex = 0;
    const deler = k.split(desimal);
    if (!/^\d{1,3}([    ]\d{3})+$/.test(deler[0]!)) return null;
    k = k.replace(MELLOMROM, "");
  }
  MELLOMROM.lastIndex = 0;
  const tusen = desimal === "," ? "." : ",";
  if (k.includes(tusen)) {
    const [heltall, ...rest] = k.split(desimal);
    if (rest.length > 1 || !/^\d{1,3}(\.\d{3})+$|^\d{1,3}(,\d{3})+$/.test(heltall!)) return null;
    k = heltall!.split(tusen).join("") + (rest.length ? `${desimal}${rest[0]}` : "");
  }
  const deler = k.split(desimal);
  if (deler.length > 2 || !/^\d+$/.test(deler[0]!) || (deler[1] !== undefined && !/^\d+$/.test(deler[1]))) return null;
  const verdi = Number(`${deler[0]}${deler[1] !== undefined ? `.${deler[1]}` : ""}`);
  if (!Number.isFinite(verdi)) return null;
  return { verdi: f.negativ ? -verdi : verdi, desimaler: deler[1]?.length ?? 0 };
}

/** Dato som «31.12.2025» eller «2025-12-31» blir «2025-12-31». */
export function tolkDato(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  let ar: number, mnd: number, dag: number;
  if (m) [dag, mnd, ar] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+Z?)?$/.exec(t))) [ar, mnd, dag] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const d = new Date(Date.UTC(ar, mnd - 1, dag));
  if (d.getUTCFullYear() !== ar || d.getUTCMonth() !== mnd - 1 || d.getUTCDate() !== dag) return null;
  return iso(d);
}

const AR_NAVN = /år|aar|year|årstall/i;

/** Kolonnenavn som er et mål på mengde («Antall ID», «Sum kontonummer»), ikke selve nummeret. */
const MENGDE_NAVN = /(?<![\p{L}\p{N}])(antall|sum|snitt|gjennomsnitt|median|andel|prosent|totalt?)(?![\p{L}\p{N}])/iu;

/**
 * Tydelige navn på kolonner med numre: fødsels-, person- og D-nummer, organisasjons-, konto-, telefon-, mobil- og
 * postnummer. Hele ord, med eller uten skilletegn før «nr» («Org.nr.», «Mob.nr», «Konto-nr», «D-nr»). «Konto» og «ID» alene, sammensatte ord
 * («Driftskonto», «Sparekonto», «Hjemmetelefon») og «Telefonsamtaler» treffer ikke.
 * Navnet alene gjør ikke en kolonne til tekst: verdiene må også se ut som slike numre (se nummerkolonne).
 */
const SK = "[.\\s_-]?";
const helOrd = (navn: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(${navn.join("|")})\\.?(?![\\p{L}\\p{N}])`, "iu");
const ORG = [`org${SK}(nummer|nr)`, `organisasjons${SK}(nummer|nr)`];
/** Organisasjonsnummer. Skrevet «923 456 789» er det et nummer, ikke et beløp med tusenskille. */
const ORG_NAVN = helOrd(ORG);
/** Post- og kommunenummer har fire sifre. Lagret som tall har de mistet nullen først (150 for 0150). */
const FIRE_SIFRE_NAVN = helOrd([`post${SK}(nummer|nr)`, `kommune${SK}(nummer|nr)`]);
const ID_NAVN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[
    "f(ø|o|oe)dsels(nummer|nr)",
    `f${SK}nr`,
    `person${SK}(nummer|nr)`,
    `d${SK}(nummer|nr)`,
    `p${SK}nr`,
    ...ORG,
    `(bank)?konto${SK}(nummer|nr)`,
    `telefon(${SK}(nummer|nr))?`,
    `tlf(${SK}(nummer|nr))?`,
    `mobil(${SK}(nummer|nr|tlf)|telefon${SK}(nummer|nr))?`,
    `mob${SK}nr`,
    `post${SK}(nummer|nr)`,
  ].join("|")})\\.?(?![\\p{L}\\p{N}])`,
  "iu",
);

/** Et heltall med tusenskille («22 101 234 567», «923.456.789»). Det er et beløp, ikke et nummer. */
const TUSENSKILLE = /^\d{1,3}([\s.]\d{3})+$/;

/**
 * Sifrene i en celle når den er et heltall skrevet som sifre (med mellomrom, punktum eller bindestrek), ellers null.
 * Ikke når teksten har fortegn, desimaler eller tusenskille, eller er en dato. Et Excel-tall er et beløp når Excel viser
 * det med tusenskille, valuta eller desimaler («12,345,678», «15,234,567 kr»). Viser Excel bare sifre, brukes de, og et
 * stort tall som Excel viser med eksponent, regnes fra selve tallet når det er nøyaktig (høyst 2^53). Med et nummerformat
 * («000000 00000») brukes sifrene Excel viser.
 */
function sifferstreng(c: Celle): string | null {
  if (c.dato !== undefined) return null;
  const t = c.tekst.trim();
  if (c.tall !== undefined) {
    if (!Number.isInteger(c.tall) || c.tall < 0 || c.tall >= 1e21) return null;
    if (/^\d+$/.test(t)) return t;
    if (c.idformat) return t.replace(/\D/g, "");
    return /^\d(\.\d+)?e\+?\d+$/i.test(t) && Number.isSafeInteger(c.tall) ? String(c.tall) : null;
  }
  if (!/^\d[\d\s.-]*$/.test(t) || TUSENSKILLE.test(t) || /^\d+\.\d+$/.test(t) || tolkDato(t) !== null) return null;
  return t.replace(/\D/g, "");
}

/**
 * De elleve sifrene i et gyldig fødsels- eller D-nummer (dato og to kontrollsifre), ellers null. Med `medNull` telles også
 * ti sifre som blir et gyldig nummer med null foran, slik Excel lagrer nummeret som tall.
 */
function personnummer(sifre: string | null, medNull: boolean): string | null {
  if (sifre?.length === 11) return gyldigPersonnummer(sifre) ? sifre : null;
  if (!medNull || sifre?.length !== 10) return null;
  return gyldigPersonnummer(`0${sifre}`) ? `0${sifre}` : null;
}

/** Et telefonnummer med landskode («+47 912 34 567», «+4722334455»), ikke et beløp med fortegn («+15 234 000», «+12,5»). */
function landskode(t: string): boolean {
  if (!/^\+[\d\s().-]+$/.test(t) || /^\+\d+\.\d+$/.test(t) || TUSENSKILLE.test(t.slice(1))) return false;
  const sifre = t.replace(/\D/g, "").length;
  return sifre >= 8 && sifre <= 15;
}

/**
 * Om kolonnen er numre som skal stå nøyaktig slik de er skrevet (fødsels-, organisasjons-, konto-, telefon- og
 * postnummer), og ikke mengder. Som tall ville de fått sum og snitt, tusenskille og mistet en innledende null.
 * Kolonnen er numre når én av reglene passer:
 * - minst 90 prosent av verdiene er Excel-tall med et nummerformat («000000 00000», «0000»), og minst ett av dem vises
 *   annerledes enn tallet (med skilletegn eller null først). Da vises de slik Excel viser dem,
 * - kolonnen heter postnummer eller kommunenummer, og minst 90 prosent av verdiene er heltall med tre eller fire sifre
 *   («fireSifre»: de vises med fire sifre, 0150),
 * - (a) minst 90 prosent av verdiene er gyldige fødsels- eller D-numre, uansett kolonnenavn. Ti sifre som blir gyldige
 *   med null foran, teller bare når kolonnen har minst tre ulike gyldige numre, med eller uten null foran («nullFor»: da
 *   settes nullen tilbake foran Excel-tall). Ellers vises tallet som det er,
 * - (b) alle verdiene er tekst med bare sifre og samme lengde, minst fire, og minst halvparten begynner med null
 *   (postnummer 0150, kommunenummer 0301, kontonummer skrevet som tekst),
 * - (c) kolonnenavnet er et tydelig ID-navn, og minst 90 prosent av verdiene er heltall med minst åtte sifre uten
 *   desimaler, telefonnumre med landskode, eller (for organisasjonsnummer) ni sifre skrevet «923 456 789».
 * Andre kontrollsifre brukes ikke: et tilfeldig beløp består kontrollen for kontonummer omtrent 1 av 11 ganger.
 * Navnet alene er aldri nok: «Telefon» med beløp og antall er tall. Det er også store beløp, beløp med fortegn eller
 * desimaler, og to sifre med null først (uke 01, måned 09).
 */
function nummerkolonne(navn: string, ikkeTomme: Celle[]): "nullFor" | "nummer" | "fireSifre" | null {
  const n = ikkeTomme.length;
  if (!n) return null;
  // Verdiene som ikke passer, telles. Når de er over 10 prosent, kan regelen ikke slå til, og lesingen stopper.
  const tillatt = n - 0.9 * n;
  const sifre: (string | null | undefined)[] = new Array(n);
  const s = (i: number) => (sifre[i] === undefined ? (sifre[i] = sifferstreng(ikkeTomme[i]!)) : sifre[i]);
  const passer = (test: (i: number) => boolean) => {
    let bom = 0;
    for (let i = 0; i < n; i++) if (!test(i) && ++bom > tillatt) return false;
    return true;
  };
  // Nummerformat i Excel.
  if (passer((i) => ikkeTomme[i]!.idformat === true) && ikkeTomme.some((c) => c.idformat && c.tekst !== String(c.tall))) return "nummer";
  const navnet = navn.trim();
  // Post- og kommunenummer.
  if (FIRE_SIFRE_NAVN.test(navnet) && !MENGDE_NAVN.test(navnet) && passer((i) => {
    const c = ikkeTomme[i]!;
    const t = c.tekst.trim();
    if (c.tall === undefined) return c.dato === undefined && /^\d{3,4}$/.test(t);
    return Number.isInteger(c.tall) && c.tall >= 100 && c.tall <= 9999 && /^\d{3,4}$/.test(t);
  })) return "fireSifre";
  // (a)
  const ulike = new Set<string>();
  const medNull = passer((i) => {
    const p = personnummer(s(i), true);
    if (p) ulike.add(p);
    return p !== null;
  });
  if (medNull && ulike.size >= 3) return "nullFor";
  if (passer((i) => personnummer(s(i), false) !== null)) return "nummer";
  // (b)
  const forste = ikkeTomme[0]!.tekst.trim().length;
  let nuller = 0;
  if (forste >= 4 && ikkeTomme.every((c) => {
    const t = c.tekst.trim();
    if (c.tall !== undefined || c.dato !== undefined || t.length !== forste || !/^\d+$/.test(t)) return false;
    if (t.startsWith("0")) nuller++;
    return true;
  }) && nuller >= n / 2) return "nummer";
  // (c)
  if (!ID_NAVN.test(navnet) || MENGDE_NAVN.test(navnet)) return null;
  const org = ORG_NAVN.test(navnet);
  return passer((i) => {
    if ((s(i)?.length ?? 0) >= 8) return true;
    const c = ikkeTomme[i]!;
    return c.tall === undefined && (landskode(c.tekst.trim()) || (org && /^\d{3}[ \u00a0\u202f]\d{3}[ \u00a0\u202f]\d{3}$/.test(c.tekst.trim())));
  }) ? "nummer" : null;
}

export interface Kolonneanalyse {
  sammendrag: Kolonnesammendrag;
  /** Verdien i hver rad: tall, årstall som tekst, dato som «2025-12-31», tekst, eller null. */
  verdier: (string | number | null)[];
  desimaltegn?: "," | ".";
  desimaler: number;
}

/** Bestemmer typen til en kolonne og tolker verdiene. `ssb` telles opp for merknaden. */
export function analyserKolonne(navn: string, celler: Celle[], teller: { ssb: number }): Kolonneanalyse {
  const ikkeTomme: Celle[] = [];
  for (const c of celler) {
    const t = c.tekst.trim();
    if (c.tall !== undefined || c.dato !== undefined) ikkeTomme.push(c);
    else if (TOMME.has(t)) {
      if (SSB.has(t)) teller.ssb++;
    } else ikkeTomme.push(c);
  }
  // Desimaltegnet for kolonnen.
  let komma = false;
  let punktum = false;
  for (const c of ikkeTomme) {
    if (c.tall !== undefined) continue;
    const f = forbered(c.tekst);
    if (!f) continue;
    const s = desimalspor(f.kjerne);
    if (s === ",") komma = true;
    else if (s === ".") punktum = true;
  }
  const desimal: "," | "." = komma ? "," : punktum ? "." : ",";
  const tall = ikkeTomme.map((c) => (c.tall !== undefined ? { verdi: c.tall, desimaler: desimalerI(c.tall) } : c.dato !== undefined ? null : tolkTall(c.tekst, desimal)));
  const antallTall = tall.filter(Boolean).length;
  const datoer = ikkeTomme.map((c) => c.dato ?? (c.tall === undefined ? tolkDato(c.tekst) : null));
  const antallDatoer = datoer.filter(Boolean).length;
  const n = ikkeTomme.length;
  let type: Kolonnetype = "tekst";
  const nummer = n ? nummerkolonne(navn, ikkeTomme) : null;
  if (n === 0) type = "tom";
  // Et Excel-tall som ikke kan vises nøyaktig med sifre, gjør kolonnen til tekst. Det vises slik Excel viser det.
  else if (nummer || ikkeTomme.some(unoyaktig)) type = "tekst";
  else if (antallTall >= 0.9 * n) {
    const heltall = tall.every((t) => t && Number.isInteger(t.verdi) && t.verdi >= 1000 && t.verdi <= 2999);
    const fireSifre = ikkeTomme.every((c) => /^\d{4}$/.test(c.tekst.trim()) || (c.tall !== undefined && Number.isInteger(c.tall) && c.tall >= 1000 && c.tall <= 2999));
    type = heltall && (AR_NAVN.test(navn) || fireSifre) ? "arstall" : "tall";
  } else if (antallDatoer >= 0.9 * n) type = "dato";

  const verdier: (string | number | null)[] = [];
  let desimaler = 0;
  for (const c of celler) {
    const t = c.tekst.trim();
    const tom = c.tall === undefined && c.dato === undefined && TOMME.has(t);
    if (tom) {
      verdier.push(null);
      continue;
    }
    if (type === "tall" || type === "arstall") {
      const v = c.tall !== undefined ? { verdi: c.tall, desimaler: desimalerI(c.tall) } : tolkTall(c.tekst, desimal);
      if (!v) verdier.push(null);
      else {
        desimaler = Math.max(desimaler, v.desimaler);
        verdier.push(type === "arstall" ? String(v.verdi) : v.verdi);
      }
    } else if (type === "dato") verdier.push(c.dato ?? tolkDato(c.tekst));
    else if (nummer && c.tall !== undefined) {
      // Et Excel-tall i en nummerkolonne vises med sifrene, ikke med tusenskille eller valuta. Med et nummerformat vises
      // det slik Excel viser det. Et fødselsnummer lagret som tall har mistet nullen først. Den settes tilbake bare når
      // regel (a) med null foran passer for kolonnen, og et postnummer med tre sifre får nullen tilbake.
      if (c.idformat) verdier.push(c.tekst);
      else if (nummer === "fireSifre" && Number.isInteger(c.tall) && c.tall >= 100 && c.tall <= 999) verdier.push(`0${c.tall}`);
      else {
        const sf = sifferstreng(c) ?? (Number.isSafeInteger(c.tall) && c.tall >= 0 ? String(c.tall) : c.tekst);
        verdier.push((nummer === "nullFor" ? personnummer(sf, true) : null) ?? sf);
      }
    } else if (nummer === "fireSifre" && /^\d{3}$/.test(t)) verdier.push(`0${t}`);
    else verdier.push(c.tekst);
  }
  const sammendrag = oppsummer(navn, type, verdier);
  return { sammendrag, verdier, ...(type === "tall" ? { desimaltegn: desimal } : {}), desimaler: Math.min(desimaler, 4) };
}

/** Et stort Excel-tall der sifrene i flyttallet ikke er de som står i filen (over 2^53, som 12345678901234567000). */
function unoyaktig(c: Celle): boolean {
  const v = c.tall;
  return v !== undefined && !c.idformat && Number.isInteger(v) && Math.abs(v) > Number.MAX_SAFE_INTEGER && Math.abs(v) < 1e21 && BigInt(v).toString() !== String(v);
}

function desimalerI(v: number): number {
  const s = String(v);
  if (/e/i.test(s)) return 0;
  return s.includes(".") ? Math.min(4, s.split(".")[1]!.length) : 0;
}

/** Sammendraget for en kolonne: antall, tomme, sum, snitt, median, min og maks, eller unike for tekst. */
export function oppsummer(navn: string, type: Kolonnetype, verdier: (string | number | null)[]): Kolonnesammendrag {
  const fylte = verdier.filter((v) => v !== null && v !== "") as (string | number)[];
  const s: Kolonnesammendrag = { navn, type, antall: fylte.length, tomme: verdier.length - fylte.length };
  if (type === "tall" || type === "arstall") {
    const tall = fylte.map(Number).filter(Number.isFinite);
    if (tall.length) {
      const sortert = [...tall].sort((a, b) => a - b);
      const sum = tall.reduce((a, b) => a + b, 0);
      if (type === "tall") s.sum = rundAv(sum);
      s.snitt = sum / tall.length;
      const m = sortert.length >> 1;
      s.median = sortert.length % 2 ? sortert[m]! : (sortert[m - 1]! + sortert[m]!) / 2;
      s.min = sortert[0]!;
      s.maks = sortert[sortert.length - 1]!;
    }
  } else if (type === "dato") {
    const sortert = fylte.map(String).sort();
    if (sortert.length) {
      s.min = sortert[0]!;
      s.maks = sortert[sortert.length - 1]!;
    }
  } else if (type === "tekst") {
    s.unike = new Set(fylte.map(String)).size;
  }
  return s;
}

/** Fjerner flyttallsstøy fra en sum («150.10000000000002» blir 150,1). */
const rundAv = (v: number) => Math.round(v * 1e9) / 1e9;

/* ---------- Hele tabellen ---------- */

export interface Tabellvalg extends Lesevalg {
  filter?: { tekst: string; kolonne?: string };
  medRader?: boolean;
  /** Antall rader i `utdrag` (standard 1 000). */
  utdrag?: number;
}

export interface Tabell {
  sammendrag: Tabellsammendrag;
  /** Radene med tolkede verdier (alle, eller de som passet filteret), til figurer. */
  rader: Rad[];
  desimaler: Record<string, number>;
}

/** Leser og analyserer en tabell. Sammendraget gjelder radene som passet filteret. */
export function lesTabell(sti: string, bytes: Uint8Array, valg: Tabellvalg = {}): Tabell {
  const navn = sti.split("/").pop() ?? sti;
  const raa = lesRaaTabell(navn, bytes, valg);
  let celler = raa.celler;
  let passer: number | undefined;
  if (valg.filter && typeof valg.filter.tekst === "string" && valg.filter.tekst.trim()) {
    const sok = valg.filter.tekst.slice(0, TABELLGRENSER.filter).normalize("NFC").toLocaleLowerCase("nb");
    const k = valg.filter.kolonne !== undefined ? raa.overskrifter.indexOf(valg.filter.kolonne) : -1;
    celler = celler.filter((rad) => (k >= 0 ? [rad[k]!] : rad).some((c) => c.tekst.normalize("NFC").toLocaleLowerCase("nb").includes(sok)));
    passer = celler.length;
  }
  const teller = { ssb: 0 };
  const analyser = raa.overskrifter.map((h, i) => analyserKolonne(h, celler.map((r) => r[i] ?? { tekst: "" }), teller));
  const merknader = [...raa.merknader];
  if (teller.ssb) merknader.push(TABELLTEKST.ssb(teller.ssb));
  const desimaltegn = analyser.find((a) => a.desimaltegn)?.desimaltegn;
  const desimaler: Record<string, number> = Object.create(null);
  analyser.forEach((a, i) => {
    if (a.sammendrag.type === "tall") desimaler[raa.overskrifter[i]!] = a.desimaler;
  });
  const rader: Rad[] = celler.map((_, r) => {
    const rad: Rad = Object.create(null);
    raa.overskrifter.forEach((h, i) => {
      rad[h] = analyser[i]!.verdier[r] ?? null;
    });
    return rad;
  });
  const sammendrag: Tabellsammendrag = {
    sti,
    ...(raa.ark !== undefined ? { ark: raa.ark, arknavn: raa.arknavn } : {}),
    rader: raa.celler.length,
    ...(passer !== undefined ? { passer } : {}),
    overskrifter: raa.overskrifter,
    kolonner: analyser.map((a) => a.sammendrag),
    ...(valg.medRader ? { utdrag: celler.slice(0, valg.utdrag ?? TABELLGRENSER.utdrag).map((r) => r.map((c) => c.tekst)) } : {}),
    ...(raa.skilletegn ? { skilletegn: raa.skilletegn } : {}),
    ...(desimaltegn ? { desimaltegn } : {}),
    merknader,
  };
  return { sammendrag, rader, desimaler };
}

/* ---------- Gruppering (les_tabell) ---------- */

export interface Gruppering {
  etter: string;
  verdi?: string;
  sammendrag: Sammendragstype;
  grupper: { navn: string; verdi: number }[];
  /** Grupper som ikke er med i listen (over 50). */
  utenfor: number;
  desimaler: number;
}

/** Grupperer radene etter en kolonne. Kaster `f1` for ukjente kolonner og `f21` når verdien ikke er tall. */
export function grupper(tabell: Tabell, etter: string, verdi: string | undefined, sammendrag: Sammendragstype | undefined, kilde: string): Gruppering {
  const navnene = tabell.sammendrag.overskrifter;
  const finn = (k: string) => {
    const kol = tabell.sammendrag.kolonner.find((c) => c.navn === k);
    if (!kol) throw new Figurfeil(`Kolonnen «${k}» finnes ikke i ${kilde}. Kolonnene er: ${navnene.join(", ")}.`);
    return kol;
  };
  finn(etter);
  const op: Sammendragstype = verdi ? (sammendrag ?? "sum") : "antall";
  if (verdi) {
    const kol = finn(verdi);
    if (op !== "antall" && kol.type !== "tall") throw new Figurfeil(`Kolonnen «${verdi}» har ikke tall. Bruk sammendrag «antall», eller velg en kolonne med tall.`);
  }
  const samling = new Map<string, number[]>();
  for (const r of tabell.rader) {
    const g = r[etter];
    const nokkel = g === null || g === undefined ? "(tom)" : String(g);
    const liste = samling.get(nokkel) ?? [];
    if (op === "antall") liste.push(1);
    else {
      const v = verdi ? r[verdi] : null;
      if (typeof v === "number") liste.push(v);
    }
    samling.set(nokkel, liste);
  }
  const regn = (l: number[]): number => {
    if (op === "antall") return l.length;
    if (!l.length) return NaN;
    const s = [...l].sort((a, b) => a - b);
    switch (op) {
      case "sum":
        return rundAv(l.reduce((a, b) => a + b, 0));
      case "snitt":
        return l.reduce((a, b) => a + b, 0) / l.length;
      case "median": {
        const m = s.length >> 1;
        return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
      }
      case "min":
        return s[0]!;
      case "maks":
        return s[s.length - 1]!;
    }
  };
  const alle = [...samling.entries()].map(([navn, l]) => ({ navn, verdi: regn(l) })).filter((g) => Number.isFinite(g.verdi));
  alle.sort((a, b) => b.verdi - a.verdi);
  return {
    etter,
    ...(verdi ? { verdi } : {}),
    sammendrag: op,
    grupper: alle.slice(0, TABELLGRENSER.grupper),
    utenfor: Math.max(0, alle.length - TABELLGRENSER.grupper),
    desimaler: verdi ? (tabell.desimaler[verdi] ?? 0) : 0,
  };
}
