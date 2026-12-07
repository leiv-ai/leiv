/**
 * Planlagte oppgaver før brukervilkårene er godtatt: planleggeren tar ikke låsen og planlegger ingenting, en kjøring som
 * likevel kommer i kø hoppes over, og loggen sier bare at oppgavene venter. Når vilkårene er godtatt, fortsetter den selv.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-planlegger-"));
const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-planlegger-arbeid-"));
process.env.LEIV_HJEM = hjem;
process.env.LEIV_TIDSSONE = "Europe/Oslo";
delete process.env.LEIV_VILKAR;
after(() => {
  fs.rmSync(hjem, { recursive: true, force: true });
  fs.rmSync(mappe, { recursive: true, force: true });
});

const pl = await import("../src/planlegger/planlegger.ts");
const { lagreKonfig, standardKonfig } = await import("../src/konfig.ts");
const v = await import("../src/vilkar.ts");

async function ventPaa(f: () => boolean, ms = 3000) {
  const slutt = Date.now() + ms;
  while (!f()) {
    if (Date.now() > slutt) throw new Error("Tidsavbrudd");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("planlagte oppgaver venter på brukervilkårene og fortsetter av seg selv når de er godtatt", async () => {
  lagreKonfig({ ...standardKonfig(), arbeidsmappe: mappe });
  const o = pl.opprettOppgave({ navn: "Morgenrapport", oppdrag: "Lag en rapport.", arbeidsmappe: mappe, tidsplan: { type: "ukentlig", klokkeslett: "07:30", dager: [1, 2, 3, 4, 5] } });
  const kjort: string[] = [];
  const logg: string[] = [];
  const forrigeLogg = console.log;
  console.log = (...a: unknown[]) => void logg.push(a.map(String).join(" "));
  const planlegger = new pl.Planlegger({
    kjor: async (oppgave) => {
      kjort.push(oppgave.navn);
      return { oktId: "okt-1", sammendrag: "Ferdig." };
    },
    varsle: () => {},
    hendelse: () => {},
    sjekkIntervallMs: 20,
  });
  try {
    assert.equal(planlegger.start(), false, "tar ikke låsen før vilkårene er godtatt");
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(planlegger.status().aktiv, false);
    assert.deepEqual(logg, [pl.VENTER_PA_VILKAR], "meldes én gang, uten navn på oppgaver");
    assert.doesNotMatch(logg.join("\n"), /Morgenrapport|Lag en rapport/);

    // En kjøring som likevel kommer i kø, hoppes over.
    const k = planlegger.kjorNaa(o.id);
    await ventPaa(() => pl.hentKjoring(k.id)?.status === "hoppet-over");
    assert.equal(pl.hentKjoring(k.id)?.feil, pl.HOPPET_OVER_VILKAR);
    assert.deepEqual(kjort, []);
    assert.equal(pl.hentOppgave(o.id)?.sistKjort, undefined);

    // Godtatt: planleggeren tar låsen ved neste sjekk, og kjøringer går som vanlig.
    v.godtaVilkar();
    await ventPaa(() => planlegger.status().aktiv);
    planlegger.kjorNaa(o.id);
    await ventPaa(() => kjort.length === 1);
    assert.deepEqual(kjort, ["Morgenrapport"]);
    assert.equal(logg.length, 1);
  } finally {
    planlegger.stopp();
    console.log = forrigeLogg;
  }
});

test("vekk() fortsetter med en gang, uten å vente på neste sjekk", async () => {
  let godtatt = false;
  const planlegger = new pl.Planlegger({
    kjor: async () => ({ oktId: "okt-1", sammendrag: "Ferdig." }),
    varsle: () => {},
    hendelse: () => {},
    sjekkIntervallMs: 20_000,
    vilkarGodtatt: () => godtatt,
  });
  const forrigeLogg = console.log;
  console.log = () => {};
  try {
    assert.equal(planlegger.start(), false);
    planlegger.vekk();
    assert.equal(planlegger.status().aktiv, false);
    godtatt = true;
    planlegger.vekk();
    assert.equal(planlegger.status().aktiv, true);
  } finally {
    planlegger.stopp();
    console.log = forrigeLogg;
  }
});
