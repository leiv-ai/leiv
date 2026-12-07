/**
 * Personopplysninger før skyen. Leiv ser etter fødselsnummer og D-nummer før innhold fra
 * filer sendes til en skymodell, og spør først («Sende til sky?»). Lokale modeller spørres det ikke om. I planlagte
 * oppgaver holdes innholdet tilbake, og det står i resultatet. Ende til ende mot en falsk OpenAI-modell, uten nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-personvern-"));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem);
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIVTEST_API_KEY = "sk-test";

const { finnPersonopplysninger, gyldigPersonnummer, beskrivFunn } = await import("../src/personopplysninger.ts");
const { lagPersonvernvakt, sjekkResultat, skymottaker, personvernmelding, vedleggsdeler } = await import("../src/agent/personvern.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { hentOkt, nyOkt, lagreOkt } = await import("../src/okter.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { byggKontekst } = await import("../src/kontekst.ts");
const { personverntekst, erPersonvernkort } = await import("../ui/src/komponenter/samtale/personverntekst.ts");
const tv = await import("../ui/src/komponenter/samtale/tilgangsvalg.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

/** Et gyldig fødselsnummer eller D-nummer (kontrollsifrene regnes ut) for en dato «DDMMÅÅ». */
function lagNummer(dato: string, fra = 100): string {
  for (let i = fra; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}
const FNR = lagNummer("150387");
const DNR = lagNummer("550387");
const BREV = `Til Kari Nordmann\nFødselsnummer: ${FNR}\nVi har mottatt legeerklæring om astma.\n`;
fs.writeFileSync(path.join(arbeid, "brev.txt"), BREV);
fs.writeFileSync(path.join(arbeid, "notat.txt"), "Møtet er flyttet til torsdag. Skoleskyss diskuteres.\n");

/* ---------- Gjenkjenningen ---------- */

test("fødselsnummer og D-nummer med gyldige kontrollsiffer gjenkjennes, tilfeldige tall gjør det ikke", () => {
  assert.equal(gyldigPersonnummer(FNR), "fodselsnummer");
  assert.equal(gyldigPersonnummer(DNR), "dnummer");
  assert.equal(gyldigPersonnummer(`${FNR.slice(0, 6)} ${FNR.slice(6)}`), "fodselsnummer");
  // Feil kontrollsiffer og umulige datoer.
  assert.equal(gyldigPersonnummer(`${FNR.slice(0, 10)}${(Number(FNR[10]) + 1) % 10}`), null);
  assert.equal(gyldigPersonnummer("32138712345"), null);
  assert.deepEqual(finnPersonopplysninger(`Søker: ${FNR}`), { fodselsnummer: 1, dnummer: 0, helse: false });
  assert.deepEqual(finnPersonopplysninger(`D-nr ${DNR} og ${FNR}`), { fodselsnummer: 1, dnummer: 1, helse: false });
  assert.equal(finnPersonopplysninger(BREV)?.helse, true);
  assert.equal(beskrivFunn(finnPersonopplysninger(BREV)!), "fødselsnummer og helseopplysninger");
  // Ingen funn: skjemaer som bare nevner feltet, lengre tall, desimaltall og tekst uten tall.
  for (const t of ["2. Fødselsnummer (11 siffer):", `${FNR}5`, `9${FNR}`, `3.${FNR}`, `${FNR}.5`, "Diagnose og legeerklæring uten nummer.", ""]) {
    assert.equal(finnPersonopplysninger(t), null, t);
  }
});

test("et navn på nummeret teller også når kontrollsifrene ikke stemmer (oppdiktede eksempler)", () => {
  assert.deepEqual(finnPersonopplysninger("Fødselsnummer: 12345678901"), { fodselsnummer: 1, dnummer: 0, helse: false });
  assert.deepEqual(finnPersonopplysninger("f.nr. 123456 78901"), { fodselsnummer: 1, dnummer: 0, helse: false });
  assert.deepEqual(finnPersonopplysninger("D-nummer: 12345678901"), { fodselsnummer: 0, dnummer: 1, helse: false });
});

test("mange lange tall der bare noen få består kontrollen, gir ingen alarm (kontonumre og id-er)", () => {
  // 400 tall på elleve siffer, med to gyldige innimellom: trolig ikke fødselsnummer.
  const linjer: string[] = [];
  for (let i = 0; i < 400; i++) linjer.push(`${String(10_000_000_000 + i * 7_919_123).slice(0, 11)};${i}`);
  linjer.splice(100, 0, `${FNR};x`);
  linjer.splice(300, 0, `${lagNummer("010190")};y`);
  assert.equal(finnPersonopplysninger(linjer.join("\n")), null);
  // En ekte liste med fødselsnummer gir funn.
  const liste = ["010190", "020291", "030392", "040493"].map((d) => lagNummer(d)).join("\n");
  assert.equal(finnPersonopplysninger(liste)?.fodselsnummer, 4);
});

test("gjenkjenningen er rask: 5 MB tekst med mange tall på under ett sekund", () => {
  const tekst = `${"Saksnummer 2026/1234, beløp 12 345,67 kr, telefon 22 33 44 55. ".repeat(40_000)}${FNR}`;
  const start = performance.now();
  assert.ok(finnPersonopplysninger(tekst));
  assert.ok(performance.now() - start < 1000);
});

/* ---------- Vakten: spør, husk, avslå ---------- */

function lagVakt(okt: ReturnType<typeof nyOkt>, svar: boolean[], valg: { planlagt?: boolean; mottaker?: string } = {}) {
  const hendelser: Hendelse[] = [];
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt,
    mottaker: valg.mottaker ?? "Anthropic",
    planlagt: Boolean(valg.planlagt),
    lokalModell: true,
    emit: (h) => hendelser.push(h),
    spor: async (input) => {
      kort.push(input);
      return svar.shift() ?? false;
    },
  });
  return { vakt, hendelser, kort };
}
const del = (navn: string, tekst = BREV, versjon = `fil:${navn}|1|1`) => ({ navn, versjon, tekst });

test("«Tillat» huskes per fil og versjon i samtalen. «Avslå» gjelder resten av turen", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const a = lagVakt(okt, [true]);
  assert.deepEqual((await a.vakt.slipp("fil", [del("brev.txt")])).holdt, []);
  assert.equal(a.kort.length, 1);
  assert.deepEqual(a.kort[0], { kilde: "fil", filer: ["brev.txt"], funn: "fødselsnummer og helseopplysninger", mottaker: "Anthropic", lokal: true });
  // Samme versjon: ikke spurt igjen, heller ikke i en ny tur (lagret i økten).
  await a.vakt.slipp("fil", [del("brev.txt")]);
  assert.equal(a.kort.length, 1);
  const lagret = hentOkt(okt.id)!;
  assert.equal(lagret.personvernTillatt?.length, 1);
  const b = lagVakt(lagret, []);
  assert.deepEqual((await b.vakt.slipp("fil", [del("brev.txt")])).holdt, []);
  assert.equal(b.kort.length, 0);
  // Ny versjon av fila, eller en annen mottaker: spør igjen.
  const c = lagVakt(lagret, [false]);
  const r = await c.vakt.slipp("fil", [del("brev.txt", BREV, "fil:brev.txt|2|2")]);
  assert.equal(c.kort.length, 1);
  assert.equal(r.holdt.length, 1);
  assert.match(r.melding!, /^Ikke sendt: «brev\.txt» ser ut til å inneholde fødselsnummer og helseopplysninger, og brukeren tillot ikke/);
  assert.doesNotMatch(r.melding!, new RegExp(FNR));
  // Avslaget gjelder resten av turen: ingen nytt kort for samme versjon (for eksempel når agenten søker i fila etterpå).
  assert.equal((await c.vakt.slipp("sok", [del("brev.txt", BREV, "fil:brev.txt|2|2")])).holdt.length, 1);
  assert.equal(c.kort.length, 1);
  // En ny tur (nytt Okt-objekt fra disk) spør igjen.
  const d = lagVakt(hentOkt(okt.id)!, [false]);
  await d.vakt.slipp("fil", [del("brev.txt", BREV, "fil:brev.txt|2|2")]);
  assert.equal(d.kort.length, 1);
  const e = lagVakt(hentOkt(okt.id)!, [false], { mottaker: "OpenAI" });
  await e.vakt.slipp("fil", [del("brev.txt")]);
  assert.equal(e.kort.length, 1);
  // Uten funn: ingen kort.
  const f = lagVakt(hentOkt(okt.id)!, []);
  assert.deepEqual((await f.vakt.slipp("fil", [del("notat.txt", "Ingen nummer her.")])).holdt, []);
  assert.equal(f.kort.length, 0);
});

test("i en planlagt oppgave holdes innholdet tilbake uten kort, og det står i resultatet", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const p = lagVakt(okt, [true], { planlagt: true });
  const r = await p.vakt.slipp("vedlegg", [del("brev.txt")]);
  assert.equal(p.kort.length, 0);
  assert.equal(r.holdt.length, 1);
  assert.match(r.melding!, /i en planlagt oppgave er ingen til stede/);
  assert.deepEqual(p.hendelser, [
    { type: "status", tekst: "Avslått automatisk: Sende vedlegget «brev.txt» til Anthropic (ser ut til å inneholde fødselsnummer og helseopplysninger)." },
  ]);
});

test("søk og kommandoer: bare treffene fra fila med funn holdes tilbake", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const v = lagVakt(okt, [false, false]);
  const sok = await sjekkResultat(v.vakt, "sok_i_filer", { monster: "." }, { innhold: `brev.txt:2: Fødselsnummer: ${FNR}\nnotat.txt:1: Møtet er flyttet` }, arbeid);
  assert.equal(sok.feil, undefined);
  assert.match(sok.innhold, /^notat\.txt:1: Møtet er flyttet\n\nIkke sendt: Treffene fra «brev\.txt»/);
  assert.doesNotMatch(sok.innhold, new RegExp(FNR));
  const kommando = await sjekkResultat(v.vakt, "kjor_kommando", { kommando: "cat brev.txt" }, { innhold: BREV }, arbeid);
  assert.equal(kommando.feil, true);
  assert.match(kommando.innhold, /^Ikke sendt: Resultatet av kommandoen ser ut til/);
  // Andre verktøy og feil sjekkes ikke.
  assert.deepEqual(await sjekkResultat(v.vakt, "sok_lov", {}, { innhold: BREV }, arbeid), { innhold: BREV });
  assert.equal(v.kort.length, 2);
});

test("mottakeren: skymodeller har en leverandør, lokale modeller ingen", () => {
  assert.equal(skymottaker({ id: "a", navn: "A", type: "claude-code" }), "Anthropic");
  assert.equal(skymottaker({ id: "a", navn: "A", type: "codex" }), "OpenAI");
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai-kompatibel", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" }), "Google");
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai-kompatibel", baseUrl: "https://llm.example.org/v1" }), "https://llm.example.org");
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai", baseUrl: "https://llm.example.org:8443/v1" }), "https://llm.example.org:8443");
  assert.equal(skymottaker({ id: "a", navn: "A", type: "ollama" }), undefined);
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" }), undefined);
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:1337/v1", bekreftetLokal: true }), undefined);
  // Et eget endepunkt på maskinen som ikke er bekreftet som lokalt, kan sende videre og har en mottaker.
  assert.equal(skymottaker({ id: "a", navn: "A", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:1337/v1" }), "http://127.0.0.1:1337");
  assert.match(personvernmelding("fil", ["a.txt", "b.txt"], "OpenAI", { fodselsnummer: 2, dnummer: 0, helse: false }, false), /^Ikke sendt: «a\.txt» og «b\.txt» ser ut til/);
});

test("vedlegg: innholdet byttes med meldingen når det holdes tilbake", async () => {
  const kontekst = await byggKontekst({
    arbeidsmappe: arbeid,
    vedlegg: ["brev.txt", "notat.txt"],
    personvern: async (filer) => ({ holdt: filer.filter((f) => finnPersonopplysninger(f.tekst)).map((f) => f.sti), melding: "Ikke sendt: test." }),
  });
  assert.match(kontekst, /<fil sti="brev\.txt">\n\[Ikke sendt: test\.\]\n<\/fil>/);
  assert.match(kontekst, /Møtet er flyttet/);
  assert.doesNotMatch(kontekst, new RegExp(FNR));
});

/* ---------- Kortet i grensesnittet ---------- */

test("kortet: kort og rolig tekst, med fila, funnet og mottakeren", () => {
  const t = personverntekst({ kilde: "fil", filer: ["saker/brev.txt"], funn: "fødselsnummer", mottaker: "Anthropic", lokal: true });
  assert.deepEqual(t, {
    tittel: "Sende til sky?",
    funn: "brev.txt ser ut til å inneholde fødselsnummer.",
    mottaker: "Fila sendes til Anthropic hvis du tillater det.",
    lokal: true,
    tillatt: "Sendt til Anthropic",
    avslatt: "Ikke sendt",
  });
  assert.equal(personverntekst({ kilde: "vedlegg", filer: ["a.txt", "b.txt"], funn: "D-nummer", mottaker: "OpenAI" }).funn, "Vedleggene a.txt og b.txt ser ut til å inneholde D-nummer.");
  assert.equal(personverntekst({ kilde: "sok", filer: ["a.txt"], funn: "fødselsnummer", mottaker: "OpenAI" }).mottaker, "Treffene sendes til OpenAI hvis du tillater det.");
  assert.equal(personverntekst({ kilde: "kommando", filer: [], funn: "fødselsnummer", mottaker: "Google" }).funn, "Resultatet av kommandoen ser ut til å inneholde fødselsnummer.");
  assert.equal(personverntekst({ kilde: "fil", filer: ["a"], mottaker: "X" }).lokal, false);
  assert.equal(erPersonvernkort({ navn: "personopplysninger" }), true);
});

test("forslaget om full tilgang teller ikke «Sende til sky?» og vises aldri under det kortet (full tilgang fjerner det ikke)", () => {
  const kort = (id: string, navn: string, besvart?: boolean) => ({ type: "godkjenning" as const, foresporsel: { id, navn, input: {}, beskrivelse: "", besvart, godkjent: besvart } });
  const deler = [kort("1", "personopplysninger", true), kort("2", "skriv_fil", true), kort("3", "personopplysninger")];
  assert.equal(tv.godkjentITuren(deler, new Map([["1", "ja"], ["3", "ja"]])), 1);
  // Bare «Sende til sky?» venter: ingen av valgene hjelper, så linjen «Mange spørsmål?» vises ikke.
  const valg = tv.forslagsvalg(deler);
  assert.deepEqual(valg, { alltid: false, full: false });
  assert.equal(tv.forslagstekst(valg), "");
  assert.equal(tv.visForslag({ tilgang: "spor-forst", iTuren: 9, iSamtalen: 9, venter: valg.alltid || valg.full, lukket: false }), false);
  // Venter også et kommandokort, gjelder linjen det kortet.
  assert.deepEqual(tv.forslagsvalg([...deler, kort("4", "kjor_kommando")]), { alltid: true, full: true });
});

/* ---------- Ende til ende: Leivs løkke og Claude Codes Read ---------- */

type Kall = { navn: string; input: Record<string, unknown> };
const MANUS: Record<string, Kall[]> = {
  "LES BREVET": [{ navn: "les_fil", input: { sti: "brev.txt" } }],
  "LES NOTATET": [{ navn: "les_fil", input: { sti: "notat.txt" } }],
  "SE PÅ VEDLEGGET": [],
  "KJØR SKRIPTET": [{ navn: "kjor_kommando", input: { kommando: "/bin/sh skript.sh" } }],
};
/** Alt modellen har fått (meldingene som tekst), per forespørsel. */
const mottatt: string[] = [];
let modell: http.Server;
let port = 0;

before(async () => {
  modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: unknown }[] };
    mottatt.push(JSON.stringify(b.messages));
    let i = b.messages.length - 1;
    let resultater = 0;
    for (; i >= 0 && b.messages[i]!.role !== "user"; i--) if (b.messages[i]!.role === "tool") resultater++;
    const oppdrag = Object.keys(MANUS).find((n) => JSON.stringify(b.messages[i]?.content ?? "").includes(n)) ?? "";
    const neste = MANUS[oppdrag]?.[resultater];
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (neste) {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `k${resultater}`, function: { name: neste.navn, arguments: JSON.stringify(neste.input) } }] }, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: "Ferdig." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => modell.listen(0, "127.0.0.1", () => r()));
  port = (modell.address() as net.AddressInfo).port;
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [
      // En skymodell (OpenAI API) som her svarer fra en falsk tjener på maskinen.
      { id: "sky", navn: "Sky", type: "openai", modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1`, apiNokkelEnv: "LEIVTEST_API_KEY" },
      { id: "lokal", navn: "Lokal", type: "openai-kompatibel", modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1`, bekreftetLokal: true },
      { id: "claude", navn: "Claude", type: "claude-code" },
    ];
    k.standardModell = "sky";
    k.arbeidsmappe = arbeid;
  });
});

after(() => {
  modell?.closeAllConnections();
  modell?.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function tur(valg: { modellId: string; tekst: string; svar?: boolean; vedlegg?: string[]; planlagt?: boolean; okt?: ReturnType<typeof nyOkt> }) {
  const okt = valg.okt ?? nyOkt({ arbeidsmappe: arbeid, tilgang: "full", modellId: valg.modellId });
  const hendelser: Hendelse[] = [];
  const for_ = mottatt.length;
  await kjorTur({
    okt,
    tekst: valg.tekst,
    modellId: valg.modellId,
    vedlegg: valg.vedlegg,
    emit: (h) => hendelser.push(h),
    signal: new AbortController().signal,
    godkjenninger: { vent: async () => valg.svar ?? false },
    mcpMiljo: () => ({}) as never,
    ...(valg.planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const kort = hendelser.filter((h): h is Extract<Hendelse, { type: "godkjenning" }> => h.type === "godkjenning");
  return { okt, hendelser, kort, sendt: mottatt.slice(for_).join("\n") };
}

test("Leivs løkke med en skymodell: kortet kommer før fila sendes, også med full tilgang. Avslag gir et nøkternt svar", async () => {
  const r = await tur({ modellId: "sky", tekst: "LES BREVET", svar: false });
  assert.equal(r.kort.length, 1);
  assert.equal(r.kort[0]!.navn, "personopplysninger");
  assert.deepEqual(r.kort[0]!.input, { kilde: "fil", filer: ["brev.txt"], funn: "fødselsnummer og helseopplysninger", mottaker: `http://127.0.0.1:${port}`, lokal: true });
  assert.equal(r.kort[0]!.alltid, false);
  assert.doesNotMatch(r.sendt, new RegExp(FNR), "fødselsnummeret skal ikke ha nådd modellen");
  assert.match(r.sendt, /Ikke sendt: «brev\.txt» ser ut til å inneholde fødselsnummer og helseopplysninger/);
  // Tillatt: innholdet sendes, og valget huskes i neste tur.
  const t = await tur({ modellId: "sky", tekst: "LES BREVET", svar: true });
  assert.equal(t.kort.length, 1);
  assert.match(t.sendt, new RegExp(FNR));
  const igjen = await tur({ modellId: "sky", tekst: "LES BREVET", svar: false, okt: hentOkt(t.okt.id)! });
  assert.equal(igjen.kort.length, 0);
  assert.match(igjen.sendt, new RegExp(FNR));
  // Uten funn: ingen kort.
  assert.equal((await tur({ modellId: "sky", tekst: "LES NOTATET" })).kort.length, 0);
});

/* ---------- «Tillat alltid» for en kommando som kan kjøre programmer (kjor1:) ---------- */

// En falsk nøkkel, satt sammen her så den ikke står i kildekoden.
const FALSK_NOKKEL = ["sk", "proj", Array.from({ length: 48 }, (_, i) => "aB3dE7gH9kM2pQ5sT8vW4xZ6"[(i * 7 + 3) % 24]).join("")].join("-");
const SKRIPTUTSKRIFT = `Søker: ${FNR}\nNOKKEL=${FALSK_NOKKEL}\n`;
/** En samtale i «Spør først» med `/bin/sh skript.sh` lagret med «Tillat alltid» (kjor1:). */
async function medLagretKommando() {
  const { lagringsnokkel } = await import("../src/agent/verktoy.ts");
  const lagret = lagringsnokkel("kjor1:/bin/sh skript.sh", arbeid, "kjor_kommando");
  assert.equal(lagret, `kjor1:/bin/sh skript.sh\u0000${fs.realpathSync(arbeid)}`);
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "sky" });
  okt.alltidTillatt.push(lagret);
  return okt;
}
// Kommandoer kjøres bare der Leiv kan beskytte arbeidsmappen (kommandosandkasse.ts).
const kanKjoreKommandoer = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec");

test("en kommando som er tillatt alltid (kjor1:), får ikke kommandokortet, men resultatet sjekkes for personopplysninger og nøkler som før", async () => {
  // Uten lagret valg kommer kommandokortet. Med valget: ingen kommandokort.
  const uten = await tur({ modellId: "sky", tekst: "KJØR SKRIPTET", svar: false, okt: nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "sky" }) });
  assert.equal(uten.kort[0]?.navn, "kjor_kommando");
  const med = await tur({ modellId: "sky", tekst: "KJØR SKRIPTET", svar: false, okt: await medLagretKommando() });
  assert.ok(!med.kort.some((k) => k.navn === "kjor_kommando"), "det lagrede valget gjelder");
  // Resultatet av kommandoen går gjennom personvernvakten uansett hvordan kommandoen ble godkjent: samme samtale, med
  // valget lagret.
  const v = lagVakt(await medLagretKommando(), [false]);
  const r = await sjekkResultat(v.vakt, "kjor_kommando", { kommando: "/bin/sh skript.sh" }, { innhold: SKRIPTUTSKRIFT }, arbeid);
  assert.equal(v.kort.length, 1);
  assert.equal(v.kort[0]!.kilde, "kommando");
  assert.match(r.innhold, /^Ikke sendt: Resultatet av kommandoen ser ut til/);
  assert.doesNotMatch(r.innhold, new RegExp(FNR));
  // Løkka sjekker resultatet uten å se på godkjenningen, og skjuler nøkler i alle resultater før de går til modellen.
  const lokke = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "lokke.ts"), "utf8");
  assert.match(lokke, /const r = await utforVerktoy\(k\.navn, k\.input, ctx\);\s*(?:\/\/[^\n]*\s*)*return personvern \? await sjekkResultat\(personvern, k\.navn, k\.input, r, arbeidsmappe\) : r;/);
  assert.match(lokke, /const r = \{ \.\.\.kjort, innhold: sladdHemmeligheter\(kjort\.innhold\)\.tekst \};/);
  const { sladdHemmeligheter } = await import("../src/agent/hemmeligheter.ts");
  const sladdet = sladdHemmeligheter(SKRIPTUTSKRIFT, []).tekst;
  assert.ok(!sladdet.includes(FALSK_NOKKEL), sladdet);
  assert.match(sladdet, /\[skjult: [^\]]+\]/);
  // Claude Code (mcp__leiv__kjor_kommando): Leivs MCP-server skjuler nøkler og sjekker personopplysninger for alle svar
  // utenom godkjenningen selv.
  const mcp = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "mcp.ts"), "utf8");
  assert.match(mcp, /if \(navn === "godkjenn" \|\| r\.sladdetAvLeiv\) return r;[\s\S]{0,200}hentMcpSvar\("sladd", \{ tekst: r\.tekst \}\);[\s\S]{0,80}return await personvernsjekk\(navn, input, \{ \.\.\.r, tekst: vasket\.tekst \}\);/);
});

test("ende til ende: en kommando som er tillatt alltid (kjor1:), får fortsatt «Sende til sky?», og nøkler i utskriften skjules", { skip: !kanKjoreKommandoer && "kommandoer kjøres bare med beskyttet arbeidsmappe (macOS)" }, async () => {
  // Skallet selv skriver ut teksten. Sandkassen på Mac lar bare programmer i systemets faste mapper kjøre, så testen
  // avhenger ikke av hvor python3 er installert på maskinen.
  fs.writeFileSync(path.join(arbeid, "skript.sh"), `printf '%s' '${SKRIPTUTSKRIFT}'\n`);
  try {
    // Kommandoen kjører i sandkassen og skriver ut fødselsnummeret og nøkkelen.
    const { utforVerktoy } = await import("../src/agent/verktoy.ts");
    const ctx = { arbeidsmappe: arbeid, tilgang: "full", malform: "bokmål", signal: new AbortController().signal, godkjenn: async () => true };
    const direkte = await utforVerktoy("kjor_kommando", { kommando: "/bin/sh skript.sh" }, ctx as never);
    assert.match(direkte.innhold, /\[avslutningskode: 0\]/, direkte.innhold);
    assert.ok(direkte.innhold.includes(SKRIPTUTSKRIFT.trim()), direkte.innhold);
    // Avslått: ingen kommandokort, men «Sende til sky?» før utskriften går til modellen.
    const avslag = await tur({ modellId: "sky", tekst: "KJØR SKRIPTET", svar: false, okt: await medLagretKommando() });
    assert.deepEqual(avslag.kort.map((k) => k.navn), ["personopplysninger"]);
    assert.equal(avslag.kort[0]!.input.kilde, "kommando");
    assert.doesNotMatch(avslag.sendt, new RegExp(FNR), "fødselsnummeret skal ikke ha nådd modellen");
    assert.ok(!avslag.sendt.includes(FALSK_NOKKEL));
    // Tillatt: utskriften sendes, men nøkkelen er skjult.
    const tillatt = await tur({ modellId: "sky", tekst: "KJØR SKRIPTET", svar: true, okt: await medLagretKommando() });
    assert.deepEqual(tillatt.kort.map((k) => k.navn), ["personopplysninger"]);
    assert.match(tillatt.sendt, new RegExp(FNR));
    assert.ok(!tillatt.sendt.includes(FALSK_NOKKEL), "nøkkelen skal ikke ha nådd modellen");
    assert.match(tillatt.sendt, /\[skjult: [^\]]+\]/);
  } finally {
    fs.rmSync(path.join(arbeid, "skript.sh"), { force: true });
  }
});

test("lokale modeller spørres det ikke om", async () => {
  const r = await tur({ modellId: "lokal", tekst: "LES BREVET", svar: false });
  assert.equal(r.kort.length, 0);
  assert.match(r.sendt, new RegExp(FNR));
});

test("vedlegg til en skymodell: kortet kommer før meldingen sendes", async () => {
  const r = await tur({ modellId: "sky", tekst: "SE PÅ VEDLEGGET", vedlegg: ["brev.txt", "notat.txt"], svar: false });
  assert.equal(r.kort.length, 1);
  assert.equal((r.kort[0]!.input as { kilde: string }).kilde, "vedlegg");
  assert.doesNotMatch(r.sendt, new RegExp(FNR));
  assert.match(r.sendt, /Møtet er flyttet/);
});

test("planlagt oppgave med en skymodell: avslått automatisk, og det står i resultatet", async () => {
  const r = await tur({ modellId: "sky", tekst: "LES BREVET", planlagt: true, svar: true });
  assert.equal(r.kort.length, 0);
  assert.doesNotMatch(r.sendt, new RegExp(FNR));
  assert.ok(r.hendelser.some((h) => h.type === "status" && h.tekst.startsWith(`Avslått automatisk: Sende «brev.txt» til http://127.0.0.1:${port}`)));
});

test("Claude Codes Read i arbeidsmappen: Leiv leser fila og viser kortet i stedet for å godkjenne uten kort", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const hendelser: Hendelse[] = [];
  let svar = false;
  const lagTur = (planlagt?: boolean) => ({
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: Hendelse) => hendelser.push(h),
    vent: async () => svar,
    ...(planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const les = (fil: string, planlagt?: boolean) => vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: path.join(arbeid, fil) } }, lagTur(planlagt));
  // Uten funn: godkjent uten kort, som før.
  assert.deepEqual(await les("notat.txt"), { godkjent: true });
  assert.equal(hendelser.length, 0);
  // Med funn: kortet, og avslaget går til Claude Code som en nøktern melding.
  const avslag = await les("brev.txt");
  assert.equal(avslag.godkjent, false);
  assert.match(avslag.melding!, /^Ikke sendt: «brev\.txt» ser ut til å inneholde fødselsnummer/);
  const kort = hendelser.find((h): h is Extract<Hendelse, { type: "godkjenning" }> => h.type === "godkjenning");
  assert.equal(kort?.navn, "personopplysninger");
  assert.equal((kort?.input as { mottaker: string }).mottaker, "Anthropic");
  // Planlagt: avslått automatisk, uten kort.
  hendelser.length = 0;
  svar = true;
  const planlagt = await les("brev.txt", true);
  assert.equal(planlagt.godkjent, false);
  assert.ok(hendelser.every((h) => h.type === "status"));
  // Avslaget gjelder resten av turen: Leivs les_fil fra MCP (samme fil og versjon) avslås uten nytt kort.
  hendelser.length = 0;
  const mcpKall = (t: ReturnType<typeof lagTur>) =>
    vurderInternGodkjenning({ okt: okt.id, personvern: true, navn: "les_fil", input: { sti: "brev.txt" }, tekst: BREV }, t);
  assert.equal((await mcpKall(lagTur())).godkjent, false);
  assert.equal(hendelser.filter((h) => h.type === "godkjenning").length, 0);
  // I neste tur (nytt Okt-objekt) spør Leiv igjen. Leivs MCP-verktøy (les_fil for Claude Code og Codex) sender funn hit
  // før resultatet går tilbake til agenten.
  const neste = { ...lagTur(), okt: hentOkt(okt.id)! };
  assert.deepEqual(await mcpKall(neste), { godkjent: true });
  assert.equal(hendelser.filter((h) => h.type === "godkjenning").length, 1);
});

test("Claude Codes Read: UTF-16 med BOM sjekkes, og en fil Leiv ikke kan lese som tekst får kort (avslås i en planlagt oppgave)", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const hendelser: Hendelse[] = [];
  const lagTur = (planlagt?: boolean) => ({
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: Hendelse) => hendelser.push(h),
    vent: async () => false,
    ...(planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const les = (fil: string, planlagt?: boolean) => vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: path.join(arbeid, fil) } }, lagTur(planlagt));
  const kortnavn = () => hendelser.flatMap((h) => (h.type === "godkjenning" ? [h.navn] : []));
  // «Unicode-tekst» fra Excel (UTF-16LE med BOM) og PowerShell (UTF-16BE med BOM).
  const tabell = `Navn\tFødselsnummer\tDiagnose\r\nKari Nordmann\t${FNR}\tdiabetes\r\n`;
  const filer: Record<string, Buffer> = {
    "excel-unicode.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(tabell, "utf16le")]),
    "powershell-be.txt": Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(tabell, "utf16le").swap16()]),
    // UTF-16 uten BOM: Leiv kan ikke vite hvordan den skal leses.
    "uten-bom.txt": Buffer.from(tabell, "utf16le"),
    "notat16.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Møtet er flyttet til torsdag.\r\n", "utf16le")]),
    "bilde.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(arbeid, navn), innhold);
  try {
    for (const f of ["excel-unicode.txt", "powershell-be.txt"]) {
      hendelser.length = 0;
      const r = await les(f);
      assert.equal(r.godkjent, false, f);
      assert.deepEqual(kortnavn(), ["personopplysninger"], f);
    }
    // Leiv kan ikke lese fila som tekst (binær, eller den finnes ikke): lesingen får kortet, også i arbeidsmappen.
    for (const f of ["uten-bom.txt", "finnes-ikke.txt"]) {
      hendelser.length = 0;
      const r = await les(f);
      assert.equal(r.godkjent, false, f);
      assert.deepEqual(kortnavn(), ["Read"], f);
    }
    // I en planlagt oppgave er ingen til stede: avslått automatisk, uten kort.
    hendelser.length = 0;
    const planlagt = await les("uten-bom.txt", true);
    assert.equal(planlagt.godkjent, false);
    assert.match(planlagt.melding!, /^Ikke lest: Leiv kunne ikke lese fila som tekst/);
    assert.deepEqual(kortnavn(), []);
    assert.ok(hendelser.some((h) => h.type === "status" && /^Avslått automatisk: Lese filen .*uten-bom\.txt/.test(h.tekst)));
    // Uten personopplysninger, og bilder (som ikke sjekkes), går som før.
    hendelser.length = 0;
    assert.deepEqual(await les("notat16.txt"), { godkjent: true });
    assert.deepEqual(await les("bilde.png"), { godkjent: true });
    assert.deepEqual(await les("notat16.txt", true), { godkjent: true });
    assert.equal(hendelser.length, 0);
  } finally {
    for (const navn of Object.keys(filer)) fs.rmSync(path.join(arbeid, navn), { force: true });
  }
});

/** Tekst i UTF-32 med BOM, med de fire bytene per tegn i den rekkefølgen `koding` sier. */
function utf32(tekst: string, koding: "le" | "be"): Buffer {
  const tegn = [0xfeff, ...[...tekst].map((t) => t.codePointAt(0)!)];
  const b = Buffer.alloc(tegn.length * 4);
  tegn.forEach((t, i) => (koding === "le" ? b.writeUInt32LE(t, i * 4) : b.writeUInt32BE(t, i * 4)));
  return b;
}

test("Claude Codes Read: UTF-32 med BOM sjekkes som tekst", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const hendelser: Hendelse[] = [];
  const lagTur = (planlagt?: boolean) => ({
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: Hendelse) => hendelser.push(h),
    vent: async () => false,
    ...(planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const les = (fil: string, planlagt?: boolean) => vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: path.join(arbeid, fil) } }, lagTur(planlagt));
  const kortnavn = () => hendelser.flatMap((h) => (h.type === "godkjenning" ? [h.navn] : []));
  const tabell = `Navn\tFødselsnummer\tDiagnose\r\nKari Nordmann\t${FNR}\tdiabetes\r\n`;
  const filer: Record<string, Buffer> = {
    "utf32le.txt": utf32(tabell, "le"),
    "utf32be.txt": utf32(tabell, "be"),
    "notat32.txt": utf32("Møtet er flyttet til torsdag.\r\n", "le"),
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(arbeid, navn), innhold);
  try {
    for (const f of ["utf32le.txt", "utf32be.txt"]) {
      hendelser.length = 0;
      assert.equal((await les(f)).godkjent, false, f);
      assert.deepEqual(kortnavn(), ["personopplysninger"], f);
      hendelser.length = 0;
      assert.equal((await les(f, true)).godkjent, false, `${f} (planlagt)`);
      assert.deepEqual(kortnavn(), [], `${f} (planlagt)`);
    }
    hendelser.length = 0;
    assert.deepEqual(await les("notat32.txt"), { godkjent: true });
    assert.equal(hendelser.length, 0);
  } finally {
    for (const navn of Object.keys(filer)) fs.rmSync(path.join(arbeid, navn), { force: true });
  }
});

test("«Tillat alltid» vises ikke på kortet for en fil Leiv ikke kan lese, og svaret gjelder bare den gangen", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const hendelser: Hendelse[] = [];
  let svar: false | true | "alltid" = "alltid";
  const tur = { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: Hendelse) => hendelser.push(h), vent: async () => svar };
  const les = (fil: string) => vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: path.join(arbeid, fil) } }, tur);
  const kort = () => hendelser.flatMap((h) => (h.type === "godkjenning" ? [h] : []));
  fs.writeFileSync(path.join(arbeid, "data.bin"), Buffer.from([0, 1, 2, 3]));
  fs.writeFileSync(path.join(arbeid, "liste16.txt"), Buffer.from(`Navn\tFødselsnummer\nKari\t${FNR}\n`, "utf16le"));
  try {
    assert.deepEqual(await les("data.bin"), { godkjent: true });
    assert.deepEqual(kort().map((k) => [k.navn, k.alltid]), [["Read", false]]);
    assert.deepEqual(okt.alltidTillatt, []);
    // Neste fil Leiv ikke kan lese, får kortet igjen.
    hendelser.length = 0;
    svar = false;
    assert.equal((await les("liste16.txt")).godkjent, false);
    assert.deepEqual(kort().map((k) => k.navn), ["Read"]);
    // Det samme når en regel for mappen allerede er lagret (fra en eldre versjon av Leiv).
    const mappe = fs.realpathSync(arbeid);
    okt.alltidTillatt.push(`fil:Read@${mappe}`);
    hendelser.length = 0;
    assert.equal((await les("liste16.txt")).godkjent, false);
    assert.deepEqual(kort().map((k) => k.navn), ["Read"]);
    // Filer Leiv kan lese, går som før uten kort.
    hendelser.length = 0;
    assert.deepEqual(await les("notat.txt"), { godkjent: true });
    assert.equal(hendelser.length, 0);
  } finally {
    for (const f of ["data.bin", "liste16.txt"]) fs.rmSync(path.join(arbeid, f), { force: true });
  }
});

test("Claude Codes Read: BOM for UTF-32 med annen tekst etter gir kort", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const hendelser: Hendelse[] = [];
  const lagTur = (planlagt?: boolean) => ({
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: Hendelse) => hendelser.push(h),
    vent: async () => false,
    ...(planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const les = (fil: string, planlagt?: boolean) => vurderInternGodkjenning({ okt: okt.id, navn: "Read", input: { file_path: path.join(arbeid, fil) } }, lagTur(planlagt));
  const kortnavn = () => hendelser.flatMap((h) => (h.type === "godkjenning" ? [h.navn] : []));
  const tabell = `Navn\tFødselsnummer\tDiagnose\nKari Nordmann\t${FNR}\tdiabetes\n`;
  const filer: Record<string, Buffer> = {
    // Claude Code leser FF FE som UTF-16LE og 00 00 FE FF som UTF-8.
    "fffe0000-utf16le.txt": Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from(tabell, "utf16le")]),
    "fffe0000-utf8.txt": Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from(tabell)]),
    "0000feff-utf8.txt": Buffer.concat([Buffer.from([0, 0, 0xfe, 0xff]), Buffer.from(tabell)]),
    "0000feff-utf8-skjev.txt": Buffer.concat([Buffer.from([0, 0, 0xfe, 0xff]), Buffer.from(`x${tabell}`)]),
    // Gyldig UTF-32LE der den andre halvdelen av hvert tegn (slik UTF-16LE leser det) er et siffer.
    "fffe0000-utenfor-bmp.txt": Buffer.concat([
      Buffer.from([0xff, 0xfe, 0, 0]),
      ...[...FNR].map((s) => Buffer.from([s.charCodeAt(0), 0, 1, 0])),
    ]),
  };
  for (const [navn, innhold] of Object.entries(filer)) fs.writeFileSync(path.join(arbeid, navn), innhold);
  try {
    for (const f of Object.keys(filer)) {
      hendelser.length = 0;
      assert.equal((await les(f)).godkjent, false, f);
      assert.equal(kortnavn().length, 1, f);
      hendelser.length = 0;
      assert.equal((await les(f, true)).godkjent, false, `${f} (planlagt)`);
    }
  } finally {
    for (const navn of Object.keys(filer)) fs.rmSync(path.join(arbeid, navn), { force: true });
  }
});

test("kortet for et søk der Leiv sjekket hele fila: det er fila som ser ut til å inneholde fødselsnummer", () => {
  assert.deepEqual(personverntekst({ kilde: "sokfil", filer: ["saker/elevliste.txt"], funn: "fødselsnummer", mottaker: "Anthropic" }), {
    tittel: "Sende til sky?",
    funn: "elevliste.txt ser ut til å inneholde fødselsnummer.",
    mottaker: "Leiv kan ikke vite sikkert hva søket sender. Treffene sendes til Anthropic hvis du tillater det.",
    lokal: false,
    tillatt: "Sendt til Anthropic",
    avslatt: "Ikke sendt",
  });
  assert.equal(personvernmelding("sokfil", ["elevliste.txt"], "Anthropic", finnPersonopplysninger(`Fnr: ${FNR}`)!, false).split(",")[0], "Ikke sendt: «elevliste.txt» ser ut til å inneholde fødselsnummer");
});

test("«Tillat» på et søk der Leiv sjekket hele fila, gjelder bare søket, ikke en senere lesing av hele fila", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const a = lagVakt(okt, [true, false]);
  // Treffene selv har ikke fødselsnummeret, men fila har det (Leiv sjekket hele fila).
  const sok = { ...del("elevliste.txt"), heleFila: true };
  assert.deepEqual((await a.vakt.slipp("sok", [sok])).holdt, []);
  assert.equal(a.kort.length, 1);
  assert.equal(a.kort[0].kilde, "sokfil");
  // Valget huskes med en egen nøkkel for søket, ikke for fila, så modellbyttet ser at innhold er sendt til Anthropic.
  assert.deepEqual(okt.personvernTillatt, ["Anthropic|sok:fil:elevliste.txt|1|1"]);
  const { personvernFraAndre } = await import("../src/agent/modellbytte.ts");
  assert.deepEqual(personvernFraAndre(okt.personvernTillatt!, "OpenAI"), ["Anthropic|sok:fil:elevliste.txt|1|1"]);
  const { personvernMottakere } = await import("../ui/src/komponenter/samtale/byttevalg.ts");
  assert.deepEqual(personvernMottakere(okt.personvernTillatt), ["Anthropic"]);
  // Senere lesing av hele fila (samme versjon) får kortet igjen.
  const r = await a.vakt.slipp("fil", [del("elevliste.txt")]);
  assert.equal(a.kort.length, 2);
  assert.equal(r.holdt.length, 1);
});

/* ---------- Navn med nummer i meldingen til agenten ---------- */

/** En egen arbeidsmappe med en fil der fødselsnummeret står i navnet, ikke i innholdet. */
function mappeMedNummerINavnet() {
  const mappe = fs.mkdtempSync(path.join(rot, "navn-"));
  const navn = `klage_${FNR}.txt`;
  fs.writeFileSync(path.join(mappe, navn), "Klagen gjelder faktura for mars.\n");
  fs.writeFileSync(path.join(mappe, "notat.txt"), "Faktura for april er betalt.\n");
  return { mappe, navn };
}

test("et filnavn med fødselsnummer står ikke i resultatet etter «Avslå», verken i en samtale eller i en planlagt oppgave", async () => {
  const { utforVerktoy } = await import("../src/agent/verktoy.ts");
  const { mappe, navn } = mappeMedNummerINavnet();
  const ctx = { arbeidsmappe: mappe, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const treff = await utforVerktoy("sok_i_filer", { monster: "[Ff]aktura" }, ctx);
  assert.match(treff.innhold, new RegExp(FNR));
  for (const planlagt of [false, true]) {
    const v = lagVakt(nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" }), [false], { planlagt });
    const r = await sjekkResultat(v.vakt, "sok_i_filer", { monster: "[Ff]aktura" }, treff, mappe);
    assert.doesNotMatch(r.innhold, new RegExp(FNR));
    assert.match(r.innhold, /^notat\.txt:1: Faktura for april er betalt\.\n\nIkke sendt: Treffene fra en fil ser ut til å inneholde fødselsnummer/);
    assert.match(r.innhold, /Navn med slike nummer er ikke tatt med her\./);
    // Kortet og statuslinjen på maskinen viser hele navnet.
    if (planlagt) {
      assert.equal(v.kort.length, 0);
      assert.ok(v.hendelser.some((h) => h.type === "status" && h.tekst.includes(navn)));
    } else {
      assert.deepEqual(v.kort[0]?.filer, [navn]);
    }
  }
});

test("meldingen til agenten bruker en nøytral betegnelse for navn med nummer, og vanlige navn som før", () => {
  const fant = finnPersonopplysninger(`Fnr: ${FNR}`)!;
  const navn = `saker/vedtak_${FNR}.pdf`;
  const ingen = (kilde: Parameters<typeof personvernmelding>[0], filer: string[]) => {
    const m = personvernmelding(kilde, filer, "OpenAI", fant, false);
    assert.doesNotMatch(m, new RegExp(FNR));
    return m.split(" ser ut til")[0];
  };
  assert.equal(ingen("fil", [navn]), "Ikke sendt: En fil");
  assert.equal(ingen("fil", ["brev.txt", navn]), "Ikke sendt: «brev.txt» og en fil");
  assert.equal(ingen("sok", [navn, `b_${DNR}.txt`]), "Ikke sendt: Treffene fra 2 filer");
  assert.equal(ingen("sokfil", [navn]), "Ikke sendt: En fil");
  assert.equal(ingen("vedlegg", [navn]), "Ikke sendt: Et vedlegg");
  assert.equal(ingen("vedlegg", ["brev.txt", navn]), "Ikke sendt: Vedleggene «brev.txt» og ett vedlegg til");
  assert.equal(ingen("mappe", [`kari_${FNR}`]), "Ikke sendt: Filnavnene i en mappe");
  assert.equal(ingen("kobling", [`/Users/kari/${FNR}.txt`]), "Ikke sendt: Innholdet fra koblingen");
  assert.equal(ingen("fil", ["brev.txt"]), "Ikke sendt: «brev.txt»");
  assert.doesNotMatch(personvernmelding("fil", ["brev.txt"], "OpenAI", fant, false), /Navn med slike nummer/);
});

test("Leivs søk gjennom MCP: treff som holdes tilbake, sendes ikke til Claude Code eller Codex, og navnet med nummer heller ikke", async () => {
  const { mappe } = mappeMedNummerINavnet();
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst", modellId: "claude" });
  lagreOkt(okt);
  const tekst = `klage_${FNR}.txt:1: Klagen gjelder faktura for mars.\nnotat.txt:1: Faktura for april er betalt.`;
  for (const planlagt of [false, true]) {
    const tur = {
      okt: hentOkt(okt.id)!,
      arbeidsmappe: mappe,
      signal: new AbortController().signal,
      emit: () => {},
      vent: async () => false,
      ...(planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
    };
    const r = await vurderInternGodkjenning({ okt: okt.id, personvern: true, navn: "sok_i_filer", input: { monster: "aktura" }, tekst }, tur);
    assert.equal(r.godkjent, false);
    assert.doesNotMatch(r.melding!, new RegExp(FNR));
    assert.match(r.melding!, /^notat\.txt:1: Faktura for april er betalt\.\n\nIkke sendt: Treffene fra en fil/);
  }
});

/** `personvern` til `byggKontekst` slik Leivs løkke lager den: vakten får vedleggene med `vedleggsdeler`. */
function vedleggsvern(mappe: string, v: ReturnType<typeof lagVakt>, sjekket: { sti: string; tekst: string }[] = []) {
  return async (filer: { sti: string; tekst: string }[]) => {
    sjekket.push(...filer);
    const s = await v.vakt.slipp("vedlegg", vedleggsdeler(mappe, filer));
    return { holdt: s.holdt.map((d) => d.navn), melding: s.melding };
  };
}

test("vedlegg: navnet sjekkes også, og et navn med nummer står ikke i blokken når vedlegget holdes tilbake", async () => {
  const { mappe, navn } = mappeMedNummerINavnet();
  const sjekket: { sti: string; tekst: string }[] = [];
  const v = lagVakt(nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" }), [false]);
  const kontekst = await byggKontekst({
    arbeidsmappe: mappe,
    vedlegg: ["notat.txt", navn, `borte_${FNR}.txt`],
    personvern: vedleggsvern(mappe, v, sjekket),
  });
  // Innholdet har ikke noe nummer, men navnet har det: navnet sjekkes for seg. Et vedlegg som ikke finnes, sjekkes med navnet.
  assert.deepEqual(sjekket.map((f) => f.sti), ["notat.txt", navn, `borte_${FNR}.txt`]);
  assert.doesNotMatch(sjekket[1]!.tekst, new RegExp(FNR));
  assert.deepEqual(v.kort[0]?.filer, [navn, `borte_${FNR}.txt`]);
  assert.doesNotMatch(kontekst, new RegExp(FNR));
  assert.match(kontekst, /<fil sti="vedlegg 2 av 3">\n\[Ikke sendt: 2 vedlegg ser ut til/);
  assert.match(kontekst, /<fil sti="vedlegg 3 av 3">/);
  assert.match(kontekst, /<fil sti="notat\.txt">\nFaktura for april er betalt\./);
});

/** Fire lange tall som ikke er fødselsnummer (ordrenumre), så regelen om hvert fjerde tall slår inn for et nummer til. */
const ORDRE = ["20000000000", "20000007919", "20000015838", "20000023757"];

test("vedlegg: et navn med fødselsnummer gir kortet også når innholdet har mange andre lange tall", async () => {
  const mappe = fs.mkdtempSync(path.join(rot, "ordre-"));
  const navn = `klage_${FNR}.csv`;
  const innhold = `ordre;belop\n${ORDRE.map((o) => `${o};100`).join("\n")}\n`;
  fs.writeFileSync(path.join(mappe, navn), innhold);
  // Sjekket under ett blir navnet borte i mengden, men alene gir det treff.
  assert.equal(finnPersonopplysninger(`${navn}\n${innhold}`), null);
  assert.ok(finnPersonopplysninger(navn));
  const v = lagVakt(nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" }), [false]);
  const kontekst = await byggKontekst({ arbeidsmappe: mappe, vedlegg: [navn], personvern: vedleggsvern(mappe, v) });
  assert.deepEqual(v.kort[0]?.filer, [navn]);
  assert.doesNotMatch(kontekst, new RegExp(FNR));
  assert.match(kontekst, /<fil sti="vedlegg 1 av 1">\n\[Ikke sendt: Et vedlegg ser ut til/);
});

test("sok_i_filer: et filnavn med fødselsnummer gir kortet også når treffet har mange andre lange tall", async () => {
  const navn = `ordre_${FNR}.csv`;
  const treff = { innhold: `${navn}:2: ${ORDRE.join(";")}\nnotat.txt:1: Ordre er sendt.` };
  assert.equal(finnPersonopplysninger(treff.innhold.split("\n")[0]!), null, "under ett blir navnet borte i mengden");
  const v = lagVakt(nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }), [false]);
  const r = await sjekkResultat(v.vakt, "sok_i_filer", { monster: "rdre" }, treff, arbeid);
  assert.deepEqual(v.kort[0]?.filer, [navn]);
  assert.doesNotMatch(r.innhold, new RegExp(FNR));
  assert.match(r.innhold, /^notat\.txt:1: Ordre er sendt\.\n\nIkke sendt: Treffene fra en fil/);
});

/** En mappe med et register: 20 rader med fødselsnummer, og Ola Nordmann på én av dem. */
function mappeMedRegister() {
  const mappe = fs.mkdtempSync(path.join(rot, "register-"));
  const rader = Array.from({ length: 20 }, (_, i) => `${i === 0 ? "Ola Nordmann" : `Person ${i + 1}`};${lagNummer(`${String(i + 1).padStart(2, "0")}0387`)}`);
  fs.writeFileSync(path.join(mappe, "register.csv"), `navn;fodselsnummer\n${rader.join("\n")}\n`);
  return mappe;
}

test("«Tillat» på treffene fra et søk gjelder bare treffene: les_fil av hele fila gir kortet igjen", async () => {
  const mappe = mappeMedRegister();
  const { utforVerktoy } = await import("../src/agent/verktoy.ts");
  const ctx = { arbeidsmappe: mappe, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" });
  const v = lagVakt(okt, [true, false], { mottaker: "OpenAI" });
  const treff = await utforVerktoy("sok_i_filer", { monster: "Ola" }, ctx);
  assert.equal(treff.innhold.split("\n").filter((l) => l.startsWith("register.csv:")).length, 1);
  assert.equal((await sjekkResultat(v.vakt, "sok_i_filer", { monster: "Ola" }, treff, mappe)).innhold, treff.innhold);
  assert.equal(v.kort[0]!.kilde, "sok");
  // Det samme søket i den samme versjonen av fila: valget gjelder, og kortet kommer ikke igjen.
  assert.equal((await sjekkResultat(v.vakt, "sok_i_filer", { monster: "Ola" }, treff, mappe)).innhold, treff.innhold);
  assert.equal(v.kort.length, 1);
  // Hele fila har 20 fødselsnumre: brukeren tillot bare treffene, så Leiv spør igjen.
  const hele = await utforVerktoy("les_fil", { sti: "register.csv" }, ctx);
  const r = await sjekkResultat(v.vakt, "les_fil", { sti: "register.csv" }, hele, mappe);
  assert.equal(v.kort.length, 2);
  assert.equal(v.kort[1]!.kilde, "fil");
  assert.equal(r.feil, true);
  assert.doesNotMatch(r.innhold, new RegExp(lagNummer("050387")));
});

test("«Tillat» på noen av linjene i les_fil gjelder bare dem, og tillatt hele fila gjelder også treffene", async () => {
  const mappe = mappeMedRegister();
  const { utforVerktoy } = await import("../src/agent/verktoy.ts");
  const ctx = { arbeidsmappe: mappe, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const okt = nyOkt({ arbeidsmappe: mappe, tilgang: "spor-forst" });
  const v = lagVakt(okt, [true, true], { mottaker: "OpenAI" });
  const input = { sti: "register.csv", fra_linje: 2, antall_linjer: 1 };
  const linje = await utforVerktoy("les_fil", input, ctx);
  assert.match(linje.innhold, /^\[Linje 2–2 av /);
  assert.equal((await sjekkResultat(v.vakt, "les_fil", input, linje, mappe)).innhold, linje.innhold);
  assert.equal(v.kort.length, 1);
  // Hele fila: nytt kort. Brukeren tillater den.
  const hele = await utforVerktoy("les_fil", { sti: "register.csv" }, ctx);
  assert.equal((await sjekkResultat(v.vakt, "les_fil", { sti: "register.csv" }, hele, mappe)).innhold, hele.innhold);
  assert.equal(v.kort.length, 2);
  // Er hele fila tillatt, gjelder det også et søk og noen av linjene i den samme versjonen.
  const treff = await utforVerktoy("sok_i_filer", { monster: "Person 7;" }, ctx);
  assert.equal((await sjekkResultat(v.vakt, "sok_i_filer", { monster: "Person 7;" }, treff, mappe)).innhold, treff.innhold);
  const andre = { sti: "register.csv", fra_linje: 5, antall_linjer: 3 };
  const tre = await utforVerktoy("les_fil", andre, ctx);
  assert.equal((await sjekkResultat(v.vakt, "les_fil", andre, tre, mappe)).innhold, tre.innhold);
  assert.equal(v.kort.length, 2);
});
