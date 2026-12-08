/// <reference lib="dom" />
/**
 * Leivs figurtegner i visningsrammen. Buntes til
 * dist/visning/bib/leiv-figur.<hash>.js og kjøres i `<iframe sandbox="allow-scripts">` fra visningstjeneren.
 *
 * - Leser spesifikasjonen fra `#leiv-spes` (vasket av serveren) og vasker den på nytt.
 * - Tegner med Vega-Lite og Vega uten `eval` (vega-interpreter), SVG, norsk tallformat og en laster som avviser alt.
 * - Verktøytipset bygges med `textContent`. Tegneren bruker aldri innerHTML, outerHTML, insertAdjacentHTML eller
 *   document.write.
 * - Snakker med Leiv bare gjennom porten fra håndtrykket «leiv-kanal»: klar, hoyde, livstegn, parametre og feil.
 */
import { View, parse } from "vega";
import { compile } from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { menyparametre, vaskSpes } from "../../figur/spes.js";
import { FLATER, FOKUS, NB_TALL, NB_TID, SKRIFT, brytTittel, leivConfig, losBreddeuttrykk, tilpassKategoriakse, type Tema } from "../../figur/tema.js";
import { PROTOKOLLVERSJON, type FraRamme } from "../protokoll.js";

declare const LEIV_SKRIFT: string;

let port: MessagePort | null = null;
const ko: FraRamme[] = [];
const send = (m: FraRamme) => {
  if (port) port.postMessage(m);
  else if (ko.length < 20) ko.push(m);
};

// Håndtrykket: Leiv sender «leiv-kanal» med en port én gang. Alt annet ignoreres.
window.addEventListener("message", (e) => {
  if (port || e.source !== window.parent || e.data !== "leiv-kanal" || !e.ports?.[0]) return;
  port = e.ports[0];
  port.onmessage = (m) => {
    const d = m.data as { type?: unknown; tema?: unknown } | null;
    if (d && d.type === "tema" && (d.tema === "lys" || d.tema === "mork") && d.tema !== tema) {
      tema = d.tema;
      void tegn();
    }
  };
  for (const m of ko.splice(0)) port.postMessage(m);
  setInterval(() => send({ type: "livstegn" }), 1000);
});

let tema: Tema = new URLSearchParams(location.search).get("tema") === "mork" ? "mork" : "lys";
let view: View | null = null;
let spes: Record<string, unknown> | null = null;
let klarSendt = false;
const verdier = new Map<string, unknown>();

const SPERRET = {
  load: () => Promise.reject(new Error("Figurer i Leiv henter ingenting.")),
  sanitize: () => Promise.reject(new Error("Figurer i Leiv har ingen lenker.")),
  http: () => Promise.reject(new Error("Ingen nett.")),
  file: () => Promise.reject(new Error("Ingen filer.")),
};

/* ---------- Stil og elementer ---------- */

function stil(): void {
  const f = FLATER[tema];
  const s = document.getElementById("leiv-stil") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "leiv-stil" }));
  s.textContent =
    `@font-face{font-family:"Inter Variable";src:url("/vis/bib/${LEIV_SKRIFT}") format("woff2");font-weight:100 900;font-display:swap}` +
    `html,body{margin:0;padding:0;background:${f.flate};color:${f.tekst};font:13px/1.4 ${SKRIFT}}` +
    `#figur{width:100%}#figur svg{display:block;max-width:100%}` +
    `#valg{display:flex;flex-wrap:wrap;gap:8px 16px;padding:8px 8px 0}#valg:empty{display:none}` +
    `#valg .vega-bind{display:flex;align-items:center;gap:6px;font:13px ${SKRIFT};color:${f.tekst}}` +
    `#valg select,#valg input{font:13px ${SKRIFT};color:${f.tekst};background:${f.flate};border:1px solid ${f.linje};border-radius:6px;padding:4px 8px}` +
    `#valg input[type=range]{padding:0}#valg .vega-bind-name{color:${f.dempet}}` +
    `:focus-visible{outline:2px solid ${FOKUS[tema]};outline-offset:2px}` +
    `#tips{position:fixed;z-index:10;pointer-events:none;max-width:280px;padding:6px 8px;border-radius:6px;background:${f.flate};color:${f.tekst};` +
    `border:1px solid ${f.linje};box-shadow:0 2px 8px rgba(0,0,0,.15);font:12px/1.4 ${SKRIFT}}#tips[hidden]{display:none}` +
    `#tips div{display:flex;gap:10px;justify-content:space-between}#tips span{color:${f.dempet}}#tips b{font-weight:600}`;
  document.documentElement.dataset.tema = tema;
}

function element(id: string, tag = "div"): HTMLElement {
  let e = document.getElementById(id);
  if (!e) {
    e = document.createElement(tag);
    e.id = id;
    document.body.appendChild(e);
  }
  return e;
}

/* ---------- Verktøytips (textContent, aldri HTML) ---------- */

const formatTall = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

function visTips(_h: unknown, event: MouseEvent, _item: unknown, verdi: unknown): void {
  const tips = element("tips");
  tips.setAttribute("role", "tooltip");
  if (verdi === null || verdi === undefined || verdi === "") {
    tips.hidden = true;
    return;
  }
  tips.replaceChildren();
  const rader: [string, unknown][] = typeof verdi === "object" ? Object.entries(verdi as Record<string, unknown>) : [["", verdi]];
  for (const [n, v] of rader.slice(0, 12)) {
    const rad = document.createElement("div");
    if (n) {
      const s = document.createElement("span");
      s.textContent = String(n).slice(0, 80);
      rad.appendChild(s);
    }
    const b = document.createElement("b");
    b.textContent = (typeof v === "number" ? formatTall.format(v) : String(v)).slice(0, 120);
    rad.appendChild(b);
    tips.appendChild(rad);
  }
  tips.hidden = false;
  const r = tips.getBoundingClientRect();
  const x = Math.min(event.clientX + 12, innerWidth - r.width - 4);
  const y = event.clientY + 14 + r.height > innerHeight ? event.clientY - r.height - 10 : event.clientY + 14;
  tips.style.left = `${Math.max(4, x)}px`;
  tips.style.top = `${Math.max(4, y)}px`;
}

/* ---------- Tegning ---------- */

function feil(melding: string): void {
  send({ type: "feil", melding: melding.slice(0, 300) });
}

/* ---------- Tittelen i linjer ---------- */

let maleflate: CanvasRenderingContext2D | null = null;
const tekstbredde = (tekst: string, storrelse: number, vekt: number): number => {
  maleflate ??= document.createElement("canvas").getContext("2d");
  if (!maleflate) return tekst.length * storrelse * 0.6;
  maleflate.font = `${vekt} ${storrelse}px ${SKRIFT}`;
  return maleflate.measureText(tekst).width;
};

/** Plassen tittelen har: bredden på rammen minus 8 px luft på hver side (padding i temaet) og litt slingringsmonn. */
const tittelbredde = () => Math.max(120, (document.documentElement.clientWidth || 640) - 20);

/**
 * Tittelen brutt og etikettene på x regnet ut for bredden nå. Plottet er om lag 56 px smalere enn rammen (luft og
 * y-aksen). Blir resultatet et annet enn i forrige tegning, tegnes figuren på nytt.
 */
const tilpasset = (s: Record<string, unknown>) => tilpassKategoriakse(losBreddeuttrykk(brytTittel(s, tittelbredde(), tekstbredde), tittelbredde() - 36), tittelbredde() - 36, tekstbredde);
const xakse = (s: unknown) => (s as { encoding?: { x?: { axis?: unknown } } } | null)?.encoding?.x?.axis ?? null;
const tilpasning = (s: Record<string, unknown>) => JSON.stringify([s.title ?? null, xakse(s), Array.isArray(s.layer) ? s.layer.map(xakse) : null]);
let sisteTilpasning = "";

let parametreTimer: ReturnType<typeof setTimeout> | undefined;
function sendParametre(): void {
  clearTimeout(parametreTimer);
  parametreTimer = setTimeout(() => {
    const ut: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of verdier) if (v === null || ["string", "number", "boolean"].includes(typeof v)) ut[k] = v as string | number | boolean | null;
    send({ type: "parametre", verdier: ut });
  }, 200);
}

async function tegn(): Promise<void> {
  if (!spes) return;
  stil();
  const valg = element("valg");
  const figur = element("figur");
  element("tips").hidden = true;
  view?.finalize();
  view = null;
  valg.replaceChildren();
  figur.replaceChildren();
  // Startverdiene i menyene er de siste brukeren valgte (temaet kan byttes etter et valg).
  const med = { ...spes } as Record<string, unknown>;
  if (Array.isArray(med.params)) {
    med.params = (med.params as Record<string, unknown>[]).map((p) => (p && typeof p.name === "string" && verdier.has(p.name) ? { ...p, value: verdier.get(p.name) } : p));
  }
  if (med.height === undefined && !["facet", "repeat", "concat", "hconcat", "vconcat"].some((k) => Object.hasOwn(med, k))) med.height = 300;
  // En lang tittel skal ikke gjøre plottet smalere eller bli klippet i et smalt panel.
  // Med fast bredde (også i en facet) regnes etikettene på x ut for den bredden, så ingen navn forsvinner.
  const tegnes = med.width === "container" ? tilpasset(med) : tilpassKategoriakse(med, tittelbredde() - 36, tekstbredde);
  sisteTilpasning = tilpasning(tegnes);
  try {
    const { spec } = compile(tegnes as never, { config: leivConfig(tema) as never });
    view = new View(parse(spec, undefined, { ast: true }), {
      expr: expressionInterpreter as never,
      container: figur,
      bind: valg,
      renderer: "svg",
      hover: true,
      locale: { number: NB_TALL, time: NB_TID } as never,
      loader: SPERRET as never,
      tooltip: visTips as never,
    } as never);
    view.logLevel(0);
    for (const p of menyparametre(spes)) {
      try {
        if (!verdier.has(p.name)) verdier.set(p.name, view.signal(p.name));
        view.addSignalListener(p.name, (_n, v) => {
          verdier.set(p.name, v);
          sendParametre();
        });
      } catch {}
    }
    await view.runAsync();
    // Tekstalternativet: beskrivelsen står som aria-label på SVG-en (Vega gjør det), og rammen har title fra Leiv.
  } catch (e) {
    feil(String((e as Error)?.message ?? e));
    return;
  }
  if (!klarSendt) {
    klarSendt = true;
    send({ type: "klar", versjon: PROTOKOLLVERSJON, art: "figur" });
    if (verdier.size) sendParametre();
  }
  sendHoyde();
}

let sisteHoyde = 0;
function sendHoyde(): void {
  const h = Math.ceil(document.documentElement.scrollHeight);
  if (h && h !== sisteHoyde) {
    sisteHoyde = h;
    send({ type: "hoyde", px: Math.min(4000, h) });
  }
}

function start(): void {
  const kilde = document.getElementById("leiv-spes");
  let data: unknown;
  try {
    data = JSON.parse(kilde?.textContent ?? "null");
  } catch {
    data = null;
  }
  stil();
  if (data && typeof data === "object" && typeof (data as { leivFeil?: unknown }).leivFeil === "string") {
    send({ type: "klar", versjon: PROTOKOLLVERSJON, art: "figur" });
    klarSendt = true;
    return feil((data as { leivFeil: string }).leivFeil);
  }
  try {
    spes = vaskSpes(data).spes;
  } catch (e) {
    send({ type: "klar", versjon: PROTOKOLLVERSJON, art: "figur" });
    klarSendt = true;
    return feil(String((e as Error)?.message ?? e));
  }
  let nyTegning: ReturnType<typeof setTimeout> | undefined;
  new ResizeObserver(() => {
    sendHoyde();
    if (spes && spes.width === "container" && tilpasning(tilpasset(spes)) !== sisteTilpasning) {
      clearTimeout(nyTegning);
      nyTegning = setTimeout(() => void tegn(), 100);
      return;
    }
    view?.resize();
    void view?.runAsync().then(sendHoyde);
  }).observe(document.documentElement);
  void tegn();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
