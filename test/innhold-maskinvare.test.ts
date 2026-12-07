/**
 * Borealis-anbefalingen (funn fra testen på MacBook Air med 24 GB): kravene, logikken og teksten skal henge sammen.
 * 24 GB på Apple Silicon: 4B anbefales, og 27B kan velges som krevende (minneGB for 27B er 24).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { anbefalBorealis, BOREALIS_KRAV } = await import("../src/maskinvare.ts");

const mac = { plattform: "darwin" as const, arkitektur: "arm64", gpuMinneGB: 0, appleSilicon: true, ledigDiskGB: 202.8 };
const pc = { plattform: "win32" as const, arkitektur: "x64", gpuMinneGB: 0, appleSilicon: false, ledigDiskGB: 300 };

test("nedlastingene er like store som hos Ollama", () => {
  assert.equal(BOREALIS_KRAV["4b"].nedlastingGB, 3.3);
  assert.equal(BOREALIS_KRAV["27b"].nedlastingGB, 17);
  assert.ok(BOREALIS_KRAV["27b"].diskGB > BOREALIS_KRAV["27b"].nedlastingGB);
  assert.ok(BOREALIS_KRAV["4b"].diskGB > BOREALIS_KRAV["4b"].nedlastingGB);
});

test("24 GB Apple Silicon: 4B anbefales, og teksten sier at 27B er mulig, men krevende", () => {
  const r = anbefalBorealis({ ...mac, minneGB: 24 });
  assert.equal(r.niva, "4b");
  assert.match(r.forklaring, /24 GB minne\. Det holder til 27B-modellen, men den er krevende/);
  assert.match(r.forklaring, /Vi anbefaler den mindre NB Borealis 4B/);
  assert.doesNotMatch(r.forklaring, /for lite/);
  assert.match(r.krav, /3,3 GB nedlasting/);
  // Grensen grensesnittet bruker for å la brukeren velge 27B.
  assert.ok(24 >= BOREALIS_KRAV["27b"].minneGB);
});

test("tallene i kravet og logikken er de samme", () => {
  const k = BOREALIS_KRAV["27b"];
  assert.equal(anbefalBorealis({ ...mac, minneGB: k.anbefaltMinneGB }).niva, "27b");
  assert.equal(anbefalBorealis({ ...mac, minneGB: 16 }).niva, "4b");
  assert.match(anbefalBorealis({ ...mac, minneGB: 16 }).forklaring, /16 GB minne\. Det er for lite til 27B-modellen\./);
  assert.equal(anbefalBorealis({ ...pc, minneGB: 16, gpuMinneGB: k.grafikkMinneGB }).niva, "27b");
  assert.equal(anbefalBorealis({ ...pc, minneGB: k.anbefaltMinneGB }).niva, "27b-tregt");
  const krav = anbefalBorealis({ ...mac, minneGB: 36 }).krav;
  assert.match(krav, new RegExp(`${k.nedlastingGB} GB nedlasting, ${k.diskGB} GB ledig disk og minst ${k.minneGB} GB minne`));
});

test("litt mindre minne enn det som står på maskinen teller som det nominelle", () => {
  assert.equal(anbefalBorealis({ ...pc, minneGB: 31.7 }).niva, "27b-tregt");
  assert.match(anbefalBorealis({ ...pc, minneGB: 23.6 }).forklaring, /holder til 27B-modellen, men den er krevende/);
  assert.equal(anbefalBorealis({ ...pc, minneGB: 15.7 }).niva, "4b");
});

test("for lite disk til 27B sier det, ikke at minnet er for lite", () => {
  const r = anbefalBorealis({ ...mac, minneGB: 36, ledigDiskGB: 12 });
  assert.equal(r.niva, "4b");
  assert.match(r.forklaring, /12 GB ledig disk\. Det er for lite til 27B-modellen\./);
  assert.equal(anbefalBorealis({ ...mac, minneGB: 36, ledigDiskGB: 3 }).niva, "ingen");
});
