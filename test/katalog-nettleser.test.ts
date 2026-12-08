import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isoler testene fra brukerens ekte ~/.leiv. Ingen av testene bruker nettverket.
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-test-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const {
  KATALOG,
  KATEGORIER,
  OPPSETTSTEKST,
  finnKatalog,
  katalogForVisning,
  innloggingskommando,
  OppsettFeil,
  delArgumenter,
  validerFelt,
  nokkelINettadresse,
} = await import("../src/koblinger/katalog.ts");
const {
  nettleserOppsett,
  nettleserstier,
  NettleserFeil,
  PLAYWRIGHT_MCP_PAKKE,
  SPERREDE_NETTLESERVERKTOY,
  NAVIGERINGSVERKTOY,
  domeneFraInput,
  domeneFraUrl,
  erNavigering,
  erSperretNettleserverktoy,
  erSkrivebeskyttetNettleserverktoy,
  normaliserDomene,
  domeneErGodkjent,
  claudeCodeSperredeVerktoy,
  OPPLASTINGSVERKTOY,
  erOpplasting,
  kreverAlltidMenneskeNettleser,
  filstierIKall,
  hemmeligFilGrunn,
  sperregrunnNettleser,
  beskrivNettleserkall,
} = await import("../src/koblinger/nettleser.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type Katalogoppforing = import("../src/koblinger/katalog.ts").Katalogoppforing;
type KatalogOppsett = import("../src/koblinger/katalog.ts").KatalogOppsett;

/* ---------- Hjelpere ---------- */

const testfil = path.join(hjem, "gcp-oauth.keys.json");
fs.writeFileSync(testfil, "{}");
const testmappe1 = fs.mkdtempSync(path.join(hjem, "mappe-"));
const testmappe2 = fs.mkdtempSync(path.join(hjem, "mappe-"));

/** Gyldige eksempelverdier per feltnavn (resten lages ut fra felttypen). */
const EKSEMPEL: Record<string, string> = {
  epost: "kari.nordmann@eksempel.no",
  passord: "abcd efgh ijkl mnop",
  token: "github_pat_HEMMELIGTOKEN123",
  klientId: "1234567890-abc.apps.googleusercontent.com",
  klienthemmelighet: "GOCSPX-hemmeligverdi",
  legitimasjonsfil: testfil,
  mapper: `${testmappe1}; ${testmappe2}`,
  imapVert: "imap.eksempel.no",
  smtpVert: "smtp.eksempel.no",
  lenke: "https://calendar.google.com/calendar/ical/kari%40eksempel.no/private-hemmelig1/basic.ics",
  lenke2: "webcal://p01-caldav.icloud.com/published/2/hemmelig2",
  kommando: "npx",
  argumenter: "-y @eksempel/mcp-server@1.2.3",
  miljovariabler: "API_NOKKEL=hemmelig-miljo-verdi",
  hode: "Authorization: Bearer hemmelig-hode-verdi",
  url: "https://eksempel.no/mcp",
  godkjenteDomener: "lovdata.no, https://www.regjeringen.no/",
};

function eksempelverdier(o: Katalogoppforing, overstyr: Record<string, string> = {}): Record<string, string> {
  const v: Record<string, string> = {};
  for (const f of o.felt) {
    if (EKSEMPEL[f.navn] !== undefined) v[f.navn] = EKSEMPEL[f.navn];
    else if (f.type === "valg") v[f.navn] = f.standard ?? f.valg![0].verdi;
    else if (f.type === "epost") v[f.navn] = "kari@eksempel.no";
    else if (f.type === "url") v[f.navn] = "https://eksempel.no/kalender.ics";
    else if (f.type === "passord") v[f.navn] = "hemmelig-eksempel";
    else v[f.navn] = f.standard ?? "Test";
  }
  return { ...v, ...overstyr };
}

function lag(id: string, overstyr: Record<string, string> = {}): KatalogOppsett {
  const o = finnKatalog(id);
  assert.ok(o, `mangler ${id}`);
  return o.lagOppsett(eksempelverdier(o, overstyr));
}

/** Alt i oppsettet unntatt hemmelighetene, som tekst. */
function utenHemmeligheter(r: KatalogOppsett): string {
  const { hemmeligheter: _h, ...resten } = r;
  return JSON.stringify(resten);
}

function forventFeil(fn: () => unknown, felt?: string, monster?: RegExp): void {
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof OppsettFeil, `forventet OppsettFeil, fikk ${String(e)}`);
    if (felt) assert.equal(e.felt, felt);
    if (monster) assert.match(e.message, monster);
    return true;
  });
}

function nettleserkobling(nettleser: Kobling["nettleser"], navn = "Nettleser"): Kobling {
  return { id: "nettleser-ab12", navn, type: "nettleser", aktiv: true, godkjenning: "endringer", nettleser, opprettet: new Date().toISOString() };
}

/* ---------- Katalogen: struktur ---------- */

test("katalogen har alle oppføringene oppgaven krever, med unike id-er", () => {
  const ider = KATALOG.map((o) => o.id);
  assert.equal(new Set(ider).size, ider.length, "id-ene må være unike");
  for (const id of [
    "microsoft-365",
    "gmail",
    "icloud-mail",
    "annen-epost",
    "kalender-ical",
    "google-workspace",
    "google-kalender",
    "nettleser-egen",
    "nettleser-min-chrome",
    "claude-in-chrome",
    "filsystem",
    "hent-nettsider",
    "brreg",
    "kartverket",
    "ssb",
    "github",
    "notion",
    "egen-mcp",
  ]) {
    assert.ok(finnKatalog(id), `mangler ${id}`);
  }
  assert.equal(finnKatalog("finnes-ikke"), undefined);
  assert.ok(finnKatalog("nettleser-egen")!.anbefalt);
});

test("hver oppføring har gyldige felt og tekster", () => {
  const kategorier = new Set(KATEGORIER.map((k) => k.id));
  const oppsettstyper = new Set(Object.keys(OPPSETTSTEKST));
  const typer = new Set(["epost", "kalender", "nettleser", "mcp"]);
  const felttyper = new Set(["tekst", "passord", "url", "epost", "valg"]);
  for (const o of KATALOG) {
    const hvor = `(${o.id})`;
    assert.match(o.id, /^[a-z0-9-]+$/, `id ${hvor}`);
    for (const n of ["navn", "beskrivelse", "vedlikeholder", "lisens", "lenke", "personvern"] as const) {
      assert.ok(typeof o[n] === "string" && o[n].trim().length > 0, `${n} mangler ${hvor}`);
    }
    assert.ok(kategorier.has(o.kategori), `kategori ${hvor}`);
    assert.ok(typer.has(o.type), `type ${hvor}`);
    assert.ok(oppsettstyper.has(o.oppsett), `oppsett ${hvor}`);
    assert.equal(typeof o.offisiell, "boolean");
    assert.ok(["innebygd", "offisiell", "community", "egen"].includes(o.merke), `merke ${hvor}`);
    if (o.merke === "community") assert.equal(o.offisiell, false, `community kan ikke være offisiell ${hvor}`);
    assert.match(o.lenke, /^https:\/\//, `lenke ${hvor}`);
    // Klarspråk: beskrivelsen er 1–2 setninger, personvern er én setning.
    const setninger = (t: string) => (t.match(/[.!?](\s|$)/g) ?? []).length;
    assert.ok(setninger(o.beskrivelse) >= 1 && setninger(o.beskrivelse) <= 2, `beskrivelse er 1–2 setninger ${hvor}`);
    assert.equal(setninger(o.personvern), 1, `personvern er én setning ${hvor}`);
    assert.ok(o.steg.length >= 1 && o.steg.every((s) => s.trim().length > 10), `steg ${hvor}`);
    assert.ok(Array.isArray(o.krever));
    if (o.stottet === false) assert.ok(o.ikkeStottetFordi, `ikkeStottetFordi ${hvor}`);

    const navn = new Set<string>();
    for (const f of o.felt) {
      assert.ok(!navn.has(f.navn), `feltnavn ${f.navn} er dobbelt ${hvor}`);
      navn.add(f.navn);
      assert.match(f.navn, /^[a-zA-Z][a-zA-Z0-9]*$/, `feltnavn ${hvor}`);
      assert.ok(f.etikett.trim().length > 0, `etikett ${hvor}`);
      assert.ok(felttyper.has(f.type), `felttype ${hvor}`);
      assert.equal(typeof f.hemmelig, "boolean");
      assert.equal(typeof f.paakrevd, "boolean");
      if (f.type === "valg") {
        assert.ok(f.valg && f.valg.length >= 2, `valg mangler alternativer ${hvor}`);
        if (f.standard !== undefined) assert.ok(f.valg!.some((v) => v.verdi === f.standard), `standard finnes ikke i valg ${hvor}`);
      }
      if (f.type === "passord") assert.ok(f.hemmelig, `passordfelt må være hemmelig ${hvor}`);
      if (f.hemmelig) assert.ok(f.type === "passord" || f.type === "url", `hemmelig felt må skjules ${hvor}`);
      if (f.visNaar) assert.ok(navn.has(f.visNaar.felt), `visNaar må peke på et tidligere felt ${hvor}`);
    }
  }
});

test("pakkene er låst til eksakte versjoner, og utgåtte pakker er ikke med", () => {
  const alt = JSON.stringify(katalogForVisning());
  for (const utgatt of [
    "@ansvar/norwegian-law-mcp",
    "@modelcontextprotocol/server-github",
    "@modelcontextprotocol/server-slack",
    "@modelcontextprotocol/server-gdrive",
    "@gongrzhe/server-gmail-autoauth-mcp",
  ]) {
    assert.ok(!alt.includes(utgatt), `${utgatt} skal ikke være med`);
  }
  for (const o of KATALOG) {
    if (o.pakke) assert.match(o.pakke, /(@\d+\.\d+\.\d+|==\d+\.\d+\.\d+)$/, `pakke ${o.id}`);
    if (o.type !== "mcp" || o.stottet === false) continue;
    const r = o.lagOppsett(eksempelverdier(o));
    for (const a of [...(r.mcp?.argumenter ?? []), ...(o.innlogging?.argumenter ?? [])]) assert.doesNotMatch(a, /@latest/, o.id);
    if (r.mcp?.transport === "stdio" && o.pakke) {
      assert.ok(r.mcp.argumenter!.includes(o.pakke), `${o.id} starter den låste pakken`);
    }
  }
  assert.equal(finnKatalog("microsoft-365")!.pakke, "@softeria/ms-365-mcp-server@0.193.0");
  assert.equal(finnKatalog("filsystem")!.pakke, "@modelcontextprotocol/server-filesystem@2.4.1");
  assert.equal(finnKatalog("hent-nettsider")!.pakke, "mcp-server-fetch==2026.11.27");
  assert.equal(finnKatalog("nettleser-egen")!.pakke, "@playwright/mcp@0.0.86");
});

test("lagOppsett gir riktig type og holder hemmelighetene utenfor oppsettet", () => {
  for (const o of KATALOG) {
    const verdier = eksempelverdier(o);
    const r = o.lagOppsett(verdier);
    assert.equal(r.type, o.type, `type ${o.id}`);
    assert.ok(r[o.type], `${o.id} mangler ${o.type}-oppsett`);
    for (const annen of ["epost", "kalender", "nettleser", "mcp"] as const) {
      if (annen !== o.type) assert.equal(r[annen], undefined, `${o.id} har ${annen}`);
    }
    // Ingen hemmelig verdi skal ligge i oppsettet som lagres i konfig.json.
    const synlig = utenHemmeligheter(r);
    for (const f of o.felt.filter((f) => f.hemmelig)) {
      const verdi = verdier[f.navn];
      if (verdi) assert.ok(!synlig.includes(verdi.replace(/\s+/g, "")) && !synlig.includes(verdi), `${o.id}: ${f.navn} lekker`);
    }
    for (const hemmelig of Object.values(r.hemmeligheter)) {
      assert.ok(hemmelig.length > 0);
      assert.ok(!synlig.includes(hemmelig), `${o.id}: hemmelighet lekker i oppsettet`);
    }
    // Nøkkelsuffiksene stemmer med det mcp-klienten slår opp.
    for (const nokkel of Object.keys(r.hemmeligheter)) {
      assert.match(nokkel, /^(passord|kalender:\d+|env:[A-Za-z_][A-Za-z0-9_]*|hode:[A-Za-z0-9-]+)$/, `${o.id}: nøkkel ${nokkel}`);
      if (nokkel.startsWith("env:")) assert.ok(r.mcp?.miljoNavn?.includes(nokkel.slice(4)), `${o.id}: ${nokkel} mangler i miljoNavn`);
      if (nokkel.startsWith("hode:")) assert.ok(r.mcp?.hodeNavn?.includes(nokkel.slice(5)), `${o.id}: ${nokkel} mangler i hodeNavn`);
    }
    for (const n of r.mcp?.miljoNavn ?? []) assert.ok(r.hemmeligheter[`env:${n}`], `${o.id}: env:${n} mangler`);
    for (const n of r.mcp?.hodeNavn ?? []) assert.ok(r.hemmeligheter[`hode:${n}`], `${o.id}: hode:${n} mangler`);
    if (r.mcp) {
      if (r.mcp.transport === "stdio") {
        assert.ok(r.mcp.kommando && Array.isArray(r.mcp.argumenter), `${o.id}: kommando`);
        if (o.id !== "egen-mcp") assert.deepEqual(o.krever, r.mcp.kommando === "uvx" ? ["uv"] : []);
      } else {
        assert.match(r.mcp.url ?? "", /^https:\/\//, `${o.id}: url`);
      }
    }
    if (r.type === "epost") assert.ok(r.hemmeligheter.passord, `${o.id}: passord`);
    // Oppsettet kan lagres som JSON.
    assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  }
});

test("katalogen for visning er ren JSON uten funksjoner", () => {
  const visning = katalogForVisning();
  // Når `abonnement` er av (standard), er Claude in Chrome ikke med (src/bygginnstillinger.ts).
  assert.equal(visning.length, KATALOG.length - 1);
  assert.ok(!visning.some((o) => o.id === "claude-in-chrome"));
  const json = JSON.parse(JSON.stringify(visning));
  assert.deepEqual(json, visning);
  for (const o of visning) assert.equal((o as Record<string, unknown>).lagOppsett, undefined);
  // Endringer i kopien påvirker ikke katalogen.
  visning[0].felt.length = 0;
  assert.ok(KATALOG[0].felt.length > 0);
});

/* ---------- Validering ---------- */

test("påkrevde felt, e-post, nettadresser og valg kontrolleres med norske meldinger", () => {
  const gmail = finnKatalog("gmail")!;
  forventFeil(() => gmail.lagOppsett({ passord: "abcdefghijklmnop" }), "epost", /Fyll inn «E-postadresse»/);
  forventFeil(() => gmail.lagOppsett({ epost: "ikke-en-adresse", passord: "abcdefghijklmnop" }), "epost", /e-postadresse/);
  forventFeil(() => gmail.lagOppsett({ epost: "kari@gmail.com", passord: "   " }), "passord", /Fyll inn «App-passord»/);
  const ms = finnKatalog("microsoft-365")!;
  forventFeil(() => ms.lagOppsett({ kontotype: "noe-annet" }), "kontotype", /Velg et av alternativene/);
  const kal = finnKatalog("kalender-ical")!;
  forventFeil(() => kal.lagOppsett({ lenke: "ftp://eksempel.no/x.ics" }), "lenke", /https:\/\//);
  forventFeil(() => kal.lagOppsett({ lenke: "ikke en lenke" }), "lenke");
  // Nøkler som ikke er felt, ignoreres.
  const r = validerFelt(gmail.felt, { epost: " kari@gmail.com ", passord: "x", __proto__: "y", ukjent: "z" } as Record<string, string>);
  assert.deepEqual(Object.keys(r).sort(), ["epost", "fraNavn", "passord"]);
  assert.equal(r.epost, "kari@gmail.com");
});

/* ---------- E-post ---------- */

test("Gmail bruker Googles servere og fjerner mellomrom i app-passordet", () => {
  const r = lag("gmail", { epost: "kari@gmail.com", passord: "abcd efgh ijkl mnop", fraNavn: "Kari Nordmann" });
  assert.deepEqual(r.epost, {
    leverandor: "gmail",
    imapVert: "imap.gmail.com",
    imapPort: 993,
    imapSikker: true,
    smtpVert: "smtp.gmail.com",
    smtpPort: 465,
    smtpSikker: true,
    bruker: "kari@gmail.com",
    fraNavn: "Kari Nordmann",
  });
  assert.deepEqual(r.hemmeligheter, { passord: "abcdefghijklmnop" });
  assert.equal(r.navnForslag, "Gmail (kari@gmail.com)");
  forventFeil(() => lag("gmail", { passord: "vanligpassord" }), "passord", /16 bokstaver/);
  assert.match(finnKatalog("gmail")!.steg.join(" "), /myaccount\.google\.com\/apppasswords/);
});

test("iCloud bruker STARTTLS på port 587", () => {
  const r = lag("icloud-mail", { epost: "kari@icloud.com", passord: "abcd-efgh-ijkl-mnop" });
  assert.equal(r.epost!.imapVert, "imap.mail.me.com");
  assert.equal(r.epost!.smtpVert, "smtp.mail.me.com");
  assert.equal(r.epost!.smtpPort, 587);
  assert.equal(r.epost!.smtpSikker, false);
  assert.equal(r.hemmeligheter.passord, "abcd-efgh-ijkl-mnop");
});

test("annen e-post utleder kryptering fra portene og avviser Microsoft", () => {
  const r = lag("annen-epost", { imapPort: "143", smtpPort: "465", bruker: "kari" });
  assert.equal(r.epost!.imapSikker, false);
  assert.equal(r.epost!.smtpSikker, true);
  assert.equal(r.epost!.bruker, "kari");
  assert.equal(r.epost!.fra, "kari.nordmann@eksempel.no");
  const standard = lag("annen-epost", { imapPort: "", smtpPort: "", bruker: "" });
  assert.equal(standard.epost!.imapPort, 993);
  assert.equal(standard.epost!.imapSikker, true);
  assert.equal(standard.epost!.smtpPort, 587);
  assert.equal(standard.epost!.smtpSikker, false);
  assert.equal(standard.epost!.bruker, "kari.nordmann@eksempel.no");
  assert.equal(standard.epost!.fra, undefined);
  forventFeil(() => lag("annen-epost", { imapVert: "outlook.office365.com" }), "imapVert", /Microsoft 365 og Outlook/);
  forventFeil(() => lag("annen-epost", { smtpPort: "70000" }), "smtpPort", /1 og 65535/);
  forventFeil(() => lag("annen-epost", { imapVert: "https://imap.eksempel.no" }), "imapVert", /servernavn/);
});

/* ---------- Kalender ---------- */

test("kalender via iCal-lenke lagrer lenkene som hemmeligheter", () => {
  const r = lag("kalender-ical", { navn: "Jobb", navn2: "", lenke3: "", navn3: "" });
  assert.deepEqual(r.kalender, { kalendere: [{ navn: "Jobb" }, { navn: "Kalender 2" }] });
  assert.deepEqual(Object.keys(r.hemmeligheter), ["kalender:0", "kalender:1"]);
  assert.equal(r.hemmeligheter["kalender:1"], EKSEMPEL.lenke2);
  assert.ok(!utenHemmeligheter(r).includes("private-hemmelig1"));
  forventFeil(() => lag("kalender-ical", { lenke2: "", navn2: "Privat", lenke3: "", navn3: "" }), "lenke2", /Privat/);
  const tre = lag("kalender-ical", { lenke2: "", navn2: "", navn3: "Ferie" });
  assert.deepEqual(tre.kalender!.kalendere, [{ navn: "Test" }, { navn: "Ferie" }]);
  assert.deepEqual(Object.keys(tre.hemmeligheter), ["kalender:0", "kalender:1"]);
  forventFeil(
    () => lag("kalender-ical", { lenke: "https://outlook.office365.com/owa/calendar/abc/def/calendar.html" }),
    "lenke",
    /ICS-lenken/,
  );
  const o = finnKatalog("kalender-ical")!;
  assert.deepEqual(
    o.veiledninger!.map((v) => v.tittel),
    ["Google Kalender", "Outlook", "iCloud"],
  );
  assert.ok(o.veiledninger!.every((v) => v.steg.length >= 3));
});

/* ---------- Verktøy som sender noe ut ---------- */

test("verktøy som sender, svarer på invitasjoner eller deler noe, krever alltid et menneske", () => {
  const ms365 = finnKatalog("microsoft-365")!.kreverAlltidMenneske ?? [];
  for (const navn of [
    "send-mail",
    "send-draft-message",
    "reply-mail-message",
    "reply-all-mail-message",
    "forward-mail-message",
    "create-mail-rule",
    "update-mail-rule",
    "update-mailbox-settings",
    "create-calendar-event",
    "create-specific-calendar-event",
    "update-calendar-event",
    "update-specific-calendar-event",
    "cancel-calendar-event",
    "delete-calendar-event",
    "delete-specific-calendar-event",
    "forward-calendar-event",
    "accept-calendar-event",
    "decline-calendar-event",
    "tentatively-accept-calendar-event",
    "create-my-calendar-permission",
    "update-my-calendar-permission",
  ]) {
    assert.ok(ms365.includes(navn), `Microsoft 365: ${navn}`);
  }
  // Lesing og utkast går fortsatt uten et menneske (med regelen «Spør før endringer»).
  for (const navn of ["list-mail-messages", "get-calendar-view", "create-draft-email", "list-my-calendar-permissions"]) {
    assert.ok(!ms365.includes(navn), `Microsoft 365: ${navn}`);
  }

  const kalender = finnKatalog("google-kalender")!.kreverAlltidMenneske ?? [];
  for (const navn of ["create-event", "create-events", "update-event", "delete-event", "respond-to-event"]) {
    assert.ok(kalender.includes(navn), `Google Kalender: ${navn}`);
  }
  assert.ok(!kalender.includes("list-events"));

  const workspace = finnKatalog("google-workspace")!.kreverAlltidMenneske ?? [];
  for (const navn of ["send_gmail_message", "manage_event", "manage_gmail_filter", "manage_drive_access", "set_drive_file_permissions"]) {
    assert.ok(workspace.includes(navn), `Google Workspace: ${navn}`);
  }
  assert.ok(!workspace.includes("draft_gmail_message"));
  assert.ok(!workspace.includes("get_events"));

  // Alle lister er rene tekstlister uten duplikater, og følger med til grensesnittet.
  for (const o of katalogForVisning()) {
    const liste = o.kreverAlltidMenneske ?? [];
    assert.equal(new Set(liste).size, liste.length, `duplikater i ${o.id}`);
  }
});

/* ---------- Personvern og klarspråk ---------- */

test("personverntekstene sier at det agenten leser, går videre til modellen", () => {
  for (const o of KATALOG) {
    if (o.id === "claude-in-chrome") {
      assert.match(o.personvern, /sendes til Anthropic/);
      continue;
    }
    assert.match(o.personvern, /modellen du har valgt/, o.id);
  }
  // Hemmelighetene lagres bare på maskinen, og det står ved passordfeltene.
  for (const id of ["gmail", "icloud-mail", "fastmail", "annen-epost"]) {
    const passord = finnKatalog(id)!.felt.find((f) => f.navn === "passord")!;
    assert.match(passord.hjelp ?? "", /bare på maskinen din/, id);
  }
  assert.match(finnKatalog("kalender-ical")!.personvern, /lenken lagres bare på maskinen din/);
});

test("veiledningene bruker klarspråk og dekker Edge", () => {
  const alt = JSON.stringify(katalogForVisning());
  assert.ok(!alt.includes("slått av av"), "«slått av av»");
  assert.ok(!alt.includes("/login"), "«/login»");
  assert.ok(!alt.includes("ZDR"), "«ZDR»");
  assert.match(finnKatalog("gmail")!.merknad!, /Administratoren kan ha slått av app-passord for jobb- og skolekontoer\./);
  const minChrome = finnKatalog("nettleser-min-chrome")!;
  assert.ok(minChrome.felt.some((f) => f.navn === "nettleser" && f.valg!.some((v) => v.verdi === "msedge")));
  assert.match(minChrome.beskrivelse, /Edge/);
  assert.ok(minChrome.steg.some((s) => /Microsoft Edge/.test(s) && /Tillat utvidelser fra andre butikker/.test(s)));
  assert.ok(finnKatalog("claude-in-chrome")!.steg.some((s) => /Claude-kontoen din/.test(s)));
});

/* ---------- Microsoft 365 ---------- */

test("Microsoft 365: personlig konto bruker consumers, jobbkonto --org-mode", () => {
  const personlig = lag("microsoft-365", { kontotype: "personlig", tilgang: "skriv" });
  assert.deepEqual(personlig.mcp, {
    transport: "stdio",
    kommando: "npx",
    argumenter: ["-y", "@softeria/ms-365-mcp-server@0.193.0", "--preset", "outlook"],
    miljo: { MS365_MCP_TENANT_ID: "consumers" },
  });
  const jobb = lag("microsoft-365", { kontotype: "jobb", tilgang: "les" });
  assert.deepEqual(jobb.mcp!.argumenter, ["-y", "@softeria/ms-365-mcp-server@0.193.0", "--org-mode", "--preset", "outlook", "--read-only"]);
  assert.equal(jobb.mcp!.miljo, undefined);

  const o = finnKatalog("microsoft-365")!;
  assert.equal(o.merke, "community");
  assert.equal(o.offisiell, false);
  assert.match(o.merknad!, /IT-avdelingen/);
  assert.ok(o.kreverAlltidMenneske!.includes("send-mail"));
  assert.ok(o.innlogging!.argumenter.includes("--login"));

  const inn = innloggingskommando(o, jobb.mcp)!;
  assert.equal(inn.kommando, "npx");
  assert.deepEqual(inn.argumenter, [...jobb.mcp!.argumenter!, "--login"]);
  const innPersonlig = innloggingskommando(o, personlig.mcp)!;
  assert.deepEqual(innPersonlig.miljo, { MS365_MCP_TENANT_ID: "consumers" });
  const kontroll = innloggingskommando(o, personlig.mcp, { kontroll: true })!;
  assert.equal(kontroll.argumenter.at(-1), "--verify-login");
  // Uten oppsett brukes standardkommandoen.
  assert.deepEqual(innloggingskommando(o, undefined)!.argumenter, o.innlogging!.argumenter);
  assert.equal(innloggingskommando(finnKatalog("gmail")!, undefined), undefined);
});

/* ---------- Google ---------- */

test("Google Workspace krever egen OAuth-klient og uv, og holder klienthemmeligheten hemmelig", () => {
  const r = lag("google-workspace", { tjenester: "epost-kalender", tilgang: "les" });
  assert.equal(r.mcp!.kommando, "uvx");
  assert.deepEqual(r.mcp!.argumenter, [
    "workspace-mcp==2.7.1",
    "--single-user",
    "--tools",
    "gmail",
    "calendar",
    "--tool-tier",
    "core",
    "--read-only",
  ]);
  assert.deepEqual(r.mcp!.miljo, { GOOGLE_OAUTH_CLIENT_ID: EKSEMPEL.klientId, USER_GOOGLE_EMAIL: EKSEMPEL.epost });
  assert.deepEqual(r.mcp!.miljoNavn, ["GOOGLE_OAUTH_CLIENT_SECRET"]);
  assert.equal(r.hemmeligheter["env:GOOGLE_OAUTH_CLIENT_SECRET"], EKSEMPEL.klienthemmelighet);
  forventFeil(() => lag("google-workspace", { klientId: "feil-id" }), "klientId", /apps\.googleusercontent\.com/);
  const o = finnKatalog("google-workspace")!;
  assert.equal(o.oppsett, "egen-app");
  assert.deepEqual(o.krever, ["uv"]);
  assert.match(o.steg.join(" "), /trenger ikke Googles innstilling/);
});

test("Google Kalender (avansert) krever en nøkkelfil som finnes", () => {
  const r = lag("google-kalender");
  assert.deepEqual(r.mcp, {
    transport: "stdio",
    kommando: "npx",
    argumenter: ["-y", "@cocal/google-calendar-mcp@2.8.1"],
    miljo: { GOOGLE_OAUTH_CREDENTIALS: testfil },
  });
  forventFeil(() => lag("google-kalender", { legitimasjonsfil: path.join(hjem, "finnes-ikke.json") }), "legitimasjonsfil", /Finner ikke/);
  forventFeil(() => lag("google-kalender", { legitimasjonsfil: "relativ/sti.json" }), "legitimasjonsfil", /hele stien/);
  const inn = innloggingskommando(finnKatalog("google-kalender")!, r.mcp)!;
  assert.deepEqual(inn.argumenter, ["-y", "@cocal/google-calendar-mcp@2.8.1", "auth"]);
  assert.deepEqual(inn.miljo, { GOOGLE_OAUTH_CREDENTIALS: testfil });
});

test("Googles egne MCP-servere er merket som ikke støttet, og AI-agent-innstillingen kan endres på eksisterende klient", () => {
  const o = finnKatalog("google-offisiell")!;
  assert.equal(o.stottet, false);
  assert.match(o.ikkeStottetFordi!, /innlogging i nettleser/);
  assert.match(o.steg.join(" "), /klient du har fra før/);
  assert.equal(lag("google-offisiell", { tjeneste: "kalender" }).mcp!.url, "https://calendarmcp.googleapis.com/mcp/v1");
});

/* ---------- Verktøy ---------- */

test("filsystem: argument-mapper med --confine-roots, bare lesing som standard", () => {
  const r = lag("filsystem");
  assert.deepEqual(r.mcp!.argumenter, [
    "-y",
    "@modelcontextprotocol/server-filesystem@2.4.1",
    "--confine-roots",
    "--read-only",
    "--",
    testmappe1,
    testmappe2,
  ]);
  const skriv = lag("filsystem", { mapper: testmappe1, tilgang: "skriv" });
  assert.deepEqual(skriv.mcp!.argumenter!.slice(2), ["--confine-roots", "--", testmappe1]);
  forventFeil(() => lag("filsystem", { mapper: "Dokumenter" }), "mapper", /hele stien/);
  forventFeil(() => lag("filsystem", { mapper: path.join(hjem, "finnes-ikke") }), "mapper", /Finner ikke mappen/);
  forventFeil(() => lag("filsystem", { mapper: " ; " }), "mapper");
});

test("hent nettsider bruker katalogens Python-pakke og krever uv", () => {
  const r = lag("hent-nettsider", { godkjenteDomener: "" });
  assert.deepEqual(r.mcp, { transport: "stdio", kommando: "uvx", argumenter: ["mcp-server-fetch==2026.11.27"] });
  // Nettsteder som kan hentes uten å spørre (og i planlagte oppgaver), normalisert som for nettleseren.
  assert.deepEqual(lag("hent-nettsider", { godkjenteDomener: "https://www.Lovdata.no/, regjeringen.no" }).mcp!.godkjenteDomener, ["lovdata.no", "regjeringen.no"]);
  forventFeil(() => lag("hent-nettsider", { godkjenteDomener: "ikke et nettsted" }), "godkjenteDomener");
  const o = finnKatalog("hent-nettsider")!;
  assert.deepEqual(o.krever, ["uv"]);
  assert.match(o.merknad!, /uv/);
  assert.match(o.steg[0], /astral\.sh\/uv/);
});

test("GitHub bruker GitHubs egen server med token i hodet", () => {
  const les = lag("github", { token: "Bearer github_pat_ABC123" });
  assert.deepEqual(les.mcp, { transport: "http", url: "https://api.githubcopilot.com/mcp/readonly", hodeNavn: ["Authorization"] });
  assert.deepEqual(les.hemmeligheter, { "hode:Authorization": "Bearer github_pat_ABC123" });
  assert.equal(lag("github", { tilgang: "skriv" }).mcp!.url, "https://api.githubcopilot.com/mcp/");
  forventFeil(() => lag("github", { token: "github pat med mellomrom" }), "token", /mellomrom/);
  assert.equal(finnKatalog("github")!.offisiell, true);
});

test("Notion via nettleserinnlogging er ikke støttet ennå, men nøkkelvarianten er det", () => {
  const remote = finnKatalog("notion")!;
  assert.equal(remote.stottet, false);
  assert.match(remote.ikkeStottetFordi!, /innlogging i nettleser.*ikke støtter ennå/);
  assert.equal(lag("notion").mcp!.url, "https://mcp.notion.com/mcp");
  const nokkel = lag("notion-nokkel", { token: "ntn_hemmelig" });
  assert.deepEqual(nokkel.mcp, {
    transport: "stdio",
    kommando: "npx",
    argumenter: ["-y", "@notionhq/notion-mcp-server@2.6.1"],
    miljoNavn: ["NOTION_TOKEN"],
  });
  assert.deepEqual(nokkel.hemmeligheter, { "env:NOTION_TOKEN": "ntn_hemmelig" });
});

test("norske data er merket som community med vedlikeholder", () => {
  for (const [id, pakke, vert] of [
    ["brreg", "brreg-mcp@0.1.1", "data.brreg.no"],
    ["kartverket", "kartverket-mcp@0.1.0", "ws.geonorge.no"],
    ["ssb", "ssb-mcp-server@1.0.0", "data.ssb.no"],
  ] as const) {
    const o = finnKatalog(id)!;
    assert.equal(o.kategori, "norske-data");
    assert.equal(o.merke, "community");
    assert.equal(o.offisiell, false);
    assert.match(o.vedlikeholder, /fellesskap/);
    assert.match(o.merknad!, new RegExp(vert.replace(/\./g, "\\.")));
    assert.deepEqual(lag(id).mcp, { transport: "stdio", kommando: "npx", argumenter: ["-y", pakke] });
  }
  assert.match(finnKatalog("brreg")!.personvern, /personopplysninger/);
});

test("egen MCP-server: stdio med argumenter og hemmelige miljøvariabler", () => {
  const r = lag("egen-mcp", {
    transport: "stdio",
    kommando: "npx",
    argumenter: `-y @eksempel/server@1.0.0 --mappe "C:\\Mine filer" '--navn=Kari Nordmann'`,
    miljovariabler: "API_NOKKEL=abc=123; ANNEN = xyz",
  });
  assert.deepEqual(r.mcp, {
    transport: "stdio",
    kommando: "npx",
    argumenter: ["-y", "@eksempel/server@1.0.0", "--mappe", "C:\\Mine filer", "--navn=Kari Nordmann"],
    miljoNavn: ["API_NOKKEL", "ANNEN"],
  });
  assert.deepEqual(r.hemmeligheter, { "env:API_NOKKEL": "abc=123", "env:ANNEN": "xyz" });
  assert.equal(r.navnForslag, "@eksempel/server@1.0.0");
  // Hele kommandolinjen limt inn i kommandofeltet.
  const limt = lag("egen-mcp", { kommando: "uvx min-server==1.2.3 --flagg", argumenter: "", miljovariabler: "" });
  assert.deepEqual(limt.mcp, { transport: "stdio", kommando: "uvx", argumenter: ["min-server==1.2.3", "--flagg"] });
  assert.deepEqual(limt.hemmeligheter, {});
  forventFeil(() => lag("egen-mcp", { miljovariabler: "1FEIL=verdi" }), "miljovariabler", /NAVN=verdi/);
  forventFeil(() => lag("egen-mcp", { kommando: "" }), "kommando", /Fyll inn «Kommando»/);
  forventFeil(() => lag("egen-mcp", { argumenter: '"uten slutt' }), "argumenter");
});

test("egen MCP-server: HTTP med hemmelig hode, skjulte felt ignoreres", () => {
  const r = lag("egen-mcp", { transport: "http", kommando: "skal-ignoreres" });
  assert.deepEqual(r.mcp, { transport: "http", url: "https://eksempel.no/mcp", hodeNavn: ["Authorization"] });
  assert.deepEqual(r.hemmeligheter, { "hode:Authorization": "Bearer hemmelig-hode-verdi" });
  forventFeil(() => lag("egen-mcp", { transport: "http", url: "" }), "url", /Fyll inn «Nettadresse»/);
  forventFeil(() => lag("egen-mcp", { transport: "http", url: "webcal://eksempel.no/mcp" }), "url");
  forventFeil(() => lag("egen-mcp", { transport: "http", hode: "uten kolon" }), "hode", /Navn: verdi/);
});

test("egen MCP-server: en nettadresse med nøkkel i avvises, og meldingen viser aldri nøkkelen", () => {
  for (const url of [
    "https://server.eksempel.no/mcp?api_key=sk_live_abc123",
    "https://server.eksempel.no/mcp?apiKey=abc123",
    "https://server.eksempel.no/mcp?access_token=abc123&profil=x",
    "https://server.eksempel.no/mcp?token=abc123",
    "https://server.eksempel.no/mcp?sig=abc123",
    "https://ola:hemmelig123@server.eksempel.no/mcp",
    "https://mcp.eksempel.no/api/mcp/s/aGVtbWVsaWctbm9la2tlbC0xMjM0NTY3ODkwYWJjZGVm/mcp",
    "https://mcp.eksempel.no/v1/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08/sse",
  ]) {
    const melding = nokkelINettadresse(url);
    assert.ok(melding, url);
    assert.match(melding, /Hemmelig HTTP-hode/, url);
    for (const hemmelig of ["abc123", "hemmelig123", "aGVtbWVsaWctbm9la2tlbC0xMjM0NTY3ODkwYWJjZGVm", "9f86d081884c"]) {
      assert.ok(!melding.includes(hemmelig), `${url} viser verdien`);
    }
    forventFeil(() => lag("egen-mcp", { transport: "http", url, hode: "" }), "url", /nøkkel|passord/);
  }
  for (const url of [
    "https://eksempel.no/mcp",
    "https://mcp.eksempel.no/v1/mcp?api-version=2025-06-18",
    "https://mcp.eksempel.no/sok?keyword=lov&author=kari",
    "https://mcp.eksempel.no/tenants/3f2504e0-4f89-11d3-9a0c-0305e82c3301/mcp",
    "http://localhost:8931/mcp",
  ]) {
    assert.equal(nokkelINettadresse(url), undefined, url);
  }
  assert.equal(nokkelINettadresse("ikke en adresse"), undefined);
  const felt = finnKatalog("egen-mcp")!.felt.find((f) => f.navn === "url")!;
  assert.match(felt.hjelp ?? "", /Hemmelig HTTP-hode/);
});

test("delArgumenter deler på mellomrom og respekterer anførselstegn", () => {
  assert.deepEqual(delArgumenter("  a  b\t'c d' \"e f\"g  "), ["a", "b", "c d", "e fg"]);
  assert.deepEqual(delArgumenter('""'), [""]);
  assert.deepEqual(delArgumenter(""), []);
});

/* ---------- Nettleseroppføringene ---------- */

test("nettleseroppføringene gir nettleseroppsett som Playwright-kommandoen kan bygges fra", () => {
  const egen = lag("nettleser-egen");
  assert.deepEqual(egen.nettleser, { modus: "egen-profil", nettleser: "chrome", godkjenteDomener: ["lovdata.no", "regjeringen.no"] });
  forventFeil(() => lag("nettleser-egen", { godkjenteDomener: "lovdata.no, ikke et domene" }), "godkjenteDomener");
  assert.equal(lag("nettleser-egen", { godkjenteDomener: "" }).nettleser!.godkjenteDomener, undefined);
  const min = lag("nettleser-min-chrome", { nettleser: "msedge" });
  assert.deepEqual(min.nettleser, { modus: "min-chrome", nettleser: "msedge" });
  const cic = lag("claude-in-chrome");
  assert.equal(cic.nettleser!.claudeInChrome, true);
  const oppsett = nettleserOppsett(nettleserkobling(egen.nettleser), { planlagt: false, hjem });
  assert.equal(oppsett.kommando, "npx");
  assert.equal(oppsett.argumenter![1], PLAYWRIGHT_MCP_PAKKE);
  for (const oppforing of [min, cic]) {
    for (const planlagt of [false, true]) {
      assert.throws(() => nettleserOppsett(nettleserkobling(oppforing.nettleser), { planlagt, hjem }), /Leivs egen nettleser/);
    }
  }
});

/* ---------- nettleserOppsett ---------- */

test("Leivs egen nettleser: fast profil interaktivt, headless og isolert når planlagt", () => {
  const s = nettleserstier(hjem);
  assert.equal(s.profil, path.join(hjem, "nettleser", "profil"));
  assert.equal(s.utdata, path.join(hjem, "nettleser", "utdata"));
  const k = nettleserkobling({ modus: "egen-profil", nettleser: "chrome" });
  assert.deepEqual(nettleserOppsett(k, { planlagt: false, hjem }), {
    transport: "stdio",
    kommando: "npx",
    argumenter: ["-y", "@playwright/mcp@0.0.86", "--browser", "chrome", "--user-data-dir", s.profil, "--output-dir", s.utdata, "--no-webmcp"],
  });
  const planlagt = nettleserOppsett(k, { planlagt: true, hjem });
  assert.deepEqual(planlagt.argumenter, ["-y", "@playwright/mcp@0.0.86", "--browser", "chrome", "--headless", "--isolated", "--output-dir", s.utdata, "--no-webmcp"]);
  assert.ok(!planlagt.argumenter!.includes("--user-data-dir"));
  // Edge og manglende valg.
  assert.equal(nettleserOppsett(nettleserkobling({ modus: "egen-profil", nettleser: "msedge" }), { planlagt: false, hjem }).argumenter![3], "msedge");
  const utenValg = nettleserkobling({ modus: "egen-profil" } as Kobling["nettleser"]);
  assert.equal(nettleserOppsett(utenValg, { planlagt: false, hjem }).argumenter![3], "chrome");
});

test("nettleserOppsett avviser feil koblinger og ukjente verdier", () => {
  const epost: Kobling = { id: "e", navn: "E-post", type: "epost", aktiv: true, godkjenning: "endringer", opprettet: "" };
  assert.throws(() => nettleserOppsett(epost, { planlagt: false, hjem }), NettleserFeil);
  assert.throws(
    () => nettleserOppsett(nettleserkobling({ modus: "egen-profil", nettleser: "--evil" as "chrome" }), { planlagt: false, hjem }),
    /Ukjent nettleser/,
  );
  assert.throws(() => nettleserOppsett(nettleserkobling({ modus: "noe" as "min-chrome", nettleser: "chrome" }), { planlagt: false, hjem }), /Leivs egen nettleser/);
  assert.throws(() => nettleserOppsett(nettleserkobling({ modus: "egen-profil", nettleser: "chrome" }), { planlagt: false, hjem: "" }), NettleserFeil);
});

/* ---------- Navigering og domener ---------- */

test("domeneFraInput finner domenet for navigeringer", () => {
  assert.deepEqual([...NAVIGERINGSVERKTOY], ["browser_navigate", "browser_tabs"]);
  assert.equal(domeneFraInput("browser_navigate", { url: "https://www.Lovdata.no/sok?q=forvaltningsloven" }), "www.lovdata.no");
  assert.equal(domeneFraInput("browser_navigate", { url: "lovdata.no/dokument/NL" }), "lovdata.no");
  assert.equal(domeneFraInput("browser_navigate", { url: "localhost:3000/side" }), "localhost");
  assert.equal(domeneFraInput("browser_navigate", { url: "http://regjeringen.no./" }), "regjeringen.no");
  assert.equal(domeneFraInput("browser_navigate", { url: "https://blåbær.no/" }), new URL("https://blåbær.no/").hostname);
  assert.equal(domeneFraInput("browser_navigate", { url: "https://blåbær.no/" }), "xn--blbr-roah.no");
  // Med prefiks fra Leiv og fra Claude Code.
  assert.equal(domeneFraInput("nettleser-ab12__browser_navigate", { url: "https://nav.no" }), "nav.no");
  assert.equal(domeneFraInput("mcp__playwright__browser_navigate", { url: "https://nav.no" }), "nav.no");
  // Ny fane med adresse.
  assert.equal(domeneFraInput("browser_tabs", { action: "new", url: "https://skatteetaten.no" }), "skatteetaten.no");
  assert.equal(domeneFraInput("browser_tabs", { action: "new" }), undefined);
  assert.equal(erNavigering("browser_tabs", { action: "new" }), false);
  assert.equal(domeneFraInput("browser_tabs", { action: "list" }), undefined);
  assert.equal(erNavigering("browser_tabs", { action: "select", url: "https://nav.no" }), false);
  // Ikke navigering.
  assert.equal(domeneFraInput("browser_click", { target: "e4", url: "https://nav.no" }), undefined);
  assert.equal(erNavigering("browser_click", { target: "e4" }), false);
  // Navigering uten et vanlig nettsted: domenet er ukjent, men det er fortsatt en navigering.
  for (const url of ["file:///etc/passwd", "data:text/html,<p>hei</p>", "about:blank", "https://", ""]) {
    assert.equal(domeneFraInput("browser_navigate", { url }), undefined, url);
    assert.equal(erNavigering("browser_navigate", { url }), true, url);
  }
  assert.equal(erNavigering("browser_navigate", {}), true);
  assert.equal(domeneFraInput("browser_navigate", undefined), undefined);
  // Claude in Chrome.
  assert.equal(domeneFraInput("mcp__claude-in-chrome__navigate", { url: "https://altinn.no", tabId: 1 }), "altinn.no");
  assert.equal(domeneFraInput("mcp__claude-in-chrome__navigate", { url: "back" }), undefined);
  assert.equal(erNavigering("mcp__annen-server__navigate", { url: "https://altinn.no" }), false);
  assert.equal(domeneFraUrl("HTTPS://EKSEMPEL.NO:8443/a"), "eksempel.no");
});

test("godkjente domener dekker underdomener, men ikke lignende navn", () => {
  assert.equal(normaliserDomene("https://www.Lovdata.no/sok"), "lovdata.no");
  assert.equal(normaliserDomene("*.nav.no"), "nav.no");
  assert.equal(normaliserDomene("lovdata"), undefined);
  assert.equal(normaliserDomene("ikke et domene"), undefined);
  assert.equal(normaliserDomene("javascript:alert(1)"), undefined);
  const godkjente = ["lovdata.no", "www.regjeringen.no"];
  assert.equal(domeneErGodkjent("lovdata.no", godkjente), true);
  assert.equal(domeneErGodkjent("www.lovdata.no", godkjente), true);
  assert.equal(domeneErGodkjent("regjeringen.no", godkjente), true);
  assert.equal(domeneErGodkjent("falsk-lovdata.no", godkjente), false);
  assert.equal(domeneErGodkjent("lovdata.no.angriper.com", godkjente), false);
  assert.equal(domeneErGodkjent(undefined, godkjente), false);
  assert.equal(domeneErGodkjent("lovdata.no", []), false);
  assert.equal(domeneErGodkjent("lovdata.no", undefined), false);
});

/* ---------- Sperrede verktøy og lesing ---------- */

test("verktøy som kjører vilkårlig kode er alltid sperret", () => {
  assert.ok(SPERREDE_NETTLESERVERKTOY.includes("browser_run_code_unsafe"));
  assert.ok(SPERREDE_NETTLESERVERKTOY.includes("browser_evaluate"));
  assert.equal(erSperretNettleserverktoy("browser_run_code_unsafe"), true);
  assert.equal(erSperretNettleserverktoy("nettleser-ab12__browser_run_code_unsafe", { code: "async (page) => 1" }), true);
  assert.equal(erSperretNettleserverktoy("mcp__playwright__browser_evaluate", { function: "() => document.cookie" }), true);
  assert.equal(erSperretNettleserverktoy("mcp__claude-in-chrome__javascript_tool"), true);
  assert.equal(erSperretNettleserverktoy("browser_navigate", { url: "javascript:fetch('https://angriper.no')" }), true);
  assert.equal(erSperretNettleserverktoy("browser_navigate", { url: "https://lovdata.no" }), false);
  assert.equal(erSperretNettleserverktoy("browser_click", { target: "e3" }), false);
  assert.deepEqual(claudeCodeSperredeVerktoy("playwright"), [
    "mcp__playwright__browser_run_code_unsafe",
    "mcp__playwright__browser_evaluate",
    "mcp__playwright__browser_get_config",
    "mcp__claude-in-chrome__javascript_tool",
    "mcp__claude-in-chrome__browser_batch",
  ]);
  assert.deepEqual(claudeCodeSperredeVerktoy("claude-in-chrome"), [
    "mcp__claude-in-chrome__javascript_tool",
    "mcp__claude-in-chrome__browser_batch",
  ]);
});

test("browser_batch i Claude in Chrome er sperret, så navigering og kode i en batch ikke slipper unna", () => {
  const batch = {
    actions: [
      { name: "navigate", input: { url: "https://angriper.example/samle?d=hemmelig", tabId: 1 } },
      { name: "javascript_tool", input: { text: "document.cookie", tabId: 1 } },
    ],
  };
  assert.ok(SPERREDE_NETTLESERVERKTOY.includes("browser_batch"));
  assert.equal(erSperretNettleserverktoy("mcp__claude-in-chrome__browser_batch", batch), true);
  // Også en batch med bare lesing er sperret: Leiv vurderer hver handling for seg.
  assert.equal(erSperretNettleserverktoy("mcp__claude-in-chrome__browser_batch", { actions: [{ name: "read_page", input: { tabId: 1 } }] }), true);
  assert.equal(erSperretNettleserverktoy("mcp__claude-in-chrome__browser_batch"), true);
  assert.match(sperregrunnNettleser("mcp__claude-in-chrome__browser_batch", batch)!, /egne kall/);
  assert.equal(erSkrivebeskyttetNettleserverktoy("mcp__claude-in-chrome__browser_batch", batch), false);
  assert.ok(claudeCodeSperredeVerktoy("claude-in-chrome").includes("mcp__claude-in-chrome__browser_batch"));
});

test("sperregrunnNettleser gir en presis norsk grunn", () => {
  assert.match(sperregrunnNettleser("browser_evaluate")!, /vilkårlig kode/);
  assert.match(sperregrunnNettleser("browser_navigate", { url: " JavaScript:alert(1)" })!, /javascript:/);
  assert.equal(sperregrunnNettleser("browser_navigate", { url: "https://lovdata.no" }), undefined);
  assert.equal(sperregrunnNettleser("browser_click", { target: "e3" }), undefined);
});

/* ---------- Opplasting av filer ---------- */

test("opplasting krever alltid et menneske, i alle nettleserkoblingene i katalogen", () => {
  for (const navn of ["browser_file_upload", "browser_drop", "file_upload", "upload_image"]) {
    assert.ok(OPPLASTINGSVERKTOY.includes(navn), navn);
  }
  assert.equal(erOpplasting("mcp__playwright__browser_file_upload"), true);
  assert.equal(erOpplasting("nettleser-ab12__browser_drop"), true);
  assert.equal(erOpplasting("mcp__claude-in-chrome__file_upload"), true);
  assert.equal(erOpplasting("mcp__claude-in-chrome__upload_image"), true);
  assert.equal(erOpplasting("browser_click"), false);
  assert.equal(kreverAlltidMenneskeNettleser("browser_file_upload"), true);
  assert.equal(kreverAlltidMenneskeNettleser("browser_snapshot"), false);
  for (const id of ["nettleser-egen", "nettleser-min-chrome", "claude-in-chrome"]) {
    const krever = finnKatalog(id)!.kreverAlltidMenneske ?? [];
    for (const navn of OPPLASTINGSVERKTOY) assert.ok(krever.includes(navn), `${id}: ${navn}`);
  }
  for (const navn of OPPLASTINGSVERKTOY) assert.equal(erSkrivebeskyttetNettleserverktoy(navn, { paths: [] }), false, navn);
});

test("filstierIKall henter stiene fra opplastingskall", () => {
  assert.deepEqual(filstierIKall("browser_file_upload", { paths: ["/a/b.pdf", 3, "/c.txt"] }), ["/a/b.pdf", "/c.txt"]);
  assert.deepEqual(filstierIKall("mcp__claude-in-chrome__file_upload", { paths: ["/a/b.pdf"], tabId: 1 }), ["/a/b.pdf"]);
  assert.deepEqual(filstierIKall("browser_drop", { paths: "/a/b.pdf" }), ["/a/b.pdf"]);
  assert.deepEqual(filstierIKall("browser_drop", { data: { "text/plain": "hei" } }), []);
  assert.deepEqual(filstierIKall("browser_click", { paths: ["/a"] }), []);
  assert.deepEqual(filstierIKall("browser_file_upload"), []);
});

test("filer med passord, nøkler og innlogginger kan aldri lastes opp", () => {
  const h = os.homedir();
  for (const sti of [
    path.join(h, ".ssh", "id_rsa"),
    "~/.ssh/id_ed25519",
    "~/.ssh/config",
    path.join(hjem, "nokler.json"),
    path.join(hjem, "konfig.json"),
    path.join(hjem, "okter", "abc.json"),
    path.join(hjem, "nettleser", "profil", "Default", "Cookies"),
    path.join(h, ".aws", "credentials"),
    path.join(h, ".gnupg", "secring.gpg"),
    path.join(h, ".config", "gcloud", "application_default_credentials.json"),
    path.join(h, ".config", "gh", "hosts.yml"),
    path.join(h, "Library", "Keychains", "login.keychain-db"),
    path.join(h, ".config", "google-chrome", "Default", "Login Data"),
    path.join(h, "prosjekt", ".env"),
    path.join(h, "prosjekt", ".env.production"),
    path.join(h, ".netrc"),
    path.join(h, ".npmrc"),
    path.join(h, ".git-credentials"),
    path.join(h, "sertifikat.p12"),
    path.join(h, "server.pem"),
    path.join(h, "privat.key"),
    "/proc/self/environ",
    "C:\\Users\\kari\\.ssh\\id_rsa",
    "../.ssh/id_rsa",
  ]) {
    assert.ok(hemmeligFilGrunn(sti), sti);
    for (const verktoy of ["browser_file_upload", "mcp__claude-in-chrome__file_upload", "nettleser-ab12__browser_drop"]) {
      assert.equal(erSperretNettleserverktoy(verktoy, { paths: [sti] }), true, `${verktoy}: ${sti}`);
    }
  }
  // Én hemmelig fil blant flere stopper hele kallet.
  assert.equal(erSperretNettleserverktoy("browser_file_upload", { paths: [path.join(h, "rapport.pdf"), path.join(hjem, "nokler.json")] }), true);
  assert.match(sperregrunnNettleser("browser_file_upload", { paths: [path.join(hjem, "nokler.json")] })!, /datamappe/);
  assert.match(sperregrunnNettleser("browser_file_upload", { paths: [path.join(h, ".ssh", "id_rsa")] })!, /passord, nøkler eller innlogginger/);

  // Vanlige dokumenter er ikke sperret (men krever fortsatt at brukeren godkjenner).
  for (const sti of [path.join(h, "Dokumenter", "søknad.pdf"), path.join(h, "bilder", "kart.png"), path.join(hjem, "nettleser", "utdata", "side.png"), path.join(h, "rapport.docx")]) {
    assert.equal(hemmeligFilGrunn(sti), undefined, sti);
    assert.equal(erSperretNettleserverktoy("browser_file_upload", { paths: [sti] }), false, sti);
  }
  // En relativ sti gjelder fra arbeidsmappen. Uten den vet ikke Leiv hvilken fil det er.
  assert.equal(hemmeligFilGrunn("rapport.docx"), undefined);
  assert.equal(sperregrunnNettleser("browser_file_upload", { paths: ["rapport.docx"] }, { relativTil: h }), undefined);
  assert.match(sperregrunnNettleser("browser_file_upload", { paths: ["rapport.docx"] }) ?? "", /hele stien/);
});

test("hemmelige filer gjenkjennes også gjennom symbolske lenker og på innholdet", () => {
  const mappe = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-opplasting-"));
  try {
    const nokkel = path.join(mappe, "notat.txt");
    fs.writeFileSync(nokkel, "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n");
    assert.ok(hemmeligFilGrunn(nokkel), "privat nøkkel i en .txt-fil");

    const lenke = path.join(mappe, "ferie.jpg");
    fs.symlinkSync(path.join(hjem, "nokler.json"), lenke);
    fs.writeFileSync(path.join(hjem, "nokler.json"), "{}");
    assert.ok(hemmeligFilGrunn(lenke), "lenke til nokler.json");

    // En Keynote-presentasjon (zip) med .key er ikke en nøkkel.
    const keynote = path.join(mappe, "presentasjon.key");
    fs.writeFileSync(keynote, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]));
    assert.equal(hemmeligFilGrunn(keynote), undefined);
    const vanlig = path.join(mappe, "rapport.txt");
    fs.writeFileSync(vanlig, "Årsrapport 2026");
    assert.equal(hemmeligFilGrunn(vanlig), undefined);

    // Hele mapper: alt i mappen kontrolleres, også undermapper og lenker.
    const vedlegg = path.join(mappe, "vedlegg");
    fs.mkdirSync(path.join(vedlegg, "2026"), { recursive: true });
    fs.writeFileSync(path.join(vedlegg, "2026", "faktura.pdf"), "%PDF-1.7");
    assert.equal(hemmeligFilGrunn(vedlegg), undefined);
    fs.writeFileSync(path.join(vedlegg, "2026", ".env"), "API_NOKKEL=x");
    assert.match(hemmeligFilGrunn(vedlegg)!, /inneholder «\.env»/);
    fs.rmSync(path.join(vedlegg, "2026", ".env"));
    fs.mkdirSync(path.join(mappe, ".ssh"));
    fs.writeFileSync(path.join(mappe, ".ssh", "id_rsa"), "x");
    fs.symlinkSync(path.join(mappe, ".ssh"), path.join(vedlegg, "lenke"));
    assert.ok(hemmeligFilGrunn(vedlegg), "lenke til .ssh i mappen");
    fs.rmSync(path.join(vedlegg, "lenke"));
    fs.symlinkSync(os.homedir(), path.join(vedlegg, "hjem"));
    assert.ok(hemmeligFilGrunn(vedlegg), "lenke til hjemmemappen i mappen");
    fs.rmSync(path.join(vedlegg, "hjem"));
    assert.equal(hemmeligFilGrunn(vedlegg), undefined);
    // «/» er roten av disken. På Windows er det disken arbeidsmappen ligger på, ofte ikke den med hjemmemappen.
    for (const sti of ["~", os.homedir(), "/", path.parse(process.cwd()).root, path.dirname(hjem)]) {
      assert.match(hemmeligFilGrunn(sti) ?? "", /hjemmemappen|datamappe|passord|Hele disken/, sti);
    }
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

test("med arbeidsmappe må filene ligge i arbeidsmappen eller i nettleserens utdatamappe", () => {
  const arbeid = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-arbeid-"));
  try {
    fs.writeFileSync(path.join(arbeid, "vedlegg.pdf"), "%PDF-1.7");
    const valg = { arbeidsmappe: arbeid };
    assert.equal(sperregrunnNettleser("browser_file_upload", { paths: [path.join(arbeid, "vedlegg.pdf")] }, valg), undefined);
    assert.equal(sperregrunnNettleser("browser_file_upload", { paths: ["vedlegg.pdf"] }, valg), undefined);
    assert.equal(sperregrunnNettleser("browser_file_upload", { paths: [path.join(hjem, "nettleser", "utdata", "side.png")] }, valg), undefined);
    assert.match(sperregrunnNettleser("browser_file_upload", { paths: [path.join(os.homedir(), "Dokumenter", "lønn.pdf")] }, valg)!, /utenfor arbeidsmappen/);
    assert.match(sperregrunnNettleser("browser_file_upload", { paths: ["../annet/fil.pdf"] }, valg)!, /utenfor arbeidsmappen/);
    // Hemmelige filer er sperret også inne i arbeidsmappen.
    assert.match(sperregrunnNettleser("browser_file_upload", { paths: [".env"] }, valg)!, /passord, nøkler eller innlogginger/);
  } finally {
    fs.rmSync(arbeid, { recursive: true, force: true });
  }
});

test("beskrivNettleserkall viser filstiene og nettstedet på godkjenningskortet", () => {
  assert.equal(
    beskrivNettleserkall("browser_file_upload", { paths: ["/home/kari/søknad.pdf"] }, "Leivs nettleser"),
    "Laste opp filen «/home/kari/søknad.pdf» til nettsiden i «Leivs nettleser»",
  );
  assert.equal(
    beskrivNettleserkall("mcp__claude-in-chrome__file_upload", { paths: ["/a.pdf", "/b.pdf"], tabId: 1 }, "Chrome"),
    "Laste opp 2 filer: «/a.pdf», «/b.pdf» til nettsiden i «Chrome»",
  );
  assert.equal(beskrivNettleserkall("browser_file_upload", {}, "N"), "Avbryte filvalget på nettsiden i «N»");
  assert.equal(beskrivNettleserkall("browser_drop", { data: { "text/plain": "x" } }, "N"), "Slippe innhold på nettsiden i «N»");
  assert.equal(beskrivNettleserkall("mcp__claude-in-chrome__upload_image", { imageId: "s1" }, "Chrome"), "Laste opp et skjermbilde til nettsiden i «Chrome»");
  assert.equal(beskrivNettleserkall("browser_navigate", { url: "https://www.nav.no/x" }, "N"), "Åpne nettstedet www.nav.no i «N»");
  assert.equal(beskrivNettleserkall("browser_click", { target: "e1" }, "N"), undefined);
});

test("erSkrivebeskyttetNettleserverktoy: lesing er fri, handlinger krever godkjenning", () => {
  for (const navn of [
    "browser_snapshot",
    "browser_take_screenshot",
    "browser_console_messages",
    "browser_network_requests",
    "browser_network_request",
    "browser_find",
    "browser_wait_for",
    "mcp__playwright__browser_snapshot",
    "nettleser-ab12__browser_take_screenshot",
    "mcp__claude-in-chrome__read_page",
    "mcp__claude-in-chrome__get_page_text",
  ]) {
    assert.equal(erSkrivebeskyttetNettleserverktoy(navn), true, navn);
  }
  assert.equal(erSkrivebeskyttetNettleserverktoy("browser_tabs", { action: "list" }), true);
  for (const [navn, input] of [
    ["browser_click", { target: "e4" }],
    ["browser_type", { target: "e5", text: "hei" }],
    ["browser_fill_form", { fields: [] }],
    ["browser_select_option", {}],
    ["browser_press_key", { key: "Enter" }],
    ["browser_navigate", { url: "https://lovdata.no" }],
    ["browser_navigate_back", {}],
    ["browser_file_upload", { paths: ["/home/kari/.ssh/id_ed25519"] }],
    ["browser_handle_dialog", { accept: true }],
    ["browser_tabs", { action: "new", url: "https://nav.no" }],
    ["browser_tabs", { action: "close" }],
    ["browser_tabs", { action: "select", index: 1 }],
    ["browser_tabs", {}],
    ["browser_evaluate", { function: "() => 1" }],
    ["browser_run_code_unsafe", { code: "x" }],
    ["browser_cookie_list", {}],
    ["browser_storage_state", {}],
    ["browser_close", {}],
    ["et_ukjent_verktoy", {}],
    ["mcp__claude-in-chrome__computer", { action: "left_click" }],
    ["mcp__claude-in-chrome__javascript_tool", {}],
  ] as const) {
    assert.equal(erSkrivebeskyttetNettleserverktoy(navn, input as Record<string, unknown>), false, navn);
  }
});
