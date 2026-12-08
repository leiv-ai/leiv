import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

// Isoler testene fra brukerens ekte ~/.leiv.
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-test-"));
process.env.LEIV_HJEM = hjem;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(REPO, "src", "cli.ts");

const { McpTilkoblinger, verktoynavn, byggStdioMiljo, tilVerktoyresultat, vaskHemmeligheter, effektiveAnnotasjoner, MAKS_RESULTAT } = await import(
  "../src/koblinger/mcp-klient.ts"
);
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type McpOppsett = import("../src/koblinger/typer.ts").McpOppsett;

const NAVNEMONSTER = /^[a-zA-Z0-9_-]{1,64}$/;
const ingenHemmeligheter = () => undefined;

function lagKobling(id: string, mcp: McpOppsett, navn = "Testkobling"): Kobling {
  return { id, navn, type: "mcp", aktiv: true, godkjenning: "endringer", mcp, opprettet: new Date().toISOString() };
}

const tilkoblinger = new McpTilkoblinger({ klientNavn: "leiv-test", arbeidsmappe: REPO, tilkoblingTimeoutMs: 30_000 });
after(async () => {
  await tilkoblinger.lukkAlle();
  fs.rmSync(hjem, { recursive: true, force: true });
});

/* ---------- Rene hjelpefunksjoner ---------- */

test("verktøynavn får prefiks, renses og kortes til 64 tegn", () => {
  assert.equal(verktoynavn("leiv", "list_ferdigheter"), "leiv__list_ferdigheter");
  assert.equal(verktoynavn("epost.ab12", "send e-post!"), "epost_ab12__send_e-post_");
  const langt = verktoynavn("kobling-med-ganske-langt-navn", "a".repeat(80));
  assert.match(langt, NAVNEMONSTER);
  assert.equal(langt.length, 64);
  // To lange navn som bare skiller seg på slutten, blir fortsatt ulike.
  assert.notEqual(verktoynavn("k", `${"b".repeat(70)}1`), verktoynavn("k", `${"b".repeat(70)}2`));
});

test("annotasjoner får spesifikasjonens standardverdier", () => {
  assert.deepEqual(effektiveAnnotasjoner(undefined), { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
  assert.deepEqual(effektiveAnnotasjoner({ readOnlyHint: true, openWorldHint: false }), {
    readOnlyHint: true,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  });
});

test("stdio-miljøet er en hviteliste pluss koblingens egne variabler", () => {
  const kilde = {
    PATH: "/usr/bin",
    HOME: "/home/test",
    HTTPS_PROXY: "http://proxy:3128",
    NO_PROXY: "localhost",
    NODE_EXTRA_CA_CERTS: "/etc/ca.pem",
    SSL_CERT_FILE: "/etc/ssl.pem",
    LANG: "nb_NO.UTF-8",
    TMPDIR: "/tmp",
    APPDATA: "C:\\Users\\t\\AppData\\Roaming",
    ANTHROPIC_API_KEY: "sk-ant-hemmelig",
    OPENAI_API_KEY: "sk-hemmelig",
    BASH_FUNC: "() { echo; }",
  };
  const miljo = byggStdioMiljo({ MIN_NOKKEL: "verdi" }, kilde);
  for (const navn of ["PATH", "HOME", "HTTPS_PROXY", "NO_PROXY", "LANG", "TMPDIR", "APPDATA"]) {
    assert.equal(miljo[navn], kilde[navn as keyof typeof kilde], navn);
  }
  assert.equal(miljo.NODE_EXTRA_CA_CERTS, undefined);
  assert.equal(miljo.SSL_CERT_FILE, undefined);
  assert.equal(miljo.MIN_NOKKEL, "verdi");
  assert.equal(miljo.ANTHROPIC_API_KEY, undefined);
  assert.equal(miljo.OPENAI_API_KEY, undefined);
  assert.equal(miljo.BASH_FUNC, undefined);
});

test("verktøyresultat: tekst slås sammen, bilder og ressurser beskrives, strukturert innhold formateres", () => {
  const r = tilVerktoyresultat({
    content: [
      { type: "text", text: "Første linje" },
      { type: "text", text: "Andre linje" },
      { type: "image", data: "A".repeat(4096), mimeType: "image/png" },
      { type: "resource", resource: { uri: "file:///notat.txt", text: "Innhold i notatet" } },
      { type: "resource", resource: { uri: "file:///bilde.bin", blob: "AAAA", mimeType: "application/octet-stream" } },
      { type: "resource_link", uri: "https://eksempel.no/dok", name: "dok" },
    ],
    structuredContent: { antall: 2, navn: "Kari" },
  });
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /Første linje\nAndre linje/);
  assert.match(r.innhold, /\[Bilde \(image\/png, ca\. 3 kB\) – ikke vist\]/);
  assert.match(r.innhold, /\[Ressurs: file:\/\/\/notat\.txt\]\nInnhold i notatet/);
  assert.match(r.innhold, /binært innhold, ikke vist/);
  assert.match(r.innhold, /\[Lenke til ressurs: dok \(https:\/\/eksempel\.no\/dok\)\]/);
  assert.match(r.innhold, /Strukturert resultat:\n\{\n {2}"antall": 2/);

  // Strukturert innhold som allerede står som JSON-tekst, gjentas ikke.
  const dobbelt = tilVerktoyresultat({ content: [{ type: "text", text: '{"a":1}' }], structuredContent: { a: 1 } });
  assert.equal(dobbelt.innhold, '{"a":1}');

  assert.equal(tilVerktoyresultat({ content: [], isError: true }).feil, true);
  assert.match(tilVerktoyresultat({ content: [] }).innhold, /ikke noe innhold/);

  const langt = tilVerktoyresultat({ content: [{ type: "text", text: "x".repeat(MAKS_RESULTAT + 5000) }] });
  assert.ok(langt.innhold.length <= MAKS_RESULTAT);
  assert.match(langt.innhold, /\[… kuttet: \d+ tegn til\.\]$/);

  const vasket = tilVerktoyresultat({ content: [{ type: "text", text: "token=hemmelig-verdi-123" }] }, ["hemmelig-verdi-123"]);
  assert.equal(vasket.innhold, "token=•••");
  assert.equal(vaskHemmeligheter("a hemmelig b hemmelig", ["hemmelig"]), "a ••• b •••");
});

/* ---------- Leivs egen MCP-server over stdio ---------- */

test("kobler til Leivs egen MCP-server over stdio, lister og kaller verktøy", async () => {
  const k = lagKobling(
    "leiv-egen",
    {
      transport: "stdio",
      kommando: process.execPath,
      argumenter: ["--import", "tsx", CLI, "mcp"],
      miljo: { LEIV_HJEM: hjem, LEIV_ARBEIDSMAPPE: REPO, LEIV_VILKAR: "godtatt" },
    },
    "Leiv selv",
  );
  const verktoy = await tilkoblinger.verktoy(k, ingenHemmeligheter);
  const navn = verktoy.map((v) => v.definisjon.navn);
  for (const n of ["sprakvask", "sok_lov", "hent_paragraf", "last_ferdighet", "list_ferdigheter"]) {
    assert.ok(navn.includes(`leiv-egen__${n}`), `mangler ${n}: ${navn.join(", ")}`);
  }
  for (const v of verktoy) {
    assert.match(v.definisjon.navn, NAVNEMONSTER);
    assert.equal(v.koblingId, "leiv-egen");
    assert.equal(v.definisjon.navn, `leiv-egen__${v.originaltNavn}`);
    assert.equal(v.definisjon.skjema.type, "object");
    assert.ok(Array.isArray(v.definisjon.skjema.required));
    assert.match(v.definisjon.beskrivelse, /Fra koblingen «Leiv selv»/);
  }
  const finn = (n: string) => verktoy.find((v) => v.originaltNavn === n)!;
  // Annotasjonene fra src/mcp.ts.
  assert.equal(finn("list_ferdigheter").skrivebeskyttet, true);
  assert.equal(finn("sok_lov").skrivebeskyttet, true);
  assert.equal(finn("hent_paragraf").skrivebeskyttet, true);
  assert.equal(finn("last_ferdighet").skrivebeskyttet, true);
  assert.equal(finn("sprakvask").skrivebeskyttet, true);
  assert.equal(finn("sok_lov").beskriv({ sporring: "innsyn" }), "Bruke verktøyet «sok_lov» fra «Leiv selv» med sporring: «innsyn»");

  const status = tilkoblinger.status("leiv-egen");
  assert.equal(status.tilkoblet, true);
  assert.equal(typeof status.stderr, "string");

  const signal = new AbortController().signal;
  const r = await tilkoblinger.kall(k, "list_ferdigheter", {}, { hemmelighet: ingenHemmeligheter, signal });
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /klarsprak/);

  const ukjent = await tilkoblinger.kall(k, "finnes_ikke", {}, { hemmelighet: ingenHemmeligheter, signal });
  assert.equal(ukjent.feil, true);
  assert.match(ukjent.innhold, /Ukjent verktøy/);

  // Samme tilkobling gjenbrukes (ingen ny prosess for neste liste).
  const igjen = await tilkoblinger.verktoy(k, ingenHemmeligheter);
  assert.equal(igjen.length, verktoy.length);

  const test1 = await tilkoblinger.test(k, ingenHemmeligheter);
  assert.equal(test1.ok, true, test1.melding);
  assert.match(test1.melding, /Koblet til «leiv»/);
  assert.ok(test1.verktoy.includes("list_ferdigheter"));

  await tilkoblinger.lukkAlle();
  assert.equal(tilkoblinger.status("leiv-egen").tilkoblet, false);
});

/* ---------- Egen liten stdio-server: miljø, hemmeligheter, krasj og ny tilkobling ---------- */

const EKKO = `
let buf = "";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
process.stderr.write("oppstart med nokkel " + process.env.HEMMELIG_NOKKEL + "\\n");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const linje = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (linje) svar(JSON.parse(linje));
  }
});
process.stdin.on("end", () => process.exit(0));
function svar(m) {
  if (m.id === undefined) return;
  const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return ok({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "ekko", version: "1.2.3" } });
  if (m.method === "tools/list") return ok({ tools: [
    { name: "miljo", description: "Viser miljøet", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
    { name: "krasj", inputSchema: { type: "object" } },
    { name: "treg", inputSchema: { type: "object" } },
  ] });
  if (m.method === "tools/call") {
    const navn = m.params.name;
    if (navn === "miljo") return ok({ content: [{ type: "text", text: "pid=" + process.pid + "\\nnavn=" + Object.keys(process.env).sort().join(",") + "\\nnokkel=" + process.env.HEMMELIG_NOKKEL + "\\nvanlig=" + process.env.VANLIG }] });
    if (navn === "krasj") { process.stderr.write("krasjer nå\\n"); process.exit(3); }
    if (navn === "treg") return setTimeout(() => ok({ content: [{ type: "text", text: "ferdig" }] }), 3000);
    return ok({ content: [{ type: "text", text: "Ukjent verktøy: " + navn }], isError: true });
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Ukjent metode" } });
}
`;

test("stdio: hemmeligheter sendes som miljø, men vaskes bort fra resultat og stderr; krasj gir ny tilkobling", async () => {
  const skript = path.join(hjem, "ekko.mjs");
  fs.writeFileSync(skript, EKKO);
  process.env.LEIV_TEST_SKAL_IKKE_ARVES = "lekket";
  const nokler: Record<string, string> = { "kobling:ekko:env:HEMMELIG_NOKKEL": "superhemmelig-42" };
  const hemmelighet = (n: string) => nokler[n];
  const k = lagKobling("ekko", {
    transport: "stdio",
    kommando: process.execPath,
    argumenter: [skript],
    miljoNavn: ["HEMMELIG_NOKKEL"],
    miljo: { VANLIG: "synlig" },
  });

  const verktoy = await tilkoblinger.verktoy(k, hemmelighet);
  assert.deepEqual(
    verktoy.map((v) => [v.definisjon.navn, v.skrivebeskyttet]),
    [
      ["ekko__miljo", true],
      ["ekko__krasj", false], // uten annotasjon: skrivende (spesifikasjonens standard)
      ["ekko__treg", false],
    ],
  );

  const r = await tilkoblinger.kall(k, "miljo", {}, { hemmelighet });
  assert.equal(r.feil, undefined);
  assert.match(r.innhold, /nokkel=•••/);
  assert.doesNotMatch(r.innhold, /superhemmelig-42/);
  assert.match(r.innhold, /vanlig=synlig/);
  assert.match(r.innhold, /HEMMELIG_NOKKEL/);
  assert.doesNotMatch(r.innhold, /LEIV_TEST_SKAL_IKKE_ARVES/);
  if (process.env.PATH) assert.match(r.innhold, /navn=.*\bPATH\b/);
  const pid1 = /pid=(\d+)/.exec(r.innhold)?.[1];

  const s = tilkoblinger.status("ekko");
  assert.equal(s.tilkoblet, true);
  assert.match(s.stderr, /oppstart med nokkel •••/);
  assert.doesNotMatch(s.stderr, /superhemmelig/);

  // Tidsavbrudd gir feil uten å kaste.
  const treg = await tilkoblinger.kall(k, "treg", {}, { hemmelighet, timeoutMs: 300 });
  assert.equal(treg.feil, true);
  assert.match(treg.innhold, /svarte ikke innen/);

  // Avbrudd fra brukeren.
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 200);
  const avbrutt = await tilkoblinger.kall(k, "treg", {}, { hemmelighet, signal: ac.signal });
  assert.equal(avbrutt.feil, true);
  assert.match(avbrutt.innhold, /avbrutt/);

  // Serveren krasjer midt i et kall.
  const krasj = await tilkoblinger.kall(k, "krasj", {}, { hemmelighet });
  assert.equal(krasj.feil, true);
  assert.match(krasj.innhold, /brutt/);
  assert.doesNotMatch(krasj.innhold, /superhemmelig/);
  assert.equal(tilkoblinger.status("ekko").tilkoblet, false);

  // Neste kall kobler til på nytt automatisk.
  const igjen = await tilkoblinger.kall(k, "miljo", {}, { hemmelighet });
  assert.equal(igjen.feil, undefined, igjen.innhold);
  const pid2 = /pid=(\d+)/.exec(igjen.innhold)?.[1];
  assert.ok(pid1 && pid2 && pid1 !== pid2, "forventet en ny prosess");

  // Endret hemmelighet gir ny tilkobling med den nye verdien.
  nokler["kobling:ekko:env:HEMMELIG_NOKKEL"] = "ny-hemmelighet-99";
  const ny = await tilkoblinger.kall(k, "miljo", {}, { hemmelighet });
  const pid3 = /pid=(\d+)/.exec(ny.innhold)?.[1];
  assert.notEqual(pid3, pid2);
  assert.doesNotMatch(ny.innhold, /ny-hemmelighet-99/);

  await tilkoblinger.lukk("ekko");
  delete process.env.LEIV_TEST_SKAL_IKKE_ARVES;
});

test("stdio: manglende hemmelighet og ukjent program gir norske feil uten å kaste fra kall og test", async () => {
  const mangler = lagKobling("mangler", { transport: "stdio", kommando: process.execPath, argumenter: ["-e", ""], miljoNavn: ["API_NOKKEL"] });
  await assert.rejects(tilkoblinger.verktoy(mangler, ingenHemmeligheter), /Mangler verdien for «API_NOKKEL»/);
  assert.match(tilkoblinger.status("mangler").feil ?? "", /API_NOKKEL/);
  const kall = await tilkoblinger.kall(mangler, "noe", {}, { hemmelighet: ingenHemmeligheter });
  assert.equal(kall.feil, true);
  assert.match(kall.innhold, /Mangler verdien/);

  const ukjent = lagKobling("ukjent", { transport: "stdio", kommando: "leiv-finnes-ikke-program-xyz" });
  const t = await tilkoblinger.test(ukjent, ingenHemmeligheter);
  assert.equal(t.ok, false);
  assert.match(t.melding, /Fant ikke programmet «leiv-finnes-ikke-program-xyz»/);
  assert.deepEqual(t.verktoy, []);
  assert.equal(tilkoblinger.status("ukjent").tilkoblet, false);
  await tilkoblinger.lukkAlle();
});

/* ---------- «Test» mens tilkoblingen er i bruk ---------- */

/** stdio-server med et tregt verktøy og to måter å slutte å svare på. */
const SAMTIDIG = `
let buf = "";
let stum = false;
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const linje = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (linje && !stum) svar(JSON.parse(linje));
  }
});
process.stdin.on("end", () => process.exit(0));
function svar(m) {
  if (m.id === undefined) return;
  const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  const tekst = (t) => ok({ content: [{ type: "text", text: t }] });
  if (m.method === "initialize") return ok({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "samtidig", version: "1.0.0" } });
  if (m.method === "tools/list") return ok({ tools: ["pid", "treg", "stum", "stum_i_kall"].map((name) => ({ name, inputSchema: { type: "object" } })) });
  if (m.method === "tools/call") {
    const navn = m.params.name;
    if (navn === "pid") return tekst("pid=" + process.pid);
    if (navn === "treg") return setTimeout(() => tekst("ferdig"), m.params.arguments?.ms ?? 1500);
    if (navn === "stum") { tekst("svarer ikke mer"); stum = true; return; }
    if (navn === "stum_i_kall") { stum = true; return; }
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Ukjent metode" } });
}
`;

function samtidigKobling(id: string, aktiv = true): Kobling {
  const skript = path.join(hjem, "samtidig.mjs");
  if (!fs.existsSync(skript)) fs.writeFileSync(skript, SAMTIDIG);
  return { ...lagKobling(id, { transport: "stdio", kommando: process.execPath, argumenter: [skript] }), aktiv };
}

const pidFra = (tekst: string) => /pid=(\d+)/.exec(tekst)?.[1];
const vent = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = { hemmelighet: ingenHemmeligheter };

test("test bryter ikke et kall som er i gang, og bruker den åpne tilkoblingen", async () => {
  const k = samtidigKobling("samtidig");
  try {
    const pid1 = pidFra((await tilkoblinger.kall(k, "pid", {}, h)).innhold);
    assert.ok(pid1);

    // En agenttur eller planlagt kjøring bruker koblingen når brukeren trykker «Test».
    const iGang = tilkoblinger.kall(k, "treg", { ms: 1500 }, h);
    await vent(200);
    const t = await tilkoblinger.test(k, ingenHemmeligheter);
    assert.equal(t.ok, true, t.melding);
    assert.match(t.melding, /Koblet til «samtidig» \(versjon 1\.0\.0\)\. Fant 4 verktøy/);
    const r = await iGang;
    assert.equal(r.feil, undefined, r.innhold);
    assert.equal(r.innhold, "ferdig");

    // Samme som for nettleseren, som testes med behold: false.
    const iGang2 = tilkoblinger.kall(k, "treg", { ms: 1000 }, h);
    await vent(200);
    const t2 = await tilkoblinger.testMedOppsett(k.id, k.mcp!, ingenHemmeligheter, { behold: false });
    assert.equal(t2.ok, true, t2.melding);
    assert.equal((await iGang2).innhold, "ferdig");

    // Ingen ny prosess: den åpne tilkoblingen ble testet og beholdt.
    assert.equal(pidFra((await tilkoblinger.kall(k, "pid", {}, h)).innhold), pid1);
    assert.equal(tilkoblinger.status(k.id).tilkoblet, true);
  } finally {
    await tilkoblinger.lukk(k.id);
  }
});

test("test av en inaktiv kobling lukker tilkoblingen testen selv startet", async () => {
  const k = samtidigKobling("samtidig-av", false);
  const t = await tilkoblinger.test(k, ingenHemmeligheter);
  assert.equal(t.ok, true, t.melding);
  assert.deepEqual(t.verktoy, ["pid", "treg", "stum", "stum_i_kall"]);
  assert.equal(tilkoblinger.status(k.id).tilkoblet, false);
  await tilkoblinger.lukk(k.id);
});

test("test starter en tilkobling som ikke svarer, på nytt når ingen kall er i gang", async () => {
  const egne = new McpTilkoblinger({ klientNavn: "leiv-test", arbeidsmappe: REPO, listeTimeoutMs: 400 });
  const k = samtidigKobling("samtidig-stum");
  try {
    const pid1 = pidFra((await egne.kall(k, "pid", {}, h)).innhold);
    assert.equal((await egne.kall(k, "stum", {}, h)).innhold, "svarer ikke mer");
    const t = await egne.test(k, ingenHemmeligheter);
    assert.equal(t.ok, true, t.melding);
    const pid2 = pidFra((await egne.kall(k, "pid", {}, h)).innhold);
    assert.ok(pid1 && pid2 && pid1 !== pid2, "forventet en ny prosess");
  } finally {
    await egne.lukkAlle();
  }
});

test("test lar en tilkobling som ikke svarer, være når et kall er i gang", async () => {
  const egne = new McpTilkoblinger({ klientNavn: "leiv-test", arbeidsmappe: REPO, listeTimeoutMs: 400 });
  const k = samtidigKobling("samtidig-opptatt");
  try {
    await egne.verktoy(k, ingenHemmeligheter);
    const iGang = egne.kall(k, "stum_i_kall", {}, { ...h, timeoutMs: 2000 });
    await vent(100);
    const t = await egne.test(k, ingenHemmeligheter);
    assert.equal(t.ok, false);
    assert.match(t.melding, /svarte ikke i tide/);
    assert.match(t.melding, /Et verktøykall er i gang på tilkoblingen, så Leiv startet den ikke på nytt/);
    // Kallet ble ikke brutt av testen, men fikk sitt eget tidsavbrudd.
    const r = await iGang;
    assert.equal(r.feil, true);
    assert.match(r.innhold, /svarte ikke innen 2 sekunder/);
    assert.doesNotMatch(r.innhold, /brutt/);

    // Når kallet er ferdig, kan testen starte tilkoblingen på nytt.
    const igjen = await egne.test(k, ingenHemmeligheter);
    assert.equal(igjen.ok, true, igjen.melding);
    assert.match((await egne.kall(k, "pid", {}, h)).innhold, /pid=\d+/);
  } finally {
    await egne.lukkAlle();
  }
});

/* ---------- HTTP: Streamable HTTP med Bearer, SSE-reserve bare ved 400/404/405 ---------- */

interface Logg {
  metode: string;
  sti: string;
  auth?: string;
}

const VERKTOY_HTTP = [
  { name: "les", description: "Leser noe", inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "slett ting!", inputSchema: { type: "object", properties: {} }, annotations: { destructiveHint: true } },
];

function svarPaRpc(m: { id?: unknown; method?: string; params?: any }): unknown {
  if (m.method === "initialize") {
    return { jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "http-test", version: "2.0.0" } } };
  }
  if (m.method === "tools/list") return { jsonrpc: "2.0", id: m.id, result: { tools: VERKTOY_HTTP } };
  if (m.method === "tools/call") {
    if (m.params.name === "les") {
      return {
        jsonrpc: "2.0",
        id: m.id,
        result: {
          content: [
            { type: "text", text: `Du skrev: ${m.params.arguments.q}` },
            { type: "text", text: "Token: Bearer hemmelig-token-123" },
          ],
          structuredContent: { q: m.params.arguments.q },
        },
      };
    }
    return { jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: `Ukjent verktøy: ${m.params.name}` }], isError: true } };
  }
  if (m.method === "ping") return { jsonrpc: "2.0", id: m.id, result: {} };
  return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Ukjent metode" } };
}

async function lesKropp(req: http.IncomingMessage): Promise<string> {
  let kropp = "";
  for await (const d of req) kropp += d;
  return kropp;
}

/** En minimal Streamable HTTP-server (JSON-svar, uten økter og uten GET-strøm). */
function streamableServer(logg: Logg[], token: string): http.Server {
  return http.createServer(async (req, res) => {
    logg.push({ metode: req.method ?? "", sti: req.url ?? "", auth: req.headers.authorization });
    if (req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401).end("nei");
    if (req.method !== "POST") return void res.writeHead(405).end();
    const m = JSON.parse(await lesKropp(req));
    if (m.id === undefined) return void res.writeHead(202).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(svarPaRpc(m)));
  });
}

/** En gammeldags SSE-server: POST på strøm-adressen gir 405, GET åpner strømmen, meldinger postes til /meldinger. */
function sseServer(logg: Logg[]): http.Server {
  let strom: http.ServerResponse | undefined;
  return http.createServer(async (req, res) => {
    logg.push({ metode: req.method ?? "", sti: req.url ?? "", auth: req.headers.authorization });
    const sti = (req.url ?? "").split("?")[0];
    if (sti === "/sse" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write("event: endpoint\ndata: /meldinger?okt=1\n\n");
      strom = res;
      return;
    }
    if (sti === "/meldinger" && req.method === "POST") {
      const m = JSON.parse(await lesKropp(req));
      res.writeHead(202).end();
      if (m.id !== undefined) strom?.write(`event: message\ndata: ${JSON.stringify(svarPaRpc(m))}\n\n`);
      return;
    }
    res.writeHead(405).end();
  });
}

async function lytt(server: http.Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

function stopp(server: http.Server): void {
  server.closeAllConnections();
  server.close();
}

test("HTTP: Streamable HTTP med hemmelig hode, verktøy, kall og vasking", async () => {
  const logg: Logg[] = [];
  const server = streamableServer(logg, "hemmelig-token-123");
  const base = await lytt(server);
  try {
    const nokler: Record<string, string> = { "kobling:http1:hode:Authorization": "Bearer hemmelig-token-123" };
    const k = lagKobling("http1", { transport: "http", url: `${base}/mcp`, hodeNavn: ["Authorization"] });
    const verktoy = await tilkoblinger.verktoy(k, (n) => nokler[n]);
    assert.deepEqual(
      verktoy.map((v) => [v.definisjon.navn, v.skrivebeskyttet]),
      [
        ["http1__les", true],
        ["http1__slett_ting_", false],
      ],
    );
    assert.equal(verktoy[1].originaltNavn, "slett ting!");
    assert.deepEqual(verktoy[0].definisjon.skjema.required, ["q"]);

    const r = await tilkoblinger.kall(k, "les", { q: "hei" }, { hemmelighet: (n) => nokler[n] });
    assert.equal(r.feil, undefined);
    assert.match(r.innhold, /Du skrev: hei/);
    assert.match(r.innhold, /Strukturert resultat:/);
    assert.doesNotMatch(r.innhold, /hemmelig-token-123/);
    assert.ok(logg.filter((l) => l.metode === "POST").every((l) => l.auth === "Bearer hemmelig-token-123"));

    const ukjent = await tilkoblinger.kall(k, "finnes_ikke", {}, { hemmelighet: (n) => nokler[n] });
    assert.equal(ukjent.feil, true);

    // Feil token: 401 gir en tydelig melding, ingen SSE-reserve og ingen lekkasje.
    nokler["kobling:http1:hode:Authorization"] = "Bearer feil-token-456";
    const foer = logg.length;
    const t = await tilkoblinger.test(k, (n) => nokler[n]);
    assert.equal(t.ok, false);
    assert.match(t.melding, /avviste tilgangen \(HTTP 401\)/);
    assert.doesNotMatch(t.melding, /feil-token-456/);
    const nye = logg.slice(foer);
    assert.ok(nye.length > 0);
    assert.ok(nye.every((l) => l.metode === "POST"), `forventet bare POST, fikk ${nye.map((l) => l.metode).join(",")}`);
  } finally {
    await tilkoblinger.lukk("http1");
    stopp(server);
  }
});

test("HTTP: faller tilbake til SSE når serveren svarer 405 på POST", async () => {
  const logg: Logg[] = [];
  const server = sseServer(logg);
  const base = await lytt(server);
  try {
    const k = lagKobling("gammel", { transport: "http", url: `${base}/sse` });
    const t = await tilkoblinger.test(k, ingenHemmeligheter);
    assert.equal(t.ok, true, t.melding);
    assert.deepEqual(t.verktoy, ["les", "slett ting!"]);
    assert.ok(logg.some((l) => l.metode === "GET" && l.sti === "/sse"));
    const r = await tilkoblinger.kall(k, "les", { q: "via sse" }, { hemmelighet: ingenHemmeligheter });
    assert.match(r.innhold, /Du skrev: via sse/);
    assert.equal(tilkoblinger.status("gammel").tilkoblet, true);
  } finally {
    await tilkoblinger.lukk("gammel");
    stopp(server);
  }
});

test("HTTP: ugyldig adresse og server som ikke svarer gir norske meldinger", async () => {
  const ugyldig = await tilkoblinger.test(lagKobling("ugyldig", { transport: "http", url: "ikke en adresse" }), ingenHemmeligheter);
  assert.equal(ugyldig.ok, false);
  assert.match(ugyldig.melding, /ugyldig/);

  const server = http.createServer();
  const base = await lytt(server);
  stopp(server); // porten er nå ledig, ingen svarer
  const borte = await tilkoblinger.test(lagKobling("borte", { transport: "http", url: `${base}/mcp` }), ingenHemmeligheter);
  assert.equal(borte.ok, false);
  assert.match(borte.melding, /Ingen svarte|Fikk ikke kontakt/);
  await tilkoblinger.lukkAlle();
});
