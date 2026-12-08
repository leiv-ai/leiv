/**
 * Status for Claude Code og Codex: alle variantene av `auth status`, utløp under
 * 14 dager, ANTHROPIC_API_KEY fjernes fra barnemiljøet og gir advarselen, `codex login status` med tekst på stderr,
 * tidsavbrudd gir «ukjent», bufring og frisk sjekk.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { lagTesthjem, lagFalskAgent, settTilstand, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";
import { ekteAgentIKjenteMapper } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("status", { agenter: ["claude", "codex"] });
const { tolkClaudeStatus, tolkCodexStatus, claudePlan, codexPlan } = await import("../src/agenter/status.ts");
const { hentAgentstatus, listAgentstatus, tomStatusbuffer, agentModeller } = await import("../src/agenter/index.ts");
const { TIDSGRENSER } = await import("../src/agenter/prosess.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const UTEN_SH = process.platform === "win32";

const NAA = Date.parse("2026-11-29T12:00:00Z");
const ok = (j: unknown, kode = 0) => ({ kode, stdout: JSON.stringify(j) });

beforeEach(() => {
  settTilstand(h, {});
  tomLogg(h);
  tomStatusbuffer();
  delete process.env.ANTHROPIC_API_KEY;
  oppdaterKonfig((k) => (k.agenter = { autoOppdater: false, claudeBrukMiljonokkel: false }));
});

test("claude auth status --json: alle innloggingsmetodene", () => {
  assert.equal(tolkClaudeStatus(ok({ loggedIn: false, authMethod: "none" }, 1), NAA).tilstand, "ikke-innlogget");
  assert.equal(tolkClaudeStatus({ kode: 1, stdout: "Not logged in" }, NAA).tilstand, "ikke-innlogget", "exit 1");
  const abo = tolkClaudeStatus(ok({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max", email: "kari@example.com", loginExpiresAt: "2027-06-01T00:00:00Z" }), NAA);
  assert.equal(abo.tilstand, "klar");
  assert.deepEqual(abo.innlogging, { metode: "abonnement", plan: "Claude Max", epost: "kari@example.com", utloper: "2027-06-01T00:00:00.000Z" });
  assert.deepEqual(abo.advarsler, []);
  for (const [metode, ventet, tekst] of [
    ["api_key", "api-nokkel", "en API-nøkkel"],
    ["api_key_helper", "api-nokkel", "en API-nøkkel"],
    ["oauth_token", "token", "en tilgangsnøkkel"],
    ["third_party", "skyleverandor", "en skyleverandør"],
  ] as const) {
    const r = tolkClaudeStatus(ok({ loggedIn: true, authMethod: metode }), NAA);
    assert.equal(r.tilstand, "klar", metode);
    assert.equal(r.innlogging?.metode, ventet);
    assert.deepEqual(r.advarsler, [{ kode: "annen-innlogging", melding: `Claude Code er logget inn med ${tekst}, ikke med abonnementet.` }]);
  }
  assert.equal(tolkClaudeStatus({ kode: 0, stdout: "ikke json" }, NAA).tilstand, "ukjent");
  assert.equal(tolkClaudeStatus({ kode: null, stdout: "", tidsavbrudd: true }, NAA).tilstand, "ukjent");
});

test("loginExpiresAt: passert gir «ikke innlogget», under 14 dager gir «utloper-snart»", () => {
  const utlopt = tolkClaudeStatus(ok({ authMethod: "claude.ai", subscriptionType: "pro", loginExpiresAt: "2026-11-28T12:00:00Z" }), NAA);
  assert.equal(utlopt.tilstand, "ikke-innlogget");
  const snart = tolkClaudeStatus(ok({ authMethod: "claude.ai", subscriptionType: "pro", loginExpiresAt: "2026-12-06T09:00:00Z" }), NAA);
  assert.equal(snart.tilstand, "klar");
  assert.deepEqual(snart.advarsler, [{ kode: "utloper-snart", melding: "Logg inn på nytt før 6. desember 2026, ellers stopper planlagte oppgaver." }]);
  assert.deepEqual(tolkClaudeStatus(ok({ authMethod: "claude.ai", loginExpiresAt: "2026-12-30T00:00:00Z" }), NAA).advarsler, []);
});

test("planene vises på norsk", () => {
  assert.equal(claudePlan("pro", undefined), "Claude Pro");
  assert.equal(claudePlan(undefined, "max_20x"), "Claude Max");
  assert.equal(claudePlan("ultra", undefined), "Claude Ultra");
  assert.equal(claudePlan(null, null), undefined);
  assert.equal(codexPlan("plus"), "Plus");
  assert.equal(codexPlan("team"), "Business");
});

test("codex login status: teksten står på stderr, med exit 0 og 1", () => {
  assert.equal(tolkCodexStatus({ kode: 1, stdout: "", stderr: "Not logged in\n" }).tilstand, "ikke-innlogget");
  assert.deepEqual(tolkCodexStatus({ kode: 0, stdout: "", stderr: "Logged in using ChatGPT\n" }).innlogging, { metode: "abonnement" });
  const nokkel = tolkCodexStatus({ kode: 0, stdout: "", stderr: "API key configured - sk-falsk***00000\n" });
  assert.equal(nokkel.innlogging?.metode, "api-nokkel");
  assert.deepEqual(nokkel.advarsler, [{ kode: "annen-innlogging", melding: "Codex er logget inn med en API-nøkkel, ikke med ChatGPT." }]);
  assert.equal(tolkCodexStatus({ kode: 0, stdout: "", stderr: "Logged in using access token\n" }).innlogging?.metode, "token");
  assert.equal(tolkCodexStatus({ kode: 1, stdout: "", stderr: "Error checking login status: disk\n" }).tilstand, "ukjent");
  assert.equal(tolkCodexStatus({ kode: null, stdout: "", stderr: "", tidsavbrudd: true }).tilstand, "ukjent");
});

test("ANTHROPIC_API_KEY fjernes fra barnemiljøet og gir advarselen", { skip: UTEN_SH }, async () => {
  process.env.ANTHROPIC_API_KEY = "sk-ant-api-hemmelig-123456789";
  const s = await hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(s.tilstand, "klar");
  assert.equal(s.innlogging?.metode, "abonnement");
  assert.deepEqual(s.advarsler, [{ kode: "api-nokkel-i-miljo", melding: "ANTHROPIC_API_KEY er satt på maskinen. Claude Code bruker abonnementet og ser bort fra nøkkelen." }]);
  const kall = lesLogg(h).filter((k) => k.agent === "claude");
  assert.ok(kall.length >= 2);
  for (const k of kall) assert.equal(k.miljo.ANTHROPIC_API_KEY, undefined, `fjernet for ${k.args.join(" ")}`);

  // Brukeren har valgt nøkkelen: den sendes med, og advarselen forsvinner.
  oppdaterKonfig((k) => (k.agenter.claudeBrukMiljonokkel = true));
  tomLogg(h);
  tomStatusbuffer();
  const med = await hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.deepEqual(med.advarsler, []);
  assert.ok(lesLogg(h).some((k) => k.args[0] === "auth" && k.miljo.ANTHROPIC_API_KEY === "sk-ant-api-hemmelig-123456789"));
});

test("Codex: login status, og plan og e-post fra account/read over app-server", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: "chatgpt", plan: "pro", epost: "ola@example.com" });
  const s = await hentAgentstatus("codex", { maksAlderMs: 0 });
  assert.equal(s.tilstand, "klar");
  assert.deepEqual(s.innlogging, { metode: "abonnement", plan: "Pro", epost: "ola@example.com" });
  const init = lesLogg(h).find((k) => k.metode === "initialize");
  assert.equal(init?.params?.clientInfo?.name, "leiv", "clientInfo.name er «leiv»");
  assert.deepEqual(lesLogg(h).find((k) => k.metode === "account/read")?.params, { refreshToken: false });

  settTilstand(h, { status: "none" });
  tomStatusbuffer();
  const ute = await hentAgentstatus("codex", { maksAlderMs: 0 });
  assert.equal(ute.tilstand, "ikke-innlogget");
  assert.equal(ute.handling, "logg-inn");
  assert.equal(ute.installasjon?.kilde, "egen");
  assert.equal(ute.installasjon?.versjon, "0.172.0");

  settTilstand(h, { status: "chatgpt" });
  tomStatusbuffer();
  assert.deepEqual(await agentModeller("codex"), [
    { modell: "gpt-5.5", navn: "GPT-5.5", standard: true },
    { modell: "gpt-5.5-mini", navn: "GPT-5.5 mini" },
  ]);
  assert.equal(await agentModeller("claude-code"), null);
});

test("tidsavbrudd gir «ukjent» (ikke «ikke innlogget»)", { skip: UTEN_SH }, async () => {
  const for_ = TIDSGRENSER.claudeStatus;
  TIDSGRENSER.claudeStatus = 500;
  try {
    settTilstand(h, { status: "henger" });
    const s = await hentAgentstatus("claude-code", { maksAlderMs: 0 });
    assert.equal(s.tilstand, "ukjent");
    assert.equal(s.handling, "sjekk-igjen");
    assert.equal(s.feil, "Claude Code svarte ikke i tide.");
  } finally {
    TIDSGRENSER.claudeStatus = for_;
  }
});

test("bufring: 60 s per agent, frisk sjekk med maksAlderMs 0, og samtidige sjekker deler ett kall", { skip: UTEN_SH }, async () => {
  const antall = () => lesLogg(h).filter((k) => k.agent === "claude" && k.args[0] === "auth").length;
  await Promise.all([hentAgentstatus("claude-code"), hentAgentstatus("claude-code"), listAgentstatus()]);
  assert.equal(antall(), 1, "ett kall for tre samtidige sjekker");
  await hentAgentstatus("claude-code");
  assert.equal(antall(), 1, "bufret");
  await hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(antall(), 2, "frisk");
});

test("ingen installasjon gir «ma-installeres», og en for gammel versjon gir «trenger-tilsyn»", { skip: UTEN_SH || ekteAgentIKjenteMapper() }, async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  fs.rmSync(path.join(h.bin, "claude"));
  const s = await hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(s.tilstand, "ma-installeres");
  assert.equal(s.handling, "installer");
  assert.equal(s.installasjon, undefined);
  lagFalskAgent(h.bin, "claude");
  settTilstand(h, { versjon: "2.1.200" });
  tomStatusbuffer();
  const gammel = await hentAgentstatus("claude-code", { maksAlderMs: 0 });
  assert.equal(gammel.tilstand, "trenger-tilsyn");
  assert.equal(gammel.handling, "installer");
  assert.match(gammel.feil!, /2\.1\.200 er for gammel for Leiv\. Leiv trenger versjon 2\.1\.318 eller nyere\./);
});
