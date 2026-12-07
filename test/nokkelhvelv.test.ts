import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { randomBytes } from "node:crypto";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hvelv-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));
const { beskyttTidligereNokler, lesBeskyttet } = await import("../src/nokkelhvelv.ts");
const { hentLagretNokkel, lagreNokler, slettNokkel } = await import("../src/konfig.ts");
const { skrivTilgangsnokkel, lesTilgangsnokkel, nokkelfil } = await import("../src/tilgang.ts");
const { kjenteHemmeligheter } = await import("../src/agent/hemmeligheter.ts");
const fil = path.join(hjem, "nokler.json");

test("en snarvei til en annen mappe stopper oppgraderingen før noen filer endres", async () => {
  const annen = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hvelv-nabo-"));
  const tmp = path.dirname(nokkelfil(6001));
  const markor = path.join(annen, "nokkel-6001");
  const tidligere = JSON.stringify({ eksempel: "bare til testen" });
  fs.writeFileSync(fil, tidligere);
  fs.writeFileSync(markor, "prøvefil");
  fs.symlinkSync(annen, tmp, process.platform === "win32" ? "junction" : "dir");
  try {
    await assert.rejects(beskyttTidligereNokler, /vanlig mappe/);
    assert.equal(fs.readFileSync(fil, "utf8"), tidligere);
    assert.equal(fs.readFileSync(markor, "utf8"), "prøvefil");
    assert.equal(fs.existsSync(path.join(hjem, "nokkelring.id")), false);
  } finally {
    fs.unlinkSync(tmp);
    fs.rmSync(annen, { recursive: true, force: true });
  }
});

test("et låst systemlager lar en eldre nøkkelfil ligge urørt, og neste forsøk kan fortsette", async (t) => {
  const { createRequire } = await import("node:module");
  const { Entry } = createRequire(import.meta.url)("@napi-rs/keyring") as typeof import("@napi-rs/keyring");
  const lagring = t.mock.method(Entry.prototype, "setSecret", () => { throw new Error("Stengt testlager"); });
  const tidligere = JSON.stringify({ eksempel: "kun for prøven" });
  fs.writeFileSync(fil, tidligere, { mode: 0o600 });
  await assert.rejects(beskyttTidligereNokler, /nøkkelringen/);
  assert.equal(fs.readFileSync(fil, "utf8"), tidligere);
  assert.ok(!fs.existsSync(path.join(hjem, "nokkelring.id")));
  lagring.mock.restore();
  await beskyttTidligereNokler();
  assert.equal(hentLagretNokkel("eksempel"), "kun for prøven");
  assert.ok(!fs.readFileSync(fil, "utf8").includes("kun for prøven"));
});

test("oppgraderingen venter på den eldre tjenesten og bevarer alle nøklene når den er avsluttet", async () => {
  const verdi = randomBytes(32).toString("hex");
  const token = randomBytes(24).toString("hex");
  const kopi = fil + ".odelagt-eksempel";
  const server = net.createServer(sokkel => sokkel.end());
  await new Promise<void>((svar, feil) => server.once("error", feil).listen(0, "127.0.0.1", svar));
  const { port } = server.address() as net.AddressInfo;
  const tidligere = JSON.stringify({ modell: verdi });
  fs.mkdirSync(path.dirname(nokkelfil(port)), { recursive: true });
  fs.writeFileSync(fil, tidligere);
  fs.writeFileSync(kopi, `{"modell":"${verdi}"`);
  fs.writeFileSync(nokkelfil(port), token);
  try {
    await assert.rejects(beskyttTidligereNokler, /Avslutt den eldre Leiv/);
    assert.throws(() => hentLagretNokkel("modell"), /oppgradere nøkkellageret/);
    assert.throws(() => lagreNokler({ annen: "prøve" }), /oppgradere nøkkellageret/);
    assert.equal(fs.readFileSync(fil, "utf8"), tidligere);
    assert.equal(fs.readFileSync(kopi, "utf8"), `{"modell":"${verdi}"`);
    assert.equal(fs.readFileSync(nokkelfil(port), "utf8"), token);
  } finally {
    await new Promise<void>((svar, feil) => server.close(e => e ? feil(e) : svar()));
  }
  await beskyttTidligereNokler();
  await beskyttTidligereNokler();
  assert.equal(hentLagretNokkel("modell"), verdi);
  assert.equal(lesTilgangsnokkel(port), token);
  assert.equal(lesBeskyttet(kopi), `{"modell":"${verdi}"`);
  for (const f of [fil, kopi, nokkelfil(port)]) {
    const lagret = fs.readFileSync(f, "utf8");
    assert.ok(!lagret.includes(verdi) && !lagret.includes(token));
  }
  assert.ok(kjenteHemmeligheter().includes(verdi));
  slettNokkel("modell");
  assert.equal(hentLagretNokkel("modell"), undefined);
  assert.ok(!fs.existsSync(kopi));
});

test("en beskyttet fil er bundet til bruksområdet, og et endret lager kan ikke overskrives", () => {
  lagreNokler({ oppgave: "kun-eksempel" });
  skrivTilgangsnokkel(6001, randomBytes(24).toString("hex"));
  fs.copyFileSync(nokkelfil(6001), nokkelfil(6002));
  assert.equal(lesTilgangsnokkel(6002), null);
  const endret = fs.readFileSync(fil, "utf8").slice(0, -8);
  fs.writeFileSync(fil, endret);
  assert.throws(() => lagreNokler({ annen: "eksempel-to" }), /ikke lese/);
  assert.equal(fs.readFileSync(fil, "utf8"), endret);
});


test("et profilbytte etter import stopper nøkkellagring i begge mapper", () => {
  const ny = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-hvelv-andre-"));
  const forrige = process.env.LEIV_HJEM!;
  const opprinnelig = fs.readFileSync(fil);
  try {
    process.env.LEIV_HJEM = ny;
    assert.throws(() => lagreNokler({ eksempel: "prøve" }), /Datamappen er endret/);
    assert.deepEqual(fs.readFileSync(fil), opprinnelig);
    assert.deepEqual(fs.readdirSync(ny), []);
  } finally {
    process.env.LEIV_HJEM = forrige;
    fs.rmSync(ny, { recursive: true, force: true });
  }
});
