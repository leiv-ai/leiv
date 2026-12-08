/**
 * Prosessgruppene til kommandoene agenten kjører med `kjor_kommando` (src/agent/verktoy.ts). Hver kommando starter i en
 * egen prosessgruppe (ikke på Windows). Når kommandoen er ferdig, stoppes hele gruppen, så et program kommandoen startet i
 * bakgrunnen (`… &`) ikke kan fortsette å endre filer i arbeidsmappen etter at kommandoen står som ferdig. Gruppene som
 * fortsatt kjører, stoppes også når Leiv avslutter.
 */

/** Hvor lenge programmene i gruppen får på å avslutte etter SIGTERM, før de stoppes med SIGKILL. */
export const STOPPFRIST_MS = 1000;

/** Prosessgruppene som kjører nå (pid-en til skallet, som også er nummeret på gruppen). */
const aktive = new Set<number>();

function signalTilGruppe(gruppe: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-gruppe, signal);
    return true;
  } catch {
    return false;
  }
}

/** Merker gruppen som aktiv mens kommandoen kjører. */
export function registrerKommandogruppe(gruppe: number | undefined): void {
  if (gruppe && process.platform !== "win32") aktive.add(gruppe);
}

/**
 * Kommandoen er ferdig: stopper programmene som er igjen i gruppen, først med SIGTERM og så med SIGKILL etter
 * `STOPPFRIST_MS`. Er gruppen allerede tom, skjer ingenting.
 */
export function stoppKommandogruppe(gruppe: number | undefined): void {
  if (!gruppe || process.platform === "win32") return;
  aktive.delete(gruppe);
  if (!signalTilGruppe(gruppe, "SIGTERM")) return;
  const hardt = setTimeout(() => signalTilGruppe(gruppe, "SIGKILL"), STOPPFRIST_MS);
  hardt.unref();
}

/**
 * Kommandoene Claude Code og Codex kjører med Leivs `kjor_kommando`. De kjører i MCP-prosessen (src/mcp.ts), som melder
 * start og slutt til Leiv-serveren (POST /api/intern/kommando). Nøkkelen er samtalen og kommandoen, verdien er når
 * registreringen går ut, i tilfelle MCP-prosessen stoppes før den melder slutt. Registreringene for en samtale fjernes
 * også når turen er ferdig (`avsluttEksterneKommandoer`).
 */
const eksterne = new Map<string, { okt: string; frist: number }>();

/** Høyst så mange kommandoer fra MCP-prosessene registreres samtidig. */
export const MAKS_EKSTERNE = 50;

/** Ekstra tid etter kommandoens tidsavbrudd før registreringen går ut. */
const EKSTRA_MS = 60_000;

/** Registrerer en kommando som kjører i MCP-prosessen til samtalen. false når det allerede er for mange. */
export function registrerEksternKommando(okt: string, id: string, sekunder: number): boolean {
  ryddUtlopte();
  const nokkel = `${okt}\n${id}`;
  if (!eksterne.has(nokkel) && eksterne.size >= MAKS_EKSTERNE) return false;
  eksterne.set(nokkel, { okt, frist: Date.now() + Math.min(Math.max(sekunder, 1), 600) * 1000 + EKSTRA_MS });
  return true;
}

/** Kommandoen i MCP-prosessen er ferdig. */
export function avsluttEksternKommando(okt: string, id: string): void {
  eksterne.delete(`${okt}\n${id}`);
}

/** Turen i samtalen er ferdig: ingen kommando fra MCP-prosessen dens regnes som kjørende lenger. */
export function avsluttEksterneKommandoer(okt: string): void {
  for (const [nokkel, k] of eksterne) if (k.okt === okt) eksterne.delete(nokkel);
}

function ryddUtlopte(): void {
  const na = Date.now();
  for (const [nokkel, k] of eksterne) if (k.frist <= na) eksterne.delete(nokkel);
}

/**
 * true mens minst én kommando fra agenten kjører, i Leivs egen løkke eller i MCP-prosessen til Claude Code eller Codex.
 * «Åpne» venter til de er ferdige (src/filvisning/ruter.ts).
 */
export function kommandoKjorer(): boolean {
  if (aktive.size > 0) return true;
  ryddUtlopte();
  return eksterne.size > 0;
}

/** Stopper alle gruppene som kjører (når Leiv avslutter). */
export function stoppAlleKommandogrupper(): void {
  for (const gruppe of aktive) signalTilGruppe(gruppe, "SIGKILL");
  aktive.clear();
}

process.once("exit", stoppAlleKommandogrupper);
