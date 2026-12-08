#!/usr/bin/env node
/**
 * Leser `npm audit --json` (fra standard inn) og stopper (avslutter med 1) ved kjente feil med høy eller kritisk
 * alvorlighet i en pakke som følger med appen: avhengighetene i `dependencies` med alt de bruker, Electron og bibliotekene
 * som bygges inn i grensesnittet (dist/ui). Bibliotekene står under `devDependencies`, så `npm audit --omit=dev` tar dem
 * ikke med. Pakkene er listet i `I_APPEN`, og test/github-filer.test.ts kontrollerer at alle pakkene grensesnittet
 * importerer, står der. Hvilke pakker de bruker, leses fra package-lock.json.
 *
 * npm følger også med appen, men kontrolleres for seg (scripts/npm-som-folger-med.mjs), fordi bygget bytter ut
 * arkivleseren i kopien til appen.
 *
 * Bruk: npm audit --package-lock-only --json | node scripts/pakker-i-appen.mjs [package-lock.json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Utviklingsavhengigheter som følger med appen: Electron og bibliotekene i grensesnittet. */
export const I_APPEN = [
  "@aiden0z/pptx-renderer",
  "@fontsource-variable/inter",
  "@fontsource/ibm-plex-mono",
  "chart.js",
  "d3",
  "docx-preview",
  "electron",
  "highlight.js",
  "katex",
  "leiv-npm-glob",
  "leiv-npm-minimatch",
  "leiv-npm-nonrecursive-glob-match",
  "leiv-npm-path-scurry",
  "leiv-npm-tar",
  "marked",
  "papaparse",
  "react",
  "react-dom",
  "vega",
  "vega-interpreter",
  "vega-lite",
  "xlsx",
];

/** Pakker der bare pakken selv følger med. Electron-pakken laster ned kjøretiden, og hjelperne den bruker til det, blir igjen. */
const UTEN_AVHENGIGHETER = new Set(["electron"]);

/**
 * Stiene i package-lock.json (`node_modules/…`) til pakkene som følger med appen, med alt de bruker. En avhengighet slås
 * opp slik Node gjør: først i pakkens egen node_modules, så i mappene over.
 */
export function stierIAppen(las, pakke) {
  const pakker = las.packages ?? {};
  const finn = (fra, navn) => {
    for (let her = fra; ; ) {
      const sti = `${her ? `${her}/` : ""}node_modules/${navn}`;
      if (pakker[sti]) return sti;
      if (!her) return undefined;
      const i = her.lastIndexOf("/node_modules/");
      her = i < 0 ? "" : her.slice(0, i);
    }
  };
  const ko = [...Object.keys(pakke.dependencies ?? {}), ...I_APPEN].map((n) => finn("", n)).filter(Boolean);
  const sett = new Set();
  while (ko.length) {
    const sti = ko.pop();
    if (sett.has(sti)) continue;
    sett.add(sti);
    const p = pakker[sti];
    if (!p || UTEN_AVHENGIGHETER.has(sti.replace(/^.*node_modules\//, ""))) continue;
    for (const navn of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) {
      const neste = finn(sti, navn);
      if (neste) ko.push(neste);
    }
  }
  return sett;
}

/** Feilene med høy eller kritisk alvorlighet i pakker som følger med appen, som «navn (alvorlighet): lenker». */
export function feilIAppen(rapport, las, pakke) {
  const iAppen = stierIAppen(las, pakke);
  return Object.entries(rapport.vulnerabilities ?? {})
    .filter(([, s]) => (s.severity === "high" || s.severity === "critical") && (s.nodes ?? []).some((n) => iAppen.has(n) && !/^node_modules\/npm(\/|$)/.test(n)))
    .map(([navn, s]) => {
      const lenker = (s.via ?? []).filter((v) => typeof v === "object" && v.url).map((v) => v.url);
      return `${navn} (${s.severity})${lenker.length ? `: ${[...new Set(lenker)].join(", ")}` : ""}`;
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lasfil = process.argv[2] ?? "package-lock.json";
  const las = JSON.parse(fs.readFileSync(lasfil, "utf8"));
  const pakke = JSON.parse(fs.readFileSync(path.join(path.dirname(lasfil), "package.json"), "utf8"));
  let rapport;
  try {
    rapport = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    console.error("Fikk ikke lest svaret fra npm audit.");
    process.exit(1);
  }
  if (rapport.error) {
    console.error(`npm audit svarte med en feil: ${rapport.error.summary ?? JSON.stringify(rapport.error)}`);
    process.exit(1);
  }
  const linjer = feilIAppen(rapport, las, pakke);
  for (const l of linjer) console.log(`::error title=Pakker i appen::${l}`);
  console.log(
    linjer.length
      ? `${linjer.length} pakker som følger med appen, har kjente feil med høy eller kritisk alvorlighet. Oppdater dem før utgivelsen.`
      : "Ingen kjente feil med høy eller kritisk alvorlighet i pakkene som følger med appen.",
  );
  process.exit(linjer.length ? 1 : 0);
}
