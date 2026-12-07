/**
 * Kan tråden som leser Office-dokumenter ikke startes (for eksempel i en pakke der filen ikke kan lastes), leses
 * dokumentene i serverens egen tråd, fortsatt i lineær tid, og det står i loggen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const { lesDokument, OFFICETRAD } = await import("../src/agent/dokumenter.ts");

/** En zip med én lagret oppføring (lesZip sjekker ikke CRC). */
function zip(navn: string, innhold: string): Buffer {
  const n = Buffer.from(navn);
  const ukomprimert = Buffer.from(innhold);
  const data = zlib.deflateRawSync(ukomprimert);
  const lokal = Buffer.alloc(30);
  lokal.writeUInt32LE(0x04034b50, 0);
  lokal.writeUInt16LE(8, 8);
  lokal.writeUInt32LE(data.length, 18);
  lokal.writeUInt32LE(ukomprimert.length, 22);
  lokal.writeUInt16LE(n.length, 26);
  const sentral = Buffer.alloc(46);
  sentral.writeUInt32LE(0x02014b50, 0);
  sentral.writeUInt16LE(8, 10);
  sentral.writeUInt32LE(data.length, 20);
  sentral.writeUInt32LE(ukomprimert.length, 24);
  sentral.writeUInt16LE(n.length, 28);
  const katalog = Buffer.concat([sentral, n]);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(1, 8);
  slutt.writeUInt16LE(1, 10);
  slutt.writeUInt32LE(katalog.length, 12);
  slutt.writeUInt32LE(30 + n.length + data.length, 16);
  return Buffer.concat([lokal, n, data, katalog, slutt]);
}

test("uten tråd leses dokumentet likevel, og det står i loggen", async () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-uten-trad-"));
  const linjer: string[] = [];
  const opprinnelig = console.error;
  console.error = (...a: unknown[]) => void linjer.push(a.map(String).join(" "));
  OFFICETRAD.fil = new URL("./finnes-ikke-dokumentarbeider.mjs", import.meta.url);
  try {
    const fil = path.join(mappe, "notat.docx");
    fs.writeFileSync(fil, zip("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Hei fra notatet.</w:t></w:r></w:p></w:body></w:document>"));
    assert.equal(await lesDokument(fil), "Hei fra notatet.");
    assert.equal(await lesDokument(fil), "Hei fra notatet.");
    assert.equal(linjer.filter((l) => l.startsWith("Leiv kunne ikke starte tråden som leser dokumenter")).length, 1, linjer.join("\n"));
  } finally {
    console.error = opprinnelig;
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});
