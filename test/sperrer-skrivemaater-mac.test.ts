/**
 * Sperrene for nøkkelmapper og Leivs datamappe gjelder alle skrivemåter filsystemet på Mac regner som det samme navnet.
 * APFS skiller ikke store og små bokstaver etter Unicodes regler, så «ſ» er «s», «ß» er «ss» og ligaturen «ﬆ» er «st».
 * Sperren må derfor gjelde også en ny fil som ennå ikke har et navn på disken, når arbeidsmappen er hjemmemappen og
 * agenten har «Full tilgang». Vanlige filer med slike tegn i navnet er fortsatt åpne.
 * Mac etterlignes: process.platform er «darwin» før modulene lastes. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skrivemaater-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
process.env.LEIV_HJEM = hjem;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
delete process.env.LEIV_ELECTRON_DATA;
process.env.OLLAMA_HOST = "127.0.0.1:9";
for (const m of [".ssh", ".aws", "Library/Application Support/Leiv"]) fs.mkdirSync(path.join(rot, m), { recursive: true });

const ektePlattform = Object.getOwnPropertyDescriptor(process, "platform")!;
Object.defineProperty(process, "platform", { ...ektePlattform, value: "darwin" });
const { trygSti, sperretGrunn, utforVerktoy, SperretStiFeil } = await import("../src/agent/verktoy.ts");
Object.defineProperty(process, "platform", ektePlattform);

after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** Skrivemåter Mac regner som det samme navnet som en sperret mappe eller fil i hjemmemappen. */
const SAMME_NAVN = [
  ".ssh/config",
  ".SSH/config",
  ".\u017fsh/config",
  ".s\u017fh/authorized_keys",
  ".\u00dfh/config",
  ".\u1e9eh/config",
  ".aw\u017f/config",
  ".AW\u017f/credentials",
  ".s\u200csh/config",
  "Library/Application \u017fupport/Leiv/x.json",
  "Library/Application Support/LEIV/x.json",
  "Library/Application Support/Leiv/Local \u017ftorage/leveldb/1.log",
  ".LEIV/konfig.json",
  "prosjekt/.ENV",
  "prosjekt/id_r\u017fa",
  "prosjekt/.credential\u017f.json",
  "prosjekt/client_\u017fecret_1.json",
];

test("sperren gjelder alle skrivemåter av nøkkelmappene og Leivs data, også for nye filer", () => {
  for (const sti of SAMME_NAVN) {
    assert.throws(() => trygSti(rot, sti), SperretStiFeil, sti);
    assert.ok(sperretGrunn(path.join(rot, sti)), sti);
  }
});

/** Alle filer og mapper under `mappe`, utenom Leivs datamappe, sortert. */
const innhold = (mappe: string) => (fs.readdirSync(mappe, { recursive: true }) as string[]).filter((s) => !s.startsWith(".leiv")).sort();

test("skriv_fil med «Full tilgang» oppretter ingen fil i en nøkkelmappe skrevet på en annen måte", async () => {
  const ctx = { arbeidsmappe: rot, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, avslatteGrupper: [], godkjenn: async () => true };
  // På APFS er «.ſsh» den samme mappen som «.ssh», så mappen over finnes der. Derfor sjekkes hele hjemmemappen: ingen ny
  // fil eller mappe, verken med skrivemåten agenten brukte eller med navnet filsystemet lagrer.
  const for_ = innhold(rot);
  for (const sti of [".\u017fsh/config", ".aw\u017f/config", "Library/Application \u017fupport/Leiv/x.json"]) {
    const r = await utforVerktoy("skriv_fil", { sti, innhold: "x" }, ctx as never);
    assert.equal(r.feil, true, sti);
    assert.equal(fs.existsSync(path.join(rot, sti)), false, sti);
  }
  assert.deepEqual(innhold(rot), for_);
  for (const m of [".ssh", ".aws", "Library/Application Support/Leiv"]) assert.deepEqual(fs.readdirSync(path.join(rot, m)), [], m);
});

test("vanlige filer med de samme tegnene i navnet er fortsatt åpne", async () => {
  for (const sti of ["notater/Stra\u00dfe.md", "notater/\u017fkisse.txt", "notater/a\u200cb.txt", "Library/Mobile Documents/notat.txt", "prosjekt/ssh-oppsett.md"]) {
    assert.doesNotThrow(() => trygSti(rot, sti), sti);
  }
  const ctx = { arbeidsmappe: rot, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, avslatteGrupper: [], godkjenn: async () => true };
  const r = await utforVerktoy("skriv_fil", { sti: "notater/\u017fkisse.txt", innhold: "hei" }, ctx as never);
  assert.notEqual(r.feil, true, r.innhold);
  assert.equal(fs.readFileSync(path.join(rot, "notater/\u017fkisse.txt"), "utf8"), "hei");
});
