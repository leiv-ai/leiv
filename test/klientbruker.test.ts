/**
 * Engangskoden står i argumentene til xdg-open og nettleseren, og på Linux kan alle brukere lese dem.
 * Serveren godtar derfor bare koden fra en forbindelse som eies av samme bruker: raden for klientens socket i
 * /proc/net/tcp har eierens uid. Avvises koden, er den ikke brukt opp.
 * Tolkingen testes med tekst slik kjernen skriver den. På Linux testes også ekte forbindelser, og som root en annen
 * bruker (nobody, med setpriv).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { spawnSync, spawn } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-klientbruker-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui, { recursive: true });
fs.writeFileSync(path.join(ui, "index.html"), `<!doctype html><title>Leiv</title>`);
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const { adresseFraProc, kanoniskAdresse, tolkProcNetTcp, finnKlientrad, vurderEier, sjekkKlientbruker } = await import("../src/klientbruker.ts");
const { startServer } = await import("../src/server.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const LINUX = process.platform === "linux";

/** /proc/net/tcp på en little-endian maskin: Leiv (uid 1000) lytter på 4798 (0x12BE), nobody (65534) er koblet til fra 54321 (0xD431). */
const TCP = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:12BE 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 516094 1 00000000d7234a9c 100 0 0 10 0
   1: 0100007F:D431 0100007F:12BE 01 00000000:00000000 00:00000000 00000000 65534        0 516100 1 0000000000000000 20 4 30 10 -1
   2: 0100007F:12BE 0100007F:D431 01 00000000:00000000 00:00000000 00000000  1000        0 516101 1 0000000000000000 20 4 30 10 -1
   3: 0100007F:D432 0100007F:12BE 01 00000000:00000000 00:00000000 00000000  1000        0 516102 1 0000000000000000 20 4 30 10 -1
   4: 0100007F:D434 0100007F:12BE 06 00000000:00000000 03:00001770 00000000     0        0 0 3 0000000000000000
   5: 0100007F:D435 0100007F:12BE 01 00000000:00000000 00:00000000 00000000     0        0 516105 1 0000000000000000 20 4 30 10 -1
`;

/** /proc/net/tcp6: ::1 lytter, og en IPv6-socket (uid 1001) er koblet til ::ffff:127.0.0.1. */
const TCP6 = `  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000000000000000000001000000:12BE 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 7001 1 0000000000000000 100 0 0 10 0
   1: 0000000000000000FFFF00000100007F:D433 0000000000000000FFFF00000100007F:12BE 01 00000000:00000000 00:00000000 00000000  1001        0 7002 1 0000000000000000 20 4 30 10 -1
`;

const fra = (port: number, adresse = "127.0.0.1") => ({ remoteAddress: adresse, remotePort: port, localAddress: "127.0.0.1", localPort: 4798 });

test("adressene i /proc/net/tcp og tcp6 tolkes i maskinens byterekkefølge", () => {
  assert.equal(adresseFraProc("0100007F", "LE"), "127.0.0.1");
  assert.equal(adresseFraProc("7F000001", "BE"), "127.0.0.1");
  assert.equal(adresseFraProc("00000000", "LE"), "0.0.0.0");
  assert.equal(adresseFraProc("00000000000000000000000001000000", "LE"), kanoniskAdresse("::1"));
  assert.equal(adresseFraProc("00000000000000000000000000000001", "BE"), kanoniskAdresse("::1"));
  assert.equal(adresseFraProc("0000000000000000FFFF00000100007F", "LE"), "127.0.0.1", "IPv4 i IPv6 blir IPv4");
  assert.equal(adresseFraProc("0000000000000000FFFF00000100007F".toLowerCase(), "LE"), "127.0.0.1");
  assert.equal(adresseFraProc("0100007", "LE"), null);
  assert.equal(adresseFraProc("0100007G", "LE"), null);

  assert.equal(kanoniskAdresse("::ffff:127.0.0.1"), "127.0.0.1");
  assert.equal(kanoniskAdresse("::1"), "0000:0000:0000:0000:0000:0000:0000:0001");
  assert.equal(kanoniskAdresse("fe80::1%lo"), "fe80:0000:0000:0000:0000:0000:0000:0001");
  assert.equal(kanoniskAdresse("2001:db8::"), "2001:0db8:0000:0000:0000:0000:0000:0000");
  assert.equal(kanoniskAdresse("1:2:3:4:5:6:7:8"), "0001:0002:0003:0004:0005:0006:0007:0008");
  for (const ugyldig of [undefined, "", "localhost", "1:2:3", "::1::2", "256.0.0.1", "1.2.3"]) assert.equal(kanoniskAdresse(ugyldig), null, String(ugyldig));
});

test("radene tolkes, og klientens rad er den med klientens port som lokal ende", () => {
  const rader = tolkProcNetTcp(TCP, "LE");
  assert.equal(rader.length, 6, "overskriften hoppes over");
  assert.deepEqual(rader[1], { lokal: "127.0.0.1", lokalPort: 54321, fjern: "127.0.0.1", fjernPort: 4798, tilstand: 1, uid: 65534, inode: 516100 });
  assert.equal(rader[0]!.tilstand, 0x0a);
  // Ikke serverens egen rad for den samme forbindelsen (lokal 4798, fjern 54321), som Leiv eier.
  assert.equal(finnKlientrad(rader, fra(54321))?.uid, 65534);
  assert.equal(finnKlientrad(rader, fra(0xd432))?.uid, 1000);
  assert.equal(finnKlientrad(rader, fra(4797)), undefined);
  assert.equal(finnKlientrad(rader, { ...fra(54321), localPort: 4799 }), undefined, "en annen serverport");
  assert.equal(finnKlientrad(rader, { remotePort: 54321, localPort: 4798 }), undefined, "uten adresse");

  const rader6 = tolkProcNetTcp(TCP6, "LE");
  assert.equal(rader6.length, 2);
  assert.equal(finnKlientrad(rader6, fra(0xd433))?.uid, 1001, "IPv6-socket mot ::ffff:127.0.0.1");
  assert.equal(finnKlientrad(rader6, fra(0xd433, "::ffff:127.0.0.1"))?.uid, 1001);
  assert.deepEqual(tolkProcNetTcp("tull\n\n   0: x\n", "LE"), []);
});

test("bare samme bruker godtas (og root, som uansett kan lese nøkkelfila), ikke en socket uten eier", () => {
  const rader = tolkProcNetTcp(TCP, "LE");
  assert.equal(vurderEier(finnKlientrad(rader, fra(0xd432)), 1000), "samme");
  assert.equal(vurderEier(finnKlientrad(rader, fra(54321)), 1000), "annen");
  assert.equal(vurderEier(finnKlientrad(rader, fra(0xd435)), 1000), "samme", "root (for eksempel WSL som videresender localhost)");
  assert.equal(vurderEier(finnKlientrad(rader, fra(0xd434)), 1000), "annen", "TIME_WAIT: ingen prosess kan lese svaret");
  assert.equal(vurderEier(finnKlientrad(rader, fra(4797)), 1000), "ukjent");
  assert.equal(vurderEier(finnKlientrad(rader, fra(54321)), 65534), "samme");
});

test("sjekkKlientbruker: avviser en annen bruker, godtar ellers, og logger når den ikke kan sjekke", async () => {
  const logg: string[] = [];
  const procfiler = (filer: Record<string, string | Error>) => async (fil: string) => {
    const f = filer[fil];
    if (f === undefined) throw Object.assign(new Error(`ENOENT: ${fil}`), { code: "ENOENT" });
    if (f instanceof Error) throw f;
    return f;
  };
  const valg = (filer: Record<string, string | Error>) => ({ plattform: "linux" as const, egenUid: 1000, les: procfiler(filer), logg: (t: string) => logg.push(t) });
  const begge = { "/proc/net/tcp": TCP, "/proc/net/tcp6": TCP6 };
  // Fikstur-tekstene er skrevet for little-endian.
  if (os.endianness() === "LE") {
    assert.equal(await sjekkKlientbruker(fra(54321), valg(begge)), "avvis");
    assert.match(logg.pop()!, /^Tilgang: avviste en lenke til arbeidsflaten fra en annen bruker på maskinen \(uid 65534, 127\.0\.0\.1:54321\)\. Koden er ikke brukt opp\.$/);
    assert.equal(await sjekkKlientbruker(fra(0xd433), valg(begge)), "avvis", "IPv6-socket fra en annen bruker");
    logg.length = 0;
    assert.equal(await sjekkKlientbruker(fra(0xd432), valg(begge)), "godta");
    assert.equal(await sjekkKlientbruker(fra(0xd432), valg({ "/proc/net/tcp": TCP })), "godta", "tcp6 mangler når IPv6 er slått av");
    assert.deepEqual(logg, [], "ingen logg når eieren er funnet");
  }
  assert.equal(await sjekkKlientbruker(fra(4797), valg(begge)), "godta");
  assert.match(logg.pop()!, /^Tilgang: fant ikke forbindelsen fra 127\.0\.0\.1:4797 i \/proc\/net\/tcp\. Lenken ble godtatt/);
  const nektet = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
  assert.equal(await sjekkKlientbruker(fra(54321), valg({ "/proc/net/tcp": nektet, "/proc/net/tcp6": nektet })), "godta");
  assert.match(logg.pop()!, /^Tilgang: kunne ikke lese \/proc\/net\/tcp: EACCES/);
  assert.equal(await sjekkKlientbruker(fra(54321), valg({})), "godta", "ingen /proc");
  assert.match(logg.pop()!, /kunne ikke lese \/proc\/net\/tcp: ENOENT/);

  // macOS og Windows: ingen /proc, ingenting leses og ingenting logges.
  let lest = false;
  const darwin = { plattform: "darwin" as const, egenUid: 1000, les: async () => ((lest = true), TCP), logg: (t: string) => logg.push(t) };
  assert.equal(await sjekkKlientbruker(fra(54321), darwin), "godta");
  assert.equal(await sjekkKlientbruker(fra(54321), { ...darwin, plattform: "win32" }), "godta");
  assert.equal(lest, false);
  assert.deepEqual(logg, []);
});

test("Linux: raden for en ekte forbindelse finnes, med vår egen uid", { skip: !LINUX }, async () => {
  const tjener = net.createServer();
  await new Promise<void>((r) => tjener.listen(0, "127.0.0.1", () => r()));
  const port = (tjener.address() as net.AddressInfo).port;
  const mottatt = new Promise<net.Socket>((r) => tjener.once("connection", r));
  const klient = net.connect(port, "127.0.0.1");
  try {
    const socket = await mottatt;
    const rader = tolkProcNetTcp(fs.readFileSync("/proc/net/tcp", "latin1"));
    const rad = finnKlientrad(rader, socket);
    assert.ok(rad, "klientens rad finnes");
    assert.equal(rad.uid, process.getuid!());
    assert.equal(rad.lokalPort, socket.remotePort);
    assert.equal(rad.fjernPort, port);
    const logg: string[] = [];
    assert.equal(await sjekkKlientbruker(socket, { logg: (t) => logg.push(t) }), "godta");
    assert.deepEqual(logg, []);
  } finally {
    klient.destroy();
    tjener.close();
  }
});

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

function innlosning(url: string): Promise<{ status: number; location?: string; tekst: string }> {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { headers: { "sec-fetch-site": "none" } }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, tekst }));
    });
    r.on("error", reject);
    r.end();
  });
}

test("Linux: egen innløsning av koden godtas uten melding i loggen", { skip: !LINUX }, async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const logg: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void logg.push(a.map(String).join(" "));
  try {
    const r = await innlosning(leiv.engangsadresse());
    assert.equal(r.status, 302, r.tekst);
    assert.match(r.location ?? "", /^\/#okt=[A-Za-z0-9_-]+$/);
    assert.ok(!logg.some((l) => l.startsWith("Tilgang:")), logg.join("\n"));
  } finally {
    console.error = opprinnelig;
    await leiv.stopp();
  }
});

const SOM_ROOT = LINUX && process.getuid?.() === 0 && spawnSync("setpriv", ["--version"]).status === 0;

/** Løser inn adressen som brukeren nobody (uid 65534) og gir status og øktnøkkel (som JSON). */
function somNobody(url: string): Promise<{ status: number; okt: string | null; tekst: string }> {
  const skript = `
    const http = require("node:http");
    http.get(process.argv[1], { headers: { "sec-fetch-site": "none" } }, (res) => {
      let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => {
        const okt = (res.headers.location || "").split("#okt=")[1] || null;
        process.stdout.write(JSON.stringify({ uid: process.getuid(), status: res.statusCode, okt, tekst: t }));
      });
    }).on("error", (e) => { process.stdout.write(JSON.stringify({ feil: e.message })); });`;
  return new Promise((resolve, reject) => {
    const p = spawn("setpriv", ["--reuid=65534", "--regid=65534", "--clear-groups", process.execPath, "-e", skript, url], { cwd: "/", stdio: ["ignore", "pipe", "pipe"] });
    let ut = "";
    let feil = "";
    p.stdout.on("data", (d) => (ut += d));
    p.stderr.on("data", (d) => (feil += d));
    p.on("error", reject);
    p.on("close", () => {
      try {
        const svar = JSON.parse(ut);
        assert.equal(svar.uid, 65534, ut);
        resolve(svar);
      } catch (e) {
        reject(new Error(`${String(e)}: ${ut} ${feil}`));
      }
    });
  });
}

test("Linux som root: en annen bruker får 403, og koden kan brukes av eieren etterpå", { skip: !SOM_ROOT }, async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const logg: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void logg.push(a.map(String).join(" "));
  try {
    const adresse = leiv.engangsadresse();
    const fremmed = await somNobody(adresse);
    assert.equal(fremmed.status, 403);
    assert.equal(fremmed.okt, null, "ingen øktnøkkel til en annen bruker");
    assert.match(fremmed.tekst, /Lenken kan bare brukes av brukeren som startet Leiv\./);
    assert.ok(logg.some((l) => /^Tilgang: avviste en lenke til arbeidsflaten fra en annen bruker på maskinen \(uid 65534/.test(l)), logg.join("\n"));

    // Nettleseren til eieren kommer rett etter: koden er ikke brukt opp.
    const eier = await innlosning(adresse);
    assert.equal(eier.status, 302, eier.tekst);
    const okt = /#okt=([A-Za-z0-9_-]+)$/.exec(eier.location ?? "")?.[1];
    assert.ok(okt);
    assert.equal((await fetch(`${leiv.url}/api/tilgang`, { headers: { "x-leiv-token": okt } })).status, 200);
    // Og den kan ikke brukes igjen, heller ikke av eieren.
    assert.equal((await innlosning(adresse)).status, 401);
  } finally {
    console.error = opprinnelig;
    await leiv.stopp();
  }
});

test("en forbindelse som ble lukket mens /proc ble lest, bruker ikke opp koden", () => {
  // Lukker klienten med RST, er raden borte når /proc leses, og sjekken godtar (fail-open). Ingen kan da lese svaret, så
  // serveren skal ikke bruke opp koden og dermed stenge ute eierens nettleser. Rekkefølgen i statisk() i server.ts:
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "server.ts"), "utf8");
  const sjekk = kilde.indexOf("await sjekkKlientbruker(req.socket)");
  const lukket = kilde.indexOf("if (req.socket.destroyed) return;", sjekk);
  const bruk = kilde.indexOf("t.brukEngangskode(kode)", sjekk);
  assert.ok(sjekk > 0 && lukket > sjekk && bruk > lukket, "sjekken av forbindelsen kommer før koden brukes opp");
});
