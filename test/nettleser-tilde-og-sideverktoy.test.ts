/**
 * Nettleserverktøyene: kontrollen ser den samme filen og det samme verktøyet som nettleseren.
 * - Playwright tolker ikke «~» som hjemmemappen. `filename` som begynner med «~», avslås overalt, og `paths` som begynner
 *   med «~», avslås når nettleseren kjøres av Claude Code. I Leivs egen nettleser utvides «~» før filen kopieres.
 * - Verktøy som en nettside registrerer selv, slås av med --no-webmcp, og ukjente verktøy fra Playwright avslås i alle veier.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tilde-"));
const brukerhjem = path.join(rot, "hjem");
const hjem = path.join(rot, "data");
const arbeid = path.join(brukerhjem, "prosjekt");
fs.mkdirSync(hjem, { recursive: true });
fs.mkdirSync(arbeid, { recursive: true });
fs.writeFileSync(path.join(brukerhjem, "notat.txt"), "notat");
process.env.LEIV_HJEM = hjem;
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { opprettKobling, vurderGodkjenning, vurderVerktoykall, utforKoblingsverktoy, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { erSkrivebeskyttetNettleserverktoy, beskrivNettleserkall, sperregrunnNettleser, erSperretNettleserverktoy, nettleserOppsett } = await import("../src/koblinger/nettleser.ts");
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
const full = { tilgang: "full" as const, alltidTillatt: [], planlagt: false, arbeidsmappe: arbeid };
const planlagtFull = { tilgang: "full" as const, alltidTillatt: [], planlagt: true, tillatelser: "full" as const, arbeidsmappe: arbeid };

test("«~» i en opplasting avslås når Claude Code kjører nettleseren, men ikke i Leivs egen nettleser", async () => {
  const inn = { paths: ["~/notat.txt"] };
  const cc = await vurderVerktoykall(`mcp__${server}__browser_file_upload`, inn, full);
  assert.equal(cc?.utfall, "nekt");
  assert.match(cc?.grunn ?? "", /ikke leser «~» som hjemmemappen/);
  const cic = sperregrunnNettleser("mcp__claude-in-chrome__file_upload", { paths: [" ~/notat.txt"] });
  assert.match(cic ?? "", /Skriv hele stien/);
  // Leivs egen nettleser utvider «~» (som `klargjorOpplasting`), og brukeren godkjenner selv.
  const egen = vurderGodkjenning(egetVerktoy("browser_file_upload", true), inn, full);
  assert.equal(egen.utfall, "spor");
  // Hele stien til den samme filen går fortsatt på Claude Codes vei.
  const hel = await vurderVerktoykall(`mcp__${server}__browser_file_upload`, { paths: [path.join(arbeid, "a.txt")] }, full);
  assert.equal(hel?.utfall, "spor");
});

test("filename som begynner med «~», avslås i alle veier", async () => {
  for (const filnavn of ["~/side.png", "~", " ~side.png"]) {
    const inn = { filename: filnavn };
    assert.equal(vurderGodkjenning(egetVerktoy("browser_take_screenshot"), inn, full).utfall, "nekt", filnavn);
    assert.equal((await vurderVerktoykall(`mcp__${server}__browser_take_screenshot`, inn, full))?.utfall, "nekt", filnavn);
    const r = await utforKoblingsverktoy(egetVerktoy("browser_take_screenshot"), inn, { planlagt: false, arbeidsmappe: arbeid } as never);
    assert.equal(r.feil, true);
    assert.match(r.innhold, /«~»/);
  }
  // Et vanlig filnavn er fortsatt fritt med full tilgang.
  assert.equal(vurderGodkjenning(egetVerktoy("browser_take_screenshot"), { filename: "side.png" }, full).utfall, "fri");
});

test("verktøy som nettsiden registrerer selv, er slått av og avslås i alle veier", async () => {
  const hjemmappe = path.join(rot, "oppsett");
  for (const planlagt of [false, true]) {
    assert.ok(nettleserOppsett(k, { planlagt, hjem: hjemmappe }).argumenter!.includes("--no-webmcp"));
  }
  for (const navn of ["webmcp_kjop", "browser_webmcp_call", "browser_webmcp_list"]) {
    // Leivs egen løkke og Leivs MCP-server (full tilgang og «Spør aldri»), og planlagte oppgaver med full tilgang.
    assert.equal(vurderGodkjenning(egetVerktoy(navn), {}, full).utfall, "nekt", navn);
    assert.equal(vurderGodkjenning(egetVerktoy(navn), {}, planlagtFull).utfall, "nekt", navn);
    assert.match(vurderGodkjenning(egetVerktoy(navn), {}, full).grunn ?? "", /ikke et av nettleserverktøyene Leiv kjenner/);
    // Claude Codes godkjenningsverktøy.
    assert.equal((await vurderVerktoykall(`mcp__${server}__${navn}`, {}, full))?.utfall, "nekt", navn);
    assert.equal((await vurderVerktoykall(`mcp__${server}__${navn}`, {}, planlagtFull))?.utfall, "nekt", navn);
    // Kjøringen stopper før nettleseren startes.
    const r = await utforKoblingsverktoy(egetVerktoy(navn), {}, { planlagt: false, arbeidsmappe: arbeid } as never);
    assert.equal(r.feil, true);
    assert.match(r.innhold, /ikke et av nettleserverktøyene/);
  }
  // De vanlige verktøyene er ikke berørt.
  for (const navn of ["browser_click", "browser_snapshot", "browser_tabs", "browser_wait_for", "browser_navigate_back", "browser_file_upload"]) {
    assert.equal(sperregrunnNettleser(navn, {}), undefined, navn);
  }
  assert.equal(vurderGodkjenning(egetVerktoy("browser_snapshot"), {}, full).utfall, "fri");
  // Claude in Chrome har egne verktøy, og de berøres ikke.
  assert.equal(sperregrunnNettleser("mcp__claude-in-chrome__read_page", {}), undefined);
});

test("et verktøy fra nettsiden som bare slutter på et kjent navn, regnes ikke som det kjente verktøyet", async () => {
  for (const navn of ["webmcp_x__browser_snapshot", "webmcp_x__claude-in-chrome__read_page", "webmcp_x__browser_click"]) {
    // Navnet slik serveren melder det, med Leivs prefiks og med prefikset Claude Code bruker.
    assert.match(sperregrunnNettleser(navn, {}, { originalt: true }) ?? "", /ikke et av nettleserverktøyene/, navn);
    assert.equal(erSperretNettleserverktoy(navn, undefined, true), true, navn);
    const r = await utforKoblingsverktoy(egetVerktoy(navn), {}, { planlagt: false, arbeidsmappe: arbeid } as never);
    assert.equal(r.feil, true, navn);
    assert.match(sperregrunnNettleser(`nettleser-egen__${navn}`, {}) ?? "", /ikke et av nettleserverktøyene/, navn);
    assert.match(sperregrunnNettleser(`mcp__${server}__${navn}`, {}) ?? "", /ikke et av nettleserverktøyene/, navn);
    assert.equal(vurderGodkjenning(egetVerktoy(navn), {}, full).utfall, "nekt", navn);
    assert.equal((await vurderVerktoykall(`mcp__${server}__${navn}`, {}, full))?.utfall, "nekt", navn);
    assert.equal((await vurderVerktoykall(`mcp__${server}__${navn}`, {}, planlagtFull))?.utfall, "nekt", navn);
  }
  // Vanlige navn i alle tre formene er ikke berørt.
  assert.equal(sperregrunnNettleser("browser_snapshot", {}, { originalt: true }), undefined);
  assert.equal(erSperretNettleserverktoy("browser_snapshot", undefined, true), false);
  assert.equal(sperregrunnNettleser("nettleser-egen__browser_snapshot", {}), undefined);
  assert.equal(sperregrunnNettleser(`mcp__${server}__browser_snapshot`, {}), undefined);
  assert.equal(sperregrunnNettleser("mcp__claude-in-chrome__read_page", {}), undefined);
});

test("nettleserutvidelser uten Leivs nettverksoppsett brukes ikke", async () => {
  for (const id of ["claude-in-chrome", "nettleser-min-chrome"]) {
    assert.throws(() => opprettKobling({ katalogId: id, verdier: {} }), /egen nettleser/);
  }
  const lesing = await vurderVerktoykall("mcp__claude-in-chrome__read_page", {}, full);
  assert.equal(lesing?.utfall, "nekt");
});

test("Playwright-grenen arver aldri flagget for Claude in Chrome fra konteksten", async () => {
  const medFlagg = { ...full, claudeInChrome: true } as typeof full;
  for (const navn of [`mcp__${server}__mcp__claude-in-chrome__read_page`, `mcp__${server}__webmcp_x__browser_snapshot`]) {
    assert.equal((await vurderVerktoykall(navn, {}, medFlagg))?.utfall, "nekt", navn);
  }
});
