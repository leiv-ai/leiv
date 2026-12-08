/**
 * Lær med nordlys og landskap: illustrasjonene i ui/src/assets/laer, tilstanden til vardene,
 * geometrien i landskapet, unike id-er i inline-SVG, at landskapet er pynt, Nordlys med pause, at de nye komponentene ikke
 * har ny tekst, og stilene (bare opasitet beveger seg, ingen filter, ingen eksterne adresser).
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Casesammendrag, Kursmodul, Kursspor, Laermappestatus } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer .svg og .css (Vite). I Node blir de tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const kurs = await import("../ui/src/kurs.ts");
const ls = await import("../ui/src/sider/kurs/landskapsgeometri.ts");
const { Landskap } = await import("../ui/src/sider/kurs/Landskap.tsx");
const { Casekort, Vardeflis } = await import("../ui/src/sider/kurs/Casekort.tsx");
const { Nordlys } = await import("../ui/src/komponenter/Nordlys.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
const laer = path.join(rot, "ui/src/assets/laer");
const sporfil = JSON.parse(les("kurs/spor.json")) as { spor: Kursspor[] };

/* ---------- 1–2. Illustrasjonene ---------- */

test("hver modul og hver retning har sin egen illustrasjon, og standard.svg finnes", () => {
  const ider = new Set(sporfil.spor.flatMap((s) => s.moduler));
  assert.equal(ider.size, 27);
  for (const id of ider) assert.ok(fs.existsSync(path.join(laer, `${id}.svg`)), `${id}.svg mangler`);
  for (const s of sporfil.spor) assert.ok(fs.existsSync(path.join(laer, `retning-${s.id}.svg`)), `retning-${s.id}.svg mangler`);
  assert.ok(fs.existsSync(path.join(laer, "standard.svg")));
  // 27 moduler, 3 retninger og standard.svg.
  assert.equal(fs.readdirSync(laer).filter((f) => f.endsWith(".svg")).length, 31);
  // Dag-utgaven (lyst tema) har de samme filene.
  assert.deepEqual(fs.readdirSync(path.join(laer, "dag")).filter((f) => f.endsWith(".svg")).sort(), fs.readdirSync(laer).filter((f) => f.endsWith(".svg")).sort());
});

/** Alle illustrasjonene: natt-utgaven i assets/laer og dag-utgaven i assets/laer/dag. */
const alleSvg = () => ["", "dag/"].flatMap((m) => fs.readdirSync(path.join(laer, m)).filter((f) => f.endsWith(".svg")).map((f) => m + f));

test("hver SVG i assets/laer og assets/laer/dag har riktig format og ingen tekst, skript, bilder eller eksterne adresser", () => {
  for (const f of alleSvg()) {
    const svg = fs.readFileSync(path.join(laer, f), "utf8");
    assert.match(svg, /^<svg[\s>]/, `${f}: starter ikke med <svg`);
    assert.match(svg, /viewBox="0 0 1200 300"/, f);
    assert.match(svg, /<view id="miniatyr"/, f);
    assert.match(svg, /<view id="kort"/, f);
    assert.match(svg, /<view id="fortsett" viewBox="[-\d. ]+" preserveAspectRatio="xMidYMax meet"\/>/, f);
    for (const forbudt of [/<text/i, /<title/i, /<desc/i, /<image/i, /<script/i, /<style/i, /<foreignObject/i, /\son\w+=/i, /href=/i]) {
      assert.doesNotMatch(svg, forbudt, `${f}: ${forbudt}`);
    }
    for (const m of svg.matchAll(/url\(([^)]*)\)/g)) assert.match(m[1]!, /^#[\w-]+$/, `${f}: url(${m[1]})`);
    assert.deepEqual(svg.match(/https?:\/\/[^"\s]*/g), ["http://www.w3.org/2000/svg"], `${f}: andre adresser enn xmlns`);
    const ider = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ider).size, ider.length, `${f}: like id-er`);
    for (const m of svg.matchAll(/url\(#([\w-]+)\)/g)) assert.ok(ider.includes(m[1]), `${f}: url(#${m[1]}) peker ikke på en id i fila`);
    assert.ok(Buffer.byteLength(svg) <= 12_288, `${f}: ${Buffer.byteLength(svg)} byte`);
  }
});

test("«Fortsett»-kortet: #fortsett er et kvadrat på bakken rundt hele miniatyrutsnittet, og landet når ut til kantene", () => {
  const boks = (svg: string, id: string) => new RegExp(`<view id="${id}" viewBox="([^"]+)"`).exec(svg)![1]!.split(" ").map(Number);
  for (const f of alleSvg()) {
    const svg = fs.readFileSync(path.join(laer, f), "utf8");
    const [x, y, w, h] = boks(svg, "fortsett");
    const [mx, my, mw, mh] = boks(svg, "miniatyr");
    assert.equal(w, h, `${f}: #fortsett er ikke kvadratisk`);
    assert.equal(y! + h!, 300, `${f}: #fortsett står ikke på bakken`);
    assert.ok(mx! >= x! && mx! + mw! <= x! + w! && my! >= y! && my! + mh! <= 300, `${f}: #miniatyr er ikke inne i #fortsett`);
    // Bildedelen er fra 3:4 til 5:4 (målt fra 861 px). Med «meet» vises da landet til sidene: det må finnes (0–1200).
    const bredest = w! * 1.25;
    assert.ok(x! + w! / 2 - bredest / 2 >= 0 && x! + w! / 2 + bredest / 2 <= 1200, `${f}: landet slutter før kanten i 5:4`);
  }
  // Sporsiden bruker #fortsett fra 861 px og #kort ellers (samme brytepunkt som kurs-natt.css).
  const sporside = les("ui/src/sider/kurs/Sporside.tsx");
  assert.match(sporside, /const BREDT_KORT = "not all and \(max-width: 860px\)";/);
  assert.match(sporside, /const utsnitt = useBredtKort\(\) \? "fortsett" : "kort";/);
  assert.match(sporside, /<img key=\{utsnitt\} src=\{`\$\{illustrasjon\(neste\.modul\.id, tema\)\}#\$\{utsnitt\}`\} alt="" width=\{540\} height=\{270\} \/>/);
  assert.match(les("ui/src/stiler/kurs-natt.css"), /@media \(max-width: 860px\) \{[\s\S]*?\.ku-fortsett-bilde \{ min-height: 0; aspect-ratio: 16 \/ 7; \}/);
});

test("generatoren lager de samme filene som ligger i assets/laer og assets/laer/dag (deterministisk)", async () => {
  const { lagIllustrasjoner } = await import("../scripts/laer-illustrasjoner.mjs");
  const ut = fs.mkdtempSync(path.join(rot, "node_modules/.laer-test-"));
  try {
    const filer = lagIllustrasjoner(ut) as { navn: string; tema: "natt" | "dag" }[];
    assert.equal(filer.length, 62);
    for (const { navn, tema } of filer) {
      const f = `${tema === "dag" ? "dag/" : ""}${navn}.svg`;
      assert.equal(fs.readFileSync(path.join(ut, f), "utf8"), fs.readFileSync(path.join(laer, f), "utf8"), `${f} er ikke laget på nytt`);
    }
  } finally {
    fs.rmSync(ut, { recursive: true, force: true });
  }
});

/* ---------- 3. vardetilstander ---------- */

const forskning = sporfil.spor.find((s) => s.id === "forskning")!;
// Nivåene som i forskning: Grunnleggende på plass 1–7, Viderekommen på 8–13 og Avansert på 14.
const moduler: Kursmodul[] = forskning.moduler.map((id, i) => ({
  id, tittel: id, korttittel: id, mal: "", varighet: 20, niva: i < 7 ? "Grunnleggende" : i < 13 ? "Viderekommen" : "Avansert",
  spor: ["forskning"], snutter: [],
}) as unknown as Kursmodul);
const ferdig = (...nr: number[]) => Object.fromEntries(nr.map((n) => [forskning.moduler[n - 1]!, { dato: "2026-12-01" }])) as never;

test("vardetilstander: én verdi per modul, og «neste» er den samme modulen som nesteSteg gir", () => {
  assert.equal(forskning.moduler.length, 14);
  assert.deepEqual(kurs.vardetilstander(forskning, moduler, {}), ["neste", ...Array(13).fill("framtid")]);
  assert.deepEqual(kurs.vardetilstander(forskning, moduler, ferdig(1, 2, 3)), [...Array(3).fill("fullfort"), "neste", ...Array(10).fill("framtid")]);
  const hull = kurs.vardetilstander(forskning, moduler, ferdig(1, 2, 5));
  assert.equal(hull.indexOf("neste"), 2);
  assert.equal(forskning.moduler[hull.indexOf("neste")], kurs.nesteSteg(forskning, moduler, ferdig(1, 2, 5))!.modul.id);
  assert.deepEqual(hull, ["fullfort", "fullfort", "neste", "framtid", "fullfort", ...Array(9).fill("framtid")]);
  const alleNr = forskning.moduler.map((_, i) => i + 1);
  const alle = kurs.vardetilstander(forskning, moduler, ferdig(...alleNr));
  assert.deepEqual(alle, Array(14).fill("fullfort"));
  assert.equal(kurs.nesteSteg(forskning, moduler, ferdig(...alleNr)), undefined);
  // Nivågruppene på sporsiden følger nivåene: 7 grunnleggende, 6 viderekommen og 1 avansert.
  assert.deepEqual(kurs.nivagrupper(forskning, moduler).map((g) => [g.niva, g.moduler.length]), [["Grunnleggende", 7], ["Viderekommen", 6], ["Avansert", 1]]);
});

/* ---------- 4. Landskapet ---------- */

test("vardepunkter: de faste punktene for 13 varder, og jevnt fordelt på ryggen ellers", () => {
  for (const variant of ["bred", "smal"] as const) {
    const L = ls.LANDSKAP[variant];
    const { yVed } = ls.RYGG[variant];
    assert.deepEqual(ls.vardepunkter(13, variant).map(([x]) => x), [...L.x], variant);
    // 9 (personlig), 14 (forskning) og 19 (administrasjon) varder må også få plass på ryggen.
    for (const antall of [4, 9, 10, 12, 13, 14, 19]) {
      const p = ls.vardepunkter(antall, variant);
      assert.equal(p.length, antall);
      for (let i = 0; i < p.length; i++) {
        const [x, y] = p[i]!;
        if (i) assert.ok(x > p[i - 1]![0], `${variant} ${antall}: x stiger ikke ved ${i}`);
        assert.ok(x >= 0 && x <= L.w && y >= 0 && y <= L.h, `${variant} ${antall}: (${x}, ${y}) utenfor viewBox`);
        assert.equal(y, yVed(x), `${variant} ${antall}: varde ${i + 1} står ikke på ryggen`);
      }
    }
    // Ryggen stiger mot toppen: den siste varden står høyest (minst y).
    const p = ls.vardepunkter(13, variant);
    assert.ok(p[12]![1] < p[5]![1] && p[5]![1] < p[0]![1], variant);
  }
});

test("stien er grønn fram til neste varde og stiplet videre, og ringen står ved neste varde", () => {
  const tilstand = kurs.vardetilstander(forskning, moduler, ferdig(1, 2, 3));
  const deler = ls.stiDeler("bred", tilstand);
  assert.ok(deler.gjort && deler.igjen);
  const sisteGjort = deler.gjort!.split(/[ML]/).filter(Boolean).at(-1)!.split(" ").map(Number);
  const fjerde = ls.vardepunkter(tilstand.length, "bred")[3]!;
  assert.equal(sisteGjort[0], Math.round(fjerde[0] * 10) / 10, "den grønne stien slutter ved varde 4");
  assert.equal(ls.stiDeler("bred", kurs.vardetilstander(forskning, moduler, {})).gjort, undefined, "ingen grønn sti før noe er fullført");
  const alle = ls.stiDeler("smal", Array(14).fill("fullfort"));
  assert.ok(alle.gjort && !alle.igjen, "alt fullført: hele stien er grønn");
  const ring = ls.ringplass("bred", tilstand)!;
  assert.ok(Math.abs(ring.left - (fjerde[0] / 1200) * 100) < 0.01, `ringen står ikke ved varde 4 (${ring.left} %)`);
  assert.equal(ls.ringplass("bred", Array(14).fill("fullfort")), undefined, "ingen ring når alt er fullført");
});

/* ---------- 5–6. Unike id-er og pynt ---------- */

const sammendrag: Casesammendrag = {
  id: "03-finn-feilene", modul: "03-stol-men-sjekk", mappe: "Case 03", tittel: "Finn feilene", kort: "Et notat.", tid: 12,
  data: "oppdiktet", kilder: [], filer: ["notat.md"], krav: {},
} as Casesammendrag;
const laermappe: Laermappestatus = { valgt: false, avslatt: true, forslag: "/h/Leiv/Lær" };
const casekort = (provd: boolean, id = sammendrag.id) =>
  React.createElement(Casekort, {
    id, sammendrag: { ...sammendrag, id }, laermappe, casefremdrift: provd ? { [id]: { provd: "2026-12-01" } } : {},
    oppdaterLaermappe: () => {}, oppdaterCasefremdrift: () => {},
  });

/** Hver <svg>…</svg> i markupen. */
const svger = (html: string) => [...html.matchAll(/<svg[\s\S]*?<\/svg>/g)].map((m) => m[0]);

test("to landskap og fire vardefliser på samme side har ingen like id-er, og url(#x) peker inn i samme SVG", () => {
  const tilstand = kurs.vardetilstander(forskning, moduler, ferdig(1, 2, 3));
  const html = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(Landskap, { tilstand }),
      React.createElement(Landskap, { tilstand }),
      casekort(true, "03-finn-feilene"),
      casekort(true, "05-sprakvask"),
      React.createElement(Vardeflis, { tent: true }),
      React.createElement(Vardeflis, { tent: true }),
    ),
  );
  const ider = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
  assert.equal(new Set(ider).size, ider.length, `like id-er: ${ider.filter((x, i) => ider.indexOf(x) !== i).join(", ")}`);
  for (const id of ider) assert.match(id, /^[A-Za-z0-9_-]+$/, id);
  let urler = 0;
  for (const svg of svger(html)) {
    const egne = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) {
      urler++;
      assert.ok(egne.has(m[1]), `url(#${m[1]}) peker ut av sin egen SVG`);
    }
  }
  assert.ok(urler >= 4 * 3 + 4, `for få url(#…) (${urler})`);
  // Begge variantene og ringen rundt neste varde.
  assert.equal((html.match(/class="ku-landskap bred"/g) ?? []).length, 2);
  assert.equal((html.match(/class="ku-landskap smal"/g) ?? []).length, 2);
  assert.equal((html.match(/class="ku-her"/g) ?? []).length, 4);
  assert.equal((html.match(/class="ku-varde neste"/g) ?? []).length, 4);
  assert.equal((html.match(/class="ku-varde fullfort"/g) ?? []).length, 2 * 2 * 3);
});

test("landskapet er pynt: aria-hidden, ingen lenker, ingen tabulatorstopp og ingen tekst", () => {
  const html = renderToStaticMarkup(React.createElement(Landskap, { tilstand: kurs.vardetilstander(forskning, moduler, ferdig(1)) }));
  assert.match(html, /^<div aria-hidden="true"><div class="ku-landskap bred">/);
  for (const forbudt of [/<a[\s>]/, /tabindex/i, /<text/, /<title/]) assert.doesNotMatch(html, forbudt);
  assert.equal(html.replace(/<[^>]+>/g, ""), "", "tekst i landskapet");
});

test("landskapet er lite i DOM: under 16 kB for hver tegning med 14 varder, og under 20 kB med 19 (administrasjon)", () => {
  const tilstander = [kurs.vardetilstander(forskning, moduler, ferdig(1, 2, 3)), ["fullfort", "fullfort", "neste", ...Array(16).fill("framtid")] as const];
  for (const tilstand of tilstander) {
    const html = renderToStaticMarkup(React.createElement(Landskap, { tilstand: [...tilstand] }));
    const [, bred, smal] = html.split('<div class="ku-landskap ');
    const grense = tilstand.length > 14 ? 20_480 : 16_384;
    assert.ok(bred!.length < grense, `bred, ${tilstand.length} varder: ${bred!.length} tegn`);
    assert.ok(smal!.length < grense, `smal, ${tilstand.length} varder: ${smal!.length} tegn`);
  }
});

test("casekortet har flisen med varden: pynt, og varden lyser når casen er prøvd", () => {
  const ikke = renderToStaticMarkup(casekort(false));
  const provd = renderToStaticMarkup(casekort(true));
  for (const html of [ikke, provd]) assert.match(html, /^<aside class="ku-case"[^>]*><span class="ku-case-merke ku-nattbilde" aria-hidden="true"><svg viewBox="0 0 44 44"/);
  // Den tente varden har klassen ls-t (nordlysgrønn i mørkt tema, grønn i lyst, kurs-natt.css).
  assert.doesNotMatch(ikke, /class="ls-t"/);
  assert.match(provd, /class="ls-t"/);
});

/* ---------- 7. Nordlys ---------- */

test("Nordlys: pause setter klassen pause, uten pause (og med synlig fane) mangler den", () => {
  assert.match(renderToStaticMarkup(React.createElement(Nordlys, { pause: true })), /class="nl-himmel[^"]* pause/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(Nordlys, {})), /\bpause\b/);
  assert.match(renderToStaticMarkup(React.createElement(Nordlys, { dempet: true, pause: true })), /class="nl-himmel pause dempet"/);
});

/* ---------- 8. Ingen ny tekst ---------- */

test("Band, Landskap og Kursbilde har ingen JSX-tekst og ingen title, aria-label eller alt med tekst", () => {
  for (const f of ["Band.tsx", "Landskap.tsx", "Kursbilde.tsx"]) {
    const kilde = les(`ui/src/sider/kurs/${f}`)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      // Typeargumenter som useRef<HTMLElement>( og import.meta.glob<string>( er ikke JSX.
      .replace(/<[A-Z][\w.]*(?:\s*\|\s*[\w.]+)*>(?=\()/g, "")
      .replace(/<string>(?=\()/g, "");
    assert.doesNotMatch(kilde, />[^<{}\s][^<{]*</, `${f}: JSX-tekst`);
    for (const m of kilde.matchAll(/\b(title|aria-label|alt)=(\{[^}]*\}|"[^"]*")/g)) assert.equal(m[2], '""', `${f}: ${m[0]}`);
  }
  // Bildene i sidene er pynt.
  for (const f of ["Sporvalg.tsx", "Sporside.tsx", "Kursbilde.tsx"]) {
    const kilde = les(`ui/src/sider/kurs/${f}`);
    for (const img of kilde.matchAll(/<img\b[^>]*>/g)) assert.match(img[0], /\salt=""/, `${f}: ${img[0]}`);
  }
  assert.match(les("ui/src/sider/kurs/Kursbilde.tsx"), /<img src=\{`\$\{illustrasjon\(id, tema\)\}#miniatyr`\} alt="" aria-hidden="true"/);
});

/* ---------- Stilene og bygget ---------- */

test("kurs-natt.css: bare opasitet beveger seg, ingen filter, ingen eksterne adresser og ingen bevegelse med redusert bevegelse", () => {
  const css = les("ui/src/stiler/kurs-natt.css");
  // Med dag-reglene for lyst tema.
  assert.ok(Buffer.byteLength(css) < 20 * 1024, `${Buffer.byteLength(css)} byte`);
  const uten = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(uten, /(^|[\s;{])(backdrop-)?filter\s*:/);
  for (const m of uten.matchAll(/url\(([^)]*)\)/g)) assert.match(m[1]!, /^\.\.\/assets\/oppstart\/natt-[123]-1600\.webp$/, m[0]);
  for (const kf of uten.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
    for (const p of kf[2]!.matchAll(/([a-z-]+)\s*:/g)) assert.equal(p[1], "opacity", `@keyframes ${kf[1]} animerer ${p[1]}`);
  }
  assert.match(uten, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.ku-her \{ animation: none !important; opacity: 0\.85; \}/);
  // Natt-verdiene har --feil og ligger bare på kontrollene i båndet.
  const blokk = /^([^{]+)\{\s*--tekst: #ffffff;[\s\S]*?\}/m.exec(uten)!;
  assert.match(blokk[0], /--feil: #ffa3b1;/);
  assert.doesNotMatch(blokk[1]!, /\.ku-band-innhold\s*,|\.ku-band\s*,|\.ku-laer-pop|\.info-boble|\.popover/);
  // Båndet klipper ikke selv. Himmelen klipper i sitt eget lag.
  assert.doesNotMatch(/\.ku-band \{[^}]*\}/.exec(uten)![0], /overflow/);
  assert.match(/\.ku-band-himmel \{[^}]*\}/.exec(uten)![0], /overflow: hidden/);
  assert.match(les("ui/src/sider/Kurs.tsx"), /import "\.\.\/stiler\/kurs\.css";\nimport "\.\.\/stiler\/kurs-natt\.css";/);
});

test("lyst tema: dag-klassen gir lys himmel og dag-illustrasjonene, og nordlyset står bare i mørkt tema", async () => {
  const { vistTema } = await import("../ui/src/tema.ts");
  // Uten dokument (tester og forhåndsvisning) er temaet lyst.
  assert.equal(vistTema(), "lys");
  const css = les("ui/src/stiler/kurs-natt.css").replace(/\/\*[\s\S]*?\*\//g, "");
  // Nattverdiene på kontrollene i båndet gjelder bare uten .dag.
  assert.match(css, /\.ku-band:not\(\.dag\) \.ku-tilbake,/);
  assert.match(css, /\.ku-natt:not\(\.dag\) \.ku-valg,/);
  assert.match(css, /\.dag \.ku-nattbilde \{ background: var\(--dag-himmel\); \}/);
  assert.match(css, /\.ku-band\.dag \{ background: var\(--dag-himmel\);/);
  assert.match(css, /\.dag \.ku-landskap, \.dag \.ku-case-merke \{/);
  const band = les("ui/src/sider/kurs/Band.tsx");
  assert.match(band, /\{!dag && <Nordlys pause=\{!iSyne\} \/>\}/);
  assert.match(les("ui/src/sider/kurs/Sporvalg.tsx"), /\{tema === "mork" && <Nordlys dempet \/>\}/);
  assert.match(les("ui/src/sider/kurs/Kursbilde.tsx"), /import\.meta\.glob<string>\("\.\.\/\.\.\/assets\/laer\/dag\/\*\.svg"/);
  // Dag-utgaven har lyse flater og ingen nesten svarte silhuetter.
  const dag = fs.readFileSync(path.join(laer, "dag/02-filer-og-godkjenning.svg"), "utf8");
  assert.doesNotMatch(dag, /#050B17|#010207|#060D1B/);
});

test("tabellene i modulteksten: hårstreker, og automatisk orddeling bare til og med 640 px", () => {
  const css = les("ui/src/stiler/kurs.css");
  assert.match(css, /\.ku-tekst > \.markdown table \{ border-collapse: separate; border-spacing: 0; border: 1px solid var\(--linje\); border-radius: var\(--r-l\); \}/);
  assert.match(css, /@media \(min-width: 641px\) \{\s*\.ku-tekst > \.markdown table \{ display: table; hyphens: manual; \}/);
});

test("vite.config.ts bygger aldri illustrasjonene i Lær inn som data:-adresser", () => {
  const vite = les("ui/vite.config.ts");
  assert.match(vite, /assetsInlineLimit: \(fil: string\) => \(\/\[\\\\\/\]assets\[\\\\\/\]laer\[\\\\\/\]\/\.test\(fil\) \? false : undefined\)/);
});
