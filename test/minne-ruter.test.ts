/**
 * Rutene for «Om meg» og minnet (src/minne-ruter.ts) mot en ekte Leiv-server på en ledig port med egen datamappe:
 * nøkkelkravet, feil uten verdien, «Glem alt», gjenoppretting, forslag, plass og merknader i samtalen. Ingen nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import { lagFodselsnummer, lagMiljo } from "./fikstur/minne-hjelp.ts";

const { rot, arbeid } = lagMiljo("minne-ruter");
const minne = await import("../src/minne.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");
const { startServer } = await import("../src/server.ts");
type Minne = import("../src/minne.ts").Minne;

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = arbeid;
  });
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
});
after(async () => {
  await leiv?.stopp();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function kall(metode: string, sti: string, kropp?: unknown, nokkel: string | null = leiv.token) {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { ...(nokkel !== null ? { "x-leiv-token": nokkel } : {}), ...(kropp !== undefined ? { "content-type": "application/json" } : {}) },
    ...(kropp !== undefined ? { body: JSON.stringify(kropp) } : {}),
  });
  const tekst = await r.text();
  return { status: r.status, tekst, data: (tekst ? JSON.parse(tekst) : {}) as Record<string, any> };
}

test("rutene krever nøkkelen; en ukjent nøkkel gir 401; den interne ruten godtar ikke hovednøkkelen", async () => {
  assert.equal((await kall("GET", "/minne", undefined, null)).status, 401);
  assert.equal((await kall("GET", "/minne", undefined, "feil-nokkel")).status, 401);
  const ok = await kall("GET", "/minne");
  assert.equal(ok.status, 200);
  assert.equal(ok.data.laering, "spor");
  assert.equal(ok.data.omMegPa, true);
  assert.deepEqual(ok.data.minner, []);
  assert.equal(ok.data.grenser.aktiveAlle, 50);
  assert.equal(ok.data.mottaker.lokal, true);
  const intern = await kall("POST", "/intern/minne", { okt: "x", handling: "husk", input: { tekst: "Vil ha korte svar her." } });
  assert.equal(intern.status, 403);
  assert.equal((await kall("POST", "/intern/minne", { okt: "x", handling: "husk", input: {} }, "feil-nokkel")).status, 401);
  // Det finnes ingen intern rute som lister minner.
  assert.equal((await kall("GET", "/intern/minne")).status, 404);
});

test("«Om meg»: passord og fødselsnummer gir 400 med feltnavnet og uten verdien; lagring øker brukerversjonen", async () => {
  const passord = ["Fjord", "vik#", "2026"].join("");
  const r1 = await kall("PUT", "/minne/om-meg", { navn: "Kari", annet: `passordet mitt er ${passord}` });
  assert.equal(r1.status, 400);
  assert.equal(r1.data.felt, "annet");
  assert.ok(!r1.tekst.includes(passord));
  const fnr = lagFodselsnummer();
  const r2 = await kall("PUT", "/minne/om-meg", { jobb: `Fødselsnummer ${fnr}` });
  assert.equal(r2.status, 400);
  assert.equal(r2.data.felt, "jobb");
  assert.ok(!r2.tekst.includes(fnr));
  const for_ = minne.lesMinne().brukerversjon;
  const r3 = await kall("PUT", "/minne/om-meg", { navn: "Kari", jobb: "Saksbehandler", erfaringKi: "lite" });
  assert.equal(r3.status, 200);
  assert.equal(r3.data.omMeg.navn, "Kari");
  assert.equal(minne.lesMinne().brukerversjon, for_ + 1);
  // Bryterne.
  assert.equal((await kall("PATCH", "/minne/innstillinger", { laering: "ja" })).status, 400);
  assert.deepEqual((await kall("PATCH", "/minne/innstillinger", { laering: "pa", omMegPa: false })).data, { laering: "pa", omMegPa: false });
  await kall("PATCH", "/minne/innstillinger", { omMegPa: true });
});

test("legg til, slett og gjenopprett gir samme minne tilbake; brukeren får lagre lenker, men ikke nøkler", async () => {
  const lagt = await kall("POST", "/minne", { tekst: "Leser regelverket på lovdata.no først." });
  assert.equal(lagt.status, 200);
  assert.equal(lagt.data.kilde, "bruker");
  const nokkel = ["gh", "p_", "R8t2Y4u6I8o1P3a5S7d9F2g4H6j8K1l3Z5x7"].join("");
  const avvist = await kall("POST", "/minne", { tekst: `Nøkkelen min er ${nokkel}` });
  assert.equal(avvist.status, 400);
  assert.ok(!avvist.tekst.includes(nokkel));
  assert.equal((await kall("POST", "/minne", { tekst: "Kort" })).data.feil, "Skriv én kort setning (10–200 tegn).");
  const slettet = await kall("DELETE", `/minne/${lagt.data.id}`);
  assert.deepEqual(slettet.data.minne, lagt.data);
  const tilbake = await kall("POST", "/minne", { gjenopprett: slettet.data.minne });
  assert.equal(tilbake.data.id, lagt.data.id);
  assert.equal(tilbake.data.tekst, lagt.data.tekst);
  assert.equal(tilbake.data.kilde, "bruker");
});

test("«Glem alt» krever bekreftelse, sletter også forslag og rører ikke «Om meg»", async () => {
  minne.oppdaterMinne((f) => {
    const naa = new Date().toISOString();
    f.minner.push({ id: "m_forsla", tekst: "Et forslag fra en fil her", status: "forslag", grunn: "utenfra", kilde: "samtale", bareLokalt: false, opprettet: naa, endret: naa });
  });
  assert.equal((await kall("DELETE", "/minne", {})).status, 400);
  const r = await kall("DELETE", "/minne", { bekreft: true });
  assert.equal(r.status, 200);
  assert.ok(r.data.antall >= 2);
  const etter = minne.lesMinne();
  assert.deepEqual(etter.minner, []);
  assert.equal(etter.omMeg.navn, "Kari");
});

test("endring, angring og svar på forslag legger en merknad i samtalen minnet kom fra", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", tittel: "Møtereferat uke 49" });
  const naa = new Date().toISOString();
  const lag = (id: string, over: Partial<Minne>): Minne => ({ id, tekst: "Vil ha referater som punktliste.", status: "aktiv", kilde: "samtale", bareLokalt: false, oktId: okt.id, oktTittel: okt.tittel, opprettet: naa, endret: naa, ...over });
  minne.oppdaterMinne((f) => {
    f.minner = [lag("m_aaaaa1", {}), lag("m_aaaaa2", { tekst: "Et forslag fra e-posten her.", status: "forslag", grunn: "utenfra" }), lag("m_aaaaa3", { tekst: "Vil ha kilder til slutt i svaret." })];
  });
  assert.equal((await kall("PATCH", "/minne/m_aaaaa1", { tekst: "Vil ha referater som nummerert liste." })).status, 200);
  const godtatt = await kall("PATCH", "/minne/m_aaaaa2", { status: "aktiv" });
  assert.equal(godtatt.data.status, "aktiv");
  assert.equal(godtatt.data.grunn, undefined);
  assert.equal((await kall("DELETE", "/minne/m_aaaaa3?angre=1")).status, 200);
  const merknader = hentOkt(okt.id)!.minnemerknader!;
  assert.deepEqual(merknader, [
    "Merknad fra Leiv: Brukeren har endret minnet [m_aaaaa1] til «Vil ha referater som nummerert liste.».",
    "Merknad fra Leiv: Brukeren sa ja til å huske «Et forslag fra e-posten her.» [m_aaaaa2].",
    "Merknad fra Leiv: Brukeren har angret minnet «Vil ha kilder til slutt i svaret.» [m_aaaaa3]. Ikke bruk det videre.",
  ]);
  const lokalt = await kall("POST", "/minne", {
    gjenopprett: lag("m_lokalt", { bareLokalt: true }),
  });
  assert.equal(lokalt.data.bareLokalt, true);
  assert.equal((await kall("PATCH", "/minne/m_lokalt", { tekst: "Internt notat for lokale modeller." })).status, 200);
  assert.deepEqual(hentOkt(okt.id)!.minnemerknader, merknader);
  assert.equal((await kall("PATCH", "/minne/m_finnes", { tekst: "Noe som ikke finnes her." })).status, 404);
});

test("et forslag som bytter ut et minne: «Husk» gir det gamle minnet den nye teksten", async () => {
  const naa = new Date().toISOString();
  minne.oppdaterMinne((f) => {
    f.minner = [
      { id: "m_gammel", tekst: "Skriver mest på bokmål her.", status: "aktiv", kilde: "samtale", bareLokalt: false, opprettet: naa, endret: naa },
      { id: "m_forny1", tekst: "Skriver mest på nynorsk nå.", status: "forslag", grunn: "utenfra", erstatter: "m_gammel", kilde: "samtale", bareLokalt: true, opprettet: naa, endret: naa },
    ];
  });
  const r = await kall("PATCH", "/minne/m_forny1", { status: "aktiv" });
  assert.equal(r.data.id, "m_gammel");
  assert.equal(r.data.bareLokalt, true);
  assert.deepEqual(
    minne.lesMinne().minner.map((m) => [m.id, m.tekst, m.status]),
    [["m_gammel", "Skriver mest på nynorsk nå.", "aktiv"]],
  );
});

test("fullt minne gir 409 med teksten fra Innstillinger", async () => {
  minne.oppdaterMinne((f) => {
    const naa = new Date().toISOString();
    f.minner = Array.from({ length: 50 }, (_, i) => ({ id: `m_full${String(i).padStart(2, "0")}`, tekst: `Minne nummer ${i} her`, status: "aktiv" as const, kilde: "bruker" as const, bareLokalt: false, opprettet: naa, endret: naa }));
  });
  const r = await kall("POST", "/minne", { tekst: "Et minne til som ikke får plass." });
  assert.equal(r.status, 409);
  assert.equal(r.data.feil, minne.MINNET_FULLT_BRUKER);
  const oversikt = await kall("GET", "/minne");
  assert.equal(oversikt.data.iBruk.length + oversikt.data.ikkeMed.length, 50);
});
