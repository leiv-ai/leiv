/**
 * Jobbene i figurbarnet: starter barn.ts i en egen prosess per jobb, med
 * tidsgrense, minnegrense, uten `eval` og med Nodes tillatelsesmodell, og holder køen.
 *
 * - `process.execPath`, `--disallow-code-generation-from-strings`,
 *   `--max-old-space-size=512`, og `--permission --allow-addons --allow-fs-read=<barnets mappe>,<@napi-rs>,<skriften>`.
 *   Ingen `--allow-fs-write`, `--allow-child-process` eller `--allow-worker`. Barnet laster lerretet først og låser så
 *   lasteren for native moduler (barn.ts), og får ELECTRON_NO_ASAR=1 (`barnemiljo`).
 * - Stiene gis som ekte stier (realpath), fordi Node sjekker tillatelsene mot den ekte stien (på macOS er /var og /tmp
 *   lenker til /private). Lerretet gis også slik barnet finner det i node_modules, før lenkene er løst opp. I den
 *   pakkede appen kjøres barnet og skriften fra app.asar.unpacked (asarUnpack i electron-builder.yml), fordi
 *   tillatelsesmodellen ikke kan lese inni app.asar.
 * - Ved første jobb kjøres `--sjekk` med de samme flaggene. Feiler den, tegnes ingen figurer: barnet kjøres aldri uten
 *   tillatelsesmodellen. Serveren skriver én linje i loggen, og `lag_figur` sier fra med en tydelig feil.
 * - 20 s per jobb (SIGKILL). Høyst én jobb per økt og to samtidig i hele Leiv, høyst 10 i kø.
 *
 * Under tsx (tester og `npm run utvikling`) buntes barn.ts med esbuild til node_modules/.cache/leiv-figur/, så barnet
 * kjører med de samme flaggene som i en bygget Leiv.
 *
 * Denne modulen importerer aldri Vega, papaparse eller SheetJS (test/figur-lisenser.test.ts).
 */
import { nodeArgumenter } from "../../kjoretid/node.mjs";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { FIGURTEKST, Figurfeil } from "./spes.js";

export const JOBBGRENSER = { tidMs: 20_000, samtidig: 2, ko: 10, utdata: 96 * 1024 * 1024 } as const;
export const JOBBTEKST = {
  opptatt: "Leiv er opptatt med andre figurer. Prøv igjen om litt.",
  utenTillatelsesmodell: "Tillatelsesmodellen i Node virket ikke for figurbarnet. Figurer er slått av, fordi Leiv ikke tegner figurer uten den.",
  avslag: "Leiv tegner ikke figurer på denne maskinen, fordi tegneren ikke kunne startes med tillatelsesmodellen i Node.",
  avslagTabell: "Leiv kan ikke lese tabeller trygt på denne maskinen nå, fordi tabelleseren ikke kunne startes med tillatelsesmodellen i Node. En CSV-fil kan du lese som vanlig tekst i stedet.",
} as const;

const her = fileURLToPath(import.meta.url);
const UTVIKLING = her.endsWith(".ts");
const krev = createRequire(import.meta.url);

/** Rotmappen til Leiv (der package.json og node_modules ligger). */
function repo(): string {
  return path.resolve(path.dirname(her), "..", "..");
}

/**
 * En sti i app.asar som stien i app.asar.unpacked, når den finnes der (den pakkede appen). Nodes tillatelsesmodell kan
 * ikke lese inni app.asar, så barnet, skriften og lerretet må være vanlige filer.
 */
export function utpakket(sti: string, sep: string = path.sep, finnes: (s: string) => boolean = fs.existsSync): string {
  const deler = sti.split(sep);
  const i = deler.findIndex((d) => /\.asar$/i.test(d));
  if (i < 0) return sti;
  const ut = deler.map((d, j) => (j === i ? `${d}.unpacked` : d)).join(sep);
  return finnes(ut) ? ut : sti;
}

/** Den ekte stien (lenker løst opp, som /var til /private/var på macOS), eller stien selv når den ikke finnes. */
function ekte(sti: string): string {
  try {
    return fs.realpathSync.native(sti);
  } catch {
    return sti;
  }
}

/** Flagget for tillatelsesmodellen: `--permission` fra Node 22.13 og 23.5, `--experimental-permission` før det. */
export function tillatelsesflagg(versjon: string = process.versions.node): string {
  const [hoved = 0, minor = 0] = versjon.split(".").map(Number);
  const ny = hoved > 23 || (hoved === 23 && minor >= 5) || (hoved === 22 && minor >= 13);
  return ny ? "--permission" : "--experimental-permission";
}

/** Skriftfilen (Inter) barnet registrerer: dist/figur/inter.woff2, eller fra @fontsource-variable/inter under tsx. */
export function skriftfil(): string | undefined {
  const bygget = utpakket(path.join(path.dirname(her), "inter.woff2"));
  if (!UTVIKLING && fs.existsSync(bygget)) return bygget;
  try {
    const pakke = path.dirname(krev.resolve("@fontsource-variable/inter/package.json"));
    const fil = path.join(pakke, "files", "inter-latin-wght-normal.woff2");
    return fs.existsSync(fil) ? fil : undefined;
  } catch {
    return undefined;
  }
}

/** Mappen med @napi-rs/canvas og pakken med den ferdigbygde modulen for plattformen. */
function lerretmappe(): string | undefined {
  try {
    return fs.realpathSync(path.join(repo(), "node_modules", "@napi-rs"));
  } catch {
    return undefined;
  }
}

let utviklingsbunt: string | null = null;

/** Programfilen til barnet: dist/figur/figur-barn.js, eller en esbuild-bunt av barn.ts under tsx. */
export function barnefil(): string {
  if (!UTVIKLING) return path.join(path.dirname(her), "figur-barn.js");
  if (utviklingsbunt && fs.existsSync(utviklingsbunt)) return utviklingsbunt;
  const kilder = ["barn.ts", "spes.ts", "tabell.ts", "tegn.ts", "lerret.ts", "tema.ts", "svg.ts"].map((f) => path.join(path.dirname(her), f));
  const hash = crypto.createHash("sha256");
  for (const f of kilder) hash.update(fs.readFileSync(f));
  const mappe = path.join(repo(), "node_modules", ".cache", "leiv-figur");
  const fil = path.join(mappe, `figur-barn-${hash.digest("hex").slice(0, 16)}.mjs`);
  if (!fs.existsSync(fil)) {
    fs.mkdirSync(mappe, { recursive: true });
    const esbuild = krev("esbuild") as typeof import("esbuild");
    const tmp = `${fil}.${process.pid}.tmp`;
    esbuild.buildSync({ ...BARNEBUNT, entryPoints: [path.join(path.dirname(her), "barn.ts")], outfile: tmp, logLevel: "error" });
    fs.renameSync(tmp, fil);
  }
  utviklingsbunt = fil;
  return fil;
}

/** Oppsettet for esbuild-bunten av barnet (samme i scripts/bygg-visning.mjs). */
export const BARNEBUNT = {
  bundle: true,
  platform: "node" as const,
  format: "esm" as const,
  target: "node22",
  external: ["@napi-rs/canvas"],
  banner: { js: 'import { createRequire as __leivKrev } from "node:module"; const require = __leivKrev(import.meta.url);' },
  legalComments: "none" as const,
};

/**
 * Argumentene til barnet, med eller uten tillatelsesmodellen (uten brukes bare i selvtesten, til loggen). Stier i app.asar
 * byttes med app.asar.unpacked, barnet startes fra den ekte stien, og hver mappe barnet kan lese, gis slik den er og som
 * ekte sti. Lerretet lastes fra Leivs egen pakke.
 */
export function barneargumenter(
  medTillatelser: boolean,
  barn: string = barnefil(),
  lesbare: (string | undefined)[] = [path.dirname(barn), lerretmappe(), skriftfil()],
): string[] {
  const fil = ekte(utpakket(barn));
  const finnes = (m: string | undefined): m is string => Boolean(m);
  const les = [
    ...new Set(
      lesbare
        .filter(finnes)
        .map((m) => utpakket(m))
        .flatMap((m) => [m, ekte(m)])
        .concat(path.dirname(fil), ekte(path.join(repo(), "kjoretid"))),
    ),
  ];
  return [
    "--disallow-code-generation-from-strings",
    "--max-old-space-size=512",
    ...(medTillatelser ? [tillatelsesflagg(), "--allow-addons", ...les.map((m) => `--allow-fs-read=${m}`)] : []),
    "--no-warnings",
    "--require", ekte(path.join(repo(), "kjoretid", "figur.cjs")),
    fil,
  ];
}

/** Variablene barnet får fra serverens miljø. Ingen nøkler, NODE_OPTIONS eller LEIV_*. */
const BARNEVARIABLER = new Set(["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ"]);

/**
 * Miljøet til figurbarnet: bare det Node trenger for å starte (PATH, språk, midlertidig mappe og Windows-mappene).
 * Barnet tegner figurer fra andre, så en feil i Vega skal ikke
 * kunne lese nøklene serveren har (for eksempel *_API_KEY). ELECTRON_NO_ASAR slår av Electrons egen lesing av
 * asar-arkiver, som ellers går utenom tillatelsesmodellen. Barnet trenger den ikke, for det kjører fra app.asar.unpacked.
 */
export function barnemiljo(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ut: NodeJS.ProcessEnv = {};
  for (const [n, v] of Object.entries(env)) if (v !== undefined && BARNEVARIABLER.has(n.toUpperCase())) ut[n] = v;
  return { ...ut, ELECTRON_NO_ASAR: "1" };
}

const miljo = () => barnemiljo();

export interface Barnesvar {
  ok: boolean;
  feil?: string;
  [k: string]: unknown;
}

/** Kjører barnet én gang med `inn` på stdin. Gir svaret, eller kaster ved tidsavbrudd og krasj. */
export function kjorBarn(args: string[], inn: string | null, tidMs: number = JOBBGRENSER.tidMs): Promise<Barnesvar> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, nodeArgumenter(args), { env: miljo(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const ut: Buffer[] = [];
    let lengde = 0;
    let feiltekst = "";
    let ferdig = false;
    const slutt = (f: () => void) => {
      if (ferdig) return;
      ferdig = true;
      clearTimeout(tidsgrense);
      f();
    };
    const tidsgrense = setTimeout(() => {
      p.kill("SIGKILL");
      slutt(() => reject(new Figurfeil(FIGURTEKST.f15Tid)));
    }, tidMs);
    p.stdout.on("data", (d: Buffer) => {
      lengde += d.length;
      if (lengde > JOBBGRENSER.utdata) {
        p.kill("SIGKILL");
        slutt(() => reject(new Figurfeil(FIGURTEKST.f15("Svaret var for stort."))));
        return;
      }
      ut.push(d);
    });
    p.stderr.on("data", (d: Buffer) => {
      if (feiltekst.length < 4000) feiltekst += d.toString("utf8");
    });
    p.on("error", (e) => slutt(() => reject(e)));
    p.on("close", (kode, signal) => {
      slutt(() => {
        const tekst = Buffer.concat(ut).toString("utf8").trim();
        const linje = tekst.split("\n").pop() ?? "";
        try {
          const svar = JSON.parse(linje) as Barnesvar;
          if (svar && typeof svar === "object" && typeof svar.ok === "boolean") return resolve(svar);
        } catch {}
        const minne = /heap out of memory|Allocation failed/i.test(feiltekst);
        reject(new Figurfeil(FIGURTEKST.f15(minne ? "Figuren brukte for mye minne." : `Barneprosessen stoppet (${signal ?? kode}).`)));
      });
    });
    p.stdin.on("error", () => {});
    if (inn !== null) p.stdin.end(inn);
    else p.stdin.end();
  });
}

/* ---------- Tillatelsesmodellen ---------- */

/** `bareUten`: barnet virker, men bare uten tillatelsesmodellen (da tegnes ingen figurer). */
type Barnemodus = { virker: boolean; tillatelser: boolean; bareUten?: true };
let modus: Promise<Barnemodus> | null = null;

/**
 * Om barnet virker med tillatelsesmodellen. Sjekkes én gang. Virker barnet bare uten den, er `virker` false og
 * `tillatelser` false: da tegnes ingen figurer, og loggen sier hvorfor. `LEIV_FIGURER=av` slår figurene av (tester).
 * `argumenter` kan byttes ut i tester.
 */
export function figurbarnet(argumenter: (med: boolean) => string[] = barneargumenter): Promise<Barnemodus> {
  if (process.env.LEIV_FIGURER === "av") return Promise.resolve({ virker: false, tillatelser: false });
  modus ??= (async () => {
    const skrift = skriftfil();
    const sjekk = async (med: boolean) => {
      try {
        const svar = await kjorBarn([...argumenter(med), "--sjekk", ...(skrift ? [`--skrift=${skrift}`] : [])], null, 30_000);
        return svar.ok === true;
      } catch {
        return false;
      }
    };
    if (await sjekk(true)) return { virker: true, tillatelser: true };
    // Selvtesten uten sperren tegner bare Leivs egen prøvefigur, og avgjør bare hva loggen sier. Jobber kjøres aldri uten.
    if (await sjekk(false)) {
      console.warn(JOBBTEKST.utenTillatelsesmodell);
      return { virker: false, tillatelser: false, bareUten: true };
    }
    return { virker: false, tillatelser: false };
  })();
  return modus;
}

/** Om figurene virker (Filvisningsstatus.figurer). */
export async function figurerVirker(): Promise<boolean> {
  return (await figurbarnet()).virker;
}

/** Glemmer sjekken (tester). */
export function glemFigurbarnet(): void {
  modus = null;
}

/* ---------- Køen ---------- */

interface Ventende {
  okt: string;
  start: () => void;
}
let kjorer = 0;
const aktiveOkter = new Map<string, number>();
const ko: Ventende[] = [];

function nesteFraKo(): void {
  while (kjorer < JOBBGRENSER.samtidig) {
    const i = ko.findIndex((v) => !aktiveOkter.get(v.okt));
    if (i < 0) return;
    const [v] = ko.splice(i, 1);
    v!.start();
  }
}

/**
 * Kjører en jobb i barnet for økten `okt`: høyst én per økt og to samtidig, høyst 10 i kø (ellers F22). Kaster
 * `Figurfeil` med meldingen fra barnet.
 */
export async function figurjobb(okt: string, jobb: Record<string, unknown>): Promise<Barnesvar> {
  const { virker, tillatelser, bareUten } = await figurbarnet();
  if ((bareUten || !virker || !tillatelser) && jobb.jobb === "tabell") throw new Figurfeil(JOBBTEKST.avslagTabell);
  if (bareUten) throw new Figurfeil(JOBBTEKST.avslag);
  if (!virker || !tillatelser) throw new Figurfeil(FIGURTEKST.f15("Figurbarnet kan ikke startes på denne maskinen."));
  const skrift = skriftfil();
  const inn = JSON.stringify({ ...jobb, ...(skrift ? { skrift } : {}) });
  await new Promise<void>((resolve, reject) => {
    const start = () => {
      kjorer++;
      aktiveOkter.set(okt, (aktiveOkter.get(okt) ?? 0) + 1);
      resolve();
    };
    if (kjorer < JOBBGRENSER.samtidig && !aktiveOkter.get(okt)) return start();
    if (ko.length >= JOBBGRENSER.ko) return reject(new Figurfeil(JOBBTEKST.opptatt));
    ko.push({ okt, start });
  });
  try {
    const svar = await kjorBarn(barneargumenter(true), inn);
    if (!svar.ok) throw new Figurfeil(typeof svar.feil === "string" ? svar.feil : FIGURTEKST.f15("ukjent feil."));
    return svar;
  } finally {
    kjorer--;
    const n = (aktiveOkter.get(okt) ?? 1) - 1;
    if (n > 0) aktiveOkter.set(okt, n);
    else aktiveOkter.delete(okt);
    nesteFraKo();
  }
}

/** Antall jobber som kjører og venter (tester). */
export function jobbstatus(): { kjorer: number; ko: number } {
  return { kjorer, ko: ko.length };
}
