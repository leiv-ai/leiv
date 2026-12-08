/**
 * Regler og hjelpere for hovedprosessen som ikke trenger Electron, så de kan testes med vanlig Node
 * (test/skrivebord-app.test.ts).
 */
import { nodeArgumenter, nodeMiljo, systemmiljo } from "../kjoretid/node.mjs";
import { hjemmemaske } from "../kjoretid/hjemmemappe.mjs";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * Chromium-valgene som lar et annet program på maskinen styre vinduene over DevTools-protokollen (port eller rør). Den
 * pakkede appen godtar dem bare når den er et røyktestbygg (se royktestbygg).
 */
export const FJERNSTYRINGSVALG = ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-io-pipes"] as const;

/**
 * Om oppstartsvalgene er trygge for den pakkede appen. `fjernstyring` er sann bare i et røyktestbygg, og da godtas
 * FJERNSTYRINGSVALG. Resten avvises alltid.
 */
export function tryggeOppstartsvalg(har: (navn: string) => boolean, fjernstyring = false): boolean {
  return ![
    "use-mock-keychain", "mock-keychain", "password-store", "inspect", "inspect-brk",
    "js-flags", "browser-subprocess-path", "renderer-cmd-prefix", "gpu-launcher", "utility-cmd-prefix",
    ...(fjernstyring ? [] : FJERNSTYRINGSVALG),
  ].some(har);
}

/** Merket i package.json i app.asar som app/pakk.mjs setter i røyktestbygg («--royktestbygg»), aldri i signerte bygg. */
export const ROYKTESTMERKE = "leivRoyktestbygg";

/**
 * Om den pakkede appen er et røyktestbygg: package.json i app.asar har ROYKTESTMERKE satt til true. app.asar er
 * beskyttet av fusen for asar-integritet. Mangler filen eller merket, eller kan filen ikke leses, er svaret nei.
 */
export function royktestbygg(pakkefil: string): boolean {
  try {
    return (JSON.parse(fs.readFileSync(pakkefil, "utf8")) as Record<string, unknown> | null)?.[ROYKTESTMERKE] === true;
  } catch {
    return false;
  }
}

/** macOS kontrollerer også ressursene i app.asar.unpacked og Node-programmet før Leiv tar dem i bruk. */
export async function sjekkMacpakke(ressursmappe: string): Promise<void> {
  const pakke = path.resolve(ressursmappe, "../..");
  await promisify(execFile)("/usr/bin/codesign", ["--verify", "--deep", "--strict", pakke], {
    env: { PATH: "/usr/bin:/bin" }, timeout: 120_000, maxBuffer: 64 * 1024,
  });
}

/** Leivs datamappe (samme regel som src/stier.ts): LEIV_HJEM eller ~/.leiv. */
export function datamappe(miljo: NodeJS.ProcessEnv = process.env): string {
  return miljo.LEIV_HJEM ? path.resolve(miljo.LEIV_HJEM) : path.join(os.homedir(), ".leiv");
}

/**
 * Arbeidsmappen serveren startes i på Mac og Linux: Leivs datamappe, ikke hjemmemappen. Programmer serveren starter uten
 * egen mappe, arver den, og agenten får ikke skrive der. Mappen lages (0700) hvis den mangler, ellers kan ikke serveren
 * startes. Stiene brukeren ser (arbeidsmappen, loggene og datamappen), endres ikke.
 */
export function serverArbeidsmappe(miljo: NodeJS.ProcessEnv = process.env): string {
  const mappe = datamappe(miljo);
  try {
    fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  } catch {}
  return mappe;
}

/** Om adressen hører til Leivs egen server (samme opprinnelse som `adresse`, for eksempel http://127.0.0.1:4790). */
export function fraLeiv(url: string | undefined, adresse: string | null): boolean {
  if (!url || !adresse) return false;
  try {
    const side = new URL(url);
    const tjener = new URL(adresse);
    return side.protocol === tjener.protocol && side.origin === tjener.origin;
  } catch {
    return false;
  }
}

/**
 * Adressen appen åpner Leiv på: alltid 127.0.0.1, der serveren lytter (src/server.ts). Aldri «localhost», som også kan
 * bety ::1. Engangskoden i adressen skal bare gå til Leiv.
 */
export function leivAdresse(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/**
 * Oppstartsvinduet (app/oppstart.html) som vanlig fil. `rot` er app.getAppPath(): app.asar i den pakkede appen, repoet
 * under utvikling. Med fusen grantFileProtocolExtraPrivileges av kan ikke file:// lese inni app.asar, så i den pakkede
 * appen ligger siden og bildene i app.asar.unpacked (asarUnpack i electron-builder.yml).
 */
export function oppstartsside(rot: string): string {
  return path.join(/\.asar$/i.test(rot) ? `${rot}.unpacked` : rot, "app", "oppstart.html");
}

/**
 * IPC fra siden tas bare imot fra hovedrammen i et vindu med Leivs egen side, aldri fra en ramme inni siden (for
 * eksempel en fil i panelet). `ramme` er Electrons senderFrame. Den er null når rammen er borte.
 */
export function ipcAvsenderGodkjent(ramme: { readonly url?: string; readonly parent?: unknown } | null | undefined, adresse: string | null): boolean {
  return ramme?.parent === null && fraLeiv(ramme.url, adresse) && !erApiAdresse(ramme.url, adresse);
}

/**
 * Vanlig navigering og serveren kan åpne HTTPS i systemnettleseren. Tilbakemelding på e-post bruker
 * den egne kontrollen i `adresseFraSiden`. Gir den normaliserte HTTPS-adressen, eller null.
 */
export function httpsAdresse(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 8192) return null;
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && u.hostname) return u.toString();
  } catch {}
  return null;
}

/** Adressen «Send på e-post» i «Gi tilbakemelding» skriver til. Samme som `TILBAKEMELDING_EPOST` i ui/src/tilbakemelding.ts. */
export const TILBAKEMELDING_EPOST = "hei@hentleiv.no";

/** En verdi i spørringen: bare tegn encodeURIComponent lar stå, og hele %XX. */
const KODET_VERDI = /^(?:[A-Za-z0-9_.~-]|%[0-9A-Fa-f]{2})*$/;
/** Tegn som ikke synes eller snur skriveretningen (de samme som rensTekst i ui/src/tilbakemelding.ts fjerner). */
const USYNLIGE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/;

/**
 * Adresser siden kan åpne med apneEksternt (IPC «leiv:apne-eksternt»): https: som før, og én smal vei for e-post. En
 * mailto-adresse godtas bare når mottakeren er nøyaktig `TILBAKEMELDING_EPOST`, og spørringen bare har `subject` og
 * `body`, hver høyst én gang. Andre mottakere, flere mottakere, cc, bcc, to og kodede triks (for eksempel %40 eller
 * %2C i mottakeren) avvises. Emnet kan ikke ha linjeskift, og teksten kan bare ha linjeskift og tabulator. Gir adressen
 * som den er, eller null.
 */
export function adresseFraSiden(url: unknown): string | null {
  const https = httpsAdresse(url);
  if (https) return https;
  if (typeof url !== "string" || url.length > 8192 || !url.startsWith("mailto:")) return null;
  const [mottaker, sporring, ...rest] = url.slice("mailto:".length).split("?");
  if (mottaker !== TILBAKEMELDING_EPOST || rest.length) return null;
  if (sporring === undefined) return url;
  const sett = new Set<string>();
  for (const del of sporring.split("&")) {
    const lik = del.indexOf("=");
    const navn = del.slice(0, lik);
    const verdi = del.slice(lik + 1);
    if (lik < 0 || (navn !== "subject" && navn !== "body") || sett.has(navn) || !KODET_VERDI.test(verdi)) return null;
    sett.add(navn);
    let tekst: string;
    try {
      tekst = decodeURIComponent(verdi);
    } catch {
      return null;
    }
    // Ingen tegn som snur skriveretningen eller ikke synes. Emnet har ingen kontrolltegn eller linjeskift (heller ikke
    // U+2028 og U+2029), og teksten bare linjeskift (\r\n eller \n) og tabulator.
    if (USYNLIGE.test(tekst)) return null;
    if (navn === "subject" ? /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/.test(tekst) : /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/.test(tekst.replace(/\r\n/g, "\n"))) return null;
  }
  return url;
}

/**
 * Tillatelsene siden kan få: mikrofonen (tale) og å skrive til utklippstavlen, og bare fra Leivs egen opprinnelse.
 * `medietyper` er detaljene Electron gir for «media»: bare lyd, aldri kamera eller skjerm.
 */
export function tillattTillatelse(tillatelse: string, fraEgen: boolean, medietyper?: readonly string[]): boolean {
  if (!fraEgen) return false;
  if (tillatelse === "clipboard-sanitized-write") return true;
  if (tillatelse === "media") return !medietyper || (medietyper.length > 0 && medietyper.every((t) => t === "audio"));
  return false;
}

/**
 * Loggfil for utdata fra serveren (~/.leiv/logg/skrivebord.log), uten fargekoder. Når den passerer `maksBytes`,
 * flyttes den til skrivebord.log.1 (den forrige .1 slettes), og en ny fil begynner. Hjemmemappen byttes ut med en
 * plassholder (`~` eller `%USERPROFILE%`), fordi stier under den ofte har navn i seg, og loggen deles gjerne.
 */
export class Loggfil {
  private storrelse: number;
  constructor(
    readonly fil: string,
    private readonly maksBytes = 1_000_000,
    private readonly skjul: (latin1: string) => string = hjemmemaske({ latin1: true }),
  ) {
    fs.mkdirSync(path.dirname(fil), { recursive: true });
    try {
      this.storrelse = fs.statSync(fil).size;
    } catch {
      this.storrelse = 0;
    }
  }

  skriv(data: string | Buffer): void {
    // Fargekodene fra terminalutskriften (\x1b[…m) hører ikke hjemme i en loggfil. latin1 bevarer hver byte, så
    // UTF-8-tegn som er delt mellom to biter, blir ikke ødelagt.
    const tekst = this.skjul((typeof data === "string" ? Buffer.from(data, "utf8") : data).toString("latin1").replace(/\x1b\[[0-9;]*m/g, ""));
    const buffer = Buffer.from(tekst, "latin1");
    try {
      if (this.storrelse > 0 && this.storrelse + buffer.length > this.maksBytes) {
        fs.rmSync(`${this.fil}.1`, { force: true });
        fs.renameSync(this.fil, `${this.fil}.1`);
        this.storrelse = 0;
      }
      fs.appendFileSync(this.fil, buffer, { mode: 0o600 });
      this.storrelse += buffer.length;
    } catch {}
  }
}

/** Teksten i feilboksen når Leiv ikke kan starte. */
export function startfeilmelding(grunn: string, loggfil: string): string {
  return (
    `${grunn.trim() || "Leiv-tjenesten stoppet."}\n\nLoggen ligger i ${loggfil}. Prøv å starte Leiv på nytt.\n\n` +
    "Loggen kan inneholde navn og filstier. Les gjennom den og fjern personopplysninger før du deler den med noen."
  );
}

/** Spørsmålet før avslutning når noe pågår. Gir null når ingenting pågår. */
export function arbeiderTekst(turer: number, kjoringer: number): string | null {
  const deler: string[] = [];
  if (turer > 0) deler.push(turer === 1 ? "én samtale" : `${turer} samtaler`);
  if (kjoringer > 0) deler.push(kjoringer === 1 ? "én planlagt oppgave" : `${kjoringer} planlagte oppgaver`);
  if (!deler.length) return null;
  return `Leiv arbeider fortsatt med ${deler.join(" og ")}. Avslutter du nå, stopper arbeidet.`;
}

/* ---------- Flytt til Programmer (bare Mac, bare i pakket app) ---------- */

/** Hvorfor appen bør flyttes til Programmer: den kjører fra disk-bildet, fra Nedlastinger eller fra App Translocation. */
export type Flyttegrunn = "dmg" | "nedlastinger" | "translokert";

/**
 * Hvor Leiv.app kjører fra, ut fra stien til programfilen (process.execPath, …/Leiv.app/Contents/MacOS/Leiv).
 * - «/Volumes/…»: rett fra dmg-filen. Appen forsvinner når disk-bildet løses ut.
 * - «…/AppTranslocation/…»: macOS kjører en karantenert app fra en tilfeldig, skrivebeskyttet kopi (typisk når den
 *   åpnes rett fra Nedlastinger). Stien endres fra gang til gang, så påloggingsoppføringen og tillatelser glipper.
 * - «~/Downloads/…»: lagt i Nedlastinger uten karantene.
 * Gir undefined når appen allerede ligger et annet sted (Programmer, ~/Applications eller en mappe brukeren har valgt).
 */
export function flyttegrunn(programfil: string, hjem: string = os.homedir()): Flyttegrunn | undefined {
  const sti = path.posix.normalize(programfil.replace(/\\/g, "/"));
  if (!/\.app\/Contents\/MacOS\/[^/]+$/.test(sti)) return undefined;
  if (sti.includes("/AppTranslocation/")) return "translokert";
  if (sti.startsWith("/Volumes/")) return "dmg";
  const nedlastinger = `${path.posix.normalize(hjem.replace(/\\/g, "/")).replace(/\/$/, "")}/Downloads/`;
  if (sti.startsWith(nedlastinger)) return "nedlastinger";
  return undefined;
}

/** Spørsmålet om å flytte appen (Electron dialog.showMessageBox). Første knapp flytter, den andre lar være. */
export function flyttesporsmal(grunn: Flyttegrunn): { message: string; detail: string; buttons: [string, string] } {
  const hvor =
    grunn === "dmg"
      ? "Leiv kjører rett fra disk-bildet og forsvinner når du løser det ut."
      : grunn === "nedlastinger"
        ? "Leiv ligger i Nedlastinger."
        : "Leiv kjører fra en midlertidig kopi fordi appen ikke er flyttet til Programmer ennå.";
  return {
    message: "Flytte Leiv til Programmer?",
    detail: `${hvor} Flytt appen til Programmer, så starter Leiv som vanlig fra Dock og Launchpad, og «Start Leiv når jeg logger inn» virker. Leiv starter på nytt etter flyttingen.`,
    buttons: ["Flytt til Programmer", "Ikke nå"],
  };
}

/** Feilmeldingen når flyttingen ikke gikk. */
export function flyttefeil(feil: unknown): string {
  const grunn = feil instanceof Error ? feil.message : String(feil ?? "");
  return `${grunn.trim() ? `${grunn.trim().replace(/\.?$/, ".")} ` : ""}Dra Leiv til Programmer i Finder i stedet, og åpne den derfra.`;
}

/**
 * Hvor app.moveToApplicationsFolder legger appen: /Applications/<navnet på .app-pakken>. Gir undefined når programfilen
 * ikke ligger i en .app-pakke.
 */
export function appIProgrammer(programfil: string): string | undefined {
  const m = /\/([^/]+\.app)\/Contents\/MacOS\/[^/]+$/.exec(path.posix.normalize(programfil.replace(/\\/g, "/")));
  return m ? `/Applications/${m[1]}` : undefined;
}

/** CFBundleShortVersionString i en Info.plist (XML), for eksempel «0.2.0». Gir undefined når den mangler. */
export function versjonFraPlist(tekst: string): string | undefined {
  return /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]{1,64})<\/string>/.exec(tekst)?.[1]?.trim() || undefined;
}

/**
 * Sammenligner to versjoner på formen 1.2.3 eller 1.2.3-test1. En versjon med tillegg er eldre enn den samme uten.
 * Negativ når `a` er eldre enn `b`, 0 når de er like og positiv når `a` er nyere. undefined ved et annet format.
 */
export function sammenlignVersjoner(a: string, b: string): number | undefined {
  const tolk = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+))?$/.exec(String(v).trim());
  const x = tolk(a);
  const y = tolk(b);
  if (!x || !y) return undefined;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d) return Math.sign(d);
  }
  if (!x[4] || !y[4]) return x[4] ? -1 : y[4] ? 1 : 0;
  const p = x[4].split(".");
  const q = y[4].split(".");
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const tallP = /^\d+$/.test(p[i]!);
    const tallQ = /^\d+$/.test(q[i]!);
    if (tallP && tallQ && Number(p[i]) !== Number(q[i])) return Math.sign(Number(p[i]) - Number(q[i]));
    if (tallP !== tallQ) return tallP ? -1 : 1;
    if (!tallP && p[i] !== q[i]) return p[i]! < q[i]! ? -1 : 1;
  }
  return 0;
}

/**
 * Om flyttingen til Programmer ville erstattet en nyere Leiv med denne. Er versjonen i Programmer ukjent, erstattes den
 * som før.
 */
export function erNedgradering(denne: string, iProgrammer: string | undefined): boolean {
  if (!iProgrammer) return false;
  return (sammenlignVersjoner(denne, iProgrammer) ?? 0) < 0;
}

/** Meldingen når en nyere Leiv ligger i Programmer, og Leiv derfor ikke flytter seg dit. */
export function nyereIProgrammer(iProgrammer: string, denne: string): { message: string; detail: string; buttons: [string] } {
  return {
    message: "Det ligger en nyere Leiv i Programmer",
    detail: `Leiv ${iProgrammer} ligger allerede i Programmer, og denne kopien er ${denne}. Leiv erstatter ikke en nyere versjon med en eldre. Åpne Leiv fra Programmer i stedet.`,
    buttons: ["OK"],
  };
}

/* ---------- Filer: «Åpne», «Vis i Finder», nedlasting og navigering ---------- */

/**
 * Filtypene som «Åpne» tilbys for. Samme liste som KAN_APNES i src/filvisning/filtyper.ts
 * (test/filvisning-oppslag.test.ts sjekker at de er like). Alt annet, også skript, programmer og Office med makroer
 * (docm, xlsm, pptm …), får bare «Vis i Finder»: et dobbeltklikk på .py, .command eller .exe kjører filen. Det samme
 * gjelder de gamle binærformatene doc, xls, ppt og rtf: en fil agenten har laget, mangler merket «lastet ned fra nettet»,
 * så Office åpner den uten beskyttet visning, med makroer og innebygde objekter. Heller ikke nettsider og SVG (html, htm,
 * svg): standardprogrammet er nettleseren, og der kjører siden med fullt nett. Leiv viser dem i den isolerte visningen.
 */
export const KAN_APNES: readonly string[] = [
  "pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "txt", "md", "csv", "tsv",
  "png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "mp3", "wav", "m4a", "mp4", "mov",
  "tex", "bib",
];
const KAN_APNES_SETT = new Set(KAN_APNES);

/** Om filen kan åpnes i standardprogrammet, ut fra endelsen («Rapport.PDF» kan, «lag_figurer.py» kan ikke). */
export function kanApnes(sti: string): boolean {
  return KAN_APNES_SETT.has(path.extname(sti).slice(1).toLowerCase());
}

/**
 * Regneark, tabeller (csv og tsv) og Office-dokumenter: på Windows får de merket «lastet ned fra nettet» (sone 3) før
 * «Åpne». Leiv vet ikke om innholdet kommer fra agenten, en nettside eller en e-post, og uten merket regner Excel ut
 * formler som henter fra nettet med en gang, og Office åpner dokumentet uten beskyttet visning. Med merket åpnes filen i
 * beskyttet visning, og brukeren velger selv om redigering skal slås på. macOS og Linux har ingen beskyttet visning.
 */
const APNES_MED_MERKE = new Set(["csv", "tsv", "docx", "xlsx", "pptx", "odt", "ods", "odp"]);

/** Feilteksten når merket ikke kunne settes (for eksempel på en minnepinne uten støtte for det). Filen åpnes da ikke. */
export const APNES_IKKE_UTEN_MERKE = "Leiv kunne ikke merke filen som «lastet ned fra nettet», og åpner den derfor ikke. Bruk «Vis i Filutforsker» og åpne den derfra hvis du stoler på innholdet.";

/**
 * Setter merket «lastet ned fra nettet» før «Åpne» når filtypen og plattformen krever det (APNES_MED_MERKE). Gir null
 * når filen kan åpnes, ellers feilteksten. `merk` er settKarantenemerke (byttes ut i testene).
 */
export async function merkForApning(
  sti: string,
  valg: { plattform?: NodeJS.Platform; merk?: (sti: string, valg: { plattform: NodeJS.Platform }) => Promise<Karantenemerke> } = {},
): Promise<string | null> {
  const plattform = valg.plattform ?? process.platform;
  if (plattform !== "win32" || !APNES_MED_MERKE.has(path.extname(sti).slice(1).toLowerCase())) return null;
  const merke = await (valg.merk ?? settKarantenemerke)(sti, { plattform });
  return merke === "satt" || merke === "fantes" ? null : APNES_IKKE_UTEN_MERKE;
}

/** Stien med små bokstaver der filsystemet vanligvis skiller ikke mellom dem (macOS og Windows). */
function sammenlignbar(sti: string, plattform: NodeJS.Platform): string {
  return plattform === "darwin" || plattform === "win32" ? sti.toLowerCase() : sti;
}

/** Om `sti` er `mappe` eller ligger inni den. */
function innenfor(sti: string, mappe: string, plattform: NodeJS.Platform): boolean {
  const s = sammenlignbar(sti, plattform);
  const m = sammenlignbar(mappe.replace(/[\\/]+$/, ""), plattform);
  return s === m || s.startsWith(`${m}${path.sep}`) || s.startsWith(`${m}/`);
}

/** Den ekte stien (snarveier i mappene over er fulgt), eller stien selv når den ikke finnes. */
function ekteSti(sti: string): string {
  try {
    return fs.realpathSync.native(sti);
  } catch {
    return path.resolve(sti);
  }
}

/**
 * Kontrollen i hovedprosessen av meldingen «apne-fil» fra serveren. Serveren har alt kontrollert roten og de
 * sperrede stiene. Appen sjekker en gang til, uten å kjenne øktene: absolutt sti, en vanlig fil (ikke snarvei eller
 * mappe), ikke i Leivs datamappe, og for «apne» en filtype på listen og (macOS) ikke merket som kjørbar. Gir null når
 * filen kan åpnes eller vises, ellers en norsk feiltekst. På macOS kontrollerer sjekkApneMac i tillegg attributtene.
 */
export function sjekkApneFil(m: { sti?: unknown; handling?: unknown }, datamappe: string, plattform: NodeJS.Platform = process.platform): string | null {
  const sti = m.sti;
  if (m.handling !== "apne" && m.handling !== "vis-i-mappe") return "Ukjent handling.";
  if (typeof sti !== "string" || !sti || sti.length > 4096 || sti.includes("\0")) return "Ugyldig sti.";
  if (!path.isAbsolute(sti)) return "Stien må være absolutt.";
  // Windows: ikke enhetsstier (\\?\ og \\.\), som går utenom de vanlige reglene for stier.
  if (/^[\\/]{2}[?.][\\/]/.test(sti)) return "Ugyldig sti.";
  let st: fs.Stats;
  try {
    st = fs.lstatSync(sti);
  } catch {
    return "Filen finnes ikke.";
  }
  if (st.isSymbolicLink()) return "Leiv åpner ikke snarveier.";
  if (!st.isFile()) return "Dette er ikke en fil.";
  if (innenfor(ekteSti(sti), ekteSti(datamappe), plattform)) return "Leiv åpner ikke filer i sin egen datamappe.";
  // Serveren sender den ekte stien (snarveier fulgt, se `apneTrygt`). Går stien gjennom en snarvei nå, er en mappe på veien
  // byttet med en snarvei etter kontrollen i serveren. (fs.realpathSync, ikke .native: en nettverksstasjon på Windows skal
  // ikke bli en \\server\-sti.)
  let ekte: string;
  try {
    ekte = fs.realpathSync(sti);
  } catch {
    return "Filen finnes ikke.";
  }
  if (sammenlignbar(ekte, plattform) !== sammenlignbar(path.resolve(sti), plattform)) return "Leiv åpner ikke snarveier.";
  if (m.handling === "apne" && !kanApnes(sti)) return "Leiv åpner ikke denne filtypen.";
  // macOS: en fil merket som kjørbar kan bli startet som et program i stedet for å åpnes som et dokument. Den åpnes ikke.
  if (m.handling === "apne" && plattform === "darwin" && (st.mode & 0o111) !== 0) return APNES_IKKE_KJORBAR;
  return null;
}

const APNES_IKKE_KJORBAR = "Filen er merket som et program som kan kjøres. Leiv åpner den derfor ikke.";
export const APNES_IKKE_ENDRET = "Filen ble endret mens Leiv kontrollerte den. Leiv åpner den derfor ikke. Prøv igjen.";

/**
 * Et merke for filen slik den står på disken: enhet, inode, modus, størrelse og når innholdet og egenskapene sist ble
 * endret. Får filen kjørebit, et utvidet attributt (som et programvalg) eller nytt innhold, eller byttes den ut, endres
 * merket. «Åpne» tar merket før kontrollene og igjen etter dem, og åpner bare når de er like. Null når filen ikke finnes.
 */
export function filmerke(sti: string): string | null {
  try {
    const st = fs.lstatSync(sti, { bigint: true });
    return [st.dev, st.ino, st.mode, st.size, st.ctimeNs, st.mtimeNs].join(":");
  } catch {
    return null;
  }
}
/**
 * Om to filmerker gjelder den samme filen med samme modus og størrelse, uten å se på tidsstemplene. Brukes etter at
 * merket «lastet ned fra nettet» er satt: på Windows endrer NTFS tidsstemplene til filen når Zone.Identifier skrives,
 * men en annen fil med samme navn eller nytt innhold med en annen størrelse gir fortsatt et annet merke.
 */
export function sammeFilUtenTider(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  const uten = (merke: string) => merke.split(":").slice(0, 4).join(":");
  return uten(a) === uten(b);
}
const APNES_IKKE_EGET_PROGRAM = "Filen er satt opp til å åpnes i et bestemt program. Leiv åpner den derfor ikke.";

/** Navnet på et utvidet attributt som binder filen til et bestemt program (com.apple.LaunchServices.OpenWith, med eller uten flagg). */
const EGET_PROGRAM = /launchservices\.openwith/i;

/**
 * Den andre kontrollen før «Åpne» på macOS. Programmet velges ut fra filtypen, men et valg lagret på selve filen
 * (com.apple.LaunchServices.OpenWith) går foran. Leiv åpner bare filer uten et slikt valg, så filen alltid havner i
 * standardprogrammet for filtypen. Kan attributtene ikke leses, åpnes filen ikke. Andre plattformer går etter filtypen,
 * og der gir den null. `les` starter et program uten skall og gir avslutningskoden og utdataene.
 */
export async function sjekkApneMac(
  sti: string,
  valg: { plattform?: NodeJS.Platform; les?: (program: string, argumenter: string[]) => Promise<{ kode: number; utdata: string }> } = {},
): Promise<string | null> {
  if ((valg.plattform ?? process.platform) !== "darwin") return null;
  try {
    // Uten valg skriver xattr navnene på alle attributtene, ett per linje.
    const svar = await (valg.les ?? lesProgram)("/usr/bin/xattr", [sti]);
    if (svar.kode !== 0) return "Leiv kunne ikke kontrollere filen og åpner den derfor ikke.";
    if (svar.utdata.split(/\r?\n/).some((navn) => EGET_PROGRAM.test(navn))) return APNES_IKKE_EGET_PROGRAM;
    return null;
  } catch {
    return "Leiv kunne ikke kontrollere filen og åpner den derfor ikke.";
  }
}

function lesProgram(program: string, argumenter: string[]): Promise<{ kode: number; utdata: string }> {
  return new Promise((resolve) => {
    execFile(program, argumenter, { timeout: 5000, windowsHide: true, encoding: "utf8", env: systemmiljo(process.env) }, (feil, utdata) =>
      resolve({ kode: !feil ? 0 : typeof feil.code === "number" ? feil.code : -1, utdata: String(utdata ?? "") }),
    );
  });
}

/** Om adressen er Leivs egen og går til API-et (/api/…). Slike adresser skal aldri erstatte grensesnittet eller få et eget vindu. */
export function erApiAdresse(url: string | undefined, adresse: string | null): boolean {
  if (!fraLeiv(url, adresse)) return false;
  try {
    const forste = new URL(url!).pathname.split("/").find(Boolean);
    return forste !== undefined && decodeURIComponent(forste).toLowerCase() === "api";
  } catch {
    return false;
  }
}

/** Nedlastinger appen lagrer uten å spørre: bare filadressene fra Leivs egen server (/api/fil/…). */
export function nedlastingTillatt(url: string | undefined, adresse: string | null): boolean {
  if (!fraLeiv(url, adresse)) return false;
  try {
    return new URL(url!).pathname.startsWith("/api/fil/");
  } catch {
    return false;
  }
}

/** Rene datafiler som lagres uten spørsmål, i tillegg til filtypene på KAN_APNES. */
const DATAFILER = new Set(["json", "xml", "yaml", "yml"]);

/**
 * Om «Last ned» må spørre brukeren før filen lagres. Filtypene Leiv selv åpner (KAN_APNES) og rene datafiler lagres
 * rett i Nedlastinger. Alt annet kan kjøre kode når det åpnes: programmer, skript, Office-filer med makroer, de gamle
 * Office-formatene og filer uten endelse. Navnet vurderes slik det blir lagret (tryggFilnavn).
 */
export function nedlastingKreverSporsmal(navn: string): boolean {
  const endelse = path.extname(tryggFilnavn(navn)).slice(1).toLowerCase();
  return !(KAN_APNES_SETT.has(endelse) || DATAFILER.has(endelse));
}

/** Nettsider og SVG: de åpnes i nettleseren, der skriptene i dem kjører med fullt nett. */
const NETTSIDER = new Set(["html", "htm", "xhtml", "xht", "shtml", "mht", "mhtml", "svg", "svgz"]);

/** Spørsmålet før en slik fil lagres. Første knapp avbryter (standardvalget), den andre lagrer. */
export function nedlastingssporsmal(navn: string): { message: string; detail: string; buttons: [string, string] } {
  const trygt = tryggFilnavn(navn);
  const nettside = NETTSIDER.has(path.extname(trygt).slice(1).toLowerCase());
  return {
    message: `Vil du lagre «${trygt}»?`,
    detail: nettside
      ? "Nettsider og SVG-bilder åpnes i nettleseren. Der kan skript i filen hente innhold fra nettet og sende ut det filen inneholder. I Leiv vises filen uten nett. Lagre filen bare hvis du vet hva den inneholder."
      : "Filer av denne typen kan kjøre kode når du åpner dem, for eksempel programmer, skript og dokumenter med makroer. Lagre filen bare hvis du vet hva den inneholder.",
    buttons: ["Avbryt", "Lagre i Nedlastinger"],
  };
}

/** Hva settKarantenemerke gjorde. */
export type Karantenemerke = "satt" | "fantes" | "ikke-stottet" | "feil";

/**
 * Merket «lastet ned fra nettet» på en fil appen har lagret i Nedlastinger. Leiv setter det når filen ikke har det fra
 * før: com.apple.quarantine på macOS, så Gatekeeper kontrollerer programmer og skript før de kjøres, og Zone.Identifier
 * (sone 3, Internett) på Windows, så SmartScreen kontrollerer programmer og Office åpner dokumenter i beskyttet visning.
 * Linux har ikke noe slikt merke. `kjor` starter et program uten skall og gir avslutningskoden.
 */
export async function settKarantenemerke(
  sti: string,
  valg: { plattform?: NodeJS.Platform; naa?: Date; kjor?: (program: string, argumenter: string[]) => Promise<number> } = {},
): Promise<Karantenemerke> {
  const plattform = valg.plattform ?? process.platform;
  try {
    if (plattform === "darwin") {
      const kjor = valg.kjor ?? kjorProgram;
      if ((await kjor("/usr/bin/xattr", ["-p", "com.apple.quarantine", sti])) === 0) return "fantes";
      const tid = Math.floor((valg.naa ?? new Date()).getTime() / 1000).toString(16);
      return (await kjor("/usr/bin/xattr", ["-w", "com.apple.quarantine", `0081;${tid};Leiv;`, sti])) === 0 ? "satt" : "feil";
    }
    if (plattform === "win32") {
      const strom = `${sti}:Zone.Identifier`;
      let fra: string | null = null;
      try {
        fra = fs.readFileSync(strom, "utf8");
      } catch {}
      // Sone 3 (Internett) eller 4 (Ikke klarert) fra før er minst like strengt.
      if (fra !== null && /^ZoneId=[34]\s*$/m.test(fra)) return "fantes";
      fs.writeFileSync(strom, "[ZoneTransfer]\r\nZoneId=3\r\n");
      return "satt";
    }
    return "ikke-stottet";
  } catch {
    return "feil";
  }
}

function kjorProgram(program: string, argumenter: string[]): Promise<number> {
  return new Promise((resolve) => {
    execFile(program, argumenter, { timeout: 5000, windowsHide: true, env: systemmiljo(process.env) }, (feil) => resolve(!feil ? 0 : typeof feil.code === "number" ? feil.code : -1));
  });
}

/** Navn Windows ikke godtar som filnavn (uansett endelse). */
const RESERVERTE_NAVN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Tegn som ikke synes eller som snur skriveretningen i et navn: styretegn (\p{Cc}), formattegn (\p{Cf}, som U+202E og
 * U+200B), linje- og avsnittsskift og tegn som vanligvis ikke vises. De byttes med «_», så navnet i spørsmålet og i
 * Nedlastinger viser den ekte endelsen. Variasjonsvelgerne U+FE0E og U+FE0F og U+200D mellom to emojier (som i 👩‍💻) står.
 */
const USYNLIGE_I_NAVN =
  /(?<!\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?)\u200d|\u200d(?!\p{Extended_Pictographic})|(?![\u200d\ufe0e\ufe0f])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** Et trygt filnavn: uten mappe, styretegn, tegn som ikke synes, og tegn som ikke er lov på Windows eller macOS. */
export function tryggFilnavn(navn: string): string {
  const grunn = path.basename(String(navn ?? "").replace(/\\/g, "/"));
  let rent = grunn.replace(USYNLIGE_I_NAVN, "_").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "");
  // Høyst 200 tegn. Endelsen bestemmer hvordan filen åpnes og om Leiv spør før den lagres (nedlastingKreverSporsmal),
  // så den kortes aldri: det er stammen som kortes. En «endelse» på over 32 tegn er ikke en ekte endelse.
  if (rent.length > 200) {
    const endelse = path.extname(rent);
    rent = (endelse.length <= 32 ? `${rent.slice(0, 200 - endelse.length)}${endelse}` : rent.slice(0, 200)).replace(/[\s.]+$/, "");
  }
  if (!rent || RESERVERTE_NAVN.test(rent.replace(/\..*$/, ""))) rent = `nedlasting${rent ? `-${rent}` : ""}`;
  return rent;
}

/**
 * En ledig sti i `mappe` for filen `navn`: «rapport.pdf», så «rapport (2).pdf», «rapport (3).pdf» og så videre.
 * `opptatt` sjekker om en sti er tatt (filen finnes, eller en annen nedlasting skal lagres der).
 */
export function ledigFilnavn(mappe: string, navn: string, opptatt: (sti: string) => boolean = fs.existsSync): string {
  const rent = tryggFilnavn(navn);
  const endelse = path.extname(rent);
  const stamme = endelse ? rent.slice(0, -endelse.length) : rent;
  let sti = path.join(mappe, rent);
  for (let n = 2; opptatt(sti) && n < 10_000; n++) sti = path.join(mappe, `${stamme} (${n})${endelse}`);
  return sti;
}

/**
 * Nedlastingene appen har lagret, slik at siden kan be om «Vis i Finder» med en tilfeldig id i stedet for en sti.
 * Husker de siste `maks`.
 */
export class Nedlastinger {
  private readonly stier = new Map<string, string>();
  constructor(private readonly maks = 20) {}

  legg(sti: string): string {
    const id = crypto.randomUUID();
    this.stier.set(id, sti);
    while (this.stier.size > this.maks) this.stier.delete(this.stier.keys().next().value!);
    return id;
  }

  hent(id: unknown): string | undefined {
    return typeof id === "string" ? this.stier.get(id) : undefined;
  }
}

/* ---------- Visningsrammen: brannmuren i appen ---------- */

/** Vertene visningstjeneren svarer på (src/visning/vistjener.ts). */
export const VISNINGSVERTER = ["vis.localhost", "localhost", "127.0.0.1"] as const;

/** Om adressen er en side eller fil på visningstjeneren: http, en av vertene, visningsporten og stien /vis/. */
export function erVisningsadresse(url: string | undefined, visport: number | null): boolean {
  if (!url || !visport) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" && (VISNINGSVERTER as readonly string[]).includes(u.hostname) && Number(u.port) === visport && u.pathname.startsWith("/vis/");
  } catch {
    return false;
  }
}

/** Om en file:-adresse er oppstartsvinduet (app/oppstart.html) eller filene i app/oppstart/. */
function erOppstartsfil(url: string, oppstart: string): boolean {
  let sti: string;
  try {
    sti = path.resolve(fileURLToPath(url));
  } catch {
    return false;
  }
  const fil = path.resolve(oppstart);
  const mappe = path.join(path.dirname(fil), path.basename(fil, ".html"));
  return sti === fil || sti.startsWith(mappe + path.sep);
}

/**
 * Sesjonsbrannmuren (`webRequest.onBeforeRequest`): bare Leivs egen opprinnelse, /vis/* på visningstjeneren, DevTools,
 * PDF-visningen (chrome-extension: og chrome:), about:, data:, blob: og oppstartsvinduet. Alt annet stoppes, også
 * forespørsler fra en ramme som CSP-en av en eller annen grunn slapp gjennom.
 */
export function tillattAdresse(url: string, adresse: string | null, visport: number | null, oppstart: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (["devtools:", "chrome-extension:", "chrome:", "about:", "data:", "blob:"].includes(u.protocol)) return true;
  if (u.protocol === "file:") return erOppstartsfil(url, oppstart);
  if (fraLeiv(url, adresse)) return true;
  return erVisningsadresse(url, visport);
}

/**
 * Navigering i en ramme (`will-frame-navigate`, ikke hovedrammen): Leivs filadresser (/api/fil/, PDF-visningen),
 * chrome-extension: og chrome: (PDF-visningen), about:blank og about:srcdoc, og /vis/* på visningstjeneren. En ramme
 * inni en visningsramme navigerer aldri (`inniVisning`), uansett adresse.
 */
export function rammeNavigeringTillatt(url: string, adresse: string | null, visport: number | null, ramme?: Rammeledd | null): boolean {
  if (ramme && inniVisning(ramme, visport)) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === "chrome-extension:" || u.protocol === "chrome:") return true;
  if (u.protocol === "about:") return u.pathname === "blank" || u.pathname === "srcdoc";
  if (fraLeiv(url, adresse)) return u.pathname.startsWith("/api/fil/");
  return erVisningsadresse(url, visport);
}

/** En ramme slik hovedprosessen ser den (WebFrameMain): adressen og rammen over. */
export type Rammeledd = { readonly url: string; readonly parent: Rammeledd | null };

/** Kanalen der preload i en ramme spør hovedprosessen om rammen skal ha kjøretiden for visningene. */
export const KJORETID_KANAL = "leiv:kjoretid";

/**
 * Om rammen ligger inni en visningsramme, i hvilken som helst dybde. Rammen selv teller ikke: visningsrammen får
 * kjøretiden fra visningstjeneren. Hovedprosessen avgjør det ut fra rammetreet, så det gjelder uansett hvordan den nestede
 * rammen ble laget (srcdoc, skyggetrær, document.write). Kan treet ikke leses (rammen er borte), gis true: da får rammen
 * heller kjøretiden én gang for mye enn én gang for lite.
 */
export function inniVisning(ramme: Rammeledd | null | undefined, visport: number | null): boolean {
  if (!ramme) return false;
  try {
    for (let r = ramme.parent; r; r = r.parent) if (erVisningsadresse(r.url, visport)) return true;
    return false;
  } catch {
    return true;
  }
}

/**
 * Tillatelser: bare hovedrammen i Leivs egen side. En ramme fra visningstjeneren, eller en sandkasseramme fra
 * Leivs egen vert (der requestingUrl er Leivs), får aldri noe. `opprinnelse` er requestingOrigin, eller opprinnelsen til
 * requestingUrl.
 */
export function tillattTillatelseFraRamme(
  tillatelse: string,
  ramme: { hovedramme: boolean | undefined; opprinnelse: string | undefined },
  adresse: string | null,
  medietyper?: readonly string[],
): boolean {
  if (ramme.hovedramme !== true || !ramme.opprinnelse || !adresse) return false;
  let opprinnelse: string;
  try {
    opprinnelse = new URL(ramme.opprinnelse).origin;
  } catch {
    return false;
  }
  return tillattTillatelse(tillatelse, opprinnelse === new URL(adresse).origin, medietyper);
}

/** Adressen ordbøkene for stavekontrollen skulle vært hentet fra: en port som ikke svarer, på maskinen selv. */
export const DOD_ORDBOKADRESSE = "https://127.0.0.1:9/";

/** Delen av Electrons sesjon som styrer stavekontrollen. */
export type Stavekontroll = {
  setSpellCheckerDictionaryDownloadURL(url: string): void;
  setSpellCheckerLanguages(sprak: string[]): void;
  setSpellCheckerEnabled(pa: boolean): void;
};

/**
 * Stavekontrollen på Windows og Linux: av, uten språk, og med en ordbokadresse som ikke går ut av maskinen. Chromium
 * henter ellers ordboken for systemspråket fra nettet ved oppstart, også når stavekontrollen er av. Kalles før noe vindu
 * lages. På Mac brukes operativsystemets egen stavekontroll, som ikke henter noe.
 */
export function stengStavekontroll(s: Stavekontroll, mac: boolean): void {
  if (mac) return;
  s.setSpellCheckerDictionaryDownloadURL(DOD_ORDBOKADRESSE);
  try {
    s.setSpellCheckerLanguages([]);
  } catch {}
  s.setSpellCheckerEnabled(false);
}

/**
 * Argumentene til serverens egen Node-prosess. `--disable-sigusr1` står foran
 * skriptet: da starter ikke signalet SIGUSR1 Node-inspektøren i den kjørende serveren, så et annet program ikke kan koble
 * seg til og kjøre kode med Leivs tilganger.
 */
export function serverargumenter(rot: string, port: readonly string[]): string[] {
  return nodeArgumenter([path.join(rot, "dist", "cli.js"), "start", "--skrivebord", ...port], rot);
}

/** Bruk pakkens egne filer og hindre Node-valg fra oppstartsmiljøet i å endre hva serveren laster. */
export function servermiljo(env: NodeJS.ProcessEnv, pakkerot?: string): NodeJS.ProcessEnv {
  const ut = nodeMiljo(env);
  if (pakkerot) {
    for (const navn of Object.keys(ut)) {
      if (["LEIV_PAKKEROT", "LEIV_UI"].includes(navn.toUpperCase())) delete ut[navn];
    }
    ut.LEIV_PAKKEROT = pakkerot;
  }
  return ut;
}

/** Unntakene fra den døde mellomtjeneren: Leivs port og visningstjeneren (`<-loopback>` gjør at loopback ikke er unntatt). */
export function mellomtjenerUnntak(port: number, visport: number | null): string {
  return ["<-loopback>", `127.0.0.1:${port}`, ...(visport ? [`vis.localhost:${visport}`, `localhost:${visport}`, `127.0.0.1:${visport}`] : [])].join(",");
}

/**
 * Rektangelet for «Lagre bilde»: heltall, minst 1 og høyst 8 000 px, klemt inn i vinduets innhold. Gir null når
 * inndata ikke er tall eller rektangelet ligger utenfor.
 */
export function bildeAvRammeRekt(
  inn: { x?: unknown; y?: unknown; bredde?: unknown; hoyde?: unknown },
  innhold: { bredde: number; hoyde: number },
): { x: number; y: number; width: number; height: number } | null {
  const tall = [inn.x, inn.y, inn.bredde, inn.hoyde];
  if (!tall.every((t) => typeof t === "number" && Number.isFinite(t))) return null;
  const [x0, y0, b0, h0] = tall as number[];
  const x = Math.max(0, Math.floor(x0!));
  const y = Math.max(0, Math.floor(y0!));
  const maksB = Math.min(8_000, Math.floor(innhold.bredde) - x);
  const maksH = Math.min(8_000, Math.floor(innhold.hoyde) - y);
  const width = Math.min(maksB, Math.ceil(b0! - (x - x0!)));
  const height = Math.min(maksH, Math.ceil(h0! - (y - y0!)));
  if (!(width >= 1 && height >= 1)) return null;
  return { x, y, width, height };
}
