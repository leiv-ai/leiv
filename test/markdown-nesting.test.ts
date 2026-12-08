/**
 * Dyp nesting av lister og sitater i svar og .md-filer (ui/src/markdown.ts). Svarvisningen gjengir teksten uten å kaste,
 * også med tusenvis av «- », «> » eller «1. » på én linje og med svært dype innrykk. Vanlig nesting og kodeblokker
 * gjengis som før.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { svarBlokker, markdownTilHtml, begrensNesting, MAKS_NESTING } = await import("../ui/src/markdown.ts");

const html = (t: string) =>
  svarBlokker(t)
    .map((b) => b.html)
    .join("");

const DYPE: Record<string, string> = {
  liste: `${"- ".repeat(10_000)}slutt`,
  stjerneliste: `${"* ".repeat(10_000)}slutt`,
  nummerliste: `${"1. ".repeat(10_000)}slutt`,
  sitat: `${"> ".repeat(10_000)}slutt`,
  "sitat uten mellomrom": `${">".repeat(10_000)} slutt`,
  blanding: `${"> - 1. ".repeat(4_000)}slutt`,
};

test("dypt nestede lister og sitater på én linje gjengis uten å kaste", () => {
  for (const [navn, tekst] of Object.entries(DYPE)) {
    let ut = "";
    assert.doesNotThrow(() => {
      ut = html(tekst);
    }, navn);
    assert.match(ut, /slutt/, navn);
    assert.doesNotThrow(() => markdownTilHtml(tekst), navn);
    assert.doesNotThrow(() => markdownTilHtml(tekst, { filer: true }), navn);
    assert.doesNotThrow(() => svarBlokker(tekst, { filer: true, strommer: true }), navn);
  }
});

test("svært dype innrykk gjengis raskt og uten å kaste", () => {
  let tekst = "";
  for (let i = 0; i < 1500; i++) tekst += `${" ".repeat(i * 2)}- punkt ${i}\n`;
  const start = performance.now();
  const ut = html(tekst);
  assert.ok(performance.now() - start < 5000);
  assert.match(ut, /punkt 1499/);
});

test("nesting ut over grensen står som tekst, vanlig nesting gjengis som før", () => {
  const dyp = html(`${"> ".repeat(MAKS_NESTING + 5)}slutt`);
  assert.equal(dyp.match(/<blockquote>/g)?.length, MAKS_NESTING);
  assert.match(dyp, /&gt; &gt; &gt; &gt; &gt; slutt/);

  assert.equal(html("> > sitat i sitat").match(/<blockquote>/g)?.length, 2);
  assert.equal(html("- a\n  - b\n    - c").match(/<ul>/g)?.length, 3);
  assert.match(html("1. første\n2. andre"), /<ol>[\s\S]*første[\s\S]*andre/);
  // En tverrstrek er ikke en liste.
  assert.match(markdownTilHtml(`${"- ".repeat(30)}`), /<hr/);
});

test("vanlig tekst og kodeblokker endres ikke av grensen", () => {
  const vanlig = "# Tittel\n\n- a\n  - b\n\n> sitat\n\n```\n> > > > > > > > > > > > > > > > > > > > > > >\n```\n";
  assert.equal(begrensNesting(vanlig), vanlig);
  const kode = `\`\`\`\n${"- ".repeat(40)}\n${" ".repeat(200)}x\n\`\`\`\n`;
  assert.equal(begrensNesting(kode), kode);
  assert.match(html(kode), new RegExp(`<code>${"- ".repeat(40)}`));
});
