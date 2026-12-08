/**
 * Modellvalget når ingen ser hvilken modell som brukes, og når en modell er fjernet fra oppsettet:
 * - «Standard» i en planlagt oppgave er standardmodellen slik den er lagret. En lokal standard som ikke svarer, får ingen reservemodell.
 * - En planlagt oppgave eller samtale med en modell som er fjernet, går ikke til en annen modell i stedet. En samtale
 *   med en ukjent modell regnes som lokal ved bytte, så samtalen så langt blir på maskinen.
 * Mot falske OpenAI-tjenester på 127.0.0.1. Ollama svarer ikke (127.0.0.1:9).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { lagTesthjem } from "./fixtures/agenter/hjelp.ts";

const h = lagTesthjem("modellvalg");
process.env.SKY_NOKKEL = "sk-test";

/** En falsk OpenAI-tjeneste som husker hver forespørsel og svarer «Ferdig.». */
async function falskTjeneste() {
  let vedNeste: (() => Promise<void>) | undefined;
  const mottatt: string[] = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", async () => {
      mottatt.push(b);
      if (vedNeste) {
        const vent = vedNeste;
        vedNeste = undefined;
        await vent();
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Ferdig." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const holdNesteSvar = () => {
    const mottak = Promise.withResolvers<void>();
    const svar = Promise.withResolvers<void>();
    vedNeste = () => { mottak.resolve(); return svar.promise; };
    return { mottatt: mottak.promise, svar: svar.resolve };
  };
  return { mottatt, holdNesteSvar, url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/v1`, server };
}
const sky = await falskTjeneste();
const lokal = await falskTjeneste();
after(() => {
  sky.server.close();
  lokal.server.close();
});

const BOREALIS = { id: "borealis", navn: "NB Borealis", type: "ollama" as const, modell: "borealis:27b", baseUrl: "http://127.0.0.1:9" };
const SKY = { id: "sky", navn: "Skymodell", type: "openai" as const, modell: "gpt-x", baseUrl: sky.url, apiNokkelEnv: "SKY_NOKKEL" };
const LOKAL_LM = { id: "lm", navn: "LM Studio", type: "openai-kompatibel" as const, modell: "m", baseUrl: lokal.url };
const MERKE = "TAUSHETSBELAGT-MERKE-7";
fs.writeFileSync(path.join(h.arbeid, "notat.txt"), `Saksopplysninger ${MERKE}\n`);

const { oppdaterKonfig, lesKonfig, finnModell } = await import("../src/konfig.ts");
const { standardUtenTilsyn, virkendeStandard } = await import("../src/agenter/tilgjengelighet.ts");
const { grunnlagForModellbytte } = await import("../src/modelladresse.ts");
const { personvernVedBytte } = await import("../src/agent/modellbytte.ts");
const { nyOkt, lagreOkt, hentOkt } = await import("../src/okter.ts");
const { startServer } = await import("../src/server.ts");

function oppsett(modeller: (typeof BOREALIS | typeof SKY | typeof LOKAL_LM)[], standardModell: string) {
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.arbeidsmappe = h.arbeid;
    k.modeller = modeller;
    k.standardModell = standardModell;
  });
  sky.mottatt.length = 0;
  lokal.mottatt.length = 0;
}

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

async function medServer(fn: (api: (metode: string, sti: string, kropp?: unknown) => Promise<{ status: number; data: any }>) => Promise<void>) {
  const leiv = await startServer({ port: await ledigPort(), planlegger: true });
  const api = async (metode: string, sti: string, kropp?: unknown) => {
    const r = await fetch(`${leiv.url}/api${sti}`, {
      method: metode,
      headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
      ...(kropp ? { body: JSON.stringify(kropp) } : {}),
    });
    const tekst = await r.text();
    return { status: r.status, data: r.headers.get("content-type")?.includes("application/json") ? JSON.parse(tekst) : tekst };
  };
  try {
    await fn(api);
  } finally {
    await leiv.stopp();
  }
}

/** Oppretter en planlagt oppgave, kjører den nå og venter til kjøringen er ferdig eller feilet. */
async function kjorPlanlagt(api: Parameters<Parameters<typeof medServer>[0]>[0], modellId?: string, forKjoring?: () => Promise<void>) {
  const o = await api("POST", "/planlagte", {
    navn: "Ukeoversikt",
    oppdrag: "Les notat.txt og oppsummer.",
    arbeidsmappe: h.arbeid,
    tidsplan: { type: "ukentlig", klokkeslett: "08:00", dager: [1] },
    tillatelser: "les",
    ...(modellId ? { modellId } : {}),
  });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  await forKjoring?.();
  assert.equal((await api("POST", `/planlagte/${o.data.id}/kjor`)).status, 200);
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const k = (await api("GET", `/planlagte/${o.data.id}/kjoringer`)).data.kjoringer[0];
    if (k && k.status !== "kjorer") return k;
  }
  throw new Error("Kjøringen ble ikke ferdig.");
}

test("en tidligere lokal nettverksmodell bevarer valget og samtalens historikk ved oppgradering", async () => {
  const gammel = { ...LOKAL_LM, baseUrl: "http://arbeidsmodell.lan/v1" };
  oppsett([gammel, SKY], gammel.id);
  assert.equal(await virkendeStandard(lesKonfig()), undefined);
  assert.match((await standardUtenTilsyn(lesKonfig())).feil ?? "", /HTTPS/);
  const okt = nyOkt({ arbeidsmappe: h.arbeid, modellId: gammel.id, tilgang: "spor-forst" });
  okt.meldinger = [{ rolle: "bruker", tid: new Date().toISOString(), blokker: [{ type: "tekst", tekst: "Tidligere samtale" }] }];
  personvernVedBytte(okt, gammel, SKY);
  assert.equal(okt.lokalTil, okt.meldinger[0]!.tid);
  assert.equal(sky.mottatt.length, 0);
});

test("planlagt oppgave med lokal standard kjører ikke hos en skymodell når Ollama ikke svarer", async () => {
  oppsett([BOREALIS, SKY], "borealis");
  await medServer(async (api) => {
    const k = await kjorPlanlagt(api);
    assert.equal(k.status, "feil");
    assert.match(k.feil, /^Ollama kjører ikke\. Oppgaven ble ikke kjørt\./);
    assert.equal(sky.mottatt.length, 0, "skymodellen fikk ingenting");
  });
});

test("planlagt oppgave venter på den valgte lokale modellen selv når andre modeller er tilgjengelige", async () => {
  oppsett([BOREALIS, SKY, LOKAL_LM], "borealis");
  await medServer(async (api) => {
    const k = await kjorPlanlagt(api);
    assert.equal(k.status, "feil");
    assert.match(k.feil, /^Ollama kjører ikke\. Oppgaven ble ikke kjørt\./);
    assert.equal(sky.mottatt.length, 0);
    assert.equal(lokal.mottatt.length, 0);
  });
});

test("planlagt oppgave med en modell som er fjernet, feiler og går ikke til en annen modell", async () => {
  oppsett([BOREALIS, SKY], "sky");
  await medServer(async (api) => {
    const k = await kjorPlanlagt(api, "borealis", async () => {
      assert.equal((await api("DELETE", "/modeller/borealis")).status, 200);
    });
    assert.equal(k.status, "feil");
    assert.match(k.feil, /^Modellen finnes ikke lenger\./);
    assert.equal(sky.mottatt.length, 0, "skymodellen fikk ingenting");
  });
});

test("planlagt oppgave stopper når den lokale standardmodellen fjernes", async () => {
  oppsett([BOREALIS, SKY, LOKAL_LM], "borealis");
  await medServer(async (api) => {
    const k = await kjorPlanlagt(api, undefined, async () => {
      assert.equal((await api("DELETE", "/modeller/borealis")).status, 200);
      const ny = await api("POST", "/modeller", { navn: "Lokal reserve", type: "openai-kompatibel", baseUrl: lokal.url });
      assert.equal(ny.status, 200);
      assert.equal(ny.data.standardModell, "borealis");
    });
    assert.equal(k.status, "feil");
    assert.match(k.feil, /^Modellen finnes ikke lenger\./);
    assert.equal(sky.mottatt.length, 0);
    assert.equal(lokal.mottatt.length, 0);
  });
});

test("ny samtale beholder den lokale standardmodellen når Ollama ikke svarer", async () => {
  oppsett([SKY, BOREALIS, LOKAL_LM], "borealis");
  await medServer(async (api) => {
    const ny = await api("POST", "/okter", {});
    assert.equal(ny.status, 200);
    assert.equal(ny.data.modellId, "borealis");
    const tur = await api("POST", `/okter/${ny.data.id}/melding`, { tekst: "Skriv et kort brev." });
    assert.match(tur.data, /Ollama svarer ikke/);
    assert.equal(hentOkt(ny.data.id)?.modellId, "borealis");
    assert.equal(sky.mottatt.length, 0);
    assert.equal(lokal.mottatt.length, 0);
  });
});

test("samtale med en lokal modell som er fjernet: samtalen så langt blir på maskinen ved neste melding til en skymodell", async () => {
  oppsett([SKY], "sky");
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "lokal-qwen" });
  const t = (s: number) => new Date(Date.now() - 60_000 + s * 1000).toISOString();
  okt.meldinger = [
    { rolle: "bruker", blokker: [{ type: "tekst", tekst: `Lokal samtale: ${MERKE}` }], tid: t(1) },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Notert." }], modellId: "lokal-qwen", tid: t(2) },
  ];
  lagreOkt(okt);
  await medServer(async (api) => {
    const sti = `/okter/${okt.id}`;
    const tur = await api("POST", `${sti}/melding`, { tekst: "Skriv et kort brev." });
    assert.match(tur.data, /Modellen finnes ikke lenger/);
    const tomtValg = await api("PATCH", sti, { modellId: "" });
    assert.equal(tomtValg.status, 400);
    assert.equal(hentOkt(okt.id)?.modellId, "lokal-qwen");
    assert.equal(sky.mottatt.length, 0);
    const bytte = await api("PATCH", sti, { modellId: "sky", samtalen: "behold" });
    assert.equal(bytte.status, 200);
    assert.equal(bytte.data.bytte?.kontekst, "lokal");
    await api("POST", `${sti}/melding`, { tekst: "Skriv et kort brev." });
  });
  assert.ok(hentOkt(okt.id)?.lokalTil, "samtalen så langt er merket som lokal");
  assert.ok(sky.mottatt.length > 0);
  assert.ok(!sky.mottatt.some((b) => b.includes(MERKE)), "skymodellen fikk ikke den lokale historikken");
});

test("brukeren kan velge å ta med samtalen ved skybytte fra en fjernet modell", async () => {
  oppsett([SKY], "sky");
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "fjernet" });
  okt.meldinger = [
    { rolle: "bruker", blokker: [{ type: "tekst", tekst: MERKE }], tid: new Date(Date.now() - 2000).toISOString() },
    { rolle: "assistent", blokker: [{ type: "tekst", tekst: "Notert." }], tid: new Date(Date.now() - 1000).toISOString() },
  ];
  lagreOkt(okt);
  await medServer(async (api) => {
    const sti = `/okter/${okt.id}`;
    assert.equal((await api("PATCH", sti, { modellId: "sky", samtalen: "send" })).status, 200);
    await api("POST", `${sti}/melding`, { tekst: "Skriv et kort brev." });
    assert.ok(sky.mottatt.some((melding) => melding.includes(MERKE)));
  });
});

test("finnModell gir ingen modell for en id som ikke finnes, og en ukjent modell regnes som lokal ved bytte", () => {
  oppsett([SKY, BOREALIS], "sky");
  const k = lesKonfig();
  assert.equal(finnModell(k, "fjernet"), undefined);
  assert.equal(finnModell(k)?.id, "sky", "uten id: standardmodellen");
  assert.equal(finnModell({ ...k, standardModell: "fjernet" }), undefined);
  const okt = nyOkt({ arbeidsmappe: h.arbeid, tilgang: "spor-forst", modellId: "fjernet" });
  okt.meldinger = [{ rolle: "bruker", blokker: [{ type: "tekst", tekst: "Hei" }], tid: new Date().toISOString() }];
  personvernVedBytte(okt, undefined, SKY);
  assert.equal(okt.lokalTil, okt.meldinger[0]!.tid);
});

test("standard uten tilsyn: en skymodell som ikke virker, byttes ikke med en annen skyleverandør", async () => {
  const annenSky = { ...SKY, id: "sky2", navn: "Annen sky", apiNokkelEnv: "SKY_NOKKEL" };
  oppsett([{ ...SKY, apiNokkelEnv: "MANGLER_NOKKEL" }, annenSky], "sky");
  assert.deepEqual(await standardUtenTilsyn(lesKonfig()), { modellId: "sky" });
});

test("et modellbytte venter på hele det lokale svaret før brukeren velger hvilke meldinger som følger med", { timeout: 20_000 }, async () => {
  oppsett([LOKAL_LM, SKY], LOKAL_LM.id);
  await medServer(async (api) => {
    const ny = await api("POST", "/okter", { tittel: "Lokal prøve", tilgang: "spor-forst" });
    const sti = `/okter/${ny.data.id}`;
    const gammeltSamtykke = grunnlagForModellbytte(ny.data);
    const vent = lokal.holdNesteSvar();
    const tur = api("POST", `${sti}/melding`, { tekst: "Lokalt utkast til en handleliste." });
    const utlop = Promise.withResolvers<never>();
    const frist = setTimeout(() => utlop.reject(new Error("Den lokale prøvetjenesten mottok ingen melding.")), 15_000);
    try {
      await Promise.race([vent.mottatt, utlop.promise, tur.then(() => { throw Error("Den lokale meldingen skulle fortsatt pågå."); })]);
      for (const samtalen of ["send", "behold"]) {
        const bytte = await api("PATCH", sti, { modellId: SKY.id, samtalen, tittel: "Annet navn", tilgang: "full", ultra: true });
        assert.equal(bytte.status, 409);
        assert.match(bytte.data.feil, /lokale modellen er ferdig/);
      }
      const underveis = (await api("GET", sti)).data;
      assert.equal(underveis.aktiv, true);
      assert.equal(underveis.modellId, LOKAL_LM.id);
      assert.equal(underveis.tilgang, "spor-forst");
      assert.notEqual(underveis.tittel, "Annet navn");
      assert.equal(underveis.lokalTil, undefined);
      assert.equal(sky.mottatt.length, 0);
    } finally {
      clearTimeout(frist);
      vent.svar();
      await tur;
    }
    const utdatert = await api("PATCH", sti, { modellId: SKY.id, samtalen: "send", samtykkegrunnlag: gammeltSamtykke });
    assert.equal(utdatert.status, 409);
    const ferdig = (await api("GET", sti)).data;
    assert.equal(ferdig.modellId, LOKAL_LM.id);
    const bytte = await api("PATCH", sti, { modellId: SKY.id, samtalen: "behold", samtykkegrunnlag: grunnlagForModellbytte(ferdig) });
    assert.equal(bytte.status, 200);
    assert.ok(bytte.data.meldinger.some((m: { rolle: string }) => m.rolle === "assistent"));
    assert.equal(bytte.data.lokalTil, bytte.data.meldinger.at(-1).tid);
    const annenFane = await api("PATCH", sti, { modellId: SKY.id, samtalen: "send", samtykkegrunnlag: gammeltSamtykke });
    assert.equal(annenFane.status, 409);
    await api("POST", `${sti}/melding`, { tekst: "En ny oppgave." });
    assert.ok(sky.mottatt.some((b) => b.includes("En ny oppgave.")));
    assert.ok(!sky.mottatt.some((b) => b.includes("Lokalt utkast") || b.includes("Ferdig.")));
  });
});
