/**
 * Workeren som leser meldingene fra visningsrammene.
 *
 * Hovedtråden i Leiv leser aldri `e.data` fra en ramme: en flom av store meldinger frøs Leiv i flere sekunder i forsøkene.
 * Visningsramme.tsx flytter derfor porten fra håndtrykket hit, og her tolkes alt med `tolkFraRamme`. Til hovedtråden går
 * bare små, kontrollerte objekter. Vakthunden fjerner en ramme som ikke svarer.
 *
 * Fra hovedtråden: { type: "ny", id, port }, { type: "fjern", id } og { type: "tema", id, tema }.
 * Til hovedtråden: { id, type: "klar" | "hoyde" | "parametre" | "feil" | "sperret", … } og { id, type: "stopp", grunn }.
 *
 * Logikken står i `lagRammevakt`, så testene kan kjøre den med en falsk port og falske klokker.
 */
import { GRENSER, tolkFraRamme, type FraRamme, type TilRamme } from "./protokoll";

export type Stoppgrunn = "svarer-ikke" | "for-mange-meldinger" | "ugyldig";
export type TilHovedtraad =
  | { id: string; type: "klar"; art: "figur" | "html" }
  | { id: string; type: "hoyde"; px: number }
  | { id: string; type: "parametre"; verdier: Record<string, string | number | boolean | null> }
  | { id: string; type: "feil"; melding: string }
  | { id: string; type: "sperret"; direktiv: string }
  | { id: string; type: "stopp"; grunn: Stoppgrunn };
export type FraHovedtraad =
  | { type: "ny"; id: string; port: Rammeport }
  | { type: "fjern"; id: string }
  | { type: "tema"; id: string; tema: "lys" | "mork" };

/** Det Workeren bruker av en MessagePort. */
export interface Rammeport {
  onmessage: ((e: { data: unknown }) => void) | null;
  onmessageerror?: ((e: unknown) => void) | null;
  postMessage(m: TilRamme): void;
  close(): void;
  start?(): void;
}

export interface Klokke {
  naa(): number;
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
}

const ekteKlokke: Klokke = {
  naa: () => Date.now(),
  setTimeout: (f, ms) => setTimeout(f, ms),
  clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
};

/** Høyst så mange høydemeldinger i sekundet til hovedtråden, og ventetiden før parametrene sendes. */
const HOYDE_PER_SEKUND = 10;
const PARAMETRE_VENT_MS = 200;
const id = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length <= 64 ? v : null);

export function lagRammevakt(send: (m: TilHovedtraad) => void, klokke: Klokke = ekteKlokke) {
  interface Ramme {
    port: Rammeport;
    klar: boolean;
    vakt: unknown;
    sekund: number;
    antall: number;
    hoydeSekund: number;
    hoydeAntall: number;
    sisteHoyde?: number;
    hoydeTimer?: unknown;
    parametre?: Record<string, string | number | boolean | null>;
    parametreTimer?: unknown;
    sperretSendt: boolean;
  }
  const rammer = new Map<string, Ramme>();

  const rydd = (rid: string) => {
    const r = rammer.get(rid);
    if (!r) return;
    rammer.delete(rid);
    klokke.clearTimeout(r.vakt);
    if (r.hoydeTimer !== undefined) klokke.clearTimeout(r.hoydeTimer);
    if (r.parametreTimer !== undefined) klokke.clearTimeout(r.parametreTimer);
    r.port.onmessage = null;
    if (r.port.onmessageerror !== undefined) r.port.onmessageerror = null;
    try {
      r.port.close();
    } catch {}
  };
  const stopp = (rid: string, grunn: Stoppgrunn) => {
    if (!rammer.has(rid)) return;
    rydd(rid);
    send({ id: rid, type: "stopp", grunn });
  };
  /** Vakthunden: `klar` innen 10 s, og så et livstegn minst hvert 5. sekund. */
  const settVakt = (rid: string, ms: number) => {
    const r = rammer.get(rid);
    if (!r) return;
    klokke.clearTimeout(r.vakt);
    r.vakt = klokke.setTimeout(() => stopp(rid, "svarer-ikke"), ms);
  };

  const sendHoyde = (rid: string, r: Ramme) => {
    r.hoydeTimer = undefined;
    if (r.sisteHoyde === undefined || !rammer.has(rid)) return;
    const naa = klokke.naa();
    const sekund = Math.floor(naa / 1000);
    if (sekund !== r.hoydeSekund) {
      r.hoydeSekund = sekund;
      r.hoydeAntall = 0;
    }
    if (r.hoydeAntall >= HOYDE_PER_SEKUND) {
      // Den siste høyden sendes når neste sekund begynner.
      r.hoydeTimer = klokke.setTimeout(() => sendHoyde(rid, r), (sekund + 1) * 1000 - naa);
      return;
    }
    r.hoydeAntall++;
    const px = r.sisteHoyde;
    r.sisteHoyde = undefined;
    send({ id: rid, type: "hoyde", px });
  };

  const melding = (rid: string, data: unknown) => {
    const r = rammer.get(rid);
    if (!r) return;
    const sekund = Math.floor(klokke.naa() / 1000);
    if (sekund !== r.sekund) {
      r.sekund = sekund;
      r.antall = 0;
    }
    if (++r.antall > GRENSER.meldingerPerSekund) return stopp(rid, "for-mange-meldinger");
    const m: FraRamme | null = tolkFraRamme(data);
    if (!m) return stopp(rid, "ugyldig");
    if (!r.klar && m.type !== "klar") {
      // Før «klar» er bare høyde, feil og sperret til nytte. Livstegn før «klar» flytter ikke fristen.
      if (m.type === "livstegn") return;
    }
    switch (m.type) {
      case "klar":
        if (r.klar) return;
        r.klar = true;
        settVakt(rid, GRENSER.livstegnFristMs);
        return send({ id: rid, type: "klar", art: m.art });
      case "livstegn":
        return settVakt(rid, GRENSER.livstegnFristMs);
      case "hoyde":
        r.sisteHoyde = m.px;
        if (r.hoydeTimer === undefined) sendHoyde(rid, r);
        return;
      case "parametre":
        r.parametre = m.verdier;
        if (r.parametreTimer === undefined) {
          r.parametreTimer = klokke.setTimeout(() => {
            r.parametreTimer = undefined;
            if (!rammer.has(rid) || !r.parametre) return;
            const verdier = r.parametre;
            r.parametre = undefined;
            send({ id: rid, type: "parametre", verdier: { ...verdier } });
          }, PARAMETRE_VENT_MS);
        }
        return;
      case "feil":
        return send({ id: rid, type: "feil", melding: m.melding });
      case "sperret":
        if (r.sperretSendt) return;
        r.sperretSendt = true;
        return send({ id: rid, type: "sperret", direktiv: m.direktiv });
    }
  };

  return {
    /** En melding fra hovedtråden. Ukjente meldinger ignoreres. */
    fraHovedtraad(data: unknown) {
      if (!data || typeof data !== "object") return;
      const m = data as Partial<FraHovedtraad> & { port?: Rammeport };
      const rid = id(m.id);
      if (!rid) return;
      if (m.type === "ny" && m.port && typeof m.port.postMessage === "function") {
        rydd(rid);
        const port = m.port;
        rammer.set(rid, { port, klar: false, vakt: undefined, sekund: -1, antall: 0, hoydeSekund: -1, hoydeAntall: 0, sperretSendt: false });
        port.onmessage = (e) => melding(rid, e.data);
        // En melding som ikke kan pakkes ut (for eksempel en SharedArrayBuffer), er ugyldig.
        port.onmessageerror = () => stopp(rid, "ugyldig");
        port.start?.();
        settVakt(rid, GRENSER.klarInnenMs);
      } else if (m.type === "fjern") {
        rydd(rid);
      } else if (m.type === "tema" && (m.tema === "lys" || m.tema === "mork")) {
        const r = rammer.get(rid);
        if (r) {
          try {
            r.port.postMessage({ type: "tema", tema: m.tema });
          } catch {}
        }
      }
    },
    /** Antall rammer Workeren følger med på (for testene). */
    antall: () => rammer.size,
  };
}

/* I en Worker (ikke i testene): koble vakten til meldingene fra hovedtråden. */
declare const WorkerGlobalScope: { new (): unknown } | undefined;
if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) {
  const traad = self as unknown as { postMessage(m: TilHovedtraad): void; onmessage: ((e: MessageEvent) => void) | null };
  const vakt = lagRammevakt((m) => traad.postMessage(m));
  traad.onmessage = (e) => vakt.fraHovedtraad(e.data);
}
