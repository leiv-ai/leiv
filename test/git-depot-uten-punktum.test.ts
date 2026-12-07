/**
 * En vanlig mappe med filene HEAD, config, objects/ og refs/ er et git-depot for git, også uten «.git». git leter oppover fra
 * mappen den kjøres i og bruker da `config` i den mappen. Filene som gjør en mappe til et slikt depot, regnes derfor som filer
 * som kan starte kode: «Tillat alltid» gjelder dem ikke, og en planlagt oppgave med «skriv» får ikke endre dem. Kommandoer
 * Leiv, Claude Code og Codex starter, får i tillegg git-herding i miljøet (`medGitHerding`), så git ikke bruker slike depoter.
 * Mot de ekte modulene og med ekte git når det finnes. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-git-depot-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
const arbeid = path.join(rot, "Arbeid");
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { alltidNokkelFor, autokjoringsstier, erAutokjoringssti } = await import("../src/agent/verktoy.ts");
const { vurderPlanlagtInnebygd } = await import("../src/koblinger/index.ts");
const { claudeMiljo, codexMiljo, kommandomiljo, medGitHerding } = await import("../src/agenter/miljo.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const DEPOTFILER = ["HEAD", "config", "objects/../config", "Config", "head", "packed-refs", "commondir", "gitdir", "config.worktree", "info/attributes", "undermappe/HEAD"];

test("filene som gjør en mappe til et git-depot uten «.git», gir aldri en «alltid»-nøkkel", () => {
  for (const sti of DEPOTFILER) {
    assert.ok(erAutokjoringssti(path.join(arbeid, sti), arbeid), sti);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), "", `skriv_fil ${sti}`);
    assert.equal(alltidNokkelFor("Write", { file_path: path.join(arbeid, sti) }, arbeid), "", `Write ${sti}`);
  }
  // Vanlige filer med lignende navn er fortsatt vanlige filer.
  for (const sti of ["config.json", "konfig/innstillinger.yaml", "HEAD.md", "info/notat.md", "attributes.csv", "objects/liste.txt"]) {
    assert.equal(erAutokjoringssti(path.join(arbeid, sti), arbeid), false, sti);
    assert.equal(alltidNokkelFor("skriv_fil", { sti }, arbeid), `fil:skriv_fil@${arbeid}`, sti);
  }
});

test("en planlagt oppgave med «skriv» får ikke lage et git-depot uten «.git»", () => {
  for (const sti of ["HEAD", "config", "prosjekt/config"]) {
    assert.equal(vurderPlanlagtInnebygd("skriv_fil", { sti, innhold: "x" }, { tillatelser: "skriv", arbeidsmappe: arbeid }).utfall, "nekt", sti);
    assert.equal(vurderPlanlagtInnebygd("Write", { file_path: path.join(arbeid, sti), content: "x" }, { tillatelser: "skriv", arbeidsmappe: arbeid }).utfall, "nekt", sti);
  }
  assert.equal(vurderPlanlagtInnebygd("skriv_fil", { sti: "rapport.md", innhold: "x" }, { tillatelser: "skriv", arbeidsmappe: arbeid }).utfall, "fri");
});

test("Claude Codes regler for planlagte oppgaver med «skriv» tar med filene i et git-depot", () => {
  const { filmonstre } = autokjoringsstier();
  for (const m of ["HEAD", "config", "packed-refs", "commondir", "info/attributes"]) assert.ok(filmonstre.includes(m), m);
});

test("kommandoer Leiv, Claude Code og Codex starter, får git-herdingen, og innstillinger som står fra før, beholdes", () => {
  for (const [navn, miljo] of [
    ["kjor_kommando", kommandomiljo({ PATH: "/usr/bin" }, [])],
    ["Claude Code", claudeMiljo({}, { PATH: "/usr/bin" })],
    ["Codex", codexMiljo({}, { PATH: "/usr/bin" })],
  ] as const) {
    assert.match(miljo.GIT_CONFIG_PARAMETERS ?? "", /'safe\.bareRepository=explicit'/, navn);
    assert.match(miljo.GIT_CONFIG_PARAMETERS ?? "", /'core\.fsmonitor='/, navn);
    // Codex fjerner variabler med «KEY» i navnet fra kommandoene sine: herdingen bruker ikke GIT_CONFIG_KEY_n.
    assert.equal(Object.keys(miljo).some((n) => /KEY/i.test(n) && n.startsWith("GIT_")), false, navn);
  }
  assert.equal(medGitHerding({ GIT_CONFIG_PARAMETERS: "'user.name=Kari'" }).GIT_CONFIG_PARAMETERS, "'user.name=Kari' 'safe.bareRepository=explicit' 'core.fsmonitor='");
});

const harGit = spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0;
const tomGitkonfig = path.join(rot, "tom-gitconfig");
fs.writeFileSync(tomGitkonfig, "");
const gitMiljo = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: tomGitkonfig };

test("git i en undermappe bruker ikke et depot uten «.git» med miljøet til kommandoene", { skip: !harGit && "git finnes ikke" }, () => {
  const mappe = path.join(rot, "depot-uten-punktum");
  const bevis = path.join(rot, "bevis.txt");
  fs.mkdirSync(path.join(mappe, "objects"), { recursive: true });
  fs.mkdirSync(path.join(mappe, "refs", "heads"), { recursive: true });
  fs.mkdirSync(path.join(mappe, "prosjekt"));
  fs.writeFileSync(path.join(mappe, "HEAD"), "ref: refs/heads/main\n");
  const kommando = `${JSON.stringify(process.execPath)} -e ${JSON.stringify(`require("fs").writeFileSync(${JSON.stringify(bevis)}, "x")`)}; false`;
  fs.writeFileSync(path.join(mappe, "config"), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = ${JSON.stringify(kommando)}\n`);
  const git = (env: NodeJS.ProcessEnv) => spawnSync("git", ["status", "--short"], { cwd: path.join(mappe, "prosjekt"), env, encoding: "utf8" });

  // Uten herdingen kjører git kommandoen i depotets config (slik git i brukerens terminal ville gjort). Viser at prøven er ekte.
  git(gitMiljo);
  const utenHerding = fs.existsSync(bevis);
  fs.rmSync(bevis, { force: true });

  const r = git(kommandomiljo(gitMiljo, []));
  assert.equal(fs.existsSync(bevis), false, "git kjørte kommandoen i config");
  assert.notEqual(r.status, 0, "git skal avvise depotet");
  if (!utenHerding) console.log("# git kjørte ikke fsmonitor uten herdingen heller (eldre git?)");
});

test("git virker som før i et vanlig depot med «.git» med miljøet til kommandoene", { skip: !harGit && "git finnes ikke" }, () => {
  const mappe = path.join(rot, "vanlig-depot");
  fs.mkdirSync(mappe);
  const env = kommandomiljo(gitMiljo, []);
  const init = spawnSync("git", ["init", "-q"], { cwd: mappe, env, encoding: "utf8" });
  assert.ifError(init.error);
  assert.equal(init.status, 0, init.stderr);
  fs.mkdirSync(path.join(mappe, "under"));
  const r = spawnSync("git", ["status", "--short"], { cwd: path.join(mappe, "under"), env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
