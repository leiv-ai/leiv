/**
 * `npm run caser:lovsjekk`: slår opp hver lovhenvisning i casene med `node dist/cli.js lov vis <lov> <§>`.
 *
 * Henvisningene hentes fra alle tekstene i `kurs/caser/<id>/case.json` og fra tekstfilene i `filer/` og `tekstkilde/`:
 * «forvaltningsloven § 11a andre og tredje ledd», «offentleglova §§ 3, 11 og 13», «personvernforordningen artikkel 6 nr. 1
 * bokstav e». En § uten lovnavn («(§ 32)») gjelder loven som sist ble nevnt i samme tekst. For hver henvisning sjekkes at
 * paragrafen finnes, at leddene, numrene og bokstavene finnes, og overskriften skrives ut, så den som kontrollerer, ser at
 * § 13 handler om taushetsplikt. `arkivlova §` er alltid et avvik (casene viser til arkivlova uten paragraf).
 *
 * Feil med vilje (som «forvaltningsloven § 11» om taushetsplikt i case 03) er gyldige paragrafer og gir ikke avvik. Det er
 * innholdet som er feil, og det ser du i overskriften.
 *
 *   LEIV_HJEM=<mappe med lovdata> npx tsx scripts/caser/lovsjekk.ts [<case-id> …] [--json] [--cli dist/cli.js]
 *
 * Kode 0: ingen avvik. Kode 1: avvik. Kode 2: lovdata eller dist/cli.js mangler. Kjøres for hånd, ikke i npm test.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// @ts-expect-error – .mjs uten typer. tolkLovVis deler utdata fra `lov vis` i ledd og punkter.
import { tolkLovVis } from "../snutt-lovsjekk.mjs";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

interface Lovvisning {
  tittel: string;
  overskrift: string;
  ledd: { tekst: string; punkter: { merke: string; tekst: string }[] }[];
}

export interface Henvisning {
  lov: string;
  paragraf: string;
  artikkel: boolean;
  ledd: number[];
  nr: string[];
  bokstaver: string[];
  /** Teksten henvisningen er hentet fra, som den står. */
  tekst: string;
}

export const LOVER = [
  "forvaltningsloven",
  "offentleglova",
  "personopplysningsloven",
  "personvernforordningen",
  "kommuneloven",
  "arbeidsmiljøloven",
  "språklova",
  "helseforskningsloven",
  "forskningsetikkloven",
  "åndsverkloven",
  "opplæringslova",
  "arkivlova",
] as const;
const ORDENSTALL: Record<string, number> = { første: 1, andre: 2, annet: 2, tredje: 3, fjerde: 4, femte: 5, sjette: 6, sjuende: 7, syvende: 7 };

/**
 * Henvisningene i en tekst. Leser fra lovnavnet (eller en § uten lovnavn) til slutten av leddsetningen og tolker
 * paragrafene, leddene («andre og tredje ledd», «første til tredje ledd»), numrene og bokstavene.
 */
export function finnHenvisninger(tekst: string): Henvisning[] {
  const ut: Henvisning[] = [];
  // Delene av teksten: hver starter med et lovnavn eller en § og går til punktum, semikolon, kolon eller parentes.
  const start = /(?:(forvaltningsloven|offentleglova|personopplysningsloven|personvernforordningen|kommuneloven|arbeidsmiljøloven|språklova|helseforskningsloven|forskningsetikkloven|åndsverkloven|opplæringslova|arkivlova)\s+)?(§§?|artikkel)\s+/giu;
  let sistLov: string | undefined;
  // En § eller artikkel som står i en del som alt er lest («§ 25 … og § 27»), er tatt med fra før.
  let lestTil = 0;
  for (const m of tekst.matchAll(start)) {
    if (m.index! < lestTil) continue;
    const lov = (m[1] ?? sistLov)?.toLowerCase();
    if (m[1]) sistLov = m[1].toLowerCase();
    if (!lov) continue;
    // Resten av leddsetningen etter «§»/«artikkel». Punktum i «nr.» og «jf.» avslutter ikke.
    const etter = tekst.slice(m.index! + m[0].length);
    const slutt = etter.search(/(?<!\bnr|\bjf)\.(?:\s|$)|[;:)»(]|\bjf\.|,\s+(?!\d|og\b|og\s|artikkel|§)|\s(?:som|der|og\s+(?!\d|artikkel|§|første|andre|annet|tredje|fjerde|femte|sjette|[a-zæøå]\b))/u);
    const del = slutt < 0 ? etter : etter.slice(0, slutt);
    lestTil = m.index! + m[0].length + del.length;
    const artikkel = m[2]!.toLowerCase() === "artikkel";
    const tokens = del.match(/§§?|artikkel|\d+[a-z]?(?:-\d+)?|første|andre|annet|tredje|fjerde|femte|sjette|ledd|nr\.|bokstav|til|og|[a-zæøå](?![\p{L}\d])/giu) ?? [];
    let gjeldende: Henvisning | undefined;
    let modus: "paragraf" | "ledd" | "nr" | "bokstav" = "paragraf";
    let artNa = artikkel;
    let fraLedd: number | undefined;
    let ventLedd: number[] = [];
    for (const t of tokens.map((x) => x.toLowerCase())) {
      if (t === "§" || t === "§§") {
        modus = "paragraf";
        artNa = false;
      } else if (t === "artikkel") {
        modus = "paragraf";
        artNa = true;
      } else if (t === "nr.") modus = "nr";
      else if (t === "bokstav") modus = "bokstav";
      else if (t in ORDENSTALL) {
        const n = ORDENSTALL[t]!;
        if (fraLedd !== undefined) {
          for (let i = fraLedd + 1; i <= n; i++) ventLedd.push(i);
          fraLedd = undefined;
        } else ventLedd.push(n);
      } else if (t === "til") fraLedd = ventLedd[ventLedd.length - 1];
      else if (t === "ledd") {
        if (gjeldende) gjeldende.ledd.push(...ventLedd);
        ventLedd = [];
        modus = "ledd";
      } else if (/^\d/.test(t)) {
        if (modus === "nr" && gjeldende) gjeldende.nr.push(t);
        else {
          gjeldende = { lov, paragraf: t, artikkel: artNa, ledd: [], nr: [], bokstaver: [], tekst: `${m[0]}${del}`.trim() };
          ut.push(gjeldende);
          modus = "paragraf";
        }
      } else if (/^[a-zæøå]$/.test(t) && modus === "bokstav" && gjeldende) gjeldende.bokstaver.push(t);
    }
  }
  return ut;
}

/** «forvaltningsloven § 11a andre ledd nr. 1 bokstav a» */
export function henvisningTekst(h: Henvisning): string {
  const ledd = h.ledd.length ? ` ${h.ledd.join(" og ")}. ledd` : "";
  const nr = h.nr.length ? ` nr. ${h.nr.join(" og ")}` : "";
  const b = h.bokstaver.length ? ` bokstav ${h.bokstaver.join(" og ")}` : "";
  return `${h.lov} ${h.artikkel ? "artikkel" : "§"} ${h.paragraf}${ledd}${nr}${b}`;
}

/** Avvikene for én henvisning mot paragrafen slik `lov vis` viser den. */
export function sjekkHenvisning(h: Henvisning, lov: Lovvisning | null): string[] {
  if (h.lov === "arkivlova") return ["Casene viser til arkivlova uten paragraf."];
  if (!lov) return [`Fant ikke ${h.lov} ${h.artikkel ? "artikkel" : "§"} ${h.paragraf} med «lov vis».`];
  const avvik: string[] = [];
  if (h.artikkel) {
    // I forordningen er «nr. 1» et ledd som begynner med «1.», eller et nummerert punkt (definisjonene i artikkel 4).
    for (const n of h.nr) {
      const ledd = lov.ledd.find((l) => l.tekst.startsWith(`${n}. `) || l.tekst === `${n}.`);
      const punkt = lov.ledd.some((l) => l.punkter.some((p) => p.merke === n));
      if (!ledd && !punkt) avvik.push(`Artikkel ${h.paragraf} har ikke nr. ${n}.`);
      else if (ledd) for (const b of h.bokstaver) if (!ledd.punkter.some((p) => p.merke === b)) avvik.push(`Artikkel ${h.paragraf} nr. ${n} har ikke bokstav ${b}.`);
    }
    if (!h.nr.length) for (const b of h.bokstaver) if (!lov.ledd.some((l) => l.punkter.some((p) => p.merke === b))) avvik.push(`Artikkel ${h.paragraf} har ikke bokstav ${b}.`);
    return avvik;
  }
  for (const n of h.ledd) if (n > lov.ledd.length) avvik.push(`§ ${h.paragraf} har ${lov.ledd.length} ledd, ikke ${n}.`);
  const iLedd = h.ledd.length ? h.ledd.map((n) => lov.ledd[n - 1]).filter(Boolean) : lov.ledd;
  for (const n of h.nr) if (!iLedd.some((l) => l!.punkter.some((p) => p.merke === n))) avvik.push(`§ ${h.paragraf}${h.ledd.length ? ` ${h.ledd.join(" og ")}. ledd` : ""} har ikke nr. ${n}.`);
  for (const b of h.bokstaver) if (!iLedd.some((l) => l!.punkter.some((p) => p.merke === b))) avvik.push(`§ ${h.paragraf} har ikke bokstav ${b}.`);
  return avvik;
}

/** Tekstene i casene: hver streng i case.json og hver tekstfil i filer/ og tekstkilde/. */
export function casetekster(rot = ROT, ider?: string[]): { kilde: string; tekst: string }[] {
  const caser = path.join(rot, "kurs", "caser");
  const ut: { kilde: string; tekst: string }[] = [];
  const strenger = (v: unknown, sti: string): void => {
    if (typeof v === "string") ut.push({ kilde: sti, tekst: v });
    else if (Array.isArray(v)) v.forEach((x, i) => strenger(x, `${sti}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k !== "kilder" && k !== "filer") strenger(x, sti ? `${sti}.${k}` : k);
  };
  const tre = (mappe: string): string[] =>
    !fs.existsSync(mappe) ? [] : fs.readdirSync(mappe, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((d) => (d.isDirectory() ? tre(path.join(mappe, d.name)) : [path.join(mappe, d.name)]));
  for (const id of fs.readdirSync(caser).filter((d) => /^\d{2}-/.test(d)).sort()) {
    if (ider?.length && !ider.includes(id)) continue;
    const c = JSON.parse(fs.readFileSync(path.join(caser, id, "case.json"), "utf8")) as unknown;
    const for_ = ut.length;
    strenger(c, "");
    for (let i = for_; i < ut.length; i++) ut[i]!.kilde = `${id}/case.json ${ut[i]!.kilde}`;
    for (const f of [...tre(path.join(caser, id, "filer")), ...tre(path.join(caser, id, "tekstkilde"))].filter((x) => /\.(md|txt)$/.test(x)))
      ut.push({ kilde: path.relative(caser, f).split(path.sep).join("/"), tekst: fs.readFileSync(f, "utf8") });
  }
  return ut;
}

function hoved(argv: string[]): number {
  let cli = path.join(ROT, "dist", "cli.js");
  let json = false;
  const ider: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") json = true;
    else if (argv[i] === "--cli") cli = path.resolve(argv[++i] ?? "");
    else if (argv[i] === "--hjelp" || argv[i] === "-h") {
      process.stdout.write("Bruk: LEIV_HJEM=<mappe med lovdata> npx tsx scripts/caser/lovsjekk.ts [<case-id> …] [--json] [--cli dist/cli.js]\n");
      return 0;
    } else ider.push(argv[i]!);
  }
  if (!fs.existsSync(cli)) {
    process.stderr.write(`Fant ikke ${cli}. Bygg Leiv først (npm run bygg:server), eller bruk --cli.\n`);
    return 2;
  }
  const buffer = new Map<string, Lovvisning | null>();
  const slaOpp = (lov: string, paragraf: string): Lovvisning | null => {
    const nokkel = `${lov} ${paragraf}`;
    if (!buffer.has(nokkel)) {
      const r = spawnSync(process.execPath, [cli, "lov", "vis", lov, paragraf], { encoding: "utf8", env: process.env });
      if (/Lovdata er ikke lastet ned|lov oppdater/i.test(`${r.stdout}${r.stderr}`) && r.status !== 0) {
        process.stderr.write(`${r.stderr || r.stdout}\nSett LEIV_HJEM til en mappe med lovdata (se CLAUDE.md).\n`);
        process.exit(2);
      }
      buffer.set(nokkel, r.status === 0 && /^\x1b\[1m|§|artikkel/i.test(r.stdout) ? (tolkLovVis(r.stdout) as Lovvisning) : null);
    }
    return buffer.get(nokkel)!;
  };
  const resultater: { kilde: string; henvisning: string; overskrift: string; avvik: string[]; tekst: string }[] = [];
  for (const { kilde, tekst } of casetekster(ROT, ider)) {
    for (const h of finnHenvisninger(tekst)) {
      const lov = h.lov === "arkivlova" ? null : slaOpp(h.lov, h.paragraf);
      resultater.push({ kilde, henvisning: henvisningTekst(h), overskrift: lov?.overskrift ?? "", avvik: sjekkHenvisning(h, lov), tekst: h.tekst });
    }
  }
  const avvik = resultater.filter((r) => r.avvik.length);
  if (json) process.stdout.write(`${JSON.stringify({ henvisninger: resultater.length, avvik: avvik.length, resultater }, null, 2)}\n`);
  else {
    // Én linje per paragraf (med overskriften), og så hvor den står.
    const per = new Map<string, typeof resultater>();
    for (const r of resultater) per.set(r.henvisning, [...(per.get(r.henvisning) ?? []), r]);
    for (const [h, liste] of [...per].sort((a, b) => a[0].localeCompare(b[0], "nb"))) {
      const feil = liste.flatMap((r) => r.avvik);
      process.stdout.write(`${feil.length ? "✗" : "✓"} ${h} – ${liste[0]!.overskrift || "(ingen overskrift)"}\n`);
      for (const a of [...new Set(feil)]) process.stdout.write(`    ${a}\n`);
      for (const k of [...new Set(liste.map((r) => r.kilde))]) process.stdout.write(`    · ${k}\n`);
    }
    process.stdout.write(`\n${resultater.length} henvisninger (${per.size} ulike): ${resultater.length - avvik.length} uten avvik, ${avvik.length} med avvik.\n`);
  }
  return avvik.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = hoved(process.argv.slice(2));
