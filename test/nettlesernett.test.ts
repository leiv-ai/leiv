import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { SKJULT_STYRING, startNettlesernett, velgNettleseradresse } from "../src/koblinger/nettlesernett.ts";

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

test("nettleseren skjuler ikke for nettstedene at den styres av et program", async () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-nettlesernett-"));
  const nett = await startNettlesernett(rot, []);
  try {
    assert.equal(SKJULT_STYRING, "--disable-blink-features=AutomationControlled");
    const config = JSON.parse(fs.readFileSync(nett.argumenter[1]!, "utf8"));
    const { launchOptions } = config.browser;
    // Playwright MCP legger flagget til av seg selv. Leiv ber Playwright ta det bort, og bare det.
    assert.deepEqual(launchOptions.ignoreDefaultArgs, [SKJULT_STYRING]);
    // Med en egen --disable-blink-features ville Playwright latt være å legge til flagget, men da sto det likevel et
    // ukjent flagg i Chrome. Leiv setter ingen.
    assert.ok(launchOptions.args.every((a: string) => !a.startsWith("--disable-blink-features")));
    // Valgene som verner maskinen, er uendret: ingen sandkasse slås av, og ingen standardflagg tas bort i sin helhet.
    assert.equal(launchOptions.chromiumSandbox, undefined);
    assert.ok(launchOptions.args.every((a: string) => a !== "--no-sandbox"));
    assert.equal(launchOptions.userDataDir, undefined);
  } finally {
    nett.lukk();
    fs.rmSync(rot, { recursive: true, force: true });
  }
});
