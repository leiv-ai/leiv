/**
 * sok_i_filer gir ikke innhold fra en fil utenfor arbeidsmappen når en mappe byttes med en snarvei etter at mappen er gått
 * gjennom, men før søketråden åpner filen. Søketråden kan ikke kontrollere stien selv (`trygSti`), så Leiv kontrollerer
 * hver fil med treff etterpå: stien må fortsatt peke på den samme filen (samme dev og ino) i arbeidsmappen. Mot den ekte
 * modulen. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sok-kapplop-")));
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
const HEMMELIG = "HEMMELIG-passord-utenfor";
const ctx = () => ({ arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

test("kappløp: sok_i_filer gir ikke treff fra filen utenfor når mappen byttes med en snarvei før søketråden åpner filen", { skip: UTEN_LENKER }, async () => {
  fs.mkdirSync(path.join(arbeid, "sok"));
  fs.mkdirSync(path.join(utenfor, "sok"));
  fs.writeFileSync(path.join(arbeid, "sok", "fil.txt"), "passord: vanlig\n");
  fs.writeFileSync(path.join(utenfor, "sok", "fil.txt"), `passord: ${HEMMELIG}\n`);

  // Mappen byttes når Leiv har gått gjennom mappen og sender filen til søketråden.
  const iArbeid = path.join(arbeid, "sok");
  const fil = path.join(iArbeid, "fil.txt");
  const ekte = `${iArbeid}-ekte`;
  const original = fs.lstatSync;
  let byttet = false;
  (fs as { lstatSync: unknown }).lstatSync = function (this: unknown, ...args: Parameters<typeof fs.lstatSync>) {
    const svar = original.apply(fs, args);
    if (!byttet && String(args[0]) === fil) {
      byttet = true;
      fs.renameSync(iArbeid, ekte);
      fs.symlinkSync(path.join(utenfor, "sok"), iArbeid);
    }
    return svar;
  };
  let r: { innhold: string; feil?: boolean };
  try {
    r = await utforVerktoy("sok_i_filer", { monster: "passord" }, ctx());
  } finally {
    (fs as { lstatSync: unknown }).lstatSync = original;
    if (byttet) {
      fs.unlinkSync(iArbeid);
      fs.renameSync(ekte, iArbeid);
    }
  }
  assert.ok(byttet, "mappen ble byttet");
  assert.ok(!r.innhold.includes(HEMMELIG), r.innhold);

  // Uten kappløp finner søket filen i arbeidsmappen som før.
  assert.match((await utforVerktoy("sok_i_filer", { monster: "passord" }, ctx())).innhold, /^sok\/fil\.txt:1: passord: vanlig$/m);
});

test("en snarvei til en fil i arbeidsmappen gir fortsatt treff", { skip: UTEN_LENKER }, async () => {
  fs.mkdirSync(path.join(arbeid, "lenker"));
  fs.writeFileSync(path.join(arbeid, "lenker", "ekte.md"), "Referat fra styremøtet\n");
  fs.symlinkSync(path.join(arbeid, "lenker", "ekte.md"), path.join(arbeid, "lenker", "snarvei.md"));
  const svar = (await utforVerktoy("sok_i_filer", { monster: "styremøtet", sti: "lenker" }, ctx())).innhold;
  assert.match(svar, /^lenker\/ekte\.md:1: Referat fra styremøtet$/m);
  assert.match(svar, /^lenker\/snarvei\.md:1: Referat fra styremøtet$/m);
});
