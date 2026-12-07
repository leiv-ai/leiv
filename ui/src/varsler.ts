/* Varsler fra Leiv i arbeidsflaten. Serveren sender { type: "varsel" } på GET /api/hendelser når en
   planlagt oppgave er ferdig, og ved «Send testvarsel» (src/varsling.ts). Her vises varselet:
   - alltid som en melding i arbeidsflaten (komponenter/Varselmeldinger.tsx)
   - utenfor skrivebordsappen også med nettleserens Notification API, når brukeren har gitt tillatelse og systemet
     ikke selv bekreftet varselet. I appen viser Electron varselet (det kommer fra «Leiv»). */
import { api } from "./api";
import { lyttPaHendelsestrom } from "./hendelsestrom";
import { skrivebord } from "./skrivebord";

export interface Varselhendelse {
  type: "varsel";
  id: string;
  tittel: string;
  tekst: string;
  tid: string;
  /** «app»: vist av skrivebordsappen. «system»: osascript, notify-send eller Windows-toast. */
  kanal: "app" | "system";
  /** «usikkert»: macOS sier ikke fra om varselet fra osascript faktisk ble vist. */
  systemvarsel: "levert" | "usikkert" | "ikke-levert";
  test?: boolean;
}

/** GET /api/varsler. */
export interface Varselstatus {
  kanal: "app" | "system";
  plattform: string;
  /** Hvor brukeren slår på varsler, på norsk. */
  hjelp: string;
}

/** POST /api/varsler/test. */
export interface Testvarselsvar {
  kanal: "app" | "system";
  systemvarsel: Varselhendelse["systemvarsel"];
  grunn?: string;
  melding: string;
  hjelp: string;
}

export const hentVarselstatus = () => api.hent<Varselstatus>("/varsler");
export const sendTestvarsel = () => api.send<Testvarselsvar>("/varsler/test");

export type Nettlesertillatelse = NotificationPermission | "ikke-stottet";

export function nettlesertillatelse(): Nettlesertillatelse {
  return typeof Notification === "undefined" ? "ikke-stottet" : Notification.permission;
}

/** Ber om lov til nettleservarsler. Må kalles mens brukeren klikker. Gjør ingenting i appen. */
export async function beOmNettleservarsler(): Promise<Nettlesertillatelse> {
  if (skrivebord() || typeof Notification === "undefined") return nettlesertillatelse();
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return nettlesertillatelse();
  }
}

/**
 * Om nettleseren skal vise varselet: bare utenfor appen, bare med tillatelse, og ikke når systemet allerede
 * bekreftet det (ellers kommer det to ganger, for eksempel med notify-send på Linux).
 */
export function skalViseNettleservarsel(h: Pick<Varselhendelse, "systemvarsel">, iApp: boolean, tillatelse: Nettlesertillatelse): boolean {
  return !iApp && tillatelse === "granted" && h.systemvarsel !== "levert";
}

function visNettleservarsel(h: Varselhendelse): void {
  try {
    // Samme «tag» i flere faner gir bare ett varsel.
    const n = new Notification(h.tittel, { body: h.tekst, tag: h.id, lang: "nb" });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {}
}

const erVarsel = (d: unknown): d is Varselhendelse => {
  const h = d as Partial<Varselhendelse> | null;
  return h?.type === "varsel" && typeof h.id === "string" && typeof h.tittel === "string" && typeof h.tekst === "string";
};

/**
 * Lytter på varsler. Kaller `vis` for hvert varsel (meldingen i arbeidsflaten) og viser nettleservarselet når det
 * passer. Ved hver (gjen)tilkobling spørres GET /api/varsler, slik at serveren vet at arbeidsflaten lytter.
 * Gir en funksjon som slutter å lytte.
 */
export function lyttPaVarsler(vis: (h: Varselhendelse) => void): () => void {
  const sett = new Set<string>();
  return lyttPaHendelsestrom(
    (data) => {
      if (!erVarsel(data) || sett.has(data.id)) return;
      sett.add(data.id);
      if (skalViseNettleservarsel(data, Boolean(skrivebord()), nettlesertillatelse())) visNettleservarsel(data);
      vis(data);
    },
    { tilkoblet: () => void hentVarselstatus().catch(() => {}) },
  );
}
