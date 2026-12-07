/**
 * Feil i en tur, «Prøv igjen» og tilgjengelige modeller:
 * - Feilen i en mislykket tur lagres i økten, så den vises med «Prøv igjen» når samtalen åpnes igjen.
 * - «Prøv igjen» (også med en annen modell) lagrer ikke brukermeldingen to ganger.
 * - Tilgjengelighet bygger på faktisk status: en modell som ikke virker, blir aldri standard, og en som virker
 *   (lokal Borealis) brukes når standarden ikke virker.
 * Mot en falsk Ollama på 127.0.0.1. Claude Code er ikke installert i testhjemmet.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { lagTesthjem, ekteAgentIKjenteMapper } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("turfeil");
const SKIP = process.platform === "win32" || ekteAgentIKjenteMapper();

const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
const ollama = http.createServer((req, res) => {
  if (req.url === "/api/tags") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ models: [{ name: BOREALIS, size: 3_300_000_000 }] }));
  }
  if (req.url === "/v1/chat/completions") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hei fra Borealis." } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
    return res.end("data: [DONE]\n\n");
  }
  res.writeHead(404).end();
});
await new Promise<void>((r) => ollama.listen(0, "127.0.0.1", () => r()));
const ollamaUrl = `http://127.0.0.1:${(ollama.address() as { port: number }).port}`;

const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { oppdaterKonfig, lesKonfig } = await import("../src/konfig.ts");
const { virkendeStandard, modelltilgang } = await import("../src/agenter/tilgjengelighet.ts");
const { startServer } = await import("../src/server.ts");

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = h.arbeid;
    k.borealis.ollamaUrl = ollamaUrl;
    k.modeller = [
      { id: "cc", navn: "Claude (abonnement)", type: "claude-code" },
      { id: "bor", navn: "NB Borealis 4B (lokal)", type: "ollama", modell: BOREALIS },
    ];
    k.standardModell = "cc";
  });
});
after(async () => {
  await new Promise<void>((r) => ollama.close(() => r()));
  fs.rmSync(h.rot, { recursive: true, force: true });
});

const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" });
async function tur(okt: ReturnType<typeof nyOkt>, tekst: string, ekstra: { modellId?: string; provIgjen?: boolean; signal?: AbortSignal } = {}) {
  const hendelser: any[] = [];
  try {
    await kjorTur({ okt, tekst, emit: (e) => hendelser.push(e), signal: ekstra.signal ?? new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => false }, modellId: ekstra.modellId, provIgjen: ekstra.provIgjen });
    return { hendelser, feil: undefined as unknown };
  } catch (e) {
    return { hendelser, feil: e };
  }
}

test("modellene virker bare når de faktisk kan brukes, og Borealis brukes når standarden ikke virker", { skip: SKIP }, async () => {
  const k = lesKonfig();
  assert.deepEqual(await modelltilgang(k.modeller[0]!, k), { tilgjengelig: false, agent: "claude-code", grunn: "Claude Code er ikke installert." });
  assert.deepEqual(await modelltilgang(k.modeller[1]!, k), { tilgjengelig: true });
  assert.equal(await virkendeStandard(k), "bor");
  assert.deepEqual(await modelltilgang({ id: "x", navn: "OpenAI", type: "openai", modell: "gpt-5.5" }, k), { tilgjengelig: false, grunn: "OpenAI mangler API-nøkkel." });
  assert.deepEqual(await modelltilgang({ id: "y", navn: "Mangler", type: "ollama", modell: "qwen3:1.7b" }, k), { tilgjengelig: false, grunn: "Modellen qwen3:1.7b er ikke lastet ned i Ollama." });
});

test("feilen lagres i økten, og «Prøv igjen» med en annen modell lagrer ikke brukermeldingen to ganger", { skip: SKIP }, async () => {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "cc" });
  const forste = await tur(okt, "Hei! Kan du hjelpe meg?");
  assert.equal((forste.feil as any)?.kode, "ma-installeres");
  const lagret = hentOkt(okt.id)!;
  assert.equal(lagret.meldinger.length, 1);
  assert.equal(lagret.meldinger[0]!.rolle, "bruker");
  assert.deepEqual({ ...lagret.feil, tid: undefined }, {
    melding: "Claude Code er ikke installert.",
    kode: "ma-installeres",
    agent: "claude-code",
    modellId: "cc",
    tid: undefined,
  });
  assert.ok(Date.parse(lagret.feil!.tid) > 0);

  const andre = await tur(okt, "Hei! Kan du hjelpe meg?", { modellId: "bor", provIgjen: true });
  assert.equal(andre.feil, undefined, String(andre.feil));
  const etter = hentOkt(okt.id)!;
  assert.deepEqual(etter.meldinger.map((m) => m.rolle), ["bruker", "assistent"], "brukermeldingen står én gang");
  assert.equal(etter.feil, undefined, "feilen fjernes når en ny tur starter");
  assert.equal(etter.modellId, "bor");
});

test("samme tekst etter en feil gjenbruker meldingen også uten flagget, men en ny tekst legges til", { skip: SKIP }, async () => {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "cc" });
  await tur(okt, "Første");
  await tur(okt, "Første");
  assert.equal(hentOkt(okt.id)!.meldinger.length, 1);
  await tur(okt, "Noe annet");
  assert.deepEqual(hentOkt(okt.id)!.meldinger.map((m) => (m.blokker[0] as { tekst: string }).tekst), ["Første", "Noe annet"]);
});

test("en stoppet tur lagrer «Stoppet.» (kode stoppet), ikke feilen fra turen", { skip: SKIP }, async () => {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "cc" });
  const k = new AbortController();
  k.abort();
  await tur(okt, "Stopp", { signal: k.signal });
  const lagret = hentOkt(okt.id)!;
  assert.equal(lagret.feil?.kode, "stoppet", "en stoppet tur lagres som «stoppet»");
  assert.equal(lagret.feil?.melding, "Stoppet.");
  assert.deepEqual(lagret.meldinger.map((m) => m.rolle), ["bruker"]);
  // «Prøv igjen» med en modell som virker: brukermeldingen står én gang, og «Stoppet.» er borte.
  const igjen = await tur(lagret, "Stopp", { modellId: "bor", provIgjen: true });
  assert.equal(igjen.feil, undefined, String(igjen.feil));
  assert.deepEqual(hentOkt(okt.id)!.meldinger.map((m) => m.rolle), ["bruker", "assistent"]);
  assert.equal(hentOkt(okt.id)!.feil, undefined);
});

test("serveren lar ikke en modell som ikke virker, bli standard", { skip: SKIP }, async () => {
  const leiv = await startServer({ port: 7812, planlegger: false });
  const kall = (sti: string, metode = "GET", kropp?: unknown) =>
    fetch(`${leiv.url}/api${sti}`, { method: metode, headers: { "content-type": "application/json", "x-leiv-token": leiv.token }, ...(kropp ? { body: JSON.stringify(kropp) } : {}) });
  try {
    const status = await (await kall("/status")).json();
    assert.equal(status.modelltilgang.cc.tilgjengelig, false);
    assert.equal(status.modelltilgang.cc.grunn, "Claude Code er ikke installert.");
    assert.equal(status.modelltilgang.bor.tilgjengelig, true);
    assert.equal(status.virkendeStandard, "bor");
    assert.deepEqual(status.clier.claude, { finnes: false });

    // En ny samtale uten valgt modell får en som virker.
    const okt = await (await kall("/okter", "POST", {})).json();
    assert.equal(okt.modellId, "bor");

    const avvist = await kall("/konfig", "POST", { standardModell: "cc" });
    assert.equal(avvist.status, 409);
    const svar = await avvist.json();
    assert.equal(svar.kode, "utilgjengelig");
    assert.equal(svar.agent, "claude-code");
    assert.match(svar.feil, /^Claude \(abonnement\) kan ikke være standard ennå\. Claude Code er ikke installert\.$/);
    assert.equal((await kall("/konfig", "POST", { standardModell: "bor" })).status, 200);
    assert.equal(lesKonfig().standardModell, "bor");

    // Et abonnement uten Claude Code kan legges til, men blir ikke standard.
    const lagtTil = await (await kall("/modeller", "POST", { type: "codex", navn: "ChatGPT (abonnement)" })).json();
    assert.equal(lagtTil.standardModell, "bor");
    // Fjernes den lokale standarden, må brukeren selv velge en ny.
    const etter = await (await kall("/modeller/bor", "DELETE")).json();
    assert.equal(etter.standardModell, "bor");
  } finally {
    await leiv.stopp();
  }
});
