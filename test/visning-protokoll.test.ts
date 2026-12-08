/**
 * Meldingene mellom rammen og Leiv: `tolkFraRamme` for gyldige og
 * ugyldige meldinger, tellingen i Workeren med en falsk port, vakthunden med falske klokker, at Workeren bare sender
 * små, kontrollerte objekter, og at de to kopiene av protokoll.ts er like.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { tolkFraRamme, GRENSER, RAMME_SANDBOX, PROTOKOLLVERSJON } = await import("../src/visning/protokoll.ts");
const { lagRammevakt } = await import("../ui/src/visning/ramme.worker.ts");

test("de to kopiene av protokoll.ts er like fra «Felles» og ut", () => {
  const felles = (fil: string) => {
    const t = fs.readFileSync(path.join(import.meta.dirname, "..", fil), "utf8").replace(/\r\n/g, "\n");
    const i = t.indexOf("/* ---- Felles ---- */");
    assert.ok(i >= 0, fil);
    return t.slice(i);
  };
  assert.equal(felles("ui/src/visning/protokoll.ts"), felles("src/visning/protokoll.ts"));
  assert.equal(RAMME_SANDBOX, "allow-scripts");
  assert.equal(PROTOKOLLVERSJON, 1);
});

test("tolkFraRamme godtar de seks meldingene og lager nye objekter", () => {
  assert.deepEqual(tolkFraRamme({ type: "klar", versjon: 1, art: "figur", ekstra: 1 }), { type: "klar", versjon: 1, art: "figur" });
  assert.deepEqual(tolkFraRamme({ type: "hoyde", px: 333.4 }), { type: "hoyde", px: 333 });
  assert.deepEqual(tolkFraRamme({ type: "hoyde", px: 10 }), { type: "hoyde", px: GRENSER.hoydeMin });
  assert.deepEqual(tolkFraRamme({ type: "livstegn" }), { type: "livstegn" });
  const p = tolkFraRamme({ type: "parametre", verdier: { meny: "Årlig vekst (%)", n: 2, b: true, x: null } });
  assert.deepEqual({ ...(p as { verdier: object }).verdier }, { meny: "Årlig vekst (%)", n: 2, b: true, x: null });
  assert.equal(Object.getPrototypeOf((p as { verdier: object }).verdier), null);
  assert.deepEqual(tolkFraRamme({ type: "feil", melding: "x".repeat(1000) }), { type: "feil", melding: "x".repeat(GRENSER.tekstMaks) });
  assert.deepEqual(tolkFraRamme({ type: "sperret", direktiv: "connect-src" }), { type: "sperret", direktiv: "connect-src" });
});

test("tolkFraRamme avviser feil type, for høy, for mange nøkler, objekter som verdier og getters", () => {
  const ugyldige: unknown[] = [
    null, "leiv-kanal", 1, [], new Date(), { type: "ukjent" }, { type: "klar", versjon: 2, art: "figur" }, { type: "klar", versjon: 1, art: "app" },
    { type: "hoyde", px: GRENSER.hoydeMaks + 1 }, { type: "hoyde", px: -1 }, { type: "hoyde", px: Infinity }, { type: "hoyde", px: "100" },
    { type: "parametre", verdier: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`p${i}`, i])) },
    { type: "parametre", verdier: { p: { a: 1 } } }, { type: "parametre", verdier: { p: [1] } }, { type: "parametre", verdier: { p: "x".repeat(201) } },
    { type: "parametre", verdier: { ["k".repeat(65)]: 1 } }, { type: "parametre", verdier: { p: NaN } }, { type: "parametre", verdier: [] },
    { type: "feil", melding: 1 }, { type: "sperret", direktiv: "x".repeat(65) },
  ];
  for (const u of ugyldige) assert.equal(tolkFraRamme(u), null, JSON.stringify(u));
  const getter = { get type() { return "livstegn"; } };
  assert.equal(tolkFraRamme(getter), null, "getters leses ikke");
  const verdiGetter = { type: "parametre", verdier: Object.defineProperty({}, "p", { get: () => 1, enumerable: true }) };
  assert.equal(tolkFraRamme(verdiGetter), null);
  class Annen { type = "livstegn"; }
  assert.equal(tolkFraRamme(new Annen()), null, "bare vanlige objekter");
});

function falskKlokke() {
  let naa = 0;
  let neste = 1;
  const tidtakere = new Map<number, { tid: number; f: () => void }>();
  return {
    naa: () => naa,
    setTimeout: (f: () => void, ms: number) => {
      const id = neste++;
      tidtakere.set(id, { tid: naa + ms, f });
      return id;
    },
    clearTimeout: (id: unknown) => void tidtakere.delete(id as number),
    gaa(ms: number) {
      const slutt = naa + ms;
      for (;;) {
        const forste = [...tidtakere.entries()].filter(([, t]) => t.tid <= slutt).sort((a, b) => a[1].tid - b[1].tid)[0];
        if (!forste) break;
        tidtakere.delete(forste[0]);
        naa = forste[1].tid;
        forste[1].f();
      }
      naa = slutt;
    },
  };
}
function falskPort() {
  const sendt: unknown[] = [];
  const port = { onmessage: null as ((e: { data: unknown }) => void) | null, onmessageerror: null as unknown, lukket: false, postMessage: (m: unknown) => sendt.push(m), close() { this.lukket = true; }, start() {} };
  return { port, sendt, send: (data: unknown) => port.onmessage?.({ data }) };
}

test("Workeren: vakthunden stopper en ramme uten klar innen 10 s, eller uten livstegn i 5 s", () => {
  const ut: any[] = [];
  const k = falskKlokke();
  const vakt = lagRammevakt((m) => ut.push(m), k);
  const a = falskPort();
  vakt.fraHovedtraad({ type: "ny", id: "a", port: a.port });
  k.gaa(9_999);
  assert.deepEqual(ut, []);
  k.gaa(2);
  assert.deepEqual(ut, [{ id: "a", type: "stopp", grunn: "svarer-ikke" }]);
  assert.ok(a.port.lukket);
  ut.length = 0;
  const b = falskPort();
  vakt.fraHovedtraad({ type: "ny", id: "b", port: b.port });
  b.send({ type: "klar", versjon: 1, art: "figur" });
  assert.deepEqual(ut, [{ id: "b", type: "klar", art: "figur" }]);
  for (let i = 0; i < 5; i++) {
    k.gaa(4_000);
    b.send({ type: "livstegn" });
  }
  assert.equal(ut.length, 1, "livstegn holder den i live");
  k.gaa(5_001);
  assert.deepEqual(ut.at(-1), { id: "b", type: "stopp", grunn: "svarer-ikke" });
  assert.equal(vakt.antall(), 0);
});

test("Workeren: over 30 meldinger i sekundet eller en ugyldig melding fjerner rammen, og bare små objekter går videre", () => {
  const ut: any[] = [];
  const k = falskKlokke();
  const vakt = lagRammevakt((m) => ut.push(m), k);
  const a = falskPort();
  vakt.fraHovedtraad({ type: "ny", id: "a", port: a.port });
  a.send({ type: "klar", versjon: 1, art: "html" });
  for (let i = 0; i < 29; i++) a.send({ type: "livstegn" });
  assert.equal(ut.length, 1);
  a.send({ type: "livstegn" });
  assert.deepEqual(ut.at(-1), { id: "a", type: "stopp", grunn: "for-mange-meldinger" });
  const b = falskPort();
  vakt.fraHovedtraad({ type: "ny", id: "b", port: b.port });
  b.send({ type: "flom", s: "x".repeat(1000) });
  assert.deepEqual(ut.at(-1), { id: "b", type: "stopp", grunn: "ugyldig" });
  // Høyde høyst 10 i sekundet (den siste kommer i neste sekund), parametre etter 200 ms, sperret én gang.
  ut.length = 0;
  const c = falskPort();
  vakt.fraHovedtraad({ type: "ny", id: "c", port: c.port });
  c.send({ type: "klar", versjon: 1, art: "figur" });
  for (let i = 0; i < 15; i++) c.send({ type: "hoyde", px: 100 + i });
  assert.equal(ut.filter((m) => m.type === "hoyde").length, 10);
  k.gaa(1_000);
  assert.deepEqual(ut.filter((m) => m.type === "hoyde").at(-1), { id: "c", type: "hoyde", px: 114 });
  c.send({ type: "parametre", verdier: { meny: "a" } });
  c.send({ type: "parametre", verdier: { meny: "b" } });
  assert.equal(ut.filter((m) => m.type === "parametre").length, 0);
  k.gaa(200);
  assert.deepEqual(ut.filter((m) => m.type === "parametre"), [{ id: "c", type: "parametre", verdier: { meny: "b" } }]);
  c.send({ type: "sperret", direktiv: "connect-src" });
  c.send({ type: "sperret", direktiv: "img-src" });
  assert.equal(ut.filter((m) => m.type === "sperret").length, 1);
  for (const m of ut) assert.ok(JSON.stringify(m).length < 1_000, "små objekter");
  // Temaet går til rammen gjennom porten, og ingenting annet.
  vakt.fraHovedtraad({ type: "tema", id: "c", tema: "mork" });
  vakt.fraHovedtraad({ type: "tema", id: "c", tema: "rosa" });
  assert.deepEqual(c.sendt, [{ type: "tema", tema: "mork" }]);
  vakt.fraHovedtraad({ type: "fjern", id: "c" });
  assert.ok(c.port.lukket);
  assert.equal(vakt.antall(), 0);
});
