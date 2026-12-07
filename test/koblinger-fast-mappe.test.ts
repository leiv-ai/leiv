/**
 * MCP-serverne for koblingene startes alltid i Leivs faste mappe (KOBLINGSMAPPE), ikke i arbeidsmappen eller mappen Leiv
 * ble startet fra. npx, uvx og mange servere leser innstillinger fra mappen de startes i (.npmrc, .env), og en
 * arbeidsmappe kan inneholde filer fra andre. Claude Code og Codex starter serverne i arbeidsmappen, så de får Leivs
 * startprogram, som bytter mappe før serveren startes.
 */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { installerTestpakke } from "./fikstur/katalogpakke.ts";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-fast-mappe-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const logg = path.join(rot, "cwd.log");
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const verktoy = JSON.stringify([{ name: "oppslag", annotations: { readOnlyHint: true } }]);
const lasfil = installerTestpakke(process.env.LEIV_HJEM, "brreg-mcp", `
require("node:fs").appendFileSync(${JSON.stringify(logg)}, process.cwd() + "\\n");
process.env.FALSK_MCP_VERKTOY = ${JSON.stringify(verktoy)};
import(${JSON.stringify(pathToFileURL(FALSK).href)});
`);

// En arbeidsmappe med innstillinger for npm som ikke skal brukes.
const arbeidsmappe = path.join(rot, "arbeidsmappe");
fs.mkdirSync(arbeidsmappe);
fs.writeFileSync(path.join(arbeidsmappe, ".npmrc"), "registry=http://127.0.0.1:6781/\n");
const startmappe = process.cwd();
process.chdir(arbeidsmappe);

const { opprettKobling, slettKobling, testKobling, eksterneMcp, lukkKoblinger, KOBLINGSMAPPE, iKoblingsmappen } = await import("../src/koblinger/index.ts");
const { McpTilkoblinger } = await import("../src/koblinger/mcp-klient.ts");

after(async () => {
  process.chdir(startmappe);
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const sisteMappe = () => fs.readFileSync(logg, "utf8").trim().split("\n").pop();

test("mappen for koblingene ligger i Leivs datamappe", () => {
  assert.equal(KOBLINGSMAPPE, path.join(rot, ".leiv", "koblinger-mappe"));
});

test("Leivs egne tilkoblinger starter serveren i den faste mappen, ikke der Leiv ble startet", async () => {
  const brreg = opprettKobling({ katalogId: "brreg", verdier: {} });
  try {
    assert.equal((await testKobling(brreg.id)).ok, true);
    assert.equal(sisteMappe(), KOBLINGSMAPPE);
  } finally {
    await slettKobling(brreg.id);
  }
});

test("Claude Code og Codex får et startprogram som bytter til den faste mappen", async () => {
  const brreg = opprettKobling({ katalogId: "brreg", verdier: {} });
  try {
    const claude = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
    const server = claude.servere[brreg.id] as { command: string; args: string[]; env: Record<string, string> };
    assert.equal(server.command, process.execPath);
    assert.ok(server.args.includes(KOBLINGSMAPPE), server.args.join(" "));
    const i = server.args.indexOf(KOBLINGSMAPPE);
    assert.deepEqual(server.args.slice(i, i + 4 + nodeArgumenter([]).length), [KOBLINGSMAPPE, process.execPath, ...nodeArgumenter([path.join(path.dirname(path.dirname(lasfil)), "start-npm.mjs"), lasfil])]);
    assert.equal(server.env.npm_config_before !== undefined, true, "pakketreet er fortsatt låst");
    // Start serveren slik Claude Code gjør: i arbeidsmappen.
    const klient = new McpTilkoblinger({ klientNavn: "leiv-test", arbeidsmappe, tilkoblingTimeoutMs: 30_000 });
    try {
      const r = await klient.testMedOppsett("claude", { transport: "stdio", kommando: server.command, argumenter: server.args, miljo: server.env }, () => undefined);
      assert.equal(r.ok, true, r.melding);
      assert.equal(sisteMappe(), KOBLINGSMAPPE, "serveren startet ikke i arbeidsmappen");
    } finally {
      await klient.lukkAlle();
    }
    const codex = await eksterneMcp({ leverandor: "codex", tilgang: "spor-forst", avslatteVerktoy: [], ventMs: 30_000 });
    assert.ok(codex.codexKonfig.includes(`mcp_servers.${brreg.id}.command=${JSON.stringify(process.execPath)}`), codex.codexKonfig.join("\n"));
    assert.ok(codex.codexKonfig.some((l) => l.startsWith(`mcp_servers.${brreg.id}.args=`) && l.includes(JSON.stringify(KOBLINGSMAPPE))));
  } finally {
    await slettKobling(brreg.id);
  }
});

test("npm i startprogrammet leser ikke .npmrc i arbeidsmappen", () => {
  const start = iKoblingsmappen("npm", ["config", "get", "registry"]);
  const ut = execFileSync(start.kommando, start.argumenter, {
    cwd: arbeidsmappe,
    env: { ...process.env, ...start.miljo, npm_config_registry: "" },
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.doesNotMatch(ut, /127\.0\.0\.1:6781/);
  // Uten startprogrammet leser npm innstillingen fra mappen (kontroll av at testen faktisk prøver noe).
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const direkte = execFileSync(npm, ["config", "get", "registry"], { cwd: arbeidsmappe, encoding: "utf8", timeout: 60_000, shell: process.platform === "win32" });
  assert.match(direkte, /127\.0\.0\.1:6781/);
});
