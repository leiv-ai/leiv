import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { stier, lesJson, skrivJson, sikreMappe } from "./stier.js";
import type { Melding, Turfeilkode } from "./agent/typer.js";
import type { Tilgang } from "./konfig.js";
import type { Styrke } from "./styrke.js";
import { fjernOktFraMinner, type Minneutdrag } from "./minne.js";

export interface Okt {
  id: string;
  tittel: string;
  opprettet: string;
  oppdatert: string;
  modellId?: string;
  /**
   * Styrken brukeren har valgt i samtalen. Mangler: modellens standard. Står også når
   * brukeren bytter til en modell uten styrke, og klippes til nivåene modellen har når turen starter.
   */
  styrke?: Styrke;
  /** Ultracode (Claude Code) eller Ultra (Codex) er slått på i samtalen. Slås av når brukeren bytter modell. */
  ultra?: boolean;
  arbeidsmappe: string;
  tilgang: Tilgang;
  meldinger: Melding[];
  /**
   * Økt-id hos eksterne agenter: én for Claude Code (nøkkelen «claude-code», uansett modell) og én per Codex-modell (se
   * `agentnokkel` i src/agent/modellbytte.ts). Eldre samtaler har Claude Code-økten under modellens id.
   */
  eksterne: Record<string, string>;
  /** De eksterne øktene ble opprettet med Leivs avgrensede prosjektinstrukser. */
  avgrensetAgentokt?: true;
  /**
   * Alle øktid-er samtalen har hatt hos Claude Code og Codex, også de som er byttet ut (ny arbeidsmappe, ny økt). Når
   * samtalen slettes, slettes de lagrede øktene hos agentene også (se src/agenter/transkripsjoner.ts).
   */
  eksterneAlle?: string[];
  /** Fingeravtrykk av instruksene den eksterne agenten sist fikk, med samme nøkkel (så endrede instrukser sendes på nytt). */
  eksterneInstruks?: Record<string, string>;
  /**
   * Tiden til den siste meldingen i samtalen etter agentens forrige tur, med samme nøkkel. Meldingene etter den har agenten
   * ikke sett, og de sendes som et samtalereferat i neste melding (modellbytte).
   */
  eksterneSett?: Record<string, string>;
  /**
   * Satt når brukeren byttet fra en lokal modell til en skymodell uten å sende samtalen så langt («Bytt uten samtalen»,
   * eller uten å svare ja). Skymodeller får aldri meldinger til og med denne tiden. Lokale modeller får alt.
   */
  lokalTil?: string;
  /**
   * Filversjoner brukeren har tillatt sendt til en skymodell selv om de ser ut til å inneholde fødselsnummer eller
   * D-nummer («<mottaker>|<fil og versjon>», se src/agent/personvern.ts). En ny versjon av fila spør på nytt.
   */
  personvernTillatt?: string[];
  /** Verktøy brukeren har sagt «alltid tillat» til i denne økten. */
  alltidTillatt: string[];
  /** Verktøygrupper brukeren har slått av i denne samtalen (se VERKTOYGRUPPER). */
  avslatteVerktoy?: string[];
  /** Prosjektet samtalen hører til (se prosjekter.ts). */
  prosjektId?: string;
  /**
   * Arbeidsmapper økten har hatt før, nyeste først, høyst 5. Eldre svar kan peke på filer der, så filvisningen godtar dem
   * som røtter. `PATCH /api/okter/:id` med ny `arbeidsmappe` legger den gamle først.
   */
  tidligereMapper?: string[];
  /** Satt når økten er laget av en planlagt oppgave (ingen bruker var til stede). */
  planlagt?: Oktplanlegging;
  /** Casen i Lær samtalen hører til. Settes når samtalen lages, og kan ikke endres. */
  kurscase?: { id: string; del?: number };
  /**
   * Feilen fra siste tur, når den mislyktes. Grensesnittet viser den med «Prøv igjen» når samtalen åpnes igjen.
   * Fjernes når neste tur starter.
   */
  feil?: Oktfeil;
  /**
   * «Om meg» og minnene modellen får i denne samtalen (src/minne.ts, `lagUtdrag`). Fast gjennom samtalen: det agenten
   * husker underveis, kommer med i neste samtale, og brukerens endringer gjelder fra neste melding.
   */
  minneutdrag?: Minneutdrag;
  /** Merknader om minner brukeren har endret, slettet eller angret. Blir kontekst i neste melding og tømmes da. */
  minnemerknader?: string[];
  /** Minner agenten har husket i samtalen (`glem` godtar dem i tillegg til dem i utdraget). */
  minneHusket?: string[];
}

/** En lagret feil fra en tur (samme felt som hendelsen `feil`, se `feilhendelse` i src/agent/typer.ts). */
export interface Oktfeil {
  melding: string;
  kode?: Turfeilkode;
  agent?: "claude-code" | "codex";
  tilbyder?: string;
  /** Modellen turen brukte. */
  modellId?: string;
  tid: string;
}

export interface Oktplanlegging {
  oppgaveId: string;
  kjoringId: string;
  /** Hva agenten fikk gjøre uten godkjenning: «les», «skriv» eller «full». */
  tillatelser: "les" | "skriv" | "full";
}

export type Oktsammendrag = Pick<Okt, "id" | "tittel" | "opprettet" | "oppdatert" | "modellId" | "arbeidsmappe" | "prosjektId" | "planlagt" | "kurscase">;

const fil = (id: string) => path.join(stier.okter, `${id.replace(/[^a-z0-9-]/gi, "")}.json`);

export function nyOkt(valg: {
  arbeidsmappe: string;
  tilgang: Tilgang;
  modellId?: string;
  tittel?: string;
  avslatteVerktoy?: string[];
  prosjektId?: string;
  planlagt?: Oktplanlegging;
  kurscase?: { id: string; del?: number };
  styrke?: Styrke;
  ultra?: boolean;
}): Okt {
  const naa = new Date().toISOString();
  const okt: Okt = {
    id: crypto.randomUUID(),
    tittel: valg.tittel || "Ny samtale",
    opprettet: naa,
    oppdatert: naa,
    modellId: valg.modellId,
    ...(valg.styrke ? { styrke: valg.styrke } : {}),
    ...(valg.ultra ? { ultra: true } : {}),
    arbeidsmappe: valg.arbeidsmappe,
    tilgang: valg.tilgang,
    meldinger: [],
    eksterne: {},
    avgrensetAgentokt: true,
    alltidTillatt: [],
    avslatteVerktoy: valg.avslatteVerktoy ?? [],
    ...(valg.prosjektId ? { prosjektId: valg.prosjektId } : {}),
    ...(valg.planlagt ? { planlagt: valg.planlagt } : {}),
    ...(valg.kurscase ? { kurscase: valg.kurscase } : {}),
  };
  lagreOkt(okt);
  return okt;
}

/**
 * Bytter arbeidsmappen i økten. Den gamle mappen legges først i `tidligereMapper` (uten duplikater, høyst 5), så filene
 * eldre svar viser til, fortsatt kan vises. «Tillat alltid» for kommandoer (`kommando:<kommando>` og `KJORNOKKEL`) gjaldt
 * den gamle mappen, og glemmes. Valgene for filverktøy er bundet til mappen fra før.
 */
export function byttArbeidsmappe(okt: Okt, ny: string): void {
  const gammel = okt.arbeidsmappe;
  if (gammel === ny) return;
  okt.alltidTillatt = (okt.alltidTillatt ?? []).filter((n) => !n.startsWith("kommando:") && !n.startsWith(KJORNOKKEL));
  const like = (a: string, b: string) => path.resolve(a) === path.resolve(b);
  okt.tidligereMapper = [gammel, ...(okt.tidligereMapper ?? [])]
    .filter((m, i, alle) => typeof m === "string" && m && !like(m, ny) && alle.findIndex((x) => like(x, m)) === i)
    .slice(0, 5);
  okt.arbeidsmappe = ny;
}

/**
 * Versjonen av regelen for «Tillat alltid» for kommandoer. Den står etter et NUL-tegn i den lagrede nøkkelen
 * (`kommando:<kommando>\0lese2:<arbeidsmappe>`, se `lagringsnokkel` i src/agent/verktoy.ts). Valg lagret med en eldre
 * regel gjelder ikke lenger, og fjernes når økten leses (`hentOkt`). Med `lese2:` gjelder valget bare Leivs eget
 * kommandoverktøy, så valg fra Claude Codes `Bash` med en eldre regel står ikke lenger som tillatelser.
 */
export const KOMMANDONOKKEL_VERSJON = "lese2:";

/**
 * Prefikset for «Tillat alltid» for andre kommandoer i Leivs kommandoverktøy, de som kan kjøre programmer og skript
 * (`kjor1:<kommando>\0<arbeidsmappe>`, se `lagringsnokkel` i src/agent/verktoy.ts). Kommandoen står nøyaktig slik den
 * ble godkjent. Versjonen av regelen står i prefikset. Serveren lagrer bare slike valg når brukeren har bekreftet
 * advarselen i grensesnittet (`bekreftetRisiko` i svaret, se src/server.ts).
 */
export const KJORNOKKEL = "kjor1:";

/** true for et lagret kommandovalg fra en eldre regel (uten `KOMMANDONOKKEL_VERSJON`). Det gjelder ikke lenger. */
function utgattKommandovalg(n: unknown): boolean {
  return typeof n === "string" && n.startsWith("kommando:") && !n.includes(`\u0000${KOMMANDONOKKEL_VERSJON}`);
}

export function hentOkt(id: string): Okt | undefined {
  const o = lesJson<Okt | null>(fil(id), null);
  // Eldre kommandovalg gjelder ikke lenger, og skal heller ikke stå som tillatelser i Kontekst-panelet.
  if (o && Array.isArray(o.alltidTillatt) && o.alltidTillatt.some(utgattKommandovalg)) o.alltidTillatt = o.alltidTillatt.filter((n) => !utgattKommandovalg(n));
  if (o && !o.avgrensetAgentokt) {
    // Ved neste melding bygges konteksten fra den synlige samtalen. Behold gamle id-er for sletting hos leverandøren.
    o.eksterneAlle = [...new Set([...(o.eksterneAlle ?? []), ...Object.values(o.eksterne ?? {})])];
    o.eksterne = {};
    delete o.eksterneInstruks;
    delete o.eksterneSett;
    o.avgrensetAgentokt = true;
  }
  return o ?? undefined;
}

/**
 * Samtaler som er slettet mens Leiv kjører. En agenttur som fortsatt holder på (den avbrytes, men lagrer for eksempel
 * verktøyresultatet eller svaret fra Claude Code når den stopper), skal ikke skrive dem tilbake: de kan inneholde e-post og
 * andre opplysninger brukeren ville fjerne.
 */
const slettede = new Set<string>();

/** Lagrer økten med modus 0600: den kan inneholde e-post, kalenderavtaler og nettsider agenten har lest. Slettede økter lagres ikke. */
export function lagreOkt(o: Okt): void {
  if (slettede.has(o.id)) return;
  o.oppdatert = new Date().toISOString();
  const alle = new Set([...(o.eksterneAlle ?? []), ...Object.values(o.eksterne ?? {})].filter((v) => typeof v === "string" && v));
  if (alle.size) o.eksterneAlle = [...alle];
  skrivJson(fil(o.id), o, true);
}

export function slettOkt(id: string): void {
  slettede.add(id);
  fs.rmSync(fil(id), { force: true });
  // Minnene fra samtalen blir stående (de er brukerens), men peker ikke lenger på den. Tittelen står som kilde.
  try {
    fjernOktFraMinner(id);
  } catch {}
}

export function listOkter(): Oktsammendrag[] {
  sikreMappe(stier.okter);
  return fs
    .readdirSync(stier.okter)
    .filter((f) => f.endsWith(".json"))
    .map((f) => lesJson<Okt | null>(path.join(stier.okter, f), null))
    .filter((o): o is Okt => o !== null)
    .map(({ id, tittel, opprettet, oppdatert, modellId, arbeidsmappe, prosjektId, planlagt, kurscase }) => ({
      id,
      tittel,
      opprettet,
      oppdatert,
      modellId,
      arbeidsmappe,
      prosjektId,
      ...(planlagt ? { planlagt } : {}),
      ...(kurscase ? { kurscase } : {}),
    }))
    .sort((a, b) => b.oppdatert.localeCompare(a.oppdatert));
}

/**
 * Lager en kort tittel fra første melding. Filer brukeren nevnte med @ og ferdigheten valgt med /, er brikker og står ikke
 * i teksten, så det første vedlegget legges til («Lag referat fra» blir «Lag referat fra notater-avdelingsmøte.txt»).
 * Er teksten tom, brukes filnavnet eller ferdigheten.
 */
export function lagTittel(tekst: string, valg: { vedlegg?: string[]; ferdighet?: string } = {}): string {
  const fil = valg.vedlegg?.[0] ? path.basename(valg.vedlegg[0].replace(/[\\/]+$/, "")) : "";
  const tekstdel = tekst.replace(/\s+/g, " ").trim();
  const ren = fil && !tekstdel.includes(fil) ? `${tekstdel} ${fil}`.trim() : tekstdel;
  const tittel = ren || valg.ferdighet?.trim() || "";
  return tittel.length > 60 ? `${tittel.slice(0, 57).replace(/\s\S*$/, "")} …` : tittel || "Ny samtale";
}
