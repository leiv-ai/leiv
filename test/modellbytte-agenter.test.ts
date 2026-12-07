/**
 * Modellbytte midt i samtalen, ende til ende mot falske «claude» og «codex» først i PATH, og rutene i serveren:
 * - Leivs løkke → Claude Code: den nye økten får samtalereferatet først i meldingen, uten innholdet i vedlegg.
 * - Claude Code → Codex → Claude Code → Codex: hver agent får det som skjedde siden sist, og bare det.
 * - To Claude Code-modeller deler økten (`--resume` og `--model`), uten referat.
 * - En glemt økt startes på nytt med hele samtalen. Et stoppet svar fra en annen agent gir ingen `<leiv-merknad>` (Å9).
 * - Personvern: fra lokal til sky uten ja blir samtalen på maskinen. PATCH svarer med det som følger med (`bytte`).
 * Ingen nettverk mot ekte tjenester.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-modellbytte-agenter-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
const arbeid2 = path.join(rot, "arbeid2");
const bin = path.join(rot, "bin");
for (const m of [hjem, arbeid, arbeid2, bin]) fs.mkdirSync(m, { recursive: true });
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "LEIV_SKRIVEBORD"]) delete process.env[n];
const logg = path.join(rot, "kall.jsonl");
const teller = path.join(rot, "teller.txt");

/** Felles for de falske agentene: leser stdin og logger argumentene og meldingen. */
const FELLES = `
const fs = require("node:fs");
const args = process.argv.slice(2);
let inn = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (inn += d));
const ut = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const verdi = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const nr = () => { const n = Number(fs.existsSync(${JSON.stringify(teller)}) ? fs.readFileSync(${JSON.stringify(teller)}, "utf8") : 0) + 1; fs.writeFileSync(${JSON.stringify(teller)}, String(n)); return n; };
const logg = (o) => fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ args, inn, ...o }) + "\\n");
`;
const CLAUDE = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("2.1.400 (Claude Code)\\n"); process.exit(0); }
if (args[0] === "auth") { process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" })); process.exit(0); }
process.stdin.on("end", () => {
  logg({ agent: "claude" });
  if (inn.includes("UKJENT") && args.includes("--resume")) {
    process.stderr.write("No conversation found with session ID: " + verdi("--resume") + "\\n");
    process.exit(1);
  }
  const okt = verdi("--resume") ?? "claude-okt-" + nr();
  ut({ type: "system", subtype: "init", session_id: okt, model: verdi("--model") ?? "standard" });
  ut({ type: "assistant", message: { content: [{ type: "text", text: "Svar fra Claude." }] }, parent_tool_use_id: null });
  ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: okt });
});
`;
const CODEX = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("codex-cli 0.172.0\\n"); process.exit(0); }
if (args[0] === "login") { process.stderr.write("Logged in using ChatGPT\\n"); process.exit(0); }
if (args[0] === "app-server") process.exit(1);
process.stdin.on("end", () => {
  logg({ agent: "codex" });
  const okt = args.includes("resume") ? args[args.indexOf("resume") + 1] : "tråd-" + nr();
  ut({ type: "thread.started", thread_id: okt });
  ut({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "Svar fra Codex." } });
  ut({ type: "turn.completed" });
});
`;
fs.writeFileSync(path.join(bin, "claude"), CLAUDE, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "codex"), CODEX, { mode: 0o755 });
process.env.PATH = [bin, "/usr/bin", "/bin"].join(path.delimiter);
process.env.HOME = path.join(rot, "brukerhjem");
fs.mkdirSync(process.env.HOME, { recursive: true });

const { kjorTur } = await import("../src/agent/lokke.ts");
const { personvernVedBytte } = await import("../src/agent/modellbytte.ts");
const { nyOkt, hentOkt, lagreOkt } = await import("../src/okter.ts");
const { oppdaterKonfig, lesKonfig } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");
import type { Melding } from "../src/agent/typer.ts";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "n" });
const UTEN_SH = process.platform === "win32";

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [
      { id: "cc", navn: "Claude Sonnet 5.5 (abonnement)", type: "claude-code", modell: "claude-sonnet-5-5" },
      { id: "cc2", navn: "Claude Haiku 5.5 (abonnement)", type: "claude-code", modell: "claude-haiku-5-5" },
      { id: "cx", navn: "GPT-6.2 Astra (abonnement)", type: "codex", modell: "gpt-6.2-astra" },
      { id: "qwen", navn: "Qwen3 1.7B (lokal)", type: "ollama", modell: "qwen3:1.7b" },
      { id: "bor", navn: "NB Borealis 4B (lokal)", type: "ollama", modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M" },
    ];
    k.standardModell = "cc";
    k.arbeidsmappe = arbeid;
    k.autoVask = false;
  });
});
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const kall = (): any[] => (fs.existsSync(logg) ? fs.readFileSync(logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

async function tur(okt: ReturnType<typeof nyOkt>, tekst: string, modellId?: string) {
  const hendelser: any[] = [];
  const fra = kall().length;
  let feil: unknown;
  try {
    await kjorTur({ okt, tekst, modellId, emit: (h) => hendelser.push(h), signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => false } });
  } catch (e) {
    feil = e;
  }
  assert.equal(feil, undefined, String(feil));
  return { hendelser, kall: kall().slice(fra) };
}

let klokke = 0;
/** Tiden nå, men alltid stigende (som tidene turene selv lagrer). */
const tid = () => new Date((klokke = Math.max(klokke + 1, Date.now() + 1))).toISOString();
/** En samtale med Qwen (lokal, Leivs løkke): kodeordet, et vedlegg og et verktøykall. */
function lokalSamtale(): Melding[] {
  return [
    {
      rolle: "bruker",
      blokker: [{ type: "tekst", tekst: "Kodeordet er MULTEBÆR. Les notatet." }, { type: "kontekst", tekst: "<vedlegg>VEDLEGGSINNHOLD</vedlegg>" }],
      vedlegg: [{ sti: "vedlegg/notat.txt", navn: "notat.txt" }],
      tid: tid(),
    },
    { rolle: "assistent", blokker: [{ type: "verktoykall", id: "k1", navn: "les_fil", input: { sti: "vedlegg/notat.txt" } }], modellId: "qwen", tid: tid() },
    { rolle: "bruker", blokker: [{ type: "verktoyresultat", id: "k1", navn: "les_fil", innhold: "Notatet handler om domenenavn." }], tid: tid() },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "OK, notert. Notatet handler om domenenavn." }], modellId: "qwen", tid: tid() },
  ];
}
const qwen = () => lesKonfig().modeller.find((m) => m.id === "qwen")!;
const cc = () => lesKonfig().modeller.find((m) => m.id === "cc")!;

test("Leivs løkke (lokal) → Claude Code: med «Bytt» får den nye økten samtalen først, uten innholdet i vedlegget", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "qwen" });
  okt.meldinger.push(...lokalSamtale());
  // Som PATCH med `samtalen: "send"` fra «Bytte til sky?».
  personvernVedBytte(okt, qwen(), cc(), "send");
  okt.modellId = "cc";
  const r = await tur(okt, "Hva var kodeordet?");
  const k = r.kall[0];
  assert.ok(!k.args.includes("--resume"), "ny økt");
  assert.match(k.inn, /^<leiv-samtalen>\nDette er samtalen så langt, fra Leiv\./);
  assert.match(k.inn, /## Bruker\nKodeordet er MULTEBÆR\. Les notatet\.\nVedlegg \(i arbeidsmappen\): vedlegg\/notat\.txt/);
  assert.match(k.inn, /## Qwen3 1\.7B \(lokal\)\n\[les_fil \{"sti":"vedlegg\/notat\.txt"\} → Notatet handler om domenenavn\.\]\n\nOK, notert\./);
  assert.ok(!k.inn.includes("VEDLEGGSINNHOLD"));
  assert.match(k.inn, /<\/leiv-samtalen>\n\nHva var kodeordet\?$/);
  assert.equal(okt.eksterne["claude-code"], "claude-okt-1");
  assert.equal(okt.eksterneSett?.["claude-code"], okt.meldinger.at(-1)!.tid);

  // Neste melding til samme agent: ingen referat.
  const neste = await tur(okt, "Takk");
  assert.equal(neste.kall[0].inn, "Takk");
  assert.ok(neste.kall[0].args.includes("--resume"));
});

test("fra lokal til sky med meldingen (uten ja i modellvelgeren): samtalen blir på maskinen", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "qwen" });
  okt.meldinger.push(...lokalSamtale());
  okt.minnemerknader = ["Merknad fra den lokale samtalen."];
  const r = await tur(okt, "Hva var kodeordet?", "cc");
  assert.equal(r.kall[0].inn, "Hva var kodeordet?", "ingenting fra den lokale samtalen");
  assert.equal(okt.lokalTil, lokalSamtale().length ? okt.meldinger[3]!.tid : undefined);
  assert.ok(!JSON.stringify(r.kall).includes("MULTEBÆR"));
});

test("Claude Code → Codex → Claude Code → Codex: hver agent får det som skjedde siden sist", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const en = await tur(okt, "Kodeordet er KREKLING.");
  assert.equal(en.kall[0].inn, "Kodeordet er KREKLING.");
  const claudeOkt = okt.eksterne["claude-code"];

  const to = await tur(okt, "Hva var kodeordet?", "cx");
  const codex1 = to.kall[0];
  assert.equal(codex1.agent, "codex");
  assert.ok(!codex1.args.includes("resume"));
  assert.match(codex1.inn, /^<leiv-instrukser>\n[\s\S]*<\/leiv-instrukser>\n\n<leiv-samtalen>\n/);
  assert.match(codex1.inn, /## Bruker\nKodeordet er KREKLING\.\n\n## Claude Sonnet 5\.5 \(abonnement\)\nSvar fra Claude\./);
  assert.match(codex1.inn, /<\/leiv-samtalen>\n\nHva var kodeordet\?$/);
  const traad = okt.eksterne.cx;
  assert.ok(traad);

  const tre = await tur(okt, "Og nå?", "cc");
  const claude2 = tre.kall[0];
  assert.deepEqual(claude2.args.slice(claude2.args.indexOf("--resume"), claude2.args.indexOf("--resume") + 2), ["--resume", claudeOkt]);
  assert.match(claude2.inn, /^<leiv-samtalen>\nEtter ditt forrige svar fortsatte samtalen uten deg/);
  assert.match(claude2.inn, /## Bruker\nHva var kodeordet\?\n\n## GPT-6\.2 Astra \(abonnement\)\nSvar fra Codex\./);
  assert.ok(!claude2.inn.includes("KREKLING"), "det Claude Code allerede har sett, sendes ikke på nytt");

  const fire = await tur(okt, "Siste", "cx");
  const codex2 = fire.kall[0];
  assert.deepEqual(codex2.args.slice(codex2.args.indexOf("resume"), codex2.args.indexOf("resume") + 2), ["resume", traad]);
  assert.match(codex2.inn, /^<leiv-samtalen>\nEtter ditt forrige svar/);
  assert.match(codex2.inn, /## Bruker\nOg nå\?\n\n## Claude Sonnet 5\.5 \(abonnement\)\nSvar fra Claude\./);
  assert.ok(!codex2.inn.includes("KREKLING") && !codex2.inn.includes("Hva var kodeordet"));
  assert.ok(!codex2.inn.includes("<leiv-instrukser>"), "instruksene er de samme");
});

test("to Claude Code-modeller: byttet fortsetter økten med --model, uten referat", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  await tur(okt, "Kodeordet er TYTTEBÆR.");
  const sesjon = okt.eksterne["claude-code"];
  const r = await tur(okt, "Hva var kodeordet?", "cc2");
  const k = r.kall[0];
  assert.equal(k.args[k.args.indexOf("--resume") + 1], sesjon);
  assert.equal(k.args[k.args.indexOf("--model") + 1], "claude-haiku-5-5");
  assert.equal(k.inn, "Hva var kodeordet?");
});

test("en glemt økt startes på nytt med hele samtalen", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const m1: Melding = { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Kodeordet er BLÅBÆR." }], tid: tid() };
  const m2: Melding = { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Notert." }], modellId: "cc", tid: tid() };
  okt.meldinger.push(m1, m2);
  okt.eksterne["claude-code"] = "gammel";
  okt.eksterneSett = { "claude-code": m2.tid };
  const r = await tur(okt, "UKJENT: hva var kodeordet?");
  assert.equal(r.kall.length, 2);
  assert.ok(r.kall[0].args.includes("--resume"));
  assert.ok(!r.kall[0].inn.includes("<leiv-samtalen>"), "første forsøk fortsetter økten uten referat");
  assert.ok(!r.kall[1].args.includes("--resume"));
  assert.match(r.kall[1].inn, /^<leiv-samtalen>\nDette er samtalen så langt[\s\S]*Kodeordet er BLÅBÆR\.[\s\S]*<\/leiv-samtalen>\n\nUKJENT: hva var kodeordet\?$/);
  assert.ok(r.hendelser.some((h) => h.type === "status" && h.tekst === "Claude Code husker ikke den tidligere samtalen. Leiv sender den med på nytt."));
});

test("et stoppet svar fra Codex gir ingen <leiv-merknad> til Claude Code, men står i referatet (Å9)", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  await tur(okt, "Første");
  const etterClaude = okt.meldinger.at(-1)!.tid;
  okt.meldinger.push(
    { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Skriv langt." }], tid: tid() },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Halvt svar fra Codex" }], modellId: "cx", tid: tid(), avbrutt: true },
  );
  assert.equal(okt.eksterneSett?.["claude-code"], etterClaude);
  const r = await tur(okt, "Fortsett");
  const inn = r.kall[0].inn;
  assert.ok(!inn.includes("<leiv-merknad>"), inn.slice(0, 200));
  assert.match(inn, /## GPT-6\.2 Astra \(abonnement\) \(stoppet før svaret var ferdig\)\nHalvt svar fra Codex/);
});

/* ---------- Rutene ---------- */

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

test("PATCH: fra lokal til sky uten ja holder samtalen på maskinen, «send» lar den følge med, og svaret sier hva som følger med", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = async (metode: string, sti: string, kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, {
      method: metode,
      headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
    });
    return { status: r.status, data: (await r.json()) as any };
  };
  try {
    const tom = (await api("POST", "/okter", { modellId: "qwen", arbeidsmappe: arbeid })).data;
    const tomBytte = await api("PATCH", `/okter/${tom.id}`, { modellId: "cc" });
    assert.equal(tomBytte.data.bytte, undefined, "ingen linje i en tom samtale");
    assert.equal(tomBytte.data.lokalTil, undefined);

    const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "qwen" });
    okt.meldinger.push(
      { rolle: "bruker", blokker: [{ type: "tekst", tekst: "Kodeordet er MULTEBÆR." }], tid: tid() },
      { rolle: "assistent", blokker: [{ type: "tekst", tekst: "OK, notert." }], modellId: "qwen", tid: tid() },
    );
    lagreOkt(okt);

    const uten = await api("PATCH", `/okter/${okt.id}`, { modellId: "cc" });
    assert.equal(uten.status, 200);
    assert.deepEqual(uten.data.bytte, { kontekst: "lokal", navn: "Claude Sonnet 5.5 (abonnement)" });
    assert.equal(hentOkt(okt.id)!.lokalTil, okt.meldinger[1]!.tid);

    // Tilbake til en lokal modell: Qwen med verktøy har bare Ollamas standard på 4 096 tokens, og ser ikke samtalen.
    assert.deepEqual((await api("PATCH", `/okter/${okt.id}`, { modellId: "qwen" })).data.bytte, { kontekst: "ingen", navn: "Qwen3 1.7B (lokal)" });
    // NB Borealis har en kort instruks uten verktøy, og får med seg samtalen.
    assert.deepEqual((await api("PATCH", `/okter/${okt.id}`, { modellId: "bor" })).data.bytte, { kontekst: "alt", utenVerktoy: true, navn: "NB Borealis 4B (lokal)" });

    const send = await api("PATCH", `/okter/${okt.id}`, { modellId: "cc", samtalen: "send" });
    assert.equal(send.data.bytte.kontekst, "alt");
    assert.equal(send.data.lokalTil, undefined);
    assert.equal(hentOkt(okt.id)!.lokalTil, undefined);

    // Sky til sky: ingen endring i personvernet, og samme modell igjen gir ingen linje.
    const sky = await api("PATCH", `/okter/${okt.id}`, { modellId: "cx" });
    assert.equal(sky.data.bytte.kontekst, "alt");
    assert.equal((await api("PATCH", `/okter/${okt.id}`, { modellId: "cx" })).data.bytte, undefined);

    // Ny arbeidsmappe: agentenes økter, og det de har sett, glemmes.
    const lagret = hentOkt(okt.id)!;
    lagret.eksterne = { "claude-code": "x" };
    lagret.eksterneSett = { "claude-code": lagret.meldinger[1]!.tid };
    lagreOkt(lagret);
    const mappe = await api("PATCH", `/okter/${okt.id}`, { arbeidsmappe: arbeid2 });
    assert.deepEqual(mappe.data.eksterne, {});
    assert.equal(mappe.data.eksterneSett, undefined);
  } finally {
    await leiv.stopp();
  }
});
