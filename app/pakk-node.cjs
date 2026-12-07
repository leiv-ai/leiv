// Den egne Node-binæren kjører Leiv-serveren og de andre Node-prosessene i den pakkede appen.
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Arch } = require("builder-util");

const NODE_VERSJON = "22.23.5";
const NODE_KILDE = `https://nodejs.org/dist/v${NODE_VERSJON}`;
// Faste SHA-256-verdier fra Node.js-utgivelsens SHASUMS256.txt. Kontroller mot den signerte listen ved oppdatering.
const SHA256 = {
  "darwin-arm64.tar.gz": "e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d",
  "darwin-x64.tar.gz": "c53383238206b9ae4db23c5d8a63645e2e753bec8ab51a49cc81939aa64e9422",
  "linux-arm64.tar.gz": "8bd3dc69eee8f3f226315a80d7d1d4faccf217a4c8fae500168ac2e38f3bdba3",
  "linux-x64.tar.gz": "c54118104acc524633b5abe106bbf44a53126ec8b4e5fa105cb92b5d7de8a1a1",
  "win-x64.zip": "4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3",
};

async function hentArkiv(arkivnavn) {
  const lokal = process.env.LEIV_NODE_ARKIVER;
  if (lokal) return fs.promises.readFile(path.join(lokal, arkivnavn));
  const svar = await fetch(`${NODE_KILDE}/${arkivnavn}`, { redirect: "error", signal: AbortSignal.timeout(120_000) });
  if (!svar.ok) throw new Error(`Kunne ikke laste ned ${arkivnavn} fra Node.js (HTTP ${svar.status}).`);
  return Buffer.from(await svar.arrayBuffer());
}

async function pakkNode(ctx, ressurser) {
  const plattform = ctx.electronPlatformName === "win32" ? "win" : ctx.electronPlatformName;
  const plattformarkitektur = `${plattform}-${Arch[ctx.arch]}`;
  const ending = plattform === "win" ? "zip" : "tar.gz";
  const forventet = SHA256[`${plattformarkitektur}.${ending}`];
  if (!forventet) throw new Error(`Ingen kontrollert Node.js-pakke for ${plattformarkitektur}.`);
  const pakke = `node-v${NODE_VERSJON}-${plattformarkitektur}`;
  const arkivnavn = `${pakke}.${ending}`;
  const bin = plattform === "win" ? "node.exe" : "node";
  const binIArkiv = plattform === "win" ? bin : `bin/${bin}`;
  const buffer = await hentArkiv(arkivnavn);
  if (createHash("sha256").update(buffer).digest("hex") !== forventet) {
    throw new Error(`Kontrollsummen for ${arkivnavn} stemmer ikke. Pakkingen av Leiv stoppet.`);
  }
  const arbeid = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-node-"));
  try {
    const arkiv = path.join(arbeid, arkivnavn);
    const mal = path.join(ressurser, "node");
    const windowsrot = /^[A-Za-z]:\\/.test(process.env.SystemRoot ?? "") ? process.env.SystemRoot : "C:\\Windows";
    const tar = process.platform === "win32" ? path.join(windowsrot, "System32", "tar.exe") : "/usr/bin/tar";
    fs.writeFileSync(arkiv, buffer);
    fs.mkdirSync(mal, { recursive: true });
    // Les bare de to forventede medlemmene fra det verifiserte arkivet. Windows bruker systemets bsdtar med zip-støtte.
    for (const [medlem, fil, mode] of [[binIArkiv, bin, 0o755], ["LICENSE", "LICENSE", 0o644]]) {
      const innhold = execFileSync(tar, ["-xOf", arkiv, `${pakke}/${medlem}`], { maxBuffer: 128 * 1024 * 1024 });
      if (!innhold.length) throw new Error(`${arkivnavn} mangler ${medlem}.`);
      fs.writeFileSync(path.join(mal, fil), innhold, { mode });
    }
    if (plattform === "darwin") {
      const tale = path.join(ressurser, "tale");
      const hvelv = path.join(ressurser, "hvelv");
      fs.mkdirSync(tale, { recursive: true });
      fs.mkdirSync(hvelv, { recursive: true });
      fs.copyFileSync(path.join(mal, bin), path.join(tale, "leiv-tale"));
      execFileSync("/usr/bin/xcrun", ["clang", "-arch", Arch[ctx.arch] === "arm64" ? "arm64" : "x86_64",
        "-mmacosx-version-min=13.0", "-fobjc-arc", "-Wno-deprecated-declarations", "-framework", "Foundation",
        "-framework", "Security", path.join(__dirname, "hvelvmigrering.m"), "-o", path.join(hvelv, "leiv-migrering")]);
    }
    console.log(`Pakket Node.js ${NODE_VERSJON} for ${plattformarkitektur}.`);
  } finally {
    fs.rmSync(arbeid, { recursive: true, force: true });
  }
}

exports.NODE_VERSJON = NODE_VERSJON;
exports.pakkNode = pakkNode;
