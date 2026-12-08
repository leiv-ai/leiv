/**
 * «Last ned Ollama for meg» (src/ollamanedlasting.ts): Leiv henter Ollamas egen utgivelse fra GitHub og kontrollerer den
 * før noe av den kjøres.
 * - Fila hentes bare fra utgivelsene til ollama/ollama på github.com, og omdirigeringer følges bare til GitHubs egne
 *   nedlastingsverter. En omdirigering til en annen vert stopper nedlastingen.
 * - SHA-256 må stemme med `digest` fra GitHub, og signaturen må være Ollamas (Team ID 3MU9H2V9Y9 på Mac, «Ollama Inc.» på
 *   Windows). Ellers pakkes ingenting ut, ingenting installeres og ingenting startes.
 * - En Ollama som finnes fra før, eller som allerede svarer, overskrives ikke. Den startes i stedet, når signaturen
 *   (appen og Windows) eller plasseringen (PATH og Homebrew) er godkjent.
 * - Zip-arkivet kontrolleres før ditto pakker det ut: navn, lenker, store og små bokstaver, Unicode, lokale overskrifter
 *   og hull mellom oppføringene.
 * - Nedlastingen kan avbrytes, og ingenting blir liggende. Installasjonsprogrammet på Windows får kjøre ferdig.
 * - Feil gir en norsk tekst som sier hva som skjedde: nett, plass, GitHub, signatur, eller at kontrollen ikke fikk kjørt.
 * Ingen nett og ingen ekte Mac eller Windows: en falsk GitHub på 127.0.0.1, et falskt codesign og PowerShell, og et
 * falskt installasjonsprogram og ditto.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import zlib from "node:zlib";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-ollama-last-ned-")));
process.on("exit", () => fs.rmSync(rot, { recursive: true, force: true }));
process.env.LEIV_HJEM = path.join(rot, ".leiv");
process.env.HOME = path.join(rot, "hjem");
process.env.USERPROFILE = process.env.HOME;
process.env.LEIV_INGEN_SKALLMILJO = "1";
delete process.env.LEIV_OLLAMA_UTGIVELSE;
fs.mkdirSync(process.env.HOME, { recursive: true });

const n = await import("../src/ollamanedlasting.ts");
const { ollamaInstruks, ollamamiljo, kanStarteOllama, startOllamaVedOppstart } = await import("../src/ollama.ts");
const { signaturfeil, signaturkontroll, macKrav, UTGIVER, dnFelt } = await import("../src/agenter/signatur.ts");
const { installertOllama, trygPlassering } = await import("../src/ollamasted.ts");
const { stier } = await import("../src/stier.ts");

/* ---------- En liten zip-bygger (lagret, uten komprimering) ---------- */

interface Zipdel {
  navn: string;
  innhold?: string;
  lenke?: boolean;
  /** Et annet navn i den lokale overskriften enn i katalogen. */
  lokaltNavn?: string;
  /** Databeskrivelse etter fila (bit 3), som ditto lager. */
  beskrivelse?: boolean;
  /** Bytes som gjemmes etter fila, før neste oppføring. */
  gjemt?: string;
  /** Uten bit 11 (UTF-8-merket). */
  utenUtf8?: boolean;
}

function lagZip(deler: Zipdel[]): Buffer {
  const lokale: Buffer[] = [];
  const katalog: Buffer[] = [];
  let pos = 0;
  for (const d of deler) {
    const navn = Buffer.from(d.navn, "utf8");
    const lnavn = Buffer.from(d.lokaltNavn ?? d.navn, "utf8");
    const data = Buffer.from(d.innhold ?? "", "utf8");
    const crc = zlib.crc32(data);
    const flagg = (d.beskrivelse ? 0x0008 : 0) | (d.utenUtf8 ? 0 : 0x0800);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(flagg, 6);
    lokal.writeUInt32LE(d.beskrivelse ? 0 : crc, 14);
    lokal.writeUInt32LE(d.beskrivelse ? 0 : data.length, 18);
    lokal.writeUInt32LE(d.beskrivelse ? 0 : data.length, 22);
    lokal.writeUInt16LE(lnavn.length, 26);
    const modus = d.lenke ? 0o120755 : d.navn.endsWith("/") ? 0o40755 : 0o100644;
    const sentral = Buffer.alloc(46);
    sentral.writeUInt32LE(0x02014b50, 0);
    sentral.writeUInt16LE((3 << 8) | 20, 4);
    sentral.writeUInt16LE(20, 6);
    sentral.writeUInt16LE(flagg, 8);
    sentral.writeUInt32LE(crc, 16);
    sentral.writeUInt32LE(data.length, 20);
    sentral.writeUInt32LE(data.length, 24);
    sentral.writeUInt16LE(navn.length, 28);
    sentral.writeUInt32LE((modus << 16) >>> 0, 38);
    sentral.writeUInt32LE(pos, 42);
    const etter: Buffer[] = [];
    if (d.beskrivelse) {
      const b = Buffer.alloc(16);
      b.writeUInt32LE(0x08074b50, 0);
      b.writeUInt32LE(crc, 4);
      b.writeUInt32LE(data.length, 8);
      b.writeUInt32LE(data.length, 12);
      etter.push(b);
    }
    if (d.gjemt) etter.push(Buffer.from(d.gjemt));
    lokale.push(lokal, lnavn, data, ...etter);
    katalog.push(sentral, navn);
    pos += 30 + lnavn.length + data.length + etter.reduce((sum, b) => sum + b.length, 0);
  }
  const k = Buffer.concat(katalog);
  const slutt = Buffer.alloc(22);
  slutt.writeUInt32LE(0x06054b50, 0);
  slutt.writeUInt16LE(deler.length, 8);
  slutt.writeUInt16LE(deler.length, 10);
  slutt.writeUInt32LE(k.length, 12);
  slutt.writeUInt32LE(pos, 16);
  return Buffer.concat([...lokale, k, slutt]);
}

const APP = [
  { navn: "Ollama.app/" },
  { navn: "Ollama.app/Contents/" },
  { navn: "Ollama.app/Contents/Resources/" },
  { navn: "Ollama.app/Contents/Resources/ollama", innhold: "#!/bin/sh\n" },
  { navn: "Ollama.app/Contents/Frameworks/Squirrel.framework/Versions/Current", innhold: "A", lenke: true },
];

/* ---------- Falsk GitHub ---------- */

const filer: Record<string, Buffer> = { "Ollama-darwin.zip": lagZip(APP), "OllamaSetup.exe": Buffer.from("MZ falskt installasjonsprogram") };
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

interface Valg {
  feilSum: boolean;
  utenSum: boolean;
  fremmed: string | null;
  treg: boolean;
  /** HTTP-status fra api.github.com (for eksempel 403 ved for mange forespørsler). */
  apiStatus: number;
  /** Utgivelsen har ikke fila for plattformen. */
  utenFil: boolean;
  /** Størrelsen GitHub oppgir (ellers den ekte). */
  storrelse: number | null;
  /** Sender mer enn GitHub oppga, uten content-length. */
  forMye: boolean;
  forespørsler: string[];
}
const STANDARDVALG = { feilSum: false, utenSum: false, fremmed: null, treg: false, apiStatus: 200, utenFil: false, storrelse: null, forMye: false };
const valg: Valg = { ...STANDARDVALG, forespørsler: [] };
let url = "";

const github = http.createServer((req, res) => {
  valg.forespørsler.push(req.url ?? "");
  if (req.url === "/repos/ollama/ollama/releases/latest") {
    res.statusCode = valg.apiStatus;
    res.setHeader("content-type", "application/json");
    if (valg.apiStatus !== 200) return res.end(JSON.stringify({ message: "API rate limit exceeded" }));
    return res.end(
      JSON.stringify({
        tag_name: "v0.40.21",
        assets: Object.entries(filer).filter(() => !valg.utenFil).map(([navn, b]) => ({
          name: navn,
          size: valg.storrelse ?? (valg.treg ? b.length + 1_000_000 : b.length),
          browser_download_url: `${url}/ollama/ollama/releases/download/v0.40.21/${navn}`,
          ...(valg.utenSum ? {} : { digest: `sha256:${valg.feilSum ? "0".repeat(64) : sha(b)}` }),
        })),
      }),
    );
  }
  const utgivelse = /^\/ollama\/ollama\/releases\/download\/v0\.40\.21\/(.+)$/.exec(req.url ?? "");
  if (utgivelse) {
    // Som github.com: en omdirigering til nedlastingsverten.
    res.statusCode = 302;
    res.setHeader("location", valg.fremmed ?? `/nedlasting/${utgivelse[1]}`);
    return res.end();
  }
  const ned = /^\/nedlasting\/(.+)$/.exec(req.url ?? "");
  const b = ned ? filer[ned[1]!] : undefined;
  if (b && valg.forMye) {
    // Ingen content-length: mer enn GitHub oppga kommer i biter.
    res.write(b);
    res.write(Buffer.alloc(64 * 1024));
    return res.end();
  }
  if (b) {
    res.setHeader("content-length", String(valg.treg ? b.length + 1_000_000 : b.length));
    if (valg.treg) {
      // Sender litt og venter: testen avbryter.
      res.write(b);
      return;
    }
    return res.end(b);
  }
  res.statusCode = 404;
  res.end();
});

let kilde = "";
before(async () => {
  await new Promise<void>((r) => github.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(github.address() as net.AddressInfo).port}`;
  kilde = `${url}/repos/ollama/ollama/releases/latest`;
});
after(() => {
  github.closeAllConnections();
  github.close();
});

/* ---------- Falsk maskin ---------- */

interface Logg {
  hendelser: string[];
  signatur: { filer: string[]; dypt?: boolean; notarisert?: boolean }[];
  startet: { program: string; adresse: string }[];
  kjort: { fil: string; argumenter: string[]; env: NodeJS.ProcessEnv; signal?: AbortSignal }[];
  fremdrift: { steg: string; tekst: string; lastet?: number; totalt?: number }[];
}

let logg: Logg;
let hjem: string;
let programmer: string;
let lokal: string;
const ADRESSE = "http://127.0.0.1:11999";

beforeEach(() => {
  Object.assign(valg, { ...STANDARDVALG, forespørsler: [] });
  logg = { hendelser: [], signatur: [], startet: [], kjort: [], fremdrift: [] };
  hjem = fs.mkdtempSync(path.join(rot, "bruker-"));
  programmer = path.join(hjem, "SystemApplications");
  lokal = path.join(hjem, "AppData", "Local");
  fs.mkdirSync(programmer, { recursive: true });
});

/**
 * En falsk maskin. `signert` styrer svaret fra codesign/PowerShell: true (godkjent), false (feil signatur) eller
 * "kjorte-ikke" (kontrollen fikk ikke kjørt, for eksempel PowerShell sperret).
 */
function maskin(plattform: "darwin" | "win32", signert: boolean | "kjorte-ikke" = true): Partial<import("../src/ollamanedlasting.ts").Ollamamaskin> {
  let kjorer = false;
  return {
    plattform,
    hjem,
    programmer,
    env: { PATH: "", LOCALAPPDATA: lokal, ANTHROPIC_API_KEY: "sk-ant-hemmelig" },
    // Ikke en ekte Homebrew-Ollama på maskinen som kjører testene.
    brewmapper: [path.join(hjem, "homebrew", "bin")],
    osVersjon: "24.1.0",
    signatur: async (f, v) => {
      logg.hendelser.push("signatur");
      logg.signatur.push({ filer: f, ...(v.dypt ? { dypt: true } : {}), ...(v.notarisert ? { notarisert: true } : {}) });
      if (signert === "kjorte-ikke") return { feil: "Authenticode: kode 1", kjorte: false };
      return signert ? null : { feil: "code object is not signed at all", kjorte: true };
    },
    pakkUt: async (zip, mappe) => {
      logg.hendelser.push("pakk-ut");
      assert.ok(fs.existsSync(zip));
      // Som ditto: appen fra arkivet.
      fs.mkdirSync(path.join(mappe, "Ollama.app", "Contents", "Resources"), { recursive: true });
      fs.writeFileSync(path.join(mappe, "Ollama.app", "Contents", "Resources", "ollama"), "#!/bin/sh\n", { mode: 0o755 });
    },
    kjor: async (fil, argumenter, v) => {
      logg.hendelser.push(`kjor ${path.basename(fil)}`);
      logg.kjort.push({ fil, argumenter, env: v.env, ...(v.signal ? { signal: v.signal } : {}) });
      assert.equal(v.env.ANTHROPIC_API_KEY, undefined, "ingen nøkler til programmer Leiv starter");
      if (plattform === "win32" && fil.endsWith("OllamaSetup.exe")) {
        // Installasjonsprogrammet legger Ollama i %LOCALAPPDATA%\Programs\Ollama og starter appen.
        fs.mkdirSync(path.join(lokal, "Programs", "Ollama"), { recursive: true });
        fs.writeFileSync(path.join(lokal, "Programs", "Ollama", "ollama.exe"), "MZ");
        kjorer = true;
      }
      return { kode: 0 };
    },
    start: (program, adresse) => {
      logg.hendelser.push("start");
      logg.startet.push({ program, adresse });
      kjorer = true;
    },
    svarer: async () => kjorer,
    vent: async () => {},
  };
}

const ved = (f: Logg["fremdrift"][number]) => logg.fremdrift.push(f);
const lastNed = (m: ReturnType<typeof maskin>, signal?: AbortSignal) => n.lastNedOllama({ adresse: ADRESSE, ved, signal, maskin: m, kilde });
/** Ingen nedlasting igjen, verken i Leivs tmp-mappe (Mac) eller under %LOCALAPPDATA%\Leiv\nedlasting (Windows). */
const ingenStaging = () =>
  [stier.tmp, path.join(lokal, "Leiv", "nedlasting")].every((m) => !fs.existsSync(m) || fs.readdirSync(m).filter((f) => f.startsWith("ollama-")).length === 0);
const brukerapp = () => path.join(hjem, "Applications", "Ollama.app");

/* ---------- Mac ---------- */

test("Mac: riktig kontrollsum og signatur gir ~/Applications/Ollama.app, og tjenesten startes", async () => {
  const r = await lastNed(maskin("darwin"));
  assert.equal(r.program, path.join(brukerapp(), "Contents", "Resources", "ollama"));
  assert.equal(r.versjon, "0.40.21");
  assert.ok(fs.statSync(r.program).isFile());
  assert.ok(!fs.existsSync(path.join(programmer, "Ollama.app")), "ikke i /Applications (krever administrator)");
  // Hele appen med --deep og Gatekeeper (notarisering), og tjenesteprogrammet, før noe kjøres. Karantenemerket
  // fjernes først etterpå.
  assert.deepEqual(logg.hendelser, ["pakk-ut", "signatur", "signatur", "kjor xattr", "start"]);
  assert.equal(logg.signatur[0]!.dypt, true);
  assert.equal(logg.signatur[0]!.notarisert, true);
  assert.equal(logg.kjort[0]!.env.ANTHROPIC_API_KEY, undefined);
  assert.match(logg.signatur[0]!.filer[0]!, /Ollama\.app$/);
  assert.match(logg.signatur[1]!.filer[0]!, /Resources[\\/]ollama$/);
  assert.deepEqual(logg.kjort[0]!.argumenter.slice(0, 2), ["-dr", "com.apple.quarantine"]);
  assert.deepEqual(logg.startet, [{ program: r.program, adresse: ADRESSE }]);
  // Fremdriften: prosent under nedlastingen, så kontroll, installasjon og start.
  const steg = [...new Set(logg.fremdrift.map((f) => f.steg))];
  assert.deepEqual(steg, ["forbereder", "laster-ned", "kontrollerer", "installerer", "starter", "ferdig"]);
  assert.ok(logg.fremdrift.some((f) => f.steg === "laster-ned" && f.totalt === filer["Ollama-darwin.zip"]!.length));
  assert.ok(logg.fremdrift.some((f) => f.tekst === "Starter Ollama …"));
  assert.ok(logg.fremdrift.some((f) => f.tekst.startsWith("Kontrollerer")));
  // Klarspråk: ikke versjonsnummer eller «GitHub» i teksten brukeren ser.
  assert.ok(logg.fremdrift.every((f) => !/GitHub|0\.40\.21/.test(f.tekst)), JSON.stringify(logg.fremdrift.map((f) => f.tekst)));
  assert.match(logg.fremdrift.at(-1)!.tekst, /Leiv starter Ollama når Leiv starter/);
  assert.ok(ingenStaging(), "nedlastingen er ryddet bort");
});

test("Mac: feil kontrollsum stopper før noe pakkes ut", async () => {
  valg.feilSum = true;
  await assert.rejects(lastNed(maskin("darwin")), (e: any) => e instanceof n.Ollamafeil && e.kode === "kontrollsum" && /ikke lastet ned riktig/.test(e.message));
  assert.deepEqual(logg.hendelser, []);
  assert.ok(!fs.existsSync(brukerapp()));
  assert.ok(ingenStaging());
});

test("mangler kontrollsummen hos GitHub, lastes ingenting ned", async () => {
  valg.utenSum = true;
  await assert.rejects(lastNed(maskin("darwin")), (e: any) => e.kode === "kontrollsum");
  assert.ok(!valg.forespørsler.some((f) => f.includes("/releases/download/")), "fila ble ikke hentet");
});

test("Mac: feil signatur gir ingen app, fjerner ikke karantenemerket og starter ingenting", async () => {
  await assert.rejects(lastNed(maskin("darwin", false)), (e: any) => e.kode === "signatur" && /ikke som den skulle være/.test(e.message) && /ollama\.com/.test(e.message));
  assert.ok(!fs.existsSync(brukerapp()));
  assert.deepEqual(logg.kjort, [], "ingen xattr");
  assert.deepEqual(logg.startet, []);
  assert.ok(ingenStaging());
});

test("Mac: en Ollama som finnes, overskrives ikke, og ingenting lastes ned", async () => {
  // I /Applications (lagt dit av brukeren eller Homebrew).
  const app = path.join(programmer, "Ollama.app");
  fs.mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
  fs.writeFileSync(path.join(app, "merke"), "brukerens egen");
  const r = await lastNed(maskin("darwin"));
  assert.equal(r.uendret, true);
  assert.equal(r.program, path.join(app, "Contents", "Resources", "ollama"));
  assert.equal(fs.readFileSync(path.join(app, "merke"), "utf8"), "brukerens egen");
  assert.ok(!fs.existsSync(brukerapp()), "ingen ny kopi i ~/Applications");
  assert.deepEqual(valg.forespørsler, [], "ingenting hentet fra GitHub");
  assert.deepEqual(logg.startet.map((s) => s.program), [r.program]);
  // Signaturen på tjenesteprogrammet i appen er kontrollert før den ble startet.
  assert.deepEqual(logg.hendelser, ["signatur", "start"]);
  assert.equal(logg.signatur[0]!.filer[0], r.program);

  // I ~/Applications.
  fs.rmSync(app, { recursive: true });
  fs.mkdirSync(brukerapp(), { recursive: true });
  fs.writeFileSync(path.join(brukerapp(), "merke"), "fra før");
  const r2 = await lastNed(maskin("darwin"));
  assert.equal(r2.uendret, true);
  assert.equal(fs.readFileSync(path.join(brukerapp(), "merke"), "utf8"), "fra før");
});

test("Mac: Ollama fra Homebrew regnes som installert", async () => {
  fs.mkdirSync(path.join(hjem, "homebrew", "bin"), { recursive: true });
  fs.writeFileSync(path.join(hjem, "homebrew", "bin", "ollama"), "#!/bin/sh\n", { mode: 0o755 });
  const r = await lastNed(maskin("darwin"));
  assert.equal(r.uendret, true);
  assert.equal(r.program, path.join(hjem, "homebrew", "bin", "ollama"));
  assert.deepEqual(valg.forespørsler, []);
});

test("Mac: for gammel macOS stopper før nedlastingen", async () => {
  await assert.rejects(lastNed({ ...maskin("darwin"), osVersjon: "22.6.0" }), (e: any) => e.kode === "plattform" && /macOS 14/.test(e.message));
  assert.deepEqual(valg.forespørsler, []);
});

/* ---------- Windows ---------- */

test("Windows: signaturen kontrolleres før installasjonsprogrammet kjøres stille, per bruker", async () => {
  const r = await lastNed(maskin("win32"));
  assert.equal(r.program, path.join(lokal, "Programs", "Ollama", "ollama.exe"));
  assert.deepEqual(logg.hendelser, ["signatur", "kjor OllamaSetup.exe"]);
  assert.match(logg.signatur[0]!.filer[0]!, /OllamaSetup\.exe$/);
  // Lastet ned under %LOCALAPPDATA% (bare brukeren kan skrive der), ikke i Leivs datamappe.
  assert.ok(logg.signatur[0]!.filer[0]!.startsWith(path.join(lokal, "Leiv", "nedlasting")), logg.signatur[0]!.filer[0]);
  assert.deepEqual(logg.kjort[0]!.argumenter, ["/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES"]);
  // Installasjonsprogrammet starter Ollama-appen, så det får Ollamas miljø: ingen skymodeller og Leivs adresse.
  assert.equal(logg.kjort[0]!.env.OLLAMA_NO_CLOUD, "1");
  assert.equal(logg.kjort[0]!.env.OLLAMA_HOST, "127.0.0.1:11999");
  assert.equal(logg.kjort[0]!.signal, undefined, "installasjonsprogrammet kan ikke stoppes midt i");
  assert.match(logg.fremdrift.at(-1)!.tekst, /starter av seg selv når du logger på/);
  assert.ok(logg.fremdrift.some((f) => f.steg === "installerer"));
  assert.ok(ingenStaging());
});

test("Windows: feil signatur, og installasjonsprogrammet kjøres aldri", async () => {
  await assert.rejects(lastNed(maskin("win32", false)), (e: any) => e.kode === "signatur");
  assert.deepEqual(logg.kjort, []);
  assert.ok(!fs.existsSync(path.join(lokal, "Programs", "Ollama")));
});

test("Windows: en installert Ollama i %LOCALAPPDATA%\\Programs\\Ollama startes, og ingenting lastes ned", async () => {
  fs.mkdirSync(path.join(lokal, "Programs", "Ollama"), { recursive: true });
  fs.writeFileSync(path.join(lokal, "Programs", "Ollama", "ollama.exe"), "MZ fra før");
  const r = await lastNed(maskin("win32"));
  assert.equal(r.uendret, true);
  assert.deepEqual(valg.forespørsler, []);
  assert.deepEqual(logg.kjort, []);
  assert.equal(fs.readFileSync(r.program, "utf8"), "MZ fra før");
  assert.deepEqual(logg.hendelser, ["signatur", "start"], "signaturen kontrolleres før den startes");
});

/* ---------- Avbrudd, omdirigeringer og adresser ---------- */

test("avbrutt nedlasting: ingenting installeres, ingenting blir liggende, og en ny nedlasting kan starte", async () => {
  valg.treg = true;
  const kontroll = new AbortController();
  const p = n.lastNedOllama({
    adresse: ADRESSE,
    kilde,
    maskin: maskin("darwin"),
    signal: kontroll.signal,
    ved: (f) => {
      if (f.steg === "laster-ned" && (f.lastet ?? 0) > 0) kontroll.abort();
    },
  });
  await assert.rejects(p, (e: any) => e.name === "AbortError");
  assert.deepEqual(logg.hendelser, []);
  assert.ok(!fs.existsSync(brukerapp()));
  assert.ok(ingenStaging());
  assert.equal(n.ollamaNedlastingPagar(), false);
  valg.treg = false;
  assert.ok((await lastNed(maskin("darwin"))).program);
});

test("en omdirigering til en fremmed vert stopper nedlastingen", async () => {
  valg.fremmed = `http://localhost:${new URL(url).port}/nedlasting/Ollama-darwin.zip`;
  await assert.rejects(lastNed(maskin("darwin")), (e: any) => e.kode === "nedlasting" && /annet nettsted/.test(e.message));
  assert.ok(!valg.forespørsler.includes("/nedlasting/Ollama-darwin.zip"), "den fremmede adressen ble ikke hentet");
  assert.deepEqual(logg.hendelser, []);
});

test("adressene: bare Ollamas utgivelser på github.com og GitHubs nedlastingsverter, med https", () => {
  const ekte = "https://api.github.com/repos/ollama/ollama/releases/latest";
  const fil = "Ollama-darwin.zip";
  assert.equal(n.ollamakilde({}), ekte);
  assert.equal(n.ollamakilde({ LEIV_OLLAMA_UTGIVELSE: "https://annen.example/latest" }), ekte, "bare 127.0.0.1 kan overstyre");
  const ja = "https://github.com/ollama/ollama/releases/download/v0.40.21/Ollama-darwin.zip";
  assert.equal(n.godkjentOllamaadresse(ja, ekte, fil), ja);
  for (const nei of [
    "http://github.com/ollama/ollama/releases/download/v0.40.21/Ollama-darwin.zip",
    "https://github.com/noen-andre/ollama/releases/download/v0.40.21/Ollama-darwin.zip",
    "https://github.com/ollama/ollama-annet/releases/download/v1/Ollama-darwin.zip",
    "https://github.com/ollama/ollama/releases/download/v1/OllamaSetup.exe",
    "https://github.com/ollama/ollama/raw/main/Ollama-darwin.zip",
    "https://github.com/ollama/ollama/releases/download/v1%2F..%2F..%2Fraw/Ollama-darwin.zip",
    "https://bruker@github.com/ollama/ollama/releases/download/v1/Ollama-darwin.zip",
    "https://github.com:8443/ollama/ollama/releases/download/v1/Ollama-darwin.zip",
    "https://ollama.com/download/Ollama-darwin.zip",
    "ikke en adresse",
  ]) {
    assert.equal(n.godkjentOllamaadresse(nei, ekte, fil), null, nei);
  }
  for (const vert of n.GITHUB_NEDLASTING) assert.ok(n.godkjentOmdirigering(`https://${vert}/github-production-release-asset/1/abc?sig=x`, ekte, fil), vert);
  assert.ok(n.godkjentOmdirigering(ja, ekte, fil));
  for (const nei of [
    "http://release-assets.githubusercontent.com/x",
    "https://release-assets.githubusercontent.com.ond.example/x",
    "https://raw.githubusercontent.com/ollama/ollama/main/x",
    "https://ond.example/Ollama-darwin.zip",
    "https://github.com/noen-andre/x/releases/download/v1/Ollama-darwin.zip",
    "https://release-assets.githubusercontent.com:444/x",
  ]) {
    assert.equal(n.godkjentOmdirigering(nei, ekte, fil), false, nei);
  }
});

test("zip: alt må ligge under Ollama.app/, uten .. og uten filer bak en lenke", () => {
  const fil = path.join(rot, "test.zip");
  fs.writeFileSync(fil, lagZip(APP));
  const o = n.zipoppforinger(fil);
  assert.equal(o.length, APP.length);
  assert.deepEqual(o.filter((x) => x.lenke).map((x) => x.navn), ["Ollama.app/Contents/Frameworks/Squirrel.framework/Versions/Current"]);
  assert.equal(n.zipfeil(o), null);
  assert.ok(n.zipfeil([...o, { navn: "Ollama.app/../../.zshrc", lenke: false }]));
  assert.ok(n.zipfeil([...o, { navn: "Annet.app/x", lenke: false }]));
  assert.ok(n.zipfeil([...o, { navn: "/etc/passwd", lenke: false }]));
  assert.ok(n.zipfeil([...o, { navn: "Ollama.app\\..\\x", lenke: false }]));
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/ut", lenke: true }, { navn: "Ollama.app/Contents/ut/.zshrc", lenke: false }]), "fil bak en lenke");
  // APFS: dobbel skråstrek, store og små bokstaver og Unicode-former er samme sti.
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/x", lenke: true }, { navn: "Ollama.app/Contents//x/LaunchAgents/ond.plist", lenke: false }]), "dobbel skråstrek");
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/Lenke", lenke: true }, { navn: "Ollama.app/Contents/lenke/ond", lenke: false }]), "store og små bokstaver");
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/A", lenke: true }, { navn: "Ollama.app/Contents/a/x", lenke: false }]), "store og små bokstaver");
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/\u00e9", lenke: true }, { navn: "Ollama.app/Contents/e\u0301/ond", lenke: false }]), "NFC og NFD");
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/a", lenke: false }, { navn: "Ollama.app/Contents/A", lenke: false }]), "to like navn");
  assert.ok(n.zipfeil([{ navn: "Ollama.app/Contents/x\u0007", lenke: false }]), "kontrolltegn");
  assert.equal(n.zipfeil([{ navn: "Ollama.app/", lenke: false }, { navn: "Ollama.app/Contents/", lenke: false }]), null, "mapper slutter med skråstrek");
  assert.ok(n.zipfeil([]));
  fs.writeFileSync(fil, "ikke en zip");
  assert.throws(() => n.zipoppforinger(fil));
});

test("zip: en utpakker som leser forfra, ser det samme som Leiv (lokale navn, hull og UTF-8)", () => {
  const fil = path.join(rot, "lokal.zip");
  const les = (deler: Zipdel[]) => {
    fs.writeFileSync(fil, lagZip(deler));
    return () => n.zipoppforinger(fil);
  };
  // Som ditto: databeskrivelse etter filene. Godtas.
  assert.equal(n.zipfeil(les(APP.map((d) => ({ ...d, beskrivelse: !d.navn.endsWith("/") })))()), null);
  // Det lokale navnet er et annet enn det i katalogen.
  assert.throws(les([{ navn: "Ollama.app/Contents/Info.plist", lokaltNavn: "../../../ond.txt", innhold: "x" }]), /ulike navn/);
  // En fil gjemt mellom to oppføringer.
  assert.throws(les([{ navn: "Ollama.app/a", innhold: "x", gjemt: "PK\x03\x04 gjemt" }, { navn: "Ollama.app/b", innhold: "y" }]), /hull/);
  assert.throws(les([{ navn: "Ollama.app/a", innhold: "x", beskrivelse: true, gjemt: "mer" }, { navn: "Ollama.app/b" }]), /hull/);
  // Navn med tegn utenfor ASCII uten UTF-8-merket (bit 11) kunne blitt lest som CP437.
  assert.throws(les([{ navn: "Ollama.app/\u00e9", utenUtf8: true }]), /UTF-8/);
  assert.equal(les([{ navn: "Ollama.app/\u00e9" }])()[0]!.navn, "Ollama.app/\u00e9");
});

test("Mac: et arkiv med navn utenfor Ollama.app pakkes ikke ut", async () => {
  const gammel = filer["Ollama-darwin.zip"]!;
  filer["Ollama-darwin.zip"] = lagZip([...APP, { navn: "Ollama.app/../../ond", innhold: "x" }]);
  try {
    await assert.rejects(lastNed(maskin("darwin")), (e: any) => e.kode === "installasjon");
    assert.deepEqual(logg.hendelser, [], "verken ditto eller codesign");
  } finally {
    filer["Ollama-darwin.zip"] = gammel;
  }
});

test("Linux: Leiv laster ikke ned Ollama selv", async () => {
  await assert.rejects(n.lastNedOllama({ adresse: ADRESSE, ved, kilde, maskin: { ...maskin("darwin"), plattform: "linux" } }), (e: any) => e.kode === "plattform");
  assert.equal(ollamaInstruks("linux").lastNedForDeg, undefined);
  assert.ok(ollamaInstruks("darwin").lastNedForDeg);
  assert.ok(ollamaInstruks("win32").lastNedForDeg);
  // Homebrew og winget finnes fortsatt som alternativ.
  assert.equal(ollamaInstruks("darwin").kommando?.fil, "brew");
  assert.equal(ollamaInstruks("win32").kommando?.fil, "winget");
});

test("Ollama-adressen må være på maskinen", async () => {
  await assert.rejects(n.lastNedOllama({ adresse: "http://192.168.1.5:11434", ved, kilde, maskin: maskin("darwin") }), (e: any) => e.kode === "plattform");
});

/* ---------- Signaturen og miljøet ---------- */

test("Ollamas identitet: Team ID 3MU9H2V9Y9 med --deep på Mac, «Ollama Inc.» på Windows", async () => {
  assert.equal(UTGIVER.ollama.teamId, "3MU9H2V9Y9");
  assert.equal(UTGIVER.ollama.windows, "Ollama Inc.");
  const kall: { fil: string; args: string[] }[] = [];
  const codesign = (kode: number) => async (fil: string, args: string[]) => (kall.push({ fil, args }), { kode, stdout: "", stderr: kode ? "code failed to satisfy specified code requirement(s)" : "" });
  assert.equal(await signaturfeil("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: codesign(0), dypt: true }), null);
  assert.deepEqual(kall[0], { fil: "/usr/bin/codesign", args: ["--verify", "--deep", "--strict", "-R", `=${macKrav("3MU9H2V9Y9")}`, "/x/Ollama.app"] });
  assert.ok(await signaturfeil("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: codesign(3), dypt: true }));
  // Uten `dypt` som før (agentene).
  await signaturfeil("ollama", "/x/ollama", { plattform: "darwin", kjor: codesign(0) });
  assert.ok(!kall.at(-1)!.args.includes("--deep"));

  const env = { SystemRoot: "C:\\Windows" };
  const ps = (stdout: string) => async () => ({ kode: 0, stdout, stderr: "" });
  const subject = 'SERIALNUMBER=2713355, OID.2.5.4.15=Private Organization, CN=Ollama Inc., O=Ollama Inc., L=Toronto, S=Ontario, C=CA';
  assert.equal(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps(`Valid|Ollama Inc.|${subject}\r\n`) }), null);
  // Bare CN «Ollama Inc.», men en annen organisasjon (O), eller ingen Subject: ikke godkjent.
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("Valid|Ollama Inc.|CN=Ollama Inc., O=Noen andre AS, C=NO\r\n") }));
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("Valid|Ollama Inc.\r\n") }));
  assert.equal(dnFelt(subject, "O"), "Ollama Inc.");
  assert.equal(dnFelt('CN=x, O="Ollama, Inc.", C=CA', "O"), "Ollama, Inc.");
  assert.equal(dnFelt("CN=x", "O"), null);
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("Valid|Infra Technologies, Inc\r\n") }));
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("Valid|Not Ollama Inc.\r\n") }));
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("NotSigned|\r\n") }));
  assert.ok(await signaturfeil("ollama", "C:\\t\\OllamaSetup.exe", { plattform: "win32", env, kjor: ps("HashMismatch|Ollama Inc.\r\n") }));
});

test("signaturkontrollen skiller en feil signatur fra en kontroll som ikke fikk kjørt", async () => {
  const svar = (kode: number | null, stdout = "") => async () => ({ kode, stdout, stderr: "" });
  const env = { SystemRoot: "C:\\Windows" };
  // codesign: 1 og 3 er feil signatur, 2 og tidsavbrudd betyr at kontrollen ikke fikk kjørt.
  assert.deepEqual(await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: svar(3) }), { feil: "codesign: kode 3", kjorte: true });
  assert.equal((await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: svar(1) }))!.kjorte, true);
  assert.equal((await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: svar(2) }))!.kjorte, false);
  assert.equal((await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: svar(null) }))!.kjorte, false);
  // PowerShell sperret (kode ≠ 0) eller uten svar: fikk ikke kjørt. «NotSigned»: feil signatur.
  assert.equal((await signaturkontroll("ollama", "C:\\x.exe", { plattform: "win32", env, kjor: svar(1) }))!.kjorte, false);
  assert.equal((await signaturkontroll("ollama", "C:\\x.exe", { plattform: "win32", env, kjor: svar(0, "NotSigned||\r\n") }))!.kjorte, true);
  // Gatekeeper (notarisering og tilbakekalling): spctl etter codesign. 3 betyr avvist.
  const kall: string[] = [];
  const mac = (spctl: number) => async (fil: string) => (kall.push(fil), { kode: fil.endsWith("spctl") ? spctl : 0, stdout: "", stderr: "" });
  assert.equal(await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: mac(0), notarisert: true }), null);
  assert.deepEqual(kall, ["/usr/bin/codesign", "/usr/sbin/spctl"]);
  assert.deepEqual(await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: mac(3), notarisert: true }), { feil: "spctl: kode 3", kjorte: true });
  assert.equal((await signaturkontroll("ollama", "/x/Ollama.app", { plattform: "darwin", kjor: mac(1), notarisert: true }))!.kjorte, false);
});

test("Ollama startes uten nøkler i miljøet, uten skymodeller og på Leivs adresse", () => {
  const env = ollamamiljo("http://127.0.0.1:11999", { PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-x", OPENAI_API_KEY: "sk-x", GITHUB_TOKEN: "ghp_x", OLLAMA_HOST: "0.0.0.0" });
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.GITHUB_TOKEN, undefined);
  assert.equal(env.OLLAMA_NO_CLOUD, "1");
  assert.equal(env.OLLAMA_HOST, "127.0.0.1:11999");
  assert.equal(env.PATH, "/usr/bin");
  // En adresse på en annen maskin settes ikke, og OLLAMA_HOST fra miljøet følger ikke med (Ollama lytter da på 127.0.0.1).
  assert.equal(ollamamiljo("http://192.168.1.5:11434", { OLLAMA_HOST: "0.0.0.0" }).OLLAMA_HOST, undefined);
  // Også når brukeren har slått på «La kommandoer bruke nøkler fra miljøet»: Ollama får ingen nøkler.
  fs.mkdirSync(process.env.LEIV_HJEM!, { recursive: true });
  fs.writeFileSync(stier.konfig, JSON.stringify({ agenter: { miljonokler: true } }));
  try {
    const med = ollamamiljo("http://127.0.0.1:11999", { PATH: "/usr/bin", GITHUB_TOKEN: "ghp_x", AWS_SECRET_ACCESS_KEY: "y" });
    assert.equal(med.GITHUB_TOKEN, undefined);
    assert.equal(med.AWS_SECRET_ACCESS_KEY, undefined);
  } finally {
    fs.rmSync(stier.konfig, { force: true });
  }
});

/* ---------- Kantilfeller ---------- */

const feilkode = (kode: string, tekst?: RegExp) => (e: any) => e instanceof n.Ollamafeil && e.kode === kode && (!tekst || tekst.test(e.message));

test("Ollama svarer allerede (for eksempel i Docker): ingenting lastes ned eller startes", async () => {
  const m = { ...maskin("darwin"), svarer: async () => true };
  const r = await lastNed(m);
  assert.equal(r.uendret, true);
  assert.equal(r.program, "");
  assert.deepEqual(valg.forespørsler, [], "ingenting hentet fra GitHub");
  assert.deepEqual(logg.hendelser, []);
  assert.equal(logg.fremdrift.at(-1)!.tekst, "Ollama kjører allerede.");
});

test("to nedlastinger samtidig: den andre får «pagar»", async () => {
  valg.treg = true;
  const kontroll = new AbortController();
  let startet!: () => void;
  const iGang = new Promise<void>((r) => (startet = r));
  const forste = n.lastNedOllama({ adresse: ADRESSE, kilde, maskin: maskin("darwin"), signal: kontroll.signal, ved: (f) => f.steg === "laster-ned" && startet() });
  await iGang;
  assert.equal(n.ollamaNedlastingPagar(), true);
  await assert.rejects(lastNed(maskin("darwin")), feilkode("pagar", /allerede/));
  kontroll.abort();
  await assert.rejects(forste, (e: any) => e.name === "AbortError");
  assert.equal(n.ollamaNedlastingPagar(), false);
});

test("for lite plass på disken: stopper før nedlastingen, med en tekst om plass", async () => {
  valg.storrelse = 1e15;
  await assert.rejects(lastNed(maskin("darwin")), feilkode("plass", /ikke nok ledig plass/));
  assert.ok(!valg.forespørsler.some((f) => f.includes("/nedlasting/")), "fila ble ikke hentet");
});

test("full disk under nedlastingen (ENOSPC) gir en tekst om plass, ikke om nettet", async () => {
  const ekte = fs.createWriteStream;
  (fs as any).createWriteStream = () =>
    new Writable({
      write(_b: Buffer, _k: string, ferdig: (e?: Error) => void) {
        ferdig(Object.assign(new Error("no space left on device"), { code: "ENOSPC" }));
      },
    });
  try {
    await assert.rejects(lastNed(maskin("darwin")), feilkode("plass", /plass på disken/));
  } finally {
    (fs as any).createWriteStream = ekte;
  }
  assert.ok(ingenStaging());
});

test("ingen nett: en tekst om internett, og ingenting installeres", async () => {
  const stengt = net.createServer();
  await new Promise<void>((r) => stengt.listen(0, "127.0.0.1", () => r()));
  const port = (stengt.address() as net.AddressInfo).port;
  await new Promise<void>((r) => stengt.close(() => r()));
  await assert.rejects(
    n.lastNedOllama({ adresse: ADRESSE, ved, maskin: maskin("darwin"), kilde: `http://127.0.0.1:${port}/repos/ollama/ollama/releases/latest` }),
    feilkode("nedlasting", /koblet til internett/),
  );
  assert.deepEqual(logg.hendelser, []);
});

test("nedlastingen står stille: stoppes etter en stund, med en tekst om nettet", async () => {
  valg.treg = true;
  await assert.rejects(lastNed({ ...maskin("darwin"), stilleMs: 300 }), feilkode("nedlasting", /stoppet opp/));
  assert.deepEqual(logg.hendelser, []);
  assert.ok(ingenStaging());
});

test("GitHub svarer 403 (for mange forespørsler), eller utgivelsen mangler fila: prøv igjen om litt", async () => {
  valg.apiStatus = 403;
  await assert.rejects(lastNed(maskin("darwin")), feilkode("nedlasting", /Prøv igjen om litt/));
  valg.apiStatus = 200;
  valg.utenFil = true;
  await assert.rejects(lastNed(maskin("win32")), feilkode("nedlasting", /Prøv igjen om litt/));
  assert.deepEqual(logg.hendelser, []);
});

test("mer data enn GitHub oppga: nedlastingen stoppes før disken fylles", async () => {
  valg.forMye = true;
  await assert.rejects(lastNed(maskin("darwin")), feilkode("kontrollsum", /større enn den skulle være/));
  assert.deepEqual(logg.hendelser, []);
  assert.ok(ingenStaging());
});

test("signaturkontrollen fikk ikke kjørt: en egen tekst, ikke «ikke fra Ollama»", async () => {
  await assert.rejects(lastNed(maskin("win32", "kjorte-ikke")), feilkode("signatur", /fikk ikke kontrollert fila/));
  assert.deepEqual(logg.kjort, [], "installasjonsprogrammet kjøres ikke");
});

test("Windows: installasjonsprogrammet stopper med en feilkode, og teksten sier at Ollama kan være delvis installert", async () => {
  const m = maskin("win32");
  const kjor = m.kjor!;
  m.kjor = async (fil, a, v) => (await kjor(fil, a, v), { kode: 2 });
  await assert.rejects(lastNed(m), feilkode("installasjon", /delvis installert/));
  assert.deepEqual(logg.startet, []);
  assert.ok(ingenStaging());
});

test("Windows: Avbryt under installasjonen stopper ikke installasjonsprogrammet midt i", async () => {
  const kontroll = new AbortController();
  const m = maskin("win32");
  const kjor = m.kjor!;
  let ferdigInstallert = false;
  m.kjor = async (fil, a, v) => {
    kontroll.abort();
    assert.equal(v.signal, undefined);
    const r = await kjor(fil, a, v);
    ferdigInstallert = true;
    return r;
  };
  await assert.rejects(
    n.lastNedOllama({ adresse: ADRESSE, ved, kilde, maskin: m, signal: kontroll.signal }),
    (e: any) => e.name === "AbortError",
  );
  assert.ok(ferdigInstallert, "installasjonsprogrammet kjørte ferdig");
  assert.ok(fs.existsSync(path.join(lokal, "Programs", "Ollama", "ollama.exe")));
});

test("Windows: en ollama.exe som ikke er signert (for eksempel en halv installasjon), installeres på nytt", async () => {
  fs.mkdirSync(path.join(lokal, "Programs", "Ollama"), { recursive: true });
  fs.writeFileSync(path.join(lokal, "Programs", "Ollama", "ollama.exe"), "halv");
  let kall = 0;
  const m = maskin("win32");
  // Den gamle fila er ikke signert. OllamaSetup.exe er det.
  m.signatur = async (f) => (logg.hendelser.push("signatur"), kall++ === 0 ? { feil: "HashMismatch", kjorte: true } : null);
  const r = await lastNed(m);
  assert.equal(r.uendret, undefined);
  assert.deepEqual(logg.hendelser, ["signatur", "signatur", "kjor OllamaSetup.exe"]);
  assert.equal(fs.readFileSync(r.program, "utf8"), "MZ");
});

test("Windows: svarer ikke Ollama-appen etter 15 sekunder, starter Leiv tjenesten", async () => {
  const m = maskin("win32");
  const kjor = m.kjor!;
  let kjorer = false;
  m.kjor = async (fil, a, v) => {
    await kjor(fil, a, v);
    return { kode: 0 };
  };
  // Appen starter aldri av seg selv. Bare Leivs start får Ollama til å svare.
  m.svarer = async () => kjorer;
  m.start = (program, adresse) => {
    logg.startet.push({ program, adresse });
    kjorer = true;
  };
  const r = await lastNed(m);
  assert.deepEqual(logg.startet, [{ program: r.program, adresse: ADRESSE }]);
});

test("Mac: en Ollama-app som ikke er signert av Ollama, startes ikke, og Leiv forklarer hvorfor", async () => {
  const app = path.join(programmer, "Ollama.app");
  fs.mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
  await assert.rejects(lastNed(maskin("darwin", false)), feilkode("signatur", /ikke signert av Ollama, så Leiv starter den ikke/));
  assert.deepEqual(logg.startet, []);
  assert.deepEqual(valg.forespørsler, []);
});

test("Mac: kommer en Ollama-app til mens Leiv laster ned, beholdes den, og Leivs kopi forkastes", async () => {
  const m = maskin("darwin");
  const pakkUt = m.pakkUt!;
  m.pakkUt = async (zip, mappe, signal) => {
    await pakkUt(zip, mappe, signal);
    fs.mkdirSync(path.join(programmer, "Ollama.app", "Contents", "Resources"), { recursive: true });
  };
  const r = await lastNed(m);
  assert.equal(r.uendret, true);
  assert.equal(r.program, path.join(programmer, "Ollama.app", "Contents", "Resources", "ollama"));
  assert.ok(!fs.existsSync(brukerapp()));
  assert.ok(ingenStaging());
});

test("Mac: ~/Applications på en annen disk (EXDEV): appen kopieres med ditto", async () => {
  const m = maskin("darwin");
  const kjor = m.kjor!;
  m.kjor = async (fil, a, v) => {
    if (fil === "/usr/bin/ditto") fs.cpSync(a[0]!, a[1]!, { recursive: true });
    return kjor(fil, a, v);
  };
  const ekte = fs.renameSync;
  (fs as any).renameSync = (fra: string, til: string) => {
    if (til.endsWith("Ollama.app")) throw Object.assign(new Error("cross-device link"), { code: "EXDEV" });
    return ekte(fra, til);
  };
  try {
    const r = await lastNed(m);
    assert.ok(fs.statSync(r.program).isFile());
  } finally {
    (fs as any).renameSync = ekte;
  }
  assert.ok(logg.kjort.some((k) => k.fil === "/usr/bin/ditto"));
  assert.equal(logg.kjort.find((k) => k.fil === "/usr/bin/ditto")!.env.ANTHROPIC_API_KEY, undefined);
});

/* ---------- Hvor Ollama er installert, og hvem som kan ha lagt den der ---------- */

test("Homebrew eller PATH: en ollama i en mappe andre kan skrive i, startes ikke, og Leiv laster ned sin egen", async () => {
  const brew = path.join(hjem, "homebrew", "bin");
  fs.mkdirSync(brew, { recursive: true });
  fs.chmodSync(brew, 0o777);
  fs.writeFileSync(path.join(brew, "ollama"), "#!/bin/sh\n", { mode: 0o755 });
  assert.equal(trygPlassering(path.join(brew, "ollama")), false);
  const r = await lastNed(maskin("darwin"));
  assert.equal(r.uendret, undefined, "ikke startet");
  assert.equal(r.program, path.join(brukerapp(), "Contents", "Resources", "ollama"));
  assert.ok(!logg.startet.some((s) => s.program.startsWith(brew)));
  // Med en trygg mappe godtas den.
  fs.chmodSync(brew, 0o755);
  assert.equal(trygPlassering(path.join(brew, "ollama")), true);
});

test("trygPlassering: eieren og hvem som kan skrive i hver mappe over fila", { skip: process.platform === "win32" }, () => {
  const mappe = fs.mkdtempSync(path.join(rot, "eier-"));
  const fil = path.join(mappe, "ollama");
  fs.writeFileSync(fil, "x", { mode: 0o755 });
  const uid = process.getuid!();
  assert.equal(trygPlassering(fil, { uid }), true);
  // En annen bruker (verken meg eller root) eier fila.
  if (uid === 0) {
    fs.chownSync(fil, 65534, 65534);
    assert.equal(trygPlassering(fil, { uid }), false);
    fs.chownSync(fil, 0, 0);
  } else assert.equal(trygPlassering(fil, { uid: uid + 1 }), false);
  // Andre kan skrive i fila.
  fs.chmodSync(fil, 0o757);
  assert.equal(trygPlassering(fil, { uid }), false);
  fs.chmodSync(fil, 0o755);
  // En lenke til en fil i en mappe andre kan skrive i.
  const utrygg = fs.mkdtempSync(path.join(rot, "utrygg-"));
  fs.chmodSync(utrygg, 0o777);
  fs.writeFileSync(path.join(utrygg, "ekte"), "x", { mode: 0o755 });
  fs.symlinkSync(path.join(utrygg, "ekte"), path.join(mappe, "lenke"));
  assert.equal(trygPlassering(path.join(mappe, "lenke"), { uid }), false);
  // Gruppen admin (80) kan skrive i Homebrews mapper på Mac. Den kan bruke sudo uansett.
  assert.equal(trygPlassering(fil, { uid, plattform: "darwin" }), true);
  assert.equal(trygPlassering(path.join(rot, "finnes-ikke"), { uid }), false);
});

test("installertOllama: ~/Applications/Ollama.app (der Leiv legger den) finnes, og appen skal signaturkontrolleres", () => {
  const app = path.join(hjem, "Applications", "Ollama.app");
  fs.mkdirSync(app, { recursive: true });
  const funnet = installertOllama({ plattform: "darwin", hjem, programmer, env: { PATH: "" }, brewmapper: [] });
  assert.deepEqual(funnet, { program: path.join(app, "Contents", "Resources", "ollama"), app, kontroll: "signatur" });
});

test("installertOllama på Windows: ollama.exe i PATH bare under %LOCALAPPDATA% eller Programfiler", () => {
  const verktoy = path.join(hjem, "tools");
  const programfiler = path.join(hjem, "Program Files", "Ollama");
  for (const m of [verktoy, programfiler]) {
    fs.mkdirSync(m, { recursive: true });
    fs.writeFileSync(path.join(m, "ollama.exe"), "MZ");
  }
  const sted = (PATH: string) => ({ plattform: "win32" as const, hjem, programmer, env: { PATH, PATHEXT: ".EXE", LOCALAPPDATA: lokal, ProgramFiles: path.join(hjem, "Program Files") }, brewmapper: [] });
  // path.win32 forventer Windows-stier. På Linux og Mac kontrolleres bare at C:\tools-mappen avvises.
  assert.equal(installertOllama(sted(verktoy)), null, "en mappe som C:\\tools godtas ikke");
  if (process.platform === "win32") assert.equal(installertOllama(sted(programfiler))?.program, path.join(programfiler, "ollama.exe"));
});

test("kanStarteOllama: appen og Windows må ha Ollamas signatur, PATH og Homebrew er kontrollert på plasseringen", async () => {
  const feil = async () => ({ feil: "codesign: kode 3", kjorte: true });
  const ok = async () => null;
  assert.equal(await kanStarteOllama({ program: "/Applications/Ollama.app/Contents/Resources/ollama", kontroll: "signatur" }, feil), false);
  assert.equal(await kanStarteOllama({ program: "/Applications/Ollama.app/Contents/Resources/ollama", kontroll: "signatur" }, ok), true);
  assert.equal(await kanStarteOllama({ program: "/opt/homebrew/bin/ollama", kontroll: "eier" }, feil), true);
});

test("Ollama startes når Leiv starter, når Borealis er på og Ollama er installert, men ikke svarer", async () => {
  const startet: string[] = [];
  const avh = (svarer: boolean, installert = true) => ({
    svarer: async () => svarer,
    installert: () => installert,
    start: async (v: { adresse: string }) => (startet.push(v.adresse), true),
  });
  assert.equal(await startOllamaVedOppstart({ aktiv: true, ollamaUrl: "http://127.0.0.1:11434" }, avh(false)), true);
  assert.deepEqual(startet, ["http://127.0.0.1:11434"]);
  assert.equal(await startOllamaVedOppstart({ aktiv: true, ollamaUrl: "http://127.0.0.1:11434" }, avh(true)), false, "svarer allerede");
  assert.equal(await startOllamaVedOppstart({ aktiv: false, ollamaUrl: "http://127.0.0.1:11434" }, avh(false)), false, "Borealis er av");
  assert.equal(await startOllamaVedOppstart({ aktiv: true, ollamaUrl: "http://192.168.1.5:11434" }, avh(false)), false, "annen maskin");
  assert.equal(await startOllamaVedOppstart({ aktiv: true, ollamaUrl: "http://127.0.0.1:11434" }, avh(false, false)), false, "ikke installert");
  assert.equal(startet.length, 1);
});

test("størrelsen på Ollama står også som tall (veiviseren legger den til i nedlastingen)", () => {
  assert.equal(ollamaInstruks("darwin").lastNedForDeg?.gb, 0.23);
  assert.equal(ollamaInstruks("win32").lastNedForDeg?.gb, 2);
});
