/**
 * Dynamisk import av en absolutt sti må gå gjennom pathToFileURL. På Windows godtar ikke Node «D:\…» i import(),
 * og da stopper byggingen (se scripts/bygg-visning.mjs).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..");

function filer(mappe: string): string[] {
  return fs
    .readdirSync(path.join(REPO, mappe), { withFileTypes: true })
    .flatMap((d) => (d.isDirectory() ? filer(path.join(mappe, d.name)) : /\.(m?js|cjs|ts|mts)$/.test(d.name) ? [path.join(mappe, d.name)] : []));
}

test("import() av en sti bygget med path går gjennom pathToFileURL", () => {
  const feil: string[] = [];
  for (const fil of [...filer("scripts"), ...filer("app"), ...filer("src")]) {
    const tekst = fs.readFileSync(path.join(REPO, fil), "utf8");
    for (const [i, linje] of tekst.split("\n").entries()) {
      if (/\bimport\(\s*path\.(join|resolve)\(/.test(linje)) feil.push(`${fil}:${i + 1}`);
    }
  }
  assert.deepEqual(feil, []);
});
