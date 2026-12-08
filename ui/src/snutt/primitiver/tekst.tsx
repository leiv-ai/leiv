/** @jsxRuntime automatic */
/* =====================================================================
   Rammer og tekst: tittelkort, sluttkort, personkort, tidshopp, bildetekst, utsagn, tekst,
   ikon, steg, sjekkliste, stempel og gruppe.

   Tider i tegn() er scenetid. Animasjonene inne i et element regnes fra elementets `fra`.
   Tittel- og sluttkortet står på natthimmelen (scenen tegner den, se natt.ts).
   ===================================================================== */

import type { ReactNode } from "react";
import * as Ikoner from "../../komponenter/Ikoner";
import {
  type Bildetekst,
  type Fargerolle,
  type Gruppe,
  type Ikon,
  type Merke,
  type Personkort,
  type Sjekkliste,
  type Sek,
  type Sluttkort,
  type Stempel,
  type Steg,
  type Tekst,
  type Tidshopp,
  type Tittelkort,
  type Utsagn,
  type Element as Snuttelement,
} from "../format";
import { TIDSREGLER } from "../regler";
import { hentPrimitiv, registrer, type Byggekontekst, type Primitiv, type Primitivtekst, type Tegnekontekst } from "../primitiv";
import { forslag } from "../skjema";
import { settKlasse, settStil } from "../stil";
import { clamp, kurve, lerp, seg } from "../tid";

type N = HTMLElement | SVGElement | null;

/* ---------- Hjelpere ---------- */

/** En linje som glir opp med uskarphet (tittel- og sluttkort, utsagn): start i sekunder fra elementets fra. */
function glidOpp(el: N, t: Sek, start: Sek, redusert: boolean, valg: { avstand?: number; varighet?: number; uskarphet?: boolean } = {}) {
  const avstand = valg.avstand ?? 14;
  const varighet = valg.varighet ?? 0.9;
  const p = seg(t, start, start + varighet);
  const o = kurve("ut", seg(t, start, start + varighet * 0.6));
  settStil(el, "opacity", o >= 0.999 ? "1" : o.toFixed(4));
  const y = redusert ? 0 : avstand * (1 - kurve("utmyk", p));
  settStil(el, "transform", y > 0.01 ? `translateY(${y.toFixed(2)}px)` : "none");
  const b = redusert || valg.uskarphet === false ? 0 : 3 * (1 - kurve("ut", seg(t, start, start + 0.3)));
  settStil(el, "filter", b > 0.05 ? `blur(${b.toFixed(2)}px)` : "none");
}

/** Tone inn (opasitet) fra start over varighet. */
function tonInn(el: N, t: Sek, start: Sek, varighet = 0.4) {
  const o = kurve("sine", seg(t, start, start + varighet));
  settStil(el, "opacity", o >= 0.999 ? "1" : o.toFixed(4));
}

/** Avdukes fra venstre (clip-path), som en strek som tegnes. */
function tegnFraVenstre(el: N, p: number) {
  const r = (1 - clamp(p)) * 100;
  settStil(el, "clip-path", r <= 0.01 ? "none" : `inset(0 ${r.toFixed(2)}% 0 0)`);
}

/** «Tittel» → «Tittel.» (til tekstversjonen). */
function setning(s: string): string {
  const t = s.trim();
  return /[.!?…:]$/.test(t) ? t : `${t}.`;
}

const tilSlutt = (e: { til?: Sek }) => e.til ?? Infinity;

/** Ordmerket «Leiv» som konturer (samme stier som assets/ordmerke.svg; testen sjekker at de er like). */
export const ORDMERKE = {
  viewBox: "8.2 -78.41 187.5 80.31",
  bokstaver:
    "M53.2 0L8.2 0L8.2 -73L24.6 -73L24.6 -14.4L53.2 -14.4L53.2 0ZM82.4 1.9L82.4 1.9Q75.4 1.9 70.05 -.5Q64.7 -2.9 61.15 -6.95Q57.6 -11 55.75 -16.05Q53.9 -21.1 53.9 -26.4L53.9 -26.4L53.9 -28.4Q53.9 -33.9 55.75 -38.95Q57.6 -44 61.1 -48Q64.6 -52 69.85 -54.35Q75.1 -56.7 81.8 -56.7L81.8 -56.7Q90.6 -56.7 96.65 -52.75Q102.7 -48.8 105.9 -42.45Q109.1 -36.1 109.1 -28.6L109.1 -28.6L109.1 -23.2L69.1 -23.2Q69.4 -20.8 70.2 -18.8L70.2 -18.8Q71.6 -15.1 74.6 -13.1Q77.6 -11.1 82.4 -11.1L82.4 -11.1Q86.8 -11.1 89.6 -12.8Q92.4 -14.5 93.4 -17L93.4 -17L108.1 -17Q106.9 -11.5 103.4 -7.2Q99.9 -2.9 94.6 -.5Q89.3 1.9 82.4 1.9ZM69.2 -32.3L69.2 -32.3L93.9 -32.3Q93.6 -34.6 92.8 -36.5L92.8 -36.5Q91.4 -40 88.65 -41.85Q85.9 -43.7 81.8 -43.7L81.8 -43.7Q77.6 -43.7 74.7 -41.8Q71.8 -39.9 70.3 -36.3L70.3 -36.3Q69.6 -34.5 69.2 -32.3ZM134.8 0L118.8 0L118.8 -43L111.5 -43L111.5 -54.8L134.8 -54.8L134.8 0ZM181.5 0L156.1 0L139.7 -54.8L156.2 -54.8L167.9 -13.3L170.2 -13.3L180.3 -54.8L195.7 -54.8L181.5 0Z",
  stjerne: "M125 -78.41L134.86 -68.55L125 -58.69L115.14 -68.55Z",
} as const;

/** Ordmerket i hvitt med nordlysstjernen, `hoyde` i sp. Id-en til gradienten må være unik i scenen. */
function Ordmerke({ hoyde, id }: { hoyde: number; id: string }) {
  const bredde = Math.round((hoyde * 187.5) / 80.31);
  const g = `sn-om-${id.replace(/[^a-zA-Z0-9-]/g, "")}`;
  return (
    <svg className="sn-ordmerke" width={bredde} height={hoyde} viewBox={ORDMERKE.viewBox} aria-hidden="true">
      <defs>
        <linearGradient id={g} gradientUnits="userSpaceOnUse" x1="0" y1="-58.69" x2="0" y2="-78.41">
          <stop offset="0" stopColor="#1fc8b4" />
          <stop offset=".55" stopColor="#2deb97" />
          <stop offset="1" stopColor="#a77bff" />
        </linearGradient>
      </defs>
      <path d={ORDMERKE.bokstaver} fill="currentColor" />
      <path d={ORDMERKE.stjerne} fill={`url(#${g})`} />
    </svg>
  );
}

/** Haken som tegnes (24 × 24, samme strek som IkonHake). */
const Hake = ({ ref }: { ref?: (el: SVGSVGElement | null) => void }) => (
  <svg className="sn-hake" viewBox="0 0 24 24" aria-hidden="true" ref={ref}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
const Kryss = ({ ref }: { ref?: (el: SVGSVGElement | null) => void }) => (
  <svg className="sn-hake" viewBox="0 0 24 24" aria-hidden="true" ref={ref}>
    <path d="M7 7l10 10M17 7 7 17" />
  </svg>
);

/* =====================================================================
   tittelkort
   ===================================================================== */

const tittelkort: Primitiv<Tittelkort> = {
  type: "tittelkort",
  standard: { inn: "ingen", ut: { type: "ton", varighet: 0.4 }, plass: "hel" },
  bygg(e, k) {
    const over = [e.overtittel ?? k.overtittel, e.teller ?? k.teller].filter((x) => x && x.trim()).join(" · ");
    let overEl: N = null;
    let tittelEl: N = null;
    let underEl: N = null;
    let merkeEl: N = null;
    return {
      node: (
        <div className="sn-kort-natt sn-tittelkort">
          <div className="sn-kn-innhold">
            {over && (
              <div className="sn-kn-over sn-linje" ref={(el) => void (overEl = el)}>
                <i className="sn-kn-prikk" />
                {over}
              </div>
            )}
            <div className="sn-kn-tittel" {...k.ankerProps("tittel", (el) => (tittelEl = el))}>
              {e.tittel}
            </div>
            {e.undertittel && (
              <div className="sn-kn-under" ref={(el) => void (underEl = el)}>
                {e.undertittel}
              </div>
            )}
          </div>
          <div className="sn-kn-merke" ref={(el) => void (merkeEl = el)}>
            <Ordmerke hoyde={44} id={`${k.id}-tk`} />
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        glidOpp(overEl, t, 0.3, tk.redusert);
        glidOpp(tittelEl, t, 0.6, tk.redusert);
        glidOpp(underEl, t, 1.05, tk.redusert);
        tonInn(merkeEl, t, 1.4, 0.8);
      },
    };
  },
  tekster: (e) => [{ t: e.fra ?? 0, til: tilSlutt(e), tekst: [setning(e.tittel), e.undertittel ? setning(e.undertittel) : ""].filter(Boolean).join(" "), rolle: "tittel" }],
};

/* =====================================================================
   sluttkort
   ===================================================================== */

const sluttkort: Primitiv<Sluttkort> = {
  type: "sluttkort",
  standard: { inn: "ingen", ut: "ingen", plass: "hel" },
  bygg(e, k) {
    const oppfordring = e.oppfordring ?? TIDSREGLER.standardOppfordring;
    const punkter = (e.punkter ?? []).slice(0, 3);
    let tekstEl: N = null;
    let oppEl: N = null;
    let merkeEl: N = null;
    const rader: N[] = [];
    const haker: N[] = [];
    return {
      node: (
        <div className="sn-kort-natt sn-sluttkort">
          <div className="sn-kn-innhold">
            <div className="sn-sk-tekst" ref={(el) => void (tekstEl = el)}>
              {e.tekst}
            </div>
            {punkter.length > 0 && (
              <div className="sn-sk-punkter">
                {punkter.map((p, i) => (
                  <div key={i} className="sn-sk-punkt" {...k.ankerProps(`punkt:${i}`, (el) => (rader[i] = el))}>
                    <span className="sn-sk-merke">
                      <Hake ref={(el) => void (haker[i] = el)} />
                    </span>
                    <span>{p}</span>
                  </div>
                ))}
              </div>
            )}
            {oppfordring && (
              <div className="sn-sk-oppfordring" ref={(el) => void (oppEl = el)}>
                {oppfordring}
              </div>
            )}
          </div>
          <div className="sn-kn-merke" ref={(el) => void (merkeEl = el)}>
            <Ordmerke hoyde={44} id={`${k.id}-sk`} />
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        glidOpp(tekstEl, t, 0.3, tk.redusert);
        // Hakene tegnes én og én fra 1,4 s (0,35 s hver, 0,35 s mellom). Oppfordringen kommer etter.
        punkter.forEach((_, i) => {
          const s = 1.4 + i * 0.7;
          glidOpp(rader[i], t, s - 0.15, tk.redusert, { avstand: 8, varighet: 0.5, uskarphet: false });
          tegnFraVenstre(haker[i], tk.redusert ? (t >= s ? 1 : 0) : kurve("ut", seg(t, s, s + 0.35)));
        });
        glidOpp(oppEl, t, punkter.length ? 1.4 + punkter.length * 0.7 : 0.9, tk.redusert, { avstand: 10 });
        tonInn(merkeEl, t, 1.8, 0.8);
      },
    };
  },
  tekster(e) {
    const oppfordring = e.oppfordring ?? TIDSREGLER.standardOppfordring;
    const ut: Primitivtekst[] = [{ t: e.fra ?? 0, til: tilSlutt(e), tekst: [setning(e.tekst), oppfordring].filter(Boolean).join(" "), rolle: "tittel" }];
    for (const p of e.punkter ?? []) ut.push({ t: e.fra ?? 0, til: tilSlutt(e), tekst: p, rolle: "punkt" });
    return ut;
  },
};

/* =====================================================================
   personkort
   ===================================================================== */

function initialer(navn: string): string {
  const d = navn.trim().split(/\s+/).filter(Boolean);
  return ((d[0]?.[0] ?? "") + (d.length > 1 ? d[d.length - 1][0] : "")).toUpperCase();
}

const personkort: Primitiv<Personkort> = {
  type: "personkort",
  standard: { inn: { type: "glid", side: "venstre", avstand: 12, varighet: 0.35, kurve: "ut" }, ut: { type: "ton", varighet: 0.3 }, plass: "hel" },
  bygg(e, k) {
    let sirkel: N = null;
    let tekst: N = null;
    return {
      node: (
        <div className="sn-personkort-rad">
          <div className="sn-personkort" {...k.ankerProps("kort")}>
            <span className="sn-pk-initialer" ref={(el) => void (sirkel = el)}>
              {initialer(e.navn)}
            </span>
            <span className="sn-pk-tekst" ref={(el) => void (tekst = el)}>
              <span className="sn-pk-navn sn-linje">{e.navn}</span>
              <span className="sn-pk-rolle sn-linje">{e.rolle} (oppdiktet)</span>
            </span>
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        const p = seg(t, 0, 0.3);
        settStil(sirkel, "opacity", kurve("ut", p).toFixed(4));
        settStil(sirkel, "transform", tk.redusert || p >= 1 ? "none" : `scale(${lerp(0.9, 1, kurve("pop", p)).toFixed(4)})`);
        tonInn(tekst, t, 0.12, 0.3);
      },
    };
  },
};

/* =====================================================================
   tidshopp
   ===================================================================== */

/** «16.00», «7:30» → minutter etter midnatt, eller null. */
export function lesKlokke(s: string): number | null {
  const m = /^\s*(\d{1,2})[.:](\d{2})\s*$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/**
 * Viserne ved fremdrift p (0–1) fra `fra` til `til`, alltid framover. Minuttviseren går høyst to hele runder
 * (ellers blir det flimmer), men står riktig ved start og slutt. Gir grader for timeviser og minuttviser.
 */
export function viservinkler(fra: number, til: number, p: number): { time: number; minutt: number } {
  const d = (((til - fra) % 1440) + 1440) % 1440;
  const runder = Math.min(Math.floor(d / 60), 2);
  const minuttreise = (d % 60) + 60 * runder;
  return { time: ((fra / 60) % 12) * 30 + (d / 60) * 30 * p, minutt: (fra % 60) * 6 + minuttreise * 6 * p };
}

const tidshopp: Primitiv<Tidshopp> = {
  type: "tidshopp",
  standard: { inn: { type: "ton", varighet: 0.3 }, ut: { type: "ton", varighet: 0.3 }, plass: "hel" },
  bygg(e, k) {
    const fra = e.klokke ? lesKlokke(e.klokke.fra) : null;
    const til = e.klokke ? lesKlokke(e.klokke.til) : null;
    if (e.klokke && (fra === null || til === null)) k.meld(`Klokka forstår ikke «${e.klokke.fra}» → «${e.klokke.til}». Skriv for eksempel «16.00».`);
    const klokke = fra !== null && til !== null;
    let timeEl: N = null;
    let minuttEl: N = null;
    let tekstEl: N = null;
    return {
      node: (
        <div className="sn-tidshopp">
          {klokke && (
            <svg className="sn-klokke" viewBox="0 0 200 200" aria-hidden="true">
              <circle className="sn-klokke-skive" cx="100" cy="100" r="92" />
              {Array.from({ length: 12 }, (_, i) => (
                <line key={i} className={i % 3 ? "sn-klokke-strek" : "sn-klokke-strek hel"} x1="100" y1={i % 3 ? 16 : 14} x2="100" y2={i % 3 ? 24 : 30} transform={`rotate(${i * 30} 100 100)`} />
              ))}
              <line className="sn-klokke-time" x1="100" y1="100" x2="100" y2="54" ref={(el) => void (timeEl = el)} />
              <line className="sn-klokke-minutt" x1="100" y1="100" x2="100" y2="30" ref={(el) => void (minuttEl = el)} />
              <circle className="sn-klokke-midt" cx="100" cy="100" r="6" />
            </svg>
          )}
          <div className="sn-th-tekst" ref={(el) => void (tekstEl = el)}>
            {e.tekst}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        glidOpp(tekstEl, t, 0.15, tk.redusert, { avstand: 12, varighet: 0.6 });
        if (klokke) {
          const p = tk.redusert ? (t >= 0.9 ? 1 : 0) : kurve("cubic", seg(t, 0.3, 1.5));
          const v = viservinkler(fra!, til!, p);
          settStil(timeEl, "transform", `rotate(${v.time.toFixed(2)}deg)`);
          settStil(minuttEl, "transform", `rotate(${v.minutt.toFixed(2)}deg)`);
        }
      },
    };
  },
  tekster: (e) => [{ t: e.fra ?? 0, til: tilSlutt(e), tekst: setning(e.tekst), rolle: "utsagn" }],
};

/* =====================================================================
   bildetekst
   ===================================================================== */

const bildetekst: Primitiv<Bildetekst> = {
  type: "bildetekst",
  // Plassen ignoreres: bildetekster står alltid i bildetekstsonen (eller under bildet i smal spiller).
  standard: { inn: { type: "glid", varighet: 0.35, avstand: 10, kurve: "ut" }, ut: { type: "ton", varighet: 0.25, kurve: "sine" }, plass: "hel" },
  bygg(e) {
    return {
      node: (
        <div className="sn-bildetekst">
          <span className="sn-bildetekst-tekst">{e.tekst}</span>
        </div>
      ),
      tegn() {},
    };
  },
  tekster: (e) => [{ t: e.fra ?? 0, til: tilSlutt(e), tekst: e.tekst, rolle: "bildetekst" }],
};

/* =====================================================================
   utsagn
   ===================================================================== */

const utsagn: Primitiv<Utsagn> = {
  type: "utsagn",
  standard: { inn: "ingen", ut: { type: "ton", varighet: 0.3 }, plass: "hel" },
  bygg(e) {
    const ord = e.tekst.split(/\s+/).filter(Boolean);
    let slor: N = null;
    let etikett: N = null;
    let tekst: N = null;
    let under: N = null;
    const ordEl: N[] = [];
    return {
      node: (
        <div className={`sn-utsagn ${e.bakgrunn ?? "slor"}`}>
          <div className="sn-utsagn-slor" ref={(el) => void (slor = el)} />
          <div className="sn-utsagn-innhold">
            {e.etikett && (
              <div className="sn-etikett" ref={(el) => void (etikett = el)}>
                <i className="sn-prikk" />
                {e.etikett}
              </div>
            )}
            <div className="sn-utsagn-tekst" ref={(el) => void (tekst = el)}>
              {e.ordForOrd
                ? ord.map((o, i) => (
                    <span key={i} className="sn-ord" ref={(el) => void (ordEl[i] = el)}>
                      {o}
                      {i < ord.length - 1 ? " " : ""}
                    </span>
                  ))
                : e.tekst}
            </div>
            {e.under && (
              <div className="sn-utsagn-under" ref={(el) => void (under = el)}>
                {e.under}
              </div>
            )}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        tonInn(slor, t, 0, 0.4);
        glidOpp(etikett, t, 0.15, tk.redusert, { avstand: 10, varighet: 0.5, uskarphet: false });
        if (e.ordForOrd) {
          settStil(tekst, "opacity", "1");
          ord.forEach((_, i) => glidOpp(ordEl[i], t, 0.25 + i * 0.07, tk.redusert, { avstand: 10, varighet: 0.45 }));
        } else glidOpp(tekst, t, 0.25, tk.redusert, { avstand: 14, varighet: 0.6 });
        glidOpp(under, t, 0.85, tk.redusert, { avstand: 10, varighet: 0.6, uskarphet: false });
      },
    };
  },
  tekster: (e) => [{ t: e.fra ?? 0, til: tilSlutt(e), tekst: [e.tekst, e.under].filter(Boolean).join(" "), rolle: "utsagn" }],
};

/* =====================================================================
   tekst
   ===================================================================== */

const tekst: Primitiv<Tekst> = {
  type: "tekst",
  standard: { inn: { type: "glid", varighet: 0.35, avstand: 10, kurve: "ut" }, ut: { type: "ton", varighet: 0.25 }, plass: "midt" },
  bygg(e, k) {
    const stil = e.stil ?? "brodtekst";
    const justering = e.justering ?? (stil === "brodtekst" || stil === "mono" ? "venstre" : "midt");
    return {
      node: (
        <div className={`sn-tekst ${stil} ${justering}`}>
          <div className="sn-tekst-innhold" {...k.ankerProps("tekst")}>
            {stil === "etikett" && <i className="sn-prikk" />}
            {e.tekst}
          </div>
        </div>
      ),
      tegn() {},
    };
  },
};

/* =====================================================================
   ikon
   ===================================================================== */

const IKONER = Ikoner as unknown as Record<string, (p: { str?: number; strokeWidth?: number }) => ReactNode>;
const ikonnavn = () => Object.keys(IKONER).filter((n) => n.startsWith("Ikon")).map((n) => n.slice(4));
const LOGO = new URL("../../assets/logo.svg", import.meta.url).href;

const FARGEROLLER: readonly Fargerolle[] = ["primar", "dempet", "ok", "varsel", "signal"];

const ikon: Primitiv<Ikon> = {
  type: "ikon",
  standard: { inn: { type: "skaler", varighet: 0.3, kurve: "pop" }, ut: { type: "ton", varighet: 0.2 }, plass: "midt" },
  bygg(e, k) {
    const str = e.storrelse ?? 96;
    const farge = FARGEROLLER.includes(e.farge as Fargerolle) ? e.farge! : "primar";
    let bilde: ReactNode;
    if (e.navn === "logo") bilde = <img className="sn-logo" src={LOGO} width={str * 1.5} height={str * 1.5} alt="" />;
    else {
      const Komp = IKONER[`Ikon${e.navn}`];
      if (typeof Komp === "function") bilde = <Komp str={str} strokeWidth={1.5} />;
      else {
        const mente = forslag(e.navn, ikonnavn());
        k.meld(`Fant ikke ikonet «${e.navn}».${mente ? ` Mente du «${mente}»?` : ""}`);
        bilde = <Ikoner.IkonInfo str={str} strokeWidth={1.5} />;
      }
    }
    return {
      node: (
        <div className={`sn-ikon farge-${farge}${e.navn === "logo" ? " logo" : ""}`}>
          <span className="sn-ikon-sirkel" style={{ width: str * 1.75, height: str * 1.75 }} {...k.ankerProps("ikon")}>
            {bilde}
          </span>
          {e.tekst && <span className="sn-ikon-tekst sn-linje">{e.tekst}</span>}
        </div>
      ),
      tegn() {},
    };
  },
};

/* =====================================================================
   steg
   ===================================================================== */

const steg: Primitiv<Steg> = {
  type: "steg",
  standard: { inn: "ingen", ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const retning = e.retning ?? "kolonne";
    const liten = e.storrelse === "liten";
    const n = Math.max(1, e.punkter.length);
    const MELLOM = retning === "rad" ? (liten ? 20 : 32) : liten ? 12 : 20;
    let markering: N = null;
    const rader: N[] = [];
    const nr: N[] = [];
    const haker: N[] = [];
    const aktiv = (e.aktiv ?? []).slice().sort((a, b) => a.t - b.t);
    const ferdig = (e.ferdig ?? []).slice().sort((a, b) => a.t - b.t);
    return {
      node: (
        <div className={`sn-steg ${retning}${liten ? " liten" : ""}`}>
          <div className="sn-steg-liste" style={{ gap: MELLOM, ["--n" as string]: n }}>
          <div
            className="sn-steg-markering"
            ref={(el) => void (markering = el)}
            style={retning === "rad" ? { width: `calc((100% - ${(n - 1) * MELLOM}px) / ${n})` } : undefined}
          />
          {e.punkter.map((p, i) => (
            <div key={i} className="sn-steg-punkt" {...k.ankerProps(`steg:${i + 1}`, (el) => (rader[i] = el))}>
              <span className="sn-steg-nr">
                <span className="sn-steg-tall" ref={(el) => void (nr[i] = el)}>
                  {i + 1}
                </span>
                <Hake ref={(el) => void (haker[i] = el)} />
              </span>
              <span className="sn-steg-tekst">{p}</span>
            </div>
          ))}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT - (e.fra ?? 0);
        e.punkter.forEach((_, i) => glidOpp(rader[i], t, i * 0.12, tk.redusert, { avstand: 8, varighet: 0.4, uskarphet: false }));
        // Aktiv markering glir mellom stegene (0,4 s).
        let pos = -1;
        let forrige = -1;
        let fraT = -Infinity;
        for (const a of aktiv) {
          if (a.t > lokalT) break;
          forrige = pos;
          pos = a.indeks;
          fraT = a.t;
        }
        let o = 0;
        let x = pos;
        if (pos >= 0) {
          const p = tk.redusert ? 1 : kurve("cubic", seg(lokalT, fraT, fraT + 0.4));
          if (forrige >= 0) x = lerp(forrige, pos, p);
          o = forrige >= 0 ? 1 : kurve("sine", seg(lokalT, fraT, fraT + 0.3));
        }
        settStil(markering, "opacity", o.toFixed(4));
        const akse = retning === "rad" ? "X" : "Y";
        settStil(markering, "transform", `translate${akse}(calc(${(Math.max(0, x) * 100).toFixed(3)}% + ${(Math.max(0, x) * MELLOM).toFixed(2)}px))`);
        e.punkter.forEach((_, i) => {
          settKlasse(rader[i], "aktiv", pos === i);
          const f = ferdig.find((x) => x.indeks === i && x.t <= lokalT);
          const fp = f ? (tk.redusert ? 1 : kurve("ut", seg(lokalT, f.t, f.t + 0.35))) : 0;
          settKlasse(rader[i], "ferdig", !!f);
          settStil(nr[i], "opacity", (1 - fp).toFixed(4));
          tegnFraVenstre(haker[i], fp);
        });
      },
    };
  },
  tekster: (e) => e.punkter.map((p) => ({ t: e.fra ?? 0, til: tilSlutt(e), tekst: p, rolle: "punkt" as const })),
};

/* =====================================================================
   sjekkliste
   ===================================================================== */

function Merkeikon({ merke, ref }: { merke: Merke; ref: (el: SVGSVGElement | null) => void }) {
  if (merke === "hake") return <Hake ref={ref} />;
  if (merke === "kryss") return <Kryss ref={ref} />;
  if (merke === "punkt")
    return (
      <svg className="sn-hake" viewBox="0 0 24 24" aria-hidden="true" ref={ref}>
        <circle cx="12" cy="12" r="3.2" />
      </svg>
    );
  return <svg className="sn-hake" viewBox="0 0 24 24" aria-hidden="true" ref={ref} />;
}

const sjekkliste: Primitiv<Sjekkliste> = {
  type: "sjekkliste",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const rader: N[] = [];
    const merker: N[] = [];
    const ikoner: N[] = [];
    return {
      node: (
        <div className="sn-sjekkliste">
          {e.tittel && <div className="sn-sl-tittel sn-linje">{e.tittel}</div>}
          <div className="sn-sl-punkter">
            {e.punkter.map((p, i) => (
              <div key={i} className={`sn-sl-punkt ${p.merke}`} {...k.ankerProps(`punkt:${i}`, (el) => (rader[i] = el))}>
                <span className="sn-sl-merke" ref={(el) => void (merker[i] = el)}>
                  <Merkeikon merke={p.merke} ref={(el) => void (ikoner[i] = el)} />
                </span>
                <span className="sn-sl-tekst">{p.tekst}</span>
              </div>
            ))}
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        e.punkter.forEach((p, i) => {
          glidOpp(rader[i], lokalT, p.t, tk.redusert, { avstand: 8, varighet: 0.35, uskarphet: false });
          const q = seg(lokalT, p.t + 0.1, p.t + 0.45);
          settStil(merker[i], "transform", tk.redusert || q >= 1 || q <= 0 ? "none" : `scale(${lerp(0.9, 1, kurve("pop", q)).toFixed(4)})`);
          tegnFraVenstre(ikoner[i], tk.redusert ? (lokalT >= p.t ? 1 : 0) : kurve("ut", q));
        });
      },
    };
  },
  tekster: (e) => e.punkter.map((p) => ({ t: p.t, til: tilSlutt(e), tekst: p.tekst, rolle: "punkt" as const })),
};

/* =====================================================================
   stempel
   ===================================================================== */

/**
 * Hvor stempelet står ved ankeret b (verdens-sp), som transform før rotasjonen. «hjorne» (standard): over ankerets
 * øvre høyre hjørne. «inni»: innenfor det øvre høyre hjørnet. «over»/«under»: midt over/under. «hoyre»/«venstre»: ved
 * siden av, midt på høyden.
 */
export function stempelPlass(b: [number, number, number, number], side: Stempel["side"] = "hjorne"): string {
  const f = (n: number) => n.toFixed(2);
  const [x, y, w, h] = b;
  switch (side) {
    case "inni":
      return `translate(${f(x + w - 12)}px, ${f(y + 12)}px) translate(-100%, 0) `;
    case "over":
      return `translate(${f(x + w / 2)}px, ${f(y - 14)}px) translate(-50%, -100%) `;
    case "under":
      return `translate(${f(x + w / 2)}px, ${f(y + h + 14)}px) translate(-50%, 0) `;
    case "hoyre":
      return `translate(${f(x + w + 18)}px, ${f(y + h / 2)}px) translate(0, -50%) `;
    case "venstre":
      return `translate(${f(x - 18)}px, ${f(y + h / 2)}px) translate(-100%, -50%) `;
    default:
      return `translate(${f(x + w)}px, ${f(y)}px) translate(-88%, -42%) `;
  }
}

const stempel: Primitiv<Stempel> = {
  type: "stempel",
  standard: { inn: "ingen", ut: { type: "ton", varighet: 0.3 }, plass: [1320, 120, 440, 160] },
  maler: (e) => (e.mal ? [e.mal] : []),
  bygg(e, k) {
    const farge = e.farge ?? (/kontroll|godkj|✓/i.test(e.tekst) ? "ok" : "dempet");
    let el: N = null;
    return {
      node: (
        <div className={`sn-stempel-plass${e.mal ? " mal" : ""}`}>
          <div className={`sn-stempel ${farge} sn-linje`} {...k.ankerProps("stempel", (x) => (el = x))}>
            {e.tekst}
          </div>
        </div>
      ),
      tegn(lokalT, tk: Tegnekontekst) {
        const t = lokalT - (e.fra ?? 0);
        const p = seg(t, 0, 0.25);
        const s = tk.redusert ? 1 : lerp(1.15, 1, kurve("ut", p));
        settStil(el, "opacity", kurve("ut", p).toFixed(4));
        let flytt = "";
        if (e.mal) {
          const b = tk.mal?.(e.mal);
          if (!b) {
            settStil(el, "opacity", "0");
            return;
          }
          flytt = stempelPlass(b, e.side);
        }
        settStil(el, "transform", `${flytt}rotate(-4deg) scale(${s.toFixed(4)})`);
      },
    };
  },
};

/* =====================================================================
   gruppe
   ===================================================================== */

/** Bygger et barn uten motor (tester og forhåndsvisning): rett fra registeret, uten omslag. */
function byggBarnLokalt(b: Snuttelement, k: Byggekontekst): { node: ReactNode; tegn(lokalT: Sek, tk: Tegnekontekst): void } {
  const p = hentPrimitiv(b.type) as Primitiv<Snuttelement> | undefined;
  if (!p)
    return {
      node: (
        <div className="sn-mangler">
          <span className="sn-mangler-type">{b.type}</span>
        </div>
      ),
      tegn() {},
    };
  return p.bygg(b, { ...k, id: b.id ?? k.id, anker: (navn, el) => k.anker(navn, el) });
}

const gruppe: Primitiv<Gruppe> = {
  type: "gruppe",
  standard: { inn: "ingen", ut: "ingen", plass: "midt" },
  bygg(e, k) {
    const barn = e.barn.map((b) => (k.byggBarn ? k.byggBarn(b) : byggBarnLokalt(b, k)));
    return {
      node: (
        <div className={`sn-gruppe ${e.retning ?? "rad"} ${e.justering ?? "midt"}`} style={{ gap: e.mellomrom ?? 48 }}>
          {barn.map((b, i) => (
            <div key={i} className="sn-gruppe-celle">
              {b.node}
            </div>
          ))}
        </div>
      ),
      tegn(lokalT, tk) {
        for (const b of barn) b.tegn(lokalT, tk);
      },
    };
  },
  tekster(e) {
    return e.barn.flatMap((b) => {
      const p = hentPrimitiv(b.type) as Primitiv<Snuttelement> | undefined;
      try {
        return p?.tekster?.(b) ?? [];
      } catch {
        return [];
      }
    });
  },
};

registrer(tittelkort, sluttkort, personkort, tidshopp, bildetekst, utsagn, tekst, ikon, steg, sjekkliste, stempel, gruppe);
