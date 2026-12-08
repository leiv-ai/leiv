/**
 * Installasjonen gjennom agentmodulen: to faner følger samme installasjon,
 * avbrudd rydder bort alt, en lås fra en annen prosess gir «opptatt», og Leivs kopi oppdateres én gang i døgnet (eller
 * får advarselen «gammel-versjon» når automatisk oppdatering er av). Mot den lokale nedlastingsserveren.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, startNedlastingsserver, ekteAgentIKjenteMapper, type Nedlastingsserver } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("installasjon");
const kopi = await import("../src/agenter/agentkopi.ts");
const agenter = await import("../src/agenter/index.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const SKIP = process.platform === "win32" || ekteAgentIKjenteMapper();

let server: Nedlastingsserver;
before(async () => {
  server = await startNedlastingsserver({ claudePlattform: kopi.claudePlattform()!, codexMal: kopi.codexMal()!, claudeVersjon: "2.1.400" });
  process.env.LEIV_CLAUDE_UTGIVELSER = `${server.url}/claude`;
  process.env.LEIV_CODEX_KANAL = `${server.url}/codex/kanal`;
  oppdaterKonfig((k) => (k.agenter = { autoOppdater: false, claudeBrukMiljonokkel: false }));
});
after(async () => {
  await agenter.stoppAgenter();
  await server.stopp();
  fs.rmSync(h.rot, { recursive: true, force: true });
});

const agentmappe = path.join(h.hjem, "agenter", "claude-code");
const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("avbrudd midt i nedlastingen gir «avbrutt», og ingenting blir liggende", { skip: SKIP }, async () => {
  server.valg.tregMs = 30;
  const hendelser: any[] = [];
  const f = agenter.folgInstallasjon("claude-code", (e) => {
    hendelser.push(e);
    if (e.type === "fremdrift" && e.fremdrift.steg === "laster-ned" && (e.fremdrift.lastet ?? 0) > 0) agenter.avbrytAgent("claude-code");
  });
  await f.ferdig;
  server.valg.tregMs = 0;
  assert.equal(hendelser.at(-1).type, "avbrutt", JSON.stringify(hendelser.at(-1)));
  assert.equal(hendelser.at(-1).agent.tilstand, "ma-installeres");
  assert.deepEqual(fs.readdirSync(agentmappe).filter((n) => n !== "sjekket.json"), [], "ingen staging, ingen versjon, ingen lås");
});

test("to faner følger samme installasjon og får samme fremdrift og samme slutt", { skip: SKIP }, async () => {
  server.valg.tregMs = 600;
  server.foresporsler.length = 0;
  const a: any[] = [];
  const b: any[] = [];
  const forste = agenter.folgInstallasjon("claude-code", (e) => a.push(e));
  await vent(50);
  const underveis = await agenter.hentAgentstatus("claude-code");
  assert.equal(underveis.tilstand, "installerer", JSON.stringify({ underveis, a }));
  assert.equal(agenter.pagarFor("claude-code"), "installasjon");
  const andre = agenter.folgInstallasjon("claude-code", (e) => b.push(e));
  assert.equal(forste.ferdig, andre.ferdig, "samme installasjon");
  await Promise.all([forste.ferdig, andre.ferdig]);
  server.valg.tregMs = 0;
  const antallNedlastinger = server.foresporsler.filter((f) => f.endsWith(".zst")).length;
  assert.equal(antallNedlastinger, 1, "bare én nedlasting");
  assert.equal(a.at(-1).type, "ferdig");
  assert.equal(b.at(-1).type, "ferdig");
  assert.equal(a.at(-1).agent.tilstand, "klar");
  assert.equal(a.at(-1).agent.installasjon.kilde, "leiv");
  assert.ok(b.some((e) => e.type === "fremdrift"), "den andre fanen fikk fremdrift");
  assert.equal(agenter.pagarFor("claude-code"), null);
  assert.equal(fs.existsSync(path.join(agentmappe, ".las")), false);
});

test("en lås fra en annen Leiv-prosess gir «opptatt»", { skip: SKIP }, async () => {
  fs.writeFileSync(path.join(agentmappe, ".las"), JSON.stringify({ pid: process.ppid, tid: new Date().toISOString() }));
  const hendelser: any[] = [];
  await agenter.folgInstallasjon("claude-code", (e) => hendelser.push(e)).ferdig;
  assert.deepEqual(hendelser, [{ type: "feil", kode: "opptatt", melding: "En installasjon eller innlogging pågår allerede." }]);
  fs.rmSync(path.join(agentmappe, ".las"));
});

test("med automatisk oppdatering av: advarselen «gammel-versjon» og handlingen «oppdater»", { skip: SKIP }, async () => {
  fs.writeFileSync(path.join(agentmappe, "sjekket.json"), JSON.stringify({ tid: new Date().toISOString(), nyeste: "2.1.500" }));
  agenter.tomStatusbuffer();
  const s = await agenter.hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(s.tilstand, "klar");
  assert.equal(s.handling, "oppdater");
  assert.equal(s.installasjon?.nyeste, "2.1.500");
  assert.deepEqual(s.advarsler, [{ kode: "gammel-versjon", melding: "En nyere versjon finnes (2.1.500)." }]);
});

test("med automatisk oppdatering på: én sjekk i døgnet, og en nyere versjon lastes ned i bakgrunnen", { skip: SKIP }, async () => {
  oppdaterKonfig((k) => (k.agenter.autoOppdater = true));
  server.valg.claudeVersjon = "2.1.501";
  fs.writeFileSync(path.join(agentmappe, "sjekket.json"), JSON.stringify({ tid: new Date(Date.now() - 25 * 3_600_000).toISOString(), nyeste: "2.1.400" }));
  server.foresporsler.length = 0;
  agenter.tomStatusbuffer();
  const s = await agenter.hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(s.tilstand, "klar", "en oppdatering i bakgrunnen gjør ikke agenten utilgjengelig");
  for (let i = 0; i < 50 && kopi.lesAktiv("claude-code")?.versjon !== "2.1.501"; i++) await vent(100);
  assert.equal(kopi.lesAktiv("claude-code")?.versjon, "2.1.501");
  assert.equal(kopi.lesAktiv("claude-code")?.forrige, "2.1.400", "forrige versjon beholdes");
  const sjekket = JSON.parse(fs.readFileSync(path.join(agentmappe, "sjekket.json"), "utf8"));
  assert.equal(sjekket.nyeste, "2.1.501");
  // Samme døgn: ingen ny sjekk.
  server.foresporsler.length = 0;
  agenter.tomStatusbuffer();
  await agenter.hentAgentstatus("claude-code", { maksAlderMs: 0 });
  await vent(200);
  assert.ok(!server.foresporsler.includes("/claude/stable"), "ingen ny sjekk samme døgn");
  for (let i = 0; i < 20 && agenter.pagarFor("claude-code"); i++) await vent(100);
});
