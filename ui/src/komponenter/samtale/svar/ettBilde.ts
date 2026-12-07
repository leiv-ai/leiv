/*
 * «Hvert bilde vises stort én gang per samtale». Første forekomst av en sti i
 * hele samtalen blir et bilde, og senere forekomster blir en fil-lenke. Ren TS, så testene kan bruke den i Node.
 */
import { lokaleBilder } from "../../../markdown";

/** Stien slik den sammenlignes: dekodet, `/` i stedet for `\`, uten `<…>` og `./`, og med små bokstaver. */
export function normaliserBildesti(sti: string): string {
  let s = sti.trim();
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Et løst %-tegn: bruk stien som den står.
  }
  s = s.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  return s.toLocaleLowerCase("nb");
}

/**
 * Nøklene `"<tekstindeks>:<bildeindeks>"` for første forekomst av hvert bilde i tekstene (i samtalens rekkefølge).
 * Bildeindeksen er rekkefølgen i teksten, som `data-nr` i markdown.ts.
 */
export function forsteBilder(tekster: readonly string[]): Set<string> {
  const sett = new Set<string>();
  const ut = new Set<string>();
  tekster.forEach((tekst, t) => {
    lokaleBilder(tekst).forEach((sti, b) => {
      const n = normaliserBildesti(sti);
      if (sett.has(n)) return;
      sett.add(n);
      ut.add(`${t}:${b}`);
    });
  });
  return ut;
}

/** Fordeler nøklene fra `forsteBilder` på tekstene: for hver tekst, bildeindeksene som skal vises stort. */
export function perTekst(nokler: ReadonlySet<string>, antallTekster: number, forskyvning = 0): Set<number>[] {
  const ut = Array.from({ length: antallTekster }, () => new Set<number>());
  for (const n of nokler) {
    const [t, b] = n.split(":").map(Number);
    const i = t - forskyvning;
    if (i >= 0 && i < antallTekster) ut[i].add(b);
  }
  return ut;
}
