/**
 * Fødselsnummer i tabeller og dataformater: CSV med komma, semikolon og tabulator, felt i anførselstegn, JSON-lister og
 * filnavn med understrek. Nummeret gjenkjennes når det står alene i et felt, også med tall i feltene rundt. Desimaltall med
 * punktum og lengre tall regnes fortsatt ikke. Mot de ekte modulene, og ende til ende gjennom `les_fil` og vakten.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-fnr-csv-"));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem);
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { finnPersonopplysninger } = await import("../src/personopplysninger.ts");
const { lagPersonvernvakt, sjekkResultat } = await import("../src/agent/personvern.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { nyOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** Et gyldig fødselsnummer (kontrollsifrene regnes ut) for en dato «DDMMÅÅ». */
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
const ANDRE = ["010190", "020291", "030392", "040493"].map((d) => lagNummer(d));

test("fødselsnummer i CSV, JSON og filnavn gjenkjennes, også med tall i feltene rundt", () => {
  const formater: Record<string, string> = {
    "komma, tall foran og etter": `nr,fodselsnummer,alder\n1,${FNR},42\n`,
    "komma, nummeret sist": `nr,fodselsnummer\n1,${FNR}\n`,
    "komma, nummeret først": `${FNR},42\n`,
    semikolon: `nr;fodselsnummer;alder\n1;${FNR};42\n`,
    tabulator: `nr\tfodselsnummer\talder\n1\t${FNR}\t42\n`,
    "anførselstegn og komma": `"1","${FNR}","42"\n`,
    "enkle anførselstegn": `1,'${FNR}',42\n`,
    "JSON-liste": `[1,${FNR},2]`,
    "JSON-objekt": `{"nr":1,"fnr":"${FNR}"}`,
    "filnavn med understrek": `vedtak_${FNR}.pdf`,
    "understrek etter": `${FNR}_vedtak.pdf`,
  };
  for (const [navn, tekst] of Object.entries(formater)) {
    assert.equal(finnPersonopplysninger(tekst)?.fodselsnummer, 1, navn);
  }
  // En CSV med flere personer og kolonner med tall.
  const rader = ["nr,fodselsnummer,alder,poeng", ...ANDRE.map((n, i) => `${i + 1},${n},${30 + i},${i * 3}`)];
  assert.equal(finnPersonopplysninger(rader.join("\n"))?.fodselsnummer, ANDRE.length);
});

test("fødselsnummer etter et linjeskift eller en tabulator i en JSON-streng gjenkjennes som i ren tekst", () => {
  const tekster: Record<string, string> = {
    "linjeskift, umerket": JSON.stringify({ notat: `Søker:\n${FNR}` }),
    "tabulator, umerket": JSON.stringify({ rad: `Ola\t${FNR}` }),
    "vognretur og linjeskift": JSON.stringify({ notat: `Deltakere:\r\n${FNR}` }),
    "linjeskift, merket": JSON.stringify({ notat: `Vedtak\nFødselsnummer: ${FNR}` }),
    "ø som \\u00f8, merket": `{"notat":"F\\u00f8dselsnummer: ${FNR}"}`,
    "som strukturert innhold i et koblingssvar": `Saken\n\n${JSON.stringify({ body: `| Navn | Nummer |\n|---|---|\n| Kari | ${FNR} |` })}`,
  };
  for (const [navn, tekst] of Object.entries(tekster)) {
    assert.equal(finnPersonopplysninger(tekst)?.fodselsnummer, 1, navn);
  }
  // Et merket nummer med feil kontrollsiffer regnes, som i ren tekst.
  assert.equal(finnPersonopplysninger(JSON.stringify({ notat: "Søknad\nFødselsnummer: 12345678901" }))?.fodselsnummer, 1);
  assert.equal(finnPersonopplysninger("Søknad\nFødselsnummer: 12345678901")?.fodselsnummer, 1);
  // Helseord etter et linjeskift i JSON nevnes også.
  assert.equal(finnPersonopplysninger(JSON.stringify({ notat: `${FNR}\nlegeerklæring` }))?.helse, true);
});

test("tall på hver sin linje eller i hver sin kolonne blir ikke ett nummer i JSON, akkurat som i ren tekst", () => {
  // Seks siffer på slutten av én linje eller kolonne og fem i starten av den neste (oppdiktet).
  for (const tekst of ["Kundenr 150385\n00047 kr", "Kundenr 150385\t00047 kr", "Kundenr 150385\r\n00047 kr"]) {
    assert.equal(finnPersonopplysninger(tekst), null, JSON.stringify(tekst));
    assert.equal(finnPersonopplysninger(JSON.stringify({ tekst })), null, JSON.stringify(tekst));
  }
  // Med et mellomrom er det ett nummer, både i ren tekst og i JSON.
  assert.equal(finnPersonopplysninger("Kundenr 150385 00047 kr")?.fodselsnummer, 1);
  assert.equal(finnPersonopplysninger(JSON.stringify({ tekst: "Kundenr 150385 00047 kr" }))?.fodselsnummer, 1);
});

test("JSON uten fødselsnummer gir fortsatt ingen treff", () => {
  for (const t of [
    JSON.stringify({ sti: "C:\\nye\\saker", id: `id${FNR}` }),
    JSON.stringify({ tall: `3.${FNR}`, tekst: "Linje\nLinje" }),
    `{"tegn":"\\u0041${FNR}"}`,
  ]) {
    assert.equal(finnPersonopplysninger(t), null, t);
  }
});

test("desimaltall med punktum, lengre tall og ord rundt sifrene gir fortsatt ikke funn", () => {
  for (const t of [`3.${FNR}`, `${FNR}.5`, `${FNR}5`, `9${FNR}`, `id${FNR}`, `${FNR}kr`, `1,${FNR}9,2`]) {
    assert.equal(finnPersonopplysninger(t), null, t);
  }
});

test("mange lange tall i en CSV der bare noen få består kontrollen, gir fortsatt ingen alarm", () => {
  const linjer: string[] = [];
  for (let i = 0; i < 400; i++) linjer.push(`${i},${String(10_000_000_000 + i * 7_919_123).slice(0, 11)},${i % 90}`);
  linjer.splice(100, 0, `x,${FNR},1`);
  assert.equal(finnPersonopplysninger(linjer.join("\n")), null);
});

test("les_fil av en CSV med komma gir «Sende til sky?» før innholdet sendes", async () => {
  fs.writeFileSync(path.join(arbeid, "elever.csv"), `nr,fodselsnummer,alder\n1,${FNR},15\n2,${ANDRE[0]},16\n`);
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt: nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }),
    mottaker: "Anthropic",
    planlagt: false,
    lokalModell: true,
    emit: () => {},
    spor: async (input) => {
      kort.push(input);
      return false;
    },
  });
  const ctx = { arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const lest = await utforVerktoy("les_fil", { sti: "elever.csv" }, ctx);
  assert.ok(lest.innhold.includes(FNR), lest.innhold);
  const r = await sjekkResultat(vakt, "les_fil", { sti: "elever.csv" }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.equal(kort[0]!.funn, "fødselsnummer");
  assert.equal(r.feil, true);
  assert.ok(!r.innhold.includes(FNR), r.innhold);
});

test("ti siffer etter «Fødselsnummer» eller «Personnummer» regnes når nummeret med null foran er gyldig", () => {
  const ti = lagNummer("010185").slice(1);
  assert.equal(finnPersonopplysninger(`Fødselsnummer: ${ti}`)?.fodselsnummer, 1);
  assert.equal(finnPersonopplysninger(`personnr. ${ti}`)?.fodselsnummer, 1);
  assert.equal(finnPersonopplysninger(`Kundenummer: ${ti}`), null, "uten navn på nummeret");
  assert.equal(finnPersonopplysninger("Fødselsnummer: 1234567890"), null, "ugyldig med null foran");
});

test("les_fil av et regneark med fødselsnummer lagret som tall med nuller foran gir «Sende til sky?»", async () => {
  const numre = ["010185", "050777", "090912"].map((d) => lagNummer(d));
  const ark = XLSX.utils.aoa_to_sheet([["Navn", "Personnummer", "Beløp"], ...numre.map((n, i) => [`Person ${i}`, Number(n), 1000 + i])]);
  numre.forEach((_, i) => (ark[`B${i + 2}`]!.z = "00000000000"));
  const bok = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bok, ark, "Ark1");
  fs.writeFileSync(path.join(arbeid, "lonn.xlsx"), XLSX.write(bok, { type: "buffer", bookType: "xlsx" }) as Buffer);
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt: nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }),
    mottaker: "Anthropic",
    planlagt: false,
    lokalModell: true,
    emit: () => {},
    spor: async (input) => {
      kort.push(input);
      return false;
    },
  });
  const ctx = { arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const lest = await utforVerktoy("les_fil", { sti: "lonn.xlsx" }, ctx);
  assert.ok(lest.innhold.includes(`Person 0\t${numre[0]}`), "nummeret vises med nullen foran, slik Excel viser det");
  const r = await sjekkResultat(vakt, "les_fil", { sti: "lonn.xlsx" }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.ok(!r.innhold.includes(numre[0]!.slice(1)), r.innhold);
});

/** En vakt som avslår kortet og teller det. */
function avslaendeVakt() {
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt: nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }),
    mottaker: "Anthropic",
    planlagt: false,
    lokalModell: false,
    emit: () => {},
    spor: async (input) => {
      kort.push(input);
      return false;
    },
  });
  return { vakt, kort };
}
const verktoyCtx = () => ({ arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

test("feilmeldingen fra les_tabell og lag_figur med kolonnenavnene sjekkes før den sendes", async () => {
  fs.writeFileSync(path.join(arbeid, "liste.csv"), `${FNR};Ola Nordmann;1000\n${ANDRE[0]};Kari Nordmann;2000\n`);
  for (const [navn, input] of [
    ["les_tabell", { sti: "liste.csv", grupper_etter: "finnesikke" }],
    ["lag_figur", { navn: "x", tittel: "x", beskrivelse: "x", data: { fil: "liste.csv" }, type: "stolpe", x: "navn", y: "belop" }],
  ] as const) {
    const { vakt, kort } = avslaendeVakt();
    const r0 = await utforVerktoy(navn, input, verktoyCtx());
    assert.equal(r0.feil, true, navn);
    assert.ok(r0.innhold.includes(FNR), `${navn}: feilmeldingen lister første rad: ${r0.innhold}`);
    const r = await sjekkResultat(vakt, navn, input, r0, arbeid);
    assert.equal(kort.length, 1, navn);
    assert.deepEqual(kort[0]!.filer, ["liste.csv"], navn);
    assert.ok(!r.innhold.includes(FNR), r.innhold);
  }
});

test("list_mappe med fødselsnummer i filnavnene gir «Sende til sky?»", async () => {
  fs.mkdirSync(path.join(arbeid, "saker"), { recursive: true });
  fs.writeFileSync(path.join(arbeid, "saker", `vedtak_${FNR}.pdf`), "%PDF-1.7");
  fs.writeFileSync(path.join(arbeid, "saker", `Lønnsslipp ${FNR}.txt`), "");
  const { vakt, kort } = avslaendeVakt();
  const lest = await utforVerktoy("list_mappe", { sti: "saker" }, verktoyCtx());
  assert.ok(lest.innhold.includes(FNR));
  const r = await sjekkResultat(vakt, "list_mappe", { sti: "saker" }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.equal(kort[0]!.kilde, "mappe");
  assert.deepEqual(kort[0]!.filer, ["saker"]);
  assert.equal(r.feil, true);
  assert.ok(!r.innhold.includes(FNR), r.innhold);
  assert.match(r.innhold, /^Ikke sendt: Filnavnene i «saker» ser ut til å inneholde fødselsnummer/);
});
