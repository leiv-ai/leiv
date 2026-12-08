/*
 * Én felles forbindelse til GET /api/hendelser for hele siden.
 *
 * EventSource kan ikke sende egne hoder, og API-et godtar ingen informasjonskapsel. Strømmen leses derfor med fetch, med
 * tilgangsnøkkelen i x-leiv-token. Serveren sender «data: <json>» etterfulgt av en tom linje, og «: hjerteslag» hvert
 * 25. sekund (server.ts). Forbindelsen er åpen så lenge noen lytter, og kobles til igjen etter 2 s når den brytes.
 *
 * Her ligger også tolkingen av server-sent events som api.strom, innloggingen i koblinger-api.ts og Samtale.tsx bruker.
 */
import { merkSvar, tilgangKlar, TILGANGSHODE, tilgangshoder, vedNyNokkel } from "./tilgang";

/* =====================================================================
   Tolking av server-sent events
   ===================================================================== */
export interface SseHendelse {
  /** «message» når serveren ikke oppgir noe navn (slik EventSource gjør). */
  event: string;
  data: string;
}

/**
 * Lager en leser som tar imot tekst i biter og kaller `ved` for hver hele hendelse. Følger reglene for server-sent events:
 * linjer slutter med \n, \r\n eller \r, «data:»-linjer slås sammen med \n, «event:» gir navnet, og linjer som starter med
 * «:» er kommentarer (hjerteslag). En hendelse uten tom linje etter seg når strømmen slutter, forkastes.
 */
export function lagSseLeser(ved: (h: SseHendelse) => void): (bit: string) => void {
  let buffer = "";
  let data: string[] = [];
  let event = "";
  const linje = (l: string) => {
    if (l === "") {
      if (data.length) ved({ event: event || "message", data: data.join("\n") });
      data = [];
      event = "";
      return;
    }
    if (l.startsWith(":")) return;
    const i = l.indexOf(":");
    const felt = i < 0 ? l : l.slice(0, i);
    let verdi = i < 0 ? "" : l.slice(i + 1);
    if (verdi.startsWith(" ")) verdi = verdi.slice(1);
    if (felt === "data") data.push(verdi);
    else if (felt === "event") event = verdi;
  };
  return (bit: string) => {
    buffer += bit;
    // En \r til slutt kan være første halvdel av \r\n: vent på neste bit.
    const hold = buffer.endsWith("\r") ? 1 : 0;
    const linjer = buffer.slice(0, buffer.length - hold).split(/\r\n|\r|\n/);
    buffer = (linjer.pop() ?? "") + buffer.slice(buffer.length - hold);
    for (const l of linjer) linje(l);
  };
}

/** Leser en strøm av server-sent events fra et svar. `vedBit` kalles for hver bit som kommer (også hjerteslag). */
export async function lesSse(r: Response, ved: (h: SseHendelse) => void, vedBit?: () => void): Promise<void> {
  if (!r.body) return;
  const leser = r.body.getReader();
  const dekoder = new TextDecoder();
  const mat = lagSseLeser(ved);
  for (;;) {
    const { value, done } = await leser.read();
    if (done) break;
    vedBit?.();
    mat(dekoder.decode(value, { stream: true }));
  }
}

/** Som lesSse, men gir data tolket som JSON (bare navnløse hendelser, som EventSource.onmessage). Ugyldig JSON hoppes over. */
export function lesJsonHendelser<T>(r: Response, ved: (h: T) => void, vedBit?: () => void): Promise<void> {
  return lesSse(
    r,
    (h) => {
      if (h.event !== "message") return;
      let data: T;
      try {
        data = JSON.parse(h.data) as T;
      } catch {
        return;
      }
      ved(data);
    },
    vedBit,
  );
}

/* =====================================================================
   Den felles forbindelsen
   ===================================================================== */
export const GJENOPPRETT_MS = 2000;
/** Ingen bytes på så lenge (serveren sender hjerteslag hvert 25. s): forbindelsen regnes som død, for eksempel etter dvale. */
const STILLE_MS = 70_000;
/** Venter litt før forbindelsen lukkes når siste lytter går (StrictMode og sidebytter melder seg av og på igjen med en gang). */
const LUKK_MS = 1000;

interface Abonnent {
  ved: (data: unknown) => void;
  tilkoblet?: () => void;
}

const abonnenter = new Set<Abonnent>();
let kontroller: AbortController | null = null;
/** Serveren har sendt «tilkoblet» på forbindelsen som er åpen nå. */
let erTilkoblet = false;
/** Serveren svarte 401: vent på en ny nøkkel (Leiv åpnet på nytt i en annen fane) før det prøves igjen. */
let venterPaNokkel = false;
let gjenopprettTid: ReturnType<typeof setTimeout> | undefined;
let lukkTid: ReturnType<typeof setTimeout> | undefined;
let stilleTid: ReturnType<typeof setTimeout> | undefined;
let nokkelLytter: (() => void) | null = null;

function del(data: unknown): void {
  const tilkobling = (data as { type?: unknown } | null)?.type === "tilkoblet";
  if (tilkobling) erTilkoblet = true;
  for (const a of [...abonnenter]) {
    if (!abonnenter.has(a)) continue;
    try {
      if (tilkobling) a.tilkoblet?.();
      a.ved(data);
    } catch (e) {
      console.error(e);
    }
  }
}

function vakt(k: AbortController): void {
  clearTimeout(stilleTid);
  stilleTid = setTimeout(() => k.abort(), STILLE_MS);
}

function koble(): void {
  clearTimeout(gjenopprettTid);
  gjenopprettTid = undefined;
  venterPaNokkel = false;
  erTilkoblet = false;
  const k = new AbortController();
  kontroller = k;
  void (async () => {
    let utenTilgang = false;
    // 401 på et kall med en nøkkel som ikke gjelder lenger (se merkSvar): prøv straks igjen med den nye.
    let nyNokkel = false;
    try {
      // Som kallApi: vent på tilgangssjekken ved oppstart, så strømmen åpnes med nøkkelen serveren har godtatt.
      await tilgangKlar();
      if (kontroller !== k) return;
      const tilgang = tilgangshoder();
      const r = await fetch("/api/hendelser", {
        headers: { accept: "text/event-stream", ...tilgang },
        credentials: "omit",
        cache: "no-store",
        signal: k.signal,
      });
      utenTilgang = merkSvar(r, tilgang[TILGANGSHODE] ?? "");
      nyNokkel = r.status === 401 && !utenTilgang;
      if (r.ok && r.body) {
        vakt(k);
        await lesJsonHendelser<unknown>(r, del, () => vakt(k));
      }
    } catch {
      // Nettverksfeil, Leiv stoppet eller avbrutt (vakt eller stopp()).
    }
    if (kontroller !== k) return;
    clearTimeout(stilleTid);
    kontroller = null;
    erTilkoblet = false;
    if (!abonnenter.size) return;
    if (utenTilgang) {
      venterPaNokkel = true;
      return;
    }
    gjenopprettTid = setTimeout(koble, nyNokkel ? 0 : GJENOPPRETT_MS);
  })();
}

function stopp(): void {
  clearTimeout(gjenopprettTid);
  gjenopprettTid = undefined;
  clearTimeout(stilleTid);
  const k = kontroller;
  kontroller = null;
  erTilkoblet = false;
  venterPaNokkel = false;
  k?.abort();
}

/**
 * Lytter på GET /api/hendelser. `ved` får hver hendelse tolket som JSON (også «tilkoblet»). `tilkoblet` kalles hver gang
 * forbindelsen er (gjen)opprettet, og med en gang hvis den allerede er åpen. Gir en funksjon som slutter å lytte.
 */
export function lyttPaHendelsestrom(ved: (data: unknown) => void, valg: { tilkoblet?: () => void } = {}): () => void {
  if (typeof window === "undefined" || typeof fetch !== "function") return () => {};
  const a: Abonnent = { ved, tilkoblet: valg.tilkoblet };
  abonnenter.add(a);
  clearTimeout(lukkTid);
  nokkelLytter ??= vedNyNokkel(() => {
    if (venterPaNokkel && abonnenter.size) koble();
  });
  // Er forbindelsen åpen, brukes den. Venter en gjenoppkobling eller en ny nøkkel, går den som planlagt.
  if (kontroller) {
    if (erTilkoblet && a.tilkoblet) queueMicrotask(() => abonnenter.has(a) && erTilkoblet && a.tilkoblet?.());
  } else if (!venterPaNokkel && gjenopprettTid === undefined) koble();
  return () => {
    if (!abonnenter.delete(a) || abonnenter.size) return;
    clearTimeout(lukkTid);
    lukkTid = setTimeout(() => {
      if (!abonnenter.size) stopp();
    }, LUKK_MS);
  };
}

/** Bare for tester: om forbindelsen er åpen, og antall lyttere. */
export function hendelsestromTilstand(): { apen: boolean; lyttere: number; venterPaNokkel: boolean } {
  return { apen: kontroller !== null, lyttere: abonnenter.size, venterPaNokkel };
}
