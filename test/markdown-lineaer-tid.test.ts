/**
 * Store tekster i svar og .md-filer (ui/src/markdown.ts):
 * - Tolkingen tar lineær tid: Leiv leser ikke resten av teksten for hvert avsnitt eller hver tekstbit, og heller ikke
 *   tilbake til starten av avsnittet for hvert linjeskift.
 * - Bare et begrenset antall formler settes med KaTeX i én tekst. Resten står som kilde.
 * - Svært mange blokker slås sammen i grupper, så grensesnittet får færre deler å tegne.
 * Formler, overskrifter og linjeskift tolkes som før.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { svarBlokker, markdownTilHtml, midtISetning, MAKS_KATEX_FORMLER, MAKS_KATEX_TEGN, MAKS_BLOKKER, BLOKKGRUPPE } = await import("../ui/src/markdown.ts");
const katex = (await import("katex")).default as { renderToString(tex: string, valg?: Record<string, unknown>): string };
const VALG = { filer: true, katex } as const;

const satte = (html: string) => (html.match(/class="katex"/g) ?? []).length;

/** Millisekunder for å dele og gjengi teksten. */
function tid(tekst: string, vanligeLinjeskift: boolean): number {
  const t0 = performance.now();
  svarBlokker(tekst, { filer: true, vanligeLinjeskift });
  return performance.now() - t0;
}

const MONSTRE: Record<string, string> = {
  "korte avsnitt": "a\n\n",
  "\\( i korte avsnitt": "\\(a\n\n",
  "overskrifter uten tomme linjer": "a\n# h\n",
  "tverrstreker uten tomme linjer": "a\n***\n",
  "uthevinger i ett avsnitt": "*a* ",
  "linjeskift i ett avsnitt": "a\nb\n",
  "formler i ett avsnitt": "$a$ ",
  "dollartegn uten slutt": "$a ",
  "ett langt ord med mange stoppetegn": "http",
  "gjennomstreking i ett ord": "a~b",
  "formler på egne linjer uten tomme linjer": "a\n$$\n",
  "formler som linjer i teksten": "$$b$$\na\n",
  "formler i klammer på egne linjer": "a\n\\[b\\]\n",
  "innrykkede formler uten tomme linjer": "a\n  $$\n",
  "tekst og formler om hverandre": "Tekst om formelen\n$$\nx^2 + y^2 = z^2\n$$\n",
  "overskrifter med understreking": "a\nb\n===\n",
};

for (const [navn, monster] of Object.entries(MONSTRE)) {
  test(`1 MB med ${navn} tolkes i lineær tid`, { timeout: 60_000 }, () => {
    const lag = (byte: number) => monster.repeat(Math.ceil(byte / monster.length));
    for (const vanlige of [true, false]) {
      tid(lag(20_000), vanlige);
      const liten = tid(lag(250_000), vanlige);
      const stor = tid(lag(1_000_000), vanlige);
      const modus = vanlige ? "panelet" : "samtalen";
      // Målet er under ett sekund i appen. Her kjører testene side om side og uten bygg, så grensen er romsligere,
      // og romsligst på Windows i CI, som er tregere. Det som skiller lineær fra kvadratisk tid, er forholdet under.
      assert.ok(stor < (process.platform === "win32" ? 6000 : 3000), `${modus}: 1 MB tok ${stor.toFixed(0)} ms`);
      // Fire ganger så lang tekst: kvadratisk ville gitt rundt 16 ganger så lang tid.
      assert.ok(stor < 8 * liten + 200, `${modus}: ${liten.toFixed(0)} ms mot ${stor.toFixed(0)} ms`);
    }
  });
}

test("en lang linje uten bokstaver før et linjeskift leses i lineær tid", { timeout: 30_000 }, () => {
  const t0 = performance.now();
  assert.equal(midtISetning(".,".repeat(200_000), "neste"), false);
  assert.equal(midtISetning(`${".".repeat(200_000)}a`, "neste"), true);
  assert.ok(performance.now() - t0 < 1000);
  // Samme regel som før: tegn etter siste bokstav teller, og bokstaver utenfor det latinske alfabetet er bokstaver.
  assert.equal(midtISetning("Slutt.»", "neste"), false);
  assert.equal(midtISetning("Slutt»", "neste"), true);
  assert.equal(midtISetning("Svar: 𝐀", "neste"), true);
  assert.equal(midtISetning("**Tittel**", "neste"), false);
});

test("linjeskift i svar: felt på egne linjer står, et ombrekk midt i en setning blir mellomrom", () => {
  const html = markdownTilHtml("Møte: styret\nDato: i dag\nAnbefalingen legges fram\nfor styringsgruppen\nog\nvedtas.", { filer: true });
  assert.match(html, /Møte: styret<br>Dato: i dag<br>Anbefalingen legges fram\nfor styringsgruppen\nog\nvedtas\./);
  // I panelet er alle enkle linjeskift mellomrom.
  assert.doesNotMatch(markdownTilHtml("Møte: styret\nDato: i dag", { filer: true, vanligeLinjeskift: true }), /<br>/);
});

test("formler som egne linjer og i teksten settes som før, også langt ut i et avsnitt", () => {
  const linjer = Array.from({ length: 300 }, (_, i) => `linje ${i}`).join("\n");
  const blokk = markdownTilHtml(`${linjer}\n$$\nx^2\n$$\netter`, VALG);
  assert.match(blokk, /katex-display/);
  assert.match(blokk, /<p>[^]*linje 299<\/p>/);
  // En overskrift avbryter avsnittet, og formelen etter den står som egen blokk.
  assert.match(markdownTilHtml("a\n# h\n$$\ny\n$$", VALG), /<h1>h<\/h1>\n?<div class="leiv-mat-blokk">/);
  assert.match(markdownTilHtml("a\n# h\n\\[\ny\n\\]", VALG), /katex-display/);
  // En formel i teksten etter lang tekst uten tegn som marked stopper ved, og etter mange uthevinger.
  for (const foran of ["a".repeat(1000), "ord ".repeat(400), "*a* ".repeat(400), `${"x".repeat(255)}\\`]) {
    assert.equal(satte(markdownTilHtml(`${foran} og $x^2$ og \\(y\\) og \\[z\\].`, VALG)), 3, foran.slice(0, 20));
  }
  // \( rett over grensen for hvor langt Leiv leter om gangen.
  for (let n = 250; n < 262; n++) assert.equal(satte(markdownTilHtml(`${"b".repeat(n)}\\(y\\) og $z$`, VALG)), 2, String(n));
  // Formler i lister og sitater.
  assert.equal(satte(markdownTilHtml("- punkt\n  $$\n  a\n  $$\n- $b$\n\n> sitat\n> $$c$$", VALG)), 3);
});

test("overskrifter med understreking tolkes som før, og en formel avslutter teksten over", () => {
  assert.equal(markdownTilHtml("Tittel\n===\ntekst", { filer: true }), "<h1>Tittel</h1>\n<p>tekst</p>\n");
  assert.equal(markdownTilHtml("a\nb\n---", { filer: true }), "<h2>a<br>b</h2>\n");
  // Linjer marked selv lar avbryte overskriften, avbryter den fortsatt.
  assert.equal(markdownTilHtml("a\n> b\n===", { filer: true }), "<p>a</p>\n<blockquote>\n<p>b<br>===</p>\n</blockquote>\n");
  assert.match(markdownTilHtml("a\n$$\nx\n$$", { filer: true }), /^<p>a<\/p>\n<div class="leiv-mat blokk" data-tex="x">/);
  // En formel på egen linje står som formel, også når teksten over har en understreking lenger ned.
  const html = markdownTilHtml("a\n$$\nx^2\n$$\nb\n===", VALG);
  assert.match(html, /^<p>a<\/p>\n<div class="leiv-mat-blokk">[^]*katex-display[^]*<h1>b<\/h1>\n$/);
  assert.match(markdownTilHtml("a\n\\[x\\]\nb\n---", VALG), /^<p>a<\/p>\n<div class="leiv-mat-blokk">[^]*<h2>b<\/h2>\n$/);
  // En åpning uten formel avslutter ikke overskriften.
  assert.equal(markdownTilHtml("a\n$$ b\n===", { filer: true }), "<h1>a<br>$$ b</h1>\n");
});

test("adresser og e-postadresser blir lenker som før, også etter lang tekst", () => {
  for (const n of [0, 200, 250, 253, 256, 300, 1000]) {
    const html = markdownTilHtml(`${"o".repeat(n % 3)}${"ord ".repeat(n / 4)} ola.nordmann@example.com, https://example.com/a og www.example.org.`, { filer: true });
    const lenker = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(lenker, ["mailto:ola.nordmann@example.com", "https://example.com/a", "http://www.example.org"], String(n));
  }
  assert.match(markdownTilHtml(`${"x".repeat(64)}@example.com`, { filer: true }), /href="mailto:x{64}@example\.com"/);
});

test("bare et begrenset antall formler settes med KaTeX, resten står som kilde", { timeout: 60_000 }, () => {
  const tekst = "$a$ ".repeat(MAKS_KATEX_FORMLER + 200);
  for (let runde = 0; runde < 2; runde++) {
    const html = markdownTilHtml(tekst, VALG);
    assert.equal(satte(html), MAKS_KATEX_FORMLER);
    const kilde = html.match(/<span class="leiv-mat" data-tex="a"( title="[^"]+")?>a<\/span>/g) ?? [];
    assert.equal(kilde.length, 200);
    // Merknaden står én gang, på den første formelen som ikke settes.
    assert.equal(html.match(/title="Teksten har for mange formler til at alle kan vises\."/g)?.length, 1);
    assert.match(kilde[0]!, /title=/);
  }
  // Også når blokkene kommer fra bufferen, og når teksten er delt i mange blokker.
  const blokker = "$a$\n\n".repeat(MAKS_KATEX_FORMLER + 20);
  for (let runde = 0; runde < 2; runde++) assert.equal(markdownTilHtml(blokker, VALG).match(/title="Teksten har for mange/g)?.length, 1);
  // HTML-en vokser ikke med merknaden: hver formel som står som kilde, er bare kilden.
  const mange = markdownTilHtml("$a$ ".repeat(MAKS_KATEX_FORMLER + 20_000), VALG);
  const etter = mange.slice(mange.lastIndexOf("katex-html"));
  assert.ok(etter.length < 20_000 * 60, `${etter.length} tegn`);
  // Grensen gjelder hele teksten, også når den er delt i mange blokker (og noen blokker kommer fra bufferen).
  const avsnitt = "$a$\n\n".repeat(MAKS_KATEX_FORMLER + 50);
  svarBlokker(avsnitt.slice(0, avsnitt.length / 2), VALG);
  assert.equal(satte(markdownTilHtml(avsnitt, VALG)), MAKS_KATEX_FORMLER);
  // Og tegnene i formlene: lange formler tar av samme grense.
  const lang = `x_{${"1".repeat(998)}}`;
  const antall = Math.floor(MAKS_KATEX_TEGN / lang.length);
  assert.equal(satte(markdownTilHtml(`$${lang}$ `.repeat(antall + 10), VALG)), antall);
  // Tusen formler med KaTeX tar ikke lang tid.
  const t0 = performance.now();
  markdownTilHtml("$\\frac{a}{b}$ ".repeat(20_000), VALG);
  assert.ok(performance.now() - t0 < 5000);
});

test("svært mange blokker slås sammen i grupper med samme HTML", () => {
  const tekst = Array.from({ length: MAKS_BLOKKER * 3 }, (_, i) => `Avsnitt ${i}.`).join("\n\n");
  const blokker = svarBlokker(tekst, { filer: true });
  assert.equal(blokker.length, Math.ceil((MAKS_BLOKKER * 3) / BLOKKGRUPPE));
  assert.equal(new Set(blokker.map((b) => b.nokkel)).size, blokker.length);
  // Hver blokk i en gruppe står i sin egen .svar-blokk (så den klippes for seg i svar.css), ellers samme HTML.
  const grupper = blokker.map((b) => b.html).join("");
  assert.equal(grupper.match(/<div class="svar-blokk">/g)?.length, MAKS_BLOKKER * 3);
  assert.equal(grupper.replace(/<div class="svar-blokk">|<\/div>/g, ""), markdownTilHtml(tekst, { filer: true }));
  assert.match(blokker[0]!.html, /^<div class="svar-blokk"><p>Avsnitt 0\.<\/p>\n<\/div><div class="svar-blokk"><p>Avsnitt 1\.<\/p>/);
  assert.doesNotMatch(markdownTilHtml(tekst, { filer: true }), /svar-blokk/);
  // Mens teksten strømmer, endres bare siste gruppe.
  const mer = svarBlokker(`${tekst}\n\nEt avsnitt til.`, { filer: true, strommer: true });
  assert.deepEqual(mer.slice(0, blokker.length - 1), blokker.slice(0, -1));
  // Få blokker deles som før.
  assert.equal(svarBlokker("a\n\nb\n\nc", { filer: true }).length, 3);
});
