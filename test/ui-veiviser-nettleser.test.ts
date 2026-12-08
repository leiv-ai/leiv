/**
 * Raden «Leivs nettleser» på Klar i veiviseren: bryteren som er på som standard, den dempede linjen (aria-describedby),
 * teksten når verken Chrome eller Edge er installert, «Lagt til» når koblingen finnes, og ingen rad fra eldre servere.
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

const { NETTLESERTEKSTER, nettleservalg } = await import("../ui/src/oppstart.ts");
const { Klar } = await import("../ui/src/sider/Veiviser.tsx");
const { NETTLESER_SPORSMAL, NETTLESER_MANGLER } = await import("../src/oppstart.ts");

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");

type Nettleser = Status["nettleser"];
function lagStatus(nettleser: Nettleser, leivsNettleser?: "lagt-til" | "hadde" | "av"): Status {
  return {
    versjon: "0.3.0",
    konfig: {
      oppsettFullfort: false,
      borealis: { aktiv: false, modell: "", ollamaUrl: "http://127.0.0.1:11434", avslatt: false },
      modeller: [],
      arbeidsmappe: "/tmp/leiv",
      tilgang: "spor-forst",
      malform: "bokmål",
      autoVask: false,
      agenter: { autoOppdater: true, claudeBrukMiljonokkel: false, miljonokler: false },
      modellkatalog: { offentligeOppslag: true, favoritter: [] },
      ...(leivsNettleser ? { leivsNettleser } : {}),
    },
    maskinvare: { plattform: "darwin", arkitektur: "arm64", minneGB: 16, gpuMinneGB: 0, appleSilicon: true, ledigDiskGB: 100 },
    anbefaling: { niva: "4b", forklaring: "", krav: "" },
    borealisKrav: { "27b": { nedlastingGB: 17, minneGB: 24, diskGB: 19 }, "4b": { nedlastingGB: 3.3, minneGB: 6, diskGB: 5 } },
    borealis: { ollama: true, installert: false },
    ollama: { tilgjengelig: true, url: "http://127.0.0.1:11434", instruks: { manuelt: "", lenke: "" } },
    clier: { claude: { finnes: false }, codex: { finnes: false } },
    modellforslag: [],
    lovdata: { lastetNed: false },
    hjemmemappe: "/tmp",
    ...(nettleser ? { nettleser } : {}),
  } as Status;
}

type KlarProps = Parameters<typeof Klar>[0];
const lov = { tilstand: "ferdig", feil: "", lastNed: async () => {} } as unknown as KlarProps["lov"];
const borealis = {
  modus: "valg", variant: "4b", settVariant: () => {}, andel: 0, bytes: null, statusTekst: "", feil: "", logg: "", ollamaKjorer: false, bytterModell: false,
  brukModell: async () => true, installer: async () => {}, installerOllama: async () => {}, avsla: async () => true, slaPa: async () => true,
  nullstillFeil: () => {}, avbryt: () => {}, avbrutt: false, autoVask: false, endreAutoVask: () => {},
} as unknown as KlarProps["borealis"];
const klar = (status: Status, nettleser?: KlarProps["nettleser"]) =>
  renderToStaticMarkup(React.createElement(Klar, { lov, ferdig: () => {}, status, borealis, nettleser, tilKi: () => {}, tilBorealis: () => {}, omMegTom: false })).replace(
    /<!-- -->/g,
    "",
  );

test("tekstene: navnet, én linje forklaring og de andre tilstandene", () => {
  assert.equal(NETTLESERTEKSTER.navn, "Leivs nettleser");
  assert.equal(NETTLESERTEKSTER.forklaring, "Agenten kan lese og bruke nettsider. Den spør før den åpner et nytt nettsted.");
  assert.ok(!NETTLESERTEKSTER.forklaring.includes("\n"));
  assert.equal(NETTLESERTEKSTER.mangler, "Leiv trenger Google Chrome eller Microsoft Edge for nettleseren.");
  assert.equal(NETTLESERTEKSTER.lagtTil, "Lagt til");
  assert.equal(NETTLESERTEKSTER.ikkeLagtTil, "Du kan legge den til under Koblinger.");
  assert.equal(NETTLESER_SPORSMAL, "Skal agenten kunne lese og bruke nettsider i Leivs nettleser?");
  assert.equal(NETTLESER_MANGLER, "Leiv fant ikke Google Chrome eller Microsoft Edge. Installer en av dem for å bruke Leivs nettleser.");
});

test("nettleservalg for alle tilstandene", () => {
  const s = (n: Nettleser, v?: "lagt-til" | "hadde" | "av") => nettleservalg(lagStatus(n, v));
  assert.deepEqual(s(undefined), { type: "skjult" });
  assert.deepEqual(s({ installert: "chrome", kobling: false }), { type: "bryter", pa: true });
  assert.deepEqual(s({ installert: "msedge", kobling: false }, "av"), { type: "bryter", pa: false });
  assert.deepEqual(s({ installert: "chrome", kobling: true }), { type: "lagt-til" });
  assert.deepEqual(s({ installert: null, kobling: true }, "hadde"), { type: "lagt-til" });
  assert.deepEqual(s({ installert: "chrome", kobling: false }, "lagt-til"), { type: "ikke-lagt-til" });
  assert.deepEqual(s({ installert: "chrome", kobling: false }, "hadde"), { type: "ikke-lagt-til" });
  assert.deepEqual(s({ installert: null, kobling: false }), { type: "mangler" });
  assert.deepEqual(s({ installert: null, kobling: false }, "av"), { type: "mangler" });
});

test("Klar: bryteren er på, med synlig etikett og den dempede linjen som beskrivelse", () => {
  const html = klar(lagStatus({ installert: "chrome", kobling: false }));
  const bryter = html.match(/<button[^>]*role="switch"[^>]*>/)?.[0];
  assert.ok(bryter, html);
  assert.match(bryter, /type="button"/);
  assert.match(bryter, /aria-checked="true"/);
  assert.match(bryter, new RegExp(`aria-label="${NETTLESERTEKSTER.navn}"`));
  const id = bryter.match(/ id="([^"]+)"/)?.[1];
  const beskrevet = bryter.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(id && beskrevet);
  assert.ok(html.includes(`<label for="${id}">${NETTLESERTEKSTER.navn}</label>`));
  assert.ok(html.includes(`<small id="${beskrevet}">${NETTLESERTEKSTER.forklaring}</small>`));
  // Raden står etter Arbeidsmappe og før Lovverket.
  assert.ok(html.indexOf("Arbeidsmappe") < html.indexOf("vv-nettleser"));
  assert.ok(html.indexOf("vv-nettleser") < html.indexOf("Lovverket"));
});

test("Klar: av når konfigurasjonen sier av, og verdien som lagres vises med en gang", () => {
  assert.match(klar(lagStatus({ installert: "chrome", kobling: false }, "av")), /role="switch"[^>]*aria-checked="false"/);
  assert.match(klar(lagStatus({ installert: "chrome", kobling: false }), { vist: false, feil: "", endre: async () => {} }), /role="switch"[^>]*aria-checked="false"/);
  assert.match(klar(lagStatus({ installert: "chrome", kobling: false }, "av"), { vist: true, feil: "", endre: async () => {} }), /role="switch"[^>]*aria-checked="true"/);
  // En feil fra serveren står under listen.
  assert.match(klar(lagStatus({ installert: "chrome", kobling: false }), { vist: undefined, feil: "Kunne ikke lagre.", endre: async () => {} }), /<p class="vv-feil" role="alert">Kunne ikke lagre\.<\/p>/);
});

test("Klar: uten Chrome og Edge står teksten uten bryter", () => {
  const html = klar(lagStatus({ installert: null, kobling: false }));
  assert.ok(html.includes(NETTLESERTEKSTER.mangler));
  assert.ok(!html.includes('role="switch"'));
});

test("Klar: «Lagt til» når koblingen finnes, og lenken til Koblinger når den er slettet", () => {
  const lagt = klar(lagStatus({ installert: "chrome", kobling: true }, "lagt-til"));
  assert.match(lagt, /<span class="vv-ok"><svg[^]*?<\/svg> Lagt til<\/span>/);
  assert.ok(!lagt.includes('role="switch"'));
  const slettet = klar(lagStatus({ installert: "chrome", kobling: false }, "lagt-til"));
  assert.ok(slettet.includes(NETTLESERTEKSTER.ikkeLagtTil));
  assert.ok(!slettet.includes('role="switch"'));
});

test("Klar: ingen rad fra en eldre server uten «nettleser» i statusen", () => {
  const html = klar(lagStatus(undefined));
  assert.ok(!html.includes(NETTLESERTEKSTER.navn));
  assert.ok(!html.includes("vv-nettleser"));
});

test("kilden: bryteren lagrer leivsNettleser, og CLI-veiviseren spør med Ja som standard", () => {
  assert.match(les("ui/src/sider/Veiviser.tsx"), /api\.send\("\/konfig", \{ leivsNettleser: v \? null : "av" \}\)/);
  const cli = les("src/oppstart.ts");
  assert.match(cli, /const ja = await sporJaNei\(rl, NETTLESER_SPORSMAL\);/);
  assert.match(cli, /if \(!ja\) x\.leivsNettleser = "av";/);
  // Bryteren synes på himmelen, der --primar er hvit.
  assert.match(les("ui/src/stiler/veiviser.css"), /\.vv-nettleser \.bryter\[aria-checked="true"\] \{ background: #7dffbe; \}/);
});
