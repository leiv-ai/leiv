import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { lagMiljo } from "./fikstur/minne-hjelp.ts";

test("MCP bruker bare hvelvet gjennom den aktive samtalens godkjenning", { timeout: 60_000 }, async (t) => {
  const { rot, hjem, arbeid } = lagMiljo("mcp-apphvelv");
  t.after(() => fs.rmSync(rot, { recursive: true, force: true }));
  const { mottaApphvelv } = await import("../src/nokkelhvelv.ts");
  const { mcpTilkoblinger, opprettKobling } = await import("../src/koblinger/index.ts");
  const { epostKobling } = await import("../src/koblinger/epost.ts");
  const { nyOkt } = await import("../src/okter.ts");
  const { lagreNokkel } = await import("../src/konfig.ts");
  const { startGodkjenningstjeneste } = await import("../src/agent/interngodkjenning.ts");
  const id = randomUUID();
  fs.writeFileSync(path.join(hjem, "nokkelring.id"), id);
  fs.writeFileSync(path.join(hjem, "apphvelv.bin"), "prøve");
  mottaApphvelv(id, randomBytes(32).toString("base64"));
  const proveverdi = "Gran-" + randomUUID();
  lagreNokkel("prøve", proveverdi);
  fs.writeFileSync(path.join(arbeid, "notat.txt"), "En grønn mappe " + proveverdi);
  const lenke = "https://kalender.example/prøve.ics";
  const kalender = opprettKobling({ katalogId: "kalender-ical", godkjenning: "alltid", verdier: { navn: "Øving", lenke } });
  const epost = opprettKobling({ katalogId: "annen-epost", verdier: {
    epost: "leiv-test@example.invalid", passord: "syntetisk-passord", imapVert: "127.0.0.1", smtpVert: "127.0.0.1", imapPort: "9", smtpPort: "9",
  } });
  const nettsider = opprettKobling({ katalogId: "hent-nettsider", godkjenning: "alltid", verdier: {} });
  const annenKobling = opprettKobling({ katalogId: "brreg", verdier: {} });
  t.mock.method(mcpTilkoblinger, "verktoyMedOppsett", async (koblingId: string) => {
    assert.equal(koblingId, nettsider.id);
    return [{
      koblingId, originaltNavn: "hent", skrivebeskyttet: true, beskriv: () => "Hent nettsiden",
      definisjon: { navn: koblingId + "__hent", beskrivelse: "Hent nettsiden", skjema: { type: "object", properties: {} } },
    }];
  });
  let nettsidekall = 0;
  t.mock.method(mcpTilkoblinger, "kallMedOppsett", async (_id, _oppsett, navn, input) => {
    assert.equal(navn, "hent");
    assert.equal(input.url, "https://192.0.2.1/proeve");
    nettsidekall++;
    return { innhold: "Prøveside " + proveverdi };
  });
  let epostkall = 0;
  t.mock.method(epostKobling, "utfor", async (k, navn, input, ctx) => {
    epostkall++;
    assert.equal(k.id, epost.id);
    assert.equal(navn, "epost_send");
    assert.equal(input.emne, "Prøve");
    assert.equal(ctx.hemmelighet(`kobling:${epost.id}:passord`), "syntetisk-passord");
    return { innhold: "Godkjent prøve for e-post." };
  });
  let hentinger = 0;
  const ekteFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (adresse: string | URL | Request, valg?: RequestInit) => {
    if (String(adresse) === new URL(lenke).href || String(adresse) === lenke) {
      hentinger++;
      return Promise.resolve(new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Leiv//Prøve//NO\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTAMP:20251001T000000Z\r\nDTSTART:20251001T100000Z\r\nDTEND:20251001T110000Z\r\nSUMMARY:Prøvemøte " + proveverdi + "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n", { headers: { "content-type": "text/calendar" } }));
    }
    assert.equal(new URL(String(adresse)).hostname, "127.0.0.1");
    return ekteFetch(adresse, valg);
  });
  const okt = nyOkt({ arbeidsmappe: arbeid, tilgang: "spor-forst" });
  const signal = new AbortController().signal;
  let aktiv = true;
  let godkjent = false;
  let antallKort = 0;
  const tjeneste = await startGodkjenningstjeneste(() => aktiv ? {
    okt, arbeidsmappe: arbeid, signal, vent: async () => godkjent, emit: (h) => { if (h.type === "godkjenning") antallKort++; },
  } : undefined);
  t.after(() => tjeneste.lukk());
  const klient = new Client({ name: "leiv-prove", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["--import", import.meta.resolve("tsx"), path.join(import.meta.dirname, "../src/cli.ts"), "mcp"],
    cwd: arbeid, env: { HOME: rot, USERPROFILE: rot, LEIV_HJEM: hjem, LEIV_ARBEIDSMAPPE: arbeid, LEIV_OKT: okt.id, LEIV_URL: tjeneste.url, LEIV_TOKEN: tjeneste.token, LEIV_VILKAR: "godtatt" },
  });
  await klient.connect(transport);
  t.after(() => klient.close());
  const kall = async (name: string, args: Record<string, unknown>) => {
    const svar = await klient.callTool({ name, arguments: args });
    const innhold = svar.content[0];
    assert.equal(innhold?.type, "text");
    return { tekst: innhold.text, feil: svar.isError === true };
  };
  const notat = await kall("les_fil", { sti: "notat.txt" });
  assert.equal(notat.feil, false);
  assert.match(notat.tekst, /En grønn mappe \[skjult: lagret nøkkel\]/);
  const lesKalender = () => kall(kalender.id + "__les_kalender", { fra: "2025-10-01", til: "2025-10-02" });
  assert.equal((await lesKalender()).feil, true);
  const sendEpost = () => kall(epost.id + "__epost_send", { til: "proeve@example.invalid", emne: "Prøve", tekst: "Prøve" });
  assert.equal((await sendEpost()).feil, true);
  assert.equal(epostkall, 0);
  assert.equal(antallKort, 2);
  assert.equal(hentinger, 0);
  godkjent = true;
  const svar = await lesKalender();
  assert.equal(svar.feil, false, svar.tekst);
  assert.match(svar.tekst, /Prøvemøte \[skjult: lagret nøkkel\]/);
  assert.equal(hentinger, 1);
  assert.deepEqual(await sendEpost(), { tekst: "Godkjent prøve for e-post.", feil: false });
  assert.equal(epostkall, 1);
  okt.avslatteVerktoy = ["kobling:" + kalender.id];
  assert.equal((await lesKalender()).feil, true);
  assert.equal(antallKort, 4);
  const verktoy = (await klient.listTools()).tools.map(v => v.name);
  assert.ok(verktoy.includes(nettsider.id + "__hent"));
  assert.ok(verktoy.includes(epost.id + "__epost_send"));
  assert.ok(!verktoy.includes(kalender.id + "__les_kalender"));
  assert.ok(!verktoy.some(n => n.startsWith(annenKobling.id + "__")));
  assert.equal((await kall(annenKobling.id + "__hent", {})).feil, true);
  const hentSide = () => kall(nettsider.id + "__hent", { url: "https://192.0.2.1/proeve" });
  godkjent = false;
  assert.equal((await hentSide()).feil, true);
  assert.equal(nettsidekall, 0);
  godkjent = true;
  const side = await hentSide();
  assert.equal(side.feil, false, side.tekst);
  assert.match(side.tekst, /Prøveside \[skjult: lagret nøkkel\]/);
  assert.equal(nettsidekall, 1);
  assert.equal(antallKort, 6);
  const annen = await fetch(tjeneste.url + "/api/intern/sladd", {
    method: "POST", headers: { "x-leiv-token": tjeneste.token }, body: JSON.stringify({ okt: randomUUID(), tekst: proveverdi }),
  });
  assert.equal(annen.status, 403);
  assert.ok(!(await annen.text()).includes(proveverdi));
  aktiv = false;
  const avsluttet = await kall("les_fil", { sti: "notat.txt" });
  assert.equal(avsluttet.feil, true);
  assert.ok(!avsluttet.tekst.includes("grønn mappe") && !avsluttet.tekst.includes(proveverdi));
});
