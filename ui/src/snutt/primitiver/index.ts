/* =====================================================================
   Registeret: type → Primitiv.

   Slik legger du til primitiver:
   1. Lag fila (for eksempel primitiver/dokument.tsx) og registrer primitivene på toppnivå i fila:

        import { registrer, type Primitiv } from "../primitiv";
        import type { Dokument } from "../format";
        const dokument: Primitiv<Dokument> = { type: "dokument", standard: { … }, bygg(e, k) { … }, tekster(e) { … } };
        registrer(dokument, artikkel, tabell);

      Importer fra "../primitiv" (eller "../../primitiv" fra leiv/), ikke fra denne fila: da blir det ingen sirkulær import.
   2. Legg typene inn i LASTERE nedenfor (én linje per type med import() av fila). Ikke noe annet.

   Rammene, teksten og regien (tekst.tsx, regi.tsx) lastes alltid. De andre primitivene ligger i egne biter i
   nettleseren og lastes med lastPrimitiver() før motoren bygges, så motorbiten holdes liten. Spilleren laster bare
   typene filmen bruker; render-siden, forfattervisningen og testene laster alle.
   Testene kan importere én primitivfil direkte; den registrerer seg selv.
   ===================================================================== */

import type { Snutt } from "../format";

export * from "../primitiv";

// Rammer, tekst og regi (alltid med)
import "./tekst";
import "./regi";

/** Typene som lastes ved behov, og fila de står i. */
const LASTERE: Record<string, () => Promise<unknown>> = {
  // Leiv-vinduet (leivVindu med visninger, popovere og panel)
  leivVindu: () => import("./leiv/vindu"),
  // Dokumenter, data, kode og kort
  dokument: () => import("./dokument"),
  artikkel: () => import("./dokument"),
  tabell: () => import("./dokument"),
  regneark: () => import("./regneark"),
  innboks: () => import("./epost"),
  epost: () => import("./epost"),
  kalender: () => import("./kalender"),
  mappe: () => import("./mappe"),
  kodeeditor: () => import("./kode"),
  terminal: () => import("./kode"),
  diagram: () => import("./diagram"),
  kort: () => import("./kort"),
  varsel: () => import("./kort"),
  lovkort: () => import("./kort"),
  appvindu: () => import("./kort"),
};

/** Elementtypene en film bruker (også barna i grupper). */
export function typerI(snutt: Pick<Snutt, "scener"> | null | undefined): Set<string> {
  const ut = new Set<string>();
  const gaa = (liste: unknown) => {
    if (!Array.isArray(liste)) return;
    for (const e of liste) {
      if (!e || typeof e !== "object") continue;
      const x = e as { type?: unknown; barn?: unknown };
      if (typeof x.type === "string") ut.add(x.type);
      gaa(x.barn);
    }
  };
  for (const sc of snutt?.scener ?? []) gaa((sc as { elementer?: unknown }).elementer);
  return ut;
}

/**
 * Laster primitivene for typene (standard: alle). Typer uten laster (rammene, teksten, regien) er alltid lastet.
 * Kalles før lagMotor(): da er alle typene registrert når scenene bygges.
 */
export async function lastPrimitiver(typer: Iterable<string> = Object.keys(LASTERE)): Promise<void> {
  const filer = new Set<() => Promise<unknown>>();
  for (const t of typer) if (LASTERE[t]) filer.add(LASTERE[t]);
  await Promise.all([...filer].map((f) => f()));
}
