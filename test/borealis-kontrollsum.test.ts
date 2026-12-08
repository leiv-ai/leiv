/**
 * NB Borealis er festet med sha256, slik NB-Whisper er det: etter nedlastingen gjennom Ollama kontrollerer Leiv at
 * manifestet (eller vektene, bildedelen og chat-malen) er versjonen i `BOREALIS_FESTET`. En annen versjon tas ikke i bruk,
 * og Leiv fjerner den fra Ollama igjen.
 */
import { test, after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-borealis-kontrollsum-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";

const BOREALIS_4B = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";

/** Hva den falske Ollama-en har etter en nedlasting. */
interface Tilstand {
  manifest: string;
  lag: string[];
  mal: string;
  slettet: string[];
  hentet: string[];
  tagsFeil?: boolean;
  slettingFeil?: boolean;
  ventPaStopp?: (svar: http.ServerResponse) => void;
}
let tilstand: Tilstand;

const falsk = http.createServer(async (req, res) => {
  let kropp = "";
  for await (const d of req) kropp += d;
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.40.0" }));
  if (req.url === "/api/pull") {
    tilstand.hentet.push(JSON.parse(kropp).model);
    res.write(JSON.stringify({ status: "pulling manifest" }) + "\n");
    if (tilstand.ventPaStopp) return tilstand.ventPaStopp(res);
    res.write(JSON.stringify({ status: "verifying sha256 digest" }) + "\n");
    return res.end(JSON.stringify({ status: "success" }) + "\n");
  }
  if (req.url === "/api/tags") {
    if (tilstand.tagsFeil && tilstand.hentet.length) {
      res.statusCode = 503;
      return res.end("{}");
    }
    const modeller = tilstand.hentet.length && !tilstand.slettet.length ? [{ name: BOREALIS_4B, model: BOREALIS_4B, size: 3_300_000_000, digest: tilstand.manifest }] : [];
    return res.end(JSON.stringify({ models: modeller }));
  }
  if (req.url === "/api/show") {
    const modelfile = ["# Modelfile", ...tilstand.lag.map((l) => `FROM /modeller/blobs/sha256-${l}`), 'TEMPLATE """…"""', "LICENSE \"\"\"Lisens\nfrom this model\"\"\""].join("\n");
    return res.end(JSON.stringify({ modelfile, template: tilstand.mal }));
  }
  if (req.url === "/api/delete" && req.method === "DELETE") {
    if (tilstand.slettingFeil) {
      res.statusCode = 503;
      return res.end("{}");
    }
    tilstand.slettet.push(JSON.parse(kropp).model);
    return res.end("{}");
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise<void>((r) => falsk.listen(0, "127.0.0.1", () => r()));
process.env.OLLAMA_HOST = `127.0.0.1:${(falsk.address() as net.AddressInfo).port}`;

const { lesKonfig, oppdaterKonfig, BOREALIS_FESTET } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");

const FESTE = BOREALIS_FESTET[BOREALIS_4B]!;
/** En chat-mal med kjent sha256, og et feste der den står i stedet for den ekte. */
const MAL = "{{ .Prompt }}";
const MAL_SHA = crypto.createHash("sha256").update(MAL).digest("hex");
const ANNEN = "0".repeat(64);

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
beforeEach(() => {
  tilstand = { manifest: FESTE.manifest, lag: [FESTE.vekter, FESTE.bildedel], mal: MAL, slettet: [], hentet: [] };
  oppdaterKonfig((k) => {
    k.borealis.aktiv = false;
    k.modeller = k.modeller.filter((m) => m.type !== "ollama");
  });
});

/** POST /api/borealis/installer, og hendelsene fra svaret. */
async function installer(): Promise<{ type: string; melding?: string }[]> {
  const r = await fetch(`${leiv.url}/api/borealis/installer`, {
    method: "POST",
    headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: JSON.stringify({ variant: "4b" }),
  });
  const tekst = await r.text();
  return tekst
    .split("\n\n")
    .filter((d) => d.startsWith("data: "))
    .map((d) => JSON.parse(d.slice(6)));
}

test("Borealis-modellene Leiv laster ned, er festet med sha256 for manifestet og lagene", () => {
  for (const [modell, feste] of Object.entries(BOREALIS_FESTET)) {
    assert.match(modell, /^hf\.co\/NbAiLab\/borealis-(27b|4b)-gguf:Q4_K_M$/);
    for (const verdi of Object.values(feste)) assert.match(verdi, /^[0-9a-f]{64}$/, modell);
  }
  assert.equal(Object.keys(BOREALIS_FESTET).length, 2);
});

test("Borealis med det festede manifestet tas i bruk", async () => {
  const h = await installer();
  assert.equal(h.at(-1)?.type, "ferdig", JSON.stringify(h.at(-1)));
  assert.deepEqual(tilstand.hentet, [BOREALIS_4B]);
  assert.deepEqual(tilstand.slettet, []);
  const k = lesKonfig();
  assert.equal(k.borealis.aktiv, true);
  assert.equal(k.borealis.modell, BOREALIS_4B);
  assert.ok(k.modeller.some((m) => m.type === "ollama" && m.modell === BOREALIS_4B));
});

test("Borealis med et annet manifest, andre vekter eller en annen chat-mal tas ikke i bruk og fjernes fra Ollama", async () => {
  const varianter: Partial<Tilstand>[] = [
    { manifest: ANNEN, mal: "{{ .Prompt }} og noe mer" },
    { manifest: ANNEN, lag: [ANNEN, FESTE.bildedel] },
    { manifest: ANNEN, lag: [FESTE.vekter, FESTE.bildedel, ANNEN] },
  ];
  for (const v of varianter) {
    tilstand = { manifest: FESTE.manifest, lag: [FESTE.vekter, FESTE.bildedel], mal: MAL, slettet: [], hentet: [], ...v };
    const h = await installer();
    assert.equal(h.at(-1)?.type, "feil", JSON.stringify(v));
    assert.match(h.at(-1)!.melding!, /er ikke den versjonen Leiv kjenner/);
    assert.match(h.at(-1)!.melding!, /Leiv har fjernet den igjen og tar den ikke i bruk/);
    assert.deepEqual(tilstand.slettet, [BOREALIS_4B]);
    const k = lesKonfig();
    assert.equal(k.borealis.aktiv, false);
    assert.ok(!k.modeller.some((m) => m.type === "ollama" && m.modell === BOREALIS_4B));
  }
});

test("Ollama ryddes opp når kontrollen av en ny nedlasting er utilgjengelig", async () => {
  tilstand.tagsFeil = true;
  const h = await installer();
  assert.equal(h.at(-1)?.type, "feil");
  assert.match(h.at(-1)!.melding!, /Leiv kunne ikke kontrollere/);
  assert.deepEqual(tilstand.slettet, [BOREALIS_4B]);
  assert.equal(lesKonfig().borealis.aktiv, false);
});

test("en mislykket installasjon av 4B bevarer det tidligere valget av 27B", async () => {
  const stor = "nb-borealis:27b";
  oppdaterKonfig((k) => {
    k.borealis.aktiv = true;
    k.borealis.modell = stor;
  });
  tilstand.tagsFeil = true;
  const h = await installer();
  assert.equal(h.at(-1)?.type, "feil");
  assert.equal(lesKonfig().borealis.modell, stor);
  assert.equal(lesKonfig().borealis.aktiv, true);
});

test("et avbrutt bytte stopper nedlastingen og beholder valgt modell", async () => {
  const stor = "nb-borealis:27b";
  oppdaterKonfig((k) => {
    k.borealis.aktiv = true;
    k.borealis.modell = stor;
  });
  let stoppet!: Promise<unknown>;
  tilstand.ventPaStopp = (svar) => {
    stoppet = once(svar, "close", { signal: AbortSignal.timeout(5000) });
  };
  const stopp = new AbortController();
  const r = await fetch(`${leiv.url}/api/borealis/installer`, {
    method: "POST", headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: JSON.stringify({ variant: "4b" }), signal: stopp.signal,
  });
  await r.body!.getReader().read();
  stopp.abort();
  await stoppet;
  assert.equal(lesKonfig().borealis.modell, stor);
  assert.equal(lesKonfig().borealis.aktiv, true);
});

test("feilen sier fra når Ollama ikke kunne fjerne modellen", async () => {
  tilstand.tagsFeil = true;
  tilstand.slettingFeil = true;
  const h = await installer();
  assert.equal(h.at(-1)?.type, "feil");
  assert.match(h.at(-1)!.melding!, /Ollama kunne ikke fjerne modellen/);
  assert.deepEqual(tilstand.slettet, []);
  assert.equal(lesKonfig().borealis.aktiv, false);
});

test("en Ollama som lagrer manifestet på en annen måte, godtas når vektene, bildedelen og chat-malen stemmer", async () => {
  const { stemmerMedFeste } = await import("../src/ollama.ts");
  const url = `http://${process.env.OLLAMA_HOST}`;
  tilstand.hentet = [BOREALIS_4B];
  tilstand.manifest = ANNEN;
  assert.equal(await stemmerMedFeste(url, BOREALIS_4B, { ...FESTE, mal: MAL_SHA }), true);
  assert.equal(await stemmerMedFeste(url, BOREALIS_4B, FESTE), false, "chat-malen er en annen");
  assert.equal(await stemmerMedFeste(url, BOREALIS_4B, { ...FESTE, mal: MAL_SHA, vekter: ANNEN }), false);
  tilstand.slettet = [BOREALIS_4B];
  assert.equal(await stemmerMedFeste(url, BOREALIS_4B, { ...FESTE, mal: MAL_SHA }), false, "modellen finnes ikke");
});
