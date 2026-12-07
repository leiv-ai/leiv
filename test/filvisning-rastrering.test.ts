/**
 * Rastreringen: ekte bilder av sidene i brownsk_bevegelse.pdf med pdf.js og
 * @napi-rs/canvas i en egen prosess. 5 sider, 1280 px brede, ikke bare hvite, og æøå er bokstaver og ikke firkanter
 * (sammenlignet med et fast referansebilde av undertittelen, med toleranse). Tidsgrensen dreper barnet.
 * Hoppes over når @napi-rs/canvas ikke kan lastes på maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-rastrering-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_RASTRERING;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { rastrer, rastreringVirker, tidsgrense, telSider } = await import("../src/filvisning/rastrer.ts");
const { pikselmaal, pdfjsDatamappe } = await import("../src/filvisning/rastrer-barn.ts");
const { lagForhandsvisning, tilForhandsvisning, stoppForhandsvisninger } = await import("../src/filvisning/forhandsvis.ts");
const { apneTrygt, lagSigner } = await import("../src/filvisning/tilgang.ts");
after(() => stoppForhandsvisninger());

const FIKSTUR = path.join(import.meta.dirname, "fixtures", "filvisning");
const PDF = path.join(FIKSTUR, "brownsk_bevegelse.pdf");
const virker = await rastreringVirker();
const hopp = !virker && "@napi-rs/canvas kan ikke lastes her";

type Lerret = typeof import("@napi-rs/canvas");
const lerret = (): Lerret => createRequire(import.meta.url)("@napi-rs/canvas") as Lerret;

/** Gråtonene i et utsnitt av et PNG-bilde (0–255 per piksel). */
async function graatoner(fil: string, x: number, y: number, b: number, h: number): Promise<Float64Array> {
  const { loadImage, createCanvas } = lerret();
  const bilde = await loadImage(fs.readFileSync(fil));
  const c = createCanvas(b, h);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, b, h);
  ctx.drawImage(bilde, x, y, b, h, 0, 0, b, h);
  const data = ctx.getImageData(0, 0, b, h).data;
  const ut = new Float64Array(b * h);
  for (let i = 0; i < ut.length; i++) ut[i] = (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3;
  return ut;
}
const snitt = (a: Float64Array) => a.reduce((s, v) => s + v, 0) / a.length;
/** Snittavviket der minst ett av bildene har blekk (gråtone under 230). Like bilder gir 0, annen tekst gir mye. */
function avvik(a: Float64Array, b: Float64Array, bredde = 680, fraX = 0): number {
  let sum = 0;
  let antall = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % bredde < fraX) continue;
    if (a[i]! < 230 || b[i]! < 230) {
      sum += Math.abs(a[i]! - b[i]!);
      antall++;
    }
  }
  return antall ? sum / antall : 0;
}
const pngBredde = (fil: string) => fs.readFileSync(fil).readUInt32BE(16);

test("pikselmålene: 1280 px brede, og svært høye sider skaleres ned", () => {
  assert.deepEqual(pikselmaal(960, 540), [1280, 720]);
  assert.deepEqual(pikselmaal(595, 842), [1280, 1811]);
  assert.deepEqual(pikselmaal(100, 10_000), [51, 5120]);
  assert.equal(tidsgrense(0), 60_000);
  assert.equal(tidsgrense(5), 70_000);
  assert.equal(tidsgrense(100), 180_000);
});

test("mappene med tegnkart og standardskrifter får / til slutt, også med Windows-stier (pdf.js krever det)", () => {
  assert.equal(pdfjsDatamappe("/app/node_modules/pdfjs-dist", "cmaps", path.posix), "/app/node_modules/pdfjs-dist/cmaps/");
  assert.equal(pdfjsDatamappe("D:\\a\\leiv\\node_modules\\pdfjs-dist", "cmaps", path.win32), "D:/a/leiv/node_modules/pdfjs-dist/cmaps/");
  assert.equal(pdfjsDatamappe("C:\\Program Files\\Leiv\\resources\\app.asar.unpacked\\node_modules\\pdfjs-dist", "standard_fonts", path.win32), "C:/Program Files/Leiv/resources/app.asar.unpacked/node_modules/pdfjs-dist/standard_fonts/");
  // pdf.js leser filene med fs.readFile, som finner dem med / i stien.
  assert.ok(fs.existsSync(`${pdfjsDatamappe(path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "cmaps")}78-H.bcmap`));
});

test("i den pakkede appen leses tegnkart og standardskrifter fra app.asar.unpacked, ikke fra app.asar", () => {
  const winAsar = "C:\\Users\\ola\\AppData\\Local\\Programs\\Leiv\\resources\\app.asar\\node_modules\\pdfjs-dist";
  const sett: string[] = [];
  const finnes = (s: string) => (sett.push(s), true);
  assert.equal(pdfjsDatamappe(winAsar, "cmaps", path.win32, finnes), "C:/Users/ola/AppData/Local/Programs/Leiv/resources/app.asar.unpacked/node_modules/pdfjs-dist/cmaps/");
  assert.deepEqual(sett, ["C:\\Users\\ola\\AppData\\Local\\Programs\\Leiv\\resources\\app.asar.unpacked\\node_modules\\pdfjs-dist\\cmaps"]);
  const macAsar = "/Applications/Leiv.app/Contents/Resources/app.asar/node_modules/pdfjs-dist";
  assert.equal(pdfjsDatamappe(macAsar, "standard_fonts", path.posix, () => true), "/Applications/Leiv.app/Contents/Resources/app.asar.unpacked/node_modules/pdfjs-dist/standard_fonts/");
  // Uten en utpakket mappe (et eldre bygg) brukes mappen i app.asar.
  assert.equal(pdfjsDatamappe(winAsar, "cmaps", path.win32, () => false), "C:/Users/ola/AppData/Local/Programs/Leiv/resources/app.asar/node_modules/pdfjs-dist/cmaps/");
  // Utenfor app.asar spørres det ikke etter noen utpakket mappe.
  assert.equal(pdfjsDatamappe("/app/node_modules/pdfjs-dist", "cmaps", path.posix, () => assert.fail("ingen app.asar")), "/app/node_modules/pdfjs-dist/cmaps/");
  // Hele pdf.js som følger med serveren, inkludert datamappene, er utpakket.
  const bygger = fs.readFileSync(path.join(import.meta.dirname, "..", "electron-builder.yml"), "utf8");
  assert.match(bygger, /^\s+- "\*\*\/node_modules\/\*\*"$/m);
});

/** En liten PDF med en standardskrift som ikke er bygd inn (Helvetica) og japansk tekst med et ferdig tegnkart (90ms-RKSJ-H). */
function pdfMedStandardskrift(): Buffer {
  const strom = Buffer.concat([Buffer.from("BT /F1 24 Tf 20 120 Td (Hei fra Leiv) Tj ET BT /F2 24 Tf 20 60 Td ("), Buffer.from([0x82, 0xa0]), Buffer.from(") Tj ET")]);
  const objekter = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    Buffer.concat([Buffer.from(`<< /Length ${strom.length} >>\nstream\n`), strom, Buffer.from("\nendstream")]),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /MS-Mincho /Encoding /90ms-RKSJ-H /DescendantFonts [7 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MS-Mincho /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 8 0 R >>",
    "<< /Type /FontDescriptor /FontName /MS-Mincho /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>",
  ];
  const deler: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const lengde = () => deler.reduce((n, d) => n + d.length, 0);
  const posisjoner = objekter.map((o, i) => {
    const pos = lengde();
    deler.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from("\nendobj\n"));
    return pos;
  });
  const xref = lengde();
  deler.push(Buffer.from(`xref\n0 ${objekter.length + 1}\n0000000000 65535 f \n${posisjoner.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`));
  deler.push(Buffer.from(`trailer\n<< /Size ${objekter.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(deler);
}

/** Electron-binæren fra node_modules, eller null når den ikke er lastet ned. */
function electronBinar(): string | null {
  try {
    const sti = createRequire(import.meta.url)("electron") as unknown;
    return typeof sti === "string" && fs.existsSync(sti) ? sti : null;
  } catch {
    return null;
  }
}

test("pakket app: rastrer-barn i app.asar, kjørt av Electron som Node, leser tegnkart og standardskrifter fra app.asar.unpacked", { skip: hopp || (!electronBinar() && "Electron er ikke lastet ned") }, async () => {
  const krev = createRequire(import.meta.url);
  const pdfjs = path.dirname(krev.resolve("pdfjs-dist/package.json"));
  const ressurser = path.join(rot, "pakket", "resources");
  const kilde = path.join(rot, "pakket", "kilde");
  // Innholdet i app.asar: rastrer-barn og pdf.js uten datamappene. Datamappene ligger bare i app.asar.unpacked, slik at
  // rastreringen bare virker når de leses derfra.
  const { buildSync } = await import("esbuild");
  buildSync({ entryPoints: [path.join(import.meta.dirname, "..", "src", "filvisning", "rastrer-barn.ts")], outfile: path.join(kilde, "dist", "filvisning", "rastrer-barn.js"), format: "esm", platform: "node", logLevel: "silent" });
  fs.writeFileSync(path.join(kilde, "package.json"), JSON.stringify({ name: "leiv-pakket", type: "module" }));
  const pdfjsIAsar = path.join(kilde, "node_modules", "pdfjs-dist");
  fs.mkdirSync(path.join(pdfjsIAsar, "legacy", "build"), { recursive: true });
  fs.copyFileSync(path.join(pdfjs, "package.json"), path.join(pdfjsIAsar, "package.json"));
  for (const f of fs.readdirSync(path.join(pdfjs, "legacy", "build"))) if (f.endsWith(".mjs")) fs.copyFileSync(path.join(pdfjs, "legacy", "build", f), path.join(pdfjsIAsar, "legacy", "build", f));
  fs.mkdirSync(ressurser, { recursive: true });
  const { createPackage } = (await import(pathToFileURL(krev.resolve("@electron/asar", { paths: [path.dirname(krev.resolve("electron-builder/package.json"))] })).href)) as typeof import("@electron/asar");
  await createPackage(kilde, path.join(ressurser, "app.asar"));
  for (const m of ["cmaps", "standard_fonts"]) fs.cpSync(path.join(pdfjs, m), path.join(ressurser, "app.asar.unpacked", "node_modules", "pdfjs-dist", m), { recursive: true });
  fs.cpSync(path.join(import.meta.dirname, "..", "kjoretid"), path.join(ressurser, "app.asar.unpacked", "kjoretid"), { recursive: true });
  // Lerretet (N-API) finnes utenfor app.asar, som i app.asar.unpacked i appen.
  fs.mkdirSync(path.join(ressurser, "node_modules"));
  fs.symlinkSync(path.dirname(path.dirname(krev.resolve("@napi-rs/canvas/package.json"))), path.join(ressurser, "node_modules", "@napi-rs"), "junction");
  const pdf = path.join(rot, "pakket", "standard.pdf");
  fs.writeFileSync(pdf, pdfMedStandardskrift());
  fs.symlinkSync(path.dirname(path.dirname(krev.resolve("@napi-rs/canvas/package.json"))), path.join(ressurser, "app.asar.unpacked", "node_modules", "@napi-rs"), "junction");
  const barn = path.join(ressurser, "app.asar.unpacked", "dist", "filvisning", "rastrer-barn.js");
  fs.mkdirSync(path.dirname(barn), { recursive: true });
  fs.copyFileSync(path.join(kilde, "dist", "filvisning", "rastrer-barn.js"), barn);
  fs.copyFileSync(path.join(kilde, "package.json"), path.join(ressurser, "app.asar.unpacked", "package.json"));
  fs.cpSync(pdfjsIAsar, path.join(ressurser, "app.asar.unpacked", "node_modules", "pdfjs-dist"), { recursive: true });
  const kjor = (args: string[]) =>
    new Promise<{ kode: number | null; ut: string }>((ok) => {
      const p = spawn(electronBinar()!, [barn, ...args], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
      let ut = "";
      p.stdout.on("data", (d) => (ut += d));
      p.stderr.on("data", (d) => (ut += d));
      p.on("close", (kode) => ok({ kode, ut }));
    });
  const tekst = await kjor(["--tekst", pdf]);
  assert.equal(tekst.kode, 0, tekst.ut);
  assert.match(tekst.ut, /Hei fra Leiv/);
  assert.match(tekst.ut, /あ/, "tegnkartet 90ms-RKSJ-H er lest");
  const ut = path.join(rot, "pakket", "ut");
  fs.mkdirSync(ut);
  const bilde = await kjor([pdf, ut, "1"]);
  assert.equal(bilde.kode, 0, bilde.ut);
  assert.match(bilde.ut, /"type":"side","nr":1/);
  assert.equal(pngBredde(path.join(ut, "s1.png")), 1280);
  fs.rmSync(path.join(rot, "pakket"), { recursive: true, force: true });
});

test("antallet sider kan telles uten pdf.js", () => {
  assert.equal(telSider(PDF), 5);
});

test("ekte rastrering: 5 sider, 1280 px, ikke hvite, og æøå er bokstaver", { skip: hopp }, async () => {
  const ut = path.join(rot, "ras");
  fs.mkdirSync(ut);
  const sett: number[] = [];
  let antall = 0;
  const r = await rastrer(PDF, ut, [1, 2, 3, 4, 5], { side: (n) => sett.push(n), info: (a) => (antall = a) });
  assert.equal(r.sider, 5);
  assert.equal(antall, 5);
  assert.deepEqual(sett, [1, 2, 3, 4, 5]);
  assert.deepEqual(r.maal, Array(5).fill({ bredde: 1280, hoyde: 720 }));
  for (let n = 1; n <= 5; n++) {
    assert.equal(pngBredde(path.join(ut, `s${n}.png`)), 1280, `s${n}.png`);
    assert.equal(pngBredde(path.join(ut, `m${n}.png`)), 240, `m${n}.png`);
    const hele = await graatoner(path.join(ut, `s${n}.png`), 0, 0, 1280, 720);
    assert.ok(snitt(hele) < 254.5, `side ${n} er ikke bare hvit (snitt ${snitt(hele).toFixed(2)})`);
    assert.ok(snitt(hele) > 100, `side ${n} har hvit bakgrunn`);
  }
  assert.deepEqual(fs.readdirSync(ut).filter((n) => n.endsWith(".tmp")), [], "ingen halvskrevne filer");

  // Undertittelen «Simulering, drift og fordeling – æ, ø, å» mot referansebildet.
  const ref = await graatoner(path.join(FIKSTUR, "referanse-undertittel.png"), 0, 0, 680, 60);
  const ny = await graatoner(path.join(ut, "s1.png"), 140, 415, 680, 60);
  const forskjell = avvik(ny, ref);
  assert.ok(forskjell < 8, `undertittelen avviker fra referansen (${forskjell.toFixed(2)})`);
  // «æ, ø, å» står til høyre (fra x = 540). Firkanter der gir et avvik på over 20.
  const aeoa = avvik(ny, ref, 680, 540);
  assert.ok(aeoa < 8, `æ, ø og å avviker fra referansen (${aeoa.toFixed(2)})`);
  // Kontroll av målet: firkanter over æøå, samme utsnitt fra side 2 og et hvitt felt avviker mye.
  const firkanter = Float64Array.from(ref);
  for (let y = 15; y < 45; y++) {
    for (let x = 540; x < 680; x++) if ((x - 540) % 45 < 30) firkanter[y * 680 + x] = x % 45 < 3 || x % 45 > 27 || y < 18 || y > 42 ? 120 : 255;
  }
  assert.ok(avvik(firkanter, ref, 680, 540) > 20);
  assert.ok(avvik(await graatoner(path.join(ut, "s2.png"), 140, 415, 680, 60), ref) > 50);
  assert.ok(avvik(new Float64Array(ref.length).fill(255), ref) > 50);
});

test("bare info: antall sider og mål uten bilder", { skip: hopp }, async () => {
  const ut = path.join(rot, "info");
  fs.mkdirSync(ut);
  const r = await rastrer(PDF, ut, []);
  assert.equal(r.sider, 5);
  assert.deepEqual(fs.readdirSync(ut), []);
});

test("tidsgrensen dreper barnet", { skip: hopp }, async () => {
  const ut = path.join(rot, "tid");
  fs.mkdirSync(ut);
  const start = Date.now();
  await assert.rejects(rastrer(PDF, ut, [1, 2, 3, 4, 5], { tidsgrenseMs: 50 }), /Det tok for lang tid/);
  assert.ok(Date.now() - start < 3000);
});

test("en PDF pdf.js ikke kan lese, gir en feil", { skip: hopp }, async () => {
  const fil = path.join(rot, "odelagt.pdf");
  fs.writeFileSync(fil, "%PDF-1.4\nikke mer");
  await assert.rejects(rastrer(fil, rot, [1]));
});

test("forhåndsvisning av en PDF: fremdrift, bilder i hurtigbufferen og signerte adresser", { skip: hopp }, async () => {
  const arbeid = path.join(rot, "arbeid");
  fs.mkdirSync(arbeid);
  fs.copyFileSync(PDF, path.join(arbeid, "brownsk.pdf"));
  const fremdrift: string[] = [];
  const r = await lagForhandsvisning(apneTrygt(arbeid, "brownsk.pdf"), "brownsk.pdf", [1, 2, 3], (f, av) => fremdrift.push(`${f}/${av}`));
  assert.equal(r.kilde, "pdf");
  assert.equal(r.sider, 5);
  assert.deepEqual([...r.laget].sort(), [1, 2, 3]);
  assert.deepEqual(fremdrift, ["0/3", "1/3", "2/3", "3/3"]);
  // Flere sider senere: bare de som mangler, lages.
  const fremdrift2: string[] = [];
  const r2 = await lagForhandsvisning(apneTrygt(arbeid, "brownsk.pdf"), "brownsk.pdf", "alle", (f, av) => fremdrift2.push(`${f}/${av}`));
  assert.equal(r2.nokkel, r.nokkel);
  assert.deepEqual([...r2.laget].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(fremdrift2, ["0/2", "1/2", "2/2"]);
  const fv = tilForhandsvisning({ ...r, laget: new Set([1, 2, 3]) }, "brownsk.pdf", { oktId: "okt-1", signer: lagSigner(), k: "utv" });
  assert.equal(fv.kilde, "pdf");
  assert.equal(fv.sider, 5);
  assert.equal(fv.pdf, undefined, "kilden er PDF-en selv (Filinfo.url)");
  assert.equal(fv.bilder.length, 5);
  assert.deepEqual(fv.bilder.slice(3), [null, null]);
  assert.equal(fv.bilder[0]!.bredde, 1280);
  assert.equal(fv.miniatyrer[0]!.bredde, 240);
  assert.equal(fv.miniatyrer[0]!.hoyde, 135);
  assert.match(fv.bilder[0]!.url, /^\/api\/fil\/[\w-]+\.[\w-]+\/brownsk-1\.png$/);
});
