/**
 * Ollama-adressen: én felles regel. OLLAMA_HOST=0.0.0.0 og 0.0.0.0:11434 gir 127.0.0.1:11434, porten 11434 legges
 * til når den mangler, og en adresse utenfor maskinen spørres aldri: ikke av /api/status, Borealis-sjekken,
 * språkvasken eller modellkatalogen. Ingen nettverk utenfor maskinen (fetch til andre adresser registreres og avvises).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ollama-adresse-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
// Ollama selv anbefaler dette for å dele Ollama på nettverket. Før ble det http://0.0.0.0 (port 80).
process.env.OLLAMA_HOST = "0.0.0.0";

// Alle forespørsler fra serveren og modulene går gjennom fetch. Andre adresser enn 127.0.0.1 svarer aldri.
const forespurt: string[] = [];
const ekteFetch = globalThis.fetch;
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  forespurt.push(url);
  if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) return ekteFetch(inn, init);
  throw new TypeError("fetch failed");
}) as typeof fetch;

const { normaliserOllamaUrl, erLoopbackUrl, OLLAMA_STANDARD_URL, lesKonfig, lagreKonfig, standardKonfig, oppdaterKonfig } = await import("../src/konfig.ts");
const { ollamaTilgjengelig, ollamaModeller, lastNedModell, ollamaChat, lokalOllamaUrl } = await import("../src/ollama.ts");
const { borealisStatus, sprakvask } = await import("../src/borealis.ts");
const { startServer } = await import("../src/server.ts");

/** En falsk Ollama på 127.0.0.1 som svarer på /api/version og /api/tags. */
const falsk = http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.13.0" }));
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 3_300_000_000, capabilities: ["completion"] }] }));
  res.statusCode = 404;
  res.end("{}");
});
await new Promise<void>((r) => falsk.listen(0, "127.0.0.1", () => r()));
const falskPort = (falsk.address() as net.AddressInfo).port;

after(() => {
  falsk.close();
  globalThis.fetch = ekteFetch;
  fs.rmSync(rot, { recursive: true, force: true });
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

const UTENFOR = "http://192.0.2.2:8131";
const utenfor = () => forespurt.filter((u) => u.includes("192.0.2.2"));

test("normaliserOllamaUrl: 0.0.0.0, [::] og tom vert blir 127.0.0.1, og porten 11434 legges til når den mangler", () => {
  const tilfeller: [string, string][] = [
    ["0.0.0.0", "http://127.0.0.1:11434"],
    ["0.0.0.0:11434", "http://127.0.0.1:11434"],
    [":11434", "http://127.0.0.1:11434"],
    ["[::]:11434", "http://127.0.0.1:11434"],
    ["::", "http://127.0.0.1:11434"],
    ["http://0.0.0.0", "http://127.0.0.1:11434"],
    ["http://0.0.0.0:8080/", "http://127.0.0.1:8080"],
    ["127.0.0.1:11434", "http://127.0.0.1:11434"],
    ["localhost", "http://localhost:11434"],
    ["http://localhost:11434/", "http://localhost:11434"],
    ["http://127.0.0.1:80", "http://127.0.0.1:80"],
    ["::1", "http://[::1]:11434"],
    ["192.0.2.2:8131", "http://192.0.2.2:8131"],
    ["", "http://127.0.0.1:11434"],
    ["ftp://127.0.0.1", "http://127.0.0.1:11434"],
  ];
  for (const [inn, ut] of tilfeller) assert.equal(normaliserOllamaUrl(inn), ut, JSON.stringify(inn));
  assert.equal(OLLAMA_STANDARD_URL, "http://127.0.0.1:11434", "OLLAMA_HOST=0.0.0.0");
  assert.equal(erLoopbackUrl("http://192.0.2.2:8131"), false);
  assert.equal(lokalOllamaUrl("0.0.0.0:11434"), "http://127.0.0.1:11434");
  assert.equal(lokalOllamaUrl(UTENFOR), null);
});

test("en lagret adresse fra eldre versjoner (http://0.0.0.0) leses som 127.0.0.1:11434", () => {
  const k = standardKonfig();
  k.borealis.ollamaUrl = "http://0.0.0.0";
  fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify(k));
  assert.equal(lesKonfig().borealis.ollamaUrl, "http://127.0.0.1:11434");
});

test("en adresse utenfor maskinen spørres aldri: status, modeller, nedlasting, Borealis og språkvask", async () => {
  forespurt.length = 0;
  assert.equal(await ollamaTilgjengelig(UTENFOR), false);
  assert.deepEqual(await ollamaModeller(UTENFOR), []);
  await assert.rejects(lastNedModell(UTENFOR, "qwen3:1.7b", () => {}), /bare Ollama på denne maskinen/);
  await assert.rejects(ollamaChat(UTENFOR, "x", []), /bare Ollama på denne maskinen/);
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = UTENFOR));
  assert.deepEqual(await borealisStatus(), { ollama: false, installert: false });
  const vask = await sprakvask("Hei på deg.");
  assert.equal(vask.vasket, false);
  assert.deepEqual(utenfor(), []);
});

test("GET /api/status og modellkatalogen er enige, og ingen av dem kontakter en adresse utenfor maskinen", async () => {
  lagreKonfig(standardKonfig());
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = async (sti: string, init: RequestInit = {}) => {
    const r = await ekteFetch(`${leiv.url}/api${sti}`, { ...init, headers: { "x-leiv-token": leiv.token, "content-type": "application/json", ...(init.headers ?? {}) } });
    return { status: r.status, data: (await r.json()) as any };
  };
  try {
    // Adressen utenfor maskinen: verken status eller katalogen spør den.
    forespurt.length = 0;
    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = UTENFOR));
    const s1 = await api("/status");
    assert.equal(s1.status, 200);
    assert.equal(s1.data.ollama.tilgjengelig, false);
    assert.equal(s1.data.borealis.installert, false);
    const k1 = await api("/modellkatalog?frisk=1");
    assert.equal(k1.data.tilbydere.find((t: { id: string }) => t.id === "ollama").tilgjengelig, false);
    assert.deepEqual(utenfor(), [], "ingen forespørsel til 192.0.2.2");

    // POST /api/konfig med 0.0.0.0 lagres som 127.0.0.1, og da virker begge.
    const lagret = await api("/konfig", { method: "POST", body: JSON.stringify({ ollamaUrl: `http://0.0.0.0:${falskPort}/` }) });
    assert.equal(lagret.status, 200);
    assert.equal(lagret.data.borealis.ollamaUrl, `http://127.0.0.1:${falskPort}`);
    const s2 = await api("/status");
    assert.equal(s2.data.ollama.tilgjengelig, true);
    assert.equal(s2.data.borealis.installert, true);
    const k2 = await api("/modellkatalog?frisk=1");
    assert.equal(k2.data.tilbydere.find((t: { id: string }) => t.id === "ollama").tilgjengelig, true);
    assert.equal(k2.data.tilbydere.find((t: { id: string }) => t.id === "borealis").tilgjengelig, true);
    assert.deepEqual(utenfor(), []);
  } finally {
    await leiv.stopp();
  }
});

test("samtaler og tilgjengeligheten følger samme regel: en Ollama-adresse utenfor maskinen gir en norsk Turfeil", async () => {
  const { lagLeverandor } = await import("../src/leverandorer/index.ts");
  const { modelltilgang } = await import("../src/agenter/tilgjengelighet.ts");
  const { Turfeil } = await import("../src/agent/typer.ts");
  const { OLLAMA_IKKE_LOKAL } = await import("../src/ollama.ts");
  forespurt.length = 0;
  const mcp = () => ({ LEIV_URL: "", LEIV_TOKEN: "" });
  const k = standardKonfig();
  const medAdresse = { id: "o1", navn: "Ollama", type: "ollama" as const, modell: "qwen3:1.7b", baseUrl: UTENFOR };
  const utenAdresse = { id: "o2", navn: "Ollama", type: "ollama" as const, modell: "qwen3:1.7b" };

  // Modellens egen adresse utenfor maskinen.
  assert.throws(
    () => lagLeverandor(medAdresse, k, mcp),
    (e: unknown) => e instanceof Turfeil && e.message === OLLAMA_IKKE_LOKAL && e.kode === "trenger-tilsyn" && e.hvem.tilbyder === "ollama",
  );
  assert.deepEqual(await modelltilgang(medAdresse, k), { tilgjengelig: false, grunn: OLLAMA_IKKE_LOKAL });

  // Ollama-adressen i konfigurasjonen utenfor maskinen, og modellen uten egen adresse.
  k.borealis.ollamaUrl = UTENFOR;
  assert.throws(() => lagLeverandor(utenAdresse, k, mcp), (e: unknown) => e instanceof Turfeil && e.message === OLLAMA_IKKE_LOKAL);
  assert.deepEqual(await modelltilgang(utenAdresse, k), { tilgjengelig: false, grunn: OLLAMA_IKKE_LOKAL });

  // 0.0.0.0 er denne maskinen: den godtas og spørres på 127.0.0.1.
  assert.equal(lagLeverandor({ ...medAdresse, baseUrl: "http://0.0.0.0:11434" }, k, mcp).type, "modell");
  assert.deepEqual(utenfor(), [], "ingen forespørsel til 192.0.2.2");
});
