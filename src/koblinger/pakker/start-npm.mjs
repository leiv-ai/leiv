import { nodeArgumenter, nodeMiljo } from "../../../kjoretid/node.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [lasfil, cache, npmCli, ...argumenter] = process.argv.slice(2);
const las = JSON.parse(fs.readFileSync(lasfil, "utf8"));
// Rotoppføringen er installasjonens manifest. Den kan også angi en kontrollert feilretting i en underpakke.
const pakke = las.packages[""];
const [navn] = Object.keys(pakke.dependencies);
const [program] = Object.values(las.packages["node_modules/" + navn].bin);
const startfil = path.join(cache, "node_modules", navn, program);

let barn;
let avsluttes = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => { avsluttes = true; barn?.kill(signal); });
}

function kjor(fil, argv, valg) {
  return new Promise((resolve, reject) => {
    barn = spawn(fil, argv, { ...valg, shell: false, windowsHide: true });
    barn.once("error", reject);
    barn.once("close", (kode) => { barn = undefined; resolve(kode ?? 1); });
  });
}

try {
  if (!fs.existsSync(cache)) {
    fs.mkdirSync(path.dirname(cache), { recursive: true, mode: 0o700 });
    const ny = fs.mkdtempSync(path.join(path.dirname(cache), "klargjor-"));
    try {
      fs.copyFileSync(lasfil, path.join(ny, "package-lock.json"));
      fs.writeFileSync(path.join(ny, "package.json"), JSON.stringify(pakke));
      // Installeringen trenger pakkeregisteret, uten passordene til koblingen eller en lokal npmrc.
      const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: ny,
        USERPROFILE: ny, TMPDIR: os.tmpdir(), TEMP: os.tmpdir(), TMP: os.tmpdir() };
      const tom = path.join(ny, "tom-npmrc");
      fs.writeFileSync(tom, "");
      const felles = ["--ignore-scripts", "--no-audit", "--no-fund",
        "--userconfig", tom, "--globalconfig", path.join(ny, "global-npmrc"),
        "--cache", path.join(path.dirname(cache), "npm-buffer")];
      const npm = (valg) => kjor(process.execPath, nodeArgumenter([npmCli, ...valg, ...felles]),
        { cwd: ny, env, stdio: ["ignore", "ignore", "ignore"] });
      const adresser = new Set();
      for (const [sti, pakke] of Object.entries(las.packages)) {
        if (!sti) continue;
        if (new URL(pakke.resolved).origin !== "https://registry.npmjs.org" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(pakke.integrity)) {
          throw new Error("Ugyldig pakkelås.");
        }
        adresser.add(pakke.resolved);
      }
      const filer = [...adresser];
      for (let i = 0; i < filer.length; i += 24) {
        if (avsluttes || await npm(["cache", "add", "--prefer-offline", ...filer.slice(i, i + 24)]) !== 0) {
          throw new Error("Kunne ikke hente pakkene.");
        }
      }
      const kode = avsluttes ? 1 : await npm(["ci", "--offline"]);
      if (kode !== 0 || avsluttes) throw new Error("Kunne ikke installere den kontrollerte pakken.");
      try { fs.renameSync(ny, cache); } catch (e) {
        if (!fs.existsSync(cache)) throw e;
      }
    } finally {
      fs.rmSync(ny, { recursive: true, force: true });
    }
  }
  if (!avsluttes) process.exitCode = await kjor(process.execPath, nodeArgumenter([startfil, ...argumenter]), { stdio: "inherit", env: nodeMiljo(process.env) });
} catch {
  console.error("Kunne ikke starte den kontrollerte koblingen. Prøv å koble til på nytt.");
  process.exitCode = 1;
}
