#!/usr/bin/env node
/* =====================================================================
   Eksport av en film (snutt) til MP4: render-siden tegnes bilde for bilde i Chromium
   (Playwright), og bildene sendes til ffmpeg. Filmen er en ren funksjon av t, så bildene kan fordeles på
   flere nettlesere i sammenhengende biter som settes sammen til slutt.

   node scripts/snutt-mp4.mjs <id eller fil.json> … | --alle
        [--tema lys|mork]        standard lys
        [--fps 30] [--skala 1|2] 1 = 1920 × 1080, 2 = 3840 × 2160
        [--fra s] [--til s]      utsnitt
        [--arbeidere n]          parallelle nettlesere, standard min(4, kjerner)
        [--forhandsvis]          960 × 540, 15 fps, rask koding
        [--uten-lyd]             uten lydspor (standard: bakgrunnsmusikken og lydeffektene, som i spilleren)
        [--svart]                0,4 s fra svart i starten, 0,6 s til svart på slutten
        [--overtittel «1 · Kom i gang»] [--teller «Film 1 av 2»]   tittelkortets små linjer (standard: tomme)
        [--tving]                lag filmen selv om motoren eller valider() finner feil
        [--ui mappe]             bygget grensesnitt (standard LEIV_UI eller dist/ui). --vite: Vite fra kildekoden
        [--ut mappe]             standard ut/snutter

   Skriver <id>-<tema>.mp4 (med --forhandsvis: <id>-<tema>-forhandsvis.mp4), <id>.vtt (bildetekstene),
   <id>.txt (tekstversjonen) og <id>-plakat.jpg, og én linje med lengde, størrelse og tidsbruk.

   Lyden: musikken er ui/src/snutt/lyd/<id>.webm (scripts/snutt-musikk.py), og lydeffektene lages av render-siden
   (snuttEffektspor, de samme lydene og tidene som i spilleren). ffmpeg legger dem sammen som AAC (192 kbit/s,
   128 kbit/s med --forhandsvis). En film uten musikk får bare effektene. --med-lyd er beholdt og gjør ingenting ekstra.
   Kode 0: ferdig. Kode 1: filmen har feil (uten --tving). Kode 2: feil bruk, eller noe mangler (ffmpeg, Chromium, bygg).
   ===================================================================== */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startNettleser, startServer } from "./snutt-kontaktark.mjs";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Stien relativt til mappen når fila ligger der under, ellers hele stien (ikke «../../../tmp/…»). */
const visSti = (f, fra = ROT) => {
  const r = path.relative(fra, f);
  return r && !r.startsWith("..") && !path.isAbsolute(r) ? r : f;
};

const HJELP = `Bruk: node scripts/snutt-mp4.mjs <id eller fil.json> … | --alle
  --tema lys|mork | --fps 30 | --skala 1|2 | --fra s --til s | --arbeidere n
  --forhandsvis | --uten-lyd | --svart | --overtittel «…» --teller «…» | --tving
  --ui dist/ui | --vite | --ut ut/snutter
Kode 0: ferdig. Kode 1: filmen har feil (bruk --tving). Kode 2: feil bruk eller noe mangler.`;

/* ---------- Argumenter ---------- */

export function lesArgumenter(argv) {
  const v = {
    filer: [], alle: false, tema: "lys", fps: null, skala: 1, fra: null, til: null, arbeidere: Math.max(1, Math.min(4, os.cpus().length)),
    forhandsvis: false, medLyd: false, utenLyd: false, svart: false, overtittel: null, teller: null, tving: false,
    ui: process.env.LEIV_UI || path.join(ROT, "dist", "ui"), vite: false, ut: path.join(ROT, "ut", "snutter"), hjelp: false,
  };
  const tall = (a, x) => {
    const n = Number(String(x).replace(",", "."));
    if (!Number.isFinite(n)) throw new Error(`${a} må være et tall.`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const neste = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} trenger en verdi.`);
      return x;
    };
    if (a === "--alle") v.alle = true;
    else if (a === "--tema") v.tema = neste();
    else if (a === "--fps") v.fps = tall(a, neste());
    else if (a === "--skala") v.skala = tall(a, neste());
    else if (a === "--fra") v.fra = tall(a, neste());
    else if (a === "--til") v.til = tall(a, neste());
    else if (a === "--arbeidere") v.arbeidere = Math.max(1, Math.round(tall(a, neste())));
    else if (a === "--forhandsvis") v.forhandsvis = true;
    else if (a === "--med-lyd") v.medLyd = true;
    else if (a === "--uten-lyd") v.utenLyd = true;
    else if (a === "--svart") v.svart = true;
    else if (a === "--overtittel") v.overtittel = neste();
    else if (a === "--teller") v.teller = neste();
    else if (a === "--tving") v.tving = true;
    else if (a === "--ui") v.ui = path.resolve(neste());
    else if (a === "--vite") v.vite = true;
    else if (a === "--ut") v.ut = path.resolve(neste());
    else if (a === "--hjelp" || a === "-h") v.hjelp = true;
    else if (a.startsWith("--")) throw new Error(`Ukjent valg ${a}. Se --hjelp.`);
    else v.filer.push(a);
  }
  if (!["lys", "mork"].includes(v.tema)) throw new Error("--tema må være lys eller mork.");
  if (![1, 2].includes(v.skala)) throw new Error("--skala må være 1 eller 2.");
  if (v.fps === null) v.fps = v.forhandsvis ? 15 : 30;
  if (!(v.fps >= 1 && v.fps <= 120)) throw new Error("--fps må være mellom 1 og 120.");
  if (v.fra !== null && v.til !== null && v.til <= v.fra) throw new Error("--til må være etter --fra.");
  if (v.medLyd && v.utenLyd) throw new Error("--med-lyd og --uten-lyd kan ikke brukes sammen.");
  return v;
}

/** Fila for en id (kurs/snutter, så test/fixtures/snutter) eller en sti. */
function finnFil(navn) {
  if (navn.endsWith(".json") || navn.includes("/") || navn.includes(path.sep)) return path.resolve(navn);
  for (const mappe of ["kurs/snutter", "test/fixtures/snutter"]) {
    const f = path.join(ROT, mappe, `${navn}.json`);
    if (fs.existsSync(f)) return f;
  }
  return path.join(ROT, "kurs/snutter", `${navn}.json`);
}

/** Bildene [fra, til) delt i sammenhengende biter, én per arbeider (minst 2 s per bit). */
export function biter(antall, arbeidere, fps) {
  const n = Math.max(1, Math.min(arbeidere, Math.floor(antall / Math.max(1, 2 * fps)) || 1));
  const ut = [];
  for (let i = 0; i < n; i++) {
    const a = Math.round((i * antall) / n);
    const b = Math.round(((i + 1) * antall) / n);
    if (b > a) ut.push([a, b]);
  }
  return ut;
}

const mb = (b) => `${(b / 1048576).toFixed(1).replace(".", ",")} MB`;
const sek = (s) => `${(Math.round(s * 10) / 10).toString().replace(".", ",")} s`;

/* ---------- ffmpeg ---------- */

function harFfmpeg() {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-version"], { stdio: "ignore" });
  return r.status === 0;
}

function kjorFfmpeg(args) {
  return new Promise((los, feil) => {
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", feil);
    p.on("close", (kode) => (kode === 0 ? los() : feil(new Error(`ffmpeg feilet (${kode}): ${err.trim().split("\n").slice(-3).join(" | ")}`))));
  });
}

/** En ffmpeg-prosess som tar PNG-bilder på standard inn og skriver én bit. */
function lagKoder(fil, v, filter) {
  const koding = v.forhandsvis ? ["-preset", "veryfast", "-crf", "24"] : ["-preset", "slow", "-crf", "18", "-tune", "animation"];
  const args = [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "image2pipe", "-framerate", String(v.fps), "-c:v", "png", "-i", "-",
    ...(filter ? ["-vf", filter] : []),
    "-c:v", "libx264", ...koding, "-pix_fmt", "yuv420p", "-g", String(Math.round(2 * v.fps)), "-r", String(v.fps),
    fil,
  ];
  const p = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
  const ferdig = new Promise((los, feil) => {
    p.on("error", feil);
    p.on("close", (kode) => (kode === 0 ? los() : feil(new Error(`ffmpeg feilet (${kode}): ${err.trim().split("\n").slice(-3).join(" | ")}`))));
  });
  return {
    async skriv(buf) {
      if (!p.stdin.write(buf)) await new Promise((r) => p.stdin.once("drain", r));
    },
    async avslutt() {
      p.stdin.end();
      await ferdig;
    },
    drep: () => p.kill("SIGKILL"),
  };
}

/* ---------- Lyden ---------- */

const LYDMAPPE = path.join(ROT, "ui", "src", "snutt", "lyd");

/**
 * Musikken til filmen (ui/src/snutt/lyd/<id>.webm), eller null. `utdatert` når filmens JSON er endret etter at musikken
 * ble laget (manifest.json har en SHA-256 av JSON-fila): da brukes den likevel, med en advarsel.
 */
export function finnMusikk(id, json) {
  const fil = path.join(LYDMAPPE, `${id}.webm`);
  if (!fs.existsSync(fil)) return null;
  let utdatert = true;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(LYDMAPPE, "manifest.json"), "utf8"));
    utdatert = m.filmer?.[id]?.json !== createHash("sha256").update(json).digest("hex");
  } catch {
    /* uten manifest: regnes som utdatert */
  }
  return { fil, utdatert };
}

/**
 * Lyd-delen av ffmpeg-kommandoen: inngangene (fra indeks 1, etter bildene) og filteret. Musikken klippes til utsnittet,
 * effektene (s16le, 48 kHz, stereo) dekker det allerede. Begge fylles ut til `varighet`, legges sammen uten
 * at nivået endres, og tones inn og ut med --svart.
 */
export function lydargumenter({ musikk, effekter, fra, varighet, svart }) {
  const inn = [];
  const filter = [];
  const navn = [];
  const D = varighet.toFixed(3);
  if (musikk) {
    inn.push("-ss", fra.toFixed(3), "-t", D, "-i", musikk);
    filter.push(`[${1 + navn.length}:a]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=${D}[m]`);
    navn.push("[m]");
  }
  if (effekter) {
    inn.push("-f", "s16le", "-ar", "48000", "-ac", "2", "-i", effekter);
    filter.push(`[${1 + navn.length}:a]apad=whole_dur=${D}[e]`);
    navn.push("[e]");
  }
  if (!navn.length) return null;
  // amix deler på antall innganger: volume=2 gir summen uendret (som miksen i prøven).
  let kjede = navn.length === 2 ? `${navn.join("")}amix=inputs=2:duration=longest:dropout_transition=0,volume=2,` : `${navn[0]}`;
  kjede += `atrim=0:${D}`;
  if (svart) kjede += `,afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, varighet - 0.6).toFixed(3)}:d=0.6`;
  filter.push(`${kjede}[lyd]`);
  return { inn, filter: filter.join(";") };
}

/** Effektsporet fra render-siden, i biter på 20 s, skrevet som rå PCM til fila. false når siden ikke kan lage det. */
async function hentEffekter(side, fra, til, fil) {
  if (!(await side.evaluate(() => typeof window.snuttEffektspor === "function"))) return false;
  const fd = fs.openSync(fil, "w");
  try {
    for (let a = fra; a < til - 1e-6; a += 20) {
      const b64 = await side.evaluate(([x, y]) => window.snuttEffektspor(x, y), [a, Math.min(til, a + 20)]);
      fs.writeSync(fd, Buffer.from(b64, "base64"));
    }
  } finally {
    fs.closeSync(fd);
  }
  return true;
}

/* ---------- Render-siden ---------- */

function sideadresse(adresse, v) {
  const q = new URLSearchParams({ modus: "render", tema: v.tema });
  if (!v.forhandsvis) q.set("oppl", "2560");
  if (v.overtittel) q.set("overtittel", v.overtittel);
  if (v.teller) q.set("teller", v.teller);
  return `${adresse}snutt.html?${q}`;
}

async function apneSide(nettleser, adresse, snuttTekst, v) {
  const ctx = await nettleser.newContext({
    viewport: v.forhandsvis ? { width: 960, height: 540 } : { width: 1920, height: 1080 },
    deviceScaleFactor: v.forhandsvis ? 1 : v.skala,
    colorScheme: v.tema === "mork" ? "dark" : "light",
    reducedMotion: "no-preference",
  });
  const side = await ctx.newPage();
  const sidefeil = [];
  side.on("pageerror", (e) => sidefeil.push(e.message));
  await side.addInitScript((j) => {
    window.__SNUTT__ = j;
  }, snuttTekst);
  await side.goto(sideadresse(adresse, v), { waitUntil: "load", timeout: 120000 });
  let info;
  try {
    info = await side.evaluate(() => window.klar);
  } catch (e) {
    await ctx.close();
    throw new Error(`Render-siden feilet: ${String(e.message).split("\n")[0]}${sidefeil.length ? ` (${sidefeil[0]})` : ""}`);
  }
  const cdp = await ctx.newCDPSession(side);
  /** Ett bilde som PNG. Raskere enn page.screenshot (ingen ekstra venting), samme piksler. */
  const bilde = async () => {
    const r = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, captureBeyondViewport: false });
    return Buffer.from(r.data, "base64");
  };
  return { ctx, side, info, bilde, sidefeil };
}

/* ---------- Én film ---------- */

async function lagMp4(nettleser, adresse, fil, v) {
  const start = Date.now();
  const tekst = fs.readFileSync(fil, "utf8");
  const snutt = JSON.parse(tekst);
  const id = snutt.id ?? path.basename(fil, ".json");

  const hoved = await apneSide(nettleser, adresse, tekst, v);
  const info = hoved.info;
  const feil = [...info.feil.map((f) => (f.t === undefined ? f.tekst : `${sek(f.t)}: ${f.tekst}`)), ...info.valider.feil.map((f) => `${f.sti}: ${f.tekst}`)];
  if (feil.length && !v.tving) {
    await hoved.ctx.close();
    return { id, feil };
  }

  const fra = Math.max(0, v.fra ?? 0);
  const til = Math.min(info.varighet, v.til ?? info.varighet);
  if (fra >= til) {
    await hoved.ctx.close();
    throw new Error(`--fra ${sek(fra)} er ikke før slutten av filmen (${sek(info.varighet)}).`);
  }
  const antall = Math.max(1, Math.round((til - fra) * v.fps));
  const varighet = antall / v.fps;
  fs.mkdirSync(v.ut, { recursive: true });
  const midl = fs.mkdtempSync(path.join(os.tmpdir(), `leiv-mp4-${id}-`));

  // Tekstene og plakaten fra hovedsiden.
  fs.writeFileSync(path.join(v.ut, `${id}.vtt`), await hoved.side.evaluate(() => window.snuttVtt()));
  fs.writeFileSync(path.join(v.ut, `${id}.txt`), await hoved.side.evaluate(() => window.snuttTekstversjon()));
  await hoved.side.evaluate((t) => window.tegn(t), info.plakat);
  await hoved.side.screenshot({ path: path.join(v.ut, `${id}-plakat.jpg`), type: "jpeg", quality: 90 });

  // Lyden: musikken fra ui/src/snutt/lyd/ og effektene fra render-siden (samme tider som i spilleren).
  const musikk = v.utenLyd ? null : finnMusikk(id, tekst);
  const effektfil = path.join(midl, "effekter.raw");
  const effekter = !v.utenLyd && (await hentEffekter(hoved.side, fra, fra + varighet, effektfil));
  const lydmerknader = [];
  if (musikk?.utdatert) lydmerknader.push("musikken er laget for en eldre utgave av filmen (kjør python3 scripts/snutt-musikk.py)");
  if (!v.utenLyd && !effekter) lydmerknader.push("render-siden kan ikke lage lydeffektene (bygg grensesnittet på nytt)");

  // Bitene: hovedsiden tar den første, nye sider resten.
  const deler = biter(antall, v.arbeidere, v.fps);
  const sider = [hoved, ...(await Promise.all(deler.slice(1).map(() => apneSide(nettleser, adresse, tekst, v))))];
  const koder = [];
  try {
    await Promise.all(
      deler.map(async ([a, b], i) => {
        const s = sider[i];
        const delfil = path.join(midl, `bit-${String(i).padStart(2, "0")}.mp4`);
        const filter = [];
        if (v.svart && a === 0) filter.push("fade=t=in:st=0:d=0.4");
        if (v.svart && b === antall) filter.push(`fade=t=out:st=${Math.max(0, (b - a) / v.fps - 0.6).toFixed(3)}:d=0.6`);
        const k = lagKoder(delfil, v, filter.join(","));
        koder.push(k);
        for (let n = a; n < b; n++) {
          await s.side.evaluate((t) => window.tegn(t), fra + n / v.fps);
          await k.skriv(await s.bilde());
        }
        await k.avslutt();
        if (s.sidefeil.length) throw new Error(`Feil på siden: ${s.sidefeil[0]}`);
      }),
    );
  } catch (e) {
    for (const k of koder) k.drep();
    fs.rmSync(midl, { recursive: true, force: true });
    throw e;
  } finally {
    await Promise.all(sider.map((s) => s.ctx.close().catch(() => {})));
  }

  // Bitene settes sammen uten ny koding, med stille lyd ved behov, og faststart for nettet.
  const liste = path.join(midl, "biter.txt");
  fs.writeFileSync(liste, deler.map((_, i) => `file '${path.join(midl, `bit-${String(i).padStart(2, "0")}.mp4`)}'`).join("\n") + "\n");
  const navn = `${id}-${v.tema}${v.forhandsvis ? "-forhandsvis" : ""}${v.fra !== null || v.til !== null ? `-${String(fra).replace(".", "_")}-${String(til).replace(".", "_")}` : ""}.mp4`;
  const utfil = path.join(v.ut, navn);
  const lyd = v.utenLyd ? null : lydargumenter({ musikk: musikk?.fil ?? null, effekter: effekter ? effektfil : null, fra, varighet, svart: v.svart });
  await kjorFfmpeg([
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "concat", "-safe", "0", "-i", liste,
    ...(lyd ? lyd.inn : []),
    ...(lyd ? ["-filter_complex", lyd.filter, "-map", "0:v:0", "-map", "[lyd]"] : []),
    "-c:v", "copy", ...(lyd ? ["-c:a", "aac", "-b:a", v.forhandsvis ? "128k" : "192k", "-ar", "48000", "-shortest"] : []),
    "-movflags", "+faststart", utfil,
  ]);
  fs.rmSync(midl, { recursive: true, force: true });
  const bredde = v.forhandsvis ? 960 : 1920 * v.skala;
  const hoyde = v.forhandsvis ? 540 : 1080 * v.skala;
  const tid = (Date.now() - start) / 1000;
  const lydtekst = v.utenLyd ? "uten lyd" : musikk && effekter ? "musikk og effekter" : musikk ? "musikk" : effekter ? "effekter" : "uten lyd";
  return { id, utfil, antall, varighet, bredde, hoyde, storrelse: fs.statSync(utfil).size, tid, arbeidere: deler.length, advarsler: feil, lydtekst, lydmerknader };
}

/* ---------- Hovedløkka ---------- */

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
    console.error(`Fant ikke ${finnesIkke.map((f) => visSti(f)).join(", ")}.`);
    return 2;
  }
  if (!v.vite && !fs.existsSync(path.join(v.ui, "snutt.html"))) {
    console.error(`Fant ikke ${visSti(path.join(v.ui, "snutt.html"), process.cwd())}. Kjør npm run bygg:ui først (eller bruk --vite).`);
    return 2;
  }
  if (!harFfmpeg()) {
    console.error("Fant ikke ffmpeg. Installer ffmpeg (brew install ffmpeg / apt install ffmpeg).");
    return 2;
  }

  let server;
  let nettleser;
  let kode = 0;
  try {
    server = await startServer(v.vite ? null : v.ui);
    nettleser = await startNettleser();
    for (const fil of filer) {
      const navn = visSti(fil);
      try {
        const r = await lagMp4(nettleser, server.adresse, fil, v);
        if (!r.utfil) {
          console.log(`${navn}: ${r.feil.length} feil. Ingen film laget (bruk --tving for å lage den likevel).`);
          for (const f of r.feil) console.log(`  ✗ ${f}`);
          kode = Math.max(kode, 1);
          continue;
        }
        const fart = (r.antall / r.tid).toFixed(0);
        console.log(
          `${navn}: ${sek(r.varighet)} · ${r.antall} bilder · ${r.bredde}×${r.hoyde} · ${mb(r.storrelse)} · ${sek(r.tid)} (${fart} bilder/s, ${r.arbeidere} ${r.arbeidere === 1 ? "arbeider" : "arbeidere"}) · ${r.lydtekst} → ${visSti(r.utfil, process.cwd())}`,
        );
        for (const m of r.lydmerknader) console.log(`  ⚠ ${m}`);
        for (const f of r.advarsler) console.log(`  ⚠ ${f} (laget med --tving)`);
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

// Kjøres bare som skript (testene importerer lesArgumenter og biter).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
