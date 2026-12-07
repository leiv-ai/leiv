/**
 * Barneprosessen som lager PNG-bilder av sidene i en PDF med pdf.js og @napi-rs/canvas.
 * Kjøres av rastrer.ts i en egen prosess med begrenset minne, så en vanskelig PDF ikke tar ned serveren.
 *
 *   rastrer-barn.js --sjekk                    skriver {"ok":true} når pdf.js og @napi-rs/canvas kan lastes
 *   rastrer-barn.js <pdf> <utmappe> <sider>    sider: «1,2,5», eller tom for bare antall sider og mål
 *
 * Skriver én JSON-linje per hendelse på stdout:
 *   {"type":"info","sider":12,"maal":[[1280,720],…]}   antall sider, og pikselmålene til de første 100 sidene
 *   {"type":"side","nr":3}                              s3.png (1280 px bred) og m3.png (240 px bred) er skrevet
 *   {"type":"feil","melding":"…"}                       og kode 1
 *
 * `disableFontFace: true` er nødvendig: ellers blir all tekst firkanter i Node. Ingen XFA. (pdf.js 6 bruker ikke eval, så
 * valget `isEvalSupported` finnes ikke lenger.)
 */
import fs from "node:fs";
import path from "node:path";
import { lastLerret } from "../../kjoretid/plattform.cjs";
import { createRequire } from "node:module";

/** Bredden på bildene av sidene og på miniatyrene. */
export const BREDDE = 1280;
export const MINIATYR = 240;
/** Svært høye sider skaleres ned så bildet ikke blir høyere enn dette. */
const MAKS_HOYDE = BREDDE * 4;
/** Mål regnes ut for høyst så mange sider (like mange som kan rastreres). */
const MAKS_MAAL = 100;

const krev = createRequire(import.meta.url);

function skriv(data: unknown): void {
  process.stdout.write(`${JSON.stringify(data)}\n`);
}

async function lastPdfjs() {
  lastLerret();
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

/** Pikselmålene til bildet av en side: 1280 px bred, eller lavere når siden er svært høy. */
export function pikselmaal(bredde: number, hoyde: number): [number, number] {
  let skala = BREDDE / bredde;
  if (hoyde * skala > MAKS_HOYDE) skala = MAKS_HOYDE / hoyde;
  return [Math.max(1, Math.round(bredde * skala)), Math.max(1, Math.round(hoyde * skala))];
}

async function sjekk(): Promise<void> {
  await lastPdfjs();
  const { createCanvas } = lastLerret();
  const c = createCanvas(8, 8);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 8, 8);
  await c.encode("png");
  skriv({ ok: true });
}

async function skrivAtomisk(fil: string, data: Buffer): Promise<void> {
  const tmp = `${fil}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, data, { mode: 0o600 });
  await fs.promises.rename(tmp, fil);
}

/**
 * En datamappe i pdfjs-dist (cmaps, standard_fonts) slik pdf.js vil ha den: med / til slutt, også på Windows, der pdf.js
 * ellers avviser stien. pdf.js leser filene med fs.readFile, som godtar / i stier på Windows.
 * I den pakkede appen ligger pdfjs-dist i app.asar, men datamappene er pakket ut i app.asar.unpacked (asarUnpack i
 * electron-builder.yml). Da leses de derfra, som vanlige filer, uten Electrons støtte for asar. Finnes ikke den utpakkede
 * mappen, brukes mappen i app.asar.
 */
export function pdfjsDatamappe(pdfjsMappe: string, navn: string, sti: typeof path.posix = path, finnes: (s: string) => boolean = fs.existsSync): string {
  let mappe = sti.join(pdfjsMappe, navn);
  const deler = mappe.split(sti.sep);
  const i = deler.findIndex((d) => /\.asar$/i.test(d));
  if (i > 0) {
    const utpakket = deler.map((d, j) => (j === i ? `${d}.unpacked` : d)).join(sti.sep);
    if (finnes(utpakket)) mappe = utpakket;
  }
  return `${mappe.split(sti.sep).join("/")}/`;
}

async function rastrer(pdfSti: string, utmappe: string, sider: number[]): Promise<void> {
  const pdfjs = await lastPdfjs();
  const pdfjsMappe = path.dirname(krev.resolve("pdfjs-dist/package.json"));
  const data = new Uint8Array(await fs.promises.readFile(pdfSti));
  const dok = await pdfjs.getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
    standardFontDataUrl: pdfjsDatamappe(pdfjsMappe, "standard_fonts"),
    cMapUrl: pdfjsDatamappe(pdfjsMappe, "cmaps"),
    cMapPacked: true,
  }).promise;
  const antall = dok.numPages;
  const maal: [number, number][] = [];
  for (let i = 1; i <= Math.min(antall, MAKS_MAAL); i++) {
    const side = await dok.getPage(i);
    const vp = side.getViewport({ scale: 1 });
    maal.push(pikselmaal(vp.width, vp.height));
  }
  skriv({ type: "info", sider: antall, maal });
  const onsket = sider.filter((n) => Number.isInteger(n) && n >= 1 && n <= Math.min(antall, MAKS_MAAL));
  if (!onsket.length) return;
  const { createCanvas } = lastLerret();
  for (const nr of onsket) {
    const side = await dok.getPage(nr);
    const vp1 = side.getViewport({ scale: 1 });
    const [b, h] = maal[nr - 1]!;
    const vp = side.getViewport({ scale: b / vp1.width });
    const lerret = createCanvas(b, h);
    const ctx = lerret.getContext("2d");
    // Hvit bakgrunn før siden tegnes: en PDF har ofte gjennomsiktig bakgrunn.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, b, h);
    await side.render({ canvasContext: ctx as never, viewport: vp, canvas: lerret as never }).promise;
    const mb = Math.max(1, Math.round((b * MINIATYR) / BREDDE));
    const mh = Math.max(1, Math.round((h * MINIATYR) / BREDDE));
    const mini = createCanvas(mb, mh);
    const mctx = mini.getContext("2d");
    mctx.imageSmoothingEnabled = true;
    mctx.imageSmoothingQuality = "high";
    mctx.drawImage(lerret, 0, 0, mb, mh);
    await skrivAtomisk(path.join(utmappe, `s${nr}.png`), await lerret.encode("png"));
    await skrivAtomisk(path.join(utmappe, `m${nr}.png`), await mini.encode("png"));
    side.cleanup();
    skriv({ type: "side", nr });
  }
}

/** Høyst så mange sider leses som tekst (`--tekst`). */
const MAKS_TEKSTSIDER = 2000;

/**
 * Teksten i PDF-en, side for side: {"type":"tekst","nr":1,"tekst":"…"}. Brukes når `pdftotext` mangler, bare til å se etter
 * personopplysninger før en PDF sendes til en skymodell (src/agent/personvern.ts).
 */
async function tekst(pdfSti: string): Promise<void> {
  const pdfjs = await lastPdfjs();
  const pdfjsMappe = path.dirname(krev.resolve("pdfjs-dist/package.json"));
  const data = new Uint8Array(await fs.promises.readFile(pdfSti));
  const dok = await pdfjs.getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
    standardFontDataUrl: pdfjsDatamappe(pdfjsMappe, "standard_fonts"),
    cMapUrl: pdfjsDatamappe(pdfjsMappe, "cmaps"),
    cMapPacked: true,
  }).promise;
  for (let nr = 1; nr <= Math.min(dok.numPages, MAKS_TEKSTSIDER); nr++) {
    const side = await dok.getPage(nr);
    const innhold = await side.getTextContent();
    const deler = innhold.items.map((it) => ("str" in it ? `${it.str}${it.hasEOL ? "\n" : ""}` : ""));
    skriv({ type: "tekst", nr, tekst: deler.join("") });
    side.cleanup();
  }
}

async function hoved(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "--sjekk") return sjekk();
  if (args[0] === "--tekst") {
    if (!args[1]) throw new Error("Bruk: rastrer-barn --tekst <pdf>");
    return tekst(args[1]);
  }
  const [pdf, utmappe, sider = ""] = args;
  if (!pdf || !utmappe) throw new Error("Bruk: rastrer-barn <pdf> <utmappe> <sider>");
  const liste = sider
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  await rastrer(pdf, utmappe, [...new Set(liste)]);
}

// Kjøres bare som eget program (rastrer.ts importerer `pikselmaal` og konstantene uten å starte noe).
const erHoved = (() => {
  try {
    return fs.realpathSync(process.argv[1] ?? "") === fs.realpathSync(new URL(import.meta.url));
  } catch {
    return false;
  }
})();
if (erHoved) {
  hoved().then(
    () => process.exit(0),
    (e: unknown) => {
      skriv({ type: "feil", melding: (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300) });
      process.exit(1);
    },
  );
}
