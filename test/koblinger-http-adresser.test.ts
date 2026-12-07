/**
 * Hemmelige iCal-lenker og adresser til MCP-servere (med hemmelige hoder) går aldri ukryptert (http://) over nettet.
 * http:// godtas bare til en tjeneste på denne maskinen. Det gjelder nye koblinger, lagrede koblinger og selve hentingen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-http-adresser-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { finnKatalog, OppsettFeil } = await import("../src/koblinger/katalog.ts");
const { hentKalender } = await import("../src/koblinger/kalender.ts");
const { McpTilkoblinger } = await import("../src/koblinger/mcp-klient.ts");

test("iCal-lenker må være https eller webcal (http bare på denne maskinen)", () => {
  const kal = finnKatalog("kalender-ical")!;
  assert.throws(() => kal.lagOppsett({ lenke: "http://kalender.eksempel.no/hemmelig/basic.ics" }), (e: unknown) => e instanceof OppsettFeil && /https:\/\//.test(e.message));
  for (const lenke of ["https://kalender.eksempel.no/hemmelig/basic.ics", "webcal://p01-caldav.icloud.com/published/2/abc", "http://127.0.0.1:8080/basic.ics"]) {
    assert.doesNotThrow(() => kal.lagOppsett({ lenke }), lenke);
  }
});

test("en lagret iCal-lenke med http hentes ikke", async () => {
  await assert.rejects(hentKalender("http://kalender.eksempel.no/hemmelig/basic.ics", "Jobb"), /https:\/\/ eller webcal:\/\//);
});

test("en egen MCP-server på nettet må ha https, og en lagret kobling med http kobles ikke til", async () => {
  const egen = finnKatalog("egen-mcp")!;
  assert.throws(() => egen.lagOppsett({ transport: "http", url: "http://mcp.eksempel.no/mcp", hode: "Authorization: Bearer x" }), OppsettFeil);
  assert.doesNotThrow(() => egen.lagOppsett({ transport: "http", url: "http://localhost:8931/mcp" }));
  assert.doesNotThrow(() => egen.lagOppsett({ transport: "http", url: "https://mcp.eksempel.no/mcp" }));
  const t = new McpTilkoblinger({ tilkoblingTimeoutMs: 5000 });
  try {
    const r = await t.testMedOppsett("lagret-http", { transport: "http", url: "http://mcp.eksempel.no/mcp" }, () => undefined);
    assert.equal(r.ok, false);
    assert.match(r.melding, /må starte med https:\/\//);
  } finally {
    await t.lukkAlle();
  }
});

test("http:// godtas bare til navn som alltid er denne maskinen, ikke til navn som slutter på .localhost", async () => {
  const { erDenneMaskinen } = await import("../src/koblinger/katalog.ts");
  for (const vert of ["localhost", "LOCALHOST", "localhost.", "127.0.0.1", "127.1.2.3", "[::1]", "::1"]) assert.equal(erDenneMaskinen(vert), true, vert);
  // Et navn under .localhost kan slås opp i DNS på maskiner som ikke behandler det spesielt.
  for (const vert of ["navn.localhost", "localhost.ond.example", "127.0.0.1.nip.io"]) assert.equal(erDenneMaskinen(vert), false, vert);
  const kal = finnKatalog("kalender-ical")!;
  assert.throws(() => kal.lagOppsett({ lenke: "http://kalender.localhost/hemmelig/basic.ics" }), OppsettFeil);
});
