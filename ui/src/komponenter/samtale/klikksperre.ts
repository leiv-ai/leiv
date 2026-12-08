/**
 * Klikksperre på godkjenningskortene (Logg.tsx og Personvernkort.tsx). Et valg på et kort virker først når knappene har
 * stått synlige og stille en liten stund (KLIKKSPERRE_MS). Et klikk som kommer rett etter at kortet kom til syne, eller rett
 * etter at knappene flyttet seg, var ment for det som stod der før. Det andre klikket i et dobbeltklikk (`detail` over 1)
 * godtas aldri. Tastaturet (`detail` 0) følger samme tid: Tab til knappen og Enter virker når sperren er over. Et Enter
 * eller mellomrom som gjentas fordi tasten holdes nede, velger ingenting.
 *
 * Kortet måler knappene ved rulling, ved endret vindusstørrelse, jevnlig mens det venter og ved hvert klikk. Har de flyttet
 * seg siden forrige måling, starter tiden på nytt. Tiden starter også på nytt når kortet eller fanen kommer til syne igjen,
 * og når vinduet får fokus fra et annet program, også når fokus går rett tilbake til en ramme i siden. Da dempes knappene
 * like etter (sjekken går før neste bilde, React tegner dempingen litt senere), og et klikk eller en tast sjekker fokus før
 * det godtas. Fokus som kommer
 * tilbake fra en ramme i samme side (en visning, en figur), starter ikke tiden på nytt: kortet har stått synlig hele tiden.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

/** Hvor lenge knappene må ha stått synlige og stille før et klikk godtas (ms). */
export const KLIKKSPERRE_MS = 700;
/** Så mange piksler kan en knapp flytte seg (avrunding ved rulling) uten at det regnes som flytting. */
const TOLERANSE = 2;
/** Hvor ofte knappene måles mens kortet venter (ms), i tillegg til ved rulling, vindusstørrelse og klikk. */
const MAALEINTERVALL = 100;

export interface Plass {
  x: number;
  y: number;
  b: number;
  h: number;
}

function lik(a: Plass[], b: Plass[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (p, i) => Math.abs(p.x - b[i]!.x) < TOLERANSE && Math.abs(p.y - b[i]!.y) < TOLERANSE && Math.abs(p.b - b[i]!.b) < TOLERANSE && Math.abs(p.h - b[i]!.h) < TOLERANSE,
  );
}

/** Selve regelen, uten DOM: når tiden startet, og hvor knappene stod sist de ble målt. */
export class Klikksperre {
  private fra: number;
  private plass: Plass[] | null;
  readonly ms: number;

  constructor(na: number, plass: Plass[] | null = null, ms = KLIKKSPERRE_MS) {
    this.fra = na;
    this.plass = plass;
    this.ms = ms;
  }

  /** Kortet kom til syne (igjen): tiden starter på nytt. */
  start(na: number): void {
    this.fra = na;
  }

  /** Ny måling av knappene. Har de flyttet seg siden forrige måling, starter tiden på nytt (og svaret er true). */
  maal(plass: Plass[], na: number): boolean {
    const flyttet = this.plass !== null && !lik(this.plass, plass);
    this.plass = plass;
    if (flyttet) this.fra = na;
    return flyttet;
  }

  /** Millisekunder igjen av sperren (0 når et klikk kan godtas). */
  gjenstar(na: number): number {
    return Math.max(0, this.ms - (na - this.fra));
  }

  /** Om et klikk skal godtas. Knappene måles først, så et klikk rett etter en flytting som ikke var målt, også stoppes. */
  godta(detail: number, plass: Plass[], na: number): boolean {
    this.maal(plass, na);
    if (detail > 1) return false;
    return this.gjenstar(na) === 0;
  }
}

/** Hvor knappene (og menypunktene) i elementet står i vinduet. Er elementet selv en knapp, gjelder det den. */
export function plassAv(el: Element): Plass[] {
  const knapper = el.matches("button") ? [el] : Array.from(el.querySelectorAll("button"));
  return knapper.map((k) => {
    const r = k.getBoundingClientRect();
    return { x: r.left, y: r.top, b: r.width, h: r.height };
  });
}

/** Om fokus står i en ramme i siden (iframe, frame, object eller embed). */
function iRamme(el: Element | null): boolean {
  return !!el && ["IFRAME", "FRAME", "OBJECT", "EMBED"].includes(el.tagName);
}

/**
 * Et Enter eller mellomrom som gjentas fordi tasten holdes nede, skal ikke trykke en knapp i kortet (for eksempel
 * «Tillat alltid», som får fokus når menyen åpnes). Settes som onKeyDown på kortet.
 */
export function stoppGjentatteTaster(e: KeyboardEvent): void {
  if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
}

/**
 * Sperren for knappene i `ref` (en knapperad eller en meny) mens `aktiv` er sann. `klar` brukes til visningen (dempet til
 * sperren er over), `godta` i klikkhåndteringen.
 */
export function useKlikksperre(ref: RefObject<HTMLElement | null>, aktiv = true): { klar: boolean; godta: (e: { detail: number }) => boolean } {
  const [klar, settKlar] = useState(false);
  const sperre = useRef<Klikksperre | null>(null);
  const planlegg = useRef<() => void>(() => {});
  const maalNa = useRef<() => void>(() => {});

  useEffect(() => {
    const el = ref.current;
    if (!aktiv || !el) {
      sperre.current = null;
      settKlar(false);
      return;
    }
    const s = new Klikksperre(performance.now(), plassAv(el));
    sperre.current = s;
    let tidtaker: ReturnType<typeof setTimeout> | undefined;
    const neste = () => {
      clearTimeout(tidtaker);
      const igjen = s.gjenstar(performance.now());
      settKlar(igjen === 0);
      if (igjen > 0) tidtaker = setTimeout(neste, igjen);
    };
    planlegg.current = neste;
    // Om vinduet har vært uten fokus (et annet program, en annen fane) siden sist det hadde det. Går fokus til en ramme i
    // siden, har siden fortsatt fokus (`document.hasFocus()`), og da starter ikke tiden på nytt når fokus kommer tilbake.
    // Mister vinduet fokus mens rammen har det, kommer det ingen ny blur, så det sjekkes også ved hver måling. Kommer fokus
    // da tilbake til rammen, får siden heller ingen focus: målingen ser at vinduet har fokus igjen, og tiden starter på nytt
    // (knappene dempes) med en gang, så knappen ikke ser aktiv ut uten å virke.
    // Mens vinduet er målt uten fokus og fokus står i en ramme i siden, sjekkes fokus også før hvert bilde, så dempingen
    // kommer uten å vente på neste måling. Står fokus ikke i en ramme, får vinduet en focus når det kommer tilbake, og da
    // trengs ingen sjekk per bilde. Et klikk eller en tast sjekker det samme først (`godta`).
    let ute = !document.hasFocus();
    let maaltUte = ute;
    let bilde = 0;
    const vokt = () => {
      bilde = 0;
      sjekkFokus();
    };
    const sjekkFokus = () => {
      if (!document.hasFocus()) {
        ute = true;
        maaltUte = true;
        if (!bilde && iRamme(document.activeElement)) bilde = requestAnimationFrame(vokt);
      } else if (maaltUte) {
        maaltUte = false;
        ute = false;
        synlig();
      }
    };
    const sjekk = () => {
      sjekkFokus();
      if (s.maal(plassAv(el), performance.now())) neste();
    };
    maalNa.current = sjekk;
    const synlig = () => {
      s.start(performance.now());
      neste();
    };
    const synligIgjen = () => {
      if (document.visibilityState === "visible") synlig();
    };
    const blur = () => {
      if (!document.hasFocus() || !iRamme(document.activeElement)) ute = true;
    };
    const fokus = () => {
      if (!ute) return;
      ute = false;
      maaltUte = false;
      synlig();
    };
    neste();
    window.addEventListener("scroll", sjekk, { capture: true, passive: true });
    window.addEventListener("resize", sjekk);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", fokus);
    document.addEventListener("visibilitychange", synligIgjen);
    const intervall = setInterval(sjekk, MAALEINTERVALL);
    let inne: boolean | null = null;
    const io =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((oppf) => {
            const naa = oppf.some((o) => o.isIntersecting);
            if (naa && inne === false) synlig();
            inne = naa;
          })
        : null;
    io?.observe(el);
    return () => {
      clearTimeout(tidtaker);
      clearInterval(intervall);
      cancelAnimationFrame(bilde);
      if (maalNa.current === sjekk) maalNa.current = () => {};
      window.removeEventListener("scroll", sjekk, { capture: true });
      window.removeEventListener("resize", sjekk);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", fokus);
      document.removeEventListener("visibilitychange", synligIgjen);
      io?.disconnect();
      if (sperre.current === s) sperre.current = null;
      planlegg.current = () => {};
    };
  }, [aktiv, ref]);

  const godta = useCallback(
    (e: { detail: number }) => {
      const s = sperre.current;
      const el = ref.current;
      if (!s || !el) return false;
      // Samme sjekk som målingen: har vinduet fått fokus igjen siden sist, starter tiden på nytt før klikket vurderes.
      maalNa.current();
      const ok = s.godta(e.detail, plassAv(el), performance.now());
      if (!ok) planlegg.current();
      return ok;
    },
    [ref],
  );

  return { klar, godta };
}
