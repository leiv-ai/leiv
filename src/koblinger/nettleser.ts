/**
 * Leivs nettleser kjører i en egen profil. Planlagte oppgaver får en midlertidig profil uten lagrede innlogginger.
 * Nettlesernettet begrenser hver forbindelse. Verktøylaget vurderer i tillegg navigering, filer og brukerhandlinger.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATAMAPPE } from "../stier.js";
import type { Kobling, McpOppsett, NettleserOppsett } from "./typer.js";

/** Låst versjon av Playwright MCP. Oppgraderes bevisst, aldri @latest. */
export const PLAYWRIGHT_MCP_VERSJON = "0.0.86";
export const PLAYWRIGHT_MCP_PAKKE = `@playwright/mcp@${PLAYWRIGHT_MCP_VERSJON}`;

/** Utvidelsen som trengs for «Min Chrome». */
export const PLAYWRIGHT_UTVIDELSE = {
  navn: "Playwright Extension",
  utgiver: "Playwright Team (Microsoft)",
  id: "mmlmfjhmonkocbjadbfplnigmagldckm",
  lenke: "https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm",
} as const;

/** Utvidelsen som trengs for «Claude in Chrome». */
export const CLAUDE_UTVIDELSE = {
  navn: "Claude",
  utgiver: "Anthropic",
  minsteVersjon: "1.0.36",
  lenke: "https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn",
} as const;

/** Navnet og fargen på fanegruppen agenten får i «Min Chrome». */
export const FANEGRUPPE = { navn: "Leiv", farge: "blue" } as const;

const NETTLESERE = ["chrome", "msedge", "chromium"] as const;
type Nettleser = NettleserOppsett["nettleser"];

/** Feil med en norsk melding som kan vises direkte. */
export class NettleserFeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "NettleserFeil";
  }
}

/** Mappene Leivs egen nettleser bruker. */
export function nettleserstier(hjem: string): { profil: string; utdata: string } {
  return {
    profil: path.join(hjem, "nettleser", "profil"),
    utdata: path.join(hjem, "nettleser", "utdata"),
  };
}

function velgNettleser(verdi: unknown): Nettleser {
  if (verdi === undefined || verdi === null || verdi === "") return "chrome";
  if (typeof verdi === "string" && (NETTLESERE as readonly string[]).includes(verdi)) return verdi as Nettleser;
  throw new NettleserFeil(`Ukjent nettleser: «${String(verdi)}». Velg Chrome, Edge eller Chromium.`);
}

export const NETTLESERUTVIDELSE = "Bruk «Leivs egen nettleser» under Koblinger. Leiv kan bare kontrollere nettverkstilgangen i en nettleser som Leiv starter selv.";

/** Grunnargumentene til nettleseren. Ved oppstart legger nettleserOppsettForLeiv til nettverksinnstillingene. */
export function nettleserOppsett(k: Kobling, valg: { planlagt: boolean; hjem: string }): McpOppsett {
  const n = k.nettleser;
  if (k.type !== "nettleser" || !n) throw new NettleserFeil(`Koblingen «${k.navn}» er ikke en nettleserkobling.`);
  if (!valg.hjem) throw new NettleserFeil("Mangler Leivs datamappe for nettleserprofilen.");
  if (n.modus !== "egen-profil" || n.claudeInChrome) throw new NettleserFeil(NETTLESERUTVIDELSE);
  const stier = nettleserstier(valg.hjem);
  const argumenter = ["-y", PLAYWRIGHT_MCP_PAKKE, "--browser", velgNettleser(n.nettleser)];
  if (valg.planlagt) argumenter.push("--headless", "--isolated");
  else argumenter.push("--user-data-dir", stier.profil);
  argumenter.push("--output-dir", stier.utdata);
  // Verktøy som nettsiden selv registrerer (WebMCP), blir ikke verktøy for agenten. Se også `KJENTE_PLAYWRIGHT`.
  argumenter.push("--no-webmcp");
  return { transport: "stdio", kommando: "npx", argumenter };
}

/* ---------- Verktøy: sperring, navigering og lesing ---------- */

/**
 * Playwright-verktøy som kjører vilkårlig kode.
 * - browser_run_code_unsafe: kjører JavaScript i selve Playwright-prosessen (tilsvarer full kodekjøring på maskinen).
 *   Det er på som standard i Playwright MCP.
 * - browser_evaluate: kjører JavaScript på nettsiden, med brukerens innlogging på nettstedet.
 */
const SPERREDE_PLAYWRIGHT = ["browser_run_code_unsafe", "browser_evaluate", "browser_get_config"] as const;

/**
 * Claude in Chrome-verktøy som sperres.
 * - javascript_tool: kjører JavaScript på nettsiden, med brukerens innlogging på nettstedet.
 * - browser_batch: kjører en liste med handlinger (`actions: [{ name, input }]`) i ett kall, også navigate og
 *   javascript_tool. Leiv må vurdere hver handling for seg (domenesjekk for navigering, sperring av kode), og
 *   «Tillat alltid» for en batch ville gjort alle senere batcher frie. Claude Code nekter heller ikke
 *   javascript_tool inne i en batch selv om verktøyet står i --disallowedTools. Agenten gjør derfor handlingene
 *   som egne kall.
 */
const SPERREDE_CLAUDE_IN_CHROME = ["javascript_tool", "browser_batch"] as const;

/** Verktøy som alltid sperres, uansett godkjenningsregel og tilgang. */
export const SPERREDE_NETTLESERVERKTOY: readonly string[] = [...SPERREDE_PLAYWRIGHT, ...SPERREDE_CLAUDE_IN_CHROME];

/**
 * Alle verktøyene Playwright MCP 0.0.86 selv har (også dem som bare kommer med --caps). Andre verktøy fra Playwright sperres:
 * en nettside kan registrere egne verktøy (WebMCP), og de skal ikke bli verktøy for agenten. Leiv slår funksjonen av med
 * --no-webmcp (se `nettleserOppsett`), og denne listen er en ekstra sperre. Oppdater listen når versjonen endres.
 */
const KJENTE_PLAYWRIGHT = new Set(
  (
    "annotate check click close console_clear console_messages cookie_clear cookie_delete cookie_get cookie_list cookie_set drag drop " +
    "emulate_media evaluate file_upload fill_form find generate_locator get_config handle_dialog hide_highlight highlight hover keydown " +
    "keyup localstorage_clear localstorage_delete localstorage_get localstorage_list localstorage_set mouse_click_xy mouse_down " +
    "mouse_drag_xy mouse_move_xy mouse_up mouse_wheel navigate navigate_back navigate_forward network_clear network_request " +
    "network_requests network_state_set pdf_save press_key press_sequentially reload resize resume route route_list run_code_unsafe " +
    "select_option sessionstorage_clear sessionstorage_delete sessionstorage_get sessionstorage_list sessionstorage_set set_storage_state " +
    "snapshot start_recording start_tracing start_video stop_recording stop_tracing stop_video storage_state tabs take_screenshot type " +
    "uncheck unroute verify_element_visible verify_list_visible verify_text_visible verify_value video_chapter video_hide_actions " +
    "video_show_actions wait_for"
  )
    .split(" ")
    .map((n) => `browser_${n}`),
);

/**
 * Verktøy som sender filer fra maskinen (eller et skjermbilde) ut til en nettside. Som sending av e-post krever de
 * alltid et menneske: Leiv spør hver gang i samtaler, «Tillat alltid» virker ikke, og planlagte oppgaver avslår dem.
 * - browser_file_upload og browser_drop (Playwright) tar absolutte filstier i `paths`. Playwright godtar bare filer under
 *   roten klienten oppgir og utdatamappen. Leivs egen nettleser har utdatamappen som rot, så Leiv kopierer filen dit først
 *   (se `klargjorOpplasting`). Claude Code oppgir arbeidsmappen som rot.
 * - file_upload (Claude in Chrome) tar `paths`. upload_image laster opp et skjermbilde agenten har tatt.
 * Filer med passord, nøkler og innlogginger sperres i tillegg helt (se `hemmeligFilGrunn`).
 */
export const OPPLASTINGSVERKTOY: readonly string[] = ["browser_file_upload", "browser_drop", "file_upload", "upload_image"];

/**
 * Verktøy som kan åpne en ny adresse. browser_tabs teller bare med `action: "new"` og en `url`.
 * `navigate` (Claude in Chrome) teller bare når verktøyet kommer fra claude-in-chrome.
 */
export const NAVIGERINGSVERKTOY: readonly string[] = ["browser_navigate", "browser_tabs"];

/** Playwright-verktøy som bare leser (readOnlyHint=true i tools/list for 0.0.86). browser_tabs regnes med bare for `action: "list"`. */
const LESEVERKTOY_PLAYWRIGHT = new Set([
  "browser_snapshot",
  "browser_take_screenshot",
  "browser_console_messages",
  "browser_find",
  "browser_network_requests",
  "browser_network_request",
  "browser_wait_for",
  // Bare med --caps (Leiv slår dem ikke på, men de er trygge å lese hvis de dukker opp):
  "browser_pdf_save",
  "browser_generate_locator",
  "browser_verify_element_visible",
  "browser_verify_text_visible",
  "browser_verify_list_visible",
  "browser_verify_value",
  "browser_route_list",
  // Bevisst IKKE med: browser_cookie_*, browser_localstorage_*, browser_sessionstorage_* og browser_storage_state.
  // De er merket som lesing, men gir agenten sesjonsnøkler og innlogginger.
]);

/** Claude in Chrome-verktøy som bare leser. */
const LESEVERKTOY_CLAUDE_IN_CHROME = new Set([
  "read_page",
  "get_page_text",
  "find",
  "read_console_messages",
  "read_network_requests",
  "tabs_context_mcp",
  "list_connected_browsers",
]);

const CLAUDE_IN_CHROME_SERVER = "claude-in-chrome";

/** Deler et verktøynavn som `mcp__nettleser__browser_click` eller `<koblingId>__browser_click` i server og kort navn. */
function delNavn(navn: string): { server?: string; kort: string } {
  const deler = navn.split("__");
  return { kort: deler[deler.length - 1] ?? navn, server: deler.length >= 2 ? deler[deler.length - 2] : undefined };
}

/**
 * true når navnet har flere ledd med «__» enn et ekte verktøynavn kan ha: `browser_click` (navnet fra serveren),
 * `<koblingId>__browser_click` eller `mcp__<server>__browser_click`. Verktøyene i Playwright og Claude in Chrome har aldri
 * «__» i selve navnet, så et navn som bare slutter på et kjent verktøy, regnes ikke som det verktøyet.
 */
export function harEkstraLedd(navn: string, originalt = false): boolean {
  return navn.split("__").length > (originalt ? 1 : navn.startsWith("mcp__") ? 3 : 2);
}

function tekst(verdi: unknown): string | undefined {
  return typeof verdi === "string" ? verdi : undefined;
}

/* ---------- Opplasting av filer ---------- */

/** true hvis verktøyet (med eller uten prefiks) laster opp filer eller et skjermbilde til en nettside. */
export function erOpplasting(navn: string): boolean {
  return OPPLASTINGSVERKTOY.includes(delNavn(navn).kort);
}

/**
 * true hvis nettleserverktøyet alltid krever at brukeren godkjenner selv, uansett regel og tilgang
 * (opplasting av filer). Brukes som `kreverAlltidMenneske` på verktøyet.
 */
export function kreverAlltidMenneskeNettleser(navn: string): boolean {
  return erOpplasting(navn);
}

/**
 * Filnavnet et Playwright-verktøy skal lagre til (eller lese fra) i `filename`, slik modellen skrev det, ellers undefined.
 * Med `filename` lagrer også verktøy som ellers bare leser (øyeblikksbilde, skjermbilde, konsoll, nettverk og PDF), innhold
 * fra nettsiden som en fil på maskinen. Er feltet satt, men ikke tekst, gis tom tekst, slik at kallet ikke regnes som lesing.
 */
export function filnavnIKall(navn: string, input?: Record<string, unknown>): string | undefined {
  if (!input || delNavn(navn).server === CLAUDE_IN_CHROME_SERVER) return undefined;
  const verdi = input.filename;
  if (verdi === undefined || verdi === null) return undefined;
  return typeof verdi === "string" ? verdi : "";
}

/**
 * Felt i et nettleserkall som verktøyet ikke beskriver, men som serveren kan lese likevel: felt som begynner med «_».
 * Playwright MCP leser `_meta` rett fra argumentene, og `_meta.cwd` bestemmer hvilken mappe relative filnavn i `filename`
 * og `paths` gjelder fra. Leiv kontrollerer filnavnene mot nettleserens rot, så slike felt slipper ikke gjennom.
 */
export function skjultFeltIKall(input?: Record<string, unknown>): string | undefined {
  return input ? Object.keys(input).find((n) => n.startsWith("_")) : undefined;
}

/** Filstiene et opplastingskall vil sende, slik modellen skrev dem. Tom liste for andre verktøy. */
export function filstierIKall(navn: string, input?: Record<string, unknown>): string[] {
  if (!erOpplasting(navn) || !input) return [];
  const p = input.paths;
  if (typeof p === "string") return [p];
  return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [];
}

/** /proc, /sys og /dev (Linux). */
const PROSESSMAPPER = /^\/(proc|sys|dev)(\/|$)/;

/** Mapper som inneholder nøkler, passord og innlogginger. Sjekkes på stien med / og små bokstaver. */
const HEMMELIGE_MAPPER: readonly RegExp[] = [
  /(^|\/)\.(ssh|gnupg|aws|azure|kube|docker|password-store|leiv)(\/|$)/,
  /(^|\/)\.config\/(gcloud|gh|op)(\/|$)/,
  /(^|\/)library\/keychains(\/|$)/,
  /(^|\/)appdata\/(roaming|local)\/microsoft\/(credentials|protect|vault)(\/|$)/,
  // Prosessinformasjon, for eksempel /proc/<pid>/environ med miljøvariablene (og API-nøklene) til Leiv.
  PROSESSMAPPER,
];

/** Filnavn (små bokstaver) som nesten alltid er hemmelige. */
const HEMMELIGE_FILNAVN: readonly RegExp[] = [
  /^\.env(\..+)?$/,
  /^[._]?netrc$/,
  /^\.(npmrc|pypirc|git-credentials|pgpass|my\.cnf|htpasswd)$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/,
  /\.(pem|p12|pfx|jks|keystore|kdbx|ppk|ovpn|gpg)$/,
  /^(credentials|nokler|secrets?)(\.json)?$/,
  // Nettleserprofiler: informasjonskapsler og lagrede passord.
  /^(cookies|login data|web data|local state)(-journal)?$/,
];

function utvidHjem(sti: string): string {
  return sti === "~" || sti.startsWith("~/") || sti.startsWith("~\\") ? path.join(os.homedir(), sti.slice(1)) : sti;
}

function erInni(mappe: string, sti: string): boolean {
  const rel = path.relative(mappe, sti);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function ekteSti(sti: string): string {
  try {
    // .native gjør også korte 8.3-navn på Windows (KARI~1, LEIV~1) om til de fulle navnene, så sperrene ikke kan omgås med dem.
    return fs.realpathSync.native(sti);
  } catch {
    return sti;
  }
}

/** Mappen slik den er oppgitt, og slik den faktisk ligger på disken. */
const beggeFormer = (mappe: string): string[] => [...new Set([mappe, ekteSti(mappe)])];

/** De første bytene av en fil, eller undefined hvis den ikke kan leses. */
function filstart(sti: string, antall = 4096): Buffer | undefined {
  let fd: number | undefined;
  try {
    if (!fs.statSync(sti).isFile()) return undefined;
    fd = fs.openSync(sti, "r");
    const buffer = Buffer.alloc(antall);
    const lest = fs.readSync(fd, buffer, 0, antall, 0);
    return buffer.subarray(0, lest);
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Sjekker én fil eller mappe (uten å se inni mappen). */
function enkelGrunn(s: string, datamapper: string[], utdata: string[], grunn: string): string | undefined {
  if (datamapper.some((d) => erInni(d, s)) && !utdata.some((u) => erInni(u, s))) {
    return "Filer i Leivs datamappe (med nøkler, samtaler og nettleserprofilen) kan ikke lastes opp.";
  }
  const vanlig = s.replace(/\\/g, "/").toLowerCase();
  if (HEMMELIGE_MAPPER.some((m) => m.test(vanlig))) return grunn;
  const filnavn = vanlig.split("/").pop() ?? "";
  if (HEMMELIGE_FILNAVN.some((m) => m.test(filnavn))) return grunn;
  // .key er både private nøkler og Keynote-presentasjoner (som er zip-filer eller mapper).
  if (filnavn.endsWith(".key")) {
    const start = filstart(s, 4);
    const erKeynote = (start?.length === 4 && start.toString("latin1") === "PK\x03\x04") || erMappe(s);
    if (!erKeynote) return grunn;
  }
  const innhold = filstart(s)?.toString("latin1");
  if (innhold && /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(innhold)) return grunn;
  return undefined;
}

function erMappe(sti: string): boolean {
  try {
    return fs.statSync(sti).isDirectory();
  } catch {
    return false;
  }
}

/** Høyst så mange filer og mapper kontrolleres når en hel mappe skal lastes opp. */
const MAKS_I_MAPPE = 2000;

/**
 * Gir en norsk grunn hvis filen ikke skal kunne lastes opp fordi den kan inneholde passord, nøkler eller innlogginger,
 * ellers undefined. Sjekker stien slik modellen skrev den og stien etter symbolske lenker:
 * - Leivs datamappe (nokler.json, samtaler, nettleserprofilen). Nettleserens utdatamappe er unntatt fra akkurat denne regelen,
 *   men mønsteret for `.leiv` under gjelder også der. Med datamappen på standardstedet (`~/.leiv`) kan altså heller ikke
 *   filer i utdatamappen lastes opp. Bare når LEIV_HJEM er en mappe uten `.leiv` i stien, slipper de gjennom.
 * - Mapper som .ssh, .gnupg, .aws, .kube og nøkkelringer, og /proc, /sys og /dev.
 * - Filnavn som .env, id_rsa, *.pem, *.p12, .netrc og informasjonskapsler, og *.key som ikke er en Keynote-fil.
 * - Filer som begynner med en privat nøkkel («-----BEGIN … PRIVATE KEY-----»).
 * Er stien en mappe (Playwright kan laste opp hele mapper), kontrolleres alt i mappen. Hjemmemappen, mapper over den
 * og mapper med flere enn 2000 filer kan ikke lastes opp.
 */
export function hemmeligFilGrunn(sti: string, valg: { arbeidsmappe?: string; hjem?: string } = {}): string | undefined {
  const full = path.resolve(valg.arbeidsmappe ?? process.cwd(), utvidHjem(sti.trim()));
  const datamappe = path.resolve(valg.hjem ?? DATAMAPPE);
  const datamapper = beggeFormer(datamappe);
  const utdata = beggeFormer(nettleserstier(datamappe).utdata);
  const hjemmemapper = beggeFormer(os.homedir());
  const grunn = `Filen «${path.basename(full) || sti}» kan inneholde passord, nøkler eller innlogginger, og Leiv laster aldri opp slike filer.`;
  // Også stien slik modellen skrev den: «/proc/self/environ» sperres overalt, selv om Windows gjør den til C:\proc\…
  if (PROSESSMAPPER.test(sti.trim().replace(/\\/g, "/").toLowerCase())) return grunn;
  for (const s of new Set([full, ekteSti(full)])) {
    const g = enkelGrunn(s, datamapper, utdata, grunn);
    if (g) return g;
  }
  const ekte = ekteSti(full);
  if (!erMappe(ekte)) return undefined;
  if (hjemmemapper.some((h) => erInni(ekte, h)) || datamapper.some((d) => erInni(ekte, d))) {
    return "Hele hjemmemappen (eller en mappe som inneholder den eller Leivs datamappe) kan ikke lastes opp. Velg enkeltfiler i stedet.";
  }
  // Roten av en disk (/ eller D:\), også når hjemmemappen ligger på en annen disk (vanlig på Windows).
  if (path.dirname(ekte) === ekte) return `Hele disken «${ekte}» kan ikke lastes opp. Velg enkeltfiler i stedet.`;
  // Gå gjennom mappen. Lenker følges én gang, og grensen hindrer at det tar for lang tid.
  const igjen = [ekte];
  const sett = new Set<string>([ekte]);
  let antall = 0;
  while (igjen.length) {
    const mappe = igjen.pop()!;
    let innhold: fs.Dirent[];
    try {
      innhold = fs.readdirSync(mappe, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of innhold) {
      if (++antall > MAKS_I_MAPPE) return `Mappen «${sti}» har for mange filer til at Leiv kan kontrollere dem. Velg enkeltfiler i stedet.`;
      const under = path.join(mappe, e.name);
      const ekteUnder = ekteSti(under);
      for (const s of new Set([under, ekteUnder])) {
        const g = enkelGrunn(s, datamapper, utdata, `Mappen «${path.basename(ekte)}» inneholder «${e.name}», som kan inneholde passord, nøkler eller innlogginger. Leiv laster aldri opp slike filer.`);
        if (g) return g;
      }
      if (erMappe(ekteUnder) && !sett.has(ekteUnder)) {
        if (hjemmemapper.some((h) => erInni(ekteUnder, h)) || datamapper.some((d) => erInni(ekteUnder, d))) {
          return `Mappen «${sti}» inneholder en lenke til hjemmemappen eller Leivs datamappe, og kan ikke lastes opp.`;
        }
        sett.add(ekteUnder);
        igjen.push(ekteUnder);
      }
    }
  }
  return undefined;
}

/* ---------- Sperring ---------- */

/**
 * Hvorfor kallet er sperret i Leiv, på norsk, eller undefined hvis det ikke er sperret. Sperret er:
 * verktøy som kjører kode (se `SPERREDE_NETTLESERVERKTOY`), kall med felt som begynner med «_» (se `skjultFeltIKall`),
 * navigering til javascript:-adresser og opplasting av filer med passord, nøkler eller innlogginger. Med `arbeidsmappe`
 * må filer som lastes opp, i tillegg ligge i arbeidsmappen eller i nettleserens utdatamappe. Relative stier i en opplasting
 * gjelder fra `arbeidsmappe` eller `relativTil`. Er ingen av dem oppgitt, sperres en relativ sti. Stier som begynner med «~»,
 * sperres i `filename`, og i en opplasting når ikke `hjemUtvides` er satt (bare Leivs egen nettleser utvider «~»). Verktøy
 * Playwright ikke selv har (se `KJENTE_PLAYWRIGHT`), sperres også.
 */
export function sperregrunnNettleser(
  navn: string,
  input?: Record<string, unknown>,
  valg: { arbeidsmappe?: string; hjem?: string; relativTil?: string; hjemUtvides?: boolean; originalt?: boolean } = {},
): string | undefined {
  const { kort } = delNavn(navn);
  // Kontrollen skal se det samme som verktøyet: et felt som kan flytte filene til en annen mappe, slipper ikke gjennom.
  const skjult = skjultFeltIKall(input);
  if (skjult !== undefined) {
    return `Feltet «${skjult}» er ikke tillatt i nettleserverktøyene i Leiv, fordi det kan endre hvor nettleseren lagrer og leser filer. Bruk verktøyet uten feltet.`;
  }
  if (kort === "browser_batch") {
    return "«browser_batch» er sperret i Leiv, fordi Leiv må vurdere hver nettleserhandling for seg. Gjør handlingene som egne kall i stedet.";
  }
  if (kort === "browser_get_config") return "Oppstartsinnstillingene til nettleseren er private.";
  if (SPERREDE_NETTLESERVERKTOY.includes(kort)) {
    return `Verktøyet «${kort}» er sperret i Leiv, fordi det kan kjøre vilkårlig kode i nettleseren. Bruk de vanlige nettleserverktøyene i stedet.`;
  }
  if (harEkstraLedd(navn, valg.originalt) || (delNavn(navn).server !== CLAUDE_IN_CHROME_SERVER && !KJENTE_PLAYWRIGHT.has(kort))) {
    return `Verktøyet «${kort}» er ikke et av nettleserverktøyene Leiv kjenner, og er sperret. Verktøy som en nettside legger til selv, kan ikke brukes i Leiv.`;
  }
  // Playwright tolker ikke «~» som hjemmemappen i `filename`, og i en opplasting gjør bare Leivs egen nettleser det
  // (`hjemUtvides`, se `klargjorOpplasting`). Kontrollen og kortet skal se den samme filen som verktøyet, så slike stier avslås.
  const filnavn = filnavnIKall(navn, input);
  if (filnavn?.trim().startsWith("~")) {
    return `Leiv kan ikke bruke filnavnet «${filnavn}», fordi nettleseren ikke leser «~» som hjemmemappen. Bruk et filnavn uten «~», for eksempel «side.png».`;
  }
  if (!valg.hjemUtvides) {
    const tilde = filstierIKall(navn, input).find((s) => s.trim().startsWith("~"));
    if (tilde !== undefined) {
      return `Leiv kan ikke laste opp «${tilde}» her, fordi nettleseren ikke leser «~» som hjemmemappen. Skriv hele stien til filen.`;
    }
  }
  // En javascript:-adresse i en navigering er også kodekjøring på siden.
  const adresse = navigeringsadresse(navn, input);
  if (adresse !== undefined && /^\s*javascript:/i.test(adresse)) {
    return "Adresser som begynner med javascript:, kjører kode på siden og er sperret i Leiv.";
  }
  // Relative stier gjelder fra arbeidsmappen, som i `klargjorOpplasting`. Er mappen ikke kjent, må stien være hel.
  const fra = valg.arbeidsmappe ?? valg.relativTil;
  for (const sti of filstierIKall(navn, input)) {
    if (!fra && !path.isAbsolute(utvidHjem(sti.trim()))) {
      return `Leiv vet ikke hvilken mappe «${sti}» ligger i. Skriv hele stien til filen, for eksempel til en fil i arbeidsmappen.`;
    }
    const grunn = hemmeligFilGrunn(sti, { ...valg, arbeidsmappe: fra });
    if (grunn) return grunn;
    if (valg.arbeidsmappe) {
      const rot = ekteSti(path.resolve(valg.arbeidsmappe));
      const full = ekteSti(path.resolve(rot, utvidHjem(sti.trim())));
      const utdata = ekteSti(nettleserstier(path.resolve(valg.hjem ?? DATAMAPPE)).utdata);
      if (!erInni(rot, full) && !erInni(utdata, full)) {
        return `Filen «${sti}» er utenfor arbeidsmappen. Leiv laster bare opp filer fra ${rot}.`;
      }
    }
  }
  return undefined;
}

/**
 * true hvis verktøyet (med eller uten prefiks) skal sperres for dette kallet. Se `sperregrunnNettleser`. `originalt` betyr
 * at navnet er slik serveren melder det, uten prefiks.
 */
export function erSperretNettleserverktoy(navn: string, input?: Record<string, unknown>, originalt = false): boolean {
  return sperregrunnNettleser(navn, input, { originalt }) !== undefined;
}

/** Kopier til opplasting som er eldre enn dette, fjernes neste gang noe lastes opp. */
const OPPLASTINGSKOPI_MAKS_ALDER_MS = 24 * 3600_000;

/**
 * Gjør filene i et opplastingskall klare for Leivs egen nettleser. Nettleseren har utdatamappen i Leivs datamappe som rot
 * og får bare lese filer der, så en fil fra arbeidsmappen eller hjemmemappen kopieres først til en ny undermappe
 * (`opplasting-…`). Kopien må ligge der til nettsiden har sendt filen, og fjernes etter et døgn. Stier kan være hele,
 * begynne med `~/` eller være relative til arbeidsmappen. Filer med passord, nøkler eller innlogginger sperres som før
 * (se `hemmeligFilGrunn`), og filer utenfor arbeidsmappen og hjemmemappen lastes ikke opp. Gir de nye stiene, eller en
 * norsk grunn.
 */
export function klargjorOpplasting(stier: string[], valg: { arbeidsmappe: string; hjem?: string }): { stier: string[] } | { feil: string } {
  const utdata = nettleserstier(path.resolve(valg.hjem ?? DATAMAPPE)).utdata;
  let kopimappe: string | undefined;
  const avbryt = (feil: string) => {
    if (kopimappe) fs.rmSync(kopimappe, { recursive: true, force: true });
    return { feil };
  };
  try {
    fs.mkdirSync(utdata, { recursive: true, mode: 0o700 });
    const ekteUtdata = ekteSti(utdata);
    for (const e of fs.readdirSync(ekteUtdata, { withFileTypes: true })) {
      const sti = path.join(ekteUtdata, e.name);
      if (e.isDirectory() && e.name.startsWith("opplasting-") && Date.now() - fs.statSync(sti).mtimeMs > OPPLASTINGSKOPI_MAKS_ALDER_MS) {
        fs.rmSync(sti, { recursive: true, force: true });
      }
    }
    const tillatte = [valg.arbeidsmappe, os.homedir()].flatMap((m) => beggeFormer(path.resolve(m)));
    const ut: string[] = [];
    for (const [i, sti] of stier.entries()) {
      const grunn = hemmeligFilGrunn(sti, valg);
      if (grunn) return avbryt(grunn);
      const full = ekteSti(path.resolve(valg.arbeidsmappe, utvidHjem(sti.trim())));
      if (erInni(ekteUtdata, full)) {
        ut.push(full);
        continue;
      }
      if (!tillatte.some((m) => erInni(m, full))) {
        return avbryt(`Filen «${sti}» ligger utenfor arbeidsmappen og hjemmemappen, og Leiv laster ikke opp filer derfra.`);
      }
      if (!fs.existsSync(full)) return avbryt(`Fant ikke filen «${sti}».`);
      kopimappe ??= fs.mkdtempSync(path.join(ekteUtdata, "opplasting-"));
      const maal = path.join(kopimappe, String(i), path.basename(full));
      fs.cpSync(full, maal, { recursive: true, dereference: true });
      ut.push(maal);
    }
    return { stier: ut };
  } catch (e) {
    return avbryt(`Kunne ikke gjøre filen klar for opplasting: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Kort norsk beskrivelse til godkjenningskortet for navigering, lagring til fil og opplasting, eller undefined for andre
 * verktøy. Opplasting viser alle filstiene, slik at brukeren ser nøyaktig hva som sendes.
 */
export function beskrivNettleserkall(navn: string, input: Record<string, unknown> | undefined, koblingsnavn: string): string | undefined {
  const domene = domeneFraInput(navn, input);
  if (domene) return `Åpne nettstedet ${domene} i «${koblingsnavn}»`;
  const filnavn = filnavnIKall(navn, input);
  if (filnavn !== undefined) return `Lagre filen «${filnavn}» fra nettsiden i «${koblingsnavn}»`;
  if (!erOpplasting(navn)) return undefined;
  const { kort } = delNavn(navn);
  if (kort === "upload_image") return `Laste opp et skjermbilde til nettsiden i «${koblingsnavn}»`;
  const stier = filstierIKall(navn, input);
  if (!stier.length) {
    return kort === "browser_drop" ? `Slippe innhold på nettsiden i «${koblingsnavn}»` : `Avbryte filvalget på nettsiden i «${koblingsnavn}»`;
  }
  const liste = stier.map((s) => `«${s}»`).join(", ");
  const filer = stier.length === 1 ? `filen ${liste}` : `${stier.length} filer: ${liste}`;
  return `Laste opp ${filer} til nettsiden i «${koblingsnavn}»`;
}

/** Adressen en navigering går til, slik modellen skrev den (før normalisering), eller undefined. */
export function navigeringsadresse(navn: string, input?: Record<string, unknown>): string | undefined {
  const { kort, server } = delNavn(navn);
  const i = input ?? {};
  if (kort === "browser_navigate") return tekst(i.url) ?? "";
  if (kort === "browser_tabs") return i.action === "new" ? tekst(i.url) : undefined;
  if (kort === "navigate" && server === CLAUDE_IN_CHROME_SERVER) {
    const url = tekst(i.url);
    // Claude in Chrome bruker «back» og «forward» for historikken.
    if (url === undefined || /^(back|forward)$/i.test(url.trim())) return undefined;
    return url;
  }
  return undefined;
}

/**
 * true hvis kallet åpner en ny adresse (browser_navigate, browser_tabs med action new og url, navigate i Claude in Chrome).
 * Er dette true og `domeneFraInput` gir undefined, er adressen ugyldig eller ikke et vanlig nettsted
 * (file:, data:, about: …). Da må brukeren spørres, og planlagte oppgaver må avslå.
 */
export function erNavigering(navn: string, input?: Record<string, unknown>): boolean {
  return navigeringsadresse(navn, input) !== undefined;
}

/**
 * Gjør en adresse om til et domene (vertsnavn med små bokstaver, uten punktum til slutt).
 * Følger samme regel som Playwright MCP: uten skjema legges https:// på (http:// for localhost og 127.0.0.1).
 * Gir undefined for alt som ikke er http eller https.
 */
export function domeneFraUrl(adresse: string): string | undefined {
  let s = adresse.trim();
  if (!s) return undefined;
  const harSkjema = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) || /^(about|data|blob|javascript):/i.test(s);
  if (!harSkjema) s = (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(s) ? "http://" : "https://") + s;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const vert = url.hostname.toLowerCase().replace(/\.$/, "");
  return vert || undefined;
}

/**
 * Domenet en navigering går til, f.eks. `lovdata.no` for `browser_navigate { url: "https://lovdata.no/sok" }`.
 * Gir undefined når verktøyet ikke er en navigering, eller når adressen ikke er et vanlig nettsted (se `erNavigering`).
 */
export function domeneFraInput(navn: string, input?: Record<string, unknown>): string | undefined {
  const adresse = navigeringsadresse(navn, input);
  return adresse === undefined ? undefined : domeneFraUrl(adresse);
}

/**
 * Normaliserer et domene brukeren har skrevet («https://www.Lovdata.no/», «*.nav.no», «blåbær.no») til
 * formen nettleseren bruker («lovdata.no», «nav.no», «xn--blbr-roah.no»). «www.» og «*.» fjernes,
 * fordi et godkjent domene også dekker underdomenene. Gir undefined for noe som ikke er et domene.
 */
export function normaliserDomene(tekst: string): string | undefined {
  const renset = tekst.trim().replace(/^\*\./, "");
  if (!renset || /\s/.test(renset)) return undefined;
  const domene = domeneFraUrl(renset);
  if (!domene) return undefined;
  const utenWww = domene.replace(/^www\./, "");
  // Krev minst ett punktum (eller localhost / IP-adresse), slik at «lovdata» alene ikke godtas.
  if (!utenWww.includes(".") && utenWww !== "localhost" && !utenWww.startsWith("[")) return undefined;
  return utenWww;
}

/** true hvis domenet er godkjent: likt et godkjent domene eller et underdomene av det («www.lovdata.no» dekkes av «lovdata.no»). */
export function domeneErGodkjent(domene: string | undefined, godkjente: readonly string[] | undefined): boolean {
  if (!domene || !godkjente?.length) return false;
  const d = domene.toLowerCase().replace(/\.$/, "");
  for (const g of godkjente) {
    const n = normaliserDomene(g);
    if (n && (d === n || d.endsWith(`.${n}`))) return true;
  }
  return false;
}

/**
 * true hvis nettleserverktøyet bare leser: øyeblikksbilde, skjermbilde, konsoll, nettverk, finn, vent, fanelisten osv.
 * Klikk, skriving, utfylling, navigering, fanebytte, dialoger og opplasting av filer gir false. Det gjør også kall med
 * `filename`, som lagrer innholdet som en fil (se `filnavnIKall`). Ukjente verktøy gir false (de må godkjennes).
 */
export function erSkrivebeskyttetNettleserverktoy(navn: string, input?: Record<string, unknown>): boolean {
  const { kort, server } = delNavn(navn);
  if (erSperretNettleserverktoy(navn, input)) return false;
  // Med `filename` lagres innholdet som en fil på maskinen (se `filnavnIKall`).
  if (filnavnIKall(navn, input) !== undefined) return false;
  if (kort === "browser_tabs") return input?.action === "list";
  if (server === CLAUDE_IN_CHROME_SERVER) return LESEVERKTOY_CLAUDE_IN_CHROME.has(kort);
  return LESEVERKTOY_PLAYWRIGHT.has(kort);
}

/** Verktøy som bare flytter mellom sider og faner som allerede er åpnet, eller endrer vinduet. De endrer ingenting på nettstedet. */
const FLYTTING_PLAYWRIGHT = new Set(["browser_navigate_back", "browser_navigate_forward", "browser_resize", "browser_close", "browser_tabs"]);

/**
 * true hvis nettleserverktøyet kan endre noe på nettsiden: klikke, skrive, fylle ut, velge, trykke taster, dra og laste opp.
 * Lesing, navigering til en adresse (den vurderes for seg) og flytting mellom åpne sider og faner gir false.
 * I planlagte oppgaver krever slike handlinger at brukeren har slått dem på for oppgaven.
 */
export function erEndringINettleser(navn: string, input?: Record<string, unknown>): boolean {
  if (erSkrivebeskyttetNettleserverktoy(navn, input) || erNavigering(navn, input)) return false;
  return !FLYTTING_PLAYWRIGHT.has(delNavn(navn).kort);
}

/**
 * Navnene Claude Code skal nekte (`--disallowedTools`) når Playwright MCP er lagt inn som `serverNavn` i mcp-config,
 * pluss de sperrede verktøyene i Claude in Chrome (javascript_tool og browser_batch). Med `serverNavn` lik
 * «claude-in-chrome» kommer bare de siste.
 */
export function claudeCodeSperredeVerktoy(serverNavn: string): string[] {
  const playwright = serverNavn === CLAUDE_IN_CHROME_SERVER ? [] : SPERREDE_PLAYWRIGHT.map((v) => `mcp__${serverNavn}__${v}`);
  return [...playwright, ...SPERREDE_CLAUDE_IN_CHROME.map((v) => `mcp__${CLAUDE_IN_CHROME_SERVER}__${v}`)];
}
