/**
 * Grensesnittet for «Om meg» og minnet: tekstene i minnetekster.ts mot serveren og docs, tolkingen av husk- og
 * glem-stegene i samtalen, linjene med «Angre» og «Husk», seksjonene i Innstillinger, «Om deg» i Kontekst og trinnet
 * i veiviseren. Gjengitt med renderToStaticMarkup, uten DOM og uten nettverk. Isolert i en egen LEIV_HJEM.
 */
import * as React from "react";
import { register } from "node:module";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ui-minne-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

(globalThis as Record<string, unknown>).React = React;

// Komponentene importerer logoen med «?raw» og stilene (Vite). I Node blir .svg og .css tomme strenger.
register(
  "data:text/javascript," +
    encodeURIComponent(
      'export async function load(url, ctx, next) { if (/\\.(svg|css)(\\?|$)/.test(url)) return { format: "module", source: "export default \'\';", shortCircuit: true }; return next(url, ctx); }',
    ),
);

const tekster = await import("../ui/src/minnetekster.ts");
const minne = await import("../ui/src/minne.ts");
const server = await import("../src/minne.ts");
const { TRINN } = await import("../ui/src/oppstart.ts");
const { beskriv } = await import("../ui/src/komponenter/samtale/stegtekst.ts");
const { beskrivTillatelse } = await import("../ui/src/komponenter/samtale/tillatelser.ts");
const { AgentTur } = await import("../ui/src/komponenter/samtale/Logg.tsx");
const { Innstillinger } = await import("../ui/src/sider/Innstillinger.tsx");
const { OmMeg } = await import("../ui/src/komponenter/OmMeg.tsx");
const { Minneliste } = await import("../ui/src/komponenter/Minneliste.tsx");

type Minne = import("../ui/src/api.ts").Minne;
type Oversikt = import("../ui/src/api.ts").Minneoversikt;

const rot = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rot, fil), "utf8");
const tid = "2026-12-02T10:00:00.000Z";

function lagMinne(id: string, tekst: string, ekstra: Partial<Minne> = {}): Minne {
  return { id, tekst, status: "aktiv", kilde: "samtale", bareLokalt: false, oktId: "o1", oktTittel: "Svar på klage", opprettet: tid, endret: tid, ...ekstra };
}

function lagOversikt(ekstra: Partial<Oversikt> = {}): Oversikt {
  return {
    laering: "pa",
    omMegPa: true,
    omMeg: {},
    minner: [],
    iBruk: [],
    ikkeMed: [],
    brukesIkke: [],
    glemt: [],
    mottaker: { navn: "Claude (abonnement)", til: "Anthropic", lokal: false },
    grenser: { tegn: 200, aktiveAlle: 50, aktivePerProsjekt: 25, omMeg: { navn: 60, jobb: 300, arbeidsmate: 500, annet: 500 } },
    ...ekstra,
  };
}

const tur = (steg: { id: string; navn: string; input: Record<string, unknown>; resultat?: string; feil?: boolean }[], lokal = false) =>
  renderToStaticMarkup(
    React.createElement(AgentTur, {
      modellnavn: "Claude (abonnement)",
      lokal,
      deler: steg.map((s) => ({ type: "steg" as const, steg: s })),
      strommer: false,
      kanVaske: false,
      arbeidsmappe: "/Users/kari/Leiv",
    }),
  );
const tekstAv = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

/* ---------- Tekstene ---------- */

test("den faste teksten om hvor data går, står ordrett i grensesnittet og i docs", () => {
  assert.equal(
    tekster.DATALINJE,
    "Leiv sender ingen bruksstatistikk til utviklerne. En lokal modell behandler teksten på maskinen din. Bruker du en skymodell, får leverandøren meldingene og opplysningene Leiv legger ved. Leverandøren kan lagre dem etter vilkårene for kontoen din.",
  );
  assert.ok(les("docs/personvern.md").includes(tekster.DATALINJE));
  assert.equal(tekster.mottakerlinje({ navn: "Claude (abonnement)", til: "Anthropic", lokal: false }), "Nå: Claude (abonnement) – sendes til Anthropic.");
  assert.equal(tekster.mottakerlinje({ navn: "Qwen3 14B", lokal: true }), "Nå: Qwen3 14B – lokal modell, blir på maskinen.");
});

test("etikettene og erfaringsrådene er de samme som serveren bruker", () => {
  assert.deepEqual(tekster.OM_MEG_ETIKETTER, server.OM_MEG_ETIKETTER);
  assert.deepEqual(tekster.ERFARINGSRAD, server.ERFARINGSRAD);
  assert.deepEqual(
    tekster.ERFARINGSVALG.map((v) => v.tittel),
    ["Lite: Jeg er ny eller har prøvd litt.", "Noe: Jeg bruker det av og til.", "Mye: Jeg bruker det daglig eller jobber med det."],
  );
  assert.equal(tekster.MINNE.fullt, server.MINNET_FULLT_BRUKER);
});

test("«Se hva Leiv får» viser samme <om_meg>-blokk som instruksen", () => {
  const omMeg = {
    navn: "Kari",
    jobb: "Saksbehandler i en kommune.\nSkriver mest vedtak og svarbrev.",
    arbeidsmate: "Kort og konkret.",
    erfaringKi: "lite" as const,
    erfaringProgrammering: "mye" as const,
    erfaringDigitalt: "noe" as const,
    annet: "Skriver for <politikere>.",
  };
  const fil = { ...server.standardMinnefil(), omMeg };
  const instruks = server.omBrukeren({ fil, lokal: false, modus: "full", omfang: "samtale", kjente: [] }).tekst;
  const blokk = minne.omMegBlokk(omMeg);
  assert.ok(blokk.startsWith("<om_meg>\nNavn: Kari\n"), blokk);
  assert.ok(instruks.includes(blokk), `${blokk}\n---\n${instruks}`);
  assert.match(blokk, /Jobber med: Saksbehandler i en kommune\. \/ Skriver mest vedtak og svarbrev\./);
  assert.match(blokk, /Annet: Skriver for ‹politikere›\./);
  assert.equal(minne.omMegBlokk({}), "");
});

test("ingen tekst i grensesnittet ber om passord eller nøkler", () => {
  const alle = (o: unknown): string[] =>
    typeof o === "string" ? [o] : typeof o === "function" ? [] : o && typeof o === "object" ? Object.values(o).flatMap(alle) : [];
  for (const t of alle(tekster)) assert.doesNotMatch(t, /(skriv|oppgi|lim inn) (inn )?(passord|nøkkel|api-nøkkel)/i, t);
  assert.match(tekster.OM_MEG.merknad, /Skriv ikke passord, nøkler, fødselsnummer/);
});

/* ---------- Stegene i samtalen ---------- */

test("svarene fra serveren tolkes til riktig linje, og avvist tekst vises aldri", () => {
  const husk = (resultat: string, input: Record<string, unknown> = { tekst: "Vil ha korte svar." }) => minne.tolkMinnesteg({ navn: "husk", input, resultat });
  assert.deepEqual(husk(server.MINNESVAR.husket("m_abc123")), { type: "husket", id: "m_abc123", tekst: "Vil ha korte svar.", prosjekt: false });
  assert.deepEqual(husk(server.MINNESVAR.forslag), { type: "forslag", tekst: "Vil ha korte svar." });
  assert.deepEqual(husk(server.MINNESVAR.fullt), { type: "fullt" });
  const grunner: Record<string, string> = { hemmelighet: "hemmelighet", fodselsnummer: "fodselsnummer", tall: "tall", lenke: "lenke", kode: "kode", instruks: "instruks" };
  for (const [k, grunn] of Object.entries(grunner)) {
    assert.deepEqual(husk(server.AVVIST_AGENT[k as keyof typeof server.AVVIST_AGENT], { tekst: "[fjernet: så ut som en nøkkel]" }), { type: "avvist", grunn }, k);
  }
  // Svar som ikke er en linje i samtalen, står i verktøylinjen som andre steg.
  for (const r of [server.MINNESVAR.forMange, server.MINNESVAR.av, server.MINNESVAR.ikkeTilgjengelig, server.AVVIST_AGENT.lengde]) assert.equal(husk(r), undefined, r);
  assert.equal(minne.tolkMinnesteg({ navn: "husk", input: { tekst: "x" } }), undefined, "uten svar ennå");
  // Claude Code og Codex: samme verktøy via Leivs MCP-server.
  assert.deepEqual(minne.tolkMinnesteg({ navn: "mcp__leiv__glem", input: { id: "m_abc123" }, resultat: server.MINNESVAR.glemt("m_abc123") }), { type: "glemt", id: "m_abc123" });
  assert.equal(minne.tolkMinnesteg({ navn: "glem", input: { id: "m_x" }, resultat: server.MINNESVAR.ukjentId }), undefined);
  assert.equal(minne.tolkMinnesteg({ navn: "les_fil", input: {}, resultat: "Husket [m_abc123]" }), undefined);
});

test("linjen viser riktig tilstand ut fra oversikten og svaret til brukeren", () => {
  const m = lagMinne("m_abc123", "Vil ha korte svar.");
  const husket = { type: "husket" as const, id: m.id, tekst: m.tekst, prosjekt: false };
  assert.equal(minne.minnevisning(husket, null).type, "laster");
  assert.equal(minne.minnevisning(husket, lagOversikt({ minner: [m] })).type, "husket");
  assert.deepEqual(minne.minnevisning(husket, lagOversikt()), { type: "angret", id: m.id, tekst: m.tekst });

  const forslag = lagMinne("m_f00001", "Vil ha korte svar", { status: "forslag", grunn: "utenfra" });
  const steg = { type: "forslag" as const, tekst: "Vil ha  korte svar." };
  const v = minne.minnevisning(steg, lagOversikt({ minner: [forslag] }), { oktId: "o1" });
  assert.equal(v.type, "forslag");
  assert.equal(v.type === "forslag" && v.forste, false);
  // Første gang (laering «spor»): «Ja, husk» og «Ikke nå».
  const forste = minne.minnevisning(steg, lagOversikt({ laering: "spor", minner: [{ ...forslag, grunn: "forste" }] }));
  assert.equal(forste.type === "forslag" && forste.forste, true);
  assert.deepEqual(minne.minnevisning(steg, lagOversikt({ minner: [forslag] }), { svar: "ja" }), { type: "besvart", ja: true });
  assert.deepEqual(minne.minnevisning(steg, lagOversikt({ minner: [forslag] }), { svar: "ikke-na" }), { type: "ikke-na" });
  assert.deepEqual(minne.minnevisning(steg, lagOversikt({ minner: [{ ...forslag, status: "aktiv" }] })), { type: "besvart", ja: true });
  assert.deepEqual(minne.minnevisning(steg, lagOversikt()), { type: "besvart", ja: false });

  const glemt = { type: "glemt" as const, id: m.id };
  assert.deepEqual(minne.minnevisning(glemt, lagOversikt({ glemt: [m] })), { type: "glemt", id: m.id, minne: m });
  assert.deepEqual(minne.minnevisning(glemt, lagOversikt({ minner: [m] })), { type: "gjenopprettet", minne: m });
  assert.deepEqual(minne.minnevisning({ type: "avvist", grunn: "lenke" }, null), { type: "avvist", grunn: "lenke" });
});

test("«Husket:» med «Angre» og «Endre» står som egen linje, ikke inne i verktøylinjen", () => {
  minne.settMinneoversikt(lagOversikt({ minner: [lagMinne("m_abc123", "Vil ha korte svar.")] }));
  const html = tur([{ id: "k1", navn: "husk", input: { tekst: "Vil ha korte svar." }, resultat: server.MINNESVAR.husket("m_abc123") }]);
  const t = tekstAv(html);
  assert.match(t, /Husket: Vil ha korte svar\./);
  assert.match(html, />Angre</);
  assert.match(html, />Endre</);
  assert.doesNotMatch(t, /Brukte 1 verktøy/, "et husk-steg alene gir ingen verktøylinje");
  assert.match(html, /class="mi-linjer" aria-live="polite"/);

  // Sammen med et annet verktøy: verktøylinjen teller bare det andre.
  const begge = tekstAv(
    tur([
      { id: "k0", navn: "les_fil", input: { sti: "notat.md" }, resultat: "Hei" },
      { id: "k1", navn: "mcp__leiv__husk", input: { tekst: "Vil ha korte svar." }, resultat: server.MINNESVAR.husket("m_abc123") },
    ]),
  );
  assert.match(begge, /Brukte 1 verktøy/);
  assert.match(begge, /Husket: Vil ha korte svar\./);

  // Angret (minnet finnes ikke lenger): «Husk likevel».
  minne.settMinneoversikt(lagOversikt());
  const angret = tur([{ id: "k1", navn: "husk", input: { tekst: "Vil ha korte svar." }, resultat: server.MINNESVAR.husket("m_abc123") }]);
  assert.match(tekstAv(angret), /Angret\. Leiv husker ikke dette\./);
  assert.match(angret, />Husk likevel</);
});

test("forslag, første gang og avvisning gir riktige knapper og tekst", () => {
  const forslag = lagMinne("m_f00001", "Vil ha korte svar.", { status: "forslag", grunn: "utenfra" });
  minne.settMinneoversikt(lagOversikt({ minner: [forslag] }));
  const steg = [{ id: "k1", navn: "husk", input: { tekst: "Vil ha korte svar." }, resultat: server.MINNESVAR.forslag }];
  const html = tur(steg);
  assert.match(tekstAv(html), /Vil du at Leiv skal huske dette\? «Vil ha korte svar\.»/);
  assert.match(html, />Husk</);
  assert.match(html, />Nei takk</);
  assert.ok(html.includes(`title="${tekster.SAMTALE.forslagUtenfraTittel}"`));

  minne.settMinneoversikt(lagOversikt({ laering: "spor", minner: [{ ...forslag, grunn: "forste" }] }));
  const forste = tur(steg);
  assert.match(tekstAv(forste), /Leiv kan huske ting om deg til senere samtaler\. Vil du det\? Først ut: «Vil ha korte svar\.»/);
  assert.match(forste, />Ja, husk</);
  assert.match(forste, />Ikke nå</);
  assert.match(forste, /href="#\/innstillinger\/minne"[^>]*>Les mer</);

  minne.settMinneoversikt(lagOversikt({ minner: [{ ...forslag, grunn: "helse" }] }));
  assert.match(tekstAv(tur(steg)), /Det ser ut til å handle om helse\. Det sendes med til modellen du bruker\./);

  const avvist = tur([{ id: "k1", navn: "husk", input: { tekst: "[fjernet: så ut som en nøkkel]" }, resultat: server.AVVIST_AGENT.hemmelighet, feil: true }]);
  assert.match(tekstAv(avvist), /Leiv lagret ikke dette, fordi det så ut som et passord eller en nøkkel\./);
  assert.doesNotMatch(avvist, /fjernet/);
  assert.doesNotMatch(avvist, /<button/, "ingen knapper på en avvisning");
});

test("glem: «Glemte:» med «Angre» når Leiv vet hva som ble glemt", () => {
  const m = lagMinne("m_abc123", "Vil ha korte svar.");
  minne.settMinneoversikt(lagOversikt({ glemt: [m] }));
  const html = tur([{ id: "k1", navn: "glem", input: { id: "m_abc123" }, resultat: server.MINNESVAR.glemt("m_abc123") }]);
  assert.match(tekstAv(html), /Glemte: Vil ha korte svar\./);
  assert.match(html, />Angre</);
  minne.settMinneoversikt(lagOversikt());
  const ukjent = tur([{ id: "k1", navn: "glem", input: { id: "m_abc123" }, resultat: server.MINNESVAR.glemt("m_abc123") }]);
  assert.match(tekstAv(ukjent), /Glemte et minne\./);
  assert.doesNotMatch(ukjent, /<button/);
});

test("stegtekst og «Tillat alltid» har norske navn for husk og glem", () => {
  assert.deepEqual(beskriv({ navn: "husk", input: { tekst: "x" } }), { pagar: "Husker", ferdig: "Husket" });
  assert.deepEqual(beskriv({ navn: "mcp__leiv__glem", input: {} }), { pagar: "Glemmer", ferdig: "Glemte" });
  assert.equal(beskrivTillatelse("husk").navn, "Huske ting om deg");
  assert.equal(beskrivTillatelse("mcp__leiv__husk").navn, "Huske ting om deg");
});

/* ---------- Innstillinger ---------- */

const visInnstillinger = (del?: string) => renderToStaticMarkup(React.createElement(Innstillinger, {
  del,
  oppdater: async () => {},
  status: {
    konfig: { arbeidsmappe: "/test", borealis: { aktiv: false }, modeller: [], tilgang: "spor-forst" },
    borealis: { installert: false, ollama: false }, anbefaling: { niva: "4b" },
  } as import("../ui/src/api.ts").Status,
}));

test("innstillingene viser en emneliste, og hver lenke åpner bare det valgte emnet", () => {
  const oversikt = visInnstillinger();
  const deler = ["modeller", "kontoer", "mappe", "om-meg", "minne", "sprak", "tale", "utseende", "varsler", "om"];
  assert.deepEqual([...oversikt.matchAll(/href="#\/innstillinger\/([^"]+)"/g)].map((m) => m[1]), deler);
  assert.doesNotMatch(oversikt, /class="in-rader"/);
  for (const del of deler) {
    const html = visInnstillinger(del);
    assert.equal((html.match(/class="in-rader"/g) ?? []).length, 1, del);
    assert.ok(html.includes(`id="${del}"`), del);
    assert.match(html, /href="#\/innstillinger"/);
  }
  assert.match(visInnstillinger("modeller"), /<h1[^>]*>KI-modeller<\/h1>/);
  assert.equal(visInnstillinger("ukjent"), oversikt);
});

test("direkteinnganger til innstillinger virker med gamle navn og et bestemt minne", () => {
  for (const [alias, del] of Object.entries({ meg: "om-meg", profil: "om-meg", "om-deg": "om-meg", husk: "minne", hukommelse: "minne", tilgang: "mappe", mikrofon: "tale", innlogging: "kontoer" })) {
    assert.equal(visInnstillinger(alias), visInnstillinger(del), alias);
  }
  assert.match(visInnstillinger("om"), /Samtaler, innstillinger, «Om meg», minne og nøkler/);
  assert.ok(tekster.DATA_TITTEL.startsWith("Samtaler, innstillinger, «Om meg», minne og nøkler lagres i Leivs datamappe på maskinen din.\n"));
  assert.equal(minne.endreFraAdresse("#/innstillinger/minne?endre=m_abc123"), "m_abc123");
  assert.equal(minne.endreFraAdresse("#/innstillinger/minne?endre=../x"), undefined);
});

test("«Om meg»: etiketter koblet til feltene, tellere, ingen erfaring valgt fra start og «Se hva Leiv får» lukket", () => {
  minne.settMinneoversikt(lagOversikt());
  const html = renderToStaticMarkup(React.createElement(OmMeg));
  const t = tekstAv(html);
  for (const etikett of Object.values(tekster.OM_MEG_ETIKETTER)) assert.ok(t.includes(etikett), etikett);
  // Hvert tekstfelt har en <label for> som peker på feltet, og telleren er koblet med aria-describedby.
  for (const m of html.matchAll(/<label for="([^"]+)" class="mi-etikett">/g)) {
    assert.match(html, new RegExp(`id="${m[1]!.replace(/[:]/g, "\\:")}"[^>]*aria-describedby="[^"]*teller`));
  }
  assert.match(t, /0 av 60 tegn/);
  assert.match(t, /0 av 300 tegn/);
  assert.doesNotMatch(html, /aria-pressed="true"/, "ingen erfaringsknapp er valgt fra start");
  assert.match(html, /<details class="mi-forhand"><summary>Se hva Leiv får<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.ok(t.includes(tekster.OM_MEG.innledning));
  assert.ok(t.includes(tekster.OM_MEG.merknad));
  assert.ok(t.includes(tekster.DATALINJE));
  assert.match(t, /Nå: Claude \(abonnement\) – sendes til Anthropic\./);
  assert.match(html, /role="switch" aria-checked="true" aria-label="Bruk «Om meg»"/);
  assert.match(html, /role="status" aria-live="polite"/);
});

test("Minne: forslag, grupper med tellere, kilder og merker", () => {
  minne.settMinneoversikt(
    lagOversikt({
      laering: "spor",
      minner: [
        lagMinne("m_a00001", "Vil ha referater som punktliste.", { kilde: "bruker", oktId: undefined, oktTittel: undefined }),
        lagMinne("m_a00002", "Tallene står i hele tusen kroner.", { prosjektId: "p1", prosjektnavn: "Budsjett 2027", bareLokalt: true }),
        lagMinne("m_a00003", "Skriver for politikere.", { oktId: undefined }),
        lagMinne("m_f00001", "Bruker Word til alt.", { status: "forslag", grunn: "utenfra" }),
      ],
      ikkeMed: ["m_a00003"],
      brukesIkke: [],
    }),
  );
  const html = renderToStaticMarkup(React.createElement(Minneliste));
  const t = tekstAv(html);
  assert.match(t, /Ikke valgt ennå\. Leiv spør deg første gang\./);
  assert.match(html, /role="switch" aria-checked="false" aria-label="Husk ting om meg underveis"/);
  assert.match(t, /Venter på svar \(1\)/);
  assert.match(t, /Leiv har ikke lagret disse ennå\. Si ja til det som stemmer\./);
  assert.match(html, /aria-label="Husk: Bruker Word til alt\."/);
  assert.match(t, /Det Leiv husker \(3\)/);
  assert.match(t, /Alle samtaler 2 av 50/);
  assert.match(t, /Prosjektet «Budsjett 2027» 1 av 25/);
  assert.match(t, /Lagt til av deg · 2\. desember/);
  assert.match(t, /Fra «Svar på klage» · 2\. desember/);
  assert.match(html, /href="#\/samtale\/o1"/);
  assert.match(t, /Fra en slettet samtale · 2\. desember/);
  assert.match(t, /Bare lokale modeller/);
  assert.match(html, />Tillat sky</);
  assert.match(t, /Ikke med nå/);
  assert.match(html, /aria-label="Glem: Vil ha referater som punktliste\."/);
  assert.match(html, />Glem alt</);

  minne.settMinneoversikt(lagOversikt());
  assert.ok(tekstAv(renderToStaticMarkup(React.createElement(Minneliste))).includes(tekster.MINNE.tom));
});

test("grupperinger, plass og «Om deg» i Kontekst", () => {
  const o = lagOversikt({
    minner: [
      lagMinne("m_a00001", "Første minne her.", { endret: "2026-12-01T00:00:00.000Z" }),
      lagMinne("m_a00002", "Andre minne her.", { endret: "2026-12-02T00:00:00.000Z" }),
      lagMinne("m_a00003", "Prosjektminne her.", { prosjektId: "p1", prosjektnavn: "B" }),
      lagMinne("m_a00004", "Lokalt minne her.", { bareLokalt: true }),
      lagMinne("m_a00005", "Ser ut som en nøkkel.", {}),
      lagMinne("m_f00001", "Forslag her.", { status: "forslag" }),
    ],
    brukesIkke: ["m_a00005"],
    omMeg: { navn: "Kari" },
  });
  const g = minne.grupperMinner(o);
  assert.equal(g.forslag.length, 1);
  assert.equal(g.aktive, 5);
  assert.deepEqual(
    g.grupper.map((x) => x.prosjektId ?? "alle"),
    ["alle", "p1"],
  );
  assert.equal(g.grupper[0]!.minner[0]!.id !== "m_a00001", true, "nyeste først");
  assert.equal(minne.harPlass(o), true);
  assert.equal(minne.harPlass({ ...o, grenser: { ...o.grenser, aktivePerProsjekt: 1 } }, "p1"), false);

  // Sky: det lokale minnet sendes ikke hit, og det som ikke brukes, telles ikke.
  assert.deepEqual(minne.kontekstTelling(o, { lokal: false }), { omMeg: true, antall: 2, lokaleIkkeHit: 1 });
  assert.deepEqual(minne.kontekstTelling(o, { lokal: true, prosjektId: "p1" }), { omMeg: true, antall: 4, lokaleIkkeHit: 0 });
  assert.equal(tekster.KONTEKST.bruker(true, 8), "Bruker «Om meg» og 8 ting Leiv husker.");
  assert.equal(tekster.KONTEKST.lokaleIkkeHit(3), "3 ting Leiv lærte med lokal modell, sendes ikke hit.");
  const panel = les("ui/src/komponenter/samtale/KontekstPanel.tsx");
  assert.match(panel, /<OmDeg prosjektId=\{p\.prosjektId\} lokal=\{info\?\.lokal \?\? true\} av=\{p\.avslatteVerktoy\.includes\("minne"\)\} \/>/);
});

/* ---------- Veiviseren og prosjekter ---------- */

test("veiviseren har «Om deg» før «Klar», og «Hopp over» lagrer ingenting", () => {
  assert.equal(TRINN[TRINN.length - 1], "Klar");
  assert.equal(TRINN.at(-2), tekster.VEIVISER.trinn);
  const kode = les("ui/src/sider/Veiviser.tsx");
  assert.doesNotMatch(kode, /trinn === [1-9]/, "trinnene etter Velkommen er navngitte konstanter");
  // «Hopp over» går bare videre. «Neste» lagrer først.
  assert.match(kode, /\{trinn === OM_DEG && \(\s*<button type="button" className="knapp tekst" onClick=\{neste\}>\s*\{VEIVISER\.hoppOver\}/);
  assert.match(kode, /if \(await omDeg\.lagre\(\)\) neste\(\);/);
  // Valget sendes bare når brukeren har valgt: uten valg forblir minnet «ikke valgt ennå».
  assert.match(kode, /if \(laering\) await minneApi\.innstillinger\(\{ laering \}\);/);
  assert.match(kode, /\{omMegTom && <p className="vv-setning mi-vv-klar">\{VEIVISER\.klarLinje\}<\/p>\}/);
});

test("slettebekreftelsen for prosjekter sier at minnene i prosjektet slettes", () => {
  assert.equal(tekster.PROSJEKT_SLETT_TILLEGG, "Det Leiv husker i prosjektet, slettes også.");
  assert.match(les("ui/src/komponenter/Prosjekthandlinger.tsx"), /Filene i mappen og samtalene beholdes\. \{PROSJEKT_SLETT_TILLEGG\}/);
});
