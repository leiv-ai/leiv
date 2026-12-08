/**
 * En egen MCP-server (stdio): argumentene lagres som vanlig innstilling i konfig.json, og andre programmer på maskinen
 * kan se argumentene til et program som kjører. Ser et argument ut som en nøkkel, avviser Leiv oppsettet og ber brukeren
 * legge nøkkelen under «Hemmelige miljøvariabler». Meldingen viser aldri selve verdien.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-egen-mcp-nokler-"));
process.env.LEIV_HJEM = hjem;

const { finnKatalog, OppsettFeil, nokkelIArgumenter } = await import("../src/koblinger/katalog.ts");
const { opprettKobling, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(hjem, { recursive: true, force: true });
});

const NOKKEL = "ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const egen = finnKatalog("egen-mcp")!;

test("en nøkkel i argumentene avvises, uten at verdien vises", () => {
  for (const argumenter of [
    `-y @eksempel/github-mcp@1.0.0 --token ${NOKKEL}`,
    `-y @eksempel/github-mcp@1.0.0 --token=${NOKKEL}`,
    "-y @eksempel/server@1.0.0 --api-key abc123def456ghi789",
    "-y @eksempel/server@1.0.0 --apiKey=abc123def456ghi789",
    "run -e GITHUB_TOKEN=abc123def456ghi789 ghcr.io/eksempel/server",
    "-y @eksempel/server@1.0.0 sk-proj-A1b2C3d4E5f6G7h8I9j0",
  ]) {
    assert.throws(
      () => egen.lagOppsett({ transport: "stdio", kommando: "npx", argumenter }),
      (e: unknown) => e instanceof OppsettFeil && e.felt === "argumenter" && /Hemmelige miljøvariabler/.test(e.message) && !e.message.includes("abc123") && !e.message.includes(NOKKEL),
      argumenter,
    );
  }
  // Hele kommandolinjen limt inn i kommandofeltet.
  assert.throws(
    () => egen.lagOppsett({ transport: "stdio", kommando: `npx -y @eksempel/github-mcp@1.0.0 --token ${NOKKEL}` }),
    (e: unknown) => e instanceof OppsettFeil && e.felt === "kommando",
  );
});

test("vanlige argumenter godtas", () => {
  for (const argumenter of [
    "-y @modelcontextprotocol/server-github@1.0.0",
    "--session-dir /tmp/okter --port 8931",
    "--auth-type oauth2",
    "--api-key-env MIN_API_NOKKEL",
    '--key-file "C:\\Mine filer\\nokkel.pem"',
    "-y sk-learn-mcp-server@1.0.0",
    "--database 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d",
  ]) {
    assert.doesNotThrow(() => egen.lagOppsett({ transport: "stdio", kommando: "npx", argumenter }), argumenter);
  }
  assert.equal(nokkelIArgumenter(["-y", "@eksempel/server@1.0.0"]), undefined);
});

test("nøkkelen havner ikke i konfig.json", () => {
  assert.throws(() => opprettKobling({ katalogId: "egen-mcp", verdier: { transport: "stdio", kommando: "npx", argumenter: `-y @eksempel/github-mcp@1.0.0 --token ${NOKKEL}` } }));
  const konfig = path.join(hjem, "konfig.json");
  assert.ok(!fs.existsSync(konfig) || !fs.readFileSync(konfig, "utf8").includes(NOKKEL));
  // Som hemmelig miljøvariabel går det fint.
  const k = opprettKobling({ katalogId: "egen-mcp", verdier: { transport: "stdio", kommando: "npx", argumenter: "-y @eksempel/github-mcp@1.0.0", miljovariabler: `GITHUB_TOKEN=${NOKKEL}` } });
  assert.deepEqual(k.mcp?.miljoNavn, ["GITHUB_TOKEN"]);
  assert.ok(!fs.readFileSync(konfig, "utf8").includes(NOKKEL));
});
