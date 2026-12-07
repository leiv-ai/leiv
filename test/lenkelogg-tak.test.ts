/**
 * Linjene om lenker til arbeidsflaten (en engangskode fra en annen bruker på maskinen, eller en forbindelse som ikke kunne
 * sjekkes) har et tak på 30 linjer i minuttet, som 401-linjene i tilgangsloggen. En kode som ikke finnes, avvises før
 * forbindelsen sjekkes: da leses ikke /proc, og ingenting skrives i loggen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lenkelogg-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { lagLoggtak } = await import("../src/tilgangslogg.ts");
const { sjekkKlientbruker } = await import("../src/klientbruker.ts");
const { startServer } = await import("../src/server.ts");

test("lagLoggtak: høyst 30 linjer i minuttet, og linjene som ble holdt tilbake, telles i neste linje", () => {
  const ut: string[] = [];
  let t = 1_000_000;
  const logg = lagLoggtak({ skriv: (l) => ut.push(l), naa: () => t });
  for (let i = 0; i < 100; i++) logg(`linje ${i}`);
  assert.equal(ut.length, 30);
  assert.equal(ut[29], "linje 29");
  t += 60_000;
  logg("ny");
  assert.equal(ut.at(-1), "ny 70 linjer til om tilgang er ikke logget siden forrige linje.");
  logg("neste");
  assert.equal(ut.at(-1), "neste");
});

/** /proc/net/tcp på en little-endian maskin: Leiv (uid 1000) lytter på 4798, nobody (65534) er koblet til fra 54321. */
const TCP = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:12BE 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 516094 1 00000000d7234a9c 100 0 0 10 0
   1: 0100007F:D431 0100007F:12BE 01 00000000:00000000 00:00000000 00000000 65534        0 516100 1 0000000000000000 20 4 30 10 -1
`;

test("sjekkKlientbruker skriver høyst 30 linjer i minuttet til Leivs logg", { skip: os.endianness() !== "LE" }, async () => {
  const linjer: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  try {
    const fra = { remoteAddress: "127.0.0.1", remotePort: 54321, localAddress: "127.0.0.1", localPort: 4798 };
    const valg = { plattform: "linux" as const, egenUid: 1000, les: async (fil: string) => (fil.endsWith("tcp") ? TCP : "") };
    for (let i = 0; i < 200; i++) assert.equal(await sjekkKlientbruker(fra, valg), "avvis");
  } finally {
    console.error = opprinnelig;
  }
  const avvist = linjer.filter((l) => l.startsWith("Tilgang: avviste en lenke"));
  assert.ok(avvist.length > 0 && avvist.length <= 30, `${avvist.length} linjer`);
});

test("en kode som ikke finnes, avvises før forbindelsen sjekkes", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "server.ts"), "utf8");
  const finnes = kilde.indexOf("if (!t.harEngangskode(kode))");
  const sjekk = kilde.indexOf("await sjekkKlientbruker(req.socket)");
  assert.ok(finnes > 0 && sjekk > finnes, "koden sjekkes før /proc leses");
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

const SOM_ROOT = process.platform === "linux" && process.getuid?.() === 0 && spawnSync("setpriv", ["--version"]).status === 0;

/** Sender `antall` lenker med oppdiktede koder som brukeren nobody, og gir statusene. */
function oppdiktedeKoder(url: string, antall: number): Promise<number[]> {
  const skript = `
    const http = require("node:http");
    const [url, antall] = [process.argv[1], Number(process.argv[2])];
    const statuser = [];
    const neste = (i) => {
      if (i === antall) return process.stdout.write(JSON.stringify(statuser));
      http.get(url + "/?kode=oppdiktet" + i, { headers: { "sec-fetch-site": "none" } }, (res) => {
        res.resume();
        res.on("end", () => { statuser.push(res.statusCode); neste(i + 1); });
      }).on("error", (e) => { statuser.push(String(e)); neste(i + 1); });
    };
    neste(0);`;
  return new Promise((resolve, reject) => {
    const p = spawn("setpriv", ["--reuid=65534", "--regid=65534", "--clear-groups", process.execPath, "-e", skript, url, String(antall)], { cwd: "/", stdio: ["ignore", "pipe", "pipe"] });
    let ut = "";
    p.stdout.on("data", (d) => (ut += d));
    p.on("error", reject);
    p.on("close", () => {
      try {
        resolve(JSON.parse(ut));
      } catch (e) {
        reject(new Error(`${String(e)}: ${ut}`));
      }
    });
  });
}

test("Linux som root: oppdiktede koder fra en annen bruker gir 401 og ingen linjer i loggen", { skip: !SOM_ROOT }, async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const linjer: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  try {
    const statuser = await oppdiktedeKoder(leiv.url, 50);
    assert.deepEqual(statuser, Array(50).fill(401));
    assert.deepEqual(linjer.filter((l) => l.startsWith("Tilgang:")), []);
  } finally {
    console.error = opprinnelig;
    await leiv.stopp();
  }
});
