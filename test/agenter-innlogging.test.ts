/**
 * Innlogging og utlogging mot falske `claude auth login` og
 * `codex app-server`: adressen Claude Code selv åpner fanges, adresser utenfor leverandørens egne domener vises ikke, stdin skrives
 * aldri, åpneren kalles nøyaktig én gang for Codex, avvisning, avbrudd, enhetskode, utlogging og reserven `codex login`.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, settTilstand, lesTilstand, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("innlogging", { agenter: ["claude", "codex"] });
const inn = await import("../src/agenter/innlogging.ts");
const agenter = await import("../src/agenter/index.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const UTEN_SH = process.platform === "win32";

let apnet: string[] = [];
inn.settApner((url) => apnet.push(url));

beforeEach(() => {
  apnet = [];
  tomLogg(h);
  agenter.tomStatusbuffer();
  oppdaterKonfig((k) => (k.agenter = { autoOppdater: false, claudeBrukMiljonokkel: false }));
});

/** Kjører en innlogging gjennom agentmodulen og samler hendelsene. */
async function loggInn(id: "claude-code" | "codex", metode: "nettleser" | "enhetskode" = "nettleser", underveis?: (a: { avbryt: () => void; hendelser: any[] }) => void) {
  const hendelser: any[] = [];
  const start = await agenter.startInnlogging(id, metode, (e) => hendelser.push(e));
  assert.ok(start.ok, JSON.stringify(start));
  if (underveis) underveis({ avbryt: start.avbryt, hendelser });
  await start.ferdig;
  return hendelser;
}

const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("innloggingsadressen: bare https på leverandørens egne domener", () => {
  assert.equal(inn.godkjentInnloggingsside("https://claude.ai/oauth/authorize?x=1", "claude-code"), "claude.ai");
  assert.equal(inn.godkjentInnloggingsside("https://platform.claude.com/x", "claude-code"), "platform.claude.com");
  assert.equal(inn.godkjentInnloggingsside("https://console.anthropic.com/x", "claude-code"), "console.anthropic.com");
  for (const ugyldig of ["http://claude.ai/x", "https://claude.ai.evil.example/x", "https://evilclaude.ai/x", "https://claude.ai:8443/x", "https://kari@claude.ai/x", "javascript:alert(1)"]) {
    assert.equal(inn.godkjentInnloggingsside(ugyldig, "claude-code"), null, ugyldig);
  }
  assert.equal(inn.godkjentInnloggingsside("https://auth.openai.com/oauth/authorize", "codex"), "auth.openai.com");
  assert.equal(inn.godkjentInnloggingsside("https://chatgpt.com/x", "codex"), "chatgpt.com");
  assert.equal(inn.godkjentInnloggingsside("https://evil.openai.com/x", "codex"), null);
  assert.equal(inn.godkjentInnloggingsside("https://claude.ai/x", "codex"), null);
});

test("adressen finnes også med ANSI-farger, OSC 8-lenker og brudd over flere linjer", () => {
  const tekst = "Opening browser…\n\u001b]8;;https://claude.ai/oauth\u0007\u001b[34mhttps://claude.ai/oauth/authorize?client_id=abc&redi\nrect_uri=http%3A%2F%2Flocalhost%3A1\u001b[0m\u001b]8;;\u0007\nPaste code here if prompted >";
  assert.equal(inn.finnInnloggingsadresse(tekst, "claude-code"), "https://claude.ai/oauth/authorize?client_id=abc&redirect_uri=http%3A%2F%2Flocalhost%3A1");
  assert.equal(inn.finnInnloggingsadresse("visit https://evil.example/claude.ai and https://claude.ai/ok.", "claude-code"), "https://claude.ai/ok");
  assert.equal(inn.finnInnloggingsadresse("ingen adresse her", "codex"), null);
});

test("Claude: adressen Claude Code selv åpner (BROWSER) brukes, åpnes én gang, og stdin skrives aldri", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { loggedIn: false, authMethod: "none" } });
  const hendelser = await loggInn("claude-code");
  const sider = hendelser.filter((e) => e.type === "innloggingsside");
  assert.equal(sider.length, 1);
  assert.match(sider[0].side.url, /^https:\/\/claude\.com\/cai\/oauth\/authorize/);
  assert.equal(sider[0].side.vert, "claude.com");
  assert.equal(sider[0].side.apnet, true);
  assert.deepEqual(apnet, [sider[0].side.url], "åpneren kalles nøyaktig én gang");
  assert.equal(hendelser[0].type, "status");
  assert.equal(hendelser[0].agent.tilstand, "logger-inn");
  const slutt = hendelser.at(-1);
  assert.equal(slutt.type, "ferdig");
  assert.equal(slutt.agent.tilstand, "klar");
  assert.equal(slutt.agent.innlogging.plan, "Claude Pro");
  const kall = lesLogg(h).find((k) => k.args.join(" ") === "auth login --claudeai" && "stdin" in k);
  assert.ok(kall, "auth login --claudeai ble kjørt");
  assert.equal(kall.stdin, "", "ingenting ble skrevet til stdin");
  assert.equal(kall.stdinSlutt, true);
  assert.equal(kall.tty, false);
  assert.ok(kall.miljo.BROWSER?.includes(path.join(h.hjem, "tmp")), "BROWSER peker på Leivs skript i ~/.leiv/tmp");
  assert.deepEqual(fs.readdirSync(path.join(h.hjem, "tmp")).filter((n) => n.startsWith("innlogging-")), [], "skriptet er ryddet bort");
});

test("Claude: uten fanget adresse brukes den utskrevne (ikke åpnet av Leiv), og adresser utenfor leverandørens egne domener vises ikke", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "none" }, login: { nettleser: false, ventMs: 2_600 } });
  const reserve = await loggInn("claude-code");
  const side = reserve.find((e) => e.type === "innloggingsside");
  assert.equal(side.side.vert, "claude.ai");
  assert.equal(side.side.apnet, false);
  assert.deepEqual(apnet, []);

  apnet = [];
  settTilstand(h, { status: { authMethod: "none" }, login: { utskrevet: "https://claude.ai.evil.example/oauth", nettleser: "https://evil.example/claude.ai", ventMs: 2_600 } });
  const ond = await loggInn("claude-code");
  assert.equal(ond.filter((e) => e.type === "innloggingsside").length, 0);
  assert.deepEqual(apnet, [], "ingenting åpnes");
});

test("Claude: avvist innlogging gir «avvist» med vasket feiltekst, og avbrudd stopper prosessen", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "none" }, login: { utfall: "feil" } });
  const avvist = await loggInn("claude-code");
  const feil = avvist.at(-1);
  assert.equal(feil.type, "feil");
  assert.equal(feil.kode, "avvist");
  assert.match(feil.melding, /^Anthropic avviste innloggingen\. Couldn't log in: Request failed with status code 403/);
  assert.ok(!feil.melding.includes("sk-ant-hemmelig"), "hemmeligheter vaskes bort");
  assert.ok(feil.melding.length <= 340);
  assert.equal(feil.agent.tilstand, "ikke-innlogget");

  settTilstand(h, { status: { authMethod: "none" }, login: { utfall: "vent", ventMs: 100 } });
  tomLogg(h);
  const avbrutt = await loggInn("claude-code", "nettleser", ({ avbryt }) => setTimeout(avbryt, 700));
  assert.equal(avbrutt.at(-1).type, "avbrutt");
  await vent(200);
  assert.ok(lesLogg(h).some((k) => k.hendelse === "sigterm"), "prosessen fikk SIGTERM");
});

test("bare én innlogging per agent om gangen", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "none" }, login: { utfall: "vent" } });
  const forste = await agenter.startInnlogging("claude-code", "nettleser", () => {});
  assert.ok(forste.ok);
  const andre = await agenter.startInnlogging("claude-code", "nettleser", () => {});
  assert.deepEqual(andre, { ok: false, status: 409, feil: "En installasjon eller innlogging pågår allerede.", kode: "opptatt" });
  assert.equal(agenter.pagarFor("claude-code"), "innlogging");
  assert.equal((await agenter.hentAgentstatus("claude-code")).tilstand, "logger-inn");
  agenter.avbrytAgent("claude-code");
  if (forste.ok) await forste.ferdig;
  assert.equal(agenter.pagarFor("claude-code"), null);
});

test("Codex: app-server, authUrl åpnes nøyaktig én gang, login/completed gir ferdig", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: "none" });
  const hendelser = await loggInn("codex");
  const side = hendelser.find((e) => e.type === "innloggingsside");
  assert.equal(side.side.vert, "auth.openai.com");
  assert.equal(side.side.apnet, true);
  assert.deepEqual(apnet, [side.side.url]);
  assert.equal(hendelser.at(-1).type, "ferdig");
  assert.equal(hendelser.at(-1).agent.innlogging.plan, "Plus");
  const start = lesLogg(h).find((k) => k.metode === "account/login/start");
  assert.deepEqual(start.params, { type: "chatgpt" });
  assert.equal(lesLogg(h).find((k) => k.metode === "initialize").params.clientInfo.name, "leiv");
});

test("Codex: success false gir «avvist», en annen innlogging gir «avbrutt-av-annen», avbrudd sender cancel", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: "none", login: { utfall: "feil" } });
  const avvist = (await loggInn("codex")).at(-1);
  assert.equal(avvist.kode, "avvist");
  assert.match(avvist.melding, /^OpenAI avviste innloggingen\./);

  settTilstand(h, { status: "none", login: { utfall: "avbrutt-av-annen" } });
  const annen = (await loggInn("codex")).at(-1);
  assert.equal(annen.kode, "avbrutt-av-annen");
  assert.equal(annen.melding, "Innloggingen ble avbrutt, kanskje fordi en annen Codex-innlogging startet. Prøv igjen.");

  settTilstand(h, { status: "none", login: { utfall: "vent" } });
  tomLogg(h);
  const avbrutt = await loggInn("codex", "nettleser", ({ avbryt }) => setTimeout(avbryt, 500));
  assert.equal(avbrutt.at(-1).type, "avbrutt");
  assert.ok(lesLogg(h).some((k) => k.metode === "account/login/cancel"), "account/login/cancel ble sendt");
});

test("Codex: engangskode gir url, kode og utløp om 15 minutter", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: "none" });
  const hendelser = await loggInn("codex", "enhetskode");
  const e = hendelser.find((x) => x.type === "enhetskode");
  assert.equal(e.enhetskode.url, "https://auth.openai.com/codex/device");
  assert.equal(e.enhetskode.kode, "ABCD-12345");
  const igjen = Date.parse(e.enhetskode.utloper) - Date.now();
  assert.ok(igjen > 14 * 60_000 && igjen <= 15 * 60_000);
  assert.deepEqual(apnet, [], "engangskoden åpner ikke nettleseren");
  assert.deepEqual(lesLogg(h).find((k) => k.metode === "account/login/start").params, { type: "chatgptDeviceCode" });
});

test("Codex bruker personvernvalgene ved innlogging, status og utlogging gjennom kommandolinjen", { skip: UTEN_SH }, async () => {
  for (const metode of ["nettleser", "enhetskode"] as const) {
    tomLogg(h);
    settTilstand(h, { status: "none", appserver: "dod" });
    const hendelser = await loggInn("codex", metode);
    if (metode === "nettleser") assert.equal(hendelser.find((e) => e.type === "innloggingsside").side.vert, "auth.openai.com");
    else assert.equal(hendelser.find((e) => e.type === "enhetskode").enhetskode.url, "https://auth.openai.com/codex/device");
    assert.equal(hendelser.at(-1).type, "ferdig");
    assert.equal(lesTilstand(h).status, "chatgpt");
    const ute = await agenter.loggUtAgent("codex");
    assert.equal(ute.tilstand, "ikke-innlogget");
    const kall = lesLogg(h).filter((k) => k.args[0] === "login" || k.args[0] === "logout");
    assert.ok(kall.some((k) => k.args[0] === "login" && k.args[1] !== "status" && k.args.includes("--device-auth") === (metode === "enhetskode")));
    assert.ok(kall.some((k) => k.args[1] === "status"));
    assert.ok(kall.some((k) => k.args[0] === "logout"));
    for (const k of kall) {
      const verdier = k.args.filter((_, i) => k.args[i - 1] === "-c");
      for (const av of ["analytics.enabled=false", "feedback.enabled=false", 'otel.exporter="none"', 'otel.metrics_exporter="none"', 'otel.trace_exporter="none"']) {
        assert.ok(verdier.includes(av), av);
      }
    }
  }
});

test("utlogging: claude auth logout og account/logout over app-server, så ny status", { skip: UTEN_SH }, async () => {
  settTilstand(h, { status: { authMethod: "claude.ai", subscriptionType: "pro" } });
  const c = await agenter.loggUtAgent("claude-code");
  assert.equal(c.tilstand, "ikke-innlogget");
  assert.ok(lesLogg(h).some((k) => k.args.join(" ") === "auth logout"));

  settTilstand(h, { status: "chatgpt" });
  tomLogg(h);
  const x = await agenter.loggUtAgent("codex");
  assert.equal(x.tilstand, "ikke-innlogget");
  assert.ok(lesLogg(h).some((k) => k.metode === "account/logout"));
  assert.ok(!lesLogg(h).some((k) => k.args[0] === "logout"), "reserven trengtes ikke");
});

test("åpneren godtar bare https", () => {
  assert.equal(inn.apneISystemnettleser("http://claude.ai/x"), false);
  assert.equal(inn.apneISystemnettleser("file:///etc/passwd"), false);
  assert.equal(inn.apneISystemnettleser("https://claude.ai/x"), true);
  assert.deepEqual(apnet, ["https://claude.ai/x"]);
});

test("i skrivebordsappen sendes adressen til hovedprosessen ({ type: «apne-ekstern» })", () => {
  inn.settApner();
  const sendt: unknown[] = [];
  const forrige = process.send;
  process.env.LEIV_SKRIVEBORD = "1";
  (process as { send?: unknown }).send = (m: unknown) => {
    sendt.push(m);
    return true;
  };
  try {
    assert.equal(inn.apneISystemnettleser("https://auth.openai.com/oauth/authorize?x=1"), true);
  } finally {
    (process as { send?: unknown }).send = forrige;
    delete process.env.LEIV_SKRIVEBORD;
    inn.settApner((url) => apnet.push(url));
  }
  assert.deepEqual(sendt, [{ type: "apne-ekstern", url: "https://auth.openai.com/oauth/authorize?x=1" }]);
});
