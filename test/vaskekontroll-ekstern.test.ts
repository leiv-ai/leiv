/**
 * Vaskekontrollen med Claude Code: leverer agenten norske dokumenter uten å kalle sprakvask, fortsetter Leiv agentens økt
 * med en påminnelse (høyst to ganger). Mot en falsk Claude Code og en falsk Ollama med Borealis.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { lagTesthjem, ekteAgentIKjenteMapper, lesLogg, settTilstand, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("vaskekontroll", { agenter: ["claude"] });
const SKIP = process.platform === "win32" || ekteAgentIKjenteMapper();

const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
const ollama = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: BOREALIS, size: 3_300_000_000 }] }));
  res.end(JSON.stringify({ version: "test" }));
});
await new Promise<void>((r) => ollama.listen(0, "127.0.0.1", () => r()));

const { kjorTur } = await import("../src/agent/lokke.ts");
const { startGodkjenningstjeneste } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { VASKER_NA } = await import("../src/agent/vaskekontroll.ts");

oppdaterKonfig((k) => {
  k.oppsettFullfort = true;
  k.arbeidsmappe = h.arbeid;
  k.borealis.ollamaUrl = `http://127.0.0.1:${(ollama.address() as { port: number }).port}`;
  k.modeller = [{ id: "cc", navn: "Claude (abonnement)", type: "claude-code" }];
  k.standardModell = "cc";
});
after(async () => {
  await new Promise<void>((r) => ollama.close(() => r()));
  fs.rmSync(h.rot, { recursive: true, force: true });
});

const NORSK =
  "Norsk økonomi vokste i nesten alle år fra 1998 til 2017. Veksten kom fra Fastlands-Norge, og olje- og gassvirksomheten produserte mindre i 2017 enn i 1998. Perioden kan deles i to: ti år med høy vekst og ti år med lavere vekst.";

async function tur(vaskVedPaminnelse: boolean) {
  tomLogg(h);
  settTilstand(h, { tur: { fil: "rapport.md", innhold: NORSK, vaskVedPaminnelse } });
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "full" });
  const statuser: string[] = [];
  const signal = new AbortController().signal;
  const tjeneste = await startGodkjenningstjeneste(() => ({ okt, signal, arbeidsmappe: h.arbeid, emit: () => {}, vent: async () => true }));
  try {
    await kjorTur({
      okt,
      tekst: "Skriv en kort rapport om norsk økonomi.",
      emit: (e) => e.type === "status" && statuser.push(e.tekst),
      signal,
      mcpMiljo: () => ({ LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token }),
      godkjenninger: { vent: async () => true },
    });
  } finally {
    await tjeneste.lukk();
  }
  const turer = lesLogg(h).filter((l) => l.hendelse === "tur");
  return { turer, statuser, meldinger: hentOkt(okt.id)!.meldinger };
}

test("Claude Code: påminnelse i samme økt, og agenten vasker", { skip: SKIP }, async () => {
  const r = await tur(true);
  assert.equal(r.turer.length, 2);
  assert.ok(!String(r.turer[0].oppdrag).includes("<leiv-merknad>"));
  assert.ok(String(r.turer[1].oppdrag).includes("<leiv-merknad>") && String(r.turer[1].oppdrag).includes("rapport.md"));
  assert.ok(r.statuser.includes(VASKER_NA));
  assert.ok(!r.statuser.some((s) => s.startsWith("Disse dokumentene er ikke språkvasket")));
  assert.equal(r.meldinger.filter((m) => m.rolle === "bruker" && m.blokker.every((b) => b.type === "kontekst")).length, 1);
  assert.equal(r.meldinger.filter((m) => m.rolle === "assistent").length, 2);
});

test("Claude Code: overser påminnelsene → høyst to, og brukeren får beskjed", { skip: SKIP }, async () => {
  const r = await tur(false);
  assert.equal(r.turer.length, 3);
  assert.ok(r.statuser.some((s) => s.startsWith("Disse dokumentene er ikke språkvasket med NB Borealis: «rapport.md».")), r.statuser.join(" | "));
});
