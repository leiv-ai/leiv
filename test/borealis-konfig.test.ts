/**
 * POST /api/konfig med `borealisModell`: veiviseren slår på NB Borealis som allerede finnes i Ollama og lagrer
 * modellen som er installert. Bare navn som finnes i Ollama og inneholder «borealis» godtas. `borealisAktiv: true`
 * opphever også et tidligere «Nei takk» (`avslatt`).
 */
import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-borealis-konfig-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";

const BOREALIS_4B = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
let ekstraModeller: { name: string; size: number; remote_host?: string; details?: { parameter_size: string } }[] = [];
let sisteVaskemodell: string | undefined;

/** En falsk Ollama på 127.0.0.1 med én Borealis-modell og én annen modell. */
const falsk = http.createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.13.0" }));
  if (req.url === "/api/tags") {
    return res.end(
      JSON.stringify({
        models: [
          { name: BOREALIS_4B, size: 3_300_000_000 },
          { name: "qwen3:1.7b", size: 1_400_000_000 },
          ...ekstraModeller,
        ],
      }),
    );
  }
  if (req.url === "/api/chat") {
    const deler = [];
    for await (const del of req) deler.push(del);
    sisteVaskemodell = JSON.parse(Buffer.concat(deler).toString()).model;
    return res.end(JSON.stringify({ message: { content: "Vi leser sammen." } }));
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise<void>((r) => falsk.listen(0, "127.0.0.1", () => r()));
const falskPort = (falsk.address() as net.AddressInfo).port;
process.env.OLLAMA_HOST = `127.0.0.1:${falskPort}`;

const { lesKonfig, oppdaterKonfig, BOREALIS_27B } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
});
after(async () => {
  await leiv.stopp();
  falsk.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

const lagre = async (kropp: Record<string, unknown>) => {
  const r = await fetch(`${leiv.url}/api/konfig`, {
    method: "POST",
    headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: JSON.stringify(kropp),
  });
  return { status: r.status, data: (await r.json()) as any };
};

test("bytte fra installert 27B til installert 4B gjelder også neste språkvask", async () => {
  const stor = "lokal/nb-borealis:mitt-valg";
  ekstraModeller = [
    { name: stor, size: 17_000_000_000, details: { parameter_size: "27.4B" } },
    { name: "borealis:27b-cloud", size: 0, remote_host: "ekstern" },
  ];
  const { borealisStatus, sprakvask } = await import("../src/borealis.ts");
  try {
    assert.equal((await lagre({ borealisAktiv: true, borealisModell: stor })).status, 200);
    const status = await borealisStatus();
    assert.equal(status.modell, stor);
    assert.deepEqual(status.varianter, { "4b": BOREALIS_4B, "27b": stor });
    assert.equal((await lagre({ borealisAktiv: true, borealisModell: status.varianter!["4b"] })).status, 200);
    assert.equal((await borealisStatus()).modell, BOREALIS_4B);
    const vask = await sprakvask("Vi leser sammen.");
    assert.equal(vask.vasket, true);
    assert.equal(vask.modell, BOREALIS_4B);
    assert.equal(sisteVaskemodell, BOREALIS_4B + ":local");
  } finally {
    ekstraModeller = [];
  }
});

test("borealisAktiv med borealisModell: Borealis slås på med modellen fra Ollama, og «Nei takk» oppheves", async () => {
  oppdaterKonfig((k) => {
    k.borealis.aktiv = false;
    k.borealis.avslatt = true;
    k.borealis.modell = BOREALIS_27B;
  });
  const r = await lagre({ borealisAktiv: true, borealisModell: BOREALIS_4B });
  assert.equal(r.status, 200);
  assert.equal(r.data.borealis.aktiv, true);
  assert.equal(r.data.borealis.avslatt, false);
  assert.equal(r.data.borealis.modell, BOREALIS_4B);
  assert.deepEqual(
    { aktiv: lesKonfig().borealis.aktiv, avslatt: lesKonfig().borealis.avslatt, modell: lesKonfig().borealis.modell },
    { aktiv: true, avslatt: false, modell: BOREALIS_4B },
  );
});

test("store og små bokstaver spiller ingen rolle, og navnet lagres slik Ollama skriver det", async () => {
  oppdaterKonfig((k) => void (k.borealis.modell = BOREALIS_27B));
  const r = await lagre({ borealisModell: BOREALIS_4B.toUpperCase() });
  assert.equal(r.status, 200);
  assert.equal(r.data.borealis.modell, BOREALIS_4B);
});

test("borealisAktiv alene opphever også «Nei takk», og av lar det stå", async () => {
  oppdaterKonfig((k) => {
    k.borealis.aktiv = false;
    k.borealis.avslatt = true;
  });
  const pa = await lagre({ borealisAktiv: true });
  assert.equal(pa.status, 200);
  assert.equal(pa.data.borealis.aktiv, true);
  assert.equal(pa.data.borealis.avslatt, false);

  oppdaterKonfig((k) => void (k.borealis.avslatt = true));
  const av = await lagre({ borealisAktiv: false });
  assert.equal(av.data.borealis.aktiv, false);
  assert.equal(av.data.borealis.avslatt, true);
});

test("borealisModell avvises når modellen ikke finnes i Ollama eller ikke er en Borealis-modell", async () => {
  oppdaterKonfig((k) => {
    k.borealis.aktiv = false;
    k.borealis.avslatt = true;
    k.borealis.modell = BOREALIS_27B;
  });
  const forsok: [unknown, RegExp][] = [
    ["qwen3:1.7b", /Fant ikke NB Borealis-modellen qwen3:1\.7b i Ollama\./],
    ["hf.co/NbAiLab/borealis-27b-gguf:Q4_K_M", /Fant ikke NB Borealis-modellen .* i Ollama\./],
    ["borealis", /Fant ikke NB Borealis-modellen borealis i Ollama\./],
    ["", /Mangler navnet på Borealis-modellen\./],
    [42, /Mangler navnet på Borealis-modellen\./],
  ];
  for (const [navn, feil] of forsok) {
    const r = await lagre({ borealisAktiv: true, borealisModell: navn });
    assert.equal(r.status, 400, String(navn));
    assert.match(r.data.feil, feil);
  }
  // Ingenting er lagret når navnet avvises, heller ikke borealisAktiv.
  const k = lesKonfig();
  assert.deepEqual({ aktiv: k.borealis.aktiv, avslatt: k.borealis.avslatt, modell: k.borealis.modell }, { aktiv: false, avslatt: true, modell: BOREALIS_27B });
});

test("en Ollama som ikke svarer, gir ingen Borealis-modell", async () => {
  const lagret = lesKonfig().borealis.ollamaUrl;
  // Ingen lytter på port 9 på 127.0.0.1.
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://127.0.0.1:9"));
  try {
    const r = await lagre({ borealisModell: BOREALIS_4B });
    assert.equal(r.status, 400);
    assert.equal(lesKonfig().borealis.modell, BOREALIS_27B);
  } finally {
    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = lagret));
  }
});
