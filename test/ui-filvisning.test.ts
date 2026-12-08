/**
 * Panelet «Filer» i grensesnittet: modus og bredde etter plassen,
 * faneregler, lagring per samtale, fargetokenene for kode (kontrast i lyst og mørkt tema) og de rene hjelperne til
 * visningene. Alt her er ren TS, uten React og DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const oppsett = await import("../ui/src/filvisning/panel/oppsett.ts");
const hjelpere = await import("../ui/src/filvisning/panel/hjelpere.ts");
const farger = await import("../ui/src/filvisning/farger.ts");

const {
  beregnOppsett, samtalebredde, standardBredde, nyBredde, MIN_BREDDE, STANDARD_MAKS,
  apneFane, aktiverFane, lukkFane, settPosisjon, fanenokkel, TOM_FANETILSTAND, MAKS_FANER,
  lesFaner, lagreFaner, FANER_PREFIKS, MAKS_SAMTALER, lesHoyrepanel, lagreHoyrepanel, lesBredde, lagreBredde,
  lesNotaterApne, lagreNotaterApne, tidTekst, lysbildeAlt,
} = oppsett;

/** Et lager i minnet med samme grensesnitt som localStorage. */
class Minne {
  private m = new Map<string, string>();
  getItem(n: string) {
    return this.m.has(n) ? this.m.get(n)! : null;
  }
  setItem(n: string, v: string) {
    this.m.set(n, String(v));
  }
  removeItem(n: string) {
    this.m.delete(n);
  }
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
}

/* =====================================================================
   Modus og bredde
   ===================================================================== */
test("oppsett: modus og bredde ved 390, 860, 1000, 1280 og 1920 px, med og uten sammenslått sidepanel", () => {
  const ved = (vindu: number, sammenslatt: boolean, onsket?: number) => beregnOppsett({ vindu, samtale: samtalebredde(vindu, sammenslatt), onsket });

  // 390: eget skjermbilde, uansett sidepanel.
  for (const s of [false, true]) {
    const o = ved(390, s);
    assert.equal(o.modus, "skjerm");
    assert.equal(o.bredde, 390);
  }
  // 860: samtalen får ikke 440 + 400 ved siden av Filer, så panelet flyter.
  assert.deepEqual([ved(860, false).modus, ved(860, false).bredde], ["flytende", 552]);
  assert.deepEqual([ved(860, true).modus, ved(860, true).bredde], ["flytende", 640]);
  // 1000: med sidepanelet åpent flyter Filer (krav 13). Sammenslått står det fast med 400 px.
  assert.deepEqual([ved(1000, false).modus, ved(1000, false).bredde], ["flytende", 640]);
  assert.deepEqual([ved(1000, true).modus, ved(1000, true).bredde], ["fast", 400]);
  // 1280: fast kolonne, 40 % av samtalen.
  assert.deepEqual([ved(1280, false).modus, ved(1280, false).bredde], ["fast", 408]);
  assert.deepEqual([ved(1280, true).modus, ved(1280, true).bredde], ["fast", 490]);
  // 1920: høyst 640 px som standard.
  assert.deepEqual([ved(1920, false).modus, ved(1920, false).bredde], ["fast", 640]);
  assert.deepEqual([ved(1920, true).modus, ved(1920, true).bredde], ["fast", 640]);

  // Samtalen beholder alltid minst 440 px ved siden av en fast kolonne.
  for (const vindu of [860, 905, 1000, 1100, 1280, 1440, 1920, 2560]) {
    for (const s of [false, true]) {
      for (const onsket of [undefined, 360, 500, 900, 2000]) {
        const samtale = samtalebredde(vindu, s);
        const o = beregnOppsett({ vindu, samtale, onsket });
        if (o.modus === "fast") {
          assert.ok(samtale - o.bredde >= 440, `${vindu} ${s} ${onsket}: samtalen får ${samtale - o.bredde}`);
          assert.ok(o.bredde >= MIN_BREDDE);
        }
        if (o.modus === "flytende") assert.ok(o.bredde <= Math.min(STANDARD_MAKS, samtale - 48));
      }
    }
  }
});

test("oppsett: standardbredde, valgt bredde og grensene for kanten", () => {
  assert.equal(standardBredde(600), 400);
  assert.equal(standardBredde(1020), 408);
  assert.equal(standardBredde(2000), 640);
  // En valgt bredde på 360 gir fast kolonne der standarden (400) ikke får plass.
  const smal = beregnOppsett({ vindu: 860, samtale: 804, onsket: 360 });
  assert.deepEqual([smal.modus, smal.bredde], ["fast", 360]);
  // En valgt bredde over plassen krympes til samtalen har 440 px.
  const bred = beregnOppsett({ vindu: 1280, samtale: 1020, onsket: 900 });
  assert.deepEqual([bred.modus, bred.bredde, bred.min, bred.maks], ["fast", 580, 360, 580]);
  assert.equal(nyBredde(100, 1020), 360);
  assert.equal(nyBredde(432.4, 1020), 432);
  assert.equal(nyBredde(5000, 1020), 580);
});

/* =====================================================================
   Faner
   ===================================================================== */
const fil = (n: number | string) => ({ rot: "0123456789abcdef", sti: `fil${n}.py` });

test("faner: ny fane til høyre for den aktive, samme fil gjenbruker fanen", () => {
  let t = apneFane(TOM_FANETILSTAND, fil(1), 1);
  t = apneFane(t, fil(2), 2);
  t = aktiverFane(t, fanenokkel(fil(1)), 3);
  t = apneFane(t, fil(3), 4);
  assert.deepEqual(t.faner.map((f) => f.sti), ["fil1.py", "fil3.py", "fil2.py"]);
  assert.equal(t.aktiv, fanenokkel(fil(3)));
  // Samme fil igjen: ingen ny fane, men den blir aktiv.
  const igjen = apneFane(t, fil(2), 5);
  assert.equal(igjen.faner.length, 3);
  assert.equal(igjen.aktiv, fanenokkel(fil(2)));
  // «Alle filer» er "".
  assert.equal(aktiverFane(igjen, "", 6).aktiv, "");
  assert.equal(aktiverFane(igjen, "finnes:ikke", 6), igjen);
});

test("faner: høyst 8, og den som har vært ubrukt lengst lukkes", () => {
  let t = TOM_FANETILSTAND;
  for (let i = 1; i <= MAKS_FANER; i++) t = apneFane(t, fil(i), i);
  assert.equal(t.faner.length, 8);
  // Fil 1 brukes igjen, så fil 2 er den som har vært ubrukt lengst.
  t = aktiverFane(t, fanenokkel(fil(1)), 20);
  t = settPosisjon(t, fanenokkel(fil(2)), { side: 3 });
  t = apneFane(t, fil(9), 21);
  assert.equal(t.faner.length, 8);
  assert.ok(!t.faner.some((f) => f.sti === "fil2.py"), "fil 2 skulle vært lukket");
  assert.ok(t.faner.some((f) => f.sti === "fil1.py"));
  assert.ok(t.faner.some((f) => f.sti === "fil9.py"));
  assert.equal(t.posisjon[fanenokkel(fil(2))], undefined, "posisjonen til en lukket fane glemmes");
  // Den nye fanen lukkes aldri, selv om den har lavest tid.
  const ny = apneFane(t, fil(10), 0);
  assert.ok(ny.faner.some((f) => f.sti === "fil10.py"));
  assert.equal(ny.faner.length, 8);
});

test("faner: lukk viser fanen du så på før, og til slutt «Alle filer»", () => {
  let t = apneFane(TOM_FANETILSTAND, fil(1), 1);
  t = apneFane(t, fil(2), 2);
  t = apneFane(t, fil(3), 3);
  t = aktiverFane(t, fanenokkel(fil(1)), 4);
  t = aktiverFane(t, fanenokkel(fil(3)), 5);
  t = lukkFane(t, fanenokkel(fil(3)));
  assert.equal(t.aktiv, fanenokkel(fil(1)), "fil 1 ble brukt sist");
  // En fane som ikke er aktiv, lukkes uten å bytte.
  t = lukkFane(t, fanenokkel(fil(2)));
  assert.equal(t.aktiv, fanenokkel(fil(1)));
  t = lukkFane(t, fanenokkel(fil(1)));
  assert.equal(t.aktiv, "");
  assert.equal(t.faner.length, 0);
  assert.equal(lukkFane(t, "ukjent"), t);
});

test("faner: posisjonen huskes per fil, og uendret posisjon gir samme tilstand", () => {
  let t = apneFane(TOM_FANETILSTAND, fil(1), 1, { side: 4 });
  const n = fanenokkel(fil(1));
  assert.deepEqual(t.posisjon[n], { side: 4 });
  t = settPosisjon(t, n, { rulling: 120 });
  assert.deepEqual(t.posisjon[n], { side: 4, rulling: 120 });
  assert.equal(settPosisjon(t, n, { side: 4 }), t);
});

/* =====================================================================
   Lagring per samtale
   ===================================================================== */
test("lagring: fanene huskes per samtale, høyst 50 samtaler", () => {
  const lager = new Minne();
  let t = apneFane(TOM_FANETILSTAND, fil(1), 1, { side: 2 });
  t = apneFane(t, fil(2), 2);
  lagreFaner("a", t, lager, 100);
  const lest = lesFaner("a", lager);
  assert.deepEqual(lest.faner.map((f) => f.sti), ["fil1.py", "fil2.py"]);
  assert.equal(lest.aktiv, fanenokkel(fil(2)));
  assert.deepEqual(lest.posisjon[fanenokkel(fil(1))], { side: 2 });
  assert.deepEqual(lesFaner("b", lager), TOM_FANETILSTAND, "en annen samtale har sine egne faner");

  // 51 samtaler: den som ble lagret for lengst siden, fjernes.
  for (let i = 0; i < MAKS_SAMTALER; i++) lagreFaner(`s${i}`, t, lager, 200 + i);
  const nokler = Array.from({ length: lager.length }, (_, i) => lager.key(i)!).filter((k) => k.startsWith(FANER_PREFIKS));
  assert.equal(nokler.length, MAKS_SAMTALER);
  assert.ok(!nokler.includes(`${FANER_PREFIKS}a`), "den eldste (a) skulle vært fjernet");

  // Uten faner og på «Alle filer» lagres ingenting.
  lagreFaner("s0", TOM_FANETILSTAND, lager, 999);
  assert.equal(lager.getItem(`${FANER_PREFIKS}s0`), null);
});

test("lagring: ødelagt eller fremmed innhold gir tomme faner", () => {
  const lager = new Minne();
  lager.setItem(`${FANER_PREFIKS}x`, "{ikke json");
  assert.deepEqual(lesFaner("x", lager), TOM_FANETILSTAND);
  lager.setItem(`${FANER_PREFIKS}y`, JSON.stringify({ faner: [{ rot: 1 }, { rot: "r", sti: "a.py" }], aktiv: "r:finnes-ikke", posisjon: { "r:a.py": { side: "4", zoom: 150 } } }));
  const y = lesFaner("y", lager);
  assert.deepEqual(y.faner, [{ rot: "r", sti: "a.py" }]);
  assert.equal(y.aktiv, "");
  assert.deepEqual(y.posisjon["r:a.py"], { zoom: 150 });
  // Uten lager (privat modus) går det ikke galt.
  assert.deepEqual(lesFaner("z", undefined), TOM_FANETILSTAND);
  lagreFaner("z", y, undefined);
});

test("lagring: høyrepanelet, bredden og notatene huskes på maskinen", () => {
  const lager = new Minne();
  assert.equal(lesHoyrepanel(lager), "lukket");
  // Overgang: leiv-kontekst = "apen" leses én gang som «kontekst».
  lager.setItem("leiv-kontekst", "apen");
  assert.equal(lesHoyrepanel(lager), "kontekst");
  assert.equal(lager.getItem("leiv-hoyrepanel"), "kontekst");
  lagreHoyrepanel("filer", lager);
  assert.equal(lesHoyrepanel(lager), "filer");
  lager.setItem("leiv-hoyrepanel", "noe annet");
  assert.equal(lesHoyrepanel(lager), "kontekst");

  assert.equal(lesBredde(lager), null);
  lagreBredde(512.6, lager);
  assert.equal(lesBredde(lager), 513);
  lagreBredde(null, lager);
  assert.equal(lesBredde(lager), null);
  lager.setItem("leiv-filer-bredde", "12");
  assert.equal(lesBredde(lager), null, "under 360 px gjelder ikke");

  assert.equal(lesNotaterApne(lager), true);
  lagreNotaterApne(false, lager);
  assert.equal(lesNotaterApne(lager), false);
});

/* =====================================================================
   Fargetokenene for kode: minst 4,5:1 mot --flate og --flate-2
   ===================================================================== */
function blokk(css: string, velger: string): Record<string, string> {
  const i = css.indexOf(`${velger} {`);
  assert.ok(i >= 0, `fant ikke ${velger}`);
  const kropp = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  const ut: Record<string, string> = {};
  for (const [, navn, verdi] of kropp.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) ut[navn] = verdi.trim();
  return ut;
}
function luminans(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function kontrast(a: string, b: string): number {
  const [x, y] = [luminans(a), luminans(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const tokens = readFileSync(new URL("../ui/src/stiler/tokens.css", import.meta.url), "utf8");
const filvisningCss = readFileSync(new URL("../ui/src/stiler/filvisning.css", import.meta.url), "utf8");
const KODE = ["--kode-nokkelord", "--kode-streng", "--kode-tall", "--kode-funksjon", "--kode-kommentar", "--kode-type"];

test("kontrast: fargene i koden er minst 4,5:1 mot --flate og --flate-2 i lyst og mørkt tema", () => {
  const lyst = blokk(tokens, ":root");
  const mork = blokk(tokens, ':root[data-tema="mork"]');
  const kodeLys = blokk(filvisningCss, ":root");
  const kodeMork = blokk(filvisningCss, ':root[data-tema="mork"]');
  for (const [tema, flater, kode] of [["lyst", lyst, kodeLys], ["mørkt", mork, kodeMork]] as const) {
    for (const t of KODE) {
      assert.match(kode[t] ?? "", /^#[0-9a-f]{6}$/i, `${t} i ${tema} tema`);
      for (const flate of ["--flate", "--flate-2"]) {
        const k = kontrast(kode[t], flater[flate]);
        assert.ok(k >= 4.5, `${t} mot ${flate} i ${tema} tema: ${k.toFixed(2)}:1`);
      }
    }
  }
  // De fastsatte verdiene for lyst tema.
  assert.deepEqual(
    KODE.map((t) => kodeLys[t]),
    ["#1d4c8f", "#1b6b3a", "#8a5300", "#6b3fa0", "#5f6b7a", "#0f5f6e"],
  );
  assert.deepEqual(
    KODE.map((t) => kodeMork[t]),
    ["#8db4f5", "#7fd19b", "#e6b35c", "#c9a7f5", "#8b97a8", "#7fd3e0"],
  );
});

test("kontrast: mørkt tema fra systemet har de samme tokenene, og svar.css er enig", () => {
  const mork = blokk(filvisningCss, ':root[data-tema="mork"]');
  const media = blokk(filvisningCss.slice(filvisningCss.indexOf("@media (prefers-color-scheme: dark)")), ':root:not([data-tema="lys"])');
  assert.deepEqual(media, mork);
  assert.equal(blokk(filvisningCss, ":root")["--fv-lerret"], "var(--flate-2)");
  assert.equal(mork["--fv-lerret"], "var(--bg)");
  // Svarene (svar.css) bruker de samme kodefargene. Finnes filen, skal verdiene være like.
  let svar = "";
  try {
    svar = readFileSync(new URL("../ui/src/stiler/svar.css", import.meta.url), "utf8");
  } catch {
    return;
  }
  if (!svar.includes("--kode-nokkelord")) return;
  for (const velger of [":root", ':root[data-tema="mork"]']) {
    const a = blokk(filvisningCss, velger);
    const b = blokk(svar, velger);
    for (const t of KODE) assert.equal(b[t], a[t], `${t} (${velger}) i svar.css`);
  }
});

/* =====================================================================
   Tekster som regnes ut
   ===================================================================== */
test("tekster: tiden i «Alle filer» og alt-teksten til lysbilder", () => {
  const naa = new Date(2026, 10, 30, 15, 0);
  assert.equal(tidTekst(new Date(2026, 10, 30, 14, 32).toISOString(), naa), "14:32");
  assert.equal(tidTekst(new Date(2026, 10, 30, 0, 5).toISOString(), naa), "00:05");
  assert.equal(tidTekst(new Date(2026, 10, 29, 23, 59).toISOString(), naa), "i går");
  assert.equal(tidTekst(new Date(2026, 10, 28, 9, 0).toISOString(), naa), "28. nov.");
  assert.equal(tidTekst(new Date(2026, 2, 3, 9, 0).toISOString(), naa), "3. mars");
  assert.equal(tidTekst(new Date(2025, 10, 28, 9, 0).toISOString(), naa), "28.11.2025");
  assert.equal(tidTekst("ikke en dato", naa), "");

  assert.equal(lysbildeAlt(4, 12, "Fordelingen ved T = 10"), "Lysbilde 4 av 12: Fordelingen ved T = 10");
  assert.equal(lysbildeAlt(4, 12, "  "), "Lysbilde 4 av 12");
  assert.equal(lysbildeAlt(1, 1), "Lysbilde 1 av 1");
});

test("tekster: metalinjen i verktøylinjen og «Viser 1 000 av 25 400 rader»", () => {
  const { metalinjePanel, viserTekst, forStorTekst } = hjelpere;
  assert.equal(metalinjePanel({ sti: "Brownsk bevegelse/brownsk.pptx", storrelse: 1.4 * 1024 * 1024 }, "12 lysbilder"), "Brownsk bevegelse · 12 lysbilder · 1,4 MB");
  assert.equal(metalinjePanel({ sti: "lag_figurer.py", storrelse: 3 * 1024 }, "48 linjer"), "48 linjer · 3 kB");
  assert.equal(metalinjePanel({ sti: "figurer/fig.png", storrelse: 410 * 1024 }, "1600 × 1000"), "figurer · 1600 × 1000 · 410 kB");
  assert.equal(metalinjePanel({ sti: "a.bin", storrelse: 10 }), "10 B");
  assert.equal(viserTekst(1000, 25400), "Viser 1 000 av 25 400 rader");
  assert.equal(viserTekst(10, 10), "");
  assert.equal(forStorTekst(230 * 1024 * 1024), "For stor til å vises her (230 MB)");
});

/* =====================================================================
   Hjelperne til visningene
   ===================================================================== */
test("visninger: grensene for store filer", () => {
  const { forStor } = hjelpere;
  const MB = 1024 * 1024;
  assert.equal(forStor({ visning: "bilde", storrelse: 29 * MB, bredde: 2000, hoyde: 1000 }), false);
  assert.equal(forStor({ visning: "bilde", storrelse: 31 * MB }), true);
  assert.equal(forStor({ visning: "bilde", storrelse: MB, bredde: 20000, hoyde: 6000 }), true);
  assert.equal(forStor({ visning: "pdf", storrelse: 150 * MB }), false);
  assert.equal(forStor({ visning: "pdf", storrelse: 201 * MB }), true);
  assert.equal(forStor({ visning: "pptx", storrelse: 101 * MB }), true);
  assert.equal(forStor({ visning: "xlsx", storrelse: 26 * MB }), true);
  assert.equal(forStor({ visning: "kode", storrelse: 500 * MB }), false, "tekst hentes delvis i stedet");
});

test("visninger: linjer og endrede linjer i kode", () => {
  const { somLinjer, endredeLinjer } = hjelpere;
  assert.deepEqual(somLinjer("a\nb\n"), ["a", "b"]);
  assert.deepEqual(somLinjer("a\r\nb"), ["a", "b"]);
  assert.deepEqual(somLinjer(""), [""]);
  const gammel = ["import numpy", "", "def f():", "    return 1", "print(f())"];
  const ny = ["import numpy", "", "def f():", "    x = 2", "    return x", "print(f())"];
  assert.deepEqual([...endredeLinjer(gammel, ny)], [3, 4]);
  assert.deepEqual([...endredeLinjer(gammel, gammel)], []);
  assert.deepEqual([...endredeLinjer([], Array.from({ length: 500 }, (_, i) => `${i}`))], [], "for mye endret: ingen markering");
});

test("visninger: tall og sortering i CSV", () => {
  const { somTall, sorterRader } = hjelpere;
  assert.equal(somTall("1 234,5"), 1234.5);
  assert.equal(somTall("-0.0153"), -0.0153);
  assert.equal(somTall("−3,2"), -3.2);
  assert.equal(somTall("12 %"), 12);
  assert.equal(somTall("1e-3"), 0.001);
  assert.equal(somTall("bane 1"), null);
  assert.equal(somTall(""), null);
  const rader = [["b", "10"], ["a", "9,5"], ["c", ""], ["d", "-1"]];
  assert.deepEqual(sorterRader(rader, 1, false).map((r) => r[0]), ["d", "a", "b", "c"]);
  assert.deepEqual(sorterRader(rader, 1, true).map((r) => r[0]), ["b", "a", "d", "c"], "tomme celler står sist");
  assert.deepEqual(sorterRader([["Ørn"], ["Åre"], ["Zebra"], ["Æble"]], 0, false).map((r) => r[0]), ["Zebra", "Æble", "Ørn", "Åre"]);
});

test("visninger: celler i Excel (norsk tallformat, formel uten verdi)", () => {
  const { celletekst } = hjelpere;
  const mellomrom = /[\s  ]/g;
  assert.deepEqual({ ...celletekst({ t: "n", v: 1234.5 }), tekst: celletekst({ t: "n", v: 1234.5 })!.tekst.replace(mellomrom, " ") }, { tekst: "1 234,5", tall: true });
  assert.equal(celletekst({ t: "n", v: -0.0153, z: "General" })!.tekst.replace("−", "-"), "-0,0153");
  assert.deepEqual(celletekst({ t: "n", v: 0.5, z: "0.0%", w: "50.0%" }), { tekst: "50.0%", tall: true });
  assert.deepEqual(celletekst({ t: "s", v: "bane 1", w: "bane 1" }), { tekst: "bane 1" });
  assert.deepEqual(celletekst({ f: "AVERAGE(B2:B9)" }), { tekst: "=AVERAGE(B2:B9)", formel: true });
  assert.deepEqual(celletekst({ t: "z", f: "SUM(A1:A2)" }), { tekst: "=SUM(A1:A2)", formel: true });
  assert.equal(celletekst(undefined), undefined);
  assert.deepEqual(celletekst({ t: "b", v: true }), { tekst: "SANN" });
});

test("visninger: stripen i lysbildekortet og trygge lenker i Word", () => {
  const { stripe, MAKS_MINIATYRER, tryggLenke } = hjelpere;
  assert.equal(MAKS_MINIATYRER, 7);
  assert.deepEqual(stripe(12), { vist: [1, 2, 3, 4, 5, 6, 7], flere: 5 });
  assert.deepEqual(stripe(3), { vist: [1, 2, 3], flere: 0 });
  assert.deepEqual(stripe(0), { vist: [], flere: 0 });
  for (const ok of ["https://lovdata.no", "http://example.com", "mailto:a@b.no", "#avsnitt"]) assert.equal(tryggLenke(ok), true, ok);
  for (const nei of ["javascript:alert(1)", " JavaScript:x", "file:///etc/passwd", "data:text/html,x", "../annen.docx", "vbscript:x"]) assert.equal(tryggLenke(nei), false, nei);
});

test("farger: språknavn og linjer fra highlight.js med spenn over flere linjer", () => {
  const { sprakNavn, delILinjer, escapeHtml, SPRAK } = farger;
  assert.equal(SPRAK.length, 15);
  assert.equal(sprakNavn("py"), "python");
  assert.equal(sprakNavn("TSX"), "typescript");
  assert.equal(sprakNavn("tex"), "latex");
  assert.equal(sprakNavn("toml"), "ini");
  assert.equal(sprakNavn("html"), "xml");
  assert.equal(sprakNavn("powershell"), undefined);
  assert.equal(sprakNavn(undefined), undefined);
  const html = '<span class="hljs-keyword">def</span> f():\n    <span class="hljs-string">"""a\nb"""</span>\n';
  assert.deepEqual(delILinjer(html), [
    '<span class="hljs-keyword">def</span> f():',
    '    <span class="hljs-string">"""a</span>',
    '<span class="hljs-string">b"""</span>',
    "",
  ]);
  assert.equal(escapeHtml(`<script>"&'`), "&lt;script&gt;&quot;&amp;&#39;");
});

test("lat lasting: panelet, Nedlastingsmelding og bibliotekene havner ikke i hovedbunten", () => {
  const samtale = readFileSync(new URL("../ui/src/sider/Samtale.tsx", import.meta.url), "utf8");
  assert.match(samtale, /lazy\(\(\) => import\("\.\.\/filvisning\/panel\/FilerPanel"\)\)/);
  assert.doesNotMatch(samtale, /^import (?!type)[^;]*filvisning\/panel\/FilerPanel/m, "FilerPanel importeres bare som type");
  const handlinger = readFileSync(new URL("../ui/src/filvisning/handlinger.ts", import.meta.url), "utf8");
  assert.match(handlinger, /lazy\(\(\) => import\("\.\/panel\/Nedlastingsmelding"\)\)/);
  const fargerKilde = readFileSync(new URL("../ui/src/filvisning/farger.ts", import.meta.url), "utf8");
  assert.doesNotMatch(fargerKilde, /^import [^;]*highlight\.js/m, "highlight.js lastes med import()");
  const aiden = readFileSync(new URL("../ui/src/filvisning/panel/aiden.ts", import.meta.url), "utf8");
  assert.match(aiden, /pdfjs: false/, "pdf.js hentes aldri i grensesnittet");
  assert.match(aiden, /externalMedia: "block"/);
  const docx = readFileSync(new URL("../ui/src/filvisning/panel/visninger/Docx.tsx", import.meta.url), "utf8");
  for (const valg of ["renderAltChunks: false", "experimental: false", "ignoreLastRenderedPageBreak: true", "useBase64URL: true", "inWrapper: true"]) assert.ok(docx.includes(valg), valg);
  const xlsx = readFileSync(new URL("../ui/src/filvisning/panel/visninger/Xlsx.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(xlsx, /sheet_to_html/);
});

/* ---------- Zip-grenser før docx-preview og SheetJS (zipgrense.ts) ---------- */

/** En zip med deflate-deler. `oppgitt` overstyrer størrelsen i zip-katalogen (en fil som lyver om størrelsen). */
async function lagZipFil(deler: { navn: string; data: Buffer; oppgitt?: number; lagret?: boolean }[]): Promise<Buffer> {
  const zlib = await import("node:zlib");
  const lokale: Buffer[] = [];
  const katalog: Buffer[] = [];
  let pos = 0;
  for (const d of deler) {
    const komprimert = d.lagret ? d.data : zlib.deflateRawSync(d.data);
    const navn = Buffer.from(d.navn);
    const storrelse = d.oppgitt ?? d.data.length;
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(d.lagret ? 0 : 8, 8);
    lokal.writeUInt32LE(komprimert.length, 18);
    lokal.writeUInt32LE(storrelse, 22);
    lokal.writeUInt16LE(navn.length, 26);
    const k = Buffer.alloc(46);
    k.writeUInt32LE(0x02014b50, 0);
    k.writeUInt16LE(d.lagret ? 0 : 8, 10);
    k.writeUInt32LE(komprimert.length, 20);
    k.writeUInt32LE(storrelse, 24);
    k.writeUInt16LE(navn.length, 28);
    k.writeUInt32LE(pos, 42);
    lokale.push(lokal, navn, komprimert);
    katalog.push(k, navn);
    pos += 30 + navn.length + komprimert.length;
  }
  const kat = Buffer.concat(katalog);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(deler.length, 8);
  slutt.writeUInt16LE(deler.length, 10);
  slutt.writeUInt32LE(kat.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, kat, slutt]);
}

test("zip-grenser: vanlige Office-filer går gjennom, zip-bomber og ødelagte filer stoppes", async () => {
  const { sjekkZip, erZip, Zipfeil, ZIP_GRENSER } = await import("../ui/src/filvisning/panel/zipgrense.ts");
  const fikstur = (navn: string) => readFileSync(new URL(`./fixtures/filvisning/${navn}`, import.meta.url));
  for (const navn of ["rapport.docx", "baner.xlsx", "brownsk_bevegelse.pptx", "ond.docx"]) {
    assert.ok(erZip(fikstur(navn)), navn);
    await sjekkZip(fikstur(navn));
  }
  assert.equal(erZip(Buffer.from("%PDF-1.7")), false);
  await assert.rejects(sjekkZip(Buffer.from("ikke en zip")), Zipfeil);

  // Én del som pakkes ut til mer enn 50 MB (komprimert er den bare noen titalls kB).
  const bombe = await lagZipFil([{ navn: "word/document.xml", data: Buffer.alloc(ZIP_GRENSER.perDel + 1024 * 1024, 32) }]);
  assert.ok(bombe.length < 200_000);
  await assert.rejects(sjekkZip(bombe), /for stor/);
  // Det samme når zip-katalogen oppgir en liten størrelse: delen pakkes faktisk ut og telles.
  const loyer = await lagZipFil([{ navn: "word/document.xml", data: Buffer.alloc(ZIP_GRENSER.perDel + 1024 * 1024, 32), oppgitt: 100 }]);
  await assert.rejects(sjekkZip(loyer), /for stor/);
  // Mange deler som hver er under grensen, men til sammen over.
  const mange = await lagZipFil(Array.from({ length: 5 }, (_, i) => ({ navn: `d${i}.xml`, data: Buffer.alloc(45 * 1024 * 1024, 32) })));
  await assert.rejects(sjekkZip(mange), /for stor/);
  // For mange deler.
  await assert.rejects(sjekkZip(await lagZipFil(Array.from({ length: 30 }, (_, i) => ({ navn: `${i}`, data: Buffer.from("x"), lagret: true }))), { perDel: 1e6, samlet: 1e6, antall: 20 }), /for mange/);
  // Katalogen peker utenfor filen.
  const kort = Buffer.from(bombe);
  kort.writeUInt32LE(0xfffff, kort.length - 6);
  await assert.rejects(sjekkZip(kort), /ødelagt/);
});

/* =====================================================================
   R5: alt-tekst for bildene i lesevisningen for Word (docxalt.ts)
   ===================================================================== */
const xmldom = await import("@xmldom/xmldom").catch(() => null);

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const tegning = (id: string, docPr: string, ramme = "inline") =>
  `<w:p><w:r><w:drawing><wp:${ramme}><wp:extent cx="1" cy="1"/>${docPr}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
  `<pic:pic><pic:nvPicPr><pic:cNvPr id="9" name="x" descr="feil kilde"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill><pic:spPr/></pic:pic>` +
  `</a:graphicData></a:graphic></wp:${ramme}></w:drawing></w:r></w:p>`;
const pynt =
  '<wp:docPr id="3" name="Strek" descr="Blå strek"><a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst></wp:docPr>';
// Et bilde i en tekstboks (som docx-preview ikke viser): figuren rundt har sin egen beskrivelse.
const tekstboks =
  `<w:p><w:r><w:drawing><wp:anchor><wp:docPr id="7" name="Boks" descr="Tekstboksen"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
  `<wps:wsp><wps:txbx><w:txbxContent>${tegning("rId5", '<wp:docPr id="8" name="Inni" descr="Bildet i boksen"/>')}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const dokumentXml = (innhold: string) => new xmldom!.DOMParser().parseFromString(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${innhold}</w:body></w:document>`, "application/xml");

test("beskrivelsen fra wp:docPr (ikke pic:cNvPr), og tom for pynt og bilder uten beskrivelse", { skip: !xmldom && "@xmldom/xmldom finnes ikke" }, async () => {
  const { beskrivelser } = await import("../ui/src/filvisning/panel/docxalt.ts");
  const xml = dokumentXml(
    tegning("rId1", '<wp:docPr id="1" name="Bilde 1" descr="Graf over\n  temperaturen"/>') +
      tegning("rId2", '<wp:docPr id="2" name="Bilde 2"/>') +
      tegning("rId3", pynt) +
      tegning("rId1", '<wp:docPr id="4" name="Bilde 4" descr="Samme graf, mindre"/>', "anchor") +
      tekstboks,
  );
  assert.deepEqual(Object.fromEntries(beskrivelser(xml as never)), {
    rId1: ["Graf over temperaturen", "Samme graf, mindre"],
    rId2: [""],
    rId3: [""],
    rId5: ["Bildet i boksen"],
  });
});

test("bildene i treet får klasse og alt-tekst per del, i rekkefølge, og usikre koblinger gir tom alt", { skip: !xmldom && "@xmldom/xmldom finnes ikke" }, async () => {
  const { merkBilder, settAltTekst, ALTKLASSE } = await import("../ui/src/filvisning/panel/docxalt.ts");
  const bilde = (src: string) => ({ type: "image", src, children: [] as unknown[] });
  const tegn = (...b: unknown[]) => ({ type: "drawing", children: b });
  const avsnitt = (...b: unknown[]) => ({ type: "paragraph", children: [{ type: "run", children: b }] });
  // Dokumentet: rId1 to ganger (rekkefølgen gjelder), rId2 uten beskrivelse. rId5 står i en tekstboks i XML-en, men
  // docx-preview viser den ikke: da stemmer ikke antallet for rId6, som brukes én gang i treet og to ganger i XML-en.
  const b1 = bilde("rId1"), b2 = bilde("rId2"), b3 = bilde("rId1"), b4 = bilde("rId6");
  const dokument = {
    parts: [
      {
        _xmlDocument: dokumentXml(
          tegning("rId1", '<wp:docPr id="1" descr="Første"/>') + tegning("rId2", '<wp:docPr id="2"/>') + tegning("rId1", '<wp:docPr id="3" descr="Andre"/>') +
            tegning("rId6", '<wp:docPr id="5" descr="Ett"/>') + tegning("rId6", '<wp:docPr id="6" descr="To"/>'),
        ),
        body: { type: "document", children: [avsnitt(tegn(b1)), avsnitt(tegn(b2)), { type: "table", children: [{ type: "row", children: [avsnitt(tegn(b3))] }] }, avsnitt(tegn(b4))] },
      },
      // Topptekst: egen del med egne relasjoner (rId1 betyr noe annet her).
      { _xmlDocument: dokumentXml(tegning("rId1", '<wp:docPr id="1" descr="Logo"/>')), rootElement: { type: "header", children: [avsnitt(tegn(bilde("rId1")))] } },
      // Uten XML (keepOrigin manglet): tom alt.
      { notes: [{ type: "footnote", children: [avsnitt(tegn(bilde("rId9")))] }] },
      { styles: [] },
    ],
  };
  const alt = merkBilder(dokument);
  assert.deepEqual(alt, ["Første", "", "Andre", "", "Logo", ""]);
  assert.equal(b1.className, `${ALTKLASSE}0`);
  assert.equal(b4.className, `${ALTKLASSE}3`);
  assert.deepEqual(merkBilder(null), []);
  assert.deepEqual(merkBilder({ parts: "nei" }), []);
  // Samme beskrivelse alle steder: brukes selv om antallet ikke stemmer.
  const lik = { parts: [{ _xmlDocument: dokumentXml(tegning("rId1", '<wp:docPr id="1" descr="Kart"/>') + tegning("rId1", '<wp:docPr id="2" descr="Kart"/>')), body: { children: [bilde("rId1")] } }] };
  assert.deepEqual(merkBilder(lik), ["Kart"]);

  // Etter tegningen: alt fra klassen, ellers alt="", og klassen fjernes.
  class Img {
    attr = new Map<string, string>();
    klasser: string[];
    constructor(klasser: string[]) {
      this.klasser = klasser;
    }
    get classList() {
      const k = this.klasser;
      return Object.assign([...k], { remove: (n: string) => k.splice(k.indexOf(n), 1), get length() { return k.length; } });
    }
    setAttribute(n: string, v: string) {
      this.attr.set(n, v);
    }
    removeAttribute(n: string) {
      this.attr.delete(n);
    }
  }
  const bilder = [new Img([`${ALTKLASSE}0`]), new Img(["egen", `${ALTKLASSE}4`]), new Img([]), new Img([`${ALTKLASSE}99`])];
  settAltTekst({ querySelectorAll: () => bilder } as never, alt);
  assert.deepEqual(bilder.map((b) => b.attr.get("alt")), ["Første", "Logo", "", ""]);
  assert.deepEqual(bilder.map((b) => b.klasser), [[], ["egen"], [], []]);
});

test("Docx.tsx tegner med keepOrigin, merker bildene før tegningen og setter alt etterpå", () => {
  const kilde = readFileSync(new URL("../ui/src/filvisning/panel/visninger/Docx.tsx", import.meta.url), "utf8");
  assert.match(kilde, /parseAsync\(bytes\.verdi, \{ \.\.\.DOCX_VALG, keepOrigin: true \}/);
  assert.ok(kilde.indexOf("merkBilder(dokument)") < kilde.indexOf("renderDocument(dokument, DOCX_VALG)"));
  assert.ok(kilde.indexOf("settAltTekst(ny, alt)") < kilde.indexOf("rensLenker(ny)"));
  assert.doesNotMatch(kilde, /renderAsync\(/, "renderAsync tar ikke vare på XML-en");
});

/* =====================================================================
   R4: lukkeknappen står ved siden av fanen, ikke inni den
   ===================================================================== */
test("× ligger i rammen (role=presentation) ved siden av role=tab, skjult for skjermlesere og uten tabulatorstopp", () => {
  const kilde = readFileSync(new URL("../ui/src/filvisning/panel/Faner.tsx", import.meta.url), "utf8");
  const filfane = kilde.slice(kilde.indexOf("{faner.map((f) => {"), kilde.indexOf("</div>\n      <div className=\"fv-faner-hoyre\">"));
  assert.ok(filfane.length > 500);
  const ramme = filfane.indexOf('role="presentation"');
  const fane = filfane.indexOf('role="tab"');
  const knapp = filfane.indexOf('className="fv-fane-lukk"');
  assert.ok(ramme > 0 && ramme < fane && fane < knapp, "rammen, så fanen, så ×");
  // Fanen er lukket før ×.
  const faneSlutt = filfane.indexOf("</div>", fane);
  assert.ok(faneSlutt > 0 && faneSlutt < knapp, "× står ikke inni role=tab");
  const knappen = filfane.slice(knapp, filfane.indexOf("</button>", knapp));
  assert.match(knappen, /tabIndex=\{-1\}/);
  assert.match(knappen, /aria-hidden="true"/);
  assert.doesNotMatch(knappen, /aria-label/);
  // Delete lukker fanen for tastatur og skjermleser.
  assert.match(filfane.slice(fane, faneSlutt), /aria-keyshortcuts="Delete"/);
  // Utseendet følger rammen.
  const css = readFileSync(new URL("../ui/src/stiler/filvisning.css", import.meta.url), "utf8");
  assert.match(css, /\.fv-faneramme:has\(> \.fv-fane:focus-visible\) \{ outline: 2px solid var\(--fokus\)/);
  assert.match(css, /\.fv-faneramme\.aktiv \{[^}]*box-shadow: inset 0 -2px 0 var\(--primar\)/);
});

test("tekstene når en fil ikke kan vises, også hardlenker", () => {
  const { filfeiltekst } = hjelpere;
  assert.equal(filfeiltekst("hardlenke"), "Filen har flere navn på disken (hardlenke), så Leiv viser den ikke");
  assert.equal(filfeiltekst("finnes-ikke"), "Finner ikke filen");
  assert.equal(filfeiltekst("ikke-fil"), "Finner ikke filen");
  assert.equal(filfeiltekst("sperret"), "Kan ikke vise denne filen");
  assert.equal(filfeiltekst("utenfor"), "Ligger utenfor arbeidsmappen");
  assert.equal(filfeiltekst("ugyldig"), "Kunne ikke vise filen");
  assert.equal(filfeiltekst(undefined), "Kunne ikke vise filen");
});
