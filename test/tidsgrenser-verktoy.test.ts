/**
 * Tidsgrenser og tak, så innhold fra andre eller et søkeord fra modellen ikke kan stoppe Leiv (serveren, planleggeren og
 * godkjenningene kjører i samme prosess):
 * - sok_i_filer: et regulært uttrykk som bruker svært lang tid, stoppes etter tidsgrensen, og Leiv svarer imens.
 * - pdftotext stoppes etter tidsgrensen.
 * - Vedlegg over 50 MB leses ikke inn.
 * - Kalendere: gjentakelser hvert sekund eller minutt utvides ikke, og utvidelsen har et tak.
 * Mot de ekte modulene. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tidsgrenser-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy, SOKEGRENSE } = await import("../src/agent/verktoy.ts");
const { lesDokument, PDFGRENSE } = await import("../src/agent/dokumenter.ts");
const { byggKontekst } = await import("../src/kontekst.ts");
const { parseKalender, utvidKalender } = await import("../src/koblinger/kalender.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const UTEN_SH = process.platform === "win32";
const ctx = () => ({ arbeidsmappe: arbeid, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

/** Teller hvor mange ganger hendelsesløkken rakk å kjøre en tidtaker hvert 50. ms mens `fn` gikk. */
async function medPuls<T>(fn: () => Promise<T>): Promise<{ verdi: T; slag: number; ms: number }> {
  let slag = 0;
  const puls = setInterval(() => slag++, 50);
  const start = Date.now();
  try {
    const verdi = await fn();
    return { verdi, slag, ms: Date.now() - start };
  } finally {
    clearInterval(puls);
  }
}

test("sok_i_filer: et regulært uttrykk som bruker svært lang tid, stoppes, og Leiv svarer imens", { timeout: 60_000 }, async () => {
  fs.writeFileSync(path.join(arbeid, "treff.txt"), "Første linje med ord\n");
  fs.writeFileSync(path.join(arbeid, "tung.txt"), `${"a".repeat(40)}!\n`);
  const gammel = SOKEGRENSE.tidMs;
  SOKEGRENSE.tidMs = 1_500;
  try {
    const { verdi, slag, ms } = await medPuls(() => utforVerktoy("sok_i_filer", { monster: "^(a+)+$|ord" }, ctx()));
    assert.ok(ms < 10_000, `søket stoppet etter ${ms} ms`);
    assert.ok(slag >= 10, `hendelsesløkken gikk imens (${slag} slag)`);
    assert.match(verdi.innhold, /Søket ble stoppet etter/);
  } finally {
    SOKEGRENSE.tidMs = gammel;
  }
  // Et vanlig søk virker som før, også med et ugyldig uttrykk (det blir vanlig tekst).
  assert.equal((await utforVerktoy("sok_i_filer", { monster: "linje med" }, ctx())).innhold, "treff.txt:1: Første linje med ord");
  assert.equal((await utforVerktoy("sok_i_filer", { monster: "ord (" }, ctx())).innhold, "Ingen treff.");
  fs.rmSync(path.join(arbeid, "tung.txt"));
});

test("pdftotext stoppes etter tidsgrensen", { skip: UTEN_SH, timeout: 30_000 }, async () => {
  const bin = path.join(rot, "bin-treg");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "pdftotext"), "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
  const pdf = path.join(arbeid, "treg.pdf");
  fs.writeFileSync(pdf, "%PDF-1.4");
  const gammelSti = process.env.PATH;
  const gammelGrense = PDFGRENSE.tidMs;
  process.env.PATH = `${bin}${path.delimiter}${gammelSti}`;
  PDFGRENSE.tidMs = 500;
  try {
    const start = Date.now();
    await assert.rejects(lesDokument(pdf), /tok for lang tid/);
    assert.ok(Date.now() - start < 10_000);
  } finally {
    process.env.PATH = gammelSti;
    PDFGRENSE.tidMs = gammelGrense;
  }
});

test("tidsgrensen stopper også barneprosesser til en kommando", { skip: process.platform !== "darwin", timeout: 20_000 }, async () => {
  const start = Date.now();
  const svar = await utforVerktoy("kjor_kommando", { kommando: "sleep 15 & wait", tidsavbrudd_sek: 1 }, ctx());
  assert.match(svar.innhold, /avslutningskode: avbrutt/);
  assert.ok(Date.now() - start < 10_000, "Leiv slutter å vente ved tidsgrensen");
});

test("vedlegg over 50 MB leses ikke inn", async () => {
  fs.mkdirSync(path.join(arbeid, "vedlegg"), { recursive: true });
  const stor = path.join(arbeid, "vedlegg", "stor.txt");
  const fd = fs.openSync(stor, "w");
  fs.ftruncateSync(fd, 100 * 1024 * 1024);
  fs.closeSync(fd);
  const { verdi: k, ms } = await medPuls(() => byggKontekst({ arbeidsmappe: arbeid, vedlegg: ["vedlegg/stor.txt"] }));
  assert.match(k, /Kunne ikke lese innholdet: Filen «vedlegg\/stor\.txt» er for stor til å leses her \(100 MB\)\. Grensen er 50 MB\./);
  assert.ok(ms < 2_000, `${ms} ms`);
  fs.rmSync(stor);
});

test("kalender: gjentakelser hvert sekund eller minutt utvides ikke, og utvidelsen har et tak", () => {
  const hendelse = (i: number, regel: string) =>
    `BEGIN:VEVENT\r\nUID:h${i}@test\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:20261201T080000Z\r\nDTEND:20261201T083000Z\r\nRRULE:${regel}\r\nSUMMARY:Hendelse ${i}\r\nEND:VEVENT\r\n`;
  const hendelser = [
    hendelse(0, "FREQ=DAILY"),
    ...Array.from({ length: 200 }, (_, i) => hendelse(i + 1, "FREQ=MINUTELY")),
    ...Array.from({ length: 200 }, (_, i) => hendelse(i + 201, "FREQ=SECONDLY")),
  ];
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${hendelser.join("")}END:VCALENDAR\r\n`;
  const start = Date.now();
  const r = utvidKalender(parseKalender(ics), "Test", new Date("2026-12-01T00:00:00Z"), new Date("2026-12-08T00:00:00Z"));
  const ms = Date.now() - start;
  assert.ok(ms < 4_000, `utvidelsen tok ${ms} ms`);
  assert.equal(r.hendelser.filter((h) => h.tittel === "Hendelse 0").length, 7, "en vanlig daglig hendelse utvides som før");
  assert.ok(r.hoppetOver >= 400, `hoppet over ${r.hoppetOver}`);
});
