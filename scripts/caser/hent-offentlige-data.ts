/**
 * `npm run caser:hent`: henter tabellene fra SSB som casene bruker, og fryser dem i repoet.
 *
 * Kjøres for hånd av den som vedlikeholder kurset, aldri i testene, i CI eller når en case brukes. Casene henter aldri
 * noe fra nettet. Endringen gjennomgås i en vanlig commit.
 *
 * - Spørringen går til https://data.ssb.no/api/v0/no/table/<nr> som POST med `json-stat2`. CSV-formatet fra API-et kommer i
 *   ISO-8859-1, så skriptet lager CSV-filen selv: UTF-8, semikolon, desimalkomma og tekst i stedet for koder.
 * - Tittelen hentes fra API-et (GET på samme adresse) og skrives i `kilder` i case.json, med adressen til tabellen,
 *   lisensen (CC BY 4.0) og datoen. Er tallene endret, økes `versjon`, så brukerne får «Ny versjon av filene».
 * - SSB bruker lisensen CC BY 4.0 (ssb.no/diverse/lisens), ikke NLOD.
 *
 *   npx tsx scripts/caser/hent-offentlige-data.ts [--vis]       --vis: skriv ut uten å lagre
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const API = "https://data.ssb.no/api/v0/no/table";

interface Tabell {
  nr: string;
  /** Case-id-en i kurs/caser/. */
  id: string;
  /** Filen, relativt til filer/. */
  fil: string;
  utvalg: Record<string, string[]>;
  /** Kolonnene i CSV-filen, uten æøå. */
  kolonner: string[];
  /** Én rad per kombinasjon. `tekst(dim)` gir teksten for verdien i dimensjonen, `tall(kode)` tallet for en statistikkvariabel. */
  rader: (j: Jsonstat) => string[][];
}

/** Det vi bruker av json-stat2. */
export interface Jsonstat {
  label: string;
  id: string[];
  size: number[];
  dimension: Record<string, { label: string; category: { index: Record<string, number>; label: Record<string, string> } }>;
  value: (number | null)[];
}

/** Verdien for en kombinasjon av koder (én kode per dimensjon). */
export function verdi(j: Jsonstat, koder: Record<string, string>): number | null {
  let pos = 0;
  j.id.forEach((dim, i) => {
    const indeks = j.dimension[dim]!.category.index[koder[dim]!];
    if (indeks === undefined) throw new Error(`Fant ikke koden ${koder[dim]} i dimensjonen ${dim}.`);
    pos = pos * j.size[i]! + indeks;
  });
  return j.value[pos] ?? null;
}

/** Kodene i en dimensjon i rekkefølgen API-et gir. */
const koderI = (j: Jsonstat, dim: string) => Object.entries(j.dimension[dim]!.category.index).sort((a, b) => a[1] - b[1]).map(([k]) => k);
const tekstFor = (j: Jsonstat, dim: string, kode: string) => j.dimension[dim]!.category.label[kode] ?? kode;
/** Tall med desimalkomma og uten tusenskille (CSV-filen skal kunne leses av skript og Excel). */
export const tallTekst = (x: number | null) => (x === null ? "" : String(x).replace(".", ","));

export const TABELLER: Tabell[] = [
  {
    nr: "14523",
    id: "09-adm-kulturskolen-i-tall",
    fil: "ssb-14523-kulturskoler-landet.csv",
    utvalg: {
      KOKkommuneregion0000: ["EAK"],
      ContentsCode: ["KOSmusikkandelba0000", "KOSmusikkandelve0000", "KOSmusikkelevpla0000"],
      Tid: ["2023", "2024", "2025"],
    },
    kolonner: ["ar", "andel_barn_6_15_i_kulturskole_prosent", "andel_barn_6_15_pa_venteliste_prosent", "elevplasser"],
    rader: (j) =>
      koderI(j, "Tid").map((ar) => [
        tekstFor(j, "Tid", ar),
        ...["KOSmusikkandelba0000", "KOSmusikkandelve0000", "KOSmusikkelevpla0000"].map((c) =>
          tallTekst(verdi(j, { KOKkommuneregion0000: "EAK", ContentsCode: c, Tid: ar })),
        ),
      ]),
  },
  {
    nr: "07459",
    id: "12-fu-et-forskningsprosjekt",
    fil: "offentlig/ssb-07459-befolkning-16-19.csv",
    utvalg: { Region: ["0"], Kjonn: ["1", "2"], Alder: ["016", "017", "018", "019"], ContentsCode: ["Personer1"], Tid: ["2026"] },
    kolonner: ["alder", "kjonn", "personer"],
    rader: (j) =>
      koderI(j, "Alder").flatMap((a) =>
        koderI(j, "Kjonn").map((k) => [
          tekstFor(j, "Alder", a),
          tekstFor(j, "Kjonn", k),
          tallTekst(verdi(j, { Region: "0", Kjonn: k, Alder: a, ContentsCode: "Personer1", Tid: "2026" })),
        ]),
      ),
  },
];

export const lagCsv = (t: Pick<Tabell, "kolonner">, rader: string[][]) => `${[t.kolonner, ...rader].map((r) => r.join(";")).join("\n")}\n`;

async function hentJson(adresse: string, kropp?: unknown): Promise<unknown> {
  const svar = await fetch(adresse, kropp === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(kropp) });
  if (!svar.ok) throw new Error(`SSB svarte ${svar.status} på ${adresse}: ${(await svar.text()).slice(0, 200)}`);
  return svar.json();
}

/** «14523: Kulturskoler - Tjenestetall, etter …» → «Kulturskoler - Tjenestetall, etter …». */
export const utenNummer = (tittel: string, nr: string) => tittel.replace(new RegExp(`^${nr}:\\s*`), "").trim();

/**
 * Skriver `kilder` og eventuelt ny `versjon` inn i case.json uten å endre resten av fila (filer-listen står med ett objekt
 * per linje, og den formen skal stå).
 */
export function oppdaterCasejson(raa: string, kilde: { navn: string; url: string; lisens: string; hentet: string }, okVersjon: boolean): string {
  const blokk =
    `"kilder": [\n    {\n      "navn": ${JSON.stringify(kilde.navn)},\n      "url": ${JSON.stringify(kilde.url)},\n` +
    `      "lisens": ${JSON.stringify(kilde.lisens)},\n      "hentet": ${JSON.stringify(kilde.hentet)}\n    }\n  ]`;
  let ut: string;
  const start = raa.indexOf('"kilder": [');
  if (start >= 0) {
    let dybde = 0;
    let slutt = -1;
    for (let i = raa.indexOf("[", start); i < raa.length; i++) {
      if (raa[i] === "[") dybde++;
      else if (raa[i] === "]" && --dybde === 0) {
        slutt = i + 1;
        break;
      }
    }
    if (slutt < 0) throw new Error("Fant ikke slutten på kilder i case.json.");
    ut = raa.slice(0, start) + blokk + raa.slice(slutt);
  } else {
    ut = raa.replace(/("data": "[a-z]+",\n)/, `$1  ${blokk},\n`);
    if (ut === raa) throw new Error("Fant ikke feltet data i case.json.");
  }
  if (okVersjon) ut = ut.replace(/"versjon": (\d+)/, (_, n: string) => `"versjon": ${Number(n) + 1}`);
  JSON.parse(ut);
  return ut;
}

const iDag = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function hoved(argv: string[]): Promise<number> {
  const vis = argv.includes("--vis");
  for (const t of TABELLER) {
    const meta = (await hentJson(`${API}/${t.nr}`)) as { title: string };
    const sporring = {
      query: Object.entries(t.utvalg).map(([code, values]) => ({ code, selection: { filter: "item", values } })),
      response: { format: "json-stat2" },
    };
    const j = (await hentJson(`${API}/${t.nr}`, sporring)) as Jsonstat;
    const csv = lagCsv(t, t.rader(j));
    const tittel = utenNummer(meta.title, t.nr);
    process.stdout.write(`\nTabell ${t.nr} «${tittel}»\nUtvalg: ${JSON.stringify(t.utvalg)}\n${csv}`);
    if (vis) continue;
    const mappe = path.join(ROT, "kurs", "caser", t.id);
    const fil = path.join(mappe, "filer", t.fil);
    const for_ = fs.existsSync(fil) ? fs.readFileSync(fil, "utf8") : null;
    const endret = for_ !== null && for_ !== csv;
    fs.mkdirSync(path.dirname(fil), { recursive: true });
    fs.writeFileSync(fil, csv);
    const casefil = path.join(mappe, "case.json");
    const kilde = {
      navn: `Statistisk sentralbyrå (SSB), statistikkbanken, tabell ${t.nr} «${tittel}»`,
      url: `https://www.ssb.no/statbank/table/${t.nr}`,
      lisens: "CC BY 4.0",
      hentet: iDag(),
    };
    fs.writeFileSync(casefil, oppdaterCasejson(fs.readFileSync(casefil, "utf8"), kilde, endret));
    process.stdout.write(
      `${for_ === null ? "Laget" : endret ? "Endret (versjon økt)" : "Uendret"}: kurs/caser/${t.id}/filer/${t.fil}\n` +
        (endret ? "Tallene er endret. Kontroller tallene i tekstene og fasiten i casen.\n" : ""),
    );
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  hoved(process.argv.slice(2)).then(
    (k) => (process.exitCode = k),
    (e: unknown) => {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      process.exitCode = 1;
    },
  );
