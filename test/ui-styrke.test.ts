/**
 * Styrke og Ultracode i grensesnittet: ui/src/styrke.ts gir det som er markert, teksten
 * på knappen i skrivefeltet, systemlinjene, valgene i nedtrekkslistene og det et klikk sender. Reglene er de samme som på
 * serveren, så det som er markert, er det som sendes. Klassene i modellvelgeren er faste (filmene i Lær bruker dem).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ui = await import("../ui/src/styrke.ts");
const server = await import("../src/styrke.ts");
const { styrkeFor } = await import("../ui/src/modellkatalog.ts");

const CLAUDE = server.FASTE_STYRKER["claude-abonnement"]!["claude-opus-5-5"]!;
const CODEX = server.FASTE_STYRKER["chatgpt-abonnement"]!["gpt-6.2-sol"]!;
const OPENAI = server.FASTE_STYRKER.openai!["gpt-6.2-sol"]!;
const MISTRAL = server.FASTE_STYRKER.mistral!["mistral-medium-latest"]!;

test("typene og klippStyrke er like i grensesnittet og på serveren", () => {
  assert.deepEqual(ui.STYRKER, server.STYRKER);
  assert.deepEqual(ui.STYRKENAVN, server.STYRKENAVN);
  assert.deepEqual(ui.ULTRANAVN, server.ULTRANAVN);
  const infoer = [
    ...Object.values(server.FASTE_STYRKER).flatMap((t) => Object.values(t ?? {})),
    { nivaer: ["av", "pa"] as const },
    { nivaer: ["lav", "middels", "hoy"] as const, standard: "middels" as const },
    { nivaer: ["hoy", "maks"] as const },
  ];
  for (const info of infoer) {
    for (const s of [undefined, ...server.STYRKER]) {
      assert.equal(ui.klippStyrke(s, info as any), server.klippStyrke(s, info as any), `${JSON.stringify(info)} ${s}`);
    }
  }
});

test("gjeldendeStyrke: samtalen, så modellens standard, så katalogens, klippet til modellens nivåer", () => {
  assert.equal(ui.gjeldendeStyrke(undefined, undefined, CLAUDE), "middels");
  assert.equal(ui.gjeldendeStyrke(undefined, "hoy", CLAUDE), "hoy", "standarden fra Innstillinger går foran katalogens");
  assert.equal(ui.gjeldendeStyrke("lav", "hoy", CLAUDE), "lav", "samtalens valg går foran");
  assert.equal(ui.gjeldendeStyrke(undefined, undefined, CODEX), "lav");
  assert.equal(ui.gjeldendeStyrke(undefined, undefined, OPENAI), undefined, "ukjent standard: ingen er markert");
  assert.equal(ui.gjeldendeStyrke("hoy", undefined, MISTRAL), "pa");
  assert.equal(ui.gjeldendeStyrke("maks", undefined, { nivaer: ["lav", "middels", "hoy"] }), "hoy");
  assert.equal(ui.gjeldendeStyrke("hoy", undefined, undefined), undefined, "uten styrke vises ingenting");
  // Ultra i Codex: alltid høyeste nivå. Ultracode i Claude Code låser ikke styrken.
  assert.equal(ui.visStyrke("lav", CODEX, true), "maks");
  assert.equal(ui.visStyrke("lav", CODEX, false), "lav");
  assert.equal(ui.visStyrke("middels", CLAUDE, true), "middels");
});

test("knappen i skrivefeltet, aria-label og linjene i samtalen og i Kontekst", () => {
  assert.equal(ui.knappTillegg({ styrke: "hoy" }), "Høy");
  assert.equal(ui.knappTillegg({ styrke: "hoy", ultra: "ultracode", ultraPa: true }), "Ultracode");
  assert.equal(ui.knappTillegg({ styrke: "maks", ultra: "ultra", ultraPa: true }), "Ultra");
  assert.equal(ui.knappTillegg({ styrke: "hoy", ultra: "ultracode", ultraPa: false }), "Høy");
  assert.equal(ui.knappTillegg({}), "", "ingen styrke: ingenting etter navnet");
  assert.equal(`Modell: Claude Opus 5.5, sky${ui.ariaTillegg({ styrke: "hoy", ultra: "ultracode", ultraPa: true })}. Bytt modell`, "Modell: Claude Opus 5.5, sky, styrke høy, Ultracode på. Bytt modell");
  assert.equal(ui.ariaTillegg({ styrke: "ekstra-hoy" }), ", styrke ekstra høy");
  assert.equal(ui.ariaTillegg({}), "");
  assert.equal(ui.styrkeLinje("hoy"), "Styrke: Høy");
  assert.equal(ui.styrkeLinje("ekstra-hoy"), "Styrke: Ekstra høy");
  assert.equal(ui.styrkeLinje(undefined), "Styrke: Standard");
  assert.equal(ui.ultraLinje("ultracode", true), "Ultracode på");
  assert.equal(ui.ultraLinje("ultracode", false), "Ultracode av");
  assert.equal(ui.ultraLinje("ultra", true), "Ultra på");
  assert.equal(ui.ultraLinje("ultra", false), "Ultra av");
  assert.equal(ui.kontekstLinje({ styrke: "hoy" }), "Styrke: Høy");
  assert.equal(ui.kontekstLinje({ styrke: "hoy", ultra: "ultracode", ultraPa: true }), "Styrke: Høy · Ultracode på");
  assert.equal(ui.kontekstLinje({}), "");
});

test("klikk på et nivå: standarden gir null, og det markerte nivået uten kjent standard gir også null", () => {
  assert.equal(ui.klikkStyrke("middels", { info: CLAUDE }), null, "katalogens standard");
  assert.equal(ui.klikkStyrke("hoy", { info: CLAUDE }), "hoy");
  assert.equal(ui.klikkStyrke("hoy", { modell: "hoy", info: CLAUDE }), null, "modellens standard fra Innstillinger");
  assert.equal(ui.klikkStyrke("middels", { modell: "hoy", info: CLAUDE }), "middels");
  assert.equal(ui.klikkStyrke("lav", { okt: "maks", info: CODEX }), null);
  // Ukjent standard (OpenAI API): klikk på det markerte nivået lar tjenesten bestemme igjen.
  assert.equal(ui.klikkStyrke("hoy", { okt: "hoy", info: OPENAI }), null);
  assert.equal(ui.klikkStyrke("lav", { okt: "hoy", info: OPENAI }), "lav");
  assert.equal(ui.klikkStyrke("lav", { info: OPENAI }), "lav");
});

test("verktøytipsene, standardEtikett og valgene i nedtrekkslistene", () => {
  assert.equal(ui.nivaTittel("middels", { gjeldende: "middels", standard: "middels" }), "Til det meste.\nStandard for denne modellen.");
  assert.equal(ui.nivaTittel("hoy", { gjeldende: "middels", standard: "middels" }), "Når tall, kilder og detaljer må stemme.");
  assert.equal(ui.nivaTittel("hoy", { gjeldende: "hoy" }), "Når tall, kilder og detaljer må stemme.\nKlikk igjen for å la tjenesten bestemme.");
  assert.equal(ui.nivaTittel("lav", { gjeldende: "hoy" }), "Raskt svar. Til enkle oppgaver du ser over selv.");
  assert.equal(ui.nivaTittel("maks", {}), "Til de vanskeligste oppgavene. Kan tenke for mye.");
  assert.equal(ui.standardEtikett("middels"), "Middels (standard)");
  assert.equal(ui.standardEtikett(undefined), "Standard");
  assert.deepEqual(ui.styrkevalg(CLAUDE), [
    { verdi: "lav", tekst: "Lav" },
    { verdi: "", tekst: "Middels (standard)" },
    { verdi: "hoy", tekst: "Høy" },
    { verdi: "ekstra-hoy", tekst: "Ekstra høy" },
    { verdi: "maks", tekst: "Maks" },
  ]);
  assert.deepEqual(ui.styrkevalg(MISTRAL), [
    { verdi: "", tekst: "Standard" },
    { verdi: "av", tekst: "Av" },
    { verdi: "pa", tekst: "På" },
  ]);
  assert.deepEqual(ui.styrkevalg(CLAUDE, "hoy")[2], { verdi: "", tekst: "Høy (standard)" }, "Planlagt: modellens standard fra Innstillinger");
  for (const s of ui.STYRKER) assert.ok(ui.STYRKEHINT[s].endsWith("."), s);
});

test("styrkeFor finner styrken i katalogen via modellId, ellers tilbyder og modell", () => {
  const katalog = {
    tilbydere: [],
    favoritter: [],
    offentligeOppslag: true,
    nyIDager: 14,
    hentet: "",
    modeller: [
      { nokkel: "claude-abonnement/claude-opus-5-5", tilbyder: "claude-abonnement", modell: "claude-opus-5-5", navn: "Claude Opus 5.5", lab: "anthropic", verktoy: true, modellId: "cc", styrke: CLAUDE },
      { nokkel: "borealis/x", tilbyder: "borealis", modell: "x", navn: "NB Borealis 4B", lab: "nb", verktoy: false, modellId: "bor" },
    ],
  } as any;
  assert.deepEqual(styrkeFor(katalog, { id: "cc" }), CLAUDE);
  assert.deepEqual(styrkeFor(katalog, { id: "annen", tilbyder: "claude-abonnement", modell: "claude-opus-5-5" }), CLAUDE);
  assert.equal(styrkeFor(katalog, { id: "bor" }), undefined);
  assert.equal(styrkeFor(null, { id: "cc" }), undefined);
  assert.equal(styrkeFor(katalog, undefined), undefined);
});

test("modellvelgeren har delen «Styrke» med de faste klassene, og knappen har tillegget", () => {
  const rot = path.join(import.meta.dirname, "..", "ui", "src");
  const kilde = fs.readFileSync(path.join(rot, "komponenter", "samtale", "ModellVelger.tsx"), "utf8");
  for (const klasse of ["mv-styrke", "mv-styrke-hode", "mv-styrke-tittel", "segment mv-styrke-valg", "mv-ultra", "mv-ultra-tekst", "bryter-ramme", "kp-modelltillegg"]) {
    assert.ok(kilde.includes(`className="${klasse}"`), klasse);
  }
  assert.match(kilde, /role="group" aria-labelledby=\{`\$\{id\}-styrke`\}/);
  const css = fs.readFileSync(path.join(rot, "stiler", "modellvelger.css"), "utf8");
  assert.match(css, /\.mv-styrke \{[^}]*border-top: 1px solid var\(--linje\)/);
  assert.match(css, /\.mv-styrke-valg button \{[^}]*flex: 1 1 auto/);
  // Ingen nye farger: bare tokenene.
  const del = css.slice(css.indexOf("/* ---------- Styrke og Ultracode"));
  assert.doesNotMatch(del.split("/* Standardstyrken")[0]!, /#[0-9a-f]{3,6}\b|rgba?\(/i);
  const komponist = fs.readFileSync(path.join(rot, "stiler", "komponist.css"), "utf8");
  assert.match(komponist, /@media \(max-width: 420px\) \{\n(?: {2}[^\n]*\n)*? {2}\.kp-modelltillegg \{ display: none; \}/);
});
