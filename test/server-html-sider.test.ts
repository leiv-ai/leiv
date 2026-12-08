/**
 * HTML-sidene fra serveren: alle får den samme CSP-en og avviser lenker fra andre nettsteder, som arbeidsflaten
 * (index.html). Render-siden for filmene (snutt.html) er et verktøy for utviklere og vises bare med --utvikling. Uten
 * --utvikling får adressen arbeidsflaten. Andre filer (skript, bilder) vises som før.
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-html-sider-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(ui, "assets"), { recursive: true });
fs.writeFileSync(path.join(ui, "index.html"), `<!doctype html><title>Leiv</title><div id="rot">SKALL-ARBEIDSFLATE</div>`);
fs.writeFileSync(path.join(ui, "snutt.html"), `<!doctype html><title>Leiv – film</title><div id="rot">SKALL-RENDERSIDE</div>`);
fs.writeFileSync(path.join(ui, "assets", "annen.HTM"), `<!doctype html><p>SKALL-ANNEN</p>`);
fs.writeFileSync(path.join(ui, "assets", "app.js"), "console.log('leiv')");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_UI = ui;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;

const { startServer, sideCsp } = await import("../src/server.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

function hent(url: string, hoder: Record<string, string> = {}) {
  return new Promise<{ status: number; hoder: http.IncomingHttpHeaders; tekst: string }>((resolve, reject) => {
    const r = http.request(url, { headers: hoder }, (res) => {
      let tekst = "";
      res.on("data", (d: Buffer) => (tekst += d.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, hoder: res.headers, tekst }));
    });
    r.on("error", reject);
    r.end();
  });
}

let visport: number | null = null;
const DIREKTE = [{ "sec-fetch-site": "none", "sec-fetch-mode": "navigate" }, { "sec-fetch-site": "same-origin" }, {}];

function sjekkHtmlHoder(h: http.IncomingHttpHeaders, hva: string) {
  // For figurene: frame-src har visningstjeneren, og frame-ancestors 'none'.
  assert.equal(h["content-security-policy"], sideCsp(visport), `${hva}: samme CSP som arbeidsflaten`);
  assert.equal(h["x-content-type-options"], "nosniff", hva);
  assert.equal(h["referrer-policy"], "no-referrer", hva);
  assert.equal(h["cache-control"], "no-store", hva);
  assert.match(String(h["content-type"]), /^text\/html/, hva);
}

test("uten --utvikling vises ikke render-siden: adressen gir arbeidsflaten med CSP", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  visport = leiv.visport;
  try {
    for (const hoder of DIREKTE) {
      for (const sti of ["/snutt.html", "/snutt.html?url=https://example.invalid/film.json", "/assets/annen.HTM"]) {
        const r = await hent(`${leiv.url}${sti}`, hoder);
        assert.equal(r.status, 200, sti);
        assert.doesNotMatch(r.tekst, /SKALL-RENDERSIDE|SKALL-ANNEN/, `${sti}: siden vises ikke uten --utvikling`);
        assert.match(r.tekst, /SKALL-ARBEIDSFLATE/);
        sjekkHtmlHoder(r.hoder, sti);
      }
    }
    for (const sted of ["cross-site", "same-site"]) {
      const r = await hent(`${leiv.url}/snutt.html`, { "sec-fetch-site": sted });
      assert.equal(r.status, 403, sted);
      assert.doesNotMatch(r.tekst, /SKALL-RENDERSIDE|SKALL-ARBEIDSFLATE/);
    }
    // Skript og andre filer vises som før.
    const js = await hent(`${leiv.url}/assets/app.js`);
    assert.equal(js.status, 200);
    assert.match(String(js.hoder["content-type"]), /javascript/);
  } finally {
    await leiv.stopp();
  }
});

test("med --utvikling vises render-siden med samme CSP og kontroll av Sec-Fetch-Site som arbeidsflaten", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling: true });
  visport = leiv.visport;
  try {
    for (const hoder of DIREKTE) {
      const r = await hent(`${leiv.url}/snutt.html?modus=render`, hoder);
      assert.equal(r.status, 200, JSON.stringify(hoder));
      assert.match(r.tekst, /SKALL-RENDERSIDE/);
      sjekkHtmlHoder(r.hoder, "snutt.html");
      // Alle HTML-filer, også med store bokstaver i endelsen.
      const annen = await hent(`${leiv.url}/assets/annen.HTM`, hoder);
      assert.equal(annen.status, 200);
      assert.match(annen.tekst, /SKALL-ANNEN/);
      sjekkHtmlHoder(annen.hoder, "annen.HTM");
      // Arbeidsflaten har de samme hodene.
      sjekkHtmlHoder((await hent(`${leiv.url}/`, hoder)).hoder, "index.html");
    }
    // En lenke eller videresending fra et annet nettsted (eller en annen port på samme vert) får ikke siden.
    for (const sted of ["cross-site", "same-site"]) {
      for (const sti of ["/snutt.html", "/snutt.html?url=https://example.invalid/film.json", "/assets/annen.HTM"]) {
        const r = await hent(`${leiv.url}${sti}`, { "sec-fetch-site": sted });
        assert.equal(r.status, 403, `${sti} ${sted}`);
        assert.doesNotMatch(r.tekst, /SKALL-RENDERSIDE|SKALL-ANNEN/);
      }
    }
  } finally {
    await leiv.stopp();
  }
});
