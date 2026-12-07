/**
 * Engangskoden og vinduet går bare til Leiv selv: appen åpner Leiv på 127.0.0.1, der serveren lytter, og aldri på
 * «localhost», som også kan bety ::1. Serveren holder i tillegg den samme porten på ::1 når maskinen har IPv6, så ikke et
 * annet program kan lytte der. Er porten tatt på ::1, regnes den som opptatt. Ekte server, ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-loopback-")));
// Før importene: mappen ryddes også når en import feiler.
after(() => fs.rmSync(rot, { recursive: true, force: true }));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui, { recursive: true });
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const regler = await import("../app/regler.ts");
const { holdIpv6 } = await import("../src/lokal-lytting.ts");
const { startServer } = await import("../src/server.ts");

const REPO = path.resolve(import.meta.dirname, "..");
const uten = (kilde: string) => kilde.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

/** Lytter en vanlig TCP-server på `vert`:`port`? Gir serveren, eller null når adressen ikke finnes på maskinen. */
function lytt(vert: string, port: number): Promise<net.Server | null> {
  return new Promise((resolve) => {
    const s = net.createServer((sok) => sok.destroy());
    s.once("error", () => resolve(null));
    s.listen(port, vert, () => resolve(s));
  });
}
const lukk = (s: { close: (f: () => void) => unknown } | null) => new Promise<void>((r) => (s ? s.close(() => r()) : r()));

/** Har maskinen ::1? (Ikke i alle containere.) */
const harIpv6 = await (async () => {
  const s = await lytt("::1", 0);
  await lukk(s);
  return s !== null;
})();
/** En annen adresse på maskinen som kan spille ::1 i testen av holdIpv6 (Linux og Windows har hele 127.0.0.0/8). */
const reservevert = await (async () => {
  const s = await lytt("127.0.0.2", 0);
  await lukk(s);
  return s ? "127.0.0.2" : null;
})();

function hent(vert: string, port: number, sti = "/api/tilgang"): Promise<number> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: vert, port, path: sti, headers: { host: vert.includes(":") ? `[${vert}]:${port}` : `${vert}:${port}` } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    r.on("error", reject);
    r.end();
  });
}

test("appen åpner Leiv på 127.0.0.1, og en side fra localhost eller [::1] regnes ikke som Leiv", () => {
  const adresse = regler.leivAdresse(4790);
  assert.equal(adresse, "http://127.0.0.1:4790");
  assert.equal(regler.fraLeiv("http://127.0.0.1:4790/?kode=abc", adresse), true);
  for (const annen of ["http://localhost:4790/", "http://[::1]:4790/", "http://127.0.0.2:4790/"]) {
    assert.equal(regler.fraLeiv(annen, adresse), false, annen);
    // En slik side får verken mikrofonen eller broen.
    assert.equal(regler.tillattTillatelse("media", regler.fraLeiv(annen, adresse), ["audio"]), false, annen);
    assert.equal(regler.ipcAvsenderGodkjent({ url: annen, parent: null }, adresse), false, annen);
  }
});

test("hovedprosessen bruker leivAdresse for vinduet, og «localhost» står ikke i koden", () => {
  const main = fs.readFileSync(path.join(REPO, "app", "main.ts"), "utf8");
  assert.match(main, /case "klar":[\s\S]{0,120}adresse = leivAdresse\(m\.port\);/);
  assert.doesNotMatch(uten(main), /localhost/i, "verken som adresse eller vertsnavn");
  // Røyktesten kjenner igjen hovedvinduet på 127.0.0.1, aldri på localhost eller [::1]. (Visningstjeneren for figurer har
  // sitt eget vertsnavn, vis.localhost, og en annen port. Den er ikke hovedvinduet.)
  const royk = fs.readFileSync(path.join(REPO, "app", "royktest.mjs"), "utf8");
  assert.match(royk, /const erHoved = \(s\) => s\.url\(\)\.startsWith\(`http:\/\/127\.0\.0\.1:`\);/);
  assert.doesNotMatch(uten(royk), /\/\/localhost\b|\[::1\]/);
});

test("holdIpv6: bare «ingen IPv6» (EADDRNOTAVAIL, EAFNOSUPPORT) lar Leiv fortsette uten ::1, alt annet stopper porten", async () => {
  const hoved = http.createServer();
  const ekte = http.Server.prototype.listen;
  // Feilen ::1 gir, uten å trenge en maskin med akkurat den feilen.
  const med = async (kode: string) => {
    http.Server.prototype.listen = function (this: http.Server) {
      process.nextTick(() => this.emit("error", Object.assign(new Error(`listen ${kode} ::1:4790`), { code: kode })));
      return this;
    } as typeof ekte;
    try {
      return await holdIpv6(hoved, 4790).then(
        (s) => ({ s, kode: undefined as string | undefined }),
        (e: NodeJS.ErrnoException) => ({ s: undefined, kode: e.code }),
      );
    } finally {
      http.Server.prototype.listen = ekte;
    }
  };
  for (const kode of ["EADDRNOTAVAIL", "EAFNOSUPPORT"]) assert.deepEqual(await med(kode), { s: null, kode: undefined }, kode);
  // Windows: holder en annen konto porten på ::1 med enerett, gir det EACCES (WSAEACCES). Porten er da ikke Leivs, og
  // oppstarten prøver neste port.
  for (const kode of ["EADDRINUSE", "EACCES"]) assert.equal((await med(kode)).kode, "EADDRINUSE", kode);
  // En ukjent feil: Leiv fortsetter ikke uten ::1, og feilen kommer fram.
  assert.equal((await med("EINVAL")).kode, "EINVAL");
});

test("holdIpv6: tar porten på den andre adressen, avviser med EADDRINUSE når den er tatt, og gir null uten adressen", { skip: !reservevert && "maskinen har ikke 127.0.0.2" }, async () => {
  const vert = reservevert!;
  const port = await ledigPort();
  const hoved = http.createServer((_req, res) => res.end("hoved"));
  // Ledig: den andre serveren svarer med hovedserverens behandling.
  const ekstra = await holdIpv6(hoved, port, vert);
  assert.ok(ekstra, "lytter");
  const svar = await new Promise<string>((resolve, reject) => {
    http
      .get({ host: vert, port, path: "/" }, (res) => {
        let t = "";
        res.on("data", (d: Buffer) => (t += d));
        res.on("end", () => resolve(t));
      })
      .on("error", reject);
  });
  assert.equal(svar, "hoved");
  await lukk(ekstra);
  // Tatt av et annet program: EADDRINUSE, så oppstarten prøver neste port.
  const annen = await lytt(vert, port);
  assert.ok(annen);
  await assert.rejects(holdIpv6(hoved, port, vert), (e: NodeJS.ErrnoException) => e.code === "EADDRINUSE");
  await lukk(annen);
  // En adresse maskinen ikke har (TEST-NET-1): ingen kan lytte der, og Leiv fortsetter uten.
  assert.equal(await holdIpv6(hoved, port, "192.0.2.1"), null);
});

test("serveren starter på 127.0.0.1 også uten IPv6, og svarer på [::1] med de samme kontrollene når maskinen har det", async () => {
  const port = await ledigPort();
  const s = await startServer({ port, planlegger: false });
  try {
    assert.equal(s.url, `http://127.0.0.1:${port}`);
    assert.equal(await hent("127.0.0.1", port), 401);
    if (harIpv6) {
      assert.equal(await hent("::1", port), 401, "uten nøkkel også på ::1");
      assert.equal((await lytt("::1", port)) === null, true, "porten på ::1 er tatt av Leiv");
    }
  } finally {
    await s.stopp();
  }
  assert.equal(await lytt("127.0.0.1", port).then(async (l) => (await lukk(l), l !== null)), true, "127.0.0.1 er ledig etter stopp");
  if (harIpv6) assert.equal(await lytt("::1", port).then(async (l) => (await lukk(l), l !== null)), true, "::1 er ledig etter stopp");
});

test("er porten tatt på ::1, starter ikke serveren der, og 127.0.0.1 blir ledig igjen", { skip: !harIpv6 && "maskinen har ikke IPv6" }, async () => {
  const port = await ledigPort();
  const annen = await lytt("::1", port);
  assert.ok(annen);
  try {
    await assert.rejects(startServer({ port, planlegger: false }), (e: NodeJS.ErrnoException) => e.code === "EADDRINUSE");
    const v4 = await lytt("127.0.0.1", port);
    assert.ok(v4, "Leiv slapp 127.0.0.1");
    await lukk(v4);
    assert.equal(fs.existsSync(path.join(hjem, "tmp", `nokkel-${port}`)), false, "ingen nøkkelfil for porten");
  } finally {
    await lukk(annen);
  }
});
