/** Kontrollerer Node og Electron i den pakkede appen før den grafiske røyktesten. */
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { FuseV1Options, getCurrentFuseWire } from "@electron/fuses";
import { FuseState } from "@electron/fuses/dist/constants.js";
import { NODE_VERSJON } from "./pakk-node.cjs";

/** Bare faste meldinger fra hovedprosessen kan følge en oppstartsfeil til byggeloggen. */
export function sisteOppstartsstatus(tekst) {
  const treff = tekst.match(/^(?:Venter på nøkkellageret|Nøkkellageret er klart|Oppstartsfeil: (?:programfiler|nøkkellager|tjeneste|nettsperre))\.$/gm);
  const hvelvsteg = tekst.match(/^Hvelvkontroll: (?:kontomappe|systemnøkkelring|modullasting|opprette postobjekt|lese nøkkelringpost|skrive nøkkelringpost|bekrefte nøkkelringpost|profillås|kontolås|tidligere profil|innpakking|lagring|lesekontroll)(?: \((?:tidsavbrudd|modulen mangler|biblioteket ble avvist|brukerbekreftelse utilgjengelig|tilgang avvist|nøkkelring mangler|nøkkelring utilgjengelig|operasjonen feilet)\))?\.$/gm);
  return [treff?.at(-1), hvelvsteg?.at(-1)].filter(Boolean).join(" ") || "Ingen oppstartsstatus er registrert.";
}

export function tidligElectronfeil(tekst) {
  if (/ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|Cannot find (?:module|package)|Unable to find Electron app/i.test(tekst)) return "Electron fant ikke en programmodul.";
  if (/ERR_DLOPEN_FAILED|Library not loaded|code signature .*not valid/i.test(tekst)) return "Electron kunne ikke laste et programbibliotek.";
  if (/Uncaught|JavaScript error occurred in the main process|SyntaxError|ReferenceError|TypeError/i.test(tekst)) return "Hovedprosessen meldte en JavaScript-feil.";
  return "";
}

export async function avsluttTestapp(app, avsluttet, beOmAvslutning, frist = 15_000) {
  // En macOS-dialog kan hindre selv mottaksbekreftelsen fra Browser.close.
  void Promise.resolve().then(beOmAvslutning).catch(() => {});
  let tid;
  try {
    const slutt = await Promise.race([avsluttet, new Promise(svar => { tid = setTimeout(() => svar(null), frist); })]);
    if (slutt === null) app.kill("SIGKILL");
    return slutt;
  } finally { clearTimeout(tid); }
}

export async function kontrollerPakke(program, { arkitektur, bareFuser = false } = {}) {
  const electron = path.resolve(program);
  // Les fusen direkte i den ferdige pakken.
  const fuser = await getCurrentFuseWire(electron);
  assert.equal(fuser[FuseV1Options.RunAsNode], FuseState.DISABLE, "RunAsNode skal være slått av i den pakkede appen");
  console.log("ok   RunAsNode er slått av");
  if (bareFuser) return;

  const ressurser = process.platform === "darwin"
    ? path.resolve(path.dirname(electron), "..", "Resources")
    : path.join(path.dirname(electron), "resources");
  const node = path.join(ressurser, "node", process.platform === "win32" ? "node.exe" : "node");
  const pakkerot = path.join(ressurser, "app.asar.unpacked");
  const { nodeArgumenter, nodeMiljo } = await import(pathToFileURL(path.join(pakkerot, "kjoretid", "node.mjs")).href);
  const plattform = path.join(pakkerot, "kjoretid", "plattform.cjs");
  const cli = path.join(pakkerot, "dist", "cli.js");
  const npm = path.join(ressurser, "npm", "bin", "npm-cli.js");

  const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-royk-node-"));
  try {
    const env = { ...nodeMiljo(process.env), LEIV_HJEM: hjem, LEIV_INGEN_SKALLMILJO: "1" };
    for (const nokkel of ["LEIV_URL", "LEIV_TOKEN"]) delete env[nokkel];
    const valg = { cwd: hjem, env, encoding: "utf8", timeout: 45_000, killSignal: "SIGKILL", windowsHide: true };
    const kjor = (argumenter, program = node) => execFileSync(program, nodeArgumenter(argumenter, pakkerot), valg).trim();

    const kjoretid = JSON.parse(kjor(["-p", "JSON.stringify({ versjon: process.versions.node, arkitektur: process.arch, electron: Boolean(process.versions.electron) })"]));
    assert.equal(kjoretid.versjon, NODE_VERSJON.replace(/^v/, ""));
    assert.equal(kjoretid.electron, false);
    if (arkitektur) assert.equal(kjoretid.arkitektur, arkitektur);
    console.log(`ok   Node ${kjoretid.versjon} (${kjoretid.arkitektur}) følger med`);

    if (process.platform === "darwin") {
      const taleprogram = path.join(ressurser, "tale", "leiv-tale");
      assert.equal(kjor(["-p", "process.versions.node"], taleprogram), kjoretid.versjon);
    }
    kjor(["-e", `
      const { lastLerret, lastNokkelring } = require(process.argv[1]);
      const assert = require('node:assert/strict');
      assert.equal(lastLerret().createCanvas(1, 1).width, 1);
      assert.equal(typeof lastNokkelring().Entry, 'function');
    `, plattform]);
    if (["darwin", "win32", "linux"].includes(process.platform)) {
      kjor(["-e", `
        const { AsyncEntry } = require(process.argv[1]).lastNokkelring();
        const { randomBytes, randomUUID } = require('node:crypto');
        const assert = require('node:assert/strict');
        async function kontroller() {
          const oppforing = new AsyncEntry('no.leiv.app.roykkontroll', randomUUID(), { linux: { store: 'secret-service' } });
          const prove = randomBytes(32);
          assert.equal(await oppforing.getSecret(), null);
          try {
            await oppforing.setSecret(prove);
            const lest = await oppforing.getSecret();
            assert.ok(lest && Buffer.from(lest).equals(prove));
          } finally {
            await oppforing.deleteCredential();
          }
        }
        kontroller().catch(() => { console.error('Prøven med systemets nøkkelring mislyktes.'); process.exitCode = 1; });`, plattform]);
      console.log("ok   Systemets nøkkelring kunne lagre, åpne og slette en tilfeldig testoppføring");
    }
    const versjon = kjor([cli, "versjon"]);
    assert.match(versjon, /^leiv /);
    console.log(`ok   ${versjon}`);

    const filvisning = JSON.parse(kjor([cli, "filvisning"]));
    assert.equal(filvisning.rastrering, true, "PDF-rastreringen virker");
    assert.deepEqual(filvisning.figurbarnet, { virker: true, tillatelser: true }, "figurbarnet bruker Nodes tillatelsesmodell");
    console.log("ok   PDF-rastrering og figurbarnet virker");

    const npmversjon = kjor([npm, "--version"]);
    assert.match(npmversjon, /^\d+\.\d+\.\d+$/);
    console.log(`ok   npm ${npmversjon} virker`);

    // MCP-serveren krever godtatte brukervilkår. Den midlertidige datamappen godtar dem slik en bruker gjør i terminalen.
    kjor([cli, "vilkar", "--godta"]);
    const mcp = JSON.parse(await new Promise((svar, feil) => {
      const barn = execFile(node, nodeArgumenter([cli, "mcp"], pakkerot), valg, (grunn, ut) => grunn ? feil(grunn) : svar(ut));
      barn.stdin.on("error", feil);
      // MCP avslutter når stdin lukkes. Hold den åpen til hele svaret er lest.
      const linjer = createInterface({ input: barn.stdout });
      linjer.once("line", () => barn.stdin.end());
      barn.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) + "\n");
    }));
    assert.equal(mcp.id, 1);
    assert.equal(mcp.result?.serverInfo?.name, "leiv");
    console.log("ok   MCP-serveren svarer med Node som følger med pakken");
  } finally {
    fs.rmSync(hjem, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [program, arkitektur, valg] = process.argv.slice(2);
  if (!program || (valg && valg !== "--bare-fuser")) {
    console.error("Bruk: node app/roykkontroll.mjs <programfil> [arkitektur] [--bare-fuser]");
    process.exitCode = 2;
  } else {
    await kontrollerPakke(program, { arkitektur, bareFuser: valg === "--bare-fuser" });
  }
}
