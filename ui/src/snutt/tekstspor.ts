/* =====================================================================
   Tekstsporet: alle tekster i snutten med global tid. Ren TS uten DOM.
   Brukes til aktiv tekst (tekstlinjen i smal visning og kontaktarket), transkripsjonen («Tekst»-visningen)
   og WebVTT ved eksport.

   Motoren håndhever at en ny bildetekst kommer tidligst 0,2 s etter at den forrige er borte:
   den forrige kortes inn (bildetekstTider). Det er samme tider her og i scenen.
   ===================================================================== */

import type { Element, Scene, Sek, Snutt } from "./format";
import type { Primitivtekst } from "./primitiv";
import { kapittelVed, scenetider } from "./tid";

/** Pausen mellom to bildetekster. */
export const BILDETEKSTPAUSE = 0.2;
/** En bildetekst kortes aldri inn til under dette. */
const MINSTE_BILDETEKST = 0.8;

export interface Sportekst extends Primitivtekst {
  /** Scenens indeks. */
  scene: number;
}

export type TeksterFor = (e: Element) => Primitivtekst[] | undefined;

/**
 * Effektiv `til` for bildetekstene i en scene (bare de på øverste nivå). Starter neste bildetekst
 * mindre enn 0,2 s etter at den forrige slutter, slutter den forrige tidligere.
 */
export function bildetekstTider(elementer: Element[], sceneVarighet: Sek): Map<Element, { fra: Sek; til: Sek }> {
  const liste = elementer
    .filter((e) => e.type === "bildetekst")
    .map((e) => ({ e, fra: e.fra ?? 0, til: Math.min(e.til ?? sceneVarighet, sceneVarighet) }))
    .sort((a, b) => a.fra - b.fra);
  const ut = new Map<Element, { fra: Sek; til: Sek }>();
  for (let i = 0; i < liste.length; i++) {
    const a = liste[i];
    const neste = liste[i + 1];
    let til = a.til;
    if (neste && neste.fra - BILDETEKSTPAUSE < til) til = Math.max(a.fra + MINSTE_BILDETEKST, neste.fra - BILDETEKSTPAUSE);
    ut.set(a.e, { fra: a.fra, til });
  }
  return ut;
}

/** Alle tekster i snutten med global tid, sortert. `teksterFor` er primitivens tekster() (gruppe tar barna med selv). */
export function samleTekster(snutt: Pick<Snutt, "scener">, teksterFor: TeksterFor): Sportekst[] {
  const tider = scenetider(snutt.scener);
  const ut: Sportekst[] = [];
  snutt.scener.forEach((sc, i) => {
    const start = tider[i].start;
    const bt = bildetekstTider(sc.elementer, sc.varighet);
    for (const e of sc.elementer) {
      let liste: Primitivtekst[] = [];
      try {
        liste = teksterFor(e) ?? [];
      } catch {
        liste = [];
      }
      const just = bt.get(e);
      for (const x of liste) {
        const t0 = Math.max(0, x.t);
        let t1 = Number.isFinite(x.til) ? Math.min(x.til, sc.varighet) : sc.varighet;
        if (just && x.rolle === "bildetekst") t1 = Math.min(t1, just.til);
        if (!x.tekst.trim()) continue;
        ut.push({ t: start + t0, til: start + Math.max(t0, t1), tekst: x.tekst.trim(), rolle: x.rolle, scene: i });
      }
    }
  });
  return ut.sort((a, b) => a.t - b.t || a.til - b.til);
}

/** Bildeteksten eller utsagnet som vises ved global tid t (den siste som har startet), eller null. */
export function aktivTekst(tekster: Sportekst[], t: Sek): string | null {
  let beste: Sportekst | null = null;
  for (const x of tekster) {
    if (x.rolle !== "bildetekst" && x.rolle !== "utsagn") continue;
    if (x.t <= t && t < x.til && (!beste || x.t >= beste.t)) beste = x;
  }
  return beste ? beste.tekst : null;
}

export interface Transkripsjon {
  kapitler: { tittel: string; start: Sek; biter: { t: Sek; tekst: string; rolle: "alt" | "tekst" | "punkt" }[] }[];
}

/** Bildebeskrivelsene (alt) med global tid. */
export function altBiter(snutt: Pick<Snutt, "scener">): { t: Sek; tekst: string }[] {
  const tider = scenetider(snutt.scener);
  const ut: { t: Sek; tekst: string }[] = [];
  snutt.scener.forEach((sc: Scene, i) => {
    if (typeof sc.alt === "string") {
      if (sc.alt.trim()) ut.push({ t: tider[i].start, tekst: sc.alt.trim() });
    } else if (Array.isArray(sc.alt)) {
      for (const b of sc.alt) if (b.tekst?.trim()) ut.push({ t: tider[i].start + (b.t ?? 0), tekst: b.tekst.trim() });
    }
  });
  return ut;
}

/** Tekstversjonen: kapitler med bildetekster, utsagn, titler og bildebeskrivelser i tidsrekkefølge. */
export function lagTranskripsjon(snutt: Pick<Snutt, "scener" | "kapitler">, tekster: Sportekst[]): Transkripsjon {
  const kapitler: Transkripsjon["kapitler"] = (snutt.kapitler.length ? snutt.kapitler : [{ start: 0, tittel: "" }]).map((k) => ({ tittel: k.tittel, start: k.start, biter: [] }));
  const legg = (t: Sek, tekst: string, rolle: "alt" | "tekst" | "punkt") => kapitler[kapittelVed(kapitler, t)].biter.push({ t, tekst, rolle });
  for (const a of altBiter(snutt)) legg(a.t, a.tekst, "alt");
  for (const x of tekster) legg(x.t, x.tekst, x.rolle === "punkt" ? "punkt" : "tekst");
  // Samme tid: bildebeskrivelsen først (den forklarer hva som vises), så teksten.
  const orden = { alt: 0, tekst: 1, punkt: 2 } as const;
  for (const k of kapitler) k.biter.sort((a, b) => a.t - b.t || orden[a.rolle] - orden[b.rolle]);
  return { kapitler };
}

/** «00:01:02.500» */
export function vttTid(s: Sek): string {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sek = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const to = (n: number, b = 2) => String(n).padStart(b, "0");
  return `${to(h)}:${to(m)}:${to(sek)}.${to(r, 3)}`;
}

/** WebVTT fra tittel- og sluttkort, bildetekster og utsagn. */
export function lagVtt(tekster: Sportekst[]): string {
  const linjer = ["WEBVTT", ""];
  for (const x of tekster) {
    if (x.rolle === "punkt") continue;
    linjer.push(`${vttTid(x.t)} --> ${vttTid(Math.max(x.til, x.t + 0.5))}`, x.tekst.replace(/\n+/g, " "), "");
  }
  return linjer.join("\n");
}

/** «1:05» */
export function klokkeslett(s: Sek): string {
  const hel = Math.max(0, Math.floor(s + 1e-6));
  return `${Math.floor(hel / 60)}:${String(hel % 60).padStart(2, "0")}`;
}

/** «1 minutt 10 sekunder» (aria-label). */
export function varighetTekst(s: Sek): string {
  const hel = Math.max(0, Math.round(s));
  const m = Math.floor(hel / 60);
  const r = hel % 60;
  const deler: string[] = [];
  if (m) deler.push(`${m} ${m === 1 ? "minutt" : "minutter"}`);
  if (r || !m) deler.push(`${r} ${r === 1 ? "sekund" : "sekunder"}`);
  return deler.join(" ");
}

/** «1 min 10 s» (kontrollene og forhåndsvisningen). */
export function kortVarighet(s: Sek): string {
  const hel = Math.max(0, Math.round(s));
  const m = Math.floor(hel / 60);
  const r = hel % 60;
  return m ? (r ? `${m} min ${r} s` : `${m} min`) : `${r} s`;
}

/**
 * Tekstversjonen som ren tekst («Kopier» i spilleren og <id>.txt ved eksport):
 * tittel og lengde, så hvert kapittel med tid, tekstene med tid og bildebeskrivelsene merket «Bilde:».
 */
export function tekstversjon(tittel: string, varighet: Sek, t: Transkripsjon): string {
  const linjer = [`${tittel} · ${klokkeslett(varighet)}`];
  t.kapitler.forEach((k, i) => {
    linjer.push("", `${i + 1}  ${k.tittel || "Filmen"}  (${klokkeslett(k.start)})`);
    for (const b of k.biter) linjer.push(b.rolle === "alt" ? `      Bilde: ${b.tekst}` : `${klokkeslett(b.t).padStart(5)}  ${b.tekst}`);
  });
  return `${linjer.join("\n")}\n`;
}
