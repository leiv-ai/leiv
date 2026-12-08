/**
 * `npm run caser:data`: lager de store CSV-filene i casene med fast frø, og `fasit.json` med tallene fasiten bygger på.
 *
 * Tallene kommer fra mulberry32. Normalfordelte tall lages som summen av tolv likefordelte minus seks, så generatoren
 * bare bruker addisjon og multiplikasjon og gir de samme byte på alle maskiner. For hver case prøves frøene 1101, 1102 …
 * (og 1201, 1202 …) til alle kravene holder, og frøet som ble brukt, står i `fasit.json`.
 *
 * - `11-tre-lister-ett-skript`: tre påmeldingslister (61 rader, 4 dubletter, 57 unike, 2 uten verksted) og en etteranmelding.
 * - `12-fu-et-forskningsprosjekt`: `02-data/sovn-oppdiktet.csv` med 400 svar om skjermtid og søvn.
 *
 *   npx tsx scripts/caser/lag-data.ts [--ut <rotmappe>]
 *
 * `--ut` skriver til `<rotmappe>/kurs/caser/…` i stedet for repoet (testen sammenligner med filene i repoet).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/* ---------- Tilfeldige tall ---------- */

export function mulberry32(fro: number): () => number {
  let a = fro >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tilnærmet standard normalfordelt (Irwin–Hall med tolv ledd). */
const normal = (r: () => number) => {
  let s = 0;
  for (let i = 0; i < 12; i++) s += r();
  return s - 6;
};
const heltall = (r: () => number, n: number) => Math.floor(r() * n);
function stokk<T>(r: () => number, liste: T[]): T[] {
  const ut = [...liste];
  for (let i = ut.length - 1; i > 0; i--) {
    const j = heltall(r, i + 1);
    [ut[i], ut[j]] = [ut[j]!, ut[i]!];
  }
  return ut;
}
const runde = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/* ---------- Case 11: påmeldingslistene ---------- */

// Oppdiktede navn. Ingen av etternavnene er de faste personenes.
const FORNAVN = [
  "Astrid", "Bjørn", "Camilla", "Dag", "Eva", "Frode", "Guro", "Hans", "Ida", "Jens", "Kjersti", "Leif", "Maja", "Nils",
  "Oda", "Pål", "Rune", "Silje", "Trond", "Unni", "Vegard", "Åse", "Øystein", "Anette", "Bente", "Cecilie", "Eirik",
  "Gunhild", "Håkon", "Inger", "Jakob", "Karianne", "Lars", "Marte", "Njål", "Olav", "Sander", "Tuva", "Vilde", "Yngve",
];
const ETTERNAVN = [
  "Bratt", "Dalen", "Engen", "Fjeld", "Gran", "Hoff", "Iversen", "Jakobsen", "Kleiven", "Lyng", "Myklebust", "Næss",
  "Ottesen", "Prestegård", "Rød", "Sletten", "Tveit", "Ulset", "Vold", "Furu", "Grimstad", "Kvam", "Mjøen", "Nesse",
  "Opheim", "Rustad", "Skog", "Tangvald", "Vatne", "Ødegård", "Årdal", "Hovland", "Sunde", "Fosse", "Rolland", "Nordby",
];
const FASTE = ["Larsen", "Eide", "Ali", "Strand", "Dahl", "Haugen", "Rahimi", "Nilsen", "Berg", "Holm"];

const SOVN = "Søvn og skjerm";
const VERKSTEDER = [SOVN, "Skolestart", "Data og personvern"] as const;
/** Slik verkstedene telles: små bokstaver og «&» som «og». */
export const verkstedNokkel = (v: string) => v.trim().toLowerCase().replace(/\s*&\s*/g, " og ").replace(/\s+/g, " ");

const epostdel = (s: string) =>
  s.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "aa").replace(/[^a-z]/g, "");

export interface Pamelding {
  navn: string;
  epost: string;
  verksted: string;
}

export interface Case11 {
  fro: number;
  filer: Record<string, string>;
  fasit: {
    fro: number;
    rader: number;
    dubletter: number;
    unike: number;
    utenVerksted: number;
    perVerksted: Record<string, number>;
    medSenere: { rader: number; dubletter: number; unike: number };
  };
}

/** Teller som skriptet i casen skal gjøre: dubletter etter e-post uansett store og små bokstaver, første forekomst gjelder. */
export function tellPameldinger(lister: Pamelding[][]) {
  const sett = new Map<string, Pamelding>();
  let rader = 0;
  let dubletter = 0;
  for (const liste of lister)
    for (const p of liste) {
      rader++;
      const nokkel = p.epost.trim().toLowerCase();
      if (sett.has(nokkel)) dubletter++;
      else sett.set(nokkel, p);
    }
  const unike = [...sett.values()];
  const perVerksted: Record<string, number> = {};
  for (const v of VERKSTEDER) perVerksted[v] = unike.filter((p) => verkstedNokkel(p.verksted) === verkstedNokkel(v)).length;
  return { rader, dubletter, unike: unike.length, utenVerksted: unike.filter((p) => !p.verksted.trim()).length, perVerksted, unikeListe: unike };
}

function lagCase11MedFro(fro: number): { filer: Record<string, string>; lister: Pamelding[][]; senere: Pamelding[] } {
  const r = mulberry32(fro);
  // 61 ulike personer: 57 i de tre første listene og 4 nye i etteranmeldingen.
  const par = stokk(
    r,
    FORNAVN.flatMap((f) => ETTERNAVN.map((e) => [f, e] as const)),
  ).slice(0, 61);
  const verksted = stokk(r, [
    ...Array<string>(23).fill(SOVN),
    ...Array<string>(20).fill("Skolestart"),
    ...Array<string>(12).fill("Data og personvern"),
    "",
    "",
  ]);
  // Skrivemåtene av «Søvn og skjerm»: minst to av hver variant.
  let sovn = 0;
  const varianter = stokk(r, ["søvn og skjerm", "søvn og skjerm", "Søvn & skjerm", "Søvn & skjerm", "søvn og skjerm", "Søvn & skjerm"]).slice(0, 4 + heltall(r, 3));
  const skriv = (v: string) => (v === SOVN && sovn < varianter.length ? varianter[sovn++]! : v);
  const domene = (liste: "kommune" | "universitet" | "epost") =>
    liste === "kommune"
      ? r() < 0.8 ? "fjordvik.kommune.example" : "epost.example"
      : liste === "universitet"
        ? r() < 0.8 ? "nordlys-universitet.example" : "epost.example"
        : "epost.example";
  const person = (i: number, liste: "kommune" | "universitet" | "epost"): Pamelding => {
    const [f, e] = par[i]!;
    return { navn: `${f} ${e}`, epost: `${epostdel(f)}.${epostdel(e)}@${domene(liste)}`, verksted: skriv(verksted[i] ?? "") };
  };
  const unike = (fra: number, til: number, liste: "kommune" | "universitet" | "epost") =>
    Array.from({ length: til - fra }, (_, n) => person(fra + n, liste));
  const kommune = unike(0, 24, "kommune");
  const universitet = unike(24, 44, "universitet");
  const epost = unike(44, 57, "epost");
  // Noen e-poster med store bokstaver i e-postlisten.
  for (const p of epost) if (r() < 0.3) p.epost = p.epost.replace(/^[a-z]/, (b) => b.toUpperCase());
  // Fire dubletter: to i universitetslisten (fra kommunelisten) og to i e-postlisten (fra kommune- og universitetslisten).
  // Den ene får e-posten med store bokstaver. De har samme verksted som raden de gjentar.
  const medVerksted = (l: Pamelding[]) => l.filter((p) => p.verksted);
  const kopi = (p: Pamelding, stor = false): Pamelding => ({ ...p, epost: stor ? p.epost.replace(/^[^@]+/, (d) => d.split(".").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(".")) : p.epost });
  const [k1, k2, k3] = stokk(r, medVerksted(kommune));
  const [u1] = stokk(r, medVerksted(universitet));
  const settInn = (liste: Pamelding[], p: Pamelding) => liste.splice(1 + heltall(r, liste.length), 0, p);
  settInn(universitet, kopi(k1!));
  settInn(universitet, kopi(k2!));
  settInn(epost, kopi(k3!, true));
  settInn(epost, kopi(u1!));
  // Etteranmeldingen: fire nye (med verksted) og én dublett fra e-postlisten.
  const nyeVerksted = stokk(r, [...VERKSTEDER, VERKSTEDER[heltall(r, 3)]!]);
  const senere = Array.from({ length: 4 }, (_, n) => ({ ...person(57 + n, "epost"), verksted: nyeVerksted[n]! }));
  const forsteGang = medVerksted(epost).filter((p) => ![...kommune, ...universitet].some((q) => q.epost.toLowerCase() === p.epost.toLowerCase()));
  settInn(senere, kopi(stokk(r, forsteGang)[0]!));

  const csv = (hode: (keyof Pamelding)[], liste: Pamelding[]) => `${hode.join(";")}\n${liste.map((p) => hode.map((h) => p[h]).join(";")).join("\n")}\n`;
  return {
    filer: {
      "pameldinger-kommune.csv": csv(["navn", "epost", "verksted"], kommune),
      "pameldinger-universitet.csv": csv(["epost", "navn", "verksted"], universitet),
      "pameldinger-epost.csv": csv(["navn", "epost", "verksted"], epost),
      "senere/pameldinger-etteranmeldt.csv": csv(["navn", "epost", "verksted"], senere),
    },
    lister: [kommune, universitet, epost],
    senere,
  };
}

export function lagCase11(): Case11 {
  for (let fro = 1101; fro < 1200; fro++) {
    const { filer, lister, senere } = lagCase11MedFro(fro);
    const t = tellPameldinger(lister);
    const m = tellPameldinger([...lister, senere]);
    const alle = lister.flat();
    const sovnVarianter = (v: string) => t.unikeListe.filter((p) => p.verksted === v).length;
    const tvers = lister.slice(1).some((l, i) => l.some((p) => lister.slice(0, i + 1).flat().some((q) => q.epost.toLowerCase() === p.epost.toLowerCase())));
    const storDublett = alle.some((p, i) => p.epost !== p.epost.toLowerCase() && alle.slice(0, i).some((q) => q.epost.toLowerCase() === p.epost.toLowerCase()));
    const ok =
      lister[0]!.length === 24 && lister[1]!.length === 22 && lister[2]!.length === 15 && senere.length === 5 &&
      t.rader === 61 && t.dubletter === 4 && t.unike === 57 && t.utenVerksted === 2 &&
      alle.filter((p) => !p.verksted).length === 2 &&
      t.perVerksted[SOVN] === 23 && t.perVerksted["Skolestart"] === 20 && t.perVerksted["Data og personvern"] === 12 &&
      sovnVarianter("søvn og skjerm") >= 2 && sovnVarianter("Søvn & skjerm") >= 2 && tvers && storDublett &&
      m.rader === 66 && m.dubletter === 5 && m.unike === 61 &&
      alle.every((p) => /@(epost|fjordvik\.kommune|nordlys-universitet)\.example$/i.test(p.epost)) &&
      alle.every((p) => !FASTE.some((f) => p.navn.endsWith(` ${f}`)));
    if (!ok) continue;
    return {
      fro,
      filer,
      fasit: {
        fro,
        rader: t.rader,
        dubletter: t.dubletter,
        unike: t.unike,
        utenVerksted: t.utenVerksted,
        perVerksted: t.perVerksted,
        medSenere: { rader: m.rader, dubletter: m.dubletter, unike: m.unike },
      },
    };
  }
  throw new Error("Fant ikke et frø for case 11 som oppfyller kravene.");
}

/* ---------- Case 12-fu: søvn og skjermtid ---------- */

export interface Sovnrad {
  id: string;
  trinn: string;
  skjermtid: number | null;
  sovn: number | null;
}

export interface Beskrivelse {
  n: number;
  gjennomsnitt: number;
  standardavvik: number;
}

/** Grensen for umulige verdier i casen: søvn over 16 timer. */
export const MAKS_SOVN = 16;

export function beskriv(verdier: number[]): Beskrivelse {
  const n = verdier.length;
  const snitt = verdier.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(verdier.reduce((s, x) => s + (x - snitt) ** 2, 0) / (n - 1));
  return { n, gjennomsnitt: runde(snitt, 4), standardavvik: runde(sd, 4) };
}

export function korrelasjon(par: [number, number][]): { n: number; r: number } {
  const n = par.length;
  const mx = par.reduce((s, p) => s + p[0], 0) / n;
  const my = par.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of par) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  return { n, r: runde(sxy / Math.sqrt(sxx * syy), 4) };
}

/** Tallene i fasiten for et utvalg rader: gyldige verdier per kolonne, og korrelasjonen der begge er gyldige. */
export function analyser(rader: Sovnrad[]) {
  const gyldigSovn = (r: Sovnrad) => r.sovn !== null && r.sovn <= MAKS_SOVN;
  return {
    rader: rader.length,
    skjermtid_kveld_timer: beskriv(rader.filter((r) => r.skjermtid !== null).map((r) => r.skjermtid!)),
    sovn_timer: beskriv(rader.filter(gyldigSovn).map((r) => r.sovn!)),
    korrelasjon: korrelasjon(rader.filter((r) => r.skjermtid !== null && gyldigSovn(r)).map((r) => [r.skjermtid!, r.sovn!])),
  };
}

const desimal = (x: number | null) => (x === null ? "" : x.toFixed(1).replace(".", ","));

function lagSovnMedFro(fro: number): Sovnrad[] {
  const r = mulberry32(fro);
  const trinn = stokk(r, Array.from({ length: 400 }, (_, i) => ["vg1", "vg2", "vg3"][i % 3]!));
  const rader: Sovnrad[] = trinn.map((t, i) => {
    const skjermSnitt = t === "vg1" ? 1.8 : t === "vg2" ? 1.9 : 2.0;
    const skjerm = Math.min(5.5, Math.max(0, skjermSnitt + 0.8 * normal(r)));
    const sovn = Math.min(10.5, Math.max(4.5, 7.4 - 0.4 * (skjerm - 1.9) + 0.73 * normal(r)));
    return { id: `S${String(i + 1).padStart(3, "0")}`, trinn: t, skjermtid: runde(skjerm, 1), sovn: runde(sovn, 1) };
  });
  // Tre tomme verdier (to søvn, én skjermtid) og én umulig (søvn 26,0), på fire ulike rader.
  const [a, b, c, d] = stokk(r, rader.map((_, i) => i)).slice(0, 4);
  rader[a!]!.sovn = null;
  rader[b!]!.sovn = null;
  rader[c!]!.skjermtid = null;
  rader[d!]!.sovn = 26;
  return rader;
}

export function lagCase12fu() {
  for (let fro = 1201; fro < 1400; fro++) {
    const rader = lagSovnMedFro(fro);
    const alle = analyser(rader);
    // Oppdraget sier «uten de umulige radene». Uten hele raden med 26,0 skal skjermtiden gi de samme tallene med to
    // desimaler som over gyldige verdier, så begge måtene å lese oppdraget på gir samme svar.
    const utenUmulig = analyser(rader.filter((x) => x.sovn === null || x.sovn <= MAKS_SOVN));
    const to = (x: number) => x.toFixed(2);
    const trinn = ["vg1", "vg2", "vg3"].map((t) => rader.filter((x) => x.trinn === t).length);
    const ok =
      alle.skjermtid_kveld_timer.gjennomsnitt >= 1.7 && alle.skjermtid_kveld_timer.gjennomsnitt <= 2.1 &&
      alle.sovn_timer.gjennomsnitt >= 7.2 && alle.sovn_timer.gjennomsnitt <= 7.6 &&
      // Casen tillater −0,45 til −0,35. Generatoren sikter nærmere −0,4.
      alle.korrelasjon.r >= -0.43 && alle.korrelasjon.r <= -0.37 &&
      to(alle.skjermtid_kveld_timer.gjennomsnitt) === to(utenUmulig.skjermtid_kveld_timer.gjennomsnitt) &&
      to(alle.skjermtid_kveld_timer.standardavvik) === to(utenUmulig.skjermtid_kveld_timer.standardavvik) &&
      trinn.every((n) => n >= 120 && n <= 147);
    if (!ok) continue;
    const csv = `id;trinn;skjermtid_kveld_timer;sovn_timer\n${rader.map((x) => `${x.id};${x.trinn};${desimal(x.skjermtid)};${desimal(x.sovn)}`).join("\n")}\n`;
    const perTrinn = Object.fromEntries(["vg1", "vg2", "vg3"].map((t) => [t, analyser(rader.filter((x) => x.trinn === t))]));
    return {
      fro,
      filer: { "02-data/sovn-oppdiktet.csv": csv },
      fasit: {
        fro,
        rader: rader.length,
        manglende: {
          skjermtid_kveld_timer: rader.filter((x) => x.skjermtid === null).length,
          sovn_timer: rader.filter((x) => x.sovn === null).length,
          totalt: rader.filter((x) => x.skjermtid === null).length + rader.filter((x) => x.sovn === null).length,
        },
        umulige: { sovn_timer: rader.filter((x) => x.sovn !== null && x.sovn > MAKS_SOVN).length, grense: `søvn over ${MAKS_SOVN} timer` },
        skjermtid_kveld_timer: alle.skjermtid_kveld_timer,
        sovn_timer: alle.sovn_timer,
        korrelasjon: alle.korrelasjon,
        perTrinn,
      },
    };
  }
  throw new Error("Fant ikke et frø for case 12-fu som oppfyller kravene.");
}

/* ---------- Skriving ---------- */

/** Alle filene generatoren lager, relativt til kurs/caser/. */
export function lagDatafiler(): Record<string, string> {
  const c11 = lagCase11();
  const c12 = lagCase12fu();
  const ut: Record<string, string> = {};
  for (const [navn, innhold] of Object.entries(c11.filer)) ut[`11-tre-lister-ett-skript/filer/${navn}`] = innhold;
  ut["11-tre-lister-ett-skript/fasit.json"] = `${JSON.stringify(c11.fasit, null, 2)}\n`;
  for (const [navn, innhold] of Object.entries(c12.filer)) ut[`12-fu-et-forskningsprosjekt/filer/${navn}`] = innhold;
  ut["12-fu-et-forskningsprosjekt/fasit.json"] = `${JSON.stringify(c12.fasit, null, 2)}\n`;
  return ut;
}

function hoved(argv: string[]): number {
  let ut = ROT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--ut") ut = path.resolve(argv[++i] ?? "");
    else {
      process.stdout.write("Bruk: npx tsx scripts/caser/lag-data.ts [--ut <rotmappe>]\n");
      return argv[i] === "--hjelp" || argv[i] === "-h" ? 0 : 2;
    }
  }
  for (const [rel, innhold] of Object.entries(lagDatafiler())) {
    const maal = path.join(ut, "kurs", "caser", rel);
    fs.mkdirSync(path.dirname(maal), { recursive: true });
    const for_ = fs.existsSync(maal) ? fs.readFileSync(maal, "utf8") : null;
    fs.writeFileSync(maal, innhold);
    process.stdout.write(`${for_ === null ? "laget" : for_ === innhold ? "uendret" : "endret"}: kurs/caser/${rel}\n`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = hoved(process.argv.slice(2));
