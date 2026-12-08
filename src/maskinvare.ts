import os from "node:os";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const kjor = promisify(execFile);

export interface Maskinvare {
  plattform: NodeJS.Platform;
  arkitektur: string;
  minneGB: number;
  /** Største GPU-minne vi fant (NVIDIA). 0 hvis ingen. */
  gpuMinneGB: number;
  gpuNavn?: string;
  /** Apple Silicon deler minne mellom CPU og GPU. */
  appleSilicon: boolean;
  ledigDiskGB: number;
}

export type Borealisniva = "27b" | "27b-tregt" | "4b" | "ingen";

export interface Borealisanbefaling {
  niva: Borealisniva;
  /** Kort, norsk forklaring som vises til brukeren. */
  forklaring: string;
  krav: string;
}

/**
 * Kravene til Borealis. Nedlastingen er størrelsen Ollama oppgir (GB = 10⁹ byte): 4B Q4_K_M er 3,34 GB, 27B Q4_K_M ca. 17 GB.
 * 27B: `minneGB` er det minste der den kan velges (som «krevende»), `anbefaltMinneGB` er der Leiv anbefaler den
 * (Apple Silicon eller mye minne), og `grafikkMinneGB` er grafikkort-minnet som holder til at den anbefales.
 */
export const BOREALIS_KRAV = {
  "27b": { nedlastingGB: 17, minneGB: 24, anbefaltMinneGB: 32, grafikkMinneGB: 20, diskGB: 19 },
  "4b": { nedlastingGB: 3.3, minneGB: 6, diskGB: 5 },
} as const;

const rund = (n: number) => Math.round(n * 10) / 10;

async function finnNvidiaGpu(): Promise<{ minneGB: number; navn?: string }> {
  try {
    const { stdout } = await kjor(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { timeout: 4000 },
    );
    let best = { minneGB: 0, navn: undefined as string | undefined };
    for (const linje of stdout.trim().split("\n")) {
      const [navn, mb] = linje.split(",").map((s) => s.trim());
      const gb = Number(mb) / 1024;
      if (gb > best.minneGB) best = { minneGB: rund(gb), navn };
    }
    return best;
  } catch {
    return { minneGB: 0 };
  }
}

function ledigDisk(mappe: string): number {
  try {
    const s = fs.statfsSync(mappe);
    return rund((s.bavail * s.bsize) / 1024 ** 3);
  } catch {
    return 0;
  }
}

export async function undersokMaskinvare(): Promise<Maskinvare> {
  const gpu = await finnNvidiaGpu();
  return {
    plattform: process.platform,
    arkitektur: process.arch,
    minneGB: rund(os.totalmem() / 1024 ** 3),
    gpuMinneGB: gpu.minneGB,
    gpuNavn: gpu.navn,
    appleSilicon: process.platform === "darwin" && process.arch === "arm64",
    ledigDiskGB: ledigDisk(os.homedir()),
  };
}

/** Et tall med norsk desimaltegn og høyst én desimal: 15.7 → «15,7». */
const tall = (n: number) => n.toLocaleString("nb-NO", { maximumFractionDigits: 1 });

/**
 * Operativsystemet oppgir litt mindre minne enn maskinen har (en PC med 32 GB viser ofte 31,7 GB), så kravene gjelder
 * med 1 GB slingringsmonn.
 */
const minst = (har: number, krav: number) => har >= krav - 1;

export function anbefalBorealis(m: Maskinvare): Borealisanbefaling {
  const k27 = BOREALIS_KRAV["27b"];
  const k4 = BOREALIS_KRAV["4b"];
  const krav27 = `NB Borealis 27B krever omtrent ${tall(k27.nedlastingGB)} GB nedlasting, ${tall(k27.diskGB)} GB ledig disk og minst ${tall(k27.minneGB)} GB minne. ${tall(k27.anbefaltMinneGB)} GB eller et grafikkort med ${tall(k27.grafikkMinneGB)} GB gir god fart.`;
  const krav4 = `NB Borealis 4B krever omtrent ${tall(k4.nedlastingGB)} GB nedlasting og ${tall(k4.minneGB)} GB minne.`;

  if (m.ledigDiskGB > 0 && m.ledigDiskGB < k4.diskGB) {
    return { niva: "ingen", forklaring: `Du har bare ${tall(m.ledigDiskGB)} GB ledig disk. Det er for lite til å installere Borealis nå.`, krav: krav4 };
  }
  const nokDisk27 = m.ledigDiskGB === 0 || m.ledigDiskGB >= k27.diskGB;
  if (nokDisk27 && minst(m.gpuMinneGB, k27.grafikkMinneGB)) {
    return { niva: "27b", forklaring: `Grafikkortet ditt (${m.gpuNavn ?? "NVIDIA"}, ${tall(m.gpuMinneGB)} GB) har god kapasitet til NB Borealis 27B.`, krav: krav27 };
  }
  if (nokDisk27 && m.appleSilicon && minst(m.minneGB, k27.anbefaltMinneGB)) {
    return { niva: "27b", forklaring: `Maskinen din har Apple Silicon med ${tall(m.minneGB)} GB delt minne. Det holder godt til NB Borealis 27B.`, krav: krav27 };
  }
  if (nokDisk27 && minst(m.minneGB, k27.anbefaltMinneGB)) {
    return {
      niva: "27b-tregt",
      forklaring: `Maskinen din har ${tall(m.minneGB)} GB minne, men vi fant ikke et kraftig grafikkort. Borealis 27B vil fungere, men språkvasken kan ta litt tid. Borealis 4B er et raskere alternativ.`,
      krav: krav27,
    };
  }
  if (minst(m.minneGB, k4.minneGB) || minst(m.gpuMinneGB, k4.minneGB)) {
    const grunn = !nokDisk27
      ? `Du har ${tall(m.ledigDiskGB)} GB ledig disk. Det er for lite til 27B-modellen`
      : minst(m.minneGB, k27.minneGB)
        ? `Det holder til 27B-modellen, men den er krevende: den bruker det meste av minnet, og maskinen kan bli treg mens den kjører`
        : `Det er for lite til 27B-modellen`;
    return {
      niva: "4b",
      forklaring: `Maskinen din har ${tall(m.minneGB)} GB minne. ${grunn}. Vi anbefaler den mindre NB Borealis 4B, som fungerer fint.`,
      krav: krav4,
    };
  }
  return { niva: "ingen", forklaring: `Maskinen din har ${tall(m.minneGB)} GB minne, som er for lite til å kjøre Borealis lokalt.`, krav: krav4 };
}
