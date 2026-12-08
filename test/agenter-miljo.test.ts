/**
 * Miljøet og argumentene til Claude Code og Codex:
 * - Nøklene Leiv selv forvalter for API-tilbyderne, går ikke videre til agentene (og dermed ikke til kommandoene
 *   deres). Listen dekker alle `TILBYDERINFO[*].miljovariabel` i modellkatalogen. Andre nøkler (GITHUB_TOKEN, AWS_*,
 *   DATABASE_URL) fjernes også, med mindre brukeren har slått på `agenter.miljonokler`.
 * - Codex starter uten egen plugin-katalog, varselprogrammer og appstyring, både for app-serveren og for `codex exec`.
 * - MCP-verktøy får 15 minutter hos Claude Code (MCP_TOOL_TIMEOUT og `timeout` på Leivs server), som hos Codex
 *   (`tool_timeout_sec=900`), også når miljøet har satt en lavere grense.
 * Mot den falske codex i test/fixtures/agenter, som logger argumentene. Ingen nettverk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { lagTesthjem, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("miljo", { agenter: ["codex"] });
const UTEN_SH = process.platform === "win32";

const { claudeMiljo, codexMiljo, TILBYDERNOKLER, MCP_VERKTOY_TIDSGRENSE_MS } = await import("../src/agenter/miljo.ts");
const { TILBYDERINFO } = await import("../src/modellkatalog.ts");
const { medAppserver } = await import("../src/agenter/appserver.ts");
const { codexKonfig, claudeMcpKonfig, CODEX_UTEN_NETTSOK } = await import("../src/leverandorer/ekstern.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");

/** Et miljø slik «leiv start» fra en terminal med eksporterte nøkler gir. */
const TERMINAL: NodeJS.ProcessEnv = {
  PATH: "/usr/bin:/bin",
  HOME: "/hjemme/kari",
  ANTHROPIC_API_KEY: "sk-ant-1",
  ANTHROPIC_AUTH_TOKEN: "tok-1",
  ANTHROPIC_BASE_URL: "https://proxy.example",
  OPENAI_API_KEY: "sk-openai-1",
  OPENAI_BASE_URL: "https://openai.example",
  CODEX_API_KEY: "sk-codex-1",
  GEMINI_API_KEY: "gem-1",
  MISTRAL_API_KEY: "mis-1",
  OPENROUTER_API_KEY: "or-1",
  GITHUB_TOKEN: "ghp-1",
  AWS_SECRET_ACCESS_KEY: "aws-1",
  DATABASE_URL: "postgres://ola:passord1@db/x",
  SSH_AUTH_SOCK: "/tmp/ssh-agent.sock",
  LEIV_TOKEN: "leiv-1",
  ELECTRON_RUN_AS_NODE: "1",
};

test("nøkkellisten dekker alle API-tilbyderne i modellkatalogen", () => {
  const iKatalogen = Object.values(TILBYDERINFO)
    .map((t) => t.miljovariabel)
    .filter((n): n is string => Boolean(n))
    .sort();
  assert.deepEqual([...TILBYDERNOKLER].sort(), iKatalogen);
});

test("Claude Code får ikke nøklene til de andre tilbyderne, og GITHUB_TOKEN og AWS bare når brukeren slår det på", () => {
  const env = claudeMiljo({}, TERMINAL);
  for (const n of ["OPENAI_API_KEY", "CODEX_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ELECTRON_RUN_AS_NODE"]) {
    assert.equal(env[n], undefined, n);
  }
  for (const n of ["GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY", "DATABASE_URL", "LEIV_TOKEN"]) assert.equal(env[n], undefined, n);
  assert.equal(env.SSH_AUTH_SOCK, "/tmp/ssh-agent.sock", "ssh-agenten er ingen nøkkel");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(env.PATH, "/usr/bin:/bin");
  const tillatt = claudeMiljo({ tillatNokler: true }, TERMINAL);
  assert.equal(tillatt.GITHUB_TOKEN, "ghp-1");
  assert.equal(tillatt.AWS_SECRET_ACCESS_KEY, "aws-1");
  assert.equal(tillatt.ANTHROPIC_API_KEY, undefined, "tilbydernøklene fjernes uansett");
  // Brukeren har valgt at Claude Code skal bruke nøkkelen: bare Anthropic-nøkkelen beholdes.
  const medNokkel = claudeMiljo({ brukMiljonokkel: true }, TERMINAL);
  assert.equal(medNokkel.ANTHROPIC_API_KEY, "sk-ant-1");
  assert.equal(medNokkel.OPENAI_API_KEY, undefined);
  assert.equal(medNokkel.GEMINI_API_KEY, undefined);
  assert.equal(TERMINAL.OPENAI_API_KEY, "sk-openai-1", "miljøet som sendes inn, endres ikke");
});

test("Codex får verken OpenAI-nøkkelen, ANTHROPIC_* eller de andre tilbydernes variabler", () => {
  const env = codexMiljo({}, TERMINAL);
  for (const n of [
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "CODEX_API_KEY",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "GEMINI_API_KEY",
    "MISTRAL_API_KEY",
    "OPENROUTER_API_KEY",
    "LEIV_TOKEN",
    "ELECTRON_RUN_AS_NODE",
  ]) {
    assert.equal(env[n], undefined, n);
  }
  for (const n of ["GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY", "DATABASE_URL"]) assert.equal(env[n], undefined, n);
  assert.equal(env.HOME, "/hjemme/kari");
  const tillatt = codexMiljo({ tillatNokler: true }, TERMINAL);
  assert.equal(tillatt.GITHUB_TOKEN, "ghp-1");
  assert.equal(tillatt.DATABASE_URL, "postgres://ola:passord1@db/x");
});

test("Claude starter med bruksstatistikk og feilrapportering avslått", () => {
  const env = claudeMiljo({}, { DISABLE_TELEMETRY: "", DISABLE_ERROR_REPORTING: "", CLAUDE_CODE_ENABLE_TELEMETRY: "1" });
  assert.equal(env.DISABLE_TELEMETRY, "1");
  assert.equal(env.DISABLE_ERROR_REPORTING, "1");
  assert.equal(env.CLAUDE_CODE_ENABLE_TELEMETRY, "0");
  assert.equal(env.OTEL_SDK_DISABLED, "true");
});

const AVSLATTE_CODEX_VALG = ["features.plugins=false", "notify=[]", "features.computer_use=false",
  "analytics.enabled=false", "feedback.enabled=false", 'otel.exporter="none"', 'otel.metrics_exporter="none"', 'otel.trace_exporter="none"'];

test("Codex: app-serveren starter uten plugin-katalog, varselprogrammer og appstyring", { skip: UTEN_SH }, async () => {
  tomLogg(h);
  const sti = path.join(h.bin, "codex");
  const konto = await medAppserver(sti, codexMiljo(), (a) => a.kall("account/read", { refreshToken: false }));
  assert.ok(konto, "app-serveren svarer som før");
  const start = lesLogg(h).find((k) => k.args[0] === "app-server" && !k.metode);
  assert.ok(start, JSON.stringify(lesLogg(h)));
  const verdier = start.args.filter((_, i) => start.args[i - 1] === "-c");
  for (const verdi of AVSLATTE_CODEX_VALG) assert.ok(verdier.includes(verdi), verdi);
  assert.deepEqual(start.args.slice(-2), ["--listen", "stdio://"]);
});

test("Codex: plugin-katalog, varselprogrammer og appstyring forblir av med full tilgang", { skip: UTEN_SH }, async () => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "cx", navn: "ChatGPT (abonnement)", type: "codex" }];
    k.standardModell = "cx";
    k.arbeidsmappe = h.arbeid;
  });
  tomLogg(h);
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "full", modellId: "cx" });
  // Den falske codex kjenner ikke exec og avslutter med en feil. Her gjelder bare argumentene.
  await kjorTur({ okt, tekst: "Hei", emit: () => {}, signal: new AbortController().signal, mcpMiljo: () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }), godkjenninger: { vent: async () => false } }).catch(() => {});
  const exec = lesLogg(h).find((k) => k.args[0] === "exec");
  assert.ok(exec, JSON.stringify(lesLogg(h).map((k) => k.args[0])));
  const verdier = exec.args.filter((_, i) => exec.args[i - 1] === "-c");
  for (const verdi of AVSLATTE_CODEX_VALG) assert.ok(verdier.includes(verdi), verdi);
  assert.equal(exec.miljo.OPENAI_API_KEY, undefined);
});

test("Codex får nettsøket slått av i planlagte oppgaver, ikke ellers", () => {
  const tom = { servere: {}, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  assert.equal(CODEX_UTEN_NETTSOK, 'web_search="disabled"');
  assert.ok(codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never, utenNettsok: true }).includes(CODEX_UTEN_NETTSOK));
  assert.ok(!codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never }).includes(CODEX_UTEN_NETTSOK));
});

test("Claude Code venter 15 minutter på MCP-verktøy, også når miljøet har en lavere grense", () => {
  assert.equal(MCP_VERKTOY_TIDSGRENSE_MS, 900_000);
  // Med MCP_TOOL_TIMEOUT=60000 i miljøet blir sprakvask med Borealis avbrutt etter 60 s.
  const env = claudeMiljo({}, { ...TERMINAL, MCP_TOOL_TIMEOUT: "60000" });
  assert.equal(env.MCP_TOOL_TIMEOUT, "900000");
  assert.equal(claudeMiljo({}, TERMINAL).MCP_TOOL_TIMEOUT, "900000", "også når miljøet ikke har grensen");
  assert.equal(env.MCP_TIMEOUT, undefined, "oppstartsgrensen endres ikke");
  // Med CLAUDE_AUTO_BACKGROUND_TASKS i miljøet flytter Claude Code språkvasken til bakgrunnen etter 120 s og ber om å
  // lagre filen uten svaret. Leiv slår det av, så Claude Code venter.
  const bakgrunn = claudeMiljo({}, { ...TERMINAL, CLAUDE_AUTO_BACKGROUND_TASKS: "true", CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "120000" });
  assert.equal(bakgrunn.CLAUDE_AUTO_BACKGROUND_TASKS, undefined);
  assert.equal(bakgrunn.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, "0");
  assert.equal(claudeMiljo({}, TERMINAL).CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, "0");
  // Leivs egen server har i tillegg sin egen grense i mcp-config, som går foran miljøvariabelen for akkurat den serveren.
  const tom = { servere: { epost: { command: "x", args: [] } }, tillatt: [], nektet: [], ekstraArgumenter: [], codexKonfig: [], codexMiljo: {}, trengerGodkjenning: false, koblinger: [], meldinger: [] };
  const { konfig: k } = claudeMcpKonfig({ command: "node", args: ["cli.js", "mcp"], env: { LEIV_OKT: "o1" }, koblinger: tom as never });
  assert.deepEqual(k.mcpServers.leiv, { command: "node", args: ["cli.js", "mcp"], env: { LEIV_OKT: "o1", CLAUDE_CODE_OAUTH_TOKEN: "" }, timeout: 900_000 });
  assert.deepEqual(k.mcpServers.epost, { command: "x", args: [], env: { CLAUDE_CODE_OAUTH_TOKEN: "" } });
  // Codex har samme grense i sekunder.
  assert.ok(codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never }).includes("mcp_servers.leiv.tool_timeout_sec=900"));
  // Med Leivs Python kjører Codex kommandoene uten innloggingsskall (path_helper på Mac ville lagt /usr/bin først).
  assert.ok(codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never, utenInnloggingsskall: true }).includes("allow_login_shell=false"));
  assert.ok(!codexKonfig({ command: "node", args: [], env: {}, koblinger: tom as never }).some((v) => v.startsWith("allow_login_shell")));
});

test("Claude får separate miljøverdier for to koblinger og godkjenningen", () => {
  const verdier = ["testverdi-en&to", "testverdi-blaa", "intern-prøvenøkkel"];
  const servere = {
    tabell: { command: "test", args: [], env: { PASSORD: verdier[0] } },
    kalender: { type: "http", url: "https://example.com", headers: { Authorization: verdier[1] } },
  } as const;
  const { konfig, prosessmiljo } = claudeMcpKonfig({ command: "node", args: [], env: { LEIV_TOKEN: verdier[2]! }, koblinger: { servere } as never });
  const fil = JSON.stringify(konfig);
  for (const verdi of verdier) assert.ok(!fil.includes(verdi));
  const felt = konfig.mcpServers as { tabell: { env: { PASSORD: string } }; kalender: { headers: { Authorization: string } }; leiv: { env: { LEIV_TOKEN: string } } };
  const referanser = [felt.tabell.env.PASSORD, felt.kalender.headers.Authorization, felt.leiv.env.LEIV_TOKEN];
  assert.equal(new Set(referanser).size, 3);
  assert.deepEqual(referanser.map((ref) => prosessmiljo[ref.slice(2, -1)]), verdier);
});

test("eksterne agenter får et eget Node-miljø uten forhåndslasting", () => {
  const terminal = { ...TERMINAL, NODE_OPTIONS: "--require mitt-oppsett", NODE_PATH: "annen-mappe" };
  for (const miljo of [claudeMiljo({}, terminal), codexMiljo({}, terminal)]) {
    assert.equal(miljo.NODE_OPTIONS, undefined);
    assert.equal(miljo.NODE_PATH, undefined);
  }
});
