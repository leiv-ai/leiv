/**
 * PDF i panelet når Leiv kjøres i en vanlig nettleser (ui/src/filvisning/panel/visninger/Pdf.tsx): Nettleserens egen
 * PDF-visning kan kjøre skript i PDF-en, for eksempel en dialog over Leiv. Panelet viser derfor bilder av sidene, og PDF-en
 * lastes ikke i nettleserens PDF-visning før brukeren velger «PDF-visning». Prøvd i en ekte Chromium med en PDF som viser
 * en dialog når den åpnes. Komponenten bygges med esbuild, og serveren (status og forhåndsvisning) er byttet ut med en
 * liten erstatning. Uten Chromium hoppes testene over.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROT = path.join(import.meta.dirname, "..");
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-pdf-skript-"));

type Nettleser = import("playwright-core").Browser;
let nettleser: Nettleser | null = null;
let hopp: string | false = false;
try {
  const { chromium } = await import("playwright-core");
  let siste: unknown;
  for (const executablePath of [process.env.LEIV_CHROMIUM, undefined, "/usr/bin/google-chrome"]) {
    if (nettleser) break;
    try {
      nettleser = await chromium.launch({ executablePath });
    } catch (e) {
      siste = e;
    }
  }
  if (!nettleser) throw siste;
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${String((e as Error)?.message ?? e).split("\n")[0]}`;
}
after(async () => {
  await nettleser?.close().catch(() => {});
  fs.rmSync(mappe, { recursive: true, force: true });
});

/** En PDF på én side som viser en dialog når den åpnes. */
function pdfMedSkript(): Buffer {
  const objekter = [
    "<< /Type /Catalog /Pages 2 0 R /OpenAction 4 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    "<< /S /JavaScript /JS (app.alert\\('Dialog fra PDF-en'\\);) >>",
  ];
  let ut = "%PDF-1.4\n";
  const steder: number[] = [];
  objekter.forEach((o, i) => {
    steder.push(Buffer.byteLength(ut));
    ut += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(ut);
  ut += `xref\n0 ${objekter.length + 1}\n0000000000 65535 f \n${steder.map((s) => `${String(s).padStart(10, "0")} 00000 n \n`).join("")}`;
  ut += `trailer\n<< /Size ${objekter.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(ut, "latin1");
}

/** Pdf.tsx bygget for nettleseren, med erstatninger for klient.ts og lysbilder.ts (ingen server). */
async function bygg(): Promise<string> {
  const esbuild = await import("esbuild");
  fs.writeFileSync(
    path.join(mappe, "klient.ts"),
    `export async function forhandsvis(_o, valg, ved) {
       window.__forhandsvist = (window.__forhandsvist || 0) + 1;
       ved({ type: "klar", forhandsvisning: { kilde: "pdf", sider: 1, bilder: [{ url: "/side1.png", bredde: 200, hoyde: 200 }], miniatyrer: [], utloper: 0 } });
     }`,
  );
  fs.writeFileSync(
    path.join(mappe, "lysbilder.ts"),
    `export function filvisningsstatus() { return Promise.resolve({ libreoffice: false, rastrering: !window.__utenRastrering, visning: null, figurer: false }); }`,
  );
  fs.writeFileSync(
    path.join(mappe, "inngang.tsx"),
    `import { createElement } from "react";
     import { createRoot } from "react-dom/client";
     import Pdf from ${JSON.stringify(path.join(ROT, "ui/src/filvisning/panel/visninger/Pdf.tsx"))};
     const info = { navn: "skjema.pdf", sti: "skjema.pdf", rot: "arbeid", url: "/fil.pdf", visning: "pdf", storrelse: 1000, versjon: "1" };
     createRoot(document.getElementById("rot")).render(createElement(Pdf, { info, oktId: "o", posisjon: {}, settPosisjon() {}, smal: false, mobil: false, settMeta() {}, last: 0, feilet() {} }));`,
  );
  const r = await esbuild.build({
    entryPoints: [path.join(mappe, "inngang.tsx")],
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [path.join(ROT, "node_modules")],
    logLevel: "silent",
    plugins: [
      {
        name: "erstatninger",
        setup(b) {
          b.onResolve({ filter: /^\.\.\/\.\.\/(klient|lysbilder)$/ }, (a) => ({ path: path.join(mappe, `${a.path.split("/").pop()}.ts`) }));
        },
      },
    ],
  });
  return r.outputFiles[0]!.text;
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");

async function apne(oppsett: string): Promise<{ side: import("playwright-core").Page; dialoger: string[] }> {
  const kode = await bygg();
  const side = await nettleser!.newPage();
  const dialoger: string[] = [];
  side.on("dialog", (d) => {
    dialoger.push(d.message());
    void d.dismiss().catch(() => {});
  });
  await side.route("http://leiv.test/**", (r) => {
    const sti = new URL(r.request().url()).pathname;
    if (sti === "/fil.pdf") return r.fulfill({ status: 200, contentType: "application/pdf", body: pdfMedSkript() });
    if (sti === "/side1.png") return r.fulfill({ status: 200, contentType: "image/png", body: PNG });
    if (sti === "/leiv.js") return r.fulfill({ status: 200, contentType: "text/javascript", body: kode });
    return r.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><script>${oppsett}</script><div id="rot" style="height:600px;display:flex;flex-direction:column"></div><script src="/leiv.js"></script>` });
  });
  await side.goto("http://leiv.test/");
  return { side, dialoger };
}

test("i nettleseren vises bilder av sidene, og skriptet i PDF-en kjøres ikke", { skip: hopp, timeout: 60_000 }, async (t) => {
  const { side, dialoger } = await apne("");
  try {
    await side.waitForSelector("img.fv-pdfside", { timeout: 10_000 });
    await side.waitForTimeout(2500);
    assert.equal(await side.locator("iframe").count(), 0, "PDF-en er ikke lastet i nettleserens PDF-visning");
    assert.deepEqual(dialoger, []);
    assert.equal(await side.locator("img.fv-pdfside").getAttribute("alt"), "skjema.pdf, side 1 av 1");
    // Nettleserens PDF-visning er et valg.
    await side.getByRole("button", { name: "PDF-visning" }).click();
    await side.waitForSelector("iframe.fv-pdf", { timeout: 10_000 });
    // Kontroll: kjører denne nettleserens PDF-visning skript, kommer dialogen nå. Da viser testen over noe.
    for (let i = 0; i < 40 && !dialoger.length; i++) await side.waitForTimeout(200);
    if (!dialoger.length) t.skip("Nettleserens PDF-visning kjører ikke skript her, så kontrollen ga ingen dialog");
    else assert.deepEqual(dialoger, ["Dialog fra PDF-en"]);
  } finally {
    await side.close();
  }
});

test("uten bilder av sidene brukes nettleserens PDF-visning, og i skrivebordsappen er alt som før", { skip: hopp, timeout: 60_000 }, async () => {
  for (const oppsett of ["window.__utenRastrering = true", "window.leivApp = { skrivebord: true }"]) {
    const { side } = await apne(oppsett);
    try {
      await side.waitForSelector("iframe.fv-pdf", { timeout: 10_000 });
      assert.equal(await side.locator("img.fv-pdfside").count(), 0, oppsett);
    } finally {
      await side.close();
    }
  }
});
