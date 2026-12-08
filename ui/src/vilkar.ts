/*
 * Brukervilkårene i grensesnittet: tekstene og den rene logikken for vilkårssiden (sider/Vilkar.tsx), og hendelsen som
 * viser siden når serveren avviser et kall fordi vilkårene ikke er godtatt. Serverdelen ligger i src/vilkar.ts.
 * Ligger utenfor Vilkar.tsx, så testene kan lese den uten å laste komponentene.
 */
import type { Status } from "./api";

/** Feilkoden i 403-svaret når vilkårene ikke er godtatt (VILKAR_KODE i src/vilkar.ts). */
export const VILKAR_KODE = "vilkar";
/** Feilkoden i 409-svaret fra POST /api/vilkar når versjonen siden viste, ikke gjelder lenger. */
export const VILKAR_VERSJONSKODE = "vilkar-versjon";
/** Sendes på window når et kall er avvist med VILKAR_KODE. App henter da status på nytt og viser vilkårssiden. */
export const VILKAR_HENDELSE = "leiv:vilkar";

export const VILKARTEKSTER = {
  tittel: "Brukervilkår for Leiv",
  /** Øverst for brukere som har godtatt en eldre versjon (oppsettet er fullført). */
  endret: "Vilkårene er nye eller endret. Les dem og godta dem for å fortsette.",
  /** Navnet på området med teksten, for skjermlesere. */
  tekstomrade: "Vilkårene",
  avkrysning: "Jeg har lest vilkårene, godtar dem og er 18 år eller eldre.",
  godta: "Godta og fortsett",
  /** Under knappen: det brukeren kan gjøre i stedet. */
  utenGodkjenning: "Leiv kan ikke brukes uten at du godtar vilkårene.",
  henter: "Henter vilkårene …",
  hentFeil: "Fikk ikke hentet vilkårene.",
  provIgjen: "Prøv igjen",
  /** Når vilkårene ble endret mens siden var åpen (409). Samme tekst som serveren svarer med. */
  nyVersjon: "Vilkårene er endret. Les dem på nytt.",
  /** Raden i Innstillinger › Om Leiv. */
  rad: "Brukervilkår",
  les: "Les vilkårene",
  lukk: "Lukk",
} as const;

/** «Godtatt 5. desember 2026.» i Innstillinger. Uten gyldig dato: ingenting. */
export function godtattTekst(iso: string | undefined): string {
  const dato = datotekst(iso);
  return dato ? `Godtatt ${dato}.` : "";
}

/** «5. desember 2026». Tom tekst når datoen mangler eller ikke kan leses. */
export function datotekst(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * Om vilkårene er godtatt etter status. Mangler feltet (en server uten vilkår), er det ingenting å godta. Uten status:
 * ikke ennå, så App ikke henter samtaler og prosjekter før svaret er kommet.
 */
export function vilkarGodtatt(s: Pick<Status, "vilkar"> | null | undefined): boolean {
  return !!s && s.vilkar?.godtatt !== false;
}

/** «Godta og fortsett» er låst til boksen er krysset av, teksten er hentet og ingen lagring pågår. */
export function kanGodta(t: { avkrysset: boolean; versjon: string | undefined; sender: boolean }): boolean {
  return t.avkrysset && !!t.versjon && !t.sender;
}

function kodeI(data: unknown): unknown {
  return data && typeof data === "object" ? (data as Record<string, unknown>).kode : undefined;
}

/** Et svar som betyr at vilkårene må godtas først (403 med VILKAR_KODE). */
export function erVilkarsvar(status: number, data: unknown): boolean {
  return status === 403 && kodeI(data) === VILKAR_KODE;
}

/** En feil fra POST /api/vilkar som betyr at vilkårene er endret siden teksten ble hentet (409 med VILKAR_VERSJONSKODE). */
export function erNyVersjon(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const f = e as { status?: unknown; data?: unknown };
  return f.status === 409 && kodeI(f.data) === VILKAR_VERSJONSKODE;
}

/** Teksten uten overskriften øverst i BRUKERVILKAR.md: siden har den samme overskriften selv. */
export function utenTittel(tekst: string): string {
  return tekst.replace(/^\s*# [^\n]*\n+/, "");
}

/* Mange kall kan avvises samtidig (for eksempel fra en fane som var åpen før vilkårene ble endret): én melding holder. */
const PAUSE_MS = 1000;
let sistMeldt = -Infinity;

/** Melder at serveren krever at vilkårene godtas. App lytter (lyttPaVilkar) og henter status på nytt. */
export function meldVilkar(na = Date.now()): void {
  if (typeof window === "undefined" || na - sistMeldt < PAUSE_MS) return;
  sistMeldt = na;
  window.dispatchEvent(new Event(VILKAR_HENDELSE));
}

/** Lytter på meldVilkar. Gir en funksjon som slutter å lytte. */
export function lyttPaVilkar(f: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(VILKAR_HENDELSE, f);
  return () => window.removeEventListener(VILKAR_HENDELSE, f);
}
