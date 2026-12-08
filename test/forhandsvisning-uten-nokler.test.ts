/**
 * Forhåndsvisningen av PDF-er (forhandsvis_fil og panelet) gir ikke nøklene Leiv forvalter videre: pdftotext (teksten per
 * side) og PDF-tegneren (pdf.js i en egen prosess) leser dokumenter fra andre, og får det samme rensede miljøet som
 * kommandoer Leiv kjører (`kommandomiljo`): uten nøklene til API-tilbyderne, nøklene til egne modeller (`apiNokkelEnv`) og
 * LEIV_TOKEN. Miljøet fanges der barneprosessene startes (spawn og execFile). Mot de ekte modulene. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import util from "node:util";
import { syncBuiltinESMExports } from "node:module";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-forhandsvisning-miljo-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_RASTRERING;

const HEMMELIGE: Record<string, string> = {
  OPENAI_API_KEY: "sk-openai-HEMMELIG-1",
  ANTHROPIC_API_KEY: "sk-ant-HEMMELIG-2",
  GEMINI_API_KEY: "HEMMELIG-4",
  MIN_LLM_NOKKEL: "egen-modell-HEMMELIG-7",
  LEIV_TOKEN: "leiv-HEMMELIG-8",
};
Object.assign(process.env, HEMMELIGE, { GITHUB_TOKEN: "gh-beholdes" });

/* ---------- Fang miljøet til barneprosessene ---------- */

const startet: { fil: string; env: NodeJS.ProcessEnv }[] = [];
const miljoFra = (args: unknown[]): NodeJS.ProcessEnv => {
  const valg = args.find((a) => a && typeof a === "object" && !Array.isArray(a)) as { env?: NodeJS.ProcessEnv } | undefined;
  return valg?.env ?? process.env;
};
const ektSpawn = cp.spawn;
const ektExecFile = cp.execFile;
cp.spawn = function (fil: string, ...args: unknown[]) {
  startet.push({ fil, env: miljoFra(args) });
  return (ektSpawn as (...a: unknown[]) => cp.ChildProcess)(fil, ...args);
} as typeof cp.spawn;
const execFile = function (fil: string, ...args: unknown[]) {
  startet.push({ fil, env: miljoFra(args) });
  return (ektExecFile as (...a: unknown[]) => cp.ChildProcess)(fil, ...args);
};
// promisify(execFile) i modulene bruker den egne løftefunksjonen til execFile ({ stdout, stderr }).
const ektLofte = (ektExecFile as unknown as Record<symbol, (...a: unknown[]) => unknown>)[util.promisify.custom]!;
(execFile as unknown as Record<symbol, unknown>)[util.promisify.custom] = (fil: string, ...args: unknown[]) => {
  startet.push({ fil, env: miljoFra(args) });
  return ektLofte(fil, ...args);
};
cp.execFile = execFile as typeof cp.execFile;
syncBuiltinESMExports();

const { oppdaterKonfig } = await import("../src/konfig.ts");
oppdaterKonfig((k) => {
  k.modeller = [{ id: "egen", navn: "Egen modell", type: "openai-kompatibel", modell: "m", baseUrl: "https://llm.eksempel.no/v1", apiNokkelEnv: "MIN_LLM_NOKKEL" }];
});
const { forhandsvisForAgent } = await import("../src/filvisning/forhandsvis.ts");
const { rastreringVirker } = await import("../src/filvisning/rastrer.ts");

after(() => {
  cp.spawn = ektSpawn;
  cp.execFile = ektExecFile;
  syncBuiltinESMExports();
  fs.rmSync(rot, { recursive: true, force: true });
});

const HAR_PDFTOTEXT = cp.spawnSync("pdftotext", ["-v"]).error === undefined;

test("forhandsvis_fil på en PDF: pdftotext og PDF-tegneren får ikke nøklene, og forhåndsvisningen virker", { skip: !HAR_PDFTOTEXT && "pdftotext finnes ikke" }, async () => {
  fs.copyFileSync(path.join(import.meta.dirname, "fixtures", "filvisning", "brownsk_bevegelse.pdf"), path.join(arbeid, "rapport.pdf"));
  const kanTegne = await rastreringVirker();
  startet.length = 0;
  const r = await forhandsvisForAgent(arbeid, "rapport.pdf");

  const pdftotext = startet.filter((s) => path.basename(s.fil) === "pdftotext");
  const tegner = startet.filter((s) => s.fil === process.execPath);
  assert.ok(pdftotext.length > 0, "pdftotext ble startet");
  if (kanTegne) assert.ok(tegner.length > 0, "PDF-tegneren ble startet");
  for (const s of [...pdftotext, ...tegner]) {
    for (const [navn, verdi] of Object.entries(HEMMELIGE)) {
      assert.ok(!Object.values(s.env).includes(verdi), `${path.basename(s.fil)} skal ikke få ${navn}`);
    }
    assert.equal(s.env.GITHUB_TOKEN, undefined, "andre nøkler i miljøet fjernes også, som for kommandoer");
  }
  // Forhåndsvisningen virker som før: antallet sider og teksten per side, og bilder når PDF-tegneren virker.
  assert.match(r.tekst, /^rapport\.pdf: \d+ sider?/);
  assert.match(r.tekst, /Side 1:/);
  if (kanTegne) assert.ok(r.bilder.length > 0, "bilder av sidene");
});
