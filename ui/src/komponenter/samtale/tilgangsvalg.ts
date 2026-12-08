/*
 * Tilgangen i en samtale («Spør først» eller «Full tilgang»), sett fra grensesnittet. Ren logikk uten React, så testene
 * kan lese den (test/ui-tilgangsvalg.test.ts).
 *
 * - Kontekst-panelet viser tilgangen og lar deg bytte den (KontekstPanel.tsx). Verktøy-bryterne er ikke tillatelser:
 *   de bestemmer bare hvilke verktøy Leiv kan bruke.
 * - Har du godkjent mange handlinger mens samtalen står i «Spør først», står én dempet linje under godkjenningskortet
 *   (Logg.tsx): først «Tillat alltid», så full tilgang som siste valg, og bare de valgene som hjelper for kortet som venter.
 *   Lukker du linjen, kommer den ikke igjen. Tallene lever i siden.
 */
import type { Alltidadvarsel, Tilgang } from "../../api";
import { harBlandetAlfabet, harForvekslingstegn, harUsynligeTegn } from "../../usynligetegn";
import type { TurDel } from "./typer";
import { erPersonvernkort } from "./personverntekst";
import { KOMMANDOGRENSER } from "./stegtekst";

/** Navnet på tilgangen, som i skrivefeltet og Innstillinger. */
export const TILGANGSNAVN: Record<Tilgang, string> = {
  "spor-forst": "Spør først",
  full: "Full tilgang",
};

/** Forklaringen i `title` på tilgangsraden i Kontekst. */
export const TILGANGSFORKLARING: Record<Tilgang, string> = {
  "spor-forst": "Leiv spør før den endrer filer eller kjører kommandoer.",
  full: "Leiv kan endre filer og kjøre kommandoer i arbeidsmappen uten å spørre.",
};

/**
 * Under listen i bekreftelsen «Gi Leiv full tilgang?» (skrivefeltet, Veiviser og Innstillinger). Forklar hva agenten kan gjøre med prosjektfilene.
 */
export const FULL_TILGANG_MERKNAD = "Leiv kan lese, endre og slette filer i arbeidsmappen uten å spørre. Velg en egen prosjektmappe med bare filene du vil jobbe med. Bruker du en skymodell, kan leverandøren motta innhold fra disse filene.";

/** ⓘ ved «Verktøy» i Kontekst. */
export const VERKTOY_FORKLARING = "Bryterne bestemmer hvilke verktøy Leiv kan bruke. Om Leiv spør før den bruker dem, bestemmer du under Tilgang.";

/** Linjen under «Tilgang» i Innstillinger › Mappe og tilgang. */
export const TILGANG_STANDARD_MERKNAD = "Gjelder nye samtaler. I en åpen samtale bytter du tilgang i skrivefeltet eller i Kontekst.";

/*
 * Med «Full tilgang» som standard er det lett å overse at en ny samtale har full tilgang, og at
 * knappen i skrivefeltet bare endrer samtalen som er åpen. Knappen har derfor teksten «Full tilgang» («Full» på smal
 * skjerm), menyen [+] sier hva valget gjelder, og en kort beskjed forklarer det når du går tilbake til «Spør først».
 * Ingen dialog.
 */

/** `title` på knappen «Full tilgang» i skrivefeltet (vises bare når samtalen har full tilgang). */
export const FULL_KNAPP_TITTEL = "Full tilgang gjelder bare denne samtalen. Klikk for å gå tilbake til Spør først.";
/** Navnet på knappen for skjermlesere. Begynner med teksten på knappen. */
export const FULL_KNAPP_NAVN = "Full tilgang i denne samtalen. Gå tilbake til Spør først";

/** Linjen under «Full tilgang» i [+]-menyen. Sier også hva nye samtaler starter med når standarden er full tilgang. */
export function tilgangGjelder(standard: Tilgang): string {
  return standard === "full" ? "Gjelder bare denne samtalen. Nye samtaler starter med full tilgang." : "Gjelder bare denne samtalen.";
}

/** Kort beskjed over skrivefeltet når du går tilbake til «Spør først» og standarden for nye samtaler er full tilgang. */
export const TILBAKE_TIL_SPOR_FORST = "Nå spør Leiv først i denne samtalen. Nye samtaler starter fortsatt med full tilgang. Det endrer du i Innstillinger.";

/**
 * Forslaget under godkjenningskortet, med bare de valgene som hjelper for kortet som venter (`forslagsvalg`). Det tryggere
 * valget står først: «Tillat alltid» under ⋯ på kortet gjelder bare det som går igjen. Full tilgang står sist, og lenken
 * «gi Leiv full tilgang» åpner bekreftelsen, som sier hva det betyr. ⋯ er en egen bit, så skjermlesere får «Flere valg»,
 * som er navnet på knappen.
 */
export type Forslagsbit = { tekst: string } | { meny: true } | { lenke: string };
export interface Forslagsvalg {
  /** «Tillat alltid» finnes på kortet som venter, og gjelder ikke et helt verktøy fra en kobling Leiv ikke har gått gjennom. */
  alltid: boolean;
  /** Full tilgang fjerner kortet som venter. */
  full: boolean;
  /** Kortet som venter, er en kommando i Leivs kommandoverktøy uten «Tillat alltid». Linjen sier da at den må godkjennes hver gang. */
  kommando?: true;
}

/**
 * At kommandoen på kortet må godkjennes hver gang. Står i linjen under et kommandokort uten «Tillat alltid», når du har
 * godkjent mange handlinger. I Leivs eget kommandoverktøy har nesten alle kommandoer valget (`alltidNokkelFor` i
 * src/agent/verktoy.ts), så linjen står bare når Leiv ikke kan huske valget, for eksempel uten arbeidsmappe.
 */
export const KOMMANDO_UTEN_ALLTID = "Denne kommandoen må godkjennes hver gang. Leiv kan ikke huske valget for den.";
/**
 * Kommandoverktøyet der «Tillat alltid» kan gjelde (STANDARDSKALL i src/agent/verktoy.ts): bare Leivs eget. Claude Codes
 * Bash, PowerShell og Monitor får aldri valget, så der forklarer ikke linjen noe om kommandoen.
 */
const ALLTID_KOMMANDOVERKTOY = new Set(["kjor_kommando", "mcp__leiv__kjor_kommando"]);

/*
 * «Tillat alltid» for en kommando som kan kjøre programmer (`alltidRisiko` på kortet, `KJORNOKKEL` i src/okter.ts). Første
 * gang du velger det i en samtale, viser kortet en advarsel med «Tillat alltid» og «Avbryt» (`KjorAlltidDialog` i
 * Logg.tsx). Har du bekreftet den, lagres senere valg i samme samtale uten ny advarsel. Har kommandoen en ekstra advarsel
 * (`KJOR_ALLTID_EKSTRA`), vises advarselen hver gang. Svaret har `bekreftetRisiko: true`, og uten det lagrer ikke
 * serveren valget. Bekreftelsen lever så lenge siden er åpen. Advarselen viser alltid hele kommandoen ordrett.
 */

/** Tittelen på advarselen. */
export const KJOR_ALLTID_TITTEL = "Tillate denne kommandoen alltid?";
/** Advarselen, ett avsnitt per linje. Den første linjen står uthevet. */
export const KJOR_ALLTID_ADVARSEL: readonly string[] = [
  "Kommandoen kan kjøre programmer og skript og endre og slette filer. Leiv kjører den i en sandkasse uten direkte tilgang til nettet.",
  "Agenten kan endre filene kommandoen kjører, så samme kommandoord kan gjøre noe annet neste gang uten at Leiv spør.",
  "Velg dette bare når du stoler på det agenten jobber med.",
  "Valget gjelder bare akkurat denne kommandoen, i denne samtalen og denne arbeidsmappen. Du kan fjerne det i Kontekst-panelet.",
];
/**
 * Den ekstra linjen for hver ekstra advarsel (`Alltidadvarsel` i src/agent/verktoy.ts). Hver linje sier hvorfor advarselen
 * kommer hver gang.
 */
export const KJOR_ALLTID_EKSTRA: Record<Alltidadvarsel, string> = {
  hemmeligheter: "Kommandoen bruker steder der det ligger passord eller nøkler.",
  tvil: "Leiv kan ikke se sikkert om kommandoen bruker steder der det ligger passord eller nøkler.",
  mappe: "Arbeidsmappen inneholder mapper med passord eller nøkler.",
  usynlig: "Kommandoen har tegn som ikke synes. De er vist som ⟨…⟩.",
  forveksling: "Kommandoen har tegn som ligner på tegn skallet bruker, som \\ eller ', men skallet leser dem som vanlige tegn. De har en stiplet ramme rundt seg.",
  alfabet: "Kommandoen inneholder tegn som ser ut som vanlige bokstaver eller tall, men som er andre tegn, for eksempel fra andre alfabeter. En nettadresse eller et filnavn kan da være annerledes enn det ser ut som. Tegnene har en stiplet ramme rundt seg.",
  mellomrom: "Kommandoen har mellomrom som er vanskelige å se på kortet. De er markert med ␣ og ⟨TAB⟩.",
  linjeskift: "Kommandoen slutter med \\. Noen skall leser det som at linjen fortsetter, og da gjør kommandoen noe annet enn det ser ut som. Linjeskift til slutt er vist som ⏎.",
  lang: "Kommandoen er lang eller har flere linjer. Les hele kommandoen i feltet over før du velger.",
};
/** Knappene i advarselen. */
export const KJOR_ALLTID_KNAPP = "Tillat alltid";
export const KJOR_ALLTID_AVBRYT = "Avbryt";
/** Navnet på feltet med hele kommandoen i advarselen, for skjermlesere. */
export const KJOR_ALLTID_KOMMANDO = "Kommandoen du tillater";

/**
 * Lengste kommando (i tegn) som står på én linje uten å kortes av på kortet. Den samme grensen som `LANG_KOMMANDO` i
 * src/agent/verktoy.ts (test/ui-tillat-alltid-advarsel.test.ts sjekker at de er like).
 */
export const LANG_KOMMANDO = KOMMANDOGRENSER.kort.maksTegn;

const kjorAlltidBekreftet = new Set<string>();

/** true når du har bekreftet advarselen i samtalen `oktId`. Uten samtale (ny samtale uten id) gjelder ingen bekreftelse. */
export function kjorAlltidErBekreftet(oktId: string | undefined): boolean {
  return Boolean(oktId) && kjorAlltidBekreftet.has(oktId!);
}

/** Husker at du har bekreftet advarselen i samtalen `oktId`. */
function bekreftKjorAlltid(oktId: string | undefined): void {
  if (oktId) kjorAlltidBekreftet.add(oktId);
}

/**
 * De ekstra advarslene for kortet `g`: dem serveren sendte (`alltidAdvarsler`), og i tillegg «usynlig», «forveksling»,
 * «alfabet», «mellomrom», «linjeskift» og «lang» ut fra kommandoen på kortet, så advarselen stemmer med det kortet viser. Bare for kort med `alltidRisiko`.
 */
export function kjorAlltidEkstra(g: { alltidRisiko?: true; alltidAdvarsler?: readonly string[]; input?: Record<string, unknown> }): Alltidadvarsel[] {
  if (g.alltidRisiko !== true) return [];
  const fra = new Set((g.alltidAdvarsler ?? []).filter((a): a is Alltidadvarsel => a in KJOR_ALLTID_EKSTRA));
  const kommando = typeof g.input?.kommando === "string" ? g.input.kommando : "";
  if (harUsynligeTegn(kommando)) fra.add("usynlig");
  if (harForvekslingstegn(kommando)) fra.add("forveksling");
  if (harBlandetAlfabet(kommando)) fra.add("alfabet");
  if (skjulteMellomrom(kommando)) fra.add("mellomrom");
  if (fortsetterLinjen(kommando)) fra.add("linjeskift");
  if (erLangKommando(kommando)) fra.add("lang");
  return (Object.keys(KJOR_ALLTID_EKSTRA) as Alltidadvarsel[]).filter((a) => fra.has(a));
}

/**
 * true når kommandoen har mellomrom kortet ikke viser slik de står: en tabulator, et mellomrom først på en linje
 * (`kommandotekst` i stegtekst.ts tar bort innrykket linjene har felles, så `rm -rf ola\` og ` *` på neste linje ser ut som
 * `rm -rf ola*`), et mellomrom sist på en linje (`rm a\ ` sletter filen «a », men står som `rm a\`) eller flere mellomrom
 * etter hverandre (der linjen brytes, ser en lang rekke mellomrom ut som et linjeskift). Nøkkelen er teksten tegn for tegn.
 * Den samme regelen som `skjulteMellomrom` i src/agent/verktoy.ts.
 */
export function skjulteMellomrom(kommando: string): boolean {
  return /\t/.test(kommando) || /(?:^|\n) /.test(kommando) || / (?=\r?\n|$)/.test(kommando) || / {2}/.test(kommando);
}

/**
 * true når kommandoen slutter med et oddetall \, alene eller fulgt av ett eller flere linjeskift (og eventuelt mellomrom).
 * Skallet leser \ og linjeskiftet som at linjen fortsetter: `rm -rf ~\` og et linjeskift sletter hjemmemappen. Uten
 * linjeskift leser dash og nyere bash \ til slutt som tegnet \, men bash 3.2 (/bin/sh på macOS), zsh (også når den er
 * /bin/sh), ksh og mksh tar det bort, og da sletter `rm -rf ola\` mappen «ola» og `rm -rf $HOME\` hjemmemappen. Kortet
 * (`kommandotekst` i stegtekst.ts) og advarselen viser linjeskiftene som ⏎. \ må stå rett før linjeskiftet: i
 * `rm -rf ola\` og \r\n beskytter \ tegnet \r, og linjen slutter ved \n. Den samme regelen som `fortsetterLinjen` i src/agent/verktoy.ts.
 */
export function fortsetterLinjen(kommando: string): boolean {
  return /(?<!\\)(?:\\\\)*\\(?:\n[ \t\n]*)?$/.test(kommando);
}

/**
 * true når kommandoen har flere linjer eller er lengre enn `LANG_KOMMANDO` tegn, uten tomme linjer og mellomrom først og
 * sist. Kortet viser «python3 skript.py\n» på én linje, så den er ikke lang. Den samme regelen som `erLangKommando` i
 * src/agent/verktoy.ts.
 */
export function erLangKommando(kommando: string): boolean {
  const kjerne = kommando.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  return kjerne.includes("\n") || kjerne.length > LANG_KOMMANDO;
}

/**
 * Kommandoen ordrett med mellomrom som ellers ikke synes: tabulatorer som ⟨TAB⟩, mellomrom først og sist på hver linje og
 * flere mellomrom etter hverandre som ␣ (se `skjulteMellomrom`). Linjeskift står, men slutter kommandoen med \ og linjeskift
 * (`fortsetterLinjen`), står linjeskiftene på slutten som ⏎, så de synes. Tegn som ikke synes, merkes ikke her
 * (`SynligTekst` og `medSynligeTegn` gjør det). Brukes i advarselen og i Kontekst-panelet, så de viser det samme.
 */
export function synligeMellomrom(kommando: string): string {
  return synligeMellomromBiter(kommando).map((b) => b.tekst).join("");
}

/**
 * Det samme som `synligeMellomrom`, delt i biter: kommandoens egne tegn, og merkene Leiv setter inn (␣, ⟨TAB⟩ og ⏎) med
 * `merke`. `fra` er hvor biten starter i kommandoen, så rammen for tegn som ligner på andre (`forvekslingstreff`) kan
 * regnes ut for hele kommandoen. Advarselen setter en ramme rundt slike tegn, men ikke rundt merkene.
 */
export function synligeMellomromBiter(kommando: string): { tekst: string; merke?: true; fra: number }[] {
  // Først tegn for tegn (merkene hele), så halen, så bitene slått sammen.
  const deler: { tekst: string; merke?: true; fra: number }[] = [];
  for (const m of kommando.matchAll(/\t| +|[^\t ]/g)) {
    const del = m[0];
    if (del === "\t") deler.push({ tekst: "⟨TAB⟩", merke: true, fra: m.index });
    else if (!del.startsWith(" ")) deler.push({ tekst: del, fra: m.index });
    else {
      const foran = kommando[m.index - 1];
      const etter = kommando.slice(m.index + del.length);
      const skjult = foran === undefined || foran === "\n" || del.length > 1 || etter === "" || /^\r?\n/.test(etter);
      // En løkke, ikke push(...): med svært mange mellomrom etter hverandre blir det for mange argumenter.
      if (skjult) for (let j = 0; j < del.length; j++) deler.push({ tekst: "␣", merke: true, fra: m.index + j });
      else deler.push({ tekst: del, fra: m.index });
    }
  }
  // Slutter kommandoen med \ og linjeskift, står linjeskiftene i halen (␣, ⟨TAB⟩ og \n) som ⏎ (`fortsetterLinjen`).
  if (fortsetterLinjen(kommando)) {
    for (let i = deler.length - 1; i >= 0; i--) {
      const d = deler[i]!;
      if (d.tekst === "\n") deler[i] = { tekst: "⏎", merke: true, fra: d.fra };
      else if (!d.merke) break;
    }
  }
  const ut: { tekst: string; merke?: true; fra: number }[] = [];
  for (const d of deler) {
    const siste = ut[ut.length - 1];
    if (siste && Boolean(siste.merke) === Boolean(d.merke)) siste.tekst += d.tekst;
    else ut.push({ ...d });
  }
  return ut.length ? ut : [{ tekst: "", fra: 0 }];
}

/** Linjene i advarselen for kortet `g`: de ekstra linjene først (`KJOR_ALLTID_EKSTRA`), så `KJOR_ALLTID_ADVARSEL`. */
export function kjorAlltidLinjer(g: Parameters<typeof kjorAlltidEkstra>[0]): { ekstra: string[]; vanlige: readonly string[] } {
  return { ekstra: kjorAlltidEkstra(g).map((a) => KJOR_ALLTID_EKSTRA[a]), vanlige: KJOR_ALLTID_ADVARSEL };
}

/**
 * Hva «Tillat alltid» på kortet `g` gjør i samtalen `oktId`: «advar» (vis advarselen først), «bekreftet» (send svaret med
 * `bekreftetRisiko`, du har bekreftet advarselen før i samtalen) eller «vanlig» (ingen advarsel, kortet har ikke
 * `alltidRisiko`). Et kort med en ekstra advarsel (`kjorAlltidEkstra`) gir alltid «advar».
 */
export function kjorAlltidSteg(g: Parameters<typeof kjorAlltidEkstra>[0], oktId: string | undefined): "advar" | "bekreftet" | "vanlig" {
  if (g.alltidRisiko !== true) return "vanlig";
  if (kjorAlltidEkstra(g).length) return "advar";
  return kjorAlltidErBekreftet(oktId) ? "bekreftet" : "advar";
}

/**
 * Du har trykket «Tillat alltid» i advarselen for kortet `g`. Bekreftelsen gjelder resten av samtalen, men ikke for kort med
 * en ekstra advarsel: da vises advarselen hver gang.
 */
export function kjorAlltidGodtatt(g: Parameters<typeof kjorAlltidEkstra>[0], oktId: string | undefined): void {
  if (!kjorAlltidEkstra(g).length) bekreftKjorAlltid(oktId);
}
export const MENY_TEGN = "⋯";
export const MENY_NAVN = "Flere valg";
export const FORSLAG_LENKE = "gi Leiv full tilgang";

/** Bitene i linjen. Tom liste: ingen av valgene hjelper, og linjen vises ikke. */
export function forslagsbiter(v: Forslagsvalg): Forslagsbit[] {
  const lenke = { lenke: FORSLAG_LENKE };
  if (v.kommando && !v.alltid) {
    const forklaring = { tekst: `Mange spørsmål? ${KOMMANDO_UTEN_ALLTID}` };
    return v.full ? [{ tekst: `${forklaring.tekst} Du kan også ` }, lenke, { tekst: "." }] : [forklaring];
  }
  if (v.alltid && v.full) return [{ tekst: "Mange spørsmål? Velg «Tillat alltid» under " }, { meny: true }, { tekst: " for det som går igjen, eller " }, lenke, { tekst: "." }];
  if (v.alltid) return [{ tekst: "Mange spørsmål? Velg «Tillat alltid» under " }, { meny: true }, { tekst: " for det som går igjen." }];
  if (v.full) return [{ tekst: "Mange spørsmål? Du kan " }, lenke, { tekst: " i denne samtalen." }];
  return [];
}

/** Linjen som tekst, slik den ser ut. */
export const forslagstekst = (v: Forslagsvalg): string =>
  forslagsbiter(v)
    .map((b) => ("tekst" in b ? b.tekst : "lenke" in b ? b.lenke : MENY_TEGN))
    .join("");

/** Forslaget vises når du har godkjent så mange handlinger i samme tur … */
export const FORSLAG_ETTER_TUR = 3;
/** … eller så mange i samtalen. */
export const FORSLAG_ETTER_SAMTALE = 5;

/** Det motsatte valget, det «Bytt» gir. Full tilgang krever fortsatt bekreftelsen «Gi Leiv full tilgang?». */
export const annenTilgang = (t: Tilgang): Tilgang => (t === "full" ? "spor-forst" : "full");

/**
 * Om linjen «Mange spørsmål? …» skal vises: bare i «Spør først», bare mens et kort venter på svar, og bare når du har
 * godkjent minst `FORSLAG_ETTER_TUR` handlinger i turen eller `FORSLAG_ETTER_SAMTALE` i samtalen, og ikke har lukket den.
 * Aldri i en case (`iCase`): der øver du på å lese kortene. Du kan fortsatt bytte selv i [+].
 */
export function visForslag(v: { tilgang: Tilgang; iTuren: number; iSamtalen: number; venter: boolean; lukket: boolean; iCase?: boolean }): boolean {
  if (v.iCase || v.tilgang !== "spor-forst" || !v.venter || v.lukket) return false;
  return v.iTuren >= FORSLAG_ETTER_TUR || v.iSamtalen >= FORSLAG_ETTER_SAMTALE;
}

type Svar = "ja" | "nei" | "alltid";

/**
 * Godkjenninger i en tur: kort serveren har merket som tillatt, og kort du har svart «Tillat» eller «Tillat alltid» på
 * her (før serveren har svart). Hvert kort telles én gang.
 */
export function godkjentITuren(deler: readonly TurDel[], besvart?: ReadonlyMap<string, Svar>): number {
  const ider = new Set<string>();
  // «Sende til sky?» telles ikke: full tilgang fjerner ikke det kortet (personverntekst.ts).
  const personvern = new Set(deler.flatMap((d) => (d.type === "godkjenning" && erPersonvernkort(d.foresporsel) ? [d.foresporsel.id] : [])));
  for (const d of deler) if (d.type === "godkjenning" && d.foresporsel.besvart && d.foresporsel.godkjent) ider.add(d.foresporsel.id);
  for (const [id, s] of besvart ?? []) if (s !== "nei") ider.add(id);
  for (const id of personvern) ider.delete(id);
  return ider.size;
}

/**
 * Hvilke valg linjen kan nevne for kortene som venter. «Sende til sky?» regnes ikke med: full tilgang fjerner ikke det
 * kortet, og det har ikke «Tillat alltid». «Tillat alltid» bare når et kort har valget (`alltid` ikke false)
 * og ingen av dem kommer fra en kobling Leiv ikke har gått gjennom: der gjør valget hele verktøyet fritt. Full tilgang bare
 * når den fjerner et kort som venter (ikke sending og annet som alltid krever et menneske, `full: false`). `kommando`: et
 * kommandokort fra Leivs kommandoverktøy uten «Tillat alltid» venter (`KOMMANDO_UTEN_ALLTID`).
 */
export function forslagsvalg(deler: readonly TurDel[]): Forslagsvalg {
  const ventende = deler.flatMap((d) => (d.type === "godkjenning" && !d.foresporsel.besvart && !erPersonvernkort(d.foresporsel) ? [d.foresporsel] : []));
  const kommando = ventende.some((f) => f.alltid === false && ALLTID_KOMMANDOVERKTOY.has(f.navn));
  return {
    alltid: ventende.some((f) => f.alltid !== false) && !ventende.some((f) => f.ukjentKobling === true),
    full: ventende.some((f) => f.full !== false),
    ...(kommando ? { kommando: true as const } : {}),
  };
}

/* ---------- Tall per samtale (lever så lenge siden er åpen) ---------- */

const godkjentISamtalen = new Map<string, number>();

/** Teller én godkjenning i samtalen. Gir det nye tallet. */
export function tellGodkjenning(oktId: string): number {
  const n = (godkjentISamtalen.get(oktId) ?? 0) + 1;
  godkjentISamtalen.set(oktId, n);
  return n;
}

/** Hvor mange handlinger du har godkjent i samtalen siden siden ble åpnet. */
export function antallGodkjent(oktId: string): number {
  return godkjentISamtalen.get(oktId) ?? 0;
}

/* ---------- Lukket forslag (gjelder alle samtaler) ---------- */

export const FORSLAG_LAGRINGSNOKKEL = "leiv-forslag-full-tilgang";
let lukketHer = false;

/** Om du har lukket forslaget. Lagringen kan mangle (privat modus): da gjelder det så lenge siden er åpen. */
export function forslagLukket(): boolean {
  if (lukketHer) return true;
  try {
    return localStorage.getItem(FORSLAG_LAGRINGSNOKKEL) === "lukket";
  } catch {
    return false;
  }
}

/** Lukker forslaget for godt. */
export function lukkForslag(): void {
  lukketHer = true;
  try {
    localStorage.setItem(FORSLAG_LAGRINGSNOKKEL, "lukket");
  } catch {
    // Privat modus eller blokkert lagring: gjelder bare så lenge siden er åpen.
  }
}

/** Bare for tester. */
export function nullstillForslag(): void {
  lukketHer = false;
  godkjentISamtalen.clear();
  kjorAlltidBekreftet.clear();
}
