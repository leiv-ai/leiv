const fs = require("node:fs");
const path = require("node:path");
const { default: kopierNpm } = require("./kopier-npm.cjs");
const { pakkNode } = require("./pakk-node.cjs");

exports.default = async function etterPakking(ctx) {
  const ressurser = ctx.electronPlatformName === "darwin"
    ? path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : path.join(ctx.appOutDir, "resources");
  const prosjekt = ctx.packager.projectDir;
  const vedlegg = "vendor/lisenser";
  const filer = fs.readdirSync(path.join(prosjekt, vedlegg), { recursive: true, withFileTypes: true })
    .filter((fil) => fil.isFile())
    .map((fil) => path.relative(prosjekt, path.join(fil.parentPath, fil.name)));
  if (!filer.length) throw new Error("Lisensvedleggene mangler i prosjektet.");
  for (const sti of ["LICENSE", "THIRD_PARTY_NOTICES.md", "ui/src/assets/leverandorer/KILDER.md", ...filer]) {
    const pakket = fs.readFileSync(path.join(ressurser, "app.asar.unpacked", sti));
    if (!pakket.equals(fs.readFileSync(path.join(prosjekt, sti)))) {
      throw new Error(`Lisensfilen i appen avviker fra kilden: ${sti}`);
    }
  }
  await pakkNode(ctx, ressurser);
  await kopierNpm(ctx);
};
