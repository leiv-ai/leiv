/**
 * Automatisk oppstart av «leiv tjeneste» når brukeren logger inn, uten administratorrettigheter:
 * - macOS: LaunchAgent i ~/Library/LaunchAgents (launchctl bootstrap/bootout)
 * - Linux: systemd-brukertjeneste i ~/.config/systemd/user (systemctl --user)
 * - Windows: oppgave i Oppgaveplanlegging (Register-ScheduledTask, utløser for egen bruker),
 *   med oppstartsoppføring i registeret (HKCU\…\Run) som reserve
 *
 * Tjenesten startes med absolutt sti til node og til cli.js. Stien til node er den stabile: en Homebrew-sti som
 * /opt/homebrew/Cellar/node@22/22.23.4_2/bin/node blir /opt/homebrew/opt/node@22/bin/node, som overlever
 * «brew upgrade» (se stabilNodeSti). På macOS og Linux skrives PATH fra installasjonsøyeblikket inn i filen,
 * fordi launchd og systemd ellers ikke finner node, claude eller codex.
 * Alle systemkommandoer går gjennom en kjører som kan byttes ut (testene kjører ingen ekte kommandoer).
 *
 * I skrivebordsappen (LEIV_SKRIVEBORD=1) brukes i stedet appens egen påloggingsoppføring, «Leiv»
 * (app.setLoginItemSettings i app/main.ts, over IPC). Appen starter da uten vindu og kjører planlagte oppgaver.
 * En LaunchAgent med Electron-binæren ville startet en ny app i stedet for Node, og hett «Leiv» bare på macOS.
 *
 * Slås automatisk oppstart av fra arbeidsflaten som selve bakgrunnstjenesten serverer (den vanlige flyten, fordi
 * «leiv start» åpner tjenesten hvis den kjører), stoppes ikke tjenesten: Da ville prosessen som svarer på
 * forespørselen, blitt stoppet midt i svaret. Den kjører videre til brukeren logger ut, men starter ikke igjen.
 * «leiv autostart av» fra en terminal stopper den.
 */
import { nodeArgumenter, systemmiljo, uonsketNodeMiljo } from "../kjoretid/node.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PAKKEROT, skrivAtomisk } from "./stier.js";
import { lesForstePort } from "./portvalg.js";
import { iSkrivebordsapp, sporApp } from "./skrivebord/kanal.js";
import { system32, systemkall, windowsprogram } from "./systemprogram.js";

export type Autostartmetode = "launchagent" | "systemd" | "oppgaveplanlegger" | "run-nokkel" | "app";

export interface Kommandoresultat {
  /** Avslutningskode. 127 betyr at kommandoen ikke finnes. */
  kode: number;
  ut: string;
  feil: string;
}

export type Kommandokjorer = (kommando: string, argumenter: string[]) => Promise<Kommandoresultat>;

export interface AutostartValg {
  plattform?: NodeJS.Platform;
  /** Kjører systemkommandoer. Standard: execFile (uten skall). */
  kjor?: Kommandokjorer;
  /** Hjemmemappen. Standard: os.homedir(). */
  hjem?: string;
  /** Absolutt sti til node. Standard: process.execPath. */
  nodeSti?: string;
  /** Absolutt sti til cli.js. Standard: cli.js ved siden av denne modulen, ellers dist/cli.js i pakken. */
  cliSti?: string;
  /** Miljøet som fanges inn (PATH, XDG_CONFIG_HOME, LEIV_*). Standard: process.env. */
  miljo?: NodeJS.ProcessEnv;
  /** Bruker-id for launchctl. Standard: process.getuid(). */
  uid?: number;
  /** Denne prosessens pid. Standard: process.pid. */
  pid?: number;
  /** Om denne prosessen ble startet som «leiv tjeneste». Standard: ut fra process.argv. */
  erTjeneste?: boolean;
  /** Om påloggingsoppføringen til skrivebordsappen skal brukes. Standard: når serveren kjører i appen. */
  app?: boolean;
}

export interface Autostartstatus {
  plattform: NodeJS.Platform;
  stottet: boolean;
  /** Om automatisk oppstart er slått på. */
  pa: boolean;
  /** Om tjenesten kjører nå (null hvis det ikke kan sjekkes). */
  kjorer: boolean | null;
  metode: Autostartmetode | null;
  fil?: string;
  melding: string;
}

export interface Autostartresultat {
  ok: boolean;
  melding: string;
  metode?: Autostartmetode;
  fil?: string;
}

export const LAUNCHD_ETIKETT = "no.leiv.tjeneste";
export const SYSTEMD_ENHET = "leiv.service";
export const WINDOWS_OPPGAVE = { navn: "Leiv", mappe: "\\Leiv\\" };
const RUN_NOKKEL = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
/** Miljøvariabler som følger med inn i tjenesten (i tillegg til PATH). LEIV_PORT er kontrollert i slaPaAutostart. */
const LEIV_MILJO = ["LEIV_HJEM", "LEIV_TIDSSONE", "LEIV_PAKKEROT", "LEIV_PORT"];

/* ---------- Felles ---------- */

const standardKjorer: Kommandokjorer = (kommando, argumenter) =>
  new Promise((resolve) => {
    try {
      // Windows: powershell.exe og reg med full sti og fra System32 (src/systemprogram.ts).
      const k = systemkall(kommando);
      execFile(k.fil, argumenter, { env: systemmiljo(process.env), windowsHide: true, timeout: 30_000, encoding: "utf8", cwd: k.cwd }, (feil, ut, feilut) => {
        const kode = feil ? ((feil as NodeJS.ErrnoException).code === "ENOENT" ? 127 : typeof feil.code === "number" ? feil.code : 1) : 0;
        resolve({ kode, ut: String(ut ?? ""), feil: String(feilut ?? "") || (feil ? feil.message : "") });
      });
    } catch (e) {
      resolve({ kode: 127, ut: "", feil: e instanceof Error ? e.message : String(e) });
    }
  });

interface Oppsett {
  plattform: NodeJS.Platform;
  kjor: Kommandokjorer;
  hjem: string;
  node: string;
  cli: string;
  miljo: NodeJS.ProcessEnv;
  uid: number;
  pid: number;
  erTjeneste: boolean;
}

function standardCli(): string {
  try {
    const nabo = fileURLToPath(new URL("./cli.js", import.meta.url));
    if (fs.existsSync(nabo)) return nabo;
  } catch {}
  return path.join(PAKKEROT, "dist", "cli.js");
}

/**
 * Stien som absolutt for systemet tjenesten lages for (`stier`). En sti som alt er absolutt på denne maskinen (`vert`,
 * som C:\… på Windows), brukes som den er. Ellers ville den blitt lest som relativ og satt sammen med arbeidsmappen.
 */
export function absoluttSti(s: string, stier: typeof path.posix, vert: typeof path.posix = path): string {
  return stier.isAbsolute(s) || vert.isAbsolute(s) ? s : stier.resolve(s);
}

function oppsett(valg: AutostartValg): Oppsett {
  const plattform = valg.plattform ?? process.platform;
  const stier = plattform === "win32" ? path.win32 : path.posix;
  const absolutt = (s: string) => absoluttSti(s, stier);
  return {
    plattform,
    kjor: valg.kjor ?? standardKjorer,
    hjem: valg.hjem ?? os.homedir(),
    node: plattform === "win32" ? absolutt(valg.nodeSti ?? process.execPath) : stabilNodeSti(absolutt(valg.nodeSti ?? process.execPath), valg.miljo ?? process.env),
    cli: absolutt(valg.cliSti ?? standardCli()),
    miljo: valg.miljo ?? process.env,
    uid: valg.uid ?? process.getuid?.() ?? 0,
    pid: valg.pid ?? process.pid,
    erTjeneste: valg.erTjeneste ?? process.argv.slice(2).includes("tjeneste"),
  };
}

/** Mapper som hører til én bestemt versjon av Node (Homebrew Cellar, nvm, fnm, Volta, asdf). */
const VERSJONSBESTEMT = /\/Cellar\/[^/]+\/[^/]+\/|\/\.nvm\/versions\/|\/fnm\/node-versions\/|\/\.volta\/tools\/image\/|\/\.asdf\/installs\//;

/**
 * En sti til samme node som overlever en oppgradering. process.execPath er den ekte stien, og med Homebrew er den
 * versjonsbestemt (/opt/homebrew/Cellar/node@22/22.23.4_2/bin/node). Etter «brew upgrade node@22» finnes den ikke
 * lenger, og autostart slutter stille å virke. Rekkefølge:
 *  1. Homebrews faste lenke for formelen: <prefiks>/opt/<formel>/… (for eksempel /opt/homebrew/opt/node@22/bin/node)
 *  2. et «node» i PATH som ikke er versjonsbestemt og peker på samme fil (for eksempel /opt/homebrew/bin/node)
 *  3. stien slik den er
 * En kandidat brukes bare når den peker på samme fil som `node` nå.
 */
export function stabilNodeSti(
  node: string,
  miljo: NodeJS.ProcessEnv = process.env,
  fsx: { ekte: (sti: string) => string } = { ekte: (sti) => fs.realpathSync(sti) },
): string {
  if (!VERSJONSBESTEMT.test(node)) return node;
  let ekteNode: string;
  try {
    ekteNode = fsx.ekte(node);
  } catch {
    return node;
  }
  const samme = (kandidat: string) => {
    try {
      return fsx.ekte(kandidat) === ekteNode;
    } catch {
      return false;
    }
  };
  const brew = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/(.+)$/.exec(node);
  if (brew) {
    const opt = `${brew[1]}/opt/${brew[2]}/${brew[3]}`;
    if (samme(opt)) return opt;
  }
  for (const mappe of (miljo.PATH ?? "").split(":").filter((m) => m.startsWith("/"))) {
    const kandidat = path.posix.join(mappe, "node");
    if (!VERSJONSBESTEMT.test(kandidat) && samme(kandidat)) return kandidat;
  }
  return node;
}

/**
 * Om denne prosessen er bakgrunnstjenesten som automatisk oppstart styrer. Da må den ikke stoppes eller startes
 * på nytt mens den behandler forespørselen. På Linux og macOS sammenlignes pid-en med den tjenestestyreren
 * oppgir. Kan det ikke avgjøres, regnes en «leiv tjeneste»-prosess som tjenesten (tryggest).
 */
async function erDenneTjenesten(o: Oppsett): Promise<boolean> {
  if (!o.erTjeneste) return false;
  if (o.plattform === "linux") {
    const r = await o.kjor("systemctl", ["--user", "show", "--property=MainPID", "--value", SYSTEMD_ENHET]);
    const pid = Number(r.ut.trim());
    return r.kode !== 0 || !Number.isInteger(pid) ? true : pid === o.pid;
  }
  if (o.plattform === "darwin") {
    const r = await o.kjor("launchctl", ["print", `gui/${o.uid}/${LAUNCHD_ETIKETT}`]);
    if (r.kode !== 0) return false; // Ikke lastet: launchd kan ikke stoppe denne prosessen.
    const pid = /^\s*pid\s*=\s*(\d+)/m.exec(r.ut)?.[1];
    return pid ? Number(pid) === o.pid : false;
  }
  return true;
}

/** Meldingen når oppstarten slås av fra selve tjenesten, som får kjøre videre. */
const AV_KJORER_VIDERE =
  "Automatisk oppstart er slått av. Leiv kjører videre i bakgrunnen til du logger ut eller starter maskinen på nytt, men starter ikke av seg selv neste gang.";
const AV_ALLEREDE_STOPPET = "Automatisk oppstart var allerede slått av. Leiv i bakgrunnen er stoppet nå.";

/** Miljøet som skrives inn i tjenestefilen: PATH og Leivs egne variabler. */
function fangetMiljo(o: Oppsett): [string, string][] {
  const ut: [string, string][] = [];
  const sti = o.miljo.PATH ?? o.miljo.Path;
  if (sti) {
    // Mapper som npm/npx legger til midlertidig (node_modules/.bin, node-gyp-bin), hører ikke hjemme i tjenesten.
    const skilletegn = o.plattform === "win32" ? ";" : ":";
    const deler = sti.split(skilletegn).filter((d) => d && !/[\\/]node_modules[\\/]\.bin$|[\\/]node-gyp-bin$/.test(d));
    ut.push(["PATH", [...new Set(deler)].join(skilletegn)]);
  }
  for (const navn of LEIV_MILJO) {
    const verdi = o.miljo[navn];
    if (verdi) ut.push([navn, verdi]);
  }
  return ut;
}

/**
 * Leivs datamappe for tjenesten: LEIV_HJEM i miljøet som fanges inn, ellers ~/.leiv (samme regel som src/stier.ts).
 * Tjenesten startes der på Mac og Linux, ikke i hjemmemappen: programmer den starter uten egen mappe, arver den, og agenten
 * får ikke skrive der. Stien er for Mac og Linux, så den bygges med skråstrek uansett hvor filen lages.
 */
export function tjenestensDatamappe(o: { hjem: string; miljo: [string, string][] }): string {
  const hjem = o.miljo.find(([navn]) => navn === "LEIV_HJEM")?.[1];
  return hjem ? path.posix.resolve(hjem) : path.posix.join(o.hjem, ".leiv");
}

/** Lager datamappen (0700) før tjenesten slås på, ellers kan ikke launchd og systemd starte den der. */
function sikreTjenestemappe(o: Oppsett): void {
  try {
    fs.mkdirSync(tjenestensDatamappe({ hjem: o.hjem, miljo: fangetMiljo(o) }), { recursive: true, mode: 0o700 });
  } catch {}
}

const forsteLinje = (s: string) => s.trim().split(/\r?\n/).find(Boolean)?.slice(0, 300) ?? "";
const feiltekst = (r: Kommandoresultat) => forsteLinje(r.feil) || forsteLinje(r.ut) || `avslutningskode ${r.kode}`;

function sjekkCli(o: Oppsett): string | null {
  if (!fs.existsSync(o.cli)) return `Fant ikke Leiv-programmet (${o.cli}). Bygg Leiv først med «npm run bygg».`;
  return null;
}

const STOTTES_IKKE = (p: string) => `Automatisk oppstart støttes ikke på dette operativsystemet (${p}). Start Leiv med «leiv tjeneste» i stedet.`;

/* ---------- macOS ---------- */

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] as string);

function plistSti(o: Oppsett): string {
  return path.join(o.hjem, "Library", "LaunchAgents", `${LAUNCHD_ETIKETT}.plist`);
}

function tjenesteargumenter(cli: string, stil: typeof path.posix): string[] {
  const pakkerot = stil.dirname(stil.dirname(cli));
  return nodeArgumenter([cli, "tjeneste"], pakkerot, stil);
}

export function lagLaunchAgent(o: { node: string; cli: string; hjem: string; miljo: [string, string][] }): string {
  const logg = path.posix.join(o.hjem, "Library", "Logs", "Leiv");
  const streng = (s: string) => `<string>${xml(s)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  ${streng(LAUNCHD_ETIKETT)}
  <key>ProgramArguments</key>
  <array>
    ${streng(o.node)}
    ${tjenesteargumenter(o.cli, path.posix).map(streng).join("\n    ")}
  </array>
  <key>WorkingDirectory</key>
  ${streng(tjenestensDatamappe(o))}
  <key>EnvironmentVariables</key>
  <dict>
${o.miljo.map(([k, v]) => `    <key>${xml(k)}</key>\n    ${streng(v)}`).join("\n")}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>ProcessType</key>
  ${streng("Background")}
  <key>StandardOutPath</key>
  ${streng(path.posix.join(logg, "tjeneste.log"))}
  <key>StandardErrorPath</key>
  ${streng(path.posix.join(logg, "tjeneste.err.log"))}
</dict>
</plist>
`;
}

async function macPa(o: Oppsett): Promise<Autostartresultat> {
  const fil = plistSti(o);
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  fs.mkdirSync(path.join(o.hjem, "Library", "Logs", "Leiv"), { recursive: true });
  sikreTjenestemappe(o);
  fs.writeFileSync(fil, lagLaunchAgent({ node: o.node, cli: o.cli, hjem: o.hjem, miljo: fangetMiljo(o) }), { mode: 0o644 });
  const domene = `gui/${o.uid}`;
  if (await erDenneTjenesten(o)) {
    // Jobben er lastet og kjører som denne prosessen. bootout ville stoppet den midt i svaret.
    await o.kjor("launchctl", ["enable", `${domene}/${LAUNCHD_ETIKETT}`]);
    return { ok: true, metode: "launchagent", fil, melding: "Leiv starter nå automatisk i bakgrunnen når du logger inn på Macen." };
  }
  // bootstrap feiler hvis jobben allerede er lastet, så last den ut først (feil her er greit).
  await o.kjor("launchctl", ["bootout", `${domene}/${LAUNCHD_ETIKETT}`]);
  await o.kjor("launchctl", ["enable", `${domene}/${LAUNCHD_ETIKETT}`]);
  const r = await o.kjor("launchctl", ["bootstrap", domene, fil]);
  if (r.kode !== 0) {
    return {
      ok: false,
      metode: "launchagent",
      fil,
      melding: `Filen er lagret, men macOS ville ikke starte tjenesten (${feiltekst(r)}). Sjekk at Leiv er tillatt under Systeminnstillinger > Generelt > Påloggingsobjekter.`,
    };
  }
  return {
    ok: true,
    metode: "launchagent",
    fil,
    melding:
      "Leiv starter nå automatisk i bakgrunnen når du logger inn på Macen. Planlagte oppgaver kjører når maskinen er våken. " +
      "macOS kan vise et varsel om at et bakgrunnsobjekt er lagt til. Du kan slå det av og på igjen under Systeminnstillinger > Generelt > Påloggingsobjekter.",
  };
}

async function macAv(o: Oppsett): Promise<Autostartresultat> {
  const fil = plistSti(o);
  const fantes = fs.existsSync(fil);
  if (await erDenneTjenesten(o)) {
    // Uten plist lastes ikke jobben ved neste innlogging. Denne prosessen får avslutte selv.
    fs.rmSync(fil, { force: true });
    return { ok: true, metode: "launchagent", fil, melding: fantes ? AV_KJORER_VIDERE : "Automatisk oppstart var ikke slått på." };
  }
  // bootout også uten plist: oppstarten kan ha blitt slått av fra tjenesten, som da fortsatt kjører.
  const ut = await o.kjor("launchctl", ["bootout", `gui/${o.uid}/${LAUNCHD_ETIKETT}`]);
  fs.rmSync(fil, { force: true });
  const melding = fantes ? "Automatisk oppstart er slått av." : ut.kode === 0 ? AV_ALLEREDE_STOPPET : "Automatisk oppstart var ikke slått på.";
  return { ok: true, metode: "launchagent", fil, melding };
}

async function macStatus(o: Oppsett): Promise<Autostartstatus> {
  const fil = plistSti(o);
  const base = { plattform: o.plattform, stottet: true, metode: "launchagent" as const, fil };
  if (!fs.existsSync(fil)) return { ...base, pa: false, kjorer: false, metode: null, melding: "Automatisk oppstart er av." };
  const r = await o.kjor("launchctl", ["print", `gui/${o.uid}/${LAUNCHD_ETIKETT}`]);
  if (r.kode !== 0) {
    return {
      ...base,
      pa: false,
      kjorer: false,
      melding: "Filen for automatisk oppstart finnes, men tjenesten er ikke lastet. Den kan være slått av under Systeminnstillinger > Generelt > Påloggingsobjekter. Slå automatisk oppstart på igjen for å laste den.",
    };
  }
  const kjorer = /state\s*=\s*running/.test(r.ut);
  return { ...base, pa: true, kjorer, melding: kjorer ? "Automatisk oppstart er på, og Leiv kjører i bakgrunnen." : "Automatisk oppstart er på, men Leiv kjører ikke i bakgrunnen akkurat nå." };
}

/* ---------- Linux (systemd --user) ---------- */

function enhetSti(o: Oppsett): string {
  const konfig = o.miljo.XDG_CONFIG_HOME && path.isAbsolute(o.miljo.XDG_CONFIG_HOME) ? o.miljo.XDG_CONFIG_HOME : path.join(o.hjem, ".config");
  return path.join(konfig, "systemd", "user", SYSTEMD_ENHET);
}

/** Et argument i ExecStart=: i anførselstegn, med %-spesifikatorer og $-variabler escapet. */
const systemdArgument = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`;
/** En verdi i Environment=: i anførselstegn, med %-spesifikatorer escapet. */
const systemdMiljo = (k: string, v: string) => `"${`${k}=${v}`.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%")}"`;

export function lagSystemdEnhet(o: { node: string; cli: string; miljo: [string, string][] }): string {
  // %h er hjemmemappen. En egen LEIV_HJEM skrives med %-spesifikatorene escapet.
  const hjem = o.miljo.find(([navn]) => navn === "LEIV_HJEM")?.[1];
  const mappe = hjem ? path.posix.resolve(hjem).replace(/%/g, "%%") : "%h/.leiv";
  return `[Unit]
Description=Leiv – planlagte oppgaver i bakgrunnen
After=network-online.target

[Service]
Type=simple
ExecStart=${[o.node, ...tjenesteargumenter(o.cli, path.posix)].map(systemdArgument).join(" ")}
WorkingDirectory=${mappe}
${o.miljo.map(([k, v]) => `Environment=${systemdMiljo(k, v)}`).join("\n")}
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
`;
}

const INGEN_SYSTEMD =
  "Fant ikke systemd for brukeren din (vanlig i WSL og containere). Start Leiv i bakgrunnen med «leiv tjeneste», for eksempel fra oppstartsprogrammene i skrivebordsmiljøet ditt.";

async function linuxPa(o: Oppsett): Promise<Autostartresultat> {
  const fil = enhetSti(o);
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  sikreTjenestemappe(o);
  fs.writeFileSync(fil, lagSystemdEnhet({ node: o.node, cli: o.cli, miljo: fangetMiljo(o) }), { mode: 0o644 });
  const last = await o.kjor("systemctl", ["--user", "daemon-reload"]);
  if (last.kode !== 0) {
    fs.rmSync(fil, { force: true });
    return { ok: false, metode: "systemd", melding: last.kode === 127 ? INGEN_SYSTEMD : `${INGEN_SYSTEMD} (${feiltekst(last)})` };
  }
  const r = await o.kjor("systemctl", ["--user", "enable", "--now", SYSTEMD_ENHET]);
  if (r.kode !== 0) {
    return { ok: false, metode: "systemd", fil, melding: `Tjenesten er lagret, men systemd ville ikke starte den (${feiltekst(r)}).` };
  }
  return {
    ok: true,
    metode: "systemd",
    fil,
    melding:
      "Leiv starter nå automatisk i bakgrunnen når du logger inn (systemd-brukertjenesten leiv.service). Planlagte oppgaver kjører når maskinen er våken. " +
      "Skal oppgavene kjøre også når du ikke er logget inn, kan du kjøre «loginctl enable-linger».",
  };
}

async function linuxAv(o: Oppsett): Promise<Autostartresultat> {
  const fil = enhetSti(o);
  const fantes = fs.existsSync(fil);
  const denne = await erDenneTjenesten(o);
  let stoppet = false;
  if (fantes) {
    // Fra selve tjenesten: bare slå av oppstarten (uten --now, som ville stoppet denne prosessen midt i svaret).
    await o.kjor("systemctl", ["--user", "disable", ...(denne ? [] : ["--now"]), SYSTEMD_ENHET]);
  } else if (!denne) {
    // Oppstarten kan ha blitt slått av fra tjenesten, som da fortsatt kjører.
    const aktiv = await o.kjor("systemctl", ["--user", "is-active", SYSTEMD_ENHET]);
    if (aktiv.kode === 0 && /^active/m.test(aktiv.ut.trim())) {
      stoppet = (await o.kjor("systemctl", ["--user", "stop", SYSTEMD_ENHET])).kode === 0;
    }
  }
  fs.rmSync(fil, { force: true });
  if (fantes) await o.kjor("systemctl", ["--user", "daemon-reload"]);
  const melding = fantes ? (denne ? AV_KJORER_VIDERE : "Automatisk oppstart er slått av.") : stoppet ? AV_ALLEREDE_STOPPET : "Automatisk oppstart var ikke slått på.";
  return { ok: true, metode: "systemd", fil, melding };
}

async function linuxStatus(o: Oppsett): Promise<Autostartstatus> {
  const fil = enhetSti(o);
  const base = { plattform: o.plattform, stottet: true, metode: "systemd" as const, fil };
  if (!fs.existsSync(fil)) return { ...base, pa: false, kjorer: false, metode: null, melding: "Automatisk oppstart er av." };
  const [pa, aktiv] = await Promise.all([
    o.kjor("systemctl", ["--user", "is-enabled", SYSTEMD_ENHET]),
    o.kjor("systemctl", ["--user", "is-active", SYSTEMD_ENHET]),
  ]);
  if (pa.kode === 127) return { ...base, pa: false, kjorer: null, melding: INGEN_SYSTEMD };
  const erPa = pa.kode === 0 && /enabled/.test(pa.ut);
  const kjorer = aktiv.kode === 0 && /^active/m.test(aktiv.ut.trim());
  return {
    ...base,
    pa: erPa,
    kjorer,
    melding: !erPa
      ? "Tjenestefilen finnes, men automatisk oppstart er slått av i systemd."
      : kjorer
        ? "Automatisk oppstart er på, og Leiv kjører i bakgrunnen."
        : "Automatisk oppstart er på, men Leiv kjører ikke i bakgrunnen akkurat nå.",
  };
}

/* ---------- Windows ---------- */

const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;
const kodet = (skript: string) => Buffer.from(skript, "utf16le").toString("base64");
const powershell = (o: Oppsett, skript: string) =>
  o.kjor("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", kodet(skript)]);

function tjenestestartWindows(o: { node: string; cli: string }): string {
  const args = [o.node, ...tjenesteargumenter(o.cli, path.win32)];
  const vask = `Get-ChildItem Env: | Where-Object { $_.Name -match ${ps(uonsketNodeMiljo.source)} } | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }`;
  return `${vask}\n& ${args.map(ps).join(" ")}\nexit $LASTEXITCODE`;
}

function registreringsfil(o: Oppsett): string {
  return path.join(o.miljo.LEIV_HJEM || path.join(o.hjem, ".leiv"), "autostart.ps1");
}

/**
 * Skriptet som registrerer oppgaven. Handlingen starter node via en skjult PowerShell, slik at det ikke
 * vises et konsollvindu. Utløseren angir brukeren selv (ellers får vanlige brukere «ingen tilgang»).
 * PATH fanges ikke her: en oppgave med LogonType Interactive får brukerens vanlige miljø ved innlogging.
 * Arbeidsmappen er System32, som for serveren i skrivebordsappen (app/main.ts), ikke hjemmemappen.
 */
export function windowsRegistreringsskript(o: { node: string; cli: string; hjem: string; start?: boolean; port?: number }): string {
  // LEIV_PORT settes i oppgaven, så den følger med også når den bare var satt i terminalen da oppstarten ble slått på.
  const port = o.port === undefined ? "" : `$env:LEIV_PORT = ${ps(String(o.port))}\n`;
  const start = port + tjenestestartWindows(o);
  const argumenter = `-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand ${kodet(start)}`;
  return [
    "$ErrorActionPreference = 'Stop'",
    '$bruker = "$env:USERDOMAIN\\$env:USERNAME"',
    `$a = New-ScheduledTaskAction -Execute ${ps(windowsprogram("powershell.exe"))} -Argument ${ps(argumenter)} -WorkingDirectory ${ps(system32())}`,
    "$t = New-ScheduledTaskTrigger -AtLogOn -User $bruker",
    "$p = New-ScheduledTaskPrincipal -UserId $bruker -LogonType Interactive -RunLevel Limited",
    "$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)",
    `Register-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)} -Action $a -Trigger $t -Principal $p -Settings $s -Force | Out-Null`,
    ...(o.start === false ? [] : [`Start-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)}`]),
  ].join("\n");
}

const WINDOWS_STATUS = [
  `$t = Get-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)} -ErrorAction SilentlyContinue`,
  "if ($t) { 'oppgave:' + $t.State } else { 'oppgave:ingen' }",
  "$r = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Leiv' -ErrorAction SilentlyContinue",
  "if ($r) { 'run:ja' } else { 'run:nei' }",
].join("\n");

/**
 * Fra selve tjenesten: Oppgaven deaktiveres i stedet for å stoppes og fjernes. Deaktivering stopper ikke en
 * kjørende forekomst, men hindrer at den starter ved neste innlogging.
 */
const WINDOWS_DEAKTIVER = [
  `Disable-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)} -ErrorAction SilentlyContinue | Out-Null`,
  "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Leiv' -ErrorAction SilentlyContinue",
].join("\n");

const WINDOWS_FJERN = [
  `Stop-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)} -ErrorAction SilentlyContinue`,
  `Unregister-ScheduledTask -TaskName ${ps(WINDOWS_OPPGAVE.navn)} -TaskPath ${ps(WINDOWS_OPPGAVE.mappe)} -Confirm:$false -ErrorAction SilentlyContinue`,
  "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Leiv' -ErrorAction SilentlyContinue",
].join("\n");

async function windowsPa(o: Oppsett): Promise<Autostartresultat> {
  // Fra selve tjenesten: registrer oppgaven, men ikke start den (den kjører allerede som denne prosessen).
  const start = !(await erDenneTjenesten(o));
  const valgt = lesForstePort(undefined, o.miljo.LEIV_PORT);
  const port = valgt.kilde ? valgt.port : undefined;
  const r = await powershell(o, windowsRegistreringsskript({ node: o.node, cli: o.cli, hjem: o.hjem, start, port }));
  if (r.kode === 0) {
    return {
      ok: true,
      metode: "oppgaveplanlegger",
      melding: "Leiv starter nå automatisk i bakgrunnen når du logger inn på Windows (oppgaven «Leiv» i Oppgaveplanlegging). Planlagte oppgaver kjører når maskinen er våken.",
    };
  }
  // Windows begrenser lengden på en oppstartsoppføring. Argumentene ligger i Leivs egen datamappe.
  const fil = registreringsfil(o);
  const verdi = `"${windowsprogram("powershell.exe")}" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${fil}"`;
  if (verdi.length > 260) {
    return { ok: false, melding: `Kunne ikke lage oppgaven i Oppgaveplanlegging (${feiltekst(r)}), og stien til Leiv er for lang for oppstartsoppføringen i registeret.` };
  }
  fs.mkdirSync(path.dirname(fil), { recursive: true, mode: 0o700 });
  skrivAtomisk(fil, "\ufeff" + tjenestestartWindows(o), 0o600);
  const reg = await o.kjor("reg", ["add", RUN_NOKKEL, "/v", "Leiv", "/t", "REG_SZ", "/d", verdi, "/f"]);
  if (reg.kode !== 0) {
    return { ok: false, melding: `Kunne ikke slå på automatisk oppstart. Oppgaveplanlegging: ${feiltekst(r)}. Registeret: ${feiltekst(reg)}.` };
  }
  return {
    ok: true,
    metode: "run-nokkel",
    melding:
      "Leiv starter nå automatisk når du logger inn på Windows (oppstartsoppføring i registeret, fordi Oppgaveplanlegging ikke var tilgjengelig). " +
      "Da kan det vises et terminalvindu for Leiv. La det stå åpent hvis planlagte oppgaver skal kjøre.",
  };
}

async function windowsAv(o: Oppsett): Promise<Autostartresultat> {
  const for_ = await windowsStatus(o);
  const denne = await erDenneTjenesten(o);
  const r = await powershell(o, denne ? WINDOWS_DEAKTIVER : WINDOWS_FJERN);
  if (r.kode !== 0) await o.kjor("reg", ["delete", RUN_NOKKEL, "/v", "Leiv", "/f"]);
  if (for_.metode === "run-nokkel") {
    const fil = registreringsfil(o);
    try {
      if (fs.lstatSync(fil).isFile() && fs.readFileSync(fil, "utf8") === "\ufeff" + tjenestestartWindows(o)) fs.unlinkSync(fil);
    } catch (feil) { if ((feil as NodeJS.ErrnoException).code !== "ENOENT") throw feil; }
  }
  if (!for_.metode) return { ok: true, melding: "Automatisk oppstart var ikke slått på." };
  return { ok: true, melding: denne && for_.pa && for_.metode === "oppgaveplanlegger" ? AV_KJORER_VIDERE : "Automatisk oppstart er slått av." };
}

async function windowsStatus(o: Oppsett): Promise<Autostartstatus> {
  const r = await powershell(o, WINDOWS_STATUS);
  const base = { plattform: o.plattform, stottet: true };
  if (r.kode !== 0) return { ...base, pa: false, kjorer: null, metode: null, melding: `Kunne ikke sjekke automatisk oppstart (${feiltekst(r)}).` };
  const tilstand = /oppgave:(\S+)/.exec(r.ut)?.[1] ?? "ingen";
  const run = /run:ja/.test(r.ut);
  if (tilstand !== "ingen") {
    if (tilstand === "Disabled") {
      return { ...base, pa: false, kjorer: false, metode: "oppgaveplanlegger", melding: "Oppgaven «Leiv» finnes, men er deaktivert i Oppgaveplanlegging." };
    }
    const kjorer = tilstand === "Running";
    return {
      ...base,
      pa: true,
      kjorer,
      metode: "oppgaveplanlegger",
      melding: kjorer ? "Automatisk oppstart er på, og Leiv kjører i bakgrunnen." : "Automatisk oppstart er på, men Leiv kjører ikke i bakgrunnen akkurat nå.",
    };
  }
  if (run) return { ...base, pa: true, kjorer: null, metode: "run-nokkel", melding: "Automatisk oppstart er på (oppstartsoppføring i registeret)." };
  return { ...base, pa: false, kjorer: false, metode: null, melding: "Automatisk oppstart er av." };
}

/* ---------- Skrivebordsappen (påloggingsoppføringen «Leiv») ---------- */

const brukApp = (valg: AutostartValg) => valg.app ?? iSkrivebordsapp();

async function appAutostart(handling: "pa" | "av" | "status", plattform: NodeJS.Platform): Promise<Autostartstatus> {
  const svar = await sporApp((id) => ({ type: "autostart", id, handling }), "autostart-svar", 5_000);
  const base = { plattform, metode: "app" as const };
  if (!svar) return { ...base, stottet: true, pa: false, kjorer: null, melding: "Fikk ikke svar fra Leiv-appen om automatisk oppstart. Prøv igjen." };
  if (!svar.stottet) return { ...base, stottet: false, pa: false, kjorer: null, melding: "Automatisk oppstart av appen støttes ikke på dette operativsystemet." };
  if (svar.feil) return { ...base, stottet: true, pa: svar.pa, kjorer: true, melding: `Kunne ikke endre automatisk oppstart: ${svar.feil}` };
  const sted = plattform === "darwin" ? "Systeminnstillinger › Generelt › Påloggingsobjekter" : "Oppgavebehandling › Oppstartsapper";
  return {
    ...base,
    stottet: true,
    pa: svar.pa,
    kjorer: true,
    melding: [
      svar.pa
        ? `Leiv åpnes uten vindu når du logger inn, så planlagte oppgaver kjører. Oppføringen heter «Leiv» under ${sted}.`
        : "Automatisk oppstart er av.",
      svar.merknad,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/* ---------- Offentlig API ---------- */

/** Om automatisk oppstart er slått på, og om tjenesten kjører. */
export async function autostartStatus(valg: AutostartValg = {}): Promise<Autostartstatus> {
  const o = oppsett(valg);
  if (brukApp(valg)) return appAutostart("status", o.plattform);
  try {
    if (o.plattform === "darwin") return await macStatus(o);
    if (o.plattform === "linux") return await linuxStatus(o);
    if (o.plattform === "win32") return await windowsStatus(o);
  } catch (e) {
    return { plattform: o.plattform, stottet: true, pa: false, kjorer: null, metode: null, melding: `Kunne ikke sjekke automatisk oppstart: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { plattform: o.plattform, stottet: false, pa: false, kjorer: null, metode: null, melding: STOTTES_IKKE(o.plattform) };
}

/** Slår på automatisk oppstart av «leiv tjeneste» ved innlogging, og starter tjenesten nå. */
export async function slaPaAutostart(valg: AutostartValg = {}): Promise<Autostartresultat> {
  const o = oppsett(valg);
  if (brukApp(valg)) {
    const s = await appAutostart("pa", o.plattform);
    return { ok: s.stottet && s.pa, melding: s.melding, metode: "app" };
  }
  if (!["darwin", "linux", "win32"].includes(o.plattform)) return { ok: false, melding: STOTTES_IKKE(o.plattform) };
  const mangler = sjekkCli(o);
  if (mangler) return { ok: false, melding: mangler };
  try {
    // LEIV_PORT følger med inn i tjenesten. En ugyldig verdi stoppes her, før den havner i tjenestefilen.
    lesForstePort(undefined, o.miljo.LEIV_PORT);
  } catch (e) {
    return { ok: false, melding: `Kunne ikke slå på automatisk oppstart: ${e instanceof Error ? e.message : String(e)}` };
  }
  try {
    if (o.plattform === "darwin") return await macPa(o);
    if (o.plattform === "linux") return await linuxPa(o);
    return await windowsPa(o);
  } catch (e) {
    return { ok: false, melding: `Kunne ikke slå på automatisk oppstart: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Slår av automatisk oppstart og stopper tjenesten. Kalles det fra selve tjenesten (f.eks. fra arbeidsflaten den
 * serverer), stoppes den ikke: Den kjører videre til brukeren logger ut, og meldingen sier det.
 */
export async function slaAvAutostart(valg: AutostartValg = {}): Promise<Autostartresultat> {
  const o = oppsett(valg);
  if (brukApp(valg)) {
    const s = await appAutostart("av", o.plattform);
    return { ok: s.stottet && !s.pa, melding: s.melding, metode: "app" };
  }
  try {
    if (o.plattform === "darwin") return await macAv(o);
    if (o.plattform === "linux") return await linuxAv(o);
    if (o.plattform === "win32") return await windowsAv(o);
  } catch (e) {
    return { ok: false, melding: `Kunne ikke slå av automatisk oppstart: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: false, melding: STOTTES_IKKE(o.plattform) };
}
