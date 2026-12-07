/**
 * Grensesnittet: Kontoer › Test på en nøkkel fra miljøet, veiviseren, varslene, tabeller i svar, en tur som ble stoppet
 * før tekst, treg lokal modell, feil fra språkvasken, entydig lovnøkkel, og «Prøv igjen» etter et delvis svar som feilet.
 * Ren logikk og kildefiler, ingen nettleser. Modellvelgeren og tilgangen har egne filer (ui-modellvelger.test.ts og
 * ui-tilgang.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { nokkelstatus } = await import("../ui/src/komponenter/nokkelstatus.ts");
const { TEKSTER } = await import("../ui/src/oppstart.ts");
const { lagretFeil, FEILKORT } = await import("../ui/src/kontoer.ts");
const { Apifeil } = await import("../ui/src/api.ts");
const { tolkVaskefeil, uvasket, VASKETEKST } = await import("../ui/src/sprakvask.ts");
const { lovId, paragrafId, treffNokkel } = await import("../ui/src/komponenter/lovtreff.ts");
const { erstattesFra, sisteBrukermelding } = await import("../ui/src/komponenter/samtale/forsok.ts");

const rot = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rot, fil), "utf8");
/** Kildekoden uten kommentarer, så testene ser på det som faktisk kjøres. */
const kode = (fil: string) => les(fil).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

/* ---------- Kontoer › Test på en nøkkel fra miljøet ---------- */

test("kunne ikke testen kjøres, står det på raden for en nøkkel fra miljøet", () => {
  const miljo = (ekstra: object = {}) => ({ nokkel: { kilde: "miljo" as const, miljovariabel: "ANTHROPIC_API_KEY" }, ...ekstra });
  assert.deepEqual(nokkelstatus(miljo({ merknad: "Kunne ikke teste nøkkelen nå" }), ""), { tekst: "Kunne ikke teste ANTHROPIC_API_KEY nå", prikk: "av" });
  // Uten merknad (ikke testet ennå): nøytralt som før.
  assert.deepEqual(nokkelstatus(miljo(), ""), { tekst: "Fra ANTHROPIC_API_KEY", prikk: "av" });
  // Godtatt eller avvist går foran merknaden.
  assert.deepEqual(nokkelstatus({ nokkel: { kilde: "miljo", miljovariabel: "ANTHROPIC_API_KEY", godtatt: true }, merknad: "Kunne ikke teste nøkkelen nå" }, ""), { tekst: "Fra ANTHROPIC_API_KEY", prikk: "ok" });
  assert.deepEqual(nokkelstatus({ nokkel: { kilde: "miljo", miljovariabel: "MISTRAL_API_KEY", godtatt: false } }, ""), { tekst: "Nøkkelen i MISTRAL_API_KEY ble avvist", prikk: "rod" });
});

test("Test-knappen er aria-disabled (ikke disabled) mens testen pågår, og statusen leses opp", () => {
  const k = kode("ui/src/komponenter/Kontoer.tsx");
  assert.match(k, /onClick=\{\(\) => void test\(\)\} aria-disabled=\{tester \|\| undefined\}/);
  assert.doesNotMatch(k, /void test\(\)\} disabled=/);
  assert.match(k, /if \(testerNa\.current\) return;/);
  assert.match(k, /className="ko-status" aria-live="polite" title=\{tilbyder\?\.feil/);
});

/* ---------- Veiviseren ---------- */

test("veiviseren: alle trinnene har samme bredde, så overskriften har samme venstrekant", () => {
  const css = les("ui/src/stiler/veiviser.css");
  assert.match(css, /\.vv-trinn \{[^}]*max-width: 608px;/);
  assert.doesNotMatch(css, /\.vv-trinn\.bred/);
  assert.match(kode("ui/src/sider/Veiviser.tsx"), /<main className="vv-trinn" key=\{trinn\}>/);
});

test("veiviseren: med en markert lokal modell sier hjelpeteksten «Trykk Bruk …»", () => {
  assert.equal(TEKSTER.fortsettBruk, "Trykk Bruk for å koble til modellen.");
  const k = kode("ui/src/sider/Veiviser.tsx");
  assert.match(k, /const last = lokalMarkert \? TEKSTER\.fortsettBruk : TEKSTER\.fortsettLast;/);
  assert.match(k, /const markert = u\.apen && !klar && modeller\.length > 0;/);
  // Både verktøytipset og linjen under «Fortsett» bruker den.
  assert.match(k, /title=\{kan \? undefined : last\}/);
  assert.match(k, /<p className="vv-last" id="vv-last" aria-live="polite">\s*\{last\}/);
});

test("veiviseren: etter «Slå på», «Bruk ~/Leiv» og Avbryt går fokus til «Neste»/«Start» (eller overskriften), ikke <body>", () => {
  const k = kode("ui/src/sider/Veiviser.tsx");
  // To «Slå på» (Borealis-trinnet og Klar) og «Bruk ~/Leiv».
  assert.equal(k.match(/if \(await (?:b|borealis)\.slaPa\(\)\) fokusVidere\(knapp\);/g)?.length, 2);
  assert.match(k, /if \(await lagre\(\{ arbeidsmappe: sti \}\)\) fokusVidere\(knapp\);/);
  // Avbryt under nedlastingen av NB Borealis forsvinner også.
  assert.match(k, /onClick=\{\(e\) => \{\s*fokusVidere\(e\.currentTarget\);\s*b\.avbryt\(\);/);
  assert.match(k, /onClick=\{\(e\) => void brukForslag\(e\.currentTarget\)\}/);
  // «Neste» (også den som lagrer i «Om deg») og «Start» har id-en fokusVidere ser etter.
  assert.equal(k.match(/id=\{NESTE_ID\}/g)?.length, 3);
  assert.match(k, /document\.getElementById\(NESTE_ID\) \?\? document\.getElementById\(FORTSETT_ID\) \?\? document\.querySelector<HTMLElement>\("\.vv-trinn h1"\)/);
  // slaPa sier om det gikk, så fokus bare flyttes når knappen faktisk forsvinner.
  assert.match(k, /const slaPa = async \(\): Promise<boolean> =>/);
});

/* ---------- Varslene ---------- */

test("varslene står øverst til høyre, under hodet, og dekker ikke skrivefeltet", () => {
  const css = les("ui/src/stiler/varsler.css");
  const liste = /\.vm-liste \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(liste, /top: 64px/);
  assert.doesNotMatch(liste, /bottom:/);
  // Mobil: under mobiltoppen (52 px) og samtalehodet (44 px).
  assert.match(css, /@media \(max-width: 860px\) \{ \.vm-liste \{ top: 104px; \} \}/);
});

/* ---------- Tabeller i svar ---------- */

test("ingen automatisk orddeling i tabellceller, uten å endre grunn.css", () => {
  const css = les("ui/src/stiler/samtale.css");
  assert.match(css, /\.markdown table,\s*\.markdown table th,\s*\.markdown table td \{ -webkit-hyphens: manual; hyphens: manual; \}/);
  // grunn.css er felles og urørt (DESIGN.md 3). Overstyringen virker fordi samtale.css lastes etter grunn.css.
  assert.match(les("ui/src/stiler/grunn.css"), /\.markdown table \{[^}]*hyphens: auto;/);
  const main = les("ui/src/main.tsx");
  assert.ok(main.indexOf('"./stiler/grunn.css"') < main.indexOf('"./stiler/samtale.css"'));
});

/* ---------- Stoppet før noe ble skrevet ---------- */

test("den lagrede feilen «stoppet» leses, og vises som linjen «Stoppet» med «Prøv igjen», ikke som kort", () => {
  assert.deepEqual(lagretFeil({ feil: { melding: "Stoppet.", kode: "stoppet", modellId: "q", tid: "x" } }), { melding: "Stoppet.", kode: "stoppet", agent: undefined, tilbyder: undefined });
  const k = kode("ui/src/sider/Samtale.tsx");
  assert.match(k, /if \(feil\.kode === "stoppet"\) return <StoppetLinje provIgjen=\{provIgjen\} \/>;\s*if \(feil\.kode\) return <Feilkort/);
  // Linjen «Stoppet» som ble lagt til lokalt etter turen, vises ikke i tillegg.
  assert.match(k, /skjulStoppet = !tur && feil\?\.kode === "stoppet";\s*linjerFor\("￿"\);/);
  assert.match(k, /if \(\(etterAvbrutt \|\| skjulStoppet\) && l\.tekst === STOPPET\) continue;/);
});

/* ---------- Treg lokal modell ---------- */

test("«lokal-treg» gir kortet med «Prøv igjen»", () => {
  assert.deepEqual(FEILKORT["lokal-treg"], { knapp: "Prøv igjen", handling: "prov-igjen" });
  assert.deepEqual(lagretFeil({ feil: { melding: "Ollama har ikke svart på 15 minutter. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.", kode: "lokal-treg", tilbyder: "ollama" } })?.kode, "lokal-treg");
});

/* ---------- Feil fra språkvasken ---------- */

const AGENTINSTRUKS =
  "NB Borealis er ikke tilgjengelig, så teksten er ikke språkvasket. Skriv selv etter klarspråksreglene, og si tydelig fra til brukeren at teksten ikke er vasket med Borealis. Brukeren kan installere Borealis under Innstillinger.";

test("språkvask: svaret { feil, kode } fra POST /api/sprakvask gir teksten til brukeren og koden", () => {
  assert.deepEqual(tolkVaskefeil(new Apifeil("Ollama kjører ikke. Start Ollama og prøv igjen.", 503, { feil: "Ollama kjører ikke. Start Ollama og prøv igjen.", kode: "ollama-nede" })), {
    tekst: "Ollama kjører ikke. Start Ollama og prøv igjen.",
    kode: "ollama-nede",
  });
  assert.deepEqual(tolkVaskefeil(new Apifeil("x", 409, { feil: "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.", kode: "ikke-installert" })), {
    tekst: "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.",
    kode: "ikke-installert",
  });
  const treg = "Ollama har ikke svart på 15 minutter. Modellen er kanskje opptatt eller lastes fortsatt. Prøv igjen.";
  assert.deepEqual(tolkVaskefeil(new Apifeil(treg, 503, { feil: treg, kode: "lokal-treg" })), { tekst: treg, kode: "lokal-treg" });
});

test("språkvask: aldri «fetch failed» eller instruksen til agenten, heller ikke fra en eldre server", () => {
  for (const e of [
    new Apifeil("fetch failed", 500, { feil: "fetch failed" }),
    new Apifeil(AGENTINSTRUKS, 500, { feil: AGENTINSTRUKS }),
    new Apifeil(AGENTINSTRUKS, 503, { feil: AGENTINSTRUKS, kode: "ollama-nede" }),
    new Error("fetch failed"),
    new TypeError("Failed to fetch"),
  ]) {
    const f = tolkVaskefeil(e);
    assert.doesNotMatch(f.tekst, /fetch|Skriv selv|klarspråksreglene|brukeren/i, f.tekst);
    assert.ok(f.tekst.length > 0);
  }
  assert.equal(tolkVaskefeil(new Apifeil(AGENTINSTRUKS, 503, { feil: AGENTINSTRUKS, kode: "ollama-nede" })).tekst, VASKETEKST["ollama-nede"]);
  assert.equal(tolkVaskefeil(new TypeError("Failed to fetch")).tekst, VASKETEKST.ingenKontakt);
  // Eldre server: 200 med vasket: false og instruksen i melding. Teksten kommer fra koden, aldri fra melding.
  assert.equal(uvasket({ vasket: true }), null);
  assert.deepEqual(uvasket({ vasket: false, kode: "ollama-nede" }), { tekst: VASKETEKST["ollama-nede"], kode: "ollama-nede" });
  assert.deepEqual(uvasket({ vasket: false, kode: "ikke-installert" }), { tekst: VASKETEKST["ikke-installert"], kode: "ikke-installert" });
  assert.deepEqual(uvasket({ vasket: false }), { tekst: VASKETEKST.uvasket, kode: "feil" });
});

test("Språkvask-siden viser «Ollama kjører ikke» med [Start Ollama], og svarvasken viser teksten dempet", () => {
  const side = kode("ui/src/sider/Sprakvask.tsx");
  assert.match(side, /if \(f\.kode === "ollama-nede"\) \{\s*settBorealis\(\(b\) => \(\{ \.\.\.b, ollama: false, installert: false \}\)\);/);
  assert.match(side, /vaskefeil\(tolkVaskefeil\(e\)\)/);
  assert.doesNotMatch(side, /resultat\.melding/);
  // Statusen hentes på nytt når siden åpnes (Ollama kan ha stoppet etter at Leiv ble lastet).
  assert.match(side, /api\s*\.hent<Status>\("\/status"\)\s*\.then\(\(s\) => settBorealis\(s\.borealis\)\)/);
  const logg = kode("ui/src/komponenter/samtale/Logg.tsx");
  assert.match(logg, /settFeil\(tolkVaskefeil\(e\)\)/);
  assert.match(logg, /<p className="logg-vask-tom" role="status">\s*\{feil\.tekst\}/);
  assert.doesNotMatch(logg, /vask\.melding/);
  assert.doesNotMatch(logg, /logg-vask-feil/);
});

/* ---------- Entydig lovnøkkel ---------- */

test("Lovsøk sender lovnokkel som lov når den finnes, og skiller Grunnloven på bokmål og nynorsk", () => {
  const lenke = "https://lovdata.no/lov/1814-05-17/§100";
  const bokmal = { lov: "Kongeriket Noregs grunnlov", korttittel: "Grunnloven (bokmål) – Grl.", paragraf: "§ 100", id: "§100", lenke, lovnokkel: "lov/1814-05-17#Grunnloven (bokmål) – Grl." };
  const nynorsk = { ...bokmal, korttittel: "Grunnlova (nynorsk) – Grl.", lovnokkel: "lov/1814-05-17#Grunnlova (nynorsk) – Grl." };
  assert.equal(lovId(bokmal), "lov/1814-05-17#Grunnloven (bokmål) – Grl.");
  assert.equal(lovId(nynorsk), "lov/1814-05-17#Grunnlova (nynorsk) – Grl.");
  assert.notEqual(treffNokkel(bokmal), treffNokkel(nynorsk));
  // Uten lovnokkel (eldre server): refid fra lenken som før.
  const { lovnokkel: _, ...uten } = bokmal;
  assert.equal(lovId(uten), "lov/1814-05-17");
  assert.equal(paragrafId(bokmal), "§100");
  const k = kode("ui/src/sider/Lovsok.tsx");
  assert.match(k, /<li key=\{treffNokkel\(t\)\}>/);
  assert.match(k, /apneFeil\?\.nokkel === treffNokkel\(t\)/);
  assert.match(k, /\/lov\/paragraf\?lov=\$\{encodeURIComponent\(lovId\(t\)\)\}/);
});

/* ---------- «Prøv igjen» etter en tur som feilet etter et delvis svar ---------- */

type M = import("../ui/src/api.ts").Melding;
const bruker = (tekst: string, tid = "2026-11-30T10:00:00.000Z"): M => ({ rolle: "bruker", blokker: [{ type: "tekst", tekst }], tid });
const svar = (tekst: string): M => ({ rolle: "assistent", blokker: [{ type: "tekst", tekst }], tid: "2026-11-30T10:00:05.000Z" });
const verktoy = (): M[] => [
  { rolle: "assistent", blokker: [{ type: "verktoykall", id: "k1", navn: "les_fil", input: {} }], tid: "2026-11-30T10:00:01.000Z" },
  { rolle: "bruker", blokker: [{ type: "verktoyresultat", id: "k1", innhold: "ok" }], tid: "2026-11-30T10:00:02.000Z" },
];

test("etter en lagret feil erstatter «Prøv igjen» siste brukermelding og det mislykkede svaret (som lokke.ts)", () => {
  const feil = { melding: "Claude Code stoppet med en feil: API Error: 529 Overloaded" };
  // Svaret ble lagret før feilen: turen starter ved brukermeldingen, ikke etter svaret.
  const meldinger = [bruker("hei", "2026-11-30T09:00:00.000Z"), svar("Hei!"), bruker("KRASJ KORT skriv noe"), ...verktoy(), svar("Delvis 1.")];
  assert.equal(sisteBrukermelding(meldinger), 2);
  assert.equal(erstattesFra({ meldinger, feil }, "KRASJ KORT skriv noe", true), 2);
  // Samme tekst skrevet på nytt gjelder også (serveren erstatter da også).
  assert.equal(erstattesFra({ meldinger, feil }, "  KRASJ KORT skriv noe ", false), 2);
  // En ny melding legges til.
  assert.equal(erstattesFra({ meldinger, feil }, "noe annet", false), -1);
  // Uten lagret feil står svaret: en ny melding legges til, også ved «Prøv igjen» (som serveren).
  assert.equal(erstattesFra({ meldinger }, "KRASJ KORT skriv noe", true), -1);
});

test("en ubesvart brukermelding sist erstattes som før, og verktøyresultater teller ikke som brukermeldinger", () => {
  const ubesvart = [bruker("hei", "2026-11-30T09:00:00.000Z"), svar("Hei!"), bruker("skriv noe")];
  assert.equal(erstattesFra({ meldinger: ubesvart }, "skriv noe", true), 2);
  assert.equal(erstattesFra({ meldinger: ubesvart, feil: { melding: "x" } }, "skriv noe", true), 2);
  assert.equal(erstattesFra({ meldinger: ubesvart }, "noe annet", false), -1);
  assert.equal(erstattesFra({ meldinger: [] }, "hei", true), -1);
  // Sist står et verktøyresultat (turen feilet midt i et verktøykall): uten feil legges meldingen til.
  const midt = [bruker("les filen"), ...verktoy()];
  assert.equal(sisteBrukermelding(midt), 0);
  assert.equal(erstattesFra({ meldinger: midt }, "les filen", true), -1);
  assert.equal(erstattesFra({ meldinger: midt, feil: { melding: "x" } }, "les filen", true), 0);
  // Konteksten fra vedlegg og ferdigheter er ikke en del av teksten.
  const medKontekst: M[] = [{ rolle: "bruker", blokker: [{ type: "kontekst", tekst: "<fil>" }, { type: "tekst", tekst: "oppsummer" }], tid: "t" }];
  assert.equal(erstattesFra({ meldinger: medKontekst }, "oppsummer", false), 0);
});

test("turen i samtalen starter ved meldingen som erstattes, og «Stoppet» fra forsøket som erstattes fjernes", () => {
  const k = kode("ui/src/sider/Samtale.tsx");
  assert.match(k, /const fra = erstattesFra\(okt, innhold\.tekst, !!valg\.provIgjen\);/);
  assert.match(k, /start: fra >= 0 \? fra : okt\.meldinger\.length/);
  assert.match(k, /tid: forrige \? forrige\.tid : new Date\(\)\.toISOString\(\)/);
  assert.match(k, /filter\(\(l\) => !\(l\.tekst === STOPPET && l\.tid >= forrige\.tid\)\)/);
  assert.match(k, /settTur\(startTur\(okt, innhold, nav\.oppdaterOkter, \{ provIgjen: valg\.provIgjen \}\)\);\s*settLinjer\(lokaleSystemlinjer\.get\(okt\.id\) \?\? \[\]\);/);
});
