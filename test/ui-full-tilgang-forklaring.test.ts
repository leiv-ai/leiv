/** Bekreftelsen forklarer hvilke filer agenten kan endre, og hva skymodellen kan motta. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(REPO, fil), "utf8");
const tv = await import("../ui/src/komponenter/samtale/tilgangsvalg.ts");

test("merknaden forklarer mappevalget og hva skymodellen kan motta", () => {
  assert.match(tv.FULL_TILGANG_MERKNAD, /endre og slette filer i arbeidsmappen/);
  assert.match(tv.FULL_TILGANG_MERKNAD, /egen prosjektmappe/);
  assert.match(tv.FULL_TILGANG_MERKNAD, /skymodell/);
  assert.match(tv.TILGANGSFORKLARING.full, /arbeidsmappen/);
});

test("alle tre bekreftelsene viser merknaden etter listen", () => {
  for (const [fil, start] of [
    ["ui/src/komponenter/samtale/Komponist.tsx", "export function FullTilgangDialog"],
    ["ui/src/sider/Veiviser.tsx", "function FullTilgang("],
    ["ui/src/sider/Innstillinger.tsx", 'tittel="Full tilgang som standard?"'],
  ] as const) {
    const kilde = les(fil);
    const i = kilde.indexOf(start);
    assert.ok(i > 0, `${fil}: ${start}`);
    const dialog = kilde.slice(i, kilde.indexOf("</Modal>", i));
    assert.ok(dialog.includes("<li>Kjøre kommandoer</li>"), fil);
    const liste = dialog.indexOf("</ul>");
    const merknad = dialog.indexOf("{FULL_TILGANG_MERKNAD}");
    assert.ok(liste > 0 && merknad > liste, `${fil}: merknaden står under listen`);
  }
});
