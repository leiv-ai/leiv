#!/usr/bin/env node
// Vakten mot interne spor: leter etter spor fra utviklingsarbeidet i filene som er med i repoet.
// Spor er stier fra maskinene det er utviklet på, øktlenker, grennavn fra agentøkter, navnet på et
// privat arbeidsrepo, ID-er fra gjennomganger og henvisninger til interne arbeidsdokumenter.
//
// Bruk: node scripts/offentlig/interne-spor.mjs [valg] [stier…]
//
//   --rot <mappe>            Repoet som skal kontrolleres (standard: repoet skriptet ligger i).
//   --med-usporede           Ta også med filer som ikke er lagt til i git ennå (men ikke de som er ignorert).
//   --privat-repo <navn>     Et privat repo som ikke skal nevnes, som «eier/navn» eller en GitHub-adresse.
//                            Kan gjentas. Kan også settes i LEIV_PRIVAT_REPO. Vakten gjetter det ikke ut fra
//                            origin, fordi origin i en fork er forken selv. Navnet «leiv» blir aldri et mønster.
//   --json                   Skriv funnene som JSON.
//   --vis-unntak             Vis også treffene som er unntatt, og hvorfor.
//
// Stiene (valgfrie) avgrenser kontrollen, som i «git ls-files». Avslutter med kode 1 hvis noe er funnet,
// og med kode 2 ved feil. Vakten endrer ingenting.
//
// Vakten og testen av den må inneholde mønstrene de leter etter. I disse filene hoppes det over linjene
// mellom «interne-spor: av» og «interne-spor: på». Resten av filene kontrolleres som alle andre.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OFFENTLIG_REPO = "leiv-ai/leiv";
const MAKS_STORRELSE = 20 * 1024 * 1024;

/* ---------- Mønstrene ---------- */

// Ordgrenser som også gjelder æ, ø og å (\b i JavaScript kjenner bare a–z).
const FOR = String.raw`(?<![\p{L}\p{N}_])`;
const ETTER = String.raw`(?![\p{L}\p{N}_])`;

// interne-spor: av (mønstrene må inneholde det de leter etter)

// En ID fra en gjennomgang eller en kontrakt: S-K1, B2K-1, LOK-5, K2, F11, M4 …
const ID = String.raw`(?:S-K\d{1,2}|B2K-\d{1,2}|(?:LOK|EKTE|GUI)-\d{1,2}|[A-Z]\d{1,2}(?:–\d{1,2})?)${ETTER}`;
const IDER = String.raw`${ID}(?:\s*(?:,|og|–|/)\s*${ID})*`;
// Ord som viser at en kort ID (K2, M4) er en henvisning til en gjennomgang eller kontrakt. Ordene kan stå først i en
// setning, så forbokstaven kan være stor. Hele uttrykket kan ikke skille mellom store og små bokstaver, for da blir
// også «a1» en ID.
const BAKFNUTT = "`";
const HENVISNINGSORD = String.raw`(?:[Kk]ontrakten|[Kk]ontrollen|[Kk]ontroll|[Ff]unn|[Ff]unnet|[Ff]unnene|[Pp]unkt|[Pp]unktet|[Rr]ettingen|[Ss]luttgjennomgang\p{L}*|[Gg]jennomgangen|Mac-testen|Lær 2|[Ff]ør|[Ss]e)`;

/** @typedef {{ kategori: string, navn: string, monster: RegExp }} Monster */

/** @type {Monster[]} */
const MONSTRE = [
  // Stier fra maskinene det er utviklet på
  { kategori: "sti", navn: "/home/<navn>", monster: /\/home\/[A-Za-z][\w.-]*/g },
  { kategori: "sti", navn: "/tmp/claude", monster: /\/tmp\/claude/g },
  { kategori: "sti", navn: "scratchpad", monster: /scratchpad/gi },
  { kategori: "sti", navn: "/Users/<navn>", monster: /\/Users\/[A-Za-z][\w.-]*/g },
  { kategori: "sti", navn: "C:\\Users\\<navn>", monster: /[A-Za-z]:\\{1,2}Users\\{1,2}[A-Za-z][\w.-]*/g },
  { kategori: "sti", navn: "/root/.claude", monster: /\/root\/\.claude/g },
  // Øktlenker og trailere fra agentøkter
  { kategori: "økt", navn: "Claude-Session", monster: /Claude-Session/g },
  { kategori: "økt", navn: "claude.ai/code", monster: /claude\.ai\/code/g },
  { kategori: "økt", navn: "session_…", monster: /session_0[0-9A-Za-z]{8,}/g },
  // Grennavn fra agentøkter (claude/noe-med-bindestrek), også i refs/heads/…, origin/… og …/tree/… i en lenke.
  // Ikke ~/.claude/ eller en sti i en nettadresse.
  { kategori: "gren", navn: "claude/<gren>", monster: /(?:(?<![\w./-])|(?<=(?:heads|origin|remotes|tree|blob|commits|compare)\/))claude\/[a-z0-9]+(?:-[a-z0-9]+)+/g },
  // ID-er fra gjennomganger
  { kategori: "funn-id", navn: "S-K, B2K og andre ID-er med prefiks", monster: new RegExp(String.raw`${FOR}(?:S-K\d{1,2}|B2K-\d{1,2}|(?:LOK|EKTE|GUI)-\d{1,2})${ETTER}`, "gu") },
  { kategori: "funn-id", navn: "ID etter «kontrakten», «kontrollen», «funn» …", monster: new RegExp(String.raw`${FOR}${HENVISNINGSORD}(?:\s+(?:av|for)\s+[^,()\n]{1,30}?)?,?\s+${IDER}`, "gu") },
  { kategori: "funn-id", navn: "ID i parentes", monster: new RegExp(String.raw`(?<![\p{L}\p{N}_$])\((?:[^()\n]{0,40}?,\s*)?${IDER}(?=\s*[,)]|\s*:(?!\$?[A-Z]{1,3}\$?\d)|\s+i\s)`, "gu") },
  { kategori: "funn-id", navn: "ID først i et testnavn", monster: new RegExp(String.raw`${FOR}test\(\s*["'${BAKFNUTT}](?:[^"'${BAKFNUTT}\n]{0,30}?,\s*)?${IDER}\s*[:,]`, "gu") },
  { kategori: "funn-id", navn: "ID først i et kulepunkt i en kommentar", monster: new RegExp(String.raw`^\s*(?:\*|//|#)\s*-\s*${IDER}(?=\s*:|\s+\p{Ll})`, "gu") },
  { kategori: "funn-id", navn: "ID i en overskrift i en kommentar", monster: new RegExp(String.raw`-{3,}\s+${IDER}(?=[\s:,(]|$)`, "gu") },
  // Henvisninger til interne arbeidsdokumenter og prosesser
  { kategori: "prosess", navn: "byggekontrakt", monster: /byggekontrakt\p{L}*/giu },
  { kategori: "prosess", navn: "kontrakten med nummer", monster: new RegExp(String.raw`${FOR}[Kk]ontrakten(?:\s+for\s+[^,()\n.]{1,25}?)?,?\s+(?:\d+(?:\.\d+)*|kapittel|regel)${ETTER}|\([Kk]ontrakten\)`, "gu") },
  { kategori: "prosess", navn: "læreplanen eller caseplanen med nummer", monster: new RegExp(String.raw`${FOR}(?:[Ll]æreplan|[Cc]aseplan)(?:en)?\s+\d+(?:\.\d+)+${ETTER}`, "gu") },
  { kategori: "prosess", navn: "kontroll A", monster: new RegExp(String.raw`${FOR}[Kk]ontroll(?:en)? [A-Z]${ETTER}`, "gu") },
  { kategori: "prosess", navn: "runde N", monster: new RegExp(String.raw`${FOR}(?:[Rr]unde|[Rr]etterunde|[Tt]estrunde|[Ss]amlerunde) \d+${ETTER}|${FOR}(?:[Rr]ette|[Tt]est|[Ss]amle)runde\p{L}*`, "gu") },
  { kategori: "prosess", navn: "brukertesten", monster: new RegExp(String.raw`${FOR}[Bb]rukertest\p{L}*(?:\s+\d{1,2}\.\d{1,2})?|${FOR}Mac-testen${ETTER}`, "gu") },
  { kategori: "prosess", navn: "sikkerhetsgjennomgang med dato", monster: new RegExp(String.raw`${FOR}[Ss]ikkerhetsgjennomgang\p{L}*\s+\d{1,2}\.\d{1,2}${ETTER}|${FOR}sikkerhetsfunn\p{L}*`, "gu") },
  { kategori: "prosess", navn: "interne arbeidsfiler", monster: /(?<![\w/-])(?:motor\.md|TEKNIKK\.md|pakking\.md|bygg2\/|kurs2\/)/g },
  { kategori: "prosess", navn: "byggerne, bygger A", monster: new RegExp(String.raw`${FOR}[Bb]yggerne${ETTER}|${FOR}bygger [A-D]${ETTER}`, "gu") },
  { kategori: "prosess", navn: "Lær 2", monster: new RegExp(String.raw`${FOR}Lær 2${ETTER}(?![.,]\d)`, "gu") },
  { kategori: "prosess", navn: "produkteieren", monster: new RegExp(String.raw`${FOR}produkteier\p{L}*`, "gu") },
  { kategori: "prosess", navn: "scratch", monster: new RegExp(String.raw`${FOR}scratch${ETTER}`, "gu") },
];

// Interne ord i selve filnavnet (for eksempel en test som heter etter en testrunde).
const FILNAVN = /runde\d|retterunde|testrunde|motorfiks|byggekontrakt|brukertest|S-K\d|B2K/i;

// interne-spor: på

// Filene der linjene mellom «interne-spor: av» og «interne-spor: på» hoppes over: vakten, eksportskriptet og testene av dem.
const VAKTFILER = /^(?:scripts\/offentlig\/[^/]+|test\/interne-spor[\w-]*\.test\.ts)$/;
const AV = /interne-spor: av(?![\p{L}])/u;
const PA = /interne-spor: på(?![\p{L}])/u;
const GRUNN_VAKTFILER = "Mønstrene i vakten og eksemplene i testen av den må inneholde det vakten leter etter.";

/* ---------- Unntak (alle med grunn) ---------- */

/**
 * @typedef {{ grunn: string, fil?: RegExp, kategori?: string, treff?: RegExp, linje?: RegExp }} Unntak
 * Et treff er unntatt når alt som er oppgitt i unntaket, stemmer.
 */

/** @type {Unntak[]} */
export const UNNTAK = [
  {
    kategori: "sti",
    treff: /^(?:\/Users\/|\/home\/|[A-Za-z]:\\{1,2}Users\\{1,2})(?:[A-Za-z]|kari|karianne|ola|meg|navn|bruker|deg|test)$/i,
    grunn: "Oppdiktede brukernavn i testdata og eksempler (også navn på én bokstav, som /home/x).",
  },
  {
    fil: /^kurs\//,
    kategori: "funn-id",
    treff: /^\(?[KFG]\d(?:\s*,\s*[KFG]\d)*$/,
    linje: /læringsutbytt/i,
    grunn: "K1, F1 og G1 er læringsutbytte (kunnskap, ferdigheter, generell kompetanse) i kurset om emneplaner, ikke funn.",
  },
  {
    fil: /^(?:vendor\/|package-lock\.json$|test\/fikstur\/epost-tjener\/[^/]+\.mjs$)/,
    kategori: "funn-id",
    grunn: "Kode og låsefil fra andre. Korte ID-er der er ikke våre.",
  },
  {
    kategori: "funn-id",
    treff: /^\(?M[1-4](?:\s*(?:,|og|–|\/)\s*M?[1-4])*$/,
    linje: /Apple|brikke/i,
    grunn: "M1–M4 er Apples prosessorer.",
  },
  {
    fil: /^src\/filvisning\/bildemaal\.ts$/,
    kategori: "funn-id",
    linje: /DHT|SOF\d/,
    grunn: "C4 og C8 er markører i JPEG-formatet.",
  },
  // interne-spor: av (vedlikeholderens konto må stå i unntaket)
  {
    fil: /^\.github\/CODEOWNERS$/,
    kategori: "privat-repo",
    treff: /^fabianharang$/i,
    grunn: "Vedlikeholderen står med vilje i CODEOWNERS. Kontoen er den samme i det offentlige repoet.",
  },
  {
    fil: /^vendor\/lisenser\/grafikk\/KILDER\.md$/,
    kategori: "prosess",
    treff: /^scratch$/,
    linje: /^\| `scratch` \| `1\.0\.9` \| MIT OR Apache-2\.0 \| \[Kilde\]\(https:\/\/static\.crates\.io\/crates\/scratch\/scratch-1\.0\.9\.crate\) \| `merknader\/scratch-1\.0\.9\/` \|$/,
    grunn: "Pakkenavn og kilde til den angitte Rust-pakken.",
  },
  // interne-spor: på
];

/* ---------- Valg ---------- */

function tolk(argv) {
  const v = { rot: undefined, medUsporede: false, privat: [], json: false, visUnntak: false, stier: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const neste = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} mangler en verdi.`);
      return x;
    };
    if (a === "--rot") v.rot = path.resolve(neste());
    else if (a === "--med-usporede") v.medUsporede = true;
    else if (a === "--privat-repo") v.privat.push(neste());
    else if (a === "--json") v.json = true;
    else if (a === "--vis-unntak") v.visUnntak = true;
    else if (a === "--hjelp" || a === "-h") v.hjelp = true;
    else if (a.startsWith("--")) throw new Error(`Ukjent valg: ${a}`);
    else v.stier.push(a);
  }
  return v;
}

/**
 * «eier/navn» fra en GitHub-adresse, en SSH-adresse som «git@vert:eier/navn.git» (også med et alias for verten) eller
 * fra «eier/navn». Gir undefined for alt annet, for eksempel en lokal sti.
 */
export function repoNavn(tekst) {
  const t = tekst.trim();
  const m =
    /github\.com[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(t) ??
    /^[\w.-]+@[\w.-]+:([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(t) ??
    /^([\w-][\w.-]*)\/([\w.-]+)$/.exec(t);
  if (!m || m[1] === "." || m[1] === "..") return undefined;
  return { eier: m[1], navn: m[2].replace(/\.git$/i, "") };
}

// Navn som aldri blir mønstre: det er navnet på det offentlige repoet og på appen.
const OFFENTLIGE_NAVN = new Set(["leiv", "leiv-ai"]);

function git(rot, args) {
  return execFileSync("git", ["-C", rot, ...args], { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
}

function erGitRepo(rot) {
  try {
    git(rot, ["rev-parse", "--git-dir"]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Mønstrene for de private repoene: eieren og navnet hver for seg, uten å skille store og små bokstaver.
 * Repoene oppgis med --privat-repo eller LEIV_PRIVAT_REPO. Origin brukes ikke, fordi origin i en fork er forken selv,
 * og da ville navnet på eieren av forken bli et mønster. En adresse vakten ikke forstår, gir en merknad, ikke en feil.
 * @returns {{ monstre: Monster[], merknader: string[] }}
 */
export function privateMonstre(oppgitt = [], miljo = process.env) {
  const navn = [...oppgitt];
  if (miljo.LEIV_PRIVAT_REPO) navn.push(miljo.LEIV_PRIVAT_REPO);
  const monstre = [];
  const merknader = [];
  const sett = new Set();
  for (const n of navn) {
    const r = repoNavn(n);
    if (!r) {
      merknader.push(`Forstår ikke repoet «${n}», så navnet er ikke kontrollert. Bruk «eier/navn» eller en GitHub-adresse.`);
      continue;
    }
    if (`${r.eier}/${r.navn}`.toLowerCase() === OFFENTLIG_REPO) continue;
    for (const del of [r.eier, r.navn]) {
      if (sett.has(del.toLowerCase()) || OFFENTLIGE_NAVN.has(del.toLowerCase())) continue;
      sett.add(del.toLowerCase());
      const trygg = del.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      monstre.push({ kategori: "privat-repo", navn: "det private repoet", monster: new RegExp(`(?<![\\w-])${trygg}(?![\\w-])`, "gi") });
    }
  }
  return { monstre, merknader };
}

/* ---------- Filene ---------- */

function filliste(rot, medUsporede, stier) {
  if (erGitRepo(rot)) {
    const args = ["ls-files", "-z", "--cached"];
    if (medUsporede) args.push("--others", "--exclude-standard");
    args.push("--", ...stier);
    const sett = new Set(git(rot, args).toString("utf8").split("\0").filter(Boolean));
    return [...sett].sort();
  }
  // Uten git (for eksempel en utpakket arkivfil): alle filer, uten node_modules og .git.
  const ut = new Set();
  const gå = (mappe) => {
    for (const d of fs.readdirSync(path.join(rot, mappe), { withFileTypes: true })) {
      const rel = mappe ? `${mappe}/${d.name}` : d.name;
      if (d.isDirectory()) {
        if (d.name !== "node_modules" && d.name !== ".git") gå(rel);
      } else if (d.isFile()) ut.add(rel);
    }
  };
  for (const s of stier.length ? stier : [""]) {
    const rel = path.relative(rot, path.resolve(rot, s)).split(path.sep).join("/");
    let st;
    try {
      st = fs.statSync(path.join(rot, rel));
    } catch {
      throw new Error(`Finner ikke «${s}» i ${rot}.`);
    }
    if (st.isDirectory()) gå(rel);
    else ut.add(rel);
  }
  return [...ut].sort();
}

function lesTekst(fil) {
  let st;
  try {
    st = fs.lstatSync(fil);
  } catch {
    return undefined; // slettet i arbeidsmappen
  }
  if (!st.isFile() || st.size > MAKS_STORRELSE) return undefined;
  const b = fs.readFileSync(fil);
  if (b.subarray(0, 8000).includes(0)) return undefined; // binærfil
  return b.toString("utf8");
}

/* ---------- Søket ---------- */

function utdrag(linje, start, slutt) {
  const fra = Math.max(0, start - 60);
  const til = Math.min(linje.length, slutt + 60);
  return `${fra > 0 ? "…" : ""}${linje.slice(fra, til).trim()}${til < linje.length ? "…" : ""}`;
}

function unntakFor(fil, kategori, treff, linje) {
  return UNNTAK.find(
    (u) =>
      (!u.fil || u.fil.test(fil)) &&
      (!u.kategori || u.kategori === kategori) &&
      (!u.treff || u.treff.test(treff)) &&
      (!u.linje || u.linje.test(linje)),
  );
}

/**
 * Leter etter interne spor i én tekst. Overlappende treff i samme linje telles én gang (det første mønsteret vinner).
 * @returns {{ funn: object[], unntatt: object[] }}
 */
export function sokTekst(fil, tekst, monstre = MONSTRE) {
  const funn = [];
  const unntatt = [];
  const linjer = tekst.split(/\r?\n/);
  const hoppOver = hoppOverLinjer(fil, linjer);
  linjer.forEach((linje, i) => {
    const tatt = [];
    for (const m of monstre) {
      m.monster.lastIndex = 0;
      for (const x of linje.matchAll(m.monster)) {
        const start = x.index;
        const slutt = start + x[0].length;
        if (tatt.some(([a, b]) => start < b && slutt > a)) continue;
        tatt.push([start, slutt]);
        const treff = x[0].trim();
        const post = { fil, linje: i + 1, kategori: m.kategori, monster: m.navn, treff, utdrag: utdrag(linje, start, slutt) };
        const u = hoppOver.has(i) ? { grunn: GRUNN_VAKTFILER } : unntakFor(fil, m.kategori, treff, linje);
        if (u) unntatt.push({ ...post, grunn: u.grunn });
        else funn.push(post);
      }
    }
  });
  return { funn, unntatt };
}

/**
 * Linjene (fra 0) mellom «interne-spor: av» og «interne-spor: på», med markørene, men bare i vaktens egne filer.
 * En «av» uten «på» etter seg gjelder ikke, så resten av filen blir aldri hoppet over ved en feil.
 */
function hoppOverLinjer(fil, linjer) {
  const ut = new Set();
  if (!VAKTFILER.test(fil)) return ut;
  let start = -1;
  linjer.forEach((linje, i) => {
    if (start < 0 && AV.test(linje)) start = i;
    else if (start >= 0 && PA.test(linje)) {
      for (let j = start; j <= i; j++) ut.add(j);
      start = -1;
    }
  });
  return ut;
}

export function sok({ rot, medUsporede = false, privat = [], stier = [], miljo = process.env }) {
  const p = privateMonstre(privat, miljo);
  const monstre = [...MONSTRE, ...p.monstre];
  const filer = filliste(rot, medUsporede, stier);
  const funn = [];
  const unntatt = [];
  let lest = 0;
  for (const fil of filer) {
    const navn = FILNAVN.exec(fil);
    if (navn) {
      const post = { fil, linje: 0, kategori: "filnavn", monster: "internt ord i filnavnet", treff: navn[0], utdrag: fil };
      const u = unntakFor(fil, post.kategori, post.treff, fil);
      if (u) unntatt.push({ ...post, grunn: u.grunn });
      else funn.push(post);
    }
    const tekst = lesTekst(path.join(rot, fil));
    if (tekst === undefined) continue;
    lest++;
    const r = sokTekst(fil, tekst, monstre);
    funn.push(...r.funn);
    unntatt.push(...r.unntatt);
  }
  return { filer: filer.length, lest, funn, unntatt, merknader: p.merknader };
}

/* ---------- Rapporten ---------- */

function telling(poster, nokkel) {
  const t = new Map();
  for (const p of poster) t.set(nokkel(p), (t.get(nokkel(p)) ?? 0) + 1);
  return [...t].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "nb"));
}

function tekstrapport(r, visUnntak) {
  const ut = [];
  const filer = new Set(r.funn.map((f) => f.fil));
  ut.push(`Interne spor: ${r.funn.length} treff i ${filer.size} ${filer.size === 1 ? "fil" : "filer"} (${r.lest} tekstfiler kontrollert, ${r.unntatt.length} treff unntatt).`);
  for (const m of r.merknader ?? []) ut.push(`Merk: ${m}`);
  if (!r.funn.length) return ut.join("\n");
  ut.push("", "Per kategori:");
  for (const [k, n] of telling(r.funn, (f) => f.kategori)) ut.push(`  ${String(n).padStart(5)}  ${k}`);
  ut.push("", "Per mønster:");
  for (const [k, n] of telling(r.funn, (f) => `${f.kategori}: ${f.monster}`)) ut.push(`  ${String(n).padStart(5)}  ${k}`);
  ut.push("", "Per mappe:");
  for (const [k, n] of telling(r.funn, (f) => (f.fil.includes("/") ? `${f.fil.split("/")[0]}/` : f.fil))) ut.push(`  ${String(n).padStart(5)}  ${k}`);
  ut.push("", "Funnene per fil og linje:");
  let forrige = "";
  for (const f of r.funn) {
    if (f.fil !== forrige) {
      ut.push("", f.fil);
      forrige = f.fil;
    }
    ut.push(`  ${String(f.linje || "navn").padStart(5)}  ${f.kategori.padEnd(11)} «${f.treff}»  ${f.utdrag}`);
  }
  if (visUnntak && r.unntatt.length) {
    ut.push("", "Unntatt:");
    for (const [grunn, n] of telling(r.unntatt, (f) => f.grunn)) ut.push(`  ${String(n).padStart(5)}  ${grunn}`);
  }
  return ut.join("\n");
}

function hjelp() {
  const linjer = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1);
  const slutt = linjer.findIndex((l) => !l.startsWith("//"));
  return linjer.slice(0, slutt).map((l) => l.replace(/^\/\/ ?/, "")).join("\n");
}

function hoved(argv) {
  const v = tolk(argv);
  if (v.hjelp) {
    console.log(hjelp());
    return 0;
  }
  const rot = v.rot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const r = sok({ rot, medUsporede: v.medUsporede, privat: v.privat, stier: v.stier });
  if (v.json) console.log(JSON.stringify(r, null, 2));
  else console.log(tekstrapport(r, v.visUnntak));
  return r.funn.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = hoved(process.argv.slice(2));
  } catch (e) {
    console.error(`Feil: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 2;
  }
}
