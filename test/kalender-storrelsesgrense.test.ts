/**
 * Kalenderen leses bit for bit og stoppes ved 20 MB, også når svaret mangler Content-Length og når det er pakket
 * (gzip). Leiv leser ikke hele svaret inn i minnet før grensen sjekkes.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kalender-grense-"));
process.env.LEIV_HJEM = hjem;

const { hentKalender } = await import("../src/koblinger/kalender.ts");

const MB = 1024 * 1024;
const BIT = Buffer.alloc(MB, "A");
/** Hvor mange byte (før pakking) tjeneren har skrevet, per adresse. */
const skrevet = new Map<string, number>();

/** Skriver opptil `maks` byte, i takt med det mottakeren leser (stopper når forbindelsen lukkes). */
function skriv(ut: NodeJS.WritableStream & { destroyed?: boolean }, nokkel: string, maks: number, ferdig: () => void): void {
  let n = 0;
  const neste = () => {
    while (n < maks) {
      if (ut.destroyed) return;
      n += BIT.length;
      skrevet.set(nokkel, n);
      if (!ut.write(BIT)) {
        ut.once("drain", neste);
        return;
      }
    }
    ferdig();
  };
  neste();
}

const tjener = http.createServer((q, r) => {
  const nokkel = q.url ?? "";
  if (nokkel === "/uten-lengde.ics") {
    r.writeHead(200, { "content-type": "text/calendar" });
    r.on("close", () => {});
    skriv(r, nokkel, 400 * MB, () => r.end());
    return;
  }
  if (nokkel === "/pakket.ics") {
    r.writeHead(200, { "content-type": "text/calendar", "content-encoding": "gzip" });
    const gz = zlib.createGzip({ level: 1 });
    gz.pipe(r);
    r.on("close", () => gz.destroy());
    skriv(gz, nokkel, 800 * MB, () => gz.end());
    return;
  }
  r.writeHead(404).end();
});
await new Promise<void>((ok) => tjener.listen(6786, "127.0.0.1", ok));
const port = (tjener.address() as AddressInfo).port;

after(() => {
  tjener.closeAllConnections();
  tjener.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("et svar uten Content-Length stoppes ved grensen, ikke etter at alt er lest", async () => {
  await assert.rejects(hentKalender(`http://127.0.0.1:${port}/uten-lengde.ics`, "Klubben"), /for stor til å leses/);
  assert.ok((skrevet.get("/uten-lengde.ics") ?? 0) < 100 * MB, `tjeneren fikk skrive ${Math.round((skrevet.get("/uten-lengde.ics") ?? 0) / MB)} MB`);
});

test("et lite, pakket svar som blir stort når det pakkes ut, stoppes også ved grensen", async () => {
  // 800 MB utpakket er mer enn en tekst kan være i Node. Leses alt før grensen sjekkes, kommer en annen feil (eller prosessen stopper).
  await assert.rejects(hentKalender(`http://127.0.0.1:${port}/pakket.ics`, "Skolen"), /for stor til å leses/);
});
