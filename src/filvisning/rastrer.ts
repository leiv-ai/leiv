/**
 * Bilder av sider i en PDF: starter rastrer-barn i en egen prosess med
 * `process.execPath` med høyst 768 MB minne, og leser fremdriften.
 *
 * LibreOffice kan ikke lage ett bilde per lysbilde (bare det første), så serveren gjør PDF-en om til PNG selv, med pdf.js
 * og @napi-rs/canvas. De samme bildene går til samtalen, panelet og agenten.
 */
import { nodeArgumenter } from "../../kjoretid/node.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kommandomiljo } from "../agenter/miljo.js";
import { kjorProsess } from "./konvertering.js";

/** Høyst så mange sider rastreres per fil. */
export const MAKS_SIDER = 100;

export interface Rastrering {
  sider: number;
  /** Pikselmålene til bildet av hver side (de første 100). */
  maal: { bredde: number; hoyde: number }[];
}

/** Programmet og argumentene for barneprosessen: dist/filvisning/rastrer-barn.js, eller .ts med tsx under utvikling. */
export function barnekommando(): { fil: string; args: string[] } {
  const her = fileURLToPath(import.meta.url);
  const ts = her.endsWith(".ts");
  const barn = path.join(path.dirname(her), ts ? "rastrer-barn.ts" : "rastrer-barn.js");
  const tsx = (() => {
    try {
      return import.meta.resolve("tsx");
    } catch {
      return "tsx";
    }
  })();
  return { fil: process.execPath, args: nodeArgumenter(["--max-old-space-size=768", ...(ts ? ["--import", tsx] : []), barn]) };
}

/**
 * Miljøet til barnet: som for kommandoer Leiv kjører (`kommandomiljo`), uten nøklene Leiv forvalter. Barnet leser PDF-er fra
 * andre med pdf.js, så en feil der skal ikke gi tilgang til nøklene.
 */
const miljo = () => kommandomiljo();

let virker: Promise<boolean> | null = null;

/**
 * Om rastreringen virker på denne maskinen: `rastrer-barn --sjekk` laster pdf.js og @napi-rs/canvas. Sjekkes én gang.
 * `LEIV_RASTRERING=av` slår den av (tester og feilsøking).
 */
export function rastreringVirker(): Promise<boolean> {
  if (process.env.LEIV_RASTRERING === "av") return Promise.resolve(false);
  virker ??= (async () => {
    const { fil, args } = barnekommando();
    let ok = false;
    try {
      await kjorProsess(fil, [...args, "--sjekk"], { tidsgrenseMs: 30_000, env: miljo(), linje: (l) => (ok ||= l.includes('"ok":true')) });
    } catch {
      return false;
    }
    return ok;
  })();
  return virker;
}

/** Glemmer svaret fra `rastreringVirker` (tester). */
export function glemRastrering(): void {
  virker = null;
}

/** Tidsgrensen for en jobb: 60 s pluss 2 s per side, høyst 180 s. */
export function tidsgrense(antallSider: number): number {
  return Math.min(180_000, 60_000 + 2_000 * antallSider);
}

/**
 * Leser antall sider og målene i `pdf`, og lager `s<n>.png` og `m<n>.png` i `utmappe` for `sider` (høyst 100).
 * `side` kalles når hvert bilde er skrevet. Kaster en feil med første linje fra barnet, eller «Det tok for lang tid.».
 */
export async function rastrer(
  pdf: string,
  utmappe: string,
  sider: number[],
  valg: { side?: (nr: number) => void; info?: (antall: number) => void; tidsgrenseMs?: number } = {},
): Promise<Rastrering> {
  const liste = [...new Set(sider)].filter((n) => Number.isInteger(n) && n >= 1 && n <= MAKS_SIDER).sort((a, b) => a - b);
  const { fil, args } = barnekommando();
  let info: Rastrering | null = null;
  let feil: string | null = null;
  try {
    await kjorProsess(fil, [...args, pdf, utmappe, liste.join(",")], {
      tidsgrenseMs: valg.tidsgrenseMs ?? tidsgrense(liste.length),
      env: miljo(),
      linje: (l) => {
        let h: { type?: string; sider?: number; maal?: [number, number][]; nr?: number; melding?: string };
        try {
          h = JSON.parse(l);
        } catch {
          return;
        }
        if (h.type === "info" && typeof h.sider === "number") {
          info = { sider: h.sider, maal: (h.maal ?? []).map(([bredde, hoyde]) => ({ bredde, hoyde })) };
          valg.info?.(h.sider);
        } else if (h.type === "side" && typeof h.nr === "number") valg.side?.(h.nr);
        else if (h.type === "feil" && typeof h.melding === "string") feil = h.melding;
      },
    });
  } catch (e) {
    throw new Error(feil ?? (e as Error).message);
  }
  if (!info) throw new Error(feil ?? "Kunne ikke lese PDF-en.");
  return info;
}

/**
 * Teksten i en PDF, lest med pdf.js i den samme barneprosessen (`rastrer-barn --tekst`), med høyst 768 MB minne og en
 * tidsgrense. Brukes når `pdftotext` mangler (vanlig på Mac og Windows), bare til å se etter personopplysninger før en PDF
 * sendes til en skymodell (src/agent/personvern.ts). Kaster en feil når PDF-en ikke kan leses.
 */
export async function pdfTekst(pdf: string, valg: { tidsgrenseMs?: number } = {}): Promise<string> {
  const { fil, args } = barnekommando();
  const sider: string[] = [];
  let feil: string | null = null;
  try {
    await kjorProsess(fil, [...args, "--tekst", pdf], {
      tidsgrenseMs: valg.tidsgrenseMs ?? 60_000,
      env: miljo(),
      linje: (l) => {
        let h: { type?: string; tekst?: unknown; melding?: unknown };
        try {
          h = JSON.parse(l);
        } catch {
          return;
        }
        if (h.type === "tekst" && typeof h.tekst === "string") sider.push(h.tekst);
        else if (h.type === "feil" && typeof h.melding === "string") feil = h.melding;
      },
    });
  } catch (e) {
    throw new Error(feil ?? (e as Error).message);
  }
  return sider.join("\n\n");
}

/** Et grovt antall sider når pdf.js ikke kan lastes: antallet «/Type /Page» i filen. */
export function telSider(pdf: string): number {
  try {
    const tekst = fs.readFileSync(pdf, "latin1");
    return (tekst.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  } catch {
    return 0;
  }
}
