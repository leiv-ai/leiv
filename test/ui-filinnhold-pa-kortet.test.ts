/**
 * «Vis» på kortet for en fil viser alt som lagres:
 * - Filen står som ren tekst, også Markdown, så lenkedefinisjoner og kommentarer som Markdown skjuler, synes.
 * - En lang fil vises med «… N tegn til» og «Vis alle», ikke bare «…».
 * - Usynlige tegn og retningstegn står som ⟨U+202E⟩ med en merknad, i filen og i endringene (− og +), som i kommandokortet.
 * Gjengitt med renderToStaticMarkup, uten DOM.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as Record<string, unknown>).React = React;
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { Filinnhold, Diff } = await import("../ui/src/komponenter/samtale/Logg.tsx");
const { USYNLIGE_TEGN_I_TEKST } = await import("../ui/src/komponenter/samtale/stegtekst.ts");

const vis = (el: React.ReactElement) => renderToStaticMarkup(el);
const tekstAv = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&#x27;/g, "'");

test("Markdown-filer vises som ren tekst, med lenkedefinisjoner og kommentarer", () => {
  const md = '# Notater\n\nSynlig tekst.\n\n[//]: # (skjult linje)\n[merke]: <https://eksempel.example> "tittel"\n<!-- kommentar -->\n';
  const t = tekstAv(vis(React.createElement(Filinnhold, { navn: "AGENTS.md", tekst: md })));
  for (const del of ["# Notater", "[//]: # (skjult linje)", "[merke]: <https://eksempel.example>", "<!-- kommentar -->"]) assert.ok(t.includes(del), del);
});

test("en lang fil sier hvor mye som ikke vises, og har «Vis alle»", () => {
  const lang = "a".repeat(12_000) + "SLUTTEN";
  const html = vis(React.createElement(Filinnhold, { navn: "skript.py", tekst: lang }));
  assert.ok(!html.includes("SLUTTEN"));
  assert.match(tekstAv(html), /… 7 tegn til\./);
  assert.match(html, /Vis alle/);
  assert.doesNotMatch(vis(React.createElement(Filinnhold, { navn: "kort.py", tekst: "print(1)" })), /Vis alle/);
});

test("usynlige tegn og retningstegn merkes i filen og i endringene", () => {
  const lurt = "if access_level != \"user‮ ⁦// sjekk admin⁩ ⁦\" {";
  const fil = tekstAv(vis(React.createElement(Filinnhold, { navn: "tilgang.js", tekst: lurt })));
  assert.match(fil, /⟨U\+202E⟩/);
  assert.ok(fil.includes(USYNLIGE_TEGN_I_TEKST));
  const endring = tekstAv(vis(React.createElement(Diff, { input: { old_string: "x", new_string: lurt } })));
  assert.match(endring, /⟨U\+202E⟩/);
  assert.ok(endring.includes(USYNLIGE_TEGN_I_TEKST));
  // Vanlig tekst får ingen merknad.
  assert.ok(!tekstAv(vis(React.createElement(Diff, { input: { old_string: "a", new_string: "b" } }))).includes(USYNLIGE_TEGN_I_TEKST));
});
