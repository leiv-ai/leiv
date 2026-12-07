/**
 * Rutene for «Om meg» og minnet. Monteres i src/server.ts etter at nøkkelen, Origin og Sec-Fetch-Site er sjekket og kroppen
 * er lest (se src/rutekontekst.ts). Samme nøkkelkrav som resten av API-et: MCP-nøkkelen gir 401.
 *
 *   GET    /minne                 alt som vises i Innstillinger › Om meg og Minne
 *   PUT    /minne/om-meg          { navn?, jobb?, arbeidsmate?, erfaringKi?, … }  → { omMeg } eller 400 { feil, felt }
 *   DELETE /minne/om-meg          tømmer «Om meg»
 *   PATCH  /minne/innstillinger   { laering?, omMegPa? }
 *   POST   /minne                 { tekst, prosjektId?, bareLokalt? } eller { gjenopprett: Minne }
 *   PATCH  /minne/:id             { tekst?, prosjektId?: string | null, bareLokalt?: boolean, status?: "aktiv" }
 *   DELETE /minne/:id             ?angre=1 når det er «Angre» i samtalen → { ok, minne }
 *   DELETE /minne                 { bekreft: true } → «Glem alt»
 *
 * Og fra Leivs MCP-server (bare MCP-nøkkelen for samtalen, bare mens en tur går): `internMinne` for POST /intern/minne.
 *
 * Ingen feilmelding eller logglinje gjengir teksten som ble avvist. Alle endringer fra brukeren øker `brukerversjon`, så
 * utdraget i samtalene lages på nytt ved neste melding.
 */
import { finnModell, lesKonfig } from "./konfig.js";
import { listProsjekter, hentProsjekt } from "./prosjekter.js";
import { skymottaker } from "./agent/modellbytte.js";
import type { Okt } from "./okter.js";
import type { Ruteforesporsel, Rutehjelp } from "./rutekontekst.js";
import {
  AVVIST_BRUKER,
  MINNEGRENSER,
  MINNESVAR,
  MINNET_FULLT_BRUKER,
  fjernFraGlemte,
  glemteMinner,
  kontrollerMinne,
  lesMinne,
  merknad,
  nyId,
  omBrukeren,
  oppdaterMinne,
  rensTekst,
  utforGlem,
  utforHusk,
  validerOmMeg,
  type Minne,
  type Minnefil,
  type Minnetilstand,
} from "./minne.js";

export interface Minnerutevalg {
  /** Samtalen, også mens en tur går (da objektet turen jobber i). */
  hentOkt: (id: string) => Okt | undefined;
  lagreOkt: (okt: Okt) => void;
}

/** Mottakeren med standardmodellen, til linjen «Nå: …» i grensesnittet. */
function mottakerNa(): { navn: string; til?: string; lokal: boolean } {
  const k = lesKonfig();
  const modell = finnModell(k);
  if (!modell) return { navn: "", lokal: true };
  const til = skymottaker(modell);
  return { navn: modell.navn, ...(til ? { til } : {}), lokal: !til };
}

/** Minnene som får plass i instruksen med standardmodellen, og de som ikke består kontrollen. */
function iBruk(fil: Minnefil): { iBruk: string[]; ikkeMed: string[]; brukesIkke: string[] } {
  const lokal = mottakerNa().lokal;
  const ut = { iBruk: new Set<string>(), ikkeMed: new Set<string>(), brukesIkke: new Set<string>() };
  const prosjekter = [undefined, ...new Set(fil.minner.map((m) => m.prosjektId).filter((p): p is string => Boolean(p)))];
  for (const prosjektId of prosjekter) {
    const u = omBrukeren({ fil, prosjektId, lokal, modus: lokal ? "lokal" : "full", omfang: "samtale" });
    for (const id of u.ider) ut.iBruk.add(id);
    for (const id of u.ikkeMed) ut.ikkeMed.add(id);
    for (const id of u.brukesIkke) ut.brukesIkke.add(id);
  }
  // Et minne som er med i ett utvalg, er i bruk selv om det ikke fikk plass i et annet.
  return { iBruk: [...ut.iBruk], ikkeMed: [...ut.ikkeMed].filter((id) => !ut.iBruk.has(id)), brukesIkke: [...ut.brukesIkke] };
}

function oversikt(fil: Minnefil) {
  const navn = new Map(listProsjekter().map((p) => [p.id, p.navn]));
  const bruk = iBruk(fil);
  return {
    laering: fil.laering,
    omMegPa: fil.omMegPa,
    omMeg: fil.omMeg,
    minner: fil.minner.map((m) => ({ ...m, ...(m.prosjektId ? { prosjektnavn: navn.get(m.prosjektId) ?? "" } : {}) })),
    iBruk: bruk.iBruk,
    ikkeMed: bruk.ikkeMed,
    brukesIkke: bruk.brukesIkke,
    glemt: glemteMinner(),
    mottaker: mottakerNa(),
    grenser: {
      tegn: MINNEGRENSER.tegnMaks,
      aktiveAlle: MINNEGRENSER.aktiveAlle,
      aktivePerProsjekt: MINNEGRENSER.aktivePerProsjekt,
      omMeg: MINNEGRENSER.omMeg,
    },
  };
}

class Rutefeil extends Error {
  constructor(
    readonly status: number,
    melding: string,
  ) {
    super(melding);
  }
}

/** Kontrollerer en tekst fra brukeren (Innstillinger, «Husk» på et forslag, «Husk likevel»). Gir den vaskede teksten. */
function brukertekst(tekst: unknown): string {
  if (typeof tekst !== "string") throw new Rutefeil(400, AVVIST_BRUKER.lengde!);
  const t = rensTekst(tekst);
  const avvist = kontrollerMinne(t, "bruker");
  if (avvist) throw new Rutefeil(400, AVVIST_BRUKER[avvist] ?? AVVIST_BRUKER.lengde!);
  return t;
}

/** Kaster 409 når det ikke er plass til ett aktivt minne til med dette omfanget. */
function sjekkPlass(f: Minnefil, prosjektId: string | undefined, unntak?: string): void {
  const antall = f.minner.filter((m) => m.status === "aktiv" && m.id !== unntak && (prosjektId ? m.prosjektId === prosjektId : !m.prosjektId)).length;
  if (antall >= (prosjektId ? MINNEGRENSER.aktivePerProsjekt : MINNEGRENSER.aktiveAlle)) throw new Rutefeil(409, MINNET_FULLT_BRUKER);
}

const gyldigProsjekt = (id: unknown): string | undefined => {
  if (typeof id !== "string" || !id) return undefined;
  if (!hentProsjekt(id)) throw new Rutefeil(400, "Fant ikke prosjektet.");
  return id;
};

/** Ny id som ikke finnes, eller id-en fra «Husk likevel» når den er ledig. */
function idFor(f: Minnefil, onsket?: unknown): string {
  if (typeof onsket === "string" && /^m_[a-z0-9]{6}$/.test(onsket) && !f.minner.some((m) => m.id === onsket)) return onsket;
  return nyId(f);
}

/**
 * Svarer på rutene for minnet og gir true, eller gir false når forespørselen hører til en annen rute.
 */
export function minnerute(f: Ruteforesporsel, h: Rutehjelp, valg: Minnerutevalg): boolean {
  const { metode: m, del, kropp, url } = f;
  if (del[1] !== "minne") return false;
  /** Legger en merknad i samtalen minnet kom fra, så modellen får vite det i neste melding. */
  const merk = (minne: Pick<Minne, "oktId" | "bareLokalt">, tekst: string) => {
    if (!minne.oktId || minne.bareLokalt) return;
    const okt = valg.hentOkt(minne.oktId);
    if (!okt) return;
    okt.minnemerknader = [...(okt.minnemerknader ?? []), tekst].slice(-20);
    valg.lagreOkt(okt);
  };
  try {
    if (del.length === 2) {
      if (m === "GET") return h.json(200, oversikt(lesMinne())), true;
      if (m === "POST") {
        const gjenopprett = kropp.gjenopprett && typeof kropp.gjenopprett === "object" ? (kropp.gjenopprett as Partial<Minne>) : undefined;
        const tekst = brukertekst(gjenopprett ? gjenopprett.tekst : kropp.tekst);
        const prosjektId = gyldigProsjekt(gjenopprett ? gjenopprett.prosjektId : kropp.prosjektId);
        const minne = oppdaterMinne((fil) => {
          sjekkPlass(fil, prosjektId);
          const naa = new Date().toISOString();
          const ny: Minne = {
            id: idFor(fil, gjenopprett?.id),
            tekst,
            status: "aktiv",
            kilde: gjenopprett?.kilde === "samtale" ? "samtale" : "bruker",
            ...(prosjektId ? { prosjektId } : {}),
            bareLokalt: (gjenopprett ? gjenopprett.bareLokalt : kropp.bareLokalt) === true,
            ...(gjenopprett && typeof gjenopprett.oktId === "string" ? { oktId: gjenopprett.oktId } : {}),
            ...(gjenopprett && typeof gjenopprett.oktTittel === "string" ? { oktTittel: gjenopprett.oktTittel.slice(0, 200) } : {}),
            opprettet: gjenopprett && typeof gjenopprett.opprettet === "string" ? gjenopprett.opprettet : naa,
            endret: naa,
          };
          fil.minner.push(ny);
          fil.brukerversjon++;
          return ny;
        });
        if (gjenopprett) {
          fjernFraGlemte(minne.id);
          merk(minne, merknad.gjenopprettet(minne));
        }
        return h.json(200, minne), true;
      }
      if (m === "DELETE") {
        if (kropp.bekreft !== true) throw new Rutefeil(400, "Bekreft at alt skal glemmes.");
        const antall = oppdaterMinne((fil) => {
          const n = fil.minner.length;
          fil.minner = [];
          fil.brukerversjon++;
          return n;
        });
        return h.json(200, { ok: true, antall }), true;
      }
      return false;
    }

    if (del[2] === "om-meg" && del.length === 3) {
      if (m === "PUT") {
        const r = validerOmMeg(kropp);
        if (!r.ok) return h.json(400, { feil: r.feil, felt: r.felt }), true;
        const omMeg = oppdaterMinne((fil) => {
          fil.omMeg = r.omMeg;
          fil.brukerversjon++;
          return fil.omMeg;
        });
        return h.json(200, { omMeg }), true;
      }
      if (m === "DELETE") {
        oppdaterMinne((fil) => {
          fil.omMeg = {};
          fil.brukerversjon++;
        });
        return h.json(200, { ok: true }), true;
      }
      return false;
    }

    if (del[2] === "innstillinger" && del.length === 3) {
      if (m !== "PATCH") return false;
      if (kropp.laering !== undefined && kropp.laering !== "pa" && kropp.laering !== "av" && kropp.laering !== "spor") throw new Rutefeil(400, "Ugyldig valg for minnet.");
      if (kropp.omMegPa !== undefined && typeof kropp.omMegPa !== "boolean") throw new Rutefeil(400, "Ugyldig valg for «Om meg».");
      const svar = oppdaterMinne((fil) => {
        if (kropp.laering !== undefined) fil.laering = kropp.laering as Minnefil["laering"];
        if (typeof kropp.omMegPa === "boolean") fil.omMegPa = kropp.omMegPa;
        fil.brukerversjon++;
        return { laering: fil.laering, omMegPa: fil.omMegPa };
      });
      return h.json(200, svar), true;
    }

    // /minne/:id
    if (del.length !== 3 || !/^m_[a-z0-9]{6}$/.test(del[2] ?? "")) return false;
    const id = del[2]!;
    if (m === "PATCH") {
      const tekst = kropp.tekst !== undefined ? brukertekst(kropp.tekst) : undefined;
      const prosjektId = kropp.prosjektId === null ? null : kropp.prosjektId !== undefined ? gyldigProsjekt(kropp.prosjektId) : undefined;
      if (kropp.status !== undefined && kropp.status !== "aktiv") throw new Rutefeil(400, "Ugyldig status.");
      if (kropp.bareLokalt !== undefined && typeof kropp.bareLokalt !== "boolean") throw new Rutefeil(400, "Ugyldig valg for lokale modeller.");
      const r = oppdaterMinne((fil) => {
        const x = fil.minner.find((y) => y.id === id);
        if (!x) throw new Rutefeil(404, "Fant ikke minnet.");
        const varForslag = x.status === "forslag";
        // «Husk» på et forslag kontrolleres som et nytt minne fra brukeren.
        const nyTekst = tekst ?? (varForslag ? brukertekst(x.tekst) : x.tekst);
        const nyttProsjekt = prosjektId === null ? undefined : (prosjektId ?? x.prosjektId);
        // Et forslag som bytter ut et annet minne: det gamle får den nye teksten, og forslaget forsvinner.
        const gammel = varForslag && kropp.status === "aktiv" && x.erstatter ? fil.minner.find((y) => y.id === x.erstatter && y.status === "aktiv") : undefined;
        if (gammel) {
          gammel.tekst = nyTekst;
          gammel.bareLokalt = gammel.bareLokalt || x.bareLokalt;
          gammel.endret = new Date().toISOString();
          fil.minner = fil.minner.filter((y) => y.id !== x.id);
          fil.brukerversjon++;
          return { minne: { ...gammel }, forslag: true };
        }
        if ((kropp.status === "aktiv" && varForslag) || nyttProsjekt !== x.prosjektId) sjekkPlass(fil, nyttProsjekt, varForslag ? undefined : x.id);
        x.tekst = nyTekst;
        if (nyttProsjekt) x.prosjektId = nyttProsjekt;
        else delete x.prosjektId;
        if (typeof kropp.bareLokalt === "boolean") x.bareLokalt = kropp.bareLokalt;
        if (kropp.status === "aktiv") {
          x.status = "aktiv";
          delete x.grunn;
          delete x.erstatter;
        }
        x.endret = new Date().toISOString();
        fil.brukerversjon++;
        return { minne: { ...x }, forslag: varForslag && kropp.status === "aktiv" };
      });
      if (r.forslag) merk(r.minne, merknad.godtatt(r.minne));
      else if (tekst !== undefined) merk(r.minne, merknad.endret(r.minne));
      return h.json(200, r.minne), true;
    }
    if (m === "DELETE") {
      const slettet = oppdaterMinne((fil) => {
        const x = fil.minner.find((y) => y.id === id);
        if (!x) throw new Rutefeil(404, "Fant ikke minnet.");
        fil.minner = fil.minner.filter((y) => y.id !== id);
        fil.brukerversjon++;
        return x;
      });
      const angre = url.searchParams.get("angre") === "1";
      merk(slettet, slettet.status === "forslag" ? merknad.avslatt(slettet) : angre ? merknad.angret(slettet) : merknad.slettet(slettet));
      return h.json(200, { ok: true, minne: slettet }), true;
    }
    return false;
  } catch (e) {
    if (e instanceof Rutefeil) return h.json(e.status, { feil: e.message }), true;
    throw e;
  }
}

/** Turen `/api/intern/minne` gjelder, slik server.ts kjenner den. */
export interface InternTur {
  okt: Okt;
  planlagt?: unknown;
  minnetilstand: Minnetilstand;
}

/**
 * POST /api/intern/minne fra Leivs MCP-server: `husk` og `glem` for Claude Code og Codex. Server.ts har sjekket at nøkkelen er
 * MCP-nøkkelen for samtalen i `okt`. Her sjekkes det at en tur går, at den ikke er en planlagt oppgave eller en case, og at
 * minnet er slått på. Deretter kjøres de samme funksjonene som i Leivs egen løkke. Det finnes ingen intern rute som lister minner.
 */
export function internMinne(kropp: Record<string, unknown>, tur: InternTur | undefined): { status: number; svar: { tekst: string; feil?: boolean } } {
  if (!tur) return { status: 409, svar: { tekst: "Minnet kan bare brukes mens Leiv jobber med en melding.", feil: true } };
  const handling = kropp.handling;
  if (handling !== "husk" && handling !== "glem") return { status: 400, svar: { tekst: "Ukjent handling.", feil: true } };
  if (tur.planlagt || tur.okt.kurscase || !tur.minnetilstand.verktoy || (tur.okt.avslatteVerktoy ?? []).includes("minne") || lesMinne().laering === "av") {
    return { status: 200, svar: { tekst: MINNESVAR.ikkeTilgjengelig, feil: true } };
  }
  const input = kropp.input && typeof kropp.input === "object" && !Array.isArray(kropp.input) ? (kropp.input as Record<string, unknown>) : {};
  const r = handling === "husk" ? utforHusk(input, { okt: tur.okt, tilstand: tur.minnetilstand }) : utforGlem(input, { okt: tur.okt, tilstand: tur.minnetilstand });
  return { status: 200, svar: { tekst: r.innhold, ...(r.feil ? { feil: true } : {}) } };
}
