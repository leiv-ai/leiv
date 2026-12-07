import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nodeArgumenter, nodeMiljo, systemmiljo } from "../kjoretid/node.mjs";
import { serverargumenter, servermiljo, tryggeOppstartsvalg } from "../app/regler.ts";
import { claudeMiljo, codexMiljo, kommandomiljo } from "../src/agenter/miljo.ts";
import { mcpKommando } from "../src/leverandorer/ekstern.ts";
import { iKoblingsmappen } from "../src/koblinger/index.ts";
import { byggStdioMiljo } from "../src/koblinger/mcp-klient.ts";
import { barnekommando } from "../src/filvisning/rastrer.ts";
import { kjorBarn } from "../src/figur/jobb.ts";
import { npmKommando, npmMiljo } from "../src/tale/talepakke.ts";
import { kjorProgram } from "../src/agenter/prosess.ts";
import { kjorProsess } from "../src/filvisning/konvertering.ts";
import { ollamamiljo } from "../src/ollama.ts";

const rot = path.resolve(import.meta.dirname, "..");
const krav = ["--no-global-search-paths", "--disable-sigusr1", "--openssl-config=" + path.join(rot, "kjoretid", "openssl.cnf")];

test("server, MCP, koblinger, PDF, figur og npm starter med de faste Node-valgene", async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-oppstart-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const prov = path.join(temp, "prove.cjs");
  fs.writeFileSync(prov, 'console.log(JSON.stringify({ok:true, valg:process.execArgv}));');
  const npmCli = path.join(temp, "npm-cli.js");
  fs.writeFileSync(npmCli, "");
  const npm = npmKommando(["ci"], { execPath: process.execPath, plattform: process.platform, env: { LEIV_NPM_CLI: npmCli } });
  for (const args of [serverargumenter(rot, []), mcpKommando().args, iKoblingsmappen("uv", []).argumenter, barnekommando().args, npm.argv]) {
    assert.deepEqual(args.slice(0, krav.length), krav);
  }
  assert.deepEqual((await kjorBarn([prov], null)).valg, krav);
  assert.ok(fs.statSync(path.join(rot, "kjoretid", "openssl.cnf")).isFile());

  // Bruk et lokalt prøveprogram for både npm og den ferdiginstallerte koblingen.
  const lasfil = path.join(temp, "las.json");
  const pakke = { dependencies: { prove: "1.0.0" } };
  fs.writeFileSync(lasfil, JSON.stringify({ packages: {
    "": pakke, "node_modules/prove": { bin: { prove: "start.cjs" }, resolved: "https://registry.npmjs.org/prove/-/prove-1.0.0.tgz", integrity: "sha512-" + "A".repeat(86) + "==" },
  } }));
  const spor = path.join(temp, "npm-valg.jsonl");
  const kode = [
    'const fs = require("node:fs");',
    'fs.appendFileSync(' + JSON.stringify(spor) + ', JSON.stringify(process.execArgv) + "\\n");',
    'if (process.argv[2] === "ci") { fs.mkdirSync("node_modules/prove", {recursive:true}); fs.copyFileSync(' + JSON.stringify(prov) + ', "node_modules/prove/start.cjs"); }',
  ].join("\n");
  fs.writeFileSync(npmCli, kode);
  const start = path.join(rot, "src", "koblinger", "pakker", "start-npm.mjs");
  const barn = spawnSync(process.execPath, nodeArgumenter([start, lasfil, path.join(temp, "cache"), npmCli]), { env: systemmiljo(process.env), encoding: "utf8" });
  assert.equal(barn.status, 0, barn.stderr);
  assert.deepEqual(fs.readFileSync(spor, "utf8").trim().split("\n").map(rad => JSON.parse(rad)), [krav, krav]);
  assert.deepEqual(JSON.parse(barn.stdout).valg, krav);
});

test("prosessene får renset miljø også når variabelnavn bruker ulike bokstaver", () => {
  const kilde = {
    LANG: "nb_NO", Node_Test: "prøve", OpEnSsl_Test: "prøve", ssl_cert_test: "prøve", DYLD_TEST: "prøve",
    LD_TEST: "prøve", UV_TEST: "prøve", NAPI_RS_TEST: "prøve", ELECTRON_RUN_AS_NODE: "1",
  };
  for (const env of [nodeMiljo(kilde), npmMiljo(kilde), servermiljo(kilde), systemmiljo(kilde),
    kommandomiljo(kilde, [], true), claudeMiljo({ tillatNokler: true }, kilde), codexMiljo({ tillatNokler: true }, kilde),
    byggStdioMiljo(kilde, kilde)]) {
    assert.equal(env.LANG, "nb_NO");
    for (const navn of Object.keys(kilde).filter(n => n !== "LANG")) assert.equal(env[navn], undefined, navn);
  }
  assert.deepEqual(systemmiljo({ LANG: "nb_NO", LEIV_TOKEN: "test", MIN_NOKKEL: "test" }), { LANG: "nb_NO" });
  const modeller = path.join(rot, "modeller");
  assert.deepEqual(ollamamiljo(undefined, { ...kilde, OLLAMA_MODELS: modeller, OLLAMA_HOST: "prøve", OLLAMA_NO_CLOUD: "0" }),
    { LANG: "nb_NO", OLLAMA_MODELS: modeller, OLLAMA_NO_CLOUD: "1" });
  assert.equal(ollamamiljo(undefined, { OLLAMA_MODELS: "." }).OLLAMA_MODELS, undefined);
  assert.equal(tryggeOppstartsvalg(() => false), true);
  for (const navn of ["use-mock-keychain", "mock-keychain", "password-store", "browser-subprocess-path", "inspect"]) {
    assert.equal(tryggeOppstartsvalg(valg => valg === navn), false);
  }
});

test("oppgitte miljøvalg renses helt frem til programmet starter", async () => {
  const env = { ...systemmiljo(process.env), OpEnSSL_LeivProve: "prøve", NODE_LeivProve: "prøve" };
  const args = ["-e", "console.log(JSON.stringify({valg:process.execArgv.slice(0,3), arvet:Object.keys(process.env).some(n=>n.endsWith('LeivProve'))}))"];
  const vanlig = await kjorProgram(process.execPath, args, { env, tidsgrenseMs: 10_000 });
  assert.equal(vanlig.kode, 0, vanlig.stderr);
  const linjer: string[] = [];
  await kjorProsess(process.execPath, args, { env, tidsgrenseMs: 10_000, linje: l => linjer.push(l) });
  for (const svar of [vanlig.stdout, linjer[0]]) assert.deepEqual(JSON.parse(svar), { valg: krav, arvet: false });
});

test("nøkkelring og lerret krever plattformpakken i Leivs installasjon", async t => {
  const { createRequire } = await import("node:module");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-plattform-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const fil = path.join(temp, "kjoretid", "plattform.cjs");
  fs.mkdirSync(path.dirname(fil));
  fs.copyFileSync(path.join(rot, "kjoretid", "plattform.cjs"), fil);
  const krev = createRequire(import.meta.url);
  const egen: typeof import("../kjoretid/plattform.cjs") = krev(fil);
  const moduler = path.join(temp, "node_modules", "@napi-rs");
  const lerret = path.join(moduler, "canvas");
  fs.mkdirSync(lerret, { recursive: true });
  fs.writeFileSync(path.join(lerret, "js-binding.js"), 'throw new Error("Mangler plattformmodul");');
  fs.writeFileSync(path.join(lerret, "index.js"), 'module.exports = require("./js-binding");');
  for (const [navn, last] of [["keyring", egen.lastNokkelring], ["canvas", egen.lastLerret]] as const) {
    assert.throws(last, { code: "MODULE_NOT_FOUND" });
    const mappe = path.join(moduler, navn + "-" + egen.plattformnavn());
    fs.mkdirSync(mappe);
    fs.writeFileSync(path.join(mappe, "index.js"), 'module.exports = { fraProvepakken: true };');
    assert.deepEqual(last(), { fraProvepakken: true });
  }
});
