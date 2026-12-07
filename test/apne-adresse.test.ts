/**
 * Adressen «leiv» åpner, har en engangskode, og argumentene til en prosess kan leses av andre brukere.
 * På macOS får osascript adressen på stdin, aldri i argumentene, og `open <adresse>` brukes bare når osascript feiler.
 * Testene bruker falske osascript, open og xdg-open først i PATH, og ingen ekte nettleser.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { apneAdresse, appleScriptStreng, apneMappe } = await import("../src/apne-adresse.ts");

const UTEN_SH = process.platform === "win32";
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apne-adresse-")));
const bin = path.join(rot, "bin");
const logg = path.join(rot, "kall.log");
const ADRESSE = "http://127.0.0.1:4790/?kode=AbC-123_xyz";
const opprinneligPath = process.env.PATH;

/** Et falskt program som logger navnet, argumentene og stdin (én JSON-linje per kall) og avslutter med `kode`. */
function falskt(navn: string, kode = 0, lesStdin = false) {
  fs.writeFileSync(
    path.join(bin, navn),
    `#!${process.execPath}
const fs = require("node:fs");
const inn = ${lesStdin} ? fs.readFileSync(0, "utf8") : "";
fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ navn: ${JSON.stringify(navn)}, args: process.argv.slice(2), inn }) + "\\n");
process.exit(${kode});
`,
    { mode: 0o755 },
  );
}

const kall = (): { navn: string; args: string[]; inn: string }[] =>
  fs.existsSync(logg) ? fs.readFileSync(logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

/** Programmene startes løsrevet, så kallet kan komme litt etter at apneAdresse er ferdig. */
async function ventPaKall(antall: number) {
  for (let i = 0; i < 100 && kall().length < antall; i++) await new Promise((r) => setTimeout(r, 30));
  return kall();
}

before(() => {
  fs.mkdirSync(bin, { recursive: true });
  process.env.PATH = bin;
});
after(() => {
  process.env.PATH = opprinneligPath;
  fs.rmSync(rot, { recursive: true, force: true });
});

const nullstill = () => {
  fs.rmSync(logg, { force: true });
  for (const f of fs.readdirSync(bin)) fs.rmSync(path.join(bin, f));
};

test("appleScriptStreng skjermer anførselstegn og omvendt skråstrek", () => {
  assert.equal(appleScriptStreng(ADRESSE), `"${ADRESSE}"`);
  assert.equal(appleScriptStreng('a"b\\c'), '"a\\"b\\\\c"');
  assert.equal(appleScriptStreng('x" & do shell script "id'), '"x\\" & do shell script \\"id"');
  assert.equal(appleScriptStreng("a\nb\r"), '"ab"', "ingen linjeskift i skriptet");
});

test("macOS: osascript får adressen på stdin, og ingen prosess får koden i argumentene", { skip: UTEN_SH }, async () => {
  nullstill();
  falskt("osascript", 0, true);
  falskt("open");
  assert.equal(await apneAdresse(ADRESSE, { plattform: "darwin" }), "osascript");
  const k = kall();
  assert.equal(k.length, 1, JSON.stringify(k));
  assert.deepEqual(k[0]!.args, ["-"]);
  assert.equal(k[0]!.inn, `open location "${ADRESSE}"\n`);
  assert.ok(!k.some((x) => x.args.join(" ").includes("kode=")), "koden står ikke i argumentene");
});

test("macOS: feiler osascript, åpnes adressen med open", { skip: UTEN_SH }, async () => {
  nullstill();
  falskt("osascript", 1, true);
  falskt("open");
  assert.equal(await apneAdresse(ADRESSE, { plattform: "darwin" }), "open");
  const k = await ventPaKall(2);
  assert.deepEqual(k.map((x) => x.navn), ["osascript", "open"]);
  assert.deepEqual(k[1]!.args, [ADRESSE]);

  // Uten osascript i det hele tatt.
  nullstill();
  falskt("open");
  assert.equal(await apneAdresse(ADRESSE, { plattform: "darwin" }), "open");
  assert.deepEqual((await ventPaKall(1)).map((x) => [x.navn, x.args]), [["open", [ADRESSE]]]);
});

test("Linux: xdg-open som før (serveren sjekker brukeren når koden løses inn)", { skip: UTEN_SH }, async () => {
  nullstill();
  falskt("xdg-open");
  assert.equal(await apneAdresse(ADRESSE, { plattform: "linux" }), "xdg-open");
  assert.deepEqual((await ventPaKall(1)).map((x) => [x.navn, x.args]), [["xdg-open", [ADRESSE]]]);
});

/* ---------- apneMappe: «Åpne mappen» i Lær ---------- */

test("apneMappe: riktig program per system, og bare en ekte mappe", async () => {
  const mapper = path.join(rot, "mapper");
  const mappe = path.join(mapper, "Case 01 Forste case");
  fs.mkdirSync(mappe, { recursive: true });
  fs.mkdirSync(path.join(mapper, "Kalkulator.app"));
  fs.writeFileSync(path.join(mapper, "fil.txt"), "x");
  const startet: [string, string[]][] = [];
  const start = (kommando: string, argumenter: string[]) => {
    startet.push([kommando, argumenter]);
    return true;
  };
  assert.equal(await apneMappe(mappe, { plattform: "darwin", start }), true);
  assert.equal(await apneMappe(mappe, { plattform: "win32", start }), true);
  assert.equal(await apneMappe(mappe, { plattform: "linux", start }), true);
  assert.deepEqual(startet, [
    ["open", [mappe]],
    ["explorer.exe", [mappe]],
    ["xdg-open", [mappe]],
  ]);
  startet.length = 0;
  // En fil, et program på macOS, en relativ sti og en sti som ikke finnes, åpnes aldri.
  for (const sti of [path.join(mapper, "fil.txt"), path.join(mapper, "Kalkulator.app"), path.join(mapper, "KALKULATOR.APP"), "mapper", path.join(mapper, "borte")]) {
    assert.equal(await apneMappe(sti, { plattform: "darwin", start }), false, sti);
  }
  if (process.platform !== "win32") {
    fs.symlinkSync(mappe, path.join(mapper, "snarvei"));
    assert.equal(await apneMappe(path.join(mapper, "snarvei"), { plattform: "linux", start }), false, "en snarvei");
  }
  assert.deepEqual(startet, []);
  // Kan ingenting startes, er svaret false.
  assert.equal(await apneMappe(mappe, { plattform: "linux", start: () => false }), false);
});
