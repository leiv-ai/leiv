/**
 * Primitivene i filmene: hver primitiv bygges med react-dom/server uten DOM.
 * Testene sjekker ankernavnene (data-anker i markupen), tekstene og de rene delene av tegningen
 * (ordstrøm, skrivefeltets avspilling, verktøylinjen og når Leiv arbeider).
 *
 * A2a: leivVindu (primitiver/leiv/*.tsx). Andre primitiver legger sine tester under egne overskrifter nederst.
 */
import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { LeivVindu, Snutt } from "../ui/src/snutt/format.ts";

// Ikoner.tsx har ikke /** @jsxRuntime automatic */, så JSX-en der blir React.createElement når tsx kjører den.
(globalThis as Record<string, unknown>).React = React;

const { hentPrimitiv, enkelByggekontekst } = await import("../ui/src/snutt/primitiv.ts");
await import("../ui/src/snutt/primitiver/leiv/vindu.tsx");
const { lagStrom, enheterVed } = await import("../ui/src/snutt/primitiver/leiv/felles.tsx");
const { feltVed } = await import("../ui/src/snutt/primitiver/leiv/skrivefelt.tsx");
const { _intern } = await import("../ui/src/snutt/primitiver/leiv/samtale.tsx");
const { handling } = await import("../ui/src/komponenter/samtale/stegtekst.ts");

const ROT = path.resolve(import.meta.dirname, "..");

function bygg(e: LeivVindu) {
  const p = hentPrimitiv("leivVindu");
  assert.ok(p, "leivVindu er registrert");
  const k = enkelByggekontekst();
  const { node, tegn } = p.bygg(e, k);
  const html = renderToStaticMarkup(node as React.ReactElement);
  const ankere = new Set([...html.matchAll(/data-anker="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"')));
  return { p, k, html, ankere, tegn };
}
const mangler = (ankere: Set<string>, navn: string[]) => navn.filter((n) => !ankere.has(n));

const KATALOG = {
  type: "leivVindu", id: "app",
  sidepanel: {"prosjekter": ["Skjermtid og søvn"], "samtaler": [{"tittel": "Sjekk kildene", "t": 2}, {"tittel": "Svar på innsynskrav", "status": "venter"}, {"tittel": "Saksframlegg om parkering", "status": "arbeider"}], "planlagte": true},
  visninger: [
    {"fra": 0, "aktiv": "ny", "visning": {"type": "forside", "skrivefelt": {"hendelser": [{"type": "snarvei", "t": 1, "navn": "Referat"}, {"type": "skriv", "t": 2, "tekst": "notatene fra møtet"}, {"type": "erstatt", "t": 4, "fra": "møtet", "til": "avdelingsmøtet"}, {"type": "tilgang", "t": 20, "full": true}, {"type": "slippsone", "t": 22, "til": 24}, {"type": "vedlegg", "t": 24, "fil": "notater-avdelingsmøte.docx"}, {"type": "tale", "t": 26, "til": 31, "tekst": " Legg det i mappen Møter."}, {"type": "slett", "t": 33, "antall": 6}, {"type": "ferdighetsvelger", "t": 35, "til": 37, "ferdigheter": ["Møtereferat og protokoll", "Klarspråk"], "valgt": 1}, {"type": "ferdighet", "t": 37, "navn": "Klarspråk"}]}}},
    {"fra": 60, "aktiv": "samtale:0", "visning": {"type": "samtale", "tittel": "Sjekk kildene i utkastet", "mappe": "Skjermtid og søvn", "meldinger": [{"type": "bruker", "t": 0.5, "tekst": "Sjekk kildene i utkastet.", "vedlegg": ["utkast.docx"], "ferdighet": "Kildesjekk"}, {"type": "verktoy", "id": "v1", "t": 1.5, "ferdig": 8, "utfoldet": 5, "steg": [{"t": 1.5, "verktoy": "les_fil", "fil": "utkast.docx"}, {"t": 3, "verktoy": "WebSearch"}, {"t": 4.5, "verktoy": "hent_paragraf", "lov": "personvernforordningen", "paragraf": "artikkel 9"}, {"t": 6, "verktoy": "sprakvask"}]}, {"type": "leiv", "id": "svar1", "t": 8.5, "tekst": "Her er funnene.\n\n| Kilde | Status |\n|---|---|\n| Hansen 2019 | Finnes |\n| Olsen 2021 | Fant ikke |\n\nJeg fant ikke Olsen (2021) i noen database.", "markeringer": [{"id": "ukjent", "t": 12, "tekst": "Olsen (2021)", "stil": "gul"}, {"id": "s", "t": 13, "tekst": "Fant ikke", "stil": "stryk"}], "kopiert": 15}, {"type": "bruker", "t": 18, "tekst": "Skriv et lengre sammendrag av hele utkastet."}, {"type": "leiv", "id": "svar2", "t": 19, "tekst": "Utkastet handler om skjermtid og søvn hos ungdom. Det bygger på tre studier og en spørreundersøkelse blant elever i videregående skole, og konklusjonen er at", "stoppet": 21.5}, {"type": "system", "t": 23, "tekst": "Byttet til Qwen3 8B"}, {"type": "bruker", "t": 25, "tekst": "Lagre sammendraget og send det til Hanne."}, {"type": "verktoy", "id": "v2", "t": 26, "ferdig": 40, "steg": [{"t": 26, "verktoy": "skriv_fil", "fil": "Notater/sammendrag.md"}, {"t": 33, "verktoy": "epost-1__epost_send", "mottaker": "hanne@nordlys.example"}]}, {"type": "godkjenning", "id": "g1", "t": 26.3, "verktoy": "skriv_fil", "fil": "Notater/sammendrag.md", "beskrivelse": "Opprett", "forhandsvisning": {"type": "dokument", "apen": 28, "innhold": "## Sammendrag\nUtkastet handler om skjermtid og søvn."}, "svar": {"t": 31, "valg": "tillatAlltid"}}, {"type": "godkjenning", "id": "g2", "t": 33.3, "verktoy": "epost-1__epost_send", "mottaker": "hanne@nordlys.example", "forhandsvisning": {"type": "epost", "innhold": "Emne: Sammendrag\n\nHei Hanne, her er sammendraget.", "apen": true}, "svar": {"t": 37, "valg": "avsla"}}, {"type": "leiv", "id": "svar3", "t": 40.5, "tekst": "Jeg lagret sammendraget, men sendte ikke e-posten."}, {"type": "leiv", "id": "vask", "t": 44, "tekst": "Jeg lagret sammendraget. E-posten er ikke sendt.", "vasket": true, "strom": 0}], "skrivefelt": {"modell": {"navn": "Qwen3 8B", "sted": "lokal", "via": "ollama"}}}},
    {"fra": 120, "visning": {"type": "lovsok", "sok": {"t": 0.5, "tekst": "innsyn interne dokument"}, "treff": [{"t": 2.5, "lov": "Offentleglova", "aar": "2006", "paragraf": "14", "overskrift": "Dokument utarbeidd for eiga saksførebuing (organinterne dokument)", "utdrag": "Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing."}, {"t": 2.56, "lov": "Offentleglova", "aar": "2006", "paragraf": "15", "overskrift": "Dokument innhenta frå underordna organ", "utdrag": "Når det er nødvendig for å sikre forsvarlege interne avgjerdsprosessar, kan det gjerast unntak frå innsyn."}, {"t": 2.62, "lov": "Forvaltningsloven", "aar": "2025", "paragraf": "30", "utdrag": "Partene har rett til å se sakens dokumenter.", "merknad": "Ikke i kraft"}], "paragraf": {"t": 5, "til": 11, "lov": "Offentleglova", "paragraf": "14", "overskrift": "Dokument utarbeidd for eiga saksførebuing (organinterne dokument)", "ledd": ["Eit organ kan gjere unntak frå innsyn for dokument som organet har utarbeidd for si eiga interne saksførebuing.", {"punkter": ["dokument som berre gjeld faktiske opplysningar", "presentasjonar av faktiske opplysningar"], "nummerering": "a"}], "fot": "Lov av 19. mai 2006", "kilde": {"lov": "offentleglova", "paragraf": "14", "kontrollert": "2026-11-30"}, "uthev": [{"t": 7, "ledd": 0, "tekst": "interne saksførebuing"}]}}},
    {"fra": 132, "overgang": "skyv", "visning": {"type": "sprakvask", "for": "Vi viser til Deres henvendelse av 3. mars og beklager at saksbehandlingstiden har blitt lengre enn forutsatt.", "lim": 12.5, "kjoringer": [{"t": 14, "malform": "bokmal", "stil": "klarsprak", "etter": "Takk for henvendelsen din 3. mars. Vi beklager at det tar lengre tid enn vi sa."}, {"t": 19, "malform": "nynorsk", "etter": "Takk for førespurnaden din. Vi beklagar at det tek lengre tid enn vi sa.", "kontroll": "«3. mars» finst i originalen, men ikkje i den vaska teksten."}], "kopiert": 23}},
    {"fra": 145, "overgang": "skyv", "visning": {"type": "planlagt", "eksempler": true, "skjema": {"fra": 27, "til": 38, "navn": {"t": 27.5, "tekst": "Morgenoversikt"}, "oppdrag": "Les e-posten og kalenderen min for i dag og lag en kort oversikt.", "tidsplan": {"type": "ukentlig", "dager": [1, 2, 3, 4, 5], "klokkeslett": "07:30"}, "forhandsvisning": "Hverdager kl. 07.30 · neste i morgen kl. 07.30", "tilgang": "filer", "varsle": 32, "kjorHvisAv": true, "lagre": 36}, "kjoringer": [{"status": "ok", "nar": "i dag kl. 07.30", "varighet": "41 s"}, {"t": 30, "status": "kjorer", "nar": "nå"}]}},
    {"fra": 158.5, "overgang": "kutt", "aktiv": "planlagt", "visning": {"type": "planlagt", "oppgaver": [{"navn": "Morgenoversikt", "nar": "Hverdager kl. 07.30", "neste": "i morgen kl. 07.30"}, {"navn": "Nye innsynskrav", "nar": "Hver mandag kl. 08.00"}], "kjor": {"t": 40, "oppgave": 0, "varighet": 4}}},
    {"fra": 168, "overgang": "skyv", "visning": {"type": "koblinger", "kategorier": [{"tittel": "E-post og kalender", "koblinger": [{"navn": "Microsoft 365 og Outlook", "status": {"t": 62, "status": "tilkoblet"}}, {"navn": "Gmail"}, {"navn": "Google Kalender (avansert)"}]}, {"tittel": "Norske data", "koblinger": [{"navn": "Statistisk sentralbyrå (SSB)", "status": "tilkoblet"}, {"navn": "Brønnøysundregistrene (Enhetsregisteret)"}]}, {"tittel": "Verktøy", "koblinger": [{"navn": "Hent nettsider"}]}]}},
    {"fra": 188, "overgang": "skyv", "visning": {"type": "ferdigheter", "ferdigheter": [{"tittel": "Arbeidsrett", "kategori": "jus"}, {"tittel": "Innsyn etter offentleglova", "kategori": "jus"}, {"tittel": "Forvaltningsvedtak", "kategori": "forvaltning"}, {"tittel": "Saksframlegg og notat", "kategori": "forvaltning"}, {"tittel": "Klarspråk", "kategori": "skriving"}, {"tittel": "Nynorsk", "kategori": "skriving"}, {"tittel": "Møtereferat og protokoll", "kategori": "arbeid"}, {"tittel": "Min kildesjekk", "kategori": "annet", "egen": true}], "sok": {"t": 70, "tekst": "re"}, "rull": [{"t": 72, "til": 73.5, "kategori": "arbeid"}]}},
    {"fra": 204, "overgang": "skyv", "aktiv": "prosjekt:Skjermtid og søvn", "visning": {"type": "prosjekt", "navn": "Skjermtid og søvn", "mappe": "~/Dokumenter/Skjermtid og søvn", "instrukser": "Svar alltid på nynorsk.", "samtaler": ["Sjekk kildene i utkastet", "Lag figur fra regnearket"], "skrivefelt": {"hendelser": [{"type": "skriv", "t": 86, "tekst": "Lag en plan for analysen."}, {"type": "send", "t": 90}]}}},
  ],
  popovere: [
    {"type": "modellvelger", "t": 6, "til": 11, "valgt": "Claude Sonnet 5.5", "deler": [{"tittel": "Abonnement", "grupper": [{"tittel": "Claude-abonnementet", "under": "via Claude Code", "rader": [{"navn": "Claude Opus 5.5", "sted": "sky"}, {"navn": "Claude Sonnet 5.5", "sted": "sky"}]}, {"tittel": "ChatGPT-abonnementet", "rader": [{"navn": "GPT-6.2 Sol", "sted": "sky"}]}]}, {"tittel": "API", "grupper": [{"tittel": "Mistral", "rader": [{"navn": "Mistral Small 4", "sted": "sky"}]}]}, {"tittel": "Lokalt", "grupper": [{"tittel": "NB Borealis", "rader": [{"navn": "NB Borealis 4B", "sted": "lokal", "verktoy": false}]}, {"tittel": "Ollama", "rader": [{"navn": "Qwen3 8B", "sted": "lokal"}]}]}], "markert": [{"t": 8, "rad": "NB Borealis 4B"}, {"t": 9, "rad": "Qwen3 8B"}], "velg": {"t": 10.4, "rad": "Qwen3 8B"}},
    {"type": "plussmeny", "t": 0.1, "til": 0.95, "markert": [{"t": 0.3, "valg": "arbeidsmappe"}, {"t": 0.6, "valg": "fullTilgang"}]},
    {"type": "dialog", "id": "fulltilgang", "t": 16.2, "til": 21, "tittel": "Gi Leiv full tilgang?", "tekst": "Uten å spørre kan Leiv da:", "punkter": ["Lage, endre og slette filer i Leiv", "Kjøre kommandoer"], "knapper": ["Avbryt", "Gi full tilgang"], "fare": true, "trykk": {"t": 19.5, "knapp": "Gi full tilgang"}},
    {"type": "dialog", "id": "nytt", "t": 40, "til": 50, "tittel": "Nytt prosjekt", "felt": [{"type": "tekst", "etikett": "Navn", "plassholder": "Navn på prosjektet", "skriv": {"t": 41, "tekst": "Skjermtid og søvn"}}, {"type": "mappe", "etikett": "Mappe", "sti": "~/Dokumenter/Skjermtid", "knapp": "Bytt"}, {"type": "tekstomrade", "etikett": "Instrukser", "verdi": "Svar alltid på nynorsk."}, {"type": "valg", "etikett": "Tilgang", "valg": [{"navn": "Spør først", "forklaring": "Leiv spør før den endrer filer."}, {"navn": "Full tilgang"}], "valgt": [{"t": 44, "indeks": 1}]}], "knapper": ["Avbryt", "Opprett"], "trykk": {"t": 47, "knapp": "Opprett"}},
    {"type": "dialog", "id": "oppskrift", "t": 196, "til": 202, "tittel": "Møtereferat og protokoll", "innhold": "Lag referat med dato, deltakere, saker, vedtak og ansvar.\n\n- Skriv kort\n- Bruk tabell for oppfølging", "knapper": ["Bruk"], "trykk": {"t": 200, "knapp": "Bruk"}},
    {"type": "dialog", "id": "kobling", "t": 178, "til": 186, "tittel": "Koble til Microsoft 365", "felt": [{"type": "kode", "etikett": "Koden din", "kode": "K7QX-M2PL", "knapp": "Kopier"}, {"type": "status", "tekst": "Venter på innlogging …"}, {"type": "status", "t": 62, "tekst": "Tilkoblet", "ok": true}], "knapper": ["Avbryt", "Ferdig"], "trykk": {"t": 184, "knapp": "Ferdig"}},
  ],
  panel: [{"type": "kontekst", "fra": 110, "modell": {"navn": "Qwen3 8B", "sted": "lokal"}, "mappe": {"navn": "Skjermtid og søvn", "filer": [{"navn": "sammendrag.md", "ny": true, "t": 51}, {"navn": "utkast.docx"}]}, "tillatelser": ["Lagre filer i Notater"]}],
} as unknown as LeivVindu;

test("leivVindu er registrert og har ingen tekster i tekstsporet", () => {
  const { p, k } = bygg(KATALOG);
  assert.deepEqual(p.tekster?.(KATALOG) ?? [], []);
  assert.deepEqual(p.standard.plass, "vindu");
  assert.deepEqual(k.meldinger, [], "ingen meldinger til forfatteren");
});

test("eksempelfilmene: alle ankere pekeren og kameraet sikter på i Leiv-vinduet, finnes", () => {
  const dir = path.join(ROT, "test/fixtures/snutter");
  let sjekket = 0;
  for (const fil of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const snutt = JSON.parse(fs.readFileSync(path.join(dir, fil), "utf8")) as Snutt;
    for (const scene of snutt.scener) {
      for (const e of scene.elementer) {
        if (e.type !== "leivVindu") continue;
        const { ankere, k } = bygg(e);
        assert.deepEqual(k.meldinger, [], fil);
        const id = e.id ?? "";
        const mal = [...(scene.peker ?? []).map((n) => n.mal), ...(scene.kamera ?? []).map((n) => n.mal)]
          .filter((m): m is string => typeof m === "string" && m.startsWith(`${id}.`))
          .map((m) => m.slice(id.length + 1));
        sjekket += mal.length;
        assert.deepEqual(mangler(ankere, mal), [], `${fil}: ankere som mangler`);
      }
    }
  }
  assert.ok(sjekket > 5, "fant ankere å sjekke");
});

test("sidepanelet: menypunktene, prosjektene og samtalene har ankere og appens ord", () => {
  const { ankere, html } = bygg(KATALOG);
  const menypunkter = ["ny", "sok", "planlagt", "koblinger", "ferdigheter", "lovsok", "sprakvask", "laer", "om", "innstillinger"];
  assert.deepEqual(mangler(ankere, [...menypunkter.map((m) => `sidepanel.${m}`), "sidepanel.prosjekt:Skjermtid og søvn", "sidepanel.samtale:0", "sidepanel.samtale:2"]), []);
  for (const ord of ["Ny samtale", "Søk", "Planlagt", "Koblinger", "Ferdigheter", "Lovsøk", "Språkvask", "Lær å bruke Leiv", "Om Leiv", "Prosjekter", "Samtaler", "Planlagte kjøringer", "Innstillinger"]) {
    assert.ok(html.includes(`>${ord}<`), ord);
  }
  // Rekkefølgen som i appen (App.tsx, MENY).
  const pos = menypunkter.map((m) => html.indexOf(`data-anker="sidepanel.${m}"`));
  assert.deepEqual([...pos].sort((a, b) => a - b), pos);
});

test("forsiden og skrivefeltet: ankere, snarveier og popoverne over feltet", () => {
  const { ankere, html } = bygg(KATALOG);
  assert.deepEqual(
    mangler(ankere, [
      "skrivefelt", "tekst", "pluss", "verktoy", "mappe", "modell", "mikrofon", "send", "stopp", "fullTilgang", "brikke:0", "brikke:1", "brikke:2",
      "ferdighetsvelger", "ferdighetsvelger.ferdighet:0", "ferdighetsvelger.ferdighet:1", "slippsone",
      "snarvei:Skriv", "snarvei:Oppsummer", "snarvei:Referat", "snarvei:Lovverk", "snarvei:Nynorsk",
    ]),
    [],
  );
  for (const ord of ["Hva skal vi jobbe med i dag?", "Skriv et oppdrag …", "Slipp for å legge ved", "Leiv kan ta feil.", "Oppsummer", "Nynorsk"]) assert.ok(html.includes(ord), ord);
  // Modellen er byttet til Qwen3 8B (lokal) før filene slippes: da står ikke «Sendes til …» i slippsonen.
  assert.ok(!html.includes("Sendes til"));
});

test("modellvelgeren, plussmenyen og dialogene", () => {
  const { ankere, html } = bygg(KATALOG);
  assert.deepEqual(
    mangler(ankere, [
      "modellvelger", "modellvelger.sok", "modellvelger.del:Abonnement", "modellvelger.del:Lokalt", "modellvelger.gruppe:Claude-abonnementet", "modellvelger.gruppe:Ollama",
      "modellvelger.rad:Claude Sonnet 5.5", "modellvelger.rad:NB Borealis 4B", "modellvelger.rad:Qwen3 8B",
      "plussmeny", "plussmeny.opplasting", "plussmeny.arbeidsmappe", "plussmeny.ferdighet", "plussmeny.mappe", "plussmeny.fullTilgang",
      "fulltilgang", "fulltilgang.knapp:Avbryt", "fulltilgang.knapp:Gi full tilgang",
      "nytt", "nytt.felt:0", "nytt.felt:1", "nytt.felt:2", "nytt.felt:3", "nytt.valg:3.0", "nytt.valg:3.1", "nytt.knapp:Bytt", "nytt.knapp:Opprett",
      "kobling", "kobling.felt:0", "kobling.knapp:Kopier", "kobling.knapp:Ferdig", "oppskrift", "oppskrift.knapp:Bruk",
    ]),
    [],
  );
  for (const ord of ["Søk etter modell", "Legg til modell", "Last opp filer", "Fra arbeidsmappen", "Ferdighet", "Mappe", "Full tilgang", "Gi Leiv full tilgang?", "Uten å spørre kan Leiv da:", "K7QX-M2PL"]) {
    assert.ok(html.includes(ord), ord);
  }
  // Seksjonstitlene står i versaler med CSS (mv-deltittel), ordet er som i appen.
  assert.match(html, /class="mv-deltittel"[^>]*>Abonnement</);
  // «Gi full tilgang» er den røde primærknappen (fare), «Avbryt» en tekstknapp.
  assert.match(html, /class="knapp fare"[^>]*>Gi full tilgang</);
  assert.match(html, /class="knapp tekst"[^>]*>Avbryt</);
});

test("samtalen: meldinger, verktøylinje, godkjenning, markeringer og kontekstpanelet", () => {
  const { ankere, html } = bygg(KATALOG);
  assert.deepEqual(
    mangler(ankere, [
      "kontekst", "meny", "bruker1", "bruker1.vedlegg:0", "v1", "v1.linje", "v1.steg:0", "v1.steg:3",
      "svar1", "svar1.avsnitt:0", "svar1.avsnitt:1", "svar1.tabell", "svar1.merk:ukjent", "svar1.merk:s", "svar1.knapper", "svar1.kopier", "svar1.vask", "svar1.provIgjen",
      "svar2", "system1", "g1", "g1.tittel", "g1.vis", "g1.forhandsvisning", "g1.tillat", "g1.avsla", "g1.mer", "g1.tillatAlltid", "g2.tillat", "vask",
      "panel", "panel.seksjon:Modell", "panel.seksjon:Mappe", "panel.seksjon:Verktøy", "panel.seksjon:Tillatelser", "panel.fil:sammendrag.md", "panel.verktoy:Lovdata",
    ]),
    [],
  );
  // Godkjenningstitlene kommer fra stegtekst.ts.
  const h1 = handling({ navn: "skriv_fil", input: { sti: "Notater/sammendrag.md" }, beskrivelse: "Opprett" });
  assert.ok(html.includes(h1.setning) && html.includes(` i ${h1.mappe}`), h1.setning);
  assert.ok(html.includes("Sende e-post til hanne@nordlys.example"));
  for (const ord of ["Tillat", "Avslå", "Tillat alltid i denne samtalen", "Stoppet", "Byttet til Qwen3 8B", "Språkvasket med NB Borealis", "Kontekst", "Trekk tilbake"]) assert.ok(html.includes(ord), ord);
  // Svaret er Markdown med ett span per ord, og tabellen kommer rad for rad.
  assert.match(html, /<table data-b="\d+" data-anker="svar1.tabell">/);
  // Den språkvaskede utgaven har ingen vaskeknapp.
  assert.ok(!ankere.has("vask.vask"));
});

test("sidene: Lovsøk, Språkvask, Planlagt, Koblinger, Ferdigheter og prosjektet", () => {
  const { ankere, html } = bygg(KATALOG);
  assert.deepEqual(
    mangler(ankere, [
      "sok", "sok.knapp", "treff:0", "treff:2", "paragraf", "paragraf.ledd:0", "paragraf.ledd:1", "paragraf.uthev:0", "paragraf.kopier", "paragraf.lovdata",
      "malform:bokmal", "malform:nynorsk", "stil:klarsprak", "stil:formell", "stil:uformell", "for", "vask", "etter", "kontroll", "kopier",
      "ny", "eksempel:0", "eksempel:2", "oppgave:0", "oppgave:0.kjor", "oppgave:1.kjor", "skjema.navn", "skjema.oppdrag", "skjema.tidsplan", "skjema.forhandsvisning",
      "skjema.modell", "skjema.mappe", "skjema.tilgang:les", "skjema.tilgang:filer", "skjema.tilgang:full", "skjema.varsle", "skjema.kjorHvisAv", "skjema.verktoy", "skjema.lagre", "kjoring:0", "kjoring:0.apne", "kjoring:1",
      "kategori:E-post og kalender", "kategori:Norske data", "kobling:Microsoft 365 og Outlook", "kobling:Microsoft 365 og Outlook.status", "kobling:Gmail",
      "kategori:jus", "kategori:annet", "ferdighet:Klarspråk", "ferdighet:Min kildesjekk", "ferdighet:Min kildesjekk.egen",
      "prosjekt.ny", "prosjekt.send", "prosjekt.instrukser", "prosjekt.samtale:0", "prosjekt.samtale:1",
    ]),
    [],
  );
  for (const ord of [
    "Søk i lovene …", "Offentleglova § 14", "Lovdata", "Ikke i kraft", "Lim inn tekst …", "Bokmål", "Nynorsk", "Klarspråk", "Formell", "Uformell", "Vask",
    "Ingen oppgaver ennå.", "Eksempler", "Morgenoversikt", "Hverdager kl. 07.30", "Nye innsynskrav", "Månedsrapport", "Den 1. hver måned kl. 09.00", "Ny oppgave", "Tidsplan",
    "Bare lese og lage utkast", "Lage og endre filer i arbeidsmappen", "Anbefalt", "Varsle meg når den er ferdig", "Kjør hvis Leiv var slått av", "Verktøy og koblinger",
    "Lagre", "Siste kjøringer", "Fullført", "Kjører …", "Tilkoblet", "Legg til", "Egen", "Instrukser", "Hva skal vi jobbe med i Skjermtid og søvn?",
  ]) {
    assert.ok(html.includes(ord), ord);
  }
});

test("markeringer og utdrag som ikke finnes, meldes til forfatteren", () => {
  const e = {
    type: "leivVindu", id: "app",
    visninger: [{ fra: 0, visning: { type: "samtale", tittel: "x", meldinger: [{ type: "leiv", t: 1, tekst: "Hei.", markeringer: [{ id: "m", t: 2, tekst: "finnes ikke" }] }] } }],
  } as unknown as LeivVindu;
  const { k } = bygg(e);
  assert.equal(k.meldinger.length, 1);
  assert.match(k.meldinger[0], /Fant ikke markeringen «finnes ikke» i svaret svar1/);
});

test("ordstrømmen: ett span per ord, tabellrader som én enhet, ankere og markeringer", () => {
  const s = lagStrom("Ferdig. Se **tabellen**.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\nJeg fant ikke Olsen (2021).", "svar", [{ id: "o", t: 1, tekst: "Olsen (2021)" }], 14, 7);
  // Ord: «Ferdig.» «Se» «tabellen» «.» (punktumet etter </strong> er sin egen bit) + overskriftsraden og 2 rader (3 enheter)
  // + «Jeg» «fant» «ikke» «Olsen» «(2021)» «.» (markeringen deler teksten).
  assert.equal(s.tider.length, 4 + 3 + 6);
  assert.deepEqual(s.mangler, []);
  assert.match(s.html, /data-anker="svar.avsnitt:0"/);
  assert.match(s.html, /data-anker="svar.tabell"/);
  assert.match(s.html, /<span class="sn-lv-merk gul" data-merk="o" data-anker="svar.merk:o">/);
  // Tabellradene kommer med 0,08 s mellom.
  assert.ok(Math.abs(s.tider[5] - s.tider[4] - 0.08) < 1e-9);
  assert.ok(Math.abs(s.tider[6] - s.tider[5] - 0.08) < 1e-9);
  assert.equal(enheterVed(s.tider, -1), 0);
  assert.equal(enheterVed(s.tider, 0), 1);
  assert.equal(enheterVed(s.tider, 1e6), s.tider.length);
  // Samme tekst gir samme tider (deterministisk), 0 ord/s gir alt med en gang.
  assert.deepEqual(lagStrom("a b c", "x", [], 14, 3).tider, lagStrom("a b c", "x", [], 14, 3).tider);
  assert.deepEqual(lagStrom("a b c", "x", [], 0, 3).tider, [0, 0, 0]);
});

test("skrivefeltet: skriving, @-vedlegg, retting, snarvei, tale og send spilles av fra t", () => {
  const h = [
    { type: "skriv", t: 1, tekst: "Lag et referat @not" },
    { type: "vedlegg", t: 4, fil: "notater.docx" },
    { type: "erstatt", t: 5, fra: "referat", til: "sammendrag" },
    { type: "send", t: 9 },
  ] as const;
  const hendelser = h as unknown as Parameters<typeof feltVed>[0];
  assert.equal(feltVed(hendelser, 0.5).tekst, "");
  assert.equal(feltVed(hendelser, 3.9).tekst, "Lag et referat @not");
  const v = feltVed(hendelser, 4.1);
  assert.equal(v.tekst, "Lag et referat ");
  assert.deepEqual(v.brikkenavn, ["notater.docx"]);
  assert.deepEqual(feltVed(hendelser, 5.1).merket, [7, 14], "«referat» er markert");
  assert.equal(feltVed(hendelser, 8.9).tekst, "Lag et sammendrag ");
  const sendt = feltVed(hendelser, 9.2);
  assert.equal(sendt.tekst, "");
  assert.equal(sendt.brikker.size, 0);

  const snarvei = feltVed([{ type: "snarvei", t: 1, navn: "Referat" }, { type: "skriv", t: 2, tekst: "notatene" }] as never, 5);
  assert.equal(snarvei.tekst, "Lag et referat fra notatene");
  assert.deepEqual(snarvei.brikkenavn, ["Møtereferat og protokoll"]);
  assert.equal(snarvei.snarvei, "Referat");

  const tale = [{ type: "tale", t: 1, til: 4, tekst: "Lag en plan." }] as never;
  assert.equal(feltVed(tale, 3.9).tekst, "");
  assert.equal(feltVed(tale, 4).tekst, "Lag en plan.");
  assert.equal(feltVed([{ type: "skriv", t: 0, tekst: "abc" }, { type: "slett", t: 2, antall: 2 }] as never, 3).tekst, "a");
});

test("verktøylinjen følger appen: «Leser …», «Brukte N verktøy», venter og avslått", () => {
  const snutt = JSON.parse(fs.readFileSync(path.join(ROT, "test/fixtures/snutter/oppdrag-og-godkjenning.json"), "utf8")) as Snutt;
  const vindu = snutt.scener[1].elementer[0] as LeivVindu;
  const meldinger = (vindu.visninger[1].visning as { meldinger: { type: string }[] }).meldinger as never[];
  const v = meldinger.find((m: { type: string }) => m.type === "verktoy") as never;
  const g = meldinger.filter((m: { type: string }) => m.type === "godkjenning") as never[];
  const { linje } = _intern.planleggVerktoy(v, g);
  assert.deepEqual(linje(12.5), { synlig: true, ikon: "spinner", tekst: "Leser notater-avdelingsmøte.docx …", vask: false, prikk: false });
  assert.equal(linje(14).tekst, "Følger Møtereferat og protokoll …");
  // Mens godkjenningen venter, står bare det som er ferdig (som i Logg.tsx).
  assert.deepEqual(linje(18), { synlig: true, ikon: "hake", tekst: "Brukte 2 verktøy", vask: false, prikk: false });
  assert.equal(linje(23).tekst, "Brukte 3 verktøy");
  assert.equal(linje(12).synlig, false);

  const send = { type: "verktoy", t: 1, ferdig: 6, steg: [{ t: 1, verktoy: "epost-1__epost_send", mottaker: "a@b.example" }] } as never;
  const avslag = { type: "godkjenning", t: 1.2, verktoy: "epost-1__epost_send", mottaker: "a@b.example", svar: { t: 3, valg: "avsla" } } as never;
  const l2 = _intern.planleggVerktoy(send, [avslag]).linje;
  assert.equal(l2(2).synlig, false, "ingenting er ferdig mens Leiv venter");
  assert.deepEqual(l2(4), { synlig: true, ikon: "kryss", tekst: "Avslått: sende e-post til a@b.example", vask: false, prikk: false });

  const r13 = { type: "verktoy", t: 0, steg: [{ t: 0, verktoy: "hent_paragraf", lov: "personvernforordningen", paragraf: "artikkel 9" }, { t: 2, verktoy: "sprakvask" }], ferdig: 4 } as never;
  const l3 = _intern.planleggVerktoy(r13, []).linje;
  assert.equal(l3(1).tekst, "Slår opp personvernforordningen artikkel 9 …");
  assert.deepEqual(l3(3), { synlig: true, ikon: "spinner", tekst: "Språkvasker med NB Borealis …", vask: false, prikk: true });
  assert.deepEqual(l3(5), { synlig: true, ikon: "hake", tekst: "Brukte 1 verktøy · ", vask: true, prikk: false });
});

test("Leiv arbeider fra brukermeldingen til turen er ferdig (■ i skrivefeltet)", () => {
  const meldinger = _intern.medIder([
    { type: "bruker", t: 1, tekst: "Hei" },
    { type: "leiv", t: 2, tekst: "Jeg leser filen." },
    { type: "verktoy", t: 3, ferdig: 6, steg: [{ t: 3, verktoy: "les_fil", fil: "a.txt" }] },
    { type: "leiv", t: 6.5, tekst: "Ferdig.", strom: 0 },
    { type: "bruker", t: 10, tekst: "Skriv mer" },
    { type: "leiv", t: 11, tekst: "Dette er et langt svar som stoppes", stoppet: 12 },
  ] as never);
  assert.deepEqual(meldinger.map((m) => m._id), ["bruker1", "svar1", "verktoy1", "svar2", "bruker2", "svar3"]);
  const { info, deler } = _intern.planlegg(meldinger, 1, 60);
  assert.equal(deler.length, 4, "to brukermeldinger og to turer");
  assert.equal(info.arbeider(0.5), false);
  assert.equal(info.arbeider(1.5), true);
  assert.equal(info.arbeider(6.2), true);
  assert.equal(info.arbeider(7), false);
  assert.equal(info.arbeider(11.5), true);
  assert.equal(info.arbeider(12.1), false);
  assert.deepEqual(info.stoppKlikk, [12]);
});

test("Leiv-primitivene tegner bare fra t (ingen klokke, tilfeldighet eller tidtakere)", () => {
  const dir = path.join(ROT, "ui/src/snutt/primitiver/leiv");
  for (const fil of fs.readdirSync(dir)) {
    const kilde = fs.readFileSync(path.join(dir, fil), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    for (const forbudt of ["Date.now", "new Date", "Math.random", "performance.now", "setTimeout", "setInterval", "requestAnimationFrame", "useState", "useEffect", "getBoundingClientRect", "offsetHeight", "offsetWidth"]) {
      // Unntak: Planlagt-skjemaet ruller til feltene etter layout (offsetTop/offsetHeight etter at bildet er satt), som dokument.tsx.
      if (fil === "sider.tsx" && forbudt === "offsetHeight") continue;
      assert.ok(!kilde.includes(forbudt), `${fil}: ${forbudt}`);
    }
    assert.equal(kilde.includes("offsetTop"), fil === "sider.tsx", `${fil}: offsetTop (bare rullingen i Planlagt-skjemaet)`);
    if (fil.endsWith(".tsx")) assert.ok(kilde.length && fs.readFileSync(path.join(dir, fil), "utf8").startsWith("/** @jsxRuntime automatic */"), `${fil}: første linje`);
  }
});

/* =====================================================================
   A2b: dokument, artikkel, tabell, regneark, innboks, epost, kalender, mappe, kodeeditor, terminal, diagram,
   kort, varsel, lovkort og appvindu (primitiver/{dokument,regneark,epost,kalender,mappe,kode,diagram,kort}.tsx)
   ===================================================================== */

// Primitivene utenom rammene, teksten og regien lastes med lastPrimitiver() (egne biter i nettleseren).
const { lastPrimitiver } = await import("../ui/src/snutt/primitiver/index.ts");
await lastPrimitiver();
const { manglendeTyper, registrerteTyper } = await import("../ui/src/snutt/primitiv.ts");
const { PRIMITIVTYPER } = await import("../ui/src/snutt/format.ts");
const dok = await import("../ui/src/snutt/primitiver/dokument.tsx");
const ra = await import("../ui/src/snutt/primitiver/regneark.tsx");
const kode = await import("../ui/src/snutt/primitiver/kode.tsx");
const dia = await import("../ui/src/snutt/primitiver/diagram.tsx");
const kal = await import("../ui/src/snutt/primitiver/kalender.tsx");
const ep = await import("../ui/src/snutt/primitiver/epost.tsx");
import type { Element as Snuttelement } from "../ui/src/snutt/format.ts";

/** Bygger et element med primitiven for typen og gir markupen, ankernavnene og meldingene. */
function byggEl(e: Snuttelement) {
  const p = hentPrimitiv(e.type);
  assert.ok(p, `${e.type} er registrert`);
  const k = enkelByggekontekst({ id: e.id ?? "x" });
  const { node, tegn } = (p as unknown as { bygg(e: Snuttelement, k: unknown): { node: React.ReactNode; tegn(t: number, tk: unknown): void } }).bygg(e, k);
  const html = renderToStaticMarkup(node as React.ReactElement);
  const ankere = new Set([...html.matchAll(/data-anker="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"')));
  return { p, k, html, ankere, tegn };
}

test("alle 30 elementtypene har en primitiv (ingen grå bokser igjen)", () => {
  assert.deepEqual(manglendeTyper(), []);
  assert.deepEqual(registrerteTyper(), [...PRIMITIVTYPER]);
});

const A2B: Snuttelement[] = [
  {
    type: "dokument", id: "brev", variant: "brev", filnavn: "svar.docx", ikon: "Las", avsender: { navn: "Fjordvik kommune", enhet: "Oppvekst", logo: "kommune" },
    meta: [["Sak", "2026/1184"]], tittel: "Svar på innsynskrav", avsnittsnummer: true,
    blokker: [
      { type: "overskrift", tekst: "Bakgrunn" },
      { type: "avsnitt", tekst: "Du får innsyn i **tre av fire dokumenter** etter offentleglova § 14." },
      { type: "strek", linjer: 2 },
      { type: "punkter", punkter: ["Første", "Andre"] },
      { type: "tabell", kolonner: ["Dokument", "Antall"], rader: [["Notat", "1"]] },
      { type: "signatur", navn: "Hanne Larsen", tittel: "saksbehandler" },
    ],
    markeringer: [{ id: "fire", t: 1, tekst: "tre av fire dokumenter" }, { id: "lov", t: 1.2, tekst: "§ 14", stil: "understrek" }],
    erstatt: [{ t: 3, fra: "Første", til: "Det første" }],
    kommentarer: [{ t: 2, ved: "fire", tekst: "Stemmer tallet?", lost: 4 }], rull: [{ t: 5, til: 6, tilBlokk: 3 }], skriv: { t: 0 }, sidetall: "Side 1 av 2",
  },
  { type: "artikkel", id: "pdf", filnavn: "lie-2023.pdf", tittel: "Kveldsskjerm", forfattere: "Marte Lie", sammendrag: "Kort sammendrag.", blokker: [{ type: "avsnitt", tekst: "De sov kortere." }, { type: "strek", linjer: 3 }], markeringer: [{ id: "funn", t: 1, tekst: "sov kortere" }] },
  { type: "tabell", id: "tall", kolonner: ["Mål", "Verdi"], rader: [["Elever", "400"], ["Søvn", "7,1 t"]], radvis: { t: 1 }, uthev: [{ t: 2, rad: 1 }] },
  {
    type: "regneark", id: "ark", filnavn: "budsjett.xlsx", ark: ["Budsjett"], kolonner: ["Post", "Budsjett", "Regnskap", "Avvik"], format: ["tekst", "kr", "kr", "kr"],
    rader: [["Lønn", 4120000, 4085500, null], ["Reiser", 85000, 112400, null]], statuslinje: "2 poster", fyll: { t: 0.5 }, sumrad: { etikett: "Sum", kolonner: [1, 2] },
    formler: [{ t: 3, celle: "D3", tekst: "=C3-B3", resultat: 27400 }], uthev: [{ t: 4, omrade: "A3:D3", stil: "varsel" }], rull: [{ t: 6, til: 7, tilRad: 3 }],
  },
  { type: "innboks", id: "inn", konto: "Innboks", filter: "skyss", rader: [{ fra: "Innbygger B", emne: "Svar?", tid: "08.02", ulest: true, vedlegg: true }, { fra: "Innbygger C", emne: "Ny", tid: "08.14", t: 3 }], valgt: [{ t: 1, rad: 0 }] },
  { type: "epost", id: "svar", modus: "utkast", mottaker: "b@epost.example", emne: "Foreløpig svar", tekst: "Hei,\n\nDu får svar innen 18. desember.\n\nVennlig hilsen  \nFatima", vedlegg: ["vedtak.pdf"], skriv: { t: 0 }, erstatt: [{ t: 4, fra: "desember", til: "januar" }], send: 6, status: { t: 6.3, tekst: "Sendt kl. 08.07" } },
  {
    type: "kalender", id: "kal", visning: "uke", dager: ["Man 7.", "Tir 8."], naa: "10.20", avtaler: [{ dag: 0, start: "09.00", slutt: "10.00", tittel: "Teammøte" }],
    ledig: [{ dag: 1, start: "13.00", slutt: "14.00", t: 2 }], periode: { t: 1, fraDag: 0, tilDag: 1, tekst: "Frist" }, uthev: [{ t: 3, avtale: 0 }],
  },
  {
    type: "mappe", id: "mappe", sti: "~/Byggesak", tre: ["Dokumenter", "Byggesak"], papirkurv: true,
    filer: [{ navn: "notat.docx", storrelse: "24 kB", endres: 2 }, { navn: "Vedlegg/" }, { navn: "vedtak.docx", ny: true, t: 1 }, { navn: "gammelt.docx", borte: 3 }], uthev: [{ t: 4, fil: "vedtak.docx" }],
  },
  { type: "kodeeditor", id: "skript", filnavn: "figur.py", sprak: "python", kode: "import pandas as pd\n\nsvar = pd.read_excel(\"x.xlsx\")\nprint(svar)", skriv: { t: 0, fraLinje: 3 }, diff: { t: 3, linjer: [{ nr: 4, type: "fjernet" }] }, uthev: [{ t: 4, linjer: [1, 3] }], rull: [{ t: 5, til: 6, tilLinje: 3 }] },
  { type: "terminal", id: "term", tittel: "Terminal", linjer: [{ t: 0.5, type: "kommando", tekst: "python3 figur.py" }, { t: 1.5, type: "utdata", tekst: "Leste 430 rader.\nFerdig." }, { t: 2, type: "ok", tekst: "Lagret figur.png" }, { t: 2.2, type: "feil", tekst: "Fant ikke fila" }] },
  { type: "diagram", id: "soyle", variant: "soyle", tittel: "Søknader", kategorier: ["Jan", "Feb"], serier: [{ navn: "2026", verdier: [42, 38] }, { navn: "2025", verdier: [35, 33] }], verdietiketter: true, uthev: [{ t: 2, indeks: 1 }] },
  { type: "diagram", id: "linje", variant: "linje", kategorier: ["Uke 1", "Uke 2"], serier: [{ navn: "Søvn", verdier: [7.2, 6.8] }], desimaler: 1 },
  { type: "diagram", id: "ligg", variant: "liggendeSoyle", kategorier: ["Forelesning", "Pensum"], serier: [{ navn: "Skår", verdier: [4.2, 3.4] }], verdiakse: { tittel: "Skår", min: 0, max: 5, steg: 1 } },
  { type: "diagram", id: "plott", variant: "spredning", punkter: [[1, 7], [2, 6.5], [3, 6]], kategoriakse: { tittel: "Skjermtid" }, verdiakse: { tittel: "Søvn" } },
  { type: "kort", id: "case", etikett: "Case", ikon: "Epost", tittel: "Svar på innsynskrav", tekst: "Fjordvikposten ber om innsyn." },
  { type: "kort", id: "lapp", stil: "lapp", tittel: "Hvorfor sover ungdom dårligere?" },
  { type: "kort", id: "merknad", stil: "merknad", tittel: "Oppgi KI-bruken" },
  { type: "varsel", id: "varsel", tittel: "Planlagt oppgave ferdig", tekst: "Ligger i dagsoversikt.md." },
  { type: "lovkort", id: "kortet", variant: "kort", lov: "Offentleglova", paragraf: "14", overskrift: "Organinterne dokument", ledd: ["Eit organ kan gjere unntak frå innsyn."], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" }, uthev: [{ t: 1, ledd: 0, tekst: "unntak frå innsyn" }] },
  { type: "lovkort", id: "dialogen", lov: "Offentleglova", paragraf: "14", ledd: ["Eit organ kan gjere unntak frå innsyn.", { punkter: ["a", "b"] }], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" }, uthev: [{ t: 1, ledd: 0 }] },
  { type: "appvindu", id: "nett", variant: "nettleser", tittel: "Søk", adresse: "bibliotek.example/sok", sok: { t: 1, tekst: "søvn" }, knapper: ["Søk"], trykk: { t: 2, knapp: "Søk" }, innhold: [{ type: "overskrift", tekst: "Treff" }], rader: [{ celler: ["Rapport", "2025"], t: 2.3 }] },
  { type: "appvindu", id: "arkiv", variant: "app", tittel: "Sak- og arkivsystem", felt: [{ etikett: "Sak", verdi: "2026/1184", t: 1 }], knapper: ["Avbryt", "Journalfør"] },
  { type: "appvindu", id: "lagre", variant: "dialog", tittel: "Lagre som", felt: [{ etikett: "Navn", verdi: "rapport.pdf" }], knapper: ["Avbryt", "Lagre"] },
] as unknown as Snuttelement[];

const FORVENTET: Record<string, string[]> = {
  // Med avsnittsnummer er blokk:N lik ¶N: avsnittet er ¶1, streken ¶2 og punktene ¶3.
  brev: ["side", "tittel", "blokk:1", "blokk:2", "blokk:3", "merk:fire", "merk:lov", "kommentar:0"],
  pdf: ["side", "tittel", "blokk:0", "merk:funn"],
  tall: ["rad:0", "rad:1", "kolonne:0", "kolonne:1", "celle:0:0", "celle:1:1"],
  ark: ["formellinje", "celle:A1", "celle:D3", "kolonne:A", "kolonne:D", "rad:1", "rad:3", "rad:4", "omrade:A3:D3"],
  inn: ["filter", "rad:0", "rad:1"],
  svar: ["emne", "mottaker", "tekst", "vedlegg:0", "send", "status"],
  kal: ["dag:0", "dag:1", "avtale:0", "ledig:0", "periode"],
  mappe: ["sti", "papirkurv", "fil:notat.docx", "fil:Vedlegg/", "fil:vedtak.docx", "fil:gammelt.docx"],
  skript: ["fane", "linje:1", "linje:4", "linjer:1-3"],
  term: ["linje:1", "linje:3"],
  soyle: ["plott", "akse", "soyle:0", "soyle:1", "soyle:1:0", "kategori:1"],
  linje: ["plott", "punkt:0:0", "punkt:0:1"],
  ligg: ["plott", "soyle:0", "kategori:1"],
  plott: ["plott", "akse", "punkt:0", "punkt:2"],
  case: ["kort"],
  lapp: ["kort"],
  merknad: ["kort"],
  varsel: ["varsel"],
  kortet: ["kort", "ledd:0", "uthev:0", "lovdata"],
  dialogen: ["kort", "ledd:0", "ledd:1", "uthev:0", "kopier", "lovdata"],
  nett: ["adresse", "sok", "innhold", "rad:0", "knapp:Søk"],
  arkiv: ["felt:0", "knapp:Avbryt", "knapp:Journalfør"],
  lagre: ["felt:0", "knapp:Lagre"],
};

test("A2b-primitivene: ankere, ingen tekster i tekstsporet og ingen meldinger for gyldige elementer", () => {
  for (const e of A2B) {
    const { p, k, ankere, tegn } = byggEl(e);
    const id = e.id ?? "";
    assert.deepEqual(mangler(ankere, FORVENTET[id] ?? []), [], `${e.type} «${id}»: ankere som mangler`);
    assert.deepEqual(k.meldinger, [], `${e.type} «${id}»: meldinger`);
    assert.deepEqual(p.tekster?.(e as never) ?? [], [], `${e.type}: tekster`);
    // tegn() uten DOM (refs er ikke satt på serveren) skal ikke krasje.
    for (const t of [0, 1.5, 3.2, 6.5, 30]) tegn(t, { t, redusert: false });
    tegn(2, { t: 2, redusert: true });
  }
});

test("standard plass og inn/ut for primitivene, og RESERVEPLASS", () => {
  const plass = (type: Snuttelement["type"]) => hentPrimitiv(type)?.standard.plass;
  assert.equal(plass("mappe"), "venstre");
  assert.equal(plass("lovkort"), "hoyre");
  assert.equal(plass("appvindu"), "vindu");
  assert.deepEqual(plass("varsel"), [1376, 56, 448, 184]);
  assert.deepEqual(plass("kort"), [660, 340, 600, 360]);
  for (const type of ["dokument", "artikkel", "tabell", "regneark", "innboks", "epost", "kalender", "kodeeditor", "terminal", "diagram", "kort"] as const) {
    const inn = hentPrimitiv(type)?.standard.inn;
    assert.ok(inn && inn !== "ingen" && inn.type === "loft" && inn.varighet === 0.5 && inn.kurve === "utmyk", `${type}: løft inn 0,5 s utmyk`);
  }
  const v = hentPrimitiv("varsel")!.standard;
  assert.ok(v.inn !== "ingen" && v.inn.type === "glid" && v.inn.side === "hoyre" && v.inn.avstand === 24);
  assert.ok(v.ut !== "ingen" && v.ut.type === "glid" && v.ut.avstand === 16);
});

test("feil i elementet meldes til forfatteren i stedet for å krasje", () => {
  const sjekk = (e: unknown, ord: RegExp) => {
    const { k } = byggEl(e as Snuttelement);
    assert.ok(k.meldinger.some((m) => ord.test(m)), `${JSON.stringify(k.meldinger)} skal inneholde ${ord}`);
  };
  sjekk({ type: "dokument", tittel: "X", blokker: [{ type: "avsnitt", tekst: "Hei" }], markeringer: [{ id: "a", t: 0, tekst: "finnes ikke" }] }, /Fant ikke markeringen «finnes ikke»/);
  sjekk({ type: "dokument", tittel: "X", blokker: [{ type: "avsnitt", tekst: "Hei" }], erstatt: [{ t: 0, fra: "borte", til: "her" }] }, /rettingen av «borte»/);
  sjekk({ type: "dokument", tittel: "X", blokker: [{ type: "avsnitt", tekst: "Hei" }], kommentarer: [{ t: 0, ved: "ukjent", tekst: "?" }] }, /markeringen «ukjent»/);
  sjekk({ type: "regneark", kolonner: ["A"], rader: [[1]], formler: [{ t: 0, celle: "F9", tekst: "=1", resultat: 1 }] }, /utenfor regnearket/);
  sjekk({ type: "regneark", kolonner: ["A"], rader: [[1]], uthev: [{ t: 0, omrade: "rot" }] }, /Området «rot»/);
  sjekk({ type: "kalender", dager: ["Man"], avtaler: [{ dag: 3, start: "10.00", slutt: "09.00", tittel: "X" }] }, /dag 3 finnes ikke/);
  sjekk({ type: "kodeeditor", filnavn: "a.py", sprak: "python", kode: "x = 1", diff: { t: 0, linjer: [{ nr: 9, type: "ny" }] } }, /linje 9 finnes ikke/);
  sjekk({ type: "diagram", variant: "soyle", kategorier: ["A"], serier: [{ navn: "S", verdier: [1], farge: "signal" }] }, /Rødt brukes aldri/);
  sjekk({ type: "kort", tittel: "X", ikon: "Epsot" }, /Mente du «Epost»/);
  sjekk({ type: "appvindu", tittel: "X", knapper: ["OK"], trykk: { t: 1, knapp: "Lagre" } }, /fant ikke knappen «Lagre»/);
  sjekk({ type: "lovkort", lov: "L", paragraf: "1", ledd: ["Tekst."], kilde: { lov: "l", paragraf: "1", kontrollert: "x" }, uthev: [{ t: 0, ledd: 0, tekst: "mangler" }] }, /Fant ikke «mangler»/);
  sjekk({ type: "innboks", rader: [{ fra: "A", emne: "B", tid: "1" }], valgt: [{ t: 0, rad: 4 }] }, /rad 4 finnes ikke/);
  sjekk({ type: "mappe", sti: "~", filer: [{ navn: "a.txt" }], uthev: [{ t: 0, fil: "b.txt" }] }, /fant ikke fila «b.txt»/);
});

test("tekst med stil, markeringer på tvers av fet tekst, og ord for ord", () => {
  assert.deepEqual(dok._intern.tolkInline("Det **er** *viktig* `kode`"), [
    { tekst: "Det " }, { tekst: "er", fet: true }, { tekst: " " }, { tekst: "viktig", kursiv: true }, { tekst: " " }, { tekst: "kode", kode: true },
  ]);
  assert.equal(dok._intern.renTekst("**¶3:** Kilde?"), "¶3: Kilde?");
  // Markeringen «¶3: Kilde» går over grensen mellom fet og vanlig tekst.
  const { html, k } = byggEl({ type: "dokument", id: "d", tittel: "T", blokker: [{ type: "avsnitt", tekst: "**¶3:** Kilde for tallet?" }], markeringer: [{ id: "m", t: 0, tekst: "¶3: Kilde" }] } as unknown as Snuttelement);
  assert.deepEqual(k.meldinger, []);
  assert.match(html, /data-anker="merk:m"><strong>¶3:<\/strong><span> Kilde<\/span><\/span>/);
  // Skriving ord for ord: hvert ord er et eget spenn, og grå linjer teller som enheter.
  const ordvis = byggEl({ type: "dokument", id: "d", tittel: "T", skriv: { t: 0 }, blokker: [{ type: "avsnitt", tekst: "Tre små ord" }, { type: "strek", linjer: 2 }] } as unknown as Snuttelement);
  assert.equal((ordvis.html.match(/class="sn-ord-s"/g) ?? []).length, 3);
  assert.equal(dok.ordplan(5, 10, 1).length, 5);
  for (const s of ["12 450", "7,1 t", "−0,31", "25 %", "400"]) assert.ok(dok.erTall(s), s);
  for (const s of ["Elever", "Uke 3", ""]) assert.ok(!dok.erTall(s), s);
});

test("regneark formaterer som norsk Excel og kjenner cellenavn", () => {
  assert.equal(ra.formaterTall(12450.5, 2), "12 450,50");
  assert.equal(ra.formaterTall(-0.314, 2), "−0,31");
  assert.equal(ra.formaterTall(-0.001, 2), "0,00");
  assert.equal(ra.formaterCelle(1200, "kr", undefined), "kr 1 200,00");
  assert.equal(ra.formaterCelle(0.25, "prosent", undefined), "25 %");
  assert.equal(ra.formaterCelle(7.15, "tall", 1), "7,2");
  assert.equal(ra.formaterCelle(3.25, undefined, undefined), "3,25");
  assert.equal(ra.formaterCelle(null, "tall", 0), "");
  assert.equal(ra.formaterCelle("Lønn", "tekst", 0), "Lønn");
  assert.deepEqual([0, 25, 26, 51, 701].map(ra.kolonnebokstav), ["A", "Z", "AA", "AZ", "ZZ"]);
  assert.deepEqual(ra.tolkCelle("B4"), { kol: 1, rad: 4 });
  assert.deepEqual(ra.tolkCelle("aa10"), { kol: 26, rad: 10 });
  assert.equal(ra.tolkCelle("4B"), null);
  // Resultatet av formelen får plass i kolonnen (bredden regnes med resultatet).
  const { html } = byggEl({ type: "regneark", id: "a", kolonner: ["Post", "Avvik"], rader: [["Reiser", null]], format: ["tekst", "kr"], formler: [{ t: 0, celle: "B2", tekst: "=1", resultat: 118400 }] } as unknown as Snuttelement);
  const bredde = Number(/class="sn-ra-celle tall" style="width:([\d.]+)px"/.exec(html)?.[1]);
  assert.ok(bredde >= Array.from("kr 118 400,00").length * 12.6, `bredden ${bredde}`);
});

test("koden fargelegges uten nye farger, og innrykk og linjeskift gir riktige skrivetider", () => {
  const t = kode.fargelegg('svar = pd.read_excel("x.xlsx")  # les', "python");
  assert.deepEqual(t.filter((x) => x.art).map((x) => [x.art, x.tekst]), [["funksjon", "read_excel"], ["streng", '"x.xlsx"'], ["kommentar", "# les"]]);
  assert.deepEqual(kode.fargelegg("SELECT navn FROM t WHERE x = 3", "sql").filter((x) => x.art).map((x) => x.art), ["nokkel", "nokkel", "nokkel", "tall"]);
  assert.deepEqual(kode.fargelegg("for (const x of y) f(x); // ok", "typescript").filter((x) => x.art).map((x) => x.art), ["nokkel", "nokkel", "nokkel", "funksjon", "kommentar"]);
  assert.equal(kode.fargelegg("# Tittel", "markdown")[0].art, "nokkel");
  // Innrykk kommer med en gang, linjeskift gir 0,15 s pause.
  const tider = kode.kodetider("a\n    b", 40, 0);
  assert.equal(tider.length, 7);
  assert.equal(tider[3], tider[4]);
  assert.ok(tider[2] - tider[1] >= 0.15 && tider[2] - tider[1] < 0.2);
  assert.equal(tider[2], tider[5]);
  assert.ok(tider[6] > tider[5]);
});

test("diagramaksen, klokkeslett i kalenderen og initialer i e-posten", () => {
  assert.equal(dia.pentSteg(55, 5), 20);
  assert.equal(dia.pentSteg(40, 5), 10);
  assert.equal(dia.pentSteg(4.2, 5), 1);
  assert.deepEqual(dia.akse([42, 55]), { min: 0, max: 60, steg: 20 });
  assert.deepEqual(dia.akse([6.4, 7.8], { min: 6, max: 8, steg: 0.5 }, false), { min: 6, max: 8, steg: 0.5 });
  assert.equal(kal.klokke("10.20"), 10 + 20 / 60);
  assert.equal(kal.klokke("8"), 8);
  assert.ok(Number.isNaN(kal.klokke("kl. 8")));
  assert.equal(ep.initialer("Innbygger B (oppdiktet)"), "IB");
  assert.equal(ep.initialer("Fatima Ali"), "FA");
  assert.equal(ep.initialer("oppvekst@fjordvik.example"), "OE");
});

test("eksempelfilmene: alle ankere i A2b-primitivene som pekeren, kameraet og regien sikter på, finnes", () => {
  const dir = path.join(ROT, "test/fixtures/snutter");
  let sjekket = 0;
  for (const fil of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const snutt = JSON.parse(fs.readFileSync(path.join(dir, fil), "utf8")) as Snutt;
    for (const scene of snutt.scener) {
      const mal = [
        ...(scene.peker ?? []).map((n) => n.mal),
        ...(scene.kamera ?? []).map((n) => n.mal),
        ...scene.elementer.flatMap((e) => ("mal" in e && typeof e.mal === "string" ? [e.mal] : [])),
      ].filter((m): m is string => typeof m === "string");
      for (const e of scene.elementer) {
        if (e.type === "leivVindu" || !e.id || !(Object.keys(FORVENTET).length && hentPrimitiv(e.type))) continue;
        const egne = mal.filter((m) => m.startsWith(`${e.id}.`)).map((m) => m.slice(e.id!.length + 1));
        if (!egne.length) continue;
        const { ankere, k } = byggEl(e);
        assert.deepEqual(k.meldinger, [], fil);
        sjekket += egne.length;
        assert.deepEqual(mangler(ankere, egne), [], `${fil} «${e.id}»: ankere som mangler`);
      }
    }
  }
  assert.ok(sjekket >= 3, `fant ankere å sjekke (${sjekket})`);
});

test("A2b-primitivene tegner bare fra t (ingen klokke, tilfeldighet eller tidtakere)", () => {
  const dir = path.join(ROT, "ui/src/snutt/primitiver");
  for (const fil of ["dokument.tsx", "regneark.tsx", "epost.tsx", "kalender.tsx", "mappe.tsx", "kode.tsx", "diagram.tsx", "kort.tsx"]) {
    const ra = fs.readFileSync(path.join(dir, fil), "utf8");
    const kilde = ra.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    for (const forbudt of ["Date.now", "new Date", "Math.random", "performance.now", "setTimeout", "setInterval", "requestAnimationFrame", "useState", "useEffect", "getBoundingClientRect", "offsetHeight", "offsetWidth", "scrollTop"]) {
      assert.ok(!kilde.includes(forbudt), `${fil}: ${forbudt}`);
    }
    // Bare dokumentets rulling leser layout (offsetTop til blokken), se rullTil().
    assert.equal(kilde.includes("offsetTop"), fil === "dokument.tsx", `${fil}: offsetTop`);
    assert.ok(ra.startsWith("/** @jsxRuntime automatic */"), `${fil}: første linje`);
  }
});

test("Leiv-svar: tabellradene har ankere (svar.tabell.rad:N, N fra 0 uten overskriftsraden)", () => {
  const s = lagStrom("Her:\n\n| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\nOg en til:\n\n| C |\n|---|\n| 5 |", "svar2");
  const ankere = [...s.html.matchAll(/data-anker="([^"]*)"/g)].map((m) => m[1]);
  // T24: hode, kolonner (overskriftscellene) og celler i tillegg til radene. Alt er nullbasert.
  assert.deepEqual(ankere, [
    "svar2.avsnitt:0", "svar2.tabell", "svar2.tabell.hode", "svar2.tabell.kolonne:0", "svar2.tabell.kolonne:1",
    "svar2.tabell.rad:0", "svar2.tabell.celle:0:0", "svar2.tabell.celle:0:1", "svar2.tabell.rad:1", "svar2.tabell.celle:1:0", "svar2.tabell.celle:1:1",
    "svar2.avsnitt:1", "svar2.tabell:1", "svar2.tabell:1.hode", "svar2.tabell:1.kolonne:0", "svar2.tabell:1.rad:0", "svar2.tabell:1.celle:0:0",
  ]);
  // Kolonneankeret er overskriftscellen med data-sn-kolonne: motoren måler hele kolonnen (ankerrekt.ts).
  assert.match(s.html, /<th data-anker="svar2\.tabell\.kolonne:1" data-sn-kolonne="1">/);
});

test("markering og retting av samme utdrag, lovkortets utdrag og varselets plass", async () => {
  const { html, k } = byggEl({ type: "dokument", id: "d", tittel: "T", blokker: [{ type: "avsnitt", tekst: "Hei. Jeg var fastlege i 30 år." }], markeringer: [{ id: "s", t: 1, til: 3, tekst: "Jeg var fastlege i 30 år." }], erstatt: [{ t: 3, fra: "Jeg var fastlege i 30 år.", til: "" }] } as unknown as Snuttelement);
  assert.deepEqual(k.meldinger, []);
  assert.match(html, /class="sn-retting"><span class="sn-retting-fra"><span class="sn-merk m-gul" data-anker="merk:s">/);
  const { tilpassKort } = await import("../ui/src/snutt/primitiver/kort.tsx");
  const lang = "Dersom det må ventes at det vil ta uforholdsmessig lang tid før en henvendelse kan besvares, skal det forvaltningsorganet som mottok henvendelsen, snarest mulig gi et foreløpig svar. I svaret skal det gjøres rede for grunnen til at henvendelsen ikke kan behandles tidligere, og såvidt mulig angis når svar kan ventes. Foreløpig svar kan unnlates dersom det må anses som åpenbart unødvendig.";
  const kortet = { type: "lovkort", variant: "kort", plass: [1304, 200, 520, 460], lov: "Forvaltningsloven", paragraf: "11a", overskrift: "saksbehandlingstid, foreløpig svar", ledd: [lang], kilde: { lov: "forvaltningsloven", paragraf: "11a", kontrollert: "2026-11-30" }, uthev: [{ t: 1, ledd: 0, tekst: "snarest mulig gi et foreløpig svar" }] } as never;
  const r = tilpassKort(kortet, [0]);
  assert.ok(r.skrift >= 18 && r.skrift <= 24);
  assert.equal(r.e.ledd[0], "Dersom det må ventes at det vil ta uforholdsmessig lang tid før en henvendelse kan besvares, skal det forvaltningsorganet som mottok henvendelsen, snarest mulig gi et foreløpig svar. …");
  assert.equal(tilpassKort({ ...(kortet as object), plass: "hoyre" } as never, [0]).e.ledd[0], lang, "i en stor plass står hele leddet");
  assert.deepEqual(hentPrimitiv("varsel")?.standard.plass, [1376, 56, 448, 184]);
});

/* ---------- Visningene i filmene ligner appen ---------- */

const enVisning = (visning: object, ekstra: object = {}) =>
  ({ type: "leivVindu", id: "app", sidepanel: false, visninger: [{ fra: 0, visning }], ...ekstra }) as unknown as LeivVindu;

test("Koblinger: navnene fra appens katalog, «Anbefalt», «Andre verktøy» og ⓘ ved tittelen", async () => {
  const { KOBLINGSKATALOG } = await import("../ui/src/snutt/primitiver/leiv/sider.tsx");
  const { KATALOG: APPKATALOG } = await import("../src/koblinger/katalog.ts");
  assert.deepEqual(
    KOBLINGSKATALOG.map((o) => [o.navn, !!o.anbefalt]),
    APPKATALOG.map((o) => [o.navn, !!o.anbefalt]),
    "listen i filmen er lik koblingskatalogen i appen",
  );
  const { html, k } = bygg(enVisning({ type: "koblinger", kategorier: [{ tittel: "E-post og kalender", koblinger: [{ navn: "Gmail" }, { navn: "iCloud Mail" }] }, { tittel: "Verktøy", koblinger: [{ navn: "GitHub" }] }] }));
  assert.deepEqual(k.meldinger, []);
  assert.match(html, /Gmail<\/span><span class="etikett marine">Anbefalt</);
  assert.doesNotMatch(html, /iCloud Mail<\/span><span class="etikett marine">/);
  assert.match(html, />Andre verktøy</);
  assert.match(html, /<h1 class="sd-tittel">Koblinger<span class="info"><span class="info-knapp">/);
  const feil = bygg(enVisning({ type: "koblinger", kategorier: [{ tittel: "E-post og kalender", koblinger: [{ navn: "Microsoft 365" }] }] })).k.meldinger;
  assert.equal(feil.length, 1);
  assert.match(feil[0], /«Microsoft 365» finnes ikke i appens katalog\. Mente du «Microsoft 365 og Outlook»\?/);
});

test("Lovsøk, Planlagt og Ferdigheter har ⓘ ved tittelen som i appen, og treffet viser «Lov – kort»", () => {
  const lov = bygg(enVisning({ type: "lovsok", treff: [{ t: 0, lov: "Offentleglova", kort: "offl", aar: "2006", paragraf: "14", utdrag: "Eit organ kan gjere unntak." }] })).html;
  assert.match(lov, /<h1 class="sd-tittel">Lovsøk<span class="info">/);
  assert.match(lov, /class="lo-lov">Offentleglova – offl</);
  assert.match(lov, /class="knapp tekst ikonknapp liten"><svg/, "oppdater-knappen øverst til høyre");
  assert.match(bygg(enVisning({ type: "planlagt", oppgaver: [{ navn: "A", nar: "Hverdager kl. 07.30" }] })).html, /<h1 class="sd-tittel">Planlagt<span class="info">/);
  assert.match(bygg(enVisning({ type: "ferdigheter", ferdigheter: [{ tittel: "Klarspråk", kategori: "skriving" }] })).html, /<h1 class="sd-tittel">Ferdigheter<span class="info">/);
});

test("Planlagt: «Anbefalt» bare på en ny oppgave, og da på «Bare lese og lage utkast» (anbefaltTillatelse uten mal)", () => {
  const skjema = (navn: unknown) => ({ type: "planlagt", skjema: { fra: 0, navn, oppdrag: "Les e-posten.", tidsplan: { type: "ukentlig", dager: [1], klokkeslett: "07:30" }, forhandsvisning: "Hver mandag kl. 07.30", tilgang: "filer" } });
  const ny = bygg(enVisning(skjema({ t: 1, tekst: "Morgenoversikt" }))).html;
  assert.match(ny, /Bare lese og lage utkast<\/span><span class="etikett marine">Anbefalt</);
  assert.doesNotMatch(ny, /arbeidsmappen<\/span><span class="etikett marine">Anbefalt/);
  assert.match(ny, /Tilgang<span class="info">/);
  const lagret = bygg(enVisning(skjema("Morgenoversikt"))).html;
  assert.doesNotMatch(lagret, /Anbefalt/, "en lagret oppgave har ikke «Anbefalt»");
});

test("plussmenyen får plass i vinduet, ellers sier primitiven fra (ingen stille klipping)", async () => {
  const { PLUSSMENY_HOYDE } = await import("../ui/src/snutt/primitiver/leiv/popovere.tsx");
  assert.equal(PLUSSMENY_HOYDE, 207);
  const forside = (hendelser: object[], t: number) =>
    enVisning({ type: "forside", skrivefelt: { hendelser } }, { popovere: [{ type: "plussmeny", t, til: t + 2 }] });
  assert.deepEqual(bygg(forside([], 1)).k.meldinger, [], "uten brikker får menyen plass under feltet");
  const trang = bygg(forside([{ type: "snarvei", t: 0.5, navn: "Referat" }], 2)).k.meldinger;
  assert.equal(trang.length, 1);
  assert.match(trang[0], /Plussmenyen får ikke plass under feltet på forsiden \(186 av 207 app-px\)/);
  assert.deepEqual(bygg(forside([{ type: "snarvei", t: 5, navn: "Referat" }], 2)).k.meldinger, [], "brikker som kommer etter menyen, teller ikke");
  const samtale = enVisning({ type: "samtale", tittel: "x", meldinger: [] }, { popovere: [{ type: "plussmeny", t: 1, til: 3 }] });
  assert.deepEqual(bygg(samtale).k.meldinger, [], "i samtalen åpner menyen oppover, med god plass");
});

test("verktøylinjen svarer når kortet lukkes (0,25 s etter Tillat/Avslå), ikke i selve klikket", () => {
  const send = { type: "verktoy", t: 1, ferdig: 9, steg: [{ t: 1, verktoy: "skriv_fil", fil: "a.md" }, { t: 4, verktoy: "epost-1__epost_send", mottaker: "a@b.example" }] } as never;
  const g1 = { type: "godkjenning", t: 1.2, verktoy: "skriv_fil", fil: "a.md", svar: { t: 3, valg: "tillat" } } as never;
  const g2 = { type: "godkjenning", t: 4.2, verktoy: "epost-1__epost_send", mottaker: "a@b.example", svar: { t: 6, valg: "avsla" } } as never;
  const { linje } = _intern.planleggVerktoy(send, [g1, g2]);
  assert.equal(linje(6).tekst, "Brukte 1 verktøy", "i klikket venter linjen fortsatt");
  assert.equal(linje(6.24).tekst, "Brukte 1 verktøy");
  assert.equal(linje(6.25).tekst, "Brukte 1 verktøy · 1 avslått");
});

test("knapperaden (Kopier, vask, Prøv igjen) står nederst i turen, som Handlinger i Logg.tsx", () => {
  const meldinger = [
    { type: "bruker", t: 0, tekst: "Les filen." },
    { type: "leiv", id: "svar1", t: 0.5, tekst: "Jeg leser filen." },
    { type: "verktoy", id: "v1", t: 1, ferdig: 3, steg: [{ t: 1, verktoy: "les_fil", fil: "a.txt" }] },
  ];
  const { html } = bygg(enVisning({ type: "samtale", tittel: "x", meldinger }));
  const knapper = html.indexOf('data-anker="svar1.knapper"');
  const linje = html.indexOf('data-anker="v1"');
  assert.ok(knapper > 0 && linje > 0 && knapper > linje, "knappene står etter verktøylinjen, nederst i turen");
  // Turen er ikke ferdig før godkjenningen er besvart.
  const { deler } = _intern.planlegg(_intern.medIder([...meldinger, { type: "godkjenning", t: 2, verktoy: "skriv_fil", fil: "b.md" }] as never), 0, 60);
  assert.equal((deler.find((d) => "meldinger" in d) as { slutt: number }).slutt, 60, "ubesvart godkjenning: turen varer til scenen slutter, og knappene vises ikke");
});

test("regneark: formelcellen får en største bredde, så redigeringsboksen bryter linjen ved arkets kant", () => {
  const { html } = byggEl({ type: "regneark", id: "r", plass: [120, 96, 1180, 760], kolonner: ["A", "B"], rader: [[1, null]], formler: [{ t: 1, celle: "B2", tekst: "=GJENNOMSNITTHVIS(A2:A431;\"x\";A2:A431)", resultat: 1 }] } as unknown as Snuttelement);
  const m = html.match(/data-anker="celle:B2"/);
  assert.ok(m);
  assert.match(html, /--sn-ra-maks:\d+px[^"]*" data-anker="celle:B2"|data-anker="celle:B2"[^>]*--sn-ra-maks/);
  const css = fs.readFileSync(path.join(ROT, "ui/src/stiler/snutt.css"), "utf8");
  assert.match(css, /\.sn-ra-celle\.skriver \.sn-ra-innhold \{[^}]*max-width: var\(--sn-ra-maks/);
  assert.match(css, /\.sn-tekst\.etikett \{[^}]*background: none/, "tekstprimitivens etikett får ikke appens grå pille");
  assert.match(css, /\.sn-lv \.kp-slippsone \{[^}]*backdrop-filter: none/, "ingen backdrop-filter i scenen");
});

/* ---------- Detaljer i primitivene ---------- */

test("lovkort: utheving i et ledd med punkter markerer alle punktene, eller punktet med teksten", () => {
  const kilde = { lov: "barnehageloven", paragraf: "8", kontrollert: "2026-11-30" };
  const punkter = { punkter: ["eierforhold", "formål, jf. §§ 1 og 1 a", "opptakskriterier"], nummerering: "a" };
  const lov = (uthev: object[], variant = "kort") => byggEl({ type: "lovkort", id: "lk", variant, lov: "Barnehageloven", paragraf: "8", ledd: ["Første ledd.", punkter], kilde, uthev } as unknown as Snuttelement);
  // Uten tekst: alle punktene får markøren, og ankeret uthev:0 er leddet.
  const alle = lov([{ t: 1, ledd: 1 }]);
  assert.deepEqual(alle.k.meldinger, []);
  assert.equal((alle.html.match(/class="sn-merk m-gul"/g) ?? []).length, 3);
  assert.ok(alle.ankere.has("ledd:1"));
  // Med tekst: bare utdraget i punktet som har det.
  const en = lov([{ t: 1, ledd: 1, tekst: "opptakskriterier" }]);
  assert.deepEqual(en.k.meldinger, []);
  assert.match(en.html, /<span class="sn-lk-punktmerke">c\.<\/span><span><span class="sn-merk m-gul" data-anker="uthev:0">opptakskriterier<\/span>/);
  // Teksten finnes ikke: rødt merke i stedet for at uthevingen forsvinner stille.
  const feil = lov([{ t: 1, ledd: 1, tekst: "åpningstid" }]);
  assert.equal(feil.k.meldinger.length, 1);
  assert.match(feil.k.meldinger[0], /Fant ikke «åpningstid» i punktene i ledd 2/);
  // Dialogen: tittelen som i Lovsøk («Lov – kort § n»), «a.» som i Lovdata, og «Kopier» med ikon.
  const dialog = byggEl({ type: "lovkort", id: "lk", variant: "dialog", plass: [384, 96, 1152, 800], lov: "Offentleglova", kort: "offl", paragraf: "14", ledd: [{ punkter: ["a", "b"], nummerering: "a" }], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" } } as unknown as Snuttelement);
  assert.match(dialog.html, /<h3>Offentleglova – offl § 14<\/h3>/);
  assert.match(dialog.html, /<span class="lo-punktmerke">a\.<\/span>/);
  assert.match(dialog.html, /kopier-knapp" data-anker="kopier"><svg[^>]*>.*<\/svg>Kopier</);
});

test("Lovsøk: paragrafen har tittelen fra appen, «a.» og utheving i punktene", () => {
  const { html, k, ankere } = bygg(enVisning({ type: "lovsok", paragraf: { t: 0, lov: "Offentleglova", kort: "offl", paragraf: "14", ledd: ["Første.", { punkter: ["dokument som berre gjeld faktiske opplysningar", "presentasjonar"], nummerering: "a" }], kilde: { lov: "offentleglova", paragraf: "14", kontrollert: "2026-11-30" }, uthev: [{ t: 1, ledd: 1, tekst: "faktiske opplysningar" }, { t: 2, ledd: 1 }] } }));
  assert.deepEqual(k.meldinger, []);
  assert.match(html, /<h3>Offentleglova – offl § 14<\/h3>/);
  assert.match(html, /<span class="lo-punktmerke">b\.<\/span>/);
  assert.ok(ankere.has("paragraf.uthev:0"));
  assert.match(html, /data-anker="paragraf\.uthev:0">faktiske opplysningar</);
  assert.match(html, /data-anker="paragraf\.kopier"><svg/);
});

test("Planlagt: «Ny oppgave» også fra et eksempel, navnet bare når skjemaet redigerer en oppgave i listen", () => {
  const skjema = { fra: 1, navn: "Morgenoversikt", oppdrag: "Les e-posten.", tidsplan: { type: "ukentlig", dager: [1], klokkeslett: "07:30" }, forhandsvisning: "Hver mandag kl. 07.30", tilgang: "les" };
  const ny = bygg(enVisning({ type: "planlagt", eksempler: true, skjema })).html;
  assert.match(ny, /<h1 class="sd-tittel pl-tittel">Ny oppgave<\/h1>/);
  const rediger = bygg(enVisning({ type: "planlagt", oppgaver: [{ navn: "Morgenoversikt", nar: "Hverdager kl. 07.30" }], skjema })).html;
  assert.match(rediger, /<h1 class="sd-tittel pl-tittel">Morgenoversikt<\/h1>/);
  // Skjemaet er en egen side: ingen glid inn over listen (via, som sidebyttet i vinduet).
  const kilde = fs.readFileSync(path.join(ROT, "ui/src/snutt/primitiver/leiv/sider.tsx"), "utf8");
  assert.match(kilde, /const skjemaV = Math\.min\(seg\(t, s\.fra \+ 0\.13, s\.fra \+ 0\.26\)/);
  assert.match(kilde, /const listeV = t < s\.fra \? 1 : t < til \? 1 - seg\(t, s\.fra, s\.fra \+ 0\.13\)/);
});

test("Koblinger: en tilkoblet kobling kan ha sitt eget navn, og «Tilkoblet» kommer med den første raden", async () => {
  const { katalogFor } = await import("../ui/src/snutt/primitiver/leiv/sider.tsx");
  assert.equal(katalogFor("Microsoft 365 (jobb)"), "Microsoft 365 og Outlook");
  assert.equal(katalogFor("Gmail (ola@eksempel.no)"), "Gmail");
  assert.equal(katalogFor("Outlook"), "Microsoft 365 og Outlook");
  assert.equal(katalogFor("Statistisk sentralbyrå (SSB)"), "Statistisk sentralbyrå (SSB)");
  assert.equal(katalogFor("Noe helt annet"), undefined);
  const { html, k } = bygg(enVisning({ type: "koblinger", tilkoblet: [{ navn: "Microsoft 365 (jobb)", status: "Tilkoblet", verktoy: 9, regel: "Spør ved endringer", t: 4 }], kategorier: [{ tittel: "E-post og kalender", koblinger: [{ navn: "Microsoft 365 og Outlook" }] }] }));
  assert.deepEqual(k.meldinger, [], "et fritt navn gir ikke rødt merke");
  assert.match(html, /<section class="kb-seksjon" style="display:none"><h2 class="kb-overskrift">Tilkoblet<\/h2>/);
  assert.match(html, /Microsoft 365 og Outlook<\/span><span class="etikett marine">Anbefalt<\/span><span class="kb-lagt-til" style="display:none">/, "haken i katalogen kommer med raden");
});

test("sidepanelet: «Samtaler» og «Planlagte kjøringer» står ikke tomme før den første raden kommer", () => {
  const { html } = bygg({ type: "leivVindu", id: "app", sidepanel: { samtaler: [{ tittel: "Ny", t: 3 }], planlagte: [{ tittel: "Morgenoversikt", t: 5 }] }, visninger: [{ fra: 0, visning: { type: "forside" } }] } as unknown as LeivVindu);
  assert.equal((html.match(/<section class="liste-seksjon"[^>]* style="display:none">/g) ?? []).length, 2);
  const fast = bygg({ type: "leivVindu", id: "app", sidepanel: { samtaler: [{ tittel: "Gammel" }, { tittel: "Ny", t: 3 }] }, visninger: [{ fra: 0, visning: { type: "forside" } }] } as unknown as LeivVindu).html;
  assert.doesNotMatch(fast, /liste-seksjon"[^>]* style="display:none"/);
});

test("godkjenningskortet er som i appen: «Vis» på hvert kort, kommandoen på én linje og forslaget om full tilgang", () => {
  const g = (n: number, t: number, ekstra: object = {}) => ({ type: "godkjenning", id: `g${n}`, t, verktoy: "kjor_kommando", kommando: `ls -la mappe${n}`, svar: { t: t + 1, valg: "tillat" }, ...ekstra });
  const meldinger = [{ type: "bruker", t: 0, tekst: "Rydd." }, g(1, 1), g(2, 3), g(3, 5), g(4, 7, { svar: undefined, forhandsvisning: undefined })];
  const { html, ankere } = bygg(enVisning({ type: "samtale", tittel: "x", meldinger }));
  assert.match(html, /<span data-anker="g1\.tittel" class="logg-godkjenning-tittel">Kjøre en kommando\?<\/span><span data-anker="g1\.vis" class="knapp tekst liten">Vis<\/span>/);
  assert.match(html, /<code data-anker="g1\.kommando" class="logg-godkjenning-kommando">ls -la mappe1<\/code>/);
  assert.ok(ankere.has("g4.forslag"));
  assert.match(html, /class="logg-forslag" style="display:none"><span>Mange spørsmål\? Velg «Tillat alltid» under <span role="img" aria-label="Flere valg">⋯<\/span> for det som går igjen, eller <span class="logg-forslag-lenke">gi Leiv full tilgang<\/span>\.<\/span>/);
});

test("Leiv-svar: en markering kan gå over kursiv, fet og lenker når hele delen er med", () => {
  const s = lagStrom("Berg, H. (2021). *Norsk tidsskrift* 12, s. 3.\n\nSe **fet** her og [lenken](https://x.no).", "svar1", [
    { id: "ref", t: 1, tekst: "Berg, H. (2021). Norsk tidsskrift 12" },
    { id: "b", t: 1, tekst: "fet her og lenken" },
    { id: "halv", t: 1, tekst: "tidsskrift 12" },
  ] as never);
  assert.match(s.html, /<span class="sn-lv-merk gul" data-merk="ref" data-anker="svar1\.merk:ref">.*<em>.*<\/em> <span data-o="\d+">12<\/span><\/span>/);
  assert.match(s.html, /<span class="sn-lv-merk gul" data-merk="b" data-anker="svar1\.merk:b"><strong>.*<\/a><\/span>/);
  assert.deepEqual(s.mangler, ["tidsskrift 12"], "et utdrag som starter midt i kursiven, kan ikke pakkes inn");
});

test("dokument: en retting som overlapper en markering, gir en egen melding", () => {
  const { k } = byggEl({ type: "dokument", id: "d", tittel: "T", blokker: [{ type: "avsnitt", tekst: "Hun er 54 år og bor i Kvitbygda." }], markeringer: [{ id: "m", t: 1, tekst: "i Kvitbygda" }], erstatt: [{ t: 2, fra: " og bor i Kvitbygda", til: "" }] } as unknown as Snuttelement);
  assert.equal(k.meldinger.length, 1);
  assert.match(k.meldinger[0], /^Rettingen av « og bor i Kvitbygda» overlapper markeringen «i Kvitbygda»\./);
});

test("regneark og kode: redigeringsboksen holder seg på én linje, og fjernede linjer er ikke røde", () => {
  // Siste kolonne: boksen skyves mot venstre i stedet for å bryte linjen.
  const { html } = byggEl({ type: "regneark", id: "r", plass: [120, 96, 1180, 760], kolonner: ["A", "B", "C"], kolonnebredder: [3, 3, 1], rader: [[1, 2, null]], formler: [{ t: 1, celle: "C2", tekst: "=GJENNOMSNITT(A2:B401)", resultat: 1 }] } as unknown as Snuttelement);
  assert.match(html, /--sn-ra-venstre:-\d+px/);
  const css = fs.readFileSync(path.join(ROT, "ui/src/stiler/snutt.css"), "utf8");
  assert.match(css, /\.sn-ra-celle\.skriver \.sn-ra-innhold \{[^}]*left: var\(--sn-ra-venstre, 0px\)/);
  assert.match(css, /\.sn-ra-celle\.skriver\.b-tekst \.sn-ra-innhold \{ font-family: inherit/);
  const fjernet = css.split("\n").filter((l) => l.startsWith(".sn-kode-linje.fjernet")).join("\n");
  assert.ok(fjernet.length > 0);
  assert.doesNotMatch(fjernet, /--feil|--signal/, "rødt bare for det som venter på brukeren");
  assert.match(css, /\.sn-dok, \.sn-ra, \.sn-kal \{ isolation: isolate; \}/);
  assert.match(css, /\.sn-lv \.markdown table \{ width: max-content; max-width: 100%; \}/);
  assert.match(css, /\.sn-lv \.logg-godkjenning \.logg-dok, [^{]*\{ max-height: min\(280px, calc\(var\(--lv-h, 540px\) - 330px\)\); \}/);
});

test("kommandokort i filmene har ⋯ med «Tillat alltid» i Leivs kommandoverktøy, men ikke i Claude Codes Bash, som i appen", () => {
  const { ankere, html } = bygg({
    type: "leivVindu", id: "app",
    visninger: [{ fra: 0, visning: { type: "samtale", tittel: "Analyse", meldinger: [
      { type: "bruker", t: 0.5, tekst: "Kjør analysen." },
      { type: "godkjenning", id: "k1", t: 1, verktoy: "kjor_kommando", kommando: "python3 analyse.py", svar: { t: 3, valg: "tillat" } },
      { type: "godkjenning", id: "b1", t: 4, verktoy: "Bash", kommando: "python3 analyse.py", svar: { t: 5, valg: "tillat" } },
      { type: "godkjenning", id: "f1", t: 6, verktoy: "skriv_fil", fil: "resultat.md", beskrivelse: "Opprett", svar: { t: 8, valg: "tillat" } },
    ] } }],
  } as unknown as LeivVindu);
  assert.ok(ankere.has("k1.tillat") && ankere.has("k1.avsla"));
  assert.ok(ankere.has("k1.mer") && ankere.has("k1.tillatAlltid"));
  assert.ok(!ankere.has("b1.mer") && !ankere.has("b1.tillatAlltid"));
  assert.ok(ankere.has("f1.mer") && ankere.has("f1.tillatAlltid"));
  assert.ok(!html.includes("leser og viser filer i arbeidsmappen"));
  const kommando = (verktoy: string, k: string) => _intern.filmkortHarAlltid({ type: "godkjenning", t: 0, verktoy, kommando: k });
  for (const k of ["ls -la mappe1", "grep -n ord notat.md | sort && pwd", "git init && git add analyse.py", "python3 fakturaer-2026/slaa_sammen.py"]) assert.equal(kommando("kjor_kommando", k), true, k);
  // Claude Codes kommandoverktøy får aldri valget, heller ikke for lesende kommandoer.
  for (const verktoy of ["Bash", "PowerShell", "Monitor"]) assert.equal(kommando(verktoy, "ls -la mappe1"), false, verktoy);
  // Ingen film velger «Tillat alltid» på et kommandokort.
  const mappe = path.join(ROT, "kurs", "snutter");
  for (const fil of fs.readdirSync(mappe).filter((f) => f.endsWith(".json"))) {
    const tekst = fs.readFileSync(path.join(mappe, fil), "utf8");
    const kort: { type?: string; verktoy?: string; svar?: { valg?: string } }[] = [];
    JSON.parse(tekst, (_n, v) => {
      if (v && typeof v === "object" && v.type === "godkjenning") kort.push(v);
      return v;
    });
    for (const k of kort) {
      if (k.svar?.valg === "tillatAlltid") assert.ok(_intern.filmkortHarAlltid(k as never), fil);
    }
  }
});
