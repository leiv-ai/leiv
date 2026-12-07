/**
 * Forhåndsvisninger av presentasjoner, dokumenter og PDF-er. Felles for
 * panelet, samtalen og agentverktøyet `forhandsvis_fil`, så alle ser de samme bildene.
 *
 * - Office-filer gjøres om til PDF med LibreOffice (konvertering.ts). En PDF brukes som den er.
 * - Sidene blir PNG i en egen prosess (rastrer.ts). 1280 px brede bilder og 240 px brede miniatyrer.
 * - Alt havner i hurtigbufferen etter innholdet, så samme fil igjen gir svar straks, og en endret fil gir en ny jobb.
 * - Ingenting åpner et program med vindu. Keynote, Pages og PowerPoint brukes aldri.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lesDokument } from "../agent/dokumenter.js";
import { kommandomiljo } from "../agenter/miljo.js";
import { hentDisposisjon } from "./disposisjon.js";
import { OFFICE_DOKUMENTER, OFFICE_LYSBILDER, endelse } from "./filtyper.js";
import {
  Ko,
  Kofeil,
  MAKS_INN,
  buffermappe,
  buffernokkel,
  erPdf,
  finnSoffice,
  konverterTilPdf,
  merkBrukt,
  ryddBuffer,
  stoppAlleProsesser,
} from "./konvertering.js";
import { MAKS_SIDER, glemRastrering, rastrer, rastreringVirker, telSider } from "./rastrer.js";
import { Filtilgangsfeil, apneTrygt, utlop, type Apnetfil, type Signer } from "./tilgang.js";
import type { Disposisjon, Forhandsvisning, Forhandsvisningsfeil, Sidebilde } from "./typer.js";

const kjor = promisify(execFile);

/* ---------- Feil og valg ---------- */

export class Forhandsfeil extends Error {
  constructor(
    readonly kode: Forhandsvisningsfeil,
    melding: string,
  ) {
    super(melding);
    this.name = "Forhandsfeil";
  }
}

export const FORHANDSFEIL = {
  ingenKonverterer: "LibreOffice finnes ikke på maskinen.",
  forStor: "Filen er for stor til forhåndsvisning (over 100 MB).",
  ikkePdf: "Filen er ikke en gyldig PDF.",
} as const;

/** Hvilke sider som skal bli bilder: alle (høyst 100), ingen (bare PDF-en og antallet), eller en liste. */
export type Sidevalg = "alle" | "ingen" | number[];

/** Standard for `sider` etter filtypen, eller null når typen ikke kan forhåndsvises (415). */
export function standardSider(navn: string): "alle" | "ingen" | "1-7" | null {
  const e = endelse(navn);
  if (OFFICE_LYSBILDER.has(e)) return "alle";
  if (OFFICE_DOKUMENTER.has(e)) return "ingen";
  if (e === "pdf") return "1-7";
  return null;
}

/** Tolker «alle», «ingen», «1-7», «2,5» eller «1-3, 8». Gir null når teksten ikke kan tolkes. */
export function tolkSider(v: string): Sidevalg | null {
  const t = v.trim().toLowerCase();
  if (t === "alle") return "alle";
  if (t === "ingen") return "ingen";
  const ut: number[] = [];
  for (const del of t.split(/\s*,\s*/)) {
    const m = /^(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?$/.exec(del);
    if (!m) return null;
    const fra = Number(m[1]);
    const til = m[2] ? Number(m[2]) : fra;
    if (fra < 1 || til < fra) return null;
    for (let n = fra; n <= Math.min(til, fra + 10_000); n++) ut.push(n);
  }
  return ut.length ? [...new Set(ut)].sort((a, b) => a - b) : null;
}

/* ---------- Hurtigbufferen ---------- */

export interface Forhandsresultat {
  /** Mappen i hurtigbufferen (64 hex-tegn). */
  nokkel: string;
  kilde: "libreoffice" | "pdf";
  sider: number;
  /** Pikselmålene til bildene av de første 100 sidene. */
  maal: { bredde: number; hoyde: number }[];
  /** Sidene som har bilde og miniatyr. */
  laget: Set<number>;
}

interface Bufferinfo {
  antall: number;
  sider: { bredde: number; hoyde: number }[];
}

function lesBuffer(mappe: string, nokkel: string, kilde: "libreoffice" | "pdf"): Forhandsresultat | null {
  let info: Bufferinfo;
  try {
    info = JSON.parse(fs.readFileSync(path.join(mappe, "info.json"), "utf8")) as Bufferinfo;
    if (typeof info.antall !== "number" || !Array.isArray(info.sider) || !erPdf(path.join(mappe, "kilde.pdf"))) return null;
  } catch {
    return null;
  }
  const filer = new Set(fs.readdirSync(mappe));
  const laget = new Set<number>();
  for (let n = 1; n <= Math.min(info.antall, MAKS_SIDER); n++) if (filer.has(`s${n}.png`) && filer.has(`m${n}.png`)) laget.add(n);
  return { nokkel, kilde, sider: info.antall, maal: info.sider, laget };
}

/** Sidene i valget som skal ha bilde (høyst de 100 første). */
function onskede(valg: Sidevalg, antall: number): number[] {
  const grense = Math.min(antall, MAKS_SIDER);
  if (valg === "ingen") return [];
  if (valg === "alle") return Array.from({ length: grense }, (_, i) => i + 1);
  return valg.filter((n) => n <= grense);
}

const dekker = (r: Forhandsresultat, valg: Sidevalg, kanRastrere: boolean) => !kanRastrere || onskede(valg, r.sider).every((n) => r.laget.has(n));

/** Kopierer fra den åpnede filen og regner ut sha256 av innholdet samtidig. */
async function kopierMedHash(fd: number, til: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  const ut = await fs.promises.open(til, "wx", 0o600);
  const buf = Buffer.alloc(1024 * 1024);
  let pos = 0;
  try {
    for (;;) {
      const n = await new Promise<number>((ok, feil) => fs.read(fd, buf, 0, buf.length, pos, (e, antall) => (e ? feil(e) : ok(antall))));
      if (!n) break;
      hash.update(buf.subarray(0, n));
      await ut.write(buf, 0, n);
      pos += n;
      if (pos > MAKS_INN) throw new Forhandsfeil("for-stor", FORHANDSFEIL.forStor);
    }
  } finally {
    await ut.close();
  }
  return hash.digest("hex");
}

/* ---------- Køen og jobben ---------- */

let ko = new Ko();
/** Filer som er sett før: (dev, ino, størrelse, mtime, ctime) → nøkkel i hurtigbufferen. ctime kan ikke settes tilbake. */
const kjenteFiler = new Map<string, string>();
const stempel = (st: fs.Stats) => `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;

let ryddeTidtaker: NodeJS.Timeout | null = null;
/** Rydder hurtigbufferen litt etter en ny jobb (og ved oppstart). */
export function planleggRydding(forsinkelse = 2_000): void {
  if (ryddeTidtaker) return;
  ryddeTidtaker = setTimeout(() => {
    ryddeTidtaker = null;
    try {
      ryddBuffer();
    } catch {}
  }, forsinkelse);
  ryddeTidtaker.unref();
}

/**
 * Stopper køen og dreper prosessene som kjører (serveren stopper). Jobbene som venter, avvises. En ny kø tar over, så
 * `forhandsvis_fil` og en ny server i samme prosess (testene) fortsatt virker.
 */
export function stoppForhandsvisninger(): void {
  const gammel = ko;
  ko = new Ko();
  gammel.stopp();
  stoppAlleProsesser();
  glemRastrering();
  if (ryddeTidtaker) clearTimeout(ryddeTidtaker);
  ryddeTidtaker = null;
}

/** Antall jobber i kø nå (også den som kjører). */
export const jobberIKo = () => ko.lengde;

/**
 * Lager (eller henter fra hurtigbufferen) forhåndsvisningen av en åpnet fil. Lukker `apnet.fd`.
 * `fremdrift` får { ferdig, av } mens bildene lages. Kaster `Forhandsfeil`.
 */
export async function lagForhandsvisning(
  apnet: Apnetfil,
  navn: string,
  sider: Sidevalg,
  fremdrift?: (ferdig: number, av: number) => void,
): Promise<Forhandsresultat> {
  let jobbmappe: string | null = null;
  try {
    const e = endelse(navn);
    const kilde: "libreoffice" | "pdf" | null = e === "pdf" ? "pdf" : OFFICE_LYSBILDER.has(e) || OFFICE_DOKUMENTER.has(e) ? "libreoffice" : null;
    if (!kilde) throw new Forhandsfeil("kunne-ikke", "Denne filtypen kan ikke forhåndsvises.");
    if (apnet.st.size > MAKS_INN) throw new Forhandsfeil("for-stor", FORHANDSFEIL.forStor);
    const soffice = kilde === "libreoffice" ? finnSoffice() : null;
    if (kilde === "libreoffice" && !soffice) throw new Forhandsfeil("ingen-konverterer", FORHANDSFEIL.ingenKonverterer);
    const kanRastrere = await rastreringVirker();
    const buffer = buffermappe();
    fs.mkdirSync(buffer, { recursive: true, mode: 0o700 });

    const kjent = kjenteFiler.get(stempel(apnet.st));
    if (kjent) {
      const r = lesBuffer(path.join(buffer, kjent), kjent, kilde);
      if (r && dekker(r, sider, kanRastrere)) {
        merkBrukt(path.join(buffer, kjent));
        return r;
      }
    }

    jobbmappe = fs.mkdtempSync(path.join(buffer, "jobb-"));
    const kopi = path.join(jobbmappe, `inn.${e}`);
    const nokkel = buffernokkel(kilde, await kopierMedHash(apnet.fd, kopi));
    if (kjenteFiler.size > 500) kjenteFiler.clear();
    kjenteFiler.set(stempel(apnet.st), nokkel);
    const mappe = path.join(buffer, nokkel);
    const forhand = lesBuffer(mappe, nokkel, kilde);
    if (forhand && dekker(forhand, sider, kanRastrere)) {
      merkBrukt(mappe);
      return forhand;
    }

    const id = `${nokkel}:${typeof sider === "string" ? sider : sider.join(",")}`;
    const lytter = (d: unknown) => {
      const f = d as { ferdig: number; av: number };
      fremdrift?.(f.ferdig, f.av);
    };
    const resultat = await ko.kjor(
      id,
      async (melding) => {
        fs.mkdirSync(mappe, { recursive: true, mode: 0o700 });
        const kildepdf = path.join(mappe, "kilde.pdf");
        if (!erPdf(kildepdf)) {
          if (kilde === "libreoffice") {
            let pdf: string;
            try {
              pdf = await konverterTilPdf(kopi, soffice!, buffer);
            } catch (f) {
              throw new Forhandsfeil("kunne-ikke", `LibreOffice kunne ikke lage forhåndsvisningen: ${(f as Error).message}`);
            }
            fs.renameSync(pdf, kildepdf);
            fs.chmodSync(kildepdf, 0o600);
          } else {
            if (!erPdf(kopi)) throw new Forhandsfeil("kunne-ikke", FORHANDSFEIL.ikkePdf);
            fs.renameSync(kopi, kildepdf);
          }
        }
        const r = lesBuffer(mappe, nokkel, kilde);
        const mangler = r ? onskede(sider, r.sider).filter((n) => !r.laget.has(n)) : null;
        if (r && (!kanRastrere || !mangler!.length)) return r;
        const liste = kanRastrere ? (mangler ?? (sider === "alle" ? Array.from({ length: MAKS_SIDER }, (_, i) => i + 1) : onskede(sider, MAKS_SIDER))) : [];
        let ferdig = 0;
        let av = 0;
        let info: Awaited<ReturnType<typeof rastrer>>;
        try {
          info = await rastrer(kildepdf, mappe, liste, {
            // Antallet bilder er kjent når barnet har lest PDF-en: de ønskede sidene som finnes.
            info: (antall) => {
              av = liste.filter((n) => n <= antall).length;
              if (av) melding({ ferdig: 0, av });
            },
            side: () => melding({ ferdig: ++ferdig, av: Math.max(av, ferdig) }),
          });
        } catch (f) {
          // Uten pdf.js (eller med en PDF pdf.js ikke kan lese) finnes ingen bilder, men antallet sider kan telles.
          if (kanRastrere || r) throw new Forhandsfeil("kunne-ikke", `Kunne ikke lage bilder av sidene: ${(f as Error).message}`);
          info = { sider: telSider(kildepdf), maal: [] };
        }
        const innhold: Bufferinfo = { antall: info.sider, sider: info.maal };
        fs.writeFileSync(path.join(mappe, "info.json"), JSON.stringify(innhold), { mode: 0o600 });
        merkBrukt(mappe);
        planleggRydding();
        return lesBuffer(mappe, nokkel, kilde)!;
      },
      lytter,
    );
    return resultat;
  } catch (e) {
    if (e instanceof Kofeil) throw new Forhandsfeil("opptatt", e.message);
    if (e instanceof Forhandsfeil) throw e;
    throw new Forhandsfeil("kunne-ikke", ((e as Error).message ?? String(e)).split("\n")[0]!);
  } finally {
    try {
      fs.closeSync(apnet.fd);
    } catch {}
    if (jobbmappe) fs.rmSync(jobbmappe, { recursive: true, force: true });
  }
}

/** Forhåndsvisningen med signerte adresser til grensesnittet (Forhandsvisning i typer.ts). */
export function tilForhandsvisning(r: Forhandsresultat, navn: string, valg: { oktId: string; signer: Signer; k: string; naa?: number }): Forhandsvisning {
  const utloper = utlop(valg.naa);
  const adresse = (fil: string, visningsnavn: string) =>
    `/api/fil/${valg.signer.signer({ o: valg.oktId, b: r.nokkel, n: fil, u: utloper, k: valg.k })}/${encodeURIComponent(visningsnavn)}`;
  const stamme = path.basename(navn, path.extname(navn)) || "forhandsvisning";
  const bilder: (Sidebilde | null)[] = [];
  const miniatyrer: (Sidebilde | null)[] = [];
  for (let n = 1; n <= r.sider; n++) {
    const m = r.maal[n - 1];
    if (!r.laget.has(n) || !m) {
      bilder.push(null);
      miniatyrer.push(null);
      continue;
    }
    bilder.push({ url: adresse(`s${n}.png`, `${stamme}-${n}.png`), bredde: m.bredde, hoyde: m.hoyde });
    miniatyrer.push({
      url: adresse(`m${n}.png`, `${stamme}-${n}-liten.png`),
      bredde: Math.max(1, Math.round((m.bredde * 240) / 1280)),
      hoyde: Math.max(1, Math.round((m.hoyde * 240) / 1280)),
    });
  }
  const pdf = r.kilde === "libreoffice" ? adresse("kilde.pdf", `${stamme}.pdf`) : undefined;
  return {
    kilde: r.kilde,
    sider: r.sider,
    ...(pdf ? { pdf: { url: pdf, nedlasting: `${pdf}?last-ned=1` } } : {}),
    bilder,
    miniatyrer,
    utloper,
  };
}

/* ---------- Agentverktøyet forhandsvis_fil ---------- */

/** «1,4 MB», «230 kB», «812 B». */
export function formaterStorrelse(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} kB`;
  const mb = b / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(1).replace(".", ",") : Math.round(mb)} MB`;
}

/** Høyst så mange bilder per kall, og så mange som standard. */
export const MAKS_AGENTBILDER = 6;
export const STANDARD_AGENTBILDER = 4;

/** Sammenhengende sider som områder: [1, 2, 3, 8] gir «1–3» og «8» (med `strek` mellom første og siste). */
function omraadeliste(sider: number[], strek = "–"): string[] {
  const deler: string[] = [];
  for (let i = 0; i < sider.length; ) {
    let j = i;
    while (j + 1 < sider.length && sider[j + 1] === sider[j]! + 1) j++;
    deler.push(j > i ? `${sider[i]}${strek}${sider[j]}` : String(sider[i]));
    i = j + 1;
  }
  return deler;
}

/** «1–4», «2, 5» eller «1–3, 8». */
function omraader(sider: number[]): string {
  return omraadeliste(sider).join(", ");
}

/** «1–2 og 5» eller «1–2, 5 og 8–9» (i en setning). */
function omraaderOg(sider: number[]): string {
  const d = omraadeliste(sider);
  return d.length > 1 ? `${d.slice(0, -1).join(", ")} og ${d.at(-1)}` : (d[0] ?? "");
}

/** Sidene slik `lysbilder` skrives («1-2,5»), så agenten kan bruke teksten rett i neste kall. */
const sidevalg = (sider: number[]) => omraadeliste(sider, "-").join(",");

/**
 * Siste linje når bildene følger: hvilke lysbilder eller sider som ikke er vist (også de før dem agenten ba om), og hvordan
 * agenten ber om dem. Bare sider som kan få bilde (høyst MAKS_SIDER) regnes med.
 */
export function bildehint(vist: number[], sider: number, en: "lysbilde" | "side"): string {
  const sett = new Set(vist);
  const rest: number[] = [];
  for (let n = 1; n <= Math.min(sider, MAKS_SIDER); n++) if (!sett.has(n)) rest.push(n);
  const fulgte = `${vist.length === 1 ? "Bildet" : "Bilder"} av ${en} ${omraader(vist)} følger.`;
  if (!rest.length) return fulgte;
  const ikkeVist = `${en === "lysbilde" ? "Lysbilde" : "Side"} ${omraaderOg(rest)} er ikke vist.`;
  if (rest.length <= MAKS_AGENTBILDER) return `${fulgte} ${ikkeVist} Be om dem med lysbilder="${sidevalg(rest)}".`;
  // Mange igjen: de neste etter det agenten ba om, ellers de første som ikke er vist.
  const siste = Math.max(...vist);
  const etter = rest.filter((n) => n > siste);
  const forslag = (etter.length ? etter : rest).slice(0, STANDARD_AGENTBILDER);
  return `${fulgte} ${ikkeVist} Be om høyst ${MAKS_AGENTBILDER} om gangen, for eksempel lysbilder="${sidevalg(forslag)}".`;
}

/** Høyst så mange lysbilder eller sider i teksten. */
const MAKS_TEKSTDELER = 30;
const MAKS_TEGN_PER_SIDE = 1500;

export interface Agentforhandsvisning {
  tekst: string;
  bilder: { data: string; mime: "image/png" | "image/jpeg" }[];
}

const kort = (t: string, maks: number) => (t.length > maks ? `${t.slice(0, maks).trimEnd()} …` : t);

/**
 * Teksten i et dokument fra lesDokument, uten XML-deklarasjonen og med én linje per avsnitt. Mellomrom før et linjeskift og
 * alt mellomrom etter det blir ett linjeskift. Uttrykkene går i lineær tid, også for lange rekker av mellomrom.
 */
export const dokumenttekst = (t: string) =>
  t
    .replace(/<\?xml[^<>]*\?>/g, "")
    .replace(/\s+/g, (rom) => {
      const nl = rom.indexOf("\n");
      if (nl < 0) return rom;
      let start = nl;
      while (start > 0 && rom[start - 1] === " ") start--;
      return `${rom.slice(0, start)}\n`;
    })
    .trim();

/**
 * Teksten på sidene i en PDF med pdftotext (én del per side), eller null når pdftotext mangler. pdftotext leser dokumenter
 * fra andre og får derfor ikke nøklene Leiv forvalter (`kommandomiljo`).
 */
async function sidetekster(pdf: string): Promise<string[] | null> {
  try {
    const { stdout } = await kjor("pdftotext", ["-layout", "-enc", "UTF-8", pdf, "-"], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 60_000,
      windowsHide: true,
      env: kommandomiljo(),
    });
    const sider = stdout.split("\f");
    if (sider.length > 1 && !sider.at(-1)!.trim()) sider.pop();
    return sider.map((s) => s.replace(/[ \t]+/g, " ").replace(/ *\n\s*/g, "\n").trim());
  } catch {
    return null;
  }
}

/**
 * Forhåndsvisning for agenten: antall lysbilder eller sider, tittel, tekst og talenotater, og bilder av lysbildene når
 * LibreOffice (eller en PDF) og rastrering finnes. `medBilder: false` i Leivs egen løkke, der modellen ikke kan
 * ta imot bilder. Kaster en norsk feil som agenten kan lese.
 */
export async function forhandsvisForAgent(arbeidsmappe: string, sti: string, lysbilder?: string, valg: { medBilder?: boolean } = {}): Promise<Agentforhandsvisning> {
  const medBilder = valg.medBilder !== false;
  const navn = path.basename(sti.replace(/[\\/]+$/, ""));
  const e = endelse(navn);
  const erLysbilder = OFFICE_LYSBILDER.has(e);
  if (!erLysbilder && !OFFICE_DOKUMENTER.has(e) && e !== "pdf") {
    throw new Error(`forhandsvis_fil viser bare presentasjoner, dokumenter og PDF-er (pptx, ppt, odp, docx, doc, odt, rtf og pdf). «${navn}» kan leses som tekst i stedet.`);
  }
  let onsket: number[] = [];
  if (lysbilder !== undefined && lysbilder.trim()) {
    const t = tolkSider(lysbilder);
    if (!t || typeof t === "string") throw new Error(`Forstår ikke lysbilder="${lysbilder}". Skriv for eksempel «1-4» eller «2,5».`);
    onsket = t.slice(0, MAKS_AGENTBILDER);
  } else onsket = Array.from({ length: STANDARD_AGENTBILDER }, (_, i) => i + 1);

  let apnet: Apnetfil;
  try {
    apnet = apneTrygt(arbeidsmappe, sti);
  } catch (f) {
    if (f instanceof Filtilgangsfeil) {
      if (f.kode === "finnes-ikke") throw new Error(`Filen «${sti}» finnes ikke.`);
      if (f.kode === "sperret") throw new Error(`Leiv viser ikke «${navn}».`);
      if (f.kode === "ikke-fil") throw new Error(`«${sti}» er ikke en fil.`);
      if (f.kode === "hardlenke") throw new Error(`Filen «${sti}» har flere navn på disken (hardlenke), så Leiv viser den ikke.`);
      throw new Error(`Stien «${sti}» ligger utenfor arbeidsmappen.`);
    }
    throw f;
  }
  const storrelse = apnet.st.size;
  const ekte = apnet.ekte;
  if (storrelse > MAKS_INN) {
    fs.closeSync(apnet.fd);
    throw new Error(`«${navn}» er for stor til forhåndsvisning (${formaterStorrelse(storrelse)}).`);
  }

  // Disposisjonen leses fra filen før den gis videre (pptx). Andre presentasjonsformater har ingen disposisjon.
  let disposisjon: Disposisjon | null = null;
  if (e === "pptx") {
    try {
      const buf = Buffer.alloc(storrelse);
      fs.readSync(apnet.fd, buf, 0, storrelse, 0);
      disposisjon = await hentDisposisjon(buf);
    } catch {}
  }
  // Innholdet i et dokument leses også fra den åpne, kontrollerte filen før den gis videre (som i les_fil). Teksten trengs
  // når LibreOffice eller pdftotext mangler, og da skal ikke stien leses på nytt: den kan peke på en annen fil nå.
  let dokumentdata: Buffer | undefined;
  if (OFFICE_DOKUMENTER.has(e)) {
    try {
      const buf = Buffer.alloc(storrelse);
      let lest = 0;
      while (lest < storrelse) {
        const n = fs.readSync(apnet.fd, buf, lest, storrelse - lest, lest);
        if (n <= 0) break;
        lest += n;
      }
      dokumentdata = buf.subarray(0, lest);
    } catch {}
  }
  const dokumentinnhold = async () => (dokumentdata ? dokumenttekst(await lesDokument(ekte, dokumentdata).catch(() => "")) : "");

  const ord = erLysbilder ? { en: "lysbilde", flere: "lysbilder" } : { en: "side", flere: "sider" };
  let resultat: Forhandsresultat | null = null;
  let utenLibreoffice = false;
  try {
    resultat = await lagForhandsvisning(apnet, navn, medBilder ? onsket : "ingen");
  } catch (f) {
    if (f instanceof Forhandsfeil && f.kode === "ingen-konverterer") utenLibreoffice = true;
    else if (f instanceof Forhandsfeil) throw new Error(`Kunne ikke forhåndsvise «${navn}»: ${f.message}`);
    else throw f;
  }
  const kanRastrere = await rastreringVirker();

  // Teksten per lysbilde eller side.
  const deler: string[] = [];
  const antall = resultat?.sider ?? disposisjon?.lysbilder.length ?? 0;
  /** Antallet lysbilder eller sider teksten finnes for (disposisjonen kan ha skjulte lysbilder som ikke er i PDF-en). */
  let medTekst = 0;
  if (disposisjon) {
    medTekst = disposisjon.lysbilder.length;
    for (const l of disposisjon.lysbilder.slice(0, MAKS_TEKSTDELER)) {
      const linjer = [`Lysbilde ${l.nr}: ${l.tittel || "(uten tittel)"}`, ...l.punkter.map((p) => `- ${p}`)];
      if (l.notater) linjer.push(`Notater: ${l.notater.replace(/\n+/g, " ")}`);
      deler.push(linjer.join("\n"));
    }
  } else if (resultat) {
    const tekster = await sidetekster(path.join(buffermappe(), resultat.nokkel, "kilde.pdf"));
    if (tekster) {
      medTekst = tekster.length;
      tekster.slice(0, MAKS_TEKSTDELER).forEach((t, i) => deler.push(`${erLysbilder ? "Lysbilde" : "Side"} ${i + 1}:\n${t ? kort(t, MAKS_TEGN_PER_SIDE) : "(ingen tekst)"}`));
    } else if (e !== "pdf") {
      deler.push(`Tekst:\n${kort(await dokumentinnhold(), MAKS_TEGN_PER_SIDE * 4)}`);
    }
  } else if (e === "docx") {
    const tekst = await dokumentinnhold();
    if (tekst) deler.push(`Tekst:\n${kort(tekst, MAKS_TEGN_PER_SIDE * 4)}`);
  }
  if (medTekst > MAKS_TEKSTDELER) {
    const rest = medTekst - MAKS_TEKSTDELER;
    deler.push(`… og ${rest} ${rest === 1 ? ord.en : ord.flere} til.`);
  }

  const hode =
    antall > 0
      ? `${navn}: ${antall} ${antall === 1 ? ord.en : ord.flere}, ${formaterStorrelse(storrelse)}.${resultat?.kilde === "libreoffice" ? " Forhåndsvist med LibreOffice." : ""}`
      : `${navn}: ${formaterStorrelse(storrelse)}.`;

  // Bildene og siste linje.
  const bilder: Agentforhandsvisning["bilder"] = [];
  let slutt: string;
  if (utenLibreoffice) {
    slutt = erLysbilder
      ? "LibreOffice finnes ikke på maskinen, så Leiv kan ikke lage bilder av lysbildene. Brukeren ser lysbildene i Leiv. Ikke åpne Keynote, PowerPoint eller andre programmer for å se på filen."
      : "LibreOffice finnes ikke på maskinen, så Leiv kan ikke lage bilder av sidene. Brukeren ser dokumentet i Leiv. Ikke åpne Word, Pages eller andre programmer for å se på filen.";
  } else if (!medBilder) {
    slutt = "Bildene vises for brukeren i Leiv.";
  } else if (!kanRastrere || !resultat) {
    slutt = `Leiv kan ikke lage bilder av ${erLysbilder ? "lysbildene" : "sidene"} på denne maskinen. Brukeren ser filen i Leiv. Ikke åpne Keynote, PowerPoint, Word eller andre programmer for å se på filen.`;
  } else {
    const med = onsket.filter((n) => resultat!.laget.has(n));
    for (const n of med) {
      const data = fs.readFileSync(path.join(buffermappe(), resultat.nokkel, `s${n}.png`));
      bilder.push({ data: data.toString("base64"), mime: "image/png" });
    }
    if (!med.length) {
      slutt = `${erLysbilder ? "Lysbilde" : "Side"} ${omraader(onsket)} finnes ikke. Filen har ${antall} ${antall === 1 ? ord.en : ord.flere}.`;
    } else {
      slutt = bildehint(med, resultat.sider, erLysbilder ? "lysbilde" : "side");
    }
  }
  return { tekst: [hode, ...deler, slutt].join("\n\n"), bilder };
}
