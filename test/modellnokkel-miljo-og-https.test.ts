/**
 * En egen modell kan bare ta API-nøkkelen fra en miljøvariabel for API-nøkler (navnet slutter på _API_KEY), og Leiv sender
 * aldri en nøkkel ukryptert (http://) til en annen maskin. Ellers kunne en egen modell sende for eksempel GITHUB_TOKEN eller
 * LEIV_TOKEN til en adresse den selv velger.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-modellnokkel-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.OLLAMA_HOST = "127.0.0.1:9";
// På Windows kan en fil være åpen et øyeblikk etter testen, så slettingen prøves noen ganger.
after(() => fs.rmSync(rot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const { erNokkelvariabel, hentNokkel, lagreNokkel, ukryptertNokkelGrunn } = await import("../src/konfig.ts");
const { lagLeverandor } = await import("../src/leverandorer/index.ts");
const { lesKonfig } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");
const { lagAnthropicKlient } = await import("../src/leverandorer/anthropic.ts");
const { lagOpenAIKlient } = await import("../src/leverandorer/openai.ts");
type Modelloppsett = import("../src/konfig.ts").Modelloppsett;

test("bare variabler for API-nøkler kan brukes som nøkkel til en ny modell", () => {
  for (const navn of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "MIN_TJENESTE_API_KEY"]) assert.equal(erNokkelvariabel(navn), true, navn);
  for (const navn of ["GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY", "LEIV_TOKEN", "LEIV_X_API_KEY", "openai_api_key", "PATH", "", undefined]) {
    assert.equal(erNokkelvariabel(navn), false, String(navn));
  }
  // Nøkkelen fra en tillatt variabel brukes som før.
  process.env.TEST_API_KEY = "sk-test";
  const m: Modelloppsett = { id: "m-test", navn: "Egen", type: "openai-kompatibel", baseUrl: "https://api.eksempel.no/v1", apiNokkelEnv: "TEST_API_KEY" };
  assert.equal(hentNokkel(m), "sk-test");
});

test("nøkkelen sendes aldri over http til en annen maskin", () => {
  assert.match(ukryptertNokkelGrunn("http://ond.example/v1")!, /ukryptert/);
  for (const ok of ["https://api.eksempel.no/v1", "http://127.0.0.1:1234/v1", "http://localhost:11434/v1", "http://[::1]:8080/v1", undefined]) {
    assert.equal(ukryptertNokkelGrunn(ok), undefined, String(ok));
  }
  lagreNokkel("med-nokkel", "sk-lagret");
  const modell = (baseUrl: string): Modelloppsett => ({ id: "med-nokkel", navn: "Egen", type: "openai-kompatibel", baseUrl, modell: "x" });
  const lag = (baseUrl: string) => lagLeverandor(modell(baseUrl), lesKonfig(), () => ({}) as never);
  assert.throws(() => lag("http://ond.example/v1"), /ukryptert/);
  assert.doesNotThrow(() => lag("https://api.eksempel.no/v1"));
  assert.doesNotThrow(() => lag("http://127.0.0.1:1234/v1"));
  // Samtalen beskyttes også for en tjeneste som ikke trenger nøkkel.
  assert.throws(() => lagLeverandor({ ...modell("http://192.168.1.20:8000/v1"), id: "uten-nokkel" }, lesKonfig(), () => ({}) as never), /HTTPS/);
});

test("Anthropic nøkkel krever kryptert forbindelse til ekstern adresse", () => {
  const forrige = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "http://modell.example/v1";
  try {
    assert.throws(() => lagAnthropicKlient({ apiNokkel: "eksempelnokkel" }), /ukryptert/);
  } finally {
    if (forrige === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = forrige;
  }
});

test("leverandørbytte via videresending stoppes med en norsk feilmelding", async (t) => {
  const foresporsler: { url: string; redirect?: RequestRedirect }[] = [];
  t.mock.method(globalThis, "fetch", async (inn: string | URL | Request, valg?: RequestInit) => {
    foresporsler.push({ url: String(inn), redirect: valg?.redirect });
    return new Response(null, { status: 307, headers: { location: "https://annen.example/" } });
  });
  const tur = {
    system: "Svar på norsk.",
    meldinger: [],
    verktoy: [],
    signal: AbortSignal.timeout(2000),
    onTekst: () => {},
  };
  const forrige = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "https://valgt.example";
  try {
    const klienter = [
      lagOpenAIKlient({ baseUrl: "https://valgt.example", modell: "eksempel" }),
      lagAnthropicKlient({ apiNokkel: "eksempelnokkel" }),
    ];
    for (const klient of klienter) await assert.rejects(klient.kjor(tur), /modellen ba leiv om å bruke en annen adresse/i);
    assert.ok(foresporsler.length >= 2);
    for (const kall of foresporsler) {
      assert.equal(new URL(kall.url).origin, "https://valgt.example");
      assert.equal(kall.redirect, "manual");
    }
  } finally {
    if (forrige === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = forrige;
  }
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("serveren avviser en modell med en annen variabel eller en nøkkel over http", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const post = (kropp: Record<string, unknown>) =>
      fetch(`${leiv.url}/api/modeller`, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": leiv.token }, body: JSON.stringify(kropp) });
    const r1 = await post({ type: "openai-kompatibel", navn: "Ond", baseUrl: "https://ond.example/v1", apiNokkelEnv: "GITHUB_TOKEN" });
    assert.equal(r1.status, 400);
    assert.match(((await r1.json()) as { feil: string }).feil, /_API_KEY/);
    const r2 = await post({ type: "openai-kompatibel", navn: "Ukryptert", baseUrl: "http://ond.example/v1", nokkel: "sk-x" });
    assert.equal(r2.status, 400);
    assert.match(((await r2.json()) as { feil: string }).feil, /ukryptert/);
    assert.equal((await post({ type: "openai-kompatibel", navn: "Trygg", baseUrl: "https://api.eksempel.no/v1", nokkel: "sk-x" })).status, 200);
    assert.equal((await post({ type: "openai-kompatibel", navn: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", nokkel: "sk-x" })).status, 200);
    assert.equal((await post({ type: "openai", navn: "OpenAI", apiNokkelEnv: "OPENAI_API_KEY" })).status, 200);
    const navn = lesKonfig().modeller.map((m) => m.navn);
    assert.ok(!navn.includes("Ond") && !navn.includes("Ukryptert"), navn.join(", "));
  } finally {
    await leiv.stopp();
  }
});
