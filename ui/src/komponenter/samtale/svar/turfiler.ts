/*
 * Filene agenten laget eller endret i samtalen (`TurFil` på svarene), samlet per samtale. Filer-raden melder inn turens
 * filer, og HTML-kortet og panelet bruker dem til å avgjøre om en HTML-side kjøres av seg selv:
 * bare når filen er laget eller endret av agenten i samtalen, og ikke er endret siden.
 */
import { useEffect, useState } from "react";
import type { TurFil } from "../../../filvisning/typer";

const samtaler = new Map<string, Map<string, readonly TurFil[]>>();
const lyttere = new Map<string, Set<() => void>>();

const varsle = (oktId: string) => lyttere.get(oktId)?.forEach((f) => f());

/** Melder inn filene fra én tur. Gir en funksjon som melder dem ut igjen. */
export function meldTurfiler(oktId: string, tur: string, filer: readonly TurFil[]): () => void {
  let s = samtaler.get(oktId);
  if (!s) samtaler.set(oktId, (s = new Map()));
  s.set(tur, filer);
  varsle(oktId);
  return () => {
    const n = samtaler.get(oktId);
    if (!n || n.get(tur) !== filer) return;
    n.delete(tur);
    if (!n.size) samtaler.delete(oktId);
    varsle(oktId);
  };
}

/** Alle filene agenten har laget eller endret i samtalen (fra svarene som er tegnet). */
export function turfilerI(oktId: string | undefined): TurFil[] {
  if (!oktId) return [];
  return [...(samtaler.get(oktId)?.values() ?? [])].flat();
}

/** Som `turfilerI`, og oppdateres når et svar melder inn filer. */
export function useTurfiler(oktId: string | undefined): TurFil[] {
  const [filer, settFiler] = useState<TurFil[]>(() => turfilerI(oktId));
  useEffect(() => {
    if (!oktId) return;
    const oppdater = () => settFiler(turfilerI(oktId));
    oppdater();
    let s = lyttere.get(oktId);
    if (!s) lyttere.set(oktId, (s = new Set()));
    s.add(oppdater);
    return () => {
      s.delete(oppdater);
      if (!s.size) lyttere.delete(oktId);
    };
  }, [oktId]);
  return filer;
}
