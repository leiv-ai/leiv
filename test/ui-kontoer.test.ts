/**
 * Innstillinger › Kontoer og kortet i samtalen: statustekster, bekreftelser og
 * hvilken knapp en feil gir.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const k = await import("../ui/src/kontoer.ts");
const { statustekst, prikkFor, kildetekst, advarselknapp, prosent, BEKREFTELSER, fjernNokkelBekreftelse, FEILKORT, feilkode, lagretFeil, TILSTANDSTEKST, HANDLINGSTEKST } = k;

type Tilstand = Parameters<typeof statustekst>[0]["tilstand"];
const a = (tilstand: Tilstand, ekstra: Record<string, unknown> = {}) => ({ tilstand, advarsler: [], ...ekstra }) as Parameters<typeof statustekst>[0] & { advarsler: never[] };

test("statustekst for alle tilstander", () => {
  assert.equal(statustekst(a("sjekker")), "Sjekker …");
  assert.equal(statustekst(a("ma-installeres")), "Må installeres");
  assert.equal(statustekst(a("installerer")), "Installerer …");
  assert.equal(statustekst(a("installerer", { fremdrift: { steg: "laster-ned", tekst: "", lastet: 42, totalt: 100 } })), "Installerer … 42 %");
  assert.equal(statustekst(a("ikke-innlogget")), "Ikke logget inn");
  assert.equal(statustekst(a("logger-inn")), "Logger inn …");
  assert.equal(statustekst(a("klar")), "Klar");
  assert.equal(statustekst(a("trenger-tilsyn")), "Trenger tilsyn");
  assert.equal(statustekst(a("ukjent")), "Kunne ikke sjekke");
  // Alle tilstander har en tekst.
  for (const t of Object.keys(TILSTANDSTEKST) as Tilstand[]) assert.ok(statustekst(a(t)).length > 0, t);
});

test("statustekst for alle innloggingsmetoder", () => {
  assert.equal(statustekst(a("klar", { innlogging: { metode: "abonnement", plan: "Claude Max" } })), "Klar · Claude Max");
  assert.equal(statustekst(a("klar", { innlogging: { metode: "abonnement", plan: "Plus" } })), "Klar · Plus");
  assert.equal(statustekst(a("klar", { innlogging: { metode: "abonnement" } })), "Klar");
  assert.equal(statustekst(a("klar", { innlogging: { metode: "api-nokkel" } })), "Klar · API-nøkkel");
  assert.equal(statustekst(a("klar", { innlogging: { metode: "token" } })), "Klar · tilgangsnøkkel");
  assert.equal(statustekst(a("klar", { innlogging: { metode: "skyleverandor" } })), "Klar · skyleverandør");
});

test("e-posten står ikke i statusteksten (bare i title)", () => {
  assert.doesNotMatch(statustekst(a("klar", { innlogging: { metode: "abonnement", plan: "Pro", epost: "ola@eksempel.no" } })), /@/);
});

test("prosent: bare når totalen er kjent, og innenfor 0–100", () => {
  assert.equal(prosent(undefined), null);
  assert.equal(prosent({ steg: "forbereder", tekst: "" }), null);
  assert.equal(prosent({ steg: "laster-ned", tekst: "", lastet: 1, totalt: 3 }), 33);
  assert.equal(prosent({ steg: "laster-ned", tekst: "", lastet: 5, totalt: 3 }), 100);
});

test("prikken: grønn = klar, rød = trenger deg, grå ellers", () => {
  assert.equal(prikkFor(undefined), "av");
  assert.equal(prikkFor(a("klar")), "ok");
  assert.equal(prikkFor(a("klar", { advarsler: [{ kode: "utloper-snart", melding: "" }] })), "rod");
  assert.equal(prikkFor(a("trenger-tilsyn")), "rod");
  assert.equal(prikkFor(a("ma-installeres")), "av");
  assert.equal(prikkFor(a("ikke-innlogget")), "av");
});

test("kildetekst: Leivs kopi eller din installasjon, med versjon", () => {
  assert.equal(kildetekst({ kilde: "leiv", sti: "/x", versjon: "2.1.326" }), "Leivs kopi · 2.1.326");
  assert.equal(kildetekst({ kilde: "egen", sti: "/x", versjon: "2.1.332" }), "Din installasjon · 2.1.332");
  assert.equal(kildetekst(undefined), "Ikke installert");
});

test("advarslene har de faste knappene", () => {
  assert.deepEqual(advarselknapp("api-nokkel-i-miljo"), { tekst: "Bruk nøkkelen i stedet", handling: "bruk-miljonokkel" });
  assert.equal(advarselknapp("annen-innlogging")?.handling, "logg-inn");
  assert.equal(advarselknapp("utloper-snart")?.tekst, "Logg inn");
  assert.equal(advarselknapp("trenger-git")?.tekst, "Installer Git");
  assert.equal(advarselknapp("gammel-versjon")?.handling, "oppdater");
  assert.equal(advarselknapp("egen-installasjon-virker-ikke"), null);
});

test("bekreftelsene ved utlogging sier at det gjelder hele maskinen", () => {
  assert.equal(BEKREFTELSER["claude-code"].tittel, "Logge ut av Claude Code?");
  assert.match(BEKREFTELSER["claude-code"].tekst, /hele maskinen/);
  assert.match(BEKREFTELSER["claude-code"].tekst, /terminalen/);
  assert.equal(BEKREFTELSER.codex.tittel, "Logge ut av Codex?");
  assert.match(BEKREFTELSER.codex.tekst, /terminalen og i redigeringsprogrammet på denne maskinen/);
  const f = fjernNokkelBekreftelse("Mistral");
  assert.equal(f.tittel, "Fjerne nøkkelen til Mistral?");
  assert.equal(f.tekst, "Modellene fra Mistral kan ikke brukes før du legger inn en ny.");
  // Er miljøvariabelen også satt, brukes den igjen når den lagrede nøkkelen er fjernet.
  const m = fjernNokkelBekreftelse("Anthropic API", "ANTHROPIC_API_KEY");
  assert.equal(m.tittel, "Fjerne nøkkelen til Anthropic API?");
  assert.equal(m.tekst, "Leiv bruker da nøkkelen i ANTHROPIC_API_KEY igjen.");
});

test("Kontoer tilbyr Endre også for en nøkkel fra miljøet, og Fjern sier at miljønøkkelen brukes igjen", () => {
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "ui/src/komponenter/Kontoer.tsx"), "utf8");
  // Endre vises for alle nøkler (også kilde «miljo»), Fjern bare for en lagret.
  assert.match(kilde, /\{tilbyder\?\.nokkel \? \(\s*<>[\s\S]*?Endre[\s\S]*?\{lagret && \(/);
  assert.match(kilde, /fjernNokkelBekreftelse\(navn, tilbyder\?\.nokkel\?\.ogsaIMiljo \? tilbyder\.miljovariabel : undefined\)/);
});

test("ingen tekst ber brukeren skrive i en terminal eller bruke npm", () => {
  const alle = JSON.stringify([k.KNAPPETEKSTER, TILSTANDSTEKST, HANDLINGSTEKST, k.INNLOGGINGSTEKST, k.INSTALLASJONSTEKST, BEKREFTELSER, FEILKORT]);
  assert.doesNotMatch(alle, /npm install|Fortsett med|Logg inn med Claude|claude auth|skriv .* i en terminal/i);
});

/* ---------- Kortet i samtalen ---------- */

test("kortet velger riktig knapp for hver feilkode", () => {
  const forventet: Record<string, [string, string]> = {
    "mappe-utilgjengelig": ["Velg en annen mappe", "bytt-mappe"],
    "ikke-innlogget": ["Koble til", "koble-til"],
    "ma-installeres": ["Koble til", "koble-til"],
    "trenger-tilsyn": ["Åpne Kontoer", "kontoer"],
    "konto-sperret": ["Åpne Kontoer", "kontoer"],
    betaling: ["Åpne Kontoer", "kontoer"],
    "grense-nadd": ["Prøv igjen", "prov-igjen"],
    "mangler-nokkel": ["Legg til nøkkel", "kontoer"],
    "nokkel-avvist": ["Endre nøkkel", "kontoer"],
    "lokal-nede": ["Prøv igjen", "prov-igjen"],
    // Ollama kjører, men er treg. «stoppet» vises ikke som kort, men som linjen «Stoppet» med «Prøv igjen».
    "lokal-treg": ["Prøv igjen", "prov-igjen"],
    stoppet: ["Prøv igjen", "prov-igjen"],
    // Et oppsett for Claude Code eller Codex når `abonnement` er av: til Innstillinger › KI-modeller.
    "abonnement-av": ["Velg en annen modell", "modeller"],
  };
  assert.deepEqual(Object.keys(FEILKORT).sort(), Object.keys(forventet).sort());
  for (const [kode, [knapp, handling]] of Object.entries(forventet)) {
    assert.deepEqual(FEILKORT[kode as keyof typeof FEILKORT], { knapp, handling }, kode);
  }
});

test("feilkode: bare kjente koder gir kort", () => {
  assert.equal(feilkode("ikke-innlogget"), "ikke-innlogget");
  assert.equal(feilkode("lokal-nede"), "lokal-nede");
  assert.equal(feilkode("lokal-treg"), "lokal-treg");
  assert.equal(feilkode("stoppet"), "stoppet");
  assert.equal(feilkode("noe-annet"), undefined);
  assert.equal(feilkode(undefined), undefined);
  assert.equal(feilkode("toString"), undefined);
});

test("lagretFeil: feilen fra en tur som feilet, lagret i økten", () => {
  assert.equal(lagretFeil({ meldinger: [] }), null);
  for (const feil of [
    { melding: "Leiv får ikke lese arbeidsmappen. Velg en annen arbeidsmappe og prøv igjen." },
    "Claude Code avsluttet med kode 1: Can't read the current directory (EPERM). Start Claude Code from a different directory.",
  ]) {
    assert.equal(lagretFeil({ feil })?.kode, "mappe-utilgjengelig");
  }
  assert.deepEqual(lagretFeil({ feil: { melding: "Claude Code er ikke logget inn.", kode: "ikke-innlogget", agent: "claude-code", tid: "x", modellId: "claude" } }), {
    melding: "Claude Code er ikke logget inn.",
    kode: "ikke-innlogget",
    agent: "claude-code",
    tilbyder: undefined,
  });
  assert.deepEqual(lagretFeil({ feil: { melding: "Mistral avviste nøkkelen.", kode: "nokkel-avvist", tilbyder: "mistral" } }), {
    melding: "Mistral avviste nøkkelen.",
    kode: "nokkel-avvist",
    agent: undefined,
    tilbyder: "mistral",
  });
  // Ollama nede: teksten fra serveren vises som den er, med «Prøv igjen».
  assert.deepEqual(lagretFeil({ feil: { melding: "Ollama svarer ikke på 127.0.0.1:11434. Start Ollama og prøv igjen.", kode: "lokal-nede", tilbyder: "ollama" } }), {
    melding: "Ollama svarer ikke på 127.0.0.1:11434. Start Ollama og prøv igjen.",
    kode: "lokal-nede",
    agent: undefined,
    tilbyder: "ollama",
  });
  // Ukjent kode: vanlig rød linje. Ukjent agent tas ikke med.
  assert.deepEqual(lagretFeil({ feil: { melding: "Tidsavbrudd", kode: "rart", agent: "x" } }), { melding: "Tidsavbrudd", kode: undefined, agent: undefined, tilbyder: undefined });
  assert.deepEqual(lagretFeil({ feil: "Noe gikk galt" }), { melding: "Noe gikk galt" });
  assert.equal(lagretFeil({ feil: { melding: "" } }), null);
  assert.equal(lagretFeil({ feil: 42 }), null);
});
