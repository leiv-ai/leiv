/**
 * Fødselsnummer med ett siffer per rute eller celle. Offentlige skjemaer har ofte én rute per siffer. En utfylt og flatet
 * PDF lest med `pdftotext -layout` gir sifrene med mellomrom mellom («1   5   0   3 …»), og en tabell i Word med ett
 * siffer per celle gir ett siffer per linje. Leiv regner elleve slike siffer som et nummer når nummeret er gyldig.
 * Andre rader med enkeltsiffer (sidetall, karakterer, tabeller) gir ikke treff. Mot de ekte modulene, og ende til ende
 * gjennom `les_fil` og vakten.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import cp from "node:child_process";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-fnr-ruter-"));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem);
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { finnPersonopplysninger } = await import("../src/personopplysninger.ts");
const { lagPersonvernvakt, sjekkResultat } = await import("../src/agent/personvern.ts");
const { lesDokument } = await import("../src/agent/dokumenter.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { nyOkt } = await import("../src/okter.ts");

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
const DNR = lagNummer("550387");
const sifre = (n: string, skille: string) => [...n].join(skille);

const HAR_PDFTOTEXT = cp.spawnSync("pdftotext", ["-v"]).error === undefined;

/** En PDF med et skjemafelt: overskriften og én rute per siffer, med ett siffer i hver (Helvetica, ukomprimert). */
function skjemaPdf(nummer: string): Buffer {
  const ruter = [...nummer].map((s, i) => {
    const x = 72 + i * 22;
    return `${x - 5} 665 18 20 re S BT /F1 12 Tf ${x} 670 Td (${s}) Tj ET`;
  });
  const innhold = `BT /F1 12 Tf 72 700 Td (Fodselsnummer \\(11 siffer\\)) Tj ET ${ruter.join(" ")} BT /F1 12 Tf 72 630 Td (Navn: Kari Nordmann) Tj ET`;
  const objekter = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${innhold.length} >>\nstream\n${innhold}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const pos: number[] = [];
  objekter.forEach((o, i) => {
    pos.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objekter.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objekter.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/** En zip med filene (deflate), nok til en enkel .docx. */
function lagZip(filer: Record<string, string>): Buffer {
  const lokale: Buffer[] = [];
  const sentral: Buffer[] = [];
  let pos = 0;
  for (const [navn, innhold] of Object.entries(filer)) {
    const data = zlib.deflateRawSync(Buffer.from(innhold));
    const n = Buffer.from(navn);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(pos, 42);
    lokale.push(lh, n, data);
    sentral.push(ch, n);
    pos += 30 + n.length + data.length;
  }
  const sd = Buffer.concat(sentral);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(Object.keys(filer).length, 10);
  slutt.writeUInt32LE(sd.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, sd, slutt]);
}

/** En .docx med en tabell for fødselsnummeret: én celle per siffer. */
function skjemaDocx(nummer: string): Buffer {
  const celler = [...nummer].map((s) => `<w:tc><w:p><w:r><w:t>${s}</w:t></w:r></w:p></w:tc>`).join("");
  const xml = `<w:document><w:body><w:p><w:r><w:t>Fødselsnummer</w:t></w:r></w:p><w:tbl><w:tr>${celler}</w:tr></w:tbl><w:p><w:r><w:t>Navn: Kari Nordmann</w:t></w:r></w:p></w:body></w:document>`;
  return lagZip({ "word/document.xml": xml });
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

test("elleve enkeltsiffer med mellomrom, tabulator eller linjeskift mellom regnes som et nummer når det er gyldig", () => {
  for (const skille of [" ", "   ", "\t", "\t\t", "\n", " \n ", "\r\n"]) {
    assert.deepEqual(finnPersonopplysninger(`Fødselsnummer\n${sifre(FNR, skille)}\nNavn: Kari`), { fodselsnummer: 1, dnummer: 0, helse: false }, JSON.stringify(skille));
  }
  assert.deepEqual(finnPersonopplysninger(sifre(DNR, "  ")), { fodselsnummer: 0, dnummer: 1, helse: false });
  // Ujevne mellomrom, som når skjemaet har et større mellomrom etter datoen.
  assert.equal(finnPersonopplysninger(`${sifre(FNR.slice(0, 6), "  ")}    ${sifre(FNR.slice(6), "  ")}`)?.fodselsnummer, 1);
});

test("andre rader med enkeltsiffer gir ikke treff", () => {
  const ugyldig = `${FNR.slice(0, 10)}${(Number(FNR[10]) + 1) % 10}`;
  for (const t of [
    // Feil kontrollsiffer og en umulig dato.
    sifre(ugyldig, " "),
    sifre("32138712345", " "),
    // Tolv eller ti siffer, eller elleve med et tall eller en bokstav rett foran eller etter.
    sifre(`${FNR}3`, " "),
    sifre(`9${FNR}`, " "),
    sifre(FNR.slice(0, 10), " "),
    `Side${sifre(FNR, " ")}`,
    `${sifre(FNR, " ")}a`,
    `${sifre(FNR, " ")} 7`,
    `12 ${sifre(FNR, " ")}`,
    // For store mellomrom mellom sifrene (andre kolonner), og sifre med ulike skilletegn.
    sifre(FNR, "      "),
    sifre(FNR, ", "),
    // Sidetall og en lang kolonne med enkeltsiffer.
    "Side 1 2 3 4 5 6 7 8 9 10 11",
    Array.from({ length: 40 }, (_, i) => String(i % 10)).join("\n"),
  ]) {
    assert.equal(finnPersonopplysninger(t), null, JSON.stringify(t));
  }
});

test("store tekster med mange enkeltsiffer og mellomrom sjekkes raskt", () => {
  const start = Date.now();
  finnPersonopplysninger(`${sifre(FNR, "\n")}\n${" ".repeat(2_000_000)}\n${Array.from({ length: 200_000 }, (_, i) => String(i % 10)).join(" ")}`);
  assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`);
});

test("PDF med ett siffer per rute: les_fil gir «Sende til sky?»", { skip: !HAR_PDFTOTEXT && "pdftotext finnes ikke" }, async () => {
  fs.writeFileSync(path.join(arbeid, "skjema.pdf"), skjemaPdf(FNR));
  const tekst = await lesDokument(path.join(arbeid, "skjema.pdf"));
  assert.match(tekst, new RegExp(sifre(FNR, " +")), tekst);
  assert.ok(finnPersonopplysninger(tekst));
  const lest = await utforVerktoy("les_fil", { sti: "skjema.pdf" }, ctx());
  const { vakt, kort } = avslaendeVakt();
  const r = await sjekkResultat(vakt, "les_fil", { sti: "skjema.pdf" }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.deepEqual(kort[0]!.filer, ["skjema.pdf"]);
  assert.equal(r.feil, true);
  assert.doesNotMatch(r.innhold, new RegExp(sifre(FNR, " +")));
});

test("Word-tabell med ett siffer per celle: les_fil gir «Sende til sky?»", async () => {
  fs.writeFileSync(path.join(arbeid, "skjema.docx"), skjemaDocx(FNR));
  const tekst = await lesDokument(path.join(arbeid, "skjema.docx"));
  assert.match(tekst, new RegExp(sifre(FNR, "\\s+")), tekst);
  const lest = await utforVerktoy("les_fil", { sti: "skjema.docx" }, ctx());
  const { vakt, kort } = avslaendeVakt();
  const r = await sjekkResultat(vakt, "les_fil", { sti: "skjema.docx" }, lest, arbeid);
  assert.equal(kort.length, 1);
  assert.deepEqual(kort[0]!.filer, ["skjema.docx"]);
  assert.equal(r.feil, true);
});
