/**
 * Veiledningene i katalogen over koblinger ber aldri brukeren kjøre et installasjonsskript rett fra nettet
 * (`curl … | sh`, `irm … | iex`). Slike skript kontrolleres ikke før de kjører. Programmer som uv installeres med
 * pakkebehandleren (Homebrew og winget) eller etter leverandørens veiledning, som Ollama (se src/ollama.ts).
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const hjem = fs.mkdtempSync(path.join(os.tmpdir(), "leiv-katalog-skript-"));
process.env.LEIV_HJEM = hjem;
after(() => fs.rmSync(hjem, { recursive: true, force: true }));

const { KATALOG, finnKatalog } = await import("../src/koblinger/katalog.ts");

test("ingen veiledning i katalogen ber brukeren kjøre et skript fra nettet", () => {
  const SKRIPT = /\|\s*(sh|bash|zsh|iex)\b|curl\s+-[a-z]*s|irm\s+https?:|install\.(sh|ps1)/i;
  for (const o of KATALOG) {
    const tekster = [o.beskrivelse, o.merknad ?? "", ...o.steg, ...(o.veiledninger ?? []).flatMap((v) => v.steg)];
    for (const t of tekster) assert.doesNotMatch(t, SKRIPT, `${o.id}: ${t}`);
  }
  // uv: pakkebehandleren på Mac og Windows, ellers veiledningen.
  const uv = finnKatalog("hent-nettsider")!.steg[0]!;
  assert.match(uv, /brew install uv/);
  assert.match(uv, /winget install astral-sh\.uv/);
  assert.match(uv, /docs\.astral\.sh\/uv/);
});
