const path = require("node:path");
const Module = require("node:module");

const modulmappe = path.join(__dirname, "..", "node_modules", "@napi-rs");
const plattformer = {
  "darwin-arm64": "darwin-arm64", "darwin-x64": "darwin-x64",
  "win32-arm64": "win32-arm64-msvc", "win32-x64": "win32-x64-msvc", "win32-ia32": "win32-ia32-msvc",
  "linux-arm": "linux-arm-gnueabihf", "linux-riscv64": "linux-riscv64-gnu",
  "freebsd-x64": "freebsd-x64", "android-arm64": "android-arm64",
};

function plattformnavn() {
  const navn = process.platform + "-" + process.arch;
  if (navn === "linux-arm64" || navn === "linux-x64") {
    return navn + (process.report.getReport().header.glibcVersionRuntime ? "-gnu" : "-musl");
  }
  if (!Object.hasOwn(plattformer, navn)) throw new Error("Leiv mangler en plattformmodul for denne maskinen.");
  return plattformer[navn];
}

function lastNokkelring() {
  return require(path.join(modulmappe, "keyring-" + plattformnavn()));
}

function lastLerret() {
  const flate = path.join(modulmappe, "canvas");
  const binding = require.resolve(path.join(flate, "js-binding.js"));
  if (!require.cache[binding]) {
    const modul = new Module(binding);
    modul.exports = require(path.join(modulmappe, "canvas-" + plattformnavn()));
    modul.loaded = true;
    require.cache[binding] = modul;
  }
  // Behold JavaScript-grensesnittet som både PDF-visningen og figurene bruker.
  return require(path.join(flate, "index.js"));
}

module.exports = { lastNokkelring, lastLerret, plattformnavn };
