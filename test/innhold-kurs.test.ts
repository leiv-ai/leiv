/**
 * Kurset på serveren: modullisten med korttittel, nivå, spor og filmer, filmene
 * (snutter) med ETag, valgt retning, flytting av fremdrift fra versjon 1 og rutene under /api/kurs.
 * Testene bruker et lite kurs i en midlertidig mappe (LEIV_PAKKEROT), så de ikke avhenger av at innholdet er ferdig.
 * Kursfremdriften: beste resultat beholdes, og «fullfort» er første gang.
 */
import { test, after, before, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kurs-")));
const hjem = path.join(rot, ".leiv");
const pakke = path.join(rot, "pakke");
const kurs = path.join(pakke, "kurs");
const ui = path.join(rot, "ui");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(kurs, "snutter"), { recursive: true });
fs.mkdirSync(ui);
fs.writeFileSync(path.join(ui, "index.html"), "<!doctype html><title>Leiv</title>");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_PAKKEROT = pakke;
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";

/* ---------- Et lite kurs: to spor, fire moduler, tre filmer (én mangler) ---------- */
const skriv = (fil: string, innhold: string) => fs.writeFileSync(path.join(kurs, fil), innhold);
skriv(
  "spor.json",
  JSON.stringify({
    format: 1,
    spor: [
      { id: "forskning", tittel: "Forskning og utdanning", linje: "For deg som forsker.", laerer: ["lese", "skrive"], moduler: ["01-start", "02-felles", "03-fu-forsk"] },
      { id: "administrasjon", tittel: "Administrativt arbeid", linje: "For deg i forvaltningen.", laerer: ["svare"], moduler: ["01-start", "02-felles", "03-adm-saker"] },
    ],
    tidligere: { "01-gammel-a": "01-start", "02-gammel-b": "01-start", "03-gammel-c": "02-felles", "04-gammel-d": "03-adm-saker" },
  }),
);
skriv(
  "01-start.md",
  "---\r\nid: 01-start\r\ntittel: Kom i gang: første samtale\r\nkorttittel: Kom i gang\r\nvarighet: 14\r\nniva: Grunnleggende\r\nmal: Du kan gi Leiv et oppdrag.\r\n---\r\n# Kom i gang\r\n\r\nInnledning.\r\n\r\n```snutt\r\nstart-en\r\n```\r\n\r\n## Neste\r\n\r\n```snutt\r\nstart-to\r\n```\r\n",
);
skriv("02-felles.md", "---\nid: 02-felles\ntittel: Felles modul\nvarighet: 10\nmal: Du kan mer.\n---\nTekst uten filmer.\n");
skriv(
  "03-fu-forsk.md",
  "---\nid: 03-fu-forsk\ntittel: Hele forskningsløpet\nkorttittel: Hele løpet\nvarighet: 35\nniva: Avansert\nomfattende: ja\nmal: Du kan alt.\n---\n```snutt\nforsk-film\n```\n",
);
skriv("03-adm-saker.md", "---\nid: 03-adm-saker\ntittel: Saker\nvarighet: 15\nniva: Viderekommen\nmal: Du kan saker.\n---\nIngen filmer.\n");
skriv("README.md", "# Ikke en modul\n");
skriv("x-feil.md", "---\nid: x-feil\n---\n");
const snutt = (id: string, tittel: string, varighet: number) => JSON.stringify({ format: 1, id, tittel, beskrivelse: "", varighet, kapitler: [], scener: [] });
skriv("snutter/start-en.json", snutt("start-en", "Ditt første oppdrag", 95));
skriv("snutter/forsk-film.json", snutt("forsk-film", "Fra idé til problemstilling", 110));
skriv("snutter/odelagt.json", "{ ikke json");
skriv("snutter/stor.json", JSON.stringify({ id: "stor", fyll: "x".repeat(260 * 1024) }));

const {
  listKurs, lesKursmodul, listKursspor, lesSnutt, snuttIder, lesKursvalg, lagreKursvalg, lesKursfremdrift, merkKursFullfort,
  migrerKursfremdrift, kursoversikt,
} = await import("../src/innhold.ts");
const { stier } = await import("../src/stier.ts");
const { startServer, likEtag } = await import("../src/server.ts");

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
});
after(async () => {
  await leiv?.stopp();
  fs.rmSync(rot, { recursive: true, force: true });
});

const hent = (sti: string, init: RequestInit = {}) =>
  fetch(`${leiv.url}/api${sti}`, { ...init, headers: { "x-leiv-token": leiv.token, "content-type": "application/json", ...(init.headers ?? {}) } });
const send = (sti: string, kropp: unknown) => hent(sti, { method: "POST", body: JSON.stringify(kropp) });

const vent = () => new Promise((r) => setTimeout(r, 5));

/* ---------- Modullisten ---------- */

test("listKurs leser front matter, nivå, spor og filmer, sortert etter filnavn", () => {
  const moduler = listKurs();
  assert.deepEqual(moduler.map((m) => m.id), ["01-start", "02-felles", "03-adm-saker", "03-fu-forsk"], "README.md og x-feil.md er ikke moduler");
  const [start, felles, saker, forsk] = moduler;
  assert.equal(start!.tittel, "Kom i gang: første samtale");
  assert.equal(start!.korttittel, "Kom i gang");
  assert.equal(start!.varighet, 14);
  assert.equal(start!.niva, "Grunnleggende");
  assert.equal(start!.mal, "Du kan gi Leiv et oppdrag.");
  assert.equal(start!.omfattende, false);
  assert.deepEqual(start!.spor, ["forskning", "administrasjon"], "felles modul står i begge, i spor.json-rekkefølge");
  assert.deepEqual(start!.snutter, [
    { id: "start-en", tittel: "Ditt første oppdrag", varighet: 95 },
    { id: "start-to", tittel: "start-to", varighet: 0, mangler: true },
  ]);
  assert.equal(felles!.korttittel, "Felles modul", "uten korttittel brukes tittelen");
  assert.equal(felles!.niva, "Grunnleggende", "uten nivå: etter nummeret");
  assert.deepEqual(felles!.snutter, []);
  assert.equal(saker!.niva, "Viderekommen");
  assert.deepEqual(saker!.spor, ["administrasjon"]);
  assert.equal(forsk!.niva, "Avansert");
  assert.equal(forsk!.omfattende, true);
  assert.deepEqual(forsk!.spor, ["forskning"]);
});

test("snutt-blokkene leses i rekkefølge, også med CRLF og tomme linjer", () => {
  assert.deepEqual(snuttIder("a\n```snutt\nen-film\n```\nb\n```snutt\n\n  to-film  \n```\n```oppdrag\nikke\n```"), ["en-film", "to-film"]);
  assert.deepEqual(snuttIder("```snutt\r\ntre-film\r\n```"), ["tre-film"]);
  assert.deepEqual(snuttIder("```snutt\n```"), []);
});

test("sporene får samlet tid og antall filmer", () => {
  const [fu, adm] = listKursspor();
  assert.equal(fu!.id, "forskning");
  assert.equal(fu!.minutter, 14 + 10 + 35);
  assert.equal(fu!.filmer, 3, "en film som mangler, teller som film i modulen");
  assert.deepEqual(fu!.laerer, ["lese", "skrive"]);
  assert.equal(adm!.minutter, 14 + 10 + 15);
  assert.equal(adm!.filmer, 2);
});

test("lesKursmodul gir innholdet uten front matter, med LF, og avviser ukjente og ugyldige id-er", () => {
  const k = lesKursmodul("01-start")!;
  assert.equal(k.modul.korttittel, "Kom i gang");
  assert.ok(k.innhold.startsWith("# Kom i gang\n"));
  assert.ok(!k.innhold.includes("\r"));
  assert.match(k.innhold, /```snutt\nstart-en\n```/);
  assert.equal(lesKursmodul("99-finnes-ikke"), undefined);
  assert.equal(lesKursmodul("../kurs/01-start"), undefined);
  assert.equal(lesKursmodul("01-sta"), undefined, "id-en må være hele filnavnet");
  assert.equal(lesKursmodul("x-feil"), undefined);
});

test("modulene og filmene leses på nytt bare når filen er endret (hurtigbuffer på endringstid)", async () => {
  listKurs();
  const les = mock.method(fs, "readFileSync");
  try {
    listKurs();
    listKursspor();
    assert.equal(les.mock.callCount(), 0, "varm buffer: ingen filer leses");
    // Endre filmen: ny tittel og ny endringstid.
    const fil = path.join(kurs, "snutter", "start-en.json");
    fs.writeFileSync(fil, snutt("start-en", "Nytt navn", 96));
    const om = new Date(Date.now() + 2000);
    fs.utimesSync(fil, om, om);
    const start = listKurs().find((m) => m.id === "01-start")!;
    assert.deepEqual(start.snutter[0], { id: "start-en", tittel: "Nytt navn", varighet: 96 });
    assert.equal(les.mock.callCount(), 1, "bare den endrede filen leses");
  } finally {
    les.mock.restore();
    fs.writeFileSync(path.join(kurs, "snutter", "start-en.json"), snutt("start-en", "Ditt første oppdrag", 95));
  }
  assert.equal(listKurs()[0]!.snutter[0]!.tittel, "Ditt første oppdrag");
});

test("kursoversikten svarer raskt med varm buffer", () => {
  kursoversikt();
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) kursoversikt();
  assert.ok((performance.now() - t0) / 10 < 20, "under 20 ms");
});

/* ---------- Filmene (snutter) ---------- */

test("lesSnutt gir rå JSON, og avviser ugyldig id, manglende fil og filer over 256 kB", () => {
  const s = lesSnutt("start-en")!;
  assert.equal(JSON.parse(s.json).tittel, "Ditt første oppdrag");
  assert.equal(s.storrelse, Buffer.byteLength(s.json));
  assert.ok(s.mtimeMs > 0);
  assert.equal(lesSnutt("odelagt")!.json, "{ ikke json", "innholdet valideres ikke på serveren");
  assert.equal(lesSnutt("finnes-ikke"), undefined);
  assert.equal(lesSnutt("stor"), undefined);
  for (const id of ["../spor", "AB-film", "ab", "-film", "film.json", "a".repeat(81), ""]) assert.equal(lesSnutt(id), undefined, id);
});

test("likEtag godtar lik, svak og * – ikke en annen", () => {
  assert.equal(likEtag('"abc-1"', '"abc-1"'), true);
  assert.equal(likEtag('W/"abc-1"', '"abc-1"'), true);
  assert.equal(likEtag('"x", "abc-1"', '"abc-1"'), true);
  assert.equal(likEtag("*", '"abc-1"'), true);
  assert.equal(likEtag('"abc-2"', '"abc-1"'), false);
  assert.equal(likEtag(undefined, '"abc-1"'), false);
});

/* ---------- Valgt retning (kursvalg.json) ---------- */

test("kursvalg: mangler gir null, lagring, ukjent retning og nullstilling", () => {
  assert.equal(stier.kursvalg, path.join(hjem, "kursvalg.json"));
  assert.equal(lesKursvalg(), null);
  assert.equal(lagreKursvalg("forskning"), "forskning");
  const lagret = JSON.parse(fs.readFileSync(stier.kursvalg, "utf8"));
  assert.equal(lagret.spor, "forskning");
  assert.ok(!Number.isNaN(Date.parse(lagret.endret)), "endret er en ISO-dato");
  assert.equal(lesKursvalg(), "forskning");
  assert.throws(() => lagreKursvalg("matematikk"), /Ukjent retning/);
  assert.throws(() => lagreKursvalg(undefined), /Ukjent retning/);
  assert.equal(lesKursvalg(), "forskning", "et ugyldig valg endrer ingenting");
  fs.writeFileSync(stier.kursvalg, JSON.stringify({ spor: "matematikk" }));
  assert.equal(lesKursvalg(), null, "ukjent verdi i fila gir null");
  fs.writeFileSync(stier.kursvalg, "[]");
  assert.equal(lesKursvalg(), null);
  lagreKursvalg("administrasjon");
  assert.equal(lagreKursvalg(null), null);
  assert.equal(fs.existsSync(stier.kursvalg), false);
  assert.equal(lesKursvalg(), null);
});

/* ---------- Fremdrift fra versjon 1 ---------- */

test("migrering: gamle id-er gir nye, eldste dato, uten poeng; gamle nøkler beholdes", () => {
  const f = {
    "01-gammel-a": { fullfort: "2026-03-01T10:00:00.000Z", poeng: 3, av: 4 },
    "02-gammel-b": { fullfort: "2026-02-01T10:00:00.000Z" },
    "03-gammel-c": { fullfort: "2026-04-01T10:00:00.000Z", poeng: 4, av: 4 },
    "99-annet": { fullfort: "2026-01-01T10:00:00.000Z" },
  };
  const tidligere = { "01-gammel-a": "01-start", "02-gammel-b": "01-start", "03-gammel-c": "02-felles", "04-gammel-d": "03-adm-saker" };
  assert.equal(migrerKursfremdrift(f, tidligere), true);
  assert.deepEqual((f as Record<string, unknown>)["01-start"], { fullfort: "2026-02-01T10:00:00.000Z" }, "eldste av de to");
  assert.deepEqual((f as Record<string, unknown>)["02-felles"], { fullfort: "2026-04-01T10:00:00.000Z" }, "uten poeng: quizen er ny");
  assert.equal("03-adm-saker" in f, false, "ikke fullført i versjon 1");
  assert.ok(f["01-gammel-a"] && f["03-gammel-c"] && f["99-annet"], "gamle nøkler beholdes");
  assert.equal(migrerKursfremdrift(f, tidligere), false, "idempotent");
});

test("migrering: en ny modul som allerede er fullført, skrives ikke over", () => {
  const f = {
    "01-gammel-a": { fullfort: "2026-01-01T10:00:00.000Z" },
    "01-start": { fullfort: "2026-06-01T10:00:00.000Z", poeng: 2, av: 3 },
  };
  assert.equal(migrerKursfremdrift(f, { "01-gammel-a": "01-start" }), false);
  assert.deepEqual(f["01-start"], { fullfort: "2026-06-01T10:00:00.000Z", poeng: 2, av: 3 });
});

test("lesKursfremdrift flytter over fremdrift fra versjon 1 og skriver fila bare når noe er endret", async () => {
  fs.writeFileSync(
    stier.kursfremdrift,
    JSON.stringify({ "01-gammel-a": { fullfort: "2026-03-01T10:00:00.000Z" }, "02-gammel-b": { fullfort: "2026-02-01T10:00:00.000Z" } }),
  );
  const forste = lesKursfremdrift();
  assert.equal(forste["01-start"]!.fullfort, "2026-02-01T10:00:00.000Z");
  assert.ok(forste["01-gammel-a"], "gamle nøkler beholdes");
  const lagret = JSON.parse(fs.readFileSync(stier.kursfremdrift, "utf8"));
  assert.deepEqual(lagret["01-start"], { fullfort: "2026-02-01T10:00:00.000Z" }, "skrevet til disk");
  const for_ = fs.statSync(stier.kursfremdrift).mtimeMs;
  await vent();
  assert.deepEqual(lesKursfremdrift(), forste, "idempotent");
  assert.equal(fs.statSync(stier.kursfremdrift).mtimeMs, for_, "fila skrives ikke når ingenting er endret");
  fs.rmSync(stier.kursfremdrift);
  assert.deepEqual(lesKursfremdrift(), {});
  assert.equal(fs.existsSync(stier.kursfremdrift), false);
});

/* ---------- Fullført ---------- */

test("et lavere resultat skriver ikke over et høyere, og første fullføring beholdes", async () => {
  const forste = merkKursFullfort("01-intro", 3, 4)["01-intro"]!;
  assert.deepEqual({ poeng: forste.poeng, av: forste.av }, { poeng: 3, av: 4 });
  await vent();
  const lavere = merkKursFullfort("01-intro", 1, 4)["01-intro"]!;
  assert.equal(lavere.poeng, 3);
  assert.equal(lavere.av, 4);
  assert.equal(lavere.fullfort, forste.fullfort, "fullfort er første gang");
  await vent();
  const hoyere = merkKursFullfort("01-intro", 4, 4)["01-intro"]!;
  assert.equal(hoyere.poeng, 4);
  assert.equal(hoyere.fullfort, forste.fullfort);
  // Lagret på disk.
  assert.equal(lesKursfremdrift()["01-intro"]!.poeng, 4);
});

test("resultatet sammenlignes som andel riktige, og fullføring uten quiz sletter ikke poengene", () => {
  merkKursFullfort("02-lov", 3, 4); // 75 %
  assert.equal(merkKursFullfort("02-lov", 4, 6)["02-lov"]!.poeng, 3, "4 av 6 (67 %) er lavere enn 3 av 4");
  assert.deepEqual(merkKursFullfort("02-lov", 5, 6)["02-lov"], { fullfort: lesKursfremdrift()["02-lov"]!.fullfort, poeng: 5, av: 6 });
  const utenQuiz = merkKursFullfort("02-lov")["02-lov"]!;
  assert.equal(utenQuiz.poeng, 5);
  assert.equal(utenQuiz.av, 6);
});

test("ugyldige poeng lagres ikke", () => {
  const f = merkKursFullfort("03-vask", "4", 4)["03-vask"]!;
  assert.equal(f.poeng, undefined);
  assert.ok(f.fullfort);
  assert.equal(merkKursFullfort("03-vask", 5, 4)["03-vask"]!.poeng, undefined, "flere poeng enn spørsmål");
  assert.equal(merkKursFullfort("03-vask", 2, 4)["03-vask"]!.poeng, 2);
  assert.equal(merkKursFullfort("03-vask", -1, 4)["03-vask"]!.poeng, 2);
});

test("Lær viser «Fullført» uten poeng når quizen ikke er tatt (ikke «0/4»)", async () => {
  const { quizresultat, quizresultatTekst } = await import("../ui/src/kurs.ts");
  assert.equal(quizresultat(undefined), undefined);
  assert.equal(quizresultat({ fullfort: "2026-11-29T10:00:00Z" }), undefined, "modul uten quiz");
  assert.equal(quizresultat({ fullfort: "2026-11-29T10:00:00Z", poeng: 0, av: 4 }), undefined, "eldre versjoner lagret 0/4 uten svar");
  assert.equal(quizresultat({ fullfort: "2026-11-29T10:00:00Z", poeng: 3, av: 4 }), "3/4");
  assert.equal(quizresultatTekst({ fullfort: "2026-11-29T10:00:00Z", poeng: 3, av: 4 }), "3 av 4 riktige");
  assert.equal(quizresultat({ fullfort: "2026-11-29T10:00:00Z", poeng: 5, av: 4 }), undefined);
});

/* ---------- Rutene ---------- */

test("GET /api/kurs gir spor, moduler, fremdrift og valgt retning", async () => {
  fs.rmSync(stier.kursfremdrift, { force: true });
  fs.writeFileSync(stier.kursfremdrift, JSON.stringify({ "04-gammel-d": { fullfort: "2026-05-05T10:00:00.000Z" } }));
  lagreKursvalg(null);
  const r = await hent("/kurs");
  assert.equal(r.status, 200);
  const d = (await r.json()) as { spor: { id: string; minutter: number; filmer: number }[]; moduler: { id: string }[]; fremdrift: Record<string, unknown>; valgtSpor: unknown };
  assert.deepEqual(d.spor.map((s) => [s.id, s.minutter, s.filmer]), [["forskning", 59, 3], ["administrasjon", 39, 2]]);
  assert.deepEqual(d.moduler.map((m) => m.id), ["01-start", "02-felles", "03-adm-saker", "03-fu-forsk"]);
  assert.deepEqual(d.fremdrift["03-adm-saker"], { fullfort: "2026-05-05T10:00:00.000Z" }, "fremdriften er flyttet over");
  assert.equal(d.valgtSpor, null);
});

test("GET /api/kurs/snutter/:id gir rå JSON med ETag, og 304 ved lik If-None-Match", async () => {
  const r = await hent("/kurs/snutter/start-en");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /^application\/json/);
  assert.equal(r.headers.get("cache-control"), "no-cache");
  const etag = r.headers.get("etag")!;
  assert.match(etag, /^"[0-9a-z]+-[0-9a-z]+"$/);
  assert.equal(((await r.json()) as { tittel: string }).tittel, "Ditt første oppdrag");

  const lik = await hent("/kurs/snutter/start-en", { headers: { "if-none-match": etag } });
  assert.equal(lik.status, 304);
  assert.equal(lik.headers.get("etag"), etag);
  assert.equal(await lik.text(), "");
  assert.equal((await hent("/kurs/snutter/start-en", { headers: { "if-none-match": `W/${etag}` } })).status, 304);

  // Endret fil: ny ETag og 200.
  const fil = path.join(kurs, "snutter", "start-en.json");
  fs.writeFileSync(fil, snutt("start-en", "Ditt første oppdrag", 97));
  const om = new Date(Date.now() + 5000);
  fs.utimesSync(fil, om, om);
  const ny = await hent("/kurs/snutter/start-en", { headers: { "if-none-match": etag } });
  assert.equal(ny.status, 200);
  assert.notEqual(ny.headers.get("etag"), etag);
  assert.equal(((await ny.json()) as { varighet: number }).varighet, 97);
});

test("GET /api/kurs/snutter/:id gir 404 «Fant ikke filmen.» for ukjent, ugyldig og for stor", async () => {
  for (const id of ["finnes-ikke", "AB-film", "stor", "..%2Fspor", "a"]) {
    const r = await hent(`/kurs/snutter/${id}`);
    // En kodet skråstrek i et ledd gir 400 før ruten (test/server-adresseledd.test.ts).
    const svar = id.includes("%2F") ? { status: 400, feil: "Ugyldig adresse." } : { status: 404, feil: "Fant ikke filmen." };
    assert.equal(r.status, svar.status, id);
    assert.deepEqual(await r.json(), { feil: svar.feil }, id);
  }
  // Rekkefølgen: /kurs/snutter/<id> treffer aldri /kurs/:id, selv når id-en er en modul.
  const r = await hent("/kurs/snutter/01-start");
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { feil: "Fant ikke filmen." });
});

test("POST /api/kurs/spor lagrer, nullstiller og avviser ukjent retning", async () => {
  let r = await send("/kurs/spor", { spor: "administrasjon" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { valgtSpor: "administrasjon" });
  assert.equal(((await (await hent("/kurs")).json()) as { valgtSpor: string }).valgtSpor, "administrasjon");
  for (const kropp of [{ spor: "matematikk" }, {}, { spor: 3 }]) {
    r = await send("/kurs/spor", kropp);
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { feil: "Ukjent retning." });
  }
  assert.equal(lesKursvalg(), "administrasjon");
  r = await send("/kurs/spor", { spor: null });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { valgtSpor: null });
  assert.equal(((await (await hent("/kurs")).json()) as { valgtSpor: unknown }).valgtSpor, null);
});

test("GET /api/kurs/:id gir modul og innhold, og 404 for ukjent modul", async () => {
  const r = await hent("/kurs/01-start");
  assert.equal(r.status, 200);
  const d = (await r.json()) as { modul: { korttittel: string; spor: string[]; snutter: unknown[] }; innhold: string };
  assert.equal(d.modul.korttittel, "Kom i gang");
  assert.deepEqual(d.modul.spor, ["forskning", "administrasjon"]);
  assert.equal(d.modul.snutter.length, 2);
  assert.match(d.innhold, /^# Kom i gang/);
  for (const id of ["99-finnes-ikke", "spor", "snutter"]) {
    const feil = await hent(`/kurs/${id}`);
    assert.equal(feil.status, 404, id);
    assert.deepEqual(await feil.json(), { feil: "Fant ikke kursmodulen." });
  }
});

test("POST /api/kurs/:id/fullfort lagrer resultatet, og gir 404 for ukjent modul", async () => {
  const r = await send("/kurs/02-felles/fullfort", { poeng: 2, av: 3 });
  assert.equal(r.status, 200);
  const d = (await r.json()) as { fremdrift: Record<string, { poeng?: number; av?: number }> };
  assert.deepEqual({ poeng: d.fremdrift["02-felles"]!.poeng, av: d.fremdrift["02-felles"]!.av }, { poeng: 2, av: 3 });
  const feil = await send("/kurs/99-finnes-ikke/fullfort", {});
  assert.equal(feil.status, 404);
  assert.deepEqual(await feil.json(), { feil: "Fant ikke kursmodulen." });
  assert.equal("99-finnes-ikke" in lesKursfremdrift(), false);
});

test("kursrutene krever nøkkelen", async () => {
  for (const sti of ["/kurs", "/kurs/snutter/start-en", "/kurs/01-start"]) {
    const r = await fetch(`${leiv.url}/api${sti}`);
    assert.equal(r.status, 401, sti);
  }
  // Også endringene, og en feil nøkkel gir ikke tilgang.
  for (const [sti, kropp] of [["/kurs/spor", { spor: "forskning" }], ["/kurs/01-start/fullfort", {}]] as const) {
    for (const hode of [{}, { "x-leiv-token": "feil" }]) {
      const r = await fetch(`${leiv.url}/api${sti}`, { method: "POST", headers: { "content-type": "application/json", ...hode }, body: JSON.stringify(kropp) });
      assert.equal(r.status, 401, sti);
    }
  }
});

test("POST /api/kurs/spor tåler ugyldig JSON og avviser store bokstaver og lister", async () => {
  await send("/kurs/spor", { spor: "forskning" });
  const ugyldig = await hent("/kurs/spor", { method: "POST", body: "{ikke json" });
  assert.equal(ugyldig.status, 400);
  assert.match(((await ugyldig.json()) as { feil: string }).feil, /JSON/);
  for (const kropp of ["[]", '"forskning"', "null"]) assert.equal((await hent("/kurs/spor", { method: "POST", body: kropp })).status, 400, kropp);
  for (const spor of ["Forskning", "FORSKNING", " forskning", ["forskning"], { id: "forskning" }, "__proto__"]) {
    const r = await send("/kurs/spor", { spor });
    assert.equal(r.status, 400, JSON.stringify(spor));
    assert.deepEqual(await r.json(), { feil: "Ukjent retning." });
  }
  assert.equal(lesKursvalg(), "forskning", "valget er uendret, og serveren svarer fortsatt");
  assert.equal((await hent("/kurs")).status, 200);
});

test("film-id-er: store bokstaver, for lange id-er og stier utenfor mappen gir 404", async () => {
  const lang = "a".repeat(81);
  fs.writeFileSync(path.join(kurs, "snutter", `${lang}.json`), snutt(lang, "For lang", 90));
  for (const id of ["Start-en", "START-EN", lang, "start-en.json", "..%2F..%2Fspor", "..%2Fspor.json"]) {
    const r = await hent(`/kurs/snutter/${id}`);
    // En kodet skråstrek i et ledd gir 400 før ruten (test/server-adresseledd.test.ts).
    const svar = id.includes("%2F") ? { status: 400, feil: "Ugyldig adresse." } : { status: 404, feil: "Fant ikke filmen." };
    assert.equal(r.status, svar.status, id);
    assert.deepEqual(await r.json(), { feil: svar.feil }, id);
  }
  assert.equal((await hent(`/kurs/snutter/${"a".repeat(80)}`)).status, 404, "80 tegn er lov, men fila finnes ikke");
  fs.rmSync(path.join(kurs, "snutter", `${lang}.json`));
  for (const id of ["01-START", "..%2Fspor", `01-${"a".repeat(300)}`]) {
    const r = await hent(`/kurs/${id}`);
    const svar = id.includes("%2F") ? { status: 400, feil: "Ugyldig adresse." } : { status: 404, feil: "Fant ikke kursmodulen." };
    assert.equal(r.status, svar.status, id);
    assert.deepEqual(await r.json(), { feil: svar.feil }, id);
  }
});
