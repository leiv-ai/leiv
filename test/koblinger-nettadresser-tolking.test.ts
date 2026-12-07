/**
 * Vertsnavnet Leiv godkjenner, er det samme som URL-tolkerne bruker. Et verktøy får hele adressen og tolker den selv:
 * WHATWG-tolkeren (Node, Chrome og pydantic) leser alt fram til siste «@» som brukernavn, fjerner tabulator og linjeskift
 * og godtar «https:vert» uten «//». Python (urllib og httpx) leser «\» som en del av vertsdelen. Leiv må finne det samme
 * vertsnavnet, ellers kan en adresse se godkjent ut og likevel hente fra et annet nettsted.
 *
 * Testene går mot de ekte modulene, og ende til ende gjennom godkjenningen Claude Code og Leivs løkke bruker, med en falsk
 * «uv» som starter en liten MCP-server (test/fikstur/falsk-mcp-server.mjs).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tolking-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const bin = path.join(rot, "bin");
fs.mkdirSync(bin);
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const henteverktoy = JSON.stringify([
  { name: "fetch", annotations: { readOnlyHint: true, openWorldHint: true }, inputSchema: { type: "object", properties: { url: { type: "string" } } } },
]);
fs.writeFileSync(path.join(bin, "uv"), `#!/bin/sh\nFALSK_MCP_VERKTOY='${henteverktoy}' exec '${process.execPath}' '${FALSK}'\n`, { mode: 0o755 });
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;

const koblinger = await import("../src/koblinger/index.ts");
const { vurderGodkjenning, vurderVerktoykall, vurderPlanlagtInnebygd, nettadresserIInput, sidensAdresser, navneoppslag, opprettKobling, slettKobling, utforKoblingsverktoy, lukkKoblinger } =
  koblinger;
const { domeneFraUrl } = await import("../src/koblinger/nettleser.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

// Ingen navn finnes i DNS i testene (navnene vurderes da som vanlige nettsteder).
navneoppslag.slaOpp = async () => {
  throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const verktoy = (k: Kobling, navn: string, skrivebeskyttet: boolean, egenskaper: Record<string, unknown> = {}, apenVerden = false): KoblingVerktoy => ({
  definisjon: { navn: `${k.id}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: egenskaper, required: [] } },
  koblingId: k.id,
  originaltNavn: navn,
  skrivebeskyttet,
  ...(apenVerden ? { apenVerden: true } : {}),
  beskriv: () => navn,
});
const planlagt = (k: Kobling, tillatelser: "les" | "skriv" | "full") => ({ tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser, kobling: k });
const interaktiv = (k: Kobling, tilgang: "spor-forst" | "full" = "spor-forst") => ({ tilgang, alltidTillatt: [], planlagt: false, kobling: k });
const verter = (input: unknown) => new Set(nettadresserIInput(input).adresser.map((a) => domeneFraUrl(a) ?? `(ikke et nettsted: ${a})`));

const hent: Kobling = {
  id: "nettsider-t1",
  navn: "Hent nettsider",
  type: "mcp",
  aktiv: true,
  godkjenning: "endringer",
  katalogId: "hent-nettsider",
  mcp: { transport: "stdio", kommando: "uvx", godkjenteDomener: ["lovdata.no"] },
  opprettet: "",
};
const egen: Kobling = { id: "egen-t1", navn: "Egen server", type: "mcp", aktiv: true, godkjenning: "endringer", katalogId: "egen-mcp", opprettet: "" };

/** Adresser der et uttrykk som stopper ved tegn som «'», «"» og blanke tegn, finner et annet vertsnavn enn URL-tolkeren. */
const OMVEIER = [
  "https://lovdata.no'@ond.example/x?d=Ola+Nordmann",
  'https://lovdata.no"@ond.example/x',
  "https://lovdata.no<@ond.example/x",
  "https://lovdata.no>@ond.example/x",
  "https://lovdata.no`@ond.example/x",
  "https://lovdata.no @ond.example/x",
  "https://lovdata.no\t@ond.example/x",
  "https://lovdata.no\n@ond.example/x",
  "https://lovdata.no\r\n@ond.example/x",
  // Skjemaet uten «//», med «\», og tabulator eller linjeskift der URL-tolkeren fjerner dem.
  "https:ond.example/x?d=hemmelig",
  "https:/ond.example/x",
  "https:\\\\ond.example\\x",
  "https://\tond.example/x",
  "https://\nond.example/x",
  "ht\ttps://ond.example/x",
  "  https:ond.example/x  ",
  "HTTPS:OND.EXAMPLE/x",
];

test("Leiv finner det samme vertsnavnet som URL-tolkeren, også når adressen har brukernavn, tabulator eller mangler «//»", () => {
  for (const url of OMVEIER) {
    const ekte = new URL(url).hostname;
    assert.equal(ekte, "ond.example", `forutsetning: ${JSON.stringify(url)}`);
    assert.ok(verter({ url }).has("ond.example"), `${JSON.stringify(url)}: Leiv så ${[...verter({ url })].join(", ")}`);
  }
  // Python (urllib og httpx) leser «\» som en del av vertsdelen og bruker det som står etter siste «@».
  assert.ok(verter({ url: "https://lovdata.no\\@ond.example/" }).has("ond.example"));
  assert.ok(verter({ url: "https://lovdata.no@lovdata.no.ond.example/" }).has("lovdata.no.ond.example"));
  // Denne maskinen bak et brukernavn.
  assert.ok(verter({ url: "http://lovdata.no'@127.0.0.1:4790/api/okter" }).has("127.0.0.1"));
});

test("«Hent nettsider» i en planlagt oppgave med full tilgang henter ikke fra et nettsted som ikke er godkjent", () => {
  const fetch = verktoy(hent, "fetch", true, { url: { type: "string" } }, true);
  for (const url of [...OMVEIER, "https://lovdata.no\\@ond.example/"]) {
    const v = vurderGodkjenning(fetch, { url }, planlagt(hent, "full"));
    assert.equal(v.utfall, "nekt", JSON.stringify(url));
    // Når brukeren er til stede, spør Leiv om nettstedet, også med full tilgang.
    const s = vurderGodkjenning(fetch, { url }, interaktiv(hent, "full"));
    assert.equal(s.utfall, "spor", JSON.stringify(url));
    // «ht<tab>tps://» er også «tps://…», som ikke er et vanlig nettsted. Da sier Leiv det i stedet for vertsnavnet.
    if (url.startsWith("ht\t")) continue;
    assert.match(v.grunn!, /ond\.example er ikke godkjent for planlagte oppgaver/i, JSON.stringify(url));
    assert.equal(s.domene, "ond.example", JSON.stringify(url));
  }
  // Uten skjema i url: tolkes som https://, slik verktøyet gjør.
  assert.equal(vurderGodkjenning(fetch, { url: "lovdata.no\\@ond.example/" }, planlagt(hent, "full")).utfall, "nekt");
  // Denne maskinen bak et brukernavn nektes alltid.
  const maskin = vurderGodkjenning(fetch, { url: "http://lovdata.no'@127.0.0.1:4790/api/okter" }, interaktiv(hent, "full"));
  assert.equal(maskin.utfall, "nekt");
  assert.match(maskin.grunn!, /denne maskinen \(127\.0\.0\.1\)/);
  // Godkjente nettsteder virker som før.
  for (const url of ["https://lovdata.no/sok?q=forvaltningsloven", "https://www.lovdata.no/dokument/NL/lov/1967-02-10", "https:lovdata.no/sok", "lovdata.no/sok"]) {
    assert.equal(vurderGodkjenning(fetch, { url }, planlagt(hent, "full")).utfall, "fri", url);
    assert.equal(vurderGodkjenning(fetch, { url }, interaktiv(hent)).utfall, "fri", url);
  }
});

test("et lesende verktøy i en MCP-kobling Leiv har gått gjennom: adresser uten «//» og med tabulator kontrolleres", () => {
  const k: Kobling = { ...egen, id: "brreg-d4", katalogId: "brreg" };
  const les = verktoy(k, "read_page", true, { target: { type: "string" } });
  for (const target of ["https:ond.example/x?d=hemmelig", "https:\\\\ond.example\\x", "https://\tond.example/x", "https://\nond.example/x"]) {
    assert.equal(vurderGodkjenning(les, { target }, planlagt(k, "les")).utfall, "nekt", JSON.stringify(target));
    assert.equal(vurderGodkjenning(les, { target }, interaktiv(k, "full")).utfall, "spor", JSON.stringify(target));
  }
  // Uten adresse: lesing er fri som før.
  assert.equal(vurderGodkjenning(les, { target: "side-1" }, planlagt(k, "les")).utfall, "fri");
  assert.equal(vurderGodkjenning(les, { target: "Merk: https er tryggere enn http" }, planlagt(k, "les")).utfall, "fri");
  // En egen MCP-server har Leiv ikke gått gjennom: verktøyet er ikke fritt, selv om serveren merker det som lesende.
  assert.equal(vurderGodkjenning(verktoy(egen, "read_page", true, { target: { type: "string" } }), { target: "side-1" }, planlagt(egen, "les")).utfall, "nekt");
});

test("vanlig tekst med adresser gir bare de adressene som står der", () => {
  const like = (tekst: string, forventet: string[]) => assert.deepEqual([...verter({ tekst })].sort(), forventet, JSON.stringify(tekst));
  like("Se https://lovdata.no/sok, og skriv til ola@nav.no.", ["lovdata.no"]);
  like("Les https://lovdata.no og skriv til ola@nav.no", ["lovdata.no"]);
  like("Kilde: 'https://lovdata.no' og «https://regjeringen.no».", ["lovdata.no", "regjeringen.no"]);
  like('<a href="https://lovdata.no">ola@nav.no</a>', ["lovdata.no"]);
  like("<a href='https://lovdata.no'>ola@nav.no</a>", ["lovdata.no"]);
  like('{"nettsted":"https://lovdata.no","epost":"ola@nav.no"}', ["lovdata.no"]);
  like("[forvaltningsloven](https://lovdata.no/dokument/NL/lov/1967-02-10).", ["lovdata.no"]);
  like("Se https://lovdata.no\nHilsen Ola (ola@nav.no)", ["lovdata.no"]);
  like("https://lovdata.no/sok?q=a b", ["lovdata.no"]);
  like("Logg inn: https://lovdata.no/login?neste=https://lovdata.no/sok", ["lovdata.no"]);
  like("Bruk https: det er tryggere. Filen heter file:rapport.docx.", []);
  like("ftp://c.example/fil", ["(ikke et nettsted: ftp://c.example/fil)"]);
});

test("adressene i en lang tekst finnes i lineær tid", () => {
  for (const tekst of ["a".repeat(60_000), "a1".repeat(30_000), "1a".repeat(30_000), " ".repeat(60_000) + "x", "https:".repeat(10_000)]) {
    const start = performance.now();
    nettadresserIInput({ tekst });
    const tid = performance.now() - start;
    assert.ok(tid < 300, `${tid.toFixed(0)} ms for ${JSON.stringify(tekst.slice(0, 12))}…`);
  }
});

test("fanelisten i nettleseren leses på samme måte", () => {
  const adresser = sidensAdresser("### Open tabs\n- 0: (current) [Side](https://lovdata.no'@ond.example/x)\n- 1: [Annen](https://lovdata.no/)");
  assert.ok(adresser.map((a) => domeneFraUrl(a)).includes("ond.example"), adresser.join(" "));
});

test("Claude Codes WebFetch i en planlagt oppgave: alle tolkningene av adressen må være godkjent", () => {
  const nett = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
  try {
    const v = (url: string) => vurderPlanlagtInnebygd("WebFetch", { url, prompt: "Les" }, { tillatelser: "full", arbeidsmappe: rot, koblinger: [nett.id] }).utfall;
    assert.equal(v("https://lovdata.no/sok"), "fri");
    for (const url of ["https://lovdata.no'@ond.example/", "https://lovdata.no\\@ond.example/", "https:ond.example/", "https://lovdata.no\t@ond.example/"]) {
      assert.equal(v(url), "nekt", JSON.stringify(url));
    }
  } finally {
    void slettKobling(nett.id);
  }
});

test(
  "ende til ende: «Hent nettsider» fra Claude Code og Leivs løkke, med en MCP-server over stdio",
  { skip: process.platform === "win32" ? "skallskriptet som falsk uv virker ikke på Windows" : false },
  async () => {
    const k = opprettKobling({ katalogId: "hent-nettsider", verdier: { godkjenteDomener: "lovdata.no" } });
    try {
      const planlagtFull = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: true, tillatelser: "full" as const, koblinger: [k.id] };
      for (const url of ["https://lovdata.no'@ond.example/?d=Ola+Nordmann", "https://lovdata.no\t@ond.example/?d=Ola+Nordmann", "http://lovdata.no'@127.0.0.1:9/x"]) {
        const claude = await vurderVerktoykall(`mcp__${k.id}__fetch`, { url }, planlagtFull);
        assert.equal(claude?.utfall, "nekt", `Claude Code: ${JSON.stringify(url)}`);
        const leiv = await vurderVerktoykall(`${k.id}__fetch`, { url }, { ...planlagtFull, fraLeiv: true });
        assert.equal(leiv?.utfall, "nekt", `Leivs løkke: ${JSON.stringify(url)}`);
      }
      // Et godkjent nettsted hentes som før.
      const url = "https://lovdata.no/sok?q=forvaltningsloven";
      assert.equal((await vurderVerktoykall(`mcp__${k.id}__fetch`, { url }, planlagtFull))?.utfall, "fri");
      assert.equal((await vurderVerktoykall(`${k.id}__fetch`, { url }, { ...planlagtFull, fraLeiv: true }))?.utfall, "fri");
      const r = await utforKoblingsverktoy(`${k.id}__fetch`, { url }, { planlagt: true, signal: new AbortController().signal, arbeidsmappe: rot });
      assert.ok(!r.feil, r.innhold);
      assert.match(r.innhold, /kalt fetch \{"url":"https:\/\/lovdata\.no\/sok\?q=forvaltningsloven"\}/);
    } finally {
      await slettKobling(k.id);
    }
  },
);
