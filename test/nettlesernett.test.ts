import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { startNettlesernett, velgNettleseradresse } from "../src/koblinger/nettlesernett.ts";

test("nettleseren velger en kontrollert offentlig adresse per forbindelse", async () => {
  const adresse = "93.184.216.34";
  let oppslag = 0;
  const valgt = await velgNettleseradresse("bilder.example.org", ["example.org"], async () => { oppslag++; return [adresse]; });
  assert.equal(valgt, adresse);
  assert.equal(oppslag, 1);
  for (const svar of [[], ["127.0.0.1"], [adresse, "10.0.0.4"], ["fe80::10"], ["2002::1"]]) {
    await assert.rejects(velgNettleseradresse("bilder.example.org", undefined, async () => svar));
  }
  await assert.rejects(velgNettleseradresse("bilder.example.org", [], async () => [adresse]));
});

test("bare nettleseren med rett oppsett kan bruke den lokale tilkoblingen", async () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettlesernett-"));
  const nett = await startNettlesernett(rot, []);
  try {
    const config = JSON.parse(fs.readFileSync(nett.argumenter[1]!, "utf8"));
    const proxy = config.browser.launchOptions.proxy;
    assert.equal(proxy.bypass, "<-loopback>");
    assert.deepEqual(config.browser.contextOptions.proxy, proxy);
    assert.ok(config.browser.launchOptions.args.includes("--disable-quic"));
    assert.ok(config.browser.launchOptions.args.includes("--disable-http2"));
    const status = (medTilgang: boolean) => new Promise<number | undefined>((ok, feil) => {
      const headers = medTilgang ? { "Proxy-Authorization": "Basic " + Buffer.from(`${proxy.username}:${proxy.password}`).toString("base64") } : {};
      const kall = http.get(proxy.server, { path: "http://bilder.example.org/", headers }, (svar) => { svar.resume(); ok(svar.statusCode); });
      kall.on("error", feil);
    });
    assert.equal(await status(false), 407);
    assert.equal(await status(true), 403);
  } finally {
    nett.lukk();
    assert.deepEqual(fs.readdirSync(rot), []);
    fs.rmSync(rot, { recursive: true, force: true });
  }
});
