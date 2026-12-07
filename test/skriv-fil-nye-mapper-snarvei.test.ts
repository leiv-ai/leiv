/**
 * skriv_fil lager nye mapper én om gangen, og kontrollerer før hver at mappen over ligger i arbeidsmappen. Byttes en mappe
 * med en snarvei til en mappe utenfor mens handlingen venter på godkjenning, lages ingen mapper der snarveien peker (før
 * laget `mkdirSync(…, { recursive: true })` hele kjeden utenfor før kontrollen). Nye mapper i arbeidsmappen lages som før.
 * Mot den ekte modulen. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skriv-mapper-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const utenfor = path.join(rot, "utenfor");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
fs.mkdirSync(utenfor);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy } = await import("../src/agent/verktoy.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UTEN_LENKER = process.platform === "win32";

test("kappløp: skriv_fil lager ingen mapper utenfor når en mappe byttes med en snarvei mens handlingen venter", { skip: UTEN_LENKER }, async () => {
  fs.mkdirSync(path.join(arbeid, "rapporter"));
  fs.mkdirSync(path.join(utenfor, "rapporter"));
  const iArbeid = path.join(arbeid, "rapporter");
  const ekte = `${iArbeid}-ekte`;
  const ctx = {
    arbeidsmappe: arbeid,
    tilgang: "spor-forst" as const,
    malform: "bokmål" as const,
    signal: new AbortController().signal,
    // Mappen byttes mens brukeren ser på kortet.
    godkjenn: async () => {
      fs.renameSync(iArbeid, ekte);
      fs.symlinkSync(path.join(utenfor, "rapporter"), iArbeid);
      return true;
    },
  };
  let r: { innhold: string; feil?: boolean };
  try {
    r = await utforVerktoy("skriv_fil", { sti: "rapporter/2026/desember/notat.md", innhold: "x" }, ctx);
  } finally {
    fs.unlinkSync(iArbeid);
    fs.renameSync(ekte, iArbeid);
  }
  assert.equal(r.feil, true, r.innhold);
  assert.match(r.innhold, /utenfor arbeidsmappen/);
  assert.deepEqual(fs.readdirSync(path.join(utenfor, "rapporter")), [], "ingen mapper eller filer utenfor");
});

test("skriv_fil lager nye mapper i arbeidsmappen som før", async () => {
  const ctx = { arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const r = await utforVerktoy("skriv_fil", { sti: "ny/mappe/i/arbeidsmappen/notat.md", innhold: "Hei\n" }, ctx);
  assert.equal(r.feil, undefined, r.innhold);
  assert.equal(fs.readFileSync(path.join(arbeid, "ny", "mappe", "i", "arbeidsmappen", "notat.md"), "utf8"), "Hei\n");
  // En mappe som finnes fra før, er også i orden.
  assert.equal((await utforVerktoy("skriv_fil", { sti: "ny/mappe/annen.md", innhold: "Hallo\n" }, ctx)).feil, undefined);
});
