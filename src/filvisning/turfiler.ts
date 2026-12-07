/**
 * Filene som ble laget eller endret i en tur. Kalles fra `kjorTur` i
 * src/agent/lokke.ts, så det gjelder Leivs egen løkke, Claude Code, Codex og planlagte kjøringer.
 *
 * Før turen tas et stillbilde av arbeidsmappen (relativ sti → mtime og størrelse), og etter turen ett til. Det fanger også
 * filer et Python-skript laget, ikke bare de agenten skrev med filverktøyene. Listen lagres på svaret og sendes som
 * hendelsen `filer` rett før `ferdig`, så grensesnittet kan vise «Filer» under svaret.
 */
import fs from "node:fs";
import path from "node:path";
import { sperretGrunn } from "../agent/verktoy.js";
import { HOPP_OVER } from "../kontekst.js";
import type { TurFil } from "./typer.js";

export const STILLBILDE_GRENSER = { dybde: 8, filer: 20_000, ms: 2_000 };
/** Høyst så mange filer i listen. */
export const MAKS_TURFILER = 50;

export interface Stillbilde {
  filer: Map<string, { mtimeMs: number; size: number }>;
  /** false når gjennomgangen stoppet ved en grense (dybde, antall eller tid). */
  fullstendig: boolean;
}

const UTELATTE_MAPPER = new Set([...HOPP_OVER, "__pycache__", ".ipynb_checkpoints"]);
/** Hjelpefiler fra LaTeX som aldri vises. */
const LATEX_HJELP = [".aux", ".bbl", ".blg", ".fls", ".fdb_latexmk", ".out", ".synctex.gz", ".toc", ".nav", ".snm", ".vrb"];

/** Filnavn som aldri tas med: midlertidige filer, bufre og låsefiler. */
export function utelattNavn(navn: string): boolean {
  const l = navn.toLowerCase();
  return (
    navn.startsWith(".") ||
    navn.startsWith("~$") ||
    navn.endsWith("~") ||
    l.endsWith(".pyc") ||
    l.endsWith(".tmp") ||
    l.endsWith(".swp") ||
    LATEX_HJELP.some((e) => l.endsWith(e))
  );
}

/**
 * Går gjennom `mappe` (dybde 8, høyst 20 000 filer og 2 sekunder). Hopper over skjulte filer og mapper, mapper som
 * node_modules og .git, og alt som er sperret (Leivs datamappe, .ssh, .env, *.pem …). Følger ikke snarveier.
 */
export async function taStillbilde(mappe: string, grenser = STILLBILDE_GRENSER): Promise<Stillbilde> {
  const filer: Stillbilde["filer"] = new Map();
  const frist = Date.now() + grenser.ms;
  let fullstendig = true;
  let rot: string;
  try {
    rot = await fs.promises.realpath(mappe);
  } catch {
    return { filer, fullstendig: false };
  }
  const ko: { sti: string; dybde: number }[] = [{ sti: rot, dybde: 0 }];
  while (ko.length) {
    const { sti, dybde } = ko.shift()!;
    if (Date.now() > frist) {
      fullstendig = false;
      break;
    }
    let oppforinger: fs.Dirent[];
    try {
      oppforinger = await fs.promises.readdir(sti, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of oppforinger) {
      if (e.name.startsWith(".") || UTELATTE_MAPPER.has(e.name)) continue;
      const full = path.join(sti, e.name);
      if (sperretGrunn(full)) continue;
      if (e.isDirectory()) {
        if (dybde + 1 >= grenser.dybde) fullstendig = false;
        else ko.push({ sti: full, dybde: dybde + 1 });
        continue;
      }
      if (!e.isFile()) continue;
      if (filer.size >= grenser.filer) {
        fullstendig = false;
        break;
      }
      try {
        const st = await fs.promises.stat(full);
        filer.set(path.relative(rot, full).split(path.sep).join("/"), { mtimeMs: st.mtimeMs, size: st.size });
      } catch {}
    }
    if (filer.size >= grenser.filer) {
      fullstendig = false;
      break;
    }
  }
  return { filer, fullstendig };
}

/**
 * Filene som er nye eller endret fra `for` til `etter`, nyeste først, høyst 50. Var stillbildet før turen ufullstendig,
 * tas bare filer med mtime etter at turen startet med. Hjelpefiler (LaTeX, bufre, midlertidige filer) utelates, og en
 * .log bare når en .tex med samme stamme finnes.
 */
export function turfiler(for_: Stillbilde, etter: Stillbilde, turStart: number): { filer: TurFil[]; flere: number } {
  const alle: TurFil[] = [];
  for (const [sti, st] of etter.filer) {
    const navn = path.posix.basename(sti);
    if (utelattNavn(navn)) continue;
    if (navn.toLowerCase().endsWith(".log") && etter.filer.has(`${sti.slice(0, -4)}.tex`)) continue;
    const gammel = for_.filer.get(sti);
    let status: TurFil["status"] | null = null;
    if (!gammel) status = "ny";
    else if (gammel.mtimeMs !== st.mtimeMs || gammel.size !== st.size) status = "endret";
    if (!status) continue;
    // Uten et fullstendig stillbilde vet vi ikke om filen fantes før. Bare det som er endret i turen, tas med (ett
    // sekunds slingring for filsystemer med grov tid).
    if (!for_.fullstendig && st.mtimeMs < turStart - 1000) continue;
    alle.push({ sti, navn, storrelse: st.size, endret: new Date(st.mtimeMs).toISOString(), status });
  }
  alle.sort((a, b) => b.endret.localeCompare(a.endret) || a.sti.localeCompare(b.sti));
  return { filer: alle.slice(0, MAKS_TURFILER), flere: Math.max(0, alle.length - MAKS_TURFILER) };
}
