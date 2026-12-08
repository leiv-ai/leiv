/**
 * Fokus etter et svar på et godkjenningskort med tastaturet: fokus går til selve kortet som venter, ikke til «Tillat» på
 * det. Ellers godkjenner et Enter til det neste kortet før det er lest. Gjelder kommandokortene (Logg.tsx), «Sende til sky?»
 * (Personvernkort.tsx) og linjen med forslag om full tilgang. Uten DOM: små etterligninger av elementene.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { nesteVentendeKort, fokuserKort } = await import("../ui/src/komponenter/samtale/kortfokus.ts");

/** Et kort med en «Tillat»-knapp. `fokus` samler hva som fikk fokus. */
function lagKort(navn: string, fokus: string[], valg: { tabindex?: boolean; besvart?: boolean } = {}) {
  const attributter = new Map<string, string>(valg.tabindex ? [["tabindex", "-1"]] : []);
  const kort = {
    navn,
    tabIndex: valg.tabindex ? -1 : 0,
    hasAttribute: (a: string) => attributter.has(a),
    focus: () => fokus.push(`kort:${navn}`),
    contains: (el: unknown) => el === knapp || el === kort,
  };
  const knapp = {
    disabled: Boolean(valg.besvart),
    closest: (s: string) => (s === ".logg-godkjenning" ? kort : null),
    focus: () => fokus.push(`tillat:${navn}`),
  };
  return { kort, knapp };
}

function lagRot(kortene: ReturnType<typeof lagKort>[]) {
  return {
    querySelectorAll: (s: string) => {
      assert.equal(s, ".logg-godkjenning .logg-tillat");
      return kortene.map((k) => k.knapp);
    },
  } as unknown as ParentNode;
}

test("neste kort som venter, er selve kortet, ikke «Tillat»", () => {
  const fokus: string[] = [];
  const forste = lagKort("første", fokus);
  const andre = lagKort("andre", fokus);
  const neste = nesteVentendeKort(lagRot([forste, andre]), forste.kort as unknown as Element);
  assert.equal(neste, andre.kort as unknown as HTMLElement);
  fokuserKort(neste!);
  assert.deepEqual(fokus, ["kort:andre"]);
  // Kortet uten tabIndex (som «Sende til sky?» før) får -1, så fokus ikke havner på siden.
  assert.equal(andre.kort.tabIndex, -1);
});

test("et besvart kort hoppes over, og uten kort som venter blir det null", () => {
  const fokus: string[] = [];
  const forste = lagKort("første", fokus);
  const besvart = lagKort("besvart", fokus, { besvart: true });
  assert.equal(nesteVentendeKort(lagRot([forste, besvart]), forste.kort as unknown as Element), null);
  assert.equal(nesteVentendeKort(lagRot([])), null);
  const tredje = lagKort("tredje", fokus, { tabindex: true });
  assert.equal(nesteVentendeKort(lagRot([forste, besvart, tredje]), forste.kort as unknown as Element), tredje.kort as unknown as HTMLElement);
});

test("kortene og forslagslinjen gir aldri «Tillat» fokus etter et svar", () => {
  const logg = fs.readFileSync(new URL("../ui/src/komponenter/samtale/Logg.tsx", import.meta.url), "utf8");
  const personvern = fs.readFileSync(new URL("../ui/src/komponenter/samtale/Personvernkort.tsx", import.meta.url), "utf8");
  for (const [navn, kode] of [["Logg.tsx", logg], ["Personvernkort.tsx", personvern]] as const) {
    assert.ok(!/neste\.focus\(\)/.test(kode), `${navn}: fokus til «Tillat» på neste kort`);
    assert.ok(!/querySelector<HTMLButtonElement>\("\.logg-godkjenning \.logg-tillat:not\(:disabled\)"\)/.test(kode), `${navn}: forslagslinjen gir «Tillat» fokus`);
    assert.match(kode, /fokuserKort\(neste\)/, navn);
  }
  // «Sende til sky?» kan få fokus selv.
  assert.match(personvern, /className="logg-godkjenning logg-personvern"[^>]*tabIndex=\{-1\}/);
});
