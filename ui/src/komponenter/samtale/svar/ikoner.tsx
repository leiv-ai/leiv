/* Små ikoner for svaret, i samme strekstil som komponenter/Ikoner.tsx. */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { str?: number };

function Strek({ str = 16, children, ...p }: P & { children: React.ReactNode }) {
  return (
    <svg className="ikon" width={str} height={str} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}

export const IkonPrikker = (p: P) => (
  <Strek {...p}>
    <circle cx="5.5" cy="12" r="1.1" fill="currentColor" />
    <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.1" fill="currentColor" />
  </Strek>
);

/** Et lite dokument (foran fil-lenker og i feillinjer). */
export const IkonDokument = (p: P) => (
  <Strek {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
    <path d="M14 3v5h5" />
  </Strek>
);

/** Et bilde (feillinjer for bilder). */
export const IkonBilde = (p: P) => (
  <Strek {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m20.5 16-4.5-4.5L6 19.5" />
  </Strek>
);

/** Panelet «Filer» (dokument med en linje ved siden av), for «Vis i Filer». */
export const IkonVisIFiler = (p: P) => (
  <Strek {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M13 4.5v15M15.5 9h2.5M15.5 12h2.5" />
  </Strek>
);
