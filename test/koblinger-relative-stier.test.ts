/**
 * MCP-serverne startes i Leivs egen mappe for koblingene, så en relativ sti i en egen MCP-server (`node ./server.js`)
 * peker ikke dit brukeren mener. Leiv sier fra når koblingen lagres, når serveren startes (også gjennom startprogrammet
 * Claude Code og Codex bruker), og med et varsel i Koblinger for oppsett som er lagret fra før.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-relative-stier-"));
process.env.LEIV_HJEM = hjem;
// En kobling som ble lagret før Leiv sa fra om relative stier.
const gammel = {
  id: "mcp-gammel",
  navn: "Min server",
  type: "mcp",
  aktiv: true,
  godkjenning: "endringer",
  katalogId: "egen-mcp",
  opprettet: "2026-11-01T00:00:00.000Z",
  mcp: { transport: "stdio", kommando: "node", argumenter: ["./server.js"] },
};
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ koblinger: [gammel] }));

const { relativeStier, relativStiVedStart, visKoblingsmappe } = await import("../src/koblinger/relativ-sti.ts");
const { finnKatalog, OppsettFeil } = await import("../src/koblinger/katalog.ts");
const { koblingerForVisning, testKobling, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("relativeStier finner relative stier, men ikke pakkenavn, flagg og hele stier", () => {
  assert.deepEqual(relativeStier("node", ["./server.js"]), ["./server.js"]);
  assert.deepEqual(relativeStier("node", ["server.js"]), ["server.js"]);
  assert.deepEqual(relativeStier("python3", ["-u", "mcp/server.py"]), ["mcp/server.py"]);
  assert.deepEqual(relativeStier("./bin/server", []), ["./bin/server"]);
  assert.deepEqual(relativeStier("bin/server", []), ["bin/server"]);
  assert.deepEqual(relativeStier("uv", ["run", "--directory", "../mcp", "server"]), ["../mcp"]);
  assert.deepEqual(relativeStier("uv", ["run", "--directory=.\\mcp", "server"]), [".\\mcp"]);
  assert.deepEqual(relativeStier("C:\\Program Files\\nodejs\\node.exe", [".\\server.js"]), [".\\server.js"]);

  for (const [kommando, argumenter] of [
    ["npx", ["-y", "@modelcontextprotocol/server-filesystem@2025.8.21", "/Users/kari/Dokumenter"]],
    ["npx", ["-y", "chart.js"]],
    ["uvx", ["mcp-server-fetch==2025.4.7"]],
    ["node", ["/Users/kari/mcp/server.js"]],
    ["node", ["C:\\mcp\\server.js", "--port=3000"]],
    ["/usr/local/bin/node", ["--experimental-strip-types", "/opt/mcp/server.ts"]],
    ["python3", ["-m", "mcp_server.main"]],
    ["node", ["--import", "file:///home/kari/node_modules/tsx/dist/loader.mjs", "/opt/leiv/src/koblinger/mcp-start.ts"]],
    ["deno", ["run", "https://eksempel.no/mcp/server.ts"]],
    ["docker", ["run", "-i", "--rm", "ghcr.io/eksempel/server:1.0.0"]],
    // Et skall som selv bytter mappe, eller får en hel kommandolinje.
    ["bash", ["-c", "cd /home/kari/mcp && node server.js"]],
    ["/bin/bash", ["-lc", "cd /home/kari/mcp && exec python3 server.py"]],
    ["sh", ["-c", "exec /home/kari/mcp/start.sh"]],
    ["zsh", ["-c", "node server.js"]],
    ["pwsh", ["-NoProfile", "-Command", "& C:\\mcp\\start.ps1"]],
    // Argumentene til selve skriptet.
    ["node", ["/abs/server.js", "--config", "config.js"]],
    ["python3", ["/opt/mcp/server.py", "ekstra.py"]],
    // Pakkenavn, ikke filer.
    ["bun", ["x", "pakke.js"]],
    ["bunx", ["pakke.js"]],
    ["npx", ["-y", "tsx", "/opt/mcp/server.ts"]],
    ["uv", ["run", "--directory", "/opt/mcp", "server.py"]],
    ["uv", ["run", "/opt/mcp/server.py"]],
    ["uv", ["tool", "run", "server.py"]],
    ["bun", ["run", "dev"]],
  ] as const) {
    assert.deepEqual(relativeStier(kommando, argumenter), [], `${kommando} ${argumenter.join(" ")}`);
  }

  // Skriptfiler som en tolk får gjennom npx, uv, bun og deno, og skall som får en skriptfil.
  for (const [kommando, argumenter, sti] of [
    ["npx", ["tsx", "server.ts"], "server.ts"],
    ["npx", ["-y", "ts-node", "src/server.ts"], "src/server.ts"],
    ["uv", ["run", "server.py"], "server.py"],
    ["uv", ["run", "--with", "mcp", "server.py"], "server.py"],
    ["uv", ["run", "python", "server.py"], "server.py"],
    ["bun", ["run", "server.ts"], "server.ts"],
    ["bun", ["x", "tsx", "server.ts"], "server.ts"],
    ["deno", ["run", "--allow-net", "server.ts"], "server.ts"],
    ["bash", ["start.sh"], "start.sh"],
    ["pwsh", ["-File", "start.ps1"], "start.ps1"],
    ["bash", ["-c", "./start.sh"], "./start.sh"],
    ["node", ["/abs/server.js", "--config", "./config.js"], "./config.js"],
  ] as const) {
    assert.deepEqual(relativeStier(kommando, argumenter), [sti], `${kommando} ${argumenter.join(" ")}`);
  }
});

test("meldingen viser mappen serverne faktisk startes i", () => {
  const vanlig = path.join(os.homedir(), ".leiv", "koblinger-mappe");
  assert.equal(visKoblingsmappe(vanlig), process.platform === "win32" ? vanlig : "~/.leiv/koblinger-mappe");
  assert.equal(visKoblingsmappe("/srv/leiv/koblinger-mappe"), "/srv/leiv/koblinger-mappe");
  assert.match(relativStiVedStart("./server.js", "/srv/leiv/koblinger-mappe"), /i en egen mappe \(\/srv\/leiv\/koblinger-mappe\)/);
});

test("en relativ sti avvises når en egen MCP-server lagres", () => {
  const egen = finnKatalog("egen-mcp")!;
  assert.throws(
    () => egen.lagOppsett({ transport: "stdio", kommando: "node", argumenter: "./server.js", miljovariabler: "" }),
    (e: unknown) =>
      e instanceof OppsettFeil &&
      e.felt === "argumenter" &&
      e.message ===
        `«./server.js» er en relativ sti. Leiv starter MCP-serveren i en egen mappe (${path.join(hjem, "koblinger-mappe")}), ikke i mappen du står i, så stien peker ikke dit du mener. Skriv hele stien til fila, for eksempel /Users/kari/mcp/server.js eller C:\\mcp\\server.js.`,
  );
  assert.throws(() => egen.lagOppsett({ transport: "stdio", kommando: "./server", argumenter: "", miljovariabler: "" }), (e: unknown) => e instanceof OppsettFeil && e.felt === "kommando");
  const ok = egen.lagOppsett({ transport: "stdio", kommando: "node", argumenter: "/Users/kari/mcp/server.js", miljovariabler: "" });
  assert.deepEqual(ok.mcp?.argumenter, ["/Users/kari/mcp/server.js"]);
  // Et skall som selv bytter til mappen med hel sti, lagres som før.
  const skall = egen.lagOppsett({ transport: "stdio", kommando: "bash", argumenter: `-c "cd /Users/kari/mcp && node server.js"`, miljovariabler: "" });
  assert.deepEqual(skall.mcp?.argumenter, ["-c", "cd /Users/kari/mcp && node server.js"]);
  assert.throws(() => egen.lagOppsett({ transport: "stdio", kommando: "npx", argumenter: "-y tsx server.ts", miljovariabler: "" }), (e: unknown) => e instanceof OppsettFeil && e.message.startsWith("«server.ts» er en relativ sti."));
});

const VARSEL = `Kommandoen bruker en relativ sti («./server.js»). Leiv starter MCP-serveren i en egen mappe (${path.join(hjem, "koblinger-mappe")}), så stien finnes ikke der. Velg «Rediger» for koblingen og skriv hele stien til fila.`;

test("et lagret oppsett med en relativ sti gir et varsel i Koblinger og en tydelig melding ved start", async () => {
  const vist = koblingerForVisning().find((k) => k.id === gammel.id)!;
  assert.equal(vist.advarsel, VARSEL);
  const r = await testKobling(gammel.id);
  assert.equal(r.ok, false);
  assert.equal(r.melding, VARSEL);
});

test("startprogrammet for Claude Code og Codex starter ikke en server med en relativ sti", () => {
  const start = path.resolve(import.meta.dirname, "..", "src", "koblinger", "mcp-start.ts");
  const mappe = path.join(hjem, "koblinger-mappe");
  const r = spawnSync(process.execPath, ["--import", "tsx", start, mappe, "node", "./server.js"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr.trim(), VARSEL);
});
