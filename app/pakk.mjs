#!/usr/bin/env node
// Pakker skrivebordsappen med electron-builder og velger signeringen for Mac ut fra miljøvariablene
// (se toppen av electron-builder.yml og «Signering» i docs/utvikling.md):
//   - alle fem i MAC_HEMMELIGHETER: Developer ID, hardened runtime og notarisering (oppsettet i electron-builder.yml),
//     og bygget stopper hvis signeringen ikke lykkes (forceCodeSigning)
//   - ingen av dem: ad hoc-signert som før, uten feil (USIGNERT_MAC)
//   - bare noen av dem: stopper før bygget, så en utgivelse aldri blir halvveis signert
//   - i GitHub Actions må APPLE_TEAM_ID også finnes for Developer ID (kontrollen etter bygget bruker den)
// Mac-sertifikatet sendes aldri videre til andre plattformer. Windows-signeringen (WIN_CSC_LINK eller Trusted Signing)
// går rett til electron-builder.
//
// Byggeinnstillingene (dist/bygginnstillinger.json, se scripts/bygginnstillinger.mjs) skrives på nytt rett før
// electron-builder, ut fra miljøet pakkingen kjører i. Bygget er offentlig med mindre LEIV_ABONNEMENT=paa.
// Rettighetene for Mac følger den samme verdien (se rettighetsargumenter).
//
// Røyktestbygg («--royktestbygg»): en usignert katalog i ut/royktest der den pakkede appen godtar
// --remote-debugging-port og --remote-debugging-pipe, så app/royktest.mjs kan styre vinduet med Playwright. Alle andre
// bygg avviser disse valgene (tryggeOppstartsvalg i app/regler.ts). Røyktestbygget stopper før electron-builder hvis
// noen av signeringsnøklene finnes i miljøet, og lager aldri dmg, zip eller installasjonsprogram.
//
// Bruk: node app/pakk.mjs --mac | --win | --dir [--royktestbygg] [andre argumenter til electron-builder]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { skrivBygginnstillinger } from "../scripts/bygginnstillinger.mjs";

/** Det som trengs for å signere og notarisere Mac-appen. APPLE_API_KEY er innholdet i .p8-filen (eller en sti til den). */
export const MAC_HEMMELIGHETER = ["CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER"];

/** Overstyringene uten Developer ID: ad hoc-signert, uten hardened runtime og notarisering. */
export const USIGNERT_MAC = ["-c.mac.identity=-", "-c.mac.hardenedRuntime=false", "-c.mac.notarize=false"];

/** Andre måter electron-builder kan notarisere på. De fjernes, så det alltid er API-nøkkelen som brukes. */
const ANDRE_NOTARISERINGER = ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_KEYCHAIN", "APPLE_KEYCHAIN_PROFILE"];

const har = (env, navn) => typeof env[navn] === "string" && env[navn].trim() !== "";

const PLATTFORMVALG = { mac: ["--mac", "-m", "--macos", "-o"], win: ["--win", "-w", "--windows"], linux: ["--linux", "-l"] };

/**
 * Plattformen bygget gjelder: «mac», «win» eller «linux». Uten valg er det maskinen selv (som electron-builder).
 * Signeringen velges for én plattform, så ett bygg gjelder én plattform. Flere plattformer, eller sammenslåtte kortvalg
 * (som «-mw»), stopper med en feil.
 */
export function malplattform(argumenter, plattform = process.platform) {
  const sammenslatt = argumenter.find((a) => /^-[A-Za-z]{2,}$/.test(a));
  if (sammenslatt) {
    throw new Error(`Skriv valgene hver for seg, ikke sammenslått som «${sammenslatt}». Bygg én plattform om gangen, for eksempel med «--mac».`);
  }
  const valgt = Object.keys(PLATTFORMVALG).filter((p) => argumenter.some((a) => PLATTFORMVALG[p].includes(a)));
  if (valgt.length > 1) {
    throw new Error(`Bygg én plattform om gangen. Her er ${valgt.join(" og ")} valgt. Kjør pakk.mjs én gang for hver.`);
  }
  if (valgt.length === 1) return valgt[0];
  return plattform === "darwin" ? "mac" : plattform === "win32" ? "win" : "linux";
}

/**
 * Velger signeringen. Gir modusen («developer-id», «ad-hoc» eller «ikke-mac»), argumentene som legges til for
 * electron-builder og miljøet bygget skal få.
 * Kaster en feil (uten verdiene) når bare noen av hemmelighetene for Mac finnes.
 */
export function signeringsvalg(env, mal) {
  const ut = { ...env };
  // En hemmelighet som ikke finnes, blir en tom tekst i GitHub Actions. electron-builder leser en tom CSC_LINK som en verdi.
  for (const navn of [...MAC_HEMMELIGHETER, "APPLE_TEAM_ID", "WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD"]) {
    if (!har(ut, navn)) delete ut[navn];
  }
  if (mal !== "mac") {
    // electron-builder faller tilbake til CSC_LINK når WIN_CSC_LINK mangler. Mac-sertifikatet skal ikke signere Windows.
    for (const navn of [...MAC_HEMMELIGHETER, "APPLE_TEAM_ID"]) delete ut[navn];
    return { modus: "ikke-mac", argumenter: [], env: ut };
  }
  const mangler = MAC_HEMMELIGHETER.filter((navn) => !har(env, navn));
  if (mangler.length === MAC_HEMMELIGHETER.length) {
    for (const navn of ANDRE_NOTARISERINGER) delete ut[navn];
    return { modus: "ad-hoc", argumenter: [...USIGNERT_MAC], env: { ...ut, CSC_IDENTITY_AUTO_DISCOVERY: "false" } };
  }
  if (mangler.length > 0) {
    throw new Error(
      `Signeringen for Mac mangler ${mangler.join(", ")}. Enten må alle disse finnes: ${MAC_HEMMELIGHETER.join(", ")} ` +
        "(signert og notarisert), eller ingen av dem (ad hoc-signert).",
    );
  }
  // I GitHub Actions kontrolleres Team ID i signaturen etter bygget. Mangler den, stopper bygget før signeringen og
  // notariseringen, ikke etter.
  if (env.GITHUB_ACTIONS === "true" && !har(env, "APPLE_TEAM_ID")) {
    throw new Error("Signeringen for Mac mangler APPLE_TEAM_ID. Kontrollen etter bygget trenger den, så bygget stopper før signeringen.");
  }
  for (const navn of ANDRE_NOTARISERINGER) delete ut[navn];
  // Med CSC_IDENTITY_AUTO_DISCOVERY=false finner ikke electron-builder identiteten i sertifikatet fra CSC_LINK.
  delete ut.CSC_IDENTITY_AUTO_DISCOVERY;
  return { modus: "developer-id", argumenter: ["-c.forceCodeSigning=true"], env: ut };
}

/**
 * electron-builder vil ha APPLE_API_KEY som en sti til .p8-filen. Er verdien innholdet i filen (slik hemmeligheten
 * lagres i GitHub), skrives den til en egen mappe som bare eieren kan lese, og fjernes etter bygget.
 */
export function apiNokkelfil(verdi, mappe = os.tmpdir()) {
  if (!verdi.includes("-----BEGIN PRIVATE KEY-----")) {
    if (!fs.existsSync(verdi)) throw new Error("APPLE_API_KEY er verken innholdet i en .p8-fil eller stien til en.");
    return { sti: verdi, rydd: () => {} };
  }
  const egen = fs.mkdtempSync(path.join(mappe, "leiv-notarisering-"));
  fs.chmodSync(egen, 0o700);
  const sti = path.join(egen, "AuthKey.p8");
  fs.writeFileSync(sti, verdi.replace(/\r\n/g, "\n").trim() + "\n", { mode: 0o600 });
  return { sti, rydd: () => fs.rmSync(egen, { recursive: true, force: true }) };
}

/** Rettighetene for Mac-appen i private testbygg (LEIV_ABONNEMENT=paa). Ellers gjelder build/entitlements.mac.plist. */
export const ABONNEMENT_RETTIGHETER = "build/entitlements.mac.abonnement.plist";

/** Teksten macOS viser når Leiv ber om å styre Terminal (Info.plist). Bare i private testbygg (LEIV_ABONNEMENT=paa). */
export const APPLE_EVENTS_TEKST = "Leiv åpner Terminal når du logger inn i Claude Code der.";

/**
 * Overstyringen av rettighetene for Mac. I private testbygg (LEIV_ABONNEMENT=paa) kan reserven i
 * src/agenter/innlogging.ts åpne Terminal med AppleScript, og da trengs Apple Events og teksten macOS viser når den
 * spør. Alle andre bygg, også alle utgivelser, bruker rettighetene og Info.plist i electron-builder.yml (build/entitlements.mac.plist), uten Apple Events.
 * electron-builder fletter `extendInfo` fra kommandolinjen inn i den fra electron-builder.yml.
 */
export function rettighetsargumenter(mal, abonnement) {
  return mal === "mac" && abonnement === true
    ? [`-c.mac.entitlements=${ABONNEMENT_RETTIGHETER}`, `-c.mac.extendInfo.NSAppleEventsUsageDescription=${APPLE_EVENTS_TEKST}`]
    : [];
}

/** Valget for et røyktestbygg. Det går aldri videre til electron-builder. */
export const ROYKTESTVALG = "--royktestbygg";

/** Mappen røyktestbygget legges i, adskilt fra bygget som lastes opp. */
export const ROYKTESTMAPPE = "ut/royktest";

/** Ingen av disse kan finnes når et røyktestbygg lages: da kunne det blitt signert. */
export const SIGNERINGSNOKLER = [...MAC_HEMMELIGHETER, "APPLE_TEAM_ID", "CSC_NAME", "WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD",
  "AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET"];

/**
 * Tar ut «--royktestbygg» fra argumentene. Gir argumentene uten valget, om det var med, og overstyringene for
 * electron-builder: bare katalog, egen utmappe, merket i package.json (ROYKTESTMERKE i app/regler.ts) og ingen
 * tvungen signering. Kaster en feil (uten verdiene) når en signeringsnøkkel finnes, eller når argumentene ber om
 * publisering.
 */
export function royktestvalg(argumenter, env) {
  const rest = argumenter.filter((a) => a !== ROYKTESTVALG);
  if (rest.length === argumenter.length) return { argumenter, royktest: false, ekstra: [] };
  const satt = SIGNERINGSNOKLER.filter((navn) => har(env, navn));
  if (satt.length) {
    throw new Error(`Et røyktestbygg kan ikke signeres. Fjern ${satt.join(", ")} fra miljøet.`);
  }
  if (rest.some((a) => a === "--publish" || a === "-p" || a.startsWith("--publish="))) {
    throw new Error("Et røyktestbygg publiseres aldri. Fjern «--publish».");
  }
  return {
    argumenter: rest,
    royktest: true,
    ekstra: ["--dir", `-c.directories.output=${ROYKTESTMAPPE}`, "-c.extraMetadata.leivRoyktestbygg=true", "-c.forceCodeSigning=false"],
  };
}

/** Argumentene til electron-builder: de oppgitte, overstyringene og «--publish never» (Leiv publiserer i arbeidsflyten). */
export function byggeargumenter(argumenter, valg) {
  const publiser = argumenter.some((a) => a === "--publish" || a === "-p" || a.startsWith("--publish="));
  return [...argumenter, ...valg.argumenter, ...(publiser ? [] : ["--publish", "never"])];
}

// Bare når filen kjøres selv, ikke når testene importerer den. Samme stiform som ESM-lasteren (uten lenker).
if (process.argv[1] && fs.existsSync(process.argv[1]) && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url) {
  let argumenter = process.argv.slice(2);
  let mal;
  let valg;
  let royktest;
  try {
    ({ argumenter, ...royktest } = royktestvalg(argumenter, process.env));
    mal = malplattform(argumenter);
    valg = signeringsvalg(process.env, mal);
    if (royktest.royktest && valg.modus === "developer-id") throw new Error("Et røyktestbygg kan ikke signeres med Developer ID.");
  } catch (e) {
    console.error(`pakk: ${e.message}`);
    process.exit(1);
  }
  let abonnement;
  try {
    ({ abonnement } = skrivBygginnstillinger(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist")));
  } catch (e) {
    console.error(`pakk: ${e.message}`);
    process.exit(1);
  }
  valg.argumenter.push(...rettighetsargumenter(mal, abonnement), ...royktest.ekstra);
  let rydd = () => {};
  if (valg.env.APPLE_API_KEY) {
    const nokkel = apiNokkelfil(valg.env.APPLE_API_KEY, process.env.RUNNER_TEMP || os.tmpdir());
    valg.env.APPLE_API_KEY = nokkel.sti;
    rydd = nokkel.rydd;
  }
  console.log(`pakk: ${mal}, ${valg.modus}, ${abonnement ? "privat testbygg (LEIV_ABONNEMENT=paa)" : "offentlig bygg"}${royktest.royktest ? `, røyktestbygg i ${ROYKTESTMAPPE}` : ""}`);
  // Arbeidsflyten leser modusen (steps.<id>.outputs.signering) og kontrollerer signaturen når den er developer-id.
  if (process.env.GITHUB_OUTPUT && !royktest.royktest) fs.appendFileSync(process.env.GITHUB_OUTPUT, `signering=${valg.modus}\n`);
  const cli = createRequire(import.meta.url).resolve("electron-builder/cli.js");
  const r = spawnSync(process.execPath, [cli, ...byggeargumenter(argumenter, valg)], { stdio: "inherit", env: valg.env });
  rydd();
  if (r.error) console.error(`pakk: ${r.error.message}`);
  process.exit(r.status ?? 1);
}
