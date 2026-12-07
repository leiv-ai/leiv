/**
 * Hjelperne bak Koblinger-siden (ui/src/koblinger-api.ts) som styrer tekster og knapper:
 * «Ikke logget inn» for koblinger med egen innlogging, godkjenningsvalg og forklaringer per type, verktøynavn i
 * klarspråk (kontrollert mot de ekte verktøyene i backend) og fargene på merkene. Isolert i en egen LEIV_HJEM.
 * Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-koblinger-side-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-koblinger-side-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));

const ui = await import("../ui/src/koblinger-api.ts");
const { finnKatalog, katalogForVisning } = await import("../src/koblinger/katalog.ts");
const nettleser = await import("../src/koblinger/nettleser.ts");
const { opprettKobling, verktoyForKobling, lukkKoblinger } = await import("../src/koblinger/index.ts");

after(async () => {
  await lukkKoblinger();
  fs.rmSync(hjem, { recursive: true, force: true });
});

type K = Parameters<typeof ui.statusFor>[0];
const nå = () => new Date().toISOString();
const ms365: K = {
  id: "ms",
  navn: "Microsoft 365 (jobb)",
  type: "mcp",
  aktiv: true,
  godkjenning: "endringer",
  opprettet: "",
  katalog: { id: "microsoft-365", navn: "Microsoft 365 og Outlook", kategori: "epost-kalender", merke: "community", innlogging: true },
  lagredeHemmeligheter: [],
  status: { tilkoblet: false },
};

test("en kobling med innlogging som ingen har logget inn på, står som «Ikke logget inn»", () => {
  const s = ui.statusFor(ms365);
  assert.equal(s.tekst, "Ikke logget inn");
  assert.equal(s.loggInn, true);
  assert.match(s.tittel, /Logg inn/);

  // Etter innlogging (husket i grensesnittet): vanlig «Ikke testet».
  const etter = ui.statusFor(ms365, { innlogget: true });
  assert.equal(etter.tekst, "Ikke testet");
  assert.equal(etter.loggInn, undefined);

  // Har den virket, er den logget inn uansett hva grensesnittet husker.
  assert.equal(ui.statusFor({ ...ms365, status: { tilkoblet: true } }).tekst, "Tilkoblet");
  assert.equal(ui.statusFor({ ...ms365, status: { tilkoblet: false, sisteTest: { ok: true, melding: "OK", tid: nå() } } }).tekst, "Virker");

  // Feilet testen før innloggingen, er det fortsatt innloggingen som mangler.
  const feilet = ui.statusFor({ ...ms365, status: { tilkoblet: false, sisteTest: { ok: false, melding: "Ikke logget inn", tid: nå() } } });
  assert.equal(feilet.klasse, "rod");
  assert.equal(feilet.loggInn, true);

  // Slått av: bare «Av».
  assert.equal(ui.statusFor({ ...ms365, aktiv: false }).tekst, "Av");
  // Uten egen innlogging: aldri «Ikke logget inn».
  assert.equal(ui.statusFor({ ...ms365, katalog: null }).tekst, "Ikke testet");
});

test("godkjenningsvalgene og forklaringene passer til typen", () => {
  const navn = (r: { navn: string }[]) => r.map((x) => x.navn);
  const forklaring = (r: { id: string; forklaring: string }[], id: string) => r.find((x) => x.id === id)?.forklaring;

  // Kalender via iCal kan bare lese: to valg, og «Spør alltid» betyr fortsatt noe (spør før lesing).
  const kalender = ui.reglerFor({ type: "kalender" });
  assert.deepEqual(navn(kalender), ["Les fritt", "Spør alltid"]);
  assert.ok(kalender.every((r) => r.forklaring.startsWith("Kan bare lese.")));
  assert.ok(!kalender.some((r) => /sender|endrer|nettsted/i.test(r.forklaring)));
  assert.equal(ui.vistRegel({ type: "kalender", godkjenning: "aldri" }), "endringer");
  assert.equal(ui.vistRegel({ type: "kalender", godkjenning: "alltid" }), "alltid");
  assert.equal(ui.vistRegel({ type: "epost", godkjenning: "aldri" }), "aldri");

  const epost = ui.reglerFor({ type: "epost" });
  assert.deepEqual(navn(epost), ["Spør ved endringer", "Spør alltid", "Spør aldri"]);
  assert.equal(forklaring(epost, "aldri"), "Spør aldri – unntatt før sending.");
  assert.doesNotMatch(epost.map((r) => r.forklaring).join(" "), /nettsted/);

  const nett = ui.reglerFor({ type: "nettleser" });
  assert.equal(forklaring(nett, "aldri"), "Spør aldri – unntatt før nye nettsteder.");
  assert.doesNotMatch(forklaring(nett, "aldri")!, /sending/);

  assert.equal(forklaring(ui.reglerFor({ type: "mcp" }), "aldri"), "Spør aldri.");
  assert.equal(forklaring(ui.reglerFor({ type: "mcp" }, true), "aldri"), "Spør aldri – unntatt før sending.");
  // Alle valg har en forklaring som slutter med punktum.
  for (const type of ["epost", "kalender", "nettleser", "mcp"] as const) {
    for (const r of ui.reglerFor({ type })) assert.match(r.forklaring, /\.$/, `${type}/${r.id}`);
  }
});

test("verktøyene i de innebygde koblingene har navn i klarspråk", async () => {
  const epost = opprettKobling({
    katalogId: "annen-epost",
    verdier: { epost: "kari@eksempel.test", imapVert: "127.0.0.1", smtpVert: "127.0.0.1", passord: "hemmelig" },
  });
  const kalender = opprettKobling({ katalogId: "kalender-ical", verdier: { lenke: "https://eksempel.test/a.ics", navn: "Jobb" } });
  for (const k of [epost, kalender]) {
    const liste = await verktoyForKobling(k.id);
    assert.ok(liste.length > 0, `${k.type} har ingen verktøy`);
    for (const v of liste) {
      const t = ui.verktoyTittel(v.originaltNavn, k);
      assert.notEqual(t, v.originaltNavn);
      assert.doesNotMatch(t, /_/, `${v.originaltNavn} har ikke fått et klarspråksnavn`);
    }
  }
  assert.equal(ui.verktoyTittel("epost_sok", { type: "epost" }), "Søke i e-post");
  assert.equal(ui.verktoyTittel("epost_les", { type: "epost" }), "Lese en e-post");
  assert.equal(ui.verktoyTittel("epost_utkast", { type: "epost" }), "Lage utkast");
  assert.equal(ui.verktoyTittel("epost_send", { type: "epost" }), "Sende e-post");
});

test("verktøy som sender noe ut, og nettleserens vanligste verktøy har navn i klarspråk", () => {
  const ms = { type: "mcp" as const, katalogId: "microsoft-365" };
  for (const n of finnKatalog("microsoft-365")!.kreverAlltidMenneske ?? []) {
    const t = ui.verktoyTittel(n, ms);
    assert.doesNotMatch(t, /\b(mail|calendar|event|message|draft|reply|forward|rule|mailbox)\b/i, `«${n}» ble «${t}»`);
  }
  assert.equal(ui.verktoyTittel("create-specific-calendar-event", ms), "Lage en avtale i en bestemt kalender");

  const nett = { type: "nettleser" as const };
  for (const n of [...nettleser.NAVIGERINGSVERKTOY, ...nettleser.OPPLASTINGSVERKTOY, "browser_snapshot", "browser_click", "browser_type", "read_page", "navigate"]) {
    const t = ui.verktoyTittel(n, nett);
    assert.doesNotMatch(t, /_|browser/i, `«${n}» ble «${t}»`);
  }
});

test("ukjente verktøy gjøres lesbare, og vanlige navn fra andre servere får ikke nettleserens tekst", () => {
  const annen = { type: "mcp" as const, katalogId: "egen-mcp" };
  assert.equal(ui.verktoyTittel("list_issues", annen), "List issues");
  assert.equal(ui.verktoyTittel("search-companies", annen), "Search companies");
  assert.equal(ui.verktoyTittel("getPageText", annen), "Get page text");
  // «find» og «fetch» betyr noe annet i en ukjent server enn i nettleseren og «Hent nettsider».
  assert.equal(ui.verktoyTittel("find", annen), "Find");
  assert.equal(ui.verktoyTittel("fetch", annen), "Fetch");
  assert.equal(ui.verktoyTittel("fetch", { type: "mcp", katalogId: "hent-nettsider" }), "Hente en nettside");
  assert.equal(ui.verktoyTittel("read_file", { type: "mcp", katalogId: "filsystem" }), "Lese en fil");
});

test("merkene: bare «Anbefalt» er marineblått, de andre er grå", () => {
  for (const o of katalogForVisning()) {
    const m = ui.merkeFor(o);
    if (m) assert.equal(m.klasse, "", `${o.id}: ${m.tekst}`);
  }
});
