/**
 * HTML i en e-post gjøres om til tekst på kort tid, også når den er laget for å være treg (mange uavsluttede tagger).
 * Før brukte omgjøringen regulære uttrykk med kvadratisk tid over hele teksten, og en e-post på noen hundre kB kunne
 * holde hele Leiv opptatt (planleggeren og godkjenningene også). Svært stor HTML kuttes.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-html-tid-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { htmlTilTekst, meldingstekst } = await import("../src/koblinger/epost.ts");

const tid = (f: () => unknown) => {
  const t0 = performance.now();
  f();
  return performance.now() - t0;
};

test("HTML laget for å være treg, gjøres om på kort tid", () => {
  const onde = [
    "<".repeat(60_000),
    "<style>".repeat(20_000),
    '<a href="x">'.repeat(15_000),
    "<!--".repeat(50_000),
    "<img alt".repeat(40_000),
    '<a href="https://x.example">x</a>'.repeat(20_000),
  ];
  for (const html of onde) {
    const ms = tid(() => htmlTilTekst(html));
    assert.ok(ms < 1000, `${html.slice(0, 12)}… (${html.length} tegn) tok ${Math.round(ms)} ms`);
  }
  // Alt på én gang, gjennom det e-postlesingen bruker.
  const samlet = onde.join("");
  assert.ok(tid(() => meldingstekst({ html: samlet })) < 2000);
});

test("svært stor HTML kuttes, og teksten sier fra", () => {
  const html = `<p>${"Hei. ".repeat(600_000)}</p>`;
  let tekst = "";
  assert.ok(tid(() => (tekst = htmlTilTekst(html))) < 2000);
  assert.match(tekst, /Resten av e-posten er ikke tatt med/);
  assert.ok(tekst.length < 1_100_000);
});

test("vanlig HTML blir den samme teksten som før", () => {
  assert.equal(htmlTilTekst('<p>Les <a href="https://lovdata.no/sok">her</a> og <a href="https://lovdata.no/sok">https://lovdata.no/sok</a>.</p>'), "Les her (https://lovdata.no/sok) og https://lovdata.no/sok.");
  assert.equal(htmlTilTekst("<table><tr><td>A</td><td>B</td></tr></table>"), "A B");
  assert.equal(htmlTilTekst("<style>p{}</style>Hei<script>x</script> du"), "Hei du");
  assert.equal(htmlTilTekst("1 < 2 og 3 > 2"), "1 2", "som før: alt mellom < og > er en tagg");
  assert.equal(htmlTilTekst("Uavsluttet <style>p{}"), "Uavsluttet p{}");
  assert.equal(htmlTilTekst('<a href="https://a.example"><b>Fet</b><br>lenke</a>'), "Fetlenke (https://a.example)");
  assert.equal(htmlTilTekst("<hr><ul><li>én<li>to</ul>"), "----\n\n- én\n- to");
});
