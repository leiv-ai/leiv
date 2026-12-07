/*
 * Lysbilder og sider for lysbildekortet og PowerPoint-visningen.
 *
 * Lagene, i denne rekkefølgen:
 * 1. LibreOffice på serveren lager en PDF og bilder av hver side (`Forhandsvisning`). Uten rastrering er bildene null,
 *    og panelet viser PDF-en i en <iframe>.
 * 2. Uten LibreOffice gjengir `@aiden0z/pptx-renderer` lysbildene i grensesnittet (panel/aiden.ts, lastet latt).
 * 3. Alltid: disposisjonen (titler, punkter og notater fra serveren). Den er reserven når lag 2 ikke kan lastes, og
 *    teksten skjermlesere får.
 *
 * Endres filen (ny `versjon`), lages forhåndsvisningen på nytt, høyst én gang i sekundet. Det gamle står til det nye er
 * klart, så ingenting blinker.
 */
import { useEffect, useRef, useState } from "react";
import { forhandsvis, hentBytes, hentDisposisjon, hentFilvisningsstatus } from "./klient";
import type { Aidenvisning } from "./panel/aiden";
import type { Disposisjon, Filinfo, Filvisningsstatus, Forhandsvisning, Forhandsvisningsfeil } from "./typer";
import { lagDisposisjonsbuffer } from "./disposisjonsbuffer";

export type { Aidenvisning } from "./panel/aiden";

export interface Lysbilder {
  /** 1: bilder fra LibreOffice (eller PDF-en). 2: gjengitt i grensesnittet. 3: bare disposisjonen. */
  lag?: 1 | 2 | 3;
  tilstand: "henter" | "lager" | "klar" | "feil";
  /** «3 av 12» mens bildene lages. */
  fremdrift?: { ferdig: number; av: number };
  /** Antall lysbilder eller sider, 0 når det ikke er kjent ennå. */
  antall: number;
  forhandsvisning?: Forhandsvisning;
  aiden?: Aidenvisning;
  disposisjon?: Disposisjon;
  feil?: Forhandsvisningsfeil;
  /** Status for serveren (LibreOffice og rastrering), når den er hentet. */
  status?: Filvisningsstatus;
}

/* ---------- Status hentes én gang per minutt ---------- */
let status: { tid: number; svar: Promise<Filvisningsstatus> } | undefined;
export function filvisningsstatus(): Promise<Filvisningsstatus> {
  if (status && Date.now() - status.tid < 60_000) return status.svar;
  const svar = hentFilvisningsstatus().catch((): Filvisningsstatus => ({ libreoffice: false, rastrering: false, visning: null, figurer: false }));
  status = { tid: Date.now(), svar };
  return svar;
}

/* ---------- Lag 2 lastes én gang ---------- */
let aidenmodul: Promise<typeof import("./panel/aiden")> | undefined;
/** For testene og røyktesten: lat som om gjengiveren ikke kan lastes (gir lag 3). */
export function lastAiden(): Promise<typeof import("./panel/aiden")> {
  if (typeof window !== "undefined" && (window as { __leivUtenAiden?: boolean }).__leivUtenAiden) return Promise.reject(new Error("Uten gjengiver"));
  aidenmodul ??= import("./panel/aiden").catch((e: unknown) => {
    aidenmodul = undefined;
    throw e;
  });
  return aidenmodul;
}

/* ---------- Forhåndsvisninger deles mellom kortet og panelet ---------- */
interface Delt {
  hendelser: ((h: { fremdrift?: { ferdig: number; av: number }; klar?: Forhandsvisning; feil?: Forhandsvisningsfeil }) => void)[];
  svar?: { klar?: Forhandsvisning; feil?: Forhandsvisningsfeil };
  ferdig: boolean;
}
const delte = new Map<string, Delt>();

/** Én forespørsel per (økt, rot, sti, versjon, sider), delt mellom alle som viser filen. */
function delForhandsvisning(oktId: string, info: Filinfo, sider: string | undefined, ved: Delt["hendelser"][number]): void {
  const nokkel = `${oktId}|${info.rot}|${info.sti}|${info.versjon}|${sider ?? ""}`;
  let d = delte.get(nokkel);
  if (d?.ferdig && d.svar) {
    ved(d.svar);
    return;
  }
  if (d) {
    d.hendelser.push(ved);
    return;
  }
  d = { hendelser: [ved], ferdig: false };
  delte.set(nokkel, d);
  if (delte.size > 40) delte.delete(delte.keys().next().value!);
  const dd = d;
  const send = (h: Parameters<Delt["hendelser"][number]>[0]) => dd.hendelser.forEach((f) => f(h));
  forhandsvis(oktId, { sti: info.sti, rot: info.rot, ...(sider ? { sider } : {}) }, (h) => {
    if (h.type === "fremdrift") send({ fremdrift: { ferdig: h.ferdig, av: h.av } });
    else if (h.type === "klar") {
      dd.svar = { klar: h.forhandsvisning };
      dd.ferdig = true;
      send(dd.svar);
    } else {
      dd.svar = { feil: h.kode };
      dd.ferdig = true;
      send(dd.svar);
    }
  })
    .then(() => {
      if (!dd.ferdig) {
        dd.svar = { feil: "kunne-ikke" };
        dd.ferdig = true;
        send(dd.svar);
      }
    })
    .catch((e: unknown) => {
      // 415 og andre feil fra ruta: kunne ikke. Mislyktes kallet, glemmes det, så neste visning prøver igjen.
      delte.delete(nokkel);
      void e;
      dd.svar = { feil: "kunne-ikke" };
      dd.ferdig = true;
      send(dd.svar);
    });
}

const disposisjoner = lagDisposisjonsbuffer<Disposisjon>();
function disposisjonFor(oktId: string, info: Filinfo): Promise<Disposisjon | undefined> {
  return disposisjoner(`${oktId}|${info.rot}|${info.sti}|${info.versjon}`, () => hentDisposisjon(oktId, info.sti, info.rot));
}

const harBilder = (f?: Forhandsvisning) => Boolean(f?.bilder.some(Boolean));

export interface Lysbildevalg {
  /** Start først når kortet er synlig (IntersectionObserver). Panelet sender true. */
  synlig?: boolean;
  /** Sidene som skal bli bilder ("alle", "1-7" …). Uten verdi velger serveren etter filtypen. */
  sider?: string;
  /** Lysbildekortet vil ha bilder: uten rastrering brukes lag 2 for pptx i stedet for PDF-en. */
  vilHaBilder?: boolean;
}

/**
 * Lysbildene i en pptx (eller sidene i en PDF) i lagene over. `info` er filen fra oppslaget. Gir den siste tilstanden;
 * en ny versjon av filen bytter innholdet først når det nye er klart.
 */
export function useLysbilder(oktId: string | undefined, info: Filinfo | undefined, valg: Lysbildevalg = {}): Lysbilder {
  const { synlig = true, sider, vilHaBilder = false } = valg;
  const [l, settL] = useState<Lysbilder>({ tilstand: "henter", antall: 0 });
  const sist = useRef(0);
  const aidenRef = useRef<Aidenvisning | undefined>(undefined);
  const erPptx = info?.visning === "pptx";
  const erPdf = info?.visning === "pdf";
  const nokkel = info && (erPptx || erPdf) ? `${info.rot}|${info.sti}|${info.versjon}` : "";

  useEffect(() => () => aidenRef.current?.lukk(), []);

  useEffect(() => {
    if (!oktId || !info || !nokkel || !synlig) return;
    let aktiv = true;
    let tidtaker: ReturnType<typeof setTimeout> | undefined;
    const oppdater = (endring: Partial<Lysbilder>) => aktiv && settL((f) => ({ ...f, ...endring }));

    const kjor = async () => {
      sist.current = Date.now();
      const st = await filvisningsstatus();
      if (!aktiv) return;
      oppdater({ status: st });
      const disp = erPptx ? disposisjonFor(oktId, info) : Promise.resolve(undefined);
      void disp.then((d) => d && aktiv && settL((f) => ({ ...f, disposisjon: d, antall: f.antall || d.lysbilder.length })));

      const lag2 = async (): Promise<void> => {
        try {
          const [m, bytes] = await Promise.all([lastAiden(), hentBytes(info)]);
          if (!aktiv) return;
          const ny = await m.apnePresentasjon(bytes);
          if (!aktiv) {
            ny.lukk();
            return;
          }
          aidenRef.current?.lukk();
          aidenRef.current = ny;
          oppdater({ lag: 2, tilstand: "klar", aiden: ny, antall: ny.antall, fremdrift: undefined });
        } catch {
          const d = await disp;
          if (!aktiv) return;
          oppdater({ lag: 3, tilstand: d ? "klar" : "feil", antall: d?.lysbilder.length ?? 0, fremdrift: undefined });
        }
      };

      const kanLage = erPptx ? st.libreoffice : st.rastrering;
      if (!kanLage) {
        if (erPptx) return lag2();
        oppdater({ tilstand: "feil", feil: "ingen-konverterer" });
        return;
      }
      await new Promise<void>((ferdig) => {
        delForhandsvisning(oktId, info, sider, (h) => {
          if (!aktiv) return ferdig();
          if (h.fremdrift) {
            const fremdrift = h.fremdrift;
            if (aktiv) settL((f) => ({ ...f, fremdrift, antall: fremdrift.av, tilstand: f.lag ? f.tilstand : "lager" }));
            return;
          }
          if (h.klar) {
            const f = h.klar;
            if (erPptx && vilHaBilder && !harBilder(f)) {
              void lag2().then(ferdig);
              return;
            }
            aidenRef.current?.lukk();
            aidenRef.current = undefined;
            oppdater({ lag: 1, tilstand: "klar", forhandsvisning: f, antall: f.sider, aiden: undefined, fremdrift: undefined, feil: undefined });
          } else if (h.feil) {
            if (erPptx) {
              void lag2().then(ferdig);
              return;
            }
            oppdater({ tilstand: "feil", feil: h.feil, fremdrift: undefined });
          }
          ferdig();
        });
      });
    };

    // Høyst én ny forhåndsvisning i sekundet per fil.
    const vent = Math.max(0, 1000 - (Date.now() - sist.current));
    if (vent > 0 && sist.current) tidtaker = setTimeout(() => void kjor(), vent);
    else void kjor();
    return () => {
      aktiv = false;
      clearTimeout(tidtaker);
    };
    // info leses gjennom nokkel (rot, sti og versjon).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oktId, nokkel, synlig, sider, vilHaBilder]);

  return l;
}
