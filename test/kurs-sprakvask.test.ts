/**
 * Porten for språkvask: alt brukerrettet innhold i kurs/ (moduler, filmer og spor.json) skal være språkvasket med
 * NB Borealis og registrert i sprakvask.json før det publiseres. Testen trenger ikke Ollama: den sammenligner bare
 * tekstene i kurset med loggen. Arbeidsflyten står i CONTRIBUTING.md («Språkvask av innhold»).
 *
 * Testen feiler mens kurset skrives. Den skal være grønn før kurset publiseres.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { lesLogg, mangelTekst, mangler } from "../scripts/sprakvask/logg.ts";
import { uttrekkKurs } from "../scripts/sprakvask/uttrekk.ts";

const ROT = path.resolve(import.meta.dirname, "..");
const logg = lesLogg(path.join(ROT, "sprakvask.json"));
const kurs = uttrekkKurs(ROT, { overstyr: logg.overstyr });

test("språkvasken kan lese alt i kurset, og alle felt med tekst i filmene står i FELTLISTE", () => {
  const ukjente = kurs.ukjente.map((u) => `  ${u.fil} ${u.sted}: ${u.grunn}`);
  assert.equal(
    ukjente.length,
    0,
    "Språkvasken kan ikke lese eller klassifisere disse tekstene, så de er ikke med. Rett JSON-feilen, eller legg feltet inn i " +
      `FELTLISTE i scripts/sprakvask/uttrekk.ts (med eller ikke med i språkvasken):\n${ukjente.join("\n")}`,
  );
});

test("alt brukerrettet innhold i kurs/ er språkvasket med NB Borealis (sprakvask.json)", () => {
  const mangel = mangler(kurs.segmenter, logg);
  if (mangel.length) assert.fail(`Språkvask mangler.\n\n${mangelTekst(mangel, kurs.segmenter.length)}`);
});
