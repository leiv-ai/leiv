/**
 * Filnavn i grensesnittet vises med tegn som ikke synes eller som snur skriveretningen (som U+202E), skrevet som
 * ⟨U+202E⟩: i filkortene, fil-lenkene, Filer-panelet, fanene, verktøylinjen, lysboksen og visningene. Da står endelsen
 * alltid slik den er. `visningsnavn` testes direkte, og komponentene sjekkes som kode.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { visningsnavn, filnavn, endelse } = await import("../ui/src/filvisning/filtyper.ts");
const { medSynligeTegn } = await import("../ui/src/komponenter/samtale/stegtekst.ts");

test("visningsnavn viser tegn som snur skriveretningen, så endelsen står slik den er", () => {
  const navn = "faktura-2026‮fdp.exe";
  assert.equal(visningsnavn(navn), "faktura-2026⟨U+202E⟩fdp.exe");
  assert.equal(endelse(visningsnavn(navn)), "exe");
  assert.equal(visningsnavn("mappe/rapport⁦.pdf⁩.exe"), "mappe/rapport⟨U+2066⟩.pdf⟨U+2069⟩.exe");
  assert.equal(visningsnavn("a​b.pdf"), "a⟨U+200B⟩b.pdf");
});

test("visningsnavn lar vanlige navn, norske bokstaver og emojier stå", () => {
  for (const navn of ["rapport.pdf", "Møtereferat æøå.docx", "👩‍💻 notater.md", "❤️.png", "data 2026.csv"]) {
    assert.equal(visningsnavn(navn), navn);
  }
  // Allerede merket tekst endres ikke en gang til.
  assert.equal(visningsnavn(visningsnavn("x‮y.txt")), "x⟨U+202E⟩y.txt");
});

test("visningsnavn og godkjenningskortene merker de samme tegnene", () => {
  for (const navn of ["a‮b", "a‎b", "a b", "aㅤb", "a\rb"]) assert.equal(visningsnavn(navn), medSynligeTegn(navn));
  assert.equal(filnavn("ut/faktura‮fdp.exe"), "faktura‮fdp.exe", "filnavn er urørt, til oppslag");
});

const kilde = (fil: string) => readFileSync(new URL(`../ui/src/${fil}`, import.meta.url), "utf8");

test("filkort, fil-lenker, faner, Filer-panelet og visningene viser filnavn og stier med visningsnavn", () => {
  const filer = [
    "komponenter/samtale/svar/Filkort.tsx",
    "komponenter/samtale/svar/FilLenke.tsx",
    "komponenter/samtale/svar/Bilde.tsx",
    "komponenter/samtale/svar/Figurkort.tsx",
    "komponenter/samtale/svar/HtmlKort.tsx",
    "komponenter/samtale/svar/Lysboks.tsx",
    "komponenter/samtale/svar/kortdeler.tsx",
    "filvisning/Lysbildekort.tsx",
    "filvisning/panel/Faner.tsx",
    "filvisning/panel/Verktoylinje.tsx",
    "filvisning/panel/AlleFiler.tsx",
    "filvisning/panel/FilerPanel.tsx",
    "filvisning/panel/Nedlastingsmelding.tsx",
    "filvisning/panel/visninger/Annet.tsx",
  ];
  for (const fil of filer) {
    const s = kilde(fil);
    assert.match(s, /\bvisningsnavn\(/, fil);
    // Navnet og stien står aldri urørt som tekst, i `title` eller i en etikett.
    assert.doesNotMatch(s, /(?<!=)\{(info|m)\.navn\}/, fil);
    assert.doesNotMatch(s, /(title|aria-label|alt|tittel|etikett)=\{(info|f)\.(navn|sti)\}/, fil);
    assert.doesNotMatch(s, /`[^`]*\$\{info\.navn\}[^`]*`/, fil);
  }
  assert.match(kilde("komponenter/samtale/svar/Filkort.tsx"), /const navn = visningsnavn\(info\?\.navn \?\? turfil\?\.navn \?\? navnFraStreng\(ra\)\);/);
  assert.match(kilde("komponenter/samtale/svar/FilLenke.tsx"), /\{visningsnavn\(etikett \?\? ra\)\}/);
  assert.equal(kilde("filvisning/panel/Faner.tsx").match(/const navn = visningsnavn\(filnavn\(f\.sti\)\);/g)?.length, 2);
});

test("nedlastingen bruker fortsatt det ekte navnet (download-attributtet)", () => {
  assert.match(kilde("komponenter/samtale/svar/Filkort.tsx"), /download=\{info\.navn\}/);
});
