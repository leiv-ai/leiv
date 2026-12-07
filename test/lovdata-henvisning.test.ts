/**
 * Lovsøk med henvisninger og artikler:
 * - «offentleglova § 14», «offl. § 14», «fvl § 11», «GDPR art. 6» og «EMK artikkel 10» gir paragrafen som første treff.
 * - Korte ord og tall treffer bare hele ord («art» treffer ikke «luftfartøy»).
 * - Treffene har den rå id-en (`id`), og visningsformen er «EMK artikkel 10» eller «artikkel 30», aldri «v22c/a30».
 * - Den rå id-en åpner akkurat det treffet, også når samme id står to ganger i en lov (engelsk og norsk tekst).
 * HTML-en er bygd som i Lovdatas datasett «Gjeldende lover». Resultatene er kontrollert mot det ekte datasettet (753 lover).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-lovhenvisning-"));
process.env.LEIV_HJEM = hjem;

const { tolkLov, hentParagraf, sokLov } = await import("../src/lovdata.ts");
const { skrivJson } = await import("../src/stier.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const hode = (refid: string, tittel: string, kort: string) =>
  `<!DOCTYPE html><html><body><header><dl><dd class="dokid">NL/${refid}</dd><dd class="refid">${refid}</dd>` +
  `<dd class="title">${tittel}</dd><dd class="titleShort">${kort}</dd><dd class="dateInForce">2009-01-01</dd>` +
  `<dd class="lastChangeInForce">2026-07-01</dd></dl></header><main class="documentBody">`;
const para = (id: string, overskrift: string, tekst: string, nivaa = "h3") =>
  `<article class="legalArticle" data-name="${id}" id="${id}"><${nivaa} class="legalArticleHeader"><span class="legalArticleValue">x</span>. <span class="legalArticleTitle">${overskrift}</span></${nivaa}><article class="legalP">${tekst}</article></article>`;
const lov = (refid: string, tittel: string, kort: string, ...deler: string[]) => `${hode(refid, tittel, kort)}${deler.join("\n")}</main></body></html>`;

const OFFL = lov(
  "lov/2006-05-19-16",
  "Lov om rett til innsyn i dokument i offentleg verksemd (offentleglova)",
  "Offentleglova – offl",
  para("§13", "Opplysningar som er underlagde teieplikt", "Opplysningar som er underlagde teieplikt i lov, er unntekne frå innsyn."),
  para("§14", "Dokument utarbeidde for eiga saksførebuing (organinterne dokument)", "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing."),
);
// Nevner offentleglova og «14» mange ganger, slik Politiregisterloven § 66 gjorde øverst i søket før.
const POLREG = lov(
  "lov/2010-05-28-16",
  "Lov om behandling av opplysninger i politiet og påtalemyndigheten (politiregisterloven)",
  "Politiregisterloven – prl",
  para("§66", "Informasjonsplikt, innsyn og forholdet til offentleglova", "Offentleglova gjelder ikke. Innsyn etter offentleglova § 14 og offentleglova § 13 gis ikke. Se også offentleglova."),
);
const FVL = lov(
  "lov/1967-02-10",
  "Lov om behandlingsmåten i forvaltningssaker (forvaltningsloven)",
  "Forvaltningsloven – fvl",
  para("§11", "Veiledningsplikt", "Forvaltningsorganene har innenfor sitt saksområde en alminnelig veiledningsplikt."),
  para("§24", "Når enkeltvedtak skal grunngis", "Enkeltvedtak skal grunngis."),
);
// «art» står inne i «luftfartøy» og «luftfartøyregisteret», og «6» i mange tall.
const LUFTL = lov(
  "lov/1993-06-11-101",
  "Lov om luftfart (luftfartsloven)",
  "Luftfartsloven – luftl",
  para("§1-3", "Definisjon av luftfartøy", "Med luftfartøy menes i denne lov enhver innretning som kan holde seg oppe i atmosfæren. Se § 6-1 og § 16-6."),
  para("§3-1", "Luftfartøyregisteret", "Luftfartøyregisteret føres av Luftfartstilsynet. Luftfartøy av alle arter registreres etter § 6-6."),
);
const POPL = lov(
  "lov/2018-06-15-38",
  "Lov om behandling av personopplysninger (personopplysningsloven)",
  "Personopplysningsloven",
  para("§1", "Gjennomføring av personvernforordningen", "EØS-avtalen vedlegg XI nr. 5e (forordning (EU) 2016/679) gjelder som lov."),
  para("§6", "Behandling av særlige kategorier av personopplysninger i arbeidsforhold", "Paragraf seks."),
  para("gdpr/a6", "Behandlingens lovlighet", "1. Behandlingen er bare lovlig dersom og i den grad minst ett av følgende vilkår er oppfylt.", "h4"),
);
// Menneskerettsloven: EMK på engelsk først (som i datasettet), så på norsk, og en tilleggsprotokoll.
const MRL = lov(
  "lov/1999-05-21-30",
  "Lov om styrking av menneskerettighetenes stilling i norsk rett (menneskerettsloven)",
  "Menneskerettsloven – mrl",
  para("§2", "", "Følgende konvensjoner skal gjelde som norsk lov i den utstrekning de er bindende for Norge."),
  para("emke/a10", "Freedom of expression", "1. Everyone has the right to freedom of expression. This right shall include freedom to hold opinions and to receive and impart information.", "h4"),
  para("emkn/a10", "Ytringsfrihet", "1. Enhver har rett til ytringsfrihet. Denne rett skal omfatte frihet til å ha meninger og til å motta og meddele opplysninger.", "h4"),
  para("emkn/p1/a1", "Vern om eiendom", "Enhver fysisk eller juridisk person har rett til å få nyte sin eiendom i fred.", "h4"),
  para("bkn/a3", "", "Ved alle handlinger som berører barn, skal barnets beste være et grunnleggende hensyn.", "h4"),
);
const SCE = lov(
  "lov/2006-06-30-50",
  "Lov om europeiske samvirkeforetak (SCE-loven)",
  "SCE-loven",
  para("§1", "SCE-forordningen", "Rådsforordning (EF) nr. 1435/2003 (SCE-forordningen) gjelder som lov."),
  para("v22c/a30", "Kontroll av fusjonens lovlighet", "1. Lovligheten av en fusjon skal kontrolleres av en domstol.", "h4"),
  para("v22c/a34", "Fusjonens lovlighet", "Fusjonens lovlighet kan ikke prøves etter at SCE-foretaket er registrert.", "h4"),
);
// Samme id to ganger: engelsk og norsk tekst av en konvensjon (som «ctt/a1» i datasettet).
const CTT = lov(
  "lov/2010-06-25-38",
  "Lov om internasjonal sikkerhet i mobilt løsøre",
  "Lov om internasjonal sikkerhet i mobilt løsøre",
  para("ctt/a1", "Definitions", "In this Convention, except where the context otherwise requires, the following terms are employed with the meanings set out below.", "h4"),
  para("ctt/a1", "Definisjoner", "I denne konvensjon skal følgende uttrykk ha den betydning som er angitt nedenfor, med mindre noe annet følger av sammenhengen.", "h4"),
);

skrivJson(path.join(hjem, "lovdata", "indeks.json"), {
  hentet: new Date().toISOString(),
  lover: [POLREG, LUFTL, OFFL, FVL, POPL, MRL, SCE, CTT].map((h) => tolkLov(h)!),
});

type Treff = Exclude<ReturnType<typeof sokLov>, { feil: string }>;
const sok = (q: string): Treff => {
  const r = sokLov(q, 20);
  assert.ok(Array.isArray(r), JSON.stringify(r));
  return r;
};
const kort = (t: Treff) => t.map((x) => `${x.korttittel} ${x.paragraf}`);
/** Refid fra lenken, slik Lovsøk sender den (ui/src/komponenter/lovtreff.ts). */
const refid = (lenke: string) => /^https:\/\/lovdata\.no\/(lov\/[\d-]+)/.exec(lenke)![1]!;

test("en henvisning gir paragrafen som første treff: lovnavn, forkortelse, § foran eller bak, og uten §", () => {
  for (const q of ["offentleglova § 14", "Offentleglova §14", "offl. § 14", "offl § 14", "§ 14 offentleglova", "offentleglova 14", "offentleglova § 14 andre ledd"]) {
    const t = sok(q);
    assert.equal(`${t[0]!.korttittel} ${t[0]!.paragraf}`, "Offentleglova – offl § 14", `${q}: ${kort(t).join(" | ")}`);
    assert.equal(t[0]!.id, "§14");
    assert.equal(t[0]!.lenke, "https://lovdata.no/lov/2006-05-19-16/§14");
    // Samme paragraf står ikke to ganger.
    assert.equal(t.filter((x) => x.lenke === t[0]!.lenke).length, 1, q);
  }
  assert.equal(kort(sok("fvl § 11"))[0], "Forvaltningsloven – fvl § 11");
  assert.equal(kort(sok("forvaltningsloven § 24"))[0], "Forvaltningsloven – fvl § 24");
});

test("«GDPR art. 6» gir personvernforordningen artikkel 6 først, og «art» treffer ikke «luftfartøy»", () => {
  for (const q of ["GDPR art. 6", "gdpr artikkel 6", "personvernforordningen art. 6"]) {
    const t = sok(q);
    assert.equal(`${t[0]!.korttittel} ${t[0]!.paragraf}`, "Personvernforordningen artikkel 6", q);
    assert.equal(t[0]!.id, "gdpr/a6");
    assert.ok(!t.some((x) => x.korttittel.startsWith("Luftfartsloven")), `${q}: ${kort(t).join(" | ")}`);
  }
  // Uten henvisning: «art» alene treffer heller ikke inne i ord.
  assert.deepEqual(sok("art"), []);
  // Lange ord treffer fortsatt bøyde former.
  assert.ok(kort(sok("luftfartøy")).includes("Luftfartsloven – luftl § 1-3"));
});

test("konvensjoner: «EMK artikkel 10» gir den norske teksten først, og visningen er aldri en rå id", () => {
  for (const q of ["EMK artikkel 10", "EMK art. 10", "menneskerettsloven artikkel 10"]) {
    const t = sok(q);
    assert.equal(t[0]!.paragraf, "EMK artikkel 10", q);
    assert.equal(t[0]!.id, "emkn/a10");
    assert.equal(t[0]!.overskrift, "Ytringsfrihet");
  }
  assert.equal(sok("barnekonvensjonen artikkel 3")[0]!.paragraf, "barnekonvensjonen artikkel 3");
  // Fritekst: begge språk kan treffe, og den engelske er merket.
  const ytring = sok("ytringsfrihet");
  assert.equal(ytring[0]!.paragraf, "EMK artikkel 10");
  const engelsk = sok("freedom of expression");
  assert.equal(engelsk[0]!.paragraf, "EMK artikkel 10 (engelsk)");
  assert.equal(engelsk[0]!.id, "emke/a10");
  // SCE-forordningen i SCE-loven (før: «SCE-loven v22c/a30»).
  const sce = sok("fusjonens lovlighet");
  assert.deepEqual(sce.slice(0, 2).map((x) => [x.korttittel, x.paragraf, x.id]), [
    ["SCE-loven", "SCE-forordningen artikkel 34", "v22c/a34"],
    ["SCE-loven", "SCE-forordningen artikkel 30", "v22c/a30"],
  ]);
  for (const q of ["ytringsfrihet", "fusjonens lovlighet", "behandlingens lovlighet", "definisjoner", "definitions", "eiendom"]) {
    for (const x of sok(q)) assert.doesNotMatch(x.paragraf, /\//, `${q}: ${x.paragraf}`);
  }
});

test("hentParagraf: rå id først, og «artikkel N» foretrekker norsk tekst og selve konvensjonen", () => {
  const vis = (lov: string, p: string) => {
    const r = hentParagraf(lov, p);
    assert.ok(!("feil" in r), `${lov} ${p}: ${"feil" in r ? r.feil : ""}`);
    return r as Exclude<typeof r, { feil: string }>;
  };
  assert.equal(vis("lov/2006-06-30-50", "v22c/a30").paragraf, "SCE-forordningen artikkel 30");
  assert.equal(vis("SCE-loven", "artikkel 30").overskrift, "Kontroll av fusjonens lovlighet");
  assert.equal(vis("SCE-forordningen", "artikkel 34").overskrift, "Fusjonens lovlighet");
  assert.equal(vis("menneskerettsloven", "artikkel 10").overskrift, "Ytringsfrihet", "norsk tekst, ikke emke/a10");
  assert.equal(vis("lov/1999-05-21-30", "emke/a10").overskrift, "Freedom of expression", "rå id åpner den engelske");
  assert.equal(vis("Menneskerettsloven – mrl", "emkn/a10").paragraf, "EMK artikkel 10", "korttittelen slik søket viser den");
  assert.equal(vis("EMK", "protokoll 1 artikkel 1").paragraf, "EMK protokoll 1 artikkel 1");
  assert.equal(vis("EMK", "artikkel 10").lenke, "https://lovdata.no/lov/1999-05-21-30/emkn/a10");
  assert.equal(vis("lov/2006-05-19-16", "§14").paragraf, "§ 14");
  assert.equal(vis("offentleglova", "§ 14").paragraf, "§ 14", "visningsformen virker som før");
  assert.match((hentParagraf("EMK", "artikkel 99") as { feil: string }).feil, /^Fant ikke artikkel 99 i EMK \(Menneskerettsloven – mrl\)\./);
});

test("visningsformen åpner også riktig tekst: «EMK artikkel 10 (engelsk)», «SCE-forordningen artikkel 30»", () => {
  const vis = (lov: string, p: string) => {
    const r = hentParagraf(lov, p);
    assert.ok(!("feil" in r), `${lov} ${p}: ${"feil" in r ? r.feil : ""}`);
    return (r as { overskrift: string }).overskrift;
  };
  assert.equal(vis("lov/1999-05-21-30", "EMK artikkel 10"), "Ytringsfrihet");
  assert.equal(vis("lov/1999-05-21-30", "EMK artikkel 10 (engelsk)"), "Freedom of expression");
  assert.equal(vis("lov/1999-05-21-30", "EMK protokoll 1 artikkel 1"), "Vern om eiendom");
  assert.equal(vis("lov/2006-06-30-50", "SCE-forordningen artikkel 30"), "Kontroll av fusjonens lovlighet");
  assert.equal(vis("lov/2010-06-25-38", "artikkel 1"), "Definisjoner");
  assert.equal(vis("lov/2010-06-25-38", "artikkel 1 (engelsk)"), "Definitions");
});

test("hvert treff åpnes med sin egen id, også når samme id står to ganger i loven", () => {
  const t = sok("definisjoner definitions konvensjon convention");
  const ctt = t.filter((x) => x.lenke.includes("/ctt/a1"));
  assert.deepEqual(ctt.map((x) => x.id).sort(), ["ctt/a1", "ctt/a1~2"]);
  assert.deepEqual(ctt.map((x) => x.paragraf).sort(), ["artikkel 1", "artikkel 1 (engelsk)"]);
  for (const q of ["offentleglova § 14", "ytringsfrihet", "freedom of expression", "fusjonens lovlighet", "behandlingens lovlighet", "luftfartøy", "definisjoner definitions konvensjon convention"]) {
    for (const x of sok(q)) {
      const r = hentParagraf(refid(x.lenke), x.id);
      assert.ok(!("feil" in r), `${q} → ${x.id}: ${"feil" in r ? r.feil : ""}`);
      assert.equal((r as { overskrift: string }).overskrift, x.overskrift, `${q} → ${x.id}`);
      assert.equal((r as { paragraf: string }).paragraf, x.paragraf, `${q} → ${x.id}`);
      // Visningsformen gir samme tekst (p kan være begge).
      const vist = hentParagraf(refid(x.lenke), x.paragraf);
      assert.equal((vist as { overskrift: string }).overskrift, x.overskrift, `${q} → «${x.paragraf}»`);
    }
  }
});

test("fritekst virker som før når søket ikke er en henvisning", () => {
  assert.equal(kort(sok("behandlingens lovlighet"))[0], "Personvernforordningen artikkel 6");
  assert.deepEqual(sok("og i på"), []);
  // En henvisning som ikke finnes, gir ingen falsk første plass.
  const t = sok("offentleglova § 999");
  assert.ok(!t.some((x) => x.poeng >= 1000));
});
