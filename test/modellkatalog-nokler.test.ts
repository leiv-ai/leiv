/**
 * Nøklene til API-tilbyderne: PUT tester nøkkelen først. Avvist (401/403, og
 * Googles 400) gir 400 og ingenting lagret. Nettfeil lagrer nøkkelen med en merknad. Verdien står aldri i svar eller
 * feilmeldinger. `hentNokkel` bruker tilbyderens nøkkel. Og feilene fra openai.ts og anthropic.ts blir `Turfeil`.
 * Tilbyderne er falske (fetch er byttet ut, Anthropic svarer fra en lokal HTTP-server).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-nokler-"));
process.env.LEIV_HJEM = hjem;
process.env.HOME = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
for (const n of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];

const GOD = "AIza-god-nokkel-123";
const DARLIG = "AIza-darlig-nokkel-456";
const NETTFEIL = "AIza-nettfeil-789";

const ekteFetch = globalThis.fetch;
/** Kall til Anthropic API (modellisten og testen), med nøkkelen som ble sendt. */
const tilAnthropic: string[] = [];
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  if (url.startsWith("http://127.0.0.1:") && !url.includes(":9/")) return ekteFetch(inn, init);
  const auth = new Headers(init?.headers).get("authorization") ?? "";
  if (url.startsWith("https://api.anthropic.com/")) {
    const nokkel = new Headers(init?.headers).get("x-api-key") ?? "";
    tilAnthropic.push(nokkel);
    if (nokkel === GOD) return Response.json({ data: [{ id: "claude-opus-5-5", display_name: "Claude Opus 5.5", type: "model" }] });
    return Response.json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, { status: 401 });
  }
  if (url.startsWith("https://generativelanguage.googleapis.com/")) {
    if (auth.endsWith(NETTFEIL)) throw new TypeError("fetch failed");
    if (auth.endsWith(GOD)) return Response.json({ data: [{ id: "models/gemini-4-hydrogen" }, { id: "models/gemini-4-carbon" }, { id: "models/imagen-5" }] });
    return Response.json({ error: { code: 400, message: "Please pass a valid API key", status: "INVALID_ARGUMENT" } }, { status: 400 });
  }
  if (url.startsWith("https://api.mistral.ai/")) {
    if (auth.endsWith(GOD)) return Response.json({ data: [] });
    return new Response(`{"message":"Unauthorized ${auth}"}`, { status: 401 });
  }
  if (url === "https://openrouter.ai/api/v1/key") return auth.endsWith(GOD) ? Response.json({ data: { label: "x" } }) : new Response("{}", { status: 401 });
  if (url.startsWith("https://openrouter.ai/api/v1/models")) return Response.json({ data: [] });
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { hentNokkel, lagreKonfig, standardKonfig } = await import("../src/konfig.ts");
const { lagOpenAIKlient } = await import("../src/leverandorer/openai.ts");
const { lagAnthropicKlient } = await import("../src/leverandorer/anthropic.ts");
const { Turfeil } = await import("../src/agent/typer.ts");

lagreKonfig(standardKonfig());
const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { vanlig: 500, frisk: 500 } });
const svar: string[] = [];
async function kall(metode: string, sti: string, kropp: Record<string, unknown> = {}): Promise<{ status: number; data: any }> {
  const url = new URL(`http://127.0.0.1${sti}`);
  const del = url.pathname.split("/").filter(Boolean);
  let ut = { status: 0, data: undefined as any };
  await katalog.rute({ metode, del, url, kropp, req: {} as any, res: {} as any }, { json: (status, data) => void (ut = { status, data }), sse: () => () => {}, sendHendelse: () => {} });
  svar.push(JSON.stringify(ut.data));
  return ut;
}
const { lesLagredeNokler: nokler } = await import("../src/nokkelhvelv.ts");
const finnesNokkelfil = () => fs.existsSync(path.join(hjem, "nokler.json"));

test.after(async () => {
  await katalog.stopp();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("avvist nøkkel gir 400 med norsk melding, og ingenting lagres", async () => {
  const r = await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: DARLIG });
  assert.equal(r.status, 400);
  assert.equal(r.data.feil, "Google Gemini avviste nøkkelen.");
  assert.ok(!finnesNokkelfil() || !nokler()["tilbyder:gemini"]);
  const m = await kall("PUT", "/api/modellkatalog/nokler/mistral", { nokkel: DARLIG });
  assert.equal(m.data.feil, "Mistral avviste nøkkelen.");
  const o = await kall("PUT", "/api/modellkatalog/nokler/openrouter", { nokkel: DARLIG });
  assert.equal(o.data.feil, "OpenRouter avviste nøkkelen.");
});

test("nettfeil: nøkkelen lagres med merknaden «Kunne ikke teste nøkkelen nå»", async () => {
  const r = await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: NETTFEIL });
  assert.equal(r.status, 200);
  assert.equal(r.data.tilbyder.merknad, "Kunne ikke teste nøkkelen nå");
  assert.equal(r.data.tilbyder.tilgjengelig, true);
  assert.equal(nokler()["tilbyder:gemini"], NETTFEIL);
  // Windows har ikke Unix-rettigheter (statSync gir alltid 0o666). Der beskytter tilgangslisten til brukerprofilen datamappen.
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(hjem, "nokler.json")).mode & 0o777, 0o600);
});

test("godtatt nøkkel: lagret, testet, og listen kommer fra tilbyderen (bare samtalemodeller)", async () => {
  const r = await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: GOD });
  assert.equal(r.status, 200);
  assert.deepEqual({ kilde: r.data.tilbyder.nokkel.kilde, godtatt: r.data.tilbyder.nokkel.godtatt }, { kilde: "lagret", godtatt: true });
  assert.equal(r.data.tilbyder.kilde, "nett");
  assert.equal(r.data.tilbyder.merknad, undefined);
  const k = (await kall("GET", "/api/modellkatalog")).data;
  assert.deepEqual(k.modeller.filter((m: { tilbyder: string }) => m.tilbyder === "gemini").map((m: { modell: string }) => m.modell).sort(), ["gemini-4-carbon", "gemini-4-hydrogen"]);
  // hentNokkel bruker tilbyderens nøkkel for modeller valgt i katalogen.
  const valgt = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "gemini", modell: "gemini-4-hydrogen" });
  const modell = valgt.data.konfig.modeller.find((m: { id: string }) => m.id === valgt.data.modellId);
  assert.equal(hentNokkel(modell), GOD);
  // Test på nytt.
  const t = await kall("POST", "/api/modellkatalog/nokler/gemini/test");
  assert.equal(t.data.tilbyder.nokkel.godtatt, true);
});

test("nøkkelen fra miljøet vises som «miljo», og slettingen fjerner bare den lagrede", async () => {
  process.env.MISTRAL_API_KEY = GOD;
  const k = (await kall("GET", "/api/modellkatalog")).data;
  const mistral = k.tilbydere.find((t: { id: string }) => t.id === "mistral");
  assert.deepEqual(mistral.nokkel, { kilde: "miljo", miljovariabel: "MISTRAL_API_KEY" });
  assert.equal(mistral.tilgjengelig, true);
  delete process.env.MISTRAL_API_KEY;
  const s = await kall("DELETE", "/api/modellkatalog/nokler/gemini");
  assert.equal(s.data.tilbyder.handling, "legg-til-nokkel");
  assert.equal(s.data.tilbyder.nokkel, undefined);
  assert.equal(nokler()["tilbyder:gemini"], undefined);
  assert.equal((await kall("POST", "/api/modellkatalog/nokler/gemini/test")).status, 400);
});

test("ANTHROPIC_API_KEY i miljøet sendes ikke til Anthropic før brukeren trykker Test eller velger Anthropic API", async () => {
  process.env.ANTHROPIC_API_KEY = DARLIG;
  try {
    const anthropic = async (sti = "/api/modellkatalog") => (await kall("GET", sti)).data.tilbydere.find((t: { id: string }) => t.id === "anthropic");
    const forst = await anthropic();
    await anthropic("/api/modellkatalog?frisk=1");
    const t = await anthropic();
    assert.deepEqual(tilAnthropic, [], "ingen kall til Anthropic av seg selv");
    // Vises nøytralt: fra miljøet, ikke testet, ikke avvist.
    assert.deepEqual(forst.nokkel, { kilde: "miljo", miljovariabel: "ANTHROPIC_API_KEY" });
    assert.deepEqual(t.nokkel, { kilde: "miljo", miljovariabel: "ANTHROPIC_API_KEY" });
    assert.equal(t.tilgjengelig, true);
    assert.equal(t.merknad, undefined);
    assert.equal(t.kilde, "fast", "den innebygde listen, ikke en hentet");

    // Test: nå sendes nøkkelen, og avvisningen sier hvor nøkkelen kommer fra.
    const test1 = await kall("POST", "/api/modellkatalog/nokler/anthropic/test");
    assert.deepEqual(tilAnthropic, [DARLIG]);
    assert.equal(test1.data.tilbyder.nokkel.kilde, "miljo");
    assert.equal(test1.data.tilbyder.nokkel.godtatt, false);
    assert.equal(test1.data.tilbyder.merknad, "Nøkkelen i ANTHROPIC_API_KEY ble avvist");

    // En annen nøkkel i miljøet er ikke tatt i bruk ennå, før brukeren velger Anthropic API.
    process.env.ANTHROPIC_API_KEY = GOD;
    tilAnthropic.length = 0;
    const ny = await anthropic("/api/modellkatalog?frisk=1");
    assert.deepEqual(tilAnthropic, []);
    assert.deepEqual(ny.nokkel, { kilde: "miljo", miljovariabel: "ANTHROPIC_API_KEY" });
    const valgt = await kall("POST", "/api/modellkatalog/velg", { tilbyder: "anthropic", modell: "claude-opus-5-5" });
    assert.ok(valgt.status === 200 || valgt.status === 409, JSON.stringify(valgt.data));
    tilAnthropic.length = 0;
    const etter = await anthropic("/api/modellkatalog?frisk=1");
    assert.deepEqual(tilAnthropic, [GOD], "etter valget hentes listen med nøkkelen");
    assert.equal(etter.kilde, "nett");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    lagreKonfig(standardKonfig());
  }
});

test("ugyldige kall: lokale tilbydere, tom nøkkel og mellomrom avvises", async () => {
  assert.equal((await kall("PUT", "/api/modellkatalog/nokler/ollama", { nokkel: GOD })).status, 400);
  assert.equal((await kall("PUT", "/api/modellkatalog/nokler/egendefinert", { nokkel: GOD })).status, 400);
  assert.equal((await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: "" })).status, 400);
  assert.equal((await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: "to ord" })).status, 400);
});

test("nøkkelverdiene står aldri i svarene", () => {
  for (const s of svar) for (const v of [GOD, DARLIG, NETTFEIL]) assert.ok(!s.includes(v), `${v} i ${s.slice(0, 200)}`);
});

/* ---------- Turfeil fra openai.ts og anthropic.ts ---------- */

const tur = (klient: ReturnType<typeof lagOpenAIKlient>) =>
  klient.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: () => {} });

async function falskServer(status: number, kropp: string, hoder: Record<string, string> = {}): Promise<{ url: string; lukk: () => void }> {
  const s = http.createServer((_q, r) => {
    r.writeHead(status, { "content-type": "application/json", ...hoder });
    r.end(kropp);
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, lukk: () => s.close() };
}

test("openai.ts: manglende nøkkel, avvist nøkkel og grense gir Turfeil med tilbyder", async () => {
  await assert.rejects(tur(lagOpenAIKlient({ baseUrl: "https://api.mistral.ai/v1", modell: "mistral-small-latest" })), (e: unknown) => {
    assert.ok(e instanceof Turfeil);
    assert.equal(e.kode, "mangler-nokkel");
    assert.equal(e.message, "Mistral mangler API-nøkkel.");
    assert.equal(e.hvem.tilbyder, "mistral");
    return true;
  });
  await assert.rejects(tur(lagOpenAIKlient({ baseUrl: "https://api.mistral.ai/v1", modell: "x", apiNokkel: DARLIG })), (e: unknown) => e instanceof Turfeil && e.kode === "nokkel-avvist" && !e.message.includes(DARLIG));
  await assert.rejects(tur(lagOpenAIKlient({ baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", modell: "x", apiNokkel: DARLIG })), (e: unknown) => e instanceof Turfeil && e.kode === "nokkel-avvist" && e.hvem.tilbyder === "gemini");
  const grense = await falskServer(429, '{"error":"rate"}');
  await assert.rejects(tur(lagOpenAIKlient({ baseUrl: `${grense.url}/v1`, modell: "x" })), (e: unknown) => e instanceof Turfeil && e.kode === "grense-nadd");
  grense.lukk();
  // En lokal modell uten nøkkel er greit, og en vanlig serverfeil er ikke en Turfeil.
  const feil = await falskServer(500, '{"error":"oi"}');
  await assert.rejects(tur(lagOpenAIKlient({ baseUrl: `${feil.url}/v1`, modell: "x" })), (e: unknown) => !(e instanceof Turfeil) && /feil 500/.test((e as Error).message));
  feil.lukk();
});

test("anthropic.ts: manglende nøkkel, 401 og 429 gir Turfeil", async () => {
  const kjor = (k: ReturnType<typeof lagAnthropicKlient>) => tur(k as ReturnType<typeof lagOpenAIKlient>);
  const tom = await falskServer(200, "{}");
  process.env.ANTHROPIC_BASE_URL = tom.url;
  await assert.rejects(kjor(lagAnthropicKlient({})), (e: unknown) => e instanceof Turfeil && e.kode === "mangler-nokkel" && e.hvem.tilbyder === "anthropic");
  tom.lukk();
  const avvist = await falskServer(401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', { "x-should-retry": "false" });
  process.env.ANTHROPIC_BASE_URL = avvist.url;
  await assert.rejects(kjor(lagAnthropicKlient({ apiNokkel: DARLIG })), (e: unknown) => e instanceof Turfeil && e.kode === "nokkel-avvist");
  avvist.lukk();
  const grense = await falskServer(429, '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}', { "x-should-retry": "false" });
  process.env.ANTHROPIC_BASE_URL = grense.url;
  await assert.rejects(kjor(lagAnthropicKlient({ apiNokkel: GOD })), (e: unknown) => e instanceof Turfeil && e.kode === "grense-nadd");
  grense.lukk();
  delete process.env.ANTHROPIC_BASE_URL;
});

test("en lagret nøkkel går foran miljøet: «Endre» etter en avvist ANTHROPIC_API_KEY virker", async () => {
  process.env.ANTHROPIC_API_KEY = DARLIG;
  try {
    const anthropic = async (sti = "/api/modellkatalog") => (await kall("GET", sti)).data.tilbydere.find((t: { id: string }) => t.id === "anthropic");
    tilAnthropic.length = 0;
    const test1 = await kall("POST", "/api/modellkatalog/nokler/anthropic/test");
    assert.equal(test1.data.tilbyder.merknad, "Nøkkelen i ANTHROPIC_API_KEY ble avvist");
    assert.deepEqual(tilAnthropic, [DARLIG]);

    // Endre: lagre en gyldig nøkkel. Den brukes etterpå, ikke den avviste miljønøkkelen.
    tilAnthropic.length = 0;
    const lagret = await kall("PUT", "/api/modellkatalog/nokler/anthropic", { nokkel: GOD });
    assert.equal(lagret.status, 200);
    assert.deepEqual({ kilde: lagret.data.tilbyder.nokkel.kilde, godtatt: lagret.data.tilbyder.nokkel.godtatt }, { kilde: "lagret", godtatt: true });
    const etter = await anthropic("/api/modellkatalog?frisk=1");
    assert.equal(etter.nokkel.kilde, "lagret");
    assert.equal(etter.nokkel.miljovariabel, undefined);
    // Kontoer sier da at miljønøkkelen brukes igjen når den lagrede fjernes.
    assert.equal(etter.nokkel.ogsaIMiljo, true);
    assert.equal(etter.nokkel.godtatt, true);
    assert.equal(etter.tilgjengelig, true);
    assert.equal(etter.merknad, undefined, "ikke lenger «Nøkkelen i ANTHROPIC_API_KEY ble avvist»");
    const test2 = await kall("POST", "/api/modellkatalog/nokler/anthropic/test");
    assert.equal(test2.data.tilbyder.nokkel.godtatt, true);
    assert.ok(!tilAnthropic.includes(DARLIG), `den avviste miljønøkkelen ble sendt igjen: ${tilAnthropic.join(", ")}`);

    // Samtalene bruker også den lagrede nøkkelen (hentNokkel), for alle API-tilbydere.
    const modell = kat.lagModelloppsett({ tilbyder: "anthropic", modell: "claude-opus-5-5", navn: "Claude Opus 5.5" });
    assert.equal(modell.apiNokkelEnv, "ANTHROPIC_API_KEY");
    assert.equal(hentNokkel(modell), GOD);
    process.env.GEMINI_API_KEY = DARLIG;
    await kall("PUT", "/api/modellkatalog/nokler/gemini", { nokkel: GOD });
    assert.equal(hentNokkel(kat.lagModelloppsett({ tilbyder: "gemini", modell: "gemini-4-hydrogen", navn: "Gemini" })), GOD);
    // En nøkkel lagret på selve modellen går fortsatt foran tilbyderens.
    assert.equal(hentNokkel({ ...modell, id: "anthropic/egen" }), GOD);

    // Fjernes den lagrede nøkkelen, brukes miljøet igjen (og den er fortsatt avvist).
    await kall("DELETE", "/api/modellkatalog/nokler/anthropic");
    assert.equal(hentNokkel(modell), DARLIG);
    const fjernet = await anthropic();
    assert.deepEqual([fjernet.nokkel.kilde, fjernet.nokkel.miljovariabel], ["miljo", "ANTHROPIC_API_KEY"]);
    assert.equal(fjernet.nokkel.ogsaIMiljo, undefined);
    // Uten miljøvariabel: ingen merknad om miljøet på en lagret nøkkel.
    delete process.env.ANTHROPIC_API_KEY;
    await kall("PUT", "/api/modellkatalog/nokler/anthropic", { nokkel: GOD });
    const bareLagret = await anthropic();
    assert.deepEqual([bareLagret.nokkel.kilde, bareLagret.nokkel.ogsaIMiljo], ["lagret", undefined]);
    await kall("DELETE", "/api/modellkatalog/nokler/anthropic");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    await kall("DELETE", "/api/modellkatalog/nokler/gemini");
    lagreKonfig(standardKonfig());
  }
});
