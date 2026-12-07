/**
 * Grensesnittet med og uten Claude Code og Codex (byggeinnstillingen, `status.abonnement`):
 * - av (standard, offentlige utgaver): ingen valg for Claude Code eller Codex i veiviseren, Kontoer,
 *   modellvelgeren eller Planlagt. API-nøkler, OpenRouter og lokal modell er hovedvalgene, med lenker til nøkkelsidene.
 *   Et lagret oppsett for Claude Code eller Codex vises med en forklaring og kan fjernes.
 * - på (private testbygg): valgene er der som før.
 * Gjengitt med renderToStaticMarkup, uten DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Modelloppsett, Status } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { abonnementTillatt, abonnementAvFor } = await import("../ui/src/api.ts");
const { Kitrinn } = await import("../ui/src/sider/Veiviser.tsx");
const { Kontoer } = await import("../ui/src/komponenter/Kontoer.tsx");
const { ModellOppsett, ABONNEMENT_AV_GRUPPE } = await import("../ui/src/komponenter/ModellOppsett.tsx");
const { modellinfo, ABONNEMENT_IKKE_MED } = await import("../ui/src/komponenter/samtale/ModellVelger.tsx");
const { modellTilgjengelig } = await import("../ui/src/planlagt-api.ts");
const { FEILKORT, KNAPPETEKSTER } = await import("../ui/src/kontoer.ts");
const { NOKKELTEKSTER, NOKKELLENKER, NOKKELSIDER, NOKKELTILBYDERE, LOKALTEKSTER, TEKSTER, tilbyderFor } = await import("../ui/src/oppstart.ts");
const { Nokkelinfo } = await import("../ui/src/komponenter/Nokkelinfo.tsx");
const { miljonoklerForklaring } = await import("../ui/src/komponenter/Kontoer.tsx");
const REPO = path.resolve(import.meta.dirname, "..");
const serverside = await import("../src/bygginnstillinger.ts");

const GAMMEL: Modelloppsett = { id: "claude-abonnement", navn: "Claude (abonnement)", type: "claude-code", tilbyder: "claude-abonnement" };

function lagStatus(abonnement: boolean | undefined, modeller: Modelloppsett[] = []): Status {
  return {
    versjon: "0.3.0",
    ...(abonnement === undefined ? {} : { abonnement }),
    konfig: {
      versjon: 1,
      oppsettFullfort: true,
      borealis: { aktiv: false, modell: "", ollamaUrl: "http://127.0.0.1:11434", avslatt: false },
      modeller,
      arbeidsmappe: "/tmp/leiv",
      tilgang: "spor-forst",
      malform: "bokmål",
      autoVask: false,
      agenter: { autoOppdater: true, claudeBrukMiljonokkel: false, miljonokler: false },
      modellkatalog: { offentligeOppslag: true, favoritter: [] },
    },
    maskinvare: { plattform: "darwin", arkitektur: "arm64", minneGB: 16, gpuMinneGB: 0, appleSilicon: true, ledigDiskGB: 100 },
    anbefaling: { niva: "4b", forklaring: "", krav: "" },
    borealisKrav: { "27b": { nedlastingGB: 17, minneGB: 24, diskGB: 19 }, "4b": { nedlastingGB: 3.3, minneGB: 6, diskGB: 5 } },
    borealis: { ollama: false, installert: false },
    ollama: { tilgjengelig: false, url: "http://127.0.0.1:11434", instruks: { manuelt: "", lenke: "" } },
    clier: { claude: { finnes: true }, codex: { finnes: true } },
    modellforslag: [],
    lovdata: { lastetNed: false },
    hjemmemappe: "/tmp",
  } as Status;
}

const ingenting = async () => {};
const agentoppsett = { agent: undefined, arbeider: false, feil: "", kjor: ingenting, avbryt: () => {}, oppdater: ingenting };
const ren = (html: string) => html.replace(/<!-- -->/g, "");

function kitrinn(status: Status): string {
  return ren(
    renderToStaticMarkup(
      React.createElement(Kitrinn, {
        status,
        oppdater: ingenting,
        katalog: { katalog: null, feil: false, hent: ingenting },
        claude: agentoppsett,
        codex: agentoppsett,
        leggTilAgent: ingenting,
        abonnement: abonnementTillatt(status),
      }),
    ),
  );
}

test("standarden er av: status uten feltet, eller med false, gir ingen abonnement", () => {
  assert.equal(abonnementTillatt(undefined), false);
  assert.equal(abonnementTillatt(null), false);
  assert.equal(abonnementTillatt(lagStatus(undefined)), false);
  assert.equal(abonnementTillatt(lagStatus(false)), false);
  assert.equal(abonnementTillatt(lagStatus(true)), true);
});

test("av: veiviseren har API-nøkler, OpenRouter og lokal modell som hovedvalg, med lenker og forklaring", () => {
  const html = kitrinn(lagStatus(false));
  assert.doesNotMatch(html, /abonnement/i);
  assert.ok(!html.includes(KNAPPETEKSTER.claude.tekst) && !html.includes(KNAPPETEKSTER.chatgpt.tekst));
  assert.ok(!html.includes(KNAPPETEKSTER.andre.tekst), "API-nøklene ligger ikke gjemt under «Andre valg»");
  assert.ok(html.includes(NOKKELTEKSTER.forklaring));
  assert.ok(html.includes(NOKKELTEKSTER.anbefaling), "en kort anbefaling over kortene");
  assert.ok(html.includes(KNAPPETEKSTER.lokal.tekst));
  assert.ok(html.includes(KNAPPETEKSTER.lokal.under));
  // Gemini står i listen over API-nøkler, med navnet «Google Gemini», og ikke som et eget hovedkort.
  assert.ok(!html.includes(KNAPPETEKSTER.gemini.tekst));
  assert.ok(html.includes(`<strong>${NOKKELTEKSTER.gemini}</strong>`));
  assert.ok(html.includes(TEKSTER.geminiKort));
  assert.ok(html.includes(`aria-label="${NOKKELTEKSTER.nokler}"`));
  for (const t of NOKKELTILBYDERE) {
    assert.ok(html.includes(`href="${NOKKELSIDER[t]}"`), t);
    assert.ok(html.includes(NOKKELLENKER[t]), t);
  }
  assert.ok(html.includes(TEKSTER.egetEndepunkt));
  assert.ok(html.includes(NOKKELTEKSTER.merknad));
});

test("lokal modell er gratis og privat, og det står i veiviseren, på kortet og i modellvelgeren", () => {
  assert.match(NOKKELTEKSTER.forklaring, /En lokal modell er gratis og privat: Teksten blir på maskinen din\./);
  assert.match(LOKALTEKSTER.modeller, /^En lokal modell er gratis og privat: Teksten blir på maskinen din\. Den krever en maskin med nok minne/);
  assert.match(LOKALTEKSTER.valg, /gratis/);
  assert.match(LOKALTEKSTER.hjelp, /^Ollama er gratis\. Installer programmet, last ned en modell i Ollama og trykk «Sjekk igjen»\.$/);
  assert.equal(KNAPPETEKSTER.lokal.under, "Gratis og privat – kjører på maskinen din");
  assert.equal(LOKALTEKSTER.gruppe, "Gratis, teksten blir på maskinen");
  const veiviser = fs.readFileSync(path.join(REPO, "ui", "src", "sider", "Veiviser.tsx"), "utf8");
  assert.ok(veiviser.includes("{LOKALTEKSTER.modeller}") && veiviser.includes("{LOKALTEKSTER.valg}") && veiviser.includes("{LOKALTEKSTER.hjelp}"));
  assert.ok(fs.readFileSync(path.join(REPO, "ui", "src", "komponenter", "samtale", "ModellVelger.tsx"), "utf8").includes('d.id === "lokal" && <span className="mv-deltittel-under">{LOKALTEKSTER.gruppe}</span>'));
});

test("«Om API-nøkler»: betaling, bruksgrense, abonnement er ikke API, trinnene og OpenRouter", () => {
  const html = ren(renderToStaticMarkup(React.createElement(Nokkelinfo)));
  assert.ok(html.includes(NOKKELTEKSTER.pris) && html.includes(NOKKELTEKSTER.info));
  assert.match(NOKKELTEKSTER.pris, /betalingskort eller kjøper kreditt før nøkkelen virker/);
  assert.match(NOKKELTEKSTER.pris, /bruksgrense/);
  assert.match(NOKKELTEKSTER.pris, /Et ChatGPT- eller Claude-abonnement gir ikke en API-nøkkel, så API-bruk betales for seg\./);
  assert.match(NOKKELTEKSTER.info, /Anthropic, OpenAI, Google, Mistral eller OpenRouter/);
  assert.deepEqual(NOKKELTEKSTER.trinn, ["Logg inn hos leverandøren.", "Legg inn betaling.", "Lag en nøkkel og kopier den.", "Lim den inn her."]);
  assert.equal((html.match(/<li>/g) ?? []).length, 4);
  // Popoveren åpnes over knappen i veiviseren, så den ikke dekker «Senere» og «Fortsett».
  assert.match(fs.readFileSync(path.join(REPO, "ui", "src", "stiler", "veiviser.css"), "utf8"), /\.vv-ki-under \.info-boble \{ top: auto; bottom: calc\(100% \+ 6px\);/);
});

test("på: veiviseren viser abonnementene som før", () => {
  const html = kitrinn(lagStatus(true));
  assert.ok(html.includes(KNAPPETEKSTER.claude.tekst));
  assert.ok(html.includes(KNAPPETEKSTER.chatgpt.tekst));
  assert.ok(html.includes(KNAPPETEKSTER.andre.tekst));
  assert.ok(!html.includes(NOKKELTEKSTER.forklaring));
});

test("tekstene for offentlige utgaver nevner ikke abonnement, og sier at bruken er på brukerens egen konto", () => {
  for (const [navn, t] of Object.entries(NOKKELTEKSTER)) {
    // Bare pristeksten nevner abonnement: at det ikke gir en API-nøkkel (en vanlig misforståelse).
    const tekst = navn === "pris" ? String(t).replace("Et ChatGPT- eller Claude-abonnement gir ikke en API-nøkkel", "") : String(t);
    assert.doesNotMatch(tekst, /abonnement/i, navn);
  }
  for (const [navn, t] of Object.entries(LOKALTEKSTER)) assert.doesNotMatch(t, /abonnement/i, navn);
  assert.match(NOKKELTEKSTER.forklaring, /betaler per bruk/);
  assert.match(NOKKELTEKSTER.forklaring, /din egen konto, etter leverandørens vilkår/);
  assert.match(NOKKELTEKSTER.api, /Anthropic, OpenAI, Google Gemini eller Mistral/);
  assert.match(NOKKELTEKSTER.api, /OpenRouter/);
  assert.equal(NOKKELSIDER.anthropic, "https://platform.claude.com/settings/keys");
  assert.equal(NOKKELSIDER.openai, "https://platform.openai.com/api-keys");
  assert.equal(NOKKELSIDER.gemini, "https://aistudio.google.com/apikey");
  assert.equal(NOKKELSIDER.mistral, "https://console.mistral.ai/api-keys");
});

test("av: Innstillinger › Kontoer viser bare API-nøklene; på: Claude og ChatGPT som før", () => {
  const vis = (s: Status) => ren(renderToStaticMarkup(React.createElement(Kontoer, { status: s, oppdater: ingenting })));
  const av = vis(lagStatus(false));
  for (const tekst of [KNAPPETEKSTER.claude.under, KNAPPETEKSTER.chatgpt.under, "Hold Claude Code og Codex oppdatert", "Logg inn"]) {
    assert.ok(!av.includes(tekst), tekst);
  }
  assert.ok(av.includes(NOKKELTEKSTER.forklaring));
  assert.ok(av.includes('<a href="#/innstillinger/modeller">Innstillinger › KI-modeller</a>'), "lenke til lokale modeller");
  assert.ok(av.includes("Anthropic API") && av.includes("OpenAI API") && av.includes("Mistral") && av.includes("OpenRouter"));
  // Gemini står under «API-nøkler» med samme navn som i veiviseren.
  assert.ok(av.indexOf(NOKKELTEKSTER.gemini) > av.indexOf(">API-nøkler<"), "Gemini under API-nøkler");
  assert.ok(av.includes('aria-label="Om API-nøkler"'));
  assert.doesNotMatch(miljonoklerForklaring(false), /Claude Code|Codex/);
  assert.match(miljonoklerForklaring(true), /kommandoer, Claude Code og Codex/);
  assert.ok(av.includes(miljonoklerForklaring(false)));
  const pa = vis(lagStatus(true));
  assert.ok(pa.includes(KNAPPETEKSTER.claude.under));
  assert.ok(pa.includes(KNAPPETEKSTER.chatgpt.under));
  assert.ok(pa.includes("Hold Claude Code og Codex oppdatert"));
  assert.ok(!pa.includes(NOKKELTEKSTER.forklaring));
});

test("av: et lagret oppsett for Claude Code eller Codex står i Innstillinger › KI-modeller med forklaring og «Fjern»", () => {
  const vis = (s: Status) => ren(renderToStaticMarkup(React.createElement(ModellOppsett, { status: s, oppdater: ingenting })));
  const av = vis(lagStatus(false, [GAMMEL]));
  assert.ok(av.includes(ABONNEMENT_AV_GRUPPE));
  assert.ok(av.includes("Claude-abonnementet"));
  assert.ok(av.includes(`aria-label="Fjern ${GAMMEL.navn}"`), "modellen kan fjernes");
  assert.ok(!av.includes(`Bruk ${GAMMEL.navn} som standard`), "kan ikke bli standard");
  assert.match(av, /class="mo-rad virker-ikke"/);
  // «Fjern» vises uten musepeking for sperrede rader.
  assert.match(av, /class="knapp tekst ikonknapp liten" data-fjern="claude-abonnement"/);
  // Var den lagret som standard, står den ikke som «Standard».
  const standard = vis({ ...lagStatus(false, [GAMMEL]), konfig: { ...lagStatus(false, [GAMMEL]).konfig, standardModell: GAMMEL.id } });
  assert.ok(standard.includes("Ikke med i denne utgaven"));
  assert.ok(!standard.includes(">Standard<"));
  const standardPa = vis({ ...lagStatus(true, [GAMMEL]), konfig: { ...lagStatus(true, [GAMMEL]).konfig, standardModell: GAMMEL.id } });
  assert.ok(standardPa.includes(">Standard<"));
  const pa = vis(lagStatus(true, [GAMMEL]));
  assert.ok(!pa.includes(ABONNEMENT_AV_GRUPPE));
  assert.ok(pa.includes(`Bruk ${GAMMEL.navn} som standard`));
});

test("av: modellvelgeren og Planlagt viser abonnementsoppsettet som ikke tilgjengelig", () => {
  const av = modellinfo(GAMMEL, lagStatus(false, [GAMMEL]));
  assert.equal(av.tilgjengelig, false);
  assert.equal(av.under, ABONNEMENT_IKKE_MED);
  assert.equal(modellinfo(GAMMEL, lagStatus(true, [GAMMEL])).tilgjengelig, true);
  assert.equal(modellTilgjengelig(GAMMEL, lagStatus(false)), false);
  assert.equal(modellTilgjengelig({ ...GAMMEL, type: "codex" }, lagStatus(false)), false);
  assert.equal(modellTilgjengelig(GAMMEL, lagStatus(true)), true);
});

test("feilkortet for «abonnement-av» går til KI-modeller, og meldingen er den samme som på serveren", () => {
  assert.deepEqual(FEILKORT["abonnement-av"], { knapp: "Velg en annen modell", handling: "modeller" });
  assert.equal(abonnementAvFor(GAMMEL), serverside.abonnementAvFor(GAMMEL));
  assert.equal(abonnementAvFor({ ...GAMMEL, type: "codex", navn: "ChatGPT (abonnement)" }), serverside.abonnementAvFor({ type: "codex", navn: "ChatGPT (abonnement)" }));
});

test("av: tom modelliste i KI-modeller viser forklaringen og «Legg til modell» som hovedknapp", () => {
  const vis = (s: Status) => ren(renderToStaticMarkup(React.createElement(ModellOppsett, { status: s, oppdater: ingenting })));
  const tom = vis(lagStatus(false));
  assert.ok(tom.includes(NOKKELTEKSTER.forklaring));
  assert.match(tom, /<button type="button" class="knapp primar liten">.*Legg til modell<\/button>/);
  assert.ok(!vis(lagStatus(true)).includes(NOKKELTEKSTER.forklaring));
  assert.match(vis(lagStatus(false, [{ id: "a", navn: "A", type: "anthropic", tilbyder: "anthropic" }])), /class="knapp tekst liten mo-legg-til"/);
});

test("feilkortet: uten abonnement viser en lagret «Koble til» «Velg en annen modell», og meldingen om abonnement vises hel", () => {
  const k = fs.readFileSync(path.join(REPO, "ui", "src", "sider", "Samtale.tsx"), "utf8");
  assert.match(k, /FEILKORT\[kode\]\.handling === "koble-til" && feil\.agent && !abonnement \? FEILKORT\["abonnement-av"\]/);
  assert.match(k, /\{kode === "abonnement-av" \? feil\.melding : kortFeil\(feil\.melding\)\}/);
  assert.match(k, /useAgentoppsett\(agent, \{ aktiv: abonnement \}\)/);
  assert.equal((k.match(/abonnement=\{abonnementTillatt\(status\)\}/g) ?? []).length, 2);
  // Verktøytipset på modellknappen lover ikke oppsett når grunnen er abonnement.
  const v = fs.readFileSync(path.join(REPO, "ui", "src", "komponenter", "samtale", "ModellVelger.tsx"), "utf8");
  assert.ok(v.includes('gjeldende.under === ABONNEMENT_IKKE_MED ? " – velg en annen modell" : " – velg for å sette opp"'));
});

test("grensesnittet knytter Claude Code og Codex til abonnementet, uansett «tilbyder» i konfig", () => {
  assert.equal(tilbyderFor({ ...GAMMEL, tilbyder: "anthropic" }), "claude-abonnement");
  assert.equal(tilbyderFor({ ...GAMMEL, type: "codex", tilbyder: "openai" }), "chatgpt-abonnement");
});
