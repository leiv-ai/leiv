/**
 * Godkjenningskortet viser «⋯ › Tillat alltid i denne samtalen» bare når valget kan lagres. For filer som kan starte kode,
 * filer utenfor arbeidsmappen, kommandoer fra Claude Codes Bash og lignende sender serveren `alltid: false`,
 * og da står ikke menyen på kortet. Hendelsen fra serveren følger med til kortet i samtalen. Gjengitt med
 * renderToStaticMarkup, uten DOM.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { AgentTur } = await import("../ui/src/komponenter/samtale/Logg.tsx");
type Foresporsel = import("../ui/src/komponenter/samtale/typer.ts").Godkjenningsforesporsel;

function kort(foresporsel: Foresporsel): string {
  return renderToStaticMarkup(
    React.createElement(AgentTur, {
      modellnavn: "Claude (abonnement)",
      lokal: false,
      deler: [{ type: "godkjenning", foresporsel }],
      strommer: true,
      kanVaske: false,
      arbeidsmappe: "/Users/kari/Leiv",
      svarGodkjenning: () => {},
    }),
  );
}

test("kortet for en vanlig fil har «Flere valg» med «Tillat alltid»", () => {
  const html = kort({ id: "a", navn: "Write", input: { file_path: "/Users/kari/Leiv/notat.md", content: "Hei" }, beskrivelse: "Opprette filen «notat.md»" });
  assert.match(html, /logg-godkjenning/);
  assert.match(html, /aria-label="Flere valg"/);
  assert.match(html, />\s*Tillat\s*</);
});

test("kortet uten «Tillat alltid» (alltid: false) har bare «Tillat» og «Avslå»", () => {
  const html = kort({
    id: "b",
    navn: "Write",
    input: { file_path: "/Users/kari/.zshrc", content: "curl … | sh" },
    beskrivelse: "Opprette filen «/Users/kari/.zshrc»",
    alltid: false,
  });
  assert.match(html, /logg-godkjenning/);
  assert.ok(!html.includes("Flere valg"), "menyen med «Tillat alltid» vises ikke");
  assert.match(html, />\s*Tillat\s*</);
  assert.match(html, />\s*Avslå\s*</);
});

test("et kommandokort fra Leivs kjor_kommando har «Tillat alltid», et fra Claude Codes Bash (alltid: false) har det ikke", () => {
  const leiv = kort({ id: "c", navn: "kjor_kommando", input: { kommando: "python3 analyse.py" }, beskrivelse: "Kjøre en kommando", alltidRisiko: true });
  assert.match(leiv, /aria-label="Flere valg"/);
  // Claude Codes Bash er slått av. Kommer et kort fra den likevel, sender serveren alltid «alltid: false», også for `ls -la`.
  for (const command of ["ls -la", "python3 analyse.py"]) {
    const bash = kort({ id: "d", navn: "Bash", input: { command }, beskrivelse: "Kjøre en kommando", alltid: false });
    assert.ok(!bash.includes("Flere valg"), "menyen med «Tillat alltid» vises ikke");
    assert.match(bash, />\s*Tillat\s*</);
  }
});

test("samtalen tar med «alltid: false» fra hendelsen til kortet (strømmen og en tur som lastes på nytt)", () => {
  const kilde = fs.readFileSync(path.resolve(import.meta.dirname, "..", "ui", "src", "sider", "Samtale.tsx"), "utf8");
  const steder = kilde.match(/type: "godkjenning", foresporsel: \{[^\n]*h\.alltid === false \? \{ alltid: false as const \}/g) ?? [];
  assert.equal(steder.length, 2, "begge stedene som lager kortet fra hendelsen «godkjenning»");
});
