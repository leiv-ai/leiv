/**
 * Rutene under /api/agenter mot en ekte Leiv-server og falske agenter:
 * 401 uten nøkkel, 403 ved fremmed Origin, 400 ved utlogging uten `bekreftet`, at e-post ikke skrives til konfig.json,
 * at `agenter_endret` sendes på /api/hendelser, 409 ved samtidig innlogging og at en lukket strøm avbryter innloggingen.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, settTilstand, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";
import { ekteAgentIKjenteMapper } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("ruter", { agenter: ["claude", "codex"] });
const { startServer } = await import("../src/server.ts");
const { settApner } = await import("../src/agenter/innlogging.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const UTEN_SH = process.platform === "win32";
settApner(() => {});

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  oppdaterKonfig((k) => (k.agenter = { autoOppdater: false, claudeBrukMiljonokkel: false }));
  leiv = await startServer({ port: 7811, planlegger: false });
});
after(async () => {
  await leiv.stopp();
  fs.rmSync(h.rot, { recursive: true, force: true });
});

const kall = (sti: string, valg: RequestInit & { utenNokkel?: boolean } = {}) =>
  fetch(`${leiv.url}/api${sti}`, {
    ...valg,
    headers: { "content-type": "application/json", ...(valg.utenNokkel ? {} : { "x-leiv-token": leiv.token }), ...(valg.headers ?? {}) },
  });

/** Leser en SSE-strøm til den slutter, og gir hendelsene. */
async function strom(sti: string, kropp: unknown = {}): Promise<any[]> {
  const r = await kall(sti, { method: "POST", body: JSON.stringify(kropp) });
  assert.equal(r.status, 200, await r.clone().text());
  const tekst = await r.text();
  return tekst
    .split("\n\n")
    .map((d) => d.replace(/^data: /, ""))
    .filter((d) => d.startsWith("{"))
    .map((d) => JSON.parse(d));
}

test("401 uten nøkkel og 403 ved fremmed Origin", async () => {
  assert.equal((await kall("/agenter", { utenNokkel: true })).status, 401);
  const fremmed = await kall("/agenter/claude-code/logg-ut", { method: "POST", body: JSON.stringify({ bekreftet: true }), headers: { origin: "http://evil.example" } });
  assert.equal(fremmed.status, 403);
  const kryss = await kall("/agenter/innstillinger", { method: "PUT", body: "{}", headers: { "sec-fetch-site": "cross-site" } });
  assert.equal(kryss.status, 403);
});

test("GET /api/agenter gir begge agentene, og ukjent agent gir 404", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "claude.ai", subscriptionType: "max", email: "kari@example.com" } });
  const r = await (await kall("/agenter?frisk=1")).json();
  assert.deepEqual(r.agenter.map((a: any) => a.id), ["claude-code", "codex"]);
  assert.equal(r.agenter[0].tilstand, "klar");
  assert.equal(r.agenter[0].innlogging.epost, "kari@example.com", "e-post vises på skjermen");
  const en = await (await kall("/agenter/codex")).json();
  assert.equal(en.navn, "Codex");
  assert.equal(en.konto, "ChatGPT");
  const ukjent = await kall("/agenter/gemini");
  assert.equal(ukjent.status, 404);
  assert.deepEqual(await ukjent.json(), { feil: "Ukjent agent." });
  // /api/status beholder formen { finnes, versjon }, regnet ut fra agentstatusen.
  const status = await (await kall("/status")).json();
  assert.deepEqual(status.clier.claude, { finnes: true, versjon: "2.1.400" });
  assert.equal(typeof status.modelltilgang, "object");
});

test("e-post og plan skrives aldri til konfig.json", { skip: UTEN_SH }, async () => {
  await kall("/agenter/innstillinger", { method: "PUT", body: JSON.stringify({ autoOppdater: false }) });
  const konfig = fs.readFileSync(path.join(h.hjem, "konfig.json"), "utf8");
  assert.ok(!konfig.includes("kari@example.com"));
  assert.ok(!konfig.includes("Claude Max"));
  assert.equal(JSON.parse(konfig).agenter.autoOppdater, false);
});

test("utlogging krever { bekreftet: true }", { skip: UTEN_SH }, async () => {
  const uten = await kall("/agenter/claude-code/logg-ut", { method: "POST", body: "{}" });
  assert.equal(uten.status, 400);
  assert.match((await uten.json()).feil, /hele maskinen/);
  assert.ok(!lesLogg(h).some((k) => k.args?.join(" ") === "auth logout"));
  const med = await kall("/agenter/claude-code/logg-ut", { method: "POST", body: JSON.stringify({ bekreftet: true }) });
  assert.equal(med.status, 200);
  assert.equal((await med.json()).tilstand, "ikke-innlogget");
});

test("agenter_endret sendes på /api/hendelser", { skip: UTEN_SH }, async () => {
  const kontroller = new AbortController();
  const r = await fetch(`${leiv.url}/api/hendelser`, { headers: { "x-leiv-token": leiv.token }, signal: kontroller.signal });
  const leser = r.body!.getReader();
  const mottatt: any[] = [];
  const lytt = (async () => {
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await leser.read();
        if (done) break;
        buffer += Buffer.from(value).toString("utf8");
        for (const d of buffer.split("\n\n").slice(0, -1)) if (d.startsWith("data: ")) mottatt.push(JSON.parse(d.slice(6)));
        buffer = buffer.split("\n\n").at(-1)!;
      }
    } catch {}
  })();
  await new Promise((r) => setTimeout(r, 100));
  const svar = await kall("/agenter/innstillinger", { method: "PUT", body: JSON.stringify({ claudeBrukMiljonokkel: false }) });
  assert.equal(svar.status, 200);
  await new Promise((r) => setTimeout(r, 300));
  kontroller.abort();
  await lytt;
  assert.ok(mottatt.some((m) => m.type === "agenter_endret" && m.id === "claude-code"), JSON.stringify(mottatt));
  assert.ok(mottatt.some((m) => m.type === "agenter_endret" && m.id === "codex"));
});

test("innlogging som SSE, 409 ved samtidig innlogging, og en lukket strøm avbryter innloggingen", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "none" } });
  const hendelser = await strom("/agenter/claude-code/logg-inn", {});
  assert.deepEqual(
    [...new Set(hendelser.map((e) => e.type))],
    ["status", "innloggingsside", "ferdig"],
  );
  assert.equal(hendelser.at(-1).agent.tilstand, "klar");

  settTilstand(h, { status: { authMethod: "none" }, login: { utfall: "vent" } });
  tomLogg(h);
  const kontroller = new AbortController();
  const forste = await fetch(`${leiv.url}/api/agenter/claude-code/logg-inn`, {
    method: "POST",
    body: "{}",
    headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
    signal: kontroller.signal,
  });
  assert.equal(forste.status, 200);
  await new Promise((r) => setTimeout(r, 600));
  const andre = await kall("/agenter/claude-code/logg-inn", { method: "POST", body: "{}" });
  assert.equal(andre.status, 409);
  assert.deepEqual(await andre.json(), { feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" });
  const installer = await kall("/agenter/claude-code/installer", { method: "POST", body: "{}" });
  assert.equal(installer.status, 409, "installasjon mens innloggingen pågår");
  kontroller.abort();
  for (let i = 0; i < 30 && !lesLogg(h).some((k) => k.hendelse === "sigterm"); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(lesLogg(h).some((k) => k.hendelse === "sigterm"), "innloggingen ble avbrutt da strømmen lukket");
  for (let i = 0; i < 30; i++) {
    const s = await (await kall("/agenter/claude-code")).json();
    if (s.tilstand !== "logger-inn") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal((await (await kall("/agenter/claude-code")).json()).tilstand, "ikke-innlogget");
});

test("engangskode bare for Codex, og innlogging uten installasjon gir 400", { skip: UTEN_SH || ekteAgentIKjenteMapper() }, async () => {
  const claude = await kall("/agenter/claude-code/logg-inn", { method: "POST", body: JSON.stringify({ metode: "enhetskode" }) });
  assert.equal(claude.status, 400);
  fs.renameSync(path.join(h.bin, "codex"), path.join(h.bin, "codex.borte"));
  try {
    const s = await (await kall("/agenter/codex?frisk=1")).json();
    assert.equal(s.tilstand, "ma-installeres");
    const r = await kall("/agenter/codex/logg-inn", { method: "POST", body: "{}" });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { feil: "Codex er ikke installert.", kode: "ikke-installert" });
  } finally {
    fs.renameSync(path.join(h.bin, "codex.borte"), path.join(h.bin, "codex"));
  }
});
