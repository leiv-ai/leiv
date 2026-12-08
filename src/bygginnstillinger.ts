/**
 * Byggeinnstillingene: hva denne utgaven av Leiv har med.
 *
 * Én kilde til sannhet: `dist/bygginnstillinger.json`, som `scripts/bygginnstillinger.mjs` skriver når Leiv bygges
 * («npm run bygg:server») og pakkes («node app/pakk.mjs»). Filen ligger ved siden av denne modulen i bygget.
 *
 * `abonnement`: Claude Code og Codex som eksterne agenter (tilbyderne «claude-abonnement» og «chatgpt-abonnement»).
 * **Av som standard.** Offentlige bygg har den av. Private testbygg slår den på med LEIV_ABONNEMENT=paa når bygget lages
 * (og inputen «abonnement» i .github/workflows/skrivebordsapp.yml).
 *
 * Reglene når Leiv kjører:
 * - Fra bygget (dist/: skrivebordsappen, npm-pakken og «leiv start»): bare byggefilen avgjør. Mangler filen, er den av.
 *   Miljøvariabelen kan aldri slå den på i et bygg. Det samme gjelder når LEIV_SKRIVEBORD=1 eller LEIV_PAKKEROT er satt.
 * - Fra kildekoden (tsx, «npm run utvikling» og testene): av, men en utvikler kan slå den på med LEIV_ABONNEMENT=paa.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import type { Leverandortype } from "./konfig.js";

/** Miljøvariabelen som slår på `abonnement` (verdien «paa»), ved bygging og fra kildekoden. */
export const ABONNEMENT_VARIABEL = "LEIV_ABONNEMENT";

export interface Bygginnstillinger {
  abonnement: boolean;
}

let byggfil: Bygginnstillinger | null | undefined;

/** Innstillingene bygget ble laget med, eller null når filen mangler (kjøring fra kildekoden). Leses én gang. */
export function lesByggfil(): Bygginnstillinger | null {
  if (byggfil !== undefined) return byggfil;
  try {
    const j = JSON.parse(fs.readFileSync(fileURLToPath(new URL("./bygginnstillinger.json", import.meta.url)), "utf8")) as Partial<Bygginnstillinger> | null;
    byggfil = { abonnement: j?.abonnement === true };
  } catch {
    byggfil = null;
  }
  return byggfil;
}

/** Om miljøvariabelen slår på `abonnement` («paa»). */
export function abonnementIMiljo(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[ABONNEMENT_VARIABEL] ?? "").trim().toLowerCase() === "paa";
}

/** Om Leiv kjører fra bygget (kompilert JavaScript i dist/), ikke fra kildekoden med tsx. */
export const fraBygget = (): boolean => !fileURLToPath(import.meta.url).endsWith(".ts");

/**
 * Om denne utgaven har Claude Code og Codex (`abonnement`). Leses på nytt ved hvert kall, så testene kan
 * sette miljøvariabelen etter importen.
 */
export function abonnementTillatt(
  env: NodeJS.ProcessEnv = process.env,
  fil: Bygginnstillinger | null = lesByggfil(),
  bygget: boolean = fraBygget(),
): boolean {
  // I et bygg avgjør bare filen bygget skrev. En fil som mangler, betyr av.
  if (bygget || env.LEIV_SKRIVEBORD === "1" || env.LEIV_PAKKEROT) return fil?.abonnement === true;
  return fil?.abonnement === true || abonnementIMiljo(env);
}

/** Modelltypene som bruker abonnementet: Claude Code og Codex. */
export function erAbonnementstype(type: Leverandortype | string | undefined): type is "claude-code" | "codex" {
  return type === "claude-code" || type === "codex";
}

/** Koden i svar og feil når `abonnement` er av. */
export const ABONNEMENT_AV_KODE = "abonnement-av";

/** Svaret fra rutene for Claude Code og Codex når `abonnement` er av. */
export const ABONNEMENT_AV =
  "Claude Code og Codex er ikke med i denne utgaven av Leiv. Bruk en API-nøkkel, OpenRouter eller en lokal modell i stedet.";

/**
 * Meldingen for en lagret modell som bruker Claude Code eller Codex. Modellen blir stående i innstillingene,
 * så ingenting går tapt, men den kan ikke brukes.
 */
export function abonnementAvFor(m: { navn: string; type: string }): string {
  const hva = m.type === "codex" ? "Codex" : "Claude Code";
  return `${m.navn} bruker ${hva}, men det er ikke med i denne utgaven av Leiv. Bruk en API-nøkkel, OpenRouter eller en lokal modell i stedet. Du velger modell under Innstillinger › KI-modeller.`;
}
