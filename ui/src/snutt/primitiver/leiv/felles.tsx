/** @jsxRuntime automatic */
/* =====================================================================
   Felles for Leiv-vinduet i filmene: ankere per visning, ikoner, logo, modeller, filtyper og ordstrøm.

   Vinduet bruker appens egne klasser (skall.css, samtale.css, komponist.css …), så det ser ut som Leiv.
   Avvikene for scenen (ingen mediespørringer, ingen vh, ingen svevetilstand) står i seksjonen for primitivene i snutt.css.
   Ingen import av CSS eller «?raw» her: fila må kunne lastes i Node (testene med react-dom/server).
   ===================================================================== */
import type { ReactNode, SVGProps } from "react";
import type { Markering, Modellvalg, Sek } from "../../format";
import type { Byggekontekst, Tegnekontekst } from "../../primitiv";
import { escapeAttr, escapeTekst, markdownTilHtml } from "../../../markdown";
import { IkonChip, IkonSky } from "../../../komponenter/Ikoner";
import { clamp, frac, hash01, kurve, ordtider, seg } from "../../tid";
import { settStil } from "../../stil";

export type El = HTMLElement | SVGElement;
export type Tegn = (t: Sek, tk: Tegnekontekst) => void;
/** En bit av vinduet: JSX (rendres én gang) og tegning per bilde. */
export interface Del {
  node: ReactNode;
  tegn: Tegn;
  /** Det som legges over hele vinduet mens visningen vises (for eksempel paragrafen i Lovsøk). */
  overlegg?: ReactNode;
}
export const ingenTegning: Tegn = () => {};

/* ---------- Ankere ----------
   Navnene er relative til vinduet («send», «godkjenning.tillat», «modellvelger.rad:Qwen3 8B»). Faste deler som
   skrivefeltet finnes i flere visninger, så ankrene i en visning registreres hos motoren bare mens visningen er aktiv:
   når visningen byttes i tegn(), registreres ankrene i den nye visningen på nytt. Sidepanelet, kontekstpanelet og
   dialogen er globale. */
export type AnkerProps = { "data-anker": string; ref: (el: El | null) => void };
export type AnkerFn = (navn: string, egen?: (el: El | null) => void) => AnkerProps;

export interface Ankerbok {
  /** Ankere i visning nr. i (registreres bare når visningen er aktiv). */
  forVisning(i: number): AnkerFn;
  /** Ankere som alltid gjelder (sidepanel, kontekstpanel, dialog). */
  global: AnkerFn;
  /** Registrer en node som allerede finnes (for eksempel inne i en ordstrøm). */
  registrer(visning: number, navn: string, el: El | null): void;
  /** Kalles fra tegn() når en ny visning blir aktiv. */
  byttVisning(i: number): void;
}

export function lagAnkerbok(k: Byggekontekst): Ankerbok {
  const perVisning = new Map<number, Map<string, El>>();
  /** Navnene motoren kjenner, og visningen noden kom fra. */
  const kjent = new Map<string, number>();
  let aktiv = 0;
  const registrer = (i: number, navn: string, el: El | null) => {
    if (i < 0) {
      k.anker(navn, el);
      return;
    }
    let m = perVisning.get(i);
    if (!m) perVisning.set(i, (m = new Map()));
    if (el) m.set(navn, el);
    else m.delete(navn);
    // Den aktive visningen vinner. Et navn som bare finnes i en annen visning, registreres også, så motoren vet at
    // ankeret finnes før den tegner scenen ved tidspunktet (da byttes det til noden i riktig visning).
    if (i === aktiv || !kjent.has(navn) || kjent.get(navn) === i) {
      k.anker(navn, el);
      if (el) kjent.set(navn, i);
      else kjent.delete(navn);
    }
  };
  return {
    forVisning: (i) => (navn, egen) => ({
      "data-anker": navn,
      ref: (el) => {
        registrer(i, navn, el);
        egen?.(el);
      },
    }),
    global: (navn, egen) => ({
      "data-anker": navn,
      ref: (el) => {
        k.anker(navn, el);
        egen?.(el);
      },
    }),
    registrer,
    byttVisning(i) {
      if (i === aktiv) return;
      aktiv = i;
      // Hvert navn får noden fra den aktive visningen. Finnes ikke navnet der, gjelder den nærmeste visningen før (den som
      // tones ut i en «via»-overgang, og den som sist var aktiv ved spilling), ellers den nærmeste etter. Da er ankeret
      // bare avhengig av visningen, ikke av hvilke visninger som ble tegnet før: et hopp gir samme node som spilling.
      // Før ble navnet stående på noden fra den forrige aktive visningen, også en senere visning etter et hopp
      // bakover, og pekerens svevetilstand havnet på en skjult knapp (06-ett-prosjekt-per-sak ved 53,9 s).
      const rekke = [...perVisning.keys()].sort((x, y) => (x <= i ? (y <= i ? y - x : -1) : y <= i ? 1 : x - y));
      const navnene = new Set<string>();
      for (const m of perVisning.values()) for (const navn of m.keys()) navnene.add(navn);
      for (const navn of navnene) {
        for (const j of rekke) {
          const el = perVisning.get(j)?.get(navn);
          if (!el) continue;
          k.anker(navn, el);
          kjent.set(navn, j);
          break;
        }
      }
    },
  };
}

/** Konteksten delene i vinduet bygges med. */
export interface Lk {
  k: Byggekontekst;
  /** Ankere i denne delen (visningen eller globalt). */
  a: AnkerFn;
  /** Visningen delen hører til (−1 = global). */
  visning: number;
  bok: Ankerbok;
  /** Vinduets høyde i app-px (til popovere og forsiden). */
  hoyde: number;
  meld(tekst: string): void;
}

/** En ref som også husker noden i en variabel: `ref={husk((el) => (x = el))}`. */
export const husk = <T extends El>(sett: (el: T | null) => void) => (el: T | null) => sett(el);

/* ---------- Tid og bevegelse ---------- */

/** Spinneren roterer én gang per 0,8 s (regnet fra t, ikke CSS-animasjon). */
export const spinn = (t: Sek) => `rotate(${Math.round(360 * frac(t / 0.8))}deg)`;
/** «pop»: skala 0,9 → 1 (med litt overskudd) og ton, 0,25 s. */
export function popInn(el: El | null | undefined, dt: Sek, varighet = 0.25, fra = 0.9) {
  const p = seg(dt, 0, varighet);
  settStil(el, "opacity", clamp(p * 1.6));
  settStil(el, "transform", p >= 1 ? "none" : `scale(${(fra + (1 - fra) * kurve("pop", p)).toFixed(4)})`);
}
/** Trykk på en knapp: skala 0,9 i 0,12 s rundt `klikk`. */
export function trykk(el: El | null | undefined, t: Sek, klikk: Sek | undefined, skala = 0.92) {
  if (klikk === undefined) {
    settStil(el, "transform", "none");
    return;
  }
  const d = t - klikk;
  const p = d < 0 || d > 0.12 ? 0 : Math.sin((d / 0.12) * Math.PI);
  settStil(el, "transform", p > 0 ? `scale(${(1 - (1 - skala) * p).toFixed(4)})` : "none");
}
/** Ton inn ved `fra` og ut ved `til` (null = ingen). */
export function tonVerdi(t: Sek, fra: Sek, til: Sek | undefined, inn = 0.18, ut = 0.15): number {
  if (t < fra) return 0;
  if (til !== undefined && t >= til + ut) return 0;
  const a = inn > 0 ? clamp((t - fra) / inn) : 1;
  const b = til === undefined ? 1 : ut > 0 ? clamp(1 - (t - til) / ut) : t < til ? 1 : 0;
  return Math.min(a, b);
}
/** Vis (opacity + display) etter en ton-verdi. */
export function visMed(el: El | null | undefined, v: number) {
  settStil(el, "display", v > 0 ? "" : "none");
  settStil(el, "opacity", v >= 1 ? "" : v.toFixed(3));
}

/* ---------- Ikoner som ikke ligger i Ikoner.tsx (samme strek som appen) ---------- */
type IkonP = SVGProps<SVGSVGElement> & { str?: number };
function Strek({ str = 16, children, ...p }: IkonP & { children: ReactNode }) {
  return (
    <svg className="ikon" width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}
export const IkonPrikker = (p: IkonP) => (
  <Strek {...p}>
    <circle cx="5.5" cy="12" r="1.1" fill="currentColor" />
    <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.1" fill="currentColor" />
  </Strek>
);
export const IkonBlyant = (p: IkonP) => <Strek {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Strek>;
/** Vask med NB Borealis (knappen under et svar). */
export const IkonVaskNordlys = (p: IkonP) => <Strek {...p}><path d="M3 15c3-6 6-6 9-3s6 3 9-3" /><path d="M3 19c3-4 6-4 9-2s6 2 9-2" /><path d="M6 9.5V6M10 8V4.5M14 9V5.5M18 8V5" /></Strek>;
/** Nordlys over horisonten (LabIkon.tsx): NB Borealis. */
export const IkonNordlys = ({ str = 18, ...p }: IkonP) => (
  <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M3 14.5c2.6-5.2 5.4-7 8.6-4.6 3.2 2.4 6 1 9.4-4.4" />
    <path d="M3 19c2.8-3.6 5.6-4.6 8.6-2.8 3 1.8 5.8 1 9.4-2.7" opacity=".55" />
    <path d="M6 10.5V6M9.5 8.2V4M13 9.6V5.5M16.5 9V4.5" opacity=".45" />
  </svg>
);
/** Skyveknapper – «Verktøy» i skrivefeltet (ModellVelger.tsx). */
export const IkonSkyvere = (p: IkonP) => (
  <Strek {...p}>
    <path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20" />
    <circle cx="15" cy="8" r="2.5" />
    <circle cx="9" cy="16" r="2.5" />
  </Strek>
);
export const IkonMikrofon = (p: IkonP) => (
  <Strek {...p}>
    <rect x="9" y="3" width="6" height="11.5" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
  </Strek>
);
/** «Nynorsk» på forsiden (Samtale.tsx). */
export const IkonSprak = (p: IkonP) => (
  <Strek {...p}>
    <path d="M3 19 8 6l5 13M5 14.5h6" />
    <path d="M14 7h7M17.5 5v2c0 4-1.6 7.5-4 9.5M15.5 11.5c1.2 2.4 3 4.2 5.5 5.5" />
  </Strek>
);

/* ---------- Logo, ordmerke og lab-ikoner ----------
   Vite legger SVG-ene inn som tekst (import.meta.glob). I Node finnes ikke import.meta.glob: da blir de tomme. */
let RAA: Record<string, string> = {};
try {
  RAA = import.meta.glob(["../../../assets/logo.svg", "../../../assets/ordmerke.svg", "../../../assets/leverandorer/*.svg"], {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>;
} catch {
  RAA = {};
}
const svgFor = (slutt: string) => Object.entries(RAA).find(([n]) => n.endsWith(slutt))?.[1] ?? "";

let logoNr = 0;
/** Leiv-logoen (Felles.tsx), med egne id-er per eksemplar. */
export function Logo({ str = 18 }: { str?: number }) {
  const id = `sl${++logoNr}`;
  const svg = svgFor("/logo.svg")
    .replace(/lv-/g, `lv${id}-`)
    .replace(/<title>.*?<\/title>/, "")
    .replace(/width="64" height="64"/, `width="${str}" height="${str}"`);
  return svg ? (
    <span className="logo" style={{ width: str, height: str, display: "inline-flex", flex: "none" }} dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <span className="logo sn-lv-logo-tom" style={{ width: str, height: str, display: "inline-flex", flex: "none" }} />
  );
}

/** Ordmerket «Leiv» (Felles.tsx): bokstavene i currentColor, ledestjernen i nordlysfarger. */
export function Ordmerke({ hoyde = 22 }: { hoyde?: number }) {
  const raa = svgFor("/ordmerke.svg");
  const vb = (/viewBox="([^"]+)"/.exec(raa)?.[1] ?? "0 -80 187.5 80").split(/\s+/).map(Number);
  const bredde = Math.round(hoyde * (vb[2] / vb[3]) * 100) / 100;
  const over = (-vb[1] - 73) / vb[3];
  const id = `so${++logoNr}`;
  let svg = raa.replace(/<!--[\s\S]*?-->\s*/g, "").replace(/<title>.*?<\/title>\s*/, "");
  if (hoyde < 20) svg = svg.replace('fill="url(#lv-om-prikk)"', 'style="fill:var(--lv-prikk,#0FA27A)"');
  svg = svg.replace(/lv-om-/g, `lv${id}-om-`).replace(/width="[^"]*" height="[^"]*"/, `width="${bredde}" height="${hoyde}"`);
  return (
    <span
      className="ordmerke"
      style={{ width: bredde, height: hoyde, marginTop: -Math.round(hoyde * over * 100) / 100, display: "inline-flex", flex: "none" }}
      dangerouslySetInnerHTML={{ __html: svg || "Leiv" }}
    />
  );
}

export type Lab = "anthropic" | "openai" | "google" | "mistral" | "meta" | "qwen" | "deepseek" | "openrouter" | "ollama" | "lmstudio" | "microsoft" | "nb" | "annen";

/** Lab- eller tilbyderikonet (LabIkon.tsx): 16 px på rader, 14 px i overskrifter og i knappen. */
export function LabMerke({ lab, str = 16, className = "" }: { lab: Lab; str?: number; className?: string }) {
  const klasse = `lab-ikon ${className}`.trim();
  if (lab === "nb") return <IkonNordlys str={str} className={`${klasse} nb`} />;
  const raa = lab === "annen" ? "" : svgFor(`/leverandorer/${lab}.svg`);
  if (!raa) return <IkonChip str={str} className={`${klasse} annen`} />;
  const svg = raa
    .replace(/<title>[\s\S]*?<\/title>/g, "")
    .replace(/\s(?:width|height|style)="[^"]*"/g, "")
    .replace("<svg", '<svg width="100%" height="100%" aria-hidden="true" focusable="false"');
  return <span className={klasse} style={{ width: str, height: str }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Laben til en modell, fra navnet i katalogen. */
export function labForModell(navn: string): Lab {
  const n = navn.toLowerCase();
  if (/borealis/.test(n)) return "nb";
  if (/^claude/.test(n)) return "anthropic";
  if (/^(gpt|o\d|codex)/.test(n)) return "openai";
  if (/gemini|gemma/.test(n)) return "google";
  if (/mistral|magistral|codestral|devstral/.test(n)) return "mistral";
  if (/llama/.test(n)) return "meta";
  if (/qwen/.test(n)) return "qwen";
  if (/deepseek/.test(n)) return "deepseek";
  if (/phi/.test(n)) return "microsoft";
  return "annen";
}
/** Ikonet til en tilbydergruppe i modellvelgeren («Claude-abonnementet», «Ollama» …). */
export function labForGruppe(tittel: string): Lab {
  const n = tittel.toLowerCase();
  if (/borealis/.test(n)) return "nb";
  if (/claude|anthropic/.test(n)) return "anthropic";
  if (/chatgpt|openai/.test(n)) return "openai";
  if (/gemini|google/.test(n)) return "google";
  if (/mistral/.test(n)) return "mistral";
  if (/openrouter/.test(n)) return "openrouter";
  if (/ollama/.test(n)) return "ollama";
  if (/lm studio|lmstudio/.test(n)) return "lmstudio";
  return "annen";
}

/* ---------- Modellen i skrivefeltet ---------- */
export interface Modellinfo {
  navn: string;
  lokal: boolean;
  borealis: boolean;
  lab: Lab;
  /** «Anthropic», «OpenAI» … eller «maskinen din». */
  mottaker: string;
  /** NB Borealis kan ikke bruke verktøy. */
  verktoy: boolean;
}
const MOTTAKER: Partial<Record<Lab, string>> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google", mistral: "Mistral AI", openrouter: "OpenRouter" };

export const STANDARDMODELL: Modellvalg = { navn: "Claude Sonnet 5.5", sted: "sky", via: "claude-code" };

export function modellInfo(m: Modellvalg = STANDARDMODELL): Modellinfo {
  const lab = labForModell(m.navn);
  const lokal = m.sted === "lokal";
  const borealis = lab === "nb";
  const mottaker = m.mottaker ?? (lokal ? "maskinen din" : m.via === "api" && lab === "annen" ? "leverandøren" : (MOTTAKER[lab] ?? "leverandøren"));
  return { navn: m.navn, lokal, borealis, lab, mottaker, verktoy: !borealis };
}
/** «Lokal – data forlater ikke maskinen» / «Sky – sendes til Anthropic». */
export const stedTekst = (i: Pick<Modellinfo, "lokal" | "mottaker">) => (i.lokal ? "Lokal – data forlater ikke maskinen" : `Sky – sendes til ${i.mottaker}`);

/** Brikke = lokal, sky = skytjeneste, nordlys = NB Borealis (ModellVelger.tsx). */
export function StedIkon({ info, str = 14 }: { info: Pick<Modellinfo, "lokal" | "borealis">; str?: number }) {
  if (info.borealis) return <IkonNordlys str={str} className="kp-sted borealis" />;
  return info.lokal ? <IkonChip str={str} className="kp-sted lokal" /> : <IkonSky str={str} className="kp-sted sky" />;
}

/* ---------- Filtyper (api.ts) ---------- */
export function filtype(navn: string): { klasse: string; kort: string; navn: string } {
  const ext = (navn.split(".").pop() ?? "").toLowerCase();
  const kart: Record<string, [string, string, string]> = {
    docx: ["docx", "DOC", "Word-dokument"],
    doc: ["docx", "DOC", "Word-dokument"],
    pdf: ["pdf", "PDF", "PDF-dokument"],
    xlsx: ["xlsx", "XLS", "Excel-regneark"],
    xls: ["xlsx", "XLS", "Excel-regneark"],
    csv: ["csv", "CSV", "CSV-fil"],
    pptx: ["pptx", "PPT", "PowerPoint-presentasjon"],
    md: ["md", "MD", "Markdown-fil"],
    txt: ["txt", "TXT", "Tekstfil"],
  };
  const [klasse, kort, beskrivelse] = kart[ext] ?? ["annet", ext.slice(0, 3).toUpperCase() || "FIL", "Fil"];
  return { klasse, kort, navn: beskrivelse };
}
export function Filtype({ navn }: { navn: string }) {
  const f = filtype(navn);
  return <span className={`filtype ${f.klasse}`}>{f.kort}</span>;
}
/** «notater.docx» for «Møter/notater.docx». */
export const sisteLedd = (sti: string) => sti.split(/[\\/]/).filter(Boolean).pop() ?? sti;

/* ---------- Ordstrøm i et svar (Markdown → HTML med ett span per ord) ----------
   Hvert ord pakkes i <span data-o="n">, der n er enheten ordet kommer i. En tabellrad er én enhet (rad for rad).
   Blokker (avsnitt, punkter, rader, tabeller) får data-b = første enhet, så de ikke står tomme før ordene kommer.
   Ankere (alle nullbaserte): «svar2.avsnitt:N», «svar2.tabell» (og «svar2.tabell:N» for tabell nr. N > 0),
   «svar2.tabell.hode» (overskriftsraden), «svar2.tabell.rad:N» (datarad N), «svar2.tabell.kolonne:N» (hele kolonnen:
   overskriftscellen med data-sn-kolonne, som motoren måler sammen med cellene under), «svar2.tabell.celle:R:K»,
   «svar2.lenke:N» og «svar2.merk:<id>». */
export interface Strom {
  html: string;
  /** Tiden (fra start) hver enhet kommer. */
  tider: number[];
  /** Markeringer som ikke ble funnet i teksten. */
  mangler: string[];
}
const BLOKK = /^<(p|li|tr|h[1-6]|blockquote|table|ul|ol|pre|hr)\b/i;
/** Stilene en markering kan ha (Markering.stil). Alt annet blir «gul», så teksten i en film aldri havner i HTML-en. */
const MERKESTILER: ReadonlySet<string> = new Set<NonNullable<Markering["stil"]>>(["gul", "understrek", "stryk", "ring"]);
const merkeklasse = (stil: unknown): string => (typeof stil === "string" && MERKESTILER.has(stil) ? stil : "gul");

export function lagStrom(tekst: string, id: string, markeringer: Markering[] = [], ordPerSek = 14, fro = 0): Strom {
  const html = markdownTilHtml(tekst);
  const deler = html.split(/(<[^>]+>)/).filter((d) => d !== "");
  const ut: string[] = [];
  let enhet = -1;
  let iRad = false;
  let radHarOrd = false;
  let iTabell = false;
  const enheter: ("ord" | "rad")[] = [];
  const ventende: number[] = [];
  let avsnitt = 0;
  let tabeller = 0;
  let iHode = false;
  let dataRad = 0;
  let kolonne = 0;
  let lenker = 0;
  /** «svar2.tabell» for første tabell, «svar2.tabell:1» for neste. */
  const tabellnavn = () => `${id}.tabell${tabeller <= 1 ? "" : `:${tabeller - 1}`}`;
  const igjen = markeringer.map((m) => ({ m, funnet: false }));
  // Markeringer over *kursiv*, **fet**, lenker og kode: et utdrag som ikke står i én tekstbit, søkes i teksten slik den
  // vises (som dokument.tsx). Går det bare over hele inline-tagger, pakkes det inn i ett spenn med start- og sluttmerke.
  igjen.forEach((x, n) => {
    const kandidater = [escapeAttr(x.m.tekst), escapeTekst(x.m.tekst)];
    if (!x.m.tekst || deler.some((d) => !d.startsWith("<") && kandidater.some((k) => d.includes(k)))) return;
    const biter = deler.map((d, i) => ({ d, i })).filter((b) => !b.d.startsWith("<"));
    const hel = biter.map((b) => b.d).join("");
    const funn = kandidater.map((k) => ({ k, i: hel.indexOf(k) })).find((f) => f.i >= 0);
    if (!funn) return;
    // Bit og posisjon for start og slutt.
    const finn = (pos: number, slutt: boolean) => {
      let p = 0;
      for (const b of biter) {
        if (slutt ? pos <= p + b.d.length : pos < p + b.d.length) return { i: b.i, o: pos - p };
        p += b.d.length;
      }
      return null;
    };
    const a = finn(funn.i, false);
    const b = finn(funn.i + funn.k.length, true);
    if (!a || !b || a.i === b.i) return;
    const INLINE = /^<(\/?)(em|strong|a|code|b|i|del|s|sup|sub|span)\b/i;
    // Står utdraget i starten eller slutten av en fet eller kursiv del, tas taggene rundt med (innsettingspunkt foran
    // deler[si] og etter deler[ei - 1]).
    let si = a.o === 0 ? a.i : -1;
    if (si >= 0) while (si > 0 && INLINE.exec(deler[si - 1])?.[1] === "") si--;
    let ei = b.o === deler[b.i].length ? b.i + 1 : -1;
    if (ei >= 0) while (ei < deler.length && INLINE.exec(deler[ei])?.[1] === "/") ei++;
    // Bare inline-tagger imellom, og de må lukkes innenfor utdraget (ellers blir HTML-en ugyldig).
    const stakk: string[] = [];
    for (const d of deler.slice(si >= 0 ? si : a.i + 1, ei >= 0 ? ei : b.i)) {
      if (!d.startsWith("<")) continue;
      const t = INLINE.exec(d);
      if (!t) return;
      if (!t[1]) stakk.push(t[2].toLowerCase());
      else if (stakk.pop() !== t[2].toLowerCase()) return;
    }
    if (stakk.length) return;
    x.funnet = true;
    // Slutten først, så stemmer indeksene for starten.
    if (ei >= 0) deler.splice(ei, 0, "<!--sn-merk-slutt-->");
    else deler.splice(b.i, 1, deler[b.i].slice(0, b.o), "<!--sn-merk-slutt-->", deler[b.i].slice(b.o));
    if (si >= 0) deler.splice(si, 0, `<!--sn-merk:${n}-->`);
    else deler.splice(a.i, 1, deler[a.i].slice(0, a.o), `<!--sn-merk:${n}-->`, deler[a.i].slice(a.o));
  });

  const nyttOrd = (): number => {
    if (iRad) {
      if (!radHarOrd) {
        enheter.push("rad");
        enhet = enheter.length - 1;
        radHarOrd = true;
      }
    } else {
      enheter.push("ord");
      enhet = enheter.length - 1;
    }
    for (const i of ventende) ut[i] = ut[i].replace("data-b=\"?\"", `data-b="${enhet}"`);
    ventende.length = 0;
    return enhet;
  };
  const ord = (tekstbit: string) =>
    tekstbit.replace(/(\S+)(\s*)/g, (_, w: string, mellom: string) => `<span data-o="${nyttOrd()}">${w}${mellom}</span>`);

  for (const d of deler) {
    if (d.startsWith("<!--sn-merk")) {
      const n = /^<!--sn-merk:(\d+)-->$/.exec(d);
      const x = n ? igjen[Number(n[1])] : null;
      ut.push(x ? `<span class="sn-lv-merk ${merkeklasse(x.m.stil)}" data-merk="${escapeAttr(x.m.id)}" data-anker="${escapeAttr(`${id}.merk:${x.m.id}`)}">` : "</span>");
      continue;
    }
    if (d.startsWith("<")) {
      const m = BLOKK.exec(d);
      if (m && !d.startsWith("</")) {
        const tag = m[1].toLowerCase();
        let ekstra = ' data-b="?"';
        if (tag === "p" || tag === "li") ekstra += ` data-anker="${escapeAttr(`${id}.avsnitt:${avsnitt++}`)}"`;
        if (tag === "table") {
          ekstra += ` data-anker="${escapeAttr(`${id}.tabell${tabeller === 0 ? "" : `:${tabeller}`}`)}"`;
          tabeller++;
          iTabell = true;
          dataRad = 0;
        }
        if (tag === "tr") {
          iRad = true;
          radHarOrd = false;
          kolonne = 0;
          // Dataradene (ikke overskriftsraden) får «svar2.tabell.rad:N», N fra 0, som tabell-primitiven.
          // Overskriftsraden får «svar2.tabell.hode».
          ekstra += iHode ? ` data-anker="${escapeAttr(`${tabellnavn()}.hode`)}"` : ` data-anker="${escapeAttr(`${tabellnavn()}.rad:${dataRad++}`)}"`;
        }
        ventende.push(ut.length);
        ut.push(d.replace(/^<([a-z0-9]+)/i, `<$1${ekstra}`));
        continue;
      }
      // Cellene: «tabell.kolonne:K» på overskriftscellen (hele kolonnen), «tabell.celle:R:K» på datacellene.
      const celle = /^<(th|td)\b/i.exec(d);
      if (celle && iTabell) {
        const k = kolonne++;
        const navn = iHode ? `${tabellnavn()}.kolonne:${k}` : `${tabellnavn()}.celle:${dataRad - 1}:${k}`;
        ut.push(d.replace(/^<(th|td)/i, `<$1 data-anker="${escapeAttr(navn)}"${iHode ? ` data-sn-kolonne="${k}"` : ""}`));
        continue;
      }
      // Lenker: «svar2.lenke:N».
      if (/^<a\b/i.test(d)) {
        ut.push(d.replace(/^<a/i, `<a data-anker="${escapeAttr(`${id}.lenke:${lenker++}`)}"`));
        continue;
      }
      if (/^<thead/i.test(d)) iHode = true;
      if (/^<\/thead>/i.test(d)) iHode = false;
      if (/^<\/tr>/i.test(d)) iRad = false;
      if (/^<\/table>/i.test(d)) iTabell = false;
      ut.push(d);
      continue;
    }
    if (!d.trim()) {
      ut.push(d);
      continue;
    }
    // Markeringer: et nøyaktig utdrag innenfor samme tekstbit.
    let rest = d;
    let bit = "";
    for (const x of igjen) {
      if (x.funnet) continue;
      const kandidater = [escapeAttr(x.m.tekst), escapeTekst(x.m.tekst)];
      const funn = kandidater.map((k) => ({ k, i: rest.indexOf(k) })).find((f) => f.i >= 0);
      if (!funn) continue;
      x.funnet = true;
      const foran = rest.slice(0, funn.i);
      const selve = rest.slice(funn.i, funn.i + funn.k.length);
      bit += ord(foran);
      bit += `<span class="sn-lv-merk ${merkeklasse(x.m.stil)}" data-merk="${escapeAttr(x.m.id)}" data-anker="${escapeAttr(`${id}.merk:${x.m.id}`)}">${ord(selve)}</span>`;
      rest = rest.slice(funn.i + funn.k.length);
    }
    ut.push(bit + ord(rest));
  }
  // Blokker uten ord (tom tabellcelle, <hr>) kommer sammen med neste ord, eller til slutt.
  for (const i of ventende) ut[i] = ut[i].replace('data-b="?"', `data-b="${Math.max(0, enheter.length - 1)}"`);

  // Tider: ord med ordtider() (snitt 1/ordPerSek, ±25 %), tabellrader med 0,08 s mellom.
  const ordt = ordtider(enheter.map(() => "x").join(" "), ordPerSek, fro);
  const tider: number[] = [];
  let t = 0;
  for (let i = 0; i < enheter.length; i++) {
    if (i > 0) {
      const steg = ordPerSek > 0 ? ordt[i] - ordt[i - 1] : 0;
      t += enheter[i] === "rad" && ordPerSek > 0 ? 0.08 : steg;
    }
    tider.push(t);
  }
  return { html: ut.join(""), tider, mangler: igjen.filter((x) => !x.funnet).map((x) => x.m.tekst) };
}

/** Antall enheter som står etter dt sekunder. */
export function enheterVed(tider: number[], dt: number): number {
  if (dt < 0) return 0;
  let lo = 0;
  let hi = tider.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (tider[m] <= dt) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Et lite, deterministisk «nivå» (0–1) for lydnivået under opptak. */
export const niva = (t: Sek, fro: number) => 0.25 + 0.6 * hash01(fro + Math.floor(t * 11));
