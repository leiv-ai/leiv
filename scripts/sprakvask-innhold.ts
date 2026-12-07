/**
 * Språkvask av innhold med NB Borealis: npm run sprakvask -- <valg>
 *
 * Alt brukerrettet innhold (kurs, filmer, ferdigheter, dokumentasjon og tekster i grensesnittet) skal språkvaskes før det
 * publiseres. Arbeidsflyten står i CONTRIBUTING.md («Språkvask av innhold»):
 *
 *   1. --forslag [filer…]       Borealis foreslår, til ut/sprakvask/forslag.json og rapport.md
 *   2. Redaktøren fyller inn «beslutning» per tekst i forslag.json
 *   3. --registrer <forslag>    beslutningene føres i sprakvask.json (med --skriv-inn også inn i filene)
 *   4. --sjekk [filer…]         lister tekster som mangler i loggen (porten: test/kurs-sprakvask.test.ts)
 *
 * --rydd fjerner poster for tekster som ikke lenger står i noen fil (se scripts/sprakvask/rydd.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { borealisStatus, sprakvask, vaskeprompt } from "../src/borealis.ts";
import { DATAMAPPE } from "../src/stier.ts";
import { lesLogg, mangelTekst, mangler, registrer, skrivLogg, type Forslagsfil, type Forslagspost } from "./sprakvask/logg.ts";
import { lesGrunnlag, rydd } from "./sprakvask/rydd.ts";
import { erTekstkilde, skrivInn } from "./sprakvask/skriv-inn.ts";
import { casefiler, feltlisteTekst, gjettMal, kursfiler, relativ, uttrekkFiler, type Malform, type Segment, type Uttrekk } from "./sprakvask/uttrekk.ts";
import { Vaskefeil, formaterTid, lagForslag, rapport, type Vaskefunksjon } from "./sprakvask/vask.ts";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const HJELP = `Språkvask av innhold med NB Borealis

Bruk: npm run sprakvask -- <valg>

  --forslag [filer…]        Lag forslag for tekster som ikke er vasket (standard: hele kurs/).
                            Skriver ut/sprakvask/forslag.json og ut/sprakvask/rapport.md.
  --registrer <forslag>     Før redaktørens beslutninger inn i sprakvask.json.
    --skriv-inn             … og skriv sluttteksten inn i filene.
  --sjekk [filer…]          List tekster som mangler i sprakvask.json. Avslutter med kode 1 hvis noen mangler.
  --rydd                    Fjern poster i sprakvask.json for tekster som ikke lenger står i kurset, i markdown eller i koden.
    --prov                  … men bare vis hva som ville blitt fjernet.
  --tekst "<tekst>"         Vask en tekst (README, tekster i grensesnittet). Logges med --kilde <navn>.
  --fil <markdown>          Ta med en markdownfil (kan gjentas).
  --felt                    Vis hvilke felt i filmene som er med i språkvasken.

  --kort <n>                Bare tekster med minst n ord.
  --maks <n>                Høyst n tekster i denne kjøringen.
  --samle <n>               Høyst n korte tekster fra samme fil per forespørsel (standard 8, 1 = av).
  --buffer <mappe>          Buffer for svar (standard ${path.join(DATAMAPPE, "sprakvask-buffer")}).
  --ut <fil>                Forslagsfila (standard ut/sprakvask/forslag.json). Rapporten legges ved siden av.
  --logg <fil>              Loggen (standard sprakvask.json i rotmappen).
  --mal bokmål|nynorsk      Målform for alle tekstene (ellers gjettes den per tekst).
  --hoppet                  Med --sjekk: vis også tekstene uttrekket hopper over, og hvorfor.
`;

interface Valg {
  modus?: "forslag" | "registrer" | "sjekk" | "rydd" | "felt" | "hjelp";
  filer: string[];
  registrer?: string;
  skrivInn: boolean;
  prov: boolean;
  tekst?: string;
  kilde?: string;
  kort?: number;
  maks?: number;
  samle?: number;
  buffer: string;
  ut: string;
  logg: string;
  mal?: Malform;
  hoppet: boolean;
}

class Brukerfeil extends Error {}

function tolk(argv: string[]): Valg {
  const v: Valg = {
    filer: [],
    skrivInn: false,
    prov: false,
    buffer: path.join(DATAMAPPE, "sprakvask-buffer"),
    ut: path.join(ROT, "ut", "sprakvask", "forslag.json"),
    logg: path.join(ROT, "sprakvask.json"),
    hoppet: false,
  };
  const neste = (i: number, navn: string) => {
    const x = argv[i + 1];
    if (x === undefined || x.startsWith("--")) throw new Brukerfeil(`${navn} trenger en verdi.`);
    return x;
  };
  const tall = (i: number, navn: string) => {
    const n = Number(neste(i, navn));
    if (!Number.isInteger(n) || n < 0) throw new Brukerfeil(`${navn} må være et heltall.`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    switch (a) {
      case "--forslag":
        v.modus = "forslag";
        break;
      case "--sjekk":
        v.modus = "sjekk";
        break;
      case "--felt":
        v.modus = "felt";
        break;
      case "--rydd":
        v.modus = "rydd";
        break;
      case "--prov":
        v.prov = true;
        break;
      case "--hjelp":
      case "-h":
        v.modus = "hjelp";
        break;
      case "--registrer":
        v.modus = "registrer";
        v.registrer = neste(i++, a);
        break;
      case "--skriv-inn":
        v.skrivInn = true;
        break;
      case "--tekst":
        v.tekst = neste(i++, a);
        break;
      case "--kilde":
        v.kilde = neste(i++, a);
        break;
      case "--fil":
        v.filer.push(neste(i++, a));
        break;
      case "--kort":
        v.kort = tall(i++, a);
        break;
      case "--maks":
        v.maks = tall(i++, a);
        break;
      case "--samle":
        v.samle = tall(i++, a);
        break;
      case "--buffer":
        v.buffer = path.resolve(neste(i++, a));
        break;
      case "--ut":
        v.ut = path.resolve(neste(i++, a));
        break;
      case "--logg":
        v.logg = path.resolve(neste(i++, a));
        break;
      case "--mal": {
        const m = neste(i++, a).toLowerCase();
        if (m !== "bokmål" && m !== "bokmal" && m !== "nynorsk") throw new Brukerfeil("--mal må være bokmål eller nynorsk.");
        v.mal = m === "nynorsk" ? "nynorsk" : "bokmål";
        break;
      }
      case "--hoppet":
        v.hoppet = true;
        break;
      default:
        if (a.startsWith("--")) throw new Brukerfeil(`Ukjent valg: ${a}`);
        v.filer.push(a);
    }
  }
  if (!v.modus) v.modus = v.tekst || v.filer.length ? "forslag" : "hjelp";
  return v;
}

/** Filene fra kommandolinjen, eller hele kurset. */
function filer(v: Valg): string[] {
  if (!v.filer.length) return v.tekst ? [] : kursfiler(ROT);
  const ut: string[] = [];
  const mappe = (abs: string): string[] =>
    fs
      .readdirSync(abs, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .flatMap((d) => (d.isDirectory() ? mappe(path.join(abs, d.name)) : /\.(md|json)$/.test(d.name) && !d.name.endsWith(".schema.json") ? [path.join(abs, d.name)] : []));
  // En mappe i kurs/caser (eller hele kurs/caser): de samme filene som porten leser, ikke alle .md og .json. fasit.json og
  // dataene i casene er ikke tekst, og .txt-filene i casene skal være med.
  const caser = path.join(ROT, "kurs", "caser");
  const iCaser = (abs: string) => abs === caser || abs.startsWith(caser + path.sep);
  for (const f of v.filer) {
    const abs = path.resolve(f);
    if (!fs.existsSync(abs)) throw new Brukerfeil(`Fant ikke ${f}.`);
    if (abs === path.join(ROT, "kurs")) ut.push(...kursfiler(ROT));
    else if (fs.statSync(abs).isDirectory() && iCaser(abs)) {
      const prefiks = relativ(ROT, abs) + "/";
      ut.push(...casefiler(ROT).filter((x) => x.startsWith(prefiks)));
    } else if (fs.statSync(abs).isDirectory()) ut.push(...mappe(abs).map((x) => relativ(ROT, x)));
    else ut.push(relativ(ROT, abs));
  }
  return [...new Set(ut)];
}

function uttrekk(v: Valg): Uttrekk {
  const logg = lesLogg(v.logg);
  const u = uttrekkFiler(ROT, filer(v), { overstyr: logg.overstyr, mal: v.mal });
  if (v.tekst) {
    const fil = `tekst:${v.kilde ?? "tekst"}`;
    const tekst = v.tekst.trim();
    const seg: Segment = {
      id: `${fil}:tekst`,
      fil,
      sted: "tekst",
      tekst,
      mal: v.mal ?? gjettMal(tekst),
      ...(v.mal ? { malSatt: true } : {}),
      plass: { type: "md", fra: 0, raa: tekst },
    };
    u.segmenter.push(seg);
  }
  return u;
}

const skriv = (t = "") => process.stdout.write(`${t}\n`);
/** Stien slik brukeren kan bruke den: relativ når fila ligger under arbeidsmappen, ellers hel. */
const vist = (fil: string) => relativ(process.cwd(), fil);
const status = (t: string) => process.stderr.write(`${t}\n`);

/* ---------- --forslag ---------- */

async function forslag(v: Valg): Promise<number> {
  const logg = lesLogg(v.logg);
  const u = uttrekk(v);
  for (const x of u.ukjente) status(`Advarsel: ${x.fil} ${x.sted}: ${x.grunn}. Teksten er ikke med.`);

  const sisteModell = path.join(v.buffer, "siste-modell.txt");
  const s = await borealisStatus();
  let modell = s.modell;
  if (!s.ollama || !s.installert || !modell) {
    modell = fs.existsSync(sisteModell) ? fs.readFileSync(sisteModell, "utf8").trim() : undefined;
    if (!modell) {
      status(s.ollama ? "NB Borealis er ikke lastet ned. Last den ned under Innstillinger, eller med «ollama pull»." : "Ollama kjører ikke. Start Ollama og prøv igjen.");
      return 2;
    }
    status(`${s.ollama ? "NB Borealis er ikke tilgjengelig" : "Ollama kjører ikke"}. Bruker bare svar fra bufferen (${modell}).`);
  } else {
    fs.mkdirSync(v.buffer, { recursive: true });
    fs.writeFileSync(sisteModell, modell);
  }

  const vask: Vaskefunksjon = (tekst, valg) => sprakvask(tekst, valg);
  let tidligere: Forslagsfil | undefined;
  try {
    tidligere = JSON.parse(fs.readFileSync(v.ut, "utf8")) as Forslagsfil;
  } catch {
    tidligere = undefined;
  }
  fs.mkdirSync(path.dirname(v.ut), { recursive: true });
  // forslag.json → rapport.md ved siden av. Andre navn: samme navn med .md.
  const rapportfil = path.basename(v.ut) === "forslag.json" ? path.join(path.dirname(v.ut), "rapport.md") : v.ut.replace(/(\.json)?$/, ".md");
  const lagre = (f: Forslagsfil) => {
    fs.writeFileSync(v.ut, `${JSON.stringify(f, null, 2)}\n`);
    fs.writeFileSync(rapportfil, rapport(f));
  };
  const start = Date.now();
  let f: Forslagsfil;
  try {
    f = await lagForslag(u.segmenter, {
      vask,
      modell,
      logg,
      buffer: v.buffer,
      instruks: (mal) => vaskeprompt(mal, "klarspråk"),
      kort: v.kort,
      maks: v.maks,
      samle: v.samle,
      tidligere,
      lagre,
      fremdrift: ({ n, av, post, msIgjen }) => {
        const tid = post.ms ? `${(post.ms / 1000).toFixed(1).replace(".", ",")} s${post.samlet ? " (samlet)" : ""}` : "fra bufferen";
        const igjen = msIgjen === undefined ? "" : ` · ca. ${formaterTid(msIgjen)} igjen`;
        status(`Segment ${n} av ${av} · ${post.fil} ${post.steder[0]!.sted} · ${tid}${post.endret ? " · endret" : ""}${igjen}`);
      },
    });
  } catch (e) {
    if (e instanceof Vaskefeil) {
      status(`Språkvasken stoppet: ${e.message}`);
      status(`Det som er ferdig, ligger i ${vist(v.ut)} og i bufferen. Kjør samme kommando igjen for å fortsette.`);
      return 2;
    }
    throw e;
  }
  lagre(f);
  const endret = f.poster.filter((p) => p.endret);
  if (!f.poster.length) {
    skriv("Alt er allerede vasket. Ingenting å foreslå.");
    return 0;
  }
  if (v.tekst && f.poster.length === 1) visPost(f.poster[0]!);
  skriv(
    `${f.poster.length} ${f.poster.length === 1 ? "tekst" : "tekster"} på ${formaterTid(Date.now() - start)}: ${endret.length} endret av Borealis, ${f.poster.length - endret.length} uendret, ` +
      `${endret.filter((p) => p.advarsler.length).length} med advarsler.`,
  );
  skriv(`Forslag: ${vist(v.ut)}`);
  skriv(`Rapport: ${vist(rapportfil)}`);
  skriv("Fyll inn «beslutning» per tekst, og kjør så: npm run sprakvask -- --registrer <forslagsfila> --skriv-inn");
  return 0;
}

function visPost(p: Forslagspost) {
  skriv(`Original: ${p.original}`);
  skriv(`Borealis: ${p.borealis}`);
  if (p.endret) skriv(`Endringer: ${p.diff}`);
  for (const a of p.advarsler) skriv(`Kontroller: ${a}`);
  skriv();
}

/* ---------- --registrer ---------- */

function registrerKommando(v: Valg): number {
  const fil = path.resolve(v.registrer!);
  if (!fs.existsSync(fil)) throw new Brukerfeil(`Fant ikke ${v.registrer}.`);
  const f = JSON.parse(fs.readFileSync(fil, "utf8")) as Forslagsfil;
  const r = registrer(lesLogg(v.logg), f);
  for (const m of r.merknader) status(`Merk: ${m}`);
  for (const e of r.feil) status(`Feil: ${e}`);
  const registrert = r.slutt.length;
  if (registrert) skrivLogg(v.logg, r.logg);
  const t = r.telling;
  skriv(
    `Registrert ${registrert}: ${t.godtatt} godtatt, ${t.delvis} delvis, ${t.avvist} avvist, ${t.uendret} uendret` +
      `${t.kontrollert ? `, ${t.kontrollert} kontrollert i andre vask` : ""}. ${t.uten} uten beslutning, ${r.feil.length} med feil.`,
  );
  if (registrert) skriv(`Logg: ${vist(v.logg)}`);
  if (v.skrivInn) {
    const inn = skrivInn(ROT, r.slutt, { overstyr: r.logg.overstyr });
    for (const e of inn.feil) status(`Feil: ${e}`);
    skriv(inn.filer.length ? `Skrevet inn ${inn.antall} endringer i ${inn.filer.join(", ")}.` : "Ingen filer å endre.");
    for (const { post, tekst } of r.slutt) if (post.steder.some((s) => erTekstkilde(s.fil)) && tekst !== post.original) skriv(`Sluttekst for ${post.fil}: ${tekst}`);
    if (inn.feil.length) return 1;
  } else if (r.slutt.some(({ post, tekst }) => tekst !== post.original)) {
    skriv("Husk å legge sluttteksten inn i filene (--skriv-inn), ellers stopper porten.");
  }
  if (t.delvis) skriv(`${t.delvis} tekster ble delvis godtatt. Kjør --forslag igjen for å vaske sluttteksten én gang til.`);
  return r.feil.length ? 1 : 0;
}

/* ---------- --sjekk ---------- */

function sjekk(v: Valg): number {
  const u = uttrekk(v);
  const logg = lesLogg(v.logg);
  const mangel = mangler(u.segmenter, logg);
  for (const x of u.ukjente) status(`Advarsel: ${x.fil} ${x.sted}: ${x.grunn}. Teksten er ikke med i språkvasken.`);
  if (v.hoppet) {
    skriv(`Hoppet over (${u.hoppet.length}):`);
    for (const h of u.hoppet) skriv(`  ${h.fil} ${h.sted}: ${h.grunn}: ${h.tekst.replace(/\s+/g, " ").slice(0, 70)}`);
    skriv();
  }
  skriv(mangelTekst(mangel, u.segmenter.length));
  return mangel.length ? 1 : 0;
}

/* ---------- --rydd ---------- */

function ryddKommando(v: Valg): number {
  const r = rydd(lesLogg(v.logg), lesGrunnlag(ROT), (f) => fs.existsSync(path.join(ROT, f)));
  const perKilde = new Map<string, number>();
  for (const [, p] of r.fjernet) {
    const k = p.kilde.startsWith("tekst") ? "tekst (--tekst)" : p.kilde.startsWith("kurs/caser/") ? "kurs/caser/" : p.kilde;
    perKilde.set(k, (perKilde.get(k) ?? 0) + 1);
  }
  const iAlt = r.fjernet.length + Object.keys(r.logg.poster).length;
  skriv(`${r.fjernet.length} av ${iAlt} poster gjelder tekster som ikke lenger finnes${v.prov ? " (prøvekjøring, ingenting er endret)" : ""}.`);
  for (const [k, n] of [...perKilde].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) skriv(`  ${k}: ${n}`);
  // Postene fra --tekst er vurdert etter forslaget (se rydd.ts), så de vises for kontroll.
  const tekst = r.fjernet.filter(([, p]) => p.kilde.startsWith("tekst"));
  if (tekst.length) {
    skriv();
    skriv("Fra --tekst (kontroller at de ikke lenger står i koden):");
    for (const [h, p] of tekst) skriv(`  ${h} ${p.kilde}: «${(p.forslag ?? "").replace(/\s+/g, " ").slice(0, 80)}»`);
  }
  if (r.overstyring.length) skriv(`Overstyringer uten tekst eller fil: ${r.overstyring.join(", ")}`);
  if (!v.prov && (r.fjernet.length || r.overstyring.length)) {
    skrivLogg(v.logg, r.logg);
    skriv(`Logg: ${vist(v.logg)}`);
  }
  return 0;
}

/* ---------- Start ---------- */

async function hoved(argv: string[]): Promise<number> {
  const v = tolk(argv);
  switch (v.modus) {
    case "hjelp":
      skriv(HJELP);
      return 0;
    case "felt":
      skriv(feltlisteTekst());
      return 0;
    case "registrer":
      return registrerKommando(v);
    case "sjekk":
      return sjekk(v);
    case "rydd":
      return ryddKommando(v);
    default:
      return forslag(v);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  hoved(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (e: unknown) => {
      status(e instanceof Brukerfeil ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e));
      if (e instanceof Brukerfeil) status("Se npm run sprakvask -- --hjelp");
      process.exit(2);
    },
  );
}
