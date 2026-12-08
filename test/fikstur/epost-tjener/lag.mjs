// Lager imapkit.mjs og smtp-server.mjs på nytt fra npm-pakkene (se README.md).
//   mkdir -p /tmp/epost-tjener && cd /tmp/epost-tjener && npm init -y && npm i imapkit@5.3.2 smtp-server@3.21.7
//   node test/fikstur/epost-tjener/lag.mjs /tmp/epost-tjener
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const kilde = process.argv[2];
if (!kilde) throw new Error("Oppgi mappen der imapkit og smtp-server er installert.");
const ut = path.dirname(fileURLToPath(import.meta.url));
for (const navn of ["imapkit", "smtp-server"]) {
  await build({
    absWorkingDir: path.resolve(kilde),
    entryPoints: [navn],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: path.join(ut, `${navn}.mjs`),
    minify: true,
    legalComments: "eof",
    logLevel: "warning",
    banner: {
      js: `// ${navn}: pakket med esbuild fra npm-pakken (se README.md). Ikke rediger for hånd.\nimport { createRequire as __lagRequire } from "node:module"; const require = __lagRequire(import.meta.url);`,
    },
  });
}
