/**
 * Korrekthet i agentløkken, oversettelsen til API-formatene, lovoppslag, språkvaskkontrollen og lagringen.
 * Falske modelltjenere (OpenAI-kompatibel og Anthropic) på 127.0.0.1. Ingen nettverk mot ekte tjenester.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

process.env.TZ = "Europe/Oslo";
const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-korrekthet-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { recursive: true });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { kjorTur, AVBRUTT_KALL } = await import("../src/agent/lokke.ts");
const { nyOkt, hentOkt, listOkter, slettOkt, lagTittel } = await import("../src/okter.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { tilOpenAI, tolkArgumenter, lagOpenAIKlient } = await import("../src/leverandorer/openai.ts");
const { tilAnthropic } = await import("../src/leverandorer/anthropic.ts");
const { MANGLENDE_RESULTAT } = await import("../src/leverandorer/historikk.ts");
const { kontrollerVask, valgtBorealis } = await import("../src/borealis.ts");
const { kraftstatus, hentParagraf } = await import("../src/lovdata.ts");
const { anbefalBorealis } = await import("../src/maskinvare.ts");
const { tolkSiden, imapSiden } = await import("../src/koblinger/epost.ts");
const { lesJson, skrivJson } = await import("../src/stier.ts");
const { listProsjekter, opprettProsjekt } = await import("../src/prosjekter.ts");

/* ---------- Falsk OpenAI-kompatibel modell: svarene står i kø ---------- */

type Svar = { tekst?: string; kall?: { id: string; navn: string; arg: string }[]; raa?: string[] };
const ko: Svar[] = [];
const foresporsler: { messages: any[] }[] = [];
let modell: http.Server;
let modellPort = 0;

before(async () => {
  modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    foresporsler.push(JSON.parse(kropp));
    const s = ko.shift() ?? { tekst: "Ferdig." };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${typeof o === "string" ? o : JSON.stringify(o)}\n\n`);
    for (const r of s.raa ?? []) send(r);
    if (s.tekst) send({ choices: [{ delta: { content: s.tekst } }] });
    if (s.kall?.length) {
      send({ choices: [{ delta: { tool_calls: s.kall.map((k, index) => ({ index, id: k.id, function: { name: k.navn, arguments: k.arg } })) } }] });
      send({ choices: [{ delta: {}, finish_reason: "tool_calls" }] });
    } else if (!s.raa) send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => modell.listen(0, "127.0.0.1", () => r()));
  modellPort = (modell.address() as net.AddressInfo).port;
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "testmodell", navn: "Testmodell", type: "openai-kompatibel", modell: "testmodell", baseUrl: `http://127.0.0.1:${modellPort}/v1` }];
    k.standardModell = "testmodell";
    k.arbeidsmappe = arbeid;
  });
});

after(() => {
  modell?.closeAllConnections();
  modell?.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

const mcpMiljo = () => ({ LEIV_URL: "", LEIV_TOKEN: "" });

/* ---------- Agentløkken ---------- */

test("stopp midt i parallelle verktøykall: hvert kall får et resultat, og neste melding er gyldig historikk", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  const kontroller = new AbortController();
  ko.push({
    kall: [
      { id: "k1", navn: "skriv_fil", arg: JSON.stringify({ sti: "a.txt", innhold: "a" }) },
      { id: "k2", navn: "list_mappe", arg: "{}" },
    ],
  });
  await kjorTur({
    okt,
    tekst: "Lag a.txt og se i mappen",
    emit: () => {},
    signal: kontroller.signal,
    mcpMiljo,
    // Brukeren trykker Stopp mens det første kallet venter på godkjenning.
    godkjenninger: { vent: async () => (kontroller.abort(), false) },
  });
  const siste = okt.meldinger.at(-1)!;
  assert.equal(siste.rolle, "bruker");
  const resultater = siste.blokker.filter((b) => b.type === "verktoyresultat") as { id: string; innhold: string }[];
  assert.deepEqual(resultater.map((r) => r.id), ["k1", "k2"]);
  assert.equal(resultater[1]!.innhold, AVBRUTT_KALL);

  // Neste melding: hvert tool_call har et svar.
  ko.push({ tekst: "Ok." });
  await kjorTur({ okt, tekst: "Fortsett", emit: () => {}, signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => true } });
  const meldinger = foresporsler.at(-1)!.messages;
  const kall = meldinger.flatMap((m: any) => m.tool_calls ?? []).map((k: any) => k.id);
  const svar = meldinger.filter((m: any) => m.role === "tool").map((m: any) => m.tool_call_id);
  assert.deepEqual(svar, kall);
});

test("ugyldige verktøyargumenter krasjer ikke turen", async () => {
  assert.deepEqual(tolkArgumenter("les_fil", JSON.stringify(JSON.stringify({ sti: "a.txt" }))), { sti: "a.txt" }, "dobbelt-kodet");
  for (const arg of ["null", "5", "[1]", '"tekst"', "{ugyldig"]) assert.ok("_ugyldig_json" in tolkArgumenter("les_fil", arg), arg);
  assert.match(String(tolkArgumenter("les_fil", "{}")._valideringsfeil), /Mangler påkrevd felt «sti»/);

  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  ko.push({ kall: [{ id: "n1", navn: "les_fil", arg: "null" }] }, { tekst: "Beklager." });
  const hendelser: any[] = [];
  await kjorTur({ okt, tekst: "Les", emit: (h) => hendelser.push(h), signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => true } });
  const resultat = hendelser.find((h) => h.type === "verktoy_resultat");
  assert.equal(resultat.feil, true);
  assert.match(resultat.resultat, /Ugyldig input/);
  assert.equal(okt.meldinger.at(-1)!.rolle, "assistent");
});

test("et tomt svar etter verktøyresultater lagres ikke, og modellen bes fortsette", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  ko.push({ kall: [{ id: "t1", navn: "list_mappe", arg: "{}" }] }, {}, { tekst: "Mappen er tom." });
  const fra = foresporsler.length;
  await kjorTur({ okt, tekst: "Se i mappen", emit: () => {}, signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => true } });
  assert.equal(foresporsler.length - fra, 3);
  assert.equal(foresporsler.at(-1)!.messages.at(-1).content, "Fortsett.");
  assert.ok(okt.meldinger.every((m) => m.blokker.length > 0), "ingen tomme meldinger i historikken");
  assert.equal(hentOkt(okt.id)!.meldinger.at(-1)!.blokker[0]!.type, "tekst");
});

test("feil underveis i en OpenAI-kompatibel strøm gir en norsk feilmelding, ikke et tomt svar", async () => {
  const klient = lagOpenAIKlient({ baseUrl: `http://127.0.0.1:${modellPort}/v1`, modell: "x" });
  const kjor = () => klient.kjor({ system: "s", meldinger: [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "hei" }], tid: "" }], verktoy: [], signal: new AbortController().signal, onTekst: () => {} });
  ko.push({ raa: [JSON.stringify({ error: { message: "Upstream overloaded" } })] });
  await assert.rejects(kjor, /Modellen svarte med feil: Upstream overloaded/);
  ko.push({ raa: [JSON.stringify({ choices: [{ delta: {}, finish_reason: "error", error: { message: "Provider error" } }] })] });
  await assert.rejects(kjor, /Provider error/);
});

test("en samtale som slettes mens agenten jobber, kommer ikke tilbake", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  const kontroller = new AbortController();
  ko.push({ kall: [{ id: "s1", navn: "skriv_fil", arg: JSON.stringify({ sti: "slett.txt", innhold: "x" }) }] });
  await kjorTur({
    okt,
    tekst: "Lag slett.txt",
    emit: () => {},
    signal: kontroller.signal,
    mcpMiljo,
    // Som DELETE-ruten: avbryt og slett mens turen venter på godkjenning.
    godkjenninger: {
      vent: async () => {
        kontroller.abort();
        slettOkt(okt.id);
        return false;
      },
    },
  });
  assert.equal(hentOkt(okt.id), undefined);
  assert.ok(!listOkter().some((o) => o.id === okt.id));
});

/* ---------- Oversettelse til API-formatene ---------- */

const tekst = (t: string) => ({ type: "tekst" as const, tekst: t });

test("svar fra Claude Code og Codex sendes som ren tekst til API-modellene", () => {
  const historikk = [
    { rolle: "bruker" as const, blokker: [tekst("Hva ligger her?")], tid: "" },
    {
      rolle: "assistent" as const,
      modellId: "cc",
      tid: "",
      blokker: [
        tekst("Jeg ser etter."),
        { type: "verktoykall" as const, id: "item_0", navn: "Bash", input: { command: "ls" } },
        { type: "verktoyresultat" as const, id: "item_0", navn: "Bash", innhold: "a.txt\nb.txt" },
        tekst("Det er to filer."),
      ],
    },
    { rolle: "bruker" as const, blokker: [tekst("Takk")], tid: "" },
  ];
  const an = tilAnthropic(historikk);
  assert.deepEqual(an.map((m) => m.role), ["user", "assistant", "user"]);
  const innhold = an[1]!.content as any[];
  assert.equal(innhold.length, 1);
  assert.equal(innhold[0].type, "text");
  assert.match(innhold[0].text, /Jeg ser etter\.[\s\S]*\[Bash \{"command":"ls"\} → a\.txt b\.txt\][\s\S]*Det er to filer\./);
  const oa = tilOpenAI("s", historikk);
  assert.equal(oa[2]!.role, "assistant");
  assert.ok(!("tool_calls" in oa[2]!));
  assert.ok(!oa.some((m) => m.role === "tool"));
});

test("manglende verktøyresultater og tomme svar repareres i historikken (gamle og avbrutte samtaler)", () => {
  const historikk = [
    { rolle: "bruker" as const, blokker: [tekst("Gjør to ting")], tid: "" },
    {
      rolle: "assistent" as const,
      tid: "",
      blokker: [
        { type: "verktoykall" as const, id: "a", navn: "les_fil", input: { sti: "x" } },
        { type: "verktoykall" as const, id: "b", navn: "list_mappe", input: {} },
      ],
    },
    { rolle: "bruker" as const, blokker: [{ type: "verktoyresultat" as const, id: "a", innhold: "innhold" }], tid: "" },
    // Tomt svar fra Claude (end_turn uten innhold) lagret av en eldre versjon.
    { rolle: "assistent" as const, tid: "", blokker: [], raa: { kilde: "anthropic", innhold: [] } },
    { rolle: "bruker" as const, blokker: [tekst("Neste")], tid: "" },
    // Leiv krasjet midt i et verktøy: kallet har ingen resultatmelding.
    { rolle: "assistent" as const, tid: "", blokker: [{ type: "verktoykall" as const, id: "c", navn: "list_mappe", input: {} }] },
    { rolle: "bruker" as const, blokker: [tekst("Hallo?")], tid: "" },
  ];
  const an = tilAnthropic(historikk);
  assert.ok(an.every((m) => (m.content as any[]).length > 0), "ingen tomme meldinger");
  for (let i = 0; i < an.length; i++) {
    const ider = (an[i]!.content as any[]).filter((b) => b.type === "tool_use").map((b) => b.id);
    if (!ider.length) continue;
    const neste = an[i + 1]!;
    assert.equal(neste.role, "user");
    const res = (neste.content as any[]).filter((b) => b.type === "tool_result");
    assert.deepEqual(res.map((b) => b.tool_use_id), ider);
    assert.deepEqual((neste.content as any[]).slice(0, ider.length).map((b) => b.type), ider.map(() => "tool_result"), "resultatene først");
  }
  assert.ok(JSON.stringify(an).includes(MANGLENDE_RESULTAT));

  const oa = tilOpenAI("s", historikk);
  for (let i = 0; i < oa.length; i++) {
    const m = oa[i]!;
    if (m.role === "assistant") assert.ok(m.content || m.tool_calls?.length, "ingen tomme assistentmeldinger");
    if (m.role !== "assistant" || !m.tool_calls) continue;
    const svar = oa.slice(i + 1, i + 1 + m.tool_calls.length);
    assert.deepEqual(svar.map((x) => (x.role === "tool" ? x.tool_call_id : x.role)), m.tool_calls.map((k) => k.id));
  }
  // Et resultat uten kall fjernes.
  const foreldrelos = tilOpenAI("s", [{ rolle: "bruker", blokker: [{ type: "verktoyresultat", id: "z", innhold: "x" }, tekst("hei")], tid: "" }]);
  assert.ok(!foreldrelos.some((m) => m.role === "tool"));
});

/* ---------- Claude (Anthropic API): tomt svar ---------- */

test("et tomt svar fra Claude lagres uten råformat og ødelegger ikke samtalen", async () => {
  const kropper: any[] = [];
  const svar: string[][] = [];
  const hendelse = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`;
  const melding = (innhold: unknown[] = []) => ({ message: { id: "msg", type: "message", role: "assistant", model: "x", content: innhold, stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  const anthropic = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    kropper.push(JSON.parse(kropp));
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const s of svar.shift() ?? []) res.write(s);
    res.end();
  });
  await new Promise<void>((r) => anthropic.listen(0, "127.0.0.1", () => r()));
  const port = (anthropic.address() as net.AddressInfo).port;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
  process.env.ANTHROPIC_API_KEY = "test-ikke-ekte";
  oppdaterKonfig((k) => {
    k.modeller.push({ id: "an", navn: "Claude API", type: "anthropic", modell: "claude-test", apiNokkelEnv: "ANTHROPIC_API_KEY" });
  });
  const slutt = (grunn: string) => [hendelse("message_delta", { delta: { stop_reason: grunn, stop_sequence: null }, usage: { output_tokens: 1 } }), hendelse("message_stop", {})];
  try {
    svar.push(
      [
        hendelse("message_start", melding()),
        hendelse("content_block_start", { index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "list_mappe", input: {} } }),
        hendelse("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: "{}" } }),
        hendelse("content_block_stop", { index: 0 }),
        ...slutt("tool_use"),
      ],
      // Tomt svar rett etter verktøyresultatet, også når modellen bes fortsette.
      [hendelse("message_start", melding()), ...slutt("end_turn")],
      [hendelse("message_start", melding()), ...slutt("end_turn")],
    );
    const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "an" });
    const hendelser: any[] = [];
    await kjorTur({ okt, tekst: "Se i mappen", emit: (h) => hendelser.push(h), signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => true } });
    assert.ok(hendelser.some((h) => h.type === "status" && /tomt svar/.test(h.tekst)));
    assert.ok(okt.meldinger.every((m) => m.blokker.length > 0 && !(Array.isArray(m.raa?.innhold) && !(m.raa!.innhold as unknown[]).length)));

    svar.push([
      hendelse("message_start", melding()),
      hendelse("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
      hendelse("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Her er svaret." } }),
      hendelse("content_block_stop", { index: 0 }),
      ...slutt("end_turn"),
    ]);
    await kjorTur({ okt, tekst: "fortsett", emit: () => {}, signal: new AbortController().signal, mcpMiljo, godkjenninger: { vent: async () => true } });
    const meldinger = kropper.at(-1).messages as { role: string; content: unknown[] }[];
    assert.ok(meldinger.every((m) => Array.isArray(m.content) && m.content.length > 0), JSON.stringify(meldinger));
    assert.equal(okt.meldinger.at(-1)!.blokker[0]!.type, "tekst");
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    delete process.env.ANTHROPIC_API_KEY;
    anthropic.closeAllConnections();
    anthropic.close();
  }
});

/* ---------- Lovoppslag ---------- */

test("lovoppslag med bokmål/nynorsk-variant gir riktig lov, og delvise navn bare når de er entydige", () => {
  const lov = (korttittel: string, tittel: string, dokid: string, ikraft = "2000-01-01") => ({
    dokid,
    refid: dokid.replace(/^NL\//, ""),
    tittel,
    korttittel,
    departement: "",
    sistEndret: "",
    ikraft,
    paragrafer: [{ navn: "§321", overskrift: "Paragraf i " + korttittel, tekst: "Tekst." }, { navn: "§30", overskrift: "Tretti i " + korttittel, tekst: "Tekst." }],
  });
  skrivJson(path.join(hjem, "lovdata", "indeks.json"), {
    hentet: "2026-11-29",
    lover: [
      lov("Straffeprosessloven – strpl", "Lov om rettergangsmåten i straffesaker (straffeprosessloven)", "NL/lov/1981-05-22-25"),
      lov("Straffeloven – strl.", "Lov om straff (straffeloven)", "NL/lov/2005-05-20-28"),
      lov("Barneombudsloven", "Lov om barneombud (barneombudsloven)", "NL/lov/1981-03-06-5"),
      lov("Barnelova – bl", "Lov om barn og foreldre (barnelova)", "NL/lov/1981-04-08-7"),
    ],
  });
  assert.match((hentParagraf("straffelova", "321") as any).korttittel, /^Straffeloven/);
  assert.match((hentParagraf("barneloven", "30") as any).korttittel, /^Barnelova/);
  assert.match((hentParagraf("Straffeprosessloven", "321") as any).korttittel, /^Straffeprosessloven/);
  const tvetydig = hentParagraf("barn", "30") as { feil?: string };
  assert.ok("feil" in tvetydig);
  const flere = hentParagraf("straffepro", "321") as any;
  assert.match(flere.korttittel, /^Straffeprosessloven/, "ett treff på et delvis navn er greit");
});

test("kraftstatus kjenner «Ikkje i kraft» og «departementet bestemmer»", () => {
  assert.equal(kraftstatus("Ikkje i kraft", "2026-11-29"), "ikke-i-kraft");
  assert.equal(kraftstatus("Ikke i kraft", "2026-11-29"), "ikke-i-kraft");
  assert.equal(kraftstatus("1971-01-01, departementet bestemmer", "2026-11-29"), "delvis");
  assert.equal(kraftstatus("Departementet fastset", "2026-11-29"), "ikke-i-kraft");
  assert.equal(kraftstatus("1970-01-01", "2026-11-29"), "i-kraft");
});

/* ---------- Språkvask ---------- */

test("vaskekontrollen oppdager endrede tall, paragrafer, datoer og lovnavn", () => {
  const endret: [string, string, RegExp][] = [
    ["Fristen er 5 dager.", "Fristen er 15 dager.", /«5»/],
    ["Se § 14.", "Se § 141.", /«§ 14»/],
    ["Møtet er 15. desember 2026.", "Møtet er 15. november 2026.", /15\. desember 2026/],
    ["Vedtak 3. mars i sak 2023/13.", "Vedtak 2. mars i sak 2023/13.", /3\. mars/],
    ["Etter offentleglova § 14 kan det unntas.", "Etter forvaltningsloven § 14 kan det unntas.", /offentleglova § 14/],
    ["Det gjelder 3 og 3 saker.", "Det gjelder 3 saker.", /«3» står 2 ganger/],
  ];
  for (const [fra, til, monster] of endret) {
    const a = kontrollerVask(fra, til);
    assert.equal(a.length, 1, `${fra} → ${til}: ${JSON.stringify(a)}`);
    assert.match(a[0]!, monster);
  }
  // Språklige endringer som ikke endrer fakta, gir ingen advarsel.
  assert.deepEqual(kontrollerVask("Etter forvaltningsloven § 24 utgjør beløpet 15 000 kr.", "Etter forvaltningslova § 24 er beløpet 15000 kroner."), []);
  assert.deepEqual(kontrollerVask("Se https://lovdata.no/lov/1967-02-10/§24.", "Les https://lovdata.no/lov/1967-02-10/§24."), []);
});

test("språkvasken bruker Borealis-modellen brukeren valgte når den er installert", () => {
  const modeller = [
    { name: "hf.co/NbAiLab/borealis-27b-gguf:Q4_K_M", size: 17e9 },
    { name: "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M", size: 2.5e9 },
  ];
  assert.equal(valgtBorealis(modeller, "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M")?.name, modeller[1]!.name);
  assert.equal(valgtBorealis(modeller, "hf.co/NbAiLab/borealis-12b-gguf:Q4_K_M")?.name, modeller[0]!.name, "valgt, men ikke installert");
  assert.equal(valgtBorealis(modeller)?.name, modeller[0]!.name);
});

/* ---------- Diverse ---------- */

test("Borealis-anbefalingen bruker norsk desimaltegn", () => {
  const r = anbefalBorealis({ plattform: "linux", arkitektur: "x64", gpuMinneGB: 0, appleSilicon: false, ledigDiskGB: 100, minneGB: 15.7 });
  assert.match(r.forklaring, /15,7 GB minne/);
  assert.match(r.krav, /3,3 GB nedlasting/);
  assert.doesNotMatch(`${r.forklaring} ${r.krav}`, /\d\.\d/);
});

test("epost_sok «siden» gir datoen brukeren skrev, også i norsk tid", () => {
  const s = tolkSiden("2026-11-29")!;
  assert.equal(s.lokal.getTime(), new Date(2026, 10, 29).getTime());
  // Uten WITHIN sender imapflow UTC-datoen (toISOString): det må være 29. november, ikke 28.
  assert.equal(imapSiden(s, false).toISOString().slice(0, 10), "2026-11-29");
  // Med WITHIN regnes sekunder fra tidspunktet: lokal midnatt.
  assert.equal(imapSiden(s, true).getTime(), s.lokal.getTime());
  assert.throws(() => tolkSiden("2026-02-31"), /Ugyldig dato/);
});

test("en ødelagt JSON-fil tas vare på før den overskrives", () => {
  opprettProsjekt({ navn: "Første", mappe: arbeid });
  opprettProsjekt({ navn: "Andre", mappe: arbeid });
  const fil = path.join(hjem, "prosjekter.json");
  fs.writeFileSync(fil, fs.readFileSync(fil, "utf8").replace(/\}\s*\]\s*$/, "},\n]"));
  const feil = console.error;
  const advarsler: string[] = [];
  console.error = (t: string) => advarsler.push(t);
  try {
    assert.equal(listProsjekter().length, 0);
    assert.equal(listProsjekter().length, 0, "bare én kopi per versjon av fila");
  } finally {
    console.error = feil;
  }
  assert.equal(advarsler.length, 1);
  assert.match(advarsler[0]!, /prosjekter\.json.*ugyldig JSON/);
  const kopier = fs.readdirSync(hjem).filter((f) => f.startsWith("prosjekter.json.odelagt-"));
  assert.equal(kopier.length, 1);
  assert.match(fs.readFileSync(path.join(hjem, kopier[0]!), "utf8"), /Første[\s\S]*Andre/);
  opprettProsjekt({ navn: "Nytt", mappe: arbeid });
  assert.match(fs.readFileSync(path.join(hjem, kopier[0]!), "utf8"), /Første/, "kopien er urørt");
  assert.deepEqual(lesJson(path.join(hjem, "finnes-ikke.json"), "standard"), "standard");
});

test("samtaletittelen tar med filen som er nevnt med @", () => {
  assert.equal(lagTittel("Lag referat fra", { vedlegg: ["Møter/notater-avdelingsmøte.txt"] }), "Lag referat fra notater-avdelingsmøte.txt");
  assert.equal(lagTittel("Les notater-avdelingsmøte.txt", { vedlegg: ["Møter/notater-avdelingsmøte.txt"] }), "Les notater-avdelingsmøte.txt");
  assert.equal(lagTittel("", { ferdighet: "moetereferat" }), "moetereferat");
  assert.equal(lagTittel("  "), "Ny samtale");
});
