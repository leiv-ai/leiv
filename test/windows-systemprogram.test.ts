/**
 * Windows: programmer Leiv starter selv, skal aldri hentes fra arbeidsmappen til prosessen (ofte hjemmemappen, der agenten
 * kan skrive). De startes med full sti i Windows-mappen og fra System32. «Åpne terminal» for Claude Code tåler & og andre
 * spesialtegn i stien. Testene kjører på alle systemer: kommandoene bygges med plattformen «win32».
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import childProcess, { type ChildProcess } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { systemmiljo } from "../kjoretid/node.mjs";

const { systemrot, system32, windowsprogram, systemkall, programIPath } = await import("../src/systemprogram.ts");
const { kommandoFor, drep } = await import("../src/agenter/prosess.ts");
const { windowsTerminalkommando } = await import("../src/agenter/innlogging.ts");
const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");

test("Stopp ber Windows avslutte hele treet også når den første prosessen har avsluttet", t => {
  const plattform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const kjort: unknown[][] = [];
  const start = t.mock.method(childProcess, "execFile", (...args: unknown[]) => { kjort.push(args.slice(0, 3)); });
  try {
    syncBuiltinESMExports();
    Object.defineProperty(process, "platform", { ...plattform, value: "win32" });
    const barn = { pid: 31415, exitCode: 0, signalCode: null, kill: () => assert.fail("Prosessen har avsluttet.") } as unknown as ChildProcess;
    drep(barn);
    assert.deepEqual(kjort, [[windowsprogram("taskkill"), ["/pid", "31415", "/T", "/F"], { windowsHide: true, cwd: system32(), env: systemmiljo(process.env) }]]);
  } finally {
    Object.defineProperty(process, "platform", plattform);
    start.mock.restore();
    syncBuiltinESMExports();
  }
});

test("fulle stier i Windows-mappen, også når SystemRoot mangler eller er en relativ sti", () => {
  assert.equal(windowsprogram("taskkill", {}), "C:\\Windows\\System32\\taskkill.exe");
  assert.equal(windowsprogram("tar", { SystemRoot: "D:\\WINDOWS" }), "D:\\WINDOWS\\System32\\tar.exe");
  assert.equal(windowsprogram("rundll32.exe", { windir: "C:\\Windows" }), "C:\\Windows\\System32\\rundll32.exe");
  assert.equal(windowsprogram("powershell.exe", {}), "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.equal(windowsprogram("explorer.exe", {}), "C:\\Windows\\explorer.exe");
  for (const ugyldig of ["Windows", ".\\Windows", "\\\\server\\del", ""]) assert.equal(systemrot({ SystemRoot: ugyldig }), "C:\\Windows", ugyldig);
  assert.equal(system32({}), "C:\\Windows\\System32");
  assert.deepEqual(systemkall("taskkill", "win32", {}), { fil: "C:\\Windows\\System32\\taskkill.exe", cwd: "C:\\Windows\\System32" });
  assert.deepEqual(systemkall("cmd", "win32", {}), { fil: "C:\\Windows\\System32\\cmd.exe", cwd: "C:\\Windows\\System32" });
  assert.deepEqual(systemkall("C:\\Program Files\\x\\x.exe", "win32", {}), { fil: "C:\\Program Files\\x\\x.exe" }, "en sti brukes som den er");
  assert.deepEqual(systemkall("xdg-open", "linux", {}), { fil: "xdg-open" }, "andre systemer: som før");
  assert.deepEqual(systemkall("open", "darwin", {}), { fil: "open" });
});

test("en .cmd fra npm kjøres med full sti til cmd.exe, ikke ComSpec eller «cmd.exe» fra arbeidsmappen", () => {
  const k = kommandoFor("C:\\Users\\Kari\\AppData\\Roaming\\npm\\claude.cmd", ["auth", "status"], "win32");
  assert.match(k.fil, /^[A-Z]:\\.*\\System32\\cmd\.exe$/);
  assert.match(les("src/agenter/prosess.ts"), /NoDefaultCurrentDirectoryInExePath: "1"/, "cmd.exe henter ikke «node» fra arbeidsmappen");
});

/** Det ytre cmd.exe (`/s /c "<linje>"`): ^ fjernes og spesialtegn virker bare utenfor anførselstegn. */
function ytreCmd(linje: string): { ut: string; utenforAnforsel: string } {
  let inne = false;
  let ut = "";
  let utenforAnforsel = "";
  for (let i = 0; i < linje.length; i++) {
    const c = linje[i]!;
    if (c === '"') {
      inne = !inne;
      ut += c;
      continue;
    }
    if (!inne && c === "^") {
      ut += linje[++i] ?? "";
      continue;
    }
    if (!inne) utenforAnforsel += c;
    ut += c;
  }
  return { ut, utenforAnforsel };
}

test("«Åpne terminal»: & og parenteser i stien blir ikke egne kommandoer", () => {
  const env = { SystemRoot: "C:\\Windows" };
  for (const sti of ["C:\\Users\\Kari & Ola\\.leiv\\agenter\\claude-code\\2.1.330\\claude.exe", "C:\\Users\\a(b)|c<d>^e\\claude.exe", "C:\\Users\\Kari Nordmann\\claude.exe"]) {
    const k = windowsTerminalkommando(sti, env);
    assert.equal(k.fil, "C:\\Windows\\System32\\cmd.exe");
    assert.equal(k.cwd, "C:\\Windows\\System32", "nøytral arbeidsmappe");
    assert.deepEqual(k.argumenter.slice(0, 3), ["/d", "/s", "/c"]);
    // /s fjerner de ytterste anførselstegnene.
    const linje = k.argumenter[3]!.slice(1, -1);
    const { ut, utenforAnforsel } = ytreCmd(linje);
    assert.doesNotMatch(utenforAnforsel, /[&|<>]/, `ingen spesialtegn utenfor anførselstegn: ${utenforAnforsel}`);
    // `start` starter det indre cmd.exe (med full sti) med resten av linjen. /k fjerner første og siste anførselstegn.
    const m = /^start "Claude Code" "C:\\Windows\\System32\\cmd\.exe" \/k "(.*)"$/.exec(ut);
    assert.ok(m, ut);
    assert.equal(m[1], `"${sti}" auth login`, "det indre cmd.exe får hele stien i anførselstegn");
  }
  for (const nei of ['C:\\a"b\\claude.exe', "C:\\%USERPROFILE%\\claude.exe", "C:\\a\nb\\claude.exe"]) {
    assert.throws(() => windowsTerminalkommando(nei, env), /kan ikke brukes i et terminalvindu/);
  }
});

test("Leiv starter ingen Windows-programmer uten full sti", () => {
  const kilder = ["src/agenter/prosess.ts", "src/agenter/innlogging.ts", "src/lovdata.ts", "src/filvisning/konvertering.ts", "src/apne-adresse.ts", "src/varsling.ts", "src/autostart.ts"].map((f) => [f, les(f)] as const);
  for (const [fil, kilde] of kilder) {
    // (`o.kjor(…)` i autostart.ts er kjøreren testene kan bytte ut. Standardkjøreren bruker systemkall, se under.)
    assert.doesNotMatch(kilde, /(?<![\w.])(?:execFile|spawn|kjor)\(\s*"(?:taskkill|tar|rundll32|cmd|cmd\.exe|reg|powershell\.exe)"/, `${fil}: navn uten sti`);
    assert.doesNotMatch(kilde, /ComSpec \|\| "cmd\.exe"/, fil);
  }
  // Standardkjørerne slår opp navnet i Windows-mappen (testene bytter dem ut og ser fortsatt «powershell.exe» og «reg»).
  for (const fil of ["src/apne-adresse.ts", "src/varsling.ts", "src/autostart.ts"]) assert.match(les(fil), /systemkall\(kommando\)/, fil);
  assert.match(les("src/autostart.ts"), /New-ScheduledTaskAction -Execute \$\{ps\(windowsprogram\("powershell\.exe"\)\)\}/);
  // «leiv start» og «leiv tjeneste» bytter til System32 på Windows (terminalen og Oppgaveplanlegging står ofte i hjemmemappen).
  const cli = les("src/cli.ts");
  for (const kommando of ['case "start": {', 'case "tjeneste": {']) {
    const i = cli.indexOf(kommando);
    assert.ok(i > 0 && cli.slice(i, i + 600).includes('if (process.platform === "win32") tilSystem32();'), kommando);
  }
  // Skrivebordsappen starter serveren fra System32 på Windows, ikke fra hjemmemappen.
  const main = les("app/main.ts");
  const cwd = /cwd: process\.platform === "win32" \? (.+) : serverArbeidsmappe\(\),/.exec(main)?.[1];
  assert.ok(cwd, "appen bytter arbeidsmappe på Windows");
  // Samme regel som `systemrot`: en relativ SystemRoot («Windows») gir C:\Windows, ikke en mappe ved siden av appen.
  const regn = new Function("path", "process", `return ${cwd};`) as (p: typeof path, pr: { env: Record<string, string | undefined> }) => string;
  assert.equal(regn(path, { env: { SystemRoot: "D:\\WINDOWS" } }), "D:\\WINDOWS\\System32");
  for (const ugyldig of [undefined, "Windows", ".\\Windows", "\\\\server\\del"]) assert.equal(regn(path, { env: { SystemRoot: ugyldig } }), "C:\\Windows\\System32", String(ugyldig));
});

test("kommandokjøring på Windows stopper før et skall startes", async () => {
  const { isolertSkall } = await import("../src/agent/kommandosandkasse.ts");
  assert.throws(() => isolertSkall("dir", "arbeid", "win32"), /beskyttet arbeidsmappe/);
});

test("koblinger (MCP) på Windows: programmet slås opp i PATH, aldri i arbeidsmappen", () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-programipath-"));
  const arbeid = path.join(rot, "arbeid");
  const npm = path.join(rot, "npm");
  for (const m of [arbeid, npm, path.join(arbeid, "bin")]) fs.mkdirSync(m, { recursive: true });
  // En npx.cmd plantet i arbeidsmappen (for eksempel fra en zip-fil) og den ekte i PATH.
  for (const m of [arbeid, path.join(arbeid, "bin"), npm]) fs.writeFileSync(path.join(m, "npx.cmd"), "");
  const forrige = process.cwd();
  process.chdir(arbeid);
  try {
    const env = { PATH: [".", "bin", npm].join(";"), PATHEXT: ".COM;.EXE;.BAT;.CMD" };
    assert.equal(programIPath("npx", env, "win32"), path.join(npm, "npx.cmd"), "relative mapper i PATH og arbeidsmappen hoppes over");
    assert.equal(programIPath("npx.cmd", env, "win32"), path.join(npm, "npx.cmd"));
    assert.equal(programIPath("uvx", env, "win32"), undefined, "finnes ikke i PATH: ingen reserve i arbeidsmappen");
    assert.equal(programIPath("npx", { Path: npm }, "win32"), path.join(npm, "npx.cmd"), "Path med små bokstaver og standard PATHEXT");
    assert.equal(programIPath(".\\server.exe", env, "win32"), ".\\server.exe", "en sti brukes som den er");
    assert.equal(programIPath("npx", env, "linux"), "npx", "andre systemer: som før");
  } finally {
    process.chdir(forrige);
    fs.rmSync(rot, { recursive: true, force: true });
  }
  const klient = les("src/koblinger/mcp-klient.ts");
  assert.match(klient, /programIPath\(oppsett\.kommando, miljo\)/, "kobleTil slår opp programmet selv");
  assert.match(klient, /NoDefaultCurrentDirectoryInExePath: "1"/, "cmd.exe for npx.cmd henter ikke «node» fra arbeidsmappen");
});
