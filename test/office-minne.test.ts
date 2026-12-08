/**
 * Et lite, komprimert Office-dokument kan pakke ut til mye XML, og å tolke XML bruker mange ganger så mye minne som
 * XML-en selv. XML-en som tolkes, har derfor et tak per del og til sammen, og tråden som leser dokumentene, har et tak på
 * minnet. Et dokument over taket gir en feil som sier at det er for stort, og serveren fortsetter som før. Regneark har et
 * høyere tak, så vanlige eksporter med titusener av rader leses.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-office-minne-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { officetekst, lesZip, XML_GRENSER, XLSX_GRENSER, ZIP_GRENSER, ZIP_FOR_STORT, OFFICETRAD_MINNE } = await import("../src/agent/dokumenter.ts");
const { lagDisposisjon } = await import("../src/filvisning/disposisjon.ts");

/** En zip med komprimerte oppføringer (lesZip sjekker ikke CRC). */
function zip(filer: Record<string, Buffer>): Buffer {
  const lokale: Buffer[] = [];
  const sentrale: Buffer[] = [];
  let pos = 0;
  for (const [n, ukomprimert] of Object.entries(filer)) {
    const navn = Buffer.from(n);
    const data = zlib.deflateRawSync(ukomprimert);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(8, 8);
    lokal.writeUInt32LE(data.length, 18);
    lokal.writeUInt32LE(ukomprimert.length, 22);
    lokal.writeUInt16LE(navn.length, 26);
    const sentral = Buffer.alloc(46);
    sentral.writeUInt32LE(0x02014b50, 0);
    sentral.writeUInt16LE(8, 10);
    sentral.writeUInt32LE(data.length, 20);
    sentral.writeUInt32LE(ukomprimert.length, 24);
    sentral.writeUInt16LE(navn.length, 28);
    sentral.writeUInt32LE(pos, 42);
    lokale.push(lokal, navn, data);
    sentrale.push(sentral, navn);
    pos += 30 + navn.length + data.length;
  }
  const katalog = Buffer.concat(sentrale);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(sentrale.length / 2, 8);
  slutt.writeUInt16LE(sentrale.length / 2, 10);
  slutt.writeUInt32LE(katalog.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, katalog, slutt]);
}

const MB = 1024 * 1024;
const fyll = (storrelse: number, tegn = " ") => Buffer.alloc(storrelse, tegn);

test("XML-en som tolkes, har et tak per del og til sammen", () => {
  assert.equal(XML_GRENSER.perFil, 10 * MB);
  assert.equal(XML_GRENSER.samlet, 40 * MB);
  assert.ok(XML_GRENSER.perFil < ZIP_GRENSER.perFil && XML_GRENSER.samlet < ZIP_GRENSER.samlet);
  // Én del over taket.
  const stor = zip({ "word/document.xml": fyll(XML_GRENSER.perFil + 1) });
  assert.throws(() => officetekst("docx", stor), (e: Error) => e.message === ZIP_FOR_STORT);
  // Fem lysbilder på 9 MB er hver under taket, men over taket til sammen.
  const lysbilder = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`ppt/slides/slide${i + 1}.xml`, fyll(9 * MB)]));
  const mange = zip({ "ppt/presentation.xml": Buffer.from("<p:presentation/>"), ...lysbilder });
  assert.throws(() => officetekst("pptx", mange), (e: Error) => e.message === ZIP_FOR_STORT);
  assert.throws(() => lagDisposisjon(mange), (e: Error) => e.message === ZIP_FOR_STORT);
  // Den generelle zip-leseren har de vide grensene som før.
  assert.equal(lesZip(stor, () => true).get("word/document.xml")!.length, XML_GRENSER.perFil + 1);
  // Et vanlig dokument under taket leses som før.
  const vanlig = zip({ "word/document.xml": Buffer.from(`<w:document><w:body>${"<w:p><w:r><w:t>Hei</w:t></w:r></w:p>".repeat(1000)}</w:body></w:document>`) });
  assert.match(officetekst("docx", vanlig), /^Hei\nHei\n/);
});

test("et vanlig regneark med 40 000 rader leses, og et regneark over taket sier at det er for stort", () => {
  assert.equal(XLSX_GRENSER.perFil, 25 * MB);
  assert.equal(XLSX_GRENSER.samlet, 50 * MB);
  // Som en eksport fra et regnskapssystem: 40 000 rader med 8 kolonner er 12–15 MB XML i ett ark, over taket for andre dokumenter.
  const rad = (i: number) =>
    `<row r="${i + 2}" spans="1:8"><c r="A${i + 2}" s="1"><v>${46023 + (i % 365)}</v></c><c r="B${i + 2}" t="n"><v>${3000 + (i % 40)}</v></c><c r="C${i + 2}" t="s"><v>${i % 997}</v></c><c r="D${i + 2}" t="n"><v>${(i * 1.37).toFixed(2)}</v></c><c r="E${i + 2}" t="n"><v>25</v></c><c r="F${i + 2}" t="s"><v>${997 + (i % 12)}</v></c><c r="G${i + 2}" t="s"><v>${1009 + (i % 300)}</v></c><c r="H${i + 2}" t="n"><v>${i}</v></c></row>`;
  const ark = Buffer.from(`<worksheet><sheetData>${Array.from({ length: 40_000 }, (_, i) => rad(i)).join("")}</sheetData></worksheet>`);
  assert.ok(ark.length > XML_GRENSER.perFil && ark.length < XLSX_GRENSER.perFil, `${(ark.length / MB).toFixed(1)} MB`);
  const delte = [...Array.from({ length: 997 }, (_, i) => `Faktura kunde ${i}`), ...Array.from({ length: 12 }, (_, i) => `Avd ${i}`), ...Array.from({ length: 300 }, (_, i) => `P-${i}`)];
  const sst = Buffer.from(`<sst>${delte.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`);
  const tekst = officetekst("xlsx", zip({ "xl/sharedStrings.xml": sst, "xl/worksheets/sheet1.xml": ark }));
  const linjer = tekst.split("\n");
  assert.equal(linjer.length, 40_001);
  assert.equal(linjer[40_000], `${46023 + (39_999 % 365)}\t${3000 + (39_999 % 40)}\tFaktura kunde ${39_999 % 997}\t${(39_999 * 1.37).toFixed(2)}\t25\tAvd ${39_999 % 12}\tP-${39_999 % 300}\t39999`);
  // Over taket for regneark: en egen tekst, ikke «ødelagt».
  const stort = zip({ "xl/worksheets/sheet1.xml": fyll(XLSX_GRENSER.perFil + 1) });
  assert.throws(() => officetekst("xlsx", stort), (e: Error) => e.message === ZIP_FOR_STORT);
  assert.equal(ZIP_FOR_STORT, "Dokumentet er for stort til at Leiv kan lese det. Del det opp i mindre filer, og prøv igjen.");
});

test("tråden som leser dokumentene, har et tak på minnet, og et dokument over taket sier at det er for stort", async () => {
  assert.deepEqual(OFFICETRAD_MINNE, { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 48 });
  // Node bruker ikke taket når --max-old-space-size er satt for hele prosessen (NODE_OPTIONS), så prøven kjører i en egen
  // prosess uten det flagget, med et lavt tak, så et dokument på noen MB er nok til å gå tom.
  const rader = Array.from({ length: 120_000 }, (_, i) => `<row><c t="inlineStr"><is><t>celle ${i}</t></is></c><c><v>${i}</v></c></row>`).join("");
  fs.writeFileSync(path.join(rot, "stor.xlsx"), zip({ "xl/worksheets/sheet1.xml": Buffer.from(`<worksheet><sheetData>${rader}</sheetData></worksheet>`) }));
  fs.writeFileSync(path.join(rot, "liten.docx"), zip({ "word/document.xml": Buffer.from("<w:document><w:body><w:p><w:r><w:t>Hei</w:t></w:r></w:p></w:body></w:document>") }));
  const dokumenter = pathToFileURL(path.resolve(import.meta.dirname, "..", "src", "agent", "dokumenter.ts")).href;
  const prove = path.join(rot, "prove.mts");
  fs.writeFileSync(
    prove,
    `import { lesDokument, OFFICETRAD_MINNE } from ${JSON.stringify(dokumenter)};
const rot = ${JSON.stringify(rot)};
console.error = () => {};
const forrige = { ...OFFICETRAD_MINNE };
Object.assign(OFFICETRAD_MINNE, { maxOldGenerationSizeMb: 16, maxYoungGenerationSizeMb: 4 });
const svar = async (f) => { try { return { tekst: (await f()).trim() }; } catch (e) { return { feil: e.message }; } };
const forste = await svar(() => lesDokument(rot + "/stor.xlsx"));
const t = Date.now();
const andre = await svar(() => lesDokument(rot + "/stor.xlsx"));
const ms = Date.now() - t;
Object.assign(OFFICETRAD_MINNE, forrige);
const liten = await svar(() => lesDokument(rot + "/liten.docx"));
process.stdout.write(JSON.stringify({ forste, andre, ms, liten }));
process.exit(0);
`,
  );
  const nodeValg = (process.env.NODE_OPTIONS ?? "").split(/\s+/).filter((v) => v && !v.startsWith("--max-old-space-size")).join(" ");
  const r = spawnSync(process.execPath, ["--import", "tsx", prove], { encoding: "utf8", timeout: 120_000, env: { ...process.env, NODE_OPTIONS: nodeValg } });
  assert.equal(r.status, 0, r.stderr);
  const ut = JSON.parse(r.stdout) as { forste: { feil?: string }; andre: { feil?: string }; ms: number; liten: { tekst?: string } };
  assert.equal(ut.forste.feil, ZIP_FOR_STORT, "tråden gikk tom for minne");
  assert.equal(ut.andre.feil, ZIP_FOR_STORT);
  assert.ok(ut.ms < 500, "det samme dokumentet avvises med en gang neste gang");
  assert.equal(ut.liten.tekst, "Hei", "en ny tråd med det vanlige taket leser vanlige dokumenter som før");
});
