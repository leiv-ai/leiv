/**
 * Sikkerheten i grensesnittet for figurer og HTML-sider.
 * Statisk over `ui/src` (kommentarer er fjernet først):
 * - `sandbox=` står bare i Visningsramme.tsx, og verdien er `RAMME_SANDBOX` (= "allow-scripts").
 * - Ingen `srcdoc`, og ingen ramme med `blob:` eller `data:`. Rammer står bare i Visningsramme.tsx og PDF-visningen.
 * - Ingen `allow-same-origin` og de andre sandkasseverdiene som slipper rammen ut, og ingen `allow`, `allowFullScreen`,
 *   `csp` eller `credentialless` på en ramme.
 * - Ingen `message`-lytter på `window` utenom den ene i Visningsramme.tsx, og den leser ikke `.data`.
 * - Rammen har `referrerPolicy="no-referrer"`, `title` og `data-ramme-id`, og `src` kommer fra `visAdresse`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROT = join(import.meta.dirname, "..");
const UI = join(ROT, "ui", "src");

function filer(mappe: string): string[] {
  return readdirSync(mappe).flatMap((n) => {
    const sti = join(mappe, n);
    if (statSync(sti).isDirectory()) return filer(sti);
    return /\.(ts|tsx)$/.test(n) ? [sti] : [];
  });
}

/** Koden uten kommentarer (blokkommentarer, linjekommentarer og {/* … *\/} i JSX). */
function utenKommentarer(kode: string): string {
  return kode
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[\s;{}(),])\/\/.*$/gm, "$1");
}

const KILDER = filer(UI).map((f) => ({ fil: relative(UI, f).replace(/\\/g, "/"), kode: utenKommentarer(readFileSync(f, "utf8")) }));
const RAMMEFIL = "visning/Visningsramme.tsx";
const ramme = KILDER.find((k) => k.fil === RAMMEFIL)!;

test("sandbox= står bare i Visningsramme.tsx, med RAMME_SANDBOX = \"allow-scripts\"", async () => {
  const med = KILDER.filter((k) => /\bsandbox\s*=/.test(k.kode)).map((k) => k.fil);
  assert.deepEqual(med, [RAMMEFIL]);
  assert.match(ramme.kode, /\bsandbox=\{RAMME_SANDBOX\}/);
  assert.equal((ramme.kode.match(/\bsandbox\s*=/g) ?? []).length, 1);
  const { RAMME_SANDBOX } = await import("../ui/src/visning/protokoll.ts");
  assert.equal(RAMME_SANDBOX, "allow-scripts");
});

test("ingen sandkasseverdi som slipper rammen ut, og ingen allow, allowFullScreen, csp eller credentialless", () => {
  const forbudt =
    /allow-(same-origin|popups|popups-to-escape-sandbox|forms|modals|downloads|top-navigation|top-navigation-by-user-activation|pointer-lock|presentation|orientation-lock|storage-access-by-user-activation)\b/;
  for (const k of KILDER) assert.doesNotMatch(k.kode, forbudt, k.fil);
  const iframe = /<iframe[\s\S]*?\/>/.exec(ramme.kode)?.[0] ?? "";
  assert.ok(iframe, "Visningsramme har en <iframe>");
  assert.doesNotMatch(iframe, /\b(allow|allowFullScreen|allowfullscreen|csp|credentialless)\s*=/);
  assert.match(iframe, /referrerPolicy="no-referrer"/);
  assert.match(iframe, /\btitle=\{/);
  assert.match(iframe, /data-ramme-id=\{/);
  assert.match(iframe, /\bsrc=\{url\}/);
  // url kommer bare fra visAdresse.
  assert.match(ramme.kode, /visAdresse\(status, info\.vis/);
});

test("ingen srcdoc, og ingen ramme med blob: eller data:. Rammer står bare i Visningsramme.tsx og PDF-visningen", () => {
  for (const k of KILDER) assert.doesNotMatch(k.kode, /\bsrc[dD]oc\b/, k.fil);
  const medRamme = KILDER.filter((k) => /<iframe\b/.test(k.kode)).map((k) => k.fil).sort();
  assert.deepEqual(medRamme, ["filvisning/panel/visninger/Pdf.tsx", RAMMEFIL].sort());
  for (const k of KILDER) {
    for (const m of k.kode.matchAll(/<iframe[\s\S]*?\/?>/g)) assert.doesNotMatch(m[0], /blob:|data:/, k.fil);
  }
});

test("den eneste message-lytteren på window står i Visningsramme.tsx, og den leser ikke .data", () => {
  const lyttere = KILDER.filter((k) => /window\.addEventListener\(\s*["']message["']/.test(k.kode) || /window\.onmessage\b/.test(k.kode) || /addEventListener\(\s*["']message["']/.test(k.kode)).map((k) => k.fil);
  assert.deepEqual(lyttere, [RAMMEFIL]);
  assert.equal((ramme.kode.match(/addEventListener\(\s*["']message["']/g) ?? []).length, 1);
  assert.match(ramme.kode, /window\.addEventListener\("message", vindusmelding\)/);
  const kropp = /function vindusmelding\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(ramme.kode)?.[1] ?? "";
  assert.ok(kropp.includes("e.source"), "sammenligner avsenderen");
  assert.doesNotMatch(kropp, /\.data\b/);
  // Workerens svar (vår egen kode) er det eneste hovedtråden leser .data fra.
  for (const m of ramme.kode.matchAll(/\.data\b/g)) {
    const foran = ramme.kode.slice(Math.max(0, m.index - 200), m.index);
    assert.match(foran, /w\.onmessage = \(e: MessageEvent\) => \{[\s\S]*$/, "bare i w.onmessage");
  }
});

test("til rammen sendes bare håndtrykket med porten, og til Workeren bare ny, fjern og tema", () => {
  const sendt = [...ramme.kode.matchAll(/\.postMessage\(([^)]*\))?/g)].map((m) => m[0]);
  const tilRammen = sendt.filter((s) => /"leiv-kanal"/.test(s));
  assert.equal(tilRammen.length, 1);
  assert.match(ramme.kode, /vindu\.postMessage\("leiv-kanal", "\*", \[kanal\.port2\]\)/);
  assert.equal((ramme.kode.match(/vindu\.postMessage\(/g) ?? []).length, 1, "ingen andre meldinger til rammen");
  for (const s of sendt.filter((x) => !/"leiv-kanal"/.test(x))) assert.match(s, /type: "(ny|fjern|tema)"/, s);
});

test("Leivs side bruker bare JSON.parse og tekst på innholdet i en figur (ingen eval, Function eller innerHTML i figurkoden)", () => {
  const figurkode = KILDER.filter((k) =>
    ["filvisning/figurklient.ts", "komponenter/samtale/svar/Figurkort.tsx", "filvisning/panel/visninger/Figur.tsx", RAMMEFIL, "visning/adresse.ts", "visning/budsjett.ts", "visning/fokusvakt.ts"].includes(k.fil),
  );
  assert.equal(figurkode.length, 7);
  for (const k of figurkode) {
    assert.doesNotMatch(k.kode, /\beval\(|new Function\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write|dangerouslySetInnerHTML/, k.fil);
  }
});
