/**
 * Arbeidsmappen kan være oppgitt med en annen skrivemåte enn den ekte stien på disken (korte 8.3-navn på Windows, som
 * C:\Users\KARI~1, eller andre store og små bokstaver på Mac). `trygSti` gir da stier med arbeidsmappen slik den er
 * oppgitt, også når stien går gjennom en snarvei inne i arbeidsmappen, så `sok_i_filer` viser stier i arbeidsmappen og
 * finner treffene.
 * Den korte skrivemåten etterlignes med en snarvei til arbeidsmappen som `fs.realpathSync` ikke løser opp (slik det er for
 * 8.3-navn på Windows), mens `fs.realpathSync.native` gir den lange stien. Snarveier prøves på Mac og Linux.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skrivemaate-")));
process.env.LEIV_HJEM = path.join(tmp, ".leiv");
process.env.OLLAMA_HOST = "127.0.0.1:9";
fs.mkdirSync(process.env.LEIV_HJEM, { mode: 0o700 });

const { utforVerktoy, trygSti, iRotensSkrivemaate } = await import("../src/agent/verktoy.ts");

const UTEN_LENKER = process.platform === "win32";
const lang = path.join(tmp, "langtnavn");
const kort = path.join(tmp, "LANGTN~1");
const arbeidLang = path.join(lang, "arbeid");
const arbeidKort = path.join(kort, "arbeid");

const original = fs.realpathSync;
after(() => {
  fs.realpathSync = original;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** fs.realpathSync som beholder den korte skrivemåten av arbeidsmappen, slik Windows gjør med 8.3-navn. */
const korteNavn = ((p: fs.PathLike, valg?: fs.EncodingOption) => {
  const r = String(original(p, valg));
  const oppgitt = path.resolve(String(p));
  const iLang = r === arbeidLang || r.startsWith(arbeidLang + path.sep);
  return iLang && (oppgitt === kort || oppgitt.startsWith(kort + path.sep)) ? kort + r.slice(lang.length) : r;
}) as typeof fs.realpathSync;
korteNavn.native = original.native;

async function medKorteNavn<T>(f: () => T | Promise<T>): Promise<T> {
  fs.realpathSync = korteNavn;
  try {
    return await f();
  } finally {
    fs.realpathSync = original;
  }
}

if (!UTEN_LENKER) {
  fs.mkdirSync(path.join(arbeidLang, "saker"), { recursive: true });
  fs.writeFileSync(path.join(arbeidLang, "saker", "notat.txt"), "Møte på fredag\n");
  fs.symlinkSync(lang, kort);
  // En snarvei til en mappe og en til en fil, begge inne i arbeidsmappen.
  fs.symlinkSync("saker", path.join(arbeidLang, "snarvei"));
  fs.symlinkSync(path.join("saker", "notat.txt"), path.join(arbeidLang, "lenke.txt"));
}

function ctx() {
  return { arbeidsmappe: arbeidKort, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => false };
}

test("iRotensSkrivemaate: en sti i arbeidsmappen skrives med arbeidsmappen slik den er oppgitt", () => {
  const rot = path.join(path.parse(process.cwd()).root, "a", "KORT~1", "arbeid");
  const ekteRot = path.join(path.parse(process.cwd()).root, "a", "langtnavn", "arbeid");
  assert.equal(iRotensSkrivemaate(path.join(ekteRot, "saker", "notat.txt"), rot, ekteRot), path.join(rot, "saker", "notat.txt"));
  assert.equal(iRotensSkrivemaate(ekteRot, rot, ekteRot), rot);
  // Allerede i den oppgitte skrivemåten, eller utenfor arbeidsmappen: uendret.
  assert.equal(iRotensSkrivemaate(path.join(rot, "x.txt"), rot, ekteRot), path.join(rot, "x.txt"));
  const utenfor = path.join(path.parse(process.cwd()).root, "a", "langtnavn", "arbeid-annen", "x.txt");
  assert.equal(iRotensSkrivemaate(utenfor, rot, ekteRot), utenfor);
});

test("trygSti gir stien med arbeidsmappen slik den er oppgitt, også gjennom en snarvei inne i arbeidsmappen", { skip: UTEN_LENKER }, async () => {
  await medKorteNavn(() => {
    assert.equal(fs.realpathSync(arbeidKort), arbeidKort, "testoppsettet: den korte skrivemåten beholdes");
    assert.equal(trygSti(arbeidKort, path.join("saker", "notat.txt")), path.join(arbeidKort, "saker", "notat.txt"));
    assert.equal(trygSti(arbeidKort, path.join("snarvei", "notat.txt")), path.join(arbeidKort, "saker", "notat.txt"));
    assert.equal(trygSti(arbeidKort, "lenke.txt"), path.join(arbeidKort, "saker", "notat.txt"));
    assert.throws(() => trygSti(arbeidKort, path.join("..", "..", "langtnavn")), /utenfor arbeidsmappen/);
  });
});

test("sok_i_filer viser stier i arbeidsmappen og finner treffene gjennom snarveier når arbeidsmappen har korte navn", { skip: UTEN_LENKER }, async () => {
  await medKorteNavn(async () => {
    const iSnarvei = await utforVerktoy("sok_i_filer", { sti: "snarvei", monster: "fredag" }, ctx());
    assert.ok(!iSnarvei.feil, iSnarvei.innhold);
    assert.match(iSnarvei.innhold, /notat\.txt/);
    assert.ok(!iSnarvei.innhold.includes(".."), iSnarvei.innhold);
    const alle = await utforVerktoy("sok_i_filer", { sti: ".", monster: "fredag" }, ctx());
    assert.ok(!alle.feil, alle.innhold);
    assert.match(alle.innhold, /saker\/notat\.txt/);
    assert.match(alle.innhold, /lenke\.txt/, "snarveien til en fil i arbeidsmappen gir også treff");
    assert.ok(!alle.innhold.includes(".."), alle.innhold);
  });
});
