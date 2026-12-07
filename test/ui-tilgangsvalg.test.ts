/**
 * Tilgang og godkjenning, slik at brukeren ikke får unødvendig mange spørsmål om tillatelser:
 * - Kontekst viser tilgangen («Spør først» / «Full tilgang») med «Bytt». ⓘ ved «Verktøy» sier at bryterne ikke er
 *   tillatelser.
 * - Etter mange godkjenninger i «Spør først» foreslås full tilgang med én dempet linje under kortet. Lukkes den,
 *   kommer den ikke igjen.
 * - Innstillinger sier at tilgangen der gjelder nye samtaler.
 * - Statuslinjen fra Claude Code viser visningsnavnet («Claude Opus 5.5») og bare mappenavnet, med stien i title.
 * T2 (kommandoen i kortet) ligger i test/stegtekst.test.ts. Ren logikk og kildefiler, ingen nettleser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/* ---------- Lagring som i nettleseren (kan slås av for å etterligne privat modus) ---------- */
const lager = new Map<string, string>();
let lagringVirker = true;
const g = globalThis as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => {
    if (!lagringVirker) throw new Error("SecurityError");
    return lager.get(k) ?? null;
  },
  setItem: (k: string, v: string) => {
    if (!lagringVirker) throw new Error("SecurityError");
    lager.set(k, String(v));
  },
  removeItem: (k: string) => void lager.delete(k),
};

// ekstern.ts leser stiene når den lastes: bruk en egen Leiv-mappe.
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tilgangsvalg-"));
process.env.LEIV_HJEM = hjem;

const tv = await import("../ui/src/komponenter/samtale/tilgangsvalg.ts");
const { kortStatuslinje } = await import("../ui/src/komponenter/samtale/merker.ts");
const { claudeModellnavn, claudeStatuslinje } = await import("../src/leverandorer/ekstern.ts");
const { FASTE_MODELLER } = await import("../src/modellkatalog.ts");

const rot = path.resolve(import.meta.dirname, "..");
const les = (fil: string) => fs.readFileSync(path.join(rot, fil), "utf8");

type Del = Parameters<typeof tv.godkjentITuren>[0][number];
const kort = (id: string, besvart?: boolean, godkjent?: boolean): Del => ({
  type: "godkjenning",
  foresporsel: { id, navn: "Bash", input: { command: "ls" }, beskrivelse: "", ...(besvart ? { besvart, godkjent } : {}) },
});
const ALLE_VALG = [
  { alltid: true, full: true },
  { alltid: true, full: false },
  { alltid: false, full: true },
] as const;

/* ---------- Tilgang i Kontekst ---------- */

test("navn, forklaringer og «Bytt» til det andre valget", () => {
  assert.deepEqual(tv.TILGANGSNAVN, { "spor-forst": "Spør først", full: "Full tilgang" });
  assert.equal(tv.annenTilgang("spor-forst"), "full");
  assert.equal(tv.annenTilgang("full"), "spor-forst");
  assert.equal(tv.VERKTOY_FORKLARING, "Bryterne bestemmer hvilke verktøy Leiv kan bruke. Om Leiv spør før den bruker dem, bestemmer du under Tilgang.");
  assert.equal(tv.TILGANGSFORKLARING["spor-forst"], "Leiv spør før den endrer filer eller kjører kommandoer.");
  assert.equal(tv.TILGANGSFORKLARING.full, "Leiv kan endre filer og kjøre kommandoer i arbeidsmappen uten å spørre.");
  // Klarspråk: ingen utropstegn, og du-form uten «De».
  for (const t of [...Object.values(tv.TILGANGSFORKLARING), tv.VERKTOY_FORKLARING, ...ALLE_VALG.map(tv.forslagstekst), tv.TILGANG_STANDARD_MERKNAD, tv.FULL_TILGANG_MERKNAD]) {
    assert.doesNotMatch(t, /!/, t);
    assert.doesNotMatch(t, /\bDe\b|\bDem\b|\bDeres\b/, t);
  }
});

test("Kontekst har seksjonen Tilgang under Mappe, med «Bytt», og ⓘ ved Verktøy", () => {
  const kp = les("ui/src/komponenter/samtale/KontekstPanel.tsx");
  const mappe = kp.indexOf('<Seksjon tittel="Mappe">');
  const tilgang = kp.indexOf('<Seksjon tittel="Tilgang">');
  const verktoy = kp.indexOf('<Seksjon tittel="Verktøy" info={VERKTOY_FORKLARING}>');
  assert.ok(mappe > 0 && tilgang > mappe && verktoy > tilgang, "rekkefølgen er Mappe, Tilgang, …, Verktøy");
  const seksjon = kp.slice(tilgang, kp.indexOf("</Seksjon>", tilgang));
  assert.match(seksjon, /\{TILGANGSNAVN\[p\.tilgang\]\}/);
  assert.match(seksjon, /title=\{TILGANGSFORKLARING\[p\.tilgang\]\}/);
  assert.match(seksjon, />\s*Bytt\s*</);
  // Navnet begynner med det som står på knappen («Bytt»), og sier hva du bytter til.
  assert.match(seksjon, /aria-label=\{p\.tilgang === "full" \? "Bytt til Spør først" : "Bytt til Full tilgang"\}/);
  assert.match(seksjon, /onClick=\{\(\) => p\.endreTilgang\(annenTilgang\(p\.tilgang\)\)\}/);
  assert.match(kp, /<InfoKnapp etikett=\{`Om \$\{tittel\.toLocaleLowerCase\("nb"\)\}`\}/);
  // Full tilgang går fortsatt gjennom bekreftelsen i skrivefeltet (Samtale sender TILGANG_HENDELSE), Spør først direkte.
  const samtale = les("ui/src/sider/Samtale.tsx");
  assert.match(samtale, /endreTilgang=\{\(t\) => \(t === "full" \? window\.dispatchEvent\(new Event\(TILGANG_HENDELSE\)\) : endreTilgang\(t\)\)\}/);
  const komponist = les("ui/src/komponenter/samtale/Komponist.tsx");
  assert.match(komponist, /window\.addEventListener\(TILGANG_HENDELSE, ved\)/);
  assert.match(komponist, /tittel="Gi Leiv full tilgang\?"/);
  // Full tilgang er rød, Spør først rolig (DESIGN.md §1).
  assert.match(les("ui/src/stiler/kontekst.css"), /\.kt-tilgang\.full \.kt-ikon, \.kt-tilgang\.full \.kt-navn \{ color: var\(--signal\); \}/);
});

/* ---------- Forslag etter mange spørsmål ---------- */

test("forslaget vises etter 3 godkjenninger i turen eller 5 i samtalen, bare i Spør først og mens et kort venter", () => {
  assert.equal(tv.FORSLAG_ETTER_TUR, 3);
  assert.equal(tv.FORSLAG_ETTER_SAMTALE, 5);
  const vis = (v: Partial<Parameters<typeof tv.visForslag>[0]>) =>
    tv.visForslag({ tilgang: "spor-forst", iTuren: 0, iSamtalen: 0, venter: true, lukket: false, ...v });
  assert.equal(vis({ iTuren: 2, iSamtalen: 2 }), false);
  assert.equal(vis({ iTuren: 3, iSamtalen: 3 }), true);
  assert.equal(vis({ iTuren: 1, iSamtalen: 4 }), false);
  assert.equal(vis({ iTuren: 1, iSamtalen: 5 }), true);
  assert.equal(vis({ iTuren: 0, iSamtalen: 9 }), true);
  // Full tilgang, ingen kort som venter, eller lukket: ingen linje.
  assert.equal(vis({ iTuren: 9, iSamtalen: 9, tilgang: "full" }), false);
  assert.equal(vis({ iTuren: 9, iSamtalen: 9, venter: false }), false);
  assert.equal(vis({ iTuren: 9, iSamtalen: 9, lukket: true }), false);
  // Aldri i en case, der øver du på å lese kortene.
  assert.equal(vis({ iTuren: 9, iSamtalen: 9, iCase: true }), false);
  assert.equal(vis({ iTuren: 9, iSamtalen: 9, iCase: false }), true);
  assert.match(les("ui/src/sider/Samtale.tsx"), /iCase: Boolean\(kc\),/);
  assert.equal(tv.forslagstekst({ alltid: true, full: true }), "Mange spørsmål? Velg «Tillat alltid» under ⋯ for det som går igjen, eller gi Leiv full tilgang.");
  assert.equal(tv.forslagstekst({ alltid: true, full: false }), "Mange spørsmål? Velg «Tillat alltid» under ⋯ for det som går igjen.");
  assert.equal(tv.forslagstekst({ alltid: false, full: true }), "Mange spørsmål? Du kan gi Leiv full tilgang i denne samtalen.");
  assert.equal(tv.forslagstekst({ alltid: false, full: false }), "");
});

test("linjen nevner det tryggere valget før full tilgang, og er kort", () => {
  const t = tv.forslagstekst({ alltid: true, full: true });
  // «Tillat alltid» er starten på menyvalget under ⋯ på kortet (Logg.tsx), og står før full tilgang.
  assert.match(les("ui/src/komponenter/samtale/Logg.tsx"), />\s*Tillat alltid i denne samtalen\s*</);
  assert.ok(t.includes("«Tillat alltid» under ⋯"), t);
  assert.ok(t.indexOf("Tillat alltid") < t.indexOf("full tilgang"), t);
  // Kort: høyst to linjer på mobil (375 px, 13 px Inter, omtrent 50 tegn per linje).
  for (const v of ALLE_VALG) assert.ok([...tv.forslagstekst(v)].length <= 95, `${[...tv.forslagstekst(v)].length} tegn: ${tv.forslagstekst(v)}`);
  // Forklaringen av full tilgang står i bekreftelsen lenken åpner, ikke i linjen.
  assert.doesNotMatch(t, /uten å spørre/);
  // Lenken er ikke mer framtredende enn resten: dempet farge som linjen, ikke lenkefargen.
  const lenke = /\.logg-forslag-lenke \{([^}]*)\}/.exec(les("ui/src/stiler/samtale.css"))?.[1] ?? "";
  assert.match(lenke, /color: inherit;/);
  assert.doesNotMatch(lenke, /--lenke|--signal|font-weight/);
  assert.match(lenke, /text-decoration: underline/);
});

test("godkjenninger i turen telles én gang per kort, fra serveren og fra svarene her", () => {
  const deler: Del[] = [kort("a", true, true), kort("b", true, false), kort("c", true, true), kort("d"), { type: "tekst", tekst: "x" }];
  assert.equal(tv.godkjentITuren(deler), 2);
  // «d» er svart «Tillat» her, men serveren har ikke svart ennå. «a» er også i kartet: telles bare én gang.
  assert.equal(tv.godkjentITuren(deler, new Map([["a", "ja"], ["d", "alltid"]])), 3);
  assert.equal(tv.godkjentITuren(deler, new Map([["d", "nei"]])), 2);
});

test("linjen nevner bare valgene som hjelper for kortet som venter", () => {
  const venter = (f: Partial<Extract<Del, { type: "godkjenning" }>["foresporsel"]>): Del[] => [
    kort("a", true, true),
    { type: "godkjenning", foresporsel: { id: "v", navn: "x", input: {}, beskrivelse: "", ...f } },
  ];
  // Kommandokort: begge valgene.
  assert.deepEqual(tv.forslagsvalg(venter({})), { alltid: true, full: true });
  // Kort uten ⋯ (fil utenfor arbeidsmappen o.l.): bare full tilgang.
  assert.deepEqual(tv.forslagsvalg(venter({ alltid: false })), { alltid: false, full: true });
  // Full tilgang fjerner ikke kortet, men «Tillat alltid» finnes (et nettsted som ikke er godkjent): bare «Tillat alltid».
  assert.deepEqual(tv.forslagsvalg(venter({ full: false })), { alltid: true, full: false });
  // Sending: ingen ⋯, og full tilgang hjelper ikke. Ingen linje.
  assert.deepEqual(tv.forslagsvalg(venter({ alltid: false, full: false })), { alltid: false, full: false });
  // Kobling Leiv ikke har gått gjennom: «Tillat alltid» gjør hele verktøyet fritt, og full tilgang hjelper ikke. Ingen linje.
  assert.deepEqual(tv.forslagsvalg(venter({ ukjentKobling: true, full: false })), { alltid: false, full: false });
  // Kortet er besvart: ingenting venter.
  assert.deepEqual(tv.forslagsvalg([kort("a", true, true)]), { alltid: false, full: false });
  // Hjelper ingen av valgene, vises ikke linjen (Samtale.tsx).
  const samtale = les("ui/src/sider/Samtale.tsx");
  assert.match(samtale, /const valg = forslagsvalg\(turDeler\);/);
  assert.match(samtale, /venter: valg\.alltid \|\| valg\.full,/);
  assert.match(samtale, /\? \{\s*valg,\s*gi:/);
  // Feltene fra serveren tas med på kortet, både fra strømmen og når turen hentes på nytt.
  assert.equal(samtale.match(/\.\.\.\(h\.full === false \? \{ full: false as const \} : \{\}\), \.\.\.\(h\.ukjentKobling === true \? \{ ukjentKobling: true as const \} : \{\}\)/g)?.length, 2);
  // Logg.tsx viser bitene for valgene, ikke en fast tekst.
  assert.match(les("ui/src/komponenter/samtale/Logg.tsx"), /\{forslagsbiter\(valg\)\.map\(/);
});

test("under et kommandokort uten «Tillat alltid» sier linjen at kommandoen må godkjennes hver gang", () => {
  const venter = (navn: string, f: Partial<Extract<Del, { type: "godkjenning" }>["foresporsel"]>): Del[] => [
    { type: "godkjenning", foresporsel: { id: "v", navn, input: { kommando: "python3 analyse.py" }, beskrivelse: "", ...f } },
  ];
  assert.deepEqual(tv.forslagsvalg(venter("kjor_kommando", { alltid: false })), { alltid: false, full: true, kommando: true });
  // Med «Tillat alltid» på kortet, eller for andre verktøy, er linjen som før. En kommando som kan kjøre programmer
  // (`alltidRisiko`), har valget, men advarselen kommer før det lagres.
  assert.deepEqual(tv.forslagsvalg(venter("kjor_kommando", {})), { alltid: true, full: true });
  assert.deepEqual(tv.forslagsvalg(venter("kjor_kommando", { alltidRisiko: true, alltidAdvarsler: ["hemmeligheter"] })), { alltid: true, full: true });
  assert.deepEqual(tv.forslagsvalg(venter("Write", { alltid: false })), { alltid: false, full: true });
  // Claude Codes Bash, PowerShell og Monitor får aldri «Tillat alltid», heller ikke for ls, så linjen forklarer ikke valget der.
  for (const navn of ["Bash", "PowerShell", "Monitor"]) assert.deepEqual(tv.forslagsvalg(venter(navn, { alltid: false })), { alltid: false, full: true }, navn);
  assert.equal(
    tv.forslagstekst({ alltid: false, full: true, kommando: true }),
    "Mange spørsmål? Denne kommandoen må godkjennes hver gang. Leiv kan ikke huske valget for den. Du kan også gi Leiv full tilgang.",
  );
  assert.equal(tv.forslagstekst({ alltid: false, full: false, kommando: true }), `Mange spørsmål? ${tv.KOMMANDO_UTEN_ALLTID}`);
  assert.equal(tv.forslagstekst({ alltid: true, full: true, kommando: true }), tv.forslagstekst({ alltid: true, full: true }));
  assert.doesNotMatch(tv.KOMMANDO_UTEN_ALLTID, /!|\bDe\b/);
});

test("skjermlesere leser ⋯ i linjen som «Flere valg», som knappen på kortet", () => {
  assert.equal(tv.MENY_NAVN, "Flere valg");
  assert.deepEqual(tv.forslagsbiter({ alltid: true, full: false })[1], { meny: true });
  const logg = les("ui/src/komponenter/samtale/Logg.tsx");
  assert.match(logg, /aria-label="Flere valg"/);
  assert.match(logg, /<span key=\{i\} role="img" aria-label=\{MENY_NAVN\}>\s*\{MENY_TEGN\}\s*<\/span>/);
});

test("tallet per samtale lever i siden, og hver samtale teller for seg", () => {
  tv.nullstillForslag();
  assert.equal(tv.antallGodkjent("s1"), 0);
  for (let i = 1; i <= 5; i++) assert.equal(tv.tellGodkjenning("s1"), i);
  assert.equal(tv.tellGodkjenning("s2"), 1);
  assert.equal(tv.antallGodkjent("s1"), 5);
  assert.equal(tv.antallGodkjent("s2"), 1);
  // Samtale.tsx teller «Tillat» og «Tillat alltid», ikke «Avslå», og ikke «Sende til sky?» (full tilgang fjerner ikke det kortet).
  const samtale = les("ui/src/sider/Samtale.tsx");
  assert.match(samtale, /if \(svar !== "nei" && gjelder && !personvern\) tellGodkjenning\(gjelder\);/);
  assert.match(samtale, /const personvern = .*erPersonvernkort\(kortet\.foresporsel\);/);
});

test("lukket forslag kommer ikke igjen, heller ikke uten lagring", () => {
  tv.nullstillForslag();
  lager.clear();
  lagringVirker = true;
  assert.equal(tv.forslagLukket(), false);
  tv.lukkForslag();
  assert.equal(tv.forslagLukket(), true);
  assert.equal(lager.get(tv.FORSLAG_LAGRINGSNOKKEL), "lukket");
  // Ny side (modulen lastet på nytt): lest fra lagringen.
  tv.nullstillForslag();
  assert.equal(tv.forslagLukket(), true);
  // Privat modus: lagringen kaster. Lukket gjelder likevel så lenge siden er åpen.
  lager.clear();
  tv.nullstillForslag();
  lagringVirker = false;
  assert.equal(tv.forslagLukket(), false);
  assert.doesNotThrow(() => tv.lukkForslag());
  assert.equal(tv.forslagLukket(), true);
  lagringVirker = true;
  tv.nullstillForslag();
});

test("linjen ligger under kortene, har lenken til bekreftelsen og ✕, og vises bare mens et kort venter", () => {
  const logg = les("ui/src/komponenter/samtale/Logg.tsx");
  assert.match(logg, /\{tilgangsforslag && venter && <Forslagslinje \{\.\.\.tilgangsforslag\} fokusSkrivefelt=\{fokusSkrivefelt\} \/>\}/);
  assert.match(logg, /<button key=\{i\} type="button" className="logg-forslag-lenke" onClick=\{\(\) => gi\(ventendeKort\(\)\)\}>\s*\{b\.lenke\}/);
  assert.match(logg, /aria-label="Lukk forslaget"/);
  // Linjen sitter i aria-live-området til godkjenningene, etter kortene.
  const omrade = logg.slice(logg.indexOf('<div className="logg-godkjenninger" aria-live="polite">'));
  assert.ok(omrade.indexOf("<Godkjenningskort") < omrade.indexOf("<Forslagslinje"));
  // Lenken åpner den vanlige bekreftelsen i skrivefeltet. Ingen ny serverlogikk.
  const samtale = les("ui/src/sider/Samtale.tsx");
  // Sier du ja, får kortet som venter (Tillat) fokus, ikke skrivefeltet: linjen med lenken er borte da.
  assert.match(samtale, /gi: \(fokusEtterJa\) => window\.dispatchEvent\(new CustomEvent<TilgangHendelseDetalj>\(TILGANG_HENDELSE, \{ detail: \{ fokusEtterJa \} \}\)\)/);
  const komponist = les("ui/src/komponenter/samtale/Komponist.tsx");
  assert.match(komponist, /apneFullBekreftelse\(document\.activeElement as HTMLElement \| null, detalj\?\.fokusEtterJa\)/);
  assert.match(komponist, /const etterJa = ja \? tilgangFokusEtterJa\.current : undefined;/);
  assert.match(komponist, /etterJa\?\.\(\) \?\? \(el && el\.isConnected \? el : tekstfelt\.current\)/);
  assert.doesNotMatch(les("ui/src/komponenter/samtale/tilgangsvalg.ts"), /api\.|fetch\(/);
  // Rolig: dempet tekst, ikke rød.
  const regel = /\.logg-forslag \{([^}]*)\}/.exec(les("ui/src/stiler/samtale.css"))?.[1] ?? "";
  assert.match(regel, /color: var\(--dempet\)/);
  assert.doesNotMatch(regel, /--signal/);
});

test("full tilgang gjelder med en gang i turen som går; Spør først venter til turen er ferdig", () => {
  const samtale = les("ui/src/sider/Samtale.tsx");
  const endre = samtale.slice(samtale.indexOf("const endreTilgang = (t: Tilgang) => {"), samtale.indexOf("const endreAvslatte"));
  // Under en tur: PATCH med en gang (serveren endrer økten turen jobber i), ikke i køen.
  assert.match(
    endre,
    /if \(t === "full" && arbeider && okt && modellFor\(tur\?\.modellId \?\? okt\.modellId\)\?\.type !== "codex"\) \{\s*void fullTilgangNa\(okt\.id, tilgang, okt\.tilgang\);\s*return;\s*\}/,
  );
  assert.match(endre, /taUtAvKo\(oktId, "tilgang"\);/);
  assert.match(endre, /await api\.send<Okt>\(`\/okter\/\$\{oktId\}`, \{ tilgang: "full" \}, "PATCH"\);/);
  // Feiler lagringen, går valget tilbake.
  assert.match(endre, /catch \(e\) \{\s*settTilgangLokalt\(forrige\);/);
  // Codex: sandkassen er satt da turen startet, så full tilgang gjelder fra neste melding (via køen, med linjen om det).
  assert.match(endre, /Codex kan heller ikke få mer tilgang midt i en tur/);
  // Alt annet (også Spør først) går som før gjennom endreOkt og køen.
  assert.match(endre, /void endreOkt\(\{ tilgang: t \}/);
});

/* ---------- Innstillinger ---------- */

test("Innstillinger › Mappe og tilgang sier at valget gjelder nye samtaler", () => {
  assert.equal(tv.TILGANG_STANDARD_MERKNAD, "Gjelder nye samtaler. I en åpen samtale bytter du tilgang i skrivefeltet eller i Kontekst.");
  const inn = les("ui/src/sider/Innstillinger.tsx");
  const seksjon = inn.slice(inn.indexOf('navn="Arbeidsmappe"'), inn.indexOf('navn="Tema"'));
  assert.match(seksjon, /<Rad navn="Tilgang"[^>]*klasse="ko-rad">/);
  assert.match(seksjon, /<p className="ko-under in-merknad">\{TILGANG_STANDARD_MERKNAD\}<\/p>/);
  assert.ok(seksjon.indexOf('aria-label="Tilgang"') < seksjon.indexOf("TILGANG_STANDARD_MERKNAD}"), "linjen står under valget");
  assert.match(les("ui/src/stiler/sider.css"), /\.ko-under\.in-merknad \{[^}]*color: var\(--dempet\)/);
});

/* ---------- Statuslinjen fra Claude Code ---------- */

test("modell-id-en blir visningsnavnet fra katalogen", () => {
  for (const m of FASTE_MODELLER["claude-abonnement"] ?? []) assert.equal(claudeModellnavn(m.modell), m.navn, m.modell);
  assert.equal(claudeModellnavn("claude-opus-5-5"), "Claude Opus 5.5");
  assert.equal(claudeModellnavn("claude-opus-5-5[1m]"), "Claude Opus 5.5");
  assert.equal(claudeModellnavn("claude-sonnet-5-5-20260928"), "Claude Sonnet 5.5");
  // Ukjente Claude-id-er og andre navn gjøres lesbare.
  assert.equal(claudeModellnavn("claude-opus-4-1-20250805"), "Claude Opus 4.1");
  assert.equal(claudeModellnavn("claude-haiku-6"), "Claude Haiku 6");
  assert.equal(claudeModellnavn("falsk"), "Falsk");
  assert.equal(claudeModellnavn(undefined), "");
  assert.equal(claudeModellnavn(42), "");
  assert.equal(claudeModellnavn("  "), "");
});

test("statuslinjen nevner Claude Code, modellen og mappen; grensesnittet viser bare mappenavnet", () => {
  const linje = claudeStatuslinje("claude-opus-5-5", "/Users/kari/Leiv");
  assert.equal(linje, "Claude Code med Claude Opus 5.5 jobber i /Users/kari/Leiv");
  assert.equal(claudeStatuslinje(undefined, "/Users/kari/Leiv"), "Claude Code jobber i /Users/kari/Leiv");
  assert.deepEqual(kortStatuslinje(linje), { tekst: "Claude Code med Claude Opus 5.5 jobber i Leiv", title: "/Users/kari/Leiv" });
  // Med nøkkelen etter stien, Codex, Windows og mapper med mellomrom.
  assert.deepEqual(kortStatuslinje(claudeStatuslinje("claude-opus-5-5", "/Users/kari/Leiv", " · bruker ANTHROPIC_API_KEY")), {
    tekst: "Claude Code med Claude Opus 5.5 jobber i Leiv · bruker ANTHROPIC_API_KEY",
    title: "/Users/kari/Leiv",
  });
  assert.deepEqual(kortStatuslinje("Codex jobber i /home/kari/Møter med kunder"), { tekst: "Codex jobber i Møter med kunder", title: "/home/kari/Møter med kunder" });
  assert.deepEqual(kortStatuslinje("Codex jobber i C:\\Users\\kari\\Leiv"), { tekst: "Codex jobber i Leiv", title: "C:\\Users\\kari\\Leiv" });
  assert.deepEqual(kortStatuslinje("Codex jobber i /home/kari/Leiv/"), { tekst: "Codex jobber i Leiv", title: "/home/kari/Leiv/" });
  // Andre linjer er uendret.
  for (const t of ["Kobler til koblingene dine …", "Stoppet", "Byttet til NB Borealis 4B", "Codex jobber i /", "Leiv jobber i bakgrunnen"]) assert.deepEqual(kortStatuslinje(t), { tekst: t });
  // Logg.tsx bruker den på statuslinjene i turen, med stien i title.
  const logg = les("ui/src/komponenter/samtale/Logg.tsx");
  assert.match(logg, /const s = kortStatuslinje\(d\.tekst\);\s*return <Systemlinje key=\{i\} tekst=\{s\.tekst\} title=\{s\.title\} \/>;/);
  // Serveren sender ikke id-en lenger.
  assert.doesNotMatch(les("src/leverandorer/ekstern.ts"), /Claude Code \(\$\{h\.model/);
});

test.after(() => fs.rmSync(hjem, { recursive: true, force: true }));
