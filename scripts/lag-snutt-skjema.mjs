// Lager kurs/snutt.schema.json (JSON Schema 2020-12) fra beskrivelsen i ui/src/snutt/skjema.ts.
// Skjemaet hjelper redigeringsprogrammer med nøkler og stavefeil. Fasiten er valider() i ui/src/snutt/format.ts.
//
// Bruk:  npx tsx scripts/lag-snutt-skjema.mjs           skriver kurs/snutt.schema.json
//        npx tsx scripts/lag-snutt-skjema.mjs --sjekk   avslutter med kode 1 hvis fila ikke er oppdatert
//        npx tsx scripts/lag-snutt-skjema.mjs -         skriver skjemaet til standard ut
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const { lagSkjema, skjemaetsElementtyper } = await import("../ui/src/snutt/skjema.ts");

const fil = fileURLToPath(new URL("../kurs/snutt.schema.json", import.meta.url));
const tekst = JSON.stringify(lagSkjema(), null, 2) + "\n";
const arg = process.argv[2];

if (arg === "-") {
  process.stdout.write(tekst);
} else if (arg === "--sjekk") {
  const naa = fs.existsSync(fil) ? fs.readFileSync(fil, "utf8") : "";
  if (naa !== tekst) {
    console.error("kurs/snutt.schema.json er ikke oppdatert. Kjør: npx tsx scripts/lag-snutt-skjema.mjs");
    process.exit(1);
  }
  console.log("kurs/snutt.schema.json er oppdatert.");
} else {
  fs.writeFileSync(fil, tekst);
  const typer = skjemaetsElementtyper();
  console.log(`Skrev kurs/snutt.schema.json (${typer.length} elementtyper).`);
}
