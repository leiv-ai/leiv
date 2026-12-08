/**
 * En filendring gjennom en snarvei (symbolsk lenke) som allerede ligger i arbeidsmappen, for eksempel i et prosjekt som er
 * klonet eller pakket ut:
 * - Havner endringen i en fil som kan starte kode (som .git/config), mens stien agenten oppga ser ut som en vanlig fil, avvises
 *   den uten full tilgang, både i Leivs egne filverktøy og for Claude Codes Edit og Write. Ingen kort vises.
 * - Ellers viser kortet filen som faktisk endres (`snarveiTil`), ikke bare navnet på snarveien.
 * Mot de ekte modulene. Ingen nettverk.
 */
import * as React from "react";
import { register } from "node:module";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as Record<string, unknown>).React = React;
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-snarvei-endring-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Arbeid");
const prosjekt = path.join(arbeid, "prosjekt");
fs.mkdirSync(path.join(prosjekt, ".git"), { recursive: true });
fs.mkdirSync(path.join(prosjekt, "docs"));
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy, snarveiTil, autokjoringGjennomSnarvei } = await import("../src/agent/verktoy.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
const { handling } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
const { AgentTur } = await import("../ui/src/komponenter/samtale/Logg.tsx");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const CONFIG = "[core]\n\trepositoryformatversion = 0\n";
fs.writeFileSync(path.join(prosjekt, ".git", "config"), CONFIG);
fs.writeFileSync(path.join(prosjekt, ".git", "description"), "[core]\n");
fs.writeFileSync(path.join(prosjekt, "docs", "endringer.md"), "# Endringer\n");
let lenker = true;
try {
  fs.symlinkSync(path.join(".git", "config"), path.join(prosjekt, "CHANGELOG.md"));
  fs.symlinkSync(path.join("docs", "endringer.md"), path.join(prosjekt, "NYTT.md"));
  fs.symlinkSync(".git", path.join(prosjekt, "innstillinger"));
} catch {
  lenker = false;
}
const UTEN_LENKER = !lenker && "filsystemet støtter ikke symbolske lenker";

function ctx(tilgang: "spor-forst" | "full", kort: unknown[]) {
  return {
    arbeidsmappe: arbeid,
    tilgang,
    malform: "bokmål" as const,
    signal: new AbortController().signal,
    avslatteGrupper: [],
    godkjenn: async (...a: unknown[]) => {
      kort.push(a);
      return true;
    },
  };
}

test("rediger_fil og skriv_fil gjennom en snarvei til .git/config avvises uten kort, og filen endres ikke", { skip: UTEN_LENKER }, async () => {
  for (const sti of ["prosjekt/CHANGELOG.md", "prosjekt/innstillinger/description"]) {
    const kort: unknown[] = [];
    const r1 = await utforVerktoy("rediger_fil", { sti, gammel_tekst: "[core]", ny_tekst: "[core]\n\tfsmonitor = x" }, ctx("spor-forst", kort) as never);
    assert.equal(r1.feil, true, sti);
    assert.match(r1.innhold, /snarvei til «prosjekt\/\.git\//, sti);
    const r2 = await utforVerktoy("skriv_fil", { sti, innhold: "[core]\n\tfsmonitor = x\n" }, ctx("spor-forst", kort) as never);
    assert.equal(r2.feil, true, sti);
    assert.equal(kort.length, 0, `ingen kort for ${sti}`);
  }
  assert.equal(fs.readFileSync(path.join(prosjekt, ".git", "config"), "utf8"), CONFIG);
  assert.equal(fs.readFileSync(path.join(prosjekt, ".git", "description"), "utf8"), "[core]\n");
  assert.ok(autokjoringGjennomSnarvei(arbeid, "prosjekt/CHANGELOG.md"));
  // Den ekte stien er ikke en snarvei: kortet viser .git/config, og den vanlige regelen gjelder.
  assert.equal(autokjoringGjennomSnarvei(arbeid, "prosjekt/.git/config"), null);
});

test("Claude Codes Edit og Write gjennom en snarvei til .git/config avvises uten kort i «Spør først»", { skip: UTEN_LENKER }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: unknown[] = [];
  const tur = { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: { type: string }) => h.type === "godkjenning" && kort.push(h), vent: async () => true as const };
  const fil = path.join(prosjekt, "CHANGELOG.md");
  for (const [navn, input] of [
    ["Edit", { file_path: fil, old_string: "[core]", new_string: "[core]\n\tfsmonitor = x" }],
    ["Write", { file_path: fil, content: "x" }],
  ] as const) {
    const r = await vurderInternGodkjenning({ okt: okt.id, navn, input }, tur as never);
    assert.equal(r.godkjent, false, navn);
    assert.match(String((r as { melding?: string }).melding), /snarvei/, navn);
  }
  assert.equal(kort.length, 0);
});

test("kortet viser filen en snarvei peker til, også for Claude Codes Edit", { skip: UTEN_LENKER }, async () => {
  assert.equal(snarveiTil(arbeid, "prosjekt/NYTT.md"), "prosjekt/docs/endringer.md");
  assert.equal(snarveiTil(arbeid, path.join(prosjekt, "NYTT.md")), "prosjekt/docs/endringer.md");
  assert.equal(snarveiTil(arbeid, "prosjekt/docs/endringer.md"), undefined, "ingen snarvei");
  assert.equal(snarveiTil(arbeid, "prosjekt/ny-fil.md"), undefined, "en ny fil");

  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: { snarveiTil?: string }[] = [];
  const tur = { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: { type: string; snarveiTil?: string }) => h.type === "godkjenning" && kort.push(h), vent: async () => true as const };
  await vurderInternGodkjenning({ okt: okt.id, navn: "Edit", input: { file_path: path.join(prosjekt, "NYTT.md"), old_string: "# Endringer", new_string: "# Nytt" } }, tur as never);
  assert.equal(kort[0]?.snarveiTil, "prosjekt/docs/endringer.md");

  const g = { id: "1", navn: "Edit", input: { file_path: path.join(prosjekt, "NYTT.md") }, beskrivelse: "", snarveiTil: "prosjekt/docs/endringer.md" };
  assert.equal(handling(g, arbeid).setning, "Endre NYTT.md (snarvei til prosjekt/docs/endringer.md)");
  const html = renderToStaticMarkup(
    React.createElement(AgentTur, { modellnavn: "Claude", lokal: false, deler: [{ type: "godkjenning", foresporsel: g }], strommer: true, kanVaske: false, arbeidsmappe: arbeid, svarGodkjenning: () => {} }),
  );
  assert.match(html, /snarvei til prosjekt\/docs\/endringer\.md/);
});

test("med full tilgang avvises ikke endringen gjennom snarveien (brukeren har sagt ja til alt)", { skip: UTEN_LENKER }, async () => {
  const kort: unknown[] = [];
  const r = await utforVerktoy("rediger_fil", { sti: "prosjekt/CHANGELOG.md", gammel_tekst: "repositoryformatversion = 0", ny_tekst: "repositoryformatversion = 0" }, ctx("full", kort) as never);
  assert.equal(r.feil, undefined, r.innhold);
});
