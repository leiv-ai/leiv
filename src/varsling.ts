/**
 * Skrivebordsvarsler fra Leiv (planlagte oppgaver og «Send testvarsel»).
 *
 * Tre veier, i denne rekkefølgen:
 *  1. I skrivebordsappen går varselet til hovedprosessen over IPC ({ type: "varsel" }, src/skrivebord/protokoll.ts),
 *     som viser det med Electrons Notification. Da kommer det fra «Leiv», og macOS og Windows spør om tillatelse for
 *     Leiv. (osascript fra en prosess uten eget appnavn gir exit 0 på nyere macOS, men varselet kommer aldri fram.)
 *  2. Ellers systemets egne verktøy uten avhengigheter: osascript (macOS), notify-send eller gdbus (Linux) og
 *     Windows PowerShell 5.1 med WinRT-toast (Windows).
 *  3. Alltid i tillegg: hendelsen { type: "varsel" } på GET /api/hendelser. Arbeidsflaten viser den som en melding
 *     og, utenfor appen, med nettleserens Notification API (ui/src/varsler.ts).
 *
 * Teksten sendes alltid som egne argumenter til execFile, aldri gjennom et skall. På Windows går skriptet
 * som -EncodedCommand (UTF-16LE, base64), og teksten escapes for både XML og PowerShell.
 * Varsler er «beste forsøk»: feiler noe, gir varsle() bare false.
 */
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { systemmiljo } from "../kjoretid/node.mjs";
import type { Rute } from "./rutekontekst.js";
import { iSkrivebordsapp, sporApp } from "./skrivebord/kanal.js";
import { systemkall } from "./systemprogram.js";

export interface Varselkommando {
  kommando: string;
  argumenter: string[];
}

/** Kjører én kommando. Avviser ved feil eller tidsavbrudd. Kan byttes ut i tester. */
export type Varselkjorer = (kommando: string, argumenter: string[]) => Promise<void>;

const standardKjorer: Varselkjorer = (kommando, argumenter) =>
  new Promise((resolve, reject) => {
    try {
      // Windows: powershell.exe med full sti og fra System32 (src/systemprogram.ts).
      const k = systemkall(kommando);
      execFile(k.fil, argumenter, { windowsHide: true, timeout: 15_000, cwd: k.cwd, env: systemmiljo(process.env) }, (feil) => (feil ? reject(feil) : resolve()));
    } catch (e) {
      reject(e);
    }
  });

const MAKS_TITTEL = 100;
const MAKS_TEKST = 300;

/** Fjerner kontrolltegn, slår sammen mellomrom og korter ned. Tekst som starter med «-» kan ikke leses som et flagg. */
function rens(s: string, maks: number): string {
  let r = String(s ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (r.length > maks) r = `${r.slice(0, maks - 1).trimEnd()}…`;
  return r.startsWith("-") ? `​${r}` : r;
}

/**
 * PowerShell regner også ‘ ’ ‚ ‛ som enkeltfnutter. I XML-en blir de tallreferanser, så ingen fnutt av noe slag står i
 * teksten, og `psEscape` dobler alle fem i strengen skriptet bygger.
 */
const xmlEscape = (s: string) =>
  s.replace(/[<>&'"\u2018\u2019\u201a\u201b]/g, (c) =>
    c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === "&" ? "&amp;" : c === "'" ? "&apos;" : c === '"' ? "&quot;" : `&#x${c.charCodeAt(0).toString(16)};`,
  );
const psEscape = (s: string) => s.replace(/['\u2018\u2019\u201a\u201b]/g, (c) => c + c);
/** GVariant-tekst for en streng (gdbus tolker hvert argument som GVariant). */
const gvariantStreng = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** AUMID for Windows PowerShell, som har en snarvei i Start-menyen og derfor kan vise toast-varsler. */
const POWERSHELL_AUMID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

export function windowsToastSkript(tittel: string, tekst: string): string {
  const xml = `<toast><visual><binding template="ToastGeneric"><text>${xmlEscape(tittel)}</text><text>${xmlEscape(tekst)}</text></binding></visual></toast>`;
  return [
    "$ErrorActionPreference = 'Stop'",
    "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null",
    "[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null",
    "$xml = New-Object Windows.Data.Xml.Dom.XmlDocument",
    `$xml.LoadXml('${psEscape(xml)}')`,
    "$toast = New-Object Windows.UI.Notifications.ToastNotification $xml",
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${psEscape(POWERSHELL_AUMID)}').Show($toast)`,
  ].join("\n");
}

/** Kommandoene som prøves i rekkefølge for plattformen. Tom liste hvis plattformen ikke støttes. */
export function varselkommandoer(tittel: string, tekst: string, plattform: NodeJS.Platform = process.platform): Varselkommando[] {
  const t = rens(tittel, MAKS_TITTEL) || "Leiv";
  const x = rens(tekst, MAKS_TEKST);
  if (plattform === "darwin") {
    return [
      {
        kommando: "osascript",
        argumenter: ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", t, x],
      },
    ];
  }
  if (plattform === "win32") {
    const kodet = Buffer.from(windowsToastSkript(t, x), "utf16le").toString("base64");
    // Windows PowerShell 5.1 (powershell.exe), ikke pwsh 7: WinRT-lasting med ContentType = WindowsRuntime virker bare der.
    return [{ kommando: "powershell.exe", argumenter: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", kodet] }];
  }
  if (plattform === "linux" || plattform === "freebsd" || plattform === "openbsd") {
    return [
      { kommando: "notify-send", argumenter: ["--app-name=Leiv", t, x] },
      {
        kommando: "gdbus",
        argumenter: [
          "call", "--session",
          "--dest", "org.freedesktop.Notifications",
          "--object-path", "/org/freedesktop/Notifications",
          "--method", "org.freedesktop.Notifications.Notify",
          gvariantStreng("Leiv"), "0", gvariantStreng(""), gvariantStreng(t), gvariantStreng(x), "[]", "{}", "-1",
        ],
      },
    ];
  }
  return [];
}

/**
 * Hvordan det gikk med skrivebordsvarselet:
 * - «levert»: vist av appen eller av systemet (notify-send, Windows-toast)
 * - «usikkert»: osascript sa ja, men macOS sier ikke fra om varselet faktisk vises
 * - «ikke-levert»: ingen vei virket
 */
export type Systemvarsel = "levert" | "usikkert" | "ikke-levert";

export interface Varslingsresultat {
  /** «app» i skrivebordsappen, ellers «system». */
  kanal: "app" | "system";
  systemvarsel: Systemvarsel;
  /** Kort grunn når varselet ikke ble levert (fra appen eller kommandoen). */
  grunn?: string;
}

/** Hendelsen arbeidsflaten får på GET /api/hendelser. */
export interface Varselhendelse {
  type: "varsel";
  id: string;
  tittel: string;
  tekst: string;
  tid: string;
  kanal: Varslingsresultat["kanal"];
  systemvarsel: Systemvarsel;
  test?: boolean;
}

export interface Varselvalg {
  plattform?: NodeJS.Platform;
  kjor?: Varselkjorer;
  /** Om varselet skal gå til skrivebordsappen. Standard: når serveren kjører i appen. */
  app?: boolean;
  /** Merker hendelsen som et testvarsel. */
  test?: boolean;
}

/** sendHendelse fra serverne som har montert varselruten (se monterVarsling). Varsler kringkastes til alle. */
const arbeidsflater = new Set<(data: unknown) => void>();

function kringkast(h: Varselhendelse): void {
  for (const send of arbeidsflater) {
    try {
      send(h);
    } catch {}
  }
}

async function systemvarsel(tittel: string, tekst: string, valg: Varselvalg): Promise<{ systemvarsel: Systemvarsel; grunn?: string }> {
  const kjor = valg.kjor ?? standardKjorer;
  const plattform = valg.plattform ?? process.platform;
  let grunn: string | undefined;
  for (const k of varselkommandoer(tittel, tekst, plattform)) {
    try {
      await kjor(k.kommando, k.argumenter);
      return { systemvarsel: plattform === "darwin" ? "usikkert" : "levert" };
    } catch (e) {
      grunn = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200);
    }
  }
  return { systemvarsel: "ikke-levert", grunn: grunn ?? "Ingen varselkommando for dette operativsystemet." };
}

/**
 * Sender et varsel: til appen eller systemet, og alltid til arbeidsflaten. Kaster aldri en feil.
 * På Linux må `notify-send` (libnotify-bin) eller `gdbus` finnes, og en varseltjeneste må kjøre.
 */
export async function sendVarsel(tittel: string, tekst: string, valg: Varselvalg = {}): Promise<Varslingsresultat> {
  const t = rens(tittel, MAKS_TITTEL) || "Leiv";
  const x = rens(tekst, MAKS_TEKST);
  let resultat: Varslingsresultat;
  if (valg.app ?? iSkrivebordsapp()) {
    const svar = await sporApp((id) => ({ type: "varsel", id, tittel: t, tekst: x }), "varsel-levert", 5_000);
    resultat = svar
      ? { kanal: "app", systemvarsel: svar.levert ? "levert" : "ikke-levert", ...(svar.grunn ? { grunn: svar.grunn.slice(0, 200) } : {}) }
      : { kanal: "app", systemvarsel: "ikke-levert", grunn: "Appen svarte ikke." };
  } else {
    resultat = { kanal: "system", ...(await systemvarsel(t, x, valg)) };
  }
  // Testvarselet sier i arbeidsflaten at varsler kommer fram bare når systemet faktisk viste det.
  const iArbeidsflaten = valg.test && resultat.systemvarsel === "levert" ? rens(`${x} ${TESTVARSEL.levert}`, MAKS_TEKST) : x;
  kringkast({
    type: "varsel",
    id: crypto.randomUUID(),
    tittel: t,
    tekst: iArbeidsflaten,
    tid: new Date().toISOString(),
    kanal: resultat.kanal,
    systemvarsel: resultat.systemvarsel,
    ...(valg.test ? { test: true } : {}),
  });
  return resultat;
}

/**
 * Viser et skrivebordsvarsel. Gir true hvis det ble levert (eller osascript sa ja), ellers false (aldri en feil).
 * Planleggeren bruker denne (src/server.ts).
 */
export async function varsle(tittel: string, tekst: string, valg: Varselvalg = {}): Promise<boolean> {
  return (await sendVarsel(tittel, tekst, valg)).systemvarsel !== "ikke-levert";
}

/* ---------- Ruten: GET /api/varsler og POST /api/varsler/test ---------- */

/**
 * Testvarselet. Systemvarselet har bare `tekst`. Arbeidsflaten får i tillegg `levert`, men bare når systemet sa at
 * varselet ble vist (ellers ville den si «kommer fram» rett under «Leiv fikk ikke vist varselet»).
 */
export const TESTVARSEL = { tittel: "Leiv", tekst: "Dette er et testvarsel.", levert: "Varsler fra Leiv kommer fram." } as const;

/** Hvor brukeren slår på varsler for Leiv (eller for nettleseren). */
export function varselhjelp(plattform: NodeJS.Platform, iApp: boolean): string {
  if (plattform === "darwin") {
    return iApp
      ? "Kom det ikke noe varsel? Åpne Systeminnstillinger › Varslinger › Leiv og slå på «Tillat varslinger»."
      : "Varsler fra terminalen kan stoppes av macOS uten at Leiv får vite det. Leiv viser derfor varselet i arbeidsflaten også, og nettleseren kan vise det når du gir tillatelse. Skrivebordsappen gir sikrere varsler.";
  }
  if (plattform === "win32") {
    return iApp
      ? "Kom det ikke noe varsel? Åpne Innstillinger › System › Varsler og slå på varsler for Leiv."
      : "Kom det ikke noe varsel? Åpne Innstillinger › System › Varsler og slå på varsler for Windows PowerShell, eller gi nettleseren tillatelse til å vise varsler.";
  }
  return "Kom det ikke noe varsel? Da mangler kanskje notify-send (pakken libnotify-bin) eller en varseltjeneste. Leiv viser varselet i arbeidsflaten også.";
}

function testmelding(r: Varslingsresultat, plattform: NodeJS.Platform): string {
  if (r.systemvarsel === "levert") return "Testvarselet er sendt.";
  if (r.systemvarsel === "usikkert") return "Testvarselet er sendt til macOS, men macOS sier ikke fra om det vises.";
  return r.kanal === "app"
    ? "Leiv fikk ikke vist varselet. Det vises i arbeidsflaten i stedet."
    : plattform === "linux"
      ? "Fant ingen måte å vise skrivebordsvarsler på. Varselet vises i arbeidsflaten i stedet."
      : "Systemet ville ikke vise varselet. Det vises i arbeidsflaten i stedet.";
}

/**
 * Monterer varselruten. server.ts sender alle forespørsler på /api/varsler hit. Ruten registrerer serverens
 * sendHendelse, slik at varsler (også fra planleggeren) når arbeidsflaten. Arbeidsflaten spør GET /api/varsler hver
 * gang den kobler til GET /api/hendelser, så registreringen finnes alltid når noen kan se varselet.
 */
export function monterVarsling(valg: { plattform?: NodeJS.Platform; varselvalg?: Varselvalg } = {}): { rute: Rute; stopp: () => void } {
  const registrerte = new Set<(data: unknown) => void>();
  const rute: Rute = async (f, h) => {
    if (!arbeidsflater.has(h.sendHendelse)) {
      arbeidsflater.add(h.sendHendelse);
      registrerte.add(h.sendHendelse);
    }
    const plattform = valg.plattform ?? process.platform;
    const iApp = valg.varselvalg?.app ?? iSkrivebordsapp();
    const sti = f.del.slice(2).join("/");
    if (f.metode === "GET" && sti === "") {
      return h.json(200, { kanal: iApp ? "app" : "system", plattform, hjelp: varselhjelp(plattform, iApp) });
    }
    if (f.metode === "POST" && sti === "test") {
      const r = await sendVarsel(TESTVARSEL.tittel, TESTVARSEL.tekst, { ...valg.varselvalg, plattform, test: true });
      return h.json(200, { ...r, melding: testmelding(r, plattform), hjelp: varselhjelp(plattform, iApp) });
    }
    return h.json(404, { feil: "Ukjent varselrute." });
  };
  return {
    rute,
    stopp: () => {
      for (const s of registrerte) arbeidsflater.delete(s);
      registrerte.clear();
    },
  };
}

/** Ruten server.ts bruker («if (del[1] === "varsler") return varsler.rute(…)»). */
export const varsler = monterVarsling();
