/**
 * Tekst i UTF-16 og UTF-32 med BOM i Leivs egne leseverktøy. «Unicode-tekst» fra Excel er UTF-16LE med BOM og tabulatorer.
 * `les_fil` leser slik tekst (ikke «binær»), og `les_tabell` leser den som en tabell med tabulator. Dekodingen er den samme
 * som personvernsjekken bruker, og resultatet sjekkes for fødselsnummer før det går til en skymodell. Binære filer avvises
 * fortsatt.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-utf16-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = hjem;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";

const arbeid = path.join(rot, "arbeid");
after(() => fs.rmSync(rot, { recursive: true, force: true }));
fs.mkdirSync(arbeid);

const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { lagPersonvernvakt, sjekkResultat } = await import("../src/agent/personvern.ts");
const { lesDokument } = await import("../src/agent/dokumenter.ts");
const { nyOkt } = await import("../src/okter.ts");

/** Et oppdiktet fødselsnummer med gyldige kontrollsiffer for datoen «DDMMÅÅ». */
function lagNummer(dato: string): string {
  for (let i = 100; i < 1000; i++) {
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
const ELEVLISTE = `navn\tklasse\tfødselsnummer\r\nÅse Bøe\t5A\t${FNR}\r\nOla Ødegård\t5B\t\r\nKari Ærø\t5A\t\r\n`;

/** Teksten med BOM i UTF-16 (LE eller BE) eller UTF-32 (LE eller BE). */
function medBom(tekst: string, koding: "utf-16le" | "utf-16be" | "utf-32le" | "utf-32be"): Buffer {
  const t = `﻿${tekst}`;
  if (koding === "utf-16le") return Buffer.from(t, "utf16le");
  if (koding === "utf-16be") return Buffer.from(t, "utf16le").swap16();
  const punkter = [...t].map((c) => c.codePointAt(0)!);
  const b = Buffer.alloc(punkter.length * 4);
  punkter.forEach((p, i) => (koding === "utf-32le" ? b.writeUInt32LE(p, i * 4) : b.writeUInt32BE(p, i * 4)));
  return b;
}

for (const koding of ["utf-16le", "utf-16be", "utf-32le", "utf-32be"] as const) {
  fs.writeFileSync(path.join(arbeid, `elevliste-${koding}.txt`), medBom(ELEVLISTE, koding));
}
fs.writeFileSync(path.join(arbeid, "notat-utf16.txt"), medBom("Møtet er flyttet til torsdag.\nSkoleskyss diskuteres.\n", "utf-16le"));
fs.writeFileSync(path.join(arbeid, "tabell-utf16be.tsv"), medBom("år\tantall\n2024\t12\n2025\t15\n", "utf-16be"));
// Binært innhold som begynner med de samme bytene som en BOM for UTF-16LE, og vanlig binært innhold.
fs.writeFileSync(path.join(arbeid, "bilde.bin"), Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x89, 0x50]));
fs.writeFileSync(path.join(arbeid, "bilde2.bin"), Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x00, 0x00, 0x42, 0x00]));
fs.writeFileSync(path.join(arbeid, "data.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x0d]));

function ctx() {
  return {
    arbeidsmappe: arbeid,
    tilgang: "spor-forst" as const,
    malform: "bokmål" as const,
    signal: new AbortController().signal,
    godkjenn: async () => true,
  };
}

test("les_fil leser tekst i UTF-16 og UTF-32 med BOM (LE og BE), ikke som binær", async () => {
  for (const koding of ["utf-16le", "utf-16be", "utf-32le", "utf-32be"]) {
    const r = await utforVerktoy("les_fil", { sti: `elevliste-${koding}.txt` }, ctx());
    assert.equal(r.feil, undefined, `${koding}: ${r.innhold}`);
    assert.match(r.innhold, /^\s+1 {2}navn\tklasse\tfødselsnummer\r?$/m, koding);
    assert.match(r.innhold, /Åse Bøe\t5A/, koding);
    assert.match(r.innhold, /Kari Ærø/, koding);
    assert.doesNotMatch(r.innhold, /﻿|\u0000/, koding);
  }
});

test("les_fil avviser fortsatt binære filer, også når de begynner som en BOM", async () => {
  for (const sti of ["bilde.bin", "bilde2.bin", "data.bin"]) {
    const r = await utforVerktoy("les_fil", { sti }, ctx());
    assert.equal(r.feil, true, sti);
    assert.match(r.innhold, /binær/, sti);
  }
});

test("vedlegg og andre som bruker lesDokument, får teksten i UTF-16", async () => {
  const fil = path.join(arbeid, "notat-utf16.txt");
  assert.equal(await lesDokument(fil, fs.readFileSync(fil)), "Møtet er flyttet til torsdag.\nSkoleskyss diskuteres.\n");
});

test("resultatet fra les_fil i UTF-16 sjekkes for fødselsnummer før det sendes", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const kort: Record<string, unknown>[] = [];
  const vakt = lagPersonvernvakt({
    okt,
    mottaker: "Anthropic",
    planlagt: false,
    lokalModell: false,
    emit: () => {},
    spor: async (input) => {
      kort.push(input);
      return false;
    },
  });
  const input = { sti: "elevliste-utf-16le.txt" };
  const r = await utforVerktoy("les_fil", input, ctx());
  assert.match(r.innhold, new RegExp(FNR));
  const sjekket = await sjekkResultat(vakt, "les_fil", input, r, arbeid);
  assert.equal(kort.length, 1);
  assert.deepEqual(kort[0]!.filer, ["elevliste-utf-16le.txt"]);
  assert.equal(sjekket.feil, true);
  assert.doesNotMatch(sjekket.innhold, new RegExp(FNR));
  assert.doesNotMatch(sjekket.innhold, /Åse Bøe/);
  // En fil uten nummer går gjennom uten kort.
  const notat = await utforVerktoy("les_fil", { sti: "notat-utf16.txt" }, ctx());
  assert.deepEqual(await sjekkResultat(vakt, "les_fil", { sti: "notat-utf16.txt" }, notat, arbeid), notat);
  assert.equal(kort.length, 1);
});

test("les_tabell leser «Unicode-tekst» fra Excel (UTF-16LE med BOM og tabulator) og TSV i UTF-16BE", { timeout: 60_000 }, async () => {
  const r = await utforVerktoy("les_tabell", { sti: "elevliste-utf-16le.txt", rader: 3 }, ctx());
  assert.equal(r.feil, undefined, r.innhold);
  assert.match(r.innhold, /^elevliste-utf-16le\.txt: 3 rader, 3 kolonner\. Skilletegn tabulator/);
  assert.match(r.innhold, /^navn\tklasse\tfødselsnummer$/m);
  assert.match(r.innhold, /^Åse Bøe\t5A\t/m);
  const tsv = await utforVerktoy("les_tabell", { sti: "tabell-utf16be.tsv" }, ctx());
  assert.equal(tsv.feil, undefined, tsv.innhold);
  assert.match(tsv.innhold, /^tabell-utf16be\.tsv: 2 rader, 2 kolonner\./);
  assert.match(tsv.innhold, /^antall +tall +2 +0 +27 /m);
});

test("les_tabell: en tekstfil uten tabulator er ikke en tabell, og resultatet sjekkes for fødselsnummer", { timeout: 60_000 }, async () => {
  const uten = await utforVerktoy("les_tabell", { sti: "notat-utf16.txt" }, ctx());
  assert.equal(uten.feil, true);
  assert.match(uten.innhold, /er ikke en tabell/);
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const kort: unknown[] = [];
  const vakt = lagPersonvernvakt({ okt, mottaker: "Anthropic", planlagt: false, lokalModell: false, emit: () => {}, spor: async (i) => (kort.push(i), false) });
  const input = { sti: "elevliste-utf-16le.txt", rader: 3 };
  const r = await utforVerktoy("les_tabell", input, ctx());
  const sjekket = await sjekkResultat(vakt, "les_tabell", input, r, arbeid);
  assert.equal(kort.length, 1);
  assert.equal(sjekket.feil, true);
  assert.doesNotMatch(sjekket.innhold, new RegExp(FNR));
});

/* ---------- UTF-16 uten BOM, søk, endring og figurer ---------- */

fs.writeFileSync(path.join(arbeid, "uten-bom.csv"), Buffer.from(`navn;fødselsnummer\r\nÅse Bøe;${FNR}\r\n`, "utf16le"));
fs.writeFileSync(path.join(arbeid, "uten-bom.tsv"), Buffer.from(ELEVLISTE, "utf16le"));
fs.writeFileSync(path.join(arbeid, "uten-bom.txt"), Buffer.from(ELEVLISTE, "utf16le").swap16());

test("les_tabell og les_fil er enige om UTF-16 uten BOM: ingen av dem sender teksten", { timeout: 60_000 }, async () => {
  for (const sti of ["uten-bom.csv", "uten-bom.tsv", "uten-bom.txt"]) {
    const tabell = await utforVerktoy("les_tabell", { sti, rader: 3 }, ctx());
    assert.equal(tabell.feil, true, `${sti}: ${tabell.innhold}`);
    assert.match(tabell.innhold, /binær/, sti);
    assert.doesNotMatch(tabell.innhold, /\u0000|Bøe/, sti);
    const fil = await utforVerktoy("les_fil", { sti }, ctx());
    assert.equal(fil.feil, true, sti);
    assert.match(fil.innhold, /binær/, sti);
  }
});

test("personvernsjekken ser fødselsnummer med NUL mellom sifrene", async () => {
  const { finnPersonopplysninger } = await import("../src/personopplysninger.ts");
  assert.ok(finnPersonopplysninger([...`Åse Bøe;${FNR}`].join("\u0000")));
});

test("les_tabell og les_fil er enige om en fil med BOM som ikke dekodes rent", { timeout: 60_000 }, async () => {
  fs.writeFileSync(path.join(arbeid, "ugyldig.tsv"), Buffer.concat([medBom("år\tantall\n2024\t12\n", "utf-16le"), Buffer.from([0x00, 0xd8, 0x41, 0x00])]));
  const fil = await utforVerktoy("les_fil", { sti: "ugyldig.tsv" }, ctx());
  const tabell = await utforVerktoy("les_tabell", { sti: "ugyldig.tsv" }, ctx());
  assert.equal(fil.feil, true);
  assert.equal(tabell.feil, true, tabell.innhold);
  assert.match(tabell.innhold, /binær/);
});

test("sok_i_filer finner tekst i UTF-16 og UTF-32 med BOM, som les_fil", async () => {
  const r = await utforVerktoy("sok_i_filer", { monster: "Kari Ærø" }, ctx());
  for (const koding of ["utf-16le", "utf-16be", "utf-32le", "utf-32be"]) assert.match(r.innhold, new RegExp(`elevliste-${koding}\\.txt:4: Kari Ærø`), r.innhold);
  // Binære filer søkes fortsatt ikke i.
  fs.writeFileSync(path.join(arbeid, "bilde3.bin"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Kari Ærø\u0000", "utf16le")]));
  assert.doesNotMatch((await utforVerktoy("sok_i_filer", { monster: "Kari Ærø" }, ctx())).innhold, /bilde3/);
});

test("rediger_fil endrer tekst i UTF-16 og UTF-32 med BOM og beholder kodingen", async () => {
  for (const koding of ["utf-16le", "utf-16be", "utf-32le", "utf-32be"] as const) {
    const sti = `rediger-${koding}.txt`;
    fs.writeFileSync(path.join(arbeid, sti), medBom("Møtet er tirsdag 😀.\r\nSkoleskyss.\r\n", koding));
    const r = await utforVerktoy("rediger_fil", { sti, gammel_tekst: "tirsdag", ny_tekst: "torsdag" }, ctx());
    assert.equal(r.feil, undefined, `${koding}: ${r.innhold}`);
    assert.deepEqual(fs.readFileSync(path.join(arbeid, sti)), medBom("Møtet er torsdag 😀.\r\nSkoleskyss.\r\n", koding), koding);
  }
  fs.copyFileSync(path.join(arbeid, "bilde2.bin"), path.join(arbeid, "bilde4.bin"));
  const bin = await utforVerktoy("rediger_fil", { sti: "bilde4.bin", gammel_tekst: "A", ny_tekst: "B" }, ctx());
  assert.equal(bin.feil, true);
  assert.match(bin.innhold, /binær/);
});

test("lag_figur leser den samme tekstfila med tabulator som les_tabell", { timeout: 60_000 }, async () => {
  fs.copyFileSync(path.join(arbeid, "tabell-utf16be.tsv"), path.join(arbeid, "tabell-utf16be.txt"));
  const kall = { navn: "antall", tittel: "Antall", beskrivelse: "Antall per år, 2024 og 2025.", data: { fil: "tabell-utf16be.txt" }, type: "stolpe", x: "år", y: "antall" };
  const lest = await utforVerktoy("les_tabell", { sti: "tabell-utf16be.txt" }, ctx());
  assert.equal(lest.feil, undefined, lest.innhold);
  const r = await utforVerktoy("lag_figur", kall, ctx());
  assert.doesNotMatch(r.innhold, /ikke en tabell/, r.innhold);
  assert.equal(r.feil, undefined, r.innhold);
});
