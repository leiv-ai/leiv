/**
 * Git for Windows (PortableGit), som Leiv henter til Claude Code på Windows:
 * - Adressen godtas bare som en utgivelse av git-for-windows/git på GitHub, kontrollert etter normalisering.
 * - Arkivet må være signert av Git for Windows før det startes.
 * - Den daglige sjekken i bakgrunnen henter aldri Git. Det skjer bare når brukeren selv ber om installasjonen.
 * Windows etterlignes: process.platform er «win32», og programmene Leiv starter, fanges opp.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { lagTesthjem, falskBinaer, sha256 } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("kopi-git");
const lokal = path.join(h.rot, "localappdata");
fs.mkdirSync(lokal, { recursive: true });
process.env.LOCALAPPDATA = lokal;
for (const n of ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"]) delete process.env[n];

// Programmene Leiv starter, fanges. «Utpakkingen» av arkivet lager cmd/git.exe slik 7-Zip ville gjort.
const startet: string[] = [];
const ekteSpawn = cp.spawn;
(cp as any).spawn = (fil: string, args: string[], valg: any) => {
  startet.push(path.basename(fil));
  if (fil.endsWith("PortableGit.7z.exe")) {
    const ut = /^-o"(.*)"$/.exec(args[0]!)![1]!;
    fs.mkdirSync(path.join(ut, "cmd"), { recursive: true });
    fs.writeFileSync(path.join(ut, "cmd", "git.exe"), "#!/bin/sh\necho git version 2.99.0.windows.1\n", { mode: 0o755 });
    // Node selv i stedet for /bin/true, som ikke finnes på macOS.
    return ekteSpawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  }
  return ekteSpawn(fil, args, valg);
};
syncBuiltinESMExports();
const ektePlattform = process.platform;
Object.defineProperty(process, "platform", { value: "win32" });
Object.defineProperty(process, "arch", { value: "x64" });

const kopi = await import("../src/agenter/agentkopi.ts");
const agenter = await import("../src/agenter/index.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const UTEN_SH = ektePlattform === "win32";

const arkiv = Buffer.from("MZ-arkiv\n");
const nyClaude = Buffer.from(falskBinaer("2.1.400 (Claude Code)"));
const foresporsler: string[] = [];
let url = "";
const server = http.createServer((req, res) => {
  const sti = new URL(req.url ?? "/", "http://x").pathname;
  foresporsler.push(sti);
  const send = (data: string | Buffer) => res.end(data);
  if (sti === "/claude/stable" || sti === "/claude/latest") return send("2.1.400\n");
  if (sti === "/claude/2.1.400/manifest.json") return send(JSON.stringify({ version: "2.1.400", platforms: { "win32-x64": { binary: "claude.exe", checksum: sha256(nyClaude), size: nyClaude.length } } }));
  if (sti === "/claude/2.1.400/win32-x64/claude.exe") return send(nyClaude);
  if (sti === "/git/releases/latest") {
    return send(JSON.stringify({ assets: [{ name: "PortableGit-2.99.0-64-bit.7z.exe", browser_download_url: `${url}/git/PortableGit-2.99.0-64-bit.7z.exe`, digest: `sha256:${sha256(arkiv)}`, size: arkiv.length }] }));
  }
  if (sti === "/git/PortableGit-2.99.0-64-bit.7z.exe") return send(arkiv);
  res.statusCode = 404;
  res.end();
});

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.LEIV_CLAUDE_UTGIVELSER = `${url}/claude`;
  process.env.LEIV_GIT_UTGIVELSER = `${url}/git/releases/latest`;
});
after(async () => {
  kopi.settSignaturkontroll();
  await agenter.stoppAgenter().catch(() => {});
  server.closeAllConnections?.();
  await new Promise<void>((r) => server.close(() => r()));
});
beforeEach(() => {
  foresporsler.length = 0;
  startet.length = 0;
  kopi.settSignaturkontroll();
  fs.rmSync(path.join(lokal, "Leiv"), { recursive: true, force: true });
});

test("Git-adresser: bare utgivelser av git-for-windows/git, kontrollert etter normalisering", () => {
  const kilde = "https://api.github.com/repos/git-for-windows/git/releases/latest";
  const ja = "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.1/PortableGit-2.56.1-64-bit.7z.exe";
  assert.equal(kopi.godkjentGitadresse(ja, kilde), ja);
  for (const nei of [
    "https://github.com/git-for-windows/../noen-andre/x/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/git/releases/download/../../../noen-andre/x/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/%2e%2e/noen-andre/git/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/git/releases/download/v1%2F..%2F..%2Fraw/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/git/releases/download/v1%5C..%5Craw/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/annet/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://github.com/git-for-windows/git/raw/main/PortableGit-9-64-bit.7z.exe",
    "http://github.com/git-for-windows/git/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://bruker@github.com/git-for-windows/git/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://github.com:8443/git-for-windows/git/releases/download/v1/PortableGit-9-64-bit.7z.exe",
    "https://objects.githubusercontent.com/git-for-windows/PortableGit.7z.exe",
    "ikke en adresse",
  ]) {
    assert.equal(kopi.godkjentGitadresse(nei, kilde), null, nei);
  }
  assert.equal(kopi.godkjentGitadresse("http://127.0.0.1:4100/git/x.7z.exe", "http://127.0.0.1:4100/git/releases/latest"), "http://127.0.0.1:4100/git/x.7z.exe");
  assert.equal(kopi.godkjentGitadresse("http://127.0.0.1:4101/git/x.7z.exe", "http://127.0.0.1:4100/git/releases/latest"), null);
});

test("arkivet startes ikke før signaturen er godkjent, og en feil stopper installasjonen", { skip: UTEN_SH }, async () => {
  const sett: { id: string; filer: string[] }[] = [];
  kopi.settSignaturkontroll(async (id, filer) => (sett.push({ id, filer }), "ikke signert"));
  await assert.rejects(kopi.installerGit({ ved: () => {} }), (e: any) => e.kode === "kontrollsum" && /ikke signert av Git for Windows-prosjektet/.test(e.message));
  assert.deepEqual(sett.map((s) => s.id), ["git"]);
  assert.match(sett[0]!.filer[0]!, /PortableGit\.7z\.exe$/);
  assert.deepEqual(startet, [], "ingenting ble startet");
  assert.equal(kopi.finnGit(), null);
  // Godkjent signatur: Git installeres som før.
  kopi.settSignaturkontroll(async () => null);
  await kopi.installerGit({ ved: () => {} });
  assert.equal(kopi.finnGit()?.kilde, "leiv");
});

test("den daglige sjekken i bakgrunnen henter ikke Git for Windows", { skip: UTEN_SH }, async () => {
  oppdaterKonfig((k) => (k.agenter = { autoOppdater: true, claudeBrukMiljonokkel: false }));
  kopi.settSignaturkontroll(async () => null);
  // En eldre Leiv-kopi av Claude Code, og ingen Git.
  const gml = path.join(h.hjem, "agenter", "claude-code", "2.1.320");
  fs.mkdirSync(gml, { recursive: true });
  fs.writeFileSync(path.join(gml, "claude.exe"), falskBinaer("2.1.320 (Claude Code)"), { mode: 0o755 });
  fs.writeFileSync(path.join(h.hjem, "agenter", "claude-code", "aktiv.json"), JSON.stringify({ versjon: "2.1.320", sti: path.join(gml, "claude.exe"), sha256: "x", installert: new Date().toISOString() }));
  assert.equal(kopi.finnGit(), null);

  await agenter.folgInstallasjon("claude-code", () => {}, { bakgrunn: true }).ferdig;
  assert.ok(foresporsler.includes("/claude/stable"), "Claude Code ble oppdatert");
  assert.ok(!foresporsler.some((s) => s.startsWith("/git/")), JSON.stringify(foresporsler));
  assert.ok(!startet.includes("PortableGit.7z.exe"));
  assert.equal(kopi.finnGit(), null);

  // Når brukeren selv trykker «Installer», hentes Git.
  foresporsler.length = 0;
  await agenter.folgInstallasjon("claude-code", () => {}).ferdig;
  assert.ok(foresporsler.includes("/git/releases/latest"));
  assert.equal(kopi.finnGit()?.kilde, "leiv");
});
