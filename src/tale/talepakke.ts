/**
 * Talepakken: programvaren (@huggingface/transformers) og NB-Whisper-modellene for lokal tale til tekst.
 * Den installeres ved behov i <datamappe>/tale, aldri i Leivs egen node_modules, fordi den er stor (omtrent 480 MB
 * programvare og 245–300 MB modell). Etter nedlastingen kjører alt uten nett.
 *
 * Alt er festet: programvaren med låsefilen i src/tale/talepakke (hver pakke med versjon og sha512), og modellfilene med
 * revisjon og sha256. Leiv laster selv ned hver pakke og kontrollerer sha512 før npm får den. npm pakker bare ut filer som
 * allerede er kontrollert (`npm ci --offline --ignore-scripts`).
 *
 * Denne filen importerer ikke konfig.ts (konfig.ts bruker den til standardverdiene).
 */
import { nodeArgumenter, nodeMiljo } from "../../kjoretid/node.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { pathToFileURL } from "node:url";
import { lesBeskyttet, skrivBeskyttet } from "../nokkelhvelv.js";
import { filsum, pakkesum } from "./kontrollsum.js";
import { DATAMAPPE } from "../stier.js";
import type { Talemodell } from "../konfig.js";
import pakkefil from "./talepakke/package.json" with { type: "json" };
import las from "./talepakke/package-lock.json" with { type: "json" };

export const TRANSFORMERS_PAKKE = "@huggingface/transformers";
export const TRANSFORMERS_VERSJON = "4.3.2";

/**
 * package.json i talepakken (src/tale/talepakke/package.json). Avhengigheten må stå likt i roten av låsefilen, ellers
 * stopper npm ci, og versjonen må være TRANSFORMERS_VERSJON (testene sjekker begge deler).
 */
export const TALEPAKKE_PAKKEFIL = pakkefil;

/**
 * Låsefilen (src/tale/talepakke/package-lock.json) for talepakken: hver pakke under transformers.js med fast versjon,
 * adresse og sha512. npm ci installerer nøyaktig dette og stopper hvis noe ikke stemmer. Uten låsefil ville npm hentet
 * nyeste versjon innenfor ^-intervallene i transformers.js ved hver installasjon.
 * Mappen har en vanlig package.json og package-lock.json, så Dependabot og `npm audit` i CI følger med på pakkene.
 * Ny versjon: endre versjonen i package.json og TRANSFORMERS_VERSJON, og kjør
 * `npm install --package-lock-only --ignore-scripts` i src/tale/talepakke.
 */
export const TALEPAKKE_LAS: Lasefil = las;

export interface Lasefil {
  lockfileVersion: number;
  packages: Record<
    string,
    { version?: string; resolved?: string; integrity?: string; dependencies?: Record<string, string>; os?: string[]; cpu?: string[]; optional?: boolean }
  >;
}

let lasefil: Lasefil = TALEPAKKE_LAS;
/** Bare for tester: bytt ut låsefilen (små falske pakker med kjent sha512). null gir den ekte tilbake. */
export function settLasefil(l: Lasefil | null): void {
  lasefil = l ?? TALEPAKKE_LAS;
}

export interface Modellfil {
  /** Sti i modellrepoet, f.eks. «onnx/encoder_model_q4.onnx». */
  sti: string;
  bytes: number;
  sha256: string;
}

export interface Modelldefinisjon {
  id: Talemodell;
  /** Kort navn til grensesnittet. */
  navn: string;
  repo: string;
  /** Festet revisjon (commit) på Hugging Face. */
  revisjon: string;
  dtype: { encoder_model: string; decoder_model_merged: string };
  filer: Modellfil[];
}

const FELLES_TOKENIZER: Modellfil[] = [
  { sti: "preprocessor_config.json", bytes: 339, sha256: "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d" },
  { sti: "tokenizer.json", bytes: 3_931_188, sha256: "1748d589785f2e50648a90dbf225bff0431f9e2556244d146909074fc38ed492" },
  { sti: "tokenizer_config.json", bytes: 282_729, sha256: "67e1076baeba59ca5631fc6889bae5616b71a650e61e5d5feabcc7a8e6b9b302" },
];

/**
 * Modellene, med størrelse og sha256 for hver fil ved den festede revisjonen (kontrollert mot Hugging Face 29.11.2026).
 * small q4 er standard (best målt kvalitet, 2–3 s per diktat). base er «Lett» for svake maskiner: encoder fp32 og
 * decoder q8, som er oppsettet som ble testet.
 */
export const MODELLER: Record<Talemodell, Modelldefinisjon> = {
  small: {
    id: "small",
    navn: "Standard",
    repo: "onnx-community/nb-whisper-small-ONNX",
    revisjon: "307f92865a516f11c7801c9dfe39ac7591fa5d34",
    dtype: { encoder_model: "q4", decoder_model_merged: "q4" },
    filer: [
      { sti: "config.json", bytes: 3_776, sha256: "d0c3fc2530205b3cca6b444352256d79c6c0baaa42ed1346b6efacc3eb4bb446" },
      { sti: "generation_config.json", bytes: 3_945, sha256: "6563a1f0ab64016162f3c20bc127b00106eeadfafceac7cd261a929ad36afe01" },
      ...FELLES_TOKENIZER,
      { sti: "onnx/encoder_model_q4.onnx", bytes: 66_115_340, sha256: "510fe56917be4e3f5044616109990c20264729465dc1737c49e44bf5601809f3" },
      { sti: "onnx/decoder_model_merged_q4.onnx", bytes: 232_996_524, sha256: "a6f3260709f827abaed4c6639d885be0d11609086042eb7005e71d6d97337703" },
    ],
  },
  base: {
    id: "base",
    navn: "Lett",
    repo: "onnx-community/nb-whisper-base-ONNX",
    revisjon: "9bdce3acaeb772f968d0271cab8c72d883123cc9",
    dtype: { encoder_model: "fp32", decoder_model_merged: "q8" },
    filer: [
      { sti: "config.json", bytes: 3_649, sha256: "3ddd12d3b38f755027775d20249bad6118595583c8ed86239c734e48411fdba4" },
      { sti: "generation_config.json", bytes: 3_884, sha256: "ed4ee46df1b3e4f9067f4f72aa7a159111c5b2ae2c9a401c9ea70d3ed5d4a26b" },
      ...FELLES_TOKENIZER,
      { sti: "onnx/encoder_model.onnx", bytes: 82_435_426, sha256: "0a5893f9ce0c530d356e17c6cd976d180e0e91b59aee57044aef12543688a950" },
      { sti: "onnx/decoder_model_merged_quantized.onnx", bytes: 158_950_587, sha256: "e00254d761747940c359c914954b4d8744b919fff2a8528dc06c269a03f0bb95" },
    ],
  },
};

export const TALEMODELLER = Object.keys(MODELLER) as Talemodell[];

let modeller: Record<Talemodell, Modelldefinisjon> = MODELLER;
/** Bare for tester: bytt ut modelldefinisjonene (små falske filer med kjent sha256). null gir de ekte tilbake. */
export function settModelldefinisjoner(defs: Record<Talemodell, Modelldefinisjon> | null): void {
  modeller = defs ?? MODELLER;
}
export const modelldefinisjon = (m: Talemodell): Modelldefinisjon => modeller[m];

/* ---------- Stier ---------- */

export const taleMappe = () => path.join(DATAMAPPE, "tale");
/** Roten transformers.js får som env.localModelPath. Modellene ligger under <rot>/<repo>/. */
export const modellRot = () => path.join(taleMappe(), "modeller");
export const modellMappe = (m: Talemodell) => path.join(modellRot(), ...modeller[m].repo.split("/"));
const pakkeMappe = () => path.join(taleMappe(), "node_modules", ...TRANSFORMERS_PAKKE.split("/"));
const MERKE = ".leiv-ferdig.json";
const INFOFIL = "leiv-talepakke.json";

/* ---------- Status ---------- */

/** Om transformers.js er installert i talepakken, i riktig versjon. */
function riktigProgramversjon(): boolean {
  try {
    const pk = JSON.parse(fs.readFileSync(path.join(pakkeMappe(), "package.json"), "utf8"));
    return pk?.version === TRANSFORMERS_VERSJON;
  } catch {
    return false;
  }
}

const kontrollfil = () => path.join(taleMappe(), "programvare.sha256");
let trengerProgramvare = false;
const trengerModell = new Set<Talemodell>();
export function transformersInstallert(): boolean {
  return !trengerProgramvare && riktigProgramversjon() && fs.existsSync(kontrollfil());
}

async function programvareBekreftet(): Promise<boolean> {
  if (!transformersInstallert()) return false;
  const mappe = taleMappe();
  if (await fs.promises.realpath(mappe) !== path.join(await fs.promises.realpath(DATAMAPPE), "tale")) return false;
  const forventet = lesBeskyttet(kontrollfil());
  return Boolean(forventet && forventet === await pakkesum(path.join(mappe, "node_modules")));
}

async function vanligeModellfiler(m: Talemodell): Promise<boolean> {
  const mappe = modellMappe(m), def = modeller[m];
  const tillatt = new Set([MERKE, ...def.filer.map(fil => fil.sti)]);
  for (const post of await fs.promises.readdir(mappe, { recursive: true, withFileTypes: true })) {

    const sti = path.relative(mappe, path.join(post.parentPath, post.name)).split(path.sep).join("/");
    if (post.isDirectory() && def.filer.some(fil => fil.sti.startsWith(sti + "/"))) continue;
    if (!post.isFile() || !tillatt.has(sti)) return false;
  }
  return true;
}

async function modellBekreftet(m: Talemodell): Promise<boolean> {
  if (!modellInstallert(m)) return false;
  const def = modeller[m];
  const mappe = modellMappe(m);
  const forventetRot = path.join(await fs.promises.realpath(DATAMAPPE), "tale", "modeller", ...def.repo.split("/"));
  if (await fs.promises.realpath(mappe) !== forventetRot) return false;
  if (!await vanligeModellfiler(m)) return false;
  for (const fil of def.filer) {
    if (await filsum(path.join(mappe, fil.sti)) !== fil.sha256) return false;
  }
  return true;
}

export async function kontrollerVedLasting(m: Talemodell): Promise<void> {
  trengerProgramvare = !await programvareBekreftet().catch(() => false);
  if (!await modellBekreftet(m).catch(() => false)) trengerModell.add(m);
  if (trengerProgramvare || trengerModell.has(m)) {
    throw new Error("Leiv kunne ikke bekrefte innholdet i talepakken. Installer talepakken på nytt i Innstillinger.");
  }
}

/** Om modellen er ferdig lastet ned: merket fra nedlastingen har riktig revisjon, og alle filene har riktig størrelse. */
export function modellInstallert(m: Talemodell): boolean {
  if (trengerModell.has(m)) return false;
  const def = modeller[m];
  const mappe = modellMappe(m);
  try {
    const merke = JSON.parse(fs.readFileSync(path.join(mappe, MERKE), "utf8"));
    if (merke?.revisjon !== def.revisjon) return false;
    return def.filer.every((f) => fs.statSync(path.join(mappe, ...f.sti.split("/"))).size === f.bytes);
  } catch {
    return false;
  }
}

export interface Talepakkestatus {
  installert: boolean;
  modeller: Record<Talemodell, boolean>;
  /** Plassen talepakken tar på disken (programvare og nedlastede modeller). */
  storrelseMB?: number;
}

export function talepakkeStatus(): Talepakkestatus {
  const installert = transformersInstallert();
  const lastet = Object.fromEntries(TALEMODELLER.map((m) => [m, modellInstallert(m)])) as Record<Talemodell, boolean>;
  let bytes = 0;
  if (installert) {
    try {
      bytes += Number(JSON.parse(fs.readFileSync(path.join(taleMappe(), INFOFIL), "utf8"))?.bytes) || 0;
    } catch {}
  }
  for (const m of TALEMODELLER) if (lastet[m]) bytes += modeller[m].filer.reduce((s, f) => s + f.bytes, 0);
  return { installert, modeller: lastet, ...(bytes ? { storrelseMB: Math.round(bytes / 1e6) } : {}) };
}

/**
 * Adressen dynamisk import skal bruke for transformers.js i talepakken. Leser «exports» i pakkens package.json med de
 * samme betingelsene som Node bruker for import (node, import, default), siden en mappe ikke kan importeres direkte.
 */
export function transformersModulUrl(): string {
  const mappe = pakkeMappe();
  let fil = "dist/transformers.node.mjs";
  try {
    const pk = JSON.parse(fs.readFileSync(path.join(mappe, "package.json"), "utf8"));
    const valgt = velgEksport(pk?.exports) ?? (typeof pk?.module === "string" ? pk.module : undefined);
    if (valgt) fil = valgt;
  } catch {}
  const full = path.resolve(mappe, fil);
  if (!full.startsWith(mappe + path.sep)) throw new Error("Talepakken peker utenfor sin egen mappe.");
  return pathToFileURL(full).href;
}

function velgEksport(e: unknown): string | undefined {
  if (typeof e === "string") return e;
  if (!e || typeof e !== "object" || Array.isArray(e)) return undefined;
  const o = e as Record<string, unknown>;
  if ("." in o) return velgEksport(o["."]);
  for (const [nokkel, verdi] of Object.entries(o)) {
    if (nokkel === "node" || nokkel === "import" || nokkel === "default") {
      const v = velgEksport(verdi);
      if (v) return v;
    }
  }
  return undefined;
}

/* ---------- Miljø uten hemmeligheter ---------- */

const HEMMELIG_NAVN = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSORD|NOKKEL|CREDENTIAL|AUTH|COOKIE|SESSION)/i;

/**
 * Miljøet til npm og talearbeideren: uten API-nøkler og andre hemmeligheter fra Leivs eget miljø.
 * `forNpm` beholder npm sine innstillinger (npm_config_*, NPM_*) og proxy, slik at en .npmrc som viser til
 * ${NPM_TOKEN} fortsatt virker. Talearbeideren trenger verken npm eller nett og får heller ikke dem.
 */
export function miljoUtenHemmeligheter(
  ekstraNavn: readonly string[] = [],
  valg: { forNpm?: boolean; kilde?: NodeJS.ProcessEnv } = {},
): NodeJS.ProcessEnv {
  // Windows skiller ikke på store og små bokstaver i miljøvariabler: «Min_Nokkel» og «MIN_NOKKEL» er samme variabel.
  const likt = (navn: string) => (process.platform === "win32" ? navn.toUpperCase() : navn);
  const fjern = new Set(ekstraNavn.filter(Boolean).map(likt));
  const ut: NodeJS.ProcessEnv = {};
  for (const [navn, verdi] of Object.entries(nodeMiljo(valg.kilde ?? process.env))) {
    if (verdi === undefined || fjern.has(likt(navn))) continue;
    const npm = /^npm_/i.test(navn);
    if (!valg.forNpm && (npm || /_proxy$/i.test(navn))) continue;
    if (!npm && (HEMMELIG_NAVN.test(navn) || navn.startsWith("LEIV_TOKEN"))) continue;
    ut[navn] = verdi;
  }
  return ut;
}

/* ---------- Installasjon ---------- */

export type Installasjonshendelse = { type: "logg"; tekst: string } | { type: "fremdrift"; andel: number; tekst: string };

export interface Installasjonsverktoy {
  /** Kjører npm med argumentene og gir avslutningskoden. Utdata sendes linje for linje til `logg`. */
  kjorNpm: (args: string[], valg: { cwd: string; env: NodeJS.ProcessEnv; logg: (tekst: string) => void; signal?: AbortSignal }) => Promise<number>;
  hent: typeof fetch;
  /** Navn på miljøvariabler som holder nøkler (fra modelloppsettet), og som ikke skal arves av npm. */
  hemmeligeMiljonavn: string[];
  /** Hvor lenge en nedlasting kan stå stille før den avbrytes. */
  stillstandMs: number;
}

/**
 * npm-argumentene som installerer talepakken fra låsefilen. Installasjonsskript kjøres ikke: transformers.js trenger
 * dem ikke (onnxruntime-node har CPU-delen med i pakken, og skriptet henter bare CUDA), og de ville kjørt kode fra
 * tredjepart med brukerens rettigheter. `--offline`: npm henter ingenting selv, men bruker pakkene Leiv har lastet ned og
 * kontrollert (se `lokalLasefil`).
 */
export const npmArgumenter = (mappe: string) => ["ci", "--prefix", mappe, "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier"];

/* ---------- Pakkene (tarballene) ---------- */

/** Mappen i talemappen der pakkene ligger mens npm installerer dem. Slettes når installasjonen er ferdig. */
export const TARBALLMAPPE = "tarballer";
/** Øvre grense for én pakke. Den største (onnxruntime-node) er godt under. */
const MAKS_TARBALL = 1024 * 1024 * 1024;

export interface Tarball {
  /** Stien i låsefilen, f.eks. «node_modules/@img/sharp-linux-x64». */
  nokkel: string;
  url: string;
  /** sha512 i base64, slik den står i låsefilen (uten «sha512-»). */
  sha512: string;
  /** Filnavnet i tarballmappen. */
  fil: string;
}

/** Om en os- eller cpu-liste fra låsefilen godtar `verdi` (som npm: «!x» utelukker x, tom liste godtar alt). */
function passer(liste: string[] | undefined, verdi: string): boolean {
  if (!liste?.length) return true;
  if (liste.includes(`!${verdi}`)) return false;
  const ja = liste.filter((x) => !x.startsWith("!"));
  return ja.length === 0 || ja.includes(verdi);
}

/**
 * Pakkene i låsefilen som npm installerer på denne maskinen: alle uten krav til os og cpu, og de som passer plattformen.
 * Hver pakke må ha en https-adresse og sha512, ellers kastes en feil (da kan ikke innholdet kontrolleres før npm får det).
 */
export function tarballerFor(las: Lasefil, plattform: string = process.platform, arkitektur: string = process.arch): Tarball[] {
  const ut: Tarball[] = [];
  for (const [nokkel, p] of Object.entries(las.packages)) {
    if (!nokkel) continue;
    if (!passer(p.os, plattform) || !passer(p.cpu, arkitektur)) continue;
    const sha512 = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(p.integrity ?? "")?.[1];
    let url: URL | undefined;
    try {
      url = new URL(p.resolved ?? "");
    } catch {}
    if (!sha512 || url?.protocol !== "https:") throw new Error(`Låsefilen for talepakken mangler adresse eller sha512 for ${nokkel}.`);
    const navn = nokkel.replace(/^.*node_modules\//, "").replace(/^@/, "").replace(/[^A-Za-z0-9._-]+/g, "-");
    const kort = Buffer.from(sha512, "base64").toString("hex").slice(0, 16);
    ut.push({ nokkel, url: url.href, sha512, fil: `${navn}-${String(p.version ?? "").replace(/[^A-Za-z0-9._-]+/g, "-")}-${kort}.tgz` });
  }
  return ut;
}

/**
 * Låsefilen npm får: lik Leivs egen, men pakkene som er lastet ned og kontrollert, peker til filene i tarballmappen
 * («file:tarballer/…»). sha512 står fortsatt, så npm kontrollerer dem i tillegg.
 */
export function lokalLasefil(las: Lasefil, tarballer: readonly Tarball[]): Lasefil {
  const kopi: Lasefil = JSON.parse(JSON.stringify(las));
  for (const t of tarballer) kopi.packages[t.nokkel]!.resolved = `file:${TARBALLMAPPE}/${t.fil}`;
  return kopi;
}

/** sha512 (base64) for en fil på disken, eller undefined hvis den ikke finnes. */
async function sha512Fil(fil: string): Promise<string | undefined> {
  try {
    const hash = crypto.createHash("sha512");
    await pipeline(fs.createReadStream(fil), hash);
    return hash.digest("base64");
  } catch {
    return undefined;
  }
}

/**
 * Laster ned pakkene til tarballmappen og kontrollerer sha512 for hver av dem. En pakke som allerede ligger der med riktig
 * sha512 (fra et forsøk som ble avbrutt), lastes ikke ned på nytt.
 */
async function lastNedTarballer(
  tarballer: readonly Tarball[],
  mappe: string,
  v: Installasjonsverktoy,
  fremdrift: (ferdige: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  let ferdige = 0;
  for (const t of tarballer) {
    const mal = path.join(mappe, t.fil);
    if ((await sha512Fil(mal)) !== t.sha512) {
      fs.rmSync(mal, { force: true });
      await lastNedFil(v, t.url, mal, { navn: t.nokkel.replace(/^.*node_modules\//, ""), algoritme: "sha512", sammendrag: t.sha512, koding: "base64", maksBytes: MAKS_TARBALL }, signal, () => {});
    }
    fremdrift(++ferdige);
  }
}

export const modellUrl = (def: Modelldefinisjon, fil: Modellfil) => `https://huggingface.co/${def.repo}/resolve/${def.revisjon}/${fil.sti}`;

/** Andelen av fremdriften som går til programvaren når den også må installeres. */
const NPM_ANDEL = 0.25;
/** Delen av den som går til å laste ned pakkene (resten er npm). */
const NPM_NEDLASTING = 0.17;

/**
 * Installerer det som mangler for `modell`: først transformers.js med npm (hvis det ikke er der), så modellfilene fra
 * Hugging Face ved den festede revisjonen. Hver fil kontrolleres med sha256 før den tas i bruk, og ferdige filer lastes
 * ikke ned på nytt. Kaster en feil med norsk melding hvis noe går galt.
 */
export async function installerTalepakke(
  modell: Talemodell,
  meld: (h: Installasjonshendelse) => void,
  verktoy: Partial<Installasjonsverktoy> = {},
  signal?: AbortSignal,
): Promise<void> {
  const v: Installasjonsverktoy = {
    kjorNpm: verktoy.kjorNpm ?? kjorNpm,
    hent: verktoy.hent ?? fetch,
    hemmeligeMiljonavn: verktoy.hemmeligeMiljonavn ?? [],
    stillstandMs: verktoy.stillstandMs ?? 60_000,
  };
  const mappe = taleMappe();
  fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  if (await fs.promises.realpath(mappe) !== path.join(await fs.promises.realpath(DATAMAPPE), "tale")) throw new Error("Talemappen må ligge i datamappen til Leiv.");
  const medNpm = !await programvareBekreftet().catch(() => false);
  const start = medNpm ? NPM_ANDEL : 0;

  if (medNpm) {
    meld({ type: "fremdrift", andel: 0.01, tekst: "Laster ned programvare" });
    // Hver pakke lastes ned og kontrolleres med sha512 før npm får den, så npm aldri pakker ut innhold som ikke stemmer
    // med låsefilen.
    const tarballer = tarballerFor(lasefil);
    const tarballmappe = path.join(mappe, TARBALLMAPPE);
    const verter = [...new Set(tarballer.map((t) => new URL(t.url).host))].join(", ");
    meld({ type: "logg", tekst: `Laster ned ${tarballer.length} pakker fra ${verter} og kontrollerer sha512\n` });
    await lastNedTarballer(
      tarballer,
      tarballmappe,
      v,
      (n) => meld({ type: "fremdrift", andel: round(0.01 + NPM_NEDLASTING * (n / Math.max(1, tarballer.length))), tekst: `Laster ned programvare: ${n} av ${tarballer.length} pakker` }),
      signal,
    );
    const npmStart = 0.01 + NPM_NEDLASTING;
    meld({ type: "fremdrift", andel: round(npmStart), tekst: "Installerer programvare" });
    // Skrives hver gang, så en gammel package.json eller låsefil ikke kan endre hva som installeres.
    fs.writeFileSync(path.join(mappe, "package.json"), JSON.stringify(TALEPAKKE_PAKKEFIL, null, 2) + "\n");
    fs.writeFileSync(path.join(mappe, "package-lock.json"), JSON.stringify(lokalLasefil(lasefil, tarballer), null, 2) + "\n");
    const args = npmArgumenter(mappe);
    meld({ type: "logg", tekst: `$ npm ${args.join(" ")}\n` });
    // npm sier lite underveis. Fremdriften kryper derfor mot 25 % mens den holder på.
    const t0 = Date.now();
    const tikk = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      meld({ type: "fremdrift", andel: round(npmStart + (NPM_ANDEL - npmStart - 0.01) * (1 - Math.exp(-s / 20))), tekst: "Installerer programvare" });
    }, 1000);
    let kode: number;
    try {
      kode = await v.kjorNpm(args, {
        cwd: mappe,
        // CUDA-tillegget til onnxruntime-node (272 MB) trengs ikke: Leiv kjører modellen på CPU. Skriptet som henter det,
        // kjøres ikke med --ignore-scripts. Variabelen er en ekstra sikring.
        env: { ...miljoUtenHemmeligheter(v.hemmeligeMiljonavn, { forNpm: true }), ONNXRUNTIME_NODE_INSTALL: "skip" },
        logg: (tekst) => meld({ type: "logg", tekst }),
        signal,
      });
    } catch (e) {
      throw new Error(npmStartfeil(e));
    } finally {
      clearInterval(tikk);
    }
    if (kode !== 0) throw new Error(`Installasjonen av talepakken stoppet (npm avsluttet med kode ${kode}).`);
    if (!riktigProgramversjon()) throw new Error("Fant ikke talepakken etter installasjonen.");
    skrivBeskyttet(kontrollfil(), await pakkesum(path.join(mappe, "node_modules")));
    trengerProgramvare = false;
    fs.rmSync(tarballmappe, { recursive: true, force: true });
    try {
      fs.writeFileSync(path.join(mappe, INFOFIL), JSON.stringify({ versjon: TRANSFORMERS_VERSJON, bytes: mappestorrelse(path.join(mappe, "node_modules")) }));
    } catch {}
    meld({ type: "fremdrift", andel: start, tekst: "Programvaren er installert" });
  }

  if (!await modellBekreftet(modell).catch(() => false)) await lastNedModell(modell, meld, v, start, signal);
  trengerModell.delete(modell);
  meld({ type: "fremdrift", andel: 1, tekst: "Ferdig" });
}

async function lastNedModell(
  modell: Talemodell,
  meld: (h: Installasjonshendelse) => void,
  v: Installasjonsverktoy,
  start: number,
  signal?: AbortSignal,
): Promise<void> {
  const def = modeller[modell];
  const mappe = modellMappe(modell);
  let over = taleMappe();
  for (const del of ["modeller", ...def.repo.split("/")]) {
    over = path.join(over, del);
    try { fs.mkdirSync(over, { mode: 0o700 }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
    if (!fs.lstatSync(over).isDirectory()) throw new Error("Modellen må ligge i en vanlig mappe i talepakken.");
  }
  if (!await vanligeModellfiler(modell)) {
    const kopi = fs.mkdtempSync(path.join(taleMappe(), "tidligere-modell-"));
    fs.renameSync(mappe, path.join(kopi, path.basename(mappe)));
    fs.mkdirSync(mappe, { mode: 0o700 });
    meld({ type: "logg", tekst: "Den tidligere modellmappen hadde uventede filer. Leiv har tatt vare på en kopi.\n" });
  }
  fs.rmSync(path.join(mappe, MERKE), { force: true });
  const totalt = def.filer.reduce((s, f) => s + f.bytes, 0);
  const mb = (b: number) => Math.round(b / 1e6);
  let ferdig = 0;
  let sist = { andel: -1, tid: 0 };
  const vis = (bytes: number, tving = false) => {
    const andel = round(start + (1 - start) * Math.min(1, bytes / totalt) * 0.999);
    const naa = Date.now();
    if (!tving && andel - sist.andel < 0.005 && naa - sist.tid < 500) return;
    sist = { andel, tid: naa };
    meld({ type: "fremdrift", andel, tekst: `Laster ned modell: ${mb(bytes)} av ${mb(totalt)} MB` });
  };
  meld({ type: "logg", tekst: `Laster ned ${def.repo} (${mb(totalt)} MB) fra huggingface.co\n` });
  vis(0, true);
  for (const fil of def.filer) {
    const mal = path.join(mappe, ...fil.sti.split("/"));
    try {
      if (fs.lstatSync(mal).size === fil.bytes && await filsum(mal) === fil.sha256) {
        ferdig += fil.bytes;
        continue;
      }
    } catch {}
    fs.mkdirSync(path.dirname(mal), { recursive: true });
    const kontroll: Kontroll = { navn: fil.sti, algoritme: "sha256", sammendrag: fil.sha256, koding: "hex", bytes: fil.bytes };
    await lastNedFil(v, modellUrl(def, fil), mal, kontroll, signal, (n) => vis(ferdig + n));
    ferdig += fil.bytes;
    meld({ type: "logg", tekst: `${fil.sti} (${fil.bytes < 1e6 ? `${Math.max(1, Math.round(fil.bytes / 1e3))} kB` : `${mb(fil.bytes)} MB`}) er lastet ned\n` });
    vis(ferdig, true);
  }
  fs.writeFileSync(path.join(mappe, MERKE), JSON.stringify({ repo: def.repo, revisjon: def.revisjon, dtype: def.dtype, tid: new Date().toISOString() }));
}

/** Det en nedlastet fil kontrolleres mot. */
interface Kontroll {
  /** Navnet i feilmeldinger. */
  navn: string;
  algoritme: "sha256" | "sha512";
  sammendrag: string;
  koding: "hex" | "base64";
  /** Nøyaktig størrelse, når den er kjent. */
  bytes?: number;
  /** Øvre grense for størrelsen, når den nøyaktige ikke er kjent. */
  maksBytes?: number;
}

/**
 * Laster ned én fil til <mål>.del, kontrollerer størrelse og sammendrag (sha256 eller sha512), og flytter den på plass.
 * Filen åpnes først når svaret er godkjent, og en mislykket nedlasting ryddes bort etter at filen er lukket.
 */
async function lastNedFil(
  v: Installasjonsverktoy,
  url: string,
  mal: string,
  fil: Kontroll,
  signal: AbortSignal | undefined,
  fremdrift: (bytes: number) => void,
): Promise<void> {
  const del = `${mal}.${crypto.randomUUID()}.del`;
  const stans = new AbortController();
  let stillstand: NodeJS.Timeout | undefined;
  const vakt = () => {
    clearTimeout(stillstand);
    stillstand = setTimeout(() => stans.abort(), v.stillstandMs);
  };
  const signaler = signal ? AbortSignal.any([signal, stans.signal]) : stans.signal;
  const stoppet = () => (stans.signal.aborted ? "Nedlastingen stoppet opp. Sjekk nettet og prøv igjen." : signal?.aborted ? "Installasjonen ble avbrutt." : undefined);
  let ut: fs.WriteStream | undefined;
  try {
    vakt();
    let svar: Response;
    try {
      svar = await v.hent(url, { signal: signaler, redirect: "follow" });
    } catch (e) {
      throw new Error(stoppet() ?? `Fikk ikke kontakt med ${new URL(url).host} (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (!svar.ok || !svar.body) {
      await svar.body?.cancel().catch(() => {});
      throw new Error(`Kunne ikke laste ned ${fil.navn} (HTTP ${svar.status}).`);
    }
    const hash = crypto.createHash(fil.algoritme);
    const grense = fil.bytes ?? fil.maksBytes ?? Infinity;
    let n = 0;
    const maler = new Transform({
      transform(bit: Buffer, _koding, ferdig) {
        vakt();
        n += bit.length;
        if (n > grense) return ferdig(new Error(`${fil.navn} er større enn forventet.`));
        hash.update(bit);
        fremdrift(n);
        ferdig(null, bit);
      },
    });
    ut = fs.createWriteStream(del, { flags: "wx", mode: 0o600 });
    // pipeline tar feilen. Denne lytteren hindrer bare at en sen feil (f.eks. mappen er borte) blir ufanget.
    ut.on("error", () => {});
    try {
      await pipeline(Readable.fromWeb(svar.body as unknown as WebReadableStream<Uint8Array>), maler, ut);
    } catch (e) {
      throw stoppet() ? new Error(stoppet()) : e;
    }
    if ((fil.bytes !== undefined && n !== fil.bytes) || hash.digest(fil.koding) !== fil.sammendrag) throw new Error(`${fil.navn} ble ikke lastet ned riktig. Prøv igjen.`);
    fs.renameSync(del, mal);
  } catch (e) {
    if (ut) {
      const strom = ut;
      if (!strom.closed) await new Promise<void>((r) => (strom.destroy(), strom.once("close", () => r())));
      fs.rmSync(del, { force: true });
    }
    throw e;
  } finally {
    clearTimeout(stillstand);
  }
}

/**
 * Feilmeldingen når npm ikke kan startes. I skrivebordsappen følger npm med (LEIV_NPM_CLI), så der skal brukeren ikke
 * bes om å installere Node.js.
 */
export function npmStartfeil(e: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const grunn = e instanceof Error ? e.message : String(e);
  return env.LEIV_SKRIVEBORD === "1"
    ? `Kunne ikke starte installasjonen av talepakken (${grunn}). Installer Leiv-appen på nytt hvis det skjer igjen.`
    : `Kunne ikke starte npm (${grunn}). Node.js og npm må være installert.`;
}

/** Det npmKommando trenger å vite om maskinen (kan byttes ut i tester). */
export interface Npmmiljo {
  plattform: NodeJS.Platform;
  execPath: string;
  env: NodeJS.ProcessEnv;
}

/**
 * Hvordan npm startes. Alltid uten skall, så ingen tegn i stien (mellomrom, &, %, ^, parenteser) kan tolkes som
 * kommandoer. Leiv starter npm-cli.js direkte med den samme Node-kjøretiden på alle plattformer.
 * I skrivebordsappen følger både Node og npm-cli.js med. Appen setter LEIV_NPM_CLI til den pakkede npm-filen.
 */
export function npmKommando(
  args: readonly string[],
  m: Npmmiljo = { plattform: process.platform, execPath: process.execPath, env: process.env },
): { kommando: string; argv: string[] } {
  return { kommando: m.execPath, argv: nodeArgumenter([npmStartfil(m), ...args]) };
}

/** npm som følger med skrivebordsappen eller Node-installasjonen. */
export function npmStartfil(
  m: Npmmiljo = { plattform: process.platform, execPath: process.execPath, env: process.env },
): string {
  if (m.env.LEIV_SKRIVEBORD === "1" && m.env.LEIV_PAKKEROT) {
    // Appen setter pakkeroten til app.asar.unpacked. Den tilhørende npm-kopien ligger ved siden av den.
    const npm = path.join(path.dirname(m.env.LEIV_PAKKEROT), "npm", "bin", "npm-cli.js");
    if (path.isAbsolute(npm) && erFil(npm)) return npm;
    throw new Error("fant ikke npm-cli.js i Leiv-appen");
  }
  const vindu = m.plattform === "win32";
  const nodeMappe = path.dirname(m.execPath);
  const iMappe = (mappe: string) => path.join(mappe, "node_modules", "npm", "bin", "npm-cli.js");
  const kandidater = [m.env.LEIV_NPM_CLI, m.env.npm_execpath, iMappe(nodeMappe), iMappe(path.join(nodeMappe, "..", "lib"))];
  for (const mappe of (m.env.PATH ?? m.env.Path ?? "").split(vindu ? ";" : ":").filter(Boolean)) {
    if (vindu) {
      // Windows: npm.cmd ligger i samme mappe som node_modules\npm.
      if (erFil(path.join(mappe, "npm.cmd"))) kandidater.push(iMappe(mappe));
    } else {
      // Ellers er «npm» i PATH en lenke til npm-cli.js.
      try {
        kandidater.push(fs.realpathSync(path.join(mappe, "npm")));
      } catch {}
    }
  }
  const cli = kandidater.find((k): k is string => Boolean(k && /npm-cli\.js$/.test(k) && path.isAbsolute(k) && erFil(k)));
  if (!cli) throw new Error("fant ikke npm-cli.js");
  return cli;
}

function erFil(sti: string): boolean {
  try {
    return fs.statSync(sti).isFile();
  } catch {
    return false;
  }
}

/** Node-valg fra oppstartsmiljøet skal ikke legge til kode når Leiv installerer talepakken. */
export function npmMiljo(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return nodeMiljo(env);
}

/** Kjører npm (se npmKommando) og sender utdata linje for linje til `logg`. */
async function kjorNpm(args: string[], valg: { cwd: string; env: NodeJS.ProcessEnv; logg: (tekst: string) => void; signal?: AbortSignal }): Promise<number> {
  const { kommando, argv } = npmKommando(args);
  return new Promise<number>((resolve, reject) => {
    const barn = spawn(kommando, argv, { cwd: valg.cwd, env: npmMiljo(valg.env), shell: false, windowsHide: true, signal: valg.signal });
    barn.stdout?.on("data", (d: Buffer) => valg.logg(d.toString("utf8")));
    barn.stderr?.on("data", (d: Buffer) => valg.logg(d.toString("utf8")));
    barn.on("error", reject);
    barn.on("close", (kode) => resolve(kode ?? 1));
  });
}

function mappestorrelse(mappe: string): number {
  let sum = 0;
  const ko = [mappe];
  while (ko.length) {
    const m = ko.pop()!;
    let innhold: fs.Dirent[];
    try {
      innhold = fs.readdirSync(m, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of innhold) {
      const p = path.join(m, d.name);
      if (d.isDirectory()) ko.push(p);
      else if (d.isFile()) {
        try {
          sum += fs.statSync(p).size;
        } catch {}
      }
    }
  }
  return sum;
}

const round = (x: number) => Math.round(x * 1000) / 1000;
