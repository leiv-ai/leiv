/**
 * Tilleggene i snuttformatet: typer og validering (med negative tester), motoren
 * (peker, historikk, verktøylinjen) og primitivene (ankere og tekster i markupen, uten DOM), lovsjekken med leddnr
 * og oppdelingen av motorbiten.
 */
import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Element as Snuttelement, Godkjenning, LeivVindu, Verktoylinje } from "../ui/src/snutt/format.ts";

(globalThis as Record<string, unknown>).React = React;

const { valider } = await import("../ui/src/snutt/format.ts");
const { hentPrimitiv, enkelByggekontekst } = await import("../ui/src/snutt/primitiv.ts");
const { lastPrimitiver, typerI } = await import("../ui/src/snutt/primitiver/index.ts");
await lastPrimitiver();
const { _intern } = await import("../ui/src/snutt/primitiver/leiv/samtale.tsx");
const { planleggFelt } = await import("../ui/src/snutt/primitiver/leiv/skrivefelt.tsx");
const { primarVed } = await import("../ui/src/snutt/primitiver/leiv/felt.tsx");
const { leddtekst } = await import("../ui/src/snutt/primitiver/kort.tsx");
const { lagPekerbane, pekerVed } = await import("../ui/src/snutt/peker.ts");
const { medHistorikk, HISTORIKK } = await import("../ui/src/snutt/scene.ts");
const { sjekkParagraf } = await import("../scripts/snutt-lovsjekk.mjs");

const ROT = path.resolve(import.meta.dirname, "..");
type Fritt = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/* ---------- Hjelpere ---------- */

function byggEl(e: Snuttelement, klikk: { t: number; mal: string | null }[] = []) {
  const p = hentPrimitiv(e.type);
  assert.ok(p, `${e.type} er registrert`);
  const k = enkelByggekontekst({ id: e.id ?? "x", klikk: () => klikk });
  const { node, tegn } = (p as unknown as { bygg(e: Snuttelement, k: unknown): { node: React.ReactNode; tegn(t: number, tk: unknown): void } }).bygg(e, k);
  const html = renderToStaticMarkup(node as React.ReactElement);
  const ankere = new Set([...html.matchAll(/data-anker="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"')));
  for (const t of [0, 1, 3, 6, 12]) tegn(t, { t, redusert: false });
  return { html, ankere, meldinger: k.meldinger };
}
const mangler = (ankere: Set<string>, navn: string[]) => navn.filter((n) => !ankere.has(n));
const vindu = (visning: object, ekstra: object = {}) => ({ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning }], ...ekstra }) as unknown as LeivVindu;

/** En gyldig film med én scene, der elementene og pekeren kan byttes ut. */
function film(elementer: Fritt[], scene: Fritt = {}): Fritt {
  return {
    format: 1, id: "tillegg-prove", tittel: "Prøve", beskrivelse: "Prøvefilm for tilleggene.", varighet: 70,
    kapitler: [{ start: 0, tittel: "En" }, { start: 30, tittel: "To" }],
    scener: [{ id: "a", varighet: 70, alt: "Prøve.", elementer: [{ type: "personkort", navn: "Tor Eide", rolle: "Utvalgssekretær, Fjordvik kommune", fra: 0.5, til: 4 }, ...elementer], ...scene }],
  };
}
const regler = (r: { feil: { regel: string }[] }) => r.feil.map((f) => f.regel);
function harFeil(s: Fritt, regel: string, tekst?: RegExp) {
  const r = valider(s);
  assert.ok(r.feil.some((f) => f.regel === regel && (!tekst || tekst.test(f.tekst))), `forventet feil «${regel}»${tekst ? ` ${tekst}` : ""}, fikk ${JSON.stringify(r.feil)}`);
}
function ingenFeil(s: Fritt) {
  const r = valider(s);
  assert.deepEqual(r.feil, [], JSON.stringify(r.feil, null, 1));
  return r;
}

/* ---------- Gyldig: alle tilleggene i bruk ---------- */

const KATALOG = ["tillegg-leiv1.json", "tillegg-leiv2.json", "tillegg-data.json"];

test("katalogfilmene for tilleggene validerer uten feil (fra LEIV_KATALOG, når de finnes)", () => {
  const mappe = process.env.LEIV_KATALOG;
  if (!mappe || !fs.existsSync(mappe)) return;
  for (const f of KATALOG) ingenFeil(JSON.parse(fs.readFileSync(path.join(mappe, f), "utf8")));
});

test("alle nye felt er gyldige", () => {
  ingenFeil(film([
    {
      type: "leivVindu", id: "app",
      sidepanel: { samtaler: [{ tittel: "Ny", t: 1 }, { tittel: "Gammel" }], planlagte: [{ tittel: "Morgenoversikt" }, { tittel: "Innsyn", t: 2 }] },
      popovere: [{
        type: "dialog", id: "inn", t: 2, til: 20, tittel: "Logg inn", fot: "Lagres på maskinen.",
        felt: [
          { type: "kode", etikett: "Koden din", kode: "K7QX", knapp: "Kopier koden", t: 4, til: 9, kopiert: 5 },
          { type: "status", tekst: "Venter …", t: 4, til: 9 },
          { type: "status", tekst: "Du er logget inn.", ok: true, t: 9 },
          { type: "tekst", etikett: "Navn", tips: "Hjelp", til: 15 },
        ],
        knapper: [{ tekst: "Avbryt", til: 9, primar: false }, { tekst: "Logg inn", til: 4 }, { tekst: "Ferdig", t: 9 }],
      }],
      visninger: [
        { fra: 0, aktiv: "planlagt:0", visning: { type: "samtale", tittel: "S", meldinger: [{ type: "verktoy", t: 0, steg: [{ t: 0, verktoy: "les_fil", fil: "a.md", ferdig: 1 }] }], skrivefelt: { hendelser: [{ type: "mappe", t: 2, mappe: "Saker" }] } } },
        { fra: 21, visning: { type: "prosjekt", navn: "P", mappe: "~/P", instrukser: "En\nTo", instrukserApen: true, ny: { felt: [{ type: "tekst", etikett: "Navn" }], knapper: ["Avbryt", { tekst: "Opprett" }] } } },
        { fra: 24, visning: { type: "sprakvask", for: "Tekst.", kjoringer: [{ t: 26, valgT: 25, malform: "nynorsk", etter: "Tekst." }] } },
        {
          fra: 28,
          visning: {
            type: "planlagt", oppgaver: [{ navn: "Morgenoversikt", nar: "Hverdager kl. 07.30" }],
            kjoringer: [{ status: "ok", nar: "i dag", oppgave: 0 }, { status: "ok", nar: "i dag kl. 09.12", utlost: "Manuelt" }],
            skjema: { fra: 29, til: 33, navn: { t: 29.5, tekst: "M", fart: 12 }, oppdrag: "O", tidsplan: { type: "ukentlig", dager: [1], klokkeslett: "07:30" }, forhandsvisning: "F", tilgang: "filer", anbefalt: "filer" },
          },
        },
        { fra: 34, visning: { type: "koblinger", tilkoblet: [{ navn: "Gmail", status: "Tilkoblet", verktoy: 12, regel: "Spør ved endringer", t: 35 }], kategorier: [{ tittel: "Andre verktøy", koblinger: [{ navn: "GitHub" }] }] } },
      ],
    },
    { type: "regneark", id: "ark", fra: 40, kolonner: ["A", "B"], rader: [[1, 2]], forsteRad: 120, antallRader: 400, kolonnebredder: [2, 1], valgt: [{ t: 41, celle: "B120", formel: "=A120*2" }] },
    { type: "dokument", id: "dok", fra: 44, tittel: "D", avsnittsnummer: true, blokker: [{ type: "overskrift", tekst: "O" }, { type: "avsnitt", tekst: "Et avsnitt." }], markeringer: [{ id: "m", t: 45, tekst: "Et" }], kommentarer: [{ t: 46, ved: "m", tekst: "K", kilde: "kommentarer.md" }], erstatt: [{ t: 47, fra: "Et avsnitt.", til: "" }] },
    { type: "lovkort", id: "lov", fra: 50, lov: "Offentleglova", paragraf: "14", leddnr: 3, ledd: ["Kongen kan gi forskrift."], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" } },
    { type: "utheving", fra: 45, til: 47, mal: "dok.blokk:1" },
    { type: "utheving", fra: 41, til: 43, mal: "ark.rad:120" },
  ]));
});

/* ---------- Negative tester for de nye reglene ---------- */

test("paragrafen skrives uten «§» (feil «paragraf»)", () => {
  harFeil(film([{ type: "lovkort", lov: "Offentleglova", paragraf: "§ 14", ledd: ["X"], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" } }]), "paragraf", /uten «§»/);
  harFeil(film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "lovsok", treff: [{ t: 1, lov: "Offentleglova", paragraf: "§14", utdrag: "X" }] } }] }]), "paragraf");
});

test("valgT etter «Vask» er feil", () => {
  harFeil(film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "sprakvask", for: "T", kjoringer: [{ t: 5, valgT: 6, malform: "bokmal", etter: "T" }] } }] }]), "tid", /valgT/);
});

test("et steg kan ikke bli ferdig før det starter", () => {
  harFeil(film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "samtale", tittel: "S", meldinger: [{ type: "verktoy", t: 3, steg: [{ t: 3, verktoy: "les_fil", ferdig: 2 }] }] } }] }]), "tid", /ferdig/);
});

test("kjøringen må stå under en oppgave som finnes (feil «indeks»)", () => {
  harFeil(film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "planlagt", oppgaver: [{ navn: "A", nar: "B" }], kjoringer: [{ status: "ok", nar: "i dag", oppgave: 1 }] } }] }]), "indeks");
});

test("form og grenser i skjemaet", () => {
  const leiv = (visning: Fritt, ekstra: Fritt = {}) => film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning }], ...ekstra }]);
  // Knapp som objekt med ukjent nøkkel, og et felt som går før det kommer.
  harFeil(leiv({ type: "forside" }, { popovere: [{ type: "dialog", t: 1, til: 5, tittel: "D", knapper: [{ tekst: "OK", primer: true }] }] }), "ukjent-nokkel", /Mente du «primar»/);
  harFeil(leiv({ type: "forside" }, { popovere: [{ type: "dialog", t: 1, til: 5, tittel: "D", knapper: ["OK"], felt: [{ type: "status", tekst: "S", t: 3, til: 2 }] }] }), "tid");
  // Tilkoblet: regelen og statusen er appens tekster.
  harFeil(leiv({ type: "koblinger", tilkoblet: [{ navn: "Gmail", status: "Tilkoblet", verktoy: 3, regel: "Spør av og til" }], kategorier: [] }), "verdi", /Spør/);
  harFeil(leiv({ type: "koblinger", tilkoblet: [{ navn: "Gmail", status: "OK", verktoy: 3, regel: "Spør alltid" }], kategorier: [] }), "verdi");
  // Mappe-hendelsen trenger et navn.
  harFeil(leiv({ type: "forside", skrivefelt: { hendelser: [{ type: "mappe", t: 1, mappe: "" }] } }), "lengde");
  // anbefalt og utlost har faste verdier.
  harFeil(leiv({ type: "planlagt", kjoringer: [{ status: "ok", nar: "i dag", utlost: "Automatisk" }] }), "verdi");
  // Regnearket: forsteRad fra 2, celle som «B4», positive bredder. leddnr fra 1.
  const ark = (x: Fritt) => film([{ type: "regneark", kolonner: ["A"], rader: [[1]], ...x }]);
  harFeil(ark({ forsteRad: 1 }), "tall");
  harFeil(ark({ valgt: [{ t: 1, celle: "B-4" }] }), "monster");
  harFeil(ark({ kolonnebredder: [0] }), "tall");
  harFeil(film([{ type: "lovkort", lov: "L", paragraf: "1", leddnr: 0, ledd: ["X"], kilde: { lov: "l", paragraf: "1", kontrollert: "2026-11-30" } }]), "tall");
});

test("advarsler for «Verktøy» og kolonnebredder som ikke passer", () => {
  const r1 = valider(film([{ type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "koblinger", kategorier: [{ tittel: "Verktøy", koblinger: [] }] } }] }]));
  assert.deepEqual(r1.feil, []);
  assert.ok(r1.advarsler.some((a) => a.regel === "verdi" && /Andre verktøy/.test(a.tekst)));
  const r2 = valider(film([{ type: "regneark", kolonner: ["A", "B"], rader: [[1, 2]], kolonnebredder: [1] }]));
  assert.ok(r2.advarsler.some((a) => a.regel === "antall" && /kolonnebredder/.test(a.tekst)));
});

test("ankere med synlige nummer er enerbaserte og innenfor lista (feil «anker»)", () => {
  const term = { type: "terminal", id: "git", linjer: [{ t: 1, type: "kommando", tekst: "git log" }, { t: 2, type: "utdata", tekst: "a" }, { t: 2.1, type: "utdata", tekst: "b" }] };
  harFeil(film([term, { type: "utheving", fra: 3, til: 5, mal: "git.linje:0" }]), "anker", /fra 1/);
  harFeil(film([term, { type: "utheving", fra: 3, til: 5, mal: "git.linje:4" }]), "anker", /bare 3/);
  ingenFeil(film([term, { type: "utheving", fra: 3, til: 5, mal: "git.linje:3" }]));
  const dok = { type: "dokument", id: "dok", tittel: "D", avsnittsnummer: true, blokker: [{ type: "overskrift", tekst: "O" }, { type: "avsnitt", tekst: "A" }, { type: "strek", linjer: 2 }] };
  harFeil(film([dok], { peker: [{ t: 2, mal: "dok.blokk:0" }] }), "anker", /¶ starter på 1/);
  harFeil(film([dok], { kamera: [{ t: 2, mal: "dok.blokk:3", zoom: 1.2 }] }), "anker", /¶1–¶2/);
  ingenFeil(film([dok], { peker: [{ t: 2, mal: "dok.blokk:2" }] }));
  // Uten avsnittsnummer er blokk:N nullbasert over alle blokkene.
  ingenFeil(film([{ ...dok, avsnittsnummer: false }], { peker: [{ t: 2, mal: "dok.blokk:0" }] }));
  harFeil(film([{ ...dok, avsnittsnummer: false }], { peker: [{ t: 2, mal: "dok.blokk:3" }] }), "anker");
  const ark = { type: "regneark", id: "ark", kolonner: ["A"], rader: [[1], [2]], forsteRad: 120 };
  harFeil(film([ark, { type: "utheving", fra: 1, til: 3, mal: "ark.rad:0" }]), "anker");
  harFeil(film([ark, { type: "utheving", fra: 1, til: 3, mal: "ark.celle:A5" }]), "anker", /rad 120/);
  ingenFeil(film([ark, { type: "utheving", fra: 1, til: 3, mal: "ark.celle:A121" }]));
  const kode = { type: "kodeeditor", id: "k", filnavn: "a.py", sprak: "python", kode: "a = 1\nb = 2" };
  harFeil(film([kode, { type: "pil", fra: 1, til: 3, start: [100, 100], mal: "k.linje:3" }]), "anker");
  // Regielementet steg viser tallene 1, 2, 3: ankeret er tallet som vises.
  const steg = { type: "steg", id: "s", punkter: ["Les", "Spør", "Godkjenn"] };
  harFeil(film([steg, { type: "utheving", fra: 1, til: 3, mal: "s.steg:0" }]), "anker", /fra 1/);
  harFeil(film([steg, { type: "utheving", fra: 1, til: 3, mal: "s.steg:4" }]), "anker", /bare 3 steg/);
  ingenFeil(film([steg, { type: "utheving", fra: 1, til: 3, mal: "s.steg:3" }]));
  const st = byggEl(steg as unknown as Snuttelement);
  assert.deepEqual(mangler(st.ankere, ["steg:1", "steg:2", "steg:3"]), []);
  assert.ok(!st.ankere.has("steg:0"), "steg:0 finnes ikke");
});

test("skjul og vis reiser ikke, og første nøkkel uten pekerStart reiser ikke", () => {
  const leiv = { type: "leivVindu", id: "app", visninger: [{ fra: 0, visning: { type: "forside" } }] };
  ingenFeil(film([leiv], { peker: [{ t: 0.1, mal: "app.send", handling: "klikk" }] }));
  harFeil(film([leiv], { pekerStart: [1480, 780], peker: [{ t: 0.1, mal: "app.send", handling: "klikk" }] }), "peker");
  ingenFeil(film([leiv], { peker: [{ t: 1, mal: "app.send" }, { t: 1.1, handling: "skjul" }, { t: 1.2, handling: "vis", mal: "app.pluss" }] }));
});

/* ---------- Motoren ---------- */

test("uten pekerStart tones pekeren inn ved første mål og reiser ikke dit", () => {
  const b = lagPekerbane([{ t: 2, mal: "x", handling: "klikk" }, { t: 4, mal: "y" }], [[500, 300], [900, 600]]);
  assert.equal(b.reiser[0], null, "ingen reise til første mål");
  assert.equal(pekerVed(b, 0).synlig, 0, "usynlig fra scenestart");
  const ved = pekerVed(b, 1.76);
  assert.ok(ved.synlig > 0.99 && Math.abs(ved.x - 500) < 2 && Math.abs(ved.y - 300) < 2, JSON.stringify(ved));
  // Med start: reiser derfra.
  const c = lagPekerbane([{ t: 2, mal: "x", handling: "klikk" }], [[500, 300]], [1480, 780]);
  assert.ok(c.reiser[0], "reiser fra pekerStart");
});

test("innhold med t <= 0 får historikktid, elementets egne tider står", () => {
  const e = medHistorikk({ type: "leivVindu", id: "app", fra: 0, flytt: [{ t: 0, plass: "venstre" }], visninger: [{ fra: 0, visning: { type: "samtale", tittel: "S", meldinger: [{ type: "bruker", t: 0, tekst: "A" }, { type: "leiv", t: 0.5, tekst: "B" }] } }] } as unknown as Snuttelement) as Fritt;
  assert.equal(e.fra, 0);
  assert.equal(e.flytt[0].t, 0);
  assert.equal(e.visninger[0].fra, 0);
  assert.equal(e.visninger[0].visning.meldinger[0].t, HISTORIKK);
  assert.equal(e.visninger[0].visning.meldinger[1].t, 0.5);
});

test("et steg uten ferdig er ferdig ved neste hendelse, men høyst 1,5 s etter t", () => {
  const linje = { type: "verktoy", t: 1, steg: [{ t: 1, verktoy: "les_fil", fil: "a.md" }, { t: 5, verktoy: "les_fil", fil: "b.md" }] } as Verktoylinje;
  const p = _intern.planleggVerktoy(linje, [], [6]);
  assert.equal(p.steg[0].ferdig, 2.5, "høyst 1,5 s");
  assert.equal(p.steg[1].ferdig, 6, "når svaret begynner");
  assert.match(p.linje(3).tekst, /^Brukte 1 verktøy|Leste/);
  const egen = _intern.planleggVerktoy({ ...linje, steg: [{ t: 1, verktoy: "les_fil", fil: "a.md", ferdig: 4 }] }, [], []);
  assert.equal(egen.steg[0].ferdig, 4);
  assert.match(egen.linje(3).tekst, /…$/, "spinner til ferdig");
});

test("en avslått godkjenning uten steg får linjen «Avslått: …» i verktøylinjen", () => {
  const g = { type: "godkjenning", _id: "g2", t: 5, verktoy: "rediger_fil", fil: "plan.md", svar: { t: 8, valg: "avsla" } } as Godkjenning & { _id: string };
  const ut = _intern.medAvslatteSteg([{ type: "leiv", _id: "svar1", t: 4, tekst: "Jeg endrer planen." }, g]);
  assert.equal(ut.length, 3);
  const linje = ut[1] as Verktoylinje & { _id: string };
  assert.equal(linje._id, "g2.verktoy");
  const p = _intern.planleggVerktoy(linje, [g]);
  assert.equal(p.linje(6).synlig, false, "skjult mens kortet venter");
  const etter = p.linje(9);
  assert.equal(etter.ikon, "kryss");
  assert.match(etter.tekst, /^Avslått: endre plan\.md/);
  // Står steget i en linje fra før, legges det ikke til en ny.
  const med = _intern.medAvslatteSteg([{ type: "verktoy", _id: "v1", t: 4, steg: [{ t: 4.5, verktoy: "rediger_fil", fil: "plan.md" }] } as Verktoylinje & { _id: string }, g]);
  assert.equal(med.length, 2);
});

test("skrivehendelsen «mappe» planlegges", () => {
  const p = planleggFelt([{ type: "mappe", t: 2, mappe: "Saker" }, { type: "skriv", t: 1, tekst: "a" }], 1);
  assert.deepEqual(p.mapper, [{ t: 2, mappe: "Saker" }]);
});

test("primærknappen er den siste synlige, eller den med primar", () => {
  const k = [{ tekst: "Avbryt", til: 9 }, { tekst: "Logg inn", til: 4 }, { tekst: "Ferdig", t: 9 }];
  assert.equal(primarVed(k, 1), "Logg inn");
  assert.equal(primarVed(k, 5), "Avbryt");
  assert.equal(primarVed(k, 10), "Ferdig");
  const ingen = [{ tekst: "Avbryt", til: 9, primar: false }, { tekst: "Logg inn", til: 4 }, { tekst: "Ferdig", t: 9 }];
  assert.equal(primarVed(ingen, 5), undefined, "ingen primærknapp mens Leiv venter");
  assert.equal(primarVed(ingen, 1), "Logg inn");
});

/* ---------- Primitivene: ankere og tekster ---------- */

test("Leiv-vinduet: ankerne fra tilleggene", () => {
  const { ankere, html } = byggEl(
    vindu(
      { type: "lovsok", treff: [{ t: 1, lov: "Forvaltningsloven", paragraf: "48", utdrag: "X", merknad: "Ikke i kraft" }] },
      {
        sidepanel: { prosjekter: ["P"], samtaler: [{ tittel: "Ny", t: 2 }, { tittel: "Gammel" }], planlagte: [{ tittel: "Morgenoversikt" }] },
        popovere: [
          { type: "dialog", id: "d", t: 1, til: 9, tittel: "D", fot: "Kilder: X", felt: [{ type: "tekst", etikett: "Navn" }, { type: "tekstomrade", etikett: "Instrukser", tips: "Gjelder alle samtaler." }], knapper: ["Avbryt", "OK"] },
        ],
      },
    ) as unknown as Snuttelement,
  );
  assert.deepEqual(mangler(ankere, ["treff:0", "treff:0.merknad", "sidepanel.nyttProsjekt", "sidepanel.samtale:0", "sidepanel.samtale:1", "sidepanel.planlagt:0", "d.lukk", "d.felt:1.info", "d.knapp:OK"]), []);
  assert.match(html, /class="fe-kilder sn-lv-dialogfot">Kilder: X</);
  assert.match(html, /class="info-boble"[^>]*>Gjelder alle samtaler\.</);
  assert.match(html, /class="knapp primar"[^>]*>OK</);
});

test("siden «Nytt prosjekt» og instruksene sammenfoldet med første linje", () => {
  const ny = byggEl(vindu({ type: "prosjekt", navn: "P", mappe: "~/P", ny: { felt: [{ type: "tekst", etikett: "Navn" }, { type: "mappe", etikett: "Mappe", sti: "~/P" }], knapper: ["Avbryt", "Opprett"] } }) as unknown as Snuttelement);
  assert.match(ny.html, /<h1 class="pr-tittel">Nytt prosjekt<\/h1>/);
  assert.deepEqual(mangler(ny.ankere, ["ny.felt:0", "ny.felt:1", "ny.knapp:Bytt", "ny.knapp:Opprett"]), []);
  const lukket = byggEl(vindu({ type: "prosjekt", navn: "P", mappe: "~/P", instrukser: "Svar på nynorsk.\nVær kort." }) as unknown as Snuttelement);
  assert.match(lukket.html, /aria-expanded="false"[^]*class="pr-fold-hint">Svar på nynorsk\.</);
  assert.doesNotMatch(lukket.html, /Vær kort/);
  const apen = byggEl(vindu({ type: "prosjekt", navn: "P", mappe: "~/P", instrukser: "Svar på nynorsk.\nVær kort.", instrukserApen: true }) as unknown as Snuttelement);
  assert.match(apen.html, /Vær kort/);
});

test("Tilkoblet, «Anbefalt» og kjøringen under oppgaven", () => {
  const kb = byggEl(vindu({ type: "koblinger", tilkoblet: [{ navn: "Gmail", status: "Tilkoblet", verktoy: 12, regel: "Spør ved endringer" }], kategorier: [{ tittel: "Verktøy", koblinger: [{ navn: "GitHub" }] }] }) as unknown as Snuttelement);
  assert.deepEqual(mangler(kb.ankere, ["tilkoblet:Gmail", "tilkoblet:Gmail.regel", "tilkoblet:Gmail.meny"]), []);
  assert.match(kb.html, /12 verktøy/);
  assert.match(kb.html, /Andre verktøy/);
  // Haken i katalogen kommer samtidig med raden i «Tilkoblet» (her ved 18 s), ikke før.
  const ny = byggEl(vindu({
    type: "koblinger",
    tilkoblet: [{ navn: "Gmail", status: "Tilkoblet", verktoy: 12, regel: "Spør ved endringer" }, { navn: "Microsoft 365 og Outlook", status: "Tilkoblet", verktoy: 9, regel: "Spør ved endringer", t: 18 }],
    kategorier: [{ tittel: "E-post og kalender", koblinger: [{ navn: "Gmail" }, { navn: "Microsoft 365 og Outlook" }] }],
  }) as unknown as Snuttelement);
  const haker = [...ny.html.matchAll(/<span class="kb-lagt-til"( style="display:none")?>/g)].map((m) => Boolean(m[1]));
  assert.deepEqual(haker, [false, true], "Gmail har hake fra start, Microsoft 365 først ved t");
  const pl = byggEl(vindu({
    type: "planlagt", oppgaver: [{ navn: "Morgenoversikt", nar: "Hverdager kl. 07.30" }],
    kjoringer: [{ status: "ok", nar: "i dag kl. 07.30", oppgave: 0 }, { status: "ok", nar: "i dag kl. 09.12", utlost: "Manuelt" }],
  }) as unknown as Snuttelement);
  assert.match(pl.html, /pl-rad-info[^]*pl-siste[^]*Fullført[^]*i dag kl\. 07\.30[^]*kjoring:0\.apne/);
  assert.match(pl.html, /Siste kjøringer[^]*pl-utlost">Manuelt</);
  const sk = byggEl(vindu({ type: "planlagt", skjema: { fra: 0, navn: "M", oppdrag: "O", tidsplan: { type: "en-gang", klokkeslett: "07:30" }, forhandsvisning: "F", tilgang: "filer", anbefalt: "filer" } }) as unknown as Snuttelement);
  assert.match(sk.html, /Lage og endre filer i arbeidsmappen<\/span><span class="etikett marine">Anbefalt/);
});

test("ferdighetsvelger.rad:N og mappebrikken med alle navnene", () => {
  const { ankere, html } = byggEl(vindu({ type: "forside", skrivefelt: { hendelser: [{ type: "mappe", t: 1, mappe: "Saker" }, { type: "ferdighetsvelger", t: 2, til: 4, ferdigheter: ["A", "B"] }] } }) as unknown as Snuttelement);
  assert.deepEqual(mangler(ankere, ["ferdighetsvelger.ferdighet:1", "mappe"]), []);
  assert.match(html, /data-anker="ferdighetsvelger\.ferdighet:1"/);
  assert.match(html, /kp-mappenavn"[^>]*>Saker</);
});

test("lenker i et Leiv-svar får lenke:N", () => {
  const { ankere } = byggEl(vindu({ type: "samtale", tittel: "S", meldinger: [{ type: "leiv", id: "svar", t: 0, tekst: "Se [a](https://a.example) og [b](https://b.example)." }] }) as unknown as Snuttelement);
  assert.deepEqual(mangler(ankere, ["svar.lenke:0", "svar.lenke:1"]), []);
});

test("mappens liste, terminalens linje:1 og kommentarens kilde", () => {
  assert.ok(byggEl({ type: "mappe", id: "m", sti: "~/A", filer: [{ navn: "a.md" }] } as Snuttelement).ankere.has("liste"));
  const term = byggEl({ type: "terminal", id: "t", linjer: [{ t: 1, type: "kommando", tekst: "ls" }, { t: 2, type: "utdata", tekst: "a" }] } as Snuttelement);
  assert.deepEqual(mangler(term.ankere, ["linje:1", "linje:2"]), []);
  assert.ok(!term.ankere.has("linje:0"));
  const dok = byggEl({
    type: "dokument", id: "d", tittel: "T", avsnittsnummer: true,
    blokker: [{ type: "overskrift", tekst: "O" }, { type: "avsnitt", tekst: "Ett avsnitt." }, { type: "tabell", kolonner: ["A"], rader: [["1"]] }, { type: "strek", linjer: 2 }],
    markeringer: [{ id: "m", t: 1, tekst: "Ett" }], kommentarer: [{ t: 2, ved: "m", tekst: "K", kilde: "kommentarer.md" }],
  } as Snuttelement);
  assert.deepEqual([...dok.ankere].filter((a) => a.startsWith("blokk:")).sort(), ["blokk:1", "blokk:2"], "bare ¶1 og ¶2");
  assert.match(dok.html, /sn-kommentar-kilde[^>]*>fra kommentarer\.md</);
});

test("regnearket med forsteRad, antallRader, kolonnebredder og valgt celle", () => {
  const { ankere, html, meldinger } = byggEl({
    type: "regneark", id: "ark", plass: [0, 0, 1000, 600], kolonner: ["Elev", "Tall"], rader: [["E1", 1], ["E2", 2]],
    forsteRad: 120, antallRader: 400, kolonnebredder: [3, 1], valgt: [{ t: 1, celle: "B121", formel: "=A121" }],
  } as Snuttelement);
  assert.deepEqual(meldinger, []);
  assert.deepEqual(mangler(ankere, ["rad:1", "rad:120", "rad:121", "celle:B121", "kolonne:B"]), []);
  assert.ok(!ankere.has("rad:2"), "rad 2 vises ikke");
  assert.match(html, /400 rader/);
  assert.match(html, /<span class="sn-ra-nr">120<\/span>/);
  // Bredden deles 3:1 av (1000 − 2 − 64) sp.
  assert.match(html, /style="width:700px"/);
  assert.match(html, /style="width:233px"/);
});

test("lovkortet viser «tredje ledd», og lovsjekken sammenligner med det leddet", () => {
  assert.equal(leddtekst(5, 1), "femte ledd");
  assert.equal(leddtekst(1, 2), "første og andre ledd");
  assert.equal(leddtekst(2, 3), "andre til fjerde ledd");
  const e = { type: "lovkort", id: "l", variant: "kort", lov: "Offentleglova", paragraf: "14", leddnr: 3, ledd: ["Kongen kan gi forskrift."], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" } } as Snuttelement;
  assert.match(byggEl(e).html, /§ 14<span class="sn-lk-leddnr"> tredje ledd<\/span>/);
  const lov = { tittel: "Offentleglova – offl § 14", lovnavn: "Offentleglova", paragraf: "14", overskrift: "", lenke: "", ledd: [{ tekst: "Første.", punkter: [] }, { tekst: "Andre.", punkter: [] }, { tekst: "Kongen kan gi forskrift.", punkter: [] }] };
  assert.deepEqual(sjekkParagraf({ ...e, overskrift: undefined }, lov).avvik, []);
  const feil = sjekkParagraf({ ...e, leddnr: 2, overskrift: undefined }, lov).avvik;
  assert.equal(feil.length, 1);
  assert.match(feil[0], /andre ledd/);
  assert.match(sjekkParagraf({ ...e, leddnr: 4, overskrift: undefined }, lov).avvik[0], /bare 3 ledd/);
});

/* ---------- Motorbiten ---------- */

test("motoren henter ikke valider() eller format.ts når den kjører, og primitivene lastes for seg", () => {
  const mappe = path.join(ROT, "ui/src/snutt");
  const filer = [
    ...fs.readdirSync(mappe).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(mappe, f)),
    ...fs.readdirSync(path.join(mappe, "primitiver")).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(mappe, "primitiver", f)),
    ...fs.readdirSync(path.join(mappe, "primitiver/leiv")).map((f) => path.join(mappe, "primitiver/leiv", f)),
  ];
  // Bare disse kan hente format.ts når de kjører (de laster valideringen selv).
  const unntak = new Set(["format.ts", "valider.ts", "render.tsx", "Forfattervisning.tsx", "skjema.ts"]);
  const brudd = filer.filter((f) => !unntak.has(path.basename(f)) && /import\s*\{(?![^}]*^\s*type\b)[^}]*\}\s*from\s*"(\.\.?\/)+format"/m.test(fs.readFileSync(f, "utf8").replace(/import type[^;]*;/g, "")));
  assert.deepEqual(brudd.map((f) => path.relative(ROT, f)), []);
  const index = fs.readFileSync(path.join(mappe, "primitiver/index.ts"), "utf8");
  assert.match(index, /leivVindu: \(\) => import\("\.\/leiv\/vindu"\)/);
  assert.doesNotMatch(index, /^import "\.\/leiv\/vindu";/m);
  assert.deepEqual([...typerI({ scener: [{ elementer: [{ type: "gruppe", barn: [{ type: "kort" }] }, { type: "leivVindu" }] }] } as never)].sort(), ["gruppe", "kort", "leivVindu"]);
});
