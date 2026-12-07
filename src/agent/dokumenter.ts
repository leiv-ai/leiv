/**
 * Leser tekst fra vanlige kontordokumenter uten eksterne avhengigheter:
 * .docx, .pptx og .xlsx (zip + XML), og PDF via `pdftotext` hvis det finnes.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { tilTekst } from "../lovdata.js";
import { kommandomiljo } from "../agenter/miljo.js";
import { elementer, forsteElement } from "./officexml.js";
import { bomtekst } from "./bomkoding.js";
import { feilForLogg } from "../loggvask.js";

const kjor = promisify(execFile);

/**
 * Grenser for zip-leseren. En pptx på 300 kB med 300 MB nuller i ett lysbilde ga ellers 1,8 GB mer minne i serveren.
 */
export const ZIP_GRENSER = {
  /** Høyst så mye utpakket per oppføring. */
  perFil: 50 * 1024 * 1024,
  /** Høyst så mye utpakket til sammen i ett kall. */
  samlet: 200 * 1024 * 1024,
  /** Høyst så mange oppføringer i arkivet. */
  oppforinger: 10_000,
};

/**
 * Tak på XML-en som tolkes for teksten og disposisjonen i et Office-dokument. Å tolke XML bruker mange ganger så mye minne
 * som XML-en selv (opptil rundt 80 ganger), så en liten, komprimert fil kunne ellers bruke flere GB. Tråden har i tillegg
 * et tak på minnet (`OFFICETRAD_MINNE`).
 */
export const XML_GRENSER = {
  perFil: 10 * 1024 * 1024,
  samlet: 40 * 1024 * 1024,
  oppforinger: ZIP_GRENSER.oppforinger,
};

/**
 * Taket for regneark er høyere, for et vanlig regneark har mye XML per celle: en eksport med 40 000 rader og 8 kolonner er
 * rundt 15 MB XML i ett ark, men under 2 MB som fil, og brukte rundt 200 MB å lese. Det verste vi fant like under taket
 * (25 MB med små delte tekster), brukte rundt 630 MB.
 */
export const XLSX_GRENSER = {
  perFil: 25 * 1024 * 1024,
  samlet: 50 * 1024 * 1024,
  oppforinger: ZIP_GRENSER.oppforinger,
};

/** Feilen når et Office-dokument er ødelagt (eller lyver om størrelsen). */
export const ZIP_FEIL = "Dokumentet er for stort eller ødelagt.";

/** Feilen når et Office-dokument er for stort utpakket til å leses (over takene, eller tråden gikk tom for minne). */
export const ZIP_FOR_STORT = "Dokumentet er for stort til at Leiv kan lese det. Del det opp i mindre filer, og prøv igjen.";

/**
 * Minimal zip-leser: returnerer innholdet i filer som matcher filteret. Kaster `ZIP_FOR_STORT` når den oppgitte størrelsen
 * er over grensene i `grenser`, og `ZIP_FEIL` når arkivet er ødelagt.
 */
export function lesZip(buf: Buffer, filter: (navn: string) => boolean, grenser: typeof ZIP_GRENSER = ZIP_GRENSER): Map<string, Buffer> {
  const ut = new Map<string, Buffer>();
  const odelagt = () => new Error(ZIP_FEIL);
  const forStort = () => new Error(ZIP_FOR_STORT);
  /** Leser et tall og sjekker at det ligger i filen (ellers kaster Buffer en engelsk RangeError). */
  const tall = (pos: number, bytes: 2 | 4): number => {
    if (pos < 0 || pos + bytes > buf.length) throw odelagt();
    return bytes === 2 ? buf.readUInt16LE(pos) : buf.readUInt32LE(pos);
  };
  // Finn «end of central directory».
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Filen ser ikke ut til å være et gyldig Office-dokument (zip).");
  const antall = tall(eocd + 10, 2);
  if (antall > grenser.oppforinger) throw odelagt();
  let pos = tall(eocd + 16, 4);
  let samlet = 0;
  for (let n = 0; n < antall; n++) {
    if (tall(pos, 4) !== 0x02014b50) break;
    const metode = tall(pos + 10, 2);
    const komprimert = tall(pos + 20, 4);
    const ukomprimert = tall(pos + 24, 4);
    const navnLengde = tall(pos + 28, 2);
    const ekstraLengde = tall(pos + 30, 2);
    const kommentarLengde = tall(pos + 32, 2);
    const lokal = tall(pos + 42, 4);
    if (pos + 46 + navnLengde > buf.length) throw odelagt();
    const navn = buf.toString("utf8", pos + 46, pos + 46 + navnLengde);
    pos += 46 + navnLengde + ekstraLengde + kommentarLengde;
    if (!filter(navn)) continue;
    const lNavn = tall(lokal + 26, 2);
    const lEkstra = tall(lokal + 28, 2);
    const start = lokal + 30 + lNavn + lEkstra;
    // Den komprimerte delen må få plass i filen (ZIP64 med 0xFFFFFFFF gjør ikke det, og støttes ikke).
    if (start + komprimert > buf.length) throw odelagt();
    const data = buf.subarray(start, start + komprimert);
    // Den oppgitte størrelsen avgjør hvor mye som pakkes ut: over grensene avvises den før noe pakkes ut, og en bombe som
    // oppgir en liten størrelse, stoppes når den blir større enn det den oppga. Mangler størrelsen (0), gjelder grensene.
    const grense = Math.min(grenser.perFil, grenser.samlet - samlet);
    if (ukomprimert > grense) throw forStort();
    let innhold: Buffer;
    if (metode === 8) {
      try {
        innhold = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, ukomprimert || grense) });
      } catch {
        throw odelagt();
      }
    } else if (metode === 0) {
      innhold = Buffer.from(data);
    } else {
      throw odelagt();
    }
    samlet += innhold.length;
    if (samlet > grenser.samlet) throw forStort();
    ut.set(navn, innhold);
  }
  return ut;
}

function docxTilTekst(buf: Buffer): string {
  const filer = lesZip(buf, (n) => n === "word/document.xml", XML_GRENSER);
  const xml = filer.get("word/document.xml")?.toString("utf8") ?? "";
  return tilTekst(
    xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<w:br[^<>]*\/>/g, "\n"),
  );
}

function pptxTilTekst(buf: Buffer): string {
  const filer = lesZip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n), XML_GRENSER);
  return [...filer.entries()]
    .sort(([a], [b]) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
    .map(([n, x], i) => `--- Lysbilde ${i + 1} ---\n${tilTekst(x.toString("utf8").replace(/<\/a:p>/g, "\n"))}`)
    .join("\n\n");
}

/** Verdien til et attributt i en XML-starttagg, med de vanlige tegnreferansene gjort om. */
function attributt(attr: string, navn: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${navn}="([^"]*)"`).exec(attr);
  return m?.[1]!.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * Nummerformatene i styles.xml som viser et heltall med nuller foran (bare nuller, minst fire, og skilletegn), per
 * stilnummer (`s` i cellen). Excel tilbyr slike formater for personnummer og telefonnummer, og lagrer da bare tallet:
 * uten formatet mister et fødselsnummer for en som er født 1.–9. i måneden nullen foran.
 */
function idformater(xml: string): Map<number, string> {
  const formater = new Map<string, string>();
  for (const e of elementer(xml, ["numFmt"])) {
    const id = attributt(e.attr, "numFmtId");
    const kode = attributt(e.attr, "formatCode");
    if (id !== undefined && kode !== undefined) formater.set(id, kode);
  }
  const ut = new Map<number, string>();
  const xfer = forsteElement(xml, "cellXfs")?.indre ?? "";
  let i = 0;
  for (const e of elementer(xfer, ["xf"])) {
    const kode = formater.get(attributt(e.attr, "numFmtId") ?? "");
    const monster = kode?.replace(/^\[\$-[0-9a-f]+\]/i, "").replace(/\\([\s.\-/])/g, "$1").replace(/"([\s.\-/]*)"/g, "$1");
    if (monster && /^[0\s.\-/]+$/.test(monster) && (monster.match(/0/g)?.length ?? 0) >= 4) ut.set(i, monster);
    i++;
  }
  return ut;
}

/** Heltallet slik formatet viser det (med nuller foran), eller verdien som den er når den ikke passer formatet. */
function medIdformat(v: string, monster: string): string {
  const nuller = monster.match(/0/g)!.length;
  if (!/^\d+$/.test(v) || v.length > nuller) return v;
  const sifre = [...v.padStart(nuller, "0")];
  let j = 0;
  return monster.replace(/0/g, () => sifre[j++]!);
}

function xlsxTilTekst(buf: Buffer): string {
  const filer = lesZip(buf, (n) => n === "xl/sharedStrings.xml" || n === "xl/styles.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n), XLSX_GRENSER);
  const delte = [...elementer(filer.get("xl/sharedStrings.xml")?.toString("utf8") ?? "", ["si"])].map((e) => tilTekst(e.indre));
  const formater = idformater(filer.get("xl/styles.xml")?.toString("utf8") ?? "");
  const ark: string[] = [];
  for (const [navn, data] of filer) {
    if (!navn.includes("worksheets")) continue;
    // Tomme celler (`<c r="B2" s="1"/>`) har ingen verdi og tas ikke med.
    const rader = [...elementer(data.toString("utf8"), ["row"])].map((r) =>
      [...elementer(r.indre, ["c"])]
        .filter((c) => !c.selvlukket)
        .map((c) => {
          const v = forsteElement(c.indre, "v")?.indre ?? tilTekst(c.indre);
          if (/t="s"/.test(c.attr)) return delte[Number(v)] ?? "";
          // Et tall med et nummerformat med nuller foran vises slik Excel viser det, så personvernsjekken ser hele nummeret.
          const t = attributt(c.attr, "t");
          const monster = t === undefined || t === "n" ? formater.get(Number(attributt(c.attr, "s") ?? "0")) : undefined;
          return monster ? medIdformat(v.trim(), monster) : v;
        })
        .join("\t"),
    );
    ark.push(`--- ${navn.replace(/^xl\/worksheets\//, "").replace(".xml", "")} ---\n${rader.join("\n")}`);
  }
  return ark.join("\n\n");
}

/**
 * Teksten i et Office-dokument (docx, pptx og xlsx). Leser XML-en i lineær tid, men i denne tråden: serveren bruker
 * `lesDokument`, som gjør dette i en egen tråd med tidsgrensen i `OFFICEGRENSE`.
 */
export function officetekst(ext: string, buf: Buffer): string {
  if (ext === "docx") return docxTilTekst(buf);
  if (ext === "pptx") return pptxTilTekst(buf);
  if (ext === "xlsx") return xlsxTilTekst(buf);
  throw new Error(`Ukjent dokumenttype: ${ext}.`);
}

/**
 * Hvor lenge Leiv kan bruke på å lese ett Office-dokument (teksten eller disposisjonen). Lesingen skjer i en egen tråd,
 * så serveren svarer som vanlig så lenge, og tråden stoppes når tiden er ute. Testene setter den lavere.
 */
export const OFFICEGRENSE = { tidMs: 30_000 };

/** Feilen når et Office-dokument tar for lang tid å lese. */
export function officeTidsfeil(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return `Det tok for lang tid å lese dokumentet (over ${s} ${s === 1 ? "sekund" : "sekunder"}).`;
}

/** En jobb for tråden i dokumentarbeider.ts. */
export type Officejobb = { type: "tekst"; ext: string } | { type: "disposisjon" };

/**
 * Tak på minnet til tråden som leser dokumentene (i MB). Går tråden tom, stoppes den, og brukeren får `ZIP_FOR_STORT`. Med
 * to tråder samtidig kan dokumentene da bruke høyst rundt 1 GB. Node bruker ikke taket når `--max-old-space-size` er satt
 * for hele prosessen (for eksempel i NODE_OPTIONS). Da er det taket på XML-en (`XML_GRENSER` og `XLSX_GRENSER`) som gjelder.
 */
export const OFFICETRAD_MINNE = { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 48 };

/** Filen tråden kjører. Testene kan peke den et annet sted. */
export const OFFICETRAD = { fil: new URL(import.meta.url.endsWith(".ts") ? "./dokumentarbeider.ts" : "./dokumentarbeider.js", import.meta.url) };

/**
 * Om en tråd har lest et dokument, og om tråden ikke kan startes i det hele tatt. Da leses dokumentene i denne tråden,
 * uten tidsgrense, men fortsatt i lineær tid. Det skrives i loggen.
 */
let tradVirker = false;
let utenTrad = false;

/** Høyst så mange tråder leser dokumenter samtidig. De neste dokumentene venter på tur. */
const MAKS_TRADER = 2;
let opptatt = 0;
const venter: (() => void)[] = [];
/** Tråder som er ferdige med en jobb og kan brukes igjen (en ny tråd bruker litt tid på å starte). */
const ledige: Worker[] = [];

async function fasPlass(): Promise<() => void> {
  if (opptatt < MAKS_TRADER) opptatt++;
  else await new Promise<void>((r) => venter.push(r));
  // Plassen gis rett videre til den neste som venter, ellers frigjøres den.
  return () => {
    const neste = venter.shift();
    if (neste) neste();
    else opptatt--;
  };
}

function hentTrad(): Worker {
  const ledig = ledige.pop();
  if (ledig) {
    ledig.ref();
    return ledig;
  }
  const trad = new Worker(OFFICETRAD.fil, { resourceLimits: OFFICETRAD_MINNE });
  trad.on("error", () => {});
  trad.on("exit", () => {
    const i = ledige.indexOf(trad);
    if (i >= 0) ledige.splice(i, 1);
  });
  return trad;
}

/**
 * Innhold (jobb og sha256) som tok for lang tid eller brukte for mye minne. Det samme dokumentet leses ikke på nytt før Leiv startes på nytt, så en
 * side som spør om igjen, ikke holder en tråd opptatt.
 */
const forTreg = new Map<string, string>();
const MAKS_HUSKET = 200;

/**
 * Leser et Office-dokument i en egen tråd, med tidsgrensen i `OFFICEGRENSE`. Feilene er de samme som i denne tråden (for
 * eksempel `ZIP_FEIL`). Når tiden er ute, stoppes tråden, og feilen sier at det tok for lang tid.
 */
export async function tolkIEgenTrad<T>(jobb: Officejobb, data: Buffer, iDenneTraden: () => T): Promise<T> {
  if (utenTrad) return iDenneTraden();
  const nokkel = `${JSON.stringify(jobb)}:${crypto.createHash("sha256").update(data).digest("hex")}`;
  const husket = forTreg.get(nokkel);
  if (husket) throw new Error(husket);
  const frigjor = await fasPlass();
  const grense = OFFICEGRENSE.tidMs;
  try {
    return await new Promise<T>((resolve, reject) => {
      const trad = hentTrad();
      let ferdig = false;
      const slutt = (feil: Error | null, verdi: T | undefined, brukIgjen: boolean, reserve = false) => {
        if (ferdig) return;
        ferdig = true;
        clearTimeout(tid);
        trad.off("message", melding);
        trad.off("error", feilet);
        trad.off("exit", avsluttet);
        if (brukIgjen && ledige.length < MAKS_TRADER) {
          trad.unref();
          ledige.push(trad);
        } else void trad.terminate();
        if (reserve) {
          try {
            resolve(iDenneTraden());
          } catch (f) {
            reject(f);
          }
        } else if (feil) reject(feil);
        else resolve(verdi as T);
      };
      const melding = (m: { ok: true; verdi: T } | { ok: false; feil: string }) => {
        tradVirker = true;
        if (m.ok) slutt(null, m.verdi, true);
        else slutt(new Error(m.feil), undefined, true);
      };
      const feilet = (e: Error) => {
        // Tom for minne: dokumentet er for stort. Kan tråden ikke startes i det hele tatt, leses dokumentene her.
        if (!tradVirker && (e as NodeJS.ErrnoException).code !== "ERR_WORKER_OUT_OF_MEMORY") {
          utenTrad = true;
          console.error(`Leiv kunne ikke starte tråden som leser dokumenter (${feilForLogg(e)}). Dokumentene leses i serverens egen tråd.`);
          return slutt(null, undefined, false, true);
        }
        console.error(`Leiv kunne ikke lese et dokument i egen tråd: ${feilForLogg(e)}`);
        // For mye minne: det samme dokumentet leses ikke på nytt før Leiv startes på nytt (som når det tar for lang tid).
        if ((e as NodeJS.ErrnoException).code === "ERR_WORKER_OUT_OF_MEMORY") {
          husk(ZIP_FOR_STORT);
          return slutt(new Error(ZIP_FOR_STORT), undefined, false);
        }
        slutt(new Error(ZIP_FEIL), undefined, false);
      };
      const avsluttet = () => slutt(new Error(ZIP_FEIL), undefined, false);
      const husk = (tekst: string) => {
        forTreg.set(nokkel, tekst);
        if (forTreg.size > MAKS_HUSKET) forTreg.delete(forTreg.keys().next().value as string);
      };
      const tid = setTimeout(() => {
        const tekst = officeTidsfeil(grense);
        husk(tekst);
        slutt(new Error(tekst), undefined, false);
      }, grense);
      trad.on("message", melding);
      trad.on("error", feilet);
      trad.on("exit", avsluttet);
      trad.postMessage({ jobb, data });
    });
  } finally {
    frigjor();
  }
}

/** Hvor lenge pdftotext kan bruke på én PDF. En PDF fra andre kan være laget for å ta svært lang tid. Testene setter den lavere. */
export const PDFGRENSE = { tidMs: 60_000 };

/**
 * Teksten i et dokument. `data` er innholdet når det allerede er lest fra en kontrollert, åpen fil (`lesKontrollert` i
 * src/agent/verktoy.ts). Da leses ikke stien på nytt: en PDF skrives til en egen, midlertidig mappe for pdftotext.
 */
export async function lesDokument(fil: string, data?: Buffer): Promise<string> {
  const ext = fil.toLowerCase().split(".").pop();
  if (ext === "pdf") {
    const kopi = data ? fs.mkdtempSync(path.join(os.tmpdir(), "leiv-pdf-")) : undefined;
    try {
      const inn = kopi ? path.join(kopi, "dokument.pdf") : fil;
      if (kopi) fs.writeFileSync(inn, data!, { mode: 0o600 });
      const { stdout } = await kjor("pdftotext", ["-layout", inn, "-"], { maxBuffer: 50 * 1024 * 1024, timeout: PDFGRENSE.tidMs, env: kommandomiljo() });
      return stdout;
    } catch (e) {
      if ((e as { killed?: boolean }).killed) throw new Error(`Det tok for lang tid å lese PDF-en (over ${Math.round(PDFGRENSE.tidMs / 1000)} sekunder).`);
      throw new Error("Kunne ikke lese PDF. Installer «pdftotext» (Poppler) for PDF-støtte, eller lagre dokumentet som tekst.");
    } finally {
      if (kopi) fs.rmSync(kopi, { recursive: true, force: true });
    }
  }
  const buf = data ?? fs.readFileSync(fil);
  if (ext === "docx" || ext === "pptx" || ext === "xlsx") return tolkIEgenTrad({ type: "tekst", ext }, buf, () => officetekst(ext, buf));
  // Tekst i UTF-16 eller UTF-32 med BOM (for eksempel «Unicode-tekst» fra Excel) leses som tekst, med samme dekoding som
  // personvernsjekken. Gir dekodingen NUL eller ugyldige tegn, er fila binær.
  const medBom = bomtekst(buf);
  if (medBom !== undefined) return medBom;
  if (buf.subarray(0, 8000).includes(0)) throw new Error("Filen ser ut til å være binær og kan ikke leses som tekst.");
  return buf.toString("utf8");
}

export const DOKUMENTTYPER = ["pdf", "docx", "pptx", "xlsx"];
