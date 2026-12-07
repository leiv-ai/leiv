/**
 * Snuttformatet (ui/src/snutt/format.ts): valider() godtar eksempelfilmene, og hver regel har et negativt eksempel.
 * Ukjente nøkler og typer gir «Mente du …?». PRIMITIVTYPER er de samme typene som i kurs/snutt.schema.json,
 * og skjemafila er oppdatert med generatoren (scripts/lag-snutt-skjema.mjs).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { valider, meldingTilTekst, PRIMITIVTYPER, TIDSREGLER, plassBoks } = await import("../ui/src/snutt/format.ts");
const { lagSkjema, skjemaetsElementtyper, forslag } = await import("../ui/src/snutt/skjema.ts");
const { registrer, hentPrimitiv, registrerteTyper, manglendeTyper } = await import("../ui/src/snutt/primitiv.ts");

type Resultat = ReturnType<typeof valider>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fritt = any;

const ROT = path.join(import.meta.dirname, "..");
const FIXTURES = path.join(ROT, "test", "fixtures", "snutter");

const regler = (r: Resultat["feil"]) => r.map((m) => m.regel);
const vis = (r: Resultat) => [...r.feil.map((m) => `feil: ${meldingTilTekst(m)}`), ...r.advarsler.map((m) => `advarsel: ${meldingTilTekst(m)}`)].join("\n");
function harFeil(r: Resultat, regel: string, tekst?: RegExp) {
  assert.ok(regler(r.feil).includes(regel as never), `forventet feil «${regel}»\n${vis(r)}`);
  if (tekst) assert.ok(r.feil.some((m) => m.regel === regel && tekst.test(m.tekst)), `forventet ${tekst} i feilen «${regel}»\n${vis(r)}`);
}
function harAdvarsel(r: Resultat, regel: string, tekst?: RegExp) {
  assert.ok(regler(r.advarsler).includes(regel as never), `forventet advarsel «${regel}»\n${vis(r)}`);
  if (tekst) assert.ok(r.advarsler.some((m) => m.regel === regel && tekst.test(m.tekst)), `forventet ${tekst} i advarselen «${regel}»\n${vis(r)}`);
}
function ingen(r: Resultat, regel: string) {
  assert.ok(![...regler(r.feil), ...regler(r.advarsler)].includes(regel as never), `forventet ingen «${regel}»\n${vis(r)}`);
}

/** En liten, gyldig film (80 s) uten feil og advarsler. Testene endrer én ting om gangen. */
function gyldig(): Fritt {
  return {
    format: 1,
    id: "prove-film",
    tittel: "Prøvefilm",
    beskrivelse: "En liten film til testene.",
    varighet: 80,
    kapitler: [{ start: 0, tittel: "Start" }, { start: 30, tittel: "Midten" }, { start: 60, tittel: "Slutt" }],
    scener: [
      {
        id: "tittel", varighet: 5, bakgrunn: "natt", alt: "Natthimmel med tittelen.",
        elementer: [{ type: "tittelkort", tittel: "Prøvefilm", undertittel: "Litt om testing." }],
      },
      {
        id: "app", varighet: 67, alt: [{ t: 0, tekst: "Leiv-vinduet med en samtale." }],
        kamera: [{ t: 0.5, zoom: 1 }, { t: 0.95, mal: "app.skrivefelt", zoom: 1.3 }],
        peker: [{ t: 2, mal: "app.skrivefelt", handling: "klikk" }, { t: 5, mal: "app.send", handling: "klikk" }],
        elementer: [
          { type: "personkort", navn: "Tor Eide", rolle: "Utvalgssekretær, Fjordvik kommune", fra: 0.5, til: 4 },
          {
            type: "leivVindu", id: "app",
            popovere: [{ type: "dialog", id: "tilgang", t: 40, til: 44, tittel: "Gi Leiv full tilgang?", knapper: ["Avbryt", "Gi full tilgang"], fare: true }],
            visninger: [{
              fra: 0,
              visning: {
                type: "samtale", tittel: "Referat",
                meldinger: [
                  { type: "bruker", t: 6, tekst: "Lag et referat." },
                  { type: "verktoy", t: 8, steg: [{ t: 8, verktoy: "les_fil", fil: "notater.docx" }], ferdig: 9 },
                  { type: "godkjenning", id: "godkjenning", t: 10, verktoy: "skriv_fil", fil: "referat.md", svar: { t: 13, valg: "tillat" } },
                  { type: "leiv", id: "svar", t: 14, tekst: "Referatet er lagret." },
                ],
              },
            }],
          },
          { type: "bildetekst", fra: 1, til: 5, tekst: "Skriv oppdraget med dine egne ord." },
          { type: "bildetekst", fra: 6, til: 10, tekst: "Leiv spør før referatet lagres." },
          { type: "utheving", fra: 10, til: 13, mal: "app.godkjenning", farge: "signal" },
          {
            type: "lovkort", fra: 20, til: 30, lov: "Offentleglova", paragraf: "10",
            ledd: ["Organet skal føre journal etter reglane i arkivlova med forskrifter."],
            kilde: { lov: "offentleglova", paragraf: "10", kontrollert: "2026-11-30" },
          },
        ],
      },
      {
        id: "slutt", varighet: 8, bakgrunn: "natt", alt: "Sluttkort med nøkkelsetningen.",
        elementer: [{ type: "sluttkort", tekst: "Gi Leiv et tydelig oppdrag." }],
      },
    ],
  };
}
/** valider() på en endret kopi av den gyldige filmen. */
function med(endre: (s: Fritt) => void, valg: Parameters<typeof valider>[1] = {}): Resultat {
  const s = gyldig();
  endre(s);
  return valider(s, valg);
}
const app = (s: Fritt) => s.scener[1];
const elementer = (s: Fritt) => app(s).elementer;
const bildetekst = (s: Fritt, n = 0) => elementer(s).filter((e: Fritt) => e.type === "bildetekst")[n];
const meldinger = (s: Fritt) => elementer(s)[1].visninger[0].visning.meldinger;

/* ---------- Gyldige filmer ---------- */

test("den lille prøvefilmen gir ingen feil og ingen advarsler", () => {
  const r = valider(gyldig(), { filnavn: "prove-film.json" });
  assert.deepEqual(r, { feil: [], advarsler: [] }, vis(r));
});

test("eksempelfilmene i test/fixtures/snutter validerer uten feil", () => {
  const filer = fs.readdirSync(FIXTURES).filter((f) => f.endsWith(".json"));
  assert.deepEqual(filer.sort(), ["figur-fra-regneark.json", "oppdrag-og-godkjenning.json"]);
  for (const f of filer) {
    const tekst = fs.readFileSync(path.join(FIXTURES, f), "utf8");
    const r = valider(tekst, { filnavn: path.join(FIXTURES, f) });
    assert.deepEqual(r.feil, [], `${f}\n${vis(r)}`);
    // Samme svar med objektet som med teksten.
    assert.deepEqual(valider(JSON.parse(tekst), { filnavn: f }).feil, []);
  }
});

/* ---------- Form: nøkler, felt, typer og forslag ---------- */

test("format må være 1, og id må passe mønsteret og være lik filnavnet", () => {
  harFeil(med((s) => (s.format = 2)), "format");
  harFeil(med((s) => (s.id = "Prøve_film")), "id");
  harFeil(med((s) => (s.id = "ab")), "id");
  harFeil(med(() => {}, { filnavn: "kurs/snutter/en-annen-film.json" }), "id", /en-annen-film\.json/);
  ingen(med(() => {}, { filnavn: "kurs/snutter/prove-film.json" }), "id");
});

test("ukjent nøkkel gir feil med «Mente du …?»", () => {
  const r = med((s) => {
    s.varighett = 80;
    elementer(s)[2].tekts = "x";
    app(s).kamera[0].zoon = 1.2;
    meldinger(s)[1].steg[0].fill = "a.txt";
  });
  harFeil(r, "ukjent-nokkel", /«varighett».*Mente du «varighet»\?/);
  harFeil(r, "ukjent-nokkel", /«tekts».*Mente du «tekst»\?/);
  harFeil(r, "ukjent-nokkel", /«zoon».*Mente du «zoom»\?/);
  harFeil(r, "ukjent-nokkel", /«fill».*Mente du «fil»\?/);
  const sti = r.feil.find((m) => m.tekst.includes("tekts"))?.sti;
  assert.equal(sti, "scener[1].elementer[2].tekts");
  // Ingen forslag når ingenting ligner.
  const r2 = med((s) => (s.helt_annet_ord = 1));
  harFeil(r2, "ukjent-nokkel");
  assert.ok(!/Mente du/.test(r2.feil[0].tekst), r2.feil[0].tekst);
  // «//» er en kommentar og alltid lov.
  ingen(med((s) => { s["//"] = "kommentar"; elementer(s)[2]["//"] = "kommentar"; }), "ukjent-nokkel");
});

test("ukjent type gir feil med forslag, også inne i Leiv-vinduet", () => {
  harFeil(med((s) => (elementer(s)[2].type = "bildetkst")), "ukjent-type", /Mente du «bildetekst»\?/);
  harFeil(med((s) => (meldingerOgType(s, "godkjening"))), "ukjent-type", /Mente du «godkjenning»\?/);
  harFeil(med((s) => (elementer(s)[1].visninger[0].visning.type = "samtalen")), "ukjent-type", /Mente du «samtale»\?/);
  harFeil(med((s) => (elementer(s)[1].popovere[0].type = "dialogg")), "ukjent-type", /Mente du «dialog»\?/);
});
function meldingerOgType(s: Fritt, type: string) {
  meldinger(s)[2].type = type;
}

test("manglende felt og feil type gir feil", () => {
  harFeil(med((s) => delete s.tittel), "mangler", /«tittel»/);
  harFeil(med((s) => delete bildetekst(s).tekst), "mangler");
  harFeil(med((s) => delete elementer(s)[1].visninger[0].visning.meldinger[0].t), "mangler");
  harFeil(med((s) => (s.varighet = "80")), "type", /tall/);
  harFeil(med((s) => (bildetekst(s).fra = "1")), "type");
  harFeil(med((s) => (s.scener[0].elementer = {})), "type", /liste/);
});

test("ugyldige verdier gir forslag", () => {
  harFeil(med((s) => (elementer(s)[2].plass = "hoyr")), "verdi", /Mente du «hoyre»\?/);
  harFeil(med((s) => (app(s).peker[0].handling = "kilk")), "verdi", /Mente du «klikk»\?/);
});

test("ugyldig JSON er en feil", () => {
  harFeil(valider("{ \"format\": 1, "), "json");
});

/* ---------- Varighet, scener og kapitler ---------- */

test("varighet: feil over 120 og under 60 s, advarsel under 70 s", () => {
  harFeil(med((s) => { s.varighet = 130; app(s).varighet = 117; }), "varighet", /høyst 120/);
  harFeil(med((s) => { s.varighet = 55; app(s).varighet = 42; }), "varighet", /minst 60/);
  const r = med((s) => { s.varighet = 65; app(s).varighet = 52; });
  assert.deepEqual(r.feil, [], vis(r));
  harAdvarsel(r, "varighet");
});

test("scenene: summen må være lik varigheten, uten hull eller overlapp", () => {
  harFeil(med((s) => (app(s).varighet = 66)), "scener", /til sammen/);
  harFeil(med((s) => (app(s).start = 6)), "scener", /hull/);
  harFeil(med((s) => (app(s).start = 4)), "scener", /overlapper/);
  ingen(med((s) => (app(s).start = 5)), "scener");
  harFeil(med((s) => (s.scener[2].id = "app")), "dobbel-id");
});

test("kapitler: sortert, første på 0, stillbilde i kapitlet og 2–5 stykker", () => {
  harFeil(med((s) => (s.kapitler[2].start = 20)), "kapitler", /rekkefølge/);
  harFeil(med((s) => (s.kapitler[0].start = 1)), "kapitler", /0/);
  harFeil(med((s) => (s.kapitler[1].stillbilde = 70)), "kapitler", /utenfor kapitlet/);
  harFeil(med((s) => (s.kapitler[2].start = 85)), "kapitler");
  harFeil(med((s) => (s.kapitler = [{ start: 0, tittel: "Alt" }])), "kapitler");
  harFeil(med((s) => (s.kapitler = [0, 10, 20, 30, 40, 50].map((start) => ({ start, tittel: `K${start}` })))), "kapitler");
  harAdvarsel(med((s) => s.kapitler.pop()), "kapitler", /2 kapitler/);
  harAdvarsel(med((s) => s.kapitler.push({ start: 70, tittel: "Fire" }, { start: 75, tittel: "Fem" })), "kapitler", /5 kapitler/);
  ingen(med((s) => s.kapitler.push({ start: 70, tittel: "Fire" })), "kapitler");
});

test("tider utenfor scenen og til før fra er feil", () => {
  harFeil(med((s) => (bildetekst(s).til = 70)), "tid", /utenfor scenen/);
  harFeil(med((s) => (meldinger(s)[3].t = 68)), "tid");
  harFeil(med((s) => (bildetekst(s).til = 1)), "tid", /etter fra/);
  harFeil(med((s) => (elementer(s)[1].popovere[0].til = 39)), "tid", /etter t/);
  harFeil(med((s) => (s.plakat = 90)), "tid");
});

/* ---------- Tekst og lesetid ---------- */

test("bildetekst: feil over 14 ord eller 90 tegn, advarsel over 60 tegn", () => {
  harFeil(med((s) => { const b = bildetekst(s); b.tekst = "En to tre fire fem seks sju åtte ni ti elleve tolv tretten fjorten femten."; b.til = 30; }), "bildetekst", /15 ord/);
  harFeil(med((s) => { const b = bildetekst(s); b.tekst = "Dette er bildetekster med veldig lange ord som overskrider nittitegnsgrensen ganske tydelig."; b.til = 30; }), "bildetekst");
  harAdvarsel(med((s) => { const b = bildetekst(s); b.tekst = "Skriv oppdraget med dine egne ord, og legg ved filene du trenger."; b.til = 6; bildetekst(s, 1).fra = 6.5; bildetekst(s, 1).til = 10.5; }), "bildetekst", /to linjer/);
});

test("lesetid: feil under 85 %, advarsel mellom 85 og 100 %", () => {
  // «Skriv oppdraget med dine egne ord.» = 6 ord → 3 s.
  harFeil(med((s) => (bildetekst(s).til = 3.5)), "lesetid", /trenger 3 s/);
  const r = med((s) => (bildetekst(s).til = 3.8));
  ingen({ feil: r.feil, advarsler: [] }, "lesetid");
  harAdvarsel(r, "lesetid");
  ingen(med((s) => (bildetekst(s).til = 4)), "lesetid");
  // Utsagn: tekst + under.
  harFeil(med((s) => elementer(s).push({ type: "utsagn", fra: 50, til: 52, tekst: "Du bestemmer.", under: "Leiv spør før noe lagres eller endres i mappen din." })), "lesetid");
});

test("to bildetekster som overlapper mer enn 0,3 s, er en feil", () => {
  harFeil(med((s) => (bildetekst(s, 1).fra = 4.6)), "overlapp");
  ingen(med((s) => (bildetekst(s, 1).fra = 4.7)), "overlapp");
});

test("utsagn og tittelkort har lengdegrenser", () => {
  harFeil(med((s) => elementer(s).push({ type: "utsagn", fra: 50, til: 60, tekst: "Et utsagn som er altfor langt til å stå midt i bildet på en gang." })), "utsagn");
  harFeil(med((s) => (s.scener[0].elementer[0].tittel = "En tittel som er altfor lang til å stå på tittelkortet")), "tittelkort");
});

test("tittelkort: feil når det står for kort, advarsel utenfor 4–6 s", () => {
  harFeil(med((s) => (s.scener[0].elementer[0].til = 3.5)), "tittelkort", /trenger minst 3,7 s/);
  const lang = med((s) => { s.scener[0].varighet = 7; app(s).varighet = 65; });
  assert.deepEqual(lang.feil, [], vis(lang));
  harAdvarsel(lang, "tittelkort");
  ingen(med(() => {}), "tittelkort");
});

test("sluttkort: minst 6 s og minst inngang + lesetid", () => {
  harFeil(med((s) => (s.scener[2].elementer[0].til = 5.5)), "sluttkort", /minst 6 s/);
  // 9 + 4 + 4 + 3 + 4 = 24 ord → 0,9 + 9 = 9,9 s.
  harFeil(med((s) => Object.assign(s.scener[2].elementer[0], { tekst: "Gi Leiv et tydelig oppdrag med mål og format.", punkter: ["Si hva du vil", "Legg ved filene", "Les før du tillater"] })), "sluttkort", /9,9 s/);
  ingen(med((s) => (s.scener[2].elementer[0].oppfordring = "")), "sluttkort");
});

test("første scene med innhold uten personkort gir advarsel", () => {
  harAdvarsel(med((s) => elementer(s).shift()), "personkort");
  ingen(med(() => {}), "personkort");
});

/* ---------- Peker og kamera ---------- */

test("peker: usortert og for kort reise er feil, tette klikk er advarsel", () => {
  harFeil(med((s) => (app(s).peker[1].t = 1.5)), "peker", /tidsrekkefølge/);
  // Sveve over send 0,3 s etter klikket i skrivefeltet: for kort reise.
  harFeil(med((s) => app(s).peker.splice(1, 0, { t: 2.3, mal: "app.send" })), "peker", /flytte seg/);
  ingen(med((s) => app(s).peker.splice(1, 0, { t: 2.5, mal: "app.send" })), "peker");
  // Klikk med 0,4 s reise (0,65 − 0,25) holder, men to klikk 0,65 s etter hverandre er greit; 0,5 s gir advarsel.
  const tett = med((s) => app(s).peker.splice(1, 0, { t: 2.5, mal: "app.skrivefelt", handling: "klikk" }));
  assert.ok(!regler(tett.feil).includes("peker"), vis(tett));
  harAdvarsel(tett, "peker", /To klikk/);
  // Første nøkkel: med pekerStart må pekeren rekke fram derfra. Uten pekerStart tones den inn ved målet.
  harFeil(med((s) => ((app(s).peker[0].t = 0.5), (app(s).pekerStart = [1480, 780]))), "peker");
  ingen(med((s) => (app(s).peker[0].t = 0.5)), "peker");
});

test("skjul og vis krever ingen reisetid, og pekeren skjules uten egen nøkkel", () => {
  // skjul rett etter et klikk og vis rett etter: ingen reise å sjekke.
  ingen(med((s) => app(s).peker.splice(1, 0, { t: 2.1, handling: "skjul" }, { t: 2.2, mal: "app.send", handling: "vis" })), "peker");
  // En vanlig nøkkel rett etter en annen er fortsatt for kort reise.
  harFeil(med((s) => app(s).peker.splice(1, 0, { t: 2.1, mal: "app.send" })), "peker", /flytte seg/);
});

test("zoom: feil utenfor 1–1,6, advarsel over 1,4", () => {
  harFeil(med((s) => (app(s).kamera[1].zoom = 1.7)), "zoom");
  harFeil(med((s) => (app(s).kamera[1].zoom = 0.9)), "zoom");
  const r = med((s) => (app(s).kamera[1].zoom = 1.5));
  assert.deepEqual(r.feil, [], vis(r));
  harAdvarsel(r, "zoom");
  harFeil(med((s) => (app(s).kamera[1].t = 0.5)), "kamera");
});

/* ---------- Lov, alt, farger, svar, tabeller, verktøy og størrelse ---------- */

test("lovkort og paragraf i Lovsøk må ha kilde", () => {
  harFeil(med((s) => delete elementer(s)[5].kilde), "kilde");
  harFeil(med((s) => (elementer(s)[5].kilde.kontrollert = " ")), "kilde");
  harFeil(med((s) => elementer(s)[1].visninger.push({
    fra: 30, visning: { type: "lovsok", paragraf: { t: 31, lov: "Offentleglova", paragraf: "10", ledd: ["Tekst."] } },
  })), "kilde");
});

test("alt mangler, er tom eller har for lange biter", () => {
  harFeil(med((s) => delete s.scener[0].alt), "alt");
  harFeil(med((s) => (s.scener[0].alt = "")), "alt");
  harFeil(med((s) => (s.scener[0].alt = "   ")), "alt");
  harFeil(med((s) => (app(s).alt = [])), "alt");
  harFeil(med((s) => (app(s).alt[0].tekst = "")), "alt");
  harFeil(med((s) => (app(s).alt[0].tekst = "x".repeat(181))), "alt");
  harFeil(med((s) => (s.scener[0].alt = "x".repeat(181))), "alt");
});

test("signalrødt bare på godkjenning, Avslå, Full tilgang og dialoger med fare", () => {
  harAdvarsel(med((s) => (elementer(s)[4].mal = "app.svar")), "signal");
  ingen(med((s) => (elementer(s)[4].mal = "app.godkjenning.avsla")), "signal");
  ingen(med((s) => (elementer(s)[4].mal = "app.fullTilgang")), "signal");
  ingen(med((s) => (elementer(s)[4].mal = "app.tilgang.knapp:Gi full tilgang")), "signal");
  harAdvarsel(med((s) => { elementer(s)[1].popovere[0].fare = false; elementer(s)[4].mal = "app.tilgang"; }), "signal");
  ingen(med((s) => { elementer(s)[4].mal = "app.svar"; elementer(s)[4].farge = "varsel"; }), "signal");
});

test("Leiv-svar med mer enn 60 ord brødtekst gir advarsel, lister og tabeller regnes ikke", () => {
  const ord = (n: number) => Array.from({ length: n }, (_, i) => `ord${i}`).join(" ");
  harAdvarsel(med((s) => (meldinger(s)[3].tekst = ord(61))), "leivsvar", /61 ord/);
  ingen(med((s) => (meldinger(s)[3].tekst = `${ord(30)}\n\n- ${ord(30)}\n- ${ord(30)}\n\n| A | B |\n|---|---|\n| ${ord(20)} | x |`)), "leivsvar");
});

test("tabeller med mer enn 12 rader gir advarsel", () => {
  const rader = (n: number) => Array.from({ length: n }, (_, i) => [`Rad ${i + 1}`, String(i)]);
  harAdvarsel(med((s) => elementer(s).push({ type: "tabell", fra: 40, til: 50, kolonner: ["A", "B"], rader: rader(13) })), "tabell");
  ingen(med((s) => elementer(s).push({ type: "tabell", fra: 40, til: 50, kolonner: ["A", "B"], rader: rader(12) })), "tabell");
  const md = (n: number) => `Oversikt:\n\n| A | B |\n|---|---|\n${rader(n).map((r) => `| ${r[0]} | ${r[1]} |`).join("\n")}`;
  harAdvarsel(med((s) => (meldinger(s)[3].tekst = md(13))), "tabell");
  ingen(med((s) => (meldinger(s)[3].tekst = md(12))), "tabell");
  harAdvarsel(med((s) => elementer(s).push({ type: "dokument", fra: 40, til: 50, tittel: "Notat", blokker: [{ type: "tabell", kolonner: ["A", "B"], rader: rader(14) }] })), "tabell");
});

test("verktøynavn som gir «Brukte …» eller «Bruke …?», gir advarsel (ikke for koblinger)", () => {
  harAdvarsel(med((s) => (meldinger(s)[1].steg[0].verktoy = "les_fill")), "verktoy", /Brukte les fill.*Mente du «les_fil»\?/);
  harAdvarsel(med((s) => (meldinger(s)[2].verktoy = "sok_lov")), "verktoy", /Bruke sok lov\?/);
  ingen(med((s) => (meldinger(s)[1].steg[0].verktoy = "ssb__hent_tabell")), "verktoy");
  ingen(med((s) => (meldinger(s)[1].steg[0].verktoy = "mcp__leiv__hent_paragraf")), "verktoy");
  ingen(med((s) => (meldinger(s)[2].verktoy = "epost__send_epost")), "verktoy");
  // Koblingsverktøy uten egen tekst: greit sammenfoldet, advarsel utfoldet og på godkjenningskortet.
  harAdvarsel(med((s) => { meldinger(s)[1].steg[0].verktoy = "ssb__hent_tabell"; meldinger(s)[1].utfoldet = true; }), "verktoy", /utfoldet/);
  ingen(med((s) => { meldinger(s)[1].steg[0].verktoy = "kalender__list_events"; meldinger(s)[1].utfoldet = true; }), "verktoy");
  harAdvarsel(med((s) => (meldinger(s)[2].verktoy = "ssb__hent_tabell")), "verktoy", /Bruke hent tabell\?/);
  ingen(med((s) => (meldinger(s)[2].verktoy = "Bash")), "verktoy");
});

test("størrelse: advarsel over 32 kB, feil over 64 kB", () => {
  harAdvarsel(med(() => {}, { bytes: TIDSREGLER.advarselBytes + 1 }), "storrelse");
  harFeil(med(() => {}, { bytes: TIDSREGLER.feilBytes + 1 }), "storrelse");
  ingen(med(() => {}, { bytes: 20_000 }), "storrelse");
  // Uten bytes regnes størrelsen ut fra JSON-en.
  harAdvarsel(med((s) => (s.scener[0].alt = "Natthimmel. " + "x".repeat(40_000).replace(/x{100}/g, (m) => `${m.slice(0, 99)} `).slice(0, 40_000))), "storrelse");
});

test("like element-id-er i samme scene gir advarsel", () => {
  harAdvarsel(med((s) => (bildetekst(s).id = bildetekst(s, 1).id = "tekst")), "dobbel-id");
});

test("meldingene er på norsk, har sti og ingen utropstegn", () => {
  const r = med((s) => {
    s.varighett = 1;
    bildetekst(s).til = 2;
    app(s).kamera[1].zoom = 1.5;
    delete s.scener[0].alt;
  });
  assert.ok(r.feil.length >= 3 && r.advarsler.length >= 1, vis(r));
  for (const m of [...r.feil, ...r.advarsler]) {
    assert.ok(m.tekst.length > 5 && !m.tekst.includes("!"), m.tekst);
    assert.match(m.tekst, /[.?]$/, m.tekst);
  }
  assert.equal(meldingTilTekst({ sti: "a.b", tekst: "X.", regel: "tid" }), "a.b: X.");
});

/* ---------- Forslag, typer og skjema ---------- */

test("forslag() finner nærmeste nøkkel, også med æøå og ombyttede bokstaver", () => {
  assert.equal(forslag("varighett", ["varighet", "fra", "til"]), "varighet");
  assert.equal(forslag("forhåndsvisning", ["forhandsvisning", "svar"]), "forhandsvisning");
  assert.equal(forslag("tittlekort", ["tittelkort", "sluttkort"]), "tittelkort");
  assert.equal(forslag("bildetkest", ["bildetekst", "utsagn"]), "bildetekst");
  assert.equal(forslag("xyz", ["varighet"]), undefined);
});

test("PRIMITIVTYPER er de 30 typene i kurs/snutt.schema.json", () => {
  const fil = JSON.parse(fs.readFileSync(path.join(ROT, "kurs", "snutt.schema.json"), "utf8"));
  const typer = fil.$defs.Element.oneOf.map((g: Fritt) => g.properties.type.const);
  assert.equal(PRIMITIVTYPER.length, 30);
  assert.deepEqual([...PRIMITIVTYPER], typer);
  assert.deepEqual(skjemaetsElementtyper(), typer);
});

test("kurs/snutt.schema.json er laget av den gjeldende beskrivelsen (kjør scripts/lag-snutt-skjema.mjs)", () => {
  const fil = fs.readFileSync(path.join(ROT, "kurs", "snutt.schema.json"), "utf8");
  assert.equal(fil, JSON.stringify(lagSkjema(), null, 2) + "\n");
});

test("plassene har bokser i sp, og egne bokser brukes som de er", () => {
  assert.deepEqual(plassBoks("vindu"), [160, 40, 1600, 864]);
  assert.deepEqual(plassBoks("under-topp"), [160, 248, 1600, 628]);
  assert.deepEqual(plassBoks([1, 2, 3, 4]), [1, 2, 3, 4]);
});

/* ---------- Registeret ---------- */

test("registeret: registrer, hent og se hva som mangler", () => {
  const for_ = manglendeTyper().length;
  const stempel = {
    type: "stempel" as const,
    standard: { inn: "ingen" as const, ut: "ingen" as const, plass: "midt" as const },
    bygg: () => ({ node: null, tegn() {} }),
  };
  registrer(stempel);
  assert.equal(hentPrimitiv("stempel"), stempel);
  assert.ok(registrerteTyper().includes("stempel"));
  assert.equal(manglendeTyper().length, for_ - 1);
  assert.equal(hentPrimitiv("pil"), registrerteTyper().includes("pil") ? hentPrimitiv("pil") : undefined);
});
