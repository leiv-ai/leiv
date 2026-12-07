/**
 * Leivs MCP-server får en nøkkel som bare gjelder samtalen, aldri hovednøkkelen. Den oppbevares i prosessmiljøet.
 * MCP-fila inneholder bare en referanse til nøkkelen.
 * Ende til ende: serveren starter en tur med en falsk «claude» først i PATH, som logger mcp-config. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { randomUUID } from "node:crypto";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-nokkel-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const bin = path.join(rot, "bin");
const logg = path.join(rot, "mcp-config.jsonl");
fs.mkdirSync(hjem, { recursive: true, mode: 0o700 });
fs.mkdirSync(arbeid);
fs.mkdirSync(bin);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[n];

/** Falsk «claude»: svarer på versjon og innlogging, og logger Leivs MCP-server fra mcp-config i en tur. */
const CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const ut = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
if (args[0] === "--version") { process.stdout.write("2.1.400 (Claude Code)\\n"); process.exit(0); }
if (args[0] === "auth" && args[1] === "status") {
  process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" }));
  process.exit(0);
}
process.stdin.resume();
process.stdin.on("end", async () => {
  const fil = args[args.indexOf("--mcp-config") + 1];
  const konfig = JSON.parse(fs.readFileSync(fil, "utf8"));
  const leiv = konfig.mcpServers.leiv;
  const miljoNavn = leiv.env.LEIV_TOKEN.slice(2, -1);
  const nokkel = process.env[miljoNavn];
  if (!nokkel || JSON.stringify(konfig).includes(nokkel)) process.exit(2);
  const sladd = await fetch(leiv.env.LEIV_URL + "/api/intern/sladd", {
    method: "POST", headers: { "x-leiv-token": nokkel, "content-type": "application/json" },
    body: JSON.stringify({ okt: leiv.env.LEIV_OKT, tekst: "Prøve " + nokkel }),
  });
  const svar = await sladd.json();
  // En kommando starter i MCP-prosessen og melder ikke slutt: registreringen skal fjernes når turen er ferdig.
  const kommando = await fetch(leiv.env.LEIV_URL + "/api/intern/kommando", {
    method: "POST", headers: { "x-leiv-token": nokkel, "content-type": "application/json" },
    body: JSON.stringify({ okt: leiv.env.LEIV_OKT, id: "k1", handling: "start", sekunder: 30 }),
  });
  const kommandoSvar = await kommando.json();
  fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ fil, leiv, nokkel, sladdet: svar.tekst, kommando: kommandoSvar.ok === true }) + "\\n");
  ut({ type: "system", subtype: "init", session_id: "s1", model: "falsk", apiKeySource: "none" });
  ut({ type: "assistant", message: { content: [{ type: "text", text: "Svar." }] }, parent_tool_use_id: null });
  ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "s1" });
});
`;
fs.writeFileSync(path.join(bin, "claude"), CLAUDE, { mode: 0o755 });
process.env.PATH = [bin, "/usr/bin", "/bin"].join(path.delimiter);
process.env.HOME = path.join(rot, "brukerhjem");
fs.mkdirSync(process.env.HOME, { recursive: true });

const { oppdaterKonfig } = await import("../src/konfig.ts");
oppdaterKonfig((k) => {
  k.oppsettFullfort = true;
  k.modeller = [{ id: "cc", navn: "Claude (abonnement)", type: "claude-code" }];
  k.standardModell = "cc";
  k.arbeidsmappe = arbeid;
});
const { startServer } = await import("../src/server.ts");
const { kommandoKjorer } = await import("../src/agent/kommandogrupper.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("MCP-serveren får en nøkkel som bare gjelder de interne rutene for samtalen sin", { skip: process.platform === "win32", timeout: 90_000 }, async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const kall = async (nokkel: string, metode: string, sti: string, kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, {
      method: metode,
      headers: { "content-type": "application/json", "x-leiv-token": nokkel },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
    });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
  };
  try {
    const lag = async () => (await kall(leiv.token, "POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const okt = await lag();
    const annen = await lag();
    // En tur i samtalen: serveren starter «claude» med mcp-config.
    const r = await fetch(`${leiv.url}/api/okter/${okt.id}/melding`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
      body: JSON.stringify({ tekst: "Hei" }),
    });
    const strom = await r.text();
    assert.match(strom, /"type":"ferdig"/, strom.slice(-500));
    const logget = fs.readFileSync(logg, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const { env } = logget.at(-1).leiv as { env: Record<string, string> };
    assert.equal(env.LEIV_OKT, okt.id);
    const nokkel = logget.at(-1).nokkel;
    assert.equal(logget.at(-1).sladdet, "Prøve [skjult: lagret nøkkel]");
    assert.match(env.LEIV_TOKEN!, /^\$\{LEIV_MCP_VERDI_[a-f0-9]+_\d+\}$/);
    assert.ok(nokkel && nokkel.length >= 30, "en tilfeldig nøkkel");
    assert.notEqual(nokkel, leiv.token, "aldri hovednøkkelen");
    assert.equal(fs.existsSync(logget.at(-1).fil), false, "mcp-config slettes etter turen");
    // `kjor_kommando` i MCP-prosessen: registrert mens turen gikk, og fjernet når turen var ferdig.
    assert.equal(logget.at(-1).kommando, true);
    assert.equal(kommandoKjorer(), false);

    // Ikke resten av API-et.
    assert.equal((await kall(nokkel, "GET", "/okter")).status, 401);
    assert.equal((await kall(nokkel, "GET", "/konfig")).status, 401);
    assert.equal((await kall(nokkel, "POST", "/engangskode")).status, 401);
    assert.equal((await kall(nokkel, "PATCH", `/okter/${okt.id}`, { tilgang: "full" })).status, 401);
    // Ikke en annen samtale.
    assert.equal((await kall(nokkel, "POST", "/intern/godkjenning", { okt: annen.id, navn: "Bash", input: { command: "ls" } })).status, 403);
    assert.equal((await kall(nokkel, "POST", "/intern/forhandsvisning", { okt: annen.id, sti: "a.pdf" })).status, 403);
    // Meldinger om kommandoer: bare MCP-nøkkelen for samtalen, og start bare mens en tur går.
    assert.equal((await kall(nokkel, "POST", "/intern/kommando", { okt: annen.id, id: "k2", handling: "start" })).status, 403);
    assert.equal((await kall(leiv.token, "POST", "/intern/kommando", { okt: okt.id, id: "k2", handling: "start" })).status, 403);
    assert.equal((await kall(nokkel, "POST", "/intern/kommando", { okt: okt.id, id: "k2", handling: "start" })).status, 409);
    assert.equal((await kall(nokkel, "POST", "/intern/kommando", { okt: okt.id, id: "../k2", handling: "start" })).status, 400);
    assert.equal((await kall(nokkel, "POST", "/intern/kommando", { okt: okt.id, id: "k2", handling: "slutt" })).status, 200);
    assert.equal(kommandoKjorer(), false);
    for (const sti of ["/intern/sladd", "/intern/koblingskall"]) {
      assert.equal((await kall(nokkel, "POST", sti, { okt: annen.id, tekst: "prøve" })).status, 403);
      assert.equal((await kall(leiv.token, "POST", sti, { okt: okt.id, tekst: "prøve" })).status, 403);
      assert.equal((await kall(nokkel, "POST", sti, { okt: okt.id, tekst: "prøve" })).data.feil, true);
    }
    // Den egne samtalen: de interne rutene virker (turen er ferdig, så godkjenningen avslås).
    const egen = await kall(nokkel, "POST", "/intern/godkjenning", { okt: okt.id, navn: "Bash", input: { command: "ls" } });
    assert.equal(egen.status, 200);
    assert.equal(egen.data.godkjent, false);
    // Neste tur i samme samtale får den samme nøkkelen, en annen samtale får en annen.
    await (await fetch(`${leiv.url}/api/okter/${annen.id}/melding`, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": leiv.token }, body: JSON.stringify({ tekst: "Hei" }) })).text();
    const andre = fs.readFileSync(logg, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
    assert.equal(andre.leiv.env.LEIV_OKT, annen.id);
    assert.notEqual(andre.nokkel, nokkel);
    // Hovednøkkelen virker som før.
    assert.equal((await kall(leiv.token, "POST", "/intern/godkjenning", { okt: annen.id, navn: "Bash", input: { command: "ls" } })).status, 200);
  } finally {
    await leiv.stopp();
  }
});

test("oppryddingen venter på eldre Leiv som bruker et midlertidig MCP-oppsett", async () => {
  const { ryddTidligereMcpFiler } = await import("../src/nokkelhvelv.ts");
  const mappe = path.join(hjem, "tmp");
  fs.mkdirSync(mappe, { recursive: true });
  const gammel = path.join(mappe, `mcp-${randomUUID()}.json`);
  const ny = path.join(mappe, `mcp-tur-${randomUUID()}.json`);
  const tjener = net.createServer((forbindelse) => forbindelse.end());
  await new Promise<void>((ok) => tjener.listen(0, "127.0.0.1", ok));
  try {
    const port = (tjener.address() as net.AddressInfo).port;
    fs.writeFileSync(gammel, JSON.stringify({ mcpServers: { leiv: { env: { LEIV_URL: `http://127.0.0.1:${port}` } } } }));
    fs.writeFileSync(ny, "{}");
    await ryddTidligereMcpFiler();
    assert.ok(fs.existsSync(gammel));
  } finally {
    await new Promise<void>((ok) => tjener.close(() => ok()));
  }
  await ryddTidligereMcpFiler();
  assert.ok(!fs.existsSync(gammel));
  assert.ok(fs.existsSync(ny));
});
