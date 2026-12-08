/**
 * Disposisjonen og zip-grensene: titler, punkter og talenotater fra
 * fiksturen, og at en zip-bombe gir en norsk feil (for stort, eller ødelagt når den lyver om størrelsen) uten at minnet øker med mer enn
 * 100 MB (for eksempel en pptx på 300 kB med 300 MB nuller).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-disposisjon-")));
process.env.HOME = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { lagDisposisjon, lysbildetekst, notattekst, dekodXml } = await import("../src/filvisning/disposisjon.ts");
const { lesZip, lesDokument, ZIP_FEIL, ZIP_FOR_STORT, ZIP_GRENSER } = await import("../src/agent/dokumenter.ts");

const FIKSTUR = path.join(import.meta.dirname, "fixtures", "filvisning");

/** En zip med ferdig komprimerte oppføringer (metode 8 = deflate, 0 = lagret). CRC sjekkes ikke av lesZip. */
function lagZip(oppforinger: { navn: string; data: Buffer; metode?: number; ukomprimert?: number; komprimertOppgitt?: number }[]): Buffer {
  const lokale: Buffer[] = [];
  const sentrale: Buffer[] = [];
  let pos = 0;
  for (const o of oppforinger) {
    const navn = Buffer.from(o.navn, "utf8");
    const metode = o.metode ?? 8;
    const komprimert = o.komprimertOppgitt ?? o.data.length;
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(metode, 8);
    lokal.writeUInt32LE(komprimert, 18);
    lokal.writeUInt32LE(o.ukomprimert ?? o.data.length, 22);
    lokal.writeUInt16LE(navn.length, 26);
    const sentral = Buffer.alloc(46);
    sentral.writeUInt32LE(0x02014b50, 0);
    sentral.writeUInt16LE(20, 4);
    sentral.writeUInt16LE(20, 6);
    sentral.writeUInt16LE(metode, 10);
    sentral.writeUInt32LE(komprimert, 20);
    sentral.writeUInt32LE(o.ukomprimert ?? o.data.length, 24);
    sentral.writeUInt16LE(navn.length, 28);
    sentral.writeUInt32LE(pos, 42);
    lokale.push(lokal, navn, o.data);
    sentrale.push(sentral, navn);
    pos += 30 + navn.length + o.data.length;
  }
  const katalog = Buffer.concat(sentrale);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(Math.min(oppforinger.length, 0xffff), 8);
  slutt.writeUInt16LE(Math.min(oppforinger.length, 0xffff), 10);
  slutt.writeUInt32LE(katalog.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, katalog, slutt]);
}

/** Nuller komprimert bit for bit, så testen selv ikke bruker mye minne. */
async function komprimerteNuller(mb: number): Promise<Buffer> {
  const d = zlib.createDeflateRaw({ level: 9 });
  const deler: Buffer[] = [];
  d.on("data", (b: Buffer) => deler.push(b));
  const null1 = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < mb; i++) if (!d.write(null1)) await new Promise((r) => d.once("drain", r));
  await new Promise((r) => d.end(r));
  return Buffer.concat(deler);
}

test("disposisjonen fra fiksturen: titler, punkter, tabell og notater i riktig rekkefølge", () => {
  const d = lagDisposisjon(fs.readFileSync(path.join(FIKSTUR, "brownsk_bevegelse.pptx")));
  assert.equal(d.lysbilder.length, 5);
  assert.deepEqual(
    d.lysbilder.map((l) => [l.nr, l.tittel]),
    [
      [1, "Brownsk bevegelse"],
      [2, "Modellen"],
      [3, "Simulerte baner"],
      [4, "Resultater"],
      [5, "Egen form, farget tekst og en figur"],
    ],
  );
  assert.deepEqual(d.lysbilder[0]!.punkter, ["Simulering, drift og fordeling – æ, ø, å"]);
  assert.deepEqual(d.lysbilder[1]!.punkter, ["X_t = X_0 + μt + σW_t", "W_t er en standard Wiener-prosess", "E[X_T] = X_0 + μT", "Var[X_T] = σ²T"]);
  assert.deepEqual(d.lysbilder[2]!.punkter, []);
  assert.deepEqual(d.lysbilder[3]!.punkter, ["Størrelse | Teori | Simulert", "E[X_T] | 0,50 | 0.26", "Var[X_T] | 1,00 | 1.42", "n | 20 | 20"]);
  assert.equal(d.lysbilder[4]!.notater, "Talenotat: forklar fordelingen.");
  assert.ok(d.lysbilder.slice(0, 4).every((l) => l.notater === ""));
});

test("tekst fra XML: plassholdere, linjeskift, entiteter og lysbildenummer", () => {
  const xml = `<p:sld><p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Rapport &amp; analyse</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Første</a:t></a:r><a:br/><a:r><a:t>linje</a:t></a:r></a:p><a:p/><a:p><a:r><a:t xml:space="preserve">&#229;rlig &lt;5 %</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld></p:sld>`;
  assert.deepEqual(lysbildetekst(xml), { tittel: "Rapport & analyse", punkter: ["Første linje", "årlig <5 %"] });
  const notat = `<p:notes><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Si dette</a:t></a:r></a:p><a:p><a:r><a:t>og dette</a:t></a:r></a:p></p:txBody></p:sp></p:notes>`;
  assert.equal(notattekst(notat), "Si dette\nog dette");
  assert.equal(dekodXml("&quot;&apos;&#x1F600;&#99999999;"), `"'😀`);
  // Uten tittelplassholder er første tekstboks tittelen.
  assert.deepEqual(lysbildetekst(`<p:sp><p:txBody><a:p><a:r><a:t>Overskrift</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>Punkt</a:t></a:r></a:p></p:txBody></p:sp>`), {
    tittel: "Overskrift",
    punkter: ["Punkt"],
  });
});

test("noe som ikke er en presentasjon, gir en norsk feil", () => {
  assert.throws(() => lagDisposisjon(Buffer.from("ikke en zip")), /ikke ut til å være et gyldig Office-dokument/);
  assert.throws(() => lagDisposisjon(lagZip([{ navn: "word/document.xml", data: Buffer.from("<w/>"), metode: 0 }])), /ikke ut til å være en PowerPoint-presentasjon/);
});

test("zip-bomben gir feilen, og minnet øker under 100 MB", async () => {
  const nuller = await komprimerteNuller(300);
  assert.ok(nuller.length < 1024 * 1024, `bomben er liten (${nuller.length} byte)`);
  // Én bombe som oppgir den ekte størrelsen (300 MB), og én som lyver (oppgir 5 MB, under grensen per del).
  const bombe = (oppgitt: number) =>
    lagZip([
      { navn: "ppt/presentation.xml", data: Buffer.from("<p:presentation/>"), metode: 0 },
      { navn: "ppt/slides/slide1.xml", data: nuller, ukomprimert: oppgitt },
    ]);
  const fil = path.join(rot, "bombe.pptx");
  fs.writeFileSync(fil, bombe(300 * 1024 * 1024));
  const for_ = process.resourceUsage().maxRSS;
  const start = Date.now();
  assert.throws(() => lagDisposisjon(bombe(300 * 1024 * 1024)), (e: Error) => e.message === ZIP_FOR_STORT);
  assert.throws(() => lagDisposisjon(bombe(5 * 1024 * 1024)), (e: Error) => e.message === ZIP_FEIL, "bomben som lyver om størrelsen");
  await assert.rejects(lesDokument(fil), (e: Error) => e.message === ZIP_FOR_STORT, "les_fil og vedlegg bruker samme leser");
  const okning = (process.resourceUsage().maxRSS - for_) / 1024;
  assert.ok(okning < 100, `minnet økte med ${okning.toFixed(0)} MB`);
  assert.ok(Date.now() - start < 10_000);
});

test("zip-grensene: mange oppføringer, samlet størrelse og komprimert del utenfor filen", () => {
  assert.equal(ZIP_GRENSER.perFil, 50 * 1024 * 1024);
  assert.equal(ZIP_GRENSER.samlet, 200 * 1024 * 1024);
  assert.equal(ZIP_GRENSER.oppforinger, 10_000);
  const mange = lagZip(Array.from({ length: 10_001 }, (_, i) => ({ navn: `f${i}`, data: Buffer.alloc(0), metode: 0 })));
  assert.throws(() => lesZip(mange, () => true), (e: Error) => e.message === ZIP_FEIL);
  // Fem oppføringer på 45 MB hver er under grensen per fil, men over 200 MB til sammen.
  const del = zlib.deflateRawSync(Buffer.alloc(45 * 1024 * 1024));
  const fem = lagZip(Array.from({ length: 5 }, (_, i) => ({ navn: `ppt/slides/slide${i + 1}.xml`, data: del, ukomprimert: 45 * 1024 * 1024 })));
  assert.throws(() => lesZip(fem, () => true), (e: Error) => e.message === ZIP_FOR_STORT);
  assert.equal(lesZip(fem, (n) => n === "ppt/slides/slide1.xml").get("ppt/slides/slide1.xml")!.length, 45 * 1024 * 1024, "bare de valgte oppføringene telles");
  const utenfor = lagZip([{ navn: "a.xml", data: Buffer.from("abc"), metode: 0, komprimertOppgitt: 0xfffffff0 }]);
  assert.throws(() => lesZip(utenfor, () => true), (e: Error) => e.message === ZIP_FEIL);
  const avkortet = lagZip([{ navn: "a.xml", data: Buffer.from("abc"), metode: 0 }]);
  avkortet.writeUInt32LE(0x7fffffff, avkortet.length - 22 + 16);
  assert.throws(() => lesZip(avkortet, () => true), (e: Error) => e.message === ZIP_FEIL, "sentralkatalogen peker utenfor filen");
  // En vanlig fil leses som før.
  const ok = lagZip([{ navn: "a.xml", data: zlib.deflateRawSync(Buffer.from("<a>hei</a>")), ukomprimert: 10 }]);
  assert.equal(lesZip(ok, () => true).get("a.xml")!.toString(), "<a>hei</a>");
  // En oppføring som pakker ut til noe annet enn oppgitt størrelse, er ødelagt.
  const feilStorrelse = lagZip([{ navn: "a.xml", data: zlib.deflateRawSync(Buffer.from("<a>hei</a>")), ukomprimert: 4 }]);
  assert.throws(() => lesZip(feilStorrelse, () => true), (e: Error) => e.message === ZIP_FEIL);
});

test("les_fil leser fortsatt Word, PowerPoint og Excel fra fiksturene", async () => {
  const docx = await lesDokument(path.join(FIKSTUR, "rapport.docx"));
  assert.ok(docx.length > 50);
  const pptx = await lesDokument(path.join(FIKSTUR, "brownsk_bevegelse.pptx"));
  assert.match(pptx, /Brownsk bevegelse/);
  assert.match(await lesDokument(path.join(FIKSTUR, "baner.xlsx")), /bane/i);
});
