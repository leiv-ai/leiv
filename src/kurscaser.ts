/**
 * Caser i Lær: lesing og validering av kurs/caser/<id>/case.json, Lær-mappen,
 * kopiering av øvingsfilene, status, «Tilbakestill case», fremdriften og «Åpne mappen».
 *
 * Sikkerhetsreglene:
 * - Den eneste stien fra klienten er forelderen til Lær-mappen. Alt annet regnes ut fra case-id-en og den lagrede Lær-mappen.
 * - Kontrollene i `sjekkLaermappe` gjøres hver gang Leiv skriver i, flytter i eller åpner Lær-mappen.
 * - Leiv skriver aldri over en fil og sletter aldri noe: filer skrives med `wx`, mapper lages én og én uten `recursive`,
 *   og «Tilbakestill case» flytter casemappen til Lær/Arkiv.
 * - case.json, fasit.json og tekstkilde/ kopieres aldri. Bare filene i filer/ går til kilde/ i casemappen.
 *
 * Filen importerer fra innhold.ts, aldri omvendt.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { PAKKEROT, stier, lesJson, skrivJson } from "./stier.js";
import {
  KURSSPOR,
  lagBuffer,
  lesKursmodul,
  lesKursvalg,
  lesKursvalgfil,
  lesSporfil,
  oppdaterKursvalgfil,
  type Kopiertcase,
  type Kursvalgfil,
  type SporId,
} from "./innhold.js";
import { datamappenErInnenfor, erAutokjoringssti, sperretGrunn, trygSti } from "./agent/verktoy.js";
import { apneMappe } from "./apne-adresse.js";
import { iSkrivebordsapp, sporApp } from "./skrivebord/kanal.js";
import type { Okt } from "./okter.js";

/* ---------- Formatet: case.json og valideringen. Typene er kopiert til ui/src/api.ts. ---------- */
/*
 * Ren TypeScript uten filsystem: den som kaller, gir det som ligger i repoet (filene, tekstkildene, modulen og de
 * innebygde ferdighetene) i `Valideringsgrunnlag`. `lesCase` bruker `validerCase` når den leser en case, og
 * test/kurs-caser.test.ts krever at alle casene er gyldige. kurs/case.schema.json har de samme nøklene som `CASENOKLER`.
 */

export type Casedata = "oppdiktet" | "offentlig" | "blandet";

export interface Casekilde {
  /** «Statistisk sentralbyrå (SSB), statistikkbanken, tabell 14523 «…»» */
  navn: string;
  /** https-adresse til tabellen. */
  url: string;
  lisens: "CC BY 4.0" | "NLOD 2.0";
  /** ÅÅÅÅ-MM-DD */
  hentet: string;
}

export interface Casefil {
  /** Relativ til filer/, med «/». 1–3 ledd. Kopieres til kilde/<navn>. */
  navn: string;
  /** Bare på .md og .txt (og .docx med tekstkilde): holder filen utenfor språkvasken. */
  sprakvask?: false;
  /** Påkrevd når sprakvask er false. Høyst 80 tegn. */
  grunn?: string;
  /** Bare .docx og .xlsx: filnavnet i tekstkilde/ som filen lages fra. */
  tekstkilde?: string;
  /** Filen lages av et skript. Uten feltet er den skrevet for hånd. */
  laget?: "generator" | "ssb";
}

/** Hva modellen må kunne. Alle caser trenger verktøy for å lese filer. */
export interface Casekrav {
  skrive?: true;
  kommandoer?: true;
  lovdata?: true;
}

export type Forslagstype = "felt" | "kopier" | "steg";

/** Ett forslag under «Forbedre». I koden heter listen `iterasjoner`. */
export interface Caseforslag {
  /** Knappeteksten. Høyst 32 tegn, unik i casen eller delen. */
  knapp: string;
  /** "felt" (standard): oppdraget legges i skrivefeltet. "kopier": oppdraget vises med «Kopier». "steg": bare instruksen i `gjor`. */
  type?: Forslagstype;
  /** Påkrevd for "felt" og "kopier". Ikke lov for "steg". Høyst 110 ord (140 i deler). */
  oppdrag?: string;
  /** En instruks til brukeren. Høyst 320 tegn. Påkrevd for "steg". */
  gjor?: string;
  /** Én dempet linje under knappen. Høyst 160 tegn. */
  hvorfor: string;
  /** Bare for "kopier" og "steg": gir lenken «Åpne Planlagt». */
  lenke?: "planlagt";
}

export interface Casedel {
  /** Høyst 60 tegn. Står i modulen som «### Del n: <tittel>». */
  tittel: string;
  /** Høyst 160 tegn. */
  kort: string;
  /** Minutter. */
  tid: number;
  /** Filene delen bruker: filnavn eller mapper med «/» til slutt. Bare til visning. */
  filer: string[];
  ferdighet?: string;
  krav?: Casekrav;
  anbefaltModell?: "lokal";
  oppdrag: string;
  godtResultat: string[];
  fasit?: string[];
  iterasjoner: Caseforslag[];
  refleksjon?: string[];
}

export interface Kurscase {
  format: 1;
  /** Økes når filene endres, så brukeren får «Ny versjon av filene». */
  versjon: number;
  /** Modul-id. Modulen har en ```case-blokk med denne id-en. */
  modul: string;
  /** Bare når modulen er felles og har en case for hver retning (modul 4). */
  spor?: SporId;
  /** Mappenavnet i Lær: «Case NN Tittel». */
  mappe: string;
  tittel: string;
  kort: string;
  /** Minutter. Med deler: summen av delene. */
  tid: number;
  data: Casedata;
  /** Påkrevd når data ikke er "oppdiktet". */
  kilder?: Casekilde[];
  filer: Casefil[];
  /** Enkel case (uten deler): */
  ferdighet?: string;
  krav?: Casekrav;
  anbefaltModell?: "lokal";
  oppdrag?: string;
  godtResultat?: string[];
  fasit?: string[];
  iterasjoner?: Caseforslag[];
  /** Enkel case: «Tenk over». Med deler: «Tenk over» for hele løpet, vist i siste del. */
  refleksjon: string[];
  /** De omfattende modulene: 2–4 deler (i dag 4) i stedet for ferdighet … iterasjoner på toppnivå. */
  deler?: Casedel[];
}

/** Id-en er mappenavnet i kurs/caser/. De to sifrene er modulens nummer. Høyst 64 tegn (`MAKS_CASE_ID`). */
export const CASE_ID = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAKS_CASE_ID = 64;
/** Mappenavnet i Lær-mappen: «Case 09 Kulturskolen i tall». Høyst 40 tegn, uten æøå og uten to mellomrom etter hverandre. */
export const CASEMAPPE = /^Case \d{2} [A-Za-z0-9](?:[A-Za-z0-9 -]*[A-Za-z0-9])?$/;
export const MAKS_CASEMAPPE = 40;
/** Hvert ledd i et filnavn: små bokstaver uten æøå, tall, «.», «-» og «_». */
export const CASEFIL_LEDD = /^[a-z0-9][a-z0-9._-]*$/;
export const CASEFILTYPER = [".md", ".txt", ".csv", ".json", ".docx", ".xlsx", ".png"] as const;
/** Høyst så mye per fil, per case og for hele kurs/caser (testen sjekker de to siste). */
export const MAKS_CASEFIL = 512 * 1024;
export const MAKS_CASE = 1024 * 1024;
export const MAKS_CASER = 8 * 1024 * 1024;
/** Ord i et oppdrag: som `antallOrd` i språkvasken. «kilde/notat.md» er tre ord. */
export const antallOrdICase = (tekst: string) => (tekst.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) ?? []).length;
/** Stiene i kilde/ som et oppdrag eller en instruks nevner («kilde/1-mandag/innboks»). Punktum på slutten hører til setningen. */
export function kildestier(tekst: string): string[] {
  return [...tekst.matchAll(/(?<![\p{L}\d/])kilde\/([^\s,;:)»«]+)/gu)].map((m) => m[1]!.replace(/[.]+$/, "").replace(/\/$/, ""));
}

/** Nøklene i hvert objekt. Ukjente nøkler er feil, og skjemaet (`kurs/case.schema.json`) har de samme. */
export const CASENOKLER = {
  kurscase: [
    "format", "versjon", "modul", "spor", "mappe", "tittel", "kort", "tid", "data", "kilder", "filer",
    "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon", "deler",
  ],
  kilde: ["navn", "url", "lisens", "hentet"],
  fil: ["navn", "sprakvask", "grunn", "tekstkilde", "laget"],
  krav: ["skrive", "kommandoer", "lovdata"],
  forslag: ["knapp", "type", "oppdrag", "gjor", "hvorfor", "lenke"],
  del: ["tittel", "kort", "tid", "filer", "ferdighet", "krav", "anbefaltModell", "oppdrag", "godtResultat", "fasit", "iterasjoner", "refleksjon"],
} as const;

/** Filnavn Leiv aldri lar agenten lese (det samme mønsteret som `HEMMELIGE_FILNAVN` i src/agent/verktoy.ts). */
const HEMMELIG = /^(\.env|\.env\..+|\.envrc|id_rsa|id_dsa|id_ecdsa|id_ed25519|.+\.(pem|key|p12|pfx))$/i;

export interface Valideringsgrunnlag {
  /** Mappenavnet i kurs/caser/. */
  id: string;
  /**
   * Modulen i `modul`. Mangler den, finnes ikke modulen. `caser` er ```case-blokkene i modulen. Uten `caser` sjekkes ikke
   * blokkene (serveren gir dem, testen leser dem fra modulen).
   */
  modul?: { id: string; spor: readonly SporId[]; caser?: readonly { id: string; del?: number }[] };
  /** Navnene på de innebygde ferdighetene (mappene i ferdigheter/). */
  ferdigheter: ReadonlySet<string>;
  /** Filene under filer/ i repoet, relativt til filer/ og med «/». */
  filerIRepo: readonly string[];
  /** Filene i tekstkilde/. Uten listen sjekkes det ikke at tekstkilden finnes. */
  tekstkilder?: readonly string[];
}

const DATA: readonly Casedata[] = ["oppdiktet", "offentlig", "blandet"];
const LISENSER = ["CC BY 4.0", "NLOD 2.0"];
const TYPER: readonly Forslagstype[] = ["felt", "kopier", "steg"];

type Objekt = Record<string, unknown>;
const erObjekt = (v: unknown): v is Objekt => typeof v === "object" && v !== null && !Array.isArray(v);
const erHeltall = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const gyldigDato = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * Kontrollerer en case etter reglene for casene. Feilene er på norsk og nevner feltet. Uten feil
 * kommer casen tilbake som `kurscase`. Det som gjelder flere caser (to caser med samme `mappe`) og størrelsene, sjekker testen.
 */
export function validerCase(raa: unknown, ctx: Valideringsgrunnlag): { kurscase?: Kurscase; feil: string[] } {
  const feil: string[] = [];
  const f = (felt: string, tekst: string) => feil.push(`${felt}: ${tekst}`);

  if (!CASE_ID.test(ctx.id) || ctx.id.length > MAKS_CASE_ID) f("id", `«${ctx.id}» er ikke en gyldig case-id (to sifre, bindestrek og små bokstaver uten æøå, høyst ${MAKS_CASE_ID} tegn).`);
  if (!erObjekt(raa)) return { feil: [...feil, "case.json: må være et JSON-objekt."] };
  const c = raa;

  const ukjente = (o: Objekt, lov: readonly string[], sted: string) => {
    for (const k of Object.keys(o)) if (!lov.includes(k)) f(sted ? `${sted}.${k}` : k, "ukjent felt.");
  };
  const tekst = (v: unknown, felt: string, maks: number, min = 1): v is string => {
    if (typeof v !== "string") {
      f(felt, "må være tekst.");
      return false;
    }
    if (v.trim().length < min) f(felt, "kan ikke være tom.");
    if (v.length > maks) f(felt, `er ${v.length} tegn, høyst ${maks}.`);
    return true;
  };
  const tekstliste = (v: unknown, felt: string, min: number, maks: number, maksTegn: number) => {
    if (!Array.isArray(v)) return f(felt, "må være en liste med tekster.");
    if (v.length < min || v.length > maks) f(felt, `har ${v.length} punkter, skal ha ${min === maks ? min : `${min}–${maks}`}.`);
    v.forEach((x, n) => tekst(x, `${felt}[${n}]`, maksTegn));
  };
  const filnavnIRepo = new Set(ctx.filerIRepo);
  const finnesIFiler = (sti: string) => filnavnIRepo.has(sti) || ctx.filerIRepo.some((x) => x.startsWith(`${sti.replace(/\/$/, "")}/`));
  const sjekkKildestier = (v: string, felt: string) => {
    for (const sti of kildestier(v)) if (!finnesIFiler(sti)) f(felt, `nevner kilde/${sti}, som ikke finnes i filer.`);
  };
  const oppdrag = (v: unknown, felt: string, maksOrd: number) => {
    if (!tekst(v, felt, 1000)) return;
    const ord = antallOrdICase(v);
    if (ord > maksOrd) f(felt, `har ${ord} ord, høyst ${maksOrd}.`);
    sjekkKildestier(v, felt);
  };
  const krav = (v: unknown, felt: string) => {
    if (v === undefined) return;
    if (!erObjekt(v)) return f(felt, "må være et objekt.");
    ukjente(v, CASENOKLER.krav, felt);
    for (const [k, x] of Object.entries(v)) if (x !== true) f(`${felt}.${k}`, "må være true (eller stå utenfor).");
  };
  const ferdighet = (v: unknown, felt: string) => {
    if (v === undefined) return;
    if (typeof v !== "string" || !ctx.ferdigheter.has(v)) f(felt, `«${String(v)}» er ikke en innebygd ferdighet i ferdigheter/.`);
  };
  const anbefalt = (v: unknown, felt: string) => {
    if (v !== undefined && v !== "lokal") f(felt, "kan bare være «lokal».");
  };
  const forslag = (v: unknown, felt: string, maksOrd: number) => {
    if (!Array.isArray(v)) return f(felt, "må være en liste med forslag.");
    if (v.length < 2 || v.length > 4) f(felt, `har ${v.length} forslag, skal ha 2–4.`);
    const knapper = new Set<string>();
    v.forEach((x, n) => {
      const sted = `${felt}[${n}]`;
      if (!erObjekt(x)) return f(sted, "må være et objekt.");
      ukjente(x, CASENOKLER.forslag, sted);
      if (tekst(x.knapp, `${sted}.knapp`, 32)) {
        if (knapper.has(x.knapp)) f(`${sted}.knapp`, `«${x.knapp}» står to ganger.`);
        knapper.add(x.knapp);
      }
      const type = x.type ?? "felt";
      if (!TYPER.includes(type as Forslagstype)) f(`${sted}.type`, `«${String(x.type)}» er ikke felt, kopier eller steg.`);
      if (type === "steg") {
        if (x.oppdrag !== undefined) f(`${sted}.oppdrag`, "et forslag av typen steg har ikke oppdrag.");
        if (x.gjor === undefined) f(`${sted}.gjor`, "påkrevd for typen steg.");
      } else if (x.oppdrag === undefined) f(`${sted}.oppdrag`, `påkrevd for typen ${String(type)}.`);
      else oppdrag(x.oppdrag, `${sted}.oppdrag`, maksOrd);
      if (x.gjor !== undefined && tekst(x.gjor, `${sted}.gjor`, 320)) sjekkKildestier(x.gjor, `${sted}.gjor`);
      tekst(x.hvorfor, `${sted}.hvorfor`, 160);
      if (x.lenke !== undefined) {
        if (x.lenke !== "planlagt") f(`${sted}.lenke`, "kan bare være «planlagt».");
        if (type === "felt") f(`${sted}.lenke`, "bare for typene kopier og steg.");
      }
    });
  };

  // 1. Format, versjon og ukjente felt.
  ukjente(c, CASENOKLER.kurscase, "");
  if (c.format !== 1) f("format", "må være 1.");
  if (!erHeltall(c.versjon) || c.versjon < 1) f("versjon", "må være et heltall fra 1 og oppover.");

  // 2. Modulen og retningen.
  if (typeof c.modul !== "string") f("modul", "må være en modul-id.");
  else if (!ctx.modul || ctx.modul.id !== c.modul) f("modul", `fant ikke modulen «${c.modul}».`);
  if (c.spor !== undefined) {
    if (!KURSSPOR.includes(c.spor as SporId)) f("spor", "ukjent retning.");
    else if (ctx.modul && (ctx.modul.spor.length < 2 || !ctx.modul.spor.includes(c.spor as SporId))) {
      f("spor", "velg en retning som deler denne modulen med en annen retning.");
    }
  }

  // 3. Mappenavnet.
  if (tekst(c.mappe, "mappe", MAKS_CASEMAPPE)) {
    if (!CASEMAPPE.test(c.mappe)) f("mappe", "må være «Case NN Tittel» med bokstaver a–z, tall, mellomrom og bindestrek.");
    if (/ {2}/.test(c.mappe)) f("mappe", "har to mellomrom etter hverandre.");
    if (c.mappe.slice(5, 7) !== ctx.id.slice(0, 2)) f("mappe", `nummeret skal være ${ctx.id.slice(0, 2)}, som i id-en.`);
  }

  // 4. Tittel, kort og tid.
  tekst(c.tittel, "tittel", 60);
  tekst(c.kort, "kort", 160);
  if (!erHeltall(c.tid) || c.tid < 3 || c.tid > 60) f("tid", "må være et helt antall minutter fra 3 til 60.");

  // 5. Data og kilder.
  if (!DATA.includes(c.data as Casedata)) f("data", "må være «oppdiktet», «offentlig» eller «blandet».");
  if (c.kilder !== undefined || (c.data !== "oppdiktet" && DATA.includes(c.data as Casedata))) {
    if (!Array.isArray(c.kilder) || c.kilder.length === 0) f("kilder", "påkrevd når data ikke er «oppdiktet».");
    else
      c.kilder.forEach((k, n) => {
        const sted = `kilder[${n}]`;
        if (!erObjekt(k)) return f(sted, "må være et objekt.");
        ukjente(k, CASENOKLER.kilde, sted);
        tekst(k.navn, `${sted}.navn`, 300);
        if (tekst(k.url, `${sted}.url`, 500) && !/^https:\/\/[^\s]+$/.test(k.url)) f(`${sted}.url`, "må være en https-adresse.");
        if (!LISENSER.includes(k.lisens as string)) f(`${sted}.lisens`, "må være «CC BY 4.0» eller «NLOD 2.0».");
        if (typeof k.hentet !== "string" || !gyldigDato(k.hentet)) f(`${sted}.hentet`, "må være en gyldig dato (ÅÅÅÅ-MM-DD).");
      });
  }

  // 6–7. Filene.
  if (!Array.isArray(c.filer)) f("filer", "må være en liste.");
  else {
    const sett = new Set<string>();
    c.filer.forEach((x, n) => {
      const sted = `filer[${n}]`;
      if (!erObjekt(x)) return f(sted, "må være et objekt.");
      ukjente(x, CASENOKLER.fil, sted);
      if (typeof x.navn !== "string") return f(`${sted}.navn`, "må være tekst.");
      const navn = x.navn;
      if (sett.has(navn)) f(`${sted}.navn`, `«${navn}» står to ganger.`);
      sett.add(navn);
      const ledd = navn.split("/");
      if (ledd.length > 3) f(`${sted}.navn`, `«${navn}» har mer enn to undermapper.`);
      if (ledd.some((l) => l === ".." || l.startsWith(".") || !CASEFIL_LEDD.test(l)))
        f(`${sted}.navn`, `«${navn}»: hvert ledd skal ha små bokstaver uten æøå, tall, «.», «-» og «_», og ingen skjulte navn.`);
      const ende = navn.includes(".") ? navn.slice(navn.lastIndexOf(".")).toLowerCase() : "";
      if (!(CASEFILTYPER as readonly string[]).includes(ende)) f(`${sted}.navn`, `«${navn}»: filtypen skal være en av ${CASEFILTYPER.join(" ")}.`);
      if (HEMMELIG.test(ledd[ledd.length - 1]!)) f(`${sted}.navn`, `«${navn}» er et navn Leiv sperrer for agenten.`);
      const office = ende === ".docx" || ende === ".xlsx";
      if (x.sprakvask !== undefined) {
        if (x.sprakvask !== false) f(`${sted}.sprakvask`, "kan bare være false (eller stå utenfor).");
        if (!(ende === ".md" || ende === ".txt" || (ende === ".docx" && x.tekstkilde !== undefined)))
          f(`${sted}.sprakvask`, "står bare på .md, .txt og .docx med tekstkilde.");
        if (x.grunn === undefined) f(`${sted}.grunn`, "påkrevd når sprakvask er false.");
      }
      if (x.grunn !== undefined) {
        tekst(x.grunn, `${sted}.grunn`, 80);
        if (x.sprakvask !== false) f(`${sted}.grunn`, "står bare sammen med sprakvask: false.");
      }
      if (x.tekstkilde !== undefined) {
        if (!office) f(`${sted}.tekstkilde`, "står bare på .docx og .xlsx.");
        else if (typeof x.tekstkilde !== "string" || !CASEFIL_LEDD.test(x.tekstkilde)) f(`${sted}.tekstkilde`, "må være et filnavn i tekstkilde/.");
        else if (ctx.tekstkilder && !ctx.tekstkilder.includes(x.tekstkilde)) f(`${sted}.tekstkilde`, `fant ikke tekstkilde/${x.tekstkilde}.`);
      } else if (office) f(`${sted}.tekstkilde`, "påkrevd for .docx og .xlsx (filen lages med npm run caser:lag).");
      if (x.laget !== undefined && x.laget !== "generator" && x.laget !== "ssb") f(`${sted}.laget`, "kan bare være «generator» eller «ssb».");
      if (!filnavnIRepo.has(navn)) f(`${sted}.navn`, `fant ikke filer/${navn} i repoet.`);
    });
    for (const fil of ctx.filerIRepo) if (!sett.has(fil)) f("filer", `filer/${fil} ligger i repoet, men står ikke i listen.`);
  }

  // 9. Enkel case eller deler.
  const enkelFelt = ["oppdrag", "godtResultat", "iterasjoner", "fasit", "ferdighet", "krav", "anbefaltModell"] as const;
  if (c.deler !== undefined) {
    for (const k of enkelFelt) if (c[k] !== undefined) f(k, "står i delene når casen har deler, ikke på toppnivå.");
    if (!Array.isArray(c.deler)) f("deler", "må være en liste.");
    else {
      if (c.deler.length < 2 || c.deler.length > 4) f("deler", `har ${c.deler.length} deler, skal ha 2–4.`);
      let sum = 0;
      c.deler.forEach((d, n) => {
        const sted = `deler[${n}]`;
        if (!erObjekt(d)) return f(sted, "må være et objekt.");
        ukjente(d, CASENOKLER.del, sted);
        // 14. Delene.
        tekst(d.tittel, `${sted}.tittel`, 60);
        tekst(d.kort, `${sted}.kort`, 160);
        if (!erHeltall(d.tid) || d.tid < 3 || d.tid > 30) f(`${sted}.tid`, "må være et helt antall minutter fra 3 til 30.");
        else sum += d.tid;
        if (!Array.isArray(d.filer) || d.filer.length === 0) f(`${sted}.filer`, "må være en liste med filer eller mapper.");
        else
          d.filer.forEach((x, m) => {
            if (typeof x !== "string" || !finnesIFiler(x)) f(`${sted}.filer[${m}]`, `fant ikke «${String(x)}» i filer.`);
          });
        ferdighet(d.ferdighet, `${sted}.ferdighet`);
        krav(d.krav, `${sted}.krav`);
        anbefalt(d.anbefaltModell, `${sted}.anbefaltModell`);
        oppdrag(d.oppdrag, `${sted}.oppdrag`, 140);
        tekstliste(d.godtResultat, `${sted}.godtResultat`, 2, 5, 200);
        if (d.fasit !== undefined) tekstliste(d.fasit, `${sted}.fasit`, 1, 7, 220);
        forslag(d.iterasjoner, `${sted}.iterasjoner`, 140);
        if (d.refleksjon !== undefined) tekstliste(d.refleksjon, `${sted}.refleksjon`, 0, 3, 160);
      });
      if (erHeltall(c.tid) && sum !== c.tid) f("tid", `er ${c.tid}, men delene er til sammen ${sum} minutter.`);
    }
  } else {
    // 10–13. Enkel case.
    ferdighet(c.ferdighet, "ferdighet");
    krav(c.krav, "krav");
    anbefalt(c.anbefaltModell, "anbefaltModell");
    if (c.oppdrag === undefined) f("oppdrag", "påkrevd (eller deler).");
    else oppdrag(c.oppdrag, "oppdrag", 110);
    if (c.godtResultat === undefined) f("godtResultat", "påkrevd (eller deler).");
    else tekstliste(c.godtResultat, "godtResultat", 2, 5, 200);
    if (c.fasit !== undefined) tekstliste(c.fasit, "fasit", 1, 7, 220);
    if (c.iterasjoner === undefined) f("iterasjoner", "påkrevd (eller deler).");
    else forslag(c.iterasjoner, "iterasjoner", 110);
  }
  if (c.refleksjon === undefined) f("refleksjon", "påkrevd.");
  else tekstliste(c.refleksjon, "refleksjon", 1, 3, 160);

  // 2. ```case-blokkene i modulen: nøyaktig én med id-en, eller én per del (del: 1 … del: n).
  if (ctx.modul?.caser && ctx.modul.id === c.modul) {
    const blokker = ctx.modul.caser.filter((b) => b.id === ctx.id);
    const deler = Array.isArray(c.deler) ? c.deler.length : 0;
    if (!deler) {
      if (blokker.length !== 1 || blokker[0]!.del !== undefined) f("modul", `${c.modul} skal ha nøyaktig én \`\`\`case-blokk med ${ctx.id} (uten del), men har ${blokker.length}.`);
    } else {
      const nr = blokker.map((b) => b.del ?? 0);
      const venter = Array.from({ length: deler }, (_, i) => i + 1);
      if (nr.join(",") !== venter.join(","))
        f("modul", `${c.modul} skal ha én \`\`\`case-blokk med ${ctx.id} per del (del: 1 til del: ${deler} i rekkefølge), men har del: ${nr.join(", ") || "ingen"}.`);
    }
  }

  return feil.length ? { feil } : { kurscase: c as unknown as Kurscase, feil };
}

/* ---------- Typene i svarene. Kopiert til ui/src/api.ts. ---------- */

export type Laermappestatus =
  | { valgt: false; avslatt: boolean; forslag: string } // forslag: hele stien til ~/Leiv/Lær
  | { valgt: true; sti: string; finnes: boolean; antall: number }; // antall: casemapper som finnes (readdir og CASEMAPPE)

export interface Laermapperesultat {
  laermappe: Laermappestatus;
  /** Case-id-er som ble kopiert nå. */
  laget: string[];
  /** Case-id-er der casemappen fantes fra før (røres ikke). */
  fantes: string[];
  /** Sti relativt til Lær, med «/». */
  hoppet: { sti: string; grunn: "snarvei" | "finnes" | "ikke-mappe" }[];
}

export type Casestatus = "ingen-laermappe" | "mangler" | "klar" | "endret" | "ny-versjon";

export interface Casefilstatus {
  /** Som i case.json. */
  navn: string;
  /** Originalens størrelse. */
  storrelse: number;
  finnes: boolean;
  /** true når kopien har en annen sha256 enn originalen. null når det ikke ble sjekket innen tidsgrensen. */
  endret: boolean | null;
}

export interface Casesammendrag {
  id: string;
  modul: string;
  spor?: SporId;
  mappe: string;
  tittel: string;
  kort: string;
  tid: number;
  data: Casedata;
  kilder: Casekilde[];
  /** filer[].navn i rekkefølge. */
  filer: string[];
  krav: Casekrav;
  anbefaltModell?: "lokal";
  ferdighet?: string;
  deler?: { tittel: string; kort: string; tid: number; filer: string[]; ferdighet?: string; krav: Casekrav; anbefaltModell?: "lokal" }[];
}

export interface Casesvar {
  kurscase: Kurscase;
  /**
   * Navnet på modulen, til «Tilbake til modul …» og LESMEG. `nummer` er plassen i retningen casen gjelder (eller den
   * valgte), ikke nummeret i id-en.
   */
  modul: { id: string; tittel: string; korttittel: string; nummer?: number } | null;
  /** Stien til casemappen når Lær-mappen er valgt, ellers null. Sjekk `status` for om den finnes. */
  mappe: string | null;
  status: Casestatus;
  filer: Casefilstatus[];
  fremdrift: Casefremdriftpost | null;
}

/** ISO-tider og samtale-id. */
export interface Fremdriftsmerke {
  provd: string;
  forbedret?: string;
  samtale: string;
}
export interface Casefremdriftpost {
  provd?: string;
  forbedret?: string;
  samtale?: string;
  deler?: Record<string, Fremdriftsmerke>;
}
export type Casefremdrift = Record<string, Casefremdriftpost>;

/** Casen en samtale hører til (`kurscase` i økten og i POST /api/okter). */
export interface Oktkurscase {
  id: string;
  del?: number;
}

/* ---------- Konstanter ---------- */

/** Navnet på Lær-mappen. Reserven er «Laer» hvis prøven på Windows viser problemer. */
export const LAER = "Lær";
const ARKIV = "Arkiv";
/** Hvor lenge statusen venter på kopiene (iCloud og OneDrive kan laste dem ned først). */
const STATUS_FRIST_MS = 2_000;
/** Hvor lenge «Åpne mappen» venter på skrivebordsappen før den åpner mappen selv. */
const BRO_FRIST_MS = 1_500;
const DATO = /^(\d{4})-(\d{2})-(\d{2})$/;

export const gyldigCaseId = (id: unknown): id is string => typeof id === "string" && id.length <= MAKS_CASE_ID && CASE_ID.test(id);

/* ---------- Tekstene (kurs/caser/tekster.json) ---------- */

const teksterBuffer = lagBuffer<Record<string, string>>((_fil, raa) => {
  try {
    const d = JSON.parse(raa) as unknown;
    return d && typeof d === "object" && !Array.isArray(d) ? (Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v === "string")) as Record<string, string>) : {};
  } catch {
    return {};
  }
});
const varsletTekst = new Set<string>();

/** En tekst fra tekster.json med plassholderne fylt ut. Mangler nøkkelen, brukes nøkkelen selv og en advarsel i loggen. */
export function kurstekst(nokkel: string, verdier: Record<string, string | number> = {}): string {
  const mal = teksterBuffer(path.join(stier.kurs, "caser", "tekster.json"))?.[nokkel];
  if (mal === undefined && !varsletTekst.has(nokkel)) {
    varsletTekst.add(nokkel);
    console.warn(`Advarsel: teksten «${nokkel}» mangler i kurs/caser/tekster.json.`);
  }
  return (mal ?? nokkel).replace(/\{([a-z]+)\}/gi, (hele, navn: string) => (navn in verdier ? String(verdier[navn]) : hele));
}

/* ---------- Feil ---------- */

export type Laermappekode =
  | "ukjent-case"
  | "ukjent-del"
  | "ingen-laermappe"
  | "mangler"
  | "casemappe-mangler"
  | "forelder-mangler"
  | "ikke-mappe"
  | "snarvei"
  | "datamappe"
  | "sperret"
  | "skjult"
  | "pakkerot"
  | "arbeider"
  | "opptatt"
  | "apne";

const FEILTEKST: Record<Laermappekode, string> = {
  "ukjent-case": "feilUkjentCase",
  "ukjent-del": "feilUkjentDel",
  "ingen-laermappe": "feilIngenLaermappe",
  mangler: "feilMangler",
  "casemappe-mangler": "feilCasemappeMangler",
  "forelder-mangler": "feilForelderMangler",
  "ikke-mappe": "feilIkkeMappe",
  snarvei: "feilSnarvei",
  datamappe: "feilDatamappe",
  sperret: "feilSperret",
  skjult: "feilSkjult",
  pakkerot: "feilPakkerot",
  arbeider: "feilArbeider",
  opptatt: "feilOpptatt",
  apne: "feilApne",
};

/** En feil rutene svarer med som `{ feil, kode, sti? }`. Teksten kommer fra tekster.json. */
export class Laermappefeil extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 500,
    readonly kode: Laermappekode,
    readonly sti?: string,
  ) {
    super(kurstekst(FEILTEKST[kode], { sti: sti ?? "" }));
    this.name = "Laermappefeil";
  }
}

/* ---------- Hjelpere for stier ---------- */

type Obj = Record<string, unknown>;
const erObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const skillerStorOgSmaa = process.platform !== "darwin" && process.platform !== "win32";
const sammenlignbar = (s: string) => {
  const n = path.resolve(s).normalize("NFC").replace(/[\\/]+$/, "");
  return skillerStorOgSmaa ? n : n.toLowerCase();
};
/** true hvis `sti` er `mappe` eller ligger inne i den (som `erInnenfor` i src/agent/verktoy.ts, men også i NFC). */
function erInnenfor(sti: string, mappe: string): boolean {
  const s = sammenlignbar(sti);
  const m = sammenlignbar(mappe);
  return s === m || s.startsWith(m + path.sep);
}
const sammeSti = (a: string, b: string) => sammenlignbar(a) === sammenlignbar(b);

function ekte(sti: string): string | undefined {
  try {
    return fs.realpathSync.native(sti);
  } catch {
    return undefined;
  }
}

/** Stien slik den er oppgitt, og slik den faktisk ligger på disken. */
const varianter = (sti: string) => [...new Set([path.resolve(sti), ekte(sti) ?? path.resolve(sti)])];
const overlapper = (a: string, b: string) => varianter(a).some((x) => varianter(b).some((y) => erInnenfor(x, y) || erInnenfor(y, x)));

function lstat(sti: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(sti);
  } catch {
    return undefined;
  }
}

/** En ekte mappe: finnes, er en mappe og ikke en snarvei. */
function ekteMappe(sti: string): boolean {
  const i = lstat(sti);
  return Boolean(i && i.isDirectory() && !i.isSymbolicLink());
}

/** Lager én mappe (ikke rekursivt). Fantes den, må det være en ekte mappe. */
function lagMappe(sti: string): "ok" | "snarvei" | "ikke-mappe" {
  try {
    fs.mkdirSync(sti);
    return "ok";
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const i = lstat(sti);
  if (!i || i.isSymbolicLink()) return "snarvei";
  return i.isDirectory() ? "ok" : "ikke-mappe";
}

/** Skriver en ny fil. Finnes noe med navnet fra før (også en snarvei), skrives ingenting, og svaret er false. */
function skrivNy(fil: string, innhold: string | Buffer): boolean {
  try {
    fs.writeFileSync(fil, innhold, { flag: "wx", mode: 0o644 });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

/** Et filnavn fra case.json. `validerCase` sjekker det når casen leses, og kopieringen sjekker det igjen. */
export function gyldigCasefilnavn(navn: unknown): navn is string {
  if (typeof navn !== "string") return false;
  const ledd = navn.split("/");
  if (ledd.length < 1 || ledd.length > 3 || !ledd.every((l) => CASEFIL_LEDD.test(l) && l !== "." && l !== "..")) return false;
  if (!(CASEFILTYPER as readonly string[]).includes(path.extname(navn).toLowerCase())) return false;
  return !sperretGrunn(path.join(path.parse(process.cwd()).root, "leiv-case", ...ledd));
}

const caserot = () => path.join(stier.kurs, "caser");

/* ---------- Lesing ---------- */

type Raacase = { ok: true; verdi: unknown } | { ok: false; feil: string };
const raacaseBuffer = lagBuffer<Raacase>((_fil, raa) => {
  try {
    return { ok: true, verdi: JSON.parse(raa) as unknown };
  } catch (e) {
    return { ok: false, feil: `ugyldig JSON (${(e as Error).message}).` };
  }
});

const SYSTEMFILER = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

/** Filene under en mappe i repoet, relativt med «/», med størrelse. Snarveier og skjulte filer tas med, så valideringen ser dem. */
function filtre(rot: string): { filer: string[]; storrelser: Record<string, number>; signatur: string } {
  const filer: string[] = [];
  const storrelser: Record<string, number> = {};
  const deler: string[] = [];
  const gaa = (mappe: string, rel: string, dybde: number) => {
    let oppforinger: fs.Dirent[];
    try {
      oppforinger = fs.readdirSync(mappe, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of oppforinger.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // Filer som Finder og Utforsker lager selv, gjør ikke casen ugyldig på serveren (testen av innholdet stopper dem i repoet).
      if (SYSTEMFILER.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const full = path.join(mappe, e.name);
      if (e.isDirectory() && dybde < 4) gaa(full, r, dybde + 1);
      else {
        const i = lstat(full);
        filer.push(r);
        storrelser[r] = i?.size ?? 0;
        deler.push(`${r}:${i?.size}:${i?.mtimeMs}`);
      }
    }
  };
  gaa(rot, "", 1);
  return { filer, storrelser, signatur: deler.join("|") };
}

const stempel = (fil: string) => {
  const i = lstat(fil);
  return i ? `${i.mtimeMs}:${i.size}` : "-";
};

/** De innebygde ferdighetene (mappene i ferdigheter/ med SKILL.md). */
function innebygdeFerdigheter(): Set<string> {
  try {
    return new Set(
      fs
        .readdirSync(stier.ferdigheter, { withFileTypes: true })
        .filter((e) => e.isDirectory() && fs.existsSync(path.join(stier.ferdigheter, e.name, "SKILL.md")))
        .map((e) => e.name),
    );
  } catch {
    return new Set();
  }
}

/** Casene som er lest: valideres på nytt når case.json, modulen, filene eller ferdighetene er endret (sjekkes høyst hvert sekund). */
const casebuffer = new Map<string, { raa: Raacase; signatur: string; sjekket: number; kurscase?: Kurscase }>();

/**
 * Casen med id-en, eller undefined når den ikke finnes eller er ugyldig. En ugyldig case gir en advarsel i loggen (én gang
 * per endring) og finnes ikke for serveren.
 */
export function lesCase(id: string): Kurscase | undefined {
  if (!gyldigCaseId(id)) return undefined;
  const mappe = path.join(caserot(), id);
  const raa = raacaseBuffer(path.join(mappe, "case.json"));
  if (!raa) {
    casebuffer.delete(id);
    return undefined;
  }
  const naa = Date.now();
  const lagret = casebuffer.get(id);
  if (lagret && lagret.raa === raa && naa - lagret.sjekket < 1_000) return lagret.kurscase;

  const modulId = raa.ok && erObj(raa.verdi) && typeof raa.verdi.modul === "string" ? raa.verdi.modul : undefined;
  const filer = filtre(path.join(mappe, "filer"));
  const tekstkilder = filtre(path.join(mappe, "tekstkilde"));
  const ferdigheter = innebygdeFerdigheter();
  const signatur = [
    modulId ? stempel(path.join(stier.kurs, `${modulId}.md`)) : "-",
    stempel(path.join(stier.kurs, "spor.json")),
    filer.signatur,
    tekstkilder.signatur,
    [...ferdigheter].sort().join(","),
  ].join("#");
  if (lagret && lagret.raa === raa && lagret.signatur === signatur) {
    lagret.sjekket = naa;
    return lagret.kurscase;
  }
  const modul = modulId ? lesKursmodul(modulId)?.modul : undefined;
  const { kurscase, feil } = raa.ok
    ? validerCase(raa.verdi, {
        id,
        // Med `caser` sjekker valideringen at modulen har ```case-blokken.
        modul: modul && { id: modul.id, spor: modul.spor, caser: modul.caser },
        ferdigheter,
        filerIRepo: filer.filer,
        tekstkilder: tekstkilder.filer,
      })
    : { kurscase: undefined, feil: [`case.json: ${raa.feil}`] };
  for (const [navn, storrelse] of Object.entries(filer.storrelser)) {
    if (storrelse > MAKS_CASEFIL) feil.push(`filer/${navn}: større enn 512 kB.`);
  }
  const gyldig = feil.length ? undefined : kurscase;
  if (feil.length) console.warn(`Advarsel: casen «${id}» i kurs/caser er ugyldig og vises ikke:\n- ${feil.join("\n- ")}`);
  casebuffer.set(id, { raa, signatur, sjekket: naa, kurscase: gyldig });
  return gyldig;
}

/** Alle gyldige caser med id, sortert etter id. To caser med samme `mappe`: bare den første er med (advarsel i loggen). */
export function alleCaser(): { id: string; kurscase: Kurscase }[] {
  let ider: string[];
  try {
    ider = fs
      .readdirSync(caserot(), { withFileTypes: true })
      .filter((e) => e.isDirectory() && gyldigCaseId(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
  const ut: { id: string; kurscase: Kurscase }[] = [];
  const mapper = new Map<string, string>();
  for (const id of ider) {
    const c = lesCase(id);
    if (!c) continue;
    const forrige = mapper.get(c.mappe.toLowerCase());
    if (forrige) {
      console.warn(`Advarsel: casene «${forrige}» og «${id}» har samme mappe («${c.mappe}»). «${id}» vises ikke.`);
      continue;
    }
    mapper.set(c.mappe.toLowerCase(), id);
    ut.push({ id, kurscase: c });
  }
  return ut;
}

/** Alle gyldige caser, sortert etter id. */
export function listCaser(): Kurscase[] {
  return alleCaser().map((c) => c.kurscase);
}

/** Id-ene til casene i en retning: modulen står i retningen, og `spor` mangler eller er lik. */
export function caserForSpor(spor: SporId): string[] {
  const s = lesSporfil().spor.find((x) => x.id === spor);
  if (!s) return [];
  return alleCaser()
    .filter(({ kurscase: c }) => s.moduler.includes(c.modul) && (!c.spor || c.spor === spor))
    .map((c) => c.id);
}

export function casesammendrag(id: string, c: Kurscase): Casesammendrag {
  return {
    id,
    modul: c.modul,
    ...(c.spor ? { spor: c.spor } : {}),
    mappe: c.mappe,
    tittel: c.tittel,
    kort: c.kort,
    tid: c.tid,
    data: c.data,
    kilder: c.kilder ?? [],
    filer: c.filer.map((f) => f.navn),
    krav: c.krav ?? {},
    ...(c.anbefaltModell ? { anbefaltModell: c.anbefaltModell } : {}),
    ...(c.ferdighet ? { ferdighet: c.ferdighet } : {}),
    ...(c.deler
      ? {
          deler: c.deler.map((d) => ({
            tittel: d.tittel,
            kort: d.kort,
            tid: d.tid,
            filer: d.filer,
            ...(d.ferdighet ? { ferdighet: d.ferdighet } : {}),
            krav: d.krav ?? {},
            ...(d.anbefaltModell ? { anbefaltModell: d.anbefaltModell } : {}),
          })),
        }
      : {}),
  };
}

/** Tillegget til GET /api/kurs. Bruker bare lstat og én readdir på Lær-mappen. Statusen per case regnes ut i GET /api/kurs/caser/:id. */
export function caseoversikt(): { caser: Casesammendrag[]; laermappe: Laermappestatus; casefremdrift: Casefremdrift } {
  return { caser: alleCaser().map((c) => casesammendrag(c.id, c.kurscase)), laermappe: laermappestatus(), casefremdrift: lesCasefremdrift() };
}

/* ---------- Lær-mappen ---------- */

type Lagretlaermappe = { valgt: true; sti: string; caser: Record<string, Kopiertcase> } | { valgt: false; avslatt: boolean };

/** Lær-mappen i kursvalg.json, lest forsiktig (fila kan være redigert for hånd). */
function lagretLaermappe(f: Kursvalgfil = lesKursvalgfil()): Lagretlaermappe {
  const l: unknown = f.laermappe;
  if (erObj(l) && typeof l.sti === "string" && path.isAbsolute(l.sti)) {
    const caser: Record<string, Kopiertcase> = {};
    if (erObj(l.caser)) {
      for (const [id, k] of Object.entries(l.caser)) {
        if (erObj(k) && typeof k.versjon === "number" && typeof k.kopiert === "string") caser[id] = { versjon: k.versjon, kopiert: k.kopiert };
      }
    }
    return { valgt: true, sti: l.sti.normalize("NFC"), caser };
  }
  return { valgt: false, avslatt: erObj(l) && typeof l.avslatt === "string" };
}

/** ~/Leiv/Lær. ~/Leiv er Leivs standardmappe (`standardArbeidsmappe()` i src/konfig.ts). */
const standardLeivmappe = () => path.join(os.homedir(), "Leiv");

export function laermappestatus(): Laermappestatus {
  const l = lagretLaermappe();
  if (!l.valgt) return { valgt: false, avslatt: l.avslatt, forslag: path.join(standardLeivmappe(), LAER).normalize("NFC") };
  const finnes = ekteMappe(l.sti);
  let antall = 0;
  if (finnes) {
    try {
      antall = fs.readdirSync(l.sti, { withFileTypes: true }).filter((e) => e.isDirectory() && CASEMAPPE.test(e.name)).length;
    } catch {}
  }
  return { valgt: true, sti: l.sti, finnes, antall };
}

/**
 * Kontrollene av Lær-mappen. Kjøres hver gang Leiv skriver i, flytter i eller åpner Lær-mappen, ikke bare når den velges:
 * mappen kan ha blitt byttet ut med en snarvei i mellomtiden. Kaster `Laermappefeil` (400). At mappen ikke finnes, er ikke en feil her.
 */
export function sjekkLaermappe(laer: string): void {
  if (!path.isAbsolute(laer)) throw new Laermappefeil(400, "forelder-mangler", laer);
  if (datamappenErInnenfor(laer)) throw new Laermappefeil(400, "datamappe");
  if (sperretGrunn(laer)) throw new Laermappefeil(400, "sperret");
  if (erAutokjoringssti(laer)) throw new Laermappefeil(400, "skjult");
  if (overlapper(laer, PAKKEROT)) throw new Laermappefeil(400, "pakkerot");
  let info: fs.Stats;
  try {
    info = fs.lstatSync(laer);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Laermappefeil(400, "snarvei");
  // Stien er lagret som den ekte stien. Er en mappe over den byttet ut med en snarvei, peker den et annet sted nå.
  const faktisk = ekte(laer);
  if (!faktisk || !sammeSti(faktisk, laer)) throw new Laermappefeil(400, "snarvei");
}

/** Lær-mappen i en mappe brukeren har valgt. Gir `<ekte forelder>/Lær` i NFC. */
export function velgLaermappe(forelder: unknown): string {
  if (typeof forelder !== "string" || !forelder.trim() || !path.isAbsolute(forelder)) {
    throw new Laermappefeil(400, "forelder-mangler", typeof forelder === "string" ? forelder : "");
  }
  let info: fs.Stats;
  try {
    info = fs.statSync(forelder);
  } catch {
    throw new Laermappefeil(400, "forelder-mangler", forelder);
  }
  if (!info.isDirectory()) throw new Laermappefeil(400, "ikke-mappe", forelder);
  // En snarvei som ~/Leiv → Dropbox er brukerens valg og greit. Stien lagres som den ekte stien.
  const ekteForelder = fs.realpathSync.native(forelder);
  return path.join(ekteForelder, LAER).normalize("NFC");
}

/** Lær-mappen skal finnes og være en ekte mappe, ellers 409 «mangler». */
function laermappeSomFinnes(): { sti: string; caser: Record<string, Kopiertcase> } {
  const l = lagretLaermappe();
  if (!l.valgt) throw new Laermappefeil(409, "ingen-laermappe");
  sjekkLaermappe(l.sti);
  if (!ekteMappe(l.sti)) throw new Laermappefeil(409, "mangler", l.sti);
  return l;
}

/** «Ikke nå» på Lær-kortet. Er Lær-mappen allerede valgt, endres ingenting. */
export function avslaLaermappe(): Laermappestatus {
  oppdaterKursvalgfil((f) => {
    if (!lagretLaermappe(f).valgt) f.laermappe = { avslatt: new Date().toISOString() };
  });
  return laermappestatus();
}

/**
 * POST /api/kurs/laermappe: velger eller lager Lær-mappen, skriver Lær/LESMEG.md og kopierer casene i valgt retning
 * og i `caser`. Alt skrives med `wx`, og det som fantes, røres ikke. Kaster `Laermappefeil`.
 */
export function lagLaermappe(valg: { forelder?: unknown; gjenopprett?: boolean; caser?: unknown }): Laermapperesultat {
  // Kontroller alt fra klienten før noe skrives.
  let ekstra: string[] = [];
  if (valg.caser !== undefined) {
    if (!Array.isArray(valg.caser) || valg.caser.some((id) => typeof id !== "string" || !lesCase(id))) throw new Laermappefeil(400, "ukjent-case");
    ekstra = valg.caser as string[];
  }
  const lagret = lagretLaermappe();
  let laer: string;
  if (valg.forelder !== undefined) laer = velgLaermappe(valg.forelder);
  else if (lagret.valgt && ekteMappe(lagret.sti)) laer = lagret.sti;
  else if (lagret.valgt && lstat(lagret.sti)) {
    // Finnes, men er ikke en ekte mappe (en snarvei eller en fil): kontrollen under gir grunnen.
    laer = lagret.sti;
  } else if (lagret.valgt) {
    if (!valg.gjenopprett) throw new Laermappefeil(409, "mangler", lagret.sti);
    const forelder = path.dirname(lagret.sti);
    if (!ekte(forelder) || !fs.statSync(forelder).isDirectory()) throw new Laermappefeil(400, "forelder-mangler", forelder);
    laer = lagret.sti;
  } else {
    const leiv = standardLeivmappe();
    sjekkLaermappe(path.join(leiv, LAER));
    fs.mkdirSync(leiv, { recursive: true });
    laer = velgLaermappe(leiv);
  }

  sjekkLaermappe(laer);
  const laget = lagMappe(laer);
  if (laget !== "ok") throw new Laermappefeil(400, "snarvei");
  sjekkLaermappe(laer);

  const naa = new Date().toISOString();
  oppdaterKursvalgfil((f) => {
    const forrige = lagretLaermappe(f);
    if (forrige.valgt && sammeSti(forrige.sti, laer) && erObj(f.laermappe)) return;
    f.laermappe = { sti: laer, opprettet: naa, caser: {} };
  });
  skrivNy(path.join(laer, "LESMEG.md"), kurstekst("lesmegLaer"));

  const spor = lesKursvalg();
  const ider = [...new Set([...(spor ? caserForSpor(spor) : []), ...ekstra])].sort();
  const resultat: Laermapperesultat = { laermappe: laermappestatus(), laget: [], fantes: [], hoppet: [] };
  const kopiert: Record<string, Kopiertcase> = {};
  for (const id of ider) {
    const c = lesCase(id);
    if (!c) continue;
    const r = kopierCase(laer, id, c);
    resultat.hoppet.push(...r.hoppet);
    if (r.utfall === "laget") {
      resultat.laget.push(id);
      kopiert[id] = { versjon: c.versjon, kopiert: new Date().toISOString() };
    } else if (r.utfall === "fantes") resultat.fantes.push(id);
  }
  husKopiert(laer, kopiert);
  resultat.laermappe = laermappestatus();
  return resultat;
}

/** Lagrer versjonen av casene som ble kopiert, når Lær-mappen fortsatt er den samme. */
function husKopiert(laer: string, kopiert: Record<string, Kopiertcase>): void {
  if (!Object.keys(kopiert).length) return;
  oppdaterKursvalgfil((f) => {
    const l: unknown = f.laermappe;
    if (!erObj(l) || typeof l.sti !== "string" || !sammeSti(l.sti, laer)) return;
    l.caser = { ...(erObj(l.caser) ? l.caser : {}), ...kopiert };
  });
}

/* ---------- Kopiering ---------- */

const norskeManeder = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
/** «2026-11-30» → «30. november 2026». */
function norskDato(iso: string): string {
  const m = DATO.exec(iso);
  return m ? `${Number(m[3])}. ${norskeManeder[Number(m[2]) - 1]} ${m[1]}` : iso;
}

/** LESMEG.md i casemappen. Lages én gang og oppdateres aldri. */
export function lesmeg(c: Kurscase): string {
  const modul = lesKursmodul(c.modul)?.modul.korttittel ?? c.modul;
  const data = kurstekst(c.data === "oppdiktet" ? "lesmegOppdiktet" : c.data === "blandet" ? "lesmegBlandet" : "lesmegOffentlig");
  const kilder = (c.kilder ?? []).map((k) => kurstekst("lesmegKilde", { navn: k.navn, hentet: norskDato(k.hentet), lisens: k.lisens, url: k.url })).join("");
  return kurstekst("lesmegCase", { tittel: c.tittel, kort: c.kort, modul, data, kilder });
}

/**
 * Kopierer én case til Lær-mappen: casemappen med kilde/ (kopi av filer/), en tom resultat/ og LESMEG.md. En casemappe som
 * finnes, røres aldri. Filene skrives med `wx`, så ingenting skrives over, og ingenting åpnes gjennom en snarvei.
 * «hoppet»: navnet på casemappen er tatt av en snarvei eller en fil. «ugyldig»: et filnavn passet ikke reglene, og da
 * lages ingenting.
 */
function kopierCase(laer: string, id: string, c: Kurscase): { utfall: "laget" | "fantes" | "hoppet" | "ugyldig"; hoppet: Laermapperesultat["hoppet"] } {
  const hoppet: Laermapperesultat["hoppet"] = [];
  const rel = (abs: string) => path.relative(laer, abs).split(path.sep).join("/");
  if (!c.filer.every((f) => gyldigCasefilnavn(f.navn)) || !CASEMAPPE.test(c.mappe)) {
    console.warn(`Advarsel: casen «${id}» har et ugyldig fil- eller mappenavn og ble ikke kopiert.`);
    return { utfall: "ugyldig", hoppet };
  }
  sjekkLaermappe(laer);
  const mappe = path.join(laer, c.mappe);
  try {
    fs.mkdirSync(mappe);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    const i = lstat(mappe);
    if (i && i.isDirectory() && !i.isSymbolicLink()) return { utfall: "fantes", hoppet };
    hoppet.push({ sti: rel(mappe), grunn: !i || i.isSymbolicLink() ? "snarvei" : "ikke-mappe" });
    return { utfall: "hoppet", hoppet };
  }
  const kilde = path.join(mappe, "kilde");
  for (const undermappe of [kilde, path.join(mappe, "resultat")]) {
    const r = lagMappe(undermappe);
    if (r !== "ok") hoppet.push({ sti: rel(undermappe), grunn: r });
  }
  if (ekteMappe(kilde)) {
    for (const fil of c.filer) {
      const ledd = fil.navn.split("/");
      let underveis = kilde;
      let stopp = false;
      for (const l of ledd.slice(0, -1)) {
        underveis = path.join(underveis, l);
        const r = lagMappe(underveis);
        if (r !== "ok") {
          hoppet.push({ sti: rel(underveis), grunn: r });
          stopp = true;
          break;
        }
      }
      if (stopp) continue;
      const maal = path.join(kilde, ...ledd);
      // Innenfor casemappen, ikke sperret, og ingen snarveier på veien (trygSti følger dem del for del).
      let kontrollert: string;
      try {
        kontrollert = trygSti(mappe, path.join("kilde", ...ledd));
      } catch {
        hoppet.push({ sti: rel(maal), grunn: "snarvei" });
        continue;
      }
      if (!sammeSti(kontrollert, maal)) {
        hoppet.push({ sti: rel(maal), grunn: "snarvei" });
        continue;
      }
      const original = path.join(caserot(), id, "filer", ...ledd);
      const info = lstat(original);
      if (!info || !info.isFile() || info.size > MAKS_CASEFIL) {
        console.warn(`Advarsel: «${fil.navn}» i casen «${id}» er ikke en vanlig fil på høyst 512 kB og ble ikke kopiert.`);
        continue;
      }
      // readFileSync virker også fra app.asar. copyFileSync ville fulgt en snarvei på målet.
      if (!skrivNy(maal, fs.readFileSync(original))) hoppet.push({ sti: rel(maal), grunn: "finnes" });
    }
  }
  skrivNy(path.join(mappe, "LESMEG.md"), lesmeg(c));
  return { utfall: "laget", hoppet };
}

/** Stien til casemappen når Lær-mappen er valgt, ellers null. Sjekker ikke at den finnes. */
export function casemappe(id: string): string | null {
  const c = lesCase(id);
  const l = lagretLaermappe();
  return c && l.valgt ? path.join(l.sti, c.mappe) : null;
}

/* ---------- Status ---------- */

const originalhasher = new Map<string, { stempel: string; hash: string }>();
function originalhash(fil: string): string {
  const s = stempel(fil);
  const lagret = originalhasher.get(fil);
  if (lagret && lagret.stempel === s) return lagret.hash;
  const hash = crypto.createHash("sha256").update(fs.readFileSync(fil)).digest("hex");
  originalhasher.set(fil, { stempel: s, hash });
  return hash;
}

async function lesKopi(fil: string): Promise<Buffer> {
  const { O_RDONLY, O_NOFOLLOW } = fs.constants;
  const h = await fs.promises.open(fil, O_NOFOLLOW && process.platform !== "win32" ? O_RDONLY | O_NOFOLLOW : O_RDONLY);
  try {
    return await h.readFile();
  } finally {
    await h.close();
  }
}

/**
 * Statusen til en case og filene i kilde/. `ny-versjon` vinner over `endret`. Kopiene leses i høyst 2 sekunder: filene som
 * ikke ble lest innen da, får `endret: null`. En fil som mangler, har `finnes: false` og `endret: false`.
 */
export async function casestatus(id: string): Promise<{ status: Casestatus; filer: Casefilstatus[] }> {
  const c = lesCase(id);
  if (!c) throw new Laermappefeil(404, "ukjent-case");
  const filer: Casefilstatus[] = c.filer.map((f) => ({
    navn: f.navn,
    storrelse: lstat(path.join(caserot(), id, "filer", ...f.navn.split("/")))?.size ?? 0,
    finnes: false,
    endret: false,
  }));
  const l = lagretLaermappe();
  if (!l.valgt) return { status: "ingen-laermappe", filer };
  const mappe = path.join(l.sti, c.mappe);
  const faktisk = ekte(l.sti);
  if (!ekteMappe(l.sti) || !faktisk || !sammeSti(faktisk, l.sti) || !ekteMappe(mappe)) return { status: "mangler", filer };

  const frist = Date.now() + STATUS_FRIST_MS;
  const arbeid = c.filer.map(async (f, i) => {
    const s = filer[i]!;
    s.endret = null;
    const kopi = path.join(mappe, "kilde", ...f.navn.split("/"));
    let info: fs.Stats;
    try {
      info = await fs.promises.lstat(kopi);
    } catch {
      s.endret = false;
      return;
    }
    if (!info.isFile()) {
      s.endret = false;
      return;
    }
    s.finnes = true;
    if (info.size !== s.storrelse) {
      s.endret = true;
      return;
    }
    const original = originalhash(path.join(caserot(), id, "filer", ...f.navn.split("/")));
    const innhold = await lesKopi(kopi);
    if (Date.now() > frist) return;
    s.endret = crypto.createHash("sha256").update(innhold).digest("hex") !== original;
  });
  let tidsavbrudd: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled(arbeid),
    new Promise<void>((r) => {
      tidsavbrudd = setTimeout(r, STATUS_FRIST_MS);
    }),
  ]);
  clearTimeout(tidsavbrudd);
  // Det som ikke ble ferdig, er ukjent. Svaret er en kopi, så arbeid som fortsetter, endrer det ikke.
  const svar = filer.map((f) => ({ ...f }));
  const kopiert = l.caser[id]?.versjon;
  const status: Casestatus =
    kopiert !== undefined && c.versjon > kopiert ? "ny-versjon" : svar.some((f) => !f.finnes || f.endret === true) ? "endret" : "klar";
  return { status, filer: svar };
}

/* ---------- Tilbakestill ---------- */

/**
 * Lær/Arkiv, laget når den mangler. Er navnet tatt av en snarvei eller en fil, brukes «Arkiv 2», «Arkiv 3» …: en casemappe
 * flyttes aldri inn i en snarvei, og ingenting fjernes for å få plass.
 */
function finnArkiv(laer: string): string {
  for (let n = 1; n < 100; n++) {
    const mappe = path.join(laer, n === 1 ? ARKIV : `${ARKIV} ${n}`);
    if (lagMappe(mappe) === "ok" && ekteMappe(mappe)) return mappe;
  }
  throw new Laermappefeil(409, "opptatt");
}

/**
 * Flytter casemappen til Lær/Arkiv/<mappe> <dato> kl <tid> og legger inn originalene på nytt. Sletter aldri.
 * `arbeider(mappe)` er true når en tur går med arbeidsmappe i casemappen (da 409). Kaster `Laermappefeil`.
 */
export function tilbakestillCase(id: string, arbeider: (mappe: string) => boolean): { status: Casestatus; arkiv: string } {
  const c = lesCase(id);
  if (!c) throw new Laermappefeil(404, "ukjent-case");
  const l = laermappeSomFinnes();
  const laer = l.sti;
  const mappe = path.join(laer, c.mappe);
  let arkiv = "";
  if (lstat(mappe)) {
    if (arbeider(mappe)) throw new Laermappefeil(409, "arbeider");
    const arkivmappe = finnArkiv(laer);
    const d = new Date();
    const to = (n: number) => String(n).padStart(2, "0");
    // Ingen kolon i navnet (Windows).
    const grunnavn = `${c.mappe} ${d.getFullYear()}-${to(d.getMonth() + 1)}-${to(d.getDate())} kl ${to(d.getHours())}.${to(d.getMinutes())}`;
    for (let n = 1; ; n++) {
      if (n > 999) throw new Laermappefeil(409, "opptatt");
      const kandidat = path.join(arkivmappe, n === 1 ? grunnavn : `${grunnavn} (${n})`);
      if (lstat(kandidat)) continue;
      sjekkLaermappe(laer);
      try {
        // Én operasjon. Er en fil åpen (Windows), feiler den, og ingenting er endret.
        fs.renameSync(mappe, kandidat);
        arkiv = kandidat;
        break;
      } catch (e) {
        const kode = (e as NodeJS.ErrnoException).code;
        if (kode === "EPERM" || kode === "EBUSY" || kode === "EACCES") throw new Laermappefeil(409, "opptatt");
        if ((kode === "EEXIST" || kode === "ENOTEMPTY") && n < 50) continue;
        if (kode === "ENOENT") break;
        throw e;
      }
    }
  }
  const r = kopierCase(laer, id, c);
  if (r.utfall === "laget") husKopiert(laer, { [id]: { versjon: c.versjon, kopiert: new Date().toISOString() } });
  return { status: r.utfall === "laget" && r.hoppet.length === 0 ? "klar" : "endret", arkiv };
}

/* ---------- Åpne mappen ---------- */

/**
 * Åpner en mappe Leiv har kontrollert. I skrivebordsappen brukes broen fra filvisning («apne-fil» med «vis-i-mappe» på
 * LESMEG.md i mappen, som viser mappen i Finder eller Utforsker). Broen godtar bare vanlige filer. Svarer den ikke, eller
 * mangler LESMEG.md, åpner serveren mappen selv med `apneMappe` (open, explorer.exe eller xdg-open).
 */
async function apneMedSystemet(mappe: string): Promise<boolean> {
  if (iSkrivebordsapp()) {
    const lesmegfil = path.join(mappe, "LESMEG.md");
    if (lstat(lesmegfil)?.isFile()) {
      const svar = await sporApp((id) => ({ type: "apne-fil", id, sti: lesmegfil, handling: "vis-i-mappe" }), "apne-fil-svar", BRO_FRIST_MS);
      if (svar?.ok) return true;
    }
  }
  return apneMappe(mappe);
}

/**
 * «Åpne mappen»: casemappen, eller Lær-mappen når `id` er null. Stien regnes ut fra id-en og den lagrede Lær-mappen,
 * aldri fra klienten, og kontrollene av Lær-mappen gjøres først. Kaster `Laermappefeil`.
 */
export async function apneCasemappe(id: string | null): Promise<void> {
  const c = id === null ? undefined : lesCase(id);
  if (id !== null && !c) throw new Laermappefeil(404, "ukjent-case");
  const l = lagretLaermappe();
  if (!l.valgt) throw new Laermappefeil(409, "ingen-laermappe");
  sjekkLaermappe(l.sti);
  let mappe = l.sti;
  if (c) {
    mappe = path.join(l.sti, c.mappe);
    if (!ekteMappe(l.sti) || !ekteMappe(mappe)) throw new Laermappefeil(409, "casemappe-mangler");
  } else if (!ekteMappe(mappe)) throw new Laermappefeil(409, "mangler", l.sti);
  if (!(await apneMedSystemet(mappe))) throw new Laermappefeil(500, "apne");
}

/* ---------- Fremdriften ---------- */

/** ~/.leiv/kurscaser.json. Nøkkelen er case-id-en, og delene står under `deler` med nøklene «1» til «4». */
export function lesCasefremdrift(): Casefremdrift {
  const f = lesJson<unknown>(stier.kurscaser, {});
  return erObj(f) ? (Object.fromEntries(Object.entries(f).filter(([, v]) => erObj(v))) as Casefremdrift) : {};
}

/** Det `merkCaseProvd` trenger fra økten. `kurscase` er med i `Okt` fra del 2 (src/okter.ts). */
export type Caseokt = Pick<Okt, "id" | "meldinger" | "feil"> & { kurscase?: Oktkurscase };

/** En melding brukeren skrev selv (ikke verktøyresultater): minst én tekstblokk, og bare tekst og kontekst. */
const erBrukertekst = (m: Okt["meldinger"][number]) =>
  m.rolle === "bruker" && m.blokker.some((b) => b.type === "tekst") && m.blokker.every((b) => b.type === "tekst" || b.type === "kontekst");

/**
 * Antall brukermeldinger som har fått et ferdig svar: tekst fra agenten før neste brukermelding, ikke stoppet. En melding
 * som bare ga en feil eller ble stoppet, teller ikke, så «forbedret» krever to svar som faktisk ble ferdige.
 */
function besvarteBrukermeldinger(meldinger: Okt["meldinger"]): number {
  let antall = 0;
  let venter = false;
  for (const m of meldinger) {
    if (erBrukertekst(m)) venter = true;
    else if (venter && m.rolle === "assistent" && !m.avbrutt && m.blokker.some((b) => b.type === "tekst" && b.tekst.trim())) {
      antall++;
      venter = false;
    }
  }
  return antall;
}

/**
 * Merker casen «Prøvd» (første ferdige svar) og «Prøvd og forbedret» (et ferdig svar på en senere brukermelding) i
 * samtalen. Kalles i POST /api/okter/:id/melding rett etter en tur som ikke kastet og ikke ble stoppet.
 */
export function merkCaseProvd(okt: Caseokt): void {
  const kc = okt.kurscase;
  if (!kc || !gyldigCaseId(kc.id) || okt.feil) return;
  const antall = besvarteBrukermeldinger(okt.meldinger);
  if (antall < 1) return;
  const naa = new Date().toISOString();
  const f = lesCasefremdrift();
  const post: Casefremdriftpost = (f[kc.id] ??= {});
  let merke: { provd?: string; forbedret?: string; samtale?: string } = post;
  if (kc.del !== undefined) {
    const deler = (post.deler = erObj(post.deler) ? post.deler : {});
    merke = deler[String(kc.del)] ??= { provd: naa, samtale: okt.id };
  }
  merke.provd ??= naa;
  if (antall >= 2) merke.forbedret ??= naa;
  merke.samtale = okt.id;
  skrivJson(stier.kurscaser, f);
}

/* ---------- Samtaler i casen og Lær-mappen i @-søket ---------- */

/** «Case · {tittel}» eller «Case · {tittel} · Del {n}». */
export function samtaletittel(id: string, del?: number): string | undefined {
  const c = lesCase(id);
  if (!c) return undefined;
  return del !== undefined ? kurstekst("samtaletittelDel", { tittel: c.tittel, n: del }) : kurstekst("samtaletittel", { tittel: c.tittel });
}

/**
 * Det POST /api/okter trenger for en case-samtale: kontrollert `kurscase`, arbeidsmappen (den oppgitte når den finnes,
 * ellers casemappen), tilgangen «Spør først» (alltid) og tittelen. Kaster `Laermappefeil` (400 ukjent-case eller ukjent-del,
 * 409 casemappe-mangler).
 */
export function forberedCaseokt(
  kc: unknown,
  arbeidsmappe: unknown,
): { kurscase: Oktkurscase; arbeidsmappe: string; tilgang: "spor-forst"; tittel: string } {
  const id = erObj(kc) ? kc.id : undefined;
  const c = gyldigCaseId(id) ? lesCase(id) : undefined;
  if (!c || !gyldigCaseId(id)) throw new Laermappefeil(400, "ukjent-case");
  const del = (kc as Obj).del;
  if (c.deler) {
    if (typeof del !== "number" || !Number.isInteger(del) || del < 1 || del > c.deler.length) throw new Laermappefeil(400, "ukjent-del");
  } else if (del !== undefined) throw new Laermappefeil(400, "ukjent-del");
  let mappe: string;
  if (typeof arbeidsmappe === "string" && arbeidsmappe && fs.existsSync(arbeidsmappe)) {
    // Grensesnittet sender casemappen fra forsiden som arbeidsmappe. Ligger mappen i Lær, gjøres de samme kontrollene som
    // når serveren velger den: Lær kan være byttet ut med en snarvei etter at forsiden ble åpnet.
    const l = lagretLaermappe();
    if (l.valgt && erInnenfor(path.resolve(arbeidsmappe), l.sti)) {
      sjekkLaermappe(l.sti);
      const m = casemappe(id);
      if (!ekteMappe(l.sti) || (m && sammeSti(path.resolve(arbeidsmappe), m) && !ekteMappe(m))) throw new Laermappefeil(409, "casemappe-mangler");
    }
    mappe = arbeidsmappe;
  } else {
    const m = casemappe(id);
    if (!m || !ekteMappe(m)) throw new Laermappefeil(409, "casemappe-mangler");
    // Agenten skriver i casemappen: kontrollene av Lær-mappen gjøres her også. Før ble en Lær-mappe som var byttet ut med en
    // snarvei etter valget, godtatt som arbeidsmappe (del 2-kontrollen).
    const l = lagretLaermappe();
    if (l.valgt) sjekkLaermappe(l.sti);
    mappe = m;
  }
  const kurscase: Oktkurscase = typeof del === "number" ? { id, del } : { id };
  return { kurscase, arbeidsmappe: mappe, tilgang: "spor-forst", tittel: samtaletittel(id, kurscase.del)! };
}

/**
 * Mappene `listFiler` skal hoppe over for arbeidsmappen: Lær-mappen når den ligger inne i arbeidsmappen (for eksempel
 * ~/Leiv), ikke når arbeidsmappen er Lær-mappen eller en casemappe.
 */
export function laermappeUtelat(arbeidsmappe: string): string[] {
  const l = lagretLaermappe();
  if (!l.valgt || !ekteMappe(l.sti)) return [];
  const rot = ekte(arbeidsmappe);
  if (!rot || sammeSti(rot, l.sti) || !erInnenfor(l.sti, rot)) return [];
  return [l.sti];
}

/** true når `sti` er `mappe` eller ligger inne i den, med ekte stier (til `arbeider` i tilbakestillingen). */
export function liggerI(sti: string, mappe: string): boolean {
  return erInnenfor(ekte(sti) ?? sti, ekte(mappe) ?? mappe);
}
