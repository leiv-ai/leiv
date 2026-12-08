/**
 * Python for Leiv på serveren (src/server.ts): status i GET /status, bryteren i POST /konfig, Start i veiviseren, og
 * rutene for Installer, Avbryt og Fjern. Testene kjører på Linux eller Windows, der Leiv ikke tilbyr Python, og laster
 * aldri ned noe. Selve installasjonen med falske nedlastinger står i test/python-installasjon.test.ts.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-python-server-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_INGEN_SKALLMILJO = "1";
// Ingen ekte Ollama: GET /status spør etter den.
process.env.OLLAMA_HOST = "127.0.0.1:9";
fs.mkdirSync(process.env.LEIV_HJEM, { mode: 0o700 });

const { lesKonfig, oppdaterKonfig } = await import("../src/konfig.ts");
const { PYTHONFEIL, pythonId, pythonMappe, pythonTilbys } = await import("../src/python/installasjon.ts");
const { startServer } = await import("../src/server.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

type Leiv = Awaited<ReturnType<typeof startServer>>;
const kall = async (leiv: Leiv, metode: string, sti: string, kropp?: unknown) => {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: kropp === undefined ? undefined : JSON.stringify(kropp),
  });
  return { status: r.status, data: (await r.json()) as Record<string, unknown> };
};

/** En installert Python slik lesAktivPython leser den: aktiv.json og bin/python3 (bare en tom fil). */
function lagInstallert(id = pythonId()): void {
  const mappe = path.join(pythonMappe(), id);
  fs.mkdirSync(path.join(mappe, "bin"), { recursive: true });
  fs.writeFileSync(path.join(mappe, process.platform === "win32" ? "python.exe" : "bin/python3"), "");
  fs.writeFileSync(
    path.join(pythonMappe(), "aktiv.json"),
    JSON.stringify({ id, versjon: "3.13.18", plattform: "darwin-arm64", installert: "2026-12-08T10:00:00.000Z", pakker: { numpy: "2.3.5" } }),
  );
}

test("utenfor Mac: status, bryteren, Start, Installer, Avbryt og Fjern", { skip: process.platform === "darwin" ? "Testen gjelder plattformer uten Python for Leiv" : false }, async () => {
  assert.equal(pythonTilbys(), false);
  oppdaterKonfig((k) => void (k.oppsettFullfort = false));
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, leivsPython: true });
  try {
    const s = (await kall(leiv, "GET", "/status")).data.python as Record<string, unknown>;
    assert.equal(s.tilgjengelig, false);
    assert.equal(s.tilstand, "ikke-aktuelt");
    assert.equal(s.installert, null);
    assert.equal(s.installerer, null);
    assert.equal(s.feil, null);
    assert.equal(typeof s.nedlastingMB, "number");
    assert.equal(s.diskMB, 300);

    // Bryteren: bare «ja» og «nei» lagres.
    assert.equal((await kall(leiv, "POST", "/konfig", { leivsPython: "nei" })).data.leivsPython, "nei");
    assert.equal((await kall(leiv, "POST", "/konfig", { leivsPython: "kanskje" })).data.leivsPython, "nei");
    assert.equal((await kall(leiv, "POST", "/konfig", { leivsPython: "ja" })).data.leivsPython, "ja");
    oppdaterKonfig((k) => void delete k.leivsPython);

    // Start i veiviseren setter ikke «ja» der Leiv ikke tilbyr Python.
    await kall(leiv, "POST", "/konfig", { oppsettFullfort: true });
    assert.equal(lesKonfig().leivsPython, undefined);

    const inst = await kall(leiv, "POST", "/python/installer", {});
    assert.equal(inst.status, 400);
    assert.deepEqual(inst.data, { feil: PYTHONFEIL.plattform, kode: "plattform" });
    assert.equal(lesKonfig().leivsPython, undefined);

    // Ingenting å avbryte.
    assert.deepEqual((await kall(leiv, "POST", "/python/avbryt", {})).data, { avbrutt: false });
    // Avbryt-ruten fjerner «ja» når den avbryter (avbrytPythonForBrukeren, se test/python-installasjon.test.ts).
    const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "server.ts"), "utf8");
    assert.match(kilde, /r === "POST \/python\/avbryt"\) return json\(res, 200, \{ avbrutt: avbrytPythonForBrukeren\(\) \}\)/);
    assert.match(kilde, /if \(skalInstallereVedOppstart\(lesKonfig\(\)\.leivsPython\)\) startPythonIBakgrunnen\(\);/);
  } finally {
    await leiv.stopp();
  }
});

test("en eldre versjon gir Oppdater i Innstillinger", async () => {
  lagInstallert("3.13.17-20261101-1");
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const s = (await kall(leiv, "GET", "/status")).data.python as Record<string, unknown>;
    assert.deepEqual(s.installert, { versjon: "3.13.18", pakker: { numpy: "2.3.5" } });
    assert.equal(s.oppdatering, true);
  } finally {
    await leiv.stopp();
    fs.rmSync(pythonMappe(), { recursive: true, force: true });
  }
});

test("Fjern sletter Python og husker valget", async () => {
  lagInstallert();
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, leivsPython: true });
  try {
    const s = (await kall(leiv, "GET", "/status")).data.python as Record<string, unknown>;
    assert.deepEqual(s.installert, { versjon: "3.13.18", pakker: { numpy: "2.3.5" } });
    assert.equal(s.oppdatering, false);
    assert.equal(s.tilstand, process.platform === "darwin" ? "leiv" : "ikke-aktuelt");

    const fjern = await kall(leiv, "DELETE", "/python");
    assert.equal(fjern.status, 200);
    assert.equal(fjern.data.installert, null);
    assert.equal(fs.existsSync(path.join(pythonMappe(), "aktiv.json")), false);
    assert.deepEqual(fs.readdirSync(pythonMappe()).filter((n) => n !== ".las"), []);
    assert.equal(lesKonfig().leivsPython, "nei");
  } finally {
    await leiv.stopp();
  }
});

test("ved oppstart: eksisterende brukere uten valg får ingen installasjon", async () => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    delete k.leivsPython;
  });
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, leivsPython: true });
  try {
    const s = (await kall(leiv, "GET", "/status")).data.python as Record<string, unknown>;
    assert.equal(s.installerer, null);
    assert.equal(lesKonfig().leivsPython, undefined);
  } finally {
    await leiv.stopp();
  }
});
