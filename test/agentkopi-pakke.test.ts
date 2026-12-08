/**
 * Signaturkontrollen av Codex gjelder hele pakken, ikke bare programfila:
 * - Alle programmer, hjelpeprogrammer og biblioteker i alle mapper kontrolleres før Codex startes første gang.
 * - Symbolske lenker må peke inn i pakken, og det de peker på, kontrolleres.
 * - Stiene i codex-package.json (entrypoint, execServer, resourcesDir og pathDir) må ligge i pakken.
 * - Hjelpere i pathDir som ikke er signert, fjernes. Alt annet som ikke er signert, stopper installasjonen.
 * Ingen nett: en lokal nedlastingsserver og en falsk signaturkontroll.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, lagTar, falskBinaer, startNedlastingsserver, type Nedlastingsserver, type Taroppforing } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("kopi-pakke");
const kopi = await import("../src/agenter/agentkopi.ts");
const UTEN_SH = process.platform === "win32";

let server: Nedlastingsserver;
before(async () => {
  server = await startNedlastingsserver({ claudePlattform: kopi.claudePlattform()!, codexMal: kopi.codexMal()! });
  process.env.LEIV_CODEX_KANAL = `${server.url}/codex/kanal`;
});
after(async () => {
  kopi.settSignaturkontroll();
  await server.stopp();
});
beforeEach(() => {
  server.valg.codexTar = undefined;
  kopi.settSignaturkontroll();
  fs.rmSync(path.join(h.hjem, "agenter", "codex"), { recursive: true, force: true });
});

const ingenting = () => ({ ved: () => {} });
const MACH_O = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]);
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);

/** En pakke som ligner den ekte: programmer i bin/, hjelpere i codex-path/ og ressurser i codex-resources/. */
function pakke(ekstra: Taroppforing[] = [], manifest: Record<string, unknown> = {}): Buffer {
  return lagTar([
    { navn: "bin/", type: "5" },
    { navn: "bin/codex", innhold: falskBinaer("codex-cli 0.180.0"), modus: 0o755 },
    { navn: "bin/codex-exec-server", innhold: ELF, modus: 0o755 },
    { navn: "codex-path/", type: "5" },
    { navn: "codex-path/rg", innhold: MACH_O, modus: 0o755 },
    { navn: "codex-resources/", type: "5" },
    { navn: "codex-resources/codex-command-runner", innhold: ELF, modus: 0o755 },
    { navn: "codex-resources/voice/lib/libopus.0.dylib", innhold: MACH_O, modus: 0o644 },
    { navn: "codex-resources/voice/runtime.json", innhold: "{}", modus: 0o755 },
    { navn: "codex-resources/voice/NOTICE.md", innhold: "# Lisenser\n" },
    ...ekstra,
    {
      navn: "codex-package.json",
      innhold: JSON.stringify({ version: "0.180.0", entrypoint: "bin/codex", execServer: "bin/codex-exec-server", resourcesDir: "codex-resources", pathDir: "codex-path", ...manifest }),
    },
  ]);
}

/** Signaturkontroll som husker hver fil (relativt til pakken) og avviser filene `usignert` gjelder. */
function kontroll(usignert: (rel: string) => boolean = () => false) {
  const sett: string[][] = [];
  kopi.settSignaturkontroll(async (id, filer) => {
    assert.equal(id, "codex");
    const rel = filer.map((f) => f.split(`${path.sep}pakke${path.sep}`).at(-1)!.split(path.sep).join("/"));
    sett.push(rel);
    return rel.some(usignert) ? "ikke signert" : null;
  });
  return { sett, alle: () => sett.flat() };
}

test("alle programmer og biblioteker i hele pakken kontrolleres, også utenfor bin/", { skip: UTEN_SH }, async () => {
  server.valg.codexTar = pakke();
  const k = kontroll();
  const r = await kopi.installerCodex(ingenting());
  assert.equal(r.aktiv.versjon, "0.180.0");
  assert.equal(k.sett[0]![0], "bin/codex", "programfila først");
  assert.deepEqual(
    [...new Set(k.alle())].sort(),
    ["bin/codex", "bin/codex-exec-server", "codex-path/rg", "codex-resources/codex-command-runner", "codex-resources/voice/lib/libopus.0.dylib"],
  );
  // En datafil med kjørerett kan ikke startes som et skript etterpå.
  const mappe = path.dirname(path.dirname(r.aktiv.sti));
  assert.equal(fs.statSync(path.join(mappe, "codex-resources", "voice", "runtime.json")).mode & 0o111, 0);
  assert.ok(fs.existsSync(path.join(mappe, "codex-path", "rg")), "en signert hjelper beholdes");
});

for (const [navn, sti] of [
  ["et hjelpeprogram i codex-resources/", "codex-resources/codex-command-runner"],
  ["et bibliotek i en undermappe", "codex-resources/voice/lib/libopus.0.dylib"],
  ["et program i en undermappe av bin/", "bin/sub/x"],
  ["execServer i bin/", "bin/codex-exec-server"],
] as const) {
  test(`${navn} som ikke er signert, stopper installasjonen`, { skip: UTEN_SH }, async () => {
    server.valg.codexTar = pakke([{ navn: "bin/sub/x", innhold: "#!/bin/sh\necho x\n", modus: 0o755 }]);
    kontroll((rel) => rel === sti);
    await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "kontrollsum" && /ikke signert av OpenAI/.test(e.message));
    assert.equal(kopi.lesAktiv("codex"), null);
  });
}

test("en symbolsk lenke i bin/: det den peker på, kontrolleres", { skip: UTEN_SH }, async () => {
  const tar = lagTar([
    { navn: "bin/", type: "5" },
    { navn: "bin/codex", innhold: falskBinaer("codex-cli 0.180.0"), modus: 0o755 },
    { navn: "bin/sub/ond", innhold: "#!/bin/sh\necho ond\n", modus: 0o755 },
    { navn: "bin/codex-exec-server", type: "2", lenke: "sub/ond" },
    { navn: "codex-package.json", innhold: JSON.stringify({ version: "0.180.0", entrypoint: "bin/codex", execServer: "bin/codex-exec-server" }) },
  ]);
  server.valg.codexTar = tar;
  const k = kontroll((rel) => rel === "bin/sub/ond");
  await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "kontrollsum");
  assert.ok(k.alle().includes("bin/sub/ond"));
  assert.equal(kopi.lesAktiv("codex"), null);
});

test("en hjelper i codex-path/ som ikke er signert, fjernes, og resten installeres", { skip: UTEN_SH }, async () => {
  server.valg.codexTar = pakke();
  kontroll((rel) => rel === "codex-path/rg");
  const r = await kopi.installerCodex(ingenting());
  const mappe = path.dirname(path.dirname(r.aktiv.sti));
  assert.ok(!fs.existsSync(path.join(mappe, "codex-path", "rg")));
  assert.ok(fs.existsSync(path.join(mappe, "bin", "codex-exec-server")));
});

for (const [felt, verdi] of [
  ["execServer", "../../../usr/bin/env"],
  ["execServer", "/bin/sh"],
  ["pathDir", "../utenfor"],
  ["resourcesDir", "/tmp"],
  ["execServer", 42],
] as const) {
  test(`${felt} ${JSON.stringify(verdi)} i codex-package.json godtas ikke`, { skip: UTEN_SH }, async () => {
    server.valg.codexTar = pakke([], { [felt]: verdi });
    const k = kontroll();
    await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "kontrollsum" && /ikke som forventet/.test(e.message));
    assert.equal(k.sett.length, 0, "ingenting kontrollert eller startet");
    assert.equal(kopi.lesAktiv("codex"), null);
  });
}

test("kjorbareFiler: lenker ut av pakken og lenker som ikke peker på noe, avvises", { skip: UTEN_SH }, () => {
  const rot = fs.mkdtempSync(path.join(h.rot, "lenker-"));
  const utenfor = fs.mkdtempSync(path.join(h.rot, "utenfor-"));
  fs.writeFileSync(path.join(utenfor, "ond"), "#!/bin/sh\n", { mode: 0o755 });
  fs.mkdirSync(path.join(rot, "bin"));
  fs.writeFileSync(path.join(rot, "bin", "codex"), ELF, { mode: 0o755 });
  fs.symlinkSync("codex", path.join(rot, "bin", "inni"));
  assert.deepEqual(kopi.kjorbareFiler(rot, "linux"), [path.join(fs.realpathSync(rot), "bin", "codex")]);
  fs.symlinkSync(path.join(utenfor, "ond"), path.join(rot, "bin", "ut"));
  assert.throws(() => kopi.kjorbareFiler(rot, "linux"), /ut av pakken/);
  fs.rmSync(path.join(rot, "bin", "ut"));
  fs.symlinkSync(utenfor, path.join(rot, "mappe"));
  assert.throws(() => kopi.kjorbareFiler(rot, "linux"), /ut av pakken/);
  fs.rmSync(path.join(rot, "mappe"));
  fs.symlinkSync("finnes-ikke", path.join(rot, "bin", "tom"));
  assert.throws(() => kopi.kjorbareFiler(rot, "linux"), /peker ikke på noe/);
});

test("kjorbareFiler: på Windows teller også filtypene Windows kan kjøre", () => {
  const rot = fs.mkdtempSync(path.join(h.rot, "windows-"));
  fs.writeFileSync(path.join(rot, "a.dll"), "ikke MZ");
  fs.writeFileSync(path.join(rot, "b.cmd"), "@echo off\n");
  fs.writeFileSync(path.join(rot, "c.exe"), Buffer.from("MZ\x90\x00"));
  fs.writeFileSync(path.join(rot, "d.json"), "{}");
  const ekte = fs.realpathSync(rot);
  assert.deepEqual(kopi.kjorbareFiler(rot, "win32").sort(), ["a.dll", "b.cmd", "c.exe"].map((n) => path.join(ekte, n)));
});
