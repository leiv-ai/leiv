/**
 * Menyene i et svar (ui/src/komponenter/samtale/svar/Meny.tsx) og lagene i samtalen (svar.css og samtale.css), prøvd i en
 * ekte Chromium med Leivs egne stilark:
 * - En åpen meny ligger over godkjenningskortet som venter, og over svaret etter.
 * - Svaret menyen står i, ligger fortsatt under kortet, også mens menyen er åpen.
 * - Menyen følger knappen når samtalen rulles, og Esc lukker den. Rulles knappen ut av samtalen, lukkes menyen.
 * Komponenten bygges med esbuild. Uten Chromium hoppes testene over.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROT = path.join(import.meta.dirname, "..");
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-meny-lag-"));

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

const STIL = ["tokens.css", "grunn.css", "samtale.css", "svar.css"].map((f) => fs.readFileSync(path.join(ROT, "ui/src/stiler", f), "utf8")).join("\n");

/** Meny.tsx bygget for nettleseren: menyen «Flere valg» i plassen `#plass`. */
async function bygg(): Promise<string> {
  const esbuild = await import("esbuild");
  fs.writeFileSync(
    path.join(mappe, "inngang.tsx"),
    `import { createElement } from "react";
     import { createRoot } from "react-dom/client";
     import { Flerevalg } from ${JSON.stringify(path.join(ROT, "ui/src/komponenter/samtale/svar/Meny.tsx"))};
     const punkter = ["Åpne", "Vis i mappen", "Kopier stien"].map((etikett) => ({ etikett, gjor() {} }));
     createRoot(document.getElementById("plass")).render(createElement(Flerevalg, { punkter }));`,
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
  });
  return r.outputFiles[0]!.text;
}

/**
 * Et svar med en fil-lenke og menyen til høyre, rett over et kort som venter, og et svar etter. Svaret har også en flate
 * med høy z-index over hele kortet (som innhold i svaret kunne prøve å lage).
 */
function side(kode: string, foran = 0): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STIL}</style></head><body>
<div class="samtale-strom" id="strom" style="width:900px;height:640px;overflow:auto;padding:20px 40px"><article class="logg-tur">
<div style="height:${foran}px"></div>
<div class="markdown svar-markdown"><div class="svar-blokk"><p>Se filen.<span class="leiv-fil" style="display:flex;justify-content:flex-end"><span id="plass"></span></span>
<span style="position:relative;display:block;height:0"><span style="position:absolute;left:0;top:8px;width:900px;height:300px;z-index:999;background:#fff;display:block"></span></span></p></div></div>
<div class="logg-godkjenninger"><section class="logg-godkjenning" id="kort" style="max-width:none">
<div class="logg-godkjenning-topp"><span class="logg-godkjenning-tittel">Kjøre en kommando?</span></div>
<code class="logg-godkjenning-kommando"><span class="logg-kommando-linje" id="linje">rm -rf ./mappe-som-skal-bort-og-mer-tekst-til-slutt-og-enda-litt-mer</span></code>
<div class="logg-godkjenning-knapper"><button type="button" class="knapp primar liten logg-tillat">Tillat</button></div>
</section></div>
<div class="markdown svar-markdown"><div class="svar-blokk"><p>Neste svar med tekst.</p><p>Mer tekst.</p><p>Enda mer tekst.</p></div></div>
<div style="height:900px"></div>
</article></div><script>${kode}</script></body></html>`;
}

/** Hva som ligger øverst i punkter langs elementet: «meny», «kort» eller noe annet. */
async function hvaLiggerOver(s: import("playwright-core").Page, velger: string, utenforMeny = false): Promise<string[]> {
  return s.evaluate(
    ([velger, utenforMeny]) => {
      const mal = document.querySelector(velger as string)!;
      const r = mal.getBoundingClientRect();
      const meny = document.querySelector(".svar-meny")?.getBoundingClientRect();
      const ut: string[] = [];
      for (let i = 1; i < 20; i++) {
        for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
          const x = r.left + (r.width * i) / 20;
          if (utenforMeny && meny && x >= meny.left - 2 && x <= meny.right + 2 && y >= meny.top - 2 && y <= meny.bottom + 2) continue;
          const el = document.elementFromPoint(x, y);
          ut.push(el?.closest(".svar-meny") ? "meny" : el?.closest("#kort") ? "kort" : `${el?.tagName}.${el?.className}`);
        }
      }
      return ut;
    },
    [velger, utenforMeny] as const,
  );
}

test("en åpen meny i et svar ligger over kortet som venter, og svaret ligger fortsatt under kortet", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    await s.setContent(side(await bygg()));
    await s.getByRole("button", { name: "Flere valg" }).click();
    await s.waitForSelector(".svar-meny");
    // Menyen og kortet overlapper: ellers viser testen ingenting.
    const overlapp = await s.evaluate(() => {
      const m = document.querySelector(".svar-meny")!.getBoundingClientRect();
      const k = document.getElementById("kort")!.getBoundingClientRect();
      return m.bottom > k.top + 10 && m.top < k.bottom;
    });
    assert.ok(overlapp, "menyen står over kortet");
    const meny = await hvaLiggerOver(s, ".svar-meny");
    assert.ok(meny.every((t) => t === "meny"), meny.join(", "));
    // Punktene i menyen kan velges med musen der de ligger over kortet.
    await s.getByRole("menuitem", { name: "Kopier stien" }).click({ trial: true });
    // Resten av kortet dekkes ikke av svaret, heller ikke av flaten med høy z-index.
    const kort = await hvaLiggerOver(s, "#kort", true);
    assert.ok(kort.length > 20 && kort.every((t) => t === "kort"), kort.join(", "));
    // Kontroll: uten menyen er kortet helt synlig.
    await s.keyboard.press("Escape");
    await s.waitForSelector(".svar-meny", { state: "detached" });
    const lukket = await hvaLiggerOver(s, "#kort");
    assert.ok(lukket.every((t) => t === "kort"), lukket.join(", "));
  } finally {
    await s.close();
  }
});

test("en åpen meny følger knappen når samtalen rulles, og ligger over svaret etter", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    await s.setContent(side(await bygg(), 200));
    await s.getByRole("button", { name: "Flere valg" }).click();
    await s.waitForSelector(".svar-meny");
    const avstand = () =>
      s.evaluate(() => {
        const m = document.querySelector(".svar-meny")!.getBoundingClientRect();
        const k = document.querySelector(".svar-meny-ramme > button")!.getBoundingClientRect();
        return { dy: m.top - k.bottom, hoyre: m.right - k.right, bredde: m.width };
      });
    const for_ = await avstand();
    assert.ok(for_.dy > 0 && for_.dy < 10, JSON.stringify(for_));
    assert.ok(Math.abs(for_.hoyre) < 2 && for_.bredde < 400, JSON.stringify(for_));
    await s.evaluate(() => document.getElementById("strom")!.scrollBy(0, 60));
    await s.waitForTimeout(50);
    assert.deepEqual(await avstand(), for_);
    const meny = await hvaLiggerOver(s, ".svar-meny");
    assert.ok(meny.every((t) => t === "meny"), meny.join(", "));
  } finally {
    await s.close();
  }
});

test("en åpen meny lukkes når knappen rulles ut av samtalen, så den ikke ligger over resten av siden", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    // En topplinje over samtalen, i et lag over den (som topplinjen i Leiv).
    const html = side(await bygg(), 200)
      .replace('<div class="samtale-strom" id="strom" style="', '<div id="topp" style="position:fixed;left:0;top:0;width:1000px;height:60px;z-index:100;background:#eee"></div><div class="samtale-strom" id="strom" style="margin-top:60px;');
    await s.setContent(html);
    await s.getByRole("button", { name: "Flere valg" }).click();
    await s.waitForSelector(".svar-meny");
    // Knappen er fortsatt i samtalen: menyen står.
    await s.evaluate(() => document.getElementById("strom")!.scrollBy(0, 100));
    await s.waitForTimeout(50);
    assert.equal(await s.locator(".svar-meny").count(), 1);
    // Knappen rulles opp under topplinjen: menyen lukkes.
    await s.evaluate(() => document.getElementById("strom")!.scrollBy(0, 200));
    await s.waitForSelector(".svar-meny", { state: "detached", timeout: 2000 });
    const topp = await s.evaluate(() => {
      const r = document.getElementById("topp")!.getBoundingClientRect();
      return [0.2, 0.5, 0.8].map((x) => document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)?.id);
    });
    assert.deepEqual(topp, ["topp", "topp", "topp"]);
    assert.equal(await s.getByRole("button", { name: "Flere valg" }).getAttribute("aria-expanded"), "false");
  } finally {
    await s.close();
  }
});
