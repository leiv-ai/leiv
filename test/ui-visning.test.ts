/**
 * Figurer og visninger i grensesnittet: budsjettet for levende rammer,
 * fokusvakten, adressen til rammen, når HTML kjøres, figurkortet etter teksten og søsknene i Filer-raden, menyene i
 * «Lag figur», sammendragsradene i norsk format og `.vl.json` som figur. Alt her er ren TS, uten React og DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { Rammebudsjett, GRENSE, USYNLIG_MS } = await import("../ui/src/visning/budsjett.ts");
const { Fokusregler, MAKS_FORSOK, NYLIG_MS, SKRIVER_MS } = await import("../ui/src/visning/fokusvakt.ts");
const adresse = await import("../ui/src/visning/adresse.ts");
const { skalKjores, valgnokkel } = await import("../ui/src/komponenter/samtale/svar/htmlregler.ts");
const utvalg = await import("../ui/src/komponenter/samtale/svar/utvalg.ts");
const filtyper = await import("../ui/src/filvisning/filtyper.ts");
const figurklient = await import("../ui/src/filvisning/figurklient.ts");
const bygger = await import("../ui/src/filvisning/panel/figurvalg.ts");
const kontroller = await import("../ui/src/filvisning/panel/Tabellkontroller.tsx");
const godkjenning = await import("../ui/src/komponenter/samtale/svar/godkjenningsbilde.ts");

/* =====================================================================
   Budsjettet: 2 i samtalen og 1 i panelet
   ===================================================================== */
function lagBudsjett() {
  let naa = 1_000_000;
  const b = new Rammebudsjett(GRENSE, () => naa);
  const levende = new Map<string, boolean>();
  const meld = (id: string, plass: "samtale" | "panel") => b.meld(id, plass, (l) => levende.set(id, l));
  return { b, levende, meld, tikk: (ms: number) => (naa += ms) };
}

test("budsjett: høyst 2 levende rammer i samtalen og 1 i panelet, i den rekkefølgen de ba om plass", () => {
  const { b, meld } = lagBudsjett();
  for (const id of ["a", "b", "c"]) meld(id, "samtale");
  for (const id of ["p1", "p2"]) meld(id, "panel");
  for (const id of ["a", "b", "c", "p1", "p2"]) b.settSynlig(id, true);
  assert.equal(b.onsk("a"), true);
  assert.equal(b.onsk("b"), true);
  assert.equal(b.onsk("c"), false, "den tredje i samtalen må vente");
  assert.equal(b.onsk("p1"), true);
  assert.equal(b.onsk("p2"), false, "panelet har bare én");
  assert.equal(b.antall("samtale"), 2);
  assert.equal(b.antall("panel"), 1);
  // En usynlig ramme får ikke plass av seg selv.
  b.slipp("a");
  assert.equal(b.levende("c"), true, "den ventende får plassen når en slipper");
});

test("budsjett: en usynlig ramme får ikke plass, og «Start» tar plassen fra den som har vært usynlig lengst", () => {
  const { b, meld, tikk, levende } = lagBudsjett();
  for (const id of ["a", "b", "c"]) meld(id, "samtale");
  b.settSynlig("a", true);
  b.settSynlig("b", true);
  b.onsk("a");
  b.onsk("b");
  // b blir usynlig først, så a. Ingen av dem er fjernet ennå (under 30 s).
  b.settSynlig("b", false);
  tikk(1000);
  b.settSynlig("a", false);
  tikk(1000);
  assert.equal(b.onsk("c"), false, "c er ikke synlig");
  assert.equal(b.start("c"), true, "«Start» får alltid plass");
  assert.equal(levende.get("b"), false, "b har vært usynlig lengst og mister plassen");
  assert.equal(b.levende("a"), true);
  // b ber ikke om plassen igjen av seg selv.
  b.settSynlig("b", true);
  assert.equal(b.levende("b"), false);
});

test("budsjett: «Start» uten usynlige rammer tar plassen fra den som fikk den først, og usynlige i 30 s skal fjernes", () => {
  const { b, meld, tikk } = lagBudsjett();
  for (const id of ["a", "b", "c"]) meld(id, "samtale");
  b.settSynlig("a", true);
  b.onsk("a");
  tikk(10);
  b.settSynlig("b", true);
  b.onsk("b");
  assert.equal(b.start("c"), true);
  assert.equal(b.levende("a"), false, "a fikk plassen først");
  assert.equal(b.levende("b"), true);
  b.settSynlig("b", false);
  tikk(USYNLIG_MS - 1);
  assert.deepEqual(b.utlopte(), []);
  tikk(1);
  assert.deepEqual(b.utlopte(), ["b"]);
});

test("budsjett: en ramme som meldes ut, gir plassen videre", () => {
  const { b, meld } = lagBudsjett();
  const ut = meld("p1", "panel");
  meld("p2", "panel");
  b.settSynlig("p1", true);
  b.settSynlig("p2", true);
  b.onsk("p1");
  b.onsk("p2");
  assert.equal(b.levende("p2"), false);
  ut();
  assert.equal(b.levende("p2"), true);
});

/* =====================================================================
   Fokusvakten
   ===================================================================== */
test("fokusvakt: en ramme som tar fokus uten peker, Tab eller klikk, får fokus tatt tilbake, og stoppes etter tre forsøk", () => {
  let naa = 0;
  const r = new Fokusregler(() => naa);
  assert.deepEqual(r.sjekk(null), { handling: "ingen" });
  assert.deepEqual(r.sjekk("f"), { handling: "tilbake", id: "f", forsok: 1 });
  naa += 100;
  assert.deepEqual(r.sjekk(null), { handling: "ingen" });
  assert.deepEqual(r.sjekk("f"), { handling: "tilbake", id: "f", forsok: 2 });
  assert.deepEqual(r.sjekk("f"), { handling: "stopp", id: "f" });
  assert.equal(MAKS_FORSOK, 3);
  assert.equal(r.erStoppet("f"), true);
  // Stoppet: fokus tas fortsatt tilbake, uten nye forsøk.
  assert.equal(r.sjekk("f").handling, "tilbake");
  // «Bruk visningen»: brukeren slipper rammen til.
  r.frigi("f");
  assert.deepEqual(r.sjekk("f"), { handling: "ingen" });
});

test("fokusvakt: Tab, klikk og peker over rammen slipper fokus inn, og det gjelder til fokus forlater rammen", () => {
  let naa = 0;
  const r = new Fokusregler(() => naa);
  r.tab();
  naa += 200;
  assert.deepEqual(r.sjekk("f"), { handling: "ingen" }, "Tab inn i rammen er lov");
  naa += 5000;
  assert.deepEqual(r.sjekk("f"), { handling: "ingen" }, "fokus brukeren ga, gjelder mens det står i rammen");
  assert.deepEqual(r.sjekk(null), { handling: "ingen" });
  naa += 5000;
  assert.equal(r.sjekk("f").handling, "tilbake", "når fokus har forlatt rammen, må brukeren gi det på nytt");

  r.klikk("g");
  naa += NYLIG_MS - 1;
  assert.deepEqual(r.sjekk("g"), { handling: "ingen" }, "klikk i rammen rett før");

  r.peker("h", true);
  naa += 60_000;
  assert.deepEqual(r.sjekk("h"), { handling: "ingen" }, "pekeren er over rammen");
  r.peker("h", false);
  r.sjekk(null);
  assert.equal(r.sjekk("h").handling, "tilbake");
});

test("fokusvakt: et klikk eller trykk i rammen (aktiv brukerhandling i Leiv) er lov, men ikke mens brukeren skriver i Leiv", () => {
  let naa = 10_000;
  const r = new Fokusregler(() => naa);
  // Brukeren trykker på menyen i figuren: Leiv får en aktiv brukerhandling uten egne taster eller klikk.
  assert.deepEqual(r.sjekk("f", { aktivering: true }), { handling: "ingen" });
  r.sjekk(null);
  // Brukeren skriver i Leiv, og rammen tar fokus: aktiveringen kommer fra tastene, så fokus tas tilbake.
  r.tast();
  naa += 300;
  assert.equal(r.sjekk("f", { aktivering: true }).handling, "tilbake");
  naa += SKRIVER_MS;
  assert.deepEqual(r.sjekk("f", { aktivering: true }), { handling: "ingen" }, "to sekunder etter siste tast");
  r.sjekk(null);
  // Et klikk i Leiv rett før er heller ikke et klikk i rammen.
  r.klikkILeiv();
  naa += 200;
  assert.equal(r.sjekk("g", { aktivering: true }).handling, "tilbake");
  // Pekeren står ved rammen (siste posisjon Leiv så): lov, også mens brukeren skriver.
  r.tast();
  assert.deepEqual(r.sjekk("h", { aktivering: true, pekerVed: true }), { handling: "ingen" });
  // Uten aktiv brukerhandling og uten peker: aldri lov.
  naa += 60_000;
  r.sjekk(null);
  assert.equal(r.sjekk("h").handling, "tilbake");
});

/* =====================================================================
   Adressen til rammen
   ===================================================================== */
const STATUS = { visning: { port: 51234, verter: ["vis.localhost", "localhost", "127.0.0.1"] } };
const VIS = "/vis/figur/eyJvIjoxfQ.c2lnbmF0dXI/bnp.vl.json";

test("adresse: første vert som er et annet nettsted enn Leiv, med visningsporten og temaet", () => {
  assert.equal(adresse.visAdresse(STATUS, VIS, "lys", { egenVert: "127.0.0.1" }), `http://vis.localhost:51234${VIS}?tema=lys`);
  assert.equal(adresse.visAdresse(STATUS, VIS, "mork", { egenVert: "127.0.0.1" }), `http://vis.localhost:51234${VIS}?tema=mork`);
  // Leiv på localhost: vis.localhost er et undernavn (samme nettsted), så 127.0.0.1 brukes.
  assert.equal(adresse.velgVert(STATUS, "localhost"), "127.0.0.1");
  // Husket vert fra en tidligere reserve.
  assert.equal(adresse.velgVert(STATUS, "127.0.0.1", "localhost"), "localhost");
  assert.equal(adresse.velgVert(STATUS, "127.0.0.1", "evil.example"), "vis.localhost", "bare kjente verter huskes");
  assert.equal(adresse.nesteVert(STATUS, "127.0.0.1", "vis.localhost"), "localhost");
  assert.equal(adresse.nesteVert(STATUS, "127.0.0.1", "localhost"), null, "127.0.0.1 er Leiv selv");
});

test("adresse: ingen ramme uten tjener, med ukjente verter eller med en sti som ikke er på visningstjeneren", () => {
  assert.equal(adresse.visAdresse({ visning: null }, VIS, "lys", { egenVert: "127.0.0.1" }), null);
  assert.equal(adresse.visAdresse({ visning: { port: 51234, verter: ["evil.example"] } }, VIS, "lys", { egenVert: "127.0.0.1" }), null);
  for (const vis of [
    undefined,
    "",
    "/api/fil/abc/bnp.png",
    "//evil.example/vis/figur/a/b",
    "/vis/figur/a/b?x=1",
    "/vis/figur/a/b#x",
    "/vis/figur/../../api/okter",
    "/vis/bib/leiv-figur.js",
    "javascript:alert(1)",
    "data:text/html,<script>",
    "blob:http://127.0.0.1/abc",
    "/vis/html/a/b c",
    "/vis/figur/a\\b/c",
  ]) {
    assert.equal(adresse.visAdresse(STATUS, vis, "lys", { egenVert: "127.0.0.1" }), null, String(vis));
  }
  assert.equal(adresse.gyldigVissti("/vis/html/abc.def/side.html", "html"), true);
  assert.equal(adresse.gyldigVissti("/vis/html/abc.def/side.html", "figur"), false);
  for (const port of [0, -1, 70000, 1.5]) assert.equal(adresse.visAdresse({ visning: { port, verter: ["vis.localhost"] } }, VIS, "lys", { egenVert: "127.0.0.1" }), null);
});

test("adresse: verten som virket, huskes i sessionStorage", () => {
  const m = new Map<string, string>();
  const lager = { getItem: (n: string) => m.get(n) ?? null, setItem: (n: string, v: string) => void m.set(n, v) };
  assert.equal(adresse.lesHusketVert(lager), null);
  adresse.huskVert(lager, "localhost");
  assert.equal(m.get("leiv-visvert"), "localhost");
  assert.equal(adresse.lesHusketVert(lager), "localhost");
  adresse.huskVert(lager, "evil.example");
  assert.equal(adresse.lesHusketVert(lager), "localhost");
  const odelagt = { getItem: () => { throw new Error("sperret"); }, setItem: () => { throw new Error("sperret"); } };
  assert.equal(adresse.lesHusketVert(odelagt), null);
  assert.doesNotThrow(() => adresse.huskVert(odelagt, "localhost"));
});

/* =====================================================================
   Når HTML kjøres
   ===================================================================== */
test("skalKjores: aldri utenfor appen, brukerens valg først, ellers bare filer agenten laget og som ikke er endret siden", () => {
  const info = { sti: "bnp.html", storrelse: 3000, endret: "2026-12-01T10:00:00.123Z", gjeldende: true };
  const fraTuren = [{ sti: "bnp.html", storrelse: 3000, endret: "2026-12-01T10:00:00.123Z" }];
  assert.equal(skalKjores(info, fraTuren, false, null), "kilde", "nettleseren");
  assert.equal(skalKjores(info, fraTuren, false, "vis"), "kilde", "nettleseren, også når brukeren valgte Vis");
  assert.equal(skalKjores(info, fraTuren, true, null), "vis");
  assert.equal(skalKjores(info, fraTuren, true, "kilde"), "kilde");
  assert.equal(skalKjores(info, [], true, null), "kilde", "ikke fra samtalen");
  assert.equal(skalKjores(info, [], true, "vis"), "vis", "brukeren trykket Vis");
  assert.equal(skalKjores({ ...info, storrelse: 3001 }, fraTuren, true, null), "kilde", "endret størrelse");
  assert.equal(skalKjores({ ...info, endret: "2026-12-01T10:00:01.123Z" }, fraTuren, true, null), "kilde", "endret siden");
  assert.equal(skalKjores({ ...info, gjeldende: false }, fraTuren, true, null), "kilde", "en annen rot");
  assert.equal(skalKjores({ ...info, sti: "annen.html" }, fraTuren, true, null), "kilde");
  assert.equal(valgnokkel("okt1", { rot: "abcd", sti: "bnp.html", versjon: "v1" }), "leiv-html-vis:okt1:abcd:bnp.html:v1");
});

/* =====================================================================
   Svaret: figurkortet etter teksten og Filer-raden
   ===================================================================== */
const tf = (sti: string, status: "ny" | "endret" = "ny") => ({ sti, navn: sti.split("/").pop()!, storrelse: 100, endret: "2026-12-01T10:00:00.000Z", status });

test("velgFigurkort: figuren agenten laget uten å vise den, høyst én, og ikke når teksten viser den", () => {
  const filer = [tf("figurer/bnp.png"), tf("figurer/bnp.vl.json"), tf("figurer/vekst.vl.json")];
  assert.equal(utvalg.velgFigurkort([], filer)?.sti, "figurer/bnp.vl.json");
  assert.equal(utvalg.velgFigurkort(["figurer/bnp.vl.json"], filer)?.sti, "figurer/vekst.vl.json");
  assert.equal(utvalg.velgFigurkort(["<./figurer/bnp.vl.json>", "figurer/vekst.vl.json"], filer), undefined);
  assert.equal(utvalg.velgFigurkort(["/Users/kari/BNP/figurer/bnp.vl.json", "figurer/VEKST.vl.json"], filer), undefined, "absolutt sti og store bokstaver");
  assert.equal(utvalg.velgFigurkort([], [tf("figurer/bnp.png"), tf("data.json")]), undefined);
});

test("Filer-raden: figurer og HTML-sider som kort står ikke der, heller ikke PNG og SVG med samme stamme", () => {
  const filer = [tf("figurer/bnp.vl.json"), tf("figurer/bnp.png"), tf("figurer/bnp.svg"), tf("figurer/bnp-2.png"), tf("bnp.png"), tf("rapport.docx")];
  const rad = utvalg.filerIRaden(filer, new Set(["figurer/bnp.vl.json"])).map((f) => f.sti);
  assert.deepEqual(rad.sort(), ["bnp.png", "figurer/bnp-2.png", "rapport.docx"].sort());
  assert.deepEqual(utvalg.visningskort(["figurer/bnp.vl.json", "rapport.docx", "<side med mellomrom.html>", "x.HTM", "data.json"]), [
    "figurer/bnp.vl.json",
    "<side med mellomrom.html>",
    "x.HTM",
  ]);
  assert.equal(utvalg.visningsart("figurer/BNP.VL.JSON"), "figur");
  assert.equal(utvalg.visningsart("figurer/bnp.json"), undefined);
  assert.equal(utvalg.visningsart("side.html?x=1"), "html");
  assert.equal(utvalg.visningsart("bnp.png"), undefined);
});

/* =====================================================================
   Filtyper, menyene i «Lag figur» og tallformat
   ===================================================================== */
test("filtyper: .vl.json er en figur («Figur», ikonet med diagrammet), .json er fortsatt kode", () => {
  assert.equal(filtyper.visningFraNavn("figurer/bnp.vl.json"), "figur");
  assert.equal(filtyper.visningFraNavn("BNP.VL.JSON"), "figur");
  assert.equal(filtyper.visningFraNavn("bnp.json"), "kode");
  assert.equal(filtyper.visningFraNavn("vl.json"), "kode", "uten stamme er det ikke en figur");
  assert.equal(filtyper.typenavn("bnp.vl.json"), "Figur");
  assert.deepEqual(filtyper.ikonklasse("bnp.vl.json"), { klasse: "figur", kort: "" });
  assert.equal(filtyper.metalinje({ navn: "bnp.vl.json", storrelse: 4096 }), "Figur · 4 kB");
  assert.equal(figurklient.figurmeta(23), "Figur · 23 rader");
  assert.equal(figurklient.figurmeta(1), "Figur · 1 rad");
  assert.equal(figurklient.figurmeta(25400), "Figur · 25 400 rader");
  assert.equal(figurklient.figurmeta(undefined), "Figur");
});

test("Lag figur: standardvalgene, enkel form og tittelen", () => {
  const kolonner = [
    { navn: "avdeling", type: "tekst" as const, antall: 24, tomme: 0, unike: 6 },
    { navn: "kvartal", type: "tekst" as const, antall: 24, tomme: 0, unike: 4 },
    { navn: "fravær", type: "tall" as const, antall: 24, tomme: 0, sum: 150.1 },
    { navn: "ansatte", type: "tall" as const, antall: 24, tomme: 0, sum: 4960 },
  ];
  const v = bygger.standardvalg(kolonner);
  assert.deepEqual(v, { type: "stolpe", x: "avdeling", y: "fravær", farge: "", sammendrag: "snitt" });
  assert.deepEqual(bygger.enkelFra(v), { type: "stolpe", x: "avdeling", y: "fravær", sammendrag: "snitt" });
  assert.equal(bygger.figurtittel(v), "Fravær etter avdeling");
  assert.deepEqual(bygger.enkelFra({ ...v, farge: "kvartal", sammendrag: "antall" }), { type: "stolpe", x: "avdeling", farge: "kvartal", sammendrag: "antall" });
  assert.equal(bygger.figurtittel({ ...v, sammendrag: "antall" }), "Antall etter avdeling");
  assert.equal(bygger.kanTegnes({ ...v, y: "" }), false);
  assert.equal(bygger.kanTegnes({ ...v, y: "", sammendrag: "antall" }), true);

  const bnp = bygger.standardvalg([
    { navn: "år", type: "arstall", antall: 24, tomme: 0, min: 2014, maks: 2025 },
    { navn: "mål", type: "tekst", antall: 24, tomme: 0, unike: 2 },
    { navn: "verdi", type: "tall", antall: 24, tomme: 0 },
  ]);
  assert.deepEqual(bnp, { type: "linje", x: "år", y: "verdi", farge: "", sammendrag: "" });
  assert.deepEqual(bygger.FIGURTYPER.map(([, t]) => t), ["Stolper", "Liggende stolper", "Linje", "Punkter", "Areal"]);
  assert.deepEqual(bygger.SLA_SAMMEN.map(([, t]) => t), ["Ingen", "Sum", "Snitt", "Antall"]);
});

test("sammendragsradene: norsk tallformat, årstall uten tusenskille, datoer og «6 unike»", () => {
  const nb = (s: string) => s.replace(/[  ]/g, " ").replace(/−/g, "-");
  const t = (k: Parameters<typeof figurklient.sammendragstekst>[0], r: Parameters<typeof figurklient.sammendragstekst>[1]) => nb(figurklient.sammendragstekst(k, r).tekst);
  const fravaer = { navn: "fravær", type: "tall" as const, antall: 24, tomme: 0, sum: 4960.5, snitt: 206.666666, min: -3, maks: 3177.6 };
  assert.equal(t(fravaer, "antall"), "24");
  assert.equal(t(fravaer, "sum"), "4 960,5");
  assert.equal(t(fravaer, "snitt"), "206,67");
  assert.equal(t(fravaer, "min"), "-3");
  assert.equal(t(fravaer, "maks"), "3 177,6");
  const ar = { navn: "år", type: "arstall" as const, antall: 12, tomme: 0, snitt: 2019.5, min: 2014, maks: 2025 };
  assert.equal(t(ar, "min"), "2014");
  assert.equal(t(ar, "maks"), "2025");
  assert.equal(t(ar, "snitt"), "2019,5");
  assert.equal(t(ar, "sum"), "");
  const dato = { navn: "dato", type: "dato" as const, antall: 3, tomme: 0, min: "2025-01-31", maks: "2025-12-31" };
  assert.equal(t(dato, "min"), "31.01.2025");
  assert.equal(t(dato, "maks"), "31.12.2025");
  const tekst = { navn: "avdeling", type: "tekst" as const, antall: 24, tomme: 0, unike: 6 };
  assert.equal(t(tekst, "sum"), "6 unike");
  assert.equal(t(tekst, "snitt"), "");
  assert.equal(t(undefined, "sum"), "");
  assert.deepEqual(figurklient.SAMMENDRAGSRADER.map(([, n]) => n), ["Antall", "Sum", "Snitt", "Min", "Maks"]);
  const rader = kontroller.sammendragsrader({ sti: "x.csv", rader: 24, overskrifter: ["avdeling", "fravær"], kolonner: [tekst, fravaer], merknader: [] }, 3);
  assert.equal(rader?.length, 5);
  assert.equal(rader?.[1].navn, "Sum");
  assert.deepEqual(rader?.[1].celler.map((c) => nb(c.tekst)), ["6 unike", "4 960,5", ""]);
  assert.equal(kontroller.erBokstaver(["A", "B", "C"]), true);
  assert.equal(kontroller.erBokstaver(["avdeling", "B"]), false);
  assert.equal(kontroller.kolonnebokstav(26), "AA");
});

test("figurklient: lesFigur leser tittel, beskrivelse og rader uten prototypen, og verditekst gir norske tall", () => {
  const spes = JSON.stringify({
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    title: { text: "BNP for Fastlands-Norge", subtitle: "Mrd. kr" },
    description: "Nivået stiger.",
    data: { values: [{ år: "2014", verdi: 2690.4, __proto__: { forurenset: true } }, { år: "2015", verdi: -3 }] },
  });
  const f = figurklient.lesFigur(spes)!;
  assert.equal(f.tittel, "BNP for Fastlands-Norge");
  assert.equal(f.undertittel, "Mrd. kr");
  assert.equal(f.beskrivelse, "Nivået stiger.");
  assert.equal(f.rader.length, 2);
  assert.equal(({} as Record<string, unknown>).forurenset, undefined, "ingen endring i Object.prototype");
  assert.equal(figurklient.celle(f.rader[0], "forurenset"), undefined);
  assert.equal(figurklient.celle(f.rader[0], "toString"), undefined);
  assert.deepEqual(f.kolonner, ["år", "verdi"]);
  assert.equal(figurklient.lesFigur("[1,2]"), null);
  assert.equal(figurklient.lesFigur("ikke json"), null);
  assert.equal(figurklient.lesFigur(JSON.stringify({ title: "T", datasets: { a: [{ x: 1 }] } }))?.rader.length, 1);
  const nb = (s: string) => s.replace(/[  ]/g, " ").replace(/−/g, "-");
  assert.equal(nb(figurklient.verditekst(2933).tekst), "2 933");
  assert.equal(nb(figurklient.verditekst(-3.5).tekst), "-3,5");
  assert.equal(figurklient.verditekst(null).tekst, "");
  assert.equal(figurklient.verditekst("<b>x</b>").tekst, "<b>x</b>", "tekst står som tekst (React escaper)");
});

test("godkjenningskortet: bildet vises bare for lag_figur, som PNG-data på høyst 400 000 tegn", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(godkjenning.godkjenningsbilde({ navn: "lag_figur", input: { sti: "figurer/bnp.png", bilde: png } }), png);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "mcp__leiv__lag_figur", input: { bilde: png } }), png);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "skriv_fil", input: { bilde: png } }), undefined);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "lag_figur", input: { bilde: "data:image/svg+xml;base64,PHN2Zz4=" } }), undefined);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "lag_figur", input: { bilde: "https://evil.example/x.png" } }), undefined);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "lag_figur", input: { bilde: `${png}" onerror="x` } }), undefined);
  assert.equal(godkjenning.godkjenningsbilde({ navn: "lag_figur", input: { bilde: png + "A".repeat(400_000) } }), undefined);
  assert.equal(godkjenning.godkjenningsbildeAlt({ input: { sti: "figurer/bnp.png" } }), "Figur: bnp.png");
  assert.equal(godkjenning.godkjenningsbildeAlt({ input: { sti: "figurer/bnp.png", tittel: "BNP" } }), "BNP");
});
