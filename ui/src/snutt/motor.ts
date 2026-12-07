/* =====================================================================
   Motoren: lagMotor(snutt, rot) bygger alle scenene én gang (én React-rot, ingen re-render),
   måler ankerne når fontene og bildene er klare, og tegner med tegn(t).

   tegn(t) er en ren funksjon av t: samme bilde for samme t, uansett hva som ble tegnet før.
   Ingen timere, ingen CSS-animasjoner (snutt.css slår dem av i scenen), ingen tilfeldighet uten frø.
   Per bilde skrives bare transform, opacity, clip-path, mask, display, klasser og tekst.

   Scener og overganger: overgangen hører til scenen som kommer inn og varer de første
   `varighet` sekundene av den. Imens står forrige scene frosset på sitt siste tidspunkt under.
   ===================================================================== */

import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "./primitiver/index";
import type { Element, Overgang, Scene, Sek, Snutt } from "./format";
import { hentPrimitiv, type Primitivtekst } from "./primitiv";
import { ankomst, clamp, overgangFor, overgangsverdier, sceneVed, scenetider } from "./tid";
import { maalKamera, tilVerden, type Verdensmatrise } from "./kamera";
import { innenfor, midten, type Boks } from "./regioner";
import { aktivTekst, lagTranskripsjon, lagVtt, samleTekster, type Sportekst, type Transkripsjon } from "./tekstspor";
import { forhandslastNatt } from "./natt";
import { gardinMaske } from "./omslag";
import { sceneTre, sek, Sceneinstans, type Funn } from "./scene";
import { settStil, settSynlig } from "./stil";
import { ankerRekt, klippetBort } from "./ankerrekt";

export type { Funn };
export { gardinMaske };

export interface Motorvalg {
  modus?: "spiller" | "render" | "forfatter";
  /** Smal spiller: bildetekstene ut av scenen og verdenen skaleres 1,1. */
  smal?: boolean;
  redusert?: boolean;
  /** Tittelkortets to små linjer («1 · Kom i gang», «Film 1 av 2»). */
  overtittel?: string;
  teller?: string;
  /** 2560 ved eksport. */
  nattOpplosning?: 1600 | 2560;
  /** false = ingen peker (stillbilder ved redusert bevegelse). Standard true. */
  peker?: boolean;
}

export interface Klikk {
  /** Global tid for trykket. */
  t: Sek;
  scene: string;
  mal: string | null;
  /** Traff pekeren ankeret? null = kunne ikke kontrolleres (punkt, eller ankeret venter på en primitiv). */
  treff: boolean | null;
  /** Det som ligger over pekerspissen ved klikket (elementsFromPoint, bare på render-siden), eller null. */
  skjultBak?: string | null;
}

export interface Motor {
  readonly snutt: Snutt;
  readonly varighet: number;
  /** Fonter og bilder er lastet, ankerne er målt og første bilde er tegnet. */
  readonly klar: Promise<void>;
  /** Røde feil som tekst (manglende ankere, ukjente typer, pekeren bommer). Oppdateres frem til klar. */
  readonly feil: string[];
  /** Alle funn: feil og «mangler» (primitiver som ikke er laget ennå). */
  readonly funn: Funn[];
  /** Råd til forfatteren som ikke er feil (gule i kontaktarket), for eksempel et kamerahold der ankeret flytter seg. */
  readonly advarsler: Funn[];
  tegn(t: number): void;
  settValg(v: { smal?: boolean; redusert?: boolean; peker?: boolean }): void;
  /** Kalles når aktiv tekst (bildetekst/utsagn) skifter – til tekstlinjen i smal visning. */
  vedTekst(f: (tekst: string | null) => void): () => void;
  aktivTekst(t: number): string | null;
  tekster(): Sportekst[];
  transkripsjon(): Transkripsjon;
  vtt(): string;
  scener(): { id: string; start: Sek; slutt: Sek; natt: boolean }[];
  /** Alle klikk (også grip) med treff, når klar. */
  klikk(): Klikk[];
  /** Tegner t og gir feilene i akkurat det bildet (overflyt, bildetekst over 2 linjer, utenfor scenen). */
  sjekk(t: number): Funn[];
  fjern(): void;
}

/** Overgangen inn i en scene, med redusert bevegelse: gardin og skyv blir toning. */
function overgang(scene: Scene, forrige: Scene | undefined, redusert: boolean): Required<Overgang> {
  const o = overgangFor(scene, forrige);
  if (redusert && (o.type === "gardin" || o.type === "skyv")) return { type: "ton", varighet: Math.min(o.varighet, 0.4) };
  return o;
}

export function lagMotor(snutt: Snutt, rot: HTMLElement, valg: Motorvalg = {}): Motor {
  const modus = valg.modus ?? "spiller";
  let smal = !!valg.smal;
  let redusert = !!valg.redusert;
  let peker = valg.peker !== false;
  const oppl = valg.nattOpplosning ?? 1600;
  const funn: Funn[] = [];
  const feil: string[] = [];
  const advarsler: Funn[] = [];
  const leggTil = (f: Funn) => {
    funn.push(f);
    if (f.niva === "feil") feil.push(f.tekst);
  };

  const tider = scenetider(snutt.scener);
  const varighet = snutt.varighet;
  const scener = snutt.scener.map((sc, i) => new Sceneinstans(sc, i, tider[i], { modus, overtittel: valg.overtittel, teller: valg.teller, nattOpplosning: oppl, funn: leggTil }));
  let overganger = snutt.scener.map((sc, i) => overgang(sc, snutt.scener[i - 1], redusert));

  rot.classList.add("sn-scene");
  rot.setAttribute("aria-hidden", "true");
  const root: Root = createRoot(rot);
  flushSync(() => root.render(sceneTre(scener)));

  const teksterFor = (e: Element) => {
    const p = hentPrimitiv(e.type) as { tekster?: (x: Element) => Primitivtekst[] } | undefined;
    return p?.tekster?.(e);
  };
  const tekstliste = samleTekster(snutt, teksterFor);
  const lyttere = new Set<(tekst: string | null) => void>();
  let sisteTekst: string | null | undefined;
  let sisteT = 0;
  let fjernet = false;
  const klikkliste: Klikk[] = [];

  /** Boksen til en node i verdenskoordinater, gitt verdenens matrise. null når noden ikke vises. */
  const maal = (el: Element_, m: Verdensmatrise): Boks | null => {
    const r = ankerRekt(el);
    if (r.width < 0.01 && r.height < 0.01) return null;
    // Et barn i en gruppe som ikke er kommet ennå, har plassen sin, men er usynlig (visibility: hidden).
    if (getComputedStyle(el).visibility === "hidden") return null;
    const o = rot.getBoundingClientRect();
    const skala = o.width / 1920 || 1;
    const [x0, y0] = tilVerden(m, (r.left - o.left) / skala, (r.top - o.top) / skala);
    const [x1, y1] = tilVerden(m, (r.right - o.left) / skala, (r.bottom - o.top) / skala);
    return [x0, y0, x1 - x0, y1 - y0];
  };

  function tegnScene(s: Sceneinstans, lokalT: Sek, kameraAv = false) {
    s.tegn(lokalT, { globalT: s.start + lokalT, smal: kameraAv ? false : smal, redusert: kameraAv ? false : redusert, kameraAv, utenPeker: !peker, maal });
  }

  function tegn(tt: number) {
    if (fjernet) return;
    const t = clamp(Number.isFinite(tt) ? tt : 0, 0, varighet);
    sisteT = t;
    if (!scener.length) return;
    const i = sceneVed(tider, t);
    const s = scener[i];
    const lokalT = Math.min(t - s.start, s.scene.varighet);
    const ov = overganger[i];
    const iOvergang = i > 0 && ov.type !== "kutt" && ov.varighet > 0 && lokalT < ov.varighet;
    scener.forEach((x, j) => settSynlig(x.lagEl, j === i || (iOvergang && j === i - 1)));
    if (iOvergang) {
      const forrige = scener[i - 1];
      const v = overgangsverdier(ov.type, lokalT / ov.varighet);
      settStil(forrige.lagEl, "opacity", v.gammel >= 0.999 ? "1" : v.gammel.toFixed(4));
      settStil(forrige.lagEl, "transform", "none");
      settStil(forrige.lagEl, "mask-image", "none");
      settStil(forrige.lagEl, "-webkit-mask-image", "none");
      tegnScene(forrige, forrige.scene.varighet);
      settStil(s.lagEl, "opacity", v.ny >= 0.999 ? "1" : v.ny.toFixed(4));
      settStil(s.lagEl, "transform", v.nyY > 0.01 ? `translateY(${v.nyY.toFixed(2)}px)` : "none");
      const maske = v.gardin !== undefined ? gardinMaske(v.gardin, s.natt) : "none";
      settStil(s.lagEl, "mask-image", maske);
      settStil(s.lagEl, "-webkit-mask-image", maske);
    } else {
      settStil(s.lagEl, "opacity", "1");
      settStil(s.lagEl, "transform", "none");
      settStil(s.lagEl, "mask-image", "none");
      settStil(s.lagEl, "-webkit-mask-image", "none");
    }
    tegnScene(s, lokalT);
    const tekst = aktivTekst(tekstliste, t);
    if (tekst !== sisteTekst) {
      sisteTekst = tekst;
      lyttere.forEach((f) => f(tekst));
    }
  }

  /** Viser bare scenen s (uten overgang), for måling. */
  function tegnForMaling(s: Sceneinstans, lokalT: Sek) {
    scener.forEach((x) => settSynlig(x.lagEl, x === s));
    settStil(s.lagEl, "opacity", "1");
    settStil(s.lagEl, "transform", "none");
    settStil(s.lagEl, "mask-image", "none");
    settStil(s.lagEl, "-webkit-mask-image", "none");
    tegnScene(s, clamp(lokalT, 0, s.scene.varighet), true);
  }

  /** Midten av et anker ved scenetid lokalT, i verdenskoordinater. Mangler det, brukes midten av elementet. */
  function finnAnker(s: Sceneinstans, anker: string, lokalT: Sek, hvor: string, reserveT?: Sek): [number, number] {
    const reserve = (): [number, number] => {
      const b = s.reserveBoks(anker);
      return b ? midten(b) : [960, 540];
    };
    if (!s.ankere.has(anker)) {
      s.meldManglendeAnker(anker, hvor, s.start + lokalT);
      return reserve();
    }
    for (const t of reserveT !== undefined && reserveT !== lokalT ? [lokalT, reserveT] : [lokalT]) {
      tegnForMaling(s, t);
      const b = s.ankerboks(anker, maal);
      if (!b) continue;
      // Pekeren og kameraet skal sikte på noe som vises: ikke en rad som er rullet ut av vinduet eller klippet av en
      // boks. (Uthevinger, piler og stempler kontrolleres i hvert bilde, i sjekkBilde.)
      const el = s.ankere.get(anker);
      if ((hvor.startsWith("peker") || hvor.startsWith("kamera")) && el instanceof Element && klippetBort(el, s.lagEl)) {
        leggTil({ niva: "feil", art: "anker", tekst: `Ankeret «${anker}» er skjult (rullet ut av syne eller klippet) i scenen «${s.id}» (${hvor}).`, scene: s.id, t: s.start + lokalT });
      }
      return midten(b);
    }
    leggTil({ niva: "feil", art: "anker", tekst: `Ankeret «${anker}» er ikke synlig i scenen «${s.id}» (${hvor}).`, scene: s.id, t: s.start + lokalT });
    return reserve();
  }

  /** Måler alle ankere pekeren og kameraet sikter på, og lager banene. */
  function malAlt() {
    for (const s of scener) s.sjekkRegiAnkere();
    for (const s of scener) {
      const nokler = s.scene.peker ?? [];
      const pekermal: ([number, number] | null)[] = [];
      const ankernavn: (string | null)[] = [];
      for (const n of nokler) {
        let p: [number, number] | null = null;
        let navn: string | null = null;
        if (n.handling !== "skjul") {
          if (n.mal) {
            navn = n.mal;
            // Målt ved trykket (der pekeren skal treffe), ellers ved ankomsten.
            p = finnAnker(s, n.mal, n.t, `peker ved ${sek(n.t)}`, ankomst(n));
          } else if (n.punkt) p = [n.punkt[0], n.punkt[1]];
          if (p && n.forskyvning) p = [p[0] + n.forskyvning[0], p[1] + n.forskyvning[1]];
        }
        pekermal.push(p);
        ankernavn.push(navn);
      }
      const kamera = maalKamera(s.scene.kamera, (a, t) => finnAnker(s, a, t, `kamera ved ${sek(t)}`));
      sjekkKamerahold(s, kamera);
      s.settBaner(kamera, pekermal, ankernavn);
    }
  }

  /**
   * To nøkler etter hverandre med samme mål og zoom er et hold: kameraet skal stå stille. Hvert mål måles på sitt
   * tidspunkt, så endrer oppsettet seg imellom (et kort som åpnes, en linje som foldes ut), glir kameraet likevel.
   */
  function sjekkKamerahold(s: Sceneinstans, malt: { t: Sek; x: number; y: number; zoom: number }[]) {
    const nokler = s.scene.kamera ?? [];
    for (let i = 1; i < nokler.length && i < malt.length; i++) {
      const a = nokler[i - 1];
      const b = nokler[i];
      if (!a.mal || a.mal !== b.mal || (a.zoom ?? 1) !== (b.zoom ?? 1) || (a.midt ?? "scene") !== (b.midt ?? "scene")) continue;
      const d = Math.hypot(malt[i].x - malt[i - 1].x, malt[i].y - malt[i - 1].y) * (b.zoom ?? 1);
      if (d > 20) {
        advarsler.push({
          niva: "feil",
          art: "anker",
          scene: s.id,
          t: s.start + a.t,
          tekst: `Kameraet holder på «${a.mal}» fra ${sek(a.t)} til ${sek(b.t)} i scenen «${s.id}», men ankeret flytter seg ${Math.round(d)} sp imellom, så kameraet glir. Bruk fokus, eller flytt nøkkelen til etter at oppsettet har endret seg.`,
        });
      }
    }
  }

  /** Kontrollerer at pekeren står på ankeret i hvert klikk (med kameraet på, slik det vises). */
  function sjekkKlikk() {
    klikkliste.length = 0;
    for (const s of scener) {
      for (const k of s.klikk()) {
        const g = s.start + k.t;
        const k2: Klikk = { t: g, scene: s.id, mal: k.mal, treff: null };
        klikkliste.push(k2);
        if (!k.mal || !s.ankere.has(k.mal)) continue;
        tegn(g);
        const b = s.ankerboks(k.mal, maal);
        const p = s.pekerVed(k.t, redusert);
        if (!b || !p) {
          k2.treff = false;
          leggTil({ niva: "feil", art: "peker", tekst: `Pekeren klikker på «${k.mal}» ved ${sek(k.t)} i scenen «${s.id}», men ankeret vises ikke da.`, scene: s.id, t: g });
          continue;
        }
        k2.treff = innenfor([p.x, p.y], b, 3);
        // På render-siden (kontaktarket): ligger noe over pekerspissen, ser ikke seeren klikket.
        if (modus === "render") {
          k2.skjultBak = s.pekerDekket();
          if (k2.skjultBak) leggTil({ niva: "feil", art: "peker", tekst: `Pekeren klikker på «${k.mal}» ved ${sek(k.t)} i scenen «${s.id}», men pekerspissen er skjult bak ${k2.skjultBak}.`, scene: s.id, t: g });
        }
        if (!k2.treff) {
          const dx = p.x < b[0] ? b[0] - p.x : p.x > b[0] + b[2] ? p.x - b[0] - b[2] : 0;
          const dy = p.y < b[1] ? b[1] - p.y : p.y > b[1] + b[3] ? p.y - b[1] - b[3] : 0;
          leggTil({ niva: "feil", art: "peker", tekst: `Pekeren bommer på «${k.mal}» ved ${sek(k.t)} i scenen «${s.id}» (${Math.round(Math.hypot(dx, dy))} sp utenfor).`, scene: s.id, t: g });
        }
      }
    }
  }

  async function ventFonter() {
    const fonter = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonter) return;
    const prov = "Aa Ææ Øø Åå 0123 –«»";
    await Promise.all(
      ['400 24px "Inter Variable"', '700 24px "Inter Variable"', '400 24px "IBM Plex Mono"', '500 24px "IBM Plex Mono"'].map((f) => fonter.load(f, prov).catch(() => [])),
    );
    await fonter.ready;
  }

  async function ventBilder() {
    const bilder = Array.from(rot.querySelectorAll("img"));
    await Promise.all(bilder.map((b) => (b.complete && b.naturalWidth ? Promise.resolve() : b.decode().catch(() => undefined))));
  }

  const klar = (async () => {
    await ventFonter();
    await Promise.all([scener.some((s) => s.natt) ? forhandslastNatt(oppl) : Promise.resolve(), ventBilder()]);
    if (fjernet) return;
    const t0 = sisteT;
    for (const s of scener) s.nullstillMal();
    malAlt();
    sjekkKlikk();
    tegn(t0);
  })();

  return {
    snutt,
    varighet,
    klar,
    feil,
    funn,
    advarsler,
    tegn,
    settValg(v) {
      if (v.smal !== undefined) smal = v.smal;
      if (v.peker !== undefined) peker = v.peker;
      if (v.redusert !== undefined) {
        redusert = v.redusert;
        overganger = snutt.scener.map((sc, i) => overgang(sc, snutt.scener[i - 1], redusert));
      }
      tegn(sisteT);
    },
    vedTekst(f) {
      lyttere.add(f);
      return () => lyttere.delete(f);
    },
    aktivTekst: (t) => aktivTekst(tekstliste, t),
    tekster: () => tekstliste.slice(),
    transkripsjon: () => lagTranskripsjon(snutt, tekstliste),
    vtt: () => lagVtt(tekstliste),
    scener: () => scener.map((s) => ({ id: s.id, start: s.start, slutt: s.slutt, natt: s.natt })),
    klikk: () => klikkliste.slice(),
    sjekk(t) {
      tegn(t);
      const i = sceneVed(tider, sisteT);
      const s = scener[i];
      return s ? s.sjekkBilde(sisteT - s.start, sisteT) : [];
    },
    fjern() {
      fjernet = true;
      root.unmount();
    },
  };
}


type Element_ = HTMLElement | SVGElement;
