/**
 * Rutene for tabeller og figurer i panelet «Filer». Kalles fra
 * src/filvisning/ruter.ts etter token-, Origin- og Sec-Fetch-Site-kontrollen, med økten, roten og nøkkelhashen.
 *
 * | Rute                                        | Svar                    |
 * |---------------------------------------------|-------------------------|
 * | POST /api/okter/:id/filer/tabell            | Tabellsammendrag        |
 * | POST /api/okter/:id/filer/figur/forhandsvis | Figurforhandsvisning    |
 * | POST /api/okter/:id/filer/figur/lagre       | Figurlagring            |
 * | POST /api/okter/:id/filer/figur/eksport     | Eksportsvar             |
 * | POST /api/intern/figur                      | { tekst, bilder, feil? } |
 */
import fs from "node:fs";
import path from "node:path";
import type { Okt } from "../okter.js";
import type { Ruteforesporsel, Rutehjelp } from "../rutekontekst.js";
import { SperretStiFeil } from "../agent/verktoy.js";
import type { Oppslagsvalg, Rot } from "../filvisning/oppslag.js";
import { Filtilgangsfeil, apneTrygt, rensRelativ, utlop, type Signer } from "../filvisning/tilgang.js";
import type { EnkelFigur, Eksportformat, Eksportsvar, Figurforhandsvisning, Figurlagring, Figurtype, Sammendragstype, Tabellsammendrag } from "../filvisning/typer.js";
import { csvFraRader, eksportnavn, figurnokkel, iBuffer, leggIBuffer, raderISpes } from "./eksport.js";
import { JOBBTEKST, figurjobb } from "./jobb.js";
import { LAGFIGUR_TEKST, TABELLENDELSER, figurmappe, lagFigur, ledigNavn, lesTabellfil, skrivFigurfiler } from "./lag-figur.js";
import { FIGURGRENSER, Figurfeil, TYPENAVN, kontrollerParametre, menytekst, vaskSpes } from "./spes.js";
import { sjekkSvg } from "./svg.js";

/** Godkjenningen av `lag_figur` fra MCP: null når ingen tur går i økten. */
export type Figurgodkjenning = (oktId: string, beskrivelse: string, input: Record<string, unknown>) => Promise<{ godkjent: boolean; melding?: string } | null>;

export const FIGURRUTETEKST = {
  ikkeTabell: "Filen er ikke en tabell.",
  forStor: "Tabellen er for stor (over 25 MB).",
  ingenTur: "Fant ingen tur å godkjenne i.",
  manglerSti: "Mangler «sti».",
  ugyldigFigur: "«enkel» må ha en figurtype (type).",
  bareFigur: "Bare figurer (.vl.json) kan eksporteres.",
  ugyldigFormat: "«format» må være «png», «svg» eller «csv».",
  fantIkkeOkt: "Fant ikke samtalen.",
} as const;

const tekst = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const TYPER: Figurtype[] = ["linje", "stolpe", "liggende_stolpe", "punkt", "areal", "kake", "histogram"];
const SAMMENDRAG: Sammendragstype[] = ["sum", "snitt", "median", "antall", "min", "maks"];

function tolkEnkel(v: unknown): EnkelFigur | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const e = v as Record<string, unknown>;
  if (!TYPER.includes(e.type as Figurtype)) return null;
  const felt = (k: string) => (typeof e[k] === "string" && (e[k] as string).length <= 500 && e[k] ? { [k]: e[k] as string } : {});
  return {
    type: e.type as Figurtype,
    ...felt("x"),
    ...felt("y"),
    ...felt("farge"),
    ...felt("meny"),
    ...(SAMMENDRAG.includes(e.sammendrag as Sammendragstype) ? { sammendrag: e.sammendrag as Sammendragstype } : {}),
  };
}

export function figurruter(ctx: {
  signer: Signer;
  godkjenn?: Figurgodkjenning;
  hentOkt(id: string): Okt | undefined;
  aktivArbeidsmappe(oktId: string): string | undefined;
}) {
  /** Feil fra figurene som svar: 415 for filer som ikke er tabeller, 413 for for store, 503 når køen er full. */
  const feilsvar = (h: Rutehjelp, e: unknown) => {
    if (e instanceof Filtilgangsfeil) return h.json(e.status, { feil: e.message, kode: e.kode });
    if (e instanceof SperretStiFeil) return h.json(403, { feil: e.message, kode: "sperret" });
    if (e instanceof Figurfeil) {
      if (/er ikke en tabell/.test(e.message)) return h.json(415, { feil: FIGURRUTETEKST.ikkeTabell, kode: "ikke-tabell" });
      if (/over 25 MB/.test(e.message)) return h.json(413, { feil: FIGURRUTETEKST.forStor, kode: "for-stor" });
      if (e.message === JOBBTEKST.opptatt) return h.json(503, { feil: e.message, kode: "opptatt" });
      return h.json(400, { feil: e.message, kode: "figur" });
    }
    throw e;
  };

  const relativ = (sti: unknown): string | null => {
    const r = typeof sti === "string" && sti ? rensRelativ(sti) : null;
    return r && r !== "." ? r : null;
  };

  /** Signert adresse til en fil i hurtigbufferen. `vis` (v: 1) for visningstjeneren, ellers filruta. */
  const bufferadresse = (valg: Oppslagsvalg, nokkel: string, fil: string, navn: string, vis: boolean) => {
    const signatur = ctx.signer.signer({ o: valg.oktId, b: nokkel, n: fil, u: utlop(), k: valg.k, ...(vis ? { v: 1 as const } : {}) });
    return vis ? `/vis/figur/${signatur}/${encodeURIComponent(navn)}` : `/api/fil/${signatur}/${encodeURIComponent(navn)}`;
  };

  async function tabell(f: Ruteforesporsel, okt: Okt, rot: Rot, h: Rutehjelp) {
    const sti = relativ(f.kropp.sti);
    if (!sti) return h.json(400, { feil: FIGURRUTETEKST.manglerSti, kode: "ugyldig" });
    try {
      const fil = lesTabellfil(rot.ekte, sti);
      const filter = f.kropp.filter && typeof f.kropp.filter === "object" ? (f.kropp.filter as Record<string, unknown>) : undefined;
      const svar = await figurjobb(okt.id, {
        jobb: "tabell",
        fil: { navn: fil.navn, data: fil.data.toString("base64") },
        sti,
        ...(tekst(f.kropp.ark) ? { ark: tekst(f.kropp.ark) } : {}),
        ...(typeof f.kropp.overskrift === "boolean" ? { overskrift: f.kropp.overskrift } : {}),
        ...(filter && typeof filter.tekst === "string" ? { filter: { tekst: filter.tekst.slice(0, 200), ...(tekst(filter.kolonne) ? { kolonne: tekst(filter.kolonne) } : {}) } } : {}),
        medRader: f.kropp.medRader === true,
      });
      return h.json(200, svar.sammendrag as Tabellsammendrag);
    } catch (e) {
      return feilsvar(h, e);
    }
  }

  /** Spesifikasjonen fra enkel form i barnet (uten tegning). */
  async function byggFraTabell(f: Ruteforesporsel, okt: Okt, rot: Rot, sti: string, enkel: EnkelFigur, ekstra: Record<string, unknown>) {
    const fil = lesTabellfil(rot.ekte, sti);
    return figurjobb(okt.id, {
      jobb: "figur",
      fil: { navn: fil.navn, data: fil.data.toString("base64") },
      kilde: sti,
      enkel,
      ...(tekst(f.kropp.ark) ? { ark: tekst(f.kropp.ark) } : {}),
      ...(typeof f.kropp.overskrift === "boolean" ? { overskrift: f.kropp.overskrift } : {}),
      ...ekstra,
    });
  }

  async function forhandsvis(f: Ruteforesporsel, okt: Okt, rot: Rot, valg: Oppslagsvalg, h: Rutehjelp) {
    const sti = relativ(f.kropp.sti);
    if (!sti) return h.json(400, { feil: FIGURRUTETEKST.manglerSti, kode: "ugyldig" });
    const enkel = tolkEnkel(f.kropp.enkel);
    if (!enkel) return h.json(400, { feil: FIGURRUTETEKST.ugyldigFigur, kode: "ugyldig" });
    try {
      const svar = await byggFraTabell(f, okt, rot, sti, enkel, { tegn: false, tittel: path.posix.basename(sti) });
      const vl = JSON.stringify(svar.spes);
      const nokkel = figurnokkel("forhandsvis", vl);
      leggIBuffer(nokkel, "figur.vl.json", vl);
      const ut: Figurforhandsvisning = {
        vis: bufferadresse(valg, nokkel, "figur.vl.json", "figur.vl.json", true),
        rader: Number(svar.rader) || 0,
        advarsler: Array.isArray(svar.advarsler) ? (svar.advarsler as string[]) : [],
      };
      return h.json(200, ut);
    } catch (e) {
      return feilsvar(h, e);
    }
  }

  async function lagre(f: Ruteforesporsel, okt: Okt, rot: Rot, valg: Oppslagsvalg, h: Rutehjelp) {
    const sti = relativ(f.kropp.sti);
    if (!sti) return h.json(400, { feil: FIGURRUTETEKST.manglerSti, kode: "ugyldig" });
    const enkel = tolkEnkel(f.kropp.enkel);
    if (!enkel) return h.json(400, { feil: FIGURRUTETEKST.ugyldigFigur, kode: "ugyldig" });
    const tittel = (tekst(f.kropp.tittel) ?? "").trim().slice(0, 120) || path.posix.basename(sti);
    // Beskrivelsen Leiv lager: «Stolper av fravær etter avdeling.»
    const beskrivelse = `${TYPENAVN[enkel.type]} av ${enkel.y ?? "antall"} etter ${enkel.x ?? enkel.farge ?? ""}.`.replace(/ etter \.$/, ".");
    try {
      const svar = await byggFraTabell(f, okt, rot, sti, enkel, { tittel, beskrivelse, format: "skjerm" });
      const png = Buffer.from(String(svar.png ?? ""), "base64");
      if (png.length < 8) throw new Figurfeil("Kunne ikke tegne figuren: PNG-bildet mangler.");
      const stamme = path.posix.basename(sti).replace(/\.[^.]+$/, "").replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_-]/gu, "") || "figur";
      const mappe = figurmappe(rot.ekte);
      const navn = ledigNavn(rot.ekte, mappe, stamme.slice(0, 60));
      const filer = skrivFigurfiler(rot.ekte, mappe, [
        { navn: `${navn}.vl.json`, data: `${JSON.stringify(svar.spes, null, 2)}\n` },
        { navn: `${navn}.png`, data: png },
      ]);
      const signatur = ctx.signer.signer({ o: valg.oktId, r: rot.hash, s: filer[0]!, u: utlop(), k: valg.k, v: 1 });
      const ut: Figurlagring = {
        filer,
        vis: `/vis/figur/${signatur}/${encodeURIComponent(`${navn}.vl.json`)}`,
        advarsler: Array.isArray(svar.advarsler) ? (svar.advarsler as string[]) : [],
      };
      return h.json(200, ut);
    } catch (e) {
      return feilsvar(h, e);
    }
  }

  async function eksport(f: Ruteforesporsel, okt: Okt, rot: Rot, valg: Oppslagsvalg, h: Rutehjelp) {
    const sti = relativ(f.kropp.sti);
    if (!sti) return h.json(400, { feil: FIGURRUTETEKST.manglerSti, kode: "ugyldig" });
    if (!/\.vl\.json$/i.test(sti)) return h.json(415, { feil: FIGURRUTETEKST.bareFigur, kode: "ikke-figur" });
    const format = f.kropp.format as Eksportformat;
    if (format !== "png" && format !== "svg" && format !== "csv") return h.json(400, { feil: FIGURRUTETEKST.ugyldigFormat, kode: "ugyldig" });
    try {
      const apnet = apneTrygt(rot.ekte, sti);
      let tekstinnhold: string;
      try {
        if (apnet.st.size > FIGURGRENSER.bytes) throw new Figurfeil("Spesifikasjonen er for stor (over 5 MB).");
        tekstinnhold = fs.readFileSync(apnet.fd, "utf8");
      } finally {
        fs.closeSync(apnet.fd);
      }
      let raa: unknown;
      try {
        raa = JSON.parse(tekstinnhold);
      } catch {
        throw new Figurfeil("Vega-Lite kunne ikke lese spesifikasjonen: filen er ikke gyldig JSON.");
      }
      const { spes } = vaskSpes(raa);
      const verdier = kontrollerParametre(spes, f.kropp.parametre);
      const stamme = path.posix.basename(sti).replace(/\.vl\.json$/i, "");
      const navn = eksportnavn(stamme, format, spes, verdier);
      const parametre = [...verdier.entries()];
      const nokkel = figurnokkel(`eksport:${format}`, JSON.stringify([spes, parametre]));
      const fil = `eksport.${format}`;
      if (!iBuffer(nokkel, fil)) {
        if (format === "csv") leggIBuffer(nokkel, fil, csvFraRader(raderISpes(spes)));
        else {
          const svar = await figurjobb(okt.id, { jobb: "eksport", spes, format, parametre, ...(verdier.size ? { undertekst: menytekst(spes, verdier) } : {}) });
          if (format === "png") {
            const png = Buffer.from(String(svar.png ?? ""), "base64");
            if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Figurfeil("Kunne ikke tegne figuren: PNG-bildet mangler.");
            leggIBuffer(nokkel, fil, png);
          } else leggIBuffer(nokkel, fil, sjekkSvg(String(svar.svg ?? "")));
        }
      }
      const url = bufferadresse(valg, nokkel, fil, navn, false);
      const ut: Eksportsvar = { url, nedlasting: `${url}?last-ned=1`, navn };
      return h.json(200, ut);
    } catch (e) {
      return feilsvar(h, e);
    }
  }

  return {
    rute(r: string, f: Ruteforesporsel, okt: Okt, rot: Rot, valg: Oppslagsvalg, h: Rutehjelp) {
      switch (r) {
        case "POST /okter/:id/filer/tabell":
          return tabell(f, okt, rot, h);
        case "POST /okter/:id/filer/figur/forhandsvis":
          return forhandsvis(f, okt, rot, valg, h);
        case "POST /okter/:id/filer/figur/lagre":
          return lagre(f, okt, rot, valg, h);
        case "POST /okter/:id/filer/figur/eksport":
          return eksport(f, okt, rot, valg, h);
      }
      return h.json(404, { feil: `Ukjent adresse: ${r}` });
    },

    /** POST /api/intern/figur fra Leivs MCP-server: `lag_figur` for Claude Code og Codex, med Leivs godkjenning. */
    async intern(f: Ruteforesporsel, h: Rutehjelp) {
      const oktId = tekst(f.kropp.okt) ?? "";
      const okt = ctx.hentOkt(oktId);
      if (!okt) return h.json(404, { feil: FIGURRUTETEKST.fantIkkeOkt });
      const input = f.kropp.input && typeof f.kropp.input === "object" && !Array.isArray(f.kropp.input) ? (f.kropp.input as Record<string, unknown>) : {};
      const arbeidsmappe = ctx.aktivArbeidsmappe(okt.id) ?? okt.arbeidsmappe;
      let avslag: string | undefined;
      const svar = await lagFigur(input, {
        arbeidsmappe,
        nokkel: okt.id,
        godkjenn: async (beskrivelse, godkjenningsinput) => {
          const r = ctx.godkjenn ? await ctx.godkjenn(okt.id, beskrivelse, godkjenningsinput) : null;
          if (!r) {
            avslag = FIGURRUTETEKST.ingenTur;
            return false;
          }
          if (!r.godkjent) avslag = r.melding;
          return r.godkjent;
        },
      });
      const tekstsvar = svar.feil && avslag ? avslag : svar.tekst;
      return h.json(200, {
        tekst: tekstsvar,
        bilder: !svar.feil && svar.png ? [{ data: svar.png.toString("base64"), mime: "image/png" }] : [],
        ...(svar.feil ? { feil: true } : {}),
      });
    },
  };
}

export { LAGFIGUR_TEKST, TABELLENDELSER };
