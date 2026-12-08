/**
 * Tilgangen til en mappe på Windows: eieren og tilgangslisten (DACL), lest med PowerShell (`Get-Acl`) som SDDL-tekst og
 * tolket her. Brukes av `sikreDatamappe` i src/konfig.ts. På Windows betyr filmodusen ingenting, så kontrollen av
 * datamappen bygger på dette.
 *
 * Kontoene leses som SID-er, ikke som navn: navnene er oversatt («Administratorer», «NT-MYNDIGHET\SYSTEM»). Skriptet
 * kaller ingen .NET-metoder, bare `Get-Acl` og `whoami.exe`. Da virker det også i PowerShell med «Constrained Language
 * Mode», som er vanlig på maskiner der IT styrer hvilke programmer som får kjøre (AppLocker eller WDAC).
 */
import { execFileSync } from "node:child_process";
import { system32, windowsprogram } from "./systemprogram.js";

/** En regel i tilgangslisten. `bareArv`: regelen gjelder bare filer og mapper som lages inne i mappen. */
export interface Tilgangsregel {
  sid: string;
  rettigheter: number;
  tillat: boolean;
  bareArv: boolean;
}

export interface Mappetilgang {
  eier: string;
  regler: Tilgangsregel[];
}

export interface Windowstilgang {
  /** SID-en til brukeren Leiv kjører som. */
  bruker: string;
  /** Én per sti, i samme rekkefølge som stiene. */
  mapper: Mappetilgang[];
}

/** Kontoer som alltid har full tilgang på en Windows-maskin, i tillegg til brukeren selv. */
const SYSTEMKONTOER = new Set([
  "S-1-5-18", // SYSTEM
  "S-1-5-32-544", // Administratorer
  "S-1-5-80-956008885-3425578168-1855893928-3418296580-2264040563", // TrustedInstaller
  "S-1-3-0", // CREATOR OWNER: gjelder den som lager en fil, og den må selv ha fått lov
  "S-1-3-4", // OWNER RIGHTS: gjelder eieren, som kontrolleres for seg
]);

/** Domeneadministratorer (RID 512), virksomhetsadministratorer (519) og den innebygde administratoren (500). */
const ADMINISTRATOR_I_DOMENE = /^S-1-5-21-\d+-\d+-\d+-(500|512|519)$/;

const godtattKonto = (sid: string, bruker: string): boolean =>
  sid === bruker || SYSTEMKONTOER.has(sid) || ADMINISTRATOR_I_DOMENE.test(sid);

// Rettighetene i FileSystemRights og de generelle rettighetene.
const SKRIVE_DATA = 0x2;
const LEGGE_TIL = 0x4;
const SKRIVE_UTVIDET = 0x10;
const SLETTE_INNHOLD = 0x40;
const SKRIVE_ATTRIBUTTER = 0x100;
const SLETTE = 0x10000;
const ENDRE_TILGANG = 0x40000;
const TA_EIERSKAP = 0x80000;
const ALT = 0x10000000;
const SKRIVE = 0x40000000;

/** Rettigheter som lar noen endre innholdet i datamappen eller tilgangen til den. */
const ENDRER_MAPPEN =
  SKRIVE_DATA | LEGGE_TIL | SKRIVE_UTVIDET | SLETTE_INNHOLD | SKRIVE_ATTRIBUTTER | SLETTE | ENDRE_TILGANG | TA_EIERSKAP | ALT | SKRIVE;
/** Rettigheter på en mappe over som lar noen flytte eller bytte ut mappen under, eller endre tilgangen. */
const FLYTTER_MAPPEN = SLETTE_INNHOLD | SLETTE | ENDRE_TILGANG | TA_EIERSKAP | ALT;

/**
 * Hvorfor mappene ikke er trygge, eller undefined. Den første mappen er datamappen. Der godtas ingen regler som lar andre
 * endre noe, heller ikke regler som bare gjelder innholdet (de arves av filene Leiv lager). Mappene over må ikke la andre
 * flytte eller slette mappen under, eller endre tilgangen. Rotmappen på en disk kan ikke flyttes, så der teller ikke sletting.
 */
export function vurderWindowstilgang(t: Windowstilgang, rotmapper: boolean[] = [], strenge: boolean[] = []): string | undefined {
  const [datamappe, ...over] = t.mapper;
  if (!datamappe) return "Leiv kunne ikke kontrollere tilgangen til mappen.";
  if (!godtattKonto(datamappe.eier, t.bruker)) return "den eies av en annen bruker.";
  const andre = (m: Mappetilgang, maske: number, medArv: boolean) =>
    m.regler.some((r) => r.tillat && (medArv || !r.bareArv) && (r.rettigheter & maske) !== 0 && !godtattKonto(r.sid, t.bruker));
  if (andre(datamappe, ENDRER_MAPPEN, true)) return "andre brukere kan endre innholdet i den.";
  // Mapper med en snarvei eller et koblingspunkt på veien: snarveien arver tilgangen herfra, så ingen andre får kunne
  // endre noe her. Ellers kunne de pekt snarveien til en annen mappe.
  for (const [i, m] of over.entries()) {
    if (strenge[i + 1] && (!godtattKonto(m.eier, t.bruker) || andre(m, ENDRER_MAPPEN, true))) {
      return "stien går gjennom en snarvei i en mappe der andre brukere kan gjøre endringer.";
    }
  }
  for (const [i, m] of over.entries()) {
    const maske = rotmapper[i + 1] ? FLYTTER_MAPPEN & ~SLETTE : FLYTTER_MAPPEN;
    if (!godtattKonto(m.eier, t.bruker) || andre(m, maske, false)) return "en annen bruker kan flytte den eller en mappe over den.";
  }
  return undefined;
}

/**
 * Skriptet får stiene i LEIV_TILGANG_STIER (én per linje) og programmet whoami.exe i LEIV_WHOAMI. Det skriver først
 * brukeren (fra whoami, som CSV), deretter én linje SDDL per sti. Bare SID-er og koder, ikke stiene, så svaret er det samme
 * uansett tegnsett.
 */
const SKRIPT = `$ErrorActionPreference = 'Stop'
& $env:LEIV_WHOAMI /user /fo csv /nh
foreach ($sti in ($env:LEIV_TILGANG_STIER -split "\`n")) { (Get-Acl -LiteralPath $sti).Sddl }
`;

const SID = /^S-1(?:-\d+)+$/;
const erSid = (v: unknown): v is string => typeof v === "string" && SID.test(v);

/** Kontoer SDDL skriver med to bokstaver. Kontoer i domenet får en SID med samme siste ledd (RID) som den ekte. */
const SDDL_KONTOER: Record<string, string> = {
  AA: "S-1-5-32-579", AC: "S-1-15-2-1", AN: "S-1-5-7", AO: "S-1-5-32-548", AU: "S-1-5-11", BA: "S-1-5-32-544",
  BG: "S-1-5-32-546", BO: "S-1-5-32-551", BU: "S-1-5-32-545", CD: "S-1-5-32-574", CG: "S-1-3-1", CO: "S-1-3-0",
  CY: "S-1-5-32-569", ED: "S-1-5-9", ER: "S-1-5-32-573", ES: "S-1-5-32-576", HA: "S-1-5-32-578", IS: "S-1-5-32-568",
  IU: "S-1-5-4", LS: "S-1-5-19", LU: "S-1-5-32-559", MU: "S-1-5-32-558", NO: "S-1-5-32-556", NS: "S-1-5-20",
  NU: "S-1-5-2", OW: "S-1-3-4", PO: "S-1-5-32-550", PS: "S-1-5-10", PU: "S-1-5-32-547", RA: "S-1-5-32-575",
  RC: "S-1-5-12", RD: "S-1-5-32-555", RE: "S-1-5-32-552", RM: "S-1-5-32-580", RU: "S-1-5-32-554", SO: "S-1-5-32-549",
  SS: "S-1-18-2", SU: "S-1-5-6", SY: "S-1-5-18", UD: "S-1-5-84-0-0-0-0-0", WD: "S-1-1-0", WR: "S-1-5-33",
};
const SDDL_DOMENEKONTOER: Record<string, number> = {
  LA: 500, LG: 501, DA: 512, DU: 513, DG: 514, DC: 515, DD: 516, CA: 517, SA: 518, EA: 519, PA: 520, RO: 498, CN: 522,
  AP: 525, KA: 526, EK: 527, RS: 553,
};
/** En konto Leiv ikke kjenner: regnes som en annen bruker. */
const UKJENT_KONTO = "S-1-0-0";

function sddlKonto(tekst: string): string {
  if (SID.test(tekst)) return tekst;
  if (SDDL_KONTOER[tekst]) return SDDL_KONTOER[tekst];
  if (SDDL_DOMENEKONTOER[tekst] !== undefined) return `S-1-5-21-0-0-0-${SDDL_DOMENEKONTOER[tekst]}`;
  if (/^[A-Z]{2}$/.test(tekst)) return UKJENT_KONTO;
  throw new Error("Uventet svar om tilgangen.");
}

/** Rettighetene SDDL skriver med to bokstaver. */
const SDDL_RETTIGHETER: Record<string, number> = {
  GA: ALT, GR: 0x80000000, GW: SKRIVE, GX: 0x20000000, RC: 0x20000, SD: SLETTE, WD: ENDRE_TILGANG, WO: TA_EIERSKAP,
  RP: 0x10, WP: 0x20, CC: 0x1, DC: 0x2, LC: 0x4, SW: 0x8, LO: 0x80, DT: 0x40, CR: 0x100,
  FA: 0x1f01ff, FR: 0x120089, FW: 0x120116, FX: 0x1200a0, KA: 0xf003f, KR: 0x20019, KW: 0x20006, KX: 0x20019,
  NR: 0x1, NW: 0x2, NX: 0x4,
};

function sddlRettigheter(tekst: string): number {
  if (/^0x[0-9a-f]{1,8}$/i.test(tekst)) return Number.parseInt(tekst.slice(2), 16) >>> 0;
  if (/^\d{1,10}$/.test(tekst)) return Number(tekst) >>> 0;
  if (!/^(?:[A-Z]{2})*$/.test(tekst)) throw new Error("Uventet svar om tilgangen.");
  let sum = 0;
  for (let i = 0; i < tekst.length; i += 2) {
    const verdi = SDDL_RETTIGHETER[tekst.slice(i, i + 2)];
    if (verdi === undefined) throw new Error("Uventet svar om tilgangen.");
    sum |= verdi;
  }
  return sum >>> 0;
}

/** Typer regler som gir tilgang, og som nekter. Andre typer (revisjon, etiketter) hører ikke hjemme i tilgangslisten. */
const TILLAT = new Set(["A", "OA", "XA", "ZA"]);
const NEKT = new Set(["D", "OD", "XD"]);

/**
 * Tolker SDDL-teksten for én mappe, som «O:S-1-5-21-…G:…D:PAI(A;OICI;FA;;;SY)(A;OICIIO;0x1301bf;;;AU)». Kaster hvis
 * teksten ikke har eier og tilgangsliste, eller har noe Leiv ikke forstår. Uten tilgangsliste («D:NO_ACCESS_CONTROL»)
 * har alle full tilgang.
 */
export function tolkSddl(sddl: string): Mappetilgang {
  const feil = () => new Error("Uventet svar om tilgangen.");
  const eier = /^O:(S-1(?:-\d+)+|[A-Z]{2})(?=G:|D:|S:|$)/.exec(sddl);
  if (!eier) throw feil();
  const d = sddl.search(/D:(?:P|AI|AR|NO_ACCESS_CONTROL)*(?:\(|S:|$)/);
  if (d < 0) throw feil();
  let i = d + 2;
  const flagg = /^(?:P|AI|AR|NO_ACCESS_CONTROL)*/.exec(sddl.slice(i))![0];
  i += flagg.length;
  const regler: Tilgangsregel[] = [];
  if (flagg.includes("NO_ACCESS_CONTROL")) regler.push({ sid: "S-1-1-0", rettigheter: ALT, tillat: true, bareArv: false });
  while (sddl[i] === "(") {
    // Betingede regler kan ha parenteser inni seg.
    let dybde = 0;
    let slutt = i;
    for (; slutt < sddl.length; slutt++) {
      if (sddl[slutt] === "(") dybde++;
      else if (sddl[slutt] === ")" && --dybde === 0) break;
    }
    if (dybde !== 0) throw feil();
    const felt = sddl.slice(i + 1, slutt).split(";");
    i = slutt + 1;
    if (felt.length < 6) throw feil();
    const [type, flaggene, rettigheter, , , konto] = felt as [string, string, string, string, string, string];
    if (!TILLAT.has(type) && !NEKT.has(type)) continue;
    if (!/^(?:[A-Z]{2})*$/.test(flaggene)) throw feil();
    const bareArv = (flaggene.match(/../g) ?? ([] as string[])).includes("IO");
    regler.push({ sid: sddlKonto(konto), rettigheter: sddlRettigheter(rettigheter), tillat: TILLAT.has(type), bareArv });
  }
  if (i < sddl.length && !sddl.startsWith("S:", i)) throw feil();
  return { eier: sddlKonto(eier[1]!), regler };
}

/** Tolker svaret fra skriptet: brukeren fra whoami og én linje SDDL per sti. Kaster hvis svaret ikke har riktig form. */
export function tolkWindowstilgang(tekst: string, antall: number): Windowstilgang {
  const linjer = tekst.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bruker = /,"?(S-1(?:-\d+)+)"?$/.exec(linjer[0] ?? "")?.[1];
  if (!erSid(bruker) || linjer.length !== antall + 1) throw new Error("Uventet svar om tilgangen.");
  return { bruker, mapper: linjer.slice(1).map(tolkSddl) };
}

/**
 * Hvor lenge PowerShell får på å lese tilgangen. Kortere enn fristen skrivebordsappen gir serveren ved oppstart
 * (`STARTFRIST_MS` i app/main.ts), så brukeren får vite hvorfor datamappen ikke kunne kontrolleres.
 */
export const TILGANG_TIDSGRENSE_MS = 15_000;

/** Leser eieren og tilgangslisten for stiene med Windows PowerShell (full sti, fra System32). Kaster ved feil. */
export function lesWindowstilgang(stier: string[]): Windowstilgang {
  if (!stier.length || stier.some((s) => /[\r\n]/.test(s))) throw new Error("Ugyldig sti.");
  const kodet = Buffer.from(SKRIPT, "utf16le").toString("base64");
  const ut = execFileSync(windowsprogram("powershell.exe"), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", kodet], {
    cwd: system32(),
    env: { ...process.env, LEIV_TILGANG_STIER: stier.join("\n"), LEIV_WHOAMI: windowsprogram("whoami.exe") },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: TILGANG_TIDSGRENSE_MS,
    windowsHide: true,
  });
  return tolkWindowstilgang(ut, stier.length);
}
