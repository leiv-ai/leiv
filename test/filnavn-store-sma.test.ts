/**
 * macOS og Windows skiller vanligvis ikke store og små bokstaver i filnavn. Står `Landskap.tsx` og `landskap.ts` i samme
 * mappe, kan `import "./Landskap"` gi feil fil der, og `tsc` stopper med TS1149. Linux skiller dem,
 * så feilen synes ikke i CI. Testen ser etter filer i samme mappe som bare skiller seg i store og små bokstaver, også
 * når filendelsen er ulik blant endelsene en import kan utelate.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rot = path.resolve(import.meta.dirname, "..");
const MAPPER = ["src", "ui/src", "app", "scripts", "test", "kurs", "ferdigheter", "docs"];
const HOPP = new Set(["node_modules", "dist", "ut", ".git", "__pycache__"]);
/** Endelser en import kan utelate. To filer med samme stamme og hver sin av disse kolliderer på samme måte. */
const MODUL = /\.(tsx?|mts|cts|jsx?|mjs|cjs|json)$/i;

function* mapper(mappe: string): Generator<string> {
  yield mappe;
  for (const d of fs.readdirSync(mappe, { withFileTypes: true })) {
    if (d.isDirectory() && !HOPP.has(d.name)) yield* mapper(path.join(mappe, d.name));
  }
}

test("ingen filer i samme mappe skiller seg bare i store og små bokstaver (macOS og Windows)", () => {
  const funn: string[] = [];
  for (const start of MAPPER) {
    const full = path.join(rot, start);
    if (!fs.existsSync(full)) continue;
    for (const mappe of mapper(full)) {
      // Nøkkel: navnet med små bokstaver. Verdi: navnet slik det står. Både hele navnet og stammen uten modulendelse
      // («./Landskap» kan bli Landskap.tsx eller landskap.ts). Samme stamme med samme bokstaver (a.ts og a.json) er greit.
      const sett = new Map<string, { navn: string; stamme: string }>();
      // Bare filer: en mappe «kurs» ved siden av «Kurs.tsx» går bra, fordi import prøver filene før mappen.
      for (const navn of fs.readdirSync(mappe, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name)) {
        for (const stamme of new Set([navn, MODUL.test(navn) ? navn.replace(MODUL, "") : navn])) {
          const forrige = sett.get(stamme.toLowerCase());
          if (forrige && forrige.stamme !== stamme) funn.push(`${path.relative(rot, mappe)}: ${forrige.navn} og ${navn}`);
          else if (!forrige) sett.set(stamme.toLowerCase(), { navn, stamme });
        }
      }
    }
  }
  assert.deepEqual(funn, [], `Gi den ene fila et annet navn:\n${funn.join("\n")}`);
});
