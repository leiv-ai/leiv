/**
 * Hemmelighetsvakten: finner API-nøkler, tokener, passord og private nøkler i tekst og bytter dem med en tydelig markør
 * («[skjult: GitHub-token]») før teksten går til en modell. Gjelder alle modeller, også lokale.
 *
 * To lag:
 * - **Mønstre** for kjente formater: nøkler med fast forstavelse (sk-ant-, ghp_, AIza …), JWT, private nøkler (PEM og
 *   PuTTY), adresser med brukernavn og passord, adresser med nøkkel i spørringen, hemmelige kalenderlenker og linjer som
 *   «passord = …» eller «"api_key": "…"».
 * - **Kjente verdier**: alt som ligger i nokler.json, nøklene Leiv selv har fått i miljøet (tilbydernøkler og variabler
 *   med navn som TOKEN, SECRET og PASSWORD), og nøkler Leiv lager mens den kjører (hovednøkkelen og MCP-nøklene per
 *   samtale, se `registrerHemmelighet`). Verdiene kjennes igjen også base64-kodet, URL-kodet, JSON-escapet og delt over
 *   flere linjer.
 *
 * Brukes på brukerens melding, vedlegg, alle verktøyresultater (også koblinger og kommandoer), feilmeldinger og som en
 * siste vask av alt som sendes til en leverandør (src/leverandorer/index.ts). Modulen er bevisst uten avhengigheter
 * utover stier.ts og hemmeligvariabel.ts, så den kan brukes overalt.
 */
import fs from "node:fs";
import { lesLagredeNokler } from "../nokkelhvelv.js";
import { stier } from "../stier.js";
import { HEMMELIG_VARIABEL } from "../hemmeligvariabel.js";

/** Markøren som står der en hemmelighet er fjernet. */
export const skjultMarkor = (etikett: string) => `[skjult: ${etikett}]`;

/** Etiketten for en verdi Leiv kjenner fra før (lagret i Innstillinger eller i miljøet). */
export const KJENT_ETIKETT = "lagret nøkkel";

interface Monster {
  etikett: string;
  re: RegExp;
  /** Gruppen som skal skjules (resten av treffet står). Uten: hele treffet. */
  gruppe?: number;
  /** Ekstra kontroll av verdien (gruppen, eller hele treffet). */
  gyldig?: (verdi: string, treff: RegExpExecArray) => boolean;
}

const harTall = (v: string) => /[0-9]/.test(v);
const harBokstav = (v: string) => /[A-Za-z]/.test(v);
const blandet = (v: string) => harTall(v) && harBokstav(v);

/**
 * Verdier som ikke er hemmeligheter, men eksempler, plassholdere eller kode: `${PASSORD}`, `<din nøkkel>`, `process.env.X`,
 * `string`, `***` og markøren selv.
 */
const PLASSHOLDER =
  /^(?:\$|%|\{|<|\[|\(|\*|x{3,}|X{3,}|\.\.\.|…|•|null\b|none\b|nil\b|undefined\b|true\b|false\b|string\b|number\b|boolean\b|str\b|int\b|bool\b|required\b|optional\b|changeme|change_me|your[_-]|din[_-]|ditt[_-]|my[_-]|example|eksempel|placeholder|redacted|hidden|skjult|todo|dummy|test\b|env\(|process\.env|os\.environ|getenv|import\.meta)/i;

/** En kodelinje som peker på en verdi i stedet for å inneholde den (`valg.apiNokkel`, `config.token`). */
const KODEUTTRYKK = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+(?:\(\))?$/;
/** Et ord som ligner et navn i kode (camelCase uten tall). */
const IDENTIFIKATOR = /^[a-z]+(?:[A-Z][a-z0-9]*)+$/;

/** true for en verdi etter «passord =», «token:» og lignende som ser ut som en ekte hemmelighet. */
function serUtSomHemmelighet(verdi: string): boolean {
  const v = verdi.replace(/[)\]}>.:]+$/, "");
  if (v.length < 6 || v.includes("(") || PLASSHOLDER.test(v) || KODEUTTRYKK.test(v) || IDENTIFIKATOR.test(v)) return false;
  // Bare bokstaver er oftest et vanlig ord eller et navn i kode («tilgangsnøkkel», «hemmelig»), ikke et passord.
  return !/^[A-Za-zÆØÅæøå_-]+$/.test(v);
}

/** Navn på en innstilling som holder en hemmelighet. Ikke navn som bare handler om dem (passord_url, token_type, max_tokens). */
const HEMMELIG_NAVN =
  "(?:[A-Za-z0-9_.-]*?(?:passord|password|passwd|pwd|secret|hemmelighet|token|api[_-]?key|apikey|api[_-]?nokkel|access[_-]?key|account[_-]?key|private[_-]?key|privatekey|client[_-]?secret|app[_-]?passord|credentials?|auth[_-]?key|signing[_-]?key|encryption[_-]?key)[A-Za-z0-9_]*)";
const IKKE_HEMMELIG_ORD = new Set(
  "page next sync continuation cursor max num count antall type length lengde file fil path sti url uri policy hint prompt label tittel title reset forgot glemt expires expiry utloper endpoint header field felt name navn id ids regex pattern monster min limit grense required kreves enabled aktiv env variabel variable usage tokens tokenizer tokenizers placeholder".split(" "),
);
/** Navn som bare handler om en hemmelighet (password_reset_url, token_type, max_tokens), og ikke holder den. */
const ikkeHemmeligNavn = (navn: string) =>
  navn
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((o) => IKKE_HEMMELIG_ORD.has(o));

const MONSTRE: Monster[] = [
  // Private nøkler: hele blokken, også når slutten mangler eller linjeskiftene er escapet (\n i JSON).
  {
    etikett: "privat nøkkel",
    re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  },
  { etikett: "privat nøkkel", re: /PuTTY-User-Key-File-\d+:[\s\S]*?(?:Private-MAC:\s*[0-9a-fA-F]+|$)/g },
  // Nøkler med fast forstavelse.
  { etikett: "Anthropic-nøkkel", re: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{20,}/g },
  { etikett: "OpenRouter-nøkkel", re: /(?<![A-Za-z0-9])sk-or-(?:v1-)?[A-Za-z0-9_-]{20,}/g },
  { etikett: "API-nøkkel", re: /(?<![A-Za-z0-9])sk-(?:proj-|svcacct-|admin-|None-)?[A-Za-z0-9_-]{20,}/g, gyldig: blandet },
  { etikett: "Stripe-nøkkel", re: /(?<![A-Za-z0-9])[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { etikett: "GitHub-token", re: /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{30,}/g },
  { etikett: "GitHub-token", re: /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{30,}/g },
  { etikett: "GitLab-token", re: /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{20,}/g },
  { etikett: "Slack-token", re: /(?<![A-Za-z0-9])xox[abeprs]-[A-Za-z0-9-]{10,}/g, gyldig: harTall },
  { etikett: "Slack-lenke", re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{20,}/g },
  { etikett: "AWS-nøkkel", re: /(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])/g },
  { etikett: "Google-nøkkel", re: /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}/g },
  { etikett: "Google-hemmelighet", re: /(?<![A-Za-z0-9])GOCSPX-[A-Za-z0-9_-]{20,}/g },
  { etikett: "Google-token", re: /(?<![A-Za-z0-9])ya29\.[A-Za-z0-9_-]{20,}/g },
  { etikett: "npm-token", re: /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g },
  { etikett: "PyPI-token", re: /(?<![A-Za-z0-9])pypi-[A-Za-z0-9_-]{50,}/g },
  { etikett: "Hugging Face-token", re: /(?<![A-Za-z0-9])hf_[A-Za-z0-9]{30,}/g },
  { etikett: "Notion-nøkkel", re: /(?<![A-Za-z0-9])ntn_[A-Za-z0-9]{30,}/g },
  { etikett: "Notion-nøkkel", re: /(?<![A-Za-z0-9])secret_[A-Za-z0-9]{40,}/g },
  { etikett: "Vault-token", re: /(?<![A-Za-z0-9])hv[sbr]\.[A-Za-z0-9_-]{20,}/g },
  { etikett: "SendGrid-nøkkel", re: /(?<![A-Za-z0-9])SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { etikett: "Telegram-token", re: /(?<![A-Za-z0-9])\d{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9])/g },
  { etikett: "innloggingstoken (JWT)", re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  // Adresser: brukernavn og passord (postgres://ola:passord@vert), nøkkel i spørringen og hemmelige kalenderlenker.
  {
    etikett: "passord i adresse",
    // Brukernavnet kan være tomt, som i redis://:passord@vert.
    re: /(?<![A-Za-z0-9])[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'<>]*:([^\s@/"'<>]+)@/dgi,
    gruppe: 1,
    gyldig: (v) => v.length >= 3 && !PLASSHOLDER.test(v) && !/^(?:password|passord|pass|pwd|secret|hemmelig)$/i.test(v),
  },
  {
    etikett: "nøkkel i adresse",
    re: /[?&#;](?:access_token|token|api_key|apikey|api-key|key|secret|client_secret|password|passwd|auth|private_token|sig|signature|code|refresh_token|id_token)=([^&\s#"'<>]{8,})/dgi,
    gruppe: 1,
    gyldig: (v) => blandet(v) && !PLASSHOLDER.test(v),
  },
  { etikett: "hemmelig kalenderlenke", re: /\/private-[0-9a-f]{16,}\//gi },
  { etikett: "hemmelig kalenderlenke", re: /webcals?:\/\/[^\s"'<>]{20,}/gi },
  // Innloggingshoder: «Authorization: Bearer …» og «Basic …».
  { etikett: "tilgangsnøkkel", re: /\b(?:Bearer|Token)\s+([A-Za-z0-9._~+/-]{20,}=*)/dg, gruppe: 1, gyldig: harTall },
  { etikett: "innlogging", re: /\bBasic\s+([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/=])/dg, gruppe: 1, gyldig: harTall },
  // Linjer med navn og verdi: passord=…, "api_key": "…", DB_PASSWORD: …, Password=…; i tilkoblingsstrenger.
  {
    etikett: "passord eller nøkkel",
    re: new RegExp(
      `(?<![A-Za-z0-9])(${HEMMELIG_NAVN})["']?[ \\t]*(?::=|=>|:|=)[ \\t]*["'\`]?((?:[a-z]{4} ){3}[a-z]{4}(?![a-z])|[^\\s"'\`,;<>]+)`,
      "dgi",
    ),
    gruppe: 2,
    gyldig: (v, t) => !ikkeHemmeligNavn(t[1] ?? "") && (/^(?:[a-z]{4} ){3}[a-z]{4}$/.test(v) || serUtSomHemmelighet(v)),
  },
  // Vanlig språk: «passordet mitt er Sommer2024!», «my password is …».
  {
    etikett: "passord",
    re: /\b(?:passordet|passord|app-passordet|pinkoden|pin-koden|password|passcode)\s+(?:mitt\s+|mine\s+|til\s+\S+\s+|for\s+\S+\s+)?(?:er|is)[ \t]*:?[ \t]+["'«]?([^\s"'»,;]{4,})/dgi,
    gruppe: 1,
    gyldig: (v) => /[^A-Za-zÆØÅæøå]/.test(v.replace(/[.!?]+$/, "")) && !PLASSHOLDER.test(v),
  },
];

export interface Hemmelighetsfunn {
  start: number;
  slutt: number;
  etikett: string;
}

/** Finner hemmeligheter etter mønstrene (uten kjente verdier). Treffene overlapper ikke, sortert etter plassering. */
export function finnHemmeligheter(tekst: string, kjente: readonly string[] = kjenteHemmeligheter()): Hemmelighetsfunn[] {
  if (!tekst) return [];
  const funn: (Hemmelighetsfunn & { rang: number })[] = [];
  MONSTRE.forEach((m, rang) => {
    m.re.lastIndex = 0;
    for (const t of tekst.matchAll(m.re)) {
      const indekser = (t as RegExpExecArray & { indices?: [number, number][] }).indices;
      const [start, slutt] = m.gruppe !== undefined && indekser?.[m.gruppe] ? indekser[m.gruppe]! : [t.index!, t.index! + t[0].length];
      const verdi = tekst.slice(start, slutt);
      if (!verdi || (m.gyldig && !m.gyldig(verdi, t as RegExpExecArray))) continue;
      funn.push({ start, slutt, etikett: m.etikett, rang });
    }
  });
  const kjentRe = kjentUttrykk(kjente);
  if (kjentRe) {
    kjentRe.lastIndex = 0;
    for (const t of tekst.matchAll(kjentRe)) funn.push({ start: t.index!, slutt: t.index! + t[0].length, etikett: KJENT_ETIKETT, rang: -1 });
  }
  // Tidligst først, så det lengste treffet, så det mest presise mønsteret. Overlappende treff slås sammen.
  funn.sort((a, b) => a.start - b.start || b.slutt - a.slutt || a.rang - b.rang);
  const ut: Hemmelighetsfunn[] = [];
  for (const f of funn) {
    const forrige = ut.at(-1);
    if (forrige && f.start < forrige.slutt) {
      forrige.slutt = Math.max(forrige.slutt, f.slutt);
      continue;
    }
    ut.push({ start: f.start, slutt: f.slutt, etikett: f.etikett });
  }
  return ut;
}

export interface Sladderesultat {
  tekst: string;
  /** Etikettene som ble skjult, hver bare én gang (for eksempel «GitHub-token»). Tom liste: ingenting skjult. */
  funn: string[];
}

/** Bytter alle hemmeligheter i teksten med en markør. Teksten uten funn gis uendret tilbake. */
export function sladdHemmeligheter(tekst: string, kjente: readonly string[] = kjenteHemmeligheter()): Sladderesultat {
  if (typeof tekst !== "string" || !tekst) return { tekst, funn: [] };
  const treff = finnHemmeligheter(tekst, kjente);
  if (!treff.length) return { tekst, funn: [] };
  let ut = "";
  let fra = 0;
  for (const t of treff) {
    ut += tekst.slice(fra, t.start) + skjultMarkor(t.etikett);
    fra = t.slutt;
  }
  ut += tekst.slice(fra);
  return { tekst: ut, funn: [...new Set(treff.map((t) => t.etikett))] };
}

/** Kort form: bare den vaskede teksten. */
export const sladd = (tekst: string): string => sladdHemmeligheter(tekst).tekst;

/** Vasker tekst og feltnavn i data som skal sendes til modellen. Felter for passord og nøkler skjules også når verdien har et ukjent format. */
export function sladdVerdi<T>(verdi: T, kjente: readonly string[] = kjenteHemmeligheter()): T {
  if (typeof verdi === "string") return sladdHemmeligheter(verdi, kjente).tekst as T;
  if (Array.isArray(verdi)) return verdi.map((v) => sladdVerdi(v, kjente)) as T;
  if (verdi && typeof verdi === "object") {
    const felter = Object.entries(verdi as Record<string, unknown>).map(([navn, feltverdi]) => {
      const trygtNavn = sladdHemmeligheter(navn, kjente).tekst;
      const tryggVerdi = typeof feltverdi === "string" && feltverdi.trim() && erHemmeligParameternavn(navn)
        ? skjultMarkor("passord eller nøkkel")
        : sladdVerdi(feltverdi, kjente);
      return [trygtNavn, tryggVerdi];
    });
    return Object.fromEntries(felter) as T;
  }
  return verdi;
}

/* ---------- Navn på parametre og argumenter ---------- */

const PARAMETERORD = /(?:^|[^a-z])(?:password|passwd|passord|pwd|secret|apikey|api_?key|api-key|access_?token|auth_?token|bearer|jwt|credentials?|private_?key|client_?secret|app_?passord|token)(?:[^a-z]|$)/i;

/**
 * true for navnet på en parameter som skal holde en hemmelighet (api_key, password, accessToken). Ikke navn som
 * pageToken, next_token eller max_tokens.
 */
export function erHemmeligParameternavn(navn: string): boolean {
  const ord = navn.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  if (/(?:page|next|sync|continuation|cursor|resume|max|num|count)[_-]?tokens?/i.test(ord)) return false;
  if (/tokens$/i.test(ord)) return false;
  return PARAMETERORD.test(ord);
}

/**
 * Ser etter hemmeligheter i argumentene til et verktøy: et felt med et slikt navn som har en verdi, eller en verdi som ser
 * ut som en nøkkel. Gir navnet på feltet (eller «verdi»), eller undefined.
 */
export function hemmelighetIArgumenter(input: unknown, sti = ""): string | undefined {
  if (typeof input === "string") return input && finnHemmeligheter(input).length ? sti || "verdi" : undefined;
  if (Array.isArray(input)) {
    for (const v of input) {
      const f = hemmelighetIArgumenter(v, sti);
      if (f) return f;
    }
    return undefined;
  }
  if (input && typeof input === "object") {
    for (const [n, v] of Object.entries(input as Record<string, unknown>)) {
      if (erHemmeligParameternavn(n) && typeof v === "string" && v.trim()) return n;
      const f = hemmelighetIArgumenter(v, n);
      if (f) return f;
    }
  }
  return undefined;
}

/* ---------- Kjente verdier ---------- */

/** Miljøvariabler med navn som dette holder hemmeligheter. Det samme mønsteret som fjerner dem fra kommandoer (src/hemmeligvariabel.ts). */
export const HEMMELIG_MILJONAVN = HEMMELIG_VARIABEL;
/** Disse ser ut som hemmeligheter, men er det ikke (stier og innstillinger). */
const IKKE_HEMMELIG_MILJO = /^(SSH_AUTH_SOCK|GPG_AGENT_INFO|XAUTHORITY|.*_FILE|.*_PATH|.*_DIR|.*_URL_BASE)$/i;

const verdiFraMiljo = (navn: string, verdi: string | undefined): string | undefined => {
  if (!verdi || verdi.length < 8 || IKKE_HEMMELIG_MILJO.test(navn)) return undefined;
  if (/^(?:[/~.]|[A-Za-z]:\\)/.test(verdi) || /^(?:true|false|yes|no|on|off|\d+)$/i.test(verdi)) return undefined;
  return verdi;
};

/** Hemmelighetene i miljøet slik det var da Leiv startet. Å fjerne en variabel fra process.env senere fjerner den ikke herfra. */
const OPPSTARTSMILJO: string[] = Object.entries(process.env)
  .filter(([n]) => HEMMELIG_MILJONAVN.test(n))
  .map(([n, v]) => verdiFraMiljo(n, v))
  .filter((v): v is string => Boolean(v));

const registrerte = new Set<string>();

/** Legger til en hemmelighet Leiv har laget eller fått mens den kjører (hovednøkkelen, MCP-nøkler per samtale). */
export function registrerHemmelighet(verdi: string | undefined | null): void {
  if (verdi && verdi.length >= 8) registrerte.add(verdi);
}

/** Fjerner en registrert hemmelighet (når den ikke lenger gjelder). */
export function glemHemmelighet(verdi: string): void {
  registrerte.delete(verdi);
}

let nokkelbuffer: { merke: string; verdier: string[] } | null = null;
let konfigbuffer: { merke: string; navn: string[] } | null = null;

const filmerke = (fil: string): string | null => {
  try {
    const s = fs.statSync(fil);
    return `${s.ino}:${s.ctimeMs}:${s.mtimeMs}:${s.size}`;
  } catch {
    return null;
  }
};

/** Alle verdier i nokler.json (passord, lenker og nøkler brukeren har lagt inn i Innstillinger og Koblinger). */
function lagredeNokler(): string[] {
  const merke = filmerke(stier.nokler);
  if (!merke) return [];
  if (nokkelbuffer?.merke === merke) return nokkelbuffer.verdier;
  const verdier = Object.values(lesLagredeNokler()).filter((v) => v.length >= 8);
  nokkelbuffer = { merke, verdier };
  return verdier;
}

/** Miljøvariablene egne modeller tar nøkkelen fra (`apiNokkelEnv` i konfig.json). */
function egneNokkelvariabler(): string[] {
  const merke = filmerke(stier.konfig);
  if (!merke) return [];
  if (konfigbuffer?.merke === merke) return konfigbuffer.navn;
  let navn: string[] = [];
  try {
    const k = JSON.parse(fs.readFileSync(stier.konfig, "utf8")) as { modeller?: { apiNokkelEnv?: unknown }[] };
    navn = (k.modeller ?? []).map((m) => (typeof m.apiNokkelEnv === "string" ? m.apiNokkelEnv.trim() : "")).filter(Boolean);
  } catch {}
  konfigbuffer = { merke, navn };
  return navn;
}

/** Alle hemmelige verdier Leiv kjenner nå. */
export function kjenteHemmeligheter(): string[] {
  const verdier = new Set<string>([...OPPSTARTSMILJO, ...registrerte, ...lagredeNokler()]);
  for (const [n, v] of Object.entries(process.env)) {
    const verdi = HEMMELIG_MILJONAVN.test(n) ? verdiFraMiljo(n, v) : undefined;
    if (verdi) verdier.add(verdi);
  }
  for (const n of egneNokkelvariabler()) {
    const v = verdiFraMiljo("NOKKEL", process.env[n]);
    if (v) verdier.add(v);
  }
  return [...verdier];
}

/**
 * Formene en verdi kan ha i en tekst: rå, JSON-escapet, URL-kodet og base64 (også midt i en lengre base64-tekst, der
 * verdien kan starte på hvilken som helst av tre plasser).
 */
export function varianter(verdi: string): string[] {
  const ut = new Set<string>([verdi]);
  const json = JSON.stringify(verdi).slice(1, -1);
  ut.add(json);
  try {
    ut.add(encodeURIComponent(verdi));
  } catch {}
  const bytes = Buffer.from(verdi, "utf8");
  for (let p = 0; p < 3; p++) {
    const b64 = Buffer.concat([Buffer.alloc(p), bytes]).toString("base64");
    const hele = Math.floor((p + bytes.length) / 3) * 4;
    const kjerne = b64.slice(p > 0 ? 4 : 0, hele);
    if (kjerne.length >= 16) {
      ut.add(kjerne);
      ut.add(kjerne.replace(/\+/g, "-").replace(/\//g, "_"));
    }
  }
  return [...ut].filter((v) => v.length >= 8);
}

let kjentBuffer: { nokkel: string; re: RegExp | null } | null = null;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Ett uttrykk for alle kjente verdier i alle former. Mellomrom og linjeskift (også \n i JSON) mellom tegnene tåles. */
function kjentUttrykk(kjente: readonly string[]): RegExp | null {
  const nokkel = kjente.join("\u0000");
  if (kjentBuffer?.nokkel === nokkel) return kjentBuffer.re;
  const alle = [...new Set(kjente.flatMap(varianter))].filter((v) => v.length <= 4096).sort((a, b) => b.length - a.length);
  const mellom = "(?:\\s|\\\\[nrt])*";
  const deler = alle.map((v) => (v.length >= 16 ? [...v].map(escape).join(mellom) : escape(v)));
  const re = deler.length ? new RegExp(deler.join("|"), "g") : null;
  kjentBuffer = { nokkel, re };
  return re;
}

/* ---------- Tekster ---------- */

/** Etikettene som en kort liste i parentes: «(GitHub-token og passord)». */
export function beskrivFunn(funn: readonly string[]): string {
  const navn = [...new Set(funn)];
  if (!navn.length) return "";
  const liste = navn.length === 1 ? navn[0]! : `${navn.slice(0, -1).join(", ")} og ${navn.at(-1)}`;
  return `(${liste})`;
}

/** Beskjeden brukeren får i samtalen når Leiv har skjult noe i meldingen hennes. */
export function meldingSkjult(funn: readonly string[]): string {
  return (
    `Leiv skjulte noe som ser ut som en nøkkel eller et passord ${beskrivFunn(funn)} i meldingen din før den ble sendt til modellen. ` +
    "Legg inn nøkler og passord i Innstillinger (Kontoer og KI-modeller) eller under Koblinger, ikke i samtalen. " +
    "Var det en ekte nøkkel eller et ekte passord, er det tryggest å bytte det hos tjenesten."
  );
}

/** Beskjeden brukeren får når et vedlegg inneholdt en hemmelighet. */
export function vedleggSkjult(sti: string, funn: readonly string[]): string {
  return `Vedlegget «${sti}» ser ut til å inneholde en nøkkel eller et passord ${beskrivFunn(funn)}. Leiv skjulte det før vedlegget ble sendt til modellen.`;
}

/* ---------- Streng kontroll av det som skal lagres («Om meg» og minnet) ---------- */

/** Hva slags hemmelighet `finnHemmelighet` fant. Aldri selve verdien. */
export type Hemmelighetstype = "nokkel" | "passord" | "privatnokkel" | "betalingskort" | "lenke-med-nokkel";

const ETIKETT_TYPE: Record<string, Hemmelighetstype> = {
  "privat nøkkel": "privatnokkel",
  "passord i adresse": "lenke-med-nokkel",
  "nøkkel i adresse": "lenke-med-nokkel",
  "hemmelig kalenderlenke": "lenke-med-nokkel",
  "Slack-lenke": "lenke-med-nokkel",
  passord: "passord",
  "passord eller nøkkel": "passord",
};

/**
 * Navngitte hemmeligheter i vanlig tekst: «PIN-kode: 4821», «api-nøkkel = abc123def456», «koden er 4821». Verdien må ha
 * et tall eller et tegn, så «koden er ferdig» og «nøkkelen er på kontoret» ikke slår til.
 */
const NAVNGITT =
  /(?<![\p{L}\p{N}])(?:passord(?:et)?|password|pin|pin-?kode(?:n)?|kode(?:n)?|token(?:et)?|nøkkel(?:en)?|api-?nøkkel(?:en)?|apikey|api[ _]key|secret|hemmelighet(?:en)?)(?:\s+(?:mitt|min|mine|vår|vårt))?\s*(?:er|is|:|=)\s*["'«]?([^\s"'»,;]{4,})/giu;

/** Lange tilfeldige strenger uten mellomrom (nøkler uten kjent forstavelse, heksadesimale tokener og lignende). */
const LANG_STRENG = /(?<![A-Za-z0-9_+/=-])[A-Za-z0-9_+/=-]{24,}(?![A-Za-z0-9_+/=-])/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bits per tegn (Shannon-entropi). */
function entropi(s: string): number {
  const antall = new Map<string, number>();
  for (const t of s) antall.set(t, (antall.get(t) ?? 0) + 1);
  let h = 0;
  for (const n of antall.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** 13–19 siffer (med mellomrom eller bindestrek) som består Luhn-kontrollen. */
const KORTKANDIDAT = /(?<![\p{N}])\p{N}(?:[ -]?\p{N}){12,18}(?![\p{N}])/gu;

function luhn(sifre: string): boolean {
  let sum = 0;
  let dobbel = false;
  for (let i = sifre.length - 1; i >= 0; i--) {
    let d = sifre.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (dobbel) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dobbel = !dobbel;
  }
  return sum % 10 === 0;
}

/**
 * Streng kontroll av tekst som skal lagres og sendes med i hver samtale («Om meg» og minnet, se src/minne.ts). Strengere enn
 * sladdingen over: den kjenner i tillegg igjen navngitte koder («PIN-kode: 4821»), lange tilfeldige strenger og
 * kortnumre. Gir typen, aldri verdien, eller null.
 */
export function finnHemmelighet(tekst: string, kjente: readonly string[] = kjenteHemmeligheter()): Hemmelighetstype | null {
  if (!tekst) return null;
  const t = tekst.normalize("NFC");
  if (t.includes("[skjult:")) return "nokkel";
  const funn = finnHemmeligheter(t, kjente);
  if (funn.length) return ETIKETT_TYPE[funn[0]!.etikett] ?? "nokkel";
  NAVNGITT.lastIndex = 0;
  for (const m of t.matchAll(NAVNGITT)) {
    const verdi = (m[1] ?? "").replace(/[.!?]+$/, "");
    if (verdi.length >= 4 && /[^\p{L}]/u.test(verdi) && !PLASSHOLDER.test(verdi)) return "passord";
  }
  for (const m of t.matchAll(KORTKANDIDAT)) {
    const sifre = m[0].replace(/[^0-9]/g, "");
    if (sifre.length >= 13 && sifre.length <= 19 && luhn(sifre)) return "betalingskort";
  }
  for (const m of t.matchAll(LANG_STRENG)) {
    const s = m[0];
    if (UUID.test(s) || (s.match(/\//g) ?? []).length >= 2) continue;
    if (!/[0-9]/.test(s) || !/[A-Za-z]/.test(s)) continue;
    if (entropi(s) > 3.5) return "nokkel";
  }
  return null;
}
