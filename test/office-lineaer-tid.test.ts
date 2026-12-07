/**
 * Office-dokumenter (docx, pptx og xlsx) kommer ofte fra andre. Lesingen av XML-en skal gå i lineær tid, også når
 * sluttaggene mangler, og den skjer i en egen tråd med en tidsgrense, så serveren svarer som vanlig mens et dokument leses.
 * Et dokument som tok for lang tid, leses ikke på nytt, og grensesnittet spør ikke om den samme disposisjonen igjen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import zlib from "node:zlib";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-office-tid-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui);
fs.mkdirSync(arbeid);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { lagDisposisjon, lysbildetekst, notattekst } = await import("../src/filvisning/disposisjon.ts");
const { officetekst, lesDokument, OFFICEGRENSE, officeTidsfeil } = await import("../src/agent/dokumenter.ts");
const { tilTekst } = await import("../src/lovdata.ts");
const { dokumenttekst } = await import("../src/filvisning/forhandsvis.ts");
const { elementer, nesteTagg } = await import("../src/agent/officexml.ts");
const { lagDisposisjonsbuffer } = await import("../ui/src/filvisning/disposisjonsbuffer.ts");

/** En zip med komprimerte oppføringer (lesZip sjekker ikke CRC). */
function zip(filer: Record<string, string>): Buffer {
  const lokale: Buffer[] = [];
  const sentrale: Buffer[] = [];
  let pos = 0;
  for (const [n, innhold] of Object.entries(filer)) {
    const navn = Buffer.from(n);
    const ukomprimert = Buffer.from(innhold);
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

const N = 50_000;
/** Kjører `f` og sjekker at det gikk raskt. Med uttrykk i kvadratisk tid tar hvert tilfelle her flere sekunder. */
function raskt(navn: string, f: () => unknown): void {
  const start = performance.now();
  f();
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${navn}: ${ms.toFixed(0)} ms`);
}

test("lysbildetekst, notater og disposisjon går i lineær tid når sluttaggene mangler", () => {
  raskt("p:sp", () => lysbildetekst("<p:sp>".repeat(N)));
  raskt("a:p", () => lysbildetekst(`<p:sp>${"<a:p>".repeat(N)}</p:sp>`));
  raskt("a:t", () => lysbildetekst(`<p:sp><a:p>${"<a:t>".repeat(N)}</a:p></p:sp>`));
  raskt("a:br", () => lysbildetekst(`<p:sp><a:p>${"<a:br ".repeat(N)}</a:p></p:sp>`));
  raskt("a:tbl", () => lysbildetekst(`<a:tbl>${"<a:tr><a:tc>".repeat(N)}</a:tbl>`));
  raskt("p:ph", () => lysbildetekst(`<p:sp>${"<p:ph ".repeat(N)}</p:sp>`));
  raskt("notater", () => notattekst("<p:sp>".repeat(N)));
  const pptx = zip({
    "ppt/presentation.xml": `<p:presentation>${"<p:sldIdLst>".repeat(N)}`,
    "ppt/_rels/presentation.xml.rels": "<Relationship ".repeat(N),
    "ppt/slides/slide1.xml": "<p:sp>".repeat(N),
  });
  raskt("disposisjon", () => lagDisposisjon(pptx));
});

test("teksten fra docx, pptx og xlsx går i lineær tid når sluttaggene mangler", () => {
  raskt("docx", () => officetekst("docx", zip({ "word/document.xml": `${"<w:br ".repeat(N)}${"<w:p ".repeat(N)}` })));
  raskt("pptx", () => officetekst("pptx", zip({ "ppt/slides/slide1.xml": "<a:p ".repeat(N) })));
  raskt("xlsx delte", () => officetekst("xlsx", zip({ "xl/sharedStrings.xml": "<si>".repeat(N) })));
  raskt("xlsx rader", () => officetekst("xlsx", zip({ "xl/worksheets/sheet1.xml": "<row>".repeat(N) })));
  raskt("xlsx celler", () => officetekst("xlsx", zip({ "xl/worksheets/sheet1.xml": `<row>${"<c>".repeat(N)}</row>` })));
  raskt("xlsx verdier", () => officetekst("xlsx", zip({ "xl/worksheets/sheet1.xml": `<row><c>${"<v>".repeat(N)}</c></row>` })));
  raskt("tilTekst tagger", () => tilTekst("<a ".repeat(N)));
  raskt("tilTekst mellomrom", () => tilTekst(`x${"\r".repeat(N * 4)}x`));
  raskt("dokumenttekst", () => dokumenttekst(`x${" ".repeat(N * 4)}x${"<?xml ".repeat(N)}`));
});

test("vanlig XML leses som før", () => {
  assert.equal(tilTekst("<p>Første ledd</p><p>Andre  ledd</p>"), "Første ledd\n\nAndre ledd");
  assert.equal(tilTekst("a \r\n\t b\r c"), "a\nb\r c");
  assert.equal(dokumenttekst(`<?xml version="1.0"?>a \t \n\n  b   c\nd`), "a \t\nb   c\nd");
  const xlsx = zip({
    "xl/sharedStrings.xml": "<sst><si><t>Post</t></si><si><t>Mat og drikke</t></si></sst>",
    "xl/worksheets/sheet1.xml": `<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="2"/><c r="C1"><v>7500</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData>`,
  });
  assert.equal(officetekst("xlsx", xlsx), "--- sheet1 ---\nPost\t7500\nMat og drikke");
  assert.deepEqual(
    [...elementer("<a:p>x</a:p><a:p/><a:tbl><a:p>y</a:p></a:tbl><a:p attr='1'>z", ["a:p", "a:tbl"])].map((e) => [e.navn, e.indre, e.selvlukket]),
    [["a:p", "x", false], ["a:p", "", true], ["a:tbl", "<a:p>y</a:p>", false]],
  );
  assert.deepEqual(nesteTagg("tekst < 5 <a:t x='1'>", 0), { navn: "a:t", slutt: false, selvlukket: false, attr: " x='1'", fra: 10, til: 20 });
});

test("lesDokument leser Office-dokumenter i en egen tråd med tidsgrense, og serveren venter ikke", async () => {
  // Et gyldig, men stort dokument (rundt 9 MB XML, under taket i XML_GRENSER) som tar mer enn tidsgrensen å lese.
  const avsnitt = "<w:p><w:r><w:t>Et avsnitt med litt tekst.</w:t></w:r></w:p>";
  const stort = path.join(rot, "stort.docx");
  fs.writeFileSync(stort, zip({ "word/document.xml": `<w:document><w:body>${avsnitt.repeat(150_000)}</w:body></w:document>` }));
  const opprinnelig = OFFICEGRENSE.tidMs;
  OFFICEGRENSE.tidMs = 150;
  let storsteOpphold = 0;
  let forrige = performance.now();
  const maler = setInterval(() => {
    const naa = performance.now();
    storsteOpphold = Math.max(storsteOpphold, naa - forrige);
    forrige = naa;
  }, 5);
  try {
    const start = performance.now();
    await assert.rejects(lesDokument(stort), (e: Error) => e.message === officeTidsfeil(150));
    assert.ok(performance.now() - start < 3000, "stoppet ved tidsgrensen");
    assert.ok(storsteOpphold < 150, `denne tråden sto aldri stille lenge (${storsteOpphold.toFixed(0)} ms)`);
    // Det samme dokumentet leses ikke på nytt.
    const igjen = performance.now();
    await assert.rejects(lesDokument(stort), (e: Error) => e.message === officeTidsfeil(150));
    assert.ok(performance.now() - igjen < 100);
  } finally {
    clearInterval(maler);
    OFFICEGRENSE.tidMs = opprinnelig;
  }
  assert.equal(officeTidsfeil(30_000), "Det tok for lang tid å lese dokumentet (over 30 sekunder).");
  assert.equal(officeTidsfeil(150), "Det tok for lang tid å lese dokumentet (over 1 sekund).");
  // Feilene fra lesingen kommer fram som før, og et vanlig dokument leses.
  const tomt = path.join(rot, "tomt.docx");
  fs.writeFileSync(tomt, "ikke en zip");
  await assert.rejects(lesDokument(tomt), /ikke ut til å være et gyldig Office-dokument/);
  const lite = path.join(rot, "lite.docx");
  fs.writeFileSync(lite, zip({ "word/document.xml": `<w:document><w:body>${avsnitt}</w:body></w:document>` }));
  assert.equal(await lesDokument(lite), "Et avsnitt med litt tekst.");
});

test("ingen kode i serveren leser Office-XML i serverens egen tråd", () => {
  const src = path.join(import.meta.dirname, "..", "src");
  const filer = fs.readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  const tillatt = new Set(["filvisning/disposisjon.ts", "agent/dokumentarbeider.ts", "agent/dokumenter.ts"].map((f) => path.normalize(f)));
  for (const f of filer) {
    if (tillatt.has(path.normalize(f))) continue;
    const kilde = fs.readFileSync(path.join(src, f), "utf8");
    assert.ok(!/\b(lagDisposisjon|officetekst|docxTilTekst|pptxTilTekst|xlsxTilTekst)\(/.test(kilde), `${f} leser Office-XML direkte`);
  }
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("disposisjonen fra serveren: tidsgrensen gir 422, og andre kall svarer imens", async () => {
  const { startServer } = await import("../src/server.ts");
  const { oppdaterKonfig } = await import("../src/konfig.ts");
  oppdaterKonfig((k) => {
    k.arbeidsmappe = arbeid;
  });
  const boks = `<p:sp><p:txBody><a:p><a:r><a:t>Punkt</a:t></a:r></a:p></p:txBody></p:sp>`;
  fs.writeFileSync(
    path.join(arbeid, "foredrag.pptx"),
    zip({ "ppt/presentation.xml": "<p:presentation/>", "ppt/slides/slide1.xml": `<p:sld>${boks.repeat(130_000)}</p:sld>` }),
  );
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const opprinnelig = OFFICEGRENSE.tidMs;
  // En tidsgrense som alltid nås, uansett hvor rask maskinen er (lesingen i tråden tar mer enn 1 ms også på en rask Mac).
  OFFICEGRENSE.tidMs = 1;
  try {
    const kode = new URL(leiv.engangsadresse()).searchParams.get("kode")!;
    const r = await new Promise<http.IncomingMessage>((ok) => http.get(`${leiv.url}/?kode=${encodeURIComponent(kode)}`, { headers: { "sec-fetch-site": "none" } }, ok));
    r.resume();
    const nokkel = /#okt=([\w-]+)$/.exec(String(r.headers.location))![1]!;
    const kall = (sti: string, valg: RequestInit = {}) =>
      fetch(`${leiv.url}/api${sti}`, { ...valg, headers: { "content-type": "application/json", "x-leiv-token": nokkel } });
    const okt = (await (await kall("/okter", { method: "POST", body: JSON.stringify({ arbeidsmappe: arbeid }) })).json()) as { id: string };
    const disposisjon = kall(`/okter/${okt.id}/filer/disposisjon?sti=foredrag.pptx`);
    const start = performance.now();
    assert.equal((await kall("/tilgang")).status, 200);
    assert.ok(performance.now() - start < 150, "serveren svarte mens disposisjonen ble laget");
    const svar = await disposisjon;
    assert.equal(svar.status, 422);
    assert.deepEqual(await svar.json(), { feil: officeTidsfeil(1) });
  } finally {
    OFFICEGRENSE.tidMs = opprinnelig;
    await leiv.stopp();
  }
});

test("grensesnittet husker disposisjonen, også når serveren sier at filen ikke kan leses", async () => {
  const buffer = lagDisposisjonsbuffer<string>();
  let kall = 0;
  const feil = (status: number) => Object.assign(new Error("feil"), { status });
  // 422 (kan ikke leses, eller tok for lang tid): spørres bare én gang.
  for (let i = 0; i < 5; i++) assert.equal(await buffer("a", async () => (kall++, Promise.reject(feil(422)))), undefined);
  assert.equal(kall, 1);
  // Et vellykket svar huskes.
  for (let i = 0; i < 3; i++) assert.equal(await buffer("b", async () => (kall++, "disposisjon")), "disposisjon");
  assert.equal(kall, 2);
  // Nettverksfeil og andre feil glemmes, så neste visning prøver igjen.
  for (let i = 0; i < 2; i++) await buffer("c", async () => (kall++, Promise.reject(feil(500))));
  await buffer("d", async () => (kall++, Promise.reject(new TypeError("Failed to fetch"))));
  await buffer("d", async () => (kall++, Promise.reject(new TypeError("Failed to fetch"))));
  assert.equal(kall, 6);
});
