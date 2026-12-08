#!/usr/bin/env node
/* =====================================================================
   Kontaktark for filmene (snuttene): et rutenett av stillbilder med tidskode, kapittel, scene og aktiv tekst,
   uten å spille video. Røde merker viser feil i akkurat det bildet. Motor.md 7.3.

   node scripts/snutt-kontaktark.mjs <id eller fil.json> … | --alle
        [--hvert 3]              ett bilde per 3 s (standard)
        [--tider 0,4.5,12.2]     faste tidspunkter i stedet
        [--kapitler]             bare stillbildene per kapittel (som redusert bevegelse, uten peker)
        [--klikk]                ett bilde 0,05 s før hvert klikk (kontroller at pekeren treffer og vises)
        [--tett 0.2]             tett skann uten bilder: snuttSjekk hvert 0,2 s gjennom hele filmen (standard,
                                 også med --alle). Funnene står i rapporten og på arket og gir kode 1. --tett 0 slår det av
        [--tema lys|mork|begge]  begge = lyst og mørkt side om side per tidspunkt (standard lys)
        [--mobil]                hele spilleren i 390 × 844 (deviceScaleFactor 3): scene, tekstlinje og kontroller
        [--overtittel «1 · Kom i gang»] [--teller «Film 1 av 2»]
        [--uten leivVindu,…]     vis typene som grå bokser, som om primitiven ikke var laget ennå
        [--ui mappe]             et bygget grensesnitt med snutt.html (for eksempel dist/ui). Standard: Vite fra kildekoden
        [--ut mappe]             standard ut/snutter

   Røde merker: manglende ankere, ukjent elementtype, tekst som flyter over, bildetekst over 2 linjer,
   element utenfor scenen, pekeren bommer på det den klikker på, pekeren, kameraet eller regien sikter på noe som er
   rullet ut av syne eller klippet bort, pekerspissen er skjult bak noe (elementsFromPoint), regi på tekst som ikke er
   skrevet ferdig, feil fra valider(), og feil primitivene melder. Det tette skannet finner også det som bare varer
   mellom to bilder. Gule merker: advarsler fra valider() og motoren (et kamerahold der ankeret flytter seg).
   Primitiver som ikke er laget ennå, vises som en grå boks med typenavnet og telles som «mangler» (ikke feil).

   Kode 0: ingen røde merker. Kode 1: røde merker. Kode 2: feil bruk eller noe som ikke kunne kjøres.
   ===================================================================== */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* ---------- Argumenter ---------- */

function lesArgumenter(argv) {
  const v = { filer: [], alle: false, hvert: 3, tider: null, kapitler: false, klikk: false, tema: "lys", mobil: false, tett: 0.2, ut: path.join(ROT, "ut", "snutter"), ui: process.env.LEIV_UI || null, overtittel: null, teller: null, uten: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const neste = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} trenger en verdi.`);
      return x;
    };
    if (a === "--alle") v.alle = true;
    else if (a === "--hvert") v.hvert = Number(neste());
    else if (a === "--tider") v.tider = neste().split(",").map((x) => Number(x.trim().replace(",", ".")));
    else if (a === "--kapitler") v.kapitler = true;
    else if (a === "--klikk") v.klikk = true;
    else if (a === "--tett") v.tett = Number(neste().replace(",", "."));
    else if (a === "--tema") v.tema = neste();
    else if (a === "--mobil") v.mobil = true;
    else if (a === "--ut") v.ut = path.resolve(neste());
    else if (a === "--ui") v.ui = path.resolve(neste());
    else if (a === "--overtittel") v.overtittel = neste();
    else if (a === "--teller") v.teller = neste();
    else if (a === "--uten") v.uten = neste();
    else if (a === "--hjelp" || a === "-h") v.hjelp = true;
    else if (a.startsWith("--")) throw new Error(`Ukjent valg ${a}. Se --hjelp.`);
    else v.filer.push(a);
  }
  if (!["lys", "mork", "begge"].includes(v.tema)) throw new Error("--tema må være lys, mork eller begge.");
  if (!(v.hvert > 0)) throw new Error("--hvert må være et tall over 0.");
  if (!(v.tett >= 0)) throw new Error("--tett må være 0 (av) eller et tall over 0, for eksempel 0.2.");
  if (v.tider && v.tider.some((t) => !Number.isFinite(t))) throw new Error("--tider må være tall skilt med komma.");
  return v;
}

const HJELP = `Bruk: node scripts/snutt-kontaktark.mjs <id eller fil.json> … | --alle
  --hvert 3 | --tider 0,4.5 | --kapitler | --klikk | --tema lys|mork|begge | --mobil | --tett 0.2 (0 = av)
  --overtittel «…» --teller «…» | --uten type,… | --ui dist/ui | --ut ut/snutter
Kode 0: ingen røde merker. Kode 1: røde merker. Kode 2: feil bruk.`;

/** Fila for en id (kurs/snutter, så test/fixtures/snutter) eller en sti. */
function finnFil(navn) {
  if (navn.endsWith(".json") || navn.includes("/") || navn.includes(path.sep)) return path.resolve(navn);
  for (const mappe of ["kurs/snutter", "test/fixtures/snutter"]) {
    const f = path.join(ROT, mappe, `${navn}.json`);
    if (fs.existsSync(f)) return f;
  }
  return path.join(ROT, "kurs/snutter", `${navn}.json`);
}

/* ---------- Server: Vite fra kildekoden, eller et bygget grensesnitt ---------- */

const TYPER = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".ico": "image/x-icon" };

export async function startServer(ui) {
  if (ui) {
    if (!fs.existsSync(path.join(ui, "snutt.html"))) throw new Error(`Fant ikke ${path.join(ui, "snutt.html")}. Kjør npm run bygg:ui først, eller dropp --ui (da brukes Vite).`);
    const server = http.createServer((req, res) => {
      const sti = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const fil = path.join(ui, path.normalize(sti).replace(/^([/\\])+/, ""));
      if (!fil.startsWith(ui) || !fs.existsSync(fil) || fs.statSync(fil).isDirectory()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": TYPER[path.extname(fil)] ?? "application/octet-stream" });
      fs.createReadStream(fil).pipe(res);
    });
    await new Promise((los) => server.listen(0, "127.0.0.1", los));
    return { adresse: `http://127.0.0.1:${server.address().port}/`, stopp: () => new Promise((los) => server.close(los)) };
  }
  const { createServer } = await import("vite");
  const server = await createServer({
    configFile: path.join(ROT, "ui", "vite.config.ts"),
    server: { port: 0, host: "127.0.0.1", strictPort: false, hmr: false },
    logLevel: "error",
    clearScreen: false,
  });
  await server.listen();
  const adresse = server.resolvedUrls?.local?.[0];
  if (!adresse) throw new Error("Vite startet ikke.");
  return { adresse, stopp: () => server.close() };
}

/** Chromium-utgaver Playwright har lastet ned (også andre versjoner enn den playwright-core venter), nyeste først. */
function nedlastedeChromium() {
  const mapper = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright"),
  ].filter((m) => m && m !== "0" && fs.existsSync(m));
  const kjor = {
    chromium_headless_shell: ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell", "chrome-headless-shell-win64/chrome-headless-shell.exe"],
    chromium: ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", "chrome-mac/Chromium.app/Contents/MacOS/Chromium", "chrome-win64/chrome.exe", "chrome-win/chrome.exe"],
  };
  const ut = [];
  for (const m of mapper) {
    for (const navn of fs.readdirSync(m)) {
      const treff = /^(chromium_headless_shell|chromium)-(\d+)$/.exec(navn);
      if (!treff) continue;
      for (const rel of kjor[treff[1]]) {
        const fil = path.join(m, navn, rel);
        if (fs.existsSync(fil)) ut.push({ fil, nr: Number(treff[2]), skall: treff[1] === "chromium_headless_shell" });
      }
    }
  }
  return ut.sort((a, b) => b.nr - a.nr || Number(b.skall) - Number(a.skall)).map((x) => x.fil);
}

/** Chromium: LEIV_CHROMIUM, ellers Playwrights egen, ellers en annen utgave Playwright har lastet ned. */
export async function startNettleser() {
  const { chromium } = await import("playwright-core");
  const args = ["--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb", "--hide-scrollbars"];
  const forsok = process.env.LEIV_CHROMIUM ? [process.env.LEIV_CHROMIUM] : [undefined, ...nedlastedeChromium()];
  let siste;
  for (const executablePath of forsok) {
    try {
      return await chromium.launch({ executablePath, args });
    } catch (e) {
      siste = e;
    }
  }
  throw new Error(`Fant ikke Chromium. Kjør npx playwright install chromium, eller sett LEIV_CHROMIUM. (${String(siste?.message).split("\n")[0]})`);
}

/* ---------- Hjelpere ---------- */

const tid = (s) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, "0").replace(".", ",")}`;
};
const sek = (s) => `${(Math.round(s * 10) / 10).toString().replace(".", ",")} s`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function kapittelVed(kapitler, t) {
  let i = 0;
  kapitler.forEach((k, j) => {
    if (t >= k.start) i = j;
  });
  return kapitler[i];
}
function sceneVed(scener, t) {
  let s = scener[0];
  for (const x of scener) if (t >= x.start) s = x;
  return s;
}

/** Tidspunktene for kontaktarket. */
function tidspunkter(info, v) {
  if (v.tider) return v.tider.filter((t) => t >= 0 && t <= info.varighet);
  if (v.kapitler) return info.kapitler.map((k) => k.stillbilde);
  if (v.klikk) return info.klikk.map((k) => Math.max(0, k.t - 0.05));
  const ut = [];
  for (let t = v.hvert / 2; t < info.varighet; t += v.hvert) ut.push(Math.round(t * 100) / 100);
  return ut;
}

/** Mangler gruppert per type: «leivVindu (1 element, 23 ankere)». */
function manglerTekst(mangler) {
  const per = new Map();
  for (const f of mangler) {
    const x = per.get(f.type) ?? { elementer: 0, ankere: 0 };
    if (f.art === "anker") x.ankere++;
    else x.elementer++;
    per.set(f.type, x);
  }
  return [...per].map(([type, x]) => `${type} (${x.elementer} ${x.elementer === 1 ? "element" : "elementer"}${x.ankere ? `, ${x.ankere} ${x.ankere === 1 ? "anker" : "ankere"}` : ""})`);
}

/* ---------- Bilder fra render-siden ---------- */

async function taBilder(nettleser, adresse, snuttTekst, v, tema) {
  const mobil = v.mobil;
  const ctx = await nettleser.newContext({
    viewport: mobil ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
    deviceScaleFactor: mobil ? 3 : 0.5,
    colorScheme: tema === "mork" ? "dark" : "light",
    reducedMotion: "no-preference",
  });
  const side = await ctx.newPage();
  const sidefeil = [];
  side.on("pageerror", (e) => sidefeil.push(e.message));
  await side.addInitScript((j) => {
    window.__SNUTT__ = j;
  }, snuttTekst);
  const q = new URLSearchParams({ modus: "render", tema });
  if (mobil) q.set("bredde", "390");
  if (v.overtittel) q.set("overtittel", v.overtittel);
  if (v.teller) q.set("teller", v.teller);
  if (v.uten) q.set("uten", v.uten);
  await side.goto(`${adresse}snutt.html?${q}`, { waitUntil: "load", timeout: 120000 });
  let info;
  try {
    info = await side.evaluate(() => window.klar);
  } catch (e) {
    await ctx.close();
    throw new Error(`Render-siden feilet: ${String(e.message).split("\n")[0]}${sidefeil.length ? ` (${sidefeil[0]})` : ""}`);
  }
  // Tett skann uten bilder (før stillbildemodusen slås på, så pekeren er med).
  // (Et eldre bygg uten snuttSkann, med --ui: skannet hoppes over.)
  const tett = v.tett > 0 ? await side.evaluate((steg) => (typeof window.snuttSkann === "function" ? window.snuttSkann(steg) : []), v.tett) : [];
  if (v.kapitler) await side.evaluate(() => window.snuttValg({ redusert: true, peker: false }));
  const bilder = [];
  for (const t of tidspunkter(info, v)) {
    const funn = await side.evaluate((t) => window.snuttSjekk(t), t);
    const tekst = await side.evaluate((t) => window.snuttTekst(t), t);
    const mal = mobil ? side.locator(".sn-render-spiller") : side;
    const bilde = await mal.screenshot({ type: "jpeg", quality: 88 });
    bilder.push({ t, funn, tekst, bilde: bilde.toString("base64") });
  }
  for (const f of sidefeil) info.feil.push({ niva: "feil", art: "bygg", tekst: `Feil på siden: ${f}`, scene: "" });
  await ctx.close();
  return { info, bilder, tett };
}

/* ---------- Arket (HTML som fotograferes) ---------- */

function lagArk(snutt, info, kjoringer, v, roder) {
  const begge = kjoringer.length > 1;
  const kolonner = begge ? 2 : 4;
  const fontfil = pathToFileURL(path.join(ROT, "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).href;
  const fontfil2 = pathToFileURL(path.join(ROT, "node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2")).href;
  const forste = kjoringer[0];
  // Alle feil motoren fant (ankere, ukjente typer, pekeren som bommer) står øverst, med tid når de har en.
  const feilGlobalt = info.feil.map((f) => ({ ...f, tekst: f.t === undefined ? f.tekst : `${tid(f.t)}: ${f.tekst}` }));
  const valFeil = info.valider.feil;
  const valAdv = info.valider.advarsler;
  const motorAdv = (info.advarsler ?? []).map((f) => (f.t === undefined ? f.tekst : `${tid(f.t)}: ${f.tekst}`));
  // Funn fra det tette skannet som ingen av bildene på arket viser (de varer kortere enn bildetakten).
  const iBildene = new Set(kjoringer.flatMap((kj) => kj.bilder.flatMap((b) => b.funn.map((f) => `${kj.tema}|${f.tekst}`))));
  const tettFunn = kjoringer.flatMap((kj) => kj.tett.filter((f) => !iBildene.has(`${kj.tema}|${f.tekst}`)).map((f) => `${tid(f.t)}${kjoringer.length > 1 ? ` (${kj.tema === "mork" ? "mørkt" : "lyst"})` : ""}: ${f.tekst}`));
  const mangler = manglerTekst(info.mangler);
  const modus = v.kapitler ? "Stillbilder per kapittel" : v.klikk ? "Rett før hvert klikk" : v.tider ? "Faste tidspunkter" : `Ett bilde per ${String(v.hvert).replace(".", ",")} s`;

  const celler = forste.bilder
    .map((b, i) => {
      const k = kapittelVed(info.kapitler, b.t);
      const s = sceneVed(info.scener, b.t);
      const alleFunn = kjoringer.flatMap((kj, j) => kj.bilder[i].funn.map((f) => ({ ...f, tema: kjoringer.length > 1 ? kj.tema : null })));
      const globale = info.feil.filter((f) => f.t !== undefined && Math.abs(f.t - b.t) <= (v.kapitler || v.tider ? 0.06 : v.klikk ? 0.1 : v.hvert / 2));
      const klikk = v.klikk ? info.klikk.find((x) => Math.abs(x.t - 0.05 - b.t) < 0.01) : null;
      const skjult = klikk && (klikk.skjultBak || alleFunn.some((f) => f.art === "peker" && /skjult bak/.test(f.tekst)));
      const merker = [...globale, ...alleFunn];
      const unike = [...new Map(merker.map((f) => [f.tekst, f])).values()];
      const bilder = kjoringer.map((kj) => `<img src="data:image/jpeg;base64,${kj.bilder[i].bilde}" alt="">`).join("");
      return `<figure class="celle${unike.length ? " rod" : ""}">
        <div class="bilder${begge ? " to" : ""}${v.mobil ? " mobil" : ""}">${bilder}</div>
        <figcaption>
          <div class="hode"><b>${tid(b.t)}</b><span>${esc(k?.tittel ?? "")}</span><span class="scene">${esc(s?.id ?? "")}</span>${klikk ? `<span class="klikk ${klikk.treff === false || skjult ? "bom" : klikk.treff ? "treff" : ""}">${klikk.treff === false ? "bommer" : skjult ? "skjult" : klikk.treff ? "treffer" : "klikk"} ${esc(klikk.mal ?? "")}</span>` : ""}</div>
          <div class="tekst${b.tekst ? "" : " tom"}">${b.tekst ? esc(b.tekst) : "Ingen bildetekst"}</div>
          ${unike.map((f) => `<div class="merke">${esc(f.tekst)}</div>`).join("")}
        </figcaption>
      </figure>`;
    })
    .join("");

  const tekstrader = info.tekster
    .filter((x) => x.rolle !== "punkt")
    .map((x) => {
      const vis = x.til - x.t;
      const sjekk = x.rolle === "bildetekst" || x.rolle === "utsagn";
      const andel = vis / x.lesetid;
      const status = !sjekk ? "" : andel >= 1 ? '<span class="ok">✓</span>' : andel >= 0.85 ? '<span class="adv">⚠</span>' : '<span class="feil">✗</span>';
      return `<tr><td class="tall">${tid(x.t)}</td><td>${esc(x.tekst)}</td><td>${esc({ tittel: "Tittel", bildetekst: "Bildetekst", utsagn: "Utsagn" }[x.rolle] ?? x.rolle)}</td><td class="tall">${sek(vis)}</td><td class="tall">${sjekk ? sek(x.lesetid) : "–"}</td><td>${status}</td></tr>`;
    })
    .join("");

  return `<!doctype html><html lang="nb"><head><meta charset="utf-8"><style>
    @font-face { font-family: "Inter Ark"; font-weight: 100 900; src: url("${fontfil}") format("woff2"); unicode-range: U+0000-00FF, U+2000-206F, U+2190-21FF, U+2713-2717, U+26A0; }
    @font-face { font-family: "Inter Ark"; font-weight: 100 900; src: url("${fontfil2}") format("woff2"); unicode-range: U+0100-02BA, U+1E00-1EFF; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 40px 44px 48px; width: 1920px; background: #f3f5f8; color: #0d1726; font: 15px/1.5 "Inter Ark", system-ui, sans-serif; font-feature-settings: "cv05" 1, "cv08" 1; }
    h1 { margin: 0; font-size: 30px; letter-spacing: -0.02em; line-height: 1.2; }
    .meta { color: #556072; margin-top: 6px; font-size: 15px; }
    .meta code { font: 500 14px/1 ui-monospace, monospace; color: #2f3b4e; }
    .topp { display: grid; grid-template-columns: 1fr 820px; gap: 40px; margin-bottom: 28px; }
    .status { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
    .chip { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 14px; border-radius: 999px; font-weight: 600; font-size: 14px; background: #fff; border: 1px solid #e1e5ec; }
    .chip.rod { background: #fdf4f6; border-color: #f0c7cf; color: #8f1b2f; }
    .chip.ok { background: #e3f3ea; border-color: #b5dec7; color: #157048; }
    .chip.gra { color: #556072; }
    .kapitler { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 16px; color: #2f3b4e; }
    .kapitler b { font-variant-numeric: tabular-nums; color: #556072; font-weight: 600; margin-right: 6px; }
    .liste { margin: 14px 0 0; padding: 0; list-style: none; }
    .liste li { padding: 6px 12px; border-radius: 8px; margin-top: 6px; font-size: 14px; }
    .liste li.rod { background: #fdf4f6; color: #6e1222; border: 1px solid #f0c7cf; }
    .liste li.adv { background: #fff3d6; color: #8a5300; border: 1px solid #f0d79a; }
    .liste li.gra { background: #fff; color: #556072; border: 1px solid #e1e5ec; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e1e5ec; border-radius: 12px; overflow: hidden; font-size: 13.5px; }
    th { text-align: left; font-weight: 600; color: #556072; font-size: 12.5px; padding: 8px 10px; background: #f7f8fa; border-bottom: 1px solid #e1e5ec; }
    td { padding: 6px 10px; border-top: 1px solid #eef1f5; vertical-align: top; }
    td.tall { font-variant-numeric: tabular-nums; white-space: nowrap; color: #2f3b4e; }
    .ok { color: #157048; font-weight: 700; } .adv { color: #8a5300; font-weight: 700; } .feil { color: #8f1b2f; font-weight: 700; }
    .rutenett { display: grid; grid-template-columns: repeat(${kolonner}, 1fr); gap: 22px; }
    .celle { margin: 0; background: #fff; border: 1px solid #e1e5ec; border-radius: 14px; overflow: hidden; box-shadow: 0 1px 2px rgba(13,23,38,.05); }
    .celle.rod { border: 2px solid #a8263c; box-shadow: 0 0 0 3px #f9e6ea; }
    .bilder { display: grid; grid-template-columns: 1fr; background: #0d1726; }
    .bilder.to { grid-template-columns: 1fr 1fr; gap: 2px; }
    .bilder img { display: block; width: 100%; height: auto; }
    .bilder.mobil { background: #e9edf2; padding: 10px; justify-items: center; }
    .bilder.mobil img { width: auto; max-width: 100%; max-height: 360px; }
    figcaption { padding: 10px 14px 12px; }
    .hode { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 13.5px; color: #556072; }
    .hode b { color: #0d1726; font-variant-numeric: tabular-nums; font-size: 15px; }
    .hode .scene { font: 500 12.5px/1 ui-monospace, monospace; color: #667085; }
    .hode .klikk { font: 600 12.5px/1.4 "Inter Ark", sans-serif; padding: 1px 8px; border-radius: 999px; background: #f0f5fc; color: #143a70; }
    .hode .klikk.treff { background: #e3f3ea; color: #157048; } .hode .klikk.bom { background: #fdf4f6; color: #8f1b2f; }
    .tekst { margin-top: 6px; font-size: 14.5px; line-height: 1.4; color: #0d1726; }
    .tekst.tom { color: #98a4b6; }
    .merke { margin-top: 8px; padding: 6px 10px; border-radius: 8px; background: #fdf4f6; border: 1px solid #f0c7cf; color: #6e1222; font-size: 13px; line-height: 1.4; }
    h2 { font-size: 17px; margin: 0 0 10px; }
  </style></head><body>
    <div class="topp">
      <div>
        <h1>${esc(snutt.tittel)}</h1>
        <div class="meta"><code>${esc(snutt.id)}</code> · ${tid(info.varighet).replace(/,0$/, "")} · ${kjoringer.map((k) => (k.tema === "mork" ? "Mørkt tema" : "Lyst tema")).join(" og ")}${v.mobil ? " · Mobil 390 px" : ""} · ${modus}</div>
        <div class="status">
          <span class="chip ${roder ? "rod" : "ok"}">${roder ? `${roder} røde merker` : "✓ Ingen røde merker"}</span>
          <span class="chip ${valFeil.length ? "rod" : "gra"}">valider(): ${valFeil.length} feil, ${valAdv.length} advarsler</span>
          ${v.tett > 0 ? `<span class="chip ${tettFunn.length ? "rod" : "gra"}">Tett skann hvert ${String(v.tett).replace(".", ",")} s: ${tettFunn.length ? `${tettFunn.length} funn utenfor bildene` : "ingen nye funn"}</span>` : ""}
          ${mangler.length ? `<span class="chip gra">Mangler: ${esc(mangler.join(" · "))}</span>` : ""}
        </div>
        <div class="kapitler">${info.kapitler.map((k, i) => `<span><b>${i + 1} · ${tid(k.start).replace(/,0$/, "")}</b>${esc(k.tittel)}</span>`).join("")}</div>
        <ul class="liste">
          ${feilGlobalt.map((f) => `<li class="rod">${esc(f.tekst)}</li>`).join("")}
          ${valFeil.map((f) => `<li class="rod">${esc(f.sti ? `${f.sti}: ${f.tekst}` : f.tekst)}</li>`).join("")}
          ${tettFunn.map((f) => `<li class="rod">Tett skann ${esc(f)}</li>`).join("")}
          ${valAdv.map((f) => `<li class="adv">${esc(f.sti ? `${f.sti}: ${f.tekst}` : f.tekst)}</li>`).join("")}
          ${motorAdv.map((f) => `<li class="adv">${esc(f)}</li>`).join("")}
          ${mangler.length ? `<li class="gra">Grå bokser er primitiver som ikke er laget ennå. De telles ikke som feil.</li>` : ""}
        </ul>
      </div>
      <div><h2>Tekster</h2><table><tr><th>Tid</th><th>Tekst</th><th>Hva</th><th>Står</th><th>Lesetid</th><th></th></tr>${tekstrader}</table></div>
    </div>
    <div class="rutenett">${celler}</div>
  </body></html>`;
}

/* ---------- Hovedløkka ---------- */

async function lagKontaktark(nettleser, adresse, fil, v) {
  const tekst = fs.readFileSync(fil, "utf8");
  const snutt = JSON.parse(tekst);
  const temaer = v.tema === "begge" ? ["lys", "mork"] : [v.tema];
  const kjoringer = [];
  for (const tema of temaer) {
    const { info, bilder, tett } = await taBilder(nettleser, adresse, tekst, v, tema);
    kjoringer.push({ tema, info, bilder, tett });
  }
  const info = kjoringer[0].info;
  // Røde merker: globale feil (ankere, peker, ukjente typer), valider()-feil, feil i bildene og i det tette skannet.
  const bildefeil = kjoringer.flatMap((k) => [...k.bilder.flatMap((b) => b.funn), ...k.tett].map((f) => `${k.tema}|${f.tekst}`));
  const roder = new Set([...info.feil.map((f) => f.tekst), ...info.valider.feil.map((f) => `${f.sti}: ${f.tekst}`), ...bildefeil]).size;

  const html = lagArk(snutt, info, kjoringer, v, roder);
  const midl = path.join(os.tmpdir(), `leiv-kontaktark-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(midl, html);
  const ctx = await nettleser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const side = await ctx.newPage();
  await side.goto(pathToFileURL(midl).href, { waitUntil: "load" });
  await side.evaluate(() => document.fonts.ready);
  const suffiks = `${v.kapitler ? "-kapitler" : v.klikk ? "-klikk" : ""}${v.mobil ? "-mobil" : ""}${v.tema === "lys" ? "" : `-${v.tema}`}`;
  const navn = `${snutt.id ?? path.basename(fil, ".json")}-kontaktark${suffiks}`;
  fs.mkdirSync(v.ut, { recursive: true });
  const png = path.join(v.ut, `${navn}.png`);
  await side.screenshot({ path: png, fullPage: true });
  await ctx.close();
  fs.rmSync(midl, { force: true });

  const rapport = {
    id: snutt.id,
    fil: path.relative(ROT, fil),
    roder,
    feil: [
      ...new Set([
        ...info.feil.map((f) => f.tekst),
        ...info.valider.feil.map((f) => `${f.sti}: ${f.tekst}`),
        ...kjoringer.flatMap((k) => k.bilder.flatMap((b) => b.funn.map((f) => `${tid(b.t)} (${k.tema}): ${f.tekst}`))),
      ]),
    ],
    /** Det tette skannet (snuttSjekk hvert `--tett` s): hvert funn én gang per tema, med tiden det først ble sett. */
    tett: kjoringer.flatMap((k) => k.tett.map((f) => ({ t: f.t, tema: k.tema, tekst: f.tekst }))),
    mangler: manglerTekst(info.mangler),
    advarsler: [...info.valider.advarsler.map((f) => `${f.sti}: ${f.tekst}`), ...(info.advarsler ?? []).map((f) => (f.t === undefined ? f.tekst : `${tid(f.t)}: ${f.tekst}`))],
    klikk: info.klikk,
    bilder: kjoringer[0].bilder.length,
    typer: info.typer,
  };
  fs.writeFileSync(path.join(v.ut, `${navn}.json`), JSON.stringify(rapport, null, 2));
  return { png, rapport };
}

async function main() {
  let v;
  try {
    v = lesArgumenter(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    console.error(HJELP);
    return 2;
  }
  if (v.hjelp) {
    console.log(HJELP);
    return 0;
  }
  let filer = v.filer.map(finnFil);
  if (v.alle) {
    const mappe = path.join(ROT, "kurs", "snutter");
    filer = fs.existsSync(mappe) ? fs.readdirSync(mappe).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(mappe, f)) : [];
    if (!filer.length) {
      console.error("Fant ingen filmer i kurs/snutter/.");
      return 2;
    }
  }
  if (!filer.length) {
    console.error(HJELP);
    return 2;
  }
  const finnesIkke = filer.filter((f) => !fs.existsSync(f));
  if (finnesIkke.length) {
    console.error(`Fant ikke ${finnesIkke.map((f) => path.relative(ROT, f)).join(", ")}.`);
    return 2;
  }

  let server;
  let nettleser;
  let kode = 0;
  try {
    server = await startServer(v.ui);
    nettleser = await startNettleser();
    for (const fil of filer) {
      const navn = path.relative(ROT, fil);
      try {
        const { png, rapport } = await lagKontaktark(nettleser, server.adresse, fil, v);
        const mangler = rapport.mangler.length ? ` Mangler: ${rapport.mangler.join(", ")}.` : "";
        console.log(`${navn}: ${rapport.bilder} bilder, ${rapport.roder ? `${rapport.roder} røde merker` : "ingen røde merker"}.${mangler} → ${path.relative(process.cwd(), png)}`);
        for (const f of rapport.feil) console.log(`  ✗ ${f}`);
        // Funn fra det tette skannet som ikke står over (de varer kortere enn bildetakten).
        const vist = new Set(rapport.feil.map((f) => f.replace(/^\d+:\d+,\d \((lys|mork)\): /, "")));
        for (const f of rapport.tett) if (!vist.has(f.tekst)) console.log(`  ✗ ${tid(f.t)} (${f.tema}, tett skann): ${f.tekst}`);
        if (rapport.roder) kode = Math.max(kode, 1);
      } catch (e) {
        console.error(`${navn}: ${e.message}`);
        kode = 2;
      }
    }
  } catch (e) {
    console.error(e.message);
    kode = 2;
  } finally {
    await nettleser?.close().catch(() => {});
    await server?.stopp().catch(() => {});
  }
  return kode;
}

// Kjøres bare som skript (testene importerer startServer og startNettleser).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
