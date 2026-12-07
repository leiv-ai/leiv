/**
 * Oppslaget: strenger fra modellsvaret (bilder og lenker) og fra panelet blir Filinfo med signerte adresser.
 * Bare oppslaget tolker stier fra modellen. Rutene etter oppslaget bruker
 * `Filinfo.sti` og `Filinfo.rot`.
 *
 * Røttene er øktens arbeidsmappe og opptil 5 tidligere mapper i økten (`Okt.tidligereMapper`). Relative stier prøves i
 * gjeldende arbeidsmappe først, så i de tidligere. Absolutte stier hører til roten de ligger i.
 */
import fs from "node:fs";
import path from "node:path";
import type { Okt } from "../okter.js";
import { SperretStiFeil, sperretGrunn, trygSti } from "../agent/verktoy.js";
import { HOPP_OVER } from "../kontekst.js";
import { KAN_APNES, kanApnes, mimeFor, sprakFor, visningFor } from "./filtyper.js";
import { lesBildemaal } from "./bildemaal.js";
import { Filtilgangsfeil, apneTrygt, kortHash, relativIRot, rensRelativ, tolkSti, utlop, versjonFor, type Signer } from "./tilgang.js";
import type { Filfeil, Filinfo, Mappeinnhold } from "./typer.js";

export { KAN_APNES, kanApnes };

/** Høyst så mange stier per oppslag, og så mange tegn per sti. */
export const MAKS_STIER = 50;
export const MAKS_STILENGDE = 1024;
/** Høyst så mange tidligere arbeidsmapper i en økt. */
export const MAKS_TIDLIGERE_MAPPER = 5;

export interface Rot {
  /** Stien slik økten har den. */
  sti: string;
  /** Den ekte stien (snarveier fulgt). */
  ekte: string;
  /** De første 16 hex-tegnene av sha256(ekte). */
  hash: string;
  gjeldende: boolean;
}

/** Røttene i økten som finnes nå: gjeldende arbeidsmappe først, så de tidligere (nyeste først). */
export function rotene(okt: Pick<Okt, "arbeidsmappe" | "tidligereMapper">): Rot[] {
  const ut: Rot[] = [];
  const mapper = [okt.arbeidsmappe, ...(okt.tidligereMapper ?? []).slice(0, MAKS_TIDLIGERE_MAPPER)];
  mapper.forEach((sti, i) => {
    if (typeof sti !== "string" || !sti) return;
    let ekte: string;
    try {
      ekte = fs.realpathSync(sti);
      if (!fs.statSync(ekte).isDirectory()) return;
    } catch {
      return;
    }
    if (ut.some((r) => r.ekte === ekte)) return;
    ut.push({ sti: path.resolve(sti), ekte, hash: kortHash(ekte), gjeldende: i === 0 });
  });
  return ut;
}

/** Roten med hashen `hash`, eller gjeldende arbeidsmappe når `hash` mangler. */
export function finnRot(okt: Pick<Okt, "arbeidsmappe" | "tidligereMapper">, hash?: string | null): Rot | undefined {
  const alle = rotene(okt);
  return hash ? alle.find((r) => r.hash === hash) : alle.find((r) => r.gjeldende);
}

export interface Oppslagsvalg {
  oktId: string;
  signer: Signer;
  /** Nøkkelhashen (eller «utv») som bindes til adressen. */
  k: string;
  naa?: number;
}

/** Signerte adresser for en fil i en rot (Filinfo.url og nedlasting). */
export function filadresser(valg: Oppslagsvalg, rot: Rot, sti: string, versjon: string): { url: string; nedlasting: string; utloper: number } {
  const utloper = utlop(valg.naa);
  const signatur = valg.signer.signer({ o: valg.oktId, r: rot.hash, s: sti, u: utloper, k: valg.k });
  const url = `/api/fil/${signatur}/${encodeURIComponent(path.posix.basename(sti))}?v=${encodeURIComponent(versjon)}`;
  return { url, nedlasting: `${url}&last-ned=1`, utloper };
}

/**
 * Stien på visningstjeneren for en figur eller en HTML-side:
 * /vis/figur/<signatur>/<navn> eller /vis/html/<signatur>/<navn>. Signaturen har `v: 1`, så filruta ikke godtar den.
 */
export function visadresse(valg: Oppslagsvalg, rot: Rot, sti: string, art: "figur" | "html"): string {
  const signatur = valg.signer.signer({ o: valg.oktId, r: rot.hash, s: sti, u: utlop(valg.naa), k: valg.k, v: 1 });
  return `/vis/${art}/${signatur}/${encodeURIComponent(path.posix.basename(sti))}`;
}

/** Filinfo for `sti` i `rot`, eller en Filtilgangsfeil. */
export function filinfo(valg: Oppslagsvalg, rot: Rot, sti: string): Filinfo {
  const apnet = apneTrygt(rot.ekte, sti);
  try {
    const navn = path.posix.basename(sti);
    const visning = visningFor(navn);
    const maal = visning === "bilde" ? lesBildemaal(apnet.fd, navn, apnet.st.size) : undefined;
    const sprak = sprakFor(navn);
    const versjon = versjonFor(apnet.st);
    return {
      sti,
      rot: rot.hash,
      gjeldende: rot.gjeldende,
      navn,
      storrelse: apnet.st.size,
      endret: apnet.st.mtime.toISOString(),
      versjon,
      mime: mimeFor(navn),
      visning,
      ...(sprak ? { sprak } : {}),
      ...(maal ?? {}),
      ...filadresser(valg, rot, sti, versjon),
      kanApnes: kanApnes(navn),
      ...(visning === "figur" || visning === "html" ? { vis: visadresse(valg, rot, sti, visning) } : {}),
    };
  } finally {
    fs.closeSync(apnet.fd);
  }
}

/** Slår opp én streng fra modellen eller panelet. */
export function slaOpp(okt: Pick<Okt, "arbeidsmappe" | "tidligereMapper">, streng: string, valg: Oppslagsvalg): Filinfo | Filfeil {
  const t = tolkSti(streng);
  if ("feil" in t) return { feil: t.feil };
  const alle = rotene(okt);
  if (!alle.length) return { feil: "finnes-ikke" };
  const forsok = (rot: Rot, sti: string): Filinfo | Filfeil => {
    try {
      return filinfo(valg, rot, sti);
    } catch (e) {
      if (e instanceof Filtilgangsfeil) return { feil: e.kode };
      return { feil: "finnes-ikke" };
    }
  };
  if ("absolutt" in t) {
    for (const rot of alle) {
      const sti = relativIRot(t.absolutt, [...new Set([rot.sti, rot.ekte])]);
      if (sti !== null) return forsok(rot, sti);
    }
    return { feil: "utenfor" };
  }
  // Et filnavn kan selv inneholde «%20» eller «#». Finnes ikke den dekodede stien, prøves strengen slik den står.
  const raa = tolkSti(streng, { dekod: false });
  const varianter = [t.relativ, ...("relativ" in raa && raa.relativ !== t.relativ ? [raa.relativ] : [])];
  let forste: Filfeil | undefined;
  for (const sti of varianter) {
    for (const rot of alle) {
      const svar = forsok(rot, sti);
      if (!("feil" in svar)) return svar;
      // En sperret fil eller en sti ut av roten skal ikke gi et treff i en annen rot.
      if (svar.feil !== "finnes-ikke") return forste ?? svar;
      forste ??= svar;
    }
  }
  return forste ?? { feil: "finnes-ikke" };
}

/** Høyst så mange oppføringer i en mappe i «Alle filer». */
const MAKS_I_MAPPE = 2000;

/**
 * Ett nivå av en mappe i en rot: mapper først, så filer, alfabetisk. Skjulte filer og mapper, mapper som `list_mappe`
 * hopper over (node_modules, .git …) og sperrede stier vises ikke. Snarveier vises bare når de peker inn i roten.
 */
export function mappeinnhold(rot: Rot, sti: string): Mappeinnhold {
  const relativ = rensRelativ(sti);
  if (relativ === null) throw new Filtilgangsfeil("utenfor");
  const t = { relativ };
  let ekte: string;
  try {
    ekte = trygSti(rot.ekte, t.relativ);
  } catch (e) {
    if (e instanceof SperretStiFeil) throw new Filtilgangsfeil("sperret");
    throw new Filtilgangsfeil(fs.existsSync(path.resolve(rot.ekte, t.relativ)) ? "utenfor" : "finnes-ikke");
  }
  let oppforinger: fs.Dirent[];
  try {
    if (!fs.statSync(ekte).isDirectory()) throw new Filtilgangsfeil("ikke-fil");
    oppforinger = fs.readdirSync(ekte, { withFileTypes: true });
  } catch (e) {
    if (e instanceof Filtilgangsfeil) throw e;
    throw new Filtilgangsfeil("finnes-ikke");
  }
  const grunn = t.relativ === "." ? "" : `${t.relativ}/`;
  const mapper: Mappeinnhold["mapper"] = [];
  const filer: Mappeinnhold["filer"] = [];
  for (const e of oppforinger) {
    if (mapper.length + filer.length >= MAKS_I_MAPPE) break;
    if (e.name.startsWith(".") || HOPP_OVER.has(e.name)) continue;
    const full = path.join(ekte, e.name);
    if (sperretGrunn(full)) continue;
    let st: fs.Stats;
    try {
      if (e.isSymbolicLink()) {
        const maal = fs.realpathSync(full);
        if (relativIRot(maal, [rot.ekte]) === null || sperretGrunn(maal)) continue;
      }
      st = fs.statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) mapper.push({ navn: e.name, sti: grunn + e.name });
    else if (st.isFile()) filer.push({ navn: e.name, sti: grunn + e.name, storrelse: st.size, endret: st.mtime.toISOString() });
  }
  const sorter = (a: { navn: string }, b: { navn: string }) => a.navn.localeCompare(b.navn, "nb");
  return { sti: t.relativ === "." ? "" : t.relativ, mapper: mapper.sort(sorter), filer: filer.sort(sorter) };
}
