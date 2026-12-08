#!/usr/bin/env node
/**
 * Lager ikonene og bildene til skrivebordsappen på nytt:
 *
 *   build/ikon.icns              macOS (ic07–ic14, icp4, icp5: 16–1024 px, PNG), logo med luft og skygge etter Apples mal
 *   build/ikon.ico               Windows (16, 24, 32, 48, 64, 128 som 32-biters BMP og 256 som PNG), logo nesten kant i kant
 *   build/ikon.png               1024 px, samme som macOS-ikonet (Linux og README)
 *   build/dmg-bakgrunn.png       540 × 380, nordlyset med ordmerket (og @2x, 1080 × 760)
 *   app/oppstart/natt-1.webp     bildene bak oppstartsvinduet (1040 × 680, dobbel oppløsning for 520 × 340)
 *   app/oppstart/natt-2.webp
 *
 * Kilder: ui/src/assets/logo.svg, ui/src/assets/ordmerke.svg og stillbildene fra filmens nattscene i
 * ui/src/assets/oppstart/ (de samme som bak oppstartsveiviseren). Alt tegnes av Chromium (playwright-core), så
 * filtrene i logoen blir som i nettleseren. Filformatene skrives av dette skriptet, uten flere avhengigheter.
 *
 * Bruk: node build/lag-ikoner.mjs
 * Finner ikke playwright-core nettleseren: «npx playwright-core install chromium», eller sett LEIV_CHROMIUM til en
 * Chromium/Chrome-binær.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = path.join(ROT, "build");
const OPPSTART = path.join(ROT, "app", "oppstart");
const ASSETS = path.join(ROT, "ui", "src", "assets");

const logo = fs.readFileSync(path.join(ASSETS, "logo.svg"), "utf8");
const ordmerke = fs.readFileSync(path.join(ASSETS, "ordmerke.svg"), "utf8");
const natt = (n, bredde) => `data:image/webp;base64,${fs.readFileSync(path.join(ASSETS, "oppstart", `natt-${n}-${bredde}.webp`)).toString("base64")}`;

/** Ordmerket med hvite bokstaver og turkis ledestjerne (som i veiviseren, ui/src/stiler/veiviser.css). */
const hvittOrdmerke = ordmerke
  .replace('fill="currentColor"', 'fill="#ffffff"')
  .replace(/var\(--lv-prikk-1,[^)]+\)/, "#1fc8b4")
  .replace(/var\(--lv-prikk-2,[^)]+\)/, "#2fd3c6")
  .replace(/var\(--lv-prikk-3,[^)]+\)/, "#3ed6cf")
  .replace(/var\(--lv-prikk-4,[^)]+\)/, "#7ff0e6");

const nettleser = await chromium.launch(process.env.LEIV_CHROMIUM ? { executablePath: process.env.LEIV_CHROMIUM } : {});
const side = await nettleser.newPage();
await side.setContent("<!doctype html><body style='margin:0;background:transparent'></body>");

/**
 * Tegner logoen på et kvadratisk lerret. `andel` er hvor stor logoen er (Apple: 824 av 1024), `skygge` gir
 * macOS-skyggen. Gir PNG, og RGBA-pikslene når `medPiksler` er satt.
 */
async function tegnLogo(storrelse, andel, skygge, medPiksler = false) {
  return side.evaluate(
    async ({ svg, storrelse, andel, skygge, medPiksler }) => {
      const s = Math.round(storrelse * andel);
      const kilde = svg.replace(/width="64" height="64"/, `width="${s}" height="${s}"`);
      const bilde = new Image();
      bilde.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(kilde)))}`;
      await bilde.decode();
      const lerret = document.createElement("canvas");
      lerret.width = lerret.height = storrelse;
      const ctx = lerret.getContext("2d");
      const x = Math.round((storrelse - s) / 2);
      const y = skygge ? Math.round((storrelse - s) / 2 - storrelse * 0.01) : x;
      if (skygge) {
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.32)";
        ctx.shadowBlur = storrelse * 0.022;
        ctx.shadowOffsetY = storrelse * 0.012;
        ctx.drawImage(bilde, x, y, s, s);
        ctx.restore();
      }
      ctx.drawImage(bilde, x, y, s, s);
      const rgba = medPiksler ? Array.from(ctx.getImageData(0, 0, storrelse, storrelse).data) : [];
      return { png: lerret.toDataURL("image/png").split(",")[1], rgba };
    },
    { svg: logo, storrelse, andel, skygge, medPiksler },
  ).then((r) => ({ png: Buffer.from(r.png, "base64"), rgba: Buffer.from(r.rgba) }));
}

/* ---------- ICNS (macOS) ---------- */

async function lagIcns() {
  const typer = [
    ["icp4", 16],
    ["icp5", 32],
    ["ic11", 32],
    ["ic12", 64],
    ["ic07", 128],
    ["ic13", 256],
    ["ic08", 256],
    ["ic14", 512],
    ["ic09", 512],
    ["ic10", 1024],
  ];
  const ferdige = new Map();
  const deler = [];
  for (const [type, s] of typer) {
    if (!ferdige.has(s)) ferdige.set(s, (await tegnLogo(s, 824 / 1024, s >= 64)).png);
    const png = ferdige.get(s);
    const hode = Buffer.alloc(8);
    hode.write(type, 0, "ascii");
    hode.writeUInt32BE(png.length + 8, 4);
    deler.push(hode, png);
  }
  const innhold = Buffer.concat(deler);
  const hode = Buffer.alloc(8);
  hode.write("icns", 0, "ascii");
  hode.writeUInt32BE(innhold.length + 8, 4);
  fs.writeFileSync(path.join(BUILD, "ikon.icns"), Buffer.concat([hode, innhold]));
  fs.writeFileSync(path.join(BUILD, "ikon.png"), ferdige.get(1024));
}

/* ---------- ICO (Windows) ---------- */

/** 32-biters BMP uten filhode (slik ICO vil ha det): BITMAPINFOHEADER, pikslene nedenfra og opp i BGRA, og AND-masken. */
function bmpForIco(rgba, s) {
  const hode = Buffer.alloc(40);
  hode.writeUInt32LE(40, 0);
  hode.writeInt32LE(s, 4);
  hode.writeInt32LE(s * 2, 8); // høyden dobbel: XOR-bildet og AND-masken
  hode.writeUInt16LE(1, 12);
  hode.writeUInt16LE(32, 14);
  hode.writeUInt32LE(0, 16); // BI_RGB
  const piksler = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const j = ((s - 1 - y) * s + x) * 4;
      piksler[j] = rgba[i + 2];
      piksler[j + 1] = rgba[i + 1];
      piksler[j + 2] = rgba[i];
      piksler[j + 3] = rgba[i + 3];
    }
  }
  const radbytes = Math.ceil(s / 32) * 4;
  const maske = Buffer.alloc(radbytes * s); // alt 0: gjennomsiktigheten står i alfakanalen
  return Buffer.concat([hode, piksler, maske]);
}

async function lagIco() {
  const storrelser = [16, 24, 32, 48, 64, 128, 256];
  const bilder = [];
  for (const s of storrelser) {
    const { png, rgba } = await tegnLogo(s, s <= 32 ? 1 : 0.94, false, s < 256);
    bilder.push({ s, data: s === 256 ? png : bmpForIco(rgba, s) });
  }
  const hode = Buffer.alloc(6 + 16 * bilder.length);
  hode.writeUInt16LE(0, 0);
  hode.writeUInt16LE(1, 2); // ikon
  hode.writeUInt16LE(bilder.length, 4);
  let pos = hode.length;
  bilder.forEach(({ s, data }, i) => {
    const o = 6 + i * 16;
    hode.writeUInt8(s >= 256 ? 0 : s, o);
    hode.writeUInt8(s >= 256 ? 0 : s, o + 1);
    hode.writeUInt8(0, o + 2);
    hode.writeUInt8(0, o + 3);
    hode.writeUInt16LE(1, o + 4);
    hode.writeUInt16LE(32, o + 6);
    hode.writeUInt32LE(data.length, o + 8);
    hode.writeUInt32LE(pos, o + 12);
    pos += data.length;
  });
  fs.writeFileSync(path.join(BUILD, "ikon.ico"), Buffer.concat([hode, ...bilder.map((b) => b.data)]));
}

/* ---------- Bakgrunnen i dmg-en og bildene bak oppstartsvinduet ---------- */

async function skjermbilde(html, bredde, hoyde, skala, fil, type = "png") {
  const p = await nettleser.newPage({ viewport: { width: bredde, height: hoyde }, deviceScaleFactor: skala });
  await p.setContent(html, { waitUntil: "load" });
  await p.evaluate(() => Promise.all([...document.images].map((b) => b.decode())));
  if (type === "png") {
    await p.screenshot({ path: fil, type: "png" });
  } else {
    // WebP via lerretet (Playwright tar bare PNG og JPEG).
    const data = await p.evaluate(async ({ b, h }) => {
      const bilde = document.querySelector("img");
      const l = document.createElement("canvas");
      l.width = b;
      l.height = h;
      const ctx = l.getContext("2d");
      const skala = Math.max(b / bilde.naturalWidth, h / bilde.naturalHeight);
      const w = bilde.naturalWidth * skala;
      const hh = bilde.naturalHeight * skala;
      ctx.drawImage(bilde, (b - w) / 2, (h - hh) * 0.42, w, hh);
      return l.toDataURL("image/webp", 0.82).split(",")[1];
    }, { b: bredde * skala, h: hoyde * skala });
    fs.writeFileSync(fil, Buffer.from(data, "base64"));
  }
  await p.close();
}

function dmgHtml(bilde) {
  return `<!doctype html><html><head><style>
    html, body { margin: 0; width: 540px; height: 380px; overflow: hidden; background: #03060f; }
    .himmel { position: absolute; inset: 0; background: url("${bilde}") 50% 38% / cover; }
    .slor { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(3,6,15,.25) 0%, rgba(3,6,15,.18) 35%, rgba(3,6,15,.55) 75%, rgba(3,6,15,.75) 100%); }
    .merke { position: absolute; left: 0; right: 0; top: 38px; display: flex; justify-content: center; filter: drop-shadow(0 2px 14px rgba(3,6,15,.6)); }
    .merke svg { height: 40px; width: auto; }
    .pil { position: absolute; left: 246px; top: 186px; width: 48px; height: 28px; opacity: .55; }
  </style></head><body>
    <div class="himmel"></div><div class="slor"></div>
    <div class="merke">${hvittOrdmerke.replace(/width="[^"]+" height="[^"]+"/, "")}</div>
    <svg class="pil" viewBox="0 0 48 28" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h38M32 5l10 9-10 9"/></svg>
  </body></html>`;
}

const bakgrunnHtml = (bilde) => `<!doctype html><body style="margin:0"><img src="${bilde}" style="display:none"></body>`;

fs.mkdirSync(BUILD, { recursive: true });
fs.mkdirSync(OPPSTART, { recursive: true });
await lagIcns();
await lagIco();
await skjermbilde(dmgHtml(natt(1, 1600)), 540, 380, 1, path.join(BUILD, "dmg-bakgrunn.png"));
await skjermbilde(dmgHtml(natt(1, 2560)), 540, 380, 2, path.join(BUILD, "dmg-bakgrunn@2x.png"));
await skjermbilde(bakgrunnHtml(natt(1, 1600)), 520, 340, 2, path.join(OPPSTART, "natt-1.webp"), "webp");
await skjermbilde(bakgrunnHtml(natt(2, 1600)), 520, 340, 2, path.join(OPPSTART, "natt-2.webp"), "webp");
await nettleser.close();

for (const f of ["build/ikon.icns", "build/ikon.ico", "build/ikon.png", "build/dmg-bakgrunn.png", "build/dmg-bakgrunn@2x.png", "app/oppstart/natt-1.webp", "app/oppstart/natt-2.webp"]) {
  console.log(`${f.padEnd(28)} ${(fs.statSync(path.join(ROT, f)).size / 1024).toFixed(0).padStart(5)} kB`);
}
