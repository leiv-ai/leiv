/* Markdown til HTML for svar fra Leiv, ferdigheter og kurs.
   Rå HTML i teksten vises som tekst og kjøres ikke. Lenker får bare trygge mål (http, https, mailto, #),
   og alt som settes inn i attributter, får også anførselstegn gjort om – ellers kan et modellsvar
   lage egne attributter (style, onmouseover …) på lenken. Ren TS uten Vite-importer, så den kan testes i Node.

   Svar i samtalen bruker valgene: `markdownTilHtml(tekst, { filer: true, katex })`
   og `svarBlokker(tekst, valg)`. Uten valg oppfører `markdownTilHtml` seg som før (Ferdigheter og Kurs).
   - Lokale bilder, lenker og kort blir tomme plassholdere (`.leiv-fil` med data-attributter) som SvarMarkdown fyller.
     Stien går aldri inn i `src` eller `href`: serveren slår den opp og gir en signert adresse.
   - Bilder fra nettet lastes aldri. De blir lenken «Bilde fra <vert>».
   - Matematikk: `$…$`, `\(…\)`, `$$…$$`, `\[…\]` og kodeblokker merket `math`. Med KaTeX blir den satt, ellers står
     kilden i `.leiv-mat` til KaTeX er lastet. */
import { Marked, type RendererObject, type Token, type TokenizerAndRendererExtension, type Tokens, type TokensList } from "marked";

/** Tekst mellom tagger. */
export const escapeTekst = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Tekst i et attributt i "…" (eller '…'). */
export const escapeAttr = (s: string) => escapeTekst(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Lenkemål som er trygge å vise, ellers null. Kodes som i marked (encodeURI, men %-tegn står). */
export function tryggLenke(href: string): string | null {
  const mal = href.trim();
  if (!/^(https?:|mailto:|#)/i.test(mal)) return null;
  try {
    return encodeURI(mal).replace(/%25/g, "%");
  } catch {
    return null;
  }
}

/**
 * Hva et lenke- eller bildemål er: «nett» (http og https), «trygg» (mailto og #), «farlig» (data:, javascript:,
 * vbscript: eller tomt) eller «lokal» (alt annet: relative og absolutte stier, `file://`, `~/`, `C:\…`). Serveren
 * avgjør om en lokal sti kan vises.
 */
export function lenkemal(href: string): "nett" | "trygg" | "farlig" | "lokal" {
  // Nettlesere ignorerer tabulator og linjeskift i adresser («java\tscript:»).
  const m = href.replace(/[\t\n\r]/g, "").trim();
  if (!m) return "farlig";
  if (/^https?:/i.test(m)) return "nett";
  if (/^(mailto:|#)/i.test(m)) return "trygg";
  if (/^(data|javascript|vbscript):/i.test(m)) return "farlig";
  return "lokal";
}

/* ---------- Felles for begge tolkerne ---------- */
const fellesRenderer: RendererObject = {
  html({ text }) {
    return escapeTekst(text);
  },
  // Sjekklister («- [ ] …»): boksen er bare pynt (aria-hidden), så skjermlesere leser teksten i punktet
  // i stedet for en navnløs, deaktivert avkrysningsboks. Avkryssede punkter får «Fullført:» for skjermlesere.
  checkbox({ checked }) {
    return `<input type="checkbox" disabled aria-hidden="true"${checked ? " checked" : ""}> ${checked ? '<span class="skjult-tekst">Fullført: </span>' : ""}`;
  },
  // Punkter med avkrysningsboks får en klasse, så CSS kan fjerne punkttegnet (ellers vises både • og boks).
  listitem(item) {
    if (!item.task) return false;
    return `<li class="md-oppgave">${this.parser.parse(item.tokens)}</li>\n`;
  },
};

function vanligLenke(href: string, title: string | null | undefined, tekst: string): string {
  const mal = tryggLenke(href) ?? "#";
  return `<a href="${escapeAttr(mal)}" target="_blank" rel="noreferrer noopener"${title ? ` title="${escapeAttr(title)}"` : ""}>${tekst}</a>`;
}

/* ---------- Ferdigheter og Kurs: som før ---------- */
const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    ...fellesRenderer,
    link({ href, title, tokens }) {
      return vanligLenke(href, title, this.parser.parseInline(tokens));
    },
    image({ text }) {
      return escapeTekst(text);
    },
  },
});

/* =====================================================================
   Svar i samtalen
   ===================================================================== */

/** Det markdown.ts trenger av KaTeX (lastes latt i grensesnittet, se filvisning/matte.ts). */
export interface KatexLik {
  renderToString(tex: string, valg?: Record<string, unknown>): string;
}

/** Innstillingene for KaTeX. `trust: false` gjør `\href`, `\url` og `\includegraphics` til tekst. */
export const KATEX_VALG = Object.freeze({
  trust: false,
  throwOnError: false,
  output: "htmlAndMathml",
  maxExpand: 1000,
  maxSize: 50,
  strict: "ignore",
});

export interface Markdownvalg {
  /** Lokale bilder, lenker og kort blir plassholdere, og nettbilder blir lenker. */
  filer?: boolean;
  /** Setter matematikken. Uten den står kilden i `.leiv-mat`. */
  katex?: KatexLik;
  /** Farger i kodeblokker: HTML der koden alt er gjort trygg, eller undefined for ingen farger. */
  fargelegg?: (kode: string, sprak: string) => string | undefined;
  /** Svaret strømmer: en uferdig `![…](…` på slutten fjernes, og en åpen `$$` vises som kilde. */
  strommer?: boolean;
  /**
   * Et enkelt linjeskift er et mellomrom, som i vanlig Markdown (GitHub og VS Code). Brukes for .md-filer i panelet, der
   * linjene ofte er brutt etter 80 tegn. Uten valget vises linjeskift i svar som linjeskift (se `mykeLinjeskift`).
   */
  vanligeLinjeskift?: boolean;
}

/** Gjelder mens én tekst tolkes og gjengis (synkront, så det kan ligge i modulen). */
let gjeldende: Gjeldende = { valg: {}, bildenr: 0, leting: 0, satt: { formler: 0, tegn: 0, avvist: 0 }, hale: {} };

interface Gjeldende {
  valg: Markdownvalg;
  bildenr: number;
  /** Tegn lest i søk etter slutten på formler som ikke fant den (se `formelSlutt`). */
  leting: number;
  /**
   * Formler (og tegn i dem) som er sendt til KaTeX i teksten så langt, og formler som står som kilde fordi grensen er nådd
   * (se `MAKS_KATEX_FORMLER`).
   */
  satt: { formler: number; tegn: number; avvist: number };
  /** Mens svaret strømmer: antall tegn etter siste `$$` og siste `\]` i teksten (se `uferdigBlokk`). */
  hale: Record<string, number>;
}

const FORMELFEIL = "Kunne ikke vise formelen";

/**
 * Kommandoer som flytter innhold ut av formelens egen boks eller legger en farget flate over den. En formel med dem vises
 * som kilde. CSS-en (svar.css) klipper i tillegg alt som havner utenfor boksen.
 */
const FLYTTER_INNHOLD =
  /\\(?:raisebox|smash|llap|rlap|clap|mathllap|mathrlap|mathclap|colorbox|fcolorbox|raise|lower|moveleft|moveright|vcenter)(?![a-zA-Z@])/;
/** Egne makroer (de kan gjenta en kommando mange ganger). */
const MAKRO = /\\(?:def|gdef|edef|xdef|let|futurelet|global|newcommand|renewcommand|providecommand)(?![a-zA-Z@])/;
// Uten krav etter enheten: i TeX er «\kern-1emb» en avstand på -1em og så b.
const NEGATIV_LENGDE = /-\s*(\d+(?:\.\d*)?|\.\d+)\s*(em|ex|mu|pt|pc|mm|cm|in|bp|dd|cc|nd|nc|sp|px)/g;
const NEGATIVT_MELLOMROM = /\\(?:!|(?:negthinspace|negmedspace|negthickspace)(?![a-zA-Z@]))/g;
/** Omtrent hvor mange em én enhet er (10 pt skrift). */
const EM_PER: Record<string, number> = { em: 1, ex: 0.43, mu: 1 / 18, pt: 0.1, pc: 1.2, mm: 0.285, cm: 2.85, in: 7.23, bp: 0.1, dd: 0.107, cc: 1.28, nd: 0.106, nc: 1.27, sp: 1.5e-6, px: 0.1 };
/** Så langt bakover (i em) kan en formel til sammen flytte innhold, slik `\!` og `\kern-…` gjør i vanlige formler. */
const MAKS_BAKOVER = 3;

/** Formelen kan flytte innhold ut av sin egen boks (oppover, nedover eller langt bakover). */
export function flytterUtAvBoksen(tex: string): boolean {
  if (FLYTTER_INNHOLD.test(tex) || /arraystretch\s*\}?\s*\{\s*-/.test(tex)) return true;
  let bakover = 0;
  for (const m of tex.matchAll(NEGATIV_LENGDE)) bakover += Number(m[1]) * (EM_PER[m[2]!] ?? 1);
  bakover += (tex.match(NEGATIVT_MELLOMROM)?.length ?? 0) / 6;
  if (bakover > 0 && MAKRO.test(tex)) return true;
  return bakover > MAKS_BAKOVER;
}

/**
 * Så mange formler, og så mange tegn i dem, settes med KaTeX i én tekst. Resten står som kilde. KaTeX arbeider på samme
 * tråd som grensesnittet og lager flere hundre byte HTML per formel, så en tekst med svært mange formler ville ellers låst
 * grensesnittet.
 */
export const MAKS_KATEX_FORMLER = 1000;
export const MAKS_KATEX_TEGN = 50_000;
const FOR_MANGE_FORMLER = "Teksten har for mange formler til at alle kan vises.";

/** Matematikk som HTML. `element`: blokk står i en egen <div> (så den kan rulle sidelengs), ellers <span>. */
function settMatte(tex: string, visning: boolean, element: "div" | "span"): string {
  const kilde = (feil: boolean, tittel = feil ? FORMELFEIL : "") =>
    `<${element} class="leiv-mat${visning ? " blokk" : ""}${feil ? " feil" : ""}" data-tex="${escapeAttr(tex)}"${tittel ? ` title="${tittel}"` : ""}>${escapeTekst(tex)}</${element}>`;
  const katex = gjeldende.valg.katex;
  if (!katex) return kilde(false);
  if (flytterUtAvBoksen(tex)) return kilde(true);
  const satt = gjeldende.satt;
  // Merknaden står bare på den første formelen over grensen, så HTML-en ikke vokser med en lang tittel per formel.
  if (satt.formler >= MAKS_KATEX_FORMLER || satt.tegn + tex.length > MAKS_KATEX_TEGN) return kilde(false, satt.avvist++ ? "" : FOR_MANGE_FORMLER);
  satt.formler++;
  satt.tegn += tex.length;
  let html: string;
  try {
    // Dyp nesting kaster RangeError selv med throwOnError: false (teknikk 2.1).
    html = katex.renderToString(tex, { ...KATEX_VALG, displayMode: visning });
  } catch {
    return kilde(true);
  }
  // Med throwOnError: false gir KaTeX kilden i rødt, og det samme gjør kommandoer som er stengt med trust: false
  // (\href, \url). Rødt betyr «trenger deg» i Leiv: vis kilden dempet i stedet.
  if (html.includes("katex-error") || /#cc0000/i.test(html)) return kilde(true);
  return element === "div" ? `<div class="leiv-mat-blokk">${html}</div>` : html;
}

type Mattetoken = {
  type: "blokkmatte" | "inlinematte";
  raw: string;
  tex: string;
  /** Satt som egen linje (displayMode). */
  visning: boolean;
  /** Svaret strømmer, og blokken er ikke lukket ennå: vis kilden. */
  uferdig?: boolean;
};

const TOM_LINJE = /\n[ \t]*\n/;
const BLOKK_DOLLAR = /^ {0,3}\$\$((?:(?!\$\$)[\s\S])+?)\$\$[ \t]*(?:\n+|$)/;
const BLOKK_KLAMMER = /^ {0,3}\\\[((?:(?!\\\])[\s\S])+?)\\\][ \t]*(?:\n+|$)/;

/** Så mange tegn leter Leiv etter slutten på en formel. En lengre formel vises som tekst. */
const MAKS_FORMEL = 4000;
/** Når så mange tegn er lest i søk som ikke fant slutten, leter Leiv bare `KORT_FORMEL` tegn fram resten av teksten. */
const LETEBUDSJETT = 1_000_000;
const KORT_FORMEL = 200;

/**
 * Hvor slutten `slutt` på en formel står i `src` (fra og med `fra`), eller -1. Søket går aldri forbi en tom linje (en formel
 * har ingen) eller lenger enn `MAKS_FORMEL` tegn. Tegnene i søk som ikke fant slutten, telles: Er budsjettet brukt opp, blir
 * søket kort. Slik tar en tekst med mange åpninger uten slutt lineær tid, ikke kvadratisk.
 */
function formelSlutt(src: string, fra: number, slutt: string): number {
  const vindu = src.slice(fra, fra + (gjeldende.leting > LETEBUDSJETT ? KORT_FORMEL : MAKS_FORMEL));
  const i = vindu.indexOf(slutt);
  const tom = vindu.slice(0, i < 0 ? vindu.length : i).search(TOM_LINJE);
  if (i >= 0 && tom < 0) return fra + i;
  gjeldende.leting += tom >= 0 ? tom : vindu.length;
  return -1;
}

/** `re` på `src` når slutten på formelen etter `apning` finnes, ellers null. Regexen kan da ikke lete forbi slutten. */
function formel(re: RegExp, src: string, apning: number, slutt: string): RegExpExecArray | null {
  return formelSlutt(src, apning, slutt) < 0 ? null : re.exec(src);
}

const BLOKK_APNING = /^ {0,3}(\$\$|\\\[)/;

/** Mens svaret strømmer: `src` begynner med en $$ eller \[ som ikke er lukket ennå. */
function uferdigBlokk(src: string): boolean {
  if (!gjeldende.valg.strommer) return false;
  const apen = BLOKK_APNING.exec(src);
  if (!apen) return false;
  const slutt = apen[1] === "$$" ? "$$" : "\\]";
  // Bare der ingen slutt står etter i hele teksten. Da leses resten bare én gang.
  return src.length - apen[0].length <= (gjeldende.hale[slutt] ?? 0) && !src.includes(slutt, apen[0].length);
}

function blokkmatteFra(src: string): Mattetoken | undefined {
  const apen = BLOKK_APNING.exec(src);
  if (!apen) return undefined;
  const m = apen[1] === "$$" ? formel(BLOKK_DOLLAR, src, apen[0].length, "$$") : formel(BLOKK_KLAMMER, src, apen[0].length, "\\]");
  if (m && m[1].trim() && !TOM_LINJE.test(m[1])) return { type: "blokkmatte", raw: m[0], tex: m[1].trim(), visning: true };
  // Mens svaret strømmer: en $$ eller \[ som ikke er lukket, står som kilde til resten kommer.
  if (uferdigBlokk(src)) return { type: "blokkmatte", raw: src, tex: src.trim(), visning: true, uferdig: true };
  return undefined;
}

/** Reglene marked bruker for teksten som tolkes nå (de avhenger av valgene, for eksempel `breaks`). */
type Regler = { block: { paragraph: RegExp }; inline: { text: RegExp } };
const regler = (lexer: unknown) => (lexer as { tokenizer: { rules: Regler } }).tokenizer.rules;

const avsnittslinjer = new WeakMap<RegExp, RegExp>();

/**
 * Én linje til i et avsnitt: linjeskiftet og linjen etter, når linjen fortsetter avsnittet etter reglene i marked
 * (avsnittsregelen er `^([^\n]+(?:<linje>)*)`). Klebrig (`y`), så den leser bare fra der den settes. Har marked en annen
 * form på regelen, slutter avsnittet ved neste tomme linje.
 */
function avsnittslinje(lexer: unknown): RegExp {
  const avsnitt = regler(lexer).block.paragraph;
  let linje = avsnittslinjer.get(avsnitt);
  if (!linje) {
    const kilde = avsnitt.source;
    const foran = "^([^\\n]+(?:";
    const bak = ")*)";
    const passer = kilde.startsWith(foran) && kilde.endsWith(bak) && !/\\[1-9]/.test(kilde);
    linje = passer ? new RegExp(kilde.slice(foran.length, -bak.length), "y") : /\n(?![ \t]*(?:\n|$))[^\n]+/y;
    avsnittslinjer.set(avsnitt, linje);
  }
  return linje;
}

/** En linje som begynner med `$$` eller `\[` (klebrig). */
const LINJE_MED_APNING = / {0,3}(?:\$\$|\\\[)/y;

/** Det står en formel på linjen som begynner i `src` ved `i`. */
const formelVed = (src: string, i: number) => {
  LINJE_MED_APNING.lastIndex = i;
  return LINJE_MED_APNING.test(src) && !!blokkmatteFra(src.slice(i));
};

/**
 * Regelen marked bruker for setext-overskrifter (tekst med `===` eller `---` på linjen under), delt i biter som leser én
 * linje om gangen. Regelen er `^(?!<første>)((?:.|\n(?!<videre>))+?)<strek>`. Har marked en annen form på regelen, er
 * verdien null, og marked bruker sin egen.
 */
interface Overskriftsregel {
  /** Hva den første linjen ikke kan begynne med. */
  forste: RegExp;
  /** Resten av en linje (det `.` i regelen leser). */
  linje: RegExp;
  /** Linjeskiftet før en linje som fortsetter overskriften. */
  videre: RegExp;
  /** Linjeskiftet og understrekingen. */
  strek: RegExp;
}
const overskriftsregler = new WeakMap<RegExp, Overskriftsregel | null>();

function overskriftsregel(lheading: RegExp): Overskriftsregel | null {
  let regel = overskriftsregler.get(lheading);
  if (regel !== undefined) return regel;
  regel = null;
  const kilde = lheading.source;
  const midt = "((?:.|\\n(?!";
  const bak = "))+?)";
  const a = kilde.indexOf(midt);
  const b = kilde.lastIndexOf(bak);
  if (lheading.flags === "" && kilde.startsWith("^(?!") && a > 0 && b > a && !/\\[1-9]|\(\?</.test(kilde)) {
    try {
      regel = {
        forste: new RegExp(kilde.slice(0, a)),
        linje: /[^\n\r\u2028\u2029]*/y,
        videre: new RegExp(`\\n(?!${kilde.slice(a + midt.length, b)})`, "y"),
        strek: new RegExp(kilde.slice(b + bak.length), "y"),
      };
    } catch {
      regel = null;
    }
  }
  overskriftsregler.set(lheading, regel);
  return regel;
}

/**
 * Setext-overskrifter som i marked, men en linje med en formel (`$$` eller `\[`) avslutter teksten over, slik den avslutter
 * et avsnitt. marked leter ellers etter en understreking gjennom alle linjene etter hver blokk, og en formellinje stopper
 * ikke søket. Når Leiv deler avsnittene ved formlene, ble det kvadratisk tid. Her leses linjene bare fram til første
 * formel: Står det en understreking før den, tolker marked overskriften selv (`false`), ellers er det ingen overskrift.
 */
function setextOverskrift(this: { rules: { block: { lheading: RegExp } } }, src: string): false | undefined {
  const regel = overskriftsregel(this.rules.block.lheading);
  if (!regel || !regel.forste.test(src) || src.charCodeAt(0) === 10) return false;
  let i = 0;
  for (;;) {
    regel.linje.lastIndex = i;
    regel.linje.test(src);
    i = regel.linje.lastIndex;
    // Slutten av teksten, eller et linjeskift marked ikke leser forbi (\r, U+2028, U+2029).
    if (src.charCodeAt(i) !== 10) return undefined;
    regel.strek.lastIndex = i;
    if (regel.strek.test(src)) return false;
    if (formelVed(src, i + 1)) return undefined;
    regel.videre.lastIndex = i;
    if (!regel.videre.test(src)) return undefined;
    i++;
  }
}

const blokkmatte: TokenizerAndRendererExtension = {
  name: "blokkmatte",
  level: "block",
  // En linje som begynner med $$ eller \[ avbryter avsnittet over (marked kutter avsnittet der), men bare når det står en
  // formel der. Ellers fortsetter avsnittet (å kutte det linje for linje tar kvadratisk tid i marked). Leiv leser bare
  // linjene i avsnittet fram til første formel, så hele teksten leses omtrent én gang (lineær tid).
  start(src) {
    // Utenfor avsnitt (i lister) leser marked én linje om gangen, og blokkmatte prøves på hver linje uansett.
    if (!this.lexer.state.top) return undefined;
    const linje = avsnittslinje(this.lexer);
    // `src` begynner ett tegn inn i avsnittets første linje.
    let i = src.indexOf("\n");
    while (i >= 0 && i < src.length) {
      linje.lastIndex = i;
      if (!linje.test(src)) return undefined;
      const slutt = linje.lastIndex;
      if (formelVed(src, i + 1)) return i + 1;
      i = slutt;
    }
    return undefined;
  },
  tokenizer(src): Mattetoken | undefined {
    return blokkmatteFra(src);
  },
  renderer(t) {
    const m = t as unknown as Mattetoken;
    if (m.uferdig) return `<pre class="leiv-mat-kilde">${escapeTekst(m.tex)}</pre>\n`;
    return `${settMatte(m.tex, true, "div")}\n`;
  },
};

/** Så mange tegn fram leter `inlinematte.start` etter en formel om gangen. */
const INLINE_VINDU = 256;

/**
 * Hvor et fullt vindu med vanlig tekst kuttes: ved siste mellomrom, så neste bit begynner med et nytt ord og ikke midt i
 * en adresse eller en e-postadresse. Uten mellomrom kuttes det ved slutten av vinduet.
 */
function kuttVed(vindu: string): number {
  for (let i = vindu.length - 1; i > 0; i--) if (/\s/.test(vindu[i]!)) return i;
  return vindu.length - 1;
}

/** Den lengste delen før @ i en e-postadresse (RFC 5321). */
const MAKS_EPOST_LOKAL = 64;
const EPOST_FOR_LANG = new RegExp(`^[A-Za-z0-9._+-]{${MAKS_EPOST_LOKAL + 1}}`);
const ADRESSESTART = /^(?:https?:\/\/|ftp:\/\/|www\.|mailto:|xmpp:)/i;

const INLINE_DOBBEL = /^\$\$((?:(?!\$\$)[\s\S])+?)\$\$/;
// Pandoc-regelen: tegnet etter åpningen er ikke mellomrom, og lukkingen følges ikke av et siffer («$5 og $10» er tekst).
const INLINE_DOLLAR = /^\$(?![\s$])((?:\\[^\n]|[^\\$\n`]|\n(?![ \t]*\n))+?)\$(?!\d)/;
const INLINE_PARENTES = /^\\\(((?:(?!\\\))[\s\S])+?)\\\)/;
const INLINE_KLAMMER = /^\\\[((?:(?!\\\])[\s\S])+?)\\\]/;

const inlinematte: TokenizerAndRendererExtension = {
  name: "inlinematte",
  level: "inline",
  // Leter bare i teksten marked selv ville lest som vanlig tekst herfra (til neste tegn der marked stopper, som `*`, `\`
  // eller et linjeskift), og høyst `INLINE_VINDU` tegn fram. Å lete i hele resten av avsnittet for hver bit tar
  // kvadratisk tid. Er teksten lengre enn vinduet, kuttes den også, så marked selv heller ikke leser mer enn vinduet om
  // gangen (og ikke forbi en formel).
  start(src) {
    const lang = src.length > INLINE_VINDU;
    const vindu = lang ? src.slice(0, INLINE_VINDU) : src;
    const m = /\$|\\[([]/.exec(vindu);
    if (m?.index === 0) return 0;
    // Teksten marked leser fram til formelen (eller vinduet), om den ikke stopper før.
    const fram = m ? vindu.slice(0, m.index) : vindu;
    const lest = regler(this.lexer).inline.text.exec(fram)?.[0].length ?? 0;
    // marked stopper før formelen: kuttet ved vinduet endrer ikke hvor.
    if (lest < fram.length) return lang ? INLINE_VINDU - 1 : undefined;
    if (m) return m.index;
    return lang ? kuttVed(vindu) : undefined;
  },
  // Kjører før escape-regelen i marked, ellers blir «\(» bare «(».
  tokenizer(src): Mattetoken | undefined {
    const lag = (m: RegExpExecArray, visning: boolean): Mattetoken | undefined =>
      m[1].trim() && !TOM_LINJE.test(m[1]) ? { type: "inlinematte", raw: m[0], tex: m[1].trim(), visning } : undefined;
    let m: RegExpExecArray | null;
    if (src.startsWith("$$")) return (m = formel(INLINE_DOBBEL, src, 2, "$$")) ? lag(m, true) : undefined;
    // INLINE_DOLLAR leter bare til neste $ (eller tom linje), så den trenger ingen grense.
    if ((m = INLINE_DOLLAR.exec(src))) return /\s$/.test(m[1]) ? undefined : lag(m, false);
    if (src.startsWith("\\(")) return (m = formel(INLINE_PARENTES, src, 2, "\\)")) ? lag(m, false) : undefined;
    if (src.startsWith("\\[")) return (m = formel(INLINE_KLAMMER, src, 2, "\\]")) ? lag(m, true) : undefined;
    return undefined;
  },
  renderer(t) {
    const m = t as unknown as Mattetoken;
    return settMatte(m.tex, m.visning, "span");
  },
};

/** Vertsnavnet uten www («example.com»), eller undefined. */
function vert(href: string): string | undefined {
  try {
    return new URL(href.trim()).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}

/** Lengste adresse som vises i verktøytipset til en lenke i et svar. */
const MAKS_LENKETIPS = 300;

/**
 * En lenke i et svar i samtalen. Lenketeksten og tittelen kan komme fra det modellen har lest, så Leiv viser selv hvor
 * lenken går: vertsnavnet i parentes etter teksten (når teksten ikke alt viser det), og adressen som verktøytips. En
 * e-postlenke som fyller ut kopi eller innhold, blir vanlig tekst.
 */
function svarlenke(href: string, title: string | null | undefined, tekst: string): string {
  const mal = lenkemal(href);
  if (mal === "trygg" && /^\s*mailto:/i.test(href)) {
    return /[?&](body|cc|bcc)=/i.test(href) ? tekst : vanligLenke(href, null, tekst);
  }
  if (mal !== "nett") return vanligLenke(href, title, tekst);
  const url = tryggLenke(href);
  const v = vert(href);
  if (!url || !v) return tekst;
  const tips = url.length > MAKS_LENKETIPS ? `${url.slice(0, MAKS_LENKETIPS - 1)}…` : url;
  const visVert = tekst.toLowerCase().includes(v.toLowerCase()) ? "" : `<span class="md-lenkevert"> (${escapeTekst(v)})</span>`;
  return `<a href="${escapeAttr(url)}" target="_blank" rel="noreferrer noopener" title="${escapeAttr(tips)}">${tekst}</a>${visVert}`;
}

const erTomt = (t: Token) => (t.type === "text" && !t.raw.trim()) || t.type === "br";

// Linjeskift i svaret vises som linjeskift: referater og brev har felt på hver sin linje («Møte: …»,
// «Dato: …») og en uthevet overskrift rett over avsnittet. Uten dette havnet de på samme linje. Et linjeskift midt i en
// setning er likevel et mellomrom, og i .md-filer i panelet er alle enkle linjeskift mellomrom.
const svar = new Marked({ gfm: true, breaks: true });

/** En linje som bare er uthevet («**Klagen din**»), som regel en overskrift. */
const UTHEVET = /^[ \t]*(\*\*|__|\*|_)(?=\S)[^*_\n]+?\1:?[ \t]*$/;

/**
 * Om linjeskiftet bare er et ombrekk midt i en setning: linjen slutter uten punktum, kolon eller lignende, og neste linje
 * begynner med liten bokstav («Anbefalingen legges fram⏎for styringsgruppen»). Samme regel som språkvasken
 * (`midtISetning` i src/borealis.ts).
 */
export function midtISetning(linje: string, neste: string): boolean {
  if (/[.!?:;]/.test(etterSisteOrd(linje.trimEnd())) || UTHEVET.test(linje)) return false;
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

/**
 * Kilden til hver linje i en liste med tokens, delt ved linjeskiftene (`br`), og plassen til hvert linjeskift. Regnes én
 * gang per avsnitt, så hvert linjeskift leser bare sine to linjer (lineær tid).
 */
function linjene(tokens: Token[]): { linjer: string[]; skift: number[] } {
  const linjer: string[] = [];
  const skift: number[] = [];
  let linje = "";
  tokens.forEach((t, i) => {
    if (t.type !== "br") {
      linje += t.raw;
      return;
    }
    linjer.push(linje);
    skift.push(i);
    linje = "";
  });
  linjer.push(linje);
  return { linjer, skift };
}

/**
 * Gjør enkle linjeskift om til mellomrom: alle (`alle`, filer i panelet) eller bare dem midt i en setning (svar). Et hardt
 * linjeskift (to mellomrom eller \ til slutt i linjen) står alltid. Endrer tokens fra `svar.lexer`. Linjene før og etter
 * hvert linjeskift er linjene i kilden, slik de var før noe ble endret.
 */
function mykeLinjeskift(tokens: Token[], alle: boolean): void {
  for (const t of tokens) {
    if (t.type === "list") for (const punkt of (t as Tokens.List).items) mykeLinjeskift(punkt.tokens, alle);
    else if (t.type === "blockquote") mykeLinjeskift((t as Tokens.Blockquote).tokens, alle);
    const inne = (t as { tokens?: Token[] }).tokens;
    if ((t.type !== "paragraph" && t.type !== "text") || !inne) continue;
    const { linjer, skift } = linjene(inne);
    skift.forEach((i, n) => {
      if (inne[i]!.raw !== "\n") return;
      if (alle || midtISetning(linjer[n]!, linjer[n + 1]!)) inne[i] = { type: "text", raw: "\n", text: "\n", escaped: false } as Tokens.Text;
    });
  }
}
svar.use({
  extensions: [blokkmatte, inlinematte],
  tokenizer: {
    // En lang rekke tegn som kan stå i en e-postadresse, er ingen e-postadresse. marked leter ellers gjennom hele rekken
    // etter en @ for hver bit av den (kvadratisk tid).
    url(src) {
      if (EPOST_FOR_LANG.test(src) && !ADRESSESTART.test(src)) return undefined;
      return false;
    },
    lheading: setextOverskrift,
  },
  renderer: {
    ...fellesRenderer,
    link({ href, title, tokens }) {
      const tekst = this.parser.parseInline(tokens);
      if (gjeldende.valg.filer && lenkemal(href) === "lokal") return `<span class="leiv-fil" data-leiv-lenke="${escapeAttr(href)}">${tekst}</span>`;
      if (gjeldende.valg.filer) return svarlenke(href, title, tekst);
      return vanligLenke(href, title, tekst);
    },
    image({ href, title, text }) {
      if (!gjeldende.valg.filer) return escapeTekst(text);
      const mal = lenkemal(href);
      if (mal === "nett") {
        const url = tryggLenke(href);
        const v = vert(href);
        if (url && v) return `<a href="${escapeAttr(url)}" target="_blank" rel="noreferrer noopener" class="md-nettbilde">Bilde fra ${escapeTekst(v)}</a>`;
        return escapeTekst(text);
      }
      if (mal !== "lokal") return escapeTekst(text);
      const nr = gjeldende.bildenr++;
      return `<span class="leiv-fil" data-leiv-bilde="${escapeAttr(href)}" data-tittel="${escapeAttr(title ?? "")}" data-alt="${escapeAttr(text)}" data-nr="${nr}"></span>`;
    },
    paragraph({ tokens }) {
      if (!gjeldende.valg.filer) return false;
      const innhold = tokens.filter((t) => !erTomt(t));
      // En lenke alene i et avsnitt blir et filkort.
      const forste = innhold[0];
      if (innhold.length === 1 && forste.type === "link" && lenkemal((forste as Tokens.Link).href) === "lokal") {
        return `<div class="leiv-fil" data-leiv-kort="${escapeAttr((forste as Tokens.Link).href)}"></div>\n`;
      }
      // Et avsnitt med bare bilder blir en figurgruppe (to bilder står i to kolonner når det er plass).
      if (innhold.length > 0 && innhold.every((t) => t.type === "image") && innhold.some((t) => lenkemal((t as Tokens.Image).href) === "lokal")) {
        return `<div class="leiv-figurer" data-antall="${innhold.length}">${innhold.map((t) => this.parser.parseInline([t])).join("")}</div>\n`;
      }
      return false;
    },
    code({ text, lang }) {
      const sprak = (/^\S*/.exec(lang ?? "")?.[0] ?? "").toLowerCase();
      if (sprak === "math") return `${settMatte(text.trim(), true, "div")}\n`;
      const farget = sprak && gjeldende.valg.fargelegg ? gjeldende.valg.fargelegg(text, sprak) : undefined;
      const klasse = sprak ? ` class="language-${escapeAttr(sprak)}${farget ? " hljs" : ""}"` : "";
      return `<pre><code${klasse}>${farget ?? escapeTekst(text)}\n</code></pre>\n`;
    },
  },
});

/* ---------- Blokk for blokk ---------- */

export interface Svarblokk {
  /** Blokkens kilde uten mellomrom til slutt (`raw`). Samme kilde gir samme nøkkel; gjentatte får et løpenummer. */
  nokkel: string;
  html: string;
}

/** Mens svaret strømmer: en uferdig `![…](…` til slutt vises ikke som tekst. */
export function utenUferdigBilde(tekst: string): string {
  return tekst.replace(/!\[[^\]\n]*(?:\](?:\([^)\n]*)?)?$/, "");
}

/**
 * Gjengitte blokker (kilde, valg, bildenummer og formler satt før blokken → HTML, antall bilder og formlene i blokken).
 * Holder strømmingen rask med mye KaTeX.
 */
const blokkbuffer = new Map<string, { html: string; bilder: number; formler: number; tegn: number; avvist: number }>();
const BUFFER_MAKS = 600;

/** Antall tegn etter siste `slutt` i teksten (hele teksten når den mangler). */
function etterSiste(tekst: string, slutt: string): number {
  const i = tekst.lastIndexOf(slutt);
  return i < 0 ? tekst.length : tekst.length - i - slutt.length;
}

function medValg<T>(valg: Markdownvalg, tekst: string, f: () => T): T {
  const forrige = gjeldende;
  const hale: Record<string, number> = valg.strommer ? { $$: etterSiste(tekst, "$$"), "\\]": etterSiste(tekst, "\\]") } : {};
  gjeldende = { valg, bildenr: 0, leting: 0, satt: { formler: 0, tegn: 0, avvist: 0 }, hale };
  try {
    return f();
  } finally {
    gjeldende = forrige;
  }
}

/* ---------- Grense for nesting ---------- */

/** Så mange lister og sitater inne i hverandre på én linje gjengis som nesting. Resten av linjen står som tekst. */
export const MAKS_NESTING = 16;
/** Så mange tegn innrykk gjengis. Dypere innrykk kortes ned hit (det gir høyst noen titalls nivåer med lister). */
export const MAKS_INNRYKK = 100;
/** Et merke for et sitat eller et listepunkt først i det som er igjen av linjen, med innrykket foran og ett mellomrom etter. */
const MERKE = /^[ \t]*(?:>|[-*+](?=[ \t]|$)|\d{1,9}[.)](?=[ \t]|$))[ \t]?/;
/** En kodeblokk med gjerde (``` eller ~~~) begynner eller slutter. */
const GJERDE = /^[ \t]*(`{3,}|~{3,})/;
/** En linje som bare er en tverrstrek («- - -», «***»). Den er ikke en liste. */
const TVERRSTREK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Innrykket først på linjen, regnet i kolonner (tabulator til neste firer). */
function innrykk(linje: string): { tegn: number; kolonner: number } {
  let kolonner = 0;
  let i = 0;
  for (; i < linje.length; i++) {
    if (linje[i] === " ") kolonner++;
    else if (linje[i] === "\t") kolonner += 4 - (kolonner % 4);
    else break;
  }
  return { tegn: i, kolonner };
}

/**
 * Begrenser hvor dypt lister og sitater kan ligge inne i hverandre, før marked tolker teksten. Dyp nesting gir dyp rekursjon
 * i marked, og nettleseren kan gå tom for stakk. På en linje med flere enn `MAKS_NESTING` merker («> > > …», «- - - …»)
 * står resten av merkene som tekst, og innrykk dypere enn `MAKS_INNRYKK` kortes ned. Kodeblokker med gjerde endres ikke.
 * Vanlig tekst kommer uendret tilbake.
 */
export function begrensNesting(tekst: string): string {
  const linjer = tekst.split("\n");
  let endret = false;
  let gjerde: string | null = null;
  for (let n = 0; n < linjer.length; n++) {
    let linje = linjer[n]!;
    const inn = innrykk(linje);
    if (inn.kolonner > MAKS_INNRYKK && gjerde === null) {
      linje = " ".repeat(MAKS_INNRYKK) + linje.slice(inn.tegn);
      linjer[n] = linje;
      endret = true;
    }
    // Merkene først på linjen, høyst ett mer enn grensen.
    let pos = 0;
    let antall = 0;
    let siste: RegExpExecArray | null = null;
    for (;;) {
      const m = MERKE.exec(linje.slice(pos));
      if (!m) break;
      antall++;
      if (antall > MAKS_NESTING) {
        siste = m;
        break;
      }
      pos += m[0].length;
    }
    const rest = linje.slice(pos);
    if (gjerde !== null) {
      // Inne i en kodeblokk: bare et gjerde av samme slag og minst samme lengde lukker den.
      const g = GJERDE.exec(rest);
      if (g && g[1]![0] === gjerde[0] && g[1]!.length >= gjerde.length && !rest.slice(g[0].length).trim()) gjerde = null;
      continue;
    }
    const g = GJERDE.exec(rest);
    if (g && !siste) {
      gjerde = g[1]!;
      continue;
    }
    if (siste && !TVERRSTREK.test(linje)) {
      // Merket etter grensen står som tekst: «\>», «\-», «\*», «\+» og «1\.».
      const foran = siste[0].length - siste[0].trimStart().length;
      const merke = siste[0].trim();
      const sted = pos + foran + (/^\d/.test(merke) ? merke.length - 1 : 0);
      linjer[n] = `${linje.slice(0, sted)}\\${linje.slice(sted)}`;
      endret = true;
    }
  }
  return endret ? linjer.join("\n") : tekst;
}

/** Teksten som ren tekst i avsnitt, når marked ikke klarer å gjengi den. */
function somRenTekst(tekst: string): Svarblokk[] {
  const html = tekst
    .split(/\n[ \t]*\n/)
    .filter((a) => a.trim())
    .map((a) => `<p>${escapeTekst(a.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  return html ? [{ nokkel: tekst, html }] : [];
}

/**
 * Deler svaret i blokker med `marked.lexer` og gjengir hver for seg, så bare siste blokk endres mens svaret strømmer.
 * Lenkereferanser (`[x][1]`) sendes med til hver blokk. Bildene nummereres gjennom hele teksten (`data-nr`).
 * Dyp nesting begrenses først (`begrensNesting`). Kaster marked likevel, vises teksten som ren tekst.
 */
export function svarBlokker(tekst: string, valg: Markdownvalg = { filer: true }): Svarblokk[] {
  return samleBlokker(alleBlokker(tekst, valg));
}

/** Blokkene i svaret, hver for seg (se `svarBlokker`). */
function alleBlokker(tekst: string, valg: Markdownvalg): Svarblokk[] {
  const kilde = begrensNesting(valg.strommer ? utenUferdigBilde(tekst) : tekst);
  try {
    return svarBlokkerFra(kilde, valg);
  } catch {
    return somRenTekst(kilde);
  }
}

function svarBlokkerFra(kilde: string, valg: Markdownvalg): Svarblokk[] {
  return medValg(valg, kilde, () => {
    const tokens = svar.lexer(kilde);
    mykeLinjeskift(tokens, !!valg.vanligeLinjeskift);
    const lenker = tokens.links ?? {};
    const medLenker = Object.keys(lenker).length > 0;
    const flagg = `${valg.filer ? "f" : ""}${valg.katex ? "k" : ""}${valg.fargelegg ? "c" : ""}${valg.vanligeLinjeskift ? "m" : ""}`;
    const sett = new Map<string, number>();
    const ut: Svarblokk[] = [];
    let nr = 0;
    const satt = gjeldende.satt;
    for (const t of tokens) {
      if (t.type === "space") continue;
      const nokkelBuffer = `${flagg}|${nr}|${satt.formler}:${satt.tegn}:${satt.avvist ? 1 : 0}|${t.type}|${t.raw}`;
      let gjengitt = medLenker ? undefined : blokkbuffer.get(nokkelBuffer);
      if (!gjengitt) {
        const liste = [t] as unknown as TokensList;
        liste.links = lenker;
        gjeldende.bildenr = nr;
        const forBlokken = { ...satt };
        const html = svar.parser(liste);
        gjengitt = {
          html,
          bilder: gjeldende.bildenr - nr,
          formler: satt.formler - forBlokken.formler,
          tegn: satt.tegn - forBlokken.tegn,
          avvist: satt.avvist - forBlokken.avvist,
        };
        if (!medLenker) {
          blokkbuffer.set(nokkelBuffer, gjengitt);
          if (blokkbuffer.size > BUFFER_MAKS) blokkbuffer.delete(blokkbuffer.keys().next().value!);
        }
      } else {
        satt.formler += gjengitt.formler;
        satt.tegn += gjengitt.tegn;
        satt.avvist += gjengitt.avvist;
      }
      nr += gjengitt.bilder;
      if (!gjengitt.html.trim()) continue;
      const raw = t.raw.trimEnd();
      const n = sett.get(raw) ?? 0;
      sett.set(raw, n + 1);
      ut.push({ nokkel: n ? `${raw}\u0000${n}` : raw, html: gjengitt.html });
    }
    return ut;
  });
}

/** Over så mange blokker slås de sammen `BLOKKGRUPPE` og `BLOKKGRUPPE`, så en svært lang tekst gir færre deler å tegne. */
export const MAKS_BLOKKER = 2000;
export const BLOKKGRUPPE = 100;

/**
 * Slår sammen blokker i grupper når de er mange. Nøkkelen er den første blokkens, så bare siste gruppe endres mens teksten
 * strømmer. Hver blokk i gruppen står i sin egen `.svar-blokk`, så den klippes for seg i kanten (svar.css), også når en
 * annen blokk i gruppen har Leivs egne kort.
 */
function samleBlokker(blokker: Svarblokk[]): Svarblokk[] {
  if (blokker.length <= MAKS_BLOKKER) return blokker;
  const ut: Svarblokk[] = [];
  for (let i = 0; i < blokker.length; i += BLOKKGRUPPE) {
    const gruppe = blokker.slice(i, i + BLOKKGRUPPE);
    ut.push({ nokkel: gruppe[0]!.nokkel, html: gruppe.map((b) => `<div class="svar-blokk">${b.html}</div>`).join("") });
  }
  return ut;
}

export function markdownTilHtml(tekst: string, valg?: Markdownvalg): string {
  if (!valg) {
    const kilde = begrensNesting(tekst);
    try {
      return md.parse(kilde, { async: false }) as string;
    } catch {
      return somRenTekst(kilde)
        .map((b) => b.html)
        .join("");
    }
  }
  return alleBlokker(tekst, valg)
    .map((b) => b.html)
    .join("");
}

/* ---------- Filene i en tekst (for «hvert bilde én gang» og lysbildekortet, se komponenter/samtale/svar) ---------- */
export interface LokaleFiler {
  /** Lokale bilder i samme rekkefølge som `data-nr` (kilden slik modellen skrev den). */
  bilder: string[];
  /** Lenker som står alene i et avsnitt (filkort), i rekkefølge. */
  kort: string[];
}
const filbuffer = new Map<string, LokaleFiler>();

/** Bildene og filkortene i teksten, slik `svarBlokker` gjengir dem. */
export function lokaleFiler(tekst: string): LokaleFiler {
  const kjent = filbuffer.get(tekst);
  if (kjent) return kjent;
  const html = alleBlokker(tekst, { filer: true })
    .map((b) => b.html)
    .join("");
  const ut: LokaleFiler = {
    bilder: [...html.matchAll(/data-leiv-bilde="([^"]*)"/g)].map((m) => fraAttr(m[1])),
    kort: [...html.matchAll(/data-leiv-kort="([^"]*)"/g)].map((m) => fraAttr(m[1])),
  };
  filbuffer.set(tekst, ut);
  if (filbuffer.size > 300) filbuffer.delete(filbuffer.keys().next().value!);
  return ut;
}

/** Lokale bilder i teksten, i samme rekkefølge som `data-nr`. */
export function lokaleBilder(tekst: string): string[] {
  return lokaleFiler(tekst).bilder;
}

/** Motsatt av escapeAttr. */
export function fraAttr(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Svaret har noe KaTeX skal sette: `$`, `\(`, `\[` eller en kodeblokk merket math. */
export function harMatte(tekst: string): boolean {
  return /\$|\\[([]|```\s*math\b/.test(tekst);
}

/** Svaret har en kodeblokk med språk (som kan få farger). */
export function harKodeblokk(tekst: string): boolean {
  return /(^|\n) {0,3}(```|~~~)[ \t]*[\w+#.-]+/.test(tekst);
}
