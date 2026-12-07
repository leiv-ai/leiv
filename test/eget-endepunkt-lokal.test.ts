/**
 * Et eget OpenAI-kompatibelt endepunkt på maskinen kan være et program som sender tekstene videre til en skytjeneste.
 * Det regnes derfor som lokalt bare når Leiv kjenner igjen tjenesten (Ollama eller LM Studio på sitt eget API), eller
 * når brukeren har bekreftet det. Modeller med Ollamas skytagg avvises for alle adresser på maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eget-endepunkt-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const { erLokalModell, erUkjentEndepunkt, kanBekrefteLokal, beholdModellvalg, mottakerForModell, kjentLokalTjeneste } = await import("../src/modelladresse.ts");
const { lesKonfig } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");
const { lagOpenAIKlient, listOpenAIModeller, lokalTjener } = await import("../src/leverandorer/openai.ts");
const { tilbyderFor } = await import("../src/modellkatalog.ts");

const egen = (baseUrl: string, ekstra: { tilbyder?: string; bekreftetLokal?: boolean } = {}) => ({ type: "openai-kompatibel", baseUrl, ...ekstra });

test("et eget endepunkt på maskinen er ukjent til det er gjenkjent eller bekreftet", () => {
  for (const u of ["http://127.0.0.1:1337/v1", "http://localhost:1234/v1", "http://127.0.0.1:1234/v1", "http://[::1]:4000/v1"]) {
    assert.equal(erLokalModell(egen(u)), false, u);
    assert.equal(erUkjentEndepunkt(egen(u)), true, u);
    assert.equal(kanBekrefteLokal(egen(u)), true, u);
    assert.equal(mottakerForModell(egen(u)), new URL(u).origin, u);
    // Valget beholdes og historikken skjermes når brukeren bytter, som for en lokal modell.
    assert.equal(beholdModellvalg(egen(u)), true, u);
    assert.equal(erLokalModell(egen(u, { bekreftetLokal: true })), true, u);
    assert.equal(erUkjentEndepunkt(egen(u, { bekreftetLokal: true })), false, u);
    assert.equal(mottakerForModell(egen(u, { bekreftetLokal: true })), undefined, u);
  }
  // Ollama og LM Studio fra modellvelgeren er gjenkjent og trenger ingen bekreftelse.
  for (const tilbyder of ["ollama", "borealis", "lmstudio"]) {
    const m = egen("http://127.0.0.1:1234/v1", { tilbyder });
    assert.equal(erLokalModell(m), true, tilbyder);
    assert.equal(erUkjentEndepunkt(m), false, tilbyder);
    assert.equal(kanBekrefteLokal(m), false, tilbyder);
  }
  assert.equal(erLokalModell({ type: "ollama" }), true);
  // Et eget endepunkt med en annen tilbyder i konfig er heller ikke lokalt uten bekreftelse.
  assert.equal(erLokalModell(egen("http://127.0.0.1:8000/v1", { tilbyder: "egendefinert" })), false);
  // En bekreftelse gjør aldri en adresse på en annen maskin lokal.
  for (const u of ["https://llm.example.org/v1", "http://192.168.1.20:1234/v1", "http://0.0.0.0:1234/v1"]) {
    assert.equal(erLokalModell(egen(u, { bekreftetLokal: true })), false, u);
    assert.equal(erUkjentEndepunkt(egen(u)), false, u);
    assert.equal(kanBekrefteLokal(egen(u)), false, u);
  }
  // Et eldre oppsett på port 1234 uten tilbyder er et eget endepunkt, ikke LM Studio.
  assert.equal(tilbyderFor({ id: "x", navn: "x", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:1234/v1" }), "egendefinert");
});

test("Ollamas standardport uten tilbyder er ukjent, og klienten og personvernet gir samme svar for samme adresse", () => {
  for (const u of ["http://127.0.0.1:11434/v1", "http://localhost:11434/v1", "http://[::1]:11434/v1"]) {
    // Porten alene sier ikke at det er Ollama: et annet program kan lytte der og sende tekstene videre.
    assert.equal(kjentLokalTjeneste(egen(u)), undefined, u);
    assert.equal(lokalTjener(u), undefined, u);
    assert.equal(erLokalModell(egen(u)), false, u);
    assert.equal(erUkjentEndepunkt(egen(u)), true, u);
    assert.equal(kanBekrefteLokal(egen(u)), true, u);
    assert.equal(mottakerForModell(egen(u)), new URL(u).origin, u);
    // Brukeren kan bekrefte det selv.
    assert.equal(erLokalModell(egen(u, { bekreftetLokal: true })), true, u);
    // Med tilbyderen Leiv setter når Ollama har svart på sitt eget API, er tjenesten kjent.
    for (const tilbyder of ["ollama", "borealis"]) {
      assert.equal(kjentLokalTjeneste(egen(u, { tilbyder })), "ollama", u);
      assert.equal(lokalTjener(u, tilbyder), "ollama", u);
      assert.equal(erLokalModell(egen(u, { tilbyder })), true, u);
      assert.equal(erUkjentEndepunkt(egen(u, { tilbyder })), false, u);
      assert.equal(kanBekrefteLokal(egen(u, { tilbyder })), false, u);
    }
  }
  // Ollama og NB Borealis satt opp i Leiv (typen «ollama») er alltid lokale, med eller uten adresse.
  for (const tilbyder of [undefined, "ollama", "borealis"]) {
    assert.equal(erLokalModell({ type: "ollama", tilbyder }), true, tilbyder);
    assert.equal(erLokalModell({ type: "ollama", tilbyder, baseUrl: "http://127.0.0.1:11434" }), true, tilbyder);
    assert.equal(erUkjentEndepunkt({ type: "ollama", tilbyder, baseUrl: "http://127.0.0.1:11434" }), false, tilbyder);
    assert.equal(mottakerForModell({ type: "ollama", tilbyder }), undefined, tilbyder);
  }
  // Porten 1234 alene er ikke LM Studio, verken for klienten eller for personvernet.
  for (const u of ["http://127.0.0.1:1234/v1", "http://localhost:1234/v1"]) {
    assert.equal(kjentLokalTjeneste(egen(u)), undefined, u);
    assert.equal(lokalTjener(u), undefined, u);
    assert.equal(erLokalModell(egen(u)), false, u);
  }
  // Med tilbyderen fra modellkatalogen er tjenesten kjent, uansett porten.
  assert.equal(lokalTjener("http://127.0.0.1:1234/v1", "lmstudio"), "lmstudio");
  assert.equal(kjentLokalTjeneste(egen("http://127.0.0.1:1234/v1", { tilbyder: "lmstudio" })), "lmstudio");
  // En annen tilbyder i konfig eller en annen maskin er ikke Ollama, også på port 11434.
  for (const m of [egen("http://127.0.0.1:11434/v1", { tilbyder: "egendefinert" }), egen("http://192.168.1.20:11434/v1"), egen("https://llm.example.org:11434/v1")]) {
    assert.equal(kjentLokalTjeneste(m), undefined, m.baseUrl);
    assert.equal(lokalTjener(m.baseUrl, m.tilbyder), undefined, m.baseUrl);
    assert.equal(erLokalModell(m), false, m.baseUrl);
  }
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("serveren lagrer bekreftelsen bare for et eget endepunkt på maskinen, og avviser Ollamas skytagger", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const kall = (sti: string, kropp: Record<string, unknown>, metode = "POST") =>
      fetch(`${leiv.url}/api${sti}`, { method: metode, headers: { "content-type": "application/json", "x-leiv-token": leiv.token }, body: JSON.stringify(kropp) });
    const finn = (navn: string) => lesKonfig().modeller.find((m) => m.navn === navn);

    assert.equal((await kall("/modeller", { type: "openai-kompatibel", navn: "Ukjent", modell: "m", baseUrl: "http://127.0.0.1:1337/v1" })).status, 200);
    assert.equal(finn("Ukjent")?.bekreftetLokal, undefined);
    assert.equal(erLokalModell(finn("Ukjent")), false);

    assert.equal((await kall("/modeller", { type: "openai-kompatibel", navn: "Bekreftet", modell: "m", baseUrl: "http://127.0.0.1:1338/v1", bekreftetLokal: true })).status, 200);
    assert.equal(finn("Bekreftet")?.bekreftetLokal, true);
    assert.equal(erLokalModell(finn("Bekreftet")), true);

    // På en annen maskin blir bekreftelsen ikke lagret.
    assert.equal((await kall("/modeller", { type: "openai-kompatibel", navn: "Ekstern", modell: "m", baseUrl: "https://llm.example.org/v1", bekreftetLokal: true })).status, 200);
    assert.equal(finn("Ekstern")?.bekreftetLokal, undefined);

    // Ollamas skytagg avvises på alle porter på maskinen.
    for (const modell of ["gpt-oss:120b-cloud", "qwen3-coder:480b-cloud", "deepseek:cloud"]) {
      const r = await kall("/modeller", { type: "openai-kompatibel", navn: `Sky ${modell}`, modell, baseUrl: "http://127.0.0.1:8080/v1", bekreftetLokal: true });
      assert.equal(r.status, 400, modell);
      assert.match(((await r.json()) as { feil: string }).feil, /kjører i skyen/);
      assert.equal(finn(`Sky ${modell}`), undefined);
    }

    // Brukeren kan bekrefte og angre senere.
    const id = finn("Ukjent")!.id;
    assert.equal((await kall(`/modeller/${id}`, { bekreftetLokal: true }, "PATCH")).status, 200);
    assert.equal(erLokalModell(finn("Ukjent")), true);
    assert.equal((await kall(`/modeller/${id}`, { bekreftetLokal: false }, "PATCH")).status, 200);
    assert.equal(finn("Ukjent")?.bekreftetLokal, undefined);
    assert.equal(erLokalModell(finn("Ukjent")), false);
    assert.equal((await kall(`/modeller/${id}`, { bekreftetLokal: "ja" }, "PATCH")).status, 400);
    assert.equal((await kall(`/modeller/${finn("Ekstern")!.id}`, { bekreftetLokal: true }, "PATCH")).status, 400);
    assert.equal(finn("Ekstern")?.bekreftetLokal, undefined);
  } finally {
    await leiv.stopp();
  }
});

test("klienten sender ikke en modell med Ollamas skytagg til en adresse på maskinen, uansett porten", async () => {
  let kall = 0;
  const tjener = http.createServer((req, res) => {
    kall++;
    if (req.url?.endsWith("/models")) {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ data: [{ id: "qwen3:8b" }, { id: "gpt-oss:120b-cloud" }, { id: "kimi:cloud" }, { id: "llama3.2" }] }));
    }
    res.statusCode = 500;
    res.end();
  });
  await new Promise<void>((r) => tjener.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(tjener.address() as net.AddressInfo).port}/v1`;
  try {
    // «Finn modeller» viser ikke skymodellene.
    assert.deepEqual(await listOpenAIModeller(base), ["llama3.2", "qwen3:8b"]);
    const for_ = kall;
    const klient = lagOpenAIKlient({ baseUrl: base, modell: "gpt-oss:120b-cloud" });
    await assert.rejects(
      klient.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: () => {} }),
      /kjører i skyen/,
    );
    assert.equal(kall, for_, "ingenting skal sendes til tjenesten");
  } finally {
    tjener.closeAllConnections();
    tjener.close();
  }
});
