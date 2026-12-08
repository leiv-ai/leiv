/**
 * Bytter ut hjemmemappen med en plassholder i tekst som skal i en loggfil: «~» på Mac og Linux, «%USERPROFILE%» på
 * Windows. Stier under hjemmemappen har ofte navn, saksnumre og andre personopplysninger i seg, og loggen deles gjerne når
 * noe går galt. Brukes av serveren (src/loggvask.ts) og skrivebordsappen (`Loggfil` i app/regler.ts).
 */
import fs from "node:fs";
import os from "node:os";

const tegnIUttrykk = /[.*+?^${}()|[\]\\]/g;

/**
 * En funksjon som bytter ut hjemmemappen i en tekst. Både stien slik den er, stien der en snarvei peker, og (på Windows)
 * varianter med «/» og med doble «\\» (som i JSON) gjenkjennes. Det gjør også stien slik den står i en fil-URL
 * («file:///C:/Users/%C3%85se/…»), som i stakker fra ES-moduler: der er mellomrom, æ, ø, å og enkelte andre tegn
 * prosentkodet. Store og små bokstaver regnes som like på Mac og Windows. Bare hele mappenavn byttes, ikke
 * starten på et lengre mappenavn. `latin1`: teksten er UTF-8-byte lest som latin1.
 */
export function hjemmemaske({ hjem = os.homedir(), plattform = process.platform, latin1 = false } = {}) {
  const plassholder = plattform === "win32" ? "%USERPROFILE%" : "~";
  const varianter = new Set();
  const leggTil = (sti) => {
    const ren = String(sti ?? "").replace(/[\\/]+$/, "");
    // En hjemmemappe på rotnivå («/», «C:») ville gjort hele loggen ulesbar.
    if (ren.replace(/^[a-zA-Z]:/, "").length < 2) return;
    varianter.add(ren);
    if (plattform === "win32") {
      varianter.add(ren.replace(/\\/g, "/"));
      varianter.add(ren.replace(/\\/g, "\\\\"));
    }
    // Fil-URL-er har «/» mellom mappene og prosentkoder i mappenavnene (som `encodeURI`). Node koder i tillegg «#», «?»
    // og «~» (`pathToFileURL`), så begge formene tas med.
    const mapper = plattform === "win32" ? ren.split(/[\\/]/) : ren.split("/");
    try {
      varianter.add(mapper.map((m) => encodeURI(m)).join("/"));
      varianter.add(mapper.map((m) => encodeURI(m).replace(/[#?~]/g, (t) => `%${t.charCodeAt(0).toString(16).toUpperCase()}`)).join("/"));
    } catch {
      // Et navn som ikke er gyldig Unicode, kan ikke stå i en URL.
    }
  };
  leggTil(hjem);
  try {
    leggTil(fs.realpathSync.native(hjem));
  } catch {}
  if (!varianter.size) return (tekst) => tekst;
  const kodet = [...varianter].map((v) => (latin1 ? Buffer.from(v, "utf8").toString("latin1") : v));
  kodet.sort((a, b) => b.length - a.length);
  // Etter mappenavnet: slutten, et skilletegn, «»» (i latin1 er det to tegn) eller et punktum som avslutter en setning.
  const slutt = latin1 ? "\u00c2\u00bb" : "\u00bb";
  const etter = `(?=$|[\\\\/\\s"'\`:;,)\\]}>]|${slutt}|\\.(?:$|[\\s"'\`)\\]}>]|${slutt}))`;
  const uttrykk = new RegExp(`(?:${kodet.map((v) => v.replace(tegnIUttrykk, "\\$&")).join("|")})${etter}`, plattform === "linux" ? "g" : "gi");
  return (tekst) => tekst.replace(uttrykk, plassholder);
}

/** Lengste feilmelding som skrives i loggen. */
const MAKS = 300;

/**
 * En feil slik den skrives i loggen. Feil fra filsystemet («ENOENT: no such file or directory, open '…'») gir bare
 * feilkoden og systemkallet, fordi meldingen har med hele stien, også utenfor hjemmemappen. Andre feil gir meldingen uten
 * hjemmemappen, forkortet.
 */
export function feilForLogg(e) {
  if (e instanceof Error) {
    const { code, syscall } = /** @type {{ code?: unknown; syscall?: unknown }} */ (e);
    if (typeof code === "string" && /^E[A-Z0-9_]+$/.test(code)) return `${code}${typeof syscall === "string" && /^\w+$/.test(syscall) ? ` (${syscall})` : ""}`;
    return skjulHjemmemappe(e.message).slice(0, MAKS);
  }
  return skjulHjemmemappe(String(e)).slice(0, MAKS);
}

let standard;

/** `hjemmemaske()` for denne maskinen, laget første gang den trengs. */
export function skjulHjemmemappe(tekst) {
  standard ??= hjemmemaske();
  return standard(String(tekst));
}
