const fs = require("node:fs");
const path = require("node:path");
const { sign } = require("app-builder-lib/out/codeSign/macCodeSign");

// Bruk electron-builder sin vanlige signering, med egen identitet og egne rettigheter for Node-kjøretiden.
exports.default = async function signerMac(valg) {
  const ressurser = path.join(valg.app, "Contents", "Resources");
  const roller = new Map([
    [path.join(ressurser, "node", "node"), ["no.leiv.app.runtime", "node"]],
    [path.join(ressurser, "tale", "leiv-tale"), ["no.leiv.app.tale", "tale"]],
    [path.join(ressurser, "hvelv", "leiv-migrering"), ["no.leiv.app.node", "migrering"]],
  ]);
  for (const fil of roller.keys()) {
    if (!fs.statSync(fil).isFile()) throw new Error("Det mangler en hjelpeprosess i Mac-appen.");
  }
  const innstillinger = valg.optionsForFile;
  await sign({
    ...valg,
    optionsForFile(fil) {
      const standard = innstillinger(fil);
      const rolle = roller.get(fil);
      if (!rolle) return standard;
      return {
        ...standard,
        entitlements: path.join(__dirname, "..", "build", `entitlements.mac.${rolle[1]}.plist`),
        additionalArguments: [...standard.additionalArguments, "--identifier", rolle[0]],
      };
    },
  });
};
