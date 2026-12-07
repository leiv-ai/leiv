import { lesKonfig, type Malform } from "./konfig.js";
import { finnBorealis, lokalOllamaUrl, ollamaChat, ollamaModeller, ollamaTilgjengelig, OLLAMA_IKKE_LOKAL, type OllamaModell } from "./ollama.js";
import { Turfeil } from "./agent/typer.js";
import { annenBrukerTekst, sjekkTjenesteeier } from "./lokaltjeneste.js";

export type Vaskestil = "klarspråk" | "formell" | "uformell";

export interface Vaskeresultat {
  vasket: boolean;
  tekst: string;
  modell?: string;
  /** Advarsler hvis noe faktisk innhold ser ut til å ha forsvunnet eller kommet til i vasken (se `kontrollerVask`). */
  advarsler: string[];
  /** Når teksten ikke ble vasket: instruksen til agenten (verktøyet sprakvask). Vises ikke til brukeren. */
  melding?: string;
  /** Når teksten ikke ble vasket: hvorfor. POST /api/sprakvask gjør den om til en tekst til brukeren (`vaskefeil`). */
  kode?: "ollama-nede" | "ikke-installert" | "ikke-lokal" | "annen-bruker";
}

/** Koden i feilsvaret fra POST /api/sprakvask. */
export type Vaskefeilkode = "ollama-nede" | "ikke-installert" | "lokal-treg" | "feil";

/** Tekstene til brukeren når språkvasken ikke kan gjøres. Agenten får egne instrukser (`Vaskeresultat.melding`). */
export const VASKEFEIL = {
  "ollama-nede": "Ollama kjører ikke. Start Ollama og prøv igjen.",
  "ikke-installert": "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.",
  "annen-bruker":
    "Ollama på denne maskinen kjører under en annen brukerkonto, så Leiv sender ikke teksten dit. Start Ollama på din egen konto på en annen port, og endre Ollama-adressen i Leiv.",
} as const;

/**
 * Svaret til grensesnittet når språkvasken ikke ble gjort: HTTP-status, norsk tekst til brukeren og en kode grensesnittet
 * kan vise en knapp for. `grunn` er `kode` fra et resultat som ikke ble vasket, eller feilen som ble kastet. Aldri «fetch
 * failed», og aldri instruksen til agenten.
 */
export function vaskefeil(grunn: unknown): { status: number; feil: string; kode: Vaskefeilkode } {
  if (grunn === "ollama-nede") return { status: 503, feil: VASKEFEIL["ollama-nede"], kode: "ollama-nede" };
  if (grunn === "ikke-installert") return { status: 409, feil: VASKEFEIL["ikke-installert"], kode: "ikke-installert" };
  if (grunn === "ikke-lokal") return { status: 409, feil: OLLAMA_IKKE_LOKAL, kode: "feil" };
  if (grunn === "annen-bruker") return { status: 409, feil: VASKEFEIL["annen-bruker"], kode: "feil" };
  if (grunn instanceof Turfeil && grunn.kode === "lokal-treg") return { status: 503, feil: grunn.message, kode: "lokal-treg" };
  if (grunn instanceof Turfeil && grunn.kode === "lokal-nede") return { status: 503, feil: grunn.message, kode: "ollama-nede" };
  const melding = grunn instanceof Error ? grunn.message : typeof grunn === "string" ? grunn : "";
  const feil = !melding || /fetch failed|terminated|socket/i.test(melding) ? "Språkvasken feilet. Prøv igjen." : melding;
  return { status: 500, feil, kode: "feil" };
}

export interface Borealisstatus {
  ollama: boolean;
  installert: boolean;
  modell?: string;
  storrelseGB?: number;
  varianter?: Partial<Record<"4b" | "27b", string>>;
}

/** Ollama legger på «:latest» når navnet ikke har en tagg. */
const modellnavn = (navn: string) => {
  const n = navn.trim().toLowerCase();
  return /:[^/]+$/.test(n) ? n : `${n}:latest`;
};

/**
 * Borealis-modellen språkvasken bruker: den brukeren valgte (Innstillinger og veiviseren lagrer den i konfig.borealis.modell)
 * når den er installert, ellers den største installerte. Har brukeren både 27B og 4B fordi 27B var for tung, brukes 4B.
 */
export function valgtBorealis(modeller: OllamaModell[], onsket?: string): OllamaModell | undefined {
  const valgt = onsket ? installertBorealis(modeller, onsket) : undefined;
  return valgt ?? finnBorealis(modeller);
}

/**
 * Den installerte Borealis-modellen med navnet (store og små bokstaver og «:latest» likt), eller undefined når navnet ikke
 * finnes i Ollama eller ikke er en Borealis-modell. POST /api/konfig godtar bare slike navn i `borealisModell`.
 */
export function installertBorealis(modeller: OllamaModell[], navn: string): OllamaModell | undefined {
  if (!/borealis/i.test(navn)) return undefined;
  return modeller.find((m) => /borealis/i.test(m.name) && modellnavn(m.name) === modellnavn(navn));
}

export async function borealisStatus(): Promise<Borealisstatus> {
  const k = lesKonfig();
  const ollama = await ollamaTilgjengelig(k.borealis.ollamaUrl);
  if (!ollama) return { ollama, installert: false };
  const modeller = await ollamaModeller(k.borealis.ollamaUrl);
  const funnet = valgtBorealis(modeller, k.borealis.modell);
  const varianter: Borealisstatus["varianter"] = {};
  for (const modell of modeller) {
    if (!/borealis/i.test(modell.name)) continue;
    const treff = modell.name.split("/").at(-1)?.match(/(?:^|[^a-z0-9])(4b|27b)(?:$|[^a-z0-9])/i);
    const milliarder = /^(\d+(?:\.\d+)?)\s*B$/i.exec(modell.details?.parameter_size ?? "");
    const storrelse = treff?.[1]?.toLowerCase() ?? (milliarder && `${Math.round(Number(milliarder[1]))}b`);
    if (storrelse !== "4b" && storrelse !== "27b") continue;
    if (!varianter[storrelse] || modell === funnet) varianter[storrelse] = modell.name;
  }
  return {
    ollama,
    installert: Boolean(funnet),
    modell: funnet?.name,
    varianter,
    storrelseGB: funnet ? Math.round((funnet.size / 1024 ** 3) * 10) / 10 : undefined,
  };
}

const STILER: Record<Vaskestil, string> = {
  klarspråk:
    "Skriv i klarspråk: det viktigste først, korte og tydelige setninger, aktiv form, konkrete verb fremfor substantivsyke, og et språk mottakeren forstår første gang.",
  formell:
    "Skriv i en formell, saklig og høflig stil som passer for offentlige brev, vedtak og notater, men uten unødvendig byråkratspråk.",
  uformell: "Skriv i en vennlig, naturlig og muntlig stil, men fortsatt korrekt.",
};

export function vaskeprompt(mal: Malform, stil: Vaskestil): string {
  const form =
    mal === "nynorsk"
      ? "Teksten skal vere på korrekt nynorsk etter gjeldande rettskriving. Omset han til nynorsk dersom han er på bokmål."
      : "Teksten skal være på korrekt bokmål etter gjeldende rettskriving. Oversett den til bokmål dersom den er på et annet språk eller på nynorsk.";
  return [
    "Du er språkvaskeren i Leiv, og du er Nasjonalbibliotekets norske språkmodell NB Borealis.",
    "Oppgaven din er å forbedre språket i teksten du får, slik at den blir idiomatisk, korrekt og naturlig norsk.",
    form,
    STILER[stil],
    "Strenge regler:",
    "1. Ikke endre fakta, tall, beløp, datoer, navn, saksnumre, lovhenvisninger (§), lenker eller sitater.",
    "2. Ikke legg til nytt innhold og ikke fjern innhold.",
    "3. Behold formatering (Markdown, overskrifter, lister, tabeller og kodeblokker). Ikke endre innholdet i kodeblokker.",
    "4. Svar KUN med den ferdig vaskede teksten, uten innledning, forklaring eller anførselstegn rundt.",
  ].join("\n");
}

const MANEDER = "januar|februar|mars|april|mai|juni|juli|august|september|oktober|november|desember";
/** Paragraf med tokengrense: «§ 14» skal ikke finnes i «§ 141». */
const PARAGRAF = "§+\\s?\\d+[a-z]?(?:\\s?-\\s?\\d+[a-z]?)?(?![\\d\\p{L}])";

interface Hardtelement {
  /** Slik det står i teksten. */
  vist: string;
  /** Normalisert form som sammenlignes (uten mellomrom og tusenskille, små bokstaver). */
  normal: string;
}

/**
 * Typene «harde» elementer, i den rekkefølgen de plukkes ut. Det som er funnet, fjernes før neste type, så «§ 24» ikke også
 * gir tallet 24, og datoen «15. desember 2026» ikke gir tallene 15 og 2026.
 */
const HARDE: { monster: RegExp; normal: (treff: RegExpMatchArray) => string }[] = [
  { monster: /\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g, normal: (t) => t[0] },
  // Lovnavn foran paragrafen: «offentleglova § 14» skal ikke bli «forvaltningsloven § 14». Bokmål og nynorsk regnes som like.
  {
    monster: new RegExp(`(?<![\\p{L}\\d])([\\p{L}-]+?)(?:loven|lova|lov)\\s+(${PARAGRAF})`, "giu"),
    normal: (t) => `${t[1]!.toLowerCase()}lov${t[2]!.replace(/\s+/g, "").toLowerCase()}`,
  },
  { monster: new RegExp(PARAGRAF, "giu"), normal: (t) => t[0].replace(/\s+/g, "").toLowerCase() },
  {
    monster: new RegExp(`(?<!\\d)\\d{1,2}\\.\\s?(?:${MANEDER})(?:\\s\\d{4}(?!\\d))?`, "giu"),
    normal: (t) => t[0].replace(/\s+/g, "").toLowerCase(),
  },
  { monster: /(?<![\d.])\d{1,2}\.\d{1,2}\.\d{2,4}(?![\d])/g, normal: (t) => t[0] },
  // Tall: «15 000», «15.000» og «15000» er like. Desimaltegn regnes som komma.
  {
    monster: /(?<![\p{L}\d])(?:\d{1,3}(?:[ \u00a0.]\d{3})+|\d+)(?:[.,]\d+)?(?!\d)/gu,
    normal: (t) => {
      const tall = t[0].replace(/[ \u00a0]/g, "");
      return /^\d{1,3}(\.\d{3})+$/.test(tall) ? tall.replace(/\./g, "") : tall.replace(".", ",");
    },
  },
];

/** Alle harde elementer i teksten, med gjentakelser (se `HARDE`). */
function hardeElementerMedAntall(tekst: string): Hardtelement[] {
  const ut: Hardtelement[] = [];
  let rest = tekst;
  for (const { monster, normal } of HARDE) {
    for (const t of rest.matchAll(monster)) ut.push({ vist: t[0].replace(/\s+/g, " ").trim(), normal: normal(t) });
    rest = rest.replace(monster, (m) => " ".repeat(m.length));
  }
  return ut;
}

/** Plukker ut «harde» elementer som aldri skal forsvinne eller endres i en språkvask (hvert element én gang). */
export function hardeElementer(tekst: string): string[] {
  return [...new Set(hardeElementerMedAntall(tekst).map((e) => e.vist))].filter((t) => t.length > 0);
}

/**
 * Sammenligner de harde elementene i originalen og den vaskede teksten som multimengder: hvert tall, hver paragraf, dato,
 * lovhenvisning og lenke må finnes minst like mange ganger etterpå. Da fanges også endringer som «5 dager» → «15 dager»
 * og «§ 14» → «§ 141», som et søk etter delstrenger ikke ser. Med `nye` gir også harde elementer og navn som står i den
 * vaskede teksten, men ikke i originalen, en advarsel (språkvasken i appen; skriptene for innhold har sin egen kontroll).
 * Advarslene sier bare hva som mangler eller har kommet til. Den som viser dem, setter «Kontroller» eller «Kontroll» foran (én gang).
 */
export function kontrollerVask(original: string, vasket: string, valg: { nye?: boolean } = {}): string[] {
  const telling = (liste: Hardtelement[]) => {
    const m = new Map<string, number>();
    for (const e of liste) m.set(e.normal, (m.get(e.normal) ?? 0) + 1);
    return m;
  };
  const fra = hardeElementerMedAntall(original);
  const iVasket = telling(hardeElementerMedAntall(vasket));
  const iOriginal = telling(fra);
  const advarsler: string[] = [];
  const sett = new Set<string>();
  for (const e of fra) {
    if (sett.has(e.normal)) continue;
    sett.add(e.normal);
    const etter = iVasket.get(e.normal) ?? 0;
    const foer = iOriginal.get(e.normal) ?? 0;
    if (etter >= foer) continue;
    advarsler.push(
      etter === 0
        ? `«${e.vist}» finnes i originalen, men ikke i den vaskede teksten.`
        : `«${e.vist}» står ${foer} ganger i originalen, men ${etter} ${etter === 1 ? "gang" : "ganger"} i den vaskede teksten.`,
    );
  }
  if (!valg.nye) return advarsler;
  // Det som har kommet til: en språkmodell kan dikte opp en hjemmel, et tall, en dato eller et navn.
  const nye = new Set<string>();
  for (const e of hardeElementerMedAntall(vasket)) if (!iOriginal.has(e.normal) && !sett.has(e.normal)) (sett.add(e.normal), nye.add(e.vist));
  const ordene = new Set(original.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const kjent = (navn: string) =>
    navn.split("-").every((d) => ordene.has(d) || ordene.has(`${d}s`) || (d.endsWith("s") && ordene.has(d.slice(0, -1))));
  for (const n of navnI(vasket)) if (!kjent(n.toLowerCase())) nye.add(n);
  for (const n of nye) advarsler.push(`«${n}» står i den vaskede teksten, men ikke i originalen.`);
  return advarsler;
}

/** Ord med stor forbokstav inne i en setning, som regel navn: ikke først i teksten, i en linje eller etter punktum eller kolon. */
function navnI(tekst: string): string[] {
  return [...new Set(tekst.normalize("NFC").match(/(?<=[\p{Ll}\p{N},)][ \t]+)\p{Lu}[\p{L}-]*\p{L}/gu) ?? [])];
}

/**
 * Splitter lange tekster i avsnittsbiter så Borealis får håndterbare porsjoner. Bitene er nøyaktige utsnitt av teksten,
 * med de tomme linjene etter hvert avsnitt, så de kan settes sammen igjen uten å endre linjeskiftene.
 */
function delOpp(tekst: string, maks = 6000): string[] {
  if (tekst.length <= maks) return [tekst];
  const deler: string[] = [];
  let gjeldende = "";
  for (const avsnitt of tekst.split(/(?<=\n[ \t]*\n)(?=[^\n])/)) {
    if (gjeldende && gjeldende.length + avsnitt.length > maks) {
      deler.push(gjeldende);
      gjeldende = "";
    }
    gjeldende += avsnitt;
  }
  if (gjeldende) deler.push(gjeldende);
  return deler;
}

/* ---------- Linjestrukturen ---------- */
// Borealis kan slå sammen linjer, ta bort tomme linjer eller mellomrommene som gir hardt linjeskift i Markdown. Da havnet
// overskrifter og felt på samme linje i referater og brev («Møte: … Dato: …»). Den vaskede teksten settes derfor inn i
// originalens linjer: samme linjer, tomme linjer, merker foran og harde linjeskift bak, med vaskens innhold i hver linje.

/**
 * Det som står foran innholdet i en linje og skal stå likt etter vasken: innrykk, sitat (>), overskrift (#), punkt
 * (-, *, +, •) og nummer («1. », «2) »). «24. november» er en dato, ikke et nummer: et nummer har ikke liten bokstav etter seg.
 */
const FORAN = /^[ \t]*(?:>[ \t]?)*(?:#{1,6}[ \t]+|[-*+•][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,3}[.)][ \t]+(?!\p{Ll})(?:\[[ xX]\][ \t]+)?)?/u;
/**
 * Hardt linjeskift i Markdown til slutt i linjen: to mellomrom eller \. Mellomrommene telles bare fra starten av en rekke
 * (tegnet foran er ikke et mellomrom), så en lang rekke mellomrom midt i linjen leses én gang (lineær tid).
 */
const BAK = /(?<! ) {2,}$|\\$/;
const tomLinje = (l: string) => !l.trim();

/** Hvilke linjer som er kode (mellom ``` eller ~~~). De settes alltid tilbake som de var. */
function kodelinjer(linjer: string[]): boolean[] {
  let gjerde = "";
  return linjer.map((l) => {
    const m = /^\s*(`{3,}|~{3,})/.exec(l);
    if (gjerde) {
      if (m && m[1]![0] === gjerde[0] && m[1]!.length >= gjerde.length) gjerde = "";
      return true;
    }
    if (m) gjerde = m[1]!;
    return !!m;
  });
}

/** Én vasket linje satt inn i originallinjen: originalens merke foran og harde linjeskift bak, vaskens innhold. */
function settInnLinje(original: string, vasket: string): string {
  const cr = original.endsWith("\r") ? "\r" : "";
  const o = cr ? original.slice(0, -1) : original;
  // En tabellrad brukes bare når cellene er de samme.
  if (/^\s*\|/.test(o)) {
    const skiller = (s: string) => (s.match(/\|/g) ?? []).length;
    const v = vasket.trim();
    return v.startsWith("|") && skiller(v) === skiller(o) ? `${/^\s*/.exec(o)![0]}${v}${cr}` : original;
  }
  const foran = FORAN.exec(o)![0];
  const bak = BAK.exec(o)?.[0] ?? "";
  const innhold = vasket.trim().slice(FORAN.exec(vasket.trim())![0].length).replace(/\\$/, "").trim();
  return innhold ? `${foran}${innhold}${bak}${cr}` : original;
}

/**
 * Den vaskede teksten med originalens linjestruktur (se over). Gir null når vasken har slått sammen eller delt linjer, så
 * linjene ikke kan pares. Et enkelt avsnitt pares alltid: delte Borealis det, settes det sammen igjen.
 */
export function medSammeLinjer(original: string, vasket: string): string | null {
  const linjer = original.split("\n");
  const kode = kodelinjer(linjer);
  const nye = vasket.split("\n").filter((l) => !tomLinje(l));
  const antall = linjer.filter((l) => !tomLinje(l)).length;
  if (antall === 1 && nye.length > 1) nye.splice(0, nye.length, nye.map((l) => l.trim()).join(" "));
  if (!nye.length || nye.length !== antall) return null;
  let n = 0;
  return linjer.map((l, i) => (tomLinje(l) ? l : kode[i] ? (n++, l) : settInnLinje(l, nye[n++]!))).join("\n");
}

/*
 * Når linjene ikke kan pares: Borealis får aldri en setningsbit, for da fullfører modellen setningen selv og
 * kan dikte opp innhold. Svaret for hele biten brukes, og bare linjeskiftene som er struktur, settes inn igjen: overskrift,
 * punkt, tabellrad, kode, felt som «Dato: …», en linje som bare er uthevet, hardt linjeskift og linjer som slutter en
 * setning. Linjer som slutter midt i en setning (tekst limt inn fra PDF eller e-post), hører sammen og blir én linje.
 */

/** Felt som «Møte: …», «Tid og sted: …» og «**Referent:** …»: etiketten, kolon og et mellomrom. */
const FELT = /^(?:\*\*|__)?\p{Lu}[^:\n]{0,40}?(?:\*\*|__)?:(?:\*\*|__)?(?=[ \t]|$)/u;
/** En linje som bare er uthevet («**Klagen din**»), som regel en overskrift. */
const UTHEVET = /^[ \t]*(\*\*|__|\*|_)(?=\S)[^*_\n]+?\1:?[ \t]*$/;
const tabellrad = (l: string) => /^\s*\|/.test(l);
/** Merket foran innholdet (#, -, 1., >), uten innrykket. */
const merke = (l: string) => FORAN.exec(l)![0].trim();

/**
 * Om linjeskiftet mellom to linjer bare er et ombrekk midt i en setning: linjen slutter uten punktum, kolon eller lignende,
 * og neste linje begynner med liten bokstav uten merke foran. Ellers er linjeskiftet struktur og skal stå.
 */
export function midtISetning(linje: string, neste: string): boolean {
  const l = linje.replace(/\r$/, "");
  if (BAK.test(l) || tabellrad(l) || tabellrad(neste) || /^#/.test(merke(l)) || UTHEVET.test(l) || merke(neste)) return false;
  if (/[.!?:;]/.test(etterSisteOrd(l.trimEnd()))) return false;
  return /^\s*\p{Ll}/u.test(neste);
}

const ORDTEGN = /[\p{L}\p{N}]/u;

/** Tegnene etter siste bokstav eller siffer i linjen. Leses bakfra, så en lang linje uten bokstaver tar lineær tid. */
function etterSisteOrd(linje: string): string {
  let i = linje.length;
  while (i > 0) {
    const kode = linje.charCodeAt(i - 1);
    const bredde = kode >= 0xdc00 && kode <= 0xdfff && i > 1 ? 2 : 1;
    if (ORDTEGN.test(linje.slice(i - bredde, i))) break;
    i -= bredde;
  }
  return linje.slice(i);
}

/** Linjene som hører sammen (fra og med, til), og om de er kode. Tomme linjer er ikke med: de står som de er. */
function segmenter(linjer: string[], kode: boolean[]): { fra: number; til: number; kode: boolean }[] {
  const ut: { fra: number; til: number; kode: boolean }[] = [];
  for (let i = 0; i < linjer.length; i++) {
    if (tomLinje(linjer[i]!) && !kode[i]) continue;
    const forrige = ut[ut.length - 1];
    if (forrige && !forrige.kode && !kode[i] && forrige.til === i && midtISetning(linjer[i - 1]!, linjer[i]!)) forrige.til = i + 1;
    else ut.push({ fra: i, til: i + 1, kode: !!kode[i] });
  }
  return ut;
}

/** Ordene i en tekst (skilt med mellomrom), med plassen i teksten. */
function ordMedPlass(tekst: string): { ord: string; fra: number; til: number }[] {
  return [...tekst.matchAll(/\S+/g)].map((m) => ({ ord: m[0], fra: m.index, til: m.index + m[0].length }));
}

/** Et ord slik det sammenlignes: små bokstaver uten tegn foran og bak («**Klagen» → «klagen»). Tegn alene står («|», «-»). */
const sammenlign = (o: string) => o.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || o;

/**
 * Hvilket ord i svaret hvert ord i originalen er paret med (lengste felles delsekvens), eller -1. Er tekstene for lange for
 * tabellen, pares ingen ord, og grensene legges forholdsvis.
 */
function parOrd(a: string[], b: string[]): Int32Array {
  const par = new Int32Array(a.length).fill(-1);
  const n = a.length;
  const m = b.length;
  if (!n || !m || n * m > 4_000_000) return par;
  const bredde = m + 1;
  const lcs = new Uint16Array((n + 1) * bredde);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * bredde + j] = a[i] === b[j] ? lcs[(i + 1) * bredde + j + 1]! + 1 : Math.max(lcs[(i + 1) * bredde + j]!, lcs[i * bredde + j + 1]!);
    }
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) par[i++] = j++;
    else if (lcs[(i + 1) * bredde + j]! >= lcs[i * bredde + j + 1]!) i++;
    else j++;
  }
  return par;
}

/**
 * Deler svaret i like mange biter som det er segmenter i originalen. Grensen før hvert segment legges ved ordet i svaret
 * som er paret med segmentets første ord. Er det ordet skrevet om, legges grensen i det omskrevne stykket: helst der
 * svaret har et linjeskift, ellers etter et punktum eller kolon, ellers forholdsvis.
 */
function delSvaret(segmenttekster: string[], svar: string): string[] {
  const svarord = ordMedPlass(svar);
  const linjestart = new Set<number>();
  svarord.forEach((o, k) => {
    if (k === 0 || svar.slice(svarord[k - 1]!.til, o.fra).includes("\n")) linjestart.add(k);
  });
  const originalord: string[] = [];
  const grenser: number[] = [];
  for (const t of segmenttekster) {
    grenser.push(originalord.length);
    originalord.push(...ordMedPlass(t).map((o) => o.ord));
  }
  const par = parOrd(originalord.map(sammenlign), svarord.map((o) => sammenlign(o.ord)));
  const n = originalord.length;
  const m = svarord.length;
  const plass: number[] = [];
  for (let s = 0; s < grenser.length; s++) {
    const g = grenser[s]!;
    if (s === 0) {
      plass.push(0);
      continue;
    }
    let i0 = g - 1;
    while (i0 >= 0 && par[i0]! < 0) i0--;
    let i1 = g;
    while (i1 < n && par[i1]! < 0) i1++;
    const j0 = i0 >= 0 ? par[i0]! : -1;
    const j1 = i1 < n ? par[i1]! : m;
    let p: number;
    if (i1 === g && i1 < n) p = j1;
    else {
      // Grensen ligger i et stykke Borealis skrev om: originalens ord i0+1 … i1-1 er svarets ord j0+1 … j1-1.
      const andel = (g - i0 - 1) / Math.max(1, i1 - i0 - 1);
      p = j0 + 1 + Math.round(andel * Math.max(0, j1 - j0 - 1));
      const kandidater = (godta: (k: number) => boolean) => {
        let best = -1;
        for (let k = j0 + 1; k <= j1 && k <= m; k++) if (godta(k) && (best < 0 || Math.abs(k - p) < Math.abs(best - p))) best = k;
        return best;
      };
      const linje = kandidater((k) => linjestart.has(k));
      const setning = linje < 0 ? kandidater((k) => k > 0 && k < m && /[.!?:][^\p{L}\p{N}]*$/u.test(svarord[k - 1]!.ord)) : -1;
      if (linje >= 0) p = linje;
      else if (setning >= 0) p = setning;
    }
    plass.push(Math.min(m, Math.max(p, plass[s - 1]!)));
  }
  return plass.map((fra, s) => {
    const til = s + 1 < plass.length ? plass[s + 1]! : m;
    if (fra >= til) return "";
    return svar.slice(svarord[fra]!.fra, svarord[til - 1]!.til).replace(/[ \t]*\r?\n[ \t]*/g, " ");
  });
}

/** Segmentet (én eller flere linjer i originalen) med vaskens tekst: merket fra første linje, hardt linjeskift fra siste. */
function settInnSegment(linjer: string[], bit: string, delt: boolean): string {
  const original = linjer.join("\n");
  if (!bit.trim()) return original;
  const forste = linjer[0]!.replace(/\r$/, "");
  const siste = linjer[linjer.length - 1]!;
  const cr = siste.endsWith("\r") ? "\r" : "";
  const bak = BAK.exec(cr ? siste.slice(0, -1) : siste)?.[0] ?? "";
  let tekst = bit.trim();
  if (delt) {
    // Svaret ble delt etter ordene: etiketten i et felt står (Borealis kan ha tatt den bort da linjene ble slått sammen),
    // og et komma eller semikolon fra sammenslåingen tas bort når linjen ikke sluttet slik.
    const innhold = forste.slice(FORAN.exec(forste)![0].length);
    const etikett = FELT.exec(innhold)?.[0];
    const vasketInnhold = tekst.slice(FORAN.exec(tekst)![0].length);
    if (etikett && !/^(?:\*\*|__)?\p{L}[^:\n]{0,40}?(?:\*\*|__)?:/u.test(vasketInnhold)) tekst = `${etikett} ${vasketInnhold}`;
    if (/[,;]$/.test(tekst) && !/[,;]\s*$/.test(siste.replace(/\r$/, ""))) tekst = tekst.slice(0, -1);
  }
  const mal = `${forste.replace(BAK, "")}${bak}${cr}`;
  const satt = settInnLinje(mal, tekst);
  // Står ordene som før, beholdes originalen med sine linjer og mellomrom (tabeller med justerte kolonner).
  const likt = (t: string) => t.replace(/\s+/g, " ").trim();
  return likt(satt) === likt(original) ? original : satt;
}

/**
 * Den vaskede teksten med originalens linjestruktur. Kan linjene pares én til én, brukes `medSammeLinjer`. Ellers settes
 * svaret inn i segmentene (linjene som hører sammen, se `midtISetning`): linje for linje når svaret har like mange linjer
 * som det er segmenter, ellers delt etter ordene (`delSvaret`). Kode settes alltid tilbake som den var.
 */
export function medStruktur(original: string, vasket: string): string {
  const direkte = medSammeLinjer(original, vasket);
  if (direkte !== null) return direkte;
  const linjer = original.split("\n");
  const kode = kodelinjer(linjer);
  const segmentene = segmenter(linjer, kode);
  if (!segmentene.length) return original;
  const svarlinjer = vasket.split("\n").filter((l) => !tomLinje(l));
  const delt = svarlinjer.length !== segmentene.length;
  const biter = delt
    ? delSvaret(
        segmentene.map((s) => linjer.slice(s.fra, s.til).map((l) => l.replace(/\r$/, "").trim()).join(" ")),
        svarlinjer.map((l) => l.trim()).join("\n"),
      )
    : svarlinjer;
  const ut: string[] = [];
  let s = 0;
  for (let i = 0; i < linjer.length; i++) {
    const seg = segmentene[s];
    if (!seg || i < seg.fra) {
      ut.push(linjer[i]!);
      continue;
    }
    const egne = linjer.slice(seg.fra, seg.til);
    ut.push(seg.kode ? egne.join("\n") : settInnSegment(egne, biter[s] ?? "", delt));
    i = seg.til - 1;
    s++;
  }
  return ut.join("\n");
}

/** Instruksen til agenten når teksten ikke ble vasket (verktøyet sprakvask). */
const UVASKET = "Skriv selv etter klarspråksreglene, og si tydelig fra til brukeren at teksten ikke er vasket med Borealis.";

/**
 * Språkvasker teksten med NB Borealis. Kan ikke vasken gjøres (Ollama kjører ikke, Borealis er ikke lastet ned), gis et
 * resultat med `vasket: false`, `kode` og en instruks til agenten. Feil underveis (Ollama sluttet å svare, eller svarte
 * ikke i tide) kastes med norsk tekst (se `ollamaChat`).
 */
export async function sprakvask(
  tekst: string,
  valg: { mal?: Malform; stil?: Vaskestil; signal?: AbortSignal } = {},
): Promise<Vaskeresultat> {
  valg.signal?.throwIfAborted();
  const k = lesKonfig();
  const mal = valg.mal ?? k.malform;
  const stil = valg.stil ?? "klarspråk";
  const url = lokalOllamaUrl(k.borealis.ollamaUrl);
  if (!url) {
    return { vasket: false, tekst, advarsler: [], kode: "ikke-lokal", melding: `${OLLAMA_IKKE_LOKAL} ${UVASKET}` };
  }
  // Teksten kan ha personopplysninger: den sendes bare til en Ollama under brukerens egen konto (se src/lokaltjeneste.ts).
  if ((await sjekkTjenesteeier(url)).vurdering === "avvis") {
    return { vasket: false, tekst, advarsler: [], kode: "annen-bruker", melding: `${annenBrukerTekst(url, "Ollama")} ${UVASKET}` };
  }
  const status = await borealisStatus();
  valg.signal?.throwIfAborted();
  if (!status.ollama) {
    return {
      vasket: false,
      tekst,
      advarsler: [],
      kode: "ollama-nede",
      melding: `Ollama kjører ikke, så teksten er ikke språkvasket. ${UVASKET} Brukeren kan starte Ollama og prøve igjen.`,
    };
  }
  if (!status.installert || !status.modell) {
    return {
      vasket: false,
      tekst,
      advarsler: [],
      kode: "ikke-installert",
      melding: `NB Borealis er ikke tilgjengelig, så teksten er ikke språkvasket. ${UVASKET} Brukeren kan installere Borealis under Innstillinger.`,
    };
  }
  const system = vaskeprompt(mal, stil);
  const modell = status.modell;
  const vask = async (del: string) =>
    rensSvar(
      await ollamaChat(
        k.borealis.ollamaUrl,
        modell,
        [
          { role: "system", content: system },
          { role: "user", content: `Språkvask denne teksten:\n\n${del}` },
        ],
        valg.signal,
      ),
    );
  // Bitene er utsnitt av teksten med linjeskiftene sine. Hver bit vaskes med ett kall og får originalens linjestruktur
  // (se `medStruktur`). Ingen ekstra kall, og aldri mindre enn en hel bit til Borealis.
  const resultat: string[] = [];
  for (const del of delOpp(tekst)) {
    valg.signal?.throwIfAborted();
    if (tomLinje(del)) resultat.push(del);
    else resultat.push(medStruktur(del, await vask(del)));
  }
  const vasket = resultat.join("");
  return { vasket: true, tekst: vasket, modell, advarsler: kontrollerVask(tekst, vasket, { nye: true }) };
}

/** Fjerner vanlige innledninger modeller av og til legger til. */
function rensSvar(svar: string): string {
  return svar
    .replace(/^\s*(her er (den )?(vaskede|forbedrede|reviderte) teksten:?|vasket tekst:?)\s*/i, "")
    .trim();
}
