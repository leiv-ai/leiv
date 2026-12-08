/**
 * Filterdrivere fra git-depotet arbeidsmappen ligger i. En mappe med saksdokumenter kommer ofte fra andre (en zip, en delt
 * mappe), og en skjult «.git»-mappe kan da definere en filterdriver (`filter.<navn>.clean`, `.smudge` eller `.process`) som
 * git kjører for filene som er merket med den i .gitattributes. Codex kjører selv `git status` i arbeidsmappen når en tur
 * starter, utenfor sandkassen og før modellen har svart. Leiv slår derfor av alle filterdrivere som depotet selv definerer,
 * gjennom miljøet til codex-prosessen (GIT_CONFIG_PARAMETERS, som `git -c`), så git ikke starter noe program fra mappen.
 * Filterdrivere i brukerens egne innstillinger (~/.gitconfig og systemets, for eksempel git-lfs) beholdes.
 */
import { kjorProgram } from "./prosess.js";
import { programIPath } from "../systemprogram.js";

/** Innstillingene som slår av en filterdriver: ingen kommando, og git krever den ikke. */
const AV = ["clean=", "smudge=", "process=", "required=false"];

/** Omfang som brukeren selv eier. Alt annet (local, worktree og filer de tar med) kommer fra depotet. */
const BRUKERENS = new Set(["system", "global", "command"]);

/** Flere drivere enn dette regnes som et oppsett Leiv ikke kan stole på. */
const MAKS_DRIVERE = 200;

const TIDSGRENSE_MS = 15_000;
const MAKS_TEGN = 2_000_000;

/** Siterer en innstilling slik GIT_CONFIG_PARAMETERS krever (som `git -c` gjør). */
const siter = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;

/**
 * Navnene på filterdriverne i utdataene fra `git config --show-scope --null --get-regexp`, når de er definert i depotet.
 * Formatet er `<omfang>\0<nøkkel>\n<verdi>\0` (uten `\n<verdi>` for en nøkkel uten verdi). Null hvis et navn ikke kan
 * sendes trygt videre i GIT_CONFIG_PARAMETERS.
 */
export function filterdrivereIDepotet(utdata: string): string[] | null {
  const deler = utdata.split("\0");
  const navn = new Set<string>();
  for (let i = 0; i + 1 < deler.length; i += 2) {
    const omfang = deler[i];
    const nokkel = deler[i + 1].split("\n")[0];
    if (BRUKERENS.has(omfang)) continue;
    const m = /^filter\.(.*)\.[^.]+$/s.exec(nokkel);
    if (!m) continue;
    // Et navn med = eller kontrolltegn kan ikke skilles sikkert fra verdien i GIT_CONFIG_PARAMETERS.
    if (!m[1] || /[=\x00-\x1f\x7f]/.test(m[1])) return null;
    navn.add(m[1]);
  }
  return navn.size > MAKS_DRIVERE ? null : [...navn];
}

/** Innstillingene (til `medGitHerding`) som slår av filterdriverne med disse navnene. */
export function filtersperre(navn: readonly string[]): string[] {
  return navn.flatMap((n) => AV.map((v) => siter(`filter.${n}.${v}`)));
}

/**
 * Leser filterdriverne for git-depotet `mappe` ligger i (også et depot i en mappe over den) og gir innstillingene som slår
 * dem av. Å lese oppsettet starter ingen program fra depotet. `env` skal være miljøet programmet som bruker git, får (det
 * avgjør hvilken git og hvilke innstillinger som gjelder). Tom liste når mappen ikke er i et depot, depotet ikke har egne
 * filterdrivere, eller git ikke finnes. Null når oppsettet ikke kunne leses: da skal Leiv ikke starte programmet.
 */
export async function gitFiltersperre(mappe: string, env: NodeJS.ProcessEnv): Promise<string[] | null> {
  // Full sti på Windows, så en git.exe i arbeidsmappen aldri startes.
  const git = programIPath("git", env);
  if (!git) return [];
  const r = await kjorProgram(git, ["-C", mappe, "config", "--includes", "--show-scope", "--null", "--get-regexp", "^filter\\."], {
    env,
    tidsgrenseMs: TIDSGRENSE_MS,
    maksTegn: MAKS_TEGN,
  });
  if (r.startfeil?.code === "ENOENT") return [];
  if (r.startfeil || r.tidsavbrudd || r.stdout.length >= MAKS_TEGN) return null;
  // 1: ingen treff.
  if (r.kode === 1 && !r.stdout) return [];
  if (r.kode !== 0) return null;
  const navn = filterdrivereIDepotet(r.stdout);
  return navn ? filtersperre(navn) : null;
}
