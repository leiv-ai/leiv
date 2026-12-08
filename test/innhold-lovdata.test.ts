/**
 * Lovdata: ledd og bokstavpunkter i lovteksten, tydelig melding når loven ikke
 * finnes, og artikler i personvernforordningen. HTML-en er bygd som i Lovdatas datasett «Gjeldende lover».
 * sok_lov og hent_paragraf gir hele tittelen på loven med dato og nummer, og steglinjen i grensesnittet
 * viser lovens vanlige navn fra resultatet.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lovdata-"));
process.env.LEIV_HJEM = hjem;

const { tolkLov, tilTekst, hentParagraf, sokLov } = await import("../src/lovdata.ts");
const { skrivJson } = await import("../src/stier.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");
const { stegTekst } = await import("../ui/src/komponenter/samtale/stegtekst.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const hode = (dokid: string, tittel: string, kort: string) =>
  `<!DOCTYPE html><html><body><header><dl><dd class="dokid">NL/${dokid}</dd><dd class="refid">${dokid}</dd>` +
  `<dd class="title">${tittel}</dd><dd class="titleShort">${kort}</dd><dd class="dateInForce">2009-01-01</dd>` +
  `<dd class="lastChangeInForce">2026-07-01</dd></dl></header><main class="documentBody">`;

// offentleglova § 14 slik den står i datasettet: tre ledd, og punktene a–d inne i andre ledd.
const OFFL = `${hode("lov/2006-05-19-16", "Lov om rett til innsyn i dokument i offentleg verksemd (offentleglova)", "Offentleglova – offl")}
<article class="legalArticle" data-name="§14" id="p14"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 14</span>. <span class="legalArticleTitle">Dokument utarbeidde for eiga saksførebuing (organinterne dokument)</span></h3><article class="legalP" id="l1">Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.</article><article class="legalP" id="l2">Første ledd gjeld ikkje:<ol class="defaultList" type="a"><li data-name="a." value="1"><article class="listArticle"><article class="legalP">dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,</article></article></li><li data-name="b." value="2"><article class="listArticle"><article class="legalP">generelle retningslinjer for saksbehandlinga til organet,</article></article></li><li data-name="c." value="3"><article class="listArticle"><article class="legalP">føredrag til saker som er avgjorde av Kongen i statsråd, og</article></article></li><li data-name="d." value="4"><article class="listArticle"><article class="legalP">presedenskort og liknande, men ikkje dersom kortet gjengir organinterne vurderingar.</article></article></li></ol></article><article class="legalP" id="l3">Kongen kan gi forskrift om at det ikkje skal kunne gjerast unntak etter første ledd i paragrafen her for bestemte dokument i bestemte statlege eller statleg tilknytte organ.</article><article class="changesToParent">Endra ved lov …</article></article>
</main></body></html>`;

const OFFL_14 = [
  "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.",
  "",
  "Første ledd gjeld ikkje:",
  "a. dokument eller del av dokument som inneheld den endelege avgjerda til organet i ei sak,",
  "b. generelle retningslinjer for saksbehandlinga til organet,",
  "c. føredrag til saker som er avgjorde av Kongen i statsråd, og",
  "d. presedenskort og liknande, men ikkje dersom kortet gjengir organinterne vurderingar.",
  "",
  "Kongen kan gi forskrift om at det ikkje skal kunne gjerast unntak etter første ledd i paragrafen her for bestemte dokument i bestemte statlege eller statleg tilknytte organ.",
].join("\n");

/** Personopplysningsloven med (eller uten) personvernforordningen etter § 34, som i datasettet. */
const popl = (medForordning: boolean) => `${hode("lov/2018-06-15-38", "Lov om behandling av personopplysninger (personopplysningsloven)", "Personopplysningsloven")}
<article class="legalArticle" data-name="§1" id="p1"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 1</span>. <span class="legalArticleTitle">Gjennomføring av personvernforordningen</span></h3><article class="legalP">EØS-avtalen vedlegg XI nr. 5e (forordning (EU) 2016/679) … gjelder som lov med de tilpasningene som følger av vedlegg XI, protokoll 1 og avtalen for øvrig.</article></article>
<article class="legalArticle" data-name="§6" id="p6"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 6</span>. <span class="legalArticleTitle">Behandling av særlige kategorier av personopplysninger i arbeidsforhold</span></h3><article class="legalP">Paragraf seks.</article></article>
<article class="legalArticle" data-name="§34" id="p34"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 34</span>. <span class="legalArticleTitle">Endringer i andre lover</span></h3><article class="legalP">Fra den tiden loven trer i kraft, gjøres følgende endringer i andre lover: – – –</article></article>
${
  medForordning
    ? `<section class="section"><h2>EUROPAPARLAMENTS- OG RÅDSFORORDNING (EU) 2016/679 … (generell personvernforordning)</h2><article class="legalP">EUROPAPARLAMENTET OG RÅDET FOR DEN EUROPEISKE UNION HAR – under henvisning til … FORTALEN</article><footer class="footnotes"><article class="footnote"><span class="footnoteLabel">1</span> EUT C 229 av 31.7.2012.</article></footer>
<section class="section" data-name="kapI"><h3>KAPITTEL I Alminnelige bestemmelser</h3><article class="legalArticle" data-name="gdpr/a1" id="a1"><h4 class="legalArticleHeader"><span class="legalArticleValue">Artikkel 1</span>. <span class="legalArticleTitle">Formål og mål</span></h4><article class="numberedLegalP" data-numerator="1">1. Denne forordning fastsetter regler om vern av fysiske personer.</article></article></section>
<section class="section" data-name="kapII"><h3>KAPITTEL II Prinsipper</h3><article class="legalArticle" data-name="gdpr/a6" id="a6"><h4 class="legalArticleHeader"><span class="legalArticleValue">Artikkel 6</span>. <span class="legalArticleTitle">Behandlingens lovlighet</span></h4><article class="numberedLegalP" data-numerator="1">1. Behandlingen er bare lovlig dersom og i den grad minst ett av følgende vilkår er oppfylt:<ol class="defaultList" type="a"><li data-name="a."><article class="listArticle"><article class="legalP">den registrerte har samtykket,</article></article></li><li data-name="f."><article class="listArticle"><article class="legalP">behandlingen er nødvendig for berettigede interesser.</article></article></li></ol></article><article class="numberedLegalP" data-numerator="2">2. Medlemsstatene kan opprettholde mer spesifikke bestemmelser.</article></article></section></section>`
    : ""
}
</main></body></html>`;

const FVL = `${hode("lov/1967-02-10", "Lov om behandlingsmåten i forvaltningssaker (forvaltningsloven)", "Forvaltningsloven – fvl")}
<article class="legalArticle" data-name="§24" id="p24"><h3 class="legalArticleHeader"><span class="legalArticleValue">§ 24</span>.</h3><article class="legalP">Enkeltvedtak skal grunngis.</article></article>
</main></body></html>`;

function lagIndeks(...html: string[]) {
  skrivJson(path.join(hjem, "lovdata", "indeks.json"), { hentet: new Date().toISOString(), lover: html.map((h) => tolkLov(h)!) });
}

/* ---------- Ledd og bokstavpunkter ---------- */

test("tilTekst: tom linje mellom ledd, punktene på hver sin linje under innledningen", () => {
  const lov = tolkLov(OFFL)!;
  assert.equal(lov.paragrafer[0]!.tekst, OFFL_14);
  // To ledd uten liste, og en liste som avslutter et ledd.
  assert.equal(tilTekst('<article class="legalP">Første.</article><article class="legalP">Andre.</article>'), "Første.\n\nAndre.");
  assert.equal(tilTekst('<p>Innledning:</p><ol><li data-name="1.">en</li><li data-name="2.">to</li></ol><p>Slutt.</p>'), "Innledning:\n\n1. en\n2. to\n\nSlutt.");
});

test("en paragraf slutter der artikkelen lukkes (ikke fortalen og fotnotene etter § 34)", () => {
  const lov = tolkLov(popl(true))!;
  assert.deepEqual(lov.paragrafer.map((p) => p.navn), ["§1", "§6", "§34", "gdpr/a1", "gdpr/a6"]);
  const p34 = lov.paragrafer.find((p) => p.navn === "§34")!;
  assert.equal(p34.tekst, "Fra den tiden loven trer i kraft, gjøres følgende endringer i andre lover: – – –");
  const a6 = lov.paragrafer.find((p) => p.navn === "gdpr/a6")!;
  assert.equal(a6.overskrift, "Behandlingens lovlighet");
  assert.equal(
    a6.tekst,
    "1. Behandlingen er bare lovlig dersom og i den grad minst ett av følgende vilkår er oppfylt:\na. den registrerte har samtykket,\nf. behandlingen er nødvendig for berettigede interesser.\n\n2. Medlemsstatene kan opprettholde mer spesifikke bestemmelser.",
  );
});

/* ---------- Loven finnes ikke ---------- */

test("hentParagraf sier at lovdatabasen bare har lover når navnet ikke finnes", () => {
  lagIndeks(FVL, OFFL);
  const r = hentParagraf("forvaltningsforskriften", "17") as { feil: string };
  assert.match(r.feil, /^Fant ingen gjeldende lov som heter «forvaltningsforskriften»\./);
  assert.match(r.feil, /Lovdatabasen har bare lover, ikke forskrifter, rundskriv eller EU-forordninger/);
  assert.match(r.feil, /lovdata\.no/);
  // Paragrafen finnes ikke: meldingen viser hvilke paragrafer loven har.
  assert.match((hentParagraf("forvaltningsloven", "99") as { feil: string }).feil, /^Fant ikke § 99 i Forvaltningsloven – fvl\. Loven har 1 paragrafer \(fra § 24 til § 24\)\./);
  // Artikkel i en lov som bare har paragrafer.
  assert.match((hentParagraf("offentleglova", "artikkel 14") as { feil: string }).feil, /Loven har paragrafer, ikke artikler/);
  const offl = hentParagraf("offentleglova", "14") as { tekst: string; paragraf: string };
  assert.equal(offl.paragraf, "§ 14");
  assert.equal(offl.tekst, OFFL_14);
});

/* ---------- Personvernforordningen ---------- */

test("artikler i personvernforordningen slås opp der Lovdata har dem (i personopplysningsloven)", () => {
  lagIndeks(FVL, popl(true));
  const varianter: [string, string][] = [
    ["personvernforordningen", "artikkel 6"],
    ["GDPR", "art. 6"],
    ["gdpr art.", "6"], // slik «leiv lov vis gdpr art. 6» deler opp
    ["personvernforordningen artikkel", "6"],
    ["Personvernforordningen (GDPR)", "6 nr. 1 bokstav f"],
    ["personopplysningsloven", "artikkel 6"],
    ["personopplysningsloven", "gdpr/a6"],
    ["EUs personvernforordning", "§ 6"],
  ];
  for (const [lov, paragraf] of varianter) {
    const r = hentParagraf(lov, paragraf) as Record<string, string>;
    assert.ok(!("feil" in r), `${lov} ${paragraf}: ${r.feil}`);
    assert.equal(r.korttittel, "Personvernforordningen", `${lov} ${paragraf}`);
    assert.equal(r.paragraf, "artikkel 6");
    assert.equal(r.overskrift, "Behandlingens lovlighet");
    assert.equal(r.lenke, "https://lovdata.no/lov/2018-06-15-38/gdpr/a6");
    assert.match(r.lov, /gjelder som lov etter personopplysningsloven § 1/);
  }
  // Uten «artikkel» er det personopplysningslovens egen paragraf.
  assert.equal((hentParagraf("personopplysningsloven", "6") as Record<string, string>).paragraf, "§ 6");
  assert.match((hentParagraf("gdpr", "100") as { feil: string }).feil, /Fant ikke artikkel 100 i personvernforordningen\. Den har artikkel 1 til 2\./);
  assert.match((hentParagraf("gdpr", "") as { feil: string }).feil, /hvilken artikkel/);
  // Søket viser artikkelen med forordningens navn.
  const treff = sokLov("behandlingens lovlighet");
  assert.ok(Array.isArray(treff));
  assert.ok(treff.some((t) => t.korttittel === "Personvernforordningen" && t.paragraf === "artikkel 6"), JSON.stringify(treff.map((t) => [t.korttittel, t.paragraf])));
});

test("uten forordningsteksten i indeksen gis en tydelig melding med henvisning til personopplysningsloven § 1 og Lovdata", () => {
  lagIndeks(FVL, popl(false));
  for (const [lov, paragraf] of [["personvernforordningen", "artikkel 6"], ["personopplysningsloven", "art. 6"]] as const) {
    const r = hentParagraf(lov, paragraf) as { feil: string };
    assert.ok("feil" in r, `${lov} ${paragraf}`);
    assert.match(r.feil, /^Teksten i personvernforordningen \(GDPR\) artikkel 6 finnes ikke i lovdatabasen på denne maskinen\./);
    assert.match(r.feil, /gjelder som norsk lov etter personopplysningsloven § 1/);
    assert.match(r.feil, /https:\/\/lovdata\.no\/lov\/2018-06-15-38\/gdpr\/a6/);
  }
  // Heller ikke personopplysningsloven i indeksen.
  lagIndeks(FVL);
  assert.match((hentParagraf("GDPR", "artikkel 9") as { feil: string }).feil, /artikkel 9 finnes ikke i lovdatabasen[\s\S]*gdpr\/a9/);
});

test("verktøyene gir hele tittelen, og steglinjen viser lovens vanlige navn", async () => {
  lagIndeks(FVL, popl(true), OFFL);
  const ctx = { arbeidsmappe: hjem, tilgang: "full", malform: "bokmål", godkjenn: async () => true } as unknown as Parameters<typeof utforVerktoy>[2];
  const kjor = async (navn: string, input: Record<string, string>) => {
    const r = await utforVerktoy(navn, input, ctx);
    assert.equal(r.feil, undefined, r.innhold);
    return r.innhold;
  };
  const steg = (input: Record<string, string>, resultat: string) => stegTekst({ id: "1", navn: "hent_paragraf", input, resultat }, false, []);

  const fvl = await kjor("hent_paragraf", { lov: "lov/1967-02-10", paragraf: "24" });
  assert.match(fvl, /^Forvaltningsloven – fvl § 24\nLov: Lov om behandlingsmåten i forvaltningssaker \(forvaltningsloven\), LOV-1967-02-10\nKilde: https:\/\/lovdata\.no\/lov\/1967-02-10\/§24 /);
  assert.equal(steg({ lov: "lov/1967-02-10", paragraf: "24" }, fvl), "Slo opp forvaltningsloven § 24");

  const offl = await kjor("hent_paragraf", { lov: "offl", paragraf: "14" });
  assert.match(offl, /\nLov: Lov om rett til innsyn i dokument i offentleg verksemd \(offentleglova\), LOV-2006-05-19-16\n/);
  assert.equal(steg({ lov: "offl", paragraf: "14" }, offl), "Slo opp offentleglova § 14");

  // Artikler står i personvernforordningen, som har sin egen tittel (ikke personopplysningslovens).
  const art = await kjor("hent_paragraf", { lov: "personopplysningsloven", paragraf: "artikkel 6" });
  assert.match(art, /^Personvernforordningen artikkel 6 \(Behandlingens lovlighet\)\nLov: Personvernforordningen \(forordning \(EU\) 2016\/679\), som gjelder som lov etter personopplysningsloven § 1\n/);
  assert.equal(steg({ lov: "personopplysningsloven", paragraf: "artikkel 6" }, art), "Slo opp personvernforordningen artikkel 6");
  const popl6 = await kjor("hent_paragraf", { lov: "personopplysningsloven", paragraf: "6" });
  assert.match(popl6, /\nLov: Lov om behandling av personopplysninger \(personopplysningsloven\), LOV-2018-06-15-38\n/);
  assert.equal(steg({ lov: "personopplysningsloven", paragraf: "6" }, popl6), "Slo opp personopplysningsloven § 6");

  // Søket: hele tittelen én gang per lov, også for forordningen.
  const sokt = await kjor("sok_lov", { sporring: "behandlingens lovlighet" });
  assert.match(sokt, /Personvernforordningen artikkel 6 \(Behandlingens lovlighet\)\nLov: Personvernforordningen \(forordning \(EU\) 2016\/679\)/);
  const enkeltvedtak = await kjor("sok_lov", { sporring: "enkeltvedtak grunngis" });
  assert.match(enkeltvedtak, /^Forvaltningsloven – fvl § 24\nLov: Lov om behandlingsmåten i forvaltningssaker \(forvaltningsloven\), LOV-1967-02-10\n/);
  // Agenten kan skrive av linjen «Lov:» eller bruke id-en derfra som lovnavn neste gang. Det skal virke.
  for (const lov of ["LOV-1967-02-10", "lov-1967-02-10", "Lov om behandlingsmåten i forvaltningssaker (forvaltningsloven), LOV-1967-02-10"]) {
    assert.match(await kjor("hent_paragraf", { lov, paragraf: "24" }), /^Forvaltningsloven – fvl § 24\n/, lov);
  }
  assert.match(await kjor("hent_paragraf", { lov: "LOV-2006-05-19-16", paragraf: "14" }), /^Offentleglova – offl § 14 /);
  for (const lov of ["Personvernforordningen (forordning (EU) 2016/679), som gjelder som lov etter personopplysningsloven § 1", "Personvernforordningen (forordning (EU) 2016/679)"]) {
    assert.match(await kjor("hent_paragraf", { lov, paragraf: "6" }), /^Personvernforordningen artikkel 6 \(Behandlingens lovlighet\)\n/, lov);
  }
  // En feil gir ikke et «Slo opp» med et annet navn enn agenten skrev.
  const feil = await utforVerktoy("hent_paragraf", { lov: "fvl", paragraf: "99" }, ctx);
  assert.equal(steg({ lov: "fvl", paragraf: "99" }, feil.innhold), "Slo opp fvl § 99");
});
