/**
 * Fødselsnummer i filnavn blir ikke borte blant andre lange tall. Regelen om at minst hvert fjerde tall på elleve siffer
 * må være gyldig, gjelder for én tekst. Filnavn sjekkes derfor hvert for seg:
 * - `list_mappe` i Leivs egen løkke: hvert navn i listen for seg (`finnINavneliste`).
 * - MCP-prosessen for Claude Code og Codex (`personvernsjekk` i src/mcp.ts) ser etter personopplysninger på samme måte som Leiv-serveren
 *   (`personopplysningerIResultat`), så den spør serveren også når navnet på en fil i et søk eller i en mappe har nummeret, og resten
 *   av teksten har mange andre lange tall.
 * Mot de ekte modulene og en falsk Leiv-server på 127.0.0.1. Ingen nettverk ut av maskinen.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-personvern-filnavn-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem);
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { finnPersonopplysninger, finnINavneliste } = await import("../src/personopplysninger.ts");
const { lagPersonvernvakt, sjekkResultat, personopplysningerIResultat } = await import("../src/agent/personvern.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { nyOkt } = await import("../src/okter.ts");
const { personvernsjekk } = await import("../src/mcp.ts");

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

/** Fire lange tall som ikke er fødselsnummer (fakturanumre og ordrenumre, oppdiktet). */
const FAKTURA = ["20240000011", "20240000022", "20240000033", "20240000044"];
const ORDRE = ["20000000000", "20000007919", "20000015838", "20000023757"];

/** En mappe med fire fakturaer med tall på elleve siffer i navnet og ett vedtak med fødselsnummer i navnet. */
function mappeMedFakturaer(): string {
  const mappe = fs.mkdtempSync(path.join(arbeid, "kontoutskrift-"));
  for (const f of FAKTURA) fs.writeFileSync(path.join(mappe, `faktura_${f}.pdf`), "%PDF-1.7");
  fs.writeFileSync(path.join(mappe, `vedtak_${FNR}.pdf`), "%PDF-1.7");
  return path.relative(arbeid, mappe);
}

function avslaendeVakt() {
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt: nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" }),
    mottaker: "OpenAI",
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

const ctx = () => ({ arbeidsmappe: arbeid, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

test("hvert filnavn sjekkes for seg: et fødselsnummer blir ikke borte blant andre navn med lange tall", () => {
  const navn = [...FAKTURA.map((f) => `faktura_${f}.pdf`), `vedtak_${FNR}.pdf`].join("\n");
  assert.equal(finnPersonopplysninger(navn), null, "under ett slår regelen om hvert fjerde tall inn");
  assert.deepEqual(finnINavneliste(navn), { fodselsnummer: 1, dnummer: 0, helse: false });
  // Navn uten fødselsnummer gir fortsatt ingen treff, og helseord i et annet navn nevnes.
  assert.equal(finnINavneliste(FAKTURA.map((f) => `faktura_${f}.pdf`).join("\n")), null);
  assert.equal(finnINavneliste(`legeerklæring.pdf\nvedtak_${FNR}.pdf`)?.helse, true);
  assert.equal(finnINavneliste(""), null);
});

test("list_mappe: et navn med fødselsnummer gir «Sende til sky?» også når de andre navnene har lange tall", async () => {
  const mappe = mappeMedFakturaer();
  const lest = await utforVerktoy("list_mappe", { sti: mappe }, ctx());
  assert.ok(lest.innhold.includes(FNR));
  assert.equal(finnPersonopplysninger(lest.innhold), null, "under ett slår regelen om hvert fjerde tall inn");
  const { vakt, kort } = avslaendeVakt();
  const r = await sjekkResultat(vakt, "list_mappe", { sti: mappe }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.equal(kort[0]!.kilde, "mappe");
  assert.equal(r.feil, true);
  assert.ok(!r.innhold.includes(FNR), r.innhold);
});

/** En falsk Leiv-server som tar imot forespørslene fra MCP-prosessen og avslår alt. */
async function falskLeiv() {
  const kropper: Record<string, unknown>[] = [];
  const tjener = http.createServer((req, res) => {
    let data = "";
    req.on("data", (b) => (data += b));
    req.on("end", () => {
      kropper.push({ sti: req.url, ...JSON.parse(data || "{}") });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ godkjent: false, melding: "Ikke sendt: avslått i testen." }));
    });
  });
  await new Promise<void>((ok) => tjener.listen(0, "127.0.0.1", ok));
  const forrige = { url: process.env.LEIV_URL, token: process.env.LEIV_TOKEN, okt: process.env.LEIV_OKT };
  process.env.LEIV_URL = `http://127.0.0.1:${(tjener.address() as AddressInfo).port}`;
  process.env.LEIV_TOKEN = "testtoken";
  process.env.LEIV_OKT = "okt-test";
  return {
    kropper,
    async stopp() {
      for (const [n, v] of [["LEIV_URL", forrige.url], ["LEIV_TOKEN", forrige.token], ["LEIV_OKT", forrige.okt]] as const) {
        if (v === undefined) delete process.env[n];
        else process.env[n] = v;
      }
      await new Promise<void>((ok) => tjener.close(() => ok()));
    },
  };
}

test("MCP-prosessen spør Leiv når et filnavn i treffene fra sok_i_filer har fødselsnummer og treffene mange andre lange tall", async () => {
  const tekst = `ordre_${FNR}.csv:2: ${ORDRE.join(";")}\nnotat.txt:1: Ordre er sendt.`;
  assert.equal(finnPersonopplysninger(tekst), null, "under ett blir navnet borte i mengden");
  assert.ok(personopplysningerIResultat("sok_i_filer", tekst));
  assert.ok(personopplysningerIResultat("mcp__leiv__sok_i_filer", tekst));
  const leiv = await falskLeiv();
  try {
    const r = await personvernsjekk("sok_i_filer", { monster: "rdre" }, { tekst });
    assert.equal(leiv.kropper.length, 1, "Leiv-serveren ble spurt");
    assert.equal(leiv.kropper[0]!.sti, "/api/intern/godkjenning");
    assert.equal(leiv.kropper[0]!.personvern, true);
    assert.equal(leiv.kropper[0]!.navn, "sok_i_filer");
    assert.equal(r.feil, true);
    assert.ok(!r.tekst.includes(FNR), r.tekst);
    // Treff uten nummer i navnet eller i linjene: ingen forespørsel, og resultatet går tilbake som det er.
    const rent = `ordre.csv:2: ${ORDRE.join(";")}\nnotat.txt:1: Ordre er sendt.`;
    assert.deepEqual(await personvernsjekk("sok_i_filer", { monster: "rdre" }, { tekst: rent }), { tekst: rent });
    assert.equal(leiv.kropper.length, 1);
  } finally {
    await leiv.stopp();
  }
});

test("MCP-prosessen spør Leiv når én fil i et søk har fødselsnummer og en annen fil mange andre lange tall", async () => {
  // Hver fil sjekkes for seg på serveren. Under ett ville ordrenumrene i den andre fila skjule nummeret.
  const tekst = `brev.txt:3: Søker ${FNR}\nordre.csv:2: ${ORDRE.join(";")}`;
  assert.equal(finnPersonopplysninger(tekst), null);
  const leiv = await falskLeiv();
  try {
    const r = await personvernsjekk("sok_i_filer", { monster: "." }, { tekst });
    assert.equal(leiv.kropper.length, 1);
    assert.equal(r.feil, true);
  } finally {
    await leiv.stopp();
  }
});

test("MCP-prosessen spør Leiv når list_mappe har et navn med fødselsnummer blant navn med lange tall", async () => {
  const mappe = mappeMedFakturaer();
  const lest = await utforVerktoy("list_mappe", { sti: mappe }, ctx());
  const leiv = await falskLeiv();
  try {
    const r = await personvernsjekk("list_mappe", { sti: mappe }, { tekst: lest.innhold });
    assert.equal(leiv.kropper.length, 1);
    assert.equal(leiv.kropper[0]!.navn, "list_mappe");
    assert.equal(r.feil, true);
    assert.ok(!r.tekst.includes(FNR));
  } finally {
    await leiv.stopp();
  }
});
