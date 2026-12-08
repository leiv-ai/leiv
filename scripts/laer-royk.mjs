#!/usr/bin/env node
/*
 * Røyktest og skjermbilder for Lær med nordlys og landskap: Playwright med Chromium mot
 * en ekte Leiv-server. Kjøres utenfor `npm test`, etter `npm run bygg`.
 *
 *   node scripts/laer-royk.mjs --port <port> [--skjermbilder <mappe>] [--mappe <mappe>] [--behold]
 *
 * Miljø:
 *   CHROME  stien til Chromium (standard: den første i /opt/pw-browsers/chromium-*, ellers /usr/bin/google-chrome)
 *
 * Serveren får en egen midlertidig LEIV_HJEM og HOME (under `--mappe`, ellers systemets), som slettes etterpå med mindre
 * `--behold`. Fremdriften settes med POST /api/kurs/<id>/fullfort. Med `--skjermbilder` lagres bildene i §12 og
 * kontrast.txt i mappen.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(pathToFileURL(path.join(repo, "node_modules/playwright-core/index.mjs")).href);

const arg = process.argv.slice(2);
const flagg = (n) => arg.includes(n);
const verdi = (n, standard) => {
  const i = arg.indexOf(n);
  return i >= 0 && arg[i + 1] ? arg[i + 1] : standard;
};
if (!verdi("--port")) {
  console.error("Bruk: node scripts/laer-royk.mjs --port <port> [--skjermbilder <mappe>] [--mappe <mappe>] [--behold]");
  process.exit(2);
}
const PORT = Number(verdi("--port"));
const BASE = `http://127.0.0.1:${PORT}`;
const BILDER = verdi("--skjermbilder", "");
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });

/* ---------- Kurset: retningene og modulene ---------- */
const SPOR = JSON.parse(fs.readFileSync(path.join(repo, "kurs/spor.json"), "utf8")).spor;
const FU = SPOR.find((s) => s.id === "forskning");
const ADM = SPOR.find((s) => s.id === "administrasjon");
const ALLE_MODULER = [...new Set(SPOR.flatMap((s) => s.moduler))];

/* ---------- Oppsett: Leiv-hjem og brukerhjem ---------- */
const grunn = verdi("--mappe", os.tmpdir());
fs.mkdirSync(grunn, { recursive: true });
const rot = fs.mkdtempSync(path.join(grunn, "leiv-laer-"));
const hjem = path.join(rot, "hjem");
const brukerhjem = path.join(rot, "brukerhjem");
fs.mkdirSync(path.join(brukerhjem, "Leiv"), { recursive: true });
fs.mkdirSync(hjem, { recursive: true });
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: path.join(brukerhjem, "Leiv"), oppsettFullfort: true }));

/* ---------- Serveren ---------- */
const miljo = { ...process.env, LEIV_HJEM: hjem, HOME: brukerhjem, LEIV_INGEN_SKALLMILJO: "1" };
const server = spawn("node", ["dist/cli.js", "start", "--port", String(PORT), "--ikke-apne"], { cwd: repo, env: miljo, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
let serverlogg = "";
server.stdout.on("data", (d) => (serverlogg += d));
server.stderr.on("data", (d) => (serverlogg += d));
const stoppServer = () => {
  try {
    if (process.platform !== "win32" && server.pid) process.kill(-server.pid, "SIGTERM");
    else server.kill();
  } catch {
    server.kill();
  }
};
const rydd = () => {
  stoppServer();
  if (!flagg("--behold")) fs.rmSync(rot, { recursive: true, force: true });
};
process.on("exit", rydd);
process.on("SIGINT", () => process.exit(130));
const nokkelfil = path.join(hjem, "tmp", `nokkel-${PORT}`);
for (let i = 0; i < 120 && !fs.existsSync(nokkelfil); i++) await new Promise((r) => setTimeout(r, 250));
if (!fs.existsSync(nokkelfil)) {
  console.error("Serveren startet ikke:\n" + serverlogg);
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
    console.log(`✗ ${navn}\n    ${String(e?.message ?? e).split("\n").slice(0, 4).join("\n    ")}`);
  }
}
const krev = (b, melding) => {
  if (!b) throw new Error(melding);
};

/* ---------- Nettleseren ---------- */
function finnChromium() {
  if (process.env.CHROME) return process.env.CHROME;
  const pw = "/opt/pw-browsers";
  if (fs.existsSync(pw)) {
    for (const d of fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
      for (const under of ["chrome-linux64/chrome", "chrome-linux/chrome"]) if (fs.existsSync(path.join(pw, d, under))) return path.join(pw, d, under);
    }
  }
  return "/usr/bin/google-chrome";
}
const nettleser = await chromium.launch({ executablePath: finnChromium(), args: ["--no-sandbox"] });
const forespurt = [];
const kontekster = new Set();

async function nySide({ bredde = 1280, hoyde = 800, tema = "lys", redusert = false, raf = false, skift = false, skala = 1 } = {}) {
  const ctx = await nettleser.newContext({
    viewport: { width: bredde, height: hoyde }, deviceScaleFactor: skala, colorScheme: tema === "mork" ? "dark" : "light",
    reducedMotion: redusert ? "reduce" : "no-preference",
  });
  kontekster.add(ctx);
  if (raf) {
    await ctx.addInitScript(() => {
      const opprinnelig = window.requestAnimationFrame.bind(window);
      window.__raf = 0;
      window.requestAnimationFrame = (f) => {
        window.__raf++;
        return opprinnelig(f);
      };
    });
  }
  if (skift) {
    // Layoutskift (CLS) fra første tegning: summen av alle layout-shift uten nylig input.
    await ctx.addInitScript(() => {
      window.__skift = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (!e.hadRecentInput) window.__skift.push([e.value, (e.sources ?? []).map((k) => k.node?.className ?? k.node?.nodeName).join(", ")]);
      }).observe({ type: "layout-shift", buffered: true });
    });
  }
  const s = await ctx.newPage();
  s.on("request", (r) => forespurt.push(r.url()));
  s.on("pageerror", (e) => console.log("    sidefeil:", e.message));
  const { kode } = await (await fetch(`${BASE}/api/engangskode`, { method: "POST", headers: { "x-leiv-token": hovednokkel } })).json();
  await s.goto(`${BASE}/?kode=${encodeURIComponent(kode)}`);
  await s.waitForFunction(() => Boolean(localStorage.getItem("leiv-okt")), null, { timeout: 10_000 });
  await s.evaluate(() => localStorage.setItem("leiv-hoyrepanel", "lukket"));
  return { ctx, s, bredde, hoyde };
}
const lukk = async (ctx) => {
  kontekster.delete(ctx);
  await ctx.close();
};

const api = (s, sti, kropp) =>
  s.evaluate(
    async ([sti, kropp]) => {
      const r = await fetch(`/api${sti}`, {
        method: kropp ? "POST" : "GET",
        headers: { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") },
        body: kropp ? JSON.stringify(kropp) : undefined,
      });
      if (!r.ok) throw new Error(`${sti}: ${r.status} ${await r.text()}`);
      return r.json();
    },
    [sti, kropp],
  );
const fullfor = async (s, ider) => {
  for (const id of ider) await api(s, `/kurs/${encodeURIComponent(id)}/fullfort`, { poeng: 4, av: 4 });
};
const velgSpor = (s, spor) => api(s, "/kurs/spor", { spor });

/** Venter til fontene og bildene er lastet og siden har stått litt. */
async function ro(s, ms = 500) {
  await s.evaluate(() => document.fonts.ready);
  await s.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10_000 }).catch(() => {});
  await s.waitForTimeout(ms);
}
/** Går til en adresse i appen (#/…) og venter på et element. Ny innlasting, så tilstanden fra serveren er fersk. */
async function til(s, hash, vent) {
  await s.goto(`${BASE}/${hash}`);
  await s.reload();
  await s.waitForSelector(vent, { timeout: 20_000 });
  await ro(s);
}
async function bilde(s, navn, valg = {}) {
  if (!BILDER) return;
  await s.screenshot({ path: path.join(BILDER, `${navn}.png`), ...valg });
}
/** Hele siden: .side ruller, så vinduet gjøres like høyt som innholdet. */
async function helside(side, navn) {
  if (!BILDER) return;
  const { s, bredde, hoyde } = side;
  const total = await s.evaluate(() => {
    const el = document.querySelector(".side");
    return Math.ceil(el.scrollHeight + el.getBoundingClientRect().top);
  });
  await s.setViewportSize({ width: bredde, height: Math.max(hoyde, total) });
  await ro(s, 600);
  await bilde(s, navn);
  await s.setViewportSize({ width: bredde, height: hoyde });
  await ro(s, 200);
}
const blurr = (s) => s.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());

/* ---------- Pikselanalyse (kontrast, luminans og kontaktark) i en egen side med canvas ---------- */
const analyseside = await nettleser.newPage();
await analyseside.setContent('<!doctype html><canvas id="c"></canvas>');
async function analyser(png, bokser) {
  return analyseside.evaluate(
    async ([b64, bokser]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.getElementById("c");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const lin = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const lum = (r, gg, b) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
      return bokser.map((bk) => {
        const x0 = Math.max(0, Math.ceil(bk.x));
        const y0 = Math.max(0, Math.ceil(bk.y));
        const x1 = Math.min(img.width, Math.floor(bk.x + bk.w));
        const y1 = Math.min(img.height, Math.floor(bk.y + bk.h));
        if (x1 <= x0 || y1 <= y0) return null;
        const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
        if (!bk.farge) {
          let maks = 0;
          for (let i = 0; i < d.length; i += 4) maks = Math.max(maks, lum(d[i], d[i + 1], d[i + 2]));
          return { maksLuminans: maks };
        }
        const [tr, tg, tb, a] = bk.farge;
        const k = new Float64Array(d.length / 4);
        for (let i = 0, j = 0; i < d.length; i += 4, j++) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const L1 = lum(a * tr + (1 - a) * r, a * tg + (1 - a) * gg, a * tb + (1 - a) * b);
          const L2 = lum(r, gg, b);
          k[j] = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        }
        k.sort();
        let under = 0;
        for (const v of k) if (v < (bk.krav ?? 4.5)) under++;
        return { min: k[0], p2: k[Math.floor(k.length * 0.02)], under: under / k.length };
      });
    },
    [png.toString("base64"), bokser],
  );
}
/** Setter sammen bilder til ett kontaktark (rader med bilder, med valgfri tittel over hver rad). */
async function kontaktark(navn, rader, { kolonner = 1, bakgrunn = "#eef1f6" } = {}) {
  if (!BILDER) return;
  const s = await nettleser.newPage({ viewport: { width: 400, height: 300 } });
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px;background:${bakgrunn};font:13px system-ui;color:#123}
    .g{display:grid;grid-template-columns:repeat(${kolonner},max-content);gap:12px 16px;align-items:start}figure{margin:0}figcaption{margin:0 0 4px;font-family:monospace;font-size:12px}
    img{display:block}</style><div class="g">${rader.map(([t, png, b]) => `<figure>${t ? `<figcaption>${t}</figcaption>` : ""}<img src="data:image/png;base64,${png.toString("base64")}"${b ? ` width="${b}"` : ""}></figure>`).join("")}</div>`;
  await s.setContent(html);
  await s.waitForFunction(() => [...document.images].every((i) => i.complete));
  await s.screenshot({ path: path.join(BILDER, `${navn}.png`), fullPage: true });
  await s.close();
}

/* ---------- Kontrastmålingen ---------- */
const TEKST_PA_HIMMELEN = {
  sporvalg: ".ku-valg-hode h1, .ku-valg-hode p, .ku-retning h2, .ku-retning .etikett, .ku-retning-linje, .ku-laerer-tittel, .ku-laerer li, .ku-retning-meta, .ku-velg, .ku-valg-fot",
  sporside: ".ku-band-innhold > h1, .ku-fremdrift > span, .ku-band .ku-bytt, .ku-liste .ku-rad:not(.fullfort) .ku-nummer",
  modul: ".ku-band .ku-tilbake, .ku-band .ku-overtittel > span, .ku-band-innhold > h1",
  film: ".ku-film-plass > span",
};
const kontrast = new Map();
/** Måler kontrasten for teksten på himmelen i én tilstand av nordlyset (1: bare bilde 1, 2 og 3: det bildet helt inne). */
async function malKontrast(s, side, bredde, tema, tilstand) {
  await s.evaluate((tilstand) => {
    let el = document.getElementById("kontraststil");
    if (!el) {
      el = document.createElement("style");
      el.id = "kontraststil";
      document.head.append(el);
    }
    el.textContent = `.nl-himmel .nl-2, .nl-himmel .nl-3 { animation: none !important; opacity: 0 !important; }
      ${tilstand === 2 ? ".nl-himmel .nl-2 { opacity: 1 !important; }" : ""}${tilstand === 3 ? ".nl-himmel .nl-3 { opacity: 1 !important; }" : ""}
      .nl-stjerner i { animation: none !important; opacity: 0.95 !important; } .ku-her { animation: none !important; }`;
  }, tilstand);
  await s.waitForTimeout(150);
  const bokser = await s.evaluate((utvalg) => {
    const ut = [];
    // Bare det som synes i .side: på smal skjerm ligger toppstripen over innholdet som er rullet opp.
    const ramme = document.querySelector(".side").getBoundingClientRect();
    const klipp = (x, y, w, h) => {
      const x0 = Math.max(x, ramme.left), y0 = Math.max(y, ramme.top), x1 = Math.min(x + w, ramme.right), y1 = Math.min(y + h, ramme.bottom);
      return x1 - x0 >= 1 && y1 - y0 >= 1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
    };
    for (const el of document.querySelectorAll(utvalg)) {
      const tekst = el.textContent.trim().replace(/\s+/g, " ");
      const st = getComputedStyle(el);
      const g = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = g.nextNode(); n; n = g.nextNode()) {
        if (!n.textContent.trim()) continue;
        const farge = getComputedStyle(n.parentElement).color.match(/[\d.]+/g).map(Number);
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const b of r.getClientRects()) {
          const k = klipp(b.x, b.y, b.width, b.height);
          if (k) ut.push({ tekst, str: `${st.fontSize} / ${st.fontWeight}`, ...k, farge: [farge[0], farge[1], farge[2], farge[3] ?? 1] });
        }
      }
    }
    // Fokusringen (#7dffbe) mot himmelen rundt tittelen.
    const h1 = document.querySelector(".ku-band-innhold > h1, .ku-valg-hode h1");
    if (h1) {
      const b = h1.getBoundingClientRect();
      for (const [x, y, w, h] of [[b.x - 6, b.y - 6, b.width + 12, 3], [b.x - 6, b.bottom + 3, b.width + 12, 3]]) {
        const k = klipp(x, y, w, h);
        if (k) ut.push({ tekst: "Fokusringen #7dffbe (ikke tekst, krav 3:1)", str: "2 px", ...k, farge: [125, 255, 190, 1], krav: 3 });
      }
    }
    return ut;
  }, TEKST_PA_HIMMELEN[side]);
  // Teksten gjøres gjennomsiktig (uten tekstskygge), så bildet viser bare bakgrunnen.
  await s.evaluate(() => {
    const el = document.createElement("style");
    el.id = "usynligtekst";
    // Uten overgang: knappene har en overgang på fargen, og bildet kunne ellers fange teksten halvveis borte.
    el.textContent = ".ku-side, .ku-side * { color: transparent !important; text-shadow: none !important; transition: none !important; }";
    document.head.append(el);
  });
  await s.waitForTimeout(80);
  const png = await s.screenshot();
  await s.evaluate(() => document.getElementById("usynligtekst")?.remove());
  const svar = await analyser(png, bokser);
  svar.forEach((r, i) => {
    if (!r) return;
    const b = bokser[i];
    const nokkel = `${side}\t${b.tekst.slice(0, 44)}`;
    const forrige = kontrast.get(nokkel);
    if (!forrige || r.min < forrige.min) kontrast.set(nokkel, { ...r, str: b.str, hvor: `${bredde} ${tema} bilde ${tilstand}`, p2Min: Math.min(r.p2, forrige?.p2Min ?? 99) });
    else forrige.p2Min = Math.min(forrige.p2Min, r.p2);
  });
}
function skrivKontrast() {
  const linjer = ["Kontrast for teksten på himmelen. Laveste piksel bak hver tekst, med alfa lagt over,",
    "i den verste av tre nordlystilstander (bare bilde 1, bilde 2 helt inne, bilde 3 helt inne), 390/800/1024/1280/1600 px og lyst/mørkt tema.",
    `Båndet på alle ${ALLE_MODULER.length} modulene er målt i lyst tema (båndet er natt i begge temaer), modul 1 også i mørkt.`,
    "Tekstskyggen er ikke regnet med. «2 %» er kontrasten 98 % av pikslene klarer. Kravet er 4,5:1 (fokusringen 3:1).", "",
    ["Side", "Tekst", "Størrelse", "Laveste", "2 %", "Under kravet", "Verste tilstand"].join("\t")];
  for (const [nokkel, v] of [...kontrast].sort()) {
    linjer.push([nokkel, v.str, `${v.min.toFixed(2)}:1`, `${v.p2Min.toFixed(2)}:1`, `${(v.under * 100).toFixed(2)} %`, v.hvor].join("\t"));
  }
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const hake = (L(125, 255, 190) + 0.05) / (L(3, 19, 11) + 0.05);
  linjer.push("", `Haken på miniatyren: #03130b på #7dffbe = ${hake.toFixed(2)}:1`);
  if (BILDER) fs.writeFileSync(path.join(BILDER, "kontrast.txt"), linjer.join("\n") + "\n");
  return { hake };
}

/* ---------- Hjelpere for sidene ---------- */
const svgFiler = () => fs.readdirSync(path.join(repo, "dist/ui/assets")).filter((f) => f.endsWith(".svg"));
async function bildeSjekk(s, hvor) {
  const feil = await s.evaluate(() =>
    [...document.querySelectorAll(".ku-side img")]
      .filter((i) => !i.closest(".ku-film"))
      .flatMap((i) => {
        const f = [];
        if (i.getAttribute("alt") !== "") f.push(`alt="${i.getAttribute("alt")}"`);
        if (!i.closest('[aria-hidden="true"]')) f.push("ikke i aria-hidden");
        if (!i.complete || !i.naturalWidth) f.push("ikke lastet");
        return f.length ? [`${i.getAttribute("src")}: ${f.join(", ")}`] : [];
      }),
  );
  krev(!feil.length, `${hvor}: ${feil.join("; ")}`);
  const antall = await s.evaluate(() => document.querySelectorAll(".ku-side img").length);
  krev(antall > 0, `${hvor}: ingen bilder`);
}
const vannrett = (s) =>
  s.evaluate(() => {
    const d = document.documentElement;
    const side = document.querySelector(".side");
    return { dok: d.scrollWidth - d.clientWidth, side: side ? side.scrollWidth - side.clientWidth : 0 };
  });
const aktiv = (s) =>
  s.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return "body";
    return `${a.tagName.toLowerCase()}${a.className && typeof a.className === "string" ? "." + a.className.trim().split(/\s+/).join(".") : ""}|${(a.textContent ?? "").trim().slice(0, 40)}`;
  });

const MODULER = new Map();
const popoverBilder = {
  "info-1280 lyst": "sporside-popover-info-1280-lys",
  "laermappe-1280 lyst": "sporside-popover-laermappe-1280-lys",
  "info-1280 mørkt": "sporside-popover-info-1280-mork",
  "laermappe-390 mørkt": "sporside-popover-laermappe-390-mork",
};

try {
  await sjekk("Bygget: alle kursillustrasjonene er egne filer, og ingen JS-fil har dem som data:-adresser", async () => {
    const filer = svgFiler();
    const navn = [...ALLE_MODULER, ...SPOR.map((s) => `retning-${s.id}`), "standard"];
    for (const n of navn) krev(filer.some((f) => f.startsWith(`${n}-`) && /^[\w-]+\.svg$/.test(f.slice(n.length + 1))), `${n}.svg mangler i dist/ui/assets`);
    for (const f of fs.readdirSync(path.join(repo, "dist/ui/assets")).filter((f) => f.endsWith(".js"))) {
      const js = fs.readFileSync(path.join(repo, "dist/ui/assets", f), "utf8");
      krev(!(js.includes("data:image/svg+xml") && js.includes("miniatyr")), `${f} har en innebygd illustrasjon`);
    }
  });

  /* ---------- Velg retning, første gang (ingen retning valgt) ---------- */
  for (const [b, h, t] of [[1280, 800, "lys"], [1280, 800, "mork"], [390, 844, "lys"], [390, 844, "mork"]]) {
    const side = await nySide({ bredde: b, hoyde: h, tema: t });
    const { s } = side;
    if (!MODULER.size) for (const m of (await api(s, "/kurs")).moduler) MODULER.set(m.id, m);
    await til(s, "#/kurs", ".ku-retning");
    if (b === 1280 && t === "lys") {
      await sjekk("De publiserte retningene og modulene kan åpnes fra kursoversikten", async () => {
        const kurs = await api(s, "/kurs");
        krev(JSON.stringify(kurs.spor.map((x) => x.id)) === JSON.stringify(SPOR.map((x) => x.id)), "ulike retninger");
        for (const id of ALLE_MODULER) krev(kurs.moduler.some((m) => m.id === id), id);
      });
      await sjekk("Velg retning: natt over hele flaten, Nordlys dempet bak, og et bilde øverst i hvert kort", async () => {
        krev(await s.$(".ku-natt > .nl-himmel.dempet + .side .ku-valg"), "fant ikke .ku-natt med Nordlys dempet og .side");
        krev((await s.$$(".ku-retning > .ku-retning-bilde.ku-nattbilde:first-child img[src*='#kort']")).length === SPOR.length, "bildene i kortene");
        await bildeSjekk(s, "Velg retning");
      });
      if (BILDER) {
        const kort = await s.$$(".ku-retning-bilde");
        const bilder = await Promise.all(kort.map(async (el, i) => [SPOR[i].tittel, await el.screenshot()]));
        await kontaktark("retninger-kort", bilder, { kolonner: SPOR.length });
      }
    }
    await blurr(s);
    await bilde(s, `sporvalg-${b}-${t}`);
    await lukk(side.ctx);
  }
  {
    const side = await nySide();
    const { s } = side;
    await til(s, "#/kurs", ".ku-retning");
    await sjekk("Etter retningsvalget får tittelen på retningssiden fokus", async () => {
      await s.click(`.ku-retning:has(#ku-retning-forskning) .ku-velg`);
      await s.waitForSelector(".ku-band-spor h1");
      await s.waitForTimeout(300);
      krev((await aktiv(s)).startsWith("h1.sd-tittel|Forskning og utdanning"), await aktiv(s));
    });
    await lukk(side.ctx);
  }

  await sjekk("Personlig assistent: velg, prøv budsjettet, fullfør quizen og bytt retning", async () => {
    const { ctx, s } = await nySide();
    try {
      await til(s, "#/kurs", ".ku-band-spor");
      await s.getByRole("link", { name: "Bytt retning" }).click();
      await s.getByRole("button", { name: "Velg Personlig assistent" }).click();
      await s.getByRole("heading", { name: "Personlig assistent", exact: true, level: 1 }).waitFor();
      krev((await s.locator(".ku-rad").count()) === 4, "fire korte moduler");
      krev((await s.locator(".ku-laer").count()) === 0, "kurset skal kunne prøves uten øvingsmappe");
      await s.locator(".ku-rad[href='#/kurs/15-pa-husholdningsbudsjett']").click();
      const oppdrag = (await s.locator(".ku-oppdrag p").innerText()).trim();
      krev(oppdrag.includes("34 000"), "beløpene fra budsjettet");
      await s.getByRole("button", { name: "Prøv", exact: true }).click();
      const skrivefelt = s.getByPlaceholder("Skriv et oppdrag …");
      await skrivefelt.waitFor();
      krev((await skrivefelt.inputValue()) === oppdrag, "budsjettoppdraget i skrivefeltet");
      await s.goBack();
      const sporsmal = s.locator(".ku-sporsmal");
      await sporsmal.first().waitFor();
      const lagre = "**/api/kurs/15-pa-husholdningsbudsjett/fullfort";
      let forsok = 0;
      await s.route(lagre, (r) => ++forsok === 1
        ? r.fulfill({ status: 503, contentType: "application/json", body: "{}" })
        : r.continue());
      const felt = await sporsmal.all();
      for (const del of felt.slice(0, -1)) await del.getByRole("button").first().click();
      krev(forsok === 0, "lagret før quizen var ferdig");
      await felt.at(-1).getByRole("button").first().click();
      await s.getByRole("alert").filter({ hasText: "Klarte ikke å lagre kursresultatet." }).waitFor();
      await Promise.all([
        s.waitForResponse((r) => r.url().endsWith("/15-pa-husholdningsbudsjett/fullfort") && r.ok()),
        s.getByRole("button", { name: "Prøv igjen", exact: true }).click(),
      ]);
      await s.locator(".ku-tilbake").click();
      await s.getByText("1 av 4 fullført", { exact: true }).waitFor();
      krev(forsok === 2, "sluttresultatet ble sendt flere ganger etter en vellykket lagring");
      await s.getByRole("link", { name: "Bytt retning" }).click();
      await s.getByRole("button", { name: "Velg Forskning og utdanning" }).click();
      await s.getByRole("link", { name: "Bytt retning" }).click();
      await s.getByRole("button", { name: "Velg Personlig assistent" }).click();
      await s.getByText("1 av 4 fullført", { exact: true }).waitFor();
      await s.reload();
      await s.getByText("1 av 4 fullført", { exact: true }).waitFor();
    } finally {
      await velgSpor(s, "forskning");
      await lukk(ctx);
    }
  });

  /* ---------- Retningssiden uten fremdrift: Lær-kortet, «Start med 1 · …» og ringen på varde 1 ---------- */
  {
    const side = await nySide({ skift: true });
    const { s } = side;
    await til(s, "#/kurs", ".ku-band-spor");
    await sjekk("Ingen layoutskift når retningssiden og modul 1 lastes (Lær-kortet, båndet og listen står stille)", async () => {
      const feil = [];
      for (const [hash, vent] of [["#/kurs", ".ku-liste"], ["#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv"]]) {
        for (let runde = 0; runde < 3; runde++) {
          await til(s, hash, vent);
          await s.waitForTimeout(700);
          const skift = await s.evaluate(() => window.__skift);
          const sum = skift.reduce((a, [v]) => a + v, 0);
          if (sum > 0) feil.push(`${hash} runde ${runde + 1}: ${sum.toFixed(4)} (${skift.map(([v, k]) => `${v.toFixed(4)}: ${k}`).join("; ")})`);
        }
      }
      krev(!feil.length, feil.join("\n"));
    });
    await til(s, "#/kurs", ".ku-band-spor");
    await sjekk("Uten fremdrift: «Start med 1 · …», ingen grønn sti og bare ringen på varde 1", async () => {
      krev((await s.textContent(".ku-fortsett-kort .ku-fortsett"))?.trim().startsWith("Start med 1 · "), await s.textContent(".ku-fortsett"));
      const tilstand = await s.$$eval(".ku-landskap.bred .ku-varde", (g) => g.map((x) => x.getAttribute("class")));
      krev(tilstand[0] === "ku-varde neste" && tilstand.slice(1).every((t) => t === "ku-varde framtid"), tilstand.join(", "));
      krev((await s.$$(".ku-her")).length === 2, "ringen (én per tegning)");
    });
    await blurr(s);
    await bilde(s, "sporside-ny-1280-lys");
    await sjekk("Tabulatorrekkefølgen på retningssiden: Bytt retning → Lær-mappen → ⓘ → Lær-kortet → Start med … → alle modulene", async () => {
      await s.focus(".ku-band .ku-bytt");
      const rekke = [await aktiv(s)];
      for (let i = 0; i < 6 + FU.moduler.length; i++) {
        await s.keyboard.press("Tab");
        rekke.push(await aktiv(s));
      }
      const forventet = [/^a\.knapp\.lenke\.ku-bytt\|Bytt retning/, /^button\.knapp\.tekst\.ikonknapp\.liten\|/, /^button\.info-knapp\|/, /^button\.knapp\.primar\|/, /^button\.knapp\.tekst\|Ikke nå/, /^button\.knapp\.lenke\.ku-laer-annet\|/, /^a\.knapp\.primar\.ku-fortsett\|Start med 1/];
      forventet.forEach((re, i) => krev(re.test(rekke[i]), `steg ${i + 1}: ${rekke[i]}`));
      for (let i = 0; i < FU.moduler.length; i++) krev(rekke[7 + i].startsWith("a.ku-rad"), `modul ${i + 1}: ${rekke[7 + i]}`);
      krev(rekke[7].includes("Kom i gang"), rekke[7]);
    });
    await sjekk("«Ikke nå» gir fokus til «Start med …»", async () => {
      await s.click(".ku-laer button.knapp.tekst");
      await s.waitForSelector(".ku-laer", { state: "detached" });
      await s.waitForTimeout(200);
      krev((await aktiv(s)).startsWith("a.knapp.primar.ku-fortsett|Start med 1"), await aktiv(s));
    });
    await fullfor(s, FU.moduler.slice(0, 3));
    await lukk(side.ctx);
  }

  /* ---------- Retningssiden med modul 1–3 fullført ---------- */
  {
    const side = await nySide();
    const { s } = side;
    await til(s, "#/kurs", ".ku-band-spor");
    await sjekk("«Fortsett»-kortet viser modul 4 med overtittel, tittel og læringsmål, og knappen går til modul 4", async () => {
      const m = MODULER.get("04-personvern-og-modellvalg");
      krev((await s.textContent(".ku-fortsett-over")).startsWith(`4 av ${FU.moduler.length} · `), await s.textContent(".ku-fortsett-over"));
      krev((await s.textContent(".ku-fortsett-tittel")) === m.tittel, await s.textContent(".ku-fortsett-tittel"));
      krev((await s.textContent(".ku-fortsett-mal")) === m.mal, "læringsmålet");
      krev((await s.textContent(".ku-fortsett")).trim() === `Fortsett med 4 · ${m.korttittel}`, await s.textContent(".ku-fortsett"));
      krev((await s.getAttribute(".ku-fortsett", "href")) === "#/kurs/04-personvern-og-modellvalg", await s.getAttribute(".ku-fortsett", "href"));
      krev(await s.$(".ku-fortsett-bilde[aria-hidden='true'] > img[alt=''][src$='#fortsett']"), "bildet i kortet (#fortsett fra 861 px)");
    });
    await sjekk("«Fortsett»-kortet: fra 861 px viser bildet utsnittet #fortsett (hele motivet), til og med 860 px #kort (16:7)", async () => {
      for (const [b, ventet] of [[1600, "#fortsett"], [1280, "#fortsett"], [1024, "#fortsett"], [861, "#fortsett"], [860, "#kort"], [390, "#kort"]]) {
        await s.setViewportSize({ width: b, height: 800 });
        // src, ikke currentSrc: Chromium viser utsnittet fra src, men currentSrc kan vise adressen fila først ble hentet med.
        await s.waitForFunction((v) => document.querySelector(".ku-fortsett-bilde img")?.getAttribute("src").endsWith(v), ventet, { timeout: 3000 }).catch(() => {});
        await s.waitForTimeout(150);
        const r = await s.$eval(".ku-fortsett-bilde img", (i) => [i.getAttribute("src").slice(i.getAttribute("src").lastIndexOf("#")), i.complete && i.naturalWidth > 0]);
        krev(r[0] === ventet && r[1], `${b} px: ${r.join(", ")}`);
      }
      await s.setViewportSize({ width: 1280, height: 800 });
    });
    await sjekk("Vardene: 1–3 fullført, 4 neste med ring, resten framtid. Raden for modul 4 er «neste», og 1–3 har haken", async () => {
      for (const v of ["bred", "smal"]) {
        const t = await s.$$eval(`.ku-landskap.${v} .ku-varde`, (g) => g.map((x) => x.getAttribute("class").replace("ku-varde ", "")));
        krev(t.join(",") === ["fullfort", "fullfort", "fullfort", "neste", ...Array(FU.moduler.length - 4).fill("framtid")].join(","), `${v}: ${t.join(",")}`);
      }
      krev((await s.$$(".ku-rad.neste")).length === 1 && (await s.textContent(".ku-rad.neste .ku-navn")).includes(MODULER.get("04-personvern-og-modellvalg").tittel), "raden for modul 4");
      krev((await s.$$(".ku-rad.fullfort .ku-miniatyr .ku-nummer svg")).length === 3, "haken på 1–3");
      await bildeSjekk(s, "Retningssiden");
    });
    await blurr(s);
    await helside(side, "sporside-forskning-1280-lys-hel");
    await sjekk("Popoverne i båndet (1280 lyst): ugjennomsiktig --flate, ikke klippet, over listen, Esc lukker og gir fokus tilbake", () => popoverSjekk(s, "1280 lyst"));
    await lukk(side.ctx);
  }
  async function popoverSjekk(s, hvor) {
    for (const [knapp, pop, navn] of [[".ku-band .info > .info-knapp", ".ku-band .info-boble", "info"], [".ku-band .ku-laer-knapp > .knapp", ".ku-band .ku-laer-pop", "laermappe"]]) {
      await s.evaluate(() => document.querySelector(".side").scrollTo(0, 0));
      await s.focus(knapp);
      await s.keyboard.press("Enter");
      await s.waitForSelector(pop);
      await s.waitForTimeout(300);
      const r = await s.evaluate((pop) => {
        const el = document.querySelector(pop);
        const probe = document.createElement("div");
        probe.style.background = "var(--flate)";
        document.body.append(probe);
        const flate = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const b = el.getBoundingClientRect();
        // 8 px inn fra hvert hjørne: innenfor de avrundede hjørnene (--r-l er 14 px).
        const hjorner = [[b.left + 8, b.top + 8], [b.right - 8, b.top + 8], [b.left + 8, b.bottom - 8], [b.right - 8, b.bottom - 8]];
        const treff = hjorner.map(([x, y]) => {
          const t = document.elementFromPoint(x, y);
          return Boolean(t && el.contains(t));
        });
        return { bg: getComputedStyle(el).backgroundColor, flate, treff, b: [b.left, b.top, b.right, b.bottom], vindu: [innerWidth, innerHeight] };
      }, pop);
      krev(r.bg === r.flate, `${navn} ${hvor}: bakgrunnen er ${r.bg}, --flate er ${r.flate}`);
      krev(!/rgba\([^)]*,\s*0?\.\d+\)/.test(r.bg), `${navn} ${hvor}: gjennomsiktig ${r.bg}`);
      krev(r.treff.every(Boolean), `${navn} ${hvor}: klippet eller under noe (${r.treff.join(",")}) ${r.b.join(",")}`);
      if (BILDER && popoverBilder[`${navn}-${hvor}`]) await bilde(s, popoverBilder[`${navn}-${hvor}`]);
      await s.keyboard.press("Escape");
      await s.waitForSelector(pop, { state: "detached" });
      krev(await s.evaluate((k) => document.activeElement === document.querySelector(k), knapp), `${navn} ${hvor}: fokus gikk ikke tilbake (${await aktiv(s)})`);
    }
  }
  for (const [b, h, t, tn] of [[1280, 800, "mork", "mørkt"], [390, 844, "lys", "lyst"], [390, 844, "mork", "mørkt"]]) {
    const side = await nySide({ bredde: b, hoyde: h, tema: t });
    await til(side.s, "#/kurs", ".ku-band-spor");
    await blurr(side.s);
    await helside(side, `sporside-forskning-${b}-${t}-hel`);
    await sjekk(`Popoverne i båndet (${b} ${tn})`, () => popoverSjekk(side.s, `${b} ${tn}`));
    if (b === 390 && t === "mork") {
      await sjekk("Det smale landskapet: under hver varde er det land (elementFromPoint og mørk farge i bildet)", async () => {
        await side.s.evaluate(() => document.querySelector(".side").scrollTo(0, 0));
        await side.s.waitForTimeout(200);
        const punkter = await side.s.$$eval(".ku-landskap.smal .ku-varde", (g) =>
          g.map((x) => {
            const b = x.getBoundingClientRect();
            const p = [b.left + b.width / 2, b.bottom + 3];
            const t = document.elementFromPoint(p[0], p[1]);
            return { p, land: Boolean(t?.matches?.("path.ku-land") && t.closest(".ku-landskap.smal")), treff: t ? `${t.tagName}.${t.getAttribute("class") ?? ""}` : "ingen" };
          }),
        );
        krev(punkter.length === FU.moduler.length, `${punkter.length} varder`);
        punkter.forEach((p, i) => krev(p.land, `varde ${i + 1}: traff ${p.treff}`));
        // Ringen rundt neste varde ligger over landet: den skjules mens fargen i landet måles.
        await side.s.evaluate(() => document.querySelectorAll(".ku-her").forEach((r) => (r.style.visibility = "hidden")));
        const png = await side.s.screenshot();
        await side.s.evaluate(() => document.querySelectorAll(".ku-her").forEach((r) => (r.style.visibility = "")));
        const lys = await analyser(png, punkter.map(({ p: [x, y] }) => ({ x: x - 1, y: y - 1, w: 3, h: 3 })));
        lys.forEach((l, i) => krev(l && l.maksLuminans < 0.02, `varde ${i + 1}: luminans ${l?.maksLuminans.toFixed(3)}`));
      });
    }
    await lukk(side.ctx);
  }
  // Utsnitt av båndet på 390 px, forstørret 2×.
  {
    const side = await nySide({ bredde: 390, hoyde: 844, tema: "mork", skala: 2 });
    await til(side.s, "#/kurs", ".ku-band-spor");
    if (BILDER) await (await side.s.$(".ku-band")).screenshot({ path: path.join(BILDER, "sporside-landskap-390-mork.png") });
    await lukk(side.ctx);
  }
  // Den andre retningen.
  {
    const side = await nySide({ tema: "mork" });
    await velgSpor(side.s, "administrasjon");
    await til(side.s, "#/kurs", ".ku-band-spor");
    await blurr(side.s);
    await helside(side, "sporside-administrasjon-1280-mork-hel");
    await sjekk("Administrativt arbeid: samme fremdrift (1–3), modul 4 er neste", async () => {
      krev((await side.s.textContent(".ku-fremdrift > span")).trim() === `3 av ${ADM.moduler.length} fullført`, await side.s.textContent(".ku-fremdrift > span"));
      krev((await side.s.getAttribute(".ku-fortsett", "href")) === "#/kurs/04-personvern-og-modellvalg", "neste");
    });
    await velgSpor(side.s, "forskning");
    await lukk(side.ctx);
  }

  /* ---------- 390 px uten vannrett rulling ---------- */
  await sjekk("390 px: ingen vannrett rulling på Velg retning, retningssidene og modul 1, 7, 9 og 12 i begge retninger, begge temaer", async () => {
    const feil = [];
    for (const t of ["lys", "mork"]) {
      const { ctx, s } = await nySide({ bredde: 390, hoyde: 844, tema: t });
      const sider = [["#/kurs/retning", ".ku-retning"]];
      for (const spor of SPOR) sider.push([`#/kurs@${spor.id}`, ".ku-band-spor"]);
      for (const id of ["01-kom-i-gang", "07-fu-litteratur-og-kilder", "07-adm-brev-epost-og-referat", "09-fu-undervisning-og-vurdering", "09-adm-saksframlegg-og-tall", "12-fu-hele-forskningslopet", "12-adm-en-uke-i-forvaltningen", "15-pa-husholdningsbudsjett"]) {
        sider.push([`#/kurs/${id}`, ".ku-band-modul .ku-band-motiv"]);
      }
      for (const [hash, vent] of sider) {
        const [adresse, spor] = hash.split("@");
        if (spor) await velgSpor(s, spor);
        await til(s, adresse, vent);
        const v = await vannrett(s);
        if (v.dok || v.side) feil.push(`${hash} ${t}: dokument ${v.dok}, .side ${v.side}`);
      }
      await velgSpor(s, "forskning");
      await lukk(ctx);
    }
    krev(!feil.length, feil.join("; "));
  });

  /* ---------- Redusert bevegelse ---------- */
  {
    const side = await nySide({ tema: "mork", redusert: true });
    const { s } = side;
    await sjekk("Redusert bevegelse: ingen animasjoner og ingen .nl-2/.nl-3 på Velg retning, retningssiden og modul 1", async () => {
      for (const [hash, vent] of [["#/kurs/retning", ".ku-retning"], ["#/kurs", ".ku-band-spor"], ["#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv"]]) {
        await til(s, hash, vent);
        await s.waitForTimeout(800);
        const r = await s.evaluate(() => ({ n: document.getAnimations().length, lag: document.querySelectorAll(".nl-2, .nl-3").length, her: getComputedStyle(document.querySelector(".ku-her") ?? document.body).animationName }));
        krev(r.n === 0 && r.lag === 0, `${hash}: ${r.n} animasjoner, ${r.lag} lag`);
        if (hash === "#/kurs") {
          krev(r.her === "none", `.ku-her har animasjonen ${r.her}`);
          await blurr(s);
          await bilde(s, "sporside-redusert-1280-mork");
        }
      }
    });
    await lukk(side.ctx);
  }

  /* ---------- Bare opasitet beveger seg, og ingen requestAnimationFrame i ro ---------- */
  {
    const side = await nySide({ raf: true });
    const { s } = side;
    await sjekk("Uten redusert bevegelse: alle animasjonene animerer bare opacity, og ingen requestAnimationFrame over 3 s i ro", async () => {
      for (const [hash, vent] of [["#/kurs/retning", ".ku-retning"], ["#/kurs", ".ku-band-spor"], ["#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv"]]) {
        await til(s, hash, vent);
        await s.waitForTimeout(1500);
        const r = await s.evaluate(async () => {
          const egenskaper = new Set();
          for (const a of document.getAnimations()) for (const k of a.effect.getKeyframes()) for (const e of Object.keys(k)) if (!["offset", "easing", "composite", "computedOffset"].includes(e)) egenskaper.add(e);
          const n = document.getAnimations().length;
          window.__raf = 0;
          await new Promise((r) => setTimeout(r, 3000));
          return { egenskaper: [...egenskaper], n, raf: window.__raf };
        });
        krev(r.n > 0, `${hash}: ingen animasjoner (nordlyset står stille?)`);
        krev(r.egenskaper.length === 1 && r.egenskaper[0] === "opacity", `${hash}: animerer ${r.egenskaper.join(", ")}`);
        krev(r.raf === 0, `${hash}: ${r.raf} kall til requestAnimationFrame`);
      }
    });
    await sjekk("Pause: nordlyset i båndet står stille når modul 1 er rullet til bunnen, og går igjen øverst", async () => {
      await s.evaluate(() => document.querySelector(".side").scrollTo(0, 1e6));
      await s.waitForFunction(() => document.querySelector(".ku-band .nl-himmel").classList.contains("pause"), null, { timeout: 3000 });
      await s.evaluate(() => document.querySelector(".side").scrollTo(0, 0));
      await s.waitForFunction(() => !document.querySelector(".ku-band .nl-himmel").classList.contains("pause"), null, { timeout: 3000 });
    });
    await lukk(side.ctx);
  }

  /* ---------- Fokus: «Bytt retning», ny modul, tastaturfokus på «Fortsett» ---------- */
  {
    const side = await nySide();
    const { s } = side;
    await til(s, "#/kurs", ".ku-band-spor");
    await sjekk("«Bytt retning» gir fokus til tittelen i Velg retning", async () => {
      await s.focus(".ku-band .ku-bytt");
      await s.keyboard.press("Enter");
      await s.waitForSelector(".ku-valg-hode h1");
      await s.waitForTimeout(300);
      krev((await aktiv(s)).startsWith("h1.sd-tittel|Lær å jobbe med Leiv"), await aktiv(s));
    });
    await sjekk("Velg retning: tastaturfokus på et kort er en hvit ring utenfor kortet, og «Valgt» er den grønne kanten", async () => {
      await s.focus(".ku-retning:has(#ku-retning-administrasjon) .ku-velg");
      await s.keyboard.press("Shift+Tab");
      await s.keyboard.press("Tab");
      const r = await s.evaluate(() => {
        const st = (el) => getComputedStyle(el);
        const fokus = document.querySelector(".ku-retning:has(.ku-velg:focus-visible)");
        const valgt = document.querySelector('.ku-retning[aria-current="true"]');
        return { fokus: fokus && [st(fokus).outlineStyle, st(fokus).outlineColor, st(fokus).outlineOffset], valgt: valgt && [st(valgt).borderTopColor, st(valgt).outlineStyle] };
      });
      krev(r.fokus && r.fokus[0] === "solid" && r.fokus[1] === "rgb(255, 255, 255)" && r.fokus[2] === "4px", `fokus: ${r.fokus}`);
      krev(r.valgt && r.valgt[0] === "rgb(125, 255, 190)" && r.valgt[1] === "none", `valgt: ${r.valgt}`);
      if (BILDER) {
        await s.focus(".ku-retning:has(#ku-retning-forskning) .ku-velg");
        await s.keyboard.press("Shift+Tab");
        await s.keyboard.press("Tab");
        await bilde(s, "sporvalg-fokus-valgt-1280-lys");
      }
    });
    await ro(s);
    await blurr(s);
    await bilde(s, "sporvalg-valgt-1280-lys");
    await til(s, "#/kurs", ".ku-band-spor");
    await s.focus(".ku-fortsett");
    await s.keyboard.press("Shift+Tab");
    await s.keyboard.press("Tab");
    await bilde(s, "sporside-fokus-fortsett-1280-lys");
    await sjekk("Ny modul gir fokus til tittelen i båndet", async () => {
      await s.click(".ku-rad >> nth=4");
      await s.waitForSelector(".ku-band-modul .ku-band-motiv");
      await s.waitForTimeout(400);
      krev((await aktiv(s)).startsWith(`h1|${MODULER.get("05-godt-norsk").tittel}`), await aktiv(s));
    });
    await sjekk("Tabulatorrekkefølgen på modulsiden: tilbakelenken er den eneste i båndet, og Shift+Tab fra tittelen går dit", async () => {
      const iBandet = await s.$$eval(".ku-band a[href], .ku-band button, .ku-band [tabindex]:not([tabindex='-1'])", (e) => e.map((x) => x.className));
      krev(iBandet.length === 1 && iBandet[0].includes("ku-tilbake"), iBandet.join(", "));
      await s.focus(".ku-band-innhold > h1");
      await s.keyboard.press("Shift+Tab");
      krev((await aktiv(s)).startsWith("a.knapp.tekst.liten.ku-tilbake|"), await aktiv(s));
    });
    await lukk(side.ctx);
  }

  /* ---------- Modulsiden ---------- */
  // Casen i modul 1 er prøvd i ett av bildene: fremdriften i casene står i LEIV_HJEM/kurscaser.json.
  const casefil = path.join(hjem, "kurscaser.json");
  for (const [b, h, t] of [[1280, 800, "lys"], [1280, 800, "mork"], [390, 844, "lys"], [390, 844, "mork"]]) {
    const side = await nySide({ bredde: b, hoyde: h, tema: t });
    const { s } = side;
    await til(s, "#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv");
    if (b === 1280 && t === "lys") {
      await sjekk("Modul 1: article med båndet og h1, motivet i båndet, læringsmålet først under båndet", async () => {
        krev(await s.$("article.ku-modulside > header.ku-band.ku-band-modul > .ku-band-innhold > h1"), "h1 i båndet i artikkelen");
        krev(await s.$(".ku-band-himmel[aria-hidden='true'] > img.ku-band-motiv[alt='']"), "motivet");
        krev(await s.$("article.ku-modulside > .ku-modul > .ku-kolonne > p.ku-mal:first-child"), "læringsmålet");
        await bildeSjekk(s, "Modul 1");
      });
      await sjekk("Tabellene fra 641 px: display table og hyphens manual", async () => {
        const r = await s.$eval(".ku-tekst .markdown table", (t) => [getComputedStyle(t).display, getComputedStyle(t).hyphens]);
        krev(r[0] === "table" && r[1] === "manual", r.join(", "));
      });
    }
    await blurr(s);
    await bilde(s, `modul-01-${b}-${t}`);
    if ((b === 1280 && t === "lys") || (b === 390 && t === "mork")) {
      await s.evaluate(() => document.querySelector(".ku-film").scrollIntoView({ block: "center" }));
      await s.waitForSelector(".ku-film .sn-spiller", { timeout: 15_000 });
      await ro(s, 800);
      await bilde(s, `modul-01-film-${b}-${t}`);
    }
    if (!(b === 390 && t === "lys")) {
      await s.evaluate(() => document.querySelector(".ku-tekst .markdown table").scrollIntoView({ block: "center" }));
      await ro(s, 300);
      await bilde(s, `modul-01-tabell-${b}-${t}`);
    }
    if (b === 1280 && t === "lys") {
      await s.evaluate(() => document.querySelector(".ku-case").scrollIntoView({ block: "center" }));
      await ro(s, 300);
      await bilde(s, "modul-01-case-1280-lys");
      await s.evaluate(() => document.querySelector(".ku-fot").scrollIntoView({ block: "center" }));
      await ro(s, 300);
      await sjekk("«Neste» har miniatyren til modul 2 foran ordet, og teksten og title er som før", async () => {
        krev(await s.$(".ku-fot .knapp.primar.ku-neste > .ku-neste-bilde.ku-nattbilde[aria-hidden='true'] > img[src*='#miniatyr']"), "miniatyren");
        krev((await s.textContent(".ku-fot .ku-neste")).trim() === "Neste", await s.textContent(".ku-fot .ku-neste"));
        krev((await s.getAttribute(".ku-fot .ku-neste", "title")) === `Neste: ${MODULER.get("02-filer-og-godkjenning").tittel}`, "title");
      });
      await bilde(s, "modul-01-fot-1280-lys");
    }
    await lukk(side.ctx);
  }
  {
    const side = await nySide({ bredde: 640, hoyde: 800 });
    await til(side.s, "#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv");
    await sjekk("Tabellene til og med 640 px: display block og overflow-x auto (ruller som før), med de samme strekene", async () => {
      const r = await side.s.$eval(".ku-tekst .markdown table", (t) => [getComputedStyle(t).display, getComputedStyle(t).overflowX, getComputedStyle(t).borderTopLeftRadius, getComputedStyle(t.querySelector("td")).borderLeftWidth]);
      krev(r[0] === "block" && r[1] === "auto" && r[2] !== "0px" && r[3] === "0px", r.join(", "));
    });
    await lukk(side.ctx);
  }
  {
    fs.writeFileSync(casefil, JSON.stringify({ "01-vagt-til-tydelig": { provd: new Date().toISOString() } }));
    const side = await nySide({ tema: "mork" });
    const { s } = side;
    await til(s, "#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv");
    await sjekk("Casekortet: flisen med varden lyser når casen er prøvd", async () => {
      krev(await s.$(".ku-case > .ku-case-merke.ku-nattbilde[aria-hidden='true'] > svg path[fill='#7DFFBE']"), "varden lyser ikke");
    });
    await s.evaluate(() => document.querySelector(".ku-case").scrollIntoView({ block: "center" }));
    await ro(s, 300);
    await bilde(s, "modul-01-case-provd-1280-mork");
    // Tastaturfokus på tilbakelenken.
    await s.evaluate(() => document.querySelector(".side").scrollTo(0, 0));
    await s.focus(".ku-band-innhold > h1");
    await s.keyboard.press("Shift+Tab");
    await ro(s, 200);
    await bilde(s, "modul-fokus-tilbake-1280-mork");
    await lukk(side.ctx);
    fs.rmSync(casefil, { force: true });
  }
  {
    const morkt = await nySide({ tema: "mork" });
    await til(morkt.s, "#/kurs/12-fu-hele-forskningslopet", ".ku-band-modul .ku-band-motiv");
    await blurr(morkt.s);
    await bilde(morkt.s, "modul-12-fu-1280-mork");
    await velgSpor(morkt.s, "administrasjon");
    await lukk(morkt.ctx);
    const lyst = await nySide();
    await til(lyst.s, "#/kurs/12-adm-en-uke-i-forvaltningen", ".ku-band-modul .ku-band-motiv");
    await blurr(lyst.s);
    await bilde(lyst.s, "modul-12-adm-1280-lys");
    await velgSpor(lyst.s, "forskning");
    await lukk(lyst.ctx);
  }
  {
    const side = await nySide();
    const { s } = side;
    await til(s, "#/kurs/finnes-ikke", ".ku-finnes-ikke");
    await sjekk("404: båndet uten motiv, med tilbakelenken og den dempede linjen under, og samme høyde", async () => {
      krev(await s.$(".ku-band.ku-band-modul .ku-tilbake"), "tilbakelenken i båndet");
      krev(!(await s.$(".ku-band-motiv")), "motiv ved 404");
      const h = await s.$eval(".ku-band", (b) => b.getBoundingClientRect().height);
      krev(h >= 272, `båndet er ${h} px`);
    });
    await blurr(s);
    await bilde(s, "modul-finnes-ikke-1280-lys");
    await lukk(side.ctx);
  }
  // Plassholderen mens spilleren lastes: ruten til spillerbiten holdes tilbake.
  {
    const side = await nySide();
    const { s } = side;
    const holdt = [];
    await s.route(/\/assets\/SnuttSpiller-[^/]*\.js$/, (r) => holdt.push(r));
    await til(s, "#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv");
    await s.evaluate(() => document.querySelector(".ku-film").scrollIntoView({ block: "center" }));
    await s.waitForSelector(".ku-film-plass .spinner");
    await ro(s, 300);
    await sjekk("Plassholderen for filmen står på natthimmelen (natt-bilde 1), med hvit spinner", async () => {
      const r = await s.$eval(".ku-film-plass", (p) => [getComputedStyle(p).backgroundImage, getComputedStyle(p.querySelector(".spinner")).borderTopColor]);
      krev(/natt-1-1600/.test(r[0]) && r[1] === "rgb(255, 255, 255)", r.join(" | "));
    });
    await bilde(s, "modul-01-film-laster-1280-lys");
    for (const r of holdt) await r.abort().catch(() => {});
    await lukk(side.ctx);
  }

  /* ---------- Kontaktark: båndet på alle modulene og miniatyrene ---------- */
  if (BILDER) {
    const side = await nySide();
    const { s } = side;
    const rader = [];
    for (const id of ALLE_MODULER) {
      await velgSpor(s, SPOR.find((retning) => retning.moduler.includes(id)).id);
      await til(s, `#/kurs/${id}`, ".ku-band-modul .ku-band-motiv");
      await blurr(s);
      rader.push([id, await (await s.$(".ku-band")).screenshot(), 620]);
    }
    await velgSpor(s, "forskning");
    await kontaktark("baand-alle-1280", rader, { kolonner: 2 });
    await lukk(side.ctx);
    const lister = [];
    for (const skala of [1, 2]) {
      for (const spor of SPOR) {
        const sd = await nySide({ hoyde: 1400, skala });
        await velgSpor(sd.s, spor.id);
        await til(sd.s, "#/kurs", ".ku-liste");
        await sd.s.evaluate(() => document.querySelector(".ku-spor").scrollIntoView());
        await ro(sd.s, 300);
        const boks = await sd.s.evaluate(() => {
          const l = [...document.querySelectorAll(".ku-liste")].map((x) => x.getBoundingClientRect());
          const top = Math.min(...l.map((b) => b.top));
          return { x: l[0].left, y: top, width: l[0].width, height: Math.max(...l.map((b) => b.bottom)) - top };
        });
        lister.push([`${spor.tittel}, ${skala}×`, await sd.s.screenshot({ clip: boks }), boks.width * skala]);
        await velgSpor(sd.s, "forskning");
        await lukk(sd.ctx);
      }
    }
    await kontaktark("miniatyrer-alle", lister, { kolonner: 2 });
  }

  /* ---------- Kontrasten ---------- */
  await sjekk("Kontrast: teksten på himmelen har minst 4,5:1 på den laveste pikselen (fokusringen 3:1), alle tilstander", async () => {
    for (const [bredde, hoyde] of [[390, 844], [800, 800], [1024, 768], [1280, 800], [1600, 900]]) {
      for (const tema of ["lys", "mork"]) {
        const side = await nySide({ bredde, hoyde, tema });
        const { s } = side;
        // Båndet er natt i begge temaer: alle modulbåndene måles i lyst tema, modul 1 også i mørkt.
        const moduler = tema === "lys" ? ALLE_MODULER : ["01-kom-i-gang"];
        const sider = [["sporvalg", "#/kurs/retning", ".ku-retning"], ["sporside", "#/kurs", ".ku-band-spor"], ...moduler.map((id) => ["modul", `#/kurs/${id}`, ".ku-band-modul .ku-band-motiv", id])];
        for (const [sidenavn, hash, vent, id] of sider) {
          if (id) await velgSpor(s, SPOR.find((retning) => retning.moduler.includes(id)).id);
          await til(s, hash, vent);
          await blurr(s);
          await s.evaluate(() => document.querySelector(".side").scrollTo(0, 0));
          if (sidenavn === "sporvalg") {
            // Kortene ruller: mål øverst og nederst.
            for (const t of [1, 2, 3]) await malKontrast(s, sidenavn, bredde, tema, t);
            await s.evaluate(() => document.querySelector(".side").scrollTo(0, 1e6));
            for (const t of [1, 2, 3]) await malKontrast(s, sidenavn, bredde, tema, t);
          } else for (const t of [1, 2, 3]) await malKontrast(s, sidenavn, bredde, tema, t);
        }
        // Teksten i plassholderen for filmen (spillerbiten lastes ikke).
        await s.route(/\/assets\/SnuttSpiller-[^/]*\.js$/, (r) => r.abort());
        await til(s, "#/kurs/01-kom-i-gang", ".ku-band-modul .ku-band-motiv");
        await s.evaluate(() => document.querySelector(".ku-film").scrollIntoView({ block: "center" }));
        await s.waitForSelector(".ku-film-plass > span:not(.spinner)", { timeout: 10_000 });
        await ro(s, 200);
        await malKontrast(s, "film", bredde, tema, 1);
        await velgSpor(s, "forskning");
        await lukk(side.ctx);
      }
    }
    const { hake } = skrivKontrast();
    const under = [...kontrast].filter(([k, v]) => v.min < (k.includes("Fokusringen") ? 3 : 4.5));
    krev(hake >= 4.5, `haken ${hake}`);
    krev(!under.length, under.map(([k, v]) => `${k.replace("\t", ": ")} ${v.min.toFixed(2)}:1 (${v.hvor})`).join("\n"));
  });

  /* ---------- Alt fullført ---------- */
  {
    const side = await nySide();
    const { s } = side;
    await fullfor(s, FU.moduler);
    await til(s, "#/kurs", ".ku-band-spor");
    await sjekk("Alt fullført: ingen «Fortsett»-kort, ingen ring, alle vardene grønne og hele stien grønn", async () => {
      krev(!(await s.$(".ku-fortsett-kort")), "kortet finnes");
      krev(!(await s.$(".ku-her")), "ringen finnes");
      const t = await s.$$eval(".ku-varde", (g) => g.map((x) => x.getAttribute("class")));
      krev(t.length === FU.moduler.length * 2 && t.every((x) => x === "ku-varde fullfort"), t.join(","));
      krev((await s.$$("svg path[stroke-dasharray]")).length === 0, "stiplet sti");
    });
    await blurr(s);
    await bilde(s, "sporside-ferdig-1280-lys");
    await lukk(side.ctx);
  }

  await sjekk("Ingen forespørsler gikk til andre opphav enn tjeneren", async () => {
    const andre = [...new Set(forespurt.filter((u) => !u.startsWith(BASE) && !/^(data|blob|about):/.test(u)))];
    krev(!andre.length, andre.join(", "));
  });
} finally {
  for (const ctx of kontekster) await ctx.close().catch(() => {});
  await nettleser.close();
}

const feilet = resultater.filter(([ok]) => !ok);
console.log(`\n${resultater.length - feilet.length} av ${resultater.length} sjekker bestått.${BILDER ? ` Bildene: ${BILDER}` : ""}`);
process.exit(feilet.length ? 1 : 0);
