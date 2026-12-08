/**
 * Filverktøyene og filvisningen holder seg i arbeidsmappen også når stien har «\» og arbeidsmappen har en snarvei som
 * peker ut av mappen. På Mac og Linux er «\» et vanlig tegn i et filnavn, ikke et skilletegn, og stien kontrolleres slik
 * operativsystemet løser den opp, etter at alle snarveier er fulgt.
 * Mot de ekte modulene (`utforVerktoy`, `trygSti` og `apneTrygt`). Snarveier prøves på Mac og Linux.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skilletegn-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const utenfor = path.join(rot, "utenfor");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
fs.mkdirSync(utenfor);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy, trygSti } = await import("../src/agent/verktoy.ts");
const { apneTrygt, Filtilgangsfeil } = await import("../src/filvisning/tilgang.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UTEN_LENKER = process.platform === "win32";
const HEMMELIG = "PRIVAT-INNHOLD-UTENFOR-ARBEIDSMAPPEN";

if (!UTEN_LENKER) {
  fs.writeFileSync(path.join(utenfor, "privat.txt"), `${HEMMELIG}\n`);
  fs.writeFileSync(path.join(arbeid, "notat.txt"), "Møte på fredag\n");
  // En snarvei i arbeidsmappen som peker opp, ut av mappen (slik den kan ligge i et nedlastet prosjekt).
  fs.symlinkSync("..", path.join(arbeid, "opp"));
}

function ctx() {
  return { arbeidsmappe: arbeid, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => false };
}

const STIER_UT = ["x/\\..\\opp/utenfor/privat.txt", "x\\..\\opp/utenfor/privat.txt", "x/\\../opp/utenfor/privat.txt"];

test("les_fil leser ikke utenfor arbeidsmappen gjennom en snarvei når stien har «\\»", { skip: UTEN_LENKER }, async () => {
  for (const sti of STIER_UT) {
    const r = await utforVerktoy("les_fil", { sti }, ctx());
    assert.ok(!r.innhold.includes(HEMMELIG), `${sti}: ${r.innhold}`);
    assert.equal(r.feil, true, sti);
  }
  // Kontroll: den samme snarveien uten «\» stoppes som før.
  const r = await utforVerktoy("les_fil", { sti: "opp/utenfor/privat.txt" }, ctx());
  assert.equal(r.feil, true);
  assert.match(r.innhold, /utenfor arbeidsmappen/);
});

test("list_mappe lister ikke en mappe utenfor arbeidsmappen gjennom en snarvei når stien har «\\»", { skip: UTEN_LENKER }, async () => {
  for (const sti of ["x/\\..\\opp", "x/\\..\\opp/utenfor"]) {
    const r = await utforVerktoy("list_mappe", { sti }, ctx());
    assert.ok(!r.innhold.includes("privat.txt") && !r.innhold.includes("arbeid/"), `${sti}: ${r.innhold}`);
  }
});

test("skriv_fil skriver ikke utenfor arbeidsmappen gjennom en snarvei når stien har «\\»", { skip: UTEN_LENKER }, async () => {
  const r = await utforVerktoy("skriv_fil", { sti: "x/\\..\\opp/utenfor/ny.txt", innhold: "ny" }, { ...ctx(), godkjenn: async () => true });
  // Stien er et vanlig navn i arbeidsmappen på Mac og Linux. Filen havner der, ikke utenfor.
  assert.equal(fs.existsSync(path.join(utenfor, "ny.txt")), false, r.innhold);
  assert.equal(fs.readFileSync(path.join(arbeid, "x", "\\..\\opp", "utenfor", "ny.txt"), "utf8"), "ny");
});

test("trygSti kontrollerer den ekte stien etter alle snarveier", { skip: UTEN_LENKER }, () => {
  for (const sti of STIER_UT) {
    let ekte: string | undefined;
    try {
      ekte = trygSti(arbeid, sti);
    } catch (e) {
      assert.match(String(e), /utenfor arbeidsmappen/, sti);
      continue;
    }
    // Godtas stien, er det som et navn inne i arbeidsmappen, og den ekte stien er der.
    assert.ok(ekte.startsWith(arbeid + path.sep), `${sti} → ${ekte}`);
    assert.notEqual(ekte, path.join(arbeid, "opp", "utenfor", "privat.txt"));
  }
  // Vanlige stier virker som før, også med «..» som blir i mappen.
  assert.equal(trygSti(arbeid, "x/../notat.txt"), path.join(arbeid, "notat.txt"));
  assert.equal(trygSti(arbeid, "ny-mappe/ny.txt"), path.join(arbeid, "ny-mappe", "ny.txt"));
});

test("filvisningen (apneTrygt) åpner ikke en fil utenfor arbeidsmappen gjennom en snarvei når stien har «\\»", { skip: UTEN_LENKER }, () => {
  for (const sti of STIER_UT) {
    assert.throws(
      () => {
        const f = apneTrygt(arbeid, sti);
        fs.closeSync(f.fd);
      },
      (e: unknown) => e instanceof Filtilgangsfeil && (e.kode === "utenfor" || e.kode === "finnes-ikke"),
      sti,
    );
  }
  const f = apneTrygt(arbeid, "notat.txt");
  fs.closeSync(f.fd);
  assert.equal(f.ekte, path.join(arbeid, "notat.txt"));
});

test("på Mac og Linux er «\\» et vanlig tegn i et filnavn", { skip: UTEN_LENKER }, async () => {
  fs.writeFileSync(path.join(arbeid, "a\\b.txt"), "skråstrek i navnet\n");
  const r = await utforVerktoy("les_fil", { sti: "a\\b.txt" }, ctx());
  assert.equal(r.feil, undefined, r.innhold);
  assert.match(r.innhold, /skråstrek i navnet/);
});
