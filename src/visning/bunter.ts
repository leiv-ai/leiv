/**
 * Buntene visningstjeneren leverer: Leivs tegner (leiv-figur.<hash>.js), kjøretiden
 * for HTML (kjoretid.js), Chart.js og D3 for agentens HTML, og Inter.
 *
 * - Bygget Leiv: filene i dist/visning/, laget av scripts/bygg-visning.mjs (som kaller `byggVisning` her).
 * - Under tsx (tester og `npm run utvikling`): tegneren og kjøretiden buntes med esbuild ved første forespørsel og holdes i
 *   minnet. Chart.js, D3 og Inter leses fra node_modules.
 *
 * esbuild lastes bare under bygging og tsx, aldri i en bygget Leiv.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { BARNEBUNT } from "../figur/jobb.js";

const her = fileURLToPath(import.meta.url);
const UTVIKLING = her.endsWith(".ts");
const krev = createRequire(import.meta.url);
const kildemappe = path.dirname(her);

export interface Bibliotekfil {
  data: Buffer;
  type: string;
  /** Navnet har hash, så filen kan bufres for alltid. */
  fast: boolean;
}

export interface Bibliotek {
  /** /vis/bib/<navn> → filen. Har også «chart.js» og «d3.js» (uten hash). */
  filer: Map<string, Bibliotekfil>;
  /** Navnet på tegneren med hash («leiv-figur.3f2a….js»). */
  tegner: string;
  /** Kjøretiden for HTML, som tekst. */
  kjoretid: string;
}

const kortHash = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex").slice(0, 12);

/** En fil i en pakke (Chart.js og D3), lest fra pakkemappen (ikke gjennom «exports»). */
function pakkefil(pakke: string, fil: string): Buffer {
  return fs.readFileSync(path.join(pakkemappe(pakke), fil));
}

/** Mappen til en pakke i node_modules (uten «exports», som ikke alltid har package.json med). */
function pakkemappe(pakke: string): string {
  for (const m of krev.resolve.paths(pakke) ?? []) {
    if (fs.existsSync(path.join(m, pakke, "package.json"))) return path.join(m, pakke);
  }
  throw new Error(`Fant ikke pakken ${pakke}.`);
}
function interfil(): Buffer {
  return fs.readFileSync(path.join(pakkemappe("@fontsource-variable/inter"), "files", "inter-latin-wght-normal.woff2"));
}

type Esbuild = typeof import("esbuild");

/** Oppsettet for buntene i nettleseren. `skrift` er navnet på Inter med hash. */
function nettleseroppsett(skrift: string) {
  return {
    bundle: true,
    platform: "browser" as const,
    format: "iife" as const,
    target: "chrome120",
    minify: true,
    legalComments: "none" as const,
    define: { LEIV_SKRIFT: JSON.stringify(skrift), "process.env.NODE_ENV": '"production"' },
    write: false,
    metafile: true,
    logLevel: "error" as const,
  };
}

export interface Byggresultat {
  tegner: Buffer;
  kjoretid: Buffer;
  chart: Buffer;
  d3: Buffer;
  inter: Buffer;
  /** Navnene med hash. */
  navn: { tegner: string; chart: string; d3: string; inter: string };
  /** Metafilene fra esbuild (til lisenslisten). */
  meta: unknown[];
}

/** Bygger tegneren og kjøretiden med esbuild, og leser Chart.js, D3 og Inter. */
export async function byggNettleserbunter(esbuild: Esbuild = krev("esbuild") as Esbuild, rot = path.resolve(kildemappe, "..", "..", "src", "visning")): Promise<Byggresultat> {
  const inter = interfil();
  const interNavn = `inter.${kortHash(inter)}.woff2`;
  const kilde = (f: string) => {
    const ts = path.join(rot, "ramme", `${f}.ts`);
    return fs.existsSync(ts) ? ts : path.join(kildemappe, "ramme", `${f}.ts`);
  };
  const [t, k] = await Promise.all([
    esbuild.build({ ...nettleseroppsett(interNavn), entryPoints: [kilde("figur")] }),
    esbuild.build({ ...nettleseroppsett(interNavn), entryPoints: [kilde("kjoretid")] }),
  ]);
  const tegner = Buffer.from(t.outputFiles![0]!.contents);
  const kjoretid = Buffer.from(k.outputFiles![0]!.contents);
  const chart = pakkefil("chart.js", "dist/chart.umd.min.js");
  const d3 = pakkefil("d3", "dist/d3.min.js");
  return {
    tegner,
    kjoretid,
    chart,
    d3,
    inter,
    navn: { tegner: `leiv-figur.${kortHash(tegner)}.js`, chart: `chart.${kortHash(chart)}.js`, d3: `d3.${kortHash(d3)}.js`, inter: interNavn },
    meta: [t.metafile, k.metafile],
  };
}

function somBibliotek(b: { tegner: Buffer; kjoretid: Buffer; chart: Buffer; d3: Buffer; inter: Buffer; navn: Byggresultat["navn"] }): Bibliotek {
  const js = "text/javascript; charset=utf-8";
  const filer = new Map<string, Bibliotekfil>([
    [b.navn.tegner, { data: b.tegner, type: js, fast: true }],
    [b.navn.chart, { data: b.chart, type: js, fast: true }],
    [b.navn.d3, { data: b.d3, type: js, fast: true }],
    [b.navn.inter, { data: b.inter, type: "font/woff2", fast: true }],
    ["chart.js", { data: b.chart, type: js, fast: false }],
    ["d3.js", { data: b.d3, type: js, fast: false }],
  ]);
  return { filer, tegner: b.navn.tegner, kjoretid: b.kjoretid.toString("utf8") };
}

let lastet: Promise<Bibliotek> | null = null;

/** Biblioteket visningstjeneren leverer: fra dist/visning/, eller bygd i minnet under tsx. */
export function lastBibliotek(): Promise<Bibliotek> {
  lastet ??= (async () => {
    if (UTVIKLING) return somBibliotek(await byggNettleserbunter());
    const mappe = path.join(kildemappe, "bib");
    const manifest = JSON.parse(fs.readFileSync(path.join(mappe, "manifest.json"), "utf8")) as Record<string, string>;
    const les = (navn: string) => {
      const fil = manifest[navn];
      if (!fil || !/^[\w.-]+$/.test(fil)) throw new Error(`Mangler ${navn} i dist/visning/bib/manifest.json.`);
      return { fil, data: fs.readFileSync(path.join(mappe, fil)) };
    };
    const tegner = les("leiv-figur.js");
    const chart = les("chart.js");
    const d3 = les("d3.js");
    const inter = les("inter.woff2");
    return somBibliotek({
      tegner: tegner.data,
      chart: chart.data,
      d3: d3.data,
      inter: inter.data,
      kjoretid: fs.readFileSync(path.join(kildemappe, "kjoretid.js")),
      navn: { tegner: tegner.fil, chart: chart.fil, d3: d3.fil, inter: inter.fil },
    });
  })();
  lastet.catch(() => (lastet = null));
  return lastet;
}

/* ---------- Byggesteget (scripts/bygg-visning.mjs) ---------- */

/** Pakkene i buntene, med versjon, fra esbuilds metafile (stiene under node_modules, relative til `rot`). */
export function pakkerIMeta(meta: unknown[], rot: string): Map<string, string> {
  const ut = new Map<string, string>();
  for (const m of meta) {
    const inputs = (m as { inputs?: Record<string, unknown> })?.inputs ?? {};
    for (const fil of Object.keys(inputs)) {
      const deler = fil.split(/[\\/]/);
      const i = deler.lastIndexOf("node_modules");
      if (i < 0 || !deler[i + 1]) continue;
      const scoped = deler[i + 1]!.startsWith("@");
      const navn = scoped ? `${deler[i + 1]}/${deler[i + 2]}` : deler[i + 1]!;
      try {
        const pakke = JSON.parse(fs.readFileSync(path.join(path.resolve(rot, ...deler.slice(0, i + (scoped ? 3 : 2))), "package.json"), "utf8"));
        if (typeof pakke.version === "string") ut.set(navn, pakke.version);
      } catch {}
    }
  }
  return ut;
}

/** Kommandolinjeverktøyene til d3-dsv og d3-geo-projection. De er ikke med i d3.min.js. */
const BARE_KOMMANDOLINJE = new Set(["commander", "iconv-lite", "rw", "safer-buffer", "yargs", "yargs-parser"]);

/** Avhengighetene til en pakke (rekursivt), med versjon. Brukes for D3 og Chart.js, som kopieres ferdig buntet. */
export function avhengigheter(navn: string, nodeModules: string, ut = new Map<string, string>()): Map<string, string> {
  if (ut.has(navn) || BARE_KOMMANDOLINJE.has(navn)) return ut;
  let pakke: { version?: string; dependencies?: Record<string, string> };
  try {
    pakke = JSON.parse(fs.readFileSync(path.join(nodeModules, navn, "package.json"), "utf8"));
  } catch {
    return ut;
  }
  if (pakke.version) ut.set(navn, pakke.version);
  for (const d of Object.keys(pakke.dependencies ?? {})) avhengigheter(d, nodeModules, ut);
  return ut;
}

/**
 * Bygger dist/visning/ og dist/figur/: tegneren, kjøretiden, figurbarnet, Chart.js, D3, Inter, manifest.json og
 * pakker.json.
 */
export async function byggVisning(repo: string): Promise<{ pakker: Record<string, string> }> {
  const esbuild = krev("esbuild") as Esbuild;
  const dist = path.join(repo, "dist");
  const bib = path.join(dist, "visning", "bib");
  fs.rmSync(bib, { recursive: true, force: true });
  fs.mkdirSync(bib, { recursive: true });
  fs.mkdirSync(path.join(dist, "figur"), { recursive: true });
  const b = await byggNettleserbunter(esbuild, path.join(repo, "src", "visning"));
  fs.writeFileSync(path.join(bib, b.navn.tegner), b.tegner);
  fs.writeFileSync(path.join(bib, b.navn.chart), b.chart);
  fs.writeFileSync(path.join(bib, b.navn.d3), b.d3);
  fs.writeFileSync(path.join(bib, b.navn.inter), b.inter);
  fs.writeFileSync(path.join(dist, "visning", "kjoretid.js"), b.kjoretid);
  fs.writeFileSync(
    path.join(bib, "manifest.json"),
    `${JSON.stringify({ "leiv-figur.js": b.navn.tegner, "chart.js": b.navn.chart, "d3.js": b.navn.d3, "inter.woff2": b.navn.inter }, null, 2)}\n`,
  );
  const barn = await esbuild.build({ ...BARNEBUNT, entryPoints: [path.join(repo, "src", "figur", "barn.ts")], outfile: path.join(dist, "figur", "figur-barn.js"), metafile: true, logLevel: "error" });
  fs.writeFileSync(path.join(dist, "figur", "inter.woff2"), b.inter);
  const nodeModules = path.join(repo, "node_modules");
  const pakker = pakkerIMeta([...b.meta, barn.metafile], repo);
  for (const [n, v] of avhengigheter("chart.js", nodeModules)) pakker.set(n, v);
  for (const [n, v] of avhengigheter("d3", nodeModules)) pakker.set(n, v);
  pakker.set("@fontsource-variable/inter", JSON.parse(fs.readFileSync(path.join(nodeModules, "@fontsource-variable", "inter", "package.json"), "utf8")).version);
  const sortert = Object.fromEntries([...pakker.entries()].sort(([a], [b2]) => a.localeCompare(b2)));
  fs.writeFileSync(path.join(dist, "visning", "pakker.json"), `${JSON.stringify(sortert, null, 2)}\n`);
  return { pakker: sortert };
}
