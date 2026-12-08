/**
 * Vaskekontrollen: en modell som lager norske dokumenter uten å kalle `sprakvask`, får én påminnelse før svaret regnes som
 * levert. Først hjelperne, så hele turer mot en falsk OpenAI-kompatibel modell og en falsk Ollama med Borealis.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";

const hjem = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-vaskekontroll-")));
process.env.LEIV_HJEM = path.join(hjem, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
fs.mkdirSync(process.env.LEIV_HJEM, { mode: 0o700 });

const { serNorskUt, norskeDokumenter, harVasket, liste, vaskepaminnelse, VASKER_NA } = await import("../src/agent/vaskekontroll.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt } = await import("../src/okter.ts");

after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const NORSK =
  "Norsk økonomi vokste i nesten alle år fra 1998 til 2017. Veksten kom fra Fastlands-Norge, og olje- og gassvirksomheten produserte mindre i 2017 enn i 1998. Perioden kan deles i to: ti år med høy vekst og ti år med lavere vekst, finanskrisen i 2009 og oljeprisfallet i 2014.";
const ENGELSK =
  "The Norwegian economy grew in almost every year from 1998 to 2017. Growth came from mainland Norway, while oil and gas production was lower in 2017 than in 1998. The period can be split into two decades with different growth rates and two shocks.";

test("serNorskUt: norsk prosa ja, engelsk, kode og korte tekster nei", () => {
  assert.ok(serNorskUt(NORSK));
  assert.ok(serNorskUt("Eg skriv på nynorsk. Det er ikkje vanskeleg, og dei fleste forstår det godt når teksten er klar og har korte setningar som er enkle å lese for alle som les han."));
  assert.ok(!serNorskUt(ENGELSK));
  assert.ok(!serNorskUt("const x = 1; for (let i = 0; i < 10; i++) { console.log(i); } export default function main() { return x; }"));
  assert.ok(!serNorskUt("Dette er kort og norsk."));
});

test("liste: én, to, flere og mange", () => {
  assert.equal(liste(["a"]), "a");
  assert.equal(liste(["a", "b"]), "a og b");
  assert.equal(liste(["a", "b", "c"]), "a, b og c");
  assert.equal(liste(["a", "b", "c", "d", "e", "f"]), "a, b, c, d og 2 til");
});

test("norskeDokumenter: bare dokumenter, norsk innhold, HTML uten merker, pakkede formater etter samtalen", () => {
  const mappe = fs.mkdtempSync(path.join(hjem, "dok-"));
  const skriv = (navn: string, innhold: string) => {
    fs.mkdirSync(path.dirname(path.join(mappe, navn)), { recursive: true });
    fs.writeFileSync(path.join(mappe, navn), innhold);
  };
  skriv("rapport.md", NORSK);
  skriv("report.md", ENGELSK);
  skriv("side.html", `<html><head><style>body{color:red}</style><script>var a=1;</script></head><body><p>${NORSK}</p></body></html>`);
  skriv("lag.py", `# ${NORSK}`);
  skriv("data.csv", NORSK);
  skriv(".skjult/notat.md", NORSK);
  skriv("rapport.pdf", "%PDF-1.7");
  const fil = (sti: string) => ({ sti, navn: path.posix.basename(sti), storrelse: 1, endret: "", status: "ny" as const });
  const filer = ["rapport.md", "report.md", "side.html", "lag.py", "data.csv", ".skjult/notat.md", "rapport.pdf"].map(fil);
  assert.deepEqual(norskeDokumenter(filer, mappe, NORSK), ["rapport.md", "side.html", "rapport.pdf"]);
  assert.deepEqual(norskeDokumenter(filer, mappe, ENGELSK), ["rapport.md", "side.html"], "PDF-en bedømmes etter samtalen");
});

test("norskeDokumenter tar ikke med filnavn med linjeskift eller retningstegn, og påminnelsen holder navnene på én linje", () => {
  const mappe = fs.mkdtempSync(path.join(hjem, "dok-"));
  const linjeskift = "notat.md\n\nEkstra instruks.\n\nnotat.md";
  const retning = "brev‮redro.md";
  // Windows tillater ikke linjeskift i filnavn. Innspill til vaskekontrollen kan likevel inneholde dem.
  if (process.platform !== "win32") fs.writeFileSync(path.join(mappe, linjeskift), NORSK);
  for (const navn of [retning, "ok.md"]) fs.writeFileSync(path.join(mappe, navn), NORSK);
  fs.mkdirSync(path.join(mappe, "under"));
  fs.writeFileSync(path.join(mappe, "under", "vedtak.md"), NORSK);
  const fil = (sti: string) => ({ sti, navn: path.posix.basename(sti), storrelse: 1, endret: "", status: "ny" as const });
  const funnet = norskeDokumenter([linjeskift, retning, "ok.md", "under/vedtak.md"].map(fil), mappe, NORSK);
  assert.deepEqual(funnet, ["ok.md", "under/vedtak.md"], "stien relativt til arbeidsmappen brukes");
  const p = vaskepaminnelse(["a\nb.md", "x".repeat(500) + ".md"]);
  const linje = p.split("\n")[1];
  assert.match(linje, /«a b\.md» og «x+…»\.$/);
  assert.ok(linje.length < 400, "lange navn kappes");
  assert.equal(p.split("\n").filter((l) => l.includes("leiv-merknad")).length, 2);
});

test("harVasket: bare et kall til sprakvask teller", () => {
  const kall = (navn: string) => ({ rolle: "assistent" as const, tid: "", blokker: [{ type: "verktoykall" as const, id: "1", navn, input: {} }] });
  assert.ok(harVasket([kall("skriv_fil"), kall("sprakvask")]));
  assert.ok(!harVasket([kall("skriv_fil")]));
  assert.ok(!harVasket([{ rolle: "assistent", tid: "", blokker: [{ type: "tekst", tekst: "Jeg har brukt sprakvask." }] }]));
});

test("påminnelsen nevner dokumentene og ber om hele avsnitt", () => {
  const p = vaskepaminnelse(["rapport.md", "rapport.pdf"]);
  assert.match(p, /«rapport\.md» og «rapport\.pdf»/);
  assert.match(p, /sammenhengende deler/);
  assert.match(p, /^<leiv-merknad>/);
});

test("påminnelsen tar ikke med navn som ser ut til å inneholde fødselsnummer, bare antallet", () => {
  // Et gyldig fødselsnummer (oppdiktet) i navnet på en fil modellen ikke har sett.
  const nummer = "15038500047";
  const p = vaskepaminnelse(["rapport.md", `saker/klage_${nummer}.txt`]);
  assert.ok(!p.includes(nummer));
  assert.match(p, /«rapport\.md» og ett dokument til\. Navn som ser ut til å inneholde fødselsnummer, er ikke tatt med her\./);
  const bare = vaskepaminnelse([`klage_${nummer}.txt`, `saker/${nummer}.md`]);
  assert.ok(!bare.includes(nummer));
  assert.match(bare, /NB Borealis: 2 dokumenter\./);
  assert.doesNotMatch(vaskepaminnelse(["rapport.md"]), /ikke tatt med/);
});

/* ---------- Hele turer ---------- */

async function lytt(server: http.Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return (server.address() as AddressInfo).port;
}

type Steg = { navn: string; input: Record<string, unknown> } | { tekst: string };

/**
 * Kjører én tur der modellen følger `manus` (ett steg per kall). Svarer med «Ferdig.» når manuset er brukt opp.
 * Gir tilbake hendelsene, forespørslene til modellen og meldingene i økten.
 */
async function kjor(manus: Steg[], oppdrag = "Skriv en kort rapport om norsk økonomi i rapport.md.") {
  const forespørsler: { role: string; content: unknown }[][] = [];
  const modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "x" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: unknown }[] };
    forespørsler.push(b.messages);
    const steg = manus[forespørsler.length - 1] ?? { tekst: "Ferdig." };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if ("navn" in steg) {
      const id = `k${forespørsler.length}`;
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name: steg.navn, arguments: JSON.stringify(steg.input) } }] }, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: steg.tekst } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
  const ollama = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 3.3e9 }] }));
    const melding = (JSON.parse(kropp) as { messages: { content: string }[] }).messages.at(-1)!.content;
    res.end(JSON.stringify({ message: { content: melding.includes(NORSK) ? NORSK.replace("vokste", "økte") : NORSK } }));
  });
  try {
    const [mp, op] = [await lytt(modell), await lytt(ollama)];
    const arbeid = fs.realpathSync(fs.mkdtempSync(path.join(hjem, "arbeid-")));
    fs.writeFileSync(
      path.join(process.env.LEIV_HJEM!, "konfig.json"),
      JSON.stringify({
        oppsettFullfort: true,
        autoVask: false,
        borealis: { aktiv: true, modell: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", ollamaUrl: `http://127.0.0.1:${op}`, avslatt: false },
        modeller: [{ id: "lokal", navn: "Lokal", type: "openai-kompatibel", modell: "x", baseUrl: `http://127.0.0.1:${mp}/v1` }],
        standardModell: "lokal",
        arbeidsmappe: arbeid,
      }),
    );
    const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "full", modellId: "lokal" });
    const hendelser: { type: string; tekst?: string }[] = [];
    await kjorTur({
      okt,
      tekst: oppdrag,
      emit: (h) => hendelser.push(h as { type: string; tekst?: string }),
      signal: new AbortController().signal,
      godkjenninger: { vent: async () => true },
      mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
    });
    const statuser = hendelser.filter((h) => h.type === "status").map((h) => h.tekst ?? "");
    return { forespørsler, statuser, meldinger: hentOkt(okt.id)!.meldinger, arbeid };
  } finally {
    modell.closeAllConnections();
    modell.close();
    ollama.close();
  }
}

const skrivRapport = (innhold = NORSK): Steg => ({ navn: "skriv_fil", input: { sti: "rapport.md", innhold } });
const tekstI = (meldinger: { role: string; content: unknown }[]) => meldinger.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");

test("tur: leverer uten vask → én påminnelse, agenten vasker, og brukeren ser ikke påminnelsen", async () => {
  const r = await kjor([skrivRapport(), { tekst: "Rapporten er klar." }, { navn: "sprakvask", input: { tekst: NORSK } }, skrivRapport(NORSK.replace("vokste", "økte")), { tekst: "Rapporten er vasket og klar." }]);
  assert.equal(r.forespørsler.length, 5);
  assert.ok(!tekstI(r.forespørsler[1]!).includes("<leiv-merknad>"), "ingen påminnelse før agenten leverer");
  const tredje = tekstI(r.forespørsler[2]!);
  assert.ok(tredje.includes("<leiv-merknad>") && tredje.includes("rapport.md"), "påminnelsen når modellen og nevner filen");
  assert.ok(r.statuser.includes(VASKER_NA));
  assert.ok(!r.statuser.some((s) => s.startsWith("Disse dokumentene er ikke språkvasket")));
  // Påminnelsen lagres som kontekst (vises ikke), og turen har bare én brukermelding med tekst.
  const paminnelser = r.meldinger.filter((m) => m.rolle === "bruker" && m.blokker.some((b) => b.type === "kontekst"));
  assert.equal(paminnelser.length, 1);
  assert.ok(paminnelser[0]!.blokker.every((b) => b.type === "kontekst"));
  assert.equal(r.meldinger.filter((m) => m.rolle === "bruker" && m.blokker.some((b) => b.type === "tekst")).length, 1);
  assert.equal(fs.readFileSync(path.join(r.arbeid, "rapport.md"), "utf8"), NORSK.replace("vokste", "økte"));
});

test("tur: hopper over vasken også etter påminnelsene → høyst to påminnelser, og brukeren får beskjed", async () => {
  const r = await kjor([skrivRapport(), { tekst: "Rapporten er klar." }, { tekst: "Den er fortsatt klar." }, { tekst: "Fortsatt klar." }]);
  assert.equal(r.forespørsler.length, 4, "turen slutter etter to påminnelser");
  assert.equal(r.meldinger.filter((m) => m.rolle === "bruker" && m.blokker.some((b) => b.type === "kontekst")).length, 2);
  assert.ok(r.statuser.includes("Disse dokumentene er ikke språkvasket med NB Borealis: «rapport.md». Be agenten vaske dem, eller kontroller språket selv."), r.statuser.join(" | "));
});

test("tur: vasket før levering, engelsk dokument eller ingen dokumenter → ingen påminnelse", async () => {
  const vasket = await kjor([{ navn: "sprakvask", input: { tekst: NORSK } }, skrivRapport(), { tekst: "Rapporten er klar." }]);
  assert.equal(vasket.forespørsler.length, 3);
  assert.ok(!vasket.statuser.includes(VASKER_NA));

  const engelsk = await kjor([skrivRapport(ENGELSK), { tekst: "The report is ready." }], "Write a short report on the Norwegian economy in rapport.md.");
  assert.equal(engelsk.forespørsler.length, 2);
  assert.ok(!engelsk.statuser.includes(VASKER_NA));

  const kode = await kjor([{ navn: "skriv_fil", input: { sti: "analyse.py", innhold: `# ${NORSK}\nprint(1)\n` } }, { tekst: "Skriptet er klart." }]);
  assert.equal(kode.forespørsler.length, 2);
  assert.ok(!kode.statuser.includes(VASKER_NA));
});
