/**
 * Tid i filmene (ui/src/snutt/tid.ts): kurvene, lesetid, skrivetider, pekerens reisetid,
 * kameraets log-zoom og klemming, og scenetider, overganger, kapitler og plakat.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const tid = await import("../ui/src/snutt/tid.ts");
const format = await import("../ui/src/snutt/format.ts");
const {
  KURVER, kurve, clamp, lerp, seg, innUt, frac, hash, hash01, mulberry32, froFraTekst,
  skrivetider, tegnSkrevet, markorSynlig, ordtider, SKRIVING,
  reisetid, ankomst, pekerreise, pekerpunkt, trykkskala, PEKER,
  logZoom, klemKamera, kameraVed, kameraTransform,
  scenetider, sceneVed, overgangFor, overgangsverdier, kapittelVed, stillbildeFor, plakatFor, globaleBildetekster, lesetid,
} = tid;

const naer = (a: number, b: number, eps = 1e-9, tekst?: string) => assert.ok(Math.abs(a - b) <= eps, tekst ?? `${a} ≉ ${b}`);
const FIXTURES = path.join(import.meta.dirname, "fixtures", "snutter");
const les = (navn: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `${navn}.json`), "utf8"));

/* ---------- Kurver ---------- */

test("alle kurver går fra 0 til 1", () => {
  for (const [navn, f] of Object.entries(KURVER)) {
    naer(f(0), 0, 1e-12, `${navn}(0)`);
    naer(f(1), 1, 1e-12, `${navn}(1)`);
  }
});

test("kurvene er monotone (unntatt pop, som går litt forbi)", () => {
  for (const [navn, f] of Object.entries(KURVER)) {
    if (navn === "pop") continue;
    let forrige = -Infinity;
    for (let i = 0; i <= 400; i++) {
      const v = f(i / 400);
      assert.ok(v >= forrige - 1e-12, `${navn} synker ved ${i / 400}`);
      forrige = v;
    }
  }
});

test("pop går 2 % forbi målet og tilbake", () => {
  let maks = 0;
  for (let i = 0; i <= 1000; i++) maks = Math.max(maks, KURVER.pop(i / 1000));
  naer(maks, 1.02, 0.001, `maks ${maks}`);
});

test("kurvene har riktig form: ut er rask først, inn er rask sist, sine og cubic er symmetriske", () => {
  assert.ok(KURVER.ut(0.25) > 0.5 && KURVER.utmyk(0.25) > KURVER.ut(0.25));
  assert.ok(KURVER.inn(0.5) < 0.2);
  for (const navn of ["sine", "cubic", "mjuk"] as const) {
    naer(KURVER[navn](0.5), 0.5, 1e-12, navn);
    naer(KURVER[navn](0.2) + KURVER[navn](0.8), 1, 1e-12, navn);
  }
  // mjuk (smootherstep) har flat start og slutt.
  assert.ok(KURVER.mjuk(0.05) < 0.002);
});

test("kurve() klemmer p og bruker standardkurven", () => {
  assert.equal(kurve("ut", -1), 0);
  assert.equal(kurve("ut", 2), 1);
  assert.equal(kurve(undefined, 0.3), KURVER.cubic(0.3));
  assert.equal(kurve(undefined, 0.3, "lin"), 0.3);
});

test("clamp, lerp, frac, seg og innUt", () => {
  assert.equal(clamp(2), 1);
  assert.equal(clamp(-1), 0);
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  naer(frac(-0.25), 0.75);
  assert.equal(seg(5, 4, 6), 0.5);
  assert.equal(seg(3, 4, 6), 0);
  assert.equal(seg(7, 4, 6), 1);
  assert.equal(seg(4, 4, 4), 1);
  assert.equal(innUt(1, 0, 10, 2, 2), 0.5);
  assert.equal(innUt(5, 0, 10, 2, 2), 1);
  assert.equal(innUt(9.5, 0, 10, 2, 2), 0.25);
  assert.equal(innUt(11, 0, 10, 2, 2), 0);
});

/* ---------- Lesetid ---------- */

test("lesetid er 1 s + ord/3, minst 2,5 s (samme funksjon i tid.ts og format.ts)", () => {
  assert.equal(lesetid, format.lesetid);
  assert.equal(lesetid(""), 2.5);
  assert.equal(lesetid("Ett to tre."), 2.5);
  naer(lesetid("En to tre fire fem."), 1 + 5 / 3);
  naer(lesetid("en to tre fire fem seks sju åtte"), 1 + 8 / 3);
  naer(lesetid("en  to\ttre\nfire fem seks sju åtte ni ti elleve tolv"), 5);
});

/* ---------- Deterministisk tilfeldighet ---------- */

test("hash, mulberry32 og froFraTekst gir samme svar hver gang", () => {
  assert.equal(hash(42), hash(42));
  assert.notEqual(hash(42), hash(43));
  for (let i = 0; i < 100; i++) {
    const h = hash(i);
    assert.ok(Number.isInteger(h) && h >= 0 && h < 2 ** 32);
    assert.ok(hash01(i) >= 0 && hash01(i) < 1);
  }
  const a = mulberry32(1928);
  const b = mulberry32(1928);
  const fa = Array.from({ length: 5 }, a);
  assert.deepEqual(fa, Array.from({ length: 5 }, b));
  assert.ok(fa.every((x) => x >= 0 && x < 1));
  assert.equal(froFraTekst("app"), froFraTekst("app"));
  assert.notEqual(froFraTekst("app"), froFraTekst("ark"));
});

/* ---------- Skriving og strøm ---------- */

test("skrivetider er deterministiske og stigende, og første tegn kommer straks", () => {
  const t1 = skrivetider("Lag et referat fra møtet.", 18, 7);
  const t2 = skrivetider("Lag et referat fra møtet.", 18, 7);
  assert.deepEqual(t1, t2);
  assert.notDeepEqual(t1, skrivetider("Lag et referat fra møtet.", 18, 8));
  assert.equal(t1.length, Array.from("Lag et referat fra møtet.").length);
  assert.equal(t1[0], 0);
  for (let i = 1; i < t1.length; i++) assert.ok(t1[i] > t1[i - 1]);
});

test("skrivetider: riktig snittfart og jitter innenfor ±35 %", () => {
  const tekst = "a".repeat(801);
  for (const fart of [12, 18, 30]) {
    const t = skrivetider(tekst, fart, 3);
    const snitt = t[t.length - 1] / (t.length - 1);
    naer(snitt, 1 / fart, (1 / fart) * 0.04, `fart ${fart}: snitt ${snitt}`);
    for (let i = 1; i < t.length; i++) {
      const d = t[i] - t[i - 1];
      assert.ok(d >= (1 / fart) * (1 - SKRIVING.jitter) - 1e-12 && d <= (1 / fart) * (1 + SKRIVING.jitter) + 1e-12);
    }
  }
  // Standardfart 18 tegn/s.
  assert.deepEqual(skrivetider("abc"), skrivetider("abc", 18, 0));
});

test("skrivetider: pause etter skilletegn og litt ekstra før mellomrom", () => {
  const maks = (1 / 18) * (1 + SKRIVING.jitter);
  const min = (1 / 18) * (1 - SKRIVING.jitter);
  const t = skrivetider("ab.cd", 18, 1);
  assert.ok(t[3] - t[2] >= min + SKRIVING.skilletegn - 1e-12, "pause etter punktum");
  const m = skrivetider("ab cd", 18, 1);
  assert.ok(m[2] - m[1] >= min + SKRIVING.mellomrom - 1e-12 && m[2] - m[1] <= maks + SKRIVING.mellomrom + 1e-12, "mellomrom");
  assert.ok(m[3] - m[2] <= maks + 1e-12, "ingen pause etter mellomrommet");
});

test("tegnSkrevet og markøren", () => {
  const t = skrivetider("Hei der", 10, 0);
  assert.equal(tegnSkrevet(t, -0.1), 0);
  assert.equal(tegnSkrevet(t, 0), 1);
  assert.equal(tegnSkrevet(t, 100), 7);
  assert.equal(tegnSkrevet(t, t[3]), 4);
  assert.equal(markorSynlig(0.2), true);
  assert.equal(markorSynlig(SKRIVING.markorHold + 0.1), true);
  assert.equal(markorSynlig(SKRIVING.markorHold + SKRIVING.markorPeriode * 0.75), false);
});

test("ordtider: ett tidspunkt per ord, stigende, og 0 ord/s gir alt med en gang", () => {
  const t = ordtider("Referatet er lagret i Møter.", 14, 2);
  assert.equal(t.length, 5);
  assert.equal(t[0], 0);
  for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1]);
  assert.deepEqual(ordtider("a b c", 0), [0, 0, 0]);
  const lang = ordtider("ord ".repeat(401), 14, 5);
  naer(lang[400] / 400, 1 / 14, (1 / 14) * 0.04);
});

/* ---------- Pekeren ---------- */

test("reisetid: 0,45 s + avstand/2400, mellom 0,5 og 1,1 s", () => {
  assert.equal(reisetid(0), 0.5);
  naer(reisetid(240), 0.55);
  naer(reisetid(1200), 0.95);
  assert.equal(reisetid(2400), 1.1);
  assert.equal(reisetid(-1200), reisetid(1200));
});

test("ankomst og pekerreise: klikket kommer 0,25 s etter at pekeren er framme, og reisen starter så sent som mulig", () => {
  assert.equal(ankomst({ t: 5, handling: "klikk" }), 5 - PEKER.forsprang);
  assert.equal(ankomst({ t: 5 }), 5);
  const r = pekerreise(1, 4.75, 1200);
  naer(r.start, 4.75 - 0.95);
  assert.equal(r.slutt, 4.75);
  // For lite tid: reisen starter ved forrige nøkkel.
  assert.deepEqual(pekerreise(4.5, 4.75, 1200), { start: 4.5, slutt: 4.75 });
});

test("pekerbanen er en bue som starter og slutter i punktene", () => {
  const a: [number, number] = [100, 500];
  const b: [number, number] = [1100, 500];
  assert.deepEqual(pekerpunkt(a, b, 0), a);
  assert.deepEqual(pekerpunkt(a, b, 1), b);
  const midt = pekerpunkt(a, b, 0.5, 1);
  naer(midt[0], 600, 1e-9);
  // Kontrollpunktet ligger 8 % av avstanden til siden; kurven når halvparten av det på midten.
  naer(midt[1], 500 + 1000 * PEKER.bue / 2, 1e-9);
  naer(pekerpunkt(a, b, 0.5, -1)[1], 500 - 1000 * PEKER.bue / 2, 1e-9);
});

test("trykket: 0,86 ved klikket og 1 utenfor", () => {
  naer(trykkskala(5, 5), PEKER.trykkSkala);
  assert.equal(trykkskala(4, 5), 1);
  assert.equal(trykkskala(5.5, 5), 1);
  const halv = trykkskala(5.1, 5);
  assert.ok(halv > PEKER.trykkSkala && halv < 1);
});

/* ---------- Kameraet ---------- */

test("log-zoom: jevn opplevd fart mellom to zoomnivåer", () => {
  assert.equal(logZoom(1, 1.6, 0), 1);
  naer(logZoom(1, 1.6, 1), 1.6, 1e-12);
  naer(logZoom(1, 1.6, 0.5), Math.sqrt(1.6), 1e-12);
  naer(logZoom(1, 1.44, 0.5), 1.2, 1e-12);
});

test("klemming: scenekanten vises aldri", () => {
  assert.deepEqual(klemKamera({ x: 100, y: 100, zoom: 1 }), { x: 960, y: 540, zoom: 1 });
  const k = klemKamera({ x: 0, y: 2000, zoom: 1.6 });
  naer(k.x, 960 / 1.6);
  naer(k.y, 1080 - 540 / 1.6);
  assert.deepEqual(klemKamera({ x: 900, y: 500, zoom: 1.5 }), { x: 900, y: 500, zoom: 1.5 });
  assert.equal(klemKamera({ x: 900, y: 500, zoom: 0.8 }).zoom, 1);
});

test("kameraVed: før, mellom og etter nøklene, og hopp i redusert modus", () => {
  const nokler = [
    { t: 1, x: 960, y: 540, zoom: 1 },
    { t: 3, x: 1200, y: 600, zoom: 1.44 },
  ];
  assert.deepEqual(kameraVed([], 2), { x: 960, y: 540, zoom: 1 });
  assert.deepEqual(kameraVed(nokler, 0), { x: 960, y: 540, zoom: 1 });
  assert.deepEqual(kameraVed(nokler, 5), { x: 1200, y: 600, zoom: 1.44 });
  const midt = kameraVed(nokler, 2);
  naer(midt.x, 1080, 1e-9);
  naer(midt.zoom, 1.2, 1e-9);
  const kvart = kameraVed(nokler, 1.5);
  naer(kvart.x, 960 + 240 * KURVER.cubic(0.25), 1e-9);
  const lin = kameraVed([nokler[0], { ...nokler[1], kurve: "lin" as const }], 1.5);
  naer(lin.x, 1020, 1e-9);
  assert.deepEqual(kameraVed(nokler, 1.9, true), { x: 960, y: 540, zoom: 1 });
  assert.deepEqual(kameraVed(nokler, 2.1, true), { x: 1200, y: 600, zoom: 1.44 });
});

test("kameraTransform plasserer fokuspunktet midt i bildet", () => {
  assert.equal(kameraTransform({ x: 960, y: 540, zoom: 1 }), "translate(0.00px, 0.00px) scale(1.0000)");
  assert.equal(kameraTransform({ x: 1200, y: 600, zoom: 1.5 }), "translate(-840.00px, -360.00px) scale(1.5000)");
});

/* ---------- Scener, overganger og kapitler ---------- */

test("scenetider: scenene følger hverandre, og sceneVed finner riktig scene", () => {
  const s = les("oppdrag-og-godkjenning");
  const tider = scenetider(s.scener);
  assert.equal(tider[0].start, 0);
  for (let i = 1; i < tider.length; i++) assert.equal(tider[i].start, tider[i - 1].slutt);
  naer(tider[tider.length - 1].slutt, s.varighet, 0.01);
  assert.equal(sceneVed(tider, 0), 0);
  assert.equal(sceneVed(tider, tider[1].start), 1);
  assert.equal(sceneVed(tider, tider[1].start - 0.01), 0);
  assert.equal(sceneVed(tider, 9999), tider.length - 1);
});

test("overganger: kutt først, gardin mellom natt og flate, ellers via 0,4 s", () => {
  assert.deepEqual(overgangFor({ bakgrunn: "natt" }), { type: "kutt", varighet: 0 });
  assert.deepEqual(overgangFor({}, { bakgrunn: "natt" }), { type: "gardin", varighet: 0.8 });
  assert.deepEqual(overgangFor({ bakgrunn: "natt" }, {}), { type: "gardin", varighet: 0.8 });
  assert.deepEqual(overgangFor({}, { bakgrunn: "flate" }), { type: "via", varighet: 0.4 });
  assert.deepEqual(overgangFor({ overgang: { type: "skyv" } }, {}), { type: "skyv", varighet: 0.4 });
  assert.deepEqual(overgangFor({ overgang: { type: "ton", varighet: 1 } }, {}), { type: "ton", varighet: 1 });
});

test("overgangsverdier: via toner ut 0–42 % og inn 30–100 %, uten dobbelteksponering", () => {
  assert.deepEqual(overgangsverdier("via", 0), { gammel: 1, ny: 0, nyY: 0 });
  assert.equal(overgangsverdier("via", 0.42).gammel, 0);
  assert.equal(overgangsverdier("via", 0.3).ny, 0);
  assert.equal(overgangsverdier("via", 1).ny, 1);
  assert.deepEqual(overgangsverdier("kutt", 0.5), { gammel: 0, ny: 1, nyY: 0 });
  assert.equal(overgangsverdier("skyv", 0).nyY, 24);
  assert.equal(overgangsverdier("skyv", 1).nyY, 0);
  assert.equal(overgangsverdier("gardin", 1).gardin, 1);
  naer(overgangsverdier("ton", 0.5).ny, 0.5);
});

test("kapitler, stillbilder og plakat", () => {
  const s = les("oppdrag-og-godkjenning");
  assert.equal(kapittelVed(s.kapitler, 0), 0);
  assert.equal(kapittelVed(s.kapitler, 16), 1);
  assert.equal(kapittelVed(s.kapitler, 69), s.kapitler.length - 1);
  // Oppgitt stillbilde brukes som det er.
  assert.equal(stillbildeFor(s, 0), s.kapitler[0].stillbilde);
  // Ellers midt i den siste bildeteksten som starter i kapitlet.
  const uten = { ...s, kapitler: s.kapitler.map((k: { start: number; tittel: string }) => ({ start: k.start, tittel: k.tittel })) };
  const bt = globaleBildetekster(uten).filter((b) => b.fra >= uten.kapitler[0].start && b.fra < uten.kapitler[1].start);
  const siste = bt[bt.length - 1];
  assert.equal(stillbildeFor(uten, 0), (siste.fra + Math.min(siste.til, uten.kapitler[1].start)) / 2);
  for (let i = 0; i < uten.kapitler.length; i++) {
    const still = stillbildeFor(uten, i);
    assert.ok(still >= uten.kapitler[i].start && still < (uten.kapitler[i + 1]?.start ?? uten.varighet));
  }
  assert.equal(plakatFor(s), 4.5);
  assert.equal(plakatFor({ ...s, plakat: undefined }), 4.5);
  assert.equal(plakatFor({ scener: [{ id: "a", varighet: 3, alt: "x", elementer: [] }] }), 0);
});
