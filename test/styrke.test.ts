/**
 * Styrke og Ultracode:
 * - Tabellen i src/styrke.ts for alle modellene, `klippStyrke`, `tilLeverandor`, `valgtStyrke`, `styrkeFraOllama`,
 *   `styrkeFraOpenRouter` og skriptleseren for `Workflow` (serveren og grensesnittet gir det samme).
 * - Claude Code: `--effort`, nøyaktig én `--settings` med `permissions` og `ultracode`, `ultracode: false` uten valg og i
 *   planlagte oppgaver, `CLAUDE_CODE_EFFORT_LEVEL` fjernes når Leiv setter styrken, og arbeidsflyten vises som status.
 * - Codex: `-c model_reasoning_effort="low"` som standard for GPT-6.2 Sol, `"ultra"` med Ultra, ingenting for en ukjent modell.
 * - Anthropic API: `output_config.effort` er `high` uten valg og `max` med «Maks».
 * - OpenAI-kompatible (falsk tjener): `reasoning_effort` bare med valg, `reasoning.effort` for OpenRouter, Ollama som ikke kan
 *   tenke (nytt forsøk uten, én statuslinje), og Mistral med `content` som liste.
 * - Rutene: POST og PATCH /api/okter, PATCH /api/modeller/:id, planlagte oppgaver og modellkatalogen.
 * - Godkjenningen og verktøylinjen for `Workflow`.
 * Falske «claude» og «codex» først i PATH, falske tjenere på 127.0.0.1. Ingen nettverk utenfor maskinen.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-styrke-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const bin = path.join(rot, "bin");
const logg = path.join(rot, "kall.jsonl");
for (const m of [hjem, arbeid, bin]) fs.mkdirSync(m, { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "CLAUDE_CODE_DISABLE_WORKFLOWS", "LEIV_SKRIVEBORD"]) delete process.env[n];
// Brukerens eget valg i skallet: skal ikke gå foran styrken Leiv sender.
process.env.CLAUDE_CODE_EFFORT_LEVEL = "low";

const FELLES = `
const fs = require("node:fs");
const args = process.argv.slice(2);
let inn = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (inn += d));
const ut = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const loggKall = (agent) => fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ agent, args, inn, effortMiljo: process.env.CLAUDE_CODE_EFFORT_LEVEL ?? null }) + "\\n");
`;

/** Falsk Claude Code. «ARBEIDSFLYT» i meldingen gir en arbeidsflyt slik Claude Code 2.1.333 sender den. */
const CLAUDE = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("2.1.400 (Claude Code)\\n"); process.exit(0); }
if (args[0] === "auth" && args[1] === "status") { process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" })); process.exit(0); }
process.stdin.on("end", () => {
  loggKall("claude");
  const modell = args.includes("--model") ? args[args.indexOf("--model") + 1] : "claude-opus-5-5";
  ut({ type: "system", subtype: "init", session_id: "sesjon-1", model: modell, apiKeySource: "none" });
  if (inn.includes("ARBEIDSFLYT")) {
    const skript = "export const meta = {\\n  name: 'hent-frister',\\n  description: 'Les tre notater og kontroller fristene',\\n  phases: [{ title: 'Les' }, { title: 'Verifiser' }],\\n}\\nphase('Les')";
    ut({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_flyt", name: "Workflow", input: { script: skript } }] }, parent_tool_use_id: null });
    ut({ type: "system", subtype: "task_started", task_id: "t1", task_type: "local_workflow", workflow_name: "hent-frister", description: "Les tre notater og kontroller fristene" });
    ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_flyt", content: "Workflow launched in background. Task ID: t1" }] }, parent_tool_use_id: null });
    ut({ type: "assistant", message: { content: [{ type: "text", text: "Arbeidsflyten er i gang." }] }, parent_tool_use_id: null });
    ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "sesjon-1", num_turns: 3 });
    ut({ type: "system", subtype: "task_progress", task_id: "t1", description: "Les: les:notat-a.txt" });
    ut({ type: "system", subtype: "task_progress", task_id: "t1", description: "Les: les:notat-a.txt" });
    ut({ type: "system", subtype: "task_progress", task_id: "annen", description: "Ikke en arbeidsflyt" });
    ut({ type: "system", subtype: "task_progress", task_id: "t1", description: "Verifiser: verifiser" });
    ut({ type: "system", subtype: "task_notification", task_id: "t1", status: "completed" });
    ut({ type: "assistant", message: { content: [{ type: "text", text: "Tre frister." }] }, parent_tool_use_id: null });
    ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "sesjon-1", num_turns: 4 });
    return;
  }
  ut({ type: "assistant", message: { content: [{ type: "text", text: "Svar." }] }, parent_tool_use_id: null });
  ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "sesjon-1" });
});
`;
const CODEX = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("codex-cli 0.172.0\\n"); process.exit(0); }
if (args[0] === "login" && args[1] === "status") { process.stderr.write("Logged in using ChatGPT\\n"); process.exit(0); }
if (args[0] === "app-server") process.exit(1);
process.stdin.on("end", () => {
  loggKall("codex");
  ut({ type: "thread.started", thread_id: "tråd-1" });
  ut({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "Svar." } });
  ut({ type: "turn.completed" });
});
`;
fs.writeFileSync(path.join(bin, "claude"), CLAUDE, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "codex"), CODEX, { mode: 0o755 });
process.env.PATH = [bin, "/usr/bin", "/bin"].join(path.delimiter);
process.env.HOME = path.join(rot, "brukerhjem");
fs.mkdirSync(process.env.HOME, { recursive: true });

/* ---------- Falske tjenere: OpenAI-kompatibel og Ollama, og Anthropic ---------- */
const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
const kropper: { sti: string; kropp: any }[] = [];
const les = (req: http.IncomingMessage) =>
  new Promise<string>((r) => {
    let t = "";
    req.on("data", (d) => (t += d));
    req.on("end", () => r(t));
  });
const sse = (res: http.ServerResponse, biter: unknown[]) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const b of biter) res.write(`data: ${JSON.stringify(b)}\n\n`);
  res.end("data: [DONE]\n\n");
};
const tjener = http.createServer(async (req, res) => {
  const tekst = await les(req);
  const kropp = tekst ? JSON.parse(tekst) : {};
  kropper.push({ sti: req.url ?? "", kropp });
  if (req.url === "/api/tags") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ models: [{ name: "qwen3:1.7b", digest: "a1", capabilities: ["completion", "tools", "thinking"] }, { name: "gpt-oss:20b", digest: "b2" }, { name: "rar:1b", digest: "c3" }, { name: BOREALIS, digest: "d4" }] }));
  }
  if (req.url === "/api/show") {
    res.writeHead(200, { "content-type": "application/json" });
    const vis: Record<string, unknown> = {
      "qwen3:1.7b": { capabilities: ["completion", "tools", "thinking"], thinking: { values: [false, true], default: true } },
      "gpt-oss:20b": { capabilities: ["completion", "tools", "thinking"], thinking: { values: ["low", "medium", "high"], default: "medium" } },
      // Sier at den kan tenke, men svarer «does not support thinking» (som NB Borealis).
      "rar:1b": { capabilities: ["completion", "tools"], thinking: { values: [false, true], default: false } },
      [BOREALIS]: { capabilities: ["completion", "vision"] },
    };
    return res.end(JSON.stringify(vis[kropp.model] ?? {}));
  }
  if (req.url === "/v1/chat/completions") {
    if (kropp.model === "rar:1b:local" && kropp.reasoning_effort) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { message: `"${kropp.model}" does not support thinking` } }));
    }
    if (kropp.model === "mistral-liste") {
      return sse(res, [
        { choices: [{ delta: { content: [{ type: "thinking", thinking: [{ type: "text", text: "Tenker på februar." }] }] } }] },
        { choices: [{ delta: { content: [{ type: "text", text: "Februar har " }, { type: "text", text: "29 dager." }] } }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
      ]);
    }
    return sse(res, [{ choices: [{ delta: { content: "Hei." } }] }, { choices: [{ delta: {}, finish_reason: "stop" }] }]);
  }
  if (req.url?.startsWith("/v1/messages")) {
    // Anthropic Messages API (strømming), så kortt som SDK-en godtar.
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: unknown) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`);
    send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: kropp.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } });
    send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Hei." } });
    send("content_block_stop", { index: 0 });
    send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } });
    send("message_stop", {});
    return res.end();
  }
  res.writeHead(404).end();
});
await new Promise<void>((r) => tjener.listen(0, "127.0.0.1", () => r()));
const tjenerUrl = `http://127.0.0.1:${(tjener.address() as { port: number }).port}`;
process.env.OLLAMA_HOST = tjenerUrl;
process.env.ANTHROPIC_BASE_URL = tjenerUrl;
process.env.LEIV_TEST_ANTHROPIC = "falsk-nokkel";

const S = await import("../src/styrke.ts");
const { lesArbeidsflyt: lesArbeidsflytUi, arbeidsflytForhandsvisning, beskriv, handling, medMappe, stegTekst } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
const { claudeArgumenter, arbeidsflytstatus, codexStyrke, CLAUDE_SPOR_ALLTID } = await import("../src/leverandorer/ekstern.ts");
/** «Spør først»: Claude Code spør Leiv om lesing og filendringer (test/claude-code-sporsmal.test.ts). */
// I «Spør først» går også kommandoene via Leiv.
const SPOR = { claudeMdExcludes: ["**"], permissions: { ask: [...CLAUDE_SPOR_ALLTID, "Bash", "PowerShell", "Monitor", "WebFetch", "WebSearch"] } };
const { claudeMiljo } = await import("../src/agenter/miljo.ts");
const { anthropicStyrke } = await import("../src/leverandorer/anthropic.ts");
const { lagOpenAIKlient, innholdsbiter, glemUtenTenking } = await import("../src/leverandorer/openai.ts");
const { beskrivHandling } = await import("../src/agent/interngodkjenning.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { oppdaterKonfig, lesKonfig } = await import("../src/konfig.ts");
const { styrkeinfoFor, tomOllamaBuffer } = await import("../src/modellkatalog.ts");
const { startServer } = await import("../src/server.ts");

const UTEN_SH = process.platform === "win32";

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = arbeid;
    k.borealis.ollamaUrl = tjenerUrl;
    k.modeller = [
      { id: "cc", navn: "Claude Opus 5.5 (abonnement)", type: "claude-code", tilbyder: "claude-abonnement", modell: "claude-opus-5-5" },
      { id: "cc-gml", navn: "Claude Haiku 4.5 (abonnement)", type: "claude-code", tilbyder: "claude-abonnement", modell: "claude-haiku-4-5" },
      { id: "cx", navn: "GPT-6.2 Sol (abonnement)", type: "codex", tilbyder: "chatgpt-abonnement", modell: "gpt-6.2-sol" },
      { id: "cx-ukjent", navn: "GPT-9 (abonnement)", type: "codex", tilbyder: "chatgpt-abonnement", modell: "gpt-9" },
      { id: "an", navn: "Claude Sonnet 5.5 (API)", type: "anthropic", tilbyder: "anthropic", modell: "claude-sonnet-5-5", apiNokkelEnv: "LEIV_TEST_ANTHROPIC" },
      { id: "qwen", navn: "Qwen3 1.7b (lokal)", type: "ollama", tilbyder: "ollama", modell: "qwen3:1.7b" },
      { id: "oss", navn: "Gpt Oss 20b (lokal)", type: "ollama", tilbyder: "ollama", modell: "gpt-oss:20b" },
      { id: "rar", navn: "Rar 1b (lokal)", type: "ollama", tilbyder: "ollama", modell: "rar:1b" },
      { id: "bor", navn: "NB Borealis 4B (lokal)", type: "ollama", tilbyder: "borealis", modell: BOREALIS },
    ];
    k.standardModell = "cc";
  });
});
after(async () => {
  await new Promise<void>((r) => tjener.close(() => r()));
  fs.rmSync(rot, { recursive: true, force: true });
});

const kall = (): any[] => (fs.existsSync(logg) ? fs.readFileSync(logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" });
async function tur(okt: ReturnType<typeof nyOkt>, tekst: string, planlagt?: { tillatelser: "les" | "skriv" | "full"; navn: string }, modellId?: string) {
  const hendelser: any[] = [];
  const fra = kall().length;
  const kfra = kropper.length;
  let feil: unknown;
  try {
    await kjorTur({ okt, tekst, emit: (h) => hendelser.push(h), signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => false }, planlagt, ...(modellId ? { modellId } : {}) });
  } catch (e) {
    feil = e;
  }
  return { hendelser, feil, kall: kall().slice(fra), kropper: kropper.slice(kfra) };
}
const verdi = (a: string[], flagg: string) => (a.includes(flagg) ? a[a.indexOf(flagg) + 1] : undefined);
const statuser = (h: any[]) => h.filter((x) => x.type === "status").map((x) => x.tekst as string);

/* =====================================================================
   src/styrke.ts
   ===================================================================== */

test("tabellen har nivåene, standarden og Ultracode eller Ultra for alle modellene i 3.2", () => {
  const T = ["lav", "middels", "hoy", "ekstra-hoy", "maks"];
  const sjekk = (tilbyder: any, modeller: string[], nivaer: string[], standard?: string, ultra?: string) => {
    for (const m of modeller) {
      const i = S.FASTE_STYRKER[tilbyder as keyof typeof S.FASTE_STYRKER]?.[m];
      assert.ok(i, `${tilbyder}/${m}`);
      assert.deepEqual(i.nivaer, nivaer, `${tilbyder}/${m}`);
      assert.equal(i.standard, standard, `${tilbyder}/${m} standard`);
      assert.equal(i.ultra, ultra, `${tilbyder}/${m} ultra`);
    }
  };
  const CLAUDE = ["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5"];
  sjekk("claude-abonnement", CLAUDE, T, "middels", "ultracode");
  sjekk("anthropic", CLAUDE, T, "hoy");
  sjekk("chatgpt-abonnement", ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6.1-terra"], T, "lav", "ultra");
  sjekk("chatgpt-abonnement", ["gpt-6-luna"], T, "middels");
  sjekk("openai", ["gpt-6.2-sol", "gpt-6.2-astra"], T);
  sjekk("openai", ["gpt-6.1-terra", "gpt-6-luna"], ["av", ...T], "middels");
  sjekk("gemini", ["gemini-4-hydrogen", "gemini-4-neon"], ["lav", "middels", "hoy", "ekstra-hoy"], "hoy");
  sjekk("gemini", ["gemini-4-argon", "gemini-4-carbon"], ["lav", "middels", "hoy"], "middels");
  sjekk("gemini", ["gemini-3.5-flash-lite"], ["lav", "middels", "hoy"]);
  sjekk("mistral", ["mistral-medium-latest", "mistral-small-latest"], ["av", "pa"]);
  for (const t of ["borealis", "lmstudio", "egendefinert", "ollama", "openrouter"] as const) assert.equal(S.FASTE_STYRKER[t], undefined, t);
  assert.equal(S.fastStyrke("claude-abonnement", "claude-haiku-4-5"), undefined, "modeller Leiv ikke kjenner, har ingen styrke");
  // Uten arbeidsflyter i Claude Code: ingen Ultracode.
  assert.equal(S.fastStyrke("claude-abonnement", "claude-opus-5-5", { utenUltracode: true })?.ultra, undefined);
  assert.equal(S.arbeidsflyterAv({ CLAUDE_CODE_DISABLE_WORKFLOWS: "1" }), true);
  assert.equal(S.arbeidsflyterAv({ CLAUDE_CODE_DISABLE_WORKFLOWS: "0" }), false);
  assert.equal(S.arbeidsflyterAv({}), false);
});

test("klippStyrke: nivået modellen har, «Av» og «På», og nærmeste lavere nivå (som xhigh → high i Claude Code)", () => {
  const trinn = { nivaer: ["lav", "middels", "hoy", "maks"] as any, standard: "hoy" as const };
  assert.equal(S.klippStyrke(undefined, trinn), undefined);
  assert.equal(S.klippStyrke("hoy", trinn), "hoy");
  assert.equal(S.klippStyrke("ekstra-hoy", trinn), "hoy", "ekstra høy uten xhigh blir høy (Opus 4.6)");
  assert.equal(S.klippStyrke("av", trinn), "lav", "«Av» uten «Av» blir det laveste nivået");
  assert.equal(S.klippStyrke("pa", trinn), undefined, "«På» for en modell med trinn gir ingenting, så modellens standard gjelder");
  assert.equal(S.klippStyrke("pa", { nivaer: ["lav", "middels"] }), undefined);
  const gemini = { nivaer: ["lav", "middels", "hoy"] as any };
  assert.equal(S.klippStyrke("maks", gemini), "hoy");
  assert.equal(S.klippStyrke("ekstra-hoy", gemini), "hoy");
  const hoyOgOpp = { nivaer: ["hoy", "maks"] as any };
  assert.equal(S.klippStyrke("lav", hoyOgOpp), "hoy", "finnes ikke noe lavere, brukes det laveste");
  const avPa = { nivaer: ["av", "pa"] as any };
  assert.equal(S.klippStyrke("av", avPa), "av");
  for (const s of ["pa", "lav", "middels", "hoy", "ekstra-hoy", "maks"] as const) assert.equal(S.klippStyrke(s, avPa), "pa", s);
  const terra = S.FASTE_STYRKER.openai!["gpt-6.1-terra"]!;
  assert.equal(S.klippStyrke("av", terra), "av");
  assert.equal(S.klippStyrke("pa", terra), undefined);
  assert.equal(S.klippStyrke("hoy", { nivaer: [] }), undefined);
});

test("tilLeverandor og valgtStyrke: standarden sendes bare til Claude Code, Codex og Anthropic API", () => {
  const ord = Object.fromEntries(S.STYRKER.map((s) => [s, S.tilLeverandor(s, "ollama")]));
  assert.deepEqual(ord, { av: "none", pa: "high", lav: "low", middels: "medium", hoy: "high", "ekstra-hoy": "xhigh", maks: "max" });
  const cc = S.FASTE_STYRKER["claude-abonnement"]!["claude-opus-5-5"]!;
  assert.deepEqual(S.valgtStyrke({ info: cc, vei: "claude-code" }), { styrke: "middels", verdi: "medium" });
  assert.deepEqual(S.valgtStyrke({ okt: "maks", modell: "lav", info: cc, vei: "claude-code" }), { styrke: "maks", verdi: "max" }, "samtalen går foran modellen");
  assert.deepEqual(S.valgtStyrke({ modell: "lav", info: cc, vei: "claude-code" }), { styrke: "lav", verdi: "low" });
  assert.deepEqual(S.valgtStyrke({ info: S.FASTE_STYRKER["chatgpt-abonnement"]!["gpt-6.2-sol"], vei: "codex" }), { styrke: "lav", verdi: "low" });
  assert.deepEqual(S.valgtStyrke({ info: S.FASTE_STYRKER.anthropic!["claude-opus-5-5"], vei: "anthropic" }), { styrke: "hoy", verdi: "high" });
  assert.deepEqual(S.valgtStyrke({ info: { nivaer: ["lav", "middels"] }, vei: "anthropic" }), { styrke: "hoy", verdi: "high" }, "Anthropic API: «Høy» når standarden mangler");
  // De andre: ingenting uten valg, så tjenesten bestemmer som før.
  assert.deepEqual(S.valgtStyrke({ info: S.FASTE_STYRKER.gemini!["gemini-4-hydrogen"], vei: "gemini" }), {});
  assert.deepEqual(S.valgtStyrke({ info: S.FASTE_STYRKER.openai!["gpt-6.1-terra"], vei: "openai" }), {});
  assert.deepEqual(S.valgtStyrke({ okt: "maks", info: S.FASTE_STYRKER.gemini!["gemini-4-argon"], vei: "gemini" }), { styrke: "hoy", verdi: "high" });
  assert.deepEqual(S.valgtStyrke({ okt: "hoy", info: S.FASTE_STYRKER.mistral!["mistral-medium-latest"], vei: "mistral" }), { styrke: "pa", verdi: "high" });
  assert.deepEqual(S.valgtStyrke({ okt: "av", info: S.FASTE_STYRKER.mistral!["mistral-medium-latest"], vei: "mistral" }), { styrke: "av", verdi: "none" });
  assert.deepEqual(S.valgtStyrke({ okt: "hoy", vei: "ollama" }), {}, "uten styrkeinfo sendes ingenting");
  // «På» fra en av/på-modell (Mistral, Qwen) på en modell med trinn: standarden fra Innstillinger, så katalogens. Det samme
  // som grensesnittet markerer (gjeldendeStyrke i ui/src/styrke.ts).
  assert.deepEqual(S.valgtStyrke({ okt: "pa", modell: "hoy", info: cc, vei: "claude-code" }), { styrke: "hoy", verdi: "high" });
  assert.deepEqual(S.valgtStyrke({ okt: "pa", info: cc, vei: "claude-code" }), { styrke: "middels", verdi: "medium" });
  assert.deepEqual(S.valgtStyrke({ okt: "pa", modell: "hoy", info: S.FASTE_STYRKER.openai!["gpt-6.2-sol"], vei: "openai" }), { styrke: "hoy", verdi: "high" }, "uten katalogstandard: standarden fra Innstillinger sendes");
  assert.deepEqual(S.valgtStyrke({ okt: "pa", info: S.FASTE_STYRKER.openai!["gpt-6.2-sol"], vei: "openai" }), {});
  // Veiene.
  assert.equal(S.veiFor("claude-code", "claude-abonnement"), "claude-code");
  assert.equal(S.veiFor("openai-kompatibel", "gemini"), "gemini");
  assert.equal(S.veiFor("openai-kompatibel", "openrouter"), "openrouter");
  assert.equal(S.veiFor("openai-kompatibel", "lmstudio"), undefined);
  assert.equal(S.veiFor("ollama", "borealis"), undefined);
  assert.equal(S.veiFor("ollama", "ollama"), "ollama");
});

test("styrkeFraOllama og styrkeFraOpenRouter", () => {
  assert.deepEqual(S.styrkeFraOllama({ values: [false, true], default: true }), { nivaer: ["av", "pa"], standard: "pa" });
  assert.deepEqual(S.styrkeFraOllama({ values: [true, false], default: false }), { nivaer: ["av", "pa"], standard: "av" });
  assert.deepEqual(S.styrkeFraOllama({ values: ["high", "low", "medium"], default: "medium" }), { nivaer: ["lav", "middels", "hoy"], standard: "middels" });
  assert.deepEqual(S.styrkeFraOllama({ values: ["none", "low", "xhigh", "max", "ekstrem"] }), { nivaer: ["av", "lav", "ekstra-hoy", "maks"] }, "ukjente hoppes over");
  assert.deepEqual(S.styrkeFraOllama({ values: ["low"], default: "high" }), { nivaer: ["lav"] }, "en standard modellen ikke har, brukes ikke");
  assert.equal(S.styrkeFraOllama(undefined), undefined, "NB Borealis har ikke thinking");
  assert.equal(S.styrkeFraOllama({ values: [] }), undefined);
  assert.equal(S.styrkeFraOllama({ values: ["ukjent"] }), undefined);
  assert.equal(S.styrkeFraOllama(true), undefined);
  assert.deepEqual(S.styrkeFraOpenRouter(["tools", "reasoning", "temperature"]), { nivaer: ["lav", "middels", "hoy"] });
  assert.equal(S.styrkeFraOpenRouter(["tools"]), undefined);
  assert.equal(S.styrkeFraOpenRouter(undefined), undefined);
  assert.equal(S.erStyrke("hoy"), true);
  assert.equal(S.erStyrke("høy"), false);
  assert.equal(S.erStyrke(null), false);
});

test("skriptleseren for Workflow: beskrivelse, navn og faser, likt i serveren og i grensesnittet, uten eval", () => {
  const skript = [
    "export const meta = {",
    "  name: 'hent-frister',",
    "  description: 'Les tre notatfiler, hent ut frister (dato, hva, ansvarlig), og verifiser mot kildene',",
    "  phases: [{ title: 'Les' }, { title: \"Verifiser\" }],",
    "}",
    "const X = { name: 'ikke-meta', description: 'feil' }",
    "phase('Les')",
  ].join("\n");
  const ventet = { navn: "hent-frister", beskrivelse: "Les tre notatfiler, hent ut frister (dato, hva, ansvarlig), og verifiser mot kildene", faser: ["Les", "Verifiser"] };
  assert.deepEqual(S.lesArbeidsflyt(skript), ventet);
  assert.deepEqual(lesArbeidsflytUi(skript), ventet);
  // Fasene kan ha andre felt, og beskrivelsen kan stå etter fasene, med ` og escape-tegn.
  const annen = "export const meta = { phases: [{ title: `Finn`, detail: 'x' }, { title: 'Sjekk \\'alt\\'' }], description: `Kontroller {tallene}`, name: \"k\" }";
  assert.deepEqual(S.lesArbeidsflyt(annen), { navn: "k", beskrivelse: "Kontroller {tallene}", faser: ["Finn", "Sjekk 'alt'"] });
  assert.deepEqual(lesArbeidsflytUi(annen), S.lesArbeidsflyt(annen));
  assert.deepEqual(S.lesArbeidsflyt(undefined), { faser: [] });
  assert.deepEqual(S.lesArbeidsflyt("process.exit(1)"), { navn: undefined, beskrivelse: undefined, faser: [] });
  // Forhåndsvisningen i kortet: beskrivelsen, fasene, en tom linje og skriptet (forkortet).
  assert.equal(arbeidsflytForhandsvisning({ script: skript }).split("\n\n")[0], `${ventet.beskrivelse}\nFaser: Les · Verifiser`);
  assert.ok(arbeidsflytForhandsvisning({ script: skript }).endsWith("phase('Les')"));
  assert.ok(arbeidsflytForhandsvisning({ script: "x".repeat(7000) }).endsWith("…"));
});

test("godkjenningen og verktøylinjen for Workflow: «Starte en arbeidsflyt»", () => {
  const input = { script: "export const meta = { name: 'a', description: 'Kontroller tallene i seks kapitler', phases: [] }" };
  assert.equal(beskrivHandling("Workflow", input), "Starte en arbeidsflyt: Kontroller tallene i seks kapitler");
  assert.equal(beskrivHandling("Workflow", { script: "phase('x')" }), "Starte en arbeidsflyt");
  assert.equal(beskrivHandling("Workflow", {}), "Starte en arbeidsflyt");
  assert.deepEqual(beskriv({ navn: "Workflow", input }), { pagar: "Starter en arbeidsflyt", ferdig: "Startet en arbeidsflyt" });
  const h = handling({ navn: "Workflow", input });
  assert.deepEqual(h, { type: "annet", setning: "Starte en arbeidsflyt" });
  assert.equal(`${medMappe(h)}?`, "Starte en arbeidsflyt?");
  assert.equal(stegTekst({ id: "1", navn: "Workflow", input, resultat: "Workflow launched" }, false, []), "Startet en arbeidsflyt");
  assert.equal(stegTekst({ id: "1", navn: "Workflow", input }, true, []), "Starter en arbeidsflyt");
  assert.equal(stegTekst({ id: "1", navn: "Workflow", input, feil: true, resultat: "Brukeren avslo handlingen." }, false, []), "Avslått: starte en arbeidsflyt");
  // Et koblingsverktøy som heter Workflow, er ikke Claude Codes arbeidsflyt.
  assert.equal(handling({ navn: "mcp__jira__Workflow", input: {} }).setning, "Bruke Workflow");
});

test("arbeidsflytstatus: bare arbeidsflyter, og «ferdig» eller «stoppet» til slutt", () => {
  const sett = new Set<string>();
  assert.equal(arbeidsflytstatus({ subtype: "task_started", task_id: "b", task_type: "local_bash", description: "npm test" }, sett), undefined);
  assert.equal(arbeidsflytstatus({ subtype: "task_started", task_id: "t", task_type: "local_workflow", description: "Les  notatene" }, sett), "Arbeidsflyt: Les notatene …");
  assert.equal(arbeidsflytstatus({ subtype: "task_progress", task_id: "t", description: "Les: les:a.txt" }, sett), "Arbeidsflyt: Les …", "bare fasen, ikke agentens interne navn");
  assert.equal(arbeidsflytstatus({ subtype: "task_progress", task_id: "t", description: "Kontroller alt" }, sett), "Arbeidsflyt: Kontroller alt …");
  assert.equal(arbeidsflytstatus({ subtype: "task_progress", task_id: "t", description: ": les:a.txt" }, sett), "Arbeidsflyt: : les:a.txt …", "uten fase: hele beskrivelsen");
  assert.equal(arbeidsflytstatus({ subtype: "task_progress", task_id: "b", description: "npm test" }, sett), undefined);
  assert.equal(arbeidsflytstatus({ subtype: "task_notification", task_id: "t", status: "completed" }, sett), "Arbeidsflyten er ferdig");
  arbeidsflytstatus({ subtype: "task_started", task_id: "u", task_type: "local_workflow", description: "x" }, sett);
  assert.equal(arbeidsflytstatus({ subtype: "task_notification", task_id: "u", status: "failed" }, sett), "Arbeidsflyten stoppet");
  assert.equal(sett.size, 0);
  assert.equal(S.styrketillegg({ styrke: "hoy" }), " · Styrke: Høy");
  assert.equal(S.styrketillegg({ styrke: "hoy", ultra: "ultracode" }), " · Styrke: Høy · Ultracode på");
  assert.equal(S.styrketillegg({ styrke: "maks", ultra: "ultra" }), " · Ultra på");
  assert.equal(S.styrketillegg({}), "");
});

/* =====================================================================
   Claude Code, Codex og Anthropic
   ===================================================================== */

test("claudeArgumenter: --effort, nøyaktig én --settings med permissions og ultracode, aldri Ultracode i planlagte oppgaver", () => {
  const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  const a = (v: Partial<Parameters<typeof claudeArgumenter>[0]>) =>
    claudeArgumenter({ systemFil: "/tmp/s.md", mcpFil: "/tmp/m.json", tilgang: "spor-forst", avslatteGrupper: [], koblinger: tom, planlagt: false, arbeidsmappe: arbeid, ...v });
  const hoy = a({ effort: "high", ultracode: true });
  assert.equal(verdi(hoy, "--effort"), "high");
  assert.equal(hoy.filter((x) => x === "--settings").length, 1);
  assert.deepEqual(JSON.parse(verdi(hoy, "--settings")!), { ...SPOR, ultracode: true });
  assert.ok(!hoy.includes("ultracode"), "aldri --effort ultracode (det setter styrken til xhigh)");
  // Planlagt: permissions og ultracode i samme --settings, og ultracode er alltid av.
  const planlagt = a({ effort: "low", ultracode: true, planlagt: true, tillatelser: "skriv" });
  assert.equal(planlagt.filter((x) => x === "--settings").length, 1);
  assert.deepEqual(JSON.parse(verdi(planlagt, "--settings")!), { claudeMdExcludes: ["**"], permissions: { ask: [...CLAUDE_SPOR_ALLTID, "Bash", "PowerShell", "Monitor", "WebFetch", "WebSearch"] }, ultracode: false });
  // Uten valg: ultracode: false står (brukerens ~/.claude/settings.json slår ikke gjennom), og ingen --effort.
  const uten = a({});
  assert.deepEqual(JSON.parse(verdi(uten, "--settings")!), { ...SPOR, ultracode: false });
  assert.ok(!uten.includes("--effort"));
});

test("claudeMiljo: CLAUDE_CODE_EFFORT_LEVEL fjernes når Leiv setter styrken, og står ellers", () => {
  const env = { CLAUDE_CODE_EFFORT_LEVEL: "high", PATH: "/usr/bin" };
  assert.equal(claudeMiljo({ styrke: true }, env).CLAUDE_CODE_EFFORT_LEVEL, undefined);
  assert.equal(claudeMiljo({}, env).CLAUDE_CODE_EFFORT_LEVEL, "high");
  assert.equal(claudeMiljo({ styrke: false }, env).CLAUDE_CODE_EFFORT_LEVEL, "high");
});

test("codexStyrke og anthropicStyrke", () => {
  assert.deepEqual(codexStyrke({ styrke: "lav", verdi: "low" }, false), ['model_reasoning_effort="low"']);
  assert.deepEqual(codexStyrke({ styrke: "lav", verdi: "low", ultra: true }, false), ['model_reasoning_effort="ultra"']);
  assert.deepEqual(codexStyrke({ styrke: "lav", verdi: "low", ultra: true }, true), ['model_reasoning_effort="low"'], "aldri Ultra i planlagte oppgaver");
  assert.deepEqual(codexStyrke({}, false), []);
  assert.equal(anthropicStyrke(undefined), "high");
  assert.equal(anthropicStyrke("max"), "max");
  assert.equal(anthropicStyrke("none"), "low", "aldri «Av» til Anthropic API");
  assert.equal(anthropicStyrke("ultra"), "high");
});

test("Claude Code gjennom agentløkken: standard «Middels», samtalens styrke, Ultracode og arbeidsflyten som status", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const forste = await tur(okt, "Hei");
  assert.equal(forste.feil, undefined, String(forste.feil));
  const k1 = forste.kall[0];
  assert.equal(verdi(k1.args, "--effort"), "medium", "standarden for Claude-abonnementet sendes");
  assert.deepEqual(JSON.parse(verdi(k1.args, "--settings")!), { ...SPOR, ultracode: false });
  assert.equal(k1.effortMiljo, null, "CLAUDE_CODE_EFFORT_LEVEL går ikke foran --effort");
  assert.ok(statuser(forste.hendelser).includes(`Claude Code med Claude Opus 5.5 jobber i ${arbeid} · Styrke: Middels`), statuser(forste.hendelser).join("\n"));

  okt.styrke = "hoy";
  okt.ultra = true;
  const andre = await tur(okt, "ARBEIDSFLYT nå");
  assert.equal(andre.feil, undefined, String(andre.feil));
  const k2 = andre.kall[0];
  assert.equal(verdi(k2.args, "--effort"), "high");
  assert.equal(k2.args.filter((x: string) => x === "--settings").length, 1);
  assert.deepEqual(JSON.parse(verdi(k2.args, "--settings")!), { ...SPOR, ultracode: true });
  const s = statuser(andre.hendelser);
  assert.ok(s.includes(`Claude Code med Claude Opus 5.5 jobber i ${arbeid} · Styrke: Høy · Ultracode på`), s.join("\n"));
  assert.deepEqual(s.filter((x) => x.startsWith("Arbeidsflyt")), [
    "Arbeidsflyt: Les tre notater og kontroller fristene …",
    "Arbeidsflyt: Les …",
    "Arbeidsflyt: Verifiser …",
    "Arbeidsflyten er ferdig",
  ]);
  // To `result` i samme prosess: turen er ferdig først når prosessen avslutter, og hele svaret er med. Teksten fra de to
  // meldingene strømmer med et avsnittsskille mellom (grensesnittet slår sammen tekst som kommer etter hverandre).
  assert.equal(andre.hendelser.filter((h) => h.type === "tekst").map((h) => h.tekst).join(""), "Arbeidsflyten er i gang.\n\nTre frister.");
  const svar = okt.meldinger.at(-1)!;
  assert.match(JSON.stringify(svar.blokker), /Arbeidsflyten er i gang\.[\s\S]*Tre frister\./);
  assert.ok(svar.blokker.some((b) => b.type === "verktoykall" && b.navn === "Workflow"));

  // Planlagt: samme økt, men aldri Ultracode.
  const planlagt = await tur(okt, "Planlagt", { tillatelser: "les", navn: "Hver dag" });
  assert.deepEqual(JSON.parse(verdi(planlagt.kall[0].args, "--settings")!), { claudeMdExcludes: ["**"], permissions: { ask: [...CLAUDE_SPOR_ALLTID, "Bash", "PowerShell", "Monitor", "WebFetch", "WebSearch"] }, ultracode: false });
  assert.ok(!statuser(planlagt.hendelser).some((x) => /Ultracode/.test(x)));
});

test("Claude Code uten styrkeinfo: ingen --effort, og brukerens CLAUDE_CODE_EFFORT_LEVEL står", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc-gml", styrke: "maks" });
  okt.ultra = true;
  const r = await tur(okt, "Hei");
  assert.equal(r.feil, undefined, String(r.feil));
  assert.equal(verdi(r.kall[0].args, "--effort"), undefined);
  assert.equal(r.kall[0].effortMiljo, "low");
  assert.deepEqual(JSON.parse(verdi(r.kall[0].args, "--settings")!), { ...SPOR, ultracode: false }, "Ultracode bare for modeller som har det");
});

test("bytte av modell med selve meldingen slår av Ultracode og Ultra, som i PATCH-ruten", { skip: UTEN_SH }, async () => {
  const reasoning = (r: { kall: any[] }) => r.kall[0].args.filter((_: string, i: number, a: string[]) => a[i - 1] === "-c" && /reasoning/.test(a[i]));
  // Opus med Ultracode, så en melding med en annen modell (kappløp med PATCH-en fra modellvelgeren, eller en PATCH som feilet).
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc", styrke: "maks" });
  okt.ultra = true;
  const byttet = await tur(okt, "Hei", undefined, "cx");
  assert.equal(byttet.feil, undefined, String(byttet.feil));
  assert.equal(okt.modellId, "cx");
  assert.equal(okt.ultra, undefined, "Ultracode er slått av");
  assert.deepEqual(reasoning(byttet), ['model_reasoning_effort="max"'], "styrken står, men ikke Ultra");
  assert.ok(!statuser(byttet.hendelser).some((s) => /Ultra/.test(s)), statuser(byttet.hendelser).join("\n"));
  assert.equal(hentOkt(okt.id)?.ultra, undefined, "lagret uten Ultracode");
  // Samme modell i meldingen (grensesnittet sender alltid modellId): Ultracode står.
  const samme = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  samme.ultra = true;
  const r = await tur(samme, "Hei", undefined, "cc");
  assert.equal(r.feil, undefined, String(r.feil));
  assert.equal(samme.ultra, true);
  assert.deepEqual(JSON.parse(verdi(r.kall[0].args, "--settings")!), { ...SPOR, ultracode: true });
});

test("Codex: «Lav» som standard for GPT-6.2 Sol, «ultra» med Ultra, og ingenting for en ukjent modell", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cx" });
  const c = (r: { kall: any[] }) => r.kall[0].args.filter((_: string, i: number, a: string[]) => a[i - 1] === "-c" && /reasoning/.test(a[i]));
  const forste = await tur(okt, "Hei");
  assert.equal(forste.feil, undefined, String(forste.feil));
  assert.deepEqual(c(forste), ['model_reasoning_effort="low"']);
  assert.ok(statuser(forste.hendelser).includes(`Codex jobber i ${arbeid} · Styrke: Lav`), statuser(forste.hendelser).join("\n"));
  okt.ultra = true;
  const ultra = await tur(okt, "Mer");
  assert.deepEqual(c(ultra), ['model_reasoning_effort="ultra"']);
  assert.ok(statuser(ultra.hendelser).includes(`Codex jobber i ${arbeid} · Ultra på`));
  const ukjent = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cx-ukjent", styrke: "hoy" });
  const u = await tur(ukjent, "Hei");
  assert.deepEqual(c(u), []);
  assert.ok(statuser(u.hendelser).includes(`Codex jobber i ${arbeid}`));
});

test("Anthropic API: output_config.effort er «high» uten valg og «max» med «Maks»", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "an" });
  const forste = await tur(okt, "Hei");
  assert.equal(forste.feil, undefined, String(forste.feil));
  const m1 = forste.kropper.find((k) => k.sti.startsWith("/v1/messages"))!;
  assert.deepEqual(m1.kropp.output_config, { effort: "high" });
  okt.styrke = "maks";
  const andre = await tur(okt, "Mer");
  assert.deepEqual(andre.kropper.find((k) => k.sti.startsWith("/v1/messages"))!.kropp.output_config, { effort: "max" });
  okt.styrke = "av";
  const av = await tur(okt, "Uten tenking");
  assert.deepEqual(av.kropper.find((k) => k.sti.startsWith("/v1/messages"))!.kropp.output_config, { effort: "low" }, "«Av» blir det laveste nivået");
});

/* =====================================================================
   OpenAI-kompatible og Ollama
   ===================================================================== */

test("Ollama: reasoning_effort bare med valg og bare for modeller som kan tenke (ikke NB Borealis)", async () => {
  tomOllamaBuffer();
  const qwen = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "qwen" });
  const uten = await tur(qwen, "Hei");
  assert.equal(uten.feil, undefined, String(uten.feil));
  const chat = (r: { kropper: { sti: string; kropp: any }[] }) => r.kropper.filter((k) => k.sti === "/v1/chat/completions").map((k) => k.kropp);
  assert.ok(chat(uten).length >= 1);
  assert.ok(chat(uten).every((k) => !("reasoning_effort" in k) && !("reasoning" in k)), "uten valg bestemmer Ollama");
  qwen.styrke = "hoy";
  const pa = await tur(qwen, "Tenk");
  assert.ok(chat(pa).every((k) => k.reasoning_effort === "high"), "«Høy» blir «På» (high) for en modell med av og på");
  qwen.styrke = "av";
  assert.ok(chat(await tur(qwen, "Ikke tenk")).every((k) => k.reasoning_effort === "none"));
  const oss = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "oss", styrke: "maks" });
  assert.ok(chat(await tur(oss, "Maks")).every((k) => k.reasoning_effort === "high"), "maks klippes til gpt-oss' høyeste nivå");
  const bor = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "bor", styrke: "hoy" });
  const b = await tur(bor, "Hei");
  assert.equal(b.feil, undefined, String(b.feil));
  assert.ok(chat(b).every((k) => !("reasoning_effort" in k)), "NB Borealis får aldri styrke");
  assert.equal(await styrkeinfoFor(lesKonfig().modeller.find((m) => m.id === "bor")!, lesKonfig()), undefined);
  assert.deepEqual(await styrkeinfoFor(lesKonfig().modeller.find((m) => m.id === "qwen")!, lesKonfig()), { nivaer: ["av", "pa"], standard: "pa" });
});

test("Ollama: «does not support thinking» gir ett nytt forsøk uten styrke og én statuslinje", async () => {
  glemUtenTenking();
  tomOllamaBuffer();
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "rar", styrke: "pa" });
  const r = await tur(okt, "Hei");
  assert.equal(r.feil, undefined, String(r.feil));
  const chat = r.kropper.filter((k) => k.sti === "/v1/chat/completions").map((k) => k.kropp);
  assert.equal(chat[0].reasoning_effort, "high");
  assert.equal(chat[1].reasoning_effort, undefined);
  assert.deepEqual(statuser(r.hendelser).filter((s) => /tenkingen/.test(s)), ["Rar 1b (lokal) kan ikke styre tenkingen. Leiv sendte oppdraget uten styrke."]);
  // Neste tur: husket, ingen nye forsøk med styrke og ingen ny statuslinje.
  const neste = await tur(okt, "Igjen");
  assert.ok(neste.kropper.filter((k) => k.sti === "/v1/chat/completions").every((k) => !("reasoning_effort" in k.kropp)));
  assert.ok(!statuser(neste.hendelser).some((s) => /tenkingen/.test(s)));
});

test("OpenRouter får reasoning.effort, og Mistral med content som liste gir tekst og tenking (aldri [object Object])", async () => {
  const kjor = async (k: ReturnType<typeof lagOpenAIKlient>) => {
    let tekst = "";
    let tenker = "";
    const fra = kropper.length;
    await k.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "Hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: (d) => (tekst += d), onTenker: (d) => (tenker += d) });
    return { tekst, tenker, kropp: kropper.slice(fra).find((x) => x.sti === "/v1/chat/completions")!.kropp };
  };
  const or = await kjor(lagOpenAIKlient({ baseUrl: `${tjenerUrl}/v1`, modell: "qwen/qwen3", tilbyder: "openrouter", styrke: "low" }));
  assert.deepEqual(or.kropp.reasoning, { effort: "low" });
  assert.equal(or.kropp.reasoning_effort, undefined);
  const gem = await kjor(lagOpenAIKlient({ baseUrl: `${tjenerUrl}/v1`, modell: "gemini-4-hydrogen", tilbyder: "gemini", styrke: "xhigh" }));
  assert.equal(gem.kropp.reasoning_effort, "xhigh");
  const ingen = await kjor(lagOpenAIKlient({ baseUrl: `${tjenerUrl}/v1`, modell: "gemini-4-hydrogen", tilbyder: "gemini" }));
  assert.ok(!("reasoning_effort" in ingen.kropp) && !("reasoning" in ingen.kropp));
  const mistral = await kjor(lagOpenAIKlient({ baseUrl: `${tjenerUrl}/v1`, modell: "mistral-liste", tilbyder: "mistral", styrke: "high" }));
  assert.equal(mistral.tekst, "Februar har 29 dager.");
  assert.equal(mistral.tenker, "Tenker på februar.");
  assert.equal(mistral.kropp.reasoning_effort, "high");
  assert.deepEqual(innholdsbiter("tekst"), { tekst: "tekst", tenker: "" });
  assert.deepEqual(innholdsbiter([{ type: "text", text: "a" }, { type: "thinking", thinking: [{ type: "text", text: "b" }] }, { type: "image_url" }]), { tekst: "a", tenker: "b" });
  assert.deepEqual(innholdsbiter(undefined), { tekst: "", tenker: "" });
});

/* =====================================================================
   Rutene
   ===================================================================== */

async function ledigPort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as { port: number }).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("rutene: POST og PATCH /api/okter, PATCH /api/modeller/:id, planlagte oppgaver og modellkatalogen", { skip: UTEN_SH }, async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = async (sti: string, metode = "GET", kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, { method: metode, headers: { "content-type": "application/json", "x-leiv-token": leiv.token }, ...(kropp !== undefined ? { body: JSON.stringify(kropp) } : {}) });
    return { status: r.status, data: (await r.json()) as any };
  };
  try {
    // POST /api/okter
    const ny = await api("/okter", "POST", { modellId: "cc", styrke: "hoy", ultra: true });
    assert.equal(ny.status, 200);
    assert.equal(ny.data.styrke, "hoy");
    assert.equal(ny.data.ultra, true);
    const standard = await api("/okter", "POST", { modellId: "cc" });
    assert.equal(standard.data.styrke, undefined, "uten valg følger samtalen standarden");
    assert.equal(standard.data.ultra, undefined);
    assert.deepEqual(await api("/okter", "POST", { styrke: "ekstrem" }), { status: 400, data: { feil: "Ukjent styrke." } });
    assert.deepEqual(await api("/okter", "POST", { modellId: "an", ultra: true }), { status: 400, data: { feil: "Modellen har ikke Ultracode eller Ultra." } });
    assert.equal((await api("/okter", "POST", { ultra: true })).data.ultra, true, "standardmodellen (Claude Opus 5.5) har Ultracode");

    // PATCH /api/okter/:id
    const id = ny.data.id;
    assert.equal((await api(`/okter/${id}`, "PATCH", { styrke: "maks" })).data.styrke, "maks");
    assert.equal((await api(`/okter/${id}`, "PATCH", { styrke: null })).data.styrke, undefined, "null: følg standarden igjen");
    assert.deepEqual(await api(`/okter/${id}`, "PATCH", { styrke: "x" }), { status: 400, data: { feil: "Ukjent styrke." } });
    // En annen modell slår av Ultracode. `ultra` i samme kropp vurderes mot den nye modellen.
    const byttet = await api(`/okter/${id}`, "PATCH", { modellId: "cx", styrke: "lav" });
    assert.equal(byttet.data.ultra, undefined);
    assert.equal(byttet.data.styrke, "lav");
    assert.equal((await api(`/okter/${id}`, "PATCH", { modellId: "cc", ultra: true })).data.ultra, true);
    assert.equal((await api(`/okter/${id}`, "PATCH", { modellId: "cc" })).data.ultra, true, "samme modell: Ultracode står");
    const avvist = await api(`/okter/${id}`, "PATCH", { modellId: "bor", ultra: true });
    assert.deepEqual(avvist, { status: 400, data: { feil: "Modellen har ikke Ultracode eller Ultra." } });
    assert.equal(hentOkt(id)!.modellId, "cc", "ingenting endres når kroppen er ugyldig");
    assert.equal((await api(`/okter/${id}`, "PATCH", { ultra: false })).data.ultra, undefined);
    assert.equal((await api(`/okter/${id}`, "PATCH", { modellId: "bor" })).data.styrke, "lav", "styrken står når modellen ikke har styrke");

    // PATCH /api/modeller/:id
    const satt = await api("/modeller/cc", "PATCH", { styrke: "lav" });
    assert.equal(satt.status, 200);
    assert.equal(satt.data.modeller.find((m: any) => m.id === "cc").styrke, "lav");
    assert.equal(lesKonfig().modeller.find((m) => m.id === "cc")!.styrke, "lav");
    assert.deepEqual(await api("/modeller/cc", "PATCH", { styrke: "av" }), { status: 400, data: { feil: "Modellen har ikke denne styrken." } });
    assert.deepEqual(await api("/modeller/bor", "PATCH", { styrke: "lav" }), { status: 400, data: { feil: "Modellen har ikke denne styrken." } });
    assert.deepEqual(await api("/modeller/cc", "PATCH", { styrke: "høy" }), { status: 400, data: { feil: "Ukjent styrke." } });
    assert.deepEqual(await api("/modeller/finnes-ikke", "PATCH", { styrke: "lav" }), { status: 404, data: { feil: "Fant ikke modellen." } });
    assert.equal((await api("/modeller/qwen", "PATCH", { styrke: "av" })).status, 200, "Ollama: nivåene fra /api/show");
    const fjernet = await api("/modeller/cc", "PATCH", { styrke: null });
    assert.equal(fjernet.data.modeller.find((m: any) => m.id === "cc").styrke, undefined);

    // Modellkatalogen: styrken på hver modell som har det.
    const katalog = (await api("/modellkatalog")).data;
    const km = (n: string) => katalog.modeller.find((m: any) => m.nokkel === n);
    assert.deepEqual(km("claude-abonnement/claude-opus-5-5").styrke, { nivaer: ["lav", "middels", "hoy", "ekstra-hoy", "maks"], standard: "middels", ultra: "ultracode" });
    assert.deepEqual(km("anthropic/claude-opus-5-5").styrke, { nivaer: ["lav", "middels", "hoy", "ekstra-hoy", "maks"], standard: "hoy" });
    assert.deepEqual(km("mistral/mistral-medium-latest").styrke, { nivaer: ["av", "pa"] });
    assert.deepEqual(km("ollama/qwen3:1.7b").styrke, { nivaer: ["av", "pa"], standard: "pa" });
    assert.deepEqual(km("ollama/gpt-oss:20b").styrke, { nivaer: ["lav", "middels", "hoy"], standard: "middels" });
    assert.equal(km(`borealis/${BOREALIS}`).styrke, undefined);

    // Planlagte oppgaver: styrke, aldri Ultracode, og samtalen kjøringen lager, får styrken.
    const base = { navn: "Hver morgen", oppdrag: "Si hei.", modellId: "qwen", arbeidsmappe: arbeid, tidsplan: { type: "ukentlig", dager: [1], klokkeslett: "08:00" } };
    assert.deepEqual(await api("/planlagte", "POST", { ...base, styrke: "ekstrem" }), { status: 400, data: { feil: "Ukjent styrke." } });
    const o = await api("/planlagte", "POST", { ...base, styrke: "av", ultra: true });
    assert.equal(o.status, 200, JSON.stringify(o.data));
    assert.equal(o.data.styrke, "av");
    assert.equal(o.data.ultra, undefined, "Ultracode og Ultra finnes ikke i planlagte oppgaver");
    const kjort = await api(`/planlagte/${o.data.id}/kjor`, "POST", {});
    assert.equal(kjort.status, 200, JSON.stringify(kjort.data));
    let oktId: string | undefined;
    for (let i = 0; i < 100 && !oktId; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const k = (await api(`/planlagte/${o.data.id}/kjoringer`)).data;
      const liste = Array.isArray(k) ? k : k.kjoringer;
      oktId = liste?.find((x: any) => x.oktId && x.status !== "kjorer")?.oktId;
    }
    assert.ok(oktId, "kjøringen lagde en samtale");
    const planOkt = hentOkt(oktId!)!;
    assert.equal(planOkt.styrke, "av");
    assert.equal(planOkt.ultra, undefined);
    const endret = await api(`/planlagte/${o.data.id}`, "PATCH", { styrke: null });
    assert.equal(endret.data.styrke, undefined);
  } finally {
    await leiv.stopp();
  }
});
