/**
 * Personvernet i modellkatalogen: ingen forespørsel går til en tilbyder før det
 * finnes en nøkkel der, bortsett fra OpenRouters offentlige liste når `offentligeOppslag` er på. Lokale tjenere spørres
 * bare på 127.0.0.1 og localhost. `fetch` er byttet ut, så ingenting går ut på nettet.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-personvern-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-personvern-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));
process.env.OLLAMA_HOST = "127.0.0.1:11434";
for (const n of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];

const forespurt: { url: string; auth?: string }[] = [];
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  const h = new Headers(init?.headers);
  forespurt.push({ url, auth: h.get("authorization") ?? h.get("x-api-key") ?? undefined });
  if (url.startsWith("https://openrouter.ai/api/v1/models")) {
    return Response.json({ data: [{ id: "qwen/qwen3-coder", name: "Qwen: Qwen3 Coder", created: 1790000000, context_length: 262144, supported_parameters: ["tools"] }] });
  }
  if (url.startsWith("https://generativelanguage.googleapis.com/")) return Response.json({ data: [{ id: "models/gemini-4-hydrogen" }] });
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lagreKonfig, standardKonfig, lagreNokler, slettNokkel, tilbyderNokkelnavn } = await import("../src/konfig.ts");

async function hentVerter(oppsett: (k: ReturnType<typeof standardKonfig>) => void): Promise<Set<string>> {
  const k = standardKonfig();
  oppsett(k);
  lagreKonfig(k);
  fs.rmSync(path.join(hjem, "modellkatalog.json"), { force: true });
  forespurt.length = 0;
  const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { vanlig: 2000, frisk: 2000 } });
  await katalog.hent(true);
  await katalog.stopp();
  return new Set(forespurt.map((f) => new URL(f.url).hostname));
}

test.after(() => fs.rmSync(hjem, { recursive: true, force: true }));

test("uten nøkler og uten offentlige oppslag går ingenting ut av maskinen", async () => {
  const verter = await hentVerter((k) => (k.modellkatalog.offentligeOppslag = false));
  assert.deepEqual([...verter], ["127.0.0.1"]);
});

test("med offentlige oppslag går bare OpenRouters offentlige liste ut, uten nøkkel", async () => {
  const verter = await hentVerter((k) => (k.modellkatalog.offentligeOppslag = true));
  assert.deepEqual([...verter].sort(), ["127.0.0.1", "openrouter.ai"]);
  assert.ok(forespurt.filter((f) => f.url.includes("openrouter.ai")).every((f) => !f.auth));
});

test("med en Gemini-nøkkel går bare generativelanguage.googleapis.com ut i tillegg", async () => {
  lagreNokler({ [tilbyderNokkelnavn("gemini")]: "test-gemini-nokkel" });
  const verter = await hentVerter((k) => (k.modellkatalog.offentligeOppslag = true));
  assert.deepEqual([...verter].sort(), ["127.0.0.1", "generativelanguage.googleapis.com", "openrouter.ai"]);
  const gemini = forespurt.find((f) => f.url.includes("generativelanguage"))!;
  assert.equal(gemini.url, "https://generativelanguage.googleapis.com/v1beta/openai/models");
  assert.equal(gemini.auth, "Bearer test-gemini-nokkel");
});

test("en Ollama-adresse som ikke er på maskinen, spørres ikke", async () => {
  const verter = await hentVerter((k) => {
    k.modellkatalog.offentligeOppslag = false;
    k.borealis.ollamaUrl = "http://ollama.eksempel.no:11434";
  });
  assert.ok(!verter.has("ollama.eksempel.no"));
  assert.deepEqual([...verter].filter((v) => v !== "127.0.0.1" && v !== "generativelanguage.googleapis.com"), []);
  assert.equal(kat.erLoopback("http://localhost:11434"), true);
  assert.equal(kat.erLoopback("http://[::1]:11434"), true);
  assert.equal(kat.erLoopback("http://192.168.1.10:11434"), false);
});

test("eldre Ollama uten capabilities i /api/tags: /api/show spørres, bare på maskinen", async () => {
  const forrige = globalThis.fetch;
  const kall: string[] = [];
  globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
    const url = String(inn instanceof Request ? inn.url : inn);
    kall.push(url);
    if (url === "http://127.0.0.1:11434/api/tags") return Response.json({ models: [{ name: "llama3.1:8b" }, { name: "gemma3:4b" }] });
    if (url === "http://127.0.0.1:11434/api/show") {
      const navn = JSON.parse(String(init?.body)).model;
      return Response.json({ capabilities: navn === "llama3.1:8b" ? ["completion", "tools"] : ["completion"] });
    }
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  const k = standardKonfig();
  k.modellkatalog.offentligeOppslag = false;
  lagreKonfig(k);
  slettNokkel(tilbyderNokkelnavn("gemini"));
  const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { vanlig: 2000, frisk: 2000 } });
  const svar = await katalog.hent(true);
  await katalog.stopp();
  globalThis.fetch = forrige;
  const ollama = Object.fromEntries(svar.modeller.filter((m) => m.tilbyder === "ollama").map((m) => [m.modell, m.verktoy]));
  assert.deepEqual(ollama, { "llama3.1:8b": true, "gemma3:4b": false });
  assert.ok(kall.every((u) => new URL(u).hostname === "127.0.0.1"));
});
