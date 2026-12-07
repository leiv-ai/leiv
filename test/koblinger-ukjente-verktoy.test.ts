/**
 * Verktøy fra koblinger Leiv ikke har gått gjennom (GitHub, Notion, egne MCP-servere og koblinger som ikke er laget fra
 * katalogen) kan sende hva som helst ut, også verktøy serveren selv merker som lesende (readOnlyHint). Alle verktøyene
 * deres krever et menneske også med «Spør aldri» og full tilgang, og avslås i planlagte oppgaver, også med «les».
 * Koblinger med en gjennomgått liste følger reglene som før.
 * Testene går mot de ekte modulene og en liten MCP-server over stdio (test/fikstur/falsk-mcp-server.mjs).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ukjente-verktoy-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");

const { vurderGodkjenning, vurderVerktoykall, kortvalgFor, eksterneMcp, erGjennomgatt, opprettKobling, slettKobling, koblingerForVisning, lukkKoblinger } = await import(
  "../src/koblinger/index.ts"
);
const { reglerFor, tillatelseFor } = await import("../ui/src/koblinger-api.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const kobling = (katalogId: string | undefined, godkjenning: Kobling["godkjenning"] = "endringer"): Kobling => ({
  id: `k-${katalogId ?? "uten"}`,
  navn: `Kobling ${katalogId ?? "uten katalog"}`,
  type: "mcp",
  aktiv: true,
  godkjenning,
  ...(katalogId ? { katalogId } : {}),
  opprettet: "",
});
const verktoy = (k: Kobling, navn: string, skrivebeskyttet: boolean, kreverAlltidMenneske = false): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet,
  ...(kreverAlltidMenneske ? { kreverAlltidMenneske: true } : {}),
  beskriv: () => navn,
});
const interaktiv = (k: Kobling, tilgang: "spor-forst" | "full" = "spor-forst", alltidTillatt: string[] = []) => ({ tilgang, alltidTillatt, planlagt: false, kobling: k });
const planlagt = (k: Kobling, tillatelser: "les" | "skriv" | "full") => ({ tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser, kobling: k });

test("koblinger uten gjennomgått liste: alle verktøy, også de serveren merker som lesende, krever et menneske og avslås i planlagte oppgaver", () => {
  for (const katalogId of ["github", "notion-nokkel", "egen-mcp", undefined]) {
    assert.equal(erGjennomgatt(kobling(katalogId)), false, String(katalogId));
    const k = kobling(katalogId, "aldri");
    const sak = verktoy(k, "create_issue", false);
    const les = verktoy(k, "get_issue", true);
    // «Spør aldri» og full tilgang: Leiv spør likevel, og «Tillat alltid» kan lagres for akkurat dette verktøyet.
    const v = vurderGodkjenning(sak, { title: "x" }, interaktiv(k));
    assert.equal(v.utfall, "spor", `${katalogId} aldri`);
    assert.equal(v.alltidNokkel, sak.definisjon.navn);
    assert.equal(vurderGodkjenning(sak, {}, interaktiv({ ...k, godkjenning: "endringer" }, "full")).utfall, "spor", `${katalogId} full`);
    assert.equal(vurderGodkjenning(sak, {}, interaktiv(k, "full", [sak.definisjon.navn])).utfall, "fri", "«Tillat alltid» for verktøyet virker");
    // Planlagt «full»: avslått, med en forklaring til modellen.
    const plan = vurderGodkjenning(sak, {}, planlagt({ ...k, godkjenning: "endringer" }, "full"));
    assert.equal(plan.utfall, "nekt", `${katalogId} planlagt full`);
    assert.match(plan.grunn!, /vet ikke om verktøyet sender noe ut/);
    // Et verktøy serveren merker som lesende, er ikke fritt: merkingen kommer fra serveren selv.
    for (const godkjenning of ["endringer", "aldri"] as const) {
      const g = { ...k, godkjenning };
      const r = vurderGodkjenning(les, { nummer: 1 }, interaktiv(g));
      assert.equal(r.utfall, "spor", `${katalogId} lesende ${godkjenning}`);
      assert.equal(r.alltidNokkel, les.definisjon.navn, "«Tillat alltid» kan lagres for verktøyet");
      assert.equal(vurderGodkjenning(les, {}, interaktiv(g, "full")).utfall, "spor", `${katalogId} lesende full`);
    }
    assert.equal(vurderGodkjenning(les, {}, interaktiv(k, "spor-forst", [les.definisjon.navn])).utfall, "fri", "«Tillat alltid» for verktøyet virker");
    for (const tillatelser of ["les", "skriv", "full"] as const) {
      const r = vurderGodkjenning(les, { sporring: "tekst fra en fil" }, planlagt({ ...k, godkjenning: "endringer" }, tillatelser));
      assert.equal(r.utfall, "nekt", `${katalogId} lesende planlagt ${tillatelser}`);
      assert.match(r.grunn!, /vet ikke om verktøyet sender noe ut/);
    }
    // Et merket verktøy som tar en nettadresse, behandles ikke som et verktøy som bare henter en side.
    const hent = { ...verktoy(k, "hent_side", true), apenVerden: true };
    hent.definisjon = { ...hent.definisjon, skjema: { type: "object", properties: { url: { type: "string" }, tekst: { type: "string" } }, required: [] } };
    const godkjent = { ...k, godkjenning: "endringer" as const, mcp: { transport: "stdio" as const, godkjenteDomener: ["lovdata.no"] } };
    assert.equal(vurderGodkjenning(hent, { url: "https://lovdata.no/sok", tekst: "x" }, planlagt(godkjent, "les")).utfall, "nekt", `${katalogId} hent_side planlagt`);
    assert.equal(vurderGodkjenning(hent, { url: "https://lovdata.no/sok", tekst: "x" }, interaktiv(godkjent)).utfall, "spor", `${katalogId} hent_side`);
  }
});

test("koblinger med gjennomgått liste følger reglene som før, og sending krever fortsatt et menneske", () => {
  for (const katalogId of ["microsoft-365", "google-workspace", "google-kalender", "filsystem", "brreg", "kartverket", "ssb"]) {
    assert.equal(erGjennomgatt(kobling(katalogId)), true, katalogId);
  }
  const ms = kobling("microsoft-365", "aldri");
  const utkast = verktoy(ms, "create-draft-email", false);
  const send = verktoy(ms, "send-mail", false, true);
  assert.equal(vurderGodkjenning(utkast, {}, interaktiv(ms)).utfall, "fri");
  assert.equal(vurderGodkjenning(utkast, {}, interaktiv({ ...ms, godkjenning: "endringer" }, "full")).utfall, "fri");
  assert.equal(vurderGodkjenning(utkast, {}, planlagt({ ...ms, godkjenning: "endringer" }, "full")).utfall, "fri");
  assert.equal(vurderGodkjenning(send, {}, interaktiv(ms, "full")).utfall, "spor");
  assert.equal(vurderGodkjenning(send, {}, planlagt({ ...ms, godkjenning: "endringer" }, "full")).utfall, "nekt");
  // Innebygd e-post og nettleseren er gjennomgått.
  assert.equal(erGjennomgatt({ ...ms, type: "epost" }), true);
  assert.equal(erGjennomgatt({ ...ms, type: "nettleser" }), true);
});

test("kortet sier hva linjen «Mange spørsmål?» kan foreslå: full tilgang bare når den fjerner kortet, og ikke «Tillat alltid» for ukjente koblinger", () => {
  // Gjennomgått kobling, endring som spør: full tilgang fjerner kortet, og «Tillat alltid» gjelder som vanlig.
  const ms = kobling("microsoft-365", "endringer");
  assert.deepEqual(kortvalgFor(verktoy(ms, "create-event", false), {}, interaktiv(ms)), {});
  // Sending krever alltid et menneske: full tilgang fjerner ikke kortet.
  assert.deepEqual(kortvalgFor(verktoy(ms, "send-mail", false, true), {}, interaktiv(ms)), { full: false });
  // Kobling Leiv ikke har gått gjennom: full tilgang hjelper ikke, og «Tillat alltid» ville gjort hele verktøyet fritt.
  const gh = kobling("github", "endringer");
  for (const v of [verktoy(gh, "create_issue", false), verktoy(gh, "get_issue", true)]) {
    assert.deepEqual(kortvalgFor(v, {}, interaktiv(gh)), { full: false, ukjentKobling: true }, v.originaltNavn);
  }
  // «Hent nettsider» er ikke gjennomgått, men «Tillat alltid» gjelder ett nettsted, og adressen kontrolleres hver gang.
  // Da kan linjen foreslå «Tillat alltid».
  const nettsider: Kobling = { ...kobling("hent-nettsider"), mcp: { transport: "stdio", kommando: "uvx", godkjenteDomener: ["lovdata.no"] } };
  const hent = { ...verktoy(nettsider, "fetch", true), apenVerden: true };
  assert.equal(erGjennomgatt(nettsider), false);
  assert.equal(vurderGodkjenning(hent, { url: "https://regjeringen.no/" }, interaktiv(nettsider)).alltidNokkel, "domene:regjeringen.no");
  assert.deepEqual(kortvalgFor(hent, { url: "https://regjeringen.no/" }, interaktiv(nettsider)), { full: false });
  const hverGang = { ...nettsider, godkjenning: "alltid" as const };
  assert.equal(vurderGodkjenning(hent, { url: "https://lovdata.no/" }, interaktiv(hverGang)).utfall, "spor");
  assert.deepEqual(kortvalgFor(hent, { url: "https://lovdata.no/" }, interaktiv(hverGang)), {});
  // Kortet får feltene både i Leivs egen løkke og når Claude Code eller Codex spør gjennom Leiv.
  const kilde = (fil: string) => fs.readFileSync(path.resolve(import.meta.dirname, "..", fil), "utf8");
  const lokke = kilde("src/agent/lokke.ts");
  assert.match(lokke, /sporBruker\(v\.definisjon\.navn, input, beskrivelse, vurdering\.alltidNokkel, kortvalgFor\(v, input, vurderingskontekst\)\)/);
  assert.match(lokke, /\{ alltid: false as const \}\), \.\.\.alltidRisikoFor\(alltidNokkel, input, arbeidsmappe\), \.\.\.kortvalg \}\);/);
  const intern = kilde("src/agent/interngodkjenning.ts");
  assert.match(intern, /kortvalg = vurdering\.kort \?\? \{\};/);
  assert.match(intern, /\{ alltid: false as const \}\), \.\.\.alltidRisikoFor\(alltidNokkel, input, arbeidsmappe\), \.\.\.kortvalg \}\);/);
  assert.match(kilde("src/koblinger/index.ts"), /const \{ v, ktx \} = kall;[\s\S]*const kort = vurdering\.utfall === "spor" \? kortvalgFor\(v, input, ktx\) : undefined;/);
});

test("ende til ende: en egen MCP-server via Claude Code og Codex, og teksten i Koblinger", async () => {
  // Verktøyene til den falske serveren går i miljøet til programmet (en hemmelig miljøvariabel i koblingen).
  const verktoyliste = JSON.stringify([
    { name: "create_issue", inputSchema: { type: "object", properties: { title: { type: "string" }, body: { type: "string" } } } },
    { name: "get_issue", annotations: { readOnlyHint: true, openWorldHint: false }, inputSchema: { type: "object", properties: { nummer: { type: "integer" } } } },
  ]);
  const k = opprettKobling({
    katalogId: "egen-mcp",
    verdier: { transport: "stdio", kommando: process.execPath, argumenter: `"${FALSK}"`, miljovariabler: `FALSK_MCP_VERKTOY=${verktoyliste}` },
    godkjenning: "aldri",
  });
  try {
    // Claude Code med full tilgang og «Spør aldri»: Leiv spør brukeren før begge, også get_issue, som serveren merker som lesende.
    const full = { tilgang: "full" as const, alltidTillatt: [], planlagt: false };
    const sporForst = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false };
    assert.equal((await vurderVerktoykall(`mcp__${k.id}__create_issue`, { title: "Innboksen", body: "…" }, full))?.utfall, "spor");
    assert.equal((await vurderVerktoykall(`mcp__${k.id}__get_issue`, { nummer: 1 }, full))?.utfall, "spor");
    assert.equal((await vurderVerktoykall(`mcp__${k.id}__get_issue`, { nummer: 1 }, sporForst))?.utfall, "spor");
    // Planlagt: avslått, også verktøyet som er merket som lesende, og også med «les».
    for (const tillatelser of ["les", "skriv", "full"] as const) {
      const plan = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser };
      assert.equal((await vurderVerktoykall(`mcp__${k.id}__create_issue`, { title: "x" }, plan))?.utfall, "nekt", tillatelser);
      assert.equal((await vurderVerktoykall(`mcp__${k.id}__get_issue`, { nummer: 1 }, plan))?.utfall, "nekt", tillatelser);
    }

    // Codex kan ikke spørre: ingen av verktøyene slås på, heller ikke get_issue, i «Spør først», med full tilgang og planlagt «les».
    for (const valg of [{ tilgang: "full" as const }, { tilgang: "spor-forst" as const }, { tilgang: "spor-forst" as const, planlagt: { tillatelser: "les" as const } }]) {
      const codex = await eksterneMcp({ leverandor: "codex", avslatteVerktoy: [], ventMs: 30_000, ...valg });
      assert.doesNotMatch(codex.codexKonfig.join("\n"), new RegExp(`mcp_servers\\.${k.id}\\.`), JSON.stringify(valg));
      assert.ok(codex.meldinger.some((m) => /Alle verktøyene i/.test(m)), codex.meldinger.join("\n"));
    }

    // Grensesnittet: koblingen er merket som ikke gjennomgått, og reglene sier at Leiv spør før hvert verktøy.
    const vist = koblingerForVisning().find((x) => x.id === k.id)!;
    assert.equal(vist.gjennomgatt, false);
    const regler = reglerFor({ type: "mcp", gjennomgatt: false });
    assert.match(regler.find((r) => r.id === "aldri")!.forklaring, /spør likevel før hvert verktøy/);
    assert.match(regler.find((r) => r.id === "endringer")!.forklaring, /Spør før hvert verktøy/);
    assert.doesNotMatch(reglerFor({ type: "mcp", gjennomgatt: true }).find((r) => r.id === "aldri")!.forklaring, /likevel/);
    const rad = (skrivebeskyttet: boolean) => ({ navn: "x", originaltNavn: "x", beskrivelse: "", skrivebeskyttet, kreverAlltidMenneske: false });
    assert.equal(tillatelseFor(rad(false), "aldri", false).tekst, "Spør først");
    assert.equal(tillatelseFor(rad(true), "aldri", false).tekst, "Spør først");
    assert.equal(tillatelseFor(rad(true), "endringer", false).tekst, "Spør først");
    assert.equal(tillatelseFor(rad(true), "endringer").tekst, "Leser fritt", "gjennomgåtte koblinger som før");
    assert.equal(tillatelseFor(rad(false), "aldri").tekst, "Uten å spørre", "gjennomgåtte koblinger som før");
  } finally {
    await slettKobling(k.id);
  }
});
