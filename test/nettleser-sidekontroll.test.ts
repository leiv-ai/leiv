/**
 * Leivs egen nettleser når brukeren er til stede: etter hver handling sjekker Leiv adressen til siden. Fører et klikk eller
 * et skjema til et nettsted som ikke er godkjent, får agenten ikke innholdet derfra og kan ikke klikke eller skrive der før
 * nettleseren er tilbake på et godkjent nettsted. Navn som peker til denne maskinen, stoppes rett før navigeringen.
 * Pakketreet til Playwright MCP er låst (npm_config_before).
 *
 * Ende til ende mot de ekte modulene: koblingen lages fra katalogen, og testens låste pakke starter
 * en falsk Playwright MCP (test/fikstur/falsk-nettleser-mcp.mjs).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { installerTestpakke } from "./fikstur/katalogpakke.ts";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sidekontroll-"));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
const logg = path.join(rot, "nettleser.log");
const FALSK = path.resolve(import.meta.dirname, "fikstur", "falsk-nettleser-mcp.mjs");
installerTestpakke(process.env.LEIV_HJEM, "@playwright/mcp", `
process.env.FALSK_NETTLESER_LOGG = ${JSON.stringify(logg)};
import(${JSON.stringify(pathToFileURL(FALSK).href)});
`);

const { opprettKobling, slettKobling, koblingsverktoy, utforKoblingsverktoy, vurderGodkjenning, vurderVerktoykall, kortvalgFor, nettstedINettleser, navneoppslag, lukkKoblinger, mcpTilkoblinger } = await import(
  "../src/koblinger/index.ts"
);
const { KONTROLLERT_FOR } = await import("../src/koblinger/katalog.ts");
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

// (Uten `navneoppslag` slås ingenting opp.)
if (navneoppslag) navneoppslag.slaOpp = async (vert: string) => {
  const kjente: Record<string, string[]> = { "lokal-navn.example": ["127.0.0.1"], "intranett.eksempel.no": ["10.1.2.3"] };
  if (kjente[vert]) return kjente[vert]!;
  throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

const kall = () =>
  fs
    .readFileSync(logg, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { kall?: string; start?: boolean; npm_config_before?: string | null });

test("skriving og opplasting krever at fanelisten bekrefter samme mottaker som før godkjenningen", async () => {
  const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
  try {
    const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
    const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
    const bruk = (navn: string, input: Record<string, unknown>) => {
      const v = liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn)!;
      return utforKoblingsverktoy(v, input, ctx);
    };
    for (const fane of ["tomt", "feil", "bytt-port"]) {
      for (const verktoy of ["browser_type", "browser_file_upload"]) {
        await bruk("browser_navigate", { url: "https://lovdata.no/" });
        assert.ok(!(await bruk("browser_click", { ref: fane })).feil);
        const for_ = kall().filter((x) => x.kall === verktoy).length;
        const r = await bruk(verktoy, verktoy === "browser_type" ? { ref: "felt", text: "Hei" } : { paths: [] });
        assert.equal(r.feil, true);
        assert.match(r.innhold, /bekrefte/);
        assert.equal(kall().filter((x) => x.kall === verktoy).length, for_);
      }
    }
    await bruk("browser_navigate", { url: "https://lovdata.no/" });
    assert.ok(!(await bruk("browser_type", { ref: "felt", text: "Hei" })).feil);
  } finally {
    await slettKobling(k.id);
  }
});

test(
  "et klikk som fører til et nettsted som ikke er godkjent, gir ikke innholdet derfra, og agenten må gå tilbake",
  async () => {
    const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
    try {
      const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
      const finn = (navn: string) => liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn) as KoblingVerktoy;
      const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
      const bruk = (navn: string, input: Record<string, unknown> = {}) => utforKoblingsverktoy(finn(navn), input, ctx);

      // Et godkjent nettsted: innholdet kommer fram.
      const forste = await bruk("browser_navigate", { url: "https://lovdata.no/" });
      assert.ok(!forste.feil, forste.innhold);
      assert.match(forste.innhold, /HEMMELIG-INNHOLD fra lovdata\.no/);
      // Et klikk innenfor det godkjente nettstedet virker som før.
      const videre = await bruk("browser_click", { element: "Neste side", ref: "videre" });
      assert.ok(!videre.feil, videre.innhold);

      // Et skjema som sender til et annet nettsted: Leiv viser ikke innholdet derfra.
      const ut = await bruk("browser_click", { element: "Send", ref: "send" });
      assert.equal(ut.feil, true);
      assert.match(ut.innhold, /på ond\.example \(https:\/\/ond\.example\/samle\?d=hemmelig\), som ikke er godkjent/);
      assert.doesNotMatch(ut.innhold, /HEMMELIG-INNHOLD/);
      // Videre klikk, skriving og lesing på siden stoppes før de når nettleseren.
      const antall = kall().filter((x) => x.kall).length;
      for (const navn of ["browser_snapshot", "browser_click"]) {
        const r = await bruk(navn, { ref: "send" });
        assert.equal(r.feil, true, navn);
        assert.doesNotMatch(r.innhold, /HEMMELIG-INNHOLD/);
      }
      assert.equal(kall().filter((x) => x.kall).length, antall, "nettleseren fikk ingen nye kall");
      // Tilbake til det godkjente nettstedet: alt virker igjen.
      const tilbake = await bruk("browser_navigate_back");
      assert.ok(!tilbake.feil, tilbake.innhold);
      assert.match(tilbake.innhold, /HEMMELIG-INNHOLD fra lovdata\.no/);
      assert.ok(!(await bruk("browser_snapshot")).feil);

      // Et nettsted brukeren har godkjent i samtalen (navigeringen er kjørt etter godkjenning), kan brukes videre.
      const godkjent = await bruk("browser_navigate", { url: "https://regjeringen.no/" });
      assert.ok(!godkjent.feil, godkjent.innhold);
      assert.ok(!(await bruk("browser_snapshot")).feil);

      // Et navn som peker til denne maskinen, stoppes rett før navigeringen, også når godkjenningen ikke visste det.
      const til = (url: string) => vurderGodkjenning(finn("browser_navigate"), { url }, { tilgang: "full", alltidTillatt: [], planlagt: false });
      assert.equal(til("http://lokal-navn.example:4790/").utfall, "spor", "før oppslaget ser navnet ut som et vanlig nettsted");
      const maskin = await bruk("browser_navigate", { url: "http://lokal-navn.example:4790/" });
      assert.equal(maskin.feil, true);
      assert.match(maskin.innhold, /peker til denne maskinen/);
      assert.equal(til("http://lokal-navn.example:4790/").utfall, "nekt", "etter oppslaget nekter godkjenningen også");
      // Et navn i det lokale nettverket er sperret også ved neste navigering.
      const lan = await bruk("browser_navigate", { url: "https://intranett.eksempel.no/" });
      assert.equal(lan.feil, true);
      assert.match(lan.innhold, /lokale nettverket/);
      const lanVurdering = til("https://intranett.eksempel.no/");
      assert.equal(lanVurdering.utfall, "nekt");
      assert.ok((await bruk("browser_navigate", { url: "https://intranett.eksempel.no/" })).feil);
      assert.ok(!kall().some((x) => x.kall === "browser_navigate" && JSON.stringify(x).includes("lokal-navn.example")), "nettleseren fikk aldri adressen");

      // Pakketreet til Playwright MCP er låst til datoen pakkene ble kontrollert.
      assert.equal(kall()[0]!.npm_config_before, KONTROLLERT_FOR);
    } finally {
      await slettKobling(k.id);
    }
  },
);

test(
  "nettleseren beholder siden ved nettverksbytte og kontrollerer neste klikk etter en videresending",
  async (t) => {
    const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
    try {
      const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
      const finn = (navn: string) => liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn) as KoblingVerktoy;
      const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
      const bruk = (navn: string, input: Record<string, unknown> = {}) => utforKoblingsverktoy(finn(navn), input, ctx);
      const klikkSomNaddeNettleseren = () => kall().filter((x) => x.kall === "browser_click" || x.kall === "browser_type");

      assert.ok(!(await bruk("browser_navigate", { url: "https://lovdata.no/" })).feil);
      // Klikket svarer fra lovdata.no. Litt etterpå sender siden nettleseren videre til et nettsted som ikke er godkjent.
      const lenke = await bruk("browser_click", { element: "Lenke", ref: "forsinket" });
      assert.ok(!lenke.feil, lenke.innhold);
      assert.match(lenke.innhold, /HEMMELIG-INNHOLD fra lovdata\.no/);
      const nettverk = os.networkInterfaces();
      t.mock.method(os, "networkInterfaces", () => ({ ...nettverk, testnett: [{ address: "192.0.2.12", family: "IPv4" }] }));

      // Leiv sjekker hvor nettleseren står før neste klikk eller skriving, og stopper dem.
      const for_ = klikkSomNaddeNettleseren().length;
      for (const [navn, input] of [
        ["browser_click", { element: "Send", ref: "knapp" }],
        ["browser_click", { element: "Godta", ref: "godta" }],
      ] as const) {
        const r = await bruk(navn, input);
        assert.equal(r.feil, true, r.innhold);
        assert.match(r.innhold, /på ond\.example \(https:\/\/ond\.example\/forsinket\), som ikke er godkjent/);
        assert.doesNotMatch(r.innhold, /HEMMELIG-INNHOLD/);
      }
      assert.equal(klikkSomNaddeNettleseren().length, for_, "ingen klikk nådde nettleseren på ond.example");

      // Tilbake på det godkjente nettstedet virker klikk som før.
      assert.ok(!(await bruk("browser_navigate_back")).feil);
      const igjen = await bruk("browser_click", { element: "Neste side", ref: "videre" });
      assert.ok(!igjen.feil, igjen.innhold);
      assert.equal(klikkSomNaddeNettleseren().length, for_ + 1);
    } finally {
      await slettKobling(k.id);
    }
  },
);

test(
  "godkjenningskortet får nettstedet nettleseren står på, bare når Leiv vet det etter siste handling",
  async () => {
    const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
    try {
      const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
      const finn = (navn: string) => liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn) as KoblingVerktoy;
      const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
      const bruk = (navn: string, input: Record<string, unknown> = {}) => utforKoblingsverktoy(finn(navn), input, ctx);
      const interaktiv = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false };
      const kort = (navn: string, input: Record<string, unknown>, ekstra = {}) => kortvalgFor(finn(navn), input, { ...interaktiv, ...ekstra }).nettsted;

      // Før noe er åpnet, vet ikke Leiv hvilket nettsted det gjelder.
      assert.equal(nettstedINettleser(k.id), undefined);
      assert.equal(kort("browser_snapshot", { filename: "side.png" }), undefined);
      // Leivs MCP-server kjører nettleseren i en annen prosess og sender nettstedet med når den ber om godkjenning.
      const fraMcp = await vurderVerktoykall(`${k.id}__browser_click`, { element: "Send", ref: "e1" }, { ...interaktiv, fraLeiv: true, nettsted: "lovdata.no" });
      assert.equal(fraMcp?.kort?.nettsted, "lovdata.no");

      assert.ok(!(await bruk("browser_navigate", { url: "https://lovdata.no/" })).feil);
      assert.equal(nettstedINettleser(k.id), "lovdata.no");
      assert.equal(kort("browser_snapshot", { filename: "side.png" }), "lovdata.no");
      assert.equal(kort("browser_click", { element: "Send", ref: "e1" }), "lovdata.no");
      // En ny adresse står i tittelen fra før, og Claude Codes nettleser er en annen nettleser.
      assert.equal(kort("browser_navigate", { url: "https://regjeringen.no/" }), undefined);
      assert.equal(kort("browser_click", { element: "Send" }, { nettleserUtenforLeiv: true }), undefined);
      assert.equal(nettstedINettleser(k.id, true), undefined, "den planlagte nettleseren er en annen");

      // Et klikk som fører til et nettsted som ikke er godkjent: nettstedet er ikke lenger kjent.
      assert.equal((await bruk("browser_click", { element: "Send", ref: "send" })).feil, true);
      assert.equal(nettstedINettleser(k.id), undefined);
      assert.equal(kort("browser_click", { element: "Send", ref: "e1" }), undefined);
      assert.ok(!(await bruk("browser_navigate_back")).feil);
      assert.equal(nettstedINettleser(k.id), "lovdata.no");
    } finally {
      await slettKobling(k.id);
    }
    assert.equal(nettstedINettleser(k.id), undefined, "glemt når koblingen slettes");
  },
);

test(
  "kortet fra Leivs MCP-server viser bare nettstedet serveren sendte, ikke nettstedet til nettleseren i Leiv",
  async () => {
    const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
    try {
      const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
      const finn = (navn: string) => liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn) as KoblingVerktoy;
      const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
      assert.ok(!(await utforKoblingsverktoy(finn("browser_navigate"), { url: "https://lovdata.no/" }, ctx)).feil);
      // Nettleseren i denne prosessen står på lovdata.no. Nettleseren til Leivs MCP-server er en annen.
      assert.equal(nettstedINettleser(k.id), "lovdata.no");
      const interaktiv = { tilgang: "spor-forst" as const, alltidTillatt: [], planlagt: false, fraLeiv: true };
      const input = { element: "Send", ref: "e1" };
      const utenSted = await vurderVerktoykall(`${k.id}__browser_click`, input, interaktiv);
      assert.equal(utenSted?.utfall, "spor");
      assert.equal(utenSted?.kort?.nettsted, undefined);
      assert.equal((await vurderVerktoykall(`${k.id}__browser_click`, input, { ...interaktiv, nettsted: "regjeringen.no" }))?.kort?.nettsted, "regjeringen.no");
      assert.equal(kortvalgFor(finn("browser_click"), input, interaktiv).nettsted, undefined);
    } finally {
      await slettKobling(k.id);
    }
  },
);

test(
  "nettstedet glemmes når nettleseren lukkes eller krasjer og starter på nytt",
  async () => {
    const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "lovdata.no" } });
    try {
      const liste = await koblingsverktoy({ planlagt: false, avslatteVerktoy: [] });
      const finn = (navn: string) => liste.find((v) => v.koblingId === k.id && v.originaltNavn === navn) as KoblingVerktoy;
      const ctx = { planlagt: false, signal: new AbortController().signal, arbeidsmappe: rot };
      const bruk = (navn: string, input: Record<string, unknown> = {}) => utforKoblingsverktoy(finn(navn), input, ctx);

      // Lukkes nettleseren, står den ikke lenger på nettstedet.
      assert.ok(!(await bruk("browser_navigate", { url: "https://lovdata.no/" })).feil);
      assert.equal(nettstedINettleser(k.id), "lovdata.no");
      await mcpTilkoblinger.lukk(k.id);
      assert.equal(nettstedINettleser(k.id), undefined);

      // Nettleseren krasjer rett etter et svar fra lovdata.no.
      assert.ok(!(await bruk("browser_navigate", { url: "https://lovdata.no/" })).feil);
      assert.ok(!(await bruk("browser_click", { element: "Lenke", ref: "krasj" })).feil);
      assert.equal(nettstedINettleser(k.id), "lovdata.no");
      for (let i = 0; i < 50 && nettstedINettleser(k.id); i++) await new Promise((ferdig) => setTimeout(ferdig, 20));
      assert.equal(nettstedINettleser(k.id), undefined, "glemt når prosessen er borte");
      // En ny nettleser starter på en tom side.
      assert.ok(!(await bruk("browser_snapshot")).feil);
      assert.equal(nettstedINettleser(k.id), undefined);
    } finally {
      await slettKobling(k.id);
    }
  },
);
