/**
 * Grensesnittets sider: modellvelgerens startrad og Enter på en rad som ikke kan
 * brukes, planlagte kjøringer i sidepanelet, kort modellnavn, Borealis i veiviseren, advarselen om arbeidsmappen,
 * nøkler fra miljøet, lovsøk med artikler og stilreglene for dialoger og veiviseren. Bare ren logikk og kildefiler,
 * ingen nettleser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { startrad, radvalg } = await import("../ui/src/komponenter/samtale/radvalg.ts");
const { erPlanlagt, sisteKjoringer } = await import("../ui/src/komponenter/samtaleliste.ts");
const { kortModellnavn, delModellnavn } = await import("../ui/src/modellnavn.ts");
const { skalSlaPaBorealis, borealisIBruk, arbeidsmappeAdvarsel, foreslattMappeVisning, modellsammendrag } = await import("../ui/src/oppstart.ts");
const { nokkelstatus } = await import("../ui/src/komponenter/nokkelstatus.ts");
const { lovId, paragrafId } = await import("../ui/src/komponenter/lovtreff.ts");

const rot = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rot, fil), "utf8");

/* ---------- Modellvelgeren ---------- */

test("aktiv rad ved åpning er den valgte modellen, ikke første rad", () => {
  const rader = [{ modellId: undefined }, { modellId: "claude" }, { modellId: "qwen" }, { modellId: "borealis" }];
  assert.equal(startrad(rader, "borealis"), 3);
  assert.equal(startrad(rader, "qwen"), 2);
  // Uten valgt modell, eller når den ikke står i listen: første rad.
  assert.equal(startrad(rader, undefined), 0);
  assert.equal(startrad(rader, "finnes-ikke"), 0);
  assert.equal(startrad([], "borealis"), 0);
});

test("Enter eller klikk på en rad som ikke kan brukes, installerer eller logger ikke inn", () => {
  assert.equal(radvalg(true, undefined), "velg");
  assert.equal(radvalg(true, "installer"), "velg");
  for (const h of ["installer", "logg-inn", "start", "last-ned", "sjekk-igjen"] as const) assert.equal(radvalg(false, h), "fokuser-handling", h);
  // «Legg til nøkkel» folder bare ut et felt.
  assert.equal(radvalg(false, "legg-til-nokkel"), "kjor");
  assert.equal(radvalg(false, undefined), "ingen");
  assert.equal(radvalg(false, null), "ingen");
});

test("Katalogliste nullstiller ikke aktiv rad ved åpning, bare når søket endres", () => {
  const kilde = les("ui/src/komponenter/samtale/ModellVelger.tsx");
  // Aktiv rad følger valgt modell (FOLG_VALGT) til brukeren flytter selv; bare et nytt søk går til første treff.
  assert.match(kilde, /useState<Aktivvalg>\(FOLG_VALGT\)/);
  assert.match(kilde, /settSok\(ny\);\n\s*settAktivvalg\(\{ type: "forste" \}\);/);
  assert.doesNotMatch(kilde, /if \(!kanBrukes\(m, t\)\) return void kjorHandling\(t\);/);
});

/* ---------- Planlagte kjøringer i sidepanelet ---------- */

test("kjøringer av planlagte oppgaver står ikke blant samtalene", () => {
  assert.equal(erPlanlagt({ id: "a" }), false);
  assert.equal(erPlanlagt({ id: "b", planlagt: { oppgaveId: "o1" } }), true);
});

test("gruppen viser siste kjøring per oppgave, og en eldre kjøring som er åpen", () => {
  // Nyeste først, slik /api/okter gir dem.
  const kjoringer = [
    { id: "k5", planlagt: { oppgaveId: "o1" } },
    { id: "k4", planlagt: { oppgaveId: "o2" } },
    { id: "k3", planlagt: { oppgaveId: "o1" } },
    { id: "k2", planlagt: { oppgaveId: "o1" } },
    { id: "k1", planlagt: { oppgaveId: "o2" } },
  ];
  assert.deepEqual(sisteKjoringer(kjoringer).map((k) => k.id), ["k5", "k4"]);
  assert.deepEqual(sisteKjoringer(kjoringer, "k2").map((k) => k.id), ["k5", "k4", "k2"]);
  // Den åpne er selv den nyeste: ingen eldre kjøring av samme oppgave sniker seg inn.
  assert.deepEqual(sisteKjoringer(kjoringer, "k5").map((k) => k.id), ["k5", "k4"]);
  // Uten oppgave-id står hver kjøring for seg.
  assert.deepEqual(sisteKjoringer([{ id: "x", planlagt: {} }, { id: "y", planlagt: {} }]).map((k) => k.id), ["x", "y"]);
});

/* ---------- Kort modellnavn ---------- */

test("kortModellnavn fjerner tillegget i parentes", () => {
  assert.equal(kortModellnavn("NB Borealis 4B (lokal)"), "NB Borealis 4B");
  assert.equal(kortModellnavn("Claude (abonnement)"), "Claude");
  assert.equal(kortModellnavn("Testmodell"), "Testmodell");
  assert.equal(kortModellnavn("(lokal)"), "(lokal)");
  assert.deepEqual(delModellnavn("ChatGPT (abonnement)"), { navn: "ChatGPT", tillegg: "abonnement" });
});

test("Klar-trinnet skriver «lokal» én gang", () => {
  assert.equal(modellsammendrag("NB Borealis 4B (lokal)", true), "NB Borealis 4B · lokal");
  assert.equal(modellsammendrag("Testmodell (lokal)", true), "Testmodell · lokal");
  assert.equal(modellsammendrag("Claude (abonnement)", false), "Claude · sky");
});

/* ---------- Borealis i veiviseren ---------- */

const st = (installert: boolean, aktiv: boolean, avslatt: boolean) => ({ borealis: { installert }, konfig: { borealis: { aktiv, avslatt } } });

test("installert, men inaktiv Borealis slås på av veiviseren", () => {
  assert.equal(skalSlaPaBorealis(st(true, false, false)), true);
  assert.equal(skalSlaPaBorealis(st(true, true, false)), false);
  assert.equal(skalSlaPaBorealis(st(false, false, false)), false);
});

test("«Ikke nå» respekteres", () => {
  assert.equal(skalSlaPaBorealis(st(true, false, true)), false);
});

test("Klar viser «Klar» for Borealis bare når den er installert og slått på", () => {
  assert.equal(borealisIBruk(st(true, true, false)), true);
  assert.equal(borealisIBruk(st(true, false, false)), false);
  assert.equal(borealisIBruk(st(false, true, false)), false);
});

/* ---------- Arbeidsmappen ---------- */

test("advarselen om arbeidsmappen kommer fra serveren og vises som tekst", () => {
  const tekst = "Mappen inneholder Leivs egne innstillinger. Codex kan da bare lese, og Claude Code spør før hver kommando. Velg en undermappe, for eksempel ~/Leiv.";
  assert.equal(arbeidsmappeAdvarsel({ arbeidsmappeAdvarsel: tekst } as never), tekst);
  assert.equal(arbeidsmappeAdvarsel({} as never), undefined);
  assert.equal(arbeidsmappeAdvarsel({ arbeidsmappeAdvarsel: "  " } as never), undefined);
  assert.equal(foreslattMappeVisning("/Users/ola"), "~/Leiv");
  assert.equal(foreslattMappeVisning("C:\\Users\\ola"), "~\\Leiv");
  const veiviser = les("ui/src/sider/Veiviser.tsx");
  assert.match(veiviser, /<span>\{advarsel\}<\/span>/);
});

/* ---------- Nøkler fra miljøet ---------- */

test("en nøkkel fra miljøet vises nøytralt til den er testet", () => {
  const miljo = (godtatt?: boolean) => ({ nokkel: { kilde: "miljo" as const, miljovariabel: "ANTHROPIC_API_KEY", ...(godtatt === undefined ? {} : { godtatt }) } });
  assert.deepEqual(nokkelstatus(miljo(), ""), { tekst: "Fra ANTHROPIC_API_KEY", prikk: "av" });
  assert.deepEqual(nokkelstatus(miljo(true), ""), { tekst: "Fra ANTHROPIC_API_KEY", prikk: "ok" });
  assert.deepEqual(nokkelstatus(miljo(false), ""), { tekst: "Nøkkelen i ANTHROPIC_API_KEY ble avvist", prikk: "rod" });
});

test("en lagret nøkkel: godtatt er grønn, avvist er rød", () => {
  assert.deepEqual(nokkelstatus({ nokkel: { kilde: "lagret", godtatt: true } }, ""), { tekst: "Nøkkel lagret", prikk: "ok" });
  assert.deepEqual(nokkelstatus({ nokkel: { kilde: "lagret", godtatt: false } }, ""), { tekst: "Nøkkelen ble avvist", prikk: "rod" });
  assert.deepEqual(nokkelstatus({}, ""), { tekst: "Ikke satt opp", prikk: "av" });
  assert.deepEqual(nokkelstatus(undefined, "feil"), { tekst: "Kunne ikke sjekke", prikk: "av" });
});

/* ---------- Send testvarsel ---------- */

test("Send testvarsel mister ikke fokus, og svaret står under raden", () => {
  const kilde = les("ui/src/komponenter/Kontoer.tsx");
  const testvarsel = kilde.slice(kilde.indexOf("export function Testvarsel"));
  assert.doesNotMatch(testvarsel, /disabled=\{sender\}/);
  assert.match(testvarsel, /aria-disabled=\{sender \|\| undefined\}/);
  assert.match(testvarsel, /if \(senderNa\.current\) return;/);
  // Svaret er en egen linje (ko-under), ikke en boble ved siden av etiketten, og ikke den felles klassen .varsel.
  assert.match(testvarsel, /className=\{`ko-under ko-svar/);
  assert.doesNotMatch(testvarsel, /ko-svar \$\{svar\.tilstand\}/);
});

/* ---------- Lovsøk ---------- */

test("lovsøk sender rå id og finner loven også for artikler", () => {
  const emk = { lov: "Lov om styrking av menneskerettighetenes stilling i norsk rett (menneskerettsloven)", paragraf: "EMK artikkel 10", id: "emkn/a10", lenke: "https://lovdata.no/lov/1999-05-21-30/emkn/a10" };
  assert.equal(lovId(emk), "lov/1999-05-21-30");
  assert.equal(paragrafId(emk), "emkn/a10");
  const sce = { lov: "SCE-loven", paragraf: "artikkel 30", id: "v22c/a30", lenke: "https://lovdata.no/lov/2006-06-30-48/v22c/a30" };
  assert.equal(lovId(sce), "lov/2006-06-30-48");
  assert.equal(paragrafId(sce), "v22c/a30");
  const par = { lov: "Offentleglova", paragraf: "§ 14", id: "§14", lenke: "https://lovdata.no/lov/2006-05-19-16/§14" };
  assert.equal(lovId(par), "lov/2006-05-19-16");
  assert.equal(paragrafId(par), "§14");
  // Eldre server uten id: visningsformen sendes, og loven finnes fortsatt fra lenken.
  assert.equal(paragrafId({ paragraf: "§ 14" }), "§ 14");
  assert.equal(lovId({ lov: "Offentleglova", lenke: "https://lovdata.no/lov/2006-05-19-16/§14" }), "lov/2006-05-19-16");
  assert.equal(lovId({ lov: "Menneskerettsloven", lenke: "https://lovdata.no/lov/1999-05-21-30/emkn/a10" }), "lov/1999-05-21-30");
  assert.equal(lovId({ lov: "Ukjent", lenke: "" }), "Ukjent");
});

test("lovsøk: id med «~2» sendes uendret, og loven finnes fra lenken uten «~2»", () => {
  const andre = { lov: "Menneskerettsloven", paragraf: "artikkel 1", id: "ctt/a1~2", lenke: "https://lovdata.no/lov/1999-05-21-30/ctt/a1" };
  assert.equal(paragrafId(andre), "ctt/a1~2");
  assert.equal(lovId(andre), "lov/1999-05-21-30");
  // Refid som ikke er lov/<dato>: bare lenken kan gi den.
  assert.equal(lovId({ lov: "Konvensjonen", id: "ctt/a1~3", lenke: "https://lovdata.no/nl/konvensjon/ctt/a1" }), "nl/konvensjon");
});

/* ---------- Stil: dialoger på smale vinduer og rullefeltet i veiviseren ---------- */

test("dialogene blir aldri bredere enn vinduet", () => {
  const css = les("ui/src/stiler/sider.css");
  assert.match(css, /\.modal-bakgrunn \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.modal \{ min-width: 0; \}/);
});

test("veiviseren har mørkt rullefelt, og dialogene i den følger temaet", () => {
  const css = les("ui/src/stiler/veiviser.css");
  assert.match(css, /\.vv-rull \{[^}]*color-scheme: dark;/);
  assert.match(css, /\.veiviser \.modal-bakgrunn \{ color-scheme: light; \}/);
  assert.match(css, /:root\[data-tema="mork"\] \.veiviser \.modal-bakgrunn \{ color-scheme: dark; \}/);
});
