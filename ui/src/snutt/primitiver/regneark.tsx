/** @jsxRuntime automatic */
/* =====================================================================
   regneark: kolonnebokstaver, radnumre, formellinje, arkfaner og statuslinje.
   Rad 1 er `kolonner` (overskriftene). Dataradene starter på rad 2. Tall formateres som i norsk Excel
   (12 450,50 med hardt mellomrom, − som minustegn).

   Ankere: celle:B4, kolonne:C (hele kolonnen), rad:4 (hele raden), omrade:B2:C9 (bare områdene i `uthev`), formellinje.
   Radnumrene er de som vises. Med `forsteRad` er rader[0] den raden, og rad 1 står fast over.
   `antallRader` står i statuslinjen («400 rader»), `kolonnebredder` deler bredden etter vekt, og `valgt`
   markerer en celle og viser formelen i formellinjen.
   Animasjoner: cellene fylles i lesesekvens (0,12 s toning per celle), formelen skrives i formellinjen og
   i cellen, og resultatet erstatter den 0,3 s etter siste tegn. Utheving: ring (--fokus), fyll (--marine-50) eller
   varsel (--varsel). `rull` ruller dataradene med cubic, og rad 1 står fast øverst.

   Alle mål er faste (radhøyde 48 sp, kolonnebredde fra innholdet), så tegn() leser aldri layout.
   ===================================================================== */

import type { Regneark, Sek } from "../format";
import { plassBoks } from "../regler";
import { registrer, type Primitiv } from "../primitiv";
import { settAttributt, settKlasse, settStil, settTekst } from "../stil";
import { clamp, kurve, seg } from "../tid";
import { Filflis, type N, skrevetTekst, tall } from "./dokument";

/** Faste mål i sp. */
export const RA = { rad: 48, nr: 64, topp: 56, formel: 52, bokstaver: 40, bunn: 48 } as const;

/** 0 → «A», 25 → «Z», 26 → «AA». */
export function kolonnebokstav(i: number): string {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
/** «B4» → { kol: 1, rad: 4 }. */
export function tolkCelle(c: string): { kol: number; rad: number } | null {
  const m = /^([A-Z]{1,2})(\d{1,5})$/.exec(c.trim().toUpperCase());
  if (!m) return null;
  let kol = 0;
  for (const ch of m[1]) kol = kol * 26 + (ch.charCodeAt(0) - 64);
  return { kol: kol - 1, rad: Number(m[2]) };
}

type Format = NonNullable<Regneark["format"]>[number];

/** Tall som i norsk Excel: «12 450,50», «kr 1 200,00», «25 %», «−0,31». */
export function formaterTall(v: number, desimaler: number): string {
  const d = Math.max(0, Math.min(6, Math.round(desimaler)));
  const fast = Math.abs(v).toFixed(d);
  const [hel, des] = fast.split(".");
  const gruppert = hel.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const tegn = v < 0 && Number(fast) !== 0 ? "−" : "";
  return `${tegn}${gruppert}${des ? `,${des}` : ""}`;
}
const antallDesimaler = (v: number) => {
  const s = String(v);
  const i = s.indexOf(".");
  return i < 0 ? 0 : Math.min(2, s.length - i - 1);
};
export function formaterCelle(v: string | number | null | undefined, f: Format | undefined, d: number | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (f === "kr") return `kr ${formaterTall(v, d ?? 2)}`;
  if (f === "prosent") return `${formaterTall(Math.abs(v) <= 1.5 ? v * 100 : v, d ?? 0)} %`;
  if (f === "tekst" || f === "dato") return String(v);
  return formaterTall(v, d ?? antallDesimaler(v));
}

/** Bredden til en kolonne fra innholdet (Inter 22 sp, tabulære tall). */
const bredde = (tekster: string[]) => clamp(Math.max(...tekster.map((s) => Array.from(s).length), 3) * 12.6 + 40, 112, 520);

const regneark: Primitiv<Regneark> = {
  type: "regneark",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const nKol = e.kolonner.length;
    const nRad = e.rader.length;
    for (const [i, r] of e.rader.entries()) if (r.length > nKol) k.meld(`Rad ${i + 2} har ${r.length} celler, men regnearket har ${nKol} kolonner.`);
    const tekst = (r: number, c: number) => formaterCelle(e.rader[r]?.[c], e.format?.[c], e.desimaler?.[c]);
    const erTallKol = (c: number) => e.format?.[c] ? e.format[c] !== "tekst" && e.format[c] !== "dato" : e.rader.some((r) => typeof r[c] === "number");
    // Kolonnebredden tar med resultatene av formlene og summene (ikke formelteksten: den flyter over som i Excel).
    const ekstra = (c: number) => [
      ...(e.formler ?? []).filter((f) => tolkCelle(f.celle)?.kol === c).map((f) => formaterCelle(f.resultat, e.format?.[c], e.desimaler?.[c])),
      ...(e.sumrad?.kolonner.includes(c) ? [formaterCelle(e.rader.reduce((s, r) => s + (typeof r[c] === "number" ? (r[c] as number) : 0), 0), e.format?.[c], e.desimaler?.[c])] : []),
      ...(e.sumrad && c === 0 ? [e.sumrad.etikett] : []),
    ];
    const [, , boksB, boksH] = plassBoks(e.plass ?? "midt");
    // Relative bredder deler hele bredden (kolonner uten tall får 1). Ellers bredden fra innholdet.
    const vekter = e.kolonnebredder ? e.kolonner.map((_, c) => (e.kolonnebredder![c] > 0 ? e.kolonnebredder![c] : 1)) : null;
    const bredder = vekter
      ? vekter.map((w) => Math.floor(((boksB - 2 - RA.nr) * w) / vekter.reduce((s, x) => s + x, 0)))
      : e.kolonner.map((h, c) => bredde([h, ...e.rader.map((_, r) => tekst(r, c)), ...ekstra(c)]));
    const xFor = (c: number) => RA.nr + bredder.slice(0, c).reduce((s, w) => s + w, 0);
    // Radnummeret som vises for plass r (1 = overskriften, 2 = rader[0] …), og plassen til et radnummer.
    const forste = Math.max(2, Math.round(e.forsteRad ?? 2));
    const nr = (r: number) => (r === 1 ? 1 : forste + r - 2);
    const plassFor = (n: number) => (n === 1 ? 1 : n - forste + 2);
    /** «B120» → plassen i rutenettet (rad = plass), eller null. */
    const celleplass = (c: string) => {
      const x = tolkCelle(c);
      return x ? { kol: x.kol, rad: plassFor(x.rad) } : null;
    };
    // Tomme kolonner til høyre fyller bredden (140 sp hver, den siste strekker seg).
    const fyllKol = Math.max(1, Math.ceil((boksB - 2 - RA.nr - bredder.reduce((s, w) => s + w, 0)) / 140));
    const kroppH = Math.max(RA.rad * 2, boksH - RA.topp - RA.formel - RA.bokstaver - RA.bunn);
    const synligeRader = Math.ceil(kroppH / RA.rad);
    const fyllRader = Math.max(1, synligeRader - (nRad + 1 + (e.sumrad ? 1 : 0)));
    const sumRadNr = e.sumrad ? nRad + 2 : -1;

    // Celler: [rad (1 = overskrift)][kolonne] → innholdsnoden.
    const innhold: N[][] = [];
    const cellenoder: N[][] = [];
    const settInnhold = (r: number, c: number) => (el: N) => void ((innhold[r] ??= [])[c] = el);
    const settCelle = (r: number, c: number) => (el: N) => void ((cellenoder[r] ??= [])[c] = el);
    const sumEl: N[] = [];

    // Formler: cellen må finnes i rutenettet.
    const formler = [...(e.formler ?? [])].sort((x, y) => x.t - y.t);
    for (const f of formler) {
      const c = celleplass(f.celle);
      if (!c || c.kol >= nKol || c.rad < 1 || c.rad > nRad + 1) k.meld(`Formelcellen «${f.celle}» er utenfor regnearket (${kolonnebokstav(nKol - 1)}${nr(nRad + 1)}).`);
    }
    const formelFor = new Map(formler.map((f) => [f.celle.toUpperCase(), f]));
    // Valgte celler (blå ramme og formellinjen).
    const valgt = [...(e.valgt ?? [])].sort((x, y) => x.t - y.t);
    for (const v of valgt) {
      const c = celleplass(v.celle);
      if (!c || c.kol >= nKol || c.rad < 1 || c.rad > nRad + 1 + (e.sumrad ? 1 : 0)) k.meld(`Den valgte cellen «${v.celle}» er utenfor regnearket.`);
    }

    // Rekkefølgen cellene fylles i.
    const fyllRekke: [number, number][] = [];
    if (e.fyll) {
      const alle: [number, number][] = [];
      if (e.fyll.rekkefolge === "kolonne") for (let c = 0; c < nKol; c++) for (let r = 1; r <= nRad + 1; r++) alle.push([r, c]);
      else for (let r = 1; r <= nRad + 1; r++) for (let c = 0; c < nKol; c++) alle.push([r, c]);
      for (const [r, c] of alle) if ((r === 1 ? e.kolonner[c] : tekst(r - 2, c)) !== "") fyllRekke.push([r, c]);
    }
    const fyllTid = new Map<string, number>();
    fyllRekke.forEach(([r, c], i) => fyllTid.set(`${r}:${c}`, (e.fyll?.t ?? 0) + i / (e.fyll?.fart ?? 12)));
    const fyllSlutt = e.fyll ? (e.fyll.t ?? 0) + fyllRekke.length / (e.fyll.fart ?? 12) : -Infinity;

    // Uthevinger og ankerne for områdene.
    const uthev = (e.uthev ?? []).map((u) => {
      const [fra, til = fra] = u.omrade.toUpperCase().split(":");
      const a1 = celleplass(fra);
      const a2 = celleplass(til);
      if (!a1 || !a2) k.meld(`Området «${u.omrade}» er ikke et område som «B2:C9».`);
      const x0 = Math.min(a1?.kol ?? 0, a2?.kol ?? 0);
      const x1 = Math.max(a1?.kol ?? 0, a2?.kol ?? 0);
      const y0 = Math.min(a1?.rad ?? 1, a2?.rad ?? 1);
      const y1 = Math.max(a1?.rad ?? 1, a2?.rad ?? 1);
      return { u, el: null as N, x: xFor(x0), w: xFor(x1 + 1) - xFor(x0), y: (y0 - 1) * RA.rad, h: (y1 - y0 + 1) * RA.rad };
    });

    const Rad = ({ r }: { r: number }) => {
      const overskrift = r === 1;
      const data = r >= 2 && r <= nRad + 1;
      const sum = r === sumRadNr;
      return (
        <div className={`sn-ra-rad${overskrift ? " hode" : ""}${sum ? " sum" : ""}`} {...a(`rad:${nr(r)}`)}>
          <span className="sn-ra-nr">{nr(r)}</span>
          {e.kolonner.map((h, c) => {
            let verdi = "";
            if (overskrift) verdi = h;
            else if (data) verdi = tekst(r - 2, c);
            else if (sum) verdi = c === 0 && !e.sumrad!.kolonner.includes(0) ? e.sumrad!.etikett : "";
            const tallcelle = !overskrift && (erTallKol(c) || (sum && e.sumrad!.kolonner.includes(c)));
            // Formelcellen: redigeringsboksen vokser med teksten på én linje over cellene til høyre (som i Excel). Får den
            // ikke plass før høyre kant av arket, skyves den mot venstre (over cellene der), og bryter linjen bare når
            // formelen er bredere enn hele arket.
            const f = formelFor.get(`${kolonnebokstav(c)}${nr(r)}`);
            const rom = Math.max(bredder[c], boksB - 2 - xFor(c) - 12);
            // Plex Mono 19 sp: 0,6 em per tegn, pluss 2 × 14 sp luft.
            const behov = f ? 28 + Math.ceil(Array.from(f.tekst).length * 11.4) + 4 : 0;
            const venstre = f ? Math.max(0, Math.min(behov - rom, xFor(c) - RA.nr)) : 0;
            const maks = f ? { ["--sn-ra-maks" as string]: `${rom + venstre}px`, ...(venstre > 0 ? { ["--sn-ra-venstre" as string]: `${-venstre}px` } : {}) } : undefined;
            return (
              <span
                key={c}
                className={`sn-ra-celle${tallcelle ? " tall" : ""}`}
                style={{ width: bredder[c], ...maks }}
                // Med faste bredder kan teksten bli for lang: da sier kontaktarket fra i stedet for å klippe stille.
                {...(vekter ? { "data-sn-flyt": "" } : {})}
                {...a(`celle:${kolonnebokstav(c)}${nr(r)}`, settCelle(r, c))}
              >
                <span className="sn-ra-innhold" ref={sum && e.sumrad!.kolonner.includes(c) ? (el) => void (sumEl[c] = el) : settInnhold(r, c)}>
                  {verdi}
                </span>
              </span>
            );
          })}
          {Array.from({ length: fyllKol }, (_, i) => (
            <span key={`f${i}`} className={`sn-ra-celle${i === fyllKol - 1 ? " fyll" : ""}`} style={i === fyllKol - 1 ? undefined : { width: 140 }} />
          ))}
        </div>
      );
    };

    /** Cellene som kan bli aktive (formler og valgte celler). */
    const aktivbare = [...new Set([...formelFor.keys(), ...valgt.map((v) => v.celle.toUpperCase())])];
    let celleref: N = null;
    let formeltekst: N = null;
    let rulle: N = null;
    let frossen: N = null;
    const radnr = Array.from({ length: nRad + 1 + (e.sumrad ? 1 : 0) + fyllRader }, (_, i) => i + 1);
    const ark = e.ark?.length ? e.ark : ["Ark1"];
    const rulleplan = [...(e.rull ?? [])].sort((x, y) => x.t - y.t);
    const totalH = radnr.length * RA.rad;
    const maksRull = Math.max(0, totalH - kroppH);

    return {
      node: (
        <div className="sn-ra">
          <div className="sn-ra-topp">
            <Filflis navn={e.filnavn ?? "regneark.xlsx"} />
            <span className="sn-ra-filnavn sn-linje">{e.filnavn ?? "Regneark"}</span>
          </div>
          <div className="sn-ra-formellinje" {...a("formellinje")}>
            <span className="sn-ra-celleref" ref={(el) => void (celleref = el)} />
            <span className="sn-ra-fx">fx</span>
            <span className="sn-ra-formel sn-linje" ref={(el) => void (formeltekst = el)} />
          </div>
          <div className="sn-ra-bokstaver">
            <span className="sn-ra-nr" />
            {e.kolonner.map((_, c) => (
              <span key={c} className="sn-ra-bokstav" style={{ width: bredder[c] }}>
                {kolonnebokstav(c)}
              </span>
            ))}
            {Array.from({ length: fyllKol }, (_, i) => (
              <span key={`f${i}`} className={`sn-ra-bokstav${i === fyllKol - 1 ? " fyll" : ""}`} style={i === fyllKol - 1 ? undefined : { width: 140 }}>
                {kolonnebokstav(nKol + i)}
              </span>
            ))}
          </div>
          <div className="sn-ra-kropp">
            <div className="sn-ra-rulle" ref={(el) => void (rulle = el)}>
              {uthev.map((x, i) => (
                <span
                  key={`u${i}`}
                  className={`sn-ra-uthev u-${x.u.stil ?? "ring"}`}
                  style={{ left: x.x, top: x.y, width: x.w, height: x.h }}
                  {...a(`omrade:${x.u.omrade.toUpperCase()}`, (el) => (x.el = el))}
                />
              ))}
              {e.kolonner.map((_, c) => (
                <span key={`k${c}`} className="sn-ra-kolonne" style={{ left: xFor(c), width: bredder[c], height: (nRad + 1) * RA.rad }} {...a(`kolonne:${kolonnebokstav(c)}`)} />
              ))}
              {radnr.map((r) => (
                <Rad key={r} r={r} />
              ))}
            </div>
            <div className="sn-ra-rad hode sn-ra-frossen" ref={(el) => void (frossen = el)} style={{ display: "none" }}>
              <span className="sn-ra-nr">1</span>
              {e.kolonner.map((h, c) => (
                <span key={c} className="sn-ra-celle" style={{ width: bredder[c] }}>
                  <span className="sn-ra-innhold">{h}</span>
                </span>
              ))}
              {Array.from({ length: fyllKol }, (_, i) => (
                <span key={`f${i}`} className={`sn-ra-celle${i === fyllKol - 1 ? " fyll" : ""}`} style={i === fyllKol - 1 ? undefined : { width: 140 }} />
              ))}
            </div>
          </div>
          <div className="sn-ra-bunn">
            <div className="sn-ra-ark">
              {ark.map((n, i) => (
                <span key={i} className={`sn-ra-arkfane sn-linje${i === 0 ? " valgt" : ""}`}>
                  {n}
                </span>
              ))}
            </div>
            {(e.statuslinje || e.antallRader) && (
              <span className="sn-ra-status sn-linje">
                {[e.statuslinje, e.antallRader ? `${formaterTall(e.antallRader, 0)} rader` : ""].filter(Boolean).join(" · ")}
              </span>
            )}
          </div>
        </div>
      ),
      tegn(lokalT) {
        const t = lokalT;
        // Fylling: hver celle tones inn på 0,12 s i lesesekvens.
        if (e.fyll) {
          for (let r = 1; r <= nRad + 1; r++)
            for (let c = 0; c < nKol; c++) {
              const t0 = fyllTid.get(`${r}:${c}`);
              settStil(innhold[r]?.[c], "opacity", t0 === undefined ? "1" : tall(seg(t, t0, t0 + 0.12)));
            }
        }
        // Formler: aktiv celle, skriving i cellen og formellinjen, så resultatet. Valgte celler står i samme
        // rekkefølge: den siste som har begynt, er aktiv.
        let aktiv = "";
        let linje = "";
        let sist = -Infinity;
        for (const f of formler) {
          if (t < f.t - 0.35) break;
          aktiv = f.celle.toUpperCase();
          sist = f.t - 0.35;
          const s = skrevetTekst(f.tekst, t, f.t, f.fart ?? 24, k.fro);
          linje = s.tekst;
        }
        for (const v of valgt) {
          if (t < v.t || v.t < sist) continue;
          aktiv = v.celle.toUpperCase();
          sist = v.t;
          const c = celleplass(v.celle);
          linje = v.formel ?? (c ? (c.rad === 1 ? (e.kolonner[c.kol] ?? "") : tekst(c.rad - 2, c.kol)) : "");
        }
        for (const f of formler) {
          const c = celleplass(f.celle);
          if (!c) continue;
          const el = innhold[c.rad]?.[c.kol];
          const s = skrevetTekst(f.tekst, t, f.t, f.fart ?? 24, k.fro);
          const ferdig = t >= s.slutt + 0.3;
          const fmt = formaterCelle(f.resultat, e.format?.[c.kol], e.desimaler?.[c.kol]);
          const opprinnelig = c.rad === 1 ? (e.kolonner[c.kol] ?? "") : tekst(c.rad - 2, c.kol);
          settTekst(el, t < f.t ? opprinnelig : ferdig ? fmt : s.tekst);
          const celle = cellenoder[c.rad]?.[c.kol];
          const skriver = t >= f.t && !ferdig;
          settKlasse(celle, "skriver", skriver);
          // Tekst uten «=» er ikke en formel: den står i cellens skrift, ikke i Plex Mono (som i Excel).
          settKlasse(celle, "b-tekst", !f.tekst.startsWith("="));
          // Redigeringsboksen ligger med vilje over nabocellene: da er det ikke overflyt.
          if (vekter) settAttributt(celle, "data-sn-flyt", skriver ? null : "");
          settKlasse(celle, "tall", ferdig ? typeof f.resultat === "number" || /^[−\-]?[\d\s .,]+$/.test(fmt) : erTallKol(c.kol) && t < f.t);
        }
        for (const navn of aktivbare) {
          const c = celleplass(navn);
          if (c) settKlasse(cellenoder[c.rad]?.[c.kol], "aktiv", navn === aktiv);
        }
        settTekst(celleref, aktiv || "A1");
        settTekst(formeltekst, linje);
        settKlasse(formeltekst, "b-tekst", linje !== "" && !linje.startsWith("="));
        // Sumraden telles opp på 0,6 s.
        if (e.sumrad) {
          const t0 = e.sumrad.t ?? (e.fyll ? fyllSlutt + 0.2 : -Infinity);
          const p = t0 === -Infinity ? 1 : kurve("ut", seg(t, t0, t0 + 0.6));
          for (const c of e.sumrad.kolonner) {
            const sum = e.rader.reduce((s, r) => s + (typeof r[c] === "number" ? (r[c] as number) : 0), 0);
            const d = e.desimaler?.[c] ?? Math.max(0, ...e.rader.map((r) => (typeof r[c] === "number" ? antallDesimaler(r[c] as number) : 0)));
            settTekst(sumEl[c], t < t0 ? "" : formaterCelle(Math.round(sum * p * 10 ** d) / 10 ** d, e.format?.[c], d));
          }
        }
        // Uthevinger.
        for (const x of uthev) {
          const inn = seg(t, x.u.t, x.u.t + 0.25);
          const ut = x.u.til !== undefined ? seg(t, x.u.til, x.u.til + 0.25) : 0;
          const v = Math.min(kurve("ut", inn), 1 - ut);
          settStil(x.el, "opacity", tall(v));
        }
        // Rulling.
        let y = 0;
        let fra = 0;
        for (const r of rulleplan) {
          if (t < r.t) break;
          const mal = clamp((plassFor(r.tilRad) - 2) * RA.rad, 0, maksRull);
          const p = kurve("cubic", seg(t, r.t, Math.max(r.t + 0.2, r.til)));
          y = fra + (mal - fra) * p;
          fra = p >= 1 ? mal : y;
        }
        settStil(rulle, "transform", y > 0.5 ? `translateY(${(-y).toFixed(1)}px)` : "none");
        // Rad 1 står fast over dataradene når regnearket ruller (den dekker rad 1 nøyaktig før rullingen).
        settStil(frossen, "display", rulleplan.length ? "" : "none");
      },
    };
  },
  tekster: () => [],
};

registrer(regneark);
