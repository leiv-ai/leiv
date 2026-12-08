/**
 * Relative stier i kommandoen til en MCP-server. Leiv starter serverne i en fast mappe (`KOBLINGSMAPPE` i ./index.ts),
 * ikke i mappen brukeren sto i da koblingen ble lagt til, så en relativ sti som `./server.js` peker ikke dit brukeren mener.
 * Leiv sier fra når koblingen lagres, når serveren startes, og i Koblinger for oppsett som er lagret fra før.
 *
 * Bare `node:path` og `node:os`, så startprogrammet (./mcp-start.ts) kan bruke den uten å laste resten av Leiv.
 */
import os from "node:os";
import path from "node:path";

/** Programmer som får en skriptfil som argument (`node server.js`, `python3 server.py`). */
const TOLKER = new Set(["node", "nodejs", "bun", "deno", "tsx", "ts-node", "python", "python3", "py", "ruby", "perl", "php", "sh", "bash", "zsh", "pwsh", "powershell"]);
/** Skall som får en hel kommandolinje som tekst etter et flagg (`bash -c "cd /sti && node server.js"`). */
const SKALL = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const POWERSHELL = new Set(["pwsh", "powershell"]);
/** Flagget foran kommandolinjen: `-c`, `-lc`, `-ec` for skallene og `-Command` for PowerShell. */
const erKommandoflagg = (tolk: string, a: string) =>
  SKALL.has(tolk) ? /^-[a-z]*c[a-z]*$/i.test(a) : POWERSHELL.has(tolk) && /^-(c|command|commandwithargs|cwa|e|ec|encodedcommand)$/i.test(a);
/**
 * Programmer som starter en pakke eller et annet program: en skriptfil teller bare etter en tolk (`npx tsx server.ts`)
 * eller etter `uv run` (`uv run server.py`). `npx pakke.js` og `bunx pakke` er pakkenavn.
 */
const STARTERE = new Set(["npx", "pnpx", "bunx", "uv"]);
/** Underkommandoen som kjører en fil: `uv run server.py`, `bun run server.ts`, `deno run server.ts`. */
const KJOR = new Set(["uv", "bun", "deno"]);
/** Filendelser for skript, som teller som en sti når tolken får dem uten mappe foran (`node server.js`). */
const SKRIPT = /\.(m?js|cjs|m?ts|cts|py|rb|pl|php|sh|ps1)$/i;
/** `./`, `../`, `.\` og `..\` foran, eller bare `.` og `..`. */
const PUNKTUM_FORAN = /^\.\.?(?:[\\/]|$)/;

/** En hel sti, eller en adresse med skjema (`file:///…`, `https://…`), som ikke avhenger av mappen serveren startes i. */
const erAbsolutt = (s: string) => path.posix.isAbsolute(s) || path.win32.isAbsolute(s) || /^[a-z][a-z0-9+.-]+:\/\//i.test(s);
const tolkenavn = (kommando: string) => (kommando.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/\.(exe|cmd|bat)$/, "");

/**
 * De relative stiene i kommandoen og argumentene, i rekkefølge: en kommando med mappe i (`bin/server`), et argument som
 * begynner med `./` eller `../` (også etter `=` i `--flagg=./mappe`), og skriptfilen uten mappe som en tolk får
 * (`node server.js`, `npx tsx server.ts`, `uv run server.py`). Pakkenavn (`@leverandor/mcp-server`, `pakke@1.2.3`),
 * vanlige flagg, argumentene til selve skriptet (`--config config.js`) og en kommandolinje til et skall
 * (`bash -c "cd /sti && node server.js"`) regnes ikke som stier.
 */
export function relativeStier(kommando: string | undefined, argumenter: readonly string[] = []): string[] {
  const ut: string[] = [];
  const k = (kommando ?? "").trim();
  if (k && !erAbsolutt(k) && (PUNKTUM_FORAN.test(k) || /[\\/]/.test(k))) ut.push(k);
  let navn = tolkenavn(k);
  // «tolk»: neste skriptfil er den tolken kjører. «starter»: venter på en tolk eller `run`. «ferdig»: resten er argumenter.
  let modus: "tolk" | "starter" | "ferdig" = TOLKER.has(navn) ? "tolk" : STARTERE.has(navn) ? "starter" : "ferdig";
  // `uv run --directory <mappe> server.py`: skriptet ligger i mappen, ikke der serveren startes.
  if (navn === "uv" && argumenter.some((a) => /^--(directory|project)(=|$)/.test(a))) modus = "ferdig";
  let forrigeFlagg = false;
  let kommandolinje = false;
  for (const a of argumenter) {
    const erFlagg = a.startsWith("-");
    const verdi = erFlagg && a.includes("=") ? a.slice(a.indexOf("=") + 1) : a;
    const flaggverdi = forrigeFlagg;
    forrigeFlagg = erFlagg && !a.includes("=");
    if (kommandolinje) {
      // Teksten etter `-c` er en hel kommandolinje som skallet selv tolker (og kan bytte mappe i).
      kommandolinje = false;
      modus = "ferdig";
      if (PUNKTUM_FORAN.test(a)) ut.push(a);
      continue;
    }
    if (modus === "tolk" && erFlagg && erKommandoflagg(navn, a)) {
      kommandolinje = true;
      continue;
    }
    if (!verdi) continue;
    if (!erFlagg && modus !== "ferdig") {
      const ord = tolkenavn(a);
      if (modus === "starter") {
        // `uv run server.py` og `npx tsx server.ts`. Ellers er det et pakkenavn (`npx pakke.js`, `bunx pakke`).
        if (navn === "uv" && a === "run") modus = "tolk";
        else if (TOLKER.has(ord) && !SKRIPT.test(a)) {
          navn = ord;
          modus = "tolk";
        } else modus = "ferdig";
      } else if (!flaggverdi && KJOR.has(navn) && a === "run") {
        // `bun run server.ts` og `deno run server.ts`: fila kommer etter `run`.
      } else if (!flaggverdi && navn === "bun" && a === "x") {
        // `bun x pakke` er det samme som `bunx pakke`.
        modus = "starter";
        navn = "bunx";
      } else if (!flaggverdi && STARTERE.has(tolkenavn(k)) && TOLKER.has(ord) && !SKRIPT.test(a)) {
        // `uv run python server.py`
        navn = ord;
      } else if (SKRIPT.test(a) && !/\s/.test(a) && !a.startsWith("@")) {
        if (!erAbsolutt(a) && !PUNKTUM_FORAN.test(a)) ut.push(a);
        // Rett etter et flagg kan det være verdien til flagget, men `python -u server.py` er likevel skriptet.
        if (!flaggverdi) modus = "ferdig";
      } else if (!flaggverdi) modus = "ferdig";
    }
    if (!erAbsolutt(verdi) && PUNKTUM_FORAN.test(verdi)) ut.push(verdi);
  }
  return ut;
}

/** Mappen serverne startes i, som brukeren ser den: `~/.leiv/koblinger-mappe` på Mac og Linux, ellers hele stien. */
export function visKoblingsmappe(mappe: string): string {
  const hjem = os.homedir();
  if (process.platform === "win32" || !hjem || hjem === "/") return mappe;
  return mappe === hjem || mappe.startsWith(hjem + path.sep) ? `~${mappe.slice(hjem.length)}` : mappe;
}

/** Meldingen når koblingen lagres. `mappe` er mappen serverne startes i. */
export function relativStiVedLagring(sti: string, mappe: string): string {
  return `«${sti}» er en relativ sti. Leiv starter MCP-serveren i en egen mappe (${visKoblingsmappe(mappe)}), ikke i mappen du står i, så stien peker ikke dit du mener. Skriv hele stien til fila, for eksempel /Users/kari/mcp/server.js eller C:\\mcp\\server.js.`;
}

/** Meldingen når serveren startes, og varselet i Koblinger for et oppsett som er lagret fra før. */
export function relativStiVedStart(sti: string, mappe: string): string {
  return `Kommandoen bruker en relativ sti («${sti}»). Leiv starter MCP-serveren i en egen mappe (${visKoblingsmappe(mappe)}), så stien finnes ikke der. Velg «Rediger» for koblingen og skriv hele stien til fila.`;
}
