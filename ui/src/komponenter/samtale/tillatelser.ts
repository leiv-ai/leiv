/* «Tillat alltid i denne samtalen» i Kontekst-panelet: nøklene som lagres i `okt.alltidTillatt`, gjort om til korte,
   norske beskrivelser. Samme ordvalg som godkjenningskortet (beskrivHandling i src/server.ts) og tabellen i DESIGN.md 5.2.
   Nøklene: verktøynavnet (Leivs, Claude Codes eller «<kobling>__<navn>»), «kommando:<kommando>» (med versjonen av regelen
   og arbeidsmappen etter et NUL-tegn, se lagringsnokkel i src/agent/verktoy.ts), «kjor1:<kommando>» (en kommando som kan
   kjøre programmer, med arbeidsmappen etter et NUL-tegn, KJORNOKKEL i src/okter.ts) og
   «fil:<verktøy>@<arbeidsmappe>» (alltidNokkelFor i src/agent/verktoy.ts) og «domene:<domene>» (nettsteder som er godkjent
   i nettleseren, src/koblinger/index.ts). */

import { medForvekslingstegn, medSynligeTegn } from "../../usynligetegn";
import { synligeMellomrom } from "./tilgangsvalg";

export type Tillatelsesikon = "fil" | "mappe" | "endre" | "kommando" | "nett" | "epost" | "nettleser" | "kalender" | "lov" | "vask" | "kobling" | "minne";

export interface Tillatelsesbeskrivelse {
  /** Det som vises i raden, f.eks. «Kommandoen «ls Møter»». */
  navn: string;
  ikon: Tillatelsesikon;
  /** Et merke etter navnet, f.eks. «kan kjøre programmer» for en kommando som gjør mer enn å lese og vise filer. */
  merke?: string;
  /** Hele teksten i `title`: kommandoen ordrett og arbeidsmappen den gjelder i, når nøkkelen har dem. */
  detalj?: string;
  /**
   * Hele kommandoen, linje for linje, for en kommando som kan kjøre programmer. Kontekst-panelet viser den under «Vis hele
   * kommandoen», så den kan leses uten mus, også når raden er for smal til hele navnet. Tabulatorer står som ⟨TAB⟩,
   * mellomrom først og sist på en linje og flere mellomrom etter hverandre som ␣, linjeskift etter \ til slutt som ⏎
   * (`synligKommando`), og tegn som ikke synes, ligner på tegn skallet bruker eller ser ut som vanlige
   * bokstaver eller tall, men er andre tegn (`blandetAlfabet`), som ⟨U+…⟩ eller ⟨CR⟩. Alltid med for en «kjor1:»-nøkkel.
   */
  hel?: string;
}

/** Merket på en kommando som kan kjøre programmer (KJORNOKKEL i src/okter.ts). */
export const KAN_KJORE_PROGRAMMER = "kan kjøre programmer";

/** Feltet som viser hele kommandoen under en kommando som kan kjøre programmer. */
export const VIS_HELE_KOMMANDOEN = "Vis hele kommandoen";

/** Lengre kommandoer kortes av i raden (hele står i `title`, og for «kjor1:» også under `VIS_HELE_KOMMANDOEN`). Raden kan også kutte navnet med … når panelet er smalt. */
const MAKS_KOMMANDO = 60;

const VERKTOY: Record<string, Tillatelsesbeskrivelse> = {
  skriv_fil: { navn: "Opprette filer", ikon: "fil" },
  Write: { navn: "Opprette filer", ikon: "fil" },
  rediger_fil: { navn: "Endre filer", ikon: "endre" },
  Edit: { navn: "Endre filer", ikon: "endre" },
  MultiEdit: { navn: "Endre filer", ikon: "endre" },
  NotebookEdit: { navn: "Endre notatbøker", ikon: "endre" },
  kjor_kommando: { navn: "Kjøre kommandoer", ikon: "kommando" },
  Bash: { navn: "Kjøre kommandoer", ikon: "kommando" },
  PowerShell: { navn: "Kjøre kommandoer", ikon: "kommando" },
  les_fil: { navn: "Lese filer", ikon: "fil" },
  Read: { navn: "Lese filer", ikon: "fil" },
  list_mappe: { navn: "Se i mapper", ikon: "mappe" },
  Glob: { navn: "Se i mapper", ikon: "mappe" },
  sok_i_filer: { navn: "Søke i filene", ikon: "fil" },
  Grep: { navn: "Søke i filene", ikon: "fil" },
  WebFetch: { navn: "Hente nettsider", ikon: "nett" },
  hent_nettside: { navn: "Lese nettsider", ikon: "nett" },
  WebSearch: { navn: "Søke på nettet", ikon: "nett" },
  sok_lov: { navn: "Søke i lovverket", ikon: "lov" },
  hent_paragraf: { navn: "Slå opp i lovverket", ikon: "lov" },
  sprakvask: { navn: "Språkvaske med NB Borealis", ikon: "vask" },
  last_ferdighet: { navn: "Følge ferdigheter", ikon: "fil" },
  husk: { navn: "Huske ting om deg", ikon: "minne" },
  glem: { navn: "Glemme ting om deg", ikon: "minne" },
};

/**
 * Kommandoen i en «kjor1:»-nøkkel på én linje, uten å slå sammen noe: valget gjelder teksten tegn for tegn. Linjeskift står
 * som ⏎, tabulatorer som ⟨TAB⟩, mellomrom først og sist på en linje og flere mellomrom etter hverandre som ␣
 * (`synligKommando`), og tegn som ikke synes, ligner på tegn skallet bruker eller ser ut som vanlige bokstaver eller
 * tall, men er andre tegn (`blandetAlfabet`), som ⟨U+…⟩ eller ⟨CR⟩. ␣ merkes før linjeskiftene gjøres om,
 * og ⏎ får mellomrom bare mot tekst, så ␣ alltid er et mellomrom i kommandoen. Rett etter \ står ⏎ uten mellomrom, så `\` og et linjeskift ikke ser ut som `\`
 * og et mellomrom. Lengre kommandoer kortes av (hele står i `hel`).
 */
function kjorTekst(kommando: string, maks: number): string {
  const t = synligKommando(kommando)
    .replace(/\n/g, "⏎")
    .replace(/(?<=[^⏎\\])⏎/g, " ⏎")
    .replace(/⏎(?=[^⏎ ])/g, "⏎ ");
  return t.length > maks ? `${t.slice(0, maks - 1)}…` : t;
}

/**
 * Kommandoen med tegn som ligner på tegn skallet bruker og bokstaver fra andre alfabeter som ligner på latinske
 * (`medForvekslingstegn`, som ∖ for \ og kyrillisk і i gіthub) og tegn som ikke synes (`medSynligeTegn`) som ⟨U+…⟩,
 * tabulatorer som ⟨TAB⟩ og mellomrom først og sist på en linje og flere mellomrom etter hverandre som ␣
 * (`synligeMellomrom`, som i advarselen). Linjeskift står. Tegnene som ligner på andre, merkes først, så
 * et ⟨, ⏎ eller ␣ i selve kommandoen ikke ser ut som et merke.
 */
function synligKommando(kommando: string): string {
  return synligeMellomrom(medSynligeTegn(medForvekslingstegn(kommando)));
}

function kortAv(tekst: string, maks: number): string {
  const t = tekst.replace(/\s+/g, " ").trim();
  return t.length > maks ? `${t.slice(0, maks - 1).trimEnd()}…` : t;
}

/** Beskriver en «Tillat alltid»-nøkkel. Ukjente nøkler gir «Verktøyet «<navn>»», aldri den rå nøkkelen med prefiks. */
export function beskrivTillatelse(raa: string): Tillatelsesbeskrivelse {
  if (raa.startsWith("kommando:")) {
    // Etter et NUL-tegn står versjonen av regelen og arbeidsmappen (lagringsnokkel i src/agent/verktoy.ts).
    const [kommando = "", resten = ""] = raa.slice("kommando:".length).split("\u0000");
    const mappe = resten.replace(/^lese\d+:/, "");
    return { navn: `Kommandoen «${kortAv(kommando, MAKS_KOMMANDO)}»`, ikon: "kommando", detalj: mappe ? `${kommando}\ni ${mappe}` : kommando };
  }
  // En kommando som kan kjøre programmer: «kjor1:<kommando>\0<arbeidsmappe>». Kommandoen står ordrett.
  if (raa.startsWith("kjor1:")) {
    const i = raa.lastIndexOf("\u0000");
    const kommando = i > 0 ? raa.slice("kjor1:".length, i) : raa.slice("kjor1:".length);
    const mappe = i > 0 ? raa.slice(i + 1) : "";
    const vist = kjorTekst(kommando, MAKS_KOMMANDO);
    return {
      navn: `Kommandoen «${vist}»`,
      ikon: "kommando",
      merke: KAN_KJORE_PROGRAMMER,
      detalj: `${synligKommando(kommando)}${mappe ? `\ni ${mappe}` : ""}`,
      // «Vis hele kommandoen» alltid: raden er smal, og navnet kan være kuttet med … selv om teksten er kort.
      hel: synligKommando(kommando),
    };
  }
  if (raa.startsWith("domene:")) return { navn: `Nettstedet ${raa.slice("domene:".length).trim()}`, ikon: "nett" };
  // Filverktøy: «fil:<verktøy>@<arbeidsmappe>». Valget gjelder bare i arbeidsmappen (alltidNokkelFor i src/agent/verktoy.ts).
  const fil = /^fil:([^@]+)@/.exec(raa);
  if (fil) {
    const b = beskrivTillatelse(fil[1]!);
    return { ...b, navn: `${b.navn} i arbeidsmappen` };
  }
  // Claude Code: «mcp__leiv__skriv_fil» er Leivs eget verktøy, «mcp__<kobling>__<navn>» et koblingsverktøy.
  const n = raa.replace(/^mcp__leiv__/, "");
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  const i = n.indexOf("__");
  const navn = mcp ? mcp[2]! : i > 0 ? n.slice(i + 2) : n;
  const kjent = VERKTOY[navn];
  if (kjent) return kjent;
  if (/send.*(e?post|mail)|(e?post|mail).*send/i.test(navn)) return { navn: "Sende e-post", ikon: "epost" };
  if (/^browser_/.test(navn)) return { navn: "Bruke nettleseren", ikon: "nettleser" };
  if (/(kalender|calendar)/i.test(navn)) return { navn: "Bruke kalenderen", ikon: "kalender" };
  return { navn: `Verktøyet «${navn}»`, ikon: "kobling" };
}
