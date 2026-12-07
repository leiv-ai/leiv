#!/usr/bin/env node
// Skriver byggeinnstillingene til dist/bygginnstillinger.json. src/bygginnstillinger.ts leser filen når Leiv kjører.
//   abonnement: Claude Code og Codex som eksterne agenter. AV som standard.
//               På bare med LEIV_ABONNEMENT=paa, og bare for private testbygg (se .github/workflows/skrivebordsapp.yml).
// Kjøres sist i «npm run bygg:server», og av app/pakk.mjs rett før electron-builder, så appen alltid får verdien fra
// miljøet pakkingen kjører i.
//
// Bruk: node scripts/bygginnstillinger.mjs [mappe]   (standard: dist)
//       node scripts/bygginnstillinger.mjs --kontroller [--forventet=av|paa] <fil eller mappe> …
//         Kontrollerer filen i et ferdig bygg: dist/, en Leiv.app (macOS) eller win-unpacked (Windows). Stopper med kode 1
//         når verdien ikke er den forventede (standard: av) eller filen mangler. Brukes i CI, i prepack og før utgivelser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const BYGGFIL = "bygginnstillinger.json";

/** Innstillingene for et bygg ut fra miljøet. LEIV_ABONNEMENT må være «paa», «av» eller tom (av). */
export function bygginnstillinger(env = process.env) {
  const raa = env.LEIV_ABONNEMENT ?? "";
  const verdi = raa.trim().toLowerCase();
  if (verdi !== "" && verdi !== "paa" && verdi !== "av") {
    throw new Error(`LEIV_ABONNEMENT må være «paa» eller «av», ikke «${raa}».`);
  }
  return { abonnement: verdi === "paa" };
}

/** Skriver filen i `mappe` og gir innstillingene. */
export function skrivBygginnstillinger(mappe, env = process.env) {
  const innstillinger = bygginnstillinger(env);
  fs.mkdirSync(mappe, { recursive: true });
  fs.writeFileSync(path.join(mappe, BYGGFIL), `${JSON.stringify(innstillinger, null, 2)}\n`);
  return innstillinger;
}

/** Der byggefilen ligger i et ferdig bygg: dist/, en Leiv.app (macOS) eller win-unpacked (Windows). */
export const BYGGFILSTIER = [
  BYGGFIL,
  path.join("Contents", "Resources", "app.asar.unpacked", "dist", BYGGFIL),
  path.join("resources", "app.asar.unpacked", "dist", BYGGFIL),
];

/**
 * Leser byggefilen i `sti` (filen selv eller en mappe fra BYGGFILSTIER) og kaster en feil når den mangler, er ugyldig
 * eller ikke har den forventede verdien. Gir stien til filen.
 */
export function kontrollerBygginnstillinger(sti, forventet = { abonnement: false }) {
  const fil = fs.existsSync(sti) && fs.statSync(sti).isFile() ? sti : BYGGFILSTIER.map((s) => path.join(sti, s)).find((f) => fs.existsSync(f));
  if (!fil) throw new Error(`Fant ikke ${BYGGFIL} i ${sti}.`);
  let innhold;
  try {
    innhold = JSON.parse(fs.readFileSync(fil, "utf8"));
  } catch (e) {
    throw new Error(`${fil} er ikke gyldig JSON: ${e.message}`);
  }
  if (JSON.stringify(innhold) !== JSON.stringify(forventet)) {
    throw new Error(`${fil} er ${JSON.stringify(innhold)}, ikke ${JSON.stringify(forventet)}.`);
  }
  return fil;
}

// Bare når filen kjøres selv, ikke når testene eller app/pakk.mjs importerer den.
if (process.argv[1] && fs.existsSync(process.argv[1]) && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  if (process.argv[2] === "--kontroller") {
    let forventet = "av";
    const stier = [];
    for (const a of process.argv.slice(3)) {
      if (a.startsWith("--forventet=")) forventet = a.slice("--forventet=".length).trim().toLowerCase() || "av";
      else stier.push(a);
    }
    if (forventet !== "av" && forventet !== "paa") {
      console.error(`bygginnstillinger: --forventet må være «paa» eller «av», ikke «${forventet}».`);
      process.exit(1);
    }
    if (!stier.length) stier.push(path.join(repo, "dist"));
    let feil = 0;
    for (const sti of stier) {
      try {
        const fil = kontrollerBygginnstillinger(sti, { abonnement: forventet === "paa" });
        console.log(`Byggeinnstillinger: ${forventet === "paa" ? "privat testbygg (LEIV_ABONNEMENT=paa)" : "offentlig bygg"} i ${fil}.`);
      } catch (e) {
        console.error(`bygginnstillinger: ${e.message}`);
        feil++;
      }
    }
    process.exit(feil ? 1 : 0);
  }
  const mappe = path.resolve(repo, process.argv[2] ?? "dist");
  try {
    const { abonnement } = skrivBygginnstillinger(mappe);
    console.log(`Byggeinnstillinger: ${abonnement ? "PRIVAT TESTBYGG (LEIV_ABONNEMENT=paa)" : "offentlig bygg"} (${path.relative(repo, path.join(mappe, BYGGFIL))}).`);
  } catch (e) {
    console.error(`bygginnstillinger: ${e.message}`);
    process.exit(1);
  }
}
