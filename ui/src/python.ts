/* Python for Leiv i grensesnittet: tekstene, hva veiviseren og Innstillinger viser, og installasjonen med fremdrift.
   Serveren installerer (src/python/installasjon.ts). Tekstene og logikken ligger her, så testene kan lese dem uten å
   laste komponentene. Tekstene er språkvasket med NB Borealis (sprakvask.json). */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Konfig, type Pythonstatus, type Status } from "./api";

export const PYTHONTEKSTER = {
  navn: "Python for Leiv",
  /** Den dempede linjen under navnet på Klar i veiviseren. */
  forklaring: (mb: number) => `Agentene kan skrive og kjøre små programmer, for eksempel for tabeller og figurer. Leiv laster ned cirka ${mb} MB.`,
  installert: "Installert",
  lasterNed: "Laster ned",
  /** Temaet i Innstillinger. */
  tema: "Python",
  temaInnhold: "Python og pakker til kommandoer",
  /** Innstillinger: anbefalingen når Python ikke er installert. */
  anbefaling: "Anbefalt. Agentene kan skrive og kjøre små programmer, for eksempel for tabeller og figurer.",
  /** Innstillinger: når Leivs Python er installert. */
  pakker: (versjon: string) => `Python ${versjon} med numpy, pandas, matplotlib, openpyxl, python-docx og python-pptx.`,
  /** Hvor det kommer fra (title på raden). */
  kilde: "Leiv laster ned Python fra python-build-standalone på GitHub og pakkene fra PyPI, og kontrollerer hver fil mot kontrollsummene i Leiv. Python legges i Leivs egen mappe og brukes bare av kommandoer i Leiv.",
  ikkeMac: "Python for Leiv finnes foreløpig bare for Mac.",
  /** Innstillinger: når en ny versjon av Leiv har nyere Python eller pakker enn den som er installert. */
  oppdatering: (mb: number) => `Det finnes en ny versjon med oppdaterte pakker. Cirka ${mb} MB.`,
  installer: "Installer",
  oppdater: "Oppdater",
  avbryt: "Avbryt",
  fjern: "Fjern",
  avbrutt: "Installasjonen ble avbrutt. Ingenting ble endret.",
} as const;

/* ---------- Veiviseren ---------- */

export type Pythonvalg =
  | { type: "skjult" }
  | { type: "bryter"; pa: boolean; mb: number }
  | { type: "installert" }
  | { type: "laster-ned"; andel: number };

/**
 * Raden «Python for Leiv» på Klar. Ingen rad fra eldre servere (uten `python`) eller der Leiv ikke tilbyr Python (Windows,
 * Linux). Bryteren er på som standard: serveren installerer når brukeren trykker Start, med mindre den er slått av («nei»).
 */
export function pythonvalg(s: Pick<Status, "python"> & { konfig: Pick<Konfig, "leivsPython"> }): Pythonvalg {
  const p = s.python;
  if (!p || !p.tilgjengelig) return { type: "skjult" };
  if (p.installert) return { type: "installert" };
  if (p.installerer) return { type: "laster-ned", andel: p.installerer.andel };
  return { type: "bryter", pa: s.konfig.leivsPython !== "nei", mb: p.nedlastingMB };
}

/* ---------- Innstillinger ---------- */

export type Pythonvisning =
  | { type: "skjult" }
  | { type: "ikke-mac" }
  | { type: "installert"; versjon: string; oppdatering: boolean; mb: number }
  | { type: "installerer"; andel: number; tekst: string }
  | { type: "ikke-installert"; mb: number };

/** Det Innstillinger › Python viser. `lokal` er installasjonen siden følger (fremdrift fra strømmen). */
export function pythonvisning(p: Pythonstatus | undefined, lokal?: { andel: number; tekst: string } | null): Pythonvisning {
  if (!p) return { type: "skjult" };
  if (!p.tilgjengelig) return { type: "ikke-mac" };
  if (lokal) return { type: "installerer", andel: lokal.andel, tekst: lokal.tekst };
  if (p.installerer) return { type: "installerer", andel: p.installerer.andel, tekst: p.installerer.tekst };
  if (p.installert) return { type: "installert", versjon: p.installert.versjon, oppdatering: p.oppdatering === true, mb: p.nedlastingMB };
  return { type: "ikke-installert", mb: p.nedlastingMB };
}

export const prosent = (andel: number) => `${Math.round(Math.max(0, Math.min(1, andel)) * 100)} %`;

/* ---------- Installasjonen ---------- */

type Pythonhendelse =
  | { type: "fremdrift"; steg: string; tekst: string; andel: number }
  | { type: "ferdig"; versjon: string }
  | { type: "feil"; melding: string; kode: string };

/**
 * Installer, avbryt og fjern Python fra Innstillinger. Installerer serveren allerede (fra veiviseren, ved oppstart eller i
 * en annen fane), følger siden med på den. Installasjonen fortsetter på serveren selv om siden lukkes.
 */
export function usePythoninstallasjon(status: Pythonstatus | undefined, oppdater: () => Promise<unknown>) {
  const [pagar, settPagar] = useState<{ andel: number; tekst: string } | null>(null);
  const [feil, settFeil] = useState("");
  const [avbrutt, settAvbrutt] = useState(false);
  const [fjerner, settFjerner] = useState(false);
  const folger = useRef(false);
  const montert = useRef(true);
  useEffect(() => {
    montert.current = true;
    return () => {
      montert.current = false;
    };
  }, []);

  const installer = useCallback(async () => {
    if (folger.current) return;
    folger.current = true;
    settFeil("");
    settAvbrutt(false);
    settPagar({ andel: 0, tekst: "" });
    let slutt = false;
    try {
      await api.strom<Pythonhendelse>("/python/installer", {}, (h) => {
        if (!montert.current) return;
        if (h.type === "fremdrift") settPagar({ andel: h.andel, tekst: h.tekst });
        else if (h.type === "feil") {
          slutt = true;
          if (h.kode === "avbrutt") settAvbrutt(true);
          else settFeil(h.melding);
        } else slutt = true;
      });
      if (!slutt && montert.current) settFeil("Forbindelsen til Leiv ble brutt. Prøv igjen.");
    } catch (e) {
      if (montert.current) settFeil((e as Error).message);
    } finally {
      folger.current = false;
      if (montert.current) settPagar(null);
      await oppdater().catch(() => {});
    }
  }, [oppdater]);

  // Serveren installerer allerede: følg med.
  const serverens = Boolean(status?.installerer);
  useEffect(() => {
    if (serverens && !folger.current) void installer();
  }, [serverens, installer]);

  const avbryt = useCallback(async () => {
    try {
      await api.send("/python/avbryt", {});
    } catch (e) {
      settFeil((e as Error).message);
    }
  }, []);

  const fjern = useCallback(async () => {
    settFeil("");
    settAvbrutt(false);
    settFjerner(true);
    try {
      await api.slett("/python");
      await oppdater();
    } catch (e) {
      settFeil((e as Error).message);
    } finally {
      settFjerner(false);
    }
  }, [oppdater]);

  return { pagar, feil: feil || status?.feil || "", avbrutt, fjerner, installer, avbryt, fjern };
}

export type Pythoninstallasjon = ReturnType<typeof usePythoninstallasjon>;
