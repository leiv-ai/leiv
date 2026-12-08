/**
 * Katalogen over ferdige koblinger: e-post, kalender, nettleser, verktøy og norske data.
 *
 * Hver oppføring beskriver hva koblingen gjør, hvem som lager den, hvor dataene går, hvilke felt brukeren
 * fyller ut og trinnvise instrukser på norsk. `lagOppsett(verdier)` gjør utfylte felt om til et oppsett for
 * en `Kobling` og skiller ut hemmelighetene, som lagres i nokler.json under `kobling:<id>:<suffiks>`:
 *   - e-post:   `passord`
 *   - kalender: `kalender:<indeks>` (selve iCal-lenken)
 *   - MCP:      `env:<NAVN>` (miljøvariabel) og `hode:<Navn>` (HTTP-hode)
 * Hemmeligheter havner aldri i konfig.json, i logger eller hos modellen.
 *
 * Alle pakker er låst til eksakte, kontrollerte versjoner. Oppgrader bevisst, aldri @latest.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { EpostOppsett, KalenderOppsett, Koblingstype, McpOppsett, NettleserOppsett } from "./typer.js";
import { relativeStier, relativStiVedLagring } from "./relativ-sti.js";
import { DATAMAPPE } from "../stier.js";
import { CLAUDE_UTVIDELSE, FANEGRUPPE, normaliserDomene, OPPLASTINGSVERKTOY, PLAYWRIGHT_MCP_PAKKE, PLAYWRIGHT_UTVIDELSE } from "./nettleser.js";
import { abonnementTillatt } from "../bygginnstillinger.js";

/* ---------- Typer ---------- */

export type Katalogkategori = "epost-kalender" | "nettleser" | "verktoy" | "norske-data";

/** Hva brukeren må gjøre for å koble til. */
export type Oppsettstype = "ingen" | "passord" | "innlogging" | "nokkel" | "egen-app";

export type Felttype = "tekst" | "passord" | "url" | "epost" | "valg";

export interface Katalogfelt {
  /** Nøkkelen i `verdier` som sendes til `lagOppsett`. */
  navn: string;
  etikett: string;
  type: Felttype;
  hjelp?: string;
  /** Alternativene for type «valg». */
  valg?: { verdi: string; tekst: string }[];
  /** Verdien lagres i nokler.json og vises aldri igjen. */
  hemmelig: boolean;
  paakrevd: boolean;
  /** Forhåndsvalgt verdi. Brukes også når feltet står tomt. */
  standard?: string;
  /** Eksempel som vises i et tomt felt. */
  plassholder?: string;
  /** Vis (og krev) feltet bare når et annet felt har en av disse verdiene. */
  visNaar?: { felt: string; verdier: string[] };
}

export interface KatalogOppsett {
  type: Koblingstype;
  epost?: EpostOppsett;
  kalender?: KalenderOppsett;
  nettleser?: NettleserOppsett;
  mcp?: McpOppsett;
  /** Hemmelige verdier per nøkkelsuffiks (f.eks. `passord`, `env:NOTION_TOKEN`). Lagres som `kobling:<id>:<suffiks>`. */
  hemmeligheter: Record<string, string>;
  /** Forslag til navn på koblingen, f.eks. «Gmail (ola@gmail.com)». */
  navnForslag?: string;
}

/** Innlogging som kjøres som en egen kommando (f.eks. device code for Microsoft 365). */
export interface Innlogging {
  /** Kommandoen for standardvalget i skjemaet. Bruk heller `innloggingskommando()`, som følger brukerens valg. */
  kommando: string;
  argumenter: string[];
  /** Hva som skjer, på norsk. Vises før innloggingen starter. */
  forklaring: string;
  /** Legges til koblingens egne argumenter, slik at innloggingen bruker samme oppsett (kontotype og tillatelser). */
  tilleggsargumenter: string[];
  /** Legges til koblingens egne argumenter for å sjekke innloggingen uten å starte serveren. */
  kontrollargumenter?: string[];
}

/** En trinnvis veiledning for én leverandør (f.eks. hvordan man finner iCal-lenken i Google Kalender). */
export interface Veiledning {
  tittel: string;
  steg: string[];
  merknad?: string;
}

export interface Katalogoppforing {
  id: string;
  navn: string;
  kategori: Katalogkategori;
  /** Klarspråk, 1–2 setninger. */
  beskrivelse: string;
  type: Koblingstype;
  /** true når koblingen er laget av leverandøren selv, eller er innebygd i Leiv (ingen tredjepart imellom). */
  offisiell: boolean;
  /** Tydelig merke i grensesnittet. «community» betyr laget av et uavhengig miljø eller en enkeltperson. */
  merke: "innebygd" | "offisiell" | "community" | "egen";
  vedlikeholder: string;
  lisens: string;
  lenke: string;
  /** Hvor dataene går, én setning. */
  personvern: string;
  oppsett: Oppsettstype;
  felt: Katalogfelt[];
  /** Nummererte instrukser på norsk (nummereres av grensesnittet). */
  steg: string[];
  /** Egne veiledninger per leverandør, f.eks. for Google, Outlook og iCloud. */
  veiledninger?: Veiledning[];
  /** Viktig forbehold som skal vises tydelig. */
  merknad?: string;
  /** false hvis Leiv ikke kan bruke koblingen ennå. Den vises, men kan ikke legges til. */
  stottet: boolean;
  /** Hvorfor koblingen ikke er støttet ennå. */
  ikkeStottetFordi?: string;
  /** Programmer brukeren må installere i tillegg til Leiv (for eksempel «uv»). */
  krever: string[];
  /** Låst pakke og versjon, f.eks. «@softeria/ms-365-mcp-server@0.193.0». */
  pakke?: string;
  /**
   * Verktøy (opprinnelig navn) som sender noe ut på brukerens vegne og derfor alltid krever et menneske. At listen finnes
   * (også tom), betyr at Leiv har gått gjennom verktøyene i den låste versjonen. Uten listen krever verktøy som ikke bare
   * leser, et menneske også med «Spør aldri», full tilgang og i planlagte oppgaver (se `erGjennomgatt` i index.ts).
   */
  kreverAlltidMenneske?: string[];
  /**
   * Verktøy (opprinnelig navn) som leser eller skriver filer på maskinen, med feltene som er stier. Leiv sperrer
   * de samme filene som for sine egne filverktøy, krever alltid et menneske og avslår skriving når koblingen er satt
   * til «Bare lese» (se `vurderLokaleFiler` i index.ts). Med `vanligRegel` kontrolleres bare stiene. Er de i orden,
   * gjelder koblingens vanlige regel (lesing er fri), slik som for Leivs egne filverktøy.
   */
  lokaleFiler?: Record<string, { felt: string[]; skriver: boolean; vanligRegel?: true }>;
  innlogging?: Innlogging;
  anbefalt?: boolean;
  /** true når en kobling til gir det samme som den første. Leiv lar deg da bare legge den til én gang. */
  bareEn?: boolean;
  /** Gjør utfylte felt om til oppsett og hemmeligheter. Kaster `OppsettFeil` med norsk melding ved feil. */
  lagOppsett: (verdier: Record<string, string | undefined>) => KatalogOppsett;
}

/** Katalogoppføringen uten funksjoner, klar for JSON (GET /api/koblinger/katalog). */
export type KatalogoppforingVisning = Omit<Katalogoppforing, "lagOppsett">;

/** Feil i utfylte felt. Meldingen er på norsk og kan vises direkte. `felt` peker på feltet som må rettes. */
export class OppsettFeil extends Error {
  constructor(
    melding: string,
    readonly felt?: string,
  ) {
    super(melding);
    this.name = "OppsettFeil";
  }
}

export const KATEGORIER: readonly { id: Katalogkategori; navn: string; beskrivelse: string }[] = [
  { id: "epost-kalender", navn: "E-post og kalender", beskrivelse: "Les og skriv e-post, og se avtalene dine." },
  { id: "nettleser", navn: "Nettleser", beskrivelse: "La agenten bruke nettsider for deg." },
  { id: "verktoy", navn: "Verktøy", beskrivelse: "Filer, nettsider og tjenester du bruker i arbeidet." },
  { id: "norske-data", navn: "Norske data", beskrivelse: "Åpne data fra norske offentlige registre." },
];

export const OPPSETTSTEKST: Readonly<Record<Oppsettstype, string>> = {
  ingen: "Ingen innlogging",
  passord: "App-passord",
  innlogging: "Innlogging i nettleser",
  nokkel: "Nøkkel eller hemmelig lenke",
  "egen-app": "Krever egen app hos leverandøren",
};

/* ---------- Låste versjoner ---------- */

const PAKKER = {
  ms365: "@softeria/ms-365-mcp-server@0.193.0",
  googleKalender: "@cocal/google-calendar-mcp@2.8.1",
  workspace: "workspace-mcp==2.7.1",
  filsystem: "@modelcontextprotocol/server-filesystem@2.4.1",
  fetch: "mcp-server-fetch==2026.11.27",
  notion: "@notionhq/notion-mcp-server@2.6.1",
  brreg: "brreg-mcp@0.1.1",
  kartverket: "kartverket-mcp@0.1.0",
  ssb: "ssb-mcp-server@1.0.0",
} as const;

/**
 * Skjæringsdato for versjonene i låsefilene. Oppdater låsefil og kontrollsummer ved en pakkeoppgradering.
 */
export const KONTROLLERT_FOR = "2026-11-28T00:00:00Z";

const GITHUB_URL = "https://api.githubcopilot.com/mcp/";
const NOTION_URL = "https://mcp.notion.com/mcp";
const GOOGLE_GMAIL_URL = "https://gmailmcp.googleapis.com/mcp/v1";
const GOOGLE_KALENDER_URL = "https://calendarmcp.googleapis.com/mcp/v1";

// Med pakkebehandleren, ikke et installasjonsskript fra nettet (samme regel som for Ollama, se src/ollama.ts).
const UV_STEG =
  "Installer programmet uv hvis du ikke har det. På Mac skriver du «brew install uv» i Terminal (med Homebrew), og på Windows skriver du «winget install astral-sh.uv» i PowerShell. " +
  "Ellers finner du veiledningen på docs.astral.sh/uv. Start Leiv på nytt etterpå.";

/* ---------- Validering ---------- */

type Verdier = Record<string, string | undefined>;
type Rensede = Record<string, string>;

const EPOSTMONSTER = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function synlig(f: Katalogfelt, rensede: Rensede): boolean {
  return !f.visNaar || f.visNaar.verdier.includes(rensede[f.visNaar.felt] ?? "");
}

/**
 * Kontrollerer og renser verdiene mot feltene: fjerner mellomrom i endene, fyller inn standardverdier,
 * krever påkrevde felt (bare når de vises) og sjekker e-post, nettadresser og valg.
 * Felt som er skjult, og nøkler som ikke er felt, blir ignorert.
 */
export function validerFelt(felt: readonly Katalogfelt[], verdier: Verdier): Rensede {
  const ut: Rensede = {};
  for (const f of felt) {
    if (!synlig(f, ut)) {
      ut[f.navn] = "";
      continue;
    }
    const raa = Object.prototype.hasOwnProperty.call(verdier, f.navn) ? verdier[f.navn] : undefined;
    let v = typeof raa === "string" ? raa.trim() : "";
    if (!v && f.standard !== undefined) v = f.standard;
    if (!v) {
      if (f.paakrevd) throw new OppsettFeil(`Fyll inn «${f.etikett}».`, f.navn);
      ut[f.navn] = "";
      continue;
    }
    if (f.type === "epost" && !EPOSTMONSTER.test(v)) {
      throw new OppsettFeil(`«${v}» ser ikke ut som en e-postadresse.`, f.navn);
    }
    if (f.type === "url") {
      let url: URL | undefined;
      try {
        url = new URL(v);
      } catch {
        url = undefined;
      }
      if (!url || !["http:", "https:", "webcal:", "webcals:"].includes(url.protocol)) {
        throw new OppsettFeil(`«${f.etikett}» må være en nettadresse som begynner med https://.`, f.navn);
      }
      // Lenker og nøkler skal ikke gå ukryptert over nettet. http:// går bare til en tjeneste på denne maskinen.
      if (url.protocol === "http:" && !erDenneMaskinen(url.hostname)) {
        throw new OppsettFeil(`«${f.etikett}» må begynne med https://. Leiv sender ikke lenker og nøkler ukryptert (http://) over nettet.`, f.navn);
      }
    }
    if (f.type === "valg" && !f.valg?.some((o) => o.verdi === v)) {
      throw new OppsettFeil(`Velg et av alternativene for «${f.etikett}».`, f.navn);
    }
    ut[f.navn] = v;
  }
  return ut;
}

/**
 * true for localhost, 127.0.0.0/8 og ::1 (vertsnavnet slik URL gir det). Ikke for navn under .localhost: de kan slås opp i
 * DNS på maskiner som ikke behandler dem spesielt, og da kunne en lenke eller nøkkel gå ukryptert til en annen maskin.
 */
export function erDenneMaskinen(vert: string): boolean {
  const v = vert.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  return v === "localhost" || v === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v);
}

function utenOmrade(navn: string): string {
  return navn.replace(/\s+/g, "");
}

function sjekkVert(vert: string, felt: string, etikett: string): string {
  const v = vert.toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(v) && v !== "localhost") {
    throw new OppsettFeil(`«${etikett}» må være et servernavn, for eksempel imap.eksempel.no (uten https:// og uten mellomrom).`, felt);
  }
  return v;
}

function sjekkPort(port: string, felt: string, etikett: string): number {
  const n = Number(port);
  if (!/^\d+$/.test(port) || !Number.isInteger(n) || n < 1 || n > 65535) {
    throw new OppsettFeil(`«${etikett}» må være et tall mellom 1 og 65535.`, felt);
  }
  return n;
}

/** Utvider ~ til hjemmemappen og krever en hel sti. */
function helSti(sti: string, felt: string): string {
  let s = sti.trim();
  if (s === "~" || s.startsWith("~/") || s.startsWith("~\\")) s = path.join(os.homedir(), s.slice(1));
  if (!path.isAbsolute(s)) {
    throw new OppsettFeil(`Skriv hele stien, for eksempel ${path.join(os.homedir(), "Dokumenter")}.`, felt);
  }
  return path.normalize(s);
}

/** Deler en argumentlinje på mellomrom. "…" og '…' holder sammen. Omvendt skråstrek beholdes (Windows-stier). */
export function delArgumenter(tekst: string): string[] {
  const ut: string[] = [];
  let gjeldende = "";
  let harToken = false;
  let sitat: '"' | "'" | undefined;
  for (const tegn of tekst) {
    if (sitat) {
      if (tegn === sitat) sitat = undefined;
      else gjeldende += tegn;
    } else if (tegn === '"' || tegn === "'") {
      sitat = tegn;
      harToken = true;
    } else if (/\s/.test(tegn)) {
      if (harToken) ut.push(gjeldende);
      gjeldende = "";
      harToken = false;
    } else {
      gjeldende += tegn;
      harToken = true;
    }
  }
  if (sitat) throw new OppsettFeil("Et anførselstegn i argumentene mangler slutt.", "argumenter");
  if (harToken) ut.push(gjeldende);
  return ut;
}

/* ---------- Byggeklosser ---------- */

type Definisjon = Omit<Katalogoppforing, "lagOppsett" | "stottet" | "krever"> & {
  stottet?: boolean;
  krever?: string[];
  lag: (v: Rensede) => KatalogOppsett;
};

function oppforing(d: Definisjon): Katalogoppforing {
  const { lag, ...resten } = d;
  const o: Katalogoppforing = {
    ...resten,
    stottet: d.stottet ?? true,
    krever: d.krever ?? [],
    lagOppsett: (verdier) => {
      const rensede = validerFelt(o.felt, verdier ?? {});
      const resultat = lag(rensede);
      if (resultat.type !== o.type) throw new Error(`Intern feil: ${o.id} ga type ${resultat.type}.`);
      return resultat;
    },
  };
  return o;
}

const FELT_EPOST: Katalogfelt = {
  navn: "epost",
  etikett: "E-postadresse",
  type: "epost",
  hemmelig: false,
  paakrevd: true,
};

const FELT_FRANAVN: Katalogfelt = {
  navn: "fraNavn",
  etikett: "Navnet ditt i Fra-feltet",
  type: "tekst",
  hjelp: "Valgfritt. Vises for mottakerne, for eksempel «Kari Nordmann».",
  hemmelig: false,
  paakrevd: false,
};

const FELT_TILGANG_LES: Katalogfelt = {
  navn: "tilgang",
  etikett: "Hva agenten kan gjøre",
  type: "valg",
  valg: [
    { verdi: "les", tekst: "Bare lese" },
    { verdi: "skriv", tekst: "Lese og endre" },
  ],
  standard: "les",
  hemmelig: false,
  paakrevd: true,
};

type Epostservere = Omit<EpostOppsett, "leverandor" | "bruker" | "fra" | "fraNavn">;

const EPOSTSERVERE: Record<"gmail" | "icloud" | "fastmail", Epostservere> = {
  gmail: { imapVert: "imap.gmail.com", imapPort: 993, imapSikker: true, smtpVert: "smtp.gmail.com", smtpPort: 465, smtpSikker: true },
  icloud: { imapVert: "imap.mail.me.com", imapPort: 993, imapSikker: true, smtpVert: "smtp.mail.me.com", smtpPort: 587, smtpSikker: false },
  fastmail: {
    imapVert: "imap.fastmail.com",
    imapPort: 993,
    imapSikker: true,
    smtpVert: "smtp.fastmail.com",
    smtpPort: 465,
    smtpSikker: true,
  },
};

function epostOppsett(leverandor: keyof typeof EPOSTSERVERE, navn: string, v: Rensede, passord: string): KatalogOppsett {
  const epost: EpostOppsett = { leverandor, ...EPOSTSERVERE[leverandor], bruker: v.epost };
  if (v.fraNavn) epost.fraNavn = v.fraNavn;
  return { type: "epost", epost, hemmeligheter: { passord }, navnForslag: `${navn} (${v.epost})` };
}

function npx(pakke: string, ...argumenter: string[]): McpOppsett {
  return { transport: "stdio", kommando: "npx", argumenter: ["-y", pakke, ...argumenter] };
}

function utenBearer(token: string): string {
  return token.replace(/^bearer\s+/i, "").trim();
}

function sjekkToken(token: string, felt: string): string {
  const t = utenBearer(token);
  if (!t || /\s/.test(t)) throw new OppsettFeil("Nøkkelen kan ikke inneholde mellomrom. Kopier den på nytt.", felt);
  return t;
}

/* ---------- Katalogen ---------- */

/** Felles slutt på personverntekstene: det agenten leser gjennom koblingen, blir en del av samtalen. */
const TIL_MODELLEN = "sendes videre til modellen du har valgt";

/**
 * Verktøy i Microsoft 365 (forhåndsvalget «outlook» i 0.193.0) som sender noe ut eller deler noe med andre.
 * Kalenderverktøyene er med fordi Microsoft sender invitasjoner, endringer, avlysninger og svar på e-post til
 * deltakerne, med tekst agenten har skrevet.
 */
const MS365_SENDING = [
  // E-post
  "send-mail",
  "send-draft-message",
  "reply-mail-message",
  "reply-all-mail-message",
  "forward-mail-message",
  // Regler kan videresende all e-post automatisk.
  "create-mail-rule",
  "update-mail-rule",
  // Automatiske svar går ut til alle som skriver til deg.
  "update-mailbox-settings",
  // Kalender: invitasjoner, endringer og avlysninger til deltakerne.
  "create-calendar-event",
  "create-specific-calendar-event",
  "update-calendar-event",
  "update-specific-calendar-event",
  "cancel-calendar-event",
  "delete-calendar-event",
  "delete-specific-calendar-event",
  "forward-calendar-event",
  // Svar på invitasjoner går til den som inviterte, med en valgfri kommentar.
  "accept-calendar-event",
  "decline-calendar-event",
  "tentatively-accept-calendar-event",
  // Deling av kalenderen med en hvilken som helst adresse.
  "create-my-calendar-permission",
  "update-my-calendar-permission",
  // Vedlegg fra en fil på maskinen, og en adresse andre kan laste opp filer til (slås på med egne innstillinger).
  "upload-attachment-from-file",
  "get-upload-url",
];

/**
 * Verktøy i Microsoft 365 (ms-365-mcp-server 0.193.0) som bruker filer på maskinen. download-bytes-to-file finnes også
 * med «Bare lese» (--read-only), fordi serveren bare regner endringer i Microsoft 365 som skriving.
 */
const MS365_LOKALE_FILER: Katalogoppforing["lokaleFiler"] = {
  "download-bytes-to-file": { felt: ["outputPath"], skriver: true },
  "upload-attachment-from-file": { felt: ["filePath"], skriver: false },
};

/**
 * Verktøy i Google Kalender (@cocal/google-calendar-mcp 2.8.1) som sender invitasjoner, endringer, avlysninger eller
 * svar til deltakerne (sendUpdates, standard «all» for endring og sletting).
 */
const GOOGLE_KALENDER_SENDING = ["create-event", "create-events", "update-event", "delete-event", "respond-to-event"];

/**
 * Verktøy i Google Workspace (workspace-mcp 2.7.1) som sender noe ut eller deler noe. manage_event sender
 * invitasjoner og svar. De siste finnes bare med «--tool-tier extended», men er med i tilfelle nivået endres.
 */
const WORKSPACE_SENDING = [
  "send_gmail_message",
  "manage_event",
  // Filtre kan videresende e-post automatisk.
  "manage_gmail_filter",
  "manage_out_of_office",
  // Deling av filer i Disk.
  "manage_drive_access",
  "set_drive_file_permissions",
];

/** Nettleserverktøy som laster opp filer eller skjermbilder til en nettside. */
const NETTLESER_KREVER_MENNESKE = [...OPPLASTINGSVERKTOY];

const microsoft365 = oppforing({
  id: "microsoft-365",
  navn: "Microsoft 365 og Outlook",
  kategori: "epost-kalender",
  beskrivelse:
    "Les og skriv e-post, se og lag kalenderavtaler og slå opp kontakter i Outlook. Virker med personlige kontoer (Outlook.com og Hotmail) og med jobb- og skolekontoer.",
  type: "mcp",
  offisiell: false,
  merke: "community",
  vedlikeholder: "Softeria (eirikb) – uavhengig miljø, ikke Microsoft",
  lisens: "MIT",
  lenke: "https://github.com/Softeria/ms-365-mcp-server",
  personvern: `Serveren kjører på maskinen din og henter dataene direkte fra Microsoft, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "innlogging",
  merknad:
    "Laget av Softeria, et uavhengig miljø, ikke av Microsoft. På jobb- og skolekontoer kan IT-avdelingen måtte godkjenne appen før du kan logge inn.",
  krever: [],
  pakke: PAKKER.ms365,
  anbefalt: true,
  kreverAlltidMenneske: MS365_SENDING,
  lokaleFiler: MS365_LOKALE_FILER,
  felt: [
    {
      navn: "kontotype",
      etikett: "Kontotype",
      type: "valg",
      valg: [
        { verdi: "personlig", tekst: "Personlig konto (Outlook.com, Hotmail, Live)" },
        { verdi: "jobb", tekst: "Jobb- eller skolekonto (Microsoft 365)" },
      ],
      standard: "personlig",
      hemmelig: false,
      paakrevd: true,
    },
    {
      navn: "tilgang",
      etikett: "Hva agenten kan gjøre",
      type: "valg",
      valg: [
        { verdi: "skriv", tekst: "Lese, lage utkast, sende og endre kalenderen (du godkjenner alltid det som sendes ut)" },
        { verdi: "les", tekst: "Bare lese" },
      ],
      standard: "skriv",
      hemmelig: false,
      paakrevd: true,
    },
  ],
  steg: [
    "Velg om du bruker en personlig konto (Outlook.com, Hotmail eller Live) eller en jobb- eller skolekonto.",
    "Trykk «Logg inn». Leiv viser en kode og en lenke til Microsoft.",
    "Åpne lenken i nettleseren, skriv inn koden og logg inn med Microsoft-kontoen din.",
    "Godta tilgangene appen ber om: lese og sende e-post, kalenderen og kontaktene dine.",
    "Bruker du en jobb- eller skolekonto og får beskjed om at en administrator må godkjenne appen, ber du IT-avdelingen om å godkjenne «ms-365-mcp-server» fra Softeria.",
    "Når du er logget inn, sjekker Leiv at tilkoblingen virker.",
  ],
  innlogging: {
    kommando: "npx",
    argumenter: ["-y", PAKKER.ms365, "--preset", "outlook", "--login"],
    tilleggsargumenter: ["--login"],
    kontrollargumenter: ["--verify-login"],
    forklaring:
      "Leiv starter innloggingen hos Microsoft og viser en kode og en lenke. Åpne lenken, skriv inn koden og logg inn. " +
      "Innloggingen lagres kryptert på maskinen din, ikke hos Leiv eller andre.",
  },
  lag: (v) => {
    const argumenter = ["-y", PAKKER.ms365];
    if (v.kontotype === "jobb") argumenter.push("--org-mode");
    argumenter.push("--preset", "outlook");
    if (v.tilgang === "les") argumenter.push("--read-only");
    const mcp: McpOppsett = { transport: "stdio", kommando: "npx", argumenter };
    // Personlige kontoer må bruke «consumers». Via «common» avvises fornyelse av innloggingen.
    if (v.kontotype !== "jobb") mcp.miljo = { MS365_MCP_TENANT_ID: "consumers" };
    return {
      type: "mcp",
      mcp,
      hemmeligheter: {},
      navnForslag: v.kontotype === "jobb" ? "Microsoft 365 (jobb)" : "Outlook",
    };
  },
});

const gmail = oppforing({
  id: "gmail",
  navn: "Gmail",
  kategori: "epost-kalender",
  beskrivelse:
    "Søk i og les e-posten din, og lag utkast eller send e-post fra Gmail. Leiv kobler seg til med et app-passord, så du trenger ikke å lage noen app hos Google.",
  type: "epost",
  offisiell: true,
  merke: "innebygd",
  vedlikeholder: "Leiv (innebygd)",
  lisens: "MIT",
  lenke: "https://support.google.com/mail/answer/185833",
  personvern: `Leiv henter e-posten direkte fra Google til maskinen din, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "passord",
  anbefalt: true,
  merknad:
    "App-passordet slutter å virke hvis du bytter passordet til Google-kontoen. Administratoren kan ha slått av app-passord for jobb- og skolekontoer.",
  felt: [
    FELT_EPOST,
    {
      navn: "passord",
      etikett: "App-passord",
      type: "passord",
      hjelp: "Passordet på 16 tegn som Google lager for deg, ikke det vanlige passordet ditt. Det lagres bare på maskinen din.",
      plassholder: "abcd efgh ijkl mnop",
      hemmelig: true,
      paakrevd: true,
    },
    FELT_FRANAVN,
  ],
  steg: [
    "Gå til myaccount.google.com/security og slå på «Totrinnsbekreftelse» hvis den ikke er på fra før.",
    "Gå til myaccount.google.com/apppasswords.",
    "Skriv et navn på app-passordet, for eksempel «Leiv», og trykk «Opprett».",
    "Kopier passordet på 16 tegn og lim det inn her. Mellomrommene spiller ingen rolle.",
    "Skriv inn e-postadressen din og trykk «Koble til». Leiv tester tilkoblingen.",
  ],
  lag: (v) => {
    // Google viser app-passordet i grupper på fire med mellomrom. Selve passordet har ingen mellomrom.
    const passord = utenOmrade(v.passord);
    if (passord.length !== 16) {
      throw new OppsettFeil("Et app-passord fra Google har 16 bokstaver. Kopier det på nytt.", "passord");
    }
    return epostOppsett("gmail", "Gmail", v, passord);
  },
});

const icloudMail = oppforing({
  id: "icloud-mail",
  navn: "iCloud Mail",
  kategori: "epost-kalender",
  beskrivelse:
    "Søk i og les e-posten din i iCloud, og lag utkast eller send e-post. Leiv kobler seg til med et app-spesifikt passord fra Apple.",
  type: "epost",
  offisiell: true,
  merke: "innebygd",
  vedlikeholder: "Leiv (innebygd)",
  lisens: "MIT",
  lenke: "https://support.apple.com/102654",
  personvern: `Leiv henter e-posten direkte fra Apple til maskinen din, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "passord",
  merknad: "Passordet trekkes tilbake hvis du bytter passordet til Apple-kontoen. Da må du lage et nytt.",
  felt: [
    { ...FELT_EPOST, etikett: "iCloud-adresse", plassholder: "navn@icloud.com" },
    {
      navn: "passord",
      etikett: "App-spesifikt passord",
      type: "passord",
      hjelp: "Passordet Apple lager for deg (fire grupper med bokstaver), ikke passordet til Apple-kontoen. Det lagres bare på maskinen din.",
      plassholder: "abcd-efgh-ijkl-mnop",
      hemmelig: true,
      paakrevd: true,
    },
    FELT_FRANAVN,
  ],
  steg: [
    "Sørg for at tofaktorautentisering er slått på for Apple-kontoen din.",
    "Gå til account.apple.com og logg inn.",
    "Velg «Logg på og sikkerhet» og deretter «App-spesifikke passord».",
    "Lag et nytt passord, gi det navnet «Leiv», og kopier det.",
    "Lim inn passordet her sammen med iCloud-adressen din (for eksempel navn@icloud.com), og trykk «Koble til».",
  ],
  lag: (v) => epostOppsett("icloud", "iCloud Mail", v, utenOmrade(v.passord)),
});

const fastmail = oppforing({
  id: "fastmail",
  navn: "Fastmail",
  kategori: "epost-kalender",
  beskrivelse: "Søk i og les e-posten din i Fastmail, og lag utkast eller send e-post. Leiv kobler seg til med et app-passord.",
  type: "epost",
  offisiell: true,
  merke: "innebygd",
  vedlikeholder: "Leiv (innebygd)",
  lisens: "MIT",
  lenke: "https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords",
  personvern: `Leiv henter e-posten direkte fra Fastmail til maskinen din, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "passord",
  felt: [
    FELT_EPOST,
    { navn: "passord", etikett: "App-passord", type: "passord", hjelp: "Lagres bare på maskinen din.", hemmelig: true, paakrevd: true },
    FELT_FRANAVN,
  ],
  steg: [
    "Logg inn på Fastmail og gå til Innstillinger → Personvern og sikkerhet → App-passord.",
    "Lag et nytt app-passord med tilgang til e-post (IMAP og SMTP), og gi det navnet «Leiv».",
    "Kopier passordet og lim det inn her sammen med e-postadressen din, og trykk «Koble til».",
  ],
  lag: (v) => epostOppsett("fastmail", "Fastmail", v, utenOmrade(v.passord)),
});

const MICROSOFT_VERTER = /(^|\.)(office365\.com|outlook\.com|hotmail\.com|live\.com)$/;

const annenEpost = oppforing({
  id: "annen-epost",
  navn: "Annen e-post (IMAP og SMTP)",
  kategori: "epost-kalender",
  beskrivelse:
    "Koble til e-post fra en hvilken som helst leverandør som støtter IMAP og SMTP, for eksempel webhotellet eller internettleverandøren din.",
  type: "epost",
  offisiell: true,
  merke: "innebygd",
  vedlikeholder: "Leiv (innebygd)",
  lisens: "MIT",
  lenke: "https://no.wikipedia.org/wiki/Internet_Message_Access_Protocol",
  personvern: `Leiv henter e-posten direkte fra leverandøren til maskinen din, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "passord",
  merknad: "Outlook.com og Microsoft 365 godtar ikke passord over IMAP. Bruk «Microsoft 365 og Outlook» i stedet.",
  felt: [
    FELT_EPOST,
    {
      navn: "bruker",
      etikett: "Brukernavn",
      type: "tekst",
      hjelp: "La feltet stå tomt hvis brukernavnet er e-postadressen.",
      hemmelig: false,
      paakrevd: false,
    },
    {
      navn: "passord",
      etikett: "Passord eller app-passord",
      type: "passord",
      hjelp: "Har du totrinnsbekreftelse, må du som regel lage et app-passord hos leverandøren. Passordet lagres bare på maskinen din.",
      hemmelig: true,
      paakrevd: true,
    },
    {
      navn: "imapVert",
      etikett: "Server for innkommende e-post (IMAP)",
      type: "tekst",
      plassholder: "imap.eksempel.no",
      hemmelig: false,
      paakrevd: true,
    },
    {
      navn: "imapPort",
      etikett: "Port for IMAP",
      type: "tekst",
      hjelp: "993 gir kryptert tilkobling fra start (TLS). 143 bruker STARTTLS.",
      standard: "993",
      hemmelig: false,
      paakrevd: true,
    },
    {
      navn: "smtpVert",
      etikett: "Server for utgående e-post (SMTP)",
      type: "tekst",
      plassholder: "smtp.eksempel.no",
      hemmelig: false,
      paakrevd: true,
    },
    {
      navn: "smtpPort",
      etikett: "Port for SMTP",
      type: "tekst",
      hjelp: "465 gir kryptert tilkobling fra start (TLS). 587 bruker STARTTLS.",
      standard: "587",
      hemmelig: false,
      paakrevd: true,
    },
    FELT_FRANAVN,
  ],
  steg: [
    "Finn servernavn og porter for innkommende (IMAP) og utgående (SMTP) e-post hos leverandøren din. De står ofte under «Oppsett i e-postprogram».",
    "Har du totrinnsbekreftelse, lager du et app-passord hos leverandøren. Ellers bruker du det vanlige passordet.",
    "Fyll inn feltene og trykk «Koble til». Leiv tester både innkommende og utgående e-post.",
  ],
  lag: (v) => {
    const imapVert = sjekkVert(v.imapVert, "imapVert", "Server for innkommende e-post (IMAP)");
    const smtpVert = sjekkVert(v.smtpVert, "smtpVert", "Server for utgående e-post (SMTP)");
    if (MICROSOFT_VERTER.test(imapVert) || MICROSOFT_VERTER.test(smtpVert)) {
      throw new OppsettFeil(
        "Outlook.com og Microsoft 365 godtar ikke passord over IMAP og SMTP. Bruk «Microsoft 365 og Outlook» i katalogen i stedet.",
        "imapVert",
      );
    }
    const imapPort = sjekkPort(v.imapPort, "imapPort", "Port for IMAP");
    const smtpPort = sjekkPort(v.smtpPort, "smtpPort", "Port for SMTP");
    const epost: EpostOppsett = {
      leverandor: "annen",
      imapVert,
      imapPort,
      // 143 bruker STARTTLS, de andre (993) TLS fra start.
      imapSikker: imapPort !== 143,
      smtpVert,
      smtpPort,
      // 587, 25 og 2525 bruker STARTTLS, de andre (465) TLS fra start.
      smtpSikker: ![587, 25, 2525].includes(smtpPort),
      bruker: v.bruker || v.epost,
    };
    if (v.bruker && v.bruker !== v.epost) epost.fra = v.epost;
    if (v.fraNavn) epost.fraNavn = v.fraNavn;
    // Fjern bare linjeskift som følger med ved innliming. Vanlige passord kan inneholde mellomrom.
    const passord = v.passord.replace(/[\r\n]+/g, "");
    return { type: "epost", epost, hemmeligheter: { passord }, navnForslag: `E-post (${v.epost})` };
  },
});

/* Kalender */

const KALENDERPLASSER = 3;

function kalenderfelt(): Katalogfelt[] {
  const felt: Katalogfelt[] = [];
  for (let i = 1; i <= KALENDERPLASSER; i++) {
    const nr = i === 1 ? "" : String(i);
    const valgfritt = i === 1 ? "" : " (valgfritt)";
    felt.push(
      {
        navn: `lenke${nr}`,
        etikett: i === 1 ? "iCal-lenke" : `iCal-lenke ${i}${valgfritt}`,
        type: "url",
        ...(i === 1 ? { hjelp: "Lenken er hemmelig. Den lagres bare på maskinen din og vises aldri for modellen." } : {}),
        plassholder: "https://calendar.google.com/calendar/ical/…/basic.ics",
        hemmelig: true,
        paakrevd: i === 1,
      },
      {
        navn: `navn${nr}`,
        etikett: i === 1 ? "Navn på kalenderen" : `Navn på kalender ${i}${valgfritt}`,
        type: "tekst",
        plassholder: i === 1 ? "Jobb" : "Privat",
        hemmelig: false,
        paakrevd: false,
      },
    );
  }
  return felt;
}

const kalenderIcal = oppforing({
  id: "kalender-ical",
  navn: "Kalender via iCal-lenke",
  kategori: "epost-kalender",
  beskrivelse:
    "Se avtalene i Google Kalender, Outlook eller iCloud med en hemmelig iCal-lenke. Leiv kan bare lese kalenderen, ikke endre den.",
  type: "kalender",
  offisiell: true,
  merke: "innebygd",
  vedlikeholder: "Leiv (innebygd)",
  lisens: "MIT",
  lenke: "https://support.google.com/calendar/answer/37648",
  personvern: `Leiv henter avtalene direkte fra leverandøren, og det agenten leser, ${TIL_MODELLEN}, men selve lenken lagres bare på maskinen din.`,
  oppsett: "nokkel",
  anbefalt: true,
  felt: kalenderfelt(),
  steg: [
    "Finn den hemmelige iCal-lenken til kalenderen hos leverandøren din. Se veiledningen for Google, Outlook eller iCloud.",
    "Lim inn lenken og gi kalenderen et navn, for eksempel «Jobb».",
    "Vil du ha med flere kalendere, kan du lime inn opptil tre lenker.",
    "Trykk «Koble til». Leiv henter kalenderen og sjekker at lenken virker.",
  ],
  veiledninger: [
    {
      tittel: "Google Kalender",
      steg: [
        "Åpne Google Kalender på en datamaskin (calendar.google.com).",
        "Trykk på tannhjulet øverst til høyre og velg «Innstillinger».",
        "Velg kalenderen under «Innstillinger for mine kalendere» i menyen til venstre.",
        "Velg «Integrer kalender».",
        "Kopier «Hemmelig adresse i iCal-format».",
      ],
      merknad:
        "Ikke del lenken med andre. Har du delt den ved en feil, trykker du «Tilbakestill» samme sted. I jobb- og skolekontoer kan administratoren ha slått av deling.",
    },
    {
      tittel: "Outlook",
      steg: [
        "Åpne Outlook på nettet (outlook.com eller outlook.office.com) og gå til kalenderen.",
        "Åpne «Innstillinger» og velg «Delte kalendere».",
        "Under «Publiser en kalender» velger du kalenderen og hvor mye som skal vises, og trykker «Publiser».",
        "Kopier ICS-lenken. HTML-lenken virker ikke i Leiv.",
      ],
      merknad:
        "I jobb- og skolekontoer kan administratoren ha slått av publisering. Bruk da «Microsoft 365 og Outlook» i stedet.",
    },
    {
      tittel: "iCloud",
      steg: [
        "Gå til icloud.com/calendar og logg inn.",
        "Trykk på info-knappen ved siden av kalenderen.",
        "Slå på «Offentlig kalender» og trykk «Kopier».",
        "Lim inn lenken som den er. Den begynner med webcal://.",
      ],
      merknad: "Alle som har lenken, kan se kalenderen. Slå av «Offentlig kalender» for å stoppe delingen.",
    },
  ],
  lag: (v) => {
    const kalendere: { navn: string }[] = [];
    const hemmeligheter: Record<string, string> = {};
    for (let i = 1; i <= KALENDERPLASSER; i++) {
      const nr = i === 1 ? "" : String(i);
      const lenke = v[`lenke${nr}`];
      if (!lenke) {
        if (v[`navn${nr}`]) throw new OppsettFeil(`Lim inn iCal-lenken til «${v[`navn${nr}`]}».`, `lenke${nr}`);
        continue;
      }
      const url = new URL(lenke);
      if (/\.html?$/i.test(url.pathname)) {
        throw new OppsettFeil("Dette er HTML-lenken. Bruk ICS-lenken (den slutter som regel på .ics).", `lenke${nr}`);
      }
      const indeks = kalendere.length;
      kalendere.push({ navn: v[`navn${nr}`] || (indeks === 0 ? "Kalender" : `Kalender ${indeks + 1}`) });
      hemmeligheter[`kalender:${indeks}`] = lenke;
    }
    return {
      type: "kalender",
      kalender: { kalendere },
      hemmeligheter,
      navnForslag: kalendere.length === 1 ? kalendere[0].navn : "Kalendere",
    };
  },
});

/* Google */

const googleWorkspace = oppforing({
  id: "google-workspace",
  navn: "Google Workspace (avansert)",
  kategori: "epost-kalender",
  beskrivelse:
    "Bruk Gmail, Google Kalender og eventuelt Disk, Dokumenter og Regneark gjennom din egen OAuth-klient hos Google. Du eller IT-avdelingen må lage en app i Google Cloud først.",
  type: "mcp",
  offisiell: false,
  merke: "community",
  vedlikeholder: "taylorwilsdon – uavhengig miljø, ikke Google",
  lisens: "MIT",
  lenke: "https://github.com/taylorwilsdon/google_workspace_mcp",
  personvern: `Serveren kjører på maskinen din og henter dataene direkte fra Google, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "egen-app",
  merknad:
    "Krever programmet uv og en egen OAuth-klient i Google Cloud. Google tilbyr ingen enklere innlogging for Gmail og Kalender. Vil du bare lese og sende e-post, er «Gmail» med app-passord enklere.",
  krever: ["uv"],
  pakke: PAKKER.workspace,
  kreverAlltidMenneske: WORKSPACE_SENDING,
  felt: [
    {
      navn: "klientId",
      etikett: "Klient-ID",
      type: "tekst",
      plassholder: "1234567890-abc.apps.googleusercontent.com",
      hemmelig: false,
      paakrevd: true,
    },
    { navn: "klienthemmelighet", etikett: "Klienthemmelighet", type: "passord", plassholder: "GOCSPX-…", hemmelig: true, paakrevd: true },
    { ...FELT_EPOST, etikett: "Google-kontoen din" },
    {
      navn: "tjenester",
      etikett: "Tjenester",
      type: "valg",
      valg: [
        { verdi: "epost-kalender", tekst: "Gmail og Kalender" },
        { verdi: "epost", tekst: "Bare Gmail" },
        { verdi: "kalender", tekst: "Bare Kalender" },
        { verdi: "alt", tekst: "Gmail, Kalender, Disk, Dokumenter og Regneark" },
      ],
      standard: "epost-kalender",
      hemmelig: false,
      paakrevd: true,
    },
    { ...FELT_TILGANG_LES, standard: "skriv" },
  ],
  steg: [
    UV_STEG,
    "Gå til console.cloud.google.com og lag et nytt prosjekt, eller velg et du har fra før.",
    "Slå på API-ene du trenger under «API-er og tjenester» → «Bibliotek»: Gmail API og Google Calendar API, og eventuelt Google Drive, Docs og Sheets.",
    "Sett opp samtykkeskjermen (Google Auth Platform). I en Google Workspace-organisasjon velger du «Intern». For en privat konto velger du «Ekstern» og legger deg selv til som testbruker.",
    "Gå til «Klienter», lag en ny OAuth-klient-ID og velg typen «Skrivebordsapp» (Desktop app).",
    "Kopier klient-ID-en og klienthemmeligheten og lim dem inn her, sammen med e-postadressen til Google-kontoen.",
    "Første gang agenten bruker Google, får du en lenke for å logge inn. Åpne den, velg kontoen og godta tilgangene. Innloggingen lagres på maskinen din.",
    "Står appen i testmodus («Ekstern»), må du logge inn på nytt hver sjuende dag. Med «Intern» slipper du det.",
    "Denne serveren trenger ikke Googles innstilling «Use this client for an AI-powered agent», fordi den bruker Googles vanlige API-er.",
  ],
  lag: (v) => {
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(v.klientId)) {
      throw new OppsettFeil("Klient-ID-en slutter på .apps.googleusercontent.com. Kopier den på nytt fra Google Cloud.", "klientId");
    }
    const tjenester: Record<string, string[]> = {
      "epost-kalender": ["gmail", "calendar"],
      epost: ["gmail"],
      kalender: ["calendar"],
      alt: ["gmail", "calendar", "drive", "docs", "sheets"],
    };
    const argumenter = [PAKKER.workspace, "--single-user", "--tools", ...tjenester[v.tjenester], "--tool-tier", "core"];
    if (v.tilgang === "les") argumenter.push("--read-only");
    return {
      type: "mcp",
      mcp: {
        transport: "stdio",
        kommando: "uvx",
        argumenter,
        miljo: { GOOGLE_OAUTH_CLIENT_ID: v.klientId, USER_GOOGLE_EMAIL: v.epost },
        miljoNavn: ["GOOGLE_OAUTH_CLIENT_SECRET"],
      },
      hemmeligheter: { "env:GOOGLE_OAUTH_CLIENT_SECRET": sjekkToken(v.klienthemmelighet, "klienthemmelighet") },
      navnForslag: `Google (${v.epost})`,
    };
  },
});

const googleKalender = oppforing({
  id: "google-kalender",
  navn: "Google Kalender (avansert)",
  kategori: "epost-kalender",
  beskrivelse:
    "Les, lag og endre avtaler i Google Kalender gjennom din egen OAuth-klient hos Google. Du må lage en app i Google Cloud først.",
  type: "mcp",
  offisiell: false,
  merke: "community",
  vedlikeholder: "nspady – uavhengig miljø, ikke Google",
  lisens: "MIT",
  lenke: "https://github.com/nspady/google-calendar-mcp",
  personvern: `Serveren kjører på maskinen din og henter avtalene direkte fra Google Kalender, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "egen-app",
  merknad: "Vil du bare se avtalene, er «Kalender via iCal-lenke» enklere. Den krever ingen app hos Google.",
  krever: [],
  pakke: PAKKER.googleKalender,
  kreverAlltidMenneske: GOOGLE_KALENDER_SENDING,
  felt: [
    {
      navn: "legitimasjonsfil",
      etikett: "Sti til nøkkelfilen fra Google (JSON)",
      type: "tekst",
      hjelp: "Filen du lastet ned da du laget OAuth-klienten. Skriv hele stien.",
      plassholder: path.join(os.homedir(), ".leiv", "gcp-oauth.keys.json"),
      hemmelig: false,
      paakrevd: true,
    },
  ],
  steg: [
    "Gå til console.cloud.google.com og lag et nytt prosjekt.",
    "Slå på Google Calendar API for prosjektet.",
    "Sett opp samtykkeskjermen. For en privat konto velger du «Ekstern» og legger deg selv til som testbruker under «Målgruppe».",
    "Lag en OAuth-klient-ID av typen «Skrivebordsapp» (Desktop app), og last ned JSON-filen.",
    "Legg filen et trygt sted, for eksempel i mappen .leiv i hjemmemappen din, og skriv inn stien til filen her.",
    "Trykk «Logg inn». Leiv åpner Google-innloggingen i nettleseren.",
    "Står appen i testmodus, må du logge inn på nytt hver sjuende dag.",
  ],
  innlogging: {
    kommando: "npx",
    argumenter: ["-y", PAKKER.googleKalender, "auth"],
    tilleggsargumenter: ["auth"],
    forklaring:
      "Leiv åpner Google-innloggingen i nettleseren. Velg kontoen din og godta tilgangen til kalenderen. Innloggingen lagres på maskinen din.",
  },
  lag: (v) => {
    const sti = helSti(v.legitimasjonsfil, "legitimasjonsfil");
    if (!fs.existsSync(sti) || !fs.statSync(sti).isFile()) {
      throw new OppsettFeil(`Finner ikke filen ${sti}.`, "legitimasjonsfil");
    }
    return {
      type: "mcp",
      mcp: { ...npx(PAKKER.googleKalender), miljo: { GOOGLE_OAUTH_CREDENTIALS: sti } },
      hemmeligheter: {},
      navnForslag: "Google Kalender",
    };
  },
});

const googleOffisiell = oppforing({
  id: "google-offisiell",
  navn: "Gmail og Google Kalender fra Google",
  kategori: "epost-kalender",
  beskrivelse:
    "Dette er Googles egne koblinger for Gmail og Google Kalender. De krever en egen OAuth-klient og innlogging i nettleseren, som Leiv ikke støtter ennå.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Google",
  lisens: "Googles API-vilkår",
  lenke: "https://developers.google.com/workspace/guides/configure-mcp-servers",
  personvern: `Forespørslene går direkte til Googles MCP-servere (gmailmcp.googleapis.com og calendarmcp.googleapis.com), og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "egen-app",
  stottet: false,
  ikkeStottetFordi: "Krever innlogging i nettleser med egen OAuth-klient, som Leiv ikke støtter ennå. Bruk «Gmail» eller «Google Workspace (avansert)» i mellomtiden.",
  kreverAlltidMenneske: ["send_message", "reply", "forward"],
  felt: [
    {
      navn: "tjeneste",
      etikett: "Tjeneste",
      type: "valg",
      valg: [
        { verdi: "gmail", tekst: "Gmail" },
        { verdi: "kalender", tekst: "Google Kalender" },
      ],
      standard: "gmail",
      hemmelig: false,
      paakrevd: true,
    },
  ],
  steg: [
    "Lag en OAuth-klient-ID i Google Cloud av typen «Skrivebordsapp». For privat bruk har Google et hurtigoppsett som bare virker for din egen Google-konto og ikke krever godkjenning av appen.",
    "Slå på innstillingen «Use this client for an AI-powered agent» for klienten. Den kan slås på for en klient du har fra før. Bare hvis det ikke går, må du lage en ny klient.",
    "Slå på API-ene for tjenesten: Gmail MCP API og Gmail API, eller Calendar MCP API og Google Calendar API.",
    "Når Leiv støtter innlogging i nettleser, kan du koble til her.",
  ],
  lag: (v) => ({
    type: "mcp",
    mcp: { transport: "http", url: v.tjeneste === "kalender" ? GOOGLE_KALENDER_URL : GOOGLE_GMAIL_URL },
    hemmeligheter: {},
    navnForslag: v.tjeneste === "kalender" ? "Google Kalender" : "Gmail",
  }),
});

/* Nettleser */

const FELT_NETTLESER: Katalogfelt = {
  navn: "nettleser",
  etikett: "Nettleser",
  type: "valg",
  valg: [
    { verdi: "chrome", tekst: "Google Chrome" },
    { verdi: "msedge", tekst: "Microsoft Edge" },
  ],
  standard: "chrome",
  hemmelig: false,
  paakrevd: true,
};

function godkjenteDomener(tekst: string): string[] | undefined {
  if (!tekst) return undefined;
  const ut: string[] = [];
  for (const del of tekst.split(/[,;\s]+/)) {
    if (!del) continue;
    const domene = normaliserDomene(del);
    if (!domene) throw new OppsettFeil(`«${del}» ser ikke ut som et nettsted, for eksempel lovdata.no.`, "godkjenteDomener");
    if (!ut.includes(domene)) ut.push(domene);
  }
  return ut.length ? ut : undefined;
}

const nettleserEgen = oppforing({
  id: "nettleser-egen",
  navn: "Leivs egen nettleser",
  bareEn: true,
  kategori: "nettleser",
  beskrivelse:
    "Agenten bruker en egen Chrome-profil som er adskilt fra din vanlige nettleser. Du logger inn én gang på nettstedene du vil at agenten skal bruke.",
  type: "nettleser",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Microsoft (Playwright)",
  lisens: "Apache-2.0",
  lenke: "https://github.com/microsoft/playwright-mcp",
  personvern: `Nettleseren og innloggingene i Leivs egen profil ligger på maskinen din, og innholdet på sidene agenten åpner, ${TIL_MODELLEN}.`,
  oppsett: "ingen",
  anbefalt: true,
  krever: [],
  pakke: PLAYWRIGHT_MCP_PAKKE,
  kreverAlltidMenneske: NETTLESER_KREVER_MENNESKE,
  felt: [
    FELT_NETTLESER,
    {
      navn: "godkjenteDomener",
      etikett: "Nettsteder agenten kan åpne uten å spørre",
      type: "tekst",
      hjelp: "Valgfritt. Skill med komma, for eksempel lovdata.no, regjeringen.no. Underdomener er med.",
      plassholder: "lovdata.no, regjeringen.no",
      hemmelig: false,
      paakrevd: false,
    },
  ],
  steg: [
    "Sørg for at Google Chrome eller Microsoft Edge er installert.",
    "Første gang agenten bruker nettleseren, åpner Leiv et eget vindu. Logg inn på nettstedene agenten skal bruke. Innloggingen blir liggende i Leivs profil.",
    "Ikke logg inn med BankID, i nettbanken eller på helse- og offentlige tjenester i denne profilen.",
    "Agenten spør før den klikker, fyller ut skjemaer eller åpner et nytt nettsted. Nettsteder du godkjenner på forhånd, kan den åpne uten å spørre.",
    "Skal agenten laste opp en fil, må du alltid godkjenne det selv. Filer med passord og nøkler kan den aldri laste opp.",
    "Planlagte oppgaver bruker nettleseren uten vindu og uten innloggingene dine.",
  ],
  lag: (v) => {
    const nettleser: NettleserOppsett = { modus: "egen-profil", nettleser: v.nettleser as NettleserOppsett["nettleser"] };
    const domener = godkjenteDomener(v.godkjenteDomener);
    if (domener) nettleser.godkjenteDomener = domener;
    return { type: "nettleser", nettleser, hemmeligheter: {}, navnForslag: "Leivs nettleser" };
  },
});

const nettleserMinChrome = oppforing({
  id: "nettleser-min-chrome",
  navn: "Min Chrome (via utvidelse)",
  stottet: false,
  ikkeStottetFordi: "Bruk Leivs egen nettleser. Der kan Leiv kontrollere nettverkstilgangen.",
  kategori: "nettleser",
  beskrivelse: `Agenten bruker din vanlige Chrome eller Edge, der du allerede er innlogget, gjennom utvidelsen «${PLAYWRIGHT_UTVIDELSE.navn}». Du velger selv hvilke faner agenten får bruke.`,
  type: "nettleser",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Microsoft (Playwright)",
  lisens: "Apache-2.0",
  lenke: "https://github.com/microsoft/playwright-mcp",
  personvern: `Agenten ser og bruker fanene du deler, med dine innlogginger, og innholdet ${TIL_MODELLEN}.`,
  oppsett: "ingen",
  merknad:
    "Bare i samtaler der du er til stede, aldri i planlagte oppgaver. Del bare faner du er komfortabel med at agenten ser.",
  krever: [],
  pakke: PLAYWRIGHT_MCP_PAKKE,
  kreverAlltidMenneske: NETTLESER_KREVER_MENNESKE,
  felt: [FELT_NETTLESER],
  steg: [
    `Installer utvidelsen «${PLAYWRIGHT_UTVIDELSE.navn}» fra Chrome Nettmarked. Utgiveren er ${PLAYWRIGHT_UTVIDELSE.utgiver}: ${PLAYWRIGHT_UTVIDELSE.lenke}`,
    "Bruker du Microsoft Edge, åpner du den samme lenken i Edge. Trykk først «Tillat utvidelser fra andre butikker» hvis Edge spør om det.",
    "Når agenten skal bruke nettleseren, åpner utvidelsen en side der du velger hvilke faner Leiv får bruke.",
    `Fanene agenten styrer, samles i en blå fanegruppe som heter «${FANEGRUPPE.navn}».`,
    "Agenten spør før den klikker, fyller ut skjemaer eller åpner et nytt nettsted. Skal den laste opp en fil, må du alltid godkjenne det selv.",
    "Har du flere profiler i nettleseren, bruker Leiv den sist brukte profilen som har utvidelsen.",
  ],
  lag: (v) => ({
    type: "nettleser",
    nettleser: { modus: "min-chrome", nettleser: v.nettleser === "msedge" ? "msedge" : "chrome" },
    hemmeligheter: {},
    navnForslag: v.nettleser === "msedge" ? "Min Edge" : "Min Chrome",
  }),
});

const claudeInChrome = oppforing({
  id: "claude-in-chrome",
  navn: "Claude in Chrome",
  stottet: false,
  ikkeStottetFordi: "Bruk Leivs egen nettleser. Der kan Leiv kontrollere nettverkstilgangen.",
  kategori: "nettleser",
  beskrivelse:
    "Claude styrer din vanlige Chrome gjennom Anthropics egen utvidelse. Bare for deg som bruker Claude-abonnementet i Leiv.",
  type: "nettleser",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Anthropic",
  lisens: "Anthropics vilkår",
  lenke: "https://code.claude.com/docs/en/chrome",
  personvern: "Sidene du lar Claude bruke, sendes til Anthropic, og Claude handler med dine innlogginger i Chrome.",
  oppsett: "innlogging",
  merknad:
    "Virker bare med Claude-abonnementet (via Claude Code), og bare i samtaler der du er til stede. Andre modeller og planlagte oppgaver bruker Leivs egen nettleser i stedet.",
  kreverAlltidMenneske: NETTLESER_KREVER_MENNESKE,
  felt: [],
  steg: [
    "Velg «Claude-abonnement» som modell i Leiv. Claude-programmet på maskinen din (Claude Code) må være logget inn med Claude-kontoen din, ikke med en API-nøkkel.",
    `Installer utvidelsen «${CLAUDE_UTVIDELSE.navn}» fra Chrome Nettmarked, versjon ${CLAUDE_UTVIDELSE.minsteVersjon} eller nyere: ${CLAUDE_UTVIDELSE.lenke}`,
    "Logg inn i utvidelsen med den samme Claude-kontoen.",
    "Start Chrome på nytt første gang, slik at nettleseren finner koblingen til Claude Code.",
    "Claude in Chrome virker ikke på alle maskiner og jobbkontoer. Da bruker Leiv sin egen nettleser i stedet.",
  ],
  lag: () => ({
    type: "nettleser",
    nettleser: { modus: "egen-profil", nettleser: "chrome", claudeInChrome: true },
    hemmeligheter: {},
    navnForslag: "Claude in Chrome",
  }),
});

/* Verktøy */

/**
 * Verktøyene i Filsystem-koblingen (@modelcontextprotocol/server-filesystem 2.4.1) og feltene med stier. Serveren
 * holder seg innenfor de valgte mappene, men sperrer ikke filer med passord og nøkler (som .env og id_rsa). Leiv
 * kontrollerer derfor stiene som for sine egne filverktøy. Lesing er ellers fri, og endringer følger koblingens regel.
 */
const FILSYSTEM_LOKALE_FILER: Katalogoppforing["lokaleFiler"] = {
  ...Object.fromEntries(
    ["read_file", "read_text_file", "read_media_file", "list_directory", "list_directory_with_sizes", "directory_tree", "search_files", "get_file_info"].map(
      (navn) => [navn, { felt: ["path"], skriver: false, vanligRegel: true as const }],
    ),
  ),
  read_multiple_files: { felt: ["paths"], skriver: false, vanligRegel: true },
  write_file: { felt: ["path"], skriver: true, vanligRegel: true },
  append_file: { felt: ["path"], skriver: true, vanligRegel: true },
  edit_file: { felt: ["path"], skriver: true, vanligRegel: true },
  create_directory: { felt: ["path"], skriver: true, vanligRegel: true },
  move_file: { felt: ["source", "destination"], skriver: true, vanligRegel: true },
  copy_file: { felt: ["source", "destination"], skriver: true, vanligRegel: true },
};

const filsystem = oppforing({
  id: "filsystem",
  navn: "Filsystem (flere mapper)",
  kategori: "verktoy",
  beskrivelse:
    "Gi agenten tilgang til flere mapper på maskinen enn arbeidsmappen, for eksempel en mappe med maler eller referansedokumenter.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Model Context Protocol (Anthropic og andre)",
  lisens: "Se lisensfilen (MIT, på vei over til Apache-2.0)",
  lenke: "https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem",
  personvern: `Serveren kjører på maskinen din og når bare mappene du velger, og filene agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "ingen",
  krever: [],
  pakke: PAKKER.filsystem,
  // Verktøylisten i den kontrollerte versjonen gjelder filer i de valgte mappene.
  kreverAlltidMenneske: [],
  lokaleFiler: FILSYSTEM_LOKALE_FILER,
  felt: [
    {
      navn: "mapper",
      etikett: "Mapper",
      type: "tekst",
      hjelp: "Hele stien til mappen. Skill flere mapper med semikolon (;).",
      plassholder: path.join(os.homedir(), "Dokumenter", "Maler"),
      hemmelig: false,
      paakrevd: true,
    },
    { ...FELT_TILGANG_LES, valg: [{ verdi: "les", tekst: "Bare lese" }, { verdi: "skriv", tekst: "Lese og endre filer" }] },
  ],
  steg: [
    "Skriv inn hele stien til mappen eller mappene agenten skal få tilgang til.",
    "Velg om agenten bare skal lese, eller også kunne endre filer.",
    "Agenten spør før den endrer filer, med mindre du har valgt noe annet for koblingen.",
  ],
  lag: (v) => {
    const mapper: string[] = [];
    for (const del of v.mapper.split(/[;\n]+/)) {
      if (!del.trim()) continue;
      const sti = helSti(del, "mapper");
      if (!fs.existsSync(sti) || !fs.statSync(sti).isDirectory()) throw new OppsettFeil(`Finner ikke mappen ${sti}.`, "mapper");
      if (!mapper.includes(sti)) mapper.push(sti);
    }
    if (!mapper.length) throw new OppsettFeil("Fyll inn «Mapper».", "mapper");
    // --confine-roots: mapper fra klienten kan ikke utvide tilgangen. «--» avslutter flaggene, så mappenavn som begynner med - er trygge.
    const flagg = ["--confine-roots", ...(v.tilgang === "les" ? ["--read-only"] : [])];
    return {
      type: "mcp",
      mcp: npx(PAKKER.filsystem, ...flagg, "--", ...mapper),
      hemmeligheter: {},
      navnForslag: mapper.length === 1 ? `Mappe: ${path.basename(mapper[0]) || mapper[0]}` : "Flere mapper",
    };
  },
});

const hentNettsider = oppforing({
  id: "hent-nettsider",
  navn: "Hent nettsider",
  bareEn: true,
  kategori: "verktoy",
  beskrivelse:
    "La agenten hente en nettside og lese den som tekst, uten å åpne en nettleser. Nyttig for artikler, dokumentasjon og offentlige sider.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Model Context Protocol (Anthropic)",
  lisens: "MIT",
  lenke: "https://github.com/modelcontextprotocol/servers/tree/main/src/fetch",
  personvern: `Sidene hentes direkte fra maskinen din, og innholdet ${TIL_MODELLEN}.`,
  oppsett: "ingen",
  merknad: "Leiv leser åpne nettsider selv, uten denne koblingen. Vil du godkjenne nettsteder på forhånd, for eksempel for planlagte oppgaver, kan du også gjøre det i «Leivs egen nettleser», som ikke krever uv. Denne koblingen krever programmet uv.",
  krever: ["uv"],
  pakke: PAKKER.fetch,
  felt: [
    {
      navn: "godkjenteDomener",
      etikett: "Nettsteder agenten kan hente fra uten å spørre",
      type: "tekst",
      hjelp: "Valgfritt. Skill med komma, for eksempel lovdata.no, regjeringen.no. Underdomener er med. Andre nettsteder må du godkjenne, og planlagte oppgaver kan bare bruke disse.",
      plassholder: "lovdata.no, regjeringen.no",
      hemmelig: false,
      paakrevd: false,
    },
  ],
  steg: [
    UV_STEG,
    "Trykk «Koble til». Første gang laster uv ned serveren, og Python 3.11 eller nyere hvis det mangler.",
    "Agenten spør før den henter fra et nytt nettsted, fordi adressen kan brukes til å sende opplysninger ut. Nettsteder du godkjenner på forhånd, kan den hente fra uten å spørre.",
  ],
  lag: (v) => {
    const domener = godkjenteDomener(v.godkjenteDomener ?? "");
    return {
      type: "mcp",
      mcp: { transport: "stdio", kommando: "uvx", argumenter: [PAKKER.fetch], ...(domener ? { godkjenteDomener: domener } : {}) },
      hemmeligheter: {},
      navnForslag: "Hent nettsider",
    };
  },
});

const github = oppforing({
  id: "github",
  navn: "GitHub",
  kategori: "verktoy",
  beskrivelse: "Les og arbeid med repoer, saker (issues) og endringsforslag (pull requests) på GitHub.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "GitHub",
  lisens: "MIT",
  lenke: "https://github.com/github/github-mcp-server",
  personvern: `Forespørslene og tokenet går direkte til GitHubs MCP-server (api.githubcopilot.com), og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "nokkel",
  felt: [
    {
      navn: "token",
      etikett: "Personlig tilgangstoken",
      type: "passord",
      hjelp: "Lagres bare på maskinen din.",
      plassholder: "github_pat_…",
      hemmelig: true,
      paakrevd: true,
    },
    FELT_TILGANG_LES,
  ],
  steg: [
    "Gå til github.com/settings/personal-access-tokens og trykk «Generate new token».",
    "Gi tokenet et navn, for eksempel «Leiv», og en utløpsdato.",
    "Velg hvilke repoer tokenet skal gjelde for.",
    "Gi bare tilgangene agenten trenger, for eksempel «Contents», «Issues» og «Pull requests». Velg «Read-only» hvis agenten bare skal lese.",
    "Kopier tokenet og lim det inn her.",
  ],
  lag: (v) => ({
    type: "mcp",
    mcp: { transport: "http", url: v.tilgang === "les" ? `${GITHUB_URL}readonly` : GITHUB_URL, hodeNavn: ["Authorization"] },
    hemmeligheter: { "hode:Authorization": `Bearer ${sjekkToken(v.token, "token")}` },
    navnForslag: "GitHub",
  }),
});

const notion = oppforing({
  id: "notion",
  navn: "Notion",
  kategori: "verktoy",
  beskrivelse: "Søk i, les og skriv sider og databaser i Notion gjennom Notions egen MCP-server.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Notion",
  lisens: "Notions vilkår",
  lenke: "https://developers.notion.com/docs/mcp",
  personvern: `Forespørslene går direkte til Notions server (mcp.notion.com), og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "innlogging",
  stottet: false,
  ikkeStottetFordi: "Krever innlogging i nettleser, som Leiv ikke støtter ennå. Bruk «Notion (med integrasjonsnøkkel)» i mellomtiden.",
  felt: [],
  steg: [
    "Når Leiv støtter innlogging i nettleser, logger du inn med Notion-kontoen din og velger hvilke sider agenten får bruke.",
  ],
  lag: () => ({ type: "mcp", mcp: { transport: "http", url: NOTION_URL }, hemmeligheter: {}, navnForslag: "Notion" }),
});

const notionNokkel = oppforing({
  id: "notion-nokkel",
  navn: "Notion (med integrasjonsnøkkel)",
  kategori: "verktoy",
  beskrivelse:
    "Søk i, les og skriv sider og databaser i Notion med en intern integrasjonsnøkkel. Agenten ser bare sidene du deler med integrasjonen.",
  type: "mcp",
  offisiell: true,
  merke: "offisiell",
  vedlikeholder: "Notion",
  lisens: "MIT",
  lenke: "https://github.com/makenotion/notion-mcp-server",
  personvern: `Serveren kjører på maskinen din og henter sidene direkte fra Notion, og det agenten leser, ${TIL_MODELLEN}.`,
  oppsett: "nokkel",
  merknad: "Notion har varslet at denne lokale serveren kan bli lagt ned til fordel for innlogging i nettleser.",
  krever: [],
  pakke: PAKKER.notion,
  felt: [
    {
      navn: "token",
      etikett: "Integrasjonsnøkkel (Internal Integration Secret)",
      type: "passord",
      plassholder: "ntn_…",
      hemmelig: true,
      paakrevd: true,
    },
  ],
  steg: [
    "Gå til notion.so/profile/integrations og lag en ny intern integrasjon.",
    "Vil du at agenten bare skal lese, gir du integrasjonen bare tilgangen «Read content» under «Configuration».",
    "Kopier nøkkelen «Internal Integration Secret» (den begynner med ntn_) og lim den inn her.",
    "Velg sidene og databasene agenten skal få bruke under «Access». Du kan også åpne en side, trykke på de tre prikkene og velge «Connect to integration».",
  ],
  lag: (v) => ({
    type: "mcp",
    mcp: { ...npx(PAKKER.notion), miljoNavn: ["NOTION_TOKEN"] },
    hemmeligheter: { "env:NOTION_TOKEN": sjekkToken(v.token, "token") },
    navnForslag: "Notion",
  }),
});

/* Norske data */

function norskeData(d: {
  id: string;
  navn: string;
  beskrivelse: string;
  vedlikeholder: string;
  lisens: string;
  lenke: string;
  personvern: string;
  vert: string;
  pakke: string;
}): Katalogoppforing {
  return oppforing({
    id: d.id,
    navn: d.navn,
    kategori: "norske-data",
    beskrivelse: d.beskrivelse,
    type: "mcp",
    offisiell: false,
    merke: "community",
    vedlikeholder: d.vedlikeholder,
    lisens: d.lisens,
    lenke: d.lenke,
    personvern: d.personvern,
    oppsett: "ingen",
    bareEn: true,
    merknad: `Laget av en enkeltperson og lite brukt så langt. Versjonen er låst, og koden kontakter bare ${d.vert}.`,
    krever: [],
    pakke: d.pakke,
    // Den kontrollerte verktøylisten inneholder bare oppslag i denne tjenesten.
    kreverAlltidMenneske: [],
    felt: [],
    steg: ["Trykk «Koble til». Første gang lastes serveren ned automatisk."],
    lag: () => ({ type: "mcp", mcp: npx(d.pakke), hemmeligheter: {}, navnForslag: d.navn }),
  });
}

const brreg = norskeData({
  id: "brreg",
  navn: "Brønnøysundregistrene (Enhetsregisteret)",
  beskrivelse:
    "Slå opp virksomheter i Enhetsregisteret: navn, organisasjonsnummer, adresse, bransje, roller og underenheter. Krever ingen innlogging.",
  vedlikeholder: "Sverre (hellosverre på GitHub) – fellesskap",
  lisens: "MIT (dataene: NLOD)",
  lenke: "https://github.com/hellosverre/brreg-mcp",
  personvern: `Søkene går direkte til data.brreg.no, og svarene ${TIL_MODELLEN}, også personopplysninger som hvem som er daglig leder og styremedlem.`,
  vert: "data.brreg.no",
  pakke: PAKKER.brreg,
});

const kartverket = norskeData({
  id: "kartverket",
  navn: "Kartverket (adresser og stedsnavn)",
  beskrivelse:
    "Søk etter adresser og stedsnavn, finn adressen på et punkt i kartet og slå opp høyden over havet. Krever ingen innlogging.",
  vedlikeholder: "hellosverre på GitHub – fellesskap",
  lisens: "MIT (dataene: NLOD og CC BY 4.0)",
  lenke: "https://github.com/hellosverre/kartverket-mcp",
  personvern: `Søkene går direkte til Kartverkets åpne tjenester på ws.geonorge.no, og svarene ${TIL_MODELLEN}.`,
  vert: "ws.geonorge.no",
  pakke: PAKKER.kartverket,
});

const ssb = norskeData({
  id: "ssb",
  navn: "Statistisk sentralbyrå (SSB)",
  beskrivelse:
    "Søk i statistikkbanken til SSB og hent tall fra tabellene, for eksempel om befolkning, priser og sysselsetting. Krever ingen innlogging.",
  vedlikeholder: "Arild (langtind på GitHub) – fellesskap",
  lisens: "MIT (dataene: CC BY 4.0)",
  lenke: "https://github.com/langtind/ssb-mcp-server",
  personvern: `Søkene går direkte til SSBs åpne API på data.ssb.no, og svarene ${TIL_MODELLEN}.`,
  vert: "data.ssb.no",
  pakke: PAKKER.ssb,
});

/* Egen MCP-server */

const MILJONAVN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HODENAVN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** Ord i navnet på en parameter som betyr at verdien er en nøkkel (api_key, accessToken, sig …). */
const NOKKELORD = new Set([
  "key",
  "apikey",
  "token",
  "accesstoken",
  "secret",
  "password",
  "passwd",
  "passord",
  "pwd",
  "auth",
  "authorization",
  "signature",
  "sig",
  "jwt",
  "bearer",
  "credential",
  "credentials",
  "session",
  "sessionid",
  "nokkel",
]);

function erNokkelnavn(navn: string): boolean {
  const ord = navn
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return NOKKELORD.has(ord.join("")) || ord.some((o) => NOKKELORD.has(o));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** true for en lang, tilfeldig del av stien (minst 32 tegn med både bokstaver og tall), men ikke en UUID. */
function serUtSomNokkel(del: string): boolean {
  let d: string;
  try {
    d = decodeURIComponent(del);
  } catch {
    d = del;
  }
  if (d.length < 32 || UUID.test(d) || !/^[A-Za-z0-9_+=.~-]+$/.test(d)) return false;
  return /[0-9]/.test(d) && /[A-Za-z]/.test(d);
}

/**
 * Gir en norsk feilmelding hvis nettadressen ser ut til å inneholde en nøkkel: brukernavn og passord i adressen,
 * en parameter som api_key eller token, eller en lang, tilfeldig del av stien. Adressen til en MCP-server lagres som
 * vanlig innstilling (konfig.json) og vises i grensesnittet, så nøkler skal ligge i et hemmelig HTTP-hode.
 * Meldingen viser aldri selve verdien.
 */
export function nokkelINettadresse(adresse: string): string | undefined {
  let url: URL;
  try {
    url = new URL(adresse);
  } catch {
    return undefined;
  }
  const rad = " Leiv lagrer nettadressen som en vanlig innstilling, ikke som en hemmelighet. Legg nøkkelen i «Hemmelig HTTP-hode» i stedet, for eksempel Authorization: Bearer <nøkkel>, hvis serveren godtar det.";
  if (url.username || url.password) return `Nettadressen inneholder brukernavn eller passord.${rad}`;
  for (const navn of new Set(url.searchParams.keys())) {
    if (erNokkelnavn(navn)) return `Nettadressen ser ut til å inneholde en nøkkel (parameteren «${navn}»).${rad}`;
  }
  if (url.pathname.split("/").some(serUtSomNokkel) || (url.hash && serUtSomNokkel(url.hash.slice(1)))) {
    return `Nettadressen ser ut til å inneholde en nøkkel (en lang, tilfeldig del av adressen).${rad}`;
  }
  return undefined;
}

/** Begynnelsen på nøkler fra kjente tjenester (OpenAI, Anthropic, GitHub, GitLab, Slack, Notion, AWS, Google). */
const KJENT_NOKKEL = /^(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[abprs]-[A-Za-z0-9-]{10,}|ntn_[A-Za-z0-9]{20,}|secret_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})$/;

/** true for en verdi som kan være en nøkkel: minst 12 tegn med både bokstaver og tall, uten mellomrom og uten å være en sti. */
function kanVaereNokkel(verdi: string): boolean {
  return verdi.length >= 12 && !/[\s/\\]/.test(verdi) && /[0-9]/.test(verdi) && /[A-Za-z]/.test(verdi);
}

/**
 * Gir en norsk feilmelding hvis argumentene til et program ser ut til å inneholde en nøkkel: et flagg som --token,
 * --api-key eller --password med en verdi som kan være en nøkkel, NAVN=verdi med et slikt navn, eller en verdi som
 * begynner som nøklene fra kjente tjenester (for eksempel sk- og ghp_). Argumentene lagres som vanlig innstilling
 * (konfig.json), og andre programmer på maskinen kan se argumentene til et program som kjører. Meldingen viser aldri
 * selve verdien.
 */
export function nokkelIArgumenter(argumenter: readonly string[]): string | undefined {
  const rad =
    " Leiv lagrer argumentene som en vanlig innstilling, og andre programmer på maskinen kan se argumentene til et program som kjører. " +
    "Legg nøkkelen inn under «Hemmelige miljøvariabler» i stedet, hvis serveren kan lese den derfra.";
  for (let i = 0; i < argumenter.length; i++) {
    const arg = argumenter[i]!;
    const flagg = /^(-{1,2}[A-Za-z][A-Za-z0-9_.-]*)(?:=(.*))?$/s.exec(arg);
    const navnVerdi = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(arg);
    let navn: string | undefined;
    let verdi: string | undefined;
    if (flagg) {
      navn = flagg[1];
      verdi = flagg[2] ?? (argumenter[i + 1] !== undefined && !argumenter[i + 1]!.startsWith("-") ? argumenter[i + 1] : undefined);
    } else if (navnVerdi) {
      navn = navnVerdi[1];
      verdi = navnVerdi[2];
    }
    if (navn && verdi !== undefined && erNokkelnavn(navn.replace(/^-+/, "")) && kanVaereNokkel(verdi)) {
      return `Argumentene ser ut til å inneholde en nøkkel («${navn}»).${rad}`;
    }
    if ([verdi ?? "", arg].some((x) => KJENT_NOKKEL.test(x) && kanVaereNokkel(x))) return `Argumentene ser ut til å inneholde en nøkkel.${rad}`;
  }
  return undefined;
}

const egenMcp = oppforing({
  id: "egen-mcp",
  navn: "Egen MCP-server",
  kategori: "verktoy",
  beskrivelse: "Koble til en hvilken som helst MCP-server, enten et program på maskinen (stdio) eller en nettadresse (HTTP).",
  type: "mcp",
  offisiell: false,
  merke: "egen",
  vedlikeholder: "Du velger selv",
  lisens: "Avhenger av serveren",
  lenke: "https://modelcontextprotocol.io",
  personvern: `Et program på maskinen når det du gir det tilgang til, en nettadresse får alt agenten sender dit, og svarene ${TIL_MODELLEN}.`,
  oppsett: "ingen",
  merknad:
    "Koble bare til servere du stoler på. Et program på maskinen kjører med dine rettigheter. Lås versjonen (for eksempel pakke@1.2.3) i stedet for @latest.",
  felt: [
    {
      navn: "transport",
      etikett: "Type server",
      type: "valg",
      valg: [
        { verdi: "stdio", tekst: "Program på maskinen (stdio)" },
        { verdi: "http", tekst: "Nettadresse (HTTP)" },
      ],
      standard: "stdio",
      hemmelig: false,
      paakrevd: true,
    },
    {
      navn: "kommando",
      etikett: "Kommando",
      type: "tekst",
      plassholder: "npx",
      hemmelig: false,
      paakrevd: true,
      visNaar: { felt: "transport", verdier: ["stdio"] },
    },
    {
      navn: "argumenter",
      etikett: "Argumenter",
      type: "tekst",
      hjelp: 'Skilt med mellomrom. Bruk anførselstegn rundt argumenter med mellomrom, for eksempel "C:\\Mine filer". Nøkler legger du under «Hemmelige miljøvariabler», ikke her.',
      plassholder: "-y @leverandor/mcp-server@1.2.3",
      hemmelig: false,
      paakrevd: false,
      visNaar: { felt: "transport", verdier: ["stdio"] },
    },
    {
      navn: "miljovariabler",
      etikett: "Hemmelige miljøvariabler",
      type: "passord",
      hjelp: "Valgfritt. NAVN=verdi, skilt med semikolon. Lagres bare på maskinen din.",
      plassholder: "API_NOKKEL=abc123",
      hemmelig: true,
      paakrevd: false,
      visNaar: { felt: "transport", verdier: ["stdio"] },
    },
    {
      navn: "url",
      etikett: "Nettadresse",
      type: "url",
      hjelp: "Lagres som vanlig innstilling. Har serveren en nøkkel, legger du den i «Hemmelig HTTP-hode», ikke i adressen.",
      plassholder: "https://eksempel.no/mcp",
      hemmelig: false,
      paakrevd: true,
      visNaar: { felt: "transport", verdier: ["http"] },
    },
    {
      navn: "hode",
      etikett: "Hemmelig HTTP-hode",
      type: "passord",
      hjelp: "Valgfritt. Navn: verdi. Lagres bare på maskinen din.",
      plassholder: "Authorization: Bearer abc123",
      hemmelig: true,
      paakrevd: false,
      visNaar: { felt: "transport", verdier: ["http"] },
    },
  ],
  steg: [
    "Velg om serveren er et program på maskinen (stdio) eller en nettadresse (HTTP).",
    "For et program skriver du kommandoen (for eksempel npx) og argumentene (for eksempel -y @leverandor/mcp-server@1.2.3).",
    "For en nettadresse limer du inn adressen, for eksempel https://eksempel.no/mcp.",
    "Trenger serveren en nøkkel, legger du den inn som hemmelig miljøvariabel eller HTTP-hode.",
    "Trykk «Koble til». Leiv starter serveren og viser verktøyene den har.",
  ],
  lag: (v) => {
    const hemmeligheter: Record<string, string> = {};
    if (v.transport === "http") {
      const url = new URL(v.url);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new OppsettFeil("Nettadressen må begynne med https:// eller http://.", "url");
      }
      const nokkel = nokkelINettadresse(v.url);
      if (nokkel) throw new OppsettFeil(nokkel, "url");
      const mcp: McpOppsett = { transport: "http", url: url.toString() };
      const hodeNavn: string[] = [];
      for (const linje of v.hode.split(/\r?\n/)) {
        if (!linje.trim()) continue;
        const kolon = linje.indexOf(":");
        const navn = kolon > 0 ? linje.slice(0, kolon).trim() : "";
        const verdi = kolon > 0 ? linje.slice(kolon + 1).trim() : "";
        if (!HODENAVN.test(navn) || !verdi) {
          throw new OppsettFeil("Skriv HTTP-hodet som Navn: verdi, for eksempel Authorization: Bearer abc123.", "hode");
        }
        hodeNavn.push(navn);
        hemmeligheter[`hode:${navn}`] = verdi;
      }
      if (hodeNavn.length) mcp.hodeNavn = hodeNavn;
      return { type: "mcp", mcp, hemmeligheter, navnForslag: url.hostname };
    }

    let kommando = v.kommando;
    let argumenter = v.argumenter ? delArgumenter(v.argumenter) : [];
    // Hele kommandolinjen limt inn i kommandofeltet: del den opp (men ikke en sti til et program med mellomrom).
    if (!v.argumenter && /\s/.test(kommando) && !fs.existsSync(kommando)) {
      const deler = delArgumenter(kommando);
      kommando = deler[0] ?? "";
      argumenter = deler.slice(1);
    }
    if (!kommando) throw new OppsettFeil("Fyll inn «Kommando».", "kommando");
    const nokkel = nokkelIArgumenter([kommando, ...argumenter]);
    if (nokkel) throw new OppsettFeil(nokkel, v.argumenter ? "argumenter" : "kommando");
    // Serveren startes i Leivs egen mappe for koblingene, så en relativ sti ville peke et annet sted enn brukeren mener.
    const relativ = relativeStier(kommando, argumenter)[0];
    if (relativ) throw new OppsettFeil(relativStiVedLagring(relativ, path.join(DATAMAPPE, "koblinger-mappe")),relativ === kommando ? "kommando" : v.argumenter ? "argumenter" : "kommando");
    const mcp: McpOppsett = { transport: "stdio", kommando, argumenter };
    const miljoNavn: string[] = [];
    for (const del of v.miljovariabler.split(/[;\r\n]+/)) {
      if (!del.trim()) continue;
      const er = del.indexOf("=");
      const navn = er > 0 ? del.slice(0, er).trim() : "";
      const verdi = er > 0 ? del.slice(er + 1).trim() : "";
      if (!MILJONAVN.test(navn) || !verdi) {
        throw new OppsettFeil("Skriv miljøvariablene som NAVN=verdi, skilt med semikolon.", "miljovariabler");
      }
      if (!miljoNavn.includes(navn)) miljoNavn.push(navn);
      hemmeligheter[`env:${navn}`] = verdi;
    }
    if (miljoNavn.length) mcp.miljoNavn = miljoNavn;
    const pakke = argumenter.find((a) => !a.startsWith("-"));
    return { type: "mcp", mcp, hemmeligheter, navnForslag: pakke ?? path.basename(kommando) };
  },
});

/** Alle koblinger i katalogen, i visningsrekkefølge. */
export const KATALOG: readonly Katalogoppforing[] = [
  // E-post og kalender
  gmail,
  microsoft365,
  icloudMail,
  fastmail,
  annenEpost,
  kalenderIcal,
  googleWorkspace,
  googleKalender,
  googleOffisiell,
  // Nettleser
  nettleserEgen,
  nettleserMinChrome,
  claudeInChrome,
  // Verktøy
  filsystem,
  hentNettsider,
  github,
  notion,
  notionNokkel,
  egenMcp,
  // Norske data
  brreg,
  kartverket,
  ssb,
];

/** Finner en katalogoppføring etter id. */
export function finnKatalog(id: string): Katalogoppforing | undefined {
  return KATALOG.find((o) => o.id === id);
}

/** Oppføringene som bare gjelder Claude Code. De vises ikke når `abonnement` er av (src/bygginnstillinger.ts). */
const BARE_MED_ABONNEMENT = new Set(["claude-in-chrome"]);

/** Katalogen uten funksjoner, klar til å sendes som JSON til grensesnittet. */
export function katalogForVisning(): KatalogoppforingVisning[] {
  const abonnement = abonnementTillatt();
  return KATALOG.filter((o) => abonnement || !BARE_MED_ABONNEMENT.has(o.id)).map(({ lagOppsett: _lag, ...resten }) => structuredClone(resten));
}

/**
 * Kommandoen som logger inn for en kobling laget fra katalogen, med samme argumenter og miljø som koblingen
 * (slik at kontotype og tillatelser stemmer). Med `kontroll: true` får du kommandoen som bare sjekker innloggingen.
 * Hemmelige miljøvariabler (`miljoNavn`) er ikke med; de må hentes fra nøkkelhvelvet av den som starter kommandoen.
 */
export function innloggingskommando(
  o: Katalogoppforing | KatalogoppforingVisning,
  mcp: McpOppsett | undefined,
  valg: { kontroll?: boolean } = {},
): { kommando: string; argumenter: string[]; miljo: Record<string, string> } | undefined {
  const inn = o.innlogging;
  if (!inn) return undefined;
  const ekstra = valg.kontroll ? inn.kontrollargumenter : inn.tilleggsargumenter;
  if (!ekstra) return undefined;
  if (mcp?.transport === "stdio" && mcp.kommando) {
    return { kommando: mcp.kommando, argumenter: [...(mcp.argumenter ?? []), ...ekstra], miljo: { ...(mcp.miljo ?? {}) } };
  }
  const grunn = inn.argumenter.slice(0, inn.argumenter.length - inn.tilleggsargumenter.length);
  return { kommando: inn.kommando, argumenter: [...grunn, ...ekstra], miljo: {} };
}
