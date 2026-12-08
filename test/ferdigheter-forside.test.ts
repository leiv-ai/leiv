/**
 * Ferdigheter:
 * - Toppen av SKILL.md (front matter) leses med YAML-lister, verdier i anførselstegn og verdier over flere linjer.
 *   Det som ikke kan leses, gir en advarsel med linjenummer i stedet for å forsvinne eller bli feil uten varsel.
 * - Bare brukerens egne ferdigheter (~/.leiv/ferdigheter) er «Egen». En ferdighet fra arbeidsmappen merkes
 *   «Arbeidsmappe», og Leivs egne får ikke merke.
 * Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ferdigheter-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;

const { tolkFrontmatter, listFerdigheter, lesFerdighet } = await import("../src/innhold.ts");
const { ferdighetsmerke } = await import("../ui/src/ferdigheter.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

test("enkle felt leses som før, også med kolon i verdien og anførselstegn rundt", () => {
  const { data, kropp, advarsler } = tolkFrontmatter("---\nnavn: test\ntittel: Prøve: med kolon\nkategori: 'jus'\nbeskrivelse: \"Kort\"\n---\n# Hei");
  assert.deepEqual(data, { navn: "test", tittel: "Prøve: med kolon", kategori: "jus", beskrivelse: "Kort" });
  assert.equal(kropp, "# Hei");
  assert.deepEqual(advarsler, []);
  // Windows-linjeskift og byte order mark (Notisblokk) gir samme resultat.
  const crlf = tolkFrontmatter("﻿---\r\nnavn: test\r\ntittel: Hei\r\n---\r\nKropp");
  assert.deepEqual(crlf.data, { navn: "test", tittel: "Hei" });
  assert.equal(crlf.kropp, "Kropp");
  // Uten topp er alt kroppen.
  assert.deepEqual(tolkFrontmatter("# Bare tekst"), { data: {}, kropp: "# Bare tekst", advarsler: [] });
});

test("YAML-lister for kilder, med og uten innrykk, og som [a, b]", () => {
  const liste = tolkFrontmatter(
    ["---", "navn: kildesjekk", "kilder:", "  - forvaltningsloven § 24", '  - "Sivilombudet, sak 2024/1"', "  - 'Kari''s notat'", "kategori: jus", "---", "x"].join("\n"),
  );
  assert.equal(liste.data.kilder, "forvaltningsloven § 24, Sivilombudet, sak 2024/1, Kari's notat");
  assert.equal(liste.data.kategori, "jus", "feltet etter listen leses også");
  assert.deepEqual(liste.advarsler, []);
  assert.equal(tolkFrontmatter("---\nkilder:\n- offentleglova\n- Lovdata\n---\n").data.kilder, "offentleglova, Lovdata");
  assert.equal(tolkFrontmatter('---\nkilder: [offentleglova, "Sivilombudet, 2024"]\n---\n').data.kilder, "offentleglova, Sivilombudet, 2024");
});

test("verdier over flere linjer, i anførselstegn og som blokk", () => {
  const { data, advarsler } = tolkFrontmatter(
    [
      "---",
      "beskrivelse: Lager et referat",
      "  fra notatene dine",
      'tittel: "Referat: lang',
      '  tittel"',
      "notat: >",
      "  Første linje",
      "  fortsetter her.",
      "",
      "  Nytt avsnitt.",
      "eksempel: |",
      "  linje 1",
      "  linje 2",
      "---",
      "x",
    ].join("\n"),
  );
  assert.equal(data.beskrivelse, "Lager et referat fra notatene dine");
  assert.equal(data.tittel, "Referat: lang tittel");
  assert.equal(data.notat, "Første linje fortsetter her.\nNytt avsnitt.");
  assert.equal(data.eksempel, "linje 1\nlinje 2");
  assert.deepEqual(advarsler, []);
});

test("det som ikke kan leses, gir en advarsel med linjenummer", () => {
  const { data, advarsler } = tolkFrontmatter(
    ["---", "navn: rar", "meta:", "  forfatter: Kari", "en linje uten kolon", 'tittel: "Hei" og mer', 'beskrivelse: "aldri lukket', "---", "x"].join("\n"),
  );
  assert.equal(data.navn, "rar");
  assert.equal(data.meta, undefined, "felt inne i felt leses ikke som tekst");
  assert.equal(data.tittel, "Hei");
  assert.equal(data.beskrivelse, "aldri lukket");
  assert.deepEqual(advarsler, [
    "Linje 3: «meta» har felt inne i feltet, som Leiv ikke leser.",
    "Linje 5: «en linje uten kolon» ble ikke lest. Skriv «navn: verdi».",
    "Linje 6: «og mer» etter anførselstegnet i «tittel» ble ikke lest.",
    "Linje 7: Anførselstegnet i «beskrivelse» lukkes ikke. Verdien er lest uten anførselstegn.",
  ]);
  assert.deepEqual(tolkFrontmatter("---\nnavn: uten slutt\n").advarsler, ["Toppen av filen starter med ---, men slutter ikke med en linje med ---."]);
});

test("tom topp, kommentarer, [a, b] over flere linjer, blokk med innrykk og felt inne i listepunkter", () => {
  // En tom topp er ingen feil, og kroppen er resten av filen.
  assert.deepEqual(tolkFrontmatter("---\n---\n# Kropp"), { data: {}, kropp: "# Kropp", advarsler: [] });
  // Kommentarer i og over listen hører ikke til kildene.
  const kommentert = tolkFrontmatter("---\nkilder: # de viktigste\n  # - utgått kilde\n  - forvaltningsloven\n  - offentleglova\nnavn: k\n---\nx");
  assert.deepEqual(kommentert.data, { kilder: "forvaltningsloven, offentleglova", navn: "k" });
  assert.deepEqual(kommentert.advarsler, []);
  assert.equal(tolkFrontmatter("---\nbeskrivelse: Første del\n  # ikke med\n  og andre del\n---\nx").data.beskrivelse, "Første del og andre del");
  // [a, b] over flere linjer, og en som aldri lukkes.
  assert.equal(tolkFrontmatter("---\nkilder: [forvaltningsloven,\n  offentleglova]\n---\nx").data.kilder, "forvaltningsloven, offentleglova");
  assert.deepEqual(tolkFrontmatter("---\nkilder: [fvl, offl] # de to viktigste\n---\nx").data, { kilder: "fvl, offl" });
  const apen = tolkFrontmatter("---\nkilder: [forvaltningsloven,\n  offentleglova\nnavn: k\n---\nx");
  assert.equal(apen.data.kilder, undefined);
  assert.equal(apen.data.navn, "k");
  assert.deepEqual(apen.advarsler, ["Linje 2: Listen i «kilder» slutter ikke med ]. Feltet ble ikke lest."]);
  // Blokk med innrykksmarkør.
  assert.equal(tolkFrontmatter("---\nbeskrivelse: |2\n  linje 1\n  linje 2\n---\nx").data.beskrivelse, "linje 1\nlinje 2");
  // Listepunkter med felt inne i seg blir ikke slått sammen til én rar tekst uten varsel.
  const punkter = tolkFrontmatter("---\nkilder:\n  - navn: fvl\n    lenke: https://lovdata.no\n  - offentleglova\n---\nx");
  assert.equal(punkter.data.kilder, "navn: fvl, offentleglova");
  assert.deepEqual(punkter.advarsler, ["Linje 2: Punktene i «kilder» har felt inne i seg, som Leiv ikke leser. Bare første linje i hvert punkt er med."]);
});

test("egne ferdigheter og ferdigheter fra arbeidsmappen merkes hver for seg, med advarslene", () => {
  const skriv = (mappe: string, navn: string, innhold: string) => {
    fs.mkdirSync(path.join(mappe, navn), { recursive: true });
    fs.writeFileSync(path.join(mappe, navn, "SKILL.md"), innhold);
  };
  skriv(path.join(hjem, "ferdigheter"), "min-sjekk", "---\nnavn: min-sjekk\ntittel: Min sjekk\nkilder:\n  - forvaltningsloven\n  - offentleglova\n---\nSlik sjekker jeg.");
  skriv(path.join(arbeid, ".leiv", "ferdigheter"), "var-rutine", "---\nnavn: var-rutine\ntittel: Vår rutine\nmeta:\n  eier: Kari\n---\nSlik gjør vi det.");

  const alle = listFerdigheter(arbeid);
  const egen = alle.find((f) => f.navn === "min-sjekk")!;
  const prosjekt = alle.find((f) => f.navn === "var-rutine")!;
  const innebygd = alle.find((f) => f.navn === "klarsprak")!;
  assert.deepEqual([egen.kilde, egen.egen], ["egen", true]);
  assert.deepEqual([prosjekt.kilde, prosjekt.egen], ["prosjekt", false]);
  assert.deepEqual([innebygd.kilde, innebygd.egen], ["innebygd", false]);
  assert.equal(egen.kilder, "forvaltningsloven, offentleglova", "listen i toppen blir kilder");
  assert.equal(egen.advarsler, undefined);
  assert.deepEqual(prosjekt.advarsler, ["Linje 4: «meta» har felt inne i feltet, som Leiv ikke leser."]);
  assert.equal(lesFerdighet("var-rutine", arbeid)?.innhold, "Slik gjør vi det.");

  assert.deepEqual(ferdighetsmerke(egen), { tekst: "Egen", forklaring: "Laget av deg, i ~/.leiv/ferdigheter" });
  assert.deepEqual(ferdighetsmerke(prosjekt), { tekst: "Arbeidsmappe", forklaring: "Fra .leiv/ferdigheter i arbeidsmappen" });
  assert.equal(ferdighetsmerke(innebygd), null);
  // En eldre server uten «kilde» (bare «egen»).
  assert.equal(ferdighetsmerke({ egen: true })?.tekst, "Egen");
  assert.equal(ferdighetsmerke({ egen: false }), null);
});

test("siden Ferdigheter bruker merket, ikke «egen» alene", () => {
  const side = fs.readFileSync(new URL("../ui/src/sider/Ferdigheter.tsx", import.meta.url), "utf8");
  assert.match(side, /ferdighetsmerke\(f\)/);
  assert.doesNotMatch(side, /f\.egen &&/);
  assert.match(side, /Leiv kunne ikke lese alt i toppen av SKILL\.md/);
});
