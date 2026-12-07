/* «Om meg» og minnet i grensesnittet: tolking av husk- og glem-stegene i samtalen, utvalget i Innstillinger og
   Kontekst, forhåndsvisningen av «Om meg», og ett felles lager for GET /api/minne. Tekstene står i minnetekster.ts.
   Serveren avgjør alt som lagres. Her vises bare det serveren har svart. */
import { useEffect, useSyncExternalStore } from "react";
import { minneApi, type Erfaring, type Minne, type Minneoversikt, type OmMeg } from "./api";
import { ERFARINGSFELT, ERFARINGSRAD, INSTRUKSETIKETT, type Avvisningsgrunn, type Erfaringsfelt, type Omfelt } from "./minnetekster";

/* ---------- Felles lager for GET /api/minne ---------- */

let oversikt: Minneoversikt | null = null;
let hentetMs = 0;
let pagar: Promise<Minneoversikt | null> | null = null;
const lyttere = new Set<() => void>();
const varsle = () => lyttere.forEach((f) => f());

/** Henter oversikten på nytt. Flere kall samtidig deler ett svar. Feil gir forrige oversikt (eller null). */
export function hentMinne(): Promise<Minneoversikt | null> {
  if (pagar) return pagar;
  pagar = minneApi
    .hent()
    .then(
      (d) => {
        oversikt = d;
        hentetMs = Date.now();
        varsle();
        return d;
      },
      () => oversikt,
    )
    .finally(() => {
      pagar = null;
    });
  return pagar;
}

/** Legger inn en oversikt direkte (tester og etter lagring). */
export function settMinneoversikt(d: Minneoversikt | null): void {
  oversikt = d;
  hentetMs = d ? Date.now() : 0;
  varsle();
}

const abonner = (f: () => void) => {
  lyttere.add(f);
  return () => lyttere.delete(f);
};

/**
 * Oversikten fra serveren. Hentes når komponenten vises og ikke er hentet de siste sekundene, og på nytt når `nokkel`
 * endres (for eksempel når et steg i samtalen har fått svar).
 */
export function useMinneoversikt(nokkel?: unknown): Minneoversikt | null {
  const d = useSyncExternalStore(abonner, () => oversikt, () => oversikt);
  useEffect(() => {
    if (!oversikt || Date.now() - hentetMs > 2000 || nokkel !== undefined) void hentMinne();
  }, [nokkel]);
  return d;
}

/** Minner brukeren har angret i samtalen, så «Husk likevel» legger tilbake akkurat det samme. Bare i minnet. */
const angrede = new Map<string, Minne>();
export const huskAngret = (m: Minne) => void angrede.set(m.id, m);
export const angretMinne = (id: string) => angrede.get(id);

/* ---------- Tekst ---------- */

const USYNLIGE = /[​-‏‪-‮⁠-⁩﻿]/g;

/** Samme vasking som serveren gjør for visning og sammenligning: NFC, uten usynlige tegn, ‹ › for < >, ett mellomrom. */
export function rensVisning(t: string): string {
  return t
    .normalize("NFC")
    .replace(USYNLIGE, "")
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** For å kjenne igjen samme minne: vasket, små bokstaver og uten punktum til slutt. */
export const normaliser = (t: string) => rensVisning(t).toLocaleLowerCase("nb").replace(/[.!]+$/, "");

/* ---------- Stegene i samtalen ---------- */

export type Minnesteg =
  | { type: "husket"; id: string; tekst: string; prosjekt: boolean }
  | { type: "forslag"; tekst: string }
  | { type: "glemt"; id: string }
  | { type: "avvist"; grunn: Avvisningsgrunn }
  | { type: "fullt" };

const ID = /\[(m_[a-z0-9]{6})\]/;

/** Er steget et kall til `husk` eller `glem` (Leivs egne eller via Claude Code og Codex)? */
export function erMinneverktoy(navn: string): "husk" | "glem" | undefined {
  const n = navn.replace(/^mcp__leiv__/, "");
  return n === "husk" || n === "glem" ? n : undefined;
}

/**
 * Tolker et ferdig husk- eller glem-steg ut fra svaret serveren ga. Undefined når steget ikke har svar ennå, eller når
 * svaret ikke er en av linjene i samtalen (det står da i verktøylinjen som andre steg). Teksten i et avvist kall vises aldri.
 */
export function tolkMinnesteg(steg: { navn: string; input: Record<string, unknown>; resultat?: string }): Minnesteg | undefined {
  const verktoy = erMinneverktoy(steg.navn);
  const r = steg.resultat;
  if (!verktoy || r === undefined) return undefined;
  const tekst = typeof steg.input.tekst === "string" ? rensVisning(steg.input.tekst) : "";
  if (verktoy === "glem") {
    const id = /^Glemt /.test(r) ? ID.exec(r)?.[1] : undefined;
    return id ? { type: "glemt", id } : undefined;
  }
  if (/^Husket /.test(r)) {
    const id = ID.exec(r)?.[1];
    return id ? { type: "husket", id, tekst, prosjekt: steg.input.gjelder === "prosjekt" } : undefined;
  }
  if (/^Ikke lagret ennå/.test(r)) return tekst ? { type: "forslag", tekst } : undefined;
  if (/^Minnet er fullt/.test(r)) return { type: "fullt" };
  if (!/^Ikke lagret:/.test(r)) return undefined;
  if (/passord eller en nøkkel/.test(r)) return { type: "avvist", grunn: "hemmelighet" };
  if (/fødselsnummer/.test(r)) return { type: "avvist", grunn: "fodselsnummer" };
  if (/lenker eller adresser/.test(r)) return { type: "avvist", grunn: "lenke" };
  if (/lange tall/.test(r)) return { type: "avvist", grunn: "tall" };
  if (/kode eller kommandoer/.test(r)) return { type: "avvist", grunn: "kode" };
  if (/instrukser/.test(r)) return { type: "avvist", grunn: "instruks" };
  return undefined;
}

/** Det brukeren har trykket på i linjen, før serveren har svart på nytt. */
export type Minnesvar = "ja" | "nei" | "ikke-na";

export type Minnevisning =
  | { type: "laster" }
  | { type: "husket"; minne: Minne; prosjekt: boolean }
  | { type: "angret"; id: string; tekst: string }
  | { type: "forslag"; minne: Minne; forste: boolean }
  | { type: "besvart"; ja: boolean }
  | { type: "ikke-na" }
  | { type: "glemt"; id: string; minne?: Minne }
  | { type: "gjenopprettet"; minne: Minne }
  | { type: "avvist"; grunn: Avvisningsgrunn }
  | { type: "fullt" };

/** Finner forslaget et husk-kall laget: samme tekst, helst fra samme samtale. */
export function finnForslag(o: Minneoversikt, tekst: string, oktId?: string): Minne | undefined {
  const n = normaliser(tekst);
  const like = o.minner.filter((m) => m.status === "forslag" && normaliser(m.tekst) === n);
  return like.find((m) => m.oktId === oktId) ?? like[0];
}

/** Hva linjen i samtalen skal vise nå, ut fra steget, oversikten fra serveren og det brukeren har svart. */
export function minnevisning(steg: Minnesteg, o: Minneoversikt | null, valg: { oktId?: string; svar?: Minnesvar } = {}): Minnevisning {
  if (steg.type === "avvist") return { type: "avvist", grunn: steg.grunn };
  if (steg.type === "fullt") return { type: "fullt" };
  if (valg.svar === "ikke-na") return { type: "ikke-na" };
  if (!o) return { type: "laster" };
  const aktiv = (id: string) => o.minner.find((m) => m.id === id && m.status === "aktiv");
  if (steg.type === "husket") {
    const m = aktiv(steg.id);
    return m ? { type: "husket", minne: m, prosjekt: Boolean(m.prosjektId) } : { type: "angret", id: steg.id, tekst: steg.tekst };
  }
  if (steg.type === "glemt") {
    const m = aktiv(steg.id);
    if (m) return { type: "gjenopprettet", minne: m };
    return { type: "glemt", id: steg.id, minne: o.glemt.find((g) => g.id === steg.id) };
  }
  const forslag = finnForslag(o, steg.tekst, valg.oktId);
  if (forslag && !valg.svar) return { type: "forslag", minne: forslag, forste: forslag.grunn === "forste" && o.laering === "spor" };
  if (valg.svar) return { type: "besvart", ja: valg.svar === "ja" };
  // Forslaget er besvart et annet sted (Innstillinger eller en annen fane).
  const n = normaliser(steg.tekst);
  return { type: "besvart", ja: o.minner.some((m) => m.status === "aktiv" && normaliser(m.tekst) === n) };
}

/* ---------- «Se hva Leiv får» ---------- */

const enLinje = (t: string) =>
  t
    .normalize("NFC")
    .replace(USYNLIGE, "")
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .split("\n")
    .map((l) => l.replace(/^\s*#+\s*/, "").trim())
    .filter(Boolean)
    .join(" / ");

/**
 * `<om_meg>`-blokken slik modellen får den (samme form som omBrukeren i src/minne.ts). Tom tekst når ingenting er fylt
 * ut. Serveren holder i tillegg tilbake felt som ser ut som en nøkkel eller et fødselsnummer.
 */
export function omMegBlokk(o: OmMeg): string {
  const rekkefolge: (Omfelt | Erfaringsfelt)[] = ["navn", "jobb", "arbeidsmate", "erfaringKi", "erfaringProgrammering", "erfaringDigitalt", "annet"];
  const linjer: string[] = [];
  for (const f of rekkefolge) {
    const v = o[f];
    if (!v) continue;
    if ((ERFARINGSFELT as string[]).includes(f)) {
      const rad = ERFARINGSRAD[f as Erfaringsfelt][v as Erfaring];
      linjer.push(`${INSTRUKSETIKETT[f]}: ${v}.${rad ? ` ${rad}` : ""}`);
      continue;
    }
    const t = enLinje(String(v));
    if (t) linjer.push(`${INSTRUKSETIKETT[f]}: ${t}`);
  }
  return linjer.length ? `<om_meg>\n${linjer.join("\n")}\n</om_meg>` : "";
}

/** Er noe fylt ut i «Om meg»? */
export const harOmMeg = (o: OmMeg) => Boolean(o.navn || o.jobb || o.arbeidsmate || o.annet || o.erfaringKi || o.erfaringProgrammering || o.erfaringDigitalt);

/* ---------- Innstillinger › Minne ---------- */

export interface Minnegruppe {
  /** Tom for «Alle samtaler». */
  prosjektId?: string;
  prosjektnavn?: string;
  minner: Minne[];
}

/** Forslagene (nyeste først) og de aktive minnene: «Alle samtaler» først, så ett avsnitt per prosjekt. */
export function grupperMinner(o: Pick<Minneoversikt, "minner">): { forslag: Minne[]; grupper: Minnegruppe[]; aktive: number } {
  const nyest = (a: Minne, b: Minne) => b.endret.localeCompare(a.endret);
  const forslag = o.minner.filter((m) => m.status === "forslag").sort(nyest);
  const aktive = o.minner.filter((m) => m.status === "aktiv");
  const grupper: Minnegruppe[] = [{ minner: aktive.filter((m) => !m.prosjektId).sort(nyest) }];
  const prosjekter = new Map<string, Minnegruppe>();
  for (const m of aktive) {
    if (!m.prosjektId) continue;
    const g = prosjekter.get(m.prosjektId) ?? { prosjektId: m.prosjektId, prosjektnavn: m.prosjektnavn ?? "", minner: [] };
    g.minner.push(m);
    prosjekter.set(m.prosjektId, g);
  }
  for (const g of [...prosjekter.values()].sort((a, b) => (a.prosjektnavn ?? "").localeCompare(b.prosjektnavn ?? "", "nb"))) {
    g.minner.sort(nyest);
    grupper.push(g);
  }
  return { forslag, grupper, aktive: aktive.length };
}

/** Er det plass til ett minne til i gruppen? */
export function harPlass(o: Pick<Minneoversikt, "minner" | "grenser">, prosjektId?: string): boolean {
  const n = o.minner.filter((m) => m.status === "aktiv" && (prosjektId ? m.prosjektId === prosjektId : !m.prosjektId)).length;
  return n < (prosjektId ? o.grenser.aktivePerProsjekt : o.grenser.aktiveAlle);
}

/** Minne-id-en i `#/innstillinger/minne?endre=m_…` (fra «Endre» i samtalen). */
export function endreFraAdresse(hash: string): string | undefined {
  const id = new URLSearchParams(hash.split("?")[1] ?? "").get("endre") ?? "";
  return /^m_[a-z0-9]{6}$/.test(id) ? id : undefined;
}

/* ---------- Kontekst-panelet ---------- */

/** Det Leiv vet om brukeren i en samtale: om «Om meg» brukes, hvor mange minner, og hvor mange som holdes lokalt. */
export function kontekstTelling(o: Minneoversikt, valg: { prosjektId?: string; lokal: boolean }): { omMeg: boolean; antall: number; lokaleIkkeHit: number } {
  const ikke = new Set(o.brukesIkke);
  const relevante = o.minner.filter((m) => m.status === "aktiv" && !ikke.has(m.id) && (!m.prosjektId || m.prosjektId === valg.prosjektId));
  const lokaleIkkeHit = valg.lokal ? 0 : relevante.filter((m) => m.bareLokalt).length;
  return { omMeg: o.omMegPa && harOmMeg(o.omMeg), antall: relevante.length - lokaleIkkeHit, lokaleIkkeHit };
}
