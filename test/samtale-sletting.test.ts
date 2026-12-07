import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { slettEksterneOkter } from "../src/agenter/transkripsjoner.js";

function lagMappe(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sletting-"));
}

function skriv(fil: string, innhold = "{}"): void {
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  fs.writeFileSync(fil, innhold);
}

const ID = "3f2c9a1e-0b7d-4c55-9e21-6a8b4d2f1c00";
const ANNEN = "aa11bb22-0000-4000-8000-000000000001";

test("sletting av en samtale fjerner Claude Codes lagrede økt, underagenter, filhistorikk og gjøremål", () => {
  const claude = lagMappe();
  const codex = lagMappe();
  const prosjekt = path.join(claude, "projects", "-home-bruker-Leiv");
  skriv(path.join(prosjekt, `${ID}.jsonl`));
  skriv(path.join(prosjekt, ID, "subagents", "agent-1.jsonl"));
  skriv(path.join(claude, "file-history", ID, "abc@v1"));
  skriv(path.join(claude, "todos", `${ID}-agent-${ID}.json`));
  skriv(path.join(claude, "session-env", ID, "x"));
  // En annen samtale og innloggingen røres ikke.
  skriv(path.join(prosjekt, `${ANNEN}.jsonl`));
  skriv(path.join(claude, ".credentials.json"));

  slettEksterneOkter([ID], { claudeMappe: claude, codexMappe: codex });

  assert.equal(fs.existsSync(path.join(prosjekt, `${ID}.jsonl`)), false);
  assert.equal(fs.existsSync(path.join(prosjekt, ID)), false);
  assert.equal(fs.existsSync(path.join(claude, "file-history", ID)), false);
  assert.equal(fs.existsSync(path.join(claude, "todos", `${ID}-agent-${ID}.json`)), false);
  assert.equal(fs.existsSync(path.join(claude, "session-env", ID)), false);
  assert.equal(fs.existsSync(path.join(prosjekt, `${ANNEN}.jsonl`)), true);
  assert.equal(fs.existsSync(path.join(claude, ".credentials.json")), true);
});

test("sletting av en samtale fjerner Codex' lagrede økt, også en arkivert", () => {
  const claude = lagMappe();
  const codex = lagMappe();
  const rollout = path.join(codex, "sessions", "2026", "12", "01", `rollout-2026-12-01T10-00-00-${ID}.jsonl`);
  const arkivert = path.join(codex, "archived_sessions", `rollout-2026-11-01T10-00-00-${ID}.jsonl`);
  const annen = path.join(codex, "sessions", "2026", "12", "01", `rollout-2026-12-01T11-00-00-${ANNEN}.jsonl`);
  skriv(rollout);
  skriv(arkivert);
  skriv(annen);
  skriv(path.join(codex, "auth.json"));

  slettEksterneOkter([ID], { claudeMappe: claude, codexMappe: codex });

  assert.equal(fs.existsSync(rollout), false);
  assert.equal(fs.existsSync(arkivert), false);
  assert.equal(fs.existsSync(annen), true);
  assert.equal(fs.existsSync(path.join(codex, "auth.json")), true);
});

test("en øktid som ikke er en id, sletter ingenting utenfor agentenes mapper", () => {
  const claude = lagMappe();
  const codex = lagMappe();
  const utenfor = path.join(claude, "projects", "viktig.jsonl");
  skriv(utenfor);
  skriv(path.join(claude, "projects", "p", "x.jsonl"));
  const slettet = slettEksterneOkter(["../viktig", "..", "", "/etc/passwd"], { claudeMappe: claude, codexMappe: codex });
  assert.deepEqual(slettet, []);
  assert.equal(fs.existsSync(utenfor), true);
});

test("en snarvei med øktens navn slettes som snarvei, og målet blir stående", { skip: process.platform === "win32" }, () => {
  const claude = lagMappe();
  const codex = lagMappe();
  const mal = path.join(lagMappe(), "mal");
  skriv(path.join(mal, "fil.txt"));
  fs.mkdirSync(path.join(claude, "file-history"), { recursive: true });
  fs.symlinkSync(mal, path.join(claude, "file-history", ID));
  slettEksterneOkter([ID], { claudeMappe: claude, codexMappe: codex });
  assert.equal(fs.existsSync(path.join(claude, "file-history", ID)), false);
  assert.equal(fs.existsSync(path.join(mal, "fil.txt")), true);
});
