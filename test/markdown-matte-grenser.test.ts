/**
 * Grensene for matematikk i svar og .md-filer (ui/src/markdown.ts):
 * - Formler med kommandoer som flytter innhold ut av formelens egen boks, vises som dempet kilde. Vanlige formler med litt
 *   negativ avstand (`\!`, `\kern-0.2em`) settes som før.
 * - Søket etter slutten på en formel tar lineær tid, også når mange formler mangler slutt.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { markdownTilHtml, svarBlokker, flytterUtAvBoksen } = await import("../ui/src/markdown.ts");
const katex = (await import("katex")).default as { renderToString(tex: string, valg?: Record<string, unknown>): string };
const VALG = { filer: true, katex } as const;

const satt = (html: string) => /class="katex"/.test(html);
const kilde = (html: string) => /class="leiv-mat( blokk)? feil"/.test(html) && !satt(html);

test("formler som flytter innhold ut av sin egen boks, vises som kilde", () => {
  const formler = [
    String.raw`\mathrlap{\smash{\raisebox{-5em}{\colorbox{#fff}{\texttt{x}}}}}`,
    String.raw`\raisebox{-3em}{x}`,
    String.raw`\smash{x}`,
    String.raw`\smash[b]{x}`,
    String.raw`\llap{x}`,
    String.raw`\rlap{x}`,
    String.raw`\clap{x}`,
    String.raw`\mathllap{x}`,
    String.raw`\mathclap{x}`,
    String.raw`\colorbox{white}{x}`,
    String.raw`\fcolorbox{red}{white}{x}`,
    String.raw`\text{\rlap{x}}`,
    String.raw`a\kern-30em b`,
    String.raw`a\hspace{-5em}b`,
    String.raw`a\mkern-90mu b`,
    String.raw`\begin{aligned}a\\[-10em]b\end{aligned}`,
    String.raw`a${"\\!".repeat(40)}b`,
    String.raw`a${"\\kern-1em".repeat(4)}b`,
    String.raw`\def\t{\!}a\t\t\t b`,
    String.raw`\newcommand{\k}{\kern-1em}a\k\k\k\k\k b`,
  ];
  for (const tex of formler) {
    assert.equal(flytterUtAvBoksen(tex), true, tex);
    assert.ok(kilde(markdownTilHtml(`Se $${tex}$ her.`, VALG)), `innebygd: ${tex}`);
    assert.ok(kilde(markdownTilHtml(`$$\n${tex}\n$$`, VALG)), `blokk: ${tex}`);
    assert.ok(kilde(markdownTilHtml(`Se \\(${tex}\\) her.`, VALG)), `\\(…\\): ${tex}`);
  }
});

test("vanlige formler med litt negativ avstand settes som før", () => {
  const formler = [
    String.raw`E = mc^2`,
    String.raw`\int\!\!\int_D f\,dA`,
    String.raw`a\kern-0.2em b`,
    String.raw`x\hspace{1em}y`,
    String.raw`\mkern-3mu \sum_i x_i`,
    String.raw`\frac{a}{b} - 2`,
    String.raw`h = 10\,\text{cm} - 3\,\text{cm}`,
    String.raw`\newcommand{\RR}{\mathbb{R}} f\colon \RR \to \RR`,
    String.raw`\begin{aligned}a &= b\\[4pt] c &= d\end{aligned}`,
    String.raw`\color{blue} x + \textcolor{red}{y}`,
    String.raw`\boxed{x = 1}`,
  ];
  for (const tex of formler) {
    assert.equal(flytterUtAvBoksen(tex), false, tex);
    assert.ok(satt(markdownTilHtml(`Se $${tex}$ her.`, VALG)), tex);
  }
});

/** Millisekunder for å dele og gjengi teksten (uten KaTeX: tiden er søket i markdown.ts). */
function tid(tekst: string): number {
  const t0 = performance.now();
  svarBlokker(tekst, { filer: true });
  return performance.now() - t0;
}

test("mange formler uten slutt tar lineær tid, i teksten og som blokker", () => {
  // Før tok 40 000 åpninger uten slutt flere sekunder (kvadratisk vekst). Nå tar det godt under ett sekund.
  const tekster: Record<string, (n: number) => string> = {
    "\\( i teksten": (n) => "\\(a ".repeat(n),
    "\\[ i teksten": (n) => "\\[a ".repeat(n),
    "\\[ på hver linje": (n) => "\\[a\n".repeat(n),
    "\\[ som egne avsnitt": (n) => "\\[a\n\n".repeat(n),
    "$$ på hver linje": (n) => "$$a\n".repeat(n),
    "$$ med tekst etter": (n) => "$$a$$b\n".repeat(n),
  };
  for (const [navn, lag] of Object.entries(tekster)) {
    tid(lag(1000));
    const liten = tid(lag(10_000));
    const stor = tid(lag(40_000));
    assert.ok(stor < 2500, `${navn}: 40 000 tok ${stor.toFixed(0)} ms`);
    // Fire ganger så lang tekst: kvadratisk ville gitt rundt 16 ganger så lang tid.
    assert.ok(stor < 9 * liten + 150, `${navn}: ${liten.toFixed(0)} ms mot ${stor.toFixed(0)} ms`);
  }
});

test("formler med slutt settes fortsatt etter mange åpninger uten slutt", () => {
  const html = markdownTilHtml(`${"\\(a ".repeat(30_000)}\n\nTil slutt \\(x^2\\) og $$y$$ og $z$.\n\n\\[\nw\n\\]`, VALG);
  const etter = html.slice(html.indexOf("Til slutt"));
  assert.equal((etter.match(/class="katex"/g) ?? []).length, 4, etter.slice(0, 400));
  // En formel over flere linjer, og en med \) først på neste linje.
  assert.ok(satt(markdownTilHtml("Her \\(a +\nb\\) står.", VALG)));
  assert.ok(satt(markdownTilHtml("$$\n\\begin{aligned}\na &= 1 \\\\\nb &= 2\n\\end{aligned}\n$$", VALG)));
  // En tom linje avslutter en formel som mangler slutt: resten er tekst.
  assert.ok(!satt(markdownTilHtml("\\(a\n\nb\\)", VALG)));
});

test("mens svaret strømmer: en åpen blokk står som kilde, også etter avsnitt med $$ og \\[ uten slutt", () => {
  const apen = svarBlokker("Tekst med $$a\n\nog \\[b\n\n$$\nE = \\frac{1}{", { filer: true, strommer: true, katex });
  assert.match(apen.at(-1)!.html, /^<pre class="leiv-mat-kilde">\$\$\nE = \\frac\{1\}\{<\/pre>/);
  const lukket = svarBlokker("Tekst med $$a\n\nog \\[b\n\n\\[\nE = 1\n\\]", { filer: true, strommer: true, katex });
  assert.match(lukket.at(-1)!.html, /katex-display/);
});
