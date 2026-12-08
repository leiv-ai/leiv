/**
 * Innlogging og utlogging i leverandørens egen flyt.
 *
 * - Claude Code: `claude auth login --claudeai` som skjult barneprosess uten TTY. stdin brukes aldri.
 *   Claude Code åpner nettleseren og venter på sin egen lokale lytter. Leiv setter `BROWSER` til et lite skript
 *   som bare skriver adressen til en fil, og åpner adressen selv (én gang). Da får knappen «Åpne innloggingssiden» den
 *   adressen som går til Claude Codes lytter, ikke reserveflyten der nettleseren viser en kode.
 * - Codex: `codex app-server` → `account/login/start` → Leiv åpner `authUrl` én gang → `account/login/completed`.
 *   Reserve: `codex login` og `codex login --device-auth`.
 * - Adresser godtas bare med https og leverandørens egne domener.
 */
import { apneSystemadresse } from "../../kjoretid/systemadresse.mjs";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sikreMappe, stier } from "../stier.js";
import type { AgentId, Agentfeilkode, Enhetskode, Innloggingsside, Installasjonskilde } from "./typer.js";
import { TIDSGRENSER, drep, kjorProgram, startProgram, utenAnsi, vaskTekst } from "./prosess.js";
import { claudeMiljo, codexMiljo, CLAUDE_NOKLER, type PortableGit } from "./miljo.js";
import { Appserver, codexMedGrunnoppsett } from "./appserver.js";
import { system32, systemkall, windowsprogram } from "../systemprogram.js";
import { ABONNEMENT_AV, abonnementTillatt } from "../bygginnstillinger.js";

/* ---------- Regel 11: hvilke innloggingssider som godtas ---------- */

const CLAUDE_DOMENER = ["claude.ai", "claude.com", "anthropic.com"];
const CODEX_VERTER = ["auth.openai.com", "chatgpt.com"];

/** Vertsnavnet når adressen er en godkjent innloggingsside for agenten, ellers null. */
export function godkjentInnloggingsside(url: string, agent: AgentId): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const vert = u.hostname.toLowerCase();
  const ok = agent === "claude-code" ? CLAUDE_DOMENER.some((d) => vert === d || vert.endsWith(`.${d}`)) : CODEX_VERTER.includes(vert);
  return ok ? vert : null;
}

/**
 * Den første godkjente https-adressen i en tekst fra agenten. ANSI-koder og OSC 8-lenker fjernes, og en adresse som
 * er brutt over flere linjer, settes sammen igjen.
 */
export function finnInnloggingsadresse(tekst: string, agent: AgentId): string | null {
  const linjer = utenAnsi(tekst).split(/\r?\n/);
  for (let i = 0; i < linjer.length; i++) {
    for (const m of linjer[i]!.matchAll(/https:\/\/[^\s"'<>]+/g)) {
      let url = m[0];
      // Brutt adresse: linjen slutter med adressen, og neste linje er en fortsettelse uten mellomrom.
      if (linjer[i]!.trimEnd().endsWith(url)) {
        for (let j = i + 1; j < linjer.length; j++) {
          const neste = linjer[j]!.trim();
          if (!neste || !/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(neste) || /^https?:/.test(neste)) break;
          url += neste;
        }
      }
      url = url.replace(/[).,;]+$/, "");
      if (godkjentInnloggingsside(url, agent)) return url;
    }
  }
  return null;
}

/* ---------- Systemnettleseren ---------- */

type Apner = (url: string) => void;

function systemApner(url: string): void {
  // I skrivebordsappen åpner hovedprosessen adressen.
  if (process.env.LEIV_SKRIVEBORD === "1" && typeof process.send === "function") {
    process.send({ type: "apne-ekstern", url });
    return;
  }
  void apneSystemadresse(url).catch(() => {});
}

let apner: Apner = systemApner;

/** Bare for testene: bytter ut åpneren. Uten argument settes den vanlige tilbake. */
export function settApner(ny?: Apner): void {
  apner = ny ?? systemApner;
}

/** Åpner en https-adresse i systemnettleseren. Alltid med execFile eller IPC, aldri gjennom et skall. */
export function apneISystemnettleser(url: string): boolean {
  try {
    if (new URL(url).protocol !== "https:") return false;
  } catch {
    return false;
  }
  apner(url);
  return true;
}

/* ---------- Felles ---------- */

export type Innloggingsutfall =
  | { type: "ferdig" }
  | { type: "feil"; kode: Agentfeilkode; melding: string }
  | { type: "avbrutt" };

export interface Innloggingsvalg {
  sti: string;
  kilde: Installasjonskilde;
  signal: AbortSignal;
  side: (s: Innloggingsside) => void;
  enhetskode?: (e: Enhetskode) => void;
}

const LEVERANDOR: Record<AgentId, string> = { "claude-code": "Anthropic", codex: "OpenAI" };

function avvist(agent: AgentId, detaljer: string, hemmelige: string[] = []): Innloggingsutfall {
  const vasket = vaskTekst(detaljer.replace(/^.*?(Couldn't log in:|Error logging in:)/is, "$1"), { hemmelige, maks: 300 });
  return { type: "feil", kode: "avvist", melding: `${LEVERANDOR[agent]} avviste innloggingen.${vasket ? ` ${vasket}` : ""}` };
}

/** Svaret når `abonnement` er av i denne utgaven. Ingen prosess startes. */
const ABONNEMENT_AV_UTFALL: Innloggingsutfall = { type: "feil", kode: "abonnement-av", melding: ABONNEMENT_AV };

const TIDSAVBRUDD: Innloggingsutfall = { type: "feil", kode: "tidsavbrudd", melding: "Innloggingen tok for lang tid. Prøv igjen." };
const AVBRUTT_AV_ANNEN: Innloggingsutfall = {
  type: "feil",
  kode: "avbrutt-av-annen",
  melding: "Innloggingen ble avbrutt, kanskje fordi en annen Codex-innlogging startet. Prøv igjen.",
};

const hemmeligeIMiljo = () => CLAUDE_NOKLER.map((n) => process.env[n] ?? "").filter(Boolean);

/** Kjører en innloggingsprosess til den avslutter, avbrytes eller går ut på tid. */
function folgProsess(
  p: ChildProcess,
  signal: AbortSignal,
  vedTekst: (tekst: string) => void,
): Promise<{ kode: number | null; stdout: string; stderr: string; avbrutt: boolean; tidsavbrudd: boolean; startfeil?: Error }> {
  return new Promise((ferdig) => {
    let stdout = "";
    let stderr = "";
    let avbrutt = false;
    let tidsavbrudd = false;
    let startfeil: Error | undefined;
    const tidsur = setTimeout(() => {
      tidsavbrudd = true;
      drep(p);
    }, TIDSGRENSER.innlogging);
    const avbryt = () => {
      avbrutt = true;
      drep(p);
    };
    if (signal.aborted) avbryt();
    else signal.addEventListener("abort", avbryt, { once: true });
    p.stdout?.on("data", (d: Buffer) => {
      if (stdout.length < 200_000) stdout += d.toString("utf8");
      vedTekst(`${stdout}\n${stderr}`);
    });
    p.stderr?.on("data", (d: Buffer) => {
      if (stderr.length < 200_000) stderr += d.toString("utf8");
      vedTekst(`${stdout}\n${stderr}`);
    });
    p.on("error", (e) => {
      startfeil = e;
    });
    p.on("close", (kode) => {
      clearTimeout(tidsur);
      signal.removeEventListener("abort", avbryt);
      ferdig({ kode, stdout, stderr, avbrutt, tidsavbrudd, startfeil });
    });
  });
}

/* ---------- Claude Code ---------- */

const enkeltSitat = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Lager skriptet `BROWSER` peker på: det skriver bare adressen til en fil (Mac og Linux). */
function lagNettleserskript(): { mappe: string; skript: string; adressefil: string } | null {
  if (process.platform === "win32") return null;
  const mappe = fs.mkdtempSync(path.join(sikreMappe(stier.tmp), "innlogging-"));
  fs.chmodSync(mappe, 0o700);
  const adressefil = path.join(mappe, "adresse");
  const skript = path.join(mappe, "nettleser");
  fs.writeFileSync(skript, `#!/bin/sh\nprintf '%s\\n' "$1" >> ${enkeltSitat(adressefil)}\nexit 0\n`, { mode: 0o700 });
  return { mappe, skript, adressefil };
}

export async function loggInnClaude(valg: Innloggingsvalg & { brukMiljonokkel: boolean; git?: PortableGit | null }): Promise<Innloggingsutfall> {
  if (!abonnementTillatt()) return ABONNEMENT_AV_UTFALL;
  const nettleser = lagNettleserskript();
  const env = claudeMiljo({ kilde: valg.kilde, brukMiljonokkel: valg.brukMiljonokkel, git: valg.git });
  if (nettleser) env.BROWSER = nettleser.skript;
  let fanget: string | null = null;
  let utskrevet: string | null = null;
  let reservetid: NodeJS.Timeout | undefined;
  const sjekkFanget = () => {
    if (fanget || !nettleser) return;
    let innhold = "";
    try {
      innhold = fs.readFileSync(nettleser.adressefil, "utf8");
    } catch {
      return;
    }
    for (const linje of innhold.split("\n")) {
      const url = linje.trim();
      const vert = url && godkjentInnloggingsside(url, "claude-code");
      if (!vert) continue;
      fanget = url;
      clearTimeout(reservetid);
      const apnet = apneISystemnettleser(url);
      valg.side({ url, vert, apnet });
      return;
    }
  };
  const poll = setInterval(sjekkFanget, 200);
  try {
    const p = startProgram(valg.sti, ["auth", "login", "--claudeai"], { env, stdio: ["ignore", "pipe", "pipe"] });
    const r = await folgProsess(p, valg.signal, (tekst) => {
      if (utskrevet || fanget) return;
      const url = finnInnloggingsadresse(tekst, "claude-code");
      if (!url) return;
      utskrevet = url;
      // Adressen Claude Code skriver ut, kan være reserveflyten der nettleseren viser en kode. Den brukes bare når
      // Leiv ikke fanger adressen Claude Code selv åpner. `apnet: false`: Leiv har ikke åpnet den.
      reservetid = setTimeout(() => {
        sjekkFanget();
        if (!fanget) valg.side({ url, vert: godkjentInnloggingsside(url, "claude-code")!, apnet: false });
      }, nettleser ? 2_000 : 0);
    });
    clearTimeout(reservetid);
    if (r.avbrutt) return { type: "avbrutt" };
    if (r.tidsavbrudd) return TIDSAVBRUDD;
    if (r.startfeil) return { type: "feil", kode: "ukjent", melding: `Noe gikk galt: Claude Code kunne ikke startes (${r.startfeil.message}).` };
    if (r.kode === 0) return { type: "ferdig" };
    return avvist("claude-code", r.stderr || r.stdout, hemmeligeIMiljo());
  } finally {
    clearInterval(poll);
    clearTimeout(reservetid);
    if (nettleser) fs.rmSync(nettleser.mappe, { recursive: true, force: true });
  }
}

export async function loggUtClaude(sti: string, kilde: Installasjonskilde, valg: { brukMiljonokkel: boolean; git?: PortableGit | null }): Promise<void> {
  const r = await kjorProgram(sti, ["auth", "logout"], {
    env: claudeMiljo({ kilde, brukMiljonokkel: valg.brukMiljonokkel, git: valg.git }),
    tidsgrenseMs: TIDSGRENSER.utlogging,
  });
  if (r.kode !== 0) throw new Error(`Claude Code kunne ikke logge ut: ${vaskTekst(r.stderr || r.stdout || (r.tidsavbrudd ? "tidsavbrudd" : "ukjent feil"), { hemmelige: hemmeligeIMiljo() })}`);
}

/**
 * Kommandoen som åpner et terminalvindu på Windows med `"<claude>" auth login`: cmd.exe og `start` med full sti til
 * cmd.exe, fra System32. For det ytre cmd.exe står stien utenfor anførselstegn (`""<sti>" auth login"`), så & | < > ^ ( )
 * får ^ foran. % (miljøvariabler) og anførselstegn kan ikke brukes.
 */
export function windowsTerminalkommando(sti: string, env: NodeJS.ProcessEnv = process.env): { fil: string; argumenter: string[]; cwd: string } {
  if (/["%\n\r]/.test(sti)) throw new Error("Stien til Claude Code kan ikke brukes i et terminalvindu.");
  const cmd = windowsprogram("cmd.exe", env);
  const sitert = sti.replace(/[&|<>^()]/g, "^$&");
  return { fil: cmd, argumenter: ["/d", "/s", "/c", `"start "Claude Code" "${cmd}" /k ""${sitert}" auth login""`], cwd: system32(env) };
}

/**
 * Reserve: åpner et terminalvindu i operativsystemet som kjører `"<claude>" auth login`. Da limer
 * brukeren en eventuell kode inn i Claude Code selv, ikke i Leiv.
 */
export async function apneTerminalForClaude(sti: string, kilde: Installasjonskilde, valg: { brukMiljonokkel: boolean; git?: PortableGit | null }): Promise<void> {
  if (!abonnementTillatt()) throw Object.assign(new Error(ABONNEMENT_AV), { status: 403 });
  const env = claudeMiljo({ kilde, brukMiljonokkel: valg.brukMiljonokkel, git: valg.git });
  if (/["\n\r]/.test(sti)) throw new Error("Stien til Claude Code kan ikke brukes i et terminalvindu.");
  const kjor = (fil: string, argumenter: string[], ekstra: { windowsVerbatimArguments?: boolean; cwd?: string } = {}) =>
    new Promise<void>((ok, feil) => {
      const p = startProgram(fil, argumenter, { env, stdio: "ignore", detached: true, ...ekstra });
      p.on("error", feil);
      p.on("spawn", () => {
        p.unref();
        ok();
      });
    });
  if (process.platform === "darwin") {
    const skall = `${enkeltSitat(sti)} auth login`;
    const as = skall.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return kjor("/usr/bin/osascript", ["-e", `tell application "Terminal" to do script "${as}"`, "-e", 'tell application "Terminal" to activate']);
  }
  if (process.platform === "win32") {
    const k = windowsTerminalkommando(sti);
    return kjor(k.fil, k.argumenter, { windowsVerbatimArguments: true, cwd: k.cwd });
  }
  for (const [fil, ...argumenter] of [
    ["x-terminal-emulator", "-e", sti, "auth", "login"],
    ["gnome-terminal", "--", sti, "auth", "login"],
    ["konsole", "-e", sti, "auth", "login"],
    ["xterm", "-e", sti, "auth", "login"],
  ] as string[][]) {
    try {
      await kjor(fil!, argumenter);
      return;
    } catch {}
  }
  throw new Error("Fant ikke noe terminalprogram på maskinen.");
}

/* ---------- Codex ---------- */

/** Innlogging gjennom app-serveren. Kaster `Appserverfeil` når app-serveren ikke starter (da brukes reserven). */
async function loggInnCodexAppserver(a: Appserver, valg: Innloggingsvalg & { metode: "nettleser" | "enhetskode" }): Promise<Innloggingsutfall> {
  let loginId: string | undefined;
  let viAvbrot = false;
  const fullfort = new Promise<{ success: boolean; error?: string }>((ok) => {
    a.vedVarsel((metode, params) => {
      if (metode !== "account/login/completed") return;
      if (loginId && typeof params.loginId === "string" && params.loginId !== loginId) return;
      ok({ success: params.success === true, error: typeof params.error === "string" ? params.error : undefined });
    });
  });
  const avbrytInnlogging = async () => {
    viAvbrot = true;
    if (loginId) await a.kall("account/login/cancel", { loginId }).catch(() => {});
  };

  if (valg.metode === "enhetskode") {
    const svar = await a.kall<{ loginId?: string; verificationUrl?: string; userCode?: string }>("account/login/start", { type: "chatgptDeviceCode" }, TIDSGRENSER.appserverStart);
    loginId = svar.loginId;
    const url = String(svar.verificationUrl ?? "");
    if (!godkjentInnloggingsside(url, "codex") || !svar.userCode) {
      await avbrytInnlogging();
      return { type: "feil", kode: "ukjent", melding: "Noe gikk galt: Codex ga en innloggingsadresse Leiv ikke godtar." };
    }
    valg.enhetskode?.({ url, kode: String(svar.userCode), utloper: new Date(Date.now() + 15 * 60_000).toISOString() });
  } else {
    const svar = await a.kall<{ loginId?: string; authUrl?: string }>("account/login/start", { type: "chatgpt" }, TIDSGRENSER.appserverStart);
    loginId = svar.loginId;
    const url = String(svar.authUrl ?? "");
    const vert = godkjentInnloggingsside(url, "codex");
    if (!vert) {
      await avbrytInnlogging();
      return { type: "feil", kode: "ukjent", melding: "Noe gikk galt: Codex ga en innloggingsadresse Leiv ikke godtar." };
    }
    // App-serveren åpner ikke nettleseren selv. Leiv gjør det én gang.
    const apnet = apneISystemnettleser(url);
    valg.side({ url, vert, apnet });
  }

  let tidsur: NodeJS.Timeout | undefined;
  const utfall = await Promise.race([
    fullfort.then((f) => ({ type: "svar" as const, ...f })),
    new Promise<{ type: "tid" }>((ok) => (tidsur = setTimeout(() => ok({ type: "tid" }), TIDSGRENSER.innlogging))),
    new Promise<{ type: "avbrutt" }>((ok) => {
      if (valg.signal.aborted) ok({ type: "avbrutt" });
      else valg.signal.addEventListener("abort", () => ok({ type: "avbrutt" }), { once: true });
    }),
    a.stoppet.then(() => ({ type: "stoppet" as const })),
  ]);
  clearTimeout(tidsur);
  if (utfall.type === "avbrutt") {
    await avbrytInnlogging();
    return { type: "avbrutt" };
  }
  if (utfall.type === "tid") {
    await avbrytInnlogging();
    return TIDSAVBRUDD;
  }
  if (utfall.type === "stoppet") return AVBRUTT_AV_ANNEN;
  if (utfall.success) return { type: "ferdig" };
  if (viAvbrot) return { type: "avbrutt" };
  if (/cancel|not completed|avbrutt/i.test(utfall.error ?? "")) return AVBRUTT_AV_ANNEN;
  return avvist("codex", utfall.error ?? "");
}

/** Reserven: `codex login` (adressen på stderr, fast port 1455) og `codex login --device-auth`. */
async function loggInnCodexReserve(valg: Innloggingsvalg & { metode: "nettleser" | "enhetskode" }): Promise<Innloggingsutfall> {
  const argumenter = valg.metode === "enhetskode" ? ["login", "--device-auth"] : ["login"];
  const p = startProgram(valg.sti, codexMedGrunnoppsett(...argumenter), { env: codexMiljo({ kilde: valg.kilde }), stdio: ["ignore", "pipe", "pipe"] });
  let sendt = false;
  const r = await folgProsess(p, valg.signal, (tekst) => {
    if (sendt) return;
    if (valg.metode === "enhetskode") {
      const ren = utenAnsi(tekst);
      const url = finnInnloggingsadresse(ren, "codex");
      const kode = /\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/.exec(ren)?.[1];
      if (url && kode) {
        sendt = true;
        valg.enhetskode?.({ url, kode, utloper: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      return;
    }
    const url = finnInnloggingsadresse(tekst, "codex");
    if (url) {
      sendt = true;
      // `codex login` åpner nettleseren selv.
      valg.side({ url, vert: godkjentInnloggingsside(url, "codex")!, apnet: false });
    }
  });
  if (r.avbrutt) return { type: "avbrutt" };
  if (r.tidsavbrudd) return TIDSAVBRUDD;
  if (r.startfeil) return { type: "feil", kode: "ukjent", melding: `Noe gikk galt: Codex kunne ikke startes (${r.startfeil.message}).` };
  if (r.kode === 0) return { type: "ferdig" };
  if (/Login cancelled/i.test(`${r.stderr}\n${r.stdout}`)) return AVBRUTT_AV_ANNEN;
  return avvist("codex", r.stderr || r.stdout);
}

export async function loggInnCodex(valg: Innloggingsvalg & { metode: "nettleser" | "enhetskode" }): Promise<Innloggingsutfall> {
  if (!abonnementTillatt()) return ABONNEMENT_AV_UTFALL;
  let a: Appserver;
  try {
    a = await Appserver.start(valg.sti, codexMiljo({ kilde: valg.kilde }), { tidsgrenseMs: TIDSGRENSER.appserverStart });
  } catch {
    if (valg.signal.aborted) return { type: "avbrutt" };
    return loggInnCodexReserve(valg);
  }
  try {
    return await loggInnCodexAppserver(a, valg);
  } catch (e) {
    if (valg.signal.aborted) return { type: "avbrutt" };
    return { type: "feil", kode: "ukjent", melding: `Noe gikk galt: ${vaskTekst(e instanceof Error ? e.message : String(e), { maks: 200 })}` };
  } finally {
    a.lukk();
    await Promise.race([a.stoppet, new Promise((r) => setTimeout(r, 3_000))]);
  }
}

export async function loggUtCodex(sti: string, kilde: Installasjonskilde): Promise<void> {
  try {
    const a = await Appserver.start(sti, codexMiljo({ kilde }), { tidsgrenseMs: TIDSGRENSER.appserverStart });
    try {
      await a.kall("account/logout", undefined, TIDSGRENSER.utlogging);
      return;
    } finally {
      a.lukk();
    }
  } catch {}
  const r = await kjorProgram(sti, codexMedGrunnoppsett("logout"), { env: codexMiljo({ kilde }), tidsgrenseMs: TIDSGRENSER.utlogging });
  if (r.kode !== 0) throw new Error(`Codex kunne ikke logge ut: ${vaskTekst(r.stderr || r.stdout || "ukjent feil")}`);
}
