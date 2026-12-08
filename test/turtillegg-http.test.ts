import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { klargjorChatgptprove } from "../app/royk-chatgpt.mjs";
import type { Hendelse } from "../src/agent/typer.ts";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

async function* hendelser(svar: Response): AsyncGenerator<Hendelse> {
  assert.equal(svar.status, 200);
  let rest = "";
  const leser = svar.body!.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await leser.read();
      if (done) return;
      const linjer = (rest + value).split("\n");
      rest = linjer.pop()!;
      for (const linje of linjer) if (linje.startsWith("data: ")) yield JSON.parse(linje.slice(6));
    }
  } finally {
    await leser.cancel();
  }
}

async function ventPa<T extends Hendelse["type"]>(strom: AsyncGenerator<Hendelse>, type: T): Promise<Extract<Hendelse, { type: T }>> {
  for (;;) {
    const { value, done } = await strom.next();
    assert.ok(!done, `Strømmen sluttet før ${type}.`);
    if (value.type === type) return value as Extract<Hendelse, { type: T }>;
    assert.notEqual(value.type, "feil", value.type === "feil" ? value.melding : "");
  }
}

test("en beskjed i en ChatGPT-oppgave sendes etter verktøysvaret og kan følges fra to vinduer", { timeout: 60_000, skip: process.platform === "win32" }, async t => {
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-turtillegg-http-")));
  const profil = path.join(rot, "profil");
  const arbeid = path.join(rot, "arbeid");
  fs.mkdirSync(profil);
  fs.mkdirSync(arbeid);
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  klargjorChatgptprove(rot, process.env);
  process.env.LEIV_HJEM = profil;
  process.env.USERPROFILE = process.env.HOME;
  const turlogg = path.join(rot, "testtur.jsonl"), verktoyport = path.join(rot, "ferdig");
  fs.writeFileSync(process.env.FALSK_TILSTAND!, JSON.stringify({ status: "chatgpt", turtillegg: true, turlogg, verktoyport }));
  fs.writeFileSync(path.join(profil, "konfig.json"), JSON.stringify({
    arbeidsmappe: arbeid, oppsettFullfort: true, autoVask: false, modellkatalog: { offentligeOppslag: false }, agenter: { autoOppdater: false },
  }));
  const { startServer } = await import("../src/server.ts");
  const portvakt = net.createServer();
  await new Promise<void>(ok => portvakt.listen(0, "127.0.0.1", ok));
  const port = (portvakt.address() as net.AddressInfo).port;
  await new Promise<void>(ok => portvakt.close(() => ok()));
  const server = await startServer({ port, planlegger: false });
  const kontroll = new AbortController();
  t.signal.addEventListener("abort", () => kontroll.abort(), { once: true });
  const kall = (sti: string, kropp?: unknown, signal = kontroll.signal) => fetch(server.url + "/api" + sti, {
    headers: { "content-type": "application/json", "x-leiv-token": server.token }, signal,
    ...(kropp === undefined ? {} : { method: "POST", body: JSON.stringify(kropp) }),
  });
  try {
    const konfig = await (await kall("/modeller", { navn: "Prøvemodell", type: "codex", modell: "gpt-5.5" })).json();
    const modellId = konfig.modeller.find((m: { navn: string }) => m.navn === "Prøvemodell").id;
    const ny = async () => (await (await kall("/okter", { arbeidsmappe: arbeid, modellId, tilgang: "spor-forst" })).json()).id;
    const okt = "/okter/" + await ny();
    const annen = "/okter/" + await ny();
    const strom = hendelser(await kall(okt + "/melding", { tekst: "Skriv en pakkeliste.", innlimt: false }));
    const { turId } = await ventPa(strom, "tillegg_klart");
    assert.ok(turId);
    await ventPa(strom, "verktoy_start");
    const folger = hendelser(await kall(okt + "/hendelser"));
    assert.equal((await ventPa(folger, "tillegg_klart")).turId, turId);
    const beskjed = { turId, id: randomUUID(), tekst: "Husk varm drikke.", innlimt: false };
    assert.equal((await kall(annen + "/tillegg", beskjed)).status, 409);
    assert.equal((await kall(okt + "/tillegg", { ...beskjed, modellId: "annen" })).status, 400);
    const kropp = { ...beskjed, tekst: "Fødselsnummer: 12345678901. " + beskjed.tekst };
    const svar = kall(okt + "/tillegg", kropp);
    const kort = await ventPa(strom, "godkjenning");
    assert.equal(kort.input.kilde, "beskjed");
    assert.equal(kort.input.mottaker, "OpenAI");
    assert.equal((await kall("/godkjenning/" + kort.id, { svar: "ja" })).status, 200);
    await ventPa(strom, "godkjenning_besvart");
    const lesLogg = () => fs.readFileSync(turlogg, "utf8").trim().split("\n").map(s => JSON.parse(s));
    assert.equal(lesLogg().length, 1);
    fs.writeFileSync(verktoyport, "ferdig");
    const levert = await svar;
    assert.equal(levert.status, 200);
    const { melding } = await levert.json();
    assert.equal(melding.tilleggsId, beskjed.id);
    assert.equal((await ventPa(folger, "tillegg")).melding.tilleggsId, beskjed.id);
    await ventPa(strom, "ferdig");
    await ventPa(folger, "ferdig");
    await Promise.all([strom.return(undefined), folger.return(undefined)]);
    const lagret = await (await kall(okt)).json();
    assert.deepEqual(lagret.meldinger.map((m: { rolle: string }) => m.rolle), ["bruker", "assistent", "bruker", "assistent"]);
    assert.equal(lagret.meldinger[1].blokker[0].tekst, "Jeg har begynt.");
    assert.equal(lagret.meldinger[1].blokker.at(-1).type, "verktoyresultat");
    assert.equal(lagret.meldinger[2].tilleggsId, beskjed.id);
    assert.equal(lagret.meldinger[3].blokker[0].tekst, "Jeg tok med beskjeden.");
    assert.equal(lagret.aktiv, false);
    assert.equal((await kall(okt + "/tillegg", beskjed)).status, 409);
    const logg = lesLogg();
    assert.deepEqual(logg.map(l => l.hendelse ?? l.fortsetter), [false, "avbrutt", true]);
    assert.deepEqual(logg[2].profil, logg[0].profil);
    assert.equal(logg[2].beskjed, kropp.tekst);
    // Den første oppgaven i det andre vinduet er fortsatt hos ChatGPT. Et bytte til lokal modell
    // mens personvernkortet venter, må avlyse beskjeden før Codex rekker å motta den.
    const lokal = await (await kall("/modeller", { navn: "Lokal prøve", type: "ollama", modell: "prove" })).json();
    const lokalId = lokal.modeller.find((m: { navn: string }) => m.navn === "Lokal prøve").id;
    const nyStrom = hendelser(await kall(annen + "/melding", { tekst: "Begynn på et nytt utkast." }));
    const nyTur = await ventPa(nyStrom, "tillegg_klart");
    const ventende = kall(annen + "/tillegg", { ...kropp, id: randomUUID(), turId: nyTur.turId });
    const nyttKort = await ventPa(nyStrom, "godkjenning");
    const byttet = await fetch(server.url + "/api" + annen, {
      method: "PATCH", headers: { "content-type": "application/json", "x-leiv-token": server.token },
      body: JSON.stringify({ modellId: lokalId }), signal: kontroll.signal,
    });
    assert.equal(byttet.status, 200);
    assert.equal((await ventende).status, 409);
    assert.equal((await kall("/godkjenning/" + nyttKort.id, { svar: "ja" })).status, 404);
    assert.equal((await kall(annen + "/avbryt", {})).status, 200);
    await ventPa(nyStrom, "ferdig");
    await nyStrom.return(undefined);
    const etterBytte = await (await kall(annen)).json();
    assert.equal(etterBytte.modellId, lokalId);
    assert.ok(!etterBytte.meldinger.some((m: { underveis?: boolean }) => m.underveis));
    assert.equal(lesLogg().filter(l => l.fortsetter).length, 1);

    async function nyOppgave(oppdrag: string, valg: Record<string, unknown>) {
      fs.writeFileSync(process.env.FALSK_TILSTAND!, JSON.stringify({ status: "chatgpt", turtillegg: true, turlogg, ...valg }));
      const sti = "/okter/" + await ny();
      const strom = hendelser(await kall(sti + "/melding", { tekst: oppdrag }));
      const { turId } = await ventPa(strom, "tillegg_klart");
      await ventPa(strom, "tekst");
      const leggTil = () => kall(sti + "/tillegg", { turId, id: randomUUID(), tekst: "Bruk korte avsnitt." });
      return { sti, strom, leggTil };
    }

    await t.test("avvist kontroll før pausen lar originaloppgaven fullføre", async () => {
      const fullforPort = path.join(rot, "fullfor-opprinnelig");
      const { sti, strom, leggTil } = await nyOppgave("Skriv første utkast.", { fullforPort });
      const beskyttet = path.join(arbeid, ".env");
      fs.writeFileSync(beskyttet, "");
      try {
        const avslag = await leggTil();
        assert.equal(avslag.status, 409);
        assert.match((await avslag.json()).feil, /prosjektmappen inneholder en fil eller mappe som Leiv beskytter/i);
        assert.equal((await (await kall(sti)).json()).aktiv, true);
      } finally {
        fs.unlinkSync(beskyttet);
        fs.writeFileSync(fullforPort, "fortsett");
      }
      await ventPa(strom, "ferdig");
      await strom.return(undefined);
      const ferdig = await (await kall(sti)).json();
      assert.equal(ferdig.feil, undefined);
      assert.equal(ferdig.meldinger.length, 2);
      assert.equal(ferdig.meldinger[1].blokker.at(-1).tekst, "Det første oppdraget er ferdig.");
    });

    await t.test("mislykket fortsettelse beholder oppdrag og delvis svar og viser årsaken", async () => {
      const { sti, strom, leggTil } = await nyOppgave("Skriv andre utkast.", { fortsettelsesfeil: "Not logged in" });
      const avslag = await leggTil();
      assert.equal(avslag.status, 409);
      assert.match((await avslag.json()).feil, /ikke logget inn med ChatGPT/i);
      const feil = await ventPa(strom, "feil");
      assert.equal(feil.kode, "ikke-innlogget");
      await strom.return(undefined);
      const ferdig = await (await kall(sti)).json();
      assert.deepEqual(ferdig.meldinger.map((m: { blokker: { tekst?: string }[] }) => m.blokker[0].tekst), ["Skriv andre utkast.", "Jeg har begynt."]);
      assert.match(ferdig.feil.melding, /ikke logget inn med ChatGPT/i);
    });

    await t.test("Stopp stanser den aktive fortsettelsen etter en bekreftet beskjed", async () => {
      const { sti, strom, leggTil } = await nyOppgave("Skriv tredje utkast.", { ventEtterBeskjed: true });
      const fra = lesLogg().length;
      assert.equal((await leggTil()).status, 200);
      await ventPa(strom, "tillegg");
      await ventPa(strom, "tekst");
      assert.equal((await kall(sti + "/avbryt", {})).status, 200);
      await ventPa(strom, "ferdig");
      await strom.return(undefined);
      const ferdig = await (await kall(sti)).json();
      assert.equal(ferdig.aktiv, false);
      assert.equal(ferdig.meldinger.at(-1).avbrutt, true);
      assert.deepEqual(lesLogg().slice(fra).map(l => l.hendelse ?? l.fortsetter), ["avbrutt", true, "stoppet"]);
    });
  } finally {
    kontroll.abort();
    await server.stopp();
  }
});
