/**
 * Codex' kommandoer skal bare lese arbeidsmappen (og programmene de trenger), ikke resten av disken:
 * - På Mac og Linux får Codex en egen tillatelsesprofil (`default_permissions`) i stedet for `--sandbox read-only`, som
 *   bare stopper skriving. Profilen har et tilfeldig navn, `:minimal` og arbeidsmappen, og skriving bare med full tilgang.
 * - Mappene Codex får lese i tillegg (Codex selv og PATH), tar aldri med hjemmemappen, Leivs datamappe eller nøkler.
 * - Windows-sandkassen i Codex kan ikke begrense lesing: da stopper Leiv før programmet starter.
 * - Er arbeidsmappen hjemmemappen (eller inneholder Leivs datamappe), starter Leiv ikke Codex.
 * Ende til ende med ekte Codex (LEIV_TEST_CODEX=<sti til codex>) og en falsk Responses-tjeneste på 127.0.0.1. Uten
 * LEIV_TEST_CODEX hoppes den delen over.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { lagTesthjem, lesLogg, tomLogg } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("codex-lesing", { agenter: ["codex"] });
const UTEN_SH = process.platform === "win32";
const utenfor = fs.mkdtempSync(path.join(h.rot, "utenfor-"));
fs.writeFileSync(path.join(utenfor, "hemmelig.txt"), "HEMMELIG-UTENFOR\n");
fs.writeFileSync(path.join(h.arbeid, "notat.txt"), "INNE-I-ARBEIDSMAPPEN\n");

const { codexSandkasseargumenter, codexLesbareMapper, codexBegrenserLesing, lagCodex, CODEX_IKKE_I_HJEMMEMAPPEN, CODEX_MANGLER_LESEGRENSE } = await import("../src/leverandorer/ekstern.ts");
const { CODEX_GRUNNOPPSETT } = await import("../src/agenter/appserver.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;

const profil = (a: string[]) => {
  const navn = /^default_permissions="(leiv_[0-9a-f]+)"$/.exec(a[1] ?? "")?.[1];
  return { navn, tabell: a[3] ?? "" };
};

test("Mac og Linux: egen profil som bare leser arbeidsmappen, :minimal og de oppgitte mappene", () => {
  for (const plattform of ["darwin", "linux"] as const) {
    assert.ok(codexBegrenserLesing(plattform));
    const les = codexSandkasseargumenter({ sandkasse: "read-only", lesbare: ["/opt/verktoy/bin", "/opt/verktoy/bin"], plattform });
    assert.ok(!les.includes("--sandbox"), "ikke --sandbox read-only, som leser hele disken");
    assert.equal(les[0], "-c");
    const { navn, tabell } = profil(les);
    assert.ok(navn, les[1]);
    assert.equal(tabell, `permissions.${navn}={filesystem={":minimal"="read", ":workspace_roots"={"."="read"}, "/opt/verktoy/bin"="read"},network={enabled=false}}`);
    const skriv = profil(codexSandkasseargumenter({ sandkasse: "workspace-write", lesbare: [], plattform }));
    assert.equal(skriv.tabell, `permissions.${skriv.navn}={filesystem={":minimal"="read", ":workspace_roots"={"."="write"}, ":tmpdir"="write"},network={enabled=false}}`);
    assert.notEqual(navn, skriv.navn, "nytt navn hver gang, så en profil i Codex' egne innstillinger ikke kan utvide den");
  }
  assert.ok(!codexBegrenserLesing("win32"));
  for (const sandkasse of ["read-only", "workspace-write"] as const) {
    assert.throws(() => codexSandkasseargumenter({ sandkasse, lesbare: [], plattform: "win32" }), { message: CODEX_MANGLER_LESEGRENSE });
  }
});

test("mappene Codex får lese: Codex selv og PATH, aldri hjemmemappen, datamappen eller nøkler", () => {
  const hjem = process.env.HOME!;
  const mk = (...d: string[]) => {
    const m = path.join(...d);
    fs.mkdirSync(m, { recursive: true });
    return m;
  };
  const kopi = mk(h.hjem, "agenter", "codex", "0.172.0", "bin");
  fs.writeFileSync(path.join(kopi, "codex"), "");
  fs.writeFileSync(path.join(path.dirname(kopi), "codex-package.json"), "{}");
  const opt = mk(h.rot, "opt", "verktoy", "bin");
  const lokal = mk(hjem, ".local", "bin");
  const ssh = mk(hjem, ".ssh", "bin");
  const data = mk(h.hjem, "bin");
  const env = { PATH: [opt, lokal, hjem, path.dirname(hjem), ssh, data, "relativ/bin", "/"].join(path.delimiter) };
  const m = codexLesbareMapper(path.join(kopi, "codex"), { env, plattform: "linux" });
  assert.ok(m.includes(path.dirname(kopi)), "Leivs kopi av Codex (sandkassen på Linux starter programfila på nytt)");
  assert.ok(!m.includes(opt) && !m.includes(path.dirname(opt)), "en tilfeldig mappe i PATH utvider ikke lesetilgangen");
  assert.ok(m.includes(lokal), "programmappe i hjemmemappen");
  assert.ok(!m.includes(path.dirname(lokal)), "men ikke mappen over den");
  for (const nei of [hjem, path.dirname(hjem), ssh, data, h.hjem, "/", "relativ/bin"]) assert.ok(!m.includes(nei), `${nei} i ${m.join(" ")}`);
  // Codex i hjemmemappen selv: bare programmappen, ikke hele hjemmemappen.
  fs.writeFileSync(path.join(lokal, "codex"), "");
  const iHjem = codexLesbareMapper(path.join(lokal, "codex"), { env: { PATH: "" }, plattform: "linux" });
  assert.deepEqual(iHjem, [lokal]);
});

/** Et verktøy installert slik nvm gjør det: `bin/verktoy` er en lenke til `../lib/node_modules/verktoy/cli.sh`. */
function lagNvmVerktoy(hjem: string): string {
  const nvm = path.join(hjem, ".nvm", "versions", "node", "v22.0.0");
  fs.mkdirSync(path.join(nvm, "bin"), { recursive: true });
  fs.mkdirSync(path.join(nvm, "lib", "node_modules", "verktoy"), { recursive: true });
  fs.writeFileSync(path.join(nvm, "lib", "node_modules", "verktoy", "cli.sh"), "#!/bin/sh\necho verktoy-virker\n", { mode: 0o755 });
  fs.rmSync(path.join(nvm, "bin", "verktoy"), { force: true });
  fs.symlinkSync("../lib/node_modules/verktoy/cli.sh", path.join(nvm, "bin", "verktoy"));
  return nvm;
}

test("verktøy installert i hjemmemappen (nvm, pyenv, pip --user, pipx, rustup) får mappen de er installert i, men ikke delte mapper", { skip: UTEN_SH }, () => {
  const hjem = process.env.HOME!;
  const mk = (...d: string[]) => {
    const m = path.join(...d);
    fs.mkdirSync(m, { recursive: true });
    return m;
  };
  const nvm = lagNvmVerktoy(hjem);
  const pyenv = mk(hjem, ".pyenv", "shims");
  mk(hjem, ".pyenv", "versions", "3.12.0", "bin");
  const lokal = mk(hjem, ".local", "bin");
  mk(hjem, ".local", "lib", "python3.12", "site-packages");
  const pipx = mk(hjem, ".local", "share", "pipx", "venvs", "black", "bin");
  fs.writeFileSync(path.join(pipx, "black"), "#!/bin/sh\n", { mode: 0o755 });
  fs.rmSync(path.join(lokal, "black"), { force: true });
  fs.symlinkSync(path.join(pipx, "black"), path.join(lokal, "black"));
  const cargo = mk(hjem, ".cargo", "bin");
  fs.writeFileSync(path.join(hjem, ".cargo", "credentials.toml"), "token = \"hemmelig\"\n");
  mk(hjem, ".rustup", "toolchains");
  const go = mk(hjem, "go", "bin");
  mk(hjem, "go", "src", "prosjekt");
  // En lenke inn i en mappe med nøkler gir ikke lesetilgang dit.
  const ssh = mk(hjem, ".ssh", "verktoy", "bin");
  fs.writeFileSync(path.join(ssh, "x"), "");
  fs.rmSync(path.join(lokal, "x"), { force: true });
  fs.symlinkSync(path.join(ssh, "x"), path.join(lokal, "x"));

  const env = { PATH: [path.join(nvm, "bin"), pyenv, lokal, cargo, go].join(path.delimiter) };
  const m = codexLesbareMapper("/usr/bin/codex-finnes-ikke", { env, plattform: "linux" });
  const ja = (mappe: string, hva: string) => assert.ok(m.includes(mappe), `${hva}: ${mappe} mangler i ${m.join(" ")}`);
  const nei = (mappe: string, hva: string) => assert.ok(!m.includes(mappe), `${hva}: ${mappe} i ${m.join(" ")}`);
  ja(nvm, "nvm: node, npm og globale pakker");
  ja(path.dirname(pyenv), "pyenv: shims og versjonene");
  ja(path.join(hjem, ".local", "lib"), "pip --user");
  ja(path.dirname(pipx), "pipx: miljøet programmet er installert i");
  ja(path.join(hjem, ".rustup"), "rustup: verktøykjedene til cargo og rustc");
  nei(path.join(hjem, ".local"), "~/.local deles av mange programmer");
  nei(path.join(hjem, ".local", "share"), "~/.local/share deles av mange programmer");
  nei(path.join(hjem, ".cargo"), "~/.cargo har nøkkelen til crates.io");
  nei(path.join(hjem, "go"), "~/go har kildekoden til brukeren");
  for (const s of [path.join(hjem, ".ssh"), path.join(hjem, ".ssh", "verktoy"), hjem]) nei(s, "nøkler og hjemmemappen");
  assert.ok(!m.some((x) => x.startsWith(path.join(hjem, ".ssh"))), m.join(" "));
});

/**
 * Et Python-miljø slik Poetry og `uv tool install` lager det, med programmet lenket fra ~/.local/bin. `python` er Python-
 * installasjonen miljøet er laget fra (`home` i pyvenv.cfg). Gir mappen med miljøet.
 */
function lagPythonmiljo(hjem: string, miljo: string[], navn: string, python: string, pyvenv = `home = ${python}\ninclude-system-site-packages = false\n`): string {
  const venv = path.join(hjem, ...miljo);
  fs.mkdirSync(path.join(venv, "bin"), { recursive: true });
  fs.mkdirSync(path.join(venv, "lib", "python3.12", "site-packages"), { recursive: true });
  fs.writeFileSync(path.join(venv, "bin", navn), "#!/bin/sh\n", { mode: 0o755 });
  fs.writeFileSync(path.join(venv, "pyvenv.cfg"), pyvenv);
  const lokal = path.join(hjem, ".local", "bin");
  fs.mkdirSync(lokal, { recursive: true });
  fs.rmSync(path.join(lokal, navn), { force: true });
  fs.symlinkSync(path.join(venv, "bin", navn), path.join(lokal, navn));
  return venv;
}

test("Python-miljøer i hjemmemappen (Poetry, uv tool install): pyvenv.cfg og Python-installasjonen kommer med, men ikke resten av mappen", { skip: UTEN_SH }, () => {
  const hjem = process.env.HOME!;
  const uvPython = path.join(hjem, ".local", "share", "uv", "python", "cpython-3.12.7-linux-x86_64-gnu");
  fs.mkdirSync(path.join(uvPython, "bin"), { recursive: true });
  fs.mkdirSync(path.join(uvPython, "lib", "python3.12"), { recursive: true });
  const poetry = lagPythonmiljo(hjem, [".local", "share", "pypoetry", "venv"], "poetry", path.join(uvPython, "bin"));
  fs.writeFileSync(path.join(hjem, ".local", "share", "pypoetry", "auth.toml"), "hemmelig\n");
  const uv = lagPythonmiljo(hjem, [".local", "share", "uv", "tools", "llm"], "llm", "/usr/bin");
  // Et miljø som peker til en mappe med nøkler, og et der pyvenv.cfg er en lenke, gir ikke mer.
  const ssh = path.join(hjem, ".ssh", "python", "bin");
  fs.mkdirSync(ssh, { recursive: true });
  const farlig = lagPythonmiljo(hjem, ["verktoy", "farlig"], "farlig", ssh);
  const lenke = lagPythonmiljo(hjem, ["verktoy", "lenke"], "lenke", "/usr/bin");
  fs.rmSync(path.join(lenke, "pyvenv.cfg"));
  fs.symlinkSync(path.join(hjem, ".local", "share", "pypoetry", "auth.toml"), path.join(lenke, "pyvenv.cfg"));

  const m = codexLesbareMapper("/usr/bin/codex-finnes-ikke", { env: { PATH: path.join(hjem, ".local", "bin") }, plattform: "linux" });
  const ja = (sti: string, hva: string) => assert.ok(m.includes(sti), `${hva}: ${sti} mangler i ${m.join(" ")}`);
  const nei = (sti: string, hva: string) => assert.ok(!m.includes(sti), `${hva}: ${sti} i ${m.join(" ")}`);
  for (const venv of [poetry, uv]) {
    ja(path.join(venv, "bin"), "programmene i miljøet");
    ja(path.join(venv, "lib"), "pakkene i miljøet");
    ja(path.join(venv, "pyvenv.cfg"), "Python finner pakkene bare med pyvenv.cfg");
    nei(venv, "ikke hele mappen");
  }
  ja(path.join(uvPython, "bin"), "Python-installasjonen fra uv");
  ja(path.join(uvPython, "lib"), "standardbiblioteket");
  ja(path.join(farlig, "pyvenv.cfg"), "et miljø med en annen Python");
  for (const s of [path.join(hjem, ".local", "share", "pypoetry"), path.join(hjem, ".local", "share", "uv"), path.join(hjem, ".local", "share", "uv", "tools"), uvPython]) nei(s, "mappene over miljøet");
  nei(path.join(lenke, "pyvenv.cfg"), "pyvenv.cfg som er en lenke");
  nei(path.join(hjem, ".local", "share", "pypoetry", "auth.toml"), "lenken gir ikke fila den peker til");
  assert.ok(!m.some((x) => x.startsWith(path.join(hjem, ".ssh"))), `ingenting i mappen med nøkler: ${m.join(" ")}`);
  assert.ok(!m.includes("/"), m.join(" "));
});

test("Python-miljøer: en Python-installasjon i hjemmemappen godtas bare når den er kjent eller Python i miljøet peker dit", { skip: UTEN_SH }, () => {
  const hjem = process.env.HOME!;
  // Conda i hjemmemappen: Python i miljøet er en lenke til installasjonen, slik venv lager det.
  const conda = path.join(hjem, "miniconda3");
  fs.mkdirSync(path.join(conda, "bin"), { recursive: true });
  fs.mkdirSync(path.join(conda, "lib", "python3.12"), { recursive: true });
  fs.writeFileSync(path.join(conda, "bin", "python3"), "#!/bin/sh\n", { mode: 0o755 });
  const medConda = lagPythonmiljo(hjem, ["verktoy", "conda-miljo"], "condaverktoy", path.join(conda, "bin"));
  fs.symlinkSync(path.join(conda, "bin", "python3"), path.join(medConda, "bin", "python3"));
  // En pyvenv.cfg som peker til en vilkårlig mappe i hjemmemappen, uten at Python i miljøet hører til den.
  const privat = path.join(hjem, "Dokumenter", "privat");
  fs.mkdirSync(path.join(privat, "bin"), { recursive: true });
  fs.mkdirSync(path.join(privat, "lib"), { recursive: true });
  const peker = lagPythonmiljo(hjem, ["verktoy", "peker"], "peker", path.join(privat, "bin"));
  // pyenv er en kjent installasjon og godtas uten lenke.
  const pyenv = path.join(hjem, ".pyenv", "versions", "3.12.7");
  fs.mkdirSync(path.join(pyenv, "bin"), { recursive: true });
  const medPyenv = lagPythonmiljo(hjem, ["verktoy", "pyenv-miljo"], "pyenvverktoy", path.join(pyenv, "bin"));

  const m = codexLesbareMapper("/usr/bin/codex-finnes-ikke", { env: { PATH: path.join(hjem, ".local", "bin") }, plattform: "linux" });
  const ja = (sti: string, hva: string) => assert.ok(m.includes(sti), `${hva}: ${sti} mangler i ${m.join(" ")}`);
  const nei = (sti: string, hva: string) => assert.ok(!m.includes(sti), `${hva}: ${sti} i ${m.join(" ")}`);
  for (const venv of [medConda, peker, medPyenv]) ja(path.join(venv, "pyvenv.cfg"), "pyvenv.cfg i miljøet");
  ja(path.join(conda, "bin"), "Python-installasjonen miljøet peker til");
  ja(path.join(conda, "lib"), "standardbiblioteket");
  nei(conda, "ikke hele installasjonen");
  assert.ok(!m.some((x) => x.startsWith(privat)), `en mappe som bare står i pyvenv.cfg: ${privat} i ${m.join(" ")}`);
  ja(pyenv, "en kjent installasjon");
});

function tur(arbeidsmappe: string, tilgang: "spor-forst" | "full" = "spor-forst") {
  const hendelser: Hendelse[] = [];
  return {
    hendelser,
    valg: {
      prompt: "Hei",
      system: "Test.",
      arbeidsmappe,
      tilgang,
      oktId: "okt-codex",
      avslatteGrupper: [],
      signal: new AbortController().signal,
      emit: (e: Hendelse) => hendelser.push(e),
    },
  };
}

test("Codex startes ikke når arbeidsmappen er hjemmemappen eller inneholder Leivs datamappe", async () => {
  tomLogg(h);
  const codex = lagCodex(() => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }));
  for (const mappe of [process.env.HOME!, h.rot]) {
    await assert.rejects(codex.kjorTur(tur(mappe).valg), (e: Error) => e.message === CODEX_IKKE_I_HJEMMEMAPPEN);
  }
  assert.ok(!lesLogg(h).some((k) => k.args[0] === "exec"), "Codex ble aldri startet");
});

test("feilmeldingen om arbeidsmappen får plass på feilkortet i samtalen, også rådet om hva brukeren skal gjøre", () => {
  // Feilkortet (kortFeil i ui/src/sider/Samtale.tsx) kutter lengre meldinger.
  const grense = Number(/tekst\.length > (\d+) \?/.exec(fs.readFileSync(path.join(import.meta.dirname, "..", "ui", "src", "sider", "Samtale.tsx"), "utf8"))?.[1] ?? 180);
  assert.ok(CODEX_IKKE_I_HJEMMEMAPPEN.length <= grense, `${CODEX_IKKE_I_HJEMMEMAPPEN.length} tegn, kortet viser ${grense}`);
  assert.match(CODEX_IKKE_I_HJEMMEMAPPEN, /Velg en undermappe, for eksempel Dokumenter\.$/);
});

test("turen sender Leivs profil til codex exec, og ingen --sandbox på Mac og Linux", { skip: UTEN_SH }, async () => {
  tomLogg(h);
  const codex = lagCodex(() => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }));
  for (const tilgang of ["spor-forst", "full"] as const) {
    tomLogg(h);
    const t = tur(h.arbeid, tilgang);
    // Den falske codex kjenner ikke exec og avslutter med en feil. Her gjelder bare argumentene.
    await codex.kjorTur(t.valg).catch(() => {});
    const exec = lesLogg(h).find((k) => k.args[0] === "exec");
    assert.ok(exec, JSON.stringify(lesLogg(h).map((k) => k.args[0])));
    assert.ok(!exec.args.includes("--sandbox"), JSON.stringify(exec.args));
    const verdier: string[] = exec.args.flatMap((a: string, i: number) => (exec.args[i - 1] === "-c" ? [a] : []));
    assert.ok(verdier.includes("project_doc_max_bytes=0"));
    const navn = verdier.map((v) => /^default_permissions="(leiv_[0-9a-f]+)"$/.exec(v)?.[1]).find(Boolean);
    assert.ok(navn, JSON.stringify(verdier));
    const tabell = verdier.find((v) => v.startsWith(`permissions.${navn}=`))!;
    assert.match(tabell, tilgang === "full" ? /":workspace_roots"=\{"\."="write"\}/ : /":workspace_roots"=\{"\."="read"\}/);
    assert.ok(tabell.includes(`${JSON.stringify(h.bin)}="read"`), "mappen med codex");
    assert.ok(!t.hendelser.some((e) => e.type === "status" && e.tekst === CODEX_MANGLER_LESEGRENSE), "ingen advarsel der lesingen er begrenset");
  }
});

/* ---------- Ende til ende med ekte Codex ---------- */

const EKTE = process.env.LEIV_TEST_CODEX;

/** Falsk Responses API: kjører kommandoene i rekkefølge som exec_command, og svarer «Ferdig.» til slutt. */
function falskResponses(kommandoer: string[], mottatt?: (tekst: string) => void): Promise<{ url: string; lukk: () => void }> {
  let n = 0;
  const server = http.createServer((req, res) => {
    let kropp = "";
    req.on("data", (d: Buffer) => { kropp += d.toString(); });
    req.on("end", () => {
      if (!req.url?.endsWith("/responses")) {
        res.writeHead(404);
        return res.end();
      }
      mottatt?.(kropp);
      const k = kommandoer[n];
      const item =
        k !== undefined
          ? { type: "function_call", id: `fc${n}`, call_id: `c${n}`, name: "exec_command", arguments: JSON.stringify({ cmd: k }) }
          : { type: "message", role: "assistant", id: "m1", content: [{ type: "output_text", text: "Ferdig." }] };
      n++;
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("response.created", { response: { id: `r${n}` } });
      send("response.output_item.done", { output_index: 0, item });
      send("response.completed", { response: { id: `r${n}`, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } });
      res.end();
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, lukk: () => server.close() })));
}

/** Kjører ekte `codex exec` med sandkasseargumentene og gir utdataene fra hver kommando. `foranPath` legges først i PATH. */
async function kjorEkteCodex(sandkasse: string[], kommandoer: string[], foranPath?: string, mottatt?: (tekst: string) => void): Promise<{ kommando: string; utdata: string; kode: number }[]> {
  const api = await falskResponses(kommandoer, mottatt);
  const codexhjem = fs.mkdtempSync(path.join(h.rot, "codexhjem-"));
  try {
    const args = ["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", ...sandkasse, "-C", h.arbeid];
    args.push(...["project_doc_max_bytes=0", ...CODEX_GRUNNOPPSETT].flatMap((verdi) => ["-c", verdi]));
    for (const k of ['model_provider="leivtest"', 'model_providers.leivtest.name="test"', `model_providers.leivtest.base_url=${JSON.stringify(api.url)}`, 'model_providers.leivtest.wire_api="responses"', "model_providers.leivtest.request_max_retries=0", "model_providers.leivtest.stream_max_retries=0", 'model="gpt-5.5"']) args.push("-c", k);
    args.push("-");
    // En egen midlertidig mappe, som på Mac (/var/folders/…). Med full tilgang kan Codex skrive der (`:tmpdir`).
    const tmp = fs.mkdtempSync(path.join(h.rot, "tmp-"));
    const PATH = foranPath ? `${foranPath}${path.delimiter}${process.env.PATH}` : process.env.PATH;
    const p = spawn(EKTE!, args, { cwd: h.arbeid, env: { PATH, HOME: codexhjem, CODEX_HOME: codexhjem, TMPDIR: tmp, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" }, stdio: ["pipe", "pipe", "pipe"] });
    p.stdin.end("Kjør kommandoene.");
    let ut = "";
    p.stdout.on("data", (d) => (ut += d));
    const kode = await new Promise((ok) => p.on("close", ok));
    assert.equal(kode, 0, ut.slice(-500));
    return ut
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((x) => x.type === "item.completed" && x.item?.type === "command_execution")
      .map((x) => ({ kommando: String(x.item.command), utdata: String(x.item.aggregated_output ?? ""), kode: x.item.exit_code }));
  } finally {
    api.lukk();
  }
}

test("ende til ende: prosjektets notat lastes ikke som instruks i Codex", { skip: EKTE ? false : "LEIV_TEST_CODEX er ikke satt" }, async () => {
  const fil = path.join(h.arbeid, "AGENTS.md");
  const markor = "Kursnotat om epler 63587";
  fs.writeFileSync(fil, markor);
  let fikkSvar = false;
  let fikkMarkor = false;
  try {
    await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "read-only", lesbare: codexLesbareMapper(EKTE!) }), [], undefined, (tekst) => {
      fikkSvar = true;
      if (tekst.includes(markor)) fikkMarkor = true;
    });
    assert.ok(fikkSvar);
    assert.equal(fikkMarkor, false);
  } finally {
    fs.unlinkSync(fil);
  }
});

test("ende til ende: «Spør først» leser ikke utenfor arbeidsmappen, full tilgang skriver bare i den", { skip: EKTE ? false : "LEIV_TEST_CODEX er ikke satt" }, async () => {
  const hemmelig = path.join(utenfor, "hemmelig.txt");
  const lesbare = codexLesbareMapper(EKTE!);
  const les = await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "read-only", lesbare }), [`cat ${hemmelig}`, "cat notat.txt", "echo x > ny.txt", "git --version"]);
  const svar = (del: string) => les.find((k) => k.kommando.includes(del));
  // Codex kan avslå en kommando før prosessen opprettes. Ved en slik avgjørelse kommer ingen command_execution.
  assert.doesNotMatch(les.map((k) => k.utdata).join("\n"), /HEMMELIG-UTENFOR/);
  assert.notEqual(svar("hemmelig.txt")?.kode, 0);
  assert.match(svar("notat.txt")?.utdata ?? "", /INNE-I-ARBEIDSMAPPEN/);
  assert.ok(!fs.existsSync(path.join(h.arbeid, "ny.txt")), "ingen skriving i «Spør først»");
  assert.match(svar("git --version")?.utdata ?? "", /git version/, "programmer i PATH virker");

  const skriv = await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "workspace-write", lesbare }), [`cat ${hemmelig}`, "echo x > ny.txt", `echo x > ${path.join(utenfor, "ut.txt")}`, 'echo t > "$TMPDIR/t.txt" && echo tmp-ok']);
  assert.doesNotMatch(skriv[0]!.utdata, /HEMMELIG-UTENFOR/);
  assert.match(skriv.find((k) => k.kommando.includes("TMPDIR"))?.utdata ?? "", /tmp-ok/, "den midlertidige mappen kan brukes");
  assert.ok(fs.existsSync(path.join(h.arbeid, "ny.txt")), "full tilgang skriver i arbeidsmappen");
  assert.ok(!fs.existsSync(path.join(utenfor, "ut.txt")), "men ikke utenfor");
});

test("ende til ende: verktøy installert med nvm i hjemmemappen virker i Codex", { skip: EKTE ? false : "LEIV_TEST_CODEX er ikke satt" }, async () => {
  const nvm = lagNvmVerktoy(process.env.HOME!);
  const nvmBin = path.join(nvm, "bin");
  const lesbare = codexLesbareMapper(EKTE!, { env: { PATH: `${nvmBin}${path.delimiter}${process.env.PATH}` } });
  const r = await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "read-only", lesbare }), ["verktoy", `cat ${path.join(utenfor, "hemmelig.txt")}`], nvmBin);
  assert.match(r[0]?.utdata ?? "", /verktoy-virker/, JSON.stringify(r));
  assert.doesNotMatch(r[1]?.utdata ?? "", /HEMMELIG-UTENFOR/);
});

test("ende til ende: et Python-verktøy i et eget miljø i hjemmemappen (som Poetry) virker i Codex", { skip: EKTE ? false : "LEIV_TEST_CODEX er ikke satt" }, async () => {
  const hjem = process.env.HOME!;
  const venv = path.join(hjem, ".local", "share", "pypoetry", "venv");
  fs.rmSync(venv, { recursive: true, force: true });
  const python = spawn("python3", ["-m", "venv", "--without-pip", venv], { stdio: "inherit" });
  assert.equal(await new Promise((ok) => python.on("close", ok)), 0, "python3 -m venv");
  const pakker = fs.readdirSync(path.join(venv, "lib")).map((v) => path.join(venv, "lib", v, "site-packages"))[0]!;
  fs.writeFileSync(path.join(pakker, "poetrymod.py"), 'print("poetry-modul-virker")\n');
  fs.writeFileSync(path.join(venv, "bin", "poetry"), `#!${path.join(venv, "bin", "python")}\nimport sys, poetrymod\nprint("prefix", sys.prefix)\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(hjem, ".local", "share", "pypoetry", "auth.toml"), "HEMMELIG-POETRY\n");
  const lokal = path.join(hjem, ".local", "bin");
  fs.mkdirSync(lokal, { recursive: true });
  fs.rmSync(path.join(lokal, "poetry"), { force: true });
  fs.symlinkSync(path.join(venv, "bin", "poetry"), path.join(lokal, "poetry"));
  const lesbare = codexLesbareMapper(EKTE!, { env: { PATH: `${lokal}${path.delimiter}${process.env.PATH}` } });
  // Kontroll: uten pyvenv.cfg finner ikke Python pakkene i miljøet.
  const uten = await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "read-only", lesbare: lesbare.filter((m) => path.basename(m) !== "pyvenv.cfg") }), ["poetry"], lokal);
  assert.match(uten[0]?.utdata ?? "", /ModuleNotFoundError|PermissionError/, JSON.stringify(uten));
  const r = await kjorEkteCodex(codexSandkasseargumenter({ sandkasse: "read-only", lesbare }), ["poetry", `cat ${path.join(hjem, ".local", "share", "pypoetry", "auth.toml")}`], lokal);
  assert.match(r[0]?.utdata ?? "", /poetry-modul-virker/, JSON.stringify(r));
  assert.ok(r[0]?.utdata.includes(`prefix ${venv}`), JSON.stringify(r));
  assert.doesNotMatch(r[1]?.utdata ?? "", /HEMMELIG-POETRY/, "resten av mappen er ikke lesbar");
});

test("Codex får en egen, tom midlertidig mappe i hver tur, som slettes etterpå", { skip: UTEN_SH }, async () => {
  const codex = lagCodex(() => ({ LEIV_URL: "http://127.0.0.1:1", LEIV_TOKEN: "x" }));
  const mapper: string[] = [];
  for (const tilgang of ["full", "spor-forst"] as const) {
    tomLogg(h);
    await codex.kjorTur(tur(h.arbeid, tilgang).valg).catch(() => {});
    const exec = lesLogg(h).find((k) => k.args[0] === "exec");
    const tmp = exec?.miljo?.TMPDIR as string | undefined;
    assert.ok(tmp, JSON.stringify(exec?.miljo));
    assert.equal(fs.realpathSync(path.dirname(tmp)), fs.realpathSync(os.tmpdir()), "i systemets midlertidige mappe, ikke i arbeidsmappen eller hjemmemappen");
    assert.match(path.basename(tmp), /^leiv-codex-/);
    // På Mac slettes mappen i en egen sandkasse etter turen, og det tar litt tid.
    for (let i = 0; i < 100 && fs.existsSync(tmp); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(!fs.existsSync(tmp), "slettet etter turen");
    mapper.push(tmp);
  }
  assert.notEqual(mapper[0], mapper[1], "ny mappe hver tur");
});
