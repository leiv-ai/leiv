// Sjekker filmer (snutter) med valider() fra ui/src/snutt/format.ts og skriver feil og advarsler på norsk.
//
// Bruk:  npx tsx scripts/snutt-valider.mjs <fil.json | mappe> …   (uten argumenter: kurs/snutter/)
//        npm run snutt:valider -- kurs/snutter/min-film.json
// Valg:  --bare-feil   skriv ikke advarslene
//        --json        skriv resultatet som JSON
// Avslutter med kode 1 hvis minst én fil har feil.
import fs from "node:fs";
import path from "node:path";

const { valider, meldingTilTekst } = await import("../ui/src/snutt/format.ts");

const args = process.argv.slice(2);
const bareFeil = args.includes("--bare-feil");
const somJson = args.includes("--json");
if (args.includes("--hjelp") || args.includes("-h")) {
  console.log("Bruk: npx tsx scripts/snutt-valider.mjs [--bare-feil] [--json] <fil.json | mappe> …");
  process.exit(0);
}
const ukjent = args.find((a) => a.startsWith("-") && !["--bare-feil", "--json"].includes(a));
if (ukjent) {
  console.error(`Ukjent valg: ${ukjent}. Bruk --bare-feil eller --json.`);
  process.exit(2);
}
const rot = path.resolve(import.meta.dirname, "..");
/** Kort sti når fila ligger under mappen du står i. */
const vis = (f) => {
  const r = path.relative(process.cwd(), f);
  return r.startsWith("..") ? f : r;
};
const stier = args.filter((a) => !a.startsWith("-"));
if (!stier.length) stier.push(path.join(rot, "kurs", "snutter"));

const filer = [];
for (const s of stier) {
  if (!fs.existsSync(s)) {
    console.error(args.some((a) => !a.startsWith("-")) ? `Fant ikke ${s}.` : "Fant ikke kurs/snutter/. Oppgi filene du vil sjekke.");
    process.exit(2);
  }
  if (fs.statSync(s).isDirectory()) {
    for (const f of fs.readdirSync(s).sort()) if (f.endsWith(".json")) filer.push(path.join(s, f));
  } else filer.push(s);
}
if (!filer.length) {
  console.error("Fant ingen filmer (.json) å sjekke.");
  process.exit(2);
}

let antallFeil = 0;
let antallAdvarsler = 0;
const resultater = [];
for (const fil of filer) {
  const r = valider(fs.readFileSync(fil, "utf8"), { filnavn: fil });
  antallFeil += r.feil.length;
  antallAdvarsler += r.advarsler.length;
  resultater.push({ fil: vis(fil), ...r });
  if (somJson) continue;
  const deler = [r.feil.length ? `${r.feil.length} feil` : "ingen feil"];
  if (!bareFeil) deler.push(r.advarsler.length === 1 ? "1 advarsel" : `${r.advarsler.length} advarsler`);
  console.log(`${vis(fil)}: ${deler.join(", ")}`);
  for (const m of r.feil) console.log(`  feil       ${meldingTilTekst(m)}`);
  if (!bareFeil) for (const m of r.advarsler) console.log(`  advarsel   ${meldingTilTekst(m)}`);
}
if (somJson) console.log(JSON.stringify(resultater, null, 2));
else if (filer.length > 1) {
  console.log(`\n${filer.length} filer: ${antallFeil} feil${bareFeil ? "" : `, ${antallAdvarsler} advarsler`}.`);
}
process.exit(antallFeil ? 1 : 0);
