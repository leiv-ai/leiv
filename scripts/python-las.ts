/**
 * Lager låsefilen for Python for Leiv (src/python/las.json) på nytt.
 *
 *   npx tsx scripts/python-las.ts [--ut src/python/las.json]
 *
 * - Python: python-build-standalone fra Astral (github.com/astral-sh/python-build-standalone), arkivtypen
 *   «install_only_stripped». SHA-256 hentes fra SHA256SUMS i utgivelsen, størrelsen fra
 *   content-length.
 * - Pakkene: de låste versjonene i `PAKKER` under (direkte pakker og avhengigheter). Hjulene og SHA-256 hentes fra PyPIs
 *   JSON-API. Bare hjul (.whl), aldri kildepakker, så ingen installasjonsskript kjører.
 * - Hjulet for hver plattform velges som pip gjør: eget hjul for prosessoren med høyest macOS-versjon som appen støtter
 *   (13.0, se electron-builder.yml), så universal2, så rene Python-hjul.
 *
 * Oppdater versjonene her (for eksempel sikkerhetsrettinger i pillow og lxml), kjør skriptet og så testene i
 * test/python-las.test.ts. Avhengighetene ble låst med `uv pip compile --only-binary :all: --python-version 3.13`.
 */
import fs from "node:fs";
import path from "node:path";

const PYTHON = { versjon: "3.13.18", utgivelse: "20261201" };
/** Pakkene agentene får. Resten under er avhengighetene deres. */
const DIREKTE = ["numpy", "pandas", "matplotlib", "openpyxl", "python-docx", "python-pptx"];
const PAKKER: Record<string, string> = {
  contourpy: "1.4.0",
  cycler: "0.12.1",
  "et-xmlfile": "2.0.0",
  fonttools: "4.68.0",
  kiwisolver: "1.5.1",
  lxml: "6.1.3",
  matplotlib: "3.11.2",
  numpy: "2.5.5",
  openpyxl: "3.1.5",
  packaging: "26.4",
  pandas: "3.1.1",
  pillow: "13.0.0",
  pyparsing: "3.3.3",
  "python-dateutil": "4.0.0",
  "python-docx": "1.2.0",
  "python-pptx": "1.0.2",
  "typing-extensions": "4.16.0",
  tzdata: "2026.6",
  xlsxwriter: "3.3.4",
};
/** Den eldste macOS-versjonen appen støtter (electron-builder.yml: minimumSystemVersion). */
const MAKS_MACOS = [13, 0];
const PLATTFORMER = {
  "darwin-arm64": { trippel: "aarch64-apple-darwin", arkitektur: "arm64" },
  "darwin-x64": { trippel: "x86_64-apple-darwin", arkitektur: "x86_64" },
  "win32-x64": { trippel: "x86_64-pc-windows-msvc", arkitektur: "win_amd64" },
} as const;
type Plattform = keyof typeof PLATTFORMER;

const KILDE = `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON.utgivelse}/`;

interface Pypifil {
  filename: string;
  url: string;
  size: number;
  digests: { sha256: string };
  packagetype: string;
  yanked?: boolean;
}

async function hentJson<T>(url: string): Promise<T> {
  const svar = await fetch(url, { headers: { "user-agent": "Leiv", accept: "application/json" } });
  if (!svar.ok) throw new Error(`${url}: HTTP ${svar.status}`);
  return (await svar.json()) as T;
}

/** Rangering av et hjul for plattformen. Lavere er bedre. null: passer ikke. */
export function rangering(fil: string, plattform: Plattform): number | null {
  const m = /^[^-]+-[^-]+(?:-\d[^-]*)?-([^-]+)-([^-]+)-([^-]+)\.whl$/.exec(fil);
  if (!m) return null;
  const [, py, abi, plattformer] = m as unknown as [string, string, string, string];
  const pyOk = py.split(".").some((p) => p === "cp313" || p === "py3");
  const abiRang = abi === "cp313" ? 0 : abi === "abi3" ? 1 : abi === "none" ? 2 : null;
  if (!pyOk || abiRang === null) return null;
  let best: number | null = null;
  for (const p of plattformer.split(".")) {
    let r: number | null = null;
    if (p === "any") r = 5000;
    else if (plattform === "win32-x64") r = p === "win_amd64" ? 0 : null;
    else {
      const mac = /^macosx_(\d+)_(\d+)_(\w+)$/.exec(p);
      if (mac) {
        const [major, minor] = [Number(mac[1]), Number(mac[2])];
        const stottet = major < MAKS_MACOS[0]! || (major === MAKS_MACOS[0] && minor <= MAKS_MACOS[1]!);
        const egen = mac[3] === PLATTFORMER[plattform].arkitektur;
        if (stottet && (egen || mac[3] === "universal2")) r = (egen ? 0 : 2000) + (100 - major) * 10 - minor / 10;
      }
    }
    if (r !== null && (best === null || r < best)) best = r;
  }
  return best === null ? null : best + abiRang;
}

async function lagLas() {
  const summer = new Map<string, string>();
  const tekst = await (await fetch(`${KILDE}SHA256SUMS`, { headers: { "user-agent": "Leiv" } })).text();
  for (const linje of tekst.split("\n")) {
    const [sum, fil] = linje.trim().split(/\s+/);
    if (sum && fil) summer.set(fil, sum);
  }
  /** Størrelsen fra content-length (HEAD følger omdirigeringen til GitHubs nedlastingsvert). */
  const storrelse = async (fil: string) => {
    const svar = await fetch(KILDE + encodeURIComponent(fil), { method: "HEAD", headers: { "user-agent": "Leiv" } });
    return svar.ok ? Number(svar.headers.get("content-length")) || undefined : undefined;
  };
  const filer = new Map<string, Pypifil[]>();
  for (const [navn, versjon] of Object.entries(PAKKER)) {
    const d = await hentJson<{ urls: Pypifil[] }>(`https://pypi.org/pypi/${navn}/${versjon}/json`);
    filer.set(navn, d.urls.filter((u) => u.packagetype === "bdist_wheel" && !u.yanked));
  }
  const plattformer: Record<string, unknown> = {};
  for (const [plattform, info] of Object.entries(PLATTFORMER) as [Plattform, (typeof PLATTFORMER)[Plattform]][]) {
    const fil = `cpython-${PYTHON.versjon}+${PYTHON.utgivelse}-${info.trippel}-install_only_stripped.tar.gz`;
    const sha256 = summer.get(fil);
    const bytes = await storrelse(fil);
    if (!sha256 || !bytes) throw new Error(`Fant ikke ${fil} i utgivelsen ${PYTHON.utgivelse}.`);
    const hjul = Object.entries(PAKKER).map(([navn, versjon]) => {
      const kandidater = filer
        .get(navn)!
        .map((f) => ({ f, r: rangering(f.filename, plattform) }))
        .filter((x): x is { f: Pypifil; r: number } => x.r !== null)
        .sort((a, b) => a.r - b.r);
      const valgt = kandidater[0]?.f;
      if (!valgt) throw new Error(`Fant ikke noe hjul for ${navn} ${versjon} (${plattform}).`);
      return { navn, versjon, fil: valgt.filename, url: valgt.url, sha256: valgt.digests.sha256, bytes: valgt.size };
    });
    plattformer[plattform] = { arkiv: { fil, sha256, bytes }, hjul, nedlastingBytes: bytes + hjul.reduce((s, h) => s + h.bytes, 0) };
  }
  return { versjon: 1, revisjon: 1, python: { ...PYTHON, kilde: KILDE }, pakker: DIREKTE, plattformer };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("python-las.ts")) {
  const i = process.argv.indexOf("--ut");
  const ut = path.resolve(i > 0 ? process.argv[i + 1]! : "src/python/las.json");
  const las = await lagLas();
  fs.writeFileSync(ut, `${JSON.stringify(las, null, 2)}\n`);
  for (const [p, v] of Object.entries(las.plattformer) as [string, { hjul: unknown[]; nedlastingBytes: number }][]) {
    console.log(`${p}: ${v.hjul.length} hjul, ${(v.nedlastingBytes / 1e6).toFixed(1)} MB`);
  }
}
