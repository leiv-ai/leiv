/**
 * Rydding i sprakvask.json: fjerner poster for tekster som ikke lenger står i noen av filene språkvasken dekker.
 *
 * Nøkkelen i loggen er `hashTekst()` av teksten slik den står i fila. Når en tekst skrives om eller slettes, blir den gamle
 * posten liggende. Ryddingen samler hashene til alt som kan ha blitt registrert, og beholder bare postene som finnes der:
 *
 * - Kurset (`kursfiler`) og all markdown i dokumentasjonen, ferdighetene, rotmappen og grensesnittet, med det samme
 *   uttrekket som porten bruker. Tekster uttrekket hopper over, er også med, og hver linje i markdown, hel og delt ved to
 *   eller flere mellomrom (kolonnene i en kodeblokk).
 * - Strengene i koden (src/, ui/src/, app/ og scripts/), for tekster i grensesnittet som er vasket med `--tekst`:
 *   hver streng, strenger satt sammen med `+`, og malstrenger der `${…}` er tatt bort, står som det står, eller er byttet
 *   ut med `{…}`. Teksten mellom JSX-merker er med på samme måte.
 *
 * Brukes av `npm run sprakvask -- --rydd`. Overstyringer per tekst (hash) uten tekst og per fil som ikke finnes, fjernes også.
 */
import fs from "node:fs";
import path from "node:path";
import type { Logg, Loggpost } from "./logg.ts";
import { hashTekst, kursfiler, normaliser, relativ, uttrekkFil } from "./uttrekk.ts";

/** Mapper med markdown som kan være språkvasket (i tillegg til markdown i rotmappen og kurset). */
export const MARKDOWNMAPPER = ["docs", "ferdigheter", "kurs", "ui", ".github"];
/** Mapper med kode der tekstene i grensesnittet står. */
export const KODEMAPPER = ["src", "ui/src", "app", "scripts"];
const KODESLUTT = /\.(ts|tsx|cts|mts|js|mjs|cjs|jsx)$/;
const HOPP_MAPPER = new Set(["node_modules", "dist", "dist-app", "ut", ".git", "public"]);

function tre(rot: string, rel: string, slutt: RegExp): string[] {
  let poster: fs.Dirent[];
  try {
    poster = fs.readdirSync(path.join(rot, rel), { withFileTypes: true });
  } catch {
    return [];
  }
  return poster
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((d) => {
      const sti = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) return HOPP_MAPPER.has(d.name) ? [] : tre(rot, sti, slutt);
      return d.isFile() && slutt.test(d.name) ? [sti] : [];
    });
}

/** Filene med tekst som leses gjennom uttrekket: kurset og all markdown i rotmappen og i `MARKDOWNMAPPER`. */
export function tekstfiler(rot: string): string[] {
  const rotMd = fs
    .readdirSync(rot, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".md"))
    .map((d) => d.name)
    .sort();
  const md = MARKDOWNMAPPER.flatMap((m) => tre(rot, m, /\.md$/));
  return [...new Set([...kursfiler(rot), ...rotMd, ...md].map((f) => relativ(rot, f)))];
}

export function kodefiler(rot: string): string[] {
  return KODEMAPPER.flatMap((m) => tre(rot, m, KODESLUTT)).filter((f, i, a) => a.indexOf(f) === i);
}

/* ---------- Strenger i koden ---------- */

/** En del av en malstreng: tekst eller et uttrykk `${…}`. */
type Del = { tekst: string } | { uttrykk: string };

const ESCAPE: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "0": "\0" };

function avEscape(s: string): string {
  return s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|.)/g, (_, e: string) => {
    if (e[0] === "u") return String.fromCodePoint(parseInt(e[1] === "{" ? e.slice(2, -1) : e.slice(1), 16));
    if (e[0] === "x") return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e === "\n" || e === "\r\n") return "";
    return ESCAPE[e] ?? e;
  });
}

/** Tegnet før `/` avgjør om det er et regulært uttrykk eller divisjon. */
const FOR_REGEX = /[(,=:[!&|?{};+\-*%<>~^]$|(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)$/;

/**
 * Leser strengene i en kodefil: «…», '…' og `…` (med uttrykkene i), og hvilke av dem som står etter hverandre med `+`.
 * Kommentarer og regulære uttrykk hoppes over. Det er en enkel leser, ikke en full parser: målet er å finne tekstene.
 */
export function kodestrenger(kode: string): { kjeder: Del[][]; jsx: string[] } {
  const kjeder: Del[][] = [];
  let kjede: Del[][] = [];
  let etterStreng = false;
  let pluss = false;
  const avslutt = () => {
    kjeder.push(...kjede);
    if (kjede.length > 1) kjeder.push(kjede.flat());
    kjede = [];
  };
  const legg = (d: Del[]) => {
    if (!pluss) avslutt();
    kjede.push(d);
    etterStreng = true;
    pluss = false;
  };
  // Koden med strengene blanket ut, for å finne JSX-tekst og regulære uttrykk.
  let blank = "";
  let i = 0;
  const n = kode.length;
  const lesStreng = (q: string): string => {
    // i står på anførselstegnet.
    i++;
    let s = "";
    while (i < n && kode[i] !== q && kode[i] !== "\n") {
      if (kode[i] === "\\") {
        s += kode.slice(i, i + 2);
        i += 2;
      } else s += kode[i++];
    }
    i++;
    return avEscape(s);
  };
  const lesMal = (): Del[] => {
    // i står på tegnet etter `.
    const deler: Del[] = [];
    let tekst = "";
    while (i < n && kode[i] !== "`") {
      if (kode[i] === "\\") {
        tekst += kode.slice(i, i + 2);
        i += 2;
      } else if (kode[i] === "$" && kode[i + 1] === "{") {
        deler.push({ tekst: avEscape(tekst) });
        tekst = "";
        i += 2;
        const start = i;
        let dybde = 1;
        while (i < n) {
          const c = kode[i]!;
          if (c === "`") {
            i++;
            kjeder.push(lesMal());
          } else if (c === '"' || c === "'") {
            kjeder.push([{ tekst: lesStreng(c) }]);
          } else {
            if (c === "{") dybde++;
            else if (c === "}" && --dybde === 0) break;
            i++;
          }
        }
        deler.push({ uttrykk: kode.slice(start, i) });
        i++;
      } else tekst += kode[i++];
    }
    i++;
    deler.push({ tekst: avEscape(tekst) });
    return deler;
  };
  const sisteTegn = () => {
    let j = blank.length - 1;
    while (j >= 0 && /\s/.test(blank[j]!)) j--;
    return blank.slice(Math.max(0, j - 10), j + 1);
  };
  while (i < n) {
    const c = kode[i]!;
    const neste = kode[i + 1];
    if (c === "/" && neste === "/") {
      while (i < n && kode[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && neste === "*") {
      const slutt = kode.indexOf("*/", i + 2);
      i = slutt < 0 ? n : slutt + 2;
      blank += " ";
      continue;
    }
    if (c === '"' || c === "'") {
      legg([{ tekst: lesStreng(c) }]);
      blank += " ";
      continue;
    }
    if (c === "`") {
      i++;
      legg(lesMal());
      blank += " ";
      continue;
    }
    if (c === "/" && FOR_REGEX.test(sisteTegn())) {
      // Regulært uttrykk: til neste / utenfor [ ].
      let j = i + 1;
      let klasse = false;
      while (j < n && kode[j] !== "\n") {
        if (kode[j] === "\\") j++;
        else if (kode[j] === "[") klasse = true;
        else if (kode[j] === "]") klasse = false;
        else if (kode[j] === "/" && !klasse) break;
        j++;
      }
      if (j < n && kode[j] === "/") {
        i = j + 1;
        blank += " ";
        etterStreng = pluss = false;
        avslutt();
        continue;
      }
    }
    if (!/\s/.test(c)) {
      if (c === "+" && etterStreng) pluss = true;
      else {
        avslutt();
        pluss = false;
      }
      etterStreng = false;
    }
    blank += c;
    i++;
  }
  avslutt();
  // JSX-tekst: mellom > og < eller {, med minst én bokstav.
  const jsx = [...blank.matchAll(/>([^<>{}]*\p{L}[^<>{}]*)(?=[<{])/gu)].map((m) => m[1]!);
  return { kjeder, jsx };
}

/** Eksempler som ofte står i stedet for et uttrykk i en tekst som er vasket med `--tekst`. */
const EKSEMPLER = ["…", "«…»", "[…]", ...Array.from({ length: 201 }, (_, n) => String(n))];

/**
 * Teksten i en malstreng med uttrykkene tatt bort, stående som de står, som `{…}` og som `${…}`. Med ett uttrykk også med
 * hvert av `EKSEMPLER` (tall fra 0 til 200, «…»).
 */
export function varianter(deler: Del[], eksempler = true): string[] {
  const med = (f: (u: string) => string) => deler.map((d) => ("tekst" in d ? d.tekst : f(d.uttrykk))).join("");
  const antall = deler.filter((d) => "uttrykk" in d).length;
  if (!antall) return [med(() => "")];
  const ut = [med(() => ""), med((u) => u), med((u) => `{${u}}`), med((u) => `\${${u}}`)];
  if (antall === 1 && eksempler) for (const e of EKSEMPLER) ut.push(med(() => e));
  return [...new Set(ut)];
}

/* ---------- Rydding ---------- */

/**
 * Det loggen sammenlignes med: hashene til alle tekstene, og all teksten (normalisert) for postene fra `--tekst`, både
 * samlet og bare fra markdown.
 */
export interface Grunnlag {
  hasher: Set<string>;
  tekst: string;
  markdown: string;
}

/** Leser kurset, markdown og koden og samler hashene og teksten. */
export function lesGrunnlag(rot: string): Grunnlag {
  const hasher = new Set<string>();
  const biter: string[] = [];
  const md: string[] = [];
  const legg = (t: string) => {
    if (/\p{L}/u.test(t)) hasher.add(hashTekst(t));
  };
  for (const f of tekstfiler(rot)) {
    let u;
    try {
      u = uttrekkFil(rot, f);
    } catch {
      continue;
    }
    for (const s of u.segmenter) legg(s.tekst);
    for (const h of u.hoppet) legg(h.tekst);
    const innhold = fs.readFileSync(path.join(rot, f), "utf8");
    // Linjer i kodeblokker (hjelpeteksten til kommandolinjen) er vasket med `--tekst`, hele eller kolonne for kolonne.
    if (f.endsWith(".md"))
      for (const linje of innhold.split("\n")) {
        legg(linje.trim());
        for (const del of linje.trim().split(/\s{2,}/)) legg(del);
      }
    biter.push(innhold);
    if (f.endsWith(".md")) md.push(innhold);
  }
  for (const f of kodefiler(rot)) {
    const kode = fs.readFileSync(path.join(rot, f), "utf8");
    const { kjeder, jsx } = kodestrenger(kode);
    for (const k of kjeder) {
      for (const v of varianter(k)) legg(v);
      biter.push(varianter(k, false)[0]!);
    }
    for (const t of jsx) legg(t);
    biter.push(kode);
  }
  return { hasher, tekst: normaliser(biter.join("\n")), markdown: normaliser(md.join("\n")) };
}

/**
 * En tekst fra `--tekst` står ofte i koden med eksempler i stedet for uttrykkene (`«brev.txt»` for `${navn}`), så hashen
 * finnes ikke. Gir hvor stor del av forslaget som står et sted: andelen av fire ord på rad (minst 20 tegn) som finnes.
 * Er forslaget for kort til det, kan det ikke avgjøres (`undefined`).
 */
export function andelSomFinnes(t: string, grunnlag: string): number | undefined {
  const ord = normaliser(t).split(" ");
  let provd = 0;
  let treff = 0;
  for (let i = 0; i + 4 <= ord.length; i++) {
    const bit = ord.slice(i, i + 4).join(" ");
    if (bit.length < 20) continue;
    provd++;
    if (grunnlag.includes(bit)) treff++;
  }
  return provd ? treff / provd : undefined;
}

/** Markdownfila en post fra `--tekst` ble hentet fra, når kilden sier det («tekst:docs:docs/koblinger.md:L36 punkt»). */
export function markdownIKilde(kilde: string): string | undefined {
  return /^tekst:(?:docs:)?([^:\s]+\.md)(?::|$)/.exec(kilde)?.[1];
}

/** En post fra `--tekst` uten sted: kilden er bare «tekst». */
const utenSted = (kilde: string) => kilde === "tekst" || kilde === "tekst:tekst";

export interface Rydding {
  logg: Logg;
  fjernet: [string, Loggpost][];
  overstyring: string[];
}

/**
 * Loggen uten postene som ikke lenger gjelder:
 * - En post fra en fil (kurset, markdown) gjelder når hashen finnes. Den er laget med det samme uttrekket.
 * - Det samme gjelder en post fra `--tekst` med en markdownfil i kilden: fila har sitt eget uttrekk. En post uten sted
 *   der minst halvparten av forslaget står i markdown, er også et avsnitt der og vurderes på samme måte.
 * - Andre poster fra `--tekst` gjelder når hashen finnes, eller når de ikke har tekst å sammenligne med (godtatt og
 *   uendret har bare hashen). Ellers avgjør forslaget (`andelSomFinnes`): med et sted i koden i kilden holder det at noe
 *   av det står et sted, for uttrykkene i strengene bryter opp ordene. Uten sted må minst halvparten stå et sted. Er
 *   forslaget for kort til å avgjøre det, beholdes posten.
 * Overstyringer per tekst uten hash og per fil som ikke finnes, fjernes også.
 */
export function rydd(logg: Logg, g: Grunnlag, finnes: (fil: string) => boolean): Rydding {
  const poster: Logg["poster"] = {};
  const fjernet: [string, Loggpost][] = [];
  for (const [h, p] of Object.entries(logg.poster)) {
    let behold = g.hasher.has(h);
    if (!behold && p.kilde.startsWith("tekst") && !markdownIKilde(p.kilde)) {
      const tekster = [p.forslag, p.kontroll?.forslag].filter((t): t is string => !!t);
      const uten = utenSted(p.kilde);
      const avsnitt = uten && tekster.some((t) => (andelSomFinnes(t, g.markdown) ?? 0) >= 0.5);
      const grense = uten ? 0.5 : Number.MIN_VALUE;
      behold = !tekster.length || (!avsnitt && tekster.some((t) => (andelSomFinnes(t, g.tekst) ?? 1) >= grense));
    }
    if (behold) poster[h] = p;
    else fjernet.push([h, p]);
  }
  const overstyr: Logg["overstyr"] = {};
  const overstyring: string[] = [];
  for (const [k, v] of Object.entries(logg.overstyr)) {
    if (/^[0-9a-f]{16}$/.test(k) ? g.hasher.has(k) : finnes(k)) overstyr[k] = v;
    else overstyring.push(k);
  }
  return { logg: { format: 1, overstyr, poster }, fjernet, overstyring };
}
