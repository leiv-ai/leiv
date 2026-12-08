/**
 * Enkle lesende kommandoer fra Claude Code. I «Spør først» går alle Claude Codes kommandoer via
 * Leivs godkjenning (`permissions.ask` med Bash, se `claudeArgumenter`). Uten det kjørte Claude Code selv lesende kommandoer
 * i arbeidsmappen, som `head -n 5 brev.txt`, og fila ble sendt til Anthropic uten at Leiv så den.
 *
 * Alle Claude Codes kommandoer får kortet «Kjøre kommandoen». Når brukeren har godkjent en enkel lesende kommando, ser Leiv
 * etter personopplysninger i det den vil skrive ut (`tekstFraLesekommando`), før det går til skyen.
 *
 * Her tolkes kommandoen strengt. Bare ett eller flere kjente lesende programmer (cat, head, tail, grep, sed -n …) med
 * vanlige ord, anførselstegn og `|` mellom seg regnes som enkle. Alt annet (variabler, `$(…)`, `;`, `&&`, omdirigering til
 * filer, jokertegn, `-exec`, `sed -i` …) er ikke enkelt. Hvert program har en egen liste over valgene Leiv godtar (`VALG`).
 * Et valg som ikke står der, gjør kommandoen ikke enkel.
 */
import fs from "node:fs";
import path from "node:path";
import { DinglendeLenkeFeil, MAKS_LES_FIL, absoluttUtenNormalisering, ekteMaalsti, sperretGrunn } from "./verktoy.js";
import { bomlesninger, kodingFraBom } from "./personvern.js";

/** Hvordan en fil leses: hele, de første eller siste linjene, et linjeområde, eller bare linjene som passer et mønster. */
export type Lesning =
  | { sti: string; hvordan: "hele" }
  | { sti: string; hvordan: "forste"; linjer: number }
  | { sti: string; hvordan: "siste"; linjer: number }
  | { sti: string; hvordan: "fra"; linje: number }
  | { sti: string; hvordan: "linjer"; fra: number; til: number }
  /** `file`: skriver ut tekst fra metadata inne i fila (kommentaren i et bilde, det opprinnelige navnet i en gzip). */
  | { sti: string; hvordan: "metadata" }
  | {
      sti: string;
      hvordan: "treff";
      /** Mønsteret som JavaScript-uttrykk, eller null når det ikke kan oversettes trygt (da sjekkes hele fila). */
      monster: RegExp | null;
      /**
       * Treffene, eller linjene rundt dem, kan bli ulike i tekst med tegn utenfor ASCII (se `avhengerAvLokalet` og `grep`).
       * Har fila slike tegn, sjekkes hele fila.
       */
      lokalavhengig?: boolean;
      /** Linjer før og etter hvert treff (`-B`, `-A`, `-C`). */
      foran: number;
      etter: number;
      rekursiv: boolean;
    };

export interface Lesekommando {
  /** Filene (og mappene, for `grep -r`) kommandoen skriver ut innhold fra. Tom: bare navn, størrelser eller antall. */
  lesninger: Lesning[];
  /** Alle ordene utenom valgene: filer, mapper og mønstre. Navnene i mappene og på filene blant dem sjekkes også. */
  ord: string[];
}

/* ---------- Ordene i kommandoen ---------- */

/** Tegn som har en egen betydning i skallet utenfor anførselstegn. Finnes ett av dem, er kommandoen ikke enkel. */
const SPESIELLE = new Set([..."\n\r;&<>()$`{}*?[]~!#\\"]);

/** Omdirigeringer som bare gjelder feilmeldinger, og som Claude Code ofte legger til. Ingen av dem skriver til en fil. */
const STILLE = new Set(["2>/dev/null", "2>&1"]);

/** Ordene i hver del av kommandoen (delt på `|`), eller null når kommandoen ikke er enkel. */
export function delOpp(kommando: string): string[][] | null {
  const deler: string[][] = [[]];
  let ord: string | null = null;
  let i = 0;
  const avslutt = () => {
    if (ord !== null) deler.at(-1)!.push(ord);
    ord = null;
  };
  while (i < kommando.length) {
    const c = kommando[i]!;
    if (c === " " || c === "\t") {
      avslutt();
      i++;
      continue;
    }
    if (ord === null) {
      const stille = [...STILLE].find((s) => kommando.startsWith(s, i) && /^(\s|$)/.test(kommando.slice(i + s.length, i + s.length + 1)));
      if (stille) {
        i += stille.length;
        continue;
      }
    }
    if (c === "|") {
      if (kommando[i + 1] === "|") return null;
      avslutt();
      if (!deler.at(-1)!.length) return null;
      deler.push([]);
      i++;
      continue;
    }
    if (c === "'") {
      const slutt = kommando.indexOf("'", i + 1);
      if (slutt < 0) return null;
      ord = (ord ?? "") + kommando.slice(i + 1, slutt);
      i = slutt + 1;
      continue;
    }
    if (c === '"') {
      const slutt = kommando.indexOf('"', i + 1);
      if (slutt < 0) return null;
      const innhold = kommando.slice(i + 1, slutt);
      // I doble anførselstegn tolker skallet fortsatt $, ` og \.
      if (/[$`\\!]/.test(innhold)) return null;
      ord = (ord ?? "") + innhold;
      i = slutt + 1;
      continue;
    }
    if (SPESIELLE.has(c)) return null;
    ord = (ord ?? "") + c;
    i++;
  }
  avslutt();
  if (!deler.at(-1)!.length) return null;
  return deler;
}

/* ---------- Programmene og valgene ---------- */

/**
 * Programmer som bare skriver ut navn, størrelser, antall eller tekst fra kommandolinjen, ikke innholdet i filer. `file`
 * står ikke her: den skriver ut tekst fra inne i fila, og fila sjekkes da som når den leses.
 */
const UTEN_INNHOLD = new Set(["ls", "wc", "stat", "du", "pwd", "echo", "basename", "dirname", "realpath", "tr"]);

/** Programmer som skriver ut hele innholdet i filene de får. */
const HELE = new Set(["cat", "nl", "sort", "uniq", "cut", "diff"]);

const GREP = new Set(["grep", "egrep", "fgrep"]);

/**
 * Valgene Leiv godtar for et program. Listen er med vilje kort: bare valg som verken skriver til filer, kjører andre
 * programmer, leser filnavn fra en fil eller venter for alltid, og som betyr det samme med GNU (Linux og Git Bash på
 * Windows) og BSD (macOS), eller gir en feil der de ikke finnes. Alt annet gir et kort:
 * - et valg som ikke står her, også en samling kortvalg («-nro») med én ukjent bokstav,
 * - et langvalg som ikke står med hele navnet (GNU godtar forkortelser som «--comp», og de kan bety noe helt annet),
 * - et langvalg med «=» når navnet foran «=» ikke står helt i listen (`--lines=5` går, `--li=5` gir kort),
 * - et valg etter en fil (GNU leser det som et valg, macOS som et filnavn), utenom valgene i `etterFil`.
 */
interface Valgliste {
  /** Kortvalg uten verdi. */
  korte: string;
  /** Kortvalg med verdi, i samme ord («-n5») eller i neste («-n 5»), og hva verdien kan være. */
  korteMedVerdi?: Record<string, RegExp>;
  /**
   * Kortvalg der verdien er valgfri på macOS (grep «-C»). «-C3» leses likt overalt. «-C 3» er tre linjer med GNU, men to
   * linjer med macOS, og der blir «3» det neste ordet (mønsteret). Da sjekker Leiv begge lesningene (se `grep`).
   */
  valgfriVerdi?: Record<string, RegExp>;
  /** Langvalg uten verdi. */
  lange?: readonly string[];
  /** Langvalg med verdien i neste ord («--lines 5») eller etter «=» («--lines=5»), og hva verdien kan være. */
  langeMedVerdi?: Record<string, RegExp>;
  /** Langvalg der verdien er valgfri, og bare kan stå etter «=» («--color=never»). Uten «=» gir de kort. */
  langeMedLik?: Record<string, RegExp>;
  /**
   * Langvalg med verdi som kan stå etter filene («grep -rn x . --include '*.ts'»). Begge plattformene leser dem som valg,
   * men med POSIXLY_CORRECT er de filnavn. Da sjekker Leiv ordene som filer også.
   */
  etterFil?: readonly string[];
  /** «-5» er et antall linjer (head og tail). */
  tallvalg?: boolean;
  /** Ord som begynner med «+», kan være gamle valg: `tail +5` skriver ut fra linje 5 med GNU. Da gir de kort. */
  utenPluss?: boolean;
  /** Etter «--» er alle ordene filer eller mønstre. Andre programmer enn grep gir kort for «--». */
  dobbelstrek?: boolean;
}

const TALL = /^\d+$/;
const TALL_FRA = /^\+?\d+$/;
const TEKST = /^[\s\S]+$/u;
const TEGN = /^[\s\S]$/u;
/** Feltene til cut: «2», «1,3», «2-5», «3-», «-4». */
const FELT = /^(\d+|\d+-\d*|-\d+)(,(\d+|\d+-\d*|-\d+))*$/;
/** Nøkkelen til sort: «2», «2,2n», «1.3,1.5r». */
const NOKKEL = /^\d+(\.\d+)?[bdfgiMhnRrV]*(,\d+(\.\d+)?[bdfgiMhnRrV]*)?$/;

const HEAD_TAIL: Valgliste = {
  korte: "qv",
  korteMedVerdi: { n: TALL_FRA, c: TALL_FRA },
  lange: ["--quiet", "--silent", "--verbose"],
  langeMedVerdi: { "--lines": TALL_FRA, "--bytes": TALL_FRA },
  tallvalg: true,
  utenPluss: true,
};

/** Farger i utskriften: bare «never» og «auto» (som gir det samme når utskriften går til Claude Code). */
const FARGE = /^(never|auto)$/;

const GREP_VALG: Valgliste = {
  korte: "rnivwxFEGclLqshHoIb",
  korteMedVerdi: { e: TEKST, m: TALL, A: TALL, B: TALL, d: /^(read|skip|recurse)$/, D: /^(read|skip)$/ },
  valgfriVerdi: { C: TALL },
  lange: [
    "--recursive", "--line-number", "--ignore-case", "--invert-match", "--word-regexp", "--line-regexp", "--fixed-strings",
    "--extended-regexp", "--basic-regexp", "--count", "--files-with-matches", "--files-without-match", "--quiet", "--silent",
    "--no-messages", "--no-filename", "--with-filename", "--only-matching", "--byte-offset",
  ],
  langeMedVerdi: {
    "--regexp": TEKST, "--max-count": TALL, "--after-context": TALL, "--before-context": TALL,
    "--directories": /^(read|skip|recurse)$/, "--devices": /^(read|skip)$/, "--include": TEKST, "--exclude": TEKST, "--exclude-dir": TEKST,
  },
  langeMedLik: { "--color": FARGE, "--colour": FARGE, "--context": TALL },
  etterFil: ["--include", "--exclude", "--exclude-dir"],
  dobbelstrek: true,
};

/** De tillatte valgene for hvert program Leiv kjenner (sed og find tolkes for seg). */
const VALG: Record<string, Valgliste> = {
  cat: { korte: "bensuvAETt", lange: ["--number", "--number-nonblank", "--squeeze-blank", "--show-all", "--show-ends", "--show-tabs", "--show-nonprinting"] },
  nl: { korte: "", korteMedVerdi: { b: /^[atn]$/, n: /^(ln|rn|rz)$/, w: TALL, v: TALL, i: TALL } },
  sort: {
    korte: "bdfghiMnrRsuVcCmz",
    korteMedVerdi: { k: NOKKEL, t: TEGN },
    lange: [
      "--ignore-leading-blanks", "--dictionary-order", "--ignore-case", "--general-numeric-sort", "--human-numeric-sort",
      "--ignore-nonprinting", "--month-sort", "--numeric-sort", "--reverse", "--random-sort", "--stable", "--unique",
      "--version-sort", "--merge", "--zero-terminated",
    ],
    langeMedVerdi: { "--key": NOKKEL, "--field-separator": TEGN },
    utenPluss: true,
  },
  uniq: {
    korte: "cdDiu",
    korteMedVerdi: { f: TALL, s: TALL, w: TALL },
    lange: ["--count", "--repeated", "--unique", "--ignore-case"],
    langeMedVerdi: { "--skip-fields": TALL, "--skip-chars": TALL, "--check-chars": TALL },
    utenPluss: true,
  },
  cut: {
    korte: "sn",
    korteMedVerdi: { b: FELT, c: FELT, f: FELT, d: TEGN },
    lange: ["--complement", "--only-delimited"],
    langeMedVerdi: { "--bytes": FELT, "--characters": FELT, "--fields": FELT, "--delimiter": TEGN },
  },
  // Uten -r og -N: da leser diff filer i undermapper, eller filer som bare finnes i den ene mappen.
  diff: {
    korte: "abBciqstTuwy",
    korteMedVerdi: { U: TALL, C: TALL },
    lange: [
      "--brief", "--report-identical-files", "--ignore-case", "--ignore-all-space", "--ignore-space-change", "--ignore-blank-lines",
      "--text", "--side-by-side", "--expand-tabs", "--initial-tab", "--strip-trailing-cr", "--minimal", "--suppress-common-lines",
    ],
    utenPluss: true,
  },
  head: HEAD_TAIL,
  tail: HEAD_TAIL,
  grep: GREP_VALG,
  egrep: GREP_VALG,
  fgrep: GREP_VALG,
  ls: {
    korte: "1aAcCdFgGhilmnoprRsStux",
    lange: ["--all", "--almost-all", "--human-readable", "--recursive", "--reverse", "--size", "--directory", "--classify", "--inode"],
    langeMedLik: { "--color": FARGE },
  },
  wc: { korte: "clwmL", lange: ["--bytes", "--chars", "--lines", "--words", "--max-line-length"] },
  file: { korte: "biL", lange: ["--brief", "--mime", "--mime-type"] },
  stat: { korte: "L", korteMedVerdi: { c: TEKST, f: TEKST } },
  du: { korte: "achksm", korteMedVerdi: { d: TALL }, lange: ["--all", "--total", "--human-readable", "--summarize"] },
  pwd: { korte: "LP" },
  echo: { korte: "neE" },
  basename: { korte: "a", korteMedVerdi: { s: TEKST } },
  dirname: { korte: "" },
  realpath: { korte: "emqs" },
  tr: { korte: "cCds" },
};

interface TolketValg {
  navn: string;
  verdi?: string;
  /** Verdien til et valg i `valgfriVerdi` sto i neste ord. */
  egetOrd?: boolean;
  /** Verdien er ett skilletegn (`TEGN`, som «-d /» for cut). Programmet leser ingenting fra den, så den sjekkes ikke som sti. */
  skilletegn?: boolean;
}

const hent = (r: Record<string, RegExp> | undefined, navn: string): RegExp | undefined => (r && Object.hasOwn(r, navn) ? r[navn] : undefined);

/**
 * Valgene og de andre ordene (filer og mønstre), eller null når et valg ikke står i listen (se `Valgliste`).
 * `kanVaereFiler`: ordene til valg som sto etter den første operanden (`etterFil`). For grep kan den operanden være
 * mønsteret, men med POSIXLY_CORRECT er alt etter den filnavn, så ordene sjekkes som filer i begge tilfeller.
 */
function tolkValg(args: string[], liste: Valgliste): { valg: TolketValg[]; operander: string[]; kanVaereFiler: string[] } | null {
  const valg: TolketValg[] = [];
  const operander: string[] = [];
  const kanVaereFiler: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      if (!liste.dobbelstrek) return null;
      operander.push(...args.slice(i + 1));
      break;
    }
    if (a === "-" || !a.startsWith("-")) {
      if (liste.utenPluss && a.startsWith("+")) return null;
      operander.push(a);
      continue;
    }
    if (a.startsWith("--")) {
      // Med «=» må navnet foran stå helt i listen. Da velger GNU alltid akkurat det valget, ikke et lengre med samme start.
      const lik = a.indexOf("=");
      const navn = lik < 0 ? a : a.slice(0, lik);
      // Et valg etter en fil: GNU leser det som et valg, macOS som et filnavn. Bare valgene i `etterFil` går.
      const etterFil = operander.length > 0;
      if (etterFil && !liste.etterFil?.includes(navn)) return null;
      if (lik < 0 && liste.lange?.includes(navn)) {
        valg.push({ navn });
        continue;
      }
      const krav = lik < 0 ? hent(liste.langeMedVerdi, navn) : (hent(liste.langeMedVerdi, navn) ?? hent(liste.langeMedLik, navn));
      const verdi = lik < 0 ? args[i + 1] : a.slice(lik + 1);
      if (!krav || verdi === undefined || !krav.test(verdi)) return null;
      valg.push({ navn, verdi, ...(krav === TEGN ? { skilletegn: true } : {}) });
      if (etterFil) kanVaereFiler.push(a, ...(lik < 0 ? [verdi] : []));
      if (lik < 0) i++;
      continue;
    }
    // Et kortvalg etter en fil: GNU leser det som et valg, macOS som et filnavn.
    if (operander.length) return null;
    if (liste.tallvalg && /^-\d+$/.test(a)) {
      valg.push({ navn: "-#", verdi: a.slice(1) });
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const c = a[j]!;
      if (liste.korte.includes(c)) {
        valg.push({ navn: `-${c}` });
        continue;
      }
      const valgfri = hent(liste.valgfriVerdi, c);
      const krav = hent(liste.korteMedVerdi, c) ?? valgfri;
      if (!krav) return null;
      const rest = a.slice(j + 1);
      const verdi = rest || args[++i];
      if (verdi === undefined || !krav.test(verdi)) return null;
      valg.push({ navn: `-${c}`, verdi, ...(valgfri && !rest ? { egetOrd: true } : {}), ...(krav === TEGN ? { skilletegn: true } : {}) });
      break;
    }
  }
  return { valg, operander, kanVaereFiler };
}

/** `head` og `tail`: hvilke linjer som skrives ut. Det siste av «-n» og «-c» gjelder, som i GNU. */
function headTail(program: "head" | "tail", valg: TolketValg[], filer: string[]): Lesning[] {
  let linjer = 10;
  let fra = false;
  let hele = false;
  for (const v of valg) {
    if (v.navn === "-n" || v.navn === "--lines" || v.navn === "-#") {
      linjer = Number(v.verdi!.replace("+", ""));
      fra = v.verdi!.startsWith("+");
      hele = false;
    } else if (v.navn === "-c" || v.navn === "--bytes") hele = true; // Byte i stedet for linjer: hele fila sjekkes.
  }
  return filer.map((sti) =>
    hele ? { sti, hvordan: "hele" } : program === "head" ? { sti, hvordan: "forste", linjer } : fra ? { sti, hvordan: "fra", linje: linjer } : { sti, hvordan: "siste", linjer },
  );
}

/**
 * `sed -n '5p'`, `sed -n '1,20p'` og `sed -n '$p'`: et linjeområde i én fil. Alt annet med sed er ikke enkelt. Med flere
 * filer teller sed linjene i alle filene etter hverandre, så da gir kommandoen kort.
 */
function sed(args: string[]): { lesninger: Lesning[]; ord: string[] } | null {
  if (args[0] !== "-n") return null;
  const m = /^(\d+|\$)(?:,(\d+|\$))?p$/.exec(args[1] ?? "");
  if (!m) return null;
  const filer = args.slice(2);
  if (filer.length > 1 || filer.some((f) => f.startsWith("-"))) return null;
  // «$p» og «$,…p»: bare den siste linjen.
  if (m[1] === "$") return { lesninger: filer.map((sti) => ({ sti, hvordan: "siste", linjer: 1 })), ord: filer };
  const fra = Number(m[1]);
  // Er den andre linjen før den første («5,3p»), skriver sed ut bare den første.
  const til = Math.max(fra, m[2] === undefined ? fra : m[2] === "$" ? Number.MAX_SAFE_INTEGER : Number(m[2]));
  return { lesninger: filer.map((sti) => ({ sti, hvordan: "linjer", fra, til })), ord: filer };
}

interface Monstervalg {
  fast: boolean;
  utvidet: boolean;
  ord: boolean;
  linje: boolean;
  store: boolean;
}

/** Et grep-mønster som JavaScript-uttrykk, eller null når det har tegn med ulik betydning i grep og JavaScript. */
function somRegExp(monstre: string[], valg: Monstervalg): RegExp | null {
  const deler: string[] = [];
  for (const m of monstre) {
    // Linjeskift og andre kontrolltegn: grep deler mønsteret på linjeskift. Da sjekkes hele fila.
    if (/\p{Cc}/u.test(m)) return null;
    if (valg.fast) deler.push(m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    // Bokstaver, tall, mellomrom og vanlige skilletegn, pluss . * ^ $ som betyr det samme i grep og JavaScript.
    // ^ bare først og $ bare sist: ellers betyr de noe annet i grep enn i JavaScript.
    else if (/^[\p{L}\p{N} _:,;'"/@%=+#.*^$-]*$/u.test(m) && !(valg.utvidet && /[+]/.test(m)) && !/.\^/.test(m) && !/\$./.test(m)) {
      deler.push(valg.utvidet ? m : m.replace(/\+/g, "\\+"));
    }
    else return null;
  }
  if (!deler.length) return null;
  let kilde = deler.map((d) => `(?:${d})`).join("|");
  const bokstav = "[\\p{L}\\p{N}_]";
  if (valg.ord) kilde = `(?<!${bokstav})(?:${kilde})(?!${bokstav})`;
  if (valg.linje) kilde = `^(?:${kilde})$`;
  try {
    // «s»: «.» treffer alle tegn i linjen, også CR (linjeskift fra Windows) og U+2028/U+2029, som i grep og ripgrep.
    return new RegExp(kilde, `${valg.store ? "i" : ""}su`);
  } catch {
    return null;
  }
}

const UTENFOR_ASCII = /[^\x00-\x7f]/;

/**
 * true når hvilke linjer som treffer, kan avhenge av lokalet og av programmet (GNU og BSD grep, ugrep i Claude Code,
 * ripgrep) for tekst med tegn utenfor ASCII: store og små bokstaver (`-i`, «ı» og «I»), ord (`-w`), «.» (ett tegn eller
 * ett byte) og «*» etter et tegn utenfor ASCII. For ren ASCII-tekst gir alle det samme.
 */
function avhengerAvLokalet(monstre: string[], valg: Monstervalg): boolean {
  if (valg.store || valg.ord) return true;
  return !valg.fast && monstre.some((m) => m.includes(".") || /[^\x00-\x7f]\*/u.test(m));
}

/**
 * Lesningen av et mønster for `treff`. Kan treffene avhenge av lokalet, og har mønsteret selv tegn utenfor ASCII, kan det
 * treffe ulikt også i ren ASCII-tekst (som «ı» og «I» med `-i`). Da sjekkes hele fila (`monster: null`).
 */
function treffmonster(monstre: string[], valg: Monstervalg, monster: RegExp | null): { monster: RegExp | null; lokalavhengig?: boolean } {
  if (!monster || !avhengerAvLokalet(monstre, valg)) return { monster };
  return monstre.some((m) => UTENFOR_ASCII.test(m)) ? { monster: null } : { monster, lokalavhengig: true };
}

/**
 * grep, egrep og fgrep: mønsteret, filene og om søket går i undermapper. `kanVaereFiler`: ord som er valg på begge
 * plattformene, men filnavn med POSIXLY_CORRECT (se `tolkValg`). De sjekkes som filer også.
 */
function grep(program: string, valgene: TolketValg[], operander: string[], kanVaereFiler: string[] = []): { lesninger: Lesning[]; ord: string[] } | null {
  const monstre: string[] = [];
  const valg = { fast: false, utvidet: false, ord: false, linje: false, store: false };
  // Hvordan mønsteret leses (-F, -E eller -G). To ulike gir en feil i GNU, og det siste gjelder i BSD: da gir det kort.
  let type: string | undefined = program === "fgrep" ? "-F" : program === "egrep" ? "-E" : undefined;
  let rekursiv = false;
  let utenInnhold = false;
  let invertert = false;
  let medE = false;
  let foran = 0;
  let etter = 0;
  /** Verdien til «-C N» i et eget ord: på macOS er den neste ord etter «-C» (uten verdi). */
  let macKontekst: string | undefined;
  for (const { navn, verdi, egetOrd } of valgene) {
    const n = verdi !== undefined && TALL.test(verdi) ? Number(verdi) : 0;
    const typeNavn = ({ "--fixed-strings": "-F", "--extended-regexp": "-E", "--basic-regexp": "-G" } as Record<string, string>)[navn] ?? navn;
    if (typeNavn === "-F" || typeNavn === "-E" || typeNavn === "-G") {
      if (type !== undefined && type !== typeNavn) return null;
      type = typeNavn;
    } else if (navn === "-e" || navn === "--regexp") {
      monstre.push(verdi!);
      medE = true;
    } else if (navn === "-r" || navn === "--recursive" || ((navn === "-d" || navn === "--directories") && verdi === "recurse")) rekursiv = true;
    else if (["-l", "-L", "-c", "-q", "--files-with-matches", "--files-without-match", "--count", "--quiet", "--silent"].includes(navn)) utenInnhold = true;
    else if (navn === "-v" || navn === "--invert-match") invertert = true;
    else if (navn === "-i" || navn === "--ignore-case") valg.store = true;
    else if (navn === "-w" || navn === "--word-regexp") valg.ord = true;
    else if (navn === "-x" || navn === "--line-regexp") valg.linje = true;
    else if (navn === "-A" || navn === "--after-context") etter = Math.max(etter, n);
    else if (navn === "-B" || navn === "--before-context") foran = Math.max(foran, n);
    else if (navn === "-C" || navn === "--context") {
      etter = Math.max(etter, n);
      foran = Math.max(foran, n);
      if (egetOrd) macKontekst = verdi;
    }
  }
  valg.fast = type === "-F";
  valg.utvidet = type === "-E";
  const posisjonelle = [...operander];
  let forsteOrd: string | undefined;
  if (!medE) {
    forsteOrd = posisjonelle.shift();
    if (forsteOrd === undefined) return null;
    monstre.push(forsteOrd);
  }
  // Uten filer leser grep fra forrige kommando i røret, eller arbeidsmappen med -r.
  const filer = posisjonelle.length ? posisjonelle : rekursiv ? ["."] : [];
  // «-C 3» på macOS: to linjer rundt hvert treff, og «3» er mønsteret (eller en fil, med -e). Det GNU leser som mønsteret,
  // er da en fil. Leiv sjekker det begge lesningene skriver ut.
  if (macKontekst !== undefined) {
    if (forsteOrd === undefined) filer.push(macKontekst);
    else {
      monstre.push(macKontekst);
      filer.push(forsteOrd);
    }
    foran = Math.max(foran, 2);
    etter = Math.max(etter, 2);
  }
  filer.push(...kanVaereFiler);
  const m = treffmonster(monstre, valg, invertert ? null : somRegExp(monstre, valg));
  // Linjene før og etter et treff: med ugyldig UTF-8 i fila kan GNU grep skrive ut andre linjer enn dem rundt treffet. Har
  // fila tegn utenfor ASCII, sjekkes da hele fila.
  if (m.monster && (foran > 0 || etter > 0)) m.lokalavhengig = true;
  const lesninger: Lesning[] = utenInnhold ? [] : filer.map((sti) => ({ sti, hvordan: "treff", ...m, foran, etter, rekursiv }));
  const verdier = valgene.filter((v) => v.verdi !== undefined && v.navn !== "-e" && v.navn !== "--regexp").map((v) => v.verdi!);
  return { lesninger, ord: [...monstre, ...filer, ...verdier] };
}

/**
 * Uttrykkene Leiv godtar for `find`, og hva verdien kan være (null: uten verdi). find skriver bare ut navn, men andre
 * uttrykk kjører kommandoer, sletter, skriver til filer, leser stier fra en fil eller følger snarveier.
 */
const FIND_UTTRYKK: Record<string, RegExp | null> = {
  "-name": TEKST,
  "-iname": TEKST,
  "-path": TEKST,
  "-ipath": TEKST,
  "-type": /^[bcdfls](,[bcdfls])*$/,
  "-maxdepth": TALL,
  "-mindepth": TALL,
  "-mtime": /^[+-]?\d+$/,
  "-mmin": /^[+-]?\d+$/,
  "-size": /^[+-]?\d+[ckMG]?$/,
  "-newer": TEKST,
  "-empty": null,
  "-print": null,
  "-print0": null,
  "-prune": null,
  "-o": null,
  "-or": null,
  "-a": null,
  "-and": null,
  "-not": null,
};

/** `find`: mappene først, så uttrykkene. Ord med «"» gir kort: på Windows kan `find` være et annet program som søker i filer. */
function find(args: string[]): { lesninger: Lesning[]; ord: string[] } | null {
  if (args.some((a) => a.includes('"'))) return null;
  const ord: string[] = [];
  let i = 0;
  for (; i < args.length && !args[i]!.startsWith("-"); i++) ord.push(args[i]!);
  for (; i < args.length; i++) {
    const a = args[i]!;
    if (!Object.hasOwn(FIND_UTTRYKK, a)) return null;
    const krav = FIND_UTTRYKK[a];
    if (!krav) continue;
    const verdi = args[++i];
    if (verdi === undefined || !krav.test(verdi)) return null;
    ord.push(verdi);
  }
  return { lesninger: [], ord };
}

/** Én del av et rør: programmet og argumentene. */
function delkommando(ord: string[]): { lesninger: Lesning[]; ord: string[] } | null {
  const [program, ...args] = ord;
  if (!program) return null;
  if (program === "sed") return sed(args);
  if (program === "find") return find(args);
  if (!Object.hasOwn(VALG, program)) return null;
  const t = tolkValg(args, VALG[program]!);
  if (!t) return null;
  if (GREP.has(program)) return grep(program, t.valg, t.operander, t.kanVaereFiler);
  const filer = t.operander;
  // Verdiene til valgene sjekkes også som stier (som mønstrene i grep), utenom skilletegn.
  const verdier = t.valg.flatMap((v) => (v.verdi === undefined || v.skilletegn ? [] : [v.verdi]));
  if (program === "head" || program === "tail") return { lesninger: headTail(program, t.valg, filer.filter((f) => f !== "-")), ord: [...filer, ...verdier] };
  // `uniq inn ut` skriver til ut.
  if (program === "uniq" && filer.length > 1) return null;
  if (UTEN_INNHOLD.has(program)) return { lesninger: [], ord: [...filer, ...verdier] };
  if (program === "file") return { lesninger: filer.filter((f) => f !== "-").map((sti) => ({ sti, hvordan: "metadata" })), ord: [...filer, ...verdier] };
  if (HELE.has(program)) return { lesninger: filer.filter((f) => f !== "-").map((sti) => ({ sti, hvordan: "hele" })), ord: [...filer, ...verdier] };
  return null;
}

/**
 * Claude Codes eget søkeverktøy (`Grep`, i versjonene som har det) som et søk med grep: med `output_mode: "content"` skriver
 * det ut linjene som passer, ellers bare filnavn eller antall. Mønsteret oversettes som for grep (ellers sjekkes hele filene).
 * Med `multiline` kan et treff gå over flere linjer, og da sjekkes også hele filene.
 */
export function lesekommandoFraGrep(input: Record<string, unknown>): Lesekommando {
  const sti = typeof input.path === "string" && input.path ? input.path : ".";
  if (input.output_mode !== "content") return { lesninger: [], ord: [sti] };
  // Tall også som tekst («"3"»). Leiv tar det største av -A/-B og -C, uansett hvilket av dem verktøyet bruker.
  const tall = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : 0);
  // Et valg som er satt til noe annet enn false, regnes som på (det gir flere treff å sjekke, ikke færre).
  const pa = (v: unknown) => v !== undefined && v !== null && v !== false && v !== "false";
  const monstre = typeof input.pattern === "string" ? [input.pattern] : [];
  const valg = { fast: false, utvidet: true, ord: false, linje: false, store: pa(input["-i"]) };
  const m = treffmonster(monstre, valg, pa(input.multiline) || !monstre.length ? null : somRegExp(monstre, valg));
  const kontekst = Math.max(tall(input["-C"]), tall(input.context));
  return {
    lesninger: [{ sti, hvordan: "treff", ...m, foran: Math.max(tall(input["-B"]), kontekst), etter: Math.max(tall(input["-A"]), kontekst), rekursiv: true }],
    ord: [sti],
  };
}

/** Kommandoen som enkle lesende programmer, eller null når den ikke er det (se toppen av fila). */
export function tolkLesekommando(kommando: string): Lesekommando | null {
  if (typeof kommando !== "string" || !kommando.trim() || kommando.length > 2000) return null;
  const deler = delOpp(kommando.trim());
  if (!deler) return null;
  // Et ord med linjeskift eller andre kontrolltegn (i anførselstegn) er ikke enkelt: grep leser for eksempel hver linje i
  // et mønster som et eget mønster, og slike tegn kan bety noe annet for programmet enn for Leiv.
  if (deler.some((d) => d.some((o) => /\p{Cc}/u.test(o)))) return null;
  const lesninger: Lesning[] = [];
  const ord: string[] = [];
  for (const d of deler) {
    const t = delkommando(d);
    if (!t) return null;
    lesninger.push(...t.lesninger);
    ord.push(...t.ord.filter((o) => o !== "-"));
  }
  return { lesninger, ord };
}

/* ---------- Teksten kommandoen skriver ut ---------- */

/** Grensene for `grep -r` i en mappe. Over dem sjekker ikke Leiv, og kommandoen får det vanlige kortet. */
export const REKURSIV_GRENSE = { filer: 5000, byte: 64 * 1024 * 1024 };

/** En fil kommandoen skriver ut innhold fra, og teksten som sendes (de linjene Leiv venter at kommandoen skriver ut). */
export interface Lest {
  /** Den fulle stien. */
  fil: string;
  tekst: string;
  /** Bare linjene som passer et mønster (grep). */
  treff: boolean;
  /** Et søk der Leiv ikke kan vite sikkert hvilke linjer det skriver ut, og derfor sjekket hele fila (se `treffILinjer`). */
  heleFila?: boolean;
  /** Bare noen av linjene (`head`, `tail`, `sed -n`). «Tillat» gjelder da bare dem (`utdrag` i src/agent/personvern.ts). */
  utdrag?: boolean;
}

/** Én lesning av en fil (se `lesRaatt`). */
interface Raalesning {
  tekst: string;
  /** Dekodet fra UTF-16 eller UTF-32 med BOM, slik ripgrep og ugrep i Claude Code leser fila. */
  dekodet?: boolean;
  /** Bytene uten NUL-tegn: tekst i UTF-16 eller UTF-32 som skrives ut byte for byte, med NUL mellom tegnene. */
  utenNul?: boolean;
}

/**
 * Innholdet i en fil som tekst, høyst `MAKS_LES_FIL` byte fra starten (eller slutten med `slutt`). En fil kan ha flere
 * lesninger, og Leiv sjekker alle: bytene som UTF-8 (slik cat, head, tail, sed og grep skriver dem ut), bytene uten
 * NUL-tegn når fila har slike (tekst i UTF-16 eller UTF-32 skrevet ut byte for byte), og tekst i UTF-16 eller UTF-32 med
 * BOM dekodet (vanlig fra Windows, og slik ripgrep og ugrep i Claude Code leser den).
 */
function lesRaatt(fil: string, slutt = false): Raalesning[] | undefined {
  let fd: number;
  try {
    fd = fs.openSync(fil, fs.constants.O_RDONLY | (process.platform === "win32" ? 0 : (fs.constants.O_NONBLOCK ?? 0)));
  } catch {
    return undefined;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return undefined;
    const bom = Buffer.alloc(4);
    const koding = kodingFraBom(bom.subarray(0, fs.readSync(fd, bom, 0, 4, 0)));
    const lengde = Math.min(st.size, MAKS_LES_FIL);
    const start = slutt ? st.size - lengde : 0;
    const buf = Buffer.alloc(lengde);
    let lest = 0;
    while (lest < lengde) {
      const n = fs.readSync(fd, buf, lest, lengde - lest, start + lest);
      if (n <= 0) break;
      lest += n;
    }
    const raa = buf.subarray(0, lest);
    const somUtf8 = raa.toString("utf8");
    const lesninger: Raalesning[] = [{ tekst: somUtf8 }];
    if (somUtf8.includes("\u0000")) lesninger.push({ tekst: somUtf8.replaceAll("\u0000", ""), utenNul: true });
    if (!koding) return lesninger;
    try {
      // Fra slutten av fila begynner dekodingen på et helt tegn. BOM for UTF-32 gir flere lesninger (se `bomlesninger`).
      const dekodet = bomlesninger(raa, koding, start);
      return dekodet && [...dekodet.map((tekst) => ({ tekst, dekodet: true })), ...lesninger];
    } catch {
      // Kan ikke Leiv dekode fila, vet den ikke hva et program som dekoder den, skriver ut.
      return undefined;
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Linjene som passer mønsteret, med linjene før og etter. Uten mønster, eller når treffene kan avhenge av lokalet og
 * teksten har tegn utenfor ASCII (`lokalavhengig`): hele teksten.
 */
function treffILinjer(tekst: string, l: Extract<Lesning, { hvordan: "treff" }>): string {
  if (heleTeksten(tekst, l)) return tekst;
  const linjer = tekst.split("\n");
  const med = new Set<number>();
  const passer = (linje: string) => l.monster!.test(linje);
  linjer.forEach((linje, i) => {
    // Med linjeskift fra Windows slutter linjen på CR. Noen programmer regner CR som en del av linjen, andre ikke, så
    // linjen sjekkes med og uten.
    if (!passer(linje) && !(linje.endsWith("\r") && passer(linje.slice(0, -1)))) return;
    for (let j = Math.max(0, i - l.foran); j <= Math.min(linjer.length - 1, i + l.etter); j++) med.add(j);
  });
  return [...med].sort((a, b) => a - b).map((i) => linjer[i]).join("\n");
}

const heleTeksten = (tekst: string, l: Extract<Lesning, { hvordan: "treff" }>) => !l.monster || (l.lokalavhengig === true && UTENFOR_ASCII.test(tekst));

/** Binære filer: grep skriver bare «Binary file … matches», ikke innholdet. */
const erBinar = (tekst: string) => tekst.slice(0, 8000).includes("\u0000");

/**
 * Teksten kommandoen kommer til å skrive ut fra hver fil, lest av Leiv på forhånd. `arbeidsmappe` er der Claude Code
 * kjører kommandoen. Undefined når Leiv ikke kan vite hvilke filer kommandoen leser, eller hva den skriver ut fra dem:
 * - `grep -r` i en mappe med flere filer eller byte enn `REKURSIV_GRENSE`, eller med en sperret fil (Leivs datamappe,
 *   filer med nøkler) i mappen,
 * - en mappe for et program som ikke søker i undermapper (`diff mappe1 mappe2` sammenligner filene i mappene),
 * - noe som verken er en fil eller en mappe (en navngitt rørledning eller en enhet),
 * - linjer lenger ut i en fil enn de `MAKS_LES_FIL` bytene Leiv leser.
 */
export function tekstFraLesekommando(les: Lesekommando, arbeidsmappe: string): Lest[] | undefined {
  const ut: Lest[] = [];
  let filer = 0;
  let byte = 0;
  /** Filene som er telt mot `REKURSIV_GRENSE`. En fil som leses av flere ord i kommandoen, telles bare én gang. */
  const telt = new Set<string>();
  /** false når Leiv ikke kan vite hva kommandoen skriver ut fra fila. */
  const leggTil = (fil: string, l: Lesning, storrelse: number): boolean => {
    // Kan ikke Leiv lese fila sikkert, vet den ikke hva kommandoen skriver ut fra den.
    const lesninger = lesRaatt(fil, l.hvordan === "siste");
    return lesninger !== undefined && lesninger.every((r) => leggTilTekst(fil, l, storrelse, r));
  };
  /** Én lesning av fila (se `lesRaatt`). */
  const leggTilTekst = (fil: string, l: Lesning, storrelse: number, { tekst, dekodet, utenNul }: Raalesning): boolean => {
    const avkortet = storrelse > MAKS_LES_FIL;
    if (l.hvordan === "siste") {
      const linjer = tekst.replace(/\n$/, "").split("\n");
      // Fra slutten av en stor fil kan den første linjen Leiv leste, være halv.
      if (avkortet && linjer.length <= l.linjer) return false;
      ut.push({ fil, tekst: linjer.slice(-l.linjer).join("\n"), treff: false, utdrag: true });
      return true;
    }
    if (avkortet) {
      // Bare starten av fila er lest, og den siste linjen kan være halv.
      const heleLinjer = tekst.split("\n").length - 1;
      const trengs = l.hvordan === "forste" ? l.linjer : l.hvordan === "linjer" ? l.til : Number.POSITIVE_INFINITY;
      if (heleLinjer < trengs) return false;
    }
    if (l.hvordan === "hele") ut.push({ fil, tekst, treff: false });
    else if (l.hvordan === "forste") ut.push({ fil, tekst: tekst.split("\n").slice(0, l.linjer).join("\n"), treff: false, utdrag: true });
    else if (l.hvordan === "fra") ut.push({ fil, tekst: tekst.split("\n").slice(Math.max(0, l.linje - 1)).join("\n"), treff: false, utdrag: true });
    else if (l.hvordan === "linjer") ut.push({ fil, tekst: tekst.split("\n").slice(Math.max(0, l.fra - 1), l.til).join("\n"), treff: false, utdrag: true });
    // `file`: tekst i metadata kan stå i UTF-16 (som i gamle Office-filer). Lesningen uten NUL-tegn gjør sifrene der lesbare.
    else if (l.hvordan === "metadata") ut.push({ fil, tekst, treff: false });
    // grep skriver ikke ut linjer fra binære filer (bytene, med eller uten NUL). ugrep i Claude Code og ripgrep dekoder
    // UTF-16 og UTF-32 med BOM, og Leiv kan ikke vite sikkert hvilke linjer de skriver ut: da sjekkes hele fila.
    else if (dekodet) ut.push({ fil, tekst, treff: true, heleFila: true });
    else if (!utenNul && !erBinar(tekst)) ut.push({ fil, tekst: treffILinjer(tekst, l), treff: true, ...(heleTeksten(tekst, l) ? { heleFila: true } : {}) });
    return true;
  };
  for (const l of les.lesninger) {
    // Stien slik operativsystemet løser den: snarveiene følges før «..» (se `ekteMaalsti`).
    let fil: string;
    try {
      fil = ekteMaalsti(absoluttUtenNormalisering(l.sti, arbeidsmappe));
    } catch (e) {
      // En snarvei til noe som ikke finnes: kommandoen skriver ingenting ut fra den.
      if (e instanceof DinglendeLenkeFeil) continue;
      return undefined;
    }
    const st = fs.statSync(fil, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isFile()) {
      if (!leggTil(fil, l, st.size)) return undefined;
      continue;
    }
    // `file` på en mappe skriver bare at det er en mappe.
    if (st.isDirectory() && l.hvordan === "metadata") continue;
    if (!st.isDirectory() || l.hvordan !== "treff" || !l.rekursiv) return undefined;
    // grep -r følger ikke snarveier inne i mappen.
    const ko = [fil];
    while (ko.length) {
      const mappe = ko.shift()!;
      let innhold: fs.Dirent[];
      try {
        innhold = fs.readdirSync(mappe, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of innhold) {
        const full = path.join(mappe, e.name);
        if (sperretGrunn(full)) return undefined;
        if (e.isDirectory()) ko.push(full);
        else if (e.isFile()) {
          const storrelse = fs.statSync(full, { throwIfNoEntry: false })?.size ?? 0;
          if (!telt.has(full)) {
            telt.add(full);
            filer++;
            byte += storrelse;
            if (filer > REKURSIV_GRENSE.filer || byte > REKURSIV_GRENSE.byte) return undefined;
          }
          if (!leggTil(full, l, storrelse)) return undefined;
        } else if (!e.isSymbolicLink()) return undefined;
      }
    }
  }
  return ut;
}
