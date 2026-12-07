/** @jsxRuntime automatic */
/* =====================================================================
   Kort og vinduer: kort, varsel, lovkort og appvindu.

   Ankere:
   - kort: kort
   - varsel: varsel
   - lovkort: kort, ledd:N, uthev:N, lovdata (og kopier i dialogen)
   - appvindu: adresse, sok, innhold, felt:N, rad:N, knapp:<tekst>
   Animasjoner:
   - kort: løft inn (0,5 s utmyk). «lapp» er gul (--markering) og vippet −2°, «merknad» er --flate-2 med ⓘ i --dempet.
   - varsel: glir 24 sp inn fra høyre og tones inn (0,4 s ut), glir 16 sp mot høyre ut (0,3 s).
   - lovkort: «dialog» løftes som paragrafvisningen i Lovsøk (skala 0,965 → 1 og ton, 0,28 s ut), med appens egne klasser.
     «kort» glir 24 sp inn fra høyre (0,5 s utmyk). Uthevingen sveiper som en markørpenn (0,5 s).
   - appvindu: nøytral grå krom uten produktnavn. Felt fylles tegn for tegn (30 tegn/s), rader kommer én og én,
     knappen trykkes (0,12 s). Nettleser: adresselinje i IBM Plex Mono. Dialog: 520 sp bred, midt i plassen.
   ===================================================================== */

import type { ReactNode } from "react";
import * as Ikoner from "../../komponenter/Ikoner";
import { IkonHoyre, IkonInfo, IkonKopier, IkonKryss, IkonLas, IkonLov, IkonOppdater, IkonSok, IkonVenstre } from "../../komponenter/Ikoner";
import type { Appvindu, Kort, Lovkort, Paragrafvisning, Sek, Varsel } from "../format";
import { plassBoks } from "../regler";
import { registrer, type Byggekontekst, type Primitiv } from "../primitiv";
import { forslag } from "../skjema";
import { settKlasse, settStil, settTekst } from "../stil";
import { kurve, markorSynlig, seg } from "../tid";
import { Blokker, type N, skrevetTekst, tall, Tekstbok, tegnMerke, tegnTekstbok, trykkKnapp } from "./dokument";
import { Logo } from "./leiv/felles";

type IkonKomp = (p: { str?: number; strokeWidth?: number; className?: string }) => ReactNode;
const IKONER = Ikoner as unknown as Record<string, IkonKomp>;
const ikonnavn = () => Object.keys(IKONER).filter((n) => n.startsWith("Ikon")).map((n) => n.slice(4));

/** Ikonet med navnet («Epost», «Las» …), eller ⓘ og en melding til forfatteren. */
function ikon(navn: string, str: number, meld: (t: string) => void): ReactNode {
  const Komp = IKONER[`Ikon${navn}`];
  if (typeof Komp === "function") return <Komp str={str} strokeWidth={1.6} />;
  const mente = forslag(navn, ikonnavn());
  meld(`Fant ikke ikonet «${navn}».${mente ? ` Mente du «${mente}»?` : ""}`);
  return <IkonInfo str={str} strokeWidth={1.6} />;
}

const KORT_INN = { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" } as const;
const KORT_UT = { type: "ton", varighet: 0.3 } as const;

/* =====================================================================
   kort
   ===================================================================== */

const kort: Primitiv<Kort> = {
  type: "kort",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: [660, 340, 600, 360] },
  bygg(e, k) {
    const stil = e.stil ?? "standard";
    return {
      node: (
        <div className={`sn-kortplass s-${stil}`}>
          <div className={`sn-kort s-${stil}`} {...k.ankerProps("kort")}>
            {stil === "merknad" ? (
              <span className="sn-kort-info">
                <IkonInfo str={34} strokeWidth={1.7} />
              </span>
            ) : (
              e.ikon && <span className="sn-kort-ikon">{ikon(e.ikon, 34, k.meld)}</span>
            )}
            <div className="sn-kort-innhold">
              {e.etikett && <div className="sn-kort-etikett sn-linje">{e.etikett}</div>}
              <div className="sn-kort-tittel">{e.tittel}</div>
              {e.tekst && <div className="sn-kort-tekst">{e.tekst}</div>}
            </div>
          </div>
        </div>
      ),
      tegn() {},
    };
  },
  tekster: () => [],
};

/* =====================================================================
   varsel
   ===================================================================== */

const varsel: Primitiv<Varsel> = {
  type: "varsel",
  standard: {
    inn: { type: "glid", side: "hoyre", avstand: 24, varighet: 0.4, kurve: "ut" },
    ut: { type: "glid", side: "hoyre", avstand: 16, varighet: 0.3 },
    // Litt høyere enn reserveplassen (1400, 56, 424, 136), så tittelen og teksten får to linjer hver.
    plass: [1376, 56, 448, 184],
  },
  bygg(e, k) {
    const app = e.app ?? "Leiv";
    return {
      node: (
        <div className="sn-varselplass">
          <div className="sn-varsel" {...k.ankerProps("varsel")}>
            <span className="sn-varsel-ikon">{app === "Leiv" ? <Logo str={40} /> : <span className="sn-varsel-app">{app.slice(0, 1).toUpperCase()}</span>}</span>
            <span className="sn-varsel-innhold">
              <span className="sn-varsel-hode">
                <span className="sn-varsel-appnavn sn-linje">{app}</span>
                <span className="sn-varsel-naa">nå</span>
              </span>
              <span className="sn-varsel-tittel" data-sn-flyt="">
                {e.tittel}
              </span>
              {e.tekst && (
                <span className="sn-varsel-tekst" data-sn-flyt="">
                  {e.tekst}
                </span>
              )}
            </span>
          </div>
        </div>
      ),
      tegn() {},
    };
  },
  tekster: () => [],
};

/* =====================================================================
   lovkort
   ===================================================================== */

const erArtikkel = (p: string) => /^(artikkel|art\.)/i.test(p.trim());

const ORDENSTALL = ["første", "andre", "tredje", "fjerde", "femte", "sjette", "sjuende", "åttende", "niende", "tiende", "ellevte", "tolvte"];
/** «femte ledd», «femte og sjette ledd», «femte til åttende ledd». Tall over tolv skrives med siffer. */
export function leddtekst(leddnr: number | undefined, antall: number): string {
  if (!leddnr || leddnr < 1) return "";
  const ord = (n: number) => ORDENSTALL[n - 1] ?? `${n}.`;
  const siste = leddnr + Math.max(1, antall) - 1;
  if (siste === leddnr) return `${ord(leddnr)} ledd`;
  return `${ord(leddnr)} ${siste === leddnr + 1 ? "og" : "til"} ${ord(siste)} ledd`;
}
/**
 * Tittelen i paragrafvisningen, som Lovsok.tsx: `${korttittel || lov} ${paragraf}`, der korttittel er «Offentleglova – offl»
 * når loven har en kortform. Uten kortform: «Offentleglova § 14».
 */
export const paragraftittel = (p: Pick<Paragrafvisning, "lov" | "paragraf" | "kort">) =>
  `${p.kort ? `${p.lov} – ${p.kort}` : p.lov} ${erArtikkel(p.paragraf) ? p.paragraf : `§ ${p.paragraf}`}`;

/** Merket foran et punkt, som i Lovdata og appen (lovtekst.ts): «a.», «b.» … eller «1.», «2.» … */
export const punktmerke = (nummerering: "a" | "1" | undefined, j: number) => (nummerering === "1" ? `${j + 1}.` : `${String.fromCharCode(97 + j)}.`);

/**
 * Leddene med utheving (gul markør) som ankere. Brukes av begge variantene.
 * I et ledd med punkter markerer en utheving uten `tekst` alle punktene (ankeret er leddet), og en utheving med `tekst`
 * markerer teksten i punktet som inneholder den.
 */
function byggLedd(p: Lovkort, k: Pick<Byggekontekst, "ankerProps" | "meld">, vis: number[], klasser: { ledd: string; punkt: string; punktmerke: string }) {
  const uthev: { el: N; u: NonNullable<Lovkort["uthev"]>[number] }[] = [];
  const noder = vis.map((i) => {
    const l = p.ledd[i];
    if (l === undefined) return null;
    if (typeof l !== "string") {
      const merker = (p.uthev ?? []).map((u, n) => ({ u, n })).filter((x) => x.u.ledd === i);
      const iPunkt = merker.map((x) => ({ ...x, j: x.u.tekst ? l.punkter.findIndex((y) => y.includes(x.u.tekst!)) : -1 }));
      for (const x of iPunkt) if (x.u.tekst && x.j < 0) k.meld(`Fant ikke «${x.u.tekst}» i punktene i ledd ${i + 1} av ${paragraftittel(p)}.`);
      const alle = iPunkt.filter((x) => !x.u.tekst);
      const leddAnker = k.ankerProps(`ledd:${i}`);
      const helAnker = alle.map((x) => k.ankerProps(`uthev:${x.n}`));
      return (
        <p key={i} className={klasser.ledd} data-anker={leddAnker["data-anker"]} ref={(el) => [leddAnker, ...helAnker].forEach((a) => a.ref(el))}>
          {l.punkter.map((x, j) => {
            let tekst: ReactNode = x;
            const f = iPunkt.find((y) => y.j === j);
            if (f) {
              const pos = x.indexOf(f.u.tekst!);
              const rad = { el: null as N, u: f.u };
              uthev.push(rad);
              tekst = (
                <>
                  {x.slice(0, pos)}
                  <span className="sn-merk m-gul" {...k.ankerProps(`uthev:${f.n}`, (el) => (rad.el = el))}>
                    {f.u.tekst}
                  </span>
                  {x.slice(pos + f.u.tekst!.length)}
                </>
              );
            }
            for (const y of alle) {
              const rad = { el: null as N, u: y.u };
              uthev.push(rad);
              tekst = (
                <span className="sn-merk m-gul" ref={(el) => void (rad.el = el)}>
                  {tekst}
                </span>
              );
            }
            return (
              <span key={j} className={klasser.punkt}>
                <span className={klasser.punktmerke}>{punktmerke(l.nummerering, j)}</span>
                <span>{tekst}</span>
              </span>
            );
          })}
        </p>
      );
    }
    let innhold: ReactNode = l;
    const merker = (p.uthev ?? []).map((u, n) => ({ u, n })).filter((x) => x.u.ledd === i);
    // Uthevingene i dette leddet, i rekkefølge i teksten.
    const funn = merker
      .map((x) => ({ ...x, del: x.u.tekst ?? l, pos: l.indexOf(x.u.tekst ?? l) }))
      .filter((x) => {
        if (x.pos < 0) k.meld(`Fant ikke «${x.del}» i ledd ${i + 1} av ${paragraftittel(p)}.`);
        return x.pos >= 0;
      })
      .sort((x, y) => x.pos - y.pos);
    if (funn.length) {
      const biter: ReactNode[] = [];
      let pos = 0;
      for (const f of funn) {
        if (f.pos < pos) continue;
        biter.push(l.slice(pos, f.pos));
        const rad = { el: null as N, u: f.u };
        uthev.push(rad);
        biter.push(
          <span key={f.n} className="sn-merk m-gul" {...k.ankerProps(`uthev:${f.n}`, (el) => (rad.el = el))}>
            {f.del}
          </span>,
        );
        pos = f.pos + f.del.length;
      }
      biter.push(l.slice(pos));
      innhold = biter;
    }
    return (
      <p key={i} className={klasser.ledd} {...k.ankerProps(`ledd:${i}`)}>
        {innhold}
      </p>
    );
  });
  return { noder, uthev };
}

/**
 * Skriftstørrelsen i lovkortet («kort») etter plassen og teksten: 24 sp når det er plass, ned til 18 sp.
 * Får teksten fortsatt ikke plass, vises bare setningene med uthevingen (med «…» foran og bak), ordrett.
 * Grovt anslag (Inter: 0,52 em per tegn). Kontaktarket sier fra om det likevel flyter over.
 */
export function tilpassKort(e: Lovkort, vis: number[]): { e: Lovkort; skrift: number; liten: boolean } {
  const [, , bb, bh] = plassBoks(e.plass ?? "hoyre");
  const liten = bb < 700;
  const ovStr = liten ? 22 : 26;
  const ovLinjer = e.overskrift ? Math.ceil((e.overskrift.length * 0.52 * ovStr) / (bb - 90)) : 0;
  const hode = 36 + 56 + 20 + (liten ? 44 : 57) + (ovLinjer ? 10 + ovLinjer * ovStr * 1.3 : 0) + 20;
  const fot = 20 + 48 + 32;
  const H = bh - hode - fot;
  const W = bb - 90 - 26;
  const tekster = (x: Lovkort) => vis.map((i) => x.ledd[i]).filter((l) => l !== undefined).map((l) => (typeof l === "string" ? [l] : l.punkter));
  const hoyde = (x: Lovkort, f: number) => {
    const ppl = W / (0.52 * f);
    const linjer = tekster(x).reduce((s, deler) => s + deler.reduce((t, d) => t + Math.ceil(d.length / ppl), 0), 0);
    return linjer * 1.55 * f + (vis.length - 1) * 14;
  };
  const prov = (x: Lovkort) => [24, 22, 20, 19, 18].find((f) => hoyde(x, f) <= H);
  let f = prov(e);
  if (f) return { e, skrift: f, liten };
  // Utdrag: setningene som overlapper uthevingene i hvert ledd.
  const ledd = e.ledd.map((l, i) => {
    if (typeof l !== "string" || !vis.includes(i)) return l;
    const deler = (e.uthev ?? []).filter((u) => u.ledd === i && u.tekst).map((u) => [l.indexOf(u.tekst!), l.indexOf(u.tekst!) + u.tekst!.length]).filter(([a]) => a >= 0);
    if (!deler.length) return l;
    const setninger: [number, number][] = [];
    const re = /[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g;
    for (const m of l.matchAll(re)) setninger.push([m.index, m.index + m[0].length]);
    const med = setninger.filter(([a, b]) => deler.some(([x, y]) => x < b && y > a));
    if (!med.length) return l;
    const start = med[0][0];
    const slutt = med[med.length - 1][1];
    return `${start > 0 ? "… " : ""}${l.slice(start, slutt).trim()}${slutt < l.length ? " …" : ""}`;
  });
  const kortere = { ...e, ledd };
  f = prov(kortere) ?? 18;
  return { e: kortere, skrift: f, liten };
}

const lovkort: Primitiv<Lovkort> = {
  type: "lovkort",
  // Bevegelsen avhenger av varianten og tegnes inne i elementet (dialog: skala, kort: glid fra høyre). Omslaget toner.
  standard: { inn: { type: "ton", varighet: 0.28 }, ut: { type: "ton", varighet: 0.25 }, plass: "hoyre" },
  bygg(e, k) {
    const variant = e.variant ?? "dialog";
    // Med leddnr står «femte ledd» etter paragrafen.
    const ledd = leddtekst(e.leddnr, e.ledd.length);
    const tittel = `${paragraftittel(e)}${ledd ? ` ${ledd}` : ""}`;
    let flate: N = null;
    if (!e.kilde) k.meld("lovkort mangler kilde.");
    if (variant === "dialog") {
      const { noder, uthev } = byggLedd(e, k, e.ledd.map((_, i) => i), { ledd: "lo-ledd", punkt: "lo-punkt", punktmerke: "lo-punktmerke" });
      // Paragrafen trenger bredde: skalaen velges så dialogen er minst 640 app-px bred (høyst 1,6 som Leiv-vinduet).
      const [, , bb] = plassBoks(e.plass ?? "hoyre");
      const skala = Math.round(Math.min(1.6, Math.max(1, bb / 640)) * 1000) / 1000;
      return {
        node: (
          <div className="sn-lk-plass">
            <div className="sn-lv sn-lk-dialog" style={{ width: `${100 / skala}%`, height: `${100 / skala}%`, transform: `scale(${skala})` }}>
              <div className="modal lo-modal" {...k.ankerProps("kort", (el) => (flate = el))}>
                <div className="modal-hode">
                  <h3>{tittel}</h3>
                  <span className="knapp tekst ikonknapp liten modal-lukk">
                    <IkonKryss />
                  </span>
                </div>
                <div className="modal-kropp" data-sn-flyt="">
                  {e.overskrift && <h4 className="lo-modal-overskrift">{e.overskrift}</h4>}
                  <div className="lo-tekst">{noder}</div>
                </div>
                <div className="modal-fot">
                  <span className="lo-kilde">{e.fot ?? ""}</span>
                  <span className="knapp tekst liten kopier-knapp" {...k.ankerProps("kopier")}>
                    <IkonKopier str={15} />
                    Kopier
                  </span>
                  <span className="knapp liten" {...k.ankerProps("lovdata")}>
                    Lovdata
                  </span>
                </div>
              </div>
            </div>
          </div>
        ),
        tegn(lokalT, tk) {
          const p = seg(lokalT, e.fra ?? 0, (e.fra ?? 0) + 0.28);
          settStil(flate, "transform", tk.redusert || p >= 1 ? "none" : `scale(${(0.965 + 0.035 * kurve("ut", p)).toFixed(4)})`);
          for (const u of uthev) tegnMerke(u.el, { id: "", t: u.u.t, til: u.u.til, tekst: "", stil: "gul" }, lokalT);
        },
      };
    }
    // «kort»: lovnavn, § n, overskrift, ett utdrag (leddene med utheving, ellers første ledd) og «Lovdata».
    const vis = [...new Set((e.uthev ?? []).map((u) => u.ledd))].filter((i) => i >= 0 && i < e.ledd.length).sort((x, y) => x - y);
    const tilpasset = tilpassKort(e, vis.length ? vis : [0]);
    const { noder, uthev } = byggLedd(tilpasset.e, k, vis.length ? vis : [0], { ledd: "sn-lk-ledd", punkt: "sn-lk-punkt", punktmerke: "sn-lk-punktmerke" });
    return {
      node: (
        <div className={`sn-lk-plass v-kort${tilpasset.liten ? " liten" : ""}`} style={{ ["--sn-lk-skrift" as string]: `${tilpasset.skrift}px` }}>
          <div className="sn-lk-kort" {...k.ankerProps("kort", (el) => (flate = el))}>
            <div className="sn-lk-hode">
              <span className="sn-lk-ikon">
                <IkonLov str={30} />
              </span>
              <span className="sn-lk-lov sn-linje">{e.lov}</span>
            </div>
            <div className="sn-lk-paragraf">
              {erArtikkel(e.paragraf) ? e.paragraf.replace(/^artikkel/i, "Artikkel") : `§ ${e.paragraf}`}
              {ledd && <span className="sn-lk-leddnr"> {ledd}</span>}
            </div>
            {e.overskrift && <div className="sn-lk-overskrift">{e.overskrift}</div>}
            <div className="sn-lk-utdrag" data-sn-flyt="">
              {noder}
            </div>
            <div className="sn-lk-fot">
              <span className="sn-lk-kilde sn-linje">{e.fot ?? ""}</span>
              <span className="sn-lk-knapp" {...k.ankerProps("lovdata")}>
                Lovdata
              </span>
            </div>
          </div>
        </div>
      ),
      tegn(lokalT, tk) {
        const p = kurve("utmyk", seg(lokalT, e.fra ?? 0, (e.fra ?? 0) + 0.5));
        settStil(flate, "transform", tk.redusert || p >= 1 ? "none" : `translateX(${(24 * (1 - p)).toFixed(2)}px)`);
        for (const u of uthev) tegnMerke(u.el, { id: "", t: u.u.t, til: u.u.til, tekst: "", stil: "gul" }, lokalT);
      },
    };
  },
  tekster: () => [],
};

/* =====================================================================
   appvindu
   ===================================================================== */

const appvindu: Primitiv<Appvindu> = {
  type: "appvindu",
  standard: { inn: KORT_INN, ut: KORT_UT, plass: "vindu" },
  bygg(e, k) {
    const a = k.ankerProps;
    const variant = e.variant ?? "app";
    const felt = (e.felt ?? []).map((f) => ({ f, el: null as N, markor: null as N }));
    const rader = (e.rader ?? []).map((r) => ({ r, el: null as N }));
    const knapper = (e.knapper ?? []).map((n) => ({ n, el: null as N }));
    if (e.trykk && !knapper.some((x) => x.n === e.trykk!.knapp)) k.meld(`trykk: fant ikke knappen «${e.trykk.knapp}».`);
    let sokTekst: N = null;
    let sokPlass: N = null;
    const bok = new Tekstbok(a, []);
    const innhold = e.innhold?.length ? Blokker({ blokker: e.innhold, v: { a, bok, fro: k.fro, ankere: false } }) : null;
    const knapperad = (klasse: string) =>
      knapper.length > 0 && (
        <div className={klasse}>
          {knapper.map((x, i) => (
            <span key={i} className="sn-app-knapp" {...a(`knapp:${x.n}`, (el) => (x.el = el))}>
              {x.n}
            </span>
          ))}
        </div>
      );
    // Nettleseren har knappene i siden (ved søkefeltet når det finnes), appen og dialogen i en knapperad nederst.
    const nett = variant === "nettleser";
    const sok = e.sok && (
      <div className="sn-app-sokrad">
        <div className="sn-app-sok" {...a("sok")}>
          <IkonSok str={24} />
          <span className="sn-linje" ref={(el) => void (sokTekst = el)} />
          {/* Ingen plassholder når knappen ved feltet heter «Søk» (ellers står det «Søk Søk» på linjen). */}
          <span className="sn-app-plassholder" ref={(el) => void (sokPlass = el)}>
            {nett && knapper.some((x) => /^søk$/i.test(x.n.trim())) ? "" : "Søk"}
          </span>
        </div>
        {nett && knapperad("sn-app-knapper inline")}
      </div>
    );
    const innholdNode = innhold && (
      <div className="sn-app-innhold" {...a("innhold")}>
        {innhold}
      </div>
    );
    const skjema = felt.length > 0 && (
      <div className="sn-app-skjema">
        {felt.map((x, i) => (
          <label key={i} className="sn-app-felt">
            <span className="sn-app-etikett sn-linje">{x.f.etikett}</span>
            <span className="sn-app-verdi" {...a(`felt:${i}`)}>
              <span className="sn-linje" ref={(el) => void (x.el = el)}>
                {x.f.t === undefined ? x.f.verdi : ""}
              </span>
              <span className="sn-markor" ref={(el) => void (x.markor = el)} style={{ display: "none" }} />
            </span>
          </label>
        ))}
      </div>
    );
    const radliste = rader.length > 0 && (
      <div className="sn-app-rader">
        {rader.map((x, i) => (
          <div key={i} className="sn-app-rad" {...a(`rad:${i}`, (el) => (x.el = el))}>
            {x.r.celler.map((c, j) => (
              <span key={j} className="sn-app-celle sn-linje">
                {c}
              </span>
            ))}
          </div>
        ))}
      </div>
    );
    const kropp = nett ? (
      <>
        {sok}
        {innholdNode}
        {skjema}
        {radliste}
        {!e.sok && knapperad("sn-app-knapper inline")}
      </>
    ) : (
      <>
        {sok}
        {skjema}
        {radliste}
        {innholdNode}
      </>
    );
    return {
      node: (
        <div className={`sn-appplass v-${variant}`}>
          <div className={`sn-app v-${variant}`}>
            <div className="sn-app-krom">
              <span className="sn-app-prikker">
                <i />
                <i />
                <i />
              </span>
              <span className="sn-app-tittel sn-linje">{e.tittel}</span>
            </div>
            {variant === "nettleser" && (
              <div className="sn-app-verktoy">
                <IkonVenstre str={24} />
                <IkonHoyre str={24} className="dempet" />
                <IkonOppdater str={22} />
                <span className="sn-app-adresse" {...a("adresse")}>
                  <IkonLas str={18} />
                  <span className="sn-linje">{e.adresse ?? ""}</span>
                </span>
              </div>
            )}
            <div className="sn-app-kropp">{kropp}</div>
            {!nett && knapperad("sn-app-knapper")}
          </div>
        </div>
      ),
      tegn(lokalT: Sek, tk) {
        const t = lokalT;
        if (e.sok) {
          const s = skrevetTekst(e.sok.tekst, t, e.sok.t, 18, k.fro);
          settTekst(sokTekst, s.tekst);
          settStil(sokPlass, "display", s.tekst ? "none" : "");
        }
        felt.forEach((x, i) => {
          if (x.f.t === undefined) return;
          const s = skrevetTekst(x.f.verdi, t, x.f.t, 30, k.fro + i * 13);
          settTekst(x.el, s.tekst);
          const vis = t >= x.f.t && (!s.ferdig || (s.siden < 0.9 && markorSynlig(s.siden)));
          settStil(x.markor, "display", vis ? "" : "none");
        });
        const fra = e.fra ?? 0;
        rader.forEach((x, i) => {
          const t0 = x.r.t ?? fra + 0.2 + i * 0.08;
          const p = seg(t, t0, t0 + 0.25);
          settStil(x.el, "opacity", tall(kurve("ut", p)));
          settStil(x.el, "transform", tk.redusert || p >= 1 ? "none" : `translateY(${(6 * (1 - kurve("ut", p))).toFixed(2)}px)`);
        });
        for (const x of knapper) {
          trykkKnapp(x.el, t, e.trykk?.knapp === x.n ? e.trykk.t : undefined);
          settKlasse(x.el, "trykket", !!e.trykk && e.trykk.knapp === x.n && t >= e.trykk.t && t < e.trykk.t + 0.12);
        }
        tegnTekstbok(bok, t, k.fro);
      },
    };
  },
  tekster: () => [],
};

registrer(kort, varsel, lovkort, appvindu);
