/**
 * Brukervilkårene i serveren: før gjeldende versjon er godtatt, virker bare rutene som trengs for å vise vilkårssiden.
 * Godkjenningen lagres i konfig.json, overlever «Kjør hele oppsettet» og må gis på nytt når versjonen endres.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-sperre-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(rot, "arbeid"));
const konfigfil = path.join(hjem, "konfig.json");
fs.writeFileSync(konfigfil, JSON.stringify({ arbeidsmappe: path.join(rot, "arbeid") }));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_SKRIVEBORD;
// Testene her gjelder selve sperren.
delete process.env.LEIV_VILKAR;
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const v = await import("../src/vilkar.ts");
const { startServer } = await import("../src/server.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

const lesKonfigfil = () => JSON.parse(fs.readFileSync(konfigfil, "utf8"));

test("hvitlisten: bare status, vilkårene, tilgangssjekken og det «leiv» trenger for å åpne arbeidsflaten", () => {
  const apen = (metode: string, sti: string) => v.apenForVilkar(metode, sti.split("/").filter(Boolean));
  for (const [metode, sti] of [
    ["GET", "/api/status"],
    ["GET", "/api/vilkar"],
    ["POST", "/api/vilkar"],
    ["GET", "/api/tilgang"],
    ["GET", "/api/leiv"],
    ["POST", "/api/engangskode"],
    ["GET", "/api/status/"],
  ]) assert.equal(apen(metode, sti), true, `${metode} ${sti}`);
  for (const [metode, sti] of [
    ["POST", "/api/status"],
    ["DELETE", "/api/vilkar"],
    ["PUT", "/api/vilkar"],
    ["GET", "/api/hendelser"],
    ["GET", "/api/okter"],
    ["POST", "/api/konfig"],
    ["GET", "/api/modellkatalog"],
    ["POST", "/api/intern/godkjenning"],
    ["GET", "/api/fil/abc/navn.txt"],
    ["GET", "/api/vilkar/mer"],
    ["GET", "/api"],
    ["GET", "/status"],
    ["get", "/api/status"],
  ]) assert.equal(apen(metode, sti), false, `${metode} ${sti}`);
});

test("LEIV_VILKAR teller bare fra kildekoden, aldri i et bygg", () => {
  const godtatt = { LEIV_VILKAR: "godtatt" };
  assert.equal(v.vilkarIMiljo(godtatt, false), true);
  assert.equal(v.vilkarIMiljo(godtatt, true), false);
  assert.equal(v.vilkarIMiljo({ LEIV_VILKAR: "ja" }, false), false);
  assert.equal(v.vilkarIMiljo({}, false), false);
  assert.equal(v.vilkarErGodtatt({}, godtatt, true), false);
  assert.equal(v.vilkarErGodtatt({ vilkar: { versjon: v.VILKAR_VERSJON, godtatt: "2026-12-05T10:00:00.000Z" } }, {}, true), true);
});

test("en ny versjon av vilkårene krever ny godkjenning", () => {
  assert.equal(v.vilkarGodtatt({ vilkar: { versjon: v.VILKAR_VERSJON, godtatt: "2026-12-05T10:00:00.000Z" } }), true);
  assert.equal(v.vilkarGodtatt({ vilkar: { versjon: "2020-01-01", godtatt: "2020-01-01T10:00:00.000Z" } }), false);
  assert.equal(v.vilkarGodtatt({}), false);
});

test("serveren: 403 før godkjenning, 409 for feil versjon, ingen sperre etter, og godkjenningen overlever «Kjør hele oppsettet»", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = async (metode: string, sti: string, kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, {
      method: metode,
      headers: { "x-leiv-token": leiv.token, ...(kropp ? { "content-type": "application/json" } : {}) },
      ...(kropp ? { body: JSON.stringify(kropp) } : {}),
    });
    return { status: r.status, data: (await r.json().catch(() => null)) as any };
  };
  try {
    // Uten nøkkel: fortsatt 401, ikke vilkårssvaret.
    assert.equal((await fetch(`${leiv.url}/api/okter`)).status, 401);

    for (const [metode, sti, kropp] of [
      ["GET", "/okter"],
      ["GET", "/prosjekter"],
      ["GET", "/hendelser"],
      ["GET", "/modellkatalog"],
      ["POST", "/konfig", { oppsettFullfort: true }],
      ["POST", "/okter", {}],
      ["GET", "/planlagte"],
      ["POST", "/intern/godkjenning", { okt: "x" }],
      ["GET", "/fil/abc/navn.txt"],
    ] as const) {
      const r = await api(metode, sti, kropp);
      assert.equal(r.status, 403, `${metode} ${sti}`);
      assert.deepEqual(r.data, { feil: v.VILKAR_MELDING, kode: v.VILKAR_KODE }, `${metode} ${sti}`);
    }

    const status = await api("GET", "/status");
    assert.equal(status.status, 200);
    assert.deepEqual(status.data.vilkar, { versjon: v.VILKAR_VERSJON, godtatt: false });
    assert.equal((await api("GET", "/tilgang")).status, 200);
    assert.equal((await api("GET", "/leiv")).status, 200);
    assert.equal((await api("POST", "/engangskode", {})).status, 200);

    const les = await api("GET", "/vilkar");
    assert.equal(les.status, 200);
    assert.equal(les.data.versjon, v.VILKAR_VERSJON);
    assert.equal(les.data.godtatt, false);
    assert.equal(les.data.godtattDato, undefined);
    assert.equal(les.data.tekst, v.lesVilkar());
    assert.ok(les.data.tekst.length > 100);

    for (const kropp of [{ versjon: "2020-01-01" }, {}, { versjon: 1 }]) {
      const feil = await api("POST", "/vilkar", kropp);
      assert.equal(feil.status, 409);
      assert.deepEqual(feil.data, { feil: "Vilkårene er endret. Les dem på nytt.", kode: "vilkar-versjon" });
    }
    assert.equal(lesKonfigfil().vilkar, undefined, "ingenting lagres ved feil versjon");

    const godta = await api("POST", "/vilkar", { versjon: v.VILKAR_VERSJON });
    assert.equal(godta.status, 200);
    assert.equal(godta.data.godtatt, true);
    assert.equal(godta.data.versjon, v.VILKAR_VERSJON);
    assert.ok(!Number.isNaN(Date.parse(godta.data.godtattDato)));
    assert.equal(lesKonfigfil().vilkar.versjon, v.VILKAR_VERSJON);
    assert.equal(lesKonfigfil().vilkar.godtatt, godta.data.godtattDato);

    assert.equal((await api("GET", "/okter")).status, 200);
    assert.equal((await api("GET", "/prosjekter")).status, 200);
    assert.deepEqual((await api("GET", "/status")).data.vilkar, { versjon: v.VILKAR_VERSJON, godtatt: true });

    // «Kjør hele oppsettet» nullstiller ikke godkjenningen.
    assert.equal((await api("POST", "/konfig", { oppsettFullfort: false })).status, 200);
    assert.equal(lesKonfigfil().oppsettFullfort, false);
    assert.equal(lesKonfigfil().vilkar.versjon, v.VILKAR_VERSJON);
    assert.equal((await api("GET", "/okter")).status, 200);
    assert.equal((await api("GET", "/vilkar")).data.godtatt, true);

    // En godkjenning av en eldre versjon gjelder ikke.
    fs.writeFileSync(konfigfil, JSON.stringify({ ...lesKonfigfil(), vilkar: { versjon: "2020-01-01", godtatt: "2020-01-01T10:00:00.000Z" } }));
    assert.equal((await api("GET", "/okter")).status, 403);
    assert.deepEqual((await api("GET", "/status")).data.vilkar, { versjon: v.VILKAR_VERSJON, godtatt: false });
    assert.equal((await api("GET", "/vilkar")).data.godtatt, false);
  } finally {
    await leiv.stopp();
  }
});
