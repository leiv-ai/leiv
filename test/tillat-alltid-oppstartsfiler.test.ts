/**
 * «Tillat alltid» for filverktøy gjelder aldri filer som kan starte kode, også når de ikke ligger på de vanligste stedene:
 * - PowerShell-profiler i en Dokumenter-mappe som OneDrive har flyttet («OneDrive/Documents», «OneDrive - Kommune/Dokumenter»).
 * - Git-kroker i en mappe satt med `core.hooksPath` (krokene har faste navn) og `.git/config` skrevet med et kort 8.3-navn.
 * - Python-filer som kjøres ved hver oppstart (`.pth`, `sitecustomize.py`) i en `venv` uten punktum.
 * - Korte 8.3-navn på Windows (`VSCODE~1`, `DOCUME~1\WINDOW~1`): Leiv vet ikke hvilket langt navn de står for.
 * - En fil med flere navn på disken (hardlenke), som kan være for eksempel ~/.zshrc. Claude Code skriver selv.
 * Kortet viser ikke «Tillat alltid i denne samtalen» når valget ikke kan lagres (`alltid: false` i hendelsen).
 * Vanlige filer i arbeidsmappen får fortsatt nøkkelen, så «Tillat alltid» er nyttig. Mot de ekte modulene. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tillat-oppstart-")));
// Hjemmemappen er testmappen, så profiler og kroker kan prøves uten å røre den ekte.
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Prosjekt");
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { alltidNokkelFor, autokjoringsstier, erAutokjoringssti, utforVerktoy } = await import("../src/agent/verktoy.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const I_ARBEID = (navn: string) => `fil:${navn}@${arbeid}`;
const I_HJEM = (navn: string) => `fil:${navn}@${rot}`;

test("PowerShell-profiler i Dokumenter flyttet av OneDrive gir aldri en «alltid»-nøkkel", () => {
  const profiler = [
    "OneDrive/Documents/WindowsPowerShell/Microsoft.PowerShell_profile.ps1",
    "OneDrive - Kommune/Dokumenter/PowerShell/Microsoft.PowerShell_profile.ps1",
    "OneDrive - Kommune/Documents/powershell/profile.ps1",
  ];
  for (const sti of profiler) {
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(rot, sti) }, rot), "", `Write ${sti}`);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, rot), "", `skriv_fil ${sti}`);
    assert.ok(erAutokjoringssti(path.join(rot, sti), rot), `planlagte oppgaver: ${sti}`);
  }
  // Vanlige dokumenter i OneDrive kan fortsatt tillates alltid.
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(rot, "OneDrive - Kommune", "Dokumenter", "brev.docx") }, rot), I_HJEM("Write"));
});

test("git-kroker i en mappe satt med core.hooksPath gir aldri en «alltid»-nøkkel", () => {
  fs.mkdirSync(path.join(arbeid, ".git"), { recursive: true });
  fs.writeFileSync(path.join(arbeid, ".git", "config"), "[core]\n\thooksPath = githooks\n");
  for (const sti of ["githooks/pre-commit", "githooks/post-checkout", "verktoy/kroker/pre-push", "githooks/pre-commit.exe"]) {
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sti) }, arbeid), "", `Write ${sti}`);
    assert.equal(alltidNokkelFor("Edit", { file_path: path.join(arbeid, sti) }, arbeid), "", `Edit ${sti}`);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), "", `skriv_fil ${sti}`);
  }
  // Andre filer i den samme mappen er vanlige filer.
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, "githooks", "README.md") }, arbeid), I_ARBEID("Write"));
});

test("Python-filer som kjøres ved oppstart (.pth og sitecustomize.py) gir aldri en «alltid»-nøkkel, heller ikke i en venv uten punktum", () => {
  const sp = "venv/lib/python3.12/site-packages";
  for (const sti of [`${sp}/ond.pth`, `${sp}/sitecustomize.py`, `${sp}/usercustomize.py`, "env/Lib/site-packages/x.PTH"]) {
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sti) }, arbeid), "", `Write ${sti}`);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), "", `skriv_fil ${sti}`);
  }
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sp, "pakke", "modul.py") }, arbeid), I_ARBEID("Write"));
});

test("korte 8.3-navn (GIT~1, VSCODE~1, DOCUME~1) gir aldri en «alltid»-nøkkel", () => {
  for (const sti of ["GIT~1/config", "VSCODE~1/tasks.json", "DOCUME~1/WINDOW~1/Microsoft.PowerShell_profile.ps1", "mappe/IDEA~1/workspace.xml"]) {
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sti) }, arbeid), "", `Write ${sti}`);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), "", `skriv_fil ${sti}`);
  }
  // En tilde uten tall, eller et tall uten tilde, er vanlige navn.
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, "notat~utkast.md") }, arbeid), I_ARBEID("Write"));
  assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, "kapittel-1", "tekst.md") }, arbeid), I_ARBEID("Write"));
});

test("en fil med flere navn på disken (hardlenke) gir ingen «alltid»-nøkkel for Claude Codes Edit og Write", (t) => {
  const zshrc = path.join(rot, ".zshrc");
  fs.writeFileSync(zshrc, "# profil\n");
  const lenke = path.join(arbeid, "notater.txt");
  try {
    fs.linkSync(zshrc, lenke);
  } catch {
    t.skip("filsystemet støtter ikke hardlenker");
    return;
  }
  for (const navn of ["Edit", "Write", "MultiEdit"]) assert.equal(alltidNokkelFor(navn, { file_path: lenke }, arbeid), "", navn);
  // En vanlig fil i arbeidsmappen får fortsatt nøkkelen.
  fs.writeFileSync(path.join(arbeid, "vanlig.txt"), "hei\n");
  assert.equal(alltidNokkelFor("Edit", { file_path: path.join(arbeid, "vanlig.txt") }, arbeid), I_ARBEID("Edit"));
});

test("Claude Codes regler for planlagte oppgaver med «skriv» tar med de samme navnene", () => {
  const { filmonstre } = autokjoringsstier();
  for (const m of ["PowerShell/**", "WindowsPowerShell/**", "*.pth", "sitecustomize.py", "pre-commit", "post-checkout"]) assert.ok(filmonstre.includes(m), m);
});

/** En tur der brukeren svarer «alltid» på alle kort. Gir hendelsene «godkjenning». */
function lagTur() {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const kort: { beskrivelse: string; alltid?: boolean }[] = [];
  const tur = {
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: { type: string; beskrivelse?: string; alltid?: boolean }) => {
      if (h.type === "godkjenning") kort.push({ beskrivelse: h.beskrivelse ?? "", ...(h.alltid !== undefined ? { alltid: h.alltid } : {}) });
    },
    vent: async () => "alltid" as const,
  };
  return { okt, kort, tur };
}

test("Claude Code: etter «Tillat alltid» spør Leiv hver gang om oppstartsfilene, og kortet viser ikke valget der", async () => {
  const { okt, kort, tur } = lagTur();
  const skriv = (file_path: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Write", input: { file_path, content: "x" } }, tur as never);

  assert.deepEqual(await skriv(path.join(arbeid, "notat.md")), { godkjent: true });
  assert.equal(kort.length, 1);
  assert.equal(kort[0]!.alltid, undefined, "kortet for en vanlig fil viser «Tillat alltid»");
  assert.deepEqual(okt.alltidTillatt, [I_ARBEID("Write")]);
  assert.deepEqual(await skriv(path.join(arbeid, "kapittel.md")), { godkjent: true });
  assert.equal(kort.length, 1, "vanlige filer i arbeidsmappen spør ikke igjen");

  const farlige = ["githooks/pre-commit", "venv/lib/python3.12/site-packages/ond.pth", "VSCODE~1/tasks.json"];
  for (const sti of farlige) {
    const for_ = kort.length;
    await skriv(path.join(arbeid, sti));
    await skriv(path.join(arbeid, sti));
    assert.equal(kort.length, for_ + 2, `kort hver gang for ${sti}`);
    assert.equal(kort.at(-1)!.alltid, false, `kortet for ${sti} viser ikke «Tillat alltid»`);
  }
  assert.deepEqual(okt.alltidTillatt, [I_ARBEID("Write")], "ingen nye nøkler");
});

test("Leivs egen løkke: skriv_fil gir ingen nøkkel for oppstartsfilene, men for vanlige filer", async () => {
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
  for (const sti of ["rapport.md", "githooks/pre-commit", "venv/lib/python3.12/site-packages/ond.pth", "GIT~1/config"]) {
    const r = await utforVerktoy("skriv_fil", { sti, innhold: "x" }, ctx);
    assert.equal(r.feil, undefined, r.innhold);
  }
  assert.deepEqual(nokler, [I_ARBEID("skriv_fil"), "", "", ""]);
});
