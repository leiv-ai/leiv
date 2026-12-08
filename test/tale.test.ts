/**
 * Tale til tekst: WAV-kontroll, stillhetssperre, oppsettet, API-et, OpenAI (falsk fetch), installasjonen av talepakken
 * (falsk npm og nedlasting) og den lokale motoren i en egen prosess med en falsk transformers-modul.
 * Isolert i en egen LEIV_HJEM. Ingen nettverk, og talepakken installeres ikke.
 */
import { nodeArgumenter } from "../kjoretid/node.mjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import crypto from "node:crypto";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tale-"));
process.env.LEIV_HJEM = hjem;
// Egen hjemmemappe, så standardmappen ~/Leiv (som serveren og lagringen lager) ikke havner i den ekte.
const brukerhjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-tale-hjem-"));
process.env.HOME = brukerhjem;
process.env.USERPROFILE = brukerhjem;
process.on("exit", () => fs.rmSync(brukerhjem, { recursive: true, force: true }));
process.env.OLLAMA_HOST = "127.0.0.1:9";

// Hemmeligheter som aldri skal komme ut i svar, hendelser, logger eller miljøet til npm og talearbeideren.
const LAGRET_NOKKEL = "sk-proj-LAGRETnokkelSOMikkeSKALlekke1234567890";
const MILJO_NOKKEL = "sk-proj-MILJOnokkelSOMikkeSKALlekke0987654321";
process.env.TALE_TEST_VERDI = MILJO_NOKKEL;
process.env.OPENAI_API_KEY = "sk-standard-OPENAIvariabelSOMikkeSKALarves";
process.env.npm_config_registry = "https://registry.npmjs.org/";

const lyd = await import("../src/tale/lyd.ts");
const talepakke = await import("../src/tale/talepakke.ts");
const tale = await import("../src/tale/tale.ts");
const { lesKonfig, oppdaterKonfig, lagreNokkel, rensTale } = await import("../src/konfig.ts");
const { startServer } = await import("../src/server.ts");
type Talemodell = "small" | "base";

const { lesWav, lagWav, vurderTale, rensTekst, beskjaerStillhet, delOpp, Talefeil } = lyd;
const { MODELLER, TRANSFORMERS_VERSJON, TALEPAKKE_LAS, TALEPAKKE_PAKKEFIL, taleMappe, modellMappe, npmArgumenter, npmKommando, modellUrl, miljoUtenHemmeligheter, transformersModulUrl } =
  talepakke;

/* ---------- Lydhjelpere ---------- */

const RATE = 16_000;
/** Taleaktig lyd: en tone med stavelsesrytme (4 Hz) og varierende styrke. */
function tale_(sek: number, amp = 0.15): Float32Array {
  const n = Math.round(sek * RATE);
  const ut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const rytme = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t);
    ut[i] = amp * rytme * (0.7 * Math.sin(2 * Math.PI * 180 * t) + 0.3 * Math.sin(2 * Math.PI * 720 * t));
  }
  return ut;
}
const stillhet = (sek: number) => new Float32Array(Math.round(sek * RATE));
function stoy(sek: number, amp: number, frø = 1): Float32Array {
  let x = frø;
  const ut = new Float32Array(Math.round(sek * RATE));
  for (let i = 0; i < ut.length; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    ut[i] = amp * Math.sqrt(3) * (2 * (x / 2147483648) - 1);
  }
  return ut;
}
function slaSammen(...deler: Float32Array[]): Float32Array {
  const ut = new Float32Array(deler.reduce((s, d) => s + d.length, 0));
  let o = 0;
  for (const d of deler) {
    ut.set(d, o);
    o += d.length;
  }
  return ut;
}
/** Tale med en kode i første sample, som den falske modellen leser (se mockkilde). */
function taleMedKode(kode = 0, sek = 1.5): Buffer {
  const s = slaSammen(stillhet(0.2), tale_(sek), stillhet(0.2));
  s[0] = kode / 32768;
  return lagWav(s);
}
/** Lager en WAV med valgfritt format (for å teste avvisning). */
function wavMed(valg: { rate?: number; kanaler?: number; bits?: number; format?: number; data?: Buffer; ekstra?: Buffer; dataLengde?: number }): Buffer {
  const rate = valg.rate ?? RATE;
  const kanaler = valg.kanaler ?? 1;
  const bits = valg.bits ?? 16;
  const data = valg.data ?? Buffer.alloc(3200);
  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0, "ascii");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(valg.format ?? 1, 8);
  fmt.writeUInt16LE(kanaler, 10);
  fmt.writeUInt32LE(rate, 12);
  fmt.writeUInt32LE((rate * kanaler * bits) / 8, 16);
  fmt.writeUInt16LE((kanaler * bits) / 8, 20);
  fmt.writeUInt16LE(bits, 22);
  const dh = Buffer.alloc(8);
  dh.write("data", 0, "ascii");
  dh.writeUInt32LE(valg.dataLengde ?? data.length, 4);
  const kropp = Buffer.concat([Buffer.from("WAVE", "ascii"), fmt, valg.ekstra ?? Buffer.alloc(0), dh, data]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(kropp.length, 4);
  return Buffer.concat([riff, kropp]);
}

/* ---------- Falsk talepakke ---------- */

const MOCKLOGG = path.join(hjem, "mock-logg.jsonl");
const LASTEFEIL = path.join(hjem, "mock-lastefeil");

/** Erstatning for transformers.js. Skriver det den blir bedt om til MOCKLOGG, og svarer ut fra koden i første sample. */
const mockkilde = `import fs from "node:fs";
const skriv = (h) => fs.appendFileSync(${JSON.stringify(MOCKLOGG)}, JSON.stringify(h) + "\\n");
export const env = { allowRemoteModels: true, allowLocalModels: false, localModelPath: "/models/", useFSCache: true };
export async function pipeline(oppgave, repo, valg) {
  skriv({ hva: "last", pid: process.pid, oppgave, repo, valg, env: { ...env }, miljo: { openai: "OPENAI_API_KEY" in process.env, egen: "TALE_TEST_VERDI" in process.env, npm: "npm_config_registry" in process.env, path: Object.keys(process.env).some((k) => k.toUpperCase() === "PATH") } });
  if (fs.existsSync(${JSON.stringify(LASTEFEIL)})) throw new Error("Fant ikke onnx/encoder_model_q4.onnx");
  const kjor = async (lyd, v) => {
    const kode = Math.round(lyd[0] * 32768);
    skriv({ hva: "kjor", repo, v, sekunder: lyd.length / 16000, kode });
    if (kode === 1111) return { text: " . " };
    if (kode === 2222) throw new Error("ONNX-feil i testen");
    if (kode === 3333) await new Promise((r) => setTimeout(r, 8000));
    return { text: "  Hei, dette er   en test.  " };
  };
  kjor.dispose = async () => skriv({ hva: "frigjort", repo });
  return kjor;
}
`;

function lesMocklogg(): any[] {
  try {
    return fs.readFileSync(MOCKLOGG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/** Det npm ville lagt i <tale>/node_modules: en pakke med samme exports som @huggingface/transformers 4.3.2. */
function skrivFalskTransformers(versjon = TRANSFORMERS_VERSJON) {
  const mappe = path.join(taleMappe(), "node_modules", "@huggingface", "transformers");
  fs.mkdirSync(path.join(mappe, "dist"), { recursive: true });
  fs.writeFileSync(
    path.join(mappe, "package.json"),
    JSON.stringify({
      name: "@huggingface/transformers",
      version: versjon,
      type: "module",
      main: "./dist/transformers.node.cjs",
      exports: {
        node: { import: { types: "./types/transformers.d.ts", default: "./dist/transformers.node.mjs" }, require: { default: "./dist/transformers.node.cjs" } },
        default: { default: "./dist/transformers.web.js" },
      },
    }),
  );
  fs.writeFileSync(path.join(mappe, "dist", "transformers.node.mjs"), mockkilde);
}

const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");
/** Små falske modellfiler med kjent innhold, i de ekte repoene og revisjonene. */
const FALSKE_FILER: Record<Talemodell, Map<string, Buffer>> = {
  small: new Map([
    ["config.json", Buffer.from('{"model_type":"whisper","test":"small"}')],
    ["onnx/encoder_model_q4.onnx", crypto.randomBytes(180_000)],
    ["onnx/decoder_model_merged_q4.onnx", crypto.randomBytes(420_000)],
  ]),
  base: new Map([
    ["config.json", Buffer.from('{"model_type":"whisper","test":"base"}')],
    ["onnx/encoder_model.onnx", crypto.randomBytes(90_000)],
  ]),
};
const FALSKE_DEFS = Object.fromEntries(
  (["small", "base"] as const).map((m) => [
    m,
    { ...MODELLER[m], filer: [...FALSKE_FILER[m]].map(([sti, innhold]) => ({ sti, bytes: innhold.length, sha256: sha(innhold) })) },
  ]),
) as Record<Talemodell, (typeof MODELLER)["small"]>;

/** Små falske pakker for talepakken, med kjent sha512. Pakken for plan9 skal ikke lastes ned. */
const FALSKE_PAKKER = new Map<string, Buffer>([
  ["node_modules/@huggingface/transformers", crypto.randomBytes(70_000)],
  ["node_modules/onnxruntime-web", crypto.randomBytes(5_000)],
  ["node_modules/@img/sharp-plan9-x64", crypto.randomBytes(1_000)],
]);
const sha512 = (b: Buffer) => `sha512-${crypto.createHash("sha512").update(b).digest("base64")}`;
const pakkeUrl = (nokkel: string) => `https://registry.example/${nokkel.replace("node_modules/", "")}/-/pakke-1.0.0.tgz`;
const FALSK_LAS = {
  lockfileVersion: 3,
  packages: {
    "": { name: "leiv-talepakke", dependencies: { "@huggingface/transformers": TRANSFORMERS_VERSJON } },
    ...Object.fromEntries(
      [...FALSKE_PAKKER].map(([nokkel, innhold]) => [
        nokkel,
        {
          version: nokkel.endsWith("transformers") ? TRANSFORMERS_VERSJON : "1.0.0",
          resolved: pakkeUrl(nokkel),
          integrity: sha512(innhold),
          ...(nokkel.includes("plan9") ? { os: ["plan9"], cpu: ["x64"], optional: true } : {}),
        },
      ]),
    ),
  },
};
talepakke.settLasefil(FALSK_LAS);

interface Npmkall {
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** package.json og package-lock.json slik de lå i talemappen da npm ble startet. */
  pakkefil: unknown;
  lasefil: unknown;
  /** Innholdet i tarballmappen da npm ble startet (filnavn og innhold). */
  tarballer: Map<string, Buffer>;
}
/** Falsk npm og nedlasting. `hentet` samler adressene, `odelegg` gir feil innhold for én fil eller pakke. */
function falskeVerktoy(valg: { npmKode?: number; odelegg?: string; vent?: Promise<void>; status?: number; heng?: boolean } = {}) {
  const npm: Npmkall[] = [];
  const hentet: string[] = [];
  return {
    npm,
    hentet,
    verktoy: {
      kjorNpm: async (args: string[], v: { cwd: string; env: NodeJS.ProcessEnv; logg: (t: string) => void }) => {
        const les = (navn: string) => JSON.parse(fs.readFileSync(path.join(v.cwd, navn), "utf8"));
        const tmappe = path.join(v.cwd, "tarballer");
        const tarballer = new Map(fs.readdirSync(tmappe).map((f) => [f, fs.readFileSync(path.join(tmappe, f))]));
        npm.push({ args, cwd: v.cwd, env: v.env, pakkefil: les("package.json"), lasefil: les("package-lock.json"), tarballer });
        v.logg("added 42 packages in 3s\n");
        if ((valg.npmKode ?? 0) === 0) skrivFalskTransformers();
        return valg.npmKode ?? 0;
      },
      hent: (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        hentet.push(u);
        if (valg.vent) await valg.vent;
        const pakke = [...FALSKE_PAKKER].find(([nokkel]) => pakkeUrl(nokkel) === u);
        if (pakke) {
          const [nokkel, innhold] = pakke;
          return new Response(valg.odelegg === nokkel ? Buffer.concat([innhold, Buffer.from("x")]) : innhold, { status: 200 });
        }
        if (valg.status) return new Response("nei", { status: valg.status });
        const m = /^https:\/\/huggingface\.co\/(.+)\/resolve\/([0-9a-f]{40})\/(.+)$/.exec(u);
        const modell = (["small", "base"] as const).find((x) => m && MODELLER[x].repo === m[1] && MODELLER[x].revisjon === m[2]);
        const innhold = modell ? FALSKE_FILER[modell].get(m![3]) : undefined;
        if (!innhold) return new Response("finnes ikke", { status: 404 });
        const data = valg.odelegg === m![3] ? Buffer.from(innhold).fill(7, 0, 10) : innhold;
        // Send i biter, slik at fremdriften kan følges. «heng» sender én bit og står så stille (som et brutt nett).
        let o = 0;
        const strom = new ReadableStream<Uint8Array>({
          start(k) {
            init?.signal?.addEventListener("abort", () => k.error(new DOMException("Avbrutt", "AbortError")));
          },
          pull(k) {
            if (valg.heng && o > 0) return new Promise(() => {});
            if (o >= data.length) return k.close();
            k.enqueue(new Uint8Array(data.subarray(o, o + 32_768)));
            o += 32_768;
          },
        });
        return new Response(strom, { status: 200, headers: { "content-length": String(data.length) } });
      }) as typeof fetch,
    },
  };
}

function nullstillTalepakke() {
  fs.rmSync(taleMappe(), { recursive: true, force: true });
  fs.rmSync(MOCKLOGG, { force: true });
  fs.rmSync(LASTEFEIL, { force: true });
}

/* ---------- Server ---------- */

async function ledigPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const p = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

let leiv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  leiv = await startServer({ port: await ledigPort(), planlegger: false });
});
after(async () => {
  tale.settTaleavhengigheter();
  talepakke.settModelldefinisjoner(null);
  await leiv?.stopp();
  fs.rmSync(hjem, { recursive: true, force: true, maxRetries: 5 });
});

const hoder = () => ({ "x-leiv-token": leiv.token });
async function api(metode: string, sti: string, kropp?: unknown) {
  const r = await fetch(`${leiv.url}/api${sti}`, {
    method: metode,
    headers: { ...hoder(), "content-type": "application/json" },
    body: kropp === undefined ? undefined : JSON.stringify(kropp),
  });
  const tekst = await r.text();
  return { status: r.status, tekst, data: JSON.parse(tekst) as any };
}
async function send(wav: Buffer, motor?: string) {
  const r = await fetch(`${leiv.url}/api/tale${motor ? `?motor=${motor}` : ""}`, {
    method: "POST",
    headers: { ...hoder(), "content-type": "audio/wav" },
    body: new Uint8Array(wav),
  });
  const tekst = await r.text();
  return { status: r.status, tekst, data: JSON.parse(tekst) as any };
}
/** Starter installasjonen og leser hele hendelsesstrømmen. */
async function installer(modell?: string) {
  const r = await fetch(`${leiv.url}/api/tale/installer`, {
    method: "POST",
    headers: { ...hoder(), "content-type": "application/json" },
    body: JSON.stringify(modell === undefined ? {} : { modell }),
  });
  const tekst = await r.text();
  const hendelser = r.headers.get("content-type")?.startsWith("text/event-stream")
    ? tekst.split("\n\n").filter((b) => b.startsWith("data: ")).map((b) => JSON.parse(b.slice(6)))
    : [];
  return { status: r.status, tekst, hendelser, data: hendelser.length ? undefined : (JSON.parse(tekst) as any) };
}

/** Fanger alt som skrives til konsollen og stderr mens `f` kjører (og sender det videre som vanlig). */
async function medLogg<T>(f: () => Promise<T>): Promise<{ verdi: T; logg: string }> {
  const biter: string[] = [];
  const metoder = ["log", "error", "warn", "info", "debug"] as const;
  const gamle = metoder.map((m) => console[m]);
  const gammelStderr = process.stderr.write.bind(process.stderr);
  metoder.forEach((m, i) => {
    console[m] = (...a: unknown[]) => {
      biter.push(a.map(String).join(" "));
      gamle[i].apply(console, a);
    };
  });
  process.stderr.write = ((b: any, ...r: any[]) => {
    biter.push(String(b));
    return gammelStderr(b, ...r);
  }) as typeof process.stderr.write;
  try {
    const verdi = await f();
    return { verdi, logg: biter.join("\n") };
  } finally {
    metoder.forEach((m, i) => (console[m] = gamle[i]));
    process.stderr.write = gammelStderr;
  }
}

const lekker = (tekst: string) => [LAGRET_NOKKEL, MILJO_NOKKEL, process.env.OPENAI_API_KEY!].some((n) => tekst.includes(n) || tekst.includes(n.slice(8, 30)));

/* ================= WAV og stillhet ================= */

test("leser 16 kHz mono 16-bit WAV og lager WAV med klipping til [-1, 1]", () => {
  const wav = lagWav(Float32Array.from([0, 0.5, -0.5, 1.004, -1.5]));
  assert.equal(wav.length, 44 + 10);
  assert.equal(wav.readInt16LE(44 + 6), 32767, "1,004 klippes til 32767 i stedet for å snu fortegn");
  assert.equal(wav.readInt16LE(44 + 8), -32768);
  const l = lesWav(wav);
  assert.equal(l.samplingsrate, 16000);
  assert.equal(l.samples.length, 5);
  assert.ok(Math.abs(l.samples[1] - 0.5) < 0.001);
  assert.ok(Math.abs(l.sekunder - 5 / 16000) < 1e-9);
});

test("godtar ekstra deler, oddetallsfyll, WAVE_FORMAT_EXTENSIBLE og en datadel med feil lengde", () => {
  // LIST-del med oddetallslengde og fyllbyte foran data.
  const liste = Buffer.concat([Buffer.from("LIST", "ascii"), Buffer.from([3, 0, 0, 0]), Buffer.from("abc"), Buffer.from([0])]);
  assert.equal(lesWav(wavMed({ ekstra: liste })).samples.length, 1600);
  // Strømmede opptak skriver ofte 0xFFFFFFFF som lengde.
  assert.equal(lesWav(wavMed({ dataLengde: 0xffffffff })).samples.length, 1600);
  // WAVE_FORMAT_EXTENSIBLE med PCM som underformat.
  const ext = wavMed({});
  const fmtStart = 12 + 8;
  const utvidet = Buffer.concat([ext.subarray(0, 12), Buffer.from("fmt ", "ascii"), Buffer.from([40, 0, 0, 0]), ext.subarray(fmtStart, fmtStart + 16), Buffer.alloc(24), ext.subarray(fmtStart + 16)]);
  utvidet.writeUInt16LE(0xfffe, fmtStart);
  utvidet.writeUInt16LE(22, fmtStart + 16);
  utvidet.writeUInt16LE(1, fmtStart + 16 + 8);
  utvidet.writeUInt32LE(utvidet.length - 8, 4);
  assert.equal(lesWav(utvidet).samples.length, 1600);
});

test("avviser alt som ikke er 16 kHz mono 16-bit PCM, tomme og for lange opptak", () => {
  const feil = (b: Buffer, re: RegExp) =>
    assert.throws(() => lesWav(b), (e: unknown) => e instanceof Talefeil && e.status === 400 && re.test(e.message));
  feil(Buffer.from("dette er ikke lyd"), /ikke en WAV-fil/);
  feil(Buffer.alloc(0), /ikke en WAV-fil/);
  feil(Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE", "latin1")]), /mangler lyddata/);
  feil(wavMed({ rate: 44100, kanaler: 2 }), /44,1 kHz, 2 kanaler, 16-bit.*16 kHz, mono, 16-bit/);
  feil(wavMed({ rate: 48000 }), /48 kHz/);
  feil(wavMed({ bits: 8 }), /8-bit/);
  feil(wavMed({ format: 3, bits: 32 }), /ikke PCM/);
  feil(wavMed({ data: Buffer.alloc(0) }), /tomt/);
  feil(lagWav(new Float32Array(16000 * 183)), /for langt \(maks 3 minutter\)/);
  // Akkurat 3 minutter går.
  assert.equal(lesWav(lagWav(new Float32Array(16000 * 180))).sekunder, 180);
});

test("stillhetssperren slipper gjennom tale og stopper stillhet, sus, jevn støy og korte smell", () => {
  assert.equal(vurderTale(stillhet(3)).harTale, false);
  assert.equal(vurderTale(new Float32Array(0)).harTale, false);
  assert.equal(vurderTale(stoy(3, 0.001)).harTale, false, "svakt sus");
  assert.equal(vurderTale(stoy(3, 0.01)).harTale, false, "jevn vifte-/romstøy");
  assert.equal(vurderTale(slaSammen(stillhet(1), tale_(0.3), stillhet(1))).harTale, false, "under 0,4 s");
  assert.ok(vurderTale(slaSammen(stillhet(1), tale_(0.3), stillhet(1))).taleSekunder < 0.4);

  const kort = vurderTale(slaSammen(stillhet(1), tale_(0.8), stillhet(1)));
  assert.equal(kort.harTale, true);
  assert.ok(kort.taleSekunder >= 0.4 && kort.taleSekunder <= 0.85, `taletid ${kort.taleSekunder}`);
  assert.equal(vurderTale(tale_(4)).harTale, true, "tale uten pauser");
  assert.equal(vurderTale(slaSammen(stoy(1, 0.001), tale_(1.2, 0.02), stoy(1, 0.001, 7))).harTale, true, "lav stemme");
  assert.equal(vurderTale(slaSammen(stoy(1, 0.008), tale_(1.5, 0.12), stoy(1, 0.008, 3))).harTale, true, "tale i støy");
  // Ett sekund tale i et opptak på 3 minutter.
  assert.equal(vurderTale(slaSammen(stillhet(90), tale_(1), stillhet(89))).harTale, true);
});

test("teksten ryddes, og bare tegnsetting regnes som ingen tekst", () => {
  assert.equal(rensTekst("  Hei,   dette er\n en test. "), "Hei, dette er en test.");
  assert.equal(rensTekst(" . "), "");
  assert.equal(rensTekst("…!?"), "");
  assert.equal(rensTekst(""), "");
  // Stille stykker i lange opptak blir «.» hos Whisper (målt med NB-Whisper small: «… til Kari..»).
  assert.equal(rensTekst("Send det til Kari.."), "Send det til Kari.");
  assert.equal(rensTekst("Til Kari. . Neste sak."), "Til Kari. Neste sak.");
  assert.equal(rensTekst("Ferdig? ."), "Ferdig?");
  assert.equal(rensTekst("Hva nå... tja."), "Hva nå... tja.", "ellipse får stå");
  assert.equal(rensTekst("Det koster 1.5 kr."), "Det koster 1.5 kr.");
});

test("lang stillhet før og etter talen klippes bort, med margin, og pauser inni får stå", () => {
  const sek = (s: Float32Array) => s.length / RATE;
  const t = slaSammen(stillhet(20), tale_(2), stillhet(30));
  const b = beskjaerStillhet(t);
  assert.ok(Math.abs(sek(b) - (0.8 + 2 + 1.5)) < 0.05, `klippet til ${sek(b)} s`);
  assert.ok(vurderTale(b).taleSekunder >= vurderTale(t).taleSekunder - 0.02, "all talen er med");
  // Lav stemme i sus: hele talen er med.
  const lav = slaSammen(stoy(10, 0.001), tale_(1.2, 0.02), stoy(10, 0.001, 7));
  const bl = beskjaerStillhet(lav);
  const energi = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0);
  assert.ok(sek(bl) < 4, `lav stemme: ${sek(bl)} s`);
  assert.ok(energi(bl) >= energi(tale_(1.2, 0.02)), "de svake kantene av talen er med (marginen dekker dem)");
  // Ingenting å klippe: samme lyd tilbake (kort stillhet, pause inni, ren stillhet, tom).
  for (const s of [slaSammen(stillhet(0.2), tale_(1.5), stillhet(0.2)), slaSammen(tale_(20), stillhet(5), tale_(20)), stillhet(3), new Float32Array(0)]) {
    assert.equal(beskjaerStillhet(s), s);
  }
});

/* ================= Oppsett og modeller ================= */

test("modellene er festet til riktige repoer, revisjoner og dtype, og hentes fra huggingface.co", () => {
  assert.equal(MODELLER.small.repo, "onnx-community/nb-whisper-small-ONNX");
  assert.equal(MODELLER.small.revisjon, "307f92865a516f11c7801c9dfe39ac7591fa5d34");
  assert.deepEqual(MODELLER.small.dtype, { encoder_model: "q4", decoder_model_merged: "q4" });
  assert.equal(MODELLER.base.repo, "onnx-community/nb-whisper-base-ONNX");
  assert.equal(MODELLER.base.revisjon, "9bdce3acaeb772f968d0271cab8c72d883123cc9");
  for (const m of Object.values(MODELLER)) {
    const stier = m.filer.map((f) => f.sti);
    for (const f of ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json"]) assert.ok(stier.includes(f), `${m.id}: ${f}`);
    // transformers.js ser etter encoder_model<suffiks> og decoder_model_merged<suffiks> ut fra dtype.
    const suffiks = (d: string) => ({ fp32: "", q8: "_quantized", q4: "_q4" })[d];
    assert.ok(stier.includes(`onnx/encoder_model${suffiks(m.dtype.encoder_model)}.onnx`));
    assert.ok(stier.includes(`onnx/decoder_model_merged${suffiks(m.dtype.decoder_model_merged)}.onnx`));
    for (const f of m.filer) assert.match(f.sha256, /^[0-9a-f]{64}$/);
  }
  const mb = (m: Talemodell) => Math.round(MODELLER[m].filer.reduce((s, f) => s + f.bytes, 0) / 1e6);
  assert.equal(mb("small"), 303);
  assert.equal(mb("base"), 246);
  assert.equal(
    modellUrl(MODELLER.small, MODELLER.small.filer.at(-1)!),
    "https://huggingface.co/onnx-community/nb-whisper-small-ONNX/resolve/307f92865a516f11c7801c9dfe39ac7591fa5d34/onnx/decoder_model_merged_q4.onnx",
  );
  assert.deepEqual(npmArgumenter("/x/tale"), ["ci", "--prefix", "/x/tale", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier"]);
  assert.equal(modellMappe("small"), path.join(hjem, "tale", "modeller", "onnx-community", "nb-whisper-small-ONNX"));
});

test("taleoppsettet: «av» og «small» uten talepakke, ugyldige verdier ignoreres, og forrige verdi beholdes", () => {
  nullstillTalepakke();
  assert.deepEqual(lesKonfig().tale, { motor: "av", modell: "small" });
  assert.deepEqual(rensTale({ motor: "sky", modell: "large" }), { motor: "av", modell: "small" });
  assert.deepEqual(rensTale({ motor: "openai" }, { motor: "lokal", modell: "base" }), { motor: "openai", modell: "base" });
  assert.deepEqual(rensTale("tull", { motor: "nettleser", modell: "small" }), { motor: "nettleser", modell: "small" });
});

test("miljøet til npm og talearbeideren mangler nøkler; bare npm får npm-innstillinger og proxy", () => {
  const kilde = {
    PATH: "/usr/bin",
    HOME: "/home/x",
    HTTPS_PROXY: "http://bruker:passord@proxy:3128",
    no_proxy: "localhost",
    OPENAI_API_KEY: "a",
    ANTHROPIC_API_KEY: "b",
    GITHUB_TOKEN: "c",
    MIN_NOKKEL: "d",
    DB_PASSWORD: "e",
    TALE_TEST_VERDI: "f",
    LEIV_TOKEN: "g",
    npm_config_registry: "https://registry.npmjs.org/",
    "npm_config_//registry.npmjs.org/:_authToken": "h",
    NPM_TOKEN: "i",
    npm_execpath: "/usr/lib/node_modules/npm/bin/npm-cli.js",
  };
  const npm = miljoUtenHemmeligheter(["TALE_TEST_VERDI"], { forNpm: true, kilde });
  assert.deepEqual(Object.keys(npm).sort(), [
    "HOME",
    "HTTPS_PROXY",
    "NPM_TOKEN",
    "PATH",
    "no_proxy",
    "npm_config_//registry.npmjs.org/:_authToken",
    "npm_config_registry",
    "npm_execpath",
  ]);
  // Talearbeideren trenger verken npm eller nett.
  assert.deepEqual(Object.keys(miljoUtenHemmeligheter(["TALE_TEST_VERDI"], { kilde })).sort(), ["HOME", "PATH"]);
});

test("talepakken er låst: package.json og låsefilen stemmer, og hver pakke har versjon, adresse og sha512", () => {
  assert.equal(TALEPAKKE_LAS.lockfileVersion, 3);
  const pakker = TALEPAKKE_LAS.packages;
  assert.deepEqual(pakker[""].dependencies, TALEPAKKE_PAKKEFIL.dependencies, "npm ci krever at roten stemmer med package.json");
  assert.deepEqual(TALEPAKKE_PAKKEFIL.dependencies, { "@huggingface/transformers": TRANSFORMERS_VERSJON });
  assert.equal(pakker["node_modules/@huggingface/transformers"].version, TRANSFORMERS_VERSJON);
  const andre = Object.entries(pakker).filter(([navn]) => navn);
  assert.ok(andre.length > 20, `${andre.length} pakker`);
  for (const [navn, p] of andre) {
    assert.match(p.version ?? "", /^\d+\.\d+\.\d+/, navn);
    assert.ok(p.resolved?.startsWith("https://registry.npmjs.org/"), `${navn}: ${p.resolved}`);
    assert.match(p.integrity ?? "", /^sha512-/, navn);
  }
  // Ingen intervaller i roten: bare nøyaktige versjoner.
  assert.ok(Object.values(TALEPAKKE_PAKKEFIL.dependencies).every((v) => /^\d+\.\d+\.\d+$/.test(v)));
});

test("npm startes uten skall, med npm-cli.js når den finnes, og stier med & og parenteser går uendret gjennom", () => {
  const rot = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-npm-"));
  const cli = (mappe: string) => {
    const f = path.join(mappe, "node_modules", "npm", "bin", "npm-cli.js");
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "");
    return f;
  };
  const tom = path.join(rot, "tom");
  fs.mkdirSync(tom);
  const args = npmArgumenter(String.raw`C:\Users\R&D (test) %USERNAME%\.leiv\tale`);
  try {
    // Ved siden av Node (Windows-oppsettet), uansett plattform.
    const nodeMappe = path.join(rot, "nodejs");
    const vedSiden = cli(nodeMappe);
    for (const plattform of ["win32", "linux"] as const) {
      const k = npmKommando(args, { plattform, execPath: path.join(nodeMappe, "node.exe"), env: {} });
      assert.deepEqual(k, { kommando: path.join(nodeMappe, "node.exe"), argv: nodeArgumenter([vedSiden, ...args]) });
    }
    // Unix-oppsettet: <prefix>/bin/node og <prefix>/lib/node_modules/npm.
    const unix = cli(path.join(rot, "unix", "lib"));
    const ressurser = path.join(rot, "Ressurser");
    const env = { LEIV_SKRIVEBORD: "1", LEIV_PAKKEROT: path.join(ressurser, "app.asar.unpacked"), LEIV_NPM_CLI: unix, npm_execpath: unix };
    const pakket = { plattform: "darwin" as const, execPath: path.join(nodeMappe, "node"), env };
    assert.throws(() => npmKommando(args, pakket), /fant ikke npm-cli\.js i Leiv-appen/);
    const pakketNpm = path.join(ressurser, "npm", "bin", "npm-cli.js");
    fs.mkdirSync(path.dirname(pakketNpm), { recursive: true });
    fs.writeFileSync(pakketNpm, "");
    assert.deepEqual(npmKommando(args, pakket).argv, nodeArgumenter([pakketNpm, ...args]));
    assert.equal(npmKommando(args, { plattform: "linux", execPath: path.join(rot, "unix", "bin", "node"), env: {} }).argv[nodeArgumenter([]).length], unix);
    // npm_execpath fra npm som startet Leiv, men ikke fra pnpm eller yarn.
    assert.equal(npmKommando(args, { plattform: "linux", execPath: path.join(tom, "node"), env: { npm_execpath: unix } }).argv[nodeArgumenter([]).length], unix);
    const pnpm = path.join(rot, "pnpm.cjs");
    fs.writeFileSync(pnpm, "");
    assert.throws(() => npmKommando(args, { plattform: "linux", execPath: path.join(tom, "node"), env: { npm_execpath: pnpm } }), /fant ikke npm-cli/);

    // Windows: npm.cmd i PATH peker til node_modules\npm i samme mappe.
    const sti = path.join(rot, "annen node");
    const iPath = cli(sti);
    fs.writeFileSync(path.join(sti, "npm.cmd"), "");
    assert.equal(npmKommando(args, { plattform: "win32", execPath: path.join(tom, "node.exe"), env: { Path: `${tom};${sti}` } }).argv[nodeArgumenter([]).length], iPath);
    // Linux: «npm» i PATH er en lenke til npm-cli.js. Bare på en POSIX-maskin: Linux-PATH skilles med «:», og det tegnet står
    // også i stasjonsbokstaven i en Windows-sti (C:\…).
    if (process.platform !== "win32") {
      const bin = path.join(rot, "bin");
      fs.mkdirSync(bin);
      fs.symlinkSync(unix, path.join(bin, "npm"));
      assert.equal(npmKommando(args, { plattform: "linux", execPath: path.join(tom, "node"), env: { PATH: `${tom}:${bin}` } }).argv[nodeArgumenter([]).length], fs.realpathSync(unix));
    }

    // Uten npm-cli.js stopper installasjonen på alle plattformer.
    assert.throws(() => npmKommando(args, { plattform: "darwin", execPath: path.join(tom, "node"), env: { PATH: tom } }), /fant ikke npm-cli/);
    assert.throws(() => npmKommando(args, { plattform: "win32", execPath: path.join(tom, "node.exe"), env: { PATH: tom } }), /fant ikke npm-cli\.js/);
  } finally {
    fs.rmSync(rot, { recursive: true, force: true });
  }
});

test("transformers.js finnes via «exports» i pakken, og stier utenfor pakken avvises", () => {
  nullstillTalepakke();
  skrivFalskTransformers();
  const url = transformersModulUrl();
  assert.ok(url.startsWith("file://"));
  assert.ok(url.endsWith("/tale/node_modules/@huggingface/transformers/dist/transformers.node.mjs"), url);
  assert.equal(talepakke.transformersInstallert(), false, "en pakke uten kontrollsum må installeres på nytt");
  // Feil versjon regnes som ikke installert.
  skrivFalskTransformers("4.2.0");
  assert.equal(talepakke.transformersInstallert(), false);
  const pk = path.join(taleMappe(), "node_modules", "@huggingface", "transformers", "package.json");
  fs.writeFileSync(pk, JSON.stringify({ version: TRANSFORMERS_VERSJON, exports: { node: { import: "../../../../hemmelig.mjs" } } }));
  assert.throws(() => transformersModulUrl(), /utenfor/);
  nullstillTalepakke();
});

/* ================= API uten talepakke ================= */

test("GET /api/tale/status gir motor, modell, talepakke, openai og whisperCpp", async () => {
  nullstillTalepakke();
  const s = await api("GET", "/tale/status");
  assert.equal(s.status, 200);
  assert.equal(s.data.motor, "av");
  assert.equal(s.data.modell, "small");
  assert.deepEqual(s.data.talepakke, { installert: false, modeller: { small: false, base: false } });
  assert.equal(s.data.openai, false);
  assert.equal(typeof s.data.whisperCpp, "boolean");
  // Uten nøkkelen til arbeidsflaten.
  const uten = await fetch(`${leiv.url}/api/tale/status`);
  assert.equal(uten.status, 401);
  const fremmed = await fetch(`${leiv.url}/api/tale`, { method: "POST", headers: { ...hoder(), origin: "http://localhost:3000" }, body: new Uint8Array(taleMedKode()) });
  assert.equal(fremmed.status, 403);
});

test("POST /api/tale: av, nettleser, ukjent motor, manglende talepakke og for store opptak", async () => {
  nullstillTalepakke();
  oppdaterKonfig((k) => (k.tale = { motor: "av", modell: "small" }));
  let r = await send(taleMedKode());
  assert.equal(r.status, 400);
  assert.equal(r.data.feil, "Tale er slått av.");
  r = await send(taleMedKode(), "av");
  assert.equal(r.status, 400);
  assert.equal(r.data.feil, "Tale er slått av.");
  r = await send(taleMedKode(), "tull");
  assert.equal(r.status, 400);
  assert.equal(r.data.feil, "Ukjent talemotor.");
  oppdaterKonfig((k) => (k.tale = { motor: "nettleser", modell: "small" }));
  r = await send(taleMedKode(), "nettleser");
  assert.equal(r.status, 400);
  assert.match(r.data.feil, /nettleseren/);
  oppdaterKonfig((k) => (k.tale = { motor: "lokal", modell: "small" }));
  r = await send(taleMedKode(), "lokal");
  assert.equal(r.status, 503);
  assert.equal(r.data.feil, "Talepakken er ikke installert.");
  // Selv stillhet gir 503 når motoren ikke er klar, så brukeren ikke tror alt er i orden.
  r = await send(lagWav(stillhet(2)), "lokal");
  assert.equal(r.status, 503);
  r = await send(lagWav(stillhet(2)));
  assert.equal(r.status, 503);

  // For stort: oppgitt lengde avvises med en gang, og en strømmet kropp stoppes når den passerer 25 MB.
  for (const valg of [{ lengde: tale.MAKS_TALE_BYTES + 1 }, { strommet: tale.MAKS_TALE_BYTES + 2 ** 20 }]) {
    const stor = await sendRaa(valg);
    assert.equal(stor.status, 413);
    assert.equal(stor.data.feil, "Opptaket er for stort (maks 25 MB).");
  }
});

/** Sender en kropp uten fetch, slik at serveren kan svare før hele kroppen er sendt uten at klienten kaster feil etterpå. */
function sendRaa(valg: { lengde?: number; strommet?: number }): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(`${leiv.url}/api/tale?motor=lokal`);
    const req = http.request(
      { host: u.hostname, port: u.port, path: u.pathname + u.search, method: "POST", headers: { ...hoder(), ...(valg.lengde ? { "content-length": String(valg.lengde) } : {}) } },
      (res) => {
        let t = "";
        res.on("data", (d) => (t += d));
        res.on("end", () => {
          req.destroy();
          try {
            resolve({ status: res.statusCode!, data: JSON.parse(t) });
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    // Serveren kan lukke før hele kroppen er sendt.
    req.on("error", () => {});
    if (valg.lengde) return void req.write(Buffer.alloc(1024));
    const bit = Buffer.alloc(2 ** 20);
    let igjen = Math.ceil((valg.strommet ?? 0) / bit.length);
    const skriv = () => {
      while (igjen > 0 && !req.destroyed) {
        igjen--;
        if (!req.write(bit)) return void req.once("drain", skriv);
      }
      if (!req.destroyed) req.end();
    };
    skriv();
  });
}

test("POST /api/konfig { tale } lagrer gyldige verdier og ignorerer ugyldige", async () => {
  oppdaterKonfig((k) => (k.tale = { motor: "av", modell: "small" }));
  let r = await api("POST", "/konfig", { tale: { motor: "openai", modell: "base" } });
  assert.deepEqual(r.data.tale, { motor: "openai", modell: "base" });
  r = await api("POST", "/konfig", { tale: { motor: "sky" } });
  assert.deepEqual(r.data.tale, { motor: "openai", modell: "base" });
  r = await api("POST", "/konfig", { tale: { motor: "nettleser" } });
  assert.deepEqual(r.data.tale, { motor: "nettleser", modell: "base" });
  assert.deepEqual(lesKonfig().tale, { motor: "nettleser", modell: "base" });
  const s = await api("GET", "/tale/status");
  assert.equal(s.data.motor, "nettleser");
  assert.equal(s.data.modell, "base");
});

/* ================= OpenAI ================= */

test("OpenAI: uten nøkkel gir 503, og opptaket sendes ikke noe sted", async () => {
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "lokal", navn: "Lokal", type: "openai-kompatibel", baseUrl: "http://127.0.0.1:9/v1" }];
    k.tale = { motor: "openai", modell: "small" };
  });
  let kall = 0;
  tale.settTaleavhengigheter({ hent: (async () => (kall++, new Response("{}"))) as typeof fetch });
  const r = await send(taleMedKode());
  assert.equal(r.status, 503);
  assert.match(r.data.feil, /Fant ingen OpenAI-nøkkel/);
  assert.equal(kall, 0);
  assert.equal((await api("GET", "/tale/status")).data.openai, false);
  tale.settTaleavhengigheter();
});

test("OpenAI: sender WAV som multipart til /v1/audio/transcriptions med gpt-transcribe og norsk", async () => {
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "oa", navn: "OpenAI", type: "openai", modell: "gpt-5", baseUrl: "https://api.openai.com/v1", harLagretNokkel: true }];
    k.tale = { motor: "openai", modell: "small" };
  });
  lagreNokkel("oa", LAGRET_NOKKEL);
  const kall: { url: string; init: RequestInit }[] = [];
  tale.settTaleavhengigheter({
    hent: (async (url: string | URL | Request, init?: RequestInit) => {
      kall.push({ url: String(url), init: init! });
      return Response.json({ text: "  Hei, jeg vil ha hjelp med   et brev. ", usage: { seconds: 2 } });
    }) as typeof fetch,
  });
  const wav = taleMedKode();
  const { verdi: r, logg } = await medLogg(() => send(wav, "openai"));
  assert.equal(r.status, 200, r.tekst);
  assert.equal(r.data.tekst, "Hei, jeg vil ha hjelp med et brev.");
  assert.equal(r.data.motor, "openai");
  assert.equal(typeof r.data.ms, "number");
  assert.equal(r.data.melding, undefined);

  assert.equal(kall.length, 1);
  assert.equal(kall[0].url, "https://api.openai.com/v1/audio/transcriptions");
  assert.equal(kall[0].init.method, "POST");
  assert.equal((kall[0].init.headers as Record<string, string>).authorization, `Bearer ${LAGRET_NOKKEL}`);
  const form = kall[0].init.body as FormData;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("model"), "gpt-transcribe");
  assert.deepEqual(form.getAll("languages[]"), ["no"]);
  assert.equal(form.get("language"), null, "gpt-transcribe bruker languages, ikke language");
  assert.equal(form.get("response_format"), "json");
  const fil = form.get("file") as File;
  assert.equal(fil.name, "opptak.wav");
  assert.equal(fil.type, "audio/wav");
  assert.ok(Buffer.from(await fil.arrayBuffer()).equals(wav), "opptaket sendes uendret");

  // Nøkkelen er aldri i svaret, statusen, oppsettet eller loggen.
  assert.ok(!lekker(r.tekst));
  assert.ok(!lekker(logg));
  const s = await api("GET", "/tale/status");
  assert.equal(s.data.openai, true);
  assert.ok(!lekker(s.tekst));
  assert.ok(!lekker((await api("GET", "/status")).tekst));
  assert.ok(!fs.readFileSync(path.join(hjem, "konfig.json"), "utf8").includes(LAGRET_NOKKEL));
  tale.settTaleavhengigheter();
});

test("OpenAI: stillhet sendes ikke, og tegnsetting alene gir «Hørte ingen tale»", async () => {
  oppdaterKonfig((k) => (k.tale = { motor: "openai", modell: "small" }));
  let kall = 0;
  tale.settTaleavhengigheter({ hent: (async () => (kall++, Response.json({ text: " . " }))) as typeof fetch });
  let r = await send(lagWav(slaSammen(stillhet(2), stoy(1, 0.001))), "openai");
  assert.equal(r.status, 200);
  assert.deepEqual({ tekst: r.data.tekst, motor: r.data.motor, melding: r.data.melding }, { tekst: "", motor: "openai", melding: "Hørte ingen tale" });
  assert.equal(kall, 0, "stillhet koster ingenting");
  r = await send(taleMedKode(), "openai");
  assert.equal(r.data.tekst, "");
  assert.equal(r.data.melding, "Hørte ingen tale");
  assert.equal(kall, 1);
  tale.settTaleavhengigheter();
});

test("serveren bruker det lagrede valget: en gammel fane med «openai» får 409, og lyden sendes ikke", async () => {
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "oa", navn: "OpenAI", type: "openai", apiNokkelEnv: "TALE_TEST_VERDI" }];
    k.tale = { motor: "openai", modell: "small" };
  });
  let kall = 0;
  tale.settTaleavhengigheter({ hent: (async () => (kall++, Response.json({ text: "Tekst fra skyen." }))) as typeof fetch });
  let r = await send(taleMedKode(), "openai");
  assert.equal(r.status, 200, r.tekst);
  assert.equal(r.data.tekst, "Tekst fra skyen.");
  assert.equal(kall, 1);
  // Brukeren velger bort skyen i en annen fane. Fanen som var åpen, sender fortsatt «openai».
  for (const motor of ["lokal", "av", "nettleser"] as const) {
    await api("POST", "/konfig", { tale: { motor } });
    r = await send(taleMedKode(), "openai");
    assert.equal(r.status, 409, `${motor}: ${r.tekst}`);
    assert.equal(r.data.feil, "Talevalget er endret. Prøv igjen.");
  }
  assert.equal(kall, 1, "lyden ble ikke sendt til OpenAI etter at valget ble endret");
  // Det samme andre veien: valgt «openai», men fanen tror «lokal».
  await api("POST", "/konfig", { tale: { motor: "openai" } });
  r = await send(taleMedKode(), "lokal");
  assert.equal(r.status, 409);
  assert.equal(kall, 1);
  // Uten ?motor= brukes det lagrede valget.
  r = await send(taleMedKode());
  assert.equal(r.status, 200);
  assert.equal(r.data.motor, "openai");
  assert.equal(kall, 2);
  oppdaterKonfig((k) => (k.modeller = []));
  tale.settTaleavhengigheter();
});

test("OpenAI: feil fra OpenAI og nettverket gir 503 uten nøkkelen i meldingen eller loggen", async () => {
  oppdaterKonfig((k) => {
    // Nøkkel fra miljøvariabel denne gangen.
    k.modeller = [{ id: "oa2", navn: "OpenAI", type: "openai", apiNokkelEnv: "TALE_TEST_VERDI" }];
    k.tale = { motor: "openai", modell: "small" };
  });
  let svar: () => Response | Promise<Response> = () => Response.json({ error: { message: `Incorrect API key provided: ${MILJO_NOKKEL}. Also sk-proj-****4321.` } }, { status: 401 });
  const sett: string[] = [];
  tale.settTaleavhengigheter({
    hent: (async (_u: string | URL | Request, init?: RequestInit) => {
      sett.push((init?.headers as Record<string, string>).authorization);
      return svar();
    }) as typeof fetch,
  });
  const { verdi: r, logg } = await medLogg(async () => {
    const a = await send(taleMedKode(), "openai");
    svar = () => {
      throw new TypeError(`fetch failed: connect ECONNREFUSED (Bearer ${MILJO_NOKKEL})`);
    };
    const b = await send(taleMedKode(), "openai");
    svar = () => Response.json({ error: { message: "Rate limit" } }, { status: 429 });
    const c = await send(taleMedKode(), "openai");
    svar = () => new Response("<html>feil</html>", { status: 502 });
    const d = await send(taleMedKode(), "openai");
    svar = () => Response.json({ ingen: "tekst" });
    const e = await send(taleMedKode(), "openai");
    return [a, b, c, d, e];
  });
  assert.equal(sett[0], `Bearer ${MILJO_NOKKEL}`, "nøkkelen fra miljøvariabelen brukes");
  for (const x of r) {
    assert.equal(x.status, 503, x.tekst);
    assert.ok(!lekker(x.tekst), x.tekst);
    assert.ok(!x.tekst.includes("sk-proj-"), x.tekst);
  }
  assert.match(r[0].data.feil, /^OpenAI: Nøkkelen ble avvist\./);
  assert.match(r[1].data.feil, /Fikk ikke kontakt med OpenAI/);
  assert.match(r[2].data.feil, /For mange forespørsler/);
  assert.equal(r[3].data.feil, "OpenAI: Feil 502.");
  assert.match(r[4].data.feil, /uten tekst/);
  assert.ok(!lekker(logg));
  oppdaterKonfig((k) => (k.modeller = []));
  tale.settTaleavhengigheter();
});

/* ================= Installasjon av talepakken ================= */

test("installasjon: npm uten nøkler i miljøet, nedlasting med fremdrift og sha256, og motoren blir «lokal»", async () => {
  nullstillTalepakke();
  talepakke.settModelldefinisjoner(FALSKE_DEFS);
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "oa", navn: "OpenAI", type: "openai", apiNokkelEnv: "TALE_TEST_VERDI" }];
    k.tale = { motor: "av", modell: "small" };
  });
  const f = falskeVerktoy();
  tale.settTaleavhengigheter({ installasjon: f.verktoy });
  const { verdi: r, logg } = await medLogg(() => installer("small"));
  assert.equal(r.status, 200);
  const h = r.hendelser;
  assert.equal(h.at(-1).type, "ferdig", r.tekst);
  assert.deepEqual(h.at(-1).talepakke.modeller, { small: true, base: false });
  assert.equal(h.at(-1).talepakke.installert, true);

  // npm ci ble kjørt én gang fra låsefilen, uten nett og uten installasjonsskript, i talemappen, uten nøkler.
  assert.equal(f.npm.length, 1);
  assert.deepEqual(f.npm[0].args, ["ci", "--prefix", taleMappe(), "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier"]);
  assert.equal(f.npm[0].cwd, taleMappe());
  assert.deepEqual(f.npm[0].pakkefil, TALEPAKKE_PAKKEFIL);
  // Låsefilen npm fikk, peker til de kontrollerte pakkene i tarballmappen, med samme sha512. Pakken for en annen
  // plattform ble verken lastet ned eller endret.
  const lokal = f.npm[0].lasefil as typeof FALSK_LAS;
  const forventet = talepakke.tarballerFor(FALSK_LAS);
  assert.equal(forventet.length, 2);
  assert.deepEqual(lokal, talepakke.lokalLasefil(FALSK_LAS, forventet));
  for (const t of forventet) {
    assert.equal(lokal.packages[t.nokkel as keyof typeof lokal.packages].resolved, `file:tarballer/${t.fil}`);
    assert.ok(f.npm[0].tarballer.get(t.fil)?.equals(FALSKE_PAKKER.get(t.nokkel)!), t.nokkel);
  }
  assert.equal(f.npm[0].tarballer.size, 2);
  assert.equal(lokal.packages["node_modules/@img/sharp-plan9-x64"].resolved, pakkeUrl("node_modules/@img/sharp-plan9-x64"));
  // Pakkene slettes når installasjonen er ferdig.
  assert.equal(fs.existsSync(path.join(taleMappe(), "tarballer")), false);
  const env = f.npm[0].env;
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.TALE_TEST_VERDI, undefined);
  assert.equal(env.ONNXRUNTIME_NODE_INSTALL, "skip");
  assert.equal(env.npm_config_registry, "https://registry.npmjs.org/");
  // «Path» på Windows (miljøet er en vanlig kopi der, uten Windows' likhet mellom store og små bokstaver).
  assert.ok(Object.keys(env).some((k) => k.toUpperCase() === "PATH" && env[k]));
  assert.ok(h.some((x) => x.type === "logg" && x.tekst.startsWith("$ npm ci --prefix ")));
  assert.ok(h.some((x) => x.type === "logg" && x.tekst.includes("added 42 packages")));

  // Pakkene ble hentet fra adressene i låsefilen, og modellfilene fra den festede revisjonen.
  assert.deepEqual(f.hentet.slice(0, 2), forventet.map((t) => t.url));
  assert.deepEqual(
    f.hentet.slice(2),
    FALSKE_DEFS.small.filer.map((x) => `https://huggingface.co/onnx-community/nb-whisper-small-ONNX/resolve/307f92865a516f11c7801c9dfe39ac7591fa5d34/${x.sti}`),
  );
  for (const [sti, innhold] of FALSKE_FILER.small) assert.ok(fs.readFileSync(path.join(modellMappe("small"), sti)).equals(innhold));
  assert.deepEqual(fs.readdirSync(path.join(modellMappe("small"), "onnx")).filter((x) => x.endsWith(".del")), []);

  // Fremdriften går fra 0 til 1 uten å gå baklengs.
  const andeler = h.filter((x) => x.type === "fremdrift").map((x) => x.andel);
  assert.ok(andeler.length >= 5, `fremdrift: ${andeler.join(", ")}`);
  for (let i = 1; i < andeler.length; i++) assert.ok(andeler[i] >= andeler[i - 1], `fremdrift går baklengs: ${andeler.join(", ")}`);
  assert.equal(andeler.at(-1), 1);
  assert.ok(andeler.every((a) => a >= 0 && a <= 1));
  assert.ok(h.some((x) => x.type === "fremdrift" && /^Laster ned modell: \d+ av \d+ MB$/.test(x.tekst)));
  assert.ok(h.every((x) => ["logg", "fremdrift", "ferdig", "feil"].includes(x.type)));

  assert.deepEqual(lesKonfig().tale, { motor: "lokal", modell: "small" });
  const s = await api("GET", "/tale/status");
  assert.equal(s.data.motor, "lokal");
  assert.equal(s.data.talepakke.installert, true);
  assert.equal(typeof s.data.talepakke.storrelseMB, "number");
  assert.ok(!lekker(r.tekst));
  assert.ok(!lekker(logg));

  // En gang til: alt er på plass, så verken npm eller nedlasting kjøres.
  const igjen = await installer("small");
  assert.equal(igjen.hendelser.at(-1).type, "ferdig");
  assert.equal(f.npm.length, 1);
  assert.equal(f.hentet.length, forventet.length + FALSKE_DEFS.small.filer.length);

  // «Lett» etterpå: bare modellen lastes ned, og den blir valgt.
  const lett = await installer("base");
  assert.equal(lett.hendelser.at(-1).type, "ferdig");
  assert.equal(f.npm.length, 1);
  assert.ok(f.hentet.slice(-FALSKE_DEFS.base.filer.length).every((u) => u.includes("nb-whisper-base-ONNX/resolve/9bdce3acaeb772f968d0271cab8c72d883123cc9/")));
  assert.deepEqual(lesKonfig().tale, { motor: "lokal", modell: "base" });

  // Har brukeren valgt OpenAI eller nettleseren, beholdes valget; bare modellen oppdateres.
  for (const motor of ["openai", "nettleser"] as const) {
    oppdaterKonfig((k) => (k.tale = { motor, modell: "base" }));
    const behold = await installer("small");
    assert.equal(behold.hendelser.at(-1).type, "ferdig");
    assert.deepEqual(lesKonfig().tale, { motor, modell: "small" });
  }
  tale.settTaleavhengigheter();
});

test("installasjon: ødelagt fil forkastes, ferdige filer hentes ikke på nytt, og npm-feil meldes", async () => {
  nullstillTalepakke();
  talepakke.settModelldefinisjoner(FALSKE_DEFS);
  oppdaterKonfig((k) => (k.tale = { motor: "av", modell: "small" }));

  const odelagt = falskeVerktoy({ odelegg: "onnx/decoder_model_merged_q4.onnx" });
  tale.settTaleavhengigheter({ installasjon: odelagt.verktoy });
  let r = await installer("small");
  assert.equal(r.hendelser.at(-1).type, "feil");
  assert.match(r.hendelser.at(-1).melding, /onnx\/decoder_model_merged_q4\.onnx ble ikke lastet ned riktig/);
  assert.equal(talepakke.modellInstallert("small"), false);
  assert.equal(fs.existsSync(path.join(modellMappe("small"), "onnx", "decoder_model_merged_q4.onnx.del")), false);
  assert.equal(fs.existsSync(path.join(modellMappe("small"), "onnx", "decoder_model_merged_q4.onnx")), false);
  assert.deepEqual(lesKonfig().tale, { motor: "av", modell: "small" }, "motoren endres ikke når installasjonen feiler");

  // Neste forsøk henter bare filen som mangler.
  const hel = falskeVerktoy();
  tale.settTaleavhengigheter({ installasjon: hel.verktoy });
  r = await installer("small");
  assert.equal(r.hendelser.at(-1).type, "ferdig", r.tekst);
  assert.equal(hel.npm.length, 0, "programvaren var allerede installert");
  assert.deepEqual(hel.hentet.map((u) => u.split("/").slice(-2).join("/")), ["onnx/decoder_model_merged_q4.onnx"]);
  assert.equal(talepakke.modellInstallert("small"), true);

  // HTTP-feil fra Hugging Face.
  const nekt = falskeVerktoy({ status: 404 });
  tale.settTaleavhengigheter({ installasjon: nekt.verktoy });
  r = await installer("base");
  assert.equal(r.hendelser.at(-1).type, "feil");
  assert.match(r.hendelser.at(-1).melding, /Kunne ikke laste ned config\.json \(HTTP 404\)/);

  // Nettet står stille midt i en fil: nedlastingen avbrytes, og ingen halv fil blir liggende.
  const heng = falskeVerktoy({ heng: true });
  tale.settTaleavhengigheter({ installasjon: { ...heng.verktoy, stillstandMs: 150 } });
  r = await installer("base");
  assert.equal(r.hendelser.at(-1).type, "feil");
  assert.equal(r.hendelser.at(-1).melding, "Nedlastingen stoppet opp. Sjekk nettet og prøv igjen.");
  assert.deepEqual(fs.readdirSync(modellMappe("base"), { recursive: true }).filter((x) => String(x).endsWith(".del")), []);

  // npm feiler.
  nullstillTalepakke();
  const npmFeil = falskeVerktoy({ npmKode: 1 });
  tale.settTaleavhengigheter({ installasjon: npmFeil.verktoy });
  r = await installer();
  assert.equal(r.hendelser.at(-1).type, "feil");
  assert.match(r.hendelser.at(-1).melding, /npm avsluttet med kode 1/);
  assert.deepEqual(npmFeil.hentet, talepakke.tarballerFor(FALSK_LAS).map((t) => t.url), "bare pakkene, ingen modellfiler");

  // Ukjent modell.
  const ukjent = await installer("large");
  assert.equal(ukjent.status, 400);
  assert.equal(ukjent.data.feil, "Ukjent talemodell.");
  tale.settTaleavhengigheter();
});

test("installasjon: npm startes ikke når en pakke ikke stemmer med sha512 i låsefilen, og ingenting fra den blir liggende", async () => {
  nullstillTalepakke();
  talepakke.settModelldefinisjoner(FALSKE_DEFS);
  const odelagt = falskeVerktoy({ odelegg: "node_modules/onnxruntime-web" });
  await assert.rejects(talepakke.installerTalepakke("small", () => {}, odelagt.verktoy), /onnxruntime-web ble ikke lastet ned riktig/);
  assert.equal(odelagt.npm.length, 0, "npm fikk aldri pakken");
  assert.equal(fs.existsSync(path.join(taleMappe(), "node_modules")), false);
  const tmappe = path.join(taleMappe(), "tarballer");
  const igjen = fs.readdirSync(tmappe);
  assert.ok(igjen.every((f) => !f.includes("onnxruntime-web")), igjen.join(", "));

  // Neste forsøk bruker pakken som allerede er kontrollert, og henter bare den som manglet.
  const hel = falskeVerktoy();
  await talepakke.installerTalepakke("small", () => {}, hel.verktoy);
  assert.deepEqual(
    hel.hentet.filter((u) => u.startsWith("https://registry.example/")),
    [pakkeUrl("node_modules/onnxruntime-web")],
  );
  assert.equal(hel.npm.length, 1);
});

test("talepakken: bare pakker for plattformen lastes ned, og hver må ha en https-adresse og sha512", () => {
  const { tarballerFor, TALEPAKKE_LAS: las } = talepakke;
  const navn = (p: string, a: string) => tarballerFor(las, p, a).map((t) => t.nokkel);
  for (const [p, a, sharp] of [
    ["darwin", "arm64", "@img/sharp-darwin-arm64"],
    ["darwin", "x64", "@img/sharp-darwin-x64"],
    ["win32", "x64", "@img/sharp-win32-x64"],
    ["linux", "x64", "@img/sharp-linux-x64"],
  ] as const) {
    const n = navn(p, a);
    assert.ok(n.includes("node_modules/@huggingface/transformers"), p);
    assert.ok(n.includes("node_modules/onnxruntime-node"), p);
    assert.ok(n.includes(`node_modules/${sharp}`), `${p}-${a}`);
    assert.ok(!n.some((x) => /sharp-(win32|darwin|linux)-/.test(x) && !x.endsWith(sharp)), `${p}-${a}: ${n.join(", ")}`);
  }
  // Filnavnene er unike og inneholder ingen mappeskilletegn.
  const alle = tarballerFor(las, "linux", "x64");
  assert.equal(new Set(alle.map((t) => t.fil)).size, alle.length);
  assert.ok(alle.every((t) => /^[A-Za-z0-9._-]+\.tgz$/.test(t.fil)), alle.map((t) => t.fil).join(", "));

  const med = (p: Record<string, unknown>) => ({ lockfileVersion: 3, packages: { "": {}, "node_modules/a": { version: "1.0.0", ...p } } });
  const gyldig = { resolved: "https://registry.example/a/-/a-1.0.0.tgz", integrity: sha512(Buffer.from("a")) };
  assert.equal(tarballerFor(med(gyldig)).length, 1);
  assert.throws(() => tarballerFor(med({ ...gyldig, resolved: "http://registry.example/a/-/a-1.0.0.tgz" })), /mangler adresse eller sha512 for node_modules\/a/);
  assert.throws(() => tarballerFor(med({ ...gyldig, integrity: "sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=" })), /mangler adresse eller sha512/);
  assert.throws(() => tarballerFor(med({ resolved: gyldig.resolved })), /mangler adresse eller sha512/);
  assert.deepEqual(tarballerFor(med({ ...gyldig, os: ["!linux"] }), "linux", "x64"), []);
});

test("installasjon: én om gangen; samme modell følger med, en annen modell får 409", async () => {
  nullstillTalepakke();
  talepakke.settModelldefinisjoner(FALSKE_DEFS);
  let slipp!: () => void;
  const vent = new Promise<void>((r) => (slipp = r));
  const f = falskeVerktoy({ vent });
  tale.settTaleavhengigheter({ installasjon: f.verktoy });
  const forste = installer("small");
  while (!f.hentet.length) await new Promise((r) => setTimeout(r, 10));
  assert.equal(tale.pagaendeTaleinstallasjon(), "small");
  const s = await api("GET", "/tale/status");
  assert.equal(s.data.talepakke.installerer.modell, "small");
  const annen = await installer("base");
  assert.equal(annen.status, 409);
  assert.match(annen.data.feil, /pågår/);
  const andre = installer("small");
  await new Promise((r) => setTimeout(r, 50));
  slipp();
  const [a, b] = await Promise.all([forste, andre]);
  assert.equal(a.hendelser.at(-1).type, "ferdig");
  assert.equal(b.hendelser.at(-1).type, "ferdig");
  assert.equal(b.hendelser[0].type, "fremdrift", "den som kobler til, får siste fremdrift først");
  assert.equal(f.npm.length, 1);
  assert.equal(tale.pagaendeTaleinstallasjon(), null);
  tale.settTaleavhengigheter();
});

/* ================= Lokal motor med falsk transformers.js ================= */

/** Venter til `f` blir sann (maks 5 s), slik at testene tåler en travel maskin. */
async function ventPa(f: () => boolean, maks = 5000) {
  const slutt = Date.now() + maks;
  while (!f()) {
    if (Date.now() > slutt) assert.fail("ventet for lenge");
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function klargjorLokal(modell: Talemodell = "small") {
  nullstillTalepakke();
  talepakke.settModelldefinisjoner(FALSKE_DEFS);
  const f = falskeVerktoy();
  await talepakke.installerTalepakke("small", () => {}, f.verktoy);
  await talepakke.installerTalepakke("base", () => {}, f.verktoy);
  oppdaterKonfig((k) => {
    k.modeller = [{ id: "oa", navn: "OpenAI", type: "openai", apiNokkelEnv: "TALE_TEST_VERDI" }];
    k.tale = { motor: "lokal", modell };
  });
}

test("lokal: standard blir «lokal» når talepakken er installert og ingenting er valgt", async () => {
  await klargjorLokal();
  const lagret = JSON.parse(fs.readFileSync(path.join(hjem, "konfig.json"), "utf8"));
  delete lagret.tale;
  fs.writeFileSync(path.join(hjem, "konfig.json"), JSON.stringify(lagret));
  assert.deepEqual(lesKonfig().tale, { motor: "lokal", modell: "small" });
  // Bare «Lett» lastet ned: den velges.
  fs.rmSync(modellMappe("small"), { recursive: true });
  assert.deepEqual(lesKonfig().tale, { motor: "lokal", modell: "base" });
});

test("lokal tale kontrollerer programvaren og modellfilene på nytt når modellen lastes", async () => {
  await klargjorLokal();
  for (const fil of [path.join(taleMappe(), "node_modules/@huggingface/transformers/dist/transformers.node.mjs"),
                     path.join(modellMappe("small"), "config.json")]) {
    const original = fs.readFileSync(fil);
    const annen = Buffer.from(original);
    annen[0] ^= 1;
    fs.writeFileSync(fil, annen);
    try {
      const svar = await send(taleMedKode());
      assert.equal(svar.status, 503);
      assert.match(svar.tekst, /bekrefte innholdet/);
      assert.equal(tale.lokalModellVarm(), false);
    } finally { fs.writeFileSync(fil, original); }
    const status = talepakke.talepakkeStatus();
    assert.ok(!status.installert || !status.modeller.small);
    await talepakke.installerTalepakke("small", () => {}, falskeVerktoy().verktoy);
    assert.equal((await send(taleMedKode())).status, 200);
    await tale.stoppTale();
  }
});

test("lokal: transkriberer i en egen prosess, lokalt og uten nett, og holder modellen varm", async () => {
  await klargjorLokal();
  tale.settTaleavhengigheter({ tomgangMs: 60_000 });
  const { verdi: r, logg } = await medLogg(() => send(taleMedKode(0)));
  assert.equal(r.status, 200, r.tekst);
  assert.equal(r.data.tekst, "Hei, dette er en test.");
  assert.equal(r.data.motor, "lokal");
  assert.equal(typeof r.data.ms, "number");
  assert.equal(tale.lokalModellVarm(), true);

  const r2 = await send(taleMedKode(0, 2));
  assert.equal(r2.data.tekst, "Hei, dette er en test.");
  const lang = await send(lagWav(slaSammen(tale_(20), stillhet(5), tale_(20))));
  assert.equal(lang.status, 200);

  const loggen = lesMocklogg();
  const lastinger = loggen.filter((x) => x.hva === "last");
  assert.equal(lastinger.length, 1, "modellen lastes én gang og holdes varm");
  const l = lastinger[0];
  assert.equal(l.oppgave, "automatic-speech-recognition");
  assert.equal(l.repo, "onnx-community/nb-whisper-small-ONNX");
  assert.deepEqual(l.valg, { device: "cpu", dtype: { encoder_model: "q4", decoder_model_merged: "q4" } });
  assert.equal(l.env.allowRemoteModels, false, "ingen nettverkskall etter nedlastingen");
  assert.equal(l.env.allowLocalModels, true);
  assert.equal(l.env.useFSCache, false);
  assert.equal(l.env.localModelPath, `${path.join(hjem, "tale", "modeller").split(path.sep).join("/")}/`);
  assert.ok(fs.existsSync(path.join(l.env.localModelPath, l.repo, "config.json")), "modellen ligger i <localModelPath>/<repo>/");
  assert.notEqual(l.pid, process.pid);
  assert.deepEqual(l.miljo, { openai: false, egen: false, npm: false, path: true }, "talearbeideren ser ikke nøkler eller npm-innstillinger i miljøet");

  const kjoringer = loggen.filter((x) => x.hva === "kjor");
  assert.equal(kjoringer.length, 4);
  assert.deepEqual(kjoringer[0].v, { language: "no", task: "transcribe" });
  assert.ok(Math.abs(kjoringer[0].sekunder - 1.9) < 0.01);
  // 45 s deles i pausen: to stykker, hvert under 30 s, uten transformers.js sin overlappende oppdeling.
  assert.deepEqual(kjoringer.slice(2).map((k) => k.v), [{ language: "no", task: "transcribe" }, { language: "no", task: "transcribe" }], "lange opptak deles opp");
  assert.ok(kjoringer.slice(2).every((k) => k.sekunder <= 28), "hvert stykke er under 30 s");
  assert.ok(Math.abs(kjoringer[2].sekunder + kjoringer[3].sekunder - 45) < 0.01, "ingen lyd går tapt");
  assert.equal(lang.data.tekst, "Hei, dette er en test. Hei, dette er en test.");
  assert.ok(!lekker(logg));
  await tale.stoppTale();
  assert.equal(tale.lokalModellVarm(), false);
  await ventPa(() => lesMocklogg().some((x) => x.hva === "frigjort"));
});

test("lokal: stillhet og tegnsetting gir «Hørte ingen tale», og stillhet når aldri modellen", async () => {
  await klargjorLokal();
  let r = await send(lagWav(stillhet(3)));
  assert.equal(r.status, 200);
  assert.deepEqual({ tekst: r.data.tekst, motor: r.data.motor, melding: r.data.melding }, { tekst: "", motor: "lokal", melding: "Hørte ingen tale" });
  assert.equal(lesMocklogg().length, 0, "talearbeideren startes ikke for stillhet");
  r = await send(taleMedKode(1111));
  assert.equal(r.status, 200);
  assert.equal(r.data.tekst, "");
  assert.equal(r.data.melding, "Hørte ingen tale");
  r = await send(lagWav(Float32Array.from([0.1, 0.2])));
  assert.equal(r.data.melding, "Hørte ingen tale");
  // Feil format avvises før motoren brukes.
  r = await send(wavMed({ rate: 48000 }));
  assert.equal(r.status, 400);
  await tale.stoppTale();
});

test("lange opptak deles i pauser, i stykker under 30 s, og stykker uten tale hoppes over", () => {
  const sek = (d: Array<[number, number]>) => d.map(([a, b]) => +((b - a) / RATE).toFixed(2));
  assert.deepEqual(delOpp(tale_(20)), [[0, 20 * RATE]], "kort opptak: ett stykke");
  assert.deepEqual(delOpp(tale_(28)), [[0, 28 * RATE]]);
  // Pausen på 1 s etter 20 s er det beste stedet å dele, selv om det finnes korte pauser senere.
  const d = delOpp(slaSammen(tale_(20), stillhet(1), tale_(4), stillhet(0.2), tale_(20)));
  assert.equal(d.length, 2);
  assert.ok(Math.abs(d[0][1] / RATE - 20.5) < 0.05, `delt ved ${d[0][1] / RATE} s`);
  assert.equal(d[1][0], d[0][1], "stykkene henger sammen");
  assert.equal(d[1][1], (20 + 1 + 4 + 0.2 + 20) * RATE);
  // Tale uten pauser i 3 minutter: stykker på høyst 28 s som dekker alt.
  const lang = delOpp(tale_(180));
  assert.ok(lang.every(([a, b]) => b - a <= 28 * RATE && b - a >= 10 * RATE), `stykker: ${sek(lang)}`);
  assert.equal(lang[0][0], 0);
  assert.equal(lang.at(-1)![1], 180 * RATE);
  for (let i = 1; i < lang.length; i++) assert.equal(lang[i][0], lang[i - 1][1]);
  // En lang pause midt i (brukeren tenker) blir ikke sendt til modellen.
  const pause = delOpp(slaSammen(tale_(15), stillhet(60), tale_(15)));
  assert.ok(pause.length >= 2);
  assert.ok(pause.every(([a, b]) => vurderTale(slaSammen(tale_(15), stillhet(60), tale_(15)).subarray(a, b)).harTale));
  const totalt = pause.reduce((s2, [a, b]) => s2 + (b - a), 0) / RATE;
  assert.ok(totalt < 60, `bare stykkene med tale: ${totalt} s`);
});

test("lokal: lang stillhet før og etter talen når ikke modellen", async () => {
  await klargjorLokal();
  // Brukeren venter 25 s før hen snakker og lar opptaket gå 40 s etterpå: modellen får bare talen med margin.
  const r = await send(lagWav(slaSammen(stillhet(25), tale_(1.5), stillhet(40))));
  assert.equal(r.status, 200, r.tekst);
  assert.equal(r.data.tekst, "Hei, dette er en test.");
  const kjor = lesMocklogg().filter((x) => x.hva === "kjor");
  assert.equal(kjor.length, 1);
  assert.ok(Math.abs(kjor[0].sekunder - (0.8 + 1.5 + 1.5)) < 0.05, `modellen fikk ${kjor[0].sekunder} s`);
  assert.deepEqual(kjor[0].v, { language: "no", task: "transcribe" }, "kort nok til å slippe oppdeling");
  await tale.stoppTale();
});

test("lokal: bytter modell, frigjøres etter tomgang, og melder feil fra modellen og tidsavbrudd", async () => {
  await klargjorLokal("base");
  tale.settTaleavhengigheter({ tomgangMs: 150 });
  let r = await send(taleMedKode());
  assert.equal(r.status, 200, r.tekst);
  assert.equal(lesMocklogg().filter((x) => x.hva === "last").at(-1).repo, "onnx-community/nb-whisper-base-ONNX");
  assert.deepEqual(lesMocklogg().filter((x) => x.hva === "last").at(-1).valg.dtype, { encoder_model: "fp32", decoder_model_merged: "q8" });

  // Tomgang: modellen frigjøres, og lastes på nytt ved neste opptak.
  await ventPa(() => !tale.lokalModellVarm());
  await ventPa(() => lesMocklogg().some((x) => x.hva === "frigjort"));
  tale.settTaleavhengigheter({ tomgangMs: 60_000 });

  // Bytte til «Standard» gir ny tråd med den andre modellen.
  await api("POST", "/konfig", { tale: { modell: "small" } });
  r = await send(taleMedKode());
  assert.equal(r.status, 200);
  const lastinger = lesMocklogg().filter((x) => x.hva === "last");
  assert.equal(lastinger.length, 2);
  assert.equal(lastinger.at(-1).repo, "onnx-community/nb-whisper-small-ONNX");

  // Feil under gjenkjenningen.
  r = await send(taleMedKode(2222));
  assert.equal(r.status, 503);
  assert.match(r.data.feil, /^Talegjenkjenningen feilet: ONNX-feil i testen/);
  assert.equal(tale.lokalModellVarm(), true, "tråden lever videre etter en feil i ett opptak");

  // For lang tid: tråden stoppes, og neste opptak får en ny.
  tale.settTaleavhengigheter({ tidsavbruddMs: 300 });
  r = await send(taleMedKode(3333));
  assert.equal(r.status, 503);
  assert.equal(r.data.feil, "Talegjenkjenningen tok for lang tid.");
  assert.equal(tale.lokalModellVarm(), false);
  tale.settTaleavhengigheter({ tidsavbruddMs: 60_000 });
  r = await send(taleMedKode());
  assert.equal(r.status, 200);

  // Modellen kan ikke lastes.
  await tale.stoppTale();
  fs.writeFileSync(LASTEFEIL, "x");
  r = await send(taleMedKode());
  assert.equal(r.status, 503);
  assert.match(r.data.feil, /^Kunne ikke laste talemodellen: Fant ikke onnx\/encoder_model_q4\.onnx/);
  await new Promise((res) => setTimeout(res, 100));
  assert.equal(tale.lokalModellVarm(), false, "tråden stoppes når modellen ikke kan lastes");
  fs.rmSync(LASTEFEIL);
  r = await send(taleMedKode());
  assert.equal(r.status, 200, "neste forsøk laster på nytt");

  // Modellen mangler på disken.
  await tale.stoppTale();
  fs.rmSync(path.join(modellMappe("small"), "config.json"));
  r = await send(taleMedKode());
  assert.equal(r.status, 503);
  assert.equal(r.data.feil, "Talemodellen «Standard» er ikke lastet ned.");
  tale.settTaleavhengigheter();
});
