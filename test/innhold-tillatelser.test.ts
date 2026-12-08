/**
 * «Tillat alltid» i Kontekst-panelet (restene fra kvalitetsrunden, punkt 6): nøklene vises som korte norske beskrivelser,
 * aldri som rå nøkler som «kommando:ls Møter» eller «mcp__leiv__skriv_fil».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { beskrivTillatelse } = await import("../ui/src/komponenter/samtale/tillatelser.ts");
const { alltidNokkelFor, lagringsnokkel } = await import("../src/agent/verktoy.ts");

const navn = (raa: string) => beskrivTillatelse(raa).navn;

test("kommandoer og nettsteder vises med det som er tillatt", () => {
  assert.equal(navn("kommando:ls Møter"), "Kommandoen «ls Møter»");
  // Den lagrede nøkkelen har arbeidsmappen etter et NUL-tegn. Den vises ikke.
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tillatelser-")));
  const lagret = lagringsnokkel(alltidNokkelFor("kjor_kommando", { kommando: "ls  -la" }, repo), repo, "kjor_kommando");
  assert.match(lagret, /^kommando:ls -la\u0000lese2:/);
  assert.equal(navn(lagret), "Kommandoen «ls -la»");
  assert.equal(navn(alltidNokkelFor("kjor_kommando", { kommando: "  pwd " }, repo)), "Kommandoen «pwd»");
  // Andre kommandoer enn de som leser og viser filer får nøkkelen kjor1: (lagres bare etter advarselen), og vises med
  // merket «kan kjøre programmer». Alle kommandoer i Claude Codes Bash får ingen nøkkel.
  assert.equal(alltidNokkelFor("kjor_kommando", { kommando: "npm test" }, repo), "kjor1:npm test");
  const kjor = lagringsnokkel("kjor1:npm test", repo, "kjor_kommando");
  assert.equal(kjor, `kjor1:npm test\u0000${repo}`);
  assert.equal(navn(kjor), "Kommandoen «npm test»");
  assert.equal(beskrivTillatelse(kjor).merke, "kan kjøre programmer");
  assert.equal(alltidNokkelFor("Bash", { command: "ls -la" }, repo), "");
  assert.equal(beskrivTillatelse("kommando:ls").ikon, "kommando");
  const lang = navn(`kommando:${"echo a ".repeat(30)}`);
  assert.ok(lang.length <= "Kommandoen «»".length + 60 && lang.endsWith("…»"), lang);
  assert.equal(navn("domene:www.nav.no"), "Nettstedet www.nav.no");
});

test("Leivs og Claude Codes verktøy får samme ord som godkjenningskortet og DESIGN.md 5.2", () => {
  const forventet: [string, string][] = [
    ["skriv_fil", "Opprette filer"],
    ["Write", "Opprette filer"],
    ["mcp__leiv__skriv_fil", "Opprette filer"],
    ["rediger_fil", "Endre filer"],
    ["Edit", "Endre filer"],
    ["MultiEdit", "Endre filer"],
    ["kjor_kommando", "Kjøre kommandoer"],
    ["Bash", "Kjøre kommandoer"],
    ["WebFetch", "Hente nettsider"],
    ["WebSearch", "Søke på nettet"],
    ["les_fil", "Lese filer"],
    ["sok_i_filer", "Søke i filene"],
    ["sok_lov", "Søke i lovverket"],
    ["mcp__leiv__sprakvask", "Språkvaske med NB Borealis"],
  ];
  for (const [raa, tekst] of forventet) assert.equal(navn(raa), tekst, raa);
});

test("koblingsverktøy: e-post, nettleser, kalender og ukjente verktøy", () => {
  assert.equal(navn("gmail-1a2b__epost_send"), "Sende e-post");
  assert.equal(navn("mcp__gmail-1a2b__epost_send"), "Sende e-post");
  assert.equal(navn("nettleser-9f__browser_click"), "Bruke nettleseren");
  assert.equal(navn("kal-3c__les_kalender"), "Bruke kalenderen");
  assert.equal(navn("github-77__create_issue"), "Verktøyet «create_issue»");
  for (const raa of ["kommando:ls Møter", "domene:vg.no", "mcp__leiv__skriv_fil", "github-77__create_issue"]) {
    assert.ok(!/^(kommando|domene|mcp__)|__/.test(navn(raa)), `ingen rå nøkkel: ${navn(raa)}`);
  }
});
