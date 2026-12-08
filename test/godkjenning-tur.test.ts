/**
 * Godkjenninger i Leivs egen agentløkke, ende til ende mot en falsk OpenAI-kompatibel modell og en falsk Playwright MCP:
 * - «Tillat alltid i denne samtalen» virker med en gang i turen som går (og lagres i økten, ikke bare på disken).
 * - Endringer i økten mens agenten jobber (tilgang, avslåtte verktøy, tilbaketrekking av «Tillat alltid») treffer turen.
 * - Nettleserens opplasting av filer krever alltid et menneske, også med full tilgang og regelen «aldri».
 * - Planlagte kjøringer lagrer avslåtte handlinger på kjøringen (feltet `avslatt`).
 * Ingen nettverk mot ekte tjenester.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { installerTestpakke } from "./fikstur/katalogpakke.ts";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-godkjenning-"));
const hjem = path.join(rot, ".leiv");
fs.mkdirSync(hjem);
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(arbeid);
/** «Tillat alltid» på skriv_fil gjelder bare arbeidsmappen (alltidNokkelFor i src/agent/verktoy.ts). */
const SKRIV_I_ARBEID = `fil:skriv_fil@${fs.realpathSync(arbeid)}`;
/** Nøklene uten arbeidsmappen, som står etter NUL-tegnet i en lagret kommando (se `lagringsnokkel`). */
const utenAvtrykk = (nokler: string[] | undefined) => (nokler ?? []).map((n) => n.split("\u0000")[0]);
process.env.LEIV_HJEM = hjem;
process.env.LEIV_TIDSSONE = "Europe/Oslo";
process.env.OLLAMA_HOST = "127.0.0.1:9";
process.env.LEIV_INGEN_SKALLMILJO = "1";

const kallogg = path.join(rot, "nettleserkall.log");
const FALSK_PLAYWRIGHT = `
let buf = "";
const fs = require("node:fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const linje = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (linje) svar(JSON.parse(linje));
  }
});
process.stdin.on("end", () => process.exit(0));
function svar(m) {
  if (m.id === undefined) return;
  const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return ok({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "falsk-playwright", version: "0.0.1" } });
  if (m.method === "tools/list") return ok({ tools: [
    { name: "browser_snapshot", description: "Øyeblikksbilde", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
    { name: "browser_click", description: "Klikk", inputSchema: { type: "object", properties: { ref: { type: "string" } } } },
    { name: "browser_file_upload", description: "Last opp filer", inputSchema: { type: "object", properties: { paths: { type: "array", items: { type: "string" } } } } },
  ] });
  if (m.method === "tools/call") {
    fs.appendFileSync(${JSON.stringify(kallogg)}, m.params.name + " " + JSON.stringify(m.params.arguments ?? {}) + "\\n");
    const side = m.params.name === "browser_tabs" ? "- 0: (current) [Skjema](https://skjema.example/)" : "- Page URL: https://skjema.example/";
    return ok({ content: [{ type: "text", text: side }] });
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Ukjent metode" } });
}
`;
installerTestpakke(hjem, "@playwright/mcp", FALSK_PLAYWRIGHT);
const nettleserkall = () => (fs.existsSync(kallogg) ? fs.readFileSync(kallogg, "utf8").trim().split("\n").filter(Boolean) : []);

const { opprettKobling, oppdaterKobling, slettKobling, hentKoblingsverktoy, utforKoblingsverktoy, vurderGodkjenning, lukkKoblinger } = await import("../src/koblinger/index.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { hentOkt, nyOkt } = await import("../src/okter.ts");
const { kjorTur } = await import("../src/agent/lokke.ts");
const { startServer } = await import("../src/server.ts");

/* ---------- Falsk modell ---------- */

const PDF = path.join(arbeid, "soknad.pdf");
fs.writeFileSync(PDF, "%PDF-1.4 falsk");

type Kall = { navn: string; input: Record<string, unknown> };
/** Manus per oppdrag: verktøykallene i rekkefølge, ett per runde. Navn som slutter på «__x» finnes i verktøylisten. */
const MANUS: Record<string, Kall[]> = {
  "TO FILER": [
    { navn: "skriv_fil", input: { sti: "a.txt", innhold: "a" } },
    { navn: "skriv_fil", input: { sti: "b.txt", innhold: "b" } },
  ],
  TILBAKEKALL: [
    { navn: "skriv_fil", input: { sti: "c.txt", innhold: "c" } },
    { navn: "kjor_kommando", input: { kommando: "echo hei" } },
    { navn: "skriv_fil", input: { sti: "d.txt", innhold: "d" } },
  ],
  "GIT-KROK": [
    { navn: "skriv_fil", input: { sti: "githooks/pre-commit", innhold: "#!/bin/sh" } },
    { navn: "skriv_fil", input: { sti: "e.txt", innhold: "e" } },
  ],
  "KOMMANDO ls": [{ navn: "kjor_kommando", input: { kommando: "ls" } }],
  "KOMMANDO, FIL, KOMMANDO": [
    { navn: "kjor_kommando", input: { kommando: "echo leiv" } },
    { navn: "skriv_fil", input: { sti: "skript.txt", innhold: "nytt innhold" } },
    { navn: "kjor_kommando", input: { kommando: "echo leiv" } },
  ],
  "KOMMANDO id": [{ navn: "kjor_kommando", input: { kommando: "id" } }],
  OPPLASTING: [
    { navn: "__browser_file_upload", input: { paths: [PDF] } },
    { navn: "__browser_file_upload", input: { paths: [PDF] } },
  ],
};
const forespørsler: { oppdrag: string; verktoy: string[] }[] = [];

let modell: http.Server;
let modellPort = 0;
before(async () => {
  modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] };
    const verktoy = (b.tools ?? []).map((t) => t.function.name);
    // Oppdraget er den siste brukermeldingen. Antall verktøyresultater etter den sier hvor langt manuset er kommet.
    let i = b.messages.length - 1;
    let resultater = 0;
    for (; i >= 0 && b.messages[i]!.role !== "user"; i--) if (b.messages[i]!.role === "tool") resultater++;
    const oppdrag = Object.keys(MANUS).find((n) => String(b.messages[i]?.content ?? "").includes(n)) ?? "";
    forespørsler.push({ oppdrag, verktoy });
    const neste = MANUS[oppdrag]?.[resultater];
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (neste) {
      const navn = neste.navn.startsWith("__") ? (verktoy.find((v) => v.endsWith(neste.navn)) ?? neste.navn) : neste.navn;
      send({
        choices: [{ delta: { tool_calls: [{ index: 0, id: `k${resultater}`, function: { name: navn, arguments: JSON.stringify(neste.input) } }] }, finish_reason: "tool_calls" }],
      });
    } else {
      send({ choices: [{ delta: { content: "Ferdig." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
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

after(async () => {
  modell?.closeAllConnections();
  modell?.close();
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

/* ---------- Hjelpere ---------- */

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

type Leiv = Awaited<ReturnType<typeof startServer>>;
function lagApi(leiv: Leiv) {
  return async (metode: string, sti: string, kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, {
      method: metode,
      headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
    });
    return { status: r.status, data: (await r.json()) as any };
  };
}

type Godkjenningshendelse = { type: "godkjenning"; id: string; navn: string; beskrivelse: string };

/** Sender en melding og svarer på godkjenningene med `ved`. Gir alle hendelsene i turen. */
async function send(leiv: Leiv, oktId: string, tekst: string, ved: (h: Godkjenningshendelse, nr: number) => Promise<void> = async () => {}) {
  const r = await fetch(`${leiv.url}/api/okter/${oktId}/melding`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
    body: JSON.stringify({ tekst }),
  });
  assert.equal(r.status, 200);
  const hendelser: any[] = [];
  const venter: Promise<void>[] = [];
  let nr = 0;
  let buffer = "";
  const dekoder = new TextDecoder();
  for await (const del of r.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += dekoder.decode(del, { stream: true });
    let i: number;
    while ((i = buffer.indexOf("\n\n")) >= 0) {
      const blokk = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (!blokk.startsWith("data: ")) continue;
      const h = JSON.parse(blokk.slice(6));
      hendelser.push(h);
      if (h.type === "godkjenning") venter.push(ved(h, nr++));
    }
  }
  await Promise.all(venter);
  const slutt = hendelser.at(-1);
  assert.equal(slutt?.type, "ferdig", JSON.stringify(hendelser.filter((h) => h.type !== "tekst")));
  return hendelser;
}
const godkjenningerI = (hendelser: any[]) => hendelser.filter((h) => h.type === "godkjenning");

/* ---------- Tester ---------- */

test("agentløkken: svaret «alltid» fra godkjenningsbanken legges i turens økt, så neste kall ikke spør", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  const spurt: { navn: string; nokkel: string }[] = [];
  const hendelser: any[] = [];
  await kjorTur({
    okt,
    tekst: "TO FILER",
    emit: (h) => hendelser.push(h),
    signal: new AbortController().signal,
    mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
    godkjenninger: {
      vent: async (id, nokkel) => {
        spurt.push({ navn: hendelser.find((h) => h.type === "godkjenning" && h.id === id)?.navn, nokkel });
        return "alltid";
      },
    },
  });
  assert.deepEqual(spurt, [{ navn: "skriv_fil", nokkel: SKRIV_I_ARBEID }], "andre skriv_fil spør ikke");
  assert.deepEqual(okt.alltidTillatt, [SKRIV_I_ARBEID], "lagt til i økten i minnet");
  assert.deepEqual(hentOkt(okt.id)?.alltidTillatt, [SKRIV_I_ARBEID], "og lagret");
  assert.deepEqual(hendelser.filter((h) => h.type === "godkjenning_besvart").map((h) => h.godkjent), [true]);
});

test("agentløkken: kortet viser ikke «Tillat alltid» når valget ikke kan lagres (en git-krok), men for en vanlig fil", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  const hendelser: any[] = [];
  await kjorTur({
    okt,
    tekst: "GIT-KROK",
    emit: (h) => hendelser.push(h),
    signal: new AbortController().signal,
    mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
    godkjenninger: { vent: async () => "alltid" },
  });
  assert.deepEqual(
    godkjenningerI(hendelser).map((h) => [h.input.sti, h.alltid]),
    [
      ["githooks/pre-commit", false],
      ["e.txt", undefined],
    ],
  );
  assert.deepEqual(okt.alltidTillatt, [SKRIV_I_ARBEID], "bare den vanlige filen ga en nøkkel");
});

test("«Tillat alltid» virker med en gang: andre kall til samme verktøy i turen spør ikke, og valget overskrives ikke", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = lagApi(leiv);
  try {
    const okt = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const hendelser = await send(leiv, okt.id, "TO FILER", async (h) => {
      assert.equal(h.navn, "skriv_fil");
      assert.equal((await api("POST", `/godkjenning/${h.id}`, { svar: "alltid" })).status, 200);
    });
    assert.equal(godkjenningerI(hendelser).length, 1, "spør bare den første gangen");
    assert.ok(fs.existsSync(path.join(arbeid, "a.txt")) && fs.existsSync(path.join(arbeid, "b.txt")), "begge filene er skrevet");
    const resultater = hendelser.filter((h) => h.type === "verktoy_resultat");
    assert.deepEqual(resultater.map((h) => Boolean(h.feil)), [false, false]);
    assert.deepEqual(hentOkt(okt.id)?.alltidTillatt, [SKRIV_I_ARBEID], "lagret i økten på disken etter turen");
    assert.deepEqual((await api("GET", `/okter/${okt.id}`)).data.alltidTillatt, [SKRIV_I_ARBEID]);

    // Neste tur i samme samtale spør heller ikke.
    const neste = await send(leiv, okt.id, "TO FILER", async () => assert.fail("skal ikke spørre"));
    assert.equal(godkjenningerI(neste).length, 0);
  } finally {
    await leiv.stopp();
  }
});

test("«Tillat alltid» fra Claude Code (/intern/godkjenning) lagres i økten turen jobber i", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = lagApi(leiv);
  const intern = (oktId: string) =>
    fetch(`${leiv.url}/api/intern/godkjenning`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
      // Claude Code kjører kommandoer med Leivs eget kommandoverktøy gjennom MCP-serveren. Lesekommandoer som denne lagres
      // uten advarsel, andre kommandoer i kjor_kommando får kjor1: etter advarselen, og Claude Codes Bash får aldri valget.
      body: JSON.stringify({ okt: oktId, navn: "kjor_kommando", input: { kommando: "pwd; ls" } }),
    }).then((r) => r.json() as Promise<{ godkjent: boolean }>);
  try {
    const okt = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const svarFraIntern: boolean[] = [];
    const hendelser = await send(leiv, okt.id, "TO FILER", async (h, nr) => {
      if (h.navn === "kjor_kommando") {
        assert.equal((await api("POST", `/godkjenning/${h.id}`, { svar: "alltid" })).status, 200);
        return;
      }
      // Mens turen venter på brukeren: Claude Code ber om å få kjøre kommandoen (første gang spør, andre gang er det tillatt).
      svarFraIntern.push((await intern(okt.id)).godkjent);
      // «Avslå»: ingen fil endres. Valget for kommandoen står uansett (se test/tillat-alltid-kommando-og-filer.test.ts).
      assert.equal((await api("POST", `/godkjenning/${h.id}`, { svar: "nei" })).status, 200, `skriv_fil ${nr}`);
    });
    assert.deepEqual(svarFraIntern, [true, true]);
    assert.deepEqual(
      godkjenningerI(hendelser).map((h) => h.navn),
      ["skriv_fil", "kjor_kommando", "skriv_fil"],
      "kommandoen spør bare første gang, skriv_fil spør hver gang",
    );
    // «Tillat alltid» på en kommando gjelder bare den samme kommandoen.
    assert.deepEqual(utenAvtrykk(hentOkt(okt.id)?.alltidTillatt), ["kommando:pwd; ls"], "turen overskrev ikke valget");
  } finally {
    await leiv.stopp();
  }
});

test("«Tillat alltid» på en kommando slipper ikke gjennom andre kommandoer senere i samtalen", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  const spurt: string[] = [];
  const kjor = (tekst: string) =>
    kjorTur({
      okt,
      tekst,
      emit: () => {},
      signal: new AbortController().signal,
      mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
      godkjenninger: {
        vent: async (_id, nokkel) => {
          spurt.push(nokkel);
          return "alltid";
        },
      },
    });
  await kjor("KOMMANDO ls");
  await kjor("KOMMANDO ls");
  assert.deepEqual(utenAvtrykk(spurt), ["kommando:ls"], "samme kommando spør ikke igjen");
  await kjor("KOMMANDO id");
  assert.deepEqual(utenAvtrykk(spurt), ["kommando:ls", "kommando:id"], "en annen kommando må godkjennes for seg");
  assert.deepEqual(utenAvtrykk(okt.alltidTillatt), ["kommando:ls", "kommando:id"]);
});

test("«Tillat alltid» på en lesende kommando står etter at agenten har endret en fil", async () => {
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst", modellId: "testmodell" });
  okt.alltidTillatt.push(SKRIV_I_ARBEID);
  const spurt: string[] = [];
  await kjorTur({
    okt,
    tekst: "KOMMANDO, FIL, KOMMANDO",
    emit: () => {},
    signal: new AbortController().signal,
    mcpMiljo: () => ({ LEIV_URL: "", LEIV_TOKEN: "" }),
    godkjenninger: {
      vent: async (_id, nokkel) => {
        spurt.push(nokkel);
        return "alltid";
      },
    },
  });
  // Filen ble skrevet uten kort (tillatt alltid i arbeidsmappen), og kommandoen spør bare første gang.
  assert.deepEqual(utenAvtrykk(spurt), ["kommando:echo leiv"]);
  assert.equal(fs.readFileSync(path.join(arbeid, "skript.txt"), "utf8"), "nytt innhold");
});

test("endringer i økten mens agenten jobber treffer turen og overskrives ikke", async () => {
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = lagApi(leiv);
  try {
    // Full tilgang underveis: neste filendring spør ikke. Tittelen og tilgangen beholdes etter turen.
    fs.rmSync(path.join(arbeid, "b.txt"), { force: true });
    const okt = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const forste = await send(leiv, okt.id, "TO FILER", async (h) => {
      assert.equal((await api("PATCH", `/okter/${okt.id}`, { tilgang: "full", tittel: "Endret underveis" })).status, 200);
      await api("POST", `/godkjenning/${h.id}`, { svar: "ja" });
    });
    assert.equal(godkjenningerI(forste).length, 1);
    assert.ok(fs.existsSync(path.join(arbeid, "b.txt")));
    const etter = hentOkt(okt.id)!;
    assert.equal(etter.tilgang, "full");
    assert.equal(etter.tittel, "Endret underveis");

    // Verktøy slått av underveis: neste kall avslås, og modellen får ikke verktøyet i neste runde.
    fs.rmSync(path.join(arbeid, "b.txt"), { force: true });
    const okt2 = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const fra = forespørsler.length;
    const andre = await send(leiv, okt2.id, "TO FILER", async (h) => {
      await api("PATCH", `/okter/${okt2.id}`, { avslatteVerktoy: ["filer-skriv"] });
      await api("POST", `/godkjenning/${h.id}`, { svar: "ja" });
    });
    assert.equal(godkjenningerI(andre).length, 1);
    const resultater = andre.filter((h) => h.type === "verktoy_resultat");
    assert.equal(resultater.length, 2);
    assert.equal(Boolean(resultater[0].feil), false);
    assert.equal(resultater[1].feil, true);
    assert.match(resultater[1].resultat, /slått av/);
    assert.ok(!fs.existsSync(path.join(arbeid, "b.txt")));
    assert.ok(forespørsler[fra]!.verktoy.includes("skriv_fil"));
    assert.ok(!forespørsler.at(-1)!.verktoy.includes("skriv_fil"), "verktøylisten følger det som er slått av nå");
    assert.deepEqual(hentOkt(okt2.id)?.avslatteVerktoy, ["filer-skriv"]);

    // «Tillat alltid» trukket tilbake underveis: neste filendring spør igjen.
    const okt3 = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "spor-forst" })).data;
    const tredje = await send(leiv, okt3.id, "TILBAKEKALL", async (h, nr) => {
      if (nr === 1) {
        assert.equal(h.navn, "kjor_kommando");
        assert.deepEqual((await api("GET", `/okter/${okt3.id}`)).data.alltidTillatt, [SKRIV_I_ARBEID], "GET viser økten turen jobber i");
        await api("PATCH", `/okter/${okt3.id}`, { alltidTillatt: [] });
      }
      await api("POST", `/godkjenning/${h.id}`, { svar: nr === 0 ? "alltid" : "ja" });
    });
    assert.deepEqual(godkjenningerI(tredje).map((h) => h.navn), ["skriv_fil", "kjor_kommando", "skriv_fil"]);
    assert.deepEqual(hentOkt(okt3.id)?.alltidTillatt, []);
  } finally {
    await leiv.stopp();
  }
});

test("nettleseren: opplasting av filer krever alltid et menneske i Leivs egen løkke, også med full tilgang og «aldri»", async () => {
  const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome", godkjenteDomener: "skjema.example" } });
  await oppdaterKobling(k.id, { godkjenning: "aldri" });
  const leiv = await startServer({ port: await ledigPort(), planlegger: false });
  const api = lagApi(leiv);
  try {
    const [oversikt] = await hentKoblingsverktoy({ planlagt: false, avslatteVerktoy: [], koblinger: [k.id] });
    assert.equal(oversikt?.feil, undefined, oversikt?.feil);
    const finn = (navn: string) => oversikt!.verktoy.find((v) => v.originaltNavn === navn)!;
    const opplasting = finn("browser_file_upload");
    assert.equal(opplasting.kreverAlltidMenneske, true);
    assert.equal(finn("browser_click").kreverAlltidMenneske, undefined);
    assert.equal(finn("browser_snapshot").kreverAlltidMenneske, undefined);
    const kontekst = { tilgang: "full" as const, alltidTillatt: [opplasting.definisjon.navn], planlagt: false };
    const vurdering = vurderGodkjenning(opplasting, { paths: [PDF] }, kontekst);
    assert.equal(vurdering.utfall, "spor");
    assert.equal(vurdering.alltidNokkel, "", "«Tillat alltid» lagres aldri for opplasting");
    assert.equal(vurderGodkjenning(finn("browser_click"), {}, kontekst).utfall, "fri", "andre handlinger følger regelen «aldri»");
    assert.equal(opplasting.beskriv({ paths: [PDF] }), `Laste opp filen «${PDF}» til nettsiden i «${k.navn}»`);

    fs.rmSync(kallogg, { force: true });
    const side = await utforKoblingsverktoy(finn("browser_snapshot"), {}, { planlagt: false, signal: new AbortController().signal, arbeidsmappe: arbeid });
    assert.ok(!side.feil, side.innhold);
    const okt = (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "full" })).data;
    const hendelser = await send(leiv, okt.id, "OPPLASTING", async (h, nr) => {
      assert.match(h.beskrivelse, /^Laste opp filen «.*soknad\.pdf» til nettsiden/);
      await api("POST", `/godkjenning/${h.id}`, { svar: nr === 0 ? "alltid" : "nei" });
    });
    assert.equal(godkjenningerI(hendelser).length, 2, "spør hver gang, også etter «Tillat alltid»");
    const resultater = hendelser.filter((h) => h.type === "verktoy_resultat");
    assert.deepEqual(resultater.map((h) => Boolean(h.feil)), [false, true], JSON.stringify(resultater.map((h) => h.resultat)));
    assert.match(resultater[1].resultat, /avslo/);
    assert.equal(nettleserkall().filter((l) => l.startsWith("browser_file_upload")).length, 1, "bare den godkjente opplastingen ble utført");
    assert.deepEqual(hentOkt(okt.id)?.alltidTillatt, []);
  } finally {
    await leiv.stopp();
    await slettKobling(k.id);
  }
});

test("planlagt kjøring: avslåtte handlinger lagres på kjøringen (også opplasting med full tillatelse)", async () => {
  const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome" } });
  const leiv = await startServer({ port: await ledigPort() });
  const api = lagApi(leiv);
  try {
    fs.rmSync(kallogg, { force: true });
    const imorgen = new Date(Date.now() + 24 * 3600_000).toISOString();
    const ny = await api("POST", "/planlagte", {
      navn: "Søknad",
      oppdrag: "OPPLASTING",
      arbeidsmappe: arbeid,
      tidsplan: { type: "en-gang", tidspunkt: imorgen },
      tillatelser: "full",
      koblinger: [k.id],
      varsle: false,
    });
    assert.equal(ny.status, 200, JSON.stringify(ny.data));
    assert.equal((await api("POST", `/planlagte/${ny.data.id}/kjor`)).status, 200);
    let kjoring: any;
    for (let i = 0; i < 300; i++) {
      kjoring = (await api("GET", `/planlagte/${ny.data.id}/kjoringer`)).data.kjoringer[0];
      if (kjoring && kjoring.status !== "kjorer") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(kjoring.status, "ferdig", JSON.stringify(kjoring));
    assert.deepEqual(kjoring.avslatt, [`Laste opp filen «${PDF}» til nettsiden i «${k.navn}»`], "samme handling lagres én gang");
    assert.equal(nettleserkall().filter((l) => l.startsWith("browser_file_upload")).length, 0, "ingenting ble lastet opp");
    const okt = (await api("GET", `/okter/${kjoring.oktId}`)).data;
    const resultat = okt.meldinger.flatMap((m: any) => m.blokker).find((b: any) => b.type === "verktoyresultat");
    assert.equal(resultat.feil, true);
    assert.match(resultat.innhold, /laster opp filer til en nettside/);
    // Oversikten viser det også, slik at grensesnittet kan vise «1 handling avslått».
    const liste = (await api("GET", "/planlagte")).data.oppgaver.find((o: any) => o.id === ny.data.id);
    assert.equal(liste.sisteKjoring.avslatt?.length, 1, JSON.stringify(liste.sisteKjoring));
  } finally {
    await leiv.stopp();
    await slettKobling(k.id);
  }
});
