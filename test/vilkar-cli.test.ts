/**
 * «leiv vilkar» og sperren i kommandolinjen: kommandoene som kan sende data ut, kjøre agenten eller laste ned noe, stopper
 * med kode 1 til brukervilkårene er godtatt. «leiv vilkar --godta» godtar gjeldende versjon.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vilkar-cli-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(path.join(rot, "arbeid"));
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: path.join(rot, "arbeid") }));
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const CLI = path.join(import.meta.dirname, "..", "src", "cli.ts");
const v = await import("../src/vilkar.ts");

function kjor(...args: string[]) {
  // Tom, ikke slettet: testfiksturen (som barnet også laster) setter variabelen bare når den mangler.
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: rot, USERPROFILE: rot, LEIV_HJEM: hjem, OLLAMA_HOST: "127.0.0.1:9", LEIV_VILKAR: "" };
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], { env, encoding: "utf8", timeout: 30_000, input: "" });
}

test("kreverVilkar: kommandoene som kan sende data ut, kjøre agenten eller laste ned noe", () => {
  for (const [k, r] of [["kjor", ["x"]], ["mcp", []], ["vask", []], ["oppstart", []], ["koblinger", ["test"]], ["lov", ["oppdater"]], ["autostart", ["på"]]] as const) {
    assert.equal(v.kreverVilkar(k, r), true, `${k} ${r.join(" ")}`);
  }
  for (const [k, r] of [["start", []], ["tjeneste", []], ["vilkar", []], ["koblinger", []], ["lov", ["vis", "forvaltningsloven", "24"]], ["lov", ["sok", "innsyn"]], ["autostart", ["av"]], ["autostart", []], ["planlagte", []], ["modeller", []], ["ferdigheter", []], ["filvisning", []], ["versjon", []], ["hjelp", []]] as const) {
    assert.equal(v.kreverVilkar(k, r), false, `${k} ${r.join(" ")}`);
  }
});

test("kreverVilkar: «mcp» startet av Leiv for en tur (LEIV_URL) går gjennom Leiv-serveren, som har sin egen sperre", () => {
  assert.equal(v.kreverVilkar("mcp", [], {}), true);
  assert.equal(v.kreverVilkar("mcp", [], { LEIV_URL: "http://127.0.0.1:4790" }), false);
});

test("kommandoene stopper med kode 1 til vilkårene er godtatt, og «leiv vilkar --godta» godtar dem", { timeout: 240_000 }, () => {
  for (const args of [["kjor", "Lag et sammendrag"], ["mcp"], ["vask", "-"], ["koblinger", "test"], ["oppstart"], ["lov", "oppdater"], ["autostart", "på"]]) {
    const r = kjor(...args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.equal(r.stderr.trim(), v.VILKAR_CLI, args.join(" "));
    assert.doesNotMatch(r.stdout, /Leiv kjører/);
  }

  const hjelp = kjor("--help");
  assert.equal(hjelp.status, 0);
  assert.match(hjelp.stdout, /vilkar --godta/);

  const les = kjor("vilkar");
  assert.equal(les.status, 0, les.stderr);
  assert.ok(les.stdout.startsWith(v.lesVilkar().trimEnd()), "vilkårene skrives først");
  assert.match(les.stdout, /Du har ikke godtatt disse vilkårene/);
  assert.match(les.stdout, /18 år eller eldre/);

  const godta = kjor("vilkar", "--godta");
  assert.equal(godta.status, 0, godta.stderr);
  assert.match(godta.stdout, /Du har godtatt brukervilkårene for Leiv/);
  assert.match(godta.stdout, /18 år eller eldre og har lest vilkårene/);
  const konfig = JSON.parse(fs.readFileSync(path.join(hjem, "konfig.json"), "utf8"));
  assert.equal(konfig.vilkar.versjon, v.VILKAR_VERSJON);

  assert.match(kjor("vilkar").stdout, /Du godtok disse vilkårene/);
  assert.match(kjor("vilkar", "--godta").stdout, /allerede godtatt/);

  // Etter godkjenningen kommer «kjor» forbi sperren (og stopper her fordi ingen modell er satt opp).
  const etter = kjor("kjor", "Lag et sammendrag");
  assert.doesNotMatch(etter.stderr, new RegExp(v.VILKAR_CLI.slice(0, 40)));
});
