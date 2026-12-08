/**
 * Styrke: hvor mye modellen tenker før den svarer (resonneringsinnsats, engelsk «reasoning effort»), og Ultracode (Claude
 * Code) og Ultra (Codex), der agenten deler store oppgaver på flere agenter.
 *
 * Ren modul uten I/O. Tabellen gjelder modellene i de faste listene i src/modellkatalog.ts. OpenRouter og Ollama får
 * nivåene fra tjenesten (`styrkeFraOpenRouter`, `styrkeFraOllama`). Grensesnittet har en kopi av typene og reglene i
 * ui/src/styrke.ts, så det som er markert i modellvelgeren, er det som sendes.
 */
import type { TilbyderId } from "./modellkatalog.js";

export type Styrke = "av" | "pa" | "lav" | "middels" | "hoy" | "ekstra-hoy" | "maks";

/** Alle nivåene, fra lavest. «Av» og «På» brukes av modeller som bare kan slå tenkingen av og på. */
export const STYRKER: readonly Styrke[] = ["av", "pa", "lav", "middels", "hoy", "ekstra-hoy", "maks"];

export const erStyrke = (v: unknown): v is Styrke => typeof v === "string" && (STYRKER as readonly string[]).includes(v);

export interface Styrkeinfo {
  /** Nivåene modellen har, fra lavest. */
  nivaer: Styrke[];
  /** Standarden når brukeren ikke har valgt. Mangler: tjenesten bestemmer. */
  standard?: Styrke;
  /** Ultracode (Claude Code) eller Ultra (Codex). */
  ultra?: "ultracode" | "ultra";
}

const TRINN: Styrke[] = ["lav", "middels", "hoy", "ekstra-hoy", "maks"];
const info = (nivaer: Styrke[], standard?: Styrke, ultra?: Styrkeinfo["ultra"]): Styrkeinfo => ({
  nivaer,
  ...(standard ? { standard } : {}),
  ...(ultra ? { ultra } : {}),
});
const like = (modeller: string[], i: Styrkeinfo): Record<string, Styrkeinfo> => Object.fromEntries(modeller.map((m) => [m, i]));
const CLAUDE = ["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5"];

/**
 * Nivåene per tilbyder og modell: Claude Code og Codex fra programmene selv
 * (`get_settings` og `codex debug models`), API-ene fra dokumentasjonen. «Standard» er det tjenesten gjør uten valg. For
 * Anthropic API er standarden «Høy», fordi Leiv alltid har sendt `high` dit.
 */
export const FASTE_STYRKER: Partial<Record<TilbyderId, Record<string, Styrkeinfo>>> = {
  "claude-abonnement": like(CLAUDE, info(TRINN, "middels", "ultracode")),
  anthropic: like(CLAUDE, info(TRINN, "hoy")),
  "chatgpt-abonnement": {
    ...like(["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6.1-terra"], info(TRINN, "lav", "ultra")),
    "gpt-6-luna": info(TRINN, "middels"),
  },
  openai: {
    ...like(["gpt-6.2-sol", "gpt-6.2-astra"], info(TRINN)),
    ...like(["gpt-6.1-terra", "gpt-6-luna"], info(["av", ...TRINN], "middels")),
  },
  gemini: {
    ...like(["gemini-4-hydrogen", "gemini-4-neon"], info(["lav", "middels", "hoy", "ekstra-hoy"], "hoy")),
    ...like(["gemini-4-argon", "gemini-4-carbon"], info(["lav", "middels", "hoy"], "middels")),
    "gemini-3.5-flash-lite": info(["lav", "middels", "hoy"]),
  },
  mistral: like(["mistral-medium-latest", "mistral-small-latest"], info(["av", "pa"])),
};

/**
 * Nivåene for en modell i de faste listene. `uten Ultracode`: `CLAUDE_CODE_DISABLE_WORKFLOWS` er satt i Leivs miljø, og
 * Claude Code kan da ikke lage arbeidsflyter (prøvd: g-noflow).
 */
export function fastStyrke(tilbyder: TilbyderId, modell: string | undefined, valg: { utenUltracode?: boolean } = {}): Styrkeinfo | undefined {
  const i = modell ? FASTE_STYRKER[tilbyder]?.[modell] : undefined;
  if (!i) return undefined;
  if (i.ultra === "ultracode" && valg.utenUltracode) return info(i.nivaer, i.standard);
  return i;
}

/** true når Leivs miljø slår av arbeidsflytene i Claude Code (og dermed Ultracode). */
export const arbeidsflyterAv = (miljo: Record<string, string | undefined>): boolean => {
  const v = (miljo.CLAUDE_CODE_DISABLE_WORKFLOWS ?? "").trim().toLowerCase();
  return v !== "" && v !== "0" && v !== "false";
};

const FRA_TJENESTEN: Record<string, Styrke> = { none: "av", low: "lav", medium: "middels", high: "hoy", xhigh: "ekstra-hoy", max: "maks" };
const sorter = (n: Styrke[]) => [...new Set(n)].sort((a, b) => STYRKER.indexOf(a) - STYRKER.indexOf(b));

/**
 * Nivåene fra Ollamas `/api/show` → `thinking` (`{ values, default }`). Sann/usann gir «Av» og «På». Tekstverdiene blir
 * nivåene (`low` → «Lav» …, `none` → «Av»), og ukjente hoppes over. Uten `thinking` har modellen ingen styrke (NB Borealis).
 */
export function styrkeFraOllama(thinking: unknown): Styrkeinfo | undefined {
  if (!thinking || typeof thinking !== "object" || Array.isArray(thinking)) return undefined;
  const t = thinking as { values?: unknown; default?: unknown };
  if (!Array.isArray(t.values)) return undefined;
  const nivaer: Styrke[] = [];
  for (const v of t.values) {
    if (v === false) nivaer.push("av");
    else if (v === true) nivaer.push("pa");
    else if (typeof v === "string" && FRA_TJENESTEN[v.toLowerCase()]) nivaer.push(FRA_TJENESTEN[v.toLowerCase()]!);
  }
  if (!nivaer.length) return undefined;
  const sortert = sorter(nivaer);
  const d = t.default;
  const standard: Styrke | undefined = d === true ? "pa" : d === false ? "av" : typeof d === "string" ? FRA_TJENESTEN[d.toLowerCase()] : undefined;
  return info(sortert, standard && sortert.includes(standard) ? standard : undefined);
}

/** OpenRouter: modeller med `reasoning` i `supported_parameters` får «Lav», «Middels» og «Høy». Standarden er modellens egen. */
export function styrkeFraOpenRouter(parametre: unknown): Styrkeinfo | undefined {
  return Array.isArray(parametre) && parametre.includes("reasoning") ? info(["lav", "middels", "hoy"]) : undefined;
}

/**
 * Nivået som faktisk brukes for modellen (samme regel som Claude Code, der `xhigh` blir `high` på Opus 4.6):
 * - Finnes nivået, brukes det.
 * - Modeller med bare «Av» og «På»: alt annet enn «Av» blir «På».
 * - «Av» for en modell uten «Av»: det laveste nivået.
 * - «På» for en modell med trinn: ingenting, så modellens standard gjelder (fra Innstillinger, ellers katalogens).
 * - Ellers nærmeste lavere nivå, og finnes ikke noe lavere, det laveste.
 */
export function klippStyrke(onsket: Styrke | undefined, i: Styrkeinfo): Styrke | undefined {
  if (!onsket || !i.nivaer.length) return undefined;
  if (i.nivaer.includes(onsket)) return onsket;
  const avPa = i.nivaer.every((n) => n === "av" || n === "pa");
  if (avPa) return onsket === "av" ? i.nivaer[0] : i.nivaer.includes("pa") ? "pa" : i.nivaer[0];
  if (onsket === "av") return i.nivaer[0];
  // «På» (fra en modell som bare har av og på) sier ikke noe om trinn: modellens standard gjelder (`valgtStyrke`).
  if (onsket === "pa") return undefined;
  const trinn = i.nivaer.filter((n) => TRINN.includes(n));
  const lavere = trinn.filter((n) => TRINN.indexOf(n) < TRINN.indexOf(onsket));
  return lavere[lavere.length - 1] ?? trinn[0] ?? i.nivaer[0];
}

/** Nivåene slik grensesnittet og statuslinjene skriver dem. */
export const STYRKENAVN: Record<Styrke, string> = {
  av: "Av",
  pa: "På",
  lav: "Lav",
  middels: "Middels",
  hoy: "Høy",
  "ekstra-hoy": "Ekstra høy",
  maks: "Maks",
};

/** Bryterens navn: «Ultracode» i Claude Code, «Ultra» i Codex. Produktnavn, ikke oversatt. */
export const ULTRANAVN: Record<NonNullable<Styrkeinfo["ultra"]>, string> = { ultracode: "Ultracode", ultra: "Ultra" };

/**
 * Tillegget i statuslinjen når agenten starter: « · Styrke: Høy», « · Styrke: Høy · Ultracode på»
 * (Claude Code) eller « · Ultra på» (Codex, der Ultra er et eget nivå). Tom uten styrke og ultra.
 */
export function styrketillegg(v: { styrke?: Styrke; ultra?: Styrkeinfo["ultra"] }): string {
  if (v.ultra === "ultra") return " · Ultra på";
  return `${v.styrke ? ` · Styrke: ${STYRKENAVN[v.styrke]}` : ""}${v.ultra === "ultracode" ? " · Ultracode på" : ""}`;
}

/** Veien for en modell i oppsettet (`Modelloppsett.type` og tilbyderen). Undefined: Leiv sender aldri styrke dit. */
export function veiFor(type: string, tilbyder: TilbyderId): Vei | undefined {
  if (type === "claude-code" || type === "codex" || type === "anthropic" || type === "openai") return type;
  if (type === "ollama") return tilbyder === "ollama" ? "ollama" : undefined;
  if (type === "openai-kompatibel" && (tilbyder === "gemini" || tilbyder === "mistral" || tilbyder === "openrouter")) return tilbyder;
  return undefined;
}

/** Styrken og Ultracode for én tur, slik `lagLeverandor` gir dem videre til veien. */
export interface Turstyrke {
  styrke?: Styrke;
  /** Nivået slik tjenesten skriver det (`tilLeverandor`). Mangler: ingenting sendes. */
  verdi?: string;
  /** Ultracode (Claude Code) eller Ultra (Codex) er på for turen. */
  ultra?: boolean;
}

/** Veien Leiv bruker til modellen. Hver vei har sitt eget navn på styrken. */
export type Vei = "claude-code" | "codex" | "anthropic" | "openai" | "gemini" | "mistral" | "openrouter" | "ollama";

/** Nivået slik tjenesten skriver det. «På» blir `high` (Mistral og Ollama, der `high` betyr at tenkingen er på). */
export function tilLeverandor(s: Styrke, _vei: Vei): string {
  switch (s) {
    case "av":
      return "none";
    case "pa":
      return "high";
    case "lav":
      return "low";
    case "middels":
      return "medium";
    case "hoy":
      return "high";
    case "ekstra-hoy":
      return "xhigh";
    case "maks":
      return "max";
  }
}

/** Veiene der Leiv sender standarden selv når brukeren ikke har valgt (så brukerens egne innstillinger ikke slår gjennom). */
const SENDER_STANDARD: readonly Vei[] = ["claude-code", "codex", "anthropic"];

/**
 * Styrken for en tur: samtalens valg, ellers modellens standard fra Innstillinger, klippet til nivåene
 * modellen har. Uten valg sendes standarden bare til Claude Code, Codex og Anthropic API (Anthropic: «Høy» når standarden
 * mangler). De andre får ingenting, så tjenesten bestemmer som før. `verdi` er nivået slik tjenesten skriver det.
 */
export function valgtStyrke(v: { okt?: Styrke; modell?: Styrke; info?: Styrkeinfo; vei: Vei }): { styrke?: Styrke; verdi?: string } {
  if (!v.info || !v.info.nivaer.length) return {};
  // Samme regel som grensesnittet (`gjeldendeStyrke` i ui/src/styrke.ts), så det som er markert, er det som sendes.
  const klippet = klippStyrke(v.okt, v.info) ?? klippStyrke(v.modell, v.info);
  const styrke = klippet ?? (SENDER_STANDARD.includes(v.vei) ? v.info.standard ?? (v.vei === "anthropic" ? "hoy" : undefined) : undefined);
  return styrke ? { styrke, verdi: tilLeverandor(styrke, v.vei) } : {};
}

/* ---------- Arbeidsflyter (Ultracode i Claude Code) ---------- */

/** Det Leiv viser om en arbeidsflyt: `meta.name`, `meta.description` og `meta.phases[].title` fra skriptet. */
export interface Arbeidsflytmeta {
  navn?: string;
  beskrivelse?: string;
  faser: string[];
}

/** Lengden på en strengkonstant som starter på `i` (', " eller `), med anførselstegnene. 0 når det ikke er en streng. */
function strengSlutt(t: string, i: number): number {
  const q = t[i];
  if (q !== "'" && q !== '"' && q !== "`") return 0;
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === "\\") j++;
    else if (t[j] === q) return j + 1 - i;
  }
  return t.length - i;
}

/** Teksten i objektet eller listen som starter på `i` («{» eller «[»), til den som lukker den. Strenger hoppes over. */
function blokkFra(t: string, i: number): string {
  let dybde = 0;
  for (let j = i; j < t.length; j++) {
    const n = strengSlutt(t, j);
    if (n) {
      j += n - 1;
      continue;
    }
    const c = t[j];
    if (c === "{" || c === "[") dybde++;
    else if (c === "}" || c === "]") {
      dybde--;
      if (dybde === 0) return t.slice(i, j + 1);
    }
  }
  return t.slice(i);
}

/** Verdien av `nokkel: '…'` (', " eller `) i `t`, uten escape-tegn. */
function strengverdi(t: string, nokkel: string): string | undefined {
  const m = new RegExp(`(?:^|[\\s{,])${nokkel}\\s*:\\s*(['"\`])`).exec(t);
  if (!m) return undefined;
  const start = m.index + m[0].length - 1;
  const ra = t.slice(start + 1, start + strengSlutt(t, start) - 1);
  const v = ra.replace(/\\(.)/g, "$1").replace(/\s+/g, " ").trim();
  return v || undefined;
}

/**
 * Navnet, beskrivelsen og fasene fra skriptet til Claude Codes verktøy `Workflow` (`export const meta = { name, description,
 * phases: [{ title }] }`). Leses med regulære uttrykk, aldri med `eval`. Kopi i ui/src/komponenter/samtale/stegtekst.ts.
 */
export function lesArbeidsflyt(skript: unknown): Arbeidsflytmeta {
  if (typeof skript !== "string") return { faser: [] };
  const m = /\bmeta\s*=\s*\{/.exec(skript);
  const meta = m ? blokkFra(skript, m.index + m[0].length - 1) : skript;
  const p = /(?:^|[\s{,])phases\s*:\s*\[/.exec(meta);
  const faser: string[] = [];
  let utenFaser = meta;
  if (p) {
    const start = p.index + p[0].length - 1;
    const liste = blokkFra(meta, start);
    const re = /(?:^|[\s{,])title\s*:\s*(['"`])/g;
    for (let f = re.exec(liste); f; f = re.exec(liste)) {
      const tittel = strengverdi(liste.slice(f.index), "title");
      if (tittel) faser.push(tittel);
    }
    utenFaser = meta.slice(0, p.index) + meta.slice(start + liste.length);
  }
  return { navn: strengverdi(utenFaser, "name"), beskrivelse: strengverdi(utenFaser, "description"), faser };
}
