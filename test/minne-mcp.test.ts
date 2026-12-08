/**
 * Minnet for Claude Code og Codex: Leivs MCP-server (`leiv mcp`) lister `husk` og `glem` bare når Leiv-serveren kan nås og
 * turen ikke er planlagt eller har minnet av, og sender kallet videre til POST /api/intern/minne uten å endre svaret.
 * Claude Code får verktøyene uten egen godkjenning når minnet er på, og nektes dem ellers. Claude Codes eget minne er av.
 * En falsk Leiv-server på maskinen. Ingen nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type net from "node:net";
import { spawn } from "node:child_process";
import { lagMiljo } from "./fikstur/minne-hjelp.ts";

const { rot, arbeid } = lagMiljo("minne-mcp");
const { mcpKommando, claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");
const { claudeMiljo } = await import("../src/agenter/miljo.ts");
// Brukervilkårene er godtatt i datamappen: uten LEIV_URL kjører `leiv mcp` fra bygget (dist/) bare da.
(await import("../src/vilkar.ts")).godtaVilkar();

const mottatt: { nokkel: string | undefined; kropp: Record<string, unknown> }[] = [];
let leiv: http.Server;
let url = "";
const SVAR = "Husket [m_abc123]. Brukeren ser det i samtalen og kan angre.";

before(async () => {
  leiv = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    const kall = JSON.parse(kropp || "{}");
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/intern/sladd") return res.end(JSON.stringify({ tekst: kall.tekst }));
    if (req.url === "/api/intern/koblingskall" && kall.liste === true) return res.end(JSON.stringify({ tekst: "", verktoy: [] }));
    mottatt.push({ nokkel: req.headers["x-leiv-token"] as string | undefined, kropp: kall });
    if (req.url === "/api/intern/godkjenning") {
      res.end(JSON.stringify({ godkjent: kall.navn === "skriv_fil" && kall.input.sti === "notat.txt" }));
      return;
    }
    res.end(JSON.stringify(req.url === "/api/intern/minne" ? { tekst: SVAR } : { feil: "ukjent" }));
  });
  await new Promise<void>((r) => leiv.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(leiv.address() as net.AddressInfo).port}`;
});
after(() => {
  leiv?.closeAllConnections();
  leiv?.close();
  fs.rmSync(rot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Starter `leiv mcp` med miljøet, sender meldingene og gir svarene (ett per id). */
async function mcp(miljo: Record<string, string | undefined>, meldinger: Record<string, unknown>[]): Promise<Record<number, any>> {
  const { command, args } = mcpKommando();
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...process.env, LEIV_ARBEIDSMAPPE: arbeid, ...miljo })) if (v !== undefined) env[k] = v;
  for (const k of Object.keys(miljo)) if (miljo[k] === undefined) delete env[k];
  const p = spawn(command, args, { cwd: arbeid, env, stdio: ["pipe", "pipe", "pipe"] });
  const lukket = new Promise<void>((ferdig) => p.once("close", () => ferdig()));
  const svar: Record<number, any> = {};
  let buffer = "";
  let feil = "";
  p.stderr.on("data", (d: Buffer) => (feil += d.toString("utf8")));
  p.stdin.on("error", () => {});
  try {
    await new Promise<void>((resolve, reject) => {
      const stopp = setTimeout(() => reject(new Error(`Ingen svar innen 60 sekunder.\n${feil}`)), 60_000);
      const avvis = (e: Error) => {
        clearTimeout(stopp);
        reject(e);
      };
      p.once("error", avvis);
      p.once("close", () => avvis(new Error(`MCP-prosessen stoppet før alle svar kom.\n${feil}`)));
      p.stdout.on("data", (d: Buffer) => {
        buffer += d.toString("utf8");
        let i: number;
        while ((i = buffer.indexOf("\n")) >= 0) {
          const linje = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          const m = JSON.parse(linje);
          svar[m.id] = m.result ?? m.error;
          if (Object.keys(svar).length !== meldinger.length) continue;
          clearTimeout(stopp);
          resolve();
        }
      });
      meldinger.forEach((m, i) => p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...m })}\n`));
    });
  } finally {
    p.stdin.end();
    p.kill();
    await lukket;
  }
  return svar;
}

const verktoynavn = (r: any): string[] => r.tools.map((t: { name: string }) => t.name);

test("planlagt filskriving krever riktig tillatelse og godkjenning for den aktuelle filen", { timeout: 120_000 }, async () => {
  const grunn = { LEIV_TOKEN: "test", LEIV_OKT: "test", LEIV_URL: url, LEIV_PLANLAGT: "skriv" };
  const liste = { method: "tools/list", params: {} };
  const skriv = (sti: string) => ({ method: "tools/call", params: { name: "skriv_fil", arguments: { sti, innhold: "Hei" } } });
  const svar = await mcp(grunn, [liste, skriv("notat.txt"), skriv("annet.txt")]);
  assert.ok(verktoynavn(svar[1]).includes("skriv_fil"));
  assert.equal(fs.readFileSync(arbeid + "/notat.txt", "utf8"), "Hei");
  assert.equal(svar[3].isError, true);
  assert.ok(!fs.existsSync(arbeid + "/annet.txt"));
  for (const miljo of [{ LEIV_PLANLAGT: "les" }, { LEIV_AVSLATTE: "filer-skriv" }, { LEIV_PLANLAGT: undefined }]) {
    const r = await mcp({ ...grunn, ...miljo }, [liste, skriv("annet.txt")]);
    assert.ok(!verktoynavn(r[1]).includes("skriv_fil"));
    assert.ok(!verktoynavn(r[1]).includes("rediger_fil"));
    assert.equal(r[2].isError, true);
    assert.ok(!fs.existsSync(arbeid + "/annet.txt"));
  }
});

test("tools/list har husk og glem bare med LEIV_URL, uten LEIV_PLANLAGT og uten minnet av", { timeout: 120_000 }, async () => {
  const liste = { method: "tools/list", params: {} };
  const grunn = { LEIV_TOKEN: "mcp-nokkel", LEIV_OKT: "okt-1" };
  const med = await mcp({ ...grunn, LEIV_URL: url, LEIV_PLANLAGT: undefined, LEIV_AVSLATTE: undefined }, [liste]);
  const navn = verktoynavn(med[1]);
  assert.ok(navn.includes("husk") && navn.includes("glem"));
  const husk = med[1].tools.find((t: { name: string }) => t.name === "husk");
  assert.deepEqual(husk.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  assert.equal(med[1].tools.find((t: { name: string }) => t.name === "glem").annotations.destructiveHint, true);
  for (const miljo of [
    { ...grunn, LEIV_URL: undefined },
    { ...grunn, LEIV_URL: url, LEIV_PLANLAGT: "full" },
    { ...grunn, LEIV_URL: url, LEIV_AVSLATTE: "minne" },
  ]) {
    const r = await mcp(miljo, [liste]);
    assert.ok(!verktoynavn(r[1]).includes("husk") && !verktoynavn(r[1]).includes("glem"), JSON.stringify(miljo));
  }
});

test("husk og glem sendes videre til Leiv-serveren med MCP-nøkkelen, og svaret går uendret tilbake", { timeout: 120_000 }, async () => {
  mottatt.length = 0;
  const r = await mcp({ LEIV_URL: url, LEIV_TOKEN: "mcp-nokkel", LEIV_OKT: "okt-1", LEIV_PLANLAGT: undefined, LEIV_AVSLATTE: undefined }, [
    { method: "tools/call", params: { name: "husk", arguments: { tekst: "Vil ha korte svar." }, _meta: { "claudecode/toolUseId": "toolu_1" } } },
  ]);
  assert.equal(r[1].content[0].text, SVAR);
  assert.equal(r[1].isError, false);
  assert.equal(mottatt.length, 1);
  assert.equal(mottatt[0]!.nokkel, "mcp-nokkel");
  assert.deepEqual(mottatt[0]!.kropp, { okt: "okt-1", handling: "husk", input: { tekst: "Vil ha korte svar." }, kallId: "toolu_1" });
  // I en planlagt oppgave sendes ingenting.
  mottatt.length = 0;
  const p = await mcp({ LEIV_URL: url, LEIV_TOKEN: "mcp-nokkel", LEIV_OKT: "okt-1", LEIV_PLANLAGT: "les" }, [{ method: "tools/call", params: { name: "glem", arguments: { id: "m_abc123" } } }]);
  assert.equal(p[1].isError, true);
  assert.equal(mottatt.length, 0);
});

test("Claude Code: husk og glem tillatt uten egen godkjenning når minnet er på, nektet når gruppen er av", () => {
  const pa = claudeVerktoyregler([]);
  assert.ok(pa.tillatt.includes("mcp__leiv__husk") && pa.tillatt.includes("mcp__leiv__glem"));
  const av = claudeVerktoyregler(["minne"]);
  assert.ok(!av.tillatt.includes("mcp__leiv__husk"));
  assert.ok(av.nektet.includes("mcp__leiv__husk") && av.nektet.includes("mcp__leiv__glem"));
});

test("Claude Codes eget minne er slått av", () => {
  assert.equal(claudeMiljo({}).CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
});
