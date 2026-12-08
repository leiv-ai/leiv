/**
 * Forslag fra NB Borealis for tekstbitene i kurset: beskyttelse, buffer, samling av korte tekster, kontroll og rapport.
 * Selve vasken er en parameter (`vask`), så testene kan bruke en falsk Borealis uten Ollama.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { kontrollerVask } from "../../src/borealis.ts";
import { FORSLAG_HJELP, erFerdig, venterPaKontroll, type Forslagsfil, type Forslagspost, type Logg } from "./logg.ts";
import { antallOrd, beskytt, blandetMal, forskyvPlassholdere, gjenopprett, hashTekst, malord, normaliser, utenBeskyttet, type Malform, type Segment } from "./uttrekk.ts";

export interface Vaskesvar {
  vasket: boolean;
  tekst: string;
  modell?: string;
  advarsler: string[];
  kode?: string;
  melding?: string;
}

/** Samme form som `sprakvask()` i src/borealis.ts. */
export type Vaskefunksjon = (tekst: string, valg: { mal: Malform; stil: "klarspråk" }) => Promise<Vaskesvar>;

export const STIL = "klarspråk" as const;

/** Kastes når Borealis ikke kan brukes (Ollama kjører ikke, modellen mangler). */
export class Vaskefeil extends Error {
  constructor(
    message: string,
    readonly kode?: string,
  ) {
    super(message);
  }
}

export interface Fremdrift {
  /** Antall tekster ferdig, og antall i alt. */
  n: number;
  av: number;
  post: Forslagspost;
  /** Anslått tid igjen, når noe er målt. */
  msIgjen?: number;
}

export interface Forslagsvalg {
  vask: Vaskefunksjon;
  modell: string;
  logg: Logg;
  /** Mappe for bufrede svar (utenfor repoet). Uten: ingen buffer. */
  buffer?: string;
  /** Instruksen Borealis får. Inngår i buffernøkkelen, så en ny instruks gir nye svar. */
  instruks?: (mal: Malform) => string;
  /** Bare tekster med minst så mange ord. */
  kort?: number;
  /** Høyst så mange tekster i denne kjøringen. */
  maks?: number;
  /** Høyst så mange korte tekster fra samme fil i én forespørsel (1 = ingen samling). */
  samle?: number;
  /** En tekst er kort (kan samles) når den har høyst så mange ord (standard 12) og ingen linjeskift. Lengre tekster mister
   *  lettere småord når de vaskes i en liste. */
  kortOrd?: number;
  /** Forrige forslagsfil: beslutninger som er fylt inn, beholdes når forslaget er det samme. */
  tidligere?: Forslagsfil;
  fremdrift?: (f: Fremdrift) => void;
  /** Kalles etter hver forespørsel med det som er ferdig, så en avbrutt kjøring ikke mister noe. */
  lagre?: (f: Forslagsfil) => void;
  /** Klokke (testene). */
  naa?: () => number;
}

interface Gruppe {
  hash: string;
  segmenter: Segment[];
  tekst: string;
  mal: Malform;
  runde: 1 | 2;
  beskyttet: { tekst: string; verdier: string[]; sitater: string[] };
  nokkel: string;
}

/* ---------- Buffer ---------- */

interface Bufret {
  svar: string;
  ms: number;
  samlet?: boolean;
  dato: string;
}

function buffernokkel(g: { mal: Malform; beskyttet: { tekst: string } }, modell: string, instruks?: (mal: Malform) => string): string {
  const prompt = instruks ? crypto.createHash("sha256").update(instruks(g.mal)).digest("hex").slice(0, 16) : "";
  return crypto.createHash("sha256").update(JSON.stringify([1, modell, g.mal, STIL, prompt, g.beskyttet.tekst])).digest("hex");
}

const bufferfil = (mappe: string, nokkel: string) => path.join(mappe, nokkel.slice(0, 2), `${nokkel}.json`);

function lesBuffer(mappe: string | undefined, nokkel: string): Bufret | undefined {
  if (!mappe) return undefined;
  try {
    return JSON.parse(fs.readFileSync(bufferfil(mappe, nokkel), "utf8")) as Bufret;
  } catch {
    return undefined;
  }
}

function skrivBuffer(mappe: string | undefined, nokkel: string, b: Bufret): void {
  if (!mappe) return;
  const fil = bufferfil(mappe, nokkel);
  fs.mkdirSync(path.dirname(fil), { recursive: true });
  fs.writeFileSync(`${fil}.tmp`, JSON.stringify(b));
  fs.renameSync(`${fil}.tmp`, fil);
}

/* ---------- Kontroll og diff ---------- */

/** Ord med stor forbokstav som ikke står først i en setning (navn, Leiv, Nav …). */
function egennavn(tekst: string): string[] {
  const ut: string[] = [];
  for (const m of tekst.matchAll(/[\p{L}][\p{L}\d-]*/gu)) {
    if (!/^\p{Lu}/u.test(m[0])) continue;
    const foran = tekst.slice(0, m.index).replace(/[\s*_`«»"'()[\]–-]+$/u, "");
    if (!foran || /[.!?:|]$/.test(foran)) continue;
    ut.push(m[0]);
  }
  return ut;
}

/** Paragrafer («§ 14», «§§ 16») og artikler («artikkel 22»), normalisert (uten mellomrom, små bokstaver). */
function paragrafer(tekst: string): string[] {
  return (tekst.match(/§+\s?\d+[a-z]?(?:\s?-\s?\d+[a-z]?)?(?![\d\p{L}])|\bartikkel\s+\d+(?!\d)/giu) ?? []).map((p) => p.replace(/\s+/g, "").toLowerCase());
}

/**
 * Feil som gjør et forslag utrygt (det kan ikke godtas som det er): en paragraf- eller artikkelhenvisning er endret eller
 * borte. Lovhenvisninger skal stå slik de er slått opp i Lovdata.
 */
export function paragrafFeil(original: string, forslag: string): string[] {
  const igjen = paragrafer(forslag);
  const feil: string[] = [];
  for (const p of paragrafer(original)) {
    const n = igjen.indexOf(p);
    if (n >= 0) igjen.splice(n, 1);
    else feil.push(`Lovhenvisningen «${p.replace(/^(§+)/, "$1 ").replace(/^artikkel/, "artikkel ")}» er endret eller borte i forslaget.`);
  }
  return feil;
}

/**
 * Advarsler for et forslag: tall, paragrafer, datoer og lenker (kontrollerVask) som er borte eller nye, navn som er borte,
 * nynorsk som er gjort om til bokmål (og omvendt), og tekst som er kortet mye ned. Plassholderfeil kommer i tillegg fra
 * gjenopprett(), og endrede paragrafer fra paragrafFeil().
 */
export function kontroller(original: string, forslag: string, mal?: Malform): string[] {
  const advarsler = kontrollerVask(original, forslag);
  // Tall og datoer som står i forslaget, men ikke i originalen («5 dager» → «15 dager», «tre» → «3»).
  const nye = kontrollerVask(forslag, original)
    .map((a) => /^«(.*?)»/.exec(a)?.[1])
    .filter((x): x is string => !!x);
  if (nye.length) advarsler.push(`Forslaget har ${nye.map((x) => `«${x}»`).join(", ")}, som ikke står i originalen. Kontroller tallene.`);
  const iForslag = new Map<string, number>();
  for (const o of forslag.match(/[\p{L}][\p{L}\d-]*/gu) ?? []) iForslag.set(o, (iForslag.get(o) ?? 0) + 1);
  const sett = new Set<string>();
  // Det som er beskyttet (UI-ord, kode, lenker), kontrolleres av plassholderne og telles ikke her.
  for (const navn of egennavn(utenBeskyttet(original))) {
    if (sett.has(navn)) continue;
    sett.add(navn);
    if (!iForslag.has(navn)) advarsler.push(`«${navn}» finnes i originalen, men ikke i forslaget.`);
  }
  // Lovnavn skal stå slik Lovdata skriver dem («språklova», ikke «språkloven»). kontrollerVask regner dem som like.
  const lover = (t: string): string[] => t.match(/(?<![\p{L}])\p{L}{3,}(?:lova|loven)(?![\p{L}])/giu) ?? [];
  for (const lov of new Set(lover(original))) if (!lover(forslag).includes(lov)) advarsler.push(`Lovnavnet «${lov}» er endret. Skriv det slik Lovdata gjør.`);
  // Fet og kursiv skrift: Borealis tar av og til bort **…**.
  const fet = (t: string) => (t.match(/\*\*|__/g) ?? []).length;
  if (fet(forslag) !== fet(original)) advarsler.push("Formateringen er endret: fet skrift (**…**) er lagt til eller fjernet.");
  // Kurset skriver i du-form. Borealis gjør av og til «legger du inn» om til «legges inn».
  const du = (t: string) => (t.match(/(?<![\p{L}])(du|deg|din|ditt|dine)(?![\p{L}])/giu) ?? []).length;
  if (du(forslag) < du(original)) advarsler.push(`Forslaget har mindre du-form (${du(forslag)} mot ${du(original)} «du/deg/din»). Kontroller at teksten fortsatt snakker til leseren.`);
  const fra = antallOrd(original);
  const til = antallOrd(forslag);
  if (fra >= 8 && til < fra * 0.7) advarsler.push(`Forslaget er mye kortere (${til} mot ${fra} ord). Kontroller at innhold ikke er fjernet.`);
  // Målformen: Borealis oversetter til målformen den får. Feil målform gjør nynorsk om til bokmål (prøven med ekte Borealis).
  if (mal) {
    const for_ = malord(original);
    const etter = malord(forslag);
    const borte = (a: string[], b: string[]) => [...new Set(a)].filter((o) => !b.includes(o));
    const vis = (l: string[]) => l.slice(0, 4).map((o) => `«${o}»`).join(", ");
    if (mal === "bokmål" && borte(for_.nn, etter.nn).length)
      advarsler.push(
        `Nynorske ord i originalen er borte i forslaget (${vis(borte(for_.nn, etter.nn))}). Er nynorsk tekst oversatt til bokmål? Sett et nynorsk sitat i «», eller sett målformen (se CONTRIBUTING.md).`,
      );
    if (mal === "nynorsk" && borte(etter.bm, for_.bm).length)
      advarsler.push(`Forslaget har bokmålsord (${vis(borte(etter.bm, for_.bm))}), men teksten vaskes som nynorsk.`);
    if (mal === "nynorsk" && borte(for_.bm, etter.bm).length)
      advarsler.push(`Bokmålsord i originalen er borte i forslaget (${vis(borte(for_.bm, etter.bm))}). Er bokmål oversatt til nynorsk?`);
  }
  return advarsler;
}

/** Ord-diff: [-fjernet-] og {+lagt til+}. */
export function ordDiff(fra: string, til: string): string {
  const a = fra.split(/\s+/).filter(Boolean);
  const b = til.split(/\s+/).filter(Boolean);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const ut: string[] = [];
  let ned: string[] = [];
  let opp: string[] = [];
  const tom = () => {
    if (ned.length) ut.push(`[-${ned.join(" ")}-]`);
    if (opp.length) ut.push(`{+${opp.join(" ")}+}`);
    ned = [];
    opp = [];
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      tom();
      ut.push(a[i]!);
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) opp.push(b[j++]!);
    else ned.push(a[i++]!);
  }
  tom();
  return ut.join(" ");
}

/** Rydder i svaret: anførselstegn rundt hele teksten, linjeskift i tekst som skal stå på én linje, punktum etter en tittel. */
function rydd(original: string, svar: string): string {
  let t = svar.trim();
  const rundt = /^(["“”«])([\s\S]*)(["“”»])$/u.exec(t);
  // Bare når hele svaret står i ett par anførselstegn uten flere inni. Ellers mister «Tillat» … «Avslå» tegnene sine.
  if (rundt && !/^["“”«]/u.test(original.trim()) && !/["“”«»]/u.test(rundt[2]!)) t = rundt[2]!.trim();
  if (!original.includes("\n")) t = t.replace(/\s*\n+\s*/g, " ");
  if (!/[.!?:…]$/.test(original.trim()) && /[^.]\.$/.test(t) && antallOrd(original) <= 8) t = t.slice(0, -1);
  return t;
}

/* ---------- Forslagene ---------- */

/** Grupperer segmentene etter tekst (samme tekst vaskes én gang) og tar bort det som er ferdig vasket. */
function grupper(segmenter: Segment[], v: Forslagsvalg): Gruppe[] {
  const etter = new Map<string, Segment[]>();
  for (const s of segmenter) {
    const h = hashTekst(s.tekst);
    if (!etter.has(h)) etter.set(h, []);
    etter.get(h)!.push(s);
  }
  const ut: Gruppe[] = [];
  for (const [hash, liste] of etter) {
    if (erFerdig(v.logg, hash)) continue;
    const forste = liste[0]!;
    if (v.kort && antallOrd(forste.tekst) < v.kort) continue;
    const ekstra = [...new Set(liste.flatMap((s) => s.beskytt ?? []))];
    const beskyttet = beskytt(forste.tekst, ekstra);
    const mal = liste.find((s) => s.malSatt)?.mal ?? forste.mal;
    const g = { hash, segmenter: liste, tekst: forste.tekst, mal, runde: (venterPaKontroll(v.logg, hash) ? 2 : 1) as 1 | 2, beskyttet, nokkel: "" };
    g.nokkel = buffernokkel(g, v.modell, v.instruks);
    ut.push(g);
    if (v.maks && ut.length >= v.maks) break;
  }
  return ut;
}

function lagPost(g: Gruppe, svar: string, ms: number, samlet: boolean, tidligere?: Forslagsfil): Forslagspost {
  const { tekst: gjenopprettet, feil, advarsler: sitatadvarsler } = gjenopprett(svar, g.beskyttet.verdier, 1, g.beskyttet.sitater);
  const borealis = rydd(g.tekst, gjenopprettet);
  // Et endret «sitat» er satt tilbake, men forslaget er likevel en endring: redaktøren skal se det og bestemme.
  const endret = normaliser(borealis) !== normaliser(g.tekst) || sitatadvarsler.length > 0;
  // Et «|» i en tabellcelle lager en ny kolonne.
  if (g.segmenter.some((s) => s.sted.includes(" tabell ")) && borealis.includes("|") && !g.tekst.includes("|")) feil.push("Forslaget har «|», som deler tabellcellen.");
  feil.push(...paragrafFeil(g.tekst, borealis));
  // Forsiden (front matter) leses linje for linje: et forslag som begynner med anførselstegn eller [, eller har « #», leses feil.
  if (g.segmenter.some((s) => /^L\d+ (tittel|korttittel|mal)$/.test(s.sted)) && (/^["'[]/.test(borealis) || /\s#/.test(borealis)))
    feil.push("Forslaget kan ikke stå i forsiden av modulen som det er (begynner med anførselstegn eller [, eller har « #»).");
  const advarsler = endret ? [...feil, ...sitatadvarsler, ...kontroller(g.tekst, borealis, g.mal)] : [];
  if (endret && blandetMal(g.tekst))
    advarsler.push(`Teksten blander bokmål og nynorsk, men vaskes som ${g.mal}. Sett den delen som er på den andre målformen, i «», eller del teksten.`);
  for (const m of new Set(g.segmenter.map((s) => s.merknad).filter((m): m is string => !!m))) if (endret) advarsler.push(m);
  // Titler på moduler og filmer står også i oversikten i kurs/README.md.
  if (endret && g.segmenter.some((s) => /^L\d+ (tittel|korttittel)$|^tittel$/.test(s.sted)))
    advarsler.push("Dette er en tittel på en modul eller film. Den står også i oversikten i kurs/README.md, og må endres likt der.");
  const forste = g.segmenter[0]!;
  const post: Forslagspost = {
    id: forste.id,
    beslutning: endret ? "" : "uendret",
    grunn: "",
    sluttekst: "",
    original: g.tekst,
    borealis,
    diff: !endret ? "" : normaliser(borealis) === normaliser(g.tekst) ? "(bare sitater eller UI-ord i «», se advarslene)" : ordDiff(g.tekst, borealis),
    endret,
    advarsler,
    trygg: feil.length === 0,
    runde: g.runde,
    mal: g.mal,
    hash: g.hash,
    fil: forste.fil,
    steder: g.segmenter.map(({ id, fil, sted, plass }) => ({ id, fil, sted, plass })),
    ...(samlet ? { samlet } : {}),
    ms,
  };
  const før = tidligere?.poster.find((p) => p.hash === g.hash && normaliser(p.borealis) === normaliser(borealis));
  if (før?.beslutning) Object.assign(post, { beslutning: før.beslutning, grunn: før.grunn ?? "", sluttekst: før.sluttekst ?? "" });
  return post;
}

/** Svaret på en samlet forespørsel («1. …», «2. …») delt opp igjen, eller undefined når antallet linjer ikke stemmer. */
export function delSamletSvar(svar: string, antall: number): string[] | undefined {
  const linjer = svar
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (linjer.length !== antall) return undefined;
  const ut: string[] = [];
  for (let i = 0; i < antall; i++) {
    const m = /^(\d+)[.)]\s+(.*)$/.exec(linjer[i]!);
    if (!m || Number(m[1]) !== i + 1 || !m[2]!.trim()) return undefined;
    ut.push(m[2]!.trim());
  }
  return ut;
}

const antallPlassholdere = (g: Gruppe) => g.beskyttet.verdier.length;

/**
 * Lager forslag for tekstbitene som ikke er ferdig vasket. Hver tekst vaskes én gang (også når den står flere steder), svar
 * hentes fra bufferen når de finnes, og korte tekster fra samme fil samles i én forespørsel som en nummerert liste. Stemmer
 * ikke antallet linjer i svaret, vaskes de én og én.
 */
export async function lagForslag(segmenter: Segment[], v: Forslagsvalg): Promise<Forslagsfil> {
  const naa = v.naa ?? Date.now;
  const fil: Forslagsfil = { format: 1, hjelp: FORSLAG_HJELP, laget: new Date(naa()).toISOString(), modell: v.modell, stil: STIL, poster: [] };
  const grupperinger = grupper(segmenter, v);
  const ferdig = new Map<string, Forslagspost>();
  let brukt = 0;
  let maltMs = 0;
  let maltAntall = 0;
  const igjen = () => grupperinger.filter((g) => !ferdig.has(g.hash)).length;

  const fullfor = (g: Gruppe, svar: string, ms: number, samlet: boolean) => {
    const post = lagPost(g, svar, ms, samlet, v.tidligere);
    ferdig.set(g.hash, post);
    if (ms > 0) {
      maltMs += ms;
      maltAntall++;
    }
    brukt++;
    v.fremdrift?.({ n: brukt, av: grupperinger.length, post, msIgjen: maltAntall ? (maltMs / maltAntall) * igjen() : undefined });
  };
  const lagre = () => {
    fil.poster = grupperinger.filter((g) => ferdig.has(g.hash)).map((g) => ferdig.get(g.hash)!);
    v.lagre?.(fil);
  };

  // Det som finnes i bufferen, først.
  const ubufret: Gruppe[] = [];
  for (const g of grupperinger) {
    const b = lesBuffer(v.buffer, g.nokkel);
    if (b) fullfor(g, b.svar, 0, !!b.samlet);
    else ubufret.push(g);
  }
  if (brukt) lagre();

  // Feil fra Ollama (sluttet å svare, svarte ikke i tide) blir Vaskefeil, så kjøringen stopper pent og kan fortsette.
  const kall = async (tekst: string, mal: Malform): Promise<Vaskesvar> => {
    let svar: Vaskesvar;
    try {
      svar = await v.vask(tekst, { mal, stil: STIL });
    } catch (e) {
      throw new Vaskefeil(e instanceof Error ? e.message : String(e));
    }
    if (!svar.vasket) throw new Vaskefeil(svar.kode === "ollama-nede" ? "Ollama kjører ikke." : svar.kode === "ikke-installert" ? "NB Borealis er ikke lastet ned." : "Teksten ble ikke vasket.", svar.kode);
    return svar;
  };

  const enkelt = async (g: Gruppe) => {
    const start = naa();
    const svar = await kall(g.beskyttet.tekst, g.mal);
    const ms = Math.max(1, naa() - start);
    skrivBuffer(v.buffer, g.nokkel, { svar: svar.tekst, ms, dato: new Date(naa()).toISOString() });
    fullfor(g, svar.tekst, ms, false);
  };

  // Enheter: én tekst, eller flere korte tekster fra samme fil og målform.
  const samle = Math.max(1, v.samle ?? 8);
  const kortOrd = v.kortOrd ?? 12;
  const enheter: Gruppe[][] = [];
  const apne = new Map<string, Gruppe[]>();
  for (const g of ubufret) {
    const kan = samle > 1 && !g.beskyttet.tekst.includes("\n") && antallOrd(g.tekst) <= kortOrd;
    if (!kan) {
      enheter.push([g]);
      continue;
    }
    const nokkel = `${g.segmenter[0]!.fil}|${g.mal}`;
    const apen = apne.get(nokkel);
    if (apen && apen.length < samle) apen.push(g);
    else {
      const ny = [g];
      apne.set(nokkel, ny);
      enheter.push(ny);
    }
  }

  for (const enhet of enheter) {
    if (enhet.length === 1) {
      await enkelt(enhet[0]!);
      lagre();
      continue;
    }
    // Nummerert liste. Plassholderne får løpende nummer i forespørselen og flyttes tilbake etterpå.
    const forskyvning: number[] = [];
    let sum = 0;
    for (const g of enhet) {
      forskyvning.push(sum);
      sum += antallPlassholdere(g);
    }
    const liste = enhet.map((g, i) => `${i + 1}. ${forskyvPlassholdere(g.beskyttet.tekst, forskyvning[i]!)}`).join("\n");
    const start = naa();
    const svar = await kall(liste, enhet[0]!.mal);
    const ms = Math.max(1, naa() - start);
    const deler = delSamletSvar(svar.tekst, enhet.length);
    if (!deler) {
      for (const g of enhet) await enkelt(g);
    } else {
      enhet.forEach((g, i) => {
        const egen = forskyvPlassholdere(deler[i]!, -forskyvning[i]!);
        const andel = Math.max(1, Math.round(ms / enhet.length));
        skrivBuffer(v.buffer, g.nokkel, { svar: egen, ms: andel, samlet: true, dato: new Date(naa()).toISOString() });
        fullfor(g, egen, andel, true);
      });
    }
    lagre();
  }
  lagre();
  return fil;
}

/* ---------- Rapport ---------- */

const sitat = (t: string) =>
  t
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

export function formaterTid(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} t ${min % 60} min`;
}

/** Den lesbare rapporten: original, Borealis, ord-diff og advarsler for hver tekst Borealis endret. */
export function rapport(f: Forslagsfil): string {
  const endret = f.poster.filter((p) => p.endret);
  const uendret = f.poster.filter((p) => !p.endret);
  const msBrukt = f.poster.reduce((s, p) => s + p.ms, 0);
  const malt = f.poster.filter((p) => p.ms > 0).length;
  const filer = [...new Set(f.poster.map((p) => p.fil))];
  const ut: string[] = [
    "# Språkvask med NB Borealis: forslag",
    "",
    `Laget ${f.laget.slice(0, 16).replace("T", " ")} med ${f.modell}, stil «${f.stil}».`,
    "",
    `- **Tekster:** ${f.poster.length} i ${filer.length} ${filer.length === 1 ? "fil" : "filer"}`,
    `- **Endret av Borealis:** ${endret.length}, **uendret:** ${uendret.length}`,
    `- **Med advarsler:** ${endret.filter((p) => p.advarsler.length).length}, **utrygge** (beskyttet tekst endret): ${endret.filter((p) => !p.trygg).length}`,
    `- **Tid hos Borealis:** ${formaterTid(msBrukt)}${malt ? ` (${(msBrukt / malt / 1000).toFixed(1).replace(".", ",")} s per tekst, ${f.poster.length - malt} fra bufferen)` : ""}`,
    "",
    "Neste steg: fyll inn «beslutning» i forslagsfila (godtatt, delvis med sluttekst og grunn, avvist med grunn, uendret), og kjør",
    "`npm run sprakvask -- --registrer <forslagsfila> --skriv-inn`. Diff: [-fjernet-] {+lagt til+}.",
    "",
  ];
  for (const fil of filer) {
    const her = endret.filter((p) => p.fil === fil);
    const uend = uendret.filter((p) => p.fil === fil);
    ut.push(`## ${fil}`, "", `${her.length} endret, ${uend.length} uendret.`, "");
    for (const p of her) {
      const steder = p.steder.map((s) => (s.fil === fil ? s.sted : `${s.fil} ${s.sted}`)).join(", ");
      ut.push(`### ${steder}${p.runde === 2 ? " (andre vask)" : ""}${p.mal === "nynorsk" ? " (nynorsk)" : ""}`, "");
      ut.push("**Original:**", "", sitat(p.original), "", "**Borealis:**", "", sitat(p.borealis), "", `**Endringer:** ${p.diff}`, "");
      if (p.advarsler.length) ut.push(`**Advarsler${p.trygg ? "" : " (utrygt: kan ikke godtas som det er)"}:**`, "", ...p.advarsler.map((a) => `- ${a}`), "");
    }
    if (uend.length) ut.push(`Uendret: ${uend.map((p) => p.steder[0]!.sted).join(" · ")}`, "");
  }
  return ut.join("\n");
}
