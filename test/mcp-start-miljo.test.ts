/**
 * Startprogrammet for MCP-servere som Claude Code og Codex starter (src/koblinger/mcp-start.ts) gir serveren samme miljø
 * som Leivs egen MCP-klient: hvitelisten i `byggStdioMiljo` pluss koblingens egne variabler, som Leiv navngir i
 * LEIV_MCP_EGNE_MILJO. Andre variabler i agentens miljø følger ikke med.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-start-miljo-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { iKoblingsmappen } = await import("../src/koblinger/index.ts");
const START = path.resolve(import.meta.dirname, "..", "src", "koblinger", "mcp-start.ts");
const SKRIV_MILJO = "process.stdout.write(JSON.stringify(process.env))";

/** Miljøet serveren får når den startes gjennom startprogrammet med `miljo` i tillegg til testens eget. */
function serverensMiljo(miljo: Record<string, string>): Record<string, string> {
  const r = spawnSync(process.execPath, ["--import", "tsx", START, path.join(hjem, "koblinger"), "node", "-e", SKRIV_MILJO], {
    env: { ...process.env, ...miljo },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as Record<string, string>;
}

test("startprogrammet gir serveren bare de vanlige variablene og koblingens egne", () => {
  const ut = serverensMiljo({
    GITHUB_TOKEN: "ghp_test",
    AWS_ACCESS_KEY_ID: "AKIATEST",
    AWS_SECRET_ACCESS_KEY: "hemmelig",
    ANNEN_VARIABEL: "x",
    CLAUDE_CODE_OAUTH_TOKEN: "oppdiktet-innlogging",
    ELECTRON_RUN_AS_NODE: "1",
    KOBLING_NOKKEL: "egen-verdi",
    npm_config_before: "2026-11-01",
    LEIV_MCP_EGNE_MILJO: "KOBLING_NOKKEL,npm_config_before,ELECTRON_RUN_AS_NODE,CLAUDE_CODE_OAUTH_TOKEN",
  });
  for (const navn of ["GITHUB_TOKEN", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "ANNEN_VARIABEL", "ELECTRON_RUN_AS_NODE", "LEIV_MCP_EGNE_MILJO", "CLAUDE_CODE_OAUTH_TOKEN"]) {
    assert.equal(ut[navn], undefined, navn);
  }
  assert.equal(ut.KOBLING_NOKKEL, "egen-verdi");
  assert.equal(ut.npm_config_before, "2026-11-01");
  assert.equal(ut.PATH, process.env.PATH);
});

test("uten navneliste får serveren bare de vanlige variablene", () => {
  const ut = serverensMiljo({ GITHUB_TOKEN: "ghp_test", KOBLING_NOKKEL: "x" });
  assert.equal(ut.GITHUB_TOKEN, undefined);
  assert.equal(ut.KOBLING_NOKKEL, undefined);
  assert.ok(ut.PATH);
});

test("iKoblingsmappen navngir koblingens egne variabler for startprogrammet", () => {
  assert.equal(iKoblingsmappen("npx", ["-y", "pakke"], ["A_NOKKEL", "npm_config_before", "A_NOKKEL"]).miljo.LEIV_MCP_EGNE_MILJO, "A_NOKKEL,npm_config_before");
  assert.equal(iKoblingsmappen("npx", []).miljo.LEIV_MCP_EGNE_MILJO, "");
});
