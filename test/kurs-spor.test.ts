/**
 * Kurset i repoet: reglene for kurs/spor.json, modulene med gyldig front matter og nivå (Grunnleggende først, aldri
 * synkende), og hjelperne Lær-sidene bruker (ui/src/kurs.ts).
 * Nummeret i id-en er fast og endres aldri. Plassen i spor.json er nummeret brukeren ser: «18-sprakmodell-og-ki-agenter»
 * står på plass 1 i alle tre retningene, og «13-modeller-og-styrke» på plass 7 i begge yrkesretningene.
 * Felles moduler står på samme plass bare i den felles starten. Senere kan de stå på ulike plasser (10 og 11).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LEIV_HJEM = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kurs-spor-"));
delete process.env.LEIV_PAKKEROT;

const { lesSporfil, listKurs, listKursspor, kursoversikt, lagreKursvalg, merkKursFullfort, modulplass, tolkFrontmatter, MODUL_ID } = await import("../src/innhold.ts");
const kurs = await import("../ui/src/kurs.ts");
import type { Kursmodul, Kursspor } from "../ui/src/api.ts";

const rot = path.resolve(import.meta.dirname, "..");
const kursmappe = path.join(rot, "kurs");
const sporfil = JSON.parse(fs.readFileSync(path.join(kursmappe, "spor.json"), "utf8"));
const yrkesretninger = sporfil.spor.filter((s: Kursspor) => s.id !== "personlig");
const nummer = (id: string, s: { moduler: string[] }) => s.moduler.indexOf(id) + 1;
const alleIder = [...new Set<string>(sporfil.spor.flatMap((s: { moduler: string[] }) => s.moduler))];
const ordAntall = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
const personligSpor = sporfil.spor.find((s: Kursspor) => s.id === "personlig") as Kursspor;
/** De fem modulene alle tre retningene starter med, og de tre til som begge yrkesretningene har etter dem. */
const GRUNNMODULER = ["18-sprakmodell-og-ki-agenter", "01-kom-i-gang", "02-filer-og-godkjenning", "03-stol-men-sjekk", "04-personvern-og-modellvalg"];
const YRKESSTART = [...GRUNNMODULER, "05-godt-norsk", "13-modeller-og-styrke", "06-prosjekter-og-ferdigheter"];
const NIVAORDEN = ["Grunnleggende", "Viderekommen", "Avansert"];

/* ---------- spor.json (2.3) ---------- */

test("spor.json har format 1 og de tre sporene med tittel, linje og «Du lærer å»", () => {
  assert.equal(sporfil.format, 1);
  assert.deepEqual(sporfil.spor.map((s: { id: string }) => s.id), ["forskning", "administrasjon", "personlig"]);
  for (const s of sporfil.spor) {
    assert.ok(s.tittel, `${s.id}: tittel`);
    assert.ok(s.linje && s.linje.length <= 90, `${s.id}: linjen er høyst 90 tegn`);
    assert.ok(s.laerer.length >= 3 && s.laerer.length <= 4, `${s.id}: 3–4 punkter`);
    for (const p of s.laerer) assert.ok(ordAntall(p) <= 7, `${s.id}: «${p}» er over 7 ord`);
  }
  assert.deepEqual(lesSporfil().spor.map((s) => s.id), ["forskning", "administrasjon", "personlig"], "serveren leser den samme fila");
});

test("retningene har 14, 19 og 9 moduler med gyldige og unike id-er, og alle starter med «Språkmodeller og agenter»", () => {
  const antall: Record<string, number> = { forskning: 14, administrasjon: 19, personlig: 9 };
  for (const s of sporfil.spor as Kursspor[]) {
    assert.equal(s.moduler.length, antall[s.id], s.id);
    for (const id of s.moduler) assert.match(id, MODUL_ID, id);
    assert.equal(new Set(s.moduler).size, s.moduler.length, `${s.id}: ingen modul to ganger`);
    assert.deepEqual(s.moduler.slice(0, 5), GRUNNMODULER, `${s.id}: de fem grunnmodulene først`);
  }
  for (const s of yrkesretninger as Kursspor[]) {
    assert.deepEqual(s.moduler.slice(0, 8), YRKESSTART, `${s.id}: «Godt norsk» på plass 6, «Modeller og styrke» på 7 og «Prosjekter og ferdigheter» på 8`);
    assert.match(s.moduler.at(-1)!, /^12-(fu|adm)-/, `${s.id}: den omfattende modulen til slutt`);
  }
  assert.deepEqual(personligSpor.moduler.slice(5), ["14-pa-forste-oppdrag", "15-pa-husholdningsbudsjett", "16-pa-middager-og-handleliste", "17-pa-ukeplan"]);
});

test("yrkesretningene deler de åtte første modulene, og alle tre deler de fem første", () => {
  const [a, b] = yrkesretninger as { moduler: string[] }[];
  for (const id of YRKESSTART) assert.equal(a!.moduler.indexOf(id), b!.moduler.indexOf(id), id);
  assert.equal(kurs.fellesStart(yrkesretninger), 8, "de åtte første modulene er felles");
  assert.equal(kurs.fellesStartTekst(yrkesretninger), "Begge retningene starter med de samme åtte modulene.");
  assert.equal(kurs.fellesStart(sporfil.spor), 5, "alle tre retningene starter med de samme fem modulene");
  // Senere felles moduler kan stå på ulike plasser: «Koblinger og planlagt» er nr. 12 i forskning og nr. 15 i administrasjon.
  assert.equal(nummer("10-koblinger-og-planlagt", a!), 12);
  assert.equal(nummer("10-koblinger-og-planlagt", b!), 15);
});

test("nivanavn: administrasjon viser «Kontorarbeid» og «Avansert forvaltning», personlig viser «Hjemme»", () => {
  const navn = Object.fromEntries(listKursspor().map((s) => [s.id, s.nivanavn]));
  assert.deepEqual(navn, {
    forskning: undefined,
    administrasjon: { Viderekommen: "Kontorarbeid", Avansert: "Avansert forvaltning" },
    personlig: { Viderekommen: "Hjemme" },
  });
  for (const s of sporfil.spor as Kursspor[]) for (const n of Object.keys(s.nivanavn ?? {})) assert.ok(NIVAORDEN.includes(n), `${s.id}: ukjent nivå «${n}»`);
  const adm = listKursspor().find((s) => s.id === "administrasjon")!;
  assert.equal(kurs.nivanavn(adm, "Viderekommen"), "Kontorarbeid");
  assert.equal(kurs.nivanavn(adm, "Grunnleggende"), "Grunnleggende");
  assert.equal(kurs.nivanavn(undefined, "Avansert"), "Avansert");
  // Overskriften i hver nivågruppe og title på modulsiden bruker navnet i retningen.
  const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
  assert.match(les("ui/src/sider/kurs/Sporside.tsx"), /\{nivanavn\(spor, g\.niva\)\}/);
  assert.match(les("ui/src/sider/kurs/Modulvisning.tsx"), /title=\{nivanavn\(sporet, modul\.niva\)\}/);
});

test("alle mål i «tidligere» står i et spor, og de gamle id-ene er ikke lenger moduler", () => {
  for (const [gammel, ny] of Object.entries(sporfil.tidligere as Record<string, string>)) {
    assert.ok(alleIder.includes(ny), `${gammel} → ${ny}: målet står ikke i noe spor`);
    assert.ok(!alleIder.includes(gammel), `${gammel} står fortsatt i et spor`);
  }
});

/* ---------- Modulfilene (2.4) ---------- */

test("hver modul i spor.json finnes som kurs/<id>.md", () => {
  const mangler = alleIder.filter((id) => !fs.existsSync(path.join(kursmappe, `${id}.md`)));
  assert.deepEqual(mangler, [], `mangler: ${mangler.join(", ")}`);
});

test("hver modulfil står i minst ett spor (de gamle modulene er slettet)", () => {
  const filer = fs.readdirSync(kursmappe).filter((f) => f.endsWith(".md") && f !== "README.md").map((f) => f.slice(0, -3));
  const utenSpor = filer.filter((id) => !alleIder.includes(id));
  assert.deepEqual(utenSpor, [], `står ikke i noe spor: ${utenSpor.join(", ")}`);
  assert.equal(alleIder.length, 27);
});

test("modulene har gyldig front matter, og nivået går fra Grunnleggende til Avansert i hver retning", () => {
  const moduler = listKurs();
  for (const id of alleIder) {
    const fil = path.join(kursmappe, `${id}.md`);
    if (!fs.existsSync(fil)) continue; // dekkes av testen over
    const { data } = tolkFrontmatter(fs.readFileSync(fil, "utf8"));
    assert.equal(data.id, id, `${id}: id = filnavnet`);
    assert.ok(data.tittel, `${id}: tittel`);
    assert.ok(data.korttittel && data.korttittel.length <= 28, `${id}: korttittel på høyst 28 tegn («${data.korttittel ?? ""}»)`);
    assert.match(data.varighet ?? "", /^\d+$/, `${id}: varighet i hele minutter`);
    assert.ok(NIVAORDEN.includes(data.niva ?? ""), `${id}: niva er Grunnleggende, Viderekommen eller Avansert`);
    assert.ok(data.mal && /^Du kan /.test(data.mal) && data.mal.length <= 140, `${id}: mal «Du kan …», høyst 140 tegn`);
    // «omfattende: ja» bare i den siste modulen i en yrkesretning. Varigheten tar med casen i fire deler.
    const omfattende = /^ja$/i.test(data.omfattende ?? "");
    const sist = yrkesretninger.some((s: Kursspor) => s.moduler.at(-1) === id);
    assert.equal(omfattende, sist, `${id}: «omfattende: ja» bare på siste plass i en yrkesretning`);
    if (omfattende) assert.ok(Number(data.varighet) >= 60, `${id}: minst 60 min med casen, fant ${data.varighet}`);
    const m = moduler.find((x) => x.id === id)!;
    assert.equal(m.niva, data.niva);
    assert.equal(m.omfattende, omfattende);
    assert.ok(m.spor.length >= 1);
  }
  // Grunnleggende er den felles starten (7 i yrkesretningene, 5 i personlig), og nivået synker aldri.
  for (const s of sporfil.spor as Kursspor[]) {
    const nivaer = s.moduler.map((id) => moduler.find((m) => m.id === id)?.niva ?? "");
    const grunn = s.id === "personlig" ? 5 : 7;
    nivaer.forEach((n, i) => assert.equal(n === "Grunnleggende", i < grunn, `${s.id}: ${s.moduler[i]} på plass ${i + 1} har nivå ${n}`));
    for (let i = 1; i < nivaer.length; i++) {
      assert.ok(NIVAORDEN.indexOf(nivaer[i]!) >= NIVAORDEN.indexOf(nivaer[i - 1]!), `${s.id}: nivået synker ved ${s.moduler[i]}`);
    }
  }
  // Avansert forvaltning i administrasjon: de tre siste modulene.
  const adm = sporfil.spor.find((s: Kursspor) => s.id === "administrasjon") as Kursspor;
  assert.deepEqual(adm.moduler.filter((id) => moduler.find((m) => m.id === id)?.niva === "Avansert"), [
    "08-adm-saksbehandling-og-lovverk", "09-adm-saksframlegg-og-tall", "12-adm-en-uke-i-forvaltningen",
  ]);
});

test("forskning tar ca. 5,5 timer med 29 filmer, administrasjon ca. 8 timer med 39 filmer", () => {
  const forventet: Record<string, [number, number, string]> = {
    forskning: [339, 29, "14 moduler · ca. 5,5 timer · 29 filmer"],
    administrasjon: [470, 39, "19 moduler · ca. 8 timer · 39 filmer"],
  };
  for (const s of listKursspor().filter((s) => s.id !== "personlig")) {
    const [minutter, filmer, meta] = forventet[s.id]!;
    assert.equal(s.minutter, minutter, s.id);
    assert.equal(s.filmer, filmer, s.id);
    assert.equal(kurs.sporMeta(s), meta);
  }
});

test("Personlig assistent starter med grunnmodulene og husker fullførte moduler etter retningsbytte", () => {
  const moduler = listKurs();
  const personlig = listKursspor().find((s) => s.id === "personlig")!;
  // 18 (10) + 01 (18) + 02 (18) + 03 (18) + 04 (20) + 14–17 (25) = 109 minutter. Filmene står i grunnmodulene.
  assert.equal(personlig.minutter, 109);
  assert.equal(kurs.sporMeta(personlig), "9 moduler · ca. 2 timer · 10 filmer");
  // Hjemmeoppgavene står bare i personlig, og de har ingen filmer.
  for (const id of personlig.moduler.slice(5)) {
    const m = moduler.find((x) => x.id === id)!;
    assert.equal(m.spor.join(), "personlig", id);
    assert.equal(m.snutter.length, 0, id);
  }
  assert.equal(kurs.fellesStartTekst(sporfil.spor), undefined);

  // En felles modul fullført i forskning er fullført også i personlig, og en modul bare i forskning beholder resultatet.
  const [forste, andre, tredje] = personlig.moduler;
  const yrkesmodul = "07-fu-litteratur-og-kilder";
  lagreKursvalg("forskning");
  merkKursFullfort(forste!, 3, 3);
  merkKursFullfort(yrkesmodul, 3, 4);
  lagreKursvalg("personlig");
  const start = kursoversikt();
  assert.equal(start.valgtSpor, "personlig");
  assert.equal(kurs.antallFullfort(personlig, start.fremdrift), 1);
  assert.equal(kurs.nesteSteg(personlig, moduler, start.fremdrift)?.modul.id, andre);
  merkKursFullfort(andre!, 3, 3);
  lagreKursvalg("administrasjon");
  lagreKursvalg("personlig");
  const etter = kursoversikt();
  assert.equal(etter.fremdrift[yrkesmodul]?.poeng, 3);
  assert.equal(kurs.antallFullfort(personlig, etter.fremdrift), 2);
  assert.equal(kurs.nesteSteg(personlig, moduler, etter.fremdrift)?.modul.id, tredje);
});

test("modulplass gir plassen i retningen til «Tilbake til modul …», ikke nummeret i id-en", () => {
  lagreKursvalg("forskning");
  assert.equal(modulplass("09-adm-saksframlegg-og-tall"), 18, "står bare i administrasjon");
  assert.equal(modulplass("01-kom-i-gang"), 2);
  assert.equal(modulplass("10-koblinger-og-planlagt"), 12, "valgt retning: forskning");
  assert.equal(modulplass("10-koblinger-og-planlagt", "administrasjon"), 15, "casen gjelder administrasjon");
  assert.equal(modulplass("04-personvern-og-modellvalg", "personlig"), 5);
  assert.equal(modulplass("99-finnes-ikke"), undefined);
  lagreKursvalg(null);
});

test("GET /api/kurs-oversikten svarer på under 20 ms med varm buffer", () => {
  kursoversikt();
  const tider: number[] = [];
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    kursoversikt();
    tider.push(performance.now() - t0);
  }
  tider.sort((a, b) => a - b);
  assert.ok(tider[3]! < 20, `median ${tider[3]!.toFixed(1)} ms`);
});

/* ---------- Hjelperne på Lær-sidene (ui/src/kurs.ts) ---------- */

const modul = (id: string, niva: Kursmodul["niva"], filmer = 2, varighet = 12): Kursmodul => ({
  id,
  tittel: `Tittel ${id}`,
  korttittel: `Kort ${id.slice(0, 2)}`,
  varighet,
  niva,
  mal: "Du kan.",
  omfattende: id.startsWith("12"),
  spor: [],
  snutter: Array.from({ length: filmer }, (_, i) => ({ id: `${id}-f${i}`, tittel: "", varighet: 90 })),
});
const ider = ["01-a", "02-b", "03-c", "04-d", "05-e", "06-f", "07-g", "08-h", "09-i", "10-j", "11-k", "12-l"];
const moduler = ider.map((id) => modul(id, Number.parseInt(id, 10) <= 5 ? "Grunnleggende" : Number.parseInt(id, 10) <= 9 ? "Viderekommen" : "Avansert"));
const spor: Kursspor = { id: "forskning", tittel: "Forskning og utdanning", linje: "", laerer: [], moduler: ider, minutter: 187, filmer: 26 };

test("tid i hele og halve timer", () => {
  assert.equal(kurs.omtrentTimer(187), "ca. 3 timer");
  assert.equal(kurs.omtrentTimer(188), "ca. 3 timer");
  assert.equal(kurs.omtrentTimer(165), "ca. 3 timer");
  assert.equal(kurs.omtrentTimer(164), "ca. 2,5 timer");
  assert.equal(kurs.omtrentTimer(60), "ca. 1 time");
  assert.equal(kurs.omtrentTimer(30), "ca. en halvtime");
  assert.equal(kurs.omtrentTimer(12), "ca. 12 min");
});

test("metalinjer: «12 moduler · ca. 3 timer · 26 filmer» og «14 min · 2 filmer»", () => {
  assert.equal(kurs.sporMeta(spor), "12 moduler · ca. 3 timer · 26 filmer");
  assert.equal(kurs.modulMeta({ varighet: 14, snutter: modul("x", "Grunnleggende").snutter }), "14 min · 2 filmer");
  assert.equal(kurs.modulMeta({ varighet: 10, snutter: modul("x", "Grunnleggende", 1).snutter }), "10 min · 1 film");
  assert.equal(kurs.modulMeta({ varighet: 10, snutter: [] }), "10 min");
});

test("«Start med 1 · …» før noe er fullført, «Fortsett med …» etterpå, og ingen knapp når alt er fullført", () => {
  assert.equal(kurs.nesteSteg(spor, moduler, {})!.tekst, "Start med 1 · Kort 01");
  const f = { "01-a": { fullfort: "x" }, "02-b": { fullfort: "x" }, "03-c": { fullfort: "x" } };
  const neste = kurs.nesteSteg(spor, moduler, f)!;
  assert.equal(neste.tekst, "Fortsett med 4 · Kort 04");
  assert.equal(neste.modul.id, "04-d");
  assert.equal(kurs.antallFullfort(spor, { ...f, "01-hva-er-en-ki-agent": { fullfort: "x" } }), 3, "gamle nøkler teller ikke");
  // Hopper over fullførte moduler midt i: første som ikke er fullført.
  assert.equal(kurs.nesteSteg(spor, moduler, { "02-b": { fullfort: "x" } })!.tekst, "Fortsett med 1 · Kort 01");
  const alle = Object.fromEntries(ider.map((id) => [id, { fullfort: "x" }]));
  assert.equal(kurs.nesteSteg(spor, moduler, alle), undefined);
});

test("modulene grupperes etter nivå med plassen i sporet", () => {
  const g = kurs.nivagrupper(spor, moduler);
  assert.deepEqual(g.map((x) => [x.niva, x.moduler.map((m) => m.nummer)]), [
    ["Grunnleggende", [1, 2, 3, 4, 5]],
    ["Viderekommen", [6, 7, 8, 9]],
    ["Avansert", [10, 11, 12]],
  ]);
  assert.deepEqual(kurs.nivagrupper({ moduler: ["01-a", "99-mangler"] }, moduler).map((x) => x.moduler.length), [1], "moduler som mangler, hoppes over");
});

test("nummer, overtittel og naboer følger valgt spor, ellers det første modulen står i", () => {
  const adm: Kursspor = { ...spor, id: "administrasjon", moduler: [...ider.slice(0, 6), "07-adm", ...ider.slice(7)] };
  const m7 = { ...modul("07-adm", "Viderekommen"), spor: ["administrasjon" as const] };
  const alle = [...moduler, m7];
  assert.equal(kurs.sporForModul({ id: "04-d", spor: ["forskning", "administrasjon"] }, [spor, adm], "administrasjon")!.id, "administrasjon");
  assert.equal(kurs.sporForModul(m7, [spor, adm], "forskning")!.id, "administrasjon", "ikke i valgt spor: første den står i");
  assert.equal(kurs.sporForModul({ id: "99-x", spor: [] }, [spor, adm], "forskning"), undefined);
  assert.equal(kurs.nummerISpor("07-adm", adm), 7);
  assert.equal(kurs.modulOvertittel(modul("04-d", "Grunnleggende", 2, 14), spor), "4 av 12 · 14 min · 2 filmer");
  assert.equal(kurs.modulOvertittel(modul("99-x", "Grunnleggende", 0, 5), undefined), "5 min");
  assert.deepEqual(Object.values(kurs.naboer("07-adm", adm, alle)).map((m) => m?.id), ["06-f", "08-h"]);
  assert.deepEqual(Object.values(kurs.naboer("01-a", spor, alle)).map((m) => m?.id), [undefined, "02-b"]);
  assert.equal(kurs.naboer("12-l", spor, alle).neste, undefined, "siste modul: Fullfør");
});

test("filmene får overtittel, teller og lengde som i spilleren", () => {
  assert.deepEqual(kurs.filmtekster("Personvern og modellvalg", 4, 0, 2), { overtittel: "4 · Personvern og modellvalg", teller: "Film 1 av 2" });
  assert.deepEqual(kurs.filmtekster("Hele løpet", undefined, 3, 4), { overtittel: "Hele løpet", teller: "Film 4 av 4" });
  assert.equal(kurs.filmlengde(95), "1 min 35 s");
  assert.equal(kurs.filmlengde(120), "2 min");
  assert.equal(kurs.filmlengde(45), "45 s");
  assert.equal(kurs.fellesTittel({ spor: ["forskning", "administrasjon"] }), "Finnes i flere retninger");
  assert.equal(kurs.fellesTittel({ spor: ["forskning"] }), undefined);
});

test("modulteksten deles i Markdown, filmer, øvelser og quiz", () => {
  const deler = kurs.delOpp("# T\n\nInn.\n\n```snutt\nforste\n```\n\n## A\n\n```oppdrag\nGjør det.\n```\n\n```snutt\nandre\n```\n\n```quiz\n[{\"sporsmal\":\"?\",\"alternativer\":[\"a\",\"b\"],\"riktig\":1,\"forklaring\":\"!\"}]\n```\n");
  assert.deepEqual(deler.map((d) => d.type), ["md", "snutt", "md", "oppdrag", "md", "snutt", "md", "quiz", "md"]);
  assert.deepEqual(deler.filter((d) => d.type === "snutt"), [{ type: "snutt", id: "forste", indeks: 0 }, { type: "snutt", id: "andre", indeks: 1 }]);
  assert.deepEqual(kurs.delOpp("```quiz\n[ugyldig\n```"), [{ type: "md", tekst: "*(Spørsmålene kunne ikke leses.)*" }]);
});

test("«Slik virker kurset» har seks punkter og sier «film», ikke «snutt»", () => {
  assert.equal(kurs.SLIK_VIRKER_KURSET.length, 6);
  for (const p of kurs.SLIK_VIRKER_KURSET) assert.doesNotMatch(p, /snutt|spor\b/i);
});

test("Lær-sidene viser ikke ordene «snutt» eller «spor» til brukeren", () => {
  const filer = ["ui/src/sider/Kurs.tsx", ...fs.readdirSync(path.join(rot, "ui/src/sider/kurs")).map((f) => `ui/src/sider/kurs/${f}`)];
  for (const f of filer) {
    // Uten kommentarer: der står ordene i koden med vilje.
    const kilde = fs.readFileSync(path.join(rot, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    // Tekst mellom JSX-tagger og i strenger som vises: «>…<», aria-label, title og tekster i anførselstegn med mellomrom.
    const synlig = [...kilde.matchAll(/(?<![=>-])>([^<>{}=;]*[a-zæøå][^<>{}=;]*)</gi), ...kilde.matchAll(/(?:aria-label|title|tekst)=\{?["`]([^"`]+)["`]/g)].map((m) => m[1]!);
    for (const t of synlig) assert.doesNotMatch(t, /\bsnutt|\bspor(et|ene)?\b/i, `${f}: «${t.trim()}»`);
  }
});

test("veiviseren, README og rutene i grensesnittet har de faste tekstene", () => {
  const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");
  const veiviser = les("ui/src/sider/Veiviser.tsx");
  assert.match(veiviser, /<small>Tre retninger med øvelser<\/small>/);
  assert.match(veiviser, /title="[^"]*Personlig assistent[^"]*"/);
  assert.match(
    les("README.md"),
    /\*\*Personlig assistent\*\*[^\n]*husholdningsbudsjett/,
  );
  const app = les("ui/src/App.tsx");
  assert.match(app, /\{ side: "kurs"; id\?: string; snutt\?: string \}/);
  assert.match(app, /#\/kurs\/snutt\//);
  assert.match(les("ui/src/sider/kurs/Film.tsx"), /lazy\(\(\) => import\("\.\.\/\.\.\/snutt\/SnuttSpiller"\)\)/);
  assert.doesNotMatch(les("ui/src/stiler/sider.css"), /\.ku-/, "ku-* står i kurs.css");
});

/* ---------- Caser i Lær ---------- */

test("modulteksten gir case-segmenter med og uten «del:», i rekkefølge", () => {
  const deler = kurs.delOpp("## Øvelse\n\nInn.\n\n```case\n03-finn-feilene\n```\n\n### Del 2: Tirsdag\n\n```case\n12-adm-en-uke-i-fjordvik\ndel: 2\n```\n\n```oppdrag\nPrøv.\n```\n");
  assert.deepEqual(deler.map((d) => d.type), ["md", "case", "md", "case", "md", "oppdrag", "md"]);
  assert.deepEqual(deler.filter((d) => d.type === "case"), [
    { type: "case", id: "03-finn-feilene" },
    { type: "case", id: "12-adm-en-uke-i-fjordvik", del: 2 },
  ]);
  // Tomme linjer og mellomrom rundt id-en er greit. En tom blokk gir ingenting.
  assert.deepEqual(kurs.delOpp("```case\n\n  07-fu-litteraturmatrise  \n\n```"), [{ type: "case", id: "07-fu-litteraturmatrise" }]);
  assert.deepEqual(kurs.delOpp("```case\n\n```"), []);
});

test("modulraden og overtittelen sier «1 case» når modulen har en case i retningen", () => {
  assert.equal(kurs.modulMeta({ varighet: 14, snutter: modul("x", "Grunnleggende").snutter }, 1), "14 min · 2 filmer · 1 case");
  assert.equal(kurs.modulMeta({ varighet: 14, snutter: [] }, 2), "14 min · 2 caser");
  assert.equal(kurs.modulMeta({ varighet: 14, snutter: [] }, 0), "14 min", "ingen case: som før");
  assert.equal(kurs.modulOvertittel(modul("04-d", "Grunnleggende", 2, 14), spor, 1), "4 av 12 · 14 min · 2 filmer · 1 case");
});

test("«Slik virker kurset» punkt 2 og 4 handler om casene, og «Prøv» står ikke der lenger", () => {
  assert.match(kurs.SLIK_VIRKER_KURSET[1], /en case/);
  assert.match(kurs.SLIK_VIRKER_KURSET[3], /«Start case»/);
  for (const p of kurs.SLIK_VIRKER_KURSET) assert.doesNotMatch(p, /«Prøv»|øvelsen til Leiv/);
});
