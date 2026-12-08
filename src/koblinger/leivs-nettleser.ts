/**
 * Leivs nettleser på som standard. Når oppsettet er ferdig og brukervilkårene er godtatt, legger Leiv til koblingen
 * «Leivs nettleser» (katalogen: «nettleser-egen») én gang, hvis brukeren ikke har en nettleserkobling fra før og Chrome
 * eller Edge er installert. Godkjenningen er den samme som når brukeren legger den til selv: regelen «endringer», spørsmål
 * før nye nettsteder, de sperrede verktøyene og nettlesernettet.
 *
 * Konfigfeltet `leivsNettleser` husker hva Leiv har gjort, slik at koblingen aldri legges til igjen etter at brukeren har
 * slettet den, og aldri når brukeren har slått bryteren av i veiviseren.
 *
 * Pakken (Playwright MCP) lastes ned og installeres i bakgrunnen med en gang (`forhandslastNettleser`), slik at den første
 * meldingen som trenger nettleseren, ikke venter på nedlastingen. Det åpner aldri et nettleservindu.
 */
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { argumenterForProgram } from "../../kjoretid/node.mjs";
import { lesKonfig, oppdaterKonfig } from "../konfig.js";
import { vilkarErGodtatt } from "../vilkar.js";
import { listOppgaver, oppdaterOppgave } from "../planlegger/planlegger.js";
import { feilForLogg } from "../loggvask.js";
import { KOBLINGSMAPPE, Koblingsfeil, laastPakketre, listKoblinger, opprettKobling } from "./index.js";
import { byggStdioMiljo } from "./mcp-klient.js";
import { PLAYWRIGHT_MCP_PAKKE } from "./nettleser.js";
import { laasKatalogstart, pakkebuffer } from "./pakkestart.js";
import type { Kobling } from "./typer.js";

/** Katalog-id-en til Leivs nettleser (src/koblinger/katalog.ts). */
export const LEIVS_NETTLESER = "nettleser-egen";

export type Nettleserkanal = "chrome" | "msedge";

/**
 * Stedene Playwright ser etter Chrome og Edge (`--browser chrome` og `--browser msedge`). Stiene er hentet fra
 * `_createChromiumChannel` i playwright-core 1.66.0-alpha-2026-11-18, som @playwright/mcp 0.0.86 bruker (se
 * pakker/mcp/npm-las.json). Listen er den samme i playwright-core 1.65.1. © Microsoft Corporation, Apache-2.0 (se
 * THIRD_PARTY_NOTICES.md). Leiv bruker nøyaktig de samme stedene, så Leiv aldri sier at en nettleser finnes når
 * Playwright ikke finner den. På Windows står stien etter en av mappene i `WINDOWS_MAPPER`.
 */
export const NETTLESERSTIER: Record<Nettleserkanal, Partial<Record<NodeJS.Platform, string>>> = {
  chrome: {
    linux: "/opt/google/chrome/chrome",
    darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    win32: "\\Google\\Chrome\\Application\\chrome.exe",
  },
  msedge: {
    linux: "/opt/microsoft/msedge/msedge",
    darwin: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    win32: "\\Microsoft\\Edge\\Application\\msedge.exe",
  },
};

/** Mappene Playwright setter foran stien på Windows, i samme rekkefølge. */
function windowsMapper(env: NodeJS.ProcessEnv): string[] {
  // Miljøet på Windows skiller ikke mellom store og små bokstaver. Et vanlig objekt (i testene) gjør det.
  const hent = (navn: string) => {
    const nokkel = Object.keys(env).find((n) => n.toUpperCase() === navn);
    return nokkel === undefined ? undefined : env[nokkel];
  };
  return [hent("LOCALAPPDATA"), hent("PROGRAMFILES"), hent("PROGRAMFILES(X86)"), `${hent("HOMEDRIVE")}\\Program Files`, `${hent("HOMEDRIVE")}\\Program Files (x86)`].filter(
    (m): m is string => Boolean(m),
  );
}

/** Stedene Playwright ser etter nettleseren på denne plattformen. Tom når plattformen ikke har nettleseren. */
export function nettleserstierFor(kanal: Nettleserkanal, plattform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  const sti = NETTLESERSTIER[kanal][plattform];
  if (!sti) return [];
  if (plattform !== "win32") return [sti];
  return windowsMapper(env).map((m) => path.win32.join(m, sti));
}

/** true når stien er en fil. */
function erFil(sti: string): boolean {
  try {
    return fs.statSync(sti).isFile();
  } catch {
    return false;
  }
}

export interface Nettlesermaskin {
  plattform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  finnes: (sti: string) => boolean;
}

/** Chrome hvis den er installert, ellers Edge. Ingen av dem: undefined. */
export function finnNettleser(m: Nettlesermaskin = { plattform: process.platform, env: process.env, finnes: erFil }): Nettleserkanal | undefined {
  for (const kanal of ["chrome", "msedge"] as const) {
    if (nettleserstierFor(kanal, m.plattform, m.env).some((s) => m.finnes(s))) return kanal;
  }
  return undefined;
}

/**
 * true når brukeren har en nettleserkobling Leiv kan bruke: Leivs nettleser (også når den er slått av), eller en eldre
 * nettleserkobling med Leivs egen profil. «Min Chrome» og «Claude in Chrome» virker ikke lenger (se `NETTLESERUTVIDELSE`),
 * så de teller ikke.
 */
export function nettleserkoblingFinnes(koblinger: readonly Kobling[] = listKoblinger()): boolean {
  return koblinger.some(
    (k) => k.katalogId === LEIVS_NETTLESER || (k.type === "nettleser" && k.nettleser?.modus === "egen-profil" && !k.nettleser.claudeInChrome),
  );
}

/**
 * Rådet brukeren ellers får i trinnene når de legger til nettleseren selv (katalog.ts). Vises én gang som en statuslinje
 * i samtalen når Leiv har lagt til nettleseren av seg selv (se `nettleserradForsteGang`).
 */
export const NETTLESER_RAD =
  "Leiv har lagt til Leivs nettleser. Første gang agenten bruker den, åpnes et eget vindu. Ikke logg inn med BankID, i nettbanken eller på helse- og offentlige tjenester der.";

/**
 * `NETTLESER_RAD` første gang Leivs nettleser er med i en samtale etter at Leiv la den til av seg selv. Konfigfeltet
 * `leivsNettleserRad` husker at rådet er vist. Brukere som la den til selv, har sett trinnene og får det ikke.
 */
export function nettleserradForsteGang(): string | undefined {
  try {
    const k = lesKonfig();
    if (k.leivsNettleser !== "lagt-til" || k.leivsNettleserRad) return undefined;
    oppdaterKonfig((x) => void (x.leivsNettleserRad = true));
    return NETTLESER_RAD;
  } catch {
    return undefined;
  }
}

/** «feil»: koblingen kunne ikke legges til (feilen står i loggen). Leiv prøver igjen ved neste oppstart. */
export type Nettleserutfall = "venter" | "av" | "fantes" | "lagt-til" | "mangler-nettleser" | "feil";

export interface Sikrevalg {
  finn: () => Nettleserkanal | undefined;
  forhandslast: () => Promise<unknown>;
}

/**
 * Det som kan byttes ut i testene og i serveren. Serveren kaller `leivsNettleser.sikre()`, så en test kan bytte ut
 * `finn` (som ellers ville sett etter Chrome på maskinen) og `forhandslast` (som ellers ville lastet ned fra npm).
 */
export const leivsNettleser = {
  finn: (): Nettleserkanal | undefined => finnNettleser(),
  forhandslast: (): Promise<unknown> => forhandslastNettleser(),
  sikre: (): Nettleserutfall => sikreLeivsNettleser({ finn: leivsNettleser.finn, forhandslast: leivsNettleser.forhandslast }),
};

/** Starter forhåndslastingen uten å vente. En feil i den stopper aldri oppstarten. */
function startForhandslasting(forhandslast: () => Promise<unknown>): void {
  try {
    void forhandslast().catch((e) => console.error(`Leivs nettleser ble ikke lastet ned på forhånd: ${feilForLogg(e)}`));
  } catch (e) {
    console.error(`Leivs nettleser ble ikke lastet ned på forhånd: ${feilForLogg(e)}`);
  }
}

/** true når pakken til Leivs nettleser ikke er installert ennå. */
function manglerPakken(): boolean {
  try {
    return !fs.existsSync(pakkebuffer(PLAYWRIGHT_MCP_PAKKE));
  } catch {
    return false;
  }
}

/**
 * Legger til Leivs nettleser én gang, når oppsettet er ferdig og vilkårene er godtatt. Synkron (bortsett fra
 * forhåndslastingen), så grensesnittet ser koblingen med en gang. Kaster aldri.
 */
export function sikreLeivsNettleser(v: Sikrevalg = { finn: finnNettleser, forhandslast: forhandslastNettleser }): Nettleserutfall {
  const k = lesKonfig();
  // Nye brukere får koblingen når veiviseren er ferdig. Ingenting lastes ned før vilkårene er godtatt.
  if (!k.oppsettFullfort || !vilkarErGodtatt(k)) return "venter";
  const koblinger = listKoblinger();
  // En aktiv Leivs nettleser uten installert pakke (for eksempel uten nett sist gang): last den ned nå.
  const lastHvisMangler = () => {
    if (koblinger.some((x) => x.katalogId === LEIVS_NETTLESER && x.aktiv) && manglerPakken()) startForhandslasting(v.forhandslast);
  };
  if (k.leivsNettleser) {
    lastHvisMangler();
    return k.leivsNettleser === "av" ? "av" : "fantes";
  }
  if (nettleserkoblingFinnes(koblinger)) {
    oppdaterKonfig((x) => void (x.leivsNettleser = "hadde"));
    lastHvisMangler();
    return "fantes";
  }
  // Uten Chrome eller Edge settes ikke flagget: Leiv prøver igjen ved neste oppstart.
  const nettleser = v.finn();
  if (!nettleser) return "mangler-nettleser";
  let ny: Kobling;
  try {
    ny = opprettKobling({ katalogId: LEIVS_NETTLESER, verdier: { nettleser } });
  } catch (e) {
    // En annen Leiv-prosess la den til samtidig (bareEn gir 409).
    if (e instanceof Koblingsfeil && e.status === 409) {
      oppdaterKonfig((x) => void (x.leivsNettleser = "hadde"));
      return "fantes";
    }
    console.error(`Leiv kunne ikke legge til Leivs nettleser: ${feilForLogg(e)}`);
    return "feil";
  }
  oppdaterKonfig((x) => void (x.leivsNettleser = "lagt-til"));
  slaAvIPlanlagteOppgaver(ny.id);
  startForhandslasting(v.forhandslast);
  return "lagt-til";
}

/**
 * Planlagte oppgaver uten egen liste over koblinger får alle aktive koblinger. Oppgaver som finnes fra før, skal ikke få
 * nettleseren uten at brukeren slår den på i oppgaven, så den står som slått av der.
 */
function slaAvIPlanlagteOppgaver(koblingId: string): void {
  let oppgaver: ReturnType<typeof listOppgaver>;
  try {
    oppgaver = listOppgaver();
  } catch {
    return;
  }
  const gruppe = `kobling:${koblingId}`;
  for (const o of oppgaver) {
    if (o.koblinger || o.avslatteVerktoy?.includes(gruppe)) continue;
    try {
      oppdaterOppgave(o.id, { avslatteVerktoy: [...(o.avslatteVerktoy ?? []), gruppe] });
    } catch (e) {
      console.error(`Leiv kunne ikke slå av Leivs nettleser i en planlagt oppgave: ${feilForLogg(e)}`);
    }
  }
}

/* ---------- Forhåndslasting ---------- */

export interface Forhandslastvalg {
  signal?: AbortSignal;
  /** Standard 15 minutter. Da stoppes prosessen, og start-npm.mjs rydder bort den halvferdige mappen. */
  tidsgrenseMs?: number;
  /** Byttes ut i testene. */
  start?: (kommando: string, argumenter: string[], valg: SpawnOptions) => ChildProcess;
  /** Last ned også når pakken ser ut til å være installert. */
  alltid?: boolean;
}

export interface Forhandslastsvar {
  ok: boolean;
  melding?: string;
}

let pagaende: Promise<Forhandslastsvar> | undefined;
let stoppAlle = new AbortController();

/**
 * Oppstarten forhåndslastingen bruker: den samme låsefilen og den samme mappen for pakken som `nettleserOppsettForLeiv`,
 * men med `--version`. Playwright MCP skriver da versjonen og avslutter før serveren og nettleseren starter. Ingen
 * `--browser`, ingen profil og ingen nettlesernett.
 */
export function forhandslastOppsett() {
  return laasKatalogstart(
    { transport: "stdio", kommando: "npx", argumenter: ["-y", PLAYWRIGHT_MCP_PAKKE, "--version"], miljo: laastPakketre("npx") },
    PLAYWRIGHT_MCP_PAKKE,
  );
}

/**
 * Laster ned og installerer Playwright MCP i bakgrunnen, med samme Node og samme miljø som når Leiv starter nettleseren
 * (se `McpTilkoblinger`), så pakken havner i den samme mappen. Bare én om gangen: et nytt kall får det samme svaret.
 * Kaster aldri.
 */
export function forhandslastNettleser(valg: Forhandslastvalg = {}): Promise<Forhandslastsvar> {
  if (pagaende) return pagaende;
  const p = kjorForhandslasting(valg);
  pagaende = p;
  void p.finally(() => {
    if (pagaende === p) pagaende = undefined;
  });
  return p;
}

async function kjorForhandslasting(valg: Forhandslastvalg): Promise<Forhandslastsvar> {
  try {
    if (!valg.alltid && !manglerPakken()) return { ok: true };
    const oppsett = forhandslastOppsett();
    const miljo = byggStdioMiljo(oppsett.miljo ?? {});
    fs.mkdirSync(KOBLINGSMAPPE, { recursive: true, mode: 0o700 });
    const start = valg.start ?? spawn;
    const barn = start(oppsett.kommando!, argumenterForProgram(oppsett.kommando!, oppsett.argumenter ?? []), {
      cwd: KOBLINGSMAPPE,
      env: process.platform === "win32" ? { ...miljo, NoDefaultCurrentDirectoryInExePath: "1" } : miljo,
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
      shell: false,
    });
    return await new Promise<Forhandslastsvar>((resolve) => {
      let stderr = "";
      let avbrutt: string | undefined;
      barn.stderr?.setEncoding("utf8");
      barn.stderr?.on("data", (bit: string) => (stderr = (stderr + bit).slice(-4096)));
      const stopp = (grunn: string) => {
        if (avbrutt) return;
        avbrutt = grunn;
        barn.kill("SIGTERM");
      };
      const tidsgrense = setTimeout(() => stopp("Nedlastingen tok for lang tid."), valg.tidsgrenseMs ?? 15 * 60_000);
      tidsgrense.unref?.();
      const signaler = [valg.signal, stoppAlle.signal].filter((s): s is AbortSignal => Boolean(s));
      const vedAvbrudd = () => stopp("Nedlastingen ble avbrutt.");
      for (const s of signaler) {
        if (s.aborted) vedAvbrudd();
        else s.addEventListener("abort", vedAvbrudd, { once: true });
      }
      const ferdig = (svar: Forhandslastsvar) => {
        clearTimeout(tidsgrense);
        for (const s of signaler) s.removeEventListener("abort", vedAvbrudd);
        if (!svar.ok) console.error(`Leivs nettleser ble ikke lastet ned på forhånd: ${svar.melding}`);
        resolve(svar);
      };
      barn.once("error", (e) => ferdig({ ok: false, melding: feilForLogg(e) }));
      barn.once("close", (kode) => {
        if (kode === 0 && !avbrutt) return ferdig({ ok: true });
        // start-npm.mjs skriver én norsk linje uten stier.
        const siste = stderr.trim().split(/\r?\n/).pop()?.trim();
        ferdig({ ok: false, melding: avbrutt ?? (siste || `Avslutningskode ${kode ?? "ukjent"}.`) });
      });
    });
  } catch (e) {
    const melding = feilForLogg(e);
    console.error(`Leivs nettleser ble ikke lastet ned på forhånd: ${melding}`);
    return { ok: false, melding };
  }
}

/** true mens Leiv laster ned pakken i bakgrunnen. */
export function forhandslastingPagar(): boolean {
  return pagaende !== undefined;
}

/**
 * Venter på en forhåndslasting som pågår, så den første meldingen ikke starter en installering til ved siden av. Med
 * `maksMs` venter den høyst så lenge. false: forhåndslastingen pågår fortsatt.
 */
export async function ventPaForhandslasting(maksMs?: number): Promise<boolean> {
  const p = pagaende;
  if (!p) return true;
  if (maksMs === undefined) {
    await p.catch(() => {});
    return true;
  }
  let tidsgrense: NodeJS.Timeout | undefined;
  const ferdig = await Promise.race([
    p.then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((r) => {
      tidsgrense = setTimeout(() => r(false), maksMs);
    }),
  ]);
  clearTimeout(tidsgrense);
  return ferdig;
}

/** Stopper forhåndslastingen (når serveren stopper). En ny kan startes etterpå. */
export function stoppForhandslasting(): void {
  stoppAlle.abort();
  stoppAlle = new AbortController();
}
