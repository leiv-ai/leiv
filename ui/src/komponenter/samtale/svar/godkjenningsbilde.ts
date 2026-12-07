/*
 * Figuren i godkjenningskortet for `lag_figur`: «Lagre figuren «bnp.png»?»
 * med et bilde av figuren under. Bildet lages av Leivs tegner (640 px bredt), aldri av agenten, og vises bare når det er
 * en PNG som data-adresse på høyst 400 000 tegn. Ren TS, så testene kan bruke den i Node.
 */
import { filSti, sisteLedd, tekstAv, tolkNavn } from "../stegtekst";

export const MAKS_GODKJENNINGSBILDE = 400_000;
const PNG_PREFIKS = "data:image/png;base64,";

/** Godkjenningen gjelder en figur fra `lag_figur` (også `mcp__leiv__lag_figur`). */
export function erFigurgodkjenning(g: { navn: string }): boolean {
  const t = tolkNavn(g.navn);
  return t.navn === "lag_figur" && !t.kobling;
}

/** Bildet av figuren, når det er en PNG som data-adresse på høyst 400 000 tegn. Ellers undefined. */
export function godkjenningsbilde(g: { navn: string; input: Record<string, unknown> }): string | undefined {
  if (!erFigurgodkjenning(g)) return undefined;
  const b = g.input.bilde;
  if (typeof b !== "string" || b.length > MAKS_GODKJENNINGSBILDE || !b.startsWith(PNG_PREFIKS)) return undefined;
  // Bare base64 etter prefikset (ingen anførselstegn, mellomrom eller andre tegn).
  return /^[A-Za-z0-9+/]+=*$/.test(b.slice(PNG_PREFIKS.length)) ? b : undefined;
}

/** Alt-teksten: figurens tittel når den er med, ellers «Figur: bnp.png». */
export function godkjenningsbildeAlt(g: { input: Record<string, unknown> }): string {
  const tittel = tekstAv(g.input.tittel).trim();
  return tittel || `Figur: ${sisteLedd(filSti(g.input)) || "figuren"}`;
}
