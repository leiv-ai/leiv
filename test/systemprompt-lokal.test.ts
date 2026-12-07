/**
 * Personvernlinjen i instruksen: bare modeller som kjører på maskinen, får høre at data ikke forlater den. Typen
 * «openai-kompatibel» er også Gemini, Mistral, OpenRouter og egne tjenere i skyen, så adressen avgjør (erLokalModell).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-instruks-lokal-"));
process.env.LEIV_HJEM = hjem;

const { byggSystemprompt } = await import("../src/agent/systemprompt.ts");
const { erLokalModell } = await import("../src/modelladresse.ts");
const { lesKonfig } = await import("../src/konfig.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const LOKAL = /data forlater ikke maskinen/;
const SKY = /Du kjører på en skytjeneste/;

const modeller = {
  gemini: { type: "openai-kompatibel" as const, baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  openrouter: { type: "openai-kompatibel" as const, baseUrl: "https://openrouter.ai/api/v1" },
  egen: { type: "openai-kompatibel" as const, baseUrl: "https://llm.example.org/v1" },
  lmstudio: { type: "openai-kompatibel" as const, tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" },
  bekreftet: { type: "openai-kompatibel" as const, baseUrl: "http://127.0.0.1:1337/v1", bekreftetLokal: true },
  ukjent: { type: "openai-kompatibel" as const, baseUrl: "http://127.0.0.1:1337/v1" },
  ollama: { type: "ollama" as const },
  anthropic: { type: "anthropic" as const },
};

for (const utenVerktoy of [false, true]) {
  test(`skymodeller får skyteksten, lokale den lokale (${utenVerktoy ? "kort" : "full"} instruks)`, () => {
    for (const [navn, m] of Object.entries(modeller)) {
      const s = byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: "/tmp/x", tilgang: "spor-forst", leverandor: m.type, lokal: erLokalModell(m), borealisInstallert: false, utenVerktoy });
      const lokal = navn === "lmstudio" || navn === "ollama" || navn === "bekreftet";
      assert.match(s, lokal ? LOKAL : SKY, navn);
      assert.doesNotMatch(s, lokal ? SKY : LOKAL, navn);
    }
  });
}

test("uten svaret fra erLokalModell regnes bare Ollama som lokal", () => {
  const s = (leverandor: "ollama" | "openai-kompatibel") =>
    byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: "/tmp/x", tilgang: "spor-forst", leverandor, borealisInstallert: false });
  assert.match(s("ollama"), LOKAL);
  assert.match(s("openai-kompatibel"), SKY);
});

test("løkken og modellbyttet sender med om modellen er lokal", () => {
  const les = (f: string) => fs.readFileSync(path.join(import.meta.dirname, "..", f), "utf8");
  assert.match(les("src/agent/lokke.ts"), /leverandor: modell\.type,\s*lokal: erLokalModell\(modell\),/);
  assert.match(les("src/agent/modellbytte.ts"), /leverandor: valg\.til\.type,\s*lokal: erLokalModell\(valg\.til\),/);
});
