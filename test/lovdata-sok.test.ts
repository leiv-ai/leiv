/**
 * Fritekstsøket i lovene: «farlig skolevei» ga brannfarlige varer og farlige hunder, og verken
 * «farlig skolevei» eller «skoleskyss» fant opplæringslova § 4-1, som er skrevet på nynorsk («farleg», «skolen», «vegen»).
 * - Bokmål og nynorsk og bøyde former har samme grunnform (src/grunnform.ts), etter regler og ikke en ordliste.
 * - Hele ord rangeres over delord («farlig» over «brannfarlig»), og treff på alle ordene over treff på ett.
 * - Et sjeldent sammensatt ord deles: «skoleskyss» finner «skyss til skolen».
 * Paragrafene er forkortet fra det ekte datasettet. Mot alle 753 lovene gir «skoleskyss» § 4-1 øverst, og «farlig skolevei»
 * gir § 4-1, 4-3, 21-3 og 28-7 i opplæringslova foran alle andre lover.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lovsok-"));
process.env.LEIV_HJEM = hjem;

const { tolkLov, sokLov } = await import("../src/lovdata.ts");
const { grunnform, delSammensatt } = await import("../src/grunnform.ts");
const { skrivJson } = await import("../src/stier.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const hode = (refid: string, tittel: string, kort: string) =>
  `<!DOCTYPE html><html><body><header><dl><dd class="dokid">NL/${refid}</dd><dd class="refid">${refid}</dd>` +
  `<dd class="title">${tittel}</dd><dd class="titleShort">${kort}</dd><dd class="dateInForce">2009-01-01</dd>` +
  `<dd class="lastChangeInForce">2026-07-01</dd></dl></header><main class="documentBody">`;
const para = (id: string, overskrift: string, tekst: string) =>
  `<article class="legalArticle" data-name="${id}" id="${id}"><h3 class="legalArticleHeader"><span class="legalArticleValue">x</span>. <span class="legalArticleTitle">${overskrift}</span></h3><article class="legalP">${tekst}</article></article>`;
const lov = (refid: string, tittel: string, kort: string, ...deler: string[]) => `${hode(refid, tittel, kort)}${deler.join("\n")}</main></body></html>`;

const OPPL = lov(
  "lov/2023-06-09-30",
  "Lov om grunnskoleopplæringa og den vidaregåande opplæringa (opplæringslova)",
  "Opplæringslova",
  para(
    "§4-1",
    "Rett til skyss til og frå skolen for elevar i grunnskolen",
    "Elevar på 1. trinn har rett til gratis skyss dersom dei bur meir enn to kilometer frå skolen. Elevar har rett til gratis skyss dersom ein del av vegen er særleg farleg eller vanskeleg.",
  ),
  para("§4-3", "Krav om forsvarleg skyss", "Når fylkeskommunen skal vurdere om dagleg skyss er forsvarleg, skal det særleg leggjast vekt på kor lang og farleg skolevegen er."),
  para("§29-1", "Klageinstans for enkeltvedtak", "Departementet er klageinstans for enkeltvedtak om skoleskyss etter kapittel 4."),
);
const BRANN = lov(
  "lov/1971-06-21-1",
  "Lov om brannfarlige varer (Svalbard)",
  "Brannfarligvareloven (Svalbard)",
  para("§2", "Brannfarlige varer", "Brannfarlig vare er etter denne lov: a. Vare i flytende eller halvfast form som har et flammepunkt ved høyst + 55° C (brannfarlig væske). Brannfarlig gass og brannfarlig fast stoff."),
);
const HUND = lov("lov/2003-07-04-74", "Lov om hundehold (hundeloven)", "Hundeloven – hul", para("§19", "Farlige hunder", "Kongen kan gi forskrift om forbud mot hunder som kan være farlige for mennesker."));
const VEG = lov(
  "lov/1965-06-18-4",
  "Vegtrafikklov (vegtrafikkloven)",
  "Vegtrafikkloven – vtrl",
  para("§40a", "Ansvar for trafikksikkerhetsarbeid", "Fylkeskommunen har ansvar for å tilrå og samordne tiltak for å fremme trafikksikkerheten i fylket, også for skoleskyss."),
);

// Paragrafnumre med bindestrek, og korte ord som får samme grunnform som lengre ord.
const AML = lov(
  "lov/2005-06-17-62",
  "Lov om arbeidsmiljø, arbeidstid og stillingsvern mv. (arbeidsmiljøloven)",
  "Arbeidsmiljøloven – aml",
  para("§14-9", "Fast og midlertidig ansettelse", "Arbeidstaker skal ansettes fast. Avtale om midlertidig ansettelse kan likevel inngås når arbeidet er av midlertidig karakter."),
  para("§14-11", "Virkninger av brudd på reglene om fast og midlertidig ansettelse", "Dersom det foreligger brudd på bestemmelsene i §§ 14-9 eller 14-10, skal retten avsi dom for at det foreligger et fast arbeidsforhold."),
  para("§9-14", "Tall i en annen rekkefølge", "Paragrafen viser til kapittel 9 og kapittel 14 i en annen lov, men ikke til paragrafen det spørres etter."),
);
const FTRL = lov(
  "lov/1997-02-28-19",
  "Lov om folketrygd (folketrygdloven)",
  "Folketrygdloven – ftrl",
  para("§12-9", "Fastsetting av inntekt før og etter uførhet", "Inntekt før uførhet fastsettes til personens normale årsinntekt før uføretidspunktet."),
);
const VTRL2 = lov(
  "lov/1965-06-18-5",
  "Lov om førerkort (testlov)",
  "Førerkortloven",
  para("§33", "Tap av retten til å føre motorvogn", "Den som er fører av motorvogn, kan miste retten til å føre motorvogn."),
);

skrivJson(path.join(hjem, "lovdata", "indeks.json"), {
  hentet: new Date().toISOString(),
  lover: [BRANN, HUND, VEG, OPPL, AML, FTRL, VTRL2].map((h) => tolkLov(h)!),
});

type Treff = Exclude<ReturnType<typeof sokLov>, { feil: string }>;
const sok = (q: string): string[] => {
  const r = sokLov(q, 20);
  assert.ok(Array.isArray(r), JSON.stringify(r));
  return (r as Treff).map((t) => `${t.korttittel} ${t.paragraf}`);
};

test("grunnform: bokmål, nynorsk og bøyde former blir like, etter regler", () => {
  const like = [
    ["farlig", "farleg", "farlige", "farlege"],
    ["skolevei", "skoleveg", "skoleveien", "skolevegen"],
    ["vei", "veg", "veien", "vegen", "vegar", "veier"],
    ["særlig", "særleg"],
    ["gjeldende", "gjeldande"],
    ["følgende", "følgjande"],
    ["søker", "søkjar", "søkere", "søkjarar"],
    ["lærer", "lærar", "lærere", "lærarar", "lærarane", "lærerne"],
    ["hviletid", "kviletid"],
    ["sikkerhet", "sikkerheten"],
    ["myndigheten", "myndigheita"],
    ["kvalitet", "kvaliteten", "kvaliteter"],
    ["skjema", "skjemaet", "skjemaa"],
    ["klages", "klagast", "klage"],
    ["arbeidsløs", "arbeidslaus", "arbeidslause"],
    ["behandlingen", "behandlingens", "behandling"],
  ];
  for (const gruppe of like) {
    const former = new Set(gruppe.map(grunnform));
    assert.equal(former.size, 1, `${gruppe.join(", ")} → ${[...former].join(", ")}`);
  }
  // Korte ord og tall står som de er (søket krever dem som hele ord, se lovdata-henvisning.test.ts).
  assert.equal(grunnform("art"), "art");
  assert.equal(grunnform("14"), "14");
  // Forskjellige ord forblir forskjellige.
  assert.notEqual(grunnform("farlig"), grunnform("brannfarlig"));
  assert.notEqual(grunnform("skyss"), grunnform("skoleskyss"));
});

test("delSammensatt deler et sammensatt ord i to kjente ord, med og uten binde-s", () => {
  const kjente = new Set(["skol", "skyss", "vei", "arbeid", "giv"].map((o) => grunnform(o)));
  const kjent = (g: string) => kjente.has(g);
  assert.deepEqual(delSammensatt("skoleskyss", kjent), [grunnform("skole"), "skyss"]);
  assert.deepEqual(delSammensatt("skolevei", kjent), [grunnform("skole"), "vei"]);
  assert.deepEqual(delSammensatt("arbeidsgiver", kjent), ["arbeid", grunnform("giver")]);
  assert.equal(delSammensatt("farlig", kjent), null);
});

test("«farlig skolevei» og «farleg skoleveg» gir skyss i opplæringslova først, ikke brannfarlige varer", () => {
  for (const q of ["farlig skolevei", "farleg skoleveg", "Farlig skolevei"]) {
    const t = sok(q);
    assert.deepEqual(t.slice(0, 2).sort(), ["Opplæringslova § 4-1", "Opplæringslova § 4-3"], `${q}: ${t.join(" | ")}`);
    // Hele ord foran delord: «Farlige hunder» foran «Brannfarlige varer».
    assert.ok(t.indexOf("Hundeloven – hul § 19") < t.indexOf("Brannfarligvareloven (Svalbard) § 2"), `${q}: ${t.join(" | ")}`);
  }
});

test("«skoleskyss» finner § 4-1 (skyss til og frå skolen) og paragrafene med selve ordet", () => {
  const t = sok("skoleskyss");
  assert.ok(t.slice(0, 3).includes("Opplæringslova § 4-1"), t.join(" | "));
  assert.ok(t.includes("Opplæringslova § 29-1") && t.includes("Vegtrafikkloven – vtrl § 40a"), t.join(" | "));
  // Uten ord som passer: ingen treff.
  assert.deepEqual(sok("ukjentord"), []);
});

test("hele ord rangeres over delord, og alle ordene over ett", () => {
  const farlig = sok("farlig");
  assert.equal(farlig.at(-1), "Brannfarligvareloven (Svalbard) § 2", farlig.join(" | "));
  const skyss = sok("skyss fylkeskommunen");
  assert.equal(skyss[0], "Opplæringslova § 4-3", skyss.join(" | "));
});

test("sok_lov for agenten gir samme treff, med verdiene hent_paragraf trenger", async () => {
  const svar = await utforVerktoy(
    "sok_lov",
    { sporring: "farlig skolevei" },
    { arbeidsmappe: hjem, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true },
  );
  const tekst = typeof svar === "string" ? svar : JSON.stringify(svar);
  assert.match(tekst, /Opplæringslova § 4-1/);
  assert.match(tekst, /hent_paragraf: lov «lov\/2023-06-09-30», paragraf «§4-1»/);
  // Utdraget begynner ved søkeordet, også når det står på nynorsk.
  assert.match(tekst, /farleg/);
});

const ctx = () => ({ arbeidsmappe: hjem, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

test("sok_lov tar imot query, q og search når skjemaet ikke er lastet, og et tomt søk gir en feil", async () => {
  for (const felt of ["query", "q", "search", "søk", "tekst"]) {
    const r = await utforVerktoy("sok_lov", { [felt]: "farlig skolevei" }, ctx());
    assert.equal(r.feil, undefined, felt);
    assert.match(r.innhold, /Opplæringslova § 4-1/, felt);
  }
  const tom = await utforVerktoy("sok_lov", {}, ctx());
  assert.equal(tom.feil, true);
  assert.match(tom.innhold, /sporring/);
  assert.doesNotMatch(tom.innhold, /Ingen treff/);
});

test("et paragrafnummer med bindestrek er ett søkeord: «14-9» deles ikke i 14 og 9", () => {
  const t = sok("14-9");
  assert.equal(t[0], "Arbeidsmiljøloven – aml § 14-9", t.join(" | "));
  assert.ok(t.includes("Arbeidsmiljøloven – aml § 14-11"), "paragrafen som viser til § 14-9, er med");
  assert.ok(!t.includes("Arbeidsmiljøloven – aml § 9-14"), `9 og 14 hver for seg er ikke et treff: ${t.join(" | ")}`);
  assert.equal(sok("midlertidig ansettelse 14-9")[0], "Arbeidsmiljøloven – aml § 14-9");
});

test("«fører» treffer ikke «før», selv om grunnformen er lik", () => {
  const t = sok("fører");
  assert.ok(t.includes("Førerkortloven § 33"), t.join(" | "));
  assert.ok(!t.includes("Folketrygdloven – ftrl § 12-9"), t.join(" | "));
});

test("søket gir samme treff når «å» er skrevet som a med ring over (NFD)", () => {
  const nfc = "farleg skoleveg på skolen";
  assert.deepEqual(sok(nfc.normalize("NFD")), sok(nfc));
});

test("utdraget viser stedet med flest søkeord og begynner ved et ordskille", () => {
  const r = sokLov("farlig skolevei", 20) as Treff;
  const t41 = r.find((t) => t.paragraf === "§ 4-1")!;
  assert.match(t41.utdrag, /særleg farleg/);
  for (const t of r) {
    // «… » foran betyr at utdraget ikke begynner først i teksten: da begynner det likevel med et helt ord.
    const m = /^… (\S+)/.exec(t.utdrag);
    if (m) assert.match(m[1]!, /^[\p{Lu}\p{Ll}\d(«"§]/u, t.utdrag);
  }
});

test("søkeindeksen lagres ved siden av indeks.json og gir de samme treffene i en ny prosess, også når filen er ødelagt", async () => {
  const forventet = sok("farlig skolevei");
  const fil = path.join(hjem, "lovdata", "sokeindeks.bin");
  assert.ok(fs.existsSync(fil), "søkeindeksen er lagret");
  // En ny modulinstans er som en ny prosess (MCP-serveren i en ny samtale): indeksen leses fra filen, ikke bygget og skrevet på nytt.
  const skrevet = fs.statSync(fil).mtimeMs;
  const ny = (await import(`../src/lovdata.ts?ny=${Date.now()}`)) as typeof import("../src/lovdata.ts");
  const treff = (q: string) => (ny.sokLov(q, 20) as Treff).map((t) => `${t.korttittel} ${t.paragraf}`);
  assert.deepEqual(treff("farlig skolevei"), forventet);
  assert.equal(fs.statSync(fil).mtimeMs, skrevet);
  fs.writeFileSync(fil, "ødelagt");
  const tredje = (await import(`../src/lovdata.ts?tredje=${Date.now()}`)) as typeof import("../src/lovdata.ts");
  assert.deepEqual((tredje.sokLov("farlig skolevei", 20) as Treff).map((t) => `${t.korttittel} ${t.paragraf}`), forventet);
  assert.ok(fs.statSync(fil).size > 100, "en ødelagt fil blir skrevet på nytt");
});
