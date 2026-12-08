/**
 * Motorens kjerne uten nettleser: omslag (inn/ut, flytt, gardin), kamera, pekerbanen, tekstsporet,
 * natthimmelen, regionene og tekst- og regiprimitivene, bygget med react-dom/server.
 * Determinismen og kontaktarket testes i nettleseren i snutt-determinisme.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Ikoner.tsx er kompilert med klassisk JSX i tsx (uten jsxRuntime-linjen), så React må finnes globalt.
(globalThis as { React?: unknown }).React = React;

const rot = path.resolve(import.meta.dirname, "..");
const O = await import("../ui/src/snutt/omslag.ts");
const K = await import("../ui/src/snutt/kamera.ts");
const P = await import("../ui/src/snutt/peker.ts");
const T = await import("../ui/src/snutt/tekstspor.ts");
const R = await import("../ui/src/snutt/regioner.ts");
const N = await import("../ui/src/snutt/natt.ts");
const reg = await import("../ui/src/snutt/primitiv.ts");
const tekst = await import("../ui/src/snutt/primitiver/tekst.tsx");
const regi = await import("../ui/src/snutt/primitiver/regi.tsx");
import type { Element, Snutt } from "../ui/src/snutt/format.ts";

const naer = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

/* ---------- Omslag ---------- */

test("elementtider: uten til står elementet ut scenen og har ingen ut-bevegelse", () => {
  const t = O.elementtider({ fra: 1 }, { inn: { type: "ton" }, ut: { type: "ton" } }, 10);
  assert.equal(t.fra, 1);
  assert.equal(t.til, Infinity);
  assert.equal(t.ut, null);
  const t2 = O.elementtider({ fra: 1, til: 10 }, { inn: "ingen", ut: { type: "ton" } }, 10);
  assert.equal(t2.til, Infinity, "til lik scenens slutt regnes som ut scenen");
  const t3 = O.elementtider({ til: 5, inn: "ingen" }, { inn: { type: "glid" }, ut: { type: "ton" } }, 10);
  assert.equal(t3.inn, null);
  assert.deepEqual(t3.ut, { type: "ton" });
});

test("omslagVed: skjult før fra og etter til, glid fra under og i ro etter inngangen", () => {
  const tider = O.elementtider({ fra: 2, til: 6 }, { inn: { type: "glid", avstand: 10, varighet: 0.35 }, ut: { type: "ton", varighet: 0.25 } }, 10);
  assert.equal(O.omslagVed(1.9, tider), null);
  assert.equal(O.omslagVed(6.01, tider), null);
  assert.equal(O.omslagVed(2, tider), null, "helt usynlig i starten av inngangen");
  const like = O.omslagVed(2.001, tider)!;
  assert.ok(like.y > 9.9 && like.opacity < 0.02, "glid starter 10 sp under og nesten usynlig");
  const midt = O.omslagVed(4, tider)!;
  assert.ok(O.iRo(midt));
  const ut = O.omslagVed(5.9, tider)!;
  assert.ok(ut.opacity < 0.5 && ut.opacity > 0);
});

test("omslagVed: redusert bevegelse gir bare toning, og uskarphet bare der den er bedt om", () => {
  const tider = O.elementtider({}, { inn: { type: "loft", avstand: 40, varighet: 0.8 }, ut: "ingen" }, 10);
  const v = O.omslagVed(0.2, tider, false, true)!;
  assert.ok(v.y > 0 && v.skala < 1 && v.blur > 0);
  const r = O.omslagVed(0.2, tider, true, true)!;
  assert.equal(r.y, 0);
  assert.equal(r.skala, 1);
  assert.equal(r.blur, 0);
  assert.equal(O.omslagVed(0.2, tider, false, false)!.blur, 0);
});

test("omslagVed: «tegn» avdukes fra venstre med clip-path", () => {
  const tider = O.elementtider({}, { inn: { type: "tegn", varighet: 0.5 }, ut: "ingen" }, 10);
  assert.match(O.omslagVed(0.1, tider)!.klipp!, /^inset\(0 \d+(\.\d+)?% 0 0\)$/);
  assert.equal(O.omslagVed(1, tider)!.klipp, undefined);
});

test("flytt: uniform skala, sentrert i målboksen, og interpolert med kurven", () => {
  const fra: [number, number, number, number] = [100, 100, 800, 400];
  const til: [number, number, number, number] = [1000, 100, 400, 400];
  const v = R.flyttVerdier(fra, til);
  naer(v.skala, 0.5);
  naer(100 + v.tx, 1000); // skalert bredde 400 fyller målet
  naer(100 + v.ty + (400 - 200) / -2 + 100, 100 + 100); // sentrert i høyden
  const n = [{ t: 2, plass: til, varighet: 1, kurve: "lin" as const }];
  assert.equal(O.flyttVed(1, fra, n), null);
  const midt = O.flyttVed(2.5, fra, n)!;
  naer(midt.skala, 0.75);
  assert.deepEqual(O.flyttVed(5, fra, n), v);
  assert.match(O.omslagTransform(O.HVILE, fra, v), /^translate\(.+\) scale\(0\.50000\)$/);
  assert.equal(O.omslagTransform(O.HVILE, fra, null), "none");
});

test("gardin: natt faller ovenfra, flaten stiger nedenfra, ferdig gir ingen maske", () => {
  assert.match(O.gardinMaske(0, true), /^linear-gradient\(180deg, #000 -14\.00%, rgba\(0, 0, 0, 0\) 0\.00%\)$/);
  assert.match(O.gardinMaske(0.5, false), /^linear-gradient\(0deg/);
  assert.equal(O.gardinMaske(1, true), "none");
});

/* ---------- Kamera ---------- */

test("kamera: matrisen, smal justering og omvendt avbildning", () => {
  const m = K.verdensmatrise({ x: 960, y: 540, zoom: 1 });
  assert.deepEqual(m, { s: 1, tx: 0, ty: 0 });
  assert.equal(K.matriseTransform(m), "none");
  const z = K.verdensmatrise({ x: 600, y: 400, zoom: 1.4 });
  const [sx, sy] = K.tilSkjerm(z, 600, 400);
  naer(sx, 960);
  naer(sy, 540);
  const smal = K.verdensmatrise({ x: 960, y: 540, zoom: 1 }, true);
  naer(smal.s, 1.1);
  const [vx, vy] = K.tilVerden(smal, ...K.tilSkjerm(smal, 123, 456));
  naer(vx, 123);
  naer(vy, 456);
  const malt = K.maalKamera([{ t: 0 }, { t: 2, mal: "app.send", zoom: 1.3 }, { t: 4, fokus: [100, 100] }], () => [1500, 800]);
  assert.deepEqual(malt.map((n) => [n.x, n.y, n.zoom]), [[960, 540, 1], [1500, 800, 1.3], [100, 100, 1]]);
});

/* ---------- Pekeren ---------- */

test("peker: reisen starter så sent som mulig og er framme 0,25 s før klikket", () => {
  const b = P.lagPekerbane([{ t: 3, mal: "a", handling: "klikk" }], [[400, 300]], [1480, 780]);
  const r = b.reiser[0]!;
  naer(r.slutt, 2.75);
  const avstand = Math.hypot(1080, 480);
  naer(r.start, 2.75 - Math.min(1.1, Math.max(0.5, 0.45 + avstand / 2400)));
  // Usynlig før, tonet inn rett før reisen.
  assert.equal(P.pekerVed(b, 0.5).synlig, 0);
  assert.ok(P.pekerVed(b, r.start).synlig > 0.99);
  const ved = P.pekerVed(b, 2.8);
  naer(ved.x, 400, 1.2);
  naer(ved.y, 300, 1.2);
  // Trykket: skala under 1 rundt klikket, og krusning etter.
  assert.ok(P.pekerVed(b, 3).skala < 0.9);
  assert.equal(P.pekerVed(b, 3.5).skala, 1);
  assert.equal(P.pekerVed(b, 3.1).krusninger.length, 1);
  assert.equal(P.pekerVed(b, 3.1).trykket, 0);
  assert.equal(P.pekerVed(b, 3.5).hviler, 0);
  assert.deepEqual(P.klikktider(b), [{ t: 3, i: 0 }]);
});

test("peker: skjul toner ut på 0,3 s, og neste nøkkel toner inn igjen fra der den var", () => {
  const b = P.lagPekerbane(
    [
      { t: 1, mal: "a", handling: "klikk" },
      { t: 2, handling: "skjul" },
      { t: 6, mal: "b", handling: "klikk" },
    ],
    [[500, 500], null, [900, 500]],
  );
  assert.ok(P.pekerVed(b, 2.1).synlig < 1 && P.pekerVed(b, 2.1).synlig > 0);
  assert.equal(P.pekerVed(b, 2.4).synlig, 0);
  assert.equal(P.pekerVed(b, 4).synlig, 0);
  const r = b.reiser[2]!;
  assert.deepEqual(r.fra, [500, 500]);
  assert.ok(P.pekerVed(b, r.start + 0.01).synlig > 0.9);
});

test("peker: dobbeltklikk gir to trykk, og tips vises 0,5 s etter ankomst ved svev", () => {
  const b = P.lagPekerbane(
    [
      { t: 1, mal: "a", handling: "dobbeltklikk" },
      { t: 3, mal: "b", tips: "Sky – sendes til Anthropic" },
      { t: 6, mal: "c", handling: "klikk" },
    ],
    [[500, 500], [800, 500], [900, 700]],
  );
  assert.deepEqual(b.trykk.map((x) => x.t), [0.8, 1, 6]);
  assert.equal(P.pekerVed(b, 3.2).tips, null);
  assert.equal(P.pekerVed(b, 3.8).tips?.tekst, "Sky – sendes til Anthropic");
  assert.equal(P.pekerVed(b, 6.2).tips, null);
});

test("peker: filkortet følger pekeren fra grip til slipp og krymper inn i målet", () => {
  const b = P.lagPekerbane(
    [
      { t: 1, mal: "fil", handling: "grip", objekt: { fil: "notater.docx", antall: 4 } },
      { t: 3, mal: "felt", handling: "slipp" },
    ],
    [[300, 300], [1200, 600]],
  );
  assert.equal(P.pekerVed(b, 0.5).grip, null);
  const g = P.pekerVed(b, 2)!.grip!;
  assert.equal(g.fil, "notater.docx");
  assert.equal(g.antall, 4);
  assert.ok(g.opacity > 0.99);
  assert.ok(P.pekerVed(b, 2).skala < 0.9, "knappen holdes nede mens det dras");
  const slipp = P.pekerVed(b, 3.2)!.grip!;
  assert.ok(slipp.skala < 1 && slipp.opacity < 1);
  assert.equal(P.pekerVed(b, 3.5).grip, null);
});

test("peker: samme t gir samme tilstand (ren funksjon)", () => {
  const b = P.lagPekerbane([{ t: 2, mal: "a", handling: "klikk" }, { t: 5, mal: "b" }], [[100, 100], [700, 300]]);
  for (const t of [0, 1.3, 2, 2.05, 3.3, 4.9, 7]) assert.deepEqual(P.pekerVed(b, t), P.pekerVed(b, t));
});

/* ---------- Tekstsporet ---------- */

const enkel = (elementer: Element[], alt: Snutt["scener"][number]["alt"] = "Bilde."): Pick<Snutt, "scener" | "kapitler"> => ({
  kapitler: [{ start: 0, tittel: "Én" }, { start: 8, tittel: "To" }],
  scener: [
    { id: "a", varighet: 5, alt: "Tittel.", elementer: [{ type: "tittelkort", tittel: "Fra notater til referat", undertittel: "Oppdrag og resultat." }] },
    { id: "b", varighet: 10, alt, elementer },
  ],
});
const teksterFor = (e: Element) => (reg.hentPrimitiv(e.type) as { tekster?: (x: Element) => [] } | undefined)?.tekster?.(e);

test("bildetekster: den forrige kortes inn, så det er 0,2 s pause før neste", () => {
  const a = { type: "bildetekst", fra: 1, til: 4.2, tekst: "Én." } as Element;
  const b = { type: "bildetekst", fra: 4.1, til: 8, tekst: "To." } as Element;
  const m = T.bildetekstTider([a, b], 10);
  naer(m.get(a)!.til, 3.9);
  naer(m.get(b)!.til, 8);
});

test("tekstsporet: global tid, aktiv tekst, transkripsjon og WebVTT", () => {
  const snutt = enkel(
    [
      { type: "bildetekst", fra: 1, til: 4, tekst: "Skriv oppdraget med dine egne ord." },
      { type: "utsagn", fra: 5, til: 9, tekst: "Du bestemmer.", under: "Tillat eller Avslå." },
    ],
    [{ t: 0, tekst: "Leiv-vinduet." }, { t: 5, tekst: "Stor tekst." }],
  );
  const liste = T.samleTekster(snutt, teksterFor);
  assert.deepEqual(liste.map((x) => [x.t, x.til, x.rolle]), [[0, 5, "tittel"], [6, 9, "bildetekst"], [10, 14, "utsagn"]]);
  assert.equal(liste[0].tekst, "Fra notater til referat. Oppdrag og resultat.");
  assert.equal(T.aktivTekst(liste, 7), "Skriv oppdraget med dine egne ord.");
  assert.equal(T.aktivTekst(liste, 9.5), null);
  assert.equal(T.aktivTekst(liste, 12), "Du bestemmer. Tillat eller Avslå.");
  const tr = T.lagTranskripsjon(snutt, liste);
  assert.deepEqual(tr.kapitler.map((k) => k.tittel), ["Én", "To"]);
  assert.deepEqual(tr.kapitler[0].biter.slice(0, 3).map((b) => b.rolle), ["alt", "tekst", "alt"]);
  assert.equal(tr.kapitler[1].biter[0].tekst, "Stor tekst.");
  const vtt = T.lagVtt(liste);
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> 00:00:05\.000\nFra notater til referat\./);
  assert.match(vtt, /00:00:06\.000 --> 00:00:09\.000\nSkriv oppdraget/);
  assert.equal(T.klokkeslett(70), "1:10");
});

/* ---------- Natthimmelen ---------- */

test("natthimmelen: rolig bevegelse innenfor grensene, og bildene finnes", () => {
  for (let t = 0; t < 20; t += 0.37) {
    const [a, b] = N.nordlysVed(t);
    assert.ok(a >= 0 && a <= 1 && b >= 0 && b <= 1);
    const s = N.stjerneVed(t, 7, -2);
    assert.ok(s >= 0.2 - 1e-9 && s <= 0.95 + 1e-9);
  }
  // Synlig endring på et tittelkort (5 s), men langsom: høyst 0,25 per sekund.
  const [a0, b0] = N.nordlysVed(0);
  const [a5, b5] = N.nordlysVed(5);
  assert.ok(Math.abs(a5 - a0) > 0.2 || Math.abs(b5 - b0) > 0.2);
  for (let t = 0; t < 10; t += 0.5) assert.ok(Math.abs(N.nordlysVed(t + 1)[0] - N.nordlysVed(t)[0]) < 0.36);
  for (const src of [...N.nattBilder(1600), ...N.nattBilder(2560)]) assert.ok(fs.existsSync(new URL(src)), src);
});

/* ---------- Regioner ---------- */

test("regioner: tekstlaget har faste bokser, ukjente plasser faller tilbake til midt", () => {
  assert.deepEqual(R.boksFor("bildetekst", "venstre"), R.TEKSTLAGBOKS.bildetekst);
  assert.deepEqual(R.boksFor("leivVindu", undefined), [160, 40, 1600, 864]);
  assert.deepEqual(R.boksFor("tekst", "hoyre"), [984, 96, 840, 760]);
  assert.deepEqual(R.boksFor("tekst", [10, 20, 30, 40]), [10, 20, 30, 40]);
  assert.deepEqual(R.boksFor("tekst", "ukjent" as never), [360, 96, 1200, 760]);
  assert.equal(R.utenforScenen([0, 0, 1920, 1080]), 0);
  assert.equal(R.utenforScenen([1800, 0, 300, 100]), 180);
  assert.ok(R.innenfor([10, 10], [0, 0, 5, 5], 5));
});

/* ---------- Primitivene ---------- */

const A1 = ["tittelkort", "sluttkort", "personkort", "tidshopp", "bildetekst", "utsagn", "tekst", "ikon", "steg", "sjekkliste", "stempel", "gruppe", "utheving", "pil"];

test("registeret har alle tekst- og regiprimitivene", () => {
  void tekst;
  void regi;
  for (const t of A1) assert.ok(reg.hentPrimitiv(t as never), t);
});

function bygg(e: Element, over: Partial<Parameters<typeof reg.enkelByggekontekst>[0]> = {}) {
  const k = reg.enkelByggekontekst(over);
  const p = reg.hentPrimitiv(e.type) as unknown as { bygg: (e: Element, k: unknown) => { node: React.ReactNode; tegn: (t: number, tk: unknown) => void } };
  const b = p.bygg(e, k);
  return { html: renderToStaticMarkup(b.node as React.ReactElement), k, b };
}

test("tittelkort: overtittel og teller fra spilleren, anker «tittel», ordmerke", () => {
  const { html } = bygg({ type: "tittelkort", tittel: "Fra notater til referat", undertittel: "Oppdrag." }, { overtittel: "1 · Kom i gang", teller: "Film 1 av 2" });
  assert.match(html, /1 · Kom i gang · Film 1 av 2/);
  assert.match(html, /data-anker="tittel"/);
  assert.match(html, /Oppdrag\./);
  assert.match(html, /class="sn-ordmerke"/);
});

test("sluttkort: standard oppfordring, tom oppfordring og punkter med ankere", () => {
  assert.match(bygg({ type: "sluttkort", tekst: "Les før du godkjenner." }).html, /Prøv selv i øvelsen\./);
  const { html } = bygg({ type: "sluttkort", tekst: "Kontroller ett tall.", oppfordring: "", punkter: ["Les", "Spør"] });
  assert.doesNotMatch(html, /Prøv selv/);
  assert.match(html, /data-anker="punkt:0"/);
  assert.match(html, /data-anker="punkt:1"/);
  const tk = (reg.hentPrimitiv("sluttkort") as { tekster: (e: Element) => { tekst: string; rolle: string }[] }).tekster({ type: "sluttkort", tekst: "Les før du godkjenner", punkter: ["Les"] } as Element);
  assert.deepEqual(tk.map((x) => [x.tekst, x.rolle]), [["Les før du godkjenner. Prøv selv i øvelsen.", "tittel"], ["Les", "punkt"]]);
});

test("personkort: initialer, «(oppdiktet)» og anker «kort»", () => {
  const { html } = bygg({ type: "personkort", navn: "Tor Eide", rolle: "Utvalgssekretær, Fjordvik kommune" });
  assert.match(html, />TE</);
  assert.match(html, /Utvalgssekretær, Fjordvik kommune \(oppdiktet\)/);
  assert.match(html, /data-anker="kort"/);
});

test("tidshopp: klokka går alltid framover, minuttviseren høyst to runder", () => {
  assert.equal(tekst.lesKlokke("16.00"), 960);
  assert.equal(tekst.lesKlokke("7:30"), 450);
  assert.equal(tekst.lesKlokke("25.00"), null);
  const start = tekst.viservinkler(960, 450, 0);
  const slutt = tekst.viservinkler(960, 450, 1);
  assert.equal(start.minutt, 0);
  assert.equal(((slutt.minutt % 360) + 360) % 360, 180, "minuttviseren står på 30");
  assert.ok(slutt.minutt - start.minutt <= 3 * 360);
  naer(((slutt.time % 360) + 360) % 360, (7.5 % 12) * 30);
  assert.ok(slutt.time > start.time);
  const { k } = bygg({ type: "tidshopp", tekst: "Tirsdag", klokke: { fra: "seksten", til: "07.30" } });
  assert.match(k.meldinger[0], /Klokka forstår ikke/);
});

test("bildetekst og utsagn: tekst, rolle og ord for ord", () => {
  assert.match(bygg({ type: "bildetekst", tekst: "Skriv oppdraget." }).html, /class="sn-bildetekst-tekst">Skriv oppdraget\./);
  const { html } = bygg({ type: "utsagn", tekst: "Leiv gjør jobben.", etikett: "Husk", ordForOrd: true });
  assert.equal((html.match(/class="sn-ord"/g) ?? []).length, 3);
  assert.match(html, /sn-utsagn slor/);
});

test("ikon: kjente navn, logo, og ukjent navn med «Mente du …?»", () => {
  assert.match(bygg({ type: "ikon", navn: "Las" }).html, /<svg[^>]+width="96"/);
  assert.match(bygg({ type: "ikon", navn: "logo" }).html, /<img class="sn-logo"/);
  const { k } = bygg({ type: "ikon", navn: "Kalendr" });
  assert.match(k.meldinger[0], /Fant ikke ikonet «Kalendr»\. Mente du «Kalender»\?/);
});

test("steg, sjekkliste, stempel og tekst: ankerne er der", () => {
  const s = bygg({ type: "steg", punkter: ["Les", "Spør", "Godkjenn"], aktiv: [{ t: 1, indeks: 0 }] }).html;
  // Ankeret er tallet som vises i sirkelen (1, 2, 3).
  for (const i of [1, 2, 3]) assert.match(s, new RegExp(`data-anker="steg:${i}"`));
  assert.doesNotMatch(s, /data-anker="steg:0"/);
  const l = bygg({ type: "sjekkliste", tittel: "Kontroll", punkter: [{ t: 1, tekst: "Tallet stemmer", merke: "hake" }, { t: 2, tekst: "Kilde", merke: "kryss" }] }).html;
  assert.match(l, /data-anker="punkt:1"/);
  assert.match(l, /sn-sl-punkt kryss/);
  assert.match(bygg({ type: "stempel", tekst: "UTKAST" }).html, /data-anker="stempel"/);
  assert.match(bygg({ type: "stempel", tekst: "✓ Kontrollert" }).html, /sn-stempel ok/);
  assert.match(bygg({ type: "tekst", tekst: "Hei", stil: "tittel" }).html, /sn-tekst tittel midt/);
});

test("gruppe: barna bygges (også uten motor) og tekstene kommer med", () => {
  const g = { type: "gruppe", barn: [{ type: "tekst", tekst: "A" }, { type: "bildetekst", tekst: "B." }, { type: "diagram" } as unknown as Element] } as Element;
  const { html } = bygg(g);
  assert.match(html, /sn-gruppe rad midt/);
  assert.equal((html.match(/sn-gruppe-celle/g) ?? []).length, 3);
  const tk = (reg.hentPrimitiv("gruppe") as { tekster: (e: Element) => { tekst: string }[] }).tekster(g);
  assert.deepEqual(tk.map((x) => x.tekst), ["B."]);
});

test("utheving og pil: følger ankerne de oppgir, og geometrien for pilen", () => {
  const u = reg.hentPrimitiv("utheving") as { maler: (e: Element) => string[] };
  assert.deepEqual(u.maler({ type: "utheving", mal: "app.send" } as Element), ["app.send"]);
  assert.deepEqual(u.maler({ type: "utheving", mal: [1, 2, 3, 4] } as Element), []);
  const p = reg.hentPrimitiv("pil") as { maler: (e: Element) => string[] };
  assert.deepEqual(p.maler({ type: "pil", start: "kode.linje:5", mal: [10, 10] } as Element), ["kode.linje:5"]);
  const k = regi.kantpunkt([0, 0, 100, 100], [300, 50], 10);
  naer(k[0], 110);
  naer(k[1], 50);
  const b = regi.buepunkt([0, 0], [100, 0], 0.5);
  assert.deepEqual(b, [50, 25]);
});

test("ordmerket i tekst.tsx er det samme som assets/ordmerke.svg", () => {
  const svg = fs.readFileSync(path.join(rot, "ui/src/assets/ordmerke.svg"), "utf8");
  assert.ok(svg.includes(`viewBox="${tekst.ORDMERKE.viewBox}"`));
  assert.ok(svg.includes(`d="${tekst.ORDMERKE.bokstaver}"`));
  assert.ok(svg.includes(`d="${tekst.ORDMERKE.stjerne}"`));
});

test("primitivene skriver bare til DOM i tegn() (ingen Date.now, Math.random eller timere)", () => {
  for (const fil of ["primitiver/tekst.tsx", "primitiver/regi.tsx", "motor.ts", "scene.ts", "omslag.ts", "peker.ts", "kamera.ts", "natt.ts", "tekstspor.ts"]) {
    const kilde = fs.readFileSync(path.join(rot, "ui/src/snutt", fil), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(kilde, /Date\.now|performance\.now|Math\.random|setTimeout|setInterval|requestAnimationFrame/, fil);
  }
});
