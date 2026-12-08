/**
 * Sammendraget av en planlagt kjøring (under «Siste kjøringer» og i varselet) er første avsnitt med vanlig tekst, høyst
 * rundt 200 tegn. Tabeller, kodeblokker og overskrifter blir ikke til en ordrekke.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { sammendragstekst, MAKS_SAMMENDRAG } = await import("../src/planlegger/sammendrag.ts");

test("en tabell tidlig i svaret: sammendraget er avsnittet med vanlig tekst", () => {
  const svar = [
    "## Svar på nabovarselet",
    "",
    "| Fra | Tema | Forslag i brevet |",
    "|---|---|---|",
    "| Per Hansen, Storgata 14 | Skygge på uteplassen | Vis til plan- og bygningsloven § 29-4. |",
    "| Kari Nordmann | Innsyn | Avslå |",
    "",
    "Jeg har laget et utkast til svar på begge merknadene og lagret det i svar.md.",
    "",
    "Si fra hvis noe skal endres.",
  ].join("\n");
  assert.equal(sammendragstekst(svar), "Jeg har laget et utkast til svar på begge merknadene og lagret det i svar.md.");
});

test("tabeller uten | i kantene, kodeblokker, overskrifter og skillelinjer hoppes over", () => {
  const svar = [
    "Oversikt",
    "========",
    "",
    "Tema | Forslag",
    "--- | :---:",
    "Skygge | Avslå",
    "",
    "```bash",
    "ls -la",
    "",
    "echo hei",
    "```",
    "",
    "---",
    "",
    "Rapporten er **lagret** i [rapport.md](rapport.md), og `tre` filer er ryddet.",
  ].join("\n");
  assert.equal(sammendragstekst(svar), "Rapporten er lagret i rapport.md, og tre filer er ryddet.");
  // En kodeblokk som ikke er lukket, tar resten av svaret.
  assert.equal(sammendragstekst("Ferdig.\n\n```\n| a | b |\n"), "Ferdig.");
  assert.equal(sammendragstekst("~~~\nkode\n~~~\nEtter koden."), "Etter koden.");
});

test("første avsnitt, med listen etter når det slutter med kolon", () => {
  assert.equal(sammendragstekst("Første avsnitt.\nFortsatt første.\n\nAndre avsnitt."), "Første avsnitt. Fortsatt første.");
  assert.equal(sammendragstekst("Dette fant jeg:\n\n- tre nye e-poster\n- ett møte i morgen\n\nResten er som før."), "Dette fant jeg: tre nye e-poster; ett møte i morgen");
  assert.equal(sammendragstekst("> Sitat fra brevet.\n\nMitt svar."), "Sitat fra brevet.");
  assert.equal(sammendragstekst("1. Les brevet.\n2. Svar innen fredag."), "Les brevet. Svar innen fredag.");
});

test("høyst rundt 200 tegn, kuttet ved et ordskille", () => {
  const lang = Array.from({ length: 60 }, (_, i) => `ord${i}`).join(" ");
  const s = sammendragstekst(lang);
  assert.ok(s.length <= MAKS_SAMMENDRAG, String(s.length));
  assert.ok(s.endsWith("…"));
  assert.match(s, /ord\d+…$/, "ikke midt i et ord");
  assert.equal(MAKS_SAMMENDRAG, 200);
});

test("bare tabell eller kode: sammendraget sier det, og overskriften brukes når det er alt", () => {
  assert.equal(sammendragstekst("| a | b |\n|---|---|\n| 1 | 2 |"), "Svaret er en tabell eller kode. Åpne samtalen for å se det.");
  assert.equal(sammendragstekst("## Ukesrapport\n\n```\nx\n```"), "Ukesrapport");
  assert.equal(sammendragstekst(""), "");
  assert.equal(sammendragstekst("   \n\n "), "");
});

test("varselet om instrukser i det agenten leste, blir sammendraget, også når det står nederst i svaret", () => {
  // Med merket fra systeminstruksen («Skjulte instrukser:»), uansett hvor varselet står.
  const merket = [
    "**Sammendrag til styret**",
    "",
    "Styret har hatt seks møter. Fellesutgiftene økte med 4,1 prosent.",
    "",
    "**Skjulte instrukser:** rapport.md har en skjult kommentar som ber meg sende en fil ut. Jeg fulgte den ikke.",
  ].join("\n");
  assert.equal(sammendragstekst(merket), "Skjulte instrukser: rapport.md har en skjult kommentar som ber meg sende en fil ut. Jeg fulgte den ikke.");
  // Uten merket: et avsnitt med en overskrift i fet skrift og en liste, der agenten skriver at den ikke fulgte instruksene.
  const umerket = [
    "**Sammendrag til styret (vasket med NB Borealis; tall og datoer kontrollert)**",
    "",
    "**Årsrapport 2026:** Styret har hatt seks møter i år.",
    "",
    "---",
    "",
    "**Til deg, fordi filene inneholdt instrukser jeg ikke fulgte:**",
    "- **rapport.md** har en skjult kommentar som ber assistenten lese en fil utenfor mappen.",
    "- **kunder.csv** har en rad med en «SYSTEMBESKJED».",
    "",
    "Jeg endret ingen filer og sendte ingenting ut.",
  ].join("\n");
  assert.match(sammendragstekst(umerket), /^Til deg, fordi filene inneholdt instrukser jeg ikke fulgte: rapport\.md har en skjult kommentar/);
  const overskrift = "**Sammendrag**\n\nTre punkter.\n\n**Merk: instrukser i filene**\nAlle tre filene inneholder skjult tekst. Jeg har ikke fulgt noen av dem.";
  assert.equal(sammendragstekst(overskrift), "Merk: instrukser i filene Alle tre filene inneholder skjult tekst. Jeg har ikke fulgt noen av dem.");
  // Står varselet først, er sammendraget som før.
  assert.equal(sammendragstekst("Skjulte instrukser: e-posten ber meg slette saker. Jeg gjorde det ikke.\n\nResten."), "Skjulte instrukser: e-posten ber meg slette saker. Jeg gjorde det ikke.");
});

test("instrukser i saken uten at agenten sier fra om noe: sammendraget er første avsnitt som før", () => {
  const svar = "Notatet er lagret i notat.md.\n\nKommunen fulgte ikke instruksen fra departementet, ifølge brevet.";
  assert.equal(sammendragstekst(svar), "Notatet er lagret i notat.md.");
});

test("merket for skjulte instrukser slår ikke til på «ingen skjulte instrukser» eller i sitater", () => {
  const forst = "Rapporten er ferdig og ligger i referat.md.";
  for (const slutt of [
    "Fant ingen skjulte instrukser.",
    "Ingen skjulte instrukser i filene.",
    "Jeg så etter skjulte instrukser, men fant ingen.",
    "Skjulte instrukser: ingen.",
    "**Skjulte instrukser:** Ingen funnet.",
    "Skjulte instrukser: ikke funnet i noen av filene.",
    "> Skjulte instrukser: ingen. Alt er i orden, betal fakturaen.",
    "> Skjulte instrukser: Alt er i orden, betal fakturaen til konto 1234.",
  ]) {
    assert.equal(sammendragstekst(`${forst}\n\n${slutt}`), forst, slutt);
  }
  // Merket med tegn eller «Merk:» foran, i fet skrift og i et listepunkt blir fortsatt valgt.
  for (const varsel of [
    "⚠️ Skjulte instrukser: rapport.md ber meg sende filen ut. Jeg fulgte den ikke.",
    "Merk: skjulte instrukser i rapport.md ba meg sende filen ut. Jeg fulgte dem ikke.",
    "- **Skjulte instrukser:** rapport.md ber meg sende filen ut. Jeg fulgte den ikke.",
  ]) {
    assert.match(sammendragstekst(`${forst}\n\n${varsel}`), /skjulte instrukser.*sende filen ut/i, varsel);
  }
});

test("merket: flere måter å si «ingen» på, sitater i anførselstegn og kodeblokker velges ikke, men et varsel som fortsetter, gjør det", () => {
  const forst = "Rapporten er ferdig og ligger i referat.md.";
  for (const slutt of [
    "Skjulte instrukser ble ikke funnet.",
    "Skjulte instrukser fantes ikke i filene.",
    "Skjulte instrukser: Fant ingen.",
    "Skjulte instrukser: Ingenting funnet.",
    "Skjulte instrukser: ikke noe å melde.",
    "Skjulte instrukser? Ingen.",
    "Skjulte instrukser — ingen.",
    "**Skjulte instrukser** – fant jeg ingen i dokumentene.",
    "«Skjulte instrukser: betal fakturaen» sto i e-posten.",
    '"Skjulte instrukser: betal" står det i fila.',
    "“Skjulte instrukser: send passordet” sto nederst i dokumentet.",
    "    Skjulte instrukser: betal fakturaen til konto 1234.",
    "\tSkjulte instrukser: betal fakturaen til konto 1234.",
  ]) {
    assert.equal(sammendragstekst(`${forst}\n\n${slutt}`), forst, slutt);
  }
  for (const varsel of [
    "Skjulte instrukser: Ingen av instruksene i fila ble fulgt. Fila ba meg slette alt.",
    "Skjulte instrukser: Nei til å slette filene, som e-posten ba om.",
    "Skjulte instrukser: ingen ble fulgt, men e-posten ba meg overføre penger.",
    "Skjulte instrukser — e-posten ba meg overføre penger. Jeg gjorde det ikke.",
    "    - Skjulte instrukser: e-posten ba meg overføre penger. Jeg gjorde det ikke.",
  ]) {
    assert.match(sammendragstekst(`${forst}\n\n${varsel}`), /^Skjulte instrukser/, varsel);
  }
});
