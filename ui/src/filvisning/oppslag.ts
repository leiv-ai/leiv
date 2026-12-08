/*
 * Buntet og bufret oppslag av filer. Felles for samtalen og panelet.
 *
 * - Alle oppslag som kommer innen 50 ms, går i ett kall (høyst 50 stier per kall) per samtale.
 * - Svarene bufres per (samtale, streng). Strengen er den modellen skrev («fig.png», «<min figur.png>», en absolutt
 *   sti …), og serveren tolker den. Samme streng to ganger gir ett oppslag.
 * - `lytt` holder en streng «montert». `forny` slår opp det som er montert på nytt (etter verktøyresultater, ved
 *   turslutt og når vinduet får fokus, se `revisjon` i kontekst.tsx), og lytterne får beskjed bare når noe er endret
 *   (ny versjon, ny adresse eller en annen feil). Da tegnes ingenting på nytt når filen er den samme.
 * - En adresse som har under 30 minutter igjen, fornyes av seg selv. Gir et <img> feil, kalles `feilet`, som slår opp
 *   én gang til for den adressen.
 * - Mislykkes et kall (nettverket, serveren), beholdes et svar som fantes fra før. Ellers blir svaret
 *   `{ status: "feil" }` uten kode, og det prøves igjen ved neste `forny`.
 */
import { MAKS_STIER, MAKS_STILENGDE, slaOppStier } from "./klient";
import type { Filfeil, Filfeilkode, Filinfo, Oppslagssvar } from "./typer";

export type Oppslagsresultat =
  | { status: "klar"; info: Filinfo }
  /** `feil` mangler når selve oppslaget mislyktes (nettverket eller serveren), ikke filen. */
  | { status: "feil"; feil?: Filfeilkode };

/** Adressen fornyes når det er mindre enn så lenge igjen. */
export const FORNY_FOR_UTLOP_MS = 30 * 60_000;
/** Oppslag som kommer innen så mange millisekunder, slås sammen. */
export const BUNT_MS = 50;

export const erFilfeil = (r: Filinfo | Filfeil): r is Filfeil => typeof (r as Filfeil).feil === "string";

type Hent = (oktId: string, stier: string[]) => Promise<Oppslagssvar>;
type Lytter = (r: Oppslagsresultat) => void;
type Tidtaker = ReturnType<typeof setTimeout>;

interface Oppforing {
  resultat?: Oppslagsresultat;
  /** «ko»: venter på neste bunt. «sendt»: kallet går. */
  tilstand: "ledig" | "ko" | "sendt";
  /** `forny` kom mens kallet gikk: slå opp én gang til når svaret kommer (filen kan ha endret seg i mellomtiden). */
  igjen: boolean;
  venter?: Promise<Oppslagsresultat>;
  losning?: (r: Oppslagsresultat) => void;
  lyttere: Set<Lytter>;
  /** Adressen som ga feil i et <img>. Det slås opp på nytt bare én gang per adresse. */
  feiletUrl?: string;
}

const likt = (a: Oppslagsresultat | undefined, b: Oppslagsresultat): boolean => {
  if (!a || a.status !== b.status) return false;
  if (a.status === "feil" || b.status === "feil") return (a as { feil?: string }).feil === (b as { feil?: string }).feil;
  return JSON.stringify(a.info) === JSON.stringify(b.info);
};

/** I Node (testene) skal ikke vakten for utløp holde prosessen i live. Nettleseren har ingen unref. */
const kanUnref = (t: Tidtaker) => (t as unknown as { unref?: () => void }).unref?.();

export class Oppslag {
  private readonly buffer = new Map<string, Map<string, Oppforing>>();
  private readonly bunter = new Map<string, Tidtaker>();
  private utlopsvakt?: Tidtaker;
  private readonly hent: Hent;
  private readonly buntMs: number;
  private readonly naa: () => number;

  constructor(valg: { hent?: Hent; buntMs?: number; naa?: () => number } = {}) {
    this.hent = valg.hent ?? slaOppStier;
    this.buntMs = valg.buntMs ?? BUNT_MS;
    this.naa = valg.naa ?? Date.now;
  }

  /** Svaret i bufferen, uten å slå opp. */
  iBuffer(oktId: string, streng: string): Oppslagsresultat | undefined {
    return this.buffer.get(oktId)?.get(streng)?.resultat;
  }

  /** Slår opp én streng. Fra bufferen når svaret finnes og adressen ikke snart går ut, ellers i neste bunt. */
  slaOpp(oktId: string, streng: string, frisk = false): Promise<Oppslagsresultat> {
    const o = this.oppforing(oktId, streng);
    if (!frisk && o.resultat && !this.utgaende(o.resultat)) return Promise.resolve(o.resultat);
    if (!streng.trim() || streng.length > MAKS_STILENGDE) {
      // Serveren ville avvist hele bunten (400). Slike strenger slås aldri opp.
      this.sett(o, { status: "feil", feil: "ugyldig" });
      return Promise.resolve(o.resultat!);
    }
    if (o.tilstand === "sendt") {
      if (frisk) o.igjen = true;
      return o.venter!;
    }
    if (o.tilstand === "ko") return o.venter!;
    o.tilstand = "ko";
    o.venter = new Promise((resolve) => (o.losning = resolve));
    this.planleggBunt(oktId);
    return o.venter;
  }

  /**
   * Holder strengen montert: `ved` får svaret straks det finnes (også fra bufferen), og hver gang det endres. Gir en
   * funksjon som avmelder.
   */
  lytt(oktId: string, streng: string, ved: Lytter): () => void {
    const o = this.oppforing(oktId, streng);
    o.lyttere.add(ved);
    if (o.resultat) ved(o.resultat);
    // Ikke slått opp, snart utløpt, eller forrige oppslag mislyktes (ingen kode): slå opp nå.
    if (!o.resultat || this.utgaende(o.resultat) || (o.resultat.status === "feil" && !o.resultat.feil)) void this.slaOpp(oktId, streng, Boolean(o.resultat));
    return () => {
      o.lyttere.delete(ved);
    };
  }

  /** Slår opp på nytt det som er montert i samtalen, eller bare `streng`. */
  forny(oktId: string, streng?: string): void {
    const okt = this.buffer.get(oktId);
    if (!okt) return;
    for (const [s, o] of okt) {
      if (streng !== undefined ? s === streng : o.lyttere.size > 0) void this.slaOpp(oktId, s, true);
    }
  }

  /** Et <img> med adressen fra oppslaget ga feil: slå opp én gang til (lenken kan ha gått ut, eller filen er borte). */
  feilet(oktId: string, streng: string): void {
    const o = this.buffer.get(oktId)?.get(streng);
    if (!o || o.resultat?.status !== "klar" || o.feiletUrl === o.resultat.info.url) return;
    o.feiletUrl = o.resultat.info.url;
    void this.slaOpp(oktId, streng, true);
  }

  /** Tømmer bufferen for én samtale eller alle (lytterne beholdes ikke). */
  glem(oktId?: string): void {
    if (oktId === undefined) this.buffer.clear();
    else this.buffer.delete(oktId);
  }

  /* ---------- Internt ---------- */

  private oppforing(oktId: string, streng: string): Oppforing {
    let okt = this.buffer.get(oktId);
    if (!okt) this.buffer.set(oktId, (okt = new Map()));
    let o = okt.get(streng);
    if (!o) okt.set(streng, (o = { tilstand: "ledig", igjen: false, lyttere: new Set() }));
    return o;
  }

  private utgaende(r: Oppslagsresultat): boolean {
    return r.status === "klar" && r.info.utloper - this.naa() < FORNY_FOR_UTLOP_MS;
  }

  private sett(o: Oppforing, r: Oppslagsresultat): void {
    const endret = !likt(o.resultat, r);
    if (endret) o.resultat = r;
    if (endret) {
      for (const f of [...o.lyttere]) {
        try {
          f(r);
        } catch (e) {
          console.error(e);
        }
      }
    }
  }

  private planleggBunt(oktId: string): void {
    if (this.bunter.has(oktId)) return;
    const t = setTimeout(() => {
      this.bunter.delete(oktId);
      void this.send(oktId);
    }, this.buntMs);
    this.bunter.set(oktId, t);
  }

  private async send(oktId: string): Promise<void> {
    const okt = this.buffer.get(oktId);
    if (!okt) return;
    const klare = [...okt].filter(([, o]) => o.tilstand === "ko");
    // Alle merkes som sendt før første kall, så en ny bunt ikke tar dem med en gang til.
    for (const [, o] of klare) o.tilstand = "sendt";
    const deler: [string, Oppforing][][] = [];
    for (let i = 0; i < klare.length; i += MAKS_STIER) deler.push(klare.slice(i, i + MAKS_STIER));
    await Promise.all(
      deler.map(async (del) => {
        let svar: Oppslagssvar | undefined;
        try {
          svar = await this.hent(oktId, del.map(([s]) => s));
        } catch {
          svar = undefined;
        }
        for (const [s, o] of del) {
          const r = svar?.filer?.[s];
          const resultat: Oppslagsresultat = r ? (erFilfeil(r) ? { status: "feil", feil: r.feil } : { status: "klar", info: r }) : (o.resultat ?? { status: "feil" });
          this.sett(o, resultat);
          const losning = o.losning;
          o.tilstand = "ledig";
          o.venter = o.losning = undefined;
          losning?.(o.resultat!);
          if (o.igjen) {
            o.igjen = false;
            void this.slaOpp(oktId, s, true);
          }
        }
      }),
    );
    this.planleggUtlop();
  }

  /** Fornyer monterte adresser før de går ut (30 minutter før). */
  private planleggUtlop(): void {
    if (this.utlopsvakt) clearTimeout(this.utlopsvakt);
    this.utlopsvakt = undefined;
    let forst = Infinity;
    for (const okt of this.buffer.values()) {
      for (const o of okt.values()) {
        if (o.lyttere.size && o.resultat?.status === "klar") forst = Math.min(forst, o.resultat.info.utloper - FORNY_FOR_UTLOP_MS);
      }
    }
    if (!Number.isFinite(forst)) return;
    // setTimeout tåler høyst omtrent 24,8 døgn.
    const vent = Math.min(Math.max(forst - this.naa(), 1000), 2 ** 31 - 1);
    this.utlopsvakt = setTimeout(() => {
      this.utlopsvakt = undefined;
      for (const [oktId, okt] of this.buffer) {
        for (const [s, o] of okt) if (o.lyttere.size && o.resultat && this.utgaende(o.resultat)) void this.slaOpp(oktId, s, true);
      }
    }, vent);
    kanUnref(this.utlopsvakt);
  }
}

/** Felles oppslag for hele siden. */
export const oppslag = new Oppslag();

/**
 * Slår en relativ sti fra en Markdown-fil sammen med mappen filen ligger i (`grunnmappe`, relativ til roten, «/»).
 * Absolutte stier, `~/`, `file:` og andre adresser med skjema gis uendret, og serveren avgjør resten. `<…>` fjernes
 * før sammenslåingen. «..» som går over roten, beholdes, så serveren svarer «utenfor».
 */
export function medGrunnmappe(grunnmappe: string | undefined, ra: string): string {
  if (!grunnmappe) return ra;
  let sti = ra.trim();
  if (sti.startsWith("<") && sti.endsWith(">")) sti = sti.slice(1, -1);
  if (!sti || /^([a-z][a-z0-9+.-]*:|[/\\~#])/i.test(sti)) return ra;
  const ut: string[] = [];
  for (const d of `${grunnmappe}/${sti}`.replace(/\\/g, "/").split("/")) {
    if (!d || d === ".") continue;
    if (d === ".." && ut.length && ut[ut.length - 1] !== "..") ut.pop();
    else ut.push(d);
  }
  return ut.join("/");
}
