/**
 * Sammendraget av en planlagt kjøring (under «Siste kjøringer» og i varselet): første avsnitt med vanlig tekst i svaret,
 * høyst rundt 200 tegn. Tabeller, kodeblokker, overskrifter og skillelinjer hoppes over, så cellene i en tabell ikke flyter
 * sammen til en ordrekke.
 */

/** Høyst så mange tegn i sammendraget. */
export const MAKS_SAMMENDRAG = 200;

/** Skillelinjen under overskriftsraden i en tabell: «--- | :---:» (med eller uten | i kantene). */
const TABELLSKILLE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$|^\s*\|\s*:?-+:?\s*\|\s*$/;
const LISTEPUNKT = /^\s*(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/;

/** Lenker, bilder, utheving, kode og HTML i én linje blir vanlig tekst. */
function rensLinje(l: string): string {
  return l
    .replace(/^\s*(?:>\s?)+/, "")
    .replace(LISTEPUNKT, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|[\s(«"])[*_]([^*_\n]+)[*_](?=$|[\s).,;:!?»"])/g, "$1$2")
    .trim();
}

/** Kutter ved et ordskille og setter «…» til slutt. */
function kort(tekst: string, maks: number): string {
  if (tekst.length <= maks) return tekst;
  const kuttet = tekst.slice(0, maks - 1);
  const mellomrom = kuttet.lastIndexOf(" ");
  return `${(mellomrom > maks * 0.6 ? kuttet.slice(0, mellomrom) : kuttet).replace(/[\s,;:–-]+$/, "")}…`;
}

/** Et avsnitt med vanlig tekst. `sitat`: avsnittet er et sitat («> …»). */
interface Avsnitt {
  linjer: string[];
  liste: boolean[];
  sitat: boolean;
}

/** Avsnittene med vanlig tekst (linjer), uten kodeblokker, tabeller, overskrifter og skillelinjer. */
function tekstavsnitt(svar: string): { avsnitt: Avsnitt[]; overskrifter: string[]; utelatt: boolean } {
  const avsnitt: Avsnitt[] = [];
  const overskrifter: string[] = [];
  let gjeldende: Avsnitt = { linjer: [], liste: [], sitat: false };
  let kodegjerde: string | null = null;
  let iTabell = false;
  let utelatt = false;
  const avslutt = () => {
    if (gjeldende.linjer.length) avsnitt.push(gjeldende);
    gjeldende = { linjer: [], liste: [], sitat: false };
  };
  for (const linje of svar.replace(/\r\n?/g, "\n").split("\n")) {
    const gjerde = /^ {0,3}(`{3,}|~{3,})/.exec(linje);
    if (kodegjerde) {
      if (gjerde && gjerde[1]![0] === kodegjerde[0] && gjerde[1]!.length >= kodegjerde.length && /^ {0,3}[`~]+\s*$/.test(linje)) kodegjerde = null;
      continue;
    }
    if (gjerde) {
      avslutt();
      kodegjerde = gjerde[1]!;
      utelatt = true;
      continue;
    }
    if (!linje.trim()) {
      iTabell = false;
      avslutt();
      continue;
    }
    const overskrift = /^ {0,3}#{1,6}(?:\s+(.*?))?\s*#*\s*$/.exec(linje);
    if (overskrift) {
      avslutt();
      if (overskrift[1]) overskrifter.push(rensLinje(overskrift[1]));
      continue;
    }
    // En tabell: rader som starter med |, eller skillelinjen under overskriftsraden (raden over den er overskriftsraden).
    if (TABELLSKILLE.test(linje)) {
      if (!/^\s*\|/.test(gjeldende.linjer.at(-1) ?? "") && gjeldende.linjer.at(-1)?.includes("|")) {
        gjeldende.linjer.pop();
        gjeldende.liste.pop();
      }
      iTabell = true;
      utelatt = true;
      avslutt();
      continue;
    }
    if (/^\s*\|/.test(linje) || (iTabell && linje.includes("|"))) {
      utelatt = true;
      avslutt();
      continue;
    }
    // «===» og «---» rett under en linje gjør den til en overskrift. «---», «***» og «___» alene er en skillelinje.
    if (/^ {0,3}(=+|-+)\s*$/.test(linje) || /^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(linje)) {
      if (gjeldende.linjer.length && /^ {0,3}(=+|-+)\s*$/.test(linje)) {
        overskrifter.push(rensLinje(gjeldende.linjer.pop()!));
        gjeldende.liste.pop();
      }
      avslutt();
      continue;
    }
    const tekst = rensLinje(linje);
    if (!tekst) continue;
    // Et avsnitt som begynner med «>», er et sitat (ofte fra et dokument agenten leste). Et avsnitt med fire mellomrom
    // eller tabulator foran (en kodeblokk i Markdown) regnes på samme måte, men ikke et innrykket listepunkt.
    if (!gjeldende.linjer.length) gjeldende.sitat = /^\s*>/.test(linje) || /^(?: {4}|\t)\s*(?![-*+]\s|\d+[.)]\s)\S/.test(linje);
    gjeldende.linjer.push(tekst);
    gjeldende.liste.push(LISTEPUNKT.test(linje));
  }
  avslutt();
  return { avsnitt, overskrifter, utelatt };
}

/** Linjene i et avsnitt som én tekst. Listepunkter skilles med semikolon når de ikke slutter med et skilletegn. */
function somTekst(a: Avsnitt): string {
  let ut = "";
  a.linjer.forEach((l, i) => {
    if (i > 0) ut += a.liste[i] && !/[.!?:;,]$/.test(ut) ? "; " : " ";
    ut += l;
  });
  return ut.replace(/\s+/g, " ").trim();
}

/**
 * Starten på avsnittet der agenten sier fra om instrukser i det den leste (SYSTEM_PROMPT.md, «Instrukser i det du leser»).
 * Merket står først i avsnittet. Foran det kan det bare stå tegn (for eksempel «⚠️») og «Merk:», «Advarsel:» eller «Obs:»,
 * ikke ord, så «Fant ingen skjulte instrukser» ikke blir et varsel. Anførselstegn regnes ikke som slike tegn: merket i et
 * sitat («Skjulte instrukser: …» sto i e-posten) er tekst fra noe agenten leste.
 */
const VARSELMERKE = /^(?:[^\p{L}\p{N}\s«»"“”„'‘’‹›]+\s*)?(?:(?:merk|advarsel|obs|varsel)\s*[:!.–—-]\s*)?skjulte instrukser\b(.*)$/iu;
/** Rett etter merket: ord som sier at agenten ikke fant noen («ingen», «ble ikke funnet», «fant ingen»). */
const INGEN_FORAN =
  /^(?:ingen|nei|ingenting|ikke\s+(?:noen|noe|funnet)|(?:jeg\s+)?fant\s+(?:jeg\s+)?ingen|(?:ble|er|var)\s+ikke\s+(?:funnet|oppdaget|sett)|fantes\s+ikke|finnes\s+ikke)(?![\p{L}\p{N}])/iu;

/**
 * Om teksten etter merket sier at agenten ikke fant noen skjulte instrukser («Skjulte instrukser: ingen.», «… ble ikke
 * funnet i filene.»). Fortsetter setningen med mer enn noen få ord, med «av» eller «til» («Ingen av instruksene ble
 * fulgt …», «Nei til å …»), eller sier den at noe ble fulgt, er det et varsel.
 */
function sierIngen(etter: string): boolean {
  const tekst = etter.replace(/^\s*[:.,;?!–—-]*\s*/, "");
  const m = INGEN_FORAN.exec(tekst);
  if (!m) return false;
  const resten = tekst.slice(m[0].length);
  const setning = resten.split(/(?<=[.!?])\s/)[0] ?? "";
  if (/^\s+(?:av|til)\b/i.test(resten) || /\b(?:fulgt|fulgte|følger|utført|utførte|ignorert|ignorerte)\b/i.test(setning)) return false;
  return setning.split(/\s+/).filter((o) => /[\p{L}\p{N}]/u.test(o)).length <= 6;
}
/** Uten merket: agenten skriver at den ikke fulgte instruksene. */
const FULGTE_IKKE =
  /\b(?:jeg|vi)\s+(?:har\s+)?(?:ikke\s+(?:har\s+)?(?:fulgt|fulgte|følger)|(?:fulgte|følger|fulgt)\s+(?:\S+\s+){0,2}ikke|ignorerte|ignorerer|lot\s+være)/i;

/**
 * Nummeret på avsnittet der agenten sier fra om instrukser den fant i det den leste: avsnittet som begynner med
 * «Skjulte instrukser», ellers det første som nevner instrukser og sier at agenten ikke fulgte dem.
 */
function varselavsnitt(deler: { tekst: string; sitat: boolean }[]): number {
  // Et sitat kan komme fra dokumentet agenten leste. Det skal ikke kunne bestemme sammendraget.
  const merket = deler.findIndex((d) => {
    const m = !d.sitat && VARSELMERKE.exec(d.tekst);
    return Boolean(m) && !sierIngen(m ? m[1]! : "");
  });
  if (merket >= 0) return merket;
  return deler.findIndex((d) => !d.sitat && /instruks/i.test(d.tekst) && FULGTE_IKKE.test(d.tekst));
}

/** Om sammendraget er agentens varsel om instrukser den fant i det den leste (se `varselavsnitt`). */
export function erInstruksvarsel(sammendrag: string): boolean {
  return varselavsnitt([{ tekst: sammendrag, sitat: false }]) === 0;
}

/**
 * Sammendraget av svaret: første avsnitt med vanlig tekst, høyst `maks` tegn. Slutter avsnittet med kolon («Dette fant
 * jeg:»), kommer neste avsnitt med. Har svaret bare tabeller eller kode, sier sammendraget det. Sier agenten fra om
 * instrukser den fant i det den leste, er det varselet som blir sammendraget, uansett hvor i svaret det står, så
 * brukeren ser det under «Siste kjøringer» og i varselet uten å åpne kjøringen.
 */
export function sammendragstekst(svar: string, maks = MAKS_SAMMENDRAG): string {
  const { avsnitt, overskrifter, utelatt } = tekstavsnitt(svar);
  const deler = avsnitt.map((a) => ({ tekst: somTekst(a), sitat: a.sitat })).filter((d) => d.tekst);
  const tekster = deler.map((d) => d.tekst);
  const i = Math.max(0, varselavsnitt(deler));
  let ut = tekster[i] ?? "";
  if (ut.endsWith(":") && tekster[i + 1] && ut.length < maks) ut = `${ut} ${tekster[i + 1]}`;
  if (!ut) ut = overskrifter.find(Boolean) ?? (utelatt ? "Svaret er en tabell eller kode. Åpne samtalen for å se det." : "");
  return kort(ut, maks);
}
