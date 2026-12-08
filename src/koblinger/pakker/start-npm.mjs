import { nodeArgumenter, nodeMiljo } from "../../../kjoretid/node.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [lasfil, cache, npmCli, ...argumenter] = process.argv.slice(2);

/** En feil i ett av stegene, med en kort kode som kan vises. Teksten fra npm og fs vises aldri, fordi den kan inneholde stier. */
class Stegfeil extends Error {
  constructor(steg, kode) {
    super(steg);
    this.steg = steg;
    this.kode = kode;
  }
}

const tryggKode = (kode) => typeof kode === "string" && /^[A-Z][A-Z0-9_]{1,39}$/.test(kode) ? kode : undefined;

/** Feilkoden npm skriver på stderr, for eksempel «npm error code E404» (npm 10 og nyere) eller «npm ERR! code E404». */
function npmKode(stderr) {
  return tryggKode(/^npm (?:error|ERR!) code (\S+)/m.exec(stderr)?.[1]);
}

const nettfeil = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ETIMEDOUT",
  "ESOCKETTIMEDOUT", "ERR_SOCKET_TIMEOUT", "ENETUNREACH", "EHOSTUNREACH", "ENETDOWN", "EPROTO", "EPIPE"]);
const sertifikatfeil = /^(?:SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|ERR_TLS_CERT_ALTNAME_INVALID)$/;

/** En kort norsk forklaring av en kjent feilkode, eller en tom tekst. */
function forklaring(kode) {
  if (!kode) return "";
  if (kode === "EALLOWREMOTE") return "npm-versjonen i Leiv avviste nedlastingen. Dette er en feil i Leiv, ikke noe du har gjort.";
  if (nettfeil.has(kode)) return "Leiv fikk ikke kontakt med npm-registeret (registry.npmjs.org). Sjekk internettforbindelsen og prøv å koble til på nytt.";
  if (sertifikatfeil.test(kode)) return "Sertifikatet fra npm-registeret ble ikke godtatt. Det skjer ofte på jobbnett med egen proxy.";
  if (kode === "E404") return "Fant ikke pakken i npm-registeret.";
  if (kode === "E401" || kode === "E403") return "npm-registeret nektet tilgang til pakken.";
  if (/^E5\d\d$/.test(kode)) return "npm-registeret svarte med en feil. Prøv å koble til på nytt om litt.";
  if (kode === "EINTEGRITY") return "Pakken stemte ikke med kontrollsummen, så den ble ikke installert.";
  if (kode === "ENOTCACHED") return "Pakken ble ikke hentet fra npm før installeringen.";
  if (kode === "ENOSPC") return "Det er ikke nok ledig plass på disken.";
  if (kode === "EACCES" || kode === "EROFS") return "Leiv har ikke skrivetilgang til mappen for koblingspakker.";
  if (kode === "EPERM" || kode === "EBUSY") return "En fil i mappen for koblingspakker var låst, ofte av et antivirusprogram. Prøv å koble til på nytt om litt.";
  if (kode === "ENOENT") return "En fil Leiv trenger, mangler.";
  return "";
}

/** Én linje til stderr som Koblinger viser under «Serveren skrev». */
function feilmelding(feil, navn) {
  const pakke = navn ? `koblingspakken ${navn}` : "koblingspakken";
  const kode = feil instanceof Stegfeil ? feil.kode : tryggKode(feil?.code);
  const steg = feil instanceof Stegfeil ? feil.steg : "klargjore";
  const hva = {
    las: "Pakkelåsen for koblingen er ugyldig. Dette er en feil i Leiv, ikke noe du har gjort.",
    klargjore: `Kunne ikke gjøre klar mappen til ${pakke}`,
    hente: `Kunne ikke hente ${pakke} fra npm`,
    installere: `Kunne ikke installere ${pakke}`,
    starte: `Kunne ikke starte programmet i ${pakke}`,
  }[steg];
  if (steg === "las") return hva;
  const grunn = forklaring(kode) || (steg === "hente" || steg === "installere" ? "npm sa ikke hvorfor." : "");
  return `${hva}${kode ? ` (${kode})` : ""}.${grunn ? " " + grunn : ""}`;
}

let barn;
let avsluttes = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => { avsluttes = true; barn?.kill(signal); });
}

function kjor(fil, argv, valg, samle) {
  return new Promise((resolve, reject) => {
    barn = spawn(fil, argv, { ...valg, shell: false, windowsHide: true });
    let stderr = "";
    barn.stderr?.setEncoding("utf8");
    barn.stderr?.on("data", (bit) => { if (samle) stderr = (stderr + bit).slice(-16_384); });
    barn.once("error", reject);
    barn.once("close", (kode) => { barn = undefined; resolve({ kode: kode ?? 1, stderr }); });
  });
}

let navn;
try {
  let las;
  let startfil;
  try {
    las = JSON.parse(fs.readFileSync(lasfil, "utf8"));
    [navn] = Object.keys(las.packages[""].dependencies);
    const [program] = Object.values(las.packages["node_modules/" + navn].bin);
    startfil = path.join(cache, "node_modules", navn, program);
  } catch {
    throw new Stegfeil("las");
  }
  // Rotoppføringen er installasjonens manifest. Den kan også angi en kontrollert feilretting i en underpakke.
  const pakke = las.packages[""];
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
      const npm = async (steg, valg) => {
        if (avsluttes) throw new Stegfeil(steg);
        const svar = await kjor(process.execPath, nodeArgumenter([npmCli, ...valg, ...felles]),
          { cwd: ny, env, stdio: ["ignore", "ignore", "pipe"] }, true)
          .catch((e) => { throw new Stegfeil(steg, tryggKode(e?.code)); });
        if (svar.kode !== 0 || avsluttes) throw new Stegfeil(steg, npmKode(svar.stderr));
      };
      const adresser = new Set();
      for (const [sti, pakke] of Object.entries(las.packages)) {
        if (!sti) continue;
        let opphav;
        try { opphav = new URL(pakke.resolved).origin; } catch { throw new Stegfeil("las"); }
        if (opphav !== "https://registry.npmjs.org" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(pakke.integrity)) {
          throw new Stegfeil("las");
        }
        adresser.add(pakke.resolved);
      }
      const filer = [...adresser];
      // Fra npm 12 avviser «cache add» adresser til pakkefiler med mindre allow-remote er slått på. Hver adresse
      // er alt kontrollert mot registeret og en sha512-sum over, og «npm ci» sjekker summen mot pakkelåsen.
      for (let i = 0; i < filer.length; i += 24) {
        await npm("hente", ["cache", "add", "--prefer-offline", "--allow-remote=all", ...filer.slice(i, i + 24)]);
      }
      await npm("installere", ["ci", "--offline"]);
      try { fs.renameSync(ny, cache); } catch (e) {
        if (!fs.existsSync(cache)) throw e;
      }
    } finally {
      fs.rmSync(ny, { recursive: true, force: true });
    }
  }
  if (!avsluttes) {
    if (!fs.existsSync(startfil)) throw new Stegfeil("starte", "ENOENT");
    const svar = await kjor(process.execPath, nodeArgumenter([startfil, ...argumenter]), { stdio: "inherit", env: nodeMiljo(process.env) })
      .catch((e) => { throw new Stegfeil("starte", tryggKode(e?.code)); });
    process.exitCode = svar.kode;
  }
} catch (e) {
  if (!avsluttes) console.error(feilmelding(e, navn));
  process.exitCode = 1;
}
