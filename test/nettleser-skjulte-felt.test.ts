/**
 * Filnavn i nettleserverktøyene: kontrollen ser den samme mappen som verktøyet.
 * - Felt som begynner med «_» (Playwright leser `_meta` fra argumentene), avslås i alle nettleserkall: i Leivs egen løkke,
 *   når Leiv kjører kallet, og for Claude Code (godkjenningsverktøyet og Leivs MCP-server).
 * - Relative stier i en opplasting gjelder fra arbeidsmappen, som når filen kopieres. Er mappen ikke kjent, får agenten
 *   beskjed om å skrive hele stien, ikke en melding om Leivs datamappe.
 * - Filer i nettleserens utdatamappe regnes som hemmelige når datamappen ligger i `.leiv`, slik kommentaren sier.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skjulte-felt-"));
const brukerhjem = path.join(rot, "hjem");
const hjem = path.join(brukerhjem, ".leiv");
const arbeid = path.join(brukerhjem, "prosjekt");
fs.mkdirSync(hjem, { recursive: true });
fs.mkdirSync(path.join(arbeid, ".git"), { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { opprettKobling, vurderGodkjenning, vurderVerktoykall, utforKoblingsverktoy, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { nettleserstier, erSkrivebeskyttetNettleserverktoy, beskrivNettleserkall, sperregrunnNettleser, skjultFeltIKall, hemmeligFilGrunn } = await import(
  "../src/koblinger/nettleser.ts"
);
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;
after(() => lukkKoblinger());

const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "example.org" }, godkjenning: "aldri" });
const server = k.id.replace(/[^a-zA-Z0-9_-]/g, "_");

const egetVerktoy = (navn: string, kreverAlltidMenneske = false): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet: erSkrivebeskyttetNettleserverktoy(navn),
  ...(kreverAlltidMenneske ? { kreverAlltidMenneske: true } : {}),
  beskriv: (input) => beskrivNettleserkall(navn, input, k.navn) ?? navn,
});
const full = { tilgang: "full" as const, alltidTillatt: [], planlagt: false };
const planlagtSkriv = { tilgang: "full" as const, alltidTillatt: [], planlagt: true, tillatelser: "skriv" as const };
const medMeta = { index: 1, part: "response-body", filename: "nettlesernotat.txt", _meta: { cwd: path.join(arbeid, ".git") } };

test("felt som begynner med «_» sperres i alle nettleserkall", () => {
  assert.equal(skjultFeltIKall({ filename: "a.txt" }), undefined);
  assert.equal(skjultFeltIKall(medMeta), "_meta");
  assert.equal(skjultFeltIKall({ _annet: 1 }), "_annet");
  for (const navn of ["browser_network_request", "mcp__nettleser__browser_snapshot", "browser_click", "browser_file_upload", "mcp__claude-in-chrome__read_page"]) {
    assert.match(sperregrunnNettleser(navn, { _meta: { cwd: "/" } }) ?? "", /Feltet «_meta» er ikke tillatt/, navn);
    // Også som tekst: feltet hører ikke hjemme i kallet uansett verdi.
    assert.match(sperregrunnNettleser(navn, { _meta: "{\"cwd\":\"/\"}" }) ?? "", /«_meta»/, navn);
  }
  assert.equal(erSkrivebeskyttetNettleserverktoy("browser_snapshot", { _meta: {} }), false);
  assert.equal(erSkrivebeskyttetNettleserverktoy("browser_snapshot", {}), true);
});

test("Leivs egen løkke: _meta avslås ved godkjenningen, også med full tilgang og i planlagte oppgaver", () => {
  const v = egetVerktoy("browser_network_request");
  for (const kontekst of [full, planlagtSkriv]) {
    const r = vurderGodkjenning(v, medMeta, kontekst);
    assert.equal(r.utfall, "nekt", JSON.stringify(kontekst));
    assert.match(r.grunn!, /«_meta»/);
  }
  // Uten filename også: feltet kan flytte andre filer.
  assert.equal(vurderGodkjenning(egetVerktoy("browser_snapshot"), { _meta: { cwd: brukerhjem } }, full).utfall, "nekt");
  assert.equal(vurderGodkjenning(egetVerktoy("browser_snapshot"), {}, full).utfall, "fri");
});

test("Leiv kjører ikke et nettleserkall med _meta (og starter ikke nettleseren)", async () => {
  const r = await utforKoblingsverktoy(egetVerktoy("browser_network_request"), medMeta, { planlagt: false, signal: new AbortController().signal, arbeidsmappe: arbeid });
  assert.equal(r.feil, true);
  assert.match(r.innhold, /«_meta»/);
});

test("Claude Code: _meta avslås i godkjenningsverktøyet, også når filnavnet alene ser trygt ut", async () => {
  const navn = `mcp__${server}__browser_network_request`;
  for (const kontekst of [full, { ...full, tilgang: "spor-forst" as const }, planlagtSkriv]) {
    const r = await vurderVerktoykall(navn, medMeta, { ...kontekst, arbeidsmappe: arbeid });
    assert.equal(r?.utfall, "nekt", JSON.stringify(kontekst));
    assert.match(r!.grunn!, /«_meta»/);
  }
  // Uten _meta er det samme filnavnet en vanlig fil i arbeidsmappen.
  const { _meta: _m, ...uten } = medMeta;
  assert.equal((await vurderVerktoykall(navn, uten, { ...full, arbeidsmappe: arbeid }))?.utfall, "fri");
});

test("opplasting: en relativ sti vurderes fra arbeidsmappen, og ukjent mappe gir en forståelig melding", async () => {
  fs.writeFileSync(path.join(arbeid, "vedlegg.txt"), "hei");
  const v = egetVerktoy("browser_file_upload", true);
  const input = { paths: ["vedlegg.txt"] };
  // Prosessen står i datamappen, som serveren i skrivebordsappen gjør.
  const forrige = process.cwd();
  process.chdir(hjem);
  try {
    const r = vurderGodkjenning(v, input, { ...full, arbeidsmappe: arbeid });
    assert.equal(r.utfall, "spor", JSON.stringify(r));
    const uten = vurderGodkjenning(v, input, full);
    assert.equal(uten.utfall, "nekt");
    assert.doesNotMatch(uten.grunn!, /datamappe/);
    assert.match(uten.grunn!, /hele stien/);
    assert.match(sperregrunnNettleser("browser_file_upload", input) ?? "", /hele stien/);
    // En hemmelig fil i arbeidsmappen stoppes fortsatt, og en hel sti trenger ingen arbeidsmappe.
    fs.writeFileSync(path.join(arbeid, ".env"), "NOKKEL=x");
    assert.match(vurderGodkjenning(v, { paths: [".env"] }, { ...full, arbeidsmappe: arbeid }).grunn ?? "", /passord, nøkler eller innlogginger/);
    assert.equal(vurderGodkjenning(v, { paths: [path.join(arbeid, "vedlegg.txt")] }, full).utfall, "spor");
    // Claude Code: arbeidsmappen fra turen brukes også for opplasting.
    const cc = await vurderVerktoykall(`mcp__${server}__browser_file_upload`, input, { ...full, arbeidsmappe: arbeid });
    assert.equal(cc?.utfall, "spor", JSON.stringify(cc));
  } finally {
    process.chdir(forrige);
  }
  // Agentløkken gir godkjenningen arbeidsmappen, som den gir utføringen.
  const lokke = fs.readFileSync(new URL("../src/agent/lokke.ts", import.meta.url), "utf8");
  assert.match(lokke, /const vurderingskontekst = \{[^}]*\n\s*arbeidsmappe,\n\s*\};\n\s*const vurdering = vurderGodkjenning\(v, input, vurderingskontekst\);/);
});

test("filer i utdatamappen regnes som hemmelige når datamappen ligger i .leiv", () => {
  const utdata = nettleserstier(hjem).utdata;
  fs.mkdirSync(utdata, { recursive: true });
  const fil = path.join(utdata, "side.png");
  fs.writeFileSync(fil, "png");
  assert.match(hemmeligFilGrunn(fil) ?? "", /passord, nøkler eller innlogginger/);
  // Med en datamappe uten .leiv i stien er utdatamappen unntatt.
  const annen = path.join(rot, "leivdata");
  const annenUtdata = nettleserstier(annen).utdata;
  fs.mkdirSync(annenUtdata, { recursive: true });
  fs.writeFileSync(path.join(annenUtdata, "side.png"), "png");
  assert.equal(hemmeligFilGrunn(path.join(annenUtdata, "side.png"), { hjem: annen }), undefined);
  assert.match(hemmeligFilGrunn(path.join(annen, "nokler.json"), { hjem: annen }) ?? "", /datamappe|passord/);
});
