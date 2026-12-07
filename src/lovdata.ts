/**
 * Oppslag i norsk lov basert på Lovdatas åpne datasett «Gjeldende lover»
 * (Norsk lisens for offentlige data, NLOD 2.0). Datasettet lastes ned én gang
 * og indekseres lokalt, slik at søk fungerer uten nett og uten å sende
 * spørsmålene dine til noen tredjepart.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stier, sikreMappe, lesJson, skrivJson } from "./stier.js";
import { systemkall } from "./systemprogram.js";
import { delSammensatt, grunnform, ordI } from "./grunnform.js";

const kjor = promisify(execFile);

const DATASETT_URL = "https://api.lovdata.no/v1/publicData/get/gjeldende-lover.tar.bz2";
const INDEKSFIL = () => path.join(stier.lovdata, "indeks.json");

export interface Paragraf {
  /** F.eks. "§24" eller "§6-10". */
  navn: string;
  overskrift: string;
  tekst: string;
}

export interface Lov {
  dokid: string; // NL/lov/1967-02-10
  refid: string; // lov/1967-02-10
  tittel: string;
  korttittel: string;
  departement: string;
  sistEndret: string;
  /** Rå ikrafttredelsestekst fra Lovdata, f.eks. «1970-01-01» eller «Kongen bestemmer». */
  ikraft: string;
  paragrafer: Paragraf[];
}

export type Kraftstatus = "i-kraft" | "delvis" | "ikke-i-kraft";

/** Vurderer om loven er i kraft ut fra Lovdatas ikrafttredelsesfelt. */
export function kraftstatus(ikraft: string, idag = new Date().toISOString().slice(0, 10)): Kraftstatus {
  // «Ikke i kraft» / «Ikkje i kraft» (nynorsk) står uten dato.
  if (/\bikk(?:e|je) i kraft\b/i.test(ikraft)) return "ikke-i-kraft";
  const datoer = ikraft.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  const ventende = /(kongen|departementet) (bestemmer|fastset)|når endringer/i.test(ikraft);
  const iKraftNaa = datoer.some((d) => d <= idag);
  if (!iKraftNaa) return datoer.length || ventende ? "ikke-i-kraft" : "i-kraft";
  return ventende || datoer.some((d) => d > idag) ? "delvis" : "i-kraft";
}

export function kraftmerknad(l: Lov): string {
  const st = kraftstatus(l.ikraft);
  if (st === "ikke-i-kraft") return `IKKE I KRAFT ennå (ikrafttredelse: ${l.ikraft}). Ikke bruk denne som gjeldende rett.`;
  if (st === "delvis") return `Delvis i kraft (ikrafttredelse: ${l.ikraft}). Kontroller at bestemmelsen du bruker gjelder.`;
  return "";
}

interface Indeks {
  hentet: string;
  lover: Lov[];
}

let minne: { indeks: Indeks; endret: number; storrelse: number } | null = null;

export function lovdataStatus(): { lastetNed: boolean; hentet?: string; antallLover?: number } {
  const i = hentIndeks();
  return i ? { lastetNed: true, hentet: i.hentet, antallLover: i.lover.length } : { lastetNed: false };
}

/** Indeksen i minnet. Den leses på nytt når filen er endret, f.eks. av «leiv lov oppdater» i en annen prosess. */
function hentIndeks(): Indeks | null {
  let st: fs.Stats;
  try {
    st = fs.statSync(INDEKSFIL());
  } catch {
    minne = null;
    return null;
  }
  if (minne && minne.endret === st.mtimeMs && minne.storrelse === st.size) return minne.indeks;
  const indeks = lesJson<Indeks | null>(INDEKSFIL(), null);
  minne = indeks ? { indeks, endret: st.mtimeMs, storrelse: st.size } : null;
  return indeks;
}

/* ---------- Nedlasting og indeksering ---------- */

/** Hvor lenge nedlastingen kan ta før den gis opp (datasettet er ca. 6 MB). */
const NEDLASTING_TIDSGRENSE = 5 * 60_000;

const TLS_FEIL = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|DEPTH_ZERO|HOSTNAME|ALTNAME/i;

/**
 * Norsk tekst når nedlastingen fra Lovdata feiler, i stedet for «fetch failed». Skiller mellom tidsavbrudd, en
 * forbindelse som ikke kan kontrolleres (TLS, ofte en proxy på firmanettet) og ingen kontakt i det hele tatt.
 */
export function lovdataNettfeil(e: unknown, tidsgrense = NEDLASTING_TIDSGRENSE): string {
  const kjede: unknown[] = [];
  for (let x: unknown = e; x && typeof x === "object" && kjede.length < 4; x = (x as { cause?: unknown }).cause) kjede.push(x);
  const felt = (navn: "code" | "name" | "message") =>
    kjede.map((x) => (x as Record<string, unknown>)[navn]).filter((v): v is string => typeof v === "string");
  if (felt("name").some((n) => n === "TimeoutError") || felt("code").some((k) => k === "UND_ERR_HEADERS_TIMEOUT" || k === "UND_ERR_BODY_TIMEOUT")) {
    const [antall, enhet] = tidsgrense >= 60_000 ? [Math.round(tidsgrense / 60_000), "minutt"] : [Math.max(1, Math.round(tidsgrense / 1000)), "sekund"];
    const tid = `${antall} ${antall === 1 ? enhet : `${enhet}er`}`;
    return `Lovdata svarte ikke innen ${tid}. Sjekk nettforbindelsen og prøv igjen.`;
  }
  if (felt("code").some((k) => TLS_FEIL.test(k)) || felt("message").some((m) => /certificate|sertifikat|\bssl\b|\btls\b/i.test(m))) {
    return "Fikk ikke sikker forbindelse til Lovdata: sertifikatet kunne ikke kontrolleres. Det skjer ofte på nett med egen proxy, for eksempel på jobben. Prøv et annet nett, eller oppgi proxyens sertifikat i NODE_EXTRA_CA_CERTS.";
  }
  return "Fikk ikke kontakt med Lovdata. Sjekk nettforbindelsen og prøv igjen.";
}

/** Norsk tekst for et HTTP-svar som ikke er 200 fra Lovdata. */
export function lovdataStatusfeil(status: number): string {
  return `Lovdata svarte med ${status}. Prøv igjen senere.`;
}

export async function oppdaterLovdata(
  logg: (t: string) => void = () => {},
  valg: { url?: string; tidsgrense?: number } = {},
): Promise<number> {
  sikreMappe(stier.lovdata);
  const arkiv = path.join(stier.lovdata, "gjeldende-lover.tar.bz2");
  logg("Laster ned «Gjeldende lover» fra Lovdata (ca. 6 MB) …");
  const tidsgrense = valg.tidsgrense ?? NEDLASTING_TIDSGRENSE;
  const nettfeil = (e: unknown) => new Error(lovdataNettfeil(e, tidsgrense), { cause: e });
  let r: Response;
  try {
    r = await fetch(valg.url ?? DATASETT_URL, { signal: AbortSignal.timeout(tidsgrense) });
  } catch (e) {
    throw nettfeil(e);
  }
  if (!r.ok) {
    await r.body?.cancel().catch(() => {});
    throw new Error(lovdataStatusfeil(r.status));
  }
  let data: Buffer;
  try {
    data = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    throw nettfeil(e);
  }
  fs.writeFileSync(arkiv, data);
  const utpakket = path.join(stier.lovdata, "xml");
  fs.rmSync(utpakket, { recursive: true, force: true });
  sikreMappe(utpakket);
  logg("Pakker ut …");
  try {
    // Windows: tar.exe fra System32 med full sti, ikke et «tar» i arbeidsmappen til prosessen (src/systemprogram.ts).
    const tar = systemkall("tar");
    await kjor(tar.fil, ["-xjf", arkiv, "-C", utpakket], { cwd: tar.cwd });
  } catch (e) {
    fs.rmSync(utpakket, { recursive: true, force: true });
    fs.rmSync(arkiv, { force: true });
    const detalj = String((e as { stderr?: unknown }).stderr || (e instanceof Error ? e.message : e)).trim().split("\n")[0];
    throw new Error(`Kunne ikke pakke ut lovdataene${detalj ? ` (${detalj})` : ""}. Prøv igjen.`, { cause: e });
  }
  logg("Indekserer paragrafer …");
  const lover = indekserMappe(utpakket);
  const indeks: Indeks = { hentet: new Date().toISOString(), lover };
  skrivJson(INDEKSFIL(), indeks);
  minne = null;
  fs.rmSync(arkiv, { force: true });
  fs.rmSync(utpakket, { recursive: true, force: true });
  logg(`Ferdig: ${lover.length} lover er klare for oppslag.`);
  return lover.length;
}

export function indekserMappe(mappe: string): Lov[] {
  const filer: string[] = [];
  const gaa = (m: string) => {
    for (const e of fs.readdirSync(m, { withFileTypes: true })) {
      const full = path.join(m, e.name);
      if (e.isDirectory()) gaa(full);
      else if (e.name.endsWith(".xml")) filer.push(full);
    }
  };
  gaa(mappe);
  return filer.map((f) => tolkLov(fs.readFileSync(f, "utf8"))).filter((l): l is Lov => l !== null);
}

const ENTITETER: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Skiller ledd i den ferdige teksten før linjeskiftene ryddes (byttes til en tom linje). */
const LEDDSKILLE = "\u2029";

/**
 * Gjør Lovdata-HTML om til ren tekst. Ledd (`</article>`, `</p>`) skilles med en tom linje, og punktene i en liste står på
 * hver sin linje rett under innledningen: «Første ledd gjeld ikkje:\na. …\nb. …». Inne i en liste blir et ledd bare en ny linje.
 * Brukes også for tekst fra Office-dokumenter, så uttrykkene går i lineær tid: en tagg slutter ved første «<» eller «>».
 */
export function tilTekst(html: string): string {
  let liste = 0;
  let ledd = 0;
  const tekst = html.replace(/<(\/?)([a-z][a-z0-9]*)\b([^<>]*)>/gi, (_, slutt: string, navn: string, attributter: string) => {
    const tagg = navn.toLowerCase();
    if (tagg === "ol" || tagg === "ul") {
      liste = Math.max(0, liste + (slutt ? -1 : 1));
      // Tekst etter en liste hører til samme ledd, med mindre listen sto utenfor et ledd.
      return slutt && liste === 0 && ledd === 0 ? LEDDSKILLE : "\n";
    }
    if (tagg === "li" && !slutt) {
      const merke = /data-name="([^"]*)"/i.exec(attributter)?.[1];
      return merke ? `\n${merke} ` : "\n";
    }
    if (tagg === "article" || tagg === "p") ledd = Math.max(0, ledd + (slutt ? -1 : 1));
    if (slutt && (tagg === "article" || tagg === "p")) return liste ? "\n" : LEDDSKILLE;
    if (tagg === "br" || (slutt && (tagg === "li" || tagg === "tr" || /^h\d$/.test(tagg)))) return "\n";
    return "";
  });
  return tekst
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (_, e: string) => {
      if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
      return ENTITETER[e] ?? `&${e};`;
    })
    .replace(/[ \t]+/g, " ")
    // Hele mellomrommet rundt et linjeskift eller et leddskille blir ett skille. Annet mellomrom står som det er.
    .replace(/\s+/g, (rom) => (rom.includes(LEDDSKILLE) ? "\n\n" : rom.includes("\n") ? "\n" : rom))
    .trim();
}

function felt(html: string, klasse: string): string {
  const m = html.match(new RegExp(`<dd class="${klasse}">([\\s\\S]*?)</dd>`));
  return m ? tilTekst(m[1]) : "";
}

/** «(når enkeltvedtak skal grunngis).» → «når enkeltvedtak skal grunngis». Indre parenteser beholdes. */
function rensOverskrift(o: string): string {
  const t = o.trim().replace(/\.$/, "");
  return t.startsWith("(") && t.endsWith(")") ? t.slice(1, -1) : t;
}

/** Hvor artikkelen som åpnes rett før `start`, lukkes (nestede `<article>` telles). Uten lukking: slutten av teksten. */
function artikkelslutt(html: string, start: number): number {
  const re = /<(\/?)article\b[^>]*>/gi;
  re.lastIndex = start;
  let dybde = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    dybde += m[1] ? -1 : 1;
    if (dybde === 0) return m.index;
  }
  return html.length;
}

export function tolkLov(html: string): Lov | null {
  const dokid = felt(html, "dokid");
  if (!dokid) return null;
  const paragrafer: Paragraf[] = [];
  const startRe = /<article class="legalArticle"[^>]*data-name="([^"]+)"[^>]*>/g;
  const treff = [...html.matchAll(startRe)];
  treff.forEach((t, i) => {
    const start = t.index! + t[0].length;
    const neste = i + 1 < treff.length ? treff[i + 1].index! : html.indexOf("</main>", start);
    const grense = neste > 0 ? neste : html.length;
    // Paragrafen slutter der artikkelen lukkes. Ellers kommer det som står mellom to paragrafer med, f.eks. fortalen
    // og fotnotene til personvernforordningen etter personopplysningsloven § 34.
    let kropp = html.slice(start, Math.min(grense, artikkelslutt(html, start)));
    const overskriftM = kropp.match(/<span class="legalArticleTitle">([\s\S]*?)<\/span>/);
    // Fjern endringshistorikk og overskrift fra brødteksten.
    kropp = kropp
      .replace(/<article class="changesToParent">[\s\S]*?<\/article>/g, "")
      .replace(/<h3 class="legalArticleHeader">[\s\S]*?<\/h3>/, "")
      .replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/g, "");
    paragrafer.push({
      navn: t[1].replace(/\s+/g, ""),
      overskrift: overskriftM ? rensOverskrift(tilTekst(overskriftM[1])) : "",
      tekst: tilTekst(kropp),
    });
  });
  return {
    dokid,
    refid: felt(html, "refid"),
    tittel: felt(html, "title"),
    korttittel: felt(html, "titleShort"),
    departement: felt(html, "ministry"),
    sistEndret: felt(html, "lastChangeInForce"),
    ikraft: felt(html, "dateInForce"),
    paragrafer,
  };
}

/* ---------- Oppslag ---------- */

export function lovdataLenke(lov: Lov, paragraf?: string): string {
  const base = `https://lovdata.no/${lov.refid || lov.dokid.replace(/^NL\//, "")}`;
  return paragraf ? `${base}/${paragraf.replace(/\s+/g, "")}` : base;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

/** Kortnavn og forkortelser, f.eks. «Forvaltningsloven – fvl» → ["forvaltningsloven", "fvl"]. */
function navnPaLov(l: Lov): string[] {
  const navn = new Set<string>();
  // Hele korttittelen («Menneskerettsloven – mrl», slik søket viser den) og hver del av den.
  if (l.korttittel.trim()) navn.add(norm(l.korttittel));
  for (const del of korttitteldeler(l)) navn.add(norm(del));
  const parentes = l.tittel.match(/\(([^)]+)\)\s*$/);
  if (parentes) navn.add(norm(parentes[1]));
  navn.add(norm(l.tittel));
  navn.add(norm(l.refid));
  navn.add(norm(l.dokid));
  return [...navn];
}

const korttitteldeler = (l: Lov): string[] => l.korttittel.split(/\s+-\s+|\s+–\s+/).filter((d) => d.trim());

/**
 * Navn folk bruker, men som ikke står slik i korttittelen: uten parentesen til slutt («Grunnloven (bokmål) – Grl.» →
 * «grunnloven») og forkortelsen uten punktum («grl»). De kan passe flere lover, så de brukes bare når de peker på én lov
 * (eller på samme lov i to målformer).
 */
function andreNavnPaLov(l: Lov): string[] {
  const navn = new Set<string>();
  for (const del of korttitteldeler(l).map(norm)) {
    const utenParentes = del.replace(/\s*\([^)]*\)$/, "").trim();
    if (utenParentes && utenParentes !== del) navn.add(utenParentes);
    const utenPunktum = del.replace(/\.$/, "").trim();
    if (utenPunktum && utenPunktum !== del) navn.add(utenPunktum);
  }
  for (const n of navnPaLov(l)) navn.delete(n);
  return [...navn];
}

/** Målformen loven er skrevet på, når korttittelen sier det: «Grunnlova (nynorsk) – Grl.». */
function malformTil(l: Lov): "bokmål" | "nynorsk" | undefined {
  const m = /\((bokmål|nynorsk)\)/i.exec(`${l.korttittel} ${l.tittel}`);
  return m ? (m[1]!.toLowerCase() as "bokmål" | "nynorsk") : undefined;
}

/**
 * Velger blant lover med samme navn: den gjeldende først, og så den i målformen navnet er skrevet på («grunnlova» →
 * nynorsk; «grunnloven», «grl» og refid-en → bokmål). Ellers den første, som før.
 */
function velgLov(lover: Lov[], navn = ""): Lov | undefined {
  const onsket = /\p{L}lova\b|\bnynorsk\b/u.test(navn) ? "nynorsk" : "bokmål";
  const rang = (l: Lov) => (kraftstatus(l.ikraft ?? "") === "ikke-i-kraft" ? 2 : 0) + (malformTil(l) && malformTil(l) !== onsket ? 1 : 0);
  return [...lover].sort((a, b) => rang(a) - rang(b))[0];
}

/** Lovene har samme refid: samme lov i to målformer (Grunnloven). */
const sammeLov = (lover: Lov[]) => lover.length > 0 && lover.every((l) => l.refid === lover[0]!.refid);

const refidTeller = new WeakMap<Indeks, Map<string, number>>();

/**
 * Entydig nøkkel for loven: refid («lov/2006-05-19-16»), og «refid#korttittel» når flere lover har samme
 * refid. Grunnloven ligger både på bokmål og nynorsk med refid «lov/1814-05-17».
 */
export function lovnokkel(lov: Lov): string {
  const i = hentIndeks();
  let teller = i ? refidTeller.get(i) : undefined;
  if (i && !teller) {
    teller = new Map();
    for (const l of i.lover) teller.set(l.refid, (teller.get(l.refid) ?? 0) + 1);
    refidTeller.set(i, teller);
  }
  return (teller?.get(lov.refid) ?? 1) > 1 ? `${lov.refid}#${lov.korttittel || lov.tittel}` : lov.refid;
}

/** Loven med denne nøkkelen («refid#korttittel»), eller undefined. */
function medLovnokkel(lover: Lov[], sporring: string): Lov | undefined {
  const m = /^([^#\s]+)#(.+)$/.exec(sporring.trim());
  if (!m) return undefined;
  return lover.find((l) => norm(l.refid) === norm(m[1]!) && norm(l.korttittel || l.tittel) === norm(m[2]!));
}

/** Navnevarianter av en lov uten endelse: bokmål og nynorsk («-loven», «-lova», «-lov»), med og uten bindebokstav s. */
function navnevarianter(stamme: string): string[] {
  const stammer = new Set([stamme, stamme.endsWith("s") ? stamme.slice(0, -1) : `${stamme}s`]);
  return [...stammer].flatMap((st) => [`${st}loven`, `${st}lova`, `${st}lov`]);
}

/**
 * Finner loven brukeren eller agenten mener. Først eksakte navn (korttittel, forkortelse, tittel, id), så samme navn i den
 * andre målformen («straffelova» → Straffeloven, «barneloven» → Barnelova). Et delvis navn brukes bare når det gir én lov:
 * ellers kunne «straffe…» gitt Straffeprosessloven uten advarsel. Flere lover med samme navn: den gjeldende foretrekkes.
 */
export function finnLov(sporring: string): Lov | undefined {
  return finnLovMedForslag(sporring).lov;
}

function finnLovMedForslag(sporring: string): { lov?: Lov; forslag: Lov[] } {
  const i = hentIndeks();
  if (!i) return { forslag: [] };
  // Lovnøkkelen fra søket («lov/1814-05-17#Grunnloven (bokmål) – Grl.»). Finnes den ikke lenger, brukes refid-en.
  const vedNokkel = medLovnokkel(i.lover, sporring);
  if (vedNokkel) return { lov: vedNokkel, forslag: [] };
  if (/^[^#\s]+#/.test(sporring.trim())) sporring = sporring.trim().split("#")[0]!;
  // Lovdatas id («LOV-1967-02-10») og linjen «Lov:» fra hent_paragraf og sok_lov («Lov om … (forvaltningsloven),
  // LOV-1967-02-10»). Har to lover samme id (Grunnloven på bokmål og nynorsk), velges den med tittelen foran id-en.
  const medLovId = /^(?:(.+?),?\s+)?LOV-(\d{4}-\d{2}-\d{2}(?:-\d+)?)$/i.exec(sporring.trim());
  if (medLovId) {
    const lover = i.lover.filter((l) => norm(l.refid) === `lov/${medLovId[2]!}`);
    const tittel = norm(medLovId[1] ?? "");
    const lov = lover.find((l) => tittel && navnPaLov(l).includes(tittel)) ?? velgLov(lover, medLovId[1]);
    if (lov) return { lov, forslag: [] };
  }
  // Full tittel («Lov om … (forvaltningsloven)») skal også treffe, så prøv både med og uten «lov om».
  const hel = norm(sporring);
  const s = hel.replace(/^(lov(en)? om|loven)\s+/, "");
  const medNavn = (navn: string[]) => i.lover.filter((l) => navnPaLov(l).some((n) => navn.includes(n)));
  const medAndreNavn = (navn: string[]) => {
    const lover = i.lover.filter((l) => andreNavnPaLov(l).some((n) => navn.includes(n)));
    return sammeLov(lover) || lover.length === 1 ? lover : [];
  };
  const eksakt = velgLov(medNavn([s, hel]), s) ?? velgLov(medAndreNavn([s, hel]), s);
  if (eksakt) return { lov: eksakt, forslag: [] };
  const stamme = s.replace(/(loven|lova|lov)$/, "");
  if (stamme.length <= 3) return { forslag: [] };
  const variant = velgLov(medNavn(navnevarianter(stamme)), s) ?? velgLov(medAndreNavn(navnevarianter(stamme)), s);
  if (variant) return { lov: variant, forslag: [] };
  const delvis = i.lover.filter((l) => navnPaLov(l).some((n) => n.startsWith(stamme)));
  const gjeldende = delvis.filter((l) => kraftstatus(l.ikraft ?? "") !== "ikke-i-kraft");
  const aktuelle = gjeldende.length ? gjeldende : delvis;
  if (aktuelle.length === 1) return { lov: aktuelle[0], forslag: [] };
  return { forslag: aktuelle.slice(0, 5) };
}

function normParagraf(p: string): string {
  return "§" + p.replace(/§/g, "").replace(/\s+/g, "").replace(/\.$/, "");
}

export interface ParagrafOppslag {
  lov: string;
  /** Entydig nøkkel for loven (se `lovnokkel`). */
  lovnokkel: string;
  korttittel: string;
  paragraf: string;
  overskrift: string;
  tekst: string;
  lenke: string;
  sistEndret: string;
  merknad: string;
}

/* ---------- Personvernforordningen (GDPR) og andre artikler ---------- */

/**
 * Personvernforordningen ligger i Lovdatas datasett som en del av personopplysningsloven, med artiklene som «gdpr/a1» til
 * «gdpr/a99» og overskrifter som «Artikkel 1. Formål og mål». Forordningen gjelder som norsk lov etter personopplysningsloven § 1.
 */
const POPL_REFID = "lov/2018-06-15-38";
/** Hele tittelen på personvernforordningen, i stedet for tittelen på personopplysningsloven der den ligger i datasettet. */
export const PERSONVERNFORORDNINGEN = "Personvernforordningen (forordning (EU) 2016/679), som gjelder som lov etter personopplysningsloven § 1";
const GDPR_NAVN = new Set([
  // Tittelen hent_paragraf og sok_lov viser på linjen «Lov:», hel og uten tillegget.
  norm(PERSONVERNFORORDNINGEN),
  "personvernforordningen (forordning (eu) 2016/679)",
  "gdpr",
  "pvf",
  "personvernforordning",
  "personvernforordningen",
  "generell personvernforordning",
  "den generelle personvernforordningen",
  "forordning (eu) 2016/679",
  "forordning 2016/679",
  "(eu) 2016/679",
  "eu 2016/679",
  "2016/679",
]);

/* ---------- Konvensjoner og forordninger som gjelder som lov ---------- */

/**
 * Lovdata gir artiklene i konvensjoner og forordninger som gjelder som lov, id-er som «emkn/a10» og «v22c/a30». Prefikset
 * sier hvilken konvensjon det er. Norsk og engelsk tekst har ofte hver sin variant («emkn» og «emke»). Navnene er de
 * vanlige forkortelsene, kontrollert mot paragrafen som gjør konvensjonen til lov (for eksempel menneskerettsloven § 2,
 * kjøpsloven § 87, tvisteloven § 4-8, SCE-loven § 1 og likestillings- og diskrimineringsloven § 5).
 */
const KONVENSJONER: Record<string, { navn: string; ogsa: string[] }> = {
  emk: { navn: "EMK", ogsa: ["den europeiske menneskerettskonvensjonen", "menneskerettskonvensjonen", "europeiske menneskerettskonvensjon"] },
  sp: { navn: "SP", ogsa: ["fns konvensjon om sivile og politiske rettigheter"] },
  osk: { navn: "ØSK", ogsa: ["øsk", "fns konvensjon om økonomiske, sosiale og kulturelle rettigheter"] },
  bk: { navn: "barnekonvensjonen", ogsa: ["barnekonvensjon", "fns barnekonvensjon"] },
  kdk: { navn: "kvinnediskrimineringskonvensjonen", ogsa: ["kvinnekonvensjonen", "kdk"] },
  crpd: { navn: "CRPD", ogsa: ["konvensjonen om rettighetene til mennesker med nedsatt funksjonsevne"] },
  rdk: { navn: "rasediskrimineringskonvensjonen", ogsa: ["fns rasediskrimineringskonvensjon", "rdk"] },
  cisg: { navn: "CISG", ogsa: ["fn-konvensjonen om internasjonale løsørekjøp", "kjøpskonvensjonen"] },
  lk: { navn: "Luganokonvensjonen", ogsa: ["luganokonvensjonen 2007", "lugano"] },
  v22c: { navn: "SCE-forordningen", ogsa: [] },
  v22a: { navn: "SE-forordningen", ogsa: [] },
  eøsl: { navn: "EØS-avtalen", ogsa: ["eøs-avtala"] },
};

/** Prefikset i en artikkel-id og konvensjonen det hører til: «emke/p1/a1» → { prefiks: "emke", kjent: "emk" }. */
function konvensjonFor(navn: string): { prefiks: string; kjent?: string } {
  const prefiks = navn.includes("/") ? navn.split("/")[0]!.toLowerCase() : "";
  if (KONVENSJONER[prefiks]) return { prefiks, kjent: prefiks };
  const uten = prefiks.replace(/[ne]$/, "");
  return { prefiks, ...(uten !== prefiks && KONVENSJONER[uten] ? { kjent: uten } : {}) };
}

const ENGELSKE_ORD = /\b(the|and|of|shall|any|which|this|that|or|be|is|are|with|by)\b/gi;
const NORSKE_ORD = /\b(og|som|av|til|skal|eller|ikke|ikkje|kan|det|den|en|et|med|for|på|er|i)\b/gi;
/** Om en artikkel er den engelske teksten (konvensjoner ligger ofte både på engelsk og norsk). */
function erEngelsk(p: Paragraf): boolean {
  const t = `${p.overskrift} ${p.tekst.slice(0, 600)}`;
  const engelsk = (t.match(ENGELSKE_ORD) ?? []).length;
  return engelsk >= 3 && engelsk > 2 * (t.match(NORSKE_ORD) ?? []).length;
}

/** Konvensjonen et navn som «EMK» eller «barnekonvensjonen» viser til, og loven den står i. */
function finnKonvensjon(navn: string): { lov: Lov; kjent: string } | undefined {
  const n = norm(navn).replace(/\.$/, "");
  const kjent = Object.entries(KONVENSJONER).find(([k, v]) => k === n || norm(v.navn) === n || v.ogsa.includes(n))?.[0];
  if (!kjent) return undefined;
  const lov = hentIndeks()?.lover.find((l) => l.paragrafer.some((p) => konvensjonFor(p.navn).kjent === kjent));
  return lov ? { lov, kjent } : undefined;
}

const ARTIKKEL_ID = /^(?:.*?\/)?(?:p(\d+)\/)?a(\d+(?:bis|ter|quater|[a-z])?|[ivxlc]+)$/i;

const artikkelgrupper = new WeakMap<Lov, Map<string, Set<string>>>();

/**
 * Hvilke konvensjoner eller forordninger i loven som har en artikkel med samme protokoll og nummer som `navn`. Engelsk og
 * norsk tekst av samme konvensjon («emke» og «emkn») regnes som én. Patentloven har for eksempel «pl1/a10» og «pl2/a10».
 */
function grupperMedSammeNummer(lov: Lov, navn: string): Set<string> {
  let grupper = artikkelgrupper.get(lov);
  if (!grupper) {
    grupper = new Map();
    for (const x of lov.paragrafer) {
      const m = ARTIKKEL_ID.exec(x.navn);
      if (!m || x.navn.startsWith("§")) continue;
      const k = `${m[1] ?? ""}/${m[2]!.toLowerCase()}`;
      const { prefiks, kjent } = konvensjonFor(x.navn);
      grupper.set(k, (grupper.get(k) ?? new Set()).add(kjent ?? prefiks));
    }
    artikkelgrupper.set(lov, grupper);
  }
  const m = ARTIKKEL_ID.exec(navn);
  return m ? (grupper.get(`${m[1] ?? ""}/${m[2]!.toLowerCase()}`) ?? new Set()) : new Set();
}

/**
 * Hvordan en paragraf vises: «§ 24». Artikler: «artikkel 6» (med «Personvernforordningen» som lov), «EMK artikkel 10»,
 * «EMK protokoll 1 artikkel 1» og «artikkel 30» når konvensjonen ikke er kjent. Har loven samme artikkelnummer i flere
 * ukjente konvensjoner eller forordninger, står prefikset fra Lovdata foran: «pl2 artikkel 10». Den engelske teksten får
 * «(engelsk)». Norske Lov: «5-1-1». Aldri den rå id-en («v22c/a30»).
 */
function visning(lov: Lov, navn: string, p?: Paragraf): { korttittel: string; paragraf: string } {
  const gdpr = /^gdpr\/a(\d+)$/i.exec(navn);
  if (gdpr) return { korttittel: "Personvernforordningen", paragraf: `artikkel ${gdpr[1]}` };
  if (navn.startsWith("§")) return { korttittel: lov.korttittel, paragraf: navn.replace("§", "§ ") };
  const nl = /^b(\d+)\/k(\d+)\/a(\d+)$/i.exec(navn);
  if (nl) return { korttittel: lov.korttittel, paragraf: `${nl[1]}-${nl[2]}-${nl[3]}` };
  const art = ARTIKKEL_ID.exec(navn);
  if (!art) return { korttittel: lov.korttittel, paragraf: navn };
  const { prefiks, kjent } = konvensjonFor(navn);
  const skill = !kjent && prefiks && grupperMedSammeNummer(lov, navn).size > 1 ? prefiks : "";
  const nr = art[2]!.replace(/^(\d+)(bis|ter|quater)$/i, "$1 $2");
  const deler = [kjent ? KONVENSJONER[kjent]!.navn : skill, art[1] ? `protokoll ${art[1]}` : "", `artikkel ${nr}`, p && erEngelsk(p) ? "(engelsk)" : ""];
  return { korttittel: lov.korttittel, paragraf: deler.filter(Boolean).join(" ") };
}

function personopplysningsloven(): Lov | undefined {
  return hentIndeks()?.lover.find((l) => l.refid === POPL_REFID || l.dokid === `NL/${POPL_REFID}`) ?? finnLov("personopplysningsloven");
}

function gdprMangler(nr: string): string {
  return (
    `Teksten i personvernforordningen (GDPR) artikkel ${nr} finnes ikke i lovdatabasen på denne maskinen. ` +
    "Forordningen gjelder som norsk lov etter personopplysningsloven § 1. " +
    `Les artikkelen på Lovdata: https://lovdata.no/${POPL_REFID}/gdpr/a${nr}. Ikke siter den ordrett før ordlyden er kontrollert. ` +
    "Er lovdatabasen gammel, kan brukeren oppdatere den under «Lovsøk»."
  );
}

const IKKE_LOV =
  "Lovdatabasen har bare lover, ikke forskrifter, rundskriv eller EU-forordninger (unntaket er personvernforordningen: bruk «personvernforordningen» og «artikkel 6»). " +
  "Bruk sok_lov for å finne riktig navn. En forskrift må brukeren kontrollere på lovdata.no.";

/**
 * Id-en grensesnittet sender tilbake for å åpne paragrafen: den rå id-en fra Lovdata («§14», «v22c/a30»). Noen få
 * id-er står to ganger i samme lov (engelsk og norsk tekst med samme id, for eksempel «ctt/a1»). Da får nummer to og
 * utover «~2», «~3», så hvert treff åpner akkurat sin tekst.
 */
function paragrafId(lov: Lov, p: Paragraf): string {
  let n = 0;
  for (const x of lov.paragrafer) {
    if (x.navn === p.navn) n++;
    if (x === p) break;
  }
  return n > 1 ? `${p.navn}~${n}` : p.navn;
}

/** Paragrafen med nøyaktig denne id-en (som `paragrafId` gir den), eller undefined. */
function medId(lov: Lov, id: string): Paragraf | undefined {
  const m = /^(.+?)(?:~(\d+))?$/.exec(id.trim());
  if (!m) return undefined;
  const nr = m[2] ? Number(m[2]) : 1;
  for (const lik of [(x: Paragraf) => x.navn === m[1], (x: Paragraf) => x.navn.toLowerCase() === m[1]!.toLowerCase()]) {
    const alle = lov.paragrafer.filter(lik);
    if (alle.length) return alle[nr - 1];
  }
  return undefined;
}

/**
 * Artikkel `nr` i loven, eventuelt i en bestemt konvensjon og protokoll. Står samme nummer i flere konvensjoner eller på
 * flere språk, foretrekkes den norske teksten og selve konvensjonen framfor protokollene.
 */
function finnArtikkel(lov: Lov, nr: string, valg: { kjent?: string; prefiks?: string; protokoll?: string; engelsk?: boolean } = {}): Paragraf | undefined {
  const re = new RegExp(`^(?:(.*?)/)?(?:p(\\d+)/)?a${nr}$`, "i");
  // Et prefiks fra visningsformen («pl2 artikkel 10») brukes bare når loven har det.
  const prefiks = valg.prefiks && lov.paragrafer.some((x) => konvensjonFor(x.navn).prefiks === valg.prefiks) ? valg.prefiks : undefined;
  const kandidater = lov.paragrafer.filter((x) => {
    const m = re.exec(x.navn);
    if (!m) return false;
    if (valg.kjent && konvensjonFor(x.navn).kjent !== valg.kjent) return false;
    if (prefiks && konvensjonFor(x.navn).prefiks !== prefiks) return false;
    return valg.protokoll ? m[2] === valg.protokoll : true;
  });
  const rang = (x: Paragraf) => (erEngelsk(x) !== Boolean(valg.engelsk) ? 2 : 0) + (!valg.protokoll && /\/p\d+\//i.test(x.navn) ? 1 : 0);
  return kandidater.sort((a, b) => rang(a) - rang(b))[0];
}

/**
 * Artikkelnummeret slik id-ene har det: «6», «§ 6», «artikkel 6», «art. 6», «Art 6 nr. 1 bokstav f», «a6» og «gdpr/a6»
 * → «6». Også «3a», «45 bis» → «45bis» og romertall som «artikkel I» → «I». Ellers null.
 */
function artikkelId(paragraf: string): string | null {
  const m = /^\s*(?:gdpr\/a|a|art(?:ikkel|\.)?\s*|§\s*)?(\d+)(?:\s?(bis|ter|quater)\b|([a-z])\b)?/i.exec(paragraf);
  if (m) return `${m[1]}${(m[2] ?? m[3] ?? "").toLowerCase()}`;
  const romersk = /^\s*art(?:ikkel|\.)?\s*([ivxlc]+)\b/i.exec(paragraf);
  return romersk ? romersk[1]!.toUpperCase() : null;
}

/**
 * Visningsformen fra søket tilbake til delene: «EMK protokoll 1 artikkel 10 (engelsk)» → konvensjonen, protokollen,
 * nummeret og språket. Det som ikke er en visningsform, gis uendret videre i `rest`.
 */
function tolkVisning(paragraf: string): { rest: string; kjent?: string; prefiks?: string; protokoll?: string; engelsk: boolean } {
  const engelsk = /\(engelsk\)\s*$/i.test(paragraf);
  let rest = paragraf.replace(/\s*\(engelsk\)\s*$/i, "").trim();
  let kjent: string | undefined;
  let prefiks: string | undefined;
  for (const [k, v] of Object.entries(KONVENSJONER)) {
    if (rest.toLowerCase().startsWith(`${v.navn.toLowerCase()} `)) {
      kjent = k;
      rest = rest.slice(v.navn.length + 1).trim();
      break;
    }
  }
  // Prefikset fra Lovdata når konvensjonen ikke har et kjent navn: «pl2 artikkel 10», «oad protokoll 1 artikkel 2».
  const ukjent = kjent ? null : /^(\p{L}[\p{L}\p{N}]*)\s+((?:protokoll|prot\.?|art(?:ikkel|\.)?)\s*.*)$/iu.exec(rest);
  if (ukjent && !/^(protokoll|prot|art|artikkel)$/i.test(ukjent[1]!)) {
    prefiks = ukjent[1]!.toLowerCase();
    rest = ukjent[2]!;
  }
  const p = /^(?:protokoll|prot\.?|p)\s*(\d+)\s*,?\s*(.*)$/i.exec(rest);
  return { rest: p ? p[2]! : rest, ...(kjent ? { kjent } : {}), ...(prefiks ? { prefiks } : {}), ...(p ? { protokoll: p[1]! } : {}), engelsk };
}

function oppslag(lov: Lov, p: Paragraf): ParagrafOppslag {
  const vist = visning(lov, p.navn, p);
  const gdpr = vist.korttittel === "Personvernforordningen";
  return {
    lov: gdpr ? PERSONVERNFORORDNINGEN : lov.tittel,
    lovnokkel: lovnokkel(lov),
    korttittel: vist.korttittel,
    paragraf: vist.paragraf,
    overskrift: p.overskrift,
    tekst: p.tekst,
    lenke: lovdataLenke(lov, p.navn),
    sistEndret: lov.sistEndret,
    merknad: kraftmerknad(lov),
  };
}

/**
 * Henter én paragraf. Artikler i personvernforordningen slås opp med «personvernforordningen», «GDPR» eller
 * «personopplysningsloven» og «artikkel 6» / «art. 6» (også «GDPR art.» + «6», slik `leiv lov vis gdpr art. 6` gir det).
 * Andre konvensjoner med navnet («EMK», «barnekonvensjonen») eller loven de står i («menneskerettsloven», «artikkel 10»).
 * Den rå id-en fra søket («v22c/a30», «§14») virker også, og prøves først.
 */
export function hentParagraf(lovnavn: string, paragraf: string): ParagrafOppslag | { feil: string } {
  const r = finnParagraf(lovnavn, paragraf);
  return "feil" in r ? r : oppslag(r.lov, r.p);
}

/**
 * «leiv lov vis <lov> <§>»: argumentene leses som én henvisning («offentleglova § 14», «Grunnloven § 100», «gdpr art. 6»,
 * «EMK P1-1»). Virker ikke det, er det siste ordet paragrafen og resten loven («menneskerettsloven emkn/a10»). Et «§»,
 * «art.» eller «artikkel» til slutt i lovnavnet hører da til paragrafen.
 */
export function hentParagrafFraTekst(ord: string[]): ParagrafOppslag | { feil: string } {
  const deler = ord.flatMap((o) => o.trim().split(/\s+/)).filter(Boolean);
  if (deler.length < 2 && !tolkHenvisning(deler.join(" "))) {
    return { feil: "Skriv både loven og paragrafen, for eksempel «leiv lov vis forvaltningsloven 24» eller «leiv lov vis offentleglova § 14»." };
  }
  const henvisning = tolkHenvisning(deler.join(" "));
  const somHenvisning = henvisning ? hentParagraf(henvisning.lov, henvisning.paragraf) : undefined;
  if (somHenvisning && !("feil" in somHenvisning)) return somHenvisning;
  const sist = deler.at(-1)!;
  // «art» må være et eget ord, så «…fart» ikke mister slutten.
  const merke = /^(.*?)(?:\s*(§+)|\s+(art\.?|artikkel))$/i.exec(deler.slice(0, -1).join(" "));
  const lov = merke ? merke[1]! : deler.slice(0, -1).join(" ");
  const paragraf = merke?.[3] ? `artikkel ${sist}` : sist;
  const direkte = lov ? hentParagraf(lov, paragraf) : undefined;
  if (direkte && !("feil" in direkte)) return direkte;
  return somHenvisning ?? direkte ?? { feil: `Fant ingen paragraf i «${deler.join(" ")}».` };
}

function finnParagraf(lovnavn: string, paragraf: string): { lov: Lov; p: Paragraf } | { feil: string } {
  if (!hentIndeks()) return { feil: LOVDATA_MANGLER };
  const helt = norm(lovnavn);
  const medOrd = /^(.*?)\s+(?:art\.?|artikkel)$/.exec(helt);
  const navnet = medOrd ? medOrd[1]! : helt;
  // «Personvernforordningen (GDPR)», «EUs personvernforordning» og «den generelle personvernforordningen» er samme navn.
  const kjerne = navnet.replace(/\s*\((gdpr|pvf)\)$/, "").replace(/^(eus|den) /, "").replace(/^generelle? /, "");
  const gdpr = GDPR_NAVN.has(navnet) || GDPR_NAVN.has(kjerne);
  const konvensjon = gdpr ? undefined : finnKonvensjon(navnet);
  // Visningsformen («EMK artikkel 10», «protokoll 1 artikkel 1», «artikkel 1 (engelsk)») virker like godt som id-en.
  const vist = tolkVisning(paragraf);
  const nr = artikkelId(vist.rest);
  const merket = Boolean(vist.kjent || vist.protokoll || vist.engelsk) || /^\s*(art|gdpr\/)/i.test(vist.rest);
  const artikkel = nr !== null && (gdpr || Boolean(medOrd) || Boolean(konvensjon) || merket);
  const valg = { kjent: konvensjon?.kjent ?? vist.kjent, prefiks: vist.prefiks, protokoll: vist.protokoll, engelsk: vist.engelsk };

  // Rå id fra søket først (eksakt treff), i loven navnet viser til.
  const lovForId = gdpr ? personopplysningsloven() : konvensjon?.lov ?? finnLovMedForslag(medOrd ? navnet : lovnavn).lov;
  const eksakt = lovForId && paragraf.trim() ? medId(lovForId, paragraf) : undefined;
  if (lovForId && eksakt) return { lov: lovForId, p: eksakt };

  if (gdpr) {
    if (!nr) return { feil: `Skriv hvilken artikkel i personvernforordningen du vil ha, f.eks. «artikkel 6».` };
    const popl = personopplysningsloven();
    const artikler = popl?.paragrafer.filter((x) => /^gdpr\/a\d+$/i.test(x.navn)) ?? [];
    const p = artikler.find((x) => x.navn.toLowerCase() === `gdpr/a${nr}`);
    if (p && popl) return { lov: popl, p };
    if (!artikler.length) return { feil: gdprMangler(nr) };
    return { feil: `Fant ikke artikkel ${nr} i personvernforordningen. Den har artikkel 1 til ${artikler.length}.` };
  }

  if (konvensjon) {
    const navn = KONVENSJONER[konvensjon.kjent]!.navn;
    if (!nr) return { feil: `Skriv hvilken artikkel i ${navn} du vil ha, f.eks. «artikkel 1».` };
    const p = finnArtikkel(konvensjon.lov, nr, valg);
    if (p) return { lov: konvensjon.lov, p };
    return { feil: `Fant ikke ${vist.protokoll ? `protokoll ${vist.protokoll} ` : ""}artikkel ${nr} i ${navn} (${lovnavnUtenPunktum(konvensjon.lov)}).` };
  }

  const { lov, forslag } = finnLovMedForslag(medOrd && artikkel ? navnet : lovnavn);
  if (!lov) {
    const mente = forslag.length ? ` Mente du ${forslag.map((l) => `«${(l.korttittel || l.tittel).split(/\s+[-–]\s+/)[0]}»`).join(", ")}?` : "";
    return { feil: `Fant ingen gjeldende lov som heter «${lovnavn}».${mente} ${IKKE_LOV}` };
  }
  if (artikkel) {
    const p = finnArtikkel(lov, nr!, valg);
    if (p) return { lov, p };
    if (lov.refid === POPL_REFID) return { feil: gdprMangler(nr!) };
    const harArtikler = lov.paragrafer.some((x) => /(^|\/)a\d+$/i.test(x.navn));
    const hint = harArtikler ? "" : ` Loven har paragrafer, ikke artikler. Prøv «${nr}» uten «artikkel».`;
    return { feil: `Fant ikke artikkel ${nr} i ${lovnavnUtenPunktum(lov)}.${hint}` };
  }
  // Norske Lov vises og siteres som «5-1-1» (bok, kapittel, artikkel).
  const nl = /^\s*(\d+)-(\d+)-(\d+)\s*$/.exec(paragraf);
  const nlArtikkel = nl ? medId(lov, `b${nl[1]}/k${nl[2]}/a${nl[3]}`) : undefined;
  if (nlArtikkel) return { lov, p: nlArtikkel };
  const navn = normParagraf(paragraf);
  const p = lov.paragrafer.find((x) => x.navn.toLowerCase() === navn.toLowerCase());
  if (!p) {
    const paragrafer = lov.paragrafer.filter((x) => x.navn.startsWith("§"));
    const omfang = paragrafer.length ? ` Loven har ${paragrafer.length} paragrafer (fra ${paragrafer[0]!.navn.replace("§", "§ ")} til ${paragrafer.at(-1)!.navn.replace("§", "§ ")}).` : "";
    return { feil: `Fant ikke ${navn.replace("§", "§ ")} i ${lovnavnUtenPunktum(lov)}.${omfang}` };
  }
  return { lov, p };
}

export interface Soketreff {
  /**
   * Den rå id-en fra Lovdata, slik den er lagret («§14», «v22c/a30», «gdpr/a6»). Send den som `p` til
   * GET /api/lov/paragraf (eller `hentParagraf`) for å åpne akkurat dette treffet. Se `paragrafId`.
   */
  id: string;
  lov: string;
  /**
   * Entydig nøkkel for loven: refid, eller «refid#korttittel» når to lover har samme refid (Grunnloven på
   * bokmål og nynorsk). Send den som `lov` til GET /api/lov/paragraf sammen med `id` som `p`.
   */
  lovnokkel: string;
  korttittel: string;
  /**
   * Visningsformen: «§ 14», «artikkel 6», «EMK artikkel 10», «SCE-forordningen artikkel 30», og «pl2 artikkel 10» når
   * loven har samme artikkelnummer i flere forordninger.
   */
  paragraf: string;
  overskrift: string;
  utdrag: string;
  lenke: string;
  merknad: string;
  poeng: number;
}

/** Lovens korttittel (eller tittel) uten punktum til slutt, så feilmeldinger ikke får «Grl..» eller «m.v..». */
const lovnavnUtenPunktum = (lov: { korttittel?: string; tittel: string }): string => (lov.korttittel || lov.tittel).replace(/\.+$/, "");

export const LOVDATA_MANGLER =
  "Lovdatabasen er ikke lastet ned ennå. Be brukeren åpne «Lovsøk» i Leiv og trykke «Last ned lovdata», eller kjøre `leiv lov oppdater`.";

/**
 * Tolker søket som en henvisning: «offentleglova § 14», «offl. § 14», «fvl § 11», «GDPR art. 6», «EMK artikkel 10»,
 * «EMK protokoll 1 artikkel 1», «EMK P1-1», «offentleglova 14» og «§ 14 offentleglova». Gir lovnavnet og paragrafen
 * slik `hentParagraf` vil ha dem, eller null.
 */
function tolkHenvisning(sporring: string): { lov: string; paragraf: string } | null {
  const s = sporring.trim().replace(/\s+/g, " ");
  // «EMK P1-1» og «P1-1» (protokoll 1 artikkel 1), slik tilleggsprotokollene til EMK ofte skrives.
  const kortform = /^(?:(.+?)\s+)?P\s?(\d+)\s?-\s?(\d+)$/iu.exec(s);
  if (kortform) {
    const lov = (kortform[1] ?? "EMK").trim().replace(/[.,:]+$/, "").trim();
    return lov ? { lov, paragraf: `protokoll ${kortform[2]} artikkel ${kortform[3]}` } : null;
  }
  const nummer = String.raw`(\d+\s?[a-z]?(?:\s?-\s?\d+\s?[a-z]?)?)`;
  const tegn = String.raw`(§+|art(?:ikkel|\.)?|artikkel)`;
  const forst = new RegExp(String.raw`^(.+?)\s*${tegn}\s*${nummer}(?![\p{L}\p{N}])`, "iu").exec(s);
  const bak = new RegExp(String.raw`^${tegn}\s*${nummer}(?![\p{L}\p{N}])\s+(.+)$`, "iu").exec(s);
  const uten = new RegExp(String.raw`^(\p{L}[\p{L}\p{N}.\- ]*?)\s+${nummer}$`, "iu").exec(s);
  let lov: string;
  let merke: string;
  let nr: string;
  if (forst) [, lov, merke, nr] = forst as unknown as [string, string, string, string];
  else if (bak) [, merke, nr, lov] = bak as unknown as [string, string, string, string];
  else if (uten) [, lov, nr, merke] = [uten[0], uten[1]!, uten[2]!, "§"];
  else return null;
  lov = lov.trim().replace(/[.,:]+$/, "").trim();
  // «EMK protokoll 1 artikkel 1»: protokollen hører til artikkelen, ikke til lovnavnet.
  const protokoll = merke.startsWith("§") ? null : /^(.+?)\s*,?\s+(?:protokoll|prot\.?|p)\s?(?:nr\.?\s*)?(\d+)$/iu.exec(lov);
  if (protokoll) lov = protokoll[1]!.trim().replace(/[.,:]+$/, "").trim();
  if (!lov || lov.length > 120) return null;
  nr = nr.replace(/\s+/g, "");
  if (protokoll) return { lov, paragraf: `protokoll ${protokoll[2]} artikkel ${nr}` };
  return { lov, paragraf: merke.startsWith("§") ? nr : `artikkel ${nr}` };
}

/* ---------- Fritekstsøk ---------- */

/**
 * Ordene i alle paragrafene, slått opp én gang per indeks, så hvert søk bare teller (kontrollert mot de 753 lovene:
 * bygget tar under et sekund, og et søk noen få millisekunder). Hvert ord har en grunnform (src/grunnform.ts), så bokmål
 * og nynorsk og bøyde former regnes som samme ord.
 */
interface Sokeindeks {
  /** Ordene slik de står, med små bokstaver. Id-en er plassen i lista. */
  ord: string[];
  ordId: Map<string, number>;
  /** Grunnformen til hvert ord, som plass i `former`. */
  formAv: Int32Array;
  former: string[];
  formId: Map<string, number>;
  /** Hvor mange paragrafer hver grunnform står i. */
  formAntall: Int32Array;
  /** Ordene i alle paragrafene etter hverandre, overskriften først. */
  strom: Int32Array;
  /** Hvor hver paragraf begynner i `strom` (med én plass til slutt), og hvor overskriften slutter. */
  start: Int32Array;
  hodeSlutt: Int32Array;
  /** Loven og paragrafen: plassene i `indeks.lover` og i lovens `paragrafer`. */
  lovNr: Int32Array;
  parNr: Int32Array;
  /** Ordene i navnene på hver lov (korttittel, forkortelse og tittel), som [ord, grunnform]. */
  lovnavn: [string, string][][];
}

const sokeindekser = new WeakMap<Indeks, Sokeindeks>();

/** Om et tegn er en bokstav eller et tall (\p{L} og \p{N}), slått opp én gang per tegn: raskere enn split med regex. */
const tegnklasse = new Uint8Array(65536);
function erOrdtegn(c: number): boolean {
  let k = tegnklasse[c]!;
  if (!k) tegnklasse[c] = k = /[\p{L}\p{N}]/u.test(String.fromCharCode(c)) ? 1 : 2;
  return k === 1;
}

/** Kaller `f` for hvert ord i teksten, med små bokstaver (som `ordI`). */
function forHvertOrd(tekst: string, f: (ord: string) => void): void {
  const t = tekst.toLowerCase();
  let fra = -1;
  for (let k = 0; k < t.length; k++) {
    if (erOrdtegn(t.charCodeAt(k))) {
      if (fra < 0) fra = k;
    } else if (fra >= 0) {
      f(t.slice(fra, k));
      fra = -1;
    }
  }
  if (fra >= 0) f(t.slice(fra));
}

/**
 * Et paragrafnummer med bindestrek («14-9», «12 A-2», «17A-1») er ett søkeord. Ellers ble «14-9» to tall som
 * kunne stå hvor som helst i paragrafen.
 */
const PARAGRAFNUMMER = /(?<![\p{L}\p{N}])(\d{1,3}) ?([a-z])?-(\d{1,3}[a-z]?)(?![\p{L}\p{N}])/giu;
const paragrafnummer = (m: RegExpMatchArray): string => `${m[1]}${(m[2] ?? "").toLowerCase()}-${m[3]!.toLowerCase()}`;

/** Søkeordene i rekkefølge, med små bokstaver (som `ordI`), men paragrafnumre med bindestrek som ett ord. */
function sokeordI(sporring: string): string[] {
  const ut: string[] = [];
  let rest = 0;
  for (const m of sporring.matchAll(PARAGRAFNUMMER)) {
    ut.push(...ordI(sporring.slice(rest, m.index)), paragrafnummer(m));
    rest = m.index + m[0].length;
  }
  ut.push(...ordI(sporring.slice(rest)));
  return ut;
}

/*
 * Søkeindeksen lagres ved siden av indeks.json. MCP-serveren er en egen prosess per samtale, og uten filen
 * bygget hver samtale indeksen på nytt ved første søk (om lag ett sekund). Filen gjelder bare for den indeks.json den er
 * bygget fra (endret og størrelse), og bare så lenge reglene for ord og grunnformer er de samme (`SOKEREGLER`).
 */
const SOKEFIL = () => path.join(stier.lovdata, "sokeindeks.bin");
const SOKEFORMAT = 1;
/** Et fingeravtrykk av reglene: endres grunnformene eller ordene i søket, bygges indeksen på nytt. */
const SOKEREGLER = () =>
  [SOKEFORMAT, ...["farleg", "skolevegen", "følgjande", "lærarane", "myndigheita", "arbeidslause", "kvalitetene"].map(grunnform), ...sokeordI("§ 14-9, 12 A-2 og 17A-1")].join(
    " ",
  );
const TABELLER = ["formAv", "formAntall", "strom", "start", "hodeSlutt", "lovNr", "parNr"] as const;

function lagreSokeindeks(s: Sokeindeks, kilde: { endret: number; storrelse: number }): void {
  try {
    const tabeller = TABELLER.map((n) => s[n]);
    const json = Buffer.from(JSON.stringify({ regler: SOKEREGLER(), ...kilde, ord: s.ord, former: s.former, lengder: tabeller.map((t) => t.length) }));
    const hode = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
    const lengde = Buffer.alloc(4);
    lengde.writeUInt32LE(hode.length);
    const midlertidig = `${SOKEFIL()}.${process.pid}.tmp`;
    fs.writeFileSync(midlertidig, Buffer.concat([lengde, hode, ...tabeller.map((t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength))]));
    fs.renameSync(midlertidig, SOKEFIL());
  } catch {
    // Kan ikke filen skrives, bygges indeksen ved første søk som før.
  }
}

function lesSokeindeks(i: Indeks, kilde: { endret: number; storrelse: number }): Sokeindeks | null {
  try {
    const b = fs.readFileSync(SOKEFIL());
    const hodelengde = b.readUInt32LE(0);
    const hode = JSON.parse(b.subarray(4, 4 + hodelengde).toString("utf8")) as {
      regler: string;
      endret: number;
      storrelse: number;
      ord: string[];
      former: string[];
      lengder: number[];
    };
    if (hode.regler !== SOKEREGLER() || hode.endret !== kilde.endret || hode.storrelse !== kilde.storrelse) return null;
    let plass = 4 + hodelengde;
    const tabeller = hode.lengder.map((n) => {
      const t = new Int32Array(n);
      Buffer.from(t.buffer).set(b.subarray(plass, plass + n * 4));
      plass += n * 4;
      return t;
    });
    const [formAv, formAntall, strom, start, hodeSlutt, lovNr, parNr] = tabeller as [Int32Array, Int32Array, Int32Array, Int32Array, Int32Array, Int32Array, Int32Array];
    const paragrafer = i.lover.reduce((sum, l) => sum + l.paragrafer.length, 0);
    if (plass !== b.length || formAv.length !== hode.ord.length || lovNr.length !== paragrafer || start.length !== paragrafer + 1) return null;
    return {
      ord: hode.ord,
      ordId: new Map(hode.ord.map((o, n) => [o, n])),
      formAv,
      former: hode.former,
      formId: new Map(hode.former.map((f, n) => [f, n])),
      formAntall,
      strom,
      start,
      hodeSlutt,
      lovNr,
      parNr,
      lovnavn: lovnavnI(i),
    };
  } catch {
    return null;
  }
}

/** Ordene i navnene på hver lov (korttittel, forkortelse og tittel), som [ord, grunnform]. */
const lovnavnI = (i: Indeks): [string, string][][] => i.lover.map((l) => ordI(navnPaLov(l).join(" ")).map((o) => [o, grunnform(o)] as [string, string]));

function sokeindeks(i: Indeks): Sokeindeks {
  const ferdig = sokeindekser.get(i);
  if (ferdig) return ferdig;
  const kilde = minne?.indeks === i ? { endret: minne.endret, storrelse: minne.storrelse } : null;
  const lagret = kilde ? lesSokeindeks(i, kilde) : null;
  if (lagret) {
    sokeindekser.set(i, lagret);
    return lagret;
  }
  const ordId = new Map<string, number>();
  const ord: string[] = [];
  const formAv: number[] = [];
  const formId = new Map<string, number>();
  const former: string[] = [];
  const strom: number[] = [];
  const start: number[] = [];
  const hodeSlutt: number[] = [];
  const lovNr: number[] = [];
  const parNr: number[] = [];
  const leggOrd = (o: string) => {
    let id = ordId.get(o);
    if (id === undefined) {
      id = ord.length;
      ordId.set(o, id);
      ord.push(o);
      const g = grunnform(o);
      let f = formId.get(g);
      if (f === undefined) {
        f = former.length;
        formId.set(g, f);
        former.push(g);
      }
      formAv.push(f);
    }
    strom.push(id);
  };
  // Ordene, og paragrafnumrene med bindestrek som egne ord i tillegg («§ 14-9» gir 14, 9 og 14-9).
  const legg = (tekst: string) => {
    forHvertOrd(tekst, leggOrd);
    if (/\d ?[a-zA-Z]?-\d/.test(tekst)) for (const m of tekst.matchAll(PARAGRAFNUMMER)) leggOrd(paragrafnummer(m));
  };
  i.lover.forEach((lov, l) =>
    lov.paragrafer.forEach((p, n) => {
      start.push(strom.length);
      // Paragrafens eget nummer står først i overskriften, så «midlertidig stilling 14-9» finner § 14-9.
      const eget = /^§+\s*(\d+\s?[a-z]?(?:-\d+[a-z]?)?)$/i.exec(p.navn.trim())?.[1]?.replace(/\s+/g, "").toLowerCase();
      if (eget) leggOrd(eget);
      legg(p.overskrift);
      hodeSlutt.push(strom.length);
      legg(p.tekst);
      lovNr.push(l);
      parNr.push(n);
    }),
  );
  start.push(strom.length);
  const s: Sokeindeks = {
    ord,
    ordId,
    formAv: Int32Array.from(formAv),
    former,
    formId,
    formAntall: new Int32Array(former.length),
    strom: Int32Array.from(strom),
    start: Int32Array.from(start),
    hodeSlutt: Int32Array.from(hodeSlutt),
    lovNr: Int32Array.from(lovNr),
    parNr: Int32Array.from(parNr),
    lovnavn: lovnavnI(i),
  };
  const sist = new Int32Array(former.length).fill(-1);
  for (let p = 0; p < s.lovNr.length; p++) {
    for (let k = s.start[p]!; k < s.start[p + 1]!; k++) {
      const f = s.formAv[s.strom[k]!]!;
      if (sist[f] !== p) {
        sist[f] = p;
        s.formAntall[f]!++;
      }
    }
  }
  sokeindekser.set(i, s);
  if (kilde) lagreSokeindeks(s, kilde);
  return s;
}

/**
 * Bygger søkeindeksen i bakgrunnen, så første søk på Lovsøk ikke venter på den (om lag ett sekund) og ikke
 * stopper tjeneren mens den bygges. Gjør ingenting når lovdataene ikke er lastet ned.
 */
export function forvarmLovsok(etter = 2000): void {
  const t = setTimeout(() => {
    try {
      const i = hentIndeks();
      if (i) sokeindeks(i);
    } catch {
      // Søket bygger indeksen selv ved første søk.
    }
  }, etter);
  t.unref?.();
}

/** Høyst så mange søkeord teller (fire treffmåter per ord i en 32-biters maske). */
const MAKS_SOKEORD = 8;
/** Sammensatte ord deles bare når ordet selv er sjeldent: «skoleskyss» → skole + skyss, men ikke «personopplysninger». */
const DEL_UNDER = 50;
/** Treffmåtene, i rekkefølgen bitene har for hvert søkeord. */
const HEL = 0;
const DELORD = 1;
const FORSTE = 2;
const ANDRE = 3;

interface Sokeord {
  /** Ordet slik det er skrevet, med små bokstaver. */
  ord: string;
  form: string;
  /** Korte ord (under fire bokstaver) og tall må stå som egne ord: «art» skal ikke treffe «luftfartøy», «14» ikke «2014». */
  kort: boolean;
  tall: boolean;
  /** Delene når ordet er sammensatt og sjeldent. */
  deler: [string, string] | null;
  /** Hvor sjeldne treffene er (idf): hel form, delene sammen, og som del av et lengre ord. */
  vekt: { hel: number; deler: number; delord: number };
}

/**
 * Hvordan hvert søkeord står i en paragraf, i fallende rekkefølge: som eget ord i en eller annen form (farlig, farleg,
 * farlige), med alle delene som egne ord (skole og skyss for «skoleskyss»), eller bare inne i et lengre ord (brannfarlig).
 */
const TREFFVEKT = { hel: 1, deler: 0.9, delord: 0.35 };

function sokeord(sporring: string, s: Sokeindeks): Sokeord[] {
  const antall = s.lovNr.length;
  const idf = (df: number) => Math.log(1 + antall / (1 + df));
  const df = (form: string) => {
    const f = s.formId.get(form);
    return f === undefined ? 0 : s.formAntall[f]!;
  };
  const ut: Sokeord[] = [];
  const sett = new Set<string>();
  for (const o of sokeordI(sporring.normalize("NFC"))) {
    if (ut.length >= MAKS_SOKEORD) break;
    if ((o.length <= 2 && !/^\d+$/.test(o)) || STOPPORD.has(o)) continue;
    const form = grunnform(o);
    if (sett.has(form)) continue;
    sett.add(form);
    const tall = /^\d+$/.test(o) || /^\d+[a-z]?-\d/.test(o);
    const kort = o.length < 4 || tall;
    const deler = !kort && df(form) < DEL_UNDER ? delSammensatt(o, (g) => df(g) > 0) : null;
    const delordDf = kort || form.length < 4 ? 0 : s.former.reduce((sum, g, f) => (g !== form && g.includes(form) ? sum + s.formAntall[f]! : sum), 0);
    ut.push({
      ord: o,
      form,
      kort,
      tall,
      deler,
      vekt: { hel: idf(df(form)), deler: deler ? idf(Math.min(df(deler[0]), df(deler[1]))) : 0, delord: idf(Math.min(delordDf, antall)) },
    });
  }
  return ut;
}

/** Bitmasken per ord i ordforrådet: hvilke søkeord ordet treffer, og hvordan (HEL, DELORD, FORSTE, ANDRE). */
function treffmaske(ordene: Sokeord[], s: Sokeindeks): Uint32Array {
  const maske = new Uint32Array(s.ord.length);
  ordene.forEach((t, n) => {
    const bit = (m: number) => (1 << (n * 4 + m)) >>> 0;
    for (let id = 0; id < s.ord.length; id++) {
      const o = s.ord[id]!;
      const g = s.former[s.formAv[id]!]!;
      if (t.kort) {
        if (o === t.ord || (o.length < 4 && g === t.form)) maske[id] = (maske[id]! | bit(HEL)) >>> 0;
        continue;
      }
      // Et kort ord treffes bare når det er helt likt: «fører» og «føre» har grunnformen «før», men skal ikke treffe «før».
      if (g === t.form && (o.length >= 4 || o === t.ord)) maske[id] = (maske[id]! | bit(HEL)) >>> 0;
      else if (t.form.length >= 4 && (g.includes(t.form) || o.includes(t.ord))) maske[id] = (maske[id]! | bit(DELORD)) >>> 0;
      if (t.deler && g === t.deler[0]) maske[id] = (maske[id]! | bit(FORSTE)) >>> 0;
      if (t.deler && g === t.deler[1]) maske[id] = (maske[id]! | bit(ANDRE)) >>> 0;
    }
  });
  return maske;
}

/** Søkeordene som står i lovens navn («personopplysninger» i Personopplysningsloven), som hel form eller del av et ord. */
function iLovnavn(ordene: Sokeord[], navn: [string, string][]): boolean[] {
  return ordene.map((t) =>
    navn.some(([o, g]) => (t.kort ? o === t.ord : g === t.form || (t.form.length >= 4 && g.includes(t.form)) || (!!t.deler && g === t.deler[1]))),
  );
}

export function sokLov(soket: string, maks = 8): Soketreff[] | { feil: string } {
  const i = hentIndeks();
  if (!i) return { feil: LOVDATA_MANGLER };
  // «å» kan komme som a + ring (NFD) fra filnavn på Mac og noen PDF-er.
  const sporring = soket.normalize("NFC");

  // En henvisning («offentleglova § 14», «GDPR art. 6») gir paragrafen som første treff.
  const henvisning = tolkHenvisning(sporring);
  const direkte = henvisning ? finnParagraf(henvisning.lov, henvisning.paragraf) : null;
  const forst: Soketreff[] = [];
  if (direkte && !("feil" in direkte)) {
    const o = oppslag(direkte.lov, direkte.p);
    forst.push({
      id: paragrafId(direkte.lov, direkte.p),
      lov: direkte.lov.tittel,
      lovnokkel: o.lovnokkel,
      korttittel: o.korttittel,
      paragraf: o.paragraf,
      overskrift: o.overskrift,
      utdrag: utdrag(o.tekst),
      lenke: o.lenke,
      merknad: o.merknad,
      poeng: 1000,
    });
  }

  // Tall beholdes som søkeord (de må stå som egne ord), og «§» og stoppord fjernes.
  const s = sokeindeks(i);
  const ordene = sokeord(sporring, s);
  if (!ordene.length) return forst;
  const maske = treffmaske(ordene, s);
  const biter = ordene.length * 4;
  const antall = new Int32Array(biter);
  const iHode = new Uint8Array(biter);
  const lovtreff = new Map<number, boolean[]>();
  const bareTall = ordene.every((t) => t.tall);
  const kandidater: { p: number; dekning: number; relevans: number }[] = [];
  for (let p = 0; p < s.lovNr.length; p++) {
    let funnet = false;
    const hode = s.hodeSlutt[p]!;
    for (let k = s.start[p]!; k < s.start[p + 1]!; k++) {
      const m = maske[s.strom[k]!]!;
      if (!m) continue;
      if (!funnet) {
        funnet = true;
        antall.fill(0);
        iHode.fill(0);
      }
      for (let b = 0; b < biter; b++) {
        if (!((m >>> b) & 1)) continue;
        antall[b]!++;
        if (k < hode) iHode[b] = 1;
      }
    }
    if (!funnet) continue;
    const l = s.lovNr[p]!;
    let navn = lovtreff.get(l);
    if (!navn) lovtreff.set(l, (navn = iLovnavn(ordene, s.lovnavn[l]!)));
    // Dekning: hvor mange av søkeordene paragrafen har (et delord teller halvt). Den avgjør rekkefølgen først, så treff på
    // alle ordene kommer foran treff på ett, og hele ord foran delord. Relevansen skiller paragrafer med samme dekning.
    let dekning = 0;
    let relevans = 0;
    let iTeksten = false;
    ordene.forEach((t, n) => {
      const b = n * 4;
      let vekt = 0;
      let tf = 0;
      let overskrift = false;
      let idf = 0;
      if (antall[b + HEL]) [vekt, tf, overskrift, idf] = [TREFFVEKT.hel, antall[b + HEL]!, !!iHode[b + HEL], t.vekt.hel];
      else if (antall[b + FORSTE] && antall[b + ANDRE]) {
        [vekt, tf, idf] = [TREFFVEKT.deler, Math.min(antall[b + FORSTE]!, antall[b + ANDRE]!), t.vekt.deler];
        overskrift = !!iHode[b + FORSTE] && !!iHode[b + ANDRE];
      } else if (antall[b + DELORD]) [vekt, tf, overskrift, idf] = [TREFFVEKT.delord, antall[b + DELORD]!, !!iHode[b + DELORD], t.vekt.delord];
      // Et tall alene gjør ikke paragrafen til et treff («6» i «§ 6-1»), med mindre søket bare er tall.
      if (vekt && (!t.tall || bareTall)) iTeksten = true;
      dekning += vekt >= TREFFVEKT.deler ? 1 : vekt > 0 || navn![n] ? 0.5 : 0;
      relevans += vekt * idf * (1 + Math.log(1 + tf) + (overskrift ? 1.5 : 0)) + (navn![n] ? 0.5 * t.vekt.hel : 0);
    });
    if (!iTeksten) continue;
    // Lover som ikke er i kraft, kommer etter gjeldende lover med samme dekning.
    if (kraftstatus(i.lover[l]!.ikraft ?? "") === "ikke-i-kraft") {
      dekning = Math.max(0, dekning - 0.25);
      relevans *= 0.6;
    }
    kandidater.push({ p, dekning, relevans });
  }
  kandidater.sort((a, b) => b.dekning - a.dekning || b.relevans - a.relevans);

  const treff: Soketreff[] = [];
  for (const { p, dekning, relevans } of kandidater) {
    if (forst.length + treff.length >= maks) break;
    const lov = i.lover[s.lovNr[p]!]!;
    const n = s.parNr[p]!;
    const par = lov.paragrafer[n]!;
    // Samme id kan stå flere ganger i en lov (engelsk og norsk tekst): «§N~2» åpner den andre.
    let forekomst = 0;
    for (let x = 0; x <= n; x++) if (lov.paragrafer[x]!.navn === par.navn) forekomst++;
    const id = forekomst > 1 ? `${par.navn}~${forekomst}` : par.navn;
    const nokkel = lovnokkel(lov);
    if (forst.some((f) => f.lovnokkel === nokkel && f.id === id)) continue;
    treff.push({
      id,
      lov: lov.tittel,
      lovnokkel: nokkel,
      ...visning(lov, par.navn, par),
      overskrift: par.overskrift,
      utdrag: utdrag(par.tekst, { s, maske, ordene }),
      lenke: lovdataLenke(lov, par.navn),
      merknad: kraftmerknad(lov),
      poeng: Math.round((dekning * 100 + Math.min(relevans, 99)) * 10) / 10,
    });
  }
  return [...forst, ...treff];
}

/**
 * Utdrag fra stedet i teksten der flest søkeord står nær hverandre, og de sjeldneste veier mest: for § 4-1 og
 * «farlig skolevei» er det «særleg farleg … skoleveg», ikke første «skolen». Utdraget begynner ved en setning eller et
 * ordskille, aldri midt i et ord, og slutter ved et ordskille.
 */
function utdrag(tekst: string, sok?: { s: Sokeindeks; maske: Uint32Array; ordene: Sokeord[] }, lengde = 320): string {
  let pos = 0;
  if (sok) {
    const treff: { pos: number; styrke: number[] }[] = [];
    const ord = [...tekst.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => [m[0].toLowerCase(), m.index] as const);
    if (/\d ?[a-zA-Z]?-\d/.test(tekst)) for (const m of tekst.matchAll(PARAGRAFNUMMER)) ord.push([paragrafnummer(m), m.index]);
    ord.sort((a, b) => a[1] - b[1]);
    for (const [o, plass] of ord) {
      const id = sok.s.ordId.get(o);
      const b = id === undefined ? 0 : sok.maske[id]!;
      if (!b) continue;
      // Hele ord teller fullt, en del av et sammensatt søkeord nesten halvt og et ord inne i et lengre ord litt mindre.
      const styrke = sok.ordene.map((_, n) => {
        const bit = (b >>> (n * 4)) & 0xf;
        return bit & (1 << HEL) ? 1 : bit & ((1 << FORSTE) | (1 << ANDRE)) ? 0.45 : bit & (1 << DELORD) ? 0.35 : 0;
      });
      treff.push({ pos: plass, styrke });
      if (treff.length >= 400) break;
    }
    // Søkeordene må stå tett: Lovsøk viser to linjer av utdraget, på mobil om lag 100 tegn.
    const vindu = 100;
    const vekt = (v: number, n: number) => v * (sok.ordene[n]!.vekt.hel || 1);
    let best = -1;
    for (let a = 0; a < treff.length; a++) {
      const beste = sok.ordene.map(() => 0);
      // Det sterkeste enkelttreffet i vinduet: utdraget begynner høyst 40 tegn foran det, så det synes i to linjer.
      let sterkest = treff[a]!.pos;
      let sterkestVekt = -1;
      for (let b = a; b < treff.length && treff[b]!.pos < treff[a]!.pos + vindu; b++) {
        treff[b]!.styrke.forEach((v, n) => {
          beste[n] = Math.max(beste[n]!, v);
          if (vekt(v, n) > sterkestVekt + 1e-9) [sterkestVekt, sterkest] = [vekt(v, n), treff[b]!.pos];
        });
      }
      const poeng = beste.reduce((sum, v, n) => sum + vekt(v, n), 0);
      if (poeng > best + 1e-9) {
        best = poeng;
        pos = Math.max(treff[a]!.pos, sterkest - 40);
      }
    }
  }
  let start = 0;
  if (pos > 60) {
    // Fra starten av setningen eller leddet når den er nær, ellers fra et ordskille om lag 30 tegn før treffet.
    const for_ = tekst.slice(pos - 50, pos);
    const setning = Math.max(...[...for_.matchAll(/[.!?:;]\s+|\n/g)].map((m) => m.index + m[0].length), -1);
    if (setning >= 0) start = pos - 50 + setning;
    else {
      start = pos - 30;
      const mellomrom = tekst.slice(start, pos).search(/\s/);
      start = mellomrom >= 0 ? start + mellomrom + 1 : pos;
    }
  }
  let slutt = Math.min(tekst.length, start + lengde);
  if (slutt < tekst.length) {
    const kutt = tekst.slice(start, slutt).search(/\s\S*$/);
    if (kutt > lengde - 60) slutt = start + kutt;
  }
  return (start > 0 ? "… " : "") + tekst.slice(start, slutt).replace(/\s*\n+\s*/g, " ").trim() + (slutt < tekst.length ? " …" : "");
}

const STOPPORD = new Set(
  (
    "og i på av for med til er som det den de en et om at har kan skal ikke eller fra ved etter når hva hvordan hvilke lov loven " +
    "ikkje frå kva korleis kven dei ein eit lova"
  ).split(" "),
);
