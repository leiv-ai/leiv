/**
 * Klikksperren på godkjenningskortene (ui/src/komponenter/samtale/klikksperre.ts): et valg virker først når knappene har
 * stått synlige og stille en liten stund. Når et kort er besvart, kommer neste kort i samme svar i løpet av få
 * millisekunder, og når samtalen følger bunnen, står «Tillat» på det nye kortet der «Tillat» på det forrige stod. Da skal
 * verken det andre klikket i et dobbeltklikk eller et nytt raskt klikk godkjenne det nye kortet. Tastaturet virker når
 * sperren er over.
 *
 * Først regelen uten DOM, så kortene (AgentTur fra Logg.tsx, med Godkjenningskort og Personvernkort) bygget med esbuild og
 * prøvd i en ekte Chromium med Leivs egne stilark. Uten Chromium hoppes de siste testene over.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { Klikksperre, KLIKKSPERRE_MS } = await import("../ui/src/komponenter/samtale/klikksperre.ts");

const PLASS = [{ x: 100, y: 600, b: 72, h: 30 }];

test("regelen: ikke før tiden har gått, aldri det andre klikket i et dobbeltklikk", () => {
  assert.ok(KLIKKSPERRE_MS >= 600 && KLIKKSPERRE_MS <= 800);
  const s = new Klikksperre(1000, PLASS);
  assert.equal(s.godta(1, PLASS, 1150), false, "150 ms etter at kortet kom til syne");
  assert.equal(s.godta(0, PLASS, 1500), false, "Enter etter 500 ms");
  assert.equal(s.godta(1, PLASS, 1000 + KLIKKSPERRE_MS), true, "etter sperren");
  assert.equal(s.godta(0, PLASS, 5000), true, "Enter etter sperren");
  assert.equal(s.godta(2, PLASS, 5000), false, "det andre klikket i et dobbeltklikk");
  assert.equal(s.godta(3, PLASS, 9000), false);
});

test("regelen: en knapp som har flyttet seg, starter tiden på nytt, også når flyttingen først måles ved klikket", () => {
  const s = new Klikksperre(0, PLASS);
  assert.equal(s.gjenstar(2000), 0);
  // Avrunding ved rulling er ikke flytting.
  assert.equal(s.maal([{ x: 100.4, y: 600.6, b: 72, h: 30 }], 2000), false);
  assert.equal(s.gjenstar(2000), 0);
  // Flyttingen er ikke målt før klikket: klikket stoppes, og tiden starter fra klikket.
  const flyttet = [{ x: 100, y: 300, b: 72, h: 30 }];
  assert.equal(s.godta(1, flyttet, 3000), false);
  assert.equal(s.godta(1, flyttet, 3000 + KLIKKSPERRE_MS - 1), false);
  assert.equal(s.godta(1, flyttet, 3000 + KLIKKSPERRE_MS), true);
  // Kortet kommer til syne igjen (vinduet, fanen eller rullingen): tiden starter på nytt.
  s.start(10_000);
  assert.equal(s.godta(1, flyttet, 10_100), false);
  // Et skjult kort (0 × 0) som vises igjen, regnes som flyttet.
  const t = new Klikksperre(0, [{ x: 0, y: 0, b: 0, h: 0 }]);
  assert.equal(t.godta(1, PLASS, 5000), false);
});

test("kortene bruker sperren på alle valgene", () => {
  const logg = fs.readFileSync(new URL("../ui/src/komponenter/samtale/Logg.tsx", import.meta.url), "utf8");
  const personvern = fs.readFileSync(new URL("../ui/src/komponenter/samtale/Personvernkort.tsx", import.meta.url), "utf8");
  for (const valg of ["ja", "nei"]) assert.match(logg, new RegExp(`onClick=\\{\\(e\\) => [sS]perre\\.godta\\(e\\) && velg\\("${valg}"\\)\\}`), `Logg.tsx: ${valg}`);
  // «Tillat alltid» i menyen går gjennom velgAlltid (advarselen for kommandoer som kan kjøre programmer), og «Tillat alltid»
  // i advarselen har sin egen sperre.
  assert.match(logg, /onClick=\{\(e\) => menySperre\.godta\(e\) && velgAlltid\(\)\}/, "Logg.tsx: alltid");
  assert.match(logg, /onClick=\{\(e\) => sperre\.godta\(e\) && bekreft\(\)\}/, "Logg.tsx: advarselen");
  for (const valg of ["ja", "nei", "lokal"]) assert.match(personvern, new RegExp(`onClick=\\{\\(e\\) => sperre\\.godta\\(e\\) && velg\\("${valg}"\\)\\}`), `Personvernkort.tsx: ${valg}`);
  assert.ok(!/onClick=\{\(\) => velg\(/.test(logg + personvern), "et valg uten sperre");
});

/* ---------- I en ekte Chromium ---------- */

const ROT = path.join(import.meta.dirname, "..");
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-klikksperre-"));

type Nettleser = import("playwright-core").Browser;
type Side = import("playwright-core").Page;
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

const STIL = ["tokens.css", "grunn.css", "samtale.css", "svar.css", "komponist.css"].map((f) => fs.readFileSync(path.join(ROT, "ui/src/stiler", f), "utf8")).join("\n");

/**
 * En tur med ett kort som venter («ls -la»). Når det er besvart, kommer kort b («echo kjort > bevis.txt») 15 ms etter, som i
 * Leivs løkke. Samtalen følger bunnen. `window.__svar` samler svarene, `window.__flytt(foran, etter)` endrer høyden over og
 * under turen uten å følge bunnen. Med `window.__art = "personvern"` er kortene «Sende til sky?». Med `window.__art =
 * "tilgang"` står bekreftelsen «Gi Leiv full tilgang?» fra skrivefeltet der i stedet, og `window.__svar` får «full».
 */
let bunt: string | null = null;
async function bygg(): Promise<string> {
  if (bunt) return bunt;
  const esbuild = await import("esbuild");
  fs.writeFileSync(
    path.join(mappe, "inngang.tsx"),
    `import { createElement as h, useLayoutEffect, useRef, useState } from "react";
     import { createRoot } from "react-dom/client";
     import { AgentTur } from ${JSON.stringify(path.join(ROT, "ui/src/komponenter/samtale/Logg.tsx"))};
     import { FullTilgangDialog } from ${JSON.stringify(path.join(ROT, "ui/src/komponenter/samtale/Komponist.tsx"))};
     const w = window as any;
     w.__svar = [];
     const kommando = (id: string) => ({ id, navn: "kjor_kommando", input: { kommando: id === "a" ? "ls -la" : "echo kjort > bevis.txt" }, beskrivelse: "Kjøre en kommando" });
     const personvern = (id: string) => ({ id, navn: "personopplysninger", input: { kilde: "fil", filer: [id + ".txt"], funn: "fødselsnummer", mottaker: "Anthropic" } });
     const lag = w.__art === "personvern" ? personvern : kommando;
     function Prove() {
       const [kortene, settKortene] = useState<any[]>([lag("a")]);
       const [foran, settForan] = useState(900);
       const [etter, settEtter] = useState(40);
       const folg = useRef(true);
       const strom = useRef<HTMLDivElement>(null);
       w.__flytt = (f: number, e: number) => { folg.current = false; settForan(f); settEtter(e); };
       useLayoutEffect(() => { if (folg.current && strom.current) strom.current.scrollTop = strom.current.scrollHeight; });
       const svar = (id: string, s: string) => {
         w.__svar.push(id + ":" + s);
         if (id === "a") setTimeout(() => settKortene([{ ...lag("a"), besvart: true, godkjent: s !== "nei" }, lag("b")]), 15);
         return Promise.resolve();
       };
       return h("div", { ref: strom, className: "samtale-strom", style: { width: 900, height: 640, overflow: "auto", padding: "20px 40px" } },
         h("div", { style: { height: foran } }),
         h("div", { id: "tur" }, h(AgentTur, { modellnavn: "Prøve", lokal: true, deler: kortene.map((g) => ({ type: "godkjenning", foresporsel: g })), strommer: true, kanVaske: false, arbeidsmappe: "/tmp/arbeid", svarGodkjenning: svar } as any)),
         h("div", { style: { height: etter } }));
     }
     const Tilgang = () => h(FullTilgangDialog, { arbeidsmappe: "/tmp/arbeid", bekreft: () => w.__svar.push("full"), avbryt: () => w.__svar.push("avbryt") });
     createRoot(document.getElementById("plass")!).render(h(w.__art === "tilgang" ? Tilgang : Prove));`,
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
    loader: { ".woff": "empty", ".woff2": "empty", ".ttf": "empty", ".png": "empty" },
    plugins: [
      {
        name: "vite-import",
        setup(b) {
          // Stilene og «?raw» (Vite): stilene står i siden, og en .svg?raw blir teksten i fila.
          b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: "tom" }));
          b.onLoad({ filter: /.*/, namespace: "tom" }, () => ({ contents: "", loader: "js" }));
          b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, "")), namespace: "raw" }));
          b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: fs.readFileSync(a.path, "utf8"), loader: "text" }));
        },
      },
    ],
  });
  bunt = r.outputFiles[0]!.text;
  return bunt;
}

async function apne(art: "kommando" | "personvern" | "tilgang" = "kommando", reducedMotion: "reduce" | "no-preference" = "no-preference"): Promise<Side> {
  const kode = await bygg();
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion });
  await s.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${STIL}</style></head><body><div id="plass"></div>
<script>window.__art = ${JSON.stringify(art)};</script><script>${kode.replace(/<\/script/gi, "<\\/script")}</script></body></html>`);
  await s.waitForSelector(art === "tilgang" ? ".kp-fulltilgang-gi" : ".logg-godkjenning .logg-tillat");
  return s;
}

const vent = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const svarene = (s: Side) => s.evaluate(() => (window as unknown as { __svar: string[] }).__svar.slice());

/** Midten av «Tillat» på kortet som venter (det siste). */
async function tillat(s: Side): Promise<{ x: number; y: number }> {
  return s.evaluate(() => {
    const k = Array.from(document.querySelectorAll(".logg-godkjenning .logg-tillat")).at(-1)!.getBoundingClientRect();
    return { x: k.x + k.width / 2, y: k.y + k.height / 2 };
  });
}

/** Hva som står under punktet: «Tillat på b» når det er «Tillat» på det nye kortet. */
function under(s: Side, p: { x: number; y: number }): Promise<string> {
  return s.evaluate(({ x, y }) => {
    const e = document.elementFromPoint(x, y);
    const kort = e?.closest(".logg-godkjenning");
    const b = !!kort && (kort.textContent ?? "").includes(kort.classList.contains("logg-personvern") ? "b.txt" : "bevis.txt");
    return `${e?.closest("button")?.textContent?.trim() ?? e?.tagName} på ${b ? "b" : "a"}`;
  }, p);
}

for (const art of ["kommando", "personvern"] as const) {
  test(`${art}: det andre klikket i et dobbeltklikk godkjenner ikke kortet som kom under pekeren`, { skip: hopp, timeout: 60_000 }, async () => {
    const s = await apne(art);
    try {
      await vent(KLIKKSPERRE_MS + 200);
      const p = await tillat(s);
      await s.mouse.move(p.x, p.y);
      await s.mouse.down();
      await s.mouse.up();
      await vent(150);
      // Forutsetningen for prøven: det nye kortet står med «Tillat» under pekeren.
      assert.equal(await under(s, p), "Tillat på b");
      assert.equal(await s.locator(".logg-godkjenning-knapper").last().getAttribute("class"), "logg-godkjenning-knapper sperret");
      assert.equal(await s.locator(".logg-godkjenning .logg-tillat").last().getAttribute("aria-disabled"), "true");
      await s.mouse.down({ clickCount: 2 });
      await s.mouse.up({ clickCount: 2 });
      await vent(1000);
      assert.deepEqual(await svarene(s), ["a:ja"]);
      // Etter sperren virker knappen.
      assert.equal(await s.locator(".logg-godkjenning-knapper").last().getAttribute("class"), "logg-godkjenning-knapper");
      await s.mouse.click(p.x, p.y);
      assert.deepEqual(await svarene(s), ["a:ja", "b:ja"]);
    } finally {
      await s.close();
    }
  });
}

test("to raske, separate klikk godkjenner ikke kortet som kom under pekeren", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    const p = await tillat(s);
    await s.mouse.click(p.x, p.y);
    await vent(300);
    assert.equal(await under(s, p), "Tillat på b");
    await s.mouse.click(p.x, p.y);
    await vent(200);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("tastaturet: Enter på «Tillat» virker når sperren er over, ikke før", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    await s.locator(".logg-tillat").focus();
    await s.keyboard.press("Enter");
    await s.waitForSelector(".logg-godkjenning .logg-tillat >> nth=0");
    await vent(50);
    assert.deepEqual(await svarene(s), ["a:ja"]);
    // Fokus står på det nye kortet. Tab fram til «Tillat» og Enter med en gang: sperren holder.
    for (let i = 0; i < 4 && !(await s.evaluate(() => document.activeElement?.classList.contains("logg-tillat"))); i++) await s.keyboard.press("Tab");
    assert.equal(await s.evaluate(() => document.activeElement?.closest(".logg-godkjenning")?.textContent?.includes("bevis.txt")), true);
    await s.keyboard.press("Enter");
    await vent(50);
    assert.deepEqual(await svarene(s), ["a:ja"]);
    await vent(KLIKKSPERRE_MS);
    await s.keyboard.press("Enter");
    await vent(50);
    assert.deepEqual(await svarene(s), ["a:ja", "b:ja"]);
  } finally {
    await s.close();
  }
});

test("en knapp som har flyttet seg (innhold over endret høyde, eller rulling), virker ikke før den har stått stille", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  const flytt = (foran: number, etter: number) => s.evaluate(([f, e]) => (window as unknown as { __flytt: (f: number, e: number) => void }).__flytt(f, e), [foran, etter]);
  try {
    // Mer plass under turen: kortet står der det stod.
    await flytt(900, 1000);
    await vent(KLIKKSPERRE_MS + 200);
    const for_ = await tillat(s);
    // Innholdet over blir lavere uten at samtalen rulles: kortet flytter seg opp.
    await flytt(700, 1000);
    await vent(30);
    const etter = await tillat(s);
    assert.ok(Math.abs(etter.y - for_.y) > 100, "knappen flyttet seg");
    await s.mouse.click(etter.x, etter.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    assert.match((await s.locator(".logg-godkjenning-knapper").getAttribute("class"))!, /sperret/);
    await vent(KLIKKSPERRE_MS + 100);
    // Rulling flytter også knappen.
    await s.evaluate(() => document.querySelector(".samtale-strom")!.scrollBy(0, 150));
    await vent(30);
    const rullet = await tillat(s);
    assert.ok(Math.abs(rullet.y - etter.y) > 100, "knappen flyttet seg");
    await s.mouse.click(rullet.x, rullet.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(rullet.x, rullet.y);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("«Tillat alltid» virker ikke rett etter at menyen åpnet seg", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    await s.getByRole("button", { name: "Flere valg" }).click();
    const punkt = await s.evaluate(() => {
      const r = document.querySelector(".logg-meny [role=menuitem]")!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await s.mouse.click(punkt.x, punkt.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    // Holdes Enter nede på menypunktet (det har fokus), velger det gjentatte trykket ingenting.
    await vent(KLIKKSPERRE_MS);
    assert.equal(await s.evaluate(() => document.activeElement?.getAttribute("role")), "menuitem");
    const avbrutt = await s.evaluate(() => {
      const e = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.equal(avbrutt, true);
    await s.mouse.click(punkt.x, punkt.y);
    assert.deepEqual(await svarene(s), ["a:alltid"]);
  } finally {
    await s.close();
  }
});

test("dempingen tones bort, men uten overgang med redusert bevegelse (sperren gjelder likevel)", { skip: hopp, timeout: 60_000 }, async () => {
  const varighet = (s: Side) => s.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".logg-godkjenning-knapper")!).transitionDuration));
  const vanlig = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    assert.ok((await varighet(vanlig)) >= 0.1);
  } finally {
    await vanlig.close();
  }
  const rolig = await apne("kommando", "reduce");
  try {
    assert.match((await rolig.locator(".logg-godkjenning-knapper").getAttribute("class"))!, /sperret/);
    const p = await tillat(rolig);
    await rolig.mouse.click(p.x, p.y);
    assert.deepEqual(await svarene(rolig), []);
    await vent(KLIKKSPERRE_MS + 200);
    assert.ok((await varighet(rolig)) < 0.01);
  } finally {
    await rolig.close();
  }
});

/* ---------- Når tiden starter på nytt ---------- */

const radKlasse = (s: Side) => s.locator(".logg-godkjenning-knapper").last().getAttribute("class");

/**
 * Vinduet mister fokus til et annet program (`document.hasFocus()` blir usann) og får det tilbake. Skriptene i siden står
 * som tekst, så tsx ikke legger inn hjelpefunksjoner som ikke finnes i nettleseren.
 */
async function annetProgram(s: Side, { blur }: { blur: boolean }): Promise<void> {
  await s.evaluate(`Object.defineProperty(document, "hasFocus", { configurable: true, value: function () { return false; } });
    ${blur ? 'window.dispatchEvent(new FocusEvent("blur"));' : ""}`);
  await vent(250);
  await s.evaluate(() => {
    delete (document as unknown as { hasFocus?: unknown }).hasFocus;
  });
}

test("tiden starter på nytt når vinduet får fokus fra et annet program", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper");
    await annetProgram(s, { blur: true });
    await s.evaluate(() => window.dispatchEvent(new FocusEvent("focus")));
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
    const p = await tillat(s);
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(p.x, p.y);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

/** En ramme i siden (som en visning eller en figur), oppe til høyre, utenfor kortet. */
async function medRamme(s: Side): Promise<{ x: number; y: number }> {
  await s.evaluate(() => {
    const f = document.createElement("iframe");
    f.srcdoc = "<button style='width:200px;height:60px'>I rammen</button>";
    Object.assign(f.style, { position: "fixed", right: "0", top: "0", width: "220px", height: "80px", border: "0" });
    document.body.append(f);
  });
  await vent(100);
  return { x: 890, y: 40 };
}

test("fokus tilbake fra en ramme i siden starter ikke tiden på nytt", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    const ramme = await medRamme(s);
    await vent(KLIKKSPERRE_MS + 200);
    await s.mouse.click(ramme.x, ramme.y);
    await vent(100);
    assert.equal(await s.evaluate(() => document.activeElement?.tagName), "IFRAME");
    // Knappen er ikke dempet, og første klikk virker.
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper");
    const p = await tillat(s);
    assert.equal(await under(s, p), "Tillat på a");
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("mister vinduet fokus mens en ramme i siden har det, starter tiden på nytt når fokus kommer tilbake", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    const ramme = await medRamme(s);
    await vent(KLIKKSPERRE_MS + 200);
    await s.mouse.click(ramme.x, ramme.y);
    await vent(100);
    // Fra rammen til et annet program: siden får ingen ny blur.
    await annetProgram(s, { blur: false });
    const p = await tillat(s);
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(p.x, p.y);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("går fokus fra en ramme til et annet program og tilbake til rammen, er knappene dempet til sperren er over, og så virker første klikk", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    const ramme = await medRamme(s);
    await vent(KLIKKSPERRE_MS + 200);
    await s.mouse.click(ramme.x, ramme.y);
    await vent(100);
    // Fokus kommer tilbake til rammen, så siden får verken blur eller focus.
    await annetProgram(s, { blur: false });
    await vent(150);
    assert.equal(await s.evaluate(() => document.activeElement?.tagName), "IFRAME");
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
    await vent(KLIKKSPERRE_MS + 200);
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper");
    const p = await tillat(s);
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("et klikk rett etter at vinduet fikk fokus tilbake i en ramme, avvises før målingen har sett det, og knappene dempes", { skip: hopp, timeout: 60_000 }, async () => {
  for (const detail of [1, 0]) {
    const s = await apne();
    try {
      const ramme = await medRamme(s);
      await vent(KLIKKSPERRE_MS + 200);
      await s.mouse.click(ramme.x, ramme.y);
      await vent(100);
      await s.evaluate(`Object.defineProperty(document, "hasFocus", { configurable: true, value: function () { return false; } });`);
      await vent(250);
      // Fokus kommer tilbake til rammen, og klikket kommer i samme øyeblikk, før neste måling og før neste bilde.
      await s.evaluate(`delete document.hasFocus;
        Array.from(document.querySelectorAll(".logg-godkjenning .logg-tillat")).at(-1).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: ${detail} }));`);
      await vent(50);
      assert.deepEqual(await svarene(s), [], `detail ${detail}`);
      assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
      await vent(KLIKKSPERRE_MS + 100);
      const p = await tillat(s);
      await s.mouse.click(p.x, p.y);
      assert.deepEqual(await svarene(s), ["a:ja"]);
    } finally {
      await s.close();
    }
  }
});

test("knappene dempes straks vinduet får fokus tilbake i en ramme, uten å vente på neste måling", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    const ramme = await medRamme(s);
    await vent(KLIKKSPERRE_MS + 200);
    await s.mouse.click(ramme.x, ramme.y);
    await vent(100);
    const tider: number[] = [];
    // Åtte ganger, hver gang 13 ms senere i forhold til målingen, så noen av dem kommer lenge før neste måling.
    for (let i = 0; i < 8; i++) {
      assert.equal(await radKlasse(s), "logg-godkjenning-knapper");
      await s.evaluate(`Object.defineProperty(document, "hasFocus", { configurable: true, value: function () { return false; } });`);
      await vent(250 + i * 13);
      // Hvor lenge knappene står uten demping etter at vinduet har fått fokus tilbake (målingen går hvert 100. ms).
      tider.push(
        await s.evaluate(`new Promise((ferdig) => {
          const rad = Array.from(document.querySelectorAll(".logg-godkjenning-knapper")).at(-1);
          const t0 = performance.now();
          const mo = new MutationObserver(() => { if (rad.classList.contains("sperret")) { mo.disconnect(); ferdig(performance.now() - t0); } });
          mo.observe(rad, { attributes: true });
          delete document.hasFocus;
        })`),
      );
      await vent(KLIKKSPERRE_MS + 200);
    }
    assert.ok(Math.max(...tider) < 35, `uten demping i ${tider.map(Math.round).join(", ")} ms`);
  } finally {
    await s.close();
  }
});

test("uten fokus i en ramme går ingen sjekk per bilde mens vinduet er uten fokus", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    // Tell bildesjekkene mens vinduet er uten fokus og fokus står i siden selv (ikke i en ramme).
    await s.evaluate(`window.__bilder = 0;
      const rAF = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (f) => { window.__bilder++; return rAF(f); };
      Object.defineProperty(document, "hasFocus", { configurable: true, value: function () { return false; } });
      window.dispatchEvent(new FocusEvent("blur"));`);
    await vent(500);
    assert.equal(await s.evaluate(() => document.activeElement?.tagName), "BODY");
    const bilder = await s.evaluate(() => (window as unknown as { __bilder: number }).__bilder);
    assert.ok(bilder <= 1, `${bilder} bildesjekker på 500 ms`);
    // Fokus tilbake: tiden starter på nytt som før.
    await s.evaluate(`delete document.hasFocus; window.dispatchEvent(new FocusEvent("focus"));`);
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
  } finally {
    await s.close();
  }
});

test("tiden starter på nytt når fanen blir synlig igjen", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await vent(KLIKKSPERRE_MS + 200);
    await s.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: function () { return "hidden"; } });
      document.dispatchEvent(new Event("visibilitychange"));`);
    await vent(100);
    await s.evaluate(() => {
      delete (document as unknown as { visibilityState?: unknown }).visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
    const p = await tillat(s);
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(p.x, p.y);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("tiden starter på nytt når kortet kommer til syne igjen uten å flytte seg", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    // Mer plass under turen, så kortet står der det stod når turen skjules.
    await s.evaluate(() => (window as unknown as { __flytt: (f: number, e: number) => void }).__flytt(900, 1000));
    await vent(KLIKKSPERRE_MS + 200);
    const for_ = await tillat(s);
    // Turen klippes bort (høyde 0) og vises igjen. Knappen står på samme sted hele tiden.
    await s.evaluate(() => Object.assign(document.getElementById("tur")!.style, { height: "0", overflow: "hidden" }));
    await vent(200);
    assert.deepEqual(await tillat(s), for_);
    await s.evaluate(() => document.getElementById("tur")!.removeAttribute("style"));
    await vent(100);
    assert.deepEqual(await tillat(s), for_);
    assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
    await s.mouse.click(for_.x, for_.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(for_.x, for_.y);
    assert.deepEqual(await svarene(s), ["a:ja"]);
  } finally {
    await s.close();
  }
});

test("Tillat og Avslå skifter ikke farge under pekeren mens sperren varer", { skip: hopp, timeout: 60_000 }, async () => {
  // Med redusert bevegelse skifter fargen uten overgang, så den kan leses med en gang.
  const s = await apne("kommando", "reduce");
  const farge = (velger: string) =>
    s.evaluate((v) => {
      const st = getComputedStyle(document.querySelector(v)!);
      return `${st.backgroundColor} ${st.borderColor} ${st.color}`;
    }, velger);
  try {
    for (const velger of [".logg-tillat", ".logg-godkjenning-knapper .rod"]) {
      await s.mouse.move(5, 5);
      await vent(30);
      const rolig = await farge(velger);
      const r = await s.locator(velger).boundingBox();
      await s.mouse.move(r!.x + r!.width / 2, r!.y + r!.height / 2);
      await vent(30);
      assert.equal(await radKlasse(s), "logg-godkjenning-knapper sperret");
      assert.equal(await farge(velger), rolig, `${velger} mens sperren varer`);
    }
    // Etter sperren har knappene hover-fargen igjen.
    await vent(KLIKKSPERRE_MS);
    for (const velger of [".logg-tillat", ".logg-godkjenning-knapper .rod"]) {
      await s.mouse.move(5, 5);
      await vent(30);
      const rolig = await farge(velger);
      await s.locator(velger).hover();
      await vent(30);
      assert.notEqual(await farge(velger), rolig, `${velger} etter sperren`);
    }
  } finally {
    await s.close();
  }
});

test("«Tillat alltid» skifter ikke farge under pekeren mens sperren varer, og fokusbakgrunnen står", { skip: hopp, timeout: 60_000 }, async () => {
  const bakgrunn = (s: Side) => s.evaluate(() => getComputedStyle(document.querySelector(".logg-meny [role=menuitem]")!).backgroundColor);
  const over = async (s: Side) => {
    const r = (await s.locator(".logg-meny [role=menuitem]").boundingBox())!;
    await s.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await vent(30);
  };
  const menyKlasse = (s: Side) => s.locator(".logg-meny").getAttribute("class");
  // Åpnet med musa: ingen hover-bakgrunn mens sperren varer, men etterpå.
  const mus = await apne("kommando", "reduce");
  try {
    await vent(KLIKKSPERRE_MS + 200);
    await mus.getByRole("button", { name: "Flere valg" }).click();
    await mus.mouse.move(5, 5);
    await vent(30);
    const rolig = await bakgrunn(mus);
    await over(mus);
    assert.match((await menyKlasse(mus))!, /sperret/);
    assert.equal(await bakgrunn(mus), rolig, "mens sperren varer");
    await vent(KLIKKSPERRE_MS);
    await mus.mouse.move(5, 5);
    await vent(30);
    await over(mus);
    assert.doesNotMatch((await menyKlasse(mus))!, /sperret/);
    assert.notEqual(await bakgrunn(mus), rolig, "etter sperren");
  } finally {
    await mus.close();
  }
  // Åpnet med tastaturet: «Tillat alltid» har fokusbakgrunnen, også under pekeren mens sperren varer.
  const tast = await apne("kommando", "reduce");
  try {
    await vent(KLIKKSPERRE_MS + 200);
    await tast.mouse.move(5, 5);
    await tast.getByRole("button", { name: "Flere valg" }).focus();
    await tast.keyboard.press("Enter");
    await tast.waitForSelector(".logg-meny [role=menuitem]:focus-visible");
    const fokus = await bakgrunn(tast);
    assert.notEqual(fokus, "rgba(0, 0, 0, 0)");
    await over(tast);
    assert.match((await menyKlasse(tast))!, /sperret/);
    assert.equal(await bakgrunn(tast), fokus);
  } finally {
    await tast.close();
  }
});

/* ---------- «Gi Leiv full tilgang?» ---------- */

test("«Gi full tilgang» bruker sperren", () => {
  const kilde = fs.readFileSync(new URL("../ui/src/komponenter/samtale/Komponist.tsx", import.meta.url), "utf8");
  const dialog = kilde.slice(kilde.indexOf("export function FullTilgangDialog"), kilde.indexOf("</Modal>", kilde.indexOf("export function FullTilgangDialog")));
  assert.match(dialog, /onClick=\{\(e\) => sperre\.godta\(e\) && bekreft\(\)\}/);
  assert.ok(!/onClick=\{bekreft\}/.test(dialog), "bekreft uten sperre");
});

test("«Gi full tilgang» virker ikke rett etter at dialogen åpnet seg, heller ikke med et dobbeltklikk", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne("tilgang");
  try {
    const knapp = s.locator(".kp-fulltilgang-gi");
    assert.equal(await knapp.getAttribute("aria-disabled"), "true");
    assert.match((await knapp.getAttribute("class"))!, /sperret/);
    const r = (await knapp.boundingBox())!;
    const p = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    // Det andre klikket i et dobbeltklikk som åpnet dialogen, og et raskt klikk til.
    await s.mouse.move(p.x, p.y);
    await s.mouse.down({ clickCount: 2 });
    await s.mouse.up({ clickCount: 2 });
    await vent(200);
    await s.mouse.click(p.x, p.y);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    assert.equal(await knapp.getAttribute("aria-disabled"), null);
    await s.mouse.click(p.x, p.y);
    assert.deepEqual(await svarene(s), ["full"]);
  } finally {
    await s.close();
  }
});

test("«Gi full tilgang» lyser ikke opp under pekeren mens sperren varer", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne("tilgang", "reduce");
  const filter = () => s.evaluate(() => getComputedStyle(document.querySelector(".kp-fulltilgang-gi")!).filter);
  try {
    const knapp = s.locator(".kp-fulltilgang-gi");
    await knapp.hover();
    await vent(30);
    assert.match((await knapp.getAttribute("class"))!, /sperret/);
    assert.equal(await filter(), "none");
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.move(5, 5);
    await knapp.hover();
    await vent(30);
    assert.doesNotMatch((await knapp.getAttribute("class"))!, /sperret/);
    assert.notEqual(await filter(), "none");
  } finally {
    await s.close();
  }
});

test("«Gi full tilgang» virker ikke rett etter at knappen flyttet seg", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne("tilgang");
  try {
    const knapp = s.locator(".kp-fulltilgang-gi");
    await vent(KLIKKSPERRE_MS + 200);
    assert.equal(await knapp.getAttribute("aria-disabled"), null);
    await s.evaluate(() => Object.assign((document.querySelector(".kp-fulltilgang-gi") as HTMLElement).style, { position: "relative", top: "40px" }));
    const r = (await knapp.boundingBox())!;
    await s.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await vent(50);
    assert.deepEqual(await svarene(s), []);
    await vent(KLIKKSPERRE_MS + 100);
    await s.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    assert.deepEqual(await svarene(s), ["full"]);
  } finally {
    await s.close();
  }
});
