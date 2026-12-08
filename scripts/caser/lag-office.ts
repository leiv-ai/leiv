/**
 * `npm run caser:lag`: lager Word- og Excel-filene i casene fra tekstkildene.
 *
 * For hver fil i `kurs/caser/<id>/case.json` med `tekstkilde` leses `kurs/caser/<id>/tekstkilde/<tekstkilde>`, og
 * `.docx` eller `.xlsx` skrives til `kurs/caser/<id>/filer/<navn>`. Uten nye avhengigheter: en liten zip-skriver med
 * metode 0 (lagret), fast tid 1980-01-01 00:00 i alle oppføringer, fast rekkefølge og ingen ekstrafelt. Samme tekstkilde
 * gir derfor nøyaktig samme byte, på alle maskiner og i alle Node-versjoner (deflate kunne gitt ulike byte).
 *
 * - docx: hver linje i tekstkilden blir et avsnitt. En linje som starter med «# », blir et avsnitt med fet skrift uten
 *   «# ». Tomme linjer hoppes over.
 * - xlsx: tekstkilden er CSV med semikolon. Tekst blir `t="inlineStr"`, tall blir `<v>`. En celle som starter med «=»,
 *   blir en formel (`<f>`) med den utregnede verdien i `<v>`. Bare `SUM(B2:B7)` støttes. Arket får navnet fra første ledd
 *   i filnavnet («budsjett-fagdag.csv» → «Budsjett»).
 *
 *   npx tsx scripts/caser/lag-office.ts [--ut <rotmappe>] [<case-id> …]
 *
 * `--ut` skriver til `<rotmappe>/kurs/caser/<id>/filer/` i stedet for repoet (testen sammenligner med filene i repoet).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/* ---------- Zip ---------- */

const CRC_TABELL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABELL[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** DOS-tid og -dato for 1980-01-01 00:00. */
const DOS_TID = 0;
const DOS_DATO = (0 << 9) | (1 << 5) | 1;

/** Zip med metode 0 (lagret), i rekkefølgen oppføringene står. Navnene er ASCII. */
export function lagZip(oppforinger: [string, string | Buffer][]): Buffer {
  const lokale: Buffer[] = [];
  const sentrale: Buffer[] = [];
  let pos = 0;
  for (const [navn, innhold] of oppforinger) {
    if (!/^[\x20-\x7e]+$/.test(navn)) throw new Error(`Navnet i zip-filen må være ASCII: ${navn}`);
    const data = typeof innhold === "string" ? Buffer.from(innhold, "utf8") : innhold;
    const navnBuf = Buffer.from(navn, "ascii");
    const crc = crc32(data);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4); // versjon som trengs
    lokal.writeUInt16LE(0, 6); // flagg
    lokal.writeUInt16LE(0, 8); // metode 0
    lokal.writeUInt16LE(DOS_TID, 10);
    lokal.writeUInt16LE(DOS_DATO, 12);
    lokal.writeUInt32LE(crc, 14);
    lokal.writeUInt32LE(data.length, 18);
    lokal.writeUInt32LE(data.length, 22);
    lokal.writeUInt16LE(navnBuf.length, 26);
    lokal.writeUInt16LE(0, 28); // ingen ekstrafelt
    const sentral = Buffer.alloc(46);
    sentral.writeUInt32LE(0x02014b50, 0);
    sentral.writeUInt16LE(20, 4); // laget av
    sentral.writeUInt16LE(20, 6); // versjon som trengs
    sentral.writeUInt16LE(0, 8);
    sentral.writeUInt16LE(0, 10);
    sentral.writeUInt16LE(DOS_TID, 12);
    sentral.writeUInt16LE(DOS_DATO, 14);
    sentral.writeUInt32LE(crc, 16);
    sentral.writeUInt32LE(data.length, 20);
    sentral.writeUInt32LE(data.length, 24);
    sentral.writeUInt16LE(navnBuf.length, 28);
    sentral.writeUInt16LE(0, 30);
    sentral.writeUInt16LE(0, 32);
    sentral.writeUInt16LE(0, 34);
    sentral.writeUInt16LE(0, 36);
    sentral.writeUInt32LE(0, 38);
    sentral.writeUInt32LE(pos, 42);
    lokale.push(lokal, navnBuf, data);
    sentrale.push(sentral, navnBuf);
    pos += lokal.length + navnBuf.length + data.length;
  }
  const sentralBuf = Buffer.concat(sentrale);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(0, 4);
  slutt.writeUInt16LE(0, 6);
  slutt.writeUInt16LE(oppforinger.length, 8);
  slutt.writeUInt16LE(oppforinger.length, 10);
  slutt.writeUInt32LE(sentralBuf.length, 12);
  slutt.writeUInt32LE(pos, 16);
  slutt.writeUInt16LE(0, 20);
  return Buffer.concat([...lokale, sentralBuf, slutt]);
}

/* ---------- XML ---------- */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const xmlTekst = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const DOK = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Linjene i en tekstkilde: LF, uten tomme linjer. */
export const kildelinjer = (tekst: string) => tekst.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");

/* ---------- docx ---------- */

export function lagDocx(tekst: string): Buffer {
  const avsnitt = kildelinjer(tekst).map((l) => {
    const fet = l.startsWith("# ");
    const innhold = xmlTekst(fet ? l.slice(2) : l);
    return `<w:p><w:r>${fet ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${innhold}</w:t></w:r></w:p>`;
  });
  // Uten XML-deklarasjon: lesDokument() i src/agent/dokumenter.ts fjerner ikke «<?xml …?>», og da ville den stått
  // øverst i teksten Leiv leser. Deklarasjonen er valgfri i XML 1.0, og Word og LibreOffice åpner filen uten.
  const dokument =
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>\n` +
    `${avsnitt.join("\n")}\n` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    "</w:body></w:document>\n";
  return lagZip([
    [
      "[Content_Types].xml",
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        "</Types>\n",
    ],
    ["_rels/.rels", `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOK}/officeDocument" Target="word/document.xml"/></Relationships>\n`],
    ["word/document.xml", dokument],
  ]);
}

/* ---------- xlsx ---------- */

/** «B7» → { kolonne: 2, rad: 7 }. */
function celle(ref: string): { kolonne: number; rad: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Ugyldig celle: ${ref}`);
  const kolonne = [...m[1]!].reduce((s, b) => s * 26 + (b.charCodeAt(0) - 64), 0);
  return { kolonne, rad: Number(m[2]) };
}
const kolonnenavn = (n: number): string => (n <= 0 ? "" : kolonnenavn(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)));
const erTall = (v: string) => /^-?\d+(?:[.,]\d+)?$/.test(v);
const tallverdi = (v: string) => Number(v.replace(",", "."));

/** Regner ut en formel. Bare `SUM(<celle>:<celle>)` støttes. */
export function regnUt(formel: string, rader: string[][]): number {
  const m = /^SUM\(([A-Z]+\d+):([A-Z]+\d+)\)$/.exec(formel);
  if (!m) throw new Error(`Formelen støttes ikke: =${formel}. Bare SUM(B2:B7) går an.`);
  const fra = celle(m[1]!);
  const til = celle(m[2]!);
  let sum = 0;
  for (let r = fra.rad; r <= til.rad; r++)
    for (let k = fra.kolonne; k <= til.kolonne; k++) {
      const v = rader[r - 1]?.[k - 1] ?? "";
      if (v.startsWith("=")) throw new Error(`Formelen =${formel} viser til en annen formel (${kolonnenavn(k)}${r}).`);
      if (erTall(v)) sum += tallverdi(v);
    }
  return sum;
}

/** Navnet på arket: første ledd i filnavnet med stor forbokstav. */
export const arknavn = (fil: string) => {
  const forste = path.basename(fil).replace(/\.[^.]+$/, "").split("-")[0] || "Ark1";
  return forste.charAt(0).toUpperCase() + forste.slice(1);
};

export function lagXlsx(csv: string, ark = "Ark1"): Buffer {
  const rader = kildelinjer(csv).map((l) => l.split(";"));
  const xmlRader = rader.map((rad, i) => {
    const r = i + 1;
    const celler = rad.map((v, k) => {
      const ref = `${kolonnenavn(k + 1)}${r}`;
      if (v.startsWith("=")) return `<c r="${ref}"><f>${xmlTekst(v.slice(1))}</f><v>${regnUt(v.slice(1), rader)}</v></c>`;
      if (erTall(v)) return `<c r="${ref}"><v>${tallverdi(v)}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlTekst(v)}</t></is></c>`;
    });
    return `<row r="${r}">${celler.join("")}</row>`;
  });
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  return lagZip([
    [
      "[Content_Types].xml",
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        "</Types>\n",
    ],
    ["_rels/.rels", `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOK}/officeDocument" Target="xl/workbook.xml"/></Relationships>\n`],
    [
      "xl/workbook.xml",
      `${XML}<workbook xmlns="${main}" xmlns:r="${DOK}"><sheets><sheet name="${xmlTekst(ark)}" sheetId="1" r:id="rId1"/></sheets></workbook>\n`,
    ],
    ["xl/_rels/workbook.xml.rels", `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOK}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>\n`],
    ["xl/worksheets/sheet1.xml", `${XML}<worksheet xmlns="${main}"><sheetData>${xmlRader.join("")}</sheetData></worksheet>\n`],
  ]);
}

/* ---------- Casene ---------- */

export interface Officefil {
  id: string;
  navn: string;
  tekstkilde: string;
  innhold: Buffer;
}

/** Alle Word- og Excel-filene i casene, laget fra tekstkildene i `rot` (repoet). */
export function lagOfficefiler(rot = ROT, ider?: string[]): Officefil[] {
  const caser = path.join(rot, "kurs", "caser");
  const ut: Officefil[] = [];
  for (const id of fs.readdirSync(caser).filter((d) => /^\d{2}-/.test(d)).sort()) {
    if (ider?.length && !ider.includes(id)) continue;
    const fil = path.join(caser, id, "case.json");
    if (!fs.existsSync(fil)) continue;
    const c = JSON.parse(fs.readFileSync(fil, "utf8")) as { filer?: { navn: string; tekstkilde?: string }[] };
    for (const f of c.filer ?? []) {
      if (!f.tekstkilde) continue;
      const kilde = fs.readFileSync(path.join(caser, id, "tekstkilde", f.tekstkilde), "utf8");
      const innhold = f.navn.endsWith(".docx") ? lagDocx(kilde) : f.navn.endsWith(".xlsx") ? lagXlsx(kilde, arknavn(f.tekstkilde)) : null;
      if (!innhold) throw new Error(`${id}: tekstkilde står bare på .docx og .xlsx (${f.navn}).`);
      ut.push({ id, navn: f.navn, tekstkilde: f.tekstkilde, innhold });
    }
  }
  return ut;
}

function hoved(argv: string[]): number {
  let ut = ROT;
  const ider: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--ut") ut = path.resolve(argv[++i] ?? "");
    else if (argv[i] === "--hjelp" || argv[i] === "-h") {
      process.stdout.write("Bruk: npx tsx scripts/caser/lag-office.ts [--ut <rotmappe>] [<case-id> …]\n");
      return 0;
    } else ider.push(argv[i]!);
  }
  for (const f of lagOfficefiler(ROT, ider)) {
    const maal = path.join(ut, "kurs", "caser", f.id, "filer", f.navn);
    fs.mkdirSync(path.dirname(maal), { recursive: true });
    const for_ = fs.existsSync(maal) ? fs.readFileSync(maal) : null;
    fs.writeFileSync(maal, f.innhold);
    const status = !for_ ? "laget" : for_.equals(f.innhold) ? "uendret" : "endret";
    process.stdout.write(`${status}: ${path.relative(ut, maal).split(path.sep).join("/")} (${f.innhold.length} byte, fra tekstkilde/${f.tekstkilde})\n`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = hoved(process.argv.slice(2));
