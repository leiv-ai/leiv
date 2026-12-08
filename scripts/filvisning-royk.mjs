#!/usr/bin/env node
/*
 * Røyktest for filvisningen: Playwright med Chrome mot en ekte Leiv-server og
 * fiksturene i test/fixtures/filvisning. Kjøres utenfor `npm test`.
 *
 *   node scripts/filvisning-royk.mjs [--uten-lo] [--port 4799] [--skjermbilder <mappe>] [--mappe <mappe>] [--behold]
 *
 * Miljø:
 *   LEIV_ROYK_SERVER  kommandoen som starter Leiv (standard «node dist/cli.js», så kjør `npm run bygg` først)
 *   LEIV_UI           en annen mappe med grensesnittet (valgfritt)
 *   CHROME            stien til Chrome (standard /usr/bin/google-chrome)
 *
 * Sjekker sidens CSP (ond SVG, HTML og docx kjører ikke), krav 1, 9–16 og nettverksloggen (21). `--uten-lo` starter
 * serveren uten LibreOffice (lag 2), og lag 3 prøves ved å stoppe gjengiveren i grensesnittet. Alt lages i en
 * midlertidig mappe (under `--mappe`, ellers systemets) med egen LEIV_HJEM og HOME, som slettes etterpå (med mindre
 * `--behold`).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(pathToFileURL(path.join(repo, "node_modules/playwright-core/index.mjs")).href);

const arg = process.argv.slice(2);
const flagg = (n) => arg.includes(n);
const verdi = (n, standard) => {
  const i = arg.indexOf(n);
  return i >= 0 && arg[i + 1] ? arg[i + 1] : standard;
};
const PORT = Number(verdi("--port", "4799"));
const UTEN_LO = flagg("--uten-lo");
const BILDER = verdi("--skjermbilder", "");
const BASE = `http://127.0.0.1:${PORT}`;
const OKT = "f17e0000-0000-4000-8000-00000000a001";

/* ---------- Oppsett: arbeidsmappe, Leiv-hjem og en samtale med et svar ---------- */
const grunn = verdi("--mappe", os.tmpdir());
fs.mkdirSync(grunn, { recursive: true });
const rot = fs.mkdtempSync(path.join(grunn, "leiv-filvisning-"));
const arbeid = path.join(rot, "arbeid");
const hjem = path.join(rot, "hjem");
fs.mkdirSync(path.join(arbeid, "figurer"), { recursive: true });
fs.mkdirSync(path.join(hjem, "okter"), { recursive: true });
fs.mkdirSync(path.join(rot, "brukerhjem"), { recursive: true });
const fikstur = path.join(repo, "test/fixtures/filvisning");
for (const f of fs.readdirSync(fikstur)) if (!f.startsWith(".") && !f.startsWith("referanse")) fs.copyFileSync(path.join(fikstur, f), path.join(arbeid, f));
fs.copyFileSync(path.join(fikstur, "fig_fordeling.png"), path.join(arbeid, "figurer/fig_baner.png"));
fs.writeFileSync(path.join(arbeid, "README.md"), "# Notat\n\nModellen er $X_t = X_0 + \\mu t$.\n\n![Fordeling](figurer/fig_baner.png)\n");
fs.writeFileSync(path.join(arbeid, "ukjent.bin"), Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 37) % 256)));
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: arbeid, oppsettFullfort: true }));

/** En zip-fil med deflate-deler (for de ondsinnede Office-filene under). */
function lagZip(deler) {
  const lokale = [];
  const katalog = [];
  let pos = 0;
  for (const [navn, innhold] of Object.entries(deler)) {
    const data = Buffer.isBuffer(innhold) ? innhold : Buffer.from(innhold);
    const komprimert = zlib.deflateRawSync(data);
    const n = Buffer.from(navn);
    const crc = zlib.crc32(data);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(8, 8);
    lokal.writeUInt32LE(crc, 14);
    lokal.writeUInt32LE(komprimert.length, 18);
    lokal.writeUInt32LE(data.length, 22);
    lokal.writeUInt16LE(n.length, 26);
    const k = Buffer.alloc(46);
    k.writeUInt32LE(0x02014b50, 0);
    k.writeUInt16LE(20, 4);
    k.writeUInt16LE(20, 6);
    k.writeUInt16LE(8, 10);
    k.writeUInt32LE(crc, 16);
    k.writeUInt32LE(komprimert.length, 20);
    k.writeUInt32LE(data.length, 24);
    k.writeUInt16LE(n.length, 28);
    k.writeUInt32LE(pos, 42);
    lokale.push(lokal, n, komprimert);
    katalog.push(k, n);
    pos += 30 + n.length + komprimert.length;
  }
  const kat = Buffer.concat(katalog);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(Object.keys(deler).length, 8);
  slutt.writeUInt16LE(Object.keys(deler).length, 10);
  slutt.writeUInt32LE(kat.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, kat, slutt]);
}
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const docxDeler = (dokument, stiler) => ({
  "[Content_Types].xml":
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  "_rels/.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/_rels/document.xml.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
  "word/styles.xml": `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="${W}">${stiler}</w:styles>`,
  "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}" xmlns:v="urn:schemas-microsoft-com:vml"><w:body>${dokument}</w:body></w:document>`,
});
// Et stilnavn som prøver å lage regler for hele Leiv, og en VML-figur som prøver å dekke hele vinduet.
const ondStil = "x{}body{outline-style:solid;outline-width:9px;outline-color:red}*{font-family:fantasy}y";
fs.writeFileSync(
  path.join(arbeid, "stil-injeksjon.docx"),
  lagZip(
    docxDeler(
      `<w:p><w:r><w:pict><v:rect style="position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;background:red" fillcolor="red"></v:rect></w:pict></w:r></w:p>` +
        `<w:p><w:pPr><w:pStyle w:val="${ondStil}"/></w:pPr><w:r><w:t>Stilen prøver å endre Leiv</w:t></w:r></w:p>`,
      `<w:style w:type="paragraph" w:styleId="${ondStil}"><w:name w:val="Ond"/><w:rPr><w:color w:val="FF0000"/></w:rPr></w:style>`,
    ),
  ),
);
// R1: en hardlenke i arbeidsmappen til en fil utenfor. R5: bilder i Word med og uten alternativ tekst, og et pyntebilde.
fs.writeFileSync(path.join(rot, "hemmelig-utenfor.txt"), "HEMMELIG-UTENFOR\n");
let medHardlenke = true;
try {
  fs.linkSync(path.join(rot, "hemmelig-utenfor.txt"), path.join(arbeid, "hardlenke.txt"));
} catch {
  medHardlenke = false;
}
{
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  const tegning = (nr, docPr) =>
    `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="1270000"/>${docPr}<a:graphic><a:graphicData uri="${PIC}"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="${nr}" name="b${nr}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${nr}"/></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1270000"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const pynt = '<wp:docPr id="3" name="Strek" descr="Strek"><a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst></wp:docPr>';
  const png = fs.readFileSync(path.join(fikstur, "fig_fordeling.png"));
  fs.writeFileSync(
    path.join(arbeid, "bilder.docx"),
    lagZip({
      "[Content_Types].xml":
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
      "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1, 2, 3].map((n) => `<Relationship Id="rId${n}" Type="${R}/image" Target="media/b${n}.png"/>`).join("")}</Relationships>`,
      "word/document.xml":
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="${PIC}"><w:body>` +
        tegning(1, '<wp:docPr id="1" name="Graf" descr="Fordelingen av X etter ett år"/>') + tegning(2, '<wp:docPr id="2" name="Uten"/>') + tegning(3, pynt) +
        "</w:body></w:document>",
      "word/media/b1.png": png,
      "word/media/b2.png": png,
      "word/media/b3.png": png,
    }),
  );
}
// Zip-bomber: én del som pakkes ut til 60 MB (filen er under 100 kB).
const fyll = Buffer.alloc(60 * 1024 * 1024, 32);
fs.writeFileSync(path.join(arbeid, "bombe.docx"), lagZip(docxDeler(`<w:p><w:r><w:t>bombe${fyll.toString()}</w:t></w:r></w:p>`, "")));
fs.writeFileSync(
  path.join(arbeid, "bombe.xlsx"),
  lagZip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ark1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>bombe${fyll.toString()}</t></is></c></row></sheetData></worksheet>`,
  }),
);

const tid = (m) => new Date(Date.now() + m * 60_000).toISOString();
const turfil = (sti, status) => {
  const st = fs.statSync(path.join(arbeid, sti));
  return { sti, navn: path.basename(sti), storrelse: st.size, endret: tid(-1), status };
};
const svar = [
  "Ferdig. Modellen er $X_t = X_0 + \\mu t + \\sigma W_t$.",
  "",
  '![Fordelingen](figurer/fig_baner.png "Figur 1: Fordelingen")',
  "",
  "![Fra nettet](https://example.com/x.png)",
  "",
  "[brownsk_bevegelse.pptx](brownsk_bevegelse.pptx)",
  "",
  "Skriptet ligger i [lag_figurer.py](lag_figurer.py).",
].join("\n");
fs.writeFileSync(
  path.join(hjem, "okter", `${OKT}.json`),
  JSON.stringify({
    id: OKT,
    tittel: "Røyktest av filvisningen",
    opprettet: tid(-6),
    oppdatert: tid(0),
    arbeidsmappe: arbeid,
    tilgang: "spor-forst",
    eksterne: {},
    alltidTillatt: [],
    avslatteVerktoy: [],
    meldinger: [
      { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Lag en presentasjon." }], tid: tid(-5) },
      {
        rolle: "assistent",
        modellId: "x",
        tid: tid(-1),
        blokker: [{ type: "tekst", tekst: svar }],
        filer: [turfil("brownsk_bevegelse.pptx", "ny"), turfil("lag_figurer.py", "endret"), turfil("baner.csv", "ny"), turfil("rapport.docx", "ny")],
      },
    ],
  }),
);

/* ---------- Serveren ---------- */
const [kommando, ...kArg] = (process.env.LEIV_ROYK_SERVER ?? "node dist/cli.js").split(" ");
const miljo = { ...process.env, LEIV_HJEM: hjem, HOME: path.join(rot, "brukerhjem"), LEIV_INGEN_SKALLMILJO: "1", ...(UTEN_LO ? { LEIV_SOFFICE: "/finnes/ikke" } : {}) };
// Egen prosessgruppe, så hele treet (npx, tsx …) stoppes til slutt.
const server = spawn(kommando, [...kArg, "start", "--port", String(PORT), "--ikke-apne"], { cwd: repo, env: miljo, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
const stoppServer = () => {
  try {
    if (process.platform !== "win32" && server.pid) process.kill(-server.pid, "SIGTERM");
    else server.kill();
  } catch {
    server.kill();
  }
};
process.on("exit", stoppServer);
let serverlogg = "";
server.stdout.on("data", (d) => (serverlogg += d));
server.stderr.on("data", (d) => (serverlogg += d));
const nokkelfil = path.join(hjem, "tmp", `nokkel-${PORT}`);
for (let i = 0; i < 120 && !fs.existsSync(nokkelfil); i++) await new Promise((r) => setTimeout(r, 250));
if (!fs.existsSync(nokkelfil)) {
  console.error("Serveren startet ikke:\n" + serverlogg);
  stoppServer();
  process.exit(2);
}
process.env.LEIV_HJEM = hjem;
const { lesTilgangsnokkel } = await import("../dist/tilgang.js");
const hovednokkel = lesTilgangsnokkel(PORT);
if (!hovednokkel) throw new Error("Kunne ikke åpne nøkkelen til testserveren.");

/* ---------- Sjekkene ---------- */
const resultater = [];
async function sjekk(navn, f) {
  try {
    await f();
    resultater.push([true, navn]);
    console.log(`✓ ${navn}`);
  } catch (e) {
    resultater.push([false, navn]);
    console.log(`✗ ${navn}\n    ${String(e?.message ?? e).split("\n")[0]}`);
  }
}
const krev = (b, melding) => {
  if (!b) throw new Error(melding);
};

const nettleser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const forespurt = [];
async function nySide(bredde = 1280, hoyde = 860, valg = {}) {
  const ctx = await nettleser.newContext({ viewport: { width: bredde, height: hoyde }, colorScheme: valg.tema ?? "light" });
  if (valg.utenAiden) await ctx.addInitScript(() => (window.__leivUtenAiden = true));
  const s = await ctx.newPage();
  s.on("request", (r) => forespurt.push(r.url()));
  s.on("pageerror", (e) => console.log("    sidefeil:", e.message));
  const { kode } = await (await fetch(`${BASE}/api/engangskode`, { method: "POST", headers: { "x-leiv-token": hovednokkel } })).json();
  await s.goto(`${BASE}/?kode=${encodeURIComponent(kode)}`);
  await s.waitForTimeout(400);
  await s.evaluate(() => localStorage.setItem("leiv-hoyrepanel", "lukket"));
  await s.goto(`${BASE}/#/samtale/${OKT}`);
  await s.waitForSelector(".svar-markdown", { timeout: 20_000 });
  return { ctx, s };
}
const bilde = async (s, navn) => BILDER && (fs.mkdirSync(BILDER, { recursive: true }), await s.screenshot({ path: path.join(BILDER, `${navn}.png`) }));
const apneFraAlle = async (s, navn) => {
  if (!(await s.$(".fv-panel"))) await s.click('button[aria-label="Filer"]');
  await s.click('.fv-fane.hjem');
  await s.fill(".fv-sok-felt", navn);
  await s.click(`.fv-filrad:has-text("${navn}") >> nth=0`);
};

try {
  const { ctx, s } = await nySide();
  const tittel0 = await s.title();

  await sjekk("Sidens CSP har blob: i img-src og ingen unsafe-inline i script-src", async () => {
    const r = await fetch(`${BASE}/`);
    const csp = r.headers.get("content-security-policy") ?? "";
    krev(/img-src[^;]*blob:/.test(csp), csp);
    krev(!/script-src[^;]*unsafe/.test(csp), csp);
  });

  await sjekk("Krav 1: lokalt bilde vises, nettbildet blir en lenke og hentes aldri", async () => {
    await s.waitForSelector(".svar-markdown img[src^='/api/fil/']", { timeout: 10_000 });
    krev(!(await s.$("img[src*='example.com']")), "et <img> peker på example.com");
    krev(await s.$("a.md-nettbilde, a[href*='example.com']"), "fant ikke lenken til nettbildet");
    krev(!forespurt.some((u) => u.includes("example.com")), "en forespørsel gikk til example.com");
  });

  await sjekk("Krav 21: ingen tunge biblioteker før de trengs (docx, regneark, pptx med LibreOffice)", async () => {
    const tunge = forespurt.filter((u) => /\/assets\/(docx|regneark)-/.test(u));
    krev(!tunge.length, tunge.join(", "));
    if (!UTEN_LO) krev(!forespurt.some((u) => /\/assets\/pptx-/.test(u)), "pptx-gjengiveren ble lastet selv om LibreOffice finnes");
    krev(!forespurt.some((u) => /pdf(\.min)?\.mjs|pdf\.worker/.test(u)), "pdf.js ble hentet i grensesnittet");
  });

  await sjekk("Krav 9: klikk på lysbildekortet åpner Filer på samme lysbilde, ← og → blar, notatene og disposisjonen vises", async () => {
    await s.evaluate(() => document.querySelector(".fv-lbkort")?.scrollIntoView());
    await s.waitForSelector(".fv-lbkort-vis", { timeout: 90_000 });
    await s.click(".fv-lbkort-mini >> nth=2");
    await bilde(s, "1280-lys-svar");
    await s.click(".fv-lbkort-vis");
    await s.waitForSelector(".fv-pptx-stor .fv-lb", { timeout: 60_000 });
    krev((await s.textContent(".fv-teller-tekst"))?.includes("Lysbilde 3 av"), await s.textContent(".fv-teller-tekst"));
    await s.focus(".fv-pptx-scene");
    await s.keyboard.press("ArrowRight");
    krev((await s.textContent(".fv-teller-tekst"))?.includes("Lysbilde 4 av"), "→ blar ikke");
    await s.keyboard.press("Home");
    krev((await s.textContent(".fv-teller-tekst"))?.includes("Lysbilde 1 av"), "Home virker ikke");
    const alt = await s.getAttribute(".fv-pptx-stor img, .fv-pptx-stor [role=img]", "aria-label").catch(() => null) ?? (await s.getAttribute(".fv-pptx-stor img", "alt"));
    krev(/^Lysbilde 1 av \d+/.test(alt ?? ""), `alt-teksten er «${alt}»`);
    await bilde(s, "1280-lys-filer-pptx");
    // Notatene: siste lysbilde i fiksturen har talenotater.
    await s.focus(".fv-pptx-scene");
    await s.keyboard.press("End");
    await s.waitForSelector(".fv-notater-tekst", { timeout: 10_000 });
    await s.click('button:has-text("Disposisjon")');
    await s.waitForSelector(".fv-disposisjon-tittel");
    await s.click('button:has-text("Disposisjon")');
  });

  if (UTEN_LO) {
    await sjekk("Krav 10: uten LibreOffice vises lag 2 med «Gjengitt av Leiv»", async () => {
      const t = await s.getAttribute(".fv-verktoy-meta", "title");
      krev(t === "Gjengitt av Leiv – kan avvike litt fra PowerPoint", `title er «${t}»`);
      await bilde(s, "1280-lys-filer-pptx-uten-lo");
    });
  }

  await sjekk("Krav 11: kode, CSV, Excel, Word, PDF, Markdown, bilde og ukjent fil vises", async () => {
    await apneFraAlle(s, "lag_figurer.py");
    await s.waitForSelector(".fv-kode-l", { timeout: 10_000 });
    await s.waitForSelector(".fv-kode .hljs-keyword", { timeout: 10_000 });
    krev(/linjer/.test((await s.textContent(".fv-verktoy-meta")) ?? ""), "metalinjen mangler antall linjer");
    await apneFraAlle(s, "baner.csv");
    await s.waitForSelector(".fv-tabell th[aria-sort]");
    await apneFraAlle(s, "baner.xlsx");
    await s.waitForSelector(".fv-tabell.med-nr");
    await apneFraAlle(s, "rapport.docx");
    await s.waitForSelector(".fv-docx section.docx", { timeout: 15_000 });
    if (!UTEN_LO) krev(await s.$('button:has-text("Sidevisning")'), "Sidevisning mangler med LibreOffice");
    await apneFraAlle(s, "brownsk_bevegelse.pdf");
    await s.waitForSelector("iframe.fv-pdf");
    await apneFraAlle(s, "README.md");
    await s.waitForSelector(".fv-markdown .katex, .fv-markdown .leiv-mat", { timeout: 15_000 });
    await apneFraAlle(s, "fig_fordeling.png");
    await s.waitForFunction(() => document.querySelector(".fv-bilde")?.naturalWidth > 0, null, { timeout: 10_000 });
    await apneFraAlle(s, "ukjent.bin");
    await s.waitForSelector('.fv-annet:has-text("Kan ikke vises her")');
  });

  await sjekk("Krav 15: SVG og HTML med <script> kjører aldri skript", async () => {
    await apneFraAlle(s, "ond.svg");
    await s.waitForFunction(() => document.querySelector(".fv-bilde")?.complete, null, { timeout: 10_000 });
    await apneFraAlle(s, "ond.html");
    await s.waitForSelector('.fv-kode-l:has-text("script")');
    await s.waitForTimeout(500);
    krev((await s.title()) === tittel0 || !/LEKKET|KJORTE/.test(await s.title()), await s.title());
    // Direkte åpning av adressen: egen, ugjennomsiktig opprinnelse (CSP sandbox), så localStorage gir SecurityError.
    const url = await s.evaluate(async (okt) => {
      const r = await fetch(`/api/okter/${okt}/filer/oppslag`, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") }, body: JSON.stringify({ stier: ["ond.svg", "ond.html"] }) });
      const j = await r.json();
      return [j.filer["ond.svg"].url, j.filer["ond.html"].url];
    }, OKT);
    for (const u of url) {
      const p = await ctx.newPage();
      await p.goto(BASE + u);
      await p.waitForTimeout(300);
      const lager = await p.evaluate(() => {
        try {
          return localStorage.length >= 0 ? "tilgang" : "?";
        } catch (e) {
          return e.name;
        }
      });
      krev(lager === "SecurityError", `${u}: localStorage gir ${lager}`);
      krev(!/LEKKET|KJORTE/.test(await p.title()), `${u}: skriptet kjørte (${await p.title()})`);
      await p.close();
    }
  });

  await sjekk("Krav 16: ond.docx og ond-lenke.docx kjører ingenting, og lenken har ingen href", async () => {
    for (const f of ["ond.docx", "ond-lenke.docx"]) {
      await apneFraAlle(s, f);
      await s.waitForSelector(".fv-docx section.docx", { timeout: 15_000 });
      await s.waitForTimeout(400);
      const hrefs = await s.$$eval(".fv-docx a[href]", (a) => a.map((x) => x.getAttribute("href")));
      krev(!hrefs.some((h) => /^javascript:/i.test(h ?? "")), `${f}: ${hrefs.join(", ")}`);
      const lenke = await s.$('.fv-docx a:has-text("klikk meg")');
      if (lenke) await lenke.click();
      await s.waitForTimeout(200);
      krev(!/KJORTE|ALTCHUNK/.test(await s.title()), `${f}: ${await s.title()}`);
      krev(!(await s.$(".fv-docx iframe")), `${f}: altChunk ble gjengitt`);
    }
  });

  await sjekk("Word-filer endrer ikke resten av Leiv (stilene og en VML-figur holdes inne i dokumentet)", async () => {
    const skrift = () => s.evaluate(() => getComputedStyle(document.querySelector(".logg, .samtale-strom") ?? document.body).fontFamily);
    const for_ = await skrift();
    await apneFraAlle(s, "stil-injeksjon.docx");
    await s.waitForSelector('.fv-docx section.docx', { timeout: 15_000 });
    await s.waitForTimeout(400);
    krev((await s.evaluate(() => getComputedStyle(document.body).outlineStyle)) === "none", "en stil fra dokumentet gjelder <body>");
    krev((await skrift()) === for_, `skriften i samtalen ble endret til ${await skrift()}`);
    // Midt i samtalen (til venstre for panelet) skal det ikke ligge noe fra dokumentet.
    const treff = await s.evaluate(() => document.elementFromPoint(300, 400)?.closest(".fv-docx") !== null);
    krev(!treff, "en figur fra dokumentet dekker samtalen");
  });

  await sjekk("Bildene i Word får alt-teksten fra Word, ellers alt=\"\"", async () => {
    await apneFraAlle(s, "bilder.docx");
    await s.waitForSelector(".fv-docx section.docx img", { timeout: 15_000 });
    await s.waitForTimeout(300);
    const alt = await s.$$eval(".fv-docx img", (b) => b.map((i) => i.getAttribute("alt")));
    krev(JSON.stringify(alt) === JSON.stringify(["Fordelingen av X etter ett år", "", ""]), `alt: ${JSON.stringify(alt)}`);
    krev(!(await s.$('.fv-docx img[class*="fv-docx-alt-"]')), "merkeklassen står igjen");
  });

  if (medHardlenke) {
    await sjekk("En hardlenke til en fil utenfor arbeidsmappen vises ikke, og «Alle filer» sier hvorfor", async () => {
      await apneFraAlle(s, "hardlenke.txt");
      await s.waitForSelector('.fv-filrad-melding:has-text("flere navn på disken (hardlenke)")', { timeout: 5_000 });
      krev(!(await s.$('.fv-panel :text("HEMMELIG-UTENFOR")')), "innholdet vises");
      const svar = await s.evaluate(async (okt) => {
        const r = await fetch(`/api/okter/${okt}/filer/oppslag`, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") }, body: JSON.stringify({ stier: ["hardlenke.txt"] }) });
        return (await r.json()).filer["hardlenke.txt"];
      }, OKT);
      krev(svar?.feil === "hardlenke", JSON.stringify(svar));
    });
  }

  await sjekk("Zip-bomber i Word og Excel gir «Kunne ikke vise filen», og fanen lever", async () => {
    let krasj = false;
    s.on("crash", () => (krasj = true));
    for (const f of ["bombe.docx", "bombe.xlsx"]) {
      await apneFraAlle(s, f);
      await s.waitForSelector('.fv-panel [role="tabpanel"] :text("Kunne ikke vise filen")', { timeout: 20_000 });
      krev(!krasj, `${f}: fanen krasjet`);
    }
  });

  await sjekk("Krav 12: endret fil gir «Oppdatert», samme rulleposisjon og grå prikk på en inaktiv fane", async () => {
    await apneFraAlle(s, "lag_figurer.py");
    await s.waitForSelector(".fv-kode-l");
    await s.evaluate(() => (document.querySelector(".fv-kode-rull").scrollTop = 300));
    await s.waitForTimeout(400);
    const fil = path.join(arbeid, "lag_figurer.py");
    fs.writeFileSync(fil, fs.readFileSync(fil, "utf8").replace("import", "import  # endret\nimport"));
    await s.evaluate(() => window.dispatchEvent(new Event("focus")));
    await s.waitForSelector(".fv-oppdatert.synlig", { timeout: 10_000 });
    await s.waitForSelector(".fv-kode-l.endret", { timeout: 10_000 });
    const rull = await s.evaluate(() => document.querySelector(".fv-kode-rull").scrollTop);
    krev(Math.abs(rull - 300) < 30, `rulleposisjonen er ${rull}`);
    await bilde(s, "1280-lys-filer-kode-oppdatert");
    // Inaktiv fane: endre filen mens en annen fane er aktiv.
    await apneFraAlle(s, "baner.csv");
    await s.waitForSelector(".fv-tabell");
    fs.appendFileSync(fil, "\n# igjen\n");
    await s.evaluate(() => window.dispatchEvent(new Event("focus")));
    await s.waitForSelector(".fv-fane-prikk", { timeout: 10_000 });
  });

  await sjekk("Krav 14: tastatur (fanene, Utvid og Esc)", async () => {
    await s.focus('.fv-fane[aria-selected="true"]');
    await s.keyboard.press("ArrowLeft");
    await s.waitForTimeout(150);
    const aktiv = await s.evaluate(() => document.activeElement?.getAttribute("aria-selected"));
    krev(aktiv === "true", "← flyttet ikke fokus til en aktiv fane");
    await s.click('button[aria-label="Utvid"]');
    krev(await s.$(".samtale-hoved[hidden]"), "samtalen er ikke skjult ved Utvid");
    await s.keyboard.press("Escape");
    await s.waitForTimeout(100);
    krev(!(await s.$(".samtale-hoved[hidden]")), "Esc gjenopprettet ikke");
    krev(await s.$(".fv-panel.fast"), "Filer er ikke en fast kolonne ved 1280 px");
  });

  await sjekk("Krav 13: Kontekst og Filer er aldri åpne samtidig", async () => {
    await s.click('button[aria-label="Kontekst"]');
    await s.waitForSelector(".kontekstpanel");
    krev(!(await s.$(".fv-panel")), "Filer er fortsatt åpent");
    await s.click('.kontekstpanel button:has-text("Alle filer")');
    await s.waitForSelector(".fv-panel");
    krev(!(await s.$(".kontekstpanel")), "Kontekst er fortsatt åpent");
    await s.waitForSelector('.fv-fane.hjem[aria-selected="true"]', { timeout: 5_000 });
  });
  await ctx.close();

  await sjekk("Krav 13: ved 1000 px med sidepanelet åpent flyter Filer over samtalen", async () => {
    const { ctx: c, s: p } = await nySide(1000, 800);
    await p.click('button[aria-label="Filer"]');
    await p.waitForSelector(".fv-panel.flytende");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
    krev(!(await p.$(".fv-panel")), "Esc lukket ikke det flytende panelet");
    await c.close();
  });

  await sjekk("Krav 13: ved 390 px er Filer et eget skjermbilde, og tilbake går til samtalen", async () => {
    const { ctx: c, s: p } = await nySide(390, 844);
    await p.click('.svar-markdown .svar-fillenke:has-text("lag_figurer.py")');
    await p.waitForSelector(".fv-panel.skjerm .fv-kode-l", { timeout: 15_000 });
    krev(p.url().includes("/fil/"), p.url());
    await bilde(p, "390-lys-filer-kode");
    await p.goBack();
    await p.waitForTimeout(300);
    krev(!(await p.$(".fv-panel")), "tilbake lukket ikke Filer");
    await c.close();
  });

  if (UTEN_LO) {
    await sjekk("Krav 10: uten gjengiveren vises disposisjonen med «Forenklet visning»", async () => {
      const { ctx: c, s: p } = await nySide(1440, 900, { utenAiden: true });
      await apneFraAlle(p, "brownsk_bevegelse.pptx");
      await p.waitForSelector('.fv-forenklet:has-text("Forenklet visning")', { timeout: 20_000 });
      await bilde(p, "1440-lys-filer-pptx-forenklet");
      await c.close();
    });
  }
} finally {
  await nettleser.close().catch(() => {});
  stoppServer();
  if (!flagg("--behold")) fs.rmSync(rot, { recursive: true, force: true });
  else console.log(`Beholdt ${rot}`);
}

const feil = resultater.filter(([ok]) => !ok).length;
console.log(`\n${resultater.length - feil} av ${resultater.length} sjekker gikk bra.`);
process.exit(feil ? 1 : 0);
