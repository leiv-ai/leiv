/**
 * Utviklingsmodus (--utvikling) krever en nøkkel som ellers, og en kropp må sendes som JSON. Ellers kunne andre lokale
 * sider (en annen utviklingsserver, Jupyter) styre agenten med enkle POST-forespørsler. Grensesnittet på Vite får en
 * øktnøkkel fra lenken «leiv start --utvikling» skriver ut, og virker gjennom Vite som før.
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const REPO = path.resolve(import.meta.dirname, "..");
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-utviklingsmodus-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui, { recursive: true });
fs.mkdirSync(arbeid, { recursive: true });
fs.writeFileSync(path.join(ui, "index.html"), `<!doctype html><title>Leiv</title><div id="rot"></div>`);
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const { startServer } = await import("../src/server.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

function raa(url: string, valg: { metode?: string; hoder?: Record<string, string>; kropp?: string } = {}) {
  return new Promise<{ status: number; tekst: string }>((resolve, reject) => {
    const r = http.request(url, { method: valg.metode ?? "GET", headers: valg.hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, tekst }));
    });
    r.on("error", reject);
    r.end(valg.kropp);
  });
}

/** En øktnøkkel slik arbeidsflaten får den: engangskoden løses inn, og nøkkelen står i fragmentet i videresendingen. */
async function oktnokkel(engangsadresse: string): Promise<string> {
  const r = await new Promise<http.IncomingMessage>((resolve, reject) =>
    http.get(engangsadresse, { headers: { "sec-fetch-site": "none" } }, resolve).on("error", reject),
  );
  r.resume();
  const m = /#okt=([A-Za-z0-9_-]+)$/.exec(String(r.headers.location));
  assert.ok(m, `fragmentet mangler: ${r.headers.location}`);
  return m[1];
}

const OKT = JSON.stringify({ tittel: "Fra en annen side", arbeidsmappe: arbeid });

test("utviklingsmodus krever nøkkel: andre lokale sider får verken lese eller sende", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling: true });
  try {
    const uten = await raa(`${leiv.url}/api/tilgang`);
    assert.equal(uten.status, 401);
    assert.match(JSON.parse(uten.tekst).feil, /^Mangler tilgang\. Åpne grensesnittet med lenken som «npm run utvikling» skrev i terminalen\.$/);
    for (const sti of ["/api/okter", "/api/konfig", "/api/status", "/api/agenter"]) {
      assert.equal((await raa(`${leiv.url}${sti}`)).status, 401, sti);
    }
    // En enkel POST fra en side på en annen port (det nettleseren sender uten å spørre først).
    for (const opprinnelse of ["http://localhost:3000", "http://127.0.0.1:8888"]) {
      for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
        const r = await raa(`${leiv.url}/api/okter`, { metode: "POST", hoder: { origin: opprinnelse, "sec-fetch-site": "same-site", "content-type": type }, kropp: OKT });
        assert.equal(r.status, 401, `${opprinnelse} ${type}`);
      }
      const konfig = await raa(`${leiv.url}/api/konfig`, { metode: "POST", hoder: { origin: opprinnelse, "content-type": "text/plain" }, kropp: JSON.stringify({ tilgang: "full" }) });
      assert.equal(konfig.status, 401, "tilgangen kan ikke settes til full");
    }
    const liste = await raa(`${leiv.url}/api/okter`, { hoder: { "x-leiv-token": leiv.token } });
    assert.deepEqual(JSON.parse(liste.tekst).okter, [], "ingen økt ble laget");
  } finally {
    await leiv.stopp();
  }
});

test("utviklingsmodus: en kropp må være JSON, også med nøkkel; grensesnittet på Vite virker som før", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling: true });
  try {
    const okt = await oktnokkel(leiv.engangsadresse());
    const vite = { "x-leiv-token": okt, origin: "http://127.0.0.1:5173", "sec-fetch-site": "same-origin" };
    for (const type of ["text/plain;charset=UTF-8", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonx"]) {
      const r = await raa(`${leiv.url}/api/okter`, { metode: "POST", hoder: { ...vite, "content-type": type }, kropp: OKT });
      assert.equal(r.status, 415, `${type}: ${r.tekst}`);
      assert.match(JSON.parse(r.tekst).feil, /JSON/);
    }
    const utenType = await raa(`${leiv.url}/api/okter`, { metode: "POST", hoder: vite, kropp: OKT });
    assert.equal(utenType.status, 415, "en kropp uten content-type");
    assert.deepEqual(JSON.parse((await raa(`${leiv.url}/api/okter`, { hoder: vite })).tekst).okter, [], "ingen økt ble laget");

    // Slik grensesnittet sender (gjennom Vite): JSON med øktnøkkelen.
    for (const type of ["application/json", "application/json; charset=utf-8"]) {
      const r = await raa(`${leiv.url}/api/okter`, { metode: "POST", hoder: { ...vite, "content-type": type }, kropp: OKT });
      assert.equal(r.status, 200, `${type}: ${r.tekst}`);
    }
    // Uten kropp (for eksempel «leiv» som ber om en engangskode, eller DELETE) trengs ingen content-type.
    assert.equal((await raa(`${leiv.url}/api/engangskode`, { metode: "POST", hoder: { "x-leiv-token": leiv.token } })).status, 200);
    // Vedlegg er rå filer, med nøkkelen i hodet.
    const vedlegg = await raa(`${leiv.url}/api/vedlegg?mappe=${encodeURIComponent(arbeid)}&navn=notat.txt`, {
      metode: "POST",
      hoder: { ...vite, "content-type": "text/plain" },
      kropp: "Et notat.",
    });
    assert.equal(vedlegg.status, 200, vedlegg.tekst);
  } finally {
    await leiv.stopp();
  }
});

test("uten --utvikling er ingenting endret: nøkkelen i hodet er nok, uansett content-type", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    const r = await raa(`${leiv.url}/api/okter`, { metode: "POST", hoder: { "x-leiv-token": leiv.token, "content-type": "text/plain" }, kropp: OKT });
    assert.equal(r.status, 200, r.tekst);
  } finally {
    await leiv.stopp();
  }
});

test("øktnøkkelen til lenken («leiv start --utvikling») gjelder, og er ikke hovednøkkelen", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling: true });
  try {
    const nokkel = leiv.lagOktnokkel();
    assert.notEqual(nokkel, leiv.token);
    assert.equal((await raa(`${leiv.url}/api/tilgang`, { hoder: { "x-leiv-token": nokkel } })).status, 200, "nøkkelen i lenken gjelder");
    assert.equal((await raa(`${leiv.url}/api/tilgang`)).status, 401, "uten nøkkel: 401");
    assert.equal((await raa(`${leiv.url}/api/intern/godkjenning`, { metode: "POST", hoder: { "x-leiv-token": nokkel, "content-type": "application/json" }, kropp: "{}" })).status, 401, "øktnøkkelen er ikke hovednøkkelen");
  } finally {
    await leiv.stopp();
  }
});

test("lenken går dit Vite er satt opp: Vite på 5173 sender /api videre til Leiv på standardporten", async () => {
  const { STANDARD_PORT } = await import("../src/server.ts");
  const oppsett = (await import("../ui/vite.config.ts")).default as { server?: { host?: string; port?: number; proxy?: Record<string, unknown> } };
  assert.equal(oppsett.server?.host, "127.0.0.1");
  assert.equal(oppsett.server?.port ?? 5173, 5173, "lenken har port 5173");
  assert.equal(oppsett.server?.proxy?.["/api"], `http://127.0.0.1:${STANDARD_PORT}`);
});

test("«leiv start --utvikling --port X» skriver ikke ut en lenke Vite ikke kan bruke, men sier hvorfor", async () => {
  const port = await ledigPort();
  const barn = spawn(process.execPath, ["--import", "tsx", path.join(REPO, "src", "cli.ts"), "start", "--utvikling", "--port", String(port)], {
    cwd: REPO,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let ut = "";
  let feil = "";
  barn.stdout.on("data", (d: Buffer) => (ut += d.toString("utf8")));
  barn.stderr.on("data", (d: Buffer) => (feil += d.toString("utf8")));
  // eslint-disable-next-line no-control-regex
  const ren = () => ut.replace(/\x1b\[[0-9;]*m/g, "");
  try {
    await new Promise<void>((resolve, reject) => {
      const tid = setTimeout(() => reject(new Error(`Fikk verken lenke eller forklaring. Ut: ${ut}\nFeil: ${feil}`)), 60_000);
      const sjekk = () => {
        if (/#okt=|bruker bare Leiv på port/.test(ren())) {
          clearTimeout(tid);
          resolve();
        }
      };
      barn.stdout.on("data", sjekk);
      barn.on("exit", (kode) => reject(new Error(`Leiv stoppet (${kode}). Ut: ${ut}\nFeil: ${feil}`)));
    });
    assert.doesNotMatch(ren(), /#okt=/, "ingen lenke med nøkkel til en server Vite ikke snakker med");
    assert.match(ren(), /Grensesnittet på Vite \(npm run utvikling:ui\) bruker bare Leiv på port 4790\. Start uten --port for å få lenken til det\./);
    // Serveren kjører og krever nøkkel som før.
    assert.equal((await raa(`http://127.0.0.1:${port}/api/tilgang`)).status, 401, "uten nøkkel: 401");
  } finally {
    barn.kill("SIGTERM");
    await new Promise<void>((resolve) => (barn.exitCode !== null ? resolve() : barn.once("exit", () => resolve())));
  }
});
