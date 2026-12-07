/**
 * Tidsplaner for planlagte oppgaver: validering, neste og forrige kjøring og beskrivelser i klarspråk.
 *
 * Beregningene bruker croner, som håndterer sommertid etter samme regler som Vixie cron:
 * - Et fast klokkeslett som ikke finnes når sommertiden starter (f.eks. 02.30), kjøres rett etter hullet (03.00).
 *   Det gjelder både gjentakende planer og engangsplaner.
 * - Et klokkeslett som finnes to ganger når vintertiden starter, kjøres bare én gang (første gang).
 * Ingen Cron-objekter her får en funksjon, så ingen tidtakere startes.
 */
import { Cron, type CronOptions } from "croner";

export type Tidsplan =
  /** `tidspunkt` er ISO 8601. Uten tidssone (f.eks. "2026-12-03T14:00") leses den i tidsplanens tidssone. */
  | { type: "en-gang"; tidspunkt: string; tidssone?: string }
  /** `klokkeslett` er "TT:MM". `dager`: 1 = mandag … 7 = søndag. */
  | { type: "ukentlig"; klokkeslett: string; dager: number[]; tidssone?: string }
  /** `dag` er 1–31. Måneder uten denne datoen hoppes over. */
  | { type: "manedlig"; dag: number; klokkeslett: string; tidssone?: string }
  /** Vanlig cron-uttrykk med fem felt (minutt, time, dag i måneden, måned, ukedag) eller @daily, @weekly osv. */
  | { type: "cron"; uttrykk: string; tidssone?: string };

const UGYLDIGE_SYSTEMSONER = new Set(["", "UTC", "Etc/UTC", "Etc/Unknown", "Etc/GMT", "GMT", "Universal", "Etc/Universal", "Zulu", "Etc/Zulu"]);

function gyldigTidssone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Tidssonen planene regnes i: LEIV_TIDSSONE hvis satt, ellers systemets.
 * Står systemet på UTC (vanlig i containere og på servere uten oppsett), brukes Europe/Oslo.
 */
export const TIDSSONE: string = (() => {
  const overstyrt = process.env.LEIV_TIDSSONE?.trim();
  if (overstyrt && gyldigTidssone(overstyrt)) return overstyrt;
  let system = "";
  try {
    system = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {}
  return system && !UGYLDIGE_SYSTEMSONER.has(system) && gyldigTidssone(system) ? system : "Europe/Oslo";
})();

/** Planer kan ikke kjøre oftere enn dette (hindrer at et cron-uttrykk som «* * * * *» bruker opp kvoten din). */
export const MINSTE_INTERVALL_MINUTTER = 5;

const UKEDAGER = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];
const UKEDAGER_FLERTALL = ["mandager", "tirsdager", "onsdager", "torsdager", "fredager", "lørdager", "søndager"];
const MANEDER = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

const to = (n: number) => String(n).padStart(2, "0");
const kl = (time: number, minutt: number) => `${to(time)}.${to(minutt)}`;
const storForbokstav = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «a», «a og b», «a, b og c». */
function liste(ord: string[]): string {
  if (ord.length <= 1) return ord.join("");
  return `${ord.slice(0, -1).join(", ")} og ${ord[ord.length - 1]}`;
}

const tz = (t: Tidsplan) => t.tidssone || TIDSSONE;

/* ---------- Lokal tid i en tidssone ---------- */

const formaterere = new Map<string, Intl.DateTimeFormat>();
function formaterer(tidssone: string): Intl.DateTimeFormat {
  let f = formaterere.get(tidssone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tidssone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
      hourCycle: "h23",
    });
    formaterere.set(tidssone, f);
  }
  return f;
}

const UKEDAG_NR: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

interface LokalTid {
  aar: number;
  maned: number; // 1–12
  dag: number;
  time: number;
  minutt: number;
  ukedag: number; // 1 = mandag … 7 = søndag
}

function lokalTid(d: Date, tidssone: string): LokalTid {
  const deler: Record<string, string> = {};
  for (const p of formaterer(tidssone).formatToParts(d)) deler[p.type] = p.value;
  return {
    aar: Number(deler.year),
    maned: Number(deler.month),
    dag: Number(deler.day),
    time: Number(deler.hour) % 24,
    minutt: Number(deler.minute),
    ukedag: UKEDAG_NR[deler.weekday] ?? 1,
  };
}

/** Antall kalenderdager fra `a` til `b` i tidssonen (positivt hvis b er senere). */
function dagerMellom(a: LokalTid, b: LokalTid): number {
  return Math.round((Date.UTC(b.aar, b.maned - 1, b.dag) - Date.UTC(a.aar, a.maned - 1, a.dag)) / 86_400_000);
}

/* ---------- Tolking ---------- */

function lesKlokkeslett(s: unknown): { time: number; minutt: number } | null {
  if (typeof s !== "string") return null;
  const m = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(s.trim());
  return m ? { time: Number(m[1]), minutt: Number(m[2]) } : null;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/i;

type Tidspunkttolkning = { dato: Date } | { feil: string };

function tolkTidspunkt(tidspunkt: unknown, tidssone: string): Tidspunkttolkning {
  const eksempel = "Skriv tidspunktet som dato og klokkeslett, for eksempel 2026-12-03T14:00.";
  if (typeof tidspunkt !== "string" || !tidspunkt.trim()) return { feil: `Tidspunktet mangler. ${eksempel}` };
  const m = ISO.exec(tidspunkt.trim());
  if (!m) return { feil: `Tidspunktet «${tidspunkt}» er ikke gyldig. ${eksempel}` };
  const [aar, maned, dag, time, minutt, sekund] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
  const kalender = new Date(Date.UTC(aar, maned - 1, dag));
  if (maned < 1 || maned > 12 || kalender.getUTCMonth() !== maned - 1 || kalender.getUTCDate() !== dag) {
    return { feil: `Datoen ${dag}. ${MANEDER[maned - 1] ?? `måned ${maned}`} ${aar} finnes ikke.` };
  }
  if (time > 23 || minutt > 59 || sekund > 59) return { feil: `Klokkeslettet i «${tidspunkt}» er ikke gyldig.` };
  if (m[7]) {
    const dato = new Date(tidspunkt.trim().replace(" ", "T"));
    return Number.isNaN(dato.getTime()) ? { feil: `Tidspunktet «${tidspunkt}» er ikke gyldig. ${eksempel}` } : { dato };
  }
  // Lokal tid i tidssonen, med de samme sommertidsreglene som gjentakende planer: Et mønster for akkurat denne
  // datoen og dette klokkeslettet gir 03.00 for 02.30 i hullet om våren, og første 02.30 om høsten.
  try {
    const monster = new Cron(`${sekund} ${minutt} ${time} ${dag} ${maned} *`, { timezone: tidssone, mode: "6-part", fixedTimeRule: "no-wildcard" });
    const somUtc = Date.UTC(aar, maned - 1, dag, time, minutt, sekund);
    const dato = monster.nextRun(new Date(Date.UTC(aar, maned - 1, dag) - 2 * 86_400_000));
    // Samme dag (høyst et døgn unna klokkeslettet lest som UTC), ellers er noe galt med tidssonen.
    if (dato && Math.abs(dato.getTime() - somUtc) <= 86_400_000) return { dato };
  } catch {}
  const lokal = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${to(sekund)}`;
  try {
    const dato = new Cron(lokal, { timezone: tidssone, allowPast: true }).nextRun();
    return dato ? { dato } : { feil: `Tidspunktet «${tidspunkt}» er ikke gyldig.` };
  } catch {
    return { feil: `Tidspunktet «${tidspunkt}» er ikke gyldig. ${eksempel}` };
  }
}

/** Klokkeslettet brukeren skrev i en engangsplan uten tidssone i teksten («02:30»), ellers null. */
function onsketKlokkeslett(t: Tidsplan): { time: number; minutt: number } | null {
  if (t.type !== "en-gang" || typeof t.tidspunkt !== "string") return null;
  const m = ISO.exec(t.tidspunkt.trim());
  return m && !m[7] ? { time: Number(m[4]), minutt: Number(m[5]) } : null;
}

/** Tidspunktet for en engangsplan, eller null hvis det ikke kan leses. */
export function engangstidspunkt(t: Tidsplan): Date | null {
  if (t.type !== "en-gang") return null;
  const r = tolkTidspunkt(t.tidspunkt, tz(t));
  return "dato" in r ? r.dato : null;
}

/** Cron-uttrykket (fem felt) for en gjentakende plan, eller null for engangsplaner og ugyldige planer. */
export function tilCronuttrykk(t: Tidsplan): string | null {
  switch (t.type) {
    case "ukentlig": {
      const k = lesKlokkeslett(t.klokkeslett);
      if (!k || !Array.isArray(t.dager) || !t.dager.length) return null;
      const dager = [...new Set(t.dager)].sort((a, b) => a - b).map((d) => (d === 7 ? 0 : d));
      if (dager.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return null;
      return `${k.minutt} ${k.time} * * ${t.dager.length >= 7 && new Set(t.dager).size === 7 ? "*" : dager.join(",")}`;
    }
    case "manedlig": {
      const k = lesKlokkeslett(t.klokkeslett);
      if (!k || !Number.isInteger(t.dag) || t.dag < 1 || t.dag > 31) return null;
      return `${k.minutt} ${k.time} ${t.dag} * *`;
    }
    case "cron":
      return typeof t.uttrykk === "string" ? t.uttrykk.trim().replace(/\s+/g, " ") : null;
    default:
      return null;
  }
}

/** Croner-valg for en plan. «no-wildcard» gjør at også lister som «0 8,16 * * *» regnes som faste klokkeslett ved sommertid. */
function cronValg(t: Tidsplan): CronOptions {
  return { timezone: tz(t), mode: "5-part", fixedTimeRule: "no-wildcard" };
}

/** Et Cron-objekt uten funksjon (starter ingen tidtaker), eller null. */
function lagCron(t: Tidsplan): Cron | null {
  const uttrykk = tilCronuttrykk(t);
  if (!uttrykk) return null;
  try {
    return new Cron(uttrykk, cronValg(t));
  } catch {
    return null;
  }
}

/**
 * Mønster og valg for en croner-jobb som følger planen: et Date-tidspunkt for engangsplaner, ellers et cron-uttrykk.
 * Null hvis planen ikke kan leses.
 */
export function cronOppsett(t: Tidsplan): { monster: string | Date; valg: CronOptions } | null {
  if (t?.type === "en-gang") {
    const d = engangstidspunkt(t);
    return d ? { monster: d, valg: { timezone: tz(t) } } : null;
  }
  const uttrykk = t ? tilCronuttrykk(t) : null;
  return uttrykk ? { monster: uttrykk, valg: cronValg(t) } : null;
}

/* ---------- Validering ---------- */

const FELTNAVN: Record<string, string> = {
  second: "sekund",
  minute: "minutt (0–59)",
  hour: "time (0–23)",
  day: "dag i måneden (1–31)",
  month: "måned (1–12)",
  dayOfWeek: "ukedag (0–7, der både 0 og 7 er søndag)",
};

function cronfeil(uttrykk: string, e: unknown): string {
  const melding = e instanceof Error ? e.message : String(e);
  if (/@reboot/i.test(uttrykk)) return "«@reboot» støttes ikke. Velg et fast klokkeslett i stedet.";
  const felt = /Invalid value for (\w+)/.exec(melding)?.[1];
  if (felt && FELTNAVN[felt]) return `Cron-uttrykket «${uttrykk}» har en ugyldig verdi for ${FELTNAVN[felt]}.`;
  if (/requires exactly 5 parts|exactly five, six, or seven/.test(melding)) {
    return `Cron-uttrykket «${uttrykk}» må ha fem felt skilt med mellomrom: minutt, time, dag i måneden, måned og ukedag. Eksempel: «30 7 * * 1-5» betyr hverdager kl. 07.30.`;
  }
  return `Cron-uttrykket «${uttrykk}» er ikke gyldig. Eksempel på et gyldig uttrykk: «30 7 * * 1-5» (hverdager kl. 07.30).`;
}

/**
 * Sjekker en tidsplan. Gir en feilmelding på norsk, eller null hvis planen er gyldig.
 * Avviser engangstidspunkt som har passert, ugyldige mønstre, datoer som aldri finnes (f.eks. 31. februar),
 * ugyldige tidssoner og planer som kjører oftere enn hvert 5. minutt.
 */
export function validerTidsplan(t: Tidsplan, naa: Date = new Date()): string | null {
  if (!t || typeof t !== "object") return "Tidsplanen mangler.";
  if (t.tidssone !== undefined && (typeof t.tidssone !== "string" || !t.tidssone.trim() || !gyldigTidssone(t.tidssone))) {
    return `Tidssonen «${String(t.tidssone)}» finnes ikke. Bruk et navn som «Europe/Oslo».`;
  }
  const tidssone = tz(t);
  switch (t.type) {
    case "en-gang": {
      const r = tolkTidspunkt(t.tidspunkt, tidssone);
      if ("feil" in r) return r.feil;
      if (r.dato.getTime() <= naa.getTime()) return "Tidspunktet har allerede passert. Velg et tidspunkt fram i tid.";
      return null;
    }
    case "ukentlig": {
      if (!lesKlokkeslett(t.klokkeslett)) return "Skriv klokkeslettet som TT:MM, for eksempel 07:30.";
      if (!Array.isArray(t.dager) || !t.dager.length) return "Velg minst én ukedag.";
      if (t.dager.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return "Ukedagene må være tall fra 1 (mandag) til 7 (søndag).";
      break;
    }
    case "manedlig": {
      if (!lesKlokkeslett(t.klokkeslett)) return "Skriv klokkeslettet som TT:MM, for eksempel 08:00.";
      if (!Number.isInteger(t.dag) || t.dag < 1 || t.dag > 31) return "Dagen i måneden må være et tall fra 1 til 31.";
      break;
    }
    case "cron": {
      if (typeof t.uttrykk !== "string" || !t.uttrykk.trim()) return "Cron-uttrykket mangler.";
      try {
        new Cron(t.uttrykk.trim().replace(/\s+/g, " "), cronValg(t));
      } catch (e) {
        return cronfeil(t.uttrykk.trim(), e);
      }
      break;
    }
    default:
      return "Ukjent type tidsplan. Velg én gang, ukentlig, månedlig eller cron.";
  }
  const c = lagCron(t);
  if (!c) return "Tidsplanen er ikke gyldig.";
  let neste: Date[];
  try {
    neste = c.nextRuns(12, naa);
  } catch {
    return `Tidssonen «${tidssone}» kan ikke brukes.`;
  }
  if (!neste.length) return "Tidsplanen treffer aldri en dato som finnes (for eksempel 31. februar).";
  for (let i = 1; i < neste.length; i++) {
    if (neste[i].getTime() - neste[i - 1].getTime() < MINSTE_INTERVALL_MINUTTER * 60_000) {
      return `Oppgaven kan ikke kjøre oftere enn hvert ${MINSTE_INTERVALL_MINUTTER}. minutt.`;
    }
  }
  return null;
}

/* ---------- Neste og forrige kjøring ---------- */

/** De neste `antall` kjøringene etter `fra` (ikke medregnet). Tom liste hvis planen er ugyldig eller ferdig. */
export function nesteKjoringer(t: Tidsplan, antall: number, fra: Date = new Date()): Date[] {
  if (antall <= 0) return [];
  if (t?.type === "en-gang") {
    const d = engangstidspunkt(t);
    return d && d.getTime() > fra.getTime() ? [d] : [];
  }
  try {
    return lagCron(t)?.nextRuns(antall, fra) ?? [];
  } catch {
    return [];
  }
}

/** Den siste planlagte kjøringen før `foer` (ikke medregnet), eller null. */
export function forrigeKjoring(t: Tidsplan, foer: Date): Date | null {
  if (t?.type === "en-gang") {
    const d = engangstidspunkt(t);
    return d && d.getTime() < foer.getTime() ? d : null;
  }
  try {
    return lagCron(t)?.previousRuns(1, foer)[0] ?? null;
  } catch {
    return null;
  }
}

/* ---------- Beskrivelser ---------- */

interface Dagfrase {
  /** Starten av en setning med fast klokkeslett: «Hverdager», «Hver mandag og torsdag». */
  setning: string;
  /** Tillegg etter en frekvens: « på hverdager», «» for hver dag. */
  tillegg: string;
}

function dagfrase(dager: number[]): Dagfrase {
  const d = [...new Set(dager)].sort((a, b) => a - b);
  if (d.length === 7) return { setning: "Hver dag", tillegg: "" };
  if (d.join() === "1,2,3,4,5") return { setning: "Hverdager", tillegg: " på hverdager" };
  return {
    setning: `Hver ${liste(d.map((x) => UKEDAGER[x - 1]))}`,
    tillegg: ` på ${liste(d.map((x) => UKEDAGER_FLERTALL[x - 1]))}`,
  };
}

/** Tall, lister og intervaller («1», «1,4», «1-5», «1-3,5») uten trinn. Null hvis feltet har * eller trinn. */
function tallfelt(felt: string, min: number, maks: number): number[] | null {
  const ut = new Set<number>();
  for (const del of felt.split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(del);
    if (!m) return null;
    const fra = Number(m[1]);
    const til = m[2] !== undefined ? Number(m[2]) : fra;
    if (fra < min || til > maks || fra > til) return null;
    for (let i = fra; i <= til; i++) ut.add(i);
  }
  return [...ut].sort((a, b) => a - b);
}

const trinn = (felt: string): number | null => {
  const m = /^(?:\*|0)\/(\d+)$/.exec(felt);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
};
const sammenhengende = (tall: number[]) => tall.length > 1 && tall.every((x, i) => i === 0 || x === tall[i - 1] + 1);

const KALLENAVN: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};
const DAGNAVN: Record<string, string> = { sun: "0", mon: "1", tue: "2", wed: "3", thu: "4", fri: "5", sat: "6" };
const MANEDNAVN: Record<string, string> = {
  jan: "1", feb: "2", mar: "3", apr: "4", may: "5", jun: "6", jul: "7", aug: "8", sep: "9", oct: "10", nov: "11", dec: "12",
};

/** Lesbar tekst for vanlige cron-uttrykk, eller null hvis uttrykket er for sammensatt. */
function beskrivCron(uttrykk: string): string | null {
  let u = uttrykk.trim().toLowerCase().replace(/\s+/g, " ");
  u = KALLENAVN[u] ?? u;
  const felt = u.split(" ");
  if (felt.length !== 5) return null;
  const [mi, ti, mn] = [felt[0], felt[1], felt[3]];
  const dm = felt[2] === "?" ? "*" : felt[2];
  const uk = (felt[4] === "?" ? "*" : felt[4]).replace(/[a-z]{3}/g, (n) => DAGNAVN[n] ?? n);
  const mnd = mn.replace(/[a-z]{3}/g, (n) => MANEDNAVN[n] ?? n);

  // Dagdelen
  let dag: Dagfrase;
  if (dm === "*" && mnd === "*") {
    if (uk === "*") dag = { setning: "Hver dag", tillegg: "" };
    else {
      const dager = tallfelt(uk, 0, 7);
      if (!dager) return null;
      dag = dagfrase(dager.map((d) => (d === 0 ? 7 : d)));
    }
  } else if (uk === "*" && mnd === "*") {
    if (dm === "l") dag = { setning: "Siste dag i måneden", tillegg: ", siste dag i måneden" };
    else {
      const datoer = tallfelt(dm, 1, 31);
      if (!datoer || datoer.length > 4) return null;
      const d = liste(datoer.map((x) => `${x}.`));
      dag = { setning: `Den ${d} hver måned`, tillegg: `, den ${d} hver måned` };
    }
  } else if (uk === "*" && /^\d+$/.test(dm) && /^\d+$/.test(mnd)) {
    const m = MANEDER[Number(mnd) - 1];
    if (!m || Number(dm) < 1 || Number(dm) > 31) return null;
    dag = { setning: `Hvert år den ${Number(dm)}. ${m}`, tillegg: `, den ${Number(dm)}. ${m} hvert år` };
  } else return null;

  // Klokkeslett eller frekvens
  const minutter = tallfelt(mi, 0, 59);
  const timer = tallfelt(ti, 0, 23);
  const minuttTrinn = trinn(mi);
  const timeTrinn = trinn(ti);
  let frekvens: string;
  if (minutter && timer) {
    const tider = timer.flatMap((h) => minutter.map((m) => kl(h, m)));
    if (tider.length <= 6) return `${dag.setning} kl. ${liste(tider)}`;
    if (minutter.length !== 1 || !sammenhengende(timer)) return null;
    const m = minutter[0];
    frekvens = `${m === 0 ? "hver hele time" : "hver time"} fra kl. ${kl(timer[0], m)} til ${kl(timer[timer.length - 1], m)}`;
  } else if (minutter?.length === 1 && ti === "*") {
    frekvens = minutter[0] === 0 ? "hver hele time" : `hver time, ${minutter[0]} minutter over`;
  } else if (minutter?.length === 1 && timeTrinn) {
    const hver = timeTrinn === 1 ? "hver time" : timeTrinn === 2 ? "annenhver time" : `hver ${timeTrinn}. time`;
    frekvens = minutter[0] === 0 ? hver : `${hver}, ${minutter[0]} minutter over`;
  } else if ((mi === "*" || minuttTrinn) && (ti === "*" || (timer && sammenhengende(timer)) || timer?.length === 1)) {
    const n = mi === "*" ? 1 : (minuttTrinn as number);
    frekvens = n === 1 ? "hvert minutt" : `hvert ${n}. minutt`;
    if (timer) {
      const siste = Math.floor(59 / n) * n;
      frekvens += ` fra kl. ${kl(timer[0], 0)} til ${kl(timer[timer.length - 1], siste)}`;
    }
  } else return null;
  return storForbokstav(`${frekvens}${dag.tillegg}`);
}

/** Dato med ukedag: «torsdag 3. desember 2026». */
function datotekst(l: LokalTid, medUkedag: boolean, medAar: boolean): string {
  return `${medUkedag ? `${UKEDAGER[l.ukedag - 1]} ` : ""}${l.dag}. ${MANEDER[l.maned - 1]}${medAar ? ` ${l.aar}` : ""}`;
}

/**
 * Tidsplanen i klarspråk, f.eks. «Hverdager kl. 07.30», «Hver mandag og torsdag kl. 09.00»,
 * «Den 1. hver måned kl. 08.00» eller «Én gang, torsdag 3. desember 2026 kl. 14.00».
 */
export function beskrivTidsplan(t: Tidsplan): string {
  switch (t?.type) {
    case "en-gang": {
      const d = engangstidspunkt(t);
      if (!d) return `Én gang (ugyldig tidspunkt: ${String(t.tidspunkt)})`;
      const l = lokalTid(d, tz(t));
      const onsket = onsketKlokkeslett(t);
      // Klokkeslettet finnes ikke denne dagen (sommertiden starter), og kjøringen er flyttet til etter hullet.
      const flyttet =
        onsket && (onsket.time !== l.time || onsket.minutt !== l.minutt)
          ? ` (kl. ${kl(onsket.time, onsket.minutt)} finnes ikke denne dagen fordi sommertiden starter)`
          : "";
      return `Én gang, ${datotekst(l, true, true)} kl. ${kl(l.time, l.minutt)}${flyttet}`;
    }
    case "ukentlig": {
      const k = lesKlokkeslett(t.klokkeslett);
      const dager = Array.isArray(t.dager) ? t.dager.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7) : [];
      if (!k || !dager.length) return "Ukentlig (ufullstendig tidsplan)";
      return `${dagfrase(dager).setning} kl. ${kl(k.time, k.minutt)}`;
    }
    case "manedlig": {
      const k = lesKlokkeslett(t.klokkeslett);
      if (!k || !Number.isInteger(t.dag)) return "Månedlig (ufullstendig tidsplan)";
      const merknad = t.dag > 28 ? " (måneder med færre dager hoppes over)" : "";
      return `Den ${t.dag}. hver måned kl. ${kl(k.time, k.minutt)}${merknad}`;
    }
    case "cron": {
      const uttrykk = String(t.uttrykk ?? "").trim();
      return beskrivCron(uttrykk) ?? `Egendefinert: ${uttrykk}`;
    }
    default:
      return "Ukjent tidsplan";
  }
}

/**
 * Et tidspunkt i klarspråk sett fra `naa`: «i dag kl. 14.00», «i morgen kl. 07.30», «i går kl. 18.00»,
 * «fredag 4. desember kl. 07.30» (samme år) eller «4. desember 2027 kl. 07.30» (et annet år).
 */
export function formaterTidspunkt(d: Date, naa: Date = new Date(), tidssone: string = TIDSSONE): string {
  const l = lokalTid(d, tidssone);
  const n = lokalTid(naa, tidssone);
  const klokke = `kl. ${kl(l.time, l.minutt)}`;
  const dager = dagerMellom(n, l);
  if (dager === 0) return `i dag ${klokke}`;
  if (dager === 1) return `i morgen ${klokke}`;
  if (dager === -1) return `i går ${klokke}`;
  return l.aar === n.aar ? `${datotekst(l, true, false)} ${klokke}` : `${datotekst(l, false, true)} ${klokke}`;
}

/** Alt grensesnittet trenger for å forhåndsvise en tidsplan. */
export interface Forhandsvisning {
  gyldig: boolean;
  feil?: string;
  beskrivelse: string;
  tidssone: string;
  neste: { tidspunkt: string; tekst: string }[];
}

export function forhandsvisTidsplan(t: Tidsplan, antall = 5, naa: Date = new Date()): Forhandsvisning {
  const feil = validerTidsplan(t, naa);
  const tidssone = (t && typeof t === "object" && t.tidssone) || TIDSSONE;
  if (feil) return { gyldig: false, feil, beskrivelse: t && typeof t === "object" ? beskrivTidsplan(t) : "", tidssone, neste: [] };
  return {
    gyldig: true,
    beskrivelse: beskrivTidsplan(t),
    tidssone,
    neste: nesteKjoringer(t, antall, naa).map((d) => ({ tidspunkt: d.toISOString(), tekst: formaterTidspunkt(d, naa, tidssone) })),
  };
}
