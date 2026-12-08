/**
 * Konvertering av Office-filer til PDF med LibreOffice (`soffice --headless`), køen og hurtigbufferen.
 *
 * - LibreOffice kjøres uten vindu, uten skall og med en egen profil i hurtigbufferen der makroer er slått av.
 *   Keynote, Pages og andre programmer med vindu brukes aldri.
 * - Filen kopieres til en jobbmappe først: soffice legger låsefiler ved siden av filen, og agenten skal ikke kunne bytte
 *   ut filen mens den konverteres.
 * - Én jobb om gangen (to soffice med samme profil kolliderer: den andre lager ingen PDF og gir ingen feil). Høyst 20 i
 *   kø. To forespørsler om det samme venter på samme jobb.
 * - Hurtigbufferen ligger i Leivs datamappe (~/.leiv/cache/forhandsvisning), som er sperret for agenten, og ryddes ned
 *   til 500 MB etter sist brukt.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { argumenterForProgram, nodeMiljo, systemmiljo } from "../../kjoretid/node.mjs";
import { pathToFileURL } from "node:url";
import { DATAMAPPE } from "../stier.js";
import { BUFFERNOKKEL } from "./tilgang.js";
import { kommandomiljo } from "../agenter/miljo.js";
import { systemkall } from "../systemprogram.js";

/** ~/.leiv/cache/forhandsvisning (LEIV_HJEM gjelder). */
export function buffermappe(): string {
  return path.join(DATAMAPPE, "cache", "forhandsvisning");
}

/** Største fil som konverteres eller rastreres. */
export const MAKS_INN = 100 * 1024 * 1024;
/** Tidsgrensen for LibreOffice. */
export const TIDSGRENSE_SOFFICE_MS = 120_000;
/** Hurtigbufferen ryddes ned til dette. */
export const MAKS_BUFFER = 500 * 1024 * 1024;
/** Høyst så mange jobber i kø (også den som kjører). */
export const MAKS_KO = 20;

/* ---------- Finne LibreOffice ---------- */

let sofficeBuffer: { tid: number; sti: string | null } | null = null;

/** De faste installasjonsstedene finnSoffice leter i. Testene gir egne, så svaret ikke avhenger av maskinen. */
export interface Sofficesteder {
  /** Programmer-mappen på Mac. */
  programmer: string;
  /** Program Files på Windows, når miljøvariabelen ProgramFiles mangler. */
  programfiler: string;
  /** Program Files (x86) på Windows, når miljøvariabelen ProgramFiles(x86) mangler. */
  programfilerX86: string;
}

export const FASTE_SOFFICESTEDER: Readonly<Sofficesteder> = {
  programmer: "/Applications",
  programfiler: "C:\\Program Files",
  programfilerX86: "C:\\Program Files (x86)",
};

/**
 * Stien til soffice, eller null. Leter i LEIV_SOFFICE, de vanlige installasjonsstedene på Mac og Windows, og PATH.
 * Svaret mellomlagres i 60 sekunder når `miljo` er prosessens eget og de faste stedene ikke er byttet ut.
 */
export function finnSoffice(
  miljo: NodeJS.ProcessEnv = process.env,
  plattform: NodeJS.Platform = process.platform,
  steder: Partial<Sofficesteder> = {},
): string | null {
  const egen = miljo === process.env && Object.keys(steder).length === 0;
  if (egen && sofficeBuffer && Date.now() - sofficeBuffer.tid < 60_000) return sofficeBuffer.sti;
  const faste = { ...FASTE_SOFFICESTEDER, ...steder };
  const hjem = miljo.HOME || miljo.USERPROFILE || os.homedir();
  const kandidater = [
    // LEIV_SOFFICE overstyrer alt. Peker den på noe som ikke finnes, finnes ikke LibreOffice (brukes i tester).
    ...(miljo.LEIV_SOFFICE !== undefined ? [miljo.LEIV_SOFFICE] : []),
    ...(miljo.LEIV_SOFFICE !== undefined
      ? []
      : [
          ...(plattform === "darwin"
            ? [path.join(faste.programmer, "LibreOffice.app/Contents/MacOS/soffice"), path.join(hjem, "Applications/LibreOffice.app/Contents/MacOS/soffice")]
            : plattform === "win32"
              ? [
                  path.win32.join(miljo.ProgramFiles ?? faste.programfiler, "LibreOffice", "program", "soffice.exe"),
                  path.win32.join(miljo["ProgramFiles(x86)"] ?? faste.programfilerX86, "LibreOffice", "program", "soffice.exe"),
                ]
              : []),
          ...(miljo.PATH ?? miljo.Path ?? "")
            .split(plattform === "win32" ? ";" : ":")
            .filter(Boolean)
            .map((m) => (plattform === "win32" ? path.win32.join(m, "soffice.exe") : path.posix.join(m, "soffice"))),
        ]),
  ].filter((x): x is string => Boolean(x));
  let funnet: string | null = null;
  for (const k of kandidater) {
    try {
      if (fs.statSync(k).isFile()) {
        funnet = k;
        break;
      }
    } catch {}
  }
  if (egen) sofficeBuffer = { tid: Date.now(), sti: funnet };
  return funnet;
}

/** Glemmer det mellomlagrede svaret fra `finnSoffice` (tester og «leiv filvisning»). */
export function glemSoffice(): void {
  sofficeBuffer = null;
}

/* ---------- Profilen ---------- */

const SIKKERHET = "/org.openoffice.Office.Common/Security/Scripting";
const FORMELLASTING = "/org.openoffice.Office.Calc/Formula/Load";
const PROFILVALG = [
  [SIKKERHET, "MacroSecurityLevel", "3"],
  [SIKKERHET, "DisableMacrosExecution", "true"],
  [SIKKERHET, "BlockUntrustedRefererLinks", "true"],
  ["/org.openoffice.Office.Calc/Content/Update", "Link", "1"],
  [FORMELLASTING, "OOXMLRecalcMode", "1"],
  [FORMELLASTING, "ODFRecalcMode", "1"],
  ["/org.openoffice.Office.Common/Misc", "FirstRun", "false"],
] as const;

/** Importfilteret velges av Leiv. Regneark vises med Leivs tabellvisning og åpnes aldri i Calc. */
const IMPORTFILTER = new Map([
  [".pptx", "Impress MS PowerPoint 2007 XML"],
  [".ppt", "MS PowerPoint 97"],
  [".odp", "impress8"],
  [".docx", "Office Open XML Text"],
  [".doc", "MS Word 97"],
  [".odt", "writer8"],
  [".rtf", "Rich Text Format"],
]);

export function lagProfil(mappe: string): string {
  const bruker = path.join(mappe, "user");
  fs.mkdirSync(bruker, { recursive: true, mode: 0o700 });
  const fil = path.join(bruker, "registrymodifications.xcu");
  let finnes = "";
  try {
    finnes = fs.readFileSync(fil, "utf8");
  } catch {}
  const valg = PROFILVALG.map(([sti, navn, v]) => `<item oor:path="${sti}"><prop oor:name="${navn}" oor:op="fuse"><value>${v}</value></prop></item>`);
  if (!valg.every((innstilling) => finnes.includes(innstilling))) {
    fs.writeFileSync(
      fil,
      `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${valg.join("\n")}
</oor:items>
`,
      { mode: 0o600 },
    );
  }
  return mappe;
}

/**
 * Kjører `fn` med låsen på profilen. Køen sørger for én jobb om gangen i serveren, men en frittstående «leiv mcp» kan
 * også konvertere. Låsefilen holder pid-en, og en lås fra en prosess som ikke lever lenger, fjernes.
 */
async function medProfillas<T>(buffer: string, fn: () => Promise<T>, frist = TIDSGRENSE_SOFFICE_MS): Promise<T> {
  const las = path.join(buffer, "lo-profil.las");
  const slutt = Date.now() + frist;
  for (;;) {
    try {
      fs.writeFileSync(las, String(process.pid), { flag: "wx", mode: 0o600 });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(fs.readFileSync(las, "utf8").trim());
      let lever = Number.isInteger(pid) && pid > 0 && pid !== process.pid;
      if (lever) {
        try {
          process.kill(pid, 0);
        } catch (f) {
          lever = (f as NodeJS.ErrnoException).code === "EPERM";
        }
      }
      if (!lever) {
        fs.rmSync(las, { force: true });
        continue;
      }
      if (Date.now() > slutt) throw new Error("LibreOffice er opptatt i en annen Leiv-prosess.");
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(las, { force: true });
  }
}

/* ---------- Prosesser ---------- */

/** Prosessene som kjører nå (LibreOffice og rastrering), så `stoppAlleProsesser` kan drepe dem når serveren stopper. */
const aktive = new Set<() => void>();

export interface Kjorevalg {
  tidsgrenseMs: number;
  env?: NodeJS.ProcessEnv;
  /** Én linje fra stdout om gangen. */
  linje?: (l: string) => void;
}

/**
 * Kjører et program uten skall og uten vindu. På Mac og Linux får prosessen sin egen prosessgruppe, så tidsgrensen
 * dreper også barna (soffice starter soffice.bin). Avvises med første linje av feilen, eller «Det tok for lang tid.».
 */
export function kjorProsess(fil: string, args: string[], valg: Kjorevalg): Promise<void> {
  return new Promise((ok, feil) => {
    const gruppe = process.platform !== "win32";
    let p: ChildProcess;
    try {
      // LibreOffice leser dokumenter fra andre: uten nøklene til API-tilbyderne og egne modeller (`kommandomiljo`).
      p = spawn(fil, argumenterForProgram(fil, args), { env: nodeMiljo(valg.env ?? kommandomiljo()), windowsHide: true, detached: gruppe, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return feil(new Error((e as Error).message.split("\n")[0]));
    }
    let rest = "";
    let stderr = "";
    let tidsavbrudd = false;
    let ferdig = false;
    const drep = () => {
      try {
        if (gruppe && p.pid) process.kill(-p.pid, "SIGKILL");
        else if (process.platform === "win32" && p.pid) {
          // soffice.exe starter soffice.bin: hele treet må stoppes.
          const k = systemkall("taskkill");
          spawn(k.fil, ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", cwd: k.cwd, env: systemmiljo(process.env) }).on("error", () => p.kill("SIGKILL"));
        } else p.kill("SIGKILL");
      } catch {
        try {
          p.kill("SIGKILL");
        } catch {}
      }
    };
    const tidtaker = setTimeout(() => {
      tidsavbrudd = true;
      drep();
    }, valg.tidsgrenseMs);
    aktive.add(drep);
    const slutt = (e: Error | null) => {
      if (ferdig) return;
      ferdig = true;
      clearTimeout(tidtaker);
      aktive.delete(drep);
      if (rest.trim()) valg.linje?.(rest.trim());
      if (!e) return ok();
      feil(e);
    };
    p.stdout!.on("data", (d: Buffer) => {
      rest += d.toString("utf8");
      let i: number;
      while ((i = rest.indexOf("\n")) >= 0) {
        const l = rest.slice(0, i).trim();
        rest = rest.slice(i + 1);
        if (l) valg.linje?.(l);
      }
    });
    p.stderr!.on("data", (d: Buffer) => {
      if (stderr.length < 8000) stderr += d.toString("utf8");
    });
    p.on("error", (e) => slutt(new Error(e.message.split("\n")[0])));
    p.on("close", (kode, signal) => {
      if (tidsavbrudd) return slutt(new Error("Det tok for lang tid."));
      if (kode === 0) return slutt(null);
      const forste = stderr.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? (signal ? `Stoppet (${signal}).` : `Avsluttet med kode ${kode}.`);
      slutt(new Error(forste.slice(0, 300)));
    });
  });
}

/** Dreper alle prosessene som kjører (serveren stopper). */
export function stoppAlleProsesser(): void {
  for (const drep of aktive) drep();
  aktive.clear();
}

/* ---------- LibreOffice ---------- */

/** Starter 5 byte av en fil: «%PDF-» for en PDF. */
export function erPdf(fil: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(fil, "r");
    const hode = Buffer.alloc(5);
    fs.readSync(fd, hode, 0, 5, 0);
    return hode.toString("latin1") === "%PDF-";
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Fjerner feltkodene i en RTF-fil (`{\*\fldinst …}`) før LibreOffice leser den. RTF-leseren i LibreOffice henter selv
 * bildet i et INCLUDEPICTURE-felt, fra en hvilken som helst sti på disken, og bryr seg ikke om BlockUntrustedRefererLinks.
 * Det lagrede resultatet av feltet (`\fldrslt`) står igjen, så dokumentet ser ut som før: sidetall og lenker vises som
 * tekst. Alle feltkoder fjernes, ikke bare de farlige, fordi navnet på feltet kan skrives med \'hh-koder og deles opp.
 * Kontrollord sammenlignes uten hensyn til store og små bokstaver, og data etter `\binN` hoppes over.
 */
export function rensRtf(inn: Buffer): Buffer {
  const s = inn.toString("latin1");
  const fjern: [number, number][] = [];
  /** Startposisjonen til hver gruppe som er åpen. */
  const grupper: number[] = [];
  /** Dybden til gruppen med feltkoden som skal fjernes, eller 0. */
  let merket = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(s.slice(i, i + 48));
      if (!m) {
        // \\, \{, \}, \'hh og andre kontrolltegn: tegnet etter skråstreken er ikke en gruppe.
        i += 2;
        continue;
      }
      const ord = m[1]!.toLowerCase();
      if (ord === "bin" && m[2]) {
        i += m[0].length + Math.max(0, Number(m[2]));
        continue;
      }
      if (ord === "fldinst" && !merket) {
        // En feltkode rett i dokumentets rotgruppe (ødelagt fil): bare kontrollordet fjernes, så resten blir vanlig tekst.
        if (grupper.length > 1) merket = grupper.length;
        else fjern.push([i, i + m[0].length]);
      }
      i += m[0].length;
      continue;
    }
    if (c === "{") grupper.push(i);
    else if (c === "}") {
      const start = grupper.pop();
      if (merket && grupper.length + 1 === merket && start !== undefined) {
        fjern.push([start, i + 1]);
        merket = 0;
      }
    }
    i++;
  }
  // En gruppe som aldri lukkes, fjernes ut filen.
  if (merket) fjern.push([grupper[merket - 1]!, s.length]);
  if (!fjern.length) return inn;
  const deler: Buffer[] = [];
  let fra = 0;
  for (const [a, b] of fjern.sort((x, y) => x[0] - y[0])) {
    if (a < fra) continue;
    deler.push(inn.subarray(fra, a));
    fra = b;
  }
  deler.push(inn.subarray(fra));
  return Buffer.concat(deler);
}

/**
 * Gjør `inn` (en kopi i en jobbmappe) om til PDF med LibreOffice. PDF-en havner i samme mappe. Kaster en feil med
 * første linje fra LibreOffice, «Det tok for lang tid.» eller «LibreOffice ga ingen PDF.».
 */
export async function konverterTilPdf(inn: string, soffice: string, buffer = buffermappe(), tidsgrenseMs = TIDSGRENSE_SOFFICE_MS): Promise<string> {
  const jobb = path.dirname(inn);
  const endelse = path.extname(inn).toLowerCase();
  const filter = IMPORTFILTER.get(endelse);
  if (!filter) throw new Error("Denne filtypen kan ikke vises med LibreOffice.");
  if (endelse === ".rtf") fs.writeFileSync(inn, rensRtf(fs.readFileSync(inn)));
  fs.mkdirSync(buffer, { recursive: true, mode: 0o700 });
  await medProfillas(buffer, () => {
    const profil = lagProfil(path.join(buffer, "lo-profil"));
    return kjorProsess(
      soffice,
      [
        "--headless",
        "--norestore",
        "--nologo",
        "--nodefault",
        "--nolockcheck",
        `-env:UserInstallation=${pathToFileURL(profil).href}`,
        `--infilter=${filter}`,
        "--convert-to",
        "pdf",
        "--outdir",
        jobb,
        inn,
      ],
      { tidsgrenseMs },
    );
  });
  const pdf = path.join(jobb, `${path.basename(inn, path.extname(inn))}.pdf`);
  if (!fs.existsSync(pdf) || !erPdf(pdf)) throw new Error("LibreOffice ga ingen PDF.");
  return pdf;
}

/* ---------- Køen ---------- */

export class Kofeil extends Error {
  constructor() {
    super("Leiv lager mange forhåndsvisninger nå. Prøv igjen om litt.");
    this.name = "Kofeil";
  }
}

interface Kojobb {
  lyttere: Set<(data: unknown) => void>;
  promise: Promise<unknown>;
}

/** Én jobb om gangen, høyst `maks` i kø. Jobber med samme id deles. */
export class Ko {
  private hale: Promise<unknown> = Promise.resolve();
  private readonly jobber = new Map<string, Kojobb>();
  private stoppet = false;
  constructor(private readonly maks = MAKS_KO) {}

  /** Antall jobber i kø, også den som kjører. */
  get lengde(): number {
    return this.jobber.size;
  }

  /**
   * Legger jobben i kø, eller venter på jobben med samme id. `melding` sender fremdrift til alle som venter på jobben.
   * Kaster `Kofeil` når køen er full.
   */
  kjor<T>(id: string, jobb: (melding: (data: unknown) => void) => Promise<T>, lytter?: (data: unknown) => void): Promise<T> {
    const finnes = this.jobber.get(id);
    if (finnes) {
      if (lytter) finnes.lyttere.add(lytter);
      return finnes.promise as Promise<T>;
    }
    if (this.stoppet) return Promise.reject(new Error("Leiv stopper."));
    if (this.jobber.size >= this.maks) return Promise.reject(new Kofeil());
    const lyttere = new Set<(data: unknown) => void>(lytter ? [lytter] : []);
    const melding = (data: unknown) => {
      for (const l of lyttere) {
        try {
          l(data);
        } catch {}
      }
    };
    const kjor = () => (this.stoppet ? Promise.reject(new Error("Leiv stopper.")) : jobb(melding));
    const promise = this.hale.then(kjor, kjor).finally(() => this.jobber.delete(id));
    this.hale = promise.catch(() => {});
    this.jobber.set(id, { lyttere, promise });
    return promise;
  }

  stopp(): void {
    this.stoppet = true;
  }
}

/* ---------- Hurtigbufferen ---------- */

/** En ny importprofil skal aldri gjenbruke forhåndsvisninger laget med en eldre profil. */
export function buffernokkel(konverterer: "libreoffice" | "pdf", innholdshash: string): string {
  return crypto.createHash("sha256").update(`${konverterer === "libreoffice" ? 3 : 2}:${konverterer}:${innholdshash}`).digest("hex");
}

/** Merker en mappe i hurtigbufferen som brukt nå (oppryddingen fjerner de som er brukt lengst siden først). */
export function merkBrukt(mappe: string): void {
  const naa = new Date();
  try {
    fs.utimesSync(mappe, naa, naa);
  } catch {}
}

function storrelse(mappe: string): number {
  let sum = 0;
  try {
    for (const e of fs.readdirSync(mappe, { withFileTypes: true })) {
      if (e.isFile()) {
        try {
          sum += fs.statSync(path.join(mappe, e.name)).size;
        } catch {}
      }
    }
  } catch {}
  return sum;
}

/**
 * Rydder hurtigbufferen ned til `maks` byte: mappene som er brukt lengst siden, fjernes først. Jobbmapper som er eldre
 * enn en time (fra en jobb som ble avbrutt), fjernes også. Gir antallet mapper som ble fjernet.
 */
export function ryddBuffer(buffer = buffermappe(), maks = MAKS_BUFFER): number {
  let oppforinger: fs.Dirent[];
  try {
    oppforinger = fs.readdirSync(buffer, { withFileTypes: true });
  } catch {
    return 0;
  }
  let fjernet = 0;
  const mapper: { sti: string; tid: number; storrelse: number }[] = [];
  for (const e of oppforinger) {
    if (!e.isDirectory()) continue;
    const sti = path.join(buffer, e.name);
    let tid: number;
    try {
      tid = fs.statSync(sti).mtimeMs;
    } catch {
      continue;
    }
    if (e.name.startsWith("jobb-")) {
      if (Date.now() - tid > 3_600_000) {
        fs.rmSync(sti, { recursive: true, force: true });
        fjernet++;
      }
      continue;
    }
    if (BUFFERNOKKEL.test(e.name)) mapper.push({ sti, tid, storrelse: storrelse(sti) });
  }
  let sum = mapper.reduce((a, m) => a + m.storrelse, 0);
  for (const m of mapper.sort((a, b) => a.tid - b.tid)) {
    if (sum <= maks) break;
    // Det som er brukt de siste fem minuttene, kan være i bruk nå (en jobb eller en side som henter bildene).
    if (Date.now() - m.tid < 5 * 60_000) continue;
    fs.rmSync(m.sti, { recursive: true, force: true });
    sum -= m.storrelse;
    fjernet++;
  }
  return fjernet;
}
