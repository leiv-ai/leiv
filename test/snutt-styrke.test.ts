/**
 * Delen «Styrke» i filmenes modellvelger og tillegget på modellknappen: typene og
 * valideringen (med negative tester), forløpet (nivå, bryter og tillegg over tid), markupen med appens klasser og
 * ankere, og tekstene for Claude Codes verktøy `Workflow` (Ultracode) i verktøylinjen og på godkjenningskortet.
 */
import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Element as Snuttelement, LeivVindu, Styrkedel } from "../ui/src/snutt/format.ts";

(globalThis as Record<string, unknown>).React = React;

const { valider, STYRKENIVAER, ULTRATEKST, VERKTOY_MED_GODKJENNINGSTEKST, VERKTOY_MED_STEGTEKST } = await import("../ui/src/snutt/format.ts");
const { hentPrimitiv, enkelByggekontekst } = await import("../ui/src/snutt/primitiv.ts");
const { lastPrimitiver } = await import("../ui/src/snutt/primitiver/index.ts");
await lastPrimitiver();
const { styrkeForlop, styrkeVed, STYRKE_SVAR } = await import("../ui/src/snutt/primitiver/leiv/popovere.tsx");
const { filmHandling, filmstegTekst } = await import("../ui/src/komponenter/samtale/stegtekst.ts");

type Fritt = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/* ---------- Hjelpere ---------- */

const RADER = { tittel: "Abonnement", grupper: [{ tittel: "Claude-abonnementet", under: "via Claude Code", rader: [{ navn: "Claude Opus 5.5", sted: "sky" }, { navn: "Claude Sonnet 5.5", sted: "sky" }] }] };
const STYRKE: Styrkedel = {
  nivaer: ["Lav", "Middels", "Høy", "Ekstra høy", "Maks"],
  valgt: "Middels",
  ultra: { navn: "Ultracode" },
  hendelser: [{ t: 4, niva: "Høy" }, { t: 6, ultra: true }],
};

/** Et Leiv-vindu med forsiden og modellvelgeren åpen 2–9 s. */
function vindu(styrke: Fritt = STYRKE, modell: Fritt = { navn: "Claude Opus 5.5", sted: "sky", via: "claude-code", tillegg: "Middels" }): Fritt {
  return {
    type: "leivVindu", id: "app",
    visninger: [{ fra: 0, visning: { type: "forside", skrivefelt: { modell } } }],
    popovere: [{ type: "modellvelger", t: 2, til: 9, deler: [RADER], valgt: "Claude Opus 5.5", styrke }],
  };
}

/** En gyldig film med én scene. */
function film(elementer: Fritt[]): Fritt {
  return {
    format: 1, id: "styrke-prove", tittel: "Prøve", beskrivelse: "Prøvefilm for styrke.", varighet: 70,
    kapitler: [{ start: 0, tittel: "En" }, { start: 30, tittel: "To" }],
    scener: [{ id: "a", varighet: 70, alt: "Prøve.", elementer: [{ type: "personkort", navn: "Hanne Larsen", rolle: "Saksbehandler, Fjordvik kommune", fra: 0.5, til: 4 }, ...elementer] }],
  };
}
function harFeil(s: Fritt, regel: string, tekst?: RegExp) {
  const r = valider(s);
  assert.ok(r.feil.some((f) => f.regel === regel && (!tekst || tekst.test(f.tekst))), `forventet feil «${regel}»${tekst ? ` ${tekst}` : ""}, fikk ${JSON.stringify(r.feil)}`);
}
function ingenFeil(s: Fritt) {
  const r = valider(s);
  assert.deepEqual(r.feil, [], JSON.stringify(r.feil, null, 1));
  return r;
}
function byggEl(e: Snuttelement) {
  const p = hentPrimitiv(e.type);
  assert.ok(p, `${e.type} er registrert`);
  const k = enkelByggekontekst({ id: e.id ?? "x", klikk: () => [] });
  const { node, tegn } = (p as unknown as { bygg(e: Snuttelement, k: unknown): { node: React.ReactNode; tegn(t: number, tk: unknown): void } }).bygg(e, k);
  const html = renderToStaticMarkup(node as React.ReactElement);
  const ankere = new Set([...html.matchAll(/data-anker="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&")));
  for (const t of [0, 2.5, 4.2, 6.5, 12]) tegn(t, { t, redusert: false });
  return { html, ankere, meldinger: k.meldinger };
}

/* ---------- Typene og valideringen ---------- */

test("nivåene og linjen under bryteren er ordrett som i appen", () => {
  assert.deepEqual([...STYRKENIVAER], ["Av", "På", "Lav", "Middels", "Høy", "Ekstra høy", "Maks"]);
  assert.equal(ULTRATEKST, "Flere agenter deler opp og kontrollerer arbeidet. Tar lengre tid og bruker mer.");
});

test("delen «Styrke», tillegget på knappen og Workflow er gyldige", () => {
  const r = ingenFeil(film([
    vindu(),
    {
      type: "leivVindu", id: "app2", fra: 10,
      visninger: [{
        fra: 0,
        visning: {
          type: "samtale", tittel: "Kontroller tallene",
          meldinger: [
            { type: "bruker", t: 11, tekst: "Kontroller tallene i kapittel 1–6." },
            { type: "godkjenning", t: 12, verktoy: "Workflow", forhandsvisning: { type: "kode", innhold: "Kontroller tallene\nFaser: Les · Kontroller", apen: 13 }, svar: { t: 15, valg: "tillat" } },
            { type: "verktoy", t: 15.4, steg: [{ t: 15.4, verktoy: "Workflow" }] },
            { type: "system", t: 20, tekst: "Ultracode av" },
          ],
          skrivefelt: { modell: { navn: "Claude Opus 5.5", sted: "sky", tillegg: "Ultracode" } },
        },
      }],
    },
  ]));
  assert.deepEqual(r.advarsler.filter((a) => a.regel === "verktoy"), [], "Workflow har egen tekst i verktøylinjen og på kortet");
  // Modeller med bare av og på.
  ingenFeil(film([vindu({ nivaer: ["Av", "På"], valgt: "På", hendelser: [{ t: 3, niva: "Av" }] }, { navn: "Qwen3 8B", sted: "lokal", tillegg: "På" })]));
  // Ultra (Codex): bryteren uten nivåendringer.
  ingenFeil(film([vindu({ nivaer: ["Lav", "Middels", "Høy", "Ekstra høy", "Maks"], valgt: "Lav", ultra: { navn: "Ultra", pa: false }, hendelser: [{ t: 3, ultra: true }] })]));
});

test("valgt og nivåene i hendelsene må finnes i «nivaer» (feil «verdi»)", () => {
  harFeil(film([vindu({ ...STYRKE, valgt: "Høyest" })]), "verdi");
  harFeil(film([vindu({ nivaer: ["Lav", "Middels", "Høy"], valgt: "Lav", hendelser: [{ t: 3, niva: "Maks" }] })]), "verdi", /«Maks» er ikke et av nivåene/);
  harFeil(film([vindu({ nivaer: ["Lav", "Lav"] })]), "verdi", /to ganger/);
  harFeil(film([vindu({ nivaer: ["På", "Lav", "Høy"] })]), "verdi", /«På» står bare sammen med «Av»/);
});

test("bryteren må finnes før den kan klikkes, og valgene skjer mens velgeren er åpen", () => {
  harFeil(film([vindu({ nivaer: ["Lav", "Middels"], valgt: "Lav", hendelser: [{ t: 3, ultra: true }] })]), "verdi", /Bryteren finnes ikke/);
  harFeil(film([vindu({ ...STYRKE, hendelser: [{ t: 9.5, niva: "Lav" }] })]), "tid", /velgeren står bare åpen/);
  harFeil(film([vindu({ ...STYRKE, hendelser: [{ t: 1, niva: "Lav" }] })]), "tid");
});

test("ukjente nøkler og ukjente nivåer stoppes av skjemaet", () => {
  harFeil(film([vindu({ ...STYRKE, ekstra: true })]), "ukjent-nokkel");
  harFeil(film([vindu({ nivaer: ["Lav", "Kjempehøy"] })]), "verdi");
  harFeil(film([vindu({ ...STYRKE, ultra: { navn: "Ultrathink" } })]), "verdi");
  harFeil(film([vindu(STYRKE, { navn: "Claude Opus 5.5", sted: "sky", tilleg: "Høy" })]), "ukjent-nokkel");
});

test("et nivåvalg mens «Ultra» er på, gir en advarsel (nivåene er låst i appen)", () => {
  const r = valider(film([vindu({ nivaer: ["Lav", "Middels", "Høy", "Ekstra høy", "Maks"], valgt: "Lav", ultra: { navn: "Ultra", pa: true }, hendelser: [{ t: 3, niva: "Høy" }] })]));
  assert.ok(r.advarsler.some((a) => /låst på «Maks»/.test(a.tekst)), JSON.stringify(r.advarsler));
});

/* ---------- Forløpet ---------- */

test("forløpet: nivået og tillegget bytter 0,1 s etter klikket, og bryteren gir «Ultracode»", () => {
  const f = styrkeForlop(STYRKE);
  assert.equal(STYRKE_SVAR, 0.1);
  assert.deepEqual(f.map((x) => [x.niva, x.ultra, x.tillegg, x.last]), [
    ["Middels", false, "Middels", false],
    ["Høy", false, "Høy", false],
    ["Høy", true, "Ultracode", false],
  ]);
  assert.equal(styrkeVed(f, 4.05).niva, "Middels", "før svaret");
  assert.equal(styrkeVed(f, 4.1).niva, "Høy");
  assert.equal(styrkeVed(f, 6.2).tillegg, "Ultracode");
});

test("forløpet: «Ultra» (Codex) markerer «Maks» og låser nivåene, og av igjen viser samtalens nivå", () => {
  const f = styrkeForlop({ nivaer: ["Lav", "Middels", "Høy", "Ekstra høy", "Maks"], valgt: "Lav", ultra: { navn: "Ultra" }, hendelser: [{ t: 8, ultra: false }, { t: 3, ultra: true }] });
  assert.deepEqual(f.map((x) => [x.t, x.niva, x.tillegg, x.last]), [
    [-Infinity, "Lav", "Lav", false],
    [3.1, "Maks", "Ultra", true],
    [8.1, "Lav", "Lav", false],
  ]);
  assert.equal(styrkeForlop({ nivaer: ["Lav", "Høy"] })[0]!.tillegg, undefined, "uten valgt nivå: ingen tillegg");
});

/* ---------- Markupen ---------- */

test("modellvelgeren tegner delen «Styrke» med appens klasser og ankere", () => {
  const { html, ankere, meldinger } = byggEl(vindu() as unknown as Snuttelement);
  assert.deepEqual(meldinger, []);
  for (const n of ["modellvelger.styrke", "modellvelger.styrke:Lav", "modellvelger.styrke:Ekstra høy", "modellvelger.styrke:Maks", "modellvelger.ultra"]) assert.ok(ankere.has(n), n);
  for (const k of ["mv-styrke", "mv-styrke-hode", "mv-styrke-tittel", "segment mv-styrke-valg", "mv-ultra", "bryter-ramme", "mv-ultra-tekst", "info-knapp"]) assert.match(html, new RegExp(`class="${k}"`), k);
  assert.match(html, /class="mv-styrke-tittel">Styrke</);
  assert.match(html, /aria-pressed="true"[^>]*>Middels</);
  assert.match(html, /class="bryter"[^>]*\/?>(<\/span>)?<span>Ultracode<\/span>/);
  assert.ok(html.includes(ULTRATEKST));
  // Delen står mellom listen og «Legg til modell».
  assert.ok(html.indexOf("mv-rader") < html.indexOf("mv-styrke") && html.indexOf("mv-styrke") < html.indexOf("Legg til modell"));
  // Knappen i skrivefeltet har tillegget etter navnet.
  assert.match(html, /class="kp-modellnavn">Claude Opus 5\.5<\/span><span class="kp-modelltillegg">Middels<\/span>/);
  // Med tillegget får knappen plass som i appen (med-tillegg og 320 px), så navnet ikke kuttes («Claude O… · Ultracode»).
  assert.match(html, /class="kp-modellknapp mv-knapp med-tillegg"/);
  const snuttcss = fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "stiler", "snutt.css"), "utf8");
  assert.match(snuttcss, /\.sn-lv \.kp-modellknapp\.med-tillegg \{ max-width: 320px; \}/);
});

test("uten «styrke» er modellvelgeren og knappen som før", () => {
  const e = vindu() as unknown as LeivVindu;
  const uten = { ...e, popovere: [{ ...(e.popovere![0] as object), styrke: undefined }], visninger: [{ fra: 0, visning: { type: "forside", skrivefelt: { modell: { navn: "NB Borealis 4B", sted: "lokal" } } } }] };
  const { html } = byggEl(uten as unknown as Snuttelement);
  assert.doesNotMatch(html, /mv-styrke|kp-modelltillegg|med-tillegg/);
});

/* ---------- Ultracode: tekstene fra appen (stegtekst.ts) ---------- */

test("Workflow får appens tekster: «Starter/Startet en arbeidsflyt» og «Starte en arbeidsflyt?»", () => {
  assert.ok(VERKTOY_MED_STEGTEKST.includes("Workflow"));
  assert.ok(VERKTOY_MED_GODKJENNINGSTEKST.includes("Workflow"));
  // Excel- og økonomifilmene viser «Leste tabellen …» og «Lagre figuren …», som i appen (stegtekst.ts).
  for (const v of ["les_tabell", "lag_figur", "forhandsvis_fil"]) assert.ok(VERKTOY_MED_STEGTEKST.includes(v), v);
  assert.ok(VERKTOY_MED_GODKJENNINGSTEKST.includes("lag_figur"));
  assert.equal(filmstegTekst({ verktoy: "Workflow" }, false), "Starter en arbeidsflyt");
  assert.equal(filmstegTekst({ verktoy: "Workflow" }, true), "Startet en arbeidsflyt");
  assert.equal(filmHandling({ verktoy: "Workflow" }).setning, "Starte en arbeidsflyt");
});
