/**
 * Prosjekter: en arbeidsmappe med egne instrukser, der samtalene om samme sak samles.
 * Lagres i ~/.leiv/prosjekter.json.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { stier, lesJson, skrivJson } from "./stier.js";
import { slettProsjektminner } from "./minne.js";

export interface Prosjekt {
  id: string;
  navn: string;
  /** Arbeidsmappen samtalene i prosjektet bruker. */
  mappe: string;
  /** Instrukser som gjelder alle samtaler i prosjektet (f.eks. «Svar alltid på nynorsk»). */
  instruks?: string;
  opprettet: string;
  endret: string;
}

const FIL = () => path.join(stier.prosjekter);

export function listProsjekter(): Prosjekt[] {
  return lesJson<Prosjekt[]>(FIL(), []).sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
}

export function hentProsjekt(id: string): Prosjekt | undefined {
  return listProsjekter().find((p) => p.id === id);
}

function valider(data: Partial<Prosjekt>): string | null {
  if (data.navn !== undefined && !String(data.navn).trim()) return "Prosjektet må ha et navn.";
  if (data.mappe !== undefined) {
    try {
      if (!fs.statSync(String(data.mappe)).isDirectory()) return "Mappen finnes ikke.";
    } catch {
      return "Mappen finnes ikke.";
    }
  }
  if (data.instruks !== undefined && String(data.instruks).length > 20_000) return "Instruksene er for lange (maks 20 000 tegn).";
  return null;
}

export function opprettProsjekt(data: { navn: string; mappe: string; instruks?: string }): Prosjekt {
  const feil = valider(data);
  if (feil) throw new Error(feil);
  const naa = new Date().toISOString();
  const p: Prosjekt = {
    id: crypto.randomUUID(),
    navn: data.navn.trim().slice(0, 120),
    mappe: path.resolve(data.mappe),
    instruks: data.instruks?.trim() || undefined,
    opprettet: naa,
    endret: naa,
  };
  skrivJson(FIL(), [...lesJson<Prosjekt[]>(FIL(), []), p]);
  return p;
}

export function oppdaterProsjekt(id: string, endring: Partial<Pick<Prosjekt, "navn" | "mappe" | "instruks">>): Prosjekt {
  const alle = lesJson<Prosjekt[]>(FIL(), []);
  const p = alle.find((x) => x.id === id);
  if (!p) throw new Error("Fant ikke prosjektet.");
  const feil = valider(endring);
  if (feil) throw new Error(feil);
  if (typeof endring.navn === "string") p.navn = endring.navn.trim().slice(0, 120);
  if (typeof endring.mappe === "string") p.mappe = path.resolve(endring.mappe);
  if (typeof endring.instruks === "string") p.instruks = endring.instruks.trim() || undefined;
  p.endret = new Date().toISOString();
  skrivJson(FIL(), alle);
  return p;
}

export function slettProsjekt(id: string): void {
  skrivJson(FIL(), lesJson<Prosjekt[]>(FIL(), []).filter((p) => p.id !== id));
  // Det Leiv husket i prosjektet, slettes også (bekreftelsen i grensesnittet sier det).
  slettProsjektminner(id);
}
