/**
 * Akser i `lag_figur`: en tittel som viser et rått kolonnenavn (understrek eller camelCase) gir FIGURTEKST.v13 (v13Enkel
 * i enkel form), og store tall på en akse i millioner gir v14. Advarslene står rett etter linjen med antall rader, før
 * visningslinjen. Vanlige figurer (befolkning, kroner uten enhetsord, vanlige ord som «år» og «kommune», title satt eller
 * title: null) gir ingen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { figurjobb } = await import("../src/figur/jobb.ts");
const { FIGURTEKST, aksevarsler, kanalfelt, rattFeltnavn, tittelforslag } = await import("../src/figur/spes.ts");
const { lagFigur } = await import("../src/figur/lag-figur.ts");

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-figur-akser-")));
after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** Som i figuren modellen laget: BNP i millioner kroner, med kolonnenavnet fra SSB. */
const BNP = "BNP_Fastlands_Norge_faste_2023_priser_mill_kr";
const BNP_FORSLAG = "BNP Fastlands Norge faste 2023 priser mill kr";
const BNP_RADER = [2021, 2022, 2023, 2024, 2025].map((år, i) => ({ år, [BNP]: 3_900_000 + i * 60_000 }));
const linje = (y: Record<string, unknown>) => ({ mark: "line", encoding: { x: { field: "år", type: "ordinal", title: null }, y: { field: BNP, type: "quantitative", ...y } } });

async function tegn(spesifikasjon: Record<string, unknown> | undefined, verdier: unknown[], enkel?: Record<string, unknown>) {
  const svar = await figurjobb("akser-test", {
    jobb: "figur",
    kilde: "kallet",
    verdier,
    ...(enkel ? { enkel } : { spesifikasjon }),
    tittel: "Test",
    beskrivelse: "Test av aksene.",
    format: "skjerm",
  });
  assert.equal(typeof svar.png, "string", "figuren tegnes og lagres som før");
  return (svar.akser ?? []) as string[];
}

test("rattFeltnavn: understrek og lang camelCase, ikke vanlige ord", () => {
  for (const f of [BNP, "fylke_navn", "BNP_mill", "_id", "bnpFastlandMill", "antallAnsatte"]) assert.equal(rattFeltnavn(f), true, f);
  for (const f of ["år", "kommune", "verdi", "folketall", "arbeidsledighet", "Sykefraværsprosent", "BNP", "KOSTRA", "Mill. kr", "median inntekt", "iPad", "andel høyere utdanning"]) {
    assert.equal(rattFeltnavn(f), false, f);
  }
});

test("tittelforslag: understrek og camelCase blir mellomrom, med stor forbokstav", () => {
  assert.equal(tittelforslag(BNP), BNP_FORSLAG);
  assert.equal(tittelforslag("fylke__navn_"), "Fylke navn");
  assert.equal(tittelforslag("bnpFastlandMillKr"), "Bnp fastland mill kr");
  assert.equal(tittelforslag("antallAnsatteKommune"), "Antall ansatte kommune");
});

test("kanalfelt: title, title: null, axis.title, legend: null og title lik feltnavnet i enkel form", () => {
  const spes = {
    facet: { field: "fylke_navn" },
    spec: {
      layer: [
        {
          encoding: {
            x: { field: "a_x", axis: { title: "X" } },
            y: { field: "a_y", title: null },
            color: { field: "a_farge", legend: null },
            size: { field: "a_storrelse" },
            tooltip: { field: "a_tips" },
          },
        },
        { encoding: { y: { field: "b_y", title: "b_y" } } },
      ],
    },
  };
  const felt = Object.fromEntries(kanalfelt(spes).map((f) => [f.felt, [f.kanal, f.sti, f.feltnavnSomTittel]]));
  assert.deepEqual(felt, {
    fylke_navn: ["facet", "facet", true],
    a_x: ["x", "encoding.x", false],
    a_y: ["y", "encoding.y", false],
    a_farge: ["color", "encoding.color", false],
    a_storrelse: ["size", "encoding.size", true],
    b_y: ["y", "encoding.y", false],
  });
  // I enkel form setter Leiv tittelen til kolonnenavnet.
  assert.equal(kanalfelt({ encoding: { y: { field: "b_y", title: "b_y" } } }, true)[0]!.feltnavnSomTittel, true);
});

test("aksevarsler: bare titler som vises, høyst én advarsel per felt, og høyst tre", () => {
  const spes = { encoding: { y: { field: "a_b" }, color: { field: "c_d" } }, layer: [{ encoding: { y: { field: "a_b" } } }] };
  assert.deepEqual(aksevarsler(spes, []), [], "ingen titler vises");
  assert.deepEqual(aksevarsler(spes, [{ rolle: "akse", kanal: "y", tekst: "a_b" }]), [FIGURTEKST.v13("Tittelen på y-aksen", "a_b", "A b", "encoding.y", true)]);
  assert.deepEqual(aksevarsler(spes, [{ rolle: "forklaring", tekst: "c_d" }]), [FIGURTEKST.v13("Tittelen på forklaringen", "c_d", "C d", "encoding.color", false)]);
  const mange = { encoding: { x: { field: "a_1" }, y: { field: "a_2" }, color: { field: "a_3" }, size: { field: "a_4" } } };
  const vist = [{ rolle: "akse" as const, tekst: "a_1" }, { rolle: "akse" as const, tekst: "a_2" }, { rolle: "forklaring" as const, tekst: "a_3" }, { rolle: "forklaring" as const, tekst: "a_4" }];
  assert.equal(aksevarsler(mange, vist).length, 3);
  // Store tall: millioner i tittelen eller feltet, ikke når tittelen sier milliarder, og ikke under 100 000.
  const mill = { encoding: { y: { field: "beløp", title: "Mill. kr" } } };
  assert.deepEqual(aksevarsler(mill, [{ rolle: "akse", kanal: "y", tekst: "Mill. kr", storst: 4_100_000 }]), [FIGURTEKST.v14("y-aksen", 4_100_000)]);
  assert.deepEqual(aksevarsler(mill, [{ rolle: "akse", kanal: "y", tekst: "Mill. kr", storst: 3_400 }]), []);
  assert.deepEqual(aksevarsler(mill, [{ rolle: "akse", kanal: "y", tekst: "Mrd. kr (mill. i kilden)", storst: 4_100_000 }]), []);
  assert.deepEqual(aksevarsler({ encoding: { y: { field: "bnpMill", title: null } } }, [{ rolle: "akse", kanal: "y", tekst: "", storst: 4_100_000 }]), [FIGURTEKST.v14("y-aksen", 4_100_000)]);
  assert.deepEqual(aksevarsler({ encoding: { y: { field: "folketall" } } }, [{ rolle: "akse", kanal: "y", tekst: "folketall", storst: 5_500_000 }]), []);
});

test("modellens BNP-figur: rått kolonnenavn på y-aksen og 4 200 000 i millioner gir FIGURTEKST.v13 og v14", async () => {
  const akser = await tegn(linje({}), BNP_RADER);
  assert.equal(akser.length, 2);
  assert.equal(akser[0], FIGURTEKST.v13("Tittelen på y-aksen", BNP, BNP_FORSLAG, "encoding.y", true));
  assert.match(akser[0]!, /lesbar tittel med enhet i encoding\.y\.title, for eksempel «BNP Fastlands Norge faste 2023 priser mill kr»/);
  assert.match(akser[1]!, /^Tallene på y-aksen er store \(opptil 4 \d00 000\), og tittelen eller kolonnenavnet sier at de er i millioner\./);
  assert.match(akser[1]!, /dele tallene på 1 000 og vise milliarder/);
  // Med en lesbar tittel i millioner står bare advarselen om de store tallene igjen.
  const medTittel = await tegn(linje({ title: "Mill. kr, faste 2023-priser" }), BNP_RADER);
  assert.equal(medTittel.length, 1);
  assert.match(medTittel[0]!, /^Tallene på y-aksen er store/);
  // Delt på 1 000 med calculate og «mrd. kr» i tittelen: ingen advarsel.
  const mrd = { transform: [{ calculate: `datum['${BNP}'] / 1000`, as: "mrd" }], mark: "line", encoding: { x: { field: "år", type: "ordinal", title: null }, y: { field: "mrd", type: "quantitative", title: "Mrd. kr" } } };
  assert.deepEqual(await tegn(mrd, BNP_RADER), []);
  // Et format som viser tallene kort, teller ikke som store tall.
  assert.deepEqual(await tegn(linje({ title: "Mill. kr", axis: { format: "~s" } }), BNP_RADER), []);
  // title: null er et bevisst valg: ingen advarsel om tittelen, men kolonnenavnet sier fortsatt millioner.
  const utenTittel = await tegn(linje({ title: null }), BNP_RADER);
  assert.equal(utenTittel.length, 1);
  assert.match(utenTittel[0]!, /^Tallene på y-aksen er store/);
  // Tittel i axis.title gir heller ingen advarsel om tittelen.
  assert.equal((await tegn(linje({ axis: { title: "Mill. kr" } }), BNP_RADER)).filter((a) => a.includes("kolonnenavnet «")).length, 0);
});

test("enkel form: y-aksen med kolonnenavnet gir FIGURTEKST.v13Enkel, og menyen (uten tittel) gir ingen", async () => {
  const akser = await tegn(undefined, BNP_RADER, { type: "linje", x: "år", y: BNP });
  assert.equal(akser[0], FIGURTEKST.v13Enkel("Tittelen på y-aksen", BNP, BNP_FORSLAG));
  assert.match(akser[1]!, /^Tallene på y-aksen er store/);
  // Punkter viser tittelen på begge aksene.
  const punkter = [1, 2, 3, 4].map((i) => ({ andel_hoyere_utdanning: 20 + i, medianInntekt: 500 + i * 10 }));
  assert.deepEqual(await tegn(undefined, punkter, { type: "punkt", x: "andel_hoyere_utdanning", y: "medianInntekt" }), [
    FIGURTEKST.v13Enkel("Tittelen på x-aksen", "andel_hoyere_utdanning", "Andel hoyere utdanning"),
    FIGURTEKST.v13Enkel("Tittelen på y-aksen", "medianInntekt", "Median inntekt"),
  ]);
  // Med meny har y-aksen ingen tittel, og fargen har aldri tittel i enkel form.
  const serier = [2021, 2022, 2023].flatMap((år) => [
    { år, mål_type: "Nivå", verdi_kr: 100 + år - 2021, region_navn: "Øst" },
    { år, mål_type: "Vekst", verdi_kr: 2, region_navn: "Vest" },
  ]);
  assert.deepEqual(await tegn(undefined, serier, { type: "linje", x: "år", y: "verdi_kr", meny: "mål_type" }), []);
  const farge = await tegn(undefined, serier, { type: "stolpe", x: "år", y: "verdi_kr", farge: "region_navn" });
  assert.deepEqual(farge, [FIGURTEKST.v13Enkel("Tittelen på y-aksen", "verdi_kr", "Verdi kr")]);
});

test("forklaring og ruter: rå kolonnenavn i forklaringen og over rutene gir FIGURTEKST.v13", async () => {
  const rader = [2021, 2022, 2023].flatMap((år) => [
    { år, fylke_navn: "Agder", kildeKode: "a1", verdi: 3 },
    { år, fylke_navn: "Troms", kildeKode: "b2", verdi: 4 },
  ]);
  const akser = await tegn(
    { facet: { field: "fylke_navn" }, spec: { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" }, color: { field: "kildeKode" } } } },
    rader,
  );
  assert.deepEqual(akser, [
    FIGURTEKST.v13("Overskriften over rutene", "fylke_navn", "Fylke navn", "facet", false),
    FIGURTEKST.v13("Tittelen på forklaringen", "kildeKode", "Kilde kode", "encoding.color", false),
  ]);
  // Med title: null over rutene og i forklaringen: ingen.
  assert.deepEqual(
    await tegn(
      { facet: { field: "fylke_navn", title: null }, spec: { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" }, color: { field: "kildeKode", title: null } } } },
      rader,
    ),
    [],
  );
});

test("ingen falske advarsler: befolkning, kroner uten enhetsord, vanlige ord, millioner med små tall og eksemplene i ferdigheten", async () => {
  const befolkning = [2015, 2020, 2025].flatMap((år) => [
    { år, kommune: "Oslo", folketall: 650_000 + år, verdi: 5_400_000 + år * 10 },
    { år, kommune: "Bergen", folketall: 280_000 + år, verdi: 5_400_000 + år * 20 },
  ]);
  const vanlige: Record<string, Record<string, unknown>> = {
    befolkning: { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" }, color: { field: "kommune" } } },
    folketall: { mark: "bar", encoding: { x: { field: "kommune", type: "nominal" }, y: { field: "folketall", type: "quantitative", title: "Innbyggere" } } },
    kroner: { mark: "bar", encoding: { x: { field: "kommune", type: "nominal" }, y: { aggregate: "sum", field: "verdi", type: "quantitative", title: "Kroner" } } },
    rader: { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "folketall", type: "quantitative" }, row: { field: "kommune" } } },
  };
  for (const [navn, spes] of Object.entries(vanlige)) assert.deepEqual(await tegn(spes, befolkning), [], navn);
  for (const type of ["linje", "stolpe", "liggende_stolpe", "punkt", "areal"]) {
    assert.deepEqual(await tegn(undefined, befolkning, { type, x: "år", y: "verdi", farge: "kommune" }), [], type);
  }
  assert.deepEqual(await tegn(undefined, befolkning, { type: "histogram", x: "folketall" }), [], "histogram");
  assert.deepEqual(await tegn(undefined, befolkning, { type: "kake", y: "folketall", farge: "kommune" }), [], "kake");
  // Millioner med vanlige tall (3 400 mill. kr), også når kolonnen heter noe med mill.
  const utgifter = [2023, 2024, 2025].map((år, i) => ({ år, beløp_mill: 3_400 + i * 100 }));
  assert.deepEqual(await tegn({ mark: "bar", encoding: { x: { field: "år", type: "ordinal", title: null }, y: { field: "beløp_mill", type: "quantitative", title: "Mill. kr" } } }, utgifter), []);
  // Eksemplene i ferdigheten figurer (full form) har titler eller title: null.
  const skill = fs.readFileSync(path.resolve(import.meta.dirname, "..", "ferdigheter", "figurer", "SKILL.md"), "utf8");
  const eksempler = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>).filter((e) => e.spesifikasjon);
  assert.ok(eksempler.length >= 4);
  const radene = [2023, 2024].flatMap((år) => [
    { år, kvartal: "K1", avdeling: "Helse og omsorg", fravær: 8.1, art: "Lønn", beløp: 120, "andel høyere utdanning": 30, "median inntekt": 520_000, fylke: "Agder", folketall: 310_000 },
    { år, kvartal: "K2", avdeling: "Skole", fravær: 6.2, art: "Drift", beløp: 60, "andel høyere utdanning": 40, "median inntekt": 560_000, fylke: "Troms", folketall: 170_000 },
  ]);
  for (const e of eksempler) assert.deepEqual(await tegn(e.spesifikasjon as Record<string, unknown>, radene), [], String(e.navn));
});

test("svaret fra lag_figur: advarslene står rett etter linjen med antall rader, før visningslinjen", async () => {
  const svar = await lagFigur(
    { navn: "bnp", tittel: "BNP for Fastlands-Norge", beskrivelse: "BNP 2021–2025.", data: { verdier: BNP_RADER }, spesifikasjon: linje({}) },
    { arbeidsmappe: rot, nokkel: "akser-lag-figur" },
  );
  assert.ok(!svar.feil, svar.tekst);
  const linjer = svar.tekst.split("\n");
  assert.equal(linjer[1], "Vega-Lite-figur med 5 rader.");
  assert.equal(linjer[2], FIGURTEKST.v13("Tittelen på y-aksen", BNP, BNP_FORSLAG, "encoding.y", true));
  assert.match(linjer[3]!, /^Tallene på y-aksen er store/);
  assert.equal(linjer[4], "Vis den i svaret med denne linjen:");
  assert.ok(fs.existsSync(path.join(rot, "figurer", "bnp.png")), "figuren lagres (advarsel, ikke feil)");
});

test("sammensatte figurer: et millionfelt i én delfigur gir ingen advarsel om aksen i en annen", async () => {
  const rader = [2021, 2022, 2023].map((år, i) => ({ år, befolkning: 5_400_000 + i * 50_000, kostnad_mill: 300 + i * 10 }));
  const spes = {
    hconcat: [
      { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "befolkning", type: "quantitative", title: "Innbyggere" } } },
      { mark: "line", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "kostnad_mill", type: "quantitative", title: "Mill. kr" } } },
    ],
  };
  const varsler = await tegn(spes, rader);
  assert.ok(!varsler.some((v) => v.includes("store")), varsler.join("\n"));
});
