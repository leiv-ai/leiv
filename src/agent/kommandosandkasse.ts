import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { finnPersonopplysninger } from "../personopplysninger.js";

export const codexBegrenserLesing = (plattform: NodeJS.Platform = process.platform): boolean => plattform === "darwin" || plattform === "linux";
export const CODEX_MANGLER_LESEGRENSE =
  "Leiv kan ikke begrense Codex til arbeidsmappen på denne maskinen. Velg en annen modell for å fortsette.";

export const INGEN_KOMMANDOSANDKASSE =
  "Leiv kan ikke kjøre kommandoer med beskyttet arbeidsmappe på denne maskinen. Bruk filverktøyene i Leiv i stedet.";

// Kjernen håndhever standardavslaget også for programmer som skallet starter. Arbeidsmappen gis som parameter.
// Programmer kan kjøres fra Apples mapper, Homebrew (/opt/homebrew på Apple-brikke, /usr/local på Intel) og Python fra
// python.org (/Library/Frameworks/Python.framework, med lenker i /usr/local/bin). Disse mappene kan leses, men ikke
// endres. Bare arbeidsmappen kan endres. Hjemmemappen er ikke med, så pakker installert med «pip install --user» i
// ~/Library/Python er ikke tilgjengelige. Python starter likevel, for site.py hopper over en mappe den ikke kan lese.
// Mappene over programmappene kan bare slås opp (metadata), ikke listes. Det trengs når et program finner sin egen sti
// med realpath, slik Python fra python.org gjør.
export const MAC_PROFIL = `
(version 1)
(deny default file-link)
(import "dyld-support.sb")
(allow process-info* (target self))
(allow process-fork sysctl-read)
(allow signal (target self))
(allow file-read-metadata (literal "/") (literal "/dev"))
(allow file-read-metadata (literal "/usr") (literal "/usr/local") (literal "/opt") (literal "/opt/homebrew")
                          (literal "/Library") (literal "/Library/Frameworks") (literal "/Library/Developer"))
(allow process-exec file-map-executable file-read* (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/lib") (subpath "/usr/share")
                  (subpath "/System/Library") (subpath "/Library/Developer/CommandLineTools")
                  (subpath "/opt/homebrew/bin") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar")
                  (subpath "/usr/local/bin") (subpath "/usr/local/opt") (subpath "/usr/local/Cellar") (subpath "/usr/local/lib")
                  (subpath "/Library/Frameworks/Python.framework")
                  (subpath (param "ARBEID")))
(allow file-read* (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random") (literal "/private/var/select/sh"))
(allow file-write* (subpath (param "ARBEID")))
(allow file-write-data (literal "/dev/null"))
`;

/** Hvor mange filer meldingen om hardlenker nevner ved navn. */
const VISTE_HARDLENKER = 3;
/** Lengste sti (i tegn) meldingen viser. En lengre sti vises med «…» foran slutten, der filnavnet står. */
const MAKS_VIST_STI = 120;

/**
 * En sti fra disken slik meldingene viser den: styretegn, tegn som ikke synes, og tegn som snur retningen på teksten står
 * som en kode (⟨U+202E⟩, som `tegnkode` i src/terminaltekst.ts), og en lang sti kortes av foran.
 */
export function vistSti(sti: string): string {
  const ren = sti.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (t) => `⟨U+${(t.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`);
  const tegn = [...ren];
  return tegn.length > MAKS_VIST_STI ? `…${tegn.slice(-(MAKS_VIST_STI - 1)).join("")}` : ren;
}

/**
 * Filer i prosjektmappen med flere navn på disken (hardlenke). `filer` er stiene i mappen, relativt til den og med «/», én
 * per fil. `utenfor` er true når Leiv har talt navnene og hver fil også har et navn utenfor mappen (kommandoene i Leivs egen
 * sandkasse), og false når hver fil med flere navn stopper (Claude Code og Codex, se `sjekkKommandofiler`). Meldingen nevner
 * de første tre. Navn som ser ut til å inneholde fødselsnummer eller D-nummer, står ikke i meldingen (som i
 * src/agent/personvern.ts), for den kan gå til en skymodell.
 */
export class HardlenkeFeil extends Error {
  /** Hva som er galt, med navnene på de første filene. */
  readonly beskrivelse: string;
  /** Hva brukeren kan gjøre. */
  readonly rad: string;
  constructor(readonly filer: string[], readonly utenfor = true) {
    const n = filer.length;
    const vist = filer.filter((f) => !finnPersonopplysninger(f)).slice(0, VISTE_HARDLENKER).map((f) => `«${vistSti(f)}»`);
    const liste = vist.length <= 1 ? (vist[0] ?? "") : `${vist.slice(0, -1).join(", ")} og ${vist.at(-1)}`;
    const hva = utenfor ? "også et navn utenfor mappen" : "flere navn på disken";
    let beskrivelse = n === 1
      ? liste ? `Filen ${liste} i prosjektmappen har ${hva} (hardlenke).` : `En fil i prosjektmappen har ${hva} (hardlenke).`
      : `${n} filer i prosjektmappen har ${hva} (hardlenke)${liste ? `${n > vist.length ? ", blant annet" : ":"} ${liste}` : ""}.`;
    if (vist.length < Math.min(n, VISTE_HARDLENKER)) beskrivelse += " Navn som ser ut til å inneholde fødselsnummer eller D-nummer, står ikke her.";
    const rad = n === 1
      ? "Erstatt hardlenken med en vanlig kopi av filen, eller flytt filen ut av prosjektmappen."
      : "Erstatt hardlenkene med vanlige kopier av filene, eller flytt filene ut av prosjektmappen.";
    const grunn = utenfor
      ? `Kommandoer kunne da lese og endre ${n === 1 ? "en fil" : "filer"} utenfor mappen, så Leiv starter ikke kommandoer her.`
      : "Gjennom et annet navn kunne agenten endre en fil utenfor mappen eller en fil Leiv beskytter, som en git-krok. Derfor starter ikke Leiv agenten her.";
    super(`${beskrivelse} ${grunn} ${rad}`);
    this.name = "HardlenkeFeil";
    this.beskrivelse = beskrivelse;
    this.rad = rad;
  }
}

/**
 * Kontroller navn og filtype uten å lese dokumentene. En uoversiktlig mappe får bare bruke de vanlige filverktøyene.
 *
 * Hardlenker: en vanlig fil med flere navn på disken er den samme filen under hvert navn. Et navn i mappen kan da gi tilgang
 * til en fil utenfor, for eksempel en nøkkelfil, eller til en fil i mappen som ellers er beskyttet etter stien, for eksempel
 * en git-krok i `.git/hooks`. Hvor streng kontrollen er, avhenger av hvem som skal bruke mappen:
 *
 * - Med `lenkerIMappen` (kommandoene i Leivs egen sandkasse, `kjorSkall` i src/agent/verktoy.ts): sandkassen gir lese- og
 *   skrivetilgang til hele arbeidsmappen etter stien, uten egne regler for stier inne i den, og kommandoen kan ikke lage nye
 *   hardlenker selv (`deny file-link` i `MAC_PROFIL`). Leiv teller navnene på hver slik fil i mappen. Ligger alle navnene i
 *   mappen (antallet er det samme som lenketallet `nlink`), når kommandoen ikke noe den ellers ikke ville nådd, og filen
 *   stopper ingenting. Det gjelder for eksempel Cargo, som lenker byggene i `target/` til hverandre, og `ln` mellom to filer
 *   i mappen. Har filen et navn utenfor mappen, stopper Leiv med `HardlenkeFeil`, som nevner filen.
 * - Uten (Claude Code og Codex, src/leverandorer/ekstern.ts): de har regler etter sti inne i mappen. Claude Code får ikke
 *   endre autokjøringsstier i planlagte oppgaver med «skriv», og Codex holder `.git` skrivebeskyttet. En hardlenke mellom
 *   `.git/hooks/pre-commit` og `scripts/pre-commit` ville gå forbi slike regler, selv om begge navnene er i mappen. Derfor
 *   stopper hver fil med flere navn, som før, men `HardlenkeFeil` nevner filen og sier hva brukeren kan gjøre.
 *
 * Slike lenker kommer gjerne fra `git clone` av et depot på samme disk (filene i `.git/objects` deles med originalen),
 * conda-miljøer i mappen (lenket til pakkelageret), pnpm når det lenker fra sitt lager i stedet for å klone, Cargo, og
 * sikkerhetskopier med `rsync --link-dest` eller `cp -al`. På Mac kloner uv, pip og Bun i stedet (APFS), og
 * `python3 -m venv` lager snarveier, så de gir ikke hardlenker.
 *
 * Å sperre bare de lenkede filene i sandkassen (`deny file-read* file-write*` per sti) er ikke valgt. Sandkassen kontrollerer
 * stier, ikke filer: når en hel mappe kopieres som APFS-klon eller får nytt navn, kontrolleres ikke hver fil i den, så en
 * sperre per sti holder ikke sikkert. Det kan heller ikke prøves uten macOS, og en feil i profilen ville stoppe alle kommandoer.
 *
 * Tellingen er nøktern: mapper telles bare én gang (en mappe med to navn, som i Time Machine på HFS+, gir ikke dobbelt
 * antall), og hver fil holdes mot endringstiden for metadata (`ctime`) fra første navn. Flyttes eller lenkes filen mens Leiv
 * teller, endres `ctime`, og filen regnes som en fil med et navn utenfor. Bigint-verdier gir sikre filnumre også på Windows.
 */
export async function sjekkKommandofiler(
  arbeidsmappe: string,
  sperret: (sti: string) => string | null,
  signal: AbortSignal,
  valg: { lenkerIMappen?: boolean } = {},
): Promise<void> {
  const rot = await fs.promises.realpath(arbeidsmappe);
  const mapper = [rot];
  const settMapper = new Set<string>();
  const lenkede = new Map<string, { navn: string[]; nlink: bigint; ctime: bigint; endret: boolean }>();
  let antall = 0;
  while (mapper.length) {
    signal.throwIfAborted();
    const mappe = mapper.pop()!;
    if (await fs.promises.realpath(mappe) !== mappe) throw new Error("Arbeidsmappen er endret. Velg mappen på nytt.");
    const info = await fs.promises.lstat(mappe, { bigint: true });
    const mappenokkel = `${info.dev}:${info.ino}`;
    if (settMapper.has(mappenokkel)) continue;
    settMapper.add(mappenokkel);
    const katalog = await fs.promises.opendir(mappe);
    for await (const fil of katalog) {
      signal.throwIfAborted();
      if (++antall > 50_000) throw new Error("Velg en mindre prosjektmappe slik at Leiv kan kontrollere filene før det starter kommandoer.");
      const sti = path.join(mappe, fil.name);
      if (sperret(sti)) throw new Error("Prosjektmappen inneholder en fil eller mappe som Leiv beskytter. Velg en egen mappe med bare filene du skal jobbe med.");
      if (fil.isDirectory()) mapper.push(sti);
      else if (fil.isFile()) {
        const st = await fs.promises.lstat(sti, { bigint: true });
        if (!st.isFile() || st.nlink <= 1n) continue;
        const nokkel = `${st.dev}:${st.ino}`;
        const kjent = lenkede.get(nokkel);
        if (!kjent) lenkede.set(nokkel, { navn: [sti], nlink: st.nlink, ctime: st.ctimeNs, endret: false });
        else {
          kjent.navn.push(sti);
          if (st.nlink !== kjent.nlink || st.ctimeNs !== kjent.ctime) kjent.endret = true;
        }
      }
    }
  }
  const lenkerIMappen = valg.lenkerIMappen === true;
  const stopper = [...lenkede.values()]
    .filter((l) => !lenkerIMappen || l.endret || BigInt(l.navn.length) !== l.nlink)
    .map((l) => l.navn.map((n) => path.relative(rot, n).split(path.sep).join("/")).sort()[0]!)
    .sort();
  if (stopper.length) throw new HardlenkeFeil(stopper, lenkerIMappen);
}

/**
 * Foreldremappen for de midlertidige mappene til kommandoene: i brukerens Library/Caches på Mac, der verken Leivs
 * kommandoer eller Codex kan skrive. Ikke `os.tmpdir()`, for i MCP-prosessen er det Codex' egen midlertidige mappe.
 */
export function kommandoTmpRot(hjem = os.homedir()): string {
  return path.join(hjem, "Library", "Caches", "no.leiv.kommandoer");
}

/**
 * Lager en tom, midlertidig mappe for én kommando. Foreldremappen får ekte sti først, og den nye mappen må være en
 * vanlig mappe (ikke en lenke) som brukeren eier.
 */
export function lagKommandoTmp(rot = kommandoTmpRot()): string {
  fs.mkdirSync(rot, { recursive: true, mode: 0o700 });
  const ekteRot = fs.realpathSync(rot);
  const mappe = fs.mkdtempSync(path.join(ekteRot, "k-"));
  const info = fs.lstatSync(mappe);
  if (!info.isDirectory() || info.isSymbolicLink() || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
    throw new Error("Leiv fikk ikke laget en midlertidig mappe for kommandoen.");
  }
  return mappe;
}

/** Sandkasseprofilen for slettingen: alt kan leses, men bare innholdet i TMP kan endres eller slettes. */
export const SLETTEPROFIL = `(version 1)
(allow default)
(deny file-write*)
(allow file-write* (subpath (param "TMP")))`;

/**
 * Sletter en midlertidig mappe som kommandoer har kunnet skrive i. På Mac skjer slettingen i en sandkasse der bare
 * mappen selv kan endres, så lenker som er lagt inn eller byttet inn underveis, ikke fører slettingen ut av mappen.
 * Uten sandkassen slettes mappen med Node.
 */
export function slettKommandoTmp(mappe: string, plattform: NodeJS.Platform = process.platform): Promise<void> {
  return new Promise((ferdig) => {
    if (plattform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec")) {
      // Gjør først alt i mappen skrivbart igjen (en kommando kan ha låst filer eller mapper), og slett så.
      const skript = 'chflags -R nouchg,nouappnd "$1" 2>/dev/null; chmod -R -N "$1" 2>/dev/null; chmod -R u+rwX "$1" 2>/dev/null; rm -rf -- "$1"';
      const p = spawn("/usr/bin/sandbox-exec", ["-D", `TMP=${mappe}`, "-p", SLETTEPROFIL, "/bin/sh", "-c", skript, "_", mappe], { stdio: "ignore" });
      p.on("close", () => ferdig());
      p.on("error", () => ferdig());
      return;
    }
    try {
      fs.rmSync(mappe, { recursive: true, force: true });
    } catch {
      // Mappen blir liggende. Det skal ikke stoppe Leiv.
    }
    ferdig();
  });
}

/**
 * Ved oppstart: sletter midlertidige mapper som ble liggende da Leiv eller en MCP-prosess avsluttet før slettingen.
 * Bare ekte mapper med navnet `k-…` som er eldre enn én time (ctime, som kommandoene ikke kan sette tilbake), slettes, og
 * de slettes på samme måte som etter en kommando.
 */
export async function ryddGamleKommandoTmp(
  rot = kommandoTmpRot(),
  endret: (sti: string) => number = (sti) => fs.lstatSync(sti).ctimeMs,
  na = Date.now(),
): Promise<string[]> {
  let navn: string[];
  try {
    navn = fs.readdirSync(rot);
  } catch {
    return [];
  }
  const slettet: string[] = [];
  for (const n of navn) {
    if (!/^k-[A-Za-z0-9]{6}$/.test(n)) continue;
    const sti = path.join(rot, n);
    try {
      const info = fs.lstatSync(sti);
      if (!info.isDirectory() || info.isSymbolicLink() || na - endret(sti) < 3600_000) continue;
    } catch {
      continue;
    }
    await slettKommandoTmp(sti);
    slettet.push(n);
  }
  return slettet;
}

/**
 * Mappene over `mappe` som Python må kunne slå opp (metadata, ikke liste), for eksempel /Users, /Users/kari, ~/.leiv og
 * ~/.leiv/python for ~/.leiv/python/3.13.18-20261201-1. Python finner sin egen sti med realpath. Ikke rotmappen (den er med
 * fra før) og ikke `mappe` selv.
 */
export function mapperOver(mappe: string): string[] {
  const ut: string[] = [];
  for (let m = path.dirname(mappe); m !== path.dirname(m); m = path.dirname(m)) ut.unshift(m);
  return ut;
}

/**
 * Bare systemets faste programstier. Kommandotekst og arbeidsmappe er egne argumenter.
 * - `python`: mappen med Leivs Python (src/python/installasjon.ts), ekte sti uten lenker. Den kan leses og kjøres fra,
 *   men ikke endres. Resten av Leivs datamappe er fortsatt stengt (standardavslaget), og mappene over kan bare slås opp.
 * - `tmp`: en tom, midlertidig mappe for denne kommandoen (TMPDIR, se `lagKommandoTmp`), som kan endres. Den som kaller,
 *   sletter den etterpå med `slettKommandoTmp`. Mappene over kan bare slås opp.
 */
export function isolertSkall(
  kommando: string,
  arbeidsmappe: string,
  plattform: NodeJS.Platform = process.platform,
  agentmapper: readonly string[] = [],
  ekstra: { python?: string; tmp?: string } = {},
) {
  if (plattform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec")) return macSkall(kommando, arbeidsmappe, agentmapper, ekstra);
  throw new Error(INGEN_KOMMANDOSANDKASSE);
}

/** Argumentene til sandbox-exec (se `isolertSkall`). Stiene er parametre (-D), aldri en del av profilteksten. */
export function macSkall(kommando: string, arbeidsmappe: string, agentmapper: readonly string[] = [], ekstra: { python?: string; tmp?: string } = {}) {
  const parametre = agentmapper.flatMap((mappe, i) => ["-D", `PROFIL${i}=${mappe}`]);
  const regler: string[] = [];
  if (ekstra.python) {
    const over = mapperOver(ekstra.python);
    parametre.push("-D", `PYTHON=${ekstra.python}`, ...over.flatMap((m, i) => ["-D", `PYOVER${i}=${m}`]));
    regler.push(`(allow process-exec file-map-executable file-read* (subpath (param "PYTHON")))`);
    if (over.length) regler.push(`(allow file-read-metadata ${over.map((_, i) => `(literal (param "PYOVER${i}"))`).join(" ")})`);
  }
  if (ekstra.tmp) {
    const over = mapperOver(ekstra.tmp);
    parametre.push("-D", `TMP=${ekstra.tmp}`, ...over.flatMap((m, i) => ["-D", `TMPOVER${i}=${m}`]));
    regler.push(`(allow file-read* file-write* (subpath (param "TMP")))`);
    if (over.length) regler.push(`(allow file-read-metadata ${over.map((_, i) => `(literal (param "TMPOVER${i}"))`).join(" ")})`);
  }
  // Agentmappene sperres til slutt, etter alle tillatelsene.
  const sperrer = agentmapper.map((_, i) => `(deny file-read* file-write* (subpath (param "PROFIL${i}")))`);
  return {
    fil: "/usr/bin/sandbox-exec",
    argumenter: ["-D", `ARBEID=${arbeidsmappe}`, ...parametre, "-p", MAC_PROFIL + [...regler, ...sperrer].join("\n"), "/bin/sh", "-c", kommando],
  };
}
