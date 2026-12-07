#!/usr/bin/env node
/* =====================================================================
   Lovsjekk for filmene: hver lovtekst i en film slås opp med
   `node dist/cli.js lov vis <lov> <§>` (med LEIV_HJEM fra miljøet) og sammenlignes ordrett, med mellomrom normalisert.

   - Paragrafvisninger med `kilde` (`lovkort`, og `paragraf` i Lovsøk): overskriften, paragrafnummeret og hvert ledd.
     Et ledd kan være et utdrag av et ledd i loven, og «…» markerer et hull. Punktlister sjekkes punkt for punkt, også
     bokstaven eller tallet foran (a, b, c eller 1, 2, 3).
   - Treff i Lovsøk (`utdrag`): utdraget skal finnes i paragrafen. Gir ikke `lov vis` treff (for eksempel ny lov med
     samme navn, som forvaltningsloven 2025), slås paragrafen opp via `lov sok`.

   node scripts/snutt-lovsjekk.mjs [<id eller fil.json> …]    standard: alle i kurs/snutter/
        [--json]                maskinlesbart
        [--cli dist/cli.js]     Leiv-kommandoen

   Kjøres for hånd, ikke i npm test (den trenger lovdata):
     LEIV_HJEM=…/fiks3/b/lovhjem node scripts/snutt-lovsjekk.mjs
   Kode 0: ingen avvik. Kode 1: avvik. Kode 2: feil bruk, eller lovdata eller dist/cli.js mangler.
   ===================================================================== */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Stien relativt til mappen når fila ligger der under, ellers hele stien (ikke «../../../tmp/…»). */
const visSti = (f, fra = ROT) => {
  const r = path.relative(fra, f);
  return r && !r.startsWith("..") && !path.isAbsolute(r) ? r : f;
};

const HJELP = `Bruk: node scripts/snutt-lovsjekk.mjs [<id eller fil.json> …] [--json] [--cli dist/cli.js]
Uten filer sjekkes alle i kurs/snutter/. LEIV_HJEM bestemmer hvilke lovdata som brukes.
Kode 0: ingen avvik. Kode 1: avvik. Kode 2: feil bruk, eller lovdata eller dist/cli.js mangler.`;

/* ---------- Tekst ---------- */

const ANSI = /\x1b\[[0-9;]*m/g;
/** Mellomrom normalisert (også hardt mellomrom). */
export const norm = (s) => String(s ?? "").replace(/[\s  ]+/g, " ").trim();
/** «§ 14», «14», «artikkel 9», «art. 9» → «14» / «9». */
export const paragrafNokkel = (s) => norm(s).toLowerCase().replace(/^(§+|artikkel|art\.?)\s*/g, "").replace(/\s+/g, "");

/** Utdata fra `lov vis` → { tittel, overskrift, ledd: [{ tekst, punkter: [{ merke, tekst }] }], lenke }. */
export function tolkLovVis(utdata) {
  const linjer = String(utdata).replace(/\r/g, "").split("\n");
  const forste = linjer[0] ?? "";
  // «<fet>Offentleglova – offl § 14</fet> Overskrift». Uten farger: overskriften står etter paragrafnummeret.
  const m = /^\x1b\[1m(.*?)\x1b\[0m\s?(.*)$/.exec(forste) ?? /^(.*?(?:§+\s*[\w-]+|artikkel\s+[\w-]+))\s+(.*)$/i.exec(forste.replace(ANSI, ""));
  const tittel = norm(m ? m[1] : forste.replace(ANSI, ""));
  const overskrift = norm(m ? m[2] : "");
  let resten = linjer.slice(1).map((l) => l.replace(ANSI, ""));
  // Siste ikke-tomme linje er lenken til lovdata.no.
  let lenke = "";
  while (resten.length && !resten[resten.length - 1].trim()) resten.pop();
  if (resten.length && /^https?:\/\//.test(resten[resten.length - 1].trim())) lenke = resten.pop().trim();
  const blokker = resten.join("\n").split(/\n\s*\n/).map((b) => b.split("\n").filter((l) => l.trim())).filter((b) => b.length);
  const ledd = blokker.map((b) => {
    const punkter = [];
    const tekst = [];
    for (const [i, l] of b.entries()) {
      const p = i > 0 ? /^\s*([a-zæøå]|\d+)\.\s+(.*)$/i.exec(l) : null;
      if (p) punkter.push({ merke: p[1].toLowerCase(), tekst: norm(p[2]) });
      else if (punkter.length) punkter[punkter.length - 1].tekst = norm(`${punkter[punkter.length - 1].tekst} ${l}`);
      else tekst.push(l);
    }
    return { tekst: norm(tekst.join(" ")), punkter };
  });
  // Paragrafnummeret står sist i tittelen: «Offentleglova – offl § 14», «Personvernforordningen artikkel 9».
  const nr = /(§+\s*[\w-]+|artikkel\s+[\w-]+)\s*$/i.exec(tittel);
  return { tittel, lovnavn: norm(tittel.replace(nr?.[0] ?? "", "").split(" – ")[0]), paragraf: nr ? nr[1] : "", overskrift, ledd, lenke };
}

/** Hele paragrafen på én linje, slik Lovsøk viser utdrag: ledd, og punktene med bokstav («a. …»). */
export function flatTekst(lov) {
  return norm(lov.ledd.map((l) => [l.tekst, ...l.punkter.map((p) => `${p.merke}. ${p.tekst}`)].join(" ")).join(" "));
}

/** Finnes alle bitene (skilt med «…») i rekkefølge i teksten? */
export function finnesMedHull(utdrag, tekst) {
  const deler = norm(utdrag).split("…").map((d) => norm(d)).filter(Boolean);
  if (!deler.length) return false;
  let fra = 0;
  for (const d of deler) {
    const i = tekst.indexOf(d, fra);
    if (i < 0) return false;
    fra = i + d.length;
  }
  return true;
}

/** Ordvis forskjell: «Lovdata: … [-gammelt-] …» og «Filmen: … {+nytt+} …», med litt sammenheng rundt. */
export function orddiff(fasit, film, sammenheng = 5) {
  const a = norm(fasit).split(" ");
  const b = norm(film).split(" ");
  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ops.push({ t: "=", a: a[i++], b: b[j++] });
    } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) ops.push({ t: "+", b: b[j++] });
    else ops.push({ t: "-", a: a[i++] });
  }
  const viktig = ops.map((o, k) => o.t !== "=" || ops.slice(Math.max(0, k - sammenheng), k + sammenheng + 1).some((x) => x.t !== "="));
  const lag = (side) => {
    const ut = [];
    let hoppet = false;
    ops.forEach((o, k) => {
      if (!viktig[k]) {
        if (!hoppet) ut.push("…");
        hoppet = true;
        return;
      }
      hoppet = false;
      if (o.t === "=") ut.push(o.a);
      else if (o.t === "-" && side === "a") ut.push(`[-${o.a}-]`);
      else if (o.t === "+" && side === "b") ut.push(`{+${o.b}+}`);
    });
    return ut.join(" ").replace(/\] \[-/g, " ").replace(/\+\} \{\+/g, " ");
  };
  return { lovdata: lag("a"), film: lag("b") };
}

/** Hvor like to tekster er (andel felles ord), for å finne leddet en avvikende tekst skulle vært. */
function likhet(x, y) {
  const a = new Set(norm(x).toLowerCase().split(" "));
  const b = norm(y).toLowerCase().split(" ");
  if (!b.length) return 0;
  return b.filter((o) => a.has(o)).length / Math.max(a.size, b.length);
}

const BOKSTAVER = "abcdefghijklmnopqrstuvwxyzæøå";
const merkeFor = (nummerering, j) => (nummerering === "1" ? String(j + 1) : BOKSTAVER[j] ?? "?");

/* ---------- Henvisningene i en film ---------- */

/** Alle paragrafvisninger (med `ledd`) og Lovsøk-treff (med `utdrag`), med stien i JSON-en. */
export function finnHenvisninger(snutt) {
  const ut = [];
  const gaa = (x, sti) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach((y, i) => gaa(y, `${sti}[${i}]`));
    if (Array.isArray(x.ledd) && typeof x.paragraf === "string") ut.push({ art: x.type === "lovkort" ? "lovkort" : "paragraf", sti, v: x });
    else if (typeof x.utdrag === "string" && typeof x.paragraf === "string" && typeof x.lov === "string") ut.push({ art: "treff", sti, v: x });
    for (const [k, y] of Object.entries(x)) if (y && typeof y === "object") gaa(y, sti ? `${sti}.${k}` : k);
  };
  gaa(snutt, "");
  return ut;
}

const ORDENSTALL = ["første", "andre", "tredje", "fjerde", "femte", "sjette", "sjuende", "åttende", "niende", "tiende", "ellevte", "tolvte"];
const ordenstall = (n) => ORDENSTALL[n - 1] ?? `${n}.`;

/** Sammenligner en paragrafvisning med lovteksten. Gir { avvik: string[], merknader: string[] }. */
export function sjekkParagraf(v, lov) {
  const avvik = [];
  const merknader = [];
  if (paragrafNokkel(v.paragraf) !== paragrafNokkel(lov.paragraf)) avvik.push(`Paragrafen er «${v.paragraf}», men Lovdata viser ${lov.paragraf}.`);
  if (v.overskrift !== undefined && norm(v.overskrift) !== lov.overskrift) {
    const d = orddiff(lov.overskrift, v.overskrift);
    avvik.push(`Overskriften avviker.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
  }
  if (v.lov && lov.lovnavn && norm(v.lov).toLowerCase() !== lov.lovnavn.toLowerCase()) merknader.push(`Lovnavnet er «${v.lov}», Lovdata kaller den «${lov.lovnavn}».`);
  let utdrag = 0;
  // T31: med leddnr er ledd[i] i filmen ledd nr. leddnr + i i loven, og sammenlignes bare med det.
  const fast = Number.isInteger(v.leddnr) && v.leddnr >= 1;
  (v.ledd ?? []).forEach((l, i) => {
    const nr = fast ? v.leddnr + i : i + 1;
    if (fast) {
      const lovLedd = lov.ledd[v.leddnr - 1 + i];
      if (!lovLedd) {
        avvik.push(`leddnr ${v.leddnr}: loven har bare ${lov.ledd.length} ledd, så ledd ${nr} finnes ikke.`);
        return;
      }
      const hele = norm([lovLedd.tekst, ...lovLedd.punkter.map((p) => `${p.merke}. ${p.tekst}`)].join(" "));
      if (typeof l === "string") {
        const s = norm(l);
        if (s === lovLedd.tekst || s === hele) return;
        if (finnesMedHull(s, lovLedd.tekst) || finnesMedHull(s, hele)) {
          utdrag++;
          return;
        }
        const d = orddiff(lovLedd.tekst || hele, s);
        avvik.push(`Ledd ${nr} (leddnr) stemmer ikke med ${ordenstall(nr)} ledd i loven.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
      } else if (l && Array.isArray(l.punkter)) {
        l.punkter.forEach((p, j) => {
          const s = norm(p);
          const treff = lovLedd.punkter.find((x) => x.tekst === s) ?? lovLedd.punkter.find((x) => finnesMedHull(s, x.tekst));
          if (!treff) {
            const naermest = lovLedd.punkter.map((x) => x.tekst).sort((a, b) => likhet(b, s) - likhet(a, s))[0] ?? "";
            const d = orddiff(naermest, s);
            avvik.push(`Punkt ${merkeFor(l.nummerering, j)} finnes ikke i ${ordenstall(nr)} ledd i loven.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
            return;
          }
          if (treff.tekst !== s) utdrag++;
          const vist = merkeFor(l.nummerering, j);
          if (l.nummerering && treff.merke !== vist) avvik.push(`Punktet «${s.slice(0, 50)}${s.length > 50 ? " …" : ""}» vises som ${vist}, men er ${treff.merke} i loven.`);
        });
      }
      return;
    }
    if (typeof l === "string") {
      const s = norm(l);
      if (lov.ledd.some((x) => x.tekst === s)) return;
      const iLedd = lov.ledd.find((x) => finnesMedHull(s, x.tekst));
      if (iLedd) {
        utdrag++;
        return;
      }
      // Et ledd med punkter kan være skrevet som ett avsnitt i filmen.
      if (finnesMedHull(s, flatTekst(lov))) {
        utdrag++;
        return;
      }
      const naermest = lov.ledd.map((x) => x.tekst).sort((a, b) => likhet(b, s) - likhet(a, s))[0] ?? "";
      const d = orddiff(naermest, s);
      avvik.push(`Ledd ${nr} finnes ikke ordrett i loven.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
    } else if (l && Array.isArray(l.punkter)) {
      const alle = lov.ledd.flatMap((x) => x.punkter);
      l.punkter.forEach((p, j) => {
        const s = norm(p);
        const treff = alle.find((x) => x.tekst === s) ?? alle.find((x) => finnesMedHull(s, x.tekst));
        if (!treff) {
          const naermest = alle.map((x) => x.tekst).sort((a, b) => likhet(b, s) - likhet(a, s))[0] ?? "";
          const d = orddiff(naermest, s);
          avvik.push(`Punkt ${merkeFor(l.nummerering, j)} i ledd ${nr} finnes ikke ordrett i loven.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
          return;
        }
        if (treff.tekst !== s) utdrag++;
        const vist = merkeFor(l.nummerering, j);
        if (l.nummerering && treff.merke !== vist) avvik.push(`Punktet «${s.slice(0, 50)}${s.length > 50 ? " …" : ""}» vises som ${vist}, men er ${treff.merke} i loven.`);
      });
    }
  });
  for (const u of v.uthev ?? []) {
    if (!u.tekst) continue;
    const l = v.ledd?.[u.ledd];
    const tekst = typeof l === "string" ? l : Array.isArray(l?.punkter) ? l.punkter.join(" ") : "";
    if (!norm(tekst).includes(norm(u.tekst))) merknader.push(`Uthevingen «${u.tekst}» står ikke i ledd ${u.ledd + 1} slik filmen viser det.`);
  }
  if (utdrag) merknader.push(`${utdrag} ${utdrag === 1 ? "ledd eller punkt er et utdrag" : "ledd eller punkter er utdrag"} av loven.`);
  return { avvik, merknader };
}

/** Sammenligner et treff i Lovsøk med lovteksten. */
export function sjekkTreff(v, lov) {
  const avvik = [];
  if (!finnesMedHull(v.utdrag.replace(/^\s*…\s*|\s*…\s*$/g, ""), flatTekst(lov))) avvik.push("Utdraget finnes ikke i paragrafen.");
  if (v.overskrift !== undefined && norm(v.overskrift) !== lov.overskrift) {
    const d = orddiff(lov.overskrift, v.overskrift);
    avvik.push(`Overskriften avviker.\n      Lovdata: ${d.lovdata}\n      Filmen:  ${d.film}`);
  }
  if (paragrafNokkel(v.paragraf) !== paragrafNokkel(lov.paragraf)) avvik.push(`Paragrafen er «${v.paragraf}», men Lovdata viser ${lov.paragraf}.`);
  return { avvik, merknader: [] };
}

/* ---------- Leiv-kommandoen ---------- */

function lagOppslag(cli) {
  const buffer = new Map();
  const kjor = (args) => {
    const r = spawnSync(process.execPath, [cli, "lov", ...args], { encoding: "utf8", env: { ...process.env, FORCE_COLOR: "1" }, timeout: 120000 });
    return { kode: r.status ?? 1, ut: r.stdout ?? "", feil: (r.stderr ?? "").trim() };
  };
  const vis = (lov, paragraf) => {
    const k = `${lov}|${paragraf}`;
    if (!buffer.has(k)) {
      const r = kjor(["vis", lov, paragraf]);
      buffer.set(k, r.kode === 0 ? { lov: tolkLovVis(r.ut) } : { feil: r.feil || r.ut.trim() || `lov vis ga kode ${r.kode}` });
    }
    return buffer.get(k);
  };
  /** Treffene fra `lov sok`: tittel, utdrag og lovnøkkelen fra lenken («lov/2025-06-20-81»). */
  const sok = (tekst) => {
    const r = kjor(["sok", tekst]);
    if (r.kode !== 0) return [];
    const ut = [];
    for (const blokk of r.ut.split(/\n\s*\n/)) {
      const l = blokk.split("\n").filter(Boolean);
      const lenke = l.find((x) => /lovdata\.no\//.test(x))?.replace(ANSI, "").trim() ?? "";
      const m = /lovdata\.no\/(.+?)\/(§[^/\s]+|gdpr\/a\d+|[^/\s]+)$/.exec(lenke);
      if (!m) continue;
      ut.push({ tittel: norm(l[0].replace(ANSI, "")), lovnokkel: m[1], paragraf: m[2].replace(/^§/, "").replace(/^gdpr\/a/, "artikkel ") });
    }
    return ut;
  };
  return { vis, sok };
}

/** Lovdata mangler, eller kommandoen virker ikke: da kan ingenting sjekkes (kode 2). */
const MANGLER = /ikke lastet ned|lovdata mangler|lov oppdater/i;

function sjekkFilm(fil, oppslag) {
  const snutt = JSON.parse(fs.readFileSync(fil, "utf8"));
  const resultater = [];
  for (const h of finnHenvisninger(snutt)) {
    const v = h.v;
    if (h.art !== "treff") {
      const navn = v.kilde ? `${v.kilde.lov} § ${v.kilde.paragraf}` : `${v.lov} § ${v.paragraf}`;
      if (!v.kilde?.lov || !v.kilde?.paragraf) {
        resultater.push({ ...h, navn, avvik: ["Mangler `kilde` med lov og paragraf (slik `lov vis` tar dem)."], merknader: [] });
        continue;
      }
      const r = oppslag.vis(v.kilde.lov, v.kilde.paragraf);
      if (r.feil) {
        if (MANGLER.test(r.feil)) throw Object.assign(new Error(r.feil), { kode: 2 });
        resultater.push({ ...h, navn, avvik: [`lov vis fant ikke paragrafen: ${r.feil.split("\n")[0]}`], merknader: [] });
        continue;
      }
      resultater.push({ ...h, navn, lenke: r.lov.lenke, ...sjekkParagraf(v, r.lov) });
    } else {
      const navn = `${v.lov}${v.aar ? ` (${v.aar})` : ""} § ${v.paragraf}`;
      const aarPasser = (lenke) => !v.aar || new RegExp(`/lov/${v.aar}-`).test(lenke ?? "");
      let r = oppslag.vis(v.lov, v.paragraf);
      if (r.feil && MANGLER.test(r.feil)) throw Object.assign(new Error(r.feil), { kode: 2 });
      let svar = r.lov && aarPasser(r.lov.lenke) ? sjekkTreff(v, r.lov) : null;
      // Ikke treff under navnet (to lover med samme navn, eller et annet navn i Lovdata): finn paragrafen via søket.
      if (!svar || svar.avvik.length) {
        // Søk på overskriften først, så på ord fra utdraget (uten leddnummer som «(1)»).
        const ord = norm(v.utdrag.replace(/…/g, " ").replace(/\(\d+\)/g, " ")).split(" ");
        const sporringer = [v.overskrift, ord.slice(0, 8).join(" "), ord.slice(8, 16).join(" ")].filter((x) => x && x.trim().length > 8);
        const sett = new Set();
        const kandidater = sporringer.flatMap((q) => oppslag.sok(q)).filter((t) => !sett.has(`${t.lovnokkel}|${t.paragraf}`) && sett.add(`${t.lovnokkel}|${t.paragraf}`));
        for (const t of kandidater) {
          if (paragrafNokkel(t.paragraf) !== paragrafNokkel(v.paragraf) || !aarPasser(`/${t.lovnokkel}/`)) continue;
          const r2 = oppslag.vis(t.lovnokkel, v.paragraf);
          if (!r2.lov) continue;
          const s2 = sjekkTreff(v, r2.lov);
          if (!svar || s2.avvik.length < svar.avvik.length) {
            svar = s2;
            r = r2;
          }
          if (!s2.avvik.length) break;
        }
      }
      if (!svar) svar = { avvik: [`Fant ikke paragrafen${r.feil ? `: ${r.feil.split("\n")[0]}` : v.aar ? ` i loven fra ${v.aar}` : ""}.`], merknader: [] };
      resultater.push({ ...h, navn, lenke: r.lov?.lenke, ...svar });
    }
  }
  return { fil, id: snutt.id, resultater };
}

/* ---------- Hovedløkka ---------- */

function finnFil(navn) {
  if (navn.endsWith(".json") || navn.includes("/") || navn.includes(path.sep)) return path.resolve(navn);
  for (const mappe of ["kurs/snutter", "test/fixtures/snutter"]) {
    const f = path.join(ROT, mappe, `${navn}.json`);
    if (fs.existsSync(f)) return f;
  }
  return path.join(ROT, "kurs/snutter", `${navn}.json`);
}

function main() {
  const argv = process.argv.slice(2);
  let json = false;
  let cli = path.join(ROT, "dist", "cli.js");
  const navn = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--cli") cli = path.resolve(argv[++i] ?? "");
    else if (a === "--hjelp" || a === "-h") {
      console.log(HJELP);
      return 0;
    } else if (a.startsWith("--")) {
      console.error(`Ukjent valg ${a}.\n${HJELP}`);
      return 2;
    } else navn.push(a);
  }
  if (!fs.existsSync(cli)) {
    console.error(`Fant ikke ${visSti(cli, process.cwd())}. Kjør npm run bygg:server først.`);
    return 2;
  }
  let filer = navn.map(finnFil);
  if (!filer.length) {
    const mappe = path.join(ROT, "kurs", "snutter");
    filer = fs.existsSync(mappe) ? fs.readdirSync(mappe).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(mappe, f)) : [];
    if (!filer.length) {
      console.error("Fant ingen filmer i kurs/snutter/.");
      return 2;
    }
  }
  const finnesIkke = filer.filter((f) => !fs.existsSync(f));
  if (finnesIkke.length) {
    console.error(`Fant ikke ${finnesIkke.map((f) => visSti(f)).join(", ")}.`);
    return 2;
  }
  if (!json) console.log(`Lovdata fra ${process.env.LEIV_HJEM ? `LEIV_HJEM=${process.env.LEIV_HJEM}` : "~/.leiv (LEIV_HJEM er ikke satt)"}\n`);

  const oppslag = lagOppslag(cli);
  const filmer = [];
  try {
    for (const f of filer) filmer.push(sjekkFilm(f, oppslag));
  } catch (e) {
    console.error(e.kode === 2 ? `${e.message.split("\n")[0]}\nSett LEIV_HJEM til en mappe med lovdata (se CLAUDE.md), eller kjør «leiv lov oppdater».` : e.message);
    return 2;
  }

  const alle = filmer.flatMap((f) => f.resultater);
  const avvik = alle.filter((r) => r.avvik.length).length;
  if (json) {
    console.log(JSON.stringify({ filmer: filmer.map((f) => ({ fil: visSti(f.fil), id: f.id, resultater: f.resultater.map(({ v, ...r }) => r) })), henvisninger: alle.length, avvik }, null, 2));
    return avvik ? 1 : 0;
  }
  for (const f of filmer) {
    if (!f.resultater.length) continue;
    console.log(visSti(f.fil));
    for (const r of f.resultater) {
      const hva = r.art === "treff" ? "treff i Lovsøk" : r.art === "lovkort" ? "lovkort" : "paragraf i Lovsøk";
      console.log(`  ${r.avvik.length ? "✗" : "✓"} ${r.navn} (${hva}, ${r.sti})`);
      for (const a of r.avvik) console.log(`    ${a}`);
      for (const m of r.merknader) console.log(`    · ${m}`);
    }
  }
  const utenLov = filmer.filter((f) => !f.resultater.length).length;
  console.log(
    `\n${alle.length} ${alle.length === 1 ? "henvisning" : "henvisninger"} i ${filmer.length - utenLov} ${filmer.length - utenLov === 1 ? "film" : "filmer"}` +
      `${utenLov ? ` (${utenLov} uten lovtekst)` : ""}: ${alle.length - avvik} uten avvik, ${avvik} med avvik.`,
  );
  return avvik ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
