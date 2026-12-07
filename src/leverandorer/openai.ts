/**
 * OpenAI-kompatibel klient (Chat Completions). Fungerer med Ollama, LM Studio,
 * vLLM, llama.cpp-server, OpenAI og andre tjenester som følger samme format.
 */
import { harOllamaSkytagg, lokalOllamaModell, OLLAMA_LOKAL_MODELL_UTILGJENGELIG, OLLAMA_MODELL_IKKE_LOKAL } from "../ollama.js";
import { Turfeil, type Blokk, type Melding } from "../agent/typer.js";
import { ukryptertNokkelGrunn } from "../konfig.js";
import { modelladresseFeil } from "../modelladresse.js";
import { vaskHemmeligheter } from "../koblinger/mcp-klient.js";
import type { Modellklient, Modellsvar } from "./typer.js";
import { validerInput } from "../agent/verktoy.js";
import { MANGLENDE_RESULTAT, fraEksternAgent, somTekst } from "./historikk.js";
import { kontrollerLokalTjeneste, sjekkTjenesteeier } from "../lokaltjeneste.js";
import { erNettverksfeil, kontrollerModellsvar, lokalFetch, lokalTjener, nettverksfeil, paMaskinen, skytilbyder, stoppetAvBrukeren, STANDARD_TIDSGRENSE_MS } from "./nettverk.js";
import { gjenkjentOllama, lesOllamastrom, ollamaKropp, ollamaNumCtx, ollamaRot, tilOllama, type Ollamasvar } from "./ollamachat.js";

// Flyttet til nettverk.ts (brukes også av språkvasken i src/ollama.ts). Eksporteres herfra som før.
export { erNettverksfeil, erTidsavbrudd, lokalTjener, nettverkskode, nettverksfeil, skytilbyder } from "./nettverk.js";

type OaMelding =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: OaToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

interface OaToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export function tilOpenAI(system: string, meldinger: Melding[]): OaMelding[] {
  const ut: OaMelding[] = [{ role: "system", content: system }];
  for (const m of meldinger) {
    if (m.rolle === "bruker") {
      const tekst = m.blokker.filter((b) => b.type === "tekst" || b.type === "kontekst").map((b) => (b as { tekst: string }).tekst).join("\n\n");
      for (const b of m.blokker) if (b.type === "verktoyresultat") ut.push({ role: "tool", tool_call_id: b.id, content: b.innhold });
      if (tekst.trim()) ut.push({ role: "user", content: tekst });
    } else if (fraEksternAgent(m)) {
      // Claude Code og Codex: ren tekst (se historikk.ts).
      const tekst = somTekst(m);
      if (tekst) ut.push({ role: "assistant", content: tekst });
    } else {
      const tekst = m.blokker.filter((b) => b.type === "tekst").map((b) => (b as { tekst: string }).tekst).join("");
      const kall = m.blokker
        .filter((b): b is Extract<Blokk, { type: "verktoykall" }> => b.type === "verktoykall")
        .map((b) => ({ id: b.id, type: "function" as const, function: { name: b.navn, arguments: JSON.stringify(b.input) } }));
      // En assistentmelding uten tekst og uten kall godtas ikke av API-et, så den hoppes over.
      if (!kall.length && !tekst.trim()) continue;
      ut.push({ role: "assistant", content: tekst || null, ...(kall.length ? { tool_calls: kall } : {}) });
    }
  }
  return reparer(ut);
}

/**
 * Hvert tool_call må følges av en tool-melding med samme id før neste melding, og hver tool-melding må svare på et kall
 * i assistentmeldingen før. Manglende svar legges inn, og svar uten kall fjernes (se historikk.ts).
 */
function reparer(meldinger: OaMelding[]): OaMelding[] {
  const ut: OaMelding[] = [];
  let venter: string[] = [];
  const fyllInn = () => {
    for (const id of venter) ut.push({ role: "tool", tool_call_id: id, content: MANGLENDE_RESULTAT });
    venter = [];
  };
  for (const m of meldinger) {
    if (m.role === "tool") {
      if (!venter.includes(m.tool_call_id)) continue;
      venter = venter.filter((id) => id !== m.tool_call_id);
      ut.push(m);
      continue;
    }
    fyllInn();
    ut.push(m);
    if (m.role === "assistant" && m.tool_calls?.length) venter = m.tool_calls.map((k) => k.id);
  }
  fyllInn();
  return ut;
}

/**
 * Argumentene til et verktøykall som objekt. Lokale modeller sender av og til argumentene dobbelt-kodet (en JSON-streng),
 * eller som noe annet enn et objekt («null», et tall, en liste). Det blir ugyldig input som modellen får beskjed om.
 */
export function tolkArgumenter(navn: string, arg: string): Record<string, unknown> {
  let verdi: unknown;
  try {
    verdi = arg.trim() ? JSON.parse(arg) : {};
    if (typeof verdi === "string") verdi = JSON.parse(verdi);
  } catch {
    return { _ugyldig_json: arg };
  }
  if (typeof verdi !== "object" || verdi === null || Array.isArray(verdi)) return { _ugyldig_json: arg };
  const feil = validerInput(navn, verdi);
  return feil ? { _valideringsfeil: feil } : (verdi as Record<string, unknown>);
}

/** Feilen fra et svar som ikke er OK: `Turfeil` når brukeren kan rette den (nøkkel eller grense), ellers en vanlig feil. */
export function svarfeil(status: number, tekst: string, base: string, apiNokkel?: string): Error {
  const sky = skytilbyder(base);
  const vasket = vaskHemmeligheter(tekst, apiNokkel ? [apiNokkel] : []).slice(0, 500);
  // Google svarer 400 «Please pass a valid API key» på en ugyldig nøkkel.
  const avvist = status === 401 || status === 403 || (status === 400 && /api[_ ]?key/i.test(tekst));
  if (sky && avvist) return new Turfeil(`${sky.navn} avviste API-nøkkelen.`, "nokkel-avvist", { tilbyder: sky.tilbyder });
  if (status === 429) {
    const hvem = sky?.navn ?? "Modellen";
    return new Turfeil(`${hvem}: grensen for bruk er nådd. Vent litt og prøv igjen.`, "grense-nadd", sky ? { tilbyder: sky.tilbyder } : {});
  }
  return new Error(`Modellen svarte med feil ${status}: ${vasket}`);
}

/**
 * Temperaturen Leiv sender til Ollama og LM Studio. Uten `temperature` bruker Ollama 1,0 på /v1-endepunktet, og da
 * glipper små lokale modeller (NB Borealis 4B) oftere på enkle oppdrag, som planlagte oppgaver. Skytjenestene får ingen
 * temperatur fra Leiv: de har gode standarder, og flere nyere modeller godtar ikke andre verdier.
 */
export const LOKAL_TEMPERATUR = 0.6;

/**
 * Temperaturen i planlagte kjøringer med Ollama og LM Studio. Ingen bruker er til stede for å se over svaret, og med 0,6
 * bommet NB Borealis 4B på cirka 1 av 10 kjøringer av et enkelt oppdrag. Med 0,2 traff den 15 av 15 i en kontrollert
 * avspilling mot ekte Ollama.
 */
export const PLANLAGT_TEMPERATUR = 0.2;

/** Merknaden til en modell som viste seg å ikke kunne bruke verktøy, når agentløkken ikke ga en egen instruks for det. */
export const MERKNAD_UTEN_VERKTOY = "(Merk: Denne modellen kan ikke bruke verktøy. Svar direkte i samtalen.)";

/** Legger merknaden foran «# Oppdraget» (oppdraget skal alltid stå sist), ellers til slutt. */
export function medMerknadUtenVerktoy(system: string): string {
  const i = system.search(/^# Oppdraget$/m);
  return i < 0 ? `${system}\n\n${MERKNAD_UTEN_VERKTOY}` : `${system.slice(0, i)}${MERKNAD_UTEN_VERKTOY}\n\n${system.slice(i)}`;
}

/**
 * Modellene (adresse og navn) som har svart at de ikke støtter verktøy, så lenge Leiv kjører. Neste tur sendes da uten
 * verktøy fra første kall, i stedet for at hvert kall først får HTTP 400.
 */
const UTEN_VERKTOY = new Set<string>();

/**
 * Modellene (adresse og navn) som har svart at de ikke kan tenke («does not support thinking», Ollama med NB Borealis og
 * andre modeller uten tenking). Neste tur sendes da uten styrke fra første kall.
 */
const UTEN_TENKING = new Set<string>();

/** Bare for tester: glem hvilke modeller som ikke kunne styre tenkingen. */
export function glemUtenTenking(): void {
  UTEN_TENKING.clear();
}

/** Statuslinjen når modellen ikke kan styre tenkingen. */
export const utenStyrkeTekst = (modellnavn: string) => `${modellnavn} kan ikke styre tenkingen. Leiv sendte oppdraget uten styrke.`;

/**
 * Innholdet i en melding fra modellen. Vanligvis en tekst, men Mistral sender en liste når tenkingen er på: biter med
 * `type: "text"` hører til svaret, og biter med `type: "thinking"` (der `thinking` er en liste med tekstbiter) er
 * resonneringen. Aldri «[object Object]».
 */
export function innholdsbiter(innhold: unknown): { tekst: string; tenker: string } {
  if (typeof innhold === "string") return { tekst: innhold, tenker: "" };
  if (!Array.isArray(innhold)) return { tekst: "", tenker: "" };
  let tekst = "";
  let tenker = "";
  const tekstAv = (v: unknown): string =>
    typeof v === "string" ? v : Array.isArray(v) ? v.map(tekstAv).join("") : v && typeof v === "object" ? tekstAv((v as { text?: unknown }).text) : "";
  for (const b of innhold) {
    if (typeof b === "string") tekst += b;
    else if (b && typeof b === "object") {
      const bit = b as { type?: unknown; text?: unknown; thinking?: unknown };
      if (bit.type === "thinking") tenker += tekstAv(bit.thinking);
      else if (bit.type === "text" || bit.type === undefined) tekst += tekstAv(bit.text);
    }
  }
  return { tekst, tenker };
}

export function lagOpenAIKlient(valg: {
  baseUrl: string;
  modell: string;
  apiNokkel?: string;
  /** Tilbyderen i modellkatalogen (src/modellkatalog.ts), når den er kjent. Avgjør standardtemperaturen. */
  tilbyder?: string;
  /** Bruker samme personvernregler som andre lokale modeller, også for en modell i et privat nett. */
  lokalModell?: boolean;
  /** Temperaturen som sendes. Standard: `LOKAL_TEMPERATUR` for Ollama og LM Studio, ellers ingen (tjenestens egen). */
  temperatur?: number;
  /** En planlagt kjøring: Ollama og LM Studio får da `PLANLAGT_TEMPERATUR`. */
  planlagt?: boolean;
  /**
   * Styrken slik tjenesten skriver den (`low` … `max`, `none`), se src/styrke.ts. Sendes som `reasoning_effort`, og som
   * `reasoning: { effort }` til OpenRouter. Mangler: ingenting sendes, og tjenesten bestemmer.
   */
  styrke?: string;
  /** Modellens navn i Leiv, til statuslinjen når modellen ikke kan styre tenkingen. */
  modellnavn?: string;
  /**
   * Et eget endepunkt brukeren har merket som lokalt på Ollamas adresse (`kanVaereOllama` i src/modellkatalog.ts). Leiv
   * spør da Ollamas eget API om det er Ollama, og bruker i så fall Ollama-veien.
   */
  kanVaereOllama?: boolean;
}): Modellklient {
  const base = valg.baseUrl.replace(/\/$/, "");
  const adressefeil = modelladresseFeil(base);
  if (adressefeil) throw new Error(adressefeil);
  const utenVerktoyNokkel = `${base}|${valg.modell}`;
  const sky = skytilbyder(base);
  const lokal = lokalTjener(base, valg.tilbyder);
  const erOpenRouter = valg.tilbyder === "openrouter" || sky?.tilbyder === "openrouter";
  const temperatur = valg.temperatur ?? (lokal ? (valg.planlagt ? PLANLAGT_TEMPERATUR : LOKAL_TEMPERATUR) : undefined);
  /**
   * Modeller på maskinen får lengre tidsgrense enn fetch har som standard (5 minutter): en stor modell kan bruke minutter
   * på å lastes, og Ollama setter forespørsler i kø når den er opptatt.
   */
  const tidsgrense = lokal || paMaskinen(base) ? lokalFetch() : { init: {}, tidsgrenseMs: STANDARD_TIDSGRENSE_MS };
  const feilFra = (e: unknown, underveis: boolean) => nettverksfeil(base, valg.tilbyder, underveis, { feil: e, tidsgrenseMs: tidsgrense.tidsgrenseMs });
  /** Ollama på maskinen: modeller med verktøy går til Ollamas eget API med `num_ctx` (se ollamachat.ts). */
  const ollama = lokal === "ollama" ? ollamaRot(base) : undefined;
  /** fetch med norsk feil når tjenesten ikke svarer. Et avbrudd (Stopp) kastes uendret. */
  const hent = async (init: RequestInit & { signal: AbortSignal }, adresse = `${base}/chat/completions`): Promise<Response> => {
    // Samtalen og nøkkelen sendes bare til en tjeneste på maskinen som kjører under brukerens egen konto (src/lokaltjeneste.ts).
    const paEgenMaskin = paMaskinen(adresse);
    if (paEgenMaskin) await kontrollerLokalTjeneste(adresse, lokal === "lmstudio" ? "LM Studio" : lokal === "ollama" ? "Ollama" : "modellen");
    const lokalForesporsel = paEgenMaskin || valg.lokalModell;
    try {
      const svar = await fetch(adresse, { ...init, ...tidsgrense.init, redirect: "manual" } as RequestInit);
      return await kontrollerModellsvar(svar, Boolean(lokalForesporsel));
    } catch (e) {
      if (stoppetAvBrukeren(init.signal) || !erNettverksfeil(e)) throw e;
      throw feilFra(e, false);
    }
  };

  return {
    type: "modell",
    utenVerktoy: () => UTEN_VERKTOY.has(utenVerktoyNokkel),
    async kjor({ system, systemUtenVerktoy, meldinger, verktoy, signal, onTekst, onTenker, onStatus }): Promise<Modellsvar> {
      if (sky && !valg.apiNokkel) throw new Turfeil(`${sky.navn} mangler API-nøkkel.`, "mangler-nokkel", { tilbyder: sky.tilbyder });
      const utenVerktoy = UTEN_VERKTOY.has(utenVerktoyNokkel);
      const styrke = valg.styrke && !UTEN_TENKING.has(utenVerktoyNokkel) ? valg.styrke : undefined;
      // Vet klienten allerede at modellen ikke kan bruke verktøy, brukes instruksen for modeller uten verktøy.
      const instruks = utenVerktoy && verktoy.length ? (systemUtenVerktoy ?? medMerknadUtenVerktoy(system)) : system;
      // En tjeneste på maskinen kan være Ollama på en annen port enn 11434. Modeller med Ollamas skytagg kjører ikke her.
      if (paMaskinen(base) && harOllamaSkytagg(valg.modell)) throw new Error(OLLAMA_MODELL_IKKE_LOKAL);
      // Ollama etter tilbyderen, eller et eget endepunkt der Ollamas eget API svarer på samme adresse. Det gjelder bare
      // hvordan Leiv snakker med tjenesten. Om endepunktet er lokalt, avgjøres ikke her (se `kanVaereOllama`).
      const ollamaHer = ollama ?? (valg.kanVaereOllama ? await gjenkjentOllama(base, valg.modell, signal) : undefined);
      const temperaturHer = temperatur ?? (ollamaHer ? (valg.planlagt ? PLANLAGT_TEMPERATUR : LOKAL_TEMPERATUR) : undefined);
      const modell = ollamaHer ? lokalOllamaModell(valg.modell) : valg.modell;
      // Konteksten Ollama skal bruke. Undefined: /v1 som før (ikke Ollama, eller en modell uten verktøy).
      const numCtx = ollamaHer ? await ollamaNumCtx(ollamaHer, valg.modell, signal) : undefined;
      const kropp: Record<string, unknown> = numCtx !== undefined ? ollamaKropp({ modell, meldinger: tilOllama(tilOpenAI(instruks, meldinger)), numCtx, temperatur: temperaturHer, styrke }) : {
        model: modell,
        messages: tilOpenAI(instruks, meldinger),
        stream: true,
        ...(temperaturHer !== undefined ? { temperature: temperaturHer } : {}),
        // OpenRouter bruker `reasoning: { effort }`, de andre `reasoning_effort`.
        ...(styrke ? (erOpenRouter ? { reasoning: { effort: styrke } } : { reasoning_effort: styrke }) : {}),
      };
      if (!utenVerktoy && verktoy.length) {
        kropp.tools = verktoy.map((v) => ({
          type: "function",
          function: { name: v.navn, description: v.beskrivelse, parameters: v.skjema },
        }));
      }
      const r = await hent({
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(valg.apiNokkel ? { authorization: `Bearer ${valg.apiNokkel}` } : {}),
        },
        body: JSON.stringify(kropp),
        signal,
      }, numCtx !== undefined ? `${ollamaHer}/api/chat` : undefined);
      if (!r.ok || !r.body) {
        const feil = await r.text();
        // Noen lokale modeller (f.eks. Borealis/Gemma i Ollama) støtter ikke verktøy. Prøv igjen uten, med instruksen for
        // modeller uten verktøy (oppdraget står fortsatt sist), og husk det til neste tur.
        if (kropp.tools && /does not support tools|tool.*not supported/i.test(feil)) {
          UTEN_VERKTOY.add(utenVerktoyNokkel);
          onTekst("");
          return this.kjor({ system: systemUtenVerktoy ?? medMerknadUtenVerktoy(system), systemUtenVerktoy, meldinger, verktoy: [], signal, onTekst, onTenker, onStatus });
        }
        // Ollama svarer 400 når en modell uten tenking (NB Borealis) får en styrke. Prøv én gang til uten, husk det for
        // modellen, og si fra én gang.
        if (styrke && r.status === 400 && /does not support thinking|thinking.*not supported/i.test(feil)) {
          UTEN_TENKING.add(utenVerktoyNokkel);
          onStatus?.(utenStyrkeTekst(valg.modellnavn || valg.modell));
          return this.kjor({ system, systemUtenVerktoy, meldinger, verktoy, signal, onTekst, onTenker, onStatus });
        }
        if (ollamaHer && r.status === 404) throw new Error(OLLAMA_LOKAL_MODELL_UTILGJENGELIG);
        throw svarfeil(r.status, feil, base, valg.apiNokkel);
      }

      // Ollamas eget API svarer med én JSON-linje per bit, og verktøykallene kommer hele.
      if (numCtx !== undefined) {
        let svar: Ollamasvar;
        try {
          svar = await lesOllamastrom(r.body as unknown as AsyncIterable<Uint8Array>, { onTekst, onTenker });
        } catch (e) {
          if (stoppetAvBrukeren(signal) || !erNettverksfeil(e)) throw e;
          throw feilFra(e, true);
        }
        const blokker: Blokk[] = svar.tekst ? [{ type: "tekst", tekst: svar.tekst }] : [];
        for (const k of svar.kall) blokker.push({ type: "verktoykall", id: k.id, navn: k.navn, input: tolkArgumenter(k.navn, k.arg) });
        return { blokker, stopp: svar.kall.length ? "verktoy" : svar.ferdigGrunn === "length" ? "lengde" : "ferdig" };
      }

      let tekst = "";
      const kall = new Map<number, { id: string; navn: string; arg: string }>();
      let ferdigGrunn = "";
      const dekoder = new TextDecoder();
      let buffer = "";
      try {
        for await (const bit of r.body as unknown as AsyncIterable<Uint8Array>) {
          buffer += dekoder.decode(bit, { stream: true });
          let i: number;
          while ((i = buffer.indexOf("\n")) >= 0) {
            const linje = buffer.slice(0, i).trim();
            buffer = buffer.slice(i + 1);
            if (!linje.startsWith("data:")) continue;
            const data = linje.slice(5).trim();
            if (data === "[DONE]") continue;
            let hendelse: {
              object?: string;
              error?: { message?: string } | string;
              message?: string;
              choices?: {
                message?: { content?: unknown };
                delta?: {
                  /** En tekst, eller en liste med biter når Mistral tenker (`innholdsbiter`). */
                  content?: unknown;
                  /** Resonneringen: Ollama og OpenRouter bruker `reasoning`, LM Studio og DeepSeek `reasoning_content`. */
                  reasoning?: string;
                  reasoning_content?: string;
                  tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[];
                };
                finish_reason?: string;
                error?: { message?: string } | string;
              }[];
            };
            try {
              hendelse = JSON.parse(data);
            } catch {
              continue;
            }
            const valgt = hendelse.choices?.[0];
            // Feil underveis etter HTTP 200 (OpenRouter, vLLM, LiteLLM): `error`, `object: "error"` eller finish_reason «error».
            const feil = hendelse.error ?? valgt?.error ?? (hendelse.object === "error" || valgt?.finish_reason === "error" ? hendelse.message ?? "" : undefined);
            if (feil !== undefined) {
              const melding = (typeof feil === "string" ? feil : feil.message) || "ukjent feil";
              throw new Error(`Modellen svarte med feil: ${melding.slice(0, 500)}`);
            }
            if (!valgt) continue;
            const tankegang = valgt.delta?.reasoning || valgt.delta?.reasoning_content;
            if (typeof tankegang === "string" && tankegang) onTenker?.(tankegang);
            const biter = innholdsbiter(valgt.delta ? valgt.delta.content : valgt.message?.content);
            if (biter.tenker) onTenker?.(biter.tenker);
            if (biter.tekst) {
              tekst += biter.tekst;
              onTekst(biter.tekst);
            }
            for (const tc of valgt.delta?.tool_calls ?? []) {
              const eks = kall.get(tc.index) ?? { id: tc.id ?? `kall_${Date.now()}_${tc.index}`, navn: "", arg: "" };
              if (tc.id) eks.id = tc.id;
              if (tc.function?.name) eks.navn += tc.function.name;
              if (tc.function?.arguments) eks.arg += tc.function.arguments;
              kall.set(tc.index, eks);
            }
            if (valgt.finish_reason) ferdigGrunn = valgt.finish_reason;
          }
        }
      } catch (e) {
        // Brutt forbindelse midt i svaret (Ollama avsluttet, nettet falt ut). Stopp kastes uendret.
        if (stoppetAvBrukeren(signal) || !erNettverksfeil(e)) throw e;
        throw feilFra(e, true);
      }

      const blokker: Blokk[] = [];
      if (tekst) blokker.push({ type: "tekst", tekst });
      for (const k of kall.values()) blokker.push({ type: "verktoykall", id: k.id, navn: k.navn, input: tolkArgumenter(k.navn, k.arg) });
      const stopp = kall.size ? "verktoy" : ferdigGrunn === "length" ? "lengde" : "ferdig";
      return { blokker, stopp };
    },
  };
}

/** Henter tilgjengelige modeller fra et OpenAI-kompatibelt endepunkt. */
export async function listOpenAIModeller(baseUrl: string, apiNokkel?: string): Promise<string[]> {
  // Nøkkelen sendes aldri ukryptert (http) til en annen maskin.
  if (apiNokkel && ukryptertNokkelGrunn(baseUrl)) return [];
  // Heller ikke til en tjeneste på maskinen som en annen bruker eier.
  if (paMaskinen(baseUrl) && (await sjekkTjenesteeier(baseUrl)).vurdering === "avvis") return [];
  try {
    const r = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
      headers: apiNokkel ? { authorization: `Bearer ${apiNokkel}` } : {},
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (!r.ok) return [];
    const data = (await r.json()) as { data?: { id: string }[] };
    const navn = (data.data ?? []).map((m) => m.id).filter((id) => typeof id === "string");
    // På maskinen vises ikke modeller med Ollamas skytagg: de kjører et annet sted.
    return (paMaskinen(baseUrl) ? navn.filter((id) => !harOllamaSkytagg(id)) : navn).sort();
  } catch {
    return [];
  }
}
