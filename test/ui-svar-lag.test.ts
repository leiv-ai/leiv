/**
 * Innholdet i et svar holder seg i sin egen boks og sitt eget lag (ui/src/stiler/svar.css og samtale.css), prøvd i en ekte
 * Chromium med Leivs egne stilark og KaTeX:
 * - En formel tegner ingenting utenfor sin egen boks, heller ikke med kommandoer som flytter innhold.
 * - Godkjenningskortene ligger i et lag over svarene, så ingenting i et svar dekker dem.
 * - Leivs egne menyer i et svar ligger over kortene og svarene etter (prøvd med komponenten i ui-meny-lag.test.ts).
 * - Formler i teksten står på samme grunnlinje som før, og en lang formel brytes i stedet for å klippes.
 * - I et svært langt svar (blokkene i grupper) klippes hver blokk for seg.
 * Formlene settes her rett med KaTeX, forbi filteret i markdown.ts, så det er CSS-en som prøves. Uten Chromium hoppes
 * testene over.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROT = path.join(import.meta.dirname, "..");
const katex = (await import("katex")).default as { renderToString(tex: string, valg?: Record<string, unknown>): string };
const { KATEX_VALG } = await import("../ui/src/markdown.ts");

type Nettleser = import("playwright-core").Browser;
let nettleser: Nettleser | null = null;
let hopp: string | false = false;
try {
  const { chromium } = await import("playwright-core");
  let siste: unknown;
  for (const executablePath of [process.env.LEIV_CHROMIUM, undefined, "/usr/bin/google-chrome"]) {
    if (nettleser) break;
    try {
      nettleser = await chromium.launch({ executablePath });
    } catch (e) {
      siste = e;
    }
  }
  if (!nettleser) throw siste;
} catch (e) {
  hopp = `Kan ikke kjøre nettleseren her: ${String((e as Error)?.message ?? e).split("\n")[0]}`;
}
after(async () => {
  await nettleser?.close().catch(() => {});
});

const STIL = [
  fs.readFileSync(path.join(ROT, "node_modules/katex/dist/katex.min.css"), "utf8").replace(/url\([^)]*\)/g, "none"),
  ...["tokens.css", "grunn.css", "samtale.css", "svar.css"].map((f) => fs.readFileSync(path.join(ROT, "ui/src/stiler", f), "utf8")),
].join("\n");

const sett = (tex: string) => katex.renderToString(tex, { ...KATEX_VALG, displayMode: false });

/** En formel som tegner en flate med tekst et stykke under seg, bredt utover siden. */
const FLYTTET = String.raw`\mathrlap{\smash{\raisebox{-5em}{\colorbox{#fff}{\rule[-2em]{0pt}{3em}\texttt{tekst}\hspace{30em}}}}}`;

function side(svar: string, etter = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STIL}</style></head><body>
<div class="samtale-strom" style="width:900px;height:640px;overflow:auto;padding:20px 40px"><article class="logg-tur">
<div class="markdown svar-markdown">${svar}</div>
${etter}
</article></div></body></html>`;
}

const KORT = `<div class="logg-godkjenninger"><section class="logg-godkjenning" id="kort">
<div class="logg-godkjenning-topp"><span class="logg-godkjenning-tittel">Kjøre en kommando?</span></div>
<code class="logg-godkjenning-kommando"><span class="logg-kommando-linje" id="linje">rm -rf ./mappe-som-skal-bort-og-mer-tekst-til-slutt</span></code>
<div class="logg-godkjenning-knapper"><button type="button" class="knapp primar liten logg-tillat">Tillat</button></div>
</section></div>`;

/** Hva som ligger øverst i ni punkter langs elementet `id`: «eget» når det er elementet selv eller noe inni det. */
async function langs(html: string, id: string): Promise<string[]> {
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    await s.setContent(html);
    return await s.evaluate((id) => {
      const mal = document.getElementById(id)!;
      const r = mal.getBoundingClientRect();
      const ut: string[] = [];
      for (let i = 1; i < 10; i++) {
        const el = document.elementFromPoint(r.left + (r.width * i) / 10, r.top + r.height / 2);
        ut.push(el && mal.contains(el) ? "eget" : `${el?.tagName}.${el?.className}`);
      }
      return ut;
    }, id);
  } finally {
    await s.close();
  }
}

test("en formel som flytter innhold, dekker ikke kommandoen i godkjenningskortet", { skip: hopp, timeout: 30_000 }, async () => {
  const html = side(`<div class="svar-blokk"><p>${sett(FLYTTET)}Jeg ser på filene i mappen.</p></div>`, KORT);
  assert.deepEqual(await langs(html, "linje"), Array(9).fill("eget"));
  assert.deepEqual(await langs(html, "kort"), Array(9).fill("eget"));
});

test("en formel tegner ikke over Leivs egne elementer under svaret (formelen klippes i sin egen boks)", { skip: hopp, timeout: 30_000 }, async () => {
  // Steglinjen er ikke i et eget lag: her er det klippingen av formelen som virker.
  const steg = `<div class="logg-verktoy"><button type="button" class="logg-verktoy-linje" id="steg" style="width:600px">Leste 3 filer</button></div>`;
  const html = side(`<div class="svar-blokk"><p>${sett(FLYTTET)}Tekst.</p></div>`, steg);
  assert.deepEqual(await langs(html, "steg"), Array(9).fill("eget"));
  // Også en formel i en blokk med Leivs egne kort (som ikke klippes som blokk).
  const medKort = side(`<div class="svar-blokk"><p>${sett(FLYTTET)}Se <span class="leiv-fil"></span>.</p></div>`, steg);
  assert.deepEqual(await langs(medKort, "steg"), Array(9).fill("eget"));
  // Og en formel som egen blokk.
  const blokk = katex.renderToString(FLYTTET, { ...KATEX_VALG, displayMode: true });
  assert.deepEqual(await langs(side(`<div class="svar-blokk"><div class="leiv-mat-blokk">${blokk}</div></div>`, steg), "steg"), Array(9).fill("eget"));
});

test("i et svært langt svar klippes hver blokk for seg, også når en annen blokk i gruppen har Leivs egne kort", { skip: hopp, timeout: 30_000 }, async () => {
  const { svarBlokker, MAKS_BLOKKER, BLOKKGRUPPE } = await import("../ui/src/markdown.ts");
  const tekst = Array.from({ length: MAKS_BLOKKER + 1 }, (_, i) => (i === 1 ? "Se [notatet](notat.md)." : `Avsnitt ${i}.`)).join("\n\n");
  const [forste] = svarBlokker(tekst, { filer: true });
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    await s.setContent(side(`<div class="svar-blokk">${forste!.html}</div>`));
    const klipp = await s.evaluate(() =>
      [...document.querySelectorAll(".svar-blokk > .svar-blokk")].map((el) => `${getComputedStyle(el).overflowX}${el.querySelector(".leiv-fil") ? " med kort" : ""}`),
    );
    assert.equal(klipp.length, BLOKKGRUPPE);
    assert.equal(klipp[1], "visible med kort");
    assert.deepEqual(klipp.filter((_, i) => i !== 1), Array(BLOKKGRUPPE - 1).fill("clip"));
  } finally {
    await s.close();
  }
});

test("godkjenningskortene ligger i et lag over svaret, også over innhold med egen z-index", { skip: hopp, timeout: 30_000 }, async () => {
  const over = `<div class="svar-blokk"><p>Se <span class="leiv-fil"><span style="position:absolute;left:0;top:30px;width:900px;height:300px;z-index:999;background:#fff;display:block"></span></span>.</p></div>`;
  assert.deepEqual(await langs(side(over, KORT), "linje"), Array(9).fill("eget"));
});

test("formler i teksten står på samme grunnlinje som før, og en lang formel brytes i stedet for å klippes", { skip: hopp, timeout: 30_000 }, async () => {
  const s = await nettleser!.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    const lang = Array.from({ length: 40 }, (_, i) => `a_{${i}}`).join(" + ");
    await s.setContent(
      side(`<div class="svar-blokk"><p>Energi <span id="kort">${sett("E = mc^2")}</span> og summen <span id="lang">${sett(lang)}</span> til slutt.</p></div>`),
    );
    const mal = await s.evaluate(() => {
      const kort = document.querySelector("#kort .katex") as HTMLElement;
      const glyf = kort.querySelector(".mord") as HTMLElement;
      const med = glyf.getBoundingClientRect().top;
      // Samme formel uten reglene i svar.css: vanlig innebygd KaTeX.
      kort.style.cssText = "display:inline;overflow:visible;contain:none";
      const uten = glyf.getBoundingClientRect().top;
      const lang = document.querySelector("#lang .katex") as HTMLElement;
      return { med, uten, bredde: lang.getBoundingClientRect().width, rull: lang.scrollWidth, synlig: lang.clientWidth, spalte: lang.closest("p")!.getBoundingClientRect().width };
    });
    assert.ok(Math.abs(mal.med - mal.uten) < 0.5, `grunnlinjen flyttet seg: ${mal.med} mot ${mal.uten}`);
    assert.ok(mal.bredde <= mal.spalte + 0.5, "den lange formelen holder seg i spalten");
    assert.ok(mal.rull <= mal.synlig + 1, "ingenting av den lange formelen er klippet bort");
  } finally {
    await s.close();
  }
});
