/**
 * Standardtemperaturen for lokale modeller (src/leverandorer/openai.ts). Ollama bruker 1,0 på /v1 når klienten ikke sender
 * noe, og da glipper NB Borealis 4B oftere på planlagte oppgaver. Ollama og LM Studio får derfor LOKAL_TEMPERATUR, mens
 * skytjenestene ikke får noen temperatur fra Leiv. Planlagte kjøringer med Ollama og LM Studio får PLANLAGT_TEMPERATUR (0,2).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-temperatur-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { LOKAL_TEMPERATUR, PLANLAGT_TEMPERATUR, lagOpenAIKlient, lokalTjener } = await import("../src/leverandorer/openai.ts");
const { lagLeverandor } = await import("../src/leverandorer/index.ts");
const { lesKonfig } = await import("../src/konfig.ts");
type Modellklient = ReturnType<typeof lagOpenAIKlient>;

/** En falsk OpenAI-kompatibel server som husker kroppen i hver forespørsel og svarer «Hei.» som strøm. */
async function falskServer(): Promise<{ url: string; kropper: Record<string, unknown>[]; lukk: () => Promise<void> }> {
  const kropper: Record<string, unknown>[] = [];
  const s = http.createServer((q, r) => {
    let data = "";
    q.on("data", (d) => (data += d));
    q.on("end", () => {
      // Tjeneren har bare /v1: /api/show (ollamachat.ts) får 404, så turen går til /v1 som før.
      if (q.url?.startsWith("/api/")) return void r.writeHead(404).end();
      kropper.push(JSON.parse(data));
      r.writeHead(200, { "content-type": "text/event-stream" });
      r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hei." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return { url, kropper, lukk: () => new Promise<void>((ok) => s.close(() => ok())) };
}

const tur = (klient: Modellklient) =>
  klient.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: () => {} });

test("LOKAL_TEMPERATUR er lavere enn Ollamas 1,0, og planlagte kjøringer får enda lavere", () => {
  assert.ok(LOKAL_TEMPERATUR > 0 && LOKAL_TEMPERATUR < 1);
  assert.equal(PLANLAGT_TEMPERATUR, 0.2);
});

test("lokalTjener kjenner igjen tilbyderen på egen maskin, ikke porten alene", () => {
  for (const navn of ["ollama", "borealis", "lmstudio"]) {
    assert.equal(lokalTjener("http://127.0.0.1:9000/v1", navn), navn === "lmstudio" ? "lmstudio" : "ollama");
    assert.equal(lokalTjener("https://10.0.0.5:9000/v1", navn), undefined);
  }
  assert.equal(lokalTjener("http://127.0.0.1:11434/v1", "ollama"), "ollama");
  // Porten alene sier ikke at det er Ollama eller LM Studio. Samme svar som personvernet (kjentLokalTjeneste).
  assert.equal(lokalTjener("http://127.0.0.1:11434/v1"), undefined);
  assert.equal(lokalTjener("http://[::1]:11434/v1"), undefined);
  assert.equal(lokalTjener("http://localhost:1234/v1"), undefined);
  assert.equal(lokalTjener("http://127.0.0.1:1234/v1"), undefined);
  assert.equal(lokalTjener("http://127.0.0.1:11434/v1", "egendefinert"), undefined);
  // En annen tilbyder på samme port, en annen maskin eller en annen port er ikke Ollama eller LM Studio.
  assert.equal(lokalTjener("http://127.0.0.1:1234/v1", "egendefinert"), undefined);
  assert.equal(lokalTjener("http://192.168.1.20:11434/v1"), undefined);
  assert.equal(lokalTjener("http://127.0.0.1:8000/v1"), undefined);
  assert.equal(lokalTjener("https://api.openai.com/v1"), undefined);
  assert.equal(lokalTjener("ikke en adresse"), undefined);
});

test("Ollama og LM Studio får LOKAL_TEMPERATUR, andre endepunkter ingen temperatur", async () => {
  const s = await falskServer();
  try {
    const konfig = lesKonfig();
    const mcp = () => ({}) as never;
    // Ollama-modeller (også Borealis) går gjennom /v1 på Ollama-adressen.
    await tur(lagLeverandor({ id: "ollama-borealis", navn: "NB Borealis 4B", type: "ollama", modell: "borealis", baseUrl: s.url }, konfig, mcp) as Modellklient);
    // LM Studio valgt i modellvelgeren (tilbyder satt), på en annen port enn standarden.
    await tur(lagLeverandor({ id: "lm", navn: "LM Studio", type: "openai-kompatibel", tilbyder: "lmstudio", modell: "m", baseUrl: `${s.url}/v1` }, konfig, mcp) as Modellklient);
    // Et eget endepunkt (vLLM, llama.cpp …) får tjenestens egen standard.
    await tur(lagLeverandor({ id: "eget", navn: "Eget", type: "openai-kompatibel", modell: "m", baseUrl: `${s.url}/v1` }, konfig, mcp) as Modellklient);
    // Brukerens egen verdi går foran.
    await tur(lagOpenAIKlient({ baseUrl: `${s.url}/v1`, modell: "m", tilbyder: "ollama", temperatur: 0.2 }));

    assert.equal(s.kropper.length, 4);
    assert.equal(s.kropper[0].temperature, LOKAL_TEMPERATUR);
    assert.equal(s.kropper[0].model, "borealis:local");
    assert.equal(s.kropper[1].temperature, LOKAL_TEMPERATUR);
    assert.ok(!("temperature" in s.kropper[2]), "eget endepunkt skal ikke få temperatur");
    assert.equal(s.kropper[3].temperature, 0.2);
  } finally {
    await s.lukk();
  }
});

test("planlagte kjøringer: Ollama og LM Studio får PLANLAGT_TEMPERATUR, skytjenester fortsatt ingen", async () => {
  const s = await falskServer();
  try {
    const konfig = lesKonfig();
    const mcp = () => ({}) as never;
    const planlagt = { planlagt: true };
    await tur(lagLeverandor({ id: "ollama-borealis", navn: "NB Borealis 4B", type: "ollama", modell: "borealis", baseUrl: s.url }, konfig, mcp, planlagt) as Modellklient);
    await tur(lagLeverandor({ id: "lm", navn: "LM Studio", type: "openai-kompatibel", tilbyder: "lmstudio", modell: "m", baseUrl: `${s.url}/v1` }, konfig, mcp, planlagt) as Modellklient);
    await tur(lagLeverandor({ id: "eget", navn: "Eget", type: "openai-kompatibel", modell: "m", baseUrl: `${s.url}/v1` }, konfig, mcp, planlagt) as Modellklient);
    // Uten `planlagt` (vanlig samtale) er det som før.
    await tur(lagLeverandor({ id: "ollama-borealis", navn: "NB Borealis 4B", type: "ollama", modell: "borealis", baseUrl: s.url }, konfig, mcp) as Modellklient);
    assert.equal(s.kropper[0].temperature, PLANLAGT_TEMPERATUR);
    assert.equal(s.kropper[1].temperature, PLANLAGT_TEMPERATUR);
    assert.ok(!("temperature" in s.kropper[2]), "eget endepunkt skal ikke få temperatur");
    assert.equal(s.kropper[3].temperature, LOKAL_TEMPERATUR);
  } finally {
    await s.lukk();
  }
});
