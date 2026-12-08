/*
 * Hvor mange visningsrammer som lever samtidig: høyst 2 i
 * samtalen og 1 i panelet. Hver ramme er en egen prosess, så resten vises som stillbilde med «Start». Ren TS uten React
 * og DOM, så testene kan bruke den i Node.
 *
 * - En ramme ønsker plass når kortet er synlig (`onsk`). Plassene deles ut i den rekkefølgen rammene ba om dem, og bare
 *   til rammer som er synlige.
 * - «Start» (`start`) får alltid plass: er alt fullt, tar den plassen fra rammen på samme sted som har vært usynlig
 *   lengst, ellers fra den som fikk plassen først. Den som mister plassen, ber ikke om den igjen av seg selv før den
 *   blir synlig på nytt.
 * - En ramme som har vært usynlig i 30 s, skal fjernes (`utlopte`). Kortet viser da stillbildet igjen.
 */

export type Plass = "samtale" | "panel";

/** Høyst så mange levende rammer per sted. */
export const GRENSE: Readonly<Record<Plass, number>> = Object.freeze({ samtale: 2, panel: 1 });

/** En ramme som har vært usynlig så lenge, fjernes. */
export const USYNLIG_MS = 30_000;

interface Post {
  id: string;
  plass: Plass;
  synlig: boolean;
  /** Når rammen sist ble usynlig (ms). */
  usynligSiden: number;
  onsker: boolean;
  levende: boolean;
  /** Når rammen fikk plassen (ms). */
  tildelt: number;
  /** Rekkefølgen rammene ba om plass i. */
  nr: number;
  varsle(levende: boolean): void;
}

export class Rammebudsjett {
  private poster = new Map<string, Post>();
  private teller = 0;

  constructor(
    private readonly grense: Readonly<Record<Plass, number>> = GRENSE,
    private readonly naa: () => number = () => Date.now(),
  ) {}

  /** Melder inn en ramme. `varsle` kalles når rammen får eller mister plassen. Gir en funksjon som melder den ut. */
  meld(id: string, plass: Plass, varsle: (levende: boolean) => void): () => void {
    this.slipp(id);
    this.poster.delete(id);
    this.poster.set(id, { id, plass, synlig: false, usynligSiden: this.naa(), onsker: false, levende: false, tildelt: 0, nr: 0, varsle });
    return () => {
      const p = this.poster.get(id);
      if (!p || p.varsle !== varsle) return;
      this.poster.delete(id);
      if (p.levende) this.fordel(p.plass);
    };
  }

  /** Kortet er synlig (minst 25 %) eller ikke. */
  settSynlig(id: string, synlig: boolean): void {
    const p = this.poster.get(id);
    if (!p || p.synlig === synlig) return;
    p.synlig = synlig;
    if (!synlig) p.usynligSiden = this.naa();
    else this.fordel(p.plass);
  }

  /** Rammen vil leve når den er synlig og det er plass. Gir true når den lever nå. */
  onsk(id: string): boolean {
    const p = this.poster.get(id);
    if (!p) return false;
    if (!p.onsker) {
      p.onsker = true;
      p.nr = ++this.teller;
    }
    this.fordel(p.plass);
    return p.levende;
  }

  /** «Start»: rammen får plass, om nødvendig fra den som har vært usynlig lengst (ellers den eldste). */
  start(id: string): boolean {
    const p = this.poster.get(id);
    if (!p) return false;
    p.synlig = true;
    if (!p.onsker) p.nr = ++this.teller;
    p.onsker = true;
    if (p.levende) return true;
    if (this.levendePa(p.plass).length >= this.grense[p.plass]) {
      const offer = this.offer(p.plass);
      if (offer) this.ta(offer);
    }
    if (this.levendePa(p.plass).length < this.grense[p.plass]) this.gi(p);
    return p.levende;
  }

  /** Rammen gir fra seg plassen og ønsker den ikke lenger (Kilde, stoppet, fjernet eller usynlig for lenge). */
  slipp(id: string): void {
    const p = this.poster.get(id);
    if (!p) return;
    p.onsker = false;
    if (!p.levende) return;
    p.levende = false;
    p.varsle(false);
    this.fordel(p.plass);
  }

  levende(id: string): boolean {
    return this.poster.get(id)?.levende ?? false;
  }

  /** Antall levende rammer på et sted. */
  antall(plass: Plass): number {
    return this.levendePa(plass).length;
  }

  /** Levende rammer som har vært usynlige i minst 30 s (de skal fjernes). */
  utlopte(): string[] {
    const naa = this.naa();
    return [...this.poster.values()].filter((p) => p.levende && !p.synlig && naa - p.usynligSiden >= USYNLIG_MS).map((p) => p.id);
  }

  private levendePa(plass: Plass): Post[] {
    return [...this.poster.values()].filter((p) => p.plass === plass && p.levende);
  }

  /** Rammen som må vike for «Start»: usynlig lengst, ellers den som fikk plassen først. */
  private offer(plass: Plass): Post | undefined {
    const levende = this.levendePa(plass);
    const usynlige = levende.filter((p) => !p.synlig).sort((a, b) => a.usynligSiden - b.usynligSiden);
    if (usynlige.length) return usynlige[0];
    return levende.sort((a, b) => a.tildelt - b.tildelt)[0];
  }

  private ta(p: Post): void {
    p.levende = false;
    p.onsker = false;
    p.varsle(false);
  }

  private gi(p: Post): void {
    p.levende = true;
    p.tildelt = this.naa();
    p.varsle(true);
  }

  /** Deler ut ledige plasser til synlige rammer som ønsker plass, i den rekkefølgen de ba om den. */
  private fordel(plass: Plass): void {
    let ledig = this.grense[plass] - this.levendePa(plass).length;
    if (ledig <= 0) return;
    const ventende = [...this.poster.values()].filter((p) => p.plass === plass && p.onsker && p.synlig && !p.levende).sort((a, b) => a.nr - b.nr);
    for (const p of ventende) {
      if (ledig-- <= 0) break;
      this.gi(p);
    }
  }
}

/** Budsjettet for hele Leiv. */
export const budsjett = new Rammebudsjett();
