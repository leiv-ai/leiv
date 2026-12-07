/*
 * Adressen til en visningsramme. Ren TS uten React, så testene kan bruke den
 * i Node.
 *
 * - `src` er alltid `http://<vert>:<visningsport><Filinfo.vis>?tema=<lys|mork>`, og `vis` må være en sti på
 *   visningstjeneren (`/vis/figur/…` eller `/vis/html/…`). Alt annet gir null, så en ramme aldri peker et annet sted.
 * - Verten er den første i `status.visning.verter` som er et annet nettsted enn Leiv selv (`location.hostname`). Et
 *   undernavn av Leivs vert (vis.localhost når Leiv er på localhost) regnes som samme nettsted og hoppes over.
 * - Kommer ikke `klar` fra den første verten, prøves den neste én gang (`nesteVert`), og valget huskes i
 *   `sessionStorage["leiv-visvert"]`.
 */
import type { Filvisningsstatus } from "../filvisning/typer";

export type Tema = "lys" | "mork";

/** Nøkkelen i sessionStorage for verten som virket (eller den neste etter en som ikke svarte). */
export const VERT_NOKKEL = "leiv-visvert";

/** Vertene visningstjeneren svarer på, i rekkefølgen grensesnittet prøver dem. */
export const KJENTE_VERTER = ["vis.localhost", "localhost", "127.0.0.1"] as const;

/** Stien til en figur eller en HTML-side på visningstjeneren: `/vis/figur/<signatur>/<navn>` eller `/vis/html/…`. */
const VISSTI = /^\/vis\/(figur|html)\/[A-Za-z0-9_.~-]+\/[^/?#\\\s]+$/;

/** Vertsnavnet uten klammer og punktum til slutt, med små bokstaver. */
function normaliser(vert: string): string {
  return vert.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/** Samme nettsted: likt vertsnavn, eller det ene er et undernavn av det andre (vis.localhost og localhost). */
export function sammeNettsted(a: string, b: string): boolean {
  const x = normaliser(a);
  const y = normaliser(b);
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

/** Vertene fra statusen som rammen kan bruke: bare de kjente, og bare de som er et annet nettsted enn Leiv. */
export function kandidater(status: Pick<Filvisningsstatus, "visning">, egenVert: string): string[] {
  const verter = status.visning?.verter ?? [];
  return verter.filter((v) => (KJENTE_VERTER as readonly string[]).includes(v) && !sammeNettsted(v, egenVert));
}

/** Verten rammen skal bruke: den husket verten når den fortsatt er en kandidat, ellers den første. null uten tjener. */
export function velgVert(status: Pick<Filvisningsstatus, "visning">, egenVert: string, husket?: string | null): string | null {
  const k = kandidater(status, egenVert);
  if (!k.length) return null;
  return husket && k.includes(husket) ? husket : k[0];
}

/** Verten etter `gjeldende` blant kandidatene, eller null når det ikke finnes flere. */
export function nesteVert(status: Pick<Filvisningsstatus, "visning">, egenVert: string, gjeldende: string): string | null {
  const k = kandidater(status, egenVert);
  const i = k.indexOf(gjeldende);
  return i >= 0 && i + 1 < k.length ? k[i + 1] : null;
}

/** Er `vis` en sti på visningstjeneren for figurer eller HTML? */
export function gyldigVissti(vis: string | undefined, art?: "figur" | "html"): vis is string {
  if (typeof vis !== "string" || vis.length > 8192) return false;
  const m = VISSTI.exec(vis);
  return Boolean(m && (!art || m[1] === art));
}

/**
 * Adressen til rammen: `http://<vert>:<port><vis>?tema=<tema>`. null når visningstjeneren ikke kjører, når ingen vert
 * passer, eller når `vis` ikke er en sti på visningstjeneren.
 */
export function visAdresse(
  status: Pick<Filvisningsstatus, "visning">,
  vis: string | undefined,
  tema: Tema,
  valg: { egenVert: string; husket?: string | null; vert?: string } = { egenVert: "" },
): string | null {
  const port = status.visning?.port;
  if (!port || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!gyldigVissti(vis)) return null;
  const k = kandidater(status, valg.egenVert);
  const vert = valg.vert && k.includes(valg.vert) ? valg.vert : velgVert(status, valg.egenVert, valg.husket);
  if (!vert) return null;
  return `http://${vert}:${port}${vis}?tema=${tema === "mork" ? "mork" : "lys"}`;
}

/** Lager for den husket verten (sessionStorage i nettleseren, et kart i testene). */
export interface Vertslager {
  getItem(n: string): string | null;
  setItem(n: string, v: string): void;
}

/** Den husket verten, når den er en av de kjente. */
export function lesHusketVert(lager: Vertslager | undefined): string | null {
  try {
    const v = lager?.getItem(VERT_NOKKEL) ?? null;
    return v && (KJENTE_VERTER as readonly string[]).includes(v) ? v : null;
  } catch {
    return null;
  }
}

export function huskVert(lager: Vertslager | undefined, vert: string): void {
  try {
    if ((KJENTE_VERTER as readonly string[]).includes(vert)) lager?.setItem(VERT_NOKKEL, vert);
  } catch {
    // Privat modus eller fullt lager: valget gjelder bare til siden lastes på nytt.
  }
}
