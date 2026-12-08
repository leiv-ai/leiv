/**
 * Sletter det Claude Code og Codex selv har lagret om en samtale, når brukeren sletter samtalen i Leiv.
 *
 * Claude Code og Codex lagrer hele økten på disken for å kunne fortsette den (`--resume`, `exec resume`), med alt agenten
 * har lest: e-post, kalenderavtaler, filinnhold og verktøyresultater. Uten denne oppryddingen ville innholdet blitt liggende
 * etter at samtalen er slettet i Leiv.
 *
 * - Claude Code: `<CLAUDE_CONFIG_DIR eller ~/.claude>/projects/<mappe>/<id>.jsonl` og mappen `<id>/` ved siden av (underagenter),
 *   `file-history/<id>/` (filinnhold fra før hver endring), `todos/<id>-*.json` og `session-env/<id>/`.
 * - Codex: `<CODEX_HOME eller ~/.codex>/sessions/<år>/<måned>/<dag>/rollout-<tid>-<id>.jsonl`, og det samme under
 *   `archived_sessions`.
 *
 * Leiv leser ikke innholdet i filene, og rører aldri innloggingsfilene. Bare navn som er en øktid (bokstaver, tall og
 * bindestrek) slettes, så en id kan ikke peke ut av mappene. Snarveier følges ikke: en snarvei slettes som snarvei.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** En øktid fra Claude Code eller Codex (en UUID eller lignende). */
const GYLDIG_ID = /^[0-9A-Za-z][0-9A-Za-z-]{7,99}$/;

export interface Transkripsjonsvalg {
  /** Claude Codes mappe. Standard: CLAUDE_CONFIG_DIR, ellers ~/.claude. */
  claudeMappe?: string;
  /** Codex' mappe. Standard: CODEX_HOME, ellers ~/.codex. */
  codexMappe?: string;
}

function fjern(sti: string, slettet: string[]): void {
  try {
    fs.lstatSync(sti);
  } catch {
    return;
  }
  try {
    fs.rmSync(sti, { recursive: true, force: true });
    slettet.push(sti);
  } catch {
    // Kunne ikke slettes (for eksempel en fil i bruk på Windows): resten slettes likevel.
  }
}

/** Mappene rett under `mappe` (ikke snarveier). */
function undermapper(mappe: string): string[] {
  try {
    return fs
      .readdirSync(mappe, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(mappe, d.name));
  } catch {
    return [];
  }
}

/** Filene i `mappe` og undermappene ned til `dybde` nivåer som slutter med `-<id>.jsonl`. */
function finnRollouts(mappe: string, ider: Set<string>, dybde: number, ut: string[]): void {
  let innhold: fs.Dirent[];
  try {
    innhold = fs.readdirSync(mappe, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of innhold) {
    const sti = path.join(mappe, d.name);
    if (d.isDirectory() && dybde > 0) finnRollouts(sti, ider, dybde - 1, ut);
    else if (d.isFile() && d.name.startsWith("rollout-") && d.name.endsWith(".jsonl")) {
      const navn = d.name.slice(0, -".jsonl".length);
      for (const id of ider) if (navn.endsWith(`-${id}`)) ut.push(sti);
    }
  }
}

/**
 * Sletter Claude Code- og Codex-øktene med disse id-ene. Gir stiene som ble slettet. Feil underveis stopper ikke resten.
 */
export function slettEksterneOkter(ider: Iterable<string>, valg: Transkripsjonsvalg = {}): string[] {
  const gyldige = new Set([...ider].filter((id) => typeof id === "string" && GYLDIG_ID.test(id)));
  const slettet: string[] = [];
  if (!gyldige.size) return slettet;

  const claude = valg.claudeMappe ?? (process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"));
  const prosjekter = undermapper(path.join(claude, "projects"));
  let todos: string[] = [];
  try {
    todos = fs.readdirSync(path.join(claude, "todos"));
  } catch {
    // ingen todos-mappe
  }
  for (const id of gyldige) {
    for (const p of prosjekter) {
      fjern(path.join(p, `${id}.jsonl`), slettet);
      fjern(path.join(p, id), slettet);
    }
    fjern(path.join(claude, "file-history", id), slettet);
    fjern(path.join(claude, "session-env", id), slettet);
    for (const t of todos) if (t.startsWith(`${id}-`) && t.endsWith(".json")) fjern(path.join(claude, "todos", t), slettet);
  }

  const codex = valg.codexMappe ?? (process.env.CODEX_HOME || path.join(os.homedir(), ".codex"));
  const rollouts: string[] = [];
  for (const del of ["sessions", "archived_sessions"]) finnRollouts(path.join(codex, del), gyldige, 4, rollouts);
  for (const r of rollouts) fjern(r, slettet);
  return slettet;
}
