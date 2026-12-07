/**
 * «Gi tilbakemelding» (DESIGN.md 5.13, docs/personvern.md#tilbakemelding): forhåndsvisningen viser bare de tillatte feltene
 * (type, tekst, versjon, operativsystem og arkitektur, og modelltypene bare når brukeren krysser av), adressen til GitHub har
 * riktig mal og felt og holder seg under grensen, advarslene for fødselsnummer og nøkler slår til og stopper sendingen, og
 * Leiv gjør ingen nettverkskall: vinduet åpner bare en https-adresse i nettleseren, en mailto-adresse til
 * hei@hentleiv.no i e-postprogrammet, eller kopierer til utklippstavlen.
 */
import * as React from "react";
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import yaml from "js-yaml";

(globalThis as Record<string, unknown>).React = React;
(globalThis as Record<string, unknown>).location ??= { hash: "#/" };

// Komponentene importerer .svg og .css (Vite). I Node blir de tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const tb = await import("../ui/src/tilbakemelding.ts");
const apne = await import("../ui/src/tilbakemelding-apne.ts");
const { Tilbakemelding, PERSONVERN_TEKST, FOTTEKST } = await import("../ui/src/komponenter/Tilbakemelding.tsx");
const { OmLeiv } = await import("../ui/src/sider/OmLeiv.tsx");
const { gyldigPersonnummer } = await import("../src/personopplysninger.ts");
const { httpsAdresse, adresseFraSiden, TILBAKEMELDING_EPOST: APP_EPOST } = await import("../app/regler.ts");

const rot = path.resolve(import.meta.dirname, "..");
const les = (f: string) => fs.readFileSync(path.join(rot, f), "utf8");

/** Teksten i et HTML-utdrag uten tagger, med &amp; o.l. tolket. */
const ren = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** En status med mye Leiv ikke skal sende: modellnavn, adresser, miljøvariabler, mapper. */
const HEMMELIG = ["hemmelig-modell", "Min private modell", "hemmelig.example.com", "MIN_HEMMELIGE_NOKKEL", "/Users/kari/Klientmappe", "Kari", "openrouter"];
const status = {
  versjon: "0.1.0",
  maskinvare: { plattform: "darwin", arkitektur: "arm64", minneGB: 32, gpuMinneGB: 24, gpuNavn: "Apple M3", appleSilicon: true, ledigDiskGB: 200 },
  konfig: {
    oppsettFullfort: true,
    borealis: { aktiv: true, modell: "borealis", ollamaUrl: "http://127.0.0.1:11434", avslatt: false },
    modeller: [
      { id: "a", navn: "Min private modell", type: "openai-kompatibel", modell: "hemmelig-modell", baseUrl: "https://hemmelig.example.com/v1", apiNokkelEnv: "MIN_HEMMELIGE_NOKKEL", harLagretNokkel: true, tilbyder: "openrouter" },
      { id: "b", navn: "NB Borealis", type: "ollama", modell: "borealis" },
      { id: "c", navn: "Claude", type: "claude-code" },
      { id: "d", navn: "LM Studio", type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" },
    ],
    standardModell: "c",
    arbeidsmappe: "/Users/kari/Klientmappe",
    tilgang: "spor-forst",
    malform: "bokmål",
    autoVask: false,
    agenter: { autoOppdater: true, claudeBrukMiljonokkel: false },
  },
} as never;

const vis = (start: Record<string, unknown>) => renderToStaticMarkup(React.createElement(Tilbakemelding, { status, lukk: () => {}, start } as never));
const forhand = (markup: string) => ren(/<pre class="tb-forhand-kropp">([\s\S]*?)<\/pre>/.exec(markup)?.[1] ?? "");

/** Et gyldig, oppdiktet fødselsnummer (gyldig dato og kontrollsiffer), funnet ved søk så testen ikke har et fast nummer. */
function gyldigFnr(): string {
  for (let i = 0; i < 100000; i++) {
    const s = `150190${String(i).padStart(5, "0")}`;
    if (gyldigPersonnummer(s) === "fodselsnummer") return s;
  }
  throw new Error("fant ikke");
}

test("forhåndsvisningen viser bare teksten, typen, versjonen og operativsystemet", () => {
  const markup = vis({ type: "feil", tekst: "Knappen «Send» virker ikke.\nDen blir grå." });
  assert.equal(
    forhand(markup),
    "Knappen «Send» virker ikke.\nDen blir grå.\n\n---\nType: Noe virker ikke\nVersjon av Leiv: 0.1.0\nOperativsystem: macOS (arm64)",
  );
  assert.match(markup, /<div class="tb-forhand-tittel">Knappen «Send» virker ikke\.<\/div>/);
  for (const h of HEMMELIG) assert.ok(!markup.includes(h), `skal ikke stå i vinduet: ${h}`);
  assert.doesNotMatch(forhand(markup), /Type KI/, "typen KI er av som standard");
  assert.ok(ren(markup).includes("GitHub teksten når utkastet åpnes. Du bestemmer der om du vil sende inn saken."));
  assert.doesNotMatch(markup, /Dette blir sendt|sender ingenting selv/);
  assert.match(markup, /<h4 id="[^"]+">Slik ser meldingen ut<\/h4><div class="tb-forhand-boks" tabindex="0" aria-label="Meldingen slik den blir">/);
  assert.match(markup, /<div class="tb-forhand-etikett">Tittel \(første linje\)<\/div><div class="tb-forhand-tittel">/);
});

test("personvern: et synlig varsel rett under feltet om at saken blir offentlig, med globus, ikke lås", () => {
  const markup = vis({ type: "feil", tekst: "Hei" });
  assert.equal(PERSONVERN_TEKST.offentlig, "Alle kan lese saker på GitHub.");
  assert.equal(PERSONVERN_TEKST.rad, "Ikke skriv navn på personer, fødselsnumre, passord, nøkler eller tekst fra dokumentene dine.");
  assert.equal(PERSONVERN_TEKST.epost, "E-post til hei@hentleiv.no er ikke offentlig, men den skal heller ikke inneholde personopplysninger, passord eller nøkler.");
  assert.equal(PERSONVERN_TEKST.ingenInnsamling, "Du velger selv hva du deler i tilbakemeldingen. Leiv legger ikke ved samtalene dine.");
  const varsel = /<div class="varsel tb-personvern" id="([^"]+)">([\s\S]*?)<\/div><\/div>/.exec(markup);
  assert.ok(varsel, "varselet finnes");
  assert.ok(ren(varsel[2]).includes(`${PERSONVERN_TEKST.offentlig} ${PERSONVERN_TEKST.rad}${PERSONVERN_TEKST.epost}${PERSONVERN_TEKST.ingenInnsamling}`));
  assert.match(varsel[2], /<strong>Alle kan lese saker på GitHub\.<\/strong>/);
  // Varselet står før avkrysningen og forhåndsvisningen, og feltet viser til det.
  assert.ok(markup.indexOf("tb-personvern") < markup.indexOf("tb-avkryss"));
  assert.match(markup, new RegExp(`<textarea[^>]*aria-describedby="${varsel[1]}"`));
  const komponent = les("ui/src/komponenter/Tilbakemelding.tsx");
  assert.doesNotMatch(komponent, /IkonLas/, "låsen betyr privat");
  assert.match(komponent, /<IkonGlobus str=\{18\} \/>/);
  // Knappen sier at saken blir offentlig.
  assert.match(markup, /<button type="button" class="knapp primar" title="Åpner et utkast på github\.com\. Saken blir offentlig når du sender den der\.">.*?Lag offentlig sak på GitHub<\/button>/);
});

test("foten: knappene står først, og én linje under dem sier hva brukeren trenger, eller kvitterer", () => {
  const fot = (start: Record<string, unknown>) => ren(/<p class="tb-fot-linje" aria-live="polite">([\s\S]*?)<\/p>/.exec(vis(start))?.[1] ?? "MANGLER");
  assert.equal(fot({ type: "feil", tekst: "" }), "Skriv en melding først.");
  assert.equal(fot({ type: "feil", tekst: "Hei" }), "Du trenger en gratis konto på GitHub for å lage en sak. Siden er på engelsk.");
  assert.equal(fot({ type: "feil", tekst: "sk-ant-api03-abcdefghijklmnop" }), "", "advarselen sier selv hva som må gjøres");
  // Kvitteringene: «Kopier tekst» sier ikke hvor teksten skal, og e-posten blir først sendt fra e-postprogrammet.
  assert.equal(FOTTEKST.kopiert, "Kopiert. Du kan lime teksten inn der du vil.");
  assert.equal(FOTTEKST.epost, "E-postprogrammet ditt er åpnet med meldingen. Den blir først sendt når du trykker Send der.");
  assert.match(FOTTEKST.apnet, /Logg inn på GitHub, kryss av nederst i skjemaet og trykk den grønne knappen «Create»\. Først da blir saken laget, og den blir offentlig\./);
  assert.match(FOTTEKST.kopifeil, /«Slik ser meldingen ut»/);
  // Linjen står etter knappene (egen linje via CSS), så knappene ikke flytter seg når en kvittering kommer.
  const markup = vis({ type: "feil", tekst: "Hei" });
  assert.ok(markup.indexOf("Lag offentlig sak på GitHub") < markup.indexOf("tb-fot-linje"));
  // Knappene: «Kopier tekst», så «Send på e-post», så GitHub (primær).
  const rekkefolge = ["Lukk", "Kopier tekst", "Send på e-post", "Lag offentlig sak på GitHub"].map((k) => markup.indexOf(`${k}</button>`));
  assert.ok(rekkefolge.every((i, n) => i > 0 && (n === 0 || i > rekkefolge[n - 1])), String(rekkefolge));
  assert.match(markup, /<button type="button" class="knapp" title="Åpner meldingen i e-postprogrammet ditt, til hei@hentleiv\.no\.">.*?Send på e-post<\/button>/);
  assert.match(les("ui/src/stiler/tilbakemelding.css"), /\.tb-fot-linje \{ order: 1; flex: 1 0 100%;[^}]*min-height/);
  assert.match(markup, />Kopier tekst<\/button>/);
});

test("typen KI kommer bare med når brukeren krysser av, og bare som type", () => {
  const markup = vis({ type: "forslag", tekst: "Mer om arkiv", medModell: true });
  assert.equal(
    forhand(markup),
    "Mer om arkiv\n\n---\nType: Forslag\nVersjon av Leiv: 0.1.0\nOperativsystem: macOS (arm64)\nType KI: Claude-abonnement, skytjeneste med egen nøkkel, lokal",
  );
  for (const h of HEMMELIG) assert.ok(!markup.includes(h), `skal ikke stå i vinduet: ${h}`);
  assert.match(markup, /<input type="checkbox" checked=""/);
  assert.ok(ren(markup).includes("Ta med hva slags KI jeg bruker, for eksempel «lokal» eller «skytjeneste med egen nøkkel». Nøkler og navn på modeller kommer aldri med."));
  assert.doesNotMatch(markup, /API-nøkkel/, "ordet API-nøkkel står ikke i vinduet uten advarsel");
  // Typene: abonnementene, lokal (Ollama og http til maskinen) og skytjeneste for alt annet. Aldri navnet.
  assert.equal(tb.modelltype({ type: "codex" }), "ChatGPT-abonnement");
  assert.equal(tb.modelltype({ type: "anthropic" }), "skytjeneste med egen nøkkel");
  assert.equal(tb.modelltype({ type: "openai-kompatibel", tilbyder: "lmstudio", baseUrl: "http://localhost:1234/v1" }), "lokal");
  assert.deepEqual(tb.modelltyper([], undefined), []);
  assert.match(tb.lagKropp({ type: "annet", tekst: "x", system: { versjon: "0.1.0", plattform: "linux", arkitektur: "x64" }, modelltyper: [] }), /Type KI: ingen$/);
});

test("kopien er nøyaktig den samme meldingen som i forhåndsvisningen, uten at første linje står to ganger", () => {
  const m = { type: "annet" as const, tekst: "Takk for appen!", system: { versjon: "0.1.0", plattform: "win32", arkitektur: "x64" } };
  assert.equal(tb.lagKopi(m), "Takk for appen!\n\n---\nType: Annet\nVersjon av Leiv: 0.1.0\nOperativsystem: Windows (x64)");
  assert.equal(tb.lagKopi(m), forhand(vis({ type: "annet", tekst: "Takk for appen!" })).replace("macOS (arm64)", "Windows (x64)"));
  // Verdier fra serveren som ikke ser ut som en versjon eller arkitektur, blir renset.
  assert.match(tb.lagKropp({ ...m, system: { versjon: "0.1.0 <b>x</b>", plattform: "freebsd/../x", arkitektur: "x64\nEkstra: linje" } }), /Versjon av Leiv: 0\.1\.0bxb\nOperativsystem: freebsd\.\.x \(x64Ekstralinje\)$/);
});

test("teksten renses: linjeskift, usynlige tegn og tegn som snur skriveretningen", () => {
  assert.equal(tb.rensTekst("\n\nHei\r\nder  \r\n"), "Hei\nder");
  assert.equal(tb.rensTekst("a‮b​c\u0007d﻿"), "abcd");
  assert.equal(tb.rensTekst("a\tb"), "a\tb");
  assert.equal(tb.lagTittel("   \n"), "Tilbakemelding fra Leiv");
  // Halve surrogatpar (fra innlimt tekst) fjernes, så adressen kan lages og vinduet ikke krasjer.
  assert.equal(tb.rensTekst("hei \uD83D"), "hei");
  assert.equal(tb.rensTekst("a\uDE00b\uD83D\uDE00c"), "ab😀c");
  const halv = tb.githubAdresse({ type: "annet", tekst: "hei \uD83D du", system: { versjon: "0.1.0", plattform: "linux", arkitektur: "x64" } });
  assert.equal(new URL(halv.url).searchParams.get("title"), "hei  du");
  assert.ok(vis({ type: "annet", tekst: "hei \uD83D" }).includes("hei"));
  const lang = tb.lagTittel("ø".repeat(200));
  assert.equal(Array.from(lang).length, 80);
  assert.ok(lang.endsWith("…"));
});

const system = { versjon: "0.1.0", plattform: "darwin", arkitektur: "arm64" };
const params = (url: string) => new URL(url).searchParams;

test("adressen til GitHub: riktig repo, mal og felt, og ingen parameter Leiv ikke viser", () => {
  const feil = tb.githubAdresse({ type: "feil", tekst: "Det krasjer (igjen)!", system, modelltyper: ["lokal"] });
  assert.equal(feil.kappet, false);
  assert.ok(feil.url.startsWith("https://github.com/leiv-ai/leiv/issues/new?"));
  const p = params(feil.url);
  assert.equal(p.get("template"), "feil.yml");
  assert.equal(p.get("title"), "Det krasjer (igjen)!");
  assert.equal(p.get("hva-skjedde"), tb.lagKropp({ type: "feil", tekst: "Det krasjer (igjen)!", system, modelltyper: ["lokal"] }));
  assert.equal(p.get("versjon"), "0.1.0");
  assert.equal(p.get("system"), "macOS med Apple-brikke");
  assert.equal(p.get("modell"), "lokal");
  assert.deepEqual([...p.keys()].sort(), ["hva-skjedde", "modell", "system", "template", "title", "versjon"]);
  // De ekstra feltene står i vinduet, med navnene fra feil.yml.
  assert.deepEqual(tb.ekstraFelt({ type: "feil", system, modelltyper: ["lokal"] }).map((f) => f.navn), ["Versjon av Leiv", "Operativsystem", "Modell og tilbyder"]);
  assert.match(
    ren(vis({ type: "feil", tekst: "Hei", medModell: true })),
    /På GitHub fylles også feltene «Versjon av Leiv», «Operativsystem» og «Modell og tilbyder» ut med de samme opplysningene\./,
  );
  assert.match(ren(vis({ type: "feil", tekst: "Hei" })), /feltene «Versjon av Leiv» og «Operativsystem» ut/);
  assert.doesNotMatch(vis({ type: "forslag", tekst: "Hei" }), /tb-ekstra/);
  assert.deepEqual(tb.ekstraFelt({ type: "annet", system }), []);
  // Adressen er den samme etter at nettleseren eller appen har lest den (ingen ' ( ) ! som kodes om).
  assert.equal(new URL(feil.url).href, feil.url);
  assert.equal(httpsAdresse(feil.url), feil.url, "skrivebordsappen åpner adressen");

  const forslag = params(tb.githubAdresse({ type: "forslag", tekst: "Ide", system: { ...system, plattform: "win32", arkitektur: "x64" } }).url);
  assert.deepEqual([...forslag.keys()].sort(), ["behov", "template", "title"]);
  assert.equal(forslag.get("template"), "onske.yml");
  const annet = params(tb.githubAdresse({ type: "annet", tekst: "Hei", system }).url);
  assert.deepEqual([...annet.keys()].sort(), ["melding", "template", "title"]);
  assert.equal(annet.get("template"), "annet.yml");
});

test("privat betatilbakemelding krever både valgt byggkanal og betaversjon", () => {
  const versjon = "0.3.0-beta.3";
  for (const v of ["0.3.0", "0.3.0-rc.1", "0.3.0-beta.3-tillegg"]) assert.equal(tb.erPrivatBetabygg(v, "1"), false);
  for (const valg of [undefined, "0", ""]) assert.equal(tb.erPrivatBetabygg(versjon, valg), false);
  assert.equal(tb.erPrivatBetabygg(versjon, "1"), true);

  const betastatus = Object.assign({}, status, { versjon });
  const start = { type: "feil" as const, tekst: "Knappen ble borte." };
  const privat = renderToStaticMarkup(React.createElement(Tilbakemelding, { status: betastatus, lukk() {}, start, byggvalg: "1" }));
  assert.match(privat, /Lag sak i betatesten/);
  assert.match(privat, /Personer med tilgang til betatesten på GitHub kan lese saken/);
  assert.match(privat, /kontoen du bruker til betatesten/);
  assert.doesNotMatch(privat, /Alle kan lese saker|Lag offentlig sak|tb-ekstra|en gratis konto på GitHub/);
  assert.equal(forhand(privat), tb.lagKropp({ ...start, system: { versjon, plattform: "darwin", arkitektur: "arm64" } }));
});

test("betautkast bruker bare tittel og melding i det private testområdet", () => {
  const system = { versjon: "0.3.0-beta.3", plattform: "win32", arkitektur: "x64" };
  for (const type of ["feil", "forslag", "annet"] as const) {
    const melding = { type, system, tekst: "Et spørsmål om øvelsen.\nJeg kom til steg tre." };
    const { url, kappet } = tb.githubAdresse(melding, true);
    const adresse = new URL(url);
    assert.equal(adresse.origin + adresse.pathname, "https://github.com/leiv-ai/leiv-beta/issues/new");
    assert.deepEqual([...adresse.searchParams.keys()].sort(), ["body", "title"]);
    assert.equal(adresse.searchParams.get("title"), tb.lagTittel(melding.tekst));
    assert.equal(adresse.searchParams.get("body"), tb.lagKopi(melding));
    assert.equal(kappet, false);
    assert.equal(httpsAdresse(url), url);
  }
  const lang = tb.githubAdresse({ type: "feil", system, tekst: "ø".repeat(tb.MAKS_TEKST) }, true);
  assert.ok(lang.kappet && lang.url.length <= tb.MAKS_URL);
  assert.match(new URL(lang.url).searchParams.get("body")!, /Resten av teksten fikk ikke plass/);
});

test("e-post: mailto til hei@hentleiv.no med emne og den samme meldingen, og appen åpner bare den adressen", () => {
  assert.equal(tb.TILBAKEMELDING_EPOST, "hei@hentleiv.no");
  assert.equal(APP_EPOST, tb.TILBAKEMELDING_EPOST, "samme adresse i UI-en og i app/regler.ts");
  const m = { type: "feil" as const, tekst: "Det krasjer (igjen)! 50 % & mer?\nAndre linje\tmed tab #1", system, modelltyper: ["lokal"] };
  const { url, kappet } = tb.epostAdresse(m);
  assert.equal(kappet, false);
  assert.ok(url.startsWith("mailto:hei@hentleiv.no?subject="), url);
  // Kodet riktig: mellomrom som %20 (ikke +), linjeskift som %0D%0A, og ingen tegn som kan lese som ny parameter.
  assert.doesNotMatch(url, /\+|#|[^\x21-\x7E]/);
  assert.match(url, /%0D%0A/);
  assert.equal(new URL(url).href, url, "adressen er den samme etter at nettleseren har lest den");
  const sporring = url.split("?")[1];
  const deler = sporring.split("&").map((d) => d.split("="));
  assert.deepEqual(deler.map((d) => d[0]), ["subject", "body"]);
  assert.equal(decodeURIComponent(deler[0][1]), tb.lagTittel(m.tekst));
  assert.equal(decodeURIComponent(deler[1][1]).replace(/\r\n/g, "\n"), tb.lagKropp(m), "samme melding som forhåndsvisningen");
  assert.equal(adresseFraSiden(url), url, "skrivebordsappen åpner adressen");
  assert.equal(httpsAdresse(url), null, "serveren kan fortsatt bare åpne https");
  // Tom tittel og ingen tekst gir fortsatt en gyldig adresse.
  const tom = tb.epostAdresse({ type: "annet", tekst: "", system });
  assert.equal(decodeURIComponent(tom.url.split("?")[1].split("&")[0].split("=")[1]), "Tilbakemelding fra Leiv");
  assert.equal(adresseFraSiden(tom.url), tom.url);
});

test("e-post: skrivebordsappen godtar adressen Leiv lager for all slags tekst, og den holder seg under grensen", () => {
  // Tabulator og linjeskilletegn i første linje ga før et emne appen avviste, så knappen gjorde ingenting.
  assert.equal(tb.lagTittel("Feil\ti knappen\nmer"), "Feil i knappen");
  assert.equal(tb.lagTittel("a\u2028b"), "a");
  assert.equal(tb.lagTittel("a\u2029b"), "a");
  const lengst = { versjon: "v".repeat(60), plattform: "p".repeat(60), arkitektur: "a".repeat(60) };
  const alle = ["lokal", "skytjeneste med egen nøkkel", "Claude-abonnement", "ChatGPT-abonnement"];
  for (const tekst of [
    "Feil\ti knappen\nAndre\tlinje",
    "\t\tInnrykk\n\tog mer",
    "a\u2028b\u2029c",
    "x\r\ny\rz\u0085w\u0000v\u001Bu",
    "Snudd \u202Etekst\u202C og \u200Busynlig\uFEFF",
    "Halvt \uD83D par og \uDE00 andre halvdel",
    "&cc=kari@example.no?bcc=x#y %0D%0ACc: x",
    "😀".repeat(100) + "\n" + "😀".repeat(3000),
    "ø".repeat(200) + "\n" + "æøå ".repeat(3000),
    "",
  ]) {
    for (const system of [{ versjon: "1.0.0", plattform: "darwin", arkitektur: "arm64" }, lengst]) {
      const { url } = tb.epostAdresse({ type: "feil", tekst, system, modelltyper: alle });
      assert.ok(url.length <= tb.MAKS_EPOST_URL, `${url.length} tegn for ${JSON.stringify(tekst.slice(0, 30))}`);
      assert.equal(adresseFraSiden(url), url, JSON.stringify(tekst.slice(0, 30)));
      assert.deepEqual(url.split("?")[1].split("&").map((d) => d.split("=")[0]), ["subject", "body"]);
    }
  }
});

test("e-post: lang tekst kappes med en merknad under grensen for e-postprogrammer, og «Kopier tekst» tar med alt", () => {
  assert.ok(tb.MAKS_EPOST_URL <= 1800);
  const tekst = "Første linje\n" + "Lang tekst med æøå og 😀 (parentes) og 'fnutter'. ".repeat(60);
  const m = { type: "forslag" as const, tekst, system, modelltyper: ["lokal"] };
  const { url, kappet } = tb.epostAdresse(m);
  assert.equal(kappet, true);
  assert.ok(url.length <= tb.MAKS_EPOST_URL, `${url.length} tegn`);
  assert.ok(url.length > tb.MAKS_EPOST_URL - 60, "teksten fyller nesten hele adressen");
  assert.equal(adresseFraSiden(url), url);
  const kropp = decodeURIComponent(url.split("&body=")[1]).replace(/\r\n/g, "\n");
  assert.ok(kropp.startsWith("Første linje\nLang tekst"));
  assert.ok(kropp.includes(`\n\n${tb.EPOST_KAPPET_MERKNAD}\n\n---\nType: Forslag\n`), "merknaden står før systemlinjene");
  assert.ok(kropp.endsWith("Type KI: lokal"), "systemlinjene er alltid med");
  assert.ok(!kropp.includes("�"), "ingen halve tegn");
  assert.ok(tb.lagKopi(m).includes(tb.rensTekst(tekst)), "kopien tar med alt");
  assert.equal(tb.githubAdresse(m).kappet, false, "GitHub tar lengre tekst");
  assert.match(ren(vis({ type: "forslag", tekst })), /Teksten er for lang for en lenke\. I e-posten kommer bare starten med\. «Kopier tekst» tar med alt\./);
  const lengst = "Første linje\n" + "x y ".repeat(2000);
  assert.match(ren(vis({ type: "feil", tekst: lengst })), /Teksten er for lang for en lenke\. På GitHub og i e-posten kommer bare starten med\./);
  assert.doesNotMatch(vis({ type: "feil", tekst: "Kort" }), /tb-merknad/);
});

test("malene finnes i .github/ISSUE_TEMPLATE, med feltene adressen fyller ut og en etikett", () => {
  for (const [type, mal] of Object.entries(tb.MALER)) {
    const skjema = yaml.load(les(`.github/ISSUE_TEMPLATE/${mal.fil}`)) as { labels: string[]; body: { id?: string; type: string; attributes: { options?: string[] } }[] };
    assert.ok(skjema.labels?.length, `${mal.fil}: etikett`);
    const felt = skjema.body.find((f) => f.id === mal.felt);
    assert.equal(felt?.type, "textarea", `${type}: ${mal.felt} er et tekstfelt`);
  }
  const feil = yaml.load(les(".github/ISSUE_TEMPLATE/feil.yml")) as { body: { id?: string; type: string; attributes: { options?: string[] } }[] };
  const ider = feil.body.map((f) => f.id);
  for (const id of ["versjon", "system", "modell"]) assert.ok(ider.includes(id), id);
  const valg = feil.body.find((f) => f.id === "system")!.attributes.options!;
  for (const v of ["macOS med Apple-brikke", "macOS med Intel", "Linux (fra kildekoden)"]) assert.ok(valg.includes(v), v);
});

test("lang tekst kappes med en merknad, og adressen holder seg under grensen", () => {
  const tekst = "Første linje\n" + "Lang tekst med æøå og 😀 (parentes) og 'fnutter'. ".repeat(400);
  const m = { type: "feil" as const, tekst, system, modelltyper: ["lokal"] };
  const { url, kappet } = tb.githubAdresse(m);
  assert.equal(kappet, true);
  assert.ok(url.length <= tb.MAKS_URL, `${url.length} tegn`);
  assert.ok(url.length > tb.MAKS_URL - 200, "teksten fyller nesten hele adressen");
  assert.ok(tb.MAKS_URL < 8192, "under grensen i skrivebordsappen (app/regler.ts)");
  assert.equal(httpsAdresse(url), url);
  const felt = params(url).get("hva-skjedde")!;
  assert.ok(felt.startsWith("Første linje\nLang tekst"));
  assert.ok(felt.includes(`\n\n${tb.KAPPET_MERKNAD}\n\n---\nType: Noe virker ikke\n`), "merknaden står før systemlinjene");
  assert.ok(felt.endsWith("Type KI: lokal"), "systemlinjene er alltid med");
  assert.ok(!felt.includes("�"), "ingen halve tegn");
  // Kopien tar med alt.
  assert.ok(tb.lagKopi(m).includes(tb.rensTekst(tekst)));
  // Vinduet sier fra.
  assert.match(vis({ type: "feil", tekst }), /class="tb-merknad">Teksten er for lang for en lenke/);
});

test("advarsler: fødselsnummer og nøkler slår til, vanlig tekst gjør det ikke", () => {
  const fnr = gyldigFnr();
  assert.deepEqual(tb.finnAdvarsler(`Saken gjelder ${fnr}.`), ["fodselsnummer"]);
  assert.deepEqual(tb.finnAdvarsler(`Saken gjelder ${fnr.slice(0, 6)} ${fnr.slice(6)}.`), ["fodselsnummer"]);
  assert.deepEqual(tb.finnAdvarsler("Fødselsnummer: 12345678901"), ["fodselsnummer"]);
  const nokler = [
    "sk-ant-api03-abcdefghijklmnop",
    "sk-proj-abcdefghijklmnopqrstuvwx",
    `ghp_${"a1".repeat(18)}`,
    `github_pat_${"A1b2".repeat(6)}`,
    "AKIAIOSFODNN7EXAMPLE",
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE=",
    "-----BEGIN PRIVATE KEY-----",
    `AIza${"Sy0_a-B1c2".repeat(3)}12345`,
    "xoxb-1234567890-abcdefghij",
  ];
  for (const n of nokler) assert.deepEqual(tb.finnAdvarsler(`Feilen kom med nøkkelen ${n} i loggen`), ["nokkel"], n);
  assert.deepEqual(tb.finnAdvarsler(`${fnr} sk-ant-api03-abcdefghijklmnop`), ["fodselsnummer", "nokkel"]);
  for (const t of ["Norsk-engelsk ordbok og risk-assessment-verktøyet", "Kontonummer 1503.10.00065", "Versjon 0.1.0 på macOS", "sk-kort", "Saksnummer 2024/12345", "AKIA er et ord"]) {
    assert.deepEqual(tb.finnAdvarsler(t), [], t);
  }
});

test("med en advarsel står den gule boksen, og knappene for å sende er av", () => {
  const med = vis({ type: "feil", tekst: "Nøkkelen min er sk-ant-api03-abcdefghijklmnop" });
  assert.match(med, /class="varsel gul tb-advarsel"[^>]*role="alert"/);
  assert.ok(ren(med).includes(tb.ADVARSLER.nokkel));
  assert.match(med, /aria-invalid="true"/);
  assert.match(med, /<button type="button" class="knapp" disabled="">.*?Kopier tekst<\/button>/);
  assert.match(med, /<button type="button" class="knapp primar" disabled=""[^>]*>.*?Lag offentlig sak på GitHub<\/button>/);
  assert.match(med, /<button type="button" class="knapp" disabled=""[^>]*>(?:(?!<\/button>).)*?Send på e-post<\/button>/);

  const uten = vis({ type: "feil", tekst: "Alt er fint" });
  assert.doesNotMatch(uten, /tb-advarsel/);
  assert.doesNotMatch(uten, /disabled=""/);
  // Et tomt felt kan ikke sendes, og forhåndsvisningen sier hvor teksten kommer.
  const tom = vis({ type: "feil", tekst: "" });
  assert.match(tom, /<button type="button" class="knapp primar" disabled=""/);
  assert.match(tom, /<span class="tb-tom">Teksten din<\/span>/);
  assert.equal(tb.ADVARSLER.fodselsnummer, "Teksten ser ut til å inneholde et fødselsnummer eller D-nummer. Fjern det, så kan du sende.");
  assert.equal(tb.ADVARSLER.nokkel, "Teksten ser ut til å inneholde en API-nøkkel eller en privat nøkkel. Fjern den, så kan du sende.");
});

test("ingen nettverkskall: vinduet og logikken bruker verken fetch, Leivs API eller andre veier ut", () => {
  for (const fil of ["ui/src/tilbakemelding.ts", "ui/src/tilbakemelding-apne.ts", "ui/src/komponenter/Tilbakemelding.tsx"]) {
    const kode = les(fil);
    for (const m of [/\bfetch\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /\bapi\.(hent|send|lastOpp)/, /window\.open/, /new Image/]) {
      assert.doesNotMatch(kode, m, `${fil}: ${m}`);
    }
  }
  const komponent = les("ui/src/komponenter/Tilbakemelding.tsx");
  assert.match(komponent, /import type \{ Status \} from "\.\.\/api";/, "bare typen fra api.ts");
  // De eneste veiene ut er apneEksternt (https i nettleseren), apneEpost (mailto til hei@hentleiv.no) og utklippstavlen.
  assert.deepEqual([...komponent.matchAll(/apneEksternt\(([^)]*)\)/g)].map((m) => m[1]), ["url"]);
  assert.deepEqual([...komponent.matchAll(/apneEpost\(([^)]*)\)/g)].map((m) => m[1]), ["epost.url"]);
  assert.match(komponent, /const epost = epostAdresse\(melding\);/);
  assert.match(komponent, /kopierTekst\(lagKopi\(melding\)\)/);

  // Selve logikken kjører uten nett: fetch kaster, og ingenting kaller den.
  const forrige = globalThis.fetch;
  let kall = 0;
  globalThis.fetch = (() => {
    kall++;
    throw new Error("ingen nettverkskall");
  }) as typeof fetch;
  try {
    const m = { type: "feil" as const, tekst: "x".repeat(9000), system, modelltyper: ["lokal"] };
    tb.githubAdresse(m);
    tb.epostAdresse(m);
    tb.lagKopi(m);
    tb.finnAdvarsler(m.tekst);
    vis({ type: "feil", tekst: "Hei", medModell: true });
  } finally {
    globalThis.fetch = forrige;
  }
  assert.equal(kall, 0);
});

test("lett å finne: nederst i sidepanelet, i Innstillinger › Om og på «Om Leiv»", () => {
  const app = les("ui/src/App.tsx");
  assert.match(app, /<div className="sidepanel-bunn">\s*\{\/\*[^}]*\*\/\}\s*<button\s+type="button"\s+className="menypunkt"[\s\S]*?apneTilbakemelding\(\);[\s\S]*?aria-label="Gi tilbakemelding"[\s\S]*?<IkonSamtale \/>\s*<span className="tekst">Gi tilbakemelding<\/span>/);
  assert.match(app, /window\.addEventListener\(TILBAKEMELDING_HENDELSE, apne\)/);
  assert.match(app, /lazy\(\(\) => import\("\.\/komponenter\/Tilbakemelding"\)/, "vinduet lastes først når det åpnes");
  // Hovedpakken får bare den lille filen som åpner vinduet, ikke logikken (og sjekken for fødselsnummer).
  for (const fil of ["ui/src/App.tsx", "ui/src/sider/Innstillinger.tsx", "ui/src/sider/OmLeiv.tsx"]) {
    assert.doesNotMatch(les(fil), /from "\.\.?\/tilbakemelding"/, fil);
  }
  const inn = les("ui/src/sider/Innstillinger.tsx");
  assert.match(inn, /<Rad navn="Tilbakemelding"[^>]*>\s*<button type="button" className="knapp liten" onClick=\{apneTilbakemelding\}[^>]*aria-label="Skriv tilbakemelding">\s*Skriv\s*<\/button>/);
  // Det tilgjengelige navnet har med den synlige teksten (WCAG 2.5.3), og forklaringen står synlig under navnet.
  assert.match(inn, /<Rad navn="Tilbakemelding" beskrivelse="Si fra om feil eller forslag\. Du ser hele meldingen og sender den selv\.">/);
  assert.match(inn, /<span className="in-beskrivelse">\{beskrivelse\}<\/span>/);
  const om = renderToStaticMarkup(React.createElement(OmLeiv));
  assert.match(om, /<p class="om-tilbakemelding"><button type="button" class="knapp liten" aria-haspopup="dialog">.*Gi tilbakemelding<\/button><\/p>/);

  // apneTilbakemelding sender hendelsen vinduet lytter på.
  const hendelser: string[] = [];
  (globalThis as Record<string, unknown>).window = { dispatchEvent: (e: Event) => hendelser.push(e.type) };
  try {
    apne.apneTilbakemelding();
  } finally {
    delete (globalThis as Record<string, unknown>).window;
  }
  assert.deepEqual(hendelser, [apne.TILBAKEMELDING_HENDELSE]);
});

test("docs: personvern.md forklarer tilbakemeldingen, og skiller utviklernes statistikk fra leverandørens behandling", () => {
  const pv = les("docs/personvern.md");
  assert.match(pv, /Leiv sender ingen bruksstatistikk til utviklerne\./);
  const del = /## Tilbakemelding\n([\s\S]*?)\n## /.exec(pv)?.[1] ?? "";
  assert.match(del, /Leiv legger ikke ved samtaler eller filer fra arbeidsmappen/);
  assert.match(del, /Alle kan lese saker på GitHub/);
  assert.match(del, /Du trenger en gratis konto på GitHub/);
  assert.match(del, /«lokal» eller «skytjeneste med egen nøkkel»/);
  assert.match(del, /\*\*Kopier tekst\*\* legger meldingen på utklippstavlen, så du kan lime den inn der du vil\./);
  assert.match(del, /\*\*Send på e-post\*\* åpner meldingen i e-postprogrammet ditt, til hei@hentleiv\.no\./);
  assert.match(del, /E-posten går bare til prosjektet og er ikke offentlig/);
  assert.match(del, /\(#personopplysninger-før-skyen\)/);
  assert.match(les("docs/README.md"), /\*\*Gi tilbakemelding\*\*.*\(personvern\.md#tilbakemelding\)/);
  assert.match(les("SECURITY.md"), /Bruk heller ikke \*\*Gi tilbakemelding\*\* i Leiv til dette/);
});
