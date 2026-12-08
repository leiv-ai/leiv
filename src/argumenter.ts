/**
 * Tolker argumentene til «leiv» (src/cli.ts). Ligger for seg, så den kan testes uten å starte kommandolinjen.
 */

/** Valg som tar en verdi («--port 4791»). */
export const VERDIVALG = ["port", "modell", "mappe", "stil"] as const;
/** Valg uten verdi. */
export const FLAGG = ["ikke-apne", "full", "nynorsk", "utvikling", "skrivebord", "godta"] as const;

const HJELP = new Set(["--help", "-h", "--hjelp"]);
const erVerdivalg = (a: string | undefined) => Boolean(a?.startsWith("--") && (VERDIVALG as readonly string[]).includes(a.slice(2)));
const VERSJON = new Set(["--version", "-v", "-V", "--versjon"]);

/** Argumentene som ikke er valg (og ikke verdien til et valg). */
export function posisjonelle(args: readonly string[]): string[] {
  const ut: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      if (erVerdivalg(a)) i++;
      continue;
    }
    ut.push(a);
  }
  return ut;
}

export interface Tolkning {
  kommando: string;
  resten: string[];
  /** Et valg som ikke finnes, for eksempel «--hjlep». Da skal «leiv» ikke starte, men vise hjelpen. */
  ukjentValg?: string;
}

/**
 * Finner kommandoen. «--help», «-h», «--version» og «-v» gjelder uansett hvor de står, så «leiv --help» viser hjelpen
 * i stedet for å starte Leiv. Uten kommando er den «start». Ukjente valg som begynner med «--» meldes tilbake, slik at
 * en skrivefeil ikke starter serveren.
 */
export function tolkArgumenter(args: readonly string[]): Tolkning {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (erVerdivalg(a)) {
      i++; // verdien til valget, for eksempel «--mappe -h» (en mappe som heter «-h»)
      continue;
    }
    if (HJELP.has(a)) return { kommando: "hjelp", resten: [] };
    if (VERSJON.has(a)) return { kommando: "versjon", resten: [] };
  }
  const ukjentValg = args.find((a, i) => {
    if (!a.startsWith("--")) return false;
    const navn = a.slice(2);
    if ((FLAGG as readonly string[]).includes(navn) || erVerdivalg(a)) return false;
    // Verdien til et valg kan begynne med «--» («--stil --x» er en feil, men ikke et ukjent valg).
    return !erVerdivalg(args[i - 1]);
  });
  const [kommando = "start", ...resten] = posisjonelle(args);
  return ukjentValg ? { kommando, resten, ukjentValg } : { kommando, resten };
}
