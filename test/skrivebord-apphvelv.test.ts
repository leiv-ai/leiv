import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hentApphvelv, macSystemlager } from "../app/hvelv.ts";

function testlager() {
  const nokler = new Map<string, Buffer>();
  const poster = (id: string) => ({
    getSecret: async (): Promise<number[] | null> => nokler.has(id) ? [...nokler.get(id)!] : null,
    setSecret: async (ny: Uint8Array) => {
      assert.equal(nokler.has(id), false);
      nokler.set(id, Buffer.from(ny));
    },
  });
  return Object.assign(poster, { nokler: nokler });
}

test("Mac-appen kan åpne det nye hvelvet igjen etter at oppryddingen ble avbrutt", { skip: process.platform !== "darwin" }, async t => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(mappe, { recursive: true, force: true }));
  const konto = path.join(mappe, "konto");
  const lager = testlager();
  const id = randomUUID();
  const gammel = randomBytes(32);
  fs.writeFileSync(path.join(mappe, "nokkelring.id"), id);
  const fil = path.join(mappe, "apphvelv.bin");
  const kall: string[] = [];
  let avbryt = true;
  const flytt = async (handling: string, konto: string) => {
    assert.equal(konto, id);
    kall.push(handling);
    if (handling === "les") return Buffer.from(gammel);
    const data = fs.readFileSync(fil);
    assert.ok(!data.includes(gammel) && !data.includes(gammel.toString("base64")));
    const omslag = data.subarray(0, 90).toString("ascii").split("\n")[2]!;
    assert.equal(lager.nokler.get(omslag)?.length, 32);
    assert.ok(!data.includes(lager.nokler.get(omslag)!));
    if (avbryt) throw new Error();
    return Buffer.alloc(0);
  };
  await assert.rejects(hentApphvelv(mappe, konto, lager, flytt));
  avbryt = false;
  const svar = await hentApphvelv(mappe, konto, lager, flytt);
  assert.deepEqual(svar, { id, nokkel: gammel.toString("base64") });
  assert.deepEqual(await hentApphvelv(mappe, konto, lager, flytt), svar);
  assert.deepEqual(kall, ["les", "slett", "slett"]);
  assert.equal(fs.statSync(fil).mode & 0o777, 0o600);
  await assert.rejects(hentApphvelv(mappe, konto, testlager(), flytt));
  assert.deepEqual(kall, ["les", "slett", "slett"]);
});

test("en ny profil og en tidligere profil med manglende nøkkel behandles forskjellig", { skip: process.platform !== "darwin" }, async t => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(mappe, { recursive: true, force: true }));
  const konto = path.join(mappe, "konto");
  const lager = testlager();
  const flytt = async (): Promise<Buffer> => { throw new Error(); };
  fs.writeFileSync(path.join(mappe, "nokler.json"), "Leiv-hvelv-1:prøve");
  await assert.rejects(hentApphvelv(mappe, konto, lager, flytt));
  assert.equal(fs.existsSync(path.join(mappe, "apphvelv.bin")), false);
  fs.unlinkSync(path.join(mappe, "nokler.json"));
  const steg: string[] = [];
  const svar = await hentApphvelv(mappe, konto, lager, flytt, navn => steg.push(navn));
  assert.deepEqual(steg, ["kontomappe", "profillås", "kontolås", "tidligere profil", "systemnøkkelring",
    "lese nøkkelringpost", "skrive nøkkelringpost", "bekrefte nøkkelringpost",
    "innpakking", "lagring", "lesekontroll", "innpakking", "lagring", "lesekontroll"]);
  assert.equal(Buffer.from(svar.nokkel, "base64").length, 32);
  assert.deepEqual(await hentApphvelv(mappe, konto, lager, flytt), svar);
});

test("to kopier av den samme Mac-profilen deler nøkkel også ved samtidig oppgradering", { skip: process.platform !== "darwin" }, async t => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const konto = path.join(rot, "konto");
  const lager = testlager();
  const profiler = ["profil", "kopi", "sikkerhetskopi"].map(n => path.join(rot, n));
  const id = randomUUID();
  const gammel = randomBytes(32);
  for (const profil of profiler) {
    fs.mkdirSync(profil);
    fs.writeFileSync(path.join(profil, "nokkelring.id"), id);
  }
  const kall: string[] = [];
  const flytt = async (h: string) => {
    kall.push(h);
    if (h === "les") await new Promise(ok => setTimeout(ok, 80));
    return h === "les" ? Buffer.from(gammel) : Buffer.alloc(0);
  };
  const apne = (mappe: string) => hentApphvelv(mappe, konto, lager, flytt);
  const to = await Promise.all(profiler.slice(0, 2).map(apne));
  assert.deepEqual(to[0], to[1]);
  assert.deepEqual(await apne(profiler[2]), { id, nokkel: gammel.toString("base64") });
  assert.deepEqual(kall, ["les", "slett"]);
  assert.equal(lager.nokler.size, 1);
});


test("mistet nøkkel, avvist lesing og endrede konvolutter stanser åpning uten å endre profilen", { skip: process.platform !== "darwin" }, async t => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const mappe = path.join(rot, "profil");
  const konto = path.join(rot, "konto");
  const lager = testlager();
  const migrer = async () => { throw new Error(); };
  const { id, nokkel } = await hentApphvelv(mappe, konto, lager, migrer);
  const lokal = path.join(mappe, "apphvelv.bin");
  const fil = fs.readFileSync(lokal);
  const kontofil = path.join(konto, id + ".bin");
  const kontokopi = fs.readFileSync(kontofil);
  assert.ok(!fil.includes(nokkel) && !kontokopi.includes(nokkel));
  const tomt = testlager();
  await assert.rejects(hentApphvelv(mappe, konto, tomt, migrer));
  assert.equal(tomt.nokler.size, 0);
  let skrevet = false;
  const merknader: string[] = [];
  const rapporter = (trinn: string, grunn?: string) => { if (grunn) merknader.push(trinn + ": " + grunn); };
  const laast = () => ({ getSecret: async () => { throw new Error("Privat prøvetekst, OSStatus -25308"); }, setSecret: async () => { skrevet = true; } });
  await assert.rejects(hentApphvelv(mappe, konto, laast, migrer, rapporter));
  await assert.rejects(hentApphvelv(mappe, konto, macSystemlager(path.join(rot, "mangler")), migrer, rapporter));
  assert.deepEqual(merknader, ["lese nøkkelringpost: brukerbekreftelse utilgjengelig", "modullasting: modulen mangler"]);
  assert.equal(skrevet, false);
  assert.deepEqual(fs.readFileSync(lokal), fil);
  for (const indeks of [0, fil.length - 1]) {
    const endret = Buffer.from(fil);
    endret[indeks] ^= 1;
    fs.writeFileSync(lokal, endret);
    await assert.rejects(hentApphvelv(mappe, konto, lager, migrer));
    assert.deepEqual(fs.readFileSync(lokal), endret);
    assert.deepEqual(fs.readFileSync(kontofil), kontokopi);
  }
  const forrigeOmslag = fil.subarray(0, 90).toString("ascii").split("\n")[2]!;
  const annetOmslag = randomUUID();
  lager.nokler.set(annetOmslag, Buffer.from(lager.nokler.get(forrigeOmslag)!));
  for (const [sti, innhold] of [[lokal, fil], [kontofil, kontokopi]] as const) {
    const endret = Buffer.from(innhold);
    endret.write(annetOmslag, endret.indexOf(forrigeOmslag), "ascii");
    fs.writeFileSync(sti, endret);
  }
  await assert.rejects(hentApphvelv(mappe, konto, lager, migrer));
});

test("et avbrutt nøkkelringskriv kan ikke overskrive nøkkelen som en ny oppstart tar i bruk", { skip: process.platform !== "darwin" }, async t => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const mappe = path.join(rot, "profil");
  const konto = path.join(rot, "konto");
  const lager = testlager();
  let senere: (() => Promise<void>) | undefined;
  const avbrutt = (id: string) => ({ ...lager(id), setSecret: async (ny: Uint8Array) => {
    const kopi = Buffer.from(ny);
    senere = () => lager(id).setSecret(kopi);
    throw new Error("Ukjent utfall");
  } });
  const migrer = async () => { throw new Error(); };
  await assert.rejects(hentApphvelv(mappe, konto, avbrutt, migrer));
  assert.equal(fs.existsSync(path.join(mappe, "apphvelv.bin")), false);
  const ny = await hentApphvelv(mappe, konto, lager, migrer);
  assert(senere);
  await senere();
  assert.deepEqual(await hentApphvelv(mappe, konto, lager, migrer), ny);
  assert.equal(lager.nokler.size, 2);
});

test("et ubesvart nøkkelringoppslag får en frist før noe lagres", { skip: process.platform !== "darwin" }, async t => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-apphvelv-"));
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const mappe = path.join(rot, "profil");
  const konto = path.join(rot, "konto");
  let mottatt!: (signal: AbortSignal) => void;
  const spurt = new Promise<AbortSignal>(svar => { mottatt = svar; });
  let skrevet = false;
  const venter = () => ({
    getSecret: (signal?: AbortSignal | null) => {
      assert(signal);
      mottatt(signal);
      return new Promise<null>(() => {});
    },
    setSecret: async () => { skrevet = true; },
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let status = "";
  const avvist = assert.rejects(hentApphvelv(mappe, konto, venter, async () => { throw new Error(); },
    (trinn, grunn) => { if (grunn) status = trinn + ": " + grunn; }),
    /Leiv får ikke åpnet nøkkellageret/);
  const signal = await spurt;
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(12_000);
  await avvist;
  assert.equal(status, "lese nøkkelringpost: tidsavbrudd");
  assert.equal(signal.aborted, true);
  assert.equal(skrevet, false);
  assert.equal(fs.existsSync(path.join(mappe, "apphvelv.bin")), false);
});
