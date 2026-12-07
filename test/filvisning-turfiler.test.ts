/**
 * Filene som ble laget eller endret i en tur: nye og endrede filer, utelatte
 * navn, LaTeX-hjelpefiler, sperrede filer, grensen på 50 og et ufullstendig stillbilde. Til slutt en ekte tur mot en falsk
 * OpenAI-kompatibel modell: listen lagres på riktig svar, og hendelsen «filer» kommer rett før «ferdig» (og før «feil»).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-filvisning-turfiler-")));
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.LEIV_RASTRERING = "av";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;
fs.mkdirSync(process.env.LEIV_HJEM, { mode: 0o700 });

const { taStillbilde, turfiler, utelattNavn, MAKS_TURFILER } = await import("../src/filvisning/turfiler.ts");
const { oppdaterKonfig } = await import("../src/konfig.ts");
const { hentOkt } = await import("../src/okter.ts");
const { startServer } = await import("../src/server.ts");

const skriv = (mappe: string, rel: string, innhold = "x", mtime?: number) => {
  const fil = path.join(mappe, rel);
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  fs.writeFileSync(fil, innhold);
  if (mtime !== undefined) fs.utimesSync(fil, new Date(mtime), new Date(mtime));
};

test("utelatte navn: skjulte, midlertidige, bufre og LaTeX-hjelpefiler", () => {
  for (const navn of [".DS_Store", ".env", "x.pyc", "~$rapport.docx", "a.tmp", "b.swp", "notat.md~", "main.aux", "main.bbl", "main.blg", "main.fls", "main.fdb_latexmk", "main.out", "main.synctex.gz", "main.toc", "main.nav", "main.snm", "main.vrb"]) {
    assert.ok(utelattNavn(navn), navn);
  }
  for (const navn of ["main.tex", "main.pdf", "figur.png", "lag_figurer.py", "logg.log", "data.csv"]) assert.ok(!utelattNavn(navn), navn);
});

test("nye og endrede filer, uten utelatte mapper og sperrede filer", async () => {
  const m = path.join(rot, "enhet");
  const gammel = Date.now() - 3_600_000;
  skriv(m, "uendret.txt", "a", gammel);
  skriv(m, "endres.py", "print(1)", gammel);
  skriv(m, "main.tex", "\\documentclass{article}", gammel);
  const for_ = await taStillbilde(m);
  assert.equal(for_.fullstendig, true);
  assert.deepEqual([...for_.filer.keys()].sort(), ["endres.py", "main.tex", "uendret.txt"]);
  const turStart = Date.now();
  skriv(m, "endres.py", "print(2) # lengre");
  skriv(m, "figurer/fig_baner.png", "png");
  skriv(m, "main.pdf", "%PDF");
  skriv(m, "main.aux", "aux");
  skriv(m, "main.log", "logg fra LaTeX");
  skriv(m, "kjoring.log", "en logg uten .tex");
  skriv(m, "__pycache__/endres.cpython-312.pyc", "pyc");
  skriv(m, "node_modules/pakke/index.js", "js");
  skriv(m, ".skjult/fil.txt", "x");
  skriv(m, ".ipynb_checkpoints/a.ipynb", "{}");
  skriv(m, "~$rapport.docx", "las");
  skriv(m, ".env", "HEMMELIG=1");
  skriv(m, "server.pem", "pem");
  skriv(m, "nokler/id_rsa", "rsa");
  const etter = await taStillbilde(m);
  const { filer, flere } = turfiler(for_, etter, turStart);
  assert.equal(flere, 0);
  assert.deepEqual(filer.map((f) => `${f.sti}:${f.status}`).sort(), ["endres.py:endret", "figurer/fig_baner.png:ny", "kjoring.log:ny", "main.pdf:ny"]);
  const fig = filer.find((f) => f.sti === "figurer/fig_baner.png")!;
  assert.equal(fig.navn, "fig_baner.png");
  assert.equal(fig.storrelse, 3);
  assert.match(fig.endret, /^\d{4}-\d{2}-\d{2}T/);
});

test("nyeste først, høyst 50, og «flere» er antallet som ble kuttet", async () => {
  const m = path.join(rot, "mange");
  fs.mkdirSync(m);
  const for_ = await taStillbilde(m);
  const turStart = Date.now();
  for (let i = 0; i < 60; i++) skriv(m, `fil${String(i).padStart(2, "0")}.txt`, "x", turStart + i * 1000);
  const { filer, flere } = turfiler(for_, await taStillbilde(m), turStart);
  assert.equal(MAKS_TURFILER, 50);
  assert.equal(filer.length, 50);
  assert.equal(flere, 10);
  assert.equal(filer[0]!.navn, "fil59.txt");
  assert.equal(filer[49]!.navn, "fil10.txt");
});

test("ufullstendig stillbilde: bare filer endret etter at turen startet", async () => {
  const m = path.join(rot, "ufullstendig");
  const gammel = Date.now() - 3_600_000;
  for (let i = 0; i < 10; i++) skriv(m, `gammel${i}.txt`, "x", gammel);
  const for_ = await taStillbilde(m, { dybde: 8, filer: 3, ms: 2000 });
  assert.equal(for_.fullstendig, false);
  assert.equal(for_.filer.size, 3);
  const turStart = Date.now();
  skriv(m, "ny.txt", "ny");
  const { filer } = turfiler(for_, await taStillbilde(m), turStart);
  assert.deepEqual(filer.map((f) => f.sti), ["ny.txt"], "de gamle filene som ikke kom med i stillbildet, regnes ikke som nye");
  // Dybden: mapper dypere enn grensen gjør også stillbildet ufullstendig.
  skriv(m, "a/b/c/d.txt");
  assert.equal((await taStillbilde(m, { dybde: 2, filer: 100, ms: 2000 })).fullstendig, false);
});

test("arbeidsmappen er hjemmemappen: Leivs datamappe og .ssh tas aldri med", async () => {
  fs.mkdirSync(path.join(rot, ".ssh"), { recursive: true });
  const for_ = await taStillbilde(rot);
  const turStart = Date.now();
  skriv(rot, ".leiv/okter/hemmelig.json", "{}");
  skriv(rot, ".ssh/id_ed25519", "nøkkel");
  skriv(rot, "Leiv/svar.md", "# Svar");
  const { filer } = turfiler(for_, await taStillbilde(rot), turStart);
  assert.deepEqual(filer.map((f) => f.sti), ["Leiv/svar.md"]);
});

/* ---------- En ekte tur ---------- */

const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(arbeid);
skriv(arbeid, "lag_figurer.py", "print('gammel')", Date.now() - 3_600_000);

/** Manus per oppdrag: verktøykallene i rekkefølge. «FEIL» gir 500 fra modellen etter kallene. */
const MANUS: Record<string, { navn: string; input: Record<string, unknown> }[]> = {
  FIGURER: [
    { navn: "skriv_fil", input: { sti: "lag_figurer.py", innhold: "print('ny')\n" } },
    { navn: "kjor_kommando", input: { kommando: "mkdir -p figurer && printf png > figurer/fig_baner.png && printf pyc > x.pyc" } },
  ],
  FEIL: [{ navn: "skriv_fil", input: { sti: "halvferdig.md", innhold: "# Halvferdig\n" } }],
  INGENTING: [],
};

let modell: http.Server;
before(async () => {
  modell = http.createServer(async (req, res) => {
    let kropp = "";
    for await (const d of req) kropp += d;
    if (req.url?.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "testmodell" }] }));
    const b = JSON.parse(kropp) as { messages: { role: string; content: string }[] };
    let i = b.messages.length - 1;
    let resultater = 0;
    for (; i >= 0 && b.messages[i]!.role !== "user"; i--) if (b.messages[i]!.role === "tool") resultater++;
    const oppdrag = Object.keys(MANUS).find((n) => String(b.messages[i]?.content ?? "").includes(n)) ?? "";
    const neste = MANUS[oppdrag]?.[resultater];
    if (!neste && oppdrag === "FEIL") {
      res.writeHead(500, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { message: "Modellen falt ut" } }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (neste) {
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `k${resultater}`, function: { name: neste.navn, arguments: JSON.stringify(neste.input) } }] }, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ delta: { content: "Ferdig. Se [figuren](figurer/fig_baner.png)." } }] });
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => modell.listen(0, "127.0.0.1", () => r()));
  const port = (modell.address() as net.AddressInfo).port;
  oppdaterKonfig((k) => {
    k.oppsettFullfort = true;
    k.modeller = [{ id: "testmodell", navn: "Testmodell", type: "openai-kompatibel", modell: "testmodell", baseUrl: `http://127.0.0.1:${port}/v1` }];
    k.standardModell = "testmodell";
    k.arbeidsmappe = arbeid;
  });
});

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  leiv = await startServer({ port, planlegger: false });
});
after(async () => {
  await leiv?.stopp();
  modell?.closeAllConnections();
  modell?.close();
  fs.rmSync(rot, { recursive: true, force: true });
});

async function api(metode: string, sti: string, kropp?: unknown) {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { "content-type": "application/json", "x-leiv-token": leiv.token },
    body: kropp === undefined ? undefined : JSON.stringify(kropp),
  });
  return r;
}

async function tur(oktId: string, tekst: string): Promise<any[]> {
  const r = await api("POST", `/okter/${oktId}/melding`, { tekst });
  assert.equal(r.status, 200);
  const hendelser: any[] = [];
  let buffer = "";
  const dekoder = new TextDecoder();
  for await (const del of r.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += dekoder.decode(del, { stream: true });
    let i: number;
    while ((i = buffer.indexOf("\n\n")) >= 0) {
      const blokk = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (blokk.startsWith("data: ")) hendelser.push(JSON.parse(blokk.slice(6)));
    }
  }
  return hendelser;
}

test("en tur med et skript: listen lagres på svaret, og «filer» kommer rett før «ferdig»", async () => {
  const okt = (await (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "full" })).json()) as { id: string };
  const hendelser = await tur(okt.id, "Lag FIGURER");
  const typer = hendelser.map((h) => h.type);
  assert.deepEqual(typer.slice(-2), ["filer", "ferdig"], typer.join(", "));
  const filer = hendelser.at(-2)!;
  assert.deepEqual(filer.filer.map((f: { sti: string; status: string }) => `${f.sti}:${f.status}`).sort(), process.platform === "darwin" ? ["figurer/fig_baner.png:ny", "lag_figurer.py:endret"] : ["lag_figurer.py:endret"]);
  assert.equal(filer.flere, undefined);
  const lagret = hentOkt(okt.id)!;
  const svar = lagret.meldinger.filter((m) => m.rolle === "assistent");
  assert.equal(svar.length, 3, "to svar med verktøykall og sluttsvaret");
  assert.deepEqual(svar.at(-1)!.filer, filer.filer, "lagret på sluttsvaret");
  assert.ok(svar.slice(0, -1).every((m) => m.filer === undefined));
  assert.ok(lagret.meldinger.filter((m) => m.rolle === "bruker").every((m) => m.filer === undefined));
});

test("en tur uten nye filer gir ingen hendelse, og en tur som feiler sender «filer» før «feil»", async () => {
  const okt = (await (await api("POST", "/okter", { arbeidsmappe: arbeid, tilgang: "full" })).json()) as { id: string };
  const ingen = await tur(okt.id, "Gjør INGENTING");
  assert.ok(!ingen.some((h) => h.type === "filer"));
  assert.equal(ingen.at(-1)!.type, "ferdig");
  const feil = await tur(okt.id, "Dette gir FEIL");
  const typer = feil.map((h) => h.type);
  assert.deepEqual(typer.slice(-2), ["filer", "feil"], typer.join(", "));
  assert.deepEqual(feil.at(-2)!.filer.map((f: { sti: string }) => f.sti), ["halvferdig.md"]);
  // Svaret med verktøykallet i den mislykkede turen har listen.
  const lagret = hentOkt(okt.id)!;
  assert.deepEqual(lagret.meldinger.at(-2)?.filer?.map((f) => f.sti), ["halvferdig.md"]);
});
