/**
 * `lag_figur` og `les_tabell` på serveren. Felles for Leivs løkke,
 * den interne ruta for MCP (Claude Code og Codex) og panelets «Lagre figur».
 *
 * Inndata kontrolleres her. Tabellen leses og figuren tegnes i barnet (jobb.ts). Godkjenningen spørres av Leivs server
 * for alle agenter, og filene skrives atomisk i arbeidsmappen: i mappen agenten velger (`mappe`), ellers i figurer/ eller
 * resultat/figurer/. Mappen kontrolleres som i de andre filverktøyene (se `valgtMappe`).
 *
 * Denne modulen importerer aldri Vega, papaparse eller SheetJS.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SperretStiFeil, autokjoringsstier, erAutokjoringssti, sperretGrunn, trygSti, vanligFilnavn } from "../agent/verktoy.js";
import { Filtilgangsfeil, apneTrygt, relativFraModell, tolkSti } from "../filvisning/tilgang.js";
import type { EnkelFigur, Figurtype, Kolonnesammendrag, Sammendragstype, Tabellsammendrag } from "../filvisning/typer.js";
import { figurjobb } from "./jobb.js";
import { FIGURGRENSER, FIGURTEKST, Figurfeil, TYPENAVN, tallTekst } from "./spes.js";
import { sjekkSvg } from "./svg.js";

export const LAGFIGUR_TEKST = {
  f16: "navn må være et filnavn uten mappe, for eksempel «bnp».",
  f17: (felt: string, n: number) => `${felt} er for lang (høyst ${n} tegn).`,
  f18: (sti: string) => `Filen «${sti}» er ikke en tabell. Bruk en CSV-, TSV- eller Excel-fil (csv, tsv, xlsx, xlsm, xls eller ods).`,
  f19: "Tabellen er for stor (over 25 MB).",
  f24: (navn: string) => `Fant ikke et ledig filnavn for ${navn}. Velg et annet navn.`,
  manglerTittel: "Oppgi tittelen over figuren (tittel).",
  manglerBeskrivelse: "Oppgi én til to setninger om hva figuren viser (beskrivelse).",
  manglerSti: "Oppgi stien til filen (sti).",
  verdier: "data.verdier må være en liste med rader. Hver rad er et objekt med høyst 100 kolonner, og verdiene er tekst (høyst 1 000 tegn), tall, true, false eller null.",
  godkjenning: (fil: string) => `Lagre figuren «${fil}»`,
  mappe: "mappe må være en mappe i arbeidsmappen, for eksempel «panel» eller «rapport/figurer».",
  mappeErFil: (mappe: string) => `«${mappe}» er en fil, ikke en mappe. Velg en mappe i arbeidsmappen, eller utelat mappe.`,
  mappeTegn:
    "mappe kan ikke ha linjeskift, styretegn eller usynlige tegn. Unntaket er tegn som binder sammen bokstaver eller emoji inne i et navn. Skriv mappenavnet med vanlige tegn, for eksempel «panel».",
  mappeForLang: "Et av mappenavnene i mappe er for langt. Bruk kortere navn, for eksempel «panel».",
  mappeSperret: (mappe: string) =>
    `Leiv lagrer ikke figurer i «${mappe}». Det er en skjult mappe eller en mappe for programmer og innstillinger, og filer der kan bestemme hva maskinen kjører senere. Velg en vanlig mappe i arbeidsmappen, eller utelat mappe.`,
  vis: "Vis den i svaret med denne linjen:",
  bruk: (fil: string) => `Bruk ${fil} i PowerPoint og Word, med beskrivelsen som tekstalternativ.`,
  radene: (n: number) => (n === 1 ? "Den første raden:" : `De første ${tallTekst(n)} radene:`),
} as const;

export const TABELLENDELSER = new Set(["csv", "tsv", "xlsx", "xlsm", "xls", "ods"]);
/**
 * `les_tabell`, `lag_figur` og panelet leser også tekst med tabulator (txt), som «Unicode-tekst» fra Excel (UTF-16 med BOM).
 * Uten tabulator er en txt-fil ikke en tabell (F18 fra tabell.ts).
 */
const LES_TABELL_ENDELSER = new Set([...TABELLENDELSER, "txt"]);
const MAKS_TABELL = 25 * 1024 * 1024;
/** Det lengste navnet en mappe kan ha på de vanlige filsystemene (byte i UTF-8). */
const MAKS_MAPPENAVN = 255;
const FIGURTYPER: Figurtype[] = ["linje", "stolpe", "liggende_stolpe", "punkt", "areal", "kake", "histogram"];
const SAMMENDRAG: Sammendragstype[] = ["sum", "snitt", "median", "antall", "min", "maks"];
const FORMATER = ["skjerm", "lysbilde", "dokument"] as const;

const tekst = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const erObjekt = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const endelse = (navn: string) => (/\.([a-z0-9]+)$/i.exec(navn)?.[1] ?? "").toLowerCase();

/* ---------- Kontroll av inndata ---------- */

/** Filnavnet uten endelse: mellomrom blir «-», bare bokstaver, sifre, - og _, høyst 60 tegn. Kaster F16 og F17. */
export function rensNavn(inn: unknown): string {
  let navn = typeof inn === "string" ? inn.trim().normalize("NFC") : "";
  navn = navn.replace(/\.(vl\.json|png|svg|json)$/i, "").replace(/\s+/g, "-");
  if (!navn || !/^[\p{L}\p{N}_-]+$/u.test(navn) || /^[-_]+$/.test(navn)) throw new Figurfeil(LAGFIGUR_TEKST.f16);
  if (navn.length > 60) throw new Figurfeil(LAGFIGUR_TEKST.f17("navn", 60));
  return navn;
}

export interface Figurinndata {
  navn: string;
  tittel: string;
  undertittel?: string;
  beskrivelse: string;
  fil?: { sti: string; ark?: string };
  verdier?: Record<string, unknown>[];
  enkel?: EnkelFigur;
  spesifikasjon?: Record<string, unknown>;
  format: (typeof FORMATER)[number];
  svg: boolean;
}

/** Kontrollerer inndata til `lag_figur`. Kaster `Figurfeil` med teksten agenten skal få. */
export function kontrollerInndata(input: Record<string, unknown>): Figurinndata {
  const navn = rensNavn(input.navn);
  const tittel = (tekst(input.tittel) ?? "").trim();
  if (!tittel) throw new Figurfeil(LAGFIGUR_TEKST.manglerTittel);
  if (tittel.length > 120) throw new Figurfeil(LAGFIGUR_TEKST.f17("tittel", 120));
  const undertittel = tekst(input.undertittel)?.trim() || undefined;
  if (undertittel && undertittel.length > 200) throw new Figurfeil(LAGFIGUR_TEKST.f17("undertittel", 200));
  const beskrivelse = (tekst(input.beskrivelse) ?? "").trim();
  if (!beskrivelse) throw new Figurfeil(LAGFIGUR_TEKST.manglerBeskrivelse);
  if (beskrivelse.length > 500) throw new Figurfeil(LAGFIGUR_TEKST.f17("beskrivelse", 500));
  const harType = input.type !== undefined && input.type !== null && input.type !== "";
  const harSpes = input.spesifikasjon !== undefined && input.spesifikasjon !== null;
  if (harType && harSpes) throw new Figurfeil(FIGURTEKST.f2);
  if (!harType && !harSpes) throw new Figurfeil(FIGURTEKST.f3);
  let enkel: EnkelFigur | undefined;
  if (harType) {
    const type = tekst(input.type) as Figurtype;
    if (!FIGURTYPER.includes(type)) throw new Figurfeil(FIGURTEKST.f3);
    const sammendrag = tekst(input.sammendrag) as Sammendragstype | undefined;
    enkel = {
      type,
      ...(tekst(input.x) ? { x: tekst(input.x) } : {}),
      ...(tekst(input.y) ? { y: tekst(input.y) } : {}),
      ...(tekst(input.farge) ? { farge: tekst(input.farge) } : {}),
      ...(sammendrag && SAMMENDRAG.includes(sammendrag) ? { sammendrag } : {}),
      ...(tekst(input.meny) ? { meny: tekst(input.meny) } : {}),
    };
  }
  let spesifikasjon: Record<string, unknown> | undefined;
  if (harSpes) {
    let s = input.spesifikasjon;
    // Noen modeller sender spesifikasjonen som tekst.
    if (typeof s === "string") {
      try {
        s = JSON.parse(s);
      } catch {
        throw new Figurfeil(FIGURTEKST.f14("spesifikasjon er ikke gyldig JSON."));
      }
    }
    if (!erObjekt(s)) throw new Figurfeil(FIGURTEKST.f14("spesifikasjon må være et objekt."));
    spesifikasjon = s;
  }
  let fil: Figurinndata["fil"];
  let verdier: Figurinndata["verdier"];
  const data = input.data;
  if (data !== undefined && data !== null) {
    if (!erObjekt(data)) throw new Figurfeil(FIGURTEKST.f5);
    if (typeof data.fil === "string" && data.fil.trim()) fil = { sti: data.fil.trim(), ...(tekst(data.ark) ? { ark: tekst(data.ark) } : {}) };
    else if (data.verdier !== undefined) verdier = kontrollerVerdier(data.verdier);
    else throw new Figurfeil(FIGURTEKST.f5);
  } else if (enkel) {
    throw new Figurfeil(FIGURTEKST.f5);
  }
  const format = FORMATER.includes(input.format as never) ? (input.format as Figurinndata["format"]) : "skjerm";
  return { navn, tittel, ...(undertittel ? { undertittel } : {}), beskrivelse, ...(fil ? { fil } : {}), ...(verdier ? { verdier } : {}), ...(enkel ? { enkel } : {}), ...(spesifikasjon ? { spesifikasjon } : {}), format, svg: input.svg === true };
}

/** Radene i data.verdier: høyst 50 000, hver rad et objekt med høyst 100 nøkler og enkle verdier. */
export function kontrollerVerdier(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) throw new Figurfeil(LAGFIGUR_TEKST.verdier);
  if (v.length > FIGURGRENSER.rader) throw new Figurfeil(FIGURTEKST.f11(v.length));
  for (const rad of v) {
    if (!erObjekt(rad)) throw new Figurfeil(LAGFIGUR_TEKST.verdier);
    const nokler = Object.keys(rad);
    if (nokler.length > 100) throw new Figurfeil(LAGFIGUR_TEKST.verdier);
    for (const k of nokler) {
      const x = rad[k];
      if (x === null || typeof x === "boolean") continue;
      if (typeof x === "number" && Number.isFinite(x)) continue;
      if (typeof x === "string" && x.length <= 1000) continue;
      throw new Figurfeil(LAGFIGUR_TEKST.verdier);
    }
  }
  return v as Record<string, unknown>[];
}

/* ---------- Tabellfiler ---------- */

/** Den relative stien i arbeidsmappen til en sti fra agenten (relativ eller absolutt). Kaster `Filtilgangsfeil`. */
export function relativSti(arbeidsmappe: string, sti: string): string {
  let ekte = arbeidsmappe;
  try {
    ekte = fs.realpathSync(arbeidsmappe);
  } catch {}
  const r = relativFraModell(sti, arbeidsmappe, ekte);
  if ("feil" in r) throw new Filtilgangsfeil(r.feil);
  return r.sti;
}

/** Leser en tabellfil i `rot` med `apneTrygt` (høyst 25 MB). Kaster F18, F19 og `Filtilgangsfeil`. */
export function lesTabellfil(rot: string, relativ: string, endelser: ReadonlySet<string> = LES_TABELL_ENDELSER): { navn: string; data: Buffer } {
  if (!endelser.has(endelse(relativ))) throw new Figurfeil(LAGFIGUR_TEKST.f18(relativ));
  const apnet = apneTrygt(rot, relativ);
  try {
    if (apnet.st.size > MAKS_TABELL) throw new Figurfeil(LAGFIGUR_TEKST.f19);
    const data = Buffer.alloc(apnet.st.size);
    let lest = 0;
    while (lest < data.length) {
      const n = fs.readSync(apnet.fd, data, lest, data.length - lest, lest);
      if (n <= 0) break;
      lest += n;
    }
    return { navn: path.posix.basename(relativ), data: data.subarray(0, lest) };
  } finally {
    fs.closeSync(apnet.fd);
  }
}

/* ---------- Lagring ---------- */

/** «resultat/figurer» når mappen resultat/ finnes i arbeidsmappen, ellers «figurer». */
export function figurmappe(arbeidsmappe: string): string {
  try {
    const resultat = trygSti(arbeidsmappe, "resultat");
    if (fs.statSync(resultat).isDirectory()) return "resultat/figurer";
  } catch {}
  return "figurer";
}

/**
 * true når figurfilen `fil` (ekte sti i `rot`) ikke skal skrives: den ligger i en skjult mappe i arbeidsmappen (som .git
 * eller node_modules/.bin), i en mappe med et kort 8.3-navn, eller et sted der filer kan få maskinen til å kjøre kommandoer
 * senere (`erAutokjoringssti`). Ligger arbeidsmappen selv i en skjult mappe eller en mappe for programmer, kontrolleres
 * bare delen inne i arbeidsmappen, men ingen mappe der kan ha et navn som starter kode (`erOppstartsnavn`), som
 * «autostart», «LaunchAgents» eller «PowerShell».
 */
function sperretFigurfil(rot: string, fil: string): boolean {
  const inni = path.relative(rot, path.dirname(fil));
  const deler = inni.split(/[\\/]/).filter(Boolean);
  if (deler.some((d) => d.startsWith(".")) || /~\d/.test(inni)) return true;
  if (!erAutokjoringssti(path.join(rot, "figur.png"), rot)) return erAutokjoringssti(fil, rot);
  return deler.some(erOppstartsnavn);
}

/**
 * De ekte stiene til mappene som må lages for at mappen `ekte` (en ekte sti i `rot`) skal finnes, den øverste først. Tom når
 * mappen finnes. Kaster `mappeErFil` når et ledd som finnes, ikke er en mappe.
 */
function mapperSomLages(rot: string, ekte: string): string[] {
  const mangler: string[] = [];
  let her = ekte;
  let st = fs.statSync(her, { throwIfNoEntry: false });
  while (!st && her !== rot && path.dirname(her) !== her) {
    mangler.unshift(her);
    her = path.dirname(her);
    st = fs.statSync(her, { throwIfNoEntry: false });
  }
  if (st && !st.isDirectory()) throw new Figurfeil(LAGFIGUR_TEKST.mappeErFil(path.relative(rot, her).split(path.sep).join("/")));
  return mangler;
}

/**
 * true når figurer ikke skal lagres i mappen `ekte` (`sperretFigurfil`), eller når en av mappene som må lages for den, er
 * sperret. Mapper som finnes fra før, kontrolleres ikke hver for seg: ~/Library er sperret, men skylagringen i den
 * (iCloud Drive og OneDrive) er det ikke.
 */
function sperretMappe(rot: string, ekte: string): boolean {
  return [ekte, ...mapperSomLages(rot, ekte)].some((m) => sperretFigurfil(rot, path.join(m, "figur.png")));
}

/** Navn på mapper der filer kan starte kode (oppstart av programmer, PowerShell-profiler og lignende). */
const OPPSTARTSNAVN = ["autostart", "startup", "launchagents", "launchdaemons", "startupitems", "systemd", "library"];

/** true når mappenavnet `del` er et navn som starter kode: et av `OPPSTARTSNAVN` eller navnet på en mappe i `autokjoringsstier`. */
function erOppstartsnavn(del: string): boolean {
  const navn = vanligFilnavn(del).toLowerCase();
  return OPPSTARTSNAVN.includes(navn) || autokjoringsstier().mapper.some((m) => path.basename(m).toLowerCase() === navn);
}

/** Tegn som ser ut som ingenting, men ikke er mellomrom: utfyllingstegn i hangul, blank blindeskrift og CGJ. */
const BLANKE_TEGN = /[\u034f\u115f\u1160\u2800\u3164\uffa0]/u;
/** Tegn som ikke synes alene: styretegn, formattegn, linje- og avsnittsskille, mellomrom og `BLANKE_TEGN`. */
const IKKE_SYNLIG = /[\p{Cc}\p{Cf}\p{Z}\u034f\u115f\u1160\u2800\u3164\uffa0]/u;

/**
 * true når stien har tegn som ikke hører hjemme i et mappenavn: styretegn (også for skriveretning), formattegn, linje- og
 * avsnittsskille og `BLANKE_TEGN`. Unntak:
 * - Sammenføyningstegnene U+200D og U+200C er med i emoji og i persiske og indiske navn. De godtas mellom to synlige tegn
 *   i samme mappenavn, og kortet viser dem merket (⟨U+200D⟩).
 * - Variantvelgerne U+FE0E og U+FE0F godtas rett etter en emoji, der de bestemmer hvordan emojien ser ut.
 * Mellomrom som NBSP er vanlige tegn i et mappenavn. Kortet viser dem merket.
 */
function ugyldigeMappetegn(sti: string): boolean {
  const tegn = [...sti];
  const synlig = (t: string | undefined) => t !== undefined && !IKKE_SYNLIG.test(t) && !/[\\/]/.test(t);
  return tegn.some((t, i) => {
    if (t === "\u200c" || t === "\u200d") return !synlig(tegn[i - 1]) || !synlig(tegn[i + 1]);
    if (t === "\ufe0e" || t === "\ufe0f") return !/\p{Extended_Pictographic}/u.test(tegn[i - 1] ?? "");
    return /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(t) || BLANKE_TEGN.test(t);
  });
}

/**
 * Mappen figuren lagres i, relativt til arbeidsmappen og med «/» («.» er arbeidsmappen selv). Uten `inn` er det
 * `figurmappe`. Mappen agenten oppgir (relativ, eller absolutt inne i arbeidsmappen) kontrolleres som i de andre
 * filverktøyene: `trygSti` (ikke utenfor arbeidsmappen, heller ikke med «..» eller gjennom snarveier, og ikke Leivs
 * datamappe eller mapper med passord og nøkler), og ikke en skjult mappe eller en mappe for programmer (`sperretFigurfil`).
 * Svaret er den ekte stien etter snarveiene, så kortet viser mappen filene faktisk havner i. Kaster `Figurfeil`,
 * `SperretStiFeil` eller en feil med teksten fra `trygSti`.
 */
export function valgtMappe(arbeidsmappe: string, inn?: unknown): string {
  const rot = fs.realpathSync(arbeidsmappe);
  const oppgitt = typeof inn === "string" ? inn.trim() : inn;
  if (oppgitt !== undefined && oppgitt !== null && typeof oppgitt !== "string") throw new Figurfeil(LAGFIGUR_TEKST.mappe);
  const sti = oppgitt || figurmappe(arbeidsmappe);
  const t = tolkSti(sti, { dekod: false });
  if ("feil" in t) {
    if (t.feil === "ugyldig") throw new Figurfeil(LAGFIGUR_TEKST.mappe);
    throw new Error(`Stien «${sti}» er utenfor arbeidsmappen. Leiv jobber bare i ${rot}.`);
  }
  const tolket = "relativ" in t ? t.relativ : t.absolutt;
  // Linjeskift, styretegn og usynlige tegn (som tegn for skriveretning og nullbreddetegn) gjør stien vanskelig å lese på
  // kortet og bryter visningslinjen i svaret (`ugyldigeMappetegn`). Et for langt mappenavn gir en forståelig feil før
  // filsystemet svarer.
  if (ugyldigeMappetegn(tolket)) throw new Figurfeil(LAGFIGUR_TEKST.mappeTegn);
  if (tolket.split(/[\\/]/).some((d) => Buffer.byteLength(d) > MAKS_MAPPENAVN)) throw new Figurfeil(LAGFIGUR_TEKST.mappeForLang);
  let ekte: string;
  try {
    ekte = trygSti(rot, tolket);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENAMETOOLONG") throw new Figurfeil(LAGFIGUR_TEKST.mappeForLang);
    throw e;
  }
  const relativ = path.relative(rot, ekte).split(path.sep).join("/") || ".";
  if (relativ === ".." || relativ.startsWith("../") || path.isAbsolute(relativ)) throw new Error(`Stien «${sti}» er utenfor arbeidsmappen. Leiv jobber bare i ${rot}.`);
  const st = fs.statSync(ekte, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) throw new Figurfeil(LAGFIGUR_TEKST.mappeErFil(relativ));
  // De samme kontrollene som når mappene lages (`lagMappe`), så ingen godkjenner en mappe som avvises etterpå.
  if (sperretMappe(rot, ekte)) throw new Figurfeil(LAGFIGUR_TEKST.mappeSperret(relativ));
  return relativ;
}

/** Stien til `fil` i `mappe` (relativ, med «/»): bare filnavnet når mappen er arbeidsmappen selv. */
export const iMappe = (mappe: string, fil: string) => (mappe === "." ? fil : `${mappe}/${fil}`);

/** true når `<navn>.vl.json` finnes med Leivs merke (usermeta.leiv) og er gyldig JSON. */
function harLeivsMerke(fil: string): boolean {
  try {
    const st = fs.lstatSync(fil);
    if (!st.isFile() || st.size > FIGURGRENSER.bytes) return false;
    const spes = JSON.parse(fs.readFileSync(fil, "utf8"));
    return erObjekt(spes) && erObjekt(spes.usermeta) && erObjekt(spes.usermeta.leiv);
  } catch {
    return false;
  }
}

/**
 * Et ledig navn i mappen: `navn` når filene ikke finnes, eller når `<navn>.vl.json` har Leivs merke (da overskrives de).
 * Ellers `<navn>-2`, `<navn>-3` … (høyst 99). Kaster F24.
 */
export function ledigNavn(arbeidsmappe: string, mappe: string, navn: string): string {
  let ekteMappe: string | null = null;
  try {
    ekteMappe = trygSti(arbeidsmappe, mappe);
  } catch (e) {
    if (e instanceof SperretStiFeil) throw e;
  }
  for (let i = 1; i <= 99; i++) {
    const kandidat = i === 1 ? navn : `${navn}-${i}`;
    if (!ekteMappe || !fs.existsSync(ekteMappe)) return kandidat;
    const vl = path.join(ekteMappe, `${kandidat}.vl.json`);
    const finnes = (e: string) => {
      try {
        fs.lstatSync(path.join(ekteMappe!, `${kandidat}.${e}`));
        return true;
      } catch {
        return false;
      }
    };
    if (finnes("vl.json")) {
      if (harLeivsMerke(vl)) return kandidat;
      continue;
    }
    if (finnes("png") || finnes("svg")) continue;
    return kandidat;
  }
  throw new Figurfeil(LAGFIGUR_TEKST.f24(navn));
}

/**
 * Lager mappen (relativ, med «/») i arbeidsmappen ledd for ledd. Hele stien kontrolleres først med `trygSti` (snarveiene
 * følges) og `sperretMappe`, så ingen mappe lages når målet er utenfor arbeidsmappen eller sperret. Hvert ledd
 * kontrolleres på nytt med `trygSti` rett før det lages, og et ledd som skal lages, også med `sperretFigurfil`. Gir den
 * ekte stien.
 */
function lagMappe(arbeidsmappe: string, mappe: string): string {
  const rot = fs.realpathSync(arbeidsmappe);
  const kontroller = () => {
    const ekte = trygSti(arbeidsmappe, mappe);
    if (sperretMappe(rot, ekte)) throw new Figurfeil(LAGFIGUR_TEKST.mappeSperret(mappe));
    return ekte;
  };
  kontroller();
  const ledd = mappe.split("/");
  for (let i = 1; i <= ledd.length; i++) {
    const del = ledd.slice(0, i).join("/");
    const ekte = trygSti(arbeidsmappe, del);
    if (!fs.existsSync(ekte)) {
      if (sperretFigurfil(rot, path.join(ekte, "figur.png"))) throw new Figurfeil(LAGFIGUR_TEKST.mappeSperret(mappe));
      fs.mkdirSync(ekte);
    }
    if (!fs.lstatSync(ekte).isDirectory()) throw new Error(`«${del}» er ikke en mappe.`);
  }
  return kontroller();
}

/**
 * Skriver filene atomisk: en midlertidig fil i samme mappe (O_EXCL, uten å følge snarveier), så `rename`. Mappen
 * kontrolleres med `trygSti` og `sperretFigurfil` rett før hver fil, og målet kan ikke være en mappe.
 */
export function skrivFigurfiler(arbeidsmappe: string, mappe: string, filer: { navn: string; data: Buffer | string }[]): string[] {
  const ekteMappe = lagMappe(arbeidsmappe, mappe);
  const rot = fs.realpathSync(arbeidsmappe);
  const skrevet: string[] = [];
  const { O_WRONLY, O_CREAT, O_EXCL } = fs.constants;
  const ingenSnarvei = process.platform === "win32" ? 0 : (fs.constants.O_NOFOLLOW ?? 0);
  for (const f of filer) {
    const relativ = iMappe(mappe, f.navn);
    if (trygSti(arbeidsmappe, mappe) !== ekteMappe) throw new Error(`Mappen «${mappe}» ble endret mens figuren ble laget.`);
    const maal = path.join(ekteMappe, f.navn);
    const grunn = sperretGrunn(maal);
    if (grunn) throw new SperretStiFeil(grunn);
    if (sperretFigurfil(rot, maal)) throw new Figurfeil(LAGFIGUR_TEKST.mappeSperret(mappe));
    try {
      if (fs.lstatSync(maal).isDirectory()) throw new Error(`«${relativ}» er en mappe.`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const tmp = path.join(ekteMappe, `.${f.navn}.${crypto.randomBytes(6).toString("hex")}.tmp`);
    const fd = fs.openSync(tmp, O_WRONLY | O_CREAT | O_EXCL | ingenSnarvei, 0o644);
    try {
      fs.writeFileSync(fd, f.data);
      fs.fsyncSync(fd);
    } catch (e) {
      fs.closeSync(fd);
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    fs.closeSync(fd);
    try {
      fs.renameSync(tmp, maal);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    skrevet.push(relativ);
  }
  return skrevet;
}

/* ---------- lag_figur ---------- */

export interface LagFigurKontekst {
  arbeidsmappe: string;
  /** Økten (eller arbeidsmappen) jobben hører til: køen i barnet og nummeret på figuren. */
  nokkel: string;
  /** Spør brukeren. Gir false ved avslag (eller kaster med avslaget). Kalles ikke for panelets «Lagre figur». */
  godkjenn?: (beskrivelse: string, input: { sti: string; filer: string[]; tittel: string; bilde?: string }) => Promise<boolean>;
}

export interface LagFigurSvar {
  tekst: string;
  feil?: boolean;
  /** PNG-en, til MCP-bildeinnhold. */
  png?: Buffer;
  filer?: string[];
  /** Den lagrede spesifikasjonen (til forhåndsvisning). */
  vl?: string;
}

const figurnumre = new Map<string, number>();

/** Alt-teksten: beskrivelsen med [, ] og linjeskift byttet ut med mellomrom. */
const altTekst = (s: string) => s.replace(/[[\]\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
/** En sti i Markdown: i <…> når den har mellomrom. */
const mdSti = (s: string) => (/\s/.test(s) ? `<${s}>` : s);

/** Lager figuren. Kaster aldri: feil blir `{ tekst, feil: true }`. */
export async function lagFigur(input: Record<string, unknown>, ktx: LagFigurKontekst): Promise<LagFigurSvar> {
  try {
    return await lagFigurEllerKast(input, ktx);
  } catch (e) {
    if (e instanceof Figurfeil || e instanceof Filtilgangsfeil || e instanceof SperretStiFeil) return { tekst: e.message, feil: true };
    return { tekst: e instanceof Error ? e.message : String(e), feil: true };
  }
}

async function lagFigurEllerKast(input: Record<string, unknown>, ktx: LagFigurKontekst): Promise<LagFigurSvar> {
  const inn = kontrollerInndata(input);
  // Mappen kontrolleres før figuren tegnes, så agenten får feilen med en gang.
  const mappe = valgtMappe(ktx.arbeidsmappe, input.mappe);
  const jobb: Record<string, unknown> = {
    jobb: "figur",
    tittel: inn.tittel,
    ...(inn.undertittel ? { undertittel: inn.undertittel } : {}),
    beskrivelse: inn.beskrivelse,
    format: inn.format,
    svg: inn.svg,
    forhandsbredde: 640,
    ...(inn.enkel ? { enkel: inn.enkel } : { spesifikasjon: inn.spesifikasjon }),
  };
  let kildetekst = "dataene i kallet";
  if (inn.fil) {
    const relativ = relativSti(ktx.arbeidsmappe, inn.fil.sti);
    const fil = lesTabellfil(ktx.arbeidsmappe, relativ);
    jobb.fil = { navn: fil.navn, data: fil.data.toString("base64") };
    jobb.kilde = relativ;
    if (inn.fil.ark) jobb.ark = inn.fil.ark;
    kildetekst = relativ;
  } else {
    jobb.kilde = "kallet";
    if (inn.verdier) jobb.verdier = inn.verdier;
  }
  const svar = await figurjobb(ktx.nokkel, jobb);
  const png = Buffer.from(String(svar.png ?? ""), "base64");
  if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Figurfeil(FIGURTEKST.f15("PNG-bildet mangler."));
  const svg = inn.svg && typeof svar.svg === "string" ? sjekkSvg(svar.svg) : undefined;
  const vl = `${JSON.stringify(svar.spes, null, 2)}\n`;

  // Navnet og mappen før godkjenningen, så kortet viser filen som faktisk lagres.
  const navn = ledigNavn(ktx.arbeidsmappe, mappe, inn.navn);
  const filer = [iMappe(mappe, `${navn}.vl.json`), iMappe(mappe, `${navn}.png`), ...(svg ? [iMappe(mappe, `${navn}.svg`)] : [])];
  if (ktx.godkjenn) {
    const forhand = typeof svar.forhandsbilde === "string" ? `data:image/png;base64,${svar.forhandsbilde}` : undefined;
    // Tittelen blir alt-teksten på bildet i kortet.
    const ok = await ktx.godkjenn(LAGFIGUR_TEKST.godkjenning(iMappe(mappe, `${navn}.png`)), {
      sti: iMappe(mappe, `${navn}.png`),
      filer,
      tittel: inn.tittel,
      ...(forhand && forhand.length <= 400_000 ? { bilde: forhand } : {}),
    });
    if (!ok) throw new Error("Brukeren avslo handlingen. Spør brukeren hva de ønsker i stedet, eller foreslå et alternativ.");
  }
  skrivFigurfiler(ktx.arbeidsmappe, mappe, [
    { navn: `${navn}.vl.json`, data: vl },
    { navn: `${navn}.png`, data: png },
    ...(svg ? [{ navn: `${navn}.svg`, data: svg }] : []),
  ]);

  const nummer = (figurnumre.get(ktx.nokkel) ?? 0) + 1;
  figurnumre.set(ktx.nokkel, nummer);
  const bredde = Number(svar.bredde) || 1280;
  const hoyde = Number(svar.hoyde) || 720;
  const [vlFil, pngFil, svgFil] = filer as [string, string, string | undefined];
  // Pikselmål uten tusenskille: «1280 × 720».
  const storrelse = `${Math.round(bredde)} × ${Math.round(hoyde)}`;
  const forste = svgFil
    ? `Laget ${vlFil} (interaktiv), ${pngFil} (${storrelse}) og ${svgFil} fra ${kildetekst}.`
    : `Laget ${vlFil} (interaktiv) og ${pngFil} (${storrelse}) fra ${kildetekst}.`;
  const tittel = inn.tittel.replace(/"/g, "'").replace(/[\r\n]+/g, " ");
  const tekster = (v: unknown) => (Array.isArray(v) ? v.filter((a): a is string => typeof a === "string") : []);
  const advarsler = tekster(svar.advarsler);
  // Advarslene om rader som ikke vises (`FIGURTEKST.v8` til `v12`), rett etter linjen med antall rader, så agenten leser dem før visningslinjen.
  const dekning = tekster(svar.dekning);
  // Advarslene om aksetitler som er rå kolonnenavn, og store tall i millioner (`FIGURTEKST.v13` og `v14`), på samme sted.
  const akser = tekster(svar.akser);
  const linjer = [
    forste,
    String(svar.linje ?? ""),
    ...dekning,
    ...akser,
    LAGFIGUR_TEKST.vis,
    `![${altTekst(inn.beskrivelse)}](${mdSti(vlFil)} "Figur ${nummer}: ${tittel}")`,
    LAGFIGUR_TEKST.bruk(pngFil),
    ...advarsler,
  ];
  return { tekst: linjer.join("\n"), png, filer, vl };
}

/** Glemmer figurnumrene (tester). */
export function glemFigurnumre(): void {
  figurnumre.clear();
}

/* ---------- les_tabell ---------- */

const SAMMENDRAGSNAVN: Record<Sammendragstype, string> = { sum: "Sum", snitt: "Snitt", median: "Median", antall: "Antall rader", min: "Min", maks: "Maks" };

/** «6,25» eller «206,67»: høyst to desimaler, uten nuller på slutten. */
const toDesimaler = (n: number) => tallTekst(n);

/** Et tall i kolonnetabellen: sum, min og maks med samme presisjon som filen, årstall uten tusenskille. */
function celle(k: Kolonnesammendrag, felt: "sum" | "snitt" | "median" | "min" | "maks", desimaler: Record<string, number>): string {
  const v = k[felt];
  if (v === undefined) return "";
  if (typeof v === "string") return v.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1");
  // Årstall uten tusenskille, også snittet («2024», ikke «2 024»).
  if (k.type === "arstall") return felt === "snitt" || felt === "median" ? toDesimaler(v).replace(/ /g, "") : String(v);
  if (felt === "snitt" || felt === "median") return toDesimaler(v);
  return tallTekst(v, desimaler[k.navn] ?? 0);
}

/** Kolonner med mellomrom mellom, venstrejustert. */
function tabell(rader: string[][]): string[] {
  const bredder = rader[0]!.map((_, i) => Math.max(...rader.map((r) => (r[i] ?? "").length)));
  return rader.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(bredder[i]! + 2))).join("").trimEnd());
}

export interface Grupperingssvar {
  etter: string;
  verdi?: string;
  sammendrag: Sammendragstype;
  grupper: { navn: string; verdi: number }[];
  utenfor: number;
  desimaler: number;
}

/** Svarteksten fra `les_tabell`. */
export function tabelltekst(s: Tabellsammendrag, desimaler: Record<string, number>, antallRader: number, gruppering?: Grupperingssvar): string {
  const navn = path.posix.basename(s.sti);
  const linjer: string[] = [];
  const omfang = `${tallTekst(s.rader)} rader, ${tallTekst(s.kolonner.length)} kolonner.`;
  if (s.ark !== undefined) {
    linjer.push(`${navn}, ark «${s.ark}»: ${omfang}`);
    if (s.arknavn && s.arknavn.length > 1) linjer.push(`Arkene i filen: ${s.arknavn.join(", ")}.`);
  } else {
    const skille = s.skilletegn === "\t" ? "tabulator" : s.skilletegn ? `«${s.skilletegn}»` : "";
    const des = s.desimaltegn === "." ? "desimalpunktum" : s.desimaltegn === "," ? "desimalkomma" : "";
    linjer.push(`${navn}: ${omfang}${skille ? ` Skilletegn ${skille}${des ? `, ${des}` : ""}.` : des ? ` ${des[0]!.toUpperCase()}${des.slice(1)}.` : ""}`);
  }
  linjer.push("");
  const typenavn: Record<string, string> = { tall: "tall", arstall: "årstall", dato: "dato", tekst: "tekst", tom: "tom" };
  const rader: string[][] = [["Kolonne", "Type", "Antall", "Tomme", "Sum", "Snitt", "Min", "Maks"]];
  for (const k of s.kolonner) {
    if (k.type === "tekst") rader.push([k.navn, typenavn[k.type]!, tallTekst(k.antall), tallTekst(k.tomme), `${tallTekst(k.unike ?? 0)} unike`, "", "", ""]);
    else rader.push([k.navn, typenavn[k.type]!, tallTekst(k.antall), tallTekst(k.tomme), celle(k, "sum", desimaler), celle(k, "snitt", desimaler), celle(k, "min", desimaler), celle(k, "maks", desimaler)]);
  }
  linjer.push(...tabell(rader));
  if (gruppering) {
    linjer.push("");
    const antall = gruppering.grupper.length + gruppering.utenfor;
    const hva = gruppering.verdi && gruppering.sammendrag !== "antall" ? `${SAMMENDRAGSNAVN[gruppering.sammendrag]} av ${gruppering.verdi}` : SAMMENDRAGSNAVN.antall;
    linjer.push(`${hva} per ${gruppering.etter} (${tallTekst(antall)} ${antall === 1 ? "gruppe" : "grupper"}, størst først):`);
    const verdi = (v: number) =>
      gruppering.sammendrag === "antall" ? tallTekst(v) : gruppering.sammendrag === "snitt" || gruppering.sammendrag === "median" ? toDesimaler(v) : tallTekst(v, gruppering.desimaler);
    linjer.push(...tabell(gruppering.grupper.map((g) => [g.navn, verdi(g.verdi)])));
    if (gruppering.utenfor) linjer.push(`… og ${tallTekst(gruppering.utenfor)} grupper til.`);
  }
  if (s.utdrag && antallRader > 0) {
    const vist = s.utdrag.slice(0, antallRader);
    if (vist.length) {
      linjer.push("", LAGFIGUR_TEKST.radene(vist.length));
      const skille = s.skilletegn ?? ";";
      linjer.push(s.overskrifter.join(skille), ...vist.map((r) => r.join(skille)));
    }
  }
  if (s.merknader.length) linjer.push("", ...s.merknader);
  return linjer.join("\n");
}

export interface LesTabellKontekst {
  arbeidsmappe: string;
  nokkel: string;
}

/** `les_tabell`. Kaster `Figurfeil` og `Filtilgangsfeil` med teksten agenten skal få. */
export async function lesTabellForAgent(input: Record<string, unknown>, ktx: LesTabellKontekst): Promise<string> {
  const sti = tekst(input.sti)?.trim();
  if (!sti) throw new Figurfeil(LAGFIGUR_TEKST.manglerSti);
  const relativ = relativSti(ktx.arbeidsmappe, sti);
  const fil = lesTabellfil(ktx.arbeidsmappe, relativ, LES_TABELL_ENDELSER);
  const antall = Math.max(0, Math.min(100, typeof input.rader === "number" && Number.isFinite(input.rader) ? Math.floor(input.rader) : 10));
  const etter = tekst(input.grupper_etter)?.trim();
  const sammendrag = SAMMENDRAG.includes(input.sammendrag as never) ? (input.sammendrag as Sammendragstype) : undefined;
  const svar = await figurjobb(ktx.nokkel, {
    jobb: "tabell",
    fil: { navn: fil.navn, data: fil.data.toString("base64") },
    sti: relativ,
    ...(tekst(input.ark) ? { ark: tekst(input.ark) } : {}),
    medRader: true,
    utdrag: Math.max(1, antall),
    ...(etter ? { gruppering: { etter, ...(tekst(input.verdi)?.trim() ? { verdi: tekst(input.verdi)!.trim() } : {}), ...(sammendrag ? { sammendrag } : {}) } } : {}),
  });
  return tabelltekst(svar.sammendrag as Tabellsammendrag, (svar.desimaler ?? {}) as Record<string, number>, antall, svar.gruppering as Grupperingssvar | undefined);
}

export { TYPENAVN };
