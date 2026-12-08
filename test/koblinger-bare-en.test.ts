/**
 * Koblinger der en til gir det samme som den første (Leivs nettleser, Hent nettsider, SSB og de andre norske
 * datakildene), kan bare legges til én gang. Koblinger med eget oppsett, som e-post og mapper, kan legges til flere ganger.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-bare-en-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;

const { opprettKobling, listKoblinger, slettKobling, lukkKoblinger, Koblingsfeil } = await import("../src/koblinger/index.ts");
const { katalogForVisning } = await import("../src/koblinger/katalog.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

function avvist(fn: () => unknown, navn: string) {
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof Koblingsfeil);
    assert.equal(e.status, 409);
    assert.equal(e.message, `Du har allerede koblingen «${navn}». Åpne den i listen hvis du vil endre den.`);
    return true;
  });
}

test("katalogen merker koblingene som bare kan legges til én gang", () => {
  const bareEn = katalogForVisning().filter((o) => o.bareEn).map((o) => o.id).sort();
  assert.deepEqual(bareEn, ["brreg", "hent-nettsider", "kartverket", "nettleser-egen", "ssb"]);
});

test("Leivs nettleser, SSB og Hent nettsider kan ikke legges til to ganger", () => {
  for (const [katalogId, verdier] of [
    ["nettleser-egen", { nettleser: "chrome" }],
    ["ssb", {}],
    ["hent-nettsider", {}],
  ] as const) {
    const forste = opprettKobling({ katalogId, verdier });
    avvist(() => opprettKobling({ katalogId, verdier }), forste.navn);
    // Et annet navn eller en annen nettleser gir ikke en ny kobling.
    avvist(() => opprettKobling({ katalogId, navn: "Noe annet", verdier: { ...verdier, nettleser: "msedge" } }), forste.navn);
    assert.equal(listKoblinger().filter((k) => k.katalogId === katalogId).length, 1);
  }
});

test("når den første er slettet, kan koblingen legges til igjen", async () => {
  const forste = listKoblinger().find((k) => k.katalogId === "ssb")!;
  await slettKobling(forste.id);
  const ny = opprettKobling({ katalogId: "ssb", verdier: {} });
  assert.notEqual(ny.id, forste.id);
});

test("mapper kan legges til flere ganger", () => {
  const a = path.join(rot, "ola");
  const b = path.join(rot, "kari");
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  opprettKobling({ katalogId: "filsystem", verdier: { mapper: a } });
  opprettKobling({ katalogId: "filsystem", verdier: { mapper: b } });
  assert.equal(listKoblinger().filter((k) => k.katalogId === "filsystem").length, 2);
});
