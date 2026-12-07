/**
 * Motoren i nettleseren (Chromium via Playwright, render-siden ui/snutt.html fra Vite):
 * - tegn(t) direkte gir samme bilde, piksel for piksel, som tegn(t) etter at 0..t er tegnet.
 * - Begge eksempelfilmene gir ingen røde merker for tekst- og regiprimitivene. Primitiver som
 *   ikke er laget ennå (eller som vises som grå bokser med ?uten=), telles som «mangler».
 * - Fontene er lastet før ankerne måles, og smal visning flytter bildeteksten ut av scenen.
 * - Kontaktarket (scripts/snutt-kontaktark.mjs) gir kode 0 og en PNG.
 * Hoppes over når Chromium ikke finnes (for eksempel i CI uten nettlesere).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PRIMITIVTYPER } from "../ui/src/snutt/format.ts";

const rot = path.resolve(import.meta.dirname, "..");
const FIXTURES = ["oppdrag-og-godkjenning", "figur-fra-regneark"];
const A1 = new Set(["tittelkort", "sluttkort", "personkort", "tidshopp", "bildetekst", "utsagn", "tekst", "ikon", "steg", "sjekkliste", "stempel", "gruppe", "utheving", "pil"]);
const IKKE_A1 = PRIMITIVTYPER.filter((t) => !A1.has(t)).join(",");

type Side = import("playwright-core").Page;
type Info = { varighet: number; scener: { start: number; slutt: number }[]; klikk: { t: number }[]; feil: { tekst: string }[]; mangler: unknown[] };

const { startServer, startNettleser } = (await import("../scripts/snutt-kontaktark.mjs")) as {
  startServer(ui: string | null): Promise<{ adresse: string; stopp(): Promise<void> }>;
  startNettleser(): Promise<import("playwright-core").Browser>;
};

let server: { adresse: string; stopp(): Promise<void> } | null = null;
let nettleser: import("playwright-core").Browser | null = null;
let hopp: string | false = false;
try {
  nettleser = await startNettleser();
  server = await startServer(null);
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${(e as Error).message.split("\n")[0]}`;
}
after(async () => {
  await nettleser?.close().catch(() => {});
  await server?.stopp().catch(() => {});
});

async function apne(fixture: string, valg: { uten?: string; bredde?: number; tema?: string; skala?: number } = {}): Promise<{ side: Side; info: Info }> {
  const ctx = await nettleser!.newContext(
    valg.bredde ? { viewport: { width: valg.bredde, height: 844 }, deviceScaleFactor: 1 } : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: valg.skala ?? 0.5 },
  );
  const side = await ctx.newPage();
  const feil: string[] = [];
  side.on("pageerror", (e) => feil.push(e.message));
  await side.addInitScript((j) => {
    (window as unknown as { __SNUTT__: string }).__SNUTT__ = j;
  }, fs.readFileSync(path.join(rot, "test/fixtures/snutter", `${fixture}.json`), "utf8"));
  const q = new URLSearchParams({ modus: "render", tema: valg.tema ?? "lys" });
  if (valg.uten) q.set("uten", valg.uten);
  if (valg.bredde) q.set("bredde", String(valg.bredde));
  await side.goto(`${server!.adresse}snutt.html?${q}`, { waitUntil: "load", timeout: 120000 });
  const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as Info;
  assert.deepEqual(feil, [], `Feil på render-siden: ${feil.join(" | ")}`);
  return { side, info };
}

const tegn = (side: Side, t: number) => side.evaluate((t) => (window as unknown as { tegn(t: number): void }).tegn(t), t);

/** Tidspunkter som treffer overganger, klikk og scener. */
function tider(info: Info): number[] {
  const ut = new Set<number>();
  for (let t = 0.4; t < info.varighet; t += 4.7) ut.add(Math.round(t * 100) / 100);
  for (const s of info.scener) if (s.start > 0) ut.add(Math.round((s.start + 0.3) * 100) / 100);
  for (const k of info.klikk) ut.add(Math.round((k.t + 0.05) * 100) / 100);
  ut.add(info.varighet);
  return [...ut].sort((a, b) => a - b);
}

/** Tilstanden til alt som vises i scenen: stil, klasser (sortert), tekst, svg-attributter og rulling. */
const synligTilstand = (side: Side) =>
  side.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".sn-scene *")]
      .filter((e) => e.checkVisibility())
      .map((e) =>
        [
          [...e.classList].sort().join(" "),
          e.getAttribute("style") ?? "",
          e.getAttribute("d") ?? "",
          e.getAttribute("transform") ?? "",
          e.childElementCount ? "" : e.textContent,
          e.scrollTop || e.scrollLeft ? `${e.scrollTop},${e.scrollLeft}` : "",
        ].join("|"),
      ),
  );

/**
 * Tegner hvert tidspunkt to ganger på samme side: først bilde for bilde (30 per sekund) fra 0, så ved å hoppe
 * rett dit, baklengs og etter slutten først. Gir bildene og tilstanden for begge rundene.
 */
async function toRunder(side: Side, info: Info, medBilder: boolean) {
  const mal = tider(info);
  const sekvens: { bilde?: Buffer; dom: string[] }[] = [];
  let forrige = 0;
  for (const t of mal) {
    await side.evaluate(
      ([fra, til]) => {
        const w = window as unknown as { tegn(t: number): void };
        for (let x = fra; x < til; x += 1 / 30) w.tegn(x);
        w.tegn(til);
      },
      [forrige, t],
    );
    forrige = t;
    sekvens.push({ bilde: medBilder ? await side.screenshot({ type: "png" }) : undefined, dom: await synligTilstand(side) });
  }
  await tegn(side, info.varighet);
  const direkte: { bilde?: Buffer; dom: string[] }[] = new Array(mal.length);
  for (let i = mal.length - 1; i >= 0; i--) {
    await tegn(side, mal[i]);
    direkte[i] = { bilde: medBilder ? await side.screenshot({ type: "png" }) : undefined, dom: await synligTilstand(side) };
  }
  return { mal, sekvens, direkte };
}

for (const fixture of FIXTURES) {
  test(`${fixture}: tegn(t) direkte = tegn(t) etter 0..t, piksel for piksel (motoren, tekst og regi)`, { skip: hopp }, async () => {
    // Full oppløsning som ved eksport. (Ved deviceScaleFactor 0,5 kan Chromium rastrere fliskanter litt ulikt.)
    const { side, info } = await apne(fixture, { skala: 1, uten: IKKE_A1 });
    const r = await toRunder(side, info, true);
    const ulike = r.mal.filter((_, i) => !r.sekvens[i].bilde!.equals(r.direkte[i].bilde!));
    assert.deepEqual(ulike, [], `Ulike bilder ved ${ulike.join(", ")} s`);
    const uliktDom = r.mal.filter((_, i) => JSON.stringify(r.sekvens[i].dom) !== JSON.stringify(r.direkte[i].dom));
    assert.deepEqual(uliktDom, [], `Ulik tilstand ved ${uliktDom.join(", ")} s`);
    await side.context().close();
  });

  test(`${fixture}: samme tilstand i alt som vises, med alle primitivene som finnes`, { skip: hopp }, async () => {
    const { side, info } = await apne(fixture, { skala: 1 });
    const r = await toRunder(side, info, false);
    const ulike = r.mal.filter((_, i) => JSON.stringify(r.sekvens[i].dom) !== JSON.stringify(r.direkte[i].dom));
    const forste = ulike.length ? r.mal.indexOf(ulike[0]) : -1;
    const forskjell = forste >= 0 ? r.sekvens[forste].dom.find((x, j) => x !== r.direkte[forste].dom[j]) : "";
    assert.deepEqual(ulike, [], `Ulik tilstand ved ${ulike.join(", ")} s (${forskjell})`);
    await side.context().close();
  });

  test(`${fixture}: ingen røde merker for tekst- og regiprimitivene`, { skip: hopp }, async () => {
    const { side, info } = await apne(fixture, { uten: IKKE_A1 });
    assert.deepEqual(info.feil.map((f) => f.tekst), []);
    assert.ok(info.mangler.length > 0, "primitivene som ikke er med, telles som «mangler»");
    for (let t = 0.5; t < info.varighet; t += 1.5) {
      const funn = (await side.evaluate((t) => (window as unknown as { snuttSjekk(t: number): { tekst: string }[] }).snuttSjekk(t), t)) as { tekst: string }[];
      assert.deepEqual(funn.map((f) => f.tekst), [], `ved ${t} s`);
    }
    await side.context().close();
  });
}

test("ankerne måles etter at fontene er lastet, og plakaten er tegnet når klar", { skip: hopp }, async () => {
  const { side } = await apne("oppdrag-og-godkjenning", { uten: IKKE_A1 });
  const r = await side.evaluate(() => ({
    inter: document.fonts.check('700 84px "Inter Variable"'),
    mono: document.fonts.check('400 24px "IBM Plex Mono"'),
    tittel: document.querySelector(".sn-kn-tittel")?.textContent,
    synlig: getComputedStyle(document.querySelector('.sn-scenelag[data-scene="tittel"]')!).display,
  }));
  assert.deepEqual(r, { inter: true, mono: true, tittel: "Fra notater til referat", synlig: "block" });
  await side.context().close();
});

test("smal visning: bildeteksten står i tekstlinjen under bildet, ikke i scenen", { skip: hopp }, async () => {
  const { side } = await apne("oppdrag-og-godkjenning", { uten: IKKE_A1, bredde: 390 });
  await tegn(side, 7);
  const r = await side.evaluate(() => ({
    linje: document.querySelector(".sn-render-tekstlinje")?.textContent,
    iScenen: [...document.querySelectorAll<HTMLElement>('.sn-el[data-type="bildetekst"]')].some((e) => e.style.display !== "none"),
    skala: getComputedStyle(document.querySelector('.sn-scenelag[data-scene="app"] .sn-verden')!).transform,
  }));
  assert.equal(r.linje, "Skriv oppdraget med dine egne ord.");
  assert.equal(r.iScenen, false);
  assert.match(r.skala, /^matrix\(1\.(1|4|5)/, "verden er skalert (smal 1,1 × kamera)");
  await side.context().close();
});

/** En film med feil med vilje: ukjent type, manglende anker, tekst som flyter over, lang bildetekst, utenfor scenen og bom. */
const FEILFILM = {
  format: 1,
  id: "feil-med-vilje",
  tittel: "Feil med vilje",
  beskrivelse: "Røde merker.",
  varighet: 60,
  kapitler: [{ start: 0, tittel: "Feil" }, { start: 30, tittel: "Mer" }],
  scener: [
    {
      id: "a",
      varighet: 60,
      alt: "Feil.",
      elementer: [
        { type: "bildetkst", tekst: "Skrivefeil i typen." },
        { type: "sjekkliste", id: "liste", plass: [160, 140, 600, 300], punkter: [{ t: 0.5, tekst: "Én", merke: "hake" }] },
        { type: "tekst", id: "lang", plass: [900, 140, 300, 80], tekst: "Denne teksten er altfor lang for den lille boksen den står i, og den flyter over kanten.", stil: "brodtekst" },
        { type: "utheving", mal: "liste.punkt:9", fra: 1, til: 5 },
        { type: "bildetekst", fra: 6, til: 20, tekst: "Dette er en svært lang bildetekst med veldig mange ord som absolutt ikke får plass på to linjer i bildet, og som derfor bryter regelen om høyst to linjer." },
        { type: "tekst", id: "ute", plass: [1700, 900, 400, 100], tekst: "Utenfor", fra: 21 },
      ],
      peker: [{ t: 3, mal: "liste.punkt:0", forskyvning: [500, 0], handling: "klikk" }],
    },
  ],
};

test("kontaktarket: kode 0 og PNG for eksempelfilmene, kode 1 og røde merker for feil", { skip: hopp, timeout: 180000 }, async () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ark-"));
  const feilfil = path.join(ut, "feil-med-vilje.json");
  fs.writeFileSync(feilfil, JSON.stringify(FEILFILM));
  try {
    const kjor = promisify(execFile)(process.execPath, [path.join(rot, "scripts/snutt-kontaktark.mjs"), ...FIXTURES, feilfil, "--tider", "2,10,22", "--uten", IKKE_A1, "--ut", ut], { cwd: rot, timeout: 170000 });
    const svar = await kjor.then(
      () => assert.fail("skulle gitt kode 1"),
      (e: { code: number; stdout: string }) => e,
    );
    assert.equal(svar.code, 1);
    assert.match(svar.stdout, /oppdrag-og-godkjenning\.json: 3 bilder, ingen røde merker\. Mangler: leivVindu/);
    assert.match(svar.stdout, /figur-fra-regneark\.json: 3 bilder, ingen røde merker\./);
    for (const f of FIXTURES) {
      assert.ok(fs.statSync(path.join(ut, `${f}-kontaktark.png`)).size > 50000);
      assert.equal(JSON.parse(fs.readFileSync(path.join(ut, `${f}-kontaktark.json`), "utf8")).roder, 0);
    }
    const rapport = JSON.parse(fs.readFileSync(path.join(ut, "feil-med-vilje-kontaktark.json"), "utf8")) as { roder: number; feil: string[] };
    const alle = rapport.feil.join("\n");
    assert.match(alle, /Ukjent elementtype «bildetkst» i scenen «a»\. Mente du «bildetekst»\?/);
    assert.match(alle, /Fant ikke ankeret «liste\.punkt:9» i scenen «a» \(utheving ved 1 s\)\. Mente du «liste\.punkt:0»\?/);
    assert.match(alle, /Pekeren bommer på «liste\.punkt:0» ved 3 s i scenen «a»/);
    assert.match(alle, /tekst «lang» er større enn plassen sin/);
    assert.match(alle, /Bildeteksten går over [3-9] linjer \(høyst 2\)/);
    assert.match(alle, /tekst «ute» går 180 sp utenfor scenen/);
    assert.ok(rapport.roder >= 6);
  } finally {
    fs.rmSync(ut, { recursive: true, force: true });
  }
});

/* ---------- Katalogfilmene (også tilleggene): hopp og spilling gir samme tilstand ---------- */

/** Stilen med deklarasjonene sortert: rekkefølgen settStil() traff dem i, betyr ikke noe for bildet. */
const normalTilstand = (side: Side) =>
  side.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".sn-scene *")]
      .filter((e) => e.checkVisibility())
      .map((e) =>
        [
          [...e.classList].sort().join(" "),
          (e.getAttribute("style") ?? "").split(";").map((x) => x.trim()).filter(Boolean).sort().join("; "),
          e.getAttribute("d") ?? "",
          e.getAttribute("transform") ?? "",
          e.childElementCount ? "" : e.textContent,
        ].join("|"),
      ),
  );

const KATALOG = process.env.LEIV_KATALOG;
/** Katalogfilmene i LEIV_KATALOG (en mappe utenfor repoet): alle primitivene, også tilleggene. */
const KATALOGFILMER = KATALOG && fs.existsSync(KATALOG)
  ? fs.readdirSync(KATALOG).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort()
  : ["tillegg-leiv1", "tillegg-leiv2", "tillegg-data"];
for (const navn of KATALOGFILMER) {
  const fil = KATALOG ? path.join(KATALOG, `${navn}.json`) : "";
  const utenFil = !KATALOG ? "Sett LEIV_KATALOG til mappen med katalogfilmene." : !fs.existsSync(fil) ? `Fant ikke ${fil}.` : false;
  test(`katalogfilmen ${navn}: tegn(t) direkte gir samme tilstand som spilling fra 0`, { skip: hopp || utenFil, timeout: 240000 }, async () => {
    const ctx = await nettleser!.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 });
    const side = await ctx.newPage();
    const feil: string[] = [];
    side.on("pageerror", (e) => feil.push(e.message));
    await side.addInitScript((j) => {
      (window as unknown as { __SNUTT__: string }).__SNUTT__ = j;
    }, fs.readFileSync(fil, "utf8"));
    await side.goto(`${server!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
    const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as Info;
    assert.deepEqual(feil, []);
    const mal = new Set<number>();
    for (let t = 0.3; t < info.varighet; t += 1.3) mal.add(Math.round(t * 100) / 100);
    for (const k of info.klikk) for (const d of [0.05, 0.3]) mal.add(Math.round((k.t + d) * 100) / 100);
    const tider = [...mal].filter((t) => t <= info.varighet).sort((a, b) => a - b);
    const sekvens: string[][] = [];
    let forrige = 0;
    for (const t of tider) {
      await side.evaluate(
        ([fra, til]) => {
          const w = window as unknown as { tegn(t: number): void };
          for (let x = fra; x < til; x += 1 / 30) w.tegn(x);
          w.tegn(til);
        },
        [forrige, t],
      );
      forrige = t;
      sekvens.push(await normalTilstand(side));
    }
    await tegn(side, info.varighet);
    const ulike: string[] = [];
    for (let i = tider.length - 1; i >= 0; i--) {
      await tegn(side, tider[i]);
      const dom = await normalTilstand(side);
      if (JSON.stringify(dom) !== JSON.stringify(sekvens[i])) {
        const j = dom.findIndex((x, k) => x !== sekvens[i][k]);
        ulike.push(`${tider[i]} s: «${sekvens[i][j]}» ≠ «${dom[j]}»`);
      }
    }
    assert.deepEqual(ulike, []);
    await ctx.close();
  });
}

/* ---------- Pekeren sikter på noe som er rullet ut av vinduet ---------- */

test("rødt merke når pekeren sikter på noe som er rullet ut av syne, men ikke når det vises", { skip: hopp, timeout: 120000 }, async () => {
  const skjema = { fra: 0, navn: "Morgenoversikt", oppdrag: "Les e-posten min.", tidsplan: { type: "ukentlig", dager: [1, 2, 3, 4, 5], klokkeslett: "07:30" }, forhandsvisning: "Hverdager kl. 07.30", tilgang: "filer", lagre: 11 };
  const snutt = {
    format: 1, id: "skjult-anker", tittel: "Skjult anker", beskrivelse: "Pekeren sikter under kanten av vinduet.", varighet: 60,
    kapitler: [{ start: 0, tittel: "En" }, { start: 30, tittel: "To" }],
    scener: [{
      id: "a", varighet: 60, alt: "Planlagt med skjemaet.",
      peker: [{ t: 2, mal: "app.skjema.navn" }, { t: 4, mal: "app.skjema.tilgang:filer" }],
      elementer: [{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "planlagt", skjema } }] }],
    }],
  };
  const ctx = await nettleser!.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 });
  const side = await ctx.newPage();
  await side.addInitScript((j) => {
    (window as unknown as { __SNUTT__: string }).__SNUTT__ = j;
  }, JSON.stringify(snutt));
  await side.goto(`${server!.adresse}snutt.html?modus=render&tema=lys`, { waitUntil: "load", timeout: 120000 });
  const info = (await side.evaluate(() => (window as unknown as { klar: Promise<unknown> }).klar)) as Info;
  const skjult = info.feil.map((f) => f.tekst).filter((t) => /skjult/.test(t));
  assert.deepEqual(skjult, ["Ankeret «app.skjema.tilgang:filer» er skjult (rullet ut av syne eller klippet) i scenen «a» (peker ved 4 s)."]);
  await ctx.close();
});
