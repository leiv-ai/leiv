/**
 * Render-siden for filmene (ui/snutt.html) i Chromium, med Vite som i kontaktarket:
 * - ?url= henter bare fra samme opprinnelse. En adresse på en annen vert eller port hentes ikke.
 * - Filmer fra ?url= og filvalget vises bare når valider() ikke finner feil. Gyldige filmer vises som før.
 * - Krokene til verktøyene (window.__SNUTT__) viser også en film med feil, men stilen på en markering blir aldri HTML.
 * Hoppes over når Chromium ikke finnes (for eksempel i CI uten nettlesere).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const rot = path.resolve(import.meta.dirname, "..");
const GYLDIG_FIL = path.join(rot, "test/fixtures/snutter/oppdrag-og-godkjenning.json");
const GYLDIG = fs.readFileSync(GYLDIG_FIL, "utf8");

/** Den gyldige filmen med en markering i det første svaret. `stil` er satt inn uendret. */
function medMarkering(stil: string): string {
  const s = JSON.parse(GYLDIG);
  s.scener[1].elementer[0].visninger[1].visning.meldinger[1].markeringer = [{ id: "m1", t: 12, tekst: "notatene", stil }];
  return JSON.stringify(s, null, 2);
}
/** En stil som ville kjørt skript (og telt opp window.__skript) om den ble HTML. */
const SKRIPTSTIL = `gul"><img src="data:," onerror="window.__skript=(window.__skript||0)+1"><span class="`;
const MED_FEIL = medMarkering(SKRIPTSTIL);

const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-render-kilder-"));
const filMedFeil = path.join(mappe, "film-med-feil.json");
fs.writeFileSync(filMedFeil, MED_FEIL);

type Side = import("playwright-core").Page;
const { startServer, startNettleser } = (await import("../scripts/snutt-kontaktark.mjs")) as {
  startServer(ui: string | null): Promise<{ adresse: string; stopp(): Promise<void> }>;
  startNettleser(): Promise<import("playwright-core").Browser>;
};

let vite: { adresse: string; stopp(): Promise<void> } | null = null;
let nettleser: import("playwright-core").Browser | null = null;
let hopp: string | false = false;
try {
  nettleser = await startNettleser();
  vite = await startServer(null);
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${(e as Error).message.split("\n")[0]}`;
}

// En annen opprinnelse (egen port) som gjerne deler filmen med alle (CORS). Teller forespørslene den får.
let forespurt = 0;
const annen = http.createServer((_req, res) => {
  forespurt++;
  res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
  res.end(MED_FEIL);
});
await new Promise<void>((r) => annen.listen(0, "127.0.0.1", () => r()));
const annenAdresse = `http://127.0.0.1:${(annen.address() as import("node:net").AddressInfo).port}`;

after(async () => {
  await nettleser?.close().catch(() => {});
  await vite?.stopp().catch(() => {});
  await new Promise<void>((r) => annen.close(() => r()));
  fs.rmSync(mappe, { recursive: true, force: true });
});

async function nySide(): Promise<{ side: Side; feil: string[] }> {
  const ctx = await nettleser!.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.5 });
  const side = await ctx.newPage();
  const feil: string[] = [];
  side.on("pageerror", (e) => feil.push(e.message));
  return { side, feil };
}

const melding = (side: Side) =>
  side.waitForFunction(() => document.querySelector(".sn-render-melding")?.textContent || null, null, { timeout: 120000 }).then((h) => h.jsonValue() as Promise<string>);
const skript = (side: Side) => side.evaluate(() => (window as unknown as { __skript?: number }).__skript ?? 0);
/** Tegner filmen sekund for sekund og gir klassene på markeringene som ble vist. */
const tegnAlt = (side: Side) =>
  side.evaluate(() => {
    const w = window as unknown as { tegn(t: number): void; snuttMotor?: { varighet: number } };
    const klasser = new Set<string>();
    for (let t = 0; t <= (w.snuttMotor?.varighet ?? 0); t += 0.5) {
      w.tegn(t);
      for (const el of document.querySelectorAll(".sn-lv-merk")) klasser.add(el.className);
    }
    return [...klasser];
  });

test("?url= til en annen opprinnelse hentes ikke", { skip: hopp }, async () => {
  for (const url of [`${annenAdresse}/film.json`, `//127.0.0.1:${new URL(annenAdresse).port}/film.json`]) {
    const { side } = await nySide();
    await side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys&url=${encodeURIComponent(url)}`, { waitUntil: "load", timeout: 120000 });
    assert.match(await melding(side), /^Filmen kan bare hentes fra samme vert og port som denne siden\.$/);
    assert.equal(await skript(side), 0);
    await side.context().close();
  }
  assert.equal(forespurt, 0, "den andre opprinnelsen fikk ingen forespørsel");
});

test("?url= som sender videre til en annen opprinnelse, hentes ikke, og feilen står på norsk", { skip: hopp }, async () => {
  const { side } = await nySide();
  const fra = `${vite!.adresse}videre/film.json`;
  await side.route(fra, (r) => r.fulfill({ status: 302, headers: { location: `${annenAdresse}/film.json` } }));
  await side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys&url=${encodeURIComponent(new URL(fra).pathname)}`, { waitUntil: "load", timeout: 120000 });
  assert.match(await melding(side), /^Filmen kunne ikke hentes\. Siden følger ikke videresendinger\.$/);
  assert.equal(await skript(side), 0);
  assert.equal(forespurt, 0, "den andre opprinnelsen fikk ingen forespørsel");
  await side.context().close();
});

/** En forespørsel til Vite med de hodene nettleseren ville sendt. */
function tilVite(sti: string, hoder: Record<string, string>) {
  return new Promise<{ status: number; tekst: string }>((resolve, reject) => {
    const r = http.request(new URL(sti, vite!.adresse), { headers: hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, tekst }));
    });
    r.on("error", reject);
    r.end();
  });
}

test("Vite under utvikling avviser lenker, rammer og henting fra andre nettsteder, men virker for egen side", { skip: hopp }, async () => {
  for (const sted of ["cross-site", "same-site"]) {
    for (const sti of ["/snutt.html?modus=render&url=/@fs/x.json", "/", `/@fs${GYLDIG_FIL}`]) {
      const r = await tilVite(sti, { "sec-fetch-site": sted, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
      assert.equal(r.status, 403, `${sti} ${sted}`);
      assert.equal(r.tekst, "Av sikkerhetshensyn åpnes ikke grensesnittet under utvikling fra andre nettsteder.");
    }
  }
  for (const hoder of [{ "sec-fetch-site": "none", "sec-fetch-mode": "navigate" }, { "sec-fetch-site": "same-origin" }, {}]) {
    const r = await tilVite("/snutt.html?modus=render", hoder);
    assert.equal(r.status, 200, JSON.stringify(hoder));
    assert.match(r.tekst, /<html/i);
  }
  // I en ekte nettleser: et annet nettsted sender brukeren til render-siden på Vite.
  const { side } = await nySide();
  const mal = `${vite!.adresse}snutt.html?modus=render&tema=lys&url=${encodeURIComponent(`/@fs${GYLDIG_FIL}`)}`;
  await side.route("https://ond.example/**", (r) => r.fulfill({ contentType: "text/html", body: `<a href="${mal}">film</a>` }));
  await side.goto("https://ond.example/", { waitUntil: "load" });
  const [svar] = await Promise.all([side.waitForResponse((s) => s.url().startsWith(`${vite!.adresse}snutt.html`)), side.click("a")]);
  assert.equal(svar.status(), 403);
  assert.equal(await side.evaluate(() => Boolean((window as unknown as { klar?: unknown }).klar)), false, "render-siden ble ikke lastet");
  await side.context().close();
});

test("?url= fra samme opprinnelse viser en gyldig film som før", { skip: hopp }, async () => {
  const { side, feil } = await nySide();
  await side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys&url=${encodeURIComponent(`/@fs${GYLDIG_FIL}`)}`, { waitUntil: "load", timeout: 120000 });
  const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as { varighet: number; valider: { feil: unknown[] } };
  assert.equal(info.varighet, JSON.parse(GYLDIG).varighet);
  assert.deepEqual(info.valider.feil, []);
  assert.deepEqual(feil, []);
  await side.context().close();
});

test("filvalget viser ikke en film med feil, men en gyldig film vises som før", { skip: hopp }, async () => {
  const { side } = await nySide();
  await side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  await side.setInputFiles(".sn-render-slipp input", filMedFeil);
  const tekst = await melding(side);
  assert.match(tekst, /^Filmen vises ikke fordi den har feil: /);
  assert.match(tekst, /markeringer\[0\]\.stil/);
  assert.equal(await skript(side), 0);
  assert.equal(await side.evaluate(() => Boolean((window as unknown as { snuttMotor?: unknown }).snuttMotor)), false, "filmen ble ikke startet");
  await side.context().close();

  const ny = await nySide();
  await ny.side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  await ny.side.setInputFiles(".sn-render-slipp input", GYLDIG_FIL);
  const info = (await ny.side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as { varighet: number };
  assert.equal(info.varighet, JSON.parse(GYLDIG).varighet);
  assert.deepEqual(ny.feil, []);
  await ny.side.context().close();
});

test("verktøykroken viser filmen med feil (til kontaktarket), men stilen på markeringen blir aldri HTML", { skip: hopp }, async () => {
  const { side } = await nySide();
  await side.addInitScript((j) => ((window as unknown as { __SNUTT__: string }).__SNUTT__ = j), MED_FEIL);
  await side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as { valider: { feil: { sti: string }[] } };
  assert.ok(info.valider.feil.some((f) => /markeringer\[0\]\.stil$/.test(f.sti)), "feilen står i window.klar");
  const klasser = await tegnAlt(side);
  assert.ok(klasser.length > 0, "markeringen ble vist");
  for (const k of klasser) assert.match(k, /^sn-lv-merk gul(\s|$)/, k);
  assert.equal(await skript(side), 0, "ingen skript fra filmen kjørte");
  await side.context().close();

  // En gyldig stil vises som før.
  const ny = await nySide();
  await ny.side.addInitScript((j) => ((window as unknown as { __SNUTT__: string }).__SNUTT__ = j), medMarkering("stryk"));
  await ny.side.goto(`${vite!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  await ny.side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar);
  const gyldige = await tegnAlt(ny.side);
  assert.ok(gyldige.some((k) => /^sn-lv-merk stryk(\s|$)/.test(k)), gyldige.join(", "));
  await ny.side.context().close();
});
