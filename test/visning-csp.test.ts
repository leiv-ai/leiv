/**
 * Sidens CSP med visningstjeneren: `sideCsp(visport)` endrer bare frame-src, med
 * eksakte loopback-adresser, og legger til frame-ancestors 'none'. script-src er fortsatt bare 'self'.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { SIDE_CSP, sideCsp } = await import("../src/server.ts");

const deler = (csp: string) => new Map(csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.split(" ")[0]!, d] as const));

test("sideCsp endrer bare frame-src og legger til frame-ancestors 'none'", () => {
  const csp = sideCsp(51234);
  const ny = deler(csp);
  const gammel = deler(SIDE_CSP);
  for (const [navn, verdi] of gammel) {
    if (navn === "frame-src") continue;
    assert.equal(ny.get(navn), verdi, navn);
  }
  assert.equal(ny.get("frame-src"), "frame-src 'self' http://vis.localhost:51234 http://localhost:51234 http://127.0.0.1:51234");
  assert.equal(ny.get("frame-ancestors"), "frame-ancestors 'none'");
  assert.equal(ny.size, gammel.size + 1);
  assert.equal(ny.get("script-src"), "script-src 'self'");
  assert.doesNotMatch(csp, /unsafe-eval|wasm-unsafe-eval/);
  assert.doesNotMatch(ny.get("script-src")!, /unsafe-inline/);
  for (const d of ny.values()) assert.doesNotMatch(d, /(^|\s)(\*|https?:|https?:\/\/\*|[^\s]+:\*)(\s|$)/, d);
});

test("uten visningstjener: SIDE_CSP med frame-ancestors 'none', og ugyldige porter gir det samme", () => {
  assert.equal(sideCsp(null), `${SIDE_CSP}; frame-ancestors 'none'`);
  for (const p of [0, -1, 65536, 1.5, Number.NaN]) assert.equal(sideCsp(p), `${SIDE_CSP}; frame-ancestors 'none'`, String(p));
});
