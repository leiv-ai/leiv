/*
 * Case-linjen i samtalen: logikken uten DOM, så testene kan bruke den direkte.
 * Casen i adressen (#/?case=<id>&del=<n>), etiketten, linjene under feltet på forsiden, et forslag i feltet, når
 * «Neste steg» kommer, og hakene i «Et godt resultat». Alle tekster står i kurscase-tekst.json.
 */
import type { Casestatus, Leverandortype, Melding, Tilgang } from "../../api";
import { tekst, tekstdeler, type Casevisning } from "../../kurscase";

/* ---------- Casen i adressen ---------- */

/** Casen en samtale hører til: id-en og delen (1–4) i de omfattende modulene. */
export interface Kurscasevalg {
  id: string;
  del?: number;
}

/** Samme regel som CASE_ID og MAKS_CASE_ID i src/kurscaser.ts. */
const CASE_ID = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAKS_CASE_ID = 64;

/**
 * Casen fra spørringen i adressen (`case=<id>&del=<n>`). En id som ikke passer, gir ingen case. `del` er et heltall
 * 1–4. Ellers står casen uten del, og serveren svarer «Fant ikke delen av casen.» når casen har deler.
 */
export function lesKurscase(sporring: URLSearchParams | string): Kurscasevalg | undefined {
  const q = typeof sporring === "string" ? new URLSearchParams(sporring) : sporring;
  const id = q.get("case");
  if (!id || id.length > MAKS_CASE_ID || !CASE_ID.test(id)) return undefined;
  const d = q.get("del");
  return d !== null && /^[1-4]$/.test(d) ? { id, del: Number(d) } : { id };
}

/**
 * Det faste nummeret i modul-id-en: «07-adm-brev-epost-og-referat» → 7. Bare en reserve: plassen brukeren ser, kommer
 * fra serveren (`modul.nummer` i Casesvar), fordi «09-adm-saksframlegg-og-tall» står på plass 18 i administrasjon.
 */
export function modulNummer(modul: string): number | undefined {
  const m = /^(\d{2})-/.exec(modul);
  return m ? Number(m[1]) : undefined;
}

/** Etiketten på forsiden og i case-linjen: «Case · Kulturskolen i tall», eller «Case · En uke i Fjordvik · Del 2». */
export function caseEtikett(v: Pick<Casevisning, "casetittel" | "del">): string {
  return v.del ? tekst("etikettDel", { tittel: v.casetittel, n: v.del }) : tekst("etikett", { tittel: v.casetittel });
}

/* ---------- Linjene under feltet på forsiden ---------- */

export type Hintnokkel = "hintMangler" | "hintLovdata" | "hintCodex" | "hintLokal";
/** Tekst, eller en lenke midt i teksten («modulen», «Lovsøk»). */
export type Hintdel = string | { tekst: string; lenke?: string };
export interface Hintlinje {
  nokkel: Hintnokkel;
  deler: Hintdel[];
}

/** Det linjene trenger å vite om modellen som er valgt. */
export interface Modellinfo {
  type?: Leverandortype;
  /** Modellen kjører på maskinen (Ollama, LM Studio, NB Borealis). */
  lokal: boolean;
}

function medLenke(nokkel: "hintMangler" | "hintLovdata", lenketekst: string, lenke: string | undefined): Hintlinje {
  return { nokkel, deler: tekstdeler(nokkel).map((d) => (typeof d === "string" ? d : { tekst: lenketekst, ...(lenke ? { lenke } : {}) })) };
}

/**
 * Linjene under feltet på forsiden med en case, i denne rekkefølgen og høyst to:
 * casemappen finnes ikke, lovene er ikke lastet ned, Codex i «Spør først» når casen skal skrive, og en skymodell når
 * casen anbefaler en lokal modell. `modulAdresse` er lenken bak «modulen» (modulAdresse i kurscase.ts).
 */
export function hintlinjer(
  visning: Pick<Casevisning, "krav" | "anbefaltModell"> | undefined,
  modell: Modellinfo | undefined,
  status: Casestatus | undefined,
  lovdata: boolean,
  valg: { tilgang?: Tilgang; modulAdresse?: string } = {},
): Hintlinje[] {
  const ut: Hintlinje[] = [];
  if (status === "mangler" || status === "ingen-laermappe") ut.push(medLenke("hintMangler", tekst("hintManglerLenke"), valg.modulAdresse));
  if (visning?.krav.lovdata && !lovdata) ut.push(medLenke("hintLovdata", tekst("hintLovdataLenke"), "#/lov"));
  if (visning?.krav.skrive && modell?.type === "codex" && (valg.tilgang ?? "spor-forst") === "spor-forst") ut.push({ nokkel: "hintCodex", deler: [tekst("hintCodex")] });
  if (visning?.anbefaltModell === "lokal" && modell && !modell.lokal) ut.push({ nokkel: "hintLokal", deler: [tekst("hintLokal")] });
  return ut.slice(0, 2);
}

/* ---------- Et forslag i feltet ---------- */

const likTekst = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * Hva et forslag av typen «felt» gjør med skrivefeltet. «sett»: feltet er tomt, eller det samme oppdraget står der.
 * «bekreft»: feltet har annen tekst, og brukeren må svare ja på «Feltet har tekst. Erstatte den?» først.
 */
export function leggIFelt(navaerende: string, nytt: string): "sett" | "bekreft" {
  const n = likTekst(navaerende);
  return !n || n === likTekst(nytt) ? "sett" : "bekreft";
}

/* ---------- «Neste steg» ---------- */

/**
 * «Neste steg» står etter første ferdige svar: et svar fra Leiv med tekst, ikke stoppet underveis, og ingen tur går.
 */
export function harFerdigSvar(okt: { meldinger: Melding[] } | null | undefined, arbeider: boolean): boolean {
  if (arbeider || !okt) return false;
  return okt.meldinger.some((m) => m.rolle === "assistent" && !m.avbrutt && m.blokker.some((b) => b.type === "tekst" && b.tekst.trim() !== ""));
}

/* ---------- Hakene i «Et godt resultat» og prikken på «Neste steg» ---------- */

/** Det som trengs av localStorage (tester gir sin egen). */
export type Lager = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** localStorage, eller ingenting når nettleseren ikke gir tilgang (privat vindu, blokkerte data). */
function standardlager(): Lager | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

const hakeNokkel = (oktId: string) => `leiv-case-haker:${oktId}`;
const settNokkel = (oktId: string) => `leiv-case-sett:${oktId}`;
/** «Et godt resultat» har høyst fem punkter. Grensen holder rare verdier ute. */
const gyldigHake = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < 20;
const rydd = (haker: unknown[]) => [...new Set(haker.filter(gyldigHake))].sort((a, b) => a - b);

/** Punktene brukeren har huket av i samtalen (indekser i «Et godt resultat»). Tom liste når ingenting er lagret. */
export function lesHaker(oktId: string, lager: Lager | undefined = standardlager()): number[] {
  if (!oktId || !lager) return [];
  try {
    const raa = lager.getItem(hakeNokkel(oktId));
    const v: unknown = raa ? JSON.parse(raa) : [];
    return Array.isArray(v) ? rydd(v) : [];
  } catch {
    return [];
  }
}

/** Lagrer hakene for samtalen. En tom liste fjerner nøkkelen. */
export function lagreHaker(oktId: string, haker: number[], lager: Lager | undefined = standardlager()): void {
  if (!oktId || !lager) return;
  try {
    const rene = rydd(haker);
    if (rene.length) lager.setItem(hakeNokkel(oktId), JSON.stringify(rene));
    else lager.removeItem(hakeNokkel(oktId));
  } catch {
    // Fullt eller blokkert lager: hakene gjelder bare til siden lukkes.
  }
}

/** Panelet er åpnet minst én gang i samtalen: prikken på «Neste steg» er borte. */
export function lesSett(oktId: string, lager: Lager | undefined = standardlager()): boolean {
  if (!oktId || !lager) return false;
  try {
    return lager.getItem(settNokkel(oktId)) === "1";
  } catch {
    return false;
  }
}

export function merkSett(oktId: string, lager: Lager | undefined = standardlager()): void {
  if (!oktId || !lager) return;
  try {
    lager.setItem(settNokkel(oktId), "1");
  } catch {
    // Prikken kommer igjen neste gang samtalen åpnes.
  }
}
