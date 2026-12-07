/*
 * Felles for visningene i panelet «Filer»: typene visningene får,
 * tilstandslinjen midt i innholdet og henting av tekst og bytes som beholder det gamle til det nye er klart.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { hentBytes, hentTekst } from "../klient";
import type { Posisjon } from "../kontekst";
import type { Filinfo } from "../typer";
import type { Menypunkt } from "../../komponenter/samtale/svar/Meny";

/** Det visningen melder til verktøylinjen. */
export interface Visningsmeta {
  /** Det som er særegent for typen: «12 lysbilder», «48 linjer», «3 ark», «14 sider». */
  saeregent?: string;
  /** `title` på metalinjen («Gjengitt av Leiv – kan avvike litt fra PowerPoint»). */
  tittel?: string;
  /** «Last ned» som meny i stedet for en lenke (figurer: PNG, SVG, CSV og selve filen). */
  lastNed?: Menypunkt[];
  /** Flere punkter under ⋯ (figurer: «Kopier bilde», HTML i appen: «Lagre bilde»). */
  meny?: Menypunkt[];
}

export interface Visningsprops {
  info: Filinfo;
  oktId: string;
  /** Posisjonen sist filen var åpen (lysbilde, side, rulling, zoom). */
  posisjon: Posisjon;
  settPosisjon(p: Posisjon): void;
  /** Panelet er smalere enn 520 px: stripe under lysbildet i stedet for kolonne. */
  smal: boolean;
  /** Eget skjermbilde på mobil. */
  mobil: boolean;
  settMeta(m: Visningsmeta): void;
  /** Øker ved «Last inn på nytt» og «Prøv igjen». */
  last: number;
  /** Visningen kunne ikke vise filen: panelet viser «Kunne ikke vise filen» med «Prøv igjen». */
  feilet(): void;
}

/** Én linje midt i innholdet, aldri rød. */
export function Tilstandslinje({ tekst, spinner, children, dempet }: { tekst?: ReactNode; spinner?: boolean; children?: ReactNode; dempet?: boolean }) {
  return (
    <div className={`fv-tilstand${dempet ? " dempet" : ""}`} role="status">
      {spinner && <span className="spinner" aria-hidden="true" />}
      {tekst && <span className="fv-tilstand-tekst">{tekst}</span>}
      {children && <span className="fv-tilstand-knapper">{children}</span>}
    </div>
  );
}

/** Spinner, og «Henter …» etter ett sekund. */
export function Henter({ tekst = "Henter …" }: { tekst?: string }) {
  const [lenge, settLenge] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => settLenge(true), 1000);
    return () => clearTimeout(t);
  }, []);
  return <Tilstandslinje spinner tekst={lenge ? tekst : undefined} />;
}


type Hentet<T> = { status: "henter" } | { status: "klar"; verdi: T; url: string } | { status: "feil" };

/**
 * Henter fra den signerte adressen og beholder det gamle svaret til det nye er klart (ingen blinking ved ny versjon).
 * `last` henter på nytt.
 */
function useHentet<T>(info: Filinfo, hent: (info: Filinfo, signal: AbortSignal) => Promise<T>, last: number): Hentet<T> {
  const [h, settH] = useState<Hentet<T>>({ status: "henter" });
  const hentRef = useRef(hent);
  hentRef.current = hent;
  useEffect(() => {
    const k = new AbortController();
    hentRef.current(info, k.signal).then(
      (verdi) => !k.signal.aborted && settH({ status: "klar", verdi, url: info.url }),
      () => !k.signal.aborted && settH((f) => (f.status === "klar" ? f : { status: "feil" })),
    );
    return () => k.abort();
    // Adressen endres med versjonen (?v=).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.url, last]);
  return h;
}

/** Teksten i filen (høyst `maksBytes`, standard 1 MB, med Range over det). */
export function useTekst(info: Filinfo, last: number, maksBytes?: number) {
  return useHentet(info, (i, signal) => hentTekst(i, maksBytes, signal), last);
}

/** Hele filen som bytes (docx, pptx, xlsx). */
export function useBytes(info: Filinfo, last: number) {
  return useHentet(info, (i, signal) => hentBytes(i, signal), last);
}

/** En rad med kontroller for filtypen over innholdet (segment, Bryt linjer, Disposisjon). */
export function Kontrollrad({ children }: { children: ReactNode }) {
  return <div className="fv-kontroller">{children}</div>;
}

/** Segment med to valg («Visning | Kilde», «Lesevisning | Sidevisning»). */
export function Segment<T extends string>({ valg, verdi, sett, etikett }: { valg: [T, string][]; verdi: T; sett: (v: T) => void; etikett: string }) {
  return (
    <div className="segment fv-segment" role="group" aria-label={etikett}>
      {valg.map(([v, tekst]) => (
        <button key={v} type="button" aria-pressed={verdi === v} onClick={() => sett(v)}>
          {tekst}
        </button>
      ))}
    </div>
  );
}

/** Lagrer rulleposisjonen (forsinket) og setter den tilbake når innholdet er tegnet. */
export function useRulling(el: React.RefObject<HTMLElement | null>, posisjon: Posisjon, settPosisjon: (p: Posisjon) => void, klar: boolean) {
  const satt = useRef(false);
  useEffect(() => {
    if (!klar || satt.current || !el.current) return;
    satt.current = true;
    if (posisjon.rulling) el.current.scrollTop = posisjon.rulling;
    // Bare første gang innholdet er klart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klar]);
  useEffect(() => {
    const e = el.current;
    if (!e) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ved = () => {
      clearTimeout(t);
      t = setTimeout(() => settPosisjon({ rulling: Math.round(e.scrollTop) }), 250);
    };
    e.addEventListener("scroll", ved, { passive: true });
    return () => {
      clearTimeout(t);
      e.removeEventListener("scroll", ved);
    };
    // Elementet finnes først når innholdet er klart.
  }, [el, settPosisjon, klar]);
}
