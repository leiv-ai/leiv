/**
 * sok_i_filer i en stor mappe: gjennomgangen av mappen skjer i Leivs tråd, så den gir fra seg tråden jevnlig og følger
 * tidsgrensen (`SOKEGRENSE`), også når ingen filer passer (en filendelse uten treff). Ellers stod serveren, planleggeren og
 * godkjenningene stille mens hele mappen ble gått gjennom (hjemmemappen er ofte arbeidsmappen). Vanlige søk gir treff som
 * før. Mot den ekte modulen. Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-sok-stor-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";

const { utforVerktoy, SOKEGRENSE } = await import("../src/agent/verktoy.ts");

after(() => fs.rmSync(rot, { recursive: true, force: true }));

const ctx = (arbeidsmappe = arbeid) => ({ arbeidsmappe, tilgang: "spor-forst" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true });

// 40 000 tomme filer i 40 mapper, og én fil med et treff.
for (let m = 0; m < 40; m++) {
  const mappe = path.join(arbeid, `mappe-${m}`);
  fs.mkdirSync(mappe);
  for (let f = 0; f < 1000; f++) fs.writeFileSync(path.join(mappe, `fil-${f}.txt`), "");
}
fs.writeFileSync(path.join(arbeid, "mappe-39", "notat.md"), "Møte om budsjettet\n");

/** Kjører `fn` og måler den lengste pausen i hendelsesløkken imens. */
async function medPuls<T>(fn: () => Promise<T>): Promise<{ svar: T; lengstePause: number; ms: number }> {
  let siste = Date.now();
  let lengstePause = 0;
  const puls = setInterval(() => {
    const naa = Date.now();
    lengstePause = Math.max(lengstePause, naa - siste);
    siste = naa;
  }, 10);
  await new Promise((r) => setTimeout(r, 30));
  siste = Date.now();
  const t0 = Date.now();
  try {
    const svar = await fn();
    return { svar, lengstePause: Math.max(lengstePause, Date.now() - siste), ms: Date.now() - t0 };
  } finally {
    clearInterval(puls);
  }
}

test("en filendelse uten treff i en stor mappe: Leiv svarer imens, og søket finner ingenting", async () => {
  const { svar, lengstePause } = await medPuls(() => utforVerktoy("sok_i_filer", { monster: "budsjett", filendelse: "xyz" }, ctx()));
  assert.equal(svar.innhold, "Ingen treff.");
  assert.ok(lengstePause < 250, `hendelsesløkken stod stille i ${lengstePause} ms`);
});

test("tidsgrensen gjelder også gjennomgangen av mappen", async () => {
  const gammel = SOKEGRENSE.tidMs;
  SOKEGRENSE.tidMs = 1;
  try {
    const { svar, ms } = await medPuls(() => utforVerktoy("sok_i_filer", { monster: "budsjett", filendelse: "xyz" }, ctx()));
    assert.match(svar.innhold, /Søket ble stoppet etter/);
    assert.ok(ms < 1_500, `søket tok ${ms} ms med en grense på 1 ms`);
  } finally {
    SOKEGRENSE.tidMs = gammel;
  }
});

test("vanlige søk gir treff som før, også med filendelse", async () => {
  assert.match((await utforVerktoy("sok_i_filer", { monster: "budsjett" }, ctx(path.join(arbeid, "mappe-39")))).innhold, /^notat\.md:1: Møte om budsjettet$/m);
  assert.match((await utforVerktoy("sok_i_filer", { monster: "budsjett", filendelse: "md" }, ctx())).innhold, /^mappe-39\/notat\.md:1: Møte om budsjettet$/m);
});
