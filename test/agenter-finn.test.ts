/**
 * Finne og velge program: brukerens installasjon velges når den er minst like ny
 * som Leivs kopi. Leivs kopi velges når brukerens er eldre eller ikke svarer (med advarsel). Ingen virker →
 * `ma-installeres`. Claude Code inne i Claude-appen brukes bare når --version virker.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, lagFalskAgent, settTilstand, falskBinaer } from "./fixtures/agenter/hjelp.ts";
import { ekteAgentIKjenteMapper } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("finn");
const { finnProgram, egneKandidater, claudeAppKandidater, versjonFor } = await import("../src/agenter/finn.ts");
const { siterForCmd, kommandoFor, sammenlignVersjon, lesVersjon } = await import("../src/agenter/prosess.ts");
const UTEN_SH = process.platform === "win32";

/** Legger en «Leiv-kopi» av Claude Code på plass med aktiv.json. */
function leivKopi(versjon: string, virker = true): string {
  const mappe = path.join(h.hjem, "agenter", "claude-code", versjon);
  fs.mkdirSync(mappe, { recursive: true });
  const sti = path.join(mappe, "claude");
  fs.writeFileSync(sti, virker ? falskBinaer(`${versjon} (Claude Code)`) : "#!/bin/sh\nexit 3\n", { mode: 0o755 });
  fs.writeFileSync(path.join(h.hjem, "agenter", "claude-code", "aktiv.json"), JSON.stringify({ versjon, sti, sha256: "x", installert: new Date().toISOString() }));
  return sti;
}

beforeEach(() => {
  fs.rmSync(path.join(h.hjem, "agenter"), { recursive: true, force: true });
  fs.rmSync(path.join(h.bin, "claude"), { force: true });
  settTilstand(h, {});
});

test("ingen installasjon og ingen kopi gir ingenting (ma-installeres)", { skip: UTEN_SH || ekteAgentIKjenteMapper() }, async () => {
  const v = await finnProgram("claude-code");
  assert.equal(v.installasjon, undefined);
  assert.equal(v.egenVirketIkke, false);
});

test("brukerens installasjon velges når den er minst like ny som Leivs kopi", { skip: UTEN_SH }, async () => {
  lagFalskAgent(h.bin, "claude");
  settTilstand(h, { versjon: "2.1.400" });
  leivKopi("2.1.400");
  const lik = await finnProgram("claude-code");
  assert.equal(lik.installasjon?.kilde, "egen");
  assert.equal(lik.installasjon?.sti, path.join(h.bin, "claude"));
  assert.equal(lik.installasjon?.versjon, "2.1.400");

  settTilstand(h, { versjon: "2.1.500" });
  assert.equal((await finnProgram("claude-code")).installasjon?.kilde, "egen");
});

test("Leivs kopi velges når brukerens er eldre, og med advarsel når brukerens ikke svarer", { skip: UTEN_SH }, async () => {
  lagFalskAgent(h.bin, "claude");
  settTilstand(h, { versjon: "2.1.300" });
  const kopi = leivKopi("2.1.400");
  const eldre = await finnProgram("claude-code");
  assert.equal(eldre.installasjon?.kilde, "leiv");
  assert.equal(eldre.installasjon?.sti, kopi);
  assert.equal(eldre.egen?.versjon, "2.1.300");
  assert.deepEqual(eldre.advarsler, []);

  settTilstand(h, { versjonKode: 1 });
  const dod = await finnProgram("claude-code");
  assert.equal(dod.installasjon?.kilde, "leiv");
  assert.deepEqual(dod.advarsler.map((a) => a.kode), ["egen-installasjon-virker-ikke"]);
  assert.equal(dod.advarsler[0]!.melding, "Din egen installasjon svarer ikke. Leiv bruker sin egen kopi.");
});

test("en kopi som ikke svarer, regnes ikke med, og brukerens eldre installasjon brukes", { skip: UTEN_SH }, async () => {
  lagFalskAgent(h.bin, "claude");
  settTilstand(h, { versjon: "2.1.300" });
  leivKopi("2.1.400", false);
  const v = await finnProgram("claude-code");
  assert.equal(v.installasjon?.kilde, "egen");
  assert.equal(v.installasjon?.versjon, "2.1.300");
});

test("brukerens kandidater: PATH og kjente mapper, uten Leivs egne kopier og uten duplikater", { skip: UTEN_SH }, () => {
  const lokal = path.join(process.env.HOME!, ".local", "bin");
  fs.mkdirSync(lokal, { recursive: true });
  lagFalskAgent(lokal, "claude");
  lagFalskAgent(h.bin, "claude");
  fs.symlinkSync(path.join(h.bin, "claude"), path.join(h.rot, "lenke-til-claude"));
  const leivs = path.join(h.hjem, "agenter", "claude-code", "2.1.400");
  fs.mkdirSync(leivs, { recursive: true });
  lagFalskAgent(leivs, "claude");
  const env = { PATH: [h.bin, leivs, h.bin].join(":") };
  const k = egneKandidater("claude-code", { env, plattform: "linux", hjem: process.env.HOME! });
  assert.deepEqual(k, [path.join(h.bin, "claude"), path.join(lokal, "claude")]);
  fs.rmSync(lokal, { recursive: true, force: true });
});

test("Windows: .exe foretrekkes foran .cmd", () => {
  const a = path.join(h.rot, "win-a");
  const b = path.join(h.rot, "win-b");
  fs.mkdirSync(a, { recursive: true });
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(a, "codex.cmd"), "");
  fs.writeFileSync(path.join(b, "codex.exe"), "");
  const k = egneKandidater("codex", { env: { Path: `${a};${b}` }, plattform: "win32", hjem: h.rot });
  assert.deepEqual(k, [path.join(b, "codex.exe"), path.join(a, "codex.cmd")]);
});

test("Claude Code i Claude-appen (Mac): nyeste først, og bare når --version virker", { skip: UTEN_SH }, async () => {
  const rot = path.join(h.rot, "machjem", "Library", "Application Support", "Claude", "claude-code-vm");
  for (const v of ["2.1.300", "2.1.320"]) {
    fs.mkdirSync(path.join(rot, v), { recursive: true });
  }
  // 2.1.320 er laget for en virtuell maskin og kan ikke kjøres her. 2.1.300 virker.
  fs.writeFileSync(path.join(rot, "2.1.320", "claude"), "\u007fELF ikke for denne maskinen", { mode: 0o755 });
  fs.writeFileSync(path.join(rot, "2.1.300", "claude"), falskBinaer("2.1.300 (Claude Code)"), { mode: 0o755 });
  const k = claudeAppKandidater(path.join(h.rot, "machjem"));
  assert.deepEqual(k, [path.join(rot, "2.1.320", "claude"), path.join(rot, "2.1.300", "claude")]);
  assert.equal(await versjonFor("claude-code", k[0]!, "egen"), null, "en kopi laget for en VM brukes ikke");
  assert.equal(await versjonFor("claude-code", k[1]!, "egen"), "2.1.300");
  const mac = egneKandidater("claude-code", { env: { PATH: "/finnes/ikke" }, plattform: "darwin", hjem: path.join(h.rot, "machjem") });
  assert.deepEqual(mac, k);
});

test("Claude Code i Claude-appen (Mac): <versjon>/<id>/claude.app/Contents/MacOS/claude, som på en Mac", { skip: UTEN_SH }, async () => {
  const machjem = path.join(h.rot, "machjem-app");
  const rot = path.join(machjem, "Library", "Application Support", "Claude", "claude-code");
  const iApp = (v: string, id: string) => path.join(rot, v, id, "claude.app", "Contents", "MacOS", "claude");
  // Slik lå den på Mac-en: claude-code/2.1.331/5cdc5c10ac5c/claude.app/Contents/MacOS/claude. En eldre versjon ved siden av.
  for (const [v, id] of [["2.1.331", "5cdc5c10ac5c"], ["2.1.320", "a1b2c3d4e5f6"]] as const) {
    fs.mkdirSync(path.dirname(iApp(v, id)), { recursive: true });
    lagFalskAgent(path.dirname(iApp(v, id)), "claude");
  }
  // En mappe uten claude.app og en VM-kopi som ikke virker på Mac-en, kommer ikke foran.
  fs.mkdirSync(path.join(rot, "2.1.331", "tom"), { recursive: true });
  const vm = path.join(machjem, "Library", "Application Support", "Claude", "claude-code-vm", "2.1.340");
  fs.mkdirSync(vm, { recursive: true });
  fs.writeFileSync(path.join(vm, "claude"), "\u007fELF ikke for denne maskinen", { mode: 0o755 });

  const k = claudeAppKandidater(machjem);
  assert.deepEqual(k, [iApp("2.1.331", "5cdc5c10ac5c"), iApp("2.1.320", "a1b2c3d4e5f6"), path.join(vm, "claude")]);
  const mac = egneKandidater("claude-code", { env: { PATH: "/finnes/ikke" }, plattform: "darwin", hjem: machjem });
  assert.deepEqual(mac, k);
  settTilstand(h, { versjon: "2.1.331", status: { loggedIn: false, authMethod: "none" } });
  assert.equal(await versjonFor("claude-code", k[0]!, "egen"), "2.1.331");
  // Ikke innlogget som CLI (Claude-appen logger inn selv): Leiv viser «Logg inn», og innloggingen går gjennom den samme
  // binæren, også med mellomrom i stien («Application Support»).
  const { claudeInnlogging } = await import("../src/agenter/status.ts");
  const { loggInnClaude, settApner } = await import("../src/agenter/innlogging.ts");
  const innstillinger = { autoOppdater: false, claudeBrukMiljonokkel: false };
  assert.equal((await claudeInnlogging(k[0]!, "egen", innstillinger)).tilstand, "ikke-innlogget");
  const apnet: string[] = [];
  settApner((url) => apnet.push(url));
  try {
    const sider: string[] = [];
    const utfall = await loggInnClaude({ sti: k[0]!, kilde: "egen", signal: new AbortController().signal, side: (s) => sider.push(s.url), brukMiljonokkel: false });
    assert.deepEqual(utfall, { type: "ferdig" });
    assert.equal(apnet.length, 1, "innloggingssiden åpnes én gang");
    assert.deepEqual(sider, apnet);
  } finally {
    settApner();
  }
  const etter = await claudeInnlogging(k[0]!, "egen", innstillinger);
  assert.equal(etter.tilstand, "klar");
  assert.equal(etter.innlogging?.plan, "Claude Pro");
});

test("versjoner og sitering for cmd.exe", () => {
  assert.equal(lesVersjon("2.1.332 (Claude Code)"), "2.1.332");
  assert.equal(lesVersjon("codex-cli 0.172.0"), "0.172.0");
  assert.ok(sammenlignVersjon("2.1.40", "2.1.332") < 0);
  assert.ok(sammenlignVersjon("0.180.0", "0.172.0") > 0);
  assert.equal(sammenlignVersjon("2.1.332", "2.1.332"), 0);
  // Argumenter med skilletegn og anførselstegn blir én verdi også gjennom en .cmd fra npm (som cross-spawn).
  assert.equal(siterForCmd('a"b', false), '^"a\\^"b^"');
  assert.equal(siterForCmd("x & del /q *", true), '^^^"x^^^ ^^^&^^^ del^^^ /q^^^ ^^^*^^^"');
  const k = kommandoFor("C:\\Users\\Kari Nordmann\\AppData\\Roaming\\npm\\claude.cmd", ["auth", "status", "--json"], "win32");
  assert.equal(k.windowsVerbatimArguments, true);
  assert.deepEqual(k.argumenter.slice(0, 3), ["/d", "/s", "/c"]);
  assert.match(k.argumenter[3]!, /^"C:\\Users\\Kari\^ Nordmann\\AppData\\Roaming\\npm\\claude\.cmd \^\^\^"auth\^\^\^"/);
  assert.deepEqual(kommandoFor("/usr/bin/claude", ["-p"], "linux"), { fil: "/usr/bin/claude", argumenter: ["-p"] });
});
