/**
 * Datoen i «Gjelder fra» i BRUKERVILKAR.md og VILKAR_VERSJON i src/vilkar.ts skal være den samme. Endres innholdet i
 * vilkårene, må begge endres, så brukerne blir bedt om å godta dem på nytt.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { VILKAR_VERSJON } from "../src/vilkar.ts";

const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

test("«Gjelder fra» i brukervilkårene er samme dato som versjonen", () => {
  const tekst = fs.readFileSync(path.join(import.meta.dirname, "..", "BRUKERVILKAR.md"), "utf8");
  const m = /^Gjelder fra (\d{1,2})\. ([a-zæøå]+) (\d{4})\.$/m.exec(tekst);
  assert.ok(m, "fant ikke «Gjelder fra <dato>.»");
  const maned = MANEDER.indexOf(m[2]!) + 1;
  assert.ok(maned > 0, `ukjent måned: ${m[2]}`);
  const dato = `${m[3]}-${String(maned).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  assert.equal(dato, VILKAR_VERSJON);
});
