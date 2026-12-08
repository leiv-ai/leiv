/**
 * Lokale tjenester i modellkatalogen:
 * - LM Studio kjennes igjen på sitt eget API, ikke på porten. Et annet program på 127.0.0.1:1234 som bare svarer på
 *   /v1/models (en gateway med GPT- og Claude-modeller), gir ingen modeller under «LM Studio – Lokal».
 * - Egne endepunkter vurderes hver for seg: gruppen er lokal bare når alle endepunktene i den er lokale.
 * - Egne endepunkter fra eldre utgaver på LM Studios adresse knyttes til LM Studio når LM Studio er kjent igjen, og
 *   stjerner med den gamle nøkkelen «lmstudio/<modell>» følger med.
 * - Egne endepunkter på Ollamas port knyttes til Ollama bare når Ollama har beskrevet modellen på sitt eget API
 *   (/api/tags og /api/show). Et annet program på porten gjør dem ikke lokale.
 * Ingen nett: `fetch` er byttet ut.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-lokale-"));
process.env.LEIV_HJEM = hjem;
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-lokale-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:11434";
for (const n of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];

/** Hva som svarer på 127.0.0.1:1234. */
let pa1234: "ingen" | "gateway" | "lmstudio-v0" | "lmstudio-v1" = "ingen";
/** Hva som svarer på 127.0.0.1:11434: ingenting, et program som bare etterligner /api/tags, eller Ollama. */
let pa11434: "ingen" | "etterligning" | "ollama" = "ingen";
/** Om Ollama også har «llama3.2:latest» lastet ned. */
let medLatest = false;
const forespurt: string[] = [];
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  forespurt.push(url);
  const u = new URL(url);
  if (u.host === "127.0.0.1:11434") {
    if (pa11434 === "ingen") throw new TypeError("fetch failed");
    if (u.pathname === "/api/tags") {
      return Response.json({
        models: [
          { name: "qwen3:8b", model: "qwen3:8b", digest: "a1b2c3", size: 5_000_000_000, details: { family: "qwen3" } },
          { name: "gpt-oss:120b", model: "gpt-oss:120b", digest: "d4e5f6", remote_host: "https://ollama.com:443", remote_model: "gpt-oss:120b" },
          ...(medLatest ? [{ name: "llama3.2:latest", model: "llama3.2:latest", digest: "a7b8c9", size: 2_000_000_000, details: { family: "llama" } }] : []),
        ],
      });
    }
    if (pa11434 === "ollama" && u.pathname === "/api/show") {
      const navn = (JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model;
      if (navn === "qwen3:8b") return Response.json({ capabilities: ["completion", "tools"], model_info: { "qwen3.context_length": 40960 } });
      if (medLatest && navn === "llama3.2:latest") return Response.json({ capabilities: ["completion", "tools"], model_info: { "llama.context_length": 131072 } });
    }
    return new Response("Not Found", { status: 404 });
  }
  if (u.host !== "127.0.0.1:1234" || pa1234 === "ingen") throw new TypeError("fetch failed");
  if (pa1234 === "gateway") {
    // En OpenAI-kompatibel gateway: svarer bare på /v1/models, og har skymodeller.
    if (u.pathname === "/v1/models") return Response.json({ object: "list", data: [{ id: "gpt-4o", object: "model" }, { id: "claude-opus-5-5", object: "model" }] });
    return new Response("Not Found", { status: 404 });
  }
  if (pa1234 === "lmstudio-v0" && u.pathname === "/api/v0/models") {
    return Response.json({
      object: "list",
      data: [
        { id: "qwen3-8b", object: "model", type: "llm", publisher: "qwen", arch: "qwen3", compatibility_type: "gguf", quantization: "Q4_K_M", state: "loaded", max_context_length: 32768 },
        { id: "text-embedding-nomic-embed-text-v1.5", object: "model", type: "embeddings", compatibility_type: "gguf", state: "not-loaded" },
        { id: "gpt-oss:120b-cloud", object: "model", type: "llm", compatibility_type: "gguf", state: "not-loaded" },
      ],
    });
  }
  if (pa1234 === "lmstudio-v1" && u.pathname === "/api/v1/models") {
    return Response.json({ models: [{ type: "llm", publisher: "google", key: "google/gemma-3-4b", display_name: "Gemma 3 4B", format: "gguf", loaded_instances: [] }] });
  }
  return new Response("Not Found", { status: 404 });
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lesKonfig, lagreKonfig, standardKonfig } = await import("../src/konfig.ts");
const { erLokalModell } = await import("../src/modelladresse.ts");

const katalog = kat.lagModellkatalog({
  sendHendelse: () => {},
  agenter: { liste: async () => [], modeller: async () => null },
  ventMs: { vanlig: 300, frisk: 600 },
  kanBliStandard: async () => ({ tilgjengelig: true }),
});

async function kall(metode: string, sti: string, kropp: Record<string, unknown> = {}): Promise<{ status: number; data: any }> {
  const url = new URL(`http://127.0.0.1${sti}`);
  const del = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  let svar = { status: 0, data: undefined as any };
  await katalog.rute({ metode, del, url, kropp, req: {} as any, res: {} as any }, { json: (status, data) => void (svar = { status, data }), sse: () => () => {}, sendHendelse: () => {} });
  return svar;
}
const hent = () => kall("GET", "/api/modellkatalog?frisk=1").then((s) => s.data as import("../src/modellkatalog.ts").Modellkatalog);

test.after(async () => {
  await katalog.stopp();
  fs.rmSync(hjem, { recursive: true, force: true });
});

function konfigMed(modeller: import("../src/konfig.ts").Modelloppsett[], favoritter: string[] = []) {
  const k = standardKonfig();
  k.modeller = modeller;
  k.modellkatalog.offentligeOppslag = false;
  k.modellkatalog.favoritter = favoritter;
  lagreKonfig(k);
}

test("et annet program på LM Studios port gir ingen lokale modeller, bare LM Studios eget API gjør det", async () => {
  konfigMed([]);
  pa1234 = "gateway";
  let data = await hent();
  let lm = data.tilbydere.find((t) => t.id === "lmstudio")!;
  assert.equal(lm.tilgjengelig, false);
  assert.deepEqual(data.modeller.filter((m) => m.tilbyder === "lmstudio"), [], "GPT og Claude fra gatewayen vises ikke som LM Studio");
  assert.ok(forespurt.some((u) => u.endsWith("/api/v0/models")), "Leiv spør LM Studios eget API");

  pa1234 = "lmstudio-v0";
  data = await hent();
  lm = data.tilbydere.find((t) => t.id === "lmstudio")!;
  assert.equal(lm.tilgjengelig, true);
  assert.equal(lm.lokal, true);
  // Innbyggingsmodeller og modeller med Ollamas skytagg er ikke med.
  assert.deepEqual(data.modeller.filter((m) => m.tilbyder === "lmstudio").map((m) => m.modell), ["qwen3-8b"]);

  // Nyere LM Studio med /api/v1/models.
  pa1234 = "lmstudio-v1";
  data = await hent();
  assert.deepEqual(data.modeller.filter((m) => m.tilbyder === "lmstudio").map((m) => m.modell), ["google/gemma-3-4b"]);

  pa1234 = "ingen";
  data = await hent();
  assert.equal(data.tilbydere.find((t) => t.id === "lmstudio")!.tilgjengelig, false);
});

test("egne endepunkter: gruppen er lokal bare når alle er bekreftet, og hver rad har sitt eget svar", async () => {
  pa1234 = "ingen";
  const bekreftet = { id: "bekreftet", navn: "Bekreftet", type: "openai-kompatibel" as const, modell: "a", baseUrl: "http://127.0.0.1:8080/v1", bekreftetLokal: true };
  const ukjent = { id: "ukjent", navn: "Ukjent", type: "openai-kompatibel" as const, modell: "b", baseUrl: "http://127.0.0.1:1337/v1" };
  const nett = { id: "nett", navn: "Nett", type: "openai-kompatibel" as const, modell: "c", baseUrl: "https://llm.example.org/v1" };

  konfigMed([bekreftet]);
  let data = await hent();
  let egne = data.tilbydere.find((t) => t.id === "egendefinert")!;
  assert.equal(egne.lokal, true);
  assert.equal(egne.mottaker, "maskinen din");
  let rad = data.modeller.find((m) => m.modellId === "bekreftet")!;
  assert.equal(rad.lokal, true);
  assert.equal(rad.ukjent, undefined);
  assert.equal(rad.mottaker, "maskinen din");

  // Et ubekreftet endepunkt på maskinen gjør gruppen ikke-lokal, og raden er ukjent med adressen som mottaker.
  konfigMed([bekreftet, ukjent, nett]);
  data = await hent();
  egne = data.tilbydere.find((t) => t.id === "egendefinert")!;
  assert.equal(egne.lokal, false);
  assert.notEqual(egne.mottaker, "maskinen din");
  rad = data.modeller.find((m) => m.modellId === "bekreftet")!;
  assert.equal(rad.lokal, true, "et bekreftet endepunkt er fortsatt lokalt i en blandet gruppe");
  const ukjentRad = data.modeller.find((m) => m.modellId === "ukjent")!;
  assert.equal(ukjentRad.lokal, false);
  assert.equal(ukjentRad.ukjent, true);
  assert.equal(ukjentRad.mottaker, "http://127.0.0.1:1337");
  const nettRad = data.modeller.find((m) => m.modellId === "nett")!;
  assert.equal(nettRad.lokal, false);
  assert.equal(nettRad.ukjent, undefined);
  assert.equal(nettRad.mottaker, "https://llm.example.org");
});

test("et eldre eget endepunkt på LM Studios adresse blir LM Studio når LM Studio er kjent igjen, med stjernen", async () => {
  const gammel = { id: "gammel-lm", navn: "Qwen", type: "openai-kompatibel" as const, modell: "qwen3-8b", baseUrl: "http://127.0.0.1:1234/v1" };
  const annen = { id: "annen-lm", navn: "Finnes ikke", type: "openai-kompatibel" as const, modell: "finnes-ikke", baseUrl: "http://localhost:1234/v1" };
  const utenfor = { id: "utenfor", navn: "Annen port", type: "openai-kompatibel" as const, modell: "qwen3-8b", baseUrl: "http://127.0.0.1:8080/v1" };
  konfigMed([gammel, annen, utenfor], ["lmstudio/qwen3-8b", "lmstudio/finnes-ikke"]);

  // Uten LM Studio: et eget endepunkt, ukjent, og stjernene følger endepunktene.
  pa1234 = "gateway";
  let data = await hent();
  assert.equal(erLokalModell(lesKonfig().modeller.find((m) => m.id === "gammel-lm")), false);
  assert.equal(data.modeller.find((m) => m.modellId === "gammel-lm")!.tilbyder, "egendefinert");
  assert.deepEqual(data.favoritter, ["egendefinert/gammel-lm", "egendefinert/annen-lm"]);

  // LM Studio svarer: endepunktet med en modell LM Studio har, knyttes til LM Studio og er lokalt.
  pa1234 = "lmstudio-v0";
  data = await hent();
  const k = lesKonfig();
  assert.equal(k.modeller.find((m) => m.id === "gammel-lm")!.tilbyder, "lmstudio");
  assert.equal(erLokalModell(k.modeller.find((m) => m.id === "gammel-lm")), true);
  assert.equal(k.modeller.find((m) => m.id === "annen-lm")!.tilbyder, undefined, "LM Studio har ikke modellen");
  assert.equal(k.modeller.find((m) => m.id === "utenfor")!.tilbyder, undefined, "en annen port er ikke LM Studio");
  assert.equal(data.modeller.find((m) => m.nokkel === "lmstudio/qwen3-8b")!.modellId, "gammel-lm");
  assert.deepEqual(data.favoritter, ["lmstudio/qwen3-8b", "egendefinert/annen-lm"]);

  // Stjernen kan fjernes med den nye nøkkelen, og den gamle går ut samtidig.
  const av = await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "egendefinert/annen-lm", favoritt: false });
  assert.deepEqual(av.data.favoritter, ["lmstudio/qwen3-8b"]);
  assert.deepEqual(lesKonfig().modellkatalog.favoritter, ["lmstudio/qwen3-8b"]);
});

test("knyttTilLmStudio endrer bare egne endepunkter uten tilbyder på LM Studios adresse, med en modell LM Studio har", () => {
  const modeller = [
    { id: "a", navn: "A", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:1234/v1" },
    { id: "b", navn: "B", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:1234/v1", tilbyder: "egendefinert" as const },
    { id: "c", navn: "C", type: "openai-kompatibel" as const, modell: "m", baseUrl: "https://127.0.0.1:1234/v1" },
    { id: "d", navn: "D", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://192.168.1.20:1234/v1" },
    { id: "e", navn: "E", type: "openai-kompatibel" as const, modell: "x", baseUrl: "http://localhost:1234/v1" },
  ];
  const k = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilLmStudio(k, ["m"]), true);
  assert.deepEqual(k.modeller.map((m) => m.tilbyder), ["lmstudio", "egendefinert", undefined, undefined, undefined]);
  assert.equal(kat.knyttTilLmStudio(k, ["m"]), false, "ingen endring andre gang");
});

test("et eget endepunkt på Ollamas port blir Ollama bare når Ollama har beskrevet modellen på sitt eget API", async () => {
  pa1234 = "ingen";
  const egen = { id: "egen-ollama", navn: "Qwen", type: "openai-kompatibel" as const, modell: "qwen3:8b", baseUrl: "http://127.0.0.1:11434/v1" };
  const sky = { id: "sky-ollama", navn: "GPT-OSS", type: "openai-kompatibel" as const, modell: "gpt-oss:120b", baseUrl: "http://localhost:11434/v1" };
  const annenPort = { id: "annen-port", navn: "Annen port", type: "openai-kompatibel" as const, modell: "qwen3:8b", baseUrl: "http://127.0.0.1:8080/v1" };
  konfigMed([egen, sky, annenPort], ["egendefinert/egen-ollama"]);
  try {
    // Et program på porten som svarer som Ollama på /api/tags, men ikke på /api/show: ukjent, ikke lokal.
    pa11434 = "etterligning";
    let data = await hent();
    let k = lesKonfig();
    assert.equal(k.modeller.find((m) => m.id === "egen-ollama")!.tilbyder, undefined);
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "egen-ollama")), false);
    assert.equal(data.modeller.find((m) => m.modellId === "egen-ollama")!.ukjent, true);

    // Ollama beskriver modellen på /api/show: endepunktet knyttes til Ollama og er lokalt, med stjernen.
    pa11434 = "ollama";
    data = await hent();
    k = lesKonfig();
    assert.equal(k.modeller.find((m) => m.id === "egen-ollama")!.tilbyder, "ollama");
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "egen-ollama")), true);
    assert.equal(data.modeller.find((m) => m.nokkel === "ollama/qwen3:8b")!.modellId, "egen-ollama");
    assert.ok(data.favoritter.includes("ollama/qwen3:8b"));
    // En modell Ollama sender videre til en annen vert, og en annen port, blir ikke Ollama.
    assert.equal(k.modeller.find((m) => m.id === "sky-ollama")!.tilbyder, undefined);
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "sky-ollama")), false);
    assert.equal(k.modeller.find((m) => m.id === "annen-port")!.tilbyder, undefined);
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "annen-port")), false);
  } finally {
    pa11434 = "ingen";
  }
});

test("knyttTilOllama endrer bare egne endepunkter uten tilbyder på Ollamas adresse, med en modell Ollama har bekreftet", () => {
  const modeller = [
    { id: "a", navn: "A", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:11434/v1" },
    { id: "b", navn: "B", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:11434/v1", tilbyder: "egendefinert" as const },
    { id: "c", navn: "C", type: "openai-kompatibel" as const, modell: "m", baseUrl: "https://127.0.0.1:11434/v1" },
    { id: "d", navn: "D", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://192.168.1.20:11434/v1" },
    { id: "e", navn: "E", type: "openai-kompatibel" as const, modell: "x", baseUrl: "http://localhost:11434/v1" },
    { id: "f", navn: "F", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:11500/v1" },
    { id: "g", navn: "G", type: "openai-kompatibel" as const, modell: "m", baseUrl: "http://127.0.0.1:11434/annet" },
    { id: "h", navn: "H", type: "openai-kompatibel" as const, modell: "nb-borealis-4b:Q4_K_M", baseUrl: "http://[::1]:11434/v1" },
    { id: "i", navn: "I", type: "openai-kompatibel" as const, modell: "nb-borealis-4b:Q4_K_M", baseUrl: "http://localhost:11434/v1" },
  ];
  const k = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k, "http://127.0.0.1:11434", ["m", "nb-borealis-4b:Q4_K_M"]), true);
  // localhost og 127.0.0.1 er samme vert. [::1] er en annen vert enn Ollama-adressen som svarte, så H forblir ukjent.
  assert.deepEqual(k.modeller.map((m) => m.tilbyder), ["ollama", "egendefinert", undefined, undefined, undefined, undefined, undefined, undefined, "borealis"]);
  assert.equal(kat.knyttTilOllama(k, "http://127.0.0.1:11434", ["m", "nb-borealis-4b:Q4_K_M"]), false, "ingen endring andre gang");
  // Ollama på en annen port i konfig: bare endepunkter på den porten.
  const k2 = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k2, "127.0.0.1:11500", ["m"]), true);
  assert.deepEqual(k2.modeller.map((m) => m.tilbyder), [undefined, "egendefinert", undefined, undefined, undefined, "ollama", undefined, undefined, undefined]);
  // Ollama på en annen maskin gjør ingenting lokalt.
  const k3 = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k3, "http://192.168.1.20:11434", ["m"]), false);
  // Ollama på [::1]: bare endepunkter på [::1], ikke på 127.0.0.1 eller localhost.
  const k4 = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k4, "http://[::1]:11434", ["m", "nb-borealis-4b:Q4_K_M"]), true);
  assert.deepEqual(k4.modeller.map((m) => m.tilbyder), [undefined, "egendefinert", undefined, undefined, undefined, undefined, undefined, "borealis", undefined]);
  // Vertene sammenlignes, ikke bare porten.
  assert.equal(kat.paOllamaAdresse("http://localhost:11434/v1", "127.0.0.1:11434"), true);
  assert.equal(kat.paOllamaAdresse("http://127.0.0.1:11434/v1", "localhost"), true);
  assert.equal(kat.paOllamaAdresse("http://[::1]:11434/v1", "127.0.0.1:11434"), false);
  assert.equal(kat.paOllamaAdresse("http://127.0.0.1:11434/v1", "::1"), false);
});

test("et eget endepunkt med et modellnavn uten tagg blir Ollama når Ollama har bekreftet navnet med «:latest»", async () => {
  pa1234 = "ingen";
  const utenTagg = { id: "uten-tagg", navn: "Llama", type: "openai-kompatibel" as const, modell: "llama3.2", baseUrl: "http://localhost:11434/v1" };
  const annenTagg = { id: "annen-tagg", navn: "Llama 1B", type: "openai-kompatibel" as const, modell: "llama3.2:1b", baseUrl: "http://localhost:11434/v1" };
  const ukjentNavn = { id: "ukjent-navn", navn: "Mistral", type: "openai-kompatibel" as const, modell: "mistral", baseUrl: "http://localhost:11434/v1" };
  konfigMed([utenTagg, annenTagg, ukjentNavn], ["egendefinert/uten-tagg"]);
  pa11434 = "ollama";
  medLatest = true;
  try {
    const data = await hent();
    const k = lesKonfig();
    assert.equal(k.modeller.find((m) => m.id === "uten-tagg")!.tilbyder, "ollama");
    assert.equal(k.modeller.find((m) => m.id === "uten-tagg")!.modell, "llama3.2", "navnet brukeren skrev, står uendret");
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "uten-tagg")), true);
    // Én rad for modellen, med stjernen.
    assert.deepEqual(data.modeller.filter((m) => m.tilbyder === "ollama" && /llama3\.2/.test(m.modell) && m.modellId).map((m) => m.nokkel), ["ollama/llama3.2:latest"]);
    assert.equal(data.modeller.find((m) => m.nokkel === "ollama/llama3.2:latest")!.modellId, "uten-tagg");
    assert.ok(data.favoritter.includes("ollama/llama3.2:latest"));
    // En annen tagg, eller en modell Ollama ikke har, blir ikke Ollama.
    assert.equal(k.modeller.find((m) => m.id === "annen-tagg")!.tilbyder, undefined);
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "annen-tagg")), false);
    assert.equal(k.modeller.find((m) => m.id === "ukjent-navn")!.tilbyder, undefined);
    assert.equal(erLokalModell(k.modeller.find((m) => m.id === "ukjent-navn")), false);
  } finally {
    pa11434 = "ingen";
    medLatest = false;
  }
});

test("knyttTilOllama regner et navn uten tagg som «:latest», slik Ollama gjør, og ikke noe mer", () => {
  const adresse = "http://127.0.0.1:11434/v1";
  const modeller = [
    { id: "a", navn: "A", type: "openai-kompatibel" as const, modell: "llama3.2", baseUrl: adresse },
    { id: "b", navn: "B", type: "openai-kompatibel" as const, modell: "llama3.2:latest", baseUrl: adresse },
    { id: "c", navn: "C", type: "openai-kompatibel" as const, modell: "llama3.2:1b", baseUrl: adresse },
    { id: "d", navn: "D", type: "openai-kompatibel" as const, modell: "Llama3.2", baseUrl: adresse },
    { id: "e", navn: "E", type: "openai-kompatibel" as const, modell: "llama3", baseUrl: adresse },
    { id: "f", navn: "F", type: "openai-kompatibel" as const, modell: "nb-borealis-4b", baseUrl: adresse },
    { id: "g", navn: "G", type: "openai-kompatibel" as const, modell: "llama3.2", baseUrl: "http://127.0.0.1:8080/v1" },
  ];
  const k = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k, "127.0.0.1:11434", ["llama3.2:latest", "nb-borealis-4b:Q4_K_M"]), true);
  assert.deepEqual(k.modeller.map((m) => m.tilbyder), ["ollama", "ollama", undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual(k.modeller.map((m) => m.modell), modeller.map((m) => m.modell), "modellnavnene endres ikke");
  // Ollama har bare «:latest» for «llama3.2». Et navn med en annen tagg eller uten tagg i Ollama-listen er ikke samme modell.
  const k2 = { modeller: structuredClone(modeller) };
  assert.equal(kat.knyttTilOllama(k2, "127.0.0.1:11434", ["llama3.2:1b"]), true);
  assert.deepEqual(k2.modeller.map((m) => m.tilbyder), [undefined, undefined, "ollama", undefined, undefined, undefined, undefined]);
});

test("sammeOllamaModell: et navn uten tagg er «:latest», porten i en registeradresse er ingen tagg", async () => {
  const { ollamaNavnMedTagg, sammeOllamaModell } = await import("../src/ollama.ts");
  assert.equal(ollamaNavnMedTagg("llama3.2"), "llama3.2:latest");
  assert.equal(ollamaNavnMedTagg(" llama3.2 "), "llama3.2:latest");
  assert.equal(ollamaNavnMedTagg("qwen3:8b"), "qwen3:8b");
  assert.equal(ollamaNavnMedTagg("localhost:5000/test/llama3.2"), "localhost:5000/test/llama3.2:latest");
  assert.equal(ollamaNavnMedTagg("hf.co/kari/modell:Q4_K_M"), "hf.co/kari/modell:Q4_K_M");
  assert.equal(ollamaNavnMedTagg("llama3.2@sha256:abc"), "llama3.2@sha256:abc");
  assert.equal(sammeOllamaModell("llama3.2", "llama3.2:latest"), true);
  assert.equal(sammeOllamaModell("llama3.2:latest", "llama3.2"), true);
  assert.equal(sammeOllamaModell("llama3.2", "llama3.2:1b"), false);
  assert.equal(sammeOllamaModell("llama3.2", "llama3"), false);
  assert.equal(sammeOllamaModell("Llama3.2", "llama3.2:latest"), false);
});
