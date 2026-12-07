/*
 * Handlingene på en fil: Last ned, Åpne og Vis i Finder (bare i
 * skrivebordsappen), Kopier sti, Kopier innhold og «Spør Leiv om filen». Brukes av panelet «Filer», lysbildekortet og
 * svarene.
 *
 * - «Last ned» er en vanlig lenke med `download` til den signerte adressen. I appen legger hovedprosessen kopien i
 *   Nedlastinger og varsler siden, og `Nedlastingsmelding` viser «Lagret i Nedlastinger».
 * - «Åpne» og «Vis i Finder» går via serveren til hovedprosessen. Siden sender aldri en sti til appen.
 * - «Spør Leiv om filen» sender hendelsen `leiv:legg-ved` med filen. Samtale.tsx legger den ved i skrivefeltet.
 */
import { lazy } from "react";
import type { Filoppforing } from "../api";
import { skrivebord } from "../skrivebord";
import { apneFil, hentTekst } from "./klient";
import type { Filinfo } from "./typer";

/** Hendelsen «Spør Leiv om filen» sender på `window`, med en `Filoppforing` i `detail`. */
export const LEGG_VED_HENDELSE = "leiv:legg-ved";

/** Leiv kjører som skrivebordsapp: «Åpne» og «Vis i Finder» finnes. */
export function iAppen(): boolean {
  return Boolean(skrivebord());
}

/** «Vis i Finder» (Mac), «Vis i Filutforsker» (Windows) eller «Vis i mappe». */
export function visIMappeTekst(): string {
  const p = skrivebord()?.plattform ?? (typeof navigator === "undefined" ? "" : navigator.platform);
  if (/^(darwin|mac)/i.test(p)) return "Vis i Finder";
  if (/^win/i.test(p)) return "Vis i Filutforsker";
  return "Vis i mappe";
}

/** Laster ned en kopi av filen (som et klikk på en lenke med `download`). */
export function lastNed(info: Pick<Filinfo, "nedlasting" | "navn">): void {
  const a = document.createElement("a");
  a.href = info.nedlasting;
  a.download = info.navn;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
}

async function viaAppen(oktId: string | undefined, info: Filinfo, handling: "apne" | "vis-i-mappe"): Promise<boolean> {
  if (!oktId || !iAppen()) return false;
  try {
    await apneFil(oktId, { sti: info.sti, rot: info.rot, handling });
    return true;
  } catch (e) {
    console.warn("Kunne ikke åpne filen", e);
    return false;
  }
}

/** Åpner filen i standardprogrammet (bare i appen, og bare for typene i 4.3). */
export function apne(oktId: string | undefined, info: Filinfo): Promise<boolean> {
  return info.kanApnes ? viaAppen(oktId, info, "apne") : Promise.resolve(false);
}

/** Viser filen i Finder eller Filutforsker (bare i appen). */
export function visIMappe(oktId: string | undefined, info: Filinfo): Promise<boolean> {
  return viaAppen(oktId, info, "vis-i-mappe");
}

async function kopier(tekst: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(tekst);
    return true;
  } catch {
    return false;
  }
}

/** Den fulle stien når filen ligger i arbeidsmappen (`arbeidsmappe` er kjent), ellers stien relativt til roten. */
export function fullSti(info: Pick<Filinfo, "sti" | "gjeldende">, arbeidsmappe?: string): string {
  if (!info.gjeldende || !arbeidsmappe) return info.sti;
  const skille = arbeidsmappe.includes("\\") && !arbeidsmappe.includes("/") ? "\\" : "/";
  return `${arbeidsmappe.replace(/[\\/]+$/, "")}${skille}${info.sti.split("/").join(skille)}`;
}

/** «Kopier sti». Gir true når det gikk (knappen viser da «Kopiert»). */
export function kopierSti(info: Filinfo, arbeidsmappe?: string): Promise<boolean> {
  return kopier(fullSti(info, arbeidsmappe));
}

/** «Kopier innhold» for tekstfiler (høyst 1 MB). */
export async function kopierInnhold(info: Filinfo): Promise<boolean> {
  try {
    const { tekst } = await hentTekst(info);
    return kopier(tekst);
  } catch {
    return false;
  }
}

/** Kan filen legges ved meldingen? Bare filer i gjeldende arbeidsmappe (vedlegg er relative til den). */
export const kanLeggesVed = (info: Pick<Filinfo, "gjeldende">) => info.gjeldende;

/** «Spør Leiv om filen»: legger filen ved i skrivefeltet (Samtale.tsx lytter og flytter fokus dit). */
export function sporLeiv(info: Filinfo): boolean {
  if (!kanLeggesVed(info) || typeof window === "undefined") return false;
  const fil: Filoppforing = { sti: info.sti, navn: info.navn, storrelse: info.storrelse, endret: info.endret };
  window.dispatchEvent(new CustomEvent<Filoppforing>(LEGG_VED_HENDELSE, { detail: fil }));
  return true;
}

/** Broen fra appen for nedlastinger. Valgfri, så eldre app-bygg ikke knekker. */
export interface Nedlastingsbro {
  onNedlastet?: (f: (n: { id: string; navn: string }) => void) => () => void;
  visNedlasting?: (id: string) => Promise<void>;
}
export const nedlastingsbro = (): Nedlastingsbro | undefined => skrivebord() as Nedlastingsbro | undefined;

/**
 * «Lagret i Nedlastinger» med «Vis i Finder» (bare i appen). Lastes for seg selv, så nettleseren ikke henter den.
 * Samtale.tsx viser den bare når broen har `onNedlastet`.
 */
export const Nedlastingsmelding = lazy(() => import("./panel/Nedlastingsmelding"));
