/**
 * «Åpne» venter også mens Claude Code eller Codex kjører en kommando gjennom Leivs `kjor_kommando`. Kommandoen kjører i
 * MCP-prosessen (src/mcp.ts), som melder start og slutt til Leiv-serveren (POST /api/intern/kommando). Serveren regner
 * kommandoen som kjørende til den er ferdig (`kommandoKjorer` i src/agent/kommandogrupper.ts). Kan ikke MCP-prosessen
 * melde start, kjøres ikke kommandoen. Stoppes MCP-prosessen med SIGTERM, avslutter den på vanlig måte, så kommandoene
 * den har i gang, også stoppes.
 * - Registreringen i serveren, med utløp og opprydding når turen er ferdig.
 * - MCP-prosessen mot en falsk Leiv-server. Uten sandkassen (Linux) feiler selve kommandoen, men meldingene skal komme likt.
 * Ingen nettverk ut av maskinen.
 */
import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-kommando-apne-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { kommandoKjorer, registrerEksternKommando, avsluttEksternKommando, avsluttEksterneKommandoer, MAKS_EKSTERNE } = await import("../src/agent/kommandogrupper.ts");
const { tsxImport } = await import("../src/leverandorer/ekstern.ts");
const { nodeArgumenter } = await import("../kjoretid/node.mjs");
const { KOMMANDO_IKKE_MELDT } = await import("../src/mcp.ts");

test("en kommando fra MCP-prosessen regnes som kjørende til den er ferdig", () => {
  assert.equal(kommandoKjorer(), false);
  assert.equal(registrerEksternKommando("okt-ola", "k1", 30), true);
  assert.equal(kommandoKjorer(), true);
  // Den samme id-en i en annen samtale er en annen kommando.
  assert.equal(registrerEksternKommando("okt-kari", "k1", 30), true);
  avsluttEksternKommando("okt-ola", "k1");
  assert.equal(kommandoKjorer(), true);
  avsluttEksternKommando("okt-kari", "k1");
  assert.equal(kommandoKjorer(), false);
});

test("registreringene for en samtale fjernes når turen er ferdig, og de går ut etter tidsavbruddet", () => {
  registrerEksternKommando("okt-ola", "a", 30);
  registrerEksternKommando("okt-ola", "b", 30);
  avsluttEksterneKommandoer("okt-ola");
  assert.equal(kommandoKjorer(), false);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    registrerEksternKommando("okt-kari", "c", 30);
    mock.timers.tick(30_000);
    assert.equal(kommandoKjorer(), true, "fortsatt innenfor fristen");
    mock.timers.tick(61_000);
    assert.equal(kommandoKjorer(), false, "MCP-prosessen meldte aldri slutt");
  } finally {
    mock.timers.reset();
  }
});

test("det er en øvre grense for hvor mange kommandoer som registreres samtidig", () => {
  for (let i = 0; i < MAKS_EKSTERNE; i++) assert.equal(registrerEksternKommando("okt-ola", `k${i}`, 30), true);
  assert.equal(registrerEksternKommando("okt-ola", "en-til", 30), false);
  avsluttEksterneKommandoer("okt-ola");
  assert.equal(kommandoKjorer(), false);
});

/* ---------- MCP-prosessen ---------- */

interface Melding {
  sti: string;
  kropp: Record<string, unknown>;
}

/** En falsk Leiv-server: godkjenner kommandoen, og svarer på meldingene om den (eller avviser dem med `kommandostatus`). */
async function falskLeiv(kommandostatus: number) {
  const mottatt: Melding[] = [];
  const server = http.createServer(async (req, res) => {
    let tekst = "";
    for await (const d of req) tekst += d;
    const kropp = JSON.parse(tekst || "{}") as Record<string, unknown>;
    const sti = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    mottatt.push({ sti, kropp });
    const svar = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.headers["x-leiv-token"] !== "nokkel-ola") return svar(401, { feil: "Mangler tilgang." });
    if (sti === "/api/intern/godkjenning") return svar(200, { godkjent: true });
    if (sti === "/api/intern/kommando") return kommandostatus === 200 ? svar(200, { ok: true }) : svar(kommandostatus, { feil: "Nei." });
    if (sti === "/api/intern/sladd") return svar(200, { tekst: kropp.tekst });
    return svar(404, { feil: "Ukjent adresse." });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  return { url, mottatt, lukk: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}

/** MCP-serveren fra kildekoden (ikke dist/, som kan være bygget fra en eldre versjon). */
function startMcp(url: string) {
  const command = process.execPath;
  const args = nodeArgumenter(["--import", tsxImport(), path.join(import.meta.dirname, "..", "src", "cli.ts"), "mcp"]);
  const env = { ...process.env, LEIV_URL: url, LEIV_TOKEN: "nokkel-ola", LEIV_OKT: "okt-ola", LEIV_ISOLERT_KOMMANDO: "1", LEIV_ARBEIDSMAPPE: arbeid };
  delete env.LEIV_PLANLAGT;
  const p = spawn(command, args, { cwd: arbeid, env, stdio: ["pipe", "pipe", "pipe"] });
  let ut = "";
  const ventende = new Map<number, (m: any) => void>();
  p.stdout.on("data", (d: Buffer) => {
    ut += d.toString("utf8");
    let i: number;
    while ((i = ut.indexOf("\n")) >= 0) {
      const linje = ut.slice(0, i);
      ut = ut.slice(i + 1);
      if (!linje.trim()) continue;
      const m = JSON.parse(linje);
      ventende.get(m.id)?.(m);
    }
  });
  let nr = 0;
  const send = (method: string, params: unknown) =>
    new Promise<any>((resolve) => {
      const id = ++nr;
      ventende.set(id, resolve);
      p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  return { p, send };
}

async function kjorKommando(kommandostatus: number) {
  const leiv = await falskLeiv(kommandostatus);
  const mcp = startMcp(leiv.url);
  try {
    await mcp.send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    const merke = path.join(arbeid, `merke-${kommandostatus}`);
    const svar = await mcp.send("tools/call", { name: "kjor_kommando", arguments: { kommando: `touch '${merke}'`, tidsavbrudd_sek: 30 } });
    return { svar, merke, meldinger: leiv.mottatt.filter((m) => m.sti === "/api/intern/kommando").map((m) => m.kropp) };
  } finally {
    mcp.p.stdin.end();
    await new Promise((r) => mcp.p.once("close", r));
    await leiv.lukk();
  }
}

test("MCP-prosessen melder start og slutt på kjor_kommando til Leiv-serveren", { skip: process.platform === "win32" && "kommandoverktøyet er stengt på Windows", timeout: 90_000 }, async () => {
  const r = await kjorKommando(200);
  assert.equal(r.meldinger.length, 2, JSON.stringify(r));
  const [start, slutt] = r.meldinger;
  assert.equal(start!.handling, "start");
  assert.equal(start!.okt, "okt-ola");
  assert.equal(start!.sekunder, 30);
  assert.match(String(start!.id), /^[\w-]{1,100}$/);
  assert.equal(slutt!.handling, "slutt");
  assert.equal(slutt!.id, start!.id);
});

test("kan ikke MCP-prosessen melde start, kjøres ikke kommandoen", { skip: process.platform === "win32" && "kommandoverktøyet er stengt på Windows", timeout: 90_000 }, async () => {
  const r = await kjorKommando(404);
  assert.equal(r.svar.result.isError, true);
  assert.equal(r.svar.result.content[0].text, KOMMANDO_IKKE_MELDT);
  assert.equal(fs.existsSync(r.merke), false);
  assert.deepEqual(r.meldinger.map((m) => m.handling), ["start"], "ingen melding om slutt for en kommando som ikke startet");
});

test("MCP-prosessen avslutter på vanlig måte når den stoppes med SIGTERM", { skip: process.platform === "win32" && "signaler finnes ikke på Windows", timeout: 90_000 }, async () => {
  const mcp = startMcp("http://127.0.0.1:9");
  await mcp.send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  const slutt = new Promise<{ kode: number | null; signal: NodeJS.Signals | null }>((r) => mcp.p.once("exit", (kode, signal) => r({ kode, signal })));
  mcp.p.kill("SIGTERM");
  assert.deepEqual(await slutt, { kode: 143, signal: null });
});
