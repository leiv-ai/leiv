/**
 * Lyden i filmene: lydeffektene (hendelsene motoren kjenner → tider), synkroniseringen ved hopp og fart, lyd av og på
 * (huskes), lydbanken, MP4-miksen og manifestet for bakgrunnsmusikken (ui/src/snutt/lyd/manifest.json).
 *
 * Manifestet har en SHA-256 av hver films JSON-fil. Testen feiler når en film er ny eller endret uten at musikken er
 * laget på nytt: kjør da `python3 scripts/snutt-musikk.py` (se docs/utvikling.md).
 * Spilleren i Chromium (ingen lyd før ▶, pause, hopp, fart, M og «Spill igjen») testes i snutt-spiller.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Godkjenning, LeivVindu, Melding, Snutt, Verktoylinje } from "../ui/src/snutt/format.ts";
import { forsteEtter, lydhendelser, stegFerdig, VARIANTER, type Lydhendelse } from "../ui/src/snutt/lydhendelser.ts";
import { HORISONT, lagLydvalg, lagreLydPa, LYDNOKKEL, lesLydPa, MAKS_AVVIK, musikkFart, musikkSteg, planlegg, SLAKK, SMAA_AVVIK, startIndeks } from "../ui/src/snutt/lyd.ts";
import { effektspor, lagLydbank, lagLydbankSteg, lydFor, panorering, pcm16, type Lydbank } from "../ui/src/snutt/lydeffekter.ts";
import { froFraTekst, scenetider } from "../ui/src/snutt/tid.ts";
import { planleggFelt } from "../ui/src/snutt/primitiver/leiv/skrivefelt.tsx";
import { planleggVerktoy } from "../ui/src/snutt/primitiver/leiv/samtale.tsx";

const rot = path.resolve(import.meta.dirname, "..");
const SNUTTER = path.join(rot, "kurs", "snutter");
const LYD = path.join(rot, "ui", "src", "snutt", "lyd");
const filer = fs.readdirSync(SNUTTER).filter((f) => f.endsWith(".json")).sort();
const les = (f: string) => JSON.parse(fs.readFileSync(path.join(SNUTTER, f), "utf8")) as Snutt;
const M = (await import("../scripts/snutt-mp4.mjs")) as typeof import("../scripts/snutt-mp4.mjs");

/* ---------- Hendelsene → tider ---------- */

test("film 01: effektene kommer der de kom i den godkjente prøven", () => {
  const h = lydhendelser(les("01-forste-oppdrag.json"));
  const ved = (lyd: string, t: number) => h.some((x) => x.lyd === lyd && Math.abs(x.t - t) < 0.06);
  // Fra prøvens hendelser.json (1. desember 2026).
  const prove: [string, number][] = [
    ["susOvergang", 4.95], ["pop", 5.45], ["susVindu", 11.0], ["pop", 12.0], ["susVindu", 17.4],
    ["tast", 19.9], ["enter", 25.2], ["susSendt", 25.25],
    ["tikk", 28.6], ["tikk", 30.9], ["tikk", 33.2], ["tikk", 35.4], ["pling", 35.9],
    ["klikk", 62.4], ["tast", 73.0], ["enter", 76.0], ["susSendt", 76.05], ["pling", 77.0],
    ["klikk", 83.0], ["tikk", 83.2], ["susOvergang", 88.95],
  ];
  for (const [lyd, t] of prove) assert.ok(ved(lyd, t), `${lyd} ved ${t} s`);
  // Ett tastetrykk per tegn (64 + 33), mellomrom med den dype tasten.
  const taster = h.filter((x) => x.kilde === "skriv");
  assert.equal(taster.length, 64 + 33);
  assert.equal(taster.filter((x) => x.lyd === "tastLav").length, 17);
  // Inn i appen stiger suset, inn mot sluttkortet faller det.
  assert.deepEqual(h.filter((x) => x.lyd === "susOvergang").map((x) => x.opp), [true, false]);
  // Sortert, innenfor filmen, og gyldige varianter og styrker.
  for (let i = 1; i < h.length; i++) assert.ok(h[i].t >= h[i - 1].t);
  for (const x of h) {
    assert.ok(x.t >= 0 && x.t <= 95 && x.styrke > 0 && x.styrke <= 0.2 && Math.abs(x.pan) <= 0.5, JSON.stringify(x));
    assert.ok(x.variant >= 0 && x.variant < VARIANTER[x.lyd]);
  }
});

test("alle filmene: tastetrykkene treffer tegnene i skrivefeltet (samme tider og frø som motoren)", () => {
  let antall = 0;
  for (const f of filer) {
    const s = les(f);
    const h = lydhendelser(s).filter((x) => x.kilde === "skriv").map((x) => x.t);
    const tider = scenetider(s.scener);
    s.scener.forEach((sc, si) => {
      sc.elementer.forEach((e, ei) => {
        if (e.type !== "leivVindu") return;
        const fro = froFraTekst(e.id ?? `_e${ei}`);
        const visninger = [...(e as LeivVindu).visninger].sort((a, b) => a.fra - b.fra);
        visninger.forEach((v, i) => {
          const hendelser = "skrivefelt" in v.visning ? v.visning.skrivefelt?.hendelser : undefined;
          if (!hendelser) return;
          const til = visninger[i + 1]?.fra ?? sc.varighet;
          for (const x of planleggFelt(hendelser, fro + i * 977).handlinger) {
            if (x.type !== "tegn" || x.t < v.fra - 0.5 || x.t >= til || x.t > sc.varighet) continue;
            const t = Math.round((tider[si].start + x.t) * 1e4) / 1e4;
            assert.ok(h.some((y) => Math.abs(y - t) < 2e-4), `${s.id}: tastetrykk ved ${t.toFixed(3)} s`);
            antall++;
          }
        });
      });
    });
  }
  assert.ok(antall > 2000, `${antall} tegn kontrollert`);
});

test("alle filmene: tikket kommer når verktøysteget er ferdig (som verktøylinjen i motoren)", () => {
  let antall = 0;
  for (const f of filer) {
    const s = les(f);
    for (const sc of s.scener) {
      for (const e of sc.elementer) {
        if (e.type !== "leivVindu") continue;
        for (const v of e.visninger) {
          if (v.visning.type !== "samtale") continue;
          // Turene: alt mellom brukermeldingene.
          const turer: Melding[][] = [[]];
          for (const m of v.visning.meldinger) {
            if (m.type === "bruker" || m.type === "system") turer.push([]);
            else turer[turer.length - 1].push(m);
          }
          for (const tur of turer) {
            const godkjenninger = tur.filter((m): m is Godkjenning => m.type === "godkjenning");
            const hendelser = tur.filter((m) => m.type === "leiv" || m.type === "godkjenning").map((m) => m.t);
            for (const m of tur.filter((x): x is Verktoylinje => x.type === "verktoy")) {
              const g = godkjenninger.filter((x) => x.t >= m.t - 0.01);
              assert.deepEqual(stegFerdig(m, g, hendelser), planleggVerktoy(m, g, hendelser).steg.map((x) => x.ferdig), `${s.id} ${m.id ?? ""}`);
              antall++;
            }
          }
        }
      }
    }
  }
  assert.ok(antall > 50, `${antall} verktøylinjer kontrollert`);
});

test("alle filmene: effekter for svar, steg, klikk og overganger, ingen utenfor filmen, og sus sløyfes med redusert bevegelse", () => {
  for (const f of filer) {
    const s = les(f);
    const h = lydhendelser(s);
    assert.ok(h.length >= 10, `${s.id}: ${h.length} effekter`);
    assert.ok(h.every((x) => x.t >= 0 && x.t <= s.varighet), s.id);
    const klikk = s.scener.reduce((n, sc) => n + (sc.peker ?? []).filter((p) => p.handling === "klikk").length, 0);
    assert.ok(h.filter((x) => x.lyd === "klikk").length >= klikk * 0.9, `${s.id}: klikk`);
    // Hver overgang med gardin (natt ↔ flate) har sus.
    assert.ok(h.filter((x) => x.lyd === "susOvergang").length >= 2, `${s.id}: overganger`);
    // Redusert bevegelse: ingen sus når vinduer glir, resten er likt.
    const r = lydhendelser(s, { redusert: true });
    assert.equal(r.filter((x) => x.kilde === "flytt").length, 0);
    assert.equal(r.length, h.length - h.filter((x) => x.kilde === "flytt").length, s.id);
  }
  // Sendt med et klikk på send-knappen: klikket høres, ikke Enter.
  const s = les("12-adm-1-mandag.json");
  const h = lydhendelser(s);
  const sendt = h.filter((x) => x.lyd === "susSendt").map((x) => x.t - 0.05);
  for (const t of sendt) {
    const enter = h.some((x) => x.lyd === "enter" && Math.abs(x.t - t) < 0.01);
    const klikk = h.some((x) => x.lyd === "klikk" && Math.abs(x.t - t) < 0.2);
    assert.ok(enter !== klikk, `${t}: enten Enter eller klikk`);
  }
});

/* ---------- Synkronisering: planlegging, hopp, fart og musikk ---------- */

const rad = (tider: number[]): Lydhendelse[] => tider.map((t) => ({ t, lyd: "tast", styrke: 0.075, pan: 0, variant: 0, kilde: "test" }));

test("planlegging: effektene innen 0,25 s sanntid, filmtid delt på farten, og ingen gamle effekter etter et hopp", () => {
  const h = rad([0.9, 0.97, 1.0, 1.1, 1.2, 1.24, 1.3, 1.31, 2.0, 5.0]);
  // 1×: vinduet er [t − slakk, t + 0,25).
  let p = planlegg(h, 0, 1.0, 1);
  assert.deepEqual(p.planlagt.map((x) => x.h.t), [0.97, 1.0, 1.1, 1.2, 1.24]);
  assert.equal(p.neste, 6);
  assert.deepEqual(p.planlagt.map((x) => Math.round(x.om * 1000)), [0, 0, 100, 200, 240]);
  // Neste bilde fortsetter der forrige slapp, uten å spille noe to ganger.
  p = planlegg(h, p.neste, 1.07, 1);
  assert.deepEqual(p.planlagt.map((x) => x.h.t), [1.3, 1.31]);
  // 1,25×: lengre filmvindu (0,3125 s), og 0,1 s film er 0,08 s sanntid.
  p = planlegg(h, 0, 1.0, 1.25);
  assert.deepEqual(p.planlagt.map((x) => x.h.t), [0.97, 1.0, 1.1, 1.2, 1.24, 1.3, 1.31]);
  assert.ok(Math.abs(p.planlagt[2].om - 0.08) < 1e-9);
  // 0,75×: kortere filmvindu (0,1875 s), og 0,1 s film er 0,133 s sanntid.
  p = planlegg(h, 0, 1.0, 0.75);
  assert.deepEqual(p.planlagt.map((x) => x.h.t), [0.97, 1.0, 1.1]);
  assert.ok(Math.abs(p.planlagt[2].om - 0.1 / 0.75) < 1e-9);
  // Hopp fram til 4,9: starter ved 5,0, ingenting fra før hoppet.
  const i = startIndeks(h, 4.9);
  assert.equal(i, 9);
  assert.deepEqual(planlegg(h, i, 4.9, 1).planlagt.map((x) => x.h.t), [5.0]);
  // Hopp tilbake: alt fra det nye stedet planlegges igjen.
  assert.equal(startIndeks(h, 1.0), 2);
  assert.equal(forsteEtter(h, 100), h.length);
  // Klokken har stått (fanen var skjult): det som er mer enn 0,05 s gammelt, spilles ikke for sent.
  p = planlegg(h, 0, 2.0, 1);
  assert.deepEqual(p.planlagt.map((x) => x.h.t), [2.0]);
  assert.equal(SLAKK, 0.05);
  assert.equal(HORISONT, 0.25);
});

test("musikken: starter der klokken står, rettes når den driver over 0,15 s, og stopper ved pause, lyd av og slutt", () => {
  const klokke = { t: 30, spiller: true, lydPa: true };
  assert.deepEqual(musikkSteg({ tid: 0, pause: true, lengde: 95 }, klokke), { steg: "spill", tid: 30 });
  assert.deepEqual(musikkSteg({ tid: 30.1, pause: false, lengde: 95 }, klokke), { steg: null });
  assert.deepEqual(musikkSteg({ tid: 30 - MAKS_AVVIK - 0.01, pause: false, lengde: 95 }, klokke), { steg: "flytt", tid: 30 });
  // Hopp til et annet kapittel mens den spiller: flyttes til klokken.
  assert.deepEqual(musikkSteg({ tid: 30, pause: false, lengde: 95 }, { ...klokke, t: 72 }), { steg: "flytt", tid: 72 });
  assert.deepEqual(musikkSteg({ tid: 30, pause: false, lengde: 95 }, { ...klokke, spiller: false }), { steg: "pause" });
  assert.deepEqual(musikkSteg({ tid: 30, pause: false, lengde: 95 }, { ...klokke, lydPa: false }), { steg: "pause" });
  assert.deepEqual(musikkSteg({ tid: 30, pause: true, lengde: 95 }, { ...klokke, lydPa: false }), { steg: null });
  assert.deepEqual(musikkSteg({ tid: 94.99, pause: false, lengde: 95 }, { ...klokke, t: 95 }), { steg: "pause" });
  // Små avvik: musikken går høyst 5 % fortere eller saktere til den har tatt igjen klokken, også ved 0,75× og 1,25×.
  assert.equal(musikkFart(0.02, 1), 1);
  assert.equal(musikkFart(-SMAA_AVVIK, 1.25), 1.25);
  assert.ok(Math.abs(musikkFart(-0.04, 1) - 1.04) < 1e-9, "henger 40 ms etter: 4 % fortere");
  assert.equal(musikkFart(-0.1, 1), 1.05);
  assert.equal(musikkFart(0.1, 0.75), 0.75 * 0.95);
  assert.equal(musikkFart(Number.NaN, 1), 1);
});

/* ---------- Lyd av og på huskes ---------- */

function lager(feil = false) {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => {
      if (feil) throw new Error("ingen tilgang");
      return m.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (feil) throw new Error("full");
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
}

test("lyd av og på: på som standard, «av» huskes i localStorage, og alle spillerne får beskjed", () => {
  const l = lager();
  assert.equal(lesLydPa(l), true);
  lagreLydPa(false, l);
  assert.equal(l.m.get(LYDNOKKEL), "av");
  assert.equal(lesLydPa(l), false);
  lagreLydPa(true, l);
  assert.equal(l.m.has(LYDNOKKEL), false);
  assert.equal(lesLydPa(l), true);
  // Privat modus eller full lagring: lyden er på, og ingenting kaster.
  assert.equal(lesLydPa(lager(true)), true);
  assert.equal(lesLydPa(null), true);
  lagreLydPa(false, lager(true));
  // Valget er delt: alle abonnenter får beskjed, og neste film leser det samme.
  const v = lagLydvalg(() => l);
  let beskjeder = 0;
  const slutt = v.abonner(() => beskjeder++);
  assert.equal(v.les(), true);
  v.sett(false);
  assert.equal(v.les(), false);
  assert.equal(beskjeder, 1);
  assert.equal(lagLydvalg(() => l).les(), false, "neste film husker valget");
  slutt();
  v.sett(true);
  assert.equal(beskjeder, 1);
  assert.equal(l.m.has(LYDNOKKEL), false);
  assert.equal(LYDNOKKEL, "leiv.snutt.lyd");
});

/* ---------- Lydeffektene ---------- */

test("lydbanken: samme lyd hver gang, korte effekter, og nivåer som i prøven", () => {
  const a = lagLydbank(48000);
  const b = lagLydbank(48000);
  const topp = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (const navn of Object.keys(VARIANTER) as (keyof typeof VARIANTER)[]) {
    const n = navn.startsWith("sus") ? VARIANTER[navn] * 2 : VARIANTER[navn];
    assert.equal(a[navn].length, n, navn);
    a[navn].forEach((x, i) => {
      assert.deepEqual(x, b[navn][i], `${navn} ${i} er lik`);
      assert.ok(x.every(Number.isFinite), navn);
      assert.ok(topp(x) > 0.05 && topp(x) < 4, `${navn}: topp ${topp(x)}`);
    });
  }
  assert.equal(a.tast[0].length, Math.round(0.06 * 48000));
  assert.equal(a.tikk[0].length, Math.round(0.04 * 48000));
  assert.equal(a.pling[0].length, Math.round(2.2 * 48000));
  assert.equal(a.susOvergang[0].length, 48000);
  assert.equal(lagLydbank(44100).tast[0].length, Math.round(0.06 * 44100));
  // Sus: opp og ned for hver variant.
  assert.notDeepEqual(lydFor(a, { lyd: "susVindu", variant: 0, opp: true }), lydFor(a, { lyd: "susVindu", variant: 0, opp: false }));
  // Panorering med konstant effekt (som StereoPannerNode): −3 dB i midten.
  const [v, h] = panorering(0);
  assert.ok(Math.abs(v - Math.SQRT1_2) < 1e-9 && Math.abs(h - Math.SQRT1_2) < 1e-9);
  assert.deepEqual(panorering(-1).map((x) => Math.round(x * 1e6) / 1e6), [1, 0]);
});

test("lydbanken litt etter litt (spilleren): samme lyd som lagLydbank, små steg, og tastetrykkene først", () => {
  const hel = lagLydbank(48000);
  const bank: Partial<Lydbank> = {};
  const steg = lagLydbankSteg(48000, undefined, bank);
  let n = 0;
  let etterTast: string[] = [];
  for (let x = steg.next(); !x.done; x = steg.next()) {
    n++;
    if (n === VARIANTER.tast) etterTast = Object.keys(bank);
  }
  // Én lyd (eller én deltone i plinget) per steg, så spilleren kan lage banken mellom bildene uten å hakke.
  assert.deepEqual(etterTast, ["tast"]);
  assert.ok(n >= 40, `${n} steg`);
  assert.deepEqual(bank, hel);
});

test("effektsporet til MP4: lydene ligger på riktig sted, også i et utsnitt, og blir 16-bit PCM", () => {
  const bank = lagLydbank(48000);
  const h: Lydhendelse[] = [{ t: 1, lyd: "klikk", styrke: 0.2, pan: 0, variant: 0, kilde: "test" }];
  const [v] = effektspor(h, 0, 2, 48000, bank);
  assert.equal(v.length, 96000);
  const forste = v.findIndex((x) => x !== 0);
  assert.ok(forste >= 48000 && forste < 48010, `første lyd ved prøve ${forste}`);
  // Utsnitt fra 0,5 s: samme lyd 0,5 s tidligere. Et klikk som startet før utsnittet, er med fra midten.
  const [u] = effektspor(h, 0.5, 2, 48000, bank);
  assert.equal(u.findIndex((x) => x !== 0), forste - 24000);
  const [w] = effektspor(h, 1.01, 2, 48000, bank);
  assert.ok(w[0] !== 0, "halen av klikket er med");
  const pcm = pcm16([new Float32Array([0, 1, -1]), new Float32Array([0.5, 2, -2])]);
  const d = new DataView(pcm.buffer);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => d.getInt16(i * 2, true)), [0, 16384, 32767, 32767, -32767, -32767]);
});

/* ---------- MP4-eksporten ---------- */

test("MP4: --uten-lyd, og musikk og effekter legges sammen uten å endre nivået", () => {
  assert.equal(M.lesArgumenter(["x"]).utenLyd, false);
  assert.equal(M.lesArgumenter(["x", "--uten-lyd"]).utenLyd, true);
  assert.throws(() => M.lesArgumenter(["x", "--uten-lyd", "--med-lyd"]), /kan ikke brukes sammen/);
  const begge = M.lydargumenter({ musikk: "m.webm", effekter: "e.raw", fra: 2.5, varighet: 10, svart: false })!;
  assert.deepEqual(begge.inn.slice(0, 6), ["-ss", "2.500", "-t", "10.000", "-i", "m.webm"]);
  assert.deepEqual(begge.inn.slice(6), ["-f", "s16le", "-ar", "48000", "-ac", "2", "-i", "e.raw"]);
  assert.match(begge.filter, /\[m\]\[e\]amix=inputs=2:duration=longest:dropout_transition=0,volume=2,atrim=0:10\.000\[lyd\]$/);
  const bareEffekter = M.lydargumenter({ musikk: null, effekter: "e.raw", fra: 0, varighet: 4, svart: true })!;
  assert.match(bareEffekter.filter, /^\[1:a\]apad=whole_dur=4\.000\[e\];\[e\]atrim=0:4\.000,afade=t=in:st=0:d=0\.4,afade=t=out:st=3\.400:d=0\.6\[lyd\]$/);
  assert.equal(M.lydargumenter({ musikk: null, effekter: null, fra: 0, varighet: 4, svart: false }), null);
  // Musikken finnes for kursfilmene, og er utdatert når JSON-en er endret.
  const json = fs.readFileSync(path.join(SNUTTER, "01-forste-oppdrag.json"), "utf8");
  assert.deepEqual(M.finnMusikk("01-forste-oppdrag", json), { fil: path.join(LYD, "01-forste-oppdrag.webm"), utdatert: false });
  assert.equal(M.finnMusikk("01-forste-oppdrag", json + " ")?.utdatert, true);
  assert.equal(M.finnMusikk("oppdrag-og-godkjenning", "{}"), null);
});

/* ---------- Manifestet: passer musikken filmene? ---------- */

const manifest = JSON.parse(fs.readFileSync(path.join(LYD, "manifest.json"), "utf8")) as {
  format: number;
  filmer: Record<
    string,
    { fil: string; json: string; versjon: number; varighet: number; lufs: number; bytes: number; arpeggio: [number, number][]; akkorder: [number, string, number][] }
  >;
  sum_bytes: number;
};

test("film 01: musikken følger den godkjente prøven (akkorder og arpeggio som i skript/musikk.py)", () => {
  const f = manifest.filmer["01-forste-oppdrag"];
  // Prøvens PROGRESJON: sluttakkorden ved 1:28 (sluttkortet ved 1:29).
  assert.deepEqual(
    f.akkorder.map(([t, navn]) => `${t} ${navn}`),
    ["0 Dmaj9", "8 Bm9", "16 Gmaj9#11", "24 A6sus2", "28 Dmaj9", "36 Bm9", "44 Gmaj9#11", "52 Em9", "56 Asus4", "60 Gmaj9#11", "68 A6sus2", "72 Bm9", "80 Gmaj9#11", "84 A6sus2", "88 Dmaj9"],
  );
  // Arpeggioen over hele «Leiv jobber» (0:28–1:00) og «Fortsett» (1:12–1:28), som i prøven.
  assert.deepEqual(f.arpeggio, [
    [28, 60],
    [72, 88],
  ]);
});
const VERSJON = Number(/^VERSJON = (\d+)/m.exec(fs.readFileSync(path.join(rot, "scripts", "snutt-musikk.py"), "utf8"))?.[1]);
const KOMMANDO = "Kjør python3 scripts/snutt-musikk.py (krav: scripts/snutt-musikk-krav.txt og ffmpeg, se docs/utvikling.md).";

test("musikken passer hver film: manifestet har samme SHA-256 som filmens JSON, og lydfila finnes", () => {
  assert.equal(manifest.format, 1);
  assert.ok(VERSJON >= 1);
  const feil: string[] = [];
  for (const f of filer) {
    const id = f.replace(/\.json$/, "");
    const post = manifest.filmer[id];
    const tekst = fs.readFileSync(path.join(SNUTTER, f));
    if (!post) {
      feil.push(`${id}: har ingen musikk`);
      continue;
    }
    if (post.json !== createHash("sha256").update(tekst).digest("hex")) feil.push(`${id}: filmen er endret etter at musikken ble laget`);
    if (post.versjon !== VERSJON) feil.push(`${id}: musikken er laget med en eldre versjon av skriptet`);
    if (post.varighet !== les(f).varighet) feil.push(`${id}: musikken er ${post.varighet} s, filmen ${les(f).varighet} s`);
    const lyd = path.join(LYD, post.fil);
    if (!fs.existsSync(lyd) || fs.statSync(lyd).size !== post.bytes) feil.push(`${id}: lydfila ${post.fil} mangler eller er endret`);
    if (Math.abs(post.lufs - -20) > 0.5) feil.push(`${id}: nivået er ${post.lufs} LUFS (skal være −20)`);
  }
  for (const id of Object.keys(manifest.filmer)) if (!filer.includes(`${id}.json`)) feil.push(`${id}: musikk for en film som ikke finnes`);
  assert.deepEqual(feil, [], `Musikken passer ikke filmene:\n  ${feil.join("\n  ")}\n${KOMMANDO}`);
});

/**
 * Grensen for lydfilene til sammen. Hver film har ca. 600 KB musikk (Opus 48 kbit/s, som er nær prøven). Med 38 filmer er
 * det ca. 24 MB. Grensen ble hevet fra 25 til 32 MiB 1. desember 2026, bevisst, så det er plass til ca. 12 filmer til
 * uten å senke kvaliteten. Installasjonspakken blir like mye større. Senk bitraten (BITRATE i scripts/snutt-musikk.py)
 * før grensen heves igjen.
 */
const MAKS_LYD = 32 * 1024 * 1024;

test("lydfilene: Opus i WebM, til sammen under 32 MiB, og ingen andre filer i mappen", () => {
  let sum = 0;
  for (const post of Object.values(manifest.filmer)) {
    const b = fs.readFileSync(path.join(LYD, post.fil));
    assert.deepEqual([...b.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], `${post.fil} er WebM (EBML)`);
    assert.ok(b.subarray(0, 4096).includes(Buffer.from("A_OPUS")), `${post.fil} er Opus`);
    // Omtrent 48 kbit/s (begrenset VBR): mellom 30 og 64 kbit/s.
    const kbit = (b.length * 8) / post.varighet / 1000;
    assert.ok(kbit > 30 && kbit < 64, `${post.fil}: ${kbit.toFixed(1)} kbit/s`);
    sum += b.length;
  }
  assert.equal(manifest.sum_bytes, sum);
  assert.ok(sum < MAKS_LYD, `${(sum / 1048576).toFixed(1)} MiB (grensen er ${MAKS_LYD / 1048576} MiB)`);
  const andre = fs.readdirSync(LYD).filter((f) => f !== "manifest.json" && !Object.values(manifest.filmer).some((p) => p.fil === f));
  assert.deepEqual(andre, []);
});
