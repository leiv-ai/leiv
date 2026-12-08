/* Typer og hjelpere for koblinger (e-post, kalender, nettleser og MCP-servere) mot Leivs lokale API.
   Speiler src/koblinger/typer.ts og katalog.ts. Hemmeligheter kommer aldri tilbake fra serveren – bare navnene. */
import { kallApi } from "./api";
import { lesJsonHendelser, lyttPaHendelsestrom } from "./hendelsestrom";

/* ---------- Kontrakten (speil av src/koblinger/typer.ts) ---------- */

export type Koblingstype = "epost" | "kalender" | "nettleser" | "mcp";

/** «endringer»: les fritt, spør før endringer og sending. «alltid»: spør før hver bruk. «aldri»: spør aldri (sending krever likevel et menneske). */
export type Godkjenningsregel = "endringer" | "alltid" | "aldri";

export interface EpostOppsett {
  leverandor: string;
  imapVert: string;
  imapPort: number;
  imapSikker: boolean;
  smtpVert: string;
  smtpPort: number;
  smtpSikker: boolean;
  bruker: string;
  fra?: string;
  fraNavn?: string;
}

export interface KalenderOppsett {
  kalendere: { navn: string }[];
}

export type Nettlesermodus = "egen-profil" | "min-chrome";
export type Nettlesernavn = "chrome" | "msedge" | "chromium";

export interface NettleserOppsett {
  modus: Nettlesermodus;
  nettleser: Nettlesernavn;
  godkjenteDomener?: string[];
  claudeInChrome?: boolean;
}

export interface McpOppsett {
  transport: "stdio" | "http";
  kommando?: string;
  argumenter?: string[];
  url?: string;
  miljoNavn?: string[];
  hodeNavn?: string[];
  miljo?: Record<string, string>;
}

/* ---------- Katalogen (speil av KatalogoppforingVisning i src/koblinger/katalog.ts) ---------- */

export type Katalogkategori = "epost-kalender" | "nettleser" | "verktoy" | "norske-data";
export type Oppsettstype = "ingen" | "passord" | "innlogging" | "nokkel" | "egen-app";
export type Felttype = "tekst" | "passord" | "url" | "epost" | "valg";

export interface Katalogfelt {
  navn: string;
  etikett: string;
  type: Felttype;
  hjelp?: string;
  valg?: { verdi: string; tekst: string }[];
  hemmelig: boolean;
  paakrevd: boolean;
  standard?: string;
  plassholder?: string;
  visNaar?: { felt: string; verdier: string[] };
}

export interface Veiledning {
  tittel: string;
  steg: string[];
  merknad?: string;
}

export interface Katalogoppforing {
  id: string;
  navn: string;
  kategori: Katalogkategori;
  beskrivelse: string;
  type: Koblingstype;
  offisiell: boolean;
  merke: "innebygd" | "offisiell" | "community" | "egen";
  vedlikeholder: string;
  lisens: string;
  lenke: string;
  personvern: string;
  oppsett: Oppsettstype;
  felt: Katalogfelt[];
  steg: string[];
  veiledninger?: Veiledning[];
  merknad?: string;
  stottet: boolean;
  ikkeStottetFordi?: string;
  krever: string[];
  pakke?: string;
  kreverAlltidMenneske?: string[];
  innlogging?: { kommando: string; argumenter: string[]; forklaring: string; tilleggsargumenter: string[]; kontrollargumenter?: string[] };
  anbefalt?: boolean;
  /** true når en kobling til gir det samme som den første. Leiv lar deg da bare legge den til én gang. */
  bareEn?: boolean;
}

export interface Kategori {
  id: Katalogkategori;
  navn: string;
  beskrivelse: string;
}

/* ---------- Koblinger slik GET /api/koblinger viser dem ---------- */

export interface Koblingsstatus {
  /** null for de innebygde koblingene (e-post og kalender), som kobler til ved hvert kall. */
  tilkoblet: boolean | null;
  feil?: string;
  sisteTest?: { ok: boolean; melding: string; tid: string };
}

export interface Kobling {
  id: string;
  navn: string;
  type: Koblingstype;
  aktiv: boolean;
  godkjenning: Godkjenningsregel;
  katalogId?: string;
  epost?: EpostOppsett;
  kalender?: KalenderOppsett;
  nettleser?: NettleserOppsett;
  mcp?: McpOppsett;
  opprettet: string;
  endret?: string;
  /** Feltverdier som ikke er hemmelige. */
  verdier?: Record<string, string>;
  katalog: { id: string; navn: string; kategori: Katalogkategori; merke: Katalogoppforing["merke"]; innlogging: boolean } | null;
  /** Navnene (suffiksene) på lagrede hemmeligheter, f.eks. «passord» eller «env:NOTION_TOKEN». Aldri verdiene. */
  lagredeHemmeligheter: string[];
  status: Koblingsstatus;
  /**
   * false når Leiv ikke har gått gjennom verktøyene (GitHub, Notion, egne MCP-servere). Da spør Leiv før verktøy som ikke
   * bare leser, også med «Spør aldri» og full tilgang.
   */
  gjennomgatt?: boolean;
  /** Et oppsett som ikke kan virke slik det er lagret (for eksempel en relativ sti til en egen MCP-server). */
  advarsel?: string;
}

export interface Testresultat {
  ok: boolean;
  melding: string;
  verktoy?: string[];
}

export interface Koblingsverktoy {
  navn: string;
  originaltNavn: string;
  beskrivelse: string;
  skrivebeskyttet: boolean;
  kreverAlltidMenneske: boolean;
}

export type Innloggingshendelse =
  | { type: "start"; forklaring: string; kommando: string }
  | { type: "linje"; tekst: string; lenke?: string; kode?: string }
  | { type: "ferdig"; melding?: string }
  | { type: "feil"; melding: string };

export interface Koblingsendring {
  navn?: string;
  aktiv?: boolean;
  godkjenning?: Godkjenningsregel;
  verdier?: Record<string, string>;
  nettleser?: { modus?: Nettlesermodus; nettleser?: Nettlesernavn; claudeInChrome?: boolean; godkjenteDomener?: string[] };
}

/** Feil fra serveren. `felt` peker på feltet som må rettes (fra Koblingsfeil/OppsettFeil). */
export class Koblingsfeil extends Error {
  constructor(
    melding: string,
    readonly felt?: string,
  ) {
    super(melding);
    this.name = "Koblingsfeil";
  }
}

async function kall<T>(sti: string, metode = "GET", kropp?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await kallApi(sti, {
      method: metode,
      headers: kropp === undefined ? undefined : { "content-type": "application/json" },
      body: kropp === undefined ? undefined : JSON.stringify(kropp),
    });
  } catch {
    throw new Koblingsfeil("Fikk ikke kontakt med Leiv. Sjekk at Leiv kjører.");
  }
  const data = (await r.json().catch(() => ({}))) as { feil?: string; felt?: string };
  if (!r.ok) throw new Koblingsfeil(data.feil ?? `Noe gikk galt (feil ${r.status}).`, data.felt);
  return data as T;
}

const sti = (id: string) => `/koblinger/${encodeURIComponent(id)}`;

export const koblingerApi = {
  hentAlle: () => kall<{ koblinger: Kobling[]; katalog: Katalogoppforing[]; kategorier: Kategori[] }>("/koblinger"),
  hent: (id: string) => kall<Kobling>(sti(id)),
  opprett: (data: { katalogId: string; navn?: string; verdier?: Record<string, string>; godkjenning?: Godkjenningsregel }) =>
    kall<Kobling>("/koblinger", "POST", data),
  oppdater: (id: string, endring: Koblingsendring) => kall<Kobling>(sti(id), "PATCH", endring),
  slett: (id: string) => kall<{ ok: boolean }>(sti(id), "DELETE"),
  test: (id: string) => kall<Testresultat>(`${sti(id)}/test`, "POST", {}),
  verktoy: (id: string) => kall<{ verktoy: Koblingsverktoy[] }>(`${sti(id)}/verktoy`),

  /** Starter innloggingen (device code o.l.) og sender hendelsene videre. Avbryt med `signal` (stopper innloggingen på serveren). */
  async loggInn(id: string, ved: (h: Innloggingshendelse) => void, signal?: AbortSignal, valg: { kontroll?: boolean } = {}): Promise<void> {
    const r = await kallApi(`${sti(id)}/logg-inn`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kontroll: valg.kontroll === true }),
      signal,
    });
    if (!r.ok || !r.body) {
      const d = (await r.json().catch(() => ({}))) as { feil?: string };
      throw new Koblingsfeil(d.feil ?? `Innloggingen kunne ikke starte (feil ${r.status}).`);
    }
    await lesJsonHendelser<Innloggingshendelse>(r, ved);
  },
};

/** Lytter på «koblinger_endret» fra GET /api/hendelser (den felles forbindelsen). Gir en funksjon som slutter å lytte. */
export function lyttPaKoblinger(fn: () => void): () => void {
  return lyttPaHendelsestrom((data) => {
    if ((data as { type?: unknown } | null)?.type === "koblinger_endret") fn();
  });
}

/* ---------- Tekster og regler for visning ---------- */

export type Regelvalg = { id: Godkjenningsregel; navn: string; forklaring: string };

/** De generelle reglene. Bruk `reglerFor()` for tekstene som passer til en bestemt kobling. */
export const REGLER: readonly Regelvalg[] = [
  { id: "endringer", navn: "Spør ved endringer", forklaring: "Leser fritt. Spør før Leiv endrer eller sender noe." },
  { id: "alltid", navn: "Spør alltid", forklaring: "Spør før hver bruk." },
  { id: "aldri", navn: "Spør aldri", forklaring: "Spør aldri – unntatt før sending og nye nettsteder." },
];

/** Koblinger som bare kan lese (kalender via iCal-lenke). Der er «Spør ved endringer» og «Spør aldri» det samme. */
export function kanBareLese(k: Pick<Kobling, "type">): boolean {
  return k.type === "kalender";
}

/**
 * Valgene og forklaringene som passer til koblingen. En kobling som bare kan lese, får to valg («Les fritt» og
 * «Spør alltid»), fordi «Spør alltid» fortsatt betyr noe der: Leiv spør før den leser.
 * `kreverMenneske`: katalogen sier at noen verktøy alltid krever at brukeren godkjenner (sending).
 */
export function reglerFor(k: Pick<Kobling, "type" | "gjennomgatt"> & { katalogId?: string }, kreverMenneske = false): Regelvalg[] {
  if (henterNettsider(k)) {
    // «Hent nettsider»: Leiv vurderer nettstedet i hver adresse, som når nettleseren åpner et nettsted.
    return [
      { id: "endringer", navn: "Spør ved endringer", forklaring: "Henter fra godkjente nettsteder uten å spørre. Spør før nye nettsteder." },
      { id: "alltid", navn: "Spør alltid", forklaring: "Spør før hver bruk." },
      { id: "aldri", navn: "Spør aldri", forklaring: "Spør aldri – unntatt før nye nettsteder." },
    ];
  }
  if (kanBareLese(k)) {
    return [
      { id: "endringer", navn: "Les fritt", forklaring: "Kan bare lese. Leiv leser uten å spørre." },
      { id: "alltid", navn: "Spør alltid", forklaring: "Kan bare lese. Leiv spør før hver bruk." },
    ];
  }
  // Verktøy Leiv ikke har gått gjennom, kan sende noe ut, også de serveren merker som lesende. Der spør Leiv før hvert
  // verktøy, også med «Spør aldri».
  const ukjent = k.gjennomgatt === false;
  const endringer =
    k.type === "epost"
      ? "Leser fritt. Spør før utkast og sending."
      : k.type === "nettleser"
        ? "Leser fritt. Spør før klikk, utfylling og nye nettsteder."
        : ukjent
          ? "Spør før hvert verktøy. Leiv kjenner ikke verktøyene her, så den vet ikke hvilke som bare leser."
          : "Leser fritt. Spør før Leiv endrer eller sender noe.";
  const unntak = k.type === "nettleser" ? " – unntatt før nye nettsteder" : k.type === "epost" || kreverMenneske ? " – unntatt før sending" : "";
  const aldri = ukjent ? "Leiv kjenner ikke verktøyene her, så den spør likevel før hvert verktøy." : `Spør aldri${unntak}.`;
  return [
    { id: "endringer", navn: "Spør ved endringer", forklaring: endringer },
    { id: "alltid", navn: "Spør alltid", forklaring: "Spør før hver bruk." },
    { id: "aldri", navn: "Spør aldri", forklaring: aldri },
  ];
}

/**
 * «Hent nettsider»: hvert kall henter en adresse, og Leiv godkjenner per nettsted (godkjente nettsteder hentes uten å
 * spørre, også i planlagte oppgaver). Merkingen fra serveren brukes ikke, så tekstene for ukjente verktøy passer ikke.
 */
export function henterNettsider(k: { katalogId?: string }): boolean {
  return k.katalogId === "hent-nettsider";
}

/** Regelen slik valget viser den. For en kobling som bare kan lese, er «aldri» det samme som «endringer». */
export function vistRegel(k: Pick<Kobling, "type" | "godkjenning">): Godkjenningsregel {
  return kanBareLese(k) && k.godkjenning === "aldri" ? "endringer" : k.godkjenning;
}

/** Kategoriene i den rekkefølgen og med de navnene grensesnittet viser. */
export const KATEGORIREKKEFOLGE: readonly { id: Katalogkategori; navn: string }[] = [
  { id: "epost-kalender", navn: "E-post og kalender" },
  { id: "nettleser", navn: "Nettleser" },
  { id: "norske-data", navn: "Norske data" },
  { id: "verktoy", navn: "Andre verktøy" },
];

/**
 * Merket som sier hvem som lager koblingen. Merkene er grå: marineblått er forbeholdt «Anbefalt» (samme farge
 * som i Planlagt), slik at det skiller seg ut.
 */
export function merkeFor(o: Pick<Katalogoppforing, "merke" | "vedlikeholder">): { tekst: string; tittel: string; klasse: string } | null {
  switch (o.merke) {
    case "innebygd":
      return { tekst: "Innebygd", tittel: "Innebygd i Leiv – ingen tredjepart imellom", klasse: "" };
    case "offisiell":
      return { tekst: "Offisiell", tittel: `Laget av ${o.vedlikeholder}`, klasse: "" };
    case "community": {
      const hvem = o.vedlikeholder.split(" – ")[0]?.trim() || o.vedlikeholder;
      return { tekst: `Fellesskap – vedlikeholdes av ${hvem}`, tittel: o.vedlikeholder, klasse: "" };
    }
    default:
      return null;
  }
}

/** Kort tekst for hva brukeren må gjøre for å koble til. */
export function oppsettstekst(o: Pick<Katalogoppforing, "oppsett" | "type">): string | null {
  switch (o.oppsett) {
    case "passord":
      return "App-passord";
    case "innlogging":
      return "Logg inn";
    case "nokkel":
      return o.type === "kalender" ? "Hemmelig lenke" : "API-nøkkel";
    case "egen-app":
      return "Krever egen app";
    default:
      return null;
  }
}

/**
 * Statusprikk og tekst for en kobling. `innlogget`: brukeren har logget inn (eller koblingen har virket) for en
 * kobling som krever innlogging. Serveren vet ikke det selv, så grensesnittet husker det. En slik kobling som
 * aldri har virket, og som ingen har logget inn på, står som «Ikke logget inn» (`loggInn: true`).
 */
export function statusFor(
  k: Kobling,
  valg: { innlogget?: boolean } = {},
): { klasse: "ok" | "rod" | "av" | "ukjent"; tekst: string; tittel: string; feil?: string; loggInn?: boolean } {
  const s = k.status;
  if (!k.aktiv) return { klasse: "av", tekst: "Av", tittel: "Koblingen er slått av. Leiv bruker den ikke." };
  if (s.tilkoblet === true) return { klasse: "ok", tekst: "Tilkoblet", tittel: "Tilkoblet nå" };
  const loggInn = Boolean(k.katalog?.innlogging) && !valg.innlogget;
  if (s.feil) return { klasse: "rod", tekst: "Virker ikke", tittel: s.feil, feil: s.feil, ...(loggInn ? { loggInn } : {}) };
  if (s.sisteTest) {
    const naar = formaterTid(s.sisteTest.tid);
    return s.sisteTest.ok
      ? { klasse: "ok", tekst: "Virker", tittel: `Testet ${naar}: ${s.sisteTest.melding}` }
      : { klasse: "rod", tekst: "Virker ikke", tittel: `Testet ${naar}`, feil: s.sisteTest.melding, ...(loggInn ? { loggInn } : {}) };
  }
  if (loggInn) return { klasse: "ukjent", tekst: "Ikke logget inn", tittel: "Trykk «Logg inn» for å fullføre oppsettet.", loggInn };
  return { klasse: "ukjent", tekst: "Ikke testet", tittel: "Trykk «Test» for å sjekke koblingen." };
}

export function formaterTid(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const idag = new Date().toDateString() === d.toDateString();
  const kl = d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  return idag ? `i dag kl. ${kl}` : `${d.toLocaleDateString("nb-NO", { day: "numeric", month: "long" })} kl. ${kl}`;
}

/**
 * Hva Leiv gjør før verktøyet brukes, gitt regelen. `gjennomgatt: false`: alle verktøyene spør først, også dem serveren
 * merker som lesende (Leiv stoler ikke på merkingen fra en kobling den ikke har gått gjennom).
 */
export function tillatelseFor(v: Koblingsverktoy, regel: Godkjenningsregel, gjennomgatt = true, nettsider = false): { tekst: string; klasse: string } {
  if (v.kreverAlltidMenneske) return { tekst: "Du godkjenner alltid", klasse: "rod" };
  if (regel === "alltid") return { tekst: "Spør først", klasse: "" };
  // «Hent nettsider» (se `henterNettsider`): godkjente nettsteder hentes uten å spørre.
  if (nettsider) return { tekst: "Spør før nye nettsteder", klasse: "" };
  if (!gjennomgatt) return { tekst: "Spør først", klasse: "" };
  if (regel === "aldri") return { tekst: "Uten å spørre", klasse: "" };
  return v.skrivebeskyttet ? { tekst: "Leser fritt", klasse: "ok" } : { tekst: "Spør først", klasse: "" };
}

/* ---------- Verktøynavn i klarspråk ---------- */

/**
 * Korte navn i klarspråk for verktøyene i koblingene Leiv kjenner (innebygd e-post og kalender, nettleserne,
 * Microsoft 365 med forhåndsvalget «outlook», filsystemet og «Hent nettsider»). Det tekniske navnet og
 * beskrivelsen til modellen vises bare i detaljene.
 */
const INNEBYGDE_TITLER: Record<string, string> = {
  epost_sok: "Søke i e-post",
  epost_les: "Lese en e-post",
  epost_utkast: "Lage utkast",
  epost_send: "Sende e-post",
  les_kalender: "Lese kalenderen",
};

/** Leivs egen nettleser og Min Chrome (Playwright), og Claude in Chrome. */
const NETTLESER_TITLER: Record<string, string> = {
  browser_navigate: "Åpne en nettadresse",
  browser_navigate_back: "Gå tilbake",
  browser_navigate_forward: "Gå fram",
  browser_reload: "Laste siden på nytt",
  browser_snapshot: "Lese siden",
  browser_take_screenshot: "Ta skjermbilde",
  browser_find: "Finne tekst på siden",
  browser_click: "Klikke",
  browser_type: "Skrive tekst",
  browser_press_sequentially: "Skrive tekst tegn for tegn",
  browser_fill_form: "Fylle ut skjema",
  browser_select_option: "Velge i en liste",
  browser_check: "Krysse av",
  browser_uncheck: "Fjerne avkrysning",
  browser_hover: "Holde musepekeren over",
  browser_drag: "Dra og slippe",
  browser_drop: "Slippe innhold på siden",
  browser_press_key: "Trykke på en tast",
  browser_keydown: "Holde nede en tast",
  browser_keyup: "Slippe en tast",
  browser_mouse_click_xy: "Klikke på et punkt",
  browser_mouse_move_xy: "Flytte musepekeren",
  browser_mouse_drag_xy: "Dra med musen",
  browser_mouse_down: "Holde nede museknappen",
  browser_mouse_up: "Slippe museknappen",
  browser_mouse_wheel: "Rulle på siden",
  browser_tabs: "Bruke faner",
  browser_close: "Lukke siden",
  browser_resize: "Endre vindusstørrelsen",
  browser_wait_for: "Vente på siden",
  browser_handle_dialog: "Svare på en dialogboks",
  browser_file_upload: "Laste opp filer",
  browser_pdf_save: "Lagre siden som PDF",
  browser_console_messages: "Lese konsollmeldinger",
  browser_network_requests: "Se nettverkstrafikken",
  browser_network_request: "Se en nettverksforespørsel",
  browser_verify_element_visible: "Sjekke at et element vises",
  browser_verify_text_visible: "Sjekke at en tekst vises",
  browser_verify_list_visible: "Sjekke at en liste vises",
  browser_verify_value: "Sjekke en verdi",
  browser_get_config: "Lese oppsettet",
  browser_install: "Installere nettleseren",

  // Claude in Chrome
  navigate: "Åpne en nettadresse",
  read_page: "Lese siden",
  get_page_text: "Hente teksten på siden",
  find: "Finne på siden",
  computer: "Styre mus og tastatur",
  form_input: "Fylle ut skjema",
  tabs_context_mcp: "Se fanene",
  tabs_create_mcp: "Åpne en ny fane",
  read_console_messages: "Lese konsollmeldinger",
  read_network_requests: "Se nettverkstrafikken",
  upload_image: "Laste opp et bilde",
  file_upload: "Laste opp filer",
  resize_window: "Endre vindusstørrelsen",
  list_connected_browsers: "Se tilkoblede nettlesere",
  switch_browser: "Bytte nettleser",
  gif_creator: "Ta opp en animasjon",
  update_plan: "Oppdatere planen",
  shortcuts_list: "Se snarveiene",
  shortcuts_execute: "Bruke en snarvei",
};

/** Microsoft 365 (forhåndsvalget «outlook»). */
const MS365_TITLER: Record<string, string> = {
  "list-mail-messages": "Søke i e-post",
  "list-mail-folder-messages": "Se e-post i en mappe",
  "list-mail-folders": "Se e-postmappene",
  "list-mail-child-folders": "Se undermapper",
  "get-mail-message": "Lese en e-post",
  "read-mail-text": "Lese teksten i en e-post",
  "send-mail": "Sende e-post",
  "create-draft-email": "Lage utkast",
  "send-draft-message": "Sende et utkast",
  "reply-mail-message": "Svare på e-post",
  "reply-all-mail-message": "Svare alle",
  "forward-mail-message": "Videresende e-post",
  "create-reply-draft": "Lage utkast til svar",
  "create-reply-all-draft": "Lage utkast til svar til alle",
  "create-forward-draft": "Lage utkast til videresending",
  "move-mail-message": "Flytte e-post",
  "copy-mail-message": "Kopiere e-post",
  "update-mail-message": "Endre e-post (for eksempel merke som lest)",
  "delete-mail-message": "Slette e-post",
  "list-mail-attachments": "Se vedleggene",
  "get-mail-attachment-content": "Lese et vedlegg",
  "add-mail-attachment": "Legge ved en fil",
  "delete-mail-attachment": "Fjerne et vedlegg",
  "create-mail-folder": "Lage en e-postmappe",
  "update-mail-folder": "Endre en e-postmappe",
  "delete-mail-folder": "Slette en e-postmappe",
  "list-mail-rules": "Se e-postreglene",
  "create-mail-rule": "Lage en e-postregel",
  "update-mail-rule": "Endre en e-postregel",
  "delete-mail-rule": "Slette en e-postregel",
  "get-mailbox-settings": "Lese innstillingene for postkassen",
  "update-mailbox-settings": "Endre innstillingene for postkassen (for eksempel automatisk svar)",
  "list-calendars": "Se kalenderne",
  "list-calendar-events": "Se avtalene",
  "get-calendar-event": "Lese en avtale",
  "get-calendar-view": "Se kalenderen for en periode",
  "create-calendar-event": "Lage en avtale",
  "update-calendar-event": "Endre en avtale",
  "delete-calendar-event": "Slette en avtale",
  "cancel-calendar-event": "Avlyse en avtale",
  "accept-calendar-event": "Godta en invitasjon",
  "tentatively-accept-calendar-event": "Svare «kanskje» på en invitasjon",
  "decline-calendar-event": "Avslå en invitasjon",
  "forward-calendar-event": "Videresende en avtale",
  "list-my-calendar-permissions": "Se hvem kalenderen er delt med",
  "create-my-calendar-permission": "Dele kalenderen med noen",
  "update-my-calendar-permission": "Endre delingen av kalenderen",
  "delete-my-calendar-permission": "Slutte å dele kalenderen med noen",
  "find-meeting-times": "Finne tid til et møte",
  "get-schedule": "Se når andre er ledige",
  "list-outlook-contacts": "Se kontaktene",
  "get-outlook-contact": "Lese en kontakt",
  "create-outlook-contact": "Lage en kontakt",
  "update-outlook-contact": "Endre en kontakt",
  "delete-outlook-contact": "Slette en kontakt",
  login: "Logge inn",
  logout: "Logge ut",
  "verify-login": "Sjekke innloggingen",
  "list-accounts": "Se kontoene",
  "select-account": "Velge konto",
  "remove-account": "Fjerne en konto",
};

const FILSYSTEM_TITLER: Record<string, string> = {
  read_file: "Lese en fil",
  read_text_file: "Lese en tekstfil",
  read_media_file: "Lese et bilde eller en lydfil",
  read_multiple_files: "Lese flere filer",
  write_file: "Skrive en fil",
  edit_file: "Endre en fil",
  create_directory: "Lage en mappe",
  list_directory: "Se i en mappe",
  list_directory_with_sizes: "Se i en mappe med filstørrelser",
  directory_tree: "Se mappetreet",
  move_file: "Flytte eller gi nytt navn til en fil",
  search_files: "Søke etter filer",
  get_file_info: "Se informasjon om en fil",
  list_allowed_directories: "Se hvilke mapper Leiv har tilgang til",
};

const HENT_TITLER: Record<string, string> = { fetch: "Hente en nettside" };

/** Navnene som gjelder for koblingen. Uten kobling søkes det i alle. */
function titlerFor(k?: Pick<Kobling, "type" | "katalogId">): Record<string, string>[] {
  if (!k) return [INNEBYGDE_TITLER, NETTLESER_TITLER, MS365_TITLER, FILSYSTEM_TITLER, HENT_TITLER];
  if (k.type === "epost" || k.type === "kalender") return [INNEBYGDE_TITLER];
  if (k.type === "nettleser") return [NETTLESER_TITLER];
  if (k.katalogId === "microsoft-365") return [MS365_TITLER];
  if (k.katalogId === "filsystem") return [FILSYSTEM_TITLER];
  if (k.katalogId === "hent-nettsider") return [HENT_TITLER];
  return [];
}

/**
 * Kort navn i klarspråk for et verktøy («Søke i e-post»), slått opp etter hvilken kobling det hører til. Ukjente
 * verktøy fra andre MCP-servere får navnet gjort lesbart («list_issues» blir «List issues»), siden Leiv ikke vet
 * hva de gjør.
 */
export function verktoyTittel(originaltNavn: string, k?: Pick<Kobling, "type" | "katalogId">): string {
  const navn = originaltNavn.trim();
  const kart = titlerFor(k);
  const slaOpp = (n: string) => kart.find((t) => Object.hasOwn(t, n))?.[n];
  const kjent = slaOpp(navn);
  if (kjent) return kjent;
  // Microsoft 365: «create-specific-calendar-event» er det samme som «create-calendar-event», i en valgt kalender.
  const bestemt = /^([a-z]+)-specific-(.+)$/.exec(navn);
  const grunn = bestemt ? slaOpp(`${bestemt[1]}-${bestemt[2]}`) : undefined;
  if (grunn) return `${grunn} i en bestemt kalender`;
  const lesbart = navn
    .replace(/([a-z0-9])([A-Z])(?=[a-z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return lesbart ? lesbart.charAt(0).toUpperCase() + lesbart.slice(1) : navn;
}

/* ---------- Felt ---------- */

export function erSynlig(f: Katalogfelt, verdier: Record<string, string>): boolean {
  if (!f.visNaar) return true;
  return f.visNaar.verdier.includes(verdier[f.visNaar.felt] ?? "");
}

/** Startverdier for skjemaet: lagrede verdier (redigering) eller standardverdiene. Hemmelige felt starter alltid tomme. */
export function startverdier(o: Katalogoppforing, k?: Kobling): Record<string, string> {
  const ut: Record<string, string> = {};
  for (const f of o.felt) {
    if (f.hemmelig) ut[f.navn] = "";
    else ut[f.navn] = k?.verdier?.[f.navn] ?? f.standard ?? (f.type === "valg" ? (f.valg?.[0]?.verdi ?? "") : "");
  }
  return ut;
}

/** «Kalender» → «Kalender 2» når navnet er i bruk fra før (uten hensyn til store og små bokstaver), slik at radene kan skilles. */
export function uniktNavn(navn: string, iBruk: readonly string[]): string {
  const nokkel = (n: string) => n.replace(/\s+/g, " ").trim().toLocaleLowerCase("nb");
  const brukt = new Set(iBruk.map(nokkel));
  if (!brukt.has(nokkel(navn))) return navn;
  // Serveren godtar navn på opptil 80 tegn.
  const med = (nr: number) => `${navn.trim().slice(0, 80 - String(nr).length - 1).trimEnd()} ${nr}`;
  let nr = 2;
  while (brukt.has(nokkel(med(nr)))) nr++;
  return med(nr);
}

/**
 * Om et hemmelig felt allerede er lagret for koblingen (verdien vises aldri). Serveren gir bare navnene på
 * hemmelighetene, så vi leser det ut av oppsettet: påkrevde felt er alltid lagret, kalenderlenker etter antall
 * kalendere, miljøvariabler og HTTP-hoder etter navnene.
 */
export function erLagret(k: Kobling | undefined, f: Katalogfelt): boolean {
  if (!k || !f.hemmelig) return false;
  const kalender = /^lenke(\d*)$/.exec(f.navn);
  if (k.type === "kalender" && kalender) {
    const nr = kalender[1] ? Number(kalender[1]) : 1;
    return (k.kalender?.kalendere.length ?? 0) >= nr;
  }
  if (f.navn === "miljovariabler") return (k.mcp?.miljoNavn?.length ?? 0) > 0;
  if (f.navn === "hode") return (k.mcp?.hodeNavn?.length ?? 0) > 0;
  if (f.paakrevd) return true;
  return k.lagredeHemmeligheter.length > 0;
}

/* ---------- Nettleser ---------- */

export type Nettleservalg = "egen" | "min-chrome" | "claude";

export const NETTLESERKATALOG: Record<Nettleservalg, string> = {
  egen: "nettleser-egen",
  "min-chrome": "nettleser-min-chrome",
  claude: "claude-in-chrome",
};

export function nettleservalgFor(k: Pick<Kobling, "nettleser" | "katalogId">): Nettleservalg {
  if (k.nettleser?.claudeInChrome) return "claude";
  if (k.nettleser?.modus === "min-chrome") return "min-chrome";
  if (!k.nettleser && k.katalogId === "claude-in-chrome") return "claude";
  if (!k.nettleser && k.katalogId === "nettleser-min-chrome") return "min-chrome";
  return "egen";
}

export function nettleservalgForKatalog(katalogId: string): Nettleservalg {
  if (katalogId === "claude-in-chrome") return "claude";
  if (katalogId === "nettleser-min-chrome") return "min-chrome";
  return "egen";
}

export const PLAYWRIGHT_UTVIDELSE = {
  navn: "Playwright Extension",
  utgiver: "Playwright Team (Microsoft)",
  lenke: "https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm",
} as const;

export const CLAUDE_UTVIDELSE = {
  navn: "Claude",
  utgiver: "Anthropic",
  lenke: "https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn",
} as const;

/** Gjør «https://www.Lovdata.no/sti» om til «lovdata.no». Gir undefined hvis teksten ikke ligner et nettsted. */
export function normaliserDomene(tekst: string): string | undefined {
  let t = tekst.trim().toLowerCase().replace(/^\*\./, "");
  if (!t || /\s/.test(t)) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(t)) t = `https://${t}`;
  let vert: string;
  try {
    const url = new URL(t);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    vert = url.hostname;
  } catch {
    return undefined;
  }
  vert = vert.replace(/\.$/, "").replace(/^www\./, "");
  if (!vert.includes(".") && vert !== "localhost") return undefined;
  if (!/^[a-z0-9.-]+$/.test(vert) && !vert.startsWith("[")) return undefined;
  return vert;
}

/* ---------- Egen MCP-server: miljøvariabler og HTTP-hoder som rader ---------- */

export interface Nokkelrad {
  navn: string;
  verdi: string;
}

/** «A=1;B=2» slik katalogens felt «miljovariabler» forventer. Tomme rader hoppes over. */
export function miljoTilTekst(rader: Nokkelrad[]): string {
  return rader
    .filter((r) => r.navn.trim() && r.verdi.trim())
    .map((r) => `${r.navn.trim()}=${r.verdi.trim()}`)
    .join(";");
}

/** «Navn: verdi» per linje slik katalogens felt «hode» forventer. */
export function hoderTilTekst(rader: Nokkelrad[]): string {
  return rader
    .filter((r) => r.navn.trim() && r.verdi.trim())
    .map((r) => `${r.navn.trim()}: ${r.verdi.trim()}`)
    .join("\n");
}

/* ---------- Lenker i instruksene ---------- */

export type Tekstbit = { tekst: string; lenke?: string };

/**
 * Deler en instruks i tekst og lenker: https://… og kjente adresser med minst tre ledd eller en sti
 * (f.eks. myaccount.google.com/apppasswords). Installasjonsskript (.sh, .ps1) gjøres ikke til lenker.
 */
export function delOppLenker(tekst: string): Tekstbit[] {
  const monster = /\bhttps?:\/\/[^\s«»"'<>]+|\b(?:[a-z0-9-]+\.){2,}[a-z]{2,}(?:\/[^\s«»"'<>]*)?|\b[a-z0-9-]+\.(?:com|no|so|io|org)\/[^\s«»"'<>]*/g;
  const ut: Tekstbit[] = [];
  let forrige = 0;
  for (const m of tekst.matchAll(monster)) {
    let treff = m[0];
    const start = m.index ?? 0;
    // Skilletegn på slutten hører til setningen.
    while (/[.,;:)]$/.test(treff)) treff = treff.slice(0, -1);
    if (/\.(sh|ps1)$/i.test(treff) || /@/.test(tekst.slice(Math.max(0, start - 1), start))) continue;
    if (start > forrige) ut.push({ tekst: tekst.slice(forrige, start) });
    ut.push({ tekst: treff, lenke: /^https?:\/\//.test(treff) ? treff : `https://${treff}` });
    forrige = start + treff.length;
  }
  if (forrige < tekst.length) ut.push({ tekst: tekst.slice(forrige) });
  return ut;
}
