/*
 * Klient for figurer og tabeller: tabellruta (filter og sammendrag), forhåndsvisning,
 * lagring og eksport av figurer, og statusen for visningstjeneren. Rene hjelpere for figurfiler står nederst og brukes
 * av kortet i svaret og panelet.
 *
 * Leivs side tolker aldri innholdet i en figur som HTML eller kode: spesifikasjonen leses med `JSON.parse`, og bare
 * tittel, beskrivelse og radene brukes (som tekst i React). Tegningen skjer i visningsrammen.
 */
import { Apifeil, kallApi } from "../api";
import { hentFilvisningsstatus } from "./klient";
import { sorterRader } from "./panel/hjelpere";
import type {
  EnkelFigur,
  Eksportformat,
  Eksportsvar,
  Figurforhandsvisning,
  Figurlagring,
  Filvisningsstatus,
  Kolonnesammendrag,
  Parameterverdier,
  Tabellsammendrag,
} from "./typer";

const okt = (oktId: string) => `/okter/${encodeURIComponent(oktId)}/filer`;

async function send<T>(sti: string, kropp: unknown, signal?: AbortSignal): Promise<T> {
  const r = await kallApi(sti, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(kropp), signal });
  const data: unknown = await r.json().catch(() => ({}));
  if (!r.ok) {
    const svar = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    throw new Apifeil(typeof svar.feil === "string" ? svar.feil : `Feil ${r.status}`, r.status, svar);
  }
  return data as T;
}

export interface Tabellvalg {
  sti: string;
  rot?: string;
  ark?: string;
  overskrift?: boolean;
  filter?: { tekst: string; kolonne?: string };
  medRader?: boolean;
}

/** POST /api/okter/:id/filer/tabell: kolonnene med type og sammendrag, og radene som passet filteret. */
export function hentTabell(oktId: string, valg: Tabellvalg, signal?: AbortSignal): Promise<Tabellsammendrag> {
  return send<Tabellsammendrag>(`${okt(oktId)}/tabell`, valg, signal);
}

/** POST /api/okter/:id/filer/figur/forhandsvis: en figur fra tabellen, lagret i hurtigbufferen (`vis`). */
export function forhandsvisFigur(oktId: string, valg: Omit<Tabellvalg, "filter" | "medRader"> & { enkel: EnkelFigur }, signal?: AbortSignal): Promise<Figurforhandsvisning> {
  return send<Figurforhandsvisning>(`${okt(oktId)}/figur/forhandsvis`, valg, signal);
}

/** POST /api/okter/:id/filer/figur/lagre: brukeren lagrer figuren selv («Lagre figur»), så Leiv spør ikke. */
export function lagreFigur(oktId: string, valg: Omit<Tabellvalg, "filter" | "medRader"> & { enkel: EnkelFigur; tittel: string }): Promise<Figurlagring> {
  return send<Figurlagring>(`${okt(oktId)}/figur/lagre`, valg);
}

/** POST /api/okter/:id/filer/figur/eksport: PNG, SVG eller CSV av en `.vl.json`, med valgene i menyene. */
export function eksporterFigur(oktId: string, valg: { sti: string; rot?: string; format: Eksportformat; parametre?: Parameterverdier }): Promise<Eksportsvar> {
  return send<Eksportsvar>(`${okt(oktId)}/figur/eksport`, valg);
}

/* ---------- Status for visningstjeneren (hentes én gang per minutt) ---------- */
const UTEN: Filvisningsstatus = { libreoffice: false, rastrering: false, visning: null, figurer: false };
let status: { tid: number; svar: Promise<Filvisningsstatus> } | undefined;

/** Statusen med `visning` og `figurer` (null og false når serveren er eldre eller ikke svarer). */
export function visningsstatus(): Promise<Filvisningsstatus> {
  if (status && Date.now() - status.tid < 60_000) return status.svar;
  const svar = hentFilvisningsstatus().then(
    (s) => ({ ...UTEN, ...s, visning: gyldigVisning(s?.visning), figurer: s?.figurer === true }),
    () => UTEN,
  );
  status = { tid: Date.now(), svar };
  return svar;
}

function gyldigVisning(v: unknown): Filvisningsstatus["visning"] {
  if (!v || typeof v !== "object") return null;
  const { port, verter } = v as { port?: unknown; verter?: unknown };
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!Array.isArray(verter)) return null;
  return { port, verter: verter.filter((x): x is string => typeof x === "string") };
}

/* =====================================================================
   Figurfiler (rene hjelpere, uten React og DOM)
   ===================================================================== */

/** Det Leivs side bruker fra en `.vl.json`. */
export interface Figurinnhold {
  tittel?: string;
  undertittel?: string;
  beskrivelse?: string;
  /** Radene i `data.values` (eller det første datasettet). Bare vanlige objekter. */
  rader: Record<string, unknown>[];
  /** Kolonnene fra nøklene i første rad. */
  kolonner: string[];
}

const egen = (o: unknown, navn: string): unknown =>
  o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, navn) ? (o as Record<string, unknown>)[navn] : undefined;

function tekstFra(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v.join(" ").trim() || undefined;
  return undefined;
}

function raderFra(spes: unknown): unknown[] {
  const data = egen(spes, "data");
  const verdier = egen(data, "values");
  if (Array.isArray(verdier)) return verdier;
  const sett = egen(spes, "datasets");
  if (sett && typeof sett === "object" && !Array.isArray(sett)) {
    const forste = Object.keys(sett)[0];
    const liste = forste === undefined ? undefined : egen(sett, forste);
    if (Array.isArray(liste)) return liste;
  }
  return [];
}

/** Leser tittel, beskrivelse og rader fra teksten i en `.vl.json`. null når teksten ikke er et JSON-objekt. */
export function lesFigur(tekst: string): Figurinnhold | null {
  let spes: unknown;
  try {
    spes = JSON.parse(tekst);
  } catch {
    return null;
  }
  if (!spes || typeof spes !== "object" || Array.isArray(spes)) return null;
  const tittel = egen(spes, "title");
  const rader = raderFra(spes).filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object" && !Array.isArray(r));
  return {
    tittel: tekstFra(tittel) ?? tekstFra(egen(tittel, "text")),
    undertittel: tekstFra(egen(tittel, "subtitle")),
    beskrivelse: tekstFra(egen(spes, "description")),
    rader,
    kolonner: rader.length ? Object.keys(rader[0]).slice(0, MAKS_FIGURKOLONNER) : [],
  };
}

/**
 * Høyst så mange kolonner i tabellen «Data». En figur kan ha én rad med 20 000 nøkler og 50 000 tomme rader (få byte),
 * og alle rader × alle kolonner frøs grensesnittet.
 */
export const MAKS_FIGURKOLONNER = 200;

/**
 * Tabellen «Data» bak en figur: høyst `maks` rader, sortert etter én kolonne. Bare cellene i radene som vises, regnes ut
 * (sorteringen ser bare på den ene kolonnen). Tall står til høyre i norsk format.
 */
export function figurdata(
  innhold: Figurinnhold,
  sortering: { kolonne: number; synkende: boolean } | null,
  maks: number,
): { overskrifter: string[]; rader: { tekst: string; tall: boolean }[][] } {
  const { rader, kolonner } = innhold;
  const sortkolonne = sortering ? kolonner[sortering.kolonne] : undefined;
  const rekkefolge =
    sortering && sortkolonne !== undefined
      ? sorterRader(
          rader.map((r, i) => [verditekst(celle(r, sortkolonne)).ra, String(i)]),
          0,
          sortering.synkende,
        ).map((r) => Number(r[1]))
      : Array.from({ length: Math.min(maks, rader.length) }, (_, i) => i);
  const tall = kolonner.map((k) => rader.slice(0, 50).some((r) => typeof celle(r, k) === "number"));
  const visning = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 10 });
  const ut = rekkefolge.slice(0, maks).map((i) =>
    kolonner.map((k, j) => {
      const c = verditekst(celle(rader[i]!, k)).ra;
      const n = tall[j] && c !== "" && Number.isFinite(Number(c)) ? Number(c) : null;
      return { tekst: n !== null ? visning.format(n) : c, tall: n !== null };
    }),
  );
  return { overskrifter: kolonner, rader: ut };
}

const norsk = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 10 });

/** En verdi fra dataene som tekst i tabellen «Data»: tall i norsk format, sann og usann som i Excel, null som tom. */
export function verditekst(v: unknown): { tekst: string; tall?: boolean; ra: string } {
  if (typeof v === "number" && Number.isFinite(v)) return { tekst: norsk.format(v), tall: true, ra: String(v) };
  if (typeof v === "string") return { tekst: v, ra: v };
  if (typeof v === "boolean") return { tekst: v ? "SANN" : "USANN", ra: v ? "SANN" : "USANN" };
  if (v === null || v === undefined) return { tekst: "", ra: "" };
  return { tekst: JSON.stringify(v), ra: JSON.stringify(v) };
}

/** Celleverdien i en rad, bare fra radens egne egenskaper (aldri fra prototypen, også for `__proto__`). */
export const celle = (rad: Record<string, unknown>, kolonne: string): unknown => (Object.hasOwn(rad, kolonne) ? rad[kolonne] : undefined);

/** «Figur · 23 rader» (metalinjen i kortet og panelet). */
export function figurmeta(rader: number | undefined): string {
  if (rader === undefined) return "Figur";
  return `Figur · ${String(rader).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ${rader === 1 ? "rad" : "rader"}`;
}

/* ---------- Sammendragsradene i tabellen ---------- */

export type Sammendragsrad = "antall" | "sum" | "snitt" | "min" | "maks";
export const SAMMENDRAGSRADER: [Sammendragsrad, string][] = [
  ["antall", "Antall"],
  ["sum", "Sum"],
  ["snitt", "Snitt"],
  ["min", "Min"],
  ["maks", "Maks"],
];

const toDesimaler = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

/** «31.12.2025» for en dato som «2025-12-31». */
function somDato(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : v;
}

/**
 * Cellen i en sammendragsrad: tall i norsk format (snitt med høyst to desimaler), årstall uten tusenskille, datoer som
 * «31.12.2025», og «6 unike» for tekst på raden «Sum». Tom når verdien ikke finnes.
 */
export function sammendragstekst(k: Kolonnesammendrag | undefined, rad: Sammendragsrad): { tekst: string; tall?: boolean } {
  if (!k) return { tekst: "" };
  if (rad === "antall") return { tekst: norsk.format(k.antall), tall: true };
  if (k.type === "tekst") return rad === "sum" && k.unike !== undefined ? { tekst: `${norsk.format(k.unike)} unike` } : { tekst: "" };
  const v = rad === "sum" ? k.sum : rad === "snitt" ? k.snitt : rad === "min" ? k.min : k.maks;
  if (v === undefined || v === null) return { tekst: "" };
  if (typeof v === "string") return { tekst: k.type === "dato" ? somDato(v) : v };
  if (!Number.isFinite(v)) return { tekst: "" };
  if (k.type === "arstall") return { tekst: rad === "snitt" ? toDesimaler.format(v).replace(/\s/g, "") : String(Math.round(v)), tall: true };
  return { tekst: rad === "snitt" ? toDesimaler.format(v) : norsk.format(v), tall: true };
}
