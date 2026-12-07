/**
 * Leiv kjører ikke installasjonsskriptet til Ollama rett fra nettet (curl | sh) på Linux. Brukeren får en lenke og
 * installerer selv. På Mac og Windows brukes fortsatt pakkebehandlerne Homebrew og winget når brukeren ber om det.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { ollamaInstruks, installerOllama } = await import("../src/ollama.ts");

test("Linux: ingen kommando, bare veiledning og lenke", async () => {
  const linux = ollamaInstruks("linux");
  assert.equal(linux.kommando, undefined);
  assert.doesNotMatch(JSON.stringify(linux), /curl|install\.sh|\| *sh/);
  assert.match(linux.manuelt, /pakkebehandleren/);
  assert.equal(linux.lenke, "https://ollama.com/download/linux");
  // Ruten «Installer» kjører ingenting når det ikke finnes en kommando.
  await assert.rejects(installerOllama(linux, () => {}), /støttes ikke/);
});

test("Mac og Windows: Homebrew og winget som før", () => {
  assert.equal(ollamaInstruks("darwin").kommando?.fil, "brew");
  assert.equal(ollamaInstruks("win32").kommando?.fil, "winget");
});

test("installasjonen Leiv starter, har Homebrews bruksstatistikk slått av", async () => {
  let ut = "";
  const kode = await installerOllama(
    { kommando: { fil: process.execPath, argumenter: ["-e", "process.stdout.write(String(process.env.HOMEBREW_NO_ANALYTICS))"], visning: "" }, manuelt: "", lenke: "" },
    (t) => (ut += t),
  );
  assert.equal(kode, 0);
  assert.equal(ut, "1");
});
