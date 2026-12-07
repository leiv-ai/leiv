/**
 * Merknaden om betaversjonen (ui/src/beta.ts og komponenter/Betamerknad.tsx): den står på vilkårssiden, som nye brukere
 * ser før alt annet, og på «Om Leiv», med samme tekst i docs/om-leiv.md. Den vises bare når versjonen er en beta.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

const g = globalThis as Record<string, unknown>;
g.React = React;
g.window ??= new EventTarget();
g.location ??= { hash: "#/", pathname: "/", search: "" };

// Sidene importerer .svg og .css (Vite). I Node blir de tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { BETAMERKNAD, erBetaversjon } = await import("../ui/src/beta.ts");
const { Vilkar } = await import("../ui/src/sider/Vilkar.tsx");
const { OmLeiv } = await import("../ui/src/sider/OmLeiv.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
const ren = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const BETA = "0.3.0-beta.7";
const TEKST = "Dette er en betaversjon. Leiv testes fortsatt og kan ha feil. Les forslagene før du godkjenner dem, og ta sikkerhetskopi av viktige filer.";

test("teksten er kort og rolig, og bare betaversjoner regnes som beta", () => {
  assert.equal(`${BETAMERKNAD.tittel} ${BETAMERKNAD.tekst}`, TEKST);
  for (const v of [BETA, "0.3.0-beta.12", "1.0.0-beta.1"]) assert.equal(erBetaversjon(v), true, v);
  for (const v of ["0.3.0", "1.0.0", "0.2.0-test1", "0.3.0-beta", "0.3.0-beta.7-test1", "", undefined]) assert.equal(erBetaversjon(v), false, String(v));
});

test("versjonen i package.json er en beta, så merknaden vises i appen", () => {
  assert.equal(erBetaversjon(JSON.parse(les("package.json")).version), true);
});

const vilkarside = (versjon?: string) =>
  renderToStaticMarkup(
    React.createElement(Vilkar, {
      modus: "godta",
      status: { versjon, konfig: { oppsettFullfort: false }, vilkar: { versjon: "2026-12-05", godtatt: false } } as never,
      oppdater: async () => {},
    }),
  );

test("vilkårssiden viser merknaden under overskriften og før vilkårene, før Leiv tas i bruk", () => {
  const html = vilkarside(BETA);
  assert.match(html, /<\/h1><p class="betamerknad vk-beta" role="note"><svg [^>]*aria-hidden="true"/);
  assert.ok(ren(html).includes(TEKST));
  assert.ok(html.indexOf('class="betamerknad') < html.indexOf('class="vk-tekst'), "merknaden står over teksten");
  assert.ok(html.indexOf('class="betamerknad') < html.indexOf("Godta og fortsett"), "og før knappen");
  assert.doesNotMatch(vilkarside("0.3.0"), /betamerknad/, "ingen merknad i en vanlig versjon");
  assert.doesNotMatch(vilkarside(undefined), /betamerknad/);
});

test("«Om Leiv» viser merknaden under tittelen, og App sender med versjonen", () => {
  const html = renderToStaticMarkup(React.createElement(OmLeiv, { versjon: BETA }));
  assert.match(html, /<h1 class="sd-tittel">Om Leiv<\/h1><p class="betamerknad om-beta" role="note">/);
  assert.ok(ren(html).includes(TEKST));
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(OmLeiv, { versjon: "0.3.0" })), /betamerknad/);
  assert.match(les("ui/src/App.tsx"), /<OmLeiv fra=\{rute\.fra\} tilbake=\{forrigeSide\.current\} versjon=\{status\.versjon\} \/>/);
});

test("docs/om-leiv.md har den samme merknaden", () => {
  assert.ok(les("docs/om-leiv.md").replace(/\*\*/g, "").replace(/\s+/g, " ").includes(TEKST));
});
