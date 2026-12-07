/**
 * Leser `npm audit --json` (fra standard inn) og kontrollerer npm-pakken som følger med skrivebordsappen. npm er en
 * utviklingsavhengighet i package.json, så «npm audit --omit=dev» tar den ikke med.
 *
 * Bygget bytter ut arkivleseren og mønsterpakkene i kopien til appen (`BYTTES_I_KOPIEN` i app/kopier-npm.cjs). Kjente feil
 * med høy eller kritisk alvorlighet i dem gir et varsel. Slike feil i alle andre pakker i npm, og i npm selv, stopper
 * kontrollen (avslutter med 1), for de følger med appen slik de er.
 *
 * Testen i test/npm-medfolger.test.ts kontrollerer hvilken arkivleser som følger med i den pakkede kopien og at den kan
 * installere en låst pakke.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { BYTTES_I_KOPIEN } = createRequire(import.meta.url)("../app/kopier-npm.cjs");

const iNpm = (node) => node === "node_modules/npm" || node.startsWith("node_modules/npm/");
const lenker = (s) => [...new Set((s.via ?? []).filter((v) => typeof v === "object" && v.url).map((v) => v.url))];
const linje = (navn, s) => `${navn} (${s.severity})${lenker(s).length ? `: ${lenker(s).join(", ")}` : ""}`;

/**
 * Feilene med høy eller kritisk alvorlighet i npm-pakken, delt i dem som stopper og dem bygget bytter ut. Bare pakker med
 * egne kjente feil telles. Pakker som bare er med fordi de bruker en slik pakke, telles gjennom den.
 */
export function feilINpm(rapport, byttes = BYTTES_I_KOPIEN) {
  const ut = { stopper: [], byttes: [] };
  for (const [navn, s] of Object.entries(rapport.vulnerabilities ?? {})) {
    if (s.severity !== "high" && s.severity !== "critical") continue;
    if (!(s.nodes ?? []).some(iNpm)) continue;
    if (!(s.via ?? []).some((v) => typeof v === "object")) continue;
    (byttes.includes(navn) ? ut.byttes : ut.stopper).push(linje(navn, s));
  }
  return ut;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let rapport;
  try {
    rapport = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    console.log("::error title=npm i appen::Fikk ikke lest svaret fra npm audit.");
    process.exit(1);
  }
  if (rapport.error) {
    console.log(`::error title=npm i appen::npm audit svarte med en feil: ${rapport.error.summary ?? JSON.stringify(rapport.error)}`);
    process.exit(1);
  }
  const { stopper, byttes } = feilINpm(rapport);
  for (const l of byttes) console.log(`::warning title=npm i appen::Byttes ut i kopien til appen: ${l}`);
  for (const l of stopper) console.log(`::error title=npm i appen::${l}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const del = (tittel, liste) => (liste.length ? `${tittel}\n\n${liste.map((l) => `- ${l}`).join("\n")}\n\n` : "");
    const tekst =
      stopper.length || byttes.length
        ? `### npm i appen\n\n${del("Følger med appen slik de er. Oppdater npm før utgivelsen:", stopper)}${del("Bygget bytter dem ut i kopien til appen:", byttes)}`
        : "### npm i appen\n\nIngen kjente feil med høy eller kritisk alvorlighet i npm-pakken.\n";
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, tekst);
  }
  console.log(
    stopper.length
      ? `${stopper.length} pakker i npm som følger med appen, har kjente feil med høy eller kritisk alvorlighet. Oppdater npm før utgivelsen.`
      : `Ingen kjente feil med høy eller kritisk alvorlighet i npm som følger med appen${byttes.length ? `, utenom pakkene bygget bytter ut (${byttes.length})` : ""}.`,
  );
  process.exit(stopper.length ? 1 : 0);
}
