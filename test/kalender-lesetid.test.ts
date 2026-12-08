/**
 * En kalender leses først i en egen tråd med en tidsgrense (`LESEGRENSE`). En kalender som tar for lang tid å lese (for
 * eksempel én hendelse med svært mange unntak), avvises med en norsk feil uten at serverens tråd står stille. Vanlige
 * kalendere leses som før.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kalender-lesetid-"));
process.env.LEIV_HJEM = hjem;

const { hentKalender, kalenderbuffer, LESEGRENSE } = await import("../src/koblinger/kalender.ts");

const hode = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:trening@klubb.example\r\nDTSTART:20261201T170000Z\r\nDTEND:20261201T180000Z\r\nRRULE:FREQ=DAILY\r\nSUMMARY:Trening\r\n";
const hale = "END:VEVENT\r\nEND:VCALENDAR\r\n";
const filer: Record<string, string> = {
  "/vanlig.ics": hode + "EXDATE:20261203T170000Z\r\n" + hale,
  "/mange-unntak.ics": hode + "EXDATE:20261202T170000Z\r\n".repeat(150_000) + hale,
};

const tjener = http.createServer((q, r) => {
  const tekst = filer[q.url ?? ""];
  if (!tekst) return void r.writeHead(404).end();
  r.writeHead(200, { "content-type": "text/calendar" }).end(tekst);
});
await new Promise<void>((ok) => tjener.listen(0, "127.0.0.1", ok));
const adresse = (fil: string) => `http://127.0.0.1:${(tjener.address() as AddressInfo).port}${fil}`;

after(() => {
  tjener.closeAllConnections();
  tjener.close();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("en kalender som tar for lang tid å lese, avvises uten at serverens tråd står stille", async () => {
  const grense = LESEGRENSE.tidMs;
  LESEGRENSE.tidMs = 200;
  kalenderbuffer.tom();
  let lengst = 0;
  let sist = performance.now();
  const maler = setInterval(() => {
    lengst = Math.max(lengst, performance.now() - sist);
    sist = performance.now();
  }, 10);
  try {
    await assert.rejects(hentKalender(adresse("/mange-unntak.ics"), "Klubben"), /Kalenderen «Klubben» tar for lang tid å lese/);
  } finally {
    clearInterval(maler);
    LESEGRENSE.tidMs = grense;
  }
  assert.ok(lengst < 1_000, `serverens tråd sto stille i ${Math.round(lengst)} ms`);
  assert.equal(kalenderbuffer.storrelse(), 0, "en kalender som ble avvist, mellomlagres ikke");
});

test("en vanlig kalender leses og utvides som før", async () => {
  kalenderbuffer.tom();
  const { hendelser } = await hentKalender(adresse("/vanlig.ics"), "Klubben", undefined, {
    fra: new Date("2026-12-01T00:00:00Z"),
    til: new Date("2026-12-05T00:00:00Z"),
  });
  // 1., 2. og 4. desember: den 3. er et unntak.
  assert.deepEqual(
    hendelser.map((h) => h.start.toISOString().slice(0, 10)),
    ["2026-12-01", "2026-12-02", "2026-12-04"],
  );
  assert.equal(hendelser[0]!.tittel, "Trening");
});
