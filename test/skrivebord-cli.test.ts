/**
 * Serveren i skrivebordsappen («leiv start --skrivebord») og kommandolinjens --help/--version («leiv --help» skal
 * skrive hjelpen, ikke starte serveren).
 * Prosessene startes med fork() og IPC, akkurat som app/main.ts gjør (med tsx for å lese kildekoden).
 * Porter: 7841–7846 og 6950–6959 (ingen ledig port).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tolkArgumenter, posisjonelle } from "../src/argumenter.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(REPO, "src", "cli.ts");
const BARN = path.join(REPO, "test", "skrivebord-barn.ts");
const pakkeversjon = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skrivebord-"));
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren lager ved oppstart) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-skrivebord-hjem-"));
after(() => {
  fs.rmSync(hjem, { recursive: true, force: true });
  fs.rmSync(brukerhjem, { recursive: true, force: true });
});

/** Miljøet til barneprosessene: eget LEIV_HJEM og HOME, ingen nøkler, ikke skallmiljøet. Prøv også å arve den gamle Electron-innstillingen. */
function miljo(ekstra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LEIV_HJEM: hjem, HOME: brukerhjem, USERPROFILE: brukerhjem, LEIV_INGEN_SKALLMILJO: "1", ELECTRON_RUN_AS_NODE: "1", ...ekstra };
  for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "npm_config_cafile", "NODE_TEST_CONTEXT", "LEIV_PORT"]) if (!(k in ekstra)) delete env[k];
  return env;
}

type Melding = { type: string; [k: string]: unknown };

/** Starter en prosess med IPC og samler meldingene. `vent(type)` venter på neste melding av typen. */
function startBarn(fil: string, args: string[], env: NodeJS.ProcessEnv) {
  const barn = fork(fil, args, { execArgv: ["--import", "tsx"], env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const meldinger: Melding[] = [];
  const ventende: { type: string; resolve: (m: Melding) => void }[] = [];
  let utdata = "";
  barn.stdout?.on("data", (d) => (utdata += d));
  barn.stderr?.on("data", (d) => (utdata += d));
  barn.on("message", (m: Melding) => {
    const i = ventende.findIndex((v) => v.type === m.type);
    if (i >= 0) ventende.splice(i, 1)[0].resolve(m);
    else meldinger.push(m);
  });
  const vent = (type: string, ms = 20_000) =>
    new Promise<Melding>((resolve, reject) => {
      const i = meldinger.findIndex((m) => m.type === type);
      if (i >= 0) return resolve(meldinger.splice(i, 1)[0]);
      const t = setTimeout(() => reject(new Error(`Fikk ikke «${type}» innen ${ms} ms. Utdata:\n${utdata}`)), ms);
      ventende.push({ type, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  const avsluttet = new Promise<number | null>((resolve) => barn.on("exit", (kode) => resolve(kode)));
  return { barn, vent, avsluttet, utdata: () => utdata };
}

const medFrist = <T>(p: Promise<T>, ms: number, hva: string) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${hva} tok mer enn ${ms} ms`)), ms))]);

const nokkelfil = (port: number) => path.join(hjem, "tmp", `nokkel-${port}`);

async function brukKode(port: number, kode: string) {
  const r = await fetch(`http://127.0.0.1:${port}/?kode=${encodeURIComponent(kode)}`, { redirect: "manual" });
  return { status: r.status, kapsel: r.headers.get("set-cookie") ?? "", til: r.headers.get("location") ?? "" };
}

function drep(b: ChildProcess) {
  if (b.exitCode === null) b.kill("SIGKILL");
}

/* ---------- Kommandolinjen ---------- */

test("tolkArgumenter: --help og --version gjelder uansett hvor de står, og starter ikke Leiv", () => {
  assert.deepEqual(tolkArgumenter(["--help"]), { kommando: "hjelp", resten: [] });
  assert.deepEqual(tolkArgumenter(["-h"]), { kommando: "hjelp", resten: [] });
  assert.deepEqual(tolkArgumenter(["--hjelp"]), { kommando: "hjelp", resten: [] });
  assert.deepEqual(tolkArgumenter(["start", "--help"]), { kommando: "hjelp", resten: [] });
  assert.deepEqual(tolkArgumenter(["--version"]), { kommando: "versjon", resten: [] });
  assert.deepEqual(tolkArgumenter(["-v"]), { kommando: "versjon", resten: [] });
  assert.deepEqual(tolkArgumenter(["--port", "4791", "--versjon"]), { kommando: "versjon", resten: [] });
  // Verdien til et valg er ikke et valg: en mappe som heter «-h».
  assert.deepEqual(tolkArgumenter(["kjor", "--mappe", "-h", "oppdrag"]), { kommando: "kjor", resten: ["oppdrag"] });
  assert.deepEqual(tolkArgumenter([]), { kommando: "start", resten: [] });
  assert.deepEqual(tolkArgumenter(["--ikke-apne"]), { kommando: "start", resten: [] });
  assert.deepEqual(tolkArgumenter(["start", "--skrivebord", "--port", "4795"]), { kommando: "start", resten: [] });
  assert.deepEqual(tolkArgumenter(["vask", "fil.txt", "--stil", "formell", "--nynorsk"]), { kommando: "vask", resten: ["fil.txt"] });
  assert.deepEqual(tolkArgumenter(["lov", "vis", "forvaltningsloven", "24"]), { kommando: "lov", resten: ["vis", "forvaltningsloven", "24"] });
});

test("tolkArgumenter: et ukjent valg meldes, så en skrivefeil ikke starter serveren", () => {
  assert.equal(tolkArgumenter(["--hjlep"]).ukjentValg, "--hjlep");
  assert.equal(tolkArgumenter(["start", "--porten", "1"]).ukjentValg, "--porten");
  assert.equal(tolkArgumenter(["--stil", "--rar"]).ukjentValg, undefined); // verdien til --stil
  assert.deepEqual(posisjonelle(["--port", "1", "a", "--full", "b"]), ["a", "b"]);
});

test("leiv --help, -h og --version skriver ut og avslutter uten å starte serveren", () => {
  const tomtHjem = path.join(hjem, "ikke-laget");
  const kjor = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], { env: miljo({ LEIV_HJEM: tomtHjem }), encoding: "utf8", timeout: 20_000 });
  for (const a of ["--help", "-h", "hjelp"]) {
    const r = kjor(a);
    assert.equal(r.status, 0, `${a}: ${r.stderr}`);
    assert.match(r.stdout, /Bruk:/);
    assert.match(r.stdout, /--help/);
    assert.doesNotMatch(r.stdout + r.stderr, /Leiv kjører på/);
  }
  for (const a of ["--version", "versjon", "-v"]) {
    const r = kjor(a);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), `leiv ${pakkeversjon}`);
  }
  // --version lager ikke datamappen (sikreDatamappe kommer etterpå).
  assert.equal(fs.existsSync(tomtHjem), false);
  const ukjent = kjor("--hjlep");
  assert.equal(ukjent.status, 1);
  assert.match(ukjent.stderr, /Ukjent valg «--hjlep»/);
  assert.doesNotMatch(ukjent.stdout + ukjent.stderr, /Leiv kjører på/);
});

test("start --skrivebord uten app (ingen IPC) avslutter med en norsk feilmelding", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", CLI, "start", "--skrivebord", "--port", "7846"], { env: miljo(), encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /brukes bare av skrivebordsappen/);
  assert.equal(fs.existsSync(nokkelfil(7846)), false);
});

/* ---------- start --skrivebord med IPC ---------- */

test("start --skrivebord: klar med port og engangskode, ny-kode, arbeider? og stopp", { timeout: 60_000 }, async () => {
  const p = startBarn(CLI, ["start", "--skrivebord", "--port", "7841"], miljo());
  try {
    const klar = await p.vent("klar");
    assert.equal(klar.port, 7841);
    assert.equal(klar.versjon, pakkeversjon);
    assert.match(String(klar.engangskode), /^[A-Za-z0-9_-]{16,}$/);
    assert.ok(fs.existsSync(nokkelfil(7841)), "nøkkelfilen skal finnes mens serveren kjører");

    // Engangskoden gir en øktnøkkel i fragmentet (/#okt=…), én gang. Ingen informasjonskapsel med nøkkel.
    const forste = await brukKode(7841, String(klar.engangskode));
    assert.equal(forste.status, 302);
    const okt = /^\/#okt=([A-Za-z0-9_-]{32})$/.exec(forste.til)?.[1];
    assert.ok(okt, forste.til);
    assert.match(forste.kapsel, /^leiv_token=; Path=\/; Max-Age=0/);
    assert.equal((await fetch("http://127.0.0.1:7841/api/tilgang", { headers: { "x-leiv-token": okt } })).status, 200);
    assert.equal((await fetch("http://127.0.0.1:7841/api/tilgang")).status, 401);
    assert.equal((await brukKode(7841, String(klar.engangskode))).status, 401);

    p.barn.send({ type: "ny-kode" });
    const ny = await p.vent("kode");
    assert.notEqual(ny.engangskode, klar.engangskode);
    assert.equal((await brukKode(7841, String(ny.engangskode))).status, 302);

    p.barn.send({ type: "arbeider?" });
    assert.deepEqual(await p.vent("arbeider"), { type: "arbeider", turer: 0, kjoringer: 0 });

    p.barn.send({ type: "stopp" });
    assert.equal(await medFrist(p.avsluttet, 8000, "stopp"), 0);
    assert.equal(fs.existsSync(nokkelfil(7841)), false, "nøkkelfilen skal være fjernet");
  } finally {
    drep(p.barn);
  }
});

test("skrivebordsserveren tar imot hvelvet én gang over appens egen kanal", { timeout: 45_000 }, async t => {
  const profil = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kanalhvelv-"));
  t.after(() => fs.rmSync(profil, { recursive: true, force: true }));
  const id = randomUUID();
  const nokkel = randomBytes(32).toString("base64");
  fs.writeFileSync(path.join(profil, "nokkelring.id"), id);
  fs.writeFileSync(path.join(profil, "apphvelv.bin"), randomBytes(32));
  const p = startBarn(CLI, ["start", "--skrivebord", "--port", "7846"], miljo({ LEIV_APPHVELV: "1", LEIV_HJEM: profil }));
  t.after(() => drep(p.barn));
  assert.deepEqual(await p.vent("be-om-hvelv"), { type: "be-om-hvelv" });
  p.barn.send({ type: "apphvelv", id, nokkel });
  const klar = await p.vent("klar");
  assert.equal((await brukKode(Number(klar.port), String(klar.engangskode))).status, 302);
  const lagret = fs.readFileSync(path.join(profil, "tmp", "nokkel-" + klar.port), "utf8");
  assert.ok(lagret.startsWith("Leiv-hvelv-1:") && !lagret.includes(nokkel));
  assert.ok(!p.utdata().includes(nokkel));
  assert.equal(fs.readdirSync(profil).some(n => n.startsWith(".test-ring-")), false);
  p.barn.send({ type: "stopp" });
  assert.equal(await p.avsluttet, 0);
});

test("start --skrivebord: serveren stopper når appen er borte (disconnect)", { timeout: 60_000 }, async () => {
  const p = startBarn(CLI, ["start", "--skrivebord", "--port", "7842"], miljo());
  try {
    await p.vent("klar");
    p.barn.disconnect();
    assert.equal(await medFrist(p.avsluttet, 8000, "disconnect"), 0);
    assert.equal(fs.existsSync(nokkelfil(7842)), false);
  } finally {
    drep(p.barn);
  }
});

test("start --skrivebord: tar neste ledige port når den første er opptatt", { timeout: 60_000 }, async () => {
  const opptatt = net.createServer();
  await new Promise<void>((r) => opptatt.listen(7843, "127.0.0.1", () => r()));
  const p = startBarn(CLI, ["start", "--skrivebord", "--port", "7843"], miljo());
  try {
    const klar = await p.vent("klar");
    assert.equal(klar.port, 7844);
    p.barn.send({ type: "stopp" });
    assert.equal(await medFrist(p.avsluttet, 8000, "stopp"), 0);
  } finally {
    drep(p.barn);
    opptatt.close();
  }
});

test("serveren i appen: ELECTRON_RUN_AS_NODE fjernes, systemets sertifikater, varsler og autostart går til appen", { timeout: 60_000 }, async () => {
  const p = startBarn(BARN, [], miljo({ FORSTE_PORT: "7845" }));
  // Testen spiller appen: svarer på varsel og autostart slik app/main.ts gjør.
  let autostartPa = false;
  const sendtTilApp: Melding[] = [];
  p.barn.on("message", (m: Melding) => {
    sendtTilApp.push(m);
    if (m.type === "varsel") p.barn.send({ type: "varsel-levert", id: m.id, levert: true });
    if (m.type === "autostart") {
      if (m.handling !== "status") autostartPa = m.handling === "pa";
      p.barn.send({ type: "autostart-svar", id: m.id, pa: autostartPa, stottet: true });
    }
  });
  try {
    const klar = await p.vent("klar");
    p.barn.send({ type: "miljo?" });
    const m = await p.vent("miljo");
    assert.equal(m.ELECTRON_RUN_AS_NODE, null, "ELECTRON_RUN_AS_NODE skal ikke arves av agentene");
    assert.equal(m.LEIV_SKRIVEBORD, "1");
    assert.equal(m.npm_config_cafile, path.join(hjem, "tmp", "ca-sertifikater.pem"));
    assert.match(fs.readFileSync(String(m.npm_config_cafile), "utf8"), /BEGIN CERTIFICATE/);
    if (process.platform !== "win32") assert.equal(fs.statSync(String(m.npm_config_cafile)).mode & 0o777, 0o600);

    const api = (sti: string, init: RequestInit = {}) =>
      fetch(`http://127.0.0.1:${klar.port}/api${sti}`, {
        ...init,
        headers: { "x-leiv-token": String(m.token), "content-type": "application/json", ...(init.headers ?? {}) },
      });

    // Arbeidsflaten kobler til hendelsene og melder seg (GET /api/varsler), så kommer testvarselet.
    const hendelser = await fetch(`http://127.0.0.1:${klar.port}/api/hendelser`, { headers: { "x-leiv-token": String(m.token) } });
    const leser = hendelser.body!.getReader();
    const status = await (await api("/varsler")).json();
    assert.equal(status.kanal, "app");
    const test = await (await api("/varsler/test", { method: "POST", body: "{}" })).json();
    assert.equal(test.kanal, "app");
    assert.equal(test.systemvarsel, "levert");
    assert.equal(test.melding, "Testvarselet er sendt.");
    const varsel = sendtTilApp.find((x) => x.type === "varsel");
    assert.ok(varsel, "appen skal få varselet");
    assert.equal(varsel.tittel, "Leiv");
    let tekst = "";
    const t0 = Date.now();
    while (!tekst.includes('"type":"varsel"') && Date.now() - t0 < 5000) {
      const { value, done } = await leser.read();
      if (done) break;
      tekst += new TextDecoder().decode(value);
    }
    await leser.cancel();
    assert.match(tekst, /"type":"varsel".*"kanal":"app".*"systemvarsel":"levert".*"test":true/);

    // Autostart i appen: påloggingsoppføringen «Leiv», ikke en LaunchAgent med Electron-binæren.
    const pa = await (await api("/autostart", { method: "POST", body: JSON.stringify({ pa: true }) })).json();
    assert.equal(pa.ok, true);
    assert.equal(pa.metode, "app");
    assert.match(pa.melding, /«Leiv»/);
    assert.equal(pa.status.pa, true);
    const av = await (await api("/autostart", { method: "POST", body: JSON.stringify({ pa: false }) })).json();
    assert.equal(av.ok, true);
    assert.equal(av.status.pa, false);
    assert.ok(sendtTilApp.some((x) => x.type === "autostart" && x.handling === "pa"));

    p.barn.send({ type: "stopp" });
    assert.equal(await medFrist(p.avsluttet, 8000, "stopp"), 0);
  } finally {
    drep(p.barn);
  }
});

test("start --skrivebord: sender «feil» med veien videre (LEIV_PORT) og avslutter med 1 når ingen port er ledig", { timeout: 60_000 }, async () => {
  const opptatte: net.Server[] = [];
  for (let port = 6950; port < 6960; port++) {
    const s = net.createServer();
    await new Promise<void>((r, avvis) => s.once("error", avvis).listen(port, "127.0.0.1", () => r()));
    opptatte.push(s);
  }
  const p = startBarn(CLI, ["start", "--skrivebord", "--port", "6950"], miljo());
  try {
    const feil = await p.vent("feil");
    assert.equal(
      feil.melding,
      "Fant ingen ledig port mellom 6950 og 6959. Portene brukes av andre programmer, kanskje av andre brukere på maskinen. Velg en annen første port med miljøvariabelen LEIV_PORT (for eksempel LEIV_PORT=7950), og start Leiv på nytt.",
    );
    assert.equal(await medFrist(p.avsluttet, 8000, "avslutning"), 1);
  } finally {
    drep(p.barn);
    for (const s of opptatte) s.close();
  }
});

test("en eldre tjeneste gir oppgraderingshjelp i appen, og automatisk oppstart kan slås av", { timeout: 60_000 }, async (t) => {
  const profil = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-eldre-tjeneste-"));
  t.after(() => fs.rmSync(profil, { recursive: true, force: true }));
  const server = net.createServer(sokkel => sokkel.end());
  await new Promise<void>((svar, feil) => server.once("error", feil).listen(0, "127.0.0.1", svar));
  t.after(() => new Promise<void>((svar, feil) => server.close(e => e ? feil(e) : svar())));
  const { port } = server.address() as net.AddressInfo;
  const fil = path.join(profil, "nokler.json");
  const tidligere = JSON.stringify({ eksempel: "bare for prøven" });
  fs.mkdirSync(path.join(profil, "tmp"));
  fs.writeFileSync(path.join(profil, "tmp", `nokkel-${port}`), "eldre prøvenøkkel");
  fs.writeFileSync(fil, tidligere);
  const p = startBarn(CLI, ["start", "--skrivebord"], miljo({ LEIV_HJEM: profil }));
  t.after(() => drep(p.barn));
  const feil = await p.vent("feil");
  assert.match(String(feil.melding), /leiv autostart av/);
  assert.equal(await medFrist(p.avsluttet, 8000, "avslutning"), 1);

  // Testen svarer som appen, slik at maskinens oppstartsinnstillinger aldri endres.
  const stopp = startBarn(CLI, ["autostart", "av"], miljo({ LEIV_HJEM: profil, LEIV_SKRIVEBORD: "1" }));
  t.after(() => drep(stopp.barn));
  const sporsmal = await stopp.vent("autostart");
  assert.equal(sporsmal.handling, "av");
  stopp.barn.send({ type: "autostart-svar", id: sporsmal.id, stottet: true, pa: false });
  assert.equal(await medFrist(stopp.avsluttet, 8000, "avslutning"), 0);
  assert.equal(fs.readFileSync(fil, "utf8"), tidligere);
  assert.equal(fs.existsSync(path.join(profil, "nokkelring.id")), false);
});

test("start --skrivebord: en ugyldig LEIV_PORT gir «feil» med en norsk melding", { timeout: 60_000 }, async () => {
  for (const verdi of ["99999", "abc"]) {
    const p = startBarn(CLI, ["start", "--skrivebord"], miljo({ LEIV_PORT: verdi }));
    try {
      const feil = await p.vent("feil");
      assert.equal(feil.melding, `LEIV_PORT må være et helt tall fra 1024 til 65526, men er «${verdi}». Leiv prøver porten og de ni neste.`);
      assert.equal(await medFrist(p.avsluttet, 8000, "avslutning"), 1);
    } finally {
      drep(p.barn);
    }
  }
});
