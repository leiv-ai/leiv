/**
 * 401-svar fra API-et logges der serverens utdata havner i en loggfil: stien og om
 * hodet x-leiv-token var med, aldri selve nøkkelen og ikke spørrestrengen (src/tilgangslogg.ts, src/server.ts).
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tilgangslogg-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(rot, "arbeid"));
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: path.join(rot, "arbeid") }));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const { lagTilgangslogg } = await import("../src/tilgangslogg.ts");
const { startServer } = await import("../src/server.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

function hent(url: string, hoder: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { headers: hoder }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    r.on("error", reject);
    r.end();
  });
}

test("lagTilgangslogg: stien og om hodet var med, samme linje høyst hvert 10. sekund og høyst 30 per minutt", () => {
  const linjer: string[] = [];
  let t = Date.parse("2026-12-01T12:00:00Z");
  const logg = lagTilgangslogg({ skriv: (l) => linjer.push(l), naa: () => t });
  logg("GET", "/api/tale/status", false);
  logg("GET", "/api/tale/status", true);
  assert.deepEqual(linjer, [
    "2026-12-01T12:00:00.000Z Tilgang: 401 på GET /api/tale/status (uten x-leiv-token).",
    "2026-12-01T12:00:00.000Z Tilgang: 401 på GET /api/tale/status (med x-leiv-token, men nøkkelen gjelder ikke her).",
  ]);
  // Samme svar igjen innen 10 s logges ikke, men telles i neste linje.
  t += 5_000;
  logg("GET", "/api/tale/status", false);
  logg("GET", "/api/tale/status", false);
  assert.equal(linjer.length, 2);
  t += 6_000;
  logg("GET", "/api/tale/status", false);
  assert.equal(linjer.at(-1), "2026-12-01T12:00:11.000Z Tilgang: 401 på GET /api/tale/status (uten x-leiv-token). 2 svar til med 401 er ikke logget siden forrige linje.");
  // Høyst 30 linjer i minuttet, også med ulike stier.
  for (let i = 0; i < 50; i++) logg("GET", `/api/okter/${i}`, false);
  assert.equal(linjer.length, 30);
  t += 60_000;
  logg("POST", "/api/konfig", true);
  assert.equal(linjer.length, 31);
  assert.match(linjer.at(-1)!, /POST \/api\/konfig .* 23 svar til med 401 er ikke logget siden forrige linje\.$/);
  // Bare synlige tegn, og en lang sti kortes ned.
  logg("GET\n", `/api/${"x".repeat(400)}\r\nfalsk linje`, false);
  const siste = linjer.at(-1)!;
  assert.doesNotMatch(siste, /[\r\n]/);
  assert.ok(siste.length < 260, siste);
});

test("serveren logger 401 fra API-et med stien og om hodet var med, aldri nøkkelen eller spørrestrengen", async () => {
  const linjer: string[] = [];
  const opprinnelig = console.warn;
  console.warn = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  // Som tjeneste (utdataene går til en loggfil). Skrivebordsappen (LEIV_SKRIVEBORD=1) bruker samme vei.
  const leiv = await startServer({ port: await ledigPort(), tjeneste: true, planlegger: false });
  try {
    const FEIL = "feilNOKKEL_0123456789abcdefghijkl";
    assert.equal(await hent(`${leiv.url}/api/tale/status?hemmelig=spor`), 401);
    assert.equal(await hent(`${leiv.url}/api/status`, { "x-leiv-token": FEIL }), 401);
    assert.equal(await hent(`${leiv.url}/api/status`, { "x-leiv-token": leiv.token }), 200);
    const tilgang = linjer.filter((l) => l.includes("Tilgang: 401"));
    assert.equal(tilgang.length, 2, linjer.join("\n"));
    assert.match(tilgang[0], /Tilgang: 401 på GET \/api\/tale\/status \(uten x-leiv-token\)\.$/);
    assert.match(tilgang[1], /Tilgang: 401 på GET \/api\/status \(med x-leiv-token, men nøkkelen gjelder ikke her\)\.$/);
    const alt = linjer.join("\n");
    assert.ok(!alt.includes(FEIL) && !alt.includes(leiv.token), "nøkkelen står aldri i loggen");
    assert.ok(!alt.includes("hemmelig"), "spørrestrengen står ikke i loggen");
  } finally {
    console.warn = opprinnelig;
    await leiv.stopp();
  }
});

test("i terminalen («leiv start») logges ikke 401", async () => {
  const linjer: string[] = [];
  const opprinnelig = console.warn;
  console.warn = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    assert.equal(await hent(`${leiv.url}/api/tale/status`), 401);
    assert.deepEqual(
      linjer.filter((l) => l.includes("Tilgang: 401")),
      [],
    );
  } finally {
    console.warn = opprinnelig;
    await leiv.stopp();
  }
});
