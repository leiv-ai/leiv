/**
 * Filmspilleren: spilleren, forfattervisningen, MP4-eksporten og lovsjekken.
 *
 * Uten nettleser: tidslinjens segmenter og verditekst, tekstversjonen og tidene i aria-label, stillbildetekstene,
 * lovsjekkens tolking av `lov vis`, sammenligningen ordrett med «…» og punkter, ordforskjellen, MP4-argumentene og
 * sammenligningen av skjermbilder.
 *
 * I Chromium (render-siden fra Vite med ?modus=spiller, hoppes over når Chromium mangler, som i CI):
 * hurtigtastene bare med fokus i spilleren, kapittelmenyen, hastighet 0,75×, «Tekst», slutt med «Neste film ›»,
 * «Fra start», stillbildemodus ved redusert bevegelse, smal visning ved 390 px, mørkt tema, pseudo-fullskjerm,
 * ordet «film» (aldri «snutt»), forfattervisningen, og lyden (ingenting før ▶, pause, hopp, fart, M og «Spill igjen»).
 * MP4: et kort utsnitt gir mp4 med lyd, vtt, txt og plakat (krever ffmpeg).
 * Lovsjekken mot ekte lovdata kjøres bare når LEIV_HJEM er satt og dist/cli.js finnes (den trenger lovdata).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { kortVarighet, tekstversjon, varighetTekst, type Transkripsjon } from "../ui/src/snutt/tekstspor.ts";
import { segmenter, tidFraAndel, verditekst } from "../ui/src/snutt/Tidslinje.tsx";
import { kapitteltekster } from "../ui/src/snutt/Stillbilder.tsx";

const rot = path.resolve(import.meta.dirname, "..");
const kjor = promisify(execFile);
const L = (await import("../scripts/snutt-lovsjekk.mjs")) as typeof import("../scripts/snutt-lovsjekk.mjs");
const M = (await import("../scripts/snutt-mp4.mjs")) as typeof import("../scripts/snutt-mp4.mjs");

/* ---------- Uten nettleser ---------- */

test("tidslinjen: segmenter per kapittel, tid fra posisjon og verditekst", () => {
  const kap = [
    { start: 0, tittel: "Oppdraget" },
    { start: 16, tittel: "Godkjenning" },
    { start: 54.5, tittel: "Oppsummering" },
  ];
  const s = segmenter(kap, 70);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((x) => [x.start, x.slutt]), [[0, 16], [16, 54.5], [54.5, 70]]);
  assert.ok(Math.abs(s.reduce((a, x) => a + x.bredde, 0) - 1) < 1e-9);
  assert.equal(segmenter([], 70).length, 1);
  assert.equal(tidFraAndel(0.5, 70), 35);
  assert.equal(tidFraAndel(-1, 70), 0);
  assert.equal(tidFraAndel(2, 70), 70);
  assert.equal(verditekst(18.4, 70, kap), "0:18 av 1:10, kapittel 2: Godkjenning");
  assert.equal(verditekst(5, 70, []), "0:05 av 1:10");
});

test("tider i aria-label og kontrollene, og tekstversjonen som ren tekst", () => {
  assert.equal(varighetTekst(70), "1 minutt 10 sekunder");
  assert.equal(varighetTekst(95), "1 minutt 35 sekunder");
  assert.equal(varighetTekst(120), "2 minutter");
  assert.equal(varighetTekst(61), "1 minutt 1 sekund");
  assert.equal(kortVarighet(95), "1 min 35 s");
  assert.equal(kortVarighet(60), "1 min");
  const t: Transkripsjon = {
    kapitler: [
      { tittel: "Oppdraget", start: 0, biter: [{ t: 0, tekst: "Natthimmel.", rolle: "alt" }, { t: 0, tekst: "Fra notater til referat.", rolle: "tekst" }] },
      { tittel: "Godkjenning", start: 16, biter: [{ t: 21.6, tekst: "Leiv spør før en fil lages.", rolle: "tekst" }] },
    ],
  };
  const ren = tekstversjon("Fra notater til referat", 70, t);
  assert.match(ren, /^Fra notater til referat · 1:10\n/);
  assert.match(ren, /\n1  Oppdraget  \(0:00\)\n/);
  assert.match(ren, /Bilde: Natthimmel\./);
  assert.match(ren, / 0:21  Leiv spør før en fil lages\./);
  assert.doesNotMatch(ren, /snutt/i);
  assert.deepEqual(kapitteltekster(t, 0), ["Fra notater til referat."]);
  assert.deepEqual(kapitteltekster(t, 5), []);
});

/** `lov vis offentleglova 14` slik CLI-en skriver den (med farger). */
const OFFL14 = [
  "\x1b[1mOffentleglova – offl § 14\x1b[0m Dokument utarbeidde for eiga saksførebuing (organinterne dokument)",
  "",
  "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.",
  "",
  "Første ledd gjeld ikkje:",
  "a. dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,",
  "b. generelle retningslinjer for saksbehandlinga til organet,",
  "c. føredrag til saker som er avgjorde av Kongen i statsråd, og",
  "d. presedenskort og liknande, men ikkje dersom kortet gjengir organinterne vurderingar.",
  "",
  "Kongen kan gi forskrift om at det ikkje skal kunne gjerast unntak etter første ledd i paragrafen her for bestemte dokument i bestemte statlege eller statleg tilknytte organ.",
  "",
  "\x1b[2mhttps://lovdata.no/lov/2006-05-19-16/§14\x1b[0m",
].join("\n");

test("lovsjekk: tolker `lov vis` (tittel, overskrift, ledd, punkter og lenke)", () => {
  const l = L.tolkLovVis(OFFL14);
  assert.equal(l.tittel, "Offentleglova – offl § 14");
  assert.equal(l.lovnavn, "Offentleglova");
  assert.equal(L.paragrafNokkel(l.paragraf), "14");
  assert.equal(l.overskrift, "Dokument utarbeidde for eiga saksførebuing (organinterne dokument)");
  assert.equal(l.ledd.length, 3);
  assert.equal(l.ledd[1].tekst, "Første ledd gjeld ikkje:");
  assert.deepEqual(l.ledd[1].punkter.map((p) => p.merke), ["a", "b", "c", "d"]);
  assert.equal(l.lenke, "https://lovdata.no/lov/2006-05-19-16/§14");
  // Uten farger: overskriften står etter paragrafnummeret.
  assert.equal(L.tolkLovVis(OFFL14.replace(/\x1b\[[0-9;]*m/g, "")).overskrift, l.overskrift);
  assert.equal(L.paragrafNokkel("artikkel 9"), "9");
  assert.equal(L.paragrafNokkel("§ 11-4"), "11-4");
});

test("lovsjekk: ordrett, utdrag med «…», punkter med bokstav, og avvik med ordforskjell", () => {
  const lov = L.tolkLovVis(OFFL14);
  const riktig = {
    lov: "Offentleglova",
    paragraf: "14",
    overskrift: "Dokument utarbeidde for eiga saksførebuing (organinterne dokument)",
    ledd: [
      "Eit organ kan  gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.",
      "Første ledd gjeld ikkje:",
      { punkter: ["dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,", "generelle retningslinjer for saksbehandlinga til organet,"], nummerering: "a" as const },
    ],
    kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" },
  };
  assert.deepEqual(L.sjekkParagraf(riktig, lov).avvik, []);
  // Utdrag med hull er greit, men får en merknad.
  const utdrag = L.sjekkParagraf({ ...riktig, ledd: ["Kongen kan gi forskrift om … for bestemte dokument i bestemte statlege eller statleg tilknytte organ."] }, lov);
  assert.deepEqual(utdrag.avvik, []);
  assert.match(utdrag.merknader.join(" "), /utdrag/);
  // Ett ord endret: avvik med ordforskjell.
  const feil = L.sjekkParagraf({ ...riktig, ledd: ["Eit organ kan gjere unntak frå innsyn for dokument som organet har laga for si eiga interne saksførebuing."] }, lov);
  assert.equal(feil.avvik.length, 1);
  assert.match(feil.avvik[0], /Ledd 1 finnes ikke ordrett/);
  assert.match(feil.avvik[0], /\[-utarbeidd-\]/);
  assert.match(feil.avvik[0], /\{\+laga\+\}/);
  // Feil bokstav: punkt c vist som a.
  const bokstav = L.sjekkParagraf({ ...riktig, ledd: [{ punkter: ["føredrag til saker som er avgjorde av Kongen i statsråd, og"], nummerering: "a" }] }, lov);
  assert.match(bokstav.avvik.join(" "), /vises som a, men er c i loven/);
  // Feil overskrift og feil paragraf.
  const hode = L.sjekkParagraf({ ...riktig, paragraf: "15", overskrift: "Organinterne dokument" }, lov);
  assert.equal(hode.avvik.length, 2);
  // Lovsøk-treff: utdrag med «…» i begge ender og punkter skrevet inn i teksten.
  assert.deepEqual(L.sjekkTreff({ lov: "Offentleglova", paragraf: "14", utdrag: "… for si eiga interne saksførebuing. Første ledd gjeld ikkje: a. dokument eller del av do …" }, lov).avvik, []);
  assert.equal(L.sjekkTreff({ lov: "Offentleglova", paragraf: "14", utdrag: "Eit organ skal gjere unntak" }, lov).avvik.length, 1);
});

test("lovsjekk: finner lovkort, paragrafer i Lovsøk og treff, også inne i grupper", () => {
  const snutt = {
    scener: [
      { elementer: [{ type: "gruppe", barn: [{ type: "lovkort", lov: "Offentleglova", paragraf: "14", ledd: ["x"], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "" } }] }] },
      { elementer: [{ type: "leivVindu", visninger: [{ fra: 0, visning: { type: "lovsok", treff: [{ lov: "Offentleglova", paragraf: "14", utdrag: "Eit organ", t: 1 }], paragraf: { lov: "Offentleglova", paragraf: "14", ledd: ["x"], t: 2, kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "" } } } }] }] },
    ],
  };
  const h = L.finnHenvisninger(snutt);
  assert.deepEqual(h.map((x) => x.art), ["lovkort", "treff", "paragraf"]);
  assert.equal(h[0].sti, "scener[0].elementer[0].barn[0]");
  const d = L.orddiff("a b c d e", "a b x d e", 1);
  assert.equal(d.lovdata, "… b [-c-] d …");
  assert.equal(d.film, "… b {+x+} d …");
});

test("MP4: argumentene og bitene til arbeiderne", () => {
  const v = M.lesArgumenter(["x", "--tema", "mork", "--forhandsvis", "--fra", "2,5", "--til", "8", "--arbeidere", "3", "--svart", "--med-lyd"]);
  assert.equal(v.tema, "mork");
  assert.equal(v.fps, 15);
  assert.equal(v.fra, 2.5);
  assert.equal(v.til, 8);
  assert.equal(v.arbeidere, 3);
  assert.ok(v.svart && v.medLyd && v.forhandsvis);
  assert.equal(M.lesArgumenter(["x"]).fps, 30);
  assert.equal(M.lesArgumenter(["x"]).tema, "lys");
  assert.throws(() => M.lesArgumenter(["x", "--tema", "grønn"]), /lys eller mork/);
  assert.throws(() => M.lesArgumenter(["x", "--skala", "3"]), /1 eller 2/);
  assert.throws(() => M.lesArgumenter(["x", "--fra", "5", "--til", "4"]), /etter --fra/);
  assert.throws(() => M.lesArgumenter(["--ukjent"]), /Ukjent valg/);
  // 2100 bilder på fire: sammenhengende, uten hull eller overlapp.
  const b = M.biter(2100, 4, 30);
  assert.equal(b.length, 4);
  assert.equal(b[0][0], 0);
  assert.equal(b[3][1], 2100);
  for (let i = 1; i < b.length; i++) assert.equal(b[i][0], b[i - 1][1]);
  // Korte utsnitt deles ikke i biter under 2 s.
  assert.equal(M.biter(45, 4, 30).length, 1);
});

/* ---------- I Chromium ---------- */

const { startServer, startNettleser } = (await import("../scripts/snutt-kontaktark.mjs")) as {
  startServer(ui: string | null): Promise<{ adresse: string; stopp(): Promise<void> }>;
  startNettleser(): Promise<import("playwright-core").Browser>;
};
type Side = import("playwright-core").Page;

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

const FIXTURE = fs.readFileSync(path.join(rot, "test/fixtures/snutter/oppdrag-og-godkjenning.json"), "utf8");
const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function apne(valg: { bredde?: number; hoyde?: number; tema?: "lys" | "mork"; redusert?: boolean; utenFullskjerm?: boolean; posisjon?: number; modus?: string } = {}) {
  const ctx = await nettleser!.newContext({
    viewport: { width: valg.bredde ?? 1100, height: valg.hoyde ?? 900 },
    deviceScaleFactor: 1,
    reducedMotion: valg.redusert ? "reduce" : "no-preference",
    colorScheme: valg.tema === "mork" ? "dark" : "light",
  });
  const side = await ctx.newPage();
  const feil: string[] = [];
  side.on("pageerror", (e) => feil.push(e.message));
  await side.addInitScript((j) => ((window as unknown as { __SNUTT__: string }).__SNUTT__ = j), FIXTURE);
  if (valg.posisjon !== undefined) await side.addInitScript((t) => localStorage.setItem("leiv.snutt.oppdrag-og-godkjenning", String(t)), valg.posisjon);
  if (valg.utenFullskjerm) {
    // Som tekst: tsx legger inn hjelpefunksjoner (__name) i funksjoner som sendes til siden.
    await side.addInitScript({
      content: `delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen;
        Object.defineProperty(Document.prototype, "fullscreenEnabled", { get() { return false; } });
        Object.defineProperty(Document.prototype, "webkitFullscreenEnabled", { get() { return false; } });`,
    });
  }
  const q = new URLSearchParams({ modus: valg.modus ?? "spiller", tema: valg.tema ?? "lys", overtittel: "1 · Kom i gang", teller: "Film 1 av 2", neste: "Neste" });
  await side.goto(`${server!.adresse}snutt.html?${q}`, { waitUntil: "load", timeout: 120000 });
  if ((valg.modus ?? "spiller") === "spiller") await side.waitForSelector(`figure.sn-spiller[data-tilstand="${valg.redusert ? "stillbilde" : "klar"}"]`, { timeout: 60000 });
  return { ctx, side, feil };
}
/**
 * Grensene for «samme bilde» i rammen. Ulik kantutjevning av samme tekst (annen gamma, eller hele bildet forskjøvet
 * 1/8 piksel) gir få, spredte avvik på høyst ca. 35 langs kantene. En ekte forskjell gir enten mange tydelige avvik
 * samlet på ett sted, et sammenhengende område med stort avvik (også en strek på 1 piksel), eller en jevn endring av
 * hele bildet (falming, lysstyrke).
 * - `tydelig`, `andel`, `rute`: avvik over 48 er tydelige. Høyst 0,1 % av bildet, og høyst 16 i én rute på 16 × 16
 *   piksler. Rutene overlapper med 8 piksler, så en flekk ikke kan deles mellom fire ruter.
 * - `flekk`: høyst så mange tydelige avvik som henger sammen (nabo også på skrå).
 * - `stor`, `storFlekk`, `storAndel`: avvik over 96 er store. Store avvik innen 2 piksler fra hverandre regnes som ett
 *   område, og et område kan ha høyst 4 piksler. Til sammen høyst 0,01 % av bildet.
 * - `jevn`: andelen ensfargede piksler (alle naboene har nesten samme farge) som har endret seg med minst 4.
 *   Kantutjevning endrer bare kanter, mens falming eller lysstyrke endrer også ensfargede flater. Falming av vinduet
 *   til 97 % endret ca. 0,1 %, og lysstyrken i hele bildet endret med 2–3 % endret over 40 %. Høyst 0,02 %.
 */
const PIKSELGRENSE = { tydelig: 48, andel: 0.001, rute: 16, flekk: 32, stor: 96, storFlekk: 4, storAndel: 0.0001, jevn: 0.0002 } as const;
type Pikselavvik = { bredde: number; hoyde: number; storst: number; snitt: number; andel: number; rute: number; flekk: number; storAndel: number; storFlekk: number; jevn: number };
/**
 * Avviket mellom to bilder av samme størrelse (RGBA). For hver piksel er avviket den største forskjellen i en fargekanal
 * (0–255). Gir det største avviket, snittet, andelen endrede ensfargede piksler, andelen tydelige avvik, det største antallet tydelige avvik i én rute,
 * det største sammenhengende området med tydelige avvik, og andelen og det største området med store avvik.
 */
function sammenlignPiksler(da: ArrayLike<number>, db: ArrayLike<number>, bredde: number, hoyde: number): Pikselavvik {
  const n = bredde * hoyde;
  const avvik = new Uint8Array(n);
  let storst = 0;
  let sum = 0;
  let tydelige = 0;
  let store = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.max(Math.abs(da[i * 4]! - db[i * 4]!), Math.abs(da[i * 4 + 1]! - db[i * 4 + 1]!), Math.abs(da[i * 4 + 2]! - db[i * 4 + 2]!));
    avvik[i] = d;
    storst = Math.max(storst, d);
    sum += d;
    if (d > PIKSELGRENSE.tydelig) tydelige++;
    if (d > PIKSELGRENSE.stor) store++;
  }
  // Ensfargede piksler i det første bildet: ingen nabo avviker med mer enn 2 i noen kanal.
  let flate = 0;
  let flateEndret = 0;
  for (let y = 1; y < hoyde - 1; y++) {
    for (let x = 1; x < bredde - 1; x++) {
      const i = y * bredde + x;
      let ensfarget = true;
      for (let j = 0; j < 9 && ensfarget; j++) {
        const k = i + (Math.floor(j / 3) - 1) * bredde + (j % 3) - 1;
        for (let c = 0; c < 3; c++) if (Math.abs(da[k * 4 + c]! - da[i * 4 + c]!) > 2) ensfarget = false;
      }
      if (!ensfarget) continue;
      flate++;
      if (avvik[i]! >= 4) flateEndret++;
    }
  }
  // Tydelige avvik i overlappende ruter på 16 × 16 (steg 8), med en summert tabell.
  const S = new Uint32Array((bredde + 1) * (hoyde + 1));
  for (let y = 0; y < hoyde; y++) {
    let rad = 0;
    for (let x = 0; x < bredde; x++) {
      rad += avvik[y * bredde + x]! > PIKSELGRENSE.tydelig ? 1 : 0;
      S[(y + 1) * (bredde + 1) + x + 1] = S[y * (bredde + 1) + x + 1]! + rad;
    }
  }
  let rute = 0;
  for (let y0 = 0; y0 < hoyde; y0 += 8) {
    for (let x0 = 0; x0 < bredde; x0 += 8) {
      const [y1, x1] = [Math.min(hoyde, y0 + 16), Math.min(bredde, x0 + 16)];
      const w = bredde + 1;
      rute = Math.max(rute, S[y1 * w + x1]! - S[y0 * w + x1]! - S[y1 * w + x0]! + S[y0 * w + x0]!);
    }
  }
  // Det største området der avvik over `grense` ligger høyst `rekkevidde` piksler fra hverandre.
  const omrade = (grense: number, rekkevidde: number) => {
    const sett = new Uint8Array(n);
    let storstOmrade = 0;
    for (let start = 0; start < n; start++) {
      if (sett[start] || avvik[start]! <= grense) continue;
      sett[start] = 1;
      const ko = [start];
      let antall = 0;
      while (ko.length) {
        const i = ko.pop()!;
        antall++;
        const [x, y] = [i % bredde, Math.floor(i / bredde)];
        for (let dy = -rekkevidde; dy <= rekkevidde; dy++) {
          for (let dx = -rekkevidde; dx <= rekkevidde; dx++) {
            const [nx, ny] = [x + dx, y + dy];
            if (nx < 0 || ny < 0 || nx >= bredde || ny >= hoyde) continue;
            const j = ny * bredde + nx;
            if (sett[j] || avvik[j]! <= grense) continue;
            sett[j] = 1;
            ko.push(j);
          }
        }
      }
      storstOmrade = Math.max(storstOmrade, antall);
    }
    return storstOmrade;
  };
  return {
    bredde,
    hoyde,
    storst,
    snitt: Math.round((sum / n) * 100) / 100,
    andel: tydelige / n,
    rute,
    flekk: omrade(PIKSELGRENSE.tydelig, 1),
    storAndel: store / n,
    storFlekk: omrade(PIKSELGRENSE.stor, 2),
    jevn: flate ? flateEndret / flate : 0,
  };
}
/** Grensene som `m` bryter (tom liste: samme bilde, bortsett fra kantutjevning). */
function pikselbrudd(m: Pikselavvik): string[] {
  const g = PIKSELGRENSE;
  const brudd: [boolean, string][] = [
    [m.andel > g.andel, `andel tydelige avvik ${m.andel} > ${g.andel}`],
    [m.rute > g.rute, `tydelige avvik i én rute ${m.rute} > ${g.rute}`],
    [m.flekk > g.flekk, `sammenhengende tydelige avvik ${m.flekk} > ${g.flekk}`],
    [m.storAndel > g.storAndel, `andel store avvik ${m.storAndel} > ${g.storAndel}`],
    [m.storFlekk > g.storFlekk, `område med store avvik ${m.storFlekk} > ${g.storFlekk}`],
    [m.jevn > g.jevn, `andel endrede ensfargede piksler ${m.jevn} > ${g.jevn}`],
  ];
  return brudd.filter(([b]) => b).map(([, tekst]) => tekst);
}
const lerret = () => createRequire(import.meta.url)("@napi-rs/canvas") as typeof import("@napi-rs/canvas");
/** Avviket mellom to skjermbilder (PNG) av samme utsnitt. */
async function pikselavvik(a: Buffer, b: Buffer): Promise<Pikselavvik> {
  const { loadImage, createCanvas } = lerret();
  const [ba, bb] = await Promise.all([loadImage(a), loadImage(b)]);
  assert.deepEqual([bb.width, bb.height], [ba.width, ba.height], "like store skjermbilder");
  const [bredde, hoyde] = [ba.width, ba.height];
  const data = (bilde: typeof ba) => {
    const ctx = createCanvas(bredde, hoyde).getContext("2d");
    ctx.drawImage(bilde, 0, 0);
    return ctx.getImageData(0, 0, bredde, hoyde).data;
  };
  return sammenlignPiksler(data(ba), data(bb), bredde, hoyde);
}

test("pikselsammenligningen godtar kantutjevning, men ikke streker, små flater eller falming", () => {
  const { createCanvas } = lerret();
  const [bredde, hoyde] = [400, 200];
  /** Et bilde med «tekst»: tynne skrå streker og små ringer på lys bakgrunn, med kanter som må kantutjevnes. */
  const tegn = (forskyvning: number, etter?: (c: ReturnType<ReturnType<typeof createCanvas>["getContext"]>) => void) => {
    const c = createCanvas(bredde, hoyde).getContext("2d");
    c.fillStyle = "#f3f5f8";
    c.fillRect(0, 0, bredde, hoyde);
    c.fillStyle = "#ffffff";
    c.fillRect(20, 20, 360, 160);
    c.fillStyle = "#1d2a3a";
    c.fillRect(300, 120, 40, 40);
    c.strokeStyle = "#1d2a3a";
    c.lineWidth = 1.3;
    for (let i = 0; i < 24; i++) {
      const [x, y] = [40 + (i % 12) * 20 + forskyvning, 50 + Math.floor(i / 12) * 40];
      c.beginPath();
      c.moveTo(x, y + 12);
      c.lineTo(x + 5.3, y);
      c.lineTo(x + 10.6, y + 12);
      c.stroke();
      c.beginPath();
      c.arc(x + 5, y + 25, 4.2, 0, Math.PI * 2);
      c.stroke();
    }
    etter?.(c);
    return c.getImageData(0, 0, bredde, hoyde).data;
  };
  const grunn = tegn(0);
  const brudd = (b: ArrayLike<number>) => pikselbrudd(sammenlignPiksler(grunn, b, bredde, hoyde));
  // Kantutjevning: samme figurer forskjøvet 1/8 piksel, og en annen gamma på kantene.
  assert.deepEqual(brudd(tegn(0.125)), []);
  const kant = (i: number) => !["243,245,248", "255,255,255", "29,42,58"].includes(Array.from(grunn.subarray(i - (i % 4), i - (i % 4) + 3)).join());
  const gamma = Uint8ClampedArray.from(grunn, (v, i) => (i % 4 !== 3 && kant(i) ? 255 * Math.pow(v / 255, 1.3) : v));
  assert.ok(sammenlignPiksler(grunn, gamma, bredde, hoyde).storst > 0);
  assert.deepEqual(brudd(gamma), []);
  // En strek på 1 × 50 piksler og en flate på 8 × 8 over hjørnet mellom fire ruter.
  assert.match(brudd(tegn(0, (c) => (c.fillStyle = "#000", c.fillRect(100, 150, 50, 1)))).join(), /område med store avvik/);
  assert.match(brudd(tegn(0, (c) => (c.fillStyle = "#000", c.fillRect(60, 140, 1, 50)))).join(), /område med store avvik/);
  assert.notDeepEqual(brudd(tegn(0, (c) => (c.fillStyle = "#000", c.fillRect(252, 124, 8, 8)))), []);
  // Falming og lysstyrke over hele bildet.
  const falmet = Uint8ClampedArray.from(grunn, (v, i) => (i % 4 === 3 ? v : v + (243 - v) * 0.03));
  assert.match(brudd(falmet).join(), /ensfargede/);
  const lysere = Uint8ClampedArray.from(grunn, (v, i) => (i % 4 === 3 ? v : v * 1.03));
  assert.match(brudd(lysere).join(), /ensfargede/);
});
const tilstand = (s: Side) => s.$eval("figure.sn-spiller", (f) => (f as HTMLElement).dataset.tilstand);
const tid = (s: Side) => s.$eval(".sn-tidslinje", (e) => Number(getComputedStyle(e).getPropertyValue("--sn-tid")));

test("spilleren: hurtigtaster bare med fokus, kapitler, hastighet, Tekst og slutt", { skip: hopp, timeout: 180000 }, async () => {
  const { ctx, side, feil } = await apne();
  try {
    assert.equal(await side.$eval("figure.sn-spiller", (f) => f.getAttribute("aria-label")), "Film 1 av 2: Fra notater til referat, 1 minutt 10 sekunder");
    assert.equal(await side.$eval(".sn-scene", (e) => e.getAttribute("aria-hidden")), "true");
    assert.equal(await side.$$eval(".sn-scene button, .sn-scene a, .sn-scene [tabindex]", (x) => x.length), 0, "ingen fokuserbare elementer i scenen");
    // Ingen autostart, og K uten fokus i spilleren gjør ingenting.
    await side.keyboard.press("k");
    await vent(300);
    assert.equal(await tilstand(side), "klar");
    // Klikk i scenen starter og gir fokus.
    await side.click(".sn-ramme", { position: { x: 200, y: 120 } });
    await vent(700);
    assert.equal(await tilstand(side), "spiller");
    assert.ok(await side.evaluate(() => document.activeElement?.classList.contains("sn-spiller")));
    await side.keyboard.press("k");
    assert.equal(await tilstand(side), "pause");
    const t0 = await tid(side);
    await side.keyboard.press("ArrowRight");
    assert.ok(Math.abs((await tid(side)) - t0 - 5) < 0.01);
    await side.keyboard.press("Shift+ArrowRight");
    assert.equal(await tid(side), 16);
    await side.keyboard.press("3");
    assert.equal(await tid(side), 27);
    await side.keyboard.press(".");
    assert.ok(Math.abs((await tid(side)) - 27 - 1 / 30) < 0.002);
    await side.keyboard.press(",");
    assert.ok(Math.abs((await tid(side)) - 27) < 0.002);
    await side.keyboard.press("Home");
    assert.equal(await tid(side), 0);
    const verdi = await side.$eval(".sn-tidslinje", (e) => [e.getAttribute("role"), e.getAttribute("aria-valuemax"), e.getAttribute("aria-valuetext")]);
    assert.deepEqual(verdi, ["slider", "70", "0:00 av 1:10, kapittel 1: Oppdraget"]);
    // Kapittelmenyen: fokus på aktivt kapittel, piltast og Enter hopper, fokus tilbake på knappen.
    await side.click(".sn-kapknapp");
    assert.equal(await side.evaluate(() => document.activeElement?.getAttribute("aria-current")), "true");
    await side.keyboard.press("ArrowDown");
    await side.keyboard.press("Enter");
    assert.equal(await tid(side), 16);
    assert.ok(await side.evaluate(() => document.activeElement?.classList.contains("sn-kapknapp")));
    // ⋯: hastighet 0,75×.
    await side.click(".sn-merknapp");
    await side.click('[role="menuitemradio"]:has-text("0,75×")');
    await side.focus("figure.sn-spiller");
    const a = await tid(side);
    await side.keyboard.press("k");
    await vent(2000);
    await side.keyboard.press("k");
    const spilt = (await tid(side)) - a;
    assert.ok(spilt > 1.2 && spilt < 1.75, `0,75× ga ${spilt.toFixed(2)} s film på 2 s`);
    // Hurtigtastene i ⋯, og Esc lukker.
    await side.click(".sn-merknapp");
    await side.click('[role="menuitem"]:has-text("Hurtigtaster")');
    assert.ok(await side.$(".sn-tastermeny"));
    await side.keyboard.press("Escape");
    assert.equal(await side.$(".sn-tastermeny"), null);
    // Tekst: aria-pressed med fast etikett (trykket betyr at teksten vises), aktiv linje, tider som hopper uten å starte.
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("t");
    assert.equal(await side.$eval(".sn-tekstknapp", (e) => [e.getAttribute("aria-pressed"), e.getAttribute("aria-label")].join("|")), "true|Vis som tekst (T)");
    assert.ok(await side.$(".sn-tx-bit.aktiv"), "aktiv linje er markert");
    assert.equal(await side.$$eval(".sn-tekstpanel h3", (h) => h.length), 4);
    await side.click(".sn-tx-kapittel:nth-child(4) .sn-tx-bit:not(.alt) .sn-tx-tid");
    assert.equal(await tilstand(side), "pause");
    assert.ok((await tid(side)) >= 54.5);
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("t");
    assert.equal(await side.$eval(".sn-tekstknapp", (e) => [e.getAttribute("aria-pressed"), e.getAttribute("aria-label")].join("|")), "false|Vis som tekst (T)");
    // Slutt: Spill igjen og Neste film ›.
    await side.keyboard.press("End");
    assert.equal(await tilstand(side), "slutt");
    assert.equal(await side.$eval(".sn-spillknapp", (e) => e.getAttribute("aria-label")), "Spill igjen (K)");
    assert.ok(await side.$('.sn-glass:has-text("Spill igjen")'));
    assert.ok(await side.$('.sn-hvit:has-text("Neste film ›")'));
    // Brukeren ser «film», aldri «snutt».
    const synlig = await side.evaluate(() => {
      const f = document.querySelector("figure.sn-spiller")!;
      const attr = [...f.querySelectorAll("*")].flatMap((e) => ["aria-label", "title"].map((a) => e.getAttribute(a) ?? ""));
      return [(f as HTMLElement).innerText, f.getAttribute("aria-label"), ...attr].join(" ");
    });
    assert.doesNotMatch(synlig, /snutt/i);
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

test("spilleren: «Fra start» når du har sett et stykke før", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side } = await apne({ posisjon: 30 });
  try {
    assert.equal(await side.$eval(".sn-stor-spill", (e) => e.getAttribute("aria-label")), "Fortsett fra 0:30 (K)");
    assert.equal(await tid(side), 30);
    await side.click(".sn-fra-start");
    await vent(300);
    assert.equal(await tilstand(side), "spiller");
    assert.ok((await tid(side)) < 2);
  } finally {
    await ctx.close();
  }
});

test("spilleren: stillbildemodus ved redusert bevegelse, og «Spill av» spiller", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side, feil } = await apne({ redusert: true });
  try {
    assert.ok(await side.$('[aria-label="Forrige bilde"]'));
    assert.ok(await side.$('[aria-label="Neste bilde"]'));
    assert.equal(await side.$(".sn-tidslinje"), null);
    assert.equal(await side.$(".sn-stor-spill"), null, "ingen plakat i stillbildemodus");
    assert.match(await side.$eval(".sn-sb-plass", (e) => e.textContent ?? ""), /1 av 4/);
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("ArrowRight");
    assert.match(await side.$eval(".sn-sb-plass", (e) => e.textContent ?? ""), /2 av 4 · Godkjenning/);
    assert.deepEqual(await side.$$eval(".sn-sb-tekster li", (l) => l.map((x) => x.textContent)), ["Leiv viser hva den gjør, steg for steg.", "Leiv spør før en fil lages eller endres.", "Du bestemmer: Tillat eller Avslå."]);
    assert.equal(await side.$eval(".sn-sb-spill", (e) => e.getAttribute("title")), "Spill av filmen med bevegelse");
    await side.click(".sn-sb-spill");
    await vent(500);
    assert.equal(await tilstand(side), "spiller");
    assert.ok((await tid(side)) >= 16);
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

test("spilleren ved 390 px: bildeteksten under bildet, knapper 40 × 40, tidslinje 24 px, ingen sidelengs rulling", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side, feil } = await apne({ bredde: 390, hoyde: 844 });
  try {
    assert.ok(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("smal")));
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("3");
    await side.keyboard.press("ArrowRight");
    await vent(200);
    assert.equal(await side.$eval(".sn-tekstlinje", (e) => e.textContent), "Les gjennom. Du har ansvaret for innholdet.");
    assert.equal(await side.$eval(".sn-tekstlinje", (e) => e.getAttribute("aria-hidden")), "true");
    assert.deepEqual(await side.$eval(".sn-spillknapp", (e) => [(e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight]), [40, 40]);
    assert.ok((await side.$eval(".sn-tidslinje", (e) => e.getBoundingClientRect().height)) >= 24);
    assert.equal(await side.$eval(".sn-kapplass", (e) => getComputedStyle(e).display), "none", "kapittelnavnet er skjult under 360 px");
    assert.ok(await side.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

test("spilleren: mørkt tema bruker tokenene, og pseudo-fullskjerm der elementfullskjerm mangler", { skip: hopp, timeout: 60000 }, async () => {
  {
    const { ctx, side } = await apne({ tema: "mork" });
    try {
      assert.equal(await side.$eval("figure.sn-spiller", (f) => getComputedStyle(f).backgroundColor), "rgb(17, 22, 31)");
      assert.equal(await side.$eval(".sn-tl-spilt", (e) => getComputedStyle(e).backgroundColor), "rgb(47, 100, 192)");
    } finally {
      await ctx.close();
    }
  }
  const { ctx, side, feil } = await apne({ bredde: 390, hoyde: 844, utenFullskjerm: true });
  try {
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("f");
    await vent(200);
    assert.ok(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("helskjerm")));
    assert.equal(await side.$eval("figure.sn-spiller", (f) => getComputedStyle(f).position), "fixed");
    assert.ok(await side.evaluate(() => document.documentElement.classList.contains("sn-helskjerm-apen")));
    assert.ok(await side.$('[aria-label="Lukk fullskjerm (Esc)"]'));
    assert.ok(!(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("smal"))), "bildeteksten står i scenen i fullskjerm");
    await side.keyboard.press("Escape");
    assert.ok(!(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("helskjerm"))));
    assert.ok(!(await side.evaluate(() => document.documentElement.classList.contains("sn-helskjerm-apen"))));
    // × lukker, og fokus går til fullskjermknappen (×-knappen forsvinner).
    await side.keyboard.press("f");
    await side.click(".sn-lukk-helskjerm");
    assert.ok(!(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("helskjerm"))));
    assert.ok(await side.evaluate(() => document.activeElement?.classList.contains("sn-fullknapp")), "fokus på fullskjermknappen etter ×");
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

/** Hvor fokus er: klassene til det aktive elementet. */
const fokusklasse = (s: Side) => s.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "");

test("spilleren: plakaten står på 0:00, filmen starter fra start, scenen er inert, og fokus blir i spilleren", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side, feil } = await apne();
  try {
    // Plakatbildet er tittelkortet (plakat 4,5 s), men klokken og tidslinjen står på start.
    assert.equal(await tid(side), 0);
    assert.equal(await side.$eval(".sn-tid", (e) => e.textContent), "0:00 / 1:10");
    assert.ok(await side.$eval(".sn-stor-spill", (e) => e.classList.contains("natt")), "plakaten viser tittelkortet på natthimmelen");
    // Scenen er inert: en lenke der (som markdown i Leiv-vinduet) kan ikke få fokus.
    assert.ok(await side.$eval(".sn-scene", (e) => (e as HTMLElement).inert));
    await side.evaluate(() => {
      const a = document.createElement("a");
      a.href = "#lenke";
      a.className = "testlenke";
      a.textContent = "lenke";
      document.querySelector(".sn-scene")!.appendChild(a);
    });
    await side.focus("figure.sn-spiller");
    for (let i = 0; i < 9; i++) {
      await side.keyboard.press("Tab");
      assert.ok(!(await fokusklasse(side)).includes("testlenke"), "Tab går aldri inn i scenen");
    }
    // Spill av fra plakaten: fra 0, og fokus til pauseknappen (plakatknappen forsvinner).
    await side.click(".sn-stor-spill");
    await vent(300);
    assert.equal(await tilstand(side), "spiller");
    assert.ok((await tid(side)) < 1.5, "starter fra 0:00, ikke fra plakatbildet");
    assert.match(await fokusklasse(side), /sn-spillknapp/);
    await side.keyboard.press("k");
    assert.equal(await tilstand(side), "pause");
    // Tidslinjen er en glidebryter: ↑ ↓ 5 s, Page Up / Page Down kapittel.
    await side.focus(".sn-tidslinje");
    const t0 = await tid(side);
    await side.keyboard.press("ArrowUp");
    assert.ok(Math.abs((await tid(side)) - t0 - 5) < 0.01);
    await side.keyboard.press("ArrowDown");
    assert.ok(Math.abs((await tid(side)) - t0) < 0.01);
    await side.keyboard.press("PageUp");
    assert.equal(await tid(side), 16);
    await side.keyboard.press("PageDown");
    assert.equal(await tid(side), 0);
    // Slutt: «Spill igjen» forsvinner når filmen starter, og fokus går til pauseknappen.
    await side.keyboard.press("End");
    await side.focus(".sn-glass");
    await side.keyboard.press("Enter");
    await vent(200);
    assert.equal(await tilstand(side), "spiller");
    assert.match(await fokusklasse(side), /sn-spillknapp/);
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

/**
 * Bildet i rammen, uten de avrundede hjørnene (der fokusringen kan skinne gjennom).
 * Rammen tas ut av oppsettet og settes inn igjen før bildet tas. Da rastrerer nettleseren hele rammen på nytt fra
 * det spilleren har tegnet nå. Ellers kan Chrome (på Mac) bare rastrere de delene som er endret, oppå det som ble
 * rastrert før, og kantutjevningen kan avvike med ett nivå etter mange bilder med avspilling.
 * Ingen animasjon eller overgang kan være i gang i rammen eller i et element rundt den. Ellers kunne ventingen på to
 * like bilder skjule at spilleren ennå ikke viser det endelige bildet.
 */
async function rammebilde(s: Side) {
  // Før rammen tas ut av oppsettet: det stopper overganger og animasjoner inni den.
  const iGang = () =>
    s.$eval(".sn-ramme", (ramme) =>
      document
        .getAnimations()
        .filter((a) => a.pending || a.playState === "running")
        .map((a) => [a, (a.effect as KeyframeEffect | null)?.target] as const)
        .filter(([, t]) => t && (ramme.contains(t) || t.contains(ramme)))
        .map(([a, t]) => `${(a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName ?? "animasjon"} på ${t!.tagName.toLowerCase()}.${t!.classList[0] ?? ""}`),
    );
  assert.deepEqual(await iGang(), [], "ingen animasjon eller overgang i gang i rammen før bildet");
  const r = (await s.$eval(".sn-ramme", (e) => {
    const el = e as HTMLElement;
    el.style.display = "none";
    void el.offsetWidth;
    el.style.display = "";
    const b = e.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  })) as { x: number; y: number; width: number; height: number };
  const ta = () => s.screenshot({ clip: { x: r.x + 16, y: r.y + 16, width: r.width - 32, height: r.height - 32 } });
  // Til to bilder etter hverandre er like, så bildet ikke tas mens nettleseren ennå rastrerer rammen.
  let forrige = await ta();
  for (let i = 0; i < 5; i++) {
    const neste = await ta();
    if (neste.equals(forrige)) break;
    forrige = neste;
  }
  assert.deepEqual(await iGang(), [], "ingen animasjon eller overgang i gang i rammen etter bildet");
  return forrige;
}

test("spilleren: å spille til t gir samme bilde som å hoppe til t", { skip: hopp, timeout: 120000 }, async () => {
  const bilde = rammebilde;
  /**
   * Det som vises i rammen, uavhengig av hvordan nettleseren rastrerer: elementer, attributter, stil (sortert) og tekst.
   * Skjulte deltrær (display: none) er med bare som «skjult», for motoren tegner bare det som vises.
   */
  const synlig = (s: Side) =>
    // Uten navngitte hjelpefunksjoner inni: tsx legger inn __name i dem, og den finnes ikke på siden.
    s.$eval(".sn-ramme", (rot) => {
      const ut: string[] = [];
      const ko: [Node, number][] = [[rot, 0]];
      while (ko.length) {
        const [n, dybde] = ko.pop()!;
        if (n.nodeType === Node.TEXT_NODE) {
          if (n.textContent) ut.push(`${dybde} #${n.textContent}`);
          continue;
        }
        if (!(n instanceof Element)) continue;
        if (getComputedStyle(n).display === "none") {
          ut.push(`${dybde} ${n.tagName} skjult`);
          continue;
        }
        const stil = (n as HTMLElement).style;
        const deklarasjoner = stil ? Array.from(stil, (p) => `${p}:${stil.getPropertyValue(p)}`).sort() : [];
        const attributter = Array.from(n.attributes, (a) => (a.name === "style" ? "" : `${a.name}=${a.value}`)).filter(Boolean).sort();
        ut.push(`${dybde} ${n.tagName} ${attributter.join(" ")} {${deklarasjoner.join(";")}}`);
        for (const barn of Array.from(n.childNodes).reverse()) ko.push([barn, dybde + 1]);
      }
      return ut.join("\n");
    });
  // Spill: falsk klokke, så tiden blir nøyaktig 20,000 s (1250 bilder à 16 ms).
  const a = await apne();
  let spilt: Buffer;
  let spiltInnhold: string;
  try {
    await a.side.clock.install({ time: 1_000_000 });
    await a.side.clock.pauseAt(1_016_000);
    await a.side.click(".sn-stor-spill");
    await a.side.clock.runFor(20_000);
    await a.side.keyboard.press("k");
    assert.equal(await tid(a.side), 20);
    spiltInnhold = await synlig(a.side);
    spilt = await bilde(a.side);
  } finally {
    await a.ctx.close();
  }
  // Hopp: ny side, fire ganger → (5 s) fra start.
  const b = await apne();
  try {
    await b.side.focus("figure.sn-spiller");
    for (let i = 0; i < 4; i++) await b.side.keyboard.press("ArrowRight");
    assert.equal(await tid(b.side), 20);
    assert.equal(await synlig(b.side), spiltInnhold, "samme innhold i rammen etter avspilling og etter hopp");
    const hoppet = await bilde(b.side);
    if (!spilt.equals(hoppet)) {
      const m = await pikselavvik(spilt, hoppet);
      assert.deepEqual(pikselbrudd(m), [], `samme piksler etter avspilling og etter hopp, bortsett fra kantutjevning: ${JSON.stringify(m)}`);
    }
  } finally {
    await b.ctx.close();
  }
});

test("spilleren: bildet av rammen tas ikke mens en overgang eller animasjon er i gang", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side } = await apne();
  try {
    await rammebilde(side);
    // En overgang tilbake til full opasitet i scenen, og en kort animasjon på rammen.
    await side.evaluate(`(() => {
      const e = document.querySelector(".sn-scene").firstElementChild;
      e.style.setProperty("opacity", "0.5", "important");
      void e.offsetWidth;
      e.style.setProperty("transition", "opacity 5s linear", "important");
      void e.offsetWidth;
      e.style.removeProperty("opacity");
    })()`);
    await assert.rejects(rammebilde(side), /ingen animasjon eller overgang/);
    await side.evaluate(`document.querySelector(".sn-scene").firstElementChild.removeAttribute("style")`);
    await side.evaluate(`document.querySelector(".sn-ramme").animate([{ opacity: 0.6 }, { opacity: 1 }], 5000)`);
    await assert.rejects(rammebilde(side), /ingen animasjon eller overgang/);
  } finally {
    await ctx.close();
  }
});

test("spilleren: fokus blir i spilleren i stillbildemodus", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side, feil } = await apne({ redusert: true });
  try {
    // Siste bilde: «Neste bilde» er aria-disabled og beholder fokus.
    for (let i = 0; i < 3; i++) await side.click('[aria-label="Neste bilde"]');
    assert.match(await side.$eval(".sn-sb-plass", (e) => e.textContent ?? ""), /4 av 4/);
    assert.equal(await side.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Neste bilde");
    assert.equal(await side.$eval('[aria-label="Neste bilde"]', (e) => e.getAttribute("aria-disabled")), "true");
    await side.click('[aria-label="Neste bilde"]', { force: true });
    assert.match(await side.$eval(".sn-sb-plass", (e) => e.textContent ?? ""), /4 av 4/);
    await side.keyboard.press("ArrowLeft");
    assert.match(await side.$eval(".sn-sb-plass", (e) => e.textContent ?? ""), /3 av 4/);
    // «Spill av»: kontrollene byttes ut, og fokus går til pauseknappen.
    await side.focus(".sn-sb-spill");
    await side.keyboard.press("Enter");
    await vent(300);
    assert.equal(await tilstand(side), "spiller");
    assert.match(await fokusklasse(side), /sn-spillknapp/);
    await side.keyboard.press("k");
    // ⋯ › Stillbilder: tilbake til stillbildene, med fokus på filmen så piltastene blar.
    await side.click(".sn-merknapp");
    await side.click('.sn-mermeny [role="menuitem"]:has-text("Stillbilder")');
    assert.equal(await tilstand(side), "stillbilde");
    assert.match(await fokusklasse(side), /sn-spiller/);
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

test("spilleren: fullskjerm gir fokus til filmen og løfter bildeteksten over kontrollene", { skip: hopp, timeout: 60000 }, async () => {
  const { ctx, side, feil } = await apne({ bredde: 1280, hoyde: 720 });
  try {
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("3");
    await side.keyboard.press("ArrowRight"); // 0:32, «Les gjennom. Du har ansvaret for innholdet.»
    await side.click(".sn-fullknapp");
    await side.waitForFunction(() => !!document.fullscreenElement);
    await vent(200);
    assert.match(await fokusklasse(side), /sn-spiller/, "fokus på filmen, ikke på fullskjermknappen");
    const maal = await side.evaluate(() => {
      const pille = [...document.querySelectorAll('.sn-scene .sn-el[data-type="bildetekst"] .sn-bildetekst-tekst')].find((e) => e.getBoundingClientRect().height > 0);
      return {
        loft: Number(document.querySelector<HTMLElement>(".sn-scene")!.style.getPropertyValue("--sn-loft")),
        bunn: pille?.getBoundingClientRect().bottom ?? -1,
        tidslinje: document.querySelector(".sn-tidslinje")!.getBoundingClientRect().top,
      };
    });
    assert.ok(maal.loft > 0, `--sn-loft er ${maal.loft}`);
    assert.ok(maal.bunn > 0 && maal.bunn <= maal.tidslinje, `bildeteksten (bunn ${maal.bunn}) står over tidslinjen (${maal.tidslinje})`);
    await side.keyboard.press("Escape");
    await side.waitForFunction(() => !document.fullscreenElement);
    assert.ok(!(await side.$eval("figure.sn-spiller", (f) => f.classList.contains("fullskjerm"))));
    assert.equal(await side.$eval(".sn-scene", (e) => (e as HTMLElement).style.getPropertyValue("--sn-loft")), "0");
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

test("forfattervisningen: scene, finmasket tidslinje, brytere og ingen feil for eksempelfilmen", { skip: hopp, timeout: 90000 }, async () => {
  const { ctx, side, feil } = await apne({ modus: "forfatter", bredde: 1600, hoyde: 1000 });
  try {
    await side.waitForSelector(".sn-fv-glider", { timeout: 60000 });
    assert.equal(await side.$eval(".sn-fv-glider", (e) => e.getAttribute("step")), "0.01");
    // «Ingen feil» (advarslene fra valider() kan stå etter: «Ingen feil · 7 advarsler»).
    await side.waitForFunction(() => document.querySelector(".sn-fv-feil h2")?.textContent?.startsWith("Ingen feil"), null, { timeout: 30000 });
    await side.fill(".sn-fv-glider", "21.7");
    assert.equal(await side.$eval(".sn-fv-tid", (e) => e.textContent), "0:21,70 / 1:10,00");
    await side.click('label:has-text("Rutenett") button');
    await side.click('label:has-text("Ankere") button');
    assert.equal(await side.$$eval(".sn-fv-lag.rutenett g", (g) => g.length), 7);
    const ankere = await side.$$eval(".sn-fv-lag.ankere text", (t) => t.map((x) => x.textContent));
    assert.ok(ankere.some((a) => /godkjenning/.test(a ?? "")), `ankrene ved 21,7 s: ${ankere.slice(0, 8).join(", ")}`);
    await side.click('label:has-text("Mørkt tema") button');
    assert.equal(await side.evaluate(() => document.documentElement.dataset.tema), "mork");
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
});

/* ---------- Lyden (musikk og effekter) ---------- */

/**
 * Lyden kan ikke høres her, så AudioContext, lydkildene og lydelementet telles: hvor mange kontekster som lages, når
 * effektene planlegges, og hvor musikken står. Filmen er 01-forste-oppdrag, som har musikk (ui/src/snutt/lyd/).
 */
const LYDLOGG = `window.__lyd = { kontekster: 0, kilder: [], spill: 0, pause: 0, el: null };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__lyd.kontekster++; window.__lyd.ctx = this; } };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, ...r) {
    const tl = document.querySelector(".sn-tidslinje");
    window.__lyd.kilder.push({ om: when - this.context.currentTime, film: tl ? Number(getComputedStyle(tl).getPropertyValue("--sn-tid")) : -1 });
    return start.call(this, when, ...r);
  };
  const spill = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__lyd.spill++; window.__lyd.el = this; return spill.call(this); };
  const pause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () { window.__lyd.pause++; return pause.call(this); };
  const kilde = AC.prototype.createMediaElementSource;
  AC.prototype.createMediaElementSource = function (e) { const n = kilde.call(this, e); window.__lyd.mediakilde = n; return n; };
  const koble = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (mal, ...r) { if (this === window.__lyd.mediakilde) window.__lyd.musikkGain = mal; return koble.call(this, mal, ...r); };`;

type Lydlogg = { kontekster: number; kilder: { om: number; film: number }[]; spill: number; pause: number };
const lydlogg = (s: Side) => s.evaluate(() => (window as unknown as { __lyd: Lydlogg }).__lyd);
/** Musikken: står den, hvor er den, farten, og om den holder tonehøyden. */
const musikk = (s: Side) =>
  s.evaluate(() => {
    const el = (window as unknown as { __lyd: { el: HTMLMediaElement | null } }).__lyd.el;
    return el ? { pause: el.paused, tid: el.currentTime, fart: el.playbackRate, tonehoyde: el.preservesPitch, blob: el.src.startsWith("blob:"), klar: el.readyState } : null;
  });
const lydknapp = (s: Side) => s.$eval(".sn-lydknapp", (e) => [e.getAttribute("aria-pressed"), e.getAttribute("aria-label")].join("|"));
/** Forsterkningen musikken går gjennom (0 når den er tonet ut). */
const musikkStyrke = (s: Side) => s.evaluate(() => (window as unknown as { __lyd: { musikkGain?: GainNode } }).__lyd.musikkGain?.gain.value ?? -1);
const kontekst = (s: Side) => s.evaluate(() => (window as unknown as { __lyd: { ctx?: AudioContext } }).__lyd.ctx?.state ?? "ingen");

async function apneMedLyd(lagret?: "av") {
  const ctx = await nettleser!.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  const side = await ctx.newPage();
  const feil: string[] = [];
  side.on("pageerror", (e) => feil.push(e.message));
  await side.addInitScript({ content: LYDLOGG });
  await side.addInitScript((j) => ((window as unknown as { __SNUTT__: string }).__SNUTT__ = j), fs.readFileSync(path.join(rot, "kurs/snutter/01-forste-oppdrag.json"), "utf8"));
  if (lagret) await side.addInitScript({ content: `localStorage.setItem("leiv.snutt.lyd", "av")` });
  await side.goto(`${server!.adresse}snutt.html?modus=spiller&tema=lys&overtittel=1&teller=Film%201%20av%202`, { waitUntil: "load", timeout: 120000 });
  await side.waitForSelector('figure.sn-spiller[data-tilstand="klar"]', { timeout: 60000 });
  return { ctx, side, feil };
}

test("lyden: ingenting før ▶, så musikk og effekter som følger pause, hopp, fart, M og «Spill igjen»", { skip: hopp, timeout: 180000 }, async () => {
  const { ctx, side, feil } = await apneMedLyd();
  try {
    // Plakaten er stille: ingen AudioContext, ingen lydfil. Hopp og kapitler på pause starter ingen lyd.
    assert.equal(await lydknapp(side), "true|Lyd (M)");
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("2");
    await side.keyboard.press("ArrowLeft");
    await side.keyboard.press("Home");
    await side.keyboard.press("ArrowRight");
    await side.keyboard.press("ArrowRight");
    await side.keyboard.press("ArrowRight");
    await vent(400);
    let logg = await lydlogg(side);
    assert.deepEqual([logg.kontekster, logg.spill, logg.kilder.length], [0, 0, 0], "ingen lyd før ▶");
    assert.equal(await side.evaluate(() => performance.getEntriesByType("resource").some((r) => /\.webm$/.test(r.name))), false, "musikken er ikke lastet");
    // ▶ (K) ved 0:15: én AudioContext, musikken hentes og følger klokken, og tastetrykkene fra 0:19,9 kommer.
    await side.keyboard.press("k");
    await vent(6000);
    logg = await lydlogg(side);
    assert.equal(logg.kontekster, 1);
    assert.equal(await side.evaluate(() => (window as unknown as { __lyd: { ctx: AudioContext } }).__lyd.ctx.state), "running");
    let m = (await musikk(side))!;
    let t = await tid(side);
    assert.ok(m && !m.pause && m.blob && m.tonehoyde, JSON.stringify(m));
    assert.ok(Math.abs(m.tid - t) < 0.35, `musikken ${m.tid.toFixed(2)} s, filmen ${t.toFixed(2)} s`);
    const taster = logg.kilder.filter((k) => k.film >= 19.5);
    assert.ok(taster.length >= 10, `${taster.length} tastetrykk`);
    assert.ok(logg.kilder.every((k) => k.om > -0.01 && k.om < 0.3), "effektene planlegges høyst 0,25 s fram");
    assert.ok(logg.kilder.every((k) => k.film >= 15), "ingenting fra før ▶");
    // K K og M M raskt (før lydelementet rakk å stoppe, innen 70 ms): musikken tones inn igjen og blir ikke stum.
    await side.keyboard.press("k");
    await side.keyboard.press("k");
    await vent(700);
    assert.equal(await tilstand(side), "spiller");
    assert.equal((await musikk(side))!.pause, false);
    assert.ok((await musikkStyrke(side)) > 0.9, `K K: musikkens forsterkning er ${await musikkStyrke(side)}`);
    await side.keyboard.press("m");
    await side.keyboard.press("m");
    await vent(700);
    assert.equal(await lydknapp(side), "true|Lyd (M)");
    assert.ok((await musikkStyrke(side)) > 0.9, `M M: musikkens forsterkning er ${await musikkStyrke(side)}`);
    // M holdt inne (autorepetisjon): lyden slås av én gang, og skjermleseren får beskjed.
    await side.keyboard.down("m");
    for (let i = 0; i < 5; i++) await side.keyboard.down("m");
    await side.keyboard.up("m");
    assert.equal(await lydknapp(side), "false|Lyd (M)");
    assert.equal(await side.$eval('.sn-spiller [role="status"]', (e) => e.textContent), "Lyden er av");
    await side.keyboard.press("m");
    assert.equal(await lydknapp(side), "true|Lyd (M)");
    assert.equal(await side.$eval('.sn-spiller [role="status"]', (e) => e.textContent), "Lyden er på");
    await vent(700);
    assert.ok((await musikkStyrke(side)) > 0.9, "M på igjen");
    // Pause: musikken står, og ingen nye effekter.
    await side.keyboard.press("k");
    await vent(250);
    const pauset = (await lydlogg(side)).kilder.length;
    assert.equal((await musikk(side))!.pause, true);
    await vent(700);
    assert.equal((await lydlogg(side)).kilder.length, pauset, "ingen effekter på pause");
    assert.equal(await kontekst(side), "suspended", "lydkonteksten hviler mens filmen står");
    // 1,25×: musikken går fortere uten å skifte toneart (preservesPitch) og følger klokken.
    await side.click(".sn-merknapp");
    await side.click('[role="menuitemradio"]:has-text("1,25×")');
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("k");
    await vent(2500);
    assert.equal(await kontekst(side), "running");
    m = (await musikk(side))!;
    t = await tid(side);
    assert.ok(Math.abs(m.fart - 1.25) <= 1.25 * 0.05 + 1e-9, `fart ${m.fart}`);
    assert.ok(m.tonehoyde);
    assert.ok(Math.abs(m.tid - t) < 0.35, `1,25×: musikken ${m.tid.toFixed(2)} s, filmen ${t.toFixed(2)} s`);
    // Hopp til kapittel 4 (1:12) mens filmen spiller: musikken flytter seg dit.
    await side.keyboard.press("4");
    await vent(1200);
    m = (await musikk(side))!;
    t = await tid(side);
    assert.ok(t >= 72 && Math.abs(m.tid - t) < 0.35, `hopp: musikken ${m.tid.toFixed(2)} s, filmen ${t.toFixed(2)} s`);
    // M: lyden av (huskes), musikken står og ingen effekter. M igjen: lyden er tilbake der filmen er.
    await side.keyboard.press("m");
    assert.equal(await lydknapp(side), "false|Lyd (M)");
    assert.equal(await side.evaluate(() => localStorage.getItem("leiv.snutt.lyd")), "av");
    await vent(300);
    const stille = (await lydlogg(side)).kilder.length;
    assert.equal((await musikk(side))!.pause, true);
    await vent(1200);
    assert.equal((await lydlogg(side)).kilder.length, stille, "ingen effekter med lyden av");
    assert.equal(await tilstand(side), "spiller", "filmen spiller videre uten lyd");
    await side.click(".sn-lydknapp");
    assert.equal(await lydknapp(side), "true|Lyd (M)");
    assert.equal(await side.evaluate(() => localStorage.getItem("leiv.snutt.lyd")), null);
    await vent(800);
    m = (await musikk(side))!;
    t = await tid(side);
    assert.ok(!m.pause && Math.abs(m.tid - t) < 0.35, `på igjen: musikken ${m.tid.toFixed(2)} s, filmen ${t.toFixed(2)} s`);
    // Slutt: musikken står. «Spill igjen» starter lyden fra 0:00.
    await side.focus("figure.sn-spiller");
    await side.keyboard.press("End");
    await vent(300);
    assert.equal(await tilstand(side), "slutt");
    assert.equal((await musikk(side))!.pause, true);
    await side.click(".sn-glass");
    await vent(800);
    m = (await musikk(side))!;
    assert.ok(!m.pause && m.tid < 2, `Spill igjen: musikken ved ${m.tid.toFixed(2)} s`);
    assert.equal((await lydlogg(side)).kontekster, 1, "én AudioContext per film");
    // M står i hurtigtastene.
    await side.keyboard.press("k");
    await side.click(".sn-merknapp");
    await side.click('[role="menuitem"]:has-text("Hurtigtaster")');
    assert.ok(await side.$('.sn-tastermeny dd:has-text("Lyd av eller på")'));
    assert.deepEqual(feil, []);
  } finally {
    await ctx.close();
  }
  // Neste film husker valget: lyden er av, og ▶ lager ingen lyd før brukeren slår den på.
  const b = await apneMedLyd("av");
  try {
    assert.equal(await lydknapp(b.side), "false|Lyd (M)");
    await b.side.click(".sn-stor-spill");
    await vent(700);
    assert.equal((await lydlogg(b.side)).kontekster, 0, "ingen AudioContext med lyden av");
    await b.side.keyboard.press("m");
    await vent(1500);
    assert.equal((await lydlogg(b.side)).kontekster, 1);
    assert.equal((await musikk(b.side))?.pause, false);
    assert.deepEqual(b.feil, []);
  } finally {
    await b.ctx.close();
  }
});

/* ---------- MP4 og lovsjekk som kommandoer ---------- */

const harFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

test("MP4: et kort utsnitt gir mp4, vtt, txt og plakat, og en film med feil stopper", { skip: hopp || (!harFfmpeg && "ffmpeg mangler"), timeout: 240000 }, async () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mp4-test-"));
  try {
    const r = await kjor(process.execPath, ["scripts/snutt-mp4.mjs", "oppdrag-og-godkjenning", "--vite", "--forhandsvis", "--fra", "0", "--til", "2", "--arbeidere", "1", "--ut", ut], { cwd: rot, timeout: 200000 });
    assert.match(r.stdout, /2 s · 30 bilder · 960×540/);
    const mp4 = path.join(ut, "oppdrag-og-godkjenning-lys-forhandsvis-0-2.mp4");
    for (const f of [mp4, "oppdrag-og-godkjenning.vtt", "oppdrag-og-godkjenning.txt", "oppdrag-og-godkjenning-plakat.jpg"]) assert.ok(fs.existsSync(path.resolve(ut, f)), f);
    const p = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames,codec_name", "-of", "csv=p=0", mp4], { encoding: "utf8" });
    if (p.status === 0) assert.equal(p.stdout.trim(), "h264,960,540,30");
    // Lydsporet: effektene (filmen har ingen musikk), AAC 48 kHz stereo.
    assert.match(r.stdout, / · effekter → /);
    const a = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,sample_rate,channels", "-of", "csv=p=0", mp4], { encoding: "utf8" });
    if (a.status === 0) assert.equal(a.stdout.trim(), "aac,48000,2");
    assert.match(fs.readFileSync(path.join(ut, "oppdrag-og-godkjenning.vtt"), "utf8"), /^WEBVTT\n\n00:00:00\.000 --> /);
    assert.match(fs.readFileSync(path.join(ut, "oppdrag-og-godkjenning.txt"), "utf8"), /^Fra notater til referat · 1:10\n/);
    // Ukjent elementtype: valider() gir feil, og ingen film lages uten --tving.
    const feil = JSON.parse(FIXTURE);
    feil.id = "film-med-feil";
    feil.scener[1].elementer.push({ type: "dokumentt", plass: "midt" });
    const fil = path.join(ut, "film-med-feil.json");
    fs.writeFileSync(fil, JSON.stringify(feil));
    const r2 = await kjor(process.execPath, ["scripts/snutt-mp4.mjs", fil, "--vite", "--forhandsvis", "--til", "1", "--ut", ut], { cwd: rot, timeout: 200000 }).catch((e) => e);
    assert.equal(r2.code, 1);
    assert.match(r2.stdout, /Ingen film laget/);
    assert.ok(!fs.readdirSync(ut).some((f) => f.startsWith("film-med-feil") && f.endsWith(".mp4")));
  } finally {
    fs.rmSync(ut, { recursive: true, force: true });
  }
});

const lovdata = process.env.LEIV_HJEM && fs.existsSync(path.join(rot, "dist/cli.js")) && fs.existsSync(path.join(process.env.LEIV_HJEM, "lovdata"));

test("lovsjekk mot ekte lovdata: ordrett gir kode 0, ett endret ord gir kode 1 med forskjellen", { skip: !lovdata && "trenger LEIV_HJEM med lovdata og dist/cli.js", timeout: 120000 }, async () => {
  const ut = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lovsjekk-test-"));
  try {
    const kort = {
      type: "lovkort",
      lov: "Forvaltningsloven",
      paragraf: "29",
      overskrift: "klagefrist",
      ledd: ["Fristen for å klage er 3 uker fra det tidspunkt underretning om vedtaket er kommet frem til vedkommende part."],
      kilde: { lov: "forvaltningsloven", paragraf: "29", kontrollert: "2026-11-30" },
    };
    const lag = (navn: string, k: object) => {
      const s = { id: navn, scener: [{ id: "a", varighet: 70, elementer: [k] }] };
      const f = path.join(ut, `${navn}.json`);
      fs.writeFileSync(f, JSON.stringify(s));
      return f;
    };
    const ok = await kjor(process.execPath, ["scripts/snutt-lovsjekk.mjs", lag("riktig", kort)], { cwd: rot, timeout: 100000 });
    assert.match(ok.stdout, /✓ forvaltningsloven § 29/);
    const galt = await kjor(process.execPath, ["scripts/snutt-lovsjekk.mjs", lag("galt", { ...kort, ledd: [kort.ledd[0].replace("3 uker", "4 uker")] })], { cwd: rot, timeout: 100000 }).catch((e) => e);
    assert.equal(galt.code, 1);
    assert.match(galt.stdout, /\[-3-\]/);
    assert.match(galt.stdout, /\{\+4\+\}/);
  } finally {
    fs.rmSync(ut, { recursive: true, force: true });
  }
});
