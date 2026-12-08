import { erLokalAdresse as erLoopbackUrl } from "./modelladresse.js";
export { erLoopbackUrl };
import type { Vilkargodkjenning } from "./vilkar.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATAMAPPE, stier, lesJson, skrivJson } from "./stier.js";
import { lesWindowstilgang, vurderWindowstilgang, type Windowstilgang } from "./windowstilgang.js";
import { lesLagredeNokler, endreLagredeNokler, fjernTidligereKopier } from "./nokkelhvelv.js";
import type { Kobling } from "./koblinger/typer.js";
import { modellInstallert, transformersInstallert } from "./tale/talepakke.js";
import type { TilbyderId } from "./modellkatalog.js";
import type { Styrke } from "./styrke.js";

export type Leverandortype =
  | "ollama"
  | "openai-kompatibel"
  | "openai"
  | "anthropic"
  | "claude-code"
  | "codex";

export type Tilgang = "spor-forst" | "full";
export type Malform = "bokmål" | "nynorsk";

export interface Modelloppsett {
  /** Unik id, f.eks. "claude-abonnement" eller "ollama-borealis". */
  id: string;
  /** Visningsnavn i grensesnittet. */
  navn: string;
  type: Leverandortype;
  /** Modellnavn hos leverandøren, f.eks. "claude-opus-5-5" eller "qwen3:14b". */
  modell?: string;
  /** For OpenAI-kompatible endepunkter (Ollama, LM Studio, vLLM, osv.). */
  baseUrl?: string;
  /** Navn på miljøvariabel som holder API-nøkkelen. Brukes når ingen nøkkel er lagret i Leiv (se `hentNokkel`). */
  apiNokkelEnv?: string;
  /** Om nøkkelen er lagret i ~/.leiv/nokler.json (lagres aldri i konfig.json). */
  harLagretNokkel?: boolean;
  /**
   * Tilbyderen i modellkatalogen (src/modellkatalog.ts). Satt for modeller som er valgt i modellvelgeren. Nøkkelen
   * kan da ligge på tilbyderen («tilbyder:<id>» i nokler.json) og deles av alle modellene der, se `hentNokkel`.
   */
  tilbyder?: TilbyderId;
  /**
   * Brukeren har bekreftet at et eget endepunkt på maskinen kjører modellen her og ikke sender data videre. Uten
   * bekreftelsen får endepunktet samme regler som en skytjeneste (se `erLokalModell` i src/modelladresse.ts).
   */
  bekreftetLokal?: boolean;
  /**
   * Styrken i nye samtaler med modellen (Innstillinger › Modeller). Mangler: katalogens
   * standard for modellen (src/styrke.ts).
   */
  styrke?: Styrke;
}

export interface BorealisOppsett {
  /** Om Borealis skal brukes til språkvask. */
  aktiv: boolean;
  /** Ollama-modellnavnet til Borealis. */
  modell: string;
  ollamaUrl: string;
  /** Brukeren har sagt nei takk til installasjon. */
  avslatt: boolean;
}

/** Hvem som gjør tale om til tekst: talepakken på maskinen, OpenAI med brukerens nøkkel, nettleseren, eller ingen. */
export type Talemotor = "lokal" | "openai" | "nettleser" | "av";
/** NB-Whisper-modellen den lokale motoren bruker: «small» (standard) eller «base» («Lett», for svake maskiner). */
export type Talemodell = "small" | "base";

export interface Taleoppsett {
  motor: Talemotor;
  modell: Talemodell;
}

/** Agentene Leiv starter med brukerens abonnement (src/agenter/). */
export interface Agentinnstillinger {
  /** Leiv holder sine egne kopier av Claude Code og Codex oppdatert (sjekk høyst én gang i døgnet). Standard true. */
  autoOppdater: boolean;
  /**
   * Claude Code bruker ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN fra miljøet (API-fakturering) i stedet for abonnementet.
   * Standard false: Leiv fjerner dem fra miljøet til Claude Code.
   */
  claudeBrukMiljonokkel: boolean;
  /**
   * Kommandoer, Claude Code og Codex får beholde variabler med hemmeligheter fra miljøet (GITHUB_TOKEN, AWS_*,
   * DATABASE_URL). Standard false: Leiv fjerner dem (src/agenter/miljo.ts).
   */
  miljonokler: boolean;
}

/** Modellvelgeren (src/modellkatalog.ts). */
export interface Kataloginnstillinger {
  /** Leiv henter offentlige modellister uten nøkkel (OpenRouter). Standard true. */
  offentligeOppslag: boolean;
  /** Modellene med stjerne, som «<tilbyder>/<modell>». */
  favoritter: string[];
}

export interface Konfig {
  versjon: 1;
  oppsettFullfort: boolean;
  borealis: BorealisOppsett;
  modeller: Modelloppsett[];
  standardModell?: string;
  arbeidsmappe: string;
  tilgang: Tilgang;
  malform: Malform;
  /** Vask norsk tekst automatisk med Borealis når agenten leverer svar. */
  autoVask: boolean;
  /**
   * Koblinger til e-post, kalender, nettleser og MCP-servere (se src/koblinger/).
   * Bare oppsett som ikke er hemmelig, ligger her. Passord, lenker og nøkler ligger i nokler.json.
   */
  koblinger: Kobling[];
  /** Tale som inndata (se src/tale/). Standard er «av» til talepakken er installert, deretter «lokal». */
  tale: Taleoppsett;
  agenter: Agentinnstillinger;
  modellkatalog: Kataloginnstillinger;
  /**
   * Arbeidsmapper (ekte stier) der brukeren har slått på ferdighetene i `.leiv/ferdigheter`. Ferdigheter fra andre mapper
   * får agenten bare når brukeren velger en selv (se `prosjektferdigheterSlattPa` i src/innhold.ts).
   */
  ferdighetsmapper?: string[];
  /** Godkjenningen av brukervilkårene (src/vilkar.ts). Mangler til brukeren har godtatt. Lagres bare her. */
  vilkar?: Vilkargodkjenning;
  /**
   * Hva Leiv har gjort med Leivs nettleser (src/koblinger/leivs-nettleser.ts). Mangler: ikke tatt stilling ennå.
   * «lagt-til»: Leiv la den til én gang og legger den aldri til igjen. «hadde»: brukeren hadde en nettleserkobling fra før.
   * «av»: brukeren slo den av i veiviseren.
   */
  leivsNettleser?: LeivsNettleserValg;
  /** true når Leiv har vist rådet om innlogging i Leivs nettleser (`NETTLESER_RAD` i src/koblinger/leivs-nettleser.ts). */
  leivsNettleserRad?: boolean;
  /**
   * Python for Leiv (src/python/installasjon.ts). «ja»: brukeren valgte det i veiviseren, og Leiv installerer det i
   * bakgrunnen (og prøver igjen ved oppstart til det er installert). «nei»: brukeren slo av bryteren. Mangler: ikke valgt
   * (eksisterende brukere). Da installerer Leiv ikke av seg selv, men anbefaler det i Innstillinger.
   */
  leivsPython?: LeivsPythonValg;
}

export type LeivsPythonValg = "ja" | "nei";

export type LeivsNettleserValg = "lagt-til" | "hadde" | "av";
const LEIVS_NETTLESER_VALG: readonly LeivsNettleserValg[] = ["lagt-til", "hadde", "av"];

export const BOREALIS_27B = "hf.co/NbAiLab/borealis-27b-gguf:Q4_K_M";
export const BOREALIS_4B = "hf.co/NbAiLab/borealis-4b-gguf:Q4_K_M";
/** sha256 for en Borealis-modell i Ollama: manifestet og lagene det lister. */
export interface Borealisfeste {
  /** Manifestet (feltet `digest` i Ollamas /api/tags). Det lister sha256 for alle lagene. */
  manifest: string;
  /** Vektene (GGUF), bildedelen (projektoren) og chat-malen. */
  vekter: string;
  bildedel: string;
  mal: string;
}

/**
 * Den festede versjonen av hver Borealis-modell Leiv laster ned, slik NB-Whisper er festet med revisjon og sha256. Ollama
 * kontrollerer hvert lag mot manifestet, og etter nedlastingen kontrollerer Leiv at manifestet, eller vektene, bildedelen og
 * chat-malen, er disse (`lastNedModell` i src/ollama.ts). Kontrollert mot Hugging Face 3.12.2026.
 * Ny versjon fra Nasjonalbiblioteket: hent manifestet (`https://hf.co/v2/NbAiLab/<repo>/manifests/Q4_K_M` med
 * `Accept: application/vnd.docker.distribution.manifest.v2+json`), og skriv inn sha256 for det og for lagene her.
 */
export const BOREALIS_FESTET: Readonly<Record<string, Borealisfeste>> = {
  [BOREALIS_27B]: {
    manifest: "a3d93a9d4b25a8de439155893165c6479e13ff479272921200e57eb4f52103b2",
    vekter: "fade1f1780c439323982fd7f7a2174c88aeb2faa98ee7eefce2f45ce5c1e6df8",
    bildedel: "31023fcbf0b9ac669e54e20858813240b0aec88b17e85c4b1605ab777de5a517",
    mal: "4b19ac7dd2fb1ab2f2818b73454c5a9128ca39875a8fcf686a6b1c36100a0d68",
  },
  [BOREALIS_4B]: {
    manifest: "92ff354a7e7607dfb2f22c981663cbf9f366b21d044f17a555113ecb2baf8404",
    vekter: "4486e86d94194c631e8c18b530b796b1287fdf959f9a0ac1fb17441beadb8c51",
    bildedel: "9443eda0d5db951c4c54df0b57ff85b99ef3d81b1b6c5f7a50ef6be623576675",
    mal: "4b19ac7dd2fb1ab2f2818b73454c5a9128ca39875a8fcf686a6b1c36100a0d68",
  },
};
const OLLAMA_PORT = "11434";
const OLLAMA_LOKAL = `http://127.0.0.1:${OLLAMA_PORT}`;

/**
 * Den ene regelen for Ollama-adressen, brukt overalt der den leses (OLLAMA_HOST, konfig.borealis.ollamaUrl og POST
 * /api/konfig). Godtar «vert», «vert:port», «:port» og «http://vert:port». Uten port brukes 11434. Adressene Ollama lytter
 * på for alle nett (0.0.0.0, [::] og tom vert, som i OLLAMA_HOST=0.0.0.0) blir 127.0.0.1, for det er der Leiv når den.
 * En skråstrek til slutt fjernes. Ugyldig verdi gir standardadressen.
 */
export function normaliserOllamaUrl(v: string | undefined): string {
  let tekst = (v ?? "").trim();
  if (!tekst) return OLLAMA_LOKAL;
  // En IPv6-adresse uten klammer («::1», «::») er en vert, ikke vert og port.
  if (!tekst.includes("://") && !tekst.includes("[") && (tekst.match(/:/g) ?? []).length > 1) tekst = `[${tekst}]`;
  const medSkjema = /^[a-z][a-z0-9+.-]*:\/\//i.test(tekst) ? tekst : `http://${tekst}`;
  const deler = /^(https?):\/\/(\[[^\]]*\]|[^/?#:]*)(?::(\d*))?([^?#]*)$/i.exec(medSkjema);
  if (!deler) return OLLAMA_LOKAL;
  const [, skjema, raVert, port, sti] = deler;
  const vert = raVert.replace(/^\[|\]$/g, "");
  const alleNett = !vert || vert === "0.0.0.0" || /^[0:]+$/.test(vert);
  const adresse = `${skjema.toLowerCase()}://${alleNett ? "127.0.0.1" : raVert}:${port || OLLAMA_PORT}${sti.replace(/\/+$/, "")}`;
  try {
    new URL(adresse);
    return adresse;
  } catch {
    return OLLAMA_LOKAL;
  }
}

export const OLLAMA_STANDARD_URL = normaliserOllamaUrl(process.env.OLLAMA_HOST);

/**
 * Standard arbeidsmappe: ~/Leiv. Ikke hele hjemmemappen, for der ligger Leivs datamappe (~/.leiv): Codex starter da ikke,
 * og Claude Code spør før hver kommando. Ikke ~/Documents heller: på macOS er den beskyttet og gir en tilgangsdialog.
 */
export function standardArbeidsmappe(): string {
  return path.join(os.homedir(), "Leiv");
}

/**
 * Oppretter standardmappen ~/Leiv (mkdir -p) når serveren starter, når konfigurasjonen lagres og når en tur starter i
 * den. Ikke når konfigurasjonen bare leses: da ville for eksempel «leiv modeller» og testene laget ~/Leiv. Andre mapper
 * røres ikke: en mappe brukeren har valgt og senere slettet, skal ikke dukke opp igjen. Feil ignoreres.
 */
export function sikreArbeidsmappe(mappe: string): void {
  if (typeof mappe !== "string" || !mappe || path.resolve(mappe) !== standardArbeidsmappe()) return;
  try {
    fs.mkdirSync(mappe, { recursive: true });
  } catch {}
}

export function standardKonfig(): Konfig {
  return {
    versjon: 1,
    oppsettFullfort: false,
    borealis: { aktiv: false, modell: BOREALIS_27B, ollamaUrl: OLLAMA_STANDARD_URL, avslatt: false },
    modeller: [],
    arbeidsmappe: standardArbeidsmappe(),
    tilgang: "spor-forst",
    malform: "bokmål",
    autoVask: false,
    koblinger: [],
    tale: rensTale(undefined),
    agenter: { autoOppdater: true, claudeBrukMiljonokkel: false, miljonokler: false },
    modellkatalog: { offentligeOppslag: true, favoritter: [] },
  };
}

export const TALEMOTORER: readonly Talemotor[] = ["lokal", "openai", "nettleser", "av"];
const TALEMODELLER: readonly Talemodell[] = ["small", "base"];

/**
 * Taleoppsettet med gyldige verdier. Felt som mangler eller er ugyldige, hentes fra `forrige`, ellers fra standarden:
 * motor «lokal» når talepakken og en modell er installert (ellers «av»), og modellen som er lastet ned (helst «small»).
 */
export function rensTale(v: unknown, forrige?: Taleoppsett): Taleoppsett {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const motor = TALEMOTORER.includes(o.motor as Talemotor) ? (o.motor as Talemotor) : forrige?.motor;
  const modell = TALEMODELLER.includes(o.modell as Talemodell) ? (o.modell as Talemodell) : forrige?.modell;
  if (motor && modell) return { motor, modell };
  const lastet = TALEMODELLER.filter((m) => modellInstallert(m));
  const standardModell = modell ?? (lastet.includes("small") || !lastet.length ? "small" : lastet[0]);
  return {
    motor: motor ?? (transformersInstallert() && modellInstallert(standardModell) ? "lokal" : "av"),
    modell: standardModell,
  };
}

/** Feilen når datamappen ikke kan brukes trygt. */
export class DatamappeFeil extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "DatamappeFeil";
  }
}

/** Valg for kontrollen på Windows (for tester): plattformen og hvordan tilgangen leses. */
export interface Datamappevalg {
  plattform?: NodeJS.Platform;
  lesTilgang?: (stier: string[]) => Windowstilgang;
}

/** Mapper som allerede er kontrollert på Windows i denne prosessen (kontrollen starter PowerShell). */
const kontrollertPaWindows = new Set<string>();

/**
 * Miljøvariabelen med datamappen serveren har kontrollert og godtatt på Windows. Prosesser serveren starter (som
 * «leiv mcp» for Claude Code og Codex), arver den og slipper å starte PowerShell på nytt for samme mappe.
 */
export const DATAMAPPE_KONTROLLERT = "LEIV_DATAMAPPE_KONTROLLERT";

/**
 * Oppretter Leivs datamappe med modus 0700, og strammer inn en mappe som finnes fra før. Der ligger samtaler med innhold
 * fra e-post og kalendere, skjermbilder fra nettleseren og nøklene, så bare brukeren selv skal kunne åpne den.
 * Kalles ved oppstart.
 *
 * Utenom Windows godtas mappen bare når brukeren selv eier den (også en snarvei til den), ingen andre kan skrive i den, og
 * ingen andre kan flytte den bort og legge en annen i stedet. Mapper over den må eies av brukeren eller root.
 * Mapper der andre kan skrive, må ha «sticky bit», som /tmp. Hvis Leiv ikke kan kontrollere dette, stopper oppstarten.
 *
 * På Windows leses eieren og tilgangslisten (se src/windowstilgang.ts). Bare brukeren, SYSTEM og administratorene får
 * kunne endre noe i mappen, og ingen andre får kunne flytte den eller en mappe over den. Leiv kjører programmer fra
 * datamappen (agentkopier, koblingspakker, talepakken), så dette kontrolleres før noe startes. Kan Leiv ikke lese
 * tilgangen (for eksempel når PowerShell er stengt), stopper oppstarten, unntatt for standardmappen i brukerprofilen,
 * som bare brukeren har tilgang til.
 * Går stien gjennom en snarvei eller et koblingspunkt, får ingen andre kunne endre noe i mappen den ligger i.
 */
export function sikreDatamappe(mappe: string = DATAMAPPE, egenUid: number | undefined = process.getuid?.(), valg: Datamappevalg = {}): void {
  try {
    fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
  } catch {}
  const plattform = valg.plattform ?? process.platform;
  const standard = plattform === "win32" ? "%USERPROFILE%\\.leiv" : "~/.leiv";
  // Standardmappen kan ikke byttes ut ved å fjerne LEIV_HJEM: da får brukeren et annet råd.
  const erStandardmappe = sammeSti(path.resolve(mappe), path.join(os.homedir(), ".leiv"), plattform);
  const rad = erStandardmappe
    ? "Sørg for at bare du har tilgang til mappen (be IT om hjelp om nødvendig), og start Leiv på nytt."
    : `Velg en mappe bare du har tilgang til (fjern LEIV_HJEM for å bruke ${standard}), og start Leiv på nytt.`;
  const avvis = (grunn: string, annetRad = rad) => new DatamappeFeil(`Leiv kan ikke bruke datamappen ${mappe}: ${grunn} ${annetRad}`);
  if (plattform === "win32") {
    return sikreWindowsDatamappe(mappe, valg.lesTilgang ?? lesWindowstilgang, avvis, {
      erStandardmappe,
      radUtenKontroll: erStandardmappe
        ? "Kontakt IT hvis PowerShell er stengt på maskinen, og start Leiv på nytt."
        : `Kontakt IT hvis PowerShell er stengt på maskinen. Du kan også fjerne LEIV_HJEM for å bruke ${standard}. Start deretter Leiv på nytt.`,
    });
  }
  if (egenUid === undefined) return;
  try {
    const lenke = fs.lstatSync(mappe);
    const st = fs.statSync(mappe);
    if (lenke.uid !== egenUid || st.uid !== egenUid) throw avvis("den eies av en annen bruker.");
    if (!st.isDirectory()) throw avvis("det er ikke en mappe.");

    const kontrollert = new Set<string>();
    for (const sti of [path.resolve(mappe), fs.realpathSync(mappe)]) {
      for (let over = path.dirname(sti); !kontrollert.has(over); over = path.dirname(over)) {
        const mappeOver = fs.statSync(over);
        const andreKanSkrive = (mappeOver.mode & 0o022) !== 0;
        const sticky = (mappeOver.mode & 0o1000) !== 0;
        if ((mappeOver.uid !== egenUid && mappeOver.uid !== 0) || (andreKanSkrive && !sticky)) {
          throw avvis("en annen bruker kan flytte den eller en mappe over den.");
        }
        kontrollert.add(over);
      }
    }

    if ((st.mode & 0o077) !== 0) fs.chmodSync(mappe, 0o700);
    if ((fs.statSync(mappe).mode & 0o077) !== 0) throw avvis("andre brukere har tilgang til den.");
  } catch (e) {
    if (e instanceof DatamappeFeil) throw e;
    throw avvis("Leiv kunne ikke kontrollere tilgangen til mappen.");
  }
}

/** Om to stier er den samme. Mac og Windows skiller ikke mellom store og små bokstaver i filnavn. */
function sammeSti(a: string, b: string, plattform: NodeJS.Platform): boolean {
  return plattform === "linux" ? a === b : a.toLowerCase() === b.toLowerCase();
}

function sikreWindowsDatamappe(
  mappe: string,
  lesTilgang: (stier: string[]) => Windowstilgang,
  avvis: (grunn: string, annetRad?: string) => DatamappeFeil,
  { erStandardmappe, radUtenKontroll }: { erStandardmappe: boolean; radUtenKontroll: string },
): void {
  let ekte: string;
  try {
    ekte = fs.realpathSync(mappe);
    if (!fs.statSync(ekte).isDirectory()) throw avvis("det er ikke en mappe.");
  } catch (e) {
    if (e instanceof DatamappeFeil) throw e;
    throw avvis("Leiv kunne ikke kontrollere tilgangen til mappen.");
  }
  if (kontrollertPaWindows.has(ekte) || process.env[DATAMAPPE_KONTROLLERT]?.toLowerCase() === ekte.toLowerCase()) return;
  // Mappene over, både slik stien er skrevet og der en snarvei peker.
  const over: string[] = [];
  for (const sti of [path.resolve(mappe), ekte]) {
    for (let m = path.dirname(sti); ; m = path.dirname(m)) {
      if (m !== ekte && !over.includes(m)) over.push(m);
      if (path.dirname(m) === m) break;
    }
  }
  // En snarvei eller et koblingspunkt (junction) på veien kan pekes et annet sted av den som kan endre den. Tilgangen leses
  // fra målet, så for slike ligger kravet på mappen de ligger i: der får ingen andre kunne endre noe, slik som i datamappen.
  const strenge = new Set<string>();
  for (let m = path.resolve(mappe); path.dirname(m) !== m; m = path.dirname(m)) {
    try {
      if (fs.lstatSync(m).isSymbolicLink()) strenge.add(path.dirname(m));
    } catch {
      throw avvis("Leiv kunne ikke kontrollere tilgangen til mappen.");
    }
  }
  const stiene = [ekte, ...over];
  let tilgang: Windowstilgang;
  try {
    tilgang = lesTilgang(stiene);
  } catch {
    // Standardmappen i brukerprofilen arver tilgangen til profilen, som bare brukeren har. Det gjelder bare når mappen
    // faktisk ligger der, ikke når den er en snarvei til et annet sted. LEIV_HJEM kan peke på den samme mappen: «leiv mcp»
    // og andre prosesser serveren starter, får alltid LEIV_HJEM, og må godta den samme mappen som serveren.
    let iProfilen = false;
    try {
      iProfilen = erStandardmappe && sammeSti(ekte, path.join(fs.realpathSync(os.homedir()), ".leiv"), "win32");
    } catch {}
    if (iProfilen) {
      godta(ekte);
      return;
    }
    throw avvis(
      "Leiv fikk ikke kontrollert hvem som har tilgang til mappen, fordi Windows PowerShell ikke kunne kjøre, brukte for lang tid eller ga et svar Leiv ikke forstod.",
      radUtenKontroll,
    );
  }
  const grunn = vurderWindowstilgang(tilgang, stiene.map((s) => path.dirname(s) === s), stiene.map((s) => strenge.has(s)));
  if (grunn) throw avvis(grunn);
  godta(ekte);
}

/** Mappen er godtatt: den kontrolleres ikke på nytt i denne prosessen eller i prosessene den starter. */
function godta(ekte: string): void {
  kontrollertPaWindows.add(ekte);
  process.env[DATAMAPPE_KONTROLLERT] = ekte;
}

export function lesKonfig(): Konfig {
  const lagret = lesJson<Partial<Konfig>>(stier.konfig, {});
  const std = standardKonfig();
  const k: Konfig = {
    ...std,
    ...lagret,
    arbeidsmappe: typeof lagret.arbeidsmappe === "string" && lagret.arbeidsmappe ? lagret.arbeidsmappe : std.arbeidsmappe,
    borealis: { ...std.borealis, ...(lagret.borealis ?? {}), ollamaUrl: normaliserOllamaUrl(lagret.borealis?.ollamaUrl ?? std.borealis.ollamaUrl) },
    modeller: lagret.modeller ?? [],
    koblinger: Array.isArray(lagret.koblinger) ? lagret.koblinger : [],
    tale: rensTale(lagret.tale),
    agenter: rensAgenter(lagret.agenter, std.agenter),
    modellkatalog: rensKatalog(lagret.modellkatalog, std.modellkatalog),
    vilkar: rensVilkar(lagret.vilkar),
    leivsNettleser: rensLeivsNettleser(lagret.leivsNettleser),
    leivsNettleserRad: lagret.leivsNettleserRad === true,
    leivsPython: rensLeivsPython(lagret.leivsPython),
  };
  if (!k.vilkar) delete k.vilkar;
  if (!k.leivsNettleser) delete k.leivsNettleser;
  if (!k.leivsNettleserRad) delete k.leivsNettleserRad;
  if (!k.leivsPython) delete k.leivsPython;
  return k;
}

export function rensLeivsPython(v: unknown): LeivsPythonValg | undefined {
  return v === "ja" || v === "nei" ? v : undefined;
}

const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function rensAgenter(v: unknown, std: Agentinnstillinger): Agentinnstillinger {
  const o = objekt(v);
  return {
    autoOppdater: typeof o.autoOppdater === "boolean" ? o.autoOppdater : std.autoOppdater,
    claudeBrukMiljonokkel: typeof o.claudeBrukMiljonokkel === "boolean" ? o.claudeBrukMiljonokkel : std.claudeBrukMiljonokkel,
    miljonokler: typeof o.miljonokler === "boolean" ? o.miljonokler : std.miljonokler,
  };
}

function rensLeivsNettleser(v: unknown): LeivsNettleserValg | undefined {
  return LEIVS_NETTLESER_VALG.includes(v as LeivsNettleserValg) ? (v as LeivsNettleserValg) : undefined;
}

function rensVilkar(v: unknown): Vilkargodkjenning | undefined {
  const o = objekt(v);
  return typeof o.versjon === "string" && typeof o.godtatt === "string" ? { versjon: o.versjon, godtatt: o.godtatt } : undefined;
}

function rensKatalog(v: unknown, std: Kataloginnstillinger): Kataloginnstillinger {
  const o = objekt(v);
  const favoritter = Array.isArray(o.favoritter) ? o.favoritter.filter((f): f is string => typeof f === "string" && f.length <= 300) : std.favoritter;
  return {
    offentligeOppslag: typeof o.offentligeOppslag === "boolean" ? o.offentligeOppslag : std.offentligeOppslag,
    favoritter: [...new Set(favoritter)].slice(0, 200),
  };
}

export function lagreKonfig(k: Konfig): void {
  skrivJson(stier.konfig, k);
  sikreArbeidsmappe(k.arbeidsmappe);
}

export function oppdaterKonfig(endring: (k: Konfig) => void): Konfig {
  const k = lesKonfig();
  endring(k);
  lagreKonfig(k);
  return k;
}

/* ---------- API-nøkler ---------- */

export function lagreNokkel(modellId: string, nokkel: string): void {
  lagreNokler({ [modellId]: nokkel });
}

export function slettNokkel(modellId: string): void {
  endreLagredeNokler((lager) => { delete lager[modellId]; });
  fjernTidligereKopier(JSON.stringify(modellId));
}

export function lagreNokler(par: Record<string, string>): void {
  if (Object.keys(par).length) endreLagredeNokler((lager) => Object.assign(lager, par));
}

export function hentLagretNokkel(nokkel: string): string | undefined {
  return lesLagredeNokler()[nokkel];
}

export function listNokkelnavn(prefiks: string): string[] {
  return Object.keys(lesLagredeNokler()).filter((n) => n.startsWith(prefiks));
}

export function slettNoklerMedPrefiks(prefiks: string, behold: (nokkel: string) => boolean = () => false): void {
  endreLagredeNokler((lager) => {
    for (const n of Object.keys(lager)) if (n.startsWith(prefiks) && !behold(n)) delete lager[n];
  });
  fjernTidligereKopier(JSON.stringify(prefiks).slice(0, -1));
}

/** Oppdaterer koblingens opplysninger samlet, så de gamle kan brukes videre hvis lagringen feiler. */
export function erstattNoklerMedPrefiks(prefiks: string, nye: Record<string, string>): void {
  endreLagredeNokler((lager) => {
    for (const n of Object.keys(lager)) if (n.startsWith(prefiks)) delete lager[n];
    Object.assign(lager, nye);
  });
  fjernTidligereKopier(JSON.stringify(prefiks).slice(0, -1));
}

/** Navnet en tilbyders nøkkel lagres under i nokler.json, for eksempel «tilbyder:gemini». */
export function tilbyderNokkelnavn(tilbyder: string): string {
  return `tilbyder:${tilbyder}`;
}

/**
 * Finner API-nøkkel: først nøkkelen lagret på modellen, så nøkkelen lagret på tilbyderen (modeller valgt i modellvelgeren
 * deler tilbyderens nøkkel), og til sist miljøvariabelen. En nøkkel brukeren har lagret i Leiv («Endre» i Kontoer), går
 * foran miljøet: ellers ble en avvist ANTHROPIC_API_KEY brukt videre selv om brukeren hadde lagt inn en ny nøkkel.
 * Claude Code og de andre agentene får miljøet sitt etter egne regler (src/agenter/miljo.ts), ikke herfra.
 */
export function hentNokkel(m: Modelloppsett): string | undefined {
  const lager = lesLagredeNokler();
  const egen = lager[m.id];
  if (typeof egen === "string" && egen) return egen;
  const delt = m.tilbyder ? lager[tilbyderNokkelnavn(m.tilbyder)] : undefined;
  if (typeof delt === "string" && delt) return delt;
  return m.apiNokkelEnv && process.env[m.apiNokkelEnv] ? process.env[m.apiNokkelEnv] : undefined;
}

/**
 * Miljøvariablene en ny modell kan ta API-nøkkelen fra (`apiNokkelEnv`, kontrolleres i POST /api/modeller): store
 * bokstaver, tall og _, og navnet slutter på _API_KEY (for eksempel OPENAI_API_KEY), så andre hemmeligheter i miljøet
 * ikke kan brukes som nøkkel til en modell.
 */
export function erNokkelvariabel(navn: string | undefined): boolean {
  return typeof navn === "string" && /^[A-Z][A-Z0-9_]{0,60}_API_KEY$/.test(navn) && !navn.startsWith("LEIV_");
}

/**
 * Hvorfor en API-nøkkel ikke kan sendes til adressen, eller undefined. Nøkler sendes bare over https, eller til en tjeneste
 * på denne maskinen (127.0.0.1, localhost eller ::1).
 */
export function ukryptertNokkelGrunn(adresse: string | undefined): string | undefined {
  if (!adresse) return undefined;
  let url: URL;
  try {
    url = new URL(adresse);
  } catch {
    return undefined;
  }
  if (url.protocol === "https:" || erLoopbackUrl(adresse)) return undefined;
  return `Leiv sender ikke API-nøkkelen til ${url.host} over en ukryptert forbindelse (${url.protocol}//). Bruk en adresse som begynner med https://.`;
}

/**
 * Den valgte modellen, eller standardmodellen når ingen er valgt. Bare oppsett uten en lagret standard bruker første
 * modell. Hvis en valgt modell er fjernet, gir oppslaget ingen modell.
 */
export function finnModell(k: Konfig, id = k.standardModell): Modelloppsett | undefined {
  return id ? k.modeller.find((m) => m.id === id) : k.modeller[0];
}

/** Feilmeldingen når en samtale eller oppgave viser til en modell som ikke finnes i oppsettet lenger. */
export const MODELL_FINNES_IKKE = "Modellen finnes ikke lenger. Velg en annen modell.";
