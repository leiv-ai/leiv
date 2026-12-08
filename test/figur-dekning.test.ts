/**
 * Dekning i `lag_figur`: figuren skal vise radene i dataene. En meny (parameter med `bind`) eller et filter med en
 * parameter som skjuler de fleste radene, gir en advarsel (FIGURTEKST.v8 til v12) rett etter linjen med antall rader. Vanlige figurer
 * (sammendrag, fasetter, lag, fold, histogram, bevisste filtre og menyen i enkel form) gir ingen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { figurjobb } = await import("../src/figur/jobb.ts");
const { FIGURTEKST, parameterfiltre } = await import("../src/figur/spes.ts");
const { lagFigur } = await import("../src/figur/lag-figur.ts");

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-figur-dekning-")));
after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** Som i betaen: fem år med Fastlands-BNP og volumendring, og en nedtrekksmeny som filtrerer på volumendringen. */
const AAR = [2021, 2022, 2023, 2024, 2025];
const VOLUM = [4.7, 3.8, 0.7, 0.6, 1.5];
const BNP_RADER = AAR.map((aar, i) => ({ År: String(aar), Fastlands_BNP: 3400 + i * 120, Volumendring_prosent: VOLUM[i]! }));
const EIERENS = {
  params: [{ name: "Volumendring_prosent", value: 4.7, bind: { input: "select", options: VOLUM } }],
  transform: [{ filter: "datum.Volumendring_prosent == Volumendring_prosent" }],
  mark: { type: "bar", tooltip: true },
  encoding: {
    x: { field: "År", type: "ordinal", title: null },
    y: { field: "Fastlands_BNP", type: "quantitative", title: "Mrd. kr" },
  },
};

/** To serier per år (nivå og vekst), som i ferdigheten. */
const SERIER = AAR.flatMap((aar, i) => [
  { år: aar, mål: "Nivå", verdi: 3400 + i * 120, region: "Norge" },
  { år: aar, mål: "Vekst", verdi: VOLUM[i]!, region: "Norge" },
]);

async function tegn(spesifikasjon: Record<string, unknown> | undefined, verdier: unknown[], enkel?: Record<string, unknown>) {
  const svar = await figurjobb("dekning-test", {
    jobb: "figur",
    kilde: "kallet",
    verdier,
    ...(enkel ? { enkel } : { spesifikasjon }),
    tittel: "Test",
    beskrivelse: "Test av dekning.",
    format: "skjerm",
  });
  assert.equal(typeof svar.png, "string", "figuren tegnes og lagres som før");
  return (svar.dekning ?? []) as string[];
}

test("parameterfiltre: menyer og parametre i filtre, ikke feltnavn med samme navn eller tekst i anførselstegn", () => {
  const f = parameterfiltre(EIERENS);
  assert.deepEqual(f.menyer.map((m) => m.name), ["Volumendring_prosent"]);
  assert.deepEqual(f.parametre, []);
  assert.equal(f.harFilter, true);
  // Bare datum.navn og 'navn': ikke parameteren.
  const felt = parameterfiltre({ params: [{ name: "aar", value: 2021 }], transform: [{ filter: "datum.aar > 2020 && datum['aar'] != 'aar'" }] });
  assert.deepEqual(felt.parametre, []);
  // {param}, expr i et predikat, og filtre i lag.
  const lag = parameterfiltre({
    params: [{ name: "valg", select: { type: "point", fields: ["år"] } }, { name: "grense", value: 3 }, { name: "uten", value: 1 }],
    layer: [{ transform: [{ filter: { param: "valg", empty: false } }] }, { transform: [{ filter: { and: [{ field: "verdi", gte: { expr: "grense" } }, "datum.x > 0"] } }] }],
  });
  assert.deepEqual(lag.parametre.sort(), ["grense", "valg"]);
  assert.equal(parameterfiltre({ mark: "bar" }).harFilter, false);
  assert.equal(parameterfiltre({ transform: [{ sample: 10 }] }).harFilter, true);
});

test("eierens figur: menyen viser 1 av 5 rader, og advarselen har tallene og startverdien, FIGURTEKST.v9", async () => {
  const dekning = await tegn(EIERENS, BNP_RADER);
  assert.deepEqual(dekning, [FIGURTEKST.v9(1, 5, "Volumendring_prosent", "4,7")]);
  assert.match(dekning[0]!, /viser bare 1 av 5 rader/);
  assert.match(dekning[0]!, /startverdien \(4,7\)/);
  // Brukeren kan ha bedt om menyen, og menyen gjelder ikke alltid tid: forslaget om å fjerne den har et forbehold.
  assert.match(dekning[0]!, /Hvis brukeren ikke har bedt om en meny, fjerner du menyen/);
  assert.doesNotMatch(dekning[0]!, /over tid/);
  // Med etikett på menyen og som linje.
  const linje = { ...EIERENS, params: [{ ...EIERENS.params[0], bind: { input: "select", options: VOLUM, name: "Volumendring: " } }], mark: "line" };
  assert.deepEqual(await tegn(linje, BNP_RADER), [FIGURTEKST.v9(1, 5, "Volumendring", "4,7")]);
  // Et utvalg (select: point) bundet til en meny, filtrert med {param}.
  const utvalg = {
    params: [{ name: "valgt", select: { type: "point", fields: ["År"] }, value: [{ År: "2021" }], bind: { input: "select", options: AAR.map(String) } }],
    transform: [{ filter: { param: "valgt" } }],
    mark: "bar",
    encoding: { x: { field: "År", type: "ordinal" }, y: { field: "Fastlands_BNP", type: "quantitative" } },
  };
  assert.deepEqual(await tegn(utvalg, BNP_RADER), [FIGURTEKST.v9(1, 5, "valgt", "")]);
});

test("svaret fra lag_figur: advarselen står rett etter linjen med antall rader, før visningslinjen", async () => {
  const svar = await lagFigur(
    { navn: "bnp", tittel: "BNP for Fastlands-Norge", beskrivelse: "BNP 2021–2025.", data: { verdier: BNP_RADER }, spesifikasjon: EIERENS },
    { arbeidsmappe: rot, nokkel: "dekning-lag-figur" },
  );
  assert.ok(!svar.feil, svar.tekst);
  const linjer = svar.tekst.split("\n");
  assert.equal(linjer[1], "Vega-Lite-figur med 5 rader.");
  assert.equal(linjer[2], FIGURTEKST.v9(1, 5, "Volumendring_prosent", "4,7"));
  assert.equal(linjer[3], "Vis den i svaret med denne linjen:");
  assert.ok(fs.existsSync(path.join(rot, "figurer", "bnp.png")), "figuren lagres (advarsel, ikke feil)");
});

test("en meny som velger en serie: FIGURTEKST.v10 i full form, ingen advarsel i enkel form", async () => {
  const meny = {
    params: [{ name: "maal", value: "Nivå", bind: { input: "select", options: ["Nivå", "Vekst"], name: "Mål: " } }],
    transform: [{ filter: "datum['mål'] === maal" }],
    mark: "line",
    encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" } },
  };
  assert.deepEqual(await tegn(meny, SERIER), [FIGURTEKST.v10("Mål", "Nivå")]);
  // Enkel form med meny (som eksempel 1 i ferdigheten): Leiv lager menyen, og PNG-filen viser den første serien.
  assert.deepEqual(await tegn(undefined, SERIER, { type: "linje", x: "år", y: "verdi", meny: "mål" }), []);
  assert.deepEqual(await tegn(undefined, SERIER, { type: "stolpe", x: "år", y: "verdi", meny: "mål" }), []);
  // Men en meny over årene i enkel form viser ett punkt om gangen.
  assert.deepEqual(await tegn(undefined, BNP_RADER, { type: "stolpe", x: "År", y: "Fastlands_BNP", meny: "År" }), [FIGURTEKST.v9(1, 5, "År", "2021")]);
});

test("et filter med en parameter uten meny som skjuler de fleste radene gir FIGURTEKST.v8, og ikke når det skjuler få", async () => {
  const fra = (verdi: number) => ({
    params: [{ name: "fra", value: verdi }],
    transform: [{ filter: "datum.år >= fra" }],
    mark: "bar",
    encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" }, color: { field: "mål" } },
  });
  assert.deepEqual(await tegn(fra(2024), SERIER), [FIGURTEKST.v8(4, 10, "fra")]);
  assert.deepEqual(await tegn(fra(2022), SERIER), []);
});

test("ingen merker gir FIGURTEKST.v11, og rader som faller bort uten filter gir v12", async () => {
  const stolper = { mark: "bar", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" } } };
  // Et filter uten treff.
  assert.deepEqual(await tegn({ ...stolper, transform: [{ filter: "datum.verdi < 0" }] }, SERIER), [FIGURTEKST.v11(10)]);
  // Tall som tekst med norsk format: Vega-Lite utelater radene.
  const tekst = AAR.map((år, i) => ({ år, verdi: i < 2 ? 3400 + i : `3 4${i}0,5` }));
  assert.deepEqual(await tegn(stolper, tekst), [FIGURTEKST.v12(2, 5)]);
});

test("ingen falske advarsler: sammendrag, fasett, lag, fold, histogram, bevisste filtre, utvalg og fremheving", async () => {
  const x = { field: "år", type: "ordinal", title: null };
  const vanlige: Record<string, Record<string, unknown>> = {
    stolper: { mark: "bar", encoding: { x, y: { field: "verdi", type: "quantitative" }, xOffset: { field: "mål" }, color: { field: "mål" } } },
    sammendrag: { mark: "bar", encoding: { x: { field: "mål", type: "nominal" }, y: { aggregate: "sum", field: "verdi", type: "quantitative" } } },
    aggregate: { transform: [{ aggregate: [{ op: "mean", field: "verdi", as: "snitt" }], groupby: ["mål"] }], mark: "bar", encoding: { x: { field: "mål" }, y: { field: "snitt", type: "quantitative" } } },
    fasett: { facet: { field: "mål", type: "nominal" }, spec: { mark: "line", encoding: { x, y: { field: "verdi", type: "quantitative" } } } },
    rad: { mark: "line", encoding: { x, y: { field: "verdi", type: "quantitative" }, row: { field: "mål" } } },
    lag: {
      encoding: { x },
      layer: [
        { mark: "line", encoding: { y: { field: "verdi", type: "quantitative" }, color: { field: "mål" } } },
        { params: [{ name: "peker", select: { type: "point", fields: ["år"], nearest: true, on: "pointerover" } }], mark: "point", encoding: { y: { field: "verdi", type: "quantitative" } } },
        { transform: [{ filter: { param: "peker", empty: false } }], mark: "rule" },
      ],
    },
    fold: { transform: [{ filter: "datum['mål'] === 'Vekst'" }, { fold: ["verdi"] }], mark: "line", encoding: { x, y: { field: "value", type: "quantitative" } } },
    histogram: { mark: "bar", encoding: { x: { field: "verdi", bin: true }, y: { aggregate: "count" } } },
    bevisstFilter: { transform: [{ filter: "datum.år >= 2025" }], mark: "bar", encoding: { x, y: { field: "verdi", type: "quantitative" } } },
    intervall: {
      params: [{ name: "utsnitt", select: { type: "interval", encodings: ["x"] } }],
      mark: "point",
      encoding: { x: { field: "år", type: "quantitative" }, y: { field: "verdi", type: "quantitative" }, opacity: { condition: { param: "utsnitt", value: 1 }, value: 0.3 } },
    },
    forklaring: {
      params: [{ name: "valgt", select: { type: "point", fields: ["mål"] }, bind: "legend" }],
      mark: "bar",
      encoding: { x, xOffset: { field: "mål" }, y: { field: "verdi", type: "quantitative" }, color: { field: "mål" }, opacity: { condition: { param: "valgt", value: 1 }, value: 0.25 } },
    },
    utvalgsfilter: { params: [{ name: "valg", select: { type: "point", fields: ["mål"] } }], transform: [{ filter: { param: "valg" } }], mark: "bar", encoding: { x, y: { field: "verdi", type: "quantitative" } } },
    kake: { transform: [{ filter: "datum['mål'] === 'Nivå'" }], mark: "arc", encoding: { theta: { field: "verdi", type: "quantitative" }, color: { field: "år", type: "nominal" } } },
    tekst: { layer: [{ mark: "bar" }, { mark: { type: "text", dy: -6 }, encoding: { text: { field: "verdi" } } }], encoding: { x, y: { field: "verdi", type: "quantitative" }, xOffset: { field: "mål" } } },
  };
  for (const [navn, spes] of Object.entries(vanlige)) assert.deepEqual(await tegn(spes, SERIER), [], navn);
  for (const type of ["linje", "stolpe", "liggende_stolpe", "punkt", "areal", "histogram"]) {
    assert.deepEqual(await tegn(undefined, SERIER, { type, x: type === "histogram" ? "verdi" : "år", ...(type === "histogram" ? {} : { y: "verdi" }), farge: type === "histogram" ? undefined : "mål" }), [], type);
  }
  assert.deepEqual(await tegn(undefined, SERIER, { type: "kake", y: "verdi", farge: "mål" }), [], "kake");
});
