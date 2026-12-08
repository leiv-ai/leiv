/**
 * Parameternavn i ferdighetene og kursene skal finnes i verktøyskjemaene (restene fra kvalitetsrunden, punkt 7).
 * Det som sjekkes: `navn: "verdi"` i kode (f.eks. `stil: "klarspråk"`) og nøklene i ```json-blokker. Har parameteren en
 * fast liste med verdier (enum), må verdien også stå i listen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const { VERKTOY } = await import("../src/agent/verktoy.ts");

const rot = path.resolve(import.meta.dirname, "..");

/** Alle parametre i Leivs verktøy, med lovlige verdier når skjemaet har en enum. */
function parametre(): Map<string, Set<string> | null> {
  const ut = new Map<string, Set<string> | null>();
  for (const v of VERKTOY) {
    for (const [navn, def] of Object.entries(v.skjema.properties as Record<string, { enum?: string[] }>)) {
      const forrige = ut.get(navn);
      if (!def.enum || forrige === null) ut.set(navn, null);
      else ut.set(navn, new Set([...(forrige ?? []), ...def.enum]));
    }
  }
  return ut;
}

/** Avvikene i én tekst. Plassholdere som «<avsnittet>» godtas som verdi. */
function avvik(tekst: string, kjente: Map<string, Set<string> | null>): string[] {
  const feil: string[] = [];
  const sjekk = (navn: string, verdi: unknown, hvor: string) => {
    if (!kjente.has(navn)) return feil.push(`ukjent parameter «${navn}» (${hvor})`);
    const lovlige = kjente.get(navn);
    if (lovlige && typeof verdi === "string" && !/^<.*>$/.test(verdi) && !lovlige.has(verdi)) {
      feil.push(`«${navn}» kan ikke være «${verdi}» (lovlig: ${[...lovlige].join(", ")}; ${hvor})`);
    }
  };
  for (const m of tekst.matchAll(/`([a-zæøå_]+): "([^"`]*)"`/g)) sjekk(m[1]!, m[2], `\`${m[0].slice(1, -1)}\``);
  for (const blokk of tekst.matchAll(/```json\n([\s\S]*?)```/g)) {
    let data: unknown;
    try {
      data = JSON.parse(blokk[1]!);
    } catch {
      feil.push(`ugyldig JSON: ${blokk[1]!.trim().slice(0, 60)}`);
      continue;
    }
    for (const objekt of Array.isArray(data) ? data : [data]) {
      if (objekt && typeof objekt === "object") for (const [k, v] of Object.entries(objekt)) sjekk(k, v, "json-blokk");
    }
  }
  return feil;
}

function innholdsfiler(): string[] {
  const ferdigheter = fs
    .readdirSync(path.join(rot, "ferdigheter"))
    .map((d) => path.join(rot, "ferdigheter", d, "SKILL.md"))
    .filter((f) => fs.existsSync(f));
  const kurs = fs
    .readdirSync(path.join(rot, "kurs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => path.join(rot, "kurs", f));
  return [...ferdigheter, ...kurs];
}

test("kontrollen finner ukjente parameternavn og ugyldige verdier", () => {
  const kjente = parametre();
  assert.ok(kjente.has("mal") && kjente.has("stil") && kjente.has("tekst"), "sprakvask har mal, stil og tekst");
  assert.deepEqual(avvik('Kall `sprakvask` med `mal: "nynorsk"` og `stil: "formell"`.', kjente), []);
  assert.deepEqual(avvik('```json\n{ "tekst": "<avsnittet>", "mal": "bokmål" }\n```', kjente), []);
  assert.equal(avvik('Bruk `mål: "nynorsk"`.', kjente).length, 1, "«mål» står ikke i skjemaet (det er bare et alias)");
  assert.equal(avvik('Bruk `maalform: "nynorsk"`.', kjente).length, 1);
  assert.equal(avvik('Bruk `stil: "muntlig"`.', kjente).length, 1);
  assert.equal(avvik('```json\n{ "tekst": "x", "spraak": "nb" }\n```', kjente).length, 1);
});

test("ferdighetene og kursene bruker bare parametre som finnes i verktøyskjemaene", () => {
  const kjente = parametre();
  const filer = innholdsfiler();
  assert.ok(filer.length >= 16, `fant ${filer.length} filer`);
  const feil = filer.flatMap((f) => avvik(fs.readFileSync(f, "utf8"), kjente).map((a) => `${path.relative(rot, f)}: ${a}`));
  assert.deepEqual(feil, []);
});
