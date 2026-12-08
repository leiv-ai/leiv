/**
 * `hent_nettside` og IP-adressene: hvert ledd slås opp på nytt, alle svarene fra DNS kontrolleres, og Leiv kobler til
 * den kontrollerte adressen. Oppslaget og tilkoblingen er testkroker, så ingen forespørsel går ut på nettet.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettside-ip-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
test.after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { hentNettside, Nettsidefeil } = await import("../src/agent/nettside.ts");
type Hentevalg = import("../src/agent/nettside.ts").Hentevalg;

const IKKE_OFFENTLIGE = [
  "127.0.0.1", "127.8.9.10", "0.0.0.0", "10.0.0.1", "172.16.5.4", "192.168.0.10", "100.64.0.1", "169.254.169.254",
  "224.0.0.1", "255.255.255.255", "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1",
  "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::7f00:1", "2002:7f00:1::1",
];

async function feilFra(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof Nettsidefeil, `ventet Nettsidefeil, fikk ${String(e)}`);
    return e.message;
  }
  assert.fail("ventet en feil");
}

const ingenTilkobling: Hentevalg["koble"] = () => assert.fail("Leiv skal ikke koble til");

test("DNS-svar som ikke er offentlige, avvises før tilkobling", async () => {
  for (const ip of IKKE_OFFENTLIGE) {
    const melding = await feilFra(hentNettside("https://nyheter.example/", { oppslag: async () => [ip], koble: ingenTilkobling }));
    assert.match(melding, /bare fra offentlige nettsteder\. nyheter\.example peker til denne maskinen/, ip);
  }
});

test("ett ikke-offentlig svar blant flere stopper hele navnet", async () => {
  const melding = await feilFra(hentNettside("http://nyheter.example/", { oppslag: async () => ["93.184.216.34", "10.0.0.5"], koble: ingenTilkobling }));
  assert.match(melding, /offentlige nettsteder/);
  assert.match(await feilFra(hentNettside("http://nyheter.example/", { oppslag: async () => [], koble: ingenTilkobling })), /offentlige nettsteder/);
});

test("adresser skrevet som IP direkte i adressen kontrolleres uten oppslag", async () => {
  const valg: Hentevalg = { oppslag: async () => assert.fail("ingen oppslag for en IP-adresse"), koble: ingenTilkobling };
  for (const vert of ["127.0.0.1", "[::1]", "[::ffff:7f00:1]", "169.254.169.254", "0x7f.1", "2130706433", "017700000001", "[fd00::1]"]) {
    assert.match(await feilFra(hentNettside(`http://${vert}/`, valg)), /offentlige nettsteder/, vert);
  }
});

test("navn uten punktum og lokale navn avvises", async () => {
  const valg: Hentevalg = { oppslag: async () => ["93.184.216.34"], koble: ingenTilkobling };
  for (const vert of ["intranett", "skriver.local", "ruter.lan", "tjener.internal", "a.localhost"]) {
    assert.match(await feilFra(hentNettside(`http://${vert}/`, valg)), /offentlige nettsteder/, vert);
  }
});

test("en DNS-feil gir en norsk melding", async () => {
  const feil = Object.assign(new Error("getaddrinfo ENOTFOUND finnes-ikke.example"), { code: "ENOTFOUND" });
  const melding = await feilFra(hentNettside("https://finnes-ikke.example/", { oppslag: async () => Promise.reject(feil), koble: ingenTilkobling }));
  assert.equal(melding, "Fant ikke nettstedet finnes-ikke.example.");
});

/** En testtjener og kroker som kobler til den, uansett hvilken offentlig IP-adresse oppslaget ga. */
async function tjener(behandler: http.RequestListener): Promise<{ port: number; lukk: () => void }> {
  const server = http.createServer(behandler);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { port: (server.address() as net.AddressInfo).port, lukk: () => (server.close(), server.closeAllConnections()) };
}

test("Leiv kobler til den kontrollerte adressen, også for IPv6", async () => {
  const t = await tjener((_req, res) => res.writeHead(200, { "content-type": "text/plain" }).end("ok"));
  try {
    for (const ip of ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]) {
      const koblet: string[] = [];
      const svar = await hentNettside(`http://nyheter.example:${t.port}/`, {
        oppslag: async () => [ip],
        koble: (adresse, port) => (koblet.push(adresse), net.connect(port, "127.0.0.1")),
      });
      assert.equal(svar.data.toString(), "ok");
      assert.deepEqual(koblet, [ip]);
    }
  } finally {
    t.lukk();
  }
});

test("hvert ledd i en videresending slås opp og kontrolleres på nytt", async () => {
  const t = await tjener((req, res) => {
    if (req.url === "/a") res.writeHead(302, { location: "/b" }).end();
    else res.writeHead(200, { "content-type": "text/plain" }).end("ok");
  });
  try {
    // Første oppslag gir en offentlig adresse, det neste en lokal. Det andre leddet skal stoppes før tilkobling.
    const svar = ["93.184.216.34", "127.0.0.1"];
    let oppslag = 0;
    const koblet: string[] = [];
    const melding = await feilFra(
      hentNettside(`http://nyheter.example:${t.port}/a`, {
        oppslag: async () => [svar[oppslag++]!],
        koble: (adresse, port) => (koblet.push(adresse), net.connect(port, "127.0.0.1")),
      }),
    );
    assert.match(melding, /offentlige nettsteder/);
    assert.equal(oppslag, 2);
    assert.deepEqual(koblet, ["93.184.216.34"]);
  } finally {
    t.lukk();
  }
});

test("krokene finnes bare i koden: verktøyet sender ikke inndata videre til dem", async () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "nettside.ts"), "utf8");
  // Verktøyet bruker modulobjektet `nettsidekroker`, som bare tester endrer.
  assert.match(kilde, /hentNettside\(url\.href, \{\s*\.\.\.nettsidekroker,/);
  assert.ok(!/process\.env\.[A-Z_]*(?:OPPSLAG|KOBLE|NETTSIDE)/.test(kilde), "ingen miljøvariabel slår på krokene");
});
