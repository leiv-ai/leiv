/**
 * Claude Code og Codex mot falske «claude» og «codex» først i PATH:
 * - Argumentene: bare brukerens innstillinger og Leivs mcp-config, systeminstruksen i en fil (0600), Leivs nøkkel i miljøet.
 * - En økt agenten har glemt, startes på nytt. Feil underveis vises og stopper turen.
 * - Hendelser fra underagenter blandes ikke inn i svaret. Endrede instrukser sendes på nytt når økten fortsettes.
 * - Status sjekkes før turen, «Not logged in · Please run /login» blir en norsk
 *   `Turfeil`, Codex får `default_tools_approval_mode="approve"` og skjuler LEIV_* for skallkommandoene, og
 *   MCP bruker den samme Node-kjøretiden som serveren i skrivebordsappen.
 * Ingen nettverk mot ekte tjenester.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Claude Code og Codex på: som i et privat testbygg (src/bygginnstillinger.ts). Standarden er av.
process.env.LEIV_ABONNEMENT = "paa";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eksterne-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { recursive: true });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
for (const n of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY"]) delete process.env[n];
/** Innloggingsstatusen de falske agentene melder («ute» gir ikke innlogget). */
const statusfil = path.join(rot, "status.txt");
const logg = path.join(rot, "kall.jsonl");
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);

/** Felles for de falske agentene: leser stdin, logger argumenter, miljø og systemfila, og svarer etter innholdet i meldingen. */
const FELLES = `
const fs = require("node:fs");
const args = process.argv.slice(2);
let inn = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (inn += d));
const ut = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const verdi = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
function loggKall(ekstra) {
  fs.appendFileSync(${JSON.stringify(logg)}, JSON.stringify({ args, inn, token: process.env.LEIV_TOKEN ?? null, leivHjem: process.env.LEIV_HJEM ?? null, ...ekstra }) + "\\n");
}
const status = fs.existsSync(${JSON.stringify(statusfil)}) ? fs.readFileSync(${JSON.stringify(statusfil)}, "utf8").trim() : "inne";
`;

const CLAUDE = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("2.1.400 (Claude Code)\\n"); process.exit(0); }
if (args[0] === "auth" && args[1] === "status") {
  process.stdout.write(JSON.stringify(status === "ute" ? { loggedIn: false, authMethod: "none" } : { loggedIn: true, authMethod: "claude.ai", subscriptionType: "max" }));
  process.exit(status === "ute" ? 1 : 0);
}
process.stdin.on("end", () => {
  const fil = verdi("--append-system-prompt-file");
  const system = fil && fs.existsSync(fil) ? { tekst: fs.readFileSync(fil, "utf8"), modus: fs.statSync(fil).mode & 0o777, fil } : null;
  const af = verdi("--agents");
  const agenter = af && fs.existsSync(af) ? { innhold: JSON.parse(fs.readFileSync(af, "utf8")), modus: fs.statSync(af).mode & 0o777, fil: af } : null;
  loggKall({ agent: "claude", system, agenter });
  if (inn.includes("UKJENT") && args.includes("--resume")) {
    process.stderr.write("No conversation found with session ID: " + verdi("--resume") + "\\n");
    process.exit(1);
  }
  if (inn.includes("Arbeidsmappe avvist")) {
    process.stderr.write("Can't read the current directory (EPERM). Start Claude Code from a different directory.\\n");
    process.exit(1);
  }
  ut({ type: "system", subtype: "init", session_id: "ny-sesjon", model: "falsk", apiKeySource: "none" });
  if (inn.includes("UTLOGGET")) {
    // Slik Claude Code svarer når innloggingen er utløpt (…/innlogging/claude-code.md 2.5).
    ut({ type: "assistant", error: "authentication_failed", message: { content: [{ type: "text", text: "Not logged in · Please run /login" }] }, parent_tool_use_id: null });
    ut({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login", session_id: "ny-sesjon" });
    process.exit(1);
  }
  if (inn.includes("FEIL")) {
    ut({ type: "assistant", message: { content: [{ type: "text", text: "Halvveis." }] }, parent_tool_use_id: null });
    ut({ type: "result", subtype: "error_during_execution", is_error: true, result: "API Error: 529 Overloaded", session_id: "ny-sesjon" });
    process.exit(1);
  }
  if (inn.includes("UNDERAGENT")) {
    ut({ type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_task", name: "Task", input: { prompt: "tell filer" } }] }, parent_tool_use_id: null });
    ut({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "SUB-NOTAT" } }, parent_tool_use_id: "toolu_task" });
    ut({ type: "assistant", message: { content: [{ type: "text", text: "SUB-NOTAT" }, { type: "tool_use", id: "toolu_sub", name: "Read", input: { file_path: "a" } }] }, parent_tool_use_id: "toolu_task" });
    ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_sub", content: "innhold" }] }, parent_tool_use_id: "toolu_task" });
    ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_task", content: "To filer." }] }, parent_tool_use_id: null });
    ut({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "HOVEDSVAR" } }, parent_tool_use_id: null });
    ut({ type: "assistant", message: { content: [{ type: "text", text: "HOVEDSVAR" }] }, parent_tool_use_id: null });
  } else {
    ut({ type: "assistant", message: { content: [{ type: "text", text: "Svar." }] }, parent_tool_use_id: null });
  }
  ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "ny-sesjon" });
});
`;

const CODEX = `#!${process.execPath}
${FELLES}
if (args[0] === "--version") { process.stdout.write("codex-cli 0.172.0\\n"); process.exit(0); }
if (args[0] === "login" && args[1] === "status") {
  process.stderr.write(status === "ute" ? "Not logged in\\n" : "Logged in using ChatGPT\\n");
  process.exit(status === "ute" ? 1 : 0);
}
if (args[0] === "app-server") process.exit(1);
process.stdin.on("end", () => {
  loggKall({ agent: "codex" });
  if (inn.includes("UKJENT") && args.includes("resume")) {
    process.stderr.write("Error: no rollout found for thread id " + args[args.indexOf("resume") + 1] + "\\n");
    process.exit(1);
  }
  ut({ type: "thread.started", thread_id: "tråd-1" });
  ut({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: inn.includes("FEIL") ? "Halvveis." : "Svar." } });
  if (inn.includes("FEIL")) {
    ut({ type: "turn.failed", error: { message: "You've hit your usage limit." } });
    process.exit(1);
  }
  ut({ type: "turn.completed" });
});
`;
fs.writeFileSync(path.join(bin, "claude"), CLAUDE, { mode: 0o755 });
fs.writeFileSync(path.join(bin, "codex"), CODEX, { mode: 0o755 });
// Bare de falske agentene og systemets mapper: en ekte claude eller codex andre steder i PATH (eller i ~/.local/bin)
// skal aldri startes av testene.
process.env.PATH = [bin, "/usr/bin", "/bin"].join(path.delimiter);
process.env.HOME = path.join(rot, "brukerhjem");
fs.mkdirSync(process.env.HOME, { recursive: true });

const { kjorTur, sisteSvar } = await import("../src/agent/lokke.ts");
const { tomStatusbuffer } = await import("../src/agenter/index.ts");
const { leivMcpMiljo } = await import("../src/leverandorer/ekstern.ts");
const { hentOkt } = await import("../src/okter.ts");
const { nyOkt, lagreOkt, byttArbeidsmappe } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { opprettProsjekt } = await import("../src/prosjekter.ts");

const NOKKEL = "hemmelig-leiv-nokkel-123";
const mcpMiljo = () => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: NOKKEL });
const UTEN_SH = process.platform === "win32";

before(() => {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [
      { id: "cc", navn: "Claude (abonnement)", type: "claude-code" },
      { id: "cx", navn: "ChatGPT (abonnement)", type: "codex" },
    ];
    k.standardModell = "cc";
    k.arbeidsmappe = arbeid;
  });
});
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const kall = (): any[] => (fs.existsSync(logg) ? fs.readFileSync(logg, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

async function tur(okt: ReturnType<typeof nyOkt>, tekst: string, valg: { vedlegg?: string[]; provIgjen?: boolean } = {}) {
  const hendelser: any[] = [];
  const fra = kall().length;
  let feil: unknown;
  try {
    await kjorTur({ okt, tekst, ...valg, emit: (h) => hendelser.push(h), signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => false } });
  } catch (e) {
    feil = e;
  }
  return { hendelser, feil, kall: kall().slice(fra) };
}

test("Claude Code: bare brukerens innstillinger, systeminstruksen i en privat fil, og endrede instrukser sendes på nytt", { skip: UTEN_SH }, async () => {
  const prosjekt = opprettProsjekt({ navn: "Sak", mappe: arbeid, instruks: "Saken gjelder Ola Nordmann (f. 01.02.2015)." });
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc", prosjektId: prosjekt.id });
  const forste = await tur(okt, "Hei");
  assert.equal(forste.feil, undefined);
  const k = forste.kall[0];
  assert.equal(k.args[k.args.indexOf("--setting-sources") + 1], "user");
  assert.ok(k.args.includes("--strict-mcp-config"));
  assert.ok(!k.args.includes("--append-system-prompt"));
  assert.ok(!JSON.stringify(k.args).includes("Ola Nordmann"), "prosjektinstruksen er ikke i argumentene (synlig i ps)");
  assert.ok(!JSON.stringify(k.args).includes(NOKKEL));
  assert.match(k.system.tekst, /Saken gjelder Ola Nordmann/);
  assert.equal(k.system.modus, 0o600);
  assert.equal(fs.existsSync(k.system.fil), false, "fila slettes etter turen");
  // Underagentene får Leivs instruks, også prosjektinstruksen, fra en privat fil som slettes etter turen.
  for (const navn of ["general-purpose", "Explore", "Plan"]) {
    assert.match(k.agenter.innhold[navn].prompt, /Du er en underagent[\s\S]*Saken gjelder Ola Nordmann/, navn);
    assert.match(k.agenter.innhold[navn].prompt, /Skjulte instrukser:/, navn);
  }
  assert.ok(k.agenter.innhold.Explore.disallowedTools.includes("Write"));
  assert.equal(k.agenter.modus, 0o600);
  assert.equal(fs.existsSync(k.agenter.fil), false, "fila slettes etter turen");
  // Claude Code har én økt per samtale, uansett modell (modellbytte, `agentnokkel`).
  assert.equal(okt.eksterne["claude-code"], "ny-sesjon");

  // Samme instrukser: ingenting ekstra i meldingen. Endret prosjektinstruks: sendes foran meldingen når økten fortsettes.
  const andre = await tur(okt, "Mer");
  assert.ok(andre.kall[0].args.includes("--resume"));
  assert.equal(andre.kall[0].inn, "Mer");
  const ny = opprettProsjekt({ navn: "Annen", mappe: arbeid, instruks: "Svar alltid på nynorsk." });
  okt.prosjektId = ny.id;
  lagreOkt(okt);
  const tredje = await tur(okt, "Igjen");
  assert.match(tredje.kall[0].inn, /Instruksene fra Leiv er endret[\s\S]*Svar alltid på nynorsk\.[\s\S]*Igjen$/);
});

test("Claude Code: en arbeidsmappe uten lesetilgang gir beskjed om å bytte mappe", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const { feil } = await tur(okt, "Arbeidsmappe avvist");
  assert.match(String(feil), /Leiv får ikke lese arbeidsmappen\. Velg en annen arbeidsmappe og prøv igjen\./);
  const lagret = hentOkt(okt.id);
  assert.equal(lagret?.arbeidsmappe, arbeid);
  assert.equal(lagret?.meldinger.at(-1)?.rolle, "bruker");
  assert.match(lagret?.feil?.melding ?? "", /Velg en annen arbeidsmappe/);
  assert.equal(lagret?.feil?.kode, "mappe-utilgjengelig");
});

test("nye og eldre samtaler krever nytt valg av vedlegg etter mappebytte", { skip: UTEN_SH }, async () => {
  const sti = "notat.txt";
  const annen = fs.mkdtempSync(path.join(rot, "ny-mappe-"));
  fs.writeFileSync(path.join(arbeid, sti), "Notatet fra første mappe.");
  fs.writeFileSync(path.join(annen, sti), "Notatet fra andre mappe.");
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  await tur(okt, "Les vedlegget", { vedlegg: [sti] });
  const melding = okt.meldinger.find((m) => m.vedlegg?.length)!;
  assert.equal(melding.vedleggsmappe, arbeid);
  byttArbeidsmappe(okt, annen);
  for (const gammel of [false, true]) {
    if (gammel) delete melding.vedleggsmappe;
    const resultat = await tur(okt, "Les vedlegget", { vedlegg: [sti], provIgjen: true });
    assert.match(String(resultat.feil), /Legg ved filene på nytt/);
    assert.equal(resultat.kall.length, 0);
  }
  const nytt = await tur(okt, "Les notatet jeg valgte på nytt", { vedlegg: [sti] });
  assert.equal(nytt.feil, undefined);
  assert.equal([...okt.meldinger].reverse().find((m) => m.vedlegg?.length)?.vedleggsmappe, annen);
});

test("Claude Code: en glemt økt startes på nytt, og feil underveis vises og stopper turen", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  okt.eksterne.cc = "gammel-sesjon";
  okt.eksterneInstruks = {};
  const r = await tur(okt, "UKJENT");
  assert.equal(r.feil, undefined, String(r.feil));
  assert.equal(r.kall.length, 2);
  assert.ok(r.kall[0].args.includes("--resume") && !r.kall[1].args.includes("--resume"));
  assert.ok(r.hendelser.some((h) => h.type === "status" && /husker ikke den tidligere samtalen/.test(h.tekst)));
  // Den gamle økten lå under modellens id (samtaler fra før). Den nye lagres med nøkkelen per agent.
  assert.equal(okt.eksterne["claude-code"], "ny-sesjon");

  const feil = await tur(okt, "FEIL");
  assert.match(String(feil.feil), /Claude Code stoppet med en feil: API Error: 529 Overloaded/);
  const siste = okt.meldinger.at(-1)!;
  assert.equal(siste.rolle, "assistent");
  assert.match(JSON.stringify(siste.blokker), /Halvveis\./, "det agenten rakk, er lagret");
  assert.doesNotMatch(JSON.stringify(siste.blokker), /stoppet med en feil/, "feilen står i okt.feil, ikke i svaret i tillegg");
});

test("Claude Code: teksten fra underagenter blandes ikke inn i svaret, men stegene deres vises og lagres", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const r = await tur(okt, "UNDERAGENT");
  assert.equal(r.feil, undefined);
  const tekst = r.hendelser.filter((h) => h.type === "tekst").map((h) => h.tekst).join("");
  assert.equal(tekst, "HOVEDSVAR");
  const blokker = okt.meldinger.at(-1)!.blokker;
  assert.ok(!JSON.stringify(blokker).includes("SUB-NOTAT"));
  assert.ok(blokker.some((b) => b.type === "verktoykall" && b.navn === "Task"));
  // Det underagenten leste, står som et eget steg, med resultatet, både mens turen går og i den lagrede økten.
  assert.ok(blokker.some((b) => b.type === "verktoykall" && b.id === "toolu_sub" && b.navn === "Read"));
  assert.ok(blokker.some((b) => b.type === "verktoyresultat" && b.id === "toolu_sub" && b.innhold === "innhold"));
  assert.ok(r.hendelser.some((h) => h.type === "verktoy_start" && h.id === "toolu_sub" && h.navn === "Read"));
  assert.ok(r.hendelser.some((h) => h.type === "verktoy_resultat" && h.id === "toolu_sub" && h.resultat === "innhold"));
  assert.equal(sisteSvar(okt), "HOVEDSVAR");
});

test("Codex: Leivs nøkkel i miljøet, instruksene på nytt når de endres, og feil og glemte økter", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cx" });
  const forste = await tur(okt, "Hei");
  assert.equal(forste.feil, undefined, String(forste.feil));
  const k = forste.kall[0];
  assert.ok(!JSON.stringify(k.args).includes(NOKKEL), "nøkkelen er ikke i argumentene (synlig i ps)");
  assert.ok(k.args.includes('mcp_servers.leiv.env_vars=["LEIV_TOKEN"]'));
  assert.equal(k.token, NOKKEL);
  // Codex stopper ellers godkjenn og skrivende koblingsverktøy, og skallkommandoene skal ikke se LEIV_*.
  assert.ok(k.args.includes('mcp_servers.leiv.default_tools_approval_mode="approve"'));
  assert.ok(k.args.includes('shell_environment_policy.filters.LEIV_*="exclude"'));
  assert.equal(k.leivHjem, null, "LEIV_HJEM er fjernet fra miljøet til codex-prosessen (MCP-serveren får den i env)");
  assert.ok(k.args.some((a: string) => a.startsWith("mcp_servers.leiv.env={") && a.includes("LEIV_HJEM=")));
  assert.ok(!k.args.includes("check_for_update_on_startup=false"), "bare for Leivs egen kopi");
  assert.match(k.inn, /^<leiv-instrukser>/);
  assert.equal(okt.eksterne.cx, "tråd-1");

  const andre = await tur(okt, "Mer");
  assert.equal(andre.kall[0].inn, "Mer");
  const prosjekt = opprettProsjekt({ navn: "Nynorsk", mappe: arbeid, instruks: "Svar alltid på nynorsk." });
  okt.prosjektId = prosjekt.id;
  const tredje = await tur(okt, "Andre");
  assert.ok(tredje.kall[0].args.includes("resume"));
  assert.match(tredje.kall[0].inn, /Instruksene fra Leiv er endret[\s\S]*Svar alltid på nynorsk\./);

  const glemt = await tur(okt, "UKJENT");
  assert.equal(glemt.feil, undefined, String(glemt.feil));
  assert.equal(glemt.kall.length, 2);
  assert.match(glemt.kall[1].inn, /^<leiv-instrukser>/, "en ny økt får hele instruksen");

  const feil = await tur(okt, "FEIL");
  assert.match(String(feil.feil), /Codex stoppet med en feil: You've hit your usage limit/);
  assert.match(JSON.stringify(okt.meldinger.at(-1)!.blokker), /Halvveis\./);
});

test("Claude Code: «Not logged in · Please run /login» blir en norsk Turfeil og lagres i økten, ikke som svar", { skip: UTEN_SH }, async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
  const r = await tur(okt, "UTLOGGET");
  assert.equal((r.feil as any)?.name, "Turfeil");
  assert.equal((r.feil as any).kode, "ikke-innlogget");
  assert.equal((r.feil as any).hvem.agent, "claude-code");
  assert.ok(!r.hendelser.some((h) => h.type === "tekst" && /Not logged in/.test(h.tekst)), "teksten vises ikke som svar");
  assert.ok(!JSON.stringify(okt.meldinger).includes("Not logged in"), "teksten står ikke i blokker");
  assert.equal(okt.meldinger.at(-1)!.rolle, "bruker");
  const lagret = hentOkt(okt.id)!;
  assert.equal(lagret.feil?.kode, "ikke-innlogget");
  assert.equal(lagret.feil?.agent, "claude-code");
  assert.equal(lagret.feil?.melding, "Claude Code er ikke logget inn.");
});

/** En ekte claude eller codex i de kjente mappene: da hopper testen av «ikke installert» over, så den aldri starter den. */
const ekteAgent = ["/usr/local/bin", "/opt/homebrew/bin"].some((m) => ["claude", "codex"].some((n) => fs.existsSync(path.join(m, n))));

test("status sjekkes før turen: ikke innlogget eller ikke installert stopper med en gang, uten å starte agenten", { skip: UTEN_SH || ekteAgent }, async () => {
  fs.writeFileSync(statusfil, "ute");
  tomStatusbuffer();
  try {
    for (const [modellId, melding] of [
      ["cc", "Claude Code er ikke logget inn."],
      ["cx", "Codex er ikke logget inn med ChatGPT."],
    ] as const) {
      const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId });
      const start = Date.now();
      const r = await tur(okt, "Hei");
      assert.equal((r.feil as any)?.kode, "ikke-innlogget", modellId);
      assert.equal((r.feil as any).message, melding);
      assert.equal(r.kall.length, 0, "agenten ble ikke startet for turen");
      assert.ok(Date.now() - start < 5_000);
    }
  } finally {
    fs.rmSync(statusfil, { force: true });
    tomStatusbuffer();
  }
  fs.renameSync(path.join(bin, "claude"), path.join(bin, "claude.borte"));
  tomStatusbuffer();
  try {
    const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "cc" });
    const r = await tur(okt, "Hei");
    assert.equal((r.feil as any)?.kode, "ma-installeres");
    assert.equal((r.feil as any).message, "Claude Code er ikke installert.");
    assert.ok(!/ENOENT|npm install/.test(String((r.feil as Error).message)));
  } finally {
    fs.renameSync(path.join(bin, "claude.borte"), path.join(bin, "claude"));
    tomStatusbuffer();
  }
});

test("MCP-miljøet trenger ikke Electron som Node i skrivebordsappen", () => {
  const valg = { miljo: { LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: NOKKEL }, oktId: "o", arbeidsmappe: arbeid, avslatteGrupper: [] };
  assert.equal(leivMcpMiljo(valg).ELECTRON_RUN_AS_NODE, undefined);
  (process.versions as Record<string, string>).electron = "45.3.2";
  try {
    assert.equal(leivMcpMiljo(valg).ELECTRON_RUN_AS_NODE, undefined);
  } finally {
    delete (process.versions as Record<string, string | undefined>).electron;
  }
});
