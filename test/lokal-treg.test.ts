/**
 * En treg lokal modell er ikke det samme som en som ikke kjører, og språkvasken gir
 * norsk tekst til brukeren når den ikke kan gjøres.
 * - Tidsavbrudd fra Ollama og LM Studio gir koden `lokal-treg` og «… har ikke svart på N minutter …», ikke «Start Ollama».
 * - ECONNREFUSED og brutt forbindelse er fortsatt `lokal-nede`.
 * - POST /api/sprakvask svarer { feil, kode } med 503 eller 409, aldri «fetch failed» og aldri instruksen til agenten.
 * Mot falske Ollama-tjenere på 127.0.0.1. Tidsgrensen settes til noen sekunder med LEIV_LOKAL_TIDSGRENSE_MS.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lokal-treg-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_LOKAL_TIDSGRENSE_MS = "2000";
delete process.env.LEIV_SKRIVEBORD;

const { lagOpenAIKlient } = await import("../src/leverandorer/openai.ts");
const { erTidsavbrudd, erNettverksfeil, lokalFetch, nettverksfeil, varighetstekst, LOKAL_TIDSGRENSE_MS } = await import("../src/leverandorer/nettverk.ts");
const { Turfeil } = await import("../src/agent/typer.ts");
const { ollamaChat, ollamaFeiltekst } = await import("../src/ollama.ts");
const { sprakvask, vaskefeil } = await import("../src/borealis.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt } = await import("../src/okter.ts");

const BOREALIS = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
type Oppforsel = "treg" | "treg-underveis" | "krasj" | "feil500" | "ok" | "uten-borealis";
let oppforsel: Oppforsel = "ok";

/** Falsk Ollama: /api/tags og /api/version svarer alltid. Chat-kallene oppfører seg etter `oppforsel`. */
const ollama = http.createServer((req, res) => {
  if (req.url === "/api/version") return res.end(JSON.stringify({ version: "0.13.0" }));
  if (req.url === "/api/tags") {
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ models: oppforsel === "uten-borealis" ? [{ name: "qwen3:1.7b", size: 1 }] : [{ name: BOREALIS, size: 3_300_000_000 }] }));
  }
  if (req.url === "/api/chat" || req.url === "/v1/chat/completions") {
    req.resume();
    if (oppforsel === "treg") return; // svarer aldri: Ollama står i kø eller laster modellen
    if (oppforsel === "krasj") return req.socket.destroy();
    if (oppforsel === "feil500") {
      res.writeHead(500, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "model requires more system memory (12 GiB) than is available (8 GiB)" }));
    }
    if (oppforsel === "treg-underveis") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      return res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Første ord" } }] })}\n\n`);
    }
    if (req.url === "/api/chat") return res.end(JSON.stringify({ message: { content: "Vi viser til henvendelsen deres." } }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hei." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  }
  res.writeHead(404).end("{}");
});
ollama.requestTimeout = 0;
ollama.headersTimeout = 0;
await new Promise<void>((r) => ollama.listen(0, "127.0.0.1", () => r()));
const ollamaUrl = `http://127.0.0.1:${(ollama.address() as net.AddressInfo).port}`;
const vert = ollamaUrl.replace("http://", "");

after(() => {
  ollama.closeAllConnections();
  ollama.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

const TREG = "Ollama har ikke svart på 2 sekunder. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.";
/** Uten egen dispatcher (en annen global dispatcher i Node) gjelder 5 minutter, og da hoppes ventingen over. */
const MED_DISPATCHER = Boolean(lokalFetch().init.dispatcher);

test("tidsavbrudd kjennes igjen, og tekstene skiller treg fra nede", () => {
  const hoder = new TypeError("fetch failed", { cause: Object.assign(new Error("Headers Timeout Error"), { code: "UND_ERR_HEADERS_TIMEOUT" }) });
  const kropp = new TypeError("terminated", { cause: Object.assign(new Error("Body Timeout Error"), { code: "UND_ERR_BODY_TIMEOUT" }) });
  const nektet = new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
  const tidsfrist = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  for (const e of [hoder, kropp, tidsfrist, Object.assign(new Error("x"), { code: "ETIMEDOUT" })]) {
    assert.equal(erTidsavbrudd(e), true, String(e));
    assert.equal(erNettverksfeil(e), true, String(e));
  }
  for (const e of [nektet, new Error("Modellen svarte med feil 500"), new Turfeil("x", "lokal-treg"), undefined]) assert.equal(erTidsavbrudd(e), false, String(e));

  const treg = nettverksfeil("http://127.0.0.1:11434/v1", "ollama", false, { feil: hoder, tidsgrenseMs: 15 * 60_000 }) as InstanceType<typeof Turfeil>;
  assert.equal(treg.kode, "lokal-treg");
  assert.equal(treg.message, "Ollama har ikke svart på 15 minutter. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.");
  assert.equal(treg.hvem.tilbyder, "ollama");
  assert.doesNotMatch(treg.message, /Start Ollama/);
  const lm = nettverksfeil("http://127.0.0.1:1234/v1", "lmstudio", true, { feil: kropp }) as InstanceType<typeof Turfeil>;
  assert.equal(lm.kode, "lokal-treg");
  assert.equal(lm.message, "LM Studio har ikke svart på 5 minutter. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.");
  const nede = nettverksfeil("http://127.0.0.1:11434/v1", "ollama", false, { feil: nektet }) as InstanceType<typeof Turfeil>;
  assert.equal(nede.kode, "lokal-nede");
  assert.equal(nede.message, "Ollama svarer ikke på 127.0.0.1:11434. Start Ollama og prøv igjen.");
  assert.equal(nettverksfeil("https://api.mistral.ai/v1", undefined, false, { feil: hoder }).message, "Mistral på api.mistral.ai har ikke svart på 5 minutter. Prøv igjen.");
  assert.equal(nettverksfeil("http://10.0.0.5:8000/v1", undefined, false, { feil: hoder }).message, "Modellen på 10.0.0.5:8000 har ikke svart på 5 minutter. Prøv igjen.");

  assert.equal(varighetstekst(60_000), "1 minutt");
  assert.equal(varighetstekst(300_000), "5 minutter");
  assert.equal(varighetstekst(1000), "1 sekund");
  assert.equal(LOKAL_TIDSGRENSE_MS, 15 * 60_000);
});

test("modeller på maskinen får lengre tidsgrense (dispatcher fra Nodes egen fetch, uten undici som avhengighet)", () => {
  const { init, tidsgrenseMs } = lokalFetch();
  const global = (globalThis as Record<symbol, { constructor?: { name?: string } } | undefined>)[Symbol.for("undici.globalDispatcher.1")];
  if (global?.constructor?.name !== "Agent") {
    // For eksempel NODE_USE_ENV_PROXY=1 (en annen global dispatcher): da gjelder standarden på 5 minutter.
    assert.deepEqual({ init, tidsgrenseMs }, { init: {}, tidsgrenseMs: 300_000 });
    return;
  }
  assert.ok(init.dispatcher, "Nodes fetch har en global dispatcher å lage en ny fra");
  assert.equal(tidsgrenseMs, 2000);
  assert.equal(lokalFetch().init.dispatcher, init.dispatcher, "gjenbrukes");
  const forrige = process.env.LEIV_LOKAL_TIDSGRENSE_MS;
  delete process.env.LEIV_LOKAL_TIDSGRENSE_MS;
  try {
    assert.equal(lokalFetch().tidsgrenseMs, 15 * 60_000);
  } finally {
    process.env.LEIV_LOKAL_TIDSGRENSE_MS = forrige;
  }
});

async function chat(baseUrl: string, tilbyder?: string) {
  const klient = lagOpenAIKlient({ baseUrl, modell: "qwen3:1.7b", tilbyder });
  const start = Date.now();
  try {
    await klient.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "Hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: () => {} });
    return { feil: undefined as unknown, ms: Date.now() - start };
  } catch (e) {
    return { feil: e, ms: Date.now() - start };
  }
}

test("samtalen: Ollama som ikke sender svar innen tidsgrensen, gir lokal-treg, ikke «Start Ollama»", { skip: !MED_DISPATCHER }, async () => {
  oppforsel = "treg";
  const r = await chat(`${ollamaUrl}/v1`, "ollama");
  assert.ok(r.feil instanceof Turfeil, String(r.feil));
  assert.equal(r.feil.kode, "lokal-treg");
  assert.equal(r.feil.message, TREG);
  assert.ok(r.ms >= 1900 && r.ms < 10_000, `ventet ${r.ms} ms (tidsgrensen er 2 sekunder)`);

  // Teksten stopper midt i svaret (body timeout).
  oppforsel = "treg-underveis";
  const u = await chat(`${ollamaUrl}/v1`, "ollama");
  assert.equal((u.feil as InstanceType<typeof Turfeil>).kode, "lokal-treg", String(u.feil));
  assert.equal((u.feil as Error).message, TREG);

  // LM Studio på samme måte.
  oppforsel = "treg";
  const lm = await chat(`${ollamaUrl}/v1`, "lmstudio");
  assert.equal((lm.feil as InstanceType<typeof Turfeil>).kode, "lokal-treg");
  assert.match((lm.feil as Error).message, /^LM Studio har ikke svart på 2 sekunder\./);

  // Avvist forbindelse er fortsatt lokal-nede.
  const nede = await chat("http://127.0.0.1:9/v1", "ollama");
  assert.equal((nede.feil as InstanceType<typeof Turfeil>).kode, "lokal-nede");
  assert.equal((nede.feil as Error).message, "Ollama svarer ikke på 127.0.0.1:9. Start Ollama og prøv igjen.");
});

test("ollamaChat (språkvasken): norsk tekst for brutt forbindelse, tidsavbrudd og feil fra Ollama", async () => {
  const melding = [{ role: "user" as const, content: "Hei" }];
  oppforsel = "krasj";
  await assert.rejects(ollamaChat(ollamaUrl, BOREALIS, melding), (e: unknown) => {
    assert.ok(e instanceof Turfeil);
    assert.equal(e.kode, "lokal-nede");
    assert.equal(e.message, `Ollama svarer ikke på ${vert}. Start Ollama og prøv igjen.`);
    return true;
  });
  if (MED_DISPATCHER) {
    oppforsel = "treg";
    await assert.rejects(ollamaChat(ollamaUrl, BOREALIS, melding), (e: unknown) => (e as InstanceType<typeof Turfeil>).kode === "lokal-treg" && (e as Error).message === TREG);
  }
  oppforsel = "feil500";
  await assert.rejects(ollamaChat(ollamaUrl, BOREALIS, melding), /^Error: Ollama svarte med feil 500: model requires more system memory \(12 GiB\) than is available \(8 GiB\)$/);
  assert.equal(ollamaFeiltekst("ikke json"), "ikke json");
  assert.equal(ollamaFeiltekst(""), "ukjent feil");
  // Stopp kastes uendret.
  oppforsel = "treg";
  const k = new AbortController();
  setTimeout(() => k.abort(), 100);
  await assert.rejects(ollamaChat(ollamaUrl, BOREALIS, melding, k.signal), (e: unknown) => (e as Error).name === "AbortError");
});

test("sprakvask: instruksen til agenten og en kode når vasken ikke kan gjøres", async () => {
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://127.0.0.1:9"));
  const nede = await sprakvask("Hei på deg.");
  assert.equal(nede.vasket, false);
  assert.equal(nede.kode, "ollama-nede");
  assert.match(nede.melding ?? "", /^Ollama kjører ikke, så teksten er ikke språkvasket\. Skriv selv etter klarspråksreglene/);
  assert.doesNotMatch(nede.melding ?? "", /installere/, "ikke installer når Ollama bare ikke kjører");
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = ollamaUrl));
  oppforsel = "uten-borealis";
  const mangler = await sprakvask("Hei på deg.");
  assert.equal(mangler.kode, "ikke-installert");
  assert.match(mangler.melding ?? "", /Brukeren kan installere Borealis under Innstillinger\.$/);
  assert.deepEqual(vaskefeil("ollama-nede"), { status: 503, feil: "Ollama kjører ikke. Start Ollama og prøv igjen.", kode: "ollama-nede" });
  assert.deepEqual(vaskefeil("ikke-installert"), { status: 409, feil: "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.", kode: "ikke-installert" });
  assert.deepEqual(vaskefeil(new TypeError("fetch failed")), { status: 500, feil: "Språkvasken feilet. Prøv igjen.", kode: "feil" });
});

test("POST /api/sprakvask: { feil, kode } med norsk tekst, 503 eller 409, aldri «fetch failed» eller instruksen til agenten", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const vask = async () => {
    const r = await fetch(`${leiv.url}/api/sprakvask`, {
      method: "POST",
      headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
      body: JSON.stringify({ tekst: "Vi viser til deres henvendelse." }),
    });
    const data = (await r.json()) as Record<string, unknown>;
    assert.doesNotMatch(JSON.stringify(data), /fetch failed|Skriv selv|klarspråksreglene|brukeren/i);
    return { status: r.status, data };
  };
  try {
    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://127.0.0.1:9"));
    assert.deepEqual(await vask(), { status: 503, data: { feil: "Ollama kjører ikke. Start Ollama og prøv igjen.", kode: "ollama-nede" } });

    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = ollamaUrl));
    oppforsel = "uten-borealis";
    assert.deepEqual(await vask(), { status: 409, data: { feil: "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.", kode: "ikke-installert" } });

    // Ollama lister Borealis, men lukker forbindelsen under vasken (verifiser3/lokale/skript/falsk-krasj.mjs).
    oppforsel = "krasj";
    assert.deepEqual(await vask(), { status: 503, data: { feil: `Ollama svarer ikke på ${vert}. Start Ollama og prøv igjen.`, kode: "ollama-nede" } });

    if (MED_DISPATCHER) {
      oppforsel = "treg";
      assert.deepEqual(await vask(), { status: 503, data: { feil: TREG, kode: "lokal-treg" } });
    }

    oppforsel = "feil500";
    const feil = await vask();
    assert.equal(feil.status, 500);
    assert.equal(feil.data.kode, "feil");
    assert.match(String(feil.data.feil), /^Ollama svarte med feil 500: model requires more system memory/);

    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = "http://192.0.2.2:11434"));
    const ikkeLokal = await vask();
    assert.equal(ikkeLokal.status, 409);
    assert.equal(ikkeLokal.data.kode, "feil");
    assert.match(String(ikkeLokal.data.feil), /^Leiv bruker bare Ollama på denne maskinen/);

    oppdaterKonfig((k) => void (k.borealis.ollamaUrl = ollamaUrl));
    oppforsel = "ok";
    const ok = await vask();
    assert.equal(ok.status, 200);
    assert.equal(ok.data.vasket, true);
    assert.equal(ok.data.tekst, "Vi viser til henvendelsen deres.");
  } finally {
    await leiv.stopp();
  }
});

async function nesteVaskekall(): Promise<http.ServerResponse> {
  const signal = AbortSignal.timeout(8_000);
  while (true) {
    const [foresporsel, svar] = await once(ollama, "request", { signal });
    if (foresporsel.url === "/api/chat") return svar;
  }
}

test("stopp av en språkvask lukker bare det valgte kallet til Ollama, og en ny vask kan starte", async () => {
  oppdaterKonfig((k) => void (k.borealis.ollamaUrl = ollamaUrl));
  oppforsel = "treg";
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const vask = (signal: AbortSignal) => fetch(`${leiv.url}/api/sprakvask`, {
    method: "POST",
    headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: JSON.stringify({ tekst: "Vi viser til deres henvendelse." }),
    signal,
  });
  const forste = new AbortController();
  const andre = new AbortController();
  try {
    const forsteStart = nesteVaskekall();
    const avbrutt = assert.rejects(vask(forste.signal), { name: "AbortError" });
    const forsteSvar = await forsteStart;
    const andreStart = nesteVaskekall();
    const ferdig = vask(andre.signal);
    const andreSvar = await andreStart;

    const lukket = once(forsteSvar, "close", { signal: AbortSignal.timeout(1_500) });
    forste.abort();
    await Promise.all([avbrutt, lukket]);
    assert.equal(andreSvar.destroyed, false);
    andreSvar.end(JSON.stringify({ message: { content: "Vi viser til henvendelsen deres." } }));
    assert.equal((await (await ferdig).json()).vasket, true);

    oppforsel = "ok";
    assert.equal((await (await vask(AbortSignal.timeout(8_000))).json()).vasket, true);
  } finally {
    forste.abort();
    andre.abort();
    await leiv.stopp();
  }
});

function settOppAutomatiskVask() {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = arbeid;
    k.autoVask = true;
    k.borealis.aktiv = true;
    k.borealis.ollamaUrl = ollamaUrl;
    k.modeller = [{ id: "lang", navn: "Lang lokal", type: "openai-kompatibel", modell: "m", baseUrl: `http://127.0.0.1:${langPort}/v1` }];
    k.standardModell = "lang";
  });
}

test("automatisk språkvask av et svar: en kort norsk statuslinje når vasken feiler", async () => {
  settOppAutomatiskVask();
  oppforsel = "krasj";
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "lang" });
  const hendelser: { type: string; tekst?: string }[] = [];
  await kjorTur({ okt, tekst: "Skriv et avsnitt.", emit: (h) => hendelser.push(h as never), signal: new AbortController().signal, mcpMiljo: () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }), godkjenninger: { vent: async () => false } });
  const status = hendelser.filter((h) => h.type === "status").map((h) => h.tekst);
  assert.ok(status.includes("Språkvasker svaret med NB Borealis …"), status.join("\n"));
  assert.ok(status.includes(`Svaret ble ikke språkvasket. Ollama svarer ikke på ${vert}. Start Ollama og prøv igjen.`), status.join("\n"));
  assert.equal(okt.feil, undefined, "svaret er der, så turen feilet ikke");
  assert.equal(okt.meldinger.at(-1)!.rolle, "assistent");
});

test("stopp under automatisk språkvask avbryter Borealis og beholder det opprinnelige svaret", async () => {
  settOppAutomatiskVask();
  oppforsel = "treg";
  const stopp = new AbortController();
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "lang" });
  const start = nesteVaskekall();
  const tur = kjorTur({
    okt, tekst: "Skriv et avsnitt.", emit: () => {}, signal: stopp.signal,
    mcpMiljo: () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }),
    godkjenninger: { vent: async () => false },
  });
  try {
    const kall = await start;
    const lukket = once(kall, "close", { signal: AbortSignal.timeout(1_500) });
    stopp.abort();
    await Promise.all([tur, lukket]);
    const svar = okt.meldinger.filter((m) => m.rolle === "assistent");
    assert.equal(svar.length, 1);
    assert.ok(svar[0].blokker.some((b) => b.type === "tekst" && b.tekst.length >= 80));
    assert.equal(okt.feil, undefined);
  } finally {
    stopp.abort();
  }
});

/** En OpenAI-kompatibel modell som svarer med et langt nok svar til at det språkvaskes automatisk. */
const lang = http.createServer((req, res) => {
  req.resume();
  res.writeHead(200, { "content-type": "text/event-stream" });
  const tekst = "Dette er et svar som er langt nok til at Leiv prøver å språkvaske det automatisk med NB Borealis etterpå.";
  res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: tekst }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
});
await new Promise<void>((r) => lang.listen(0, "127.0.0.1", () => r()));
const langPort = (lang.address() as net.AddressInfo).port;
after(() => lang.close());
