/**
 * Vilkårssiden (ui/src/sider/Vilkar.tsx) i en ekte Chromium med Leivs egne stilark og et falskt /api/vilkar: fokus på
 * overskriften, knappen som er låst til boksen er krysset av, POST med versjonen siden viste, 409 når vilkårene er endret
 * i mellomtiden, tastaturet i området med teksten, smal skjerm og lesevisningen fra Innstillinger.
 * Uten Chromium hoppes testene over. Reglene og kildeteksten prøves i ui-vilkar.test.ts.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROT = path.join(import.meta.dirname, "..");
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-"));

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

const STIL = ["tokens.css", "grunn.css", "sider.css", "veiviser.css", "vilkar.css"].map((f) => fs.readFileSync(path.join(ROT, "ui/src/stiler", f), "utf8")).join("\n");
const TEKST = fs.readFileSync(path.join(ROT, "BRUKERVILKAR.md"), "utf8");

/**
 * Siden med et falskt API. `window.__kall` samler kallene, `window.__oppdatert` teller oppdater(). Med `window.__endre`
 * er vilkårene endret (versjon «v2») når siden sender «v1», som når de endres mens siden er åpen.
 */
let bunt: string | null = null;
async function bygg(): Promise<string> {
  if (bunt) return bunt;
  const esbuild = await import("esbuild");
  fs.writeFileSync(
    path.join(mappe, "inngang.tsx"),
    `import { createElement as h } from "react";
     import { createRoot } from "react-dom/client";
     import { Vilkar } from ${JSON.stringify(path.join(ROT, "ui/src/sider/Vilkar.tsx"))};
     const w = window as any;
     w.__kall = [];
     w.__oppdatert = 0;
     const tekster: Record<string, string> = { v1: ${JSON.stringify(TEKST)}, v2: "# Brukervilkår for Leiv\\n\\nNy tekst i versjon 2.\\n" };
     let gjeldende = "v1";
     const svar = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
     w.fetch = async (url: string, init: RequestInit = {}) => {
       const metode = init.method ?? "GET";
       w.__kall.push({ url: String(url), metode, kropp: typeof init.body === "string" ? init.body : "" });
       if (url === "/api/vilkar" && metode === "GET") return svar({ versjon: gjeldende, tekst: tekster[gjeldende], godtatt: false });
       if (url === "/api/vilkar" && metode === "POST") {
         if (w.__endre) gjeldende = "v2";
         const { versjon } = JSON.parse(String(init.body));
         if (versjon !== gjeldende) return svar({ feil: "Vilkårene er endret. Les dem på nytt.", kode: "vilkar-versjon" }, 409);
         return svar({ versjon, tekst: tekster[versjon], godtatt: true, godtattDato: new Date().toISOString() });
       }
       return svar({ feil: "Ukjent rute" }, 404);
     };
     const rot = createRoot(document.getElementById("plass")!);
     rot.render(w.__modus === "les"
       ? h(Vilkar, { modus: "les", lukk: () => { w.__lukket = true; } })
       : h(Vilkar, { modus: "godta", status: { konfig: { oppsettFullfort: !!w.__fullfort } } as any, oppdater: async () => { w.__oppdatert++; } }));`,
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
    loader: { ".woff": "empty", ".woff2": "empty", ".ttf": "empty", ".png": "empty", ".webp": "empty" },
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

async function apne(valg: { modus?: "godta" | "les"; endre?: boolean; fullfort?: boolean; bredde?: number } = {}): Promise<Side> {
  const kode = await bygg();
  const s = await nettleser!.newPage({ viewport: { width: valg.bredde ?? 1000, height: 700 }, reducedMotion: "reduce" });
  const oppsett = `window.__modus = ${JSON.stringify(valg.modus ?? "godta")}; window.__endre = ${!!valg.endre}; window.__fullfort = ${!!valg.fullfort};`;
  await s.setContent(`<!doctype html><html lang="nb"><head><meta charset="utf-8"><style>${STIL} html, body, #plass { height: 100%; margin: 0; }</style></head><body><div id="plass"></div>
<script>${oppsett}</script><script>${kode.replace(/<\/script/gi, "<\\/script")}</script></body></html>`);
  await s.waitForSelector(".vk-tekst[role=region]");
  return s;
}

type Kall = { url: string; metode: string; kropp: string };
const kallene = (s: Side) => s.evaluate(() => (window as unknown as { __kall: Kall[] }).__kall.slice());
const poster = async (s: Side) => (await kallene(s)).filter((k) => k.metode === "POST").map((k) => JSON.parse(k.kropp) as unknown);
const oppdatert = (s: Side) => s.evaluate(() => (window as unknown as { __oppdatert: number }).__oppdatert);
const aktiv = (s: Side) => s.evaluate(() => {
  const e = document.activeElement;
  return e ? `${e.tagName.toLowerCase()}${e.getAttribute("role") ? `[${e.getAttribute("role")}]` : ""}${e instanceof HTMLInputElement ? `[${e.type}]` : ""}` : "";
});
const vent = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function ventPa(f: () => Promise<boolean>, ms = 5000) {
  const slutt = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > slutt) throw new Error("Tidsavbrudd");
    await vent(20);
  }
}

test("fokus på overskriften, hele teksten i området, og knappen er låst til boksen er krysset av", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    assert.equal(await s.evaluate(() => document.activeElement?.textContent), "Brukervilkår for Leiv");
    assert.equal(await s.locator("h1").count(), 1, "overskriften i teksten står ikke to ganger");
    const omrade = s.locator(".vk-tekst[role=region]");
    assert.equal(await omrade.getAttribute("aria-label"), "Vilkårene");
    assert.match((await omrade.textContent()) ?? "", /2\. Aldersgrense[\s\S]*18 år eller eldre/);
    assert.equal(await s.locator("h2").count(), (TEKST.match(/^## /gm) ?? []).length, "alle avsnittene");

    const boks = s.getByRole("checkbox", { name: "Jeg har lest vilkårene, godtar dem og er 18 år eller eldre." });
    const knapp = s.getByRole("button", { name: "Godta og fortsett" });
    assert.equal(await boks.isChecked(), false);
    assert.equal(await knapp.isDisabled(), true);
    await knapp.click({ force: true });
    await vent(100);
    assert.deepEqual(await poster(s), [], "ingen POST før boksen er krysset av");

    await boks.check();
    assert.equal(await knapp.isDisabled(), false);
    await boks.uncheck();
    assert.equal(await knapp.isDisabled(), true);

    await boks.check();
    await knapp.click();
    await ventPa(async () => (await oppdatert(s)) === 1);
    assert.deepEqual(await poster(s), [{ versjon: "v1" }], "POST sender versjonen siden viste");
    assert.equal(await s.getByText("Leiv kan ikke brukes uten at du godtar vilkårene.").count(), 1);
    assert.equal(await s.getByText("Vilkårene er nye eller endret.", { exact: false }).count(), 0);
  } finally {
    await s.close();
  }
});

test("tastaturet: Tab til teksten, Page Down og End ruller den, mellomrom krysser av og Enter godtar", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne();
  try {
    await s.keyboard.press("Tab");
    assert.equal(await aktiv(s), "div[region]");
    const topp = () => s.locator(".vk-tekst").evaluate((e) => ({ topp: e.scrollTop, maks: e.scrollHeight - e.clientHeight }));
    assert.ok((await topp()).maks > 0, "teksten er høyere enn området");
    await s.keyboard.press("PageDown");
    await ventPa(async () => (await topp()).topp > 0);
    await s.keyboard.press("End");
    await ventPa(async () => {
      const t = await topp();
      return t.topp >= t.maks - 1;
    });

    await s.getByRole("checkbox").focus();
    await s.keyboard.press("Space");
    assert.equal(await s.getByRole("checkbox").isChecked(), true);
    await s.keyboard.press("Tab");
    assert.equal(await s.evaluate(() => document.activeElement?.textContent), "Godta og fortsett");
    await s.keyboard.press("Enter");
    await ventPa(async () => (await oppdatert(s)) === 1);
    assert.deepEqual(await poster(s), [{ versjon: "v1" }]);
  } finally {
    await s.close();
  }
});

test("409: vilkårene er endret mens siden var åpen – ny tekst, kort melding, boksen tom og ny godkjenning med den nye versjonen", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne({ endre: true });
  try {
    await s.getByRole("checkbox").check();
    await s.getByRole("button", { name: "Godta og fortsett" }).click();
    await s.getByRole("alert").filter({ hasText: "Vilkårene er endret. Les dem på nytt." }).waitFor();
    await s.getByText("Ny tekst i versjon 2.").waitFor();
    assert.equal(await oppdatert(s), 0, "status oppdateres ikke når godkjenningen ble avvist");
    assert.equal(await s.getByRole("checkbox").isChecked(), false);
    assert.equal(await s.getByRole("button", { name: "Godta og fortsett" }).isDisabled(), true);
    assert.equal((await kallene(s)).filter((k) => k.metode === "GET" && k.url === "/api/vilkar").length, 2, "teksten er hentet på nytt");
    assert.equal(await aktiv(s), "div[region]", "fokus på den nye teksten");

    await s.getByRole("checkbox").check();
    await s.getByRole("button", { name: "Godta og fortsett" }).click();
    await ventPa(async () => (await oppdatert(s)) === 1);
    assert.deepEqual(await poster(s), [{ versjon: "v1" }, { versjon: "v2" }]);
  } finally {
    await s.close();
  }
});

test("har brukeren godtatt en eldre versjon, står linjen om nye eller endrede vilkår under overskriften", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne({ fullfort: true });
  try {
    const linje = s.locator("h1 + p");
    assert.equal(await linje.textContent(), "Vilkårene er nye eller endret. Les dem og godta dem for å fortsette.");
  } finally {
    await s.close();
  }
});

test("smal skjerm: ingenting stikker ut på siden, og knappen kan nås", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne({ bredde: 360 });
  try {
    const mal = await s.locator(".vv-rull").evaluate((e) => ({ bredde: e.scrollWidth, synlig: e.clientWidth }));
    assert.ok(mal.bredde <= mal.synlig, `${mal.bredde} > ${mal.synlig}`);
    await s.getByRole("checkbox").check();
    const knapp = s.getByRole("button", { name: "Godta og fortsett" });
    await knapp.scrollIntoViewIfNeeded();
    const boks = await knapp.boundingBox();
    assert.ok(boks && boks.x >= 0 && boks.x + boks.width <= 360, "knappen står innenfor vinduet");
    await knapp.click();
    await ventPa(async () => (await oppdatert(s)) === 1);
  } finally {
    await s.close();
  }
});

test("lesevisningen (Innstillinger): teksten i en dialog uten avkrysning, og Lukk lukker", { skip: hopp, timeout: 60_000 }, async () => {
  const s = await apne({ modus: "les" });
  try {
    const dialog = s.getByRole("dialog", { name: "Brukervilkår for Leiv" });
    assert.equal(await dialog.count(), 1);
    assert.equal(await s.getByRole("checkbox").count(), 0);
    assert.equal(await s.getByRole("button", { name: "Godta og fortsett" }).count(), 0);
    assert.match((await s.locator(".vk-tekst").textContent()) ?? "", /Aldersgrense/);
    assert.deepEqual(await poster(s), []);
    await s.locator(".modal-fot").getByRole("button", { name: "Lukk" }).click();
    assert.equal(await s.evaluate(() => (window as unknown as { __lukket?: boolean }).__lukket), true);
  } finally {
    await s.close();
  }
});
