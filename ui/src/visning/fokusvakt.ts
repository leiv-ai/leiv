/*
 * Fokusvakten for visningsrammene. En ramme kan prøve å ta tastaturet (`focus()` på
 * seg selv) mens brukeren skriver i Leiv. Kjøretiden i rammen låser det, og vakten her er den andre sperren:
 *
 * - Den sjekker hvert 100. ms, og like etter `focusout` og `blur`. Er en ramme `document.activeElement` uten at pekeren
 *   er over den, og uten at brukeren trykket Tab eller klikket rett før, får det forrige elementet i Leiv fokus igjen.
 * - Etter 3 forsøk blir rammen `inert`, og kortet viser «Visningen prøvde å ta tastaturet og ble stoppet» med
 *   «Bruk visningen» (`frigi`).
 * - Tab inn i rammen er lov (menyene i figuren skal kunne brukes med tastaturet). Fokus som brukeren har gitt rammen,
 *   gjelder til fokus forlater den.
 * - Chromium sender ingen pekerhendelser for selve rammen til Leiv. «Pekeren over rammen» er derfor den siste
 *   pekerposisjonen Leiv så, når den ligger på eller like ved rammen. «Klikket i rammen» er at Leiv har en aktiv
 *   brukerhandling (`navigator.userActivation.isActive`, som går opp til foreldrene) uten at brukeren selv har skrevet
 *   (2 s) eller klikket (1 s) i Leiv rett før. Skriver brukeren i Leiv, er fokus i rammen aldri brukerens valg.
 *
 * `Fokusregler` er ren TS uten DOM, så testene kan bruke den i Node. `fokusvakt()` kobler reglene til siden.
 */

/** Så ofte vakten sjekker (ms). */
export const SJEKK_MS = 100;
/** Så mange forsøk før rammen stoppes. */
export const MAKS_FORSOK = 3;
/** Så lenge etter Tab eller et klikk regnes fokus i rammen som brukerens eget valg (ms). */
export const NYLIG_MS = 1000;
/** Har brukeren skrevet i Leiv så nylig, er en aktiv brukerhandling ikke et klikk i rammen (ms). */
export const SKRIVER_MS = 2000;
/** Pekeren regnes som over rammen når siste posisjon Leiv så, er høyst så langt utenfor den (px). */
export const PEKER_MARG = 32;

export type Vaktsvar = { handling: "ingen" } | { handling: "tilbake"; id: string; forsok: number } | { handling: "stopp"; id: string };

export class Fokusregler {
  private tillatt = new Set<string>();
  private forsok = new Map<string, number>();
  private stoppet = new Set<string>();
  private klikket = new Map<string, number>();
  private pekerOver: string | null = null;
  private sisteTab = Number.NEGATIVE_INFINITY;
  private sisteTast = Number.NEGATIVE_INFINITY;
  private sisteKlikkILeiv = Number.NEGATIVE_INFINITY;

  constructor(private readonly naa: () => number = () => Date.now()) {}

  /** Pekeren kom inn over rammen, eller forlot den. */
  peker(id: string, over: boolean): void {
    if (over) this.pekerOver = id;
    else if (this.pekerOver === id) this.pekerOver = null;
  }

  /** Brukeren trykket Tab (eller Shift+Tab) i Leiv. */
  tab(): void {
    this.sisteTab = this.naa();
  }

  /** Brukeren trykket eller klikket på rammen. */
  klikk(id: string): void {
    this.klikket.set(id, this.naa());
  }

  /** Brukeren skrev i Leiv (en annen tast enn Tab). */
  tast(): void {
    this.sisteTast = this.naa();
  }

  /** Brukeren klikket eller trykket et sted i Leiv (ikke i en ramme). */
  klikkILeiv(): void {
    this.sisteKlikkILeiv = this.naa();
  }

  /** Antall forsøk rammen har gjort. */
  antall(id: string): number {
    return this.forsok.get(id) ?? 0;
  }

  erStoppet(id: string): boolean {
    return this.stoppet.has(id);
  }

  /**
   * `aktiv` er rammen som har fokus nå (document.activeElement), eller null når fokus er i Leiv. `aktivering` er
   * `navigator.userActivation.isActive` i Leiv, og `pekerVed` at siste pekerposisjon er på eller like ved rammen.
   */
  sjekk(aktiv: string | null, tegn: { aktivering?: boolean; pekerVed?: boolean } = {}): Vaktsvar {
    for (const id of this.tillatt) if (id !== aktiv) this.tillatt.delete(id);
    if (aktiv === null) return { handling: "ingen" };
    if (this.stoppet.has(aktiv)) return { handling: "tilbake", id: aktiv, forsok: this.antall(aktiv) };
    if (this.tillatt.has(aktiv)) return { handling: "ingen" };
    const naa = this.naa();
    const klikketIRammen = Boolean(tegn.aktivering) && naa - this.sisteTast >= SKRIVER_MS && naa - this.sisteKlikkILeiv >= NYLIG_MS;
    const brukeren =
      this.pekerOver === aktiv ||
      Boolean(tegn.pekerVed) ||
      klikketIRammen ||
      naa - this.sisteTab < NYLIG_MS ||
      naa - (this.klikket.get(aktiv) ?? Number.NEGATIVE_INFINITY) < NYLIG_MS;
    if (brukeren) {
      this.tillatt.add(aktiv);
      return { handling: "ingen" };
    }
    const forsok = this.antall(aktiv) + 1;
    this.forsok.set(aktiv, forsok);
    if (forsok >= MAKS_FORSOK) {
      this.stoppet.add(aktiv);
      return { handling: "stopp", id: aktiv };
    }
    return { handling: "tilbake", id: aktiv, forsok };
  }

  /** «Bruk visningen»: brukeren slipper rammen til igjen. Fokus i den er brukerens valg. */
  frigi(id: string): void {
    this.stoppet.delete(id);
    this.forsok.delete(id);
    this.tillatt.add(id);
  }

  glem(id: string): void {
    this.tillatt.delete(id);
    this.forsok.delete(id);
    this.stoppet.delete(id);
    this.klikket.delete(id);
    if (this.pekerOver === id) this.pekerOver = null;
  }
}

/* ---------- Koblingen til siden ---------- */

interface Vaktramme {
  el: HTMLIFrameElement;
  stoppet(): void;
  av(): void;
}

export interface Fokusvakt {
  /** Følger med på rammen. `stoppet` kalles når rammen har prøvd tre ganger og er gjort `inert`. */
  registrer(id: string, el: HTMLIFrameElement, stoppet: () => void): () => void;
  /** «Bruk visningen»: rammen er ikke lenger `inert`, og får fokus. */
  frigi(id: string): void;
}

let vakt: Fokusvakt | undefined;

/** Vakten for hele siden (én for alle rammer). Lytterne og tidtakeren finnes bare mens minst én ramme er registrert. */
export function fokusvakt(): Fokusvakt {
  if (vakt) return vakt;
  const regler = new Fokusregler();
  const rammer = new Map<string, Vaktramme>();
  let sistFokus: HTMLElement | null = null;
  let tidtaker: ReturnType<typeof setInterval> | undefined;
  /** Siste pekerposisjon Leiv så (mus og penn). Inni en ramme ser Leiv ingen bevegelser. */
  let peker: { x: number; y: number } | null = null;

  const idFor = (el: Element | null): string | null => {
    if (!el) return null;
    for (const [id, r] of rammer) if (r.el === el) return id;
    return null;
  };

  const sjekk = () => {
    const aktiv = document.activeElement;
    const id = idFor(aktiv);
    const el = id ? rammer.get(id)?.el : undefined;
    let pekerVed = false;
    if (el && peker) {
      const r = el.getBoundingClientRect();
      pekerVed = peker.x >= r.left - PEKER_MARG && peker.x <= r.right + PEKER_MARG && peker.y >= r.top - PEKER_MARG && peker.y <= r.bottom + PEKER_MARG;
    }
    const aktivering = (navigator as { userActivation?: { isActive?: boolean } }).userActivation?.isActive === true;
    const svar = regler.sjekk(id, { aktivering, pekerVed });
    if (svar.handling === "ingen") return;
    const ramme = rammer.get(svar.id);
    if (svar.handling === "stopp" && ramme) {
      ramme.el.inert = true;
      ramme.stoppet();
    }
    // Fokus tilbake dit det var i Leiv. Uten et slikt element tar Leiv fokus fra rammen.
    if (sistFokus && sistFokus.isConnected && sistFokus !== aktiv && !sistFokus.closest("[inert]")) sistFokus.focus({ preventScroll: true });
    else (aktiv as HTMLElement | null)?.blur?.();
  };
  const sjekkSnart = () => setTimeout(sjekk, 0);
  const tast = (e: KeyboardEvent) => {
    if (e.key === "Tab") regler.tab();
    else regler.tast();
  };
  const flytt = (e: PointerEvent) => {
    peker = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY };
  };
  const ned = (e: PointerEvent) => {
    regler.klikkILeiv();
    flytt(e);
  };
  const fokusInn = (e: FocusEvent) => {
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el && el.tagName !== "IFRAME") sistFokus = el;
  };

  const start = () => {
    document.addEventListener("keydown", tast, true);
    document.addEventListener("pointermove", flytt, { capture: true, passive: true });
    document.addEventListener("pointerdown", ned, { capture: true, passive: true });
    document.addEventListener("focusin", fokusInn, true);
    document.addEventListener("focusout", sjekkSnart, true);
    window.addEventListener("blur", sjekkSnart);
    tidtaker = setInterval(sjekk, SJEKK_MS);
  };
  const stopp = () => {
    document.removeEventListener("keydown", tast, true);
    document.removeEventListener("pointermove", flytt, true);
    document.removeEventListener("pointerdown", ned, true);
    document.removeEventListener("focusin", fokusInn, true);
    document.removeEventListener("focusout", sjekkSnart, true);
    window.removeEventListener("blur", sjekkSnart);
    clearInterval(tidtaker);
    tidtaker = undefined;
  };

  vakt = {
    registrer(id, el, stoppet) {
      rammer.get(id)?.av();
      const over = () => regler.peker(id, true);
      const ut = () => regler.peker(id, false);
      const ned = () => regler.klikk(id);
      el.addEventListener("pointerenter", over);
      el.addEventListener("pointerleave", ut);
      el.addEventListener("pointerdown", ned);
      const r: Vaktramme = {
        el,
        stoppet,
        av: () => {
          el.removeEventListener("pointerenter", over);
          el.removeEventListener("pointerleave", ut);
          el.removeEventListener("pointerdown", ned);
        },
      };
      if (!rammer.size) start();
      rammer.set(id, r);
      if (regler.erStoppet(id)) el.inert = true;
      return () => {
        if (rammer.get(id) !== r) return;
        r.av();
        rammer.delete(id);
        regler.glem(id);
        if (!rammer.size) stopp();
      };
    },
    frigi(id) {
      regler.frigi(id);
      const r = rammer.get(id);
      if (!r) return;
      r.el.inert = false;
      r.el.focus({ preventScroll: true });
    },
  };
  return vakt;
}
