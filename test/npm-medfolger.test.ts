/**
 * npm som følger med skrivebordsappen (Resources/npm, app/kopier-npm.cjs). Den brukes bare til talepakken, med
 * `npm ci --offline --ignore-scripts` og Leivs egen låsefil, så ingen mønstre fra brukeren, agenten eller nettet når glob
 * og minimatch i npm.
 * Bygget bruker de låste, oppdaterte pakkene i kopien av npm som følger med appen. Talepakkene kontrolleres med SHA-512
 * før npm får dem.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");
const krev = createRequire(import.meta.url);
const lesJson = (fil: string) => JSON.parse(fs.readFileSync(path.join(REPO, fil), "utf8"));
const versjon = (pakke: string) => lesJson(path.join("node_modules", ...pakke.split("/"), "package.json")).version as string;
const tall = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number);
const minst = (v: string, krav: string) => {
  const [a, b] = [tall(v), tall(krav)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
};

test("npm som følger med, er 12.2.3 eller nyere, og node_modules har den versjonen package.json sier", () => {
  const pin = lesJson("package.json").devDependencies.npm as string;
  assert.match(pin, /^\d+\.\d+\.\d+$/, "fast versjon, så bygget alltid får den samme");
  assert.ok(minst(pin, "12.2.3"), pin);
  assert.equal(versjon("npm"), pin);
  assert.equal(lesJson("package-lock.json").packages["node_modules/npm"].version, pin);
});

test("talepakken er det eneste npm brukes til, med npm ci --offline --ignore-scripts og pakker Leiv har kontrollert", async () => {
  const { npmArgumenter } = await import("../src/tale/talepakke.ts");
  assert.deepEqual(npmArgumenter("/x").slice(0, 1), ["ci"]);
  assert.ok(npmArgumenter("/x").includes("--ignore-scripts"));
  assert.ok(npmArgumenter("/x").includes("--offline"), "npm henter ingenting selv");
  assert.ok(npmArgumenter("/x").includes("--no-update-notifier"), "npm sjekker heller ikke etter nye utgaver");
  const kilde = fs.readFileSync(path.join(REPO, "src", "tale", "talepakke.ts"), "utf8");
  assert.match(kilde, /fs\.writeFileSync\(path\.join\(mappe, "package-lock\.json"\), JSON\.stringify\(lokalLasefil\(lasefil, tarballer\)/);
});

test("npm i den pakkede appen installerer med de oppdaterte pakkene", async () => {
  const { npmArgumenter } = await import("../src/tale/talepakke.ts");
  const { default: kopierNpm } = krev("../app/kopier-npm.cjs");
  const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-npm-pakke-")));
  try {
    await kopierNpm({ electronPlatformName: "linux", appOutDir: rot, packager: { projectDir: REPO } });
    const cli = path.join(rot, "resources", "npm", "bin", "npm-cli.js");
    const krevFraAppen = createRequire(cli);
    const tar = krevFraAppen("tar");
    const versjon = krevFraAppen("tar/package.json").version;
    assert.equal(lesJson("package.json").devDependencies["leiv-npm-tar"], `npm:tar@${versjon}`);
    assert.ok(minst(versjon, "8.1.0"));
    const krevFraGlob = createRequire(krevFraAppen.resolve("glob"));
    const krevFraMinimatch = createRequire(krevFraGlob.resolve("minimatch"));
    assert.equal(krevFraAppen("glob/package.json").version, "14.0.6");
    assert.equal(krevFraGlob("minimatch/package.json").version, "11.0.10");
    assert.equal(krevFraGlob("path-scurry/package.json").version, "3.0.3");
    assert.equal(krevFraMinimatch("@isaacs/nonrecursive-glob-match/package.json").version, "1.1.0");

    const pakke = { name: "leiv-taleprove", version: "1.0.0" };
    const kilde = path.join(rot, "pakke");
    fs.mkdirSync(path.join(kilde, "package"), { recursive: true });
    fs.writeFileSync(path.join(kilde, "package", "package.json"), JSON.stringify(pakke));
    const mappe = path.join(rot, "tale");
    fs.mkdirSync(mappe);
    const arkiv = path.join(mappe, "taleprove.tgz");
    await tar.create({ file: arkiv, cwd: kilde, gzip: true }, ["package"]);
    const integrity = `sha512-${createHash("sha512").update(fs.readFileSync(arkiv)).digest("base64")}`;
    const prosjekt = { name: "leiv-tale", private: true, dependencies: { [pakke.name]: pakke.version } };
    fs.writeFileSync(path.join(mappe, "package.json"), JSON.stringify(prosjekt));
    fs.writeFileSync(path.join(mappe, "package-lock.json"), JSON.stringify({
      name: prosjekt.name,
      lockfileVersion: 3,
      packages: {
        "": prosjekt,
        [`node_modules/${pakke.name}`]: { version: pakke.version, resolved: "file:taleprove.tgz", integrity },
      },
    }));
    const r = spawnSync(process.execPath, [cli, ...npmArgumenter(mappe), "--cache", path.join(rot, "cache")], {
      cwd: mappe,
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stderr);
    const installert = JSON.parse(fs.readFileSync(path.join(mappe, "node_modules", pakke.name, "package.json"), "utf8"));
    assert.deepEqual(installert, pakke);
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});
