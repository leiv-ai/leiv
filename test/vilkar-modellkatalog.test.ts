/**
 * Modellkatalogen før brukervilkårene er godtatt: ingen oppslag på nettet (heller ikke OpenRouters offentlige liste), og
 * ingen nøkkel lagres eller testes. `fetch` er byttet ut, så ingenting går ut på nettet.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-katalog-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.OLLAMA_HOST = "127.0.0.1:11434";
for (const n of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[n];
delete process.env.LEIV_VILKAR;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const forespurt: string[] = [];
globalThis.fetch = (async (inn: string | URL | Request) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  forespurt.push(url);
  if (url.startsWith("https://openrouter.ai/api/v1/models")) {
    return Response.json({ data: [{ id: "qwen/qwen3-coder", name: "Qwen: Qwen3 Coder", created: 1790000000, context_length: 262144, supported_parameters: ["tools"] }] });
  }
  if (url.startsWith("https://openrouter.ai/api/v1/key")) return Response.json({ data: {} });
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lagreKonfig, lesKonfig, standardKonfig } = await import("../src/konfig.ts");
const v = await import("../src/vilkar.ts");

const tilNett = () => forespurt.filter((u) => !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u));

/** Kaller katalogens rute og gir svaret. */
async function rute(katalog: ReturnType<typeof kat.lagModellkatalog>, metode: string, del: string[], kropp: Record<string, unknown> = {}) {
  let svar: { status: number; data: any } | undefined;
  await katalog.rute(
    { metode, del: ["api", "modellkatalog", ...del], url: new URL("http://127.0.0.1/api/modellkatalog"), kropp, req: {} as never, res: {} as never },
    { json: (status: number, data: unknown) => void (svar = { status, data: data as any }), sse: () => () => {}, sendHendelse: () => {} } as never,
  );
  return svar!;
}

test("ingen kall til OpenRouter eller andre tilbydere før vilkårene er godtatt, og nøkler avvises", async () => {
  const k = standardKonfig();
  k.modellkatalog.offentligeOppslag = true;
  lagreKonfig(k);
  const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { vanlig: 500, frisk: 500 } });
  try {
    forespurt.length = 0;
    const svar = await katalog.hent(true);
    const openrouter = svar.tilbydere.find((t) => t.id === "openrouter");
    assert.equal(openrouter?.kilde, "fast");
    assert.equal(openrouter?.feil, undefined, "ingen feilmelding lagres");
    for (const metode of ["PUT", "POST"] as const) {
      const r = metode === "PUT" ? await rute(katalog, "PUT", ["nokler", "openrouter"], { nokkel: "sk-or-test" }) : await rute(katalog, "POST", ["nokler", "openrouter", "test"]);
      assert.equal(r.status, 403);
      assert.deepEqual(r.data, { feil: v.VILKAR_MELDING, kode: v.VILKAR_KODE });
    }
    await rute(katalog, "PUT", ["innstillinger"], { offentligeOppslag: true });
    assert.deepEqual(tilNett(), []);
    assert.equal(fs.existsSync(path.join(hjem, "nokler.json")), false, "ingen nøkkel er lagret");

    // Godtatt: den offentlige listen hentes.
    const naa = lesKonfig();
    naa.vilkar = { versjon: v.VILKAR_VERSJON, godtatt: new Date().toISOString() };
    lagreKonfig(naa);
    forespurt.length = 0;
    const etter = await katalog.hent(true);
    assert.ok(tilNett().some((u) => u.startsWith("https://openrouter.ai/api/v1/models")), tilNett().join(", "));
    assert.equal(etter.tilbydere.find((t) => t.id === "openrouter")?.kilde, "nett");
  } finally {
    await katalog.stopp();
  }
});
