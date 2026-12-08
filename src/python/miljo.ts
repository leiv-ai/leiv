/**
 * Miljøet til kommandoer når Leivs Python er installert (`kjor_kommando`, også for Claude Code, og Codex). Uten Leivs
 * Python endres ingenting.
 */
import path from "node:path";
import { pathNokkel } from "../agenter/skallmiljo.js";

/** Variabler som kunne fått Leivs Python til å lese pakker eller kode fra andre steder. */
const FJERNES = ["PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONEXECUTABLE", "PYTHONUSERBASE", "PYTHONSAFEPATH"];

/**
 * - bin-mappen først i PATH (python3, python, pip).
 * - PYTHONNOUSERSITE: ikke pakker fra ~/Library/Python. PYTHONDONTWRITEBYTECODE: ingen __pycache__ i arbeidsmappen.
 * - MPLBACKEND=Agg: matplotlib lager filer og prøver aldri å åpne et vindu.
 * - PIP_NO_INDEX: kommandoene har ikke nett, og pip skal ikke prøve igjen og igjen. EXTERNALLY-MANAGED stopper uansett
 *   `pip install` (src/python/installasjon.ts).
 */
export function medPython(env: NodeJS.ProcessEnv, python: { bin: string } | null, plattform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  if (!python) return env;
  const ut: NodeJS.ProcessEnv = { ...env };
  for (const n of Object.keys(ut)) if (FJERNES.includes(plattform === "win32" ? n.toUpperCase() : n)) delete ut[n];
  const nokkel = pathNokkel(ut, plattform);
  const skille = plattform === "win32" ? path.win32.delimiter : path.posix.delimiter;
  const resten = (ut[nokkel] ?? "").split(skille).filter((d) => d && d !== python.bin);
  ut[nokkel] = [python.bin, ...resten].join(skille);
  ut.PYTHONNOUSERSITE = "1";
  ut.PYTHONDONTWRITEBYTECODE = "1";
  ut.MPLBACKEND = "Agg";
  ut.PIP_NO_INDEX = "1";
  return ut;
}
