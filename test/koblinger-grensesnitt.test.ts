/**
 * Hjelperne i grensesnittet for koblinger (ui/src/koblinger-api.ts), kontrollert mot backend:
 * at tekstene og speilene av katalogen stemmer, at miljøvariabler og HTTP-hoder serialiseres slik katalogen
 * tolker dem, og at «Lagret»-merket på hemmelige felt stemmer med det som faktisk ligger i nokler.json.
 * Isolert i en egen LEIV_HJEM. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-koblinger-ui-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-koblinger-ui-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));

const ui = await import("../ui/src/koblinger-api.ts");
const { KATALOG, KATEGORIER, finnKatalog, katalogForVisning } = await import("../src/koblinger/katalog.ts");
const nettleser = await import("../src/koblinger/nettleser.ts");
const { opprettKobling, koblingerForVisning, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(hjem, { recursive: true, force: true });
});

test("kategoriene i grensesnittet dekker hele katalogen", () => {
  const vist = new Set(ui.KATEGORIREKKEFOLGE.map((k) => k.id));
  for (const k of KATEGORIER) assert.ok(vist.has(k.id), `kategorien ${k.id} mangler i grensesnittet`);
  for (const o of KATALOG) assert.ok(vist.has(o.kategori), `${o.id} havner ikke i noen gruppe`);
  assert.deepEqual(
    ui.KATEGORIREKKEFOLGE.map((k) => k.navn),
    ["E-post og kalender", "Nettleser", "Norske data", "Andre verktøy"],
  );
});

test("nettleservalgene peker på oppføringer som finnes, og utvidelseslenkene stemmer med backend", () => {
  for (const id of Object.values(ui.NETTLESERKATALOG)) {
    const o = finnKatalog(id);
    assert.ok(o, `fant ikke ${id}`);
    assert.equal(o.type, "nettleser");
  }
  assert.equal(ui.PLAYWRIGHT_UTVIDELSE.lenke, nettleser.PLAYWRIGHT_UTVIDELSE.lenke);
  assert.equal(ui.PLAYWRIGHT_UTVIDELSE.navn, nettleser.PLAYWRIGHT_UTVIDELSE.navn);
  assert.equal(ui.CLAUDE_UTVIDELSE.lenke, nettleser.CLAUDE_UTVIDELSE.lenke);
  assert.equal(ui.nettleservalgForKatalog("claude-in-chrome"), "claude");
  assert.equal(ui.nettleservalgForKatalog("nettleser-min-chrome"), "min-chrome");
  assert.equal(ui.nettleservalgForKatalog("nettleser-egen"), "egen");
  assert.equal(ui.nettleservalgFor({ nettleser: { modus: "egen-profil", nettleser: "chrome", claudeInChrome: true } }), "claude");
  assert.equal(ui.nettleservalgFor({ nettleser: { modus: "min-chrome", nettleser: "msedge" } }), "min-chrome");
  assert.equal(ui.nettleservalgFor({ nettleser: { modus: "egen-profil", nettleser: "chrome" } }), "egen");
});

test("merker og oppsettstekster", () => {
  for (const o of katalogForVisning()) {
    const m = ui.merkeFor(o);
    if (o.merke === "egen") assert.equal(m, null);
    else assert.ok(m?.tekst, `${o.id} mangler merke`);
    if (o.merke === "community") assert.match(m!.tekst, /^Fellesskap – vedlikeholdes av \S/);
  }
  const ms = finnKatalog("microsoft-365")!;
  assert.equal(ui.merkeFor(ms)?.tekst, "Fellesskap – vedlikeholdes av Softeria (eirikb)");
  assert.equal(ui.oppsettstekst({ oppsett: "passord", type: "epost" }), "App-passord");
  assert.equal(ui.oppsettstekst({ oppsett: "innlogging", type: "mcp" }), "Logg inn");
  assert.equal(ui.oppsettstekst({ oppsett: "nokkel", type: "mcp" }), "API-nøkkel");
  assert.equal(ui.oppsettstekst({ oppsett: "nokkel", type: "kalender" }), "Hemmelig lenke");
  assert.equal(ui.oppsettstekst({ oppsett: "egen-app", type: "mcp" }), "Krever egen app");
  assert.equal(ui.oppsettstekst({ oppsett: "ingen", type: "mcp" }), null);
});

test("domener normaliseres som i backend", () => {
  const prover = [
    "lovdata.no",
    "https://www.regjeringen.no/no/dokumenter",
    "WWW.NAV.NO",
    "*.ssb.no",
    "http://localhost:8080/x",
    "lovdata",
    "ikke et nettsted",
    "ftp://eksempel.no",
    "",
  ];
  for (const p of prover) assert.equal(ui.normaliserDomene(p), nettleser.normaliserDomene(p), `ulikt for «${p}»`);
});

test("miljøvariabler og HTTP-hoder serialiseres slik «Egen MCP-server» tolker dem", () => {
  const egen = finnKatalog("egen-mcp")!;
  const miljo = ui.miljoTilTekst([
    { navn: "API_NOKKEL", verdi: "abc=123" },
    { navn: "  ", verdi: "hoppes over" },
    { navn: "ANNEN", verdi: " xyz " },
  ]);
  const stdio = egen.lagOppsett({ transport: "stdio", kommando: "npx", argumenter: "-y pakke@1.2.3", miljovariabler: miljo });
  assert.deepEqual(stdio.mcp?.miljoNavn, ["API_NOKKEL", "ANNEN"]);
  assert.equal(stdio.hemmeligheter["env:API_NOKKEL"], "abc=123");
  assert.equal(stdio.hemmeligheter["env:ANNEN"], "xyz");

  const hoder = ui.hoderTilTekst([
    { navn: "Authorization", verdi: "Bearer abc 123" },
    { navn: "X-Api-Key", verdi: "k:1" },
    { navn: "Tom", verdi: "" },
  ]);
  const http = egen.lagOppsett({ transport: "http", url: "https://eksempel.no/mcp", hode: hoder });
  assert.deepEqual(http.mcp?.hodeNavn, ["Authorization", "X-Api-Key"]);
  assert.equal(http.hemmeligheter["hode:Authorization"], "Bearer abc 123");
  assert.equal(http.hemmeligheter["hode:X-Api-Key"], "k:1");
});

test("lenker i instruksene", () => {
  const lenker = (t: string) => ui.delOppLenker(t).filter((b) => b.lenke).map((b) => b.lenke);
  assert.deepEqual(lenker("Gå til myaccount.google.com/apppasswords."), ["https://myaccount.google.com/apppasswords"]);
  assert.deepEqual(lenker("Åpne Google Kalender på en datamaskin (calendar.google.com)."), ["https://calendar.google.com"]);
  assert.deepEqual(lenker("Gå til github.com/settings/personal-access-tokens og trykk"), ["https://github.com/settings/personal-access-tokens"]);
  assert.deepEqual(lenker("Personlig konto (Outlook.com, Hotmail eller Live)"), []);
  assert.deepEqual(lenker("Skriv: curl -LsSf https://astral.sh/uv/install.sh | sh."), []);
  assert.deepEqual(lenker("for eksempel -y @leverandor/mcp-server@1.2.3"), []);
  // Teksten er uendret når bitene settes sammen igjen.
  for (const o of KATALOG) {
    for (const s of [...o.steg, ...(o.veiledninger ?? []).flatMap((v) => v.steg)]) {
      assert.equal(
        ui.delOppLenker(s).map((b) => b.tekst).join(""),
        s,
      );
    }
  }
});

test("statusteksten for en kobling", () => {
  const grunn = { id: "x", navn: "X", type: "mcp" as const, aktiv: true, godkjenning: "endringer" as const, opprettet: "", katalog: null, lagredeHemmeligheter: [] };
  assert.equal(ui.statusFor({ ...grunn, aktiv: false, status: { tilkoblet: true } }).tekst, "Av");
  assert.equal(ui.statusFor({ ...grunn, status: { tilkoblet: true } }).klasse, "ok");
  assert.equal(ui.statusFor({ ...grunn, status: { tilkoblet: false, feil: "Brudd" } }).feil, "Brudd");
  assert.equal(ui.statusFor({ ...grunn, status: { tilkoblet: null } }).tekst, "Ikke testet");
  const feilet = ui.statusFor({ ...grunn, status: { tilkoblet: null, sisteTest: { ok: false, melding: "Feil passord", tid: new Date().toISOString() } } });
  assert.equal(feilet.klasse, "rod");
  assert.equal(feilet.feil, "Feil passord");
  assert.equal(ui.statusFor({ ...grunn, status: { tilkoblet: false, sisteTest: { ok: true, melding: "OK", tid: new Date().toISOString() } } }).tekst, "Virker");
});

test("tillatelsen som vises per verktøy følger regelen", () => {
  const v = { navn: "a", originaltNavn: "a", beskrivelse: "", skrivebeskyttet: true, kreverAlltidMenneske: false };
  assert.equal(ui.tillatelseFor(v, "endringer").tekst, "Leser fritt");
  assert.equal(ui.tillatelseFor({ ...v, skrivebeskyttet: false }, "endringer").tekst, "Spør først");
  assert.equal(ui.tillatelseFor(v, "alltid").tekst, "Spør først");
  assert.equal(ui.tillatelseFor({ ...v, skrivebeskyttet: false }, "aldri").tekst, "Uten å spørre");
  assert.equal(ui.tillatelseFor({ ...v, kreverAlltidMenneske: true }, "aldri").tekst, "Du godkjenner alltid");
});

test("«Lagret» på hemmelige felt stemmer med det som er lagret, og startverdiene har aldri hemmeligheter", () => {
  const sjekk = (katalogId: string, verdier: Record<string, string>, forventLagret: string[]) => {
    const k = opprettKobling({ katalogId, verdier });
    const visning = koblingerForVisning().find((x) => x.id === k.id)!;
    const o = katalogForVisning().find((x) => x.id === katalogId)!;
    const lagret = o.felt.filter((f) => ui.erLagret(visning as never, f)).map((f) => f.navn);
    assert.deepEqual(lagret.sort(), [...forventLagret].sort(), katalogId);
    const start = ui.startverdier(o, visning as never);
    for (const f of o.felt) if (f.hemmelig) assert.equal(start[f.navn], "", `${katalogId}: ${f.navn} skal starte tomt`);
    for (const f of o.felt) if (!f.hemmelig && verdier[f.navn]) assert.equal(start[f.navn], verdier[f.navn].trim(), `${katalogId}: ${f.navn}`);
    // Hemmelighetene havner ikke i det grensesnittet får.
    const json = JSON.stringify(visning);
    for (const f of o.felt) if (f.hemmelig && verdier[f.navn]) assert.ok(!json.includes(verdier[f.navn]!), `${katalogId}: ${f.navn} lekker`);
  };
  sjekk("gmail", { epost: "ola@gmail.com", passord: "abcd efgh ijkl mnop" }, ["passord"]);
  sjekk("kalender-ical", { lenke: "https://eksempel.no/a.ics", navn: "Jobb", lenke2: "https://eksempel.no/b.ics" }, ["lenke", "lenke2"]);
  sjekk("kalender-ical", { lenke: "https://eksempel.no/c.ics" }, ["lenke"]);
  sjekk("egen-mcp", { transport: "stdio", kommando: "npx", argumenter: "-y pakke@1.0.0", miljovariabler: "NOKKEL=hemmelig123" }, ["miljovariabler"]);
  sjekk("egen-mcp", { transport: "stdio", kommando: "npx", argumenter: "-y pakke@1.0.0" }, []);
  sjekk("github", { token: "github_pat_abc123", tilgang: "les" }, ["token"]);
});
