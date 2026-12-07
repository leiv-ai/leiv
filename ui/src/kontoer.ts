/* Klient for agentene (Claude Code og Codex) og tekstene på Kontoer og i oppstartsveiviseren.
   Typene er kopiert for hånd fra src/agenter/typer.ts og må holdes like.
   Her står typer, faste tekster, tynne klientfunksjoner og en enkel krok. Modellvelgeren bruker
   `useAgentoppsett` og tekstene herfra. */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Turfeilkode } from "./api";
import { lyttPaHendelsestrom } from "./hendelsestrom";

/* ---------- Typer (kopi av src/agenter/typer.ts) ---------- */

export type AgentId = "claude-code" | "codex";
export type Agenttilstand = "sjekker" | "ma-installeres" | "installerer" | "ikke-innlogget" | "logger-inn" | "klar" | "trenger-tilsyn" | "ukjent";
export type Agenthandling = "installer" | "logg-inn" | "oppdater" | "sjekk-igjen" | "avbryt";
export type Installasjonskilde = "egen" | "leiv";

export interface Agentinstallasjon {
  kilde: Installasjonskilde;
  sti: string;
  versjon: string;
  nyeste?: string;
}

export type Agentinnloggingsmetode = "abonnement" | "api-nokkel" | "token" | "skyleverandor";

export interface Agentinnlogging {
  metode: Agentinnloggingsmetode;
  plan?: string;
  epost?: string;
  utloper?: string;
}

export type Agentadvarselkode = "api-nokkel-i-miljo" | "annen-innlogging" | "utloper-snart" | "trenger-git" | "gammel-versjon" | "egen-installasjon-virker-ikke";

export interface Agentadvarsel {
  kode: Agentadvarselkode;
  melding: string;
}

export type Installasjonssteg = "forbereder" | "git" | "laster-ned" | "kontrollerer" | "pakker-ut" | "tester" | "ferdig";

export interface Agentfremdrift {
  steg: Installasjonssteg;
  tekst: string;
  lastet?: number;
  totalt?: number;
}

export interface Innloggingsside {
  url: string;
  vert: string;
  apnet: boolean;
}

export interface Enhetskode {
  url: string;
  kode: string;
  utloper: string;
}

export interface Agentstatus {
  id: AgentId;
  navn: "Claude Code" | "Codex";
  konto: "Claude" | "ChatGPT";
  tilstand: Agenttilstand;
  handling: Agenthandling | null;
  installasjon?: Agentinstallasjon;
  innlogging?: Agentinnlogging;
  advarsler: Agentadvarsel[];
  fremdrift?: Agentfremdrift;
  innloggingsside?: Innloggingsside;
  enhetskode?: Enhetskode;
  feil?: string;
  sjekket: string;
}

export type Agentfeilkode =
  | "plattform-ikke-stottet"
  | "nedlasting-feilet"
  | "kontrollsum"
  | "test-feilet"
  | "opptatt"
  | "ikke-installert"
  | "avvist"
  | "tidsavbrudd"
  | "avbrutt-av-annen"
  | "abonnement-av"
  | "ukjent";

export type Agenthendelse =
  | { type: "status"; agent: Agentstatus }
  | { type: "fremdrift"; fremdrift: Agentfremdrift }
  | { type: "innloggingsside"; side: Innloggingsside }
  | { type: "enhetskode"; enhetskode: Enhetskode }
  | { type: "ferdig"; agent: Agentstatus }
  | { type: "feil"; kode: Agentfeilkode; melding: string; agent?: Agentstatus }
  | { type: "avbrutt"; agent?: Agentstatus };

export interface Innloggingsvalg {
  metode?: "nettleser" | "enhetskode";
}

export interface Agentinnstillingsendring {
  autoOppdater?: boolean;
  claudeBrukMiljonokkel?: boolean;
  /** Kommandoer og agenter får beholde nøkler fra miljøet (GITHUB_TOKEN, AWS_*). */
  miljonokler?: boolean;
}

/* ---------- Faste tekster. Endres her, ikke i komponentene. ---------- */

/** Knappene for å velge KI. Ingen leverandørlogoer på knappene, og aldri «Fortsett med …» eller «Logg inn med …». */
export const KNAPPETEKSTER = {
  claude: { tekst: "Bruk Claude-abonnementet", under: "via Claude Code" },
  chatgpt: { tekst: "Bruk ChatGPT-abonnementet", under: "via Codex" },
  gemini: { tekst: "Bruk Gemini", under: "API-nøkkel fra Google AI Studio" },
  lokal: { tekst: "Lokal modell", under: "Gratis og privat – kjører på maskinen din" },
  andre: { tekst: "Andre valg" },
} as const;

export const TILSTANDSTEKST: Record<Agenttilstand, string> = {
  sjekker: "Sjekker …",
  "ma-installeres": "Må installeres",
  installerer: "Installerer …",
  "ikke-innlogget": "Ikke logget inn",
  "logger-inn": "Logger inn …",
  klar: "Klar",
  "trenger-tilsyn": "Trenger tilsyn",
  ukjent: "Kunne ikke sjekke",
};

export const HANDLINGSTEKST: Record<Agenthandling, string> = {
  installer: "Installer",
  "logg-inn": "Logg inn",
  oppdater: "Oppdater",
  "sjekk-igjen": "Sjekk igjen",
  avbryt: "Avbryt",
};

/** Agenten bak hver abonnementsknapp. */
export const AGENT_FOR = { claude: "claude-code", chatgpt: "codex" } as const satisfies Record<string, AgentId>;

/** Tilbyderen i modellkatalogen for hver agent. */
export const TILBYDER_FOR_AGENT = { "claude-code": "claude-abonnement", codex: "chatgpt-abonnement" } as const satisfies Record<AgentId, string>;

/** Hva «Installer» henter, til `title` på knappen. */
export const INSTALLASJONSTEKST: Record<AgentId, string> = {
  "claude-code": "Leiv laster ned Claude Code fra downloads.claude.ai og kontrollerer at den er hel. Cirka 130 MB.",
  codex: "Leiv laster ned Codex fra releases.openai.com og kontrollerer at den er hel.",
};

/** Teksten mens innloggingen pågår. */
export const INNLOGGINGSTEKST = {
  fullfor: "Fullfør innloggingen i nettleseren.",
  apne: "Åpne innloggingssiden",
  engangskode: "Bruk engangskode i stedet",
  kodeGjelder: "Koden gjelder i 15 minutter. Skriv den bare inn hvis du selv startet innloggingen i Leiv.",
  visesKode: "Viser siden en kode? Avbryt og prøv igjen.",
} as const;

/** Bekreftelsene før utlogging og fjerning av nøkler (ordrett). */
export const BEKREFTELSER = {
  "claude-code": {
    tittel: "Logge ut av Claude Code?",
    tekst: "Du blir logget ut av Claude Code på hele maskinen, også i terminalen og i andre programmer.",
    knapp: "Logg ut",
  },
  codex: {
    tittel: "Logge ut av Codex?",
    tekst: "Dette logger også ut Codex i terminalen og i redigeringsprogrammet på denne maskinen.",
    knapp: "Logg ut",
  },
} as const satisfies Record<AgentId, { tittel: string; tekst: string; knapp: string }>;

/**
 * Bekreftelsen før en lagret nøkkel fjernes. `miljovariabel`: variabelen er også satt i miljøet, og Leiv bruker den igjen
 * når den lagrede nøkkelen er fjernet (den lagrede går foran).
 */
export function fjernNokkelBekreftelse(tilbyder: string, miljovariabel?: string): { tittel: string; tekst: string; knapp: string } {
  return {
    tittel: `Fjerne nøkkelen til ${tilbyder}?`,
    tekst: miljovariabel ? `Leiv bruker da nøkkelen i ${miljovariabel} igjen.` : `Modellene fra ${tilbyder} kan ikke brukes før du legger inn en ny.`,
    knapp: "Fjern",
  };
}

/** Prosent av nedlastingen, eller null når totalen ikke er kjent. */
export function prosent(f?: Agentfremdrift): number | null {
  if (!f?.totalt || f.lastet === undefined) return null;
  return Math.max(0, Math.min(100, Math.round((f.lastet / f.totalt) * 100)));
}

const METODETEKST: Record<Agentinnloggingsmetode, string> = {
  abonnement: "abonnement",
  "api-nokkel": "API-nøkkel",
  // «token» er et fagord. Samme ord som advarselen i src/agenter/status.ts.
  token: "tilgangsnøkkel",
  skyleverandor: "skyleverandør",
};

/** Kort statustekst til kort og rader: «Klar · Claude Max», «Installerer … 42 %», «Ikke logget inn». */
export function statustekst(a: Pick<Agentstatus, "tilstand" | "innlogging" | "fremdrift">): string {
  if (a.tilstand === "klar") {
    const m = a.innlogging?.metode;
    const ekstra = m && m !== "abonnement" ? METODETEKST[m] : a.innlogging?.plan;
    return ekstra ? `Klar · ${ekstra}` : "Klar";
  }
  if (a.tilstand === "installerer") {
    const p = prosent(a.fremdrift);
    return p === null ? TILSTANDSTEKST.installerer : `${TILSTANDSTEKST.installerer} ${p} %`;
  }
  return TILSTANDSTEKST[a.tilstand];
}

/** Prikken foran raden: grønn = klar, rød = trenger deg, grå = ikke satt opp. Prikken har alltid tekst ved siden av. */
export function prikkFor(a?: Pick<Agentstatus, "tilstand" | "advarsler">): "ok" | "rod" | "av" {
  if (!a) return "av";
  if (a.tilstand === "trenger-tilsyn") return "rod";
  if (a.tilstand === "klar") return a.advarsler.some((x) => x.kode === "utloper-snart") ? "rod" : "ok";
  return "av";
}

/** «Leivs kopi · 2.1.326» / «Din installasjon · 2.1.332». */
export function kildetekst(i?: Agentinstallasjon): string {
  if (!i) return "Ikke installert";
  return `${i.kilde === "leiv" ? "Leivs kopi" : "Din installasjon"} · ${i.versjon}`;
}

/** Knappen ved en advarsel. `null`: bare tekst. */
export function advarselknapp(kode: Agentadvarselkode): { tekst: string; handling: Agenthandling | "bruk-miljonokkel" } | null {
  switch (kode) {
    case "api-nokkel-i-miljo":
      return { tekst: "Bruk nøkkelen i stedet", handling: "bruk-miljonokkel" };
    case "annen-innlogging":
      return { tekst: "Logg inn med abonnementet", handling: "logg-inn" };
    case "utloper-snart":
      return { tekst: "Logg inn", handling: "logg-inn" };
    case "trenger-git":
      return { tekst: "Installer Git", handling: "installer" };
    case "gammel-versjon":
      return { tekst: "Oppdater", handling: "oppdater" };
    default:
      return null;
  }
}

/* ---------- Feil i en samtale som kan rettes med én knapp ---------- */

export type Feilkorthandling = "bytt-mappe" | "koble-til" | "kontoer" | "modeller" | "prov-igjen";

/** Knappen på kortet for hver feilkode. «Koble til» installerer om nødvendig og logger inn (én knapp gjør hele jobben). */
export const FEILKORT: Record<Turfeilkode, { knapp: string; handling: Feilkorthandling }> = {
  "mappe-utilgjengelig": { knapp: "Velg en annen mappe", handling: "bytt-mappe" },
  "ikke-innlogget": { knapp: "Koble til", handling: "koble-til" },
  "ma-installeres": { knapp: "Koble til", handling: "koble-til" },
  "trenger-tilsyn": { knapp: "Åpne Kontoer", handling: "kontoer" },
  "konto-sperret": { knapp: "Åpne Kontoer", handling: "kontoer" },
  betaling: { knapp: "Åpne Kontoer", handling: "kontoer" },
  "grense-nadd": { knapp: "Prøv igjen", handling: "prov-igjen" },
  "mangler-nokkel": { knapp: "Legg til nøkkel", handling: "kontoer" },
  "nokkel-avvist": { knapp: "Endre nøkkel", handling: "kontoer" },
  // Teksten fra serveren sier hva som må startes («Ollama svarer ikke på 127.0.0.1:11434. Start Ollama og prøv igjen.»).
  "lokal-nede": { knapp: "Prøv igjen", handling: "prov-igjen" },
  // Ollama kjører, men er opptatt eller laster modellen («Ollama har ikke svart på 15 minutter. …»).
  "lokal-treg": { knapp: "Prøv igjen", handling: "prov-igjen" },
  // Stoppet før noe ble skrevet: vises ikke som kort, men som den rolige linjen «Stoppet» med «Prøv igjen».
  stoppet: { knapp: "Prøv igjen", handling: "prov-igjen" },
  // En lagret modell for Claude Code eller Codex. Meldingen fra serveren sier hva som virker i stedet.
  "abonnement-av": { knapp: "Velg en annen modell", handling: "modeller" },
};

/** Feilkoden fra serveren, eller undefined når den ikke er en kjent `Turfeilkode` (da vises den vanlige røde linjen). */
export function feilkode(kode: unknown): Turfeilkode | undefined {
  return typeof kode === "string" && Object.prototype.hasOwnProperty.call(FEILKORT, kode) ? (kode as Turfeilkode) : undefined;
}

/** En feil som vises i samtalen. Med `kode` vises et kort med én knapp, ellers én rød linje. */
export interface Visfeil {
  melding: string;
  kode?: Turfeilkode;
  agent?: AgentId;
  tilbyder?: string;
}

// Eldre utgaver lagret mappefeilen som ren tekst.
function gammelMappefeil(melding: string): Partial<Visfeil> {
  if (melding === "Leiv får ikke lese arbeidsmappen. Velg en annen arbeidsmappe og prøv igjen."
    || /^Claude Code avsluttet med kode 1: Can't read the current directory \((?:EPERM|EACCES)\)\.(?: Start Claude Code from a different directory\.)?$/.test(melding.trim())) {
    return { kode: "mappe-utilgjengelig", melding: "Leiv får ikke lese arbeidsmappen. Velg en annen arbeidsmappe og prøv igjen." };
  }
  return {};
}

/**
 * Feilen fra siste tur, lagret i økten av serveren (`okt.feil`, se Oktfeil i src/okter.ts). Serveren fjerner den når
 * neste tur starter. Leses forsiktig, siden feltet ikke står i api.ts.
 */
export function lagretFeil(okt: object): Visfeil | null {
  const f = (okt as { feil?: unknown }).feil;
  if (typeof f === "string") return f.trim() ? { melding: f, ...gammelMappefeil(f) } : null;
  if (!f || typeof f !== "object") return null;
  const o = f as Record<string, unknown>;
  if (typeof o.melding !== "string" || !o.melding.trim()) return null;
  return {
    melding: o.melding,
    kode: feilkode(o.kode),
    ...(!o.kode && gammelMappefeil(o.melding)),
    agent: o.agent === "claude-code" || o.agent === "codex" ? o.agent : undefined,
    tilbyder: typeof o.tilbyder === "string" ? o.tilbyder : undefined,
  };
}

/* ---------- agenter_endret fra GET /api/hendelser (én felles forbindelse for hele siden, hendelsestrom.ts) ---------- */

type Agentlytter = (h: { type: string; id?: string }) => void;

/** Lytter på «agenter_endret» og «modellkatalog_endret». Gir en funksjon som slutter å lytte. */
export function lyttPaAgenter(ved: Agentlytter): () => void {
  return lyttPaHendelsestrom((data) => {
    const h = data as { type?: unknown; id?: unknown } | null;
    if (h?.type !== "agenter_endret" && h?.type !== "modellkatalog_endret") return;
    ved({ type: h.type, id: typeof h.id === "string" ? h.id : undefined });
  });
}

/* ---------- Klientfunksjoner ---------- */

/** GET /api/agenter. `frisk` sjekker på nytt i stedet for å bruke bufferen (60 s). */
export function hentAgenter(valg: { frisk?: boolean } = {}): Promise<{ agenter: Agentstatus[] }> {
  return api.hent<{ agenter: Agentstatus[] }>(`/agenter${valg.frisk ? "?frisk=1" : ""}`);
}

/** GET /api/agenter/:id. */
export function hentAgent(id: AgentId, valg: { frisk?: boolean } = {}): Promise<Agentstatus> {
  return api.hent<Agentstatus>(`/agenter/${id}${valg.frisk ? "?frisk=1" : ""}`);
}

/** POST /api/agenter/:id/installer (SSE). Installasjonen fortsetter på serveren om strømmen lukkes. */
export function installerAgent(id: AgentId, ved: (h: Agenthendelse) => void, signal?: AbortSignal): Promise<void> {
  return api.strom<Agenthendelse>(`/agenter/${id}/installer`, {}, ved, signal);
}

/** POST /api/agenter/:id/logg-inn (SSE). Lukkes strømmen før `ferdig`, avbryter serveren innloggingen. */
export function loggInnAgent(id: AgentId, valg: Innloggingsvalg, ved: (h: Agenthendelse) => void, signal?: AbortSignal): Promise<void> {
  return api.strom<Agenthendelse>(`/agenter/${id}/logg-inn`, valg, ved, signal);
}

/** POST /api/agenter/:id/avbryt: avbryter installasjon eller innlogging som pågår. */
export function avbrytAgent(id: AgentId): Promise<{ ok: true }> {
  return api.send<{ ok: true }>(`/agenter/${id}/avbryt`);
}

/** POST /api/agenter/:id/logg-ut. Logger ut på hele maskinen, så grensesnittet må spørre først. */
export function loggUtAgent(id: AgentId): Promise<Agentstatus> {
  return api.send<Agentstatus>(`/agenter/${id}/logg-ut`, { bekreftet: true });
}

/** PUT /api/agenter/innstillinger. */
export function lagreAgentinnstillinger(endring: Agentinnstillingsendring): Promise<{ agenter: Agentstatus[] }> {
  return api.send<{ agenter: Agentstatus[] }>("/agenter/innstillinger", endring, "PUT");
}

/* ---------- Krok for knappene «Installer» og «Logg inn» (veiviseren, Kontoer og modellvelgeren) ---------- */

export interface Agentoppsett {
  /** Siste kjente status (fra serveren eller fra strømmen). */
  agent: Agentstatus | undefined;
  /** true mens en installasjon eller innlogging fra denne kroken pågår. */
  arbeider: boolean;
  /** Norsk feilmelding fra siste forsøk. */
  feil: string;
  /** Kjører agentens neste handling (`agent.handling`). Etter en vellykket installasjon fortsetter den til innlogging. */
  kjor: (handling?: Agenthandling, valg?: Innloggingsvalg) => Promise<void>;
  avbryt: () => void;
  /** Henter statusen på nytt (`frisk`: uten buffer). */
  oppdater: (frisk?: boolean) => Promise<void>;
}

/**
 * Felles logikk bak knappene. Komponentene viser `agent.tilstand`, `agent.fremdrift`, `agent.innloggingsside` og
 * `agent.enhetskode`, og kaller `kjor()` og `avbryt()`. `vedKlar` kalles når agenten er klar etter en handling.
 */
export function useAgentoppsett(id: AgentId, valg: { start?: Agentstatus; aktiv?: boolean; vedKlar?: (a: Agentstatus) => void } = {}): Agentoppsett {
  const [agent, settAgent] = useState<Agentstatus | undefined>(valg.start);
  const [arbeider, settArbeider] = useState(false);
  const [feil, settFeil] = useState("");
  const kontroll = useRef<AbortController | null>(null);
  const vedKlar = useRef(valg.vedKlar);
  vedKlar.current = valg.vedKlar;

  const oppdater = useCallback(
    async (frisk = false) => {
      try {
        settAgent(await hentAgent(id, { frisk }));
      } catch (e) {
        settFeil((e as Error).message);
      }
    },
    [id],
  );

  useEffect(() => {
    if (valg.aktiv === false) return;
    if (!valg.start) void oppdater();
    return () => kontroll.current?.abort();
  }, [id, valg.aktiv]);

  // Endret et annet sted (en annen fane, Innstillinger, den daglige oppdateringen): hent på nytt når ingenting pågår her.
  const arbeiderRef = useRef(false);
  arbeiderRef.current = arbeider;
  useEffect(
    () =>
      valg.aktiv === false ? undefined : lyttPaAgenter((h) => {
        if (h.type === "agenter_endret" && (!h.id || h.id === id) && !arbeiderRef.current) void oppdater();
      }),
    [id, oppdater, valg.aktiv],
  );

  const strom = useCallback(
    async (handling: "installer" | "logg-inn", inn: Innloggingsvalg = {}): Promise<Agentstatus | undefined> => {
      const k = new AbortController();
      kontroll.current?.abort();
      kontroll.current = k;
      let siste: Agentstatus | undefined;
      const ved = (h: Agenthendelse) => {
        if (h.type === "status" || h.type === "ferdig") siste = h.agent;
        else if ((h.type === "feil" || h.type === "avbrutt") && h.agent) siste = h.agent;
        if (h.type === "feil") settFeil(h.melding);
        if (h.type === "fremdrift") settAgent((a) => (a ? { ...a, tilstand: "installerer", fremdrift: h.fremdrift } : a));
        else if (h.type === "innloggingsside") settAgent((a) => (a ? { ...a, tilstand: "logger-inn", innloggingsside: h.side } : a));
        else if (h.type === "enhetskode") settAgent((a) => (a ? { ...a, tilstand: "logger-inn", enhetskode: h.enhetskode } : a));
        else if (siste) settAgent(siste);
      };
      if (handling === "installer") await installerAgent(id, ved, k.signal);
      else await loggInnAgent(id, inn, ved, k.signal);
      return siste;
    },
    [id],
  );

  const kjor = useCallback(
    async (handling?: Agenthandling, inn?: Innloggingsvalg) => {
      const h = handling ?? agent?.handling ?? "sjekk-igjen";
      settFeil("");
      if (h === "avbryt") {
        kontroll.current?.abort();
        await avbrytAgent(id).catch(() => {});
        return oppdater(true);
      }
      if (h === "sjekk-igjen") return oppdater(true);
      settArbeider(true);
      try {
        let ny = await strom(h === "logg-inn" ? "logg-inn" : "installer", inn);
        if (h !== "logg-inn" && ny?.tilstand === "ikke-innlogget") ny = await strom("logg-inn", inn);
        if (ny?.tilstand === "klar") vedKlar.current?.(ny);
      } catch (e) {
        if ((e as Error).name !== "AbortError") settFeil((e as Error).message);
      } finally {
        settArbeider(false);
      }
    },
    [agent?.handling, id, oppdater, strom],
  );

  const avbryt = useCallback(() => void kjor("avbryt"), [kjor]);

  return { agent, arbeider, feil, kjor, avbryt, oppdater };
}
