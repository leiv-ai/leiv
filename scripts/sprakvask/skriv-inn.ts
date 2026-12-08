/**
 * Skriver sluttteksten inn i kursfilene (npm run sprakvask -- --registrer … --skriv-inn).
 *
 * Plasseringen hentes fra et nytt uttrekk av fila slik den er nå, så en fil som er endret etter forslaget, fortsatt får
 * teksten på riktig sted. Hver forekomst av originalteksten i fila byttes, så like tekster holdes like (for eksempel
 * brukerens melding og samtaletittelen i en film). Markdown endres på stedet. I JSON byttes bare strengen som endres, så
 * resten av fila beholder formateringen.
 */
import fs from "node:fs";
import path from "node:path";
import type { Forslagspost } from "./logg.ts";
import { hashTekst, jsonStrengplasser, normaliser, stiNokkel, uttrekkFil, type Overstyring, type Sti } from "./uttrekk.ts";

export interface Innskriving {
  /** Filene som er endret. */
  filer: string[];
  /** Antall steder som er endret. */
  antall: number;
  feil: string[];
}

interface Bytte {
  fra: number;
  til: number;
  tekst: string;
}

/** Tekster fra --tekst har ingen fil. */
export const erTekstkilde = (fil: string) => fil.startsWith("tekst:");

export function skrivInn(rot: string, slutt: { post: Forslagspost; tekst: string }[], valg: { overstyr?: Overstyring } = {}): Innskriving {
  const nye = new Map<string, string>();
  const filer = new Set<string>();
  for (const { post, tekst } of slutt) {
    if (normaliser(tekst) === normaliser(post.original)) continue;
    nye.set(post.hash, tekst);
    for (const s of post.steder) if (!erTekstkilde(s.fil)) filer.add(s.fil);
  }
  const ut: Innskriving = { filer: [], antall: 0, feil: [] };
  for (const fil of [...filer].sort()) {
    const abs = path.resolve(rot, fil);
    if (!fs.existsSync(abs)) {
      ut.feil.push(`${fil}: fila finnes ikke.`);
      continue;
    }
    const kilde = fs.readFileSync(abs, "utf8");
    const { segmenter } = uttrekkFil(rot, fil, valg);
    const bytter: Bytte[] = [];
    const json = new Map<string, { base: number; sti: Sti; endringer: { fra: number; raa: string; ny: string }[] }>();
    for (const s of segmenter) {
      const ny0 = nye.get(hashTekst(s.tekst));
      if (ny0 === undefined) continue;
      const ny = s.tekst.includes("\n") ? ny0 : ny0.replace(/\s*\n+\s*/g, " ");
      if (s.plass.type === "md") {
        bytter.push({ fra: s.plass.fra, til: s.plass.fra + s.plass.raa.length, tekst: ny });
      } else {
        const base = s.plass.blokk ?? 0;
        const nokkel = `${base}|${stiNokkel(s.plass.sti)}`;
        if (!json.has(nokkel)) json.set(nokkel, { base, sti: s.plass.sti, endringer: [] });
        json.get(nokkel)!.endringer.push({ fra: s.plass.fra, raa: s.plass.raa, ny });
      }
    }
    const plasser = new Map<number, Map<string, [number, number]>>();
    for (const { base, sti, endringer } of json.values()) {
      if (!plasser.has(base)) plasser.set(base, jsonStrengplasser(kilde.slice(base)));
      const span = plasser.get(base)!.get(stiNokkel(sti));
      if (!span) {
        ut.feil.push(`${fil}: fant ikke strengen ${stiNokkel(sti)}.`);
        continue;
      }
      let verdi = JSON.parse(kilde.slice(base + span[0], base + span[1])) as string;
      for (const e of [...endringer].sort((a, b) => b.fra - a.fra)) {
        if (verdi.slice(e.fra, e.fra + e.raa.length) !== e.raa) {
          ut.feil.push(`${fil}: teksten på ${stiNokkel(sti)} stemmer ikke med uttrekket.`);
          continue;
        }
        verdi = verdi.slice(0, e.fra) + e.ny + verdi.slice(e.fra + e.raa.length);
      }
      bytter.push({ fra: base + span[0], til: base + span[1], tekst: JSON.stringify(verdi) });
    }
    bytter.sort((a, b) => b.fra - a.fra);
    if (bytter.some((b, i) => i > 0 && b.til > bytter[i - 1]!.fra)) {
      ut.feil.push(`${fil}: to endringer overlapper, så fila er ikke endret. Skriv sluttteksten inn for hånd.`);
      continue;
    }
    let tekst = kilde;
    for (const b of bytter) tekst = tekst.slice(0, b.fra) + b.tekst + tekst.slice(b.til);
    if (tekst !== kilde) {
      if (abs.endsWith(".json")) JSON.parse(tekst); // kaster hvis noe gikk galt, før fila skrives
      fs.writeFileSync(abs, tekst);
      ut.filer.push(fil);
      ut.antall += bytter.length;
    }
  }
  return ut;
}
