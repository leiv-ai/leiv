/*
 * Hjelpere for Lær (sider/Kurs.tsx og sider/kurs/*). Ren TS uten DOM, så testene kan bruke dem direkte.
 * I koden heter det spor og snutt. Brukeren ser «retning» og «film».
 */
import type { Kursfremdrift, Kursmodul, Kursspor, Niva, SporId } from "./api";
import { caseAntallTekst, tekst } from "./kurscase";

export type { Kursfremdrift } from "./api";

/**
 * Resultatet som vises ved en fullført modul («3/4»), eller ingenting når quizen ikke er tatt: da står modulen bare som
 * fullført. Eldre versjoner av Leiv lagret 0 av 4 når modulen ble fullført uten svar, så 0 riktige vises heller ikke.
 */
export function quizresultat(f: Kursfremdrift[string] | undefined): string | undefined {
  if (!f || !f.av || !f.poeng || f.poeng < 0 || f.poeng > f.av) return undefined;
  return `${f.poeng}/${f.av}`;
}

/** Samme resultat for skjermlesere: «3 av 4 riktige». */
export function quizresultatTekst(f: Kursfremdrift[string] | undefined): string | undefined {
  return quizresultat(f) ? `${f!.poeng} av ${f!.av} riktige` : undefined;
}

const tall = (n: number) => n.toLocaleString("nb-NO", { maximumFractionDigits: 1 });

/** Tid i hele og halve timer: 187 → «ca. 3 timer», 165 → «ca. 3 timer», 150 → «ca. 2,5 timer». Under en halvtime: minutter. */
export function omtrentTimer(minutter: number): string {
  if (minutter < 30) return `ca. ${Math.max(0, Math.round(minutter))} min`;
  const timer = Math.round(minutter / 30) / 2;
  if (timer === 0.5) return "ca. en halvtime";
  return `ca. ${tall(timer)} ${timer === 1 ? "time" : "timer"}`;
}

const flertall = (n: number, en: string, flere: string) => `${n} ${n === 1 ? en : flere}`;

/** Metalinjen på sporvalgkortet: «12 moduler · ca. 3 timer · 26 filmer». */
export function sporMeta(s: Pick<Kursspor, "moduler" | "minutter" | "filmer">): string {
  const deler = [flertall(s.moduler.length, "modul", "moduler"), omtrentTimer(s.minutter)];
  if (s.filmer) deler.push(flertall(s.filmer, "film", "filmer"));
  return deler.join(" · ");
}

/**
 * Dempet linje på modulraden: «14 min · 2 filmer», og «· 1 case» når modulen har en case i valgt retning
 * (`antallCaser` fra kurscase.ts). Haken for en prøvd case står ved siden av, ikke i teksten.
 */
export function modulMeta(m: Pick<Kursmodul, "varighet" | "snutter">, antallCaser = 0): string {
  const deler = [`${m.varighet} min`];
  if (m.snutter.length) deler.push(flertall(m.snutter.length, "film", "filmer"));
  if (antallCaser > 0) deler.push(caseAntallTekst(antallCaser));
  return deler.join(" · ");
}

/** Sporet en modul nummereres etter: det valgte hvis modulen står der, ellers det første den står i. */
export function sporForModul(modul: Pick<Kursmodul, "id" | "spor">, spor: Kursspor[], valgt: SporId | null): Kursspor | undefined {
  const iValgt = spor.find((s) => s.id === valgt && s.moduler.includes(modul.id));
  return iValgt ?? spor.find((s) => s.moduler.includes(modul.id));
}

/** Plassen i sporet (1–12), eller undefined når modulen ikke står i sporet. */
export function nummerISpor(id: string, s: Pick<Kursspor, "moduler"> | undefined): number | undefined {
  const i = s ? s.moduler.indexOf(id) : -1;
  return i >= 0 ? i + 1 : undefined;
}

/** Modulene i sporet i rekkefølge, uten dem som mangler. */
export function modulerISpor(s: Pick<Kursspor, "moduler">, moduler: Kursmodul[]): Kursmodul[] {
  const etterId = new Map(moduler.map((m) => [m.id, m]));
  return s.moduler.map((id) => etterId.get(id)).filter((m): m is Kursmodul => Boolean(m));
}

/** Hvor mange av modulene i sporet som er fullført. Gamle nøkler (versjon 1) teller ikke. */
export function antallFullfort(s: Pick<Kursspor, "moduler">, fremdrift: Kursfremdrift): number {
  return s.moduler.filter((id) => fremdrift[id]).length;
}

/**
 * Knappen øverst på sporsiden: «Start med 1 · Kom i gang» når ingenting er fullført, ellers «Fortsett med 4 · …» for
 * første modul som ikke er fullført. Når alt er fullført, er det ingen knapp.
 */
export function nesteSteg(s: Pick<Kursspor, "moduler">, moduler: Kursmodul[], fremdrift: Kursfremdrift):
  { modul: Kursmodul; nummer: number; tekst: string } | undefined {
  const liste = modulerISpor(s, moduler);
  const neste = liste.find((m) => !fremdrift[m.id]);
  if (!neste) return undefined;
  const nummer = nummerISpor(neste.id, s)!;
  const verb = antallFullfort(s, fremdrift) > 0 ? "Fortsett med" : "Start med";
  return { modul: neste, nummer, tekst: `${verb} ${nummer} · ${neste.korttittel}` };
}

/** Tilstanden til en varde i landskapet på sporsiden: fullført, neste modul eller en modul som kommer senere. */
export type Vardetilstand = "fullfort" | "neste" | "framtid";

/**
 * Én tilstand per modul i sporet, i sporets rekkefølge. «neste» er den samme modulen som `nesteSteg` gir, så varden med
 * ringen og knappen «Fortsett med …» alltid peker på det samme. Når alt er fullført, er ingen «neste».
 */
export function vardetilstander(s: Pick<Kursspor, "moduler">, moduler: Kursmodul[], fremdrift: Kursfremdrift): Vardetilstand[] {
  const neste = nesteSteg(s, moduler, fremdrift)?.modul.id;
  return s.moduler.map((id) => (fremdrift[id] ? "fullfort" : id === neste ? "neste" : "framtid"));
}

/** Modulene i sporet gruppert etter nivå, i rekkefølgen Grunnleggende, Viderekommen, Avansert. Tomme grupper utelates. */
export function nivagrupper(s: Pick<Kursspor, "moduler">, moduler: Kursmodul[]): { niva: Niva; moduler: { modul: Kursmodul; nummer: number }[] }[] {
  const nivaer: Niva[] = ["Grunnleggende", "Viderekommen", "Avansert"];
  const liste = modulerISpor(s, moduler).map((modul) => ({ modul, nummer: nummerISpor(modul.id, s)! }));
  return nivaer.map((niva) => ({ niva, moduler: liste.filter((x) => x.modul.niva === niva) })).filter((g) => g.moduler.length);
}

/** Navnet brukeren ser på nivået i sporet: `nivanavn` fra spor.json («Kontorarbeid»), ellers nivået selv. */
export function nivanavn(s: Pick<Kursspor, "nivanavn"> | undefined, niva: Niva): string {
  return s?.nivanavn?.[niva] ?? niva;
}

/** Overtittelen på modulsiden: «4 av 12 · 14 min · 2 filmer · 1 case». */
export function modulOvertittel(m: Pick<Kursmodul, "id" | "varighet" | "snutter">, s: Pick<Kursspor, "moduler"> | undefined, antallCaser = 0): string {
  const nr = nummerISpor(m.id, s);
  return `${nr && s ? `${nr} av ${s.moduler.length} · ` : ""}${modulMeta(m, antallCaser)}`;
}

/** Forrige og neste modul i sporets rekkefølge (bare moduler som finnes). */
export function naboer(id: string, s: Pick<Kursspor, "moduler"> | undefined, moduler: Kursmodul[]): { forrige?: Kursmodul; neste?: Kursmodul } {
  if (!s) return {};
  const liste = modulerISpor(s, moduler);
  const i = liste.findIndex((m) => m.id === id);
  if (i < 0) return {};
  return { forrige: liste[i - 1], neste: liste[i + 1] };
}

/** Tittelkortets overtittel og teller: «4 · Personvern og modellvalg» og «Film 1 av 2». */
export function filmtekster(korttittel: string, nummer: number | undefined, indeks: number, antall: number): { overtittel: string; teller: string } {
  return {
    overtittel: nummer ? `${nummer} · ${korttittel}` : korttittel,
    teller: `Film ${indeks + 1} av ${antall}`,
  };
}

/** Varighet til skjermlesere og title: 95 → «1 min 35 s». */
export function filmlengde(sekunder: number): string {
  const s = Math.max(0, Math.round(sekunder));
  const min = Math.floor(s / 60);
  const rest = s % 60;
  return min ? (rest ? `${min} min ${rest} s` : `${min} min`) : `${rest} s`;
}

/** Den som står i begge sporene, får en forklaring i `title`. */
export function fellesTittel(m: Pick<Kursmodul, "spor">): string | undefined {
  return m.spor.length > 1 ? "Finnes i flere retninger" : undefined;
}

/** Punktene i ⓘ «Slik virker kurset». Punkt 2 og 4 handler om casene og står i kurscase-tekst.json. */
export const SLIK_VIRKER_KURSET = [
  "Er du ny med KI, ta modulene under «Grunnleggende» i rekkefølge først. Deretter kan du velge det du trenger.",
  tekst("slikVirker2"),
  "Filmene har tekst på skjermen og ingen tale. Du kan pause, spole eller velge «Tekst».",
  tekst("slikVirker4"),
  "Svar på quizen for å fullføre modulen. «Neste» går bare videre. Leiv husker hvilke moduler du har fullført, også når du bytter retning.",
  "Du kan bytte retning når du vil.",
] as const;

/** Personlig assistent: de felles grunnmodulene først, så korte tekstøvelser som kan prøves uten øvingsfiler. */
export const SLIK_VIRKER_PERSONLIG = [
  "Start med de fem modulene under «Grunnleggende». De forklarer hva Leiv er, og hvordan du bruker Leiv trygt. Mange av eksemplene er fra jobb, men det du lærer, gjelder hjemme også.",
  "Under «Hjemme» prøver du Leiv på oppgaver hjemme: en pakkeliste, et budsjett, middager og en ukeplan. Vil du prøve noe hjemme tidlig, kan du ta «Din første pakkeliste» rett etter «Kom i gang».",
  "Trykk «Prøv» for å åpne oppdraget i en ny samtale. Du kan endre teksten før du sender den.",
  "Svar på spørsmålene i modulen for å fullføre den. Leiv husker hvor langt du har kommet på denne maskinen.",
] as const;

/* ---------- Modulteksten: Markdown med ```oppdrag, ```quiz, ```snutt og ```case ---------- */

export interface Quizsporsmal {
  sporsmal: string;
  alternativer: string[];
  riktig: number;
  forklaring: string;
}

export type Segment =
  | { type: "md"; tekst: string }
  | { type: "oppdrag"; tekst: string }
  | { type: "quiz"; sporsmal: Quizsporsmal[] }
  | { type: "snutt"; id: string; indeks: number }
  /** Casen under «## Øvelse». `del` bare i de omfattende modulene. */
  | { type: "case"; id: string; del?: number };

/**
 * Første ikke-tomme linje er id-en til casen, og en linje «del: n» under gir delen. Reglene for blokken sjekker testen av
 * modulene. Her er lesingen raus: en id eller del som ikke finnes, gir kortet «Fant ikke casen.».
 */
function lesCaseblokk(tekst: string): { id: string; del?: number } | undefined {
  const [id, ...resten] = tekst.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!id) return undefined;
  const del = resten.map((l) => /^del:\s*(\d+)$/.exec(l)).find(Boolean);
  return del ? { id, del: Number(del[1]) } : { id };
}

/** Deler modulteksten i Markdown, øvelser, quiz, filmer og caser. Filmene får løpenummer (0, 1, …) i rekkefølge. */
export function delOpp(innhold: string): Segment[] {
  const ut: Segment[] = [];
  const re = /```(oppdrag|quiz|snutt|case)[ \t]*\n([\s\S]*?)```/g;
  let sist = 0;
  let film = 0;
  for (const m of innhold.matchAll(re)) {
    if (m.index! > sist) ut.push({ type: "md", tekst: innhold.slice(sist, m.index) });
    if (m[1] === "oppdrag") ut.push({ type: "oppdrag", tekst: m[2].trim() });
    else if (m[1] === "case") {
      const c = lesCaseblokk(m[2]);
      if (c) ut.push({ type: "case", ...c });
    } else if (m[1] === "snutt") {
      const id = m[2].split("\n").map((l) => l.trim()).find(Boolean);
      if (id) ut.push({ type: "snutt", id, indeks: film++ });
    } else {
      try {
        ut.push({ type: "quiz", sporsmal: JSON.parse(m[2]) as Quizsporsmal[] });
      } catch {
        ut.push({ type: "md", tekst: "*(Spørsmålene kunne ikke leses.)*" });
      }
    }
    sist = m.index! + m[0].length;
  }
  if (sist < innhold.length) ut.push({ type: "md", tekst: innhold.slice(sist) });
  return ut;
}

const TALLORD = ["null", "én", "to", "tre", "fire", "fem", "seks", "sju", "åtte", "ni", "ti", "elleve", "tolv"];

/** Hvor mange moduler alle sporene har felles fra start (samme modul på samme plass). */
export function fellesStart(spor: Pick<Kursspor, "moduler">[]): number {
  if (spor.length < 2) return 0;
  let n = 0;
  while (spor.every((s) => s.moduler[n] !== undefined && s.moduler[n] === spor[0].moduler[n])) n++;
  return n;
}

/** Linjen under sporvalgkortene: «Begge retningene starter med de samme sju modulene.» */
export function fellesStartTekst(spor: Pick<Kursspor, "moduler">[]): string | undefined {
  const n = fellesStart(spor);
  if (n < 2 || spor.length !== 2) return undefined;
  return `Begge retningene starter med de samme ${TALLORD[n] ?? n} modulene.`;
}
