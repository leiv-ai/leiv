/**
 * Ett ledd i adressen er ett ledd i ruten: en kodet skråstrek (%2F, %5C) i et ledd avvises med 400. Ellers ble
 * «/api/intern%2Fgodkjenning» ruten «POST /intern/godkjenning», mens kravet om hovednøkkelen bare så leddet «intern/…».
 * Vanlige ruter og filadressene (/api/fil/<signatur>/<navn>) virker som før.
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-adresseledd-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(ui, { recursive: true });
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

/** Rå HTTP med stien nøyaktig slik den står, så %2F og %5C kommer fram til serveren. */
function raa(port: number, sti: string, valg: { metode?: string; hoder?: Record<string, string>; kropp?: string } = {}) {
  return new Promise<{ status: number; tekst: string }>((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: sti, method: valg.metode ?? "GET", headers: valg.hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, tekst }));
    });
    r.on("error", reject);
    r.end(valg.kropp);
  });
}

/** En øktnøkkel slik arbeidsflaten får den: engangskoden løses inn, og nøkkelen står i fragmentet i videresendingen. */
async function oktnokkel(port: number, engangsadresse: string): Promise<string> {
  const kode = new URL(engangsadresse).searchParams.get("kode")!;
  const r = await new Promise<http.IncomingMessage>((resolve, reject) =>
    http.get({ host: "127.0.0.1", port, path: `/?kode=${encodeURIComponent(kode)}`, headers: { "sec-fetch-site": "none" } }, resolve).on("error", reject),
  );
  r.resume();
  const m = /#okt=([A-Za-z0-9_-]+)$/.exec(String(r.headers.location));
  assert.ok(m, `fragmentet mangler: ${r.headers.location}`);
  return m[1];
}

test("en øktnøkkel når ikke interne ruter gjennom en kodet skråstrek, og vanlige ruter virker som før", async () => {
  const port = await ledigPort();
  const leiv = await startServer({ port, planlegger: false });
  try {
    const okt = await oktnokkel(port, leiv.engangsadresse());
    const json = { "content-type": "application/json", origin: leiv.url, "sec-fetch-site": "same-origin" };
    const kropp = JSON.stringify({ okt: "finnes-ikke", navn: "Bash", input: { command: "ls" } });

    for (const sti of [
      "/api/intern%2Fgodkjenning",
      "/api/intern%2fgodkjenning",
      "/api/intern%5Cgodkjenning",
      "/api/intern%5cgodkjenning",
      "/api/intern%2Fforhandsvisning",
    ]) {
      const r = await raa(port, sti, { metode: "POST", hoder: { ...json, "x-leiv-token": okt }, kropp });
      assert.equal(r.status, 400, `${sti}: ${r.tekst}`);
      assert.deepEqual(JSON.parse(r.tekst), { feil: "Ugyldig adresse." });
    }
    // Også med hovednøkkelen og i andre ruter: ett ledd er ett ledd.
    assert.equal((await raa(port, "/api/intern%2Fgodkjenning", { metode: "POST", hoder: { ...json, "x-leiv-token": leiv.token }, kropp })).status, 400);
    assert.equal((await raa(port, "/api/okter%2Fx", { hoder: { "x-leiv-token": okt } })).status, 400);
    assert.equal((await raa(port, "/api/ferdigheter/..%5C..%5Cnokler", { hoder: { "x-leiv-token": okt } })).status, 400);

    // Som før: interne ruter krever hovednøkkelen, og vanlige ruter virker med øktnøkkelen.
    assert.equal((await raa(port, "/api/intern/godkjenning", { metode: "POST", hoder: { ...json, "x-leiv-token": okt }, kropp })).status, 401);
    const medHoved = await raa(port, "/api/intern/godkjenning", { metode: "POST", hoder: { ...json, "x-leiv-token": leiv.token }, kropp });
    assert.equal(medHoved.status, 200, medHoved.tekst);
    assert.equal((await raa(port, "/api/okter", { hoder: { "x-leiv-token": okt } })).status, 200);
    assert.equal((await raa(port, "/api/kurs/snutter/finnes-ikke", { hoder: { "x-leiv-token": okt } })).status, 404);

    // Filadressene: navnet til slutt er bare et filnavn, og et kodet tegn der gir ikke 400. (Signaturen er ugyldig: 403.)
    const fil = await raa(port, "/api/fil/ugyldig/rapport%5C2024.pdf");
    assert.equal(fil.status, 403, fil.tekst);
  } finally {
    await leiv.stopp();
  }
});
