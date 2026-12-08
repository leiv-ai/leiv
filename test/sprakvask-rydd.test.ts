/**
 * Ryddingen i sprakvask.json (scripts/sprakvask/rydd.ts, `npm run sprakvask -- --rydd`): poster for tekster som ikke
 * lenger står i noen fil, fjernes, og postene for tekster som står der, blir liggende.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Logg, Loggpost } from "../scripts/sprakvask/logg.ts";
import { andelSomFinnes, kodestrenger, markdownIKilde, rydd, varianter, type Grunnlag } from "../scripts/sprakvask/rydd.ts";
import { hashTekst, normaliser } from "../scripts/sprakvask/uttrekk.ts";

const post = (kilde: string, felt: Partial<Loggpost> = {}): Loggpost => ({ kilde, modell: "m", dato: "2026-12-01", utfall: "uendret", ...felt });

function grunnlag(tekster: string[], kode: string[] = []): Grunnlag {
  return {
    hasher: new Set(tekster.map(hashTekst)),
    tekst: normaliser([...tekster, ...kode].join("\n")),
    markdown: normaliser(tekster.join("\n")),
  };
}

test("en post fra en fil blir liggende bare når teksten står der", () => {
  const g = grunnlag(["Leiv spør før filer endres."]);
  const logg: Logg = {
    format: 1,
    overstyr: {},
    poster: {
      [hashTekst("Leiv spør før filer endres.")]: post("kurs/01-kom-i-gang.md"),
      [hashTekst("En tekst som er skrevet om.")]: post("kurs/01-kom-i-gang.md", { utfall: "avvist", forslag: "En tekst som er skrevet om." }),
    },
  };
  const r = rydd(logg, g, () => true);
  assert.deepEqual(Object.keys(r.logg.poster), [hashTekst("Leiv spør før filer endres.")]);
  assert.equal(r.fjernet.length, 1);
});

test("en post fra --tekst med en markdownfil i kilden vurderes etter hashen, ikke etter forslaget", () => {
  assert.equal(markdownIKilde("tekst:docs:docs/koblinger.md:L36 punkt"), "docs/koblinger.md");
  assert.equal(markdownIKilde("tekst:ui/DESIGN.md"), "ui/DESIGN.md");
  assert.equal(markdownIKilde("tekst:ui:src/figur/lag-figur.ts:22"), undefined);
  assert.equal(markdownIKilde("tekst"), undefined);
  // Forslaget står nesten ordrett i fila, men avsnittet er endret siden.
  const g = grunnlag(["Bruk en API-nøkkel fra leverandøren eller en lokal modell på maskinen din."]);
  const logg: Logg = {
    format: 1,
    overstyr: {},
    poster: { a1b2c3d4e5f60718: post("tekst:docs:docs/kontoer-og-modeller.md:L20 punkt", { utfall: "avvist", forslag: "Bruk en API-nøkkel fra leverandøren eller en lokal modell på maskinen." }) },
  };
  assert.equal(rydd(logg, g, () => true).fjernet.length, 1);
});

test("en post fra --tekst med et sted i koden blir liggende når noe av forslaget står der, også med uttrykk i strengen", () => {
  const kode = "throw new Error(`Fant ikke et ledig filnavn for ${navn}. Velg et annet navn.`);";
  const { kjeder } = kodestrenger(kode);
  const tekster = kjeder.flatMap((k) => varianter(k));
  assert.ok(tekster.includes("Fant ikke et ledig filnavn for {navn}. Velg et annet navn."));
  assert.ok(tekster.includes("Fant ikke et ledig filnavn for 3. Velg et annet navn."));
  const g = grunnlag([], [kode]);
  const logg: Logg = {
    format: 1,
    overstyr: {},
    poster: {
      "0000000000000001": post("tekst:ui:src/figur/lag-figur.ts:25", { utfall: "avvist", forslag: "Fant ikke et ledig filnavn for fravær. Velg et nytt navn." }),
      "0000000000000002": post("tekst:ui:src/figur/lag-figur.ts:30", { utfall: "avvist", forslag: "Denne meldingen er fjernet fra koden for lenge siden." }),
      "0000000000000003": post("tekst:ui:src/figur/lag-figur.ts:31", { utfall: "godtatt" }),
    },
  };
  const r = rydd(logg, g, () => true);
  assert.deepEqual(Object.keys(r.logg.poster).sort(), ["0000000000000001", "0000000000000003"]);
});

test("en post fra --tekst uten sted må ha minst halvparten av forslaget et sted, og et avsnitt fra markdown vurderes etter hashen", () => {
  assert.equal(andelSomFinnes("Leiv lagrer innloggingen i en egen mappe for hver kobling.", normaliser("Leiv lagrer innloggingen i en egen mappe for hver kobling.")), 1);
  assert.equal(andelSomFinnes("Kort tekst.", "noe annet"), undefined);
  const kode = 'const t = "Port 4417 på 127.0.0.1 er i bruk av et annet program. Lukk programmet og prøv igjen.";';
  const avsnitt = "Kortet viser hele kommandoen i mono, og en dempet linje under forklarer valget.";
  const g = grunnlag([avsnitt], [kode]);
  const logg: Logg = {
    format: 1,
    overstyr: {},
    poster: {
      // Det meste står i koden.
      "0000000000000001": post("tekst", { utfall: "avvist", forslag: "Port 4417 på 127.0.0.1 er i bruk av et annet program. Lukk det og prøv igjen." }),
      // Bare én vending står igjen.
      "0000000000000002": post("tekst", { utfall: "avvist", forslag: "Bruk ditt eksisterende abonnement, eller lukk programmet og prøv igjen senere i dag." }),
      // Et avsnitt fra markdown som er endret etterpå (hashen finnes ikke).
      "0000000000000003": post("tekst", { utfall: "avvist", forslag: "Kortet viser hele kommandoen i mono, og en dempet linje under forklarer det." }),
    },
  };
  const r = rydd(logg, g, () => true);
  assert.deepEqual(Object.keys(r.logg.poster), ["0000000000000001"]);
});

test("overstyringer for tekster og filer som ikke finnes, fjernes", () => {
  const g = grunnlag(["Teksten står."]);
  const logg: Logg = {
    format: 1,
    overstyr: { [hashTekst("Teksten står.")]: { mal: "bokmål" }, "0123456789abcdef": { mal: "bokmål" }, "kurs/borte.md": { mal: "bokmål" } } as Logg["overstyr"],
    poster: {},
  };
  const r = rydd(logg, g, (f) => f !== "kurs/borte.md");
  assert.deepEqual(Object.keys(r.logg.overstyr), [hashTekst("Teksten står.")]);
  assert.deepEqual(r.overstyring.sort(), ["0123456789abcdef", "kurs/borte.md"]);
});
