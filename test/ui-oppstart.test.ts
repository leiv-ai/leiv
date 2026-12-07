/**
 * Oppstartsveiviseren: faste tekster, når «Fortsett» er låst, nordlyset og
 * valget av NB Borealis-størrelse.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Status } from "../ui/src/api.ts";
import { BorealisStorrelser } from "../ui/src/komponenter/BorealisStorrelser.tsx";

(globalThis as Record<string, unknown>).React = React;

const { TEKSTER, TRINN, kanFortsette, tilbyderFor, borealisvalg, harModellFra } = await import("../ui/src/oppstart.ts");
const { KNAPPETEKSTER } = await import("../ui/src/kontoer.ts");
const { skalAnimere, BLINKESTJERNER } = await import("../ui/src/komponenter/Nordlys.tsx");

const alleTekster = (o: unknown): string[] =>
  typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(alleTekster) : [];

test("ingen knapp sier «Fortsett med …» eller «Logg inn med …»", () => {
  for (const t of [...alleTekster(KNAPPETEKSTER), ...alleTekster(TEKSTER)]) {
    assert.doesNotMatch(t, /Fortsett med|Logg inn med/i, t);
  }
});

test("knappetekstene er de faste", () => {
  assert.equal(KNAPPETEKSTER.claude.tekst, "Bruk Claude-abonnementet");
  assert.equal(KNAPPETEKSTER.claude.under, "via Claude Code");
  assert.equal(KNAPPETEKSTER.chatgpt.tekst, "Bruk ChatGPT-abonnementet");
  assert.equal(KNAPPETEKSTER.chatgpt.under, "via Codex");
  assert.equal(KNAPPETEKSTER.gemini.tekst, "Bruk Gemini");
  assert.equal(KNAPPETEKSTER.lokal.tekst, "Lokal modell");
  assert.equal(KNAPPETEKSTER.andre.tekst, "Andre valg");
});

test("introduksjonen forklarer agentisk KI med en konkret oppgave", () => {
  assert.equal(TEKSTER.undertekst, "Leiv er en plattform for agentisk KI på norsk.");
  assert.match(TEKSTER.agentforklaring, /dokumenter og lage et sammendrag/);
  assert.equal(TEKSTER.komIGang, "Kom i gang");
  assert.equal(TEKSTER.kiTittel, "Velg hvilken KI Leiv skal jobbe med");
  assert.equal(TEKSTER.fortsettLast, "Velg «Senere» for å fortsette uten KI.");
  assert.equal(TEKSTER.senereTittel, "Du kan koble til en KI i Innstillinger › Kontoer.");
});

test("veiviseren krever ikke lenger Node.js eller Claude Code installert på forhånd", () => {
  for (const t of alleTekster(TEKSTER)) assert.doesNotMatch(t, /Node\.js|npm install/, t);
});

test("trinnene står i fast rekkefølge", () => {
  assert.deepEqual([...TRINN], ["Hva er Leiv?", "Hvordan virker modellene?", "Hvilke modeller kan jeg bruke?", "Arbeidsmappe", "KI", "NB Borealis", "Om deg", "Klar"]);
});

/* ---------- kanFortsette ---------- */

type M = { id: string; navn: string; type: "claude-code" | "codex" | "anthropic" | "openai" | "ollama" | "openai-kompatibel"; tilbyder?: never; baseUrl?: string; modell?: string };
const konfig = (...modeller: M[]) => ({ modeller });
const agent = (id: "claude-code" | "codex", tilstand: string) => ({ id, tilstand }) as { id: "claude-code" | "codex"; tilstand: "klar" };
const katalog = (...tilgjengelige: string[]) => ({
  tilbydere: ["gemini", "ollama", "lmstudio", "borealis", "anthropic", "openai", "mistral", "openrouter", "egendefinert"].map((id) => ({ id, tilgjengelig: tilgjengelige.includes(id) })),
}) as never;

const claude: M = { id: "claude", navn: "Claude", type: "claude-code" };
const codex: M = { id: "codex", navn: "ChatGPT", type: "codex" };
const gemini: M = { id: "g", navn: "Gemini", type: "openai-kompatibel", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" };
const ollama: M = { id: "q", navn: "Qwen", type: "ollama", modell: "qwen3:14b" };

test("kanFortsette: uten modeller er Fortsett låst", () => {
  assert.equal(kanFortsette(konfig(), null, []), false);
  assert.equal(kanFortsette(konfig(), katalog("gemini", "ollama"), [agent("claude-code", "klar")]), false);
});

test("kanFortsette: en klar agent teller bare når modellen er lagt til", () => {
  assert.equal(kanFortsette(konfig(), null, [agent("claude-code", "klar"), agent("codex", "klar")]), false);
  assert.equal(kanFortsette(konfig(claude), null, [agent("claude-code", "klar")]), true);
  assert.equal(kanFortsette(konfig(codex), null, [agent("codex", "klar")]), true);
});

test("kanFortsette: abonnement uten klar agent låser", () => {
  for (const t of ["ma-installeres", "installerer", "ikke-innlogget", "logger-inn", "trenger-tilsyn", "ukjent", "sjekker"]) {
    assert.equal(kanFortsette(konfig(claude), katalog(), [agent("claude-code", t)]), false, t);
  }
  // Statusen mangler (ruten svarte ikke): ikke klar.
  assert.equal(kanFortsette(konfig(claude), null, []), false);
  // Feil agent er klar.
  assert.equal(kanFortsette(konfig(claude), null, [agent("codex", "klar")]), false);
});

test("kanFortsette: API og lokale modeller følger katalogen", () => {
  assert.equal(kanFortsette(konfig(gemini), katalog("gemini"), []), true);
  assert.equal(kanFortsette(konfig(gemini), katalog("ollama"), []), false);
  assert.equal(kanFortsette(konfig(ollama), katalog("ollama"), []), true);
  assert.equal(kanFortsette(konfig(ollama), katalog(), []), false);
  // Én modell som virker holder, selv om en annen ikke gjør det.
  assert.equal(kanFortsette(konfig(claude, ollama), katalog("ollama"), [agent("claude-code", "ikke-innlogget")]), true);
});

test("kanFortsette: uten katalog låses ikke API- og lokale modeller ute", () => {
  assert.equal(kanFortsette(konfig(gemini), null, []), true);
  assert.equal(kanFortsette(konfig(ollama), null, []), true);
});

test("tilbyderFor kobler eldre oppsett uten tilbyder som serveren", () => {
  assert.equal(tilbyderFor(claude), "claude-abonnement");
  assert.equal(tilbyderFor(codex), "chatgpt-abonnement");
  assert.equal(tilbyderFor({ id: "a", type: "anthropic" }), "anthropic");
  assert.equal(tilbyderFor({ id: "o", type: "openai" }), "openai");
  assert.equal(tilbyderFor(ollama), "ollama");
  assert.equal(tilbyderFor({ id: "borealis", type: "ollama", modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M" }), "borealis");
  assert.equal(tilbyderFor(gemini), "gemini");
  assert.equal(tilbyderFor({ id: "m", type: "openai-kompatibel", baseUrl: "https://api.mistral.ai/v1" }), "mistral");
  assert.equal(tilbyderFor({ id: "r", type: "openai-kompatibel", baseUrl: "https://openrouter.ai/api/v1" }), "openrouter");
  assert.equal(tilbyderFor({ id: "l", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:1234/v1" }), "egendefinert");
  assert.equal(tilbyderFor({ id: "l2", type: "openai-kompatibel", baseUrl: "http://localhost:1234/v1" }), "egendefinert");
  assert.equal(tilbyderFor({ id: "l3", type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" }), "lmstudio");
  assert.equal(tilbyderFor({ id: "e", type: "openai-kompatibel", baseUrl: "https://min.server.no/v1" }), "egendefinert");
  assert.equal(tilbyderFor({ id: "x", type: "openai-kompatibel", tilbyder: "gemini" }), "gemini");
  assert.equal(harModellFra(konfig(claude, gemini), "gemini"), true);
  assert.equal(harModellFra(konfig(claude), "chatgpt-abonnement"), false);
});

/* ---------- NB Borealis: 27B kan velges på 24 GB, men er krevende ---------- */

test("borealisvalg: 24 GB anbefaler 4B, men 27B kan velges med advarsel", () => {
  assert.deepEqual(borealisvalg(24, "4b", 20), { kan27b: true, krevende27b: true });
  assert.deepEqual(borealisvalg(24, "4b", 32), { kan27b: true, krevende27b: true });
});

test("borealisvalg: lite minne gir bare 4B, og «ingen» gir ingen valg", () => {
  assert.deepEqual(borealisvalg(16, "4b", 20), { kan27b: false, krevende27b: false });
  assert.deepEqual(borealisvalg(8, "ingen", 20), { kan27b: false, krevende27b: false });
});

test("en installert 27B lar brukeren laste ned 4B eller ta i bruk en 4B som allerede finnes", () => {
  const stor = "borealis:27b", liten = "borealis:4b";
  const status = {
    maskinvare: { minneGB: 16, ledigDiskGB: 30 }, anbefaling: { niva: "4b" },
    borealis: { ollama: true, installert: true, modell: stor, varianter: { "27b": stor } },
    konfig: { borealis: { aktiv: true } },
    borealisKrav: { "27b": { diskGB: 19, minneGB: 24, nedlastingGB: 17 }, "4b": { diskGB: 5, minneGB: 6, nedlastingGB: 3.3 } },
  } as Status;
  const vis = () => renderToStaticMarkup(React.createElement(BorealisStorrelser, { status, opptatt: false, velg() {} }));
  assert.match(vis(), /Last ned og bruk 4B/);
  assert.match(vis(), /27B i bruk/);
  status.borealis.varianter!["4b"] = liten;
  assert.match(vis(), />Bruk 4B</);
  assert.doesNotMatch(vis(), /Last ned og bruk 4B/);
  status.borealis.modell = liten;
  assert.match(vis(), /4B i bruk/);
  assert.match(vis(), />Bruk 27B</);
});

test("borealisvalg: 27B anbefalt er ikke krevende, «27b-tregt» er det", () => {
  assert.deepEqual(borealisvalg(64, "27b", 20), { kan27b: true, krevende27b: false });
  assert.deepEqual(borealisvalg(32, "27b-tregt", 20), { kan27b: true, krevende27b: true });
});

/* ---------- Nordlyset ---------- */

test("skalAnimere: redusert bevegelse gir stillbilde", () => {
  assert.equal(skalAnimere((q) => ({ matches: q === "(prefers-reduced-motion: reduce)" })), false);
  assert.equal(skalAnimere(() => ({ matches: false })), true);
  assert.equal(skalAnimere(undefined), false);
  assert.equal(skalAnimere(null), false);
  assert.equal(
    skalAnimere(() => {
      throw new Error("ikke støttet");
    }),
    false,
  );
});

test("de blinkende stjernene står likt hver gang og innenfor himmelen", () => {
  assert.equal(BLINKESTJERNER.length, 14);
  for (const [x, y, str, varighet] of BLINKESTJERNER) {
    assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 62, `${x},${y}`);
    assert.ok(str === 2 || str === 3);
    assert.ok(varighet >= 6 && varighet <= 9);
  }
  assert.deepEqual(BLINKESTJERNER[0], BLINKESTJERNER[0]);
});

test("bakgrunnsbildene holder seg innenfor 350 kB", async () => {
  const fs = await import("node:fs");
  const mappe = new URL("../ui/src/assets/oppstart/", import.meta.url);
  const filer = fs.readdirSync(mappe).filter((f) => f.endsWith(".webp"));
  assert.ok(filer.length >= 3, filer.join(", "));
  const sum = filer.reduce((s, f) => s + fs.statSync(new URL(f, mappe)).size, 0);
  assert.ok(sum <= 350 * 1024, `${sum} byte`);
});
