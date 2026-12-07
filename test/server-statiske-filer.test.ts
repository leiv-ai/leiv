/**
 * Statiske filer fra serveren (skript, stiler, bilder og lyd fra bygget):
 * - Alle har `x-content-type-options: nosniff`, så nettleseren aldri gjetter en annen type enn den Leiv sender.
 * - SVG får i tillegg en CSP uten skript (og `sandbox`), for en SVG som åpnes som egen side, kjører ellers skript på
 *   Leivs opprinnelse. I <img>, slik grensesnittet bruker SVG-filene, gjelder ikke hodet.
 * - Navn som Windows gjør om til en annen fil («snutt.html::$DATA», «snutt.html.»), gir ikke fila. Her lages filene med
 *   slike navn, slik NTFS ville vist innholdet i snutt.html under dem.
 * Ingen nettverk utenfor maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-statiske-filer-")));
const hjem = path.join(rot, ".leiv");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(ui, "assets", "laer"), { recursive: true });
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>window.__svg=1</script><rect width="10" height="10"/></svg>`;
const RENDERSIDE = `<!doctype html><title>Leiv – film</title><div id="rot">SKALL-RENDERSIDE</div>`;
fs.writeFileSync(path.join(ui, "index.html"), `<!doctype html><title>Leiv</title><div id="rot">SKALL-ARBEIDSFLATE</div>`);
fs.writeFileSync(path.join(ui, "snutt.html"), RENDERSIDE);
fs.writeFileSync(path.join(ui, "favicon.svg"), SVG);
fs.writeFileSync(path.join(ui, "assets", "laer", "modul.svg"), SVG);
fs.writeFileSync(path.join(ui, "assets", "app.js"), "console.log('leiv')");
fs.writeFileSync(path.join(ui, "assets", "stil.css"), "body{color:red}");
fs.writeFileSync(path.join(ui, "assets", "lyd.webm"), Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
// Det NTFS ville gitt for disse adressene: innholdet i snutt.html.
const WINDOWSNAVN = ["snutt.html::$DATA", "snutt.html."];
for (const navn of WINDOWSNAVN) fs.writeFileSync(path.join(ui, navn), RENDERSIDE);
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

const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

test("statiske filer har nosniff, og SVG får en CSP uten skript; innholdet og typene er som før", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  try {
    for (const sti of ["/favicon.svg", "/assets/laer/modul.svg"]) {
      const r = await hent(`${leiv.url}${sti}`, { "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" });
      assert.equal(r.status, 200, sti);
      assert.equal(r.tekst, SVG, `${sti}: fila vises som før`);
      assert.equal(r.hoder["content-type"], "image/svg+xml", sti);
      assert.equal(r.hoder["x-content-type-options"], "nosniff", sti);
      assert.equal(r.hoder["content-security-policy"], SVG_CSP, sti);
    }
    const filer: [string, RegExp, string][] = [
      ["/assets/app.js", /^text\/javascript/, "public, max-age=31536000, immutable"],
      ["/assets/stil.css", /^text\/css/, "public, max-age=31536000, immutable"],
      ["/assets/lyd.webm", /^audio\/webm$/, "public, max-age=31536000, immutable"],
    ];
    for (const [sti, type, buffer] of filer) {
      const r = await hent(`${leiv.url}${sti}`, { "sec-fetch-site": "same-origin" });
      assert.equal(r.status, 200, sti);
      assert.match(String(r.hoder["content-type"]), type, sti);
      assert.equal(r.hoder["x-content-type-options"], "nosniff", sti);
      assert.equal(r.hoder["cache-control"], buffer, sti);
      assert.equal(r.hoder["content-security-policy"], undefined, `${sti}: bare SVG får egen CSP`);
    }
    assert.equal((await hent(`${leiv.url}/favicon.svg`)).hoder["cache-control"], "no-cache", "filer utenfor assets/ bufres ikke");
  } finally {
    await leiv.stopp();
  }
});

test("navn som Windows gjør om til en annen fil, gir arbeidsflaten og aldri innholdet i fila", async () => {
  for (const utvikling of [false, true]) {
    const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling });
    try {
      for (const navn of WINDOWSNAVN) {
        const sti = `/${navn}`;
        const r = await hent(`${leiv.url}${sti}`, { "sec-fetch-site": "none", "sec-fetch-mode": "navigate" });
        assert.equal(r.status, 200, `${sti} (utvikling: ${utvikling})`);
        assert.doesNotMatch(r.tekst, /SKALL-RENDERSIDE/, `${sti}: innholdet i snutt.html vises ikke`);
        assert.match(r.tekst, /SKALL-ARBEIDSFLATE/, sti);
        assert.equal(r.hoder["content-security-policy"], sideCsp(leiv.visport), sti);
        assert.match(String(r.hoder["content-type"]), /^text\/html/, sti);
        // Fra et annet nettsted: avvist, som andre sider.
        assert.equal((await hent(`${leiv.url}${sti}`, { "sec-fetch-site": "cross-site" })).status, 403, `${sti} cross-site`);
      }
      // Den vanlige adressen virker som før: render-siden med --utvikling, ellers arbeidsflaten.
      const vanlig = await hent(`${leiv.url}/snutt.html`, { "sec-fetch-site": "none" });
      assert.match(vanlig.tekst, utvikling ? /SKALL-RENDERSIDE/ : /SKALL-ARBEIDSFLATE/);
    } finally {
      await leiv.stopp();
    }
  }
});

test("statiske filer lastes ikke fra andre nettsteder, og alle svar har cross-origin-resource-policy: same-origin", async () => {
  for (const utvikling of [false, true]) {
    const leiv = await startServer({ port: await ledigPort(), planlegger: false, utvikling });
    try {
      const fraAnnenSide = { "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors", origin: "https://side.example" };
      for (const sti of ["/favicon.svg", "/assets/app.js", "/assets/laer/modul.svg", "/finnes-ikke.png"]) {
        for (const nettsted of ["cross-site", "same-site"]) {
          const r = await hent(`${leiv.url}${sti}`, { ...fraAnnenSide, "sec-fetch-site": nettsted });
          assert.equal(r.status, 403, `${sti} ${nettsted} (utvikling: ${utvikling})`);
          assert.doesNotMatch(r.tekst, /<svg|console\.log/, `${sti}: innholdet i fila sendes ikke`);
          assert.equal(r.hoder["cross-origin-resource-policy"], "same-origin", `${sti} ${nettsted}`);
        }
        // Fra arbeidsflaten selv og ved direkte åpning virker filene som før.
        if (sti !== "/finnes-ikke.png") {
          for (const nettsted of ["same-origin", "none", undefined]) {
            const r = await hent(`${leiv.url}${sti}`, nettsted ? { "sec-fetch-site": nettsted } : {});
            assert.equal(r.status, 200, `${sti} ${nettsted ?? "uten hode"}`);
            assert.equal(r.hoder["cross-origin-resource-policy"], "same-origin", `${sti} ${nettsted ?? "uten hode"}`);
          }
        }
      }
      // Sidene, API-et og feilsvarene har også hodet, så ingen svar fra Leiv kan lastes av en annen side.
      const svar = [
        await hent(`${leiv.url}/`, { "sec-fetch-site": "none" }),
        await hent(`${leiv.url}/`, { "sec-fetch-site": "cross-site" }),
        await hent(`${leiv.url}/api/status`, { "sec-fetch-site": "cross-site" }),
        await hent(`${leiv.url}/api/status`),
        await hent(`${leiv.url}/api/fil/ugyldig/navn.png`, { "sec-fetch-site": "cross-site" }),
      ];
      for (const r of svar) assert.equal(r.hoder["cross-origin-resource-policy"], "same-origin", `status ${r.status}`);
      const feilVert = await new Promise<http.IncomingHttpHeaders>((resolve, reject) => {
        const r = http.request(`${leiv.url}/favicon.svg`, { headers: { host: "leiv.example" } }, (res) => {
          res.resume();
          resolve(res.headers);
        });
        r.on("error", reject);
        r.end();
      });
      assert.equal(feilVert["cross-origin-resource-policy"], "same-origin", "ugyldig vert");
    } finally {
      await leiv.stopp();
    }
  }
});
