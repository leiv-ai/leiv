/**
 * Bryteren «Vask svar automatisk med NB Borealis» i Borealis-trinnet i veiviseren: når den står, at den er en
 * tilgjengelig bryter med synlig etikett og forklaring, når Leiv slår den på av seg selv, og linjen på Klar.
 * Gjengitt med renderToStaticMarkup, uten DOM. CLI-veiviseren (src/oppstart.ts) spør om det samme.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Status } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { AUTOVASKTEKSTER, visAutoVask, skalSlaPaAutoVask } = await import("../ui/src/oppstart.ts");
const { Borealistrinn, Klar } = await import("../ui/src/sider/Veiviser.tsx");
const { Bryter } = await import("../ui/src/komponenter/Felles.tsx");
const { AUTOVASK_SPORSMAL } = await import("../src/oppstart.ts");

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
const MODELL = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";

function lagStatus(valg: { installert: boolean; aktiv: boolean; autoVask?: boolean; avslatt?: boolean }): Status {
  return {
    versjon: "0.3.0",
    konfig: {
      oppsettFullfort: false,
      borealis: { aktiv: valg.aktiv, modell: valg.installert ? MODELL : "", ollamaUrl: "http://127.0.0.1:11434", avslatt: valg.avslatt ?? false },
      modeller: [],
      arbeidsmappe: "/tmp/leiv",
      tilgang: "spor-forst",
      malform: "bokmål",
      autoVask: valg.autoVask ?? false,
      agenter: { autoOppdater: true, claudeBrukMiljonokkel: false, miljonokler: false },
      modellkatalog: { offentligeOppslag: true, favoritter: [] },
    },
    maskinvare: { plattform: "darwin", arkitektur: "arm64", minneGB: 16, gpuMinneGB: 0, appleSilicon: true, ledigDiskGB: 100 },
    anbefaling: { niva: "4b", forklaring: "", krav: "" },
    borealisKrav: { "27b": { nedlastingGB: 17, minneGB: 24, diskGB: 19 }, "4b": { nedlastingGB: 3.3, minneGB: 6, diskGB: 5 } },
    borealis: valg.installert
      ? { ollama: true, installert: true, modell: MODELL, varianter: { "4b": MODELL } }
      : { ollama: true, installert: false },
    ollama: { tilgjengelig: true, url: "http://127.0.0.1:11434", instruks: { manuelt: "", lenke: "" } },
    clier: { claude: { finnes: false }, codex: { finnes: false } },
    modellforslag: [],
    lovdata: { lastetNed: false },
    hjemmemappe: "/tmp",
  } as Status;
}

const ingenting = async () => true;
type B = Parameters<typeof Borealistrinn>[0]["b"];
function lagB(modus: B["modus"], autoVask: boolean, endreAutoVask: (v: boolean) => void = () => {}): B {
  return {
    modus, variant: "4b", settVariant: () => {}, andel: 0.4, bytes: null, statusTekst: "", feil: "", logg: "", ollamaKjorer: false, bytterModell: false,
    brukModell: ingenting, installer: async () => {}, installerOllama: async () => {}, avsla: ingenting, slaPa: ingenting, nullstillFeil: () => {},
    avbryt: () => {}, avbrutt: false, autoVask, endreAutoVask,
  };
}
const ren = (html: string) => html.replace(/<!-- -->/g, "");
const trinn = (status: Status, b: B) => ren(renderToStaticMarkup(React.createElement(Borealistrinn, { status, b, neste: () => {} })));

test("tekstene: navnet, én linje forklaring og linjen på Klar", () => {
  assert.equal(AUTOVASKTEKSTER.navn, "Vask svar automatisk med NB Borealis");
  assert.equal(AUTOVASKTEKSTER.forklaring, "Når Leiv er ferdig, lager NB Borealis en språkvasket versjon av svaret i tillegg.");
  assert.ok(!AUTOVASKTEKSTER.forklaring.includes("\n"));
  assert.equal(AUTOVASKTEKSTER.klar, "automatisk språkvask");
  assert.equal(AUTOVASK_SPORSMAL, "Skal NB Borealis språkvaske Leivs svar automatisk?");
});

test("bryteren står mens Borealis lastes ned og når den er klar, ellers ikke", () => {
  const klar = lagStatus({ installert: true, aktiv: true });
  const ikkeInstallert = lagStatus({ installert: false, aktiv: false });
  assert.equal(visAutoVask("laster", ikkeInstallert), true);
  assert.equal(visAutoVask("ferdig", klar), true);
  assert.equal(visAutoVask("valg", ikkeInstallert), false);
  assert.equal(visAutoVask("ollama", ikkeInstallert), false);
  assert.equal(visAutoVask("avslatt", lagStatus({ installert: true, aktiv: false, avslatt: true })), false);
  // Installert, men ikke slått på ennå: ikke før «NB Borealis er klar».
  assert.equal(visAutoVask("ferdig", lagStatus({ installert: true, aktiv: false })), false);
});

test("Leiv slår den på når brukeren velger å installere Borealis, men ikke over et eget valg eller ved bytte av størrelse", () => {
  assert.equal(skalSlaPaAutoVask({ installertFraFor: false, autoVask: false, valgtSelv: false }), true);
  assert.equal(skalSlaPaAutoVask({ installertFraFor: false, autoVask: false, valgtSelv: true }), false);
  assert.equal(skalSlaPaAutoVask({ installertFraFor: false, autoVask: true, valgtSelv: false }), false);
  assert.equal(skalSlaPaAutoVask({ installertFraFor: true, autoVask: false, valgtSelv: false }), false);
});

test("klar: bryteren med synlig etikett, forklaring (aria-describedby) og riktig tilstand", () => {
  const html = trinn(lagStatus({ installert: true, aktiv: true }), lagB("ferdig", true));
  assert.match(html, /<h1[^>]*>NB Borealis er klar<\/h1>/);
  const bryter = html.match(/<button[^>]*role="switch"[^>]*>/)?.[0];
  assert.ok(bryter, "bryteren er en knapp med role=switch, som tastaturet når");
  assert.match(bryter, /type="button"/);
  assert.match(bryter, /aria-checked="true"/);
  assert.match(bryter, new RegExp(`aria-label="${AUTOVASKTEKSTER.navn}"`));
  const id = bryter.match(/ id="([^"]+)"/)?.[1];
  const beskrevet = bryter.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(id && beskrevet);
  // Etiketten peker på bryteren, så et klikk på teksten slår den av og på.
  assert.ok(html.includes(`<label for="${id}">${AUTOVASKTEKSTER.navn}</label>`));
  assert.ok(html.includes(`id="${beskrevet}">${AUTOVASKTEKSTER.forklaring}</span>`));
  // Står etter størrelsene, i en rad som dem.
  assert.ok(html.indexOf('aria-label="Modellstørrelse"') < html.indexOf("vv-autovask"));
  assert.match(html, /class="in-rad vv-autovask"/);
});

test("under nedlastingen står bryteren under fremdriften, og av når konfigurasjonen sier av", () => {
  const html = trinn(lagStatus({ installert: false, aktiv: false }), lagB("laster", false));
  assert.ok(html.includes("Laster ned NB Borealis"));
  assert.match(html, /role="switch"[^>]*aria-checked="false"/);
  assert.ok(html.indexOf("vv-fremdrift") < html.indexOf("vv-autovask"));
});

test("uten Borealis står ingen bryter: valget, «Hoppet over» og maskiner uten nok minne er som før", () => {
  for (const [status, b] of [
    [lagStatus({ installert: false, aktiv: false }), lagB("valg", false)],
    [lagStatus({ installert: false, aktiv: false, avslatt: true }), lagB("avslatt", false)],
    [lagStatus({ installert: true, aktiv: false, avslatt: true }), lagB("avslatt", false)],
  ] as const) {
    const html = trinn(status, b);
    assert.ok(!html.includes(AUTOVASKTEKSTER.navn), html);
    assert.ok(!html.includes('role="switch"'));
  }
  const ingen = lagStatus({ installert: false, aktiv: false });
  ingen.anbefaling = { niva: "ingen", forklaring: "Maskinen har for lite minne.", krav: "" };
  assert.ok(!trinn(ingen, lagB("valg", false)).includes(AUTOVASKTEKSTER.navn));
});

test("Bryter: beskrevetAv blir aria-describedby, og uten den står ingen", () => {
  const med = renderToStaticMarkup(React.createElement(Bryter, { pa: false, endre: () => {}, etikett: "Test", beskrevetAv: "x-forklaring" }));
  assert.match(med, /aria-describedby="x-forklaring"/);
  const uten = renderToStaticMarkup(React.createElement(Bryter, { pa: false, endre: () => {}, etikett: "Test" }));
  assert.doesNotMatch(uten, /aria-describedby/);
});

test("Klar: «automatisk språkvask» etter modellnavnet når bryteren er på", () => {
  const lov = { tilstand: "ferdig", feil: "", lastNed: async () => {} } as unknown as Parameters<typeof Klar>[0]["lov"];
  const klar = (status: Status, b: B) =>
    ren(renderToStaticMarkup(React.createElement(Klar, { lov, ferdig: () => {}, status, borealis: b, tilKi: () => {}, tilBorealis: () => {}, omMegTom: false })));
  const pa = klar(lagStatus({ installert: true, aktiv: true, autoVask: true }), lagB("ferdig", true));
  assert.ok(pa.includes(`borealis-4b-gguf:Q4_K_M · ${AUTOVASKTEKSTER.klar}`), pa);
  const av = klar(lagStatus({ installert: true, aktiv: true }), lagB("ferdig", false));
  assert.ok(av.includes("borealis-4b-gguf:Q4_K_M</small>"));
  assert.ok(!av.includes(AUTOVASKTEKSTER.klar));
  // Ikke installert: som før.
  assert.ok(klar(lagStatus({ installert: false, aktiv: false }), lagB("valg", true)).includes("Ikke installert</small>"));
});

test("kilden: lagrer autoVask som Innstillinger, slår den på ved installasjon og av igjen når nedlastingen ikke blir ferdig", () => {
  const v = les("ui/src/sider/Veiviser.tsx");
  assert.match(v, /api\.send\("\/konfig", \{ autoVask: v \}\)/);
  assert.match(v, /skalSlaPaAutoVask\(\{ installertFraFor: status\.borealis\.installert, autoVask, valgtSelv: autoVaskValgtSelv\.current \}\)/);
  // Avbrutt, feil fra serveren, stoppet strøm og unntak: tre steder i try og ett i catch.
  assert.equal(v.match(/angreAutoVask\(\);/g)?.length, 4);
  // Innstillinger har fortsatt sin egen bryter for det samme feltet.
  assert.match(les("ui/src/sider/Innstillinger.tsx"), /<Bryter pa=\{k\.autoVask\} endre=\{\(v\) => lagre\(\{ autoVask: v \}\)\}/);
  // Standarden på serveren er fortsatt av. Den slås på bare når brukeren velger Borealis.
  assert.match(les("src/konfig.ts"), /autoVask: false,/);
  // CLI-veiviseren spør etter nedlastingen og lagrer svaret.
  const cli = les("src/oppstart.ts");
  assert.match(cli, /sporJaNei\(rl, AUTOVASK_SPORSMAL\)/);
  assert.match(cli, /k\.autoVask = autoVask;/);
  // Bryteren synes på himmelen, der --primar er hvit.
  assert.match(les("ui/src/stiler/veiviser.css"), /\.vv-autovask \.bryter\[aria-checked="true"\] \{ background: #7dffbe; \}/);
});
