/**
 * Tidsgrenser og bufring i modellkatalogen: en treg tilbyder gir svar fra bufferen
 * innen 2 s, og hendelsen `modellkatalog_endret` når de nye dataene kommer. En lokal tjener som henger, holder heller
 * ikke svaret igjen. Ingen nett: `fetch` er byttet ut.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-tid-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-tid-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));
process.env.OLLAMA_HOST = "127.0.0.1:11434";
for (const n of ["OPENROUTER_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "MISTRAL_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[n];

let openrouterForsinkelse = 2500;
let openrouterKall = 0;
globalThis.fetch = (async (inn: string | URL | Request, init?: RequestInit) => {
  const url = String(inn instanceof Request ? inn.url : inn);
  const signal = init?.signal ?? undefined;
  const vent = (ms: number) =>
    new Promise<void>((ok, nei) => {
      const t = setTimeout(ok, ms);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        nei(Object.assign(new Error("avbrutt"), { name: signal.reason?.name ?? "AbortError" }));
      });
    });
  if (url.startsWith("https://openrouter.ai/api/v1/models")) {
    openrouterKall++;
    await vent(openrouterForsinkelse);
    return Response.json({ data: [{ id: "lab/ny-modell", name: "Lab: Ny modell 2", created: 1790000000, supported_parameters: ["tools"] }] });
  }
  if (url === "http://127.0.0.1:11434/api/tags") {
    await vent(60_000); // henger: tidsgrensen på 1,5 s skal slå inn
    return Response.json({ models: [] });
  }
  throw new TypeError("fetch failed");
}) as typeof fetch;

const kat = await import("../src/modellkatalog.ts");
const { lagreKonfig, standardKonfig } = await import("../src/konfig.ts");

const k = standardKonfig();
k.modellkatalog.offentligeOppslag = true;
lagreKonfig(k);
// En gammel buffer (7 timer, OpenRouter regnes som gammel etter 6) med én modell.
fs.writeFileSync(
  path.join(hjem, "modellkatalog.json"),
  JSON.stringify({
    versjon: 1,
    kilder: { openrouter: { hentet: new Date(Date.now() - 7 * 3600_000).toISOString(), modeller: [{ modell: "lab/gammel-modell", navn: "Gammel modell 1", verktoy: true }], antall: 1, nokkel: "" } },
    nokler: {},
  }),
);

test.after(() => fs.rmSync(hjem, { recursive: true, force: true }));

test("treg tilbyder: svar fra bufferen innen 2 s, så modellkatalog_endret når nye data kommer", async () => {
  const hendelser: unknown[] = [];
  let endret: () => void = () => {};
  const kom = new Promise<void>((ok) => (endret = ok));
  const katalog = kat.lagModellkatalog({
    sendHendelse: (h) => {
      hendelser.push(h);
      endret();
    },
    agenter: { liste: async () => [], modeller: async () => null },
  });
  const start = Date.now();
  const forste = await katalog.hent(false);
  const tid = Date.now() - start;
  assert.ok(tid < 2000, `svarte etter ${tid} ms`);
  const or = forste.modeller.filter((m) => m.tilbyder === "openrouter").map((m) => m.modell);
  assert.deepEqual(or, ["lab/gammel-modell"]);
  assert.equal(forste.tilbydere.find((t) => t.id === "ollama")?.tilgjengelig, false);

  await kom;
  assert.deepEqual(hendelser, [{ type: "modellkatalog_endret" }]);
  const andre = await katalog.hent(false);
  assert.deepEqual(andre.modeller.filter((m) => m.tilbyder === "openrouter").map((m) => m.modell), ["lab/ny-modell"]);
  // Den nye listen er bufret på disk, og blir ikke hentet på nytt mens den er fersk.
  const fil = JSON.parse(fs.readFileSync(path.join(hjem, "modellkatalog.json"), "utf8"));
  assert.equal(fil.kilder.openrouter.modeller[0].modell, "lab/ny-modell");
  const kall = openrouterKall;
  await katalog.hent(false);
  assert.equal(openrouterKall, kall);
  await katalog.stopp();
});

test("?frisk=1 venter på nye lister, men høyst 6 s", async () => {
  openrouterForsinkelse = 100;
  const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null } });
  const start = Date.now();
  const k2 = await katalog.hent(true);
  assert.ok(Date.now() - start < 6500);
  assert.ok(k2.tilbydere.find((t) => t.id === "openrouter")?.hentet);
  await katalog.stopp();
});

test("tilbyderen svarer ikke: feilen står på tilbyderen, og den bufrede listen vises fortsatt", async () => {
  openrouterForsinkelse = 9000; // lengre enn tidsgrensen på 5 s
  const katalog = kat.lagModellkatalog({ sendHendelse: () => {}, agenter: { liste: async () => [], modeller: async () => null }, ventMs: { frisk: 6000 } });
  const k3 = await katalog.hent(true);
  const or = k3.tilbydere.find((t) => t.id === "openrouter")!;
  assert.match(or.feil ?? "", /Kunne ikke hente listen fra OpenRouter \(tidsavbrudd\)/);
  assert.deepEqual(k3.modeller.filter((m) => m.tilbyder === "openrouter").map((m) => m.modell), ["lab/ny-modell"]);
  await katalog.stopp();
});
