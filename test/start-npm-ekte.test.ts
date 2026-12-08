/**
 * start-npm.mjs med den ekte npm-en som følger med appen (node_modules/npm, samme versjon som kopieres til
 * Resources/npm). En falsk npm fanger ikke endringer i npm sine standardvalg, slik som at npm 12 avviser
 * «cache add <adresse>» uten allow-remote.
 *
 * Testen trenger ikke nett. En liten omdirigering foran npm sender adressene i pakkelåsen til en lokal tjener,
 * mens alle valgene fra start-npm.mjs går uendret videre til npm.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nodeArgumenter, systemmiljo } from "../kjoretid/node.mjs";

const rot = path.resolve(import.meta.dirname, "..");
const ektenpm = path.join(rot, "node_modules", "npm", "bin", "npm-cli.js");
const start = path.join(rot, "src", "koblinger", "pakker", "start-npm.mjs");
const REGISTER = "https://registry.npmjs.org";
const versjon: string = JSON.parse(fs.readFileSync(path.join(rot, "node_modules", "npm", "package.json"), "utf8")).version;
const appensVersjon: string = JSON.parse(fs.readFileSync(path.join(rot, "package.json"), "utf8")).devDependencies.npm;

/** Lager en liten pakke med `npm pack` og returnerer fila og sha512-summen. */
function lagPakke(temp: string): { fil: string; integritet: string } {
  const kilde = path.join(temp, "kilde");
  fs.mkdirSync(kilde);
  fs.writeFileSync(path.join(kilde, "package.json"), JSON.stringify({
    name: "leiv-prove", version: "1.0.0", bin: { "leiv-prove": "start.cjs" },
  }));
  fs.writeFileSync(path.join(kilde, "start.cjs"), "console.log(JSON.stringify({ startet: true, argumenter: process.argv.slice(2) }));\n");
  const ut = path.join(temp, "pakket");
  fs.mkdirSync(ut);
  const tom = path.join(temp, "tom-npmrc");
  fs.writeFileSync(tom, "");
  const pakk = spawnSync(process.execPath, [ektenpm, "pack", "--pack-destination", ut, "--ignore-scripts",
    "--userconfig", tom, "--cache", path.join(temp, "pakk-buffer")], { cwd: kilde, env: systemmiljo(process.env), encoding: "utf8" });
  assert.equal(pakk.status, 0, pakk.stderr);
  const fil = path.join(ut, "leiv-prove-1.0.0.tgz");
  const integritet = "sha512-" + crypto.createHash("sha512").update(fs.readFileSync(fil)).digest("base64");
  return { fil, integritet };
}

async function kjorStart(argv: string[]): Promise<{ kode: number | null; stdout: string; stderr: string }> {
  const barn = spawn(process.execPath, nodeArgumenter([start, ...argv]), { env: systemmiljo(process.env), stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  barn.stdout.on("data", (b) => { stdout += b; });
  barn.stderr.on("data", (b) => { stderr += b; });
  const kode = await new Promise<number | null>((resolve) => barn.once("close", resolve));
  return { kode, stdout, stderr };
}

test("start-npm.mjs henter, installerer og starter en pakke med npm-en som følger med appen", { timeout: 120_000 }, async (t) => {
  assert.equal(versjon, appensVersjon, "node_modules/npm må være samme versjon som appen har med seg");
  // Mappen har mellomrom i navnet, slik som «Application Support» på Mac.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "leiv start npm "));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const { fil, integritet } = lagPakke(temp);
  const adressesti = "/leiv-prove/-/leiv-prove-1.0.0.tgz";

  let svar404 = false;
  const foresporsler: string[] = [];
  const tjener = http.createServer((req, res) => {
    foresporsler.push(req.url ?? "");
    if (req.url === adressesti && !svar404) {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(fs.readFileSync(fil));
    } else {
      res.writeHead(404, { "content-type": "application/json" });
      res.end("{}");
    }
  });
  await new Promise<void>((resolve) => tjener.listen(0, "127.0.0.1", resolve));
  t.after(() => tjener.close());
  const lokal = `http://127.0.0.1:${(tjener.address() as AddressInfo).port}`;

  const spor = path.join(temp, "npm-argumenter.jsonl");
  const omdirigering = path.join(temp, "npm-cli.js");
  fs.writeFileSync(omdirigering, [
    'const fs = require("node:fs");',
    `fs.appendFileSync(${JSON.stringify(spor)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    `const argv = process.argv.slice(2).map((a) => a.startsWith(${JSON.stringify(REGISTER + "/")}) ? ${JSON.stringify(lokal)} + a.slice(${REGISTER.length}) : a);`,
    `process.argv = [process.argv[0], ${JSON.stringify(ektenpm)}, ...argv];`,
    `require(${JSON.stringify(ektenpm)});`,
  ].join("\n"));

  const lasfil = path.join(temp, "npm-las.json");
  fs.writeFileSync(lasfil, JSON.stringify({
    name: "leiv-kobling-prove", version: "1.0.0", lockfileVersion: 3, requires: true,
    packages: {
      "": { name: "leiv-kobling-prove", version: "1.0.0", dependencies: { "leiv-prove": "1.0.0" } },
      "node_modules/leiv-prove": { version: "1.0.0", resolved: REGISTER + adressesti, integrity: integritet, bin: { "leiv-prove": "start.cjs" } },
    },
  }));

  // Første gang svarer tjeneren 404. Meldingen skal si hvilket steg som feilet og koden fra npm, uten stier.
  svar404 = true;
  const mappe = path.join(temp, "Application Support", "koblingspakker");
  const feil = await kjorStart([lasfil, path.join(mappe, "feil"), omdirigering]);
  assert.equal(feil.kode, 1);
  assert.equal(feil.stdout, "");
  assert.equal(feil.stderr.trim(), "Kunne ikke hente koblingspakken leiv-prove fra npm (E404). Fant ikke pakken i npm-registeret.");
  assert.ok(!feil.stderr.includes(temp) && !feil.stderr.includes(os.homedir()));
  assert.ok(!fs.existsSync(path.join(mappe, "feil")));

  svar404 = false;
  fs.writeFileSync(spor, "");
  const cache = path.join(mappe, "ok");
  const ok = await kjorStart([lasfil, cache, omdirigering, "--headless"]);
  assert.equal(ok.kode, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { startet: true, argumenter: ["--headless"] });
  assert.ok(fs.existsSync(path.join(cache, "node_modules", "leiv-prove", "start.cjs")));
  const kall = fs.readFileSync(spor, "utf8").trim().split("\n").map((rad) => JSON.parse(rad) as string[]);
  assert.deepEqual(kall.map((a) => a.slice(0, 2)), [["cache", "add"], ["ci", "--offline"]]);
  assert.ok(kall[0].includes(REGISTER + adressesti));
  assert.ok(foresporsler.includes(adressesti));

  // Neste oppstart bruker den ferdige mappen og kjører ikke npm igjen.
  fs.writeFileSync(spor, "");
  const igjen = await kjorStart([lasfil, cache, omdirigering]);
  assert.equal(igjen.kode, 0, igjen.stderr);
  assert.equal(fs.readFileSync(spor, "utf8"), "");
});

test("start-npm.mjs sier fra om ugyldig pakkelås og manglende startfil uten å vise stier", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-start-npm-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const lasfil = path.join(temp, "npm-las.json");
  fs.writeFileSync(lasfil, JSON.stringify({ packages: {
    "": { dependencies: { "leiv-prove": "1.0.0" } },
    "node_modules/leiv-prove": { bin: { "leiv-prove": "start.cjs" }, resolved: "https://example.com/leiv-prove-1.0.0.tgz", integrity: "sha512-" + "A".repeat(86) + "==" },
  } }));
  const ugyldig = await kjorStart([lasfil, path.join(temp, "cache"), ektenpm]);
  assert.equal(ugyldig.kode, 1);
  assert.equal(ugyldig.stderr.trim(), "Pakkelåsen for koblingen er ugyldig. Dette er en feil i Leiv, ikke noe du har gjort.");

  // En ferdig mappe der startfila mangler, gir en egen melding.
  fs.writeFileSync(lasfil, JSON.stringify({ packages: {
    "": { dependencies: { "leiv-prove": "1.0.0" } },
    "node_modules/leiv-prove": { bin: { "leiv-prove": "start.cjs" }, resolved: REGISTER + "/leiv-prove/-/leiv-prove-1.0.0.tgz", integrity: "sha512-" + "A".repeat(86) + "==" },
  } }));
  const cache = path.join(temp, "ferdig");
  fs.mkdirSync(cache);
  const uten = await kjorStart([lasfil, cache, ektenpm]);
  assert.equal(uten.kode, 1);
  assert.equal(uten.stderr.trim(), "Kunne ikke starte programmet i koblingspakken leiv-prove (ENOENT). En fil Leiv trenger, mangler.");
});
