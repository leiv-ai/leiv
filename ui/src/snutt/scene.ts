/* =====================================================================
   Én scene: lagene (verden med kamera, regi, peker og tekstlaget), elementene med omslag,
   ankerne, kameraet og pekerbanen. Motoren (motor.ts) bygger én Sceneinstans per scene,
   rendrer alle nodene én gang og kaller tegn(lokalT) for hvert bilde.

   Lagene:
     .sn-scenelag            én per scene, display: none når scenen ikke vises
       .sn-natt              natthimmelen (scener med bakgrunn «natt», og scener med tittel- eller sluttkort)
       .sn-verden            kameraets transform: elementene, .sn-regi og pekeren
       .sn-tekstlag          bildetekst, utsagn og personkort: står stille, utenfor kameraet

   Stablingen: verdenen og hvert element i den er egne stablingskontekster (isolation, snutt.css). Elementene har
   z-index = lag, regien 9000 + lag og pekerlaget 10000. Tekstlaget ligger over hele verdenen.

   Rekkefølgen i tegn(): skriv (kamera, elementer, peker) → les (ankerne regien følger) → skriv (regi).
   ===================================================================== */

import { createElement as h, Fragment, type ReactNode } from "react";
import type { Bevegelse, Element, Kurve, Pekernokkel, Scene, Sek } from "./format";
import { PRIMITIVTYPER } from "./regler";
import { hentPrimitiv, type Byggekontekst, type EnhverPrimitiv, type Primitiv, type Tegnekontekst } from "./primitiv";
import { forslag } from "./skjema";
import { settAttributt, settKlasse, settStil, settSynlig, settTekst } from "./stil";
import { froFraTekst, type MaltKameranokkel, type Scenetid } from "./tid";
import { BILDETEKSTSONE, boksFor, boksStil, SIKKER_SONE, SCENE, TEKSTLAGTYPER, utenforScenen, type Boks } from "./regioner";
import { elementtider, flyttVed, iRo, omslagTransform, omslagVed, type Elementtider, type Flyttnokkel } from "./omslag";
import { IDENTITET, kameraMatrise, matriseTransform, type Verdensmatrise } from "./kamera";
import { klikktider, lagPekerbane, pekerVed, PEKERVALG, type Pekerbane, type Pekertilstand } from "./peker";
import { bildetekstTider } from "./tekstspor";
import { lagNatthimmel, type Natthimmel } from "./natt";
import { klippetBort } from "./ankerrekt";

/* ---------- Funn: feil (røde merker) og primitiver som ikke er laget ennå ---------- */

export interface Funn {
  /** «feil» gir rødt merke. «mangler» gjelder primitiver som ikke er laget ennå (grå boks), og er ikke en feil. */
  niva: "feil" | "mangler";
  art: "anker" | "flyt" | "linjer" | "peker" | "ukjent" | "primitiv" | "bygg" | "utenfor";
  tekst: string;
  scene: string;
  /** Global tid (s) funnet gjelder, når det gjelder et tidspunkt. */
  t?: number;
  /** Elementtypen (for «mangler»). */
  type?: string;
}

/** «21,4 s» */
export const sek = (s: number) => `${(Math.round(s * 100) / 100).toString().replace(".", ",")} s`;

/* ---------- Elementinstansene ---------- */

type Node = HTMLElement | SVGElement;
/** DOM-elementet (Element er snuttens elementtype i denne fila). */
type DomEl = globalThis.Element;

export interface Instans {
  e: Element;
  id: string;
  type: string;
  status: "ok" | "mangler" | "ukjent" | "feil";
  primitiv?: EnhverPrimitiv;
  /** «verden» (med kameraet), «regi» (følger ankere, over elementene) eller «tekst» (tekstlaget). */
  lag: "verden" | "regi" | "tekst";
  /** Barn i en gruppe (ingen egen plass; ligger i gruppens flex). */
  barn: boolean;
  boks: Boks;
  tider: Elementtider;
  flytt: Flyttnokkel[];
  maler: string[];
  uskarphet: boolean;
  el: HTMLElement | null;
  tegnInnhold: (lokalT: Sek, tk: Tegnekontekst) => void;
  /** Sist tegnede omslag (null = skjult). */
  omslag: ReturnType<typeof omslagVed>;
}

const STANDARD_MANGLER = { inn: { type: "ton", varighet: 0.3 } as Bevegelse, ut: { type: "ton", varighet: 0.3 } as Bevegelse, plass: "midt" as const };
const KJENTE = new Set<string>(PRIMITIVTYPER);
/** Regi som alltid står i regilaget, også med fast boks eller faste punkter (scenekoordinater, plassen brukes ikke). */
const REGITYPER: ReadonlySet<string> = new Set(["utheving", "pil"]);
/**
 * z-index for regien: 9000 + lag. Elementene i verdenen har z-index = lag (høyst ±999), og pekerlaget 10000 (snutt.css).
 * Da ligger regien og pekeren alltid over elementer med «lag».
 */
export const REGI_Z = 9000;
const lagTall = (lag: unknown): number | undefined => (typeof lag === "number" && Number.isFinite(lag) ? Math.max(-999, Math.min(999, Math.round(lag))) : undefined);
/** Ankere inne i et svar som strømmer (lagStrom i leiv/felles.tsx): avsnitt, tabeller, rader, celler, lenker og markeringer. */
const STROMANKER = /\.(avsnitt:\d+|tabell(:\d+)?(\.(hode|rad:\d+|kolonne:\d+|celle:\d+:\d+))?|lenke:\d+|merk:[^.]+)$/;
/** Tekst som skal vises helt eller ikke i det hele tatt (margkommentarer i dokument, og det primitivene merker selv). */
const HEL_TEKST = ".sn-kommentar, [data-sn-hel]";

/** Filtypemerket på filkortet ved dra og slipp (samme forkortelser som appen). */
function filmerke(navn: string): { klasse: string; kort: string } {
  if (navn.endsWith("/")) return { klasse: "mappe", kort: "" };
  const ext = (navn.split(".").pop() ?? "").toLowerCase();
  const kart: Record<string, [string, string]> = { docx: ["docx", "DOC"], doc: ["docx", "DOC"], pdf: ["pdf", "PDF"], xlsx: ["xlsx", "XLS"], xls: ["xlsx", "XLS"], csv: ["csv", "CSV"], pptx: ["pptx", "PPT"], md: ["md", "MD"], txt: ["txt", "TXT"] };
  const [klasse, kort] = kart[ext] ?? ["annet", ext.slice(0, 3).toUpperCase() || "FIL"];
  return { klasse, kort };
}

/** macOS-pilen (28 sp høy), hvit med mørk kant. Spissen er i (2, 2). */
const PEKERSTI = "M2 2 L2 25.6 L7.6 20.3 L11.4 29.2 L15.3 27.5 L11.6 18.8 L19.3 18.8 Z";

export interface Scenevalg {
  modus: "spiller" | "render" | "forfatter";
  overtittel?: string;
  teller?: string;
  nattOpplosning: 1600 | 2560;
  funn(f: Funn): void;
}

export interface Tegnevalg {
  globalT: Sek;
  smal: boolean;
  redusert: boolean;
  /** Måling: kameraet av og ingen smal-skalering. */
  kameraAv?: boolean;
  /** Stillbilder (redusert bevegelse): ingen peker eller krusning. Uthevinger vises. */
  utenPeker?: boolean;
  /** Mål et anker i dette bildet (verdenskoordinater), for regi. Gis av motoren. */
  maal?: (el: Node, m: Verdensmatrise) => Boks | null;
}

export class Sceneinstans {
  readonly scene: Scene;
  readonly indeks: number;
  readonly id: string;
  readonly start: Sek;
  readonly slutt: Sek;
  readonly natt: boolean;
  readonly instanser: Instans[] = [];
  readonly toppniva: Instans[] = [];
  readonly ankere = new Map<string, Node>();
  /** Nodene som har svevetilstanden (sn-svev) og trykket (sn-trykket) nå. Et anker kan bytte node (en annen visning). */
  private svevNoder = new Set<Node>();
  private trykkNoder = new Set<Node>();
  readonly elementer = new Map<string, Instans>();
  readonly node: ReactNode;
  lagEl: HTMLElement | null = null;
  verdenEl: HTMLElement | null = null;
  kamera: MaltKameranokkel[] = [];
  bane: Pekerbane | null = null;
  /** Ankeret for hver pekernøkkel (eller null), og nodene pekeren kan sveve over. */
  pekermal: (string | null)[] = [];
  private himmel: Natthimmel | null = null;
  private pekerEl: HTMLElement | null = null;
  private krusningEl: (HTMLElement | null)[] = [null, null];
  private tipsEl: HTMLElement | null = null;
  private tipsTekstEl: HTMLElement | null = null;
  private filkort: { el: HTMLElement | null; grip: number }[] = [];
  private teller = 0;
  private valg: Scenevalg;
  private regiMal = new Map<string, Boks | null>();
  private meldtFeil = new Set<string>();
  /** Størrelsen på verktøytipset per tekst (verdens-sp), målt én gang etter at fontene er lastet. */
  private tipsMal = new Map<string, [number, number]>();
  /** Pekeren og visningen i siste bilde (til kontrollene i sjekkBilde). */
  private sistePeker: Pekertilstand | null = null;
  private sisteSmal = false;
  /** Matrisen for verden i siste bilde (verden → scene-sp). */
  matrise: Verdensmatrise = IDENTITET;

  constructor(scene: Scene, indeks: number, tid: Scenetid, valg: Scenevalg) {
    this.scene = scene;
    this.indeks = indeks;
    this.id = scene.id;
    this.start = tid.start;
    this.slutt = tid.slutt;
    this.valg = valg;
    this.natt = scene.bakgrunn === "natt" || scene.elementer.some((e) => e.type === "tittelkort" || e.type === "sluttkort");
    if (this.natt) this.himmel = lagNatthimmel(valg.nattOpplosning);

    const bt = bildetekstTider(scene.elementer, scene.varighet);
    const verden: ReactNode[] = [];
    const regi: ReactNode[] = [];
    const tekst: ReactNode[] = [];
    scene.elementer.forEach((e, i) => {
      const just = bt.get(e);
      const inst = this.byggInstans(just ? ({ ...e, til: just.til } as Element) : e, `_e${i}`, false);
      this.toppniva.push(inst);
      (inst.lag === "regi" ? regi : inst.lag === "tekst" ? tekst : verden).push(inst.node);
    });

    const harPeker = (scene.peker?.length ?? 0) > 0;
    this.node = h(
      "div",
      { key: scene.id + indeks, className: `sn-scenelag ${this.natt ? "natt" : "flate"}`, "data-scene": scene.id, ref: (el: HTMLElement | null) => void (this.lagEl = el), style: { display: "none" } },
      this.himmel?.node,
      h(
        "div",
        { className: "sn-verden", ref: (el: HTMLElement | null) => void (this.verdenEl = el) },
        ...verden,
        h("div", { className: "sn-regi" }, ...regi),
        harPeker ? this.pekerNode() : null,
      ),
      h("div", { className: "sn-tekstlag" }, ...tekst),
    );
  }

  /* ---------- Bygging ---------- */

  private meld(f: Omit<Funn, "scene">) {
    const nokkel = `${f.niva}|${f.art}|${f.tekst}`;
    if (this.meldtFeil.has(nokkel)) return;
    this.meldtFeil.add(nokkel);
    this.valg.funn({ ...f, scene: this.id });
  }

  private registrerAnker(navn: string, el: Node | null) {
    if (el) this.ankere.set(navn, el);
    else this.ankere.delete(navn);
  }

  /** Bygger ett element (og barna, via byggBarn). */
  private byggInstans(e: Element, reserveId: string, barn: boolean): Instans & { node: ReactNode } {
    const type = String((e as { type?: unknown }).type ?? "");
    const id = e.id ?? reserveId;
    const kjent = KJENTE.has(type);
    const primitiv = kjent ? (hentPrimitiv(type as Element["type"]) as EnhverPrimitiv | undefined) : undefined;
    const status = (!kjent ? "ukjent" : primitiv ? "ok" : "mangler") as Instans["status"];
    const standard = primitiv?.standard ?? STANDARD_MANGLER;
    let maler: string[] = [];
    if (primitiv?.maler) {
      try {
        maler = (primitiv as Primitiv<Element>).maler!(e).filter(Boolean);
      } catch {
        maler = [];
      }
    }
    const lag: Instans["lag"] = barn ? "verden" : TEKSTLAGTYPER.has(type) ? "tekst" : maler.length || REGITYPER.has(type) ? "regi" : "verden";
    const boks: Boks = lag === "regi" ? [0, 0, 1920, 1080] : boksFor(type, e.plass, primitiv?.standard.plass);
    const tider = elementtider(e, standard, this.scene.varighet);
    const flytt: Flyttnokkel[] = (e.flytt ?? [])
      .slice()
      .sort((a, b) => a.t - b.t)
      .map((f) => ({ t: f.t, plass: boksFor(type, f.plass), varighet: f.varighet ?? 0.8, kurve: (f.kurve ?? "cubic") as Kurve }));

    const inst = {
      e,
      id,
      type,
      status,
      primitiv,
      lag,
      barn,
      boks,
      tider,
      flytt,
      maler,
      uskarphet: type === "bildetekst",
      el: null as HTMLElement | null,
      tegnInnhold: (() => undefined) as Instans["tegnInnhold"],
      omslag: null as Instans["omslag"],
      node: null as ReactNode,
    };
    if (e.id) {
      if (this.elementer.has(e.id) && !barn) this.meld({ niva: "feil", art: "bygg", tekst: `To elementer har id «${e.id}» i scenen «${this.id}». Ankerne gjelder det siste.` });
      this.elementer.set(e.id, inst);
    }
    this.instanser.push(inst);

    let innhold: ReactNode;
    if (status === "ukjent") {
      const mente = forslag(type, PRIMITIVTYPER);
      this.meld({ niva: "feil", art: "ukjent", tekst: `Ukjent elementtype «${type}» i scenen «${this.id}».${mente ? ` Mente du «${mente}»?` : ""}`, type });
      innhold = h("div", { className: "sn-ukjent" }, h("span", { className: "sn-mangler-type" }, type || "(uten type)"), h("span", { className: "sn-mangler-tekst" }, "Ukjent elementtype"));
    } else if (status === "mangler") {
      this.meld({ niva: "mangler", art: "primitiv", tekst: `«${type}» er ikke laget ennå (scenen «${this.id}»${e.id ? `, «${e.id}»` : ""}).`, type });
      innhold = h("div", { className: "sn-mangler" }, h("span", { className: "sn-mangler-type" }, type), e.id ? h("span", { className: "sn-mangler-tekst" }, e.id) : null);
    } else {
      const k = this.byggekontekst(inst);
      try {
        const bygget = (primitiv as Primitiv<Element>).bygg(medHistorikk(e), k);
        innhold = bygget.node;
        const tegn = bygget.tegn;
        let meldt = false;
        inst.tegnInnhold = (lokalT, tk) => {
          try {
            tegn(lokalT, tk);
          } catch (err) {
            if (!meldt) this.meld({ niva: "feil", art: "bygg", tekst: `${type} «${id}» krasjet ved ${sek(lokalT)}: ${(err as Error).message}`, t: this.start + lokalT });
            meldt = true;
          }
        };
      } catch (err) {
        inst.status = "feil";
        this.meld({ niva: "feil", art: "bygg", tekst: `${type} «${id}» kunne ikke bygges: ${(err as Error).message}` });
        innhold = h("div", { className: "sn-ukjent" }, h("span", { className: "sn-mangler-type" }, type), h("span", { className: "sn-mangler-tekst" }, "Kunne ikke bygges"));
      }
    }

    const stil: Record<string, string | number> = barn ? {} : { ...boksStil(boks) };
    const z = lagTall(e.lag);
    if (lag === "regi") stil.zIndex = REGI_Z + (z ?? 0);
    else if (z !== undefined) stil.zIndex = z;
    stil.display = "none";
    inst.node = h(
      "div",
      {
        key: id,
        className: `sn-el${barn ? " sn-barn" : ""}${lag === "regi" ? " sn-regi-el" : ""}${status !== "ok" ? " sn-plassholder" : ""}`,
        "data-type": type,
        "data-el": id,
        style: stil,
        ref: (el: HTMLElement | null) => {
          inst.el = el;
          this.registrerAnker(id, el);
        },
      },
      innhold,
    );
    return inst;
  }

  private byggekontekst(inst: Instans): Byggekontekst {
    const k: Byggekontekst = {
      anker: (navn, el) => this.registrerAnker(navn ? `${inst.id}.${navn}` : inst.id, el),
      ankerProps: (navn, egen) => ({
        "data-anker": navn,
        ref: (el: Node | null) => {
          k.anker(navn, el);
          egen?.(el);
        },
      }),
      fro: froFraTekst(inst.id),
      id: inst.id,
      sceneVarighet: this.scene.varighet,
      modus: this.valg.modus,
      overtittel: this.valg.overtittel,
      teller: this.valg.teller,
      meld: (tekst) => this.meld({ niva: "feil", art: "primitiv", tekst: `${inst.type} «${inst.id}» i scenen «${this.id}»: ${tekst}` }),
      byggBarn: (barn) => {
        const b = this.byggInstans(barn, `${inst.id}-${this.teller++}`, true);
        return { node: b.node, tegn: (lokalT, tk) => this.tegnInstans(b, lokalT, tk, false, false) };
      },
      klikk: () =>
        (this.scene.peker ?? [])
          .filter((p) => p.handling === "klikk" || p.handling === "dobbeltklikk")
          .map((p) => ({ t: p.t, mal: typeof p.mal === "string" && p.mal.startsWith(`${inst.id}.`) ? p.mal.slice(inst.id.length + 1) : null })),
    };
    return k;
  }

  private pekerNode(): ReactNode {
    const nokler = this.scene.peker ?? [];
    const kort: ReactNode[] = [];
    nokler.forEach((n, i) => {
      if (n.handling !== "grip" || !n.objekt) return;
      const plass = { el: null as HTMLElement | null, grip: i };
      this.filkort.push(plass);
      const antall = Math.max(1, Math.round(n.objekt.antall ?? 1));
      const merke = filmerke(n.objekt.fil);
      kort.push(
        h(
          "div",
          { key: `kort${i}`, className: `sn-filkort${antall > 1 ? " bunke" : ""}`, ref: (el: HTMLElement | null) => void (plass.el = el), style: { display: "none" } },
          antall > 1 ? h("i", { className: "sn-filkort-under" }) : null,
          antall > 2 ? h("i", { className: "sn-filkort-under to" }) : null,
          h(
            "span",
            { className: "sn-filkort-flate" },
            h("span", { className: `filtype ${merke.klasse}` }, merke.kort),
            h("span", { className: "sn-filkort-navn" }, n.objekt.fil),
          ),
          antall > 1 ? h("span", { className: "sn-filkort-antall" }, String(antall)) : null,
        ),
      );
    });
    return h(
      "div",
      { className: "sn-pekerlag" },
      h("i", { className: "sn-krusning", ref: (el: HTMLElement | null) => void (this.krusningEl[0] = el), style: { display: "none" } }),
      h("i", { className: "sn-krusning", ref: (el: HTMLElement | null) => void (this.krusningEl[1] = el), style: { display: "none" } }),
      ...kort,
      h(
        "div",
        { className: "sn-peker", ref: (el: HTMLElement | null) => void (this.pekerEl = el), style: { display: "none" } },
        h("svg", { width: 22, height: 31, viewBox: "0 0 22 31", "aria-hidden": true }, h("path", { d: PEKERSTI })),
      ),
      h(
        "div",
        { className: "sn-tips", ref: (el: HTMLElement | null) => void (this.tipsEl = el), style: { display: "none" } },
        h("span", { ref: (el: HTMLElement | null) => void (this.tipsTekstEl = el) }),
      ),
    );
  }

  /* ---------- Kamera og peker (etter måling) ---------- */

  /** Setter kamera og pekerbane når ankerne er målt. `mal[i]` er målet for pekernøkkel i. */
  settBaner(kamera: MaltKameranokkel[], pekermal: ([number, number] | null)[], ankernavn: (string | null)[]) {
    this.kamera = kamera;
    this.pekermal = ankernavn;
    const nokler = (this.scene.peker ?? []) as Pekernokkel[];
    // Uten pekerStart tones pekeren inn ved første mål (lagPekerbane uten start).
    this.bane = nokler.length ? lagPekerbane(nokler, pekermal, this.scene.pekerStart) : null;
  }

  /** Sjekker at ankerne regien følger (utheving, pil, stempel med mål), finnes. Kalles når scenen er bygget. */
  sjekkRegiAnkere() {
    for (const inst of this.toppniva) {
      for (const a of inst.maler) {
        if (!this.ankere.has(a)) this.meldManglendeAnker(a, `${inst.type} ved ${sek(inst.tider.fra)}`, this.start + inst.tider.fra);
      }
    }
  }

  /** Klikkene i scenen (scenetid) med ankeret. */
  klikk(): { t: Sek; i: number; mal: string | null }[] {
    if (!this.bane) return [];
    return klikktider(this.bane).map((k) => ({ ...k, mal: this.pekermal[k.i] ?? null }));
  }

  /* ---------- Tegning ---------- */

  private tegnInstans(inst: Instans, lokalT: Sek, tk: Tegnekontekst, smal: boolean, redusert: boolean) {
    let v = omslagVed(lokalT, inst.tider, redusert || tk.redusert, inst.uskarphet && !redusert);
    if (smal && inst.type === "bildetekst") v = null;
    inst.omslag = v;
    const el = inst.el;
    if (!v) {
      // Barn i en gruppe beholder plassen sin når de ikke vises (visibility, ikke display): da står barna som
      // allerede vises, stille når et nytt barn kommer eller går (én bevegelse om gangen).
      // Stilen og innholdet tegnes likevel (nøytralt omslag, innholdet ved t), så tilstanden er den samme etter et hopp
      // som etter spilling.
      if (inst.barn) {
        settSynlig(el, true);
        settStil(el, "visibility", "hidden");
        settStil(el, "opacity", "1");
        settStil(el, "transform", "none");
        settStil(el, "filter", "none");
        settStil(el, "clip-path", "none");
        inst.tegnInnhold(lokalT, tk);
      } else settSynlig(el, false);
      return;
    }
    settSynlig(el, true);
    if (inst.barn) settStil(el, "visibility", "visible");
    settStil(el, "opacity", v.opacity >= 0.999 ? "1" : v.opacity.toFixed(4));
    const flytt = inst.barn ? null : flyttVed(lokalT, inst.boks, inst.flytt, redusert || tk.redusert);
    settStil(el, "transform", omslagTransform(v, inst.boks, flytt));
    settStil(el, "filter", v.blur > 0.05 ? `blur(${v.blur.toFixed(2)}px)` : "none");
    settStil(el, "clip-path", v.klipp ?? "none");
    inst.tegnInnhold(lokalT, tk);
  }

  /** Pekerens tilstand ved scenetid t (null når scenen ikke har peker). */
  pekerVed(lokalT: Sek, redusert: boolean): Pekertilstand | null {
    return this.bane ? pekerVed(this.bane, lokalT, redusert) : null;
  }

  /** Tegner scenen ved scenetid lokalT. */
  tegn(lokalT: Sek, valg: Tegnevalg) {
    const { smal, redusert } = valg;
    // 1. Kameraet.
    const m = valg.kameraAv ? IDENTITET : kameraMatrise(this.kamera, lokalT, { smal, redusert });
    this.matrise = m;
    settStil(this.verdenEl, "transform", matriseTransform(m));
    this.himmel?.tegn(lokalT, this.scene.varighet, redusert);

    // 2. Pekerens tilstand (regnes før elementene, så de kan vise svevetilstand).
    const p = valg.kameraAv || valg.utenPeker ? null : this.pekerVed(lokalT, redusert);
    this.sistePeker = p;
    this.sisteSmal = smal;
    const hvileMal = p && p.hviler >= 0 && p.synlig > 0.5 ? this.pekermal[p.hviler] : null;
    const trykkMal = p && p.trykket >= 0 ? this.pekermal[p.trykket] : null;
    this.regiMal.clear();
    const tk: Tegnekontekst = {
      t: valg.globalT,
      redusert,
      peker: p && p.synlig > 0.001 ? { x: p.x, y: p.y, trykk: Math.max(0, Math.min(1, (1 - p.skala) / 0.14)), mal: hvileMal ?? undefined } : undefined,
      mal: (anker) => (this.regiMal.has(anker) ? this.regiMal.get(anker)! : this.malRegi(anker, valg, lokalT)),
    };

    // 3. Elementene (verden og tekstlag).
    for (const inst of this.toppniva) if (inst.lag !== "regi") this.tegnInstans(inst, lokalT, tk, smal, redusert);

    // 4. Pekeren og svevetilstanden på ankerne.
    this.tegnPeker(p, redusert);
    // Klassene settes på noden ankeret peker på nå, og tas bort fra noder som hadde dem sist (også når ankeret har
    // byttet node siden, for eksempel i en annen visning). Da gir et hopp bakover samme tilstand som spilling.
    const noder = new Set<Node>();
    const svev = new Set<Node>();
    const trykket = new Set<Node>();
    for (const navn of this.pekermal) {
      if (!navn) continue;
      const el = this.ankere.get(navn);
      if (!el) continue;
      noder.add(el);
      if (navn === hvileMal) svev.add(el);
      if (navn === trykkMal) trykket.add(el);
    }
    for (const el of noder) {
      settKlasse(el, "sn-svev", svev.has(el));
      settKlasse(el, "sn-trykket", trykket.has(el));
    }
    for (const el of this.svevNoder) if (!noder.has(el)) settKlasse(el, "sn-svev", false);
    for (const el of this.trykkNoder) if (!noder.has(el)) settKlasse(el, "sn-trykket", false);
    this.svevNoder = svev;
    this.trykkNoder = trykket;

    // 5. Regi: les ankerne først (én layout), så skriv.
    const regi = this.toppniva.filter((i) => i.lag === "regi");
    if (regi.length) {
      const synlige = regi.filter((i) => omslagVed(lokalT, i.tider, redusert) !== null);
      for (const inst of synlige) for (const a of inst.maler) if (!this.regiMal.has(a)) this.regiMal.set(a, this.malRegi(a, valg, lokalT));
      for (const inst of regi) this.tegnInstans(inst, lokalT, tk, smal, redusert);
    }
  }

  /** Måler et anker regien følger, i verdenskoordinater. Mangler det, meldes det én gang. */
  private malRegi(anker: string, valg: Tegnevalg, lokalT: Sek): Boks | null {
    // Ankere som mangler, er meldt én gang av sjekkRegiAnkere() (ankerne endres ikke etter byggingen).
    void lokalT;
    const el = this.ankere.get(anker);
    if (!el || !valg.maal) return el ? null : this.reserveBoks(anker);
    const b = valg.maal(el, this.matrise);
    return b ? medListemerke(el, b) : b;
  }

  /** Boksen til elementet ankeret hører til (for ankere i primitiver som mangler), eller null. */
  reserveBoks(anker: string): Boks | null {
    const inst = this.elementer.get(anker.split(".")[0]);
    return inst && !inst.barn ? inst.boks : null;
  }

  /** Melder et anker som ikke finnes: «mangler» når elementet er en primitiv som ikke er laget ennå, ellers feil. */
  meldManglendeAnker(anker: string, hvor: string, globalT?: number): "mangler" | "feil" {
    const elId = anker.split(".")[0];
    const inst = this.elementer.get(elId);
    if (inst && inst.status === "mangler") {
      this.meld({ niva: "mangler", art: "anker", tekst: `Ankeret «${anker}» (${hvor}) venter på primitiven «${inst.type}».`, type: inst.type, t: globalT });
      return "mangler";
    }
    if (!inst) {
      const mente = forslag(elId, this.elementer.keys());
      this.meld({ niva: "feil", art: "anker", tekst: `Fant ikke elementet «${elId}» for ankeret «${anker}» i scenen «${this.id}» (${hvor}).${mente ? ` Mente du «${mente}»?` : ""}`, t: globalT });
      return "feil";
    }
    const mente = forslag(anker, [...this.ankere.keys()].filter((n) => n.startsWith(`${elId}.`) || n === elId));
    this.meld({ niva: "feil", art: "anker", tekst: `Fant ikke ankeret «${anker}» i scenen «${this.id}» (${hvor}).${mente ? ` Mente du «${mente}»?` : ""}`, t: globalT });
    return "feil";
  }

  private tegnPeker(p: Pekertilstand | null, redusert: boolean) {
    if (!this.pekerEl) return;
    const synlig = !!p && p.synlig > 0.001;
    settSynlig(this.pekerEl, synlig);
    if (p && synlig) {
      settStil(this.pekerEl, "opacity", p.synlig >= 0.999 ? "1" : p.synlig.toFixed(4));
      // Spissen (2, 2) i svg-en står på punktet. Trykket skalerer rundt spissen.
      settStil(this.pekerEl, "transform", `translate(${(p.x - 2).toFixed(2)}px, ${(p.y - 2).toFixed(2)}px) scale(${p.skala.toFixed(4)})`);
    }
    for (let i = 0; i < 2; i++) {
      const k = p && synlig && !redusert ? p.krusninger[i] : undefined;
      const el = this.krusningEl[i];
      settSynlig(el, !!k);
      if (k) {
        settStil(el, "opacity", k.opacity.toFixed(4));
        settStil(el, "transform", `translate(${(k.x - k.r).toFixed(2)}px, ${(k.y - k.r).toFixed(2)}px)`);
        settStil(el, "width", `${(2 * k.r).toFixed(2)}px`);
        settStil(el, "height", `${(2 * k.r).toFixed(2)}px`);
      }
    }
    // Tips under og til høyre for pekeren. Går det ut over høyre kant av den sikre sonen, står det til venstre for
    // pekeren, og går det ned i bildetekstsonen (eller ut av bildet i smal visning), står det over pekeren.
    const tips = p && synlig ? p.tips : null;
    settSynlig(this.tipsEl, !!tips);
    if (tips && p) {
      settTekst(this.tipsTekstEl, tips.tekst);
      settStil(this.tipsEl, "opacity", (tips.opacity * p.synlig).toFixed(4));
      const [x, y] = this.tipsPlass(p, tips.tekst);
      settStil(this.tipsEl, "transform", `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`);
    }
    // Filkort ved dra og slipp.
    for (const f of this.filkort) {
      const g = p && synlig && p.grip && p.grip.i === f.grip ? p.grip : null;
      settSynlig(f.el, !!g && g.opacity > 0.001);
      if (g && g.opacity > 0.001) {
        settStil(f.el, "opacity", g.opacity.toFixed(4));
        settStil(f.el, "transform", `translate(${g.x.toFixed(2)}px, ${g.y.toFixed(2)}px) rotate(${PEKERVALG.gripVipp}deg) scale(${g.skala.toFixed(4)})`);
      }
    }
    settAttributt(this.pekerEl, "data-trykk", p && p.skala < 0.99 ? "1" : null);
  }

  /** Størrelsen på tipset (verdens-sp). Måles første gang en tekst vises (én layout), så husker scenen den. */
  private tipsStorrelse(tekst: string): [number, number] {
    const kjent = this.tipsMal.get(tekst);
    if (kjent) return kjent;
    const el = this.tipsEl;
    const m: [number, number] = el ? [el.offsetWidth, el.offsetHeight] : [0, 0];
    if (m[0] > 0) this.tipsMal.set(tekst, m);
    return m;
  }

  /** Hvor tipset står (verdens-sp, øvre venstre hjørne): til høyre for og under pekeren, ellers snudd ved kanten. */
  private tipsPlass(p: Pekertilstand, tekst: string): [number, number] {
    const [w, h] = this.tipsStorrelse(tekst);
    const m = this.matrise;
    let x = p.x + 4;
    let y = p.y + 40;
    const hoyre = SIKKER_SONE[0] + SIKKER_SONE[2];
    const bunn = this.sisteSmal ? SCENE.hoyde - 16 : BILDETEKSTSONE[1] - 8;
    if (w > 0 && m.tx + m.s * (x + w) > hoyre) x = p.x - 8 - w;
    // Over pekeren står tipset så høyt at det ikke dekker en knapp pekeren står midt på (som under: 40 sp ned).
    if (h > 0 && m.ty + m.s * (y + h) > bunn) y = p.y - 36 - h;
    return [x, y];
  }

  /** Glem målte tips (kalles når fontene er lastet, før ankerne måles). */
  nullstillMal() {
    this.tipsMal.clear();
  }

  /**
   * Er pekerspissen dekket av noe som tegnes over den? Bruker elementsFromPoint på et punkt godt inne i pilen, så
   * det er det seeren ser (stablingen), ikke bare geometrien. Gir det som dekker («appvindu «dialog»»), eller null.
   * null også når pekeren ikke vises eller står utenfor bildet (det sjekkes andre steder).
   */
  pekerDekket(): string | null {
    const peker = this.pekerEl;
    const lag = this.lagEl;
    const rot = lag?.closest<HTMLElement>(".sn-scene") ?? null;
    if (!peker || !lag || !rot || peker.style.display === "none" || typeof document === "undefined") return null;
    const svg = peker.querySelector("svg");
    const r = svg?.getBoundingClientRect();
    if (!r || r.width < 0.5) return null;
    // Svg-en er 22 × 31 med spissen i (2, 2). (6, 14) ligger inne i pilen.
    const x = r.left + (6 / 22) * r.width;
    const y = r.top + (14 / 31) * r.height;
    let liste: DomEl[] = [];
    rot.classList.add("sn-treffsjekk");
    try {
      liste = document.elementsFromPoint(x, y);
    } finally {
      rot.classList.remove("sn-treffsjekk");
    }
    const i = liste.findIndex((e) => peker.contains(e));
    if (i < 0) return null;
    const pekerlag = peker.parentElement;
    for (const e of liste.slice(0, i)) {
      if (!rot.contains(e) || pekerlag?.contains(e) || e.contains(peker)) continue;
      if (!tegnesSynlig(e, rot)) continue;
      const omslag = e.closest<HTMLElement>(".sn-el");
      const type = omslag?.dataset.type;
      const id = omslag?.dataset.el;
      return type ? `${type}${id && !id.startsWith("_e") ? ` «${id}»` : ""}` : e.tagName.toLowerCase();
    }
    return null;
  }

  /* ---------- Kontroller for kontaktarket ---------- */

  /**
   * Feil i dette bildet: tekst som flyter over, bildetekst over 2 linjer, elementer utenfor scenen.
   * Kalles rett etter tegn(). Leser layout.
   */
  sjekkBilde(lokalT: Sek, globalT: Sek): Funn[] {
    const ut: Funn[] = [];
    const funn = (art: Funn["art"], tekst: string) => ut.push({ niva: "feil", art, tekst, scene: this.id, t: globalT });
    const verden = (el: DomEl): Boks | null => {
      // Boksen i verdenskoordinater (uten kameraet), som plassene.
      const r = el.getBoundingClientRect();
      const o = this.lagEl?.getBoundingClientRect();
      if (!o || r.width < 0.01) return null;
      const skala = o.width / SCENE.bredde || 1;
      const m = this.matrise;
      const x0 = ((r.left - o.left) / skala - m.tx) / m.s;
      const y0 = ((r.top - o.top) / skala - m.ty) / m.s;
      return [x0, y0, r.width / skala / m.s, r.height / skala / m.s];
    };

    // Regi som sikter på noe som er skjult (rullet ut av syne eller klippet), eller på tekst i et svar som ikke er
    // skrevet ferdig ennå (strømmen). Gjelder utheving, pil og stempel med mål, i hvert bilde de vises.
    for (const inst of this.toppniva) {
      if (inst.lag !== "regi" || !inst.omslag || !inst.maler.length || inst.el?.style.display === "none") continue;
      for (const a of inst.maler) {
        const el = this.ankere.get(a);
        if (!(el instanceof globalThis.Element)) continue;
        if (klippetBort(el, this.lagEl)) funn("anker", `Ankeret «${a}» er skjult (rullet ut av syne eller klippet) i scenen «${this.id}» (${inst.type}).`);
        else if (inst.omslag.opacity >= 0.5 && STROMANKER.test(a) && Array.from(el.querySelectorAll<HTMLElement>("[data-o]")).some((o) => o.style.display === "none")) {
          funn("anker", `${inst.type[0].toUpperCase()}${inst.type.slice(1)} på «${a}» vises før teksten er skrevet ferdig i svaret (scenen «${this.id}»).`);
        }
      }
    }

    // Pekeren står ved et mål eller trykker, men er dekket av noe som ligger over den.
    const p = this.sistePeker;
    if (p && p.synlig > 0.5 && (p.hviler >= 0 || p.trykket >= 0)) {
      const over = this.pekerDekket();
      const mal = this.pekermal[p.trykket >= 0 ? p.trykket : p.hviler];
      if (over) funn("peker", `Pekeren er skjult bak ${over} i scenen «${this.id}»${mal ? ` (ved «${mal}»)` : ""}.`);
    }
    // Verktøytipset går ut av bildet.
    if (this.tipsEl && this.tipsEl.style.display !== "none" && this.lagEl) {
      const r = this.tipsEl.getBoundingClientRect();
      const o = this.lagEl.getBoundingClientRect();
      const skala = o.width / SCENE.bredde || 1;
      const u = Math.max(o.left - r.left, r.right - o.right, o.top - r.top, r.bottom - o.bottom) / skala;
      if (r.width > 0 && u > 1) funn("utenfor", `Verktøytipset «${(this.tipsTekstEl?.textContent ?? "").slice(0, 60)}» går ${Math.round(u)} sp utenfor bildet.`);
    }

    for (const inst of this.instanser) {
      const el = inst.el;
      if (!el || inst.status !== "ok" || !inst.omslag) continue;
      if (el.style.display === "none") continue;
      const navn = `${inst.type}${inst.e.id ? ` «${inst.e.id}»` : ""}`;
      if (inst.type === "bildetekst") {
        const t = el.querySelector<HTMLElement>(".sn-bildetekst-tekst");
        if (t) {
          const lh = parseFloat(getComputedStyle(t).lineHeight) || 52;
          const linjer = Math.round(t.offsetHeight / lh);
          if (linjer > 2) funn("linjer", `Bildeteksten går over ${linjer} linjer (høyst 2): «${(inst.e as { tekst: string }).tekst}»`);
        }
      }
      if (!iRo(inst.omslag)) continue;
      // Stempelet uten mål kan være bredere enn plassen (det står midt i den), men skal stå inne i scenen.
      if (inst.type === "stempel" && inst.lag !== "regi" && !inst.barn) {
        const st = el.querySelector(".sn-stempel");
        const b = st ? verden(st) : null;
        const u = b ? utenforScenen(b) : 0;
        if (u > 0) funn("utenfor", `${navn} går ${Math.round(u)} sp utenfor scenen.`);
      }
      // Innholdet er større enn plassen (gjelder ikke regi, stempel og grupper).
      if (inst.lag !== "regi" && !inst.barn && inst.type !== "gruppe" && inst.type !== "stempel" && (el.scrollWidth > el.clientWidth + 4 || el.scrollHeight > el.clientHeight + 4)) {
        funn("flyt", `${navn} er større enn plassen sin (${Math.max(el.scrollWidth, el.clientWidth)} × ${Math.max(el.scrollHeight, el.clientHeight)} sp i en boks på ${el.clientWidth} × ${el.clientHeight} sp).`);
      }
      // Tekst som er merket med data-sn-flyt, eller som står på én linje (.sn-linje), skal ikke flyte over.
      el.querySelectorAll<HTMLElement>("[data-sn-flyt], .sn-linje").forEach((x) => {
        if (x.offsetParent === null) return;
        if (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 2) funn("flyt", `Teksten flyter over i ${navn}: «${(x.textContent ?? "").trim().slice(0, 60)}»`);
      });
      // Tekst som skal vises helt (margkommentarer): klippet av kanten på siden eller vinduet, når ingenting ruller.
      if (!ruller(inst.e, lokalT)) {
        el.querySelectorAll<HTMLElement>(HEL_TEKST).forEach((x) => {
          if (x.offsetParent === null) return;
          const kant = klippetKant(x, el);
          if (kant) funn("flyt", `Teksten er klippet av ${kant} i ${navn}: «${(x.textContent ?? "").trim().slice(0, 60)}»`);
        });
        // En gruppe med overskrift og rader («Samtaler» i sidepanelet): overskriften vises, men alle radene er klippet
        // bort nederst, så overskriften står alene (motorfeil fase 2, melding 40).
        el.querySelectorAll<HTMLElement>("[data-sn-gruppe]").forEach((g) => {
          const alene = overskriftAlene(g, el);
          if (alene) funn("flyt", `Overskriften «${alene}» står alene nederst i ${navn}: radene under er klippet bort. Gi plass, eller vis færre rader over.`);
        });
      }
      // Utenfor scenen (plass og flytt).
      if (inst.lag === "verden" && !inst.barn) {
        const f = flyttVed(lokalT, inst.boks, inst.flytt);
        const b: Boks = f ? [inst.boks[0] + f.tx, inst.boks[1] + f.ty, inst.boks[2] * f.skala, inst.boks[3] * f.skala] : inst.boks;
        const u = utenforScenen(b);
        if (u > 0) funn("utenfor", `${navn} går ${Math.round(u)} sp utenfor scenen.`);
      }
    }
    return ut;
  }

  /** Midten av et anker i verdenskoordinater, målt med `maal`. Brukes av måling og treffkontroll. */
  ankerboks(anker: string, maal: (el: Node, m: Verdensmatrise) => Boks | null): Boks | null {
    const el = this.ankere.get(anker);
    return el ? maal(el, this.matrise) : null;
  }

}

/**
 * Regi rundt et listepunkt (`<svar>.avsnitt:N` på et `li`) tar med nummeret eller punktet foran. Merket står utenfor
 * punktets boks (i listens marg), så en ring rundt bare punktet skar gjennom «3.» (03-kilden-som-ikke-fantes). Boksen
 * utvides til venstre til listens kant. Gjelder bare regien (utheving, pil, stempel), ikke pekeren og kameraet.
 */
function medListemerke(el: Node, b: Boks): Boks {
  if (typeof HTMLLIElement === "undefined" || !(el instanceof HTMLLIElement) || !el.parentElement || !/^(OL|UL)$/.test(el.parentElement.tagName)) return b;
  const s = getComputedStyle(el);
  if (s.listStylePosition !== "outside" || s.listStyleType === "none") return b;
  const r = el.getBoundingClientRect();
  const dx = r.left - el.parentElement.getBoundingClientRect().left;
  if (!(r.width > 0.01) || !(dx > 0.5)) return b;
  const d = (dx * b[2]) / r.width;
  return [b[0] - d, b[1], b[2] + d, b[3]];
}

/* ---------- Hjelpere for kontrollene ---------- */

/** Fargens alfa (0–1) fra getComputedStyle: «rgba(…, 0.5)», «color(srgb … / 0.5)», «transparent». */
function alfa(farge: string): number {
  if (!farge || farge === "transparent") return 0;
  const m = /\/\s*([\d.]+%?)\s*\)$/.exec(farge) ?? /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+%?)\s*\)$/.exec(farge);
  if (!m) return 1;
  return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
}

/** Tegner elementet noe synlig der det ligger (bakgrunn, bilde, svg-figur eller tekst), med opasitet over 0,15? */
function tegnesSynlig(e: DomEl, rot: DomEl): boolean {
  const s = getComputedStyle(e);
  if (s.visibility !== "visible") return false;
  let o = 1;
  for (let x: DomEl | null = e; x && x !== rot; x = x.parentElement) {
    o *= parseFloat(getComputedStyle(x).opacity);
    if (!(o > 0.15)) return false;
  }
  if (alfa(s.backgroundColor) > 0.1 || s.backgroundImage !== "none") return true;
  const tag = e.tagName.toLowerCase();
  if (tag === "img" || tag === "canvas" || tag === "video") return true;
  if (e instanceof SVGElement && tag !== "svg" && tag !== "g" && tag !== "defs") return s.fill !== "none" || s.stroke !== "none";
  return Array.from(e.childNodes).some((n) => n.nodeType === 3 && !!n.textContent?.trim());
}

/** Er elementet midt i en rulling (`rull: [{ t, til }]`) ved scenetid t? Da er delvis klippet tekst ventet. */
function ruller(e: Element, t: Sek): boolean {
  const rull = (e as { rull?: unknown }).rull;
  return Array.isArray(rull) && rull.some((r) => r && typeof r.t === "number" && t >= r.t - 0.05 && t <= (typeof r.til === "number" ? r.til : r.t) + 0.15);
}

/**
 * Gruppen `g` (`data-sn-gruppe`, overskriften er første barn, radene har `data-sn-rad`): står overskriften synlig mens
 * alle radene som vises, ligger under den nedre kanten til nærmeste forelder med overflow? Gir overskriften, ellers null.
 */
function overskriftAlene(g: HTMLElement, omslag: HTMLElement): string | null {
  const hode = g.firstElementChild as HTMLElement | null;
  if (!hode || g.offsetParent === null) return null;
  const rader = Array.from(g.querySelectorAll<HTMLElement>("[data-sn-rad]")).filter((r) => r.offsetParent !== null && r.getBoundingClientRect().height > 0.5);
  if (!rader.length) return null;
  for (let p = g.parentElement; p && p !== omslag.parentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowY === "visible") continue;
    const q = p.getBoundingClientRect();
    if (q.height < 0.01) continue;
    const h = hode.getBoundingClientRect();
    if (h.bottom > q.bottom + 1 || h.top < q.top - 1) return null;
    return rader.every((r) => r.getBoundingClientRect().top >= q.bottom - 2) ? (hode.textContent ?? "").trim() : null;
  }
  return null;
}

/** Er noden delvis klippet av en forelder med overflow (innenfor omslaget)? Gir kanten («nedre kant»), ellers null. */
function klippetKant(x: HTMLElement, omslag: HTMLElement): string | null {
  const r = x.getBoundingClientRect();
  for (let p = x.parentElement; p && p !== omslag.parentElement; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX === "visible" && s.overflowY === "visible") continue;
    const q = p.getBoundingClientRect();
    if (q.width < 0.01 || q.height < 0.01) continue;
    // Helt utenfor (rullet bort) er greit. Delvis ute er en feil.
    if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1 || r.right <= q.left + 1 || r.left >= q.right - 1) return null;
    const skala = omslag.getBoundingClientRect().width / (omslag.offsetWidth || 1) || 1;
    const t = 2 * skala;
    if (r.bottom > q.bottom + t) return "nedre kant";
    if (r.top < q.top - t) return "øvre kant";
    if (r.right > q.right + t) return "høyre kant";
    if (r.left < q.left - t) return "venstre kant";
  }
  return null;
}

/** Fragment med alle scenene (motoren rendrer det én gang). */
export function sceneTre(scener: Sceneinstans[]): ReactNode {
  return h(Fragment, null, ...scener.map((s) => s.node));
}

/* ---------- Historikk ---------- */

/** Tiden innhold med `t` <= 0 får: så lenge før scenestart at all animasjon (skriving, strøm, inn) er ferdig. */
export const HISTORIKK = -3600;
/** Nøklene i Felles: elementets egne tider (fra, til, flytt) endres ikke. */
const FELLESNOKLER = new Set(["type", "id", "fra", "til", "inn", "ut", "plass", "lag", "flytt"]);

/**
 * Meldinger, steg, godkjenninger og alt annet inne i et element som har `t` <= 0, står ferdig fra scenestart,
 * uten animasjon. Motoren gir primitiven en kopi der slike `t` er flyttet til HISTORIKK, så hver primitiv tegner
 * dem som ferdige uten egen kode. Validatoren og tekstsporet ser den opprinnelige snutten.
 */
export function medHistorikk<E extends Element>(e: E): E {
  const gaa = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(gaa);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = x !== null && typeof x === "object" ? gaa(x) : x;
    if (typeof o.t === "number" && o.t <= 0) o.t = HISTORIKK;
    return o;
  };
  const ut: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(e)) ut[k] = FELLESNOKLER.has(k) || x === null || typeof x !== "object" ? x : gaa(x);
  return ut as E;
}
