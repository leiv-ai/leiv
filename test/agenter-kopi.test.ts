/**
 * Leivs kopier av Claude Code og Codex mot en lokal nedlastingsserver med falske
 * manifester: riktig plattformnøkkel, SHA-256, zst-utpakking, tar-leseren, test i tomt HOME, låsen, forrige versjon og
 * at kildene bare kan overstyres til 127.0.0.1. Ingen nett.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { lagTesthjem, lagTar, startNedlastingsserver, type Nedlastingsserver } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("kopi");
const kopi = await import("../src/agenter/agentkopi.ts");
const { pakkUtTar, tryggSti, tryggLenke } = await import("../src/agenter/tar.ts");
const UTEN_SH = process.platform === "win32";
const binlogg = path.join(h.rot, "binlogg.txt");
process.env.FALSK_BINLOGG = binlogg;

let server: Nedlastingsserver;
before(async () => {
  server = await startNedlastingsserver({ claudePlattform: kopi.claudePlattform()!, codexMal: kopi.codexMal()! });
  process.env.LEIV_CLAUDE_UTGIVELSER = `${server.url}/claude`;
  process.env.LEIV_CODEX_KANAL = `${server.url}/codex/kanal`;
});
after(async () => {
  await server.stopp();
  fs.rmSync(h.rot, { recursive: true, force: true });
});
beforeEach(() => {
  Object.assign(server.valg, { claudeVersjon: "2.1.400", codexVersjon: "0.180.0", feilZstSum: false, feilProgramSum: false, feilVersjon: false, stableNede: false, feilCodexSum: false, feilSha256Sums: false, codexTar: undefined, tregMs: 0 });
  server.foresporsler.length = 0;
});

const ingenting = () => ({ ved: () => {} });
/** Filene i agentmappen (uten låsen), for å se at ingenting blir liggende. */
const innhold = (id: string) => (fs.existsSync(path.join(h.hjem, "agenter", id)) ? fs.readdirSync(path.join(h.hjem, "agenter", id)).sort() : []);

test("plattformnøklene i manifestene", () => {
  assert.equal(kopi.claudePlattform("darwin", "arm64", false), "darwin-arm64");
  assert.equal(kopi.claudePlattform("darwin", "x64", false), "darwin-x64");
  assert.equal(kopi.claudePlattform("win32", "x64", false), "win32-x64");
  assert.equal(kopi.claudePlattform("win32", "arm64", false), "win32-arm64");
  assert.equal(kopi.claudePlattform("linux", "x64", true), "linux-x64-musl");
  assert.equal(kopi.claudePlattform("linux", "arm64", false), "linux-arm64");
  assert.equal(kopi.claudePlattform("linux", "ia32", false), null);
  assert.equal(kopi.codexMal("darwin", "arm64"), "aarch64-apple-darwin");
  assert.equal(kopi.codexMal("win32", "x64"), "x86_64-pc-windows-msvc");
  assert.equal(kopi.codexMal("linux", "x64"), "x86_64-unknown-linux-musl");
});

test("kildene kan bare overstyres til http://127.0.0.1:<port>", () => {
  assert.equal(kopi.godkjentOverstyring("http://127.0.0.1:4567/claude"), "http://127.0.0.1:4567/claude");
  for (const v of ["https://evil.example/claude", "http://localhost:4567", "http://127.0.0.1/claude", "http://127.0.0.1.evil.example:80", "file:///tmp/x", "http://kari:pw@127.0.0.1:1/x"]) {
    assert.equal(kopi.godkjentOverstyring(v), undefined, v);
  }
  assert.equal(kopi.kilder({ LEIV_CLAUDE_UTGIVELSER: "https://evil.example" }).claude, "https://downloads.claude.ai/claude-code-releases");
  assert.equal(kopi.kilder({}).codex, "https://releases.openai.com/codex/channels/latest");
  assert.equal(kopi.kilder({}).git, "https://api.github.com/repos/git-for-windows/git/releases/latest");
});

test("Claude Code: stable → manifester → zst → SHA-256 → test i tomt HOME → aktiv.json", { skip: UTEN_SH }, async () => {
  fs.rmSync(binlogg, { force: true });
  const steg: string[] = [];
  const r = await kopi.installerClaude({ ved: (f) => steg.push(f.steg) });
  assert.equal(r.aktiv.versjon, "2.1.400");
  assert.equal(r.aktiv.sti, path.join(h.hjem, "agenter", "claude-code", "2.1.400", "claude"));
  assert.equal(fs.statSync(r.aktiv.sti).mode & 0o111, 0o111, "kjørbar");
  assert.deepEqual([...new Set(steg)], ["forbereder", "laster-ned", "kontrollerer", "pakker-ut", "tester", "ferdig"]);
  assert.ok(server.foresporsler.includes(`/claude/2.1.400/${kopi.claudePlattform()}/claude.zst`), "zst-fila ble lastet ned");
  const aktiv = JSON.parse(fs.readFileSync(path.join(h.hjem, "agenter", "claude-code", "aktiv.json"), "utf8"));
  assert.equal(aktiv.versjon, "2.1.400");
  assert.match(aktiv.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(kopi.lesAktiv("claude-code")?.versjon, "2.1.400");
  // Testen kjørte med et tomt, midlertidig HOME og DISABLE_AUTOUPDATER=1, ikke brukerens hjemmemappe.
  const [hjemmappe, claudeConfig, , autooppdatering] = fs.readFileSync(binlogg, "utf8").trim().split("\n")[0]!.split("|");
  assert.notEqual(hjemmappe, process.env.HOME);
  assert.equal(claudeConfig, hjemmappe);
  assert.equal(autooppdatering, "1");
  assert.equal(fs.existsSync(hjemmappe!), false, "den midlertidige mappen er slettet");
  assert.ok(!innhold("claude-code").some((n) => n.startsWith(".staging-")), "ingen staging igjen");

  // Samme versjon på nytt: ingen ny nedlasting.
  server.foresporsler.length = 0;
  const igjen = await kopi.installerClaude(ingenting());
  assert.equal(igjen.uendret, true);
  assert.ok(!server.foresporsler.some((f) => f.endsWith(".zst")));
});

test("Claude Code: feil SHA-256 gir «kontrollsum», og ingenting blir liggende", { skip: UTEN_SH }, async () => {
  const for_ = innhold("claude-code");
  for (const feil of ["feilZstSum", "feilProgramSum"] as const) {
    Object.assign(server.valg, { claudeVersjon: "2.1.401", [feil]: true });
    await assert.rejects(kopi.installerClaude(ingenting()), (e: any) => {
      assert.equal(e.kode, "kontrollsum", feil);
      assert.match(e.message, /stemte ikke med kontrollsummen fra 127\.0\.0\.1:\d+\. Ingenting ble installert\./);
      return true;
    });
    assert.deepEqual(innhold("claude-code"), for_, `ingenting nytt etter ${feil}`);
    assert.equal(kopi.lesAktiv("claude-code")?.versjon, "2.1.400", "aktiv.json er uendret");
    server.valg[feil] = false;
  }
});

test("Claude Code: et program som ikke svarer riktig, gir «test-feilet», og reserven latest brukes når stable er nede", { skip: UTEN_SH }, async () => {
  Object.assign(server.valg, { claudeVersjon: "2.1.402", feilVersjon: true });
  await assert.rejects(kopi.installerClaude(ingenting()), (e: any) => e.kode === "test-feilet" && /Claude Code startet ikke etter installasjonen\. Ingenting ble endret\./.test(e.message));
  assert.ok(!innhold("claude-code").includes("2.1.402"));
  Object.assign(server.valg, { feilVersjon: false, stableNede: true });
  const r = await kopi.installerClaude(ingenting());
  assert.equal(r.aktiv.versjon, "2.1.402");
  assert.ok(server.foresporsler.includes("/claude/latest"));
});

test("forrige versjon beholdes, og eldre versjoner slettes bare når ingen tur bruker dem", { skip: UTEN_SH }, async () => {
  server.valg.claudeVersjon = "2.1.403";
  const r = await kopi.installerClaude(ingenting());
  assert.equal(r.aktiv.forrige, "2.1.402");
  const mapper = innhold("claude-code").filter((n) => /^\d/.test(n));
  assert.deepEqual(mapper, ["2.1.400", "2.1.402", "2.1.403"]);
  // Nå: ingenting er eldre enn 7 dager.
  assert.deepEqual(kopi.ryddGamleVersjoner("claude-code"), []);
  const omEnUke = Date.now() + 8 * 24 * 3_600_000;
  const iBruk = (m: string) => m.endsWith("2.1.400");
  assert.deepEqual(kopi.ryddGamleVersjoner("claude-code", iBruk, omEnUke), [], "2.1.400 er i bruk av en tur");
  assert.deepEqual(kopi.ryddGamleVersjoner("claude-code", () => false, omEnUke), ["2.1.400"]);
  assert.deepEqual(innhold("claude-code").filter((n) => /^\d/.test(n)), ["2.1.402", "2.1.403"], "aktiv og forrige beholdes");
});

test("låsen hindrer to installasjoner, og en lås fra en død prosess fjernes", () => {
  const slipp = kopi.taLas("codex");
  assert.ok(slipp);
  assert.equal(kopi.taLas("codex"), null, "en installasjon pågår allerede");
  slipp!();
  const fil = path.join(h.hjem, "agenter", "codex", ".las");
  assert.equal(fs.existsSync(fil), false);
  fs.writeFileSync(fil, JSON.stringify({ pid: 2_147_483_000, tid: new Date().toISOString() }));
  const ny = kopi.taLas("codex");
  assert.ok(ny, "låsen fra en død prosess ble fjernet");
  ny!();
  fs.writeFileSync(fil, JSON.stringify({ pid: process.pid, tid: new Date(Date.now() - 31 * 60_000).toISOString() }));
  const gammel = kopi.taLas("codex");
  assert.ok(gammel, "en lås eldre enn 30 minutter ble fjernet");
  gammel!();
});

test("Codex: kanal → tar.gz → SHA-256 og SHA256SUMS → egen tar-leser → entrypoint", { skip: UTEN_SH }, async () => {
  const r = await kopi.installerCodex(ingenting());
  assert.equal(r.aktiv.versjon, "0.180.0");
  assert.equal(r.aktiv.sti, path.join(h.hjem, "agenter", "codex", "0.180.0", "bin", "codex"));
  assert.ok(fs.existsSync(path.join(h.hjem, "agenter", "codex", "0.180.0", "codex-path", "rg")));
  assert.ok(!server.foresporsler.some((f) => f.includes("evil")), "bare filer fra kanalens egen vert");
  assert.ok(server.foresporsler.includes("/codex/SHA256SUMS"));
  assert.ok(!fs.existsSync(path.join(h.hjem, "agenter", "codex", "0.180.0", `codex-package-${kopi.codexMal()}.tar.gz`)), "arkivet er slettet");
});

test("Codex: feil digest, feil SHA256SUMS og farlige stier i pakken gir feil, og ingenting blir liggende", { skip: UTEN_SH }, async () => {
  const for_ = innhold("codex");
  const tilfeller: [Partial<typeof server.valg>, string][] = [
    [{ codexVersjon: "0.181.0", feilCodexSum: true }, "kontrollsum"],
    [{ codexVersjon: "0.181.0", feilSha256Sums: true }, "kontrollsum"],
    [{ codexVersjon: "0.181.0", codexTar: lagTar([{ navn: "../utenfor", innhold: "x" }]) }, "kontrollsum"],
    [{ codexVersjon: "0.181.0", codexTar: lagTar([{ navn: "bin/codex", type: "2", lenke: "/etc/passwd" }]) }, "kontrollsum"],
  ];
  for (const [valg, kode] of tilfeller) {
    Object.assign(server.valg, { feilCodexSum: false, feilSha256Sums: false, codexTar: undefined }, valg);
    await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === kode);
    assert.deepEqual(innhold("codex"), for_);
  }
  assert.equal(fs.existsSync(path.join(h.rot, "utenfor")), false);
});

test("tar-leseren avviser .., absolutte stier, \\ og lenker ut av mappen, og godtar vanlige filer og mapper", { skip: UTEN_SH }, async () => {
  const pakk = async (tar: Buffer) => {
    const mal = fs.mkdtempSync(path.join(h.rot, "tar-"));
    try {
      await pakkUtTar(Readable.from([tar]), mal);
      return mal;
    } catch (e) {
      fs.rmSync(mal, { recursive: true, force: true });
      throw e;
    }
  };
  for (const farlig of [
    [{ navn: "a/../../ut", innhold: "x" }],
    [{ navn: "/etc/ut", innhold: "x" }],
    [{ navn: "C:/Windows/ut", innhold: "x" }],
    [{ navn: "a\\..\\ut", innhold: "x" }],
    [{ navn: "lenke", type: "2", lenke: "../../etc" }],
    [{ navn: "lenke", type: "2", lenke: "/etc" }],
    [{ navn: "hard", type: "1", lenke: "bin/codex" }],
    [{ navn: "enhet", type: "3" }],
  ] as Parameters<typeof lagTar>[0][]) {
    await assert.rejects(pakk(lagTar(farlig)), /arkiv/i, JSON.stringify(farlig));
  }
  const mal = await pakk(
    lagTar([
      { navn: "./", type: "5" },
      { navn: "bin/", type: "5" },
      { navn: "bin/codex", innhold: "#!/bin/sh\necho hei\n", modus: 0o755 },
      { navn: "lib/libz.so.1", innhold: "z", modus: 0o555 },
      { navn: "bin/rg", type: "2", lenke: "codex" },
    ]),
  );
  assert.equal(fs.readFileSync(path.join(mal, "bin", "codex"), "utf8"), "#!/bin/sh\necho hei\n");
  assert.equal(fs.statSync(path.join(mal, "bin", "codex")).mode & 0o777, 0o755);
  assert.equal(fs.readlinkSync(path.join(mal, "bin", "rg")), "codex");
  // En skadet kontrollsum i hodet avvises.
  const skadet = lagTar([{ navn: "a", innhold: "x" }]);
  skadet[0] = "b".charCodeAt(0);
  await assert.rejects(pakk(skadet), /kontrollsum/);
  assert.equal(tryggSti("./a/b"), "a/b");
  assert.equal(tryggSti("./"), null);
  assert.equal(tryggLenke("../x"), false);
  assert.equal(tryggLenke("x/y"), true);
});

test("MINSTE_VERSJON: eldre enn det Leiv bruker", () => {
  assert.equal(kopi.forGammel("claude-code", "2.1.317"), true);
  assert.equal(kopi.forGammel("claude-code", "2.1.318"), false);
  assert.equal(kopi.forGammel("codex", "0.171.9"), true);
  assert.equal(kopi.forGammel("codex", "0.172.0"), false);
});
