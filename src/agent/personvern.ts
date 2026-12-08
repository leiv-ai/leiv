/**
 * Personopplysninger før skyen. Før innhold fra filer sendes til en skymodell, ser Leiv
 * etter fødselsnummer og D-nummer (src/personopplysninger.ts). Finner den noe, spør den først med et eget kort, i samme
 * rolige stil som «Bytte til sky?». Lokale modeller spørres det aldri om.
 *
 * Veiene som sjekkes:
 * - **Leivs egen løkke** med en skymodell: resultatet fra `les_fil`, `forhandsvis_fil`, `les_tabell`, `lag_figur`,
 *   `list_mappe`, `sok_i_filer` og `kjor_kommando` før det går tilbake til modellen (`sjekkResultat`), også når verktøyet
 *   feilet (en feilmelding kan sitere fra fila, for eksempel kolonnenavnene).
 * - **Vedlegg** i en melding, for alle skymodeller, også Claude Code og Codex (`byggKontekst` i src/kontekst.ts).
 * - **Claude Code:** `Read` går gjennom Leivs godkjenning i «Spør først» og i planlagte oppgaver. Leiv leser fila selv og
 *   viser kortet i stedet for å godkjenne lesingen uten kort (`sjekkLesing`).
 * - **Leivs MCP-verktøy** (`les_fil`, `les_tabell`, `forhandsvis_fil`, `lag_figur`, `list_mappe`) for Claude Code og
 *   Codex: MCP-serveren ser etter funn og spør Leiv-serveren før resultatet går tilbake (src/mcp.ts, `kropp.personvern` i
 *   interngodkjenning.ts).
 * - **Filnavn:** resultatet av `list_mappe`, og Claude Codes `Glob` og `Grep` uten linjene (bare filnavn eller antall). For
 *   Claude Code sjekker Leiv navnene på alle filene i mappen det søkes i (`filnavnIMappe`).
 *
 * - **Koblinger** i Leivs egen løkke: resultatet fra koblingsverktøy, unntatt e-post, kalender og nettsider
 *   (`sjekkKoblingsresultat`). Filer fra «Filsystem» vises med stien i kortet.
 *
 * Det som ikke sjekkes: Codex' egne kommandoer i sandkassen, Claude Codes `Read` med full tilgang (Claude Code spør da ikke
 * Leiv), søk med `Grep` og kommandoer i Claude Code, bilder, e-post, kalender og nettsider. Se docs/personvern.md.
 *
 * Valget huskes per fil og versjon (sti, størrelse og endringstid) og mottaker: «Tillat» gjelder resten av samtalen
 * (`okt.personvernTillatt`), «Avslå» resten av turen. For treff fra et søk og noen av linjene i en fil gjelder «Tillat»
 * bare den teksten (`Personverndel.utdrag`), så en senere lesing av hele fila får kortet. I en planlagt oppgave er ingen
 * til stede: innholdet holdes tilbake, og det står i resultatet («Avslått automatisk: …»).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import type { Modelloppsett } from "../konfig.js";
import { pdfTekst } from "../filvisning/rastrer.js";
import { lagreOkt, type Okt } from "../okter.js";
import { beskrivFunn, finnINavneliste, finnPersonopplysninger, slaSammen, type Personfunn } from "../personopplysninger.js";
import { skymottaker } from "./modellbytte.js";
import { MAKS_LES_FIL, absoluttUtenNormalisering, erNettverkssti, lesKontrollert, trygSti } from "./verktoy.js";
import { lesDokument } from "./dokumenter.js";
import { dekodBom, kodingFraBom, type Bomkoding } from "./bomkoding.js";
import type { Hendelse } from "./typer.js";

export { dekodBom, kodingFraBom, type Bomkoding };

/** Navnet på kortet i hendelsen «godkjenning». Det er ikke et verktøy, men en forespørsel om å sende innhold ut. */
export const PERSONVERNKORT = "personopplysninger";

/**
 * Hva innholdet er: en fil, et vedlegg, treff fra et søk eller resultatet av en kommando. Styrer teksten i kortet.
 * «sokfil»: treff fra et søk der Leiv sjekket hele fila (se `Personverndel.heleFila`). «mappe»: filnavnene i en mappe
 * (navnet er mappen, tomt for arbeidsmappen). «kobling»: innholdet fra en kobling uten filsti (navnet er koblingen).
 */
export type Personvernkilde = "fil" | "vedlegg" | "sok" | "sokfil" | "kommando" | "mappe" | "beskjed" | "kobling";

/** Statusteksten i planlagte oppgaver. Samme begynnelse som de andre automatiske avslagene (se server.ts). */
const AVSLATT_AUTOMATISK = "Avslått automatisk: ";

/** Høyst så mange godkjente filversjoner huskes i en samtale. De eldste glemmes først. */
const MAKS_HUSKET = 500;

/** Hvem innholdet sendes til. Står i src/agent/modellbytte.ts, som også bruker den ved bytte fra én skymodell til en annen. */
export { skymottaker };

/** En bit innhold som skal ut: en fil (eller treffene fra den), et vedlegg eller resultatet av en kommando. */
export interface Personverndel {
  /** Navnet brukeren ser (stien i arbeidsmappen). Tom for resultatet av en kommando. */
  navn: string;
  /** Fila og versjonen (se `filversjon`), eller et fingeravtrykk av teksten. Valget huskes under denne. */
  versjon: string;
  tekst: string;
  /** Treff fra et søk der Leiv ikke kan vite sikkert hvilke linjer det sender, og derfor sjekket hele fila. */
  heleFila?: boolean;
  /**
   * Navnet sendes sammen med innholdet (et vedlegg, treff fra et søk) og sjekkes for seg. Et navn med fødselsnummer gir
   * da alltid kortet, også når innholdet har så mange andre lange tall at regelen om hvert fjerde tall ellers slår inn.
   */
  navnSendes?: boolean;
  /**
   * Bare en del av fila: treff fra et søk eller noen av linjene (`les_fil` med `fra_linje`, `Read` med `offset`, `head`).
   * «Tillat» gjelder da bare denne teksten i denne versjonen av fila, ikke hele fila. Leser agenten senere hele fila,
   * kommer kortet igjen.
   */
  utdrag?: boolean;
  /** Filnavn, ett per linje (`list_mappe`, filene i en mappe). Hvert navn sjekkes for seg (`finnINavneliste`). */
  navneliste?: boolean;
}

export interface Personvernresultat {
  /** Delene som ble holdt tilbake. Tom: alt kan sendes. */
  holdt: Personverndel[];
  /** Meldingen til agenten når noe ble holdt tilbake. */
  melding?: string;
}

export interface Personvernvakt {
  mottaker: string;
  /** Ser etter funn i delene og spør (eller avslår) før de sendes. */
  slipp(kilde: Personvernkilde, deler: Personverndel[], signal?: AbortSignal): Promise<Personvernresultat>;
}

export interface Personvernvalg {
  okt: Okt;
  mottaker: string;
  /** true når ingen er til stede (planlagt oppgave): funn holdes tilbake uten å spørre. */
  planlagt: boolean;
  /** Det finnes en lokal modell i oppsettet. Kortet viser da «Bruk lokal modell». */
  lokalModell: boolean;
  emit: (h: Hendelse) => void;
  /** Viser kortet og venter på svaret (true: tillatt). */
  spor: (input: Record<string, unknown>, beskrivelse: string, signal?: AbortSignal) => Promise<boolean>;
}

/** Avslag i turen som går, per økt (et nytt Okt-objekt for hver tur, så avslaget gjelder bare resten av turen). */
const avslattITuren = new WeakMap<Okt, Set<string>>();

/**
 * Stien slik brukeren ser den: relativt til arbeidsmappen når fila ligger der («brev.txt», «saker/brev.txt»), ellers hele
 * stien. Arbeidsmappen sammenlignes både som den er skrevet og med den ekte stien (på Mac er /tmp egentlig /private/tmp).
 */
export function visningssti(arbeidsmappe: string, sti: string): string {
  const full = path.resolve(arbeidsmappe, sti);
  let ekte = arbeidsmappe;
  try {
    ekte = fs.realpathSync(arbeidsmappe);
  } catch {}
  for (const rot of new Set([path.resolve(arbeidsmappe), ekte])) {
    const relativ = path.relative(rot, full);
    if (relativ && !relativ.startsWith("..") && !path.isAbsolute(relativ)) return relativ.split(path.sep).join("/");
  }
  return full;
}

/** Versjonen av en fil: den ekte stien, størrelsen og endringstiden. Faller tilbake på et fingeravtrykk av teksten. */
export function filversjon(arbeidsmappe: string, sti: string, tekst: string): string {
  try {
    const ekte = path.isAbsolute(sti) ? fs.realpathSync(sti) : trygSti(arbeidsmappe, sti);
    const st = fs.statSync(ekte);
    return `fil:${ekte}|${st.size}|${Math.round(st.mtimeMs)}`;
  } catch {
    return fingeravtrykk(tekst);
  }
}

const fingeravtrykk = (tekst: string) => `tekst:${crypto.createHash("sha256").update(tekst).digest("hex").slice(0, 24)}`;

/**
 * true når et navn (en fil, en mappe eller et vedlegg) ser ut til å inneholde fødselsnummer eller D-nummer, for eksempel
 * «klage_<nummer>.txt». Meldingen til agenten tar ikke med slike navn (se `personvernmelding`). Kortet og statuslinjen på
 * maskinen viser hele navnet.
 */
export function navnHarNummer(navn: string): boolean {
  return Boolean(navn && finnPersonopplysninger(navn));
}

/**
 * ««brev.txt»», ««a.txt» og «b.txt»». Med `skjul` står navn med et nummer (`navnHarNummer`) som «en fil» eller «2 filer»
 * (`ord`), uten selve navnet.
 */
function filliste(navn: string[], skjul = false, ord: readonly [string, string] = ["en fil", "filer"]): string {
  const unike = [...new Set(navn)];
  const sitert = (skjul ? unike.filter((n) => !navnHarNummer(n)) : unike).map((n) => `«${n}»`);
  const skjulte = unike.length - sitert.length;
  if (skjulte) sitert.push(skjulte === 1 ? ord[0] : `${skjulte} ${ord[1]}`);
  if (sitert.length <= 1) return sitert[0] ?? "fila";
  return `${sitert.slice(0, -1).join(", ")} og ${sitert.at(-1)}`;
}

/**
 * Det som sendes, til meldingene: ««brev.txt»», «treffene fra «brev.txt»», «vedlegget «brev.txt»», «resultatet av
 * kommandoen». Med `skjul` står ikke navn med et nummer (se `filliste`).
 */
function hva(kilde: Personvernkilde, navn: string[], skjul = false): string {
  if (kilde === "beskjed") return "beskjeden din";
  if (kilde === "kobling") return `innholdet fra ${navn[0] && !(skjul && navnHarNummer(navn[0])) ? navn[0] : "koblingen"}`;
  if (kilde === "kommando") return "resultatet av kommandoen";
  if (kilde === "mappe") return `filnavnene i ${navn.length ? filliste(navn, skjul, ["en mappe", "mapper"]) : "arbeidsmappen"}`;
  if (kilde === "sok" || kilde === "sokfil") return `treffene fra ${filliste(navn, skjul)}`;
  if (kilde === "vedlegg") {
    const skjulte = skjul ? new Set(navn.filter(navnHarNummer)).size : 0;
    if (skjulte && skjulte === new Set(navn).size) return skjulte === 1 ? "et vedlegg" : `${skjulte} vedlegg`;
    return `${new Set(navn).size > 1 ? "vedleggene" : "vedlegget"} ${filliste(navn, skjul, ["ett vedlegg til", "vedlegg til"])}`;
  }
  return filliste(navn, skjul);
}

const stor = (t: string) => (t.startsWith("«") ? t : t.charAt(0).toUpperCase() + t.slice(1));

/** Beskrivelsen i godkjenningen (terminalen i «leiv kjor» viser den) og i statuslinjen i planlagte oppgaver. */
export function personvernbeskrivelse(kilde: Personvernkilde, navn: string[], mottaker: string, funn: Personfunn): string {
  const hvem = kilde === "sokfil" ? `${new Set(navn).size > 1 ? "filene" : "fila"} ` : "";
  return `Sende ${hva(kilde, navn)} til ${mottaker} (${hvem}ser ut til å inneholde ${beskrivFunn(funn)})`;
}

/**
 * Meldingen agenten får når innholdet holdes tilbake. Nøktern, og uten noe av innholdet. Navn som ser ut til å inneholde
 * fødselsnummer eller D-nummer (`navnHarNummer`), står ikke i meldingen, for den går til skymodellen.
 */
export function personvernmelding(kilde: Personvernkilde, navn: string[], mottaker: string, funn: Personfunn, planlagt: boolean): string {
  const det = `${stor(kilde === "sokfil" ? filliste(navn, true) : hva(kilde, navn, true))} ser ut til å inneholde ${beskrivFunn(funn)}`;
  const utenNavn = navn.some(navnHarNummer) ? " Navn med slike nummer er ikke tatt med her." : "";
  if (planlagt) {
    return (
      `Ikke sendt: ${det}, og i en planlagt oppgave er ingen til stede for å godkjenne at innholdet sendes til ${mottaker}.${utenNavn} ` +
      "Ikke prøv å lese det på andre måter. Skriv i sammendraget at brukeren bør arbeide med det med en lokal modell eller i en samtale."
    );
  }
  return (
    `Ikke sendt: ${det}, og brukeren tillot ikke at innholdet sendes til ${mottaker}.${utenNavn} ` +
    "Ikke prøv å lese det på andre måter. Si kort fra om at brukeren kan bytte til en lokal modell for å arbeide med det."
  );
}

export function lagPersonvernvakt(valg: Personvernvalg): Personvernvakt {
  const { okt, mottaker } = valg;
  const nokkel = (d: Personverndel) => `${mottaker}|${d.versjon}`;
  /** Valget for en del av fila (`utdrag`): fila, versjonen og teksten som ble vist. */
  const utdragsnokkel = (d: Personverndel) => `${mottaker}|utdrag:${fingeravtrykk(`${d.versjon}\n${d.tekst}`)}`;
  return {
    mottaker,
    async slipp(kilde, deler, signal) {
      const tillatt = new Set(okt.personvernTillatt ?? []);
      const avslatt = avslattITuren.get(okt) ?? new Set<string>();
      const funnet: { del: Personverndel; funn: Personfunn }[] = [];
      for (const del of deler) {
        // Er hele fila tillatt, gjelder det også delene av den. Et valg for en del gjelder bare den samme teksten.
        if (tillatt.has(nokkel(del)) || (del.utdrag && tillatt.has(utdragsnokkel(del)))) continue;
        const funn = del.navneliste
          ? finnINavneliste(del.tekst)
          : slaSammen([finnPersonopplysninger(del.tekst), del.navnSendes && del.navn ? finnPersonopplysninger(del.navn) : null]);
        if (funn) funnet.push({ del, funn });
      }
      if (!funnet.length) return { holdt: [] };
      const holdt = funnet.map((f) => f.del);
      const navn = holdt.map((d) => d.navn).filter(Boolean);
      const funn = slaSammen(funnet.map((f) => f.funn))!;
      // Sjekket Leiv hele fila for et søk, er det fila som har funnet, ikke nødvendigvis treffene.
      if (kilde === "sok" && holdt.some((d) => d.heleFila)) kilde = "sokfil";
      const beskrivelse = personvernbeskrivelse(kilde, navn, mottaker, funn);
      let ok = false;
      const sammeSomFor = holdt.every((d) => avslatt.has(nokkel(d)));
      if (valg.planlagt) {
        // Samme fil og versjon avslått før i turen (for eksempel med Read og så med les_fil): ikke en gang til i resultatet.
        if (!sammeSomFor) valg.emit({ type: "status", tekst: `${AVSLATT_AUTOMATISK}${beskrivelse}.` });
      } else if (!sammeSomFor) {
        ok = await valg.spor(
          { kilde, filer: navn, funn: beskrivFunn(funn), mottaker, ...(valg.lokalModell ? { lokal: true } : {}) },
          beskrivelse,
          signal,
        );
      }
      if (ok) {
        // Et søk der Leiv sjekket hele fila: brukeren tillot treffene, ikke hele fila. Valget huskes med en egen nøkkel
        // («sok:»), så en senere lesing av hele fila får kortet, mens modellbyttet fortsatt ser at innholdet er sendt til
        // denne mottakeren (`personvernFraAndre`, `personvernMottakere`). Det samme gjelder treff og noen av linjene i en
        // fil (`utdrag`): valget gjelder bare teksten som ble vist («utdrag:»).
        const husk = holdt.map((d) => (d.heleFila ? `${mottaker}|sok:${d.versjon}` : d.utdrag ? utdragsnokkel(d) : nokkel(d)));
        const liste = [...(okt.personvernTillatt ?? []), ...husk.filter((n) => !tillatt.has(n))];
        okt.personvernTillatt = liste.slice(-MAKS_HUSKET);
        lagreOkt(okt);
        return { holdt: [] };
      }
      for (const d of holdt) avslatt.add(nokkel(d));
      avslattITuren.set(okt, avslatt);
      return { holdt, melding: personvernmelding(kilde, navn, mottaker, funn, valg.planlagt) };
    },
  };
}

/** Leivs verktøy der resultatet er innhold fra filer (eller fra en kommando) og sjekkes før det går til en skymodell. */
export const PERSONVERNVERKTOY = new Set(["les_fil", "forhandsvis_fil", "les_tabell", "lag_figur", "list_mappe", "sok_i_filer", "kjor_kommando"]);

/** «mappe/fil.txt:12: tekst» fra `sok_i_filer`. */
const TREFFLINJE = /^(.+?):(\d+): /;

/** Treffene fra `sok_i_filer` per fil, med linjene slik de står i resultatet (med «fil:12: » foran). */
function treffPerFil(innhold: string): Map<string, string[]> {
  const perFil = new Map<string, string[]>();
  for (const l of innhold.split("\n")) {
    const m = TREFFLINJE.exec(l);
    if (m) perFil.set(m[1]!, [...(perFil.get(m[1]!) ?? []), l]);
  }
  return perFil;
}

/** «[Linje 5–9 av 40]» først i resultatet fra `les_fil`: bare noen av linjene er med. */
const LINJEHODE = /^\[Linje \d+–\d+ av \d+\]\n/;

/** Linjenummeret foran hver linje i resultatet fra `les_fil` («   12  tekst»). */
const LINJENUMMER = /^ *\d+ {2}/gm;

/**
 * Teksten som sjekkes for et resultat fra `les_fil`: uten linjenummeret foran hver linje. Ellers ville nummeret stå
 * rett foran et fødselsnummer med ett siffer per rute («    3  1   5   0 …») eller mellom sifrene når hvert siffer står på
 * sin egen linje (en tabell i Word med ett siffer per celle). Resultatet som sendes, er det samme.
 */
function tekstForSjekk(kort: string, tekst: string): string {
  return kort === "les_fil" ? tekst.replace(LINJENUMMER, "") : tekst;
}

/**
 * Personopplysninger i resultatet fra et av Leivs verktøy, sjekket slik `sjekkResultat` og vakten sjekker det.
 * MCP-prosessen (`personvernsjekk` i src/mcp.ts) bruker den før den spør Leiv-serveren, så den spør i de samme tilfellene:
 * - `sok_i_filer`: hele teksten, treffene fra hver fil og navnet på hver fil for seg. Et filnavn med fødselsnummer blir
 *   da ikke borte blant andre lange tall i treffene (regelen om hvert fjerde tall).
 * - `list_mappe`: hvert filnavn for seg (`finnINavneliste`).
 * - `les_fil`: teksten uten linjenumrene (`tekstForSjekk`).
 * - Ellers hele teksten.
 */
export function personopplysningerIResultat(navn: string, tekst: string): Personfunn | null {
  const kort = navn.replace(/^mcp__leiv__/, "");
  if (!tekst) return null;
  if (kort === "list_mappe") return finnINavneliste(tekst);
  const hele = finnPersonopplysninger(tekstForSjekk(kort, tekst));
  if (kort !== "sok_i_filer" || hele) return hele;
  const perFil = [...treffPerFil(tekst)].flatMap(([fil, treff]) => [
    finnPersonopplysninger(fil),
    finnPersonopplysninger(treff.map((l) => l.replace(TREFFLINJE, "")).join("\n")),
  ]);
  return slaSammen(perFil);
}

/**
 * Resultatet fra et av Leivs verktøy, før det går tilbake til en skymodell. Funn: kortet vises (eller innholdet holdes
 * tilbake i en planlagt oppgave). Holdes noe tilbake, blir resultatet meldingen til agenten. For `sok_i_filer` fjernes
 * bare treffene fra filene som ble holdt tilbake. Feilresultater sjekkes også: feilmeldingen fra `les_tabell` og `lag_figur`
 * lister kolonnenavnene, og i en fil uten overskriftsrad er det første rad med data.
 */
export async function sjekkResultat(
  vakt: Personvernvakt,
  navn: string,
  input: Record<string, unknown>,
  r: { innhold: string; feil?: boolean },
  arbeidsmappe: string,
): Promise<{ innhold: string; feil?: boolean }> {
  const kort = navn.replace(/^mcp__leiv__/, "");
  if (!PERSONVERNVERKTOY.has(kort) || !r.innhold) return r;
  if (kort === "kjor_kommando") {
    const s = await vakt.slipp("kommando", [{ navn: "", versjon: fingeravtrykk(r.innhold), tekst: r.innhold }]);
    return s.holdt.length ? { innhold: s.melding!, feil: true } : r;
  }
  if (kort === "sok_i_filer") {
    const linjer = r.innhold.split("\n");
    // Navnet sjekkes for seg (`navnSendes`), og innholdet uten «fil:12: » foran hver linje. «Tillat» gjelder bare
    // treffene (`utdrag`), ikke hele fila.
    const deler = [...treffPerFil(r.innhold)].map(([fil, treff]) => ({
      navn: fil,
      navnSendes: true,
      utdrag: true,
      versjon: filversjon(arbeidsmappe, fil, treff.join("\n")),
      tekst: treff.map((l) => l.replace(TREFFLINJE, "")).join("\n"),
    }));
    const s = await vakt.slipp("sok", deler);
    if (!s.holdt.length) return r;
    const holdt = new Set(s.holdt.map((d) => d.navn));
    const igjen = linjer.filter((l) => {
      const m = TREFFLINJE.exec(l);
      return !m || !holdt.has(m[1]!);
    });
    return { innhold: `${igjen.join("\n").trim() || "Ingen andre treff."}\n\n${s.melding}` };
  }
  if (kort === "list_mappe") {
    const sti = typeof input.sti === "string" ? input.sti : typeof input.path === "string" ? input.path : ".";
    const melding = await sjekkFilnavn(vakt, arbeidsmappe, [{ sti, tekst: r.innhold }]);
    return melding ? { innhold: melding, feil: true } : r;
  }
  const data = input.data && typeof input.data === "object" ? (input.data as Record<string, unknown>) : {};
  // `lag_figur` har fila i `data.fil`.
  const sti = [input.sti, input.file_path, input.path, data.fil].find((v): v is string => typeof v === "string") ?? "";
  // Claude Code sender ofte hele stien (`file_path`). Kortet, meldingen og resultatet i Planlagt viser den relativt til arbeidsmappen.
  // `les_fil` med bare noen av linjene (`fra_linje`, `antall_linjer`, eller en lang fil): «Tillat» gjelder bare dem (`utdrag`).
  const utdrag = kort === "les_fil" && (LINJEHODE.test(r.innhold) || typeof input.fra_linje === "number" || typeof input.antall_linjer === "number");
  const s = await vakt.slipp("fil", [
    {
      navn: sti && visningssti(arbeidsmappe, sti),
      versjon: filversjon(arbeidsmappe, sti, r.innhold),
      tekst: tekstForSjekk(kort, r.innhold),
      ...(utdrag ? { utdrag: true } : {}),
    },
  ]);
  return s.holdt.length ? { innhold: s.melding!, feil: true } : r;
}

/**
 * Vedleggene i en melding som deler til `slipp("vedlegg", …)` (se `personvern` i `byggKontekst`, src/kontekst.ts). Navnet
 * sendes alltid og sjekkes for seg (`navnSendes`). Uten innhold (for stort, borte eller sperret) huskes valget for navnet.
 */
export function vedleggsdeler(arbeidsmappe: string, filer: { sti: string; tekst: string }[]): Personverndel[] {
  return filer.map((f) => ({
    navn: f.sti,
    navnSendes: true,
    versjon: filversjon(arbeidsmappe, f.sti, f.tekst ? `${f.sti}\n${f.tekst}` : f.sti),
    tekst: f.tekst,
  }));
}

/**
 * Resultatet fra et koblingsverktøy før det går tilbake til en skymodell (se `koblingsinnholdForPersonvern` i
 * src/koblinger/index.ts). Med stier i kallet («Filsystem») viser kortet filene eller mappen, ellers koblingen. Feilresultater
 * sjekkes også, som for Leivs egne verktøy.
 */
export async function sjekkKoblingsresultat(
  vakt: Personvernvakt,
  innhold: { koblingsnavn: string; mappe: boolean; stier: string[] },
  r: { innhold: string; feil?: boolean },
): Promise<{ innhold: string; feil?: boolean }> {
  if (!r.innhold) return r;
  const { koblingsnavn, mappe, stier } = innhold;
  const kilde: Personvernkilde = !stier.length ? "kobling" : mappe ? "mappe" : "fil";
  const navn = stier.length ? stier : [koblingsnavn];
  // Én fil: valget huskes for fila og versjonen. Ellers for akkurat dette innholdet.
  const en = stier.length === 1 && !mappe && path.isAbsolute(stier[0]!) ? stier[0]! : undefined;
  const versjon = en ? filversjon(path.dirname(en), en, r.innhold) : fingeravtrykk(r.innhold);
  // En mappe («Filsystem» lister filer eller søker etter navn): hvert navn sjekkes for seg, som for `list_mappe`.
  const s = await vakt.slipp(kilde, navn.map((n) => ({ navn: n, versjon, tekst: r.innhold, ...(mappe ? { navneliste: true } : {}) })));
  return s.holdt.length ? { innhold: s.melding!, feil: true } : r;
}

/**
 * Filnavn (fra `list_mappe`, eller fra Claude Codes `Glob` og `Grep` uten linjene) før de går til en skymodell. Navnet i
 * kortet er mappen relativt til arbeidsmappen, tomt for arbeidsmappen selv. Hvert navn i listen sjekkes for seg
 * (`navneliste`), så regelen om hvert fjerde tall ikke gjelder for alle navnene samlet. Valget huskes for akkurat denne
 * listen. Gir meldingen til agenten når navnene holdes tilbake.
 */
export async function sjekkFilnavn(vakt: Personvernvakt, arbeidsmappe: string, lister: { sti: string; tekst: string }[]): Promise<string | undefined> {
  const deler = lister
    .filter((l) => l.tekst)
    .map(({ sti, tekst }) => {
      const full = path.resolve(arbeidsmappe, sti || ".");
      // Hvert navn sjekkes for seg (`navneliste`): ett navn med fødselsnummer blir ikke borte blant andre lange tall.
      return { navn: full === path.resolve(arbeidsmappe) ? "" : visningssti(arbeidsmappe, full), versjon: fingeravtrykk(tekst), tekst, navneliste: true };
    });
  if (!deler.length) return undefined;
  const s = await vakt.slipp("mappe", deler);
  return s.holdt.length ? s.melding : undefined;
}

/** Høyst så mange filnavn i en mappe leses for å se etter personopplysninger i navnene. */
const MAKS_FILNAVN = 20_000;

/** Mapper som ikke gås gjennom når filnavnene sjekkes (verktøy og pakker, ikke brukerens dokumenter). */
const UTEN_FILNAVN = new Set([".git", "node_modules", ".venv", "venv", "__pycache__"]);

/**
 * Stiene til filene og mappene under `mappe` (relativt til den), én per linje, høyst `MAKS_FILNAVN`. Er `mappe` en fil,
 * er det navnet på fila. Snarveier følges ikke. Tom når ingenting kan leses.
 */
export function filnavnIMappe(mappe: string): string {
  const ut: string[] = [];
  try {
    if (!fs.lstatSync(mappe).isDirectory()) return path.basename(mappe);
  } catch {
    return "";
  }
  const ga = (dir: string, prefiks: string) => {
    let oppforinger: fs.Dirent[];
    try {
      oppforinger = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of oppforinger) {
      if (ut.length >= MAKS_FILNAVN) return;
      if (UTEN_FILNAVN.has(e.name)) continue;
      const rel = prefiks ? `${prefiks}/${e.name}` : e.name;
      ut.push(rel);
      if (e.isDirectory()) ga(path.join(dir, e.name), rel);
    }
  };
  ga(mappe, "");
  return ut.join("\n");
}

/** Bilder og andre filer uten tekst sjekkes ikke (Leiv leser ikke tekst i bilder). */
export const UTEN_TEKST = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?|ico|svgz|mp3|mp4|mov|wav|m4a|zip|gz|dmg|exe)$/i;

/** Linjene Claude Code leser av en stor fil når den ikke ber om bestemte linjer (standarden i `Read`). */
const STANDARD_LINJER = 2000;

/** Høyst så mye av en stor tekstfil leses for å finne linjene Claude Code ber om. */
const MAKS_DELVIS = 512 * 1024 * 1024;

/**
 * Linjene `fra` til `fra + antall - 1` (fra 1) i en stor tekstfil, lest bit for bit fra starten, høyst `MAKS_DELVIS` byte.
 * Undefined når linjene ligger lenger ut i fila enn det.
 */
function linjerFraStorFil(fd: number, fra: number, antall: number): string | undefined {
  const bit = Buffer.alloc(4 * 1024 * 1024);
  const linjer: string[] = [];
  let rest = "";
  let nr = 0;
  let pos = 0;
  while (pos < MAKS_DELVIS) {
    const n = fs.readSync(fd, bit, 0, bit.length, pos);
    if (n <= 0) break;
    pos += n;
    const deler = (rest + bit.toString("utf8", 0, n)).split("\n");
    rest = deler.pop() ?? "";
    for (const l of deler) {
      nr++;
      if (nr >= fra) linjer.push(l);
      if (linjer.length >= antall) return linjer.join("\n");
    }
  }
  if (pos >= MAKS_DELVIS && linjer.length < antall) return linjer.length ? linjer.join("\n") : undefined;
  if (rest && nr + 1 >= fra) linjer.push(rest);
  return linjer.join("\n");
}

/**
 * Teksten i en PDF: med `pdftotext` når det finnes, ellers med pdf.js i en egen prosess (`pdfTekst`). pdftotext følger ikke
 * med på Mac og Windows, og uten denne reserven ble PDF-er sendt uten sjekk.
 */
async function pdfSomTekst(full: string, data?: Buffer): Promise<string> {
  try {
    return await lesDokument(full, data);
  } catch (e) {
    if (/tok for lang tid/.test((e as Error).message)) throw e;
    const kopi = data ? fs.mkdtempSync(path.join(os.tmpdir(), "leiv-pdf-")) : undefined;
    try {
      const inn = kopi ? path.join(kopi, "dokument.pdf") : full;
      if (kopi) fs.writeFileSync(inn, data!, { mode: 0o600 });
      return await pdfTekst(inn);
    } finally {
      if (kopi) fs.rmSync(kopi, { recursive: true, force: true });
    }
  }
}

/**
 * Lesningene Leiv sjekker av tekst med BOM, dekodet slik programmene kan lese den. BOM-en for UTF-32LE (FF FE 00 00) er
 * også BOM-en for UTF-16LE, og Claude Code og ripgrep leser den slik: da sjekkes både UTF-32 og UTF-16LE (uten NUL-tegn,
 * som står mellom tegnene i ekte UTF-32). Lesningen av bytene som UTF-8 sjekker den som kaller. Undefined når lesningen som
 * UTF-32 gir ugyldige tegn, NUL eller tegn utenfor BMP: da er fila ikke vanlig tekst i UTF-32, og lesningene kan gi ulik
 * tekst.
 */
export function bomlesninger(data: Buffer, koding: Bomkoding, start = 0): string[] | undefined {
  const tekst = dekodBom(data, koding, start);
  if (!koding.startsWith("utf-32")) return [tekst];
  if (/[\u0000�\u{10000}-\u{10FFFF}]/u.test(tekst)) return undefined;
  return koding === "utf-32le" ? [tekst, dekodBom(data, "utf-16le", start).replaceAll("\u0000", "")] : [tekst];
}

/**
 * Teksten i en fil Claude Code vil lese med `Read`, slik Leiv selv leser den (Word, Excel, PowerPoint og PDF som tekst,
 * og tekst i UTF-8, eller i UTF-16 eller UTF-32 med BOM). I arbeidsmappen med de samme kontrollene som `les_fil`. Utenfor (brukeren har
 * godkjent lesingen) en vanlig fil. En tekstfil over 50 MB leses bare så langt som til linjene Claude Code ber om
 * (`offset` og `limit`, ellers de første 2000), og en stor PDF leses fra stien. Undefined når Leiv ikke kan lese fila som
 * tekst (binær, for stor, ukjent koding eller en feil). Da vet ikke Leiv hva som sendes, og lesingen får et kort
 * (`vurderInternGodkjenning` i interngodkjenning.ts).
 */
export async function tekstForLesing(arbeidsmappe: string, sti: string, input: Record<string, unknown> = {}): Promise<string | undefined> {
  if (!sti || UTEN_TEKST.test(sti)) return undefined;
  const fra = typeof input.offset === "number" && input.offset > 0 ? Math.floor(input.offset) : 1;
  const antall = typeof input.limit === "number" && input.limit > 0 ? Math.floor(input.limit) : undefined;
  const erPdf = /\.pdf$/i.test(sti);
  try {
    let data: Buffer | undefined;
    let full: string;
    try {
      full = trygSti(arbeidsmappe, sti);
      data = lesKontrollert(arbeidsmappe, sti);
    } catch {
      // Stien slik operativsystemet løser den (snarveiene følges før «..»), som når Claude Code åpner den. En nettverkssti
      // åpnes aldri: det ville koblet til en annen maskin (se `erNettverkssti`).
      full = absoluttUtenNormalisering(sti, arbeidsmappe);
      if (erNettverkssti(sti) || erNettverkssti(full)) return undefined;
      const fd = fs.openSync(full, fs.constants.O_RDONLY | (process.platform === "win32" ? 0 : (fs.constants.O_NONBLOCK ?? 0)));
      try {
        const st = fs.fstatSync(fd);
        if (!st.isFile()) return undefined;
        if (st.size > MAKS_LES_FIL) {
          // For stor til å leses helt: en PDF leses fra stien, en tekstfil bare fram til linjene Claude Code ber om.
          if (erPdf) data = undefined;
          else if (/\.(docx|xlsx|pptx)$/i.test(sti)) return undefined;
          else {
            // UTF-16 eller binær (NUL i starten): Leiv kan ikke lese linjene som tekst.
            const start = Buffer.alloc(8000);
            const n = fs.readSync(fd, start, 0, start.length, 0);
            if (start.subarray(0, n).includes(0) || kodingFraBom(start.subarray(0, n)) !== undefined) return undefined;
            return linjerFraStorFil(fd, fra, antall ?? STANDARD_LINJER);
          }
        } else {
          data = Buffer.alloc(st.size);
          let lest = 0;
          while (lest < st.size) {
            const n = fs.readSync(fd, data, lest, st.size - lest, lest);
            if (n <= 0) break;
            lest += n;
          }
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    const koding = !erPdf && data && !/\.(docx|xlsx|pptx)$/i.test(sti) ? kodingFraBom(data) : undefined;
    // Med BOM: alle lesningene (se `bomlesninger`), og bytene som UTF-8 uten NUL-tegn. Claude Code leser en BOM den ikke
    // stoler på (for eksempel 00 00 FE FF, eller FE FF foran tekst som ikke er UTF-16), som UTF-8.
    const lesninger = koding ? bomlesninger(data!, koding) : [erPdf ? await pdfSomTekst(full, data) : await lesDokument(full, data)];
    if (!lesninger) return undefined;
    if (koding) lesninger.push(data!.toString("utf8").replaceAll("\u0000", ""));
    // Ber Claude Code om bestemte linjer (offset og limit), sjekkes bare de. Uten limit sjekkes hele fila.
    const linjer = (tekst: string) =>
      antall !== undefined ? tekst.split("\n").slice(fra - 1, fra - 1 + antall).join("\n") : fra > 1 ? tekst.split("\n").slice(fra - 1).join("\n") : tekst;
    return lesninger.map(linjer).join("\n");
  } catch {
    return undefined;
  }
}
