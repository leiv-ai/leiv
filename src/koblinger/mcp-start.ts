/**
 * Startprogrammet for MCP-servere som Claude Code og Codex starter for koblingene.
 *
 * Claude Code og Codex starter MCP-serverne i arbeidsmappen til agenten. npx, uvx og mange servere leser innstillinger
 * fra mappen de startes i (for eksempel .npmrc og .env), og en arbeidsmappe kan inneholde filer fra andre. Programmet
 * bytter derfor til Leivs faste mappe for koblingene (se `KOBLINGSMAPPE` i ./index.ts) før det starter serveren, slik
 * Leivs egne tilkoblinger gjør.
 *
 * Bruk: <node> mcp-start.js <mappe> <kommando> [argumenter …]
 *
 * Programmet slår opp kommandoen i PATH uten å se i arbeidsmappen (også på Windows), sender stdin, stdout og stderr
 * rett videre og avslutter med samme kode som serveren. Serveren får samme miljø som når Leiv starter den selv.
 */
import fs from "node:fs";
import path from "node:path";
import { startProgram } from "../agenter/prosess.js";
import { programIPath } from "../systemprogram.js";
import { relativeStier, relativStiVedStart } from "./relativ-sti.js";
import { byggStdioMiljo } from "./mcp-klient.js";

/** Miljøvariabelen med navnene på koblingens egne variabler, skilt med komma. */
const EGNE_MILJO = "LEIV_MCP_EGNE_MILJO";

const [mappe, kommando, ...argumenter] = process.argv.slice(2);
if (!mappe || !path.isAbsolute(mappe) || !kommando) {
  process.stderr.write("Bruk: mcp-start <mappe> <kommando> [argumenter …]\n");
  process.exit(2);
}

// En relativ sti ville bli løst opp i mappen for koblingene, ikke der brukeren mente. Si fra i stedet for å starte feil fil.
const relativ = relativeStier(kommando, argumenter)[0];
if (relativ) {
  process.stderr.write(`${relativStiVedStart(relativ, mappe)}\n`);
  process.exit(2);
}

try {
  fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  process.chdir(mappe);
} catch (e) {
  process.stderr.write(`Kunne ikke bytte til mappen for koblingene (${mappe}): ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
}

// Serveren får samme miljø som når Leiv starter den selv: hvitelisten i `byggStdioMiljo` pluss koblingens egne variabler,
// som Leiv navngir i LEIV_MCP_EGNE_MILJO (se `iKoblingsmappen`). Resten av agentens miljø (for eksempel nøkler for
// kommandolinjeverktøy) følger ikke med. ELECTRON_RUN_AS_NODE gjelder bare dette programmet, ikke serveren.
const egne: Record<string, string> = {};
for (const navn of (process.env[EGNE_MILJO] ?? "").split(",")) {
  const verdi = navn ? process.env[navn] : undefined;
  if (verdi !== undefined && navn !== EGNE_MILJO && navn !== "ELECTRON_RUN_AS_NODE") egne[navn] = verdi;
}
const miljo: NodeJS.ProcessEnv = byggStdioMiljo(egne, process.env);
const fil = programIPath(kommando, miljo);
if (!fil) {
  process.stderr.write(`Fant ikke ${kommando} i PATH.\n`);
  process.exit(127);
}

const barn = startProgram(fil, argumenter, {
  cwd: mappe,
  env: process.platform === "win32" ? { ...miljo, NoDefaultCurrentDirectoryInExePath: "1" } : miljo,
  stdio: "inherit",
});
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, () => {
    try {
      barn.kill(signal);
    } catch {}
  });
}
barn.on("error", (e) => {
  process.stderr.write(`Kunne ikke starte ${kommando}: ${e.message}\n`);
  process.exit(1);
});
barn.on("exit", (kode, signal) => process.exit(kode ?? (signal ? 1 : 0)));
