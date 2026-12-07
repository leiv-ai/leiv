// Falsk «codex» for testene av agentmodulen (src/agenter/). Ingen nett og ingen ekte konto.
// Oppførselen styres av en JSON-fil i FALSK_TILSTAND, og hvert kall logges i FALSK_LOGG (én JSON-linje per kall).
//
// Tilstand (alle felt valgfrie):
//   versjon: "0.172.0"
//   status: "chatgpt" | "apikey" | "token" | "none" | "henger"     plan: "plus"     epost: "kari@example.com"
//   appserver: "dod" (avslutter med en gang, så reserven `codex login` brukes)
//   login: { utfall: "ok" | "feil" | "avbrutt-av-annen" | "vent", authUrl, ventMs }
import fs from "node:fs";
import readline from "node:readline";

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
if (process.env.FALSK_ROYKKONTROLL && t.royksporsmal && ["app-server", "login", "exec"].includes(args[0])) {
  const innstillinger = args.filter((_, i) => args[i - 1] === "-c");
  const av = verdi => {
    const nokkel = verdi.slice(0, verdi.indexOf("=") + 1);
    return innstillinger.includes(verdi) && innstillinger.filter(v => v.startsWith(nokkel)).every(v => v === verdi);
  };
  const utenStyring = ["features.computer_use=false", "features.plugins=false", "notify=[]"].every(av);
  const utenBrukeroppsett = args.includes("--ignore-user-config") && args.includes("--ignore-rules");
  const valgtProfil = innstillinger.find(v => v.startsWith("default_permissions="))?.split('"')[1];
  const regler = valgtProfil && innstillinger.find(v => v.startsWith(`permissions.${valgtProfil}=`));
  const kunLesing = Boolean(regler?.includes('":workspace_roots"={"."="read"}') && regler.includes("network={enabled=false}") && !regler.includes('="write"'));
  const navn = args[0] === "login" && args[1] !== "status" ? "innlogging" : args[0];
  fs.appendFileSync(process.env.FALSK_ROYKKONTROLL, JSON.stringify({ navn, utenStyring, utenBrukeroppsett, kunLesing }) + "\n");
}
const logg = (ekstra = {}) => {
  if (!process.env.FALSK_LOGG) return;
  const miljo = {};
  for (const n of ["OPENAI_API_KEY", "CODEX_API_KEY", "ELECTRON_RUN_AS_NODE", "LEIV_TOKEN", "LEIV_HJEM", "HOME", "CODEX_HOME", "TMPDIR"]) {
    if (process.env[n] !== undefined) miljo[n] = process.env[n];
  }
  fs.appendFileSync(process.env.FALSK_LOGG, JSON.stringify({ agent: "codex", args, miljo, ...ekstra }) + "\n");
};
const vent = (ms) => new Promise((r) => setTimeout(r, ms));

if (args[0] === "--version" || args[0] === "-V") {
  logg();
  process.stdout.write(`codex-cli ${t.versjon ?? "0.172.0"}\n`);
  process.exit(0);
} else if (args[0] === "login" && args[1] === "status") {
  logg();
  const s = t.status ?? "chatgpt";
  if (s === "henger") setInterval(() => {}, 1000);
  else if (s === "chatgpt") {
    process.stderr.write("Logged in using ChatGPT\n");
    process.exit(0);
  } else if (s === "apikey") {
    process.stderr.write("API key configured - sk-falsk***00000\nAuthentication is checked when you send a request.\n");
    process.exit(0);
  } else if (s === "token") {
    process.stderr.write("Logged in using access token\n");
    process.exit(0);
  } else {
    process.stderr.write("Not logged in\n");
    process.exit(1);
  }
} else if (args[0] === "app-server") {
  logg();
  if (t.appserver === "dod") process.exit(1);
  const ut = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  const rl = readline.createInterface({ input: process.stdin });
  let aktivLogin = null;
  rl.on("line", async (linje) => {
    let m;
    try {
      m = JSON.parse(linje);
    } catch {
      return;
    }
    logg({ metode: m.method, params: m.params ?? null });
    if (process.env.FALSK_ROYKKONTROLL && t.royksporsmal && m.method === "account/login/start") {
      fs.appendFileSync(process.env.FALSK_ROYKKONTROLL, JSON.stringify({ navn: "innlogging" }) + "\n");
    }
    const svar = (result) => ut({ id: m.id, result });
    const n = les();
    if (m.method === "initialize") svar({ userAgent: `${m.params?.clientInfo?.name}/0.172.0`, codexHome: "/falsk" });
    else if (m.method === "initialized") return;
    else if (m.method === "account/read") {
      const s = n.status ?? "chatgpt";
      if (s === "chatgpt") svar({ account: { type: "chatgpt", email: n.epost ?? "kari@example.com", planType: n.plan ?? "plus" }, requiresOpenaiAuth: true });
      else if (s === "apikey") svar({ account: { type: "apiKey" }, requiresOpenaiAuth: true });
      else svar({ account: null, requiresOpenaiAuth: true });
    } else if (m.method === "account/login/start") {
      const l = n.login ?? {};
      aktivLogin = `login-${Date.now()}`;
      if (m.params?.type === "chatgptDeviceCode") {
        svar({ type: "chatgptDeviceCode", loginId: aktivLogin, verificationUrl: l.verificationUrl ?? "https://auth.openai.com/codex/device", userCode: "ABCD-12345" });
      } else {
        svar({ type: "chatgpt", loginId: aktivLogin, authUrl: l.authUrl ?? "https://auth.openai.com/oauth/authorize?client_id=falsk&state=abc&originator=leiv" });
      }
      const id = aktivLogin;
      await vent(l.ventMs ?? 300);
      if (aktivLogin !== id || l.utfall === "vent") return;
      if (l.utfall === "feil") ut({ method: "account/login/completed", params: { loginId: id, success: false, error: "Login was denied by the server" } });
      else if (l.utfall === "avbrutt-av-annen") ut({ method: "account/login/completed", params: { loginId: id, success: false, error: "Login cancelled" } });
      else {
        const ny = les();
        ny.status = "chatgpt";
        skriv(ny);
        ut({ method: "account/login/completed", params: { loginId: id, success: true, error: null } });
        ut({ method: "account/updated", params: { authMode: "chatgpt", planType: "plus" } });
      }
    } else if (m.method === "account/login/cancel") {
      const id = aktivLogin;
      aktivLogin = null;
      svar({ status: "canceled" });
      ut({ method: "account/login/completed", params: { loginId: id, success: false, error: "Login server error: Login was not completed" } });
    } else if (m.method === "account/logout") {
      n.status = "none";
      skriv(n);
      svar({});
      ut({ method: "account/updated", params: { authMode: null } });
    } else if (m.method === "model/list") {
      svar({ data: [{ id: "gpt-5.5", model: "gpt-5.5", displayName: "GPT-5.5", isDefault: true }, { id: "gpt-5.5-mini", model: "gpt-5.5-mini", displayName: "GPT-5.5 mini" }], nextCursor: null });
    } else if (m.id !== undefined) {
      ut({ id: m.id, error: { code: -32601, message: "ukjent metode" } });
    }
  });
  rl.on("close", () => process.exit(0));
} else if (args[0] === "exec" && t.turtillegg) {
  const ut = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  const noter = (m) => {
    if (t.turlogg) fs.appendFileSync(t.turlogg, JSON.stringify(m) + "\n");
  };
  const trad = "oppdiktet-turtillegg";
  const fortsetter = args.includes("resume");
  let oppdrag = "";
  for await (const bit of process.stdin) oppdrag += bit;
  if (fortsetter && args[args.indexOf("resume") + 1] !== trad) process.exit(2);
  const profil = args.filter((a) => a.startsWith("permissions.") || a.startsWith("default_permissions="));
  noter({ fortsetter, profil, ...(fortsetter ? { beskjed: oppdrag.trimEnd().split("\n").at(-1) } : {}) });
  process.on("SIGINT", () => { noter({ hendelse: "avbrutt" }); process.exit(130); });
  process.on("SIGTERM", () => { noter({ hendelse: "stoppet" }); process.exit(143); });
  ut({ type: "thread.started", thread_id: trad });
  if (fortsetter && t.fortsettelsesfeil) {
    ut({ type: "turn.failed", error: { message: t.fortsettelsesfeil } });
    process.exitCode = 1;
  } else {
    ut({ type: "turn.started" });
    if (fortsetter) {
      ut({ type: "item.completed", item: { type: "agent_message", id: "svar", text: "Jeg tok med beskjeden." } });
      if (t.ventEtterBeskjed) await new Promise(() => setInterval(() => {}, 1000));
      ut({ type: "turn.completed" });
    } else {
      ut({ type: "item.completed", item: { type: "agent_message", id: "delsvar", text: "Jeg har begynt." } });
      ut({ type: "item.started", item: { type: "todo_list", id: "plan", items: [{ text: "Skriv utkast", completed: false }] } });
      if (t.verktoyport) {
        const item = { type: "command_execution", id: "oppdiktet-steg", command: "Vis prøveteksten" };
        ut({ type: "item.started", item });
        while (!fs.existsSync(t.verktoyport)) await vent(20);
        ut({ type: "item.completed", item: { ...item, aggregated_output: "Prøvetekst", exit_code: 0 } });
      }
      if (t.fullforPort) {
        while (!fs.existsSync(t.fullforPort)) await vent(20);
        ut({ type: "item.completed", item: { type: "agent_message", id: "endelig", text: "Det første oppdraget er ferdig." } });
        ut({ type: "turn.completed" });
      } else setInterval(() => {}, 1000);
    }
  }
} else if (args[0] === "exec" && t.royksporsmal) {
  let oppdrag = "";
  for await (const bit of process.stdin) oppdrag += bit;
  if (!oppdrag.trimEnd().endsWith(t.royksporsmal)) process.exit(2);
  for (const melding of [
    { type: "thread.started", thread_id: "test-samtale" },
    { type: "item.completed", item: { type: "agent_message", text: t.royksvar } },
    { type: "turn.completed" },
  ]) process.stdout.write(JSON.stringify(melding) + "\n");
} else if (args[0] === "login") {
  logg();
  const l = t.login ?? {};
  process.on("SIGTERM", () => {
    logg({ hendelse: "sigterm" });
    process.exit(143);
  });
  if (args.includes("--device-auth")) {
    process.stdout.write("\u001b[1mWelcome to Codex\u001b[0m\n1. Open this link\n   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n2. Enter this one-time code\n   \u001b[94mWXYZ-98765\u001b[0m\n");
  } else {
    process.stderr.write("Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL to authenticate:\n\nhttps://auth.openai.com/oauth/authorize?response_type=code&client_id=falsk&originator=codex_cli_rs\n");
  }
  await vent(l.ventMs ?? 300);
  if (l.utfall === "vent") setInterval(() => {}, 1000);
  else if (l.utfall === "feil") {
    process.stderr.write("Error logging in: denied\n");
    process.exit(1);
  } else {
    const ny = les();
    ny.status = "chatgpt";
    skriv(ny);
    process.stderr.write("Successfully logged in\n");
    process.exit(0);
  }
} else if (args[0] === "logout") {
  logg();
  const ny = les();
  ny.status = "none";
  skriv(ny);
  process.stderr.write("Successfully logged out\n");
  process.exit(0);
} else {
  logg();
  process.stderr.write("falsk codex: ukjent kommando\n");
  process.exit(2);
}
