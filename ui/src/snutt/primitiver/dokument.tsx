/** @jsxRuntime automatic */
/* =====================================================================
   Dokumenter: dokument, artikkel og tabell, og hjelperne de andre dokumentprimitivene deler
   (e-post, appvindu): blokker, markeringer, retting, ord-for-ord-skriving og filtypeflisen.

   Ankere:
   - dokument: side, tittel, blokk:N, merk:<id>, kommentar:N. blokk:N er indeksen i `blokker` (fra 0), men med
     avsnittsnummer er den ¶N (fra 1), og blokker uten ¶ har ikke blokk-anker.
   - artikkel: side, tittel, blokk:N, merk:<id>
   - tabell: rad:N (N fra 0, uten overskriftsraden), kolonne:N, celle:R:K

   Størrelser i sp: brødtekst 26, overskrift i dokumentet 30, tittel 40, tabell i dokument 22, tabell alene 26.
   Tider i tegn() er scenetid. Ingen layoutlesing, unntatt `rull` i dokumentet (offsetTop til blokken, se rullTil()).
   ===================================================================== */

import type { ReactNode } from "react";
import { IkonHake, IkonLas, IkonSamtale } from "../../komponenter/Ikoner";
import type { Artikkel, Dokblokk, Dokument, Markering, Sek, Tabell } from "../format";
import { registrer, type Byggekontekst, type Primitiv } from "../primitiv";
import { settKlasse, settStil, settTekst } from "../stil";
import { clamp, hash01, kurve, markorSynlig, ordtider, seg, skrivetider, tegnSkrevet } from "../tid";
import { filtype } from "./leiv/felles";

export type N = HTMLElement | SVGElement | null;
export type AnkerFn = Byggekontekst["ankerProps"];

/* =====================================================================
   Små hjelpere
   ===================================================================== */

/** Opasitet med cache-vennlig avrunding. */
export const tall = (x: number, d = 4) => (x >= 0.9999 ? "1" : x <= 0.0001 ? "0" : x.toFixed(d));

/** Ton inn fra `t0` over `d` sekunder (0 før). */
export function tonInn(el: N, t: Sek, t0: Sek, d = 0.25) {
  settStil(el, "opacity", tall(kurve("sine", seg(t, t0, t0 + d))));
}

/** Glid opp `avstand` sp og ton inn (rader, linjer), «ut»-kurve. */
export function glidInn(el: N, t: Sek, t0: Sek, d = 0.25, avstand = 6, redusert = false) {
  const p = seg(t, t0, t0 + d);
  settStil(el, "opacity", tall(kurve("ut", p)));
  const y = redusert ? 0 : avstand * (1 - kurve("ut", p));
  settStil(el, "transform", y > 0.01 ? `translateY(${y.toFixed(2)}px)` : "none");
}

/** Trykk på en knapp: skala ned og tilbake på 0,12 s rundt `klikk`. */
export function trykkKnapp(el: N, t: Sek, klikk: Sek | undefined, skala = 0.94) {
  const d = klikk === undefined ? -1 : t - klikk;
  const p = d < 0 || d > 0.12 ? 0 : Math.sin((d / 0.12) * Math.PI);
  settStil(el, "transform", p > 0 ? `scale(${(1 - (1 - skala) * p).toFixed(4)})` : "none");
  settKlasse(el, "sn-trykk", p > 0);
}

/** Tekst som skrives tegn for tegn fra `t0` (skrivetider fra tid.ts). */
export function skrevetTekst(tekst: string, t: Sek, t0: Sek, fart: number | undefined, fro: number) {
  const tider = skrivetider(tekst, fart, fro);
  const n = t < t0 ? 0 : tegnSkrevet(tider, t - t0);
  const siste = t0 + (tider[Math.max(0, n - 1)] ?? 0);
  return { tekst: Array.from(tekst).slice(0, n).join(""), ferdig: n >= tider.length, siden: t - siste, slutt: t0 + (tider.at(-1) ?? 0) };
}

/** Filtypeflisen (DOC blå, PDF rød, XLS grønn …), samme farger som appen. */
export function Filflis({ navn, mappe = false }: { navn: string; mappe?: boolean }) {
  const f = filtype(navn);
  return <span className={`sn-flis ${mappe ? "mappe" : f.klasse}`}>{mappe ? "" : f.kort}</span>;
}

/** Fanen over en side: flis + filnavn (+ et lite ikon, f.eks. lås). */
export function Fane({ filnavn, ikon, a }: { filnavn: string; ikon?: ReactNode; a?: ReturnType<AnkerFn> }) {
  return (
    <div className="sn-fane" {...(a ?? {})}>
      <Filflis navn={filnavn} />
      <span className="sn-fane-navn sn-linje">{filnavn}</span>
      {ikon && <span className="sn-fane-ikon">{ikon}</span>}
    </div>
  );
}

/* =====================================================================
   Inline-tekst: **fet**, *kursiv* og `kode`, med områder (markering, retting) og ord som spenn
   ===================================================================== */

interface Bit {
  tekst: string;
  fet?: boolean;
  kursiv?: boolean;
  kode?: boolean;
}

/** «Det **er** *viktig*» → bitene med stil. Teksten uten tegnene er det markeringene søker i. */
export function tolkInline(s: string): Bit[] {
  const ut: Bit[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let i = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > i) ut.push({ tekst: s.slice(i, m.index) });
    const x = m[0];
    if (x.startsWith("**")) ut.push({ tekst: x.slice(2, -2), fet: true });
    else if (x.startsWith("`")) ut.push({ tekst: x.slice(1, -1), kode: true });
    else ut.push({ tekst: x.slice(1, -1), kursiv: true });
    i = m.index + x.length;
  }
  if (i < s.length) ut.push({ tekst: s.slice(i) });
  return ut;
}
export const renTekst = (s: string) =>
  tolkInline(s)
    .map((b) => b.tekst)
    .join("");

/** Et område i den rene teksten til en blokk. */
interface Omrade {
  fra: number;
  til: number;
  lag(barn: ReactNode): ReactNode;
  /** Utdraget i en markering (til meldingen når en retting overlapper den). */
  merke?: string;
}

/** Ord som spenn (for skriving ord for ord). */
export interface Ordliste {
  el: N[];
  /** Enheten hvert ord hører til (ord, strek-linje …), i rekkefølge. */
  antall: number;
}

/** Retting i teksten: `fra` markeres og skrives over med `til`. */
export interface Rettedata {
  t: Sek;
  fra: string;
  til: string;
  fart?: number;
}
interface Retting {
  e: Rettedata;
  fraEl: N;
  tilEl: N;
  markor: N;
  /** Rettingen sletter hele teksten i blokken (tom `til`): blokken faller sammen. */
  hele: boolean;
  /** Blokken rettingen står i (finnes ved første tegning med closest(), ingen layoutlesing). */
  blokk?: N;
}
interface Merke {
  m: Markering;
  el: N;
}

/** Alt som tegnes inne i teksten: markeringer, rettinger og ord. Bygges én gang per element. */
export class Tekstbok {
  merker: Merke[] = [];
  rettinger: Retting[] = [];
  ord: Ordliste | null;
  private ubrukteMerker: Markering[];
  private ubrukteRettinger: Rettedata[];
  constructor(
    private a: AnkerFn,
    markeringer: Markering[] = [],
    rettinger: Rettedata[] = [],
    ordvis = false,
    private prefiks = "",
  ) {
    this.ubrukteMerker = [...markeringer];
    this.ubrukteRettinger = [...rettinger];
    this.ord = ordvis ? { el: [], antall: 0 } : null;
  }
  /** Rettinger som ble hoppet over fordi de overlapper en markering uten å være samme utdrag (retting → markering). */
  private overlapp = new Map<Rettedata, string>();
  /** Markeringer og rettinger som ikke ble funnet i noen blokk. */
  mangler(): string[] {
    return [
      ...this.ubrukteMerker.map((m) => `markeringen «${m.tekst}»`),
      ...this.ubrukteRettinger.filter((r) => !this.overlapp.has(r)).map((r) => `rettingen av «${r.fra}»`),
    ];
  }
  /** Rettinger som finnes i teksten, men overlapper en markering (meldingen til forfatteren). */
  overlapper(): string[] {
    return this.ubrukteRettinger
      .filter((r) => this.overlapp.has(r))
      .map((r) => `Rettingen av «${r.fra}» overlapper markeringen «${this.overlapp.get(r)}». Bruk samme utdrag i markeringen og rettingen, eller utdrag som ikke overlapper.`);
  }
  /** Bygger teksten med stil, markeringer og rettinger (hver brukes første gang teksten finnes). */
  tekst(kilde: string): ReactNode {
    const biter = tolkInline(kilde);
    const ren = biter.map((b) => b.tekst).join("");
    const omrader: Omrade[] = [];
    const ledig = (fra: number, til: number) => omrader.every((o) => til <= o.fra || fra >= o.til);
    for (const m of [...this.ubrukteMerker]) {
      const i = ren.indexOf(m.tekst);
      if (i < 0 || !m.tekst || !ledig(i, i + m.tekst.length)) continue;
      this.ubrukteMerker.splice(this.ubrukteMerker.indexOf(m), 1);
      const rad: Merke = { m, el: null };
      this.merker.push(rad);
      omrader.push({
        fra: i,
        til: i + m.tekst.length,
        lag: (barn) => (
          <span key={`m${m.id}`} className={`sn-merk m-${m.stil ?? "gul"}`} {...this.a(`${this.prefiks}merk:${m.id}`, (el) => (rad.el = el))}>
            {barn}
          </span>
        ),
        merke: m.tekst,
      });
    }
    for (const r of [...this.ubrukteRettinger]) {
      const i = ren.indexOf(r.fra);
      if (i < 0 || !r.fra) continue;
      // Samme utdrag som en markering: markeringen står inne i rettingen (først markert, så skrevet over eller slettet).
      const lik = omrader.find((o) => o.fra === i && o.til === i + r.fra.length);
      if (!lik && !ledig(i, i + r.fra.length)) {
        const o = omrader.find((x) => x.fra < i + r.fra.length && x.til > i);
        if (o?.merke) this.overlapp.set(r, o.merke);
        continue;
      }
      this.overlapp.delete(r);
      this.ubrukteRettinger.splice(this.ubrukteRettinger.indexOf(r), 1);
      const rad: Retting = { e: r, fraEl: null, tilEl: null, markor: null, hele: r.til === "" && ren.trim() === r.fra.trim() };
      this.rettinger.push(rad);
      const lagRetting = (barn: ReactNode) => (
        <span key={`r${i}`} className="sn-retting">
          <span className="sn-retting-fra" ref={(el) => void (rad.fraEl = el)}>
            {barn}
          </span>
          <span className="sn-retting-til" ref={(el) => void (rad.tilEl = el)} />
          <span className="sn-markor" ref={(el) => void (rad.markor = el)} />
        </span>
      );
      if (lik) {
        const indre = lik.lag;
        lik.lag = (barn) => lagRetting(indre(barn));
      } else omrader.push({ fra: i, til: i + r.fra.length, lag: lagRetting });
    }
    omrader.sort((x, y) => x.fra - y.fra);
    const ut: ReactNode[] = [];
    let pos = 0;
    let nokkel = 0;
    const del = (a: number, b: number): ReactNode[] => {
      const noder: ReactNode[] = [];
      let p = 0;
      for (const bit of biter) {
        const s = Math.max(a, p);
        const e = Math.min(b, p + bit.tekst.length);
        p += bit.tekst.length;
        if (e <= s) continue;
        const innhold = this.ordene(bit.tekst.slice(s - (p - bit.tekst.length), e - (p - bit.tekst.length)));
        const k = nokkel++;
        noder.push(bit.fet ? <strong key={k}>{innhold}</strong> : bit.kursiv ? <em key={k}>{innhold}</em> : bit.kode ? <code key={k}>{innhold}</code> : <span key={k}>{innhold}</span>);
      }
      return noder;
    };
    for (const o of omrader) {
      if (o.fra > pos) ut.push(...del(pos, o.fra));
      ut.push(o.lag(del(o.fra, o.til)));
      pos = o.til;
    }
    if (pos < ren.length) ut.push(...del(pos, ren.length));
    return ut;
  }
  /** Ord som egne spenn når teksten skrives ord for ord (mellomrommet følger ordet foran). */
  private ordene(s: string): ReactNode {
    const ord = this.ord;
    if (!ord) return s;
    const deler = s.match(/\S+\s*|\s+/g) ?? [];
    return deler.map((d, i) => {
      if (!d.trim()) return d;
      const n = ord.antall++;
      return (
        <span key={i} className="sn-ord-s" ref={(el) => void (ord.el[n] = el)}>
          {d}
        </span>
      );
    });
  }
  /** Én enhet uten tekst (en grå strek-linje) i ordrekkefølgen. Gir ref-en til noden. */
  enhet(): (el: N) => void {
    const ord = this.ord;
    if (!ord) return () => {};
    const n = ord.antall++;
    return (el) => void (ord.el[n] = el);
  }
}

/** Tegner en markering: gul og understrek sveiper fra venstre (0,5 s), stryk tegnes (0,3 s), ring tones inn. */
export function tegnMerke(el: N, m: Markering, t: Sek) {
  const varighet = m.stil === "stryk" ? 0.3 : 0.5;
  let p = t < m.t ? 0 : kurve("ut", seg(t, m.t, m.t + varighet));
  if (m.til !== undefined && t >= m.til) p = clamp(1 - (t - m.til) / 0.25);
  settStil(el, "--sn-p", p.toFixed(3));
  settKlasse(el, "pa", p > 0);
}

/**
 * Tegner en retting: markering av `fra` (0,25 s), så skrives `til` tegn for tegn med markør.
 * Tom `til` sletter: utdraget markeres, tones ut (0,2 s) og forsvinner, så teksten faller sammen. Sletter
 * rettingen hele teksten i blokken, faller blokken sammen også.
 */
export function tegnRetting(r: Retting, t: Sek, fro: number) {
  const { e } = r;
  const slett = e.til === "";
  const start = e.t + 0.25;
  const borte = slett ? start + 0.2 : start;
  const valgt = t >= e.t && t < borte;
  settKlasse(r.fraEl, "valgt", valgt);
  settStil(r.fraEl, "--sn-p", valgt ? kurve("ut", seg(t, e.t, e.t + 0.2)).toFixed(3) : "0");
  settStil(r.fraEl, "display", t < borte ? "" : "none");
  if (slett) settStil(r.fraEl, "opacity", t >= start && t < borte ? tall(1 - seg(t, start, borte)) : "");
  if (r.hele) {
    if (r.blokk === undefined) r.blokk = ((r.fraEl as HTMLElement | null)?.closest?.(".sn-blokk") as N) ?? null;
    settStil(r.blokk, "display", t < borte ? "" : "none");
  }
  const s = skrevetTekst(e.til, t, start, e.fart, fro);
  settTekst(r.tilEl, t < start ? "" : s.tekst);
  // Markøren står mens det skrives og blinker 1,5 s etterpå.
  const vis = t >= start && (!s.ferdig || (s.siden < 1.5 && markorSynlig(s.siden)));
  settStil(r.markor, "display", vis ? "" : "none");
}

/* =====================================================================
   Blokkene (dokument, artikkel, e-post, appvindu)
   ===================================================================== */

export interface Blokkvalg {
  a: AnkerFn;
  bok: Tekstbok;
  fro: number;
  /** ¶-nummer i margen for avsnitt, punkter og grå linjer. */
  avsnittsnummer?: boolean;
  /** Anker per blokk («blokk:N»). Standard true. */
  ankere?: boolean;
  /** Noder i margen (kommentarer) per blokk. */
  marg?: Map<number, ReactNode[]>;
  /** Fyll inn blokk-nodene (for skriving og rulling). */
  noder?: N[];
  /** Ordenheten blokken starter på (skriving). */
  start?: number[];
  /** Fyll inn ¶-nummeret per blokk (null for blokker uten nummer), så nummereringen kan følge slettede avsnitt. */
  nr?: N[];
}

/** Bredder på grå linjer (60–100 %, siste linje kortere), fra frøet. */
function strekbredder(linjer: number, fro: number): number[] {
  return Array.from({ length: Math.max(1, linjer) }, (_, i) => {
    const siste = i === linjer - 1 && linjer > 1;
    const h = hash01(fro + i * 31);
    return siste ? 38 + h * 30 : 88 + h * 12;
  });
}

/** Blokkene som noder. Kalles som funksjon i bygg() (ikke som JSX), så markeringene er funnet før bygg() er ferdig. */
export function Blokker({ blokker, v }: { blokker: Dokblokk[]; v: Blokkvalg }): ReactNode {
  let nr = 0;
  return blokker.map((b, i) => {
    const start = v.bok.ord?.antall ?? 0;
    if (v.start) v.start[i] = start;
    let innhold: ReactNode;
    let klasse = `sn-blokk b-${b.type}`;
    const nummerert = v.avsnittsnummer && (b.type === "avsnitt" || b.type === "punkter" || b.type === "strek");
    const avsnittNr = nummerert ? ++nr : 0;
    if (b.type === "overskrift") innhold = <div className="sn-blokk-h">{v.bok.tekst(b.tekst)}</div>;
    else if (b.type === "avsnitt") innhold = <p className="sn-blokk-p">{v.bok.tekst(b.tekst)}</p>;
    else if (b.type === "punkter") {
      const Liste = b.nummerert ? "ol" : "ul";
      innhold = (
        <Liste className="sn-blokk-liste">
          {b.punkter.map((p, j) => (
            <li key={j}>{v.bok.tekst(p)}</li>
          ))}
        </Liste>
      );
    } else if (b.type === "tabell") {
      innhold = (
        <table className="sn-blokk-tabell">
          <thead>
            <tr>
              {b.kolonner.map((k, j) => (
                <th key={j} className={erTall(b.rader[0]?.[j] ?? "") ? "tall" : ""}>
                  {v.bok.tekst(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rader.map((r, j) => (
              <tr key={j}>
                {r.map((c, kk) => (
                  <td key={kk} className={erTall(c) ? "tall" : ""}>
                    {v.bok.tekst(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    } else if (b.type === "strek") {
      const bredder = strekbredder(b.linjer, v.fro + i * 101);
      innhold = (
        <div className="sn-blokk-strek">
          {bredder.map((w, j) => (
            <i key={j} ref={v.bok.enhet()} style={{ width: `${w.toFixed(1)}%` }} />
          ))}
        </div>
      );
    } else if (b.type === "signatur") {
      innhold = (
        <div className="sn-blokk-signatur">
          <strong>{v.bok.tekst(b.navn)}</strong>
          {b.tittel && <span>{v.bok.tekst(b.tittel)}</span>}
        </div>
      );
    } else {
      klasse += " ukjent";
      innhold = null;
    }
    const marg = v.marg?.get(i);
    // Med avsnittsnummer er ankeret ¶-nummeret (blokk:4 = ¶4). Blokker uten ¶ får ikke blokk-anker da.
    const settNode = (el: N) => void (v.noder ? (v.noder[i] = el) : null);
    const ankerProps =
      v.ankere === false || (v.avsnittsnummer && !nummerert) ? { ref: settNode } : v.a(`blokk:${v.avsnittsnummer ? avsnittNr : i}`, settNode);
    return (
      <div key={i} className={klasse} {...ankerProps}>
        {nummerert && (
          <span className="sn-blokk-nr" ref={(el) => void (v.nr ? (v.nr[i] = el) : null)}>
            ¶{avsnittNr}
          </span>
        )}
        {innhold}
        {marg && <div className="sn-marg">{marg}</div>}
      </div>
    );
  });
}

/** Ser teksten ut som et tall («12 450», «7,1 t», «−0,31», «25 %»)? Da høyrejusteres den. */
export const erTall = (s: string) => /^[−\-+]?[\d\s .,]+(\s?(%|kr|t|s|min|kB|MB))?$/.test(s.trim()) && /\d/.test(s);

/** Tegner ord som kommer (skriving, med markør etter siste ord når `markor`), markeringer og rettinger. */
export function tegnTekstbok(bok: Tekstbok, t: Sek, fro: number, ordSynlige = Infinity, markor = false) {
  if (bok.ord) {
    const n = Math.min(ordSynlige, bok.ord.antall);
    bok.ord.el.forEach((el, i) => {
      settStil(el, "visibility", i < n ? "" : "hidden");
      settKlasse(el, "sn-siste", markor && i === n - 1);
    });
  }
  for (const m of bok.merker) tegnMerke(m.el, m.m, t);
  for (const r of bok.rettinger) tegnRetting(r, t, fro);
}

/** Skriving ord for ord: tidene for hver enhet (standard 10 ord/s). */
export function ordplan(antall: number, fart: number | undefined, fro: number): number[] {
  return ordtider(Array.from({ length: Math.max(1, antall) }, () => "x").join(" "), fart ?? 10, fro);
}

/** Rulling til en blokk: siden flytter seg så blokken står øverst (cubic). Måler blokkens offsetTop (layoutlesing bare her). */
export function rullTil(plan: { t: Sek; til: Sek; mal: () => number }[], t: Sek): number {
  let y = 0;
  let fra = 0;
  for (const r of plan) {
    if (t < r.t) break;
    const mal = r.mal();
    const p = kurve("cubic", seg(t, r.t, Math.max(r.t + 0.2, r.til)));
    y = fra + (mal - fra) * p;
    fra = p >= 1 ? mal : y;
  }
  return y;
}

/* =====================================================================
   Avsenderlogoer: nøytrale former, aldri ekte logoer
   ===================================================================== */
function Avsenderlogo({ logo }: { logo?: "kommune" | "universitet" | "ingen" }) {
  if (!logo || logo === "ingen") return null;
  if (logo === "kommune")
    return (
      <svg className="sn-avsenderlogo" viewBox="0 0 40 48" aria-hidden="true">
        <path d="M4 4h32v20c0 11-8 18-16 21C12 42 4 35 4 24Z" />
        <path d="M12 18l8-6 8 6M14 18v10h12V18" className="tynn" />
      </svg>
    );
  return (
    <svg className="sn-avsenderlogo" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="20" />
      <circle cx="24" cy="24" r="14" className="tynn" />
      <path d="M17 28l7-12 7 12Z" className="tynn" />
    </svg>
  );
}

/* =====================================================================
   dokument
   ===================================================================== */

const KORT_INN = { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" } as const;
const KORT_UT = { type: "ton", varighet: 0.3 } as const;

const dokument: Primitiv<Dokument> = {
  type: "dokument",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const variant = e.variant ?? "notat";
    const bok = new Tekstbok(a, e.markeringer ?? [], e.erstatt ?? [], !!e.skriv);
    const kommentarer = e.kommentarer ?? [];
    // Kommentarene står i margen ved blokken som har markeringen de gjelder.
    const blokkFor = (ved: string) => {
      const i = e.blokker.findIndex((b) => {
        const m = (e.markeringer ?? []).find((x) => x.id === ved);
        if (!m) return false;
        const tekster = b.type === "avsnitt" || b.type === "overskrift" ? [b.tekst] : b.type === "punkter" ? b.punkter : b.type === "tabell" ? [...b.kolonner, ...b.rader.flat()] : [];
        return tekster.some((s) => renTekst(s).includes(m.tekst));
      });
      return i;
    };
    const marg = new Map<number, ReactNode[]>();
    const kEl: { boks: N; merke: N; hake: N; ikon: N }[] = [];
    kommentarer.forEach((c, n) => {
      let i = blokkFor(c.ved);
      if (i < 0) {
        k.meld(`Kommentar ${n + 1} gjelder markeringen «${c.ved}», som ikke finnes i dokumentet.`);
        i = 0;
      }
      const rad = { boks: null as N, merke: null as N, hake: null as N, ikon: null as N };
      kEl.push(rad);
      const liste = marg.get(i) ?? [];
      liste.push(
        <div key={n} className="sn-kommentar" {...a(`kommentar:${n}`, (el) => (rad.boks = el))}>
          <span className="sn-kommentar-merke" ref={(el) => void (rad.merke = el)}>
            <span ref={(el) => void (rad.ikon = el)}>
              <IkonSamtale str={18} />
            </span>
            <span className="sn-kommentar-hake" ref={(el) => void (rad.hake = el)}>
              <IkonHake str={18} />
            </span>
          </span>
          <span className="sn-kommentar-innhold">
            {c.fra && <span className="sn-kommentar-fra sn-linje">{c.fra}</span>}
            <span className="sn-kommentar-tekst">{c.tekst}</span>
            {/* Kommentarer fra en fil vises med fila, dempet, så de ikke ser ut som Word-kommentarer fra Leiv. */}
            {c.kilde && <span className="sn-kommentar-kilde sn-linje">fra {c.kilde}</span>}
          </span>
        </div>,
      );
      marg.set(i, liste);
    });
    const noder: N[] = [];
    const startOrd: number[] = [];
    const nrNoder: N[] = [];
    let rull: N = null;
    const blokker = Blokker({ blokker: e.blokker, v: { a, bok, fro: k.fro, avsnittsnummer: e.avsnittsnummer, marg, noder, start: startOrd, nr: nrNoder } });
    // Avsnitt som slettes helt: ¶-numrene under rykker opp, som i et dokument med automatisk nummerering.
    const slettes = bok.rettinger.filter((r) => r.hele);
    for (const x of bok.mangler()) k.meld(`Fant ikke ${x} i dokumentet «${e.tittel}».`);
    for (const x of bok.overlapper()) k.meld(x);
    const avsender = e.avsender;
    const metaRad = e.meta ?? [];
    const brevhode = variant === "brev" || variant === "vedtak";
    const tider = e.skriv ? ordplan(bok.ord?.antall ?? 0, e.skriv.fart, k.fro) : [];
    const rulleplan = [...(e.rull ?? [])]
      .sort((x, y) => x.t - y.t)
      .map((r) => ({ t: r.t, til: r.til, mal: () => Math.max(0, ((noder[r.tilBlokk] as HTMLElement | null)?.offsetTop ?? 0) - 8) }));
    return {
      node: (
        <div className={`sn-dok v-${variant}${kommentarer.length ? " med-marg" : ""}`}>
          {e.filnavn && <Fane filnavn={e.filnavn} ikon={e.ikon === "Las" ? <IkonLas str={22} /> : undefined} />}
          <div className="sn-dok-side" {...a("side")}>
            <div className="sn-dok-rull" ref={(el) => void (rull = el)}>
              {(brevhode && avsender) || (brevhode && metaRad.length) ? (
                <div className="sn-dok-brevhode">
                  {avsender ? (
                    <div className="sn-dok-avsender">
                      <Avsenderlogo logo={avsender.logo} />
                      <div>
                        <div className="sn-dok-avsendernavn">{avsender.navn}</div>
                        {avsender.enhet && <div className="sn-dok-enhet">{avsender.enhet}</div>}
                      </div>
                    </div>
                  ) : (
                    <span />
                  )}
                  {metaRad.length > 0 && (
                    <dl className="sn-dok-meta hoyre">
                      {metaRad.map(([n, v], i) => (
                        <div key={i}>
                          <dt>{n}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              ) : null}
              {!brevhode && avsender && (
                <div className="sn-dok-avsender liten">
                  <Avsenderlogo logo={avsender.logo} />
                  <div className="sn-dok-avsendernavn">{avsender.navn}</div>
                  {avsender.enhet && <div className="sn-dok-enhet">· {avsender.enhet}</div>}
                </div>
              )}
              <div className="sn-dok-tittel" {...a("tittel")}>
                {e.tittel}
              </div>
              {!brevhode && metaRad.length > 0 && (
                <dl className="sn-dok-meta tabell">
                  {metaRad.map(([n, v], i) => (
                    <div key={i}>
                      <dt>{n}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="sn-dok-blokker">{blokker}</div>
            </div>
            {e.sidetall && <div className="sn-dok-sidetall">{e.sidetall}</div>}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT;
        // Skriving ord for ord: blokker uten synlige ord står skjult, markøren følger siste ord.
        let synlige = Infinity;
        let markorPa = false;
        if (e.skriv) {
          const alle = bok.ord?.antall ?? 0;
          synlige = t < e.skriv.t ? 0 : tider.filter((x) => x <= t - e.skriv!.t).length;
          noder.forEach((el, i) => {
            const fra = startOrd[i] ?? 0;
            const til = startOrd[i + 1] ?? alle;
            settStil(el, "visibility", (til > fra ? fra < synlige : fra <= synlige) ? "" : "hidden");
          });
          const slutt = e.skriv.t + (tider.at(-1) ?? 0);
          markorPa = t >= e.skriv.t && (synlige < alle || (t - slutt < 1.2 && markorSynlig(t - slutt)));
        }
        tegnTekstbok(bok, t, k.fro, synlige, markorPa);
        if (e.avsnittsnummer && slettes.length) {
          let n = 0;
          noder.forEach((el, i) => {
            if (!nrNoder[i]) return;
            const borte = slettes.some((r) => r.blokk === el && t >= r.e.t + 0.45);
            if (!borte) settTekst(nrNoder[i], `¶${++n}`);
          });
        }
        // Kommentarene glir inn fra margen; løste får hake og dempes.
        kommentarer.forEach((c, n) => {
          const r = kEl[n];
          const p = seg(t, c.t, c.t + 0.35);
          settStil(r.boks, "visibility", t < c.t ? "hidden" : "");
          settStil(r.boks, "transform", tk.redusert || p >= 1 ? "none" : `translateX(${(24 * (1 - kurve("ut", p))).toFixed(2)}px)`);
          const lost = c.lost !== undefined && t >= c.lost;
          const q = c.lost !== undefined ? kurve("ut", seg(t, c.lost, c.lost + 0.3)) : 0;
          const ut = c.til !== undefined && t >= c.til ? seg(t, c.til, c.til + 0.25) : 0;
          settStil(r.boks, "opacity", tall(Math.min(kurve("ut", p), 1 - 0.4 * q) * (1 - ut)));
          settKlasse(r.boks, "lost", lost);
          settStil(r.ikon, "display", lost ? "none" : "");
          settStil(r.hake, "display", lost ? "" : "none");
          settStil(r.merke, "transform", lost && q < 1 && !tk.redusert ? `scale(${(0.9 + 0.1 * kurve("pop", q)).toFixed(4)})` : "none");
        });
        if (rulleplan.length) {
          const y = t >= rulleplan[0].t ? rullTil(rulleplan, t) : 0;
          settStil(rull, "transform", y > 0.5 ? `translateY(${(-y).toFixed(1)}px)` : "none");
        }
      },
    };
  },
  tekster: () => [],
};

/* =====================================================================
   artikkel
   ===================================================================== */

const artikkel: Primitiv<Artikkel> = {
  type: "artikkel",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const bok = new Tekstbok(a, e.markeringer ?? []);
    // Sammendraget først: markeringer kan stå der også.
    const sammendrag = e.sammendrag ? bok.tekst(e.sammendrag) : null;
    const blokker = Blokker({ blokker: e.blokker, v: { a, bok, fro: k.fro } });
    for (const x of bok.mangler()) k.meld(`Fant ikke ${x} i artikkelen «${e.tittel}».`);
    for (const x of bok.overlapper()) k.meld(x);
    const bunke = Math.max(0, Math.min(4, Math.round(e.bunke ?? 2)));
    const bak: N[] = [];
    return {
      node: (
        <div className="sn-dok v-artikkel">
          {e.filnavn && <Fane filnavn={e.filnavn} />}
          <div className="sn-art-bunke">
            {Array.from({ length: bunke }, (_, i) => (
              <div key={i} className="sn-art-bak" ref={(el) => void (bak[i] = el)} />
            ))}
            <div className="sn-dok-side sn-art-side" {...a("side")}>
              {e.tidsskrift && <div className="sn-art-tidsskrift sn-linje">{e.tidsskrift}</div>}
              <div className="sn-art-tittel" {...a("tittel")}>
                {e.tittel}
              </div>
              <div className="sn-art-forfattere">{e.forfattere}</div>
              {e.sammendrag && (
                <div className="sn-art-sammendrag">
                  <span className="sn-art-etikett">Sammendrag</span>
                  {sammendrag}
                </div>
              )}
              <div className={`sn-art-spalter s${e.spalter ?? 2}`}>{blokker}</div>
              {e.sidetall && <div className="sn-dok-sidetall">{e.sidetall}</div>}
            </div>
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        // Bunken legges ned: sidene bak glir ut til sin forskyvning (0,5 s etter inngangen).
        const p = tk.redusert ? 1 : kurve("utmyk", seg(lokalT, (e.fra ?? 0) + 0.15, (e.fra ?? 0) + 0.65));
        bak.forEach((el, i) => settStil(el, "transform", `translate(${((i + 1) * 6 * p).toFixed(2)}px, ${((i + 1) * 6 * p).toFixed(2)}px)`));
        tegnTekstbok(bok, lokalT, k.fro);
      },
    };
  },
  tekster: () => [],
};

/* =====================================================================
   tabell
   ===================================================================== */

const tabell: Primitiv<Tabell> = {
  type: "tabell",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const rader: N[] = [];
    const celler: N[][] = [];
    const hoder: N[] = [];
    const n = e.kolonner.length;
    for (const [i, r] of e.rader.entries()) if (r.length !== n) k.meld(`Rad ${i + 1} har ${r.length} celler, men tabellen har ${n} kolonner.`);
    const tallkolonne = e.kolonner.map((_, j) => e.rader.length > 0 && e.rader.every((r) => !r[j] || erTall(r[j])));
    return {
      node: (
        <div className="sn-tabell">
          <table>
            <thead>
              <tr>
                {e.kolonner.map((c, j) => (
                  <th key={j} className={tallkolonne[j] ? "tall" : ""} data-sn-kolonne={j} {...a(`kolonne:${j}`, (el) => (hoder[j] = el))}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {e.rader.map((r, i) => (
                <tr key={i} {...a(`rad:${i}`, (el) => (rader[i] = el))}>
                  {r.map((c, j) => (
                    <td key={j} className={tallkolonne[j] ? "tall" : ""} {...a(`celle:${i}:${j}`, (el) => ((celler[i] ??= [])[j] = el))}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT;
        if (e.radvis) {
          const mellom = e.radvis.mellom ?? 0.12;
          rader.forEach((el, i) => glidInn(el, t, e.radvis!.t + i * mellom, 0.25, 6, tk.redusert));
        }
        const uthev = e.uthev ?? [];
        e.rader.forEach((r, i) =>
          r.forEach((_, j) => {
            let p = 0;
            for (const u of uthev) {
              const treff = (u.rad === undefined || u.rad === i) && (u.kolonne === undefined || u.kolonne === j) && (u.rad !== undefined || u.kolonne !== undefined);
              if (!treff) continue;
              const inn = seg(t, u.t, u.t + 0.25);
              const ut = u.til !== undefined ? seg(t, u.til, u.til + 0.25) : 0;
              p = Math.max(p, Math.min(inn, 1 - ut));
            }
            const el = celler[i]?.[j];
            settStil(el, "--sn-p", p.toFixed(3));
            settKlasse(el, "uthevet", p > 0);
          }),
        );
        void hoder;
      },
    };
  },
  tekster: () => [],
};

registrer(dokument, artikkel, tabell);

/** Til testene. */
export const _intern = { tolkInline, renTekst, erTall, strekbredder };
