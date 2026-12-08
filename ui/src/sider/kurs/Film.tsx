import { Component, Suspense, lazy, type ReactNode } from "react";
import type { Snuttinfo } from "../../api";

/** Spilleren lastes først når en modul med film åpnes (egen fil i bygget). */
const SnuttSpiller = lazy(() => import("../../snutt/SnuttSpiller"));

/** Rammen 16:9 mens spilleren lastes, eller én rolig linje når filmen ikke kan vises. */
export function FilmPlassholder({ tekst }: { tekst?: string }) {
  return (
    <div className="ku-film-plass" aria-busy={tekst ? undefined : true}>
      {tekst ? <span>{tekst}</span> : <span className="spinner" aria-label="Laster filmen" />}
    </div>
  );
}

/** Feiler lastingen av spilleren (for eksempel en gammel fil etter oppdatering), står resten av modulen likevel. */
class Feilgrense extends Component<{ children: ReactNode }, { feil: boolean }> {
  state = { feil: false };
  static getDerivedStateFromError() {
    return { feil: true };
  }
  render() {
    return this.state.feil ? <FilmPlassholder tekst="Filmen kunne ikke lastes. Last inn siden på nytt." /> : this.props.children;
  }
}

/**
 * En film i modulteksten. Over spilleren står ingenting: tittelen står i tittelkortet, og spilleren har selv
 * «Film 1 av 2 · 1 min 35 s» i aria-label. `neste` er neste film i modulen.
 */
export function Film({ info, overtittel, teller, neste }: {
  info: Snuttinfo;
  overtittel: string;
  teller: string;
  neste?: { tittel: string; ga: () => void };
}) {
  return (
    <div className="ku-film" id={`film-${info.id}`} tabIndex={-1}>
      {info.mangler ? (
        <FilmPlassholder tekst="Filmen er ikke klar ennå." />
      ) : (
        <Feilgrense>
          <Suspense fallback={<FilmPlassholder />}>
            <SnuttSpiller id={info.id} overtittel={overtittel} teller={teller} neste={neste} />
          </Suspense>
        </Feilgrense>
      )}
    </div>
  );
}

/** Ruller til en film og gir den fokus, så tastaturet og hurtigtastene virker der («Neste film ›»). */
export function gaTilFilm(id: string) {
  const el = document.getElementById(`film-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  const figur = el.querySelector<HTMLElement>("figure, [tabindex]") ?? el;
  figur.focus({ preventScroll: true });
}
