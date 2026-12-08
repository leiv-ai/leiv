/**
 * Mikrofonknappen når tale ikke er klar (ui/src/tale.ts): hva popoveren tilbyr (installer eller slå på
 * rett i feltet, ellers en lenke til oppsettet), nedlastingsstørrelsen og sky-merket.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { taletiltak, taleberedskap, nedlastingMB, taleSendesTil, modellKlar, formaterMB } = await import("../ui/src/tale.ts");

const grunn = {
  motor: "av" as const,
  modell: "small" as const,
  talepakke: { installert: false, modeller: { small: false, base: false } },
  openai: false,
  whisperCpp: false,
};
const medSmall = { installert: true, modeller: { small: true, base: false } };

test("taletiltak: av uten talepakke gir Installer (programvare + modell) rett i popoveren", () => {
  assert.deepEqual(taletiltak(grunn), { type: "installer", tittel: "Tale er av", knapp: "Installer", modell: "small", mb: 800 });
  assert.deepEqual(taletiltak({ ...grunn, motor: "lokal" }), { type: "installer", tittel: "Talepakken mangler", knapp: "Installer", modell: "small", mb: 800 });
});

test("taletiltak: av med en modell lastet ned gir «Slå på» med den modellen", () => {
  assert.deepEqual(taletiltak({ ...grunn, talepakke: medSmall }), { type: "sla-pa", tittel: "Tale er av", knapp: "Slå på", modell: "small" });
  // Lagret «Lett», men bare Standard finnes: slå på med Standard i stedet for å kreve ny nedlasting.
  assert.equal(taletiltak({ ...grunn, modell: "base", talepakke: medSmall })?.type, "sla-pa");
  assert.equal((taletiltak({ ...grunn, modell: "base", talepakke: medSmall }) as { modell: string }).modell, "small");
});

test("taletiltak: lokal med «Lett» som mangler laster bare ned modellen", () => {
  const t = taletiltak({ ...grunn, motor: "lokal", modell: "base", talepakke: medSmall });
  assert.deepEqual(t, { type: "installer", tittel: "Talepakken mangler", knapp: "Installer", modell: "base", mb: 250 });
});

test("taletiltak: OpenAI skiller mellom manglende nøkkel og manglende modell", () => {
  assert.deepEqual(taletiltak({ ...grunn, motor: "openai" }, true), { type: "lenke", tittel: "Mangler OpenAI-nøkkel", knapp: "Sett opp", lenke: "#/innstillinger/kontoer" });
  assert.deepEqual(taletiltak({ ...grunn, motor: "openai" }, false), { type: "lenke", tittel: "Mangler OpenAI-modell", knapp: "Sett opp", lenke: "#/innstillinger/modeller" });
  assert.equal(taleberedskap({ ...grunn, motor: "openai" }, false).klar, false);
  assert.equal(taletiltak({ ...grunn, motor: "openai", openai: true }), null);
});

test("taletiltak: klar lokal motor gir ingen popover", () => {
  assert.equal(taletiltak({ ...grunn, motor: "lokal", talepakke: medSmall }), null);
});

test("nedlastingMB og modellKlar", () => {
  assert.equal(nedlastingMB(grunn, "small"), 800);
  assert.equal(nedlastingMB(grunn, "base"), 750);
  assert.equal(nedlastingMB({ ...grunn, talepakke: medSmall }, "base"), 250);
  assert.equal(nedlastingMB({ ...grunn, talepakke: medSmall }, "small"), 0);
  assert.equal(modellKlar({ ...grunn, talepakke: medSmall }, "small"), true);
  assert.equal(modellKlar({ ...grunn, talepakke: { installert: false, modeller: { small: true, base: false } } }, "small"), false);
  assert.equal(formaterMB(800), "800 MB");
  assert.equal(formaterMB(1250), "1,3 GB");
});

test("taleSendesTil: sky-merket vises bare når lyden forlater maskinen", () => {
  assert.equal(taleSendesTil("lokal"), null);
  assert.equal(taleSendesTil("av"), null);
  assert.equal(taleSendesTil("openai"), "sendes til OpenAI");
  // I Node finnes ingen nettleser å kjenne igjen, men lyden går likevel ut av maskinen.
  assert.match(taleSendesTil("nettleser") ?? "", /sendes til/);
});
