/* Ren logikk for merkene i samtalen (sider/Samtale.tsx og Komponist.tsx). Uten React, så testene kan lese den. */
import type { Melding } from "../../api";
import type { Katalogmodell } from "../../modellkatalog";
import { kortModellnavn } from "../../modellnavn";

/**
 * Om meldingen er en språkvasket utgave av svaret rett før (autoVask i src/agent/lokke.ts): serveren lagrer den med
 * `modellId: "borealis"` rett etter assistentsvaret, uten verktøykall. Et vanlig svar kommer alltid etter en melding fra
 * brukeren (teksten eller verktøyresultatene), også når modellen i konfig har id-en «borealis». Bare den vaskede utgaven
 * får «Språkvasket med NB Borealis».
 */
export function erVasketSvar(meldinger: readonly Melding[], i: number): boolean {
  const m = meldinger[i];
  const forrige = meldinger[i - 1];
  if (!m || m.rolle !== "assistent" || m.modellId !== "borealis" || m.avbrutt) return false;
  if (!forrige || forrige.rolle !== "assistent" || forrige.avbrutt) return false;
  return m.blokker.length > 0 && m.blokker.every((b) => b.type === "tekst");
}

/**
 * Linjen ved skrivefeltet når valgt modell ikke kan bruke verktøy (`verktoy: false` i modellkatalogen, for eksempel
 * NB Borealis 4B). `navn` er navnet i konfig («NB Borealis 4B (lokal)»); det korte navnet vises. Tom streng ellers.
 */
export function utenVerktoyTekst(katalogmodeller: readonly Pick<Katalogmodell, "modellId" | "verktoy" | "navn">[] | undefined, modellId: string, navn?: string): string {
  const km = katalogmodeller?.find((m) => m.modellId === modellId);
  if (!km || km.verktoy !== false) return "";
  const kort = kortModellnavn(navn || km.navn) || km.navn;
  return `${kort} kan ikke lese eller endre filer. Velg en modell med verktøy for slike oppdrag.`;
}

/** Siste ledd i en sti («Leiv» for «/Users/kari/Leiv»), med både / og \. */
function mappenavn(sti: string): string {
  const ledd = sti.split(/[\\/]/).filter(Boolean);
  return ledd[ledd.length - 1] ?? sti;
}

/**
 * Statuslinjen fra Claude Code og Codex («Claude Code med Claude Opus 5.5 jobber i /Users/kari/Leiv · bruker …») viser
 * bare mappenavnet («… jobber i Leiv»). Hele stien står i `title`. Andre linjer gis uendret.
 */
export function kortStatuslinje(tekst: string): { tekst: string; title?: string } {
  const m = /^(.* jobber i )((?:[A-Za-z]:[\\/]|[/\\~]).*?)((?: · .*)?)$/.exec(tekst);
  if (!m) return { tekst };
  const sti = m[2].trim();
  const navn = mappenavn(sti);
  if (!navn || navn === sti) return { tekst };
  return { tekst: `${m[1]}${navn}${m[3]}`, title: sti };
}

/** Tiden i «Arbeider … 0:42» nederst i turen (Logg.tsx): «0:42», «12:05», «1:02:03». */
export function varighet(sekunder: number): string {
  const s = Math.max(0, Math.floor(sekunder));
  const t = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return t ? `${t}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
