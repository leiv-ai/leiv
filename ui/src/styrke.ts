/*
 * Styrke og Ultracode i grensesnittet (kontrakten for styrke, del A, 3.1 og 3.8). Ren TS uten React, så modellvelgeren,
 * Innstillinger › Modeller, Planlagt og testene bruker samme tekster og regler. Typene og `klippStyrke` er en kopi av
 * src/styrke.ts: det som er markert i modellvelgeren, er det serveren sender.
 */

export type Styrke = "av" | "pa" | "lav" | "middels" | "hoy" | "ekstra-hoy" | "maks";
export const STYRKER: readonly Styrke[] = ["av", "pa", "lav", "middels", "hoy", "ekstra-hoy", "maks"];
export const erStyrke = (v: unknown): v is Styrke => typeof v === "string" && (STYRKER as readonly string[]).includes(v);

export type Ultra = "ultracode" | "ultra";

export interface Styrkeinfo {
  /** Nivåene modellen har, fra lavest. */
  nivaer: Styrke[];
  /** Standarden når brukeren ikke har valgt. Mangler: tjenesten bestemmer. */
  standard?: Styrke;
  /** Ultracode (Claude Code) eller Ultra (Codex). */
  ultra?: Ultra;
}

/* ---------- Tekstene ---------- */

export const STYRKE_TITTEL = "Styrke";

export const STYRKENAVN: Record<Styrke, string> = {
  av: "Av",
  pa: "På",
  lav: "Lav",
  middels: "Middels",
  hoy: "Høy",
  "ekstra-hoy": "Ekstra høy",
  maks: "Maks",
};

/** Verktøytipset på hvert nivå. */
export const STYRKEHINT: Record<Styrke, string> = {
  av: "Ingen tenking. Raskest.",
  pa: "Tenker før den svarer.",
  lav: "Raskt svar. Til enkle oppgaver du ser over selv.",
  middels: "Til det meste.",
  hoy: "Når tall, kilder og detaljer må stemme.",
  "ekstra-hoy": "Til lange og krevende oppgaver.",
  maks: "Til de vanskeligste oppgavene. Kan tenke for mye.",
};
export const STANDARD_HINT = "Standard for denne modellen.";
export const UTEN_STANDARD_HINT = "Klikk igjen for å la tjenesten bestemme.";

/** ⓘ ved «Styrke». */
export const STYRKE_INFO =
  "Hvor mye modellen tenker før den svarer. Høyere styrke gir grundigere svar på krevende oppgaver, men tar lengre tid og bruker mer. Les mer i Lær, i modulen Modeller og styrke.";

/** Produktnavn, ikke oversatt: «Ultracode» i Claude Code, «Ultra» i Codex. */
export const ULTRANAVN: Record<Ultra, string> = { ultracode: "Ultracode", ultra: "Ultra" };
/** Linjen under bryteren. */
export const ULTRATEKST = "Flere agenter deler opp og kontrollerer arbeidet. Tar lengre tid og bruker mer.";
/** `title` på bryteren. */
export const ULTRATITTEL: Record<Ultra, string> = {
  ultracode: "Claude Code deler store oppgaver på flere agenter som kontrollerer hverandre. På Claude Pro må dynamiske arbeidsflyter være slått på i Claude Code.",
  ultra: "Codex bruker høyeste styrke og kan dele arbeidet på flere agenter. Finnes bare for noen kontoer og modeller.",
};
/** `title` på nivåene når Ultra er på i Codex (segmentet er låst på «Maks»). */
export const ULTRA_LAST = "Ultra bruker alltid høyeste styrke.";

/* ---------- Reglene ---------- */

const TRINN: Styrke[] = ["lav", "middels", "hoy", "ekstra-hoy", "maks"];

/** Samme regel som serveren (src/styrke.ts): nivået modellen har, ellers nærmeste lavere. */
export function klippStyrke(onsket: Styrke | undefined, i: Styrkeinfo): Styrke | undefined {
  if (!onsket || !i.nivaer.length) return undefined;
  if (i.nivaer.includes(onsket)) return onsket;
  const avPa = i.nivaer.every((n) => n === "av" || n === "pa");
  if (avPa) return onsket === "av" ? i.nivaer[0] : i.nivaer.includes("pa") ? "pa" : i.nivaer[0];
  if (onsket === "av") return i.nivaer[0];
  // «På» (fra en modell som bare har av og på) sier ikke noe om trinn: modellens standard gjelder (`gjeldendeStyrke`).
  if (onsket === "pa") return undefined;
  const trinn = i.nivaer.filter((n) => TRINN.includes(n));
  const lavere = trinn.filter((n) => TRINN.indexOf(n) < TRINN.indexOf(onsket));
  return lavere[lavere.length - 1] ?? trinn[0] ?? i.nivaer[0];
}

/** Standarden for modellen: valget i Innstillinger › Modeller, ellers katalogens standard. */
export function standardStyrke(modell: Styrke | undefined, info: Styrkeinfo): Styrke | undefined {
  return klippStyrke(modell, info) ?? info.standard;
}

/**
 * Nivået som gjelder (det som er markert og sendes): samtalens valg, ellers modellens standard, klippet til nivåene
 * modellen har. Undefined: Leiv vet ikke standarden, og brukeren har ikke valgt.
 */
export function gjeldendeStyrke(okt: Styrke | undefined, modell: Styrke | undefined, info: Styrkeinfo | undefined): Styrke | undefined {
  if (!info || !info.nivaer.length) return undefined;
  return klippStyrke(okt, info) ?? standardStyrke(modell, info);
}

/**
 * Det et klikk på et nivå sender (`styrke` i PATCH /api/okter): `null` når nivået er standarden (samtalen følger
 * standarden igjen), og når det markerte nivået klikkes for en modell uten kjent standard.
 */
export function klikkStyrke(niva: Styrke, v: { okt?: Styrke; modell?: Styrke; info: Styrkeinfo }): Styrke | null {
  const standard = standardStyrke(v.modell, v.info);
  if (standard ? niva === standard : niva === gjeldendeStyrke(v.okt, v.modell, v.info)) return null;
  return niva;
}

/** Verktøytipset på et nivå: hintet, og en linje til for standarden eller for det valgte nivået uten kjent standard. */
export function nivaTittel(niva: Styrke, v: { gjeldende?: Styrke; standard?: Styrke }): string {
  const ekstra = v.standard ? (niva === v.standard ? STANDARD_HINT : "") : niva === v.gjeldende ? UTEN_STANDARD_HINT : "";
  return [STYRKEHINT[niva], ekstra].filter(Boolean).join("\n");
}

/** Når Ultra er på i Codex, gjelder alltid høyeste nivå («Maks»). Ultracode (Claude) låser ikke styrken. */
export function visStyrke(gjeldende: Styrke | undefined, info: Styrkeinfo | undefined, ultraPa: boolean): Styrke | undefined {
  if (info?.ultra === "ultra" && ultraPa) return info.nivaer[info.nivaer.length - 1];
  return gjeldende;
}

/** Teksten etter modellnavnet på knappen i skrivefeltet: «Høy», eller «Ultracode»/«Ultra» når bryteren er på. */
export function knappTillegg(v: { styrke?: Styrke; ultra?: Ultra; ultraPa?: boolean }): string {
  if (v.ultra && v.ultraPa) return ULTRANAVN[v.ultra];
  return v.styrke ? STYRKENAVN[v.styrke] : "";
}

/** Leddene i aria-label på knappen: «, styrke høy, Ultracode på» (bare de som gjelder). */
export function ariaTillegg(v: { styrke?: Styrke; ultra?: Ultra; ultraPa?: boolean }): string {
  return `${v.styrke ? `, styrke ${STYRKENAVN[v.styrke].toLocaleLowerCase("nb")}` : ""}${v.ultra && v.ultraPa ? `, ${ULTRANAVN[v.ultra]} på` : ""}`;
}

/** Systemlinjen og linjen i Kontekst: «Styrke: Høy». Uten kjent nivå: «Styrke: Standard». */
export function styrkeLinje(s: Styrke | undefined): string {
  return `Styrke: ${s ? STYRKENAVN[s] : "Standard"}`;
}

/** «Ultracode på», «Ultracode av», «Ultra på», «Ultra av». */
export function ultraLinje(kind: Ultra, pa: boolean): string {
  return `${ULTRANAVN[kind]} ${pa ? "på" : "av"}`;
}

/** Linjen under modellnavnet i Kontekst: «Styrke: Høy» eller «Styrke: Høy · Ultracode på». Tom uten styrke. */
export function kontekstLinje(v: { styrke?: Styrke; ultra?: Ultra; ultraPa?: boolean }): string {
  if (!v.styrke) return v.ultra && v.ultraPa ? ultraLinje(v.ultra, true) : "";
  return `${styrkeLinje(v.styrke)}${v.ultra && v.ultraPa ? ` · ${ultraLinje(v.ultra, true)}` : ""}`;
}

/** Standardvalget i nedtrekkslistene: «Middels (standard)», eller «Standard» når Leiv ikke vet nivået. */
export function standardEtikett(s: Styrke | undefined): string {
  return s ? `${STYRKENAVN[s]} (standard)` : "Standard";
}

/**
 * Valgene i nedtrekkslistene (Innstillinger › Modeller og Planlagt): standarden med verdien "" og de andre nivåene.
 * Vet ikke Leiv standarden, står «Standard» først. `standard` er katalogens standard (eller modellens, i Planlagt).
 */
export function styrkevalg(info: Styrkeinfo, standard: Styrke | undefined = info.standard): { verdi: Styrke | ""; tekst: string }[] {
  const nivaer = info.nivaer.map((n) => (n === standard ? { verdi: "" as const, tekst: standardEtikett(n) } : { verdi: n, tekst: STYRKENAVN[n] }));
  return standard && info.nivaer.includes(standard) ? nivaer : [{ verdi: "", tekst: standardEtikett(undefined) }, ...nivaer];
}
