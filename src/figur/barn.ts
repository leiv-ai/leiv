/**
 * Figurbarnet: leser tabeller og tegner figurer i en egen prosess.
 *
 * Startes per jobb av jobb.ts med `--disallow-code-generation-from-strings`, `--max-old-space-size=512` og Nodes
 * tillatelsesmodell (bare lesing av barnets egen mappe, @napi-rs/canvas og skriftfilen). Barnet får alt gjennom stdin
 * (JSON, og filens bytes i base64) og svarer med én JSON-linje på stdout. Det leser ingen filer i arbeidsmappen, skriver
 * ingen filer og åpner ingen nettforbindelser.
 *
 *   figur-barn.js --sjekk     tegner en liten figur og skriver {"ok":true}
 *   figur-barn.js             leser en jobb fra stdin: { jobb: "tabell" | "figur" | "eksport", … }
 *
 * Bare denne modulen (og tabell.ts og tegn.ts, som den laster) importerer papaparse, SheetJS og Vega.
 */

// Ingen nett i barnet: nettfunksjonene fjernes før Vega lastes (Vegas laster avviser i tillegg alt).
for (const navn of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"]) {
  try {
    Object.defineProperty(globalThis, navn, { value: undefined, configurable: false, writable: false });
  } catch {}
}

// Ingen andre native moduler i barnet: tillatelsesmodellen sjekker ikke hvor en .node-fil ligger (`--allow-addons` gjelder
// alle). Lerretet lastes derfor først, og så låses lasteren for .node-filer, før Vega og dataene lastes. Kan ikke lasteren
// låses, stopper barnet, og da tegnes ingen figurer (selvtesten feiler).
const krev = createRequire(import.meta.url);
try {
  plattformlerret();
} catch {}
const ingenNative = () => {
  throw new Error("Figurbarnet laster ikke flere native moduler.");
};
// De interne bindingene låses også: under Electron gir process._linkedBinding tilgang til Electrons egne funksjoner
// (blant annet åpning av filer og adresser og lesing av .asar-arkiver) uten tillatelsesmodellens kontroll.
for (const [mal, navn] of [
  [process, "dlopen"],
  [(krev("node:module") as { _extensions: object })._extensions, ".node"],
  [process, "_linkedBinding"],
  [process, "binding"],
] as const) {
  Object.defineProperty(mal, navn, { value: ingenNative, configurable: false, writable: false });
}

import { plattformlerret } from "./lerret.js";
import { createRequire } from "node:module";
import type { EnkelFigur, Sammendragstype } from "../filvisning/typer.js";

interface Svar {
  ok: boolean;
  feil?: string;
  [k: string]: unknown;
}

function skriv(svar: Svar): Promise<void> {
  return new Promise((resolve) => process.stdout.write(`${JSON.stringify(svar)}\n`, () => resolve()));
}

async function lesInn(): Promise<string> {
  const deler: Buffer[] = [];
  for await (const d of process.stdin) deler.push(d as Buffer);
  return Buffer.concat(deler).toString("utf8");
}

const BNP_SJEKK = {
  data: { values: [{ år: "2019", verdi: 2933 }, { år: "2020", verdi: -3 }] },
  mark: "bar",
  encoding: { x: { field: "år", type: "ordinal" }, y: { field: "verdi", type: "quantitative", axis: { format: ",.1f" } } },
};

interface Figurjobb {
  jobb: "figur";
  /** Filen: navn (for typen) og bytes i base64. Eller radene fra kallet. */
  fil?: { navn: string; data: string };
  verdier?: unknown[];
  ark?: string;
  overskrift?: boolean;
  enkel?: EnkelFigur;
  spesifikasjon?: Record<string, unknown>;
  tittel?: string;
  undertittel?: string;
  beskrivelse?: string;
  /** «data/bnp.csv» eller «kallet», til usermeta og feilmeldinger. */
  kilde: string;
  format?: "skjerm" | "lysbilde" | "dokument";
  svg?: boolean;
  /** false: bare spesifikasjonen (forhåndsvisning i panelet). */
  tegn?: boolean;
  forhandsbredde?: number;
  skrift?: string;
}

interface Tabelljobb {
  jobb: "tabell";
  fil: { navn: string; data: string };
  sti: string;
  ark?: string;
  overskrift?: boolean;
  filter?: { tekst: string; kolonne?: string };
  medRader?: boolean;
  utdrag?: number;
  gruppering?: { etter: string; verdi?: string; sammendrag?: Sammendragstype };
}

interface Eksportjobb {
  jobb: "eksport";
  spes: Record<string, unknown>;
  format: "png" | "svg";
  parametre?: [string, string | number | boolean | null][];
  undertekst?: string;
  skrift?: string;
}

async function kjor(jobb: Figurjobb | Tabelljobb | Eksportjobb): Promise<Svar> {
  if (jobb.jobb === "tabell") {
    const { lesTabell, grupper } = await import("./tabell.js");
    const t = lesTabell(jobb.sti, Buffer.from(jobb.fil.data, "base64"), jobb);
    const gruppering = jobb.gruppering ? grupper(t, jobb.gruppering.etter, jobb.gruppering.verdi, jobb.gruppering.sammendrag, jobb.sti) : undefined;
    return { ok: true, sammendrag: t.sammendrag, desimaler: { ...t.desimaler }, ...(gruppering ? { gruppering } : {}) };
  }
  if (jobb.jobb === "eksport") {
    const { tegn } = await import("./tegn.js");
    const { vaskSpes } = await import("./spes.js");
    const { spes } = vaskSpes(jobb.spes);
    const t = await tegn(spes, { format: "skjerm", parametre: jobb.parametre, png: jobb.format === "png", skrift: jobb.skrift, undertekst: jobb.undertekst });
    return { ok: true, ...(jobb.format === "png" ? { png: t.png!.toString("base64") } : { svg: t.svg }) };
  }
  if (jobb.jobb === "figur") return figur(jobb);
  return { ok: false, feil: "Ukjent jobb." };
}

/** Bygger spesifikasjonen (enkel eller full form) og tegner den. */
async function figur(j: Figurjobb): Promise<Svar> {
  const spesmodul = await import("./spes.js");
  const { Figurfeil, FIGURTEKST, enkelFigur, vaskSpes, feltIBruk, SKJEMA_V6, FIGURGRENSER } = spesmodul;
  let tabell: import("./spes.js").Tabelldata | undefined;
  if (j.fil) {
    const { lesTabell } = await import("./tabell.js");
    const t = lesTabell(j.kilde, Buffer.from(j.fil.data, "base64"), { ark: j.ark, overskrift: j.overskrift });
    if (t.rader.length > FIGURGRENSER.rader) throw new Figurfeil(FIGURTEKST.f11(t.rader.length));
    tabell = { kilde: j.kilde, kolonner: t.sammendrag.kolonner, rader: t.rader, desimaler: t.desimaler };
  } else if (j.verdier) {
    tabell = await fraVerdier(j.verdier);
  }
  let spes: Record<string, unknown>;
  const advarsler: string[] = [];
  let linje: string;
  let rader: number;
  if (j.enkel) {
    if (!tabell) throw new Figurfeil(FIGURTEKST.f5);
    const r = enkelFigur(j.enkel, tabell);
    spes = r.spes;
    advarsler.push(...r.advarsler);
    linje = r.linje;
    rader = r.antall;
  } else {
    const inn = { ...(j.spesifikasjon ?? {}) };
    if (tabell) inn.data = { values: tabell.rader };
    // Felt som verken finnes i dataene eller lages av en transformasjon (`f1`).
    const verdier = (inn.data && typeof inn.data === "object" && Array.isArray((inn.data as { values?: unknown }).values) ? (inn.data as { values: unknown[] }).values : []) as Record<string, unknown>[];
    const kolonner = tabell ? tabell.kolonner.map((k) => k.navn) : [...new Set(verdier.slice(0, 1000).flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))];
    if (kolonner.length) {
      const { brukt, laget } = feltIBruk(inn);
      for (const f of brukt) {
        if (!kolonner.includes(f) && !laget.has(f)) throw new Figurfeil(FIGURTEKST.f1(f, j.kilde === "kallet" ? "dataene" : j.kilde, kolonner));
      }
    }
    const v = vaskSpes(inn);
    spes = v.spes;
    advarsler.push(...v.advarsler);
    rader = antallRader(spes);
    linje = `Vega-Lite-figur med ${spesmodul.tallTekst(rader)} rader.`;
  }
  // Det som lagres: skjema, tittel, beskrivelse, bredden og Leivs merke.
  const tittel = j.tittel ?? "";
  spes.$schema = SKJEMA_V6;
  spes.title = j.undertittel ? { text: tittel, subtitle: j.undertittel } : tittel ? { text: tittel } : spes.title;
  if (j.beskrivelse) spes.description = j.beskrivelse;
  if (spes.width === undefined && !["facet", "repeat", "concat", "hconcat", "vconcat"].some((k) => Object.hasOwn(spes, k))) spes.width = "container";
  spes.usermeta = { leiv: { versjon: 1, kilde: j.kilde } };
  // Vask på nytt etter at Leiv har lagt inn sitt (usermeta fjernes av vaskingen og legges inn igjen).
  const vasket = vaskSpes(spes).spes;
  vasket.usermeta = { leiv: { versjon: 1, kilde: j.kilde } };
  if (j.tegn === false) return { ok: true, spes: vasket, advarsler, linje, rader };
  const { tegn } = await import("./tegn.js");
  const t = await tegn(vasket, { format: j.format ?? "skjerm", forhandsbredde: j.forhandsbredde, skrift: j.skrift, dekning: j.enkel ? "enkel" : "full" });
  advarsler.push(...t.advarsler.filter((a) => !advarsler.includes(a)));
  return {
    ok: true,
    spes: vasket,
    advarsler,
    dekning: t.dekning,
    akser: t.akser,
    linje,
    rader,
    png: t.png!.toString("base64"),
    ...(j.svg ? { svg: t.svg } : {}),
    ...(t.forhandsbilde ? { forhandsbilde: t.forhandsbilde.toString("base64") } : {}),
    bredde: Math.round(t.bredde * 2),
    hoyde: Math.round(t.hoyde * 2),
  };
}

/** Antall rader i en spesifikasjon (data.values og datasets). */
function antallRader(spes: Record<string, unknown>): number {
  let n = 0;
  const d = spes.data as { values?: unknown } | undefined;
  if (d && Array.isArray(d.values)) n += d.values.length;
  const ds = spes.datasets as Record<string, unknown> | undefined;
  if (ds && typeof ds === "object") for (const v of Object.values(ds)) if (Array.isArray(v)) n += v.length;
  return n;
}

/** Radene fra kallet som tabell: typene bestemmes som for en fil, men verdiene står som de er. */
async function fraVerdier(verdier: unknown[]): Promise<import("./spes.js").Tabelldata> {
  const { oppsummer } = await import("./tabell.js");
  const navn: string[] = [];
  for (const r of verdier.slice(0, 1000)) if (r && typeof r === "object") for (const k of Object.keys(r)) if (!navn.includes(k)) navn.push(k);
  const rader = verdier.map((r) => {
    const rad: Record<string, string | number | boolean | null> = Object.create(null);
    for (const k of navn) {
      const v = r && typeof r === "object" && Object.hasOwn(r, k) ? (r as Record<string, unknown>)[k] : null;
      rad[k] = v === undefined ? null : (v as string | number | boolean | null);
    }
    return rad;
  });
  const desimaler: Record<string, number> = Object.create(null);
  const kolonner = navn.map((k) => {
    const v = rader.map((r) => r[k]);
    const fylte = v.filter((x) => x !== null && x !== "");
    const tall = fylte.filter((x): x is number => typeof x === "number");
    const arstall = fylte.length > 0 && fylte.every((x) => (typeof x === "number" || typeof x === "string") && /^\d{4}$/.test(String(x)) && Number(x) >= 1000 && Number(x) <= 2999);
    const dato = fylte.length > 0 && fylte.every((x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x));
    const type = fylte.length === 0 ? "tom" : arstall && (/år|aar|year/i.test(k) || tall.length < fylte.length) ? "arstall" : tall.length >= 0.9 * fylte.length ? "tall" : dato ? "dato" : "tekst";
    if (type === "tall") desimaler[k] = Math.min(4, Math.max(0, ...tall.map((t) => (String(t).split(".")[1] ?? "").length)));
    if (type === "arstall") for (const r of rader) if (r[k] !== null) r[k] = String(r[k]);
    return oppsummer(k, type, rader.map((r) => (typeof r[k] === "boolean" ? String(r[k]) : (r[k] as string | number | null))));
  });
  return { kilde: "dataene i kallet", kolonner, rader, desimaler };
}

async function sjekk(): Promise<Svar> {
  const { tegn } = await import("./tegn.js");
  const skrift = process.argv.find((a) => a.startsWith("--skrift="))?.slice("--skrift=".length);
  const t = await tegn(BNP_SJEKK, { format: "skjerm", skrift });
  return { ok: Boolean(t.png && t.png.length > 100) };
}

async function hoved() {
  try {
    if (process.argv.includes("--sjekk")) return await skriv(await sjekk());
    const jobb = JSON.parse(await lesInn());
    await skriv(await kjor(jobb));
  } catch (e) {
    const melding = e instanceof Error ? e.message : String(e);
    const figurfeil = e instanceof Error && (e.name === "Figurfeil" || e.name === "Svgfeil");
    await skriv({ ok: false, feil: figurfeil ? melding : `Kunne ikke tegne figuren: ${melding.slice(0, 300)}`, kjent: figurfeil });
  }
}

void hoved().then(() => process.exit(0));
