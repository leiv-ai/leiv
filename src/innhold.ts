/** Lasting av ferdigheter (SKILL.md) og kurset (moduler, spor og snutter) fra disk. */
import fs from "node:fs";
import path from "node:path";
import { DATAMAPPE, stier, lesJson, skrivJson } from "./stier.js";
import { lesKonfig, oppdaterKonfig } from "./konfig.js";

export interface Frontmatter {
  /** Feltene i toppen. Lister (`kilder:` med «- …» under, eller `[a, b]`) blir én tekst med komma mellom. */
  data: Record<string, string>;
  kropp: string;
  /** Det Leiv ikke kunne lese i toppen, med linjenummer i filen. Tom når alt ble lest. */
  advarsler: string[];
}

/** «"Hei \"du\""» → «Hei "du"», «'Kari''s'» → «Kari's». Gir undefined når anførselstegnet ikke lukkes. */
function lesSitert(tekst: string): { verdi: string; rest: string } | undefined {
  const tegn = tekst[0]!;
  let verdi = "";
  for (let i = 1; i < tekst.length; i++) {
    const c = tekst[i]!;
    if (tegn === "'" && c === "'") {
      if (tekst[i + 1] === "'") {
        verdi += "'";
        i++;
        continue;
      }
      return { verdi, rest: tekst.slice(i + 1).trim() };
    }
    if (tegn === '"' && c === "\\" && i + 1 < tekst.length) {
      const neste = tekst[++i]!;
      verdi += neste === "n" ? "\n" : neste === "t" ? "\t" : neste;
      continue;
    }
    if (tegn === '"' && c === '"') return { verdi, rest: tekst.slice(i + 1).trim() };
    verdi += c;
  }
  return undefined;
}

/** Et listeelement eller en enkel verdi: anførselstegn rundt fjernes. */
function enkelVerdi(tekst: string): string {
  const t = tekst.trim();
  if (/^["']/.test(t)) {
    const s = lesSitert(t);
    if (s && !s.rest) return s.verdi;
  }
  return t;
}

/** `[a, "b, c"]` → ["a", "b, c"]. Komma inne i anførselstegn deler ikke. */
function flytliste(tekst: string): string[] {
  const deler: string[] = [];
  let del = "";
  let sitat = "";
  for (const c of tekst.slice(1, -1)) {
    if (sitat) {
      if (c === sitat) sitat = "";
    } else if (c === '"' || c === "'") sitat = c;
    else if (c === ",") {
      deler.push(del);
      del = "";
      continue;
    }
    del += c;
  }
  deler.push(del);
  return deler.map(enkelVerdi).filter(Boolean);
}

/**
 * Leser toppen av en SKILL.md eller en kursmodul (mellom `---` og `---`). Uten ny avhengighet, så bare den delen av YAML som
 * brukes i slike filer: `navn: verdi`, verdier i anførselstegn (også over flere linjer), lister med «- …» under feltet eller
 * `[a, b]` (også over flere linjer), verdier som fortsetter på innrykkede linjer, blokker med `|` eller `>`, og kommentarlinjer
 * med `#`. Det som ikke kan leses (for eksempel felt inne i felt), står i `advarsler` i stedet for å forsvinne eller bli feil
 * uten varsel.
 */
export function tolkFrontmatter(raa: string): Frontmatter {
  const tekst = raa.replace(/^\uFEFF/, "");
  // Også en tom topp («---» rett under «---»).
  const m = tekst.match(/^---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/);
  if (!m) {
    const advarsler = /^---[ \t]*\r?\n/.test(tekst) ? ["Toppen av filen starter med ---, men slutter ikke med en linje med ---."] : [];
    return { data: {}, kropp: tekst, advarsler };
  }
  const data: Record<string, string> = {};
  const advarsler: string[] = [];
  const linjer = (m[1] ?? "").split(/\r?\n/);
  const innrykket = (l: string) => /^[ \t]+\S/.test(l);
  const tom = (l: string | undefined) => l !== undefined && !l.trim();
  const kommentar = (l: string) => /^\s*#/.test(l);
  const varsle = (i: number, grunn: string) => advarsler.push(`Linje ${i + 2}: ${grunn}`);

  let i = 0;
  while (i < linjer.length) {
    const linje = linjer[i]!;
    if (!linje.trim() || /^\s*#/.test(linje)) {
      i++;
      continue;
    }
    const felt = /^([^\s#:][^:]*?)\s*:(.*)$/.exec(linje);
    if (!felt) {
      varsle(i, `«${linje.trim()}» ble ikke lest. Skriv «navn: verdi».`);
      i++;
      continue;
    }
    const navn = felt[1]!;
    // «kilder: # kommentar» med listen under: kommentaren er ikke verdien.
    const verdi = /^\s+#/.test(felt[2]!) ? "" : felt[2]!.trim();
    const feltlinje = i;
    i++;
    /** Linjene som hører til feltet: tomme og innrykkede, og «- …» rett under (YAML tillater lister uten innrykk). */
    const tilhorende = (): string[] => {
      const ut: string[] = [];
      while (i < linjer.length) {
        const l = linjer[i]!;
        if (innrykket(l) || /^-(\s|$)/.test(l)) ut.push(l);
        else if (tom(l)) ut.push("");
        else break;
        i++;
      }
      while (ut.length && !ut[ut.length - 1]!.trim()) ut.pop();
      return ut;
    };

    if (/^["']/.test(verdi)) {
      // I anførselstegn, kanskje over flere linjer: linjeskift blir mellomrom (en tom linje blir et linjeskift), som i YAML.
      let samlet = verdi;
      let sitert = lesSitert(samlet);
      const start = i;
      while (!sitert && i < linjer.length && (innrykket(linjer[i]!) || tom(linjer[i]))) {
        const l = linjer[i++]!.trim();
        samlet += l ? (samlet.endsWith("\n") ? l : ` ${l}`) : "\n";
        sitert = lesSitert(samlet);
      }
      if (!sitert) {
        i = start;
        varsle(start - 1, `Anførselstegnet i «${navn}» lukkes ikke. Verdien er lest uten anførselstegn.`);
        data[navn] = verdi.slice(1).trim();
        continue;
      }
      if (sitert.rest && !sitert.rest.startsWith("#")) varsle(start - 1, `«${sitert.rest}» etter anførselstegnet i «${navn}» ble ikke lest.`);
      data[navn] = sitert.verdi.replace(/ ?\n ?/g, "\n");
      continue;
    }
    if (/^\[/.test(verdi)) {
      // `[a, b]`, også over flere linjer og med en kommentar etter.
      const utenKommentar = (t: string) => t.replace(/\]\s+#.*$/, "]");
      const forst = utenKommentar(verdi);
      const hel = /\]$/.test(forst) ? forst : utenKommentar([verdi, ...tilhorende().filter((l) => !kommentar(l)).map((l) => l.trim())].join(" ").trim());
      if (/\]$/.test(hel)) data[navn] = flytliste(hel).join(", ");
      else varsle(feltlinje, `Listen i «${navn}» slutter ikke med ]. Feltet ble ikke lest.`);
      continue;
    }
    if (/^\{/.test(verdi)) {
      varsle(feltlinje, `«${navn}» har felt inne i feltet, som Leiv ikke leser.`);
      tilhorende();
      continue;
    }
    if (/^[|>](?:[1-9][+-]?|[+-][1-9]?)?$/.test(verdi)) {
      // Blokk: «|» beholder linjeskiftene, «>» slår linjene sammen (en tom linje blir et linjeskift).
      const blokk = tilhorende();
      const innrykk = Math.min(...blokk.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
      const rader = blokk.map((l) => l.slice(Number.isFinite(innrykk) ? innrykk : 0));
      data[navn] = (verdi.startsWith("|") ? rader.join("\n") : rader.map((r) => r || "\n").join(" ").replace(/ ?\n ?/g, "\n")).trim();
      continue;
    }
    // Kommentarlinjer under feltet hører ikke til verdien.
    const under = tilhorende().filter((l) => !kommentar(l));
    if (!under.length) {
      data[navn] = verdi;
      continue;
    }
    const forste = under.find((l) => l.trim())!;
    if (!verdi && /^\s*-(\s|$)/.test(forste)) {
      // Liste: «kilder:» med «- forvaltningsloven» under.
      const elementer: string[] = [];
      let felterIPunkt = false;
      for (const l of under) {
        const el = /^\s*-(?:\s+(.*))?$/.exec(l);
        if (el) elementer.push(enkelVerdi(el[1] ?? ""));
        // «- navn: fvl» med «lenke: …» under er felt inne i punktet, ikke en fortsettelse av teksten.
        else if (/^\s+[^\s#:"'-][^:]*:(\s|$)/.test(l)) felterIPunkt = true;
        else if (l.trim() && elementer.length) elementer[elementer.length - 1] += ` ${l.trim()}`;
      }
      if (felterIPunkt) varsle(feltlinje, `Punktene i «${navn}» har felt inne i seg, som Leiv ikke leser. Bare første linje i hvert punkt er med.`);
      data[navn] = elementer.filter(Boolean).join(", ");
      continue;
    }
    if (!verdi && /^\s+[^\s:#][^:]*:(\s|$)/.test(forste)) {
      varsle(feltlinje, `«${navn}» har felt inne i feltet, som Leiv ikke leser.`);
      continue;
    }
    // Verdien fortsetter på innrykkede linjer: de slås sammen med mellomrom (en tom linje blir et linjeskift).
    const deler = [verdi, ...under.map((l) => l.trim())];
    data[navn] = deler
      .map((d) => d || "\n")
      .join(" ")
      .replace(/ ?\n ?/g, "\n")
      .trim();
  }
  return { data, kropp: tekst.slice(m[0].length), advarsler };
}

/* ---------- Ferdigheter ---------- */

export interface Ferdighet {
  navn: string;
  tittel: string;
  beskrivelse: string;
  kategori: string;
  kilder: string;
  /** Brukerens egen ferdighet (~/.leiv/ferdigheter). En ferdighet fra arbeidsmappen er ikke «egen»: se `kilde`. */
  egen: boolean;
  /** Hvor ferdigheten kommer fra: Leiv selv, brukerens egne (~/.leiv/ferdigheter) eller arbeidsmappen (.leiv/ferdigheter). */
  kilde: Ferdighetskilde;
  fil: string;
  /** Det Leiv ikke kunne lese i toppen av SKILL.md (se `tolkFrontmatter`). Utelatt når alt ble lest. */
  advarsler?: string[];
}

export type Ferdighetskilde = "innebygd" | "egen" | "prosjekt";

/** Største SKILL.md Leiv leser. Instruksene sendes til modellen, så en enorm fil er ikke en ferdighet. */
const MAKS_FERDIGHET = 256 * 1024;

const ekte = (sti: string): string | undefined => {
  try {
    return fs.realpathSync.native(sti);
  } catch {
    return undefined;
  }
};
const innenfor = (sti: string, mappe: string) => sti === mappe || sti.startsWith(mappe.replace(/[\\/]+$/, "") + path.sep);

/**
 * true hvis SKILL.md i en ferdighetsmappe i arbeidsmappen kan leses. Mappen kan komme fra andre (en zip, en delt mappe eller git),
 * så filen må være en vanlig fil (ikke en symbolsk lenke, som kunne pekt til nokler.json eller /proc/self/environ), ligge i
 * arbeidsmappen og ikke i Leivs datamappe. Agentens egne filverktøy har de samme grensene.
 */
function prosjektfilErTrygg(fil: string, arbeidsmappe: string): boolean {
  let info: fs.Stats;
  try {
    info = fs.lstatSync(fil);
  } catch {
    return false;
  }
  if (!info.isFile() || info.size > MAKS_FERDIGHET) return false;
  const ekteFil = ekte(fil);
  const rot = ekte(arbeidsmappe);
  if (!ekteFil || !rot || !innenfor(ekteFil, rot)) return false;
  const data = ekte(DATAMAPPE) ?? path.resolve(DATAMAPPE);
  return !innenfor(ekteFil, data);
}

/** Leser SKILL.md. For arbeidsmappen kontrolleres filen på nytt rett før lesing, og den åpnes uten å følge symbolske lenker. */
function lesSkillfil(f: Ferdighet, arbeidsmappe?: string): string | undefined {
  if (f.kilde !== "prosjekt") return fs.readFileSync(f.fil, "utf8");
  if (!arbeidsmappe || !prosjektfilErTrygg(f.fil, arbeidsmappe)) return undefined;
  const { O_RDONLY, O_NOFOLLOW } = fs.constants;
  let fd: number;
  try {
    fd = fs.openSync(f.fil, O_NOFOLLOW && process.platform !== "win32" ? O_RDONLY | O_NOFOLLOW : O_RDONLY);
  } catch {
    return undefined;
  }
  try {
    const buf = Buffer.alloc(MAKS_FERDIGHET);
    const lest = fs.readSync(fd, buf, 0, MAKS_FERDIGHET, 0);
    return buf.subarray(0, lest).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function lesFerdigheterFra(mappe: string, kilde: Ferdighetskilde, arbeidsmappe?: string): Ferdighet[] {
  if (!fs.existsSync(mappe)) return [];
  const ut: Ferdighet[] = [];
  let oppforinger: fs.Dirent[];
  try {
    oppforinger = fs.readdirSync(mappe, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of oppforinger) {
    // Symbolske lenker til mapper er ikke mapper her (Dirent følger ikke lenker).
    if (!e.isDirectory()) continue;
    const fil = path.join(mappe, e.name, "SKILL.md");
    if (kilde === "prosjekt" ? !arbeidsmappe || !prosjektfilErTrygg(fil, arbeidsmappe) : !fs.existsSync(fil)) continue;
    const grunnlag: Ferdighet = { navn: e.name, tittel: e.name, beskrivelse: "", kategori: "annet", kilder: "", egen: kilde === "egen", kilde, fil };
    const raa = lesSkillfil(grunnlag, arbeidsmappe);
    if (raa === undefined) continue;
    const { data, advarsler } = tolkFrontmatter(raa);
    ut.push({
      ...grunnlag,
      navn: data.navn || e.name,
      tittel: data.tittel || e.name,
      beskrivelse: data.beskrivelse || "",
      kategori: data.kategori || "annet",
      kilder: data.kilder || "",
      ...(advarsler.length ? { advarsler } : {}),
    });
  }
  return ut;
}

/**
 * Innebygde ferdigheter + brukerens egne (~/.leiv/ferdigheter) + prosjektets (.leiv/ferdigheter i arbeidsmappen).
 * Brukerens egne overstyrer innebygde med samme navn. En ferdighet fra arbeidsmappen overstyrer aldri en annen stille:
 * har den samme navn som en innebygd eller egen, får den navnet `prosjekt-<navn>` og «(fra arbeidsmappen)» i tittelen.
 */
export function listFerdigheter(arbeidsmappe?: string): Ferdighet[] {
  const kart = new Map<string, Ferdighet>();
  for (const f of [...lesFerdigheterFra(stier.ferdigheter, "innebygd"), ...lesFerdigheterFra(stier.egneFerdigheter, "egen")]) kart.set(f.navn, f);
  if (arbeidsmappe) {
    for (const f of lesFerdigheterFra(path.join(arbeidsmappe, ".leiv", "ferdigheter"), "prosjekt", arbeidsmappe)) {
      // Peker arbeidsmappen på brukerens egne ferdigheter (arbeidsmappen er hjemmemappen), er de allerede med.
      if ([...kart.values()].some((x) => ekte(x.fil) === ekte(f.fil))) continue;
      if (!kart.has(f.navn)) kart.set(f.navn, f);
      else if (!kart.has(`prosjekt-${f.navn}`)) kart.set(`prosjekt-${f.navn}`, { ...f, navn: `prosjekt-${f.navn}`, tittel: `${f.tittel} (fra arbeidsmappen)` });
    }
  }
  return [...kart.values()].sort((a, b) => a.kategori.localeCompare(b.kategori, "nb") || a.tittel.localeCompare(b.tittel, "nb"));
}

export function lesFerdighet(navn: string, arbeidsmappe?: string): { ferdighet: Ferdighet; innhold: string } | undefined {
  const f = listFerdigheter(arbeidsmappe).find((x) => x.navn === navn);
  if (!f) return undefined;
  const raa = lesSkillfil(f, arbeidsmappe);
  if (raa === undefined) return undefined;
  return { ferdighet: f, innhold: tolkFrontmatter(raa).kropp };
}

/* ---------- Ferdigheter fra arbeidsmappen: brukeren velger selv ---------- */

/** Den ekte stien til arbeidsmappen, som den lagres i `ferdighetsmapper`. */
const mappenokkel = (arbeidsmappe: string): string => ekte(arbeidsmappe) ?? path.resolve(arbeidsmappe);

/**
 * Om brukeren har slått på ferdighetene i `.leiv/ferdigheter` i denne arbeidsmappen. En mappe fra en zip-fil, git eller en
 * delt disk kan ha ferdigheter som andre har laget. Uten valget står de ikke i instruksene til agenten, og `last_ferdighet`
 * og `list_ferdigheter` gir dem ikke. Brukeren kan likevel velge én selv for en melding (Ferdigheter › Bruk, eller /).
 */
export function prosjektferdigheterSlattPa(arbeidsmappe: string | undefined): boolean {
  if (!arbeidsmappe) return false;
  const mapper = lesKonfig().ferdighetsmapper;
  return Array.isArray(mapper) && mapper.includes(mappenokkel(arbeidsmappe));
}

/** Slår ferdighetene i arbeidsmappen på eller av (se `prosjektferdigheterSlattPa`). */
export function slaPaProsjektferdigheter(arbeidsmappe: string, pa: boolean): void {
  const nokkel = mappenokkel(arbeidsmappe);
  oppdaterKonfig((k) => {
    const mapper = (Array.isArray(k.ferdighetsmapper) ? k.ferdighetsmapper : []).filter((m) => typeof m === "string" && m !== nokkel);
    k.ferdighetsmapper = pa ? [...mapper, nokkel] : mapper;
  });
}

/** Ferdighetene agenten får se: de innebygde, brukerens egne, og arbeidsmappens bare når brukeren har slått dem på. */
export function ferdigheterForAgenten(arbeidsmappe?: string): Ferdighet[] {
  const alle = listFerdigheter(arbeidsmappe);
  return prosjektferdigheterSlattPa(arbeidsmappe) ? alle : alle.filter((f) => f.kilde !== "prosjekt");
}

/**
 * Én kort linje uten linjeskift, til listen over ferdigheter i instruksene. En beskrivelse fra arbeidsmappen kan ellers
 * gå over flere linjer og se ut som egne regler i instruksene.
 */
export function enLinje(tekst: string, maks = 200): string {
  const t = tekst.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > maks ? `${t.slice(0, maks - 1).trimEnd()}…` : t;
}

/* ---------- Kurs: «Lær å jobbe med meg» ---------- */
/*
 * Retningene og rekkefølgen står i kurs/spor.json, modulene i kurs/<id>.md og filmene i kurs/snutter/<id>.json.
 * En modul kan stå i flere retninger, og fremdriften er per modul. Se kurs/README.md for formatet.
 */

export const KURSSPOR = ["forskning", "administrasjon", "personlig"] as const;
export type SporId = (typeof KURSSPOR)[number];
export type Niva = "Grunnleggende" | "Viderekommen" | "Avansert";

/** En film i en modul, fra ```snutt-blokkene. `mangler` når filen ikke finnes eller ikke kan leses. */
export interface Snuttinfo {
  id: string;
  tittel: string;
  /** Sekunder. */
  varighet: number;
  mangler?: true;
}

export interface Kursmodul {
  id: string;
  tittel: string;
  /** Kort tittel (≤ 28 tegn) til tittelkortet og «Fortsett med …». */
  korttittel: string;
  /** Minutter. */
  varighet: number;
  niva: Niva;
  mal: string;
  /** De to store modulene nr. 12 («Alt samlet»). */
  omfattende: boolean;
  /** Sporene modulen står i, i spor.json-rekkefølge. */
  spor: SporId[];
  /** Fra ```snutt-blokkene i rekkefølge, med tittel og varighet fra kurs/snutter/<id>.json. */
  snutter: Snuttinfo[];
  /** Fra ```case-blokkene i rekkefølge (caser i Lær, src/kurscaser.ts). `del` bare i de omfattende modulene. */
  caser: { id: string; del?: number }[];
}

export interface Kursspor {
  id: SporId;
  tittel: string;
  linje: string;
  laerer: string[];
  moduler: string[];
  /** Samlet tid for modulene i sporet. */
  minutter: number;
  /** Antall filmer i sporet. */
  filmer: number;
  /** Navnet brukeren ser på et nivå i dette sporet, for eksempel «Kontorarbeid» for Viderekommen. Mangler: nivået selv. */
  nivanavn?: Partial<Record<Niva, string>>;
}

export interface Sporfil {
  format: 1;
  spor: { id: SporId; tittel: string; linje: string; laerer: string[]; moduler: string[]; nivanavn?: Partial<Record<Niva, string>> }[];
  /** Versjon 1-id → ny id. Brukes én gang for å flytte over fremdrift. */
  tidligere: Record<string, string>;
}

export type Kursfremdrift = Record<string, { fullfort: string; poeng?: number; av?: number }>;

export interface Kursoversikt {
  spor: Kursspor[];
  moduler: Kursmodul[];
  fremdrift: Kursfremdrift;
  valgtSpor: SporId | null;
}

export const NIVAER: readonly Niva[] = ["Grunnleggende", "Viderekommen", "Avansert"];
/** Modul-id = filnavnet uten .md: to sifre, bindestrek, små bokstaver, tall og bindestrek. */
export const MODUL_ID = /^\d{2}-[a-z0-9-]+$/;
/** Snutt-id = filnavnet uten .json. */
export const SNUTT_ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
/** Største snuttfil serveren leser. Validatoren gir feil allerede over 64 kB. */
export const MAKS_SNUTT = 256 * 1024;

const snuttmappe = () => path.join(stier.kurs, "snutter");

/**
 * Hurtigbuffer per fil på endringstid og størrelse. Forfatterne endrer filene mens Leiv kjører (forfattervisningen
 * henter snutten på nytt hvert 2. sekund), så filen leses på nytt så snart den er endret, men ikke ellers.
 */
export function lagBuffer<T>(les: (fil: string, raa: string) => T) {
  const kart = new Map<string, { mtimeMs: number; size: number; verdi: T }>();
  return (fil: string): T | undefined => {
    let info: fs.Stats;
    try {
      info = fs.statSync(fil);
    } catch {
      kart.delete(fil);
      return undefined;
    }
    const lagret = kart.get(fil);
    if (lagret && lagret.mtimeMs === info.mtimeMs && lagret.size === info.size) return lagret.verdi;
    if (!info.isFile() || info.size > MAKS_SNUTT) return undefined;
    let raa: string;
    try {
      raa = fs.readFileSync(fil, "utf8");
    } catch {
      return undefined;
    }
    const verdi = les(fil, raa);
    kart.set(fil, { mtimeMs: info.mtimeMs, size: info.size, verdi });
    return verdi;
  };
}

const TOM_SPORFIL: Sporfil = { format: 1, spor: [], tidligere: {} };

/** `nivanavn` i spor.json: bare kjente nivåer med en tekst. Ingen gyldige navn gir undefined. */
function tolkNivanavn(v: unknown): Partial<Record<Niva, string>> | undefined {
  if (!v || typeof v !== "object") return undefined;
  const ut: Partial<Record<Niva, string>> = {};
  for (const n of NIVAER) {
    const navn = (v as Record<string, unknown>)[n];
    if (typeof navn === "string" && navn.trim()) ut[n] = navn.trim();
  }
  return Object.keys(ut).length ? ut : undefined;
}

const sporfilBuffer = lagBuffer<Sporfil>((_fil, raa) => {
  try {
    const d = JSON.parse(raa) as Partial<Sporfil>;
    const spor = Array.isArray(d.spor)
      ? d.spor.filter((s) => s && KURSSPOR.includes(s.id) && Array.isArray(s.moduler))
      : [];
    const tidligere = d.tidligere && typeof d.tidligere === "object" ? d.tidligere : {};
    return {
      format: 1,
      spor: spor.map((s) => ({ ...s, laerer: Array.isArray(s.laerer) ? s.laerer : [], nivanavn: tolkNivanavn(s.nivanavn) })),
      tidligere,
    };
  } catch {
    return TOM_SPORFIL;
  }
});

/** kurs/spor.json. Mangler fila eller kan den ikke tolkes, er det ingen spor. */
export function lesSporfil(): Sporfil {
  return sporfilBuffer(path.join(stier.kurs, "spor.json")) ?? TOM_SPORFIL;
}

/** Id-ene fra ```snutt-blokkene i rekkefølge (første ikke-tomme linje i blokken). */
export function snuttIder(innhold: string): string[] {
  const ut: string[] = [];
  for (const m of innhold.replace(/\r\n/g, "\n").matchAll(/```snutt[ \t]*\n([\s\S]*?)```/g)) {
    const id = m[1].split("\n").map((l) => l.trim()).find(Boolean);
    if (id) ut.push(id);
  }
  return ut;
}

/**
 * Casene fra ```case-blokkene i rekkefølge: første ikke-tomme linje er id-en, og en linje «del: n» under gir delen.
 * Om blokken er gyldig, sjekker `validerCase` og testene.
 */
export function caseIder(innhold: string): { id: string; del?: number }[] {
  const ut: { id: string; del?: number }[] = [];
  for (const m of innhold.replace(/\r\n/g, "\n").matchAll(/```case[ \t]*\n([\s\S]*?)```/g)) {
    const [id, ...resten] = m[1].split("\n").map((l) => l.trim()).filter(Boolean);
    if (!id) continue;
    const del = resten.map((l) => /^del:\s*(\d+)$/.exec(l)).find(Boolean);
    ut.push(del ? { id, del: Number(del[1]) } : { id });
  }
  return ut;
}

const snuttinfoBuffer = lagBuffer<Omit<Snuttinfo, "id"> | undefined>((_fil, raa) => {
  try {
    const d = JSON.parse(raa) as { tittel?: unknown; varighet?: unknown };
    return {
      tittel: typeof d.tittel === "string" ? d.tittel : "",
      varighet: typeof d.varighet === "number" && Number.isFinite(d.varighet) ? d.varighet : 0,
    };
  } catch {
    return undefined;
  }
});

/** Tittel og varighet for en film. Finnes ikke filen (eller kan den ikke tolkes), får den `mangler: true`. */
export function snuttinfo(id: string): Snuttinfo {
  const info = SNUTT_ID.test(id) ? snuttinfoBuffer(path.join(snuttmappe(), `${id}.json`)) : undefined;
  if (!info) return { id, tittel: id, varighet: 0, mangler: true };
  return { id, tittel: info.tittel || id, varighet: info.varighet };
}

/**
 * Nivået i front matter, eller etter det faste nummeret i id-en når feltet mangler eller er ukjent (en reserve for eldre
 * moduler). Hvilket nivå en modul har, står i front matter. Rekkefølgen og navnet brukeren ser, står i spor.json.
 */
function tolkNiva(verdi: string | undefined, id: string): Niva {
  const funnet = NIVAER.find((n) => n.toLowerCase() === (verdi ?? "").trim().toLowerCase());
  if (funnet) return funnet;
  const nr = Number.parseInt(id, 10);
  return nr >= 10 ? "Avansert" : nr >= 6 ? "Viderekommen" : "Grunnleggende";
}

interface Modulfil {
  data: Record<string, string>;
  kropp: string;
  snutter: string[];
  caser: { id: string; del?: number }[];
}

const modulBuffer = lagBuffer<Modulfil>((_fil, raa) => {
  const { data, kropp } = tolkFrontmatter(raa);
  // CRLF blir LF, så grensesnittet finner øvelsen, quizen og filmene også i en Windows-klone uten .gitattributes.
  const tekst = kropp.replace(/\r\n/g, "\n");
  return { data, kropp: tekst, snutter: snuttIder(tekst), caser: caseIder(tekst) };
});

function modulfiler(): string[] {
  try {
    return fs
      .readdirSync(stier.kurs)
      .filter((f) => f.endsWith(".md") && MODUL_ID.test(f.slice(0, -3)))
      .sort();
  } catch {
    return [];
  }
}

function lagModul(fil: string, m: Modulfil, sporfil: Sporfil): Kursmodul {
  const id = fil.replace(/\.md$/, "");
  const { data } = m;
  const tittel = data.tittel || id;
  return {
    id,
    tittel,
    korttittel: data.korttittel || tittel,
    varighet: Number.parseInt(data.varighet ?? "", 10) || 5,
    niva: tolkNiva(data.niva, id),
    mal: data.mal || "",
    omfattende: /^(ja|true)$/i.test(data.omfattende ?? ""),
    spor: sporfil.spor.filter((s) => s.moduler.includes(id)).map((s) => s.id),
    snutter: m.snutter.map(snuttinfo),
    caser: m.caser.map((c) => ({ ...c })),
  };
}

/** Alle modulene i kurs/, sortert etter filnavn. Id-en er filnavnet uten .md. */
export function listKurs(): Kursmodul[] {
  const sporfil = lesSporfil();
  const ut: Kursmodul[] = [];
  for (const f of modulfiler()) {
    const m = modulBuffer(path.join(stier.kurs, f));
    if (m) ut.push(lagModul(f, m, sporfil));
  }
  return ut;
}

export function lesKursmodul(id: string): { modul: Kursmodul; innhold: string } | undefined {
  if (!MODUL_ID.test(id)) return undefined;
  const fil = `${id}.md`;
  const m = modulBuffer(path.join(stier.kurs, fil));
  if (!m) return undefined;
  return { modul: lagModul(fil, m, lesSporfil()), innhold: m.kropp };
}

/** Sporene med samlet tid og antall filmer. Moduler som mangler, teller ikke. */
export function listKursspor(moduler: Kursmodul[] = listKurs()): Kursspor[] {
  const etterId = new Map(moduler.map((m) => [m.id, m]));
  return lesSporfil().spor.map((s) => {
    const egne = s.moduler.map((id) => etterId.get(id)).filter((m): m is Kursmodul => Boolean(m));
    return {
      id: s.id,
      tittel: s.tittel,
      linje: s.linje,
      laerer: s.laerer,
      moduler: s.moduler,
      ...(s.nivanavn ? { nivanavn: { ...s.nivanavn } } : {}),
      minutter: egne.reduce((sum, m) => sum + m.varighet, 0),
      filmer: egne.reduce((sum, m) => sum + m.snutter.length, 0),
    };
  });
}

/**
 * En snutt som rå JSON, slik den ligger på disk, med endringstid og størrelse til ETag. Ugyldig id, manglende fil eller
 * en fil over 256 kB gir undefined. Innholdet valideres ikke her, men i klienten og i testene.
 */
export function lesSnutt(id: string): { json: string; mtimeMs: number; storrelse: number } | undefined {
  if (!SNUTT_ID.test(id)) return undefined;
  const fil = path.join(snuttmappe(), `${id}.json`);
  try {
    const info = fs.statSync(fil);
    if (!info.isFile() || info.size > MAKS_SNUTT) return undefined;
    return { json: fs.readFileSync(fil, "utf8"), mtimeMs: info.mtimeMs, storrelse: info.size };
  } catch {
    return undefined;
  }
}

/* ----- Valgt spor og Lær-mappen (~/.leiv/kursvalg.json) ----- */

/** En case som er kopiert til Lær-mappen: versjonen i case.json da, og når. */
export interface Kopiertcase {
  versjon: number;
  kopiert: string;
}

/** Lær-mappen brukeren har valgt (src/kurscaser.ts), eller at brukeren har sagt «Ikke nå». */
export type Laermappevalg = { sti: string; opprettet: string; caser: Record<string, Kopiertcase> } | { avslatt: string };

/** Innholdet i kursvalg.json. Feltene leses forsiktig: fila kan være redigert for hånd. */
export interface Kursvalgfil {
  spor?: unknown;
  endret?: string;
  laermappe?: Laermappevalg;
  [annet: string]: unknown;
}

const gyldigSpor = (v: unknown): v is SporId => typeof v === "string" && lesSporfil().spor.some((s) => s.id === v);

/** Hele kursvalg.json. Mangler fila, eller er den ikke et objekt, er den tom. */
export function lesKursvalgfil(): Kursvalgfil {
  const f = lesJson<unknown>(stier.kursvalg, null);
  return f && typeof f === "object" && !Array.isArray(f) ? (f as Kursvalgfil) : {};
}

/**
 * Leser kursvalg.json, endrer den og skriver den. Valget av retning og Lær-mappen ligger i samme fil, så ingen av dem
 * skriver over hele fila. Blir den tom, slettes den.
 */
export function oppdaterKursvalgfil(endre: (f: Kursvalgfil) => void): Kursvalgfil {
  const f = lesKursvalgfil();
  endre(f);
  if (Object.keys(f).length === 0) fs.rmSync(stier.kursvalg, { force: true });
  else skrivJson(stier.kursvalg, f);
  return f;
}

/** Sporet brukeren har valgt, eller null (sporvalget vises). Mangler fila eller er verdien ukjent, er det null. */
export function lesKursvalg(): SporId | null {
  const v = lesKursvalgfil();
  return gyldigSpor(v.spor) ? v.spor : null;
}

/**
 * Plassen modulen har i en retning («Tilbake til modul 18»): i `spor` når den står der, ellers i den valgte retningen,
 * ellers i den første retningen den står i. Plassen er ikke nummeret i id-en: «09-adm-saksframlegg-og-tall» er nr. 18 i
 * administrasjon. Undefined når modulen ikke står i noen retning.
 */
export function modulplass(id: string, spor?: SporId | null): number | undefined {
  const alle = lesSporfil().spor;
  const valgt = lesKursvalg();
  const s = [spor, valgt].map((x) => alle.find((a) => a.id === x && a.moduler.includes(id))).find(Boolean) ?? alle.find((a) => a.moduler.includes(id));
  return s ? s.moduler.indexOf(id) + 1 : undefined;
}

/**
 * Lagrer valget. null nullstiller, så sporvalget vises igjen. Et ukjent spor gir en feil. Lær-mappen i samme fil blir
 * stående.
 */
export function lagreKursvalg(spor: unknown): SporId | null {
  if (spor !== null && !gyldigSpor(spor)) throw new Error("Ukjent retning.");
  oppdaterKursvalgfil((f) => {
    if (spor === null) {
      delete f.spor;
      delete f.endret;
    } else {
      f.spor = spor;
      f.endret = new Date().toISOString();
    }
  });
  return spor;
}

/* ----- Fremdrift ----- */

const tid = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/**
 * Flytter fremdrift fra versjon 1 over til de nye modulene (spor.json `tidligere`). For hver gammel id som er fullført,
 * og der den nye mangler, legges den nye til med samme `fullfort` og uten poeng (quizen er ny). Er flere gamle id-er
 * mappet til samme nye, brukes den eldste datoen. De gamle nøklene beholdes. Gir true når noe ble lagt til.
 */
export function migrerKursfremdrift(f: Kursfremdrift, tidligere: Record<string, string>): boolean {
  const nye = new Map<string, string>();
  for (const [gammel, ny] of Object.entries(tidligere)) {
    const fullfort = f[gammel]?.fullfort;
    if (typeof fullfort !== "string" || !fullfort || f[ny]) continue;
    const forrige = nye.get(ny);
    if (forrige === undefined || tid(fullfort) < tid(forrige)) nye.set(ny, fullfort);
  }
  for (const [ny, fullfort] of nye) f[ny] = { fullfort };
  return nye.size > 0;
}

/** Fremdriften, med fremdrift fra versjon 1 flyttet over. Fila skrives bare når noe er endret. */
export function lesKursfremdrift(): Kursfremdrift {
  const f = lesJson<Kursfremdrift>(stier.kursfremdrift, {});
  const gyldig = f && typeof f === "object" && !Array.isArray(f) ? f : {};
  if (migrerKursfremdrift(gyldig, lesSporfil().tidligere)) skrivJson(stier.kursfremdrift, gyldig);
  return gyldig;
}

/** Alt Lær-siden trenger i ett svar (GET /api/kurs). */
export function kursoversikt(): Kursoversikt {
  const moduler = listKurs();
  return { spor: listKursspor(moduler), moduler, fremdrift: lesKursfremdrift(), valgtSpor: lesKursvalg() };
}

/**
 * Merker en kursmodul som fullført. `fullfort` er første gang modulen ble fullført, og det beste resultatet beholdes:
 * et lavere resultat (andel riktige) skriver ikke over et høyere, og en fullføring uten quiz sletter ikke poengene.
 */
export function merkKursFullfort(id: string, poeng?: unknown, av?: unknown): Kursfremdrift {
  const f = lesKursfremdrift();
  const forrige = f[id];
  const ny = gyldigResultat(poeng, av);
  const gammel = forrige ? gyldigResultat(forrige.poeng, forrige.av) : undefined;
  const beste = !ny ? gammel : !gammel || ny.poeng / ny.av > gammel.poeng / gammel.av ? ny : gammel;
  f[id] = { fullfort: forrige?.fullfort ?? new Date().toISOString(), ...(beste ?? {}) };
  skrivJson(stier.kursfremdrift, f);
  return f;
}

/** Et quizresultat er gyldig når «av» er et positivt heltall og «poeng» et heltall fra 0 til «av». */
function gyldigResultat(poeng: unknown, av: unknown): { poeng: number; av: number } | undefined {
  if (typeof poeng !== "number" || typeof av !== "number" || !Number.isInteger(poeng) || !Number.isInteger(av)) return undefined;
  return av > 0 && poeng >= 0 && poeng <= av ? { poeng, av } : undefined;
}
