// afterPack for electron-builder: legger npm (med sine egne node_modules) i Resources/npm i den pakkede appen.
// Talepakken installeres med den, kjørt av den pakkede Node-kjøretiden (LEIV_NPM_CLI, se app/main.ts og src/tale/talepakke.ts).
// extraResources og asarUnpack tar ikke med node_modules, så npm ville manglet graceful-fs og resten.
const fs = require("node:fs");
const path = require("node:path");

// Rettelsene gjelder bare den pakkede kopien av npm. De to nye avhengighetene ligger under sine egne pakker.
const MONSTERPAKKER = [
  { alias: "leiv-npm-glob", navn: "glob", versjon: "14.0.6", mappe: "glob" },
  { alias: "leiv-npm-minimatch", navn: "minimatch", versjon: "11.0.10", mappe: "minimatch" },
  { alias: "leiv-npm-path-scurry", navn: "path-scurry", versjon: "3.0.3", mappe: "glob/node_modules/path-scurry" },
  { alias: "leiv-npm-nonrecursive-glob-match", navn: "@isaacs/nonrecursive-glob-match", versjon: "1.1.0", mappe: "minimatch/node_modules/@isaacs/nonrecursive-glob-match" },
];

/** Pakkene i npm som bygget bytter ut i kopien til appen: arkivleseren og mønsterpakkene. */
exports.BYTTES_I_KOPIEN = ["tar", ...MONSTERPAKKER.map((p) => p.navn)];

exports.default = async function kopierNpm(ctx) {
  const ressurser =
    ctx.electronPlatformName === "darwin" || ctx.electronPlatformName === "mas"
      ? path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(ctx.appOutDir, "resources");
  const prosjekt = ctx.packager.projectDir;
  const kilde = path.join(prosjekt, "node_modules", "npm");
  if (!fs.existsSync(path.join(kilde, "bin", "npm-cli.js"))) throw new Error(`Fant ikke npm i ${kilde}. Kjør «npm ci» først.`);
  const mal = path.join(ressurser, "npm");
  fs.rmSync(mal, { recursive: true, force: true });
  // Uten node_modules/.bin: der ligger bare lenker til programmene i pakkene. cpSync med dereference lager dem som lenker
  // til den absolutte stien i byggemappen, og codesign godtar ikke lenker ut av appen («invalid destination for symbolic
  // link in bundle»). npm-cli.js bruker dem ikke.
  fs.cpSync(kilde, mal, { recursive: true, dereference: true, filter: (fra) => path.basename(fra) !== ".bin" });
  brukOppdatertArkivleser(prosjekt, mal);
  brukOppdaterteMonsterpakker(prosjekt, mal);
  // Dokumentasjon og man-sider trengs ikke i appen.
  for (const unodig of ["docs", "man"]) fs.rmSync(path.join(mal, unodig), { recursive: true, force: true });
  const lenker = finnLenker(mal);
  if (lenker.length) throw new Error(`Symbolske lenker i ${mal} (codesign godtar dem ikke):\n${lenker.slice(0, 10).join("\n")}`);
};

/** Kopier bare de låste pakkene, med avhengigheter plassert der npm vil slå dem opp. */
function brukOppdaterteMonsterpakker(prosjekt, npmMappe) {
  const { devDependencies } = JSON.parse(fs.readFileSync(path.join(prosjekt, "package.json"), "utf8"));
  const { packages } = JSON.parse(fs.readFileSync(path.join(prosjekt, "package-lock.json"), "utf8"));
  for (const { alias, navn, versjon, mappe } of MONSTERPAKKER) {
    const kilde = path.join(prosjekt, "node_modules", alias);
    const installert = JSON.parse(fs.readFileSync(path.join(kilde, "package.json"), "utf8"));
    const laast = packages[`node_modules/${alias}`];
    if (devDependencies[alias] !== `npm:${navn}@${versjon}` ||
        installert.name !== navn || installert.version !== versjon ||
        laast?.name !== navn || laast.version !== versjon || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(laast.integrity ?? "")) {
      throw new Error(`${navn} stemmer ikke med den låste npm-pakken. Kjør «npm ci» og kontroller versjonen før du pakker Leiv.`);
    }
    const mal = path.join(npmMappe, "node_modules", mappe);
    fs.rmSync(mal, { recursive: true, force: true });
    fs.cpSync(kilde, mal, {
      recursive: true,
      dereference: true,
      // Kopier avhengighetene hver for seg, slik at plasseringen ikke avhenger av hvordan npm ci ordner byggemappen.
      filter: (fra) => fra !== path.join(kilde, "node_modules"),
    });
  }
}

/** npm bruker fortsatt det gamle strømgrensesnittet. Den pakkede kopien bruker den nye arkivleseren ved installasjon. */
function brukOppdatertArkivleser(prosjekt, npmMappe) {
  const kilde = path.join(prosjekt, "node_modules", "leiv-npm-tar");
  const { name, version } = JSON.parse(fs.readFileSync(path.join(kilde, "package.json"), "utf8"));
  const { devDependencies } = JSON.parse(fs.readFileSync(path.join(prosjekt, "package.json"), "utf8"));
  const npmVersjon = JSON.parse(fs.readFileSync(path.join(npmMappe, "package.json"), "utf8")).version;
  if (npmVersjon !== "12.2.3" || name !== "tar" || version !== "8.1.0" || `npm:tar@${version}` !== devDependencies["leiv-npm-tar"]) {
    throw new Error("npm og arkivleseren har endret seg. Kontroller tilpasningen før du pakker Leiv.");
  }

  const hentefil = path.join(npmMappe, "node_modules", "pacote", "lib", "fetcher.js");
  const tekst = fs.readFileSync(hentefil, "utf8");
  const importlinje = "const tar = require('tar')\n";
  const utpakking = /  #extract \(dest, tarball\) \{\n    const extractor = tar\.x\(this\.#tarxOptions\(\{ cwd: dest \}\)\)\n[\s\S]*?\n  \}\n/;
  if (!tekst.includes(importlinje) || !utpakking.test(tekst)) {
    throw new Error("Klarte ikke å tilpasse arkivleseren i npm. Pakkingen av Leiv stoppet.");
  }
  // Bare npm ci bruker denne kopien. Behold npm sine valg for filrettigheter, eierskap og filtrering.
  const nyUtpakking = `  async #extract (dest, tarball) {
    await tar.extract({
      ...this.#tarxOptions({ cwd: dest }),
      input: Readable.toWeb(Readable.from(tarball)),
    })
    return {
      resolved: this.resolved,
      integrity: this.integrity && String(this.integrity),
      from: this.from,
    }
  }
`;
  fs.writeFileSync(hentefil, tekst.replace(importlinje, importlinje + "const { Readable } = require('node:stream')\n")
    .replace(utpakking, nyUtpakking));

  const mal = path.join(npmMappe, "node_modules", "tar");
  fs.rmSync(mal, { recursive: true, force: true });
  fs.cpSync(kilde, mal, { recursive: true, dereference: true });
}

/** Alle symbolske lenker under mappen. */
function finnLenker(mappe) {
  const funnet = [];
  for (const e of fs.readdirSync(mappe, { withFileTypes: true })) {
    const sti = path.join(mappe, e.name);
    if (e.isSymbolicLink()) funnet.push(sti);
    else if (e.isDirectory()) funnet.push(...finnLenker(sti));
  }
  return funnet;
}
