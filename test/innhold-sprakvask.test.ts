/**
 * Språkvask som verktøy (restene fra kvalitetsrunden, punkt 1) og varselteksten fra kontrollen.
 * Borealis er en falsk Ollama på 127.0.0.1 som svarer med teksten og hvilken målform instruksen ba om.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sprakvask-"));
process.env.LEIV_HJEM = hjem;

let foresporsler = 0;
const ollama = http.createServer(async (req, res) => {
  let kropp = "";
  for await (const d of req) kropp += d;
  res.setHeader("content-type", "application/json");
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 3.3e9 }] }));
  if (req.url === "/api/chat") {
    foresporsler++;
    const m = JSON.parse(kropp).messages as { content: string }[];
    const form = m[0]!.content.includes("nynorsk etter gjeldande rettskriving") ? "NYNORSK" : "BOKMÅL";
    return res.end(JSON.stringify({ message: { content: `${form}: ${m[1]!.content.replace(/^Språkvask denne teksten:\n\n/, "")}` } }));
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise<void>((r) => ollama.listen(0, "127.0.0.1", () => r()));
const port = (ollama.address() as AddressInfo).port;
fs.writeFileSync(
  path.join(hjem, "konfig.json"),
  JSON.stringify({ borealis: { aktiv: true, modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", ollamaUrl: `http://127.0.0.1:${port}`, avslatt: false } }),
);

const { utforVerktoy, tolkMalform, validerInput } = await import("../src/agent/verktoy.ts");
const { kontrollerVask } = await import("../src/borealis.ts");

before(() => {
  foresporsler = 0;
});
after(() => {
  ollama.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

const ctx = (malform: "bokmål" | "nynorsk" = "bokmål") => ({
  arbeidsmappe: hjem,
  tilgang: "spor-forst" as const,
  malform,
  signal: new AbortController().signal,
  godkjenn: async () => true,
});

test("sprakvask: «mal» velger målformen", async () => {
  const r = await utforVerktoy("sprakvask", { tekst: "Vi kommer i morgen.", mal: "nynorsk" }, ctx("bokmål"));
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /^Vasket med hf\.co\/NbAiLab\/borealis-4b-gguf:Q4_K_M \(nynorsk, klarspråk\):/);
  assert.match(r.innhold, /NYNORSK: Vi kommer i morgen\./);
});

test("sprakvask: «mål» godtas som alias for «mal»", async () => {
  const r = await utforVerktoy("sprakvask", { tekst: "Vi kommer i morgen.", mål: "nynorsk" }, ctx("bokmål"));
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /\(nynorsk, klarspråk\)/);
  assert.match(r.innhold, /NYNORSK:/);
  // «bokmål» uten å og med store bokstaver.
  const b = await utforVerktoy("sprakvask", { tekst: "Me kjem i morgon.", mål: " Bokmal " }, ctx("nynorsk"));
  assert.match(b.innhold, /\(bokmål, klarspråk\)/);
});

test("sprakvask: ukjent målform gir en norsk feil og vasker ikke", async () => {
  const for_ = foresporsler;
  const r = await utforVerktoy("sprakvask", { tekst: "Hei.", mal: "riksmål" }, ctx("nynorsk"));
  assert.equal(r.feil, true);
  assert.match(r.innhold, /^Ukjent målform «riksmål»\. Skriv «bokmål» eller «nynorsk» i «mal»/);
  assert.match(r.innhold, /\(nynorsk\)/, "sier hva standarden er");
  const engelsk = await utforVerktoy("sprakvask", { tekst: "Hei.", mål: "english" }, ctx());
  assert.equal(engelsk.feil, true);
  assert.match(engelsk.innhold, /Ukjent målform «english»/);
  const ulike = await utforVerktoy("sprakvask", { tekst: "Hei.", mal: "bokmål", mål: "nynorsk" }, ctx());
  assert.equal(ulike.feil, true);
  assert.match(ulike.innhold, /ulike målformer/);
  assert.equal(foresporsler, for_, "Borealis ble ikke spurt");
});

test("sprakvask: uten målform brukes brukerens valg", async () => {
  const r = await utforVerktoy("sprakvask", { tekst: "Vi kommer i morgen." }, ctx("nynorsk"));
  assert.match(r.innhold, /\(nynorsk, klarspråk\)/);
  const tom = await utforVerktoy("sprakvask", { tekst: "Vi kommer i morgen.", mal: "" }, ctx("bokmål"));
  assert.match(tom.innhold, /\(bokmål, klarspråk\)/);
  assert.equal(tolkMalform({}, "nynorsk"), "nynorsk");
  assert.equal(tolkMalform({ mal: null }, "bokmål"), "bokmål");
  assert.equal(tolkMalform({ mal: "nynorsk", mål: "Nynorsk" }, "bokmål"), "nynorsk", "like verdier i begge feltene er greit");
  assert.equal(validerInput("sprakvask", { tekst: "x", mål: "nynorsk" }), null);
});

test("kontrollvarselet sier «Kontroller» høyst én gang", () => {
  const advarsler = kontrollerVask("Fristen er 3 uker etter § 24, jf. § 24.", "Fristen er tre uker etter § 24.");
  assert.deepEqual([...advarsler].sort(), [
    "«3» finnes i originalen, men ikke i den vaskede teksten.",
    "«§ 24» står 2 ganger i originalen, men 1 gang i den vaskede teksten.",
  ]);
  // Slik Språkvask-siden viser det: «Kontroller: …».
  for (const a of advarsler) assert.equal(`Kontroller: ${a}`.match(/Kontroller/gi)?.length, 1, a);
});
