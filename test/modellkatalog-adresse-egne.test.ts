/**
 * Modellkatalogen, Ollama-adressen og egne endepunkter:
 * - Med en Ollama-adresse utenfor maskinen (OLLAMA_HOST eller Innstillinger) sier Ollama og NB Borealis «Adressen er
 *   ikke på denne maskinen», uten «Start» eller «Last ned», og adressen spørres ikke.
 * - To egne endepunkter med samme modellnavn blir to rader, med hver sin nøkkel («egendefinert/<id>») og hvert sitt navn.
 * `fetch` er byttet ut, så ingenting går ut på nettet. Et falskt «ollama»-program ligger først i PATH.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-adresse-"));
process.env.LEIV_HJEM = hjem;
process.env.HOME = hjem;
process.env.USERPROFILE = hjem;
// Adressen leses når konfig.ts lastes (standardverdien for borealis.ollamaUrl).
process.env.OLLAMA_HOST = "http://192.0.2.2:11434";
for (const n of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];

// «ollama» finnes i PATH, slik at en lokal adresse uten tjener gir «Kjører ikke» og «Start» (og ikke «Last ned»).
const bin = path.join(hjem, "bin");
fs.mkdirSync(bin);
const startet = path.join(hjem, "ollama-startet");
fs.writeFileSync(path.join(bin, "ollama"), `#!/bin/sh\ntouch "${startet}"\n`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "ollama.cmd"), `@echo off\r\necho.> "${startet}"\r\n`);
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;

const spurt: string[] = [];
globalThis.fetch = (async (inn: string | URL | Request) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  spurt.push(url);
  // En Ollama svarer på den andre maskinen, men katalogen skal ikke spørre den.
  if (url.startsWith("http://192.0.2.2:11434/api/tags")) return Response.json({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", capabilities: ["completion"] }] });
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lagreKonfig, lesKonfig, standardKonfig, oppdaterKonfig } = await import("../src/konfig.ts");
const { OLLAMA_IKKE_LOKAL } = await import("../src/ollama.ts");

const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { vanlig: 500, frisk: 500 } });
async function kall(metode: string, sti: string, kropp: Record<string, unknown> = {}): Promise<{ status: number; data: any }> {
  const url = new URL(`http://127.0.0.1${sti}`);
  const del = url.pathname.split("/").filter(Boolean);
  let ut = { status: 0, data: undefined as any };
  await katalog.rute({ metode, del, url, kropp, req: {} as any, res: {} as any }, { json: (status, data) => void (ut = { status, data }), sse: () => () => {}, sendHendelse: () => {} });
  return ut;
}

test.after(async () => {
  await katalog.stopp();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("Ollama-adresse utenfor maskinen: «Adressen er ikke på denne maskinen», ingen handling, og adressen spørres ikke", async () => {
  lagreKonfig(standardKonfig());
  assert.equal(lesKonfig().borealis.ollamaUrl, "http://192.0.2.2:11434", "OLLAMA_HOST gir adressen");
  spurt.length = 0;
  const k = await katalog.hent(true);
  for (const id of ["ollama", "borealis"]) {
    const t = k.tilbydere.find((x) => x.id === id)!;
    assert.equal(t.merknad, "Adressen er ikke på denne maskinen", id);
    assert.equal(t.handling, null, `${id}: verken «Start» eller «Last ned»`);
    assert.equal(t.tilgjengelig, false, id);
    assert.equal(t.feil, OLLAMA_IKKE_LOKAL, id);
  }
  assert.ok(!spurt.some((u) => u.includes("192.0.2.2")), spurt.join(", "));
  assert.deepEqual(k.modeller.filter((m) => m.tilbyder === "ollama"), []);

  // «Start» hjelper ikke: ruten sier hvorfor og starter ikke en lokal Ollama.
  const start = await kall("POST", "/api/modellkatalog/ollama/start");
  assert.equal(start.status, 409);
  assert.equal(start.data.feil, OLLAMA_IKKE_LOKAL);
  assert.equal(fs.existsSync(startet), false);

  // Samme med adressen fra Innstillinger.
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://ollama.eksempel.no:11434"));
  const fra = (await katalog.hent(true)).tilbydere.find((x) => x.id === "borealis")!;
  assert.deepEqual([fra.merknad, fra.handling], ["Adressen er ikke på denne maskinen", null]);
});

test("Ollama på maskinen er som før: «Kjører ikke» med «Start» når Ollama er installert", async () => {
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://127.0.0.1:9"));
  const k = await katalog.hent(true);
  const ollama = k.tilbydere.find((x) => x.id === "ollama")!;
  assert.deepEqual([ollama.merknad, ollama.handling, ollama.feil], ["Kjører ikke", "start", undefined]);
  const borealis = k.tilbydere.find((x) => x.id === "borealis")!;
  assert.equal(borealis.handling, "last-ned");
  assert.notEqual(borealis.merknad, "Adressen er ikke på denne maskinen");
});

test("to egne endepunkter med samme modellnavn blir to rader med egne nøkler og navn", async () => {
  const k = standardKonfig();
  k.borealis.ollamaUrl = "http://127.0.0.1:9";
  k.modeller.push(
    { id: "falsk-lokal-m1", navn: "Falsk lokal", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:8900/v1", modell: "falsk" },
    { id: "falsk-treg-m2", navn: "Falsk treg", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:8901/v1", modell: "falsk" },
  );
  k.standardModell = "falsk-treg-m2";
  // En favoritt fra en eldre versjon, med den gamle nøkkelen.
  k.modellkatalog.favoritter = ["egendefinert/falsk"];
  lagreKonfig(k);

  const katalogen = await katalog.hent(false);
  const egne = katalogen.modeller.filter((m) => m.tilbyder === "egendefinert");
  assert.deepEqual(
    egne.map((m) => [m.nokkel, m.navn, m.modell, m.modellId]),
    [
      ["egendefinert/falsk-lokal-m1", "Falsk lokal", "falsk", "falsk-lokal-m1"],
      ["egendefinert/falsk-treg-m2", "Falsk treg", "falsk", "falsk-treg-m2"],
    ],
  );
  assert.equal(new Set(katalogen.modeller.map((m) => m.nokkel)).size, katalogen.modeller.length, "alle nøklene er unike");
  assert.equal(katalogen.tilbydere.find((t) => t.id === "egendefinert")!.antall, 2);
  // Den valgte modellen («Falsk treg») har sin egen rad, så haken kan stå på den.
  assert.equal(egne.find((m) => m.modellId === lesKonfig().standardModell)?.navn, "Falsk treg");

  // Den gamle favorittnøkkelen gjelder det første endepunktet, og går bort når favoritten fjernes.
  assert.deepEqual(katalogen.favoritter, ["egendefinert/falsk-lokal-m1"]);
  const av = await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "egendefinert/falsk-lokal-m1", favoritt: false });
  assert.equal(av.status, 200);
  assert.deepEqual(av.data.favoritter, []);
  assert.deepEqual(lesKonfig().modellkatalog.favoritter, []);
  const pa = await kall("POST", "/api/modellkatalog/favoritt", { nokkel: "egendefinert/falsk-treg-m2", favoritt: true });
  assert.deepEqual(pa.data.favoritter, ["egendefinert/falsk-treg-m2"]);
  assert.deepEqual((await katalog.hent(false)).favoritter, ["egendefinert/falsk-treg-m2"]);
});
