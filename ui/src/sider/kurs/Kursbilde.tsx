/*
 * Illustrasjonene i Lær (5): én SVG per modul og retning i
 * assets/laer/, laget av scripts/laer-illustrasjoner.mjs. Fila har to utsnitt: #miniatyr (3:2) og #kort (2:1). Hele fila
 * står i båndet på modulsiden.
 *
 * SVG-ene er egne filer (vite.config.ts bygger dem aldri inn som data:), så utsnittene virker. Alle bildene er pynt:
 * alt="" og aria-hidden.
 */
import type { ReactNode } from "react";

const FILER = import.meta.glob<string>("../../assets/laer/*.svg", { query: "?url", import: "default", eager: true });
const ADRESSER = new Map(Object.entries(FILER).map(([sti, adresse]) => [sti.slice(sti.lastIndexOf("/") + 1, -4), adresse]));

/** Adressen til illustrasjonen for en modul eller retning, eller reservebildet (standard.svg) når den mangler. */
export function illustrasjon(id: string): string {
  return ADRESSER.get(id) ?? ADRESSER.get("standard") ?? "";
}

/** Modulens motiv i et lite bilde på natthimmelen (modulraden og «Neste»). */
export function Miniatyr({ id, klasse = "ku-miniatyr", bredde = 72, hoyde = 48, children }: {
  id: string;
  klasse?: string;
  bredde?: number;
  hoyde?: number;
  /** Nummeret eller haken øverst til venstre (modulraden). */
  children?: ReactNode;
}) {
  return (
    <span className={`${klasse} ku-nattbilde`} aria-hidden="true">
      <img src={`${illustrasjon(id)}#miniatyr`} alt="" aria-hidden="true" width={bredde} height={hoyde} decoding="async" />
      {children}
    </span>
  );
}

/** Hele illustrasjonen til høyre i båndet på modulsiden. */
export function Bandmotiv({ id }: { id: string }) {
  return <img className="ku-band-motiv" src={illustrasjon(id)} alt="" aria-hidden="true" width={1200} height={300} decoding="async" />;
}
