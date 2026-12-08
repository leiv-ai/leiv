/**
 * Gjenkjenning av sannsynlige personopplysninger i tekst, før innhold fra filer sendes til en skymodell.
 * Alt skjer lokalt, med regulære uttrykk og kontrollsiffer, uten nett og uten modell.
 *
 * Det som teller som funn:
 * - **Fødselsnummer og D-nummer med gyldige kontrollsiffer.** Elleve siffer (også «010190 12345» og «010190-12345»), en
 *   gyldig dato (dagen pluss 40 for D-nummer, måneden pluss 40 for H-nummer) og to kontrollsiffer etter mod 11. En
 *   tilfeldig tallrekke på elleve siffer består omtrent én av tusen ganger (målt: 1,1 per 1000).
 * - **Elleve enkeltsiffer med mellomrom eller linjeskift mellom** (skjemaer med én rute per siffer, tabeller med ett siffer
 *   per celle), når nummeret er gyldig (`ENKELTSIFFER`).
 * - **Elleve siffer rett etter et navn på nummeret** («Fødselsnummer: …», «f.nr.», «personnr.», «D-nummer»). Da regnes
 *   nummeret med selv om kontrollsifrene ikke stemmer, for eksempel i oppdiktede eksempler eller ved en skrivefeil.
 * - **Ti siffer rett etter et navn på nummeret**, når de med en null foran er et gyldig fødselsnummer eller D-nummer
 *   (regneark som har lagret nummeret som tall).
 *
 * For å unngå falske alarmer i datafiler med mange lange tall (kontonumre, saksnumre, id-er) kreves det at minst hvert
 * fjerde tall på elleve siffer er gyldig, når ingen av dem står etter et navn på nummeret. En ekte liste med fødselsnummer
 * består nesten alltid helt.
 *
 * **Kontonumre** regnes ikke når de står rett etter «konto», «kontonr.», «kontonummer» eller «bankkonto» (`KONTO`). Det
 * andre kontrollsifferet i et kontonummer regnes med de samme vektene som det andre i et fødselsnummer, så et gyldig
 * kontonummer med en bank som ser ut som en dato (1503, 2801 …), består hele kontrollen omtrent 1 av 11 ganger (kontrollen
 * av B4, F2). Kontonumre med punktum («1503.10.00065») ligner ikke på et fødselsnummer.
 *
 * Helseord (diagnose, legeerklæring, sykmelding …) gir aldri funn alene: de er for vanlige i fagtekster. Står de i samme
 * tekst som et fødselsnummer, nevnes de i kortet («fødselsnummer og helseopplysninger»).
 *
 * Navn, adresser, telefonnumre og helseopplysninger uten fødselsnummer gjenkjennes ikke.
 */

export interface Personfunn {
  /** Antall fødselsnummer (og H-nummer), også dem som står etter et navn på nummeret. */
  fodselsnummer: number;
  /** Antall D-nummer. */
  dnummer: number;
  /** Teksten har også ord som tyder på helseopplysninger. */
  helse: boolean;
}

const V1 = [3, 7, 6, 1, 8, 9, 4, 5, 2];
const V2 = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Kontrollsifferet for sifrene med vektene, eller null når det ville blitt 10 (ugyldig). */
function kontrollsiffer(siffer: number[], vekter: number[]): number | null {
  let sum = 0;
  for (let i = 0; i < vekter.length; i++) sum += siffer[i]! * vekter[i]!;
  const k = 11 - (sum % 11);
  if (k === 11) return 0;
  return k === 10 ? null : k;
}

/**
 * Typen nummer når de elleve sifrene er et gyldig fødselsnummer, D-nummer eller H-nummer (gyldig dato og begge
 * kontrollsifrene), ellers null. Mellomrom, punktum og bindestrek mellom sifrene ignoreres.
 */
export function gyldigPersonnummer(tekst: string): "fodselsnummer" | "dnummer" | null {
  const s = tekst.replace(/[\s.\u00A0-]/g, "");
  if (!/^\d{11}$/.test(s)) return null;
  const d = [...s].map(Number);
  let dag = d[0]! * 10 + d[1]!;
  let maned = d[2]! * 10 + d[3]!;
  const dnummer = dag > 40;
  if (dnummer) dag -= 40;
  // H-nummer (hjelpenummer i helsetjenesten) har måneden pluss 40.
  if (maned > 40) maned -= 40;
  if (dag < 1 || dag > 31 || maned < 1 || maned > 12) return null;
  const k1 = kontrollsiffer(d, V1);
  if (k1 === null || k1 !== d[9]) return null;
  const k2 = kontrollsiffer(d, V2);
  if (k2 === null || k2 !== d[10]) return null;
  return dnummer ? "dnummer" : "fodselsnummer";
}

/**
 * Elleve siffer som står for seg selv: ikke en del av et lengre tall, et ord eller et desimaltall med punktum. Også med
 * mellomrom eller bindestrek etter de seks første sifrene («010190 12345», «010190-12345»).
 *
 * Komma, semikolon, tabulator, anførselstegn og understrek skiller felt i CSV, JSON og filnavn («1,01019012345,42»,
 * «"01019012345"», «vedtak_01019012345.pdf»), så de avgrenser nummeret. Et desimaltall med komma og nøyaktig elleve siffer
 * på den ene siden regnes da også som kandidat. Det består kontrollen omtrent én av tusen ganger, og i en fil med mange
 * slike tall stopper regelen om minst hvert fjerde gyldige tall (se toppen av fila) alarmen.
 */
const KANDIDAT = /(?<![\p{L}\p{N}]|\d[.-])(\d{6}[ \u00A0-]?\d{5})(?![\p{L}\p{N}]|[.-]\d)/gu;

/**
 * Elleve enkeltsiffer med mellomrom, tabulator eller linjeskift mellom hvert siffer: skjemaer med én rute per siffer
 * («1   5   0   3 …» fra en PDF lest med `pdftotext -layout`) og tabeller med ett siffer per celle (en tabell i Word gir
 * ett siffer per linje). Mellom sifrene står enten 1–4 mellomrom eller tabulatorer, eller ett linjeskift (med mellomrom
 * rundt). Bare nøyaktig elleve siffer på rad regnes: ikke når et tall eller en bokstav står like før eller etter. Regnes
 * bare med når nummeret er gyldig (gyldig dato og begge kontrollsifrene), og telles med i regelen om hvert fjerde tall.
 */
const ENKELTSIFFER = [
  /(?<![\p{L}\p{N}]|\p{N}[ \t\u00A0]{1,4})(\d(?:[ \t\u00A0]{1,4}\d){10})(?![\p{L}\p{N}]|[ \t\u00A0]{1,4}\p{N}|[.,]\p{N})/gu,
  /(?<![\p{L}\p{N}]|\p{N}[ \t\u00A0]*\r?\n[ \t\u00A0]*)(\d(?:[ \t\u00A0]*\r?\n[ \t\u00A0]*\d){10})(?![\p{L}\p{N}]|[ \t\u00A0]*\r?\n[ \t\u00A0]*\p{N}|[.,]\p{N})/gu,
];

/** Rask utvei for `ENKELTSIFFER`: ingen elleve enkeltsiffer med mellomrom eller linjeskift mellom. */
const ENKELTSIFFER_RASK = /\d(?:[ \t\u00A0]{1,4}\d|[ \t\u00A0]*\r?\n[ \t\u00A0]*\d){10}/;

/** Et navn på nummeret rett foran sifrene («Fødselsnummer: 01019012345», «f.nr. 010190 12345», «D-nr 41019012345»). */
const MERKET =
  /(?<![\p{L}])(fødselsnummer|fødselsnr|f\.\s?nr|fnr|personnummer|personnr|person-nr|d-nummer|d-nr|dnr)\.?\s*[:=]?\s*(\d{6}[ \u00A0-]?\d{5})(?![\p{N}])/giu;

/**
 * Ti siffer rett etter et navn på nummeret («Personnummer: 1018510002»). Regneark lagrer ofte fødselsnummeret som tall, og
 * da forsvinner nullen foran for alle som er født 1.–9. i måneden. Teller bare når nummeret med nullen foran er gyldig.
 */
const MERKET_TI = /(?<![\p{L}])(?:fødselsnummer|fødselsnr|f\.\s?nr|fnr|personnummer|personnr|person-nr|d-nummer|d-nr|dnr)\.?\s*[:=]?\s*(\d{10})(?![\p{N}])/giu;

/** Et kontonummer rett etter «konto», «kontonr.», «kontonummer», «konto nr.» eller «bankkonto». Regnes ikke (se toppen av fila). */
const KONTO = /(?<![\p{L}])(?:bank)?konto(?:nummer(?:et)?|nr)?\.?(?:\s*nr\.?)?\s*[:=]?\s*(\d{6}[ \u00A0-]?\d{5})(?![\p{N}])/giu;

/** Ord som tyder på helseopplysninger. Brukes bare sammen med et fødselsnummer (se toppen av fila). */
const HELSEORD =
  /(?<![\p{L}])(diagnose\p{L}*|legeerklæring\p{L}*|sykmelding\p{L}*|sykemelding\p{L}*|epikrise\p{L}*|journalnotat\p{L}*|helseopplysning\p{L}*|pasientjournal\p{L}*|helsetilstand\p{L}*)/iu;

/**
 * Ord som tyder på helseopplysninger om brukeren selv («Har diabetes», «Er sykmeldt»). Brukes av minnet (src/minne.ts):
 * slike minner lagres bare når brukeren har sagt ja. Bredere enn `HELSEORD`, som bare brukes sammen med et fødselsnummer.
 */
const HELSEORD_BREDE =
  /(?<![\p{L}])(syk|syke|sykdom\p{L}*|sykmeld\p{L}*|sykemeld\p{L}*|sykehus\p{L}*|diagnos\p{L}*|medisin\p{L}*|kreft\p{L}*|diabet\p{L}*|depresj\p{L}*|deprimert|angst\p{L}*|adhd|autis\p{L}*|asperger\p{L}*|dysleksi\p{L}*|epilep\p{L}*|migrene\p{L}*|allergi\p{L}*|allergisk|astma\p{L}*|gravid\p{L}*|psykisk\p{L}*|psykiatr\p{L}*|psykolog\p{L}*|terapi\p{L}*|terapeut\p{L}*|uføre\p{L}*|ufør|rusavhengig\p{L}*|hiv|kronisk\p{L}*|funksjonsnedsett\p{L}*|blind|døv|tunghør\p{L}*|rullestol\p{L}*|utbrent|utbrenthet|helseplag\p{L}*|smerte\p{L}*)(?![\p{L}])/iu;

/** true når teksten ser ut til å handle om helse (se `HELSEORD` og `HELSEORD_BREDE`). */
export function harHelseord(tekst: string): boolean {
  return HELSEORD.test(tekst) || HELSEORD_BREDE.test(tekst);
}

/** Høyst så mange tegn leses. Resten av en svært stor tekst sjekkes ikke (filverktøyene sender uansett mindre enn dette). */
export const MAKS_TEGN = 20_000_000;

/** Tegnene escape-sekvensene i JSON står for («\n» er et linjeskift). */
const JSON_TEGN: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

/**
 * En kopi av teksten der escape-sekvensene fra JSON er byttet ut med tegnene de står for: «\n», «\r», «\t», «\b» og «\f»
 * med linjeskift, tabulator og de andre kontrolltegnene, og «\uXXXX» med tegnet (u00f8 blir «ø»). Bare til søket: et
 * nummer skal finnes på samme måte i JSON som i ren tekst («Søker:\n01019012345», «Ola\t01019012345»). Ikke med mellomrom:
 * da ville seks siffer på slutten av én linje eller kolonne og fem i starten av den neste se ut som ett nummer i JSON,
 * men ikke i ren tekst.
 */
function utenJsonEscape(t: string): string {
  return t.replace(/\\(?:([nrtbf])|u([0-9a-fA-F]{4}))/g, (_, kort: string | undefined, kode: string | undefined) =>
    kort ? JSON_TEGN[kort]! : String.fromCharCode(parseInt(kode!, 16)),
  );
}

/** Funn i teksten, eller null når den ikke ser ut til å inneholde fødselsnummer eller D-nummer. */
export function finnPersonopplysninger(tekst: string): Personfunn | null {
  if (!tekst) return null;
  let t = tekst.length > MAKS_TEGN ? tekst.slice(0, MAKS_TEGN) : tekst;
  // Tekst i JSON (koblinger som svarer med JSON, .json-filer): linjeskift og tabulator står som «\n», «\r» og «\t», og
  // andre tegn kan stå som «ø». Uten dette ville bokstaven i «\n» stått rett foran nummeret (se `utenJsonEscape`).
  if (t.includes("\\")) t = utenJsonEscape(t);
  // NUL-tegn mellom sifrene (tekst i UTF-16 lest som enkeltbyte) skal ikke skjule et nummer.
  if (t.includes("\u0000")) t = t.replaceAll("\u0000", "");
  // Rask utvei: uten ti eller elleve siffer på rad (eventuelt med ett mellomrom eller en bindestrek) er det ingenting å se etter.
  if (!/\d{6}[ \u00A0-]?\d{4}/.test(t) && !ENKELTSIFFER_RASK.test(t)) return null;

  let fodselsnummer = 0;
  let dnummer = 0;
  const merkede = new Set<number>();
  for (const m of t.matchAll(MERKET)) {
    const navn = m[1]!.toLowerCase();
    const sifre = m[2]!;
    const start = (m.index ?? 0) + m[0].length - sifre.length;
    merkede.add(start);
    const type = gyldigPersonnummer(sifre) ?? (/^d/.test(navn) ? "dnummer" : "fodselsnummer");
    if (type === "dnummer") dnummer++;
    else fodselsnummer++;
  }

  for (const m of t.matchAll(MERKET_TI)) {
    const type = gyldigPersonnummer(`0${m[1]!}`);
    if (type === "dnummer") dnummer++;
    else if (type) fodselsnummer++;
  }

  // Kontonumre etter «konto …» teller verken som kandidater eller funn.
  for (const m of t.matchAll(KONTO)) merkede.add((m.index ?? 0) + m[0].length - m[1]!.length);

  let kandidater = 0;
  let gyldige = 0;
  let gyldigeF = 0;
  let gyldigeD = 0;
  for (const m of t.matchAll(KANDIDAT)) {
    if (merkede.has(m.index ?? -1)) continue;
    kandidater++;
    const type = gyldigPersonnummer(m[1]!);
    if (!type) continue;
    gyldige++;
    if (type === "dnummer") gyldigeD++;
    else gyldigeF++;
  }
  // Ett siffer per rute eller celle (se `ENKELTSIFFER`).
  if (ENKELTSIFFER_RASK.test(t)) {
    for (const monster of ENKELTSIFFER) {
      for (const m of t.matchAll(monster)) {
        kandidater++;
        const type = gyldigPersonnummer(m[1]!);
        if (!type) continue;
        gyldige++;
        if (type === "dnummer") gyldigeD++;
        else gyldigeF++;
      }
    }
  }
  // Mange lange tall der bare noen få tilfeldigvis består kontrollen: trolig kontonumre eller id-er, ikke fødselsnummer.
  if (gyldige > 0 && gyldige * 4 >= kandidater) {
    fodselsnummer += gyldigeF;
    dnummer += gyldigeD;
  }
  if (!fodselsnummer && !dnummer) return null;
  return { fodselsnummer, dnummer, helse: HELSEORD.test(t) };
}

/**
 * Personopplysninger i en liste med navn, én per linje (filnavnene i en mappe). Hver linje sjekkes for seg, så regelen
 * om hvert fjerde tall ikke gjelder for alle navnene samlet: et navn med fødselsnummer blir ikke borte blant andre navn
 * med lange tall (kontoutskrifter og fakturaer med tall på elleve siffer i navnet). Helseord i et av navnene nevnes også.
 */
export function finnINavneliste(tekst: string): Personfunn | null {
  if (!tekst) return null;
  const linjer = slaSammen(tekst.split("\n").map(finnPersonopplysninger));
  if (!linjer) return finnPersonopplysninger(tekst);
  return { ...linjer, helse: linjer.helse || HELSEORD.test(tekst.length > MAKS_TEGN ? tekst.slice(0, MAKS_TEGN) : tekst) };
}

/** «fødselsnummer», «D-nummer», «fødselsnummer og D-nummer», med «og helseopplysninger» når helseord står i samme tekst. */
export function beskrivFunn(f: Personfunn): string {
  const nummer = [f.fodselsnummer ? "fødselsnummer" : "", f.dnummer ? "D-nummer" : ""].filter(Boolean);
  const deler = [...nummer, ...(f.helse ? ["helseopplysninger"] : [])];
  if (deler.length <= 1) return deler[0] ?? "personopplysninger";
  return `${deler.slice(0, -1).join(", ")} og ${deler.at(-1)}`;
}

/** Slår sammen funn fra flere tekster (for eksempel flere filer i ett søk). */
export function slaSammen(funn: (Personfunn | null)[]): Personfunn | null {
  const alle = funn.filter((f): f is Personfunn => f !== null);
  if (!alle.length) return null;
  return {
    fodselsnummer: alle.reduce((n, f) => n + f.fodselsnummer, 0),
    dnummer: alle.reduce((n, f) => n + f.dnummer, 0),
    helse: alle.some((f) => f.helse),
  };
}

/**
 * Navnene på vedleggene i en melding slik de kan stå i tekst til en modell: et navn som ser ut til å inneholde
 * fødselsnummer eller D-nummer, står som «vedlegg 2 av 3», som i vedleggsblokken når vedlegget holdes tilbake
 * (src/kontekst.ts). Brukes i samtalereferatet og når en lang samtale kortes ned (src/agent/modellbytte.ts), for de kan gå
 * til en annen skymodell enn den brukeren tok stilling til. `vis` gir navnet for et vedlegg uten nummer (stien eller
 * filnavnet). Like stier regnes én gang, som i vedleggsblokken.
 */
export function vedleggsnavnForModell<T extends { sti: string }>(vedlegg: T[], vis: (v: T) => string): string[] {
  const unike = [...new Map(vedlegg.map((v) => [v.sti, v])).values()];
  return unike.map((v, i) => (finnPersonopplysninger(v.sti) ? `vedlegg ${i + 1} av ${unike.length}` : vis(v)));
}
