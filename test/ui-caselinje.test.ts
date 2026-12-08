/**
 * Caser i samtalen: logikken i caselinje-logikk.ts (casen i adressen, etiketten,
 * linjene under feltet, et forslag i feltet, «Neste steg» og hakene), lesRute og ruteTilHash i App.tsx, og markupen til
 * case-linjen og linjene på forsiden (uten DOM, med renderToStaticMarkup).
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Casesvar, Kurscase, Melding } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const l = await import("../ui/src/komponenter/samtale/caselinje-logikk.ts");
const kc = await import("../ui/src/kurscase.ts");
const { Caselinje, Casehint } = await import("../ui/src/komponenter/samtale/Caselinje.tsx");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");

/* ---------- Casen i adressen ---------- */

test("lesKurscase: id-en må passe CASE_ID og være høyst 64 tegn, og del er et heltall 1–4", () => {
  assert.deepEqual(l.lesKurscase("case=07-adm-svar-som-venter"), { id: "07-adm-svar-som-venter" });
  assert.deepEqual(l.lesKurscase("case=12-adm-en-uke-i-fjordvik&del=2"), { id: "12-adm-en-uke-i-fjordvik", del: 2 });
  assert.deepEqual(l.lesKurscase(new URLSearchParams("del=4&case=12-fu-skjermtid")), { id: "12-fu-skjermtid", del: 4 });
  // En del som ikke passer, faller bort. Serveren sier «Fant ikke delen av casen.» når casen har deler.
  for (const del of ["0", "5", "2.5", "-1", "to", "", "02"]) assert.deepEqual(l.lesKurscase(`case=12-adm-uke&del=${del}`), { id: "12-adm-uke" }, del);
  // En id som ikke passer, gir ingen case.
  for (const id of ["", "7-adm", "07", "07-", "07-Adm", "07-adm--x", "07-adm-æ", "../07-adm", "07-adm/x", `07-${"a".repeat(62)}`]) {
    assert.equal(l.lesKurscase(`case=${encodeURIComponent(id)}`), undefined, id);
  }
  assert.deepEqual(l.lesKurscase(`case=07-${"a".repeat(61)}`), { id: `07-${"a".repeat(61)}` }, "64 tegn er greit");
  assert.equal(l.lesKurscase("prosjekt=p1"), undefined);
});

test("lesRute med case og del, og ruteTilHash skriver samme form som caseAdresse", async () => {
  (globalThis as Record<string, unknown>).location ??= { hash: "#/" };
  const { lesRute, ruteTilHash } = await import("../ui/src/App.tsx");
  assert.deepEqual(lesRute("#/?case=07-adm-svar-som-venter"), { side: "samtale", id: undefined, prosjektId: undefined, kurscase: { id: "07-adm-svar-som-venter" } });
  assert.deepEqual(lesRute("#/?case=12-adm-en-uke-i-fjordvik&del=2"), {
    side: "samtale", id: undefined, prosjektId: undefined, kurscase: { id: "12-adm-en-uke-i-fjordvik", del: 2 },
  });
  // Uten case, med en case som ikke passer, og i en åpen samtale: ingen kurscase.
  assert.deepEqual(lesRute("#/"), { side: "samtale", id: undefined, prosjektId: undefined });
  assert.deepEqual(lesRute("#/?case=finnes-ikke"), { side: "samtale", id: undefined, prosjektId: undefined });
  assert.deepEqual(lesRute("#/samtale/abc?case=07-adm-svar"), { side: "samtale", id: "abc", prosjektId: undefined });
  assert.deepEqual(lesRute("#/?prosjekt=p1"), { side: "samtale", id: undefined, prosjektId: "p1" });
  // Andre sider er som før.
  assert.deepEqual(lesRute("#/kurs/07-adm-brev-epost-og-referat?til=case-07-adm-svar"), { side: "kurs", id: "07-adm-brev-epost-og-referat" });

  assert.equal(ruteTilHash({ side: "samtale", kurscase: { id: "07-adm-svar-som-venter" } }), "#/?case=07-adm-svar-som-venter");
  assert.equal(ruteTilHash({ side: "samtale", kurscase: { id: "12-adm-uke", del: 3 } }), kc.caseAdresse("12-adm-uke", 3));
  assert.equal(ruteTilHash({ side: "samtale", kurscase: { id: "12-adm-uke", del: 3 } }), "#/?case=12-adm-uke&del=3");
  assert.equal(ruteTilHash({ side: "samtale", id: "abc", kurscase: { id: "07-adm-svar" } }), "#/samtale/abc", "en åpen samtale har sin egen adresse");
  assert.equal(ruteTilHash({ side: "samtale" }), "#/");
  // Rundtur: adressen fra «Start case» gir samme case tilbake.
  for (const [id, del] of [["03-finn-feilene", undefined], ["12-fu-skjermtid", 4]] as const) {
    const r = lesRute(kc.caseAdresse(id, del));
    assert.ok(r.side === "samtale");
    assert.deepEqual(r.kurscase, del ? { id, del } : { id });
  }
});

test("App.tsx: forsiden lages på nytt for en annen case, og casen sendes til Samtale", () => {
  const app = les("ui/src/App.tsx");
  assert.match(app, /\{ side: "samtale"; id\?: string; prosjektId\?: string; kurscase\?: \{ id: string; del\?: number \} \}/);
  assert.match(app, /key=\{rute\.id \?\? `ny-\$\{rute\.prosjektId \?\? ""\}-\$\{rute\.kurscase \? `\$\{rute\.kurscase\.id\}-\$\{rute\.kurscase\.del \?\? 0\}` : ""\}`\}/);
  assert.match(app, /kurscase=\{rute\.kurscase\}/);
});

/* ---------- Etiketten og modulnummeret ---------- */

test("etiketten er «Case · {tittel}», og «Case · {tittel} · Del {n}» for en del", () => {
  assert.equal(l.caseEtikett({ casetittel: "Kulturskolen i tall" }), "Case · Kulturskolen i tall");
  assert.equal(l.caseEtikett({ casetittel: "En uke i Fjordvik", del: 2 }), "Case · En uke i Fjordvik · Del 2");
  assert.equal(l.modulNummer("07-adm-brev-epost-og-referat"), 7);
  assert.equal(l.modulNummer("12-fu-hele-forskningslopet"), 12);
  assert.equal(l.modulNummer("kom-i-gang"), undefined);
  assert.equal(kc.tekst("tilbakeTilModul", { n: l.modulNummer("09-adm-saksframlegg-og-tall")! }), "Tilbake til modul 9");
});

/* ---------- Linjene under feltet (5.5) ---------- */

const tekstAv = (h: { deler: (string | { tekst: string; lenke?: string })[] }) => h.deler.map((d) => (typeof d === "string" ? d : d.tekst)).join("");
const sky = { type: "claude-code" as const, lokal: false };
const lokal = { type: "ollama" as const, lokal: true };
const codex = { type: "codex" as const, lokal: false };

test("hintlinjer: casemappen mangler, med «modulen» som lenke til modulen", () => {
  const adr = kc.modulAdresse("07-adm-brev-epost-og-referat", "07-adm-svar", undefined);
  for (const status of ["mangler", "ingen-laermappe"] as const) {
    const [h, ...rest] = l.hintlinjer({ krav: {} }, sky, status, true, { modulAdresse: adr });
    assert.equal(rest.length, 0);
    assert.equal(h!.nokkel, "hintMangler");
    assert.equal(tekstAv(h!), "Fant ikke casemappen. Start casen på nytt fra modulen.");
    assert.deepEqual(h!.deler, ["Fant ikke casemappen. Start casen på nytt fra ", { tekst: "modulen", lenke: adr }, "."]);
  }
  // Uten adresse er «modulen» bare tekst.
  assert.deepEqual(l.hintlinjer({ krav: {} }, sky, "mangler", true)[0]!.deler[1], { tekst: "modulen" });
  for (const status of ["klar", "endret", "ny-versjon", undefined] as const) assert.deepEqual(l.hintlinjer({ krav: {} }, sky, status, true), [], String(status));
});

test("hintlinjer: Lovdata når lovene ikke er lastet ned, med lenke til Lovsøk", () => {
  const [h] = l.hintlinjer({ krav: { lovdata: true } }, sky, "klar", false);
  assert.equal(h!.nokkel, "hintLovdata");
  assert.equal(tekstAv(h!), "Casen slår opp i Lovdata. Last ned lovene i Lovsøk først.");
  assert.deepEqual(h!.deler[1], { tekst: "Lovsøk", lenke: "#/lov" });
  assert.deepEqual(l.hintlinjer({ krav: { lovdata: true } }, sky, "klar", true), [], "lovene er lastet ned");
  assert.deepEqual(l.hintlinjer({ krav: {} }, sky, "klar", false), [], "casen slår ikke opp i Lovdata");
});

test("hintlinjer: Codex bare når casen skriver og tilgangen er «Spør først»", () => {
  assert.deepEqual(l.hintlinjer({ krav: { skrive: true } }, codex, "klar", true).map((h) => tekstAv(h)), ["Codex kan bare lese i «Spør først». Velg en annen modell for denne casen."]);
  assert.deepEqual(l.hintlinjer({ krav: { skrive: true } }, codex, "klar", true, { tilgang: "spor-forst" }).map((h) => h.nokkel), ["hintCodex"]);
  assert.deepEqual(l.hintlinjer({ krav: { skrive: true } }, codex, "klar", true, { tilgang: "full" }), []);
  assert.deepEqual(l.hintlinjer({ krav: {} }, codex, "klar", true), [], "casen skriver ikke");
  assert.deepEqual(l.hintlinjer({ krav: { skrive: true } }, sky, "klar", true), [], "Claude Code kan skrive i «Spør først»");
});

test("hintlinjer: lokal modell anbefalt og en skymodell valgt", () => {
  assert.deepEqual(l.hintlinjer({ krav: {}, anbefaltModell: "lokal" }, sky, "klar", true).map((h) => tekstAv(h)), ["I en ekte sak som denne bruker du en lokal modell. Her er alt oppdiktet."]);
  assert.deepEqual(l.hintlinjer({ krav: {}, anbefaltModell: "lokal" }, lokal, "klar", true), []);
  assert.deepEqual(l.hintlinjer({ krav: {}, anbefaltModell: "lokal" }, undefined, "klar", true), [], "ingen modell valgt");
  assert.deepEqual(l.hintlinjer({ krav: {} }, sky, "klar", true), []);
});

test("hintlinjer: rekkefølgen er mangler, Lovdata, Codex, lokal, og høyst to linjer", () => {
  const alle = { krav: { lovdata: true, skrive: true } as const, anbefaltModell: "lokal" as const };
  assert.deepEqual(l.hintlinjer(alle, codex, "mangler", false).map((h) => h.nokkel), ["hintMangler", "hintLovdata"]);
  assert.deepEqual(l.hintlinjer(alle, codex, "klar", false).map((h) => h.nokkel), ["hintLovdata", "hintCodex"]);
  assert.deepEqual(l.hintlinjer(alle, codex, "klar", true).map((h) => h.nokkel), ["hintCodex", "hintLokal"]);
  assert.deepEqual(l.hintlinjer(alle, sky, "klar", true).map((h) => h.nokkel), ["hintLokal"]);
  // Uten visning (casen er ikke hentet ennå): bare statusen teller.
  assert.deepEqual(l.hintlinjer(undefined, codex, "mangler", false).map((h) => h.nokkel), ["hintMangler"]);
  assert.deepEqual(l.hintlinjer(undefined, codex, undefined, false), []);
});

/* ---------- Et forslag i feltet (5.6) ---------- */

test("leggIFelt: tomt felt eller samme oppdrag gir «sett», annen tekst gir spørsmålet", () => {
  const oppdrag = "Les filene i kilde. Lag resultat/notat.md.";
  assert.equal(l.leggIFelt("", oppdrag), "sett");
  assert.equal(l.leggIFelt("   \n ", oppdrag), "sett");
  assert.equal(l.leggIFelt(oppdrag, oppdrag), "sett");
  assert.equal(l.leggIFelt(`  ${oppdrag}\n`, oppdrag), "sett", "mellomrom rundt teller ikke");
  assert.equal(l.leggIFelt("Les filene i kilde.\nLag resultat/notat.md.", oppdrag), "sett", "linjeskift i stedet for mellomrom");
  assert.equal(l.leggIFelt("Les filene", oppdrag), "bekreft");
  assert.equal(l.leggIFelt("Et annet oppdrag fra case-feltet.", oppdrag), "bekreft");
  assert.equal(l.leggIFelt(`${oppdrag} Og mer.`, oppdrag), "bekreft");
});

/* ---------- «Neste steg» (5.6) ---------- */

const m = (rolle: Melding["rolle"], blokker: Melding["blokker"], ekstra: Partial<Melding> = {}): Melding => ({ rolle, blokker, tid: "2026-12-01T10:00:00.000Z", ...ekstra });

test("harFerdigSvar: et svar fra Leiv med tekst, ikke stoppet, og ingen tur går", () => {
  const sporsmal = m("bruker", [{ type: "tekst", tekst: "Les filene." }]);
  const svar = m("assistent", [{ type: "tekst", tekst: "Ferdig. Se resultat/notat.md." }]);
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, svar] }, false), true);
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, svar] }, true), false, "en tur går");
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal] }, false), false, "bare brukerens melding");
  assert.equal(l.harFerdigSvar({ meldinger: [] }, false), false);
  assert.equal(l.harFerdigSvar(null, false), false);
  assert.equal(l.harFerdigSvar(undefined, false), false);
  // Bare verktøykall eller tom tekst er ikke et svar.
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, m("assistent", [{ type: "verktoykall", id: "1", navn: "les_fil", input: {} }]), m("bruker", [{ type: "verktoyresultat", id: "1", innhold: "x" }])] }, false), false);
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, m("assistent", [{ type: "tekst", tekst: "  \n" }])] }, false), false);
  // Stoppet underveis: ikke ferdig. Et senere svar teller.
  const stoppet = m("assistent", [{ type: "tekst", tekst: "Jeg begynner med" }], { avbrutt: true });
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, stoppet] }, false), false);
  assert.equal(l.harFerdigSvar({ meldinger: [sporsmal, stoppet, sporsmal, svar] }, false), true);
  // Svar etter verktøybruk.
  assert.equal(
    l.harFerdigSvar({ meldinger: [sporsmal, m("assistent", [{ type: "verktoykall", id: "1", navn: "les_fil", input: {} }]), m("bruker", [{ type: "verktoyresultat", id: "1", innhold: "x" }]), svar] }, false),
    true,
  );
});

/* ---------- Hakene og prikken ---------- */

function lager(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}

test("lesHaker og lagreHaker: en liste med indekser per samtale i leiv-case-haker:<oktId>", () => {
  const s = lager();
  assert.deepEqual(l.lesHaker("a1", s), []);
  l.lagreHaker("a1", [2, 0, 2], s);
  assert.equal(s.data.get("leiv-case-haker:a1"), "[0,2]");
  assert.deepEqual(l.lesHaker("a1", s), [0, 2]);
  assert.deepEqual(l.lesHaker("b2", s), [], "en annen samtale");
  l.lagreHaker("a1", [], s);
  assert.equal(s.data.has("leiv-case-haker:a1"), false, "tom liste fjerner nøkkelen");
  // Rare verdier holdes ute.
  const rar = lager({ "leiv-case-haker:x": JSON.stringify([1, "2", -1, 1.5, 3, 3, 99, null]), "leiv-case-haker:y": "{ikke json", "leiv-case-haker:z": '{"0":true}' });
  assert.deepEqual(l.lesHaker("x", rar), [1, 3]);
  assert.deepEqual(l.lesHaker("y", rar), []);
  assert.deepEqual(l.lesHaker("z", rar), []);
  // Uten samtale lagres ingenting.
  l.lagreHaker("", [1], s);
  assert.equal(s.data.size, 0);
});

test("hakene og prikken tåler et lager som kaster, eller ingen lager", () => {
  const kaster = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => { throw new Error("x"); } };
  assert.deepEqual(l.lesHaker("a", kaster), []);
  assert.doesNotThrow(() => l.lagreHaker("a", [1], kaster));
  assert.doesNotThrow(() => l.lagreHaker("a", [], kaster));
  assert.equal(l.lesSett("a", kaster), false);
  assert.doesNotThrow(() => l.merkSett("a", kaster));
  assert.deepEqual(l.lesHaker("a", undefined), []);
  assert.equal(l.lesSett("a", undefined), false);
  // Uten localStorage i Node: standardlageret er tomt, og ingenting kaster.
  assert.deepEqual(l.lesHaker("a"), []);
  assert.doesNotThrow(() => l.lagreHaker("a", [1]));
});

test("lesSett og merkSett: prikken på «Neste steg» til panelet er åpnet, i leiv-case-sett:<oktId>", () => {
  const s = lager();
  assert.equal(l.lesSett("a1", s), false);
  l.merkSett("a1", s);
  assert.equal(s.data.get("leiv-case-sett:a1"), "1");
  assert.equal(l.lesSett("a1", s), true);
  assert.equal(l.lesSett("b2", s), false);
});

/* ---------- Markupen ---------- */

const forslag = [
  { knapp: "Vis utregningene", oppdrag: "Vis utregningene.", hvorfor: "To tall du kan regne etter.", gjor: "Slå av «Endre filer» først." },
  { knapp: "Ukeoversikt", type: "kopier" as const, oppdrag: "Lag en ukeoversikt.", hvorfor: "Planlagt.", lenke: "planlagt" as const },
  { knapp: "Les høyt", type: "steg" as const, gjor: "Les teksten høyt.", hvorfor: "Du hører feilene." },
];
const casen: Kurscase = {
  format: 1, versjon: 1, modul: "09-adm-saksframlegg-og-tall", mappe: "Case 09 Kulturskolen i tall", tittel: "Kulturskolen i tall",
  kort: "Et saksframlegg.", tid: 15, data: "oppdiktet", filer: [{ navn: "budsjett.csv" }, { navn: "notat/venteliste.md" }],
  krav: { skrive: true }, oppdrag: "Les filene i kilde.", godtResultat: ["Forslaget står først.", "Summen stemmer ikke."], fasit: ["Feil i rad 4."],
  iterasjoner: forslag, refleksjon: ["Hvilket tall ville du sjekket?"],
};
const svar: Casesvar = { kurscase: casen, modul: { id: casen.modul, tittel: "Saksframlegg og tall", korttittel: "Saksframlegg" }, mappe: "/h/Leiv/Lær/Case 09 Kulturskolen i tall", status: "klar", filer: [], fremdrift: null };

function linje(klar: boolean) {
  const visning = kc.casevisning(casen)!;
  return renderToStaticMarkup(
    React.createElement(Caselinje, {
      kurscase: { id: "09-adm-kulturskolen-i-tall" }, svar, visning, modulNr: 9, oktId: "o1", klar, arbeider: false,
      feltTekst: "", settTekst: () => {}, tekstfelt: { current: null },
    }),
  );
}

test("case-linjen før første svar: en region med etiketten, uten «Neste steg» og uten panel", () => {
  const html = linje(false);
  assert.match(html, /^<div class="cl" role="region" aria-label="Case: Kulturskolen i tall">/);
  assert.match(html, /<span class="cl-navn" title="Case · Kulturskolen i tall">/);
  assert.match(html, /<div class="skjult-tekst" aria-live="polite"><\/div>/, "én tom aria-live-region");
  assert.equal(html.match(/aria-live/g)?.length, 1);
  assert.doesNotMatch(html, /Neste steg/);
  assert.match(html, /class="cl-panel" hidden=""/);
  assert.doesNotMatch(html, /Et godt resultat/, "panelet er tomt til det åpnes");
});

test("case-linjen etter første svar: «Neste steg» med prikk, aria-expanded og aria-controls, og panelet lukket", () => {
  const html = linje(true);
  const knapp = /<button[^>]*class="knapp tekst liten cl-neste"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(knapp, /aria-label="Neste steg"/);
  assert.match(knapp, /aria-expanded="false"/);
  const kontrollerer = /aria-controls="([^"]+)"/.exec(knapp)?.[1];
  assert.ok(kontrollerer && html.includes(`id="${kontrollerer}"`), "aria-controls peker på panelet");
  assert.match(html, /<i class="cl-prikk" aria-hidden="true"><\/i>/);
  assert.match(html, /<span class="cl-neste-tekst">Neste steg<\/span>/);
  assert.doesNotMatch(html, /role="dialog"/);
});

test("linjene på forsiden: lenkene står i teksten, og serverens feil står først", () => {
  const linjer = l.hintlinjer({ krav: { lovdata: true } }, sky, "mangler", false, { modulAdresse: "#/kurs/09-adm?til=case-09-adm" });
  const html = renderToStaticMarkup(React.createElement(Casehint, { linjer, feil: "Fant ikke casen." }));
  assert.equal(
    html,
    '<p class="cl-hint">Fant ikke casen.</p>' +
      '<p class="cl-hint"><span>Fant ikke casemappen. Start casen på nytt fra </span><a href="#/kurs/09-adm?til=case-09-adm">modulen</a><span>.</span></p>' +
      '<p class="cl-hint"><span>Casen slår opp i Lovdata. Last ned lovene i </span><a href="#/lov">Lovsøk</a><span> først.</span></p>',
  );
});

/* ---------- Kilden: tekstene, kommentarene og inngrepene ---------- */

test("Caselinje.tsx og caselinje-logikk.ts har ingen tekst om casene utenom tekstfilen", () => {
  for (const f of ["ui/src/komponenter/samtale/Caselinje.tsx", "ui/src/komponenter/samtale/caselinje-logikk.ts", "ui/src/komponenter/samtale/useKurscase.ts"]) {
    const kilde = les(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    if (f.endsWith(".tsx")) {
      // Synlig tekst mellom JSX-tagger, og aria-label/title som ren streng.
      const synlig = [...kilde.matchAll(/(?<![=>-])>\s*([^<>{}=;()]*[A-Za-zÆØÅæøå]{2,}[^<>{}=;()]*?)\s*</g)].map((x) => x[1]!.trim()).filter(Boolean);
      assert.deepEqual(synlig, [], `${f}: tekst rett i koden`);
      assert.doesNotMatch(kilde, /(?:aria-label|title)="[^"]*[a-zæøå]{3}/i, `${f}: aria-label eller title som ren streng`);
    }
    // Strenger i koden som brukeren kunne sett: ingen «spor» (unntatt tilgangen "spor-forst"), «snutt» eller «iterasjon».
    const strenger = [...kilde.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((x) => x[1] ?? x[2] ?? "");
    for (const t of strenger) assert.doesNotMatch(t, /\bspor(et|ene)?\b(?!-forst)|snutt|iterasjon/i, `${f}: «${t}»`);
  }
});

test("Samtale.tsx: de seks inngrepene er merket, og ingenting sendes av seg selv", () => {
  const s = les("ui/src/sider/Samtale.tsx");
  assert.ok((s.match(/Case \(kurscase\)/g)?.length ?? 0) >= 6, "merket med // Case (kurscase)");
  assert.match(s, /kurscase\?: \{ id: string; del\?: number \};/);
  assert.match(s, /const kc = okt\?\.kurscase \?\? kurscase;\s*const sak = useKurscase\(kc\);/);
  // Effekten for en ny samtale fyller feltet, men kaller aldri send.
  const effekt = s.slice(s.indexOf("const caseFylt = useRef(false);"), s.indexOf("[okt, id, kc, sak.svar, sak.visning, mappeEndret]"));
  assert.ok(effekt.length > 0);
  assert.match(effekt, /settTilgangLokalt\("spor-forst"\)/);
  assert.match(effekt, /settKunngjoring\(casetekst\("kunngjorFelt"\)\)/);
  assert.match(effekt, /svar\.status === "mangler" \|\| svar\.status === "ingen-laermappe"/);
  assert.doesNotMatch(effekt, /send|sendRef/);
  // Send: casen går med, og tittelen fra serveren brukes.
  assert.match(s, /\.\.\.\(kc \? \{ kurscase: kc, arbeidsmappe: caseFylt\.current \|\| mappeEndret \? arbeidsmappe : undefined \} : \{\}\)/);
  assert.match(s, /startTur\(\{ \.\.\.ny, tittel: ny\.tittel !== "Ny samtale" \? ny\.tittel : forelopigTittel\(innhold\.tekst\) \}, innhold, nav\.oppdaterOkter\);/);
  // Forsiden: snarveiene skjules med en case, og case-linjen står rett før skrivefeltet i samtalen.
  assert.match(s, /\) : kc \? null : \(\s*<div className="snarveier"/);
  assert.match(s, /\{kc && sak\.svar && sak\.visning && \(\s*<Caselinje[\s\S]*?\/>\s*\)\}\s*<div className="samtale-bunn-indre">\{komponist\}<\/div>/);
  // Caselinje sender ikke selv: den legger bare tekst i feltet.
  const linjen = les("ui/src/komponenter/samtale/Caselinje.tsx");
  assert.doesNotMatch(linjen, /\/okter|strom\(|\.send\(`\/okter/);
});

test("caselinje.css bruker bare tokenene: ingen nye farger", () => {
  const css = les("ui/src/stiler/caselinje.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const farger = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g)].map((x) => x[0]);
  // Bakgrunnen bak arket er den samme som bak Kontekst-arket (kontekst.css).
  assert.deepEqual([...new Set(farger)], ["rgba(6, 19, 40, 0.4)"]);
  assert.match(les("ui/src/stiler/kontekst.css"), /rgba\(6, 19, 40, 0\.4\)/);
  for (const klasse of css.matchAll(/\.([a-z][a-z0-9-]*)/g)) {
    const navn = klasse[1]!;
    assert.ok(/^cl(-|$)/.test(navn) || ["forside-prosjekt", "knapp", "lenke", "liten", "brikke", "filtype", "ikon", "apen", "opp", "aktiv", "ark"].includes(navn), `klassen .${navn}`);
  }
});

test("panelet lukkes med Esc, klikk utenfor og fokus som går ut av linjen, og forslagene står i én felles kolonne", () => {
  const kilde = les("ui/src/komponenter/samtale/Caselinje.tsx");
  // Samlingen for del 2: Tab fra panelet til skrivefeltet lukker panelet, som et klikk i feltet gjør.
  assert.match(kilde, /addEventListener\("keydown", tast\)/);
  assert.match(kilde, /addEventListener\("pointerdown", peker\)/);
  assert.match(kilde, /addEventListener\("focusin", fokus\)/);
  assert.match(kilde, /removeEventListener\("focusin", fokus\)/);
  assert.match(kilde, /const utenfor = \(mal: EventTarget \| null\) => !!rot\.current && mal instanceof Node && mal !== document\.body && !rot\.current\.contains\(mal\);/);
  const css = les("ui/src/stiler/caselinje.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.cl-forslag \{[^}]*display: grid; grid-template-columns: minmax\(150px, max-content\) 1fr;/);
  assert.match(css, /\.cl-forslag-rad \{[^}]*grid-column: 1 \/ -1; display: grid; grid-template-columns: subgrid;/);
});
