/**
 * Vasking og bygging av figurer: alt `vaskSpes` avviser og fjerner,
 * at nøkler som «__proto__» ikke endrer prototyper, `enkelFigur` for hver type, og temaet mot tokens.css med kontrast.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { vaskSpes, enkelFigur, Figurfeil, FIGURTEKST, kontrollerParametre, menytekst, tallTekst, feltIBruk } = await import("../src/figur/spes.ts");
const { FLATER, FARGER, leivConfig, NB_TALL } = await import("../src/figur/tema.ts");

const BNP = { data: { values: [{ år: "2019", verdi: 2933 }] }, mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" } } };
const kaster = (spes: unknown, melding: RegExp | string) =>
  assert.throws(
    () => vaskSpes(spes),
    (e: unknown) => e instanceof Figurfeil && (typeof melding === "string" ? e.message === melding : melding.test(e.message)),
    JSON.stringify(spes).slice(0, 120),
  );

test("vaskSpes avviser adresser, lenker og bilder hvor som helst", () => {
  kaster({ ...BNP, data: { url: "https://example.com/d.csv" } }, FIGURTEKST.f6("data.url"));
  kaster({ ...BNP, encoding: { ...BNP.encoding, url: { field: "bilde" } } }, FIGURTEKST.f6("encoding.url"));
  kaster({ ...BNP, transform: [{ lookup: "år", from: { data: { url: "x.csv" }, key: "år" } }] }, /henter ikke data fra adresser \(transform\[0\]\.from\.data\.url\)/);
  kaster({ ...BNP, encoding: { ...BNP.encoding, href: { value: "https://example.com" } } }, FIGURTEKST.f7("encoding.href"));
  kaster({ ...BNP, mark: { type: "bar", href: "x" } }, /Lenker \(href\)/);
  kaster({ ...BNP, mark: "image" }, FIGURTEKST.f8("mark"));
  kaster({ layer: [{ ...BNP, mark: { type: "image" } }] }, FIGURTEKST.f8("layer[0].mark"));
});

test("vaskSpes avviser bind.element, andre input og rå Vega", () => {
  kaster({ ...BNP, params: [{ name: "p", value: 1, bind: { input: "range", element: "#skrivefelt" } }] }, /bind\.element er ikke lov/);
  kaster({ ...BNP, params: [{ name: "p", value: "", bind: { input: "text" } }] }, /bind\.element er ikke lov/);
  for (const input of ["select", "radio", "range", "checkbox"]) vaskSpes({ ...BNP, params: [{ name: "p", value: 1, bind: { input, options: [1] } }] });
  vaskSpes({ ...BNP, params: [{ name: "p", select: "point", bind: "legend" }] });
  for (const felt of ["marks", "signals", "scales"]) kaster({ ...BNP, [felt]: [] }, FIGURTEKST.f13(felt));
});

test("vaskSpes avviser tekst som begynner med en adresse eller et skript, uansett store bokstaver", () => {
  for (const tekst of ["javascript:alert(1)", "JavaScript:alert(1)", "  vbscript:x", "data:text/html,x", "http://x", "HTTPS://x", "file:///etc/passwd", "//vert/sti"]) {
    kaster({ ...BNP, title: tekst }, FIGURTEKST.f10("title"));
  }
  // $schema settes av Leiv, og verdier i dataene er bare tekst (url, href og image er avvist).
  const v = vaskSpes({ ...BNP, $schema: "https://example.com/annet.json", data: { values: [{ lenke: "https://example.com", år: "2019", verdi: 1 }] } });
  assert.equal(v.spes.$schema, "https://vega.github.io/schema/vega-lite/v6.json");
  assert.equal((v.spes.data as { values: { lenke: string }[] }).values[0]!.lenke, "https://example.com");
  vaskSpes({ ...BNP, datasets: { a: [{ x: "javascript:x" }] } });
});

test("vaskSpes har grenser for rader, sekvenser, størrelse, nesting, mål og ruter", () => {
  const rader = Array.from({ length: 50_001 }, (_, i) => ({ i }));
  kaster({ ...BNP, data: { values: rader } }, FIGURTEKST.f11(50_001));
  kaster({ ...BNP, data: { values: rader.slice(0, 25_001) }, datasets: { b: rader.slice(0, 25_000) } }, /For mange rader/);
  vaskSpes({ ...BNP, data: { values: rader.slice(0, 50_000) } });
  kaster({ ...BNP, data: { sequence: { start: 0, stop: 1e9 } } }, /For mange rader \(1 000 000 000\)/);
  kaster({ ...BNP, data: { sequence: { start: 0, stop: 10, step: 0 } } }, /For mange rader/);
  kaster({ ...BNP, description: "x".repeat(5 * 1024 * 1024 + 1) }, FIGURTEKST.f12Storrelse);
  let dyp: Record<string, unknown> = {};
  const topp = dyp;
  for (let i = 0; i < 65; i++) dyp = (dyp.a = {}) as Record<string, unknown>;
  kaster({ ...BNP, usermeta: topp }, FIGURTEKST.f12Nesting);
  kaster({ ...BNP, width: 4_001 }, FIGURTEKST.f12Maal);
  kaster({ ...BNP, layer: [{ ...BNP, height: 4_001 }] }, FIGURTEKST.f12Maal);
  vaskSpes({ ...BNP, width: 4_000, height: 4_000 });
  kaster({ hconcat: Array.from({ length: 101 }, () => BNP) }, FIGURTEKST.f12Ruter);
  kaster({ repeat: { row: Array(11).fill("a"), column: Array(10).fill("b") }, spec: BNP }, FIGURTEKST.f12Ruter);
  const fasett = { data: { values: Array.from({ length: 101 }, (_, i) => ({ g: i, v: i })) }, facet: { field: "g" }, spec: { mark: "bar" } };
  kaster(fasett, FIGURTEKST.f12Ruter);
});

test("vaskSpes fjerner usermeta, config og autosize none med containerbredde, og varsler om config og to y-akser", () => {
  const v = vaskSpes({ ...BNP, usermeta: { embedOptions: { actions: true } }, config: { background: "red" }, width: "container", autosize: { type: "none" }, layer: [{ usermeta: 1, mark: "line" }] });
  assert.equal(v.spes.usermeta, undefined);
  assert.equal(v.spes.config, undefined);
  assert.equal(v.spes.autosize, undefined);
  assert.equal((v.spes.layer as Record<string, unknown>[])[0]!.usermeta, undefined);
  assert.deepEqual(v.advarsler, [FIGURTEKST.v2]);
  assert.deepEqual(vaskSpes({ ...BNP, resolve: { scale: { y: "independent" } } }).advarsler, [FIGURTEKST.v3]);
  // En ny kopi: inndata endres ikke.
  const inn = { ...BNP, config: {} };
  vaskSpes(inn);
  assert.ok("config" in inn);
});

test("__proto__ og constructor i data eller spesifikasjon endrer ingen prototyper", () => {
  const ondsinnet = JSON.parse(
    '{"mark":"bar","__proto__":{"forurenset":1},"encoding":{"constructor":{"prototype":{"forurenset":2}}},"data":{"values":[{"__proto__":{"forurenset":3},"constructor":"x","v":1}]}}',
  );
  const v = vaskSpes(ondsinnet);
  assert.equal(({} as Record<string, unknown>).forurenset, undefined);
  assert.equal(Object.getPrototypeOf(v.spes), Object.prototype);
  assert.equal((v.spes as Record<string, unknown>).forurenset, undefined);
  const rad = (v.spes.data as { values: Record<string, unknown>[] }).values[0]!;
  assert.equal(Object.getPrototypeOf(rad), Object.prototype, "raden har vanlig prototype");
  assert.ok(Object.hasOwn(rad, "__proto__"), "kolonnen «__proto__» er en vanlig egenskap");
  assert.equal(rad.constructor, "x");
  // Menyverdiene kontrolleres mot spesifikasjonen, og «__proto__» som parameter gir ingen endring.
  const m = kontrollerParametre({ params: [{ name: "__proto__", bind: { input: "select", options: ["a"] } }] }, JSON.parse('{"__proto__":"a"}'));
  assert.equal(m.get("__proto__"), "a");
  assert.equal(({} as Record<string, unknown>).a, undefined);
});

const tabell = {
  kilde: "data/bnp.csv",
  kolonner: [
    { navn: "år", type: "arstall" as const, antall: 4, tomme: 0 },
    { navn: "mål", type: "tekst" as const, antall: 4, tomme: 0, unike: 2 },
    { navn: "verdi", type: "tall" as const, antall: 4, tomme: 0 },
  ],
  rader: [
    { år: "2019", mål: "Nivå", verdi: 2933 },
    { år: "2020", mål: "Nivå", verdi: 2846 },
    { år: "2019", mål: "Vekst", verdi: 2.3 },
    { år: "2020", mål: "Vekst", verdi: -3 },
  ],
  desimaler: { verdi: 1 },
};

test("enkelFigur: hver type gir gyldig Vega-Lite, årstall som ordinal, meny og sammendrag (4.4)", () => {
  const linje = enkelFigur({ type: "linje", x: "år", y: "verdi", meny: "mål" }, tabell);
  assert.equal(linje.linje, "Linje med 4 punkter: x = år (2019–2020), y = verdi (-3,0–2 933,0), meny for mål (2 valg).");
  const lag = linje.spes.layer as Record<string, unknown>[];
  const x = (linje.spes.encoding as { x: { type: string } }).x;
  assert.equal(x.type, "ordinal");
  assert.deepEqual((linje.spes.params as { bind: unknown }[])[0]!.bind, { input: "select", options: ["Nivå", "Vekst"], name: "Mål: " });
  assert.ok(lag.length === 2);
  assert.deepEqual(vaskSpes(linje.spes).advarsler, []);
  // Stolper med flere rader per x: snitt og advarselen v5.
  const stolpe = enkelFigur({ type: "stolpe", x: "år", y: "verdi" }, tabell);
  assert.deepEqual(stolpe.advarsler, [FIGURTEKST.v5(2)]);
  assert.deepEqual((stolpe.spes.transform as unknown[])[0], { aggregate: [{ op: "mean", field: "verdi", as: "verdi" }], groupby: ["år"] });
  const sum = enkelFigur({ type: "liggende_stolpe", x: "mål", y: "verdi", sammendrag: "sum" }, tabell);
  assert.deepEqual(sum.advarsler, []);
  assert.equal((sum.spes.encoding as { y: { sort: string } }).y.sort, "-x");
  const antall = enkelFigur({ type: "stolpe", x: "mål", sammendrag: "antall" }, tabell);
  assert.match(antall.linje, /y = antall/);
  enkelFigur({ type: "punkt", x: "verdi", y: "verdi" }, tabell);
  enkelFigur({ type: "areal", x: "år", y: "verdi", farge: "mål" }, tabell);
  const kake = enkelFigur({ type: "kake", y: "verdi", farge: "mål", sammendrag: "sum" }, tabell);
  assert.equal(kake.antall, 2);
  const histogram = enkelFigur({ type: "histogram", x: "verdi" }, tabell);
  assert.match(histogram.linje, /^Histogram med \d+ stolper: x = verdi/);
  for (const r of [linje, stolpe, sum, antall, kake, histogram]) vaskSpes(r.spes);
});

test("enkelFigur: ukjent kolonne, felt som mangler, y uten tall og for mange valg", () => {
  assert.throws(() => enkelFigur({ type: "linje", x: "aar", y: "verdi" }, tabell), { message: FIGURTEKST.f1("aar", "data/bnp.csv", ["år", "mål", "verdi"]) });
  assert.throws(() => enkelFigur({ type: "linje", x: "år" }, tabell), { message: "Linje trenger x og y." });
  assert.throws(() => enkelFigur({ type: "kake", y: "verdi" }, tabell), { message: "Kake trenger y og farge." });
  assert.throws(() => enkelFigur({ type: "histogram" }, tabell), { message: "Histogram trenger x." });
  assert.throws(() => enkelFigur({ type: "stolpe", x: "år", y: "mål" }, tabell), { message: FIGURTEKST.f21("mål") });
  const mange = { ...tabell, rader: Array.from({ length: 31 }, (_, i) => ({ år: "2019", mål: `m${i}`, verdi: i })) };
  assert.throws(() => enkelFigur({ type: "linje", x: "år", y: "verdi", meny: "mål" }, mange), { message: FIGURTEKST.f25("mål", 31) });
});

test("fargen følger gruppen (domenet fra alle verdiene), og advarslene v4 og v6 for mange deler og farger", () => {
  const mange = { ...tabell, rader: Array.from({ length: 9 }, (_, i) => ({ år: "2019", mål: `g${i}`, verdi: i + 1 })) };
  const k = enkelFigur({ type: "kake", y: "verdi", farge: "mål" }, mange);
  assert.ok(k.advarsler.includes(FIGURTEKST.v4));
  assert.ok(k.advarsler.includes(FIGURTEKST.v6));
  const p = enkelFigur({ type: "punkt", x: "verdi", y: "verdi", farge: "mål" }, { ...mange, rader: mange.rader.slice(0, 4) });
  assert.ok(p.advarsler.includes(FIGURTEKST.v6));
  const l = enkelFigur({ type: "linje", x: "år", y: "verdi", farge: "mål", meny: "mål" }, tabell);
  const farge = ((l.spes.layer as { encoding: { color: { scale: { domain: string[] } } } }[])[0]!).encoding.color;
  assert.deepEqual(farge.scale.domain, ["Nivå", "Vekst"], "begge, også når menyen viser én");
});

test("feltIBruk finner felt i koding og felt transformasjoner lager", () => {
  const f = feltIBruk({ transform: [{ calculate: "datum.a * 2", as: "dobbel" }, { fold: ["a", "b"] }], encoding: { x: { field: "dobbel" }, y: { field: "value" }, color: { field: "c.d" } } });
  assert.deepEqual([...f.brukt].sort(), ["c", "dobbel", "value"]);
  assert.ok(f.laget.has("dobbel") && f.laget.has("value") && f.laget.has("key"));
});

test("tall i svartekster og menyteksten i eksporten", () => {
  assert.equal(tallTekst(3177.6, 1), "3 177,6");
  assert.equal(tallTekst(-3, 1), "-3,0");
  assert.equal(tallTekst(4960), "4 960");
  assert.equal(tallTekst(6.25), "6,25");
  assert.equal(tallTekst(206.666666), "206,67");
  const spes = { params: [{ name: "meny", value: "Nivå", bind: { input: "select", options: ["Nivå", "Årlig vekst (%)"], name: "Mål: " } }] };
  const m = kontrollerParametre(spes, { meny: "Årlig vekst (%)", annen: 1 });
  assert.deepEqual([...m.entries()], [["meny", "Årlig vekst (%)"]]);
  assert.equal(kontrollerParametre(spes, { meny: "Noe annet" }).size, 0, "bare verdiene i options");
  assert.equal(menytekst(spes, m), "Mål: Årlig vekst (%)");
  const r = { params: [{ name: "n", value: 1, bind: { input: "range", min: 0, max: 10 } }, { name: "b", value: true, bind: { input: "checkbox" } }] };
  assert.deepEqual([...kontrollerParametre(r, { n: 11, b: "ja" }).entries()], []);
  assert.deepEqual([...kontrollerParametre(r, { n: 5, b: false }).entries()], [["n", 5], ["b", false]]);
});

/** Relativ luminans og kontrast (WCAG 2.1). */
function luminans(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const kontrast = (a: string, b: string) => {
  const [l1, l2] = [luminans(a), luminans(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
};

test("temaet er likt tokens.css, og fargerekken har minst 3:1 mot flatene i begge temaer (4.5)", () => {
  const css = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "stiler", "tokens.css"), "utf8");
  const blokk = (start: string) => css.slice(css.indexOf(start), css.indexOf("}", css.indexOf(start)));
  const lys = blokk(":root {");
  const mork = blokk(':root[data-tema="mork"] {');
  const token = (b: string, navn: string) => new RegExp(`--${navn}:\\s*(#[0-9a-f]{6})`, "i").exec(b)?.[1]?.toLowerCase();
  for (const navn of ["flate", "tekst", "dempet", "linje"] as const) {
    assert.equal(FLATER.lys[navn], token(lys, navn), `lys ${navn}`);
    assert.equal(FLATER.mork[navn], token(mork, navn), `mørk ${navn}`);
  }
  for (const [tema, flater] of [["lys", ["#ffffff", "#f7f8fa"]], ["mork", ["#11161f", "#151b26"]]] as const) {
    assert.equal(FARGER[tema].length, 8);
    assert.equal(new Set(FARGER[tema]).size, 8, "aldri gjentatt");
    for (const f of FARGER[tema]) for (const flate of flater) assert.ok(kontrast(f, flate) >= 3, `${tema} ${f} mot ${flate}: ${kontrast(f, flate).toFixed(2)}`);
  }
  const c = leivConfig("mork") as { range: { category: string[] }; title: { color: string } };
  assert.deepEqual(c.range.category, [...FARGER.mork]);
  assert.equal(c.title.color, FLATER.mork.tekst, "tekst har aldri seriefargen");
  assert.deepEqual(NB_TALL.grouping, [3]);
  assert.equal(NB_TALL.decimal, ",");
});
