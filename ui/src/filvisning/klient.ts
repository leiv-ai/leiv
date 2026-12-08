/*
 * Klient mot rutene for filvisningen. Felles for samtalen og panelet «Filer».
 *
 * Alle kall unntatt filadressene går gjennom `kallApi` (x-leiv-token). Filadressene (`Filinfo.url`, `Forhandsvisning`)
 * er signerte og hentes uten nøkkel, med vanlig fetch, <img> eller <iframe>. Feil fra API-et kastes som `Apifeil` med
 * HTTP-statusen, så visningene kan skille 415 (ikke pptx), 501 (ikke ferdig, eller bare i appen) og resten.
 *
 * Oppslag skal normalt gå gjennom `oppslag.ts` (buntet og bufret), ikke `slaOppStier` direkte.
 */
import { Apifeil, api, kallApi } from "../api";
import { lesJsonHendelser } from "../hendelsestrom";
import type {
  Apnehandling,
  Disposisjon,
  Filinfo,
  Filvisningsstatus,
  Forhandsvisningshendelse,
  Mappeinnhold,
  Oppslagssvar,
} from "./typer";

/** Høyst så mange stier per oppslag, og så mange tegn per sti. */
export const MAKS_STIER = 50;
export const MAKS_STILENGDE = 1024;
/** Tekst og kode over 1 MB hentes bare delvis, med Range. */
export const MAKS_TEKST_BYTES = 1024 * 1024;

const okt = (oktId: string) => `/okter/${encodeURIComponent(oktId)}/filer`;

function sporring(par: Record<string, string | undefined>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(par)) if (v !== undefined) s.set(k, v);
  return s.toString();
}

/** POST /api/okter/:id/filer/oppslag. 1–50 stier, hver høyst 1024 tegn (serveren svarer 400 ellers). */
export function slaOppStier(oktId: string, stier: string[]): Promise<Oppslagssvar> {
  return api.send<Oppslagssvar>(`${okt(oktId)}/oppslag`, { stier });
}

/**
 * POST /api/okter/:id/filer/forhandsvisning (SSE). `sider` er "alle", "ingen" eller for eksempel "1-7". Uten `sider`
 * velger serveren etter filtypen. Løses når strømmen slutter. Lukkes strømmen med `signal`, fortsetter jobben på
 * serveren (resultatet havner i hurtigbufferen).
 */
export async function forhandsvis(
  oktId: string,
  valg: { sti: string; rot?: string; sider?: string },
  ved: (h: Forhandsvisningshendelse) => void,
  signal?: AbortSignal,
): Promise<void> {
  const r = await kallApi(`${okt(oktId)}/forhandsvisning`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(valg),
    signal,
  });
  if (!r.ok || !r.body) throw await somApifeil(r);
  await lesJsonHendelser<Forhandsvisningshendelse>(r, ved);
}

/** GET /api/okter/:id/filer/disposisjon. Bare pptx: andre typer gir Apifeil med status 415. */
export function hentDisposisjon(oktId: string, sti: string, rot?: string): Promise<Disposisjon> {
  return api.hent<Disposisjon>(`${okt(oktId)}/disposisjon?${sporring({ sti, rot })}`);
}

/** GET /api/okter/:id/filer/mappe. Tom `sti` gir roten. Ett nivå, mapper først. */
export function hentMappe(oktId: string, sti = "", rot?: string): Promise<Mappeinnhold> {
  return api.hent<Mappeinnhold>(`${okt(oktId)}/mappe?${sporring({ sti, rot })}`);
}

/**
 * POST /api/okter/:id/filer/apne: «Åpne» eller «Vis i Finder» via serveren og skrivebordsappen. Utenfor appen
 * svarer serveren 501 med `kode: "bare-i-appen"` (Apifeil.data.kode).
 */
export function apneFil(oktId: string, valg: { sti: string; rot?: string; handling: Apnehandling }): Promise<{ ok: true }> {
  return api.send<{ ok: true }>(`${okt(oktId)}/apne`, valg);
}

/** GET /api/filvisning/status: om LibreOffice og rastrering (bilder av sider) finnes. */
export function hentFilvisningsstatus(): Promise<Filvisningsstatus> {
  return api.hent<Filvisningsstatus>("/filvisning/status");
}

/**
 * Henter teksten i en fil fra den signerte adressen. Filer over `maksBytes` hentes delvis med Range, og `avkortet` er da
 * true (2.7: «Viser de første 10 000 linjene» osv. avgjøres av visningen).
 */
export async function hentTekst(info: Pick<Filinfo, "url" | "storrelse">, maksBytes = MAKS_TEKST_BYTES, signal?: AbortSignal): Promise<{ tekst: string; avkortet: boolean }> {
  const delvis = info.storrelse > maksBytes;
  const r = await fetch(info.url, { credentials: "omit", signal, headers: delvis ? { range: `bytes=0-${maksBytes - 1}` } : {} });
  if (!r.ok) throw await somApifeil(r);
  const bytes = new Uint8Array(await r.arrayBuffer());
  // Et kutt midt i et tegn gir «�» til slutt. Det fjernes.
  let tekst = new TextDecoder("utf-8").decode(bytes);
  if (delvis) tekst = tekst.replace(/�+$/, "");
  return { tekst, avkortet: delvis || r.status === 206 };
}

/** Henter hele filen som bytes fra den signerte adressen (docx, pptx og xlsx tolkes i grensesnittet). */
export async function hentBytes(info: Pick<Filinfo, "url">, signal?: AbortSignal): Promise<ArrayBuffer> {
  const r = await fetch(info.url, { credentials: "omit", signal });
  if (!r.ok) throw await somApifeil(r);
  return r.arrayBuffer();
}

async function somApifeil(r: Response): Promise<Apifeil> {
  const data: unknown = await r.json().catch(() => ({}));
  const svar = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return new Apifeil(typeof svar.feil === "string" ? svar.feil : `Feil ${r.status}`, r.status, svar);
}
