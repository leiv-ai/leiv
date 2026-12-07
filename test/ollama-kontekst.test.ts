/**
 * Ollama med verktøy får nok kontekst. /v1 i Ollama ignorerer `num_ctx`, så med
 * standarden på 4 096 tokens kuttet Ollama Leivs instruks og kastet hele samtalen. Modeller med verktøy og en kjent grense
 * går derfor til Ollamas eget /api/chat med `options.num_ctx` (src/leverandorer/ollamachat.ts):
 * - forespørselen: `num_ctx`, temperaturen i `options`, `think` for styrken, argumentene som objekt og `tool_name`,
 * - svaret (NDJSON): tekst, tenking, verktøykall, `done_reason` «length» og en feil underveis,
 * - modeller uten verktøy (NB Borealis) og uten kjent grense går til /v1 som før,
 * - `kontekstFor` og linjen ved byttet bruker samme `num_ctx` som turen.
 * - et eget endepunkt brukeren har merket som lokalt på Ollamas adresse, får samme behandling når Ollamas eget API svarer
 *   der. Et endepunkt som ikke er merket, spørres ikke og blir ikke lokalt. En tjeneste som ikke er Ollama, spørres ikke
 *   hver tur.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ollama-kontekst-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { lagOpenAIKlient, glemUtenTenking, LOKAL_TEMPERATUR, utenStyrkeTekst } = await import("../src/leverandorer/openai.ts");
const { glemOllamainfo, OLLAMA_MAKS_KONTEKST, ollamaRot } = await import("../src/leverandorer/ollamachat.ts");
const { kanVaereOllama } = await import("../src/modellkatalog.ts");
const { lagLeverandor } = await import("../src/leverandorer/index.ts");
const { erLokalModell } = await import("../src/modelladresse.ts");
const { kontekstFor, byttesvar, OLLAMA_STANDARD_KONTEKST } = await import("../src/agent/modellbytte.ts");
const { standardKonfig } = await import("../src/konfig.ts");
import type { Melding, VerktoyDefinisjon } from "../src/agent/typer.ts";
import type { Konfig, Modelloppsett } from "../src/konfig.ts";
import type { Okt } from "../src/okter.ts";

const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
/** /api/show per modell: evnene og grensen (`<arkitektur>.context_length`), slik Ollama 0.40 svarer. */
const VIS: Record<string, unknown> = {
  "qwen3:1.7b": { capabilities: ["completion", "tools", "thinking"], model_info: { "general.architecture": "qwen3", "qwen3.context_length": 40960 } },
  "liten:1b": { capabilities: ["completion", "tools"], model_info: { "llama.context_length": 8192 } },
  "stor:8b": { capabilities: ["completion", "tools"], model_info: { "llama.context_length": 131072 } },
  "rar:1b": { capabilities: ["completion", "tools", "thinking"], model_info: { "llama.context_length": 32768 } },
  "uten-grense:1b": { capabilities: ["completion", "tools"] },
  [BOREALIS]: { capabilities: ["completion", "vision"], model_info: { "gemma3.context_length": 131072 } },
};

type Oppforsel = "verktoy" | "lengde" | "feil";
let oppforsel: Oppforsel = "verktoy";
const foresporsler: { sti: string; kropp: any }[] = [];
const ndjson = (res: http.ServerResponse, linjer: unknown[]) => {
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  for (const l of linjer) res.write(`${JSON.stringify(l)}\n`);
  res.end();
};

const tjener = http.createServer(async (req, res) => {
  let data = "";
  for await (const d of req) data += d;
  const kropp = data ? JSON.parse(data) : {};
  foresporsler.push({ sti: req.url ?? "", kropp });
  const json = (status: number, svar: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(svar));
  if (req.url === "/api/show") return VIS[kropp.model] ? json(200, VIS[kropp.model]) : json(404, { error: `model '${kropp.model}' not found` });
  if (req.url === "/api/ps") return json(200, { models: [{ name: "stor:8b", model: "stor:8b", context_length: 32768 }] });
  if (req.url === "/api/chat") {
    if (kropp.model === "rar:1b:local" && kropp.think !== undefined) return json(400, { error: `"${kropp.model}" does not support thinking` });
    if (oppforsel === "lengde") return ndjson(res, [{ message: { role: "assistant", content: "Avkuttet" }, done: false }, { message: { role: "assistant", content: "" }, done: true, done_reason: "length" }]);
    if (oppforsel === "feil") return ndjson(res, [{ message: { role: "assistant", content: "Halv" }, done: false }, { error: "model runner has unexpectedly stopped" }]);
    return ndjson(res, [
      { message: { role: "assistant", content: "", thinking: "Brukeren vil " }, done: false },
      { message: { role: "assistant", content: "", thinking: "lese en fil." }, done: false },
      { message: { role: "assistant", content: "Jeg leser " }, done: false },
      { message: { role: "assistant", content: "fila." }, done: false },
      { message: { role: "assistant", content: "", tool_calls: [{ id: "call_1", function: { index: 0, name: "les_fil", arguments: { sti: "notat.txt" } } }] }, done: false },
      { message: { role: "assistant", content: "" }, done: true, done_reason: "stop" },
    ]);
  }
  if (req.url === "/v1/chat/completions") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hei." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  }
  json(404, { error: "ukjent" });
});
await new Promise<void>((ok) => tjener.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${(tjener.address() as AddressInfo).port}`;
after(() => tjener.close());

const LES_FIL: VerktoyDefinisjon = {
  navn: "les_fil",
  beskrivelse: "Leser en fil",
  skjema: { type: "object", properties: { sti: { type: "string" } }, required: ["sti"] },
};
const HISTORIKK: Melding[] = [
  { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Les notat.txt" }], tid: "" },
  { rolle: "assistent", blokker: [{ type: "verktoykall", id: "k1", navn: "les_fil", input: { sti: "notat.txt" } }], tid: "" },
  { rolle: "bruker", blokker: [{ type: "verktoyresultat", id: "k1", navn: "les_fil", innhold: "Kodeord: TYTEBÆR" }], tid: "" },
  { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Hva er kodeordet?" }], tid: "" },
];

async function tur(modell: string, valg: { styrke?: string; verktoy?: VerktoyDefinisjon[]; oppsett?: Modelloppsett } = {}) {
  const fra = foresporsler.length;
  let tekst = "";
  let tenker = "";
  const statuser: string[] = [];
  const klient = valg.oppsett
    ? (lagLeverandor(valg.oppsett, konfig, () => ({}) as never) as ReturnType<typeof lagOpenAIKlient>)
    : lagOpenAIKlient({ baseUrl: `${url}/v1`, modell, tilbyder: "ollama", styrke: valg.styrke, modellnavn: modell });
  const svar = await klient.kjor({
    system: "Instruksen fra Leiv.",
    meldinger: HISTORIKK,
    verktoy: valg.verktoy ?? [LES_FIL],
    signal: new AbortController().signal,
    onTekst: (t) => (tekst += t),
    onTenker: (t) => (tenker += t),
    onStatus: (s) => statuser.push(s),
  });
  return { svar, tekst, tenker, statuser, kall: foresporsler.slice(fra) };
}
const stier = (kall: { sti: string }[]) => kall.map((k) => k.sti);

test("ollamaRot: bare Ollama på maskinen bak /v1", () => {
  assert.equal(ollamaRot("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434");
  assert.equal(ollamaRot("http://127.0.0.1:11434/noe/annet"), undefined);
  assert.equal(ollamaRot("http://192.168.1.20:11434/v1"), undefined);
});

test("lokal Ollama avviser skymodeller før en samtale sendes", async () => {
  const fra = foresporsler.length;
  for (const navn of ["modell:cloud", "modell:8b-cloud"]) {
    await assert.rejects(tur(navn), /kjører i skyen/);
  }
  assert.equal(foresporsler.length, fra);
});

test("Ollama med verktøy: /api/chat med num_ctx, temperatur, think, argumenter som objekt og tool_name", async () => {
  glemOllamainfo();
  oppforsel = "verktoy";
  const r = await tur("qwen3:1.7b", { styrke: "none" });
  assert.deepEqual(stier(r.kall), ["/api/show", "/api/ps", "/api/chat"], "aldri /v1, som ville lastet modellen på nytt med 4 096");
  const k = r.kall[2]!.kropp;
  assert.equal(k.model, "qwen3:1.7b:local");
  assert.equal(k.options.num_ctx, OLLAMA_MAKS_KONTEKST, "modellens grense (40 960), men høyst 16 384");
  assert.equal(k.options.temperature, LOKAL_TEMPERATUR);
  assert.equal(k.stream, true);
  assert.equal(k.think, false, "«Av» (none) er false i Ollamas eget API");
  assert.equal(k.tools[0].function.name, "les_fil");
  assert.deepEqual(k.messages[0], { role: "system", content: "Instruksen fra Leiv." });
  assert.deepEqual(k.messages[2], { role: "assistant", content: "", tool_calls: [{ id: "k1", function: { name: "les_fil", arguments: { sti: "notat.txt" } } }] });
  assert.deepEqual(k.messages[3], { role: "tool", content: "Kodeord: TYTEBÆR", tool_call_id: "k1", tool_name: "les_fil" });
  assert.deepEqual(k.messages[4], { role: "user", content: "Hva er kodeordet?" });

  assert.equal(r.tekst, "Jeg leser fila.");
  assert.equal(r.tenker, "Brukeren vil lese en fil.");
  assert.equal(r.svar.stopp, "verktoy");
  assert.deepEqual(r.svar.blokker, [
    { type: "tekst", tekst: "Jeg leser fila." },
    { type: "verktoykall", id: "call_1", navn: "les_fil", input: { sti: "notat.txt" } },
  ]);

  // Neste kall: /api/show er husket, og styrken går som `think`.
  const neste = await tur("qwen3:1.7b", { styrke: "high" });
  assert.deepEqual(stier(neste.kall), ["/api/ps", "/api/chat"]);
  assert.equal(neste.kall[1]!.kropp.think, "high");
  // Uten verktøy i denne turen går modellen fortsatt samme vei (samme num_ctx, ingen ny lasting).
  const uten = await tur("qwen3:1.7b", { verktoy: [] });
  assert.equal(uten.kall.at(-1)!.sti, "/api/chat");
  assert.ok(!("tools" in uten.kall.at(-1)!.kropp));
  assert.ok(!("think" in uten.kall.at(-1)!.kropp), "uten valg bestemmer Ollama");
});

test("modeller uten verktøy får også et uttrykkelig lokalvalg", async () => {
  const svar = await tur(BOREALIS);
  const siste = svar.kall.at(-1)!;
  assert.equal(siste.sti, "/v1/chat/completions");
  assert.equal(siste.kropp.model, `${BOREALIS}:local`);
});

test("num_ctx: modellens egen grense når den er lavere, og mer når modellen allerede er lastet med mer", async () => {
  glemOllamainfo();
  oppforsel = "verktoy";
  assert.equal((await tur("liten:1b")).kall.at(-1)!.kropp.options.num_ctx, 8192);
  assert.equal((await tur("stor:8b")).kall.at(-1)!.kropp.options.num_ctx, 32768, "lastet med 32 768: ingen ny lasting med mindre plass");
});

test("NB Borealis (uten verktøy) og modeller uten kjent grense går til /v1 som før", async () => {
  glemOllamainfo();
  const bor = await tur(BOREALIS);
  assert.deepEqual(stier(bor.kall), ["/api/show", "/v1/chat/completions"]);
  assert.ok(!("options" in bor.kall[1]!.kropp) && !("num_ctx" in bor.kall[1]!.kropp));
  assert.equal(bor.tekst, "Hei.");
  const ukjent = await tur("uten-grense:1b");
  assert.equal(ukjent.kall.at(-1)!.sti, "/v1/chat/completions");
  // En modell Ollama ikke kjenner (404), går også til /v1, og svaret huskes ikke.
  const borte = await tur("finnes-ikke:1b");
  assert.deepEqual(stier(borte.kall), ["/api/show", "/v1/chat/completions"]);
  assert.deepEqual(stier((await tur("finnes-ikke:1b")).kall), ["/api/show", "/v1/chat/completions"]);
});

test("«does not support thinking» på /api/chat: ett nytt forsøk uten think og én statuslinje", async () => {
  glemOllamainfo();
  glemUtenTenking();
  oppforsel = "verktoy";
  const r = await tur("rar:1b", { styrke: "high" });
  const chat = r.kall.filter((k) => k.sti === "/api/chat").map((k) => k.kropp);
  assert.equal(chat.length, 2);
  assert.equal(chat[0].think, "high");
  assert.ok(!("think" in chat[1]));
  assert.deepEqual(r.statuser, [utenStyrkeTekst("rar:1b")]);
  assert.equal(r.svar.stopp, "verktoy");
});

test("svaret fra /api/chat: «length» blir «lengde», og en feil underveis gir en feil", async () => {
  oppforsel = "lengde";
  const r = await tur("qwen3:1.7b");
  assert.equal(r.svar.stopp, "lengde");
  assert.deepEqual(r.svar.blokker, [{ type: "tekst", tekst: "Avkuttet" }]);
  oppforsel = "feil";
  await assert.rejects(tur("qwen3:1.7b"), /Modellen svarte med feil: model runner has unexpectedly stopped/);
  oppforsel = "verktoy";
});

/* ---------- Budsjettet og linjen ved byttet ---------- */

const MODELLER: Modelloppsett[] = [
  { id: "qwen", navn: "Qwen3 1.7B (lokal)", type: "ollama", modell: "qwen3:1.7b" },
  { id: "stor", navn: "Stor 8B (lokal)", type: "ollama", modell: "stor:8b" },
  { id: "bor", navn: "NB Borealis 4B (lokal)", type: "ollama", modell: BOREALIS },
  { id: "api", navn: "Claude Opus 5.5 (API)", type: "anthropic", modell: "claude-opus-5-5" },
];
const standard = standardKonfig();
const konfig: Konfig = { ...standard, borealis: { ...standard.borealis, ollamaUrl: url }, modeller: MODELLER, standardModell: "api" };
const modell = (id: string) => MODELLER.find((m) => m.id === id)!;

test("kontekstFor bruker samme num_ctx som turen (også når modellen ikke er lastet)", async () => {
  glemOllamainfo();
  assert.equal(await kontekstFor(modell("qwen"), konfig), OLLAMA_MAKS_KONTEKST, "qwen3 er ikke lastet, men Leiv ber om 16 384");
  assert.equal(await kontekstFor(modell("stor"), konfig), 32768);
  assert.equal(await kontekstFor(modell("bor"), konfig), OLLAMA_STANDARD_KONTEKST, "uten verktøy og ikke lastet: Ollamas standard");
});

test("ved byttet til Qwen3 med verktøy følger samtalen med (før: «… ser ikke samtalen så langt»)", async () => {
  glemOllamainfo();
  let klokke = Date.parse("2026-12-01T10:00:00.000Z");
  const tid = () => new Date((klokke += 1000)).toISOString();
  const meldinger: Melding[] = [
    { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Kodeordet er TYTEBÆR. Budsjettet er 412 000 kroner." }], tid: tid() },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Notert: TYTEBÆR og 412 000 kroner." }], modellId: "api", tid: tid() },
    { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Lag en kort plan for neste uke." }], tid: tid() },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Mandag: budsjett. Tirsdag: møte. Onsdag: rapport." }], modellId: "api", tid: tid() },
  ];
  const okt: Okt = { id: "o", tittel: "t", opprettet: "", oppdatert: "", arbeidsmappe: rot, tilgang: "spor-forst", meldinger, eksterne: {}, alltidTillatt: [] };
  assert.deepEqual(await byttesvar({ okt, til: modell("qwen"), konfig }), { kontekst: "alt" });
  // Med Ollamas standard (4 096 tokens) ville instruksen og verktøyene fylt alt.
  assert.deepEqual(await byttesvar({ okt, til: modell("qwen"), konfig, kontekstTokens: OLLAMA_STANDARD_KONTEKST }), { kontekst: "ingen" });
});

/* ---------- Eget endepunkt uten tilbyder ---------- */

/** Et eget endepunkt på adressen til den falske Ollama-tjeneren, slik brukeren legger det til i skjemaet. */
const eget = (modell: string, ekstra: Partial<Modelloppsett> = {}): Modelloppsett => ({
  id: "eget",
  navn: "Eget endepunkt",
  type: "openai-kompatibel",
  modell,
  baseUrl: `${url}/v1`,
  ...ekstra,
});

test("kanVaereOllama: bare et eget endepunkt brukeren har merket som lokalt, på Ollamas adresse", () => {
  assert.equal(kanVaereOllama(eget("qwen3:1.7b", { bekreftetLokal: true }), url), true);
  assert.equal(kanVaereOllama(eget("qwen3:1.7b", { bekreftetLokal: true, tilbyder: "egendefinert" }), url), true);
  assert.equal(kanVaereOllama(eget("qwen3:1.7b"), url), false, "ikke merket som lokalt");
  assert.equal(kanVaereOllama(eget("qwen3:1.7b", { bekreftetLokal: true, tilbyder: "lmstudio" }), url), false);
  assert.equal(kanVaereOllama(eget("modell:cloud", { bekreftetLokal: true }), url), false);
  assert.equal(kanVaereOllama(eget("qwen3:1.7b", { bekreftetLokal: true }), "http://127.0.0.1:11434"), false, "en annen port enn Ollama");
  assert.equal(kanVaereOllama(eget("qwen3:1.7b", { bekreftetLokal: true, baseUrl: `${url}/annet` }), url), false);
});

test("merket som lokalt på Ollamas adresse: num_ctx, «:local» og lokal temperatur når Ollamas eget API svarer", async () => {
  for (const tilbyder of [undefined, "egendefinert" as const]) {
    glemOllamainfo();
    oppforsel = "verktoy";
    const m = eget("qwen3:1.7b", { bekreftetLokal: true, ...(tilbyder ? { tilbyder } : {}) });
    const r = await tur("qwen3:1.7b", { oppsett: m });
    assert.deepEqual(stier(r.kall), ["/api/show", "/api/ps", "/api/chat"], String(tilbyder));
    const k = r.kall[2]!.kropp;
    assert.equal(k.model, "qwen3:1.7b:local");
    assert.equal(k.options.num_ctx, OLLAMA_MAKS_KONTEKST);
    assert.equal(k.options.temperature, LOKAL_TEMPERATUR);
    assert.equal(r.svar.stopp, "verktoy");
    assert.equal(await kontekstFor(m, konfig), OLLAMA_MAKS_KONTEKST, "samme num_ctx som turen");
  }
});

test("ikke merket som lokalt: Ollamas eget API spørres ikke, og endepunktet forblir ukjent", async () => {
  glemOllamainfo();
  const m = eget("qwen3:1.7b");
  const r = await tur("qwen3:1.7b", { oppsett: m });
  assert.deepEqual(stier(r.kall), ["/v1/chat/completions"]);
  assert.equal(r.kall[0]!.kropp.model, "qwen3:1.7b");
  assert.ok(!("temperature" in r.kall[0]!.kropp));
  const fra = foresporsler.length;
  assert.notEqual(await kontekstFor(m, konfig), OLLAMA_MAKS_KONTEKST);
  assert.equal(foresporsler.length, fra, "kontekstFor spør heller ikke");
  assert.equal(erLokalModell(m), false);
  assert.equal(erLokalModell(eget("qwen3:1.7b", { bekreftetLokal: true })), true, "bare brukerens bekreftelse gjør det lokalt");
});

test("merket som lokalt, men Ollamas eget API svarer ikke for modellen: /v1 uten «:local», og ingen nye spørsmål hver tur", async () => {
  glemOllamainfo();
  const m = eget("finnes-ikke:1b", { bekreftetLokal: true });
  const forste = await tur("finnes-ikke:1b", { oppsett: m });
  assert.deepEqual(stier(forste.kall), ["/api/show", "/v1/chat/completions"]);
  assert.equal(forste.kall[1]!.kropp.model, "finnes-ikke:1b");
  assert.deepEqual(stier((await tur("finnes-ikke:1b", { oppsett: m })).kall), ["/v1/chat/completions"]);
});
