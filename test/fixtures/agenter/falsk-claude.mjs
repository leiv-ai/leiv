// Falsk «claude» for testene av agentmodulen (src/agenter/). Ingen nett og ingen ekte konto.
// Oppførselen styres av en JSON-fil i FALSK_TILSTAND, og hvert kall logges i FALSK_LOGG (én JSON-linje per kall).
//
// Tilstand (alle felt valgfrie):
//   versjon: "2.1.400"          versjonKode: 1 (svarer ikke)       versjonHenger: true
//   status: { …JSON fra auth status } | "ugyldig" | "henger"       statusKode: tall (overstyrer exit)
//   login: { utskrevet, nettleser, utfall: "ok" | "feil" | "vent", ventMs }
//   tur: { fil, innhold }         «claude -p»: lagrer filen med Write, gjennom Leivs godkjenning (mcp__leiv__godkjenn)
//   tur: { sporsmal }             «claude -p»: spør brukeren med AskUserQuestion i stedet (også når verktøyet er sperret,
//                                 som en eldre Claude Code), gjennom Leivs godkjenning
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const tilstandsfil = process.env.FALSK_TILSTAND;
const les = () => {
  try {
    return JSON.parse(fs.readFileSync(tilstandsfil, "utf8"));
  } catch {
    return {};
  }
};
const skriv = (t) => fs.writeFileSync(tilstandsfil, JSON.stringify(t));
const t = les();
const logg = (ekstra = {}) => {
  if (!process.env.FALSK_LOGG) return;
  const miljo = {};
  for (const n of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "DISABLE_AUTOUPDATER", "ELECTRON_RUN_AS_NODE", "BROWSER", "HOME", "CLAUDE_CONFIG_DIR", "LEIV_TOKEN", "MCP_TOOL_TIMEOUT", "CLAUDE_AUTO_BACKGROUND_TASKS", "CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS"]) {
    if (process.env[n] !== undefined) miljo[n] = process.env[n];
  }
  fs.appendFileSync(process.env.FALSK_LOGG, JSON.stringify({ agent: "claude", args, miljo, ...ekstra }) + "\n");
};
const vent = (ms) => new Promise((r) => setTimeout(r, ms));
const henger = () => setInterval(() => {}, 1000);

if (args[0] === "--version" || args[0] === "-v") {
  logg();
  if (t.versjonHenger) henger();
  else if (t.versjonKode) process.exit(t.versjonKode);
  else {
    process.stdout.write(`${t.versjon ?? "2.1.400"} (Claude Code)\n`);
    process.exit(0);
  }
} else if (args[0] === "auth" && args[1] === "status") {
  logg();
  const s = t.status ?? { loggedIn: true, authMethod: "claude.ai", subscriptionType: "max", email: "kari@example.com" };
  if (s === "henger") henger();
  else if (s === "ugyldig") {
    process.stdout.write("dette er ikke JSON\n");
    process.exit(t.statusKode ?? 0);
  } else {
    process.stdout.write(JSON.stringify(s, null, 2) + "\n");
    process.exit(t.statusKode ?? (s.authMethod === "none" || s.loggedIn === false ? 1 : 0));
  }
} else if (args[0] === "auth" && args[1] === "login") {
  // Leiv skal aldri skrive til stdin: med stdio «ignore» er stdin /dev/null og slutter med en gang.
  let stdin = "";
  let stdinSlutt = false;
  process.stdin.on("data", (d) => (stdin += d));
  process.stdin.on("end", () => (stdinSlutt = true));
  process.stdin.on("error", () => (stdinSlutt = true));
  const l = t.login ?? {};
  const utskrevet = l.utskrevet ?? "https://claude.ai/oauth/authorize?code=true&client_id=falsk&state=hemmelig-state-123";
  const nettleser = l.nettleser ?? "https://claude.com/cai/oauth/authorize?client_id=falsk&redirect_uri=http%3A%2F%2Flocalhost%3A54545%2Fcallback";
  process.stdout.write("Opening browser to sign in…\n");
  if (process.env.BROWSER && l.nettleser !== false) spawnSync(process.env.BROWSER, [nettleser], { stdio: "ignore" });
  process.stdout.write(`If the browser didn't open, visit:\n${utskrevet}\nPaste code here if prompted > `);
  let avsluttet = false;
  process.on("SIGTERM", () => {
    logg({ hendelse: "sigterm" });
    avsluttet = true;
    process.exit(143);
  });
  await vent(l.ventMs ?? 400);
  logg({ stdin, stdinSlutt, tty: Boolean(process.stdin.isTTY) });
  if (l.utfall === "vent") {
    while (!avsluttet) await vent(100);
  } else if (l.utfall === "feil") {
    process.stderr.write("Couldn't log in: Request failed with status code 403 (access_token=sk-ant-hemmelig1234567890abcdef)\n");
    process.exit(1);
  } else {
    const ny = les();
    ny.status = { loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro", email: "kari@example.com" };
    skriv(ny);
    process.stdout.write("\nLogin successful.\n");
    process.exit(0);
  }
} else if (args[0] === "auth" && args[1] === "logout") {
  logg();
  const ny = les();
  ny.status = { loggedIn: false, authMethod: "none" };
  skriv(ny);
  process.stdout.write("Successfully logged out from your Anthropic account.\n");
  process.exit(0);
} else if (args[0] === "-p") {
  // En tur, som «claude -p --output-format stream-json»: oppdraget kommer på stdin. Filen lagres med Write. Uten
  // bypassPermissions spør den falske agenten Leivs MCP-server først (--permission-prompt-tool mcp__leiv__godkjenn).
  let oppdrag = "";
  for await (const d of process.stdin) oppdrag += d;
  const verdi = (flagg) => {
    const i = args.indexOf(flagg);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const konfig = JSON.parse(fs.readFileSync(verdi("--mcp-config"), "utf8"));
  const leiv = konfig.mcpServers?.leiv ?? {};
  logg({ hendelse: "tur", oppdrag, leiv: { timeout: leiv.timeout, LEIV_URL: leiv.env?.LEIV_URL, harToken: Boolean(leiv.env?.LEIV_TOKEN) } });
  const ut = (h) => process.stdout.write(JSON.stringify(h) + "\n");
  ut({ type: "system", subtype: "init", session_id: "falsk-okt", model: "falsk-claude", apiKeySource: "none" });
  const tur = t.tur ?? {};
  if (tur.sporsmal) {
    const sperret = (verdi("--disallowedTools") ?? "").split(" ").includes("AskUserQuestion");
    logg({ hendelse: "sporsmal", sperret });
    const input = { questions: [{ question: tur.sporsmal, header: "Valg", multiSelect: false, options: [{ label: "A", description: "Det første" }, { label: "B", description: "Det andre" }] }] };
    ut({ type: "assistant", message: { content: [{ type: "tool_use", id: "s1", name: "AskUserQuestion", input }] } });
    let svar = { behavior: "deny", message: "Spørsmålet ble ikke vist." };
    if (!args.includes("bypassPermissions") && verdi("--permission-prompt-tool") === "mcp__leiv__godkjenn") svar = await kallMcp(leiv, "godkjenn", { tool_name: "AskUserQuestion", input });
    const godkjent = svar.behavior === "allow";
    ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "s1", content: godkjent ? "Brukeren svarte ikke." : svar.message ?? "", is_error: !godkjent }] } });
    ut({ type: "assistant", message: { content: [{ type: "text", text: godkjent ? "Spørsmålet ble godkjent." : `${tur.sporsmal}\n- A: Det første\n- B: Det andre` }] } });
    ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "falsk-okt" });
    process.exit(0);
  }
  // Leivs påminnelse om språkvask (se src/agent/vaskekontroll.ts): med `vaskVedPaminnelse` kaller agenten sprakvask og
  // svarer uten å skrive filen på nytt. Uten flagget skriver den filen på nytt, som en agent som overser påminnelsen.
  if (tur.vaskVedPaminnelse && oppdrag.includes("<leiv-merknad>")) {
    ut({ type: "assistant", message: { content: [{ type: "tool_use", id: "b1", name: "mcp__leiv__sprakvask", input: { tekst: tur.innhold ?? "" } }] } });
    ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "b1", content: "Vasket med NB Borealis.", is_error: false }] } });
    ut({ type: "assistant", message: { content: [{ type: "text", text: "Teksten er vasket." }] } });
    ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "falsk-okt" });
    process.exit(0);
  }
  const input = { file_path: path.resolve(process.cwd(), tur.fil ?? "notat.txt"), content: tur.innhold ?? "Hei\n" };
  ut({ type: "assistant", message: { content: [{ type: "tool_use", id: "v1", name: "Write", input }] } });
  let tillatt = args.includes("bypassPermissions");
  let melding = "";
  if (!tillatt && verdi("--permission-prompt-tool") === "mcp__leiv__godkjenn") {
    const svar = await kallMcp(leiv, "godkjenn", { tool_name: "Write", input });
    tillatt = svar.behavior === "allow";
    melding = svar.message ?? "";
  }
  if (tillatt) fs.writeFileSync(input.file_path, input.content);
  const resultat = tillatt ? `File created successfully at: ${input.file_path}` : melding;
  ut({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "v1", content: resultat, is_error: !tillatt }] } });
  ut({ type: "assistant", message: { content: [{ type: "text", text: tillatt ? "Filen er lagret." : "Jeg fikk ikke lov til å lagre filen." }] } });
  ut({ type: "result", subtype: "success", is_error: false, result: "", session_id: "falsk-okt" });
  process.exit(0);
} else {
  logg();
  process.stderr.write("falsk claude: ukjent kommando\n");
  process.exit(2);
}

/** Kaller ett verktøy i en MCP-server over stdio (JSON-RPC, én melding per linje), slik Claude Code gjør det. */
async function kallMcp(server, navn, argumenter) {
  const env = { ...process.env };
  for (const [navn, verdi] of Object.entries(server.env ?? {})) {
    env[navn] = verdi.startsWith("${") ? process.env[verdi.slice(2, -1)] : verdi;
  }
  const testlager = path.resolve(import.meta.dirname, "../../fikstur/nokkelring.cjs");
  const p = spawn(server.command, ["--require", testlager, ...(server.args ?? [])], { env, stdio: ["pipe", "pipe", "inherit"] });
  const send = (m) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  const svar = new Promise((resolve) => {
    let buffer = "";
    p.stdout.on("data", (d) => {
      buffer += d;
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const linje = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!linje) continue;
        const m = JSON.parse(linje);
        if (m.id === 2) resolve(JSON.parse(m.result.content[0].text));
      }
    });
  });
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "falsk-claude", version: "1" } } });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/call", params: { name: navn, arguments: argumenter } });
  const r = await svar;
  p.stdin.end();
  p.kill();
  return r;
}
