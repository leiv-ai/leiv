/**
 * Brukervilkårene (BRUKERVILKAR.md i roten). Brukeren må godta gjeldende versjon før Leiv kan brukes: grensesnittet viser
 * vilkårssiden først, og serveren og CLI-en avviser samtaler, planlagte oppgaver og offentlige oppslag til vilkårene er
 * godtatt. Godkjenningen lagres bare i konfig.json på maskinen (`konfig.vilkar`).
 *
 * Øk VILKAR_VERSJON ved hver endring brukerne må godta på nytt (datoen vilkårene gjelder fra). Rene språkrettelser som
 * ikke endrer innholdet, trenger ingen ny versjon.
 */
import fs from "node:fs";
import { stier } from "./stier.js";
import { lesKonfig, oppdaterKonfig, type Konfig } from "./konfig.js";
import { fraBygget } from "./bygginnstillinger.js";

export const VILKAR_VERSJON = "2026-12-07";

/** Feilkoden serveren svarer med når vilkårene ikke er godtatt (grensesnittet viser da vilkårssiden). */
export const VILKAR_KODE = "vilkar";

export const VILKAR_MELDING = "Du må godta brukervilkårene for Leiv før du kan bruke Leiv.";

/** Til CLI-en: hvordan vilkårene godtas uten grensesnittet. */
export const VILKAR_CLI =
  "Du må godta brukervilkårene for Leiv først. Åpne Leiv, eller les dem med «leiv vilkar» og godta dem med «leiv vilkar --godta».";

export interface Vilkargodkjenning {
  /** Versjonen som ble godtatt (VILKAR_VERSJON da). */
  versjon: string;
  /** Tidspunktet, som ISO-tekst. */
  godtatt: string;
}

export function vilkarGodtatt(k: Pick<Konfig, "vilkar">): boolean {
  return k.vilkar?.versjon === VILKAR_VERSJON;
}

/**
 * Miljøvariabelen som regner vilkårene som godtatt (verdien «godtatt»). Bare fra kildekoden (utvikling og tester), som
 * LEIV_ABONNEMENT i src/bygginnstillinger.ts. I et bygg teller bare konfig.json.
 */
export const VILKAR_VARIABEL = "LEIV_VILKAR";

/**
 * Om miljøvariabelen regner vilkårene som godtatt. Aldri når Leiv kjører fra bygget (dist/: skrivebordsappen, npm-pakken
 * og «leiv start»). Skrivebordsappen setter LEIV_SKRIVEBORD og LEIV_PAKKEROT bare når den kjører bygget, så de trengs ikke
 * her. Testene setter dem også når de kjører kildekoden.
 */
export function vilkarIMiljo(env: NodeJS.ProcessEnv = process.env, bygget: boolean = fraBygget()): boolean {
  if (bygget) return false;
  return (env[VILKAR_VARIABEL] ?? "").trim().toLowerCase() === "godtatt";
}

/** Om gjeldende vilkår er godtatt nå. Leses på nytt ved hvert kall. */
export function vilkarErGodtatt(
  k: Pick<Konfig, "vilkar"> = lesKonfig(),
  env: NodeJS.ProcessEnv = process.env,
  bygget: boolean = fraBygget(),
): boolean {
  return vilkarGodtatt(k) || vilkarIMiljo(env, bygget);
}

/** Lagrer at brukeren har godtatt gjeldende versjon. */
export function godtaVilkar(naa: Date = new Date()): Vilkargodkjenning {
  const godkjenning: Vilkargodkjenning = { versjon: VILKAR_VERSJON, godtatt: naa.toISOString() };
  oppdaterKonfig((k) => void (k.vilkar = godkjenning));
  return godkjenning;
}

/** Svaret på GET og POST /api/vilkar. */
export interface Vilkarsvar {
  versjon: string;
  tekst: string;
  godtatt: boolean;
  godtattDato?: string;
}

export function vilkarSvar(k: Pick<Konfig, "vilkar"> = lesKonfig()): Vilkarsvar {
  return {
    versjon: VILKAR_VERSJON,
    tekst: lesVilkar(),
    godtatt: vilkarErGodtatt(k),
    ...(vilkarGodtatt(k) && k.vilkar ? { godtattDato: k.vilkar.godtatt } : {}),
  };
}

/**
 * API-rutene (under /api) som virker før vilkårene er godtatt. Bare det som trengs for å åpne arbeidsflaten og vise
 * vilkårssiden:
 * - GET /status: grensesnittet ser her om vilkårene er godtatt.
 * - GET og POST /vilkar: teksten og godkjenningen.
 * - GET /tilgang: arbeidsflaten sjekker øktnøkkelen før den gjør noe annet.
 * - GET /leiv og POST /engangskode: «leiv» kjenner igjen Leiv på porten og åpner arbeidsflaten i nettleseren.
 */
const APNE_RUTER: ReadonlySet<string> = new Set(["GET /status", "GET /vilkar", "POST /vilkar", "GET /tilgang", "GET /leiv", "POST /engangskode"]);

/** Om ruten virker før vilkårene er godtatt. `del` er leddene i adressen, med «api» først. */
export function apenForVilkar(metode: string, del: readonly string[]): boolean {
  if (del[0] !== "api") return false;
  return APNE_RUTER.has(`${metode} /${del.slice(1).join("/")}`);
}

/**
 * Kommandoene i «leiv» (src/cli.ts) som kan sende data ut, kjøre agenten, laste ned noe eller sette opp kjøringer i
 * bakgrunnen. De stopper med VILKAR_CLI til vilkårene er godtatt. Lister og oppslag på maskinen virker uten.
 * «tjeneste» starter: serveren avviser alt annet enn vilkårssiden, og planleggeren venter til vilkårene er godtatt. Slik
 * blir den automatiske oppstarten ikke stoppet og startet om og om igjen.
 */
export function kreverVilkar(kommando: string, resten: readonly string[], env: NodeJS.ProcessEnv = process.env): boolean {
  const under = (resten[0] ?? "").toLowerCase();
  switch (kommando) {
    // Med LEIV_URL er det Leiv som har startet MCP-serveren for en tur. Da går koblingene, minnet og godkjenningene
    // gjennom Leiv-serveren, som avviser alt til vilkårene er godtatt. Startet på egen hånd må vilkårene være godtatt.
    case "mcp":
      return !env.LEIV_URL;
    case "kjor":
    case "vask":
    case "oppstart":
      return true;
    case "koblinger":
      return under === "test";
    case "lov":
      return under === "oppdater";
    case "autostart":
      return under === "på" || under === "pa" || under === "paa";
    default:
      return false;
  }
}

/** Teksten i BRUKERVILKAR.md. */
export function lesVilkar(): string {
  return fs.readFileSync(stier.vilkar, "utf8").replace(/\r\n/g, "\n");
}
