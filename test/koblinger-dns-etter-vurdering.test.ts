/**
 * Vertsnavn i inndataene fra Claude Code og Codex slås ikke opp i DNS før kallet er vurdert. Et kall som avslås, eller
 * som venter på brukerens svar, gir ingen oppslag for nettsteder som ikke er godkjent. Kall som kjøres uten kort (frie
 * kall, «Tillat alltid» for nettstedet og nettsteder godkjent på forhånd), slås opp før de godkjennes, så navn som peker
 * til denne maskinen eller det lokale nettverket, fortsatt stoppes. Bare vertsnavn vurderingen bruker, slås opp: ikke
 * adresser i teksten til et e-postutkast. Etter brukerens ja slås resten opp før kallet godkjennes. Ingen nettverk.
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-dns-etter-vurdering-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;

const { vurderVerktoykall, kontrollEtterJa, navneoppslag, opprettKobling, slettKobling, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { vurderInternGodkjenning } = await import("../src/agent/interngodkjenning.ts");
const { nyOkt } = await import("../src/okter.ts");

const DNS: Record<string, string[]> = {
  "lovdata.no": ["87.238.33.218"],
  "godkjent-lokal.example": ["127.0.0.1"],
  "okt-lan.example": ["10.0.0.7"],
  "hent.example": ["93.184.215.14"],
  "ny-lokal.example": ["127.0.0.1"],
  "ny-lan.example": ["192.168.1.20"],
  "ny-offentlig.example": ["93.184.215.20"],
  "fetch-lokal.example": ["127.0.0.1"],
  "delt.example": ["93.184.215.30"],
  "www.delt.example": ["127.0.0.1"],
  "www.ny-offentlig.example": ["93.184.215.21"],
};
const oppslag: string[] = [];
navneoppslag.slaOpp = async (vert: string) => {
  oppslag.push(vert);
  if (DNS[vert]) return DNS[vert]!;
  throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};
beforeEach(() => {
  oppslag.length = 0;
});

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const ute = "12345678901.data.angriper.example";

test("nettleseren: et nettsted som ikke er godkjent, slås ikke opp før kortet, og ikke når kallet avslås", async () => {
  const nett = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no, godkjent-lokal.example" } });
  try {
    const navn = `mcp__${nett.id}__browser_navigate`;
    const samtale = await vurderVerktoykall(navn, { url: `https://${ute}/` }, { tilgang: "full", alltidTillatt: [], planlagt: false });
    assert.equal(samtale?.utfall, "spor");
    const planlagt = await vurderVerktoykall(navn, { url: `https://${ute}/` }, { tilgang: "spor-forst", alltidTillatt: [], planlagt: true, tillatelser: "les" });
    assert.equal(planlagt?.utfall, "nekt");
    assert.deepEqual(oppslag, [], "ingen oppslag av vertsnavnet");

    // Et godkjent nettsted slås opp før kallet slippes gjennom, og et navn som peker hit, stoppes.
    assert.equal((await vurderVerktoykall(navn, { url: "https://lovdata.no/" }, { tilgang: "spor-forst", alltidTillatt: [], planlagt: false }))?.utfall, "fri");
    const lokal = await vurderVerktoykall(navn, { url: "https://godkjent-lokal.example/" }, { tilgang: "spor-forst", alltidTillatt: [], planlagt: true, tillatelser: "les" });
    assert.equal(lokal?.utfall, "nekt");
    assert.match(lokal?.grunn ?? "", /denne maskinen/);
    assert.deepEqual(oppslag.sort(), ["godkjent-lokal.example", "lovdata.no"]);

    // «Tillat alltid» for nettstedet i økten: slås opp, og et navn i det lokale nettverket gir kort igjen.
    oppslag.length = 0;
    const lan = await vurderVerktoykall(navn, { url: "https://okt-lan.example/" }, { tilgang: "spor-forst", alltidTillatt: ["domene:okt-lan.example"], planlagt: false });
    assert.equal(lan?.utfall, "nekt");
    assert.deepEqual(oppslag, ["okt-lan.example"]);
  } finally {
    await slettKobling(nett.id);
  }
});

test("WebFetch: bare adresser som hentes uten kort, slås opp", async () => {
  // Spør først, uten «Tillat alltid»: kortet vises, ingen oppslag.
  assert.equal(await vurderVerktoykall("WebFetch", { url: `https://${ute}/` }, { tilgang: "spor-forst", alltidTillatt: [], planlagt: false }), null);
  // Full tilgang: et nytt nettsted gir også kort, så det slås ikke opp før brukeren har svart.
  assert.equal(await vurderVerktoykall("WebFetch", { url: "https://lovdata.no/a" }, { tilgang: "full", alltidTillatt: [], planlagt: false }), null);
  // Planlagt: nettsteder som ikke er godkjent på forhånd, avslås uten oppslag.
  assert.equal(await vurderVerktoykall("WebFetch", { url: `https://${ute}/` }, { tilgang: "spor-forst", alltidTillatt: [], planlagt: true, tillatelser: "full" }), null);
  assert.deepEqual(oppslag, []);
  // «Tillat alltid» for nettstedet: kallet kjøres uten kort, så navnet slås opp først.
  await vurderVerktoykall("WebFetch", { url: "https://hent.example/a" }, { tilgang: "full", alltidTillatt: ["domene:hent.example"], planlagt: false });
  assert.deepEqual(oppslag, ["hent.example"]);
  // Valget gjelder nettstedet med og uten www., så også www.hent.example hentes uten kort og slås opp først.
  await vurderVerktoykall("WebFetch", { url: "https://www.hent.example/b" }, { tilgang: "full", alltidTillatt: ["domene:hent.example"], planlagt: false });
  assert.deepEqual(oppslag, ["hent.example", "www.hent.example"]);
});

test("e-post og kalender: adresser i teksten slås aldri opp, heller ikke når kallet er fritt", async () => {
  const g = opprettKobling({ katalogId: "gmail", verdier: { epost: "kari@gmail.com", passord: "abcdabcdabcdabcd" } });
  try {
    const input = { til: "kari@gmail.com", emne: "Møte", tekst: `Se https://${ute}/ og https://lovdata.no/` };
    for (const tillatelser of ["skriv", "full"] as const) {
      const r = await vurderVerktoykall(`${g.id}__epost_utkast`, input, { tilgang: "spor-forst", alltidTillatt: [], planlagt: true, tillatelser, fraLeiv: true });
      assert.equal(r?.utfall, "fri", tillatelser);
    }
    const samtale = await vurderVerktoykall(`${g.id}__epost_utkast`, input, { tilgang: "full", alltidTillatt: [], planlagt: false, fraLeiv: true });
    assert.equal(samtale?.utfall, "fri");
    // Etter et ja på kortet for å sende: heller ikke da.
    assert.deepEqual(await kontrollEtterJa(`${g.id}__epost_send`, input, { tilgang: "spor-forst", alltidTillatt: [], planlagt: false, fraLeiv: true }), {});
    assert.deepEqual(oppslag, []);
  } finally {
    await slettKobling(g.id);
  }
});

test("et nytt nettsted slås opp når brukeren har sagt ja, og et navn som peker hit eller til nettverket, kjøres ikke", async () => {
  const k = opprettKobling({ katalogId: "egen-mcp", verdier: { transport: "stdio", kommando: process.execPath, argumenter: "-e 0" } });
  try {
    const navn = `mcp__${k.id}__get_issue`;
    const kontekst = { tilgang: "full" as const, alltidTillatt: [] as string[], planlagt: false };
    // Kortet vises uten at vertsnavnet er slått opp.
    for (const vert of ["ny-lokal.example", "ny-lan.example", "ny-offentlig.example"]) {
      const r = await vurderVerktoykall(navn, { lenke: `https://${vert}/sak` }, kontekst);
      assert.equal(r?.utfall, "spor", vert);
      assert.match(r?.grunn ?? "", /ikke godkjent ennå/);
    }
    assert.deepEqual(oppslag, []);

    // Etter ja: et navn som peker til denne maskinen, avslås.
    const lokal = await kontrollEtterJa(navn, { lenke: "https://ny-lokal.example/sak" }, kontekst);
    assert.match(lokal.grunn ?? "", /denne maskinen/);
    // Et navn i det lokale nettverket kjøres ikke nå. Neste gang sier kortet hvor adressen er, og et nytt ja gjelder.
    const lan = await kontrollEtterJa(navn, { lenke: "https://ny-lan.example/sak" }, kontekst);
    assert.match(lan.grunn ?? "", /lokale nettverket.*Prøv igjen/);
    const igjen = await vurderVerktoykall(navn, { lenke: "https://ny-lan.example/sak" }, kontekst);
    assert.equal(igjen?.utfall, "spor");
    assert.match(igjen?.grunn ?? "", /er i det lokale nettverket/);
    assert.deepEqual(await kontrollEtterJa(navn, { lenke: "https://ny-lan.example/sak" }, kontekst), {});
    // Et vanlig nettsted godkjennes.
    assert.deepEqual(await kontrollEtterJa(navn, { lenke: "https://ny-offentlig.example/sak" }, kontekst), {});
    assert.deepEqual(oppslag.sort(), ["ny-lan.example", "ny-lokal.example", "ny-offentlig.example"]);
  } finally {
    await slettKobling(k.id);
  }
});

test("Claude Code: WebFetch med full tilgang til et navn som peker hit, kjøres ikke etter ja, og «Tillat alltid» lagres ikke", async () => {
  const arbeid = fs.mkdtempSync(path.join(rot, "arbeid-"));
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "full", modellId: "cc" });
  let kort = 0;
  const tur = {
    okt,
    arbeidsmappe: arbeid,
    signal: new AbortController().signal,
    emit: (h: { type: string }) => {
      if (h.type === "godkjenning") kort++;
    },
    vent: async () => "alltid" as const,
  };
  const hent = (vert: string) => vurderInternGodkjenning({ okt: okt.id, navn: "WebFetch", input: { url: `https://${vert}/`, prompt: "Oppsummer" } }, tur as never);
  const forste = await hent("fetch-lokal.example");
  assert.equal(forste.godkjent, false);
  assert.match(forste.melding ?? "", /denne maskinen/);
  assert.equal(kort, 1);
  assert.ok(!okt.alltidTillatt.includes("domene:fetch-lokal.example"));
  // Et vanlig nettsted: ja med «Tillat alltid» gjelder, og neste gang vises ikke kortet.
  assert.deepEqual(await hent("ny-offentlig.example"), { godkjent: true });
  assert.ok(okt.alltidTillatt.includes("domene:ny-offentlig.example"));
  assert.deepEqual(await hent("ny-offentlig.example"), { godkjent: true });
  assert.equal(kort, 2);
  // «Tillat alltid» gjelder nettstedet med og uten www.
  assert.deepEqual(await hent("www.ny-offentlig.example"), { godkjent: true });
  assert.equal(kort, 2);
  assert.deepEqual(okt.alltidTillatt, ["domene:ny-offentlig.example"]);
  // Men peker www.-navnet til denne maskinen, gjelder ikke valget: brukeren spørres igjen, og ingenting nytt lagres.
  assert.deepEqual(await hent("delt.example"), { godkjent: true });
  assert.equal(kort, 3);
  await hent("www.delt.example");
  assert.equal(kort, 4);
  assert.deepEqual(okt.alltidTillatt, ["domene:ny-offentlig.example", "domene:delt.example"]);
});
