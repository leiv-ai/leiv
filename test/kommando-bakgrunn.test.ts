/**
 * Når en kommando fra agenten er ferdig, kjører ingenting fra den videre: programmer kommandoen startet i bakgrunnen
 * (`… &`), stoppes sammen med resten av prosessgruppen (src/agent/kommandogrupper.ts). Mens kommandoen kjører, sier
 * `kommandoKjorer` fra, så «Åpne» kan vente. Gruppene som fortsatt kjører, stoppes når Leiv avslutter.
 * - Med en prosessgruppe startet slik `kjorSkall` gjør (egen gruppe, utdata i rør) på Mac og Linux.
 * - Ende til ende gjennom `kjor_kommando` på Mac, der sandkassen finnes.
 * Ingen nettverk.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const rot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "leiv-kommandogruppe-")));
const hjem = path.join(rot, ".leiv");
const arbeid = path.join(rot, "arbeid");
fs.mkdirSync(hjem, { mode: 0o700 });
fs.mkdirSync(arbeid);
process.env.LEIV_HJEM = hjem;
process.env.OLLAMA_HOST = "127.0.0.1:9";
after(() => fs.rmSync(rot, { recursive: true, force: true }));

const { registrerKommandogruppe, stoppKommandogruppe, kommandoKjorer, stoppAlleKommandogrupper, STOPPFRIST_MS } = await import("../src/agent/kommandogrupper.ts");

const UTEN_GRUPPER = process.platform === "win32";

const lever = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

async function ventTil(sjekk: () => boolean, ms: number): Promise<boolean> {
  const slutt = Date.now() + ms;
  while (Date.now() < slutt) {
    if (sjekk()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return sjekk();
}

/** Starter et skall som `kjorSkall` (egen prosessgruppe, utdata i rør) med et program i bakgrunnen som skriver pid-en sin. */
function startMedBakgrunn(pidfil: string) {
  const p = spawn("/bin/sh", ["-c", `sleep 30 >/dev/null 2>&1 & echo $! > '${pidfil}'; echo ferdig`], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
  registrerKommandogruppe(p.pid);
  return p;
}

test("et program kommandoen startet i bakgrunnen, stoppes når kommandoen er ferdig", { skip: UTEN_GRUPPER && "egne prosessgrupper finnes ikke på Windows" }, async () => {
  const pidfil = path.join(rot, "bakgrunn.pid");
  const p = startMedBakgrunn(pidfil);
  assert.equal(kommandoKjorer(), true, "kommandoen kjører");
  await new Promise<void>((resolve) =>
    p.on("close", () => {
      stoppKommandogruppe(p.pid);
      resolve();
    }),
  );
  assert.equal(kommandoKjorer(), false, "ingen kommando kjører etter at den er ferdig");
  const barn = Number(fs.readFileSync(pidfil, "utf8").trim());
  assert.ok(barn > 0);
  assert.ok(await ventTil(() => !lever(barn), STOPPFRIST_MS + 3000), "programmet i bakgrunnen er stoppet");
});

test("Leiv stopper kommandoene som fortsatt kjører, når den avslutter", { skip: UTEN_GRUPPER && "egne prosessgrupper finnes ikke på Windows" }, async () => {
  const pidfil = path.join(rot, "avslutning.pid");
  const p = spawn("/bin/sh", ["-c", `echo $$ > '${pidfil}'; sleep 30`], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
  registrerKommandogruppe(p.pid);
  assert.ok(await ventTil(() => fs.existsSync(pidfil) && fs.readFileSync(pidfil, "utf8").trim() !== "", 5000));
  const lukket = new Promise<void>((resolve) => p.on("close", () => resolve()));
  stoppAlleKommandogrupper();
  await lukket;
  assert.equal(kommandoKjorer(), false);
  assert.equal(lever(p.pid!), false);
});

test("kjor_kommando på Mac: programmer i bakgrunnen lever ikke videre etter kommandoen", { skip: process.platform !== "darwin" && "sandkassen for kommandoer finnes bare på Mac" }, async () => {
  const { utforVerktoy } = await import("../src/agent/verktoy.ts");
  const ctx = { arbeidsmappe: arbeid, tilgang: "full" as const, malform: "bokmål" as const, signal: new AbortController().signal, godkjenn: async () => true };
  const r = await utforVerktoy("kjor_kommando", { kommando: "sleep 30 >/dev/null 2>&1 & echo $! > bakgrunn.pid; echo ferdig" }, ctx);
  assert.equal(r.feil, undefined, r.innhold);
  assert.match(r.innhold, /ferdig/);
  assert.equal(kommandoKjorer(), false);
  const barn = Number(fs.readFileSync(path.join(arbeid, "bakgrunn.pid"), "utf8").trim());
  assert.ok(barn > 0);
  assert.ok(await ventTil(() => !lever(barn), STOPPFRIST_MS + 3000), "programmet i bakgrunnen er stoppet");
});

test("«Åpne» venter mens en kommando fra agenten kjører, og sier fra hvorfor", async () => {
  const { RUTETEKST } = await import("../src/filvisning/ruter.ts");
  assert.equal(RUTETEKST.kommandoKjorer, "Agenten kjører en kommando. Vent til den er ferdig, og trykk «Åpne» igjen.");
  const kilde = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "filvisning", "ruter.ts"), "utf8");
  const apne = kilde.slice(kilde.indexOf("async function apne("), kilde.indexOf("async function intern("));
  // Kontrollen kommer før appen får beskjed om å åpne filen, og gjelder bare «Åpne», ikke «Vis i Finder».
  assert.ok(apne.indexOf('handling === "apne" && kommandoKjorer()') > 0);
  assert.ok(apne.indexOf("kommandoKjorer()") < apne.indexOf("sporApp("));
});
