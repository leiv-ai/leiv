import { after, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
const testhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lokaltjeneste-"));
process.env.LEIV_HJEM = testhjem;
after(() => fs.rmSync(testhjem, { recursive: true, force: true }));

const {
  AnnenBrukerFeil,
  godtattUid,
  kontrollerLokalTjeneste,
  lyttereForPort,
  sjekkTjenesteeier,
  tolkWindowslyttere,
  uidFraLsof,
} = await import("../src/lokaltjeneste.js");
const { tolkProcNetTcp } = await import("../src/klientbruker.js");

/** /proc/net/tcp med én socket som lytter på 127.0.0.1:<port> (little-endian), eid av `uid`. */
function procTcp(port: number, uid: number, adresse = "0100007F"): string {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  return (
    "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n" +
    `   0: ${adresse}:${hex} 00000000:0000 0A 00000000:00000000 00:00000000 00000000 ${String(uid).padStart(5)}        0 516094 1 0000000000000000 100 0 0 10 0\n`
  );
}

const linux = (tcp: string, tcp6 = "") => ({
  plattform: "linux" as const,
  egenUid: 1001,
  uidMin: 1000,
  les: async (fil: string) => (fil.endsWith("tcp6") ? tcp6 : tcp),
  logg: () => {},
});

test("en lokal tjeneste godtas når den eies av brukeren selv, root eller en systemkonto", async () => {
  for (const uid of [1001, 0, 998, 65534]) {
    const svar = await sjekkTjenesteeier("http://127.0.0.1:11434", linux(procTcp(11434, uid)));
    assert.equal(svar.vurdering, "godta", `uid ${uid}`);
  }
});

test("en lokal tjeneste avvises når en annen vanlig bruker eier porten", async () => {
  const svar = await sjekkTjenesteeier("http://127.0.0.1:11434", linux(procTcp(11434, 1002)));
  assert.deepEqual(svar, { vurdering: "avvis", uid: 1002 });
  // Også når den andre brukeren lytter på alle adresser (0.0.0.0) og adressen er «localhost».
  const alle = await sjekkTjenesteeier("http://localhost:1234/v1", linux(procTcp(1234, 1002, "00000000")));
  assert.equal(alle.vurdering, "avvis");
});

test("en lokal tjeneste avvises når en annen bruker lytter på ::1, selv om adressen er 127.0.0.1", async () => {
  const tcp6 =
    "  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n" +
    "   0: 00000000000000000000000001000000:2CAA 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1002        0 7001 1 0000000000000000 100 0 0 10 0\n";
  const svar = await sjekkTjenesteeier("http://127.0.0.1:11434", linux(procTcp(11434, 1001), tcp6));
  assert.equal(svar.vurdering, "avvis");
});

test("ingen lytter på porten gir «ukjent», og andre porter og adresser telles ikke", async () => {
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", linux(procTcp(1234, 1002)))).vurdering, "ukjent");
  // 192.168.1.10:11434 nås ikke via 127.0.0.1.
  const rader = tolkProcNetTcp(procTcp(11434, 1002, "0A01A8C0"), "LE");
  assert.equal(lyttereForPort(rader, 11434).length, 0);
  // En adresse som ikke er på maskinen, kontrolleres ikke.
  assert.equal((await sjekkTjenesteeier("http://ollama.example:11434", linux(procTcp(11434, 1002)))).vurdering, "ukjent");
});

test("kontrollerLokalTjeneste kaster en norsk feil når en annen bruker eier porten", async () => {
  await assert.rejects(
    kontrollerLokalTjeneste("http://127.0.0.1:11434", "Ollama", linux(procTcp(11434, 1002))),
    (e: unknown) => e instanceof AnnenBrukerFeil && /annen brukerkonto/.test(e.message) && /sender ikke tekst eller nøkler/.test(e.message),
  );
  await kontrollerLokalTjeneste("http://127.0.0.1:11434", "Ollama", linux(procTcp(11434, 1001)));
});

test("macOS: eieren leses fra lsof, og en annen brukers tjeneste avvises", async () => {
  assert.deepEqual(uidFraLsof("p123\nu501\nf3\n"), [501]);
  const mac = (utdata: string) => ({ plattform: "darwin" as const, egenUid: 501, kjor: async () => utdata, logg: () => {} });
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", mac("p1\nu501\n"))).vurdering, "godta");
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", mac("p1\nu502\n"))).vurdering, "avvis");
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", mac(""))).vurdering, "ukjent");
});

test("Windows: en tjeneste i en annen brukers økt avvises, egen økt og tjenester (økt 0) godtas", async () => {
  assert.deepEqual(tolkWindowslyttere("127.0.0.1|2|2\r\n"), [{ adresse: "127.0.0.1", okt: 2, egen: 2 }]);
  const win = (utdata: string) => ({ plattform: "win32" as const, kjor: async () => utdata, logg: () => {} });
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", win("127.0.0.1|2|2\r\n"))).vurdering, "godta");
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", win("0.0.0.0|0|2\r\n"))).vurdering, "godta");
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", win("::1|3|2\r\n"))).vurdering, "avvis");
  assert.equal((await sjekkTjenesteeier("http://127.0.0.1:11434", win("192.168.1.10|3|2\r\n"))).vurdering, "ukjent");
});

test("godtattUid: egen uid og systemkontoer godtas, andre vanlige brukere ikke", () => {
  assert.equal(godtattUid(1001, 1001, 1000), true);
  assert.equal(godtattUid(999, 1001, 1000), true);
  assert.equal(godtattUid(1000, 1001, 1000), false);
});

test("Ollama og lokale OpenAI-kompatible modeller avviser en ny adresse", async (t) => {
  const { ollamaChat } = await import("../src/ollama.js");
  const { lagLeverandor } = await import("../src/leverandorer/index.js");
  const { standardKonfig } = await import("../src/konfig.js");
  const kall = t.mock.method(globalThis, "fetch", async (_url: string, valg: RequestInit) => {
    assert.equal(valg.redirect, "manual");
    return new Response(null, { status: 302 });
  });
  const feil = /Den lokale modellen ba Leiv bruke en annen adresse/;
  await assert.rejects(ollamaChat("http://127.0.0.1:9", "borealis", [{ role: "user", content: "Hei" }]), feil);

  const modell = lagLeverandor(
    { id: "lokal", navn: "Lokal modell", type: "openai-kompatibel", modell: "modell", baseUrl: "http://127.0.0.1:9/v1" },
    standardKonfig(),
    () => { throw new Error("Modellen trenger ingen koblinger."); },
  );
  assert.equal(modell.type, "modell");
  await assert.rejects(
    modell.kjor({
      system: "Svar på norsk.",
      meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "Hei" }], tid: new Date().toISOString() }],
      verktoy: [],
      signal: new AbortController().signal,
      onTekst: () => {},
    }),
    feil,
  );
  assert.equal(kall.mock.callCount(), 2);
});

// Krever root for å starte en tjeneste som en annen bruker. Hoppes over ellers.
test(
  "tekst og nøkler sendes ikke til en lokal modell som en annen bruker på maskinen eier",
  { skip: process.platform !== "linux" || process.getuid?.() !== 0 },
  async () => {
    const skript = `
      const http = require("node:http");
      const s = http.createServer((q, r) => { process.stdout.write("KALL " + q.url + "\\n"); r.end("{}"); });
      s.listen(0, "127.0.0.1", () => process.stdout.write("PORT " + s.address().port + "\\n"));`;
    const barn = spawn(process.execPath, ["-e", skript], { uid: 4242, gid: 4242, stdio: ["ignore", "pipe", "inherit"] });
    let utdata = "";
    barn.stdout.on("data", (d) => (utdata += String(d)));
    try {
      while (!/PORT \d+/.test(utdata)) await once(barn.stdout, "data");
      const port = Number(/PORT (\d+)/.exec(utdata)![1]);
      const { ollamaChat, ollamaTilgjengelig } = await import("../src/ollama.js");
      const url = `http://127.0.0.1:${port}`;
      assert.equal(await ollamaTilgjengelig(url), false);
      await assert.rejects(ollamaChat(url, "borealis", [{ role: "user", content: "Ola Nordmann" }]), AnnenBrukerFeil);
      const { listOpenAIModeller } = await import("../src/leverandorer/openai.js");
      assert.deepEqual(await listOpenAIModeller(`${url}/v1`, "nokkel-som-ikke-skal-sendes"), []);
      assert.doesNotMatch(utdata, /KALL/);

      // Til sammenligning: en tjeneste Leiv selv eier, godtas.
      const egen = http.createServer((_q, r) => r.end("{}"));
      await new Promise<void>((ok) => egen.listen(0, "127.0.0.1", ok));
      const egenPort = (egen.address() as { port: number }).port;
      assert.equal(await ollamaTilgjengelig(`http://127.0.0.1:${egenPort}`), true);
      egen.close();
    } finally {
      barn.kill();
    }
  },
);
