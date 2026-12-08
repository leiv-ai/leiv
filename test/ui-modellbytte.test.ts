/**
 * Modellbytte i grensesnittet (ui/src/komponenter/samtale/byttevalg.ts), ren logikk:
 * - «Byttet til …» bruker navnet fra oppsettet modellvelgeren nettopp la til fra katalogen, aldri «Leiv» (Å6).
 * - Linjen under sier hva som følger med, og ber brukeren forklare sammenhengen når noe ikke følger med.
 * - «Bytte til sky?» spør også når samtalen bare har meldinger, med «Bytt uten samtalen».
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { byttelinje, byttelinjeViktig, navnVedBytte, skyspor } = await import("../ui/src/komponenter/samtale/byttevalg.ts");

test("«Byttet til …»: en modell som nettopp er lagt til fra katalogen, får navnet fra oppsettet, aldri «Leiv»", () => {
  const status = [{ id: "cc", navn: "Claude Sonnet 5.5 (abonnement)" }];
  const ny = { id: "k-chatgpt-abonnement-gpt-6-2-astra-1", navn: "GPT-6.2 Astra (abonnement)", type: "codex" as const };
  assert.equal(navnVedBytte(ny.id, { oppsett: ny }, status), "GPT-6.2 Astra (abonnement)");
  assert.equal(navnVedBytte("cc", undefined, status), "Claude Sonnet 5.5 (abonnement)");
  assert.equal(navnVedBytte("ukjent", undefined, status), "en annen modell");
  assert.equal(navnVedBytte(ny.id, { oppsett: { ...ny, id: "annen" } }, status), "en annen modell", "oppsettet gjelder bare sin egen modell");
  for (const [mid, valg] of [[ny.id, { oppsett: ny }], ["cc", undefined], ["ukjent", undefined]] as const) {
    assert.notEqual(navnVedBytte(mid, valg, status), "Leiv");
  }
});

test("linjen under «Byttet til …» for hver kombinasjon, med kort modellnavn", () => {
  const navn = "Claude Haiku 5.5 (abonnement)";
  assert.equal(byttelinje({ kontekst: "alt", navn }), "Samtalen så langt følger med.");
  assert.equal(byttelinje({ kontekst: "utdrag", navn }), "Samtalen følger med, men bare utdrag av filene som ble lest. Be Claude Haiku 5.5 lese dem på nytt ved behov.");
  // En modell uten verktøy kan ikke lese filene på nytt.
  assert.equal(
    byttelinje({ kontekst: "utdrag", navn: "NB Borealis 4B (lokal)", utenVerktoy: true }),
    "Samtalen følger med, men bare utdrag av filene som ble lest. Forklar sammenhengen hvis noe mangler.",
  );
  assert.equal(byttelinje({ kontekst: "siste", navn }), "Bare de siste meldingene følger med. Forklar sammenhengen hvis noe eldre er viktig.");
  assert.equal(byttelinje({ kontekst: "ingen", navn: "Qwen3 1.7B (lokal)" }), "Qwen3 1.7B ser ikke samtalen så langt. Forklar sammenhengen i neste melding.");
  assert.equal(byttelinje({ kontekst: "lokal", navn }), "Samtalen så langt blir på maskinen. Forklar sammenhengen i neste melding.");
  assert.equal(byttelinjeViktig({ kontekst: "alt", navn }), false);
  for (const k of ["utdrag", "siste", "ingen", "lokal"] as const) assert.equal(byttelinjeViktig({ kontekst: k, navn }), true, k);
});

test("«Bytte til sky?»: samtale med meldinger, tom samtale med vedlegg, og ingen spørsmål ellers", () => {
  const base = { fraLokal: true, tilLokal: false, harMeldinger: true, harVedlegg: false, mottaker: "Anthropic" };
  const tittel = "Bytte til sky?";
  assert.deepEqual(skyspor(base), { tittel, tekst: "Samtalen så langt sendes til Anthropic.", utenSamtalen: true });
  assert.match(skyspor({ ...base, harTilbakeholdte: true })!.tekst, /også meldinger du tidligere valgte å beholde på maskinen/);
  assert.doesNotMatch(skyspor(base)!.tekst, /tidligere valgte/);
  assert.deepEqual(skyspor({ ...base, harVedlegg: true }), { tittel, tekst: "Samtalen så langt sendes til Anthropic.", utenSamtalen: true });
  assert.deepEqual(skyspor({ ...base, harMeldinger: false, harVedlegg: true }), { tittel, tekst: "Vedleggene sendes til Anthropic.", utenSamtalen: false });
  assert.equal(skyspor({ ...base, harMeldinger: false }), null, "tom samtale uten vedlegg");
  assert.equal(skyspor({ ...base, fraLokal: false }), null, "sky til sky");
  assert.equal(skyspor({ ...base, tilLokal: true }), null, "til lokal");
});

test("modellvelgeren sender oppsettet og svaret videre, og samtalen sender svaret til serveren", async () => {
  const fs = await import("node:fs");
  const velger = fs.readFileSync(new URL("../ui/src/komponenter/samtale/ModellVelger.tsx", import.meta.url), "utf8");
  assert.match(velger, /if \(lokalTurPagar\) return settFeil\(VENT_MED_MODELLBYTTE\)/);
  assert.match(velger, /skyspor\(\{[^}]*harTilbakeholdte/);
  assert.match(velger, /oppsett = svar\.konfig\.modeller\.find\(\(x\) => x\.id === mid\)/);
  assert.match(velger, /void bytt\(m, "behold"\)/);
  assert.match(velger, /void bytt\(m, "send"\)/);
  assert.match(velger, />\s*Bytt uten samtalen\s*</);
  const samtale = fs.readFileSync(new URL("../ui/src/sider/Samtale.tsx", import.meta.url), "utf8");
  assert.match(samtale, /endreOkt\(\{ modellId: mid, samtalen: valg\?\.samtalen/);
  assert.match(samtale, /`Byttet til \$\{navnVedBytte\(mid, valg, k\.modeller\)\}`/);
  assert.ok(!/`Byttet til \$\{modellnavn\(mid\)\}`/.test(samtale), "reserven «Leiv» brukes ikke i linjen");
});
