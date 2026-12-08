/**
 * Personvernmerkingen av modeller (erLokal i ui/src/api.ts): «Lokal – data forlater ikke maskinen» skal bare
 * vises når modellen faktisk kjører på maskinen. Typen alene holder ikke for «Annet» (OpenAI-kompatibel).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { erLokal } = await import("../ui/src/api.ts");

test("Ollama er lokal", () => {
  assert.equal(erLokal({ type: "ollama" }), true);
});

test("abonnementer og API-er er sky", () => {
  for (const type of ["claude-code", "codex", "anthropic", "openai"] as const) assert.equal(erLokal({ type }), false, type);
});

test("OpenAI-kompatibel: på maskinen er lokal når tjenesten er kjent eller bekreftet, på nettet er sky", () => {
  assert.equal(erLokal({ type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://localhost:1234/v1" }), true);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "http://127.0.0.1:8000/v1", bekreftetLokal: true }), true);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "http://localhost:1234/v1" }), false);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "http://127.0.0.1:8000/v1" }), false);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "https://openrouter.ai/api/v1" }), false);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "https://min.openai.azure.com/openai" }), false);
  assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: "https://api.mistral.ai/v1" }), false);
});

test("Andre maskiner i eget nettverk vises som eksterne modeller", () => {
  for (const u of ["http://192.168.1.20:1234/v1", "http://10.0.0.5:8000/v1", "http://gpuboks:8000/v1", "http://studio.local:1234/v1", "http://[fd12::1]:8000/v1"]) {
    assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: u }), false, u);
  }
  for (const u of ["http://api.eksempel.no/v1", "http://203.0.113.5:8000/v1", "https://192.168.1.20/v1"]) {
    assert.equal(erLokal({ type: "openai-kompatibel", baseUrl: u }), false, u);
  }
});

test("ingen modell er ikke lokal", () => {
  assert.equal(erLokal(undefined), false);
});
