/**
 * Finne og velge program.
 *
 * 1. Brukerens egne kandidater: `claude` og `codex` i PATH (etter skallmiljøet) og i de kjente mappene. På Mac også
 *    Claude Code inne i Claude-skrivebordsappen (`~/Library/Application Support/Claude/claude-code/<versjon>/<id>/
 *    claude.app/Contents/MacOS/claude`, se claudeAppKandidater()), men bare når `--version` virker: den kan være laget
 *    for en virtuell maskin. På Windows foretrekkes `.exe`.
 * 2. Leivs kopi: stien i `~/.leiv/agenter/<agent>/aktiv.json`.
 * 3. `--version` på kandidatene (8 s). Versjonen hentes med /(\d+\.\d+\.\d+)/.
 * 4. Brukerens velges når den virker og er minst like ny som Leivs kopi, eller når Leiv ikke har noen kopi som virker.
 *    Ellers Leivs kopi, med advarselen `egen-installasjon-virker-ikke` når brukerens fantes, men ikke svarte.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stier } from "../stier.js";
import type { AgentId, Agentadvarsel, Agentinstallasjon } from "./typer.js";
import { TIDSGRENSER, kjorProgram, lesVersjon, sammenlignVersjon } from "./prosess.js";
import { kjenteMapper, pathNokkel } from "./skallmiljo.js";
import { claudeMiljo, codexMiljo } from "./miljo.js";
import { lesAktiv } from "./agentkopi.js";

const PROGRAMNAVN: Record<AgentId, string> = { "claude-code": "claude", codex: "codex" };

/** Høyst så mange av brukerens kandidater prøves (hver kan bruke 8 s). */
const MAKS_KANDIDATER = 4;

/**
 * Claude Code inne i Claude-skrivebordsappen (Mac), nyeste versjon først. Bare filer som finnes.
 * - `claude-code/<versjon>/<id>/claude.app/Contents/MacOS/claude`: slik ligger den i Claude-appen (prøvd med
 *   Claude Code 2.1.331). `<id>` er en mappe med et tilfeldig navn, og den nyeste av dem kommer først.
 * - `<versjon>/claude` direkte i versjonsmappen.
 * `claude-code` kommer foran `claude-code-vm`: den siste er laget for en virtuell maskin og virker sjelden på Mac-en, og
 * bare de første kandidatene prøves (MAKS_KANDIDATER).
 */
export function claudeAppKandidater(hjem = os.homedir()): string[] {
  const rot = path.join(hjem, "Library", "Application Support", "Claude");
  const erFil = (f: string) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  };
  const ut: string[] = [];
  for (const under of ["claude-code", "claude-code-vm"]) {
    let versjoner: string[] = [];
    try {
      versjoner = fs.readdirSync(path.join(rot, under)).filter((v) => /^\d+\.\d+\.\d+/.test(v));
    } catch {
      continue;
    }
    versjoner.sort((a, b) => sammenlignVersjon(b, a));
    for (const v of versjoner) {
      const mappe = path.join(rot, under, v);
      const iApp: { fil: string; tid: number }[] = [];
      let undermapper: fs.Dirent[] = [];
      try {
        undermapper = fs.readdirSync(mappe, { withFileTypes: true }).filter((d) => d.isDirectory());
      } catch {}
      for (const d of undermapper) {
        const fil = path.join(mappe, d.name, "claude.app", "Contents", "MacOS", "claude");
        if (!erFil(fil)) continue;
        let tid = 0;
        try {
          tid = fs.statSync(path.join(mappe, d.name)).mtimeMs;
        } catch {}
        iApp.push({ fil, tid });
      }
      iApp.sort((a, b) => b.tid - a.tid || a.fil.localeCompare(b.fil));
      ut.push(...iApp.map((k) => k.fil));
      if (erFil(path.join(mappe, "claude"))) ut.push(path.join(mappe, "claude"));
    }
  }
  return ut;
}

/** Brukerens egne kandidater i prioritert rekkefølge, uten duplikater og uten Leivs egne kopier. */
export function egneKandidater(
  id: AgentId,
  valg: { env?: NodeJS.ProcessEnv; plattform?: NodeJS.Platform; hjem?: string } = {},
): string[] {
  const env = valg.env ?? process.env;
  const plattform = valg.plattform ?? process.platform;
  const hjem = valg.hjem ?? os.homedir();
  const skille = plattform === "win32" ? ";" : ":";
  const navn = PROGRAMNAVN[id];
  const filnavn = plattform === "win32" ? [`${navn}.exe`, `${navn}.cmd`] : [navn];
  const mapper = [...(env[pathNokkel(env, plattform)] ?? "").split(skille), ...kjenteMapper(env, plattform, hjem)].filter((m) => m && path.isAbsolute(m));
  const kandidater: string[] = [];
  // Bruk Claude Codes programfil direkte når npm har lagt den ved snarveien. cmd.exe har en lavere grense for
  // kommandolengden, som en samtale med mange tillatelsesregler kan nå.
  for (const f of filnavn) {
    for (const m of mapper) {
      const sti = path.join(m, f);
      if (f === "claude.cmd") {
        const program = claudeNpmBinaer(sti);
        if (program) kandidater.push(program);
      }
      kandidater.push(sti);
    }
  }
  if (plattform === "darwin" && id === "claude-code") kandidater.push(...claudeAppKandidater(hjem));
  const leivs = path.resolve(stier.agenter) + path.sep;
  const sett = new Set<string>();
  const ut: string[] = [];
  for (const k of kandidater) {
    let ekte: string;
    try {
      if (!fs.statSync(k).isFile()) continue;
      ekte = fs.realpathSync(k);
    } catch {
      continue;
    }
    if (ekte.startsWith(leivs) || path.resolve(k).startsWith(leivs) || sett.has(ekte)) continue;
    sett.add(ekte);
    ut.push(k);
  }
  return ut;
}

function claudeNpmBinaer(snarvei: string): string | undefined {
  const pakke = path.join(path.dirname(snarvei), "node_modules", "@anthropic-ai", "claude-code");
  try {
    if (!fs.statSync(snarvei).isFile()) return undefined;
    const manifest = JSON.parse(fs.readFileSync(path.join(pakke, "package.json"), "utf8"));
    if (manifest?.name === "@anthropic-ai/claude-code" && manifest.bin?.claude === "bin/claude.exe") {
      return path.join(pakke, "bin", "claude.exe");
    }
  } catch {}
  return undefined;
}

/** `--version` på et program. Gir versjonen, eller null når programmet ikke svarte. */
export async function versjonFor(id: AgentId, sti: string, kilde: "egen" | "leiv"): Promise<string | null> {
  const env = id === "claude-code" ? claudeMiljo({ kilde }) : codexMiljo({ kilde });
  const r = await kjorProgram(sti, ["--version"], { env, tidsgrenseMs: TIDSGRENSER.versjon, maksTegn: 10_000 });
  if (r.kode !== 0 || r.startfeil) return null;
  return lesVersjon(r.stdout) ?? lesVersjon(r.stderr) ?? null;
}

export interface Programvalg {
  /** Programmet Leiv bruker, eller undefined når ingenting virker. */
  installasjon?: Agentinstallasjon;
  advarsler: Agentadvarsel[];
  /** Brukerens installasjon som virker (selv om Leivs kopi ble valgt). */
  egen?: { sti: string; versjon: string };
  /** Leivs kopi som virker. */
  leiv?: { sti: string; versjon: string };
  /** Brukeren har en installasjon, men den svarte ikke. */
  egenVirketIkke: boolean;
}

export async function finnProgram(id: AgentId): Promise<Programvalg> {
  const aktiv = lesAktiv(id);
  const [egen, leiv] = await Promise.all([
    (async () => {
      const kandidater = egneKandidater(id).slice(0, MAKS_KANDIDATER);
      for (const sti of kandidater) {
        const versjon = await versjonFor(id, sti, "egen");
        if (versjon) return { sti, versjon, fantes: true };
      }
      return { fantes: kandidater.length > 0 } as { sti?: string; versjon?: string; fantes: boolean };
    })(),
    (async () => {
      if (!aktiv) return null;
      const versjon = await versjonFor(id, aktiv.sti, "leiv");
      return versjon ? { sti: aktiv.sti, versjon } : null;
    })(),
  ]);
  const advarsler: Agentadvarsel[] = [];
  const egenVirker = egen.sti && egen.versjon ? { sti: egen.sti, versjon: egen.versjon } : undefined;
  if (egenVirker && (!leiv || sammenlignVersjon(egenVirker.versjon, leiv.versjon) >= 0)) {
    return { installasjon: { kilde: "egen", ...egenVirker }, advarsler, egen: egenVirker, ...(leiv ? { leiv } : {}), egenVirketIkke: false };
  }
  if (leiv) {
    if (egen.fantes && !egenVirker) {
      advarsler.push({ kode: "egen-installasjon-virker-ikke", melding: "Din egen installasjon svarer ikke. Leiv bruker sin egen kopi." });
    }
    return { installasjon: { kilde: "leiv", ...leiv }, advarsler, ...(egenVirker ? { egen: egenVirker } : {}), leiv, egenVirketIkke: egen.fantes && !egenVirker };
  }
  return { advarsler, egenVirketIkke: egen.fantes };
}
