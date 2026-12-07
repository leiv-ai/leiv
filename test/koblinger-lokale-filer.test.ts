/**
 * Verktøy i koblinger som lagrer eller leser filer på maskinen (Microsoft 365: download-bytes-to-file og
 * upload-attachment-from-file). Med «Bare lese» får de ikke lagre noe. Ellers krever de alltid et menneske, også med
 * «Spør aldri» og full tilgang, og avslås i planlagte oppgaver. Leivs datamappe, filer med nøkler og filer som kan
 * bestemme hva maskinen kjører senere, er sperret, som for Leivs egne filverktøy.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lokale-filer-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;

const { vurderGodkjenning, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { finnKatalog } = await import("../src/koblinger/katalog.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const outlook = (tilgang: "les" | "skriv", godkjenning: Kobling["godkjenning"] = "aldri"): Kobling => ({
  id: `outlook-${tilgang}`,
  navn: "Outlook",
  type: "mcp",
  aktiv: true,
  godkjenning,
  katalogId: "microsoft-365",
  mcp: finnKatalog("microsoft-365")!.lagOppsett({ kontotype: "personlig", tilgang }).mcp,
  opprettet: "",
});
const verktoy = (k: Kobling, navn: string, kreverAlltidMenneske = false): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet: false,
  ...(kreverAlltidMenneske ? { kreverAlltidMenneske: true } : {}),
  beskriv: () => navn,
});
const interaktiv = (k: Kobling, tilgang: "spor-forst" | "full" = "spor-forst") => ({ tilgang, alltidTillatt: [`${k.id}__download-bytes-to-file`], planlagt: false, kobling: k });
const vedlegg = (outputPath: string) => ({ target: "/me/messages/a/attachments/b/$value", outputPath });
const dokument = path.join(rot, "Dokumenter", "faktura.pdf");

test("med «Bare lese» kan koblingen ikke lagre filer på maskinen", () => {
  const k = outlook("les");
  assert.ok(k.mcp?.argumenter?.includes("--read-only"));
  const v = vurderGodkjenning(verktoy(k, "download-bytes-to-file"), vedlegg(dokument), interaktiv(k, "full"));
  assert.equal(v.utfall, "nekt");
  assert.match(v.grunn ?? "", /Bare lese/);
});

test("ellers krever lagring alltid et menneske, også med «Spør aldri», full tilgang og «Tillat alltid»", () => {
  const k = outlook("skriv", "aldri");
  for (const tilgang of ["spor-forst", "full"] as const) {
    const v = vurderGodkjenning(verktoy(k, "download-bytes-to-file"), vedlegg(dokument), interaktiv(k, tilgang));
    assert.equal(v.utfall, "spor", tilgang);
    assert.equal(v.alltidNokkel, "", "«Tillat alltid» skal ikke kunne lagres");
  }
  for (const tillatelser of ["les", "skriv", "full"] as const) {
    const v = vurderGodkjenning(verktoy(k, "download-bytes-to-file"), vedlegg(dokument), { tilgang: "spor-forst", alltidTillatt: [], planlagt: true, tillatelser, kobling: k });
    assert.equal(v.utfall, "nekt", tillatelser);
  }
});

test("filer som kan starte programmer, Leivs datamappe og relative stier er sperret", () => {
  const k = outlook("skriv", "aldri");
  for (const sti of [
    path.join(rot, "Library", "LaunchAgents", "x.plist"),
    path.join(rot, ".config", "autostart", "x.desktop"),
    path.join(rot, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "x.bat"),
    path.join(rot, ".bashrc"),
    path.join(rot, ".leiv", "konfig.json"),
    "faktura.pdf",
  ]) {
    const v = vurderGodkjenning(verktoy(k, "download-bytes-to-file"), vedlegg(sti), interaktiv(k, "full"));
    assert.equal(v.utfall, "nekt", sti);
  }
});

test("vedlegg fra en fil på maskinen og opplastingsadresser krever alltid et menneske", () => {
  const liste = finnKatalog("microsoft-365")!.kreverAlltidMenneske ?? [];
  assert.ok(liste.includes("upload-attachment-from-file"));
  assert.ok(liste.includes("get-upload-url"));
  const k = outlook("skriv", "aldri");
  const v = vurderGodkjenning(verktoy(k, "upload-attachment-from-file", true), { target: "/me/messages/a/attachments", filePath: path.join(rot, ".ssh", "id_ed25519") }, interaktiv(k, "full"));
  assert.equal(v.utfall, "nekt");
});
