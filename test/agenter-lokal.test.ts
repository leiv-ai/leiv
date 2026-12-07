/**
 * Lokale modeller i Leivs egen agentløkke:
 * - NB Borealis har `verktoy: false` i modellkatalogen. Den får ingen verktøy fra første kall (ikke
 *   først et kall som gir HTTP 400) og en kort instruks uten verktøy, språkvask og arbeidsmappe, med regelen om at den
 *   ikke kan lage filer. I en planlagt oppgave står oppdraget sist, og temperaturen er `PLANLAGT_TEMPERATUR`. En annen
 *   modell som svarer «does not support tools», får den samme instruksen, og neste tur sendes uten verktøy med en gang.
 * - Når Ollama eller LM Studio ikke svarer, blir feilen en norsk `Turfeil` med koden `lokal-nede`, ikke «fetch failed».
 * - Resonneringen Ollama strømmer (`delta.reasoning`), sendes som hendelsen `tenker` og lagres ikke.
 * Mot falske OpenAI-kompatible tjenere på 127.0.0.1.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("lokal");

type Oppforsel = "svar" | "ingen-verktoy" | "tankegang" | "tankegang-lmstudio" | "brutt";
let oppforsel: Oppforsel = "svar";
const kropper: any[] = [];
const SVAR = "Testen av planlagte oppgaver virker.";

const tjener = http.createServer(async (req, res) => {
  let data = "";
  for await (const d of req) data += d;
  // Tjeneren har bare /v1: /api/show (ollamachat.ts) får 404, så turen går til /v1 som før.
  if (req.url?.startsWith("/api/")) return res.writeHead(404).end();
  const kropp = JSON.parse(data);
  kropper.push(kropp);
  if (oppforsel === "ingen-verktoy" && kropp.tools) {
    res.writeHead(400, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: { message: `registry.ollama.ai/library/${kropp.model} does not support tools` } }));
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (delta: Record<string, unknown>, ferdig?: string) => res.write(`data: ${JSON.stringify({ choices: [{ delta, ...(ferdig ? { finish_reason: ferdig } : {}) }] })}\n\n`);
  if (oppforsel === "tankegang" || oppforsel === "tankegang-lmstudio") {
    const felt = oppforsel === "tankegang" ? "reasoning" : "reasoning_content";
    send({ content: "", [felt]: "Brukeren spør om " });
    send({ content: "", [felt]: "bokmål og nynorsk." });
  }
  if (oppforsel === "brutt") {
    send({ content: "Halv" });
    return setTimeout(() => res.socket?.destroy(), 20);
  }
  send({ content: SVAR }, "stop");
  res.end("data: [DONE]\n\n");
});
await new Promise<void>((r) => tjener.listen(0, "127.0.0.1", () => r()));
const port = (tjener.address() as AddressInfo).port;
const url = `http://127.0.0.1:${port}`;

/** En port der ingen lytter (som når Ollama ikke er startet). */
const ledig = await new Promise<number>((r) => {
  const s = net.createServer();
  s.listen(0, "127.0.0.1", () => {
    const p = (s.address() as AddressInfo).port;
    s.close(() => r(p));
  });
});

const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { REGEL_UTEN_VERKTOY, byggSystemprompt } = await import("../src/agent/systemprompt.ts");
const { LOKAL_TEMPERATUR, PLANLAGT_TEMPERATUR, medMerknadUtenVerktoy, MERKNAD_UTEN_VERKTOY, nettverksfeil } = await import("../src/leverandorer/openai.ts");
const { utenVerktoyIKatalogen } = await import("../src/leverandorer/index.ts");
const { Turfeil } = await import("../src/agent/typer.ts");
const { lesKonfig } = await import("../src/konfig.ts");

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = h.arbeid;
    k.modeller = [
      { id: "bor", navn: "NB Borealis 4B (lokal)", type: "ollama", modell: BOREALIS, baseUrl: url },
      { id: "gemma", navn: "Gemma 3 (lokal)", type: "ollama", modell: "gemma3:4b", baseUrl: url },
      { id: "qwen", navn: "Qwen3 (lokal)", type: "ollama", modell: "qwen3:1.7b", baseUrl: url },
      { id: "nede", navn: "Ollama nede", type: "ollama", modell: "qwen3:1.7b", baseUrl: `http://127.0.0.1:${ledig}` },
      { id: "lm", navn: "LM Studio", type: "openai-kompatibel", tilbyder: "lmstudio", modell: "m", baseUrl: `http://127.0.0.1:${ledig}/v1` },
      { id: "eget", navn: "Eget", type: "openai-kompatibel", modell: "m", baseUrl: `http://127.0.0.1:${ledig}/v1` },
    ];
    k.standardModell = "bor";
  });
});
after(() => {
  tjener.closeAllConnections();
  tjener.close();
});

const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" });
const OPPDRAG = "Skriv én kort setning om at testen av planlagte oppgaver virker";

async function tur(modellId: string, tekst: string, valg: { planlagt?: boolean } = {}) {
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId });
  const hendelser: any[] = [];
  const fra = kropper.length;
  let feil: unknown;
  try {
    await kjorTur({
      okt,
      tekst,
      emit: (hd) => hendelser.push(hd),
      signal: new AbortController().signal,
      mcpMiljo,
      godkjenninger: { vent: async () => false },
      ...(valg.planlagt ? { planlagt: { tillatelser: "les" as const, navn: "Planlagt Borealis-test" } } : {}),
    });
  } catch (e) {
    feil = e;
  }
  return { okt: hentOkt(okt.id)!, hendelser, feil, kall: kropper.slice(fra) };
}

const instruksen = (kropp: any): string => kropp.messages[0].content;

test("katalogen: Borealis kan ikke bruke verktøy, de andre kan", () => {
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "B", type: "ollama", modell: BOREALIS }), true);
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "B", type: "ollama", modell: "hf.co/NbAiLab/borealis-27b-gguf:Q4_K_M" }), true);
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "NB Borealis", type: "ollama", modell: "hf.co/NbAiLab/borealis-4b-gguf:Q8_0" }), true, "annen kvantisering");
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "Q", type: "ollama", modell: "qwen3:1.7b" }), false);
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "C", type: "anthropic", modell: "claude-opus-5-5" }), false);
  assert.equal(utenVerktoyIKatalogen({ id: "a", navn: "C", type: "claude-code" }), false);
});

test("Borealis: ingen verktøy fra første kall, og en kort instruks uten verktøy og arbeidsmappe", async () => {
  oppforsel = "svar";
  const r = await tur("bor", "Lag filen liste2.md med tre punkter");
  assert.equal(r.feil, undefined, String(r.feil));
  assert.equal(r.kall.length, 1, "ett kall, ikke først et som gir HTTP 400");
  assert.ok(!("tools" in r.kall[0]));
  const s = instruksen(r.kall[0]);
  assert.ok(s.includes(REGEL_UTEN_VERKTOY), s);
  assert.match(s, /Du kan ikke lese, opprette eller endre filer eller kjøre kommandoer\. Ber brukeren om det, si det kort og gi innholdet i svaret i stedet\./);
  for (const ikke of [h.arbeid, "Arbeidsmappen er", "sprakvask", "list_mappe", "last_ferdighet", "sok_lov", "Tilgangsmodus", ".ssh", "(Merk:"]) {
    assert.ok(!s.includes(ikke), `instruksen nevner ikke «${ikke}»`);
  }
  assert.ok(s.length < 1500, `kort instruks (${s.length} tegn)`);
  assert.match(s, /Dagens dato er /);
  assert.equal(r.kall[0].temperature, LOKAL_TEMPERATUR);
  assert.equal(r.okt.meldinger.at(-1)!.rolle, "assistent");
});

test("Borealis i en planlagt oppgave: oppdraget står sist, og temperaturen er lav", async () => {
  oppforsel = "svar";
  const r = await tur("bor", OPPDRAG, { planlagt: true });
  assert.equal(r.feil, undefined, String(r.feil));
  assert.equal(r.kall.length, 1);
  assert.ok(!("tools" in r.kall[0]));
  assert.equal(r.kall[0].temperature, PLANLAGT_TEMPERATUR);
  assert.equal(PLANLAGT_TEMPERATUR, 0.2);
  const s = instruksen(r.kall[0]);
  assert.equal(s.match(/^# Oppdraget$/gm)?.length, 1);
  assert.ok(s.endsWith("Ikke skriv om deg selv eller om instruksene over."), s.slice(-200));
  assert.ok(s.lastIndexOf(`«${OPPDRAG}»`) > s.lastIndexOf(REGEL_UTEN_VERKTOY), "regelen om verktøy står før oppdraget");
  assert.match(s, /planlagt oppgave \(«Planlagt Borealis-test»\), uten at brukeren er til stede/);
  assert.ok(!s.includes("(Merk:"));
});

test("en modell som svarer «does not support tools», får den korte instruksen, og neste tur sendes uten verktøy", async () => {
  oppforsel = "ingen-verktoy";
  const forste = await tur("gemma", OPPDRAG, { planlagt: true });
  assert.equal(forste.feil, undefined, String(forste.feil));
  assert.equal(forste.kall.length, 2);
  assert.ok(Array.isArray(forste.kall[0].tools) && forste.kall[0].tools.length > 0, "første kall med verktøy (ukjent modell)");
  assert.ok(!("tools" in forste.kall[1]));
  const s = instruksen(forste.kall[1]);
  assert.ok(s.includes(REGEL_UTEN_VERKTOY));
  assert.ok(s.endsWith("Ikke skriv om deg selv eller om instruksene over."), "oppdraget står fortsatt sist");
  assert.ok(!s.includes(h.arbeid));
  assert.equal(forste.okt.meldinger.at(-1)!.rolle, "assistent");

  const andre = await tur("gemma", "Hei");
  assert.equal(andre.feil, undefined, String(andre.feil));
  assert.equal(andre.kall.length, 1, "Leiv husker at modellen ikke kan bruke verktøy");
  assert.ok(!("tools" in andre.kall[0]));
  assert.ok(instruksen(andre.kall[0]).includes(REGEL_UTEN_VERKTOY));
});

test("merknaden for en modell uten verktøy står foran «# Oppdraget»", () => {
  const planlagt = byggSystemprompt({ konfig: lesKonfig(), arbeidsmappe: "/tmp/a", tilgang: "spor-forst", leverandor: "ollama", borealisInstallert: false, planlagt: { tillatelser: "les", oppdrag: "Skriv noe" } });
  const s = medMerknadUtenVerktoy(planlagt);
  assert.ok(s.indexOf(MERKNAD_UTEN_VERKTOY) < s.indexOf("# Oppdraget"));
  assert.ok(s.endsWith(planlagt.slice(planlagt.indexOf("# Oppdraget"))));
  assert.ok(medMerknadUtenVerktoy("Hei").endsWith(`\n\n${MERKNAD_UTEN_VERKTOY}`));
});

test("Ollama svarer ikke: norsk feil med koden lokal-nede, også lagret i økten", async () => {
  const r = await tur("nede", "Hei, hvordan går det?");
  assert.ok(r.feil instanceof Turfeil);
  assert.equal((r.feil as InstanceType<typeof Turfeil>).kode, "lokal-nede");
  assert.equal((r.feil as Error).message, `Ollama svarer ikke på 127.0.0.1:${ledig}. Start Ollama og prøv igjen.`);
  assert.equal(r.okt.feil?.kode, "lokal-nede");
  assert.equal(r.okt.feil?.tilbyder, "ollama");
  assert.ok(!/fetch failed/i.test(r.okt.feil?.melding ?? ""));
});

test("LM Studio og andre adresser som ikke svarer, gir også norsk tekst", async () => {
  const lm = await tur("lm", "Hei");
  assert.equal((lm.feil as InstanceType<typeof Turfeil>).kode, "lokal-nede");
  assert.equal((lm.feil as Error).message, `LM Studio svarer ikke på 127.0.0.1:${ledig}. Start serveren i LM Studio og prøv igjen.`);
  const eget = await tur("eget", "Hei");
  assert.ok(!(eget.feil instanceof Turfeil));
  assert.equal((eget.feil as Error).message, `Fikk ikke kontakt med modellen på 127.0.0.1:${ledig}. Sjekk adressen og nettforbindelsen, og prøv igjen.`);
  assert.match(nettverksfeil("https://api.mistral.ai/v1", undefined).message, /^Fikk ikke kontakt med Mistral på api\.mistral\.ai\./);
});

test("Ollama stopper midt i svaret: norsk feil", async () => {
  oppforsel = "brutt";
  const r = await tur("qwen", "Hei");
  assert.equal((r.feil as InstanceType<typeof Turfeil>)?.kode, "lokal-nede", String(r.feil));
  assert.equal((r.feil as Error).message, `Ollama sluttet å svare underveis (127.0.0.1:${port}). Start Ollama og prøv igjen.`);
});

test("resonneringen fra Ollama og LM Studio sendes som «tenker» og lagres ikke", async () => {
  for (const o of ["tankegang", "tankegang-lmstudio"] as const) {
    oppforsel = o;
    const r = await tur("qwen", "Hva er forskjellen på bokmål og nynorsk?");
    assert.equal(r.feil, undefined, String(r.feil));
    const tenker = r.hendelser.filter((hd) => hd.type === "tenker");
    assert.deepEqual(tenker.map((hd) => hd.tekst), ["Brukeren spør om ", "bokmål og nynorsk."], o);
    assert.ok(r.hendelser.findIndex((hd) => hd.type === "tenker") < r.hendelser.findIndex((hd) => hd.type === "tekst"));
    const lagret = JSON.stringify(r.okt.meldinger);
    assert.ok(!lagret.includes("Brukeren spør om"), "resonneringen er ikke lagret");
    assert.deepEqual(r.okt.meldinger.at(-1)!.blokker, [{ type: "tekst", tekst: SVAR }]);
    assert.ok(!fs.readFileSync(`${h.hjem}/okter/${r.okt.id}.json`, "utf8").includes("bokmål og nynorsk."));
  }
});
