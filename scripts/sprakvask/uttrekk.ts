/**
 * Uttrekk av all brukerrettet tekst i kurset til språkvask med NB Borealis.
 *
 * Kurset er modulene (`kurs/*.md`), filmene (`kurs/snutter/*.json`), retningene (`kurs/spor.json`) og casene i Lær
 * (`kurs/caser/`: case.json, tekstfilene og tekstlistene, se `casefiler`). Hver tekstbit blir et
 * segment med en stabil peker (`sted`): linjenummer og blokktype i markdown, JSON-stien i filmer og i quizen. Uttrekket er
 * deterministisk: de samme filene gir de samme segmentene i samme rekkefølge.
 *
 * Brukes av `scripts/sprakvask-innhold.ts` (npm run sprakvask) og av porten `test/kurs-sprakvask.test.ts`.
 * Arbeidsflyten står i CONTRIBUTING.md («Språkvask av innhold»).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type Malform = "bokmål" | "nynorsk";
export type Sti = (string | number)[];

/**
 * Hvor teksten står, slik at sluttteksten kan skrives inn igjen (se skriv-inn.ts).
 * - `md`: `raa` står ordrett fra tegn `fra` i fila.
 * - `json`: `raa` står fra tegn `fra` i strengen på `sti`. `blokk` er tegnet der JSON-teksten begynner når den står inne i en
 *   markdownfil (quizen). Uten `blokk` er hele fila JSON.
 */
export type Plass = { type: "md"; fra: number; raa: string } | { type: "json"; sti: Sti; fra: number; raa: string; blokk?: number };

export interface Segment {
  /** «<fil>:<sted>», unik i ett uttrekk. */
  id: string;
  /** Stien relativt til rotmappen, med «/». */
  fil: string;
  /** Stabil peker: «L12 avsnitt», «L30 tabell r2 k1», «L88 quiz[0].alternativer[1]», «scener[1].elementer[3].tekst». */
  sted: string;
  /** Teksten som vaskes: uten listemerke, «> » og linjeskift inne i avsnittet. */
  tekst: string;
  mal: Malform;
  /** Målformen er satt med en overstyring, ikke gjettet. */
  malSatt?: boolean;
  plass: Plass;
  /** Tekster som må stå ordrett (markeringer, rettinger og kommentarankere i filmene). Beskyttes som UI-ord. */
  beskytt?: string[];
  /** Noe redaktøren må vite når teksten endres (for eksempel at den også skrives i biter i skrivefeltet). */
  merknad?: string;
}

/** En tekst uttrekket bevisst ikke tar med, og hvorfor. */
export interface Hoppet {
  fil: string;
  sted: string;
  tekst: string;
  grunn: string;
}

export interface Uttrekk {
  segmenter: Segment[];
  hoppet: Hoppet[];
  /** Tekst uttrekket ikke kan klassifisere eller lese: felt i filmene som ikke står i FELTLISTE, og JSON som ikke kan tolkes.
   *  De er ikke med. Porten krever at det ikke finnes noen. */
  ukjente: Hoppet[];
}

/** Overstyring av målformen: per fil (nøkkel = filstien) eller per tekst (nøkkel = `hashTekst`). Ligger i sprakvask.json. */
export type Overstyring = Record<string, { mal?: Malform }>;

/* =====================================================================================================================
   Normalisering, hash og målform
   ===================================================================================================================== */

/** Teksten slik den sammenlignes og hashes: NFC, alle mellomrom (også linjeskift og hardt mellomrom) som ett mellomrom. */
export function normaliser(tekst: string): string {
  return tekst.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/** Nøkkelen i loggen: de første 16 heksadesimale tegnene av sha256 av den normaliserte teksten. */
export function hashTekst(tekst: string): string {
  return crypto.createHash("sha256").update(normaliser(tekst), "utf8").digest("hex").slice(0, 16);
}

export const antallOrd = (tekst: string) => (tekst.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) ?? []).length;

/**
 * Ord som bare finnes i nynorsk (ikke i bokmål), og ord som bare finnes i bokmål. Ord som er like i begge, eller som også
 * er vanlige bokmålsord med en annen betydning («seier», «gjeld», «høyre», «viss»), er ikke med.
 */
export const NYNORSKORD = new Set(
  (
    "ikkje eg kva korleis kvifor kven kvar kvarandre frå berre vere vore vorte dei deira deim ein eit eitt ho hennar nokon noko nokre " +
    "mykje meir medan heile saman seinare tidlegare sidan då hjå no òg veke veker veka vekene innan treng fekk gjekk veit tek gjev seie " +
    "kome sjå spørje følgje framleis fleire eigen eiga eige eigne gjere gjer sjølv kjem vert vart difor høyrer tilsette verksemd verksemda " +
    "opplysningar opplysningane spørsmåla døme motteke motteken mottekne kjelde kjelder kjeldene dykk dykkar teneste tenester tenestene " +
    "innbyggjar innbyggjarar innbyggjarane skule skulen dagar månader timar høg kortare sjekkar brukar lagar klagar jobbar snakkar hentar " +
    "svarar vaskar klikkar trykkjer køyrer"
  ).split(" "),
);
export const BOKMALSORD = new Set(
  (
    "ikke jeg hva hvordan hvorfor hvem hver hvert hverandre hvor hvis fra bare være vært de dem hennes en et hun noen noe mye mer mens " +
    "hele sammen senere tidligere siden nå uke uker uken ukene innen trenger fikk gikk vet tar spørre følge fremdeles " +
    "flere egen egne gjøre selv kommer blir ble derfor ansatte virksomhet virksomheten opplysninger opplysningene eksempel " +
    "spørsmålene mottatt kilde kilder kildene tjeneste tjenester tjenestene innbygger innbyggere innbyggerne skole skolen dager måneder " +
    "kortere velger klikker skriver leser trykker kjører finner jobber snakker sjekker henter svarer vasker"
  ).split(" "),
);

/** Ordene i teksten som bare finnes i nynorsk og bare i bokmål (sitater, UI-ord og kode er tatt bort). */
export function malord(tekst: string): { nn: string[]; bm: string[] } {
  const nn: string[] = [];
  const bm: string[] = [];
  for (const ord of utenBeskyttet(tekst).toLowerCase().match(/\p{L}+/gu) ?? []) {
    if (NYNORSKORD.has(ord) || /\p{L}{3,}(?:ingar|ingane|leg|lege|legt|heit|heita)$/u.test(ord) || /\p{L}{4,}ane$/u.test(ord)) nn.push(ord);
    else if (BOKMALSORD.has(ord) || /\p{L}{3,}(?:inger|ingene|lig|lige|ligt|het|heten)$/u.test(ord)) bm.push(ord);
  }
  return { nn, bm };
}

/**
 * Gjetter målformen: nynorsk når typiske nynorskord er i flertall, ellers bokmål. Sitater, UI-ord og kode telles ikke, så
 * et bokmålsavsnitt som siterer språklova på nynorsk, regnes som bokmål.
 */
export function gjettMal(tekst: string): Malform {
  const { nn, bm } = malord(tekst);
  return nn.length > bm.length && (nn.length >= 2 || bm.length === 0) ? "nynorsk" : "bokmål";
}

/** Teksten blander bokmål og nynorsk utenfor sitatene (minst to typiske ord av hver). Da vasker Borealis den ene delen feil. */
export function blandetMal(tekst: string): boolean {
  const { nn, bm } = malord(tekst);
  return new Set(nn).size >= 2 && new Set(bm).size >= 2;
}

/**
 * Grovt: teksten er på engelsk (da skal den ikke vaskes, for Borealis oversetter til norsk). Ord som også er norske
 * («to», «for», «by», «be», «is»), telles ikke som engelske.
 */
export function erEngelsk(tekst: string): boolean {
  const ord = tekst.toLowerCase().match(/\p{L}+/gu) ?? [];
  const en = ord.filter((o) => /^(the|and|of|are|in|with|on|that|this|from|we|our|an|or|was|were|has|have|it|its|which|between)$/.test(o)).length;
  const no = ord.filter(
    (o) => NYNORSKORD.has(o) || BOKMALSORD.has(o) || /^(og|i|på|til|med|som|er|av|for|å|det|den|at|om|har|kan|skal|du|vi|seg|ikke|to|tre)$/.test(o),
  ).length;
  return en >= 2 && en > no;
}

/* =====================================================================================================================
   Beskyttelse: kodespenn, lenkemål, e-post, filnavn og menystier byttes med plassholdere før vasken. «UI-ord og sitater»
   står synlige og kontrolleres etterpå
   ===================================================================================================================== */

export const plassholder = (n: number) => `⟦${n}⟧`;
/** Tolerant: Borealis kan legge inn mellomrom. */
const PLASSHOLDER = /⟦\s*(\d+)\s*⟧/gu;

export interface Beskyttet {
  /** Teksten med plassholderne ⟦1⟧, ⟦2⟧ … */
  tekst: string;
  /** verdier[n − 1] er det ⟦n⟧ står for. En verdi kan selv inneholde plassholdere med lavere nummer. */
  verdier: string[];
  /** «Sitatene» som står synlige i teksten, i rekkefølge. */
  sitater: string[];
}

/** Mønstrene som beskyttes, i rekkefølge. Det som er beskyttet, er borte før neste mønster leter. */
const BESKYTT: { navn: string; monster: RegExp; del?: number }[] = [
  { navn: "kode", monster: /(`+)[^`]*?\1/gu },
  // Bare lenkemålet beskyttes («(…)» etter «]»). Lenketeksten er vanlig tekst.
  { navn: "lenkemål", monster: /(?<=\])\([^)\s]+(?:\s+"[^"]*")?\)/gu },
  { navn: "lenke", monster: /<https?:\/\/[^>\s]+>|\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gu },
  { navn: "e-post", monster: /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu },
  // Nettadresser uten https:// («lovdata.no», «ssb.no/statbank/table/07459»).
  {
    navn: "domene",
    monster: /(?<![\p{L}\d@./-])(?:[\p{L}\d-]+\.)+(?:no|com|org|net|example|io|eu|se|dk|ai|uk|de)(?:\/[^\s<>"'()\]]*[^\s<>"'()\].,;:!?])?(?![\p{L}\d-])/giu,
  },
  // Plassholdere og knapper i hakeparentes («[dato]», «[+]»). Lenketeksten i [tekst](…) står (lenkemålet er alt beskyttet).
  { navn: "hakeparentes", monster: /\[[^[\]\n]{1,40}\](?![(⟦])/gu },
  { navn: "omtale", monster: /(?<![\p{L}\d])@[\p{L}\d_/-]+(?:\.[\p{L}\d_/-]+)*/gu },
  {
    navn: "filnavn",
    monster: /(?<![\p{L}\d])[\p{L}\d][\p{L}\d._/-]*\.(?:md|docx?|xlsx?|pdf|csv|json|txt|py|r|ts|js|html|png|jpe?g|odt|ods|pptx?|zip|ics|eml|sh)(?![\p{L}\d])/giu,
  },
  // Mappe- og filnavn uten filendelse og id-er: små bokstaver uten æøå, med bindestrek («ovelse-personvern»). «e-post» er ikke med.
  { navn: "id", monster: /(?<![\p{L}\d-])[a-z0-9]{3,}(?:-[a-z0-9]{2,})+(?![\p{L}\d-])/gu },
  // Ord med minst tre store bokstaver (UTKAST, PDF, GJENNOMSNITTHVIS) og cellereferanser (for eksempel E2 og A1:B3). «KI», «NB» og
  // sammensetninger som «API-nøkler» er vanlige ord.
  { navn: "versaler", monster: /(?<![\p{L}\d-])\p{Lu}{3,}[\p{Lu}\d]*(?![\p{L}\d-])/gu },
  { navn: "celle", monster: /(?<![\p{L}\d])[A-Z]{1,3}\d{1,7}(?::[A-Z]{1,3}\d{1,7})?(?![\p{L}\d])/gu },
  // Avsnittsnumre («¶5», «¶ 12», «¶3–4»). Borealis byttet ¶ med § eller skrev «avsnitt 5» i vasken av filmene.
  { navn: "avsnitt", monster: /¶\s?\d+(?:\s?[–-]\s?\d+)?/gu },
  // Menystier: «Innstillinger › «Språk og Borealis» › «Målform»».
  {
    navn: "menysti",
    monster: /(?:«[^«»\n]*»|[\p{L}\d][\p{L}\d-]*)(?:\s*›\s*(?:«[^«»\n]*»|[\p{L}\d][\p{L}\d-]*))+/gu,
  },
];

/**
 * UI-ord, sitater og eksempler i «», med ett nivå inni hverandre. De står synlige for Borealis (prøven med ekte Borealis
 * viste at plassholdere for hele sitater ofte ble strøket, mens synlige sitater stort sett ble stående), og kontrolleres
 * etterpå: et sitat Borealis har endret, settes tilbake (se `rettSitater`), og et sitat som mangler, gjør forslaget utrygt.
 */
const SITAT = /«[^«»\n]*(?:«[^«»\n]*»[^«»\n]*)*»/gu;
export const sitater = (tekst: string): string[] => tekst.match(SITAT) ?? [];

/** Teksten uten det som er beskyttet: kode, lenker, filnavn, menystier og «sitater». Til målform, egennavn og harSprak. */
export function utenBeskyttet(tekst: string, ekstra: string[] = []): string {
  return beskytt(tekst, ekstra).tekst.replace(PLASSHOLDER, " ").replace(SITAT, " ");
}

/** Bytter beskyttet tekst med plassholdere. `ekstra` er ordrette tekster som også må stå urørt (markeringer i filmer). */
export function beskytt(tekst: string, ekstra: string[] = [], start = 1): Beskyttet {
  const verdier: string[] = [];
  const ny = (v: string) => {
    verdier.push(v);
    return plassholder(start + verdier.length - 1);
  };
  let ut = tekst;
  const ekstraSortert = [...new Set(ekstra.filter((e) => e.trim().length > 0))].sort((a, b) => b.length - a.length);
  // Kode og lenkemål først, så markeringene (de kan inneholde «»), og så resten.
  for (const { monster } of BESKYTT.slice(0, 2)) ut = ut.replace(monster, (m) => ny(m));
  // Hver forekomst får sin egen plassholder, så hver av dem skal stå nøyaktig én gang i svaret.
  for (const e of ekstraSortert) {
    const deler = ut.split(e);
    ut = deler[0]! + deler.slice(1).map((d) => ny(e) + d).join("");
  }
  for (const { monster } of BESKYTT.slice(2)) ut = ut.replace(monster, (m) => ny(m));
  return { tekst: ut, verdier, sitater: sitater(ut) };
}

/**
 * Setter de beskyttede tekstene tilbake. `feil` er tom når hver plassholder står nøyaktig én gang. Står en plassholder to
 * ganger eller mangler, settes det som finnes tilbake, og forslaget regnes som utrygt.
 */
export function gjenopprett(
  tekst: string,
  verdier: string[],
  start = 1,
  originalSitater?: string[],
): { tekst: string; feil: string[]; advarsler: string[] } {
  const feil: string[] = [];
  const advarsler: string[] = [];
  if (originalSitater) tekst = rettSitater(tekst, originalSitater, feil, advarsler);
  const telling = new Map<number, number>();
  for (const m of tekst.matchAll(PLASSHOLDER)) telling.set(Number(m[1]), (telling.get(Number(m[1])) ?? 0) + 1);
  for (let i = 0; i < verdier.length; i++) {
    const n = telling.get(start + i) ?? 0;
    const vist = vis(verdier[i]!, verdier, start);
    if (n === 0) feil.push(`Beskyttet tekst mangler i forslaget: ${vist}`);
    else if (n > 1) feil.push(`Beskyttet tekst står ${n} ganger i forslaget: ${vist}`);
  }
  for (const n of telling.keys()) if (n < start || n >= start + verdier.length) feil.push(`Ukjent plassholder ${plassholder(n)} i forslaget.`);
  let ut = rettMellomrom(tekst, verdier, start);
  // En verdi kan selv inneholde plassholdere (en markering med «» inni), så det gjentas til alt er satt tilbake.
  for (let runde = 0; runde < 4 && /⟦\s*\d+\s*⟧/u.test(ut); runde++) ut = ut.replace(PLASSHOLDER, (m, n: string) => verdier[Number(n) - start] ?? m);
  // Borealis setter av og til «» rundt en plassholder som allerede hadde dem.
  ut = ut.replace(/«(«[^«»]*»)»/gu, "$1");
  return { tekst: ut, feil, advarsler };
}

/**
 * Sitatene og UI-ordene i «» skal stå ordrett. Har Borealis endret dem, men antallet er det samme, settes hvert endret sitat
 * tilbake på sin plass, med en advarsel (teksten rundt kan være tilpasset det endrede sitatet). Mangler et sitat, er
 * forslaget utrygt.
 */
function rettSitater(tekst: string, original: string[], feil: string[], advarsler: string[]): string {
  const etter = sitater(tekst);
  const vis = (t: string) => t.replace(PLASSHOLDER, "…");
  if (etter.length === original.length) {
    let i = 0;
    return tekst.replace(SITAT, (m) => {
      const o = original[i++]!;
      if (m === o) return m;
      advarsler.push(`Borealis endret ${vis(o)} til ${vis(m)}. Sitatet er satt tilbake; les setningen rundt.`);
      return o;
    });
  }
  const igjen = [...etter];
  for (const o of original) {
    const n = igjen.indexOf(o);
    if (n >= 0) igjen.splice(n, 1);
    else feil.push(`Sitat eller UI-ord mangler i forslaget: ${vis(o)}`);
  }
  for (const ny of igjen) advarsler.push(`Forslaget har ${vis(ny)}, som ikke står i originalen.`);
  return tekst;
}

/**
 * Borealis tar av og til bort mellomrommet foran eller etter en plassholder («python3 ⟦1⟧» blir «python3⟦1⟧»). Står en
 * bokstav eller et siffer rett inntil en beskyttet tekst som også begynner eller slutter med en bokstav eller et siffer,
 * settes mellomrommet inn igjen. I originalen står det alltid et skille der (mønstrene krever det).
 */
function rettMellomrom(tekst: string, verdier: string[], start: number): string {
  return tekst.replace(/([\p{L}\d]?)⟦\s*(\d+)\s*⟧(?=([\p{L}\d]?))/gu, (m, foran: string, n: string, etter: string) => {
    const v = verdier[Number(n) - start];
    if (v === undefined) return m;
    const ph = plassholder(Number(n));
    return `${foran}${foran && /^[\p{L}\d]/u.test(v) ? " " : ""}${ph}${etter && /[\p{L}\d]$/u.test(v) ? " " : ""}`;
  });
}

function vis(verdi: string, verdier: string[], start: number): string {
  const full = verdi.replace(PLASSHOLDER, (m, n: string) => verdier[Number(n) - start] ?? m);
  return full.startsWith("«") ? full : `«${full}»`;
}

/** Endrer nummeret på alle plassholdere med `delta` (brukes når flere segmenter vaskes i én forespørsel). */
export function forskyvPlassholdere(tekst: string, delta: number): string {
  return tekst.replace(PLASSHOLDER, (_m, n: string) => plassholder(Number(n) + delta));
}

/**
 * Teksten har noe å vaske: minst ett ord med bokstaver når det beskyttede er tatt bort, eller et «sitat» på minst tre ord.
 * Eksempler på oppdrag står ofte alene i «» («Oppgi kilde for hver påstand.»). Borealis får se dem, og et sitat Borealis
 * endrer, settes tilbake med en advarsel, så redaktøren kan ta forslaget inn selv (se `rettSitater`).
 */
export function harSprak(tekst: string, ekstra: string[] = []): boolean {
  if (/\p{L}{2,}/u.test(utenBeskyttet(tekst, ekstra))) return true;
  return beskytt(tekst, ekstra).sitater.some((s) => antallOrd(s) >= 3);
}

const MANEDER = "januar|februar|mars|april|mai|juni|juli|august|september|oktober|november|desember|jan\\.|feb\\.|apr\\.|aug\\.|sep\\.|sept\\.|okt\\.|nov\\.|des\\.";

/** De faste personene i kurset, med fornavn alene. */
const FASTE_NAVN = new Set(
  ["Ingrid Haugen", "Amir Rahimi", "Sigrid Nilsen", "Hanne Larsen", "Tor Eide", "Fatima Ali", "Ole Strand", "Erik Dahl"].flatMap((n) => [n, n.split(" ")[0]!]),
);

/** Verdier som er data og ikke språk: personnavn, filnavn, e-post, nettadresser, datoer, klokkeslett, tall og saksnumre. */
export function erData(tekst: string): string | undefined {
  const t = tekst.trim();
  if (FASTE_NAVN.has(t.replace(/ \(oppdiktet\)$/, ""))) return "personnavn";
  // Andre navn bare med «(oppdiktet)»: «Spør Leiv» og «Siden Ferdigheter» ser ut som navn, men er tekst.
  if (/^[\p{Lu}][\p{Ll}]+(?:[ -][\p{Lu}][\p{Ll}]+){1,2} \(oppdiktet\)$/u.test(t)) return "personnavn";
  if (/^[\p{L}\d._%+-]+@[\p{L}\d-]+(\.[\p{L}\d-]+)+$/u.test(t)) return "e-postadresse";
  if (/^(https?:\/\/|www\.)\S+$/u.test(t)) return "nettadresse";
  if (/^[\p{L}\d._/-]+\.[a-z]{1,5}$/iu.test(t) && !/\s/.test(t)) return "filnavn";
  if (/^[\d\s.,:%/–—+-]*(kr|kl\.?|nok|mill\.?|mrd\.?)?[\d\s.,:%/–—+-]*$/iu.test(t)) return "tall";
  if (/^(?:man|tir|ons|tor|fre|lør|søn)\w*\.? ?\d{1,2}\.?(?: \p{L}+)?$/iu.test(t)) return "dato";
  // «14. desember», men ikke «2. Idé» (et nummerert punkt).
  if (new RegExp(`^\\d{1,2}\\. ?(?:${MANEDER})(?: \\d{4})?$`, "iu").test(t)) return "dato";
  return undefined;
}

/* =====================================================================================================================
   Markdown
   ===================================================================================================================== */

interface Linje {
  nr: number;
  fra: number;
  /** Uten \r til slutt. */
  tekst: string;
}

function linjer(kilde: string): Linje[] {
  const ut: Linje[] = [];
  let fra = 0;
  kilde.split("\n").forEach((l, i) => {
    ut.push({ nr: i + 1, fra, tekst: l.replace(/\r$/, "") });
    fra += l.length + 1;
  });
  return ut;
}

/** En tekstblokk i markdown. `raa` står ordrett fra `fra` i kilden, `tekst` er det som vaskes. */
export interface Mdblokk {
  art: "overskrift" | "avsnitt" | "punkt" | "sitat" | "tabell" | "frontmatter";
  sted: string;
  fra: number;
  raa: string;
  tekst: string;
}

export interface Kodeblokk {
  sprak: string;
  linje: number;
  /** Tegnet der innholdet (linjen etter ```) begynner. */
  fra: number;
  innhold: string;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w-]*)/;
const OVERSKRIFT = /^(\s{0,3}#{1,6}\s+)(.*?)(?:\s+#+)?\s*$/;
const PUNKT = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)(.*)$/;
const SITATLINJE = /^(\s{0,3}>\s?)(.*)$/;
const STREK = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const erTabell = (l: string) => l.trim().startsWith("|");
const erTabellskille = (l: string) => /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/.test(l);

/** Cellene i en tabellrad med plassering. «|» inne i `kode` eller etter \ deler ikke. */
function celler(l: Linje): { fra: number; raa: string }[] {
  const t = l.tekst;
  const deler: { fra: number; til: number }[] = [];
  let start = t.indexOf("|") + 1;
  let iKode = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (c === "\\") i++;
    else if (c === "`") iKode = !iKode;
    else if (c === "|" && !iKode) {
      deler.push({ fra: start, til: i });
      start = i + 1;
    }
  }
  if (t.slice(start).trim()) deler.push({ fra: start, til: t.length });
  return deler.map(({ fra, til }) => {
    const raa = t.slice(fra, til);
    const innrykk = raa.length - raa.trimStart().length;
    return { fra: l.fra + fra + innrykk, raa: raa.trim() };
  });
}

/**
 * Deler markdown i tekstblokker og kodeblokker. Overskrifter, avsnitt, listepunkter, sitater og tabellceller blir blokker.
 * Kodeblokker (```) returneres for seg, med språket, så kallet bestemmer hva som skal tas med (```oppdrag, ```quiz).
 * Med `frontmatter` blir `tittel`, `korttittel` og `mal` i forsiden egne blokker.
 */
export function delMarkdown(kilde: string, valg: { frontmatter?: boolean } = {}): { blokker: Mdblokk[]; kode: Kodeblokk[] } {
  const ls = linjer(kilde);
  const blokker: Mdblokk[] = [];
  const kode: Kodeblokk[] = [];
  let i = 0;
  const blokk = (art: Mdblokk["art"], forste: Linje, fra: number, til: number, tekst: string, ekstra = "") => {
    const raa = kilde.slice(fra, til);
    if (raa.trim()) blokker.push({ art, sted: `L${forste.nr} ${art}${ekstra}`, fra, raa, tekst: tekst.trim() });
  };

  if (ls[0]?.tekst.trim() === "---") {
    const slutt = ls.findIndex((l, n) => n > 0 && l.tekst.trim() === "---");
    if (slutt > 0) {
      if (valg.frontmatter) {
        for (const l of ls.slice(1, slutt)) {
          const m = /^(tittel|korttittel|mal):\s*(.*?)\s*$/.exec(l.tekst);
          if (!m || !m[2]) continue;
          const sitert = /^(["'])(.*)\1$/.exec(m[2]);
          const verdi = sitert ? sitert[2]! : m[2];
          const kolon = l.tekst.indexOf(":") + 1;
          const fra = l.fra + kolon + (l.tekst.length - kolon - l.tekst.slice(kolon).trimStart().length) + (sitert ? 1 : 0);
          blokker.push({ art: "frontmatter", sted: `L${l.nr} ${m[1]}`, fra, raa: kilde.slice(fra, fra + verdi.length), tekst: verdi });
        }
      }
      i = slutt + 1;
    }
  }

  const startAvBlokk = (t: string) =>
    FENCE.test(t) || OVERSKRIFT.test(t) || erTabell(t) || SITATLINJE.test(t) || PUNKT.test(t) || STREK.test(t) || /^\s*<!--/.test(t) || !t.trim();

  while (i < ls.length) {
    const l = ls[i]!;
    const t = l.tekst;
    const fence = FENCE.exec(t);
    if (fence) {
      const tegn = fence[1]!;
      let j = i + 1;
      while (j < ls.length && !new RegExp(`^\\s{0,3}${tegn[0] === "`" ? "`" : "~"}{${tegn.length},}\\s*$`).test(ls[j]!.tekst)) j++;
      const fra = ls[i + 1]?.fra ?? kilde.length;
      const til = j < ls.length ? ls[j]!.fra : kilde.length;
      kode.push({ sprak: fence[2] ?? "", linje: l.nr, fra, innhold: kilde.slice(fra, Math.max(fra, til - 1)) });
      i = j + 1;
      continue;
    }
    if (!t.trim() || STREK.test(t)) {
      i++;
      continue;
    }
    // HTML-kommentarer er notater til forfatterne og vises ikke.
    if (/^\s*<!--/.test(t)) {
      while (i < ls.length && !ls[i]!.tekst.includes("-->")) i++;
      i++;
      continue;
    }
    const overskrift = OVERSKRIFT.exec(t);
    if (overskrift) {
      const fra = l.fra + overskrift[1]!.length;
      blokk("overskrift", l, fra, fra + overskrift[2]!.length, overskrift[2]!);
      i++;
      continue;
    }
    if (erTabell(t)) {
      let rad = 0;
      while (i < ls.length && erTabell(ls[i]!.tekst)) {
        const r = ls[i]!;
        if (!erTabellskille(r.tekst)) {
          celler(r).forEach((c, k) => {
            if (c.raa) blokker.push({ art: "tabell", sted: `L${r.nr} tabell r${rad} k${k}`, fra: c.fra, raa: c.raa, tekst: c.raa });
          });
          rad++;
        }
        i++;
      }
      continue;
    }
    const sitat = SITATLINJE.exec(t);
    if (sitat) {
      const deler: string[] = [];
      const fra = l.fra + sitat[1]!.length;
      let til = fra;
      while (i < ls.length && SITATLINJE.test(ls[i]!.tekst)) {
        const s = SITATLINJE.exec(ls[i]!.tekst)!;
        if (!s[2]!.trim()) break;
        deler.push(s[2]!.trim());
        til = ls[i]!.fra + ls[i]!.tekst.trimEnd().length;
        i++;
      }
      if (!deler.length) {
        i++;
        continue;
      }
      blokk("sitat", l, fra, til, deler.join(" "));
      continue;
    }
    const punkt = PUNKT.exec(t);
    if (punkt) {
      const fra = l.fra + punkt[1]!.length;
      const deler = [punkt[2]!.trim()];
      let til = l.fra + t.trimEnd().length;
      i++;
      while (i < ls.length && ls[i]!.tekst.trim() && !startAvBlokk(ls[i]!.tekst)) {
        deler.push(ls[i]!.tekst.trim());
        til = ls[i]!.fra + ls[i]!.tekst.trimEnd().length;
        i++;
      }
      blokk("punkt", l, fra, til, deler.join(" "));
      continue;
    }
    // Avsnitt: til tom linje eller starten på en annen blokk. En linje med hardt linjeskift («  » eller «\» til slutt) er
    // en blokk for seg, så linjeskiftet står igjen når sluttteksten skrives inn.
    const hardt = (x: string) => / {2,}$|\\$/.test(x);
    const fra = l.fra + (t.length - t.trimStart().length);
    const deler = [t.trim()];
    let til = l.fra + t.replace(/\\$/, "").trimEnd().length;
    i++;
    while (i < ls.length && !hardt(ls[i - 1]!.tekst) && !startAvBlokk(ls[i]!.tekst)) {
      deler.push(ls[i]!.tekst.trim());
      til = ls[i]!.fra + ls[i]!.tekst.trimEnd().length;
      i++;
    }
    blokk("avsnitt", l, fra, til, deler.join(" ").replace(/\\$/, ""));
  }
  return { blokker, kode };
}

/* =====================================================================================================================
   JSON: plasseringen av strengene
   ===================================================================================================================== */

export const stiNokkel = (sti: Sti) => JSON.stringify(sti);

/** «scener[1].elementer[0].tekst» */
export function stiTekst(sti: Sti): string {
  return sti.map((d, i) => (typeof d === "number" ? `[${d}]` : i === 0 ? d : `.${d}`)).join("");
}

/** Plasseringen av hver strengverdi i en gyldig JSON-tekst: sti → [fra, til), med anførselstegnene. */
export function jsonStrengplasser(tekst: string): Map<string, [number, number]> {
  const ut = new Map<string, [number, number]>();
  let i = 0;
  const mellomrom = () => {
    while (i < tekst.length && /\s/.test(tekst[i]!)) i++;
  };
  const streng = (): [number, number] => {
    const fra = i++;
    while (i < tekst.length && tekst[i] !== '"') i += tekst[i] === "\\" ? 2 : 1;
    i++;
    return [fra, i];
  };
  const verdi = (sti: Sti): void => {
    mellomrom();
    const c = tekst[i];
    if (c === "{") {
      i++;
      mellomrom();
      if (tekst[i] === "}") {
        i++;
        return;
      }
      for (;;) {
        mellomrom();
        const [kf, kt] = streng();
        const nokkel = JSON.parse(tekst.slice(kf, kt)) as string;
        mellomrom();
        i++; // :
        verdi([...sti, nokkel]);
        mellomrom();
        if (tekst[i++] !== ",") return;
      }
    }
    if (c === "[") {
      i++;
      mellomrom();
      if (tekst[i] === "]") {
        i++;
        return;
      }
      for (let n = 0; ; n++) {
        verdi([...sti, n]);
        mellomrom();
        if (tekst[i++] !== ",") return;
      }
    }
    if (c === '"') {
      ut.set(stiNokkel(sti), streng());
      return;
    }
    while (i < tekst.length && !/[\s,\]}]/.test(tekst[i]!)) i++;
  };
  verdi([]);
  return ut;
}

/* =====================================================================================================================
   Moduler og annen markdown
   ===================================================================================================================== */

interface Felles {
  fil: string;
  overstyr: Overstyring;
  /** Målform for hele kjøringen (--mal). Går foran alt annet. */
  mal?: Malform;
}

function malFor(tekst: string, f: Felles, lokal?: Malform): { mal: Malform; malSatt?: boolean } {
  const satt = f.mal ?? f.overstyr[hashTekst(tekst)]?.mal ?? lokal ?? f.overstyr[f.fil]?.mal;
  return satt ? { mal: satt, malSatt: true } : { mal: gjettMal(tekst) };
}

class Samler {
  readonly segmenter: Segment[] = [];
  readonly hoppet: Hoppet[] = [];
  readonly ukjente: Hoppet[] = [];
  constructor(readonly f: Felles) {}

  legg(sted: string, tekst: string, plass: Plass, valg: { beskytt?: string[]; mal?: Malform; data?: boolean } = {}) {
    const { fil } = this.f;
    const ren = tekst.trim();
    if (!ren) return;
    const ekstra = valg.beskytt?.filter((b) => ren.includes(b));
    if (!harSprak(ren, ekstra)) return this.hopp(sted, ren, "ingen tekst å vaske (bare kode, lenker, tall, korte UI-ord eller tekst andre felt viser til)");
    const data = valg.data === false ? undefined : erData(ren);
    if (data) return this.hopp(sted, ren, data);
    if (erEngelsk(ren)) return this.hopp(sted, ren, "engelsk tekst (Borealis ville oversatt den)");
    this.segmenter.push({
      id: `${fil}:${sted}`,
      fil,
      sted,
      tekst: ren,
      ...malFor(ren, this.f, valg.mal),
      plass,
      ...(ekstra?.length ? { beskytt: ekstra } : {}),
    });
  }

  hopp(sted: string, tekst: string, grunn: string) {
    this.hoppet.push({ fil: this.f.fil, sted, tekst, grunn });
  }

  /** Markdown inne i en JSON-streng (Leivs svar, forhåndsvisninger) blir en blokk per avsnitt, punkt og tabellcelle. */
  markdownIJson(sti: Sti, verdi: string, valg: { beskytt?: string[]; mal?: Malform }) {
    const { blokker } = delMarkdown(verdi);
    const flere = blokker.length > 1;
    for (const b of blokker) {
      const sted = flere ? `${stiTekst(sti)} ${b.sted}` : stiTekst(sti);
      this.legg(sted, b.tekst, { type: "json", sti, fra: b.fra, raa: b.raa }, { ...valg, data: b.art === "tabell" ? undefined : false });
    }
  }

  resultat(): Uttrekk {
    return { segmenter: this.segmenter, hoppet: this.hoppet, ukjente: this.ukjente };
  }
}

/**
 * En kursmodul: forsiden (`tittel`, `korttittel`, `mal`), overskrifter, avsnitt, listepunkter, sitater, tabellceller,
 * teksten i ```oppdrag og i ```quiz (`sporsmal`, hvert alternativ og `forklaring`). ```snutt og annen kode hoppes over.
 * Uten `modul` (README og andre dokumenter) tas forsiden ikke med.
 */
export function uttrekkMarkdown(fil: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform; modul?: boolean } = {}): Uttrekk {
  const s = new Samler({ fil, overstyr: valg.overstyr ?? {}, mal: valg.mal });
  const { blokker, kode } = delMarkdown(kilde, { frontmatter: valg.modul ?? true });
  const alle: ({ fra: number } & ({ b: Mdblokk } | { k: Kodeblokk }))[] = [
    ...blokker.map((b) => ({ fra: b.fra, b })),
    ...kode.map((k) => ({ fra: k.fra, k })),
  ].sort((a, b) => a.fra - b.fra);
  for (const x of alle) {
    if ("b" in x) {
      const b = x.b;
      // Tabellceller kan være data (tall, datoer); avsnitt og overskrifter er alltid tekst.
      s.legg(b.sted, b.tekst, { type: "md", fra: b.fra, raa: b.raa }, { data: b.art === "tabell" ? undefined : false });
      continue;
    }
    const k = x.k;
    if (k.sprak === "oppdrag") {
      s.legg(`L${k.linje} oppdrag`, k.innhold, { type: "md", fra: k.fra, raa: k.innhold }, { data: false });
    } else if (k.sprak === "quiz") {
      let quiz: unknown;
      try {
        quiz = JSON.parse(k.innhold);
      } catch {
        s.ukjente.push({ fil, sted: `L${k.linje} quiz`, tekst: k.innhold.slice(0, 60), grunn: "quizen er ikke gyldig JSON, så tekstene i den er ikke med" });
        continue;
      }
      if (!Array.isArray(quiz)) continue;
      quiz.forEach((q: Record<string, unknown>, n) => {
        const felt: [Sti, unknown][] = [
          [[n, "sporsmal"], q?.sporsmal],
          ...(Array.isArray(q?.alternativer) ? q.alternativer.map((a, m): [Sti, unknown] => [[n, "alternativer", m], a]) : []),
          [[n, "forklaring"], q?.forklaring],
        ];
        for (const [sti, v] of felt) {
          if (typeof v !== "string") continue;
          s.legg(`L${k.linje} quiz${stiTekst(["", ...sti])}`, v, { type: "json", sti, fra: 0, raa: v, blokk: k.fra }, { data: false });
        }
      });
    } else if (k.sprak !== "snutt") {
      s.hopp(`L${k.linje} kode`, k.innhold.slice(0, 60), k.sprak ? `kodeblokk (${k.sprak})` : "kodeblokk");
    }
  }
  return s.resultat();
}

/* =====================================================================================================================
   Filmer (snutter): FELTLISTE er den samlede listen over hva som er med og hva som ikke er det
   ===================================================================================================================== */

/**
 * - `tekst`: hele strengen er ett segment (en liste med strenger gir ett segment per streng).
 * - `markdown`: strengen deles som markdown (avsnitt, punkter, tabellceller).
 * - `pluss`: forhåndsvisning av en endring: linjene som begynner med «+».
 * - `celler`: tabellrader (string[][]).
 * - `barn`: objekt eller liste med objekter. Feltene der står under sitt eget slag.
 * - `{ hopp }`: ikke med, med grunnen.
 */
export type Regel = "tekst" | "markdown" | "pluss" | "celler" | "barn" | { hopp: string };
type Regelfn = Regel | ((o: Record<string, unknown>) => Regel);

const UI = { hopp: "kopi av appens knapper, menyer og faste tekster" } as const;
const STEGTEKST = { hopp: "verktøytekst fra stegtekst.ts" } as const;
const NAVN = { hopp: "navn (personer, filer, mapper, prosjekter eller modeller)" } as const;
const LOVTEKST = { hopp: "ordrett lovtekst fra Lovdata og kilden" } as const;
const KODE = { hopp: "kode, kommandoer og utdata" } as const;
const DATA = { hopp: "data (tall, datoer, tider og verdier)" } as const;
const BESKYTTES = { hopp: "henvisning til ordrett tekst i elementet (beskyttes der)" } as const;

/** Felt som aldri er tekst: id-er, tider, regi og valg. Gjelder alle slag. */
const ALLTID_HOPP: Record<string, Regel> = Object.fromEntries(
  (
    "type id t fra til start varighet plakat format fiktiv kontrollert $schema // inn ut plass lag flytt kurve kamera peker pekerStart overgang " +
    "bakgrunn mal farge stil justering retning mellomrom skala aktiv ferdig fart apen svar valgt markert velg trykk uthev rull fyll " +
    "formler radvis tegn storrelse ikon modell sted via mottaker lim stoppet merke vasket knapper kopiert utfoldet ordForOrd pad demp " +
    "bue antall objekt handling punkt forskyvning fokus zoom stillbilde nummerering lost sidetall bunke spalter avsnittsnummer strom fare variant malform " +
    "side valgT instrukserApen leddnr forsteRad antallRader kolonnebredder"
  )
    .split(" ")
    .map((k) => [k, { hopp: "regi, tider, id-er og valg" }]),
);

/** Feltene i hvert slag. Element-slagene får i tillegg `ALLTID_HOPP`. */
export const FELTLISTE: Record<string, Record<string, Regelfn>> = {
  snutt: { tittel: "tekst", beskrivelse: "tekst", kapitler: "barn", scener: "barn" },
  kapittel: { tittel: "tekst" },
  scene: { alt: (o) => (typeof o.alt === "string" ? "tekst" : "barn"), elementer: "barn" },
  altbit: { tekst: "tekst" },

  // Rammer og tekst
  tittelkort: { tittel: "tekst", undertittel: "tekst", overtittel: "tekst", teller: { hopp: "lages av spilleren («Film 1 av 2»)" } },
  sluttkort: { tekst: "tekst", oppfordring: "tekst", punkter: "tekst" },
  personkort: { navn: NAVN, rolle: { hopp: "fast rolle i kurset" } },
  tidshopp: { tekst: "tekst", klokke: DATA },
  stempel: { tekst: "tekst" },
  bildetekst: { tekst: "tekst" },
  utsagn: { etikett: "tekst", tekst: "tekst", under: "tekst" },
  tekst: { tekst: (o) => (o.stil === "mono" || o.stil === "tall" ? KODE : "tekst") },
  ikon: { navn: NAVN, tekst: "tekst" },
  kort: { etikett: "tekst", tittel: "tekst", tekst: "tekst" },
  steg: { punkter: "tekst" },
  sjekkliste: { tittel: "tekst", punkter: "barn" },
  sjekkpunkt: { tekst: "tekst" },
  gruppe: { barn: "barn" },

  // Leiv-vinduet
  leivVindu: { sidepanel: "barn", visninger: "barn", popovere: "barn", panel: { hopp: "kontekstpanelet: modeller, mapper, filer og verktøy" } },
  sidepanel: { prosjekter: NAVN, samtaler: "barn", planlagte: UI, borealis: UI },
  samtalerad: { tittel: "tekst", status: UI },
  visningsnokkel: { visning: "barn" },
  forside: { sporsmal: UI, prosjekt: NAVN, skrivefelt: "barn", snarveier: UI },
  samtale: { tittel: "tekst", mappe: NAVN, meldinger: "barn", skrivefelt: "barn" },
  skrivefelt: { plassholder: UI, mappe: NAVN, fullTilgang: UI, hendelser: "barn" },
  // Bitene som skrives, vurderes for hele skrivefeltet i `skrivebiter` (kommandoer, @-omtaler, biter av en melding).
  "hendelse:skriv": { tekst: "tekst" },
  "hendelse:tale": { tekst: "tekst", motor: { hopp: "talemotoren (valg)" } },
  "hendelse:erstatt": { fra: { hopp: "retting mens brukeren skriver (bit av en melding)" }, til: { hopp: "retting mens brukeren skriver (bit av en melding)" } },
  "hendelse:slett": {},
  "hendelse:filvelger": { filer: NAVN },
  "hendelse:ferdighetsvelger": { ferdigheter: UI },
  "hendelse:vedlegg": { fil: NAVN },
  "hendelse:ferdighet": { navn: UI },
  "hendelse:snarvei": { navn: UI },
  "hendelse:slippsone": {},
  "hendelse:modell": {},
  "hendelse:tilgang": { full: UI },
  // T18: mappebrikken bytter navn (et mappenavn, som `skrivefelt.mappe`).
  "hendelse:mappe": { mappe: NAVN },
  "hendelse:send": {},
  "melding:bruker": { tekst: "tekst", vedlegg: NAVN, ferdighet: UI },
  "melding:leiv": { tekst: "markdown", markeringer: BESKYTTES },
  "melding:verktoy": { steg: STEGTEKST },
  "melding:godkjenning": { verktoy: STEGTEKST, fil: NAVN, kommando: KODE, beskrivelse: UI, forhandsvisning: "barn" },
  forhandsvisning: {
    innhold: (o) =>
      o.type === "dokument" || o.type === "epost" ? "markdown" : o.type === "diff" ? "pluss" : { hopp: "kode, kommando eller nettside" },
    sprak: KODE,
  },
  "melding:system": { tekst: UI },
  lovsok: { sok: { hopp: "søkeord i Lovsøk" }, treff: LOVTEKST, paragraf: LOVTEKST },
  sprakvask: { for: { hopp: "før-teksten i en språkvask er bevisst uvasket" }, kjoringer: "barn" },
  // `malform` («nynorsk») styrer målformen for `etter` (se `malFraFelt`).
  vaskekjoring: { etter: "tekst", kontroll: { hopp: "kontrollvarselet lages av appen" } },
  planlagt: { oppgaver: { hopp: "navn og tider på planlagte oppgaver" }, eksempler: UI, skjema: "barn", kjoringer: "barn", kjor: DATA },
  // «Siste kjøringer» og linjen under en oppgave: statusen og «Manuelt» er appens egne ord.
  planlagtkjoring: { status: UI, nar: DATA, varighet: DATA, oppgave: DATA, utlost: UI },
  planskjema: {
    navn: NAVN,
    oppdrag: (o) => (typeof o.oppdrag === "string" ? "tekst" : "barn"),
    tidsplan: DATA,
    forhandsvisning: UI,
    mappe: NAVN,
    tilgang: UI,
    // T17: merket «Anbefalt» står ved et av appens tilgangsvalg («les», «filer», «full»).
    anbefalt: UI,
    varsle: UI,
    kjorHvisAv: UI,
    lagre: UI,
    kjorNaa: UI,
  },
  tidstekst: { tekst: "tekst" },
  koblinger: { kategorier: { hopp: "navn på koblinger og faste kategorier" }, tilkoblet: "barn" },
  // T16: raden under «Tilkoblet»: koblingens navn, og status og regel som appen skriver dem.
  tilkoblet: { navn: NAVN, status: UI, verktoy: DATA, regel: UI },
  ferdigheter: { ferdigheter: { hopp: "titler fra ferdighetene" }, sok: { hopp: "søkeord" } },
  prosjekt: { navn: NAVN, mappe: NAVN, instrukser: "markdown", samtaler: "tekst", tider: DATA, skrivefelt: "barn", ny: "barn" },
  // T10: siden «Nytt prosjekt». Feltene er som i en dialog. Knappene er appens (`knapper` hoppes alltid over).
  nyttprosjekt: { felt: "barn" },

  // Popovere og dialoger
  // Delen «Styrke»: nivåene og «Ultracode»/«Ultra» er appens egne ord.
  modellvelger: { deler: NAVN, sok: { hopp: "søkeord" }, styrke: UI },
  plussmeny: {},
  // T13: `fot` er en fast linje fra appen («Innloggingen lagres …») eller kildelinjen fra ferdigheten, som tittel og tekst.
  dialog: { tittel: UI, tekst: UI, punkter: UI, innhold: "markdown", felt: "barn", fot: UI },
  "dialogfelt:tekst": { etikett: UI, verdi: "tekst", plassholder: UI, skriv: "barn", tips: UI },
  "dialogfelt:tekstomrade": { etikett: UI, verdi: "tekst", plassholder: UI, skriv: "barn", tips: UI },
  "dialogfelt:mappe": { etikett: UI, sti: NAVN, knapp: UI },
  "dialogfelt:valg": { etikett: UI, valg: UI },
  "dialogfelt:kode": { etikett: UI, kode: KODE, knapp: UI },
  "dialogfelt:status": { tekst: UI, ok: UI },
  feltskriv: { tekst: "tekst" },

  // Programvindu, dokumenter og data
  appvindu: { tittel: UI, adresse: NAVN, sok: { hopp: "søkeord" }, felt: "barn", rader: "barn", innhold: "barn" },
  appfelt: { etikett: UI, verdi: "tekst" },
  apprad: { celler: "tekst" },
  "blokk:overskrift": { tekst: "tekst" },
  "blokk:avsnitt": { tekst: "tekst" },
  "blokk:punkter": { punkter: "tekst" },
  "blokk:tabell": { kolonner: "tekst", rader: "celler" },
  "blokk:strek": { linjer: DATA },
  "blokk:signatur": { navn: NAVN, tittel: { hopp: "stillingstittel i signaturen" } },
  dokument: {
    filnavn: NAVN,
    avsender: NAVN,
    tittel: "tekst",
    meta: DATA,
    blokker: "barn",
    skriv: DATA,
    markeringer: BESKYTTES,
    erstatt: "barn",
    kommentarer: "barn",
  },
  // T27: `kilde` er fila kommentarene kommer fra («fra kommentarer-kapittel-2.md»).
  kommentar: { tekst: "tekst", ved: BESKYTTES, fra: NAVN, kilde: NAVN },
  // Brukeren retter selv: `fra` står i teksten (beskyttes der), `til` er ny tekst brukeren skriver.
  erstatting: { fra: BESKYTTES, til: "tekst" },
  artikkel: {
    filnavn: NAVN,
    tidsskrift: NAVN,
    tittel: "tekst",
    forfattere: NAVN,
    sammendrag: "tekst",
    blokker: "barn",
    markeringer: BESKYTTES,
  },
  tabell: { kolonner: "tekst", rader: "celler" },
  regneark: {
    filnavn: NAVN,
    ark: NAVN,
    kolonner: "tekst",
    format: DATA,
    desimaler: DATA,
    rader: { hopp: "data i regnearket" },
    // T33: cellen som velges og formelen (eller verdien) i formellinjen.
    valgt: KODE,
    statuslinje: UI,
    sumrad: "barn",
  },
  sumrad: { etikett: "tekst", kolonner: DATA },
  innboks: { konto: UI, rader: "barn", filter: UI },
  innboksrad: { fra: NAVN, emne: "tekst", utdrag: "tekst", tid: DATA, ulest: UI, vedlegg: UI, borte: { hopp: "tidspunkt" } },
  epost: {
    modus: UI,
    avsender: NAVN,
    kopi: NAVN,
    emne: "tekst",
    dato: DATA,
    tekst: "markdown",
    vedlegg: NAVN,
    skriv: DATA,
    erstatt: "barn",
    status: UI,
    send: UI,
  },
  kalender: { visning: UI, dager: DATA, fraKl: DATA, tilKl: DATA, avtaler: "barn", naa: DATA, ledig: DATA, periode: "barn" },
  avtale: { dag: DATA, start: DATA, slutt: DATA, tittel: "tekst" },
  periode: { fraDag: DATA, tilDag: DATA, tekst: "tekst" },
  mappe: { sti: NAVN, visning: UI, filer: NAVN, tre: NAVN, papirkurv: UI },
  kodeeditor: { filnavn: NAVN, sprak: KODE, kode: KODE, skriv: KODE, diff: KODE, maksLinjer: KODE },
  terminal: { tittel: KODE, linjer: KODE },
  diagram: {
    tittel: "tekst",
    kategorier: "tekst",
    serier: "barn",
    punkter: DATA,
    verdiakse: "barn",
    kategoriakse: "barn",
    verdietiketter: UI,
    desimaler: DATA,
    enhet: DATA,
  },
  serie: { navn: "tekst", verdier: DATA },
  akse: { tittel: "tekst", min: DATA, max: DATA, steg: DATA },
  varsel: { tittel: "tekst", tekst: "tekst", app: NAVN },
  lovkort: { lov: LOVTEKST, kort: LOVTEKST, paragraf: LOVTEKST, overskrift: LOVTEKST, ledd: LOVTEKST, fot: LOVTEKST, kilde: LOVTEKST },
  utheving: { tekst: "tekst" },
  pil: { tekst: "tekst" },
};

/** Slaget til et barn: ut fra forelderens slag, feltet det står i og `type`. */
function slagFor(forelder: string, nokkel: string, o: Record<string, unknown>): string {
  const type = typeof o.type === "string" ? o.type : "";
  const etter: Record<string, string> = {
    kapitler: "kapittel",
    scener: "scene",
    alt: "altbit",
    samtaler: "samtalerad",
    visninger: "visningsnokkel",
    forhandsvisning: "forhandsvisning",
    skjema: "planskjema",
    sidepanel: "sidepanel",
    skrivefelt: "skrivefelt",
    kommentarer: "kommentar",
    avtaler: "avtale",
    periode: "periode",
    sumrad: "sumrad",
    serier: "serie",
    verdiakse: "akse",
    kategoriakse: "akse",
    oppdrag: "tidstekst",
    erstatt: "erstatting",
  };
  if (forelder === "dialog" && nokkel === "felt") return `dialogfelt:${type}`;
  if (forelder.startsWith("dialogfelt:") && nokkel === "skriv") return "feltskriv";
  if (forelder === "appvindu" && nokkel === "felt") return "appfelt";
  if (forelder === "appvindu" && nokkel === "rader") return "apprad";
  if (forelder === "appvindu" && nokkel === "innhold") return `blokk:${type}`;
  if (forelder === "innboks" && nokkel === "rader") return "innboksrad";
  if (forelder === "sjekkliste" && nokkel === "punkter") return "sjekkpunkt";
  if (forelder === "sprakvask" && nokkel === "kjoringer") return "vaskekjoring";
  if (forelder === "planlagt" && nokkel === "kjoringer") return "planlagtkjoring";
  if (forelder === "koblinger" && nokkel === "tilkoblet") return "tilkoblet";
  if (forelder === "prosjekt" && nokkel === "ny") return "nyttprosjekt";
  if (forelder === "nyttprosjekt" && nokkel === "felt") return `dialogfelt:${type}`;
  if (nokkel === "hendelser") return `hendelse:${type}`;
  if (nokkel === "meldinger") return `melding:${type}`;
  if (nokkel === "blokker") return `blokk:${type}`;
  if (nokkel === "visning" || nokkel === "popovere" || nokkel === "elementer" || nokkel === "barn") return type;
  return etter[nokkel] ?? `ukjent:${nokkel}`;
}

const harBokstaver = (v: unknown): boolean =>
  typeof v === "string" ? /\p{L}{2,}/u.test(v) : Array.isArray(v) ? v.some(harBokstaver) : !!v && typeof v === "object" && Object.values(v).some(harBokstaver);

const tekstAv = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 80);

/** Kommentarnøkkelen «//» kan styre målformen for et objekt og alt under det: «sprakvask: nynorsk». */
function malIKommentar(o: Record<string, unknown>): Malform | undefined {
  const k = o["//"];
  const m = typeof k === "string" ? /sprakvask:\s*(nynorsk|bokmål|bokmal)/i.exec(k) : null;
  return m ? (m[1]!.toLowerCase() === "nynorsk" ? "nynorsk" : "bokmål") : undefined;
}

/** Siden «Språkvask» i en film: `malform` på en kjøring er målformen resultatet (`etter`) er skrevet på. */
function malFraFelt(o: Record<string, unknown>): Malform | undefined {
  const m = typeof o.malform === "string" ? o.malform.toLowerCase() : "";
  return m === "nynorsk" ? "nynorsk" : m === "bokmal" || m === "bokmål" ? "bokmål" : undefined;
}

const BIT = "bit av en melding som skrives i skrivefeltet (meldingen den blir til, vaskes)";

/**
 * Tekstene i et skrivefelt (`hendelser`) som ikke skal vaskes hver for seg: indeks → grunn. Skrives en melding i flere
 * biter, etter en snarvei, med en @-omtale eller en retting (`erstatt`), er bitene ikke hele meldingen. Da vaskes bare
 * meldingen den blir til (`melding:bruker`), og den får en merknad om bitene (se `uttrekkSnutt`). En tekst som skrives i
 * ett stykke og sendes, er lik meldingen og vaskes sammen med den (samme tekst vaskes én gang).
 */
export function skrivebiter(hendelser: unknown[]): Map<number, string> {
  const ut = new Map<number, string>();
  const h = hendelser.map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}));
  const sisteSlett = h.map((x) => x.type).lastIndexOf("slett");
  let gruppe: number[] = [];
  let sammensatt = false;
  const avslutt = () => {
    if (gruppe.length > 1 || (gruppe.length && sammensatt)) for (const i of gruppe) if (!ut.has(i)) ut.set(i, BIT);
    gruppe = [];
    sammensatt = false;
  };
  h.forEach((x, i) => {
    if (x.type === "send") return avslutt();
    if (x.type === "snarvei" || x.type === "erstatt" || x.type === "slett") sammensatt = true;
    if ((x.type !== "skriv" && x.type !== "tale") || typeof x.tekst !== "string") return;
    const t = x.tekst;
    if (/^\s*\/\S*\s*$/.test(t)) return ut.set(i, "kommando som velger en ferdighet (/…)");
    if (/^\s*@\S*\s*$/.test(t)) {
      sammensatt = true;
      return ut.set(i, "omtale av en fil (@…)");
    }
    if (i < sisteSlett) ut.set(i, "teksten slettes tegn for tegn etterpå («slett»), så den må stå som den er");
    if (/(?:^|\s)@\S/.test(t)) sammensatt = true;
    gruppe.push(i);
  });
  avslutt();
  return ut;
}

/** Ordrette tekster et element viser til (markeringer, rettinger, kommentarankere). De beskyttes i elementets tekst. */
function henvisninger(o: Record<string, unknown>): string[] {
  const ut: string[] = [];
  for (const k of ["markeringer", "erstatt", "kommentarer"]) {
    const liste = o[k];
    if (!Array.isArray(liste)) continue;
    for (const m of liste as Record<string, unknown>[]) {
      for (const f of ["tekst", "fra", "ved"]) if (k !== "kommentarer" || f === "ved") if (typeof m?.[f] === "string") ut.push(m[f] as string);
    }
  }
  // Rettinger i skrivefeltet: ordet som rettes («tillitt»), må stå i teksten som skrives.
  if (Array.isArray(o.hendelser))
    for (const h of o.hendelser as Record<string, unknown>[]) if (h?.type === "erstatt" && typeof h.fra === "string") ut.push(h.fra);
  return ut;
}

/**
 * En film: alle felt med norsk tekst som brukeren ser eller får lest opp (FELTLISTE). Knapper og menynavn som kopierer
 * appen, verktøytekster, filnavn, personnavn, kode og lovtekst er ikke med.
 */
export function uttrekkSnutt(fil: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const s = new Samler({ fil, overstyr: valg.overstyr ?? {}, mal: valg.mal });
  let rot: unknown;
  try {
    rot = JSON.parse(kilde);
  } catch {
    s.ukjente.push({ fil, sted: "", tekst: kilde.slice(0, 60), grunn: "fila er ikke gyldig JSON, så tekstene i den er ikke med" });
    return s.resultat();
  }

  // Bitene av meldinger som skrives i skrivefeltet. Meldingene de blir til, får en merknad.
  const biter: { tekst: string; sti: Sti; mal?: Malform; beskytt: string[] }[] = [];
  const besok = (slag: string, o: Record<string, unknown>, sti: Sti, mal: Malform | undefined, beskytt: string[]) => {
    const lokalMal = malIKommentar(o) ?? malFraFelt(o) ?? mal;
    const egne = [...beskytt, ...henvisninger(o)];
    const hoppHendelse = Array.isArray(o.hendelser) ? skrivebiter(o.hendelser) : new Map<number, string>();
    const regler = FELTLISTE[slag];
    for (const [nokkel, v] of Object.entries(o)) {
      const her = [...sti, nokkel];
      const egen = regler?.[nokkel];
      const regel = typeof egen === "function" ? egen(o) : (egen ?? ALLTID_HOPP[nokkel]);
      if (!regel) {
        if (harBokstaver(v)) s.ukjente.push({ fil, sted: stiTekst(her), tekst: tekstAv(v), grunn: `ukjent felt «${nokkel}» i «${slag}»` });
        continue;
      }
      if (typeof regel === "object") {
        // Felt i ALLTID_HOPP (regi og id-er) listes ikke. Felt som er hoppet over med vilje, listes med grunnen.
        if (egen && harBokstaver(v)) s.hopp(stiTekst(her), tekstAv(v), regel.hopp);
        continue;
      }
      const valgS = { beskytt: egne, mal: lokalMal };
      if (regel === "tekst") {
        if (typeof v === "string") s.legg(stiTekst(her), v, { type: "json", sti: her, fra: 0, raa: v }, valgS);
        else if (Array.isArray(v))
          v.forEach((x, n) => {
            if (typeof x === "string") s.legg(stiTekst([...her, n]), x, { type: "json", sti: [...her, n], fra: 0, raa: x }, valgS);
          });
      } else if (regel === "markdown") {
        if (typeof v === "string") s.markdownIJson(her, v, valgS);
      } else if (regel === "pluss") {
        if (typeof v !== "string") continue;
        let fra = 0;
        for (const linje of v.split("\n")) {
          const m = /^\+\s?(.*)$/.exec(linje);
          if (m && m[1]!.trim()) {
            const start = fra + linje.length - m[1]!.length;
            s.legg(`${stiTekst(her)} +${v.slice(0, fra).split("\n").length}`, m[1]!, { type: "json", sti: her, fra: start, raa: m[1]! }, valgS);
          }
          fra += linje.length + 1;
        }
      } else if (regel === "celler") {
        if (!Array.isArray(v)) continue;
        v.forEach((rad, r) => {
          if (!Array.isArray(rad)) return;
          rad.forEach((celle, k) => {
            if (typeof celle === "string") s.legg(stiTekst([...her, r, k]), celle, { type: "json", sti: [...her, r, k], fra: 0, raa: celle }, { ...valgS, data: undefined });
          });
        });
      } else if (regel === "barn") {
        const liste: [unknown, Sti][] = Array.isArray(v) ? v.map((x, n): [unknown, Sti] => [x, [...her, n]]) : [[v, her]];
        liste.forEach(([x, xsti], n) => {
          if (!x || typeof x !== "object" || Array.isArray(x)) return;
          const barn = x as Record<string, unknown>;
          const grunn = nokkel === "hendelser" ? hoppHendelse.get(n) : undefined;
          if (grunn === BIT && typeof barn.tekst === "string") {
            biter.push({ tekst: barn.tekst, sti: [...xsti, "tekst"], mal: lokalMal, beskytt: egne });
            return;
          }
          if (grunn && typeof barn.tekst === "string") return s.hopp(stiTekst([...xsti, "tekst"]), barn.tekst, grunn);
          besok(slagFor(slag, nokkel, barn), barn, xsti, lokalMal, egne);
        });
      }
    }
  };
  if (rot && typeof rot === "object" && !Array.isArray(rot)) besok("snutt", rot as Record<string, unknown>, [], undefined, []);
  // Meldinger som er skrevet i biter: endres meldingen, må bitene i skrivefeltet endres likt (for hånd). En bit som ikke
  // står i noen annen tekst i filmen, vaskes for seg, så ingen tekst blir uvasket.
  const andre = s.segmenter.map((x) => ({ x, tekst: normaliser(x.tekst) }));
  const merk = new Map<Segment, string[]>();
  for (const b of biter) {
    const ren = normaliser(b.tekst.replace(/(?:^|\s)@\S*/gu, " "));
    const treff = /\p{L}{2,}/u.test(ren) ? andre.filter((a) => a.tekst.includes(ren)).map((a) => a.x) : [];
    // En bit som er hele meldingen, er samme tekst og vaskes sammen med den (og skrives inn likt).
    const helt = ren === normaliser(b.tekst) && andre.some((a) => a.tekst === ren);
    if (!treff.length || helt) {
      s.legg(stiTekst(b.sti), b.tekst, { type: "json", sti: b.sti, fra: 0, raa: b.tekst }, { beskytt: b.beskytt, mal: b.mal });
      continue;
    }
    s.hopp(stiTekst(b.sti), b.tekst, BIT);
    for (const x of treff) merk.set(x, [...(merk.get(x) ?? []), ren]);
  }
  for (const [x, her] of merk)
    x.merknad = `Teksten skrives i biter i skrivefeltet (${her.map((b) => `«${b}»`).join(", ")}). Endres den, må bitene i skrivefeltet (hendelser) rettes likt for hånd.`;
  return s.resultat();
}

/** kurs/spor.json: `tittel`, `linje` og hvert punkt i `laerer` per retning. */
export function uttrekkSpor(fil: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const s = new Samler({ fil, overstyr: valg.overstyr ?? {}, mal: valg.mal });
  let d: { spor?: { tittel?: unknown; linje?: unknown; laerer?: unknown }[] };
  try {
    d = JSON.parse(kilde) as typeof d;
  } catch {
    s.ukjente.push({ fil, sted: "", tekst: kilde.slice(0, 60), grunn: "fila er ikke gyldig JSON, så tekstene i den er ikke med" });
    return s.resultat();
  }
  (d.spor ?? []).forEach((sp, n) => {
    const felt: [Sti, unknown][] = [
      [["spor", n, "tittel"], sp.tittel],
      [["spor", n, "linje"], sp.linje],
      ...(Array.isArray(sp.laerer) ? sp.laerer.map((l, m): [Sti, unknown] => [["spor", n, "laerer", m], l]) : []),
    ];
    for (const [sti, v] of felt) if (typeof v === "string") s.legg(stiTekst(sti), v, { type: "json", sti, fra: 0, raa: v }, { data: false });
  });
  return s.resultat();
}

/* =====================================================================================================================
   Casene i Lær (kurs/caser): CASEFELT er den samlede listen over hva i case.json som er med, og hva som ikke er det
   ===================================================================================================================== */

/** Felt i case.json som er id-er, valg og filnavn. De listes ikke i `hoppet` (som `ALLTID_HOPP` for filmene). */
const CASE_VALG = { hopp: "id-er, valg og filnavn" } as const;

/**
 * Feltene i case.json per slag. `tekst` er ett segment per streng (også i lister), `barn`
 * er forslagene og delene. Et felt som ikke står her, havner i `ukjente`, og porten stopper. Slik kan ingen ny tekst
 * snike seg utenom språkvasken.
 */
export const CASEFELT: Record<"case" | "forslag" | "del", Record<string, Regel>> = {
  case: {
    tittel: "tekst",
    kort: "tekst",
    oppdrag: "tekst",
    godtResultat: "tekst",
    fasit: "tekst",
    refleksjon: "tekst",
    iterasjoner: "barn",
    deler: "barn",
    kilder: { hopp: "kildeangivelse ordrett" },
    format: CASE_VALG,
    versjon: CASE_VALG,
    modul: CASE_VALG,
    spor: CASE_VALG,
    mappe: CASE_VALG,
    tid: CASE_VALG,
    data: CASE_VALG,
    krav: CASE_VALG,
    anbefaltModell: CASE_VALG,
    ferdighet: CASE_VALG,
    filer: CASE_VALG,
  },
  forslag: { knapp: "tekst", oppdrag: "tekst", gjor: "tekst", hvorfor: "tekst", type: CASE_VALG, lenke: CASE_VALG },
  del: {
    tittel: "tekst",
    kort: "tekst",
    oppdrag: "tekst",
    godtResultat: "tekst",
    fasit: "tekst",
    refleksjon: "tekst",
    iterasjoner: "barn",
    tid: CASE_VALG,
    filer: CASE_VALG,
    ferdighet: CASE_VALG,
    krav: CASE_VALG,
    anbefaltModell: CASE_VALG,
  },
};

/**
 * Det som må stå ordrett i tekstene i casene, i tillegg til det `beskytt` alltid tar (filnavn, e-post, versaler og
 * «sitater»): plassholdere («{tittel}»), stier i casemappen («kilde/innkommende/uke-48», «.leiv/ferdigheter/…»),
 * kolonnelister med semikolon («tall;fil;rad;kolonne») og ord i store bokstaver (UTKAST, USIKKER, OPPDIKTET, FORSLAG).
 */
export function casebeskyttelse(tekst: string): string[] {
  const ut = new Set<string>();
  for (const m of tekst.matchAll(/\{[A-Za-zæøåÆØÅ]+\}/gu)) ut.add(m[0]);
  for (const m of tekst.matchAll(/(?<![\p{L}\d])(?:kilde|resultat|\.leiv)\/[^\s,;:)»«]+/gu)) ut.add(m[0].replace(/\.+$/, ""));
  for (const m of tekst.matchAll(/(?<![\p{L}\d_])[\p{L}\d_]+(?:;[\p{L}\d_]+){2,}/gu)) ut.add(m[0]);
  for (const m of tekst.matchAll(/(?<![\p{L}\d])[A-ZÆØÅ]{4,}(?![\p{L}\d])/gu)) ut.add(m[0]);
  return [...ut];
}

interface Casefilflagg {
  sprakvask?: unknown;
  grunn?: unknown;
  tekstkilde?: unknown;
  laget?: unknown;
}

/** «kurs/caser/<id>/…» → id-en og resten av stien. */
export function casesti(rel: string): { id: string; resten: string } | undefined {
  const m = /^kurs\/caser\/(\d{2}-[a-z0-9-]+)\/(.+)$/.exec(rel);
  return m ? { id: m[1]!, resten: m[2]! } : undefined;
}

/**
 * kurs/caser/<id>/case.json: `tittel`, `kort`, `oppdrag`, `godtResultat`, `fasit`, `refleksjon` og forslagene
 * (`knapp`, `oppdrag`, `gjor`, `hvorfor`), og det samme i hver del. Datafilene i casen (CSV, Excel, Word, JSON, bilder)
 * står i `hoppet` med grunnen. Tekstfilene vaskes hver for seg (se `uttrekkFil`).
 */
export function uttrekkCase(fil: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const s = new Samler({ fil, overstyr: valg.overstyr ?? {}, mal: valg.mal });
  let rot: unknown;
  try {
    rot = JSON.parse(kilde);
  } catch {
    s.ukjente.push({ fil, sted: "", tekst: kilde.slice(0, 60), grunn: "case.json er ikke gyldig JSON, så tekstene i den er ikke med" });
    return s.resultat();
  }
  if (!rot || typeof rot !== "object" || Array.isArray(rot)) {
    s.ukjente.push({ fil, sted: "", tekst: kilde.slice(0, 60), grunn: "case.json er ikke et JSON-objekt" });
    return s.resultat();
  }
  const besok = (slag: "case" | "forslag" | "del", o: Record<string, unknown>, sti: Sti) => {
    for (const [nokkel, v] of Object.entries(o)) {
      const her = [...sti, nokkel];
      const regel = CASEFELT[slag][nokkel];
      if (!regel) {
        if (harBokstaver(v)) s.ukjente.push({ fil, sted: stiTekst(her), tekst: tekstAv(v), grunn: `ukjent felt «${nokkel}» i case.json (${slag})` });
        continue;
      }
      if (typeof regel === "object") {
        if (regel !== CASE_VALG && harBokstaver(v)) s.hopp(stiTekst(her), tekstAv(v), regel.hopp);
        continue;
      }
      const tekst = (x: unknown, xsti: Sti) => {
        if (typeof x === "string") s.legg(stiTekst(xsti), x, { type: "json", sti: xsti, fra: 0, raa: x }, { beskytt: casebeskyttelse(x), data: false });
      };
      if (regel === "tekst") {
        if (Array.isArray(v)) v.forEach((x, n) => tekst(x, [...her, n]));
        else tekst(v, her);
      } else if (regel === "barn" && Array.isArray(v)) {
        v.forEach((x, n) => {
          if (x && typeof x === "object" && !Array.isArray(x)) besok(nokkel === "deler" ? "del" : "forslag", x as Record<string, unknown>, [...her, n]);
        });
      }
    }
  };
  const c = rot as Record<string, unknown>;
  besok("case", c, []);
  // Datafilene står i hoppet med grunnen. Tekstfilene (.md og .txt) vaskes hver for seg, eller hoppes over der (sprakvask: false).
  const mappe = fil.replace(/\/case\.json$/, "");
  if (Array.isArray(c.filer))
    for (const f of c.filer as (Casefilflagg & { navn?: unknown })[]) {
      if (typeof f?.navn !== "string" || /\.(md|txt)$/i.test(f.navn)) continue;
      const grunn = f.laget === "ssb" ? "offentlig kilde, ordrett" : "data i casen";
      s.hoppet.push({ fil: `${mappe}/filer/${f.navn}`, sted: "fil", tekst: f.navn, grunn });
    }
  return s.resultat();
}

/**
 * En tekstfil i en case (`filer/**` eller `tekstkilde/`): flagget står i case.json. `sprakvask: false` gir bare en linje i
 * `hoppet` med grunnen. En tekstkilde arver flagget fra Word-filen som lages av den.
 */
export function uttrekkCasefil(rot: string, rel: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const sti = casesti(rel)!;
  let filer: (Casefilflagg & { navn?: unknown })[] = [];
  try {
    const c = JSON.parse(fs.readFileSync(path.join(rot, "kurs", "caser", sti.id, "case.json"), "utf8")) as { filer?: unknown };
    if (Array.isArray(c.filer)) filer = c.filer as typeof filer;
  } catch {
    return { segmenter: [], hoppet: [], ukjente: [{ fil: rel, sted: "", tekst: "", grunn: `fant ikke en gyldig case.json for ${sti.id}, så flagget for språkvask er ukjent` }] };
  }
  const flagg = sti.resten.startsWith("filer/")
    ? filer.find((f) => f.navn === sti.resten.slice("filer/".length))
    : sti.resten.startsWith("tekstkilde/")
      ? filer.find((f) => f.tekstkilde === sti.resten.slice("tekstkilde/".length))
      : undefined;
  if (!flagg) return { segmenter: [], hoppet: [], ukjente: [{ fil: rel, sted: "", tekst: "", grunn: `filen står ikke i filer i case.json for ${sti.id}` }] };
  if (flagg.sprakvask === false) {
    const grunn = typeof flagg.grunn === "string" && flagg.grunn.trim() ? flagg.grunn : "sprakvask: false i case.json";
    return { segmenter: [], hoppet: [{ fil: rel, sted: "fil", tekst: kilde.split("\n")[0]!.slice(0, 80), grunn }], ukjente: [] };
  }
  return uttrekkMarkdown(rel, kilde, { ...valg, modul: false });
}

/**
 * Tekstlister (kurs/caser/tekster.json og ui/src/kurscase-tekst.json): hver streng er ett segment. Strenger over flere
 * linjer (malene for LESMEG.md) deles som markdown. Plassholdere som «{tittel}» står ordrett.
 */
export function uttrekkTekstliste(fil: string, kilde: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const s = new Samler({ fil, overstyr: valg.overstyr ?? {}, mal: valg.mal });
  let rot: unknown;
  try {
    rot = JSON.parse(kilde);
  } catch {
    s.ukjente.push({ fil, sted: "", tekst: kilde.slice(0, 60), grunn: "fila er ikke gyldig JSON, så tekstene i den er ikke med" });
    return s.resultat();
  }
  const besok = (v: unknown, sti: Sti) => {
    if (typeof v === "string") {
      if (v.includes("\n")) s.markdownIJson(sti, v, { beskytt: casebeskyttelse(v) });
      else s.legg(stiTekst(sti), v, { type: "json", sti, fra: 0, raa: v }, { beskytt: casebeskyttelse(v), data: false });
    } else if (Array.isArray(v)) v.forEach((x, n) => besok(x, [...sti, n]));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k === "//" || k === "$schema") continue;
        besok(x, [...sti, k]);
      }
  };
  besok(rot, []);
  return s.resultat();
}

/* =====================================================================================================================
   Filer
   ===================================================================================================================== */

/** Filstien slik den står i segmenter og logg: relativt til rotmappen og med «/». Filer utenfor rotmappen får hele stien. */
export function relativ(rot: string, fil: string): string {
  const abs = path.resolve(rot, fil);
  const rel = path.relative(rot, abs);
  return (rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel).split(path.sep).join("/");
}

/** Tekstlistene med tekster om casene: serverens (og LESMEG-malene) og grensesnittets. */
export const TEKSTLISTER = ["kurs/caser/tekster.json", "ui/src/kurscase-tekst.json"];

/**
 * Velger uttrekk etter filnavnet: spor.json, tekstlistene, en case (case.json, eller en tekstfil i casen med flagget fra
 * case.json), en film (.json) eller markdown (en modul når den har forside).
 */
export function uttrekkFil(rot: string, fil: string, valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const abs = path.resolve(rot, fil);
  const rel = relativ(rot, abs);
  const kilde = fs.readFileSync(abs, "utf8");
  if (path.basename(abs) === "spor.json") return uttrekkSpor(rel, kilde, valg);
  if (TEKSTLISTER.includes(rel)) return uttrekkTekstliste(rel, kilde, valg);
  const sak = casesti(rel);
  if (sak && sak.resten === "case.json") return uttrekkCase(rel, kilde, valg);
  if (sak && /^(filer|tekstkilde)\//.test(sak.resten)) return uttrekkCasefil(rot, rel, kilde, valg);
  if (abs.endsWith(".json")) return uttrekkSnutt(rel, kilde, valg);
  return uttrekkMarkdown(rel, kilde, { ...valg, modul: /^---\r?\n/.test(kilde) });
}

/**
 * Filene i casene som språkvasken leser: tekstlistene, hver case.json, tekstfilene i filer/ (.md og .txt, i alle
 * undermapper) og tekstkildene til Word-filene (tekstkilde/*.md). Filer med `sprakvask: false` er med, men gir bare en
 * linje i `hoppet` (se `uttrekkCasefil`).
 */
export function casefiler(rot: string): string[] {
  const caser = path.join(rot, "kurs", "caser");
  const ut: string[] = TEKSTLISTER.filter((f) => fs.existsSync(path.join(rot, f)));
  const tre = (mappe: string, ende: RegExp): string[] => {
    let poster: fs.Dirent[];
    try {
      poster = fs.readdirSync(mappe, { withFileTypes: true });
    } catch {
      return [];
    }
    return poster
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .flatMap((d) => (d.isDirectory() ? tre(path.join(mappe, d.name), ende) : d.isFile() && ende.test(d.name) ? [path.join(mappe, d.name)] : []));
  };
  let ider: string[] = [];
  try {
    ider = fs
      .readdirSync(caser, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{2}-[a-z0-9-]+$/.test(d.name))
      .map((d) => d.name)
      .sort();
  } catch {
    return ut;
  }
  for (const id of ider) {
    const mappe = path.join(caser, id);
    if (!fs.existsSync(path.join(mappe, "case.json"))) continue;
    ut.push(
      relativ(rot, path.join(mappe, "case.json")),
      ...tre(path.join(mappe, "filer"), /\.(md|txt)$/).map((f) => relativ(rot, f)),
      ...tre(path.join(mappe, "tekstkilde"), /\.md$/).map((f) => relativ(rot, f)),
    );
  }
  return ut;
}

/** Filene i kurset: kurs/*.md (moduler og README), kurs/snutter/*.json, kurs/spor.json og casene (`casefiler`). */
export function kursfiler(rot: string): string[] {
  const kurs = path.join(rot, "kurs");
  const liste = (mappe: string, ende: string) => {
    try {
      return fs
        .readdirSync(mappe)
        .filter((f) => f.endsWith(ende) && !f.endsWith(".schema.json"))
        .sort()
        .map((f) => relativ(rot, path.join(mappe, f)));
    } catch {
      return [];
    }
  };
  const spor = fs.existsSync(path.join(kurs, "spor.json")) ? ["kurs/spor.json"] : [];
  return [...liste(kurs, ".md"), ...spor, ...liste(path.join(kurs, "snutter"), ".json"), ...casefiler(rot)];
}

/** Uttrekk fra flere filer samlet. */
export function uttrekkFiler(rot: string, filer: string[], valg: { overstyr?: Overstyring; mal?: Malform } = {}): Uttrekk {
  const ut: Uttrekk = { segmenter: [], hoppet: [], ukjente: [] };
  for (const f of filer) {
    const u = uttrekkFil(rot, f, valg);
    ut.segmenter.push(...u.segmenter);
    ut.hoppet.push(...u.hoppet);
    ut.ukjente.push(...u.ukjente);
  }
  return ut;
}

/** Hele kurset. */
export function uttrekkKurs(rot: string, valg: { overstyr?: Overstyring } = {}): Uttrekk {
  return uttrekkFiler(rot, kursfiler(rot), valg);
}

const FORKLARING: Record<string, string> = { markdown: "markdown: avsnitt, punkter og celler", pluss: "linjene med +", celler: "tabellceller" };

/** FELTLISTE som lesbar tekst (npm run sprakvask -- --felt). */
export function feltlisteTekst(): string {
  const med: string[] = [];
  const uten: string[] = [];
  for (const [slag, felt] of Object.entries(FELTLISTE)) {
    for (const [nokkel, regel] of Object.entries(felt)) {
      const navn = `  ${slag}.${nokkel}`;
      if (typeof regel === "function") med.push(`${navn} (kommer an på elementet, se FELTLISTE)`);
      else if (typeof regel === "object") uten.push(`${navn}: ${regel.hopp}`);
      else if (regel !== "barn") med.push(`${navn}${FORKLARING[regel] ? ` (${FORKLARING[regel]})` : ""}`);
    }
  }
  return [
    "Med i språkvasken (filmer):",
    ...med,
    "",
    "Ikke med (filmer):",
    ...uten,
    `  Alle slag: ${Object.keys(ALLTID_HOPP).join(", ")} (regi, tider, id-er og valg)`,
    "",
    "Særregler:",
    "  Skrivefeltet: /-kommandoer, @-omtaler og biter av en melding (skrevet i flere deler, etter en snarvei eller med en",
    "    retting) vaskes ikke hver for seg. Meldingen de blir til, vaskes og får en merknad om bitene.",
    "  Språkvask-siden: «malform» på en kjøring bestemmer målformen for «etter».",
    "  «//»: «sprakvask: nynorsk» setter målformen for et objekt og alt under det.",
  ].join("\n");
}
