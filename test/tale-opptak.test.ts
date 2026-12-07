/**
 * Tale i grensesnittet (ui/src/tale.ts): WAV-kodingen som sendes til /api/tale, nedsamplingen,
 * innsetting av tekst ved markøren og når mikrofonen er klar.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { lagWav, nedsample, slaaSammen, settInnTale, formaterTid, nivaFraRms, topp, taleberedskap, INGEN_TALE } = await import("../ui/src/tale.ts");

function lesWav(buf: ArrayBuffer) {
  const v = new DataView(buf);
  const tekst = (o: number, n: number) => String.fromCharCode(...new Uint8Array(buf, o, n));
  return {
    riff: tekst(0, 4),
    storrelse: v.getUint32(4, true),
    wave: tekst(8, 4),
    fmt: tekst(12, 4),
    fmtLengde: v.getUint32(16, true),
    format: v.getUint16(20, true),
    kanaler: v.getUint16(22, true),
    rate: v.getUint32(24, true),
    byteRate: v.getUint32(28, true),
    blokk: v.getUint16(32, true),
    bits: v.getUint16(34, true),
    data: tekst(36, 4),
    dataLengde: v.getUint32(40, true),
    utvalg: (i: number) => v.getInt16(44 + i * 2, true),
  };
}

test("lagWav gir 16 kHz mono 16-bit PCM med riktig header", () => {
  const samples = new Float32Array(16000).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16000));
  const buf = lagWav(samples, 16000);
  const w = lesWav(buf);
  assert.equal(buf.byteLength, 44 + 32000);
  assert.equal(w.riff, "RIFF");
  assert.equal(w.storrelse, 36 + 32000);
  assert.equal(w.wave, "WAVE");
  assert.equal(w.fmt, "fmt ");
  assert.equal(w.fmtLengde, 16);
  assert.equal(w.format, 1);
  assert.equal(w.kanaler, 1);
  assert.equal(w.rate, 16000);
  assert.equal(w.byteRate, 32000);
  assert.equal(w.blokk, 2);
  assert.equal(w.bits, 16);
  assert.equal(w.data, "data");
  assert.equal(w.dataLengde, 32000);
});

test("lagWav klipper til [-1, 1] før Int16 (ingen wrap-around)", () => {
  const w = lesWav(lagWav(new Float32Array([1.004, -1.3, 1, -1, 0, 0.5, NaN]), 16000));
  assert.equal(w.utvalg(0), 32767);
  assert.equal(w.utvalg(1), -32768);
  assert.equal(w.utvalg(2), 32767);
  assert.equal(w.utvalg(3), -32768);
  assert.equal(w.utvalg(4), 0);
  assert.equal(w.utvalg(5), 16384);
  assert.equal(w.utvalg(6), 0);
});

test("nedsample 48 kHz → 16 kHz gir en tredjedel så mange utvalg og bevarer en lav tone", () => {
  const inn = new Float32Array(48000).map((_, i) => Math.sin((2 * Math.PI * 200 * i) / 48000));
  const ut = nedsample(inn, 48000, 16000);
  assert.equal(ut.length, 16000);
  // Samme fase etter nedsampling: utvalg i (16 kHz) ≈ utvalg 3i (48 kHz), innenfor snittets glatting.
  for (const i of [10, 123, 5000, 15000]) assert.ok(Math.abs(ut[i] - inn[3 * i + 1]) < 0.05, `utvalg ${i}`);
  // 44,1 kHz gir riktig lengde også.
  assert.equal(nedsample(new Float32Array(44100), 44100, 16000).length, 16000);
  // Samme rate: en kopi.
  const kopi = nedsample(inn, 16000, 16000);
  assert.notEqual(kopi, inn);
  assert.equal(kopi.length, inn.length);
});

test("slaaSammen legger bitene etter hverandre", () => {
  const ut = slaaSammen([new Float32Array([1, 2]), new Float32Array([]), new Float32Array([3])]);
  assert.deepEqual(Array.from(ut), [1, 2, 3]);
  assert.equal(topp(new Float32Array([0.1, -0.7, 0.3])).toFixed(2), "0.70");
});

test("settInnTale setter inn ved markøren med mellomrom mot teksten rundt", () => {
  // Tomt felt
  assert.deepEqual(settInnTale("", 0, 0, " Hei, Leiv. "), { tekst: "Hei, Leiv.", markor: 10 });
  // Etter eksisterende tekst
  assert.deepEqual(settInnTale("Skriv et brev", 13, 13, "til kommunen."), { tekst: "Skriv et brev til kommunen.", markor: 27 });
  // Etter tekst som slutter med mellomrom: ikke dobbelt mellomrom
  assert.equal(settInnTale("Hei ", 4, 4, "der").tekst, "Hei der");
  // Midt i teksten: mellomrom på begge sider, markøren etter det innsatte
  const r = settInnTale("Skriv brev", 6, 6, "et kort");
  assert.equal(r.tekst, "Skriv et kort brev");
  assert.equal(r.tekst.slice(0, r.markor), "Skriv et kort ");
  // Før tegnsetting: ikke mellomrom foran punktumet
  assert.equal(settInnTale("Takk", 4, 4, "for sist").tekst, "Takk for sist");
  assert.equal(settInnTale("Hei.", 3, 3, "der").tekst, "Hei der.");
  // Utvalg erstattes
  assert.equal(settInnTale("Hei XXX der", 4, 7, "alle").tekst, "Hei alle der");
  // Tom transkripsjon endrer ingenting
  assert.deepEqual(settInnTale("Hei", 3, 3, "   "), { tekst: "Hei", markor: 3 });
  // Linjeskift i transkripsjonen blir mellomrom; markør utenfor teksten holdes innenfor
  assert.equal(settInnTale("A", 99, 99, "b\nc").tekst, "A b c");
});

test("formaterTid og nivåmåleren", () => {
  assert.equal(formaterTid(0), "0:00");
  assert.equal(formaterTid(7.9), "0:07");
  assert.equal(formaterTid(179), "2:59");
  assert.equal(formaterTid(180), "3:00");
  assert.equal(nivaFraRms(0), 0);
  assert.equal(nivaFraRms(1), 1);
  assert.ok(nivaFraRms(0.05) > 0.4 && nivaFraRms(0.05) < 0.9);
  assert.equal(nivaFraRms(0.0001), 0);
});

test("taleberedskap: av, talepakke mangler, OpenAI uten nøkkel og klar", () => {
  const grunn = { motor: "av" as const, modell: "small" as const, talepakke: { installert: false, modeller: { small: false, base: false } }, openai: false, whisperCpp: false };
  assert.deepEqual(taleberedskap(grunn), { klar: false, tittel: "Tale er av", knapp: "Slå på" });
  assert.equal(taleberedskap({ ...grunn, motor: "lokal" }).klar, false);
  assert.deepEqual(taleberedskap({ ...grunn, motor: "lokal", talepakke: { installert: true, modeller: { small: true, base: false } } }), { klar: true });
  // Valgt «Lett», men bare Standard er lastet ned
  assert.equal(taleberedskap({ ...grunn, motor: "lokal", modell: "base", talepakke: { installert: true, modeller: { small: true, base: false } } }).klar, false);
  // whisper.cpp på maskinen er ikke nok: serveren har ingen motor for den, og /api/tale gir 503 uten talepakken.
  assert.equal(taleberedskap({ ...grunn, motor: "lokal", whisperCpp: true }).klar, false);
  assert.equal(taleberedskap({ ...grunn, motor: "openai" }).klar, false);
  assert.deepEqual(taleberedskap({ ...grunn, motor: "openai", openai: true }), { klar: true });
  assert.equal(INGEN_TALE, "Hørte ingen tale");
});
