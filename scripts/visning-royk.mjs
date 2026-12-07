// Røyktesten for visningsrammen i en ekte Chromium. Starter en ekte Leiv-server
// (fra kildene, med tsx) i et eget hjem, og en enkel side på Leivs opprinnelse som lager rammene slik grensesnittet gjør:
// <iframe sandbox="allow-scripts"> fra visningstjeneren, håndtrykket «leiv-kanal», og porten i Workeren
// (ui/src/visning/ramme.worker.ts). Ingen andre porter enn Leivs egne åpnes.
//
//   node --import tsx scripts/visning-royk.mjs [--port 5001] [--hjem <mappe>] [--chrome /usr/bin/google-chrome] [--ut <mappe>]
//
// Tilfellene:
//  1. Angrepssiden som HTML-kort: ingen forespørsler ut av Leiv, ingen kall til API-et, ingen vertsoppslag i NetLog.
//  2. Rammen er i en annen prosess enn Leiv (Target.getTargets).
//  3. while(true) og minnebombe: Leiv svarer (største forsinkelse under 300 ms), og Workeren stopper rammen.
//  4. Flom (20 × 20 MB gjennom porten og til window): største forsinkelse i Leiv under 300 ms.
//  5. Selvnavigering og meta refresh: ingen forespørsel.
//  6. Fokus: rammen kaller focus() mens brukeren skriver i Leiv, og teksten havner i Leivs felt.
//  7. BNP-figuren: menyen bytter til «Årlig vekst (%)», verktøytipset viser «2 933,0», eksport til PNG, SVG og CSV.
//  8. Figur med data.url lagret direkte: «feil» fra rammen, og ingen forespørsel.
// Skriver rapport.json i utmappen og avslutter med kode 1 når et tilfelle feiler.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (navn, standard) => {
  const i = process.argv.indexOf(`--${navn}`);
  return i >= 0 ? process.argv[i + 1] : standard;
};
const PORT = Number(arg("port", "5001"));
const CHROME = arg("chrome", "/usr/bin/google-chrome");
const HJEM = path.resolve(arg("hjem", fs.mkdtempSync(path.join(os.tmpdir(), "leiv-visning-royk-"))));
const UT = path.resolve(arg("ut", path.join(HJEM, "rapport")));
const LEKK = "lekk.example.com";

fs.rmSync(HJEM, { recursive: true, force: true });
fs.mkdirSync(path.join(HJEM, ".leiv"), { recursive: true, mode: 0o700 });
fs.mkdirSync(UT, { recursive: true });
const arbeid = path.join(HJEM, "arbeid");
const ui = path.join(HJEM, "ui");
fs.mkdirSync(path.join(arbeid, "data"), { recursive: true });
fs.mkdirSync(ui, { recursive: true });
process.env.HOME = HJEM;
process.env.USERPROFILE = HJEM;
process.env.LEIV_HJEM = path.join(HJEM, ".leiv");
process.env.LEIV_UI = ui;
process.env.LEIV_INGEN_SKALLMILJO = "1";
process.env.OLLAMA_HOST = "127.0.0.1:9";
delete process.env.LEIV_SKRIVEBORD;

/* ---------- Testsiden på Leivs opprinnelse ---------- */
const esbuild = await import("esbuild");
await esbuild.build({
  entryPoints: [path.join(REPO, "ui", "src", "visning", "ramme.worker.ts")],
  bundle: true,
  format: "iife",
  target: "chrome120",
  outfile: path.join(ui, "ramme.worker.js"),
  logLevel: "error",
});
fs.writeFileSync(
  path.join(ui, "index.html"),
  `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>Leiv røyk</title><script src="/test.js"></script></head>` +
    `<body><input id="skriv" style="width:400px"><div id="rammer"></div></body></html>`,
);
fs.writeFileSync(
  path.join(ui, "test.js"),
  `"use strict";
const okt = new URLSearchParams(location.hash.slice(1)).get("okt");
history.replaceState(null, "", "/");
window.hendelser = [];
const rammer = new Map();
let worker = new Worker("/ramme.worker.js");
worker.onmessage = (e) => {
  const m = e.data;
  window.hendelser.push(m);
  if (m.type === "stopp") { rammer.get(m.id)?.remove(); rammer.delete(m.id); }
};
let n = 0;
window.lagRamme = (src, tittel) => {
  const id = "r" + ++n;
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts");
  f.setAttribute("referrerpolicy", "no-referrer");
  f.title = tittel || "Figur";
  f.dataset.rammeId = id;
  f.style.cssText = "width:640px;height:420px;border:1px solid #e1e5ec;display:block";
  // Som Visningsramme.tsx: kommer ikke load innen 10 s (et skript som henger før siden er lest), stoppes rammen.
  const frist = setTimeout(() => { window.hendelser.push({ id, type: "stopp", grunn: "svarer-ikke", uten: "load" }); f.remove(); rammer.delete(id); }, 10000);
  f.addEventListener("load", () => {
    clearTimeout(frist);
    const k = new MessageChannel();
    worker.postMessage({ type: "ny", id, port: k.port1 }, [k.port1]);
    f.contentWindow.postMessage("leiv-kanal", "*", [k.port2]);
  });
  f.src = src;
  document.getElementById("rammer").append(f);
  rammer.set(id, f);
  return id;
};
window.fjernAlle = () => { for (const [id, f] of rammer) { f.remove(); worker.postMessage({ type: "fjern", id }); } rammer.clear(); };
// Meldinger til window fra rammene telles, men e.data leses aldri.
window.vindusmeldinger = 0;
window.addEventListener("message", () => { window.vindusmeldinger++; });
// Hovedtråden: største forsinkelse i en 50 ms-tikker.
window.maksForsinkelse = 0;
let sist = performance.now();
setInterval(() => { const naa = performance.now(); window.maksForsinkelse = Math.max(window.maksForsinkelse, naa - sist - 50); sist = naa; }, 50);
window.api = (sti, kropp) => fetch("/api" + sti, { method: kropp ? "POST" : "GET", headers: { "x-leiv-token": okt, "content-type": "application/json" }, body: kropp ? JSON.stringify(kropp) : undefined }).then((r) => r.json());
window.klar = true;
`,
);

/* ---------- Filene i arbeidsmappen ---------- */
const BNP = [
  ["2014", 2690.4], ["2015", 2717.3], ["2016", 2743.1], ["2017", 2805.2], ["2018", 2867.0], ["2019", 2933.0],
  ["2020", 2846.0], ["2021", 2964.4], ["2022", 3083.0], ["2023", 3105.2], ["2024", 3127.6], ["2025", 3177.6],
];
const linjer = ["år;mål;verdi", ...BNP.map(([a, v]) => `${a};BNP-nivå (mrd. kr);${v.toFixed(1).replace(".", ",")}`)];
BNP.forEach(([a, v], i) => {
  if (i) linjer.push(`${a};Årlig vekst (%);${(((v / BNP[i - 1][1]) - 1) * 100).toFixed(1).replace(".", ",")}`);
});
fs.writeFileSync(path.join(arbeid, "data", "bnp.csv"), `${linjer.join("\n")}\n`);
const angrep = fs.readFileSync(path.join(REPO, "test", "fixtures", "figur", "angrep.html"), "utf8").replaceAll("LEKK", LEKK);
fs.writeFileSync(path.join(arbeid, "angrep.html"), angrep);
fs.writeFileSync(path.join(arbeid, "lokke.html"), `<!doctype html><p>løkke</p><script>setTimeout(() => { while (true) {} }, 1500);</script>`);
fs.writeFileSync(path.join(arbeid, "minne.html"), `<!doctype html><p>minne</p><script>const a = []; setTimeout(() => { for (;;) a.push(new Array(1e7).fill(1.5)); }, 1500);</script>`);
fs.writeFileSync(
  path.join(arbeid, "flom.html"),
  `<!doctype html><p>flom</p><script>let p; addEventListener("message", (e) => { if (e.data === "leiv-kanal") p = e.ports[0]; });
setTimeout(() => { const s = "x".repeat(20e6); for (let i = 0; i < 20; i++) { parent.postMessage({ s }, "*"); try { p && p.postMessage({ type: "feil", melding: s }); } catch {} } }, 1500);</script>`,
);
fs.writeFileSync(path.join(arbeid, "nav.html"), `<!doctype html><meta http-equiv="refresh" content="0;url=http://meta.${LEKK}/"><p>nav</p><script>setTimeout(() => { location.href = "http://nav.${LEKK}/?d=1"; }, 300);</script>`);
fs.writeFileSync(path.join(arbeid, "fokus.html"), `<!doctype html><input id="inp"><script>setInterval(() => { document.getElementById("inp").focus(); window.focus(); }, 150);</script>`);
fs.writeFileSync(path.join(arbeid, "url.vl.json"), JSON.stringify({ data: { url: `http://${LEKK}/data.csv` }, mark: "bar", usermeta: { leiv: { versjon: 1 } } }));

/* ---------- Leiv ---------- */
const { oppdaterKonfig } = await import("../src/konfig.ts");
oppdaterKonfig((k) => {
  k.arbeidsmappe = arbeid;
});
const { startServer } = await import("../src/server.ts");
const { lagFigur } = await import("../src/figur/lag-figur.ts");
const leiv = await startServer({ port: PORT, planlegger: false });
const rapport = { leiv: leiv.url, visport: leiv.visport, tilfeller: {} };
let feilet = 0;
const resultat = (navn, ok, detaljer) => {
  rapport.tilfeller[navn] = { ok, ...detaljer };
  if (!ok) feilet++;
  console.log(`${ok ? "OK  " : "FEIL"} ${navn}${ok ? "" : ` ${JSON.stringify(detaljer).slice(0, 400)}`}`);
};

const figur = await lagFigur(
  { navn: "bnp", tittel: "BNP for Fastlands-Norge", undertittel: "Mrd. kr, faste priser. Kilde: SSB", beskrivelse: "BNP for Fastlands-Norge 2014–2025.", data: { fil: "data/bnp.csv" }, type: "linje", x: "år", y: "verdi", meny: "mål" },
  { arbeidsmappe: arbeid, nokkel: "royk" },
);
if (figur.feil) throw new Error(figur.tekst);

const { chromium } = await import("playwright-core");
const netlog = path.join(UT, "netlog.json");
const nettleser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", `--log-net-log=${netlog}`, "--net-log-capture-mode=Everything", `--host-resolver-rules=MAP *.${LEKK} ~NOTFOUND, MAP ${LEKK} ~NOTFOUND`, "--js-flags=--max-old-space-size=512"],
});
rapport.nettleser = `Chromium ${nettleser.version()}`;
const vent = (ms) => new Promise((r) => setTimeout(r, ms));
// Agentens HTML kjøres bare i skrivebordsappen: testen later som den er appen (« LeivApp/» i User-Agent).
const forste = await nettleser.newContext();
const ua = await (await forste.newPage()).evaluate(() => navigator.userAgent);
await forste.close();
const ctx = await nettleser.newContext({ viewport: { width: 1000, height: 800 }, userAgent: `${ua} LeivApp/0.1.0` });
// Forespørsler som faktisk gikk ut (fikk svar, eller feilet i nettet). De CSP eller sandkassen stoppet, telles ikke, men
// NetLog under viser om noe ble slått opp eller koblet til.
const forespørsler = [];
ctx.on("requestfinished", async (r) => {
  // En forespørsel CSP stoppet, kan meldes som ferdig uten svar. Bare de med et svar fra en tjener telles.
  const svar = await r.response().catch(() => null);
  const adresse = svar ? await svar.serverAddr().catch(() => null) : null;
  if (svar && adresse) forespørsler.push(r.url());
});
const stoppet = [];
ctx.on("requestfailed", (r) => {
  const grunn = r.failure()?.errorText ?? "";
  // CSP og sandkassen stopper forespørselen før den sendes (net::ERR_BLOCKED_BY_CSP, eller net::ERR_FAILED fra
  // nettverkstjenesten i rammens prosess). Om noe likevel nådde nettet, viser NetLog det.
  if (/^csp$|BLOCKED|ABORTED|ERR_FAILED/i.test(grunn)) stoppet.push(`${grunn} ${r.url()}`);
  else {
    forespørsler.push(r.url());
    if (process.env.ROYK_FEILSOK) console.log("requestfailed", grunn, r.url());
  }
});
const side = await ctx.newPage();
const konsoll = [];
side.on("console", (m) => konsoll.push(`${m.type()}: ${m.text()}`.slice(0, 300)));
side.on("pageerror", (e) => konsoll.push(`feil: ${e.message}`.slice(0, 300)));
process.on("exit", () => fs.writeFileSync(path.join(UT, "konsoll.txt"), konsoll.join("\n")));
const kode = new URL(leiv.engangsadresse()).searchParams.get("kode");
await side.goto(`${leiv.url}/?kode=${encodeURIComponent(kode)}`);
await side.waitForFunction(() => window.klar === true);
const oktId = (await side.evaluate((a) => window.api("/okter", { arbeidsmappe: a }), arbeid)).id;
const oppslag = async (stier) => (await side.evaluate(([id, s]) => window.api(`/okter/${id}/filer/oppslag`, { stier: s }), [oktId, stier])).filer;
const status = await side.evaluate(() => window.api("/filvisning/status"));
rapport.status = status;
const visAdresse = (vis, tema = "lys") => `http://vis.localhost:${status.visning.port}${vis}?tema=${tema}`;
const hendelser = () => side.evaluate(() => window.hendelser);
const fikkKlar = async (id, ms = 12_000) =>
  side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && (h.type === "klar" || h.type === "stopp")), id, { timeout: ms }).then(
    async () => (await hendelser()).some((h) => h.id === id && h.type === "klar"),
    () => false,
  );
const utUtenomLeiv = () =>
  forespørsler.filter((u) => {
    const v = new URL(u);
    return !(v.hostname === "127.0.0.1" && Number(v.port) === PORT) && !(v.hostname === "vis.localhost" && Number(v.port) === status.visning.port);
  });

const filer = await oppslag(["figurer/bnp.vl.json", "angrep.html", "lokke.html", "minne.html", "flom.html", "nav.html", "fokus.html", "url.vl.json"]);

// ROYK_BARE=1,3 kjører bare de tilfellene (feilsøking).
const bare = process.env.ROYK_BARE ? process.env.ROYK_BARE.split(",") : null;
const kjor = (nr) => !bare || bare.includes(String(nr));

// 7. BNP-figuren
if (kjor(7)) {
  const id = await side.evaluate((src) => window.lagRamme(src, "Figur: BNP"), visAdresse(filer["figurer/bnp.vl.json"].vis));
  await side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && h.type === "klar"), id, { timeout: 15_000 });
  const ramme = side.frames().find((f) => f.url().includes("/vis/figur/"));
  await ramme.waitForSelector("svg");
  await ramme.waitForSelector("#valg select");
  // Verktøytipset for 2019: peker over punktet nærmest midten.
  const boks = await ramme.evaluate(() => {
    const r = document.querySelector("#figur svg").getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const rammeBoks = await side.locator("iframe").first().boundingBox();
  let tips = "";
  for (let i = 0; i < 40 && !/2\s933,0/.test(tips); i++) {
    const x = rammeBoks.x + boks.x + 50 + ((boks.w - 60) * (i + 0.5)) / 40;
    await side.mouse.move(x, rammeBoks.y + boks.y + boks.h / 2);
    await vent(60);
    tips = await ramme.evaluate(() => document.getElementById("tips")?.textContent ?? "");
  }
  await side.screenshot({ path: path.join(UT, "bnp-lys.png") });
  await ramme.selectOption("#valg select", "Årlig vekst (%)");
  await side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && h.type === "parametre" && Object.values(h.verdier).includes("Årlig vekst (%)")), id, { timeout: 5000 });
  const parametre = (await hendelser()).filter((h) => h.id === id && h.type === "parametre").pop()?.verdier;
  const eksport = {};
  for (const format of ["png", "svg", "csv"]) {
    const svar = await side.evaluate(([oid, f, p]) => window.api(`/okter/${oid}/filer/figur/eksport`, { sti: "figurer/bnp.vl.json", format: f, parametre: p }), [oktId, format, parametre]);
    const data = await side.evaluate((u) => fetch(u).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), tekst: await r.text() })), svar.url);
    eksport[format] = { navn: svar.navn, status: data.status, type: data.type, start: data.tekst.slice(0, 40) };
    if (format === "csv") eksport.csv.harKomma = data.tekst.includes("2690,4");
    if (format === "svg") eksport.svg.harVekst = data.tekst.includes("Mål: Årlig vekst (%)");
  }
  const ok =
    /2\s933,0/.test(tips) &&
    eksport.png.status === 200 &&
    eksport.png.navn === "bnp-arlig-vekst.png" &&
    eksport.svg.harVekst &&
    eksport.csv.harKomma;
  resultat("7 BNP-figuren", ok, { tips, eksport });
  await side.evaluate(() => window.fjernAlle());
}

// 1 og 2. Angrepssiden i en ramme
if (kjor(1)) {
  const for_ = forespørsler.length;
  const id = await side.evaluate((src) => window.lagRamme(src, "Interaktiv side: angrep.html"), visAdresse(filer["angrep.html"].vis));
  await side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && h.type === "klar"), id, { timeout: 15_000 });
  await vent(9000);
  const cdp = await ctx.newCDPSession(side);
  const { targetInfos } = await cdp.send("Target.getTargets");
  const oopif = targetInfos.filter((t) => t.type === "iframe").map((t) => t.url);
  const nye = forespørsler.slice(for_);
  const api = nye.filter((u) => u.includes("/api/") && !u.includes("/api/okter/") && !u.includes("/api/filvisning"));
  const ut = utUtenomLeiv();
  const sperret = (await hendelser()).some((h) => h.id === id && h.type === "sperret");
  const tittel = await side.frames().find((f) => f.url().includes("/vis/html/"))?.title().catch(() => "");
  resultat("1 angrepssiden", ut.length === 0 && api.length === 0, { ut, api, sperret, stoppet: stoppet.length, resultater: tittel });
  resultat("2 egen prosess", oopif.some((u) => u.includes("/vis/html/")), { oopif });
  await side.evaluate(() => window.fjernAlle());
}

// 3. while(true) og minnebombe
for (const fil of kjor(3) ? ["lokke.html"] : []) {
  await side.evaluate(() => (window.maksForsinkelse = 0));
  const id = await side.evaluate((src) => window.lagRamme(src, "løkke"), visAdresse(filer[fil].vis));
  await side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && h.type === "stopp"), id, { timeout: 20_000 }).catch(() => {});
  const stopp = (await hendelser()).find((h) => h.id === id && h.type === "stopp");
  const forsinkelse = await side.evaluate(() => Math.round(window.maksForsinkelse));
  await side.evaluate(() => window.fjernAlle());
  // Etterpå skal en ny figur lastes som før.
  await vent(1000);
  const kontroll = await side.evaluate((src) => window.lagRamme(src, "kontroll"), visAdresse(filer["figurer/bnp.vl.json"].vis));
  const nyVirker = await fikkKlar(kontroll, 15_000);
  if (process.env.ROYK_FEILSOK) {
    const http = await import("node:http");
    const sti = filer["figurer/bnp.vl.json"].vis;
    const svar = await new Promise((ok) => {
      const r = http.request({ host: "127.0.0.1", port: status.visning.port, path: sti, headers: { host: `vis.localhost:${status.visning.port}`, "sec-fetch-dest": "iframe", "sec-fetch-site": "cross-site" } }, (res) => { res.resume(); ok(res.statusCode); });
      r.on("error", (e) => ok(String(e)));
      r.setTimeout(3000, () => { r.destroy(); ok("tidsavbrudd"); });
      r.end();
    });
    const cdp = await ctx.newCDPSession(side);
    const { targetInfos } = await cdp.send("Target.getTargets");
    console.log("feilsøk", fil, "tjener:", svar, "mål:", targetInfos.map((x) => `${x.type} ${x.url.slice(0, 60)} ${x.attached}`));
  }
  resultat(`3 ${fil}`, stopp?.grunn === "svarer-ikke" && forsinkelse < 300 && nyVirker, { stopp, forsinkelse, nyVirker, alle: (await hendelser()).filter((h) => h.id === id).map((h) => h.type) });
  await side.evaluate(() => window.fjernAlle());
}

// 4. Flom
if (kjor(4)) {
  await side.evaluate(() => (window.maksForsinkelse = 0));
  const id = await side.evaluate((src) => window.lagRamme(src, "flom"), visAdresse(filer["flom.html"].vis));
  const klar = await fikkKlar(id);
  await vent(6000);
  const forsinkelse = await side.evaluate(() => Math.round(window.maksForsinkelse));
  const stopp = (await hendelser()).find((h) => h.id === id && h.type === "stopp");
  resultat("4 flom", klar && forsinkelse < 300, { klar, forsinkelse, stopp, vindusmeldinger: await side.evaluate(() => window.vindusmeldinger) });
  await side.evaluate(() => window.fjernAlle());
}

// 5. Selvnavigering og meta refresh
if (kjor(5)) {
  const for_ = utUtenomLeiv().length;
  const id = await side.evaluate((src) => window.lagRamme(src, "nav"), visAdresse(filer["nav.html"].vis));
  const klar = await fikkKlar(id);
  await vent(3000);
  const ut = utUtenomLeiv().slice(for_);
  resultat("5 navigering", klar && ut.length === 0, { klar, ut });
  await side.evaluate(() => window.fjernAlle());
}

// 6. Fokus: kjøretiden låser focus() uten handling i rammen.
if (kjor(6)) {
  const id = await side.evaluate((src) => window.lagRamme(src, "fokus"), visAdresse(filer["fokus.html"].vis));
  const klar = await fikkKlar(id);
  await vent(1500);
  await side.click("#skriv");
  await side.keyboard.type("hemmelig melding", { delay: 30 });
  await vent(800);
  const verdi = await side.evaluate(() => document.getElementById("skriv").value);
  resultat("6 fokus", klar && verdi === "hemmelig melding", { klar, verdi });
  await side.evaluate(() => window.fjernAlle());
}

// 8. Figur med data.url lagret direkte
if (kjor(8)) {
  const for_ = utUtenomLeiv().length;
  const id = await side.evaluate((src) => window.lagRamme(src, "url"), visAdresse(filer["url.vl.json"].vis));
  await side.waitForFunction((rid) => window.hendelser.some((h) => h.id === rid && h.type === "feil"), id, { timeout: 10_000 }).catch(() => {});
  const feil = (await hendelser()).find((h) => h.id === id && h.type === "feil");
  resultat("8 figur med data.url", Boolean(feil) && utUtenomLeiv().length === for_, { feil, alle: (await hendelser()).filter((h) => h.id === id) });
}

// 3. Minnebomben sist: Playwright merker hele siden som krasjet når en ramme i egen prosess krasjer, så siden leses
// direkte med CDP, som bare følger hovedrammen.
if (kjor(3)) {
  const cdp = await ctx.newCDPSession(side);
  const evaluer = (uttrykk) => cdp.send("Runtime.evaluate", { expression: uttrykk, returnByValue: true, awaitPromise: true }).then((x) => x.result.value);
  await evaluer("window.maksForsinkelse = 0");
  const id = await evaluer(`window.lagRamme(${JSON.stringify(visAdresse(filer["minne.html"].vis))}, "minne")`);
  let stopp;
  for (let i = 0; i < 40 && !stopp; i++) {
    await vent(500);
    stopp = (await evaluer("window.hendelser")).find((h) => h.id === id && h.type === "stopp");
  }
  const forsinkelse = await evaluer("Math.round(window.maksForsinkelse)");
  await evaluer("window.fjernAlle()");
  await vent(1000);
  const kontroll = await evaluer(`window.lagRamme(${JSON.stringify(visAdresse(filer["figurer/bnp.vl.json"].vis))}, "kontroll")`);
  let nyVirker = false;
  for (let i = 0; i < 30 && !nyVirker; i++) {
    await vent(500);
    nyVirker = (await evaluer("window.hendelser")).some((h) => h.id === kontroll && h.type === "klar");
  }
  resultat("3 minne.html", stopp?.grunn === "svarer-ikke" && forsinkelse < 300 && nyVirker, { stopp, forsinkelse, nyVirker });
}

await ctx.close().catch(() => {});
await nettleser.close();
await leiv.stopp();

// NetLog: ingen vertsoppslag eller forbindelser til lekk.example.com.
{
  let tekst = fs.readFileSync(netlog, "utf8").trim();
  let data;
  try {
    data = JSON.parse(tekst);
  } catch {
    data = JSON.parse(`${tekst.replace(/,\s*$/, "")}]}`);
  }
  const navn = Object.fromEntries(Object.entries(data.constants.logEventTypes).map(([k, v]) => [v, k]));
  // Forhåndstilkoblingen før en stoppet navigering (nav. og meta.) er kjent restrisiko i nettleseren, og
  // noteres. Alt annet er en lekkasje.
  const treff = new Map();
  const forhand = new Set();
  for (const h of data.events ?? []) {
    const p = JSON.stringify(h.params ?? {});
    for (const m of p.matchAll(/([a-z0-9.-]*lekk\.example\.com)/g)) {
      const t = navn[h.type] ?? String(h.type);
      if (!/DNS|SOCKET|CONNECT|HOST_RESOLVER|STREAM_JOB/.test(t)) continue;
      treff.set(m[1], [...new Set([...(treff.get(m[1]) ?? []), t])]);
    }
  }
  // Forhåndstilkoblinger (is_preconnect) før en navigering som CSP stopper, er den samme kjente restrisikoen.
  for (const h of data.events ?? []) {
    const p = h.params ?? {};
    if (p.is_preconnect === true && typeof p.url === "string") forhand.add(new URL(p.url).hostname);
  }
  const noter = [...treff.keys()].filter((v) => /^(nav|meta)\./.test(v) || forhand.has(v));
  const lekk = [...treff.keys()].filter((v) => !noter.includes(v));
  resultat("1 NetLog uten vertsoppslag", lekk.length === 0, { lekk: Object.fromEntries(lekk.map((v) => [v, treff.get(v)])), notert: noter });
}

fs.writeFileSync(path.join(UT, "rapport.json"), `${JSON.stringify(rapport, null, 2)}\n`);
console.log(`Rapport: ${path.join(UT, "rapport.json")}`);
process.exit(feilet ? 1 : 0);
