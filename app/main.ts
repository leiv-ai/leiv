/**
 * Leiv som skrivebordsapp (Electron), hovedprosessen.
 *
 *  1. Én forekomst. En ny start viser vinduet som finnes.
 *  2. Oppstartsvindu (app/oppstart.html) med nordlys og ordmerke til serveren svarer.
 *  3. Leiv-serveren som barneprosess med sin egen Node og
 *     «dist/cli.js start --skrivebord», IPC over stdio (meldingene står i protokoll.ts). Tilgangsnøkkelen forlater
 *     aldri serveren. Appen får bare engangskoder.
 *  4. Hovedvinduet på http://127.0.0.1:<port>/?kode=<engangskode>, der serveren lytter (ikke «localhost», som også kan
 *     bety ::1). Serveren sender videre til /#okt=<øktnøkkel> med
 *     sin egen CSP, som i nettleseren. Grensesnittet legger øktnøkkelen i localStorage (bundet til opprinnelse og port)
 *     og sender den som x-leiv-token. Ingen informasjonskapsel.
 *  5. HTTPS-lenker som ikke hører til Leiv, åpnes i systemnettleseren. Tilbakemelding på e-post har egen kontroll.
 *  6. Varsler (Electrons Notification, så de kommer fra «Leiv») og påloggingsoppføringen «Leiv» for serveren.
 *  7. Pen avslutning: «stopp» til serveren, vent på exit i høyst 6 s, så SIGKILL. SIGTERM avslutter på samme måte.
 *  8. Mac: kjører appen fra disk-bildet, fra Nedlastinger eller fra App Translocation, spør Leiv én gang om den skal
 *     flytte seg til Programmer (app.moveToApplicationsFolder).
 *  9. Filer: «Åpne» og «Vis i Finder» kommer fra serveren («apne-fil»), aldri
 *     som en sti fra siden. «Last ned» lagrer filadresser fra Leiv rett i Nedlastinger og sier fra til siden
 *     («leiv:nedlastet»). Filtyper som kan kjøre kode, lagres bare når brukeren sier ja, og alle filene får merket
 *     «lastet ned fra nettet». Adresser under /api/ kan aldri erstatte grensesnittet eller åpne et nytt vindu.
 *
 * Hovedprosessen henter ikke skallmiljøet (PATH). Serveren gjør det selv (src/agenter/skallmiljo.ts).
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, session, shell, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from "electron";
import { hentApphvelv, macSystemlager, migreringFraBeta, type Apphvelv } from "./hvelv.js";
import { apneSystemadresse } from "../kjoretid/systemadresse.mjs";
import { feilForLogg } from "../kjoretid/hjemmemappe.mjs";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { MeldingFraApp, MeldingTilApp } from "./protokoll.js";
import {
  appIProgrammer,
  arbeiderTekst,
  bildeAvRammeRekt,
  erVisningsadresse,
  inniVisning,
  KJORETID_KANAL,
  mellomtjenerUnntak,
  rammeNavigeringTillatt,
  serverargumenter,
  servermiljo,
  stengStavekontroll,
  tillattAdresse,
  tillattTillatelseFraRamme,
  tryggFilnavn,
  datamappe,
  serverArbeidsmappe,
  adresseFraSiden,
  APNES_IKKE_ENDRET,
  erApiAdresse,
  erNedgradering,
  flyttefeil,
  flyttegrunn,
  flyttesporsmal,
  filmerke,
  fraLeiv,
  httpsAdresse,
  ipcAvsenderGodkjent,
  ledigFilnavn,
  leivAdresse,
  Loggfil,
  merkForApning,
  nedlastingKreverSporsmal,
  nedlastingssporsmal,
  nedlastingTillatt,
  Nedlastinger,
  nyereIProgrammer,
  sammeFilUtenTider,
  oppstartsside,
  settKarantenemerke,
  sjekkApneFil,
  sjekkApneMac,
  sjekkMacpakke,
  tryggeOppstartsvalg,
  royktestbygg,
  startfeilmelding,
  tillattTillatelse,
  versjonFraPlist,
} from "./regler.js";

/** dist-app/ (preload.cjs ligger her). */
const HER = path.dirname(fileURLToPath(import.meta.url));
/**
 * app.asar i en pakket app, repoet under utvikling. I den pakkede appen leser serveren vanlige filer i app.asar.unpacked.
 */
const ROT = app.getAppPath();
const SERVERROT = app.isPackaged ? path.join(process.resourcesPath, "app.asar.unpacked") : ROT;
/** Samme mørke farge som nordlyshimmelen, så vinduene ikke blinker hvitt. */
const BAKGRUNN = "#03060f";
const APP_ID = "no.leiv.app";
const MAC = process.platform === "darwin";
const WINDOWS = process.platform === "win32";
/** Argumentet påloggingsoppføringen starter appen med på Windows: ingen vinduer, bare serveren. */
const SKJULT_ARG = "--skjult";
const LOGINVALG = WINDOWS ? { args: [SKJULT_ARG] } : {};
/**
 * Hvor lenge serveren får på å si «klar». På Windows kan kontrollen av datamappen alene ta opptil 15 sekunder
 * (`TILGANG_TIDSGRENSE_MS` i src/windowstilgang.ts), og feilen derfra skal rekke frem til brukeren.
 */
const STARTFRIST_MS = 30_000;

// Testene (og den som vil ha en egen profil) kan legge Electrons egne data et annet sted. Må skje før låsen.
if (process.env.LEIV_ELECTRON_DATA) app.setPath("userData", path.resolve(process.env.LEIV_ELECTRON_DATA));
// Røyktesten laster ned til en midlertidig mappe i stedet for brukerens Nedlastinger.
if (process.env.LEIV_ROYKTEST_NEDLASTINGER) {
  const mappe = path.resolve(process.env.LEIV_ROYKTEST_NEDLASTINGER);
  fs.mkdirSync(mappe, { recursive: true });
  app.setPath("downloads", mappe);
}

const logg = new Loggfil(path.join(datamappe(), "logg", "skrivebord.log"));

let server: ChildProcess | null = null;
let adresse: string | null = null; // http://127.0.0.1:<port>, når serveren er klar
/** Porten til visningstjeneren for figurer og HTML, når serveren er klar. */
let visport: number | null = null;
let vindu: BrowserWindow | null = null;
let oppstart: BrowserWindow | null = null;
let stopper = false;
let ferdigStoppet = false;
/** Stoppsekvensen er i gang. Den kjører bare én gang. */
let stoppStartet = false;
/** Et signal har bedt Leiv avslutte. Da er det ingen å spørre, så Leiv stopper uten dialog. */
let utenSporsmal = false;
/** Et vindu er bedt om (ny-kode er sendt), men koden har ikke kommet. */
let venterPaKode = false;
let serverfeil = "";
const ventendeArbeider: ((svar: { turer: number; kjoringer: number }) => void)[] = [];
/** Varsler må holdes i live til de er lukket, ellers kan klikk gå tapt. */
const aktiveVarsler = new Set<Notification>();

function send(m: MeldingFraApp): void {
  try {
    if (server?.connected) server.send(m);
  } catch {}
}

/* ---------- Vinduer ---------- */

function visOppstart(): void {
  if (oppstart || vindu) return;
  oppstart = new BrowserWindow({
    width: 520,
    height: 340,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    title: "Leiv",
    backgroundColor: BAKGRUNN,
    // WebGL er av: ingenting i Leiv bruker det, og en skyggelegger som henger GPU-en, kan gi svart skjerm.
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webgl: false },
  });
  oppstart.once("ready-to-show", () => oppstart?.show());
  oppstart.on("closed", () => (oppstart = null));
  // Til loggen, så røyktesten ser om vinduet ble lastet også når den ikke rekker å se det. Chromium sier
  // «did-finish-load» også for feilsiden, så feilen må stå for seg.
  oppstart.webContents.on("did-fail-load", (_e, kode, beskrivelse, url) => logg.skriv(`Oppstartsvinduet: kunne ikke laste ${url} (${beskrivelse}, ${kode}).\n`));
  oppstart.webContents.once("did-finish-load", () => logg.skriv("Oppstartsvinduet er lastet.\n"));
  void oppstart.loadFile(oppstartsside(ROT));
}

function lukkOppstart(straks = false): void {
  if (oppstart && !oppstart.isDestroyed()) {
    if (straks) oppstart.destroy();
    else oppstart.close();
  }
  oppstart = null;
}

function lagVindu(engangskode: string): void {
  if (!adresse) return;
  if (vindu) {
    void vindu.loadURL(`${adresse}/?kode=${encodeURIComponent(engangskode)}`);
    return;
  }
  vindu = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Leiv",
    backgroundColor: BAKGRUNN,
    autoHideMenuBar: !MAC,
    webPreferences: {
      preload: path.join(HER, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Stavekontroll bare på Mac, der operativsystemets egen brukes. På Windows og Linux ville Chromium lastet ned
      // ordbøker fra Google, så der er den av og uten ordbokadresse (stengStavekontroll i settTillatelser).
      spellcheck: MAC,
      // WebGL er av. Visningsrammene arver det.
      webgl: false,
      // Preload kjører også i rammene (uten Node, med sandkasse). Broen gis bare til hovedrammen, og rammer inni en
      // visningsramme får kjøretiden for visningene før sine egne skript (KJORETID_KANAL).
      nodeIntegrationInSubFrames: true,
    },
  });
  vindu.once("ready-to-show", () => {
    vindu?.show();
    lukkOppstart();
    // Røyktesten av bygg uten fjernstyring ser at vinduet kom, i loggen (app/royk-uten-fjernstyring.mjs).
    logg.skriv("Hovedvinduet vises.\n");
  });
  vindu.on("closed", () => {
    vindu = null;
  });
  void vindu.loadURL(`${adresse}/?kode=${encodeURIComponent(engangskode)}`);
}

/** Viser Leiv: fokuserer vinduet som finnes, ber om en ny kode for et nytt vindu, eller viser oppstarten. */
function visVindu(): void {
  if (!app.isReady()) return;
  if (vindu) {
    if (vindu.isMinimized()) vindu.restore();
    vindu.show();
    vindu.focus();
    return;
  }
  if (stopper) return;
  if (adresse && server) {
    if (!venterPaKode) {
      venterPaKode = true;
      send({ type: "ny-kode" });
    }
    return;
  }
  visOppstart();
}

/* ---------- Lenker, tillatelser og IPC fra siden ---------- */

function apneEksternt(url: unknown): void {
  const a = httpsAdresse(url);
  if (a) void apneSystemadresse(a).catch(() => logg.skriv("Kunne ikke åpne adressen.\n"));
}

app.on("web-contents-created", (_e, wc) => {
  // Bare Leivs egen opprinnelse vises i appen. Alt annet går til systemets nettleser, eller avvises.
  // («will-navigate» gjelder bare navigering fra siden selv, ikke loadFile/loadURL her i hovedprosessen.)
  // Leivs egne adresser under /api/ (filer, PDF-er og nedlastinger) skal aldri erstatte grensesnittet eller få et eget
  // vindu med broen. De avvises uten å åpnes andre steder. PDF-en i panelet er en <iframe>, og den gjelder ikke dette.
  wc.on("will-navigate", (e, url) => {
    if (erApiAdresse(url, adresse)) return e.preventDefault();
    if (fraLeiv(url, adresse)) return;
    e.preventDefault();
    apneEksternt(url);
  });
  // Visningsrammene: WebRTC uten egne UDP-forbindelser, og ingen ramme kan navigere
  // andre steder enn Leivs filadresser og visningstjeneren. Hovedrammen styres av «will-navigate».
  wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  wc.on("will-frame-navigate", (e) => {
    if (e.isMainFrame) return;
    if (!rammeNavigeringTillatt(e.url, adresse, visport, e.frame)) e.preventDefault();
  });
  wc.on("will-redirect", (e, url) => {
    if (!e.isMainFrame) {
      if (!rammeNavigeringTillatt(url, adresse, visport, e.frame)) e.preventDefault();
      return;
    }
    if (erApiAdresse(url, adresse)) return e.preventDefault();
    if (fraLeiv(url, adresse)) return;
    e.preventDefault();
    apneEksternt(url);
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (erApiAdresse(url, adresse)) return { action: "deny" };
    // Visningstjeneren åpnes aldri i et eget vindu eller i nettleseren.
    if (erVisningsadresse(url, visport)) return { action: "deny" };
    if (fraLeiv(url, adresse)) return { action: "allow", overrideBrowserWindowOptions: { backgroundColor: BAKGRUNN, autoHideMenuBar: !MAC } };
    apneEksternt(url);
    return { action: "deny" };
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
});

function settTillatelser(): void {
  const s = session.defaultSession;
  // Bare hovedrammen i Leivs egen side. requestingUrl er rammens adresse, så en sandkasseramme fra Leivs vert ville
  // ellers sett ut som Leiv.
  s.setPermissionRequestHandler((_wc, tillatelse, svar, detaljer) => {
    const medier = "mediaTypes" in detaljer ? (detaljer.mediaTypes as string[] | undefined) : undefined;
    svar(tillattTillatelseFraRamme(tillatelse, { hovedramme: detaljer.isMainFrame, opprinnelse: detaljer.requestingUrl }, adresse, medier));
  });
  s.setPermissionCheckHandler((_wc, tillatelse, opprinnelse, detaljer) => {
    const medietype = (detaljer as { mediaType?: string } | undefined)?.mediaType;
    return tillattTillatelseFraRamme(tillatelse, { hovedramme: detaljer.isMainFrame, opprinnelse }, adresse, medietype && medietype !== "unknown" ? [medietype] : undefined);
  });
  // Skjermdeling og enheter (USB, seriell, HID) får aldri noen.
  s.setDisplayMediaRequestHandler((_r, svar) => svar({}));
  s.setDevicePermissionHandler(() => false);
  stengStavekontroll(s, MAC);
  // Filene brukeren har sett, skal ikke ligge igjen i Chromiums buffer på disk. Filsvarene har «no-store», og en buffer
  // fra en eldre versjon tømmes ved oppstart.
  void s.clearCache().catch(() => {});
}

/**
 * Sesjonsbrannmuren for visningsrammene. Settes når serveren har sagt «klar» og
 * før hovedvinduet laster: en død mellomtjener for alt utenom Leiv og visningstjeneren (også loopback), DNS bare over
 * HTTPS mot en tjener som ikke finnes, og `webRequest` som stopper alt annet. Leivs side bruker ikke nett utenom sin
 * egen opprinnelse, så det koster ingenting.
 */
let brannmurSatt = false;
async function settBrannmur(port: number): Promise<void> {
  const s = session.defaultSession;
  // « LeivApp/» i User-Agent: visningstjeneren leverer agentens HTML bare til appen.
  if (!/ LeivApp\//.test(s.getUserAgent())) s.setUserAgent(`${s.getUserAgent()} LeivApp/${app.getVersion()}`);
  await s.setProxy({ proxyRules: "http://127.0.0.1:9", proxyBypassRules: mellomtjenerUnntak(port, visport) });
  app.configureHostResolver({ secureDnsMode: "secure", secureDnsServers: ["https://127.0.0.1:9/dns-query"] });
  if (brannmurSatt) return;
  brannmurSatt = true;
  const oppstartsfil = oppstartsside(ROT);
  s.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (d, svar) => {
    const tillatt = tillattAdresse(d.url, adresse, visport, oppstartsfil);
    if (!tillatt) logg.skriv(`Brannmur: stoppet ${d.resourceType}.\n`);
    svar({ cancel: !tillatt });
  });
}

/** IPC tas bare imot fra hovedrammen i Leivs egen side. */
function sjekkAvsender(e: IpcMainInvokeEvent): void {
  if (!ipcAvsenderGodkjent(e.senderFrame, adresse)) throw new Error("Ukjent avsender.");
}

/* ---------- Nedlasting til Nedlastinger ---------- */

/** Nedlastingene som er lagret, så siden kan be om «Vis i Finder» med id (siden sender aldri en sti). */
const nedlastinger = new Nedlastinger(20);
/** Stier som en nedlasting som pågår, skal lagres til. To nedlastinger av samme fil får da hvert sitt navn. */
const reserverte = new Set<string>();

/** Filadresser brukeren har sagt ja til å lagre etter spørsmålet om filtypen, med fristen. Brukes én gang. */
const godkjenteNedlastinger = new Map<string, number>();

/**
 * Spør før en fil som kan kjøre kode, lagres. Svarer brukeren «Lagre i Nedlastinger», lastes adressen ned på nytt, og
 * denne gangen lagres den.
 */
async function sporOmNedlasting(url: string, navn: string): Promise<void> {
  const valg = { type: "warning" as const, ...nedlastingssporsmal(navn), defaultId: 0, cancelId: 0, noLink: true };
  const { response } = vindu && !vindu.isDestroyed() ? await dialog.showMessageBox(vindu, valg) : await dialog.showMessageBox(valg);
  if (response !== 1 || !nedlastingTillatt(url, adresse)) return;
  godkjenteNedlastinger.set(url, Date.now() + 60_000);
  session.defaultSession.downloadURL(url);
}

/**
 * «Last ned» i Filer og på filkortene: filadresser fra Leiv (/api/fil/…) lagres rett i Nedlastinger uten dialog,
 * med «navn (2).pdf» når navnet er tatt. Programmer, skript og andre filtyper som kan kjøre kode (nedlastingKreverSporsmal),
 * lagres bare når brukeren har sagt ja. Filen får merket «lastet ned fra nettet» (settKarantenemerke). Deretter får siden
 * «leiv:nedlastet» med en id og navnet, og viser «Lagret i Nedlastinger» med «Vis i Finder». Andre nedlastinger avvises.
 */
function settNedlasting(): void {
  session.defaultSession.on("will-download", (e, item, wc) => {
    if (!nedlastingTillatt(item.getURL(), adresse)) {
      e.preventDefault();
      return;
    }
    const frist = godkjenteNedlastinger.get(item.getURL()) ?? 0;
    godkjenteNedlastinger.delete(item.getURL());
    if (nedlastingKreverSporsmal(item.getFilename()) && frist < Date.now()) {
      e.preventDefault();
      void sporOmNedlasting(item.getURL(), item.getFilename());
      return;
    }
    let sti: string;
    try {
      const mappe = app.getPath("downloads");
      fs.mkdirSync(mappe, { recursive: true });
      sti = ledigFilnavn(mappe, item.getFilename(), (s) => reserverte.has(s) || fs.existsSync(s));
    } catch (feil) {
      logg.skriv(`Nedlasting: fant ikke Nedlastinger (${feilForLogg(feil)}).\n`);
      e.preventDefault();
      return;
    }
    reserverte.add(sti);
    item.setSavePath(sti);
    item.once("done", (_e, tilstand) => {
      reserverte.delete(sti);
      // Uten filnavnet: navn på dokumenter kan ha navn og saksnumre i seg, og loggen deles gjerne.
      if (tilstand !== "completed") {
        logg.skriv(`Nedlasting: ${tilstand}.\n`);
        return;
      }
      // Merket settes før siden får vite om filen og kan tilby «Vis i Finder».
      void settKarantenemerke(sti).then((merke) => {
        if (merke === "feil") logg.skriv("Nedlasting: fikk ikke satt merket «lastet ned fra nettet».\n");
        const id = nedlastinger.legg(sti);
        // Til hovedvinduet: nedlastingen kan også komme fra PDF-visningen, som er en egen WebContents.
        const mottaker = vindu && !vindu.isDestroyed() ? vindu.webContents : wc;
        if (mottaker && !mottaker.isDestroyed()) mottaker.send("leiv:nedlastet", { id, navn: path.basename(sti) });
      });
    });
  });
}

/**
 * «Lagre bilde» av en interaktiv side: et skjermbilde av rektangelet i Leivs eget
 * vindu, lagret i Nedlastinger. Bare hovedrammen kan be om det, og rammen selv er ikke med i flyten.
 */
ipcMain.handle("leiv:bilde-av-ramme", async (e, inn: unknown) => {
  sjekkAvsender(e);
  const v = vindu && !vindu.isDestroyed() ? vindu : null;
  if (!v || !inn || typeof inn !== "object") return { ok: false, feil: "Fant ikke vinduet." };
  const r = inn as { x?: unknown; y?: unknown; bredde?: unknown; hoyde?: unknown; navn?: unknown };
  const [bredde, hoyde] = v.getContentSize();
  const rekt = bildeAvRammeRekt(r, { bredde: bredde!, hoyde: hoyde! });
  if (!rekt) return { ok: false, feil: "Ugyldig område." };
  try {
    const bilde = await v.webContents.capturePage(rekt);
    const mappe = app.getPath("downloads");
    fs.mkdirSync(mappe, { recursive: true });
    const navn = tryggFilnavn(`${typeof r.navn === "string" && r.navn.trim() ? r.navn.trim().replace(/\.png$/i, "") : "visning"}.png`);
    const sti = ledigFilnavn(mappe, navn, (s) => reserverte.has(s) || fs.existsSync(s));
    fs.writeFileSync(sti, bilde.toPNG(), { flag: "wx" });
    await settKarantenemerke(sti);
    const id = nedlastinger.legg(sti);
    v.webContents.send("leiv:nedlastet", { id, navn: path.basename(sti) });
    return { ok: true };
  } catch (feil) {
    return { ok: false, feil: feil instanceof Error ? feil.message : String(feil) };
  }
});

// En visningsramme som krasjer (for eksempel en minnebombe), logges. Grensesnittet ser det som manglende livstegn.
app.on("render-process-gone", (_e, _wc, detaljer) => {
  logg.skriv(`Visning: en prosess stoppet (${detaljer.reason}, kode ${detaljer.exitCode}).\n`);
});

/**
 * Kjøretiden for visningene til rammer inni en visningsramme (nestede rammer i agentens HTML). Preload spør synkront når
 * rammen får et nytt dokument, og kjører svaret i rammen før sidens egne skript. Rammer som ikke ligger i en visning,
 * får null. Mangler kjøretiden, stoppes innlastingen av rammen i stedet.
 */
let kjoretid: string | null = null;
function lesKjoretid(): string {
  if (kjoretid === null) {
    try {
      kjoretid = fs.readFileSync(path.join(ROT, "dist", "visning", "kjoretid.js"), "utf8");
    } catch {
      kjoretid = "window.stop();";
    }
  }
  return kjoretid;
}
ipcMain.on(KJORETID_KANAL, (e) => {
  try {
    e.returnValue = inniVisning(e.senderFrame, visport) ? lesKjoretid() : null;
  } catch {
    e.returnValue = "window.stop();";
  }
});

ipcMain.handle("leiv:velg-mappe", async (e) => {
  sjekkAvsender(e);
  const valg = { title: "Velg arbeidsmappe", buttonLabel: "Velg", properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] };
  const svar = vindu ? await dialog.showOpenDialog(vindu, valg) : await dialog.showOpenDialog(valg);
  return svar.canceled ? null : (svar.filePaths[0] ?? null);
});
ipcMain.handle("leiv:dokumentmappe", (e) => {
  sjekkAvsender(e);
  return app.getPath("documents");
});
ipcMain.handle("leiv:apne-eksternt", (e, url: unknown) => {
  sjekkAvsender(e);
  // https generelt, og bare mailto-adressen til tilbakemeldingen (se adresseFraSiden).
  const a = adresseFraSiden(url);
  if (a) return apneSystemadresse(a);
});
ipcMain.handle("leiv:vis-nedlasting", (e, id: unknown) => {
  sjekkAvsender(e);
  const sti = nedlastinger.hent(id);
  if (sti && fs.existsSync(sti)) shell.showItemInFolder(sti);
});

/* ---------- «Åpne» og «Vis i Finder» fra serveren ---------- */

/**
 * «apne-fil» fra serveren: serveren har kontrollert roten og de sperrede stiene, appen kontrollerer stien en gang
 * til og åpner filen i standardprogrammet eller viser den i Finder eller Filutforsker. Bare når brukeren har trykket.
 */
async function apneFil(m: Extract<MeldingTilApp, { type: "apne-fil" }>): Promise<void> {
  const svar = (ok: boolean, feil?: string) => send({ type: "apne-fil-svar", id: m.id, ok, ...(feil ? { feil } : {}) });
  // macOS: ikke filer som er bundet til et bestemt program (sjekkApneMac), så «Åpne» alltid gir standardprogrammet.
  // Windows: regneark, tabeller og Office-dokumenter får merket «lastet ned fra nettet» først, så de åpnes i beskyttet
  // visning (merkForApning).
  // Filen åpnes bare hvis den er den samme etter kontrollene som da de startet (`filmerke`): en endring av kjørebiten,
  // programvalget eller selve filen mens kontrollene kjører, stopper «Åpne». Merket «lastet ned fra nettet» settes
  // etter denne sammenligningen. På Windows endrer NTFS tidsstemplene til filen når Zone.Identifier skrives, så etter
  // merkingen sammenlignes bare enhet, inode, modus og størrelse (`sammeFilUtenTider`).
  const merke = typeof m.sti === "string" ? filmerke(m.sti) : null;
  const feil = sjekkApneFil(m, datamappe()) ?? (m.handling === "apne" ? await sjekkApneMac(m.sti) : null);
  if (feil) return svar(false, feil);
  try {
    if (m.handling === "apne") {
      if (merke === null || filmerke(m.sti) !== merke) return svar(false, APNES_IKKE_ENDRET);
      const merkefeil = await merkForApning(m.sti);
      if (merkefeil) return svar(false, merkefeil);
      if (!sammeFilUtenTider(filmerke(m.sti), merke)) return svar(false, APNES_IKKE_ENDRET);
      // openPath gir en tom tekst når det gikk, ellers feilteksten fra operativsystemet.
      const f = await shell.openPath(m.sti);
      return f ? svar(false, f.slice(0, 300)) : svar(true);
    }
    shell.showItemInFolder(m.sti);
    svar(true);
  } catch (e) {
    svar(false, (e instanceof Error ? e.message : String(e)).slice(0, 300));
  }
}

/* ---------- Varsler og påloggingsoppføringen ---------- */

function visVarsel(m: Extract<MeldingTilApp, { type: "varsel" }>): void {
  let svart = false;
  const svar = (levert: boolean, grunn?: string) => {
    if (svart) return;
    svart = true;
    send({ type: "varsel-levert", id: m.id, levert, ...(grunn ? { grunn } : {}) });
  };
  if (!Notification.isSupported()) return svar(false, "Varsler støttes ikke på denne maskinen.");
  try {
    const n = new Notification({ title: String(m.tittel).slice(0, 100) || "Leiv", body: String(m.tekst).slice(0, 300) });
    aktiveVarsler.add(n);
    const glem = setTimeout(() => aktiveVarsler.delete(n), 10 * 60_000);
    n.on("show", () => svar(true));
    n.on("failed", (_e, feil) => svar(false, String(feil).slice(0, 200)));
    n.on("click", () => visVindu());
    n.on("close", () => {
      clearTimeout(glem);
      aktiveVarsler.delete(n);
    });
    n.show();
    // macOS og Linux sier ikke alltid fra. Uten feil regnes varselet som levert.
    setTimeout(() => svar(true), 3000);
  } catch (e) {
    svar(false, e instanceof Error ? e.message : String(e));
  }
}

function autostart(m: Extract<MeldingTilApp, { type: "autostart" }>): void {
  const svar = (s: { pa: boolean; stottet: boolean; feil?: string; merknad?: string }) => send({ type: "autostart-svar", id: m.id, ...s });
  if (!MAC && !WINDOWS) return svar({ pa: false, stottet: false });
  try {
    // Oppføringen heter «Leiv» (navnet på appen på Mac, registerverdien på Windows).
    if (m.handling !== "status") app.setLoginItemSettings({ openAtLogin: m.handling === "pa", name: "Leiv", ...LOGINVALG });
    const s = app.getLoginItemSettings(LOGINVALG);
    const merknad = s.status === "requires-approval" ? "macOS må godkjenne den først under Systeminnstillinger › Generelt › Påloggingsobjekter." : undefined;
    svar({ pa: s.openAtLogin, stottet: true, ...(merknad ? { merknad } : {}) });
  } catch (e) {
    svar({ pa: false, stottet: true, feil: e instanceof Error ? e.message : String(e) });
  }
}

/* ---------- Flytt til Programmer (Mac) ---------- */

/** Husker at brukeren er spurt, så spørsmålet kommer bare én gang (Electrons egne data, ikke ~/.leiv). */
function flyttingSpurtFil(): string {
  return path.join(app.getPath("userData"), "flytting-spurt.json");
}

/** Versjonen av Leiv som allerede ligger i Programmer (fra Info.plist), eller undefined. */
function versjonIProgrammer(): string | undefined {
  const mappe = appIProgrammer(process.execPath);
  if (!mappe) return undefined;
  try {
    return versjonFraPlist(fs.readFileSync(path.join(mappe, "Contents", "Info.plist"), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Kjører den pakkede Mac-appen fra disk-bildet, fra Nedlastinger eller fra App Translocation, spør Leiv én gang om den
 * skal flytte seg til Programmer. Gir true når flyttingen er i gang: Electron avslutter da appen og starter den på nytt
 * fra Programmer, så resten av oppstarten skal ikke kjøre. Alle feil gir en melding, og Leiv starter som vanlig.
 * LEIV_IKKE_FLYTT=1 slår spørsmålet av (for røyktester som kjører appen fra et dmg-volum).
 */
async function tilbyFlytting(): Promise<boolean> {
  if (!MAC || !app.isPackaged || process.env.LEIV_IKKE_FLYTT === "1") return false;
  let grunn: ReturnType<typeof flyttegrunn>;
  try {
    if (app.isInApplicationsFolder()) return false;
    grunn = flyttegrunn(process.execPath);
    if (!grunn || fs.existsSync(flyttingSpurtFil())) return false;
  } catch (e) {
    logg.skriv(`Flytting: kunne ikke se hvor appen ligger: ${feilForLogg(e)}\n`);
    return false;
  }
  const husk = (svar: string) => {
    try {
      fs.mkdirSync(path.dirname(flyttingSpurtFil()), { recursive: true });
      fs.writeFileSync(flyttingSpurtFil(), JSON.stringify({ spurt: new Date().toISOString(), grunn, svar }));
    } catch {}
  };
  const tekst = flyttesporsmal(grunn);
  const { response } = await dialog.showMessageBox({ type: "question", ...tekst, defaultId: 0, cancelId: 1, noLink: true });
  if (response !== 0) {
    husk("ikke-na");
    return false;
  }
  logg.skriv(`Flytting: flytter appen til Programmer fra ${process.execPath} (${grunn}).\n`);
  try {
    // Finnes det en Leiv i Programmer fra før, legges den i papirkurven (Electrons standard), men bare når den ikke er
    // nyere enn denne. Kjører den, får den fokus, og denne avslutter.
    let nyere: string | undefined;
    const flyttet = app.moveToApplicationsFolder({
      conflictHandler: (konflikt) => {
        if (konflikt === "existsAndRunning") return true;
        const der = versjonIProgrammer();
        if (!erNedgradering(app.getVersion(), der)) return true;
        nyere = der;
        return false;
      },
    });
    if (flyttet) return true;
    if (nyere) {
      husk("nyere-finnes");
      await dialog.showMessageBox({ type: "info", ...nyereIProgrammer(nyere, app.getVersion()), noLink: true });
      return false;
    }
    // false: brukeren avbrøt godkjenningen (passordet). Da spør vi ikke igjen.
    husk("avbrutt");
    return false;
  } catch (e) {
    husk("feil");
    logg.skriv(`Flytting: ${feilForLogg(e)}\n`);
    await dialog.showMessageBox({ type: "warning", message: "Leiv kunne ikke flytte seg til Programmer", detail: flyttefeil(e), buttons: ["OK"], noLink: true });
    return false;
  }
}

/** Om appen ble startet av påloggingsoppføringen. Da vises ingen vinduer før brukeren åpner Leiv. */
function startetSkjult(): boolean {
  if (process.env.LEIV_SKJULT === "1" || process.argv.includes(SKJULT_ARG)) return true;
  if (!MAC) return false;
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin;
  } catch {
    return false;
  }
}

/* ---------- Serveren ---------- */

/** npm-cli.js som følger med appen, til installasjon av talepakken. */
function npmCli(): string {
  return app.isPackaged ? path.join(process.resourcesPath, "npm", "bin", "npm-cli.js") : path.join(ROT, "node_modules", "npm", "bin", "npm-cli.js");
}

function feilOgAvslutt(grunn: string, kategori: "programfiler" | "nøkkellager" | "tjeneste" | "nettsperre" = "tjeneste"): void {
  if (stopper) return;
  stopper = true;
  logg.skriv(`Oppstartsfeil: ${kategori}.\n`);
  adresse = null;
  visport = null;
  // Feilboksen blokkerer. Lukk vinduer og fjern tilgangen til tjenesten før den vises.
  for (const v of BrowserWindow.getAllWindows()) v.destroy();
  dialog.showErrorBox("Leiv kunne ikke starte", startfeilmelding(grunn, logg.fil));
  if (server && server.exitCode === null) server.kill();
  ferdigStoppet = true;
  app.quit();
}

async function startServer(skjult: boolean): Promise<void> {
  logg.skriv(`\n--- Leiv ${app.getVersion()} starter ${new Date().toISOString()} (${process.platform} ${process.arch}, Electron ${process.versions.electron}) ---\n`);
  // LEIV_PORT: første port å prøve (standard 4790–4799). Nyttig i tester og når 4790 brukes av noe annet.
  const port = /^\d{2,5}$/.test(process.env.LEIV_PORT ?? "") ? ["--port", String(process.env.LEIV_PORT)] : [];
  // Under utvikling peker npm_node_execpath på Node-programmet som startet npm run app.
  const node = app.isPackaged
    ? path.join(process.resourcesPath, "node", WINDOWS ? "node.exe" : "node")
    : process.env.npm_node_execpath;
  if (!node || !path.isAbsolute(node)) {
    feilOgAvslutt("Fant ikke Node.js for utvikling. Start Leiv med «npm run app».");
    return;
  }
  let hvelv: Apphvelv | undefined;
  if (MAC && app.isPackaged) {
    logg.skriv("Venter på nøkkellageret.\n");
    try {
      hvelv = await hentApphvelv(datamappe(), path.join(app.getPath("appData"), "no.leiv.app.nokkelhvelv"), macSystemlager(process.resourcesPath),
        migreringFraBeta(process.resourcesPath), (steg, grunn) => logg.skriv(`Hvelvkontroll: ${steg}${grunn ? " (" + grunn + ")" : ""}.\n`));
    } catch (e) {
      feilOgAvslutt(e instanceof Error ? e.message : "Leiv kunne ikke åpne nøkkellageret.", "nøkkellager");
      return;
    }
    logg.skriv("Nøkkellageret er klart.\n");
  }
  const barn = spawn(node, serverargumenter(SERVERROT, port), {
    // Windows slår opp programmer uten sti i arbeidsmappen før PATH, og agenten kan skrive i hjemmemappen. Der starter
    // serveren derfor i System32 (se src/systemprogram.ts). SystemRoot brukes bare når den er en absolutt sti, som i `systemrot`.
    // På Mac og Linux starter den i Leivs datamappe, ikke i hjemmemappen (se `serverArbeidsmappe`).
    cwd: process.platform === "win32" ? path.win32.join((/^[a-zA-Z]:\\/.test(process.env.SystemRoot ?? "") && process.env.SystemRoot) || "C:\\Windows", "System32") : serverArbeidsmappe(),
    env: {
      ...servermiljo(process.env, app.isPackaged ? SERVERROT : undefined),
      LEIV_SKRIVEBORD: "1",
      LEIV_APPHVELV: hvelv ? "1" : "",
      LEIV_APPVERSJON: app.getVersion(),
      LEIV_NPM_CLI: npmCli(),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });
  server = barn;
  const speil = !app.isPackaged; // under utvikling: også til terminalen
  barn.stdout?.on("data", (d: Buffer) => {
    logg.skriv(d);
    if (speil) process.stdout.write(d);
  });
  barn.stderr?.on("data", (d: Buffer) => {
    logg.skriv(d);
    if (speil) process.stderr.write(d);
  });

  const frist = setTimeout(() => feilOgAvslutt(serverfeil || `Leiv-tjenesten svarte ikke innen ${STARTFRIST_MS / 1000} sekunder.`), STARTFRIST_MS);

  barn.on("message", (r: unknown) => {
    const m = r as MeldingTilApp;
    if (server !== barn && m?.type !== "feil") return;
    switch (m?.type) {
      case "be-om-hvelv":
        if (hvelv && barn.connected) {
          barn.send({ type: "apphvelv", ...hvelv } satisfies MeldingFraApp);
          hvelv = undefined;
        }
        return;
      case "klar":
        clearTimeout(frist);
        adresse = leivAdresse(m.port);
        visport = typeof m.visport === "number" && Number.isInteger(m.visport) && m.visport > 0 && m.visport < 65536 ? m.visport : null;
        logg.skriv(`Klar på ${adresse} (Leiv ${m.versjon}${visport ? `, visningstjeneren på ${visport}` : ""}).\n`);
        if (stoppStartet) {
          // Avslutningen begynte før tjenesten lyttet etter meldinger. Be den stoppe nå, og ikke vis noe vindu.
          send({ type: "stopp" });
          return;
        }
        // Brannmuren settes før hovedvinduet laster.
        void settBrannmur(m.port).then(
          () => {
            if (server === barn && !stopper && (!skjult || oppstart)) lagVindu(m.engangskode);
          },
          (e) => feilOgAvslutt(`Kunne ikke sette opp nettsperren for visningene (${e instanceof Error ? e.message : String(e)}).`, "nettsperre"),
        );
        return;
      case "feil":
        serverfeil = String(m.melding ?? "");
        return;
      case "kode":
        venterPaKode = false;
        lagVindu(m.engangskode);
        return;
      case "apne-ekstern":
        apneEksternt(m.url);
        return;
      case "arbeider":
        for (const f of ventendeArbeider.splice(0)) f({ turer: Number(m.turer) || 0, kjoringer: Number(m.kjoringer) || 0 });
        return;
      case "varsel":
        visVarsel(m);
        return;
      case "autostart":
        autostart(m);
        return;
      case "apne-fil":
        void apneFil(m);
        return;
    }
  });
  barn.on("error", (e) => feilOgAvslutt(`Kunne ikke starte Leiv-tjenesten (${e.message}).`));
  barn.on("exit", (kode, signal) => {
    clearTimeout(frist);
    server = null;
    const varKlar = adresse !== null;
    // Portene tilhører ikke lenger Leiv. Slutt å godta navigering og meldinger før vi venter på siste feilmelding.
    adresse = null;
    visport = null;
    logg.skriv(`--- Leiv-tjenesten avsluttet (kode ${kode ?? "–"}${signal ? `, ${signal}` : ""}) ---\n`);
    if (stopper) return;
    // «exit» kan komme før de siste IPC-meldingene (for eksempel «feil»). Vent litt, så meldingen kommer med.
    setTimeout(() => feilOgAvslutt(serverfeil || (varKlar ? "Leiv-tjenesten stoppet uventet." : "Leiv-tjenesten stoppet under oppstarten.")), 200);
  });
}

/** Spør serveren om noe pågår. Svarer den ikke innen ett sekund, regnes det som ingenting. */
function sporArbeider(): Promise<{ turer: number; kjoringer: number }> {
  if (!server?.connected) return Promise.resolve({ turer: 0, kjoringer: 0 });
  return new Promise((resolve) => {
    const tid = setTimeout(() => resolve({ turer: 0, kjoringer: 0 }), 1000);
    ventendeArbeider.push((svar) => {
      clearTimeout(tid);
      resolve(svar);
    });
    send({ type: "arbeider?" });
  });
}

/* ---------- Meny (norsk) ---------- */

function settMeny(): void {
  const utvikling = !app.isPackaged;
  const mal: MenuItemConstructorOptions[] = [
    ...(MAC
      ? [
          {
            label: "Leiv",
            submenu: [
              { role: "about", label: "Om Leiv" },
              { type: "separator" },
              { role: "services", label: "Tjenester" },
              { type: "separator" },
              { role: "hide", label: "Skjul Leiv" },
              { role: "hideOthers", label: "Skjul andre" },
              { role: "unhide", label: "Vis alle" },
              { type: "separator" },
              { role: "quit", label: "Avslutt Leiv" },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : [{ label: "Fil", submenu: [{ role: "quit", label: "Avslutt" }] } satisfies MenuItemConstructorOptions]),
    {
      label: "Rediger",
      submenu: [
        { role: "undo", label: "Angre" },
        { role: "redo", label: "Gjør om" },
        { type: "separator" },
        { role: "cut", label: "Klipp ut" },
        { role: "copy", label: "Kopier" },
        { role: "paste", label: "Lim inn" },
        { role: "selectAll", label: "Merk alt" },
      ],
    },
    {
      label: "Vis",
      submenu: [
        { role: "resetZoom", label: "Faktisk størrelse" },
        { role: "zoomIn", label: "Forstørr" },
        { role: "zoomOut", label: "Forminsk" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Fullskjerm" },
        ...(utvikling ? ([{ type: "separator" }, { role: "reload", label: "Last inn på nytt" }, { role: "toggleDevTools", label: "Utviklerverktøy" }] as MenuItemConstructorOptions[]) : []),
      ],
    },
    {
      label: "Vindu",
      submenu: [
        { role: "minimize", label: "Minimer" },
        ...(MAC ? ([{ role: "zoom", label: "Zoom" }, { type: "separator" }, { role: "front", label: "Legg alle foran" }] as MenuItemConstructorOptions[]) : []),
        { role: "close", label: "Lukk vindu" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(mal));
}

/* ---------- Livsløpet ---------- */

function start(): void {
  if (WINDOWS) app.setAppUserModelId(APP_ID);
  app.setAboutPanelOptions?.({ applicationName: "Leiv", applicationVersion: app.getVersion(), copyright: "MIT-lisens" });

  let vinduVenter = false;
  const huskVindu = () => { vinduVenter = true; };
  app.on("second-instance", huskVindu);

  app.whenReady().then(async () => {
    if (MAC && app.isPackaged) {
      try {
        await sjekkMacpakke(process.resourcesPath);
      } catch {
        feilOgAvslutt("Mac-en kan ikke bekrefte at programfilene er intakte. Last ned Leiv på nytt fra utgivelsessiden.", "programfiler");
        return;
      }
    }
    settTillatelser();
    settNedlasting();
    settMeny();
    app.off("second-instance", huskVindu);
    app.on("second-instance", visVindu);
    app.on("activate", visVindu);
    const skjult = !vinduVenter && startetSkjult();
    // Ikke når påloggingsoppføringen starter Leiv: da skal ingenting dukke opp.
    if (!skjult && (await tilbyFlytting().catch(() => false))) return;
    if (!skjult) visOppstart();
    try { await startServer(skjult); }
    catch (e) { feilOgAvslutt(e instanceof Error ? e.message : "Leiv kunne ikke starte tjenesten."); }
  });

  // Mac: et lukket vindu avslutter ikke appen, så planlagte oppgaver går videre. Windows: appen avsluttes.
  app.on("window-all-closed", () => {
    if (!MAC && !stopper) app.quit();
  });

  // Electron på Mac avslutter ved SIGTERM uten «before-quit», så tjenesten ble ikke stoppet pent.
  // Et nytt signal mens Leiv stopper, avslutter med en gang.
  process.on("SIGTERM", () => {
    if (utenSporsmal) {
      server?.kill("SIGKILL");
      app.exit(1);
      return;
    }
    utenSporsmal = true;
    if (stopper) stoppOgAvslutt();
    else app.quit();
  });

  app.on("before-quit", (e) => {
    if (ferdigStoppet || !server) return;
    e.preventDefault();
    if (stopper) return;
    stopper = true;
    void (async () => {
      const { turer, kjoringer } = utenSporsmal ? { turer: 0, kjoringer: 0 } : await sporArbeider();
      const tekst = stoppStartet ? "" : arbeiderTekst(turer, kjoringer);
      if (tekst) {
        const valg = { type: "question" as const, buttons: ["Avslutt", "Avbryt"], defaultId: 1, cancelId: 1, message: "Avslutte Leiv?", detail: tekst, noLink: true };
        const { response } = vindu ? await dialog.showMessageBox(vindu, valg) : await dialog.showMessageBox(valg);
        // Et signal kan ha startet avslutningen mens dialogen var åpen.
        if (stoppStartet) return;
        if (response !== 0) {
          stopper = false;
          if (!vindu) visVindu(); // Windows: vinduet var allerede lukket
          return;
        }
      }
      stoppOgAvslutt();
    })();
  });
}

/**
 * Stopper tjenesten og avslutter appen. Tjenesten gir seg selv etter 5 sekunder. Svarer den fortsatt ikke,
 * drepes den, og appen avslutter likevel.
 */
function stoppOgAvslutt(): void {
  if (stoppStartet) return;
  stoppStartet = true;
  stopper = true;
  const ferdig = () => {
    if (ferdigStoppet) return;
    ferdigStoppet = true;
    // Etter et signal kan en dialog stå åpen. app.exit lukker uten å vente på den.
    if (utenSporsmal) app.exit(0);
    else app.quit();
  };
  const barn = server;
  if (!barn) {
    ferdig();
    return;
  }
  const nod = setTimeout(() => {
    barn.kill("SIGKILL");
    setTimeout(ferdig, 1000);
  }, 6000);
  barn.once("exit", () => {
    clearTimeout(nod);
    ferdig();
  });
  send({ type: "stopp" });
  if (!barn.connected) barn.kill();
}

// Før «ready»: Chromium åpner DevTools-protokollen først etter at denne filen er kjørt, så appen avslutter før noe kan
// koble seg til. Fjernstyringsvalgene godtas bare i røyktestbygg (app/regler.ts).
if (app.isPackaged && !tryggeOppstartsvalg(navn => app.commandLine.hasSwitch(navn), royktestbygg(path.join(ROT, "package.json")))) {
  app.exit(1);
} else if (app.requestSingleInstanceLock()) start();
else app.quit();
