/**
 * Navnene på en x-akse med kategorier i en figur agenten har skrevet i Vega-Lite: alle navnene skal vises, også i et
 * smalt panel. Temaet har vannrette etiketter, og Vega skjuler etiketter som overlapper. Tegnerne i rammen og i
 * figurbarnet regner derfor ut vinkelen for bredden (`tilpassKategoriakse` i src/figur/tema.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { View, parse } from "vega";
import { compile } from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";

const { leivConfig, tilpassKategoriakse, ETIKETTGRENSE } = await import("../src/figur/tema.ts");
const { tilStillbilde, anslattBredde } = await import("../src/figur/tegn.ts");

type Spes = Record<string, unknown>;
const BUDSJETT = ["Bibliotek", "Kulturskole", "Tilskudd lag og foreninger", "Skoleskyss"];

/** To år per post med «fold», slik agenten skrev søylediagrammet for budsjettet. */
const stolper = (navn: string[], bredde: number | "container"): Spes => ({
  width: bredde,
  height: 200,
  data: { values: navn.map((p, i) => ({ Post: p, "2025": 1000 + i, "2026": 1100 + i })) },
  transform: [{ fold: ["2025", "2026"], as: ["År", "Beløp"] }],
  mark: "bar",
  encoding: {
    x: { field: "Post", type: "nominal", title: null },
    xOffset: { field: "År" },
    y: { field: "Beløp", type: "quantitative" },
    color: { field: "År" },
  },
});

const akse = (s: Spes) => (s.encoding as { x: { axis: Record<string, unknown> } }).x.axis;

/** Etikettene på x-aksen i SVG-en fra Vega: teksten og om den er skjult. */
async function etiketter(s: Spes, navn: string[]): Promise<{ tekst: string; skjult: boolean }[]> {
  const vg = compile(s as never, { config: leivConfig("lys") as never }).spec;
  const view = new View(parse(vg as never, undefined, { ast: true }), { expr: expressionInterpreter as never, renderer: "none" } as never);
  await view.runAsync();
  const svg = await view.toSVG();
  view.finalize();
  return [...svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)]
    .map((m) => ({ tekst: m[2]!, skjult: m[1]!.includes('opacity="0"') }))
    .filter((e) => e.tekst && navn.some((n) => n.startsWith(e.tekst.replace(/…$/, ""))));
}

test("alle fire postene i budsjettet vises i et smalt panel, ikke bare to", async () => {
  for (const bredde of [250, 300, 440]) {
    const uten = await etiketter(stolper(BUDSJETT, bredde), BUDSJETT);
    assert.ok(uten.some((e) => e.skjult), `temaet alene skjuler navn ved ${bredde} px`);
    const med = await etiketter(tilpassKategoriakse(stolper(BUDSJETT, bredde), bredde + 30, anslattBredde), BUDSJETT);
    assert.equal(med.length, 4, `${bredde} px`);
    assert.ok(med.every((e) => !e.skjult), `${bredde} px: ${JSON.stringify(med)}`);
  }
});

test("fire til tjue kategorier i smal bredde: vannrett, skrå eller loddrett, og ingen navn skjules", async () => {
  for (const antall of [4, 6, 8, 12, 16, 20]) {
    const navn = Array.from({ length: antall }, (_, i) => `Kategori nummer ${i + 1}`);
    for (const bredde of [300, 420, 640]) {
      const s = tilpassKategoriakse(stolper(navn, bredde), bredde + 30, anslattBredde);
      assert.notEqual(akse(s).labelOverlap, "parity", `${antall} kategorier, ${bredde} px`);
      const vist = await etiketter(s, navn);
      assert.equal(vist.filter((e) => !e.skjult).length, antall, `${antall} kategorier, ${bredde} px`);
    }
  }
  // Vinkelen følger plassen.
  const vinkel = (n: number, b: number) => akse(tilpassKategoriakse(stolper(BUDSJETT.slice(0, n), b), b, anslattBredde)).labelAngle;
  assert.equal(vinkel(4, 640), 0);
  assert.equal(vinkel(4, 300), -40);
  const tjue = Array.from({ length: 20 }, (_, i) => `Post ${i + 1}`);
  assert.equal(akse(tilpassKategoriakse(stolper(tjue, 300), 330, anslattBredde)).labelAngle, -90);
});

test("lange navn avkortes med grense, og hele navnet står i verktøytipset", () => {
  const navn = ["Kort", "Et svært langt navn på en post i budsjettet som ikke får plass"];
  const a = akse(tilpassKategoriakse(stolper(navn, 300), 330, anslattBredde));
  assert.equal(a.labelLimit, ETIKETTGRENSE);
  assert.deepEqual(a.encode, { labels: { interactive: true, update: { tooltip: { signal: "datum.label" } } } });
  // Uten lange navn trengs ikke verktøytipset.
  assert.equal(akse(tilpassKategoriakse(stolper(BUDSJETT.slice(0, 2), 300), 330, anslattBredde)).encode, undefined);
});

test("det spesifikasjonen selv bestemmer, står urørt, og årstall beholder temaet", () => {
  const egen = stolper(BUDSJETT, 300);
  (egen.encoding as { x: Spes }).x.axis = { labelAngle: -45 };
  assert.equal(akse(tilpassKategoriakse(egen, 330, anslattBredde)).labelAngle, -45);
  const ar = stolper(["2020", "2021", "2022", "2023"], 300);
  assert.equal((tilpassKategoriakse(ar, 330, anslattBredde).encoding as { x: Spes }).x.axis, undefined);
  // Kategoriene fra «datasets» og i et lag.
  const lag: Spes = { datasets: { t: BUDSJETT.map((p) => ({ Post: p, v: 1 })) }, data: { name: "t" }, layer: [{ mark: "bar", encoding: { x: { field: "Post", type: "nominal" }, y: { field: "v", type: "quantitative" } } }] };
  const tilpasset = tilpassKategoriakse(lag, 300, anslattBredde) as { layer: { encoding: { x: { axis: Spes } } }[] };
  assert.equal(tilpasset.layer[0]!.encoding.x.axis.labelAngle, -40);
});

test("PNG-en og den interaktive figuren regner ut etikettene på samme måte", () => {
  for (const format of ["skjerm", "lysbilde", "dokument"] as const) {
    const a = akse(tilStillbilde(stolper(BUDSJETT, "container"), format));
    assert.equal(typeof a.labelAngle, "number", format);
    assert.equal(a.labelOverlap, false, format);
  }
});

test("med fast bredde, også {step}, får alle navnene plass uansett hvor bredt panelet er", async () => {
  // Panelet er bredt (900 px), men agenten har satt en fast bredde på plottet.
  for (const bredde of [300, 400, 450, { step: 40 }] as const) {
    const s = tilpassKategoriakse(stolper(BUDSJETT, bredde as never), 900, anslattBredde);
    assert.notEqual(akse(s).labelAngle, 0, JSON.stringify(bredde));
    const vist = await etiketter(s, BUDSJETT);
    assert.equal(vist.filter((e) => !e.skjult).length, 4, JSON.stringify(bredde));
  }
  // Bred nok fast bredde: vannrett.
  assert.equal(akse(tilpassKategoriakse(stolper(BUDSJETT, 900), 300, anslattBredde)).labelAngle, 0);
});

test("labelAngle 0 fra agenten blir skrå bare når navnene ellers ville overlappet", async () => {
  const med = (bredde: number) => {
    const s = stolper(BUDSJETT, bredde);
    (s.encoding as { x: Spes }).x.axis = { labelAngle: 0 };
    return tilpassKategoriakse(s, bredde, anslattBredde);
  };
  assert.equal(akse(med(300)).labelAngle, -40);
  assert.equal(akse(med(300)).labelOverlap, false);
  assert.ok((await etiketter(med(300), BUDSJETT)).every((e) => !e.skjult));
  assert.equal(akse(med(1200)).labelAngle, 0, "får plass: urørt");
  assert.equal(akse(med(1200)).labelOverlap, undefined, "får plass: urørt");
  // Temaet skjuler etiketter som overlapper. Her vises alle fire vannrett.
  assert.ok((await etiketter(med(1200), BUDSJETT)).filter((e) => !e.skjult).length === 4);
});

test("facet med fast bredde per rute: alle navnene vises", async () => {
  const data = BUDSJETT.flatMap((p, i) => ["Nord", "Sør"].map((omrade) => ({ Post: p, Omrade: omrade, Belop: 1000 + i })));
  const facet: Spes = {
    data: { values: data },
    facet: { column: { field: "Omrade", type: "nominal" } },
    spec: { width: 150, height: 120, mark: "bar", encoding: { x: { field: "Post", type: "nominal" }, y: { field: "Belop", type: "quantitative" } } },
  };
  const uten = await etiketter(facet, BUDSJETT);
  assert.ok(uten.some((e) => e.skjult), "temaet alene skjuler navn");
  const s = tilpassKategoriakse(facet, 900, anslattBredde);
  const vist = await etiketter(s, BUDSJETT);
  assert.equal(vist.filter((e) => !e.skjult).length, 8);
  // PNG-en av en facet regnes ut på samme måte.
  const png = tilStillbilde(facet, "skjerm") as { spec: Spes };
  assert.notEqual(akse(png.spec).labelAngle, undefined);
});

test("over 30 lange navn: noen navn skjules, og tittelen på aksen sier det", async () => {
  const navn = Array.from({ length: 36 }, (_, i) => `Kommune med langt navn ${i + 1}`);
  const s = tilpassKategoriakse(stolper(navn, 330), 330, anslattBredde);
  assert.equal(akse(s).labelOverlap, "parity");
  assert.equal(akse(s).title, "Noen navn er skjult");
  const medTittel = stolper(navn, 330);
  (medTittel.encoding as { x: Spes }).x.title = "Kommune";
  assert.equal(akse(tilpassKategoriakse(medTittel, 330, anslattBredde)).title, "Kommune (noen navn er skjult)");
  const utenTittel = stolper(navn, 330);
  delete (utenTittel.encoding as { x: Spes }).x.title;
  assert.equal(akse(tilpassKategoriakse(utenTittel, 330, anslattBredde)).title, "Post (noen navn er skjult)");
  // Når alle får plass, står tittelen urørt.
  assert.equal(akse(tilpassKategoriakse(stolper(BUDSJETT, 300), 330, anslattBredde)).title, undefined);
});
