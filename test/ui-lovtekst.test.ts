/**
 * Lovteksten i Lovsøk (ui/src/lovtekst.ts): ledd og bokstavpunkter skal kunne skilles i paragrafdialogen,
 * både med dagens indeks (bare enkle linjeskift) og når leddene er skilt med tom linje.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { delLovtekst } = await import("../ui/src/lovtekst.ts");

// offl § 14 slik indeksen gir den i dag: alt med enkle linjeskift.
const OFFL_14 = [
  "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.",
  "Første ledd gjeld ikkje:",
  "a. dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,",
  "b. generelle retningslinjer for saksbehandlinga til organet,",
  "c. føredrag til saker som er avgjorde av Kongen i statsråd, og",
  "d. presedenskort og liknande, men ikkje dersom kortet gjengir organinterne vurderingar.",
  "Kongen kan gi forskrift om at det ikkje skal kunne gjerast unntak etter første ledd i paragrafen her for bestemte dokument i bestemte statlege eller statleg tilknytte organ.",
].join("\n");

test("enkle linjeskift: punktene hører til leddet over, annen tekst er et nytt ledd", () => {
  const ledd = delLovtekst(OFFL_14);
  assert.equal(ledd.length, 3);
  assert.deepEqual(ledd[0], [{ tekst: OFFL_14.split("\n")[0] }]);
  // Andre ledd: innledningen og punktene a–d.
  assert.equal(ledd[1][0].tekst, "Første ledd gjeld ikkje:");
  assert.equal(ledd[1][0].merke, undefined);
  assert.deepEqual(ledd[1].slice(1).map((l) => l.merke), ["a.", "b.", "c.", "d."]);
  assert.equal(ledd[1][1].tekst, "dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,");
  // Tredje ledd står for seg selv – ikke som en fortsettelse av punkt d.
  assert.match(ledd[2][0].tekst, /^Kongen kan gi forskrift/);
  assert.equal(ledd[2].length, 1);
});

test("tom linje mellom ledd: tekst etter en liste blir i samme ledd", () => {
  const tekst = "Innledning:\na) første\nb) andre\nSlutten av leddet.\n\nAndre ledd.\n\n\nTredje ledd.";
  const ledd = delLovtekst(tekst);
  assert.equal(ledd.length, 3);
  assert.deepEqual(ledd[0], [{ tekst: "Innledning:" }, { merke: "a)", tekst: "første" }, { merke: "b)", tekst: "andre" }, { tekst: "Slutten av leddet." }]);
  assert.deepEqual(ledd[1], [{ tekst: "Andre ledd." }]);
  assert.deepEqual(ledd[2], [{ tekst: "Tredje ledd." }]);
});

test("nummererte ledd «(1)» er ledd, nummererte punkter «1.» er punkter", () => {
  const ledd = delLovtekst("(1) Arbeidstaker skal ansettes fast.\n(2) Avtale kan inngås\n1. når arbeidet er midlertidig\n12. for praksisarbeid");
  assert.equal(ledd.length, 2);
  assert.equal(ledd[0][0].merke, undefined);
  assert.deepEqual(ledd[1].map((l) => l.merke), [undefined, "1.", "12."]);
});

test("tom tekst og Windows-linjeskift", () => {
  assert.deepEqual(delLovtekst("   \n "), []);
  assert.deepEqual(delLovtekst("Første.\r\n\r\nAndre."), [[{ tekst: "Første." }], [{ tekst: "Andre." }]]);
});

test("store bokstaver og ord er ikke punkter", () => {
  const ledd = delLovtekst("Dette gjelder.\nI. Kapittel\nog. slik");
  assert.ok(ledd.flat().every((l) => l.merke === undefined));
});
