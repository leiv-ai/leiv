/**
 * Personopplysninger før skyen gjelder også det agenten leser gjennom koblinger: filer fra «Filsystem», dokumenter fra
 * Google Workspace og Microsoft 365, GitHub, Notion og egne koblinger. Før innholdet går til en skymodell, ser Leiv etter
 * fødselsnummer og spør først («Sende til sky?»). I en planlagt oppgave holdes innholdet tilbake, og det står i resultatet.
 * E-post, kalender og nettsider sjekkes ikke (docs/personvern.md). Ende til ende mot en falsk OpenAI-modell og en falsk
 * MCP-server for «Filsystem», uten nettverk.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { pathToFileURL } from "node:url";
import { installerTestpakke } from "./fikstur/katalogpakke.ts";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-personvern-koblinger-")));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem);
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(arbeid);
const maler = path.join(rot, "Maler");
fs.mkdirSync(maler);
process.env.LEIV_HJEM = hjem;
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIVTEST_API_KEY = "sk-test";

const { oppdaterKonfig } = await import("../src/konfig.ts");
const { nyOkt } = await import("../src/okter.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { lagPersonvernvakt, sjekkKoblingsresultat } = await import("../src/agent/personvern.ts");
const { opprettKobling, slettKobling, lukkKoblinger, koblingsinnholdForPersonvern } = await import("../src/koblinger/index.ts");
const { personverntekst } = await import("../ui/src/komponenter/samtale/personverntekst.ts");
type Hendelse = import("../src/agent/typer.ts").Hendelse;
type KoblingVerktoy = import("../src/koblinger/typer.ts").KoblingVerktoy;

/** Et gyldig fødselsnummer (kontrollsifrene regnes ut) for en dato «DDMMÅÅ». */
function lagNummer(dato: string): string {
  for (let i = 100; i < 1000; i++) {
    const d = [...`${dato}${i}`].map(Number);
    const k = (v: number[]) => {
      const r = 11 - (v.reduce((s, x, j) => s + x * d[j]!, 0) % 11);
      return r === 11 ? 0 : r;
    };
    const k1 = k([3, 7, 6, 1, 8, 9, 4, 5, 2]);
    if (k1 === 10) continue;
    d.push(k1);
    const k2 = k([5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (k2 === 10) continue;
    return `${dato}${i}${k1}${k2}`;
  }
  throw new Error("fant ikke");
}
const FNR = lagNummer("150387");
const BREV = path.join(maler, "vedtak.txt");
fs.writeFileSync(BREV, `Til Kari Nordmann\nFødselsnummer: ${FNR}\n`);
const NOTAT = path.join(maler, "notat.txt");
fs.writeFileSync(NOTAT, "Møtet er flyttet til torsdag.\n");

const falsk = path.resolve(import.meta.dirname, "fikstur", "falsk-mcp-server.mjs");
const liste = JSON.stringify([
  { name: "read_text_file", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { path: { type: "string" } } } },
]);
installerTestpakke(hjem, "@modelcontextprotocol/server-filesystem", `
process.env.FALSK_MCP_VERKTOY = ${JSON.stringify(liste)};
process.env.FALSK_MCP_LES = "1";
import(${JSON.stringify(pathToFileURL(falsk).href)});
`);

/** Hvilken fil modellen ber koblingen lese, per oppdrag. */
const MANUS: Record<string, string> = { "LES VEDTAKET": BREV, "LES NOTATET": NOTAT };
const mottatt: string[] = [];
let modell: http.Server;
let port = 0;
let kobling: { id: string } | undefined;

before(async () => {
  modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
    mottatt.push(JSON.stringify(b.messages));
    const sist = b.messages.at(-1)!;
    const oppdrag = Object.keys(MANUS).find((n) => JSON.stringify(sist.content ?? "").includes(n));
    const verktoy = b.tools?.map((t) => t.function.name).find((n) => n.endsWith("__read_text_file"));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (sist.role === "user" && oppdrag && verktoy) {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "k0", function: { name: verktoy, arguments: JSON.stringify({ path: MANUS[oppdrag] }) } }] }, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: "Ferdig." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => modell.listen(0, "127.0.0.1", () => r()));
  port = (modell.address() as net.AddressInfo).port;
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "sky", navn: "Sky", type: "openai", modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1`, apiNokkelEnv: "LEIVTEST_API_KEY" }];
    k.standardModell = "sky";
    k.arbeidsmappe = arbeid;
  });
  kobling = opprettKobling({ katalogId: "filsystem", verdier: { mapper: maler, tilgang: "les" }, godkjenning: "aldri" });
});

after(async () => {
  if (kobling) await slettKobling(kobling.id);
  await lukkKoblinger();
  modell?.closeAllConnections();
  modell?.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function tur(valg: { tekst: string; svar?: boolean; planlagt?: boolean }) {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "full", modellId: "sky" });
  const hendelser: Hendelse[] = [];
  const for_ = mottatt.length;
  await kjorTur({
    okt,
    tekst: valg.tekst,
    modellId: "sky",
    emit: (h) => hendelser.push(h),
    signal: new AbortController().signal,
    godkjenninger: { vent: async () => valg.svar ?? false },
    mcpMiljo: () => ({}) as never,
    ...(valg.planlagt ? { planlagt: { tillatelser: "les" as const } } : {}),
  });
  const kort = hendelser.filter((h): h is Extract<Hendelse, { type: "godkjenning" }> => h.type === "godkjenning");
  const status = hendelser.filter((h): h is Extract<Hendelse, { type: "status" }> => h.type === "status").map((h) => h.tekst);
  return { kort, status, sendt: mottatt.slice(for_).join("\n") };
}

test("en fil fra «Filsystem» med fødselsnummer gir kortet før den sendes, også med full tilgang", async () => {
  const r = await tur({ tekst: "LES VEDTAKET", svar: false });
  assert.equal(r.kort.length, 1);
  assert.equal(r.kort[0]!.navn, "personopplysninger");
  assert.deepEqual(r.kort[0]!.input, { kilde: "fil", filer: [BREV], funn: "fødselsnummer", mottaker: `http://127.0.0.1:${port}` });
  assert.equal(personverntekst(r.kort[0]!.input).funn, "vedtak.txt ser ut til å inneholde fødselsnummer.");
  assert.doesNotMatch(r.sendt, new RegExp(FNR), "fødselsnummeret skal ikke ha nådd modellen");
  assert.match(r.sendt, /Ikke sendt: /);
  // Tillatt: innholdet sendes.
  const t = await tur({ tekst: "LES VEDTAKET", svar: true });
  assert.equal(t.kort.length, 1);
  assert.match(t.sendt, new RegExp(FNR));
  // Uten fødselsnummer: ingen kort.
  const n = await tur({ tekst: "LES NOTATET" });
  assert.equal(n.kort.length, 0);
  assert.match(n.sendt, /Møtet er flyttet/);
});

test("i en planlagt oppgave holdes innholdet fra koblingen tilbake, og det står i resultatet", async () => {
  const r = await tur({ tekst: "LES VEDTAKET", planlagt: true, svar: true });
  assert.equal(r.kort.length, 0, "ingen er til stede for å svare");
  assert.doesNotMatch(r.sendt, new RegExp(FNR));
  assert.ok(r.status.some((s) => s.startsWith("Avslått automatisk: ") && s.includes("vedtak.txt")), r.status.join("\n"));
});

/* ---------- Hvilke koblinger som sjekkes ---------- */

const verktoy = (koblingId: string, navn: string): KoblingVerktoy => ({
  definisjon: { navn: `${koblingId}__${navn}`, beskrivelse: "", skjema: { type: "object", properties: {}, required: [] } },
  koblingId,
  originaltNavn: navn,
  skrivebeskyttet: true,
  beskriv: () => navn,
});

test("dokumenter og egne koblinger sjekkes, e-post, kalender og nettsider gjør det ikke", () => {
  oppdaterKonfig((k) => {
    const mcp = { transport: "stdio" as const, kommando: "x", argumenter: [] };
    k.koblinger.push(
      { id: "gw", navn: "Google Workspace", type: "mcp", katalogId: "google-workspace", aktiv: true, mcp } as never,
      { id: "egen", navn: "Saksarkiv", type: "mcp", aktiv: true, mcp } as never,
      { id: "nett", navn: "Hent nettsider", type: "mcp", katalogId: "hent-nettsider", aktiv: true, mcp } as never,
    );
  });
  assert.ok(koblingsinnholdForPersonvern(verktoy("gw", "get_drive_file_content"), {}));
  assert.ok(koblingsinnholdForPersonvern(verktoy("gw", "get_doc_content"), {}));
  assert.equal(koblingsinnholdForPersonvern(verktoy("gw", "get_gmail_message_content"), {}), undefined);
  assert.equal(koblingsinnholdForPersonvern(verktoy("gw", "list_calendars"), {}), undefined);
  assert.deepEqual(koblingsinnholdForPersonvern(verktoy("egen", "hent_sak"), {}), { koblingsnavn: "Saksarkiv", mappe: false, stier: [] });
  assert.equal(koblingsinnholdForPersonvern(verktoy("nett", "fetch"), {}), undefined);
  assert.deepEqual(koblingsinnholdForPersonvern(verktoy(kobling!.id, "read_text_file"), { path: BREV })?.stier, [BREV]);
});

test("innhold fra en kobling uten filsti viser koblingen i kortet", async () => {
  const kort: Record<string, unknown>[] = [];
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const vakt = lagPersonvernvakt({ okt, mottaker: "Anthropic", planlagt: false, lokalModell: false, emit: () => {}, spor: async (input) => (kort.push(input), false) });
  const r = await sjekkKoblingsresultat(vakt, { koblingsnavn: "Saksarkiv", mappe: false, stier: [] }, { innhold: `Sak 12: ${FNR}` });
  assert.equal(r.feil, true);
  assert.doesNotMatch(r.innhold, new RegExp(FNR));
  assert.match(r.innhold, /^Ikke sendt: Innholdet fra Saksarkiv ser ut til å inneholde fødselsnummer/);
  assert.equal(kort[0]!.kilde, "kobling");
  assert.equal(personverntekst(kort[0]!).funn, "Innholdet fra Saksarkiv ser ut til å inneholde fødselsnummer.");
  assert.equal(personverntekst(kort[0]!).mottaker, "Det sendes til Anthropic hvis du tillater det.");
});
