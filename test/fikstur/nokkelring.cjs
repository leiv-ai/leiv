// Erstatter bare nøkkelringmodulen i testkjøringen. Barn som prøver kommandolinjen bruker samme, midlertidige testlager.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
// Testfilene kan importere stier før deres egen oppstartskode kjøres.
const temp = fs.realpathSync(os.tmpdir());
function erTestmappe(sti) {
  if (!sti || !path.isAbsolute(sti)) return false;
  let mappe = sti;
  while (!fs.existsSync(mappe)) {
    const over = path.dirname(mappe);
    if (mappe === over) return false;
    mappe = over;
  }
  const faktisk = path.join(fs.realpathSync(mappe), path.relative(mappe, sti));
  const rel = path.relative(temp, faktisk);
  return Boolean(rel && !rel.startsWith("..") && !path.isAbsolute(rel));
}
const testfil = /\.test\.[cm]?[jt]s$/.test(process.argv[1] || "");
const trengerProfil = !erTestmappe(process.env.LEIV_HJEM) || testfil;
if (trengerProfil || !erTestmappe(os.homedir())) {
  const rot = fs.mkdtempSync(path.join(temp, "leiv-testisolasjon-"));
  if (trengerProfil) {
    process.env.LEIV_HJEM = path.join(rot, ".leiv");
    fs.mkdirSync(process.env.LEIV_HJEM);
  }
  if (!erTestmappe(os.homedir()) || trengerProfil) {
    process.env.HOME = rot;
    process.env.USERPROFILE = rot;
  }
  process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));
}

// Brukervilkårene regnes som godtatt i testene (bare fra kildekoden, se src/vilkar.ts). Testene av selve sperren sletter
// variabelen.
if (process.env.LEIV_VILKAR === undefined) process.env.LEIV_VILKAR = "godtatt";

const { plattformnavn } = require("../../kjoretid/plattform.cjs");
const modulsti = require.resolve("@napi-rs/keyring-" + plattformnavn());
class Testoppforing {
  constructor(tjeneste, id) {
    if (tjeneste !== "no.leiv.app.nokkelhvelv" || !/^[0-9a-f-]{36}$/.test(id)) throw new Error("Ukjent testoppføring");
    const profil = fs.realpathSync(process.env.LEIV_HJEM);
    if (!erTestmappe(profil)) throw new Error("Nøkkelringprøven krever en midlertidig profil");
    this.fil = path.join(profil, `.test-ring-${id}`);
  }
  setSecret(nokkel) { fs.writeFileSync(this.fil, nokkel, { mode: 0o600, flag: "wx" }); }
  getSecret() { return fs.readFileSync(this.fil); }
}
const modul = new Module(modulsti);
modul.exports = { Entry: Testoppforing };
modul.loaded = true;
require.cache[modulsti] = modul;
const last = `--require=${JSON.stringify(__filename)}`;
if (!(process.env.NODE_OPTIONS || "").includes(__filename)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ""} ${last}`.trim();
