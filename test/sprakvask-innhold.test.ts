/**
 * Språkvask av innhold (npm run sprakvask): uttrekket av tekst fra moduler, filmer og spor.json, beskyttelsen av UI-ord,
 * kode og lenker, målformgjettingen, hashingen, forslagene (med en falsk Borealis), registreringen i loggen og
 * innskrivingen i filene. Ingen av testene trenger Ollama. Porten selv står i test/kurs-sprakvask.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  beskytt,
  blandetMal,
  delMarkdown,
  erData,
  erEngelsk,
  gjenopprett,
  gjettMal,
  hashTekst,
  jsonStrengplasser,
  normaliser,
  uttrekkFil,
  uttrekkKurs,
  uttrekkMarkdown,
  uttrekkSnutt,
  uttrekkSpor,
  casebeskyttelse,
  CASEFELT,
  kursfiler,
  uttrekkCase,
  uttrekkTekstliste,
  type Malform,
  type Segment,
} from "../scripts/sprakvask/uttrekk.ts";
import { erFerdig, lesLogg, loggTekst, mangelTekst, mangler, registrer, skrivLogg, tomLogg, type Forslagsfil, type Logg } from "../scripts/sprakvask/logg.ts";
import { Vaskefeil, delSamletSvar, kontroller, lagForslag, ordDiff, paragrafFeil, rapport, type Vaskefunksjon } from "../scripts/sprakvask/vask.ts";
import { skrivInn } from "../scripts/sprakvask/skriv-inn.ts";

const ROT = path.resolve(import.meta.dirname, "..");
const FIKSTUR = path.join(ROT, "test", "fixtures", "sprakvask");
const MODUL = fs.readFileSync(path.join(FIKSTUR, "modul.md"), "utf8");
const SNUTT = fs.readFileSync(path.join(FIKSTUR, "snutt.json"), "utf8");

const steder = (s: Segment[]) => s.map((x) => [x.sted, x.tekst]);

/* ---------- Uttrekk: moduler ---------- */

test("modul: forside, overskrifter, avsnitt, punkter, sitater, celler, oppdrag og quiz, i rekkefølge", () => {
  const u = uttrekkMarkdown("kurs/99-provemodul.md", MODUL);
  assert.deepEqual(steder(u.segmenter), [
    ["L3 tittel", "Prøvemodul for språkvask"],
    ["L4 korttittel", "Prøvemodul"],
    ["L7 mal", "Du kan sende en tekst til språkvask."],
    ["L9 overskrift", "Prøvemodul for språkvask"],
    ["L11 avsnitt", "Første avsnitt går over to linjer i fila."],
    ["L14 overskrift", "En seksjon"],
    ["L16 punkt", "Trykk «Tillat» når Leiv spør."],
    ["L17 punkt", "Les mer i [veiledningen](https://example.no/veiledning) og filen `notat.md`. Punktet fortsetter her."],
    ["L19 punkt", "Åpne Innstillinger › «Språk og Borealis»."],
    ["L21 tabell r0 k0", "Del"],
    ["L21 tabell r0 k1", "Forklaring"],
    ["L23 tabell r1 k1", "Tjenesten nøkkelen hører til"],
    ["L26 sitat", "**Tips:** Et tips over to linjer."],
    ["L37 avsnitt", "Eg vil ikkje at du skal endre noko i denne teksten."],
    ["L39 avsnitt", "**Dato:** 30. november 2026"],
    ["L40 avsnitt", "**Til stede:** Tor Eide"],
    ["L42 overskrift", "Øvelse"],
    ["L44 oppdrag", "Lag mappen ovelse i arbeidsmappen min. Ikke endre andre filer."],
    ["L48 overskrift", "Sjekk deg selv"],
    ["L49 quiz[0].sporsmal", "Hva gjør du når Leiv spør?"],
    ["L49 quiz[0].alternativer[0]", "Trykker «Tillat»"],
    ["L49 quiz[0].alternativer[1]", "Venter på at noen andre svarer"],
    ["L49 quiz[0].forklaring", "Du bestemmer selv."],
  ]);
  // Det som ikke er med, og hvorfor. ```snutt hoppes over uten melding.
  assert.deepEqual(
    u.hoppet.map((h) => [h.sted, h.grunn.split(" (")[0]]),
    [
      ["L23 tabell r1 k0", "ingen tekst å vaske"],
      ["L24 tabell r2 k0", "personnavn"],
      ["L24 tabell r2 k1", "ingen tekst å vaske"],
      ["L33 kode", "kodeblokk"],
    ],
  );
  assert.ok(!u.segmenter.some((s) => s.tekst.includes("01-forste-oppdrag") || s.tekst.includes("print(")));
  assert.equal(u.segmenter[0]!.id, "kurs/99-provemodul.md:L3 tittel");
});

test("modul: plasseringen peker på teksten i fila (markdown og quizens JSON)", () => {
  const u = uttrekkMarkdown("m.md", MODUL);
  for (const s of u.segmenter) {
    if (s.plass.type === "md") {
      assert.equal(MODUL.slice(s.plass.fra, s.plass.fra + s.plass.raa.length), s.plass.raa, s.sted);
      assert.equal(normaliser(s.plass.raa.replace(/\n>\s?/g, " ")), normaliser(s.tekst), s.sted);
    } else {
      const base = s.plass.blokk!;
      const span = jsonStrengplasser(MODUL.slice(base)).get(JSON.stringify(s.plass.sti))!;
      assert.equal(JSON.parse(MODUL.slice(base + span[0], base + span[1])), s.tekst, s.sted);
    }
  }
});

test("markdown: hardt linjeskift gir egne blokker, og en tabell uten tekst gir ingen", () => {
  const { blokker } = delMarkdown("Linje én  \nLinje to\\\nLinje tre\n\n| 1 | 2 |\n|---|---|\n");
  assert.deepEqual(
    blokker.map((b) => b.tekst),
    ["Linje én", "Linje to", "Linje tre", "1", "2"],
  );
});

/* ---------- Uttrekk: filmer og spor ---------- */

test("film: tekstene brukeren ser eller får lest opp er med", () => {
  const u = uttrekkSnutt("kurs/snutter/prove.json", SNUTT);
  const s = new Map(u.segmenter.map((x) => [x.sted, x.tekst]));
  const med: [string, string][] = [
    ["tittel", "Prøvefilm for språkvask"],
    ["beskrivelse", "En liten film med de fleste feltene."],
    ["kapitler[0].tittel", "Begynnelsen"],
    ["scener[0].alt", "Natthimmel med nordlys og tittelen på filmen."],
    ["scener[0].elementer[0].undertittel", "Alle feltene på ett sted."],
    ["scener[1].alt[0].tekst", "Hanne skriver et oppdrag i Leiv."],
    ["scener[1].elementer[1].sidepanel.samtaler[0].tittel", "Skriv et svar til innbyggeren."],
    ["scener[1].elementer[1].visninger[0].visning.skrivefelt.hendelser[0].tekst", "Skriv et svar til innbyggeren."],
    ["scener[1].elementer[1].visninger[0].visning.skrivefelt.hendelser[2].tekst", "Bruk et vennlig språk."],
    ["scener[1].elementer[1].visninger[1].visning.meldinger[0].tekst", "Skriv et svar til innbyggeren."],
    ["scener[1].elementer[1].visninger[1].visning.meldinger[2].forhandsvisning.innhold L1 overskrift", "Svar på henvendelsen"],
    ["scener[1].elementer[1].visninger[1].visning.meldinger[3].forhandsvisning.innhold +2", "Med vennlig hilsen"],
    ["scener[1].elementer[1].visninger[1].visning.meldinger[4].tekst L1 avsnitt", "Jeg har skrevet **svar.md**. Fristen er 14. desember."],
    ["scener[1].elementer[1].visninger[1].visning.meldinger[4].tekst L5 tabell r1 k0", "Svar på klagen"],
    ["scener[1].elementer[1].visninger[2].visning.kjoringer[0].etter", "Takk for at du skrev til oss."],
    ["scener[1].elementer[1].popovere[0].felt[0].skriv.tekst", "Svar alltid i klarspråk."],
    ["scener[1].elementer[2].tekst", "Skriv oppdraget med dine egne ord."],
    ["scener[1].elementer[3].tekst", "Her skriver du."],
    ["scener[2].elementer[0].blokker[0].tekst", "Vi har mottatt henvendelsen din og svarer innen fristen."],
    ["scener[2].elementer[0].blokker[1].punkter[1]", "Klag innen tre uker"],
    ["scener[2].elementer[0].kommentarer[0].tekst", "Skriv heller «Takk for»."],
    ["scener[2].elementer[4].emne", "Svar på spørsmålet ditt"],
    ["scener[2].elementer[4].tekst L3 avsnitt", "Takk for spørsmålet ditt."],
  ];
  for (const [sted, tekst] of med) assert.equal(s.get(sted), tekst, sted);
  assert.deepEqual(u.ukjente, []);
});

test("film: knapper, menyer, verktøytekst, filnavn, personnavn, kode og lovtekst er ikke med", () => {
  const u = uttrekkSnutt("f.json", SNUTT);
  const tekster = u.segmenter.map((s) => s.tekst).join("\n");
  for (const ute of [
    "Hanne Larsen", // personkort og signatur
    "Saksbehandler, Fjordvik kommune", // fast rolle
    "Budsjett 2027", // prosjektnavn
    "Hva skal vi jobbe med i dag?", // UI-tekst
    "@inn", // omtale av fil
    "henvendelse.docx",
    "les_fil",
    "Stoppet", // systemlinje fra appen
    "Det vises til Deres henvendelse.", // før-teksten i språkvasken
    "taushetsplikt",
    "Enhver som utfører tjeneste", // lovtekst
    "Nytt prosjekt", // dialogtittel og knapper
    "Avbryt",
    "Instrukser",
    "python3 figur.py",
    "print('hei')",
    "Sky – sendes til Anthropic", // verktøytips ved pekeren
    "2026/418",
    "14. desember\n", // datocelle
  ]) {
    assert.ok(!tekster.includes(ute), `«${ute}» skal ikke være med`);
  }
  const grunner = new Map(u.hoppet.map((h) => [h.sted, h.grunn]));
  assert.match(grunner.get("scener[2].elementer[1].ledd")!, /lovtekst/);
  assert.match(grunner.get("scener[1].elementer[1].popovere[0].tittel")!, /appens knapper/);
  assert.match(grunner.get("scener[1].elementer[1].visninger[1].visning.meldinger[1].steg")!, /stegtekst/);
});

test("film: markeringer og kommentarankere beskyttes, og «//» overstyrer målformen", () => {
  const u = uttrekkSnutt("f.json", SNUTT);
  const svar = u.segmenter.find((s) => s.sted.endsWith("meldinger[4].tekst L1 avsnitt"))!;
  assert.deepEqual(svar.beskytt, ["Fristen er 14. desember"]);
  const avsnitt = u.segmenter.find((s) => s.sted === "scener[2].elementer[0].blokker[0].tekst")!;
  assert.deepEqual(avsnitt.beskytt?.sort(), ["Vi har mottatt", "svarer innen fristen"]);
  const nn = u.segmenter.filter((s) => s.sted.startsWith("scener[2].elementer[3]."));
  assert.equal(nn.length, 3);
  assert.ok(nn.every((s) => s.mal === "nynorsk" && s.malSatt));
  // Plasseringen i JSON: strengen på stien, fra tegn `fra`.
  for (const s of u.segmenter) {
    assert.equal(s.plass.type, "json");
    if (s.plass.type !== "json") continue;
    let v: unknown = JSON.parse(SNUTT);
    for (const d of s.plass.sti) v = (v as Record<string | number, unknown>)[d];
    assert.equal((v as string).slice(s.plass.fra, s.plass.fra + s.plass.raa.length), s.plass.raa, s.sted);
  }
});

test("film: et ukjent felt med tekst meldes, så FELTLISTE kan holdes komplett", () => {
  const u = uttrekkSnutt(
    "f.json",
    JSON.stringify({ format: 1, tittel: "Film", scener: [{ alt: "Bilde.", elementer: [{ type: "bildetekst", tekst: "Hei.", nyttFelt: "Ny tekst her" }] }] }),
  );
  assert.deepEqual(
    u.ukjente.map((x) => [x.sted, x.grunn]),
    [["scener[0].elementer[0].nyttFelt", "ukjent felt «nyttFelt» i «bildetekst»"]],
  );
});

test("spor.json: tittel, linje og punktene i «laerer»", () => {
  const u = uttrekkSpor(
    "kurs/spor.json",
    JSON.stringify({ format: 1, spor: [{ id: "forskning", tittel: "Forskning og utdanning", linje: "For deg som forsker.", laerer: ["lese litteratur", "skrive og formidle"], moduler: ["01-a"] }] }),
  );
  assert.deepEqual(steder(u.segmenter), [
    ["spor[0].tittel", "Forskning og utdanning"],
    ["spor[0].linje", "For deg som forsker."],
    ["spor[0].laerer[0]", "lese litteratur"],
    ["spor[0].laerer[1]", "skrive og formidle"],
  ]);
});

test("uttrekkFil velger modul, film eller spor etter fila", () => {
  assert.equal(uttrekkFil(ROT, "test/fixtures/sprakvask/modul.md").segmenter[0]!.fil, "test/fixtures/sprakvask/modul.md");
  assert.ok(uttrekkFil(ROT, "test/fixtures/sprakvask/snutt.json").segmenter.some((s) => s.sted === "kapitler[0].tittel"));
});

/* ---------- Beskyttelse ---------- */

test("beskyttelse: kode, lenkemål, e-post, filnavn, omtaler, menystier og versaler blir plassholdere, «sitater» står synlige", () => {
  const t =
    "Trykk «Tillat», åpne Innstillinger › «Språk og Borealis», kjør `npm test`, les [veiledningen](https://example.no/a), skriv til ola@fjordvik.example om referat-2026.md, @notater og UTKAST i E2.";
  const b = beskytt(t);
  assert.equal(b.tekst, "Trykk «Tillat», åpne ⟦8⟧, kjør ⟦1⟧, les [veiledningen]⟦2⟧, skriv til ⟦3⟧ om ⟦5⟧, ⟦4⟧ og ⟦6⟧ i ⟦7⟧.");
  assert.deepEqual(b.verdier, [
    "`npm test`",
    "(https://example.no/a)",
    "ola@fjordvik.example",
    "@notater",
    "referat-2026.md",
    "UTKAST",
    "E2",
    "Innstillinger › «Språk og Borealis»",
  ]);
  assert.deepEqual(b.sitater, ["«Tillat»"]);
  assert.deepEqual(gjenopprett(b.tekst, b.verdier, 1, b.sitater), { tekst: t, feil: [], advarsler: [] });
});

test("beskyttelse: mappenavn og id-er med bindestrek, men ikke vanlige ord", () => {
  const b = beskytt("Lag mappen ovelse-personvern for e-post og API-nøkler til en ph.d.-kandidat.");
  assert.equal(b.tekst, "Lag mappen ⟦1⟧ for e-post og API-nøkler til en ph.d.-kandidat.");
});

test("beskyttelse: avsnittsnumre med ¶ står urørt", () => {
  const b = beskytt("I ¶5 er problemstillingen smalere enn i ¶ 2 og ¶3–4.");
  assert.equal(b.tekst, "I ⟦1⟧ er problemstillingen smalere enn i ⟦2⟧ og ⟦3⟧.");
  assert.deepEqual(b.verdier, ["¶5", "¶ 2", "¶3–4"]);
});

test("beskyttelse: lenketeksten vaskes, men lenkemålet står", () => {
  const b = beskytt("Se [denne siden](https://example.no) for mer.");
  assert.equal(b.tekst, "Se [denne siden]⟦1⟧ for mer.");
});

test("beskyttelse: en markering som står to ganger, får to plassholdere", () => {
  const b = beskytt("Ny frist. Ny frist igjen.", ["Ny frist"]);
  assert.equal(b.tekst, "⟦1⟧. ⟦2⟧ igjen.");
  assert.deepEqual(gjenopprett("⟦1⟧. ⟦2⟧ en gang til.", b.verdier), { tekst: "Ny frist. Ny frist en gang til.", feil: [], advarsler: [] });
});

test("beskyttelse: markeringer med sitater inni, og sitater i flere nivåer", () => {
  const b = beskytt("Fristen er «14. desember», sa hun: «Skriv «Tillat» nå».", ["Fristen er «14. desember»"]);
  assert.equal(b.tekst, "⟦1⟧, sa hun: «Skriv «Tillat» nå».");
  assert.deepEqual(b.sitater, ["«Skriv «Tillat» nå»"]);
  assert.equal(gjenopprett(b.tekst, b.verdier, 1, b.sitater).tekst, "Fristen er «14. desember», sa hun: «Skriv «Tillat» nå».");
});

test("gjenoppretting: manglende, doble og ukjente plassholdere gjør forslaget utrygt", () => {
  const b = beskytt("Kjør `a` og så `b`.");
  assert.deepEqual(gjenopprett("Kjør ⟦1⟧.", b.verdier).feil, ["Beskyttet tekst mangler i forslaget: «`b`»"]);
  assert.deepEqual(gjenopprett("Kjør ⟦1⟧ og ⟦1⟧ og ⟦2⟧.", b.verdier).feil, ["Beskyttet tekst står 2 ganger i forslaget: «`a`»"]);
  assert.deepEqual(gjenopprett("⟦1⟧ ⟦2⟧ ⟦3⟧", b.verdier).feil, ["Ukjent plassholder ⟦3⟧ i forslaget."]);
  // Mellomrom inni plassholderen tåles.
  assert.equal(gjenopprett("Kjør ⟦ 1 ⟧ og ⟦2⟧.", b.verdier).tekst, "Kjør `a` og `b`.");
  // Mellomrommet Borealis av og til tar bort ved en plassholder, settes inn igjen.
  const kommando = beskytt("Kjør python3 figur.py nå.");
  assert.equal(kommando.tekst, "Kjør python3 ⟦1⟧ nå.");
  assert.deepEqual(gjenopprett("Kjør python3⟦1⟧nå.", kommando.verdier), { tekst: "Kjør python3 figur.py nå.", feil: [], advarsler: [] });
});

test("sitater: et endret sitat settes tilbake med advarsel, et sitat som mangler, gjør forslaget utrygt", () => {
  const original = "Språklova § 9 sier: «Offentlege organ skal kommunisere på eit klart språk.» Trykk «Tillat».";
  const b = beskytt(original);
  // Borealis oversatte sitatet til bokmål (funnet i prøven på modul 05).
  const r = gjenopprett("Språkloven § 9 sier: «Offentlige organer skal kommunisere på et klart språk.» Trykk «Tillat».", b.verdier, 1, b.sitater);
  assert.equal(r.tekst, "Språkloven § 9 sier: «Offentlege organ skal kommunisere på eit klart språk.» Trykk «Tillat».");
  assert.deepEqual(r.feil, []);
  assert.deepEqual(r.advarsler, [
    "Borealis endret «Offentlege organ skal kommunisere på eit klart språk.» til «Offentlige organer skal kommunisere på et klart språk.». Sitatet er satt tilbake; les setningen rundt.",
  ]);
  const borte = gjenopprett("Språklova § 9 sier at det offentlige skal skrive klart. Trykk «Tillat».", b.verdier, 1, b.sitater);
  assert.deepEqual(borte.feil, ["Sitat eller UI-ord mangler i forslaget: «Offentlege organ skal kommunisere på eit klart språk.»"]);
});

/* ---------- Målform, hash og data ---------- */

test("målform: nynorsk ved typiske nynorskord, ellers bokmål", () => {
  assert.equal(gjettMal("Eg vil ikkje at du skal endre noko."), "nynorsk");
  assert.equal(gjettMal("Kva skal vi gjere med opplysningane?"), "nynorsk");
  assert.equal(gjettMal("Jeg vil ikke at du skal endre noe."), "bokmål");
  assert.equal(gjettMal("Offentleglova § 14 gjelder for kommunen."), "bokmål");
  assert.equal(gjettMal("Øvelse"), "bokmål");
  // Et sitat på nynorsk gjør ikke avsnittet nynorsk (funnet i prøven med ekte Borealis på modul 05).
  assert.equal(gjettMal("Språklova § 9 sier: «Offentlege organ skal kommunisere på eit klart og korrekt språk som er tilpassa målgruppa.» Klarspråk lønner seg."), "bokmål");
});

test("målform: overstyring per fil, per tekst og for hele kjøringen går foran gjetningen", () => {
  const md = "# Tittel\n\nJeg skriver bokmål her.\n\nEg skriv nynorsk her, ikkje bokmål.\n";
  const gjettet = uttrekkMarkdown("a.md", md).segmenter.map((s) => s.mal);
  assert.deepEqual(gjettet, ["bokmål", "bokmål", "nynorsk"]);
  const perFil = uttrekkMarkdown("a.md", md, { overstyr: { "a.md": { mal: "nynorsk" } } }).segmenter;
  // Filen sier nynorsk; gjetningen for den nynorske teksten er uansett nynorsk.
  assert.deepEqual(perFil.map((s) => [s.mal, s.malSatt]), [["nynorsk", true], ["nynorsk", true], ["nynorsk", true]]);
  const perTekst = uttrekkMarkdown("a.md", md, { overstyr: { [hashTekst("Jeg skriver bokmål her.")]: { mal: "nynorsk" } } }).segmenter;
  assert.deepEqual(perTekst.map((s) => s.mal), ["bokmål", "nynorsk", "nynorsk"]);
  const alle = uttrekkMarkdown("a.md", md, { mal: "bokmål" }).segmenter;
  assert.ok(alle.every((s) => s.mal === "bokmål" && s.malSatt));
});

test("hash: av den normaliserte teksten, 16 heksadesimale tegn", () => {
  const h = hashTekst("Trykk «Tillat» for å lagre.");
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.equal(hashTekst("  Trykk «Tillat»\nfor å   lagre. "), h);
  assert.equal(hashTekst("Trykk «Tillat» for å lagre.".normalize("NFD")), h);
  assert.notEqual(hashTekst("Trykk «Tillat» for å lagre"), h);
  assert.notEqual(hashTekst("Trykk «Avslå» for å lagre."), h);
});

test("data og engelsk tekst skilles ut", () => {
  assert.equal(erData("Hanne Larsen"), "personnavn");
  assert.equal(erData("Tor"), "personnavn");
  assert.equal(erData("referat-2026-11-30.md"), "filnavn");
  assert.equal(erData("lars.revisor@fjordvik.example"), "e-postadresse");
  assert.equal(erData("14. desember"), "dato");
  assert.equal(erData("4,2"), "tall");
  assert.equal(erData("Ny mal for vedtaksbrev"), undefined);
  assert.equal(erEngelsk("The effect of screen time on sleep in adolescents"), true);
  assert.equal(erEngelsk("Effekten av skjermtid på søvn"), false);
});

/* ---------- Forslag med en falsk Borealis ---------- */

function falskBorealis(regler: [RegExp, string][], valg: { slaSammen?: boolean } = {}) {
  const kall: { tekst: string; mal: Malform }[] = [];
  const vask: Vaskefunksjon = async (tekst, { mal }) => {
    kall.push({ tekst, mal });
    let ut = tekst;
    for (const [fra, til] of regler) ut = ut.replace(fra, til);
    // Slår sammen linjene i en nummerert liste, så antallet ikke stemmer.
    if (valg.slaSammen && /^1\. /.test(tekst)) ut = ut.replace(/\n\d+\. /g, " ");
    return { vasket: true, tekst: ut, modell: "falsk", advarsler: [] };
  };
  return { vask, kall };
}

const seg = (n: number, tekst: string, fil = "kurs/a.md"): Segment => ({
  id: `${fil}:L${n} avsnitt`,
  fil,
  sted: `L${n} avsnitt`,
  tekst,
  mal: gjettMal(tekst),
  plass: { type: "md", fra: 0, raa: tekst },
});

test("forslag: korte tekster fra samme fil samles i én forespørsel, lange vaskes alene, og like tekster én gang", async () => {
  const b = falskBorealis([[/\bfila\b/g, "filen"]]);
  const segmenter = [
    seg(1, "Åpne fila."),
    seg(2, "Lagre fila nå."),
    seg(3, "Åpne fila."),
    seg(4, "Dette er et langt avsnitt som har mange ord, mer enn tjue, slik at det må vaskes for seg selv og ikke sammen med andre korte tekster i fila."),
    seg(5, "Trykk «Tillat»."),
  ];
  const f = await lagForslag(segmenter, { vask: b.vask, modell: "falsk", logg: tomLogg() });
  assert.equal(b.kall.length, 2);
  assert.equal(b.kall[0]!.tekst, "1. Åpne fila.\n2. Lagre fila nå.\n3. Trykk «Tillat».");
  assert.equal(f.poster.length, 4);
  const åpne = f.poster.find((p) => p.original === "Åpne fila.")!;
  assert.equal(åpne.borealis, "Åpne filen.");
  assert.deepEqual(åpne.steder.map((s) => s.sted), ["L1 avsnitt", "L3 avsnitt"]);
  assert.equal(åpne.samlet, true);
  assert.equal(åpne.diff, "Åpne [-fila.-] {+filen.+}");
  const tillat = f.poster.find((p) => p.original === "Trykk «Tillat».")!;
  assert.equal(tillat.beslutning, "uendret");
  assert.equal(tillat.endret, false);
});

test("forslag: stemmer ikke antallet linjer, vaskes de korte tekstene én og én", async () => {
  const b = falskBorealis([[/\bfila\b/g, "filen"]], { slaSammen: true });
  const f = await lagForslag([seg(1, "Åpne fila."), seg(2, "Lagre fila.")], { vask: b.vask, modell: "falsk", logg: tomLogg() });
  assert.deepEqual(
    b.kall.map((k) => k.tekst),
    ["1. Åpne fila.\n2. Lagre fila.", "Åpne fila.", "Lagre fila."],
  );
  assert.deepEqual(
    f.poster.map((p) => [p.borealis, p.samlet ?? false]),
    [
      ["Åpne filen.", false],
      ["Lagre filen.", false],
    ],
  );
});

test("forslag: plassholdere nummereres per tekst i en samlet forespørsel og flyttes tilbake", async () => {
  const b = falskBorealis([]);
  const f = await lagForslag([seg(1, "Kjør `npm test` nå."), seg(2, "Les notat.md eller referat.md.")], { vask: b.vask, modell: "falsk", logg: tomLogg(), samle: 8 });
  assert.equal(b.kall[0]!.tekst, "1. Kjør ⟦1⟧ nå.\n2. Les ⟦2⟧ eller ⟦3⟧.");
  assert.deepEqual(f.poster.map((p) => [p.borealis, p.trygg]), [["Kjør `npm test` nå.", true], ["Les notat.md eller referat.md.", true]]);
});

test("forslag: bufferen gjør at en ny kjøring ikke spør Borealis igjen, og beslutninger beholdes", async () => {
  const buffer = fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-buffer-"));
  const b = falskBorealis([[/\bfila\b/g, "filen"]]);
  const segmenter = [seg(1, "Åpne fila."), seg(2, "Et langt avsnitt med mange ord som vaskes alene fordi det har mer enn tjue ord, og fila nevnes også her til slutt.")];
  const f1 = await lagForslag(segmenter, { vask: b.vask, modell: "falsk", logg: tomLogg(), buffer, samle: 1 });
  assert.equal(b.kall.length, 2);
  f1.poster[0]!.beslutning = "godtatt";
  const f2 = await lagForslag(segmenter, { vask: b.vask, modell: "falsk", logg: tomLogg(), buffer, tidligere: f1 });
  assert.equal(b.kall.length, 2, "alt kommer fra bufferen");
  assert.ok(f2.poster.every((p) => p.ms === 0));
  assert.equal(f2.poster[0]!.beslutning, "godtatt");
  // En annen modell eller målform gir nye forespørsler.
  await lagForslag(segmenter, { vask: b.vask, modell: "annen", logg: tomLogg(), buffer });
  assert.equal(b.kall.length, 4);
});

test("forslag: --kort og --maks begrenser kjøringen, og det som står i loggen, hoppes over", async () => {
  const b = falskBorealis([]);
  const segmenter = [seg(1, "Kort."), seg(2, "En tekst med fem ord."), seg(3, "En annen tekst med seks ord."), seg(4, "Den tredje teksten har også mange ord.")];
  const logg = tomLogg();
  logg.poster[hashTekst("En tekst med fem ord.")] = { kilde: "kurs/a.md", modell: "falsk", dato: "2026-11-30", utfall: "uendret" };
  const f = await lagForslag(segmenter, { vask: b.vask, modell: "falsk", logg, kort: 3, maks: 1 });
  assert.deepEqual(f.poster.map((p) => p.original), ["En annen tekst med seks ord."]);
});

test("forslag: endrede tall, navn som forsvinner, endrede UI-ord og ødelagte plassholdere gir advarsler", async () => {
  const b = falskBorealis([
    [/innen 3 uker/, "innen tre uker"],
    [/ la Leiv/, ""],
    [/«Tillat»/, "«Godta»"],
    [/⟦1⟧/, "filen"],
  ]);
  const f = await lagForslag(
    [
      seg(1, "Du må klage innen 3 uker etter at du fikk vedtaket i posten."),
      seg(2, "Klikk «Tillat» for å la Leiv lagre filen nå."),
      seg(3, "Leiv lagrer referat.md i mappen Møter."),
    ],
    { vask: b.vask, modell: "falsk", logg: tomLogg(), samle: 1 },
  );
  const [klage, tillat, fil] = f.poster;
  assert.deepEqual(klage!.advarsler, ["«3» finnes i originalen, men ikke i den vaskede teksten."]);
  assert.equal(klage!.trygg, true);
  // UI-ordet settes tilbake, så forslaget er trygt, men redaktøren får vite det.
  assert.equal(tillat!.borealis, "Klikk «Tillat» for å lagre filen nå.");
  assert.equal(tillat!.trygg, true);
  assert.deepEqual(tillat!.advarsler, [
    "Borealis endret «Tillat» til «Godta». Sitatet er satt tilbake; les setningen rundt.",
    "«Leiv» finnes i originalen, men ikke i forslaget.",
  ]);
  assert.equal(fil!.trygg, false);
  assert.deepEqual(fil!.advarsler, ["Beskyttet tekst mangler i forslaget: «referat.md»"]);
  assert.match(rapport(f), /utrygt/);
});

test("forslag: stopper Borealis, lagres det som er ferdig, og feilen er en Vaskefeil", async () => {
  let n = 0;
  const vask: Vaskefunksjon = async (tekst) => {
    if (++n > 1) throw new Error("Ollama sluttet å svare.");
    return { vasket: true, tekst, advarsler: [] };
  };
  const lagret: number[] = [];
  const segmenter = [seg(1, "Første tekst er her."), seg(2, "Andre tekst er her.")];
  await assert.rejects(
    lagForslag(segmenter, { vask, modell: "falsk", logg: tomLogg(), samle: 1, lagre: (f) => lagret.push(f.poster.length) }),
    (e: unknown) => e instanceof Vaskefeil && e.message === "Ollama sluttet å svare.",
  );
  assert.deepEqual(lagret, [1]);
  const nede: Vaskefunksjon = async (tekst) => ({ vasket: false, tekst, advarsler: [], kode: "ollama-nede" });
  await assert.rejects(lagForslag(segmenter, { vask: nede, modell: "falsk", logg: tomLogg() }), /Ollama kjører ikke/);
});

test("kontroll: fet skrift som forsvinner, gir advarsel", () => {
  assert.deepEqual(kontroller("Finn ut hva som er **godkjent** hos dere.", "Finn ut hva som er godkjent hos dere."), [
    "Formateringen er endret: fet skrift (**…**) er lagt til eller fjernet.",
  ]);
});

test("kontroll: et lovnavn som skrives om, gir advarsel", () => {
  assert.deepEqual(kontroller("To regler i språklova er nyttige.", "To regler i språkloven er nyttige."), [
    "Lovnavnet «språklova» er endret. Skriv det slik Lovdata gjør.",
  ]);
});

test("kontroll: mindre du-form gir advarsel", () => {
  assert.deepEqual(kontroller("Nøkler legger du inn under Kontoer.", "Nøkler legges inn under Kontoer."), [
    "Forslaget har mindre du-form (0 mot 1 «du/deg/din»). Kontroller at teksten fortsatt snakker til leseren.",
  ]);
});

test("kontroll: tekst som er kortet mye ned, gir advarsel", () => {
  assert.deepEqual(kontroller("Dette er en ganske lang setning med mange ord i seg.", "Dette er kort."), [
    "Forslaget er mye kortere (3 mot 11 ord). Kontroller at innhold ikke er fjernet.",
  ]);
});

test("samlet svar deles bare når nummereringen stemmer", () => {
  assert.deepEqual(delSamletSvar("1. A\n\n2. B\n", 2), ["A", "B"]);
  assert.equal(delSamletSvar("1. A B", 2), undefined);
  assert.equal(delSamletSvar("1. A\n3. B", 2), undefined);
  assert.equal(delSamletSvar("Her er teksten:\n1. A\n2. B", 2), undefined);
});

test("ord-diff viser fjernet og lagt til", () => {
  assert.equal(ordDiff("Det foretas en vurdering av saken.", "Vi vurderer saken."), "[-Det foretas en vurdering av-] {+Vi vurderer+} saken.");
  assert.equal(ordDiff("Lik tekst.", "Lik tekst."), "Lik tekst.");
});

/* ---------- Registrering ---------- */

function forslagsfil(poster: Partial<Forslagsfil["poster"][number]>[]): Forslagsfil {
  return {
    format: 1,
    hjelp: "",
    laget: "2026-11-30T12:00:00.000Z",
    modell: "borealis-test",
    stil: "klarspråk",
    poster: poster.map((p) => {
      const original = p.original!;
      return {
        id: `kurs/a.md:${p.original}`,
        beslutning: "",
        grunn: "",
        sluttekst: "",
        borealis: original,
        diff: "",
        endret: normaliser(p.borealis ?? original) !== normaliser(original),
        advarsler: [],
        trygg: true,
        runde: 1,
        mal: "bokmål",
        hash: hashTekst(original),
        fil: "kurs/a.md",
        steder: [],
        ms: 1,
        ...p,
        original,
      } as Forslagsfil["poster"][number];
    }),
  };
}

test("registrering: godtatt, avvist, uendret og delvis føres med sluttteksten som nøkkel", () => {
  const f = forslagsfil([
    { original: "Det foretas en vurdering.", borealis: "Vi vurderer saken.", beslutning: "godtatt" },
    { original: "Trykk «Tillat».", borealis: "Trykk «Tillat».", beslutning: "uendret" },
    { original: "Før: Det vises til Deres søknad.", borealis: "Før: Vi viser til søknaden din.", beslutning: "avvist", grunn: "Bevisst dårlig eksempel." },
    { original: "Les gjennom svaret nøye.", borealis: "Les svaret grundig.", beslutning: "delvis", sluttekst: "Les svaret nøye.", grunn: "«grundig» er et annet ord enn i appen." },
    { original: "Ikke bestemt ennå.", borealis: "Ikke bestemt.", beslutning: "" },
  ]);
  const r = registrer(tomLogg(), f, { dato: "2026-11-30" });
  assert.deepEqual(r.feil, []);
  assert.deepEqual(r.telling, { godtatt: 1, delvis: 1, avvist: 1, uendret: 1, kontrollert: 0, uten: 1 });
  const p = r.logg.poster;
  assert.deepEqual(p[hashTekst("Vi vurderer saken.")], { kilde: "kurs/a.md", modell: "borealis-test", dato: "2026-11-30", utfall: "godtatt" });
  assert.equal(p[hashTekst("Det foretas en vurdering.")], undefined, "originalen er ikke godkjent");
  assert.equal(p[hashTekst("Trykk «Tillat».")]!.utfall, "uendret");
  assert.deepEqual(p[hashTekst("Før: Det vises til Deres søknad.")], {
    kilde: "kurs/a.md",
    modell: "borealis-test",
    dato: "2026-11-30",
    utfall: "avvist",
    forslag: "Før: Vi viser til søknaden din.",
    grunn: "Bevisst dårlig eksempel.",
  });
  const delvis = p[hashTekst("Les svaret nøye.")]!;
  assert.equal(delvis.utfall, "delvis");
  assert.equal(delvis.forslag, "Les svaret grundig.");
  // Delvis er ikke ferdig før sluttteksten er vasket én gang til.
  assert.equal(erFerdig(r.logg, hashTekst("Les svaret nøye.")), false);
  assert.equal(erFerdig(r.logg, hashTekst("Vi vurderer saken.")), true);
  assert.deepEqual(
    r.slutt.map((s) => s.tekst),
    ["Vi vurderer saken.", "Trykk «Tillat».", "Før: Det vises til Deres søknad.", "Les svaret nøye."],
  );
});

test("registrering: avslag uten grunn, uendret på endret tekst og godtatt på utrygt forslag avvises", () => {
  const f = forslagsfil([
    { original: "A b c.", borealis: "A c.", beslutning: "avvist" },
    { original: "D e f.", borealis: "D f.", beslutning: "uendret" },
    { original: "Trykk «Tillat».", borealis: "Trykk «Godta».", beslutning: "godtatt", trygg: false, advarsler: ["Beskyttet tekst mangler i forslaget: «Tillat»"] },
    { original: "G h i.", borealis: "G i.", beslutning: "delvis", sluttekst: "G h.", grunn: "" },
    { original: "J k l.", borealis: "J l.", beslutning: "kanskje" as never },
  ]);
  const r = registrer(tomLogg(), f);
  assert.equal(r.slutt.length, 0);
  assert.equal(Object.keys(r.logg.poster).length, 0);
  assert.equal(r.feil.length, 5);
  assert.match(r.feil[0]!, /avvist» krever en grunn/);
  assert.match(r.feil[1]!, /kan ikke registreres som uendret/);
  assert.match(r.feil[2]!, /beskyttet tekst/);
  assert.match(r.feil[3]!, /delvis» krever en grunn/);
  assert.match(r.feil[4]!, /ukjent beslutning/);
});

test("registrering: andre vask av en delvis-tekst fører kontrollen på posten", async () => {
  const f1 = forslagsfil([{ original: "Les gjennom svaret nøye.", borealis: "Les svaret grundig.", beslutning: "delvis", sluttekst: "Les svaret nøye.", grunn: "Ordvalg." }]);
  const r1 = registrer(tomLogg(), f1, { dato: "2026-11-30" });
  // Neste --forslag tar med sluttteksten igjen, og posten får `runde: 2`.
  const b = falskBorealis([]);
  const f2 = await lagForslag([seg(1, "Les svaret nøye.")], { vask: b.vask, modell: "borealis-test", logg: r1.logg });
  assert.equal(f2.poster[0]!.runde, 2);
  assert.equal(f2.poster[0]!.beslutning, "uendret");
  const r2 = registrer(r1.logg, f2, { dato: "2026-12-01" });
  assert.equal(r2.telling.kontrollert, 1);
  const post = r2.logg.poster[hashTekst("Les svaret nøye.")]!;
  assert.equal(post.utfall, "delvis");
  assert.deepEqual(post.kontroll, { modell: "borealis-test", dato: "2026-12-01", utfall: "uendret" });
  assert.equal(erFerdig(r2.logg, hashTekst("Les svaret nøye.")), true);
});

test("loggen: én post per linje, sortert på kilde og nøkkel, og lest inn igjen likt", () => {
  const logg: Logg = tomLogg();
  logg.poster.ffff000000000000 = { kilde: "kurs/a.md", modell: "m", dato: "2026-11-30", utfall: "uendret" };
  logg.poster["0000ffff00000000"] = { kilde: "kurs/b.md", modell: "m", dato: "2026-11-30", utfall: "avvist", grunn: "Sitat.", forslag: "X" };
  logg.poster.aaaa000000000000 = { kilde: "kurs/a.md", modell: "m", dato: "2026-11-30", utfall: "godtatt" };
  const tekst = loggTekst(logg);
  const linjer = tekst.split("\n").filter((l) => l.startsWith('    "'));
  assert.deepEqual(
    linjer.map((l) => l.slice(5, 21)),
    ["aaaa000000000000", "ffff000000000000", "0000ffff00000000"],
  );
  assert.match(linjer[2]!, /"utfall":"avvist","forslag":"X","grunn":"Sitat\."/);
  const fil = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-logg-")), "sprakvask.json");
  skrivLogg(fil, logg);
  assert.deepEqual(lesLogg(fil), logg);
  assert.equal(loggTekst(lesLogg(fil)), tekst);
  assert.deepEqual(lesLogg(path.join(os.tmpdir(), "finnes-ikke", "sprakvask.json")), tomLogg());
});

/* ---------- Hele flyten: forslag, registrering, innskriving og porten ---------- */

test("flyten: forslag → godtatt → --skriv-inn → ingenting mangler, og JSON-formateringen står", async () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-rot-"));
  fs.mkdirSync(path.join(rot, "kurs", "snutter"), { recursive: true });
  fs.writeFileSync(path.join(rot, "kurs", "99-provemodul.md"), MODUL);
  fs.writeFileSync(path.join(rot, "kurs", "snutter", "prove.json"), SNUTT);
  const filer = ["kurs/99-provemodul.md", "kurs/snutter/prove.json"];
  const hent = () => filer.flatMap((f) => uttrekkFil(rot, f).segmenter);

  const b = falskBorealis([
    [/\bfila\b/g, "filen"],
    [/Klag innen/g, "Du kan klage innen"],
    [/innbyggeren/g, "innbyggeren din"],
    [/brevet ditt/g, "brevet"],
  ]);
  const f = await lagForslag(hent(), { vask: b.vask, modell: "falsk", logg: tomLogg() });
  for (const p of f.poster) if (p.beslutning === "") p.beslutning = "godtatt";
  const r = registrer(tomLogg(), f, { dato: "2026-11-30" });
  assert.deepEqual(r.feil, []);
  const inn = skrivInn(rot, r.slutt);
  assert.deepEqual(inn.feil, []);
  assert.deepEqual(inn.filer, filer);

  const md = fs.readFileSync(path.join(rot, filer[0]!), "utf8");
  assert.match(md, /^Første avsnitt går over to linjer i filen\.$/m);
  assert.match(md, /^  \{"sporsmal": "Hva gjør du når Leiv spør\?"/m, "quizen er urørt der ingenting er endret");
  const json = fs.readFileSync(path.join(rot, filer[1]!), "utf8");
  assert.ok(json.includes('"tekst": "Skriv et svar til innbyggeren din."'));
  assert.ok(json.includes('"tittel": "Skriv et svar til innbyggeren din."'), "samtaletittel og melding er like");
  assert.ok(json.includes('"punkter": ["Les vedtaket", "Du kan klage innen tre uker"]'), "formateringen i resten av fila står");
  assert.ok(json.includes('"innhold": "## Svar på henvendelsen\\n\\nTakk for brevet."'));
  // Alle tekstene i filene er nå ferdig vasket.
  assert.deepEqual(mangler(hent(), r.logg), []);
  // Uten loggen mangler alt, og meldingen sier hvordan det rettes.
  const melding = mangelTekst(mangler(hent(), tomLogg()), hent().length);
  assert.match(melding, /er ikke språkvasket med NB Borealis/);
  assert.match(melding, /npm run sprakvask -- --forslag kurs\/99-provemodul\.md kurs\/snutter\/prove\.json/);
});

test("innskriving: fila er endret siden uttrekket, og teksten står likevel riktig", async () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-endret-"));
  fs.writeFileSync(path.join(rot, "a.md"), "# Tittel\n\nÅpne fila.\n");
  const b = falskBorealis([[/\bfila\b/g, "filen"]]);
  const f = await lagForslag(uttrekkFil(rot, "a.md").segmenter, { vask: b.vask, modell: "falsk", logg: tomLogg() });
  for (const p of f.poster) if (!p.beslutning) p.beslutning = "godtatt";
  fs.writeFileSync(path.join(rot, "a.md"), "# Tittel\n\nEt nytt avsnitt først.\n\nÅpne fila.\n");
  const r = registrer(tomLogg(), f);
  assert.deepEqual(skrivInn(rot, r.slutt).feil, []);
  assert.equal(fs.readFileSync(path.join(rot, "a.md"), "utf8"), "# Tittel\n\nEt nytt avsnitt først.\n\nÅpne filen.\n");
});

/* ---------- Uavhengig kontroll: filmer, beskyttelse, målform og porten ---------- */

/** En liten film med de feltene kontrollen fant problemer i. */
function kontrollfilm(): string {
  const skrivefelt = (hendelser: unknown[]) => ({ type: "leivVindu", visninger: [{ fra: 0, visning: { type: "forside", skrivefelt: { hendelser } } }] });
  return JSON.stringify({
    format: 1,
    id: "kontroll",
    tittel: "Kontrollfilm",
    beskrivelse: "En film til kontrollen av språkvasken.",
    scener: [
      {
        alt: "Siden Språkvask med to kjøringer.",
        elementer: [
          {
            type: "leivVindu",
            visninger: [
              {
                fra: 0,
                visning: {
                  type: "sprakvask",
                  for: "Det vises til Deres søknad.",
                  kjoringer: [
                    { t: 1, malform: "bokmal", etter: "Vi har fått søknaden din." },
                    { t: 5, malform: "nynorsk", etter: "Takk for søknaden. Du får svar innan tre veker." },
                  ],
                },
              },
            ],
          },
        ],
      },
      {
        alt: "Hanne skriver i biter, med en kommando og en retting.",
        elementer: [
          skrivefelt([
            { type: "skriv", t: 0, tekst: "/enk" },
            { type: "skriv", t: 1, tekst: "Står avvikene forklart i @bud" },
            { type: "skriv", t: 3, tekst: "notatet?" },
            { type: "send", t: 4 },
            { type: "tale", t: 5, til: 8, tekst: "Lag spørsmål om tillitt til forvaltningen." },
            { type: "erstatt", t: 9, fra: "tillitt", til: "tillit" },
            { type: "send", t: 10 },
            { type: "skriv", t: 11, tekst: "Skriv et kort svar." },
            { type: "send", t: 12 },
          ]),
          {
            type: "leivVindu",
            visninger: [
              {
                fra: 0,
                visning: {
                  type: "samtale",
                  tittel: "Avvik",
                  meldinger: [
                    { type: "bruker", t: 0, tekst: "Står avvikene forklart i notatet?" },
                    { type: "bruker", t: 1, tekst: "Lag spørsmål om tillit til forvaltningen." },
                    { type: "bruker", t: 2, tekst: "Skriv et kort svar." },
                  ],
                },
              },
            ],
          },
          {
            type: "dokument",
            tittel: "Svar",
            blokker: [{ type: "avsnitt", tekst: "Vi tar kontakt så snart søknaden er behandlet." }],
            erstatt: [
              { t: 2, fra: "Vi tar kontakt så snart søknaden er behandlet.", til: "Du får svar på søknaden innen 1. mars." },
              { t: 4, fra: "[dato]", til: "18. desember" },
            ],
          },
        ],
      },
    ],
  });
}

test("kontroll film: «Språkvask»-kjøringer på nynorsk vaskes som nynorsk", () => {
  const u = uttrekkSnutt("k.json", kontrollfilm());
  const etter = u.segmenter.filter((s) => s.sted.endsWith(".etter"));
  assert.deepEqual(
    etter.map((s) => [s.tekst, s.mal, s.malSatt]),
    [
      ["Vi har fått søknaden din.", "bokmål", true],
      ["Takk for søknaden. Du får svar innan tre veker.", "nynorsk", true],
    ],
  );
});

test("kontroll film: kommandoer og biter i skrivefeltet vaskes ikke hver for seg, og meldingen får en merknad", () => {
  const u = uttrekkSnutt("k.json", kontrollfilm());
  const tekster = u.segmenter.map((s) => s.tekst);
  assert.ok(!tekster.includes("/enk"), "en /-kommando er ikke tekst");
  assert.ok(!tekster.includes("notatet?"), "en bit av meldingen vaskes ikke alene");
  const grunner = new Map(u.hoppet.map((h) => [h.tekst, h.grunn]));
  assert.match(grunner.get("/enk")!, /kommando/);
  assert.match(grunner.get("notatet?")!, /bit av en melding/);
  const melding = u.segmenter.find((s) => s.tekst === "Står avvikene forklart i notatet?")!;
  assert.match(melding.merknad!, /skrives i biter.*«notatet\?»/);
  // En tekst som skrives i ett stykke og sendes, er lik meldingen og vaskes sammen med den.
  assert.equal(u.segmenter.filter((s) => s.tekst === "Skriv et kort svar.").length, 2);
  // Ordet som rettes mens brukeren snakker, beskyttes, så rettingen fortsatt finner det.
  const tale = u.segmenter.find((s) => s.tekst.includes("tillitt"));
  if (tale) assert.deepEqual(tale.beskytt, ["tillitt"]);
  else assert.match(grunner.get("Lag spørsmål om tillitt til forvaltningen.")!, /bit av en melding/);
});

test("kontroll film: teksten brukeren skriver over med «erstatt», vaskes, og `fra` beskyttes", () => {
  const u = uttrekkSnutt("k.json", kontrollfilm());
  const til = u.segmenter.find((s) => s.sted.endsWith("erstatt[0].til"))!;
  assert.equal(til.tekst, "Du får svar på søknaden innen 1. mars.");
  const avsnitt = u.segmenter.find((s) => s.sted.endsWith("blokker[0].tekst"));
  assert.equal(avsnitt, undefined, "avsnittet er bare teksten som rettes, og står urørt");
  assert.ok(u.hoppet.some((h) => h.sted.endsWith("erstatt[1].til") && h.grunn === "dato"));
  assert.deepEqual(u.ukjente, []);
});

test("kontroll beskyttelse: nettadresser uten https og [plassholdere] blir plassholdere, lenketeksten står", () => {
  const b = beskytt("Se lovdata.no og ssb.no/statbank/table/07459. Skriv [dato] og trykk [+]. Les [veiledningen](https://example.no).");
  assert.equal(b.tekst, "Se ⟦2⟧ og ⟦3⟧. Skriv ⟦4⟧ og trykk ⟦5⟧. Les [veiledningen]⟦1⟧.");
  assert.equal(beskytt("Ph.d.-kandidaten skrev f.eks. om e-post.").verdier.length, 0);
});

test("kontroll beskyttelse: en falsk Borealis som endrer eller mister beskyttet tekst, gir et utrygt forslag", async () => {
  const tilfeller: { original: string; regler: [RegExp, string][]; trygg: boolean; advarsel: RegExp }[] = [
    { original: "Kjør `npm test` før du sender.", regler: [[/⟦1⟧/, "npm-testen"]], trygg: false, advarsel: /Beskyttet tekst mangler.*npm test/ },
    { original: "Les [veiledningen](https://example.no/a) først.", regler: [[/⟦1⟧/, "(https://example.no/b)"]], trygg: false, advarsel: /Beskyttet tekst mangler/ },
    { original: "Les mer på lovdata.no før du svarer.", regler: [[/⟦1⟧/, "Lovdata"]], trygg: false, advarsel: /lovdata\.no/ },
    { original: "Skriv inn [dato] før du sender brevet.", regler: [[/⟦1⟧ ⟦1⟧|⟦1⟧/, "⟦1⟧ ⟦1⟧"]], trygg: false, advarsel: /står 2 ganger/ },
    { original: "Trykk «Tillat» når Leiv spør om lov.", regler: [[/«Tillat»/, "OK"]], trygg: false, advarsel: /Sitat eller UI-ord mangler/ },
    { original: "Klagefristen følger av forvaltningsloven § 29 og gjelder alle.", regler: [[/§ 29/, "§ 28"]], trygg: false, advarsel: /«§ 29» er endret eller borte/ },
    { original: "Fristen er 5 dager fra du fikk brevet i posten.", regler: [[/5 dager/, "15 dager"]], trygg: true, advarsel: /«5» finnes i originalen.*|Forslaget har «15»/ },
  ];
  for (const t of tilfeller) {
    const f = await lagForslag([seg(1, t.original)], { vask: falskBorealis(t.regler).vask, modell: "falsk", logg: tomLogg(), samle: 1 });
    const p = f.poster[0]!;
    assert.equal(p.endret, true, t.original);
    assert.equal(p.trygg, t.trygg, `${t.original}: ${p.advarsler.join(" | ")}`);
    assert.ok(p.advarsler.some((a) => t.advarsel.test(a)), `${t.original}: ${p.advarsler.join(" | ")}`);
    if (!t.trygg) {
      p.beslutning = "godtatt";
      assert.match(registrer(tomLogg(), f).feil[0] ?? "", /beskyttet tekst/, "et utrygt forslag kan ikke godtas");
    }
  }
});

test("kontroll beskyttelse: tall som er nye i forslaget, og endrede lovhenvisninger meldes", () => {
  assert.deepEqual(kontroller("Fristen er 5 dager.", "Fristen er 15 dager."), [
    "«5» finnes i originalen, men ikke i den vaskede teksten.",
    "Forslaget har «15», som ikke står i originalen. Kontroller tallene.",
  ]);
  assert.deepEqual(paragrafFeil("Se §§ 16 og 17 og artikkel 22.", "Se §§ 16 og 17 og artikkel 22."), []);
  assert.deepEqual(paragrafFeil("Se § 14 i loven.", "Se § 141 i loven."), ["Lovhenvisningen «§ 14» er endret eller borte i forslaget."]);
  assert.deepEqual(paragrafFeil("Personvernforordningen artikkel 22 gjelder.", "Personvernforordningen gjelder."), [
    "Lovhenvisningen «artikkel 22» er endret eller borte i forslaget.",
  ]);
});

test("kontroll sitater: et sitat Borealis endret, skal bestemmes selv om resten er uendret", async () => {
  const f = await lagForslag([seg(1, "Skriv «Oppgi kilde for hver påstand.» i oppdraget.")], {
    vask: falskBorealis([[/Oppgi kilde for hver påstand\./, "Oppgi en kilde for hver påstand."]]).vask,
    modell: "falsk",
    logg: tomLogg(),
    samle: 1,
  });
  const p = f.poster[0]!;
  assert.equal(p.borealis, p.original, "sitatet er satt tilbake");
  assert.equal(p.endret, true);
  assert.equal(p.beslutning, "", "ikke fylt inn som uendret");
  assert.match(p.advarsler[0]!, /Borealis endret «Oppgi kilde for hver påstand\.» til «Oppgi en kilde for hver påstand\.»/);
  p.beslutning = "uendret";
  assert.match(registrer(tomLogg(), f).feil[0]!, /foreslo å endre et sitat/);
  p.beslutning = "godtatt";
  const r = registrer(tomLogg(), f, { dato: "2026-11-30" });
  assert.deepEqual(r.feil, []);
  assert.equal(r.logg.poster[hashTekst(p.original)]!.utfall, "godtatt");
});

test("kontroll uttrekk: eksempler på oppdrag som står alene i «», er med; korte UI-ord og lovsitat med § foran står", () => {
  const md = "- «Oppgi kilde for hver påstand.»\n- «Skriv»\n\n| «Jus» | «Opprette referat.md i Møter?» |\n|---|---|\n";
  const u = uttrekkMarkdown("a.md", md, { modul: false });
  assert.deepEqual(
    u.segmenter.map((s) => s.tekst),
    ["«Oppgi kilde for hver påstand.»", "«Opprette referat.md i Møter?»"],
  );
  assert.deepEqual(
    u.hoppet.map((h) => h.tekst),
    ["«Skriv»", "«Jus»"],
  );
});

test("kontroll målform: vanlig nynorsk gjettes som nynorsk, og blanding og oversetting meldes", () => {
  for (const t of [
    "Takk for søknaden din om tilbygg. Vi sjekkar no om søknaden har alt vi treng.",
    "Søknaden din er motteken.",
    "Du får svar innan 1. mars.",
    "Kommunen føreslår nye vedtekter for dei kommunale barnehagane.",
    "Ungdom som brukar skjerm rett før leggetid, søv litt kortare.",
  ])
    assert.equal(gjettMal(t), "nynorsk", t);
  for (const t of [
    "Forskrifter kontrollerer du på lovdata.no.",
    "Organet skal vurdere kravet «konkret og sjølvstendig» (offentleglova § 29).",
    "Du kan be om meirinnsyn, og Leiv lager et utkast.",
    "Det er viktig at du leser vedtaket nøye før du klager.",
  ])
    assert.equal(gjettMal(t), "bokmål", t);
  assert.equal(blandetMal("Hanne velger Nynorsk og klikker Vask: Vi sjekkar no om søknaden har alt vi treng."), true);
  assert.equal(blandetMal("Hanne velger Nynorsk og klikker Vask."), false);
  // Borealis gjør nynorsk om til bokmål når målformen er feil (funnet med ekte Borealis).
  assert.match(
    kontroller("Vi sjekkar no om søknaden har alt vi treng.", "Vi sjekker om søknaden har alt vi trenger.", "bokmål").join(" "),
    /Nynorske ord i originalen er borte i forslaget \(«sjekkar», «no», «treng»\)/,
  );
  assert.match(kontroller("Vi sjekkar no om søknaden.", "Vi sjekker nå om søknaden.", "nynorsk").join(" "), /bokmålsord \(«sjekker», «nå»\)/);
});

test("kontroll sted: plassene over en endring står, og endringer lenger opp i fila rokker ikke identiteten (hash)", () => {
  const for_ = "# Tittel\n\nFørste avsnitt.\n\nAndre avsnitt.\n";
  const etter = "# Tittel\n\nFørste avsnitt.\n\nEt nytt avsnitt.\n\nAndre avsnitt.\n";
  const a = uttrekkMarkdown("a.md", for_, { modul: false }).segmenter;
  const b = uttrekkMarkdown("a.md", etter, { modul: false }).segmenter;
  assert.deepEqual(a.slice(0, 2).map((s) => s.sted), b.slice(0, 2).map((s) => s.sted));
  // «Andre avsnitt.» har flyttet seg (L5 → L7), men loggen bruker teksten, så den er fortsatt vasket.
  assert.equal(a[2]!.sted, "L5 avsnitt");
  assert.equal(b[3]!.sted, "L7 avsnitt");
  const logg = tomLogg();
  for (const s of a) logg.poster[hashTekst(s.tekst)] = { kilde: "a.md", modell: "m", dato: "2026-11-30", utfall: "uendret" };
  assert.deepEqual(mangler(b, logg).map((s) => s.tekst), ["Et nytt avsnitt."]);
  // I JSON er stedet stien, og den endres ikke av en lengre tekst et annet sted.
  const film = JSON.parse(SNUTT);
  const f1 = uttrekkSnutt("f.json", JSON.stringify(film, null, 2)).segmenter.map((s) => s.sted);
  film.beskrivelse = `${film.beskrivelse} Med en lengre beskrivelse.`;
  const f2 = uttrekkSnutt("f.json", JSON.stringify(film)).segmenter.map((s) => s.sted);
  assert.deepEqual(f1, f2);
  // CRLF gir de samme tekstene og hashene som LF.
  const crlf = uttrekkMarkdown("m.md", MODUL.replace(/\n/g, "\r\n")).segmenter.map((s) => hashTekst(s.tekst));
  assert.deepEqual(crlf, uttrekkMarkdown("m.md", MODUL).segmenter.map((s) => hashTekst(s.tekst)));
});

test("kontroll porten: ett endret tegn i en vasket tekst gjør at den mangler, både i uttrekket og i --sjekk", () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-port-"));
  fs.mkdirSync(path.join(rot, "kurs", "snutter"), { recursive: true });
  fs.writeFileSync(path.join(rot, "kurs", "01-a.md"), "---\ntittel: Modul A\n---\n# Modul A\n\nÅpne filen og les den.\n");
  fs.writeFileSync(path.join(rot, "kurs", "snutter", "f.json"), JSON.stringify({ format: 1, tittel: "Film A", scener: [{ alt: "Et bilde av filen.", elementer: [] }] }));
  const logg = tomLogg();
  for (const s of uttrekkKurs(rot).segmenter) logg.poster[hashTekst(s.tekst)] = { kilde: s.fil, modell: "m", dato: "2026-11-30", utfall: "uendret" };
  assert.deepEqual(mangler(uttrekkKurs(rot).segmenter, logg), []);
  // To kjøringer gir de samme segmentene og hashene.
  assert.deepEqual(uttrekkKurs(rot), uttrekkKurs(rot));
  const loggfil = path.join(rot, "sprakvask.json");
  skrivLogg(loggfil, logg);
  const sjekk = (fil: string) =>
    spawnSync(process.execPath, ["--import", "tsx", path.join(ROT, "scripts", "sprakvask-innhold.ts"), "--sjekk", fil, "--logg", loggfil], { encoding: "utf8" });
  const modul = path.join(rot, "kurs", "01-a.md");
  assert.equal(sjekk(modul).status, 0);
  fs.writeFileSync(modul, "---\ntittel: Modul A\n---\n# Modul A\n\nÅpne filen og les dem.\n");
  assert.deepEqual(mangler(uttrekkKurs(rot).segmenter, logg).map((s) => s.tekst), ["Åpne filen og les dem."]);
  const r = sjekk(modul);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /1 av 3 tekster .* er ikke språkvasket/);
  assert.match(r.stdout, /«Åpne filen og les dem\.»/);
});

test("kontroll data: nummererte punkter, titler med stor forbokstav og norsk med «to» er tekst", () => {
  assert.equal(erData("2. Idé"), undefined);
  assert.equal(erData("1. august 2027"), "dato");
  assert.equal(erData("Spør Leiv"), undefined);
  assert.equal(erData("Siden Ferdigheter"), undefined);
  assert.equal(erData("Astrid Berg (oppdiktet)"), "personnavn");
  assert.equal(erEngelsk("Gi formativ tilbakemelding: to styrker og to forbedringer."), false);
  assert.equal(erEngelsk("Screen time and sleep: a review of the evidence"), true);
});

test("kontroll markdown: HTML-kommentarer til forfatterne er ikke med", () => {
  const { blokker } = delMarkdown("Første avsnitt.\n<!-- Merknad til forfatteren\nover to linjer -->\nAndre avsnitt.\n");
  assert.deepEqual(
    blokker.map((b) => b.tekst),
    ["Første avsnitt.", "Andre avsnitt."],
  );
});

/* ---------- Casene i Lær (kurs/caser) ---------- */

/** En liten case med alle slags felt, en tekstfil, en fil med sprakvask: false, data og en tekstkilde til Word. */
function lagCaserot(): string {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-caser-"));
  const mappe = path.join(rot, "kurs", "caser", "99-prove");
  fs.mkdirSync(path.join(mappe, "filer", "innboks"), { recursive: true });
  fs.mkdirSync(path.join(mappe, "tekstkilde"), { recursive: true });
  fs.writeFileSync(
    path.join(mappe, "case.json"),
    `{
  "format": 1,
  "versjon": 1,
  "modul": "99-provemodul",
  "mappe": "Case 99 Prove",
  "tittel": "En prøvecase",
  "kort": "Leiv leser filene og lager en oversikt.",
  "tid": 10,
  "data": "blandet",
  "kilder": [{ "navn": "Statistisk sentralbyrå (SSB), tabell 1", "url": "https://www.ssb.no/statbank/table/1", "lisens": "CC BY 4.0", "hentet": "2026-11-30" }],
  "filer": [
    { "navn": "innboks/brev.txt" },
    { "navn": "stikkord.txt", "sprakvask": false, "grunn": "stikkord" },
    { "navn": "tall.csv" },
    { "navn": "program.docx", "tekstkilde": "program.md" }
  ],
  "ferdighet": "klarsprak",
  "krav": { "skrive": true },
  "oppdrag": "Les kilde/innboks og kilde/stikkord.txt. Lag resultat/oversikt.md med UTKAST på første linje og kolonnene tall;fil;rad;kolonne. Ikke endre filene i kilde.",
  "godtResultat": ["Oversikten har tre rader.", "Filene i kilde er uendret."],
  "fasit": ["Summen er 18 000 kr."],
  "iterasjoner": [
    { "knapp": "Kortere", "oppdrag": "Gjør oversikten kortere.", "hvorfor": "Mindre å lese." },
    { "knapp": "Prøv selv", "type": "steg", "gjor": "Åpne «Planlagt» og trykk «Ny».", "hvorfor": "Du gjør det selv.", "lenke": "planlagt" }
  ],
  "refleksjon": ["Hva lærte du?"],
  "skjult": "en tekst som ikke står i CASEFELT"
}
`,
  );
  fs.writeFileSync(path.join(mappe, "filer", "innboks", "brev.txt"), "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n\nHei, jeg lurer på når fristen er.\n");
  fs.writeFileSync(path.join(mappe, "filer", "stikkord.txt"), "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n\n- frist ikke avklart\n");
  fs.writeFileSync(path.join(mappe, "filer", "tall.csv"), "post;belop\nLokaler;6000\n");
  fs.writeFileSync(path.join(mappe, "filer", "program.docx"), "");
  fs.writeFileSync(path.join(mappe, "tekstkilde", "program.md"), "OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.\n# Program\nVelkommen til fagdagen.\n");
  fs.writeFileSync(path.join(mappe, "fasit.json"), '{ "sum": 18000 }\n');
  fs.writeFileSync(path.join(rot, "kurs", "caser", "tekster.json"), '{ "feilMangler": "{sti} finnes ikke lenger.", "lesmeg": "# {tittel}\\n\\n- Originalene ligger i kilde.\\n- {data}\\n" }\n');
  return rot;
}

test("caser: kursfiler tar med tekstlistene, case.json, tekstfilene og tekstkildene, men ikke data og fasit.json", () => {
  const rot = lagCaserot();
  assert.deepEqual(
    kursfiler(rot),
    [
      "kurs/caser/tekster.json",
      "kurs/caser/99-prove/case.json",
      "kurs/caser/99-prove/filer/innboks/brev.txt",
      "kurs/caser/99-prove/filer/stikkord.txt",
      "kurs/caser/99-prove/tekstkilde/program.md",
    ],
  );
});

test("caser: uttrekkCase gir segmenter for feltene i CASEFELT, også forslagene, og ikke for id-er og valg", () => {
  const rot = lagCaserot();
  const u = uttrekkFil(rot, "kurs/caser/99-prove/case.json");
  assert.deepEqual(steder(u.segmenter).map(([sted]) => sted), [
    "tittel",
    "kort",
    "oppdrag",
    "godtResultat[0]",
    "godtResultat[1]",
    "fasit[0]",
    "iterasjoner[0].knapp",
    "iterasjoner[0].oppdrag",
    "iterasjoner[0].hvorfor",
    "iterasjoner[1].knapp",
    "iterasjoner[1].gjor",
    "iterasjoner[1].hvorfor",
    "refleksjon[0]",
  ]);
  assert.ok(u.segmenter.every((s) => s.plass.type === "json" && s.mal === "bokmål"));
  // Kildene står med grunnen. Datafilene står i hoppet, tekstfilene vaskes for seg.
  assert.deepEqual(
    u.hoppet.map((h) => [h.fil, h.grunn]),
    [
      ["kurs/caser/99-prove/case.json", "kildeangivelse ordrett"],
      ["kurs/caser/99-prove/filer/tall.csv", "data i casen"],
      ["kurs/caser/99-prove/filer/program.docx", "data i casen"],
    ],
  );
  // Alle feltene i typene (src/kurscaser.ts) står i CASEFELT, så porten kan klassifisere dem.
  for (const k of ["format", "versjon", "modul", "spor", "mappe", "tittel", "kort", "tid", "data", "kilder", "filer", "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon", "deler"])
    assert.ok(k in CASEFELT.case, k);
  for (const k of ["knapp", "type", "oppdrag", "gjor", "hvorfor", "lenke"]) assert.ok(k in CASEFELT.forslag, k);
  for (const k of ["tittel", "kort", "tid", "filer", "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon"]) assert.ok(k in CASEFELT.del, k);
});

test("caser: et ukjent felt med tekst havner i ukjente, så porten stopper", () => {
  const rot = lagCaserot();
  const u = uttrekkFil(rot, "kurs/caser/99-prove/case.json");
  assert.deepEqual(u.ukjente.map((x) => [x.sted, x.grunn]), [["skjult", "ukjent felt «skjult» i case.json (case)"]]);
  assert.deepEqual(uttrekkCase("x/case.json", "{ ikke json").ukjente.length, 1);
});

test("caser: delene gir segmenter med stien i deler, og forslagene i delene også", () => {
  const u = uttrekkCase(
    "kurs/caser/12-x/case.json",
    JSON.stringify({ tittel: "Uka", deler: [{ tittel: "Mandag", kort: "Innboksen.", tid: 10, filer: ["1-mandag/"], oppdrag: "Les kilde/1-mandag.", godtResultat: ["Ingenting er sendt."], iterasjoner: [{ knapp: "Kortere", oppdrag: "Kortere.", hvorfor: "Raskere." }] }] }),
  );
  assert.deepEqual(steder(u.segmenter).map(([sted]) => sted), [
    "tittel",
    "deler[0].tittel",
    "deler[0].kort",
    "deler[0].oppdrag",
    "deler[0].godtResultat[0]",
    "deler[0].iterasjoner[0].knapp",
    "deler[0].iterasjoner[0].oppdrag",
    "deler[0].iterasjoner[0].hvorfor",
  ]);
  assert.deepEqual(u.ukjente, []);
});

test("caser: en fil med sprakvask: false gir bare en linje i hoppet med grunnen, og tekstkilden arver flagget fra Word-filen", () => {
  const rot = lagCaserot();
  const stikkord = uttrekkFil(rot, "kurs/caser/99-prove/filer/stikkord.txt");
  assert.deepEqual(stikkord.segmenter, []);
  assert.deepEqual(stikkord.hoppet.map((h) => [h.fil, h.grunn]), [["kurs/caser/99-prove/filer/stikkord.txt", "stikkord"]]);
  const brev = uttrekkFil(rot, "kurs/caser/99-prove/filer/innboks/brev.txt");
  assert.deepEqual(brev.segmenter.map((s) => s.tekst), ["OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.", "Hei, jeg lurer på når fristen er."]);
  const kilde = uttrekkFil(rot, "kurs/caser/99-prove/tekstkilde/program.md");
  assert.deepEqual(kilde.segmenter.map((s) => s.tekst), ["OPPDIKTET – øvingsmateriale i kurset Lær i Leiv.", "Program", "Velkommen til fagdagen."]);
  // Med sprakvask: false på Word-filen hoppes tekstkilden over.
  const fil = path.join(rot, "kurs", "caser", "99-prove", "case.json");
  fs.writeFileSync(fil, fs.readFileSync(fil, "utf8").replace('"tekstkilde": "program.md" }', '"tekstkilde": "program.md", "sprakvask": false, "grunn": "feil med vilje" }'));
  const hoppet = uttrekkFil(rot, "kurs/caser/99-prove/tekstkilde/program.md");
  assert.deepEqual([hoppet.segmenter.length, hoppet.hoppet[0]?.grunn], [0, "feil med vilje"]);
  // En fil som ikke står i case.json, er ukjent.
  fs.writeFileSync(path.join(rot, "kurs", "caser", "99-prove", "filer", "ny.md"), "Ny fil.\n");
  assert.equal(uttrekkFil(rot, "kurs/caser/99-prove/filer/ny.md").ukjente.length, 1);
});

test("caser: plassholdere, stier i casemappen, kolonnelister og ord i store bokstaver står ordrett", () => {
  const tekst = "Les kilde/innkommende/uke-48. Lag resultat/oversikt.md med UTKAST og kolonnene tall;fil;rad;kolonne. Kopier til .leiv/ferdigheter/moteinnkalling/SKILL.md. {tittel} er USIKKER.";
  const ekstra = casebeskyttelse(tekst);
  // «SKILL» står også for seg, men stien er lengre og beskyttes først.
  assert.deepEqual(ekstra.sort(), [".leiv/ferdigheter/moteinnkalling/SKILL.md", "SKILL", "USIKKER", "UTKAST", "kilde/innkommende/uke-48", "resultat/oversikt.md", "tall;fil;rad;kolonne", "{tittel}"].sort());
  const b = beskytt(tekst, ekstra);
  for (const e of ekstra) assert.ok(!b.tekst.includes(e), `${e} er ikke beskyttet: ${b.tekst}`);
  assert.match(b.tekst, /^Les ⟦\d+⟧\. Lag ⟦\d+⟧ med ⟦\d+⟧ og kolonnene ⟦\d+⟧\./u);
  const rot = lagCaserot();
  const oppdrag = uttrekkFil(rot, "kurs/caser/99-prove/case.json").segmenter.find((s) => s.sted === "oppdrag")!;
  assert.deepEqual(oppdrag.beskytt?.sort(), ["UTKAST", "kilde/innboks", "kilde/stikkord.txt", "resultat/oversikt.md", "tall;fil;rad;kolonne"].sort());
});

test("caser: tekstlistene gir ett segment per streng, malene deles som markdown, og plassholderne står", () => {
  const rot = lagCaserot();
  const u = uttrekkFil(rot, "kurs/caser/tekster.json");
  assert.deepEqual(steder(u.segmenter), [
    ["feilMangler", "{sti} finnes ikke lenger."],
    ["lesmeg L3 punkt", "Originalene ligger i kilde."],
  ]);
  assert.deepEqual(u.segmenter[0]!.beskytt, ["{sti}"]);
  // «# {tittel}» og «- {data}» har ingen tekst å vaske (bare en plassholder).
  assert.ok(u.hoppet.some((h) => h.tekst === "{tittel}"));
  assert.ok(u.hoppet.some((h) => h.tekst === "{data}"));
  assert.equal(uttrekkTekstliste("x.json", "[").ukjente.length, 1);
});

test("caser: flyten forslag → godtatt → --skriv-inn skriver i case.json og beholder formen på fila", async () => {
  const rot = lagCaserot();
  const fil = "kurs/caser/99-prove/case.json";
  const hent = () => uttrekkFil(rot, fil).segmenter;
  const b = falskBorealis([[/Gjør oversikten kortere\./g, "Gjør oversikten kortere og enklere."]]);
  const f = await lagForslag(hent(), { vask: b.vask, modell: "falsk", logg: tomLogg() });
  for (const p of f.poster) if (p.beslutning === "") p.beslutning = "godtatt";
  const r = registrer(tomLogg(), f, { dato: "2026-11-30" });
  assert.deepEqual(r.feil, []);
  const inn = skrivInn(rot, r.slutt);
  assert.deepEqual(inn.feil, []);
  const json = fs.readFileSync(path.join(rot, fil), "utf8");
  assert.ok(json.includes('{ "knapp": "Kortere", "oppdrag": "Gjør oversikten kortere og enklere.", "hvorfor": "Mindre å lese." }'));
  assert.ok(json.includes('    { "navn": "stikkord.txt", "sprakvask": false, "grunn": "stikkord" },'), "filer står med ett objekt per linje");
  assert.deepEqual(mangler(hent(), r.logg), []);
});

test("caser: --sjekk på en casemappe leser de samme filene som porten, ikke fasit.json og dataene", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(ROT, "scripts", "sprakvask-innhold.ts"), "--sjekk", "kurs/caser/11-tre-lister-ett-skript", "--logg", path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sprakvask-tom-")), "sprakvask.json")], {
    cwd: ROT,
    encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /kurs\/caser\/11-tre-lister-ett-skript\/case\.json/);
  assert.doesNotMatch(r.stdout, /fasit\.json|\.csv/);
});
