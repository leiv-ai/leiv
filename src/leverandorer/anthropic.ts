/** Claude via Anthropic API (API-nøkkel). Leiv driver selv agentløkken. */
import Anthropic from "@anthropic-ai/sdk";
import { Turfeil, type Blokk, type Melding } from "../agent/typer.js";
import { validerInput } from "../agent/verktoy.js";
import { ukryptertNokkelGrunn } from "../konfig.js";
import { kontrollerLokalTjeneste } from "../lokaltjeneste.js";
import { MODELL_ADRESSE_ENDRET, paMaskinen } from "./nettverk.js";
import type { Modellklient, Modellsvar } from "./typer.js";
import { MANGLENDE_RESULTAT, fraEksternAgent, somTekst } from "./historikk.js";

export const STANDARD_CLAUDE_MODELL = "claude-opus-5-5";

/** Modeller som støtter server-side fallback ved avvisning. */
const MED_FALLBACK = ["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"];

type Innhold = Anthropic.Beta.BetaContentBlockParam;

/** Id-ene til verktøykallene i en assistentmelding (tool_use; serververktøy har resultatet i samme melding). */
function kallIder(innhold: Innhold[]): string[] {
  return innhold.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === "tool_use").map((b) => b.id);
}

const tomTekst = (b: Innhold) => b.type === "text" && !b.text.trim();

export function tilAnthropic(meldinger: Melding[]): Anthropic.Beta.BetaMessageParam[] {
  const ut: { role: "user" | "assistant"; content: Innhold[] }[] = [];
  for (const m of meldinger) {
    if (m.rolle === "assistent") {
      let innhold: Innhold[];
      if (m.raa?.kilde === "anthropic" && Array.isArray(m.raa.innhold)) {
        // Send innholdet uendret tilbake (inkludert tenkeblokker), men uten tomme tekstblokker.
        innhold = (m.raa.innhold as Innhold[]).filter((b) => !tomTekst(b));
      } else if (fraEksternAgent(m)) {
        // Claude Code og Codex: ren tekst (se historikk.ts).
        const tekst = somTekst(m);
        innhold = tekst ? [{ type: "text", text: tekst }] : [];
      } else {
        innhold = [];
        for (const b of m.blokker) {
          if (b.type === "tekst" && b.tekst.trim()) innhold.push({ type: "text", text: b.tekst });
          if (b.type === "verktoykall") innhold.push({ type: "tool_use", id: b.id, name: b.navn, input: b.input });
        }
      }
      // En tom assistentmelding avvises av API-et, så den hoppes over.
      if (innhold.length) ut.push({ role: "assistant", content: innhold });
    } else {
      const resultater: Innhold[] = m.blokker
        .filter((b): b is Extract<Blokk, { type: "verktoyresultat" }> => b.type === "verktoyresultat")
        .map((b) => ({ type: "tool_result" as const, tool_use_id: b.id, content: b.innhold, is_error: b.feil ?? false }));
      const tekster: Innhold[] = m.blokker
        .filter((b): b is Extract<Blokk, { type: "tekst" | "kontekst" }> => (b.type === "tekst" || b.type === "kontekst") && Boolean(b.tekst.trim()))
        .map((b) => ({ type: "text" as const, text: b.tekst }));
      ut.push({ role: "user", content: [...resultater, ...tekster] });
    }
  }
  return reparer(ut);
}

/**
 * Hvert tool_use må ha et tool_result først i brukermeldingen rett etter, og hvert tool_result må svare på et kall i
 * assistentmeldingen rett før. Manglende resultater legges inn, og resultater uten kall fjernes (se historikk.ts).
 */
function reparer(meldinger: { role: "user" | "assistant"; content: Innhold[] }[]): Anthropic.Beta.BetaMessageParam[] {
  const ut: { role: "user" | "assistant"; content: Innhold[] }[] = [];
  const syntetisk = (id: string): Innhold => ({ type: "tool_result", tool_use_id: id, content: MANGLENDE_RESULTAT, is_error: true });
  for (let i = 0; i < meldinger.length; i++) {
    const m = meldinger[i]!;
    if (m.role === "assistant") {
      ut.push(m);
      const ider = kallIder(m.content);
      if (ider.length && meldinger[i + 1]?.role !== "user") ut.push({ role: "user", content: ider.map(syntetisk) });
      continue;
    }
    const forrige = ut.at(-1);
    const forventet = forrige?.role === "assistant" ? kallIder(forrige.content) : [];
    const sett = new Set<string>();
    const resultater = m.content.filter((b) => {
      if (b.type !== "tool_result") return false;
      if (!forventet.includes(b.tool_use_id) || sett.has(b.tool_use_id)) return false;
      sett.add(b.tool_use_id);
      return true;
    });
    const mangler = forventet.filter((id) => !sett.has(id)).map(syntetisk);
    const resten = m.content.filter((b) => b.type !== "tool_result");
    const innhold = [...resultater, ...mangler, ...resten];
    if (innhold.length) ut.push({ role: "user", content: innhold });
  }
  return ut;
}

/**
 * `effort`: styrken slik API-et skriver den (`low` … `max`). Uten valg sendes `high`, som Leiv
 * alltid har gjort. Tenkingen kan ikke slås av på alle modellene, så «Av» blir aldri sendt (`none` blir `low`).
 */
export function anthropicStyrke(effort?: string): "low" | "medium" | "high" | "xhigh" | "max" {
  if (effort === "none") return "low";
  return effort === "low" || effort === "medium" || effort === "high" || effort === "xhigh" || effort === "max" ? effort : "high";
}

export function lagAnthropicKlient(valg: { apiNokkel?: string; modell?: string; effort?: string }): Modellklient {
  const klient = new Anthropic({
    ...(valg.apiNokkel ? { apiKey: valg.apiNokkel } : {}),
    fetchOptions: { redirect: "manual" },
  });
  const ukryptert = ukryptertNokkelGrunn(klient.baseURL);
  if (ukryptert) throw new Turfeil(ukryptert, "trenger-tilsyn", { tilbyder: "anthropic" });
  const modell = valg.modell || STANDARD_CLAUDE_MODELL;
  const effort = anthropicStyrke(valg.effort);

  return {
    type: "modell",
    async kjor({ system, meldinger, verktoy, signal, onTekst }): Promise<Modellsvar> {
      const tools: Anthropic.Beta.BetaTool[] = verktoy.map((v) => ({
        name: v.navn,
        description: v.beskrivelse,
        input_schema: v.skjema,
        eager_input_streaming: true,
      }));
      const medFallback = MED_FALLBACK.includes(modell);

      let melding: Anthropic.Beta.BetaMessage | undefined;
      for (let forsok = 0; forsok < 3 && !melding; forsok++) {
        const strom = klient.beta.messages.stream(
          {
            model: modell,
            max_tokens: 64000,
            system,
            tools,
            messages: tilAnthropic(meldinger),
            output_config: { effort },
            ...(medFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal },
        );
        strom.on("text", (delta) => onTekst(delta));
        try {
          melding = await strom.finalMessage();
        } catch (e) {
          // API-feil kastes videre; ufullstendig verktøy-JSON eller brutt forbindelse prøves på nytt.
          if (e instanceof Anthropic.APIError || manglerNokkel(e) || signal.aborted || forsok >= 2) throw oversettFeil(e);
        }
      }
      if (!melding) throw new Error("Fikk ikke svar fra Claude.");

      if (melding.stop_reason === "refusal") {
        return {
          blokker: [{ type: "tekst", tekst: "\n\n*Claude avslo denne forespørselen.*" }],
          stopp: "avvist",
        };
      }

      const blokker: Blokk[] = [];
      for (const b of melding.content) {
        if (b.type === "text") blokker.push({ type: "tekst", tekst: b.text });
        if (b.type === "tool_use") {
          const feil = validerInput(b.name, b.input);
          blokker.push({
            type: "verktoykall",
            id: b.id,
            navn: b.name,
            input: feil ? { _valideringsfeil: feil } : (b.input as Record<string, unknown>),
          });
        }
      }
      const harKall = blokker.some((b) => b.type === "verktoykall");
      if (harKall && melding.stop_reason === "max_tokens") {
        throw new Error("Svaret ble kuttet midt i et verktøykall (maks antall tokens). Prøv å dele opp oppgaven.");
      }
      const stopp = harKall ? "verktoy" : melding.stop_reason === "max_tokens" ? "lengde" : "ferdig";
      // Claude kan svare tomt (end_turn uten innhold), særlig rett etter verktøyresultater. Et tomt svar har ikke noe råformat å
      // sende tilbake: API-et godtar ikke tomme assistentmeldinger i historikken (agentløkken ber modellen fortsette).
      if (!melding.content.length) return { blokker, stopp };
      return { blokker, stopp, raa: { kilde: "anthropic", innhold: melding.content } };
    },
  };
}

/** SDK-en finner verken nøkkel, token eller profil (ingen ANTHROPIC_API_KEY og ingen nøkkel lagret i Leiv). */
const manglerNokkel = (e: unknown) => e instanceof Error && !(e instanceof Anthropic.APIError) && /could not resolve authentication method/i.test(e.message);

function oversettFeil(e: unknown): Error {
  if (e instanceof Anthropic.APIError && e.status !== undefined && e.status >= 300 && e.status < 400) return new Error(MODELL_ADRESSE_ENDRET);
  // Feil brukeren kan rette selv, gir et kort med én knapp i samtalen (Turfeil).
  if (manglerNokkel(e)) return new Turfeil("Anthropic API mangler API-nøkkel.", "mangler-nokkel", { tilbyder: "anthropic" });
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new Turfeil("Anthropic API avviste API-nøkkelen.", "nokkel-avvist", { tilbyder: "anthropic" });
  }
  if (e instanceof Anthropic.RateLimitError) {
    return new Turfeil("Claude-kvoten er midlertidig brukt opp (for mange forespørsler). Vent litt og prøv igjen.", "grense-nadd", { tilbyder: "anthropic" });
  }
  if (e instanceof Anthropic.NotFoundError) return new Error("Claude-modellen finnes ikke. Sjekk modellnavnet under Innstillinger → KI-modeller.");
  if (e instanceof Anthropic.APIError) return new Error(`Claude svarte med feil ${e.status ?? ""}: ${e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}
