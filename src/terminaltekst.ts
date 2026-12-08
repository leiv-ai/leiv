/**
 * Tekst som «leiv kjor» skriver i terminalen. Terminalen tolker styretegn (vognretur, sletting av linjen, flytting av
 * markøren) i stedet for å vise dem, og tegn som snur retningen på teksten, endrer rekkefølgen tegnene vises i. Leiv
 * skriver derfor slike tegn som en kode (⟨CR⟩, ⟨U+001B⟩), så det som står i terminalen, er det som blir kjørt.
 *
 * Spørsmålet før en handling (`terminalsporsmal`) følger de samme reglene som kortet i arbeidsflaten
 * (ui/src/usynligetegn.ts): tegn som vanligvis ikke synes (`USYNLIGE_TEGN` i src/agent/verktoy.ts), tegn som ligner på
 * tegn skallet bruker (`FORVEKSLINGSTEGN`), og tegn som ser ut som vanlige bokstaver eller tall, men er andre tegn
 * (`alfabettreff`), står som en kode, med en linje som sier hvorfor. Linjeskift i kommandoen står som ⏎, og en linje
 * sier fra når kommandoen slutter med \.
 */
import { FORVEKSLINGSTEGN_KILDE, USYNLIGE_TEGN_KILDE, alfabettreff, fortsetterLinjen } from "./agent/verktoy.js";

/**
 * Styretegn (unntatt tabulator og linjeskift, og \r rett før linjeskift) og tegn som snur retningen på teksten. Gjelder
 * svaret fra modellen og statuslinjene, der vanlige usynlige tegn (som mellomrom uten linjeskift) får stå.
 */
const STYRETEGN = /(?![\t\n])(?!\r\n)[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu;

/** Koden et tegn vises med: ⟨CR⟩ for \r, ⟨TAB⟩ for tabulator, ellers ⟨U+001B⟩. Som `usynligNavn` i ui/src/usynligetegn.ts. */
export function tegnkode(tegn: string): string {
  if (tegn === "\r") return "⟨CR⟩";
  if (tegn === "\t") return "⟨TAB⟩";
  return `⟨U+${(tegn.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;
}

/** Teksten med styretegn og tegn som snur retningen skrevet som en kode, for svaret fra modellen og statuslinjer. */
export function utenStyretegn(tekst: string): string {
  return tekst.replace(STYRETEGN, tegnkode);
}

/** Linjene under spørsmålet som sier hvorfor noe står som en kode (språkvasket, se sprakvask.json). */
export const TERMINALMERKNAD = {
  usynligKommando: "Kommandoen har tegn som vanligvis ikke synes. Her er de merket med ⟨ ⟩.",
  usynligTekst: "Teksten har tegn som vanligvis ikke synes. Her er de merket med ⟨ ⟩.",
  forveksling: "Kommandoen inneholder tegn som ligner på tegn skallet bruker, men skallet tolker dem som vanlige tegn. Her står de som en kode, for eksempel ⟨U+2216⟩.",
  alfabet: "Kommandoen inneholder tegn som ser ut som vanlige bokstaver eller tall, men som er andre tegn. Her står de som en kode, for eksempel ⟨U+0456⟩.",
  linjeskift: "Kommandoen slutter med \\. Noen skall leser det som at linjen fortsetter, og da gjør kommandoen noe annet enn det ser ut som. Linjeskift er vist som ⏎.",
} as const;

type Bytte = { start: number; lengde: number; med: string };

/** Bytter ut tegnene i `byttes` (sortert, og de første vinner når to overlapper). */
function medBytter(tekst: string, byttes: Bytte[]): string {
  byttes.sort((a, b) => a.start - b.start);
  let ut = "";
  let fra = 0;
  for (const b of byttes) {
    if (b.start < fra) continue;
    ut += tekst.slice(fra, b.start) + b.med;
    fra = b.start + b.lengde;
  }
  return ut + tekst.slice(fra);
}

const usynlige = (tekst: string): Bytte[] =>
  [...tekst.matchAll(new RegExp(USYNLIGE_TEGN_KILDE, "gu"))].map((m) => ({ start: m.index, lengde: m[0].length, med: tegnkode(m[0]) }));

/** Teksten rundt kommandoen: tegn som vanligvis ikke synes, står som en kode. */
function vanligTekst(tekst: string): { tekst: string; usynlig: boolean } {
  const treff = usynlige(tekst);
  return { tekst: medBytter(tekst, treff), usynlig: treff.length > 0 };
}

/** Kommandoen med de samme reglene som kortet, og hvilke merknader den trenger. */
function kommandotekst(kommando: string): { tekst: string; usynlig: boolean; forveksling: boolean; alfabet: boolean } {
  const usynlig = usynlige(kommando);
  const forveksling = [...kommando.matchAll(new RegExp(FORVEKSLINGSTEGN_KILDE, "gu"))].map((m) => ({ start: m.index, lengde: m[0].length, med: tegnkode(m[0]) }));
  const alfabet = alfabettreff(kommando).map((t) => ({ ...t, med: tegnkode(kommando.slice(t.start, t.start + t.lengde)) }));
  const mellomrom = [...kommando.matchAll(/[\t\n]/g)].map((m) => ({ start: m.index, lengde: 1, med: m[0] === "\n" ? "⏎\n" : tegnkode(m[0]) }));
  // Usynlige tegn først, så de står som en kode selv om et annet treff overlapper.
  const tekst = medBytter(kommando, [...usynlig, ...mellomrom, ...forveksling, ...alfabet]);
  return { tekst, usynlig: usynlig.length > 0, forveksling: forveksling.length > 0, alfabet: alfabet.length > 0 };
}

/**
 * Spørsmålet «leiv kjor» stiller før en handling. `kommando` er kommandoen handlingen kjører (`kommando` i kjor_kommando,
 * `command` i Bash), som står i `beskrivelse`. Svaret har aldri styretegn: alt som ikke synes eller kan forveksles, står
 * som en kode, og `merknader` sier hvorfor.
 */
export function terminalsporsmal(beskrivelse: string, kommando?: string): { tekst: string; merknader: string[] } {
  // «Kjøre kommandoen: …»: kommandoen står rett etter kolonet (et kort kommandoord kan også finnes tidligere i teksten).
  const etterKolon = beskrivelse.indexOf(": ") + 2;
  const i = !kommando ? -1 : etterKolon >= 2 && beskrivelse.startsWith(kommando, etterKolon) ? etterKolon : beskrivelse.indexOf(kommando);
  if (!kommando || i < 0) {
    const v = vanligTekst(beskrivelse);
    return { tekst: v.tekst, merknader: v.usynlig ? [TERMINALMERKNAD.usynligTekst] : [] };
  }
  const for_ = vanligTekst(beskrivelse.slice(0, i));
  const etter = vanligTekst(beskrivelse.slice(i + kommando.length));
  const k = kommandotekst(kommando);
  const merknader: string[] = [];
  if (k.usynlig) merknader.push(TERMINALMERKNAD.usynligKommando);
  else if (for_.usynlig || etter.usynlig) merknader.push(TERMINALMERKNAD.usynligTekst);
  if (k.forveksling) merknader.push(TERMINALMERKNAD.forveksling);
  if (k.alfabet) merknader.push(TERMINALMERKNAD.alfabet);
  if (fortsetterLinjen(kommando)) merknader.push(TERMINALMERKNAD.linjeskift);
  return { tekst: for_.tekst + k.tekst + etter.tekst, merknader };
}

/** Kommandoen i en godkjenning: `kommando` (kjor_kommando) eller `command` (Bash, Monitor og PowerShell fra Claude Code). */
export function kommandoIGodkjenning(input: Record<string, unknown>): string | undefined {
  const k = input.kommando ?? input.command;
  return typeof k === "string" && k ? k : undefined;
}
