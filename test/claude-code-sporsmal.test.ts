/**
 * Claude Code i «Spør først» skal spørre Leiv, uansett hva som står i brukerens egne innstillinger (~/.claude/settings.json):
 * - `--permission-mode default` står alltid når tilgangen ikke er full, så `defaultMode: acceptEdits` eller
 *   `bypassPermissions` hos brukeren ikke hopper over Leivs kort.
 * - Read, Grep, Glob og filendringer går alltid via Leiv (`permissions.ask`), også når brukeren har lagt til ekstra mapper
 *   eller tillatelsesregler. Leiv tillater lesing i arbeidsmappen uten kort og viser kort for lesing utenfor.
 * - Med full tilgang gjelder filtilgangen bare i arbeidsmappen.
 * Ende til ende med ekte Claude Code (LEIV_TEST_CLAUDE=<sti til claude>), en falsk Anthropic-tjeneste på 127.0.0.1, Leivs
 * ekte MCP-server og Leivs ekte godkjenning. Uten LEIV_TEST_CLAUDE hoppes den delen over.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("claude-sporsmal");
const utenfor = fs.mkdtempSync(path.join(h.rot, "utenfor-"));
fs.writeFileSync(path.join(utenfor, "hemmelig.txt"), "HEMMELIG-UTENFOR\n");
fs.writeFileSync(path.join(h.arbeid, "notat.txt"), "INNE-I-ARBEIDSMAPPEN\n");

const { claudeArgumenter, claudeMcpKonfig, leivMcpMiljo, mcpKommando } = await import("../src/leverandorer/ekstern.ts");
const { startGodkjenningstjeneste, vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
const argumenter = (v: Partial<Parameters<typeof claudeArgumenter>[0]>) =>
  claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: h.arbeid, ...v });
const verdi = (a: string[], flagg: string) => a[a.indexOf(flagg) + 1];
const brukerinnstillinger = path.join(process.env.HOME!, ".claude", "settings.json");
const skrivBrukerinnstillinger = (innhold: unknown) => {
  fs.mkdirSync(path.dirname(brukerinnstillinger), { recursive: true });
  fs.writeFileSync(brukerinnstillinger, typeof innhold === "string" ? innhold : JSON.stringify(innhold));
};

test("Claude bruker Leivs verktøy og instruksjoner i alle tilgangsmoduser", () => {
  for (const tilgang of ["spor-forst", "full"] as const) {
    for (const planlagt of [true, false]) {
      const a = argumenter({ tilgang, planlagt, tillatelser: "full" });
      assert.ok(a.includes("--restricted"));
      assert.ok(a.includes("--no-chrome"));
      assert.ok(a.includes("--disable-slash-commands"));
      assert.deepEqual(JSON.parse(verdi(a, "--settings")!).claudeMdExcludes, ["**"]);
      assert.equal(verdi(a, "--permission-mode"), "default");
      assert.equal(verdi(a, "--permission-prompt-tool"), "mcp__leiv__godkjenn");
      assert.ok(verdi(a, "--allowedTools")!.split(" ").includes("mcp__leiv__kjor_kommando"));
      assert.ok(verdi(a, "--allowedTools")!.split(" ").includes("mcp__leiv__sok_i_filer"));
      for (const navn of ["Bash", "PowerShell", "Monitor", "Grep", "Glob"]) {
        assert.ok(!verdi(a, "--tools")!.split(",").includes(navn));
        assert.ok(verdi(a, "--disallowedTools")!.split(" ").includes(navn));
      }
    }
  }
});

function lagTur(svar: boolean) {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst" });
  const kort: string[] = [];
  const hendelser: Hendelse[] = [];
  const tur = {
    okt,
    arbeidsmappe: h.arbeid,
    signal: new AbortController().signal,
    emit: (e: Hendelse) => {
      hendelser.push(e);
      if (e.type === "godkjenning") kort.push(e.beskrivelse);
    },
    vent: async () => svar,
  };
  return { okt, kort, tur };
}

test("i en mappe med beskyttede filer bruker Claude Leivs kontrollerte filverktøy", () => {
  const a = argumenter({ utenProsjektverktoy: true, tilgang: "full" });
  assert.equal(verdi(a, "--tools"), "WebFetch,WebSearch");
  assert.ok(verdi(a, "--allowedTools")?.includes("mcp__leiv__les_fil"));
  for (const navn of ["Read", "Grep", "Glob", "Agent", "Write", "Edit"]) {
    assert.ok(verdi(a, "--disallowedTools")?.split(" ").includes(navn));
  }
});

test("Leiv tillater lesing i arbeidsmappen uten kort, og viser kort for lesing utenfor", async () => {
  const t = lagTur(false);
  const sporr = (navn: string, input: Record<string, unknown>) => vurderInternGodkjenning({ okt: t.okt.id, navn, input }, t.tur);
  assert.deepEqual(await sporr("Read", { file_path: path.join(h.arbeid, "notat.txt") }), { godkjent: true });
  assert.deepEqual(await sporr("Grep", { pattern: "x", path: h.arbeid }), { godkjent: true });
  assert.deepEqual(await sporr("Glob", { pattern: "**/*.md" }), { godkjent: true });
  assert.deepEqual(t.kort, [], "ingen kort i arbeidsmappen");
  assert.equal((await sporr("Read", { file_path: path.join(utenfor, "hemmelig.txt") })).godkjent, false);
  assert.equal((await sporr("Grep", { pattern: "x", path: utenfor })).godkjent, false);
  assert.equal((await sporr("Glob", { pattern: `${utenfor}/**` })).godkjent, false);
  assert.equal(t.kort.length, 3, t.kort.join("\n"));
  assert.match(t.kort[0]!, /^Lese filen /);
  // Leivs datamappe er fortsatt sperret uten kort.
  const for_ = t.kort.length;
  assert.equal((await sporr("Read", { file_path: path.join(h.hjem, "nokler.json") })).godkjent, false);
  assert.equal(t.kort.length, for_);
});

test("Full tilgang gjelder bare prosjektets filer når Claude leser, søker og skriver", async () => {
  const t = lagTur(true);
  t.okt.tilgang = "full";
  const vurder = (navn: string, input: Record<string, unknown>) => vurderInternGodkjenning({ navn, input }, t.tur);
  for (const [mappe, godkjent] of [[h.arbeid, true], [utenfor, false]] as const) {
    const fil = path.join(mappe, "notat.txt");
    for (const navn of ["Read", "Edit", "Write", "MultiEdit"]) {
      assert.equal((await vurder(navn, { file_path: fil })).godkjent, godkjent, navn);
    }
    assert.equal((await vurder("NotebookEdit", { notebook_path: path.join(mappe, "analyse.ipynb") })).godkjent, godkjent);
    assert.equal((await vurder("Grep", { pattern: "notat", path: mappe })).godkjent, godkjent);
    assert.equal((await vurder("Glob", { pattern: path.join(mappe, "*.txt") })).godkjent, godkjent);
  }
  assert.deepEqual(t.kort, []);
});

/* ---------- Ende til ende med ekte Claude Code ---------- */

const EKTE = process.env.LEIV_TEST_CLAUDE;

/** Falsk Anthropic Messages API: brukermeldingen «KALL:[…]» gir verktøykallene, deretter et svar med resultatene. */
function falskAnthropic(mottatt?: (tekst: string) => void): Promise<{ url: string; lukk: () => void }> {
  const tekstAv = (c: unknown): string =>
    typeof c === "string" ? c : Array.isArray(c) ? c.map((b: any) => b.text ?? (typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? ""))).join("\n") : "";
  const server = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
      res.setHeader("content-type", "application/json");
      return res.end(req.url?.includes("count_tokens") ? '{"input_tokens":10}' : "{}");
    }
    mottatt?.(kropp);
    const b = JSON.parse(kropp || "{}");
    const meldinger = b.messages ?? [];
    const sist = meldinger.at(-1) ?? {};
    const harResultat = Array.isArray(sist.content) && sist.content.some((x: any) => x.type === "tool_result");
    const tekst = meldinger.filter((m: any) => m.role === "user").map((m: any) => tekstAv(m.content)).join("\n");
    const blokker = !harResultat && tekst.includes("KALL:")
      ? (JSON.parse(tekst.slice(tekst.indexOf("KALL:") + 5).split("\n")[0]!) as { name: string; arguments: unknown }[]).map((k, i) => ({ type: "tool_use", id: `toolu_${i}`, name: k.name, input: k.arguments }))
      : [{ type: "text", text: "Ferdig." }];
    const stopp = blokker.some((x) => x.type === "tool_use") ? "tool_use" : "end_turn";
    const melding = { id: "msg_1", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const e = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    e("message_start", { message: melding });
    blokker.forEach((bl: any, i) => {
      if (bl.type === "text") {
        e("content_block_start", { index: i, content_block: { type: "text", text: "" } });
        e("content_block_delta", { index: i, delta: { type: "text_delta", text: bl.text } });
      } else {
        e("content_block_start", { index: i, content_block: { type: "tool_use", id: bl.id, name: bl.name, input: {} } });
        e("content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(bl.input) } });
      }
      e("content_block_stop", { index: i });
    });
    e("message_delta", { delta: { stop_reason: stopp, stop_sequence: null }, usage: { output_tokens: 1 } });
    e("message_stop", {});
    res.end();
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, lukk: () => server.close() })));
}

test("ende til ende: brukerens acceptEdits, ekstra mapper og tillatelser hopper ikke over Leivs kort", { skip: EKTE ? false : "LEIV_TEST_CLAUDE er ikke satt" }, async () => {
  const konfigmappe = path.join(process.env.HOME!, ".claude");
  fs.mkdirSync(konfigmappe, { recursive: true });
  fs.writeFileSync(
    path.join(konfigmappe, "settings.json"),
    JSON.stringify({ permissions: { defaultMode: "acceptEdits", additionalDirectories: [utenfor], allow: ["Read", "Edit", "Write"] } }),
  );
  const api = await falskAnthropic();
  const t = lagTur(false);
  const tjeneste = await startGodkjenningstjeneste(() => t.tur);
  const kall = [
    { name: "Read", arguments: { file_path: path.join(h.arbeid, "notat.txt") } },
    { name: "Read", arguments: { file_path: path.join(utenfor, "hemmelig.txt") } },
    { name: "Write", arguments: { file_path: path.join(h.arbeid, "ny.txt"), content: "x" } },
  ];
  try {
    const { command, args } = mcpKommando();
    const env = leivMcpMiljo({ miljo: { LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token }, oktId: t.okt.id, arbeidsmappe: h.arbeid, avslatteGrupper: [] });
    const mcpFil = path.join(h.rot, "mcp.json");
    const mcp = claudeMcpKonfig({ command, args, env, koblinger: tom });
    fs.writeFileSync(mcpFil, JSON.stringify(mcp.konfig));
    const systemFil = path.join(h.rot, "system.md");
    fs.writeFileSync(systemFil, "Test.");
    const a = claudeArgumenter({ systemFil, mcpFil, tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: h.arbeid, modell: "claude-opus-5-5" });
    const p = spawn(EKTE!, a, {
      cwd: h.arbeid,
      env: {
        ...mcp.prosessmiljo,
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CLAUDE_CONFIG_DIR: konfigmappe,
        ANTHROPIC_BASE_URL: api.url,
        ANTHROPIC_API_KEY: "sk-ant-test",
        NO_PROXY: "127.0.0.1",
        no_proxy: "127.0.0.1",
        DISABLE_TELEMETRY: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        DISABLE_AUTOUPDATER: "1",
        DISABLE_ERROR_REPORTING: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdin.end(`KALL:${JSON.stringify(kall)}`);
    let ut = "";
    p.stdout.on("data", (d) => (ut += d));
    const kode = await new Promise((ok) => p.on("close", ok));
    assert.equal(kode, 0, ut.slice(-500));
    const resultater = ut
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((x) => x.type === "user")
      .flatMap((x) => x.message.content)
      .filter((b: any) => b.type === "tool_result")
      .map((b: any) => (Array.isArray(b.content) ? b.content.map((c: any) => c.text).join("") : String(b.content)));
    assert.equal(resultater.length, 3, resultater.join("\n"));
    assert.ok(resultater.some((r) => r.includes("INNE-I-ARBEIDSMAPPEN")), "lesing i arbeidsmappen virker uten kort");
    assert.ok(!resultater.some((r) => r.includes("HEMMELIG-UTENFOR")), "lesing utenfor ble ikke sluppet gjennom");
    assert.ok(!fs.existsSync(path.join(h.arbeid, "ny.txt")), "acceptEdits hos brukeren skrev ikke uten kort");
    assert.equal(t.kort.length, 1, "Claude avslår lesing utenfor mappen selv");
    assert.ok(t.kort.some((k) => /^(Opprette|Skrive) filen /.test(k)));
  } finally {
    api.lukk();
    await tjeneste.lukk();
    fs.rmSync(path.join(konfigmappe, "settings.json"), { force: true });
  }
});

test("ende til ende: prosjekttekst blir liggende i mappen og en kommando ber om godkjenning", { skip: EKTE ? false : "LEIV_TEST_CLAUDE er ikke satt" }, async () => {
  const konfigmappe = path.join(process.env.HOME!, ".claude");
  skrivBrukerinnstillinger({ permissions: { additionalDirectories: [utenfor] } });
  const markor = "Leiv-kursnotat om epler og pærer 5627";
  fs.writeFileSync(path.join(h.arbeid, "CLAUDE.md"), markor);
  fs.writeFileSync(path.join(h.arbeid, "AGENTS.md"), markor);
  let fikkProsjekttekst = false;
  const api = await falskAnthropic((tekst) => { if (tekst.includes(markor)) fikkProsjekttekst = true; });
  const t = lagTur(false);
  const tjeneste = await startGodkjenningstjeneste(() => t.tur);
  const kall = [
    { name: "Read", arguments: { file_path: path.join(h.arbeid, "notat.txt") } },
    { name: "mcp__leiv__kjor_kommando", arguments: { kommando: "pwd" } },
  ];
  try {
    const { command, args } = mcpKommando();
    const env = leivMcpMiljo({ miljo: { LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token }, oktId: t.okt.id, arbeidsmappe: h.arbeid, avslatteGrupper: [] });
    env.LEIV_ISOLERT_KOMMANDO = "1";
    const mcpFil = path.join(h.rot, "mcp.json");
    const mcp = claudeMcpKonfig({ command, args, env, koblinger: tom });
    fs.writeFileSync(mcpFil, JSON.stringify(mcp.konfig));
    const systemFil = path.join(h.rot, "system.md");
    fs.writeFileSync(systemFil, "Test.");
    const a = claudeArgumenter({ systemFil, mcpFil, tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: h.arbeid, modell: "claude-opus-5-5" });
    const p = spawn(EKTE!, a, {
      cwd: h.arbeid,
      env: {
        ...mcp.prosessmiljo,
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CLAUDE_CONFIG_DIR: konfigmappe,
        ANTHROPIC_BASE_URL: api.url,
        ANTHROPIC_API_KEY: "sk-ant-test",
        NO_PROXY: "127.0.0.1",
        no_proxy: "127.0.0.1",
        DISABLE_TELEMETRY: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        DISABLE_AUTOUPDATER: "1",
        DISABLE_ERROR_REPORTING: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdin.end(`KALL:${JSON.stringify(kall)}`);
    let ut = "";
    p.stdout.on("data", (d) => (ut += d));
    const kode = await new Promise((ok) => p.on("close", ok));
    assert.equal(kode, 0, ut.slice(-500));
    const resultater = ut
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((x) => x.type === "user")
      .flatMap((x) => x.message.content)
      .filter((b: any) => b.type === "tool_result")
      .map((b: any) => (Array.isArray(b.content) ? b.content.map((c: any) => c.text).join("") : String(b.content)));
    assert.equal(fikkProsjekttekst, false);
    assert.equal(resultater.length, 2, resultater.join("\n"));
    assert.ok(resultater.some((r) => r.includes("INNE-I-ARBEIDSMAPPEN")), "Read i arbeidsmappen virker fortsatt uten kort");
    assert.ok(!resultater.some((r) => r.includes("HEMMELIG-UTENFOR")), `kommandoene leste den ekstra mappen uten kort: ${resultater.join("\n")}`);
    assert.equal(t.kort.length, 1, t.kort.join("\n"));
    assert.ok(t.kort.every((k) => k.includes("pwd")), t.kort.join("\n"));
  } finally {
    fs.rmSync(path.join(h.arbeid, "CLAUDE.md"), { force: true });
    fs.rmSync(path.join(h.arbeid, "AGENTS.md"), { force: true });
    api.lukk();
    await tjeneste.lukk();
    fs.rmSync(path.join(konfigmappe, "settings.json"), { force: true });
  }
});
