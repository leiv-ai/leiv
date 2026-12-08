/**
 * «Om Leiv» (DESIGN.md 5.12): ruten #/om og fanetittelen, punktet i sidepanelet rett under «Lær å bruke Leiv», lenken fra
 * Innstillinger › Om, tilbakelenken dit brukeren kom fra (med navnet på siden), delen «Hvem står bak Leiv?», at teksten i appen er den samme
 * som i docs/om-leiv.md, at faktaene stemmer med kilden (observatoriet «sto ferdig i 1928», ikke «åpnet»), at kilden står
 * med DOI-lenke, og at bildet er appens egen natthimmel og ikke et fotografi.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as Record<string, unknown>).React = React;
(globalThis as Record<string, unknown>).location ??= { hash: "#/" };

// Sidene importerer .svg og .css (Vite). I Node blir de tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { OmLeiv, KILDE_DOI, SURE_AI, FOLKENE } = await import("../ui/src/sider/OmLeiv.tsx");
const { adresseFraSiden } = await import("../app/regler.ts");
const { lesRute, ruteTilHash, MENY, Sidepanel } = await import("../ui/src/App.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
const markup = renderToStaticMarkup(React.createElement(OmLeiv));

/** Teksten i et HTML-utdrag uten tagger, med &amp; o.l. tolket. */
const ren = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

const appAvsnitt = [...(/<div class="om-tekst">([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? "").matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => ren(m[1]));
const dok = les("docs/om-leiv.md");
const readme = les("README.md");

test("ruten #/om gir siden «Om Leiv», og adressen skrives tilbake likt, også fra Innstillinger", () => {
  assert.deepEqual(lesRute("#/om"), { side: "om" });
  assert.equal(ruteTilHash({ side: "om" }), "#/om");
  assert.deepEqual(lesRute("#/om?fra=innstillinger"), { side: "om", fra: "innstillinger" });
  assert.equal(ruteTilHash({ side: "om", fra: "innstillinger" }), "#/om?fra=innstillinger");
  assert.deepEqual(lesRute("#/om?fra=noe-annet"), { side: "om" }, "en ukjent fra gir den vanlige siden");
  const app = les("ui/src/App.tsx");
  assert.match(app, /rute\.side === "om" && <OmLeiv fra=\{rute\.fra\} tilbake=\{forrigeSide\.current\} versjon=\{status\.versjon\} \/>/);
  assert.match(
    app,
    /if \(rute\.side !== "om"\) forrigeSide\.current = \{ adresse: ruteTilHash\(rute\), navn: SIDETITTEL\[rute\.side\] \};/,
    "husker siden før «Om Leiv» og navnet på den",
  );
  assert.match(app, /lazy\(\(\) => import\("\.\/sider\/OmLeiv"\)/, "siden lastes først når den åpnes");
});

const STATUS = { konfig: { borealis: { aktiv: false } }, borealis: { installert: false } };
function sidepanel(rute: Parameters<typeof lesRute>[0], sammenslatt = false) {
  return renderToStaticMarkup(
    React.createElement(Sidepanel, {
      rute: lesRute(rute), okter: [], prosjekter: [], foreldrelose: new Set<string>(), aktive: [], venter: [],
      status: STATUS as never, smal: false, apen: false, lukk: () => {}, sammenslatt, byttSammenslatt: () => {},
      panel: { current: null }, velgProsjekthandling: () => {},
    }),
  );
}
const menypunkter = (html: string) =>
  [...(/<nav class="meny-hoved"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "").matchAll(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], ren(m[2])]);

test("sidepanelet: «Lær å bruke Leiv» og rett under det «Om Leiv», med info-ikonet, og fanetitlene følger navnene", () => {
  assert.deepEqual(MENY.slice(-2).map((m) => [m.side, m.tekst]), [["kurs", "Lær å bruke Leiv"], ["om", "Om Leiv"]]);
  assert.ok(!MENY.some((m) => m.tekst === "Lær"), "punktet heter ikke bare «Lær» lenger");
  const app = les("ui/src/App.tsx");
  assert.match(app, /\{ side: "kurs", tekst: "Lær å bruke Leiv", ikon: <IkonKurs \/> \},\n  \{ side: "om", tekst: "Om Leiv", ikon: <IkonInfo \/> \},\n\];/);
  // Fanetitlene kommer fra MENY: «Lær å bruke Leiv – Leiv» og «Om Leiv – Leiv».
  assert.match(app, /\.\.\.Object\.fromEntries\(MENY\.map\(\(m\) => \[m\.side, m\.tekst\]\)\)/);

  const punkter = menypunkter(sidepanel("#/"));
  assert.deepEqual(punkter.map(([, t]) => t), ["Ny samtale", "Søk", "Planlagt", "Koblinger", "Ferdigheter", "Lovsøk", "Språkvask", "Lær å bruke Leiv", "Om Leiv"]);
  assert.deepEqual(punkter.slice(-2).map(([h]) => h), ["#/kurs", "#/om"]);
  // Sammenslått er teksten skjult (skall.css), men navnet står i title, så det vises når pekeren holdes over ikonet.
  const sammenslatt = sidepanel("#/", true);
  assert.match(sammenslatt, /<a href="#\/om" class="menypunkt" title="Om Leiv">/);
  assert.match(sammenslatt, /<a href="#\/kurs" class="menypunkt" title="Lær å bruke Leiv">/);
});

test("sidepanelet: «Om Leiv» er markert når siden er åpen, uansett hvor den ble åpnet fra, og Innstillinger er det ikke", () => {
  for (const rute of ["#/om", "#/om?fra=innstillinger"]) {
    const html = sidepanel(rute);
    assert.match(html, /<a href="#\/om" class="menypunkt aktiv" aria-current="page" title="Om Leiv">/, rute);
    assert.match(html, /<a href="#\/innstillinger" class="menypunkt" title="Innstillinger" aria-label="Innstillinger"/, rute);
    assert.doesNotMatch(html, /aria-current="true"/, rute);
  }
  const inn = sidepanel("#/innstillinger/om");
  assert.match(inn, /<a href="#\/innstillinger" class="menypunkt aktiv"[^>]*aria-current="page"/);
  assert.match(inn, /<a href="#\/om" class="menypunkt" title="Om Leiv">/);
});

test("Innstillinger › Om har raden «Om Leiv» med lenke til #/om?fra=innstillinger, og siden lenker tilbake dit", () => {
  const inn = les("ui/src/sider/Innstillinger.tsx");
  assert.match(inn, /<Rad navn="Om Leiv"[^>]*>\s*<a className="knapp liten" href="#\/om\?fra=innstillinger" aria-label="Les om Leiv">\s*Les\s*<\/a>/);
  const fraInnstillinger = renderToStaticMarkup(React.createElement(OmLeiv, { fra: "innstillinger", tilbake: { adresse: "#/kurs", navn: "Lær å bruke Leiv" } }));
  assert.match(fraInnstillinger, /<a class="knapp tekst liten om-tilbake" href="#\/innstillinger\/om">.*Innstillinger<\/a>/);
  assert.match(markup, /<h1 class="sd-tittel">Om Leiv<\/h1>/);
});

test("fra sidepanelet går tilbakelenken til siden brukeren var på og heter det samme, ellers «Tilbake»", () => {
  const tilbakelenke = (html: string) => /<a class="knapp tekst liten om-tilbake" href="([^"]*)">([\s\S]*?)<\/a>/.exec(html)?.slice(1).map((x, i) => (i ? ren(x) : x));
  const fraKurs = renderToStaticMarkup(React.createElement(OmLeiv, { tilbake: { adresse: "#/kurs", navn: "Lær å bruke Leiv" } }));
  assert.deepEqual(tilbakelenke(fraKurs), ["#/kurs", "Lær å bruke Leiv"]);
  assert.doesNotMatch(fraKurs, /href="#\/innstillinger\/om"/);
  // Samtaler og prosjekter har ikke noe fast navn.
  const fraSamtale = renderToStaticMarkup(React.createElement(OmLeiv, { tilbake: { adresse: "#/samtale/abc" } }));
  assert.deepEqual(tilbakelenke(fraSamtale), ["#/samtale/abc", "Tilbake"]);
  // Åpnet direkte: til forsiden.
  assert.deepEqual(tilbakelenke(markup), ["#/", "Tilbake"]);
});

const hvem = /<h2>Hvem står bak Leiv\?<\/h2>([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? "";
const hvemAvsnitt = [...hvem.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]);

test("«Hvem står bak Leiv?» står etter delen om navnet og før knappen «Gi tilbakemelding»", () => {
  const plass = (t: string) => {
    const i = markup.indexOf(t);
    assert.ok(i >= 0, `mangler: ${t}`);
    return i;
  };
  const rekke = ["<h1 class=\"sd-tittel\">Om Leiv</h1>", "<h2>Hvorfor heter appen Leiv?</h2>", "grandonkelen hans", "<h2>Hvem står bak Leiv?</h2>", "Gi tilbakemelding</button>", "class=\"om-kilde\""].map(plass);
  assert.deepEqual([...rekke].sort((a, b) => a - b), rekke, "delene står i fast rekkefølge");
  assert.deepEqual(hvemAvsnitt.map(ren), [
    "Fabian Harang er professor i datavitenskap ved Handelshøyskolen BI og leder forskningssenteret AMOR. Han er også forskningsdirektør i det nasjonale KI-senteret SURE-AI.",
    "Erik Almedal er teknologi- og produktleder med over 15 år i finansbransjen, der veien har gått fra produktutvikling til selskapsbygging, venture og ny teknologi. Han har fulgt KI-utviklingen tett og sett både potensialet og hvordan KI brukes i næringslivet i dag.",
    "Du kan sende spørsmål og tilbakemeldinger til hei@hentleiv.no.",
  ]);
  // E-postadressen står én gang, rett over knappen.
  assert.equal(markup.match(/href="mailto:/g)?.length, 1);
});

test("lenken til SURE-AI åpnes utenfor appen, som kilden", () => {
  assert.equal(SURE_AI, "https://www.sure-ai.no");
  assert.match(hvemAvsnitt[0], /<a href="https:\/\/www\.sure-ai\.no" target="_blank" rel="noreferrer">SURE-AI<\/a>/);
  assert.equal(adresseFraSiden(SURE_AI), new URL(SURE_AI).href, "skrivebordsappen åpner adressen i nettleseren");
});

test("«Hvem står bak Leiv?» sier bare det eieren har gitt", () => {
  const dokHvem = dok.slice(dok.indexOf("## Hvem står bak Leiv?"), dok.indexOf("## Kilde"));
  for (const [navn, tekst] of [["appen", ren(hvem)], ["docs/om-leiv.md", dokHvem]] as const) {
    // Begge har laget Leiv sammen (innledningen), så delen sier ikke at én av dem har laget appen.
    assert.doesNotMatch(tekst, /har laget Leiv/, navn);
    // AMOR er forskningssenteret Fabian Harang leder ved BI. BI nevnes én gang.
    assert.match(tekst, /og leder forskningssenteret AMOR\./, navn);
    assert.doesNotMatch(tekst, /AMOR ved BI/, navn);
    assert.match(tekst, /Erik Almedal er teknologi- og produktleder med over 15 år i finansbransjen/, navn);
    // GitHub-organisasjonen er ikke offentlig ennå (privat betatest), så siden lenker ikke dit.
    assert.doesNotMatch(tekst, /github\.com\/leiv-ai|MIT-lisensen/, navn);
  }
});

test("ett avsnitt per person: Fabian Harang og Erik Almedal", () => {
  assert.deepEqual(FOLKENE.map((p) => p.navn), ["Fabian Harang", "Erik Almedal"]);
  assert.ok(FOLKENE[0].om);
  assert.ok(FOLKENE[1].om);
  assert.ok(ren(hvem).indexOf("Fabian Harang er") < ren(hvem).indexOf("Erik Almedal er"), "Fabian først, så Erik");
  // Begge står i innledningen.
  assert.match(appAvsnitt[0], /^Fabian Harang og Erik Almedal har laget Leiv sammen som et frivillig initiativ\./);
});

test("teksten i appen er den samme som i docs/om-leiv.md", () => {
  assert.equal(appAvsnitt.length, 6);
  assert.match(ren(markup), /Fabian Harang og Erik Almedal har laget Leiv sammen som et frivillig initiativ/);
  assert.match(ren(markup), /agentisk KI tilgjengelig for flere: med mange ulike modeller, også lokale, samlet i ett program\./);
  assert.match(markup, /href="mailto:hei@hentleiv.no"/);
  assert.equal(adresseFraSiden(/href="(mailto:[^"]+)"/.exec(markup)?.[1]), "mailto:hei@hentleiv.no");
  const dokAvsnitt = dok.split(/\n\n+/).map((a) => a.replace(/\[([^\]]+)\]\((mailto|https):[^)]+\)/g, "$1").replace(/\s+/g, " ").trim());
  for (const a of appAvsnitt) assert.ok(dokAvsnitt.includes(a), `mangler i docs/om-leiv.md: ${a}`);
  // Lenkene står også i docs, og delene i samme rekkefølge.
  assert.match(dok, /\[SURE-AI\]\(https:\/\/www\.sure-ai\.no\)/);
  assert.match(dok, /\[hei@hentleiv\.no\]\(mailto:hei@hentleiv\.no\)/);
  assert.ok(dok.indexOf("## Hvorfor heter appen Leiv?") < dok.indexOf("## Hvem står bak Leiv?"));
  assert.ok(dok.indexOf("## Hvem står bak Leiv?") < dok.indexOf("## Kilde"));
  assert.match(dok, /under \*\*Om Leiv\*\* i sidepanelet og under \*\*Innstillinger › Om Leiv › Les\*\*/);
  assert.match(les("docs/README.md"), /\[Om Leiv\]\(om-leiv\.md\)/);
});

test("faktaene stemmer med kilden: sto ferdig i 1928, leder 1928–1946, de første 18 årene", () => {
  const app = appAvsnitt.join(" ");
  for (const [navn, tekst] of [["appen", app], ["docs/om-leiv.md", dok]] as const) {
    assert.match(tekst, /Leiv Harang \(1902–1970\)/, navn);
    assert.match(tekst, /Nordlysobservatoriet i Tromsø, som sto ferdig i 1928/, navn);
    assert.match(tekst, /de første 18 årene, fra 1928 til 1946/, navn);
    assert.match(tekst, /grandonkelen/, navn);
    assert.match(tekst, /NB Borealis/, navn);
    assert.match(tekst, /Borealis som en hyllest til nordlyset\. Derfor fikk Leiv navnet etter en nordlysforsker i familien/, navn);
  }
  const navnet = /## Navnet\n\n([^\n]+)/.exec(readme)?.[1] ?? "";
  assert.match(navnet, /sto ferdig i 1928/);
  assert.match(navnet, /fra 1928 til 1946/);
  assert.match(navnet, /\[Om Leiv\]\(docs\/om-leiv\.md\)/);
  // Borealis forklarer hvorfor navnet ble Leiv Harang, så grandonkelen kommer etter Borealis.
  assert.ok(navnet.indexOf("NB Borealis") < navnet.indexOf("grandonkelen"), "README: Borealis før grandonkelen");
  // Observatoriet ble åpnet offisielt om lag to år etter at det sto ferdig.
  const andre = ["SYSTEM_PROMPT.md", "src/oppstart.ts", "ui/src/oppstart.ts"].map((f) => [f, les(f)] as const);
  for (const [f, tekst] of andre) assert.match(tekst, /Leiv Harang/, f);
  for (const [navn, tekst] of [["appen", ren(markup)], ["docs/om-leiv.md", dok], ["README", navnet], ...andre] as const) {
    assert.doesNotMatch(tekst, /(grunnlagt|åpnet|opprettet|etablert)[^.]*1928|1928[^.]*(grunnlagt|åpnet|opprettet|etablert)/i, navn);
  }
});

test("kilden står med lenke til DOI-en i appen og i docs", () => {
  assert.equal(KILDE_DOI, "https://doi.org/10.5194/hgss-7-53-2016");
  assert.match(markup, /<a href="https:\/\/doi\.org\/10\.5194\/hgss-7-53-2016" target="_blank" rel="noreferrer">/);
  assert.match(ren(markup), /Alv Egeland og William J\. Burke, «Auroral research at the Tromsø Northern Lights Observatory: the Harang directorship, 1928–1946»\. History of Geo- and Space Sciences 7, 53–61, 2016\./);
  // Den engelske tittelen og tidsskriftet leses med engelsk uttale (WCAG 3.1.2).
  assert.match(markup, /«<span lang="en">Auroral research [^<]*<\/span>»/);
  assert.match(markup, /<cite lang="en">History of Geo- and Space Sciences<\/cite>/);
  assert.match(dok, /\]\(https:\/\/doi\.org\/10\.5194\/hgss-7-53-2016\)/);
  assert.match(dok, /Alv Egeland og William J\. Burke/);
});

test("bildet er appens egen natthimmel: pynt, ingen fotografier", () => {
  const kilde = les("ui/src/sider/OmLeiv.tsx");
  assert.match(kilde, /import himmel from "\.\.\/assets\/nordlys-hero\.svg";/);
  assert.doesNotMatch(kilde, /\.(jpe?g|png|webp|gif|avif)\b/i);
  assert.doesNotMatch(dok, /!\[|<img/i);
  const bilder = markup.match(/<img\s[^>]*>/g) ?? [];
  assert.equal(bilder.length, 1);
  assert.match(bilder[0], /alt=""/);
  assert.match(markup, /<div class="om-himmel" aria-hidden="true">/);
  // Fila må være en selvstendig SVG for å virke i <img>.
  const svg = les("ui/src/assets/nordlys-hero.svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(svg, /<script|<image|<foreignObject|<text|href="https?:|url\(\s*["']?https?:/i);
});

test("stilen bruker tokenene, og himmelen er mørk i begge temaer", () => {
  const css = les("ui/src/stiler/om.css");
  assert.match(css, /\.om-himmel \{[^}]*background: #03060f;/);
  assert.match(css, /@media \(max-width: 860px\)/);
  for (const linje of css.split("\n").filter((l) => /color:/.test(l))) assert.match(linje, /var\(--/, linje);
});
