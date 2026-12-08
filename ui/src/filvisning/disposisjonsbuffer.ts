/**
 * Husker disposisjonene grensesnittet har hentet (per samtale, fil og versjon), så et lysbildekort ikke spør serveren på
 * nytt hver gang det blir synlig. Svarer serveren at filen ikke kan leses (for stor, feil type, ødelagt eller for treg å
 * lese), huskes også det. Mislykkes selve kallet (nettverket, en annen feil fra serveren), glemmes det, så neste visning
 * prøver igjen.
 */

/** Svar fra serveren som gjelder selve filen, og som blir det samme om grensesnittet spør igjen. */
const VARIGE_FEIL = new Set([413, 415, 422]);

const varig = (e: unknown) => {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === "number" && VARIGE_FEIL.has(status);
};

export type Disposisjonsbuffer<T> = (nokkel: string, hent: () => Promise<T>) => Promise<T | undefined>;

export function lagDisposisjonsbuffer<T>(maks = 40): Disposisjonsbuffer<T> {
  const husket = new Map<string, Promise<T | undefined>>();
  return (nokkel, hent) => {
    let p = husket.get(nokkel);
    if (!p) {
      p = hent().catch((e: unknown) => {
        if (!varig(e)) husket.delete(nokkel);
        return undefined;
      });
      husket.set(nokkel, p);
      if (husket.size > maks) husket.delete(husket.keys().next().value!);
    }
    return p;
  };
}
