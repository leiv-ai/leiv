/**
 * Nedlastingen av Leivs kopier av Claude Code og Codex skal stoppe når noe ikke stemmer:
 * - Codex-pakken hentes bare fra `/codex/` hos releases.openai.com eller fra utgivelsene til openai/codex på GitHub.
 * - Står pakken ikke i SHA256SUMS, stopper installasjonen.
 * - På Mac og Windows må programfila være signert av leverandøren (Team ID eller Authenticode), og den kontrolleres før
 *   programmet startes første gang. På Linux kontrollerer Leiv bare kontrollsummen.
 * Ingen nett: en lokal nedlastingsserver og et falskt codesign/PowerShell.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { lagTesthjem, startNedlastingsserver, type Nedlastingsserver } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("kopi-ekthet");
const kopi = await import("../src/agenter/agentkopi.ts");
const { signaturfeil, macKrav, UTGIVER, WINDOWS_SIGNATURSKRIPT, kanKontrollereSignatur } = await import("../src/agenter/signatur.ts");
const UTEN_SH = process.platform === "win32";
const binlogg = path.join(h.rot, "binlogg.txt");
process.env.FALSK_BINLOGG = binlogg;

let server: Nedlastingsserver;
before(async () => {
  server = await startNedlastingsserver({ claudePlattform: kopi.claudePlattform()!, codexMal: kopi.codexMal()! });
  process.env.LEIV_CLAUDE_UTGIVELSER = `${server.url}/claude`;
  process.env.LEIV_CODEX_KANAL = `${server.url}/codex/kanal`;
});
after(async () => {
  kopi.settSignaturkontroll();
  await server.stopp();
});
beforeEach(() => {
  Object.assign(server.valg, { utenLinjeISha256Sums: false, codexPakkeadresse: undefined, feilSha256Sums: false, feilCodexSum: false });
  kopi.settSignaturkontroll();
  fs.rmSync(binlogg, { force: true });
});

const ingenting = () => ({ ved: () => {} });
const installert = (id: "claude-code" | "codex") => kopi.lesAktiv(id);

test("Codex-adresser: bare /codex/ hos OpenAI og /openai/codex/ på GitHub", () => {
  const kanal = "https://releases.openai.com/codex/channels/latest";
  for (const ja of [
    "https://releases.openai.com/codex/releases/0.172.0/codex-package-aarch64-apple-darwin.tar.gz",
    "https://github.com/openai/codex/releases/download/rust-v0.172.0/codex-package-x86_64-pc-windows-msvc.tar.gz",
  ]) {
    assert.equal(kopi.godkjentNedlastingsadresse(ja, kanal), ja);
  }
  for (const nei of [
    "https://github.com/noen-andre/codex/releases/download/v1/codex.tar.gz",
    "https://github.com/openai/codex-annet/releases/download/v1/codex.tar.gz",
    "https://github.com/openai/codex/../../noen-andre/x/codex.tar.gz",
    "https://github.com/openai/codex/%2e%2e/%2e%2e/noen-andre/codex.tar.gz",
    "https://releases.openai.com/annet/codex.tar.gz",
    "http://releases.openai.com/codex/releases/0.172.0/x.tar.gz",
    "https://bruker@github.com/openai/codex/releases/download/v1/x.tar.gz",
    "https://github.com:8443/openai/codex/releases/download/v1/x.tar.gz",
    "https://objects.githubusercontent.com/codex.tar.gz",
    "ikke en adresse",
  ]) {
    assert.equal(kopi.godkjentNedlastingsadresse(nei, kanal), null, nei);
  }
  // Testserveren på 127.0.0.1 godtas bare på sin egen vert og port.
  assert.equal(kopi.godkjentNedlastingsadresse("http://127.0.0.1:4100/codex/x.tar.gz", "http://127.0.0.1:4100/codex/kanal"), "http://127.0.0.1:4100/codex/x.tar.gz");
  assert.equal(kopi.godkjentNedlastingsadresse("http://127.0.0.1:4101/codex/x.tar.gz", "http://127.0.0.1:4100/codex/kanal"), null);
});

test("Codex på GitHub: bare utgivelser, ikke filer fra commits, forgreninger eller pull requests", () => {
  const kanal = "https://releases.openai.com/codex/channels/latest";
  const ja = "https://github.com/openai/codex/releases/download/rust-v0.172.0/codex-package-x86_64-unknown-linux-musl.tar.gz";
  assert.equal(kopi.godkjentNedlastingsadresse(ja, kanal), ja);
  for (const nei of [
    // GitHub viser filer fra forgreninger og pull requests under den samme adressen.
    "https://github.com/openai/codex/raw/0123456789abcdef0123456789abcdef01234567/codex-package-x86_64-unknown-linux-musl.tar.gz",
    "https://github.com/openai/codex/raw/refs/pull/123/head/codex-package-x86_64-unknown-linux-musl.tar.gz",
    "https://github.com/openai/codex/blob/main/codex.tar.gz",
    "https://github.com/openai/codex/releases/download/../../raw/main/codex.tar.gz",
    "https://github.com/openai/codex/releases/download/v1%2F..%2F..%2Fraw%2Fmain/codex.tar.gz",
    "https://github.com/openai/codex/releases/download/v1%5C..%5Craw/codex.tar.gz",
    "https://github.com/openai/codex/releases/latest",
  ]) {
    assert.equal(kopi.godkjentNedlastingsadresse(nei, kanal), null, nei);
  }
});

test("Codex: en pakke utenfor de godkjente adressene lastes ikke ned", { skip: UTEN_SH }, async () => {
  server.valg.codexPakkeadresse = "https://github.com/noen-andre/codex/releases/download/v1/pakke.tar.gz";
  await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "plattform-ikke-stottet");
  assert.equal(installert("codex"), null);
});

test("Codex: mangler pakken i SHA256SUMS, stopper installasjonen", { skip: UTEN_SH }, async () => {
  server.valg.utenLinjeISha256Sums = true;
  await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "kontrollsum");
  assert.equal(installert("codex"), null);
  assert.ok(!fs.existsSync(binlogg), "programmet ble aldri startet");
  // Med linjen på plass virker det som før.
  server.valg.utenLinjeISha256Sums = false;
  const r = await kopi.installerCodex(ingenting());
  assert.equal(r.aktiv.versjon, "0.180.0");
  fs.rmSync(path.join(h.hjem, "agenter", "codex"), { recursive: true, force: true });
});

test("signaturen kontrolleres før programmet startes, og en feil stopper installasjonen", { skip: UTEN_SH }, async () => {
  const sett: { id: string; fil: string; startet: boolean; overstyrt: boolean }[] = [];
  kopi.settSignaturkontroll(async (id, filer, valg) => {
    sett.push({ id, fil: filer[0]!, startet: fs.existsSync(binlogg), overstyrt: valg.overstyrt });
    return "ikke signert";
  });
  await assert.rejects(kopi.installerClaude(ingenting()), (e: any) => e.kode === "kontrollsum" && /ikke signert av Anthropic/.test(e.message));
  await assert.rejects(kopi.installerCodex(ingenting()), (e: any) => e.kode === "kontrollsum" && /ikke signert av OpenAI/.test(e.message));
  assert.equal(installert("claude-code"), null);
  assert.equal(installert("codex"), null);
  assert.deepEqual(sett.map((s) => s.id), ["claude-code", "codex"]);
  assert.ok(sett.every((s) => !s.startet), "ingen --version før signaturen er godkjent");
  assert.ok(sett.every((s) => s.overstyrt), "testserveren er en overstyring");
  assert.match(sett[1]!.fil, /bin[\\/]codex$/);
  // Godkjent signatur: installasjonen går som før.
  kopi.settSignaturkontroll(async () => null);
  assert.equal((await kopi.installerClaude(ingenting())).aktiv.versjon, "2.1.400");
});

test("Mac: codesign med Developer ID-kravet og leverandørens Team ID", async () => {
  assert.equal(UTGIVER["claude-code"].teamId, "Q6L2SF6YDW");
  assert.equal(UTGIVER.codex.teamId, "2DC432GLL2");
  const kall: { fil: string; args: string[] }[] = [];
  const svar = (kode: number, stderr = "") => async (fil: string, args: string[]) => {
    kall.push({ fil, args });
    return { kode, stdout: "", stderr };
  };
  assert.equal(await signaturfeil("claude-code", "/x/claude", { plattform: "darwin", kjor: svar(0) }), null);
  assert.deepEqual(kall[0], { fil: "/usr/bin/codesign", args: ["--verify", "--strict", "-R", `=${macKrav("Q6L2SF6YDW")}`, "/x/claude"] });
  assert.match(macKrav("2DC432GLL2"), /^anchor apple generic and .*certificate leaf\[subject\.OU\] = "2DC432GLL2"$/);
  assert.match((await signaturfeil("codex", "/x/codex", { plattform: "darwin", kjor: svar(3, "test-requirement: code failed to satisfy specified code requirement(s)") }))!, /failed to satisfy/);
  assert.ok(await signaturfeil("codex", "/x/codex", { plattform: "darwin", kjor: svar(1, "code object is not signed at all") }));
});

test("Windows: Authenticode må være «Valid» og utstedt til leverandøren", async () => {
  const kall: { fil: string; args: string[]; env?: NodeJS.ProcessEnv; cwd?: string }[] = [];
  const svar = (stdout: string, kode = 0) => async (fil: string, args: string[], valg: { env?: NodeJS.ProcessEnv; cwd?: string }) => {
    kall.push({ fil, args, ...valg });
    return { kode, stdout, stderr: "" };
  };
  const env = { SystemRoot: "C:\\Windows" };
  assert.equal(await signaturfeil("claude-code", "C:\\a&b\\claude.exe", { plattform: "win32", env, kjor: svar("Valid|Anthropic, PBC\r\n") }), null);
  assert.equal(kall[0]!.fil, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "full sti, ikke «powershell» fra PATH");
  assert.equal(kall[0]!.cwd, "C:\\Windows\\System32");
  assert.equal(kall[0]!.env!.LEIV_SIGNERT_FIL, "C:\\a&b\\claude.exe", "stien går i miljøet, ikke i skriptet");
  assert.equal(Buffer.from(kall[0]!.args.at(-1)!, "base64").toString("utf16le"), WINDOWS_SIGNATURSKRIPT);
  assert.equal(await signaturfeil("codex", "C:\\x\\codex.exe", { plattform: "win32", env, kjor: svar("Valid|OpenAI OpCo, LLC") }), null);
  assert.ok(await signaturfeil("codex", "C:\\x\\codex.exe", { plattform: "win32", env, kjor: svar("Valid|Anthropic, PBC") }), "riktig signatur, feil leverandør");
  assert.ok(await signaturfeil("codex", "C:\\x\\codex.exe", { plattform: "win32", env, kjor: svar("NotSigned|") }));
  assert.ok(await signaturfeil("codex", "C:\\x\\codex.exe", { plattform: "win32", env, kjor: svar("HashMismatch|OpenAI OpCo, LLC") }));
  assert.ok(await signaturfeil("codex", "C:\\x\\codex.exe", { plattform: "win32", env, kjor: svar("", 1) }), "PowerShell feilet");
});

test("flere filer: hver fil må være signert, og et svar som mangler, er en feil", async () => {
  // Mac: codesign for hver fil.
  const mac: string[] = [];
  const codesign = async (_f: string, args: string[]) => (mac.push(args.at(-1)!), { kode: args.at(-1) === "/x/b" ? 1 : 0, stdout: "", stderr: "not signed" });
  assert.ok(await signaturfeil("codex", ["/x/a", "/x/b", "/x/c"], { plattform: "darwin", kjor: codesign }));
  assert.deepEqual(mac, ["/x/a", "/x/b"]);
  // Windows: ett PowerShell-kall for filene, én linje per fil.
  const env = { SystemRoot: "C:\\Windows" };
  const filer = ["C:\\p\\a.exe", "C:\\p\\b.dll"];
  let sendt = "";
  const ps = (stdout: string) => async (_f: string, _a: string[], valg: { env?: NodeJS.ProcessEnv }) => ((sendt = valg.env!.LEIV_SIGNERT_FIL!), { kode: 0, stdout, stderr: "" });
  assert.equal(await signaturfeil("codex", filer, { plattform: "win32", env, kjor: ps("Valid|OpenAI OpCo, LLC\r\nValid|OpenAI OpCo, LLC\r\n") }), null);
  assert.equal(sendt, filer.join("\n"));
  assert.ok(await signaturfeil("codex", filer, { plattform: "win32", env, kjor: ps("Valid|OpenAI OpCo, LLC\r\nNotSigned|\r\n") }));
  assert.ok(await signaturfeil("codex", filer, { plattform: "win32", env, kjor: ps("Valid|OpenAI OpCo, LLC\r\n") }), "én linje mangler");
  assert.ok(await signaturfeil("codex", ["C:\\p\\a.exe\nC:\\p\\signert.exe"], { plattform: "win32", env, kjor: ps("Valid|OpenAI OpCo, LLC\r\nValid|OpenAI OpCo, LLC") }), "linjeskift i et filnavn");
  // Microsofts C++-kjøretid er signert av Microsoft. Det godtas bare for kjøretiden, ikke for andre filer.
  const kjoretid = ["C:\\p\\voice\\bin\\vcruntime140.dll", "C:\\p\\voice\\bin\\opus.dll"];
  assert.equal(await signaturfeil("codex", kjoretid, { plattform: "win32", env, kjor: ps("Valid|Microsoft Corporation\nValid|OpenAI OpCo, LLC") }), null);
  assert.ok(await signaturfeil("codex", kjoretid, { plattform: "win32", env, kjor: ps("Valid|Microsoft Corporation\nValid|Microsoft Corporation") }));
  assert.ok(await signaturfeil("codex", ["C:\\p\\codex.exe"], { plattform: "win32", env, kjor: ps("Valid|Microsoft Corporation") }));
  // Git for Windows: signert av vedlikeholderen, ikke av en av agentleverandørene.
  assert.equal(await signaturfeil("git", ["C:\\s\\PortableGit.7z.exe"], { plattform: "win32", env, kjor: ps("Valid|Johannes Schindelin") }), null);
  assert.ok(await signaturfeil("git", ["C:\\s\\PortableGit.7z.exe"], { plattform: "win32", env, kjor: ps("Valid|OpenAI OpCo, LLC") }));
});

test("Linux: Leiv kontrollerer ingen signatur, og ingenting kjøres", async () => {
  assert.ok(!kanKontrollereSignatur("linux"));
  assert.ok(kanKontrollereSignatur("darwin") && kanKontrollereSignatur("win32"));
  let kjort = false;
  assert.equal(await signaturfeil("codex", "/x/codex", { plattform: "linux", kjor: async () => ((kjort = true), { kode: 0, stdout: "", stderr: "" }) }), null);
  assert.equal(kjort, false);
});
