/* Strekikoner i 24 × 24 til Leivs grensesnitt. */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { str?: number };

function Ikon({ str = 18, children, ...p }: P & { children: React.ReactNode }) {
  return (
    <svg width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}

export const IkonPluss = (p: P) => <Ikon {...p}><path d="M12 5v14M5 12h14" /></Ikon>;
export const IkonSamtale = (p: P) => <Ikon {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></Ikon>;
export const IkonFerdighet = (p: P) => <Ikon {...p}><path d="M12 3 4 7v6c0 4 3.4 7.3 8 8 4.6-.7 8-4 8-8V7l-8-4Z" /><path d="m9 12 2 2 4-4" /></Ikon>;
export const IkonKurs = (p: P) => <Ikon {...p}><path d="M2 8.5 12 4l10 4.5-10 4.5L2 8.5Z" /><path d="M6 10.5V15c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5" /><path d="M22 8.5V14" /></Ikon>;
export const IkonLov = (p: P) => <Ikon {...p}><path d="M12 3v18M5 21h14M6 7h12" /><path d="m6 7-3 7a3.5 3.5 0 0 0 6 0L6 7ZM18 7l-3 7a3.5 3.5 0 0 0 6 0l-3-7Z" /></Ikon>;
export const IkonVask = (p: P) => <Ikon {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4M16 20h4" /></Ikon>;
// Strekene er fra Feather 4.29.2 (https://github.com/feathericons/feather/blob/v4.29.2/icons/settings.svg). Lisens: vendor/lisenser/ikoner/Feather-LICENSE.txt.
export const IkonInnstillinger = (p: P) => (
  <Ikon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Ikon>
);
export const IkonMappe = (p: P) => <Ikon {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></Ikon>;
export const IkonFil = (p: P) => <Ikon {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /></Ikon>;
export const IkonSok = (p: P) => <Ikon {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Ikon>;
export const IkonPil = (p: P) => <Ikon {...p}><path d="M12 19V5M5 12l7-7 7 7" /></Ikon>;
export const IkonHoyre = (p: P) => <Ikon {...p}><path d="m9 6 6 6-6 6" /></Ikon>;
export const IkonVenstre = (p: P) => <Ikon {...p}><path d="m15 6-6 6 6 6" /></Ikon>;
export const IkonStopp = (p: P) => <Ikon {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" /></Ikon>;
export const IkonHake = (p: P) => <Ikon {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Ikon>;
export const IkonKryss = (p: P) => <Ikon {...p}><path d="M6 6l12 12M18 6 6 18" /></Ikon>;
export const IkonKopier = (p: P) => <Ikon {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></Ikon>;
export const IkonLas = (p: P) => <Ikon {...p}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Ikon>;
export const IkonLasOpp = (p: P) => <Ikon {...p}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></Ikon>;
export const IkonTerminal = (p: P) => <Ikon {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3M13 15h4" /></Ikon>;
export const IkonChip = (p: P) => <Ikon {...p}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></Ikon>;
export const IkonSky = (p: P) => <Ikon {...p}><path d="M7 18a5 5 0 1 1 .8-9.9A6 6 0 0 1 19 10a4 4 0 0 1 0 8H7Z" /></Ikon>;
export const IkonNokkel = (p: P) => <Ikon {...p}><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M14 9l2 2" /></Ikon>;
export const IkonMeny = (p: P) => <Ikon {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Ikon>;
export const IkonSlett = (p: P) => <Ikon {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Ikon>;
export const IkonStjerne = (p: P) => <Ikon {...p}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" /></Ikon>;
export const IkonBrev = (p: P) => <Ikon {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></Ikon>;
export const IkonListe = (p: P) => <Ikon {...p}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></Ikon>;
export const IkonVerktoy = (p: P) => <Ikon {...p}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5 2.5-2.5Z" /></Ikon>;
export const IkonGlobus = (p: P) => <Ikon {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Ikon>;
export const IkonKalender = (p: P) => <Ikon {...p}><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="M8 14h2M14 14h2M8 17h2" /></Ikon>;
export const IkonKobling = (p: P) => <Ikon {...p}><path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" /></Ikon>;
export const IkonKlokke = (p: P) => <Ikon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Ikon>;
export const IkonEpost = (p: P) => <Ikon {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" /></Ikon>;
export const IkonNettleser = (p: P) => <Ikon {...p}><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="M3 9h18M6.5 6.8h.01M9 6.8h.01" /></Ikon>;
export const IkonSpill = (p: P) => <Ikon {...p}><path d="M8 5.5v13l10-6.5-10-6.5Z" /></Ikon>;
export const IkonPause = (p: P) => <Ikon {...p}><path d="M9 6v12M15 6v12" /></Ikon>;
export const IkonInfo = (p: P) => <Ikon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></Ikon>;
export const IkonHjelp = (p: P) => <Ikon {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 2-2.5 2.3-2.5 4.2M12 16.7h.01" /></Ikon>;
export const IkonAdvarsel = (p: P) => <Ikon {...p}><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4M12 17h.01" /></Ikon>;
export const IkonOpplasting = (p: P) => <Ikon {...p}><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></Ikon>;
export const IkonBinders = (p: P) => <Ikon {...p}><path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-2.8-2.8l7.9-7.9" /></Ikon>;
export const IkonAngre = (p: P) => <Ikon {...p}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></Ikon>;
export const IkonOppdater = (p: P) => <Ikon {...p}><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5" /><path d="M20 4v4.5h-4.5" /></Ikon>;
export const IkonPil2 = (p: P) => <Ikon {...p}><path d="m6 9 6 6 6-6" /></Ikon>;
export const IkonSidepanel = (p: P) => <Ikon {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></Ikon>;
export const IkonSkjold = IkonFerdighet;
/* Koblinger */
export const IkonOye = (p: P) => <Ikon {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></Ikon>;
export const IkonOyeAv = (p: P) => <Ikon {...p}><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></Ikon>;
export const IkonEkstern = (p: P) => <Ikon {...p}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></Ikon>;
export const IkonDatabase = (p: P) => <Ikon {...p}><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" /></Ikon>;
/* Filmene (spilleren) */
export const IkonFullskjerm = (p: P) => <Ikon {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Ikon>;
export const IkonFullskjermAv = (p: P) => <Ikon {...p}><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></Ikon>;
/* Filer (filvisningen): «Last ned», «Forstørr» og «Zoom inn», «Zoom ut», «Spør Leiv om filen» */
export const IkonLastNed = (p: P) => <Ikon {...p}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Ikon>;
export const IkonForstorr = (p: P) => <Ikon {...p}><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5M11 8v6M8 11h6" /></Ikon>;
export const IkonZoomUt = (p: P) => <Ikon {...p}><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5M8 11h6" /></Ikon>;
export const IkonSporLeiv = (p: P) => <Ikon {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /><path d="M12 9v6M9 12h6" /></Ikon>;
/* Figurer og visninger: en linje i et diagram */
export const IkonFigur = (p: P) => <Ikon {...p}><path d="M4 4v16h16" /><path d="m7.5 14.5 3.5-4 3 2.5 5-6" /></Ikon>;
/* «Om meg» og minnet: et bokmerke */
export const IkonBokmerke = (p: P) => <Ikon {...p}><path d="M6.5 4h11v16.5L12 16.8l-5.5 3.7V4Z" /></Ikon>;
