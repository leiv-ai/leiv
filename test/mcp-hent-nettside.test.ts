/**
 * `hent_nettside` for Claude Code og Codex gjennom Leivs MCP-server: verktøyet står i listen når gruppen «Nettsider» er
 * på, et nytt nettsted godkjennes av Leiv-serveren (POST /api/intern/godkjenning) med inndataene verktøyet sender, og
 * uten Leiv-arbeidsflaten hentes bare nettsteder som er godkjent på forhånd. Leiv-serveren viser det samme kortet som i
 * Leivs egen løkke: også med full tilgang, uten forslag om full tilgang, og «Tillat alltid» gjelder nettstedet.
 * Ingen forespørsel går ut på nettet: Leiv-serveren er en falsk tjeneste på 127.0.0.1, og alle kortene avslås.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-mcp-nettside-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
for (const m of [hjem, arbeid]) fs.mkdirSync(m, { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.HOME = rot;
process.env.USERPROFILE = rot;
(await import("../src/vilkar.ts")).godtaVilkar();

const { mcpKommando, claudeVerktoyregler } = await import("../src/leverandorer/ekstern.ts");
const { HENT_NETTSIDE_FRITTSTAENDE } = await import("../src/mcp.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { navneoppslag } = await import("../src/koblinger/index.ts");
const { nyOkt } = await import("../src/okter.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

if (navneoppslag) navneoppslag.slaOpp = async () => ["93.184.216.34"];

after(() => fs.rmSync(rot, { recursive: true, force: true }));

/** Starter Leivs MCP-server, sender forespørslene etter hverandre og gir svarene. */
async function mcp(miljo: Record<string, string>, foresporsler: { method: string; params?: unknown }[]): Promise<any[]> {
  const { command, args } = mcpKommando();
  const env: NodeJS.ProcessEnv = { ...process.env, LEIV_ARBEIDSMAPPE: arbeid, ...miljo };
  for (const n of ["LEIV_URL", "LEIV_TOKEN", "LEIV_OKT", "LEIV_AVSLATTE", "LEIV_PLANLAGT", "LEIV_KOBLINGER"]) if (!(n in miljo)) delete env[n];
  const p = spawn(command, args, { cwd: arbeid, env, stdio: ["pipe", "pipe", "pipe"] });
  let ut = "";
  let feil = "";
  p.stderr.on("data", (d: Buffer) => (feil += d.toString("utf8")));
  const svar: any[] = [];
  const venter = new Map<number, (m: any) => void>();
  p.stdout.on("data", (d: Buffer) => {
    ut += d.toString("utf8");
    let i: number;
    while ((i = ut.indexOf("\n")) >= 0) {
      const linje = ut.slice(0, i);
      ut = ut.slice(i + 1);
      const m = JSON.parse(linje);
      venter.get(m.id)?.(m);
    }
  });
  try {
    for (const [i, f] of foresporsler.entries()) {
      const id = i + 1;
      const m = await new Promise<any>((ok, nei) => {
        const stopp = setTimeout(() => nei(new Error(`Ingen svar på ${f.method} innen 45 sekunder.\n${feil}`)), 45_000);
        venter.set(id, (m) => (clearTimeout(stopp), ok(m)));
        p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...f })}\n`);
      });
      svar.push(m);
    }
  } finally {
    p.stdin.end();
    await new Promise((r) => p.once("close", r));
  }
  return svar;
}

const LISTE = { method: "tools/list" };
const kall = (args: Record<string, unknown>) => ({ method: "tools/call", params: { name: "hent_nettside", arguments: args, _meta: { "claudecode/toolUseId": "toolu_nettside1" } } });

test("verktøyet står i listen, som skrivebeskyttet og åpent mot nettet, og forsvinner når gruppen er slått av", { timeout: 120_000 }, async () => {
  const [paa] = await mcp({}, [LISTE]);
  const v = paa.result.tools.find((t: any) => t.name === "hent_nettside");
  assert.ok(v, JSON.stringify(paa.result.tools.map((t: any) => t.name)));
  assert.deepEqual(v.annotations, { readOnlyHint: true, openWorldHint: true });
  assert.deepEqual(v.inputSchema.required, ["adresse"]);
  const [av, kalt] = await mcp({ LEIV_AVSLATTE: "nettsider" }, [LISTE, kall({ adresse: "https://vg.no/" })]);
  assert.ok(!av.result.tools.some((t: any) => t.name === "hent_nettside"));
  assert.equal(kalt.result.isError, true);
});

test("uten Leiv-arbeidsflaten hentes ikke et nettsted som ikke er godkjent på forhånd, og lokale adresser avslås", { timeout: 120_000 }, async () => {
  const [nytt, lokal] = await mcp({}, [kall({ adresse: "https://vg.no/" }), kall({ adresse: "http://127.0.0.1:4790/api/okter" })]);
  assert.equal(nytt.result.isError, true);
  assert.equal(nytt.result.content[0].text, HENT_NETTSIDE_FRITTSTAENDE);
  assert.equal(lokal.result.isError, true);
  assert.match(lokal.result.content[0].text, /denne maskinen/);
});

test("et nytt nettsted sendes til Leiv-serveren med adressen og id-en til kallet, og nei stopper hentingen", { timeout: 120_000 }, async () => {
  const mottatt: { sti: string; kropp: any }[] = [];
  const server = http.createServer(async (req, res) => {
    let tekst = "";
    for await (const d of req) tekst += d;
    const kropp = JSON.parse(tekst || "{}");
    mottatt.push({ sti: req.url ?? "", kropp });
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/intern/koblingskall") return res.end(JSON.stringify({ tekst: "", verktoy: [] }));
    if (req.url === "/api/intern/sladd") return res.end(JSON.stringify({ tekst: kropp.tekst }));
    if (req.url === "/api/intern/godkjenning") return res.end(JSON.stringify({ godkjent: false, melding: "Brukeren avslo handlingen i Leiv." }));
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const [svar] = await mcp({ LEIV_URL: url, LEIV_TOKEN: "testnokkel", LEIV_OKT: "okt1" }, [kall({ url: "vg.no/nyheter" })]);
    assert.equal(svar.result.isError, true);
    assert.match(svar.result.content[0].text, /Brukeren avslo handlingen/);
    const godkjenning = mottatt.filter((m) => m.sti === "/api/intern/godkjenning");
    assert.equal(godkjenning.length, 1);
    assert.deepEqual(godkjenning[0]!.kropp, { okt: "okt1", navn: "hent_nettside", input: { adresse: "https://vg.no/nyheter" }, kallId: "toolu_nettside1" });
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

/** En tur i Leiv-serveren som tar vare på hendelsene og svarer `svar` på kortet. */
function tur(tilgang: "spor-forst" | "full", svar: false | true | "alltid" = false, planlagt?: { tillatelser: "les" | "skriv" | "full"; koblinger?: string[] }) {
  const okt = nyOkt({ tittel: "Nettsider", arbeidsmappe: arbeid, tilgang });
  const hendelser: Hendelse[] = [];
  return {
    okt,
    hendelser,
    tur: { okt, arbeidsmappe: arbeid, signal: new AbortController().signal, emit: (h: Hendelse) => hendelser.push(h), vent: async () => svar, ...(planlagt ? { planlagt } : {}) },
  };
}

test("Leiv-serveren viser kortet også med full tilgang, uten forslag om full tilgang, og «Tillat alltid» gjelder nettstedet", async () => {
  for (const tilgang of ["spor-forst", "full"] as const) {
    const t = tur(tilgang, "alltid");
    const r = await vurderInternGodkjenning({ okt: t.okt.id, navn: "hent_nettside", input: { adresse: "https://www.vg.no/nyheter" }, kallId: "toolu_1" }, t.tur);
    assert.equal(r.godkjent, true, tilgang);
    const kort = t.hendelser.find((h) => h.type === "godkjenning") as any;
    assert.ok(kort, tilgang);
    assert.equal(kort.beskrivelse, "Hente nettsiden https://www.vg.no/nyheter");
    assert.equal(kort.full, false);
    assert.equal(kort.alltid, undefined, "kortet viser «Tillat alltid»");
    assert.equal(kort.kallId, "toolu_1");
    assert.ok(t.okt.alltidTillatt.includes("domene:vg.no"), t.okt.alltidTillatt.join(" "));
    // Neste gang er nettstedet godkjent i samtalen, med og uten www.
    const igjen = await vurderInternGodkjenning({ okt: t.okt.id, navn: "hent_nettside", input: { adresse: "https://www.vg.no/sport" } }, t.tur);
    assert.equal(igjen.godkjent, true);
    const utenWww = await vurderInternGodkjenning({ okt: t.okt.id, navn: "hent_nettside", input: { adresse: "https://vg.no/" } }, t.tur);
    assert.equal(utenWww.godkjent, true);
    assert.equal(t.hendelser.filter((h) => h.type === "godkjenning").length, 1);
  }
});

test("en videresending vises med adressen den kom fra, og nei gir Leivs avslag", async () => {
  const t = tur("full");
  const r = await vurderInternGodkjenning({ okt: t.okt.id, navn: "hent_nettside", input: { adresse: "https://annet.example/side", fra: "https://vg.no/lenke" } }, t.tur);
  assert.equal(r.godkjent, false);
  const kort = t.hendelser.find((h) => h.type === "godkjenning") as any;
  assert.equal(kort.beskrivelse, "Hente nettsiden https://annet.example/side (sendt videre fra https://vg.no/lenke)");
});

test("planlagt oppgave: et nettsted som ikke er godkjent på forhånd, avslås automatisk uten kort", async () => {
  const t = tur("full", true, { tillatelser: "full", koblinger: [] });
  const r = await vurderInternGodkjenning({ okt: t.okt.id, navn: "hent_nettside", input: { adresse: "https://vg.no/" } }, t.tur);
  assert.equal(r.godkjent, false);
  assert.match(r.melding ?? "", /ikke godkjent for planlagte oppgaver/);
  assert.ok(!t.hendelser.some((h) => h.type === "godkjenning"));
});

test("gruppen «Nettsider» av: Claude Code får verken hent_nettside eller WebFetch", () => {
  const av = claudeVerktoyregler(["nettsider"]);
  assert.ok(av.nektet.includes("mcp__leiv__hent_nettside"), av.nektet.join(" "));
  assert.ok(av.nektet.includes("WebFetch"), av.nektet.join(" "));
  assert.ok(!av.tillatt.includes("mcp__leiv__hent_nettside"));
  const paa = claudeVerktoyregler([]);
  assert.ok(paa.tillatt.includes("mcp__leiv__hent_nettside"));
  assert.ok(!paa.nektet.includes("WebFetch"));
});
