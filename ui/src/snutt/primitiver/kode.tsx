/** @jsxRuntime automatic */
/* =====================================================================
   Koding: kodeeditor og terminal. Terminalen er en illustrasjon av hva en kommando gjør, og står alltid
   utenfor Leiv-vinduet (Leiv viser ingen terminal).

   Ankere:
   - kodeeditor: fane, linje:N (linjenummer fra 1, som i editoren), linjer:A-B (områdene i `uthev`)
   - terminal: linje:N (N fra 1: linje nr. N i `linjer`, som ankerne med synlige nummer)
   Animasjoner: koden skrives tegn for tegn med markør (40 tegn/s, linjeskift 0,15 s, innrykk med en gang).
   Diff: nye linjer vokser inn med --ok-bg og «+» i margen, fjernede får --feil-bg og gjennomstreking og faller sammen
   (0,3 s). Uthevede linjer får --marine-50 og en 3 sp strek i --marine-500. Terminalen skriver kommandoer (30 tegn/s),
   utdata kommer linje for linje (0,04 s), ok/feil får hake/kryss og markøren blinker.
   Fargelegging uten nye farger: nøkkelord --lov, strenger --ok, tall --varsel, kommentarer --dempet i kursiv,
   funksjonsnavn --marine-600. Linjehøyden er fast (36 sp), så tegn() leser aldri layout.
   ===================================================================== */

import { IkonHake, IkonKryss } from "../../komponenter/Ikoner";
import type { Kodeeditor, Sek, Terminal } from "../format";
import { plassBoks } from "../regler";
import { registrer, type Primitiv } from "../primitiv";
import { settKlasse, settStil, settTekst } from "../stil";
import { clamp, hash01, kurve, markorSynlig, seg } from "../tid";
import { type N, skrevetTekst, tall } from "./dokument";

export const LINJE = 36;
const FANE = 60;

/* ---------- Fargelegging ---------- */
type Sprak = Kodeeditor["sprak"];
export type Tokenart = "nokkel" | "streng" | "tall" | "kommentar" | "funksjon" | "";
export interface Token {
  tekst: string;
  art: Tokenart;
}

const NOKKELORD: Partial<Record<Sprak, string[]>> = {
  python: "def class return if elif else for while in import from as with try except finally raise not and or is None True False lambda pass break continue yield global async await".split(" "),
  r: "function if else for while in return library require TRUE FALSE NULL NA next break".split(" "),
  typescript: "const let var function return if else for while of in import from export default class new type interface async await true false null undefined extends implements".split(" "),
  javascript: "const let var function return if else for while of in import from export default class new async await true false null undefined".split(" "),
  bash: "if then else fi for do done in echo cd export while case esac function return".split(" "),
  sql: "select from where group by order as join left right inner on and or not count avg sum min max insert into values update set delete limit having distinct".split(" "),
  json: "true false null".split(" "),
};
const KOMMENTAR: Partial<Record<Sprak, string>> = { python: "#", r: "#", bash: "#", typescript: "//", javascript: "//", sql: "--" };

/** Én linje kode → tokener. Enkel og forutsigbar (ingen flerlinjers strenger). */
export function fargelegg(linje: string, sprak: Sprak): Token[] {
  if (sprak === "markdown") return [{ tekst: linje, art: /^\s*#/.test(linje) ? "nokkel" : "" }];
  if (sprak === "csv") return linje.split(/([;,])/).map((d) => ({ tekst: d, art: /^\s*-?\d+([.,]\d+)?\s*$/.test(d) ? "tall" : "" }));
  const ord = new Set((NOKKELORD[sprak] ?? []).map((o) => (sprak === "sql" ? o.toLowerCase() : o)));
  const kom = KOMMENTAR[sprak];
  const ut: Token[] = [];
  const re = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|#.*$|\/\/.*$|--.*$|\b\d+(?:\.\d+)?\b|[A-Za-z_æøåÆØÅ][\wæøåÆØÅ]*|\s+|.)/g;
  const deler = linje.match(re) ?? [];
  for (let i = 0; i < deler.length; i++) {
    const d = deler[i];
    let art: Tokenart = "";
    if (kom && d.startsWith(kom) && (kom !== "#" || sprak !== "json")) art = "kommentar";
    else if ((d.startsWith("#") || d.startsWith("//") || d.startsWith("--")) && d.length > 1) {
      // Ikke en kommentar i dette språket: del opp igjen.
      ut.push({ tekst: d[0], art: "" });
      ut.push(...fargelegg(d.slice(1), sprak));
      continue;
    } else if (d.startsWith('"') || d.startsWith("'")) art = "streng";
    else if (/^\d/.test(d)) art = "tall";
    else if (/^[A-Za-z_æøåÆØÅ]/.test(d)) {
      const n = sprak === "sql" ? d.toLowerCase() : d;
      if (ord.has(n)) art = "nokkel";
      else if (deler[i + 1] === "(") art = "funksjon";
      else if (sprak === "python" && /^[fbr]$/i.test(d) && /^["']/.test(deler[i + 1] ?? "")) art = "streng";
    }
    const forrige = ut[ut.length - 1];
    if (forrige && forrige.art === art && art !== "funksjon") forrige.tekst += d;
    else ut.push({ tekst: d, art });
  }
  return ut;
}

/** Skrivetidene for kode: 1/fart per tegn (±25 %), +0,15 s ved linjeskift, innrykket kommer med en gang. */
export function kodetider(kode: string, fart = 40, fro = 0): number[] {
  const tegn = Array.from(kode);
  const ut: number[] = [];
  let t = 0;
  let innrykk = false;
  for (let i = 0; i < tegn.length; i++) {
    if (i > 0) {
      if (tegn[i - 1] === "\n") {
        t += 0.15;
        innrykk = true;
      }
      if (innrykk && (tegn[i] === " " || tegn[i] === "\t")) {
        ut.push(t);
        continue;
      }
      innrykk = false;
      if (tegn[i] !== "\n") t += (1 / fart) * (1 + 0.25 * (2 * hash01(fro + i * 131) - 1));
    }
    ut.push(t);
  }
  return ut;
}

/* =====================================================================
   kodeeditor
   ===================================================================== */

const kodeeditor: Primitiv<Kodeeditor> = {
  type: "kodeeditor",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const linjer = e.kode.replace(/\r/g, "").split("\n");
    const n = linjer.length;
    const diff = new Map((e.diff?.linjer ?? []).map((d) => [d.nr, d.type]));
    for (const d of e.diff?.linjer ?? []) if (d.nr < 1 || d.nr > n) k.meld(`diff: linje ${d.nr} finnes ikke (koden har ${n} linjer).`);
    for (const u of e.uthev ?? []) if (u.linjer[0] < 1 || u.linjer[1] > n || u.linjer[1] < u.linjer[0]) k.meld(`uthev: linjene ${u.linjer[0]}–${u.linjer[1]} finnes ikke (koden har ${n} linjer).`);
    // Linjenummer før og etter diff.
    const forNr: (number | null)[] = [];
    const etterNr: (number | null)[] = [];
    let f = 0;
    let g = 0;
    linjer.forEach((_, i) => {
      const d = diff.get(i + 1);
      forNr.push(d === "ny" ? null : ++f);
      etterNr.push(d === "fjernet" ? null : ++g);
    });
    // Tokener med tegnposisjon i hele koden (for skriving).
    const fraLinje = Math.max(1, e.skriv?.fraLinje ?? 1);
    const startTegn = Array.from(linjer.slice(0, fraLinje - 1).join("\n") + (fraLinje > 1 ? "\n" : "")).length;
    const skrives = Array.from(e.kode.replace(/\r/g, "")).slice(startTegn).join("");
    const tider = e.skriv ? kodetider(skrives, e.skriv.fart ?? 40, k.fro) : [];
    const tokener: { el: N; tekst: string; pos: number }[] = [];
    const linjeEl: N[] = [];
    const nrEl: N[] = [];
    const markorer: N[] = [];
    const linjestart: number[] = [];
    let pos = 0;
    const harDiff = !!e.diff && e.diff.linjer.length > 0;
    const kropp = linjer.map((l, i) => {
      linjestart[i] = pos;
      const tok = fargelegg(l, e.sprak);
      const d = diff.get(i + 1);
      const noder = tok.map((x, j) => {
        const rad = { el: null as N, tekst: x.tekst, pos };
        tokener.push(rad);
        pos += Array.from(x.tekst).length;
        return (
          <span key={j} className={x.art ? `sn-k-${x.art}` : undefined} ref={(el) => void (rad.el = el)}>
            {x.tekst}
          </span>
        );
      });
      pos += 1; // linjeskiftet
      return (
        <div key={i} className={`sn-kode-linje${d ? ` ${d}` : ""}`} {...a(`linje:${i + 1}`, (el) => (linjeEl[i] = el))}>
          <span className="sn-kode-nr" ref={(el) => void (nrEl[i] = el)}>
            {forNr[i] ?? ""}
          </span>
          {harDiff && <span className="sn-kode-merke">{d === "ny" ? "+" : d === "fjernet" ? "−" : ""}</span>}
          <span className="sn-kode-tekst" data-sn-flyt="">
            {noder}
            <span className="sn-kode-markor" ref={(el) => void (markorer[i] = el)} style={{ display: "none" }} />
          </span>
        </div>
      );
    });
    const uthev = (e.uthev ?? []).map((u) => ({ u, el: null as N }));
    const [, , , boksH] = plassBoks(e.plass ?? "midt");
    const synligH = Math.max(LINJE * 3, boksH - FANE - 32);
    const rulleplan = [...(e.rull ?? [])].sort((x, y) => x.t - y.t);
    let rulle: N = null;
    const siffer = String(n).length;
    return {
      node: (
        <div className={`sn-kode${harDiff ? " diff" : ""}`} style={{ ["--nr" as string]: `${siffer * 13 + 30}px` }}>
          <div className="sn-kode-faner">
            <span className="sn-kode-fane" {...a("fane")}>
              <i className={`sn-kode-prikk ${e.sprak}`} />
              <span className="sn-linje">{e.filnavn}</span>
            </span>
          </div>
          <div className="sn-kode-flate">
            <div className="sn-kode-rulle" ref={(el) => void (rulle = el)}>
              {uthev.map((x, i) => (
                <span key={`u${i}`} className="sn-kode-uthev" {...a(`linjer:${x.u.linjer[0]}-${x.u.linjer[1]}`, (el) => (x.el = el))} />
              ))}
              {kropp}
            </div>
          </div>
        </div>
      ),
      tegn(lokalT) {
        const t = lokalT;
        // Høyden på hver linje nå (diff), og linjenummeret.
        const hoyder = linjer.map((_, i) => {
          const d = diff.get(i + 1);
          if (!harDiff || !d) return 1;
          if (d === "ny") return t < e.diff!.t ? 0 : kurve("ut", seg(t, e.diff!.t, e.diff!.t + 0.3));
          return 1 - kurve("cubic", seg(t, e.diff!.t + 0.7, e.diff!.t + 1.0));
        });
        linjer.forEach((_, i) => {
          const el = linjeEl[i];
          const h = hoyder[i];
          settStil(el, "display", h <= 0.001 ? "none" : "");
          settStil(el, "height", h >= 0.999 ? "" : `${(LINJE * h).toFixed(1)}px`);
          const d = diff.get(i + 1);
          const vist = harDiff && t >= e.diff!.t;
          settKlasse(el, "vist", vist);
          if (d === "fjernet") settStil(el, "--sn-p", vist ? kurve("ut", seg(t, e.diff!.t, e.diff!.t + 0.25)).toFixed(3) : "0");
          if (d === "ny") settStil(el, "opacity", vist ? tall(seg(t, e.diff!.t + 0.1, e.diff!.t + 0.35)) : "0");
          settTekst(nrEl[i], String((vist ? etterNr[i] : forNr[i]) ?? ""));
        });
        // Skriving.
        if (e.skriv) {
          const t0 = e.skriv.t;
          let nTegn = 0;
          if (t >= t0) {
            let lo = 0;
            let hi = tider.length;
            while (lo < hi) {
              const m = (lo + hi) >> 1;
              if (tider[m] <= t - t0) lo = m + 1;
              else hi = m;
            }
            nTegn = lo;
          }
          const grense = startTegn + nTegn;
          for (const x of tokener) settTekst(x.el, Array.from(x.tekst).slice(0, Math.max(0, grense - x.pos)).join(""));
          // Linjene som ikke er nådd ennå, står ikke.
          let aktiv = -1;
          linjer.forEach((_, i) => {
            const nadd = linjestart[i] <= grense && (i < fraLinje - 1 || t >= t0);
            if (!nadd) settStil(linjeEl[i], "display", "none");
            if (nadd) aktiv = i;
          });
          const ferdig = nTegn >= tider.length;
          const siste = t0 + (tider[Math.max(0, nTegn - 1)] ?? 0);
          const vis = t >= t0 && (!ferdig || (t - siste < 1.5 && markorSynlig(t - siste)));
          markorer.forEach((m, i) => settStil(m, "display", vis && i === aktiv ? "" : "none"));
        }
        // Utheving: overlegg over linjene A–B (posisjon fra høydene nå).
        const yFor = (nr: number) => hoyder.slice(0, nr - 1).reduce((s, h) => s + h * LINJE, 0);
        for (const x of uthev) {
          const [a1, b1] = x.u.linjer;
          const inn = seg(t, x.u.t, x.u.t + 0.3);
          const ut = x.u.til !== undefined ? seg(t, x.u.til, x.u.til + 0.3) : 0;
          const v = Math.min(kurve("ut", inn), 1 - ut);
          settStil(x.el, "opacity", tall(v));
          settStil(x.el, "transform", `translateY(${yFor(a1).toFixed(1)}px)`);
          settStil(x.el, "height", `${Math.max(LINJE, yFor(b1 + 1) - yFor(a1)).toFixed(1)}px`);
        }
        // Rulling.
        let y = 0;
        let fra = 0;
        const total = hoyder.reduce((s, h) => s + h * LINJE, 0);
        for (const r of rulleplan) {
          if (t < r.t) break;
          const mal = clamp(yFor(r.tilLinje), 0, Math.max(0, total - synligH));
          const p = kurve("cubic", seg(t, r.t, Math.max(r.t + 0.2, r.til)));
          y = fra + (mal - fra) * p;
          fra = p >= 1 ? mal : y;
        }
        settStil(rulle, "transform", y > 0.5 ? `translateY(${(-y).toFixed(1)}px)` : "none");
      },
    };
  },
  tekster: () => [],
};

/* =====================================================================
   terminal
   ===================================================================== */

const terminal: Primitiv<Terminal> = {
  type: "terminal",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const linjer = [...e.linjer];
    for (let i = 1; i < linjer.length; i++) if (linjer[i].t < linjer[i - 1].t) k.meld(`Linje ${i} i terminalen kommer før linjen foran (${linjer[i].t} s < ${linjer[i - 1].t} s).`);
    const rader: N[] = [];
    const tekster: N[] = [];
    const delrader: N[][] = [];
    let markor: N = null;
    let markorRad: N = null;
    return {
      node: (
        <div className="sn-term">
          <div className="sn-term-topp">
            <span className="sn-term-prikker">
              <i />
              <i />
              <i />
            </span>
            <span className="sn-term-tittel sn-linje">{e.tittel ?? "Terminal"}</span>
          </div>
          <div className="sn-term-flate">
            <div className="sn-term-indre">
              {linjer.map((l, i) => (
                <div key={i} className={`sn-term-linje ${l.type}`} {...a(`linje:${i + 1}`, (el) => (rader[i] = el))}>
                  {l.type === "kommando" && <span className="sn-term-ledetekst">$</span>}
                  {l.type === "ok" && <IkonHake str={26} className="sn-term-ikon" />}
                  {l.type === "feil" && <IkonKryss str={26} className="sn-term-ikon" />}
                  {l.type === "kommando" ? (
                    <span className="sn-term-tekst" ref={(el) => void (tekster[i] = el)} />
                  ) : (
                    <span className="sn-term-tekst">
                      {l.tekst.split("\n").map((d, j) => (
                        <span key={j} className="sn-term-del" ref={(el) => void ((delrader[i] ??= [])[j] = el)}>
                          {d}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              ))}
              <div className="sn-term-linje kommando sn-term-tom" ref={(el) => void (markorRad = el)}>
                <span className="sn-term-ledetekst">$</span>
                <span className="sn-term-markor" ref={(el) => void (markor = el)} />
              </div>
            </div>
          </div>
        </div>
      ),
      tegn(lokalT: Sek) {
        const t = lokalT;
        let skriver = -1;
        let sisteTast = -Infinity;
        let sisteSynlige = -1;
        linjer.forEach((l, i) => {
          const synlig = t >= l.t;
          settStil(rader[i], "display", synlig ? "" : "none");
          if (!synlig) return;
          sisteSynlige = i;
          if (l.type === "kommando") {
            const s = skrevetTekst(l.tekst, t, l.t, l.fart ?? 30, k.fro + i * 17);
            settTekst(tekster[i], s.tekst);
            if (!s.ferdig) skriver = i;
            sisteTast = t - s.siden;
          } else {
            (delrader[i] ?? []).forEach((el, j) => settStil(el, "display", t >= l.t + j * 0.04 ? "" : "none"));
          }
        });
        // Markøren: i kommandoen som skrives, ellers på en ny tom linje etter siste utdata.
        const sisteErKommando = sisteSynlige >= 0 && linjer[sisteSynlige].type === "kommando";
        const tomLinje = skriver < 0 && !sisteErKommando;
        settStil(markorRad, "display", tomLinje ? "" : "none");
        rader.forEach((el, i) => settKlasse(el, "markor", i === sisteSynlige && sisteErKommando));
        const blink = skriver >= 0 || markorSynlig(t - Math.max(sisteTast, sisteSynlige >= 0 ? linjer[sisteSynlige].t : 0));
        settStil(markor, "opacity", blink ? "1" : "0");
        rader.forEach((el) => settStil(el, "--sn-markor", blink ? "1" : "0"));
      },
    };
  },
  tekster: () => [],
};

registrer(kodeeditor, terminal);
