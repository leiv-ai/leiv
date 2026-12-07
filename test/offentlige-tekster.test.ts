/**
 * Byggeinnstillingen `abonnement` er av i alle offentlige bygg (src/bygginnstillinger.ts), og de offentlige tekstene
 * omtaler ikke det den slår på: vilkårene, forsiden, dokumentasjonen (også ui/DESIGN.md), kurset, filmene, ferdighetene,
 * malene for GitHub og språkvaskloggen (sprakvask.json, der forslagene fra Borealis står), pluss kopien av vilkårene til
 * nettsiden. Koden og kommentarene i den er ikke med i den første testen. Arbeidsflytene og det som skrives til loggen
 * fra bygg, pakking og eksport, kontrolleres for seg.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function filerI(mappe: string, slutt: RegExp): string[] {
  const ut: string[] = [];
  const gaa = (rel: string) => {
    for (const d of fs.readdirSync(path.join(ROT, rel), { withFileTypes: true })) {
      const sti = `${rel}/${d.name}`;
      if (d.isDirectory()) gaa(sti);
      else if (slutt.test(d.name)) ut.push(sti);
    }
  };
  gaa(mappe);
  return ut;
}

const ROTFILER = ["BRUKERVILKAR.md", "README.md", "SECURITY.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "THIRD_PARTY_NOTICES.md"];
const NETTSIDE = "overlevering/lansering/brukervilkar-nettside.md";

const OFFENTLIGE = [
  ...ROTFILER,
  ...(fs.existsSync(path.join(ROT, NETTSIDE)) ? [NETTSIDE] : []),
  ...filerI("docs", /\.md$/),
  ...filerI("kurs", /\.md$/),
  ...filerI("kurs/snutter", /\.json$/),
  ...filerI("ferdigheter", /\.(md|json)$/),
  ...filerI(".github/ISSUE_TEMPLATE", /\.ya?ml$/),
  ".github/pull_request_template.md",
  "ui/DESIGN.md",
  "sprakvask.json",
];

/** Ord og vendinger som bare brukes om innloggingen med abonnement og det som hører til den. */
const MONSTRE: RegExp[] = [
  /abonnementsinnlogging/i,
  /innlogging[^.\n]*abonnement/i,
  /abonnement[^.\n]*innlogging/i,
  /\b(?:Claude|ChatGPT)-abonnementet\b/i,
  /\b(?:Claude|ChatGPT) med abonnement/i,
  /\b(?:claude|chatgpt)-abonnement\b/,
  /trekkes fra abonnementet/i,
  /testutgave/i,
  /(?<!r[oø]yk)testbygg/i,
  /\bUltracode\b/,
  /Claude in Chrome/,
  /\.leiv\/agenter/,
  /downloads\.claude\.ai|releases\.openai\.com/,
];

test("listen over offentlige tekster er ikke tom og har vilkårene, dokumentasjonen og kurset", () => {
  for (const fil of ["BRUKERVILKAR.md", "SECURITY.md", "docs/personvern.md", "docs/kontoer-og-modeller.md", "ui/DESIGN.md", "sprakvask.json"])
    assert.ok(OFFENTLIGE.includes(fil), fil);
  assert.ok(OFFENTLIGE.some((f) => f.startsWith("kurs/snutter/")));
  assert.ok(OFFENTLIGE.some((f) => f.startsWith("ferdigheter/")));
});

test("de offentlige tekstene har ingen av mønstrene", () => {
  const treff: string[] = [];
  for (const fil of OFFENTLIGE) {
    const linjer = fs.readFileSync(path.join(ROT, fil), "utf8").split("\n");
    linjer.forEach((linje, i) => {
      for (const m of MONSTRE) if (m.test(linje)) treff.push(`${fil}:${i + 1}: ${m} i «${linje.trim().slice(0, 100)}»`);
    });
  }
  assert.deepEqual(treff, []);
});

test("mønstrene kjenner igjen omtalen, men ikke vanlige setninger", () => {
  const nevner = (t: string) => MONSTRE.some((m) => m.test(t));
  for (const t of [
    "Innlogging med Claude- eller ChatGPT-abonnement er ikke tilgjengelig.",
    "Med Claude-abonnementet styrer Claude Code nettleseren selv.",
    "Private testutgaver med abonnement",
    "Leiv laster dem ned til `~/.leiv/agenter`.",
    "Ultracode deler store oppgaver på flere agenter.",
  ]) assert.ok(nevner(t), t);
  for (const t of [
    "Et ChatGPT- eller Claude-abonnement gir ikke en API-nøkkel.",
    "Artikler fra bibliotekets abonnementer har lisensvilkår.",
    "Bygg røyktestbygget med `node app/pakk.mjs --dir --royktestbygg`.",
    "Logg inn hos Microsoft.",
  ]) assert.ok(!nevner(t), t);
});

test("vilkårene og kopien til nettsiden er like, og punkt 4 har ikke lenger et punkt om abonnement", () => {
  const vilkar = fs.readFileSync(path.join(ROT, "BRUKERVILKAR.md"), "utf8");
  if (fs.existsSync(path.join(ROT, NETTSIDE))) assert.equal(fs.readFileSync(path.join(ROT, NETTSIDE), "utf8"), vilkar);
  const punkt4 = /## 4\. Når data forlater maskinen din\n([\s\S]*?)\n## 5\./.exec(vilkar)?.[1] ?? "";
  assert.ok(punkt4.length > 0, "punkt 4 finnes");
  assert.doesNotMatch(punkt4, /abonnement|Claude Code|Codex/i);
});

/** Arbeidsflytene (stegnavn og tekst i Actions) og verktøyene som skriver til loggen i bygg, pakking og eksport. */
const LOGGKILDER = [
  ...filerI(".github/workflows", /\.ya?ml$/),
  ...filerI("app", /\.mjs$/),
  ...filerI("scripts", /\.(mjs|sh)$/),
];

test("arbeidsflytene og loggen fra bygg, pakking og eksport nevner ikke innlogging med abonnement", () => {
  assert.ok(LOGGKILDER.includes(".github/workflows/ci.yml") && LOGGKILDER.includes("scripts/offentlig/lag-forste-commit.sh"));
  const LOGGMONSTRE = MONSTRE.filter((m) => !/testbygg/.test(m.source));
  const treff: string[] = [];
  for (const fil of LOGGKILDER) {
    fs.readFileSync(path.join(ROT, fil), "utf8").split("\n").forEach((linje, i) => {
      for (const m of LOGGMONSTRE) if (m.test(linje)) treff.push(`${fil}:${i + 1}: ${m} i «${linje.trim().slice(0, 100)}»`);
    });
  }
  assert.deepEqual(treff, []);
});
