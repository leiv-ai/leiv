/**
 * HTML til tekst for nettsider (`htmlTilTekst` med `nett: true`): overskrifter, lenker med full adresse, tabeller, <pre>,
 * hovedinnholdet i <main> eller <article>, og uten meny, sidefelt og bunntekst. Uten valg er teksten som for en e-post.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { htmlTilTekst, htmlTittel, MAKS_HTML } = await import("../src/htmltekst.ts");
const epost = await import("../src/koblinger/epost.ts");

const nett = (html: string, base = "https://www.eksempel.no/nyheter/sak.html") => htmlTilTekst(html, { nett: true, base });

test("e-post bruker den samme funksjonen, med de samme reglene som før", () => {
  assert.equal(epost.htmlTilTekst, htmlTilTekst);
  assert.equal(epost.MAKS_HTML, MAKS_HTML);
  const html = '<h1>Hei</h1><nav>Meny</nav><table><tr><td>a</td><td>b</td></tr></table><a href="/x">rel</a>';
  assert.equal(htmlTilTekst(html), "Hei\nMeny\n\na b\n\nrel");
});

test("overskrifter får «#» etter nivået", () => {
  assert.equal(nett("<h1>Tittel</h1><p>Tekst</p><h3>Under</h3>"), "# Tittel\n\nTekst\n\n### Under");
});

test("relative lenker blir fulle adresser, også mot <base href>, og bare http og https vises", () => {
  assert.equal(nett('<a href="neste.html">Neste</a>'), "Neste (https://www.eksempel.no/nyheter/neste.html)");
  assert.equal(nett("<a href=/om>Om oss</a>"), "Om oss (https://www.eksempel.no/om)");
  assert.equal(nett('<base href="https://cdn.eksempel.no/a/"><a href="b">B</a>'), "B (https://cdn.eksempel.no/a/b)");
  assert.equal(nett('<a href="javascript:alert(1)">Klikk</a> <a href="data:text/html,x">Data</a> <a href="ftp://x.no/f">F</a>'), "Klikk Data F");
  assert.equal(nett('<a href="https://www.eksempel.no/">https://www.eksempel.no/</a>'), "https://www.eksempel.no/");
});

test("tabeller får « | » mellom cellene, og pre beholder linjer og innrykk", () => {
  const html = "<table><tr><th>År</th><th>Antall</th></tr><tr><td>2025</td><td>1 204</td></tr></table><pre>def f():\n    return 1</pre>";
  assert.equal(nett(html), "År | Antall\n\n2025 | 1 204\n\ndef f():\n    return 1");
});

test("meny, sidefelt, knapper, skjemafelt og bunntekst tas ikke med, men skjemaet rundt innholdet gjør det", () => {
  const html = "<form><nav>Meny</nav><aside>Annonse</aside><p>Innhold</p><button>Send</button><select><option>Velg</option></select><textarea>x</textarea></form><footer>Kontakt</footer>";
  assert.equal(nett(html), "Innhold");
});

test("hovedinnholdet: bare den eneste <main> eller <article> når den har nok tekst", () => {
  const lang = "Lang tekst. ".repeat(60);
  assert.equal(nett(`<div>Topp</div><main><p>${lang}</p></main><div>Bunn</div>`), lang.trim());
  assert.equal(nett(`<div>Topp</div><article><p>${lang}</p></article>`), lang.trim());
  // Kort <main>: hele siden.
  assert.equal(nett("<div>Topp</div><main><p>Kort</p></main>"), "Topp\n\nKort");
  // To <article>: hele siden.
  assert.equal(nett(`<article>${lang}</article><article>To</article>`), `${lang.trim()}\n\nTo`);
});

test("merketegnene Leiv bruker underveis, kan ikke komme fra siden", () => {
  assert.equal(nett("<p>a\u0001b\u0002c\u0003d &#1;e&#x2;f&#03;</p>"), "abcd ef");
});

test("tittelen", () => {
  assert.equal(htmlTittel("<html><head><title>  Nyheter &amp; mer\n i dag </title></head></html>"), "Nyheter & mer i dag");
  assert.equal(htmlTittel("<p>Ingen tittel</p>"), "");
  assert.equal(htmlTittel(`<title>${"x".repeat(300)}</title>`).length, 200);
});

test("stor HTML kuttes og merkes, og tiden vokser lineært", () => {
  const kuttet = htmlTilTekst(`<p>${"a".repeat(2000)}</p>`, { nett: true, maksHtml: 100, kuttetTekst: "[Kuttet]" });
  assert.match(kuttet, /\n\n\[Kuttet\]$/);
  // 5 MB med ondsinnet nøsting og uten sluttagger: skal ikke ta lang tid.
  const start = Date.now();
  const stor = "<a href=x><div><table><tr><td><h1><pre><script>".repeat(5 * 1024 * 1024 / 45);
  htmlTilTekst(stor, { nett: true, base: "https://eksempel.no/", maksHtml: 5 * 1024 * 1024 });
  htmlTilTekst("<".repeat(5 * 1024 * 1024), { nett: true, maksHtml: 5 * 1024 * 1024 });
  htmlTilTekst("<main><article>".repeat(300_000), { nett: true, maksHtml: 5 * 1024 * 1024 });
  assert.ok(Date.now() - start < 10_000, `${Date.now() - start} ms`);
});
