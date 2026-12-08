/**
 * Grensesnittet: merket «Språkvasket med NB Borealis» bare på ekte vaskeresultater,
 * linjen ved skrivefeltet for modeller uten verktøy, 409 fra /modellkatalog/velg i veiviseren og «Ollama kjører ikke» på
 * Språkvask-siden. Ren logikk og kildefiler, ingen nettleser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { erVasketSvar, utenVerktoyTekst } = await import("../ui/src/komponenter/samtale/merker.ts");
const { Apifeil } = await import("../ui/src/api.ts");
const { ikkeStandardSvar } = await import("../ui/src/modellkatalog.ts");

const rot = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rot, fil), "utf8");

type M = Parameters<typeof erVasketSvar>[0][number];
const tid = "2026-11-30T10:00:00.000Z";
const bruker = (tekst: string): M => ({ rolle: "bruker", blokker: [{ type: "tekst", tekst }], tid });
const svar = (modellId: string, tekst: string, ekstra: Partial<M> = {}): M => ({ rolle: "assistent", blokker: [{ type: "tekst", tekst }], modellId, tid, ...ekstra });

/* ---------- «Språkvasket med NB Borealis» ---------- */

test("bare den vaskede utgaven rett etter et svar regnes som språkvask", () => {
  // autoVask: svaret fra modellen, så den vaskede utgaven med modellId «borealis».
  const meldinger = [bruker("Skriv et notat"), svar("claude", "Et langt svar …"), svar("borealis", "Et vasket svar …")];
  assert.equal(erVasketSvar(meldinger, 1), false);
  assert.equal(erVasketSvar(meldinger, 2), true);
});

test("et vanlig svar fra en modell med id-en «borealis» får ikke merket", () => {
  const meldinger = [bruker("Lag liste.md"), svar("borealis", "Jeg kan ikke lage filer …"), bruker("Takk"), svar("borealis", "Bare hyggelig.")];
  assert.equal(erVasketSvar(meldinger, 1), false);
  assert.equal(erVasketSvar(meldinger, 3), false);
  // Etter verktøyresultater (en brukermelding med resultater) er det heller ikke vask.
  const medVerktoy: M[] = [
    bruker("Les notat.md"),
    { rolle: "assistent", blokker: [{ type: "verktoykall", id: "k1", navn: "les_fil", input: {} }], modellId: "borealis", tid },
    { rolle: "bruker", blokker: [{ type: "verktoyresultat", id: "k1", innhold: "…" }], tid },
    svar("borealis", "Notatet handler om …"),
  ];
  assert.equal(erVasketSvar(medVerktoy, 3), false);
});

test("et stoppet svar vaskes ikke, og en vasket utgave har bare tekst", () => {
  assert.equal(erVasketSvar([bruker("Hei"), svar("claude", "Halvt", { avbrutt: true }), svar("borealis", "Vasket")], 2), false);
  assert.equal(erVasketSvar([bruker("Hei"), svar("claude", "Svar"), svar("borealis", "Vasket", { avbrutt: true })], 2), false);
  const medKall: M = { rolle: "assistent", blokker: [{ type: "verktoykall", id: "k", navn: "les_fil", input: {} }], modellId: "borealis", tid };
  assert.equal(erVasketSvar([bruker("Hei"), svar("claude", "Svar"), medKall], 2), false);
  assert.equal(erVasketSvar([], 0), false);
});

test("Samtale bruker signalet, ikke modellId alene", () => {
  const kilde = les("ui/src/sider/Samtale.tsx");
  assert.doesNotMatch(kilde, /borealisVersjon=\{l\.modellId === "borealis"\}/);
  assert.match(kilde, /borealisVersjon=\{!!l\.vasket\}/);
  assert.match(kilde, /erVasketSvar\(meldinger, mi\)/);
});

/* ---------- Modell uten verktøy ---------- */

test("linjen ved skrivefeltet for en modell uten verktøy bruker det korte navnet", () => {
  const katalog = [
    { modellId: "borealis-4b", verktoy: false, navn: "NB Borealis 4B" },
    { modellId: "qwen", verktoy: true, navn: "Qwen3 1.7B" },
    { verktoy: false, navn: "NB Borealis 27B" },
  ];
  assert.equal(utenVerktoyTekst(katalog, "borealis-4b", "NB Borealis 4B (lokal)"), "NB Borealis 4B kan ikke lese eller endre filer. Velg en modell med verktøy for slike oppdrag.");
  // Uten navn i konfig: navnet fra katalogen.
  assert.equal(utenVerktoyTekst(katalog, "borealis-4b"), "NB Borealis 4B kan ikke lese eller endre filer. Velg en modell med verktøy for slike oppdrag.");
  assert.equal(utenVerktoyTekst(katalog, "qwen", "Qwen3 1.7B (lokal)"), "");
  // Ukjent modell, eller ingen katalog ennå: ingen linje.
  assert.equal(utenVerktoyTekst(katalog, "finnes-ikke"), "");
  assert.equal(utenVerktoyTekst(undefined, "borealis-4b"), "");
});

test("skrivefeltet viser linjen i stedet for «Leiv kan ta feil.»", () => {
  const kilde = les("ui/src/komponenter/samtale/Komponist.tsx");
  assert.match(kilde, /utenVerktoyTekst\(katalog\?\.modeller, p\.modellId/);
  assert.match(kilde, /className="kp-forbehold kp-uten-verktoy"/);
  const css = les("ui/src/stiler/komponist.css");
  assert.match(css, /\.kp-uten-verktoy \{[^}]*white-space: nowrap/);
});

/* ---------- 409 fra /modellkatalog/velg ---------- */

test("409 «utilgjengelig»: modellen er lagt til, men ikke standard, og det er ingen feil", () => {
  const konfig = { modeller: [{ id: "k-claude-abonnement-x" }] };
  const e = new Apifeil("Claude Opus 5.5 (abonnement) kan ikke være standard ennå. Claude Code er ikke logget inn.", 409, { kode: "utilgjengelig", modellId: "k-claude-abonnement-x", konfig });
  assert.deepEqual(ikkeStandardSvar(e), { modellId: "k-claude-abonnement-x", konfig, ikkeStandard: e.message });
  // Andre feil kastes videre.
  assert.equal(ikkeStandardSvar(new Apifeil("Ukjent tilbyder.", 400, { feil: "Ukjent tilbyder." })), undefined);
  assert.equal(ikkeStandardSvar(new Apifeil("Opptatt", 409, { kode: "noe-annet", modellId: "x", konfig })), undefined);
  assert.equal(ikkeStandardSvar(new Apifeil("Mangler", 409, { kode: "utilgjengelig" })), undefined);
  assert.equal(ikkeStandardSvar(new Error("fetch failed")), undefined);
});

test("veiviseren legger ikke til abonnementet på nytt ved 409", () => {
  const kilde = les("ui/src/sider/Veiviser.tsx");
  const blokk = kilde.slice(kilde.indexOf("const leggTilAgent"), kilde.indexOf("const claude = useAgentoppsett"));
  assert.match(blokk, /if \(!\(e instanceof Apifeil && e\.status === 409\)\)/);
  assert.match(blokk, /api\.send\("\/modeller"/);
});

/* ---------- Språkvask-siden ---------- */

test("Språkvask skiller «Ollama kjører ikke» fra «ikke installert»", () => {
  const kilde = les("ui/src/sider/Sprakvask.tsx");
  assert.match(kilde, /!borealis\.ollama \? \(/);
  assert.match(kilde, /"Ollama kjører ikke\."/);
  assert.match(kilde, /startOllama\(\)/);
  assert.match(kilde, /NB Borealis er ikke installert\./);
});

/* ---------- Stopp for Claude Code og Codex ---------- */

test("status «Stoppet.» fra en ekstern agent vises som «Stoppet», én gang", () => {
  const kilde = les("ui/src/sider/Samtale.tsx");
  const status = kilde.slice(kilde.indexOf('    case "status":'), kilde.indexOf('    case "melding":'));
  assert.match(status, /if \(\/\^Stoppet\\\.\?\$\/\.test\(h\.tekst\)\)/);
  assert.match(status, /deler\.some\(\(d\) => d\.type === "status" && d\.tekst === STOPPET\)\) return;/);
  // Den lagrede meldingen (avbrutt) vises ikke en gang til mens turen er live.
  const melding = kilde.slice(kilde.indexOf('    case "melding":'), kilde.indexOf('    case "feil":'));
  assert.match(melding, /if \(h\.melding\.avbrutt\) \{\s*tur\.avbruttLagret = true;\s*return;/);
});
