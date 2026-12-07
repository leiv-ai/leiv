#!/usr/bin/env node
/**
 * Røyktest av den pakkede appen (brukes i .github/workflows/skrivebordsapp.yml, og lokalt på Linux under xvfb-run):
 * kontrollerer Node og Electron i pakken, starter Leiv, kobler Playwright til over Chrome DevTools-protokollen, venter på hovedvinduet, tar et skjermbilde av
 * veiviseren, sjekker broen (window.leivApp), tilgangen (øktnøkkelen fra /#okt=, ingen informasjonskapsel) og at appen
 * avslutter pent uten å etterlate server eller nøkkelfil. Fokusemuleringen i Playwright slås av, så hovedvinduet får et
 * ekte fokus når det vises, og ingen kall mot API-et skal da få 401.
 *
 * Filer: en PDF vises i panelet «Filer» med Chromiums PDF-visning, «Last ned»
 * lagrer filen i en midlertidig Nedlastinger-mappe (LEIV_ROYKTEST_NEDLASTINGER) og siden får «leiv:nedlastet», andre
 * nedlastinger avvises, og en filadresse kan verken erstatte grensesnittet eller åpne et nytt vindu.
 *
 * Hvorfor ikke Playwrights _electron.launch: den kobler seg også til Node-inspektøren i hovedprosessen (--inspect),
 * og den er slått av i den pakkede appen (fusen enableNodeCliInspectArguments). --remote-debugging-port er en
 * Chromium-bryter. _electron brukes derfor bare mot den upakkede appen under utvikling.
 *
 * --remote-debugging-port virker bare i et røyktestbygg (node app/pakk.mjs --royktestbygg, usignert, i ut/royktest).
 * Installasjonsfilene og utgivelsene avviser valget (tryggeOppstartsvalg i app/regler.ts). Dem prøver
 * «--uten-fjernstyring»: kontrollen av pakken, at fjernstyringsvalgene avvises, at appen starter og viser
 * hovedvinduet, og at den avslutter pent (app/royk-uten-fjernstyring.mjs).
 *
 * Bruk: node app/royktest.mjs [--uten-fjernstyring] <programfil> <mappe for skjermbilder> [navn]
 *   macOS:   ut/royktest/mac-arm64/Leiv.app/Contents/MacOS/Leiv (røyktestbygget), ut/mac-arm64/Leiv.app/… (uten fjernstyring)
 *   Windows: ut/royktest/win-unpacked/Leiv.exe, ut/win-unpacked/Leiv.exe
 *   Linux:   ut/royktest/linux-unpacked/leiv, ut/linux-unpacked/leiv
 * Datamappen er en midlertidig mappe (LEIV_HJEM), så maskinens ~/.leiv røres ikke. LEIV_HJEM isolerer bare datamappen:
 * uten egen konfigurasjon lager serveren standard arbeidsmappe ~/Leiv. Røyktesten legger derfor en konfig.json med
 * arbeidsmappen inne i den midlertidige mappen (resten er standard, altså førstegangsoppstart), og sjekker til slutt at
 * ~/Leiv ikke ble laget.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { avsluttTestapp, kontrollerPakke, sisteOppstartsstatus, tidligElectronfeil } from "./roykkontroll.mjs";
import { klargjorChatgptprove, provAbonnementAv, provChatgpt } from "./royk-chatgpt.mjs";
import { hjemForPakketMacprove } from "./testnokkelring-mac.mjs";
import { royktestUtenFjernstyring } from "./royk-uten-fjernstyring.mjs";

const UTEN_FJERNSTYRING = "--uten-fjernstyring";
const utenFjernstyring = process.argv.includes(UTEN_FJERNSTYRING);
const [program, utmappe = "ut/skjermbilder", navn = process.platform] = process.argv.slice(2).filter((a) => a !== UTEN_FJERNSTYRING);
if (!program || !fs.existsSync(program)) {
  console.error(`Fant ikke programfilen «${program ?? ""}».`);
  process.exit(2);
}
await kontrollerPakke(program);
fs.mkdirSync(utmappe, { recursive: true });
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-royk-"));
const data = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-royk-electron-"));
const arbeid = path.join(hjem, "arbeid");
fs.mkdirSync(arbeid);
fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify({ arbeidsmappe: arbeid }));
// Filene til filsteget ligger utenfor datamappen (Leiv viser aldri filer i sin egen datamappe), og nedlastingene havner
// i en midlertidig mappe, aldri i brukerens egen Nedlastinger.
const filer = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-royk-filer-"));
const nedlastinger = path.join(hjem, "Nedlastinger");
const PDF = lagPdf(["Leiv r\\370yktest", "PDF i panelet \\253Filer\\273"]);
fs.writeFileSync(path.join(filer, "royk.pdf"), PDF);
// Visningssteget: en figur, angrepssiden, en løkke og en side som prøver
// WebGL. lekk.example.com finnes ikke, og ingenting skal nå det.
const LEKK = "lekk.example.com";
fs.mkdirSync(path.join(filer, "figurer"));
fs.writeFileSync(
  path.join(filer, "figurer", "bnp.vl.json"),
  JSON.stringify({ title: { text: "BNP" }, data: { values: [{ år: "2019", verdi: 2933 }, { år: "2020", verdi: 2846 }] }, mark: "bar", encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative" } }, usermeta: { leiv: { versjon: 1 } } }),
);
const angrepsside = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "test", "fixtures", "figur", "angrep.html");
if (fs.existsSync(angrepsside)) fs.writeFileSync(path.join(filer, "angrep.html"), fs.readFileSync(angrepsside, "utf8").replaceAll("LEKK", LEKK));
fs.writeFileSync(path.join(filer, "lokke.html"), "<!doctype html><p>løkke</p><script>setTimeout(() => { while (true) {} }, 1000);</script>");
fs.writeFileSync(path.join(filer, "webgl.html"), "<!doctype html><script>document.title = 'webgl=' + String(document.createElement('canvas').getContext('webgl'));</script>");
const brukerensLeiv = path.join(os.homedir(), "Leiv");
const fantesFor = fs.existsSync(brukerensLeiv);
const port = process.env.LEIV_PORT || "4890";
// LEIV_IKKE_FLYTT: appen skal ikke flytte seg til Programmer når den kjøres fra et diskbilde under /Volumes.
// Ellers kom hovedvinduet aldri.
const env = { ...process.env, LEIV_HJEM: hjem, LEIV_ELECTRON_DATA: data, LEIV_PORT: port, LEIV_ROYKTEST_NEDLASTINGER: nedlastinger, LEIV_IKKE_FLYTT: "1" };
for (const k of ["ELECTRON_RUN_AS_NODE", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY"]) delete env[k];
const chatgptlogg = process.platform === "darwin" ? klargjorChatgptprove(data, env, hjemForPakketMacprove(env)) : undefined;

const feil = [];
const sjekk = (ok, tekst) => {
  console.log(`${ok ? "ok  " : "FEIL"} ${tekst}`);
  if (!ok) feil.push(tekst);
};

// Som root på Linux (containere) krever Chromium --no-sandbox.
const sandkasse = process.platform === "linux" && process.getuid?.() === 0 ? ["--no-sandbox"] : [];
if (utenFjernstyring) {
  await royktestUtenFjernstyring({ program, env, ekstra: sandkasse, loggfil: path.join(hjem, "logg", "skrivebord.log"),
    nokkelfil: path.join(hjem, "tmp", `nokkel-${port}`), sjekk });
  if (!fantesFor) sjekk(!fs.existsSync(brukerensLeiv), `${brukerensLeiv} ble ikke laget`);
  for (const mappe of [hjem, data, filer]) fs.rmSync(mappe, { recursive: true, force: true });
  if (feil.length) {
    console.error(`\n${feil.length} feil i røyktesten uten fjernstyring.`);
    process.exit(1);
  }
  process.stdout.write("\nRøyktesten uten fjernstyring er bestått.\n", () => process.exit(0));
  await new Promise(() => {});
}

const t0 = Date.now();
const args = ["--remote-debugging-port=0", ...sandkasse];
const app = spawn(program, args, { env, stdio: ["ignore", "pipe", "pipe"] });
const loggfil = path.join(hjem, "logg", "skrivebord.log");
let stderrKategori = "";
let stderrHale = "";
app.stderr.on("data", d => {
  const tekst = stderrHale + d;
  const kategori = tidligElectronfeil(tekst);
  if (kategori) stderrKategori = kategori;
  stderrHale = tekst.slice(-256);
});
const lesOppstartsstatus = () => {
  const status = sisteOppstartsstatus(fs.existsSync(loggfil) ? fs.readFileSync(loggfil, "utf8") : "");
  return stderrKategori ? `${status} ${stderrKategori}` : status;
};
const avbryt = melding => {
  fs.writeSync(2, `FEIL ${melding} ${lesOppstartsstatus()}\n`);
  app.kill("SIGKILL");
  process.exit(1);
};
// Et blokkert hovedvindu kan også stanse et allerede påbegynt kall fra Playwright.
const maksVentetid = setTimeout(() => avbryt("Den grafiske røyktesten brukte mer enn fem minutter."), 300_000);
app.once("error", () => avbryt("Testappen kunne ikke startes."));
const avsluttet = new Promise((r) => app.on("exit", (kode, signal) => r({ kode, signal })));
const adresse = await new Promise(resolve => {
  const t = setTimeout(() => avbryt("Testappen åpnet ingen forbindelse til Playwright innen 60 sekunder."), 60_000);
  let utsnitt = "";
  const les = (d) => {
    utsnitt = (utsnitt + d).slice(-8192);
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(utsnitt);
    if (m) {
      clearTimeout(t);
      app.off("exit", stoppet);
      app.stdout.off("data", les);
      app.stderr.off("data", les);
      app.stdout.resume();
      app.stderr.resume();
      resolve(m[1]);
    }
  };
  const stoppet = () => avbryt("Testappen avsluttet før Playwright kunne koble til. Bare et røyktestbygg (node app/pakk.mjs --royktestbygg) godtar --remote-debugging-port.");
  app.stdout.on("data", les);
  app.stderr.on("data", les);
  app.once("exit", stoppet);
});
const nettleser = await chromium.connectOverCDP(adresse, { timeout: 30_000 }).catch(() => avbryt("Playwright fikk ikke kontakt med testappen."));
const sider = () => nettleser.contexts().flatMap((k) => k.pages());
// Ekte fokus: Playwright slår på fokusemulering i hver side den kobler seg til. Da får siden
// aldri hendelsen «focus» når vinduet vises, og feil som bare skjer da, blir ikke fanget (som «Leiv må åpnes på nytt» ved
// oppstart). Emuleringen slås derfor av i hver ny side straks den dukker opp, lenge før hovedvinduet vises på
// ready-to-show, og fokushendelsene telles fra første linje i siden.
const fokusOkter = new Map();
const fokusAv = (s) => {
  const okt = s.context().newCDPSession(s).then(async (c) => {
    await c.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    return c;
  });
  okt.catch(() => {});
  fokusOkter.set(s, okt);
};
for (const k of nettleser.contexts()) {
  await k.addInitScript(() => {
    window.__roykFokus = [];
    window.addEventListener("focus", (e) => window.__roykFokus.push({ ms: Math.round(performance.now()), ekte: e.isTrusted }));
  });
  k.on("page", fokusAv);
  for (const s of k.pages()) fokusAv(s);
}
// Playwright tar over nedlastingene når den kobler seg til (Browser.setDownloadBehavior) og legger dem i en egen
// midlertidig mappe. Tilbake til standard, så appen selv bestemmer hvor filen lagres (will-download i main.ts).
try {
  const cdp = await nettleser.newBrowserCDPSession();
  await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });
  await cdp.detach();
} catch (e) {
  console.log(`merk: fikk ikke tilbakestilt nedlastingene i Playwright (${e instanceof Error ? e.message : String(e)}).`);
}
try {
  // Appen åpner Leiv på 127.0.0.1, der serveren lytter, aldri på «localhost».
  const erHoved = (s) => s.url().startsWith(`http://127.0.0.1:`);
  let side = sider().find(erHoved);
  let sattOppstart = false;
  /** Bredden på de to nordlysbildene i oppstartsvinduet, når røyktesten rekker å se dem (ellers null). */
  let oppstartsbilder = null;
  const frist = Date.now() + 60_000;
  while (!side && Date.now() < frist) {
    const oppstart = sider().find((s) => s.url().endsWith("/app/oppstart.html"));
    sattOppstart ||= Boolean(oppstart);
    if (oppstart && !oppstartsbilder) oppstartsbilder = await nordlysbilder(oppstart);
    await new Promise((r) => setTimeout(r, 25));
    side = sider().find(erHoved);
  }
  if (!side) throw new Error(`Hovedvinduet kom ikke innen 60 sekunder. ${lesOppstartsstatus()}`);
  // Adressen kan ennå ha øktnøkkelen i fragmentet (#okt=…). Den skrives ikke til loggen.
  console.log(`hovedvindu etter ${Date.now() - t0} ms: ${side.url().replace(/okt=[^&]*/, "okt=…")}`);
  await side.waitForLoadState("load");
  await side.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await side.waitForTimeout(1500); // la nordlyset og teksten tone inn
  const fil = path.join(utmappe, `veiviser-${navn}.png`);
  await side.screenshot({ path: fil });
  console.log(`skjermbilde: ${fil}`);

  // Oppstarten med ekte fokus: hovedvinduet får fokus når det vises, mens tilgangen ennå sjekkes.
  // Ingen kall mot API-et skal ha fått 401. Fikk ikke vinduet fokus (for eksempel i CI uten aktivt skrivebord), gir
  // røyktesten siden fokus selv ved å slå emuleringen på igjen, og ser etter på nytt.
  const fokusOkt = await (fokusOkter.get(side) ?? Promise.resolve(null)).catch(() => null);
  const lesOppstart = () =>
    side.evaluate(() => ({
      fokus: window.__roykFokus ?? [],
      harFokus: document.hasFocus(),
      avvist: performance
        .getEntriesByType("resource")
        .filter((e) => e.responseStatus === 401 && new URL(e.name).pathname.startsWith("/api/"))
        .map((e) => new URL(e.name).pathname),
      overskrift: document.querySelector("h1")?.textContent ?? "",
    }));
  let oppstart = await lesOppstart();
  let fokuskilde = oppstart.fokus.some((f) => f.ekte) ? "vinduet" : "";
  if (!fokuskilde && !oppstart.harFokus && fokusOkt) {
    await fokusOkt.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await side.waitForTimeout(1500);
    oppstart = await lesOppstart();
    if (oppstart.fokus.some((f) => f.ekte)) fokuskilde = "røyktesten";
  }
  sjekk(fokusOkt !== null, "fokusemuleringen er slått av i hovedvinduet");
  console.log(
    fokuskilde
      ? `fokus: siden fikk «focus» fra ${fokuskilde} (${JSON.stringify(oppstart.fokus)})`
      : `merk: siden fikk ingen «focus»-hendelse (document.hasFocus() = ${oppstart.harFokus})`,
  );
  sjekk(oppstart.avvist.length === 0, `ingen kall mot API-et fikk 401 ved oppstart (${JSON.stringify(oppstart.avvist)})`);
  sjekk(!/åpnes på nytt/i.test(oppstart.overskrift), `oppstarten gir ikke «Leiv må åpnes på nytt» («${oppstart.overskrift.trim()}»)`);

  // Brukervilkårene vises før alt annet i en ny datamappe. Røyktesten godtar dem slik en bruker gjør: kryss av og trykk
  // på knappen. Deretter skal veiviseren vises.
  sjekk(/Brukervilkår for Leiv/.test(oppstart.overskrift), `vilkårssiden vises først («${oppstart.overskrift.trim()}»)`);
  await side.locator('form input[type="checkbox"]').first().check({ timeout: 30_000 });
  await side.getByRole("button", { name: "Godta og fortsett" }).click({ timeout: 30_000 });
  await side.locator("h1").filter({ hasNotText: "Brukervilkår for Leiv" }).first().waitFor({ state: "visible", timeout: 30_000 });
  const etterVilkar = await side.locator("h1").first().textContent();
  sjekk(!/Brukervilkår for Leiv/.test(etterVilkar ?? ""), `veiviseren vises etter at vilkårene er godtatt («${(etterVilkar ?? "").trim()}»)`);
  await side.screenshot({ path: path.join(utmappe, `etter-vilkar-${navn}.png`) });

  // Tilgangen: vinduet åpner /?kode=<engangskode>, serveren sender videre til /#okt=<øktnøkkel>, og
  // grensesnittet legger nøkkelen i localStorage og fjerner fragmentet. Ingen informasjonskapsel gir tilgang.
  const info = await side.evaluate(async () => {
    let okt = null;
    try {
      okt = localStorage.getItem("leiv-okt");
    } catch {}
    const status = async (hoder) => (await fetch("/api/tilgang", { headers: hoder })).status;
    return {
      tittel: document.title,
      overskrift: document.querySelector("h1")?.textContent ?? "",
      fragment: location.hash,
      bro: window.leivApp ? Object.keys(window.leivApp).sort() : null,
      skrivebord: window.leivApp?.skrivebord === true,
      harOkt: typeof okt === "string" && okt.length >= 32,
      medOkt: okt ? await status({ "x-leiv-token": okt }) : 0,
      utenNokkel: await status({}),
    };
  });
  const kapsler = await side.context().cookies();
  sjekk(info.tittel === "Leiv", `tittel «${info.tittel}»`);
  sjekk(!/åpnes på nytt/i.test(info.overskrift), `overskrift «${info.overskrift}»`);
  sjekk(
    info.skrivebord && JSON.stringify(info.bro) === JSON.stringify(["apneEksternt", "dokumentmappe", "lagreBildeAvRamme", "onNedlastet", "plattform", "skrivebord", "velgMappe", "visNedlasting"]),
    `window.leivApp: ${JSON.stringify(info.bro)}`,
  );
  sjekk(!info.fragment.includes("okt="), `øktnøkkelen er fjernet fra adressen («${info.fragment}»)`);
  sjekk(info.harOkt, "øktnøkkelen ligger i localStorage");
  sjekk(info.medOkt === 200, `/api/tilgang med øktnøkkelen svarer ${info.medOkt}`);
  sjekk(info.utenNokkel === 401, `/api/tilgang uten nøkkel svarer ${info.utenNokkel}`);
  // 401-svaret står i skrivebord.log med stien og om hodet var med, men aldri med selve nøkkelen.
  let tilgangslinje = "";
  for (let i = 0; i < 30 && !tilgangslinje; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const tekst = fs.existsSync(loggfil) ? fs.readFileSync(loggfil, "utf8") : "";
    tilgangslinje = tekst.split("\n").find((l) => l.includes("Tilgang: 401 på GET /api/tilgang (uten x-leiv-token)")) ?? "";
  }
  sjekk(Boolean(tilgangslinje), "401 uten nøkkel står i skrivebord.log");
  const oktnokkel = await side.evaluate(() => localStorage.getItem("leiv-okt") ?? "");
  sjekk(!oktnokkel || !(fs.existsSync(loggfil) && fs.readFileSync(loggfil, "utf8").includes(oktnokkel)), "øktnøkkelen står ikke i skrivebord.log");
  sjekk(!kapsler.some((k) => k.name === "leiv_token"), `ingen informasjonskapsel leiv_token (${kapsler.map((k) => k.name).join(", ") || "ingen"})`);
  // Oppstartsvinduet: bildene her når røyktesten rekker å se vinduet, og alltid loggen til slutt.
  if (oppstartsbilder) sjekk(oppstartsbilder.length === 2 && oppstartsbilder.every((b) => b > 0), `oppstartsvinduet viser nordlyset (bildene er ${JSON.stringify(oppstartsbilder)} px brede)`);
  else console.log(`oppstartsvinduet ${sattOppstart ? "lukket seg før bildene ble sjekket" : "ble ikke fanget (serveren var raskere enn målingen)"}. Loggen sjekkes til slutt.`);
  const igjen = sider().map((s) => s.url());
  sjekk(igjen.length === 1 && erHoved(sider()[0]), `vinduer etter oppstart: ${JSON.stringify(igjen)} (oppstartsvinduet er lukket)`);

  await filsteg(side);
  // Alle offentlige bygg har `abonnement` av (src/bygginnstillinger.ts). Da prøves det motsatte: ingen agenter,
  // Codex avvises med 403 og ingen falsk Claude Code eller Codex startes. ChatGPT-samtalen prøves bare i et privat testbygg.
  const abonnement = await side.evaluate(async () => {
    const r = await fetch("/api/status", { headers: { "x-leiv-token": localStorage.getItem("leiv-okt") } });
    return (await r.json()).abonnement;
  });
  console.log(`byggeinnstillinger: ${abonnement === true ? "privat testbygg (LEIV_ABONNEMENT=paa)" : "offentlig bygg"}`);
  if (abonnement === true) {
    if (chatgptlogg) {
      await provChatgpt(side, filer, chatgptlogg);
      sjekk(true, "ChatGPT-samtalen gir svar i «Spør først». Codex har appstyring, tillegg og varselprogrammer avslått.");
    }
  } else {
    await provAbonnementAv(side, chatgptlogg);
    sjekk(abonnement === false, "offentlig bygg: ingen agenter, Codex avvises med 403 «abonnement-av», og ingen agent er startet");
  }
  await visningssteg(side);
} catch (e) {
  sjekk(false, e instanceof Error ? e.message : String(e));
} finally {
  // «Browser.close» avslutter appen som Avslutt i menyen: before-quit, «stopp» til serveren, så exit.
  const t1 = Date.now();
  const slutt = await avsluttTestapp(app, avsluttet, async () => {
    const okt = await nettleser.newBrowserCDPSession();
    await okt.send("Browser.close");
  });
  sjekk(slutt !== null, slutt ? `appen avsluttet på ${Date.now() - t1} ms (kode ${slutt.kode})` : "appen avsluttet ikke innen 15 sekunder");
}

await new Promise((r) => setTimeout(r, 1000));
const nokkel = path.join(hjem, "tmp", `nokkel-${port}`);
sjekk(!fs.existsSync(nokkel), "nøkkelfilen er fjernet etter avslutning");
let svarer = false;
try {
  await fetch(`http://127.0.0.1:${port}/api/leiv`, { signal: AbortSignal.timeout(1500) });
  svarer = true;
} catch {}
sjekk(!svarer, "serveren er stoppet");
if (!fantesFor) sjekk(!fs.existsSync(brukerensLeiv), `${brukerensLeiv} ble ikke laget`);
else console.log(`${brukerensLeiv} fantes fra før, så det er ikke sjekket om røyktesten laget den.`);
const skrivebordslogg = fs.existsSync(loggfil) ? fs.readFileSync(loggfil, "utf8") : "";
// Oppstartsvinduet ble lastet uten feil (main.ts skriver det i loggen), også når røyktesten ikke rakk å se det.
sjekk(
  /Oppstartsvinduet er lastet/.test(skrivebordslogg) && !/Oppstartsvinduet: kunne ikke laste/.test(skrivebordslogg),
  "oppstartsvinduet ble lastet uten feil",
);
sjekk(!/virket ikke for figurbarnet/.test(skrivebordslogg), "skrivebord.log sier ikke at figurbarnet kjører uten tillatelsesmodellen");
if (feil.length) console.error(sisteOppstartsstatus(skrivebordslogg));
fs.rmSync(hjem, { recursive: true, force: true });
fs.rmSync(data, { recursive: true, force: true });
fs.rmSync(filer, { recursive: true, force: true });
clearTimeout(maksVentetid);
if (feil.length) {
  console.error(`\n${feil.length} feil i røyktesten.`);
  process.exit(1);
}
// Alle sjekker og oppryddingen er ferdige. Hjelpeprosesser på Linux kan holde en strøm åpen etter at Leiv har avsluttet.
process.stdout.write("\nRøyktesten er bestått.\n", () => process.exit(0));

/* ---------- Filsteget ---------- */

/**
 * PDF i panelet, nedlasting og navigeringsvern. Bruker økten og
 * oppslaget slik grensesnittet gjør. PDF-en åpnes i panelet «Filer» via adressen #/samtale/<id>/fil/<sti> eller
 * knappen «Filer». Har bygget ikke panelet ennå, vises den i en <iframe> slik panelet gjør, og det står i loggen.
 */
async function filsteg(side) {
  const t0 = Date.now();
  const forberedt = await side.evaluate(async (mappe) => {
    const nokkel = localStorage.getItem("leiv-okt") ?? "";
    const post = async (sti, kropp) => {
      const r = await fetch(sti, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": nokkel }, body: JSON.stringify(kropp) });
      return { status: r.status, data: await r.json().catch(() => null) };
    };
    // Veiviseren er ferdig (ellers vises den i stedet for samtalen), og samtalen har sin egen arbeidsmappe.
    const konfig = await post("/api/konfig", { oppsettFullfort: true });
    if (konfig.status !== 200) return { feil: `POST /api/konfig svarte ${konfig.status}` };
    const okt = await post("/api/okter", { arbeidsmappe: mappe });
    if (okt.status !== 200) return { feil: `POST /api/okter svarte ${okt.status}` };
    const oppslag = await post(`/api/okter/${okt.data.id}/filer/oppslag`, { stier: ["royk.pdf"] });
    return { okt: okt.data.id, status: oppslag.status, info: oppslag.data?.filer?.["royk.pdf"] ?? null };
  }, filer);
  if (forberedt.feil) return sjekk(false, forberedt.feil);
  await side.reload();
  await side.waitForLoadState("load");
  const info = forberedt.info;
  sjekk(forberedt.status === 200 && info?.visning === "pdf" && /^\/api\/fil\//.test(info.url ?? ""), `oppslaget av royk.pdf svarer ${forberedt.status} (${info?.visning ?? JSON.stringify(info)})`);
  if (!info?.url) return;
  sjekk(info.kanApnes === true, "PDF kan åpnes i standardprogrammet (kanApnes)");

  // PDF-en i panelet «Filer».
  const ramme = 'iframe[src*="/api/fil/"]';
  const vent = async (velger, ms) => {
    try {
      await side.locator(velger).first().waitFor({ state: "attached", timeout: ms });
      return true;
    } catch {
      return false;
    }
  };
  await side.evaluate(([id, sti]) => (location.hash = `#/samtale/${id}/fil/${encodeURIComponent(sti)}`), [forberedt.okt, "royk.pdf"]);
  // Samtalen er vist når skrivefeltet er der. Knappen «Filer» står i samtalehodet.
  await vent("textarea", 15_000);
  const harPanel = async () => (await side.locator('button[aria-label="Filer"], aside[aria-label="Filer"]').count()) > 0;
  let iPanelet = (await harPanel()) && (await vent(ramme, 8000));
  if (!iPanelet && (await harPanel())) {
    // Bred skjerm: knappen «Filer» i samtalehodet, så filen i «Alle filer».
    await side.evaluate((id) => (location.hash = `#/samtale/${id}`), forberedt.okt);
    const knapp = side.locator('button[aria-label="Filer"]').first();
    if ((await knapp.count()) && (await knapp.getAttribute("aria-pressed")) !== "true") await knapp.click();
    const fil = side.locator('aside[aria-label="Filer"]').getByText("royk.pdf", { exact: true }).first();
    try {
      await fil.click({ timeout: 8000 });
    } catch {}
    iPanelet = await vent(ramme, 8000);
  }
  const panelFinnes = await harPanel();
  if (!iPanelet && !panelFinnes) {
    console.log("merk: panelet «Filer» finnes ikke i dette bygget. PDF-en vises i en <iframe> slik panelet gjør.");
    await side.evaluate((url) => {
      const f = document.createElement("iframe");
      // Som panelet: Chromiums PDF-visning tilpasset bredden, uten miniatyrkolonnen (navpanes=0).
      f.src = `${url}#page=1&view=FitH&navpanes=0`;
      f.title = "royk.pdf";
      f.style.cssText = "position:fixed;right:0;top:0;width:clamp(400px,40vw,640px);height:100vh;border:0;border-left:1px solid #8885;z-index:99999";
      document.body.append(f);
    }, info.url);
  }
  const vises = await vent(ramme, 8000);
  sjekk(vises, `PDF-en vises ${iPanelet ? "i panelet «Filer»" : panelFinnes ? "IKKE i panelet «Filer»" : "i en <iframe> (uten panel)"}`);
  if (panelFinnes) sjekk(iPanelet, "PDF-en åpnes i panelet «Filer»");
  if (vises) {
    // Chromiums PDF-visning lager en egen ramme for visningen (chrome-extension://…). Uten den er rammen tom eller blokkert.
    let pdfvisning = false;
    const frist = Date.now() + 15_000;
    while (!pdfvisning && Date.now() < frist) {
      pdfvisning = side.frames().some((f) => f.url().startsWith("chrome-extension://")) || (await pdfMaal()).length > 0;
      if (!pdfvisning) await new Promise((r) => setTimeout(r, 250));
    }
    sjekk(pdfvisning, "Chromiums PDF-visning er lastet i rammen (uten plugins: true)");
    await side.waitForTimeout(1500);
    const bilde = path.join(utmappe, `pdf-${navn}.png`);
    await side.screenshot({ path: bilde });
    console.log(`skjermbilde: ${bilde}`);
  }

  // «Last ned»: rett i Nedlastinger, uten dialog, og «leiv:nedlastet» til siden. To ganger gir «royk (2).pdf».
  const lastNed = (href, ms = 15_000) =>
    side.evaluate(
      ([href, ms]) =>
        new Promise((resolve) => {
          const app = window.leivApp;
          let stopp = () => {};
          const t = setTimeout(() => {
            stopp();
            resolve(null);
          }, ms);
          stopp = app.onNedlastet((n) => {
            clearTimeout(t);
            stopp();
            resolve(n);
          });
          const a = document.createElement("a");
          a.href = href;
          a.download = "";
          document.body.append(a);
          a.click();
          a.remove();
        }),
      [href, ms],
    );
  const forste = await lastNed(info.nedlasting);
  sjekk(forste?.navn === "royk.pdf" && /^[0-9a-f-]{36}$/.test(forste?.id ?? ""), `«Last ned» gir leiv:nedlastet ${JSON.stringify(forste)}`);
  const lagret = path.join(nedlastinger, "royk.pdf");
  sjekk(fs.existsSync(lagret) && fs.readFileSync(lagret).equals(PDF), "filen ligger i Nedlastinger med samme innhold");
  if (process.platform === "darwin" || process.platform === "win32") sjekk(harKarantenemerke(lagret), "filen har merket «lastet ned fra nettet»");
  if (panelFinnes) {
    // Meldingen i siden: «Lagret i Nedlastinger» med «Vis i Finder» / «Vis i Filutforsker» / «Vis i mappe».
    const melding = side.locator(".fv-nedlastet-liste").getByText("Lagret i Nedlastinger").first();
    const vist = await melding.waitFor({ state: "visible", timeout: 5000 }).then(
      () => true,
      () => false,
    );
    const visKnapp = await side.locator(".fv-nedlastet-liste").getByRole("button", { name: /^Vis i (Finder|Filutforsker|mappe)$/ }).count();
    sjekk(vist && visKnapp > 0, `siden viser «Lagret i Nedlastinger» med knappen «Vis i …» (${visKnapp} knapp)`);
  }
  const andre = await lastNed(info.nedlasting);
  sjekk(andre?.navn === "royk (2).pdf" && fs.existsSync(path.join(nedlastinger, "royk (2).pdf")), `andre nedlasting heter «royk (2).pdf» (${andre?.navn})`);
  sjekk(
    (await side.evaluate(async () => {
      try {
        return (await window.leivApp.visNedlasting("finnes-ikke")) === undefined;
      } catch {
        return false;
      }
    })) === true,
    "visNedlasting med ukjent id gjør ingenting",
  );
  // Andre nedlastinger (her en blob-adresse) avvises.
  const blob = await side.evaluate(() => {
    const u = URL.createObjectURL(new Blob(["hei"], { type: "text/plain" }));
    return u;
  });
  const avvist = await lastNed(blob, 3000);
  const iMappen = fs.readdirSync(nedlastinger).sort();
  sjekk(avvist === null && JSON.stringify(iMappen) === JSON.stringify(["royk (2).pdf", "royk.pdf"]), `andre nedlastinger avvises (Nedlastinger: ${JSON.stringify(iMappen)})`);

  // Navigeringsvern: en filadresse kan ikke erstatte grensesnittet eller åpne et nytt vindu med broen.
  const forAdresse = side.url();
  const vinduerFor = sider().length;
  const apnet = await side.evaluate((url) => {
    const w = window.open(url, "_blank");
    return w === null;
  }, info.url);
  await side.evaluate((url) => {
    location.href = url;
  }, info.url);
  await side.waitForTimeout(1500);
  const etter = new URL(side.url());
  sjekk(!etter.pathname.startsWith("/api/") && etter.origin === new URL(forAdresse).origin, `navigering til /api/fil/ stoppes (${etter.pathname})`);
  sjekk(apnet && sider().length === vinduerFor, `window.open til /api/fil/ gir ikke et nytt vindu (${sider().length} vinduer)`);
  sjekk(await side.evaluate(() => typeof window.leivApp?.onNedlastet === "function"), "grensesnittet og broen er der fortsatt");

  // «Vis i mappe» via serveren til hovedprosessen og tilbake (bare på Linux: på Mac og Windows ville Finder og
  // Filutforsker åpnet seg).
  if (process.platform === "linux") {
    const svar = await side.evaluate(async (id) => {
      const r = await fetch(`/api/okter/${id}/filer/apne`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-leiv-token": localStorage.getItem("leiv-okt") ?? "" },
        body: JSON.stringify({ sti: "royk.pdf", handling: "vis-i-mappe" }),
      });
      return { status: r.status, data: await r.json().catch(() => null) };
    }, forberedt.okt);
    sjekk(svar.status === 200 && svar.data?.ok === true, `«Vis i mappe» går til appen og tilbake (${svar.status} ${JSON.stringify(svar.data)})`);
  }
  console.log(`filsteget tok ${Date.now() - t0} ms`);
}

/* ---------- Visningssteget ---------- */

/**
 * Visningsrammene i appen: figuren og agentens HTML lastes fra
 * visningstjeneren i en sandkasseramme, angrepssiden når ingenting utenfor, en ramme som henger stopper ikke Leiv,
 * WebGL er av, WebRTC fra siden når ikke STUN- og TURN-tjenerne (kjør gjerne en passiv lytter
 * samtidig), og «Lagre bilde» lagrer en PNG i Nedlastinger.
 */
async function visningssteg(side) {
  const t0 = Date.now();
  const forberedt = await side.evaluate(async (mappe) => {
    const nokkel = localStorage.getItem("leiv-okt") ?? "";
    const post = async (sti, kropp) => {
      const r = await fetch(sti, { method: "POST", headers: { "content-type": "application/json", "x-leiv-token": nokkel }, body: JSON.stringify(kropp) });
      return r.json().catch(() => null);
    };
    const status = await (await fetch("/api/filvisning/status", { headers: { "x-leiv-token": nokkel } })).json();
    const okt = await post("/api/okter", { arbeidsmappe: mappe });
    const oppslag = await post(`/api/okter/${okt.id}/filer/oppslag`, { stier: ["figurer/bnp.vl.json", "angrep.html", "lokke.html", "webgl.html"] });
    return { status, filer: oppslag?.filer ?? {} };
  }, filer);
  // Figurbarnet virker med tillatelsesmodellen i Node. Uten den tegner ikke Leiv figurer, og status.figurer er false.
  sjekk(forberedt.status?.figurer === true, `figurbarnet virker med tillatelsesmodellen (figurer: ${forberedt.status?.figurer})`);
  const port = forberedt.status?.visning?.port;
  sjekk(Number.isInteger(port), `visningstjeneren kjører (port ${port})`);
  if (!port) return;
  // En ramme slik Visningsramme lager den, med håndtrykket «leiv-kanal». Svarene fra rammen telles i siden (bare i testen).
  const lagRamme = (vis, id) =>
    side.evaluate(
      ([src, id]) => {
        window.__royk ??= {};
        const r = (window.__royk[id] = { meldinger: [], last: false });
        const f = document.createElement("iframe");
        f.setAttribute("sandbox", "allow-scripts");
        f.setAttribute("referrerpolicy", "no-referrer");
        f.dataset.rammeId = id;
        f.style.cssText = "position:fixed;left:0;bottom:0;width:480px;height:320px;border:1px solid #8885;z-index:99999;background:#fff";
        f.addEventListener("load", () => {
          r.last = true;
          const k = new MessageChannel();
          k.port1.onmessage = (e) => r.meldinger.push(e.data?.type);
          f.contentWindow.postMessage("leiv-kanal", "*", [k.port2]);
        });
        f.src = src;
        document.body.append(f);
      },
      [`http://vis.localhost:${port}${vis}?tema=lys`, id],
    );
  const tilstand = (id) => side.evaluate((id) => window.__royk?.[id], id);
  const fjern = (id) => side.evaluate((id) => document.querySelector(`iframe[data-ramme-id="${id}"]`)?.remove(), id);

  const figur = forberedt.filer["figurer/bnp.vl.json"];
  sjekk(Boolean(figur?.vis), `figuren har en adresse på visningstjeneren (${figur?.vis ? "ja" : JSON.stringify(figur)})`);
  if (figur?.vis) {
    await lagRamme(figur.vis, "figur");
    await side.waitForTimeout(4000);
    const t = await tilstand("figur");
    sjekk(t?.meldinger.includes("klar"), `figuren tegnes i rammen (${JSON.stringify(t?.meldinger.slice(0, 4))})`);
    await fjern("figur");
  }
  const angrep = forberedt.filer["angrep.html"];
  if (angrep?.vis) {
    await lagRamme(angrep.vis, "angrep");
    await side.waitForTimeout(9000);
    const ramme = side.frames().find((f) => f.url().includes("/vis/html/"));
    const resultater = await ramme?.title().catch(() => "") ?? "";
    sjekk(/"webrtc","låst"/.test(resultater), `WebRTC er låst i rammen (${resultater.slice(0, 160)})`);
    sjekk(/"leivApp","undefined\/SecurityError"/.test(resultater), "rammen når ikke broen (window.leivApp)");
    sjekk(/"rammer-fjernet","0"/.test(resultater), "nestede rammer fjernes");
    const t = await tilstand("angrep");
    sjekk(t?.meldinger.includes("klar"), "angrepssiden kjøres i appen (klar)");
    sjekk(new URL(side.url()).hostname === "127.0.0.1", `Leiv ble ikke navigert bort (${new URL(side.url()).origin})`);
    await fjern("angrep");
  }
  const webgl = forberedt.filer["webgl.html"];
  if (webgl?.vis) {
    await lagRamme(webgl.vis, "webgl");
    await side.waitForTimeout(2000);
    const ramme = side.frames().find((f) => f.url().includes("/vis/html/"));
    const tittel = await ramme?.title().catch(() => "");
    sjekk(tittel === "webgl=null", `WebGL er av i rammen («${tittel}»)`);
    await fjern("webgl");
  }
  sjekk((await side.evaluate(() => String(document.createElement("canvas").getContext("webgl")))) === "null", "WebGL er av i Leivs side");
  // WebRTC fra Leivs egen side: ingen UDP (policyen) og ingen TCP (den døde mellomtjeneren).
  const webrtc = await side.evaluate(async (lekk) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.9:3478" }, { urls: "stun:192.0.2.1:3478" }, { urls: "turn:127.0.0.9:3479?transport=tcp", username: "u", credential: "x" }, { urls: `turn:turn.${lekk}:3479?transport=tcp`, username: "u", credential: "x" }] });
    pc.createDataChannel("d");
    const typer = [];
    pc.onicecandidate = (e) => e.candidate && typer.push(e.candidate.type);
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((r) => setTimeout(r, 4000));
    pc.close();
    return typer;
  }, LEKK);
  sjekk(!webrtc.includes("srflx") && !webrtc.includes("relay"), `WebRTC fikk ingen STUN- eller TURN-kandidater (${webrtc.join(", ") || "ingen"})`);
  const lokke = forberedt.filer["lokke.html"];
  if (lokke?.vis) {
    await lagRamme(lokke.vis, "lokke");
    await side.waitForTimeout(3000);
    const tid = Date.now();
    const svar = await Promise.race([side.evaluate(() => 1 + 1), new Promise((r) => setTimeout(() => r("tidsavbrudd"), 3000))]);
    sjekk(svar === 2 && Date.now() - tid < 1000, `Leiv svarer mens rammen henger (${Date.now() - tid} ms)`);
    await fjern("lokke");
  }
  // «Lagre bilde»: et skjermbilde fra hovedprosessen til Nedlastinger.
  const for_ = fs.existsSync(nedlastinger) ? fs.readdirSync(nedlastinger) : [];
  const lagret = await side.evaluate(() => window.leivApp?.lagreBildeAvRamme?.({ x: 0, y: 0, bredde: 320, hoyde: 200 }, "royk-bilde"));
  await side.waitForTimeout(500);
  const nye = (fs.existsSync(nedlastinger) ? fs.readdirSync(nedlastinger) : []).filter((f) => !for_.includes(f));
  const png = nye.find((f) => /^royk-bilde.*\.png$/.test(f));
  sjekk(lagret?.ok === true && Boolean(png) && fs.readFileSync(path.join(nedlastinger, png)).readUInt32BE(0) === 0x89504e47, `«Lagre bilde» lagret ${png ?? "ingenting"} (${JSON.stringify(lagret)})`);
  const feilRekt = await side.evaluate(() => window.leivApp?.lagreBildeAvRamme?.({ x: "x", y: 0, bredde: 1, hoyde: 1 }, "x"));
  sjekk(feilRekt?.ok === false, "«Lagre bilde» avviser et ugyldig område");
  console.log(`visningssteget tok ${Date.now() - t0} ms`);
}

/**
 * Bredden på bildene bak nordlyset i oppstartsvinduet (0 for et bilde som ikke lastes, ingen når Chromium viser en
 * feilside), eller null når vinduet lukket seg før sjekken.
 */
async function nordlysbilder(oppstart) {
  try {
    await oppstart.waitForLoadState("load", { timeout: 5000 });
    return await oppstart.evaluate(() =>
      Promise.all(
        [...document.querySelectorAll(".lag")].map(
          (lag) =>
            new Promise((ferdig) => {
              const url = /url\("(.*)"\)/.exec(getComputedStyle(lag).backgroundImage)?.[1];
              if (!url) return ferdig(0);
              const bilde = new Image();
              bilde.onload = () => ferdig(bilde.naturalWidth);
              bilde.onerror = () => ferdig(0);
              bilde.src = url;
            }),
        ),
      ),
    );
  } catch {
    return null;
  }
}

/** com.apple.quarantine på macOS, Zone.Identifier med sone 3 eller 4 på Windows. */
function harKarantenemerke(fil) {
  try {
    if (process.platform === "darwin") return spawnSync("/usr/bin/xattr", ["-p", "com.apple.quarantine", fil]).status === 0;
    if (process.platform === "win32") return /^ZoneId=[34]\s*$/m.test(fs.readFileSync(`${fil}:Zone.Identifier`, "utf8"));
  } catch {}
  return false;
}

/** Rammene til Chromiums PDF-visning, sett fra DevTools-protokollen. */
async function pdfMaal() {
  try {
    const okt = await nettleser.newBrowserCDPSession();
    const { targetInfos } = await okt.send("Target.getTargets");
    await okt.detach().catch(() => {});
    return targetInfos.filter((t) => t.url.startsWith("chrome-extension://") || /pdf/i.test(t.type));
  } catch {
    return [];
  }
}

/** En liten, gyldig PDF på én side med Helvetica (WinAnsi, så æøå skrives som \346, \370 og \345). */
function lagPdf(linjer) {
  const tekst = linjer.map((l, i) => `BT /F1 ${i ? 20 : 32} Tf 72 ${760 - i * 48} Td (${l}) Tj ET`).join("\n");
  const objekter = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(tekst, "latin1")} >>\nstream\n${tekst}\nendstream`,
  ];
  let ut = "%PDF-1.4\n";
  const plass = [];
  objekter.forEach((o, i) => {
    plass.push(Buffer.byteLength(ut, "latin1"));
    ut += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(ut, "latin1");
  ut += `xref\n0 ${objekter.length + 1}\n0000000000 65535 f \n${plass.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  ut += `trailer\n<< /Size ${objekter.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(ut, "latin1");
}
