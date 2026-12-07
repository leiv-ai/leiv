/**
 * Røyktest uten DevTools-protokollen, for pakkede bygg som ikke er røyktestbygg: installasjonsfilene fra jobben «bygg»
 * og utgivelsene fra «signert». Slike bygg avviser --remote-debugging-port og --remote-debugging-pipe
 * (tryggeOppstartsvalg i app/regler.ts), så Playwright kan ikke koble seg til dem.
 *
 * Testen kontrollerer at
 *   - appen avslutter med kode 1 når den får et av fjernstyringsvalgene, før Chromium åpner protokollen og før Leiv
 *     starter (ingen «DevTools listening», ingen skrivebordslogg)
 *   - appen ellers starter: nøkkellageret (Mac), serveren svarer «klar» og hovedvinduet vises (skrivebord.log)
 *   - appen avslutter pent når den blir bedt om det: SIGTERM på Mac og Linux (Electron kaller app.quit()), og
 *     «taskkill» uten /F på Windows (lukker vinduet, og appen avslutter når siste vindu lukkes).
 *
 * Den grafiske røyktesten med Playwright (app/royktest.mjs uten valg) kjøres mot et røyktestbygg av den samme
 * commiten (node app/pakk.mjs --royktestbygg).
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { setTimeout as vent } from "node:timers/promises";
import { avsluttTestapp } from "./roykkontroll.mjs";

/** Valgene som skal avvises. Røret bruker fd 3 og 4, som her er tomme rør. */
export const FJERNSTYRING = [["--remote-debugging-port=0"], ["--remote-debugging-pipe"]];

/** Starter programmet med `valg` og venter til det avslutter. `devtools` er sann hvis Chromium åpnet protokollen. */
export async function provAvvisning(program, valg, env, { ekstra = [], frist = 30_000, cwd } = {}) {
  const barn = spawn(program, [...valg, ...ekstra], { cwd, env, stdio: ["ignore", "pipe", "pipe", "pipe", "pipe"], windowsHide: true });
  let utdata = "";
  for (const strom of [barn.stdout, barn.stderr]) strom.on("data", (d) => { utdata = (utdata + d).slice(-8192); });
  for (const strom of [barn.stdio[3], barn.stdio[4]]) strom?.on("error", () => {});
  let tid;
  const slutt = await Promise.race([
    once(barn, "exit").then(([kode, signal]) => ({ kode, signal })),
    new Promise((svar) => { tid = setTimeout(() => svar(null), frist); }),
  ]);
  clearTimeout(tid);
  if (!slutt) {
    barn.kill("SIGKILL");
    await once(barn, "exit").catch(() => {});
  }
  for (const strom of [barn.stdio[3], barn.stdio[4]]) strom?.destroy();
  return { kode: slutt?.kode ?? null, signal: slutt?.signal ?? null, tidsavbrudd: !slutt, devtools: /DevTools listening/.test(utdata) };
}

/** Teksten i loggfilen etter posisjonen `fra` (byte), eller tom tekst når filen mangler. */
export function lesLogg(fil, fra = 0) {
  try {
    return fs.readFileSync(fil).subarray(fra).toString("utf8");
  } catch {
    return "";
  }
}

/** Størrelsen på loggfilen nå (0 når den mangler), så en ny start bare leser sine egne linjer. */
export const loggstorrelse = (fil) => (fs.existsSync(fil) ? fs.statSync(fil).size : 0);

/**
 * Venter til alle `monstre` finnes i loggen etter `fra`. Gir null når appen avslutter, når loggen melder en
 * oppstartsfeil, eller når fristen går ut.
 */
export async function ventPaLogg(fil, fra, monstre, barn, frist = 120_000) {
  const slutt = Date.now() + frist;
  while (Date.now() < slutt) {
    const tekst = lesLogg(fil, fra);
    if (/^Oppstartsfeil: /m.test(tekst)) return null;
    if (monstre.every((m) => m.test(tekst))) return tekst;
    if (barn.exitCode !== null || barn.signalCode !== null) return null;
    await vent(250);
  }
  return null;
}

/** Ber appen avslutte uten protokollen. Gir { kode, signal } eller null når den måtte drepes etter fristen. */
export function avsluttUtenProtokoll(barn, avsluttet, frist = 15_000) {
  return avsluttTestapp(barn, avsluttet, () => {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(barn.pid)], { stdio: "ignore", windowsHide: true });
    else barn.kill("SIGTERM");
  }, frist);
}

/** Linjene main.ts skriver når serveren er klar og hovedvinduet vises. */
export const klarMonstre = (versjon) => [
  new RegExp(`^Klar på http://127\\.0\\.0\\.1:\\d+ \\(Leiv ${versjon ? versjon.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "[^ ,)]+"}[,)]`, "m"),
  /^Hovedvinduet vises\.$/m,
];

/**
 * Hele kontrollen. `sjekk(ok, tekst)` registrerer hvert resultat. `ekstra` er argumentene appen alltid trenger (for
 * eksempel --no-sandbox som root på Linux).
 */
export async function royktestUtenFjernstyring({ program, env, ekstra = [], loggfil, nokkelfil, sjekk }) {
  for (const valg of FJERNSTYRING) {
    const svar = await provAvvisning(program, valg, env, { ekstra });
    sjekk(svar.kode === 1 && !svar.devtools && !svar.tidsavbrudd,
      `${valg[0]} avvises før DevTools-protokollen åpnes (kode ${svar.kode ?? "–"}${svar.signal ? `, ${svar.signal}` : ""})`);
  }
  sjekk(!/--- Leiv .* starter /.test(lesLogg(loggfil)), "Leiv startet ikke med fjernstyringsvalgene");

  const fra = loggstorrelse(loggfil);
  const t0 = Date.now();
  const barn = spawn(program, ekstra, { env, stdio: "ignore", windowsHide: true });
  const avsluttet = once(barn, "exit").then(([kode, signal]) => ({ kode, signal }));
  let slutt = null;
  let adresse = null;
  try {
    const tekst = await ventPaLogg(loggfil, fra, klarMonstre(), barn);
    sjekk(tekst !== null, tekst ? `serveren er klar og hovedvinduet vises (${Date.now() - t0} ms)` : "serveren ble ikke klar, eller hovedvinduet ble ikke vist");
    adresse = /^Klar på (http:\/\/127\.0\.0\.1:\d+) /m.exec(tekst ?? "")?.[1] ?? null;
    if (adresse) {
      const status = await fetch(`${adresse}/api/leiv`, { signal: AbortSignal.timeout(5000) }).then((s) => s.status, () => 0);
      sjekk(status === 401, `serveren svarer og krever tilgang (status ${status})`);
    }
  } finally {
    const t1 = Date.now();
    slutt = await avsluttUtenProtokoll(barn, avsluttet);
    sjekk(slutt?.kode === 0, slutt ? `appen avsluttet pent på ${Date.now() - t1} ms (kode ${slutt.kode ?? "–"}${slutt.signal ? `, ${slutt.signal}` : ""})` : "appen avsluttet ikke innen 15 sekunder");
  }
  await vent(1000);
  sjekk(!fs.existsSync(nokkelfil), "nøkkelfilen er fjernet etter avslutning");
  if (adresse) {
    const svarer = await fetch(`${adresse}/api/leiv`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
    sjekk(!svarer, "serveren er stoppet");
  }
}
