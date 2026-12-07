import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Hendelse } from "../src/agent/typer.ts";
import type { Personvernvalg } from "../src/agent/personvern.ts";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-beskjed-"));
process.env.LEIV_HJEM = path.join(rot, "profil");
after(() => fs.rmSync(rot, { recursive: true, force: true }));
const { Turtillegg } = await import("../src/agent/turtillegg.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { stier } = await import("../src/stier.ts");
const { nyMinnetilstand } = await import("../src/minne.ts");
const { lagPersonvernvakt } = await import("../src/agent/personvern.ts");

function prove(spor: Personvernvalg["spor"] = async () => false) {
  const okt = nyOkt({ arbeidsmappe: rot, tilgang: "spor-forst", modellId: "prove" });
  const hendelser: Hendelse[] = [];
  const minne = nyMinnetilstand();
  const emit = (h: Hendelse) => { hendelser.push(h); };
  const vakt = lagPersonvernvakt({ okt, mottaker: "OpenAI", planlagt: false, lokalModell: false, emit, spor });
  return { okt, hendelser, minne, vakt, kanal: new Turtillegg(okt, minne, emit) };
}

test("bekreftede beskjeder følger oppdraget i rekkefølge og lagres én gang", async () => {
  const { kanal, vakt, okt, hendelser, minne } = prove();
  const sendt: string[] = [];
  const start = Promise.withResolvers<void>();
  const bekreft = Promise.withResolvers<void>();
  kanal.registrer(async tekst => {
    sendt.push(tekst);
    if (sendt.length === 1) {
      start.resolve();
      await bekreft.promise;
      return { forrigeBlokker: [{ type: "tekst", tekst: "Det første utkastet." }] };
    }
  }, vakt, "prove", () => true);
  const en = { id: randomUUID(), turId: kanal.turId, tekst: "Ta med støvler.", innlimt: false };
  const to = { id: randomUUID(), turId: kanal.turId, tekst: "Pakk en lue.", innlimt: true };
  const forst = kanal.motta(en);
  const gjentatt = kanal.motta(en);
  const andre = kanal.motta(to);
  await start.promise;
  assert.deepEqual(sendt, [en.tekst]);
  assert.equal(okt.meldinger.length, 0);
  bekreft.resolve();
  assert.deepEqual(await forst, await gjentatt);
  const siste = await andre;
  assert.equal(siste.innlimt, true);
  assert.equal(minne.utenfra, true);
  assert.deepEqual(sendt, [en.tekst, to.tekst]);
  assert.deepEqual(hentOkt(okt.id)?.meldinger.map(m => m.blokker[0]), [
    { type: "tekst", tekst: "Det første utkastet." }, { type: "tekst", tekst: en.tekst }, { type: "tekst", tekst: to.tekst },
  ]);
  assert.equal(hendelser.filter(h => h.type === "tillegg").length, 2);
  assert.equal((await kanal.motta(to)).tilleggsId, to.id);
  await assert.rejects(kanal.motta({ ...to, tekst: "Endret tekst." }), /endret/);
  await kanal.avslutt();
  assert.equal(kanal.turId, null);
});

test("bare tekst til den valgte, aktive turen når senderen", async () => {
  const { kanal, vakt, okt, hendelser } = prove();
  const annen = prove();
  const sendt: string[] = [];
  let gyldig = true;
  kanal.registrer(async tekst => { sendt.push(tekst); }, vakt, "prove", () => gyldig);
  annen.kanal.registrer(async () => { throw Error("Skal ikke motta beskjed."); }, annen.vakt, "prove", () => true);
  const beskjed = { turId: kanal.turId, id: randomUUID(), tekst: "passord=LeivProeve451f" };
  await assert.rejects(annen.kanal.motta(beskjed), /kan ikke ta imot/);
  await assert.rejects(kanal.motta({ ...beskjed, tilgang: "full" }), /uten vedlegg eller andre valg/);
  const bekreftet = await kanal.motta(beskjed);
  assert.equal(sendt.length, 1);
  assert.ok(!JSON.stringify([bekreftet, sendt, hendelser, hentOkt(okt.id)]).includes("LeivProeve451f"));
  gyldig = false;
  await assert.rejects(kanal.motta({ ...beskjed, id: randomUUID() }), /kan ikke ta imot/);
  assert.equal(sendt.length, 1);
});

test("personvernkortet holder beskjeden tilbake ved avslag og ved avsluttet oppgave", async () => {
  const tekst = "Fødselsnummer: 12345678901";
  for (const valg of ["avslag", "tillat", "ferdig"] as const) {
    const vist = Promise.withResolvers<void>();
    const { kanal, vakt, okt } = prove(async (input, _, signal) => {
      assert.equal(input.kilde, "beskjed");
      assert.equal(input.mottaker, "OpenAI");
      assert.ok(!JSON.stringify(input).includes(tekst));
      vist.resolve();
      if (valg !== "ferdig") return valg === "tillat";
      return new Promise(resolve => signal!.addEventListener("abort", () => resolve(false), { once: true }));
    });
    const sendt: string[] = [];
    kanal.registrer(async t => { sendt.push(t); }, vakt, "prove", () => true);
    const svar = kanal.motta({ id: randomUUID(), turId: kanal.turId, tekst });
    await vist.promise;
    if (valg === "ferdig") await kanal.avslutt();
    if (valg === "tillat") await svar;
    else await assert.rejects(svar, /holdt tilbake|kan ikke ta imot/);
    assert.deepEqual(sendt, valg === "tillat" ? [tekst] : []);
    assert.equal(okt.meldinger.length, sendt.length);
  }
});

test("en avbrutt levering og ventende beskjeder flyttes aldri til en ny tur", async () => {
  const { kanal, vakt, okt } = prove();
  const starter = Promise.withResolvers<void>();
  const sendt: string[] = [];
  kanal.registrer(async (tekst, signal) => {
    sendt.push(tekst);
    starter.resolve();
    await new Promise<void>((_, avvis) => signal.addEventListener("abort", () => avvis(new Error("Stoppet.")), { once: true }));
  }, vakt, "prove", () => true);
  const beskjed = { id: randomUUID(), turId: kanal.turId, tekst: "Ta en pause." };
  const svar = Promise.allSettled([kanal.motta(beskjed), kanal.motta({ ...beskjed, id: randomUUID(), tekst: "Bruk to avsnitt." })]);
  await starter.promise;
  await kanal.avslutt();
  assert.deepEqual((await svar).map(r => r.status), ["rejected", "rejected"]);
  assert.deepEqual(sendt, [beskjed.tekst]);
  assert.equal(okt.meldinger.length, 0);
});

test("etter avslag kan brukeren endre beskjeden og sende den på nytt", async () => {
  let kort = 0;
  const { kanal, vakt, okt } = prove(async () => { kort++; return false; });
  const sendt: string[] = [];
  kanal.registrer(async tekst => { sendt.push(tekst); }, vakt, "prove", () => true);
  const forslag = { id: randomUUID(), turId: kanal.turId, tekst: "Fødselsnummer: 12345678901" };
  await assert.rejects(kanal.motta(forslag), /holdt tilbake/);
  await assert.rejects(kanal.motta(forslag), /holdt tilbake/);
  assert.equal(kort, 1);
  const endret = { ...forslag, id: randomUUID(), tekst: "Bruk bare overskriften." };
  await kanal.motta(endret);
  assert.deepEqual(sendt, [endret.tekst]);
  assert.deepEqual(okt.meldinger.map(m => m.tilleggsId), [endret.id]);
});

test("en lagringsfeil etter bekreftelsen gir riktig beskjed uten ny levering", async () => {
  const { kanal, vakt, okt } = prove();
  let levert = 0;
  kanal.registrer(async () => { levert++; }, vakt, "prove", () => true);
  const fil = path.join(stier.okter, okt.id + ".json");
  fs.mkdirSync(stier.okter, { recursive: true });
  if (fs.existsSync(fil)) fs.renameSync(fil, fil + ".for");
  fs.mkdirSync(fil);
  const kropp = { id: randomUUID(), turId: kanal.turId, tekst: "Oppgi ukedagen." };
  await assert.rejects(kanal.motta(kropp), /ChatGPT mottok beskjeden/);
  await assert.rejects(kanal.motta(kropp), /ChatGPT mottok beskjeden/);
  assert.equal(levert, 1);
});
