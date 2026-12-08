/**
 * Typene for filvisningen finnes i to kopier: src/filvisning/typer.ts (serveren) og ui/src/filvisning/typer.ts
 * (grensesnittet, som kompileres for seg). De skal være like fra linjen «Felles typer» og ut.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MERKE = "/* ---- Felles typer ---- */";

const felles = (fil: string) => {
  const tekst = fs.readFileSync(path.join(REPO, fil), "utf8").replace(/\r\n/g, "\n");
  const start = tekst.indexOf(MERKE);
  assert.ok(start >= 0, `${fil} mangler linjen ${MERKE}`);
  return tekst.slice(start);
};

test("typene for filvisningen er like på serveren og i grensesnittet", () => {
  const server = felles("src/filvisning/typer.ts");
  assert.ok(server.length > 1000);
  assert.equal(felles("ui/src/filvisning/typer.ts"), server);
});

test("serveren eksporterer alle de felles typene", () => {
  const server = felles("src/filvisning/typer.ts");
  for (const navn of [
    "Visning",
    "Filfeilkode",
    "Filinfo",
    "Filfeil",
    "Oppslagssvar",
    "TurFil",
    "Sidebilde",
    "Forhandsvisning",
    "Forhandsvisningsfeil",
    "Forhandsvisningshendelse",
    "Lysbildetekst",
    "Disposisjon",
    "Mappeinnhold",
    "Filvisningsstatus",
    "Apnehandling",
  ]) {
    assert.match(server, new RegExp(`export (type|interface) ${navn}\\b`), `mangler ${navn}`);
  }
});
