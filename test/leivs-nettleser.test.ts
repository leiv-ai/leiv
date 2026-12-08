/**
 * Leivs nettleser på som standard (src/koblinger/leivs-nettleser.ts): hvilken nettleser Leiv finner, når koblingen legges
 * til (én gang, og aldri igjen etter at den er slettet), forhåndslastingen av pakken uten nettleservindu, linjen modellen
 * får når nettleseren mangler, og rutene på serveren. Deteksjonen og forhåndslastingen er byttet ut, så testene verken
 * ser etter Chrome på maskinen eller laster ned fra npm.
 */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-leivs-nettleser-")));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = rot;
process.env.USERPROFILE = rot;
process.env.LEIV_INGEN_SKALLMILJO = "1";
// Ingen ekte Ollama: GET /status spør etter den.
process.env.OLLAMA_HOST = "127.0.0.1:9";
fs.mkdirSync(process.env.LEIV_HJEM, { mode: 0o700 });
const arbeid = fs.mkdtempSync(path.join(rot, "arbeid-"));

const ln = await import("../src/koblinger/leivs-nettleser.ts");
const { lesKonfig, oppdaterKonfig } = await import("../src/konfig.ts");
const {
  listKoblinger, slettKobling, lukkKoblinger, koblingstekst, nettlesertilstand, NETTLESERTILSTAND, opprettKobling, eksterneMcp, NETTLESER_LASTES_NED,
  NETTLESER_IKKE_FERDIG, NETTLESER_INNLOGGING,
} = await import("../src/koblinger/index.ts");
const { PLAYWRIGHT_MCP_PAKKE } = await import("../src/koblinger/nettleser.ts");
const { laasKatalogstart, pakkebuffer } = await import("../src/koblinger/pakkestart.ts");
const pl = await import("../src/planlegger/planlegger.ts");
const { startServer } = await import("../src/server.ts");
type Kobling = import("../src/koblinger/typer.ts").Kobling;

after(async () => {
  await lukkKoblinger();
  fs.rmSync(rot, { recursive: true, force: true });
});

/* ---------- finnNettleser ---------- */

const maskin = (plattform: NodeJS.Platform, filer: string[], env: NodeJS.ProcessEnv = {}) => ({ plattform, env, finnes: (s: string) => filer.includes(s) });
const CHROME_MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const EDGE_MAC = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";

test("finnNettleser på Mac og Linux: Chrome før Edge, bare Edge og ingen", () => {
  assert.equal(ln.finnNettleser(maskin("darwin", [CHROME_MAC, EDGE_MAC])), "chrome");
  assert.equal(ln.finnNettleser(maskin("darwin", [EDGE_MAC])), "msedge");
  assert.equal(ln.finnNettleser(maskin("darwin", [])), undefined);
  // Playwright ser ikke i ~/Applications, og det gjør heller ikke Leiv.
  assert.equal(ln.finnNettleser(maskin("darwin", [path.join(os.homedir(), CHROME_MAC)])), undefined);
  assert.equal(ln.finnNettleser(maskin("linux", ["/opt/google/chrome/chrome"])), "chrome");
  assert.equal(ln.finnNettleser(maskin("linux", ["/opt/microsoft/msedge/msedge"])), "msedge");
  assert.equal(ln.finnNettleser(maskin("linux", ["/usr/bin/google-chrome"])), undefined);
  // Andre plattformer har ingen av dem.
  assert.equal(ln.finnNettleser(maskin("freebsd", ["/opt/google/chrome/chrome"])), undefined);
});

test("finnNettleser på Windows: hver mappe Playwright bruker, også HOMEDRIVE, og uten forskjell på store og små bokstaver", () => {
  const chrome = "\\Google\\Chrome\\Application\\chrome.exe";
  const edge = "\\Microsoft\\Edge\\Application\\msedge.exe";
  const env = { LOCALAPPDATA: "C:\\Users\\kari\\AppData\\Local", ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)", HOMEDRIVE: "D:" };
  for (const mappe of ["C:\\Users\\kari\\AppData\\Local", "C:\\Program Files", "C:\\Program Files (x86)", "D:\\Program Files", "D:\\Program Files (x86)"]) {
    assert.equal(ln.finnNettleser(maskin("win32", [mappe + chrome], env)), "chrome", mappe);
    assert.equal(ln.finnNettleser(maskin("win32", [mappe + edge], env)), "msedge", mappe);
  }
  assert.equal(ln.finnNettleser(maskin("win32", ["C:\\Program Files" + edge, "C:\\Users\\kari\\AppData\\Local" + chrome], env)), "chrome");
  assert.equal(ln.finnNettleser(maskin("win32", [], env)), undefined);
  // Uten miljøet: ingen mapper å se i (Playwright filtrerer bort tomme verdier).
  assert.deepEqual(ln.nettleserstierFor("chrome", "win32", {}), ["undefined\\Program Files" + chrome, "undefined\\Program Files (x86)" + chrome]);
  // Stiene er de samme som i Playwright.
  assert.deepEqual(ln.nettleserstierFor("msedge", "linux", {}), ["/opt/microsoft/msedge/msedge"]);
  assert.deepEqual(ln.nettleserstierFor("chrome", "darwin", {}), [CHROME_MAC]);
});

/* ---------- sikreLeivsNettleser ---------- */

let forhandslastet = 0;
let installert: "chrome" | "msedge" | undefined = "chrome";
const valg = () => ({
  finn: () => installert,
  forhandslast: async () => {
    forhandslastet++;
  },
});
const sikre = () => ln.sikreLeivsNettleser(valg());

beforeEach(() => {
  forhandslastet = 0;
  installert = "chrome";
  oppdaterKonfig((k) => {
    k.koblinger = [];
    k.oppsettFullfort = true;
    delete k.leivsNettleser;
    delete k.leivsNettleserRad;
    delete k.vilkar;
  });
  for (const o of pl.listOppgaver()) pl.slettOppgave(o.id);
});

const nettlesere = () => listKoblinger().filter((k) => k.katalogId === "nettleser-egen");

test("venter til oppsettet er ferdig og vilkårene er godtatt", () => {
  oppdaterKonfig((k) => void (k.oppsettFullfort = false));
  assert.equal(sikre(), "venter");
  oppdaterKonfig((k) => void (k.oppsettFullfort = true));
  const env = process.env.LEIV_VILKAR;
  process.env.LEIV_VILKAR = "";
  try {
    assert.equal(sikre(), "venter");
  } finally {
    process.env.LEIV_VILKAR = env;
  }
  assert.equal(nettlesere().length, 0);
  assert.equal(lesKonfig().leivsNettleser, undefined);
  assert.equal(forhandslastet, 0);
});

test("med Chrome: legger til Leivs nettleser én gang, laster ned på forhånd og legger den aldri til igjen", async () => {
  assert.equal(sikre(), "lagt-til");
  const [k] = nettlesere();
  assert.ok(k);
  assert.equal(k.navn, "Leivs nettleser");
  assert.equal(k.type, "nettleser");
  assert.equal(k.aktiv, true);
  assert.equal(k.godkjenning, "endringer");
  assert.deepEqual(k.verdier, { nettleser: "chrome" });
  assert.equal(k.nettleser?.nettleser, "chrome");
  assert.equal(k.nettleser?.modus, "egen-profil");
  assert.equal(lesKonfig().leivsNettleser, "lagt-til");
  assert.equal(forhandslastet, 1);
  // Neste oppstart: ingenting nytt.
  assert.equal(sikre(), "fantes");
  assert.equal(nettlesere().length, 1);
  // Brukeren sletter den: Leiv legger den ikke til igjen.
  await slettKobling(k.id);
  assert.equal(sikre(), "fantes");
  assert.equal(nettlesere().length, 0);
});

test("bryteren av i veiviseren («av»): ingen kobling", () => {
  oppdaterKonfig((k) => void (k.leivsNettleser = "av"));
  assert.equal(sikre(), "av");
  assert.equal(nettlesere().length, 0);
  assert.equal(forhandslastet, 0);
});

test("en Leivs nettleser fra før, også slått av, gir «hadde»", () => {
  const k = opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "msedge" } });
  oppdaterKonfig((x) => void (x.koblinger[0].aktiv = false));
  assert.equal(sikre(), "fantes");
  assert.equal(lesKonfig().leivsNettleser, "hadde");
  assert.deepEqual(nettlesere().map((x) => x.id), [k.id]);
  assert.equal(forhandslastet, 0);
});

test("bare Edge: koblingen bruker msedge", () => {
  installert = "msedge";
  assert.equal(sikre(), "lagt-til");
  assert.equal(nettlesere()[0].nettleser?.nettleser, "msedge");
});

test("uten Chrome og Edge: ingen kobling og intet flagg, og neste oppstart med Chrome legger den til", () => {
  installert = undefined;
  assert.equal(sikre(), "mangler-nettleser");
  assert.equal(nettlesere().length, 0);
  assert.equal(lesKonfig().leivsNettleser, undefined);
  installert = "chrome";
  assert.equal(sikre(), "lagt-til");
});

test("en gammel «Min Chrome» virker ikke lenger, så Leivs nettleser legges til", () => {
  oppdaterKonfig((k) => {
    k.koblinger.push({
      id: "min-chrome-1",
      navn: "Min Chrome",
      type: "nettleser",
      aktiv: true,
      godkjenning: "endringer",
      katalogId: "nettleser-min-chrome",
      nettleser: { modus: "min-chrome", nettleser: "chrome" },
    } as Kobling);
  });
  assert.equal(ln.nettleserkoblingFinnes(), false);
  assert.equal(sikre(), "lagt-til");
  assert.equal(nettlesere().length, 1);
  assert.equal(listKoblinger().length, 2);
});

test("en annen Leiv-prosess la den til samtidig (409): «hadde»", () => {
  let forsteGang = true;
  const r = ln.sikreLeivsNettleser({
    finn: () => {
      // Kommer en annen prosess først mellom sjekken og opprettingen, avviser bareEn den andre koblingen.
      if (forsteGang) opprettKobling({ katalogId: "nettleser-egen", verdier: { nettleser: "chrome" } });
      forsteGang = false;
      return "chrome";
    },
    forhandslast: async () => void forhandslastet++,
  });
  assert.equal(r, "fantes");
  assert.equal(lesKonfig().leivsNettleser, "hadde");
  assert.equal(nettlesere().length, 1);
});

test("feil i forhåndslastingen stopper ikke oppstarten", async () => {
  const feil = console.error;
  const logget: string[] = [];
  console.error = (...a: unknown[]) => void logget.push(a.join(" "));
  try {
    assert.equal(ln.sikreLeivsNettleser({ finn: () => "chrome", forhandslast: () => { throw new Error("kastet"); } }), "lagt-til");
    oppdaterKonfig((k) => {
      k.koblinger = [];
      delete k.leivsNettleser;
    });
    assert.equal(ln.sikreLeivsNettleser({ finn: () => "chrome", forhandslast: () => Promise.reject(new Error("avvist")) }), "lagt-til");
    await new Promise((r) => setImmediate(r));
  } finally {
    console.error = feil;
  }
  assert.ok(logget.some((l) => l.includes("kastet")));
  assert.ok(logget.some((l) => l.includes("avvist")));
});

test("planlagte oppgaver uten egen liste over koblinger får nettleseren slått av, de andre er uendret", () => {
  const tidsplan = { type: "ukentlig" as const, klokkeslett: "07:30", dager: [1] };
  const uten = pl.opprettOppgave({ navn: "Uten liste", oppdrag: "Les e-post", arbeidsmappe: arbeid, tidsplan, avslatteVerktoy: ["kommandoer"] });
  const med = pl.opprettOppgave({ navn: "Med liste", oppdrag: "Les e-post", arbeidsmappe: arbeid, tidsplan, koblinger: ["noe"] });
  assert.equal(sikre(), "lagt-til");
  const id = nettlesere()[0].id;
  assert.deepEqual(pl.hentOppgave(uten.id)?.avslatteVerktoy, ["kommandoer", `kobling:${id}`]);
  assert.deepEqual(pl.hentOppgave(med.id)?.avslatteVerktoy, []);
  assert.deepEqual(pl.hentOppgave(med.id)?.koblinger, ["noe"]);
});

/* ---------- Forhåndslasting ---------- */

interface FalskProsess {
  kommando: string;
  argumenter: string[];
  valg: Record<string, unknown>;
  barn: ChildProcess;
  drept: string[];
}

function falskStart(vedStart: (p: FalskProsess) => void) {
  const startet: FalskProsess[] = [];
  const start = (kommando: string, argumenter: string[], valg: Record<string, unknown>) => {
    const barn = new EventEmitter() as ChildProcess & EventEmitter;
    const stderr = new PassThrough();
    Object.assign(barn, { stderr });
    const p: FalskProsess = { kommando, argumenter, valg, barn, drept: [] };
    (barn as unknown as { kill: (s: string) => boolean }).kill = (s: string) => {
      p.drept.push(s);
      setImmediate(() => barn.emit("close", null));
      return true;
    };
    startet.push(p);
    setImmediate(() => vedStart(p));
    return barn;
  };
  return { startet, start: start as unknown as NonNullable<Parameters<typeof ln.forhandslastNettleser>[0]>["start"] };
}

test("forhåndslastingen: start-npm med --version, samme låsefil og mappe som nettleseren, og ingen nettleser", async () => {
  const f = falskStart((p) => p.barn.emit("close", 0));
  const svar = await ln.forhandslastNettleser({ start: f.start, alltid: true });
  assert.deepEqual(svar, { ok: true });
  assert.equal(f.startet.length, 1);
  const [p] = f.startet;
  assert.equal(p.kommando, process.execPath);
  const i = p.argumenter.findIndex((a) => a.endsWith("start-npm.mjs"));
  assert.ok(i >= 0, p.argumenter.join(" "));
  // Låsefilen og mappen for pakken er de samme som når nettleseren startes (laasKatalogstart).
  const ekte = laasKatalogstart({ transport: "stdio", kommando: "npx", argumenter: ["-y", PLAYWRIGHT_MCP_PAKKE, "--browser", "chrome"] }, PLAYWRIGHT_MCP_PAKKE);
  const j = ekte.argumenter!.findIndex((a) => a.endsWith("start-npm.mjs"));
  assert.deepEqual(p.argumenter.slice(i, i + 4), ekte.argumenter!.slice(j, j + 4));
  assert.equal(p.argumenter[i + 2], pakkebuffer(PLAYWRIGHT_MCP_PAKKE));
  assert.ok(p.argumenter[i + 1].endsWith(path.join("pakker", "mcp", "npm-las.json")));
  assert.deepEqual(p.argumenter.slice(i + 4), ["--version"]);
  for (const a of ["--browser", "--user-data-dir", "--headless", "--isolated", "--proxy-server"]) assert.ok(!p.argumenter.includes(a), a);
  assert.equal(p.valg.shell, false);
  assert.equal(p.valg.windowsHide, true);
  assert.deepEqual(p.valg.stdio, ["ignore", "ignore", "pipe"]);
  // Det låste pakketreet, som når koblingen startes.
  const env = p.valg.env as Record<string, string>;
  assert.equal(env.npm_config_ignore_scripts, "true");
  assert.ok(env.npm_config_before);
});

test("forhåndslastingen kaster aldri: feil gir ok: false med linjen fra start-npm", async () => {
  const feil = console.error;
  const logget: string[] = [];
  console.error = (...a: unknown[]) => void logget.push(a.join(" "));
  try {
    const f = falskStart((p) => {
      p.barn.stderr!.emit("data", "noe\nKunne ikke hente koblingspakken @playwright/mcp fra npm (ENOTFOUND).\n");
      p.barn.emit("close", 1);
    });
    const svar = await ln.forhandslastNettleser({ start: f.start, alltid: true });
    assert.equal(svar.ok, false);
    assert.equal(svar.melding, "Kunne ikke hente koblingspakken @playwright/mcp fra npm (ENOTFOUND).");
    const g = await ln.forhandslastNettleser({ start: () => { throw new Error("spawn feilet"); }, alltid: true });
    assert.equal(g.ok, false);
  } finally {
    console.error = feil;
  }
  assert.ok(logget.length >= 2);
});

test("forhåndslastingen stoppes ved tidsgrensen, ved avbrudd og når serveren stopper", async () => {
  const feil = console.error;
  console.error = () => {};
  // Den falske prosessen holder ikke hendelsesløkken i live (en ekte prosess gjør det), og tidsgrensen er unref-et.
  const hold = setInterval(() => {}, 1000);
  try {
    const henger = () => falskStart(() => {});
    const a = henger();
    const svar = await ln.forhandslastNettleser({ start: a.start, alltid: true, tidsgrenseMs: 20 });
    assert.deepEqual(a.startet[0].drept, ["SIGTERM"]);
    assert.equal(svar.ok, false);

    const b = henger();
    const kontroll = new AbortController();
    const p = ln.forhandslastNettleser({ start: b.start, alltid: true, signal: kontroll.signal });
    await new Promise((r) => setImmediate(r));
    kontroll.abort();
    assert.equal((await p).ok, false);
    assert.deepEqual(b.startet[0].drept, ["SIGTERM"]);

    const c = henger();
    const q = ln.forhandslastNettleser({ start: c.start, alltid: true });
    await new Promise((r) => setImmediate(r));
    ln.stoppForhandslasting();
    assert.equal((await q).ok, false);
    assert.deepEqual(c.startet[0].drept, ["SIGTERM"]);
  } finally {
    clearInterval(hold);
    console.error = feil;
  }
});

test("samtidige kall deler én forhåndslasting, og den første meldingen venter på den", async () => {
  let slipp: () => void = () => {};
  const f = falskStart((p) => (slipp = () => p.barn.emit("close", 0)));
  const a = ln.forhandslastNettleser({ start: f.start, alltid: true });
  const b = ln.forhandslastNettleser({ start: f.start, alltid: true });
  assert.equal(a, b);
  let ventet = false;
  const vent = ln.ventPaForhandslasting().then(() => void (ventet = true));
  await new Promise((r) => setImmediate(r));
  assert.equal(f.startet.length, 1);
  assert.equal(ventet, false);
  slipp();
  await vent;
  assert.equal(ventet, true);
  // Uten noe som pågår, venter den ikke.
  await ln.ventPaForhandslasting();
});

test("pakken er installert fra før: ingen nedlasting", async () => {
  const mappe = pakkebuffer(PLAYWRIGHT_MCP_PAKKE);
  fs.mkdirSync(mappe, { recursive: true });
  try {
    const f = falskStart((p) => p.barn.emit("close", 0));
    assert.deepEqual(await ln.forhandslastNettleser({ start: f.start }), { ok: true });
    assert.equal(f.startet.length, 0);
  } finally {
    fs.rmSync(mappe, { recursive: true, force: true });
  }
});

/* ---------- Linjen modellen får ---------- */

const egen = (id: string, aktiv = true) => ({ id, navn: "Leivs nettleser", type: "nettleser", aktiv, godkjenning: "endringer", katalogId: "nettleser-egen", nettleser: { modus: "egen-profil", nettleser: "chrome" } }) as Kobling;

test("nettlesertilstand og linjen i instruksen", () => {
  const medChrome = { valgt: undefined, harChrome: () => true };
  assert.equal(nettlesertilstand([], [], medChrome), "mangler");
  assert.equal(nettlesertilstand([], [{ ...egen("g"), nettleser: { modus: "min-chrome", nettleser: "chrome" } } as Kobling], medChrome), "mangler");
  // Slo brukeren av bryteren i veiviseren, får modellen ingen linje. Uten Chrome og Edge får den en egen linje.
  assert.equal(nettlesertilstand([], [], { valgt: "av", harChrome: () => true }), undefined);
  assert.equal(nettlesertilstand([], [], { valgt: "av", harChrome: () => false }), undefined);
  assert.equal(nettlesertilstand([], [], { valgt: undefined, harChrome: () => false }), "uten-chrome");
  assert.equal(nettlesertilstand([], [], { valgt: "lagt-til", harChrome: () => true }), "mangler");
  // Lagt til selv etter at bryteren var av: tilstanden følger koblingen.
  assert.equal(nettlesertilstand([], [egen("a", false)], { valgt: "av" }), "slatt-av");
  // Uten valg leses konfigurasjonen.
  oppdaterKonfig((k) => void (k.leivsNettleser = "av"));
  assert.equal(nettlesertilstand([], []), undefined);
  assert.equal(nettlesertilstand([], [egen("a", false)]), "slatt-av");
  assert.equal(nettlesertilstand(["kobling:a"], [egen("a")]), "av-i-samtalen");
  assert.equal(nettlesertilstand([], [egen("a")]), undefined);
  assert.equal(nettlesertilstand(["kobling:a"], [egen("a"), egen("b")]), undefined);

  assert.equal(NETTLESERTILSTAND["av-i-samtalen"], "Leivs nettleser er slått av i denne samtalen. Trenger du nettleseren, ber du brukeren slå den på under Verktøy i skrivefeltet.");
  assert.equal(NETTLESERTILSTAND["slatt-av"], "Leivs nettleser er slått av. Trenger du nettleseren, ber du brukeren slå den på under Koblinger.");
  assert.equal(NETTLESERTILSTAND.mangler, "Leivs nettleser er ikke lagt til. Trenger du nettleseren, ber du brukeren legge til «Leivs egen nettleser» under Koblinger.");
  assert.match(NETTLESERTILSTAND["uten-chrome"], /Google Chrome eller Microsoft Edge/);
  assert.doesNotMatch(NETTLESERTILSTAND["uten-chrome"], /Koblinger/);
  for (const t of ["av-i-samtalen", "slatt-av", "mangler", "uten-chrome"] as const) {
    assert.ok(koblingstekst([], { nettleser: t }).endsWith(`\n${NETTLESERTILSTAND[t]}`));
    const k = { ...egen("e"), type: "epost", nettleser: undefined, epost: {} } as unknown as Kobling;
    assert.ok(koblingstekst([{ kobling: k, verktoy: [] }], { nettleser: t }).endsWith(NETTLESERTILSTAND[t]));
  }
  // Uten tilstand: som før.
  assert.ok(!koblingstekst([]).includes("Leivs nettleser"));
});

test("agentløkken: ingen linje i planlagte oppgaver, for Codex eller for en modell uten verktøy", () => {
  const lokke = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "lokke.ts"), "utf8");
  assert.match(lokke, /nettleser: planlagt \|\| modell\.type === "codex" \|\| utenVerktoy\(\) \? undefined : nettlesertilstand\(avslatte\)/);
});

/* ---------- Rådet om innlogging, Codex og Claude Code ---------- */

test("rådet om innlogging vises én gang, og bare når Leiv la til nettleseren av seg selv", () => {
  assert.match(ln.NETTLESER_RAD, /BankID/);
  assert.match(NETTLESER_INNLOGGING, /BankID/);
  oppdaterKonfig((k) => void (k.leivsNettleser = "hadde"));
  assert.equal(ln.nettleserradForsteGang(), undefined);
  oppdaterKonfig((k) => void (k.leivsNettleser = "lagt-til"));
  assert.equal(ln.nettleserradForsteGang(), ln.NETTLESER_RAD);
  assert.equal(lesKonfig().leivsNettleserRad, true);
  assert.equal(ln.nettleserradForsteGang(), undefined);
  // Agentløkken viser rådet når Leivs nettleser er med i samtalen.
  const lokke = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "agent", "lokke.ts"), "utf8");
  assert.match(lokke, /const rad = nettleserradForsteGang\(\);\s+if \(rad\) emit\(\{ type: "status", tekst: rad \}\);/);
});

test("Codex: meldingen om Leivs nettleser kommer bare én gang når Leiv la den til, men hver gang når brukeren la den til", async () => {
  assert.equal(sikre(), "lagt-til");
  const codex = () => eksterneMcp({ leverandor: "codex", tilgang: "spor-forst", avslatteVerktoy: [] });
  const forste = await codex();
  assert.equal(forste.meldinger.filter((m) => m.includes("ChatGPT-abonnementet")).length, 1);
  assert.deepEqual((await codex()).meldinger.filter((m) => m.includes("ChatGPT-abonnementet")), []);
  assert.deepEqual((await codex()).meldinger.filter((m) => m.includes("ChatGPT-abonnementet")), []);
  // Brukeren la den til selv: som før.
  oppdaterKonfig((k) => void (k.leivsNettleser = "hadde"));
  assert.equal((await codex()).meldinger.filter((m) => m.includes("ChatGPT-abonnementet")).length, 1);
  assert.equal((await codex()).meldinger.filter((m) => m.includes("ChatGPT-abonnementet")).length, 1);
});

test("Claude Code venter på forhåndslastingen, men høyst en stund, og viser rådet én gang", async () => {
  const feil = console.error;
  console.error = () => {};
  const hold = setInterval(() => {}, 1000);
  try {
    assert.equal(sikre(), "lagt-til");
    // Ingen forhåndslasting: ingen venting og ingen statuslinje.
    const status: string[] = [];
    const uten = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", avslatteVerktoy: [], status: (t) => status.push(t) });
    assert.deepEqual(status, []);
    assert.ok(uten.meldinger.includes(ln.NETTLESER_RAD), uten.meldinger.join("\n"));
    assert.ok(!uten.meldinger.includes(NETTLESER_IKKE_FERDIG));

    // Forhåndslastingen henger: Claude Code venter høyst nettleserVentMs, og meldingen sier at første bruk kan ta tid.
    const f = falskStart(() => {});
    const p = ln.forhandslastNettleser({ start: f.start, alltid: true });
    const med = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", avslatteVerktoy: [], nettleserVentMs: 20, status: (t) => status.push(t) });
    assert.deepEqual(status, [NETTLESER_LASTES_NED]);
    assert.ok(med.meldinger.includes(NETTLESER_IKKE_FERDIG));
    assert.ok(!med.meldinger.includes(ln.NETTLESER_RAD), "rådet vises bare én gang");
    assert.ok(Object.keys(med.servere).length >= 1);

    // Blir den ferdig i tide, kommer ingen melding.
    ln.stoppForhandslasting();
    await p;
    let slipp: () => void = () => {};
    const g = falskStart((x) => (slipp = () => x.barn.emit("close", 0)));
    void ln.forhandslastNettleser({ start: g.start, alltid: true });
    setTimeout(() => slipp(), 20);
    const ferdig = await eksterneMcp({ leverandor: "claude-code", tilgang: "spor-forst", avslatteVerktoy: [], nettleserVentMs: 10_000 });
    assert.ok(!ferdig.meldinger.includes(NETTLESER_IKKE_FERDIG));
    assert.equal(ln.forhandslastingPagar(), false);
  } finally {
    clearInterval(hold);
    console.error = feil;
  }
});

test("ventPaForhandslasting med en øvre grense", async () => {
  assert.equal(await ln.ventPaForhandslasting(5), true);
  const hold = setInterval(() => {}, 1000);
  const feil = console.error;
  console.error = () => {};
  try {
    const f = falskStart(() => {});
    const p = ln.forhandslastNettleser({ start: f.start, alltid: true });
    assert.equal(await ln.ventPaForhandslasting(10), false);
    ln.stoppForhandslasting();
    await p;
    assert.equal(await ln.ventPaForhandslasting(10), true);
  } finally {
    clearInterval(hold);
    console.error = feil;
  }
});

/* ---------- Konfig ---------- */

test("konfig: leivsNettleser overlever lagring, og en ukjent verdi fjernes", () => {
  for (const v of ["lagt-til", "hadde", "av"] as const) {
    oppdaterKonfig((k) => void (k.leivsNettleser = v));
    assert.equal(lesKonfig().leivsNettleser, v);
  }
  oppdaterKonfig((k) => void ((k as unknown as Record<string, unknown>).leivsNettleser = "kanskje"));
  assert.equal("leivsNettleser" in lesKonfig(), false);
  oppdaterKonfig((k) => void ((k as unknown as Record<string, unknown>).leivsNettleserRad = "ja"));
  assert.equal("leivsNettleserRad" in lesKonfig(), false);
});

/* ---------- Serveren ---------- */

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

type Leiv = Awaited<ReturnType<typeof startServer>>;
const kall = async (leiv: Leiv, metode: string, sti: string, kropp?: unknown) => {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { "x-leiv-token": leiv.token, "content-type": "application/json" },
    body: kropp === undefined ? undefined : JSON.stringify(kropp),
  });
  return { status: r.status, data: (await r.json()) as Record<string, unknown> };
};

test("serveren: GET /status, POST /konfig med bryteren og Start i veiviseren", async () => {
  const opprinnelig = { finn: ln.leivsNettleser.finn, forhandslast: ln.leivsNettleser.forhandslast };
  ln.leivsNettleser.finn = () => "chrome";
  ln.leivsNettleser.forhandslast = async () => void forhandslastet++;
  oppdaterKonfig((k) => void (k.oppsettFullfort = false));
  // Uten valget (som i de andre testene) legges ingenting til.
  const uten = await startServer({ port: await ledigPort(), planlegger: false });
  const med = await startServer({ port: await ledigPort(), planlegger: false, leivsNettleser: true });
  try {
    const s = await kall(uten, "GET", "/status");
    assert.deepEqual(s.data.nettleser, { installert: "chrome", kobling: false });

    await kall(uten, "POST", "/konfig", { oppsettFullfort: true });
    assert.equal(nettlesere().length, 0);
    assert.equal(lesKonfig().leivsNettleser, undefined);
    oppdaterKonfig((k) => void (k.oppsettFullfort = false));

    // Bryteren: «av» lagres, null opphever bare «av», og klienten kan ikke sette «lagt-til» eller «hadde».
    assert.equal((await kall(med, "POST", "/konfig", { leivsNettleser: "av" })).data.leivsNettleser, "av");
    assert.equal((await kall(med, "POST", "/konfig", { leivsNettleser: null })).data.leivsNettleser, undefined);
    await kall(med, "POST", "/konfig", { leivsNettleser: "lagt-til" });
    await kall(med, "POST", "/konfig", { leivsNettleser: "hadde" });
    assert.equal(lesKonfig().leivsNettleser, undefined);
    oppdaterKonfig((k) => void (k.leivsNettleser = "hadde"));
    await kall(med, "POST", "/konfig", { leivsNettleser: null });
    assert.equal(lesKonfig().leivsNettleser, "hadde");
    oppdaterKonfig((k) => void delete k.leivsNettleser);
    assert.equal(nettlesere().length, 0);

    // Start i veiviseren: koblingen finnes i svaret og i statusen med en gang.
    const ferdig = await kall(med, "POST", "/konfig", { oppsettFullfort: true });
    assert.equal(ferdig.data.leivsNettleser, "lagt-til");
    assert.equal(nettlesere().length, 1);
    assert.deepEqual((await kall(med, "GET", "/status")).data.nettleser, { installert: "chrome", kobling: true });
    assert.equal(forhandslastet, 1);
    // «Kjør veiviseren på nytt» legger den ikke til igjen etter at den er slettet.
    await slettKobling(nettlesere()[0].id);
    await kall(med, "POST", "/konfig", { oppsettFullfort: true });
    assert.equal(nettlesere().length, 0);
  } finally {
    await uten.stopp();
    await med.stopp();
    Object.assign(ln.leivsNettleser, opprinnelig);
  }
});

test("serveren: bryteren av i veiviseren gir ingen kobling ved Start, og på igjen etterpå legger den til", async () => {
  const opprinnelig = { finn: ln.leivsNettleser.finn, forhandslast: ln.leivsNettleser.forhandslast };
  ln.leivsNettleser.finn = () => "chrome";
  ln.leivsNettleser.forhandslast = async () => void forhandslastet++;
  oppdaterKonfig((k) => void (k.oppsettFullfort = false));
  const med = await startServer({ port: await ledigPort(), planlegger: false, leivsNettleser: true });
  try {
    await kall(med, "POST", "/konfig", { leivsNettleser: "av" });
    await kall(med, "POST", "/konfig", { oppsettFullfort: true });
    assert.equal(nettlesere().length, 0);
    assert.equal(lesKonfig().leivsNettleser, "av");
    // Introduksjonen fra Innstillinger: brukeren slår bryteren på igjen.
    await kall(med, "POST", "/konfig", { leivsNettleser: null });
    assert.equal(nettlesere().length, 1);
    assert.equal(lesKonfig().leivsNettleser, "lagt-til");
  } finally {
    await med.stopp();
    Object.assign(ln.leivsNettleser, opprinnelig);
  }
});

test("serveren legger til nettleseren ved oppstart for en bruker som er ferdig med oppsettet", async () => {
  const opprinnelig = { finn: ln.leivsNettleser.finn, forhandslast: ln.leivsNettleser.forhandslast };
  ln.leivsNettleser.finn = () => "msedge";
  ln.leivsNettleser.forhandslast = async () => void forhandslastet++;
  const leiv = await startServer({ port: await ledigPort(), planlegger: false, leivsNettleser: true });
  try {
    assert.equal(nettlesere().length, 1);
    assert.equal(nettlesere()[0].nettleser?.nettleser, "msedge");
    assert.equal(lesKonfig().leivsNettleser, "lagt-til");
  } finally {
    await leiv.stopp();
    Object.assign(ln.leivsNettleser, opprinnelig);
  }
});

test("oppstarten i CLI, skrivebordsappen og tjenesten slår valget på", () => {
  const les = (f: string) => fs.readFileSync(path.join(import.meta.dirname, "..", f), "utf8");
  assert.equal(les("src/cli.ts").match(/startOllama: true, leivsNettleser: true/g)?.length, 2);
  assert.match(les("src/skrivebord/inngang.ts"), /startOllama: true, leivsNettleser: true/);
});
