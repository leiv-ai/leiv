import { nodeArgumenter } from "../../kjoretid/node.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATAMAPPE } from "../stier.js";
import { npmStartfil } from "../tale/talepakke.js";
import type { McpOppsett } from "./typer.js";

const pakkerot = path.join(import.meta.dirname, "pakker");

/** Mappen med katalogens låsefil, låsefilen og mappen der pakken installeres (`~/.leiv/koblingspakker/…`). */
function pakkested(forventet: string, python = forventet.includes("==")): { mappe: string; las: string; cache: string } {
  const navn = forventet.slice(0, forventet.lastIndexOf(python ? "==" : "@"));
  const mappe = path.join(pakkerot, path.basename(navn));
  const las = path.join(mappe, python ? "uv.lock" : "npm-las.json");
  const sum = createHash("sha256").update(fs.readFileSync(las)).digest("hex");
  const cache = path.join(DATAMAPPE, "koblingspakker", `${process.platform}-${process.arch}-${process.versions.modules}`, sum);
  return { mappe, las, cache };
}

/**
 * Mappen der katalogpakken `forventet` (for eksempel «@playwright/mcp@0.0.86») er installert, eller blir installert første
 * gang den startes. Den samme som `laasKatalogstart` gir start-npm.mjs og start-uv.mjs.
 */
export function pakkebuffer(forventet: string): string {
  return pakkested(forventet).cache;
}

/** Bruk katalogens låsefil også når en eldre kobling er lagret med npx eller uvx. */
export function laasKatalogstart(oppsett: McpOppsett, forventet: string): McpOppsett {
  const args = oppsett.argumenter ?? [];
  const python = oppsett.kommando === "uvx";
  const skille = python ? "==" : "@";
  const navn = forventet.slice(0, forventet.lastIndexOf(skille));
  const lagret = python ? args[0] : args[1];
  // Eldre profiler kan angi en tidligere, fast versjon av samme katalogpakke.
  // Den kontrollerte versjonen kommer alltid fra låsefilen som følger med Leiv.
  const prefiks = navn + skille;
  if ((!python && (oppsett.kommando !== "npx" || args[0] !== "-y")) ||
      !lagret?.startsWith(prefiks) || !/^\d+[.\dA-Za-z+-]*$/.test(lagret.slice(prefiks.length))) {
    throw new Error("Denne koblingen bruker en annen pakke enn katalogen. Sett opp koblingen på nytt.");
  }
  const { mappe, las, cache } = pakkested(forventet, python);
  if (python) {
    const bin = process.platform === "win32" ? path.join(cache, "Scripts", navn + ".exe") : path.join(cache, "bin", navn);
    return { ...oppsett, kommando: process.execPath,
      argumenter: nodeArgumenter([path.join(pakkerot, "start-uv.mjs"), cache, oppsett.miljo!.UV_EXCLUDE_NEWER!,
        "run", "--no-config", "--no-build", "--frozen", "--no-dev", "--project", mappe, "--", bin, ...args.slice(1)]) };
  }
  return { ...oppsett, kommando: process.execPath,
    argumenter: nodeArgumenter([path.join(pakkerot, "start-npm.mjs"), las, cache, npmStartfil(), ...args.slice(2)]) };
}
