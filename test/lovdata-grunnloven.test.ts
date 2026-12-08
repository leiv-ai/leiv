/**
 * Lovsøk med Grunnloven, målformer og artikler:
 * - «grunnloven § 100», «Grl. § 100» og «grl § 100» gir Grunnloven på bokmål først, «grunnlova § 100» den nynorske.
 * - Korttittelen uten parentes og forkortelsen uten punktum virker som lovnavn.
 * - Hvert treff har en lovnøkkel som skiller Grunnloven på bokmål og nynorsk (de har samme refid), og som åpner riktig tekst.
 * - Ulike artikler med samme nummer i samme lov vises ulikt («pl1 artikkel 10» og «pl2 artikkel 10»), og visningsformen
 *   åpner riktig artikkel. sok_lov gir agenten lovnøkkelen og id-en.
 * - «EMK protokoll 1 artikkel 1» og «EMK P1-1» er henvisninger.
 * - «leiv lov vis offentleglova § 14» og «lov vis Grunnloven § 100» virker med § som eget ord.
 * Lovene er bygd som i Lovdatas datasett «Gjeldende lover» (der står Grunnlova på nynorsk før bokmålsutgaven), og
 * resultatene er kontrollert mot det ekte datasettet (753 lover).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-grunnloven-"));
process.env.LEIV_HJEM = hjem;

const { tolkLov, hentParagraf, hentParagrafFraTekst, sokLov, finnLov } = await import("../src/lovdata.ts");
const { skrivJson } = await import("../src/stier.ts");
const { utforVerktoy } = await import("../src/agent/verktoy.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const hode = (refid: string, tittel: string, kort: string, ikraft = "2009-01-01") =>
  `<!DOCTYPE html><html><body><header><dl><dd class="dokid">NL/${refid}</dd><dd class="refid">${refid}</dd>` +
  `<dd class="title">${tittel}</dd><dd class="titleShort">${kort}</dd><dd class="dateInForce">${ikraft}</dd>` +
  `<dd class="lastChangeInForce">2024-05-14</dd></dl></header><main class="documentBody">`;
const para = (id: string, overskrift: string, tekst: string, nivaa = "h3") =>
  `<article class="legalArticle" data-name="${id}" id="${id}"><${nivaa} class="legalArticleHeader"><span class="legalArticleValue">x</span>.${overskrift ? ` <span class="legalArticleTitle">${overskrift}</span>` : ""}</${nivaa}><article class="legalP">${tekst}</article></article>`;
const lov = (refid: string, tittel: string, kort: string, ...deler: string[]) => `${hode(refid, tittel, kort, "")}${deler.join("\n")}</main></body></html>`;

// Som i datasettet: samme refid og dokid, den nynorske først, ingen overskrifter og ingen ikrafttredelse.
const GRL_NN = lov(
  "lov/1814-05-17",
  "Kongeriket Noregs grunnlov",
  "Grunnlova (nynorsk) – Grl.",
  para("§100", "", "Ytringsfridom skal det vere. Ingen kan haldast rettsleg ansvarleg for å ha motteke eller komme med opplysningar."),
  para("§112", "", "Alle har rett til eit helsesamt miljø og ein natur der produksjonsevna og mangfaldet blir haldne ved lag."),
);
const GRL_NB = lov(
  "lov/1814-05-17",
  "Kongeriket Norges Grunnlov",
  "Grunnloven (bokmål) – Grl.",
  para("§100", "", "Ytringsfrihet bør finne sted. Ingen kan holdes rettslig ansvarlig for å ha meddelt eller mottatt opplysninger."),
  para("§112", "", "Enhver har rett til et miljø som sikrer helsen, og til en natur der produksjonsevne og mangfold bevares."),
);
// Nevner Grunnloven og «100» mange ganger, slik Tvisteloven § 30-13 sto øverst i søket før.
const TVL = lov(
  "lov/2005-06-17-90",
  "Lov om mekling og rettergang i sivile tvister (tvisteloven)",
  "Tvisteloven – tvl",
  para("§30-13", "Grunnloven og menneskerettighetene", "Tvisten gjelder Grunnloven. Se Grunnloven § 100 og Grunnloven § 112. Beløpet er 100 kroner, 100 kroner og 100 kroner."),
);
const OFFL = lov(
  "lov/2006-05-19-16",
  "Lov om rett til innsyn i dokument i offentleg verksemd (offentleglova)",
  "Offentleglova – offl",
  para("§14", "Dokument utarbeidde for eiga saksførebuing (organinterne dokument)", "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing."),
);
// To forordninger i patentloven med samme artikkelnumre («pl1/a10» og «pl2/a10»), som i datasettet.
const PATL = lov(
  "lov/1967-12-15-9",
  "Lov om patenter (patentloven)",
  "Patentloven – patl",
  para("§1", "", "Innenfor ethvert teknisk område har den som har gjort en oppfinnelse rett til patent."),
  para("pl1/a10", "Utstedelse av sertifikat eller avslag på søknad om sertifikat", "1. Dersom søknaden om sertifikat og produktet den vedrører oppfyller vilkårene i denne forordning, skal myndigheten utstede sertifikatet for legemidler.", "h4"),
  para("pl2/a10", "Utstedelse av sertifikat eller avslag på søknad om sertifikat", "1. Dersom søknaden om sertifikat og det produktet den vedrører, oppfyller vilkårene i denne forordning, skal myndigheten utstede sertifikatet for plantefarmasøytiske produkter.", "h4"),
  para("pl2/a3", "Vilkår for utstedelse av sertifikat", "Sertifikat skal utstedes dersom produktet er vernet av et gyldig grunnpatent.", "h4"),
);
// EMK med tilleggsprotokoll 1, og en artikkel 35 som nevner «protokoll» og «artikkel» (sto først før).
const MRL = lov(
  "lov/1999-05-21-30",
  "Lov om styrking av menneskerettighetenes stilling i norsk rett (menneskerettsloven)",
  "Menneskerettsloven – mrl",
  para("emkn/a10", "Ytringsfrihet", "1. Enhver har rett til ytringsfrihet.", "h4"),
  para("emkn/a35", "Saker som kan prøves", "1. Domstolen kan bare behandle en sak etter at alle nasjonale rettsmidler er uttømt. Se protokoll 1 artikkel 1 og artikkel 1 i protokollen.", "h4"),
  para("emkn/p1/a1", "Vern om eiendom", "Enhver fysisk eller juridisk person har rett til å få nyte sin eiendom i fred.", "h4"),
);

skrivJson(path.join(hjem, "lovdata", "indeks.json"), {
  hentet: new Date().toISOString(),
  lover: [TVL, GRL_NN, GRL_NB, OFFL, PATL, MRL].map((h) => tolkLov(h)!),
});

type Treff = Exclude<ReturnType<typeof sokLov>, { feil: string }>;
const sok = (q: string): Treff => {
  const r = sokLov(q, 20);
  assert.ok(Array.isArray(r), JSON.stringify(r));
  return r;
};
const forste = (q: string) => {
  const t = sok(q)[0];
  assert.ok(t, `${q}: ingen treff`);
  return `${t.korttittel} ${t.paragraf}`;
};
const vis = (lovnavn: string, p: string) => {
  const r = hentParagraf(lovnavn, p);
  assert.ok(!("feil" in r), `${lovnavn} ${p}: ${"feil" in r ? r.feil : ""}`);
  return r as Exclude<typeof r, { feil: string }>;
};

test("«grunnloven § 100», «Grl. § 100» og «grl § 100» gir Grunnloven på bokmål først, «grunnlova» den nynorske", () => {
  for (const q of ["grunnloven § 100", "Grunnloven § 100", "Grl. § 100", "grl § 100", "grl. § 100", "Grunnloven (bokmål) § 100", "§ 100 grunnloven", "grunnloven 100"]) {
    const t = sok(q);
    assert.equal(`${t[0]!.korttittel} ${t[0]!.paragraf}`, "Grunnloven (bokmål) – Grl. § 100", `${q}: ${t.map((x) => `${x.korttittel} ${x.paragraf}`).join(" | ")}`);
    assert.match(t[0]!.utdrag, /^Ytringsfrihet bør finne sted/, q);
    assert.equal(t[0]!.poeng, 1000, q);
  }
  for (const q of ["grunnlova § 100", "Grunnlova (nynorsk) § 100", "grunnlova 100"]) {
    assert.equal(forste(q), "Grunnlova (nynorsk) – Grl. § 100", q);
    assert.match(sok(q)[0]!.utdrag, /^Ytringsfridom skal det vere/, q);
  }
  assert.equal(forste("grunnloven § 112"), "Grunnloven (bokmål) – Grl. § 112");
  assert.equal(forste("grunnlova § 112"), "Grunnlova (nynorsk) – Grl. § 112");
  // Den andre målformen står ikke rett under som om den var et annet treff med samme tekst.
  assert.ok(!sok("grunnloven § 100").some((x, i) => i > 0 && x.korttittel.startsWith("Grunnloven") && x.id === "§100"));
});

test("hent_paragraf og «lov vis» med grunnloven, grl og grunnlova gir riktig målform", () => {
  for (const navn of ["grunnloven", "Grunnloven", "grl", "Grl.", "grl.", "grunnlov", "Kongeriket Norges Grunnlov", "Grunnloven (bokmål) – Grl.", "lov/1814-05-17"]) {
    const r = vis(navn, "100");
    assert.equal(r.korttittel, "Grunnloven (bokmål) – Grl.", navn);
    assert.match(r.tekst, /^Ytringsfrihet bør finne sted/, navn);
  }
  for (const navn of ["grunnlova", "Grunnlova", "Kongeriket Noregs grunnlov", "Grunnlova (nynorsk) – Grl.", "grunnlova (nynorsk)"]) {
    const r = vis(navn, "§ 100");
    assert.equal(r.korttittel, "Grunnlova (nynorsk) – Grl.", navn);
    assert.match(r.tekst, /^Ytringsfridom skal det vere/, navn);
  }
  assert.equal(finnLov("grl")?.korttittel, "Grunnloven (bokmål) – Grl.");
  // En paragraf som ikke finnes, sier det, i stedet for å foreslå to lover.
  assert.match((hentParagraf("grunnloven", "999") as { feil: string }).feil, /^Fant ikke § 999 i Grunnloven \(bokmål\) – Grl\./);
  assert.doesNotMatch((hentParagraf("grunnloven", "999") as { feil: string }).feil, /Grl\.\./, "ikke dobbelt punktum etter «Grl.»");
  assert.doesNotMatch((hentParagraf("grunnloven", "artikkel 999") as { feil: string }).feil, /Grl\.\./, "heller ikke for artikler");
});

test("treffene har en lovnøkkel som skiller målformene og åpner akkurat den teksten treffet viste", () => {
  // «Ingen kan holdes …» / «Ingen kan haldast …»: begge målformene av § 100 treffer.
  const t = sok("ingen");
  const grl = t.filter((x) => x.id === "§100");
  assert.deepEqual(grl.map((x) => x.korttittel).sort(), ["Grunnlova (nynorsk) – Grl.", "Grunnloven (bokmål) – Grl."]);
  assert.notEqual(grl[0]!.lovnokkel, grl[1]!.lovnokkel);
  for (const x of grl) {
    assert.equal(x.lovnokkel, `lov/1814-05-17#${x.korttittel}`);
    const r = vis(x.lovnokkel, x.id);
    assert.equal(r.korttittel, x.korttittel);
    assert.equal(r.lovnokkel, x.lovnokkel);
    assert.ok(r.tekst.includes(x.utdrag.replace(/ …$/, "").slice(0, 25)), `${x.korttittel}: ${r.tekst.slice(0, 40)}`);
  }
  // Lover med egen refid har refid-en som nøkkel, så de gamle formene virker som før.
  const offl = sok("offentleglova § 14")[0]!;
  assert.equal(offl.lovnokkel, "lov/2006-05-19-16");
  assert.equal(vis("lov/2006-05-19-16", "§14").paragraf, "§ 14");
  assert.equal(vis("offentleglova", "§14").paragraf, "§ 14");
  // Bare refid-en (slik Lovsøk sendte den før) gir bokmål, ikke den nynorske som står først i datasettet.
  assert.equal(vis("lov/1814-05-17", "§100").korttittel, "Grunnloven (bokmål) – Grl.");
  // En lovnøkkel med en korttittel som ikke finnes lenger (ny nedlasting), faller tilbake på refid-en.
  assert.equal(vis("lov/1814-05-17#Grunnloven – Grl.", "§100").korttittel, "Grunnloven (bokmål) – Grl.");
  // Hvert treff åpnes med lovnøkkelen, både med id-en og med visningsformen.
  for (const q of ["ingen", "ytringsfrihet", "ytringsfridom", "grunnloven § 100", "grunnlova § 112", "sertifikat", "eiendom", "innsyn"]) {
    for (const x of sok(q)) {
      for (const p of [x.id, x.paragraf]) {
        const r = vis(x.lovnokkel, p);
        assert.equal(`${r.korttittel} ${r.paragraf} ${r.overskrift}`, `${x.korttittel} ${x.paragraf} ${x.overskrift}`, `${q} → ${x.lovnokkel} ${p}`);
      }
    }
  }
});

test("ulike artikler med samme nummer i samme lov vises ulikt, og visningsformen åpner riktig artikkel", () => {
  const t = sok("utstedelse av sertifikat");
  const a10 = t.filter((x) => x.korttittel.startsWith("Patentloven") && /artikkel 10$/.test(x.paragraf));
  assert.deepEqual(a10.map((x) => [x.paragraf, x.id]).sort(), [
    ["pl1 artikkel 10", "pl1/a10"],
    ["pl2 artikkel 10", "pl2/a10"],
  ]);
  // Ingen to treff ser like ut og åpner ulik tekst.
  const sett = new Map<string, string>();
  for (const x of t) {
    const vist = `${x.korttittel} ${x.paragraf}`;
    assert.ok(!sett.has(vist) || sett.get(vist) === `${x.lovnokkel} ${x.id}`, vist);
    sett.set(vist, `${x.lovnokkel} ${x.id}`);
  }
  // Et nummer som bare står i én forordning, vises uten prefiks.
  assert.equal(t.find((x) => x.id === "pl2/a3")?.paragraf, "artikkel 3");
  // Agenten når begge med visningsformen, og med id-en.
  assert.match(vis("patentloven", "pl2 artikkel 10").tekst, /plantefarmasøytiske/);
  assert.match(vis("patentloven", "pl1 artikkel 10").tekst, /legemidler/);
  assert.match(vis("patentloven", "pl2/a10").tekst, /plantefarmasøytiske/);
  // «artikkel 10» alene gir den første, som før.
  assert.equal(vis("patentloven", "artikkel 10").paragraf, "pl1 artikkel 10");
  // Kjente konvensjoner har fortsatt navnet sitt.
  assert.equal(vis("EMK", "artikkel 10").paragraf, "EMK artikkel 10");
});

test("sok_lov gir agenten lovnøkkelen og id-en, og hent_paragraf henter akkurat det treffet", async () => {
  const ctx = { arbeidsmappe: hjem, tilgang: "full", malform: "bokmål", godkjenn: async () => true } as unknown as Parameters<typeof utforVerktoy>[2];
  const sokt = await utforVerktoy("sok_lov", { sporring: "utstedelse av sertifikat" }, ctx);
  assert.equal(sokt.feil, undefined);
  assert.match(sokt.innhold, /Patentloven – patl pl1 artikkel 10 \(Utstedelse av sertifikat eller avslag på søknad om sertifikat\)/);
  assert.match(sokt.innhold, /Patentloven – patl pl2 artikkel 10 /);
  assert.match(sokt.innhold, /hent_paragraf: lov «lov\/1967-12-15-9», paragraf «pl2\/a10»/);
  const pl2 = await utforVerktoy("hent_paragraf", { lov: "lov/1967-12-15-9", paragraf: "pl2/a10" }, ctx);
  assert.match(pl2.innhold, /^Patentloven – patl pl2 artikkel 10 .*\nLov: Lov om patenter \(patentloven\), LOV-1967-12-15-9\nKilde: .*\n\n1\. Dersom søknaden .*plantefarmasøytiske/);

  const grl = await utforVerktoy("sok_lov", { sporring: "ingen" }, ctx);
  assert.match(grl.innhold, /hent_paragraf: lov «lov\/1814-05-17#Grunnloven \(bokmål\) – Grl\.», paragraf «§100»/);
  assert.match(grl.innhold, /hent_paragraf: lov «lov\/1814-05-17#Grunnlova \(nynorsk\) – Grl\.», paragraf «§100»/);
  const nn = await utforVerktoy("hent_paragraf", { lov: "lov/1814-05-17#Grunnlova (nynorsk) – Grl.", paragraf: "§100" }, ctx);
  assert.match(nn.innhold, /^Grunnlova \(nynorsk\) – Grl\. § 100\nLov: Kongeriket Noregs grunnlov, LOV-1814-05-17\n[\s\S]*Ytringsfridom skal det vere/);
  const nb = await utforVerktoy("hent_paragraf", { lov: "grunnloven", paragraf: "100" }, ctx);
  assert.match(nb.innhold, /^Grunnloven \(bokmål\) – Grl\. § 100\nLov: Kongeriket Norges Grunnlov, LOV-1814-05-17\n[\s\S]*Ytringsfrihet bør finne sted/);
  // sok_lov gir hele tittelen med dato og nummer én gang per lov, så svaret holder seg kort.
  const hele = sokt.innhold.match(/^Lov: .*$/gm) ?? [];
  assert.ok(hele.includes("Lov: Lov om patenter (patentloven), LOV-1967-12-15-9"), sokt.innhold);
  assert.equal(new Set(hele).size, hele.length, "hver lov får tittelen bare én gang");
});

test("«EMK protokoll 1 artikkel 1» og «EMK P1-1» er henvisninger og gir protokollartikkelen først", () => {
  for (const q of ["EMK protokoll 1 artikkel 1", "emk protokoll 1 art. 1", "EMK prot. 1 art. 1", "EMK P1-1", "EMK P 1-1", "P1-1", "menneskerettsloven protokoll 1 artikkel 1"]) {
    const t = sok(q);
    assert.equal(`${t[0]!.paragraf} ${t[0]!.overskrift}`, "EMK protokoll 1 artikkel 1 Vern om eiendom", `${q}: ${t.map((x) => x.paragraf).join(" | ")}`);
    assert.equal(t[0]!.id, "emkn/p1/a1", q);
    assert.equal(t[0]!.poeng, 1000, q);
  }
  // Uten protokoll er det fortsatt artikkelen i selve konvensjonen.
  assert.equal(sok("EMK artikkel 10")[0]!.paragraf, "EMK artikkel 10");
});

test("«lov vis» tar § og art. som egne ord, og Grunnloven", () => {
  const vist = (...ord: string[]) => {
    const r = hentParagrafFraTekst(ord);
    assert.ok(!("feil" in r), `${ord.join(" ")}: ${"feil" in r ? r.feil : ""}`);
    return `${r.korttittel} ${r.paragraf}`;
  };
  assert.equal(vist("offentleglova", "§", "14"), "Offentleglova – offl § 14");
  assert.equal(vist("offentleglova", "14"), "Offentleglova – offl § 14");
  assert.equal(vist("offentleglova", "§ 14"), "Offentleglova – offl § 14");
  assert.equal(vist("offl.", "§14"), "Offentleglova – offl § 14");
  assert.equal(vist("Grunnloven", "§", "100"), "Grunnloven (bokmål) – Grl. § 100");
  assert.equal(vist("grl", "100"), "Grunnloven (bokmål) – Grl. § 100");
  assert.equal(vist("grunnlova", "§", "112"), "Grunnlova (nynorsk) – Grl. § 112");
  assert.equal(vist("EMK", "artikkel", "10"), "Menneskerettsloven – mrl EMK artikkel 10");
  assert.equal(vist("EMK", "art.", "10"), "Menneskerettsloven – mrl EMK artikkel 10");
  assert.equal(vist("EMK", "P1-1"), "Menneskerettsloven – mrl EMK protokoll 1 artikkel 1");
  assert.equal(vist("menneskerettsloven", "emkn/p1/a1"), "Menneskerettsloven – mrl EMK protokoll 1 artikkel 1");
  assert.equal(vist("patentloven", "pl2/a10"), "Patentloven – patl pl2 artikkel 10");
  assert.equal(vist("lov/1814-05-17", "§100"), "Grunnloven (bokmål) – Grl. § 100");
  // Feil sier hva som mangler.
  assert.match((hentParagrafFraTekst(["offentleglova", "§", "99"]) as { feil: string }).feil, /^Fant ikke § 99 i Offentleglova – offl\./);
  assert.match((hentParagrafFraTekst(["offentleglova"]) as { feil: string }).feil, /^Skriv både loven og paragrafen/);
});

test("kommandolinjen «leiv lov vis offentleglova § 14» og «lov vis Grunnloven § 100»", () => {
  const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", path.join(REPO, "src", "cli.ts"), "lov", "vis", ...args], {
      env: { ...process.env, LEIV_HJEM: hjem, HOME: hjem, USERPROFILE: hjem, LEIV_INGEN_SKALLMILJO: "1", NO_COLOR: "1", FORCE_COLOR: "0" },
      cwd: REPO,
      encoding: "utf8",
      timeout: 30_000,
    });
  const offl = cli("offentleglova", "§", "14");
  assert.equal(offl.status, 0, offl.stderr);
  assert.match(offl.stdout, /Offentleglova – offl § 14/);
  assert.match(offl.stdout, /Eit organ kan gjere unntak frå innsyn/);
  const grl = cli("Grunnloven", "§", "100");
  assert.equal(grl.status, 0, grl.stderr);
  assert.match(grl.stdout, /Grunnloven \(bokmål\) – Grl\. § 100/);
  assert.match(grl.stdout, /Ytringsfrihet bør finne sted/);
  const feil = cli("grunnloven", "§", "999");
  assert.equal(feil.status, 1);
  assert.match(feil.stderr, /Fant ikke § 999 i Grunnloven \(bokmål\) – Grl\./);
});
