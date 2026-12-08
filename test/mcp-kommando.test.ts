/**
 * Uten dist/cli.js starter Leiv MCP-serveren med tsx. Claude Code og Codex starter den i brukerens arbeidsmappe, og
 * der finner ikke Node «tsx» av seg selv (ERR_MODULE_NOT_FOUND, kode 13). tsx skal derfor stå som en absolutt fil-URL,
 * og serveren skal svare når den startes fra en mappe utenfor Leiv.
 * Ingen nettverk.
 */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.join(import.meta.dirname, "..");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcpkommando-")));
process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));
// En pakkerot uten dist/ (utviklingsmodus), og en arbeidsmappe utenfor repoet.
const pakkerot = path.join(rot, "pakkerot");
const arbeid = path.join(rot, "arbeid");
const hjem = path.join(rot, ".leiv");
for (const m of [pakkerot, arbeid, hjem]) fs.mkdirSync(m, { recursive: true });
fs.symlinkSync(path.join(REPO, "src"), path.join(pakkerot, "src"), "junction");
process.env.LEIV_PAKKEROT = pakkerot;
process.env.LEIV_HJEM = hjem;

const { mcpKommando, tsxImport } = await import("../src/leverandorer/ekstern.ts");

test("tsx er en absolutt fil-URL, ikke et pakkenavn som slås opp fra arbeidsmappen", () => {
  const url = tsxImport();
  assert.match(url, /^file:\/\//);
  assert.ok(fs.existsSync(fileURLToPath(url)), url);
  const { command, args } = mcpKommando();
  assert.equal(command, process.execPath);
  assert.deepEqual(args, nodeArgumenter(["--import", url, path.join(pakkerot, "src", "cli.ts"), "mcp"]));
});

test("MCP-serveren svarer når den startes fra en mappe utenfor Leiv (uten dist/)", { timeout: 60_000 }, async () => {
  const { command, args } = mcpKommando();
  const p = spawn(command, args, { cwd: arbeid, env: { ...process.env, LEIV_ARBEIDSMAPPE: arbeid }, stdio: ["pipe", "pipe", "pipe"] });
  let ut = "";
  let feil = "";
  p.stderr.on("data", (d: Buffer) => (feil += d.toString("utf8")));
  const svar = await new Promise<string>((resolve, reject) => {
    const stopp = setTimeout(() => reject(new Error(`Ingen svar innen 45 sekunder.\n${feil}`)), 45_000);
    p.stdout.on("data", (d: Buffer) => {
      ut += d.toString("utf8");
      if (ut.includes("\n")) {
        clearTimeout(stopp);
        resolve(ut.split("\n")[0]);
      }
    });
    p.on("exit", (kode) => {
      clearTimeout(stopp);
      reject(new Error(`MCP-serveren avsluttet med kode ${kode}.\n${feil}`));
    });
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })}\n`);
  });
  p.removeAllListeners("exit");
  p.stdin.end();
  await new Promise((r) => p.once("close", r));
  const m = JSON.parse(svar);
  assert.equal(m.id, 1);
  assert.ok(m.result?.serverInfo, svar);
  assert.doesNotMatch(feil, /ERR_MODULE_NOT_FOUND/);
});
