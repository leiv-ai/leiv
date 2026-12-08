/**
 * Kommandoer Leiv kjører selv (kjor_kommando), LibreOffice og pdftotext får ikke nøklene Leiv forvalter: nøklene til
 * API-tilbyderne, nøklene til egne modeller (`apiNokkelEnv`) og nøkkelen til MCP-serveren (LEIV_TOKEN). Andre variabler
 * med nøkler, som GITHUB_TOKEN, fjernes også, med mindre brukeren har slått på «La kommandoer bruke nøkler fra miljøet»
 * (`agenter.miljonokler`). Claude Code og Codex får heller ikke nøklene til egne modeller. Mot de ekte modulene. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kommandomiljo-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const HEMMELIGE: Record<string, string> = {
  OPENAI_API_KEY: "sk-openai-HEMMELIG-1",
  ANTHROPIC_API_KEY: "sk-ant-HEMMELIG-2",
  ANTHROPIC_AUTH_TOKEN: "HEMMELIG-3",
  GEMINI_API_KEY: "HEMMELIG-4",
  OPENROUTER_API_KEY: "HEMMELIG-5",
  CODEX_API_KEY: "HEMMELIG-6",
  MIN_LLM_NOKKEL: "egen-modell-HEMMELIG-7",
  LEIV_TOKEN: "leiv-HEMMELIG-8",
};
Object.assign(process.env, HEMMELIGE, { GITHUB_TOKEN: "gh-beholdes", LEIV_TEST_SYNLIG: "ja" });

const { oppdaterKonfig } = await import("../src/konfig.ts");
oppdaterKonfig((k) => {
  k.modeller = [{ id: "egen", navn: "Egen modell", type: "openai-kompatibel", modell: "m", baseUrl: "https://llm.eksempel.no/v1", apiNokkelEnv: "MIN_LLM_NOKKEL" }];
});
const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { kjorProsess } = await import("../src/filvisning/konvertering.ts");
const { lesDokument } = await import("../src/agent/dokumenter.ts");
const { kommandomiljo, claudeMiljo, codexMiljo } = await import("../src/agenter/miljo.ts");
const { claudeMcpKonfig, codexProsessmiljo } = await import("../src/leverandorer/ekstern.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

test("Claude-innloggingen følger bare Claude Code, også når andre miljønøkler er tillatt", () => {
  const navn = "CLAUDE_CODE_OAUTH_TOKEN";
  const eksempel = "oppdiktet-innlogging";
  const env = { [navn]: eksempel, Claude_Code_Oauth_Token: eksempel };
  for (const tillatNokler of [false, true]) {
    assert.equal(claudeMiljo({ tillatNokler }, env)[navn], eksempel);
    for (const ut of [kommandomiljo(env, [], tillatNokler), codexMiljo({ tillatNokler }, env)]) {
      assert.equal(ut[navn], undefined);
      assert.equal(ut.Claude_Code_Oauth_Token, undefined);
    }
  }
  const koblinger = { servere: { eksempel: { command: "node", args: [], env } }, codexMiljo: env } as never;
  const mcp = claudeMcpKonfig({ command: "node", args: [], env, koblinger });
  const servere = mcp.konfig.mcpServers as Record<string, { env: Record<string, string> }>;
  for (const server of [servere.leiv!, servere.eksempel!]) {
    assert.equal(server.env[navn], "");
    assert.equal(server.env.Claude_Code_Oauth_Token, undefined);
  }
  assert.ok(!Object.values(mcp.prosessmiljo).includes(eksempel));
  const codex = codexProsessmiljo({}, koblinger);
  assert.equal(codex[navn], undefined);
  assert.equal(codex.Claude_Code_Oauth_Token, undefined);
});

const UTEN_SH = process.platform === "win32";

function ingenHemmeligheter(tekst: string, hvor: string) {
  for (const [navn, verdi] of Object.entries(HEMMELIGE)) assert.ok(!tekst.includes(verdi), `${hvor}: ${navn} skal ikke være med`);
}

test("kjor_kommando: kommandoen får ikke nøklene, heller ikke GITHUB_TOKEN før brukeren slår det på, men vanlige variabler", async () => {
  const ctx = { arbeidsmappe: arbeid, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const kommando = { kommando: process.platform === "win32" ? "set" : "env" };
  const r = await utforVerktoy("kjor_kommando", kommando, ctx);
  if (process.platform !== "darwin") {
    assert.equal(r.feil, true);
    assert.match(r.innhold, /beskyttet arbeidsmappe/);
    return;
  }
  assert.equal(r.feil, undefined, r.innhold);
  ingenHemmeligheter(r.innhold, "kjor_kommando");
  assert.doesNotMatch(r.innhold, /GITHUB_TOKEN/);
  assert.match(r.innhold, /LEIV_TEST_SYNLIG=ja/);
  assert.match(r.innhold, /GIT_TERMINAL_PROMPT=0/, "git spør ikke om passord");
  // Brukeren har slått på «La kommandoer bruke nøkler fra miljøet»: GITHUB_TOKEN beholdes, men aldri Leivs egne nøkler.
  oppdaterKonfig((k) => (k.agenter.miljonokler = true));
  try {
    const med = await utforVerktoy("kjor_kommando", kommando, ctx);
    ingenHemmeligheter(med.innhold, "kjor_kommando med miljønøkler");
    assert.match(med.innhold, /GITHUB_TOKEN=gh-beholdes/);
    const planlagt = await utforVerktoy("kjor_kommando", kommando, { ...ctx, planlagt: true });
    assert.match(planlagt.innhold, /avslutningskode: 0/);
    assert.doesNotMatch(planlagt.innhold, /GITHUB_TOKEN|LEIV_TEST_SYNLIG/);
  } finally {
    oppdaterKonfig((k) => (k.agenter.miljonokler = false));
  }
});

test("LibreOffice (kjorProsess) får det samme rensede miljøet", async () => {
  const linjer: string[] = [];
  await kjorProsess(process.execPath, ["-e", "console.log(JSON.stringify(process.env))"], { tidsgrenseMs: 20_000, linje: (l) => linjer.push(l) });
  const env = JSON.parse(linjer.join("")) as Record<string, string>;
  ingenHemmeligheter(JSON.stringify(env), "soffice");
  assert.equal(env.GITHUB_TOKEN, undefined);
});

test("pdftotext får det samme rensede miljøet", { skip: UTEN_SH }, async () => {
  const bin = path.join(rot, "bin-env");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "pdftotext"), "#!/bin/sh\nexec env\n", { mode: 0o755 });
  const pdf = path.join(arbeid, "brev.pdf");
  fs.writeFileSync(pdf, "%PDF-1.4");
  const gammel = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${gammel}`;
  try {
    const ut = await lesDokument(pdf);
    ingenHemmeligheter(ut, "pdftotext");
    assert.doesNotMatch(ut, /GITHUB_TOKEN/);
  } finally {
    process.env.PATH = gammel;
  }
});

test("Claude Code og Codex får heller ikke nøklene til egne modeller", () => {
  assert.equal(claudeMiljo().MIN_LLM_NOKKEL, undefined);
  assert.equal(codexMiljo().MIN_LLM_NOKKEL, undefined);
  // Har brukeren valgt at Claude Code skal bruke nøkkelen i miljøet, beholdes den, også om en egen modell bruker den.
  const env = { ...process.env };
  oppdaterKonfig((k) => {
    k.modeller.push({ id: "api", navn: "Claude API", type: "anthropic", modell: "claude-opus-5-5", apiNokkelEnv: "ANTHROPIC_API_KEY" });
  });
  try {
    assert.equal(claudeMiljo({ brukMiljonokkel: true }, env).ANTHROPIC_API_KEY, HEMMELIGE.ANTHROPIC_API_KEY);
    assert.equal(claudeMiljo({}, env).ANTHROPIC_API_KEY, undefined);
  } finally {
    oppdaterKonfig((k) => {
      k.modeller = k.modeller.filter((m) => m.id !== "api");
    });
  }
});

test("kommandomiljo: Windows skiller ikke mellom store og små bokstaver i navnene", () => {
  const ut = kommandomiljo({ Min_Llm_Nokkel: "x", PATH: "/bin" }, ["MIN_LLM_NOKKEL"]);
  if (process.platform === "win32") assert.equal(ut.Min_Llm_Nokkel, undefined);
  else assert.equal(ut.Min_Llm_Nokkel, "x", "på Mac og Linux er det en annen variabel");
  assert.equal(ut.PATH, "/bin");
});

test("kommandoer får ikke økter i passordbehandlere, passordfraser, korte passordnavn eller adresser med passord", () => {
  // Navnene og verdiene er oppdiktet.
  const hemmelige: Record<string, string> = {
    BW_SESSION: "bitwarden-okt-oppdiktet",
    OP_SESSION_ola: "1password-okt-oppdiktet",
    MYSQL_PWD: "mysql-passord-oppdiktet",
    GITHUB_PAT: "github-pat-oppdiktet",
    GPG_PASSPHRASE: "passordfrase-oppdiktet",
    SLACK_WEBHOOK_URL: "https://hooks.eksempel.no/oppdiktet",
    DOCKER_AUTH_CONFIG: "docker-oppdiktet",
    NPM_AUTH: "npm-oppdiktet",
    JIRA_AUTH: "jira-oppdiktet",
    TS_AUTHKEY: "tailnett-oppdiktet",
    BASICAUTH: "basis-oppdiktet",
    PROXY_AUTHENTICATION: "proxy-oppdiktet",
    REDIS_URL: "redis://:redis-passord@redis.eksempel.no:6379",
    MONGODB_URI: "mongodb://kari:mongo-passord@mongo.eksempel.no/db",
    AMQP_URL: "amqp://test:amqp-passord@ko.eksempel.no",
    HTTPS_PROXY: "http://ola:proxy-passord@proxy.eksempel.no:8080",
  };
  const vanlige: Record<string, string> = {
    PWD: "/Users/ola/arbeid",
    OLDPWD: "/Users/ola",
    GIT_AUTHOR_NAME: "Åse Nordmann",
    XAUTHORITY: "/home/ola/.Xauthority",
    TERM_SESSION_ID: "w0t0p0:oppdiktet",
    SSH_AUTH_SOCK: "/tmp/ssh-ola/agent.1",
    PATH: "/usr/bin:/bin",
    HTTP_PROXY: "http://proxy.eksempel.no:8080",
    MIN_ADRESSE: "https://eksempel.no/side",
  };
  const ut = kommandomiljo({ ...hemmelige, ...vanlige }, [], false);
  for (const navn of Object.keys(hemmelige)) assert.equal(ut[navn], undefined, `${navn} fjernes`);
  for (const [navn, verdi] of Object.entries(vanlige)) assert.equal(ut[navn], verdi, `${navn} beholdes`);
  // Brukeren kan slå på at nøkler fra miljøet beholdes.
  assert.equal(kommandomiljo(hemmelige, [], true).BW_SESSION, hemmelige.BW_SESSION);
  // Claude Code og Codex trenger proxyen for å nå nettet, men får ikke de andre.
  for (const agent of [claudeMiljo({ tillatNokler: false }, { ...hemmelige }), codexMiljo({ tillatNokler: false }, { ...hemmelige })]) {
    assert.equal(agent.HTTPS_PROXY, hemmelige.HTTPS_PROXY);
    for (const navn of Object.keys(hemmelige)) if (navn !== "HTTPS_PROXY") assert.equal(agent[navn], undefined, `${navn} fjernes for agentene`);
  }
});
