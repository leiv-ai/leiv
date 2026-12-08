/*
 * Caser i Lær: tekstene og visningen av én case eller del. Ren TS uten DOM,
 * så testene kan bruke den direkte. Kurssidene (sider/kurs/*) og case-linjen i samtalen bruker de samme hjelperne.
 * Alle tekster om casene står i kurscase-tekst.json og hentes med tekst().
 */
import TEKSTFIL from "./kurscase-tekst.json";
import type {
  Casedata, Casefremdrift, Casefremdriftpost, Caseforslag, Casekilde, Casekrav, Casesammendrag, Casestatus, Fremdriftsmerke,
  Kurscase, Kursmodul, Laermappestatus, SporId,
} from "./api";

/* ---------- Tekstene ---------- */

export type Tekstnokkel = keyof typeof TEKSTFIL;
export const TEKSTER: Readonly<Record<Tekstnokkel, string>> = TEKSTFIL;

/** Teksten for nøkkelen, med plassholderne fylt inn: tekst("laerKlar", { n: 12 }) → «Lær-mappen er klar · 12 caser». */
export function tekst(nokkel: Tekstnokkel, verdier: Record<string, string | number> = {}): string {
  return TEKSTER[nokkel].replace(/\{([A-Za-zæøåÆØÅ]+)\}/g, (hele, k: string) => (k in verdier ? String(verdier[k]) : hele));
}

/**
 * Teksten delt rundt plassholderne, for tekster der en plassholder skal være et eget element (stien i mono, en lenke):
 * tekstdeler("laerDialogLinje") → ["Casen trenger øvingsfilene. Leiv legger dem i ", { plass: "sti" }, "."].
 * Plassholdere som står i `verdier`, fylles inn som tekst.
 */
export function tekstdeler(nokkel: Tekstnokkel, verdier: Record<string, string | number> = {}): (string | { plass: string })[] {
  const ut: (string | { plass: string })[] = [];
  for (const [i, del] of TEKSTER[nokkel].split(/\{([A-Za-zæøåÆØÅ]+)\}/g).entries()) {
    if (i % 2 === 0) {
      if (del) ut.push(del);
    } else if (del in verdier) ut.push(String(verdier[del]));
    else ut.push({ plass: del });
  }
  // Tekst ved siden av tekst (en plassholder som ble fylt inn) slås sammen.
  return ut.reduce<(string | { plass: string })[]>((acc, x) => {
    const forrige = acc[acc.length - 1];
    if (typeof x === "string" && typeof forrige === "string") acc[acc.length - 1] = forrige + x;
    else acc.push(x);
    return acc;
  }, []);
}

/* ---------- Én case eller del ---------- */

/** Filene for en del: navnene som er lik en oppføring i delen, eller ligger i en mappe den nevner («1-mandag/»). */
export function filerForDel(alle: string[], oppforinger: string[]): string[] {
  return alle.filter((navn) => oppforinger.some((o) => navn === o || navn.startsWith(o.endsWith("/") ? o : `${o}/`)));
}

/** Det case-linjen og kortet viser for en case eller én del av den (tabellen under typene). */
export interface Casevisning {
  /** Casens tittel, eller delens. */
  tittel: string;
  /** Casens tittel også for en del. */
  casetittel: string;
  kort: string;
  /** Minutter. */
  tid: number;
  /** 1–4 for en del. */
  del?: number;
  antallDeler?: number;
  ferdighet?: string;
  krav: Casekrav;
  anbefaltModell?: "lokal";
  oppdrag: string;
  godtResultat: string[];
  /** Bare når casen har fasit («Vis fasit»). */
  fasit?: string[];
  iterasjoner: Caseforslag[];
  /** Filnavn relativt til kilde/, i rekkefølgen fra case.json. */
  filer: string[];
  /** «Tenk over». I siste del står casens spørsmål i tillegg. */
  refleksjon: string[];
}

/**
 * Visningen av en enkel case (uten `del`) eller én del (1–4). En del arver ingenting fra toppnivået, unntatt casens
 * tittel og «Tenk over» i siste del. Gir undefined når delen ikke finnes, eller når `del` mangler for en case med deler.
 */
export function casevisning(c: Kurscase, del?: number): Casevisning | undefined {
  const alle = c.filer.map((f) => f.navn);
  if (c.deler?.length) {
    const d = del !== undefined && Number.isInteger(del) ? c.deler[del - 1] : undefined;
    if (!d || !del || del < 1) return undefined;
    const siste = del === c.deler.length;
    return {
      tittel: d.tittel,
      casetittel: c.tittel,
      kort: d.kort,
      tid: d.tid,
      del,
      antallDeler: c.deler.length,
      ...(d.ferdighet ? { ferdighet: d.ferdighet } : {}),
      krav: d.krav ?? {},
      ...(d.anbefaltModell ? { anbefaltModell: d.anbefaltModell } : {}),
      oppdrag: d.oppdrag,
      godtResultat: d.godtResultat,
      ...(d.fasit?.length ? { fasit: d.fasit } : {}),
      iterasjoner: d.iterasjoner,
      filer: filerForDel(alle, d.filer),
      refleksjon: [...(d.refleksjon ?? []), ...(siste ? c.refleksjon : [])],
    };
  }
  if (del !== undefined || c.oppdrag === undefined) return undefined;
  return {
    tittel: c.tittel,
    casetittel: c.tittel,
    kort: c.kort,
    tid: c.tid,
    ...(c.ferdighet ? { ferdighet: c.ferdighet } : {}),
    krav: c.krav ?? {},
    ...(c.anbefaltModell ? { anbefaltModell: c.anbefaltModell } : {}),
    oppdrag: c.oppdrag,
    godtResultat: c.godtResultat ?? [],
    ...(c.fasit?.length ? { fasit: c.fasit } : {}),
    iterasjoner: c.iterasjoner ?? [],
    filer: alle,
    refleksjon: c.refleksjon,
  };
}

/** Det casekortet på modulsiden viser, fra sammendraget i GET /api/kurs. */
export interface Kortvisning {
  tittel: string;
  casetittel: string;
  kort: string;
  tid: number;
  filer: string[];
  del?: number;
  antallDeler?: number;
}

/** Kortet for en enkel case eller én del. Undefined når delen ikke finnes. */
export function kortvisning(s: Casesammendrag, del?: number): Kortvisning | undefined {
  if (s.deler?.length) {
    const d = del !== undefined && Number.isInteger(del) && del >= 1 ? s.deler[del - 1] : undefined;
    if (!d) return undefined;
    return { tittel: d.tittel, casetittel: s.tittel, kort: d.kort, tid: d.tid, filer: filerForDel(s.filer, d.filer), del, antallDeler: s.deler.length };
  }
  if (del !== undefined) return undefined;
  return { tittel: s.tittel, casetittel: s.tittel, kort: s.kort, tid: s.tid, filer: s.filer };
}

/** Overtittelen på kortet: «Case · 15 min», eller «Case · Del 2 av 4 · 15 min». */
export function kortOvertittel(v: Pick<Kortvisning, "tid" | "del" | "antallDeler">): string {
  const deler = [tekst("case")];
  if (v.del && v.antallDeler) deler.push(tekst("delAv", { n: v.del, antall: v.antallDeler }));
  deler.push(tekst("minutter", { n: v.tid }));
  return deler.join(" · ");
}

/** Knappen på kortet: «Start case», eller «Start del 2». */
export function startTekst(del?: number): string {
  return del ? tekst("startDel", { n: del }) : tekst("start");
}

/* ---------- Data og kilder ---------- */

const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

/** ÅÅÅÅ-MM-DD → «30. november 2026». Annet står som det er. */
export function langDato(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const maned = m ? MANEDER[Number(m[2]) - 1] : undefined;
  return m && maned ? `${Number(m[3])}. ${maned} ${m[1]}` : iso;
}

/** «Kilde: Statistisk sentralbyrå (SSB) …, hentet 30. november 2026. Lisens: CC BY 4.0.» */
export function kildeTittel(k: Casekilde): string {
  return tekst("kildeTittel", { navn: k.navn, hentet: langDato(k.hentet), lisens: k.lisens });
}

/** Merket til høyre på kortet, og forklaringen i `title` (én linje per kilde). */
export function dataMerke(data: Casedata, kilder: Casekilde[] = []): { tekst: string; tittel: string } {
  const navn = data === "offentlig" ? tekst("dataOffentlig") : data === "blandet" ? tekst("dataBlandet") : tekst("dataOppdiktet");
  const tittel = data === "oppdiktet" || !kilder.length ? tekst("dataOppdiktetTittel") : kilder.map(kildeTittel).join("\n");
  return { tekst: navn, tittel };
}

/* ---------- Filene ---------- */

/** Filbrikkene: høyst `maks` med filnavnet uten mapper, og resten som «+ 3 til» med navnene i `title`. */
export function filbrikker(filer: string[], maks = 4): { vis: { navn: string; sti: string }[]; flere: number; flereTekst?: string; flereTittel?: string } {
  const vis = filer.slice(0, maks).map((sti) => ({ navn: sti.split("/").pop() ?? sti, sti }));
  const resten = filer.slice(maks);
  if (!resten.length) return { vis, flere: 0 };
  return { vis, flere: resten.length, flereTekst: tekst("flereFiler", { n: resten.length }), flereTittel: resten.join("\n") };
}

/* ---------- Fremdrift og status ---------- */

/** Fremdriften for casen, eller for én del av den. */
export function fremdriftFor(f: Casefremdrift, id: string, del?: number): Casefremdriftpost | Fremdriftsmerke | undefined {
  const post = f[id];
  if (!post) return undefined;
  return del ? post.deler?.[String(del)] : post;
}

export interface Statuslinje {
  /** «Prøvd» eller «Prøvd og forbedret», og samtalen «Åpne samtalen» går til. */
  provd?: { tekst: string; samtale?: string };
  /** «Filene er endret», «Ny versjon av filene» eller «Tilbakestilt», etter et skille. */
  merknad?: { tekst: string; tittel?: string };
}

/** Statuslinjen etter «Start case». Ingenting når casen ikke er prøvd og filene er som de skal. */
export function statuslinje(status: Casestatus | undefined, fremdrift: { provd?: string; forbedret?: string; samtale?: string } | null | undefined, tilbakestilt = false): Statuslinje {
  const ut: Statuslinje = {};
  if (fremdrift?.provd) ut.provd = { tekst: tekst(fremdrift.forbedret ? "provdForbedret" : "provd"), ...(fremdrift.samtale ? { samtale: fremdrift.samtale } : {}) };
  if (tilbakestilt) ut.merknad = { tekst: tekst("tilbakestilt") };
  else if (status === "ny-versjon") ut.merknad = { tekst: tekst("nyVersjon"), tittel: tekst("nyVersjonTittel") };
  else if (status === "endret") ut.merknad = { tekst: tekst("filerEndret"), tittel: tekst("filerEndretTittel") };
  return ut;
}

/** Casemappen finnes, så ⋯ («Åpne mappen», «Tilbakestill case») kan brukes. */
export function harCasemappe(status: Casestatus | undefined): boolean {
  return status === "klar" || status === "endret" || status === "ny-versjon";
}

/** Casen vises for valgt retning: den har ingen `spor`, ingen retning er valgt, eller de er like. */
export function gjelderRetning(s: Pick<Casesammendrag, "spor"> | undefined, valgt: SporId | null): boolean {
  return !s?.spor || !valgt || s.spor === valgt;
}

/** Case-blokkene i modulen som gjelder valgt retning, for caser serveren kjenner. */
export function caserIModul(m: Pick<Kursmodul, "caser">, caser: Casesammendrag[], valgt: SporId | null): { id: string; del?: number; sammendrag: Casesammendrag }[] {
  const etterId = new Map(caser.map((c) => [c.id, c]));
  return (m.caser ?? []).flatMap((b) => {
    const s = etterId.get(b.id);
    return s && gjelderRetning(s, valgt) ? [{ ...b, sammendrag: s }] : [];
  });
}

/** Antallet ulike caser i modulen for valgt retning: 1 i modul 4 og modul 12. */
export function antallCaser(m: Pick<Kursmodul, "caser">, caser: Casesammendrag[], valgt: SporId | null): number {
  return new Set(caserIModul(m, caser, valgt).map((b) => b.id)).size;
}

/** Hver case i modulen for valgt retning er prøvd, og i modul 12 alle fire delene. */
export function modulHarProvdAlle(m: Pick<Kursmodul, "caser">, caser: Casesammendrag[], fremdrift: Casefremdrift, valgt: SporId | null): boolean {
  const blokker = caserIModul(m, caser, valgt);
  return blokker.length > 0 && blokker.every((b) => Boolean(fremdriftFor(fremdrift, b.id, b.del)?.provd));
}

/** «1 case» eller «2 caser» på modulraden. */
export function caseAntallTekst(n: number): string {
  return n === 1 ? tekst("modulEnCase") : tekst("modulCaser", { n });
}

/* ---------- Lær-mappen ---------- */

/** Hvor brukeren står med Lær-mappen. */
export type Laermappetilstand = "ny" | "avslatt" | "finnes" | "mangler";

export function laermappetilstand(l: Laermappestatus): Laermappetilstand {
  if (!l.valgt) return l.avslatt ? "avslatt" : "ny";
  return l.finnes ? "finnes" : "mangler";
}

/** Kortet «Lag en Lær-mappe?» står på sporsiden når en retning er valgt og mappen verken er laget eller avslått. */
export function visLaerkort(l: Laermappestatus, valgt: SporId | null): boolean {
  return Boolean(valgt) && laermappetilstand(l) === "ny";
}

/** «Lær-mappen er klar · 12 caser». */
export function laerKlarTekst(n: number): string {
  return n === 1 ? tekst("laerKlarEn") : tekst("laerKlar", { n });
}

/** Hjemmemappen ut fra forslaget ~/Leiv/Lær (også på Windows), så stien kan vises med ~. */
export function hjemFraForslag(forslag: string): string | undefined {
  const m = /^(.*?)[\\/]Leiv[\\/]Lær[\\/]?$/u.exec(forslag.normalize("NFC"));
  return m?.[1] || undefined;
}

/** Hva «Start case» gjør først: lager casemappen og går videre, eller spør om Lær-mappen. */
export function startplan(l: Laermappestatus): "videre" | "dialog-ny" | "dialog-mangler" {
  const t = laermappetilstand(l);
  return t === "finnes" ? "videre" : t === "mangler" ? "dialog-mangler" : "dialog-ny";
}

/* ---------- Adresser ---------- */

/** Id-en til kortet på modulsiden, som case-linjen lenker til med ?til=. */
export function caseAnker(id: string, del?: number): string {
  return del ? `case-${id}-del-${del}` : `case-${id}`;
}

/** Forsiden med casen: #/?case=<id>&del=<n>. Samtale-siden fyller ut mappe, oppdrag, ferdighet og tilgang. */
export function caseAdresse(id: string, del?: number): string {
  return `#/?case=${encodeURIComponent(id)}${del ? `&del=${del}` : ""}`;
}

/** Tilbake til kortet i modulen: #/kurs/<modul>?til=<anker>. */
export function modulAdresse(modul: string, id?: string, del?: number): string {
  return `#/kurs/${encodeURIComponent(modul)}${id ? `?til=${encodeURIComponent(caseAnker(id, del))}` : ""}`;
}

/** Ankeret i ?til= i adressen (bare id-er som caseAnker lager). */
export function lesTil(hash: string): string | undefined {
  const sporring = hash.split("?")[1];
  const til = sporring ? new URLSearchParams(sporring).get("til") : null;
  return til && /^case-[a-z0-9][a-z0-9-]{0,80}$/.test(til) ? til : undefined;
}
