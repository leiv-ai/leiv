/*
 * Bilde i svaret. Plassen holdes av med riktig sideforhold fra
 * oppslaget (bredde og høyde), så siden ikke hopper mens bildet hentes. Hvit bakgrunn i begge temaer, høyst
 * spaltebredden og 480 px høyt (60 % av skjermhøyden på mobil), og små bilder i egen størrelse. Bildeteksten er
 * tittelen fra Markdown og filnavnet som lenke til Filer. Verktøylinjen (Forstørr, Vis i Filer, ⋯) vises ved peker
 * eller fokus. Feil er én dempet linje, aldri et ødelagt bilde.
 */
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties } from "react";
import { useFil, useFilvisning } from "../../../filvisning/kontekst";
import { medGrunnmappe, oppslag } from "../../../filvisning/oppslag";
import type { Filinfo } from "../../../filvisning/typer";
import { IkonForstorr } from "../../Ikoner";
import { kopierBilde } from "./filhandlinger";
import { Filkort, filmeny, forStortBilde, forStortTekst, navnFraStreng } from "./Filkort";
import { IkonBilde, IkonVisIFiler } from "./ikoner";
import type { Lysboksbilde } from "./Lysboks";
import { Flerevalg } from "./Meny";
import { IkonKopier } from "../../Ikoner";
import { visningsnavn } from "../../../filvisning/filtyper";

// Lysboksen lastes først når noen trykker Forstørr (holder hovedbunten liten).
const Lysboks = lazy(() => import("./Lysboks").then((m) => ({ default: m.Lysboks })));

/** Bildene som står i svaret, så Forstørr kan bla mellom dem (i rekkefølgen på siden). */
const figurer = new WeakMap<HTMLElement, Lysboksbilde>();

function bildeneISvaret(figur: HTMLElement): { bilder: Lysboksbilde[]; start: number } {
  const svar = figur.closest(".logg-tur") ?? figur.closest(".svar-markdown") ?? figur;
  const bilder: Lysboksbilde[] = [];
  let start = 0;
  for (const el of svar.querySelectorAll<HTMLElement>("figure.svar-figur")) {
    const b = figurer.get(el);
    if (!b) continue;
    if (el === figur) start = bilder.length;
    bilder.push(b);
  }
  return { bilder, start };
}

/** Holder den forrige adressen til den nye er lastet, så en ny versjon ikke blinker. */
function useStabilAdresse(url: string | undefined): string | undefined {
  const [vist, settVist] = useState(url);
  useEffect(() => {
    if (!url || url === vist) return;
    if (!vist) {
      settVist(url);
      return;
    }
    let aktiv = true;
    const forhand = new Image();
    forhand.onload = forhand.onerror = () => {
      if (aktiv) settVist(url);
    };
    forhand.src = url;
    return () => {
      aktiv = false;
    };
  }, [url, vist]);
  return url ? vist : undefined;
}

export interface BildeProps {
  /** Stien slik modellen skrev den. */
  ra: string;
  /** Tittelen fra Markdown (`"Figur 1: …"`) blir bildeteksten. */
  tittel?: string;
  alt?: string;
  /** Turen pågår: et bilde som ikke finnes ennå, viser «Venter på …». */
  arbeider?: boolean;
  grunnmappe?: string;
}

export function Bilde({ ra, tittel, alt, arbeider, grunnmappe }: BildeProps) {
  const fv = useFilvisning();
  const fil = useFil(ra, grunnmappe);
  const navn = visningsnavn(fil.info?.navn ?? navnFraStreng(ra));
  const venter = arbeider ?? fv.arbeider;

  // Uten samtale (standardkonteksten) kan ingenting slås opp: vis et vanlig filkort.
  if (!fv.oktId) return <Filkort ra={ra} grunnmappe={grunnmappe} />;
  if (fil.status === "henter") {
    return (
      <figure className="svar-figur henter" aria-hidden="true">
        <div className="svar-bilde tom" />
      </figure>
    );
  }
  if (fil.status === "feil") {
    if (fil.feil === "ugyldig") return <span>{alt || navn}</span>;
    if ((fil.feil === "finnes-ikke" || fil.feil === "ikke-fil") && venter) {
      return (
        <figure className="svar-figur venter">
          <div className="svar-bilde tom" />
          <figcaption className="svar-figurtekst">
            <span className="spinner" aria-hidden="true" />
            Venter på {navn}
          </figcaption>
        </figure>
      );
    }
    const tekst =
      fil.feil === "finnes-ikke" || fil.feil === "ikke-fil"
        ? `Finner ikke ${navn}`
        : fil.feil === "utenfor"
          ? "Ligger utenfor arbeidsmappen"
          : fil.feil === "sperret"
            ? "Kan ikke vise denne filen"
            : "Kunne ikke vise filen";
    return <Bildefeil tekst={tekst} />;
  }
  const info = fil.info!;
  if (info.visning !== "bilde") return <Filkort ra={ra} grunnmappe={grunnmappe} />;
  if (forStortBilde(info)) return <Filkort ra={ra} grunnmappe={grunnmappe} merknad={forStortTekst(info.storrelse)} />;
  return <Figur ra={ra} info={info} tittel={tittel} alt={alt} grunnmappe={grunnmappe} />;
}

export function Bildefeil({ tekst }: { tekst: string }) {
  return (
    <span className="svar-bildefeil" role="note">
      <IkonBilde str={16} />
      <span>{tekst}</span>
    </span>
  );
}

function Figur({ ra, info, tittel, alt, grunnmappe }: { ra: string; info: Filinfo; tittel?: string; alt?: string; grunnmappe?: string }) {
  const fv = useFilvisning();
  const figur = useRef<HTMLElement>(null);
  const forstorrKnapp = useRef<HTMLButtonElement>(null);
  const [lysboks, settLysboks] = useState<{ bilder: Lysboksbilde[]; start: number } | null>(null);
  const [feiletUrl, settFeiletUrl] = useState<string>();
  const src = useStabilAdresse(info.url);
  const altTekst = alt?.trim() || `Bilde: ${visningsnavn(info.navn)}`;

  useEffect(() => {
    const el = figur.current;
    if (!el) return;
    figurer.set(el, { info, tittel: tittel || undefined, alt: altTekst });
  });

  const forstorr = () => {
    const el = figur.current;
    if (!el) return;
    // Fokus går tilbake til Forstørr når lysboksen lukkes, også når den ble åpnet med et klikk på bildet.
    if (!el.contains(document.activeElement)) forstorrKnapp.current?.focus({ preventScroll: true });
    settLysboks(bildeneISvaret(el));
  };

  if (src && feiletUrl === src) return <Bildefeil tekst="Kunne ikke vise filen" />;

  const kjentMal = Boolean(info.bredde && info.hoyde);
  const stil = kjentMal
    ? ({ "--andel": info.bredde! / info.hoyde!, "--bredde": `${info.bredde}px`, aspectRatio: `${info.bredde} / ${info.hoyde}` } as CSSProperties)
    : undefined;

  return (
    <figure ref={figur} className="svar-figur" data-svar-bilde={ra}>
      <div className="svar-bilde-ramme" style={stil}>
        <div className={`svar-bilde${kjentMal ? "" : " ukjent-mal"}`}>
          {src && (
            <img
              src={src}
              alt={altTekst}
              width={info.bredde}
              height={info.hoyde}
              loading="lazy"
              decoding="async"
              draggable={false}
              ref={(img) => {
                // Fra minnet (samme adresse som før): vis uten inntoning, så bildet ikke blinker.
                if (img?.complete && img.naturalWidth) img.classList.add("lastet");
              }}
              onLoad={(e) => e.currentTarget.classList.add("lastet")}
              onError={() => {
                settFeiletUrl(src);
                if (fv.oktId) oppslag.feilet(fv.oktId, medGrunnmappe(grunnmappe, ra));
              }}
              onClick={forstorr}
            />
          )}
        </div>
        <div className="svar-bilde-verktoy">
          <button ref={forstorrKnapp} type="button" className="knapp tekst ikonknapp liten svar-ikonknapp" aria-label="Forstørr" title="Forstørr" onClick={forstorr}>
            <IkonForstorr str={17} />
          </button>
          <button type="button" className="knapp tekst ikonknapp liten svar-ikonknapp" aria-label="Vis i Filer" title="Vis i Filer" onClick={() => fv.vis(info)}>
            <IkonVisIFiler str={17} />
          </button>
          <Flerevalg
            punkter={filmeny(info, fv.oktId, {
              ekstra: [{ etikett: "Kopier bilde", ikon: <IkonKopier str={16} />, gjor: () => kopierBilde(info) }],
              sporLeiv: () => fv.sporLeiv(info),
              sporEtikett: "Spør Leiv om bildet",
            })}
          />
        </div>
      </div>
      <figcaption className="svar-figurtekst">
        {tittel && <span className="svar-figurtittel">{tittel}</span>}
        <button type="button" className="svar-fillenke svar-filnavn" title="Vis i Filer" onClick={() => fv.vis(info)}>
          {visningsnavn(info.navn)}
        </button>
      </figcaption>
      {lysboks && lysboks.bilder.length > 0 && (
        <Suspense fallback={null}>
          <Lysboks bilder={lysboks.bilder} start={lysboks.start} lukk={() => settLysboks(null)} vis={fv.vis} />
        </Suspense>
      )}
    </figure>
  );
}
