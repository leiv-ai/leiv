/**
 * Filene som kan publiseres skal være uten interne spor fra utviklingen (scripts/offentlig/interne-spor.mjs): ID-er fra gjennomganger,
 * ord fra arbeidsprosessen og stier fra maskinene det er utviklet på. Mønstrene og unntakene testes i
 * interne-spor-monstre.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

const V = (await import("../scripts/offentlig/interne-spor.mjs")) as {
  sok: (valg: { rot: string }) => { funn: { fil: string; linje: number; kategori: string; treff: string }[] };
};

test("ingen interne spor i filene som kan publiseres", () => {
  const { funn } = V.sok({ rot: path.resolve(import.meta.dirname, "..") });
  assert.deepEqual(
    // Det private overleveringsmaterialet beholdes i arbeidsrepoet og utelates av publiseringsskriptet.
    funn.filter((f) => !f.fil.startsWith("overlevering/")).map((f) => `${f.fil}:${f.linje} ${f.kategori} «${f.treff}»`),
    [],
    "Skriv kommentaren, testnavnet eller teksten om så den beskriver hva koden gjør, uten ID-er og ord fra arbeidsprosessen.",
  );
});
