/**
 * forhandsvis_fil leser teksten i et dokument fra den åpne, kontrollerte filen (`apneTrygt`), ikke fra stien en gang til.
 * Uten LibreOffice gir forhåndsvisningen teksten i en docx. Byttes en mappe i arbeidsmappen med en snarvei til en mappe
 * utenfor etter kontrollen, skal ikke innholdet i filen utenfor komme med. Gjelder Leivs løkke og MCP-serveren (Claude Code
 * og Codex), som bruker den samme funksjonen. Mot de ekte modulene. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-forhandsvisning-kapplop-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const utenfor = path.join(rot, "utenfor");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
fs.mkdirSync(utenfor);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
// Uten LibreOffice: teksten i en docx leses av Leiv selv.
process.env.LEIV_SOFFICE = path.join(rot, "finnes-ikke", "soffice");
process.env.LEIV_RASTRERING = "av";

const { forhandsvisForAgent } = await import("../src/filvisning/forhandsvis.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UTEN_LENKER = process.platform === "win32";
const HEMMELIG = "HEMMELIG-innhold-utenfor";

/** En minimal docx (zip med word/document.xml) med én linje tekst. */
function lagDocx(tekst: string): Buffer {
  const navn = Buffer.from("word/document.xml");
  const data = zlib.deflateRawSync(Buffer.from(`<w:document><w:body><w:p><w:r><w:t>${tekst}</w:t></w:r></w:p></w:body></w:document>`));
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(data.length, 18);
  lh.writeUInt16LE(navn.length, 26);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0);
  ch.writeUInt16LE(8, 10);
  ch.writeUInt32LE(data.length, 20);
  ch.writeUInt16LE(navn.length, 28);
  const sd = Buffer.concat([ch, navn]);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(1, 10);
  slutt.writeUInt32LE(sd.length, 12);
  slutt.writeUInt32LE(30 + navn.length + data.length, 16);
  return Buffer.concat([lh, navn, data, sd, slutt]);
}

test("kappløp: forhandsvis_fil gir ikke teksten i en docx utenfor når mappen byttes med en snarvei etter kontrollen", { skip: UTEN_LENKER }, async () => {
  fs.mkdirSync(path.join(arbeid, "dok"));
  fs.mkdirSync(path.join(utenfor, "dok"));
  fs.writeFileSync(path.join(arbeid, "dok", "brev.docx"), lagDocx("Vanlig brev fra arbeidsmappen"));
  fs.writeFileSync(path.join(utenfor, "dok", "brev.docx"), lagDocx(HEMMELIG));

  // Mappen byttes i det stien leses på nytt (etter at filen er åpnet og kontrollert).
  const iArbeid = path.join(arbeid, "dok");
  const ekte = `${iArbeid}-ekte`;
  const original = fs.readFileSync;
  let byttet = false;
  (fs as { readFileSync: typeof fs.readFileSync }).readFileSync = function (this: unknown, ...args: Parameters<typeof fs.readFileSync>) {
    if (!byttet && String(args[0]).startsWith(iArbeid + path.sep)) {
      byttet = true;
      fs.renameSync(iArbeid, ekte);
      fs.symlinkSync(path.join(utenfor, "dok"), iArbeid);
    }
    return original.apply(fs, args);
  } as typeof fs.readFileSync;
  let tekst: string;
  try {
    tekst = (await forhandsvisForAgent(arbeid, "dok/brev.docx", undefined, { medBilder: false })).tekst;
  } finally {
    (fs as { readFileSync: typeof fs.readFileSync }).readFileSync = original;
    if (byttet) {
      fs.unlinkSync(iArbeid);
      fs.renameSync(ekte, iArbeid);
    }
  }
  assert.ok(!tekst.includes(HEMMELIG), tekst);
  // Teksten kommer fra filen som ble kontrollert.
  assert.match(tekst, /Vanlig brev fra arbeidsmappen/);
  assert.match(tekst, /LibreOffice finnes ikke på maskinen/);
});
