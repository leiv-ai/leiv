/**
 * Raden «Python for Leiv» på Klar i veiviseren: bryteren er på som standard, den dempede linjen med størrelsen
 * (aria-describedby), «Installert» og «Laster ned» med prosent, og ingen rad fra eldre servere eller der Leiv ikke tilbyr
 * Python. Gjengitt med renderToStaticMarkup, uten DOM. CLI-veiviseren (src/oppstart.ts) spør om det samme.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Pythonstatus, Status } from "../ui/src/api.ts";

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { PYTHONTEKSTER, pythonvalg } = await import("../ui/src/python.ts");
const { Klar } = await import("../ui/src/sider/Veiviser.tsx");
const { pythonSporsmal } = await import("../src/oppstart.ts");

const ikkeInstallert: Pythonstatus = {
  tilgjengelig: true, tilstand: "ingen", installert: null, nedlastingMB: 76, diskMB: 300, installerer: null, feil: null,
};

function lagStatus(python?: Pythonstatus, leivsPython?: "ja" | "nei"): Status {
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
      ...(leivsPython ? { leivsPython } : {}),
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
    ...(python ? { python } : {}),
  } as Status;
}

type KlarProps = Parameters<typeof Klar>[0];
const lov = { tilstand: "ferdig", feil: "", lastNed: async () => {} } as unknown as KlarProps["lov"];
const borealis = {
  modus: "valg", variant: "4b", settVariant: () => {}, andel: 0, bytes: null, statusTekst: "", feil: "", logg: "", ollamaKjorer: false, bytterModell: false,
  brukModell: async () => true, installer: async () => {}, installerOllama: async () => {}, avsla: async () => true, slaPa: async () => true,
  nullstillFeil: () => {}, avbryt: () => {}, avbrutt: false, autoVask: false, endreAutoVask: () => {},
} as unknown as KlarProps["borealis"];
const klar = (status: Status, python?: KlarProps["python"]) =>
  renderToStaticMarkup(React.createElement(Klar, { lov, ferdig: () => {}, status, borealis, python, tilKi: () => {}, tilBorealis: () => {}, omMegTom: false })).replace(
    /<!-- -->/g,
    "",
  );
const rad = (html: string) => html.match(/<li class="vv-rad vv-python"[\s\S]*?<\/li>/)?.[0];

test("tekstene: navnet og én linje forklaring med størrelsen", () => {
  assert.equal(PYTHONTEKSTER.navn, "Python for Leiv");
  assert.equal(
    PYTHONTEKSTER.forklaring(76),
    "Agentene kan skrive og kjøre små programmer, for eksempel for tabeller og figurer. Leiv laster ned cirka 76 MB.",
  );
  assert.ok(!PYTHONTEKSTER.forklaring(76).includes("\n"));
});

test("bryteren er på som standard, med forklaringen som beskrivelse", () => {
  const html = rad(klar(lagStatus(ikkeInstallert)));
  assert.ok(html, "raden mangler");
  assert.match(html, /role="switch"/);
  assert.match(html, /aria-checked="true"/);
  const id = html.match(/<small id="([^"]+)">/)?.[1];
  assert.ok(id);
  assert.ok(html.includes(`aria-describedby="${id}"`));
  assert.ok(html.includes(PYTHONTEKSTER.forklaring(76)));
  assert.ok(html.includes("cirka 76 MB"));
  assert.ok(html.includes(`<label for=`));
});

test("bryteren er av når brukeren har sagt nei", () => {
  const html = rad(klar(lagStatus(ikkeInstallert, "nei")))!;
  assert.match(html, /aria-checked="false"/);
  // Det brukeren ser mens lagringen pågår, vinner over det som er lagret.
  const pa = rad(klar(lagStatus(ikkeInstallert, "nei"), { vist: true, feil: "", endre: async () => {} }))!;
  assert.match(pa, /aria-checked="true"/);
});

test("installert og nedlasting i bakgrunnen", () => {
  const installert = rad(klar(lagStatus({ ...ikkeInstallert, tilstand: "leiv", installert: { versjon: "3.13.18", pakker: {} } })))!;
  assert.ok(installert.includes("Installert"));
  assert.ok(!installert.includes('role="switch"'));
  const laster = rad(klar(lagStatus({ ...ikkeInstallert, installerer: { steg: "laster-ned", andel: 0.42, tekst: "" } })))!;
  assert.ok(laster.includes("Laster ned · 42 %"));
  assert.ok(!laster.includes('role="switch"'));
});

test("ingen rad fra eldre servere eller der Leiv ikke tilbyr Python", () => {
  assert.equal(rad(klar(lagStatus())), undefined);
  assert.equal(rad(klar(lagStatus({ ...ikkeInstallert, tilgjengelig: false, tilstand: "ikke-aktuelt" }))), undefined);
  assert.deepEqual(pythonvalg({ konfig: {} }), { type: "skjult" });
});

test("feilen fra lagringen vises", () => {
  const html = klar(lagStatus(ikkeInstallert), { vist: undefined, feil: "Leiv fikk ikke lagret valget.", endre: async () => {} });
  assert.ok(html.includes('role="alert">Leiv fikk ikke lagret valget.'));
});

test("CLI-veiviseren spør om det samme", () => {
  assert.equal(pythonSporsmal(76), "Skal Leiv installere Python med vanlige pakker, slik at agentene kan kjøre små programmer (cirka 76 MB)?");
});

test("kilden: bryteren lagrer leivsPython, og raden har samme farge som nettleseren", () => {
  const les = (fil: string) => fs.readFileSync(path.join(path.resolve(import.meta.dirname, ".."), fil), "utf8");
  assert.match(les("ui/src/sider/Veiviser.tsx"), /api\.send\("\/konfig", \{ leivsPython: v \? "ja" : "nei" \}\)/);
  assert.match(les("ui/src/stiler/veiviser.css"), /\.vv-python \.bryter\[aria-checked="true"\] \{ background: #7dffbe; \}/);
});
