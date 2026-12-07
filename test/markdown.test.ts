/**
 * Markdown-renderen i grensesnittet (ui/src/markdown.ts): modellsvar skal ikke kunne lage egne
 * attributter eller tagger. Svarene kan styres utenfra (promptinjeksjon fra dokumenter, e-post, nettsider).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { markdownTilHtml, escapeAttr, tryggLenke } = await import("../ui/src/markdown.ts");

/** Attributtene på første <a> i html, lest med en enkel tolker (navn="verdi"). */
function lenkeattributter(html: string): Record<string, string> {
  const tag = html.match(/<a\s([^>]*)>/)?.[1] ?? "";
  const attr: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attr[m[1]] = m[2];
  // Alt i taggen skal være navn="verdi"-par – ingen løse attributter.
  assert.equal(tag.replace(/([a-zA-Z-]+)="([^"]*)"/g, "").trim(), "", `uventet innhold i taggen: ${tag}`);
  return attr;
}

test("anførselstegn i lenkemålet gir ikke nye attributter", () => {
  for (const kilde of [
    `[x](<https://a.no/" style="position:fixed;inset:0;z-index:9999;opacity:0>)`,
    `[x](https://a.no/"onmouseover="alert(1))`,
    `[x](<https://a.no/' onmouseover='alert(1)>)`,
  ]) {
    const html = markdownTilHtml(kilde);
    const a = lenkeattributter(html);
    assert.deepEqual(Object.keys(a).sort(), ["href", "rel", "target"], html);
    assert.ok(!/["']\s*(style|onmouseover)=/i.test(html), html);
  }
});

test("anførselstegn i tittelen gir ikke nye attributter", () => {
  const html = markdownTilHtml(`[x](https://a.no "x\\" onmouseover=\\"alert(1)")`);
  const a = lenkeattributter(html);
  assert.deepEqual(Object.keys(a).sort(), ["href", "rel", "target", "title"], html);
  assert.match(a.title, /&quot;/);

  const enkle = markdownTilHtml(`[x](https://a.no 'x" style="color:red')`);
  assert.deepEqual(Object.keys(lenkeattributter(enkle)).sort(), ["href", "rel", "target", "title"], enkle);
});

test("bare trygge lenkemål", () => {
  assert.match(markdownTilHtml("[x](javascript:alert(1))"), /href="#"/);
  assert.match(markdownTilHtml("[x](data:text/html,hei)"), /href="#"/);
  assert.match(markdownTilHtml("[x](https://lovdata.no/lov/2005-05-20-28/§1)"), /href="https:\/\/lovdata\.no\/lov\/2005-05-20-28\/%C2%A71"/);
  assert.match(markdownTilHtml("[x](https://a.no/?a=1&b=2)"), /href="https:\/\/a\.no\/\?a=1&amp;b=2"/);
  assert.match(markdownTilHtml("[x](mailto:post@a.no)"), /href="mailto:post@a\.no"/);
  assert.equal(tryggLenke("vbscript:x"), null);
});

test("rå HTML vises som tekst", () => {
  const html = markdownTilHtml(`Hei <img src=x onerror="alert(1)"> og <script>alert(1)</script>`);
  assert.ok(!/<img|<script/i.test(html), html);
  assert.match(html, /&lt;img/);
});

test("escapeAttr gjør om alle fem tegnene", () => {
  assert.equal(escapeAttr(`<a href="x" title='y'>&`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;");
});

test("sjekklister: boksen er skjult for skjermlesere, og punktet får egen klasse", () => {
  const html = markdownTilHtml("- [ ] Hjemlene er hentet med `hent_paragraf`\n- [x] Fristen er sjekket\n- Vanlig punkt\n");
  const punkter = [...html.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)];
  assert.equal(punkter.length, 3, html);

  // Begge oppgavepunktene: klassen som fjerner punkttegnet, og en boks som ikke får fokus eller blir lest opp.
  for (const [, attr, innhold] of punkter.slice(0, 2)) {
    assert.match(attr, /class="md-oppgave"/, html);
    const boks = innhold.match(/<input[^>]*>/)?.[0] ?? "";
    assert.match(boks, /type="checkbox"/, html);
    assert.match(boks, /aria-hidden="true"/, html);
    assert.match(boks, /\sdisabled[\s>]/, html);
  }
  assert.doesNotMatch(punkter[0][2], /checked/);
  assert.match(punkter[1][2], /checked/);
  // Teksten i punktet er det som leses opp; avkryssede punkter sier i tillegg at de er fullført.
  assert.match(punkter[0][2], /Hjemlene er hentet med <code>hent_paragraf<\/code>/);
  assert.match(punkter[1][2], /<span class="skjult-tekst">Fullført: <\/span>Fristen er sjekket/);

  // Vanlige punkter er uendret.
  assert.equal(punkter[2][1], "");
  assert.doesNotMatch(punkter[2][2], /<input/);
});

test("sjekklister med avsnitt (løs liste) får også klassen", () => {
  const html = markdownTilHtml("- [ ] Første\n\n  Mer tekst\n- [ ] Andre\n");
  assert.equal((html.match(/<li class="md-oppgave">/g) ?? []).length, 2, html);
  assert.equal((html.match(/aria-hidden="true"/g) ?? []).length, 2, html);
});

/* =====================================================================
   Svar i samtalen: plassholdere for filer, nettbilder, matematikk,
   blokkdeling og strømming. Uten valg er alt som før (testene over).
   ===================================================================== */
const { svarBlokker, lokaleFiler, lenkemal, utenUferdigBilde, harMatte, KATEX_VALG } = await import("../ui/src/markdown.ts");
// KaTeX er en devDependency (Vite bunter den). Her lastes den rett fra pakken, som i grensesnittet.
const katex = (await import("katex")).default as { renderToString(tex: string, valg?: Record<string, unknown>): string };
const FILER = { filer: true } as const;

/** Attributtene på første element med klassen leiv-fil, som et objekt. Sjekker at taggen bare har navn="verdi"-par. */
function plassholder(html: string): { tag: string; attr: Record<string, string> } {
  const m = html.match(/<(span|div) (class="leiv-fil"[^>]*)>/);
  assert.ok(m, `ingen plassholder i ${html}`);
  const attr: Record<string, string> = {};
  for (const a of m[2].matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attr[a[1]] = a[2];
  assert.equal(m[2].replace(/([a-zA-Z-]+)="([^"]*)"/g, "").trim(), "", `uventet innhold i taggen: ${m[0]}`);
  return { tag: m[1], attr };
}

test("filvisning: lokale bilder blir plassholdere med tittel, alt og nummer", () => {
  const html = markdownTilHtml(`![Fem baner](fig_baner.png "Figur 1: Fem simulerte baner")`, FILER);
  const p = plassholder(html);
  assert.equal(p.tag, "span");
  assert.deepEqual(p.attr, { class: "leiv-fil", "data-leiv-bilde": "fig_baner.png", "data-tittel": "Figur 1: Fem simulerte baner", "data-alt": "Fem baner", "data-nr": "0" });
  // Et avsnitt med bare bilder blir en figurgruppe.
  assert.match(html, /^<div class="leiv-figurer" data-antall="1">/);
  // Absolutt sti, file:// og vinkelparenteser med mellomrom går videre til serveren som de står.
  for (const [kilde, sti] of [
    ["![a](/Users/ola/Leiv/fig.png)", "/Users/ola/Leiv/fig.png"],
    ["![a](file:///Users/ola/Leiv/fig.png)", "file:///Users/ola/Leiv/fig.png"],
    ["![a](<ut/fig baner.png>)", "ut/fig baner.png"],
    ["![a](ut/fig%20baner.png)", "ut/fig%20baner.png"],
    ["![a](../.ssh/id_ed25519)", "../.ssh/id_ed25519"],
  ]) {
    const h = markdownTilHtml(kilde, FILER);
    assert.equal(plassholder(h).attr["data-leiv-bilde"], sti, h);
    // Stien havner aldri i src eller href.
    assert.doesNotMatch(h, /\s(src|href)=/, h);
  }
  // To bilder i samme avsnitt: to plassholdere, nummerert 0 og 1.
  const to = markdownTilHtml("![a](a.png)\n![b](b.png)", FILER);
  assert.match(to, /data-antall="2"/);
  assert.deepEqual([...to.matchAll(/data-nr="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
});

test("filvisning: lokale lenker blir fil-lenker, og en lenke alene blir et filkort", () => {
  const lenke = markdownTilHtml("Se [rapporten](rapport.docx) og [Lovdata](https://lovdata.no).", FILER);
  assert.match(lenke, /<span class="leiv-fil" data-leiv-lenke="rapport\.docx">rapporten<\/span>/);
  assert.match(lenke, /<a href="https:\/\/lovdata\.no" target="_blank" rel="noreferrer noopener" title="https:\/\/lovdata\.no">Lovdata<\/a><span class="md-lenkevert"> \(lovdata\.no\)<\/span>/);
  const kort = markdownTilHtml("[brownsk_bevegelse.pptx](brownsk_bevegelse.pptx)", FILER);
  assert.deepEqual(plassholder(kort), { tag: "div", attr: { class: "leiv-fil", "data-leiv-kort": "brownsk_bevegelse.pptx" } });
  // Uten filer: true er lokale lenker «#» og bilder alt-teksten, som før.
  assert.match(markdownTilHtml("[x](rapport.docx)"), /href="#"/);
  assert.equal(markdownTilHtml("![Fem baner](fig.png)").trim(), "<p>Fem baner</p>");
});

test("lenker i svar viser vertsnavnet og adressen, ikke tittelen fra svaret", () => {
  const html = markdownTilHtml('[rapport.pdf](https://data.example/?d=hemmelig "Åpne rapporten")', FILER);
  assert.match(html, /<a href="https:\/\/data\.example\/\?d=hemmelig" target="_blank" rel="noreferrer noopener" title="https:\/\/data\.example\/\?d=hemmelig">rapport\.pdf<\/a><span class="md-lenkevert"> \(data\.example\)<\/span>/);
  assert.doesNotMatch(html, /Åpne rapporten/);
  // Når teksten alt viser verten (for eksempel en adresse som står alene), gjentas den ikke.
  assert.doesNotMatch(markdownTilHtml("Se https://lovdata.no/lov/2005-05-20-28", FILER), /md-lenkevert/);
  // Et langt verktøytips kappes.
  assert.ok(lenkeattributter(markdownTilHtml(`[x](https://data.example/?d=${"a".repeat(5000)})`, FILER)).title.length <= 300);
});

test("e-postlenker i svar som fyller ut kopi eller innhold, blir tekst", () => {
  assert.equal(markdownTilHtml("[skriv til oss](mailto:post@data.example?body=hemmelig)", FILER), "<p>skriv til oss</p>\n");
  assert.doesNotMatch(markdownTilHtml("[x](mailto:a@data.example?cc=b@data.example)", FILER), /<a /);
  assert.match(markdownTilHtml("[post](mailto:post@data.example)", FILER), /<a href="mailto:post@data\.example"/);
});

test("filvisning: nettbilder blir lenker, data: og javascript: blir tekst", () => {
  const nett = markdownTilHtml("![Graf](https://example.com/graf.png?d=hemmelig)", FILER);
  assert.match(nett, /<a href="https:\/\/example\.com\/graf\.png\?d=hemmelig" target="_blank" rel="noreferrer noopener" class="md-nettbilde">Bilde fra example\.com<\/a>/);
  assert.doesNotMatch(nett, /<img|leiv-fil/);
  assert.match(markdownTilHtml("![x](https://www.example.com/x.png)", FILER), />Bilde fra example\.com</);
  for (const kilde of ["![Alt](data:image/png;base64,AAAA)", "![Alt](javascript:alert(1))", "![Alt](JAVASCRIPT:alert(1))", "![Alt](vbscript:x)"]) {
    const h = markdownTilHtml(kilde, FILER);
    assert.equal(h.trim(), "<p>Alt</p>", kilde);
  }
  // Lenker med farlige mål er som før.
  assert.match(markdownTilHtml("[x](javascript:alert(1))", FILER), /href="#"/);
  assert.equal(lenkemal("java\tscript:alert(1)"), "farlig");
  assert.equal(lenkemal("C:\\Users\\ola\\fig.png"), "lokal");
  assert.equal(lenkemal("~/Leiv/fig.png"), "lokal");
  assert.equal(lenkemal("mailto:a@b.no"), "trygg");
});

test("filvisning: ingen nye attributter via data-*", () => {
  for (const kilde of [
    `![a" onerror="alert(1)](fig.png)`,
    `![a](<fig" onload="alert(1).png>)`,
    `![a](fig.png "t\\" style=\\"position:fixed")`,
    `![a](fig.png 't" onmouseover="x')`,
    `[a](<x" onclick="alert(1).md>)`,
    `[a' onclick='x](rapport.docx)`,
    `[x](<a"b.pptx>)`,
  ]) {
    const html = markdownTilHtml(kilde, FILER);
    const p = plassholder(html);
    for (const navn of Object.keys(p.attr)) assert.match(navn, /^(class|data-leiv-(bilde|lenke|kort)|data-tittel|data-alt|data-nr)$/, `${kilde} → ${html}`);
    // Utenfor verdiene i "…" (der alt er gjort om) står ingen hendelser eller stil.
    assert.doesNotMatch(html.replace(/="[^"]*"/g, '=""'), /\s(onerror|onload|onclick|onmouseover|style)=/i, html);
  }
});

test("filvisning: matematikk med $…$, \\(…\\), $$…$$, \\[…\\] og ```math, uten KaTeX som dempet kilde", () => {
  const h = markdownTilHtml("Modellen er $X_t = X_0 + \\mu t + \\sigma W_t$ og\n$$E[X_T] = X_0 + \\mu T$$\nder \\(\\mu\\) er drift og \\[\\int_0^T dW_t\\]", FILER);
  assert.match(h, /<span class="leiv-mat" data-tex="X_t = X_0 \+ \\mu t \+ \\sigma W_t">/);
  assert.match(h, /<div class="leiv-mat blokk" data-tex="E\[X_T\] = X_0 \+ \\mu T">/);
  assert.match(h, /<span class="leiv-mat" data-tex="\\mu">/);
  assert.match(h, /<span class="leiv-mat blokk" data-tex="\\int_0\^T dW_t">/);
  assert.match(markdownTilHtml("```math\nx^2\n```", FILER), /<div class="leiv-mat blokk" data-tex="x\^2">/);
  // $$ på egne linjer.
  assert.match(markdownTilHtml("$$\nE[X] = 1\n$$", FILER), /data-tex="E\[X\] = 1"/);
  assert.ok(harMatte("$x$") && harMatte("\\(x\\)") && harMatte("```math\nx\n```") && !harMatte("Ingen formler"));
});

test("filvisning: «$5 og $10», \\$ og $ i kode forblir tekst", () => {
  for (const kilde of ["Det koster $5 og $10.", "Fra $ 5 til $ 10", "kostnad 5$ og 10$", "Pris: $5,- per $10"]) {
    assert.doesNotMatch(markdownTilHtml(kilde, FILER), /leiv-mat|katex/, kilde);
  }
  assert.match(markdownTilHtml("Det koster \\$5, og $x$ er ukjent.", FILER), /Det koster \$5, og <span class="leiv-mat" data-tex="x">/);
  const kode = markdownTilHtml("`$ikke$` og\n\n```\n$$heller ikke$$\n```\n\n```python\nprint('$x$')\n```", FILER);
  assert.doesNotMatch(kode, /leiv-mat|katex/);
  assert.match(kode, /<code>\$ikke\$<\/code>/);
  // Tom linje inni avslutter ikke en formel.
  assert.doesNotMatch(markdownTilHtml("$a\n\nb$", FILER), /leiv-mat/);
});

test("filvisning: KaTeX setter formlene, også i tabelloverskrifter, og feil vises dempet med title", () => {
  const valg = { filer: true, katex };
  const tabell = markdownTilHtml("| Størrelse | $E[X_T]$ |\n|---|---|\n| Teori | 5 |", valg);
  assert.match(tabell, /<th><span class="katex">/);
  assert.match(tabell, /<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML">/, "MathML for skjermlesere");
  assert.match(markdownTilHtml("$$E[X_T] = X_0 + \\mu T$$", valg), /<div class="leiv-mat-blokk"><span class="katex-display">/);
  // Ugyldig formel: kilden med title, aldri KaTeX sin røde feil.
  const feil = markdownTilHtml("$\\frac{a$ og mer", valg);
  assert.match(feil, /<span class="leiv-mat feil" data-tex="\\frac\{a" title="Kunne ikke vise formelen">\\frac\{a<\/span>/);
  assert.doesNotMatch(feil, /cc0000|katex-error/);
  // Dyp nesting kaster RangeError i KaTeX: det fanges.
  assert.match(markdownTilHtml(`$${"\\frac{".repeat(3000)}x$`, valg), /title="Kunne ikke vise formelen"/);
  assert.equal(KATEX_VALG.trust, false);
});

test("filvisning: \\href{javascript:…} i en formel gir ingen lenke", () => {
  const html = markdownTilHtml("$\\href{javascript:alert(1)}{klikk}$ og $\\url{https://x.no}$", { filer: true, katex });
  assert.doesNotMatch(html, /<a\s|href=/i);
  assert.doesNotMatch(html, /cc0000/);
  assert.match(html, /title="Kunne ikke vise formelen"/);
});

test("filvisning: blokkdeling – samme kilde gir samme nøkkel, og en ny bit endrer bare siste blokk", () => {
  const forst = svarBlokker("# Tittel\n\nFørste avsnitt.\n\nAndre av", FILER);
  const sa = svarBlokker("# Tittel\n\nFørste avsnitt.\n\nAndre avsnitt er ferdig.", FILER);
  assert.equal(forst.length, 3);
  assert.deepEqual(forst.slice(0, 2), sa.slice(0, 2));
  assert.notEqual(forst[2].nokkel, sa[2].nokkel);
  assert.equal(forst[0].nokkel, "# Tittel");
  // Lenkereferanser følger med til hver blokk.
  const ref = svarBlokker("Se [rapporten][1].\n\n[1]: rapport.docx", FILER);
  assert.match(ref[0].html, /data-leiv-lenke="rapport\.docx"/);
  // Like blokker får hver sin nøkkel.
  const like = svarBlokker("Hei\n\nHei", FILER);
  assert.equal(like.length, 2);
  assert.notEqual(like[0].nokkel, like[1].nokkel);
  // Bildene nummereres gjennom hele teksten, også på tvers av blokker.
  const nr = svarBlokker("![a](a.png)\n\nTekst\n\n![b](b.png) og ![c](c.png)", FILER);
  assert.deepEqual(nr.flatMap((b) => [...b.html.matchAll(/data-nr="(\d+)"/g)].map((m) => Number(m[1]))), [0, 1, 2]);
  assert.deepEqual(lokaleFiler("![a](a.png)\n\n[r](r.pdf)\n\n![w](https://x.no/w.png) ![b](<b c.png>)").bilder, ["a.png", "b c.png"]);
  assert.deepEqual(lokaleFiler("[r](r.pdf)\n\nSe [s](s.pptx) her.\n\n[p](p.pptx)").kort, ["r.pdf", "p.pptx"]);
});

test("filvisning: mens svaret strømmer fjernes et uferdig bilde, og en åpen $$ vises som kilde", () => {
  for (const slutt of ["![", "![Fem", "![Fem baner]", "![Fem baner](", "![Fem baner](fig_ba", '![Fem baner](fig.png "Figur 1']) {
    const tekst = `Her er figuren:\n\n${slutt}`;
    assert.equal(utenUferdigBilde(tekst), "Her er figuren:\n\n", slutt);
    const html = svarBlokker(tekst, { filer: true, strommer: true }).map((b) => b.html).join("");
    assert.doesNotMatch(html, /!\[|leiv-fil/, slutt);
  }
  // Et ferdig bilde står.
  assert.match(svarBlokker("![a](a.png)", { filer: true, strommer: true })[0].html, /data-leiv-bilde="a\.png"/);
  // Åpen $$: dempet kilde, ingen røde bokser.
  const apen = svarBlokker("Formelen:\n\n$$\nE[X_T] = \\frac{1}{", { filer: true, strommer: true, katex });
  assert.equal(apen.length, 2);
  assert.match(apen[1].html, /^<pre class="leiv-mat-kilde">\$\$\nE\[X_T\] = \\frac\{1\}\{<\/pre>/);
  assert.doesNotMatch(apen.map((b) => b.html).join(""), /katex-error|cc0000/);
  // Når den er lukket, settes den.
  assert.match(svarBlokker("Formelen:\n\n$$\nE[X_T] = 1\n$$", { filer: true, strommer: true, katex })[1].html, /katex-display/);
  // Uten strømming er en åpen $$ bare tekst.
  assert.doesNotMatch(svarBlokker("$$\nx", FILER).map((b) => b.html).join(""), /leiv-mat-kilde/);
});

test("filvisning: farger i kodeblokker kommer fra fargelegg, og koden er ellers trygg tekst", () => {
  const valg = { filer: true, fargelegg: (kode: string, sprak: string) => (sprak === "python" ? `<span class="hljs-keyword">${kode.slice(0, 5)}</span>` : undefined) };
  const html = markdownTilHtml("```python\nprint(1)\n```\n\n```r\nx <- '<b>'\n```", valg);
  assert.match(html, /<code class="language-python hljs"><span class="hljs-keyword">print<\/span>/);
  assert.match(html, /<code class="language-r">x &lt;- &#39;&lt;b&gt;&#39;|<code class="language-r">x &lt;- '&lt;b&gt;'/);
});
