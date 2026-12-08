/**
 * Innstillinger › Python: status, Installer, Avbryt og Fjern, feil og avbrudd, og linjen om at Python bare finnes for Mac.
 * Gjengitt med renderToStaticMarkup, uten DOM og uten server.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Pythonstatus } from "../ui/src/api.ts";
import type { Pythoninstallasjon } from "../ui/src/python.ts";

(globalThis as Record<string, unknown>).React = React;

// Felles importerer logoen med «?raw» (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const { Pythonrader } = await import("../ui/src/komponenter/PythonInnstillinger.tsx");
const { PYTHONTEKSTER, pythonvisning } = await import("../ui/src/python.ts");

const grunn: Pythonstatus = { tilgjengelig: true, tilstand: "ingen", installert: null, nedlastingMB: 77, diskMB: 300, installerer: null, feil: null };
const inst = (endring: Partial<Pythoninstallasjon> = {}): Pythoninstallasjon => ({
  pagar: null, feil: "", avbrutt: false, fjerner: false, installer: async () => {}, avbryt: async () => {}, fjern: async () => {}, ...endring,
});
const vis = (python: Pythonstatus | undefined, i = inst()) => renderToStaticMarkup(React.createElement(Pythonrader, { python, inst: i })).replace(/<!-- -->/g, "");

test("ikke installert: anbefaling, størrelse og Installer", () => {
  const html = vis(grunn);
  assert.ok(html.includes(PYTHONTEKSTER.anbefaling));
  assert.ok(html.includes("Cirka 77 MB."));
  assert.ok(html.includes(">Installer</button>"));
  assert.ok(!html.includes(">Fjern<"));
  assert.ok(html.includes(`title="${PYTHONTEKSTER.kilde}"`));
});

test("installert: versjon, pakker og Fjern", () => {
  const html = vis({ ...grunn, tilstand: "leiv", installert: { versjon: "3.13.18", pakker: { numpy: "2.3.5" } } });
  assert.ok(html.includes("Python 3.13.18 med numpy, pandas, matplotlib, openpyxl, python-docx og python-pptx."));
  assert.ok(html.includes(">Fjern</button>"));
  assert.ok(!html.includes(">Installer<"));
  assert.ok(vis({ ...grunn, installert: { versjon: "3.13.18", pakker: {} } }, inst({ fjerner: true })).includes("disabled"));
});

test("en ny versjon fra en ny Leiv: Oppdater ved siden av Fjern, med størrelsen", () => {
  const html = vis({ ...grunn, tilstand: "leiv", installert: { versjon: "3.13.18", pakker: {} }, oppdatering: true });
  assert.ok(html.includes(PYTHONTEKSTER.oppdatering(77)));
  assert.ok(html.includes("Det finnes en ny versjon med oppdaterte pakker. Cirka 77 MB."));
  assert.ok(html.includes(">Oppdater</button>"));
  assert.ok(html.includes(">Fjern</button>"));
  assert.ok(html.indexOf(">Oppdater<") < html.indexOf(">Fjern<"));
  // Uten ny versjon, og fra eldre servere uten feltet: ingen Oppdater.
  assert.ok(!vis({ ...grunn, installert: { versjon: "3.13.18", pakker: {} }, oppdatering: false }).includes(">Oppdater<"));
  assert.ok(!vis({ ...grunn, installert: { versjon: "3.13.18", pakker: {} } }).includes(">Oppdater<"));
});

test("installerer: fremdrift med prosent og Avbryt, også når serveren installerer", () => {
  const lokal = vis(grunn, inst({ pagar: { andel: 0.5, tekst: "Laster ned Python" } }));
  assert.ok(lokal.includes('role="progressbar"'));
  assert.ok(lokal.includes('aria-valuenow="50"'));
  assert.ok(lokal.includes("50 %"));
  assert.ok(lokal.includes(">Avbryt</button>"));
  assert.ok(!lokal.includes(">Installer<"));
  const server = vis({ ...grunn, installerer: { steg: "installerer", andel: 0.8, tekst: "" } });
  assert.ok(server.includes("80 %"));
});

test("feil og avbrudd", () => {
  const feil = vis(grunn, inst({ feil: "Leiv fikk ikke lastet ned Python. Sjekk nettforbindelsen og prøv igjen." }));
  assert.ok(feil.includes('role="alert">Leiv fikk ikke lastet ned Python. Sjekk nettforbindelsen og prøv igjen.'));
  const avbrutt = vis(grunn, inst({ avbrutt: true }));
  assert.ok(avbrutt.includes("Installasjonen ble avbrutt. Ingenting ble endret."));
});

test("bare Mac, og ingenting fra eldre servere", () => {
  assert.ok(vis({ ...grunn, tilgjengelig: false, tilstand: "ikke-aktuelt" }).includes("Python for Leiv finnes foreløpig bare for Mac."));
  assert.equal(vis(undefined), "");
  assert.deepEqual(pythonvisning(undefined), { type: "skjult" });
});
