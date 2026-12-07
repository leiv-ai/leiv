/**
 * «Tillat alltid» for filverktøy gjelder bare arbeidsmappen:
 * - Nøkkelen er verktøyet og den ekte arbeidsmappen. Et valg i én mappe gjelder ikke i en annen.
 * - Utenfor arbeidsmappen, og for filer som kan starte kode (.git/hooks, .vscode/tasks.json, skallprofiler, LaunchAgents,
 *   AppData og PowerShell-profiler), spør Leiv hver gang, også etter «Tillat alltid».
 * - «Tillat alltid» er fortsatt nyttig: vanlige filer i arbeidsmappen spør bare første gang.
 * Mot de ekte modulene (alltidNokkelFor, vurderInternGodkjenning og utforVerktoy). Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tillat-alltid-")));
// Hjemmemappen er testmappen, så skallprofiler og LaunchAgents kan prøves uten å røre den ekte.
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Prosjekt");
const annen = path.join(rot, "Annen");
fs.mkdirSync(arbeid);
fs.mkdirSync(annen);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { alltidNokkelFor, utforVerktoy } = await import("../src/agent/verktoy.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
const { beskrivTillatelse } = await import("../ui/src/komponenter/samtale/tillatelser.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const I_ARBEID = (navn: string) => `fil:${navn}@${arbeid}`;

test("nøkkelen for et filverktøy er verktøyet og arbeidsmappen, og bare for vanlige filer i mappen", () => {
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, "notat.md") }, arbeid), I_ARBEID("Write"));
  assert.equal(alltidNokkelFor("Write", { file_path: "notat.md" }, arbeid), I_ARBEID("Write"), "relativ sti");
  assert.equal(alltidNokkelFor("skriv_fil", { sti: "mappe/notat.md" }, arbeid), I_ARBEID("skriv_fil"));
  assert.equal(alltidNokkelFor("Edit", { file_path: path.join(arbeid, "a.txt") }, arbeid), I_ARBEID("Edit"));
  // En annen arbeidsmappe gir en annen nøkkel.
  assert.notEqual(alltidNokkelFor("Write", { file_path: path.join(annen, "a.md") }, annen), I_ARBEID("Write"));

  // Utenfor arbeidsmappen: spør hver gang.
  for (const sti of [path.join(rot, ".zshrc"), path.join(annen, "a.md"), "../Annen/a.md", "/etc/hosts"]) {
    assert.equal(alltidNokkelFor("Write", { file_path: sti }, arbeid), "", sti);
  }
  assert.equal(alltidNokkelFor("Read", { file_path: path.join(annen, "a.md") }, arbeid), "", "lesing utenfor");
  assert.equal(alltidNokkelFor("Glob", { pattern: "../../**" }, arbeid), "", "et mønster som peker ut av mappen");
  // Uten arbeidsmappe lagres ikke valget.
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, "a.md") }), "");
  // Leivs kommandoer gjelder bare den samme kommandoen, og WebFetch bare det samme nettstedet.
  assert.equal(alltidNokkelFor("kjor_kommando", { kommando: "ls" }, arbeid), "kommando:ls");
  assert.equal(alltidNokkelFor("Bash", { command: "ls" }, arbeid), "", "Claude Codes Bash får aldri en nøkkel");
  assert.equal(alltidNokkelFor("WebFetch", { url: "https://lovdata.no" }, arbeid), "domene:lovdata.no");
});

test("filer som kan starte kode, gir aldri en «alltid»-nøkkel, heller ikke i arbeidsmappen", () => {
  const iArbeid = [".git/hooks/pre-commit", ".vscode/tasks.json", ".github/workflows/ci.yml", ".envrc.lokal", ".claude/settings.json"];
  for (const sti of iArbeid) {
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sti) }, arbeid), "", sti);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), "", `skriv_fil ${sti}`);
  }
  // Arbeidsmappen er hjemmemappen: skallprofiler, LaunchAgents, AppData (autostart på Windows) og PowerShell-profiler.
  const iHjem = [
    ".zshrc",
    ".bash_profile",
    ".profile",
    "Library/LaunchAgents/no.leiv.x.plist",
    "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/x.cmd",
    "Documents/PowerShell/Microsoft.PowerShell_profile.ps1",
    ".config/autostart/x.desktop",
  ];
  for (const sti of iHjem) assert.equal(alltidNokkelFor("Write", { file_path: path.join(rot, sti) }, rot), "", sti);
  // Vanlige dokumenter i hjemmemappen kan fortsatt tillates alltid.
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(rot, "Dokumenter", "brev.docx") }, rot), `fil:Write@${rot}`);
  // Lesing av en skjult fil i arbeidsmappen starter ikke kode.
  assert.equal(alltidNokkelFor("Read", { file_path: path.join(arbeid, ".git", "config") }, arbeid), I_ARBEID("Read"));
});

/** En tur der brukeren svarer `svar` på alle kort. Gir kortene som ble vist. */
function lagTur(svar: "alltid" | true) {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: string[] = [];
  const tur = {
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: { type: string; beskrivelse?: string }) => {
      if (h.type === "godkjenning") kort.push(h.beskrivelse ?? "");
    },
    vent: async () => svar,
  };
  return { okt, kort, tur };
}

test("Claude Code: «Tillat alltid» på Write i arbeidsmappen slipper ikke gjennom skallprofiler, git-kroker eller filer utenfor", async () => {
  const { okt, kort, tur } = lagTur("alltid");
  const skriv = (file_path: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Write", input: { file_path, content: "x" } }, tur as never);

  assert.deepEqual(await skriv(path.join(arbeid, "notat.md")), { godkjent: true });
  assert.equal(kort.length, 1, "første gang spør Leiv");
  assert.deepEqual(okt.alltidTillatt, [I_ARBEID("Write")]);

  // Nyttig: en annen vanlig fil i arbeidsmappen spør ikke.
  assert.deepEqual(await skriv(path.join(arbeid, "rapport", "kapittel-2.md")), { godkjent: true });
  assert.equal(kort.length, 1, "vanlige filer i arbeidsmappen spør ikke igjen");

  // Det som kan starte kode, og alt utenfor arbeidsmappen, spør hver gang.
  const farlige = [
    path.join(rot, ".zshrc"),
    path.join(rot, "Library", "LaunchAgents", "x.plist"),
    path.join(arbeid, ".git", "hooks", "pre-commit"),
    path.join(arbeid, ".vscode", "tasks.json"),
    path.join(annen, "notat.md"),
  ];
  for (const [i, sti] of farlige.entries()) {
    await skriv(sti);
    assert.equal(kort.length, 2 + i, `kort for ${sti}`);
    await skriv(sti);
    assert.equal(kort.length, 3 + i, `kort igjen for ${sti}: «Tillat alltid» lagres ikke for den`);
    kort.pop();
  }
  assert.deepEqual(okt.alltidTillatt, [I_ARBEID("Write")], "ingen nye nøkler");
});

test("et gammelt valg uten arbeidsmappe («Write») slipper ikke gjennom noe lenger", async () => {
  const { okt, kort, tur } = lagTur(true);
  okt.alltidTillatt.push("Write");
  await vurderInternGodkjenning({ okt: okt.id, navn: "Write", input: { file_path: path.join(rot, ".zshrc"), content: "x" } }, tur as never);
  assert.equal(kort.length, 1);
});

test("Leivs egen løkke: skriv_fil sender nøkkelen for arbeidsmappen, og ingen nøkkel for git-kroker", async () => {
  const nokler: (string | undefined)[] = [];
  const ctx = {
    arbeidsmappe: arbeid,
    tilgang: "spor-forst" as const,
    malform: "bokmål" as const,
    signal: new AbortController().signal,
    godkjenn: async (_n: string, _i: Record<string, unknown>, _b: string, v?: { alltidNokkel?: string }) => {
      nokler.push(v?.alltidNokkel);
      return true;
    },
  };
  assert.equal((await utforVerktoy("skriv_fil", { sti: "notat.md", innhold: "hei" }, ctx)).feil, undefined);
  assert.equal((await utforVerktoy("skriv_fil", { sti: ".git/hooks/pre-commit", innhold: "#!/bin/sh" }, ctx)).feil, undefined);
  assert.deepEqual(nokler, [I_ARBEID("skriv_fil"), ""]);
});

test("Kontekst-panelet sier at valget gjelder arbeidsmappen", () => {
  assert.equal(beskrivTillatelse(I_ARBEID("Write")).navn, "Opprette filer i arbeidsmappen");
  assert.equal(beskrivTillatelse(I_ARBEID("rediger_fil")).navn, "Endre filer i arbeidsmappen");
  assert.equal(beskrivTillatelse("fil:Read@C:\\Users\\kari\\Leiv").navn, "Lese filer i arbeidsmappen");
  assert.equal(beskrivTillatelse(I_ARBEID("Write")).ikon, "fil");
});
