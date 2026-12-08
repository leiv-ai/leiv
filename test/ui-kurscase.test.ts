/**
 * Caser i Lær, kurssidene: tekstene i ui/src/kurscase-tekst.json,
 * visningen av en case eller del, kortet, statuslinjen, fremdriften på modulraden, adressene og markupen til
 * Lær-kortet og casekortet (uten DOM, med renderToStaticMarkup).
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Casesammendrag, Kurscase, Kursmodul, Laermappestatus } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const kc = await import("../ui/src/kurscase.ts");
const { Laermappekort } = await import("../ui/src/sider/kurs/Laermappe.tsx");
const { Casekort } = await import("../ui/src/sider/kurs/Casekort.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const tekstfil = JSON.parse(fs.readFileSync(path.join(rot, "ui/src/kurscase-tekst.json"), "utf8")) as Record<string, string>;

/** Alle .ts og .tsx i ui/src, uten tekstfilen. */
function kildefiler(mappe = path.join(rot, "ui/src")): string[] {
  return fs.readdirSync(mappe, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(mappe, e.name);
    if (e.isDirectory()) return kildefiler(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

/* ---------- Tekstene ---------- */

test("kurscase-tekst.json er en flat liste med tekster i bokmål uten utropstegn og uten ord kurset ikke bruker", () => {
  for (const [k, v] of Object.entries(tekstfil)) {
    assert.match(k, /^[a-zA-Z0-9]+$/, `nøkkelen ${k}`);
    assert.equal(typeof v, "string", k);
    assert.ok(v.length > 0 && v === v.trim(), `${k}: tom eller med mellomrom rundt`);
    assert.doesNotMatch(v, /!/, `${k}: utropstegn`);
    assert.doesNotMatch(v, /\bsnutt|\bspor(et|ene)?\b|\bprompt|iterasjon|Kjør case|Kjørt|øvingsmappen/i, `${k}: «${v}»`);
    if (k !== "visFasit" && k !== "skjulFasit") assert.doesNotMatch(v, /\bfasit\b/i, `${k}: «fasit» bare på knappen «Vis fasit»`);
  }
  // Ordlisten: «Start case» og «Prøvd».
  assert.equal(tekstfil.start, "Start case");
  assert.equal(tekstfil.provd, "Prøvd");
  assert.equal(tekstfil.provdForbedret, "Prøvd og forbedret");
});

test("hver nøkkel i kurscase-tekst.json brukes i grensesnittet, og hver tekst(…) i koden finnes i filen", () => {
  const filer = kildefiler();
  const kilde = filer.map((f) => fs.readFileSync(f, "utf8")).join("\n");
  // Nøklene for forsiden og case-linjen bruker U2 (Caselinje.tsx og Samtale.tsx). Til de finnes, holdes de utenfor.
  const caselinjen = fs.existsSync(path.join(rot, "ui/src/komponenter/samtale/Caselinje.tsx"));
  const U2 = new Set([
    "etikett", "etikettDel", "tilbakeTilModul", "kunngjorFelt", "hintMangler", "hintManglerLenke", "hintLovdata", "hintLovdataLenke",
    "hintCodex", "hintLokal", "region", "nesteSteg", "kunngjorNeste", "godtResultat", "visFasit", "skjulFasit", "forbedre", "hvaEndre",
    "skrivSelv", "forslag", "erstattSporsmal", "erstatt", "kunngjorForslag", "kopier", "apnePlanlagt", "tenkOver", "visFil", "lukk",
  ]);
  const ubrukt = Object.keys(tekstfil).filter((k) => !kilde.includes(`"${k}"`) && (caselinjen || !U2.has(k)));
  assert.deepEqual(ubrukt, [], `ubrukte nøkler: ${ubrukt.join(", ")}`);
  for (const f of filer) {
    for (const m of fs.readFileSync(f, "utf8").matchAll(/\b(?:tekst|tekstdeler)\(\s*"([^"]+)"/g)) {
      assert.ok(m[1]! in tekstfil, `${path.relative(rot, f)}: tekst("${m[1]}") finnes ikke i kurscase-tekst.json`);
    }
  }
});

test("ingen tekst om casene står i kurssidene utenom tekstfilen", () => {
  const filer = ["ui/src/sider/kurs/Laermappe.tsx", "ui/src/sider/kurs/Casekort.tsx"];
  for (const f of filer) {
    const kilde = fs.readFileSync(path.join(rot, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    // Synlig tekst mellom JSX-tagger med bokstaver, og aria-label/title som ren streng.
    const synlig = [...kilde.matchAll(/(?<![=>-])>\s*([^<>{}=;()]*[A-Za-zÆØÅæøå]{2,}[^<>{}=;()]*?)\s*</g)].map((m) => m[1]!.trim()).filter(Boolean);
    assert.deepEqual(synlig, [], `${f}: tekst rett i koden`);
    assert.doesNotMatch(kilde, /(?:aria-label|title)="[^"]*[a-zæøå]{3}/i, `${f}: aria-label eller title som ren streng`);
  }
});

test("tekst() fyller inn plassholderne og lar ukjente stå, og tekstdeler() gir plass til stien", () => {
  assert.equal(kc.tekst("laerKlar", { n: 12 }), "Lær-mappen er klar · 12 caser");
  assert.equal(kc.tekst("delAv", { n: 2, antall: 4 }), "Del 2 av 4");
  assert.equal(kc.tekst("delAv", { n: 2 }), "Del 2 av {antall}");
  assert.deepEqual(kc.tekstdeler("laerDialogLinje"), ["Casen trenger øvingsfilene. Leiv legger dem i ", { plass: "sti" }, "."]);
  assert.deepEqual(kc.tekstdeler("laerManglerLinje"), [{ plass: "sti" }, " finnes ikke lenger."]);
  assert.deepEqual(kc.tekstdeler("hintLovdata", { lenke: "Lovsøk" }), ["Casen slår opp i Lovdata. Last ned lovene i Lovsøk først."]);
  assert.equal(kc.laerKlarTekst(1), "Lær-mappen er klar · 1 case");
  assert.equal(kc.laerKlarTekst(12), "Lær-mappen er klar · 12 caser");
  assert.equal(kc.caseAntallTekst(1), "1 case");
  assert.equal(kc.caseAntallTekst(2), "2 caser");
});

/* ---------- Visningen av en case eller del ---------- */

const forslag = (knapp: string) => ({ knapp, oppdrag: `Gjør ${knapp}.`, hvorfor: "Fordi." });
const enkel: Kurscase = {
  format: 1, versjon: 1, modul: "03-stol-men-sjekk", mappe: "Case 03 Finn feilene i notatet", tittel: "Finn feilene i notatet",
  kort: "Et notat med fem feil.", tid: 12, data: "oppdiktet",
  filer: [{ navn: "notat.md" }, { navn: "data.csv" }],
  krav: { skrive: true, lovdata: true }, oppdrag: "Les kilde/notat.md.", godtResultat: ["a", "b"], fasit: ["f"],
  iterasjoner: [forslag("En"), forslag("To")], refleksjon: ["Hva så du?"],
};
const delt: Kurscase = {
  format: 1, versjon: 1, modul: "12-adm-en-uke-i-forvaltningen", mappe: "Case 12 En uke i Fjordvik", tittel: "En uke i Fjordvik",
  kort: "Fire dager.", tid: 50, data: "oppdiktet",
  filer: [{ navn: "1-mandag/innboks/01-a.txt" }, { navn: "1-mandag/innboks/02-b.txt" }, { navn: "1-mandag/fakta.md" }, { navn: "1-mandagen.md" }, { navn: "2-tirsdag/stikkord.txt" }, { navn: "3-onsdag/opptak.csv" }],
  refleksjon: ["Hele uka?"],
  deler: [
    { tittel: "Mandag", kort: "Innboksen.", tid: 10, filer: ["1-mandag/"], oppdrag: "Les.", godtResultat: ["a", "b"], iterasjoner: [forslag("A"), forslag("B")], krav: { skrive: true } },
    { tittel: "Tirsdag", kort: "Møtebok.", tid: 15, filer: ["2-tirsdag/stikkord.txt", "3-onsdag"], ferdighet: "saksframlegg-og-notat", oppdrag: "Skriv.", godtResultat: ["a", "b"], fasit: ["x"], iterasjoner: [forslag("C"), forslag("D")], refleksjon: ["Del to?"] },
    { tittel: "Torsdag", kort: "Innsyn.", tid: 15, filer: [], anbefaltModell: "lokal", oppdrag: "Vurder.", godtResultat: ["a", "b"], iterasjoner: [forslag("E"), forslag("F")] },
    { tittel: "Fredag", kort: "Rydding.", tid: 10, filer: ["1-mandagen.md"], oppdrag: "Rydd.", godtResultat: ["a", "b"], iterasjoner: [forslag("G"), forslag("H")], refleksjon: ["Fredag?"] },
  ],
};

test("casevisning: en enkel case har alt fra toppnivået", () => {
  const v = kc.casevisning(enkel)!;
  assert.equal(v.tittel, "Finn feilene i notatet");
  assert.equal(v.casetittel, "Finn feilene i notatet");
  assert.equal(v.del, undefined);
  assert.deepEqual(v.filer, ["notat.md", "data.csv"]);
  assert.deepEqual(v.krav, { skrive: true, lovdata: true });
  assert.deepEqual(v.fasit, ["f"]);
  assert.deepEqual(v.refleksjon, ["Hva så du?"]);
  assert.equal(v.iterasjoner.length, 2);
  assert.equal(kc.casevisning(enkel, 1), undefined, "en enkel case har ingen deler");
  assert.equal(kc.casevisning({ ...enkel, fasit: [] })!.fasit, undefined, "tom fasit: ingen «Vis fasit»");
});

test("casevisning: en del arver ingenting fra toppnivået, unntatt tittelen og «Tenk over» i siste del", () => {
  const d1 = kc.casevisning(delt, 1)!;
  assert.equal(d1.tittel, "Mandag");
  assert.equal(d1.casetittel, "En uke i Fjordvik");
  assert.equal(d1.del, 1);
  assert.equal(d1.antallDeler, 4);
  assert.deepEqual(d1.filer, ["1-mandag/innboks/01-a.txt", "1-mandag/innboks/02-b.txt", "1-mandag/fakta.md"], "mappen «1-mandag/» tar med undermappene, ikke «1-mandagen.md»");
  assert.deepEqual(d1.refleksjon, []);
  assert.equal(d1.ferdighet, undefined);
  const d2 = kc.casevisning(delt, 2)!;
  assert.deepEqual(d2.filer, ["2-tirsdag/stikkord.txt", "3-onsdag/opptak.csv"], "en mappe uten «/» til slutt virker også");
  assert.equal(d2.ferdighet, "saksframlegg-og-notat");
  assert.deepEqual(d2.fasit, ["x"]);
  assert.deepEqual(d2.refleksjon, ["Del to?"]);
  assert.deepEqual(d2.krav, {});
  assert.equal(kc.casevisning(delt, 3)!.anbefaltModell, "lokal");
  assert.deepEqual(kc.casevisning(delt, 3)!.filer, []);
  assert.deepEqual(kc.casevisning(delt, 4)!.refleksjon, ["Fredag?", "Hele uka?"], "siste del: casens «Tenk over» i tillegg");
  assert.deepEqual(kc.casevisning(delt, 4)!.filer, ["1-mandagen.md"]);
  for (const ugyldig of [undefined, 0, 5, 1.5]) assert.equal(kc.casevisning(delt, ugyldig), undefined, `del ${ugyldig}`);
});

test("casevisning virker for hver case i kurs/caser", () => {
  const mappe = path.join(rot, "kurs/caser");
  const ider = fs.existsSync(mappe) ? fs.readdirSync(mappe).filter((n) => /^\d{2}-/.test(n) && fs.existsSync(path.join(mappe, n, "case.json"))) : [];
  for (const id of ider) {
    const c = JSON.parse(fs.readFileSync(path.join(mappe, id, "case.json"), "utf8")) as Kurscase;
    if (c.deler?.length) {
      c.deler.forEach((d, i) => {
        const v = kc.casevisning(c, i + 1);
        assert.ok(v, `${id} del ${i + 1}`);
        assert.equal(v!.tittel, d.tittel);
        assert.ok(v!.oppdrag.length > 0, `${id} del ${i + 1}: oppdraget`);
        for (const f of v!.filer) assert.ok(c.filer.some((x) => x.navn === f), `${id} del ${i + 1}: ${f}`);
      });
      assert.deepEqual(kc.casevisning(c, c.deler.length)!.refleksjon.slice(-c.refleksjon.length), c.refleksjon, `${id}: «Tenk over» i siste del`);
    } else {
      const v = kc.casevisning(c);
      assert.ok(v, id);
      assert.equal(v!.filer.length, c.filer.length, id);
    }
  }
});

/* ---------- Kortet ---------- */

const sammendrag = (c: Kurscase, id: string): Casesammendrag => ({
  id, modul: c.modul, ...(c.spor ? { spor: c.spor } : {}), mappe: c.mappe, tittel: c.tittel, kort: c.kort, tid: c.tid, data: c.data,
  kilder: c.kilder ?? [], filer: c.filer.map((f) => f.navn), krav: c.krav ?? {},
  ...(c.deler ? { deler: c.deler.map((d) => ({ tittel: d.tittel, kort: d.kort, tid: d.tid, filer: d.filer, krav: d.krav ?? {} })) } : {}),
});

test("kortet: overtittel, knapp og filene for en case og en del", () => {
  const s = sammendrag(enkel, "03-finn-feilene");
  const v = kc.kortvisning(s)!;
  assert.equal(kc.kortOvertittel(v), "Case · 12 min");
  assert.equal(kc.startTekst(v.del), "Start case");
  const d = kc.kortvisning(sammendrag(delt, "12-adm-en-uke-i-fjordvik"), 2)!;
  assert.equal(kc.kortOvertittel(d), "Case · Del 2 av 4 · 15 min");
  assert.equal(kc.startTekst(d.del), "Start del 2");
  assert.deepEqual(d.filer, ["2-tirsdag/stikkord.txt", "3-onsdag/opptak.csv"]);
  assert.equal(kc.kortvisning(s, 1), undefined);
  assert.equal(kc.kortvisning(sammendrag(delt, "x"), 9), undefined);
});

test("filbrikkene: høyst fire med navnet uten mapper, så «+ 3 til» med resten i title", () => {
  assert.deepEqual(kc.filbrikker(["a.md", "b/c.csv"]), { vis: [{ navn: "a.md", sti: "a.md" }, { navn: "c.csv", sti: "b/c.csv" }], flere: 0 });
  const mange = kc.filbrikker(["1.md", "2.md", "3.md", "4.md", "x/5.md", "6.md", "7.md"]);
  assert.equal(mange.vis.length, 4);
  assert.equal(mange.flere, 3);
  assert.equal(mange.flereTekst, "+ 3 til");
  assert.equal(mange.flereTittel, "x/5.md\n6.md\n7.md");
});

test("merket for dataene: oppdiktet, offentlig eller begge, med kildene i title", () => {
  assert.deepEqual(kc.dataMerke("oppdiktet"), { tekst: "Oppdiktet", tittel: "Alle personer, steder, saker og tall er oppdiktet." });
  const kilde = { navn: "Statistisk sentralbyrå (SSB), statistikkbanken, tabell 14523", url: "https://www.ssb.no/statbank/table/14523", lisens: "CC BY 4.0" as const, hentet: "2026-11-30" };
  const m = kc.dataMerke("blandet", [kilde, { ...kilde, hentet: "2026-01-05" }]);
  assert.equal(m.tekst, "Oppdiktet og offentlig");
  assert.equal(m.tittel, "Kilde: Statistisk sentralbyrå (SSB), statistikkbanken, tabell 14523, hentet 30. november 2026. Lisens: CC BY 4.0.\nKilde: Statistisk sentralbyrå (SSB), statistikkbanken, tabell 14523, hentet 5. januar 2026. Lisens: CC BY 4.0.");
  assert.equal(kc.dataMerke("offentlig", [kilde]).tekst, "Offentlige data");
  assert.equal(kc.langDato("2026-13-01"), "2026-13-01", "ugyldig måned står som den er");
});

test("statuslinjen: ingenting før casen er prøvd, så «Prøvd» og merknaden om filene", () => {
  assert.deepEqual(kc.statuslinje("klar", null), {});
  assert.deepEqual(kc.statuslinje(undefined, undefined), {});
  assert.deepEqual(kc.statuslinje("klar", { provd: "t", samtale: "s1" }), { provd: { tekst: "Prøvd", samtale: "s1" } });
  assert.deepEqual(kc.statuslinje("endret", { provd: "t", forbedret: "t", samtale: "s1" }), {
    provd: { tekst: "Prøvd og forbedret", samtale: "s1" },
    merknad: { tekst: "Filene er endret", tittel: "Noen av originalfilene i kilde er endret eller borte. «Tilbakestill case» legger dem inn på nytt." },
  });
  assert.equal(kc.statuslinje("ny-versjon", null).merknad?.tekst, "Ny versjon av filene");
  assert.deepEqual(kc.statuslinje("klar", null, true), { merknad: { tekst: "Tilbakestilt" } });
  assert.equal(kc.statuslinje("mangler", { provd: "t" }).provd?.samtale, undefined, "uten samtale: ingen «Åpne samtalen»");
  assert.equal(kc.harCasemappe("klar") && kc.harCasemappe("endret") && kc.harCasemappe("ny-versjon"), true);
  assert.equal(kc.harCasemappe("mangler") || kc.harCasemappe("ingen-laermappe") || kc.harCasemappe(undefined), false);
});

/* ---------- Modulraden ---------- */

test("modul 4 har én case per retning, modul 12 fire deler: «1 case» og haken når alt er prøvd", () => {
  const adm = { ...sammendrag(enkel, "04-adm-anonymiser-henvendelse"), modul: "04-personvern", spor: "administrasjon" as const };
  const fu = { ...sammendrag(enkel, "04-fu-anonymiser-intervju"), modul: "04-personvern", spor: "forskning" as const };
  const tolv = sammendrag(delt, "12-adm-en-uke-i-fjordvik");
  const caser = [adm, fu, tolv];
  const m4: Pick<Kursmodul, "caser"> = { caser: [{ id: adm.id }, { id: fu.id }] };
  const m12: Pick<Kursmodul, "caser"> = { caser: [1, 2, 3, 4].map((del) => ({ id: tolv.id, del })) };
  assert.equal(kc.antallCaser(m4, caser, "administrasjon"), 1);
  assert.equal(kc.antallCaser(m4, caser, null), 2, "ingen retning valgt: begge");
  assert.equal(kc.antallCaser(m12, caser, "administrasjon"), 1);
  assert.equal(kc.antallCaser({ caser: [{ id: "99-finnes-ikke" }] }, caser, null), 0);
  assert.equal(kc.modulHarProvdAlle(m4, caser, { [fu.id]: { provd: "t" } }, "administrasjon"), false, "den andre retningens case teller ikke");
  assert.equal(kc.modulHarProvdAlle(m4, caser, { [adm.id]: { provd: "t" } }, "administrasjon"), true);
  const tre = Object.fromEntries([1, 2, 3].map((n) => [String(n), { provd: "t", samtale: "s" }]));
  assert.equal(kc.modulHarProvdAlle(m12, caser, { [tolv.id]: { deler: tre } }, "administrasjon"), false, "tre av fire deler");
  assert.equal(kc.modulHarProvdAlle(m12, caser, { [tolv.id]: { deler: { ...tre, "4": { provd: "t", samtale: "s" } } } }, "administrasjon"), true);
  assert.equal(kc.modulHarProvdAlle({ caser: [] }, caser, {}, null), false, "uten case: ingen hake");
  assert.equal(kc.gjelderRetning(adm, "forskning"), false);
  assert.equal(kc.gjelderRetning(tolv, "forskning"), true, "uten spor: alltid");
});

/* ---------- Lær-mappen og adressene ---------- */

test("Lær-mappen: tilstanden, kortet og hva «Start case» gjør først", () => {
  const ny: Laermappestatus = { valgt: false, avslatt: false, forslag: "/home/kari/Leiv/Lær" };
  const avslatt: Laermappestatus = { ...ny, avslatt: true };
  const finnes: Laermappestatus = { valgt: true, sti: "/home/kari/Leiv/Lær", finnes: true, antall: 12 };
  const borte: Laermappestatus = { ...finnes, finnes: false };
  assert.deepEqual([ny, avslatt, finnes, borte].map(kc.laermappetilstand), ["ny", "avslatt", "finnes", "mangler"]);
  assert.deepEqual([ny, avslatt, finnes, borte].map(kc.startplan), ["dialog-ny", "dialog-ny", "videre", "dialog-mangler"]);
  assert.equal(kc.visLaerkort(ny, "administrasjon"), true);
  assert.equal(kc.visLaerkort(ny, null), false, "først når en retning er valgt");
  assert.equal(kc.visLaerkort(avslatt, "forskning"), false, "«Ikke nå» huskes");
  assert.equal(kc.visLaerkort(finnes, "forskning"), false);
  assert.equal(kc.hjemFraForslag("/home/kari/Leiv/Lær"), "/home/kari");
  assert.equal(kc.hjemFraForslag("C:\\Users\\kari\\Leiv\\Lær"), "C:\\Users\\kari");
  assert.equal(kc.hjemFraForslag("/home/kari/Leiv/Lær/"), "/home/kari");
  assert.equal(kc.hjemFraForslag("/home/kari/annet/Lær"), undefined);
});

test("adressene: #/?case=<id>&del=<n> og tilbake til kortet med ?til=", () => {
  assert.equal(kc.caseAdresse("03-finn-feilene"), "#/?case=03-finn-feilene");
  assert.equal(kc.caseAdresse("12-adm-en-uke-i-fjordvik", 2), "#/?case=12-adm-en-uke-i-fjordvik&del=2");
  assert.equal(kc.caseAnker("03-finn-feilene"), "case-03-finn-feilene");
  assert.equal(kc.caseAnker("12-adm-en-uke-i-fjordvik", 2), "case-12-adm-en-uke-i-fjordvik-del-2");
  assert.equal(kc.modulAdresse("12-adm-en-uke-i-forvaltningen", "12-adm-en-uke-i-fjordvik", 2), "#/kurs/12-adm-en-uke-i-forvaltningen?til=case-12-adm-en-uke-i-fjordvik-del-2");
  assert.equal(kc.modulAdresse("03-stol-men-sjekk"), "#/kurs/03-stol-men-sjekk");
  assert.equal(kc.lesTil("#/kurs/03-stol-men-sjekk?til=case-03-finn-feilene"), "case-03-finn-feilene");
  assert.equal(kc.lesTil("#/kurs/03-stol-men-sjekk"), undefined);
  assert.equal(kc.lesTil("#/kurs/x?til=%3Cimg%3E"), undefined, "bare ankere casekortene har");
  const q = new URLSearchParams(kc.caseAdresse("12-adm-en-uke-i-fjordvik", 3).split("?")[1]);
  assert.deepEqual([q.get("case"), q.get("del")], ["12-adm-en-uke-i-fjordvik", "3"]);
});

/* ---------- Markupen (uten DOM) ---------- */

const ingen = () => {};

test("Lær-kortet: tittel, stien i mono med ~ og hele stien i title, og de tre knappene", () => {
  const laermappe: Laermappestatus = { valgt: false, avslatt: false, forslag: "/home/kari/Leiv/Lær" };
  const html = renderToStaticMarkup(React.createElement(Laermappekort, { laermappe, valgt: "administrasjon", hjem: "/home/kari", oppdater: ingen, etterAvsla: ingen }));
  assert.match(html, /<section class="kort ku-laer" aria-labelledby="[^"]+">/);
  assert.match(html, /<h2 id="[^"]+" class="ku-laer-tittel">Lag en Lær-mappe\?<\/h2>/);
  assert.match(html, /Leiv legger dem i <span class="ku-laer-sti" title="\/home\/kari\/Leiv\/Lær">~\/Leiv\/Lær<\/span>, én mappe per case\./);
  assert.match(html, /class="knapp primar"[^>]*>Lag mappen</);
  assert.match(html, /class="knapp tekst"[^>]*>Ikke nå</);
  assert.match(html, /class="knapp lenke ku-laer-annet"[^>]*>Velg et annet sted</);
  for (const [l, valgt] of [[{ ...laermappe, avslatt: true }, "administrasjon"], [laermappe, null], [{ valgt: true, sti: "/x/Lær", finnes: true, antall: 3 }, "forskning"]] as const) {
    assert.equal(renderToStaticMarkup(React.createElement(Laermappekort, { laermappe: l as Laermappestatus, valgt, oppdater: ingen, etterAvsla: ingen })), "", JSON.stringify(l));
  }
});

test("casekortet: aside med anker og navn, overtittel, merket, filene og «Start case» med etikett og forklaring", () => {
  const s = { ...sammendrag(enkel, "03-finn-feilene"), filer: ["a.md", "b.csv", "c.docx", "d.xlsx", "e.txt", "f.md"] };
  const props = { laermappe: { valgt: false, avslatt: false, forslag: "/h/Leiv/Lær" } as Laermappestatus, oppdaterLaermappe: ingen, oppdaterCasefremdrift: ingen };
  const html = renderToStaticMarkup(React.createElement(Casekort, { id: s.id, sammendrag: s, casefremdrift: {}, ...props }));
  assert.match(html, /^<aside class="ku-case" id="case-03-finn-feilene" tabindex="-1" aria-labelledby="([^"]+)">/);
  const navn = /aria-labelledby="([^"]+)"/.exec(html)![1];
  assert.match(html, new RegExp(`<p class="ku-case-tittel" id="${navn}">Finn feilene i notatet</p>`));
  assert.match(html, /<span>Case · 12 min<\/span><span class="etikett ku-case-data" title="Alle personer, steder, saker og tall er oppdiktet\.">Oppdiktet<\/span>/);
  assert.equal((html.match(/class="brikke ku-case-fil"/g) ?? []).length, 4);
  assert.match(html, /title="kilde\/a\.md"><span class="filtype md" aria-hidden="true">MD<\/span><span class="navn">a\.md<\/span>/);
  assert.match(html, /<li class="ku-case-flere" title="e\.txt\nf\.md">\+ 2 til<\/li>/);
  assert.match(html, /aria-label="Start case: Finn feilene i notatet" title="Åpner casen i en ny samtale\. Oppdraget står i feltet, og du sender selv\."/);
  assert.match(html, /<span class="ku-case-status" aria-live="polite"><\/span>/, "ingenting før casen er prøvd");
  assert.doesNotMatch(html, /Mer for casen/, "⋯ bare når casemappen finnes");
  // Prøvd: «✓ Prøvd og forbedret · Åpne samtalen» med lenke til samtalen.
  const provd = renderToStaticMarkup(React.createElement(Casekort, { id: s.id, sammendrag: s, casefremdrift: { [s.id]: { provd: "t", forbedret: "t", samtale: "abc" } }, ...props }));
  assert.match(provd, /<span>Prøvd og forbedret<\/span><span aria-hidden="true"> · <\/span><a href="#\/samtale\/abc">Åpne samtalen<\/a>/);
  // En del: «Start del 2», og etiketten nevner casen og delen.
  const d = sammendrag(delt, "12-adm-en-uke-i-fjordvik");
  const del = renderToStaticMarkup(React.createElement(Casekort, { id: d.id, del: 2, sammendrag: d, casefremdrift: { [d.id]: { deler: { "2": { provd: "t", samtale: "s2" } } } }, ...props }));
  assert.match(del, /id="case-12-adm-en-uke-i-fjordvik-del-2"/);
  assert.match(del, /<span>Case · Del 2 av 4 · 15 min<\/span>/);
  assert.match(del, /aria-label="Start case: En uke i Fjordvik · Tirsdag"[^>]*>Start del 2 /);
  assert.match(del, /<span>Prøvd<\/span><span aria-hidden="true"> · <\/span><a href="#\/samtale\/s2">/);
  // En case som ikke finnes.
  assert.equal(renderToStaticMarkup(React.createElement(Casekort, { id: "99-x", casefremdrift: {}, ...props })), '<p class="ku-case-tom" id="case-99-x">Fant ikke casen.</p>');
});
