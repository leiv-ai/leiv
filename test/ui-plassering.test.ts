/**
 * Plasseringen av ⓘ-bobler (ui/src/plassering.ts): en boble som går ut over kanten, flyttes inn igjen –
 * aldri forbi venstre kant – slik at hele teksten er synlig på smal skjerm.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { vannrettForskyvning, KANTMARG } = await import("../ui/src/plassering.ts");

const vindu = (bredde: number) => ({ venstre: KANTMARG, hoyre: bredde - KANTMARG });

test("boble som får plass, flyttes ikke", () => {
  assert.equal(vannrettForskyvning({ left: 40, right: 352 }, vindu(390)), 0);
});

test("boble som går ut på høyre side, flyttes inn til margen (målingen fra Koblinger: r=437 ved 390 px)", () => {
  const dx = vannrettForskyvning({ left: 125, right: 437 }, vindu(390));
  assert.equal(437 + dx, 390 - KANTMARG);
  assert.ok(125 + dx >= KANTMARG);
});

test("boble som er bredere enn plassen, legges inntil venstre marg", () => {
  const dx = vannrettForskyvning({ left: 100, right: 500 }, vindu(390));
  assert.equal(100 + dx, KANTMARG);
});

test("boble som går ut på venstre side, flyttes til høyre", () => {
  assert.equal(vannrettForskyvning({ left: -20, right: 200 }, vindu(390)), KANTMARG + 20);
});

test("grensen fra en beholder som klipper (f.eks. en dialog), brukes på samme måte", () => {
  const dialog = { venstre: 420, hoyre: 1020 };
  assert.equal(vannrettForskyvning({ left: 900, right: 1220 }, dialog), -200);
});
