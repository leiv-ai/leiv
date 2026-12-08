/* =====================================================================
   Lyden i filmene, den rene delen: lyd av og på (huskes til neste film), hvilke effekter som skal planlegges
   nå, og når musikken må rettes inn mot klokken. Ingen Web Audio her (det ligger i lydspor.ts), så testene
   kan kjøre alt uten nettleser.

   Spilleren eier klokken. Lyden følger den: effektene planlegges litt fram i tid ut fra filmtiden og farten,
   og musikken (et lydelement) rettes når den har drevet mer enn 0,15 s fra klokken.
   ===================================================================== */

import { forsteEtter, type Lydhendelse } from "./lydhendelser";

/* ---------- Lyd av og på ---------- */

/** Nøkkelen i localStorage, som posisjonen (leiv.snutt.<id>). «av» når lyden er slått av; ellers er den på. */
export const LYDNOKKEL = "leiv.snutt.lyd";

type Lager = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const standardlager = (): Lager | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** Er lyden på? Standard ja (også når lagringen ikke virker). */
export function lesLydPa(lager: Lager | null = standardlager()): boolean {
  try {
    return lager?.getItem(LYDNOKKEL) !== "av";
  } catch {
    return true;
  }
}

export function lagreLydPa(pa: boolean, lager: Lager | null = standardlager()): void {
  try {
    if (pa) lager?.removeItem(LYDNOKKEL);
    else lager?.setItem(LYDNOKKEL, "av");
  } catch {
    /* privat modus eller full lagring: valget huskes ikke */
  }
}

/**
 * Valget delt mellom alle spillerne på siden (useSyncExternalStore): slår du av lyden i én film, er den av i den
 * neste også. Endres valget i en annen fane, følger denne med.
 */
export function lagLydvalg(lager: () => Lager | null = standardlager) {
  let gjeldende: boolean | null = null;
  const lyttere = new Set<() => void>();
  return {
    les(): boolean {
      if (gjeldende === null) gjeldende = lesLydPa(lager());
      return gjeldende;
    },
    sett(pa: boolean) {
      gjeldende = pa;
      lagreLydPa(pa, lager());
      lyttere.forEach((f) => f());
    },
    abonner(f: () => void): () => void {
      lyttere.add(f);
      const lagring = (e: StorageEvent) => {
        if (e.key !== LYDNOKKEL && e.key !== null) return;
        gjeldende = lesLydPa(lager());
        f();
      };
      if (typeof window !== "undefined") window.addEventListener("storage", lagring);
      return () => {
        lyttere.delete(f);
        if (typeof window !== "undefined") window.removeEventListener("storage", lagring);
      };
    },
  };
}
export const lydvalg = lagLydvalg();

/* ---------- Effektene: hva skal planlegges nå? ---------- */

/** Hvor langt fram effektene planlegges (sekunder i sanntid). Kort, så pause, hopp og fart virker med en gang. */
export const HORISONT = 0.25;
/** Effekter som skulle ha kommet for mer enn så lenge siden (filmtid), hoppes over i stedet for å komme for sent. */
export const SLAKK = 0.05;

export interface Planlagt {
  h: Lydhendelse;
  indeks: number;
  /** Sekunder i sanntid fra nå til lyden skal høres. */
  om: number;
}

/**
 * Effektene fra `neste` som skal høres innen `HORISONT` s i sanntid, når filmen står på `t` og spiller med `fart`.
 * Filmtid gjøres om til sanntid ved å dele på farten: ved 1,25× kommer lydene tettere, ved 0,75× glissere.
 */
export function planlegg(hendelser: readonly Lydhendelse[], neste: number, t: number, fart: number, horisont = HORISONT): { planlagt: Planlagt[]; neste: number } {
  const f = fart > 0 ? fart : 1;
  const grense = t + horisont * f;
  const planlagt: Planlagt[] = [];
  let i = neste;
  for (; i < hendelser.length && hendelser[i].t < grense; i++) {
    const h = hendelser[i];
    if (h.t < t - SLAKK) continue;
    planlagt.push({ h, indeks: i, om: Math.max(0, (h.t - t) / f) });
  }
  return { planlagt, neste: i };
}

/** Hvor planleggingen starter etter et hopp, ny fart eller start: første effekt ved eller etter t. */
export const startIndeks = (hendelser: readonly Lydhendelse[], t: number) => forsteEtter(hendelser, t);

/* ---------- Musikken: følger den klokken? ---------- */

/** Største avvik (s) mellom musikken og klokken før musikken flyttes. Musikken er rolig, så et lite hopp høres knapt. */
export const MAKS_AVVIK = 0.15;
/** Avvik under dette (s) rettes ikke. Mellom dette og MAKS_AVVIK tas musikken igjen med litt endret fart (musikkFart). */
export const SMAA_AVVIK = 0.03;

/**
 * Hva musikken skal gjøre nå: «spill» (fra `tid`), «flytt» (til `tid`), «pause» eller ingenting.
 * `musikk` er lydelementets tilstand, `klokke` filmens.
 */
export function musikkSteg(
  musikk: { tid: number; pause: boolean; lengde: number },
  klokke: { t: number; spiller: boolean; lydPa: boolean },
): { steg: "spill" | "flytt" | "pause" | null; tid?: number } {
  const skal = klokke.spiller && klokke.lydPa && klokke.t < musikk.lengde - 0.05;
  if (!skal) return { steg: musikk.pause ? null : "pause" };
  if (musikk.pause) return { steg: "spill", tid: klokke.t };
  if (Math.abs(musikk.tid - klokke.t) > MAKS_AVVIK) return { steg: "flytt", tid: klokke.t };
  return { steg: null };
}

/**
 * Farten for lydelementet: filmens fart, justert høyst ±5 % så et lite avvik (30–150 ms) tas igjen i løpet av et par
 * sekunder uten hopp. `avvik` er musikkens tid minus filmens: henger musikken etter (negativt avvik), går den litt
 * fortere. Tonehøyden endres ikke (preservesPitch).
 */
export function musikkFart(avvik: number, fart: number): number {
  if (!(Math.abs(avvik) > SMAA_AVVIK)) return fart;
  return fart * Math.min(1.05, Math.max(0.95, 1 - avvik));
}
