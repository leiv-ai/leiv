/*
 * Tilgang til Leivs API uten informasjonskapsel.
 *
 * Når engangskoden løses inn (/?kode=…), sender serveren nettleseren videre til /#okt=<øktnøkkel>. Fragmentet sendes
 * aldri til noen server. Denne modulen leser nøkkelen og fjerner den fra adressen. Den legges i localStorage["leiv-okt"]
 * og tas i bruk først når serveren har godtatt den (GET /api/tilgang svarer 200). En lenke til Leivs egen adresse med en
 * oppdiktet #okt= (fra e-post eller et modellsvar) skal ikke kunne erstatte en nøkkel som virker, og logge ut alle faner.
 * localStorage er bundet til opprinnelsen (vert og port), så andre tjenester på 127.0.0.1 kan ikke lese den. En
 * informasjonskapsel sender nettleseren derimot til alle porter på samme vert. Nøkkelen følger hvert kall mot /api som
 * x-leiv-token (tilgangshoder()).
 *
 * Modulen må lastes før alt annet (første import i main.tsx), så fragmentet er borte før App leser ruten.
 *
 * Oppstarten: kall mot API-et venter til tilgangssjekken er ferdig (tilgangKlar), så de sendes
 * med nøkkelen serveren har godtatt, ikke uten nøkkel eller med en gammel nøkkel fra før Leiv ble startet på nytt. En
 * 401 på et kall som ble sendt med en annen nøkkel enn den som gjelder nå, eller mens en nøkkel fra adressen prøves,
 * betyr ikke at tilgangen er borte (merkSvar).
 *
 * Svarer ikke serveren på sjekken (høyst TIDSGRENSE_MS), brukes nøkkelen fra adressen likevel. Den ligger da i
 * sessionStorage[SESJONSNOKKEL] (bare dette vinduet) til serveren har godtatt eller avvist den, så en ny lasting av siden
 * («Prøv igjen» på «Fikk ikke kontakt med Leiv») prøver den igjen. Godtar serveren den senere, lagres den (bekreft).
 */

export const LAGRINGSNOKKEL = "leiv-okt";
export const SESJONSNOKKEL = "leiv-okt-ny";
export const TILGANGSHODE = "x-leiv-token";
/** Så lenge venter siden på svar fra GET /api/tilgang. Uten svar blir resultatet «ukjent». */
export const TIDSGRENSE_MS = 10_000;
let tidsgrense = TIDSGRENSE_MS;

let nokkel = "";
/** Nøkkelen fra adressen, før serveren har godtatt den (sjekkTilgang). */
let kandidat: string | null = null;
/** Nøkkelen fra adressen som brukes uten at serveren har svart på den (provKandidat). Lagres når serveren godtar den. */
let ubekreftet: string | null = null;
/** Hvor mange nøkler fra adressen som prøves nå (provKandidat). */
let proverKandidat = 0;
/** Tilgangssjekkene som pågår (sjekkTilgang). Kall mot API-et venter på dem (tilgangKlar). */
const pagaende = new Set<Promise<unknown>>();
/** Teksten fra serverens 401-svar når tilgangen er borte («Mangler tilgang. Skriv «leiv» …»). */
let tapt: string | null = null;
const tapLyttere = new Set<(melding: string) => void>();
const nyNokkelLyttere = new Set<() => void>();

function lesLagret(): string {
  try {
    return localStorage.getItem(LAGRINGSNOKKEL) ?? "";
  } catch {
    return "";
  }
}

function lagre(verdi: string): void {
  try {
    localStorage.setItem(LAGRINGSNOKKEL, verdi);
  } catch {
    // Privat modus eller blokkert lagring: nøkkelen gjelder bare så lenge siden er åpen.
  }
}

function lesSesjon(): string {
  try {
    return sessionStorage.getItem(SESJONSNOKKEL) ?? "";
  } catch {
    return "";
  }
}

/** Husker nøkkelen fra adressen i dette vinduet til serveren har svart på den (null glemmer den). */
function husk(verdi: string | null): void {
  try {
    if (verdi) sessionStorage.setItem(SESJONSNOKKEL, verdi);
    else sessionStorage.removeItem(SESJONSNOKKEL);
  } catch {}
}

/** Serveren har godtatt nøkkelen: bruk den, og lagre den. */
function bekreft(verdi: string): void {
  nokkel = verdi;
  ubekreftet = null;
  lagre(verdi);
  husk(null);
}

/** Øktnøkkelen er base64url (crypto.randomBytes i server.ts). Alt annet avvises. */
const GYLDIG = /^[A-Za-z0-9_-]{8,200}$/;

/**
 * Finner `okt=<nøkkel>` i et fragment («#okt=abc», «#/innstillinger?okt=abc»). Gir nøkkelen (tom når verdien er ugyldig)
 * og fragmentet som blir igjen uten den («» når ingenting er igjen). Uten `okt=` gis fragmentet uendret.
 */
export function tolkFragment(hash: string): { nokkel?: string; rest: string } {
  const h = hash.replace(/^#/, "");
  const m = /(^|[&?])okt=([^&]*)/.exec(h);
  if (!m) return { rest: hash };
  let verdi = "";
  try {
    verdi = decodeURIComponent(m[2]);
  } catch {}
  let rest = m[1] ? h.slice(0, m.index) + h.slice(m.index + m[0].length) : h.slice(m[0].length).replace(/^&/, "");
  rest = rest.replace(/[?&]$/, "");
  return { nokkel: GYLDIG.test(verdi) ? verdi : "", rest: rest ? `#${rest}` : "" };
}

/**
 * Leser `#okt=` fra adressen og fjerner den fra adressefeltet og historikken. Nøkkelen lagres ikke ennå: sjekkTilgang
 * spør serveren først, og beholder den gamle nøkkelen hvis den nye ikke gjelder. Til serveren har svart, huskes den i
 * dette vinduet (sessionStorage).
 */
export function lesNokkelFraAdresse(): void {
  if (typeof location === "undefined") return;
  const { nokkel: ny, rest } = tolkFragment(location.hash);
  if (ny === undefined) return;
  if (ny && ny !== nokkel) {
    kandidat = ny;
    husk(ny);
  }
  try {
    history.replaceState(history.state, "", `${location.pathname}${location.search}${rest}`);
  } catch {}
}

/** Hodet med nøkkelen til kall mot /api. Tomt når siden ikke har noen nøkkel. */
export function tilgangshoder(): Record<string, string> {
  return nokkel ? { [TILGANGSHODE]: nokkel } : {};
}

/** Om siden har en nøkkel. Om den gjelder, vet bare serveren (sjekkTilgang). */
export function harTilgang(): boolean {
  return nokkel !== "";
}

/** Teksten fra 401-svaret når tilgangen er borte, ellers null. */
export function utenTilgang(): string | null {
  return tapt;
}

/** Tilgangen er borte (401 fra /api). Viser «Leiv må åpnes på nytt» (main.tsx). */
export function meldUtenTilgang(melding: string): void {
  tapt = melding.trim();
  for (const l of [...tapLyttere]) l(tapt);
}

/** Kalles når tilgangen forsvinner. Gir en funksjon som slutter å lytte. */
export function vedUtenTilgang(fn: (melding: string) => void): () => void {
  tapLyttere.add(fn);
  return () => {
    tapLyttere.delete(fn);
  };
}

/** Kalles når en annen fane har fått en ny nøkkel (Leiv er åpnet på nytt). Gir en funksjon som slutter å lytte. */
export function vedNyNokkel(fn: () => void): () => void {
  nyNokkelLyttere.add(fn);
  return () => {
    nyNokkelLyttere.delete(fn);
  };
}

/** Leser feilteksten i et 401-svar uten å bruke opp svaret for den som kalte. */
async function feiltekst(r: Response): Promise<string> {
  try {
    const d = (await r.clone().json()) as { feil?: unknown };
    return typeof d?.feil === "string" ? d.feil : "";
  } catch {
    return "";
  }
}

/**
 * Om en 401 på et kall som ble sendt med nøkkelen `brukt` («» uten nøkkel), betyr at tilgangen er borte. Ikke når en
 * annen nøkkel gjelder nå (kallet ble sendt før den ble tatt i bruk), og ikke mens en nøkkel fra adressen prøves: da
 * avgjør sjekkTilgang.
 */
export function telle401(brukt: string): boolean {
  return proverKandidat === 0 && brukt === nokkel;
}

/**
 * Sjekker hvert svar fra /api: 401 betyr at nøkkelen mangler eller ikke gjelder lenger (Leiv er startet på nytt), se
 * telle401. `brukt` er nøkkelen kallet ble sendt med. Gir true når tilgangen er meldt borte.
 */
export function merkSvar(r: Response, brukt: string): boolean {
  // Alle ruter under /api (unntatt filadressene, som ikke går hit) krever en gyldig nøkkel. Et vellykket svar på et kall
  // med nøkkelen fra adressen som brukes uten svar fra tilgangssjekken, betyr at serveren godtar den.
  if (r.ok && brukt && brukt === ubekreftet && brukt === nokkel) bekreft(brukt);
  if (r.status !== 401 || !telle401(brukt)) return false;
  void feiltekst(r).then(meldUtenTilgang);
  return true;
}

/**
 * Venter til tilgangssjekkene som pågår, er ferdige. Kall mot API-et venter på dette (kallApi, hendelsesstrømmen og
 * opplastingen), så de sendes med nøkkelen serveren har godtatt. Pågår ingen sjekk, er den klar med en gang (for
 * eksempel på render-siden for filmene, som ikke sjekker tilgangen).
 */
export async function tilgangKlar(): Promise<void> {
  while (pagaende.size) await Promise.allSettled([...pagaende]);
}

/**
 * GET /api/tilgang med nøkkelen `verdi` («» uten nøkkel). Gir opp når svaret ikke har kommet innen TIDSGRENSE_MS, så ingen
 * kall venter for alltid. Tidsgrensen gjelder bare til svaret kommer, ikke lesingen av innholdet.
 */
async function hentTilgang(verdi: string): Promise<Response> {
  const avbryt = new AbortController();
  const tid = setTimeout(() => avbryt.abort(), tidsgrense);
  try {
    return await fetch("/api/tilgang", {
      headers: verdi ? { [TILGANGSHODE]: verdi } : {},
      credentials: "omit",
      cache: "no-store",
      signal: avbryt.signal,
    });
  } finally {
    clearTimeout(tid);
  }
}

/** Spør serveren om en nøkkel gjelder: «ja» (200), «nei» (401) eller «ukjent» (svarer ikke innen tidsgrensen). */
async function gjelder(verdi: string): Promise<"ja" | "nei" | "ukjent"> {
  try {
    const r = await hentTilgang(verdi);
    return r.ok ? "ja" : r.status === 401 ? "nei" : "ukjent";
  } catch {
    return "ukjent";
  }
}

/**
 * Nøkkelen fra adressen tas i bruk og lagres bare når serveren godtar den. Avviser serveren den, beholdes den gamle.
 * Svarer ikke serveren, brukes den nye, men den lagres ikke ennå: den gamle er trolig fra før Leiv ble startet på nytt,
 * og den nye kom nettopp fra Leiv. Den lagres når serveren godtar den (utforSjekk og merkSvar), og til da huskes den i
 * vinduet, så en ny lasting av siden prøver den igjen.
 */
async function provKandidat(): Promise<boolean> {
  const ny = kandidat;
  kandidat = null;
  if (!ny || ny === nokkel) return false;
  proverKandidat++;
  try {
    const svar = await gjelder(ny);
    if (svar === "ja") {
      bekreft(ny);
      return true;
    }
    if (svar === "nei") husk(null);
    else {
      nokkel = ny;
      ubekreftet = ny;
    }
    return false;
  } finally {
    proverKandidat--;
  }
}

export type Tilgangssjekk = { ok: true } | { ok: false; melding: string } | { ok: "ukjent" };

/**
 * GET /api/tilgang ved oppstart. 200: nøkkelen gjelder (eller utviklingsmodus, der API-et ikke krever den). 401: siden må
 * åpnes på nytt med «leiv». Svarer ikke serveren, gis «ukjent», og App viser selv at Leiv ikke svarer. En nøkkel fra
 * adressen prøves først (provKandidat). Kall mot API-et venter til sjekken er ferdig (tilgangKlar).
 */
export function sjekkTilgang(): Promise<Tilgangssjekk> {
  const sjekk = utforSjekk();
  pagaende.add(sjekk);
  void sjekk.finally(() => pagaende.delete(sjekk));
  return sjekk;
}

async function utforSjekk(): Promise<Tilgangssjekk> {
  if (await provKandidat()) return { ok: true };
  try {
    const brukt = nokkel;
    const r = await hentTilgang(brukt);
    if (brukt && brukt === ubekreftet) {
      // Nøkkelen fra adressen ble tatt i bruk uten svar fra serveren (provKandidat). Godtar serveren den nå, lagres den.
      // Avvises den, brukes den lagrede nøkkelen, som i provKandidat.
      if (r.ok) bekreft(brukt);
      else if (r.status === 401) {
        ubekreftet = null;
        husk(null);
        nokkel = lesLagret();
        if (nokkel && nokkel !== brukt) return await utforSjekk();
      }
    }
    if (r.status === 401) return { ok: false, melding: await feiltekst(r) };
    return r.ok ? { ok: true } : { ok: "ukjent" };
  } catch {
    return { ok: "ukjent" };
  }
}

/** Bare for tester: start på nytt uten nøkkel. */
export function nullstillTilgang(): void {
  nokkel = "";
  kandidat = null;
  ubekreftet = null;
  husk(null);
  proverKandidat = 0;
  tapt = null;
}

/** Bare for tester: en annen tidsgrense for GET /api/tilgang (uten verdi: TIDSGRENSE_MS). */
export function settTidsgrense(ms: number = TIDSGRENSE_MS): void {
  tidsgrense = ms;
}

if (typeof window !== "undefined") {
  nokkel = lesLagret();
  lesNokkelFraAdresse();
  // Ingen nøkkel i adressen, men en som serveren ikke har svart på ennå, for eksempel fordi Leiv ikke svarte før siden ble
  // lastet på nytt med «Prøv igjen»: prøv den igjen.
  if (kandidat === null) {
    const forrige = lesSesjon();
    if (forrige && forrige !== nokkel && GYLDIG.test(forrige)) kandidat = forrige;
    else if (forrige) husk(null);
  }
  // Leiv åpnet i en annen fane (ny engangskode): bruk den nye nøkkelen her også, men bare når serveren godtar den.
  window.addEventListener("storage", (e) => {
    const ny = e.newValue;
    if (e.key !== LAGRINGSNOKKEL || !ny || ny === nokkel || !GYLDIG.test(ny)) return;
    void gjelder(ny).then((svar) => {
      if (svar !== "ja" || ny === nokkel) return;
      // Den andre fanen har lagret den allerede.
      nokkel = ny;
      ubekreftet = null;
      husk(null);
      for (const l of [...nyNokkelLyttere]) l();
    });
  });
}
