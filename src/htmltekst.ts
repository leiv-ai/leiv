/**
 * HTML gjort om til lesbar ren tekst, for e-post (src/koblinger/epost.ts) og nettsider (src/agent/nettside.ts).
 * Teksten gås gjennom én gang fra start til slutt, uten regulære uttrykk over hele HTML-en, så tiden vokser lineært med
 * størrelsen.
 */

const NAVNGITTE_TEGN: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  aelig: "æ",
  AElig: "Æ",
  oslash: "ø",
  Oslash: "Ø",
  aring: "å",
  Aring: "Å",
  auml: "ä",
  Auml: "Ä",
  ouml: "ö",
  Ouml: "Ö",
  uuml: "ü",
  Uuml: "Ü",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  shy: "",
  zwnj: "",
  zwj: "",
};

export function dekodEntiteter(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (hele, kode: string) => {
    if (kode[0] === "#") {
      const n = kode[1] === "x" || kode[1] === "X" ? parseInt(kode.slice(2), 16) : parseInt(kode.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return hele;
      try {
        return String.fromCodePoint(n);
      } catch {
        return hele;
      }
    }
    return NAVNGITTE_TEGN[kode] ?? NAVNGITTE_TEGN[kode.toLowerCase()] ?? hele;
  });
}


/**
 * Høyst så mye HTML gjøres om til tekst (1 MB) i en e-post. Teksten modellen får, kuttes uansett etter `MAKS_TEKST` tegn,
 * og grensen holder tiden nede også for svært store e-poster.
 */
export const MAKS_HTML = 1024 * 1024;
/** Elementer der innholdet ikke er tekst som skal vises. */
const HTML_UTEN_TEKST = new Set(["head", "style", "script", "title", "noscript", "template", "svg"]);
/**
 * På nettsider hoppes også meny, sidefelt, knapper, innebygde rammer og bunntekst over. `form` er ikke med: mange sider
 * (for eksempel laget med ASP.NET) har hele innholdet i ett skjema.
 */
const NETT_UTEN_TEKST = new Set([...HTML_UTEN_TEKST, "nav", "aside", "button", "select", "textarea", "iframe", "object", "canvas", "dialog", "footer"]);
/** Elementer som gir linjeskift før og etter. */
const HTML_BLOKKER = new Set(["p", "div", "section", "article", "header", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "tr", "blockquote", "pre", "address", "dl", "dt", "dd"]);

/** Tegn Leiv bruker som merker underveis i nettmodus (celleskille, og linjeskift og mellomrom i <pre>). */
const CELLE = "\u0001";
const PRE_LINJE = "\u0002";
const PRE_ROM = "\u0003";

/** Valg for `htmlTilTekst`. Uten valg blir teksten som for en e-post. */
export interface Htmlvalg {
  /**
   * Nettside: hopper også over meny, sidefelt og bunntekst, gir overskrifter med «#», tabellceller med « | », beholder
   * blanktegn i <pre>, gjør relative lenker absolutte (mot <base href> eller `base`) og bruker bare <main> eller <article>
   * når siden har nøyaktig ett slikt element med nok tekst.
   */
  nett?: boolean;
  /** Adressen til siden, for relative lenker. */
  base?: string;
  /** Høyst så mange tegn HTML (standard `MAKS_HTML`). */
  maksHtml?: number;
  /** Teksten etter en avkortet side (standard: teksten for e-post). */
  kuttetTekst?: string;
}

/** Verdien til et attributt i anførselstegn i én tagg, eller undefined. I nettmodus også uten anførselstegn. */
function attributt(tagg: string, navn: string, utenAnforsel = false): string | undefined {
  const m = new RegExp(`\\s${navn}\\s*=\\s*(?:"([^"]*)"|'([^']*)'${utenAnforsel ? `|([^\\s"'>]+)` : ""})`, "i").exec(tagg);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : undefined;
}

/**
 * En lenke som tekst: «tekst (adresse)», bare adressen, eller bare teksten (mailto:, # og javascript:). Med `base`
 * (nettsider) tolkes relative lenker mot sidens adresse, og bare http og https vises.
 */
function lenketekst(hrefRaa: string, innhold: string, base?: URL | null): string {
  let href = dekodEntiteter(hrefRaa.trim());
  const tekst = innhold.trim();
  const tekstRen = dekodEntiteter(tekst).replace(/\s+/g, " ");
  if (!href || /^(mailto:|#|javascript:)/i.test(href)) return tekst;
  if (base !== undefined) {
    try {
      const url = base ? new URL(href, base) : new URL(href);
      if (url.protocol !== "http:" && url.protocol !== "https:") return tekst;
      href = url.href;
    } catch {
      return tekst;
    }
  }
  if (!/^https?:/i.test(href)) return tekst;
  if (!tekstRen || tekstRen === href || href.includes(tekstRen)) return href;
  return `${tekst} (${href})`;
}

/** Posisjonen til sluttaggen `</navn>` fra `fra` i `lavt`, eller -1. */
function finnSluttagg(lavt: string, navn: string, fra: number): number {
  for (;;) {
    const k = lavt.indexOf(`</${navn}`, fra);
    if (k < 0) return -1;
    const etter = lavt[k + 2 + navn.length];
    if (etter === undefined || etter === ">" || /\s/.test(etter)) return k;
    fra = k + 1;
  }
}

/** Starttaggene `<navn …>` i `lavt` (høyst `maks` + 1, så tellingen stopper tidlig). */
function starttagger(lavt: string, navn: string, maks: number): number[] {
  const ut: number[] = [];
  let fra = 0;
  while (ut.length <= maks) {
    const k = lavt.indexOf(`<${navn}`, fra);
    if (k < 0) break;
    const etter = lavt[k + 1 + navn.length];
    if (etter === ">" || etter === "/" || (etter !== undefined && /\s/.test(etter))) ut.push(k);
    fra = k + 1;
  }
  return ut;
}

/** Hovedinnholdet: HTML-en i den eneste <main>, eller i den eneste <article> når siden ikke har <main>. */
function hovedinnhold(s: string, lavt: string): string | undefined {
  for (const navn of ["main", "article"]) {
    const start = starttagger(lavt, navn, 1);
    if (start.length > 1) return undefined;
    if (start.length === 0) continue;
    const slutt = finnSluttagg(lavt, navn, start[0]!);
    return slutt < 0 ? undefined : s.slice(start[0], slutt);
  }
  return undefined;
}

/** Adressen i <base href>, tolket mot `base`, ellers `base`. */
function baseAdresse(s: string, lavt: string, base: string | undefined): URL | null {
  let url: URL | null = null;
  try {
    url = base ? new URL(base) : null;
  } catch {
    url = null;
  }
  const k = starttagger(lavt, "base", 0)[0];
  if (k === undefined) return url;
  const gt = s.indexOf(">", k);
  const href = gt < 0 ? undefined : attributt(s.slice(k, gt + 1), "href", true);
  if (!href) return url;
  try {
    const ny = url ? new URL(dekodEntiteter(href.trim()), url) : new URL(dekodEntiteter(href.trim()));
    return ny.protocol === "http:" || ny.protocol === "https:" ? ny : url;
  } catch {
    return url;
  }
}

/** Tittelen i <title>, på én linje og høyst 200 tegn, eller tom tekst. */
export function htmlTittel(html: string): string {
  const s = html.slice(0, 256 * 1024);
  const lavt = s.toLowerCase();
  const k = starttagger(lavt, "title", 0)[0];
  if (k === undefined) return "";
  const gt = s.indexOf(">", k);
  const slutt = gt < 0 ? -1 : finnSluttagg(lavt, "title", gt);
  if (slutt < 0) return "";
  const t = dekodEntiteter(s.slice(gt + 1, slutt)).replace(/\s+/g, " ").trim();
  return t.length > 200 ? `${t.slice(0, 199).trimEnd()}…` : t;
}

/**
 * Gjør HTML om til lesbar ren tekst (avsnitt, lister, lenker og tabeller beholdes grovt). Teksten gås gjennom én gang fra
 * start til slutt, uten regulære uttrykk over hele HTML-en, så tiden vokser lineært med størrelsen. HTML over grensen
 * (`MAKS_HTML`, eller `valg.maksHtml`) kuttes først, så en e-post eller en nettside ikke kan holde Leiv opptatt.
 */
export function htmlTilTekst(html: string, valg: Htmlvalg = {}): string {
  const maks = valg.maksHtml ?? MAKS_HTML;
  const kuttet = html.length > maks;
  let s = kuttet ? html.slice(0, maks) : html;
  const etterKutt = valg.kuttetTekst ?? "[Resten av e-posten er ikke tatt med, fordi den er svært stor.]";
  if (!valg.nett) {
    const t = konverter(s, s.toLowerCase(), {});
    return kuttet ? `${t}\n\n${etterKutt}` : t;
  }
  // Merketegnene Leiv bruker underveis, kan ikke komme fra siden.
  s = s.replace(/[\u0001-\u0003]/g, "");
  const lavt = s.toLowerCase();
  const base = baseAdresse(s, lavt, valg.base);
  const hoved = hovedinnhold(s, lavt);
  let t: string | undefined;
  if (hoved !== undefined) {
    const kandidat = konverter(hoved, hoved.toLowerCase(), { nett: true, base });
    if (kandidat.length >= 500) t = kandidat;
  }
  t ??= konverter(s, lavt, { nett: true, base });
  return kuttet ? `${t}\n\n${etterKutt}` : t;
}

/** Selve omgjøringen. `base` er satt (eventuelt til null) bare i nettmodus. */
function konverter(s: string, lavt: string, valg: { nett?: boolean; base?: URL | null }): string {
  const nett = valg.nett === true;
  const utenTekst = nett ? NETT_UTEN_TEKST : HTML_UTEN_TEKST;
  const deler: string[] = [];
  /** Lenken vi er inne i: adressen og hvor teksten i den starter i `deler`. */
  let lenke: { href: string; start: number } | undefined;
  /** Elementer uten sluttagg i resten av teksten (søkes ikke etter igjen). */
  const utenSlutt = new Set<string>();
  /** Hvor mange <pre> vi er inne i (nettmodus). */
  let pre = 0;
  const tekst = (t: string) => {
    if (pre > 0 && t) deler.push(t.replace(/\r\n?|\n/g, PRE_LINJE).replace(/[ \t]/g, PRE_ROM));
    else deler.push(t);
  };
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    if (lt < 0) {
      tekst(s.slice(i));
      break;
    }
    tekst(s.slice(i, lt));
    if (s.startsWith("<!--", lt)) {
      const slutt = s.indexOf("-->", lt + 4);
      i = slutt < 0 ? s.length : slutt + 3;
      continue;
    }
    const gt = s.indexOf(">", lt + 1);
    // Uten «>» etter er resten tekst (det finnes heller ingen «>» lenger ut).
    if (gt < 0) {
      tekst(s.slice(lt));
      break;
    }
    i = gt + 1;
    if (gt === lt + 1) {
      tekst("<>");
      continue;
    }
    const tagg = s.slice(lt, gt + 1);
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(tagg);
    if (!m) continue;
    const slutt = m[1] === "/";
    const navn = m[2]!.toLowerCase();
    if (!slutt && utenTekst.has(navn)) {
      // Hopp over innholdet til sluttaggen. Uten sluttagg fjernes bare starttaggen.
      if (utenSlutt.has(navn)) continue;
      const sluttagg = finnSluttagg(lavt, navn, gt + 1);
      if (sluttagg < 0) {
        utenSlutt.add(navn);
        continue;
      }
      const lukk = s.indexOf(">", sluttagg);
      i = lukk < 0 ? s.length : lukk + 1;
      continue;
    }
    const iLenke = lenke !== undefined;
    if (navn === "a") {
      if (!slutt && !iLenke) {
        const href = attributt(tagg, "href", nett);
        if (href !== undefined) lenke = { href, start: deler.length };
      } else if (slutt && lenke) {
        const innhold = deler.splice(lenke.start).join("");
        deler.push(lenketekst(lenke.href, innhold, nett ? (valg.base ?? null) : undefined));
        lenke = undefined;
      }
      continue;
    }
    if (navn === "img") {
      const alt = (attributt(tagg, "alt", nett) ?? "").trim();
      if (alt) deler.push(` [bilde: ${alt}] `);
      continue;
    }
    // Inne i en lenke blir teksten én linje.
    if (iLenke) continue;
    if (nett && navn === "pre") pre = Math.max(0, pre + (slutt ? -1 : 1));
    if (nett && /^h[1-6]$/.test(navn)) deler.push(slutt ? "\n" : `\n${"#".repeat(Number(navn[1]))} `);
    else if (navn === "br") deler.push(pre > 0 ? PRE_LINJE : "\n");
    else if (navn === "li" && !slutt) deler.push("\n- ");
    else if ((navn === "td" || navn === "th") && slutt) deler.push(nett ? CELLE : "\t");
    else if (navn === "hr") deler.push("\n----\n");
    else if (HTML_BLOKKER.has(navn)) deler.push("\n");
  }
  // I nettmodus kan heller ikke en tegnreferanse (&#1; til &#3;) lage merketegnene.
  let t = dekodEntiteter(nett ? deler.join("").replace(/&#(?:x0*[1-3]|0*[1-3]);/gi, "") : deler.join(""));
  t = t.replace(/\r\n?/g, "\n");
  t = t.replace(/[ \t ]+/g, " ");
  t = t.replace(/ *\n */g, "\n");
  t = t.replace(/\n{3,}/g, "\n\n");
  t = t.trim();
  if (!nett) return t;
  // Celleskillet etter siste celle i en rad fjernes, og de andre blir « | ».
  t = t
    .split("\n")
    .map((linje) => {
      let slutten = linje.length;
      while (slutten > 0 && (linje[slutten - 1] === CELLE || linje[slutten - 1] === " ")) slutten--;
      return linje.slice(0, slutten).replaceAll(CELLE, " | ");
    })
    .join("\n");
  return t.replaceAll(PRE_LINJE, "\n").replaceAll(PRE_ROM, " ").trim();
}
