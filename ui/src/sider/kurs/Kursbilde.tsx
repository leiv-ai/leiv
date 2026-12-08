/*
 * Illustrasjonene i Lær (5): én SVG per modul og retning i
 * assets/laer/, laget av scripts/laer-illustrasjoner.mjs. Natt-utgaven står i assets/laer/, og den lyse utgaven for lyst
 * tema i assets/laer/dag/, med samme filnavn. Fila har to utsnitt: #miniatyr (3:2) og #kort (2:1). Hele fila
 * står i båndet på modulsiden.
 *
 * SVG-ene er egne filer (vite.config.ts bygger dem aldri inn som data:), så utsnittene virker. Alle bildene er pynt:
 * alt="" og aria-hidden.
 */
import type { ReactNode } from "react";
import { useVistTema, type VistTema } from "../../tema";

const NATTFILER = import.meta.glob<string>("../../assets/laer/*.svg", { query: "?url", import: "default", eager: true });
const DAGFILER = import.meta.glob<string>("../../assets/laer/dag/*.svg", { query: "?url", import: "default", eager: true });
const kart = (filer: Record<string, string>) => new Map(Object.entries(filer).map(([sti, adresse]) => [sti.slice(sti.lastIndexOf("/") + 1, -4), adresse]));
const ADRESSER: Record<VistTema, Map<string, string>> = { mork: kart(NATTFILER), lys: kart(DAGFILER) };

/**
 * Adressen til illustrasjonen for en modul eller retning i temaet, eller reservebildet (standard.svg) når den mangler.
 * Mangler dag-utgaven, brukes natt-utgaven.
 */
export function illustrasjon(id: string, tema: VistTema = "mork"): string {
  const a = ADRESSER[tema];
  const n = ADRESSER.mork;
  return a.get(id) ?? n.get(id) ?? a.get("standard") ?? n.get("standard") ?? "";
}

/** Modulens motiv i et lite bilde på himmelen (modulraden og «Neste»). */
export function Miniatyr({ id, klasse = "ku-miniatyr", bredde = 72, hoyde = 48, children }: {
  id: string;
  klasse?: string;
  bredde?: number;
  hoyde?: number;
  /** Nummeret eller haken øverst til venstre (modulraden). */
  children?: ReactNode;
}) {
  const tema = useVistTema();
  return (
    <span className={`${klasse} ku-nattbilde`} aria-hidden="true">
      <img src={`${illustrasjon(id, tema)}#miniatyr`} alt="" aria-hidden="true" width={bredde} height={hoyde} decoding="async" />
      {children}
    </span>
  );
}

/** Hele illustrasjonen til høyre i båndet på modulsiden. */
export function Bandmotiv({ id }: { id: string }) {
  return <img className="ku-band-motiv" src={illustrasjon(id, useVistTema())} alt="" aria-hidden="true" width={1200} height={300} decoding="async" />;
}
