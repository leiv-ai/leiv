/* Feil fra språkvasken i grensesnittet. POST /api/sprakvask svarer med
   { feil: <norsk tekst til brukeren>, kode } når vasken ikke kan gjøres. Grensesnittet viser teksten, og «Ollama kjører
   ikke» med [Start Ollama] for koden «ollama-nede». Instruksen til agenten («Skriv selv etter klarspråksreglene …») og
   rå feil som «fetch failed» vises aldri. Ren logikk uten React, så testene kan lese den. */
import { Apifeil, type Vaskeresultat } from "./api";

export type Vaskefeilkode = "ollama-nede" | "ikke-installert" | "lokal-treg" | "feil";

export interface Vaskefeil {
  tekst: string;
  kode: Vaskefeilkode;
}

/** Samme tekster som serveren (VASKEFEIL i src/borealis.ts). */
export const VASKETEKST = {
  "ollama-nede": "Ollama kjører ikke. Start Ollama og prøv igjen.",
  "ikke-installert": "NB Borealis er ikke lastet ned. Last den ned under Innstillinger.",
  feil: "Språkvasken feilet. Prøv igjen.",
  uvasket: "Teksten ble ikke vasket.",
  ingenKontakt: "Fikk ikke kontakt med Leiv. Sjekk at Leiv kjører, og prøv igjen.",
} as const;

const KODER: readonly Vaskefeilkode[] = ["ollama-nede", "ikke-installert", "lokal-treg", "feil"];

/** Instruksen til agenten fra verktøyet sprakvask. Den er skrevet for agenten, ikke for brukeren. */
const AGENTINSTRUKS = /Skriv selv etter klarspråksreglene|si tydelig fra til brukeren/i;
/** Rå tekniske feil som ikke skal vises. */
const RA_FEIL = /fetch failed|terminated|socket|UND_ERR|ECONN|Failed to fetch|NetworkError|Load failed/i;

/** Teksten og koden for en feil fra POST /api/sprakvask (eller fra fetch når Leiv ikke svarer). */
export function tolkVaskefeil(e: unknown): Vaskefeil {
  if (e instanceof Apifeil) {
    const kode = typeof e.data.kode === "string" && (KODER as string[]).includes(e.data.kode) ? (e.data.kode as Vaskefeilkode) : undefined;
    const tekst = typeof e.data.feil === "string" ? e.data.feil : e.message;
    if (kode && tekst && !AGENTINSTRUKS.test(tekst) && !RA_FEIL.test(tekst)) return { tekst, kode };
    if (kode && kode !== "feil" && kode !== "lokal-treg") return { tekst: VASKETEKST[kode], kode };
    // Eldre server uten kode: gjett ut fra teksten, men vis aldri instruksen til agenten eller en rå feil.
    if (/Ollama/i.test(tekst) && (AGENTINSTRUKS.test(tekst) || /kjører ikke|svarer ikke/i.test(tekst))) return { tekst: VASKETEKST["ollama-nede"], kode: "ollama-nede" };
    if (AGENTINSTRUKS.test(tekst) || RA_FEIL.test(tekst) || !tekst) return { tekst: VASKETEKST.feil, kode: "feil" };
    return { tekst, kode: kode ?? "feil" };
  }
  // fetch selv feilet: Leiv svarer ikke.
  if (e instanceof TypeError) return { tekst: VASKETEKST.ingenKontakt, kode: "feil" };
  const melding = e instanceof Error ? e.message : "";
  return { tekst: melding && !RA_FEIL.test(melding) && !AGENTINSTRUKS.test(melding) ? melding : VASKETEKST.feil, kode: "feil" };
}

/**
 * Et svar der teksten ikke ble vasket (eldre server: 200 med `vasket: false` og instruksen til agenten i `melding`).
 * Gir teksten til brukeren ut fra `kode`, aldri `melding`.
 */
export function uvasket(r: Pick<Vaskeresultat, "vasket" | "kode">): Vaskefeil | null {
  if (r.vasket) return null;
  if (r.kode === "ollama-nede" || r.kode === "ikke-installert") return { tekst: VASKETEKST[r.kode], kode: r.kode };
  return { tekst: VASKETEKST.uvasket, kode: "feil" };
}

/**
 * Borealis returnerte teksten uendret: bare mellomrom, tomme linjer i begge ender og linjeslutt (\r\n)
 * skiller. Språkvask-siden sier da «Ingenting å endre» i stedet for å vise teksten som et resultat.
 */
export function erUendret(original: string, vasket: string): boolean {
  const norm = (t: string) => t.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  return norm(original) === norm(vasket);
}
