/**
 * Om en modell i konfig.json kan brukes nå. «Tilkoblet» og «tilgjengelig» bygger på
 * faktisk status, ikke på at modellen står i konfig.json:
 *
 * - Claude Code og Codex: agenten er installert og logget inn (`klar`). Når `abonnement` er av i bygget
 *   (src/bygginnstillinger.ts), kan de aldri brukes, og grunnen sier hva brukeren kan gjøre i stedet.
 * - Ollama og NB Borealis: Ollama svarer, og modellen er lastet ned.
 * - API-modeller: en nøkkel finnes (miljøvariabel, lagret på modellen eller på tilbyderen). Lokale endepunkter uten
 *   nøkkel regnes som tilgjengelige.
 *
 * En modell må virke for å kunne velges som standard. En lokal standard beholdes også når modellen er utilgjengelig.
 */
import { erLoopbackUrl, finnModell, hentNokkel, MODELL_FINNES_IKKE, type Konfig, type Modelloppsett } from "../konfig.js";
import { lokalOllamaUrl, ollamaModeller, OLLAMA_IKKE_LOKAL } from "../ollama.js";
import { CODEX_MANGLER_LESEGRENSE, codexBegrenserLesing } from "../agent/kommandosandkasse.js";
import { erLokalModell } from "../agent/modellbytte.js";
import { beholdModellvalg, modelladresseFeil } from "../modelladresse.js";
import { hentAgentstatus } from "./index.js";
import { abonnementAvFor, abonnementTillatt } from "../bygginnstillinger.js";
import { VILKAR_MELDING, vilkarErGodtatt } from "../vilkar.js";
import type { Agentstatus } from "./typer.js";

export interface Modelltilgang {
  tilgjengelig: boolean;
  /** Norsk forklaring når modellen ikke kan brukes nå. */
  grunn?: string;
  /** Agenten bak et abonnement (for knappen «Installer» eller «Logg inn»). */
  agent?: "claude-code" | "codex";
}

const AGENTGRUNN: Partial<Record<Agentstatus["tilstand"], (navn: string) => string>> = {
  "ma-installeres": (n) => `${n} er ikke installert.`,
  installerer: (n) => `${n} installeres nå.`,
  "ikke-innlogget": (n) => `${n} er ikke logget inn.`,
  "logger-inn": (n) => `${n} er ikke logget inn ennå.`,
  "trenger-tilsyn": (n) => `${n} må rettes i Innstillinger › Kontoer.`,
  ukjent: (n) => `Leiv kunne ikke sjekke ${n}.`,
  sjekker: (n) => `Leiv sjekker ${n}.`,
};

/** Ollama-modellene som er lastet ned, per adresse (bufret i 15 s, så /api/status ikke spør hver gang). */
const ollamabuffer = new Map<string, { tid: number; navn: Promise<Set<string>> }>();
function ollamaNavn(url: string): Promise<Set<string>> {
  const b = ollamabuffer.get(url);
  if (b && Date.now() - b.tid < 15_000) return b.navn;
  const navn = ollamaModeller(url).then((m) => new Set(m.flatMap((x) => [x.name, x.name.replace(/:latest$/, "")])));
  ollamabuffer.set(url, { tid: Date.now(), navn });
  return navn;
}

export async function modelltilgang(m: Modelloppsett, k: Konfig): Promise<Modelltilgang> {
  if (m.type === "claude-code" || m.type === "codex") {
    // Uten `agent`: grensesnittet viser da ingen knapp for å installere eller logge inn.
    if (!abonnementTillatt()) return { tilgjengelig: false, grunn: abonnementAvFor(m) };
    const agent = m.type;
    // Før brukervilkårene er godtatt, startes ikke Claude Code eller Codex, heller ikke for å sjekke dem.
    if (!vilkarErGodtatt()) return { tilgjengelig: false, agent, grunn: VILKAR_MELDING };
    if (agent === "codex" && !codexBegrenserLesing()) return { tilgjengelig: false, grunn: CODEX_MANGLER_LESEGRENSE };
    const s = await hentAgentstatus(agent, { maksAlderMs: 60_000 });
    if (s.tilstand === "klar") return { tilgjengelig: true, agent };
    return { tilgjengelig: false, agent, grunn: (AGENTGRUNN[s.tilstand] ?? ((n: string) => `${n} kan ikke brukes nå.`))(s.navn) };
  }
  if (m.type === "ollama") {
    // Samme regel som samtalen (src/leverandorer/index.ts): bare Ollama på denne maskinen.
    const url = lokalOllamaUrl(m.baseUrl || k.borealis.ollamaUrl);
    if (!url) return { tilgjengelig: false, grunn: OLLAMA_IKKE_LOKAL };
    const navn = await ollamaNavn(url);
    if (!navn.size) return { tilgjengelig: false, grunn: "Ollama kjører ikke." };
    const onsket = m.modell ?? "";
    return navn.has(onsket) || navn.has(onsket.replace(/:latest$/, "")) ? { tilgjengelig: true } : { tilgjengelig: false, grunn: `Modellen ${onsket} er ikke lastet ned i Ollama.` };
  }
  if (m.type === "openai-kompatibel" && erLoopbackUrl(m.baseUrl ?? "")) return { tilgjengelig: true };
  if (m.type === "openai-kompatibel") {
    const grunn = modelladresseFeil(m.baseUrl ?? "");
    if (grunn) return { tilgjengelig: false, grunn };
  }
  return hentNokkel(m) ? { tilgjengelig: true } : { tilgjengelig: false, grunn: `${m.navn} mangler API-nøkkel.` };
}

/** Tilgangen for alle modellene i konfig.json (til GET /api/status). */
export async function alleModelltilganger(k: Konfig): Promise<Record<string, Modelltilgang>> {
  const par = await Promise.all(k.modeller.map(async (m) => [m.id, await modelltilgang(m, k).catch(() => ({ tilgjengelig: false, grunn: "Kunne ikke sjekke." }))] as const));
  return Object.fromEntries(par);
}

/**
 * En tilgjengelig standard for nye samtaler. En lokal eller fjernet standard får ingen reserve.
 */
export async function virkendeStandard(k: Konfig): Promise<string | undefined> {
  const standard = finnModell(k);
  if (k.standardModell && !standard) return undefined;
  const valgt = k.standardModell || beholdModellvalg(standard) ? standard : undefined;
  if (valgt && (await modelltilgang(valgt, k)).tilgjengelig) return valgt.id;
  if (beholdModellvalg(valgt)) return undefined;
  const rang = (m: Modelloppsett) => (m.type === "ollama" && /borealis/i.test(m.modell ?? "") ? 0 : m.type === "ollama" ? 1 : 2);
  const rekkefolge = [...k.modeller].filter((m) => m.id !== valgt?.id).sort((a, b) => rang(a) - rang(b));
  for (const m of rekkefolge) {
    if ((await modelltilgang(m, k).catch(() => ({ tilgjengelig: false }))).tilgjengelig) return m.id;
  }
  return undefined;
}

/**
 * Modellen «Standard» betyr når ingen er til stede for å se hvilken modell som brukes (planlagte oppgaver og `leiv kjor`):
 * standardmodellen slik den er lagret (som «Standard (…)» i grensesnittet). En lokal standard må virke for at oppgaven
 * skal kjøre. En skymodell kan bare erstattes av en lokal modell.
 */
export async function standardUtenTilsyn(k: Konfig): Promise<{ modellId?: string; feil?: string }> {
  const valgt = finnModell(k);
  if (!valgt) return k.standardModell ? { feil: MODELL_FINNES_IKKE } : {};
  const tilgang = await modelltilgang(valgt, k).catch((): Modelltilgang => ({ tilgjengelig: false }));
  if (tilgang.tilgjengelig) return { modellId: valgt.id };
  if (valgt.type === "openai-kompatibel" && modelladresseFeil(valgt.baseUrl ?? "")) return { feil: tilgang.grunn };
  if (erLokalModell(valgt)) {
    const grunn = tilgang.grunn ?? `${valgt.navn} svarer ikke.`;
    return { feil: `${grunn} Oppgaven ble ikke kjørt. Start den lokale modellen, eller velg en annen modell.` };
  }
  const rang = (m: Modelloppsett) => (m.type === "ollama" && /borealis/i.test(m.modell ?? "") ? 0 : 1);
  const lokale = k.modeller.filter((m) => m.id !== valgt.id && erLokalModell(m)).sort((a, b) => rang(a) - rang(b));
  for (const m of lokale) {
    if ((await modelltilgang(m, k).catch(() => ({ tilgjengelig: false }))).tilgjengelig) return { modellId: m.id };
  }
  return { modellId: valgt.id };
}

/** Om modellen kan bli standard nå. Gir en norsk grunn når den ikke kan det. */
export async function kanBliStandard(m: Modelloppsett, k: Konfig): Promise<Modelltilgang> {
  return modelltilgang(m, k).catch(() => ({ tilgjengelig: false, grunn: "Kunne ikke sjekke modellen." }));
}
