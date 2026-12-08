/*
 * Klarspråk for verktøybruk og godkjenninger (DESIGN.md §5.2): «Leste notater.docx», «Kjørte en kommando»,
 * «Opprette referat.md i Møter?». Ren TS uten React og DOM, så både arbeidsloggen (Logg.tsx), filmene
 * (ui/src/snutt) og testene bruker samme tekst.
 */
import { USYNLIG, harUsynligeTegn, medSynligeTegn, usynligNavn } from "../../usynligetegn";
import type { Godkjenningsforesporsel, LoggSteg, TurDel } from "./typer";

export { ALFABET_MERKNAD, FORVEKSLING_MERKNAD, USYNLIGE_TEGN_I_TEKST, USYNLIGE_TEGN_MERKNAD, harBlandetAlfabet, harForvekslingstegn, harUsynligeTegn, medSynligeTegn, synligeTegn, usynligNavn } from "../../usynligetegn";

/* ---------- Hjelpere ---------- */
export const tekstAv = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const smaa = (t: string) => t.charAt(0).toLocaleLowerCase("nb") + t.slice(1);

/** Siste ledd i en sti («notater.docx» for «Møter/notater.docx»). */
export function sisteLedd(sti: string): string {
  const ledd = sti.split(/[\\/]/).filter(Boolean);
  return ledd[ledd.length - 1] ?? sti;
}

/** Mappen filen ligger i, relativt til arbeidsmappen («Møter»). Full sti når den ligger utenfor; tom i selve arbeidsmappen. */
function mappeFor(sti: string, arbeidsmappe?: string): string {
  if (!sti) return "";
  const s = sti.replace(/\\/g, "/");
  const rot = (arbeidsmappe ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const rel = rot && s.startsWith(`${rot}/`) ? s.slice(rot.length + 1) : s;
  const i = rel.lastIndexOf("/");
  return i > 0 ? rel.slice(0, i) : i === 0 ? "/" : "";
}

export function filSti(input: Record<string, unknown>): string {
  return tekstAv(input.sti) || tekstAv(input.file_path) || tekstAv(input.notebook_path) || tekstAv(input.path);
}
function vertsnavn(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Vertsnavnet i adressen til `hent_nettside` (`adresse`, eller `url`). Uten skjema brukes https://, som i verktøyet. */
function nettsidevert(input: Record<string, unknown>): string {
  const a = (tekstAv(input.adresse) || tekstAv(input.url)).trim();
  if (!a) return "";
  return vertsnavn(/^[a-z][a-z0-9+.-]*:\/\//i.test(a) ? a : `https://${a}`);
}

/** «mcp__leiv__les_fil» → les_fil · «mcp__kalender__finn» / «epost-1a__send_epost» → navn + kobling. */
export function tolkNavn(navn: string): { navn: string; kobling?: string } {
  const n = navn.replace(/^mcp__leiv__/, "");
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return { navn: mcp[2], kobling: mcp[1] };
  const i = n.indexOf("__");
  if (i > 0) return { navn: n.slice(i + 2), kobling: n.slice(0, i) };
  return { navn: n };
}
const lesbart = (n: string) => n.replace(/[_-]+/g, " ").trim();
const mottaker = (inn: Record<string, unknown>) => {
  const v = inn.til ?? inn.to ?? inn.mottaker ?? inn.recipient;
  return Array.isArray(v) ? v.map(tekstAv).filter(Boolean).join(", ") : tekstAv(v);
};
const erEpostSend = (n: string) => /send.*(e?post|mail)|(e?post|mail).*send/i.test(n);
/** E-postutkast i en kobling («epost_utkast», «create-draft»). Sending av et utkast («send-draft-message») er ikke et utkast. */
const erEpostUtkast = (n: string) => /utkast|draft/i.test(n) && !/send/i.test(n);
/** Svar og videresending i en e-postkobling («reply-mail-message», «forward»), ikke i kalenderen. */
const erKalender = (n: string) => /(kalender|calendar|avtale|event)/i.test(n);
const erEpostSvar = (n: string) => /reply/i.test(n) && !erKalender(n);
const erEpostVideresend = (n: string) => /forward/i.test(n) && !erKalender(n);

/**
 * Det godkjenningskortet viser for en e-post: alle mottakerne (til, kopi og blindkopi), emnet, alle andre felt verktøyet
 * får (for eksempel vedlegg, videresending og avsender) og hele teksten. De andre feltene står over teksten, så en lang
 * tekst ikke skjuler dem. undefined når inndataene verken har emne eller tekst (da vises alle feltene som de er).
 */
export function epostForhandsvisning(inn: Record<string, unknown>): string | undefined {
  const liste = (v: unknown) => (Array.isArray(v) ? v.map(tekstAv).filter(Boolean).join(", ") : tekstAv(v));
  // Feltet som gir hver del av kortet: det første med en verdi, slik `mottaker` velger.
  const forste = (navn: string[], harVerdi: (v: unknown) => boolean) => navn.find((n) => harVerdi(inn[n]));
  const emneFelt = forste(["emne", "subject"], (v) => Boolean(tekstAv(v)));
  const tekstFelt = forste(["tekst", "innhold", "body", "text"], (v) => Boolean(tekstAv(v)));
  const emne = emneFelt ? tekstAv(inn[emneFelt]) : "";
  const tekst = tekstFelt ? tekstAv(inn[tekstFelt]) : "";
  if (!emne && !tekst) return undefined;
  const finnes = (v: unknown) => v !== undefined && v !== null;
  const vist = new Set([emneFelt, tekstFelt, forste(["til", "to", "mottaker", "recipient"], finnes), forste(["kopi", "cc"], finnes), forste(["blindkopi", "bcc"], finnes)]);
  const hode = [
    ["Til", mottaker(inn)],
    ["Kopi", liste(inn.kopi ?? inn.cc)],
    ["Blindkopi", liste(inn.blindkopi ?? inn.bcc)],
    ["Emne", emne],
  ]
    .filter(([, v]) => v)
    .map(([n, v]) => `${n}: ${v}`);
  const andre = Object.entries(inn)
    .filter(([n, v]) => !vist.has(n) && finnes(v) && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([n, v]) => `  ${n}: ${(typeof v === "string" ? v : JSON.stringify(v, null, 2)).replace(/\n/g, "\n    ")}`);
  if (andre.length) hode.push("Andre felt:", ...andre);
  return [hode.join("\n"), tekst].filter(Boolean).join("\n\n");
}

export const SKRIV = new Set(["skriv_fil", "Write"]);
export const ENDRE = new Set(["rediger_fil", "Edit", "MultiEdit", "NotebookEdit"]);
/** Verktøy som kjører en kommando. Kortet viser kommandoen (Monitor kjører den i bakgrunnen, KOMMANDOVERKTOY i src/agent/verktoy.ts). */
const KOMMANDO = new Set(["kjor_kommando", "Bash", "PowerShell", "Monitor"]);
export const erVask = (s: LoggSteg) => tolkNavn(s.navn).navn === "sprakvask";
/**
 * Innholdet ble holdt tilbake fordi det så ut til å ha fødselsnummer eller D-nummer («Sende til sky?», src/agent/personvern.ts).
 * Vises som et avslag: «Ikke sendt: brev.txt».
 */
export const ikkeSendt = (s: LoggSteg) => !!s.feil && /^Ikke sendt:/.test(s.resultat ?? "");
/** Den første fila i meldingen («Ikke sendt: «brev.txt» ser ut …»), uten mappene. For kommandoer som `head`, der steget selv ikke har et filnavn. */
const ikkeSendtFil = (s: LoggSteg): string | undefined => /«([^»]+)»/.exec(s.resultat ?? "")?.[1]?.split(/[\\/]/).pop() || undefined;
export const avslattAvBruker = (s: LoggSteg) => !!s.feil && (/^Brukeren avslo/.test(s.resultat ?? "") || ikkeSendt(s));
/** Steget ble avbrutt fordi brukeren trykket Stopp (Samtale.tsx setter «Stoppet av brukeren.»). */
export const stoppetAvBruker = (s: LoggSteg) => !!s.feil && /^Stoppet/.test(s.resultat ?? "");

/* ---------- Klarspråk for verktøysteg (DESIGN.md §5.2) ---------- */
export interface Stegtekst {
  pagar: string;
  ferdig: string;
  objekt?: string;
}

/* ---------- Lovoppslag (hent_paragraf) ---------- */

/** Personvernforordningen heter det samme uansett hvordan agenten skrev loven. */
const GDPR = /^\s*(personvernforordningen|gdpr)\s*$/i;

/**
 * Lovens vanlige navn for Lovdata-id-ene til de lovene som oftest slås opp i Leiv (forvaltning, forskning og kurset).
 * Gjelder bare før resultatet er kommet, og når det ikke kan leses: ellers står navnet Lovdata gir i resultatet
 * (`lovFraResultat`). Ikke en lovdatabase. Forkortelser («aml», «fvl») står som agenten skrev dem til resultatet kommer:
 * de er lesbare for fagfolk, det er ikke «lov/2005-06-17-62».
 */
const LOVNAVN: Record<string, string> = {
  "lov/1967-02-10": "forvaltningsloven",
  "lov/2006-05-19-16": "offentleglova",
  "lov/2018-06-15-38": "personopplysningsloven",
  "lov/2018-06-22-83": "kommuneloven",
  "lov/2005-06-17-62": "arbeidsmiljøloven",
  "lov/2017-06-16-67": "statsansatteloven",
  "lov/2021-05-21-42": "språklova",
  "lov/2016-06-17-73": "anskaffelsesloven",
  "lov/2017-06-16-51": "likestillings- og diskrimineringsloven",
  "lov/2017-04-28-23": "forskningsetikkloven",
  "lov/2008-06-20-44": "helseforskningsloven",
  "lov/2024-03-08-9": "universitets- og høyskoleloven",
  "lov/1999-05-21-30": "menneskerettsloven",
  "lov/1814-05-17": "Grunnloven",
};

/**
 * Lovens navn slik det skrives i en setning: «Forvaltningsloven – fvl» → «forvaltningsloven», «Psykisk helsevernloven» →
 * «psykisk helsevernloven», «Grunnloven (bokmål) – Grl.» → «Grunnloven», «Lov om Perlefiskeriet» → «lov om Perlefiskeriet».
 * Navn med stor bokstav inni eller bindestrek i et ord står som de er («EØS-loven», «Nav-loven», «Kongeriket Norges
 * Grunnlov»), og det gjør navn som ikke ender på lov («Lappekodisillen»).
 */
function lovensNavn(korttittel: string): string {
  const navn = korttittel
    .split(/\s+[–-]\s+/)[0]!
    .replace(/\s*\((bokmål|nynorsk)\)\s*$/i, "")
    .trim();
  if (/^grunnl/i.test(navn)) return navn;
  // «Forvaltningsloven», «Universitets- og høyskoleloven», «Psykisk helsevernloven», «Personvernforordningen» og «Lov om …»
  // er vanlige substantiv: bare første bokstav er stor.
  return /^\p{L}\p{Ll}*(?:-? \p{Ll}+)*(?:lov|loven|lova|forordningen)$/u.test(navn) || /^Lov\s/.test(navn) ? smaa(navn) : navn;
}

/** Lovnavnet agenten skrev, som lovens vanlige navn: «lov/2005-06-17-62» og «LOV-2005-06-17-62» → «arbeidsmiljøloven». */
function vanligLovnavn(lov: string): string {
  // Linjen «Lov:» fra hent_paragraf og sok_lov, kopiert av agenten: «Lov om … (forvaltningsloven), LOV-1967-02-10».
  const t = lov.trim().replace(/,?\s+LOV-\d{4}-\d{2}-\d{2}(?:-\d+)?$/i, "");
  if (GDPR.test(t) || /^personvernforordningen \(forordning\b/i.test(t)) return "personvernforordningen";
  // Lovnøkkelen fra sok_lov når to lover har samme id: «lov/1814-05-17#Grunnloven (bokmål) – Grl.».
  const nokkel = /^lov\/[\d-]+#(.+)$/i.exec(t);
  if (nokkel) return lovensNavn(nokkel[1]!);
  const kjent = LOVNAVN[t.toLowerCase().replace(/^lov-/, "lov/")];
  if (kjent) return kjent;
  // Hele tittelen: «Lov om behandlingsmåten i forvaltningssaker (forvaltningsloven)».
  const parentes = /^lov om .*\(([^()]+)\)$/i.exec(t);
  if (parentes) return parentes[1]!.trim();
  return lovensNavn(t);
}

/** Paragrafen eller artikkelen i første linje av resultatet, etter lovnavnet (og en mulig overskrift i parentes til slutt). */
const VIST_PARAGRAF = /^(§ \S+|\d+-\d+-\d+|(?:\S+ )?(?:protokoll \d+ )?artikkel (?:\d+\w*|[IVXLC]+)(?: (?:bis|ter|quater))?(?: \(engelsk\))?)(?: \(.*\))?$/;

/**
 * Loven og paragrafen slik Lovdata viser dem, fra resultatet av hent_paragraf. Første linje er «Forvaltningsloven – fvl § 27
 * (underretning om vedtaket)» eller «Personvernforordningen artikkel 9 (…)», og et treff har alltid en linje med
 * «Kilde: https://lovdata.no/…» (en feilmelding har ikke det). Gir undefined når resultatet ikke kan leses.
 */
export function lovFraResultat(resultat: string | undefined): string | undefined {
  if (!resultat || !/^Kilde: https:\/\/lovdata\.no\//m.test(resultat)) return undefined;
  const linje = resultat.split("\n", 1)[0]!.trim();
  const fra = (navn: string, rest: string) => {
    const p = VIST_PARAGRAF.exec(rest);
    return p ? `${lovensNavn(navn)} ${p[1]}` : undefined;
  };
  // Korttittel med forkortelse («Forvaltningsloven – fvl»): forkortelsen er ett ord.
  const strek = /^([^§]+?) – \S+ (.+)$/.exec(linje);
  const medStrek = strek ? fra(strek[1]!, strek[2]!) : undefined;
  if (medStrek) return medStrek;
  // Korttittel uten forkortelse («Personvernforordningen», «Kommuneloven»): navnet slutter der paragrafen begynner.
  for (let i = linje.indexOf(" "); i > 0; i = linje.indexOf(" ", i + 1)) {
    const funnet = fra(linje.slice(0, i), linje.slice(i + 1));
    if (funnet) return funnet;
  }
  return undefined;
}

/**
 * «forvaltningsloven § 24», «personvernforordningen artikkel 9», «menneskerettsloven EMK artikkel 10». Artikler får
 * aldri «§» foran. Artikler i personopplysningsloven hører til personvernforordningen, og søketreff i forordningen
 * («gdpr/a9», «a9») blir «artikkel 9». Lovdata-id-ene til vanlige lover blir lovens vanlige navn (`vanligLovnavn`).
 */
function lovOgParagraf(lov: string, p: string): string {
  const navn = vanligLovnavn(lov);
  // Rå id fra søket: «§14» og «§13b~2» (andre forekomst av samme id).
  const par = p.trim().replace(/~\d+$/, "");
  const forordning = navn === "personvernforordningen";
  if (forordning || navn === "personopplysningsloven") {
    const art = /(?:^|\/)a(\d+[a-z]?)$/i.exec(par)?.[1] ?? /^art(?:ikkel|\.)?\s*(\d+[a-z]?)$/i.exec(par)?.[1];
    const nr = art ?? (forordning ? /^(\d+[a-z]?)$/i.exec(par)?.[1] : undefined);
    if (nr) return `personvernforordningen artikkel ${nr}`;
  }
  if (/(^|\s)art(ikkel\b|\.)/i.test(par)) return `${navn} ${par}`;
  const art = /^(?:[a-z0-9]+\/)+a(\d+[a-z]?)$/i.exec(par)?.[1];
  if (art) return `${navn} artikkel ${art}`;
  const paragraf = par.replace(/^§+\s*/, "");
  return `${navn}${paragraf ? ` § ${paragraf}` : ""}`;
}

export function beskriv(steg: Pick<LoggSteg, "navn" | "input" | "resultat">): Stegtekst {
  const { navn, kobling } = tolkNavn(steg.navn);
  const inn = steg.input;
  // Et filnavn med styretegn for skriveretning kan se ut som et annet navn: de står som ⟨U+202E⟩.
  const fil = medSynligeTegn(sisteLedd(filSti(inn))) || undefined;
  switch (navn) {
    case "list_mappe":
    case "LS":
    case "Glob":
      return { pagar: "Ser i mappen", ferdig: "Så i mappen" };
    case "les_fil":
    case "Read":
    case "NotebookRead":
      return { pagar: "Leser", ferdig: "Leste", objekt: fil };
    case "sok_i_filer":
    case "Grep":
      return { pagar: "Søker i filene", ferdig: "Søkte i filene" };
    case "skriv_fil":
    case "Write":
      return { pagar: "Skriver", ferdig: /^Overskrev/.test(steg.resultat ?? "") ? "Overskrev" : "Opprettet", objekt: fil };
    case "rediger_fil":
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { pagar: "Endrer", ferdig: "Endret", objekt: fil };
    case "filendring":
      return { pagar: "Endrer filer", ferdig: "Endret filer" };
    case "kjor_kommando":
    case "Bash":
      return { pagar: "Kjører en kommando", ferdig: "Kjørte en kommando" };
    case "sok_lov":
      return { pagar: "Søker i lovverket", ferdig: "Søkte i lovverket" };
    case "hent_paragraf": {
      // Med resultatet står loven slik Lovdata viser den, ellers slik agenten skrev den (med lovens vanlige navn).
      const lov = tekstAv(inn.lov);
      const p = tekstAv(inn.paragraf);
      return { pagar: "Slår opp", ferdig: "Slo opp", objekt: lovFraResultat(steg.resultat) ?? (lov ? lovOgParagraf(lov, p) : undefined) };
    }
    case "sprakvask":
      return { pagar: "Språkvasker med NB Borealis", ferdig: "Språkvasket med NB Borealis" };
    case "last_ferdighet":
    case "Skill": {
      const tittel = /^# Ferdighet: (.+)$/m.exec(steg.resultat ?? "")?.[1] || tekstAv(inn.navn) || tekstAv(inn.skill);
      return { pagar: "Følger", ferdig: "Fulgte", objekt: tittel || "en ferdighet" };
    }
    case "list_ferdigheter":
      return { pagar: "Ser på ferdighetene", ferdig: "Så på ferdighetene" };
    case "forhandsvis_fil":
      // Forhåndsvisning i bakgrunnen: «Ser på brownsk_bevegelse.pptx …».
      return { pagar: "Ser på", ferdig: "Så på", objekt: fil };
    case "lag_figur":
      // «Lager figur bnp …» og «Laget figur bnp» (navnet uten endelse).
      return { pagar: "Lager figur", ferdig: "Laget figur", objekt: tekstAv(inn.navn) || undefined };
    case "les_tabell":
      // «Leser tabellen sykefravaer.csv …».
      return { pagar: "Leser tabellen", ferdig: "Leste tabellen", objekt: fil };
    case "WebFetch":
      return { pagar: "Henter nettside", ferdig: "Hentet nettside" };
    case "hent_nettside":
      // «Leser nettsiden ssb.no …» og «Leste nettsiden ssb.no».
      return { pagar: "Leser nettsiden", ferdig: "Leste nettsiden", objekt: nettsidevert(inn) || undefined };
    case "WebSearch":
    case "nettsok":
      return { pagar: "Søker på nettet", ferdig: "Søkte på nettet" };
    case "TodoWrite":
      return { pagar: "Oppdaterer planen", ferdig: "Oppdaterte planen" };
    case "husk":
      // Det Leiv husker, står som egen linje i samtalen (Minnelinje.tsx). Teksten i kallet vises ikke her.
      return { pagar: "Husker", ferdig: "Husket" };
    case "glem":
      return { pagar: "Glemmer", ferdig: "Glemte" };
    case "ToolSearch":
      // Claude Code henter verktøyene sine (for eksempel Leivs) før første bruk. Ikke «Brukte ToolSearch».
      return { pagar: "Gjør klar verktøy", ferdig: "Gjorde klar verktøy" };
    case "Task":
    case "Agent":
      return { pagar: "Gir en deloppgave videre", ferdig: "Ga en deloppgave videre" };
    case "Workflow":
      // Ultracode i Claude Code: agenten lager en arbeidsflyt med flere agenter.
      return { pagar: "Starter en arbeidsflyt", ferdig: "Startet en arbeidsflyt" };
  }
  if (kobling) {
    if (erEpostSend(navn)) {
      const til = mottaker(inn);
      return { pagar: "Sender e-post", ferdig: "Sendte e-post", objekt: til ? `til ${til}` : undefined };
    }
    if (/^browser_/.test(navn)) return { pagar: "Bruker nettleseren", ferdig: "Brukte nettleseren" };
    // Et utkast lagres i utkastmappen. Det leses ikke, og det sendes ikke (som «Lagre e-postutkast?» i `handling`).
    if (erEpostUtkast(navn)) {
      const til = mottaker(inn);
      return { pagar: "Lagrer e-postutkast", ferdig: "Lagret e-postutkast", objekt: til ? `til ${til}` : undefined };
    }
    if (/(e?post|mail|innboks|inbox)/i.test(navn)) return { pagar: "Leser e-post", ferdig: "Leste e-post" };
    if (/(kalender|calendar|avtale|event)/i.test(navn)) return { pagar: "Ser i kalenderen", ferdig: "Så i kalenderen" };
  }
  return { pagar: "Bruker", ferdig: "Brukte", objekt: lesbart(navn) };
}

/**
 * Steglinjen delt foran filnavnet, så filnavnet kan bli en lenke til Filer:
 * «Opprettet lag_figurer.py» → { for: "Opprettet ", fil: "lag_figurer.py", sti }. Undefined når linjen ikke ender med
 * filnavnet fra stien (avslått, stoppet, verktøy uten fil).
 */
export function stegFil(steg: Pick<LoggSteg, "input">, tekst: string): { for: string; fil: string; sti: string } | undefined {
  const sti = filSti(steg.input);
  const fil = sti ? sisteLedd(sti) : "";
  if (!fil || !tekst.endsWith(` ${fil}`) || /^(Avslått|Stoppet):/.test(tekst)) return undefined;
  return { for: tekst.slice(0, tekst.length - fil.length), fil, sti };
}

/** Kort detalj til `title` (filsti, kommando, nettadresse, søk). */
export function stegDetalj(steg: Pick<LoggSteg, "input">): string {
  const inn = steg.input;
  return filSti(inn) || tekstAv(inn.kommando) || tekstAv(inn.command) || tekstAv(inn.url) || tekstAv(inn.sporring) || tekstAv(inn.monster) || tekstAv(inn.pattern) || tekstAv(inn.query);
}

/* ---------- Hva Leiv ber om lov til ---------- */
export type Handlingstype = "fil" | "endring" | "kommando" | "nett" | "epost" | "annet";

export interface Handling {
  type: Handlingstype;
  /** «Opprette referat.md» – uten spørsmålstegn. */
  setning: string;
  /** Undermappen filen havner i («Møter»), når den ikke ligger rett i arbeidsmappen. */
  mappe?: string;
  /**
   * Hele kommandoen (`kommandotekst`), uten en `cd` til arbeidsmappen foran, så den kan stå i kortet under «Kjøre en
   * kommando?» og i linjen etter svaret. Aldri avkortet. Bare når den er kjent.
   */
  kommando?: string;
  /**
   * Hvor mange av tegnene sist i `kommando` som er merket ⏎ for linjeskift etter \ til slutt (`kommandodeler`). Kortet
   * viser dem uten ramme. En ⏎ som står i selve kommandoen, får rammen for tegn som ligner på andre.
   */
  linjeskift?: number;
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
 * phases: [{ title }] }`). Leses med regulære uttrykk, aldri med `eval`. Samme regel som `lesArbeidsflyt` i src/styrke.ts.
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

/** Forhåndsvisningen («Vis») i kortet «Starte en arbeidsflyt?»: beskrivelsen, fasene, en tom linje og skriptet. */
export function arbeidsflytForhandsvisning(input: Record<string, unknown>, maks = 6000): string {
  const skript = tekstAv(input.script);
  const m = lesArbeidsflyt(skript);
  const hode = [m.beskrivelse ?? m.navn, m.faser.length ? `Faser: ${m.faser.join(" · ")}` : ""].filter(Boolean).join("\n");
  const kropp = skript.length > maks ? `${skript.slice(0, maks)}…` : skript;
  return [hode, kropp].filter(Boolean).join("\n\n");
}

/** Hele kommandoen fra input: Leivs `kommando` eller Claude Codes `command`. */
export const kommandoFra = (input: Record<string, unknown>): string => tekstAv(input.kommando) || tekstAv(input.command);

/**
 * Hele kommandoen slik kortet og linjen etter svaret viser den: alle linjene, uten å avkorte noe.
 * Bare det som ikke endrer kommandoen, ryddes: tomme linjer før og etter, mellomrom og tabulatorer på slutten av linjene
 * (men ikke et mellomrom eller en tabulator etter \, som hører til kommandoen, se `utenHale`) og innrykket alle linjene
 * har felles. En linje etter en linje som slutter med \, beholder innrykket: skallet leser det som mellomrom. Lange linjer brytes i visningen (`.logg-kommando` i samtale.css). Bare \n er et
 * linjeskift for skallet. En \r står som tegn og vises som ⟨CR⟩ (`synligeTegn`), også i \r\n: skallet leser
 * `cd ola\r\nrm -rf *` som en `cd` til «ola\r», som feiler, og så `rm -rf *` i arbeidsmappen. Slutter den siste linjen
 * med \ (et oddetall \ rett før linjeskiftet), endrer linjeskiftene etter den hva kommandoen gjør: skallet leser
 * `rm -rf ~\` og et linjeskift som `rm -rf ~`. Da er `linjeskift` antallet linjeskift på slutten, og kortet viser hvert
 * av dem som ⏎ (se `fortsetterLinjen` i tilgangsvalg.ts). Merket står for seg, ikke i `tekst`, så en ⏎ i selve
 * kommandoen ikke ser ut som et merke.
 */
export function kommandodeler(kommando: string): { tekst: string; linjeskift: number } {
  const raa = kommando.split("\n");
  const linjer = raa.map(utenHale);
  // Med indekser og løkker, ikke shift og Math.min(...), så tiden bare vokser med lengden også med mange linjer.
  let forste = 0;
  while (forste < linjer.length && !linjer[forste]) forste++;
  let siste = linjer.length;
  while (siste > forste && !linjer[siste - 1]) siste--;
  const slutt = linjer.length - siste;
  // En linje etter en linje som slutter med et oddetall \ (rett før linjeskiftet), fortsetter den linjen: skallet tar bort
  // \ og linjeskiftet, så innrykket blir mellomrom i kommandoen. `  rm -rf ola\` og `  *` er `rm -rf ola *`, ikke
  // `rm -rf ola*`. Slike linjer beholder hele innrykket, som får prikker på kortet (`SynligTekst`).
  const fortsatt = (i: number) => i > forste && oddetallSkraastreker(raa[i - 1]!);
  let innrykk = Infinity;
  for (let i = forste; i < siste; i++) {
    const l = linjer[i]!;
    if (!l || fortsatt(i)) continue;
    let n = 0;
    while (n < l.length && (l[n] === " " || l[n] === "\t")) n++;
    if (n < innrykk) innrykk = n;
  }
  const kutt = Number.isFinite(innrykk) ? innrykk : 0;
  const deler: string[] = [];
  for (let i = forste; i < siste; i++) deler.push(fortsatt(i) ? linjer[i]! : linjer[i]!.slice(kutt));
  const tekst = deler.join("\n");
  const fortsetter = slutt > 0 && siste > forste && oddetallSkraastreker(raa[siste - 1]!);
  return { tekst, linjeskift: fortsetter ? slutt : 0 };
}

/** Om linjen slutter med et oddetall \. Teller bakfra, så tiden bare vokser med antallet \ til slutt. */
function oddetallSkraastreker(linje: string): boolean {
  let n = 0;
  while (n < linje.length && linje[linje.length - 1 - n] === "\\") n++;
  return n % 2 === 1;
}

/**
 * Linjen uten mellomrom og tabulatorer sist. Står det et oddetall \ foran dem, hører det første til kommandoen og står:
 * skallet leser `echo a\ ` som `echo "a "` og `rm a\ ` som at filen «a » skal slettes. Uten det ville kortet vise `echo a\`,
 * og med `rm -f ola` på neste linje ser det ut som én linje som fortsetter. Går tegn for tegn, så tiden vokser bare med
 * lengden på linjen.
 */
function utenHale(linje: string): string {
  let slutt = linje.length;
  while (slutt > 0 && (linje[slutt - 1] === " " || linje[slutt - 1] === "\t")) slutt--;
  if (slutt === linje.length) return linje;
  let skraa = slutt;
  while (skraa > 0 && linje[skraa - 1] === "\\") skraa--;
  return linje.slice(0, (slutt - skraa) % 2 ? slutt + 1 : slutt);
}

/** Det samme som `kommandodeler`, som én tekst: linjeskiftene etter \ til slutt står som ⏎. */
export function kommandotekst(kommando: string): string {
  const { tekst, linjeskift } = kommandodeler(kommando);
  return tekst + "⏎".repeat(linjeskift);
}

/** En Windows-sti (`C:\…`, `C:/…` eller `\\server\…`). Bare da er \ et skilletegn i stien. */
const erWindowssti = (sti: string) => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(sti);

/**
 * Claude Code begynner ofte med `cd "<arbeidsmappen>" && …` selv om den allerede står der. Kortet viser resten, og
 * «Vis» viser hele kommandoen. Et kort uten «Tillat alltid», eller med advarselen før valget (`alltidRisiko`), viser `cd` (se `handling`). En cd til en annen mappe (også en undermappe) står, så brukeren ser hvor den kjører. Det
 * samme gjør en cd der skallet kan lese stien annerledes enn det står: `$` eller `` ` `` utenfor enkle anførselstegn, og \
 * eller spesialtegn som skallet tolker. \ godtas bare i en Windows-sti, og aldri til slutt i doble anførselstegn. Er
 * vi i tvil, står cd: da ser brukeren hele kommandoen. Bare mellomrom og tabulator står mellom `cd`, stien og `&&`: med
 * et linjeskift etter `cd` går skallet til hjemmemappen, og med `;` kjører resten også når `cd` feiler. Stien må være lik
 * arbeidsmappen tegn for tegn: «å» skrevet som a og en kombinerende ring (NFD) er en annen mappe på Linux.
 */
export function utenCdTilArbeidsmappe(kommando: string, arbeidsmappe?: string): string {
  const am = arbeidsmappe ?? "";
  const windows = erWindowssti(am);
  const rydd = (sti: string) => (windows ? sti.replace(/\\/g, "/") : sti).replace(/\/+$/, "");
  const rot = rydd(am);
  const m = rot ? /^[ \t]*cd[ \t]+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))[ \t]*&&[ \t]*/.exec(kommando) : null;
  if (!m) return kommando;
  const [, dobbel, enkel, uten] = m;
  if (dobbel !== undefined && (/[$`]/.test(dobbel) || (dobbel.includes("\\") && (!windows || dobbel.endsWith("\\"))))) return kommando;
  if (enkel !== undefined && enkel.includes("\\") && !windows) return kommando;
  if (uten !== undefined && /[\\$`"'*?[\]{}~()<>!#]/.test(uten)) return kommando;
  const mappe = rydd(dobbel ?? enkel ?? uten ?? "");
  return mappe === rot ? kommando.slice(m[0].length) : kommando;
}

/* ---------- Kommandoen i kortet: tomme linjer slått sammen, starten og slutten synes alltid ---------- */

/**
 * En rad i kommandoen slik den vises:
 * - `linje`: en linje i kommandoen (lange linjer brytes i visningen).
 * - `tomme`: flere tomme linjer etter hverandre, vist som «… 18 tomme linjer …».
 * - `skjult`: linjene i midten av en lang kommando, vist som «… 25 linjer til» med «Vis alle».
 * - `kuttet`: en svært lang linje, vist med starten, «… 1 940 tegn til» og slutten.
 * `fra` er hvor linjen starter i teksten, så rammen for tegn som ligner på andre (`forvekslingstreff` i usynligetegn.ts)
 * regnes ut for hele kommandoen og ikke for hver linje eller del for seg.
 */
export type Kommandorad =
  | { type: "linje"; tekst: string; fra: number }
  | { type: "tomme"; antall: number }
  | { type: "skjult"; antall: number }
  | { type: "kuttet"; for: string; tegn: number; etter: string; fra: number };

/** Hvor mye som vises før resten blir «… N linjer til»: rader først og sist, og tegn i en linje før den kuttes. */
export interface Kommandogrenser {
  forst: number;
  sist: number;
  /** En linje med flere tegn enn dette kuttes i midten. */
  maksTegn: number;
  /** Høyst så mange tegn til sammen i radene først (minst én rad står). */
  tegnForst: number;
}

/** Kortet «Kjøre en kommando?», «Kjørte en kommando» i stegene, og den dempede linjen etter «✓ Tillatt». */
export const KOMMANDOGRENSER: Record<"kort" | "steg" | "svar", Kommandogrenser> = {
  kort: { forst: 9, sist: 4, maksTegn: 600, tegnForst: 1800 },
  steg: { forst: 3, sist: 2, maksTegn: 300, tegnForst: 600 },
  svar: { forst: 1, sist: 1, maksTegn: 160, tegnForst: 160 },
};

/** Kutter ikke midt i et tegn som består av to UTF-16-enheter. */
function hel(tekst: string, i: number): number {
  const c = tekst.charCodeAt(i - 1);
  return c >= 0xd800 && c <= 0xdbff ? i - 1 : i;
}

/**
 * Radene som vises for kommandoen (fra `kommandotekst`). Flere tomme linjer etter hverandre blir én rad. Uten `alle`
 * står de første og de siste radene, med «… N linjer til» imellom når det er mer, så slutten av kommandoen alltid synes.
 * En svært lang linje vises med starten og slutten. Med `alle` står alt (tomme linjer er fortsatt slått sammen).
 */
export function kommandorader(tekst: string, grenser: Kommandogrenser, alle = false): Kommandorad[] {
  // Linjer og tomme linjer slått sammen. `linjer` er antall linjer raden står for.
  const rader: { rad: Extract<Kommandorad, { type: "linje" | "tomme" }>; linjer: number }[] = [];
  let fra = 0;
  for (const linje of tekst.split("\n")) {
    const forrige = rader[rader.length - 1];
    const forrigeTom = forrige && (forrige.rad.type === "tomme" || forrige.rad.tekst === "");
    if (linje === "" && forrige && forrigeTom) rader[rader.length - 1] = { rad: { type: "tomme", antall: forrige.linjer + 1 }, linjer: forrige.linjer + 1 };
    else rader.push({ rad: { type: "linje", tekst: linje, fra }, linjer: 1 });
    fra += linje.length + 1;
  }
  const vis = ({ rad }: (typeof rader)[number]): Kommandorad => {
    if (alle || rad.type !== "linje" || rad.tekst.length <= grenser.maksTegn) return rad;
    const forSlutt = hel(rad.tekst, Math.round(grenser.maksTegn * 0.7));
    const etterStart = hel(rad.tekst, rad.tekst.length - Math.round(grenser.maksTegn * 0.25));
    return { type: "kuttet", for: rad.tekst.slice(0, forSlutt), tegn: etterStart - forSlutt, etter: rad.tekst.slice(etterStart), fra: rad.fra };
  };
  if (alle) return rader.map(vis);
  const lengde = ({ rad }: (typeof rader)[number]) => (rad.type === "linje" ? Math.min(rad.tekst.length, grenser.maksTegn) : 20);
  let forst = 0;
  let tegn = 0;
  while (forst < rader.length && forst < grenser.forst && (forst === 0 || tegn + lengde(rader[forst]!) <= grenser.tegnForst)) tegn += lengde(rader[forst++]!);
  const sist = Math.min(grenser.sist, rader.length - forst);
  // Er det bare én rad imellom, står den: «… 1 linje til» tar like mye plass.
  if (rader.length - forst - sist <= 1) return rader.map(vis);
  const skjulte = rader.slice(forst, rader.length - sist).reduce((s, r) => s + r.linjer, 0);
  return [...rader.slice(0, forst).map(vis), { type: "skjult", antall: skjulte }, ...rader.slice(rader.length - sist).map(vis)];
}

/** Tall med mellomrom som tusenskille: «1 940». */
export const tall = (n: number): string => n.toLocaleString("nb-NO");

/** Godkjenningen som én kort setning: «Opprette referat.md?». */
export function handling(g: { navn: string; input: Record<string, unknown>; beskrivelse?: string; nettsted?: string; snarveiTil?: string; alltid?: boolean; alltidRisiko?: boolean }, arbeidsmappe?: string): Handling {
  const { navn, kobling } = tolkNavn(g.navn);
  const sti = filSti(g.input);
  // Går stien gjennom en snarvei, står filen som faktisk endres, etter navnet: «Endre CHANGELOG.md (snarvei til docs/logg.md)».
  const fil = medSynligeTegn(sisteLedd(sti)) + (g.snarveiTil ? ` (snarvei til ${medSynligeTegn(g.snarveiTil)})` : "");
  const mappe = medSynligeTegn(mappeFor(sti, arbeidsmappe)) || undefined;
  if (SKRIV.has(navn)) {
    // Uten beskrivelse (lagret samtale) vet vi ikke om filen fantes – bruk et nøytralt verb.
    const b = g.beskrivelse ?? "";
    const verb = /^Overskriv/i.test(b) ? "Overskrive" : /^Opprett/i.test(b) ? "Opprette" : "Lagre";
    return { type: "fil", setning: `${verb} ${fil}`, mappe };
  }
  if (ENDRE.has(navn)) return { type: "endring", setning: `Endre ${fil}`, mappe };
  // «Lagre figuren «bnp.png»» (Leivs server gir `sti` til PNG-filen).
  if (navn === "lag_figur" && !kobling) return { type: "fil", setning: fil ? `Lagre figuren «${fil}»` : "Lagre figuren", mappe };
  if (KOMMANDO.has(navn)) {
    // Uten «Tillat alltid» (alltid i Claude Codes Bash) står kommandoen som den er, også med `cd` til arbeidsmappen. For en
    // lesekommando er nøkkelen kommandoen uten `cd <arbeidsmappe> &&` (`alltidKommando` i src/agent/verktoy.ts), så kortet,
    // nøkkelen og Kontekst-panelet viser det samme. En kommando som kan kjøre programmer (`alltidRisiko`), lagres ordrett,
    // så kortet viser den ordrett, også med `cd`.
    const hel = kommandoFra(g.input);
    const { tekst, linjeskift } = kommandodeler(g.alltid === false || g.alltidRisiko === true ? hel : utenCdTilArbeidsmappe(hel, arbeidsmappe));
    const kommando = tekst + "⏎".repeat(linjeskift);
    return { type: "kommando", setning: "Kjøre en kommando", ...(kommando ? { kommando } : {}), ...(linjeskift ? { linjeskift } : {}) };
  }
  if (navn === "WebFetch") return { type: "nett", setning: `Hente ${vertsnavn(tekstAv(g.input.url)) || "en nettside"}` };
  if (navn === "hent_nettside" && !kobling) return { type: "nett", setning: `Hente ${nettsidevert(g.input) || "en nettside"}` };
  if (navn === "WebSearch") return { type: "nett", setning: "Søke på nettet" };
  if (navn === "Workflow" && !kobling) return { type: "annet", setning: "Starte en arbeidsflyt" };
  if (kobling && erEpostSend(navn)) {
    const til = mottaker(g.input);
    return { type: "epost", setning: til ? `Sende e-post til ${til}` : "Sende en e-post" };
  }
  if (kobling && /^browser_/.test(navn)) return nettleserHandling(navn, g.input, arbeidsmappe, g.nettsted);
  if (kobling === "claude-in-chrome") {
    const h = chromeHandling(navn, g.input);
    if (h) return h;
  }
  // Et utkast sendes ikke, det lagres i utkastmappen.
  if (kobling && erEpostUtkast(navn)) {
    const til = mottaker(g.input);
    return { type: "epost", setning: til ? `Lagre e-postutkast til ${til}` : "Lagre e-postutkast" };
  }
  // Svar og videresending krever alltid et menneske, og skal ikke hete «Bruke reply mail message».
  if (kobling && erEpostSvar(navn)) return { type: "epost", setning: "Svare på e-posten" };
  if (kobling && erEpostVideresend(navn)) return { type: "epost", setning: "Videresende e-posten" };
  return { type: "annet", setning: `Bruke ${lesbart(navn)}` };
}

/**
 * Vertsnavnet nettleseren åpner for en adresse (https:// legges på uten skjema, som i nettleserverktøyet). Adressen tas som
 * den er, uten trim: verktøyet ser etter skjemaet i starten av teksten slik den står. Tom tekst for alt annet enn http og
 * https. Et internasjonalt navn står i ASCII-form (xn--…).
 */
function nettsted(adresse: string): string {
  let s = adresse;
  if (!s.trim()) return "";
  const harSkjema = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) || /^(about|data|blob|javascript):/i.test(s);
  if (!harSkjema) s = (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(s) ? "http://" : "https://") + s;
  try {
    const url = new URL(s);
    return url.protocol === "http:" || url.protocol === "https:" ? url.hostname.toLowerCase().replace(/\.$/, "") : "";
  } catch {
    return "";
  }
}

/**
 * Tegnene tekst fra agenten kan vise som de er i tittelen på nettleserkortet (en hviteliste): bokstaver, tall, mellomrom og
 * tegnsetting som ikke kan lukke et sitat eller avslutte et spørsmål (punktum, komma, kolon, bindestrek, skråstrek,
 * parenteser, hakeparenteser, krøllparenteser, apostrof og _ & @ + % # ~ ! =) og emojier (med variasjonsvelger og tegnet
 * som setter sammen to emojier). Usynlige tegn sjekkes før listen (`harUsynligeTegn`). Fonetiske tegn,
 * modifikatorbokstaver, kanadiske stavelsestegn og andre tegn og emojier som ser ut som spørsmålstegn, anførselstegn
 * eller vinkler, står ikke på listen. Det gjør heller ikke kodepunkter uten tildeling (\p{Cn}), som ellers regnes med i
 * Extended_Pictographic.
 */
const TRYGT_TEGN =
  /^(?![\p{Cn}\p{Lm}\u0241\u0242\u0250-\u02af\u097d\u13ae\u1400-\u167f\u16b2\u1d00-\u1dbf\u2049\u2753\u2754\ua6eb\uab7e])[\p{L}\p{Mn}\p{Mc}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\u20e3 .,:\-–—/()[\]{}'’_&@+%#~!=]$/u;

/**
 * Tekst fra agenten eller nettsiden (et element, et filnavn eller en mappe) slik tittelen viser den: på én linje, bare med
 * tegn fra `TRYGT_TEGN`, kortet ned til 40 tegn. Usynlige tegn står merket (⟨U+202E⟩), og alle andre tegn blir mellomrom.
 * Hvert grunntegn får høyst to kombinerende tegn (\p{Mn} og \p{Me}), og et kombinerende tegn uten grunntegn foran tas bort, så
 * teksten ikke kan dekke resten av tittelen. Teksten kan derfor ikke avslutte «…» i tittelen.
 */
function elementnavn(v: unknown): string {
  if (typeof v !== "string") return "";
  const tegn: string[] = [];
  // Kombinerende tegn på det siste grunntegnet. 2 når det ikke er noe grunntegn å sette dem på.
  let merker = 2;
  // Usynlige tegn finnes i hele teksten, så en variasjonsvelger rett etter en emoji og U+200D mellom to emojier står
  // umerket, som i kommandokortet og filkortet (se `USYNLIG`).
  const usynlige = new Set(Array.from(v.matchAll(new RegExp(USYNLIG.source, "gu")), (m) => m.index));
  let i = 0;
  for (const t of Array.from(v)) {
    i += t.length;
    if (usynlige.has(i - t.length)) {
      tegn.push(usynligNavn(t));
      merker = 2;
      continue;
    }
    if (/^[\p{Mn}\p{Me}]$/u.test(t)) {
      if (merker < 2 && TRYGT_TEGN.test(t)) {
        tegn.push(t);
        merker++;
      }
      continue;
    }
    const vist = TRYGT_TEGN.test(t) ? t : " ";
    merker = vist === " " ? 2 : 0;
    if (vist !== " " || (tegn.length && tegn[tegn.length - 1] !== " ")) tegn.push(vist);
  }
  while (tegn[tegn.length - 1] === " ") tegn.pop();
  return tegn.length > 40 ? `${tegn.slice(0, 40).join("").trimEnd()}…` : tegn.join("");
}

/** Tegn i en tast som har et navn i tittelen («Shift+spørsmålstegn»). */
const TASTENAVN: Record<string, string> = {
  "?": "spørsmålstegn",
  "¿": "omvendt spørsmålstegn",
  '"': "anførselstegn",
  "«": "venstre anførselstegn",
  "»": "høyre anførselstegn",
  "<": "mindre enn-tegn",
  ">": "større enn-tegn",
};

/**
 * Tasten agenten vil trykke (`key`), slik tittelen viser den: tegn fra `TRYGT_TEGN` og vanlige tegn på tastaturet (som
 * + og !) står som de er, noen tegn står med navnet sitt («spørsmålstegn»), og alle andre står merket med kodepunktet
 * (⟨U+2771⟩), også usynlige og kombinerende tegn. Ingen tegn tas bort, så brukeren ser hvilken tast det gjelder.
 */
function tastenavn(v: unknown): string {
  if (typeof v !== "string") return "";
  const synlig = (t: string) => !harUsynligeTegn(t) && !/^[\p{Mn}\p{Me}]$/u.test(t);
  const deler = Array.from(v.trim()).map((t) => (synlig(t) && (TRYGT_TEGN.test(t) || /^[!#$%&*+;=@[\\\]^_`{|}~]$/.test(t)) ? t : (TASTENAVN[t] ?? usynligNavn(t))));
  return deler.length > 40 ? `${deler.slice(0, 40).join("")}…` : deler.join("");
}

/**
 * Et fil- eller mappenavn i tittelen på nettleserkortet: i «…» som et element, med de samme tegnene og den samme
 * nedkortingen (`elementnavn`). All tekst fra agenten står da i ett sitat som den ikke kan lukke, så navnet kan ikke se
 * ut som en ny setning med et annet nettsted. Navn uten tegn som kan vises, gir tom tekst.
 */
const navnITittel = (navn: string): string => {
  const n = elementnavn(navn);
  return n ? `«${n}»` : "";
};

/**
 * Nettleserkortet sier hva som skal skje og hvor: «Åpne example.com» for en ny adresse, «Fra example.com: lagre «side.png»»
 * når verktøyet lagrer en fil (`filename`), «På example.com: laste opp «cv.pdf»» når det laster opp filer (`paths`) og
 * «På example.com: klikke på «Send inn»» for klikk, skriving og andre handlinger på siden. Nettstedet er det Leiv vet at
 * siden står på (`nettsted` fra serveren), og det står først, så tekst fra agenten aldri står foran det. Vet ikke Leiv det
 * sikkert, står det til slutt: «Klikke på «Send inn» på nettsiden». Ellers «Bruke nettleseren». Filnavn, mapper, elementer
 * og taster står i «…» og vises bare med trygge tegn (`navnITittel`, `elementnavn` og `tastenavn`). `ref` og `target` står
 * ikke i tittelen.
 */
function nettleserHandling(navn: string, input: Record<string, unknown>, arbeidsmappe?: string, kjentNettsted?: string): Handling {
  const tekst = (v: unknown) => (typeof v === "string" ? v : "");
  const adresse = navn === "browser_navigate" || (navn === "browser_tabs" && input.action === "new") ? tekst(input.url) : "";
  const vert = medSynligeTegn(nettsted(adresse));
  if (vert) return { type: "annet", setning: `Åpne ${vert}` };
  const sted = kjentNettsted ? medSynligeTegn(nettsted(kjentNettsted)) : "";
  // «På example.com: klikke …» når nettstedet er kjent, ellers «Klikke … på nettsiden».
  const hvor = (setning: string, forholdsord: "på" | "til" | "fra", mappe?: string): Handling => ({
    type: "annet",
    setning: sted ? `${forholdsord === "fra" ? "Fra" : "På"} ${sted}: ${smaa(setning)}` : `${setning} ${forholdsord} nettsiden`,
    ...(mappe ? { mappe } : {}),
  });
  if (navn === "browser_file_upload" && Array.isArray(input.paths)) {
    const stier = input.paths.filter((p): p is string => typeof p === "string" && p.trim() !== "");
    if (stier.length === 1) return hvor(`Laste opp ${navnITittel(sisteLedd(stier[0]!)) || "en fil"}`, "til");
    if (stier.length > 1) return hvor(`Laste opp ${stier.length} filer`, "til");
  }
  const filnavn = tekst(input.filename);
  if (filnavn.trim()) {
    // Uten navn etter siste skråstrek («mappe/») står det «en fil», og mappen står for seg.
    const utenNavn = /[\\/]\s*$/.test(filnavn);
    const fil = (!utenNavn && navnITittel(sisteLedd(filnavn))) || "en fil";
    const mappe = navnITittel(mappeFor(utenNavn ? `${filnavn.replace(/[\\/]\s*$/, "")}/x` : filnavn, arbeidsmappe)) || undefined;
    return hvor(`Lagre ${fil}`, "fra", mappe);
  }
  const el = elementnavn(input.element);
  const pa = (verb: string, uten: string) => hvor(el ? `${verb} «${el}»` : uten, "på");
  if (navn === "browser_click") return pa("Klikke på", "Klikke");
  if (navn === "browser_type") return pa("Skrive i", "Skrive");
  if (navn === "browser_select_option") return pa("Velge i", "Velge et alternativ");
  if (navn === "browser_hover") return pa("Holde pekeren over", "Holde pekeren over et element");
  if (navn === "browser_fill_form") return hvor("Fylle ut et skjema", "på");
  if (navn === "browser_press_key") {
    const tast = tastenavn(input.key);
    return hvor(tast ? `Trykke «${tast}»` : "Trykke en tast", "på");
  }
  if (navn === "browser_drag") {
    const fra = elementnavn(input.startElement);
    const til = elementnavn(input.endElement);
    return hvor(fra && til ? `Dra «${fra}» til «${til}»` : "Dra et element", "på");
  }
  return { type: "annet", setning: "Bruke nettleseren" };
}

/**
 * Kortet for handlinger på siden i Claude in Chrome (`computer`, `form_input` og opplasting). Leiv vet ikke sikkert hvilken side fanen
 * står på, og verktøyene beskriver ikke elementet, så tittelen sier «nettsiden»: «Klikke på nettsiden», «Skrive på
 * nettsiden». Andre verktøy gir undefined.
 */
function chromeHandling(navn: string, input: Record<string, unknown>): Handling | undefined {
  const pa = (setning: string): Handling => ({ type: "annet", setning: `${setning} på nettsiden` });
  if (navn === "form_input") return pa("Fylle ut et felt");
  if (navn === "upload_image") return { type: "annet", setning: "Laste opp et skjermbilde til nettsiden" };
  if (navn === "file_upload" && Array.isArray(input.paths)) {
    const stier = input.paths.filter((p): p is string => typeof p === "string" && p.trim() !== "");
    if (stier.length === 1) return { type: "annet", setning: `Laste opp ${navnITittel(sisteLedd(stier[0]!)) || "en fil"} til nettsiden` };
    if (stier.length > 1) return { type: "annet", setning: `Laste opp ${stier.length} filer til nettsiden` };
  }
  if (navn !== "computer") return undefined;
  const handling = typeof input.action === "string" ? input.action : "";
  if (/^(left|right|double|triple)_click$/.test(handling)) return pa("Klikke");
  if (handling === "type") return pa("Skrive");
  if (handling === "key") {
    const tast = tastenavn(input.text);
    return pa(tast ? `Trykke «${tast}»` : "Trykke en tast");
  }
  if (handling === "left_click_drag") return pa("Dra");
  if (handling === "hover") return pa("Holde pekeren over et element");
  return undefined;
}

export const medMappe = (h: Handling) => `${h.setning}${h.mappe ? ` i ${h.mappe}` : ""}`;

/** Verktøyet og inndataene, så et kort og et steg for samme kall kan kjennes igjen. */
const kallnokkel = (x: { navn: string; input: Record<string, unknown> }) => `${tolkNavn(x.navn).navn}\n${JSON.stringify(x.input)}`;

/**
 * Kortet som hører til hvert steg i turen (steg-id → kort). Et kort hører bare til et steg med samme verktøy og inndata.
 * Har kortet samme id som et slikt steg, eller id-en til kallet (`kallId`) er id-en til steget, hører det til det steget.
 * Ellers avgjør rekkefølgen i turen: steget kommer før kortet sitt, så et kort hører til det siste steget før det med samme
 * verktøy og inndata som ikke har fått et kort. Kommer kortet først, hører det til det neste steget med samme verktøy og inndata.
 */
export function kortForStegene(deler: TurDel[]): Map<string, Godkjenningsforesporsel> {
  const kortene = new Map<string, Godkjenningsforesporsel>();
  // Steg-id → verktøyet og inndataene til steget.
  const stegNokkel = new Map(deler.flatMap((d) => (d.type === "steg" ? [[d.steg.id, kallnokkel(d.steg)] as const] : [])));
  const stegUtenKort = new Map<string, string[]>();
  const kortUtenSteg = new Map<string, Godkjenningsforesporsel[]>();
  // Kortene med id-en til et steg i turen med samme verktøy og inndata hører til det steget, og de andre stegene kan ikke få dem.
  for (const d of deler) {
    if (d.type !== "godkjenning") continue;
    const nokkel = kallnokkel(d.foresporsel);
    const id = [d.foresporsel.id, d.foresporsel.kallId].find((x) => x !== undefined && stegNokkel.get(x) === nokkel);
    if (id && !kortene.has(id)) kortene.set(id, d.foresporsel);
  }
  const koblet = new Set(kortene.values());
  for (const d of deler) {
    if (d.type === "steg") {
      if (kortene.has(d.steg.id)) continue;
      const nokkel = kallnokkel(d.steg);
      const kort = kortUtenSteg.get(nokkel)?.shift();
      if (kort) kortene.set(d.steg.id, kort);
      else stegUtenKort.set(nokkel, [...(stegUtenKort.get(nokkel) ?? []), d.steg.id]);
    } else if (d.type === "godkjenning") {
      const kort = d.foresporsel;
      if (koblet.has(kort)) continue;
      const nokkel = kallnokkel(kort);
      const id = stegUtenKort.get(nokkel)?.pop();
      if (id) kortene.set(id, kort);
      else kortUtenSteg.set(nokkel, [...(kortUtenSteg.get(nokkel) ?? []), kort]);
    }
  }
  return kortene;
}

/**
 * Handlingen et steg ba om lov til, med beskrivelsen og nettstedet fra kortet for akkurat dette steget, så linjen sier det
 * samme som kortet. `kortene` er fra `kortForStegene`. Uten dem brukes kortet med samme id eller kall-id og samme verktøy og
 * inndata, ellers det siste kortet med samme verktøy og inndata.
 */
function stegHandling(steg: LoggSteg, godkjenninger: Godkjenningsforesporsel[], arbeidsmappe?: string, kortene?: Map<string, Godkjenningsforesporsel>): Handling {
  const sti = filSti(steg.input);
  const sammeVerktoy = (x: Godkjenningsforesporsel) => tolkNavn(x.navn).navn === tolkNavn(steg.navn).navn;
  const nokkel = kallnokkel(steg);
  const kort =
    godkjenninger.find((x) => (x.id === steg.id || x.kallId === steg.id) && kallnokkel(x) === nokkel) ?? (kortene ? kortene.get(steg.id) : godkjenninger.findLast((x) => kallnokkel(x) === nokkel));
  const g = kort ?? godkjenninger.find((x) => sammeVerktoy(x) && filSti(x.input) === sti);
  return handling({ navn: steg.navn, input: steg.input, beskrivelse: g?.beskrivelse, nettsted: kort?.nettsted }, arbeidsmappe);
}

/** Linjen for ett steg: «Leste notater.txt», «Avslått: lagre referat.md», «Stoppet: leser …». */
export function stegTekst(steg: LoggSteg, strommer: boolean, godkjenninger: Godkjenningsforesporsel[], arbeidsmappe?: string, kortene?: Map<string, Godkjenningsforesporsel>): string {
  const b = beskriv(steg);
  const objekt = b.objekt ? ` ${b.objekt}` : "";
  if (ikkeSendt(steg)) return `Ikke sendt: ${b.objekt ?? ikkeSendtFil(steg) ?? "resultatet"}`;
  if (avslattAvBruker(steg)) return `Avslått: ${smaa(medMappe(stegHandling(steg, godkjenninger, arbeidsmappe, kortene)))}`;
  if (stoppetAvBruker(steg)) return `Stoppet: ${smaa(medMappe(stegHandling(steg, godkjenninger, arbeidsmappe, kortene)))}`;
  if (steg.resultat === undefined) return strommer ? `${b.pagar}${objekt}` : `Stoppet: ${smaa(b.pagar)}${objekt}`;
  return `${b.ferdig}${objekt}`;
}

/* ---------- Filmene (ui/src/snutt): verktøyet slik en film beskriver det ---------- */

/** Feltene et verktøysteg eller en godkjenning har i en film (Verktoysteg og Godkjenning i ui/src/snutt/format.ts). */
export interface Filmverktoy {
  verktoy: string;
  fil?: string;
  kommando?: string;
  ferdighet?: string;
  lov?: string;
  paragraf?: string;
  mottaker?: string;
}

/** Input slik appen får den fra verktøyet: fil → sti, ferdighet → navn, mottaker → til. */
export function inputFraFilm(v: Filmverktoy): Record<string, unknown> {
  return {
    ...(v.fil ? { sti: v.fil } : {}),
    ...(v.kommando ? { kommando: v.kommando } : {}),
    ...(v.ferdighet ? { navn: v.ferdighet } : {}),
    ...(v.lov ? { lov: v.lov } : {}),
    ...(v.paragraf ? { paragraf: v.paragraf } : {}),
    ...(v.mottaker ? { til: v.mottaker } : {}),
  };
}

/** Steget som en tekst i verktøylinjen: «Leser notater.docx» mens det pågår, «Leste notater.docx» når det er ferdig. */
export function filmstegTekst(v: Filmverktoy, ferdig: boolean): string {
  const b = beskriv({ navn: v.verktoy, input: inputFraFilm(v), resultat: ferdig ? "" : undefined });
  return `${ferdig ? b.ferdig : b.pagar}${b.objekt ? ` ${b.objekt}` : ""}`;
}

/** Godkjenningen i en film: tittelen uten spørsmålstegn og mappen for seg («Opprette referat.md» + «Møter»). */
export function filmHandling(v: Filmverktoy & { beskrivelse?: string }): Handling {
  return handling({ navn: v.verktoy, input: inputFraFilm(v), beskrivelse: v.beskrivelse });
}
