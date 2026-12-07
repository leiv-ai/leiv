/* «Last ned Ollama for meg» og «Installer Ollama og NB Borealis for meg» (Mac og Windows). Serveren laster ned Ollamas
   egen utgivelse fra GitHub, kontrollerer kontrollsummen og signaturen og installerer uten administratorrettigheter
   (src/ollamanedlasting.ts). Når Ollama svarer, kjører `etterpa` (for eksempel nedlastingen av NB Borealis).
   På Linux, og ved en feil, vises lenken til ollama.com. Tekstene står i ../ollamanedlasting.ts. */
import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { api, type Status } from "../api";
import { Fremdrift } from "./Felles";
import {
  kanAvbryte,
  mengdetekst,
  nesteTilstand,
  OLLAMA_SIDE,
  OLLAMATEKSTER,
  prosenttekst,
  START,
  storrelsestekst,
  type Ollamahendelse,
  type Ollamatilstand,
} from "../ollamanedlasting";

export type Ollamainstruks = Status["ollama"]["instruks"];

/*
 * Nedlastingen bor utenfor komponentene (én om gangen, som på serveren). Den fortsetter når brukeren bytter side eller
 * trinn, og alle steder som viser knappen, viser den samme fremdriften. Ellers ville et nytt trykk etter et sidebytte
 * møtt «Leiv laster allerede ned Ollama».
 */
let felles: Ollamatilstand = START;
let kontroll: AbortController | null = null;
const lyttere = new Set<() => void>();
function sett(t: Ollamatilstand) {
  felles = t;
  for (const l of lyttere) l();
}
const abonner = (l: () => void) => {
  lyttere.add(l);
  return () => void lyttere.delete(l);
};

/**
 * Starter nedlastingen. `bestilt` sier om NB Borealis skal lastes ned etterpå, så alle steder viser riktig tekst.
 * Når `etterpa` er ferdig, settes tilstanden tilbake: stopper Ollama senere i økten, skal knappen vises igjen, ikke en
 * gammel «Ollama er klar».
 */
async function startNedlasting(etterpa?: () => unknown, bestilt: "ollama" | "begge" = "ollama"): Promise<boolean> {
  if (kontroll) return false;
  const k = new AbortController();
  kontroll = k;
  sett({ fase: "arbeider", andel: null, tekst: "Gjør klar …", bestilt });
  try {
    await api.strom<Ollamahendelse>("/ollama/last-ned", {}, (h) => sett(nesteTilstand(felles, h)), k.signal);
    if (felles.fase === "arbeider") sett({ ...felles, fase: "feil", andel: null, feil: OLLAMATEKSTER.stoppet, lenke: OLLAMA_SIDE });
  } catch (e) {
    sett(
      k.signal.aborted
        ? { ...START, tekst: OLLAMATEKSTER.avbrutt }
        : { fase: "feil", andel: null, tekst: "", bestilt, feil: (e as Error).message || OLLAMATEKSTER.ukjentFeil, lenke: OLLAMA_SIDE },
    );
  } finally {
    kontroll = null;
  }
  if (felles.fase !== "ferdig") return false;
  const ferdig = felles;
  try {
    await etterpa?.();
  } catch (e) {
    // Ollama er klar, men det som skulle skje etterpå (for eksempel å oppdatere siden) feilet. Vis feilen i panelet.
    if (felles === ferdig) sett({ fase: "feil", andel: null, tekst: "", feil: `${OLLAMATEKSTER.klar} ${(e as Error).message || OLLAMATEKSTER.stoppet}` });
    return true;
  }
  if (felles === ferdig) sett(START);
  return true;
}

/** Nedlastingen av Ollama: tilstanden, start (med det som skal skje etterpå) og avbryt. */
export function useLastNedOllama() {
  const tilstand = useSyncExternalStore(abonner, () => felles, () => felles);
  // Avbryt lukker forbindelsen. Serveren stopper da og rydder bort det som var lastet ned.
  const avbryt = useCallback(() => kontroll?.abort(), []);
  return { tilstand, start: startNedlasting, avbryt, arbeider: tilstand.fase === "arbeider" };
}

export type Ollamanedlasting = ReturnType<typeof useLastNedOllama>;

/** Fremdriften med prosent, «75 av 234 MB» og Avbryt (ikke mens installasjonsprogrammet kjører). */
export function Ollamafremdrift({ n }: { n: Ollamanedlasting }) {
  const t = n.tilstand;
  const mengde = mengdetekst(t.lastet, t.totalt);
  return (
    <div className="lno-fremdrift" aria-live="polite">
      {t.andel === null ? <span className="spinner" aria-hidden="true" /> : <Fremdrift andel={t.andel} nordlys etikett="Laster ned Ollama" />}
      <span className="lno-status">
        <span>{t.tekst}</span>
        {t.andel !== null && (
          <span className="tall lno-mengde">
            {prosenttekst(t.andel)}
            {mengde ? ` · ${mengde}` : ""}
          </span>
        )}
        {t.steg === "installerer" && <span className="lno-dempet">{OLLAMATEKSTER.installerer}</span>}
      </span>
      {kanAvbryte(t) && (
        <button type="button" className="knapp liten" onClick={n.avbryt}>
          {OLLAMATEKSTER.avbryt}
        </button>
      )}
    </div>
  );
}

/**
 * Knappen, forklaringen, fremdriften og feilen. `borealis` gjør knappen til «Installer Ollama og NB Borealis for meg»
 * og nevner størrelsen på Borealis; `etterpa` starter da nedlastingen av Borealis når Ollama svarer. Teksten under
 * nedlastingen følger det brukeren bestilte (`tilstand.bestilt`), også når den vises et annet sted enn knappen hun trykket på.
 */
export function LastNedOllamaVisning({ n, instruks, borealis, etterpa, ekstra, andre, klasse = "", forklaring = OLLAMATEKSTER.hvaErOllama }: {
  n: Ollamanedlasting;
  instruks: Ollamainstruks;
  borealis?: { variant: "4b" | "27b"; nedlastingGB: number };
  etterpa?: () => unknown;
  /** Flere knapper på samme linje (for eksempel «Ikke nå»). */
  ekstra?: ReactNode;
  /** Innholdet under «Andre måter» (Homebrew, winget og «sjekk igjen»). Lenken til ollama.com står der alltid. */
  andre?: ReactNode;
  klasse?: string;
  forklaring?: string;
}) {
  const t = n.tilstand;
  if (!instruks.lastNedForDeg) {
    // Linux: Leiv installerer ikke selv. Brukeren følger veiledningen fra Ollama.
    return (
      <div className={`lno ${klasse}`}>
        <p className="lno-tekst">{forklaring}</p>
        <p className="lno-tekst">{instruks.manuelt}</p>
        <div className="lno-handling">
          <a className="knapp primar liten" href={instruks.lenke} target="_blank" rel="noreferrer">
            Last ned Ollama
          </a>
          {ekstra}
        </div>
        {andre && <div className="lno-handling">{andre}</div>}
      </div>
    );
  }
  const knapp = borealis ? OLLAMATEKSTER.knappBegge : OLLAMATEKSTER.knappOllama;
  // Under nedlastingen: det som faktisk er bestilt. Ellers det denne knappen vil laste ned.
  const visBorealis = t.fase === "arbeider" ? (t.bestilt === "begge" ? borealis : undefined) : borealis;
  const toTrinn = t.fase === "arbeider" && t.bestilt === "begge";
  return (
    <div className={`lno ${klasse}`}>
      <p className="lno-tekst">{forklaring}</p>
      <p className="lno-tekst">
        {storrelsestekst(instruks.lastNedForDeg.omtrentlig, instruks.lastNedForDeg.gb, visBorealis)} {OLLAMATEKSTER.avbrytes} {visBorealis ? OLLAMATEKSTER.personvern : ""}
      </p>
      <p className="lno-tekst lno-dempet">{OLLAMATEKSTER.kontroll}</p>
      {t.fase === "arbeider" ? (
        <>
          {toTrinn && <p className="lno-tekst lno-trinn">{OLLAMATEKSTER.trinn1}</p>}
          <Ollamafremdrift n={n} />
        </>
      ) : (
        <div className="lno-handling">
          {t.fase !== "ferdig" && (
            <button type="button" className="knapp primar" onClick={() => void n.start(etterpa, borealis ? "begge" : "ollama")}>
              {knapp}
            </button>
          )}
          {ekstra}
        </div>
      )}
      {t.fase === "klar" && t.tekst && <p className="lno-tekst lno-dempet">{t.tekst}</p>}
      {t.fase === "ferdig" && <p className="lno-tekst lno-dempet">{t.tekst}</p>}
      {t.fase === "feil" && (
        <p className="lno-feil" role="alert">
          {t.feil}{" "}
          {t.lenke && (
            <a href={t.lenke} target="_blank" rel="noreferrer">
              {OLLAMATEKSTER.reserve}
            </a>
          )}
        </p>
      )}
      {t.fase !== "arbeider" && (
        <details className="lno-andre">
          <summary>{OLLAMATEKSTER.andreMater}</summary>
          <div className="lno-handling">
            <a className="knapp liten" href={instruks.lenke} target="_blank" rel="noreferrer">
              Last ned fra ollama.com
            </a>
            {andre}
          </div>
        </details>
      )}
    </div>
  );
}

/** Kroken og visningen sammen. */
export function LastNedOllama(props: Omit<Parameters<typeof LastNedOllamaVisning>[0], "n">) {
  return <LastNedOllamaVisning n={useLastNedOllama()} {...props} />;
}
