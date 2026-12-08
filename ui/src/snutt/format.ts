/* =====================================================================
   Snuttformat 1 – typene, valider(), lesetid() og PRIMITIVTYPER.
   Ren TS uten DOM: brukes av motoren, spilleren, testene og skriptene (scripts/snutt-valider.mjs).
   Tider: sekunder. I en scene regnet fra scenens start. Mål: scenepunkter (sp), 1920 × 1080.
   Nøkler uten æøå. Tekster med æøå. En nøkkel som heter nøyaktig "//" er en kommentar og ignoreres.
   Endrer du typene, endrer du også beskrivelsen i skjema.ts og kjører
   `npx tsx scripts/lag-snutt-skjema.mjs` (skriver kurs/snutt.schema.json) i samme endring.

   Indeksering av ankere:
   - Ankere som svarer til et nummer brukeren ser, bruker det synlige nummeret og er enerbaserte:
     kodeeditorens og terminalens `linje:N`, regnearkets `rad:N` (rad 1 er overskriftene), dokumentets
     `blokk:N` når `avsnittsnummer` er på (`blokk:4` = ¶4), og `steg:N` i regielementet `steg` (tallet i sirkelen).
     ¶-nummeret i ankeret er det dokumentet har ved scenestart: slettes et helt avsnitt, rykker tallene under
     opp, men ankerne følger blokkene.
   - Alle andre lister er nullbaserte: `treff:N`, `samtale:N`, `oppgave:N`, `kjoring:N`, `avsnitt:N`,
     `tabell.rad:N`, `blokk:N` uten avsnittsnummer, `lenke:N`, `ledd:N`, `avtale:N`, verktøylinjens `steg:N` osv.
     Filer har navnet som anker (`fil:analyse.py`), ikke et nummer.
   - Felt som ikke er ankere, følger lista de peker inn i: `rull.tilBlokk` er indeksen i `blokker` (fra 0),
     `rull.tilRad` er radnummeret i arket og `rull.tilLinje` linjenummeret i `kode`.

   Historikk: meldinger, steg, godkjenninger og alt annet inne i et element som har `t` <= 0, står ferdig
   fra scenestart, uten animasjon (for eksempel en samtale som fortsetter etter et tidshopp).
   ===================================================================== */

/* valider() står i valider.ts (egen bit i nettleseren), men hentes herfra som før. */
export { meldingTilTekst, valider } from "./valider";
import { beskriv, handling } from "../komponenter/samtale/stegtekst";

export type Sek = number;
export type Kurve = "lin" | "sine" | "cubic" | "ut" | "utmyk" | "mjuk" | "inn" | "pop";
/** Navngitt plass (se PLASSER nederst) eller egen boks [x, y, bredde, høyde] i sp. */
export type Plass = "hel" | "vindu" | "midt" | "venstre" | "hoyre" | "topp" | "under-topp" | [number, number, number, number];
/** Ankernavn, f.eks. «app.godkjenning.tillat», «ark.celle:E2». */
export type Anker = string;
export type Sted = "lokal" | "sky";
export type Merke = "hake" | "kryss" | "tom" | "punkt";
export type Fargerolle = "primar" | "dempet" | "ok" | "varsel" | "signal";
/** Navnet på et ikon i ui/src/komponenter/Ikoner.tsx uten «Ikon» («Las», «Sky», «Chip», «Slett» …), eller «logo». */
export type Ikonnavn = string;

/* ---------- Snutten ---------- */
export interface Snutt {
  /** Valgfri, for redigeringsprogrammer: «./snutt.schema.json». Ignoreres. */
  $schema?: string;
  format: 1;
  /** = filnavnet uten .json. ^[a-z0-9][a-z0-9-]{2,79}$ */
  id: string;
  /** Det brukeren lærer, 2–6 ord, ≤ 48 tegn. Samme tittel som i modulen. */
  tittel: string;
  /** Én setning, ≤ 140 tegn. Vises i modullisten og i title. */
  beskrivelse: string;
  /** 60–120 s (feil utenfor). Under 70 s gir advarsel. */
  varighet: Sek;
  /** Standard true: personer, saker og tall er oppdiktet. */
  fiktiv?: boolean;
  /** Bildet før start. Standard: slutten av tittelkortet − 0,5 s. */
  plakat?: Sek;
  /** 3–4 kapitler (feil utenfor 2–5, advarsel for 2 og 5). Global tid. Første starter på 0. */
  kapitler: Kapittel[];
  scener: Scene[];
  /** Fylles ut når snutten er faktasjekket (påkrevd før snutten godkjennes). */
  kontrollert?: { dato: string; leiv: string; av: string };
}

export interface Kapittel {
  start: Sek;
  /** 1–4 ord, ≤ 32 tegn. */
  tittel: string;
  /** Tidspunktet som vises i stillbildemodus. Standard: midt i siste bildetekst i kapitlet. */
  stillbilde?: Sek;
}

export interface Scene {
  id: string;
  /** Global start. Utelatt = rett etter forrige scene. */
  start?: Sek;
  varighet: Sek;
  /** «flate» = var(--bg). «natt» = natthimmel (bare tittel- og sluttkort). Standard «flate». */
  bakgrunn?: "flate" | "natt";
  /** Overgangen inn i scenen. Standard: gardin 0,8 s mellom natt og flate, ellers via 0,4 s. */
  overgang?: Overgang;
  /** Bildebeskrivelse til tekstversjonen. ≤ 180 tegn per bit. */
  alt: string | { t: Sek; tekst: string }[];
  kamera?: Kameranokkel[];
  peker?: Pekernokkel[];
  /** Hvor pekeren tones inn og reiser fra ved første nøkkel. Uten den tones pekeren inn ved første mål. */
  pekerStart?: [number, number];
  elementer: Element[];
}

export interface Overgang {
  type: "kutt" | "ton" | "via" | "skyv" | "gardin";
  varighet?: Sek;
}

/** Kameraet har denne verdien ved t. Bevegelsen fra forrige nøkkel bruker denne nøkkelens kurve (standard cubic). */
export interface Kameranokkel {
  t: Sek;
  mal?: Anker;
  fokus?: [number, number];
  /** 1–1,6 (feil utenfor), over 1,4 gir advarsel. Standard 1. */
  zoom?: number;
  kurve?: Kurve;
  /**
   * Hvor målet (eller fokus) står i bildet. «scene» (standard): midt i scenen (y 540). «flate»: midt i flaten over
   * bildetekstsonen (y 472, som smal visning), så det som står under målet ikke havner bak bildeteksten.
   */
  midt?: "scene" | "flate";
}

/**
 * Pekeren er ved målet ved t. Med klikk er t selve klikket (pekeren kom fram 0,25 s før).
 * Uten `handling` svever pekeren over målet (svevefarge, og `tips` vises etter 0,5 s).
 * Pekeren er usynlig fra scenestart til første nøkkel. Den tones inn ved første nøkkel som går til et mål:
 * i `pekerStart` når scenen har det (og reiser derfra), ellers rett ved første mål. `vis` og `skjul` krever ingen reisetid.
 */
export interface Pekernokkel {
  t: Sek;
  mal?: Anker;
  punkt?: [number, number];
  forskyvning?: [number, number];
  handling?: "klikk" | "dobbeltklikk" | "grip" | "slipp" | "vis" | "skjul";
  /** Verktøytips ved pekeren, som appens title («Sky – sendes til Anthropic»). Står til neste nøkkel. */
  tips?: string;
  /** Ved «grip»: filkortet som dras med til «slipp». `antall` > 1 gir en bunke med tall. */
  objekt?: { fil: string; antall?: number };
}

/* ---------- Felles for alle elementer ---------- */
export interface Felles {
  /** Unik i scenen (i Leiv-vinduet: unik i vinduet). Trengs for ankere. */
  id?: string;
  fra?: Sek;
  til?: Sek;
  inn?: Bevegelse | "ingen";
  ut?: Bevegelse | "ingen";
  plass?: Plass;
  lag?: number;
  /**
   * Flytter og skalerer elementet til en ny plass (bare transform, innholdet re-layoutes ikke).
   * `t` er når bevegelsen starter, og den varer `varighet` (standard 0,8 s). Elementet skaleres uniformt
   * (samme skala i begge retninger) og midtstilles i målboksen.
   */
  flytt?: { t: Sek; plass: Plass; varighet?: Sek; kurve?: Kurve }[];
}

export interface Bevegelse {
  type: "ton" | "glid" | "loft" | "skaler" | "tegn";
  varighet?: Sek;
  side?: "under" | "over" | "venstre" | "hoyre";
  avstand?: number;
  kurve?: Kurve;
}

export type Element =
  | Tittelkort | Sluttkort | Personkort | Tidshopp | Bildetekst | Utsagn | Tekst | Ikon | Kort | Steg | Sjekkliste | Stempel | Gruppe
  | LeivVindu | Appvindu
  | Dokument | Artikkel | Tabell | Regneark | Innboks | Epost | Kalender | Mappe
  | Kodeeditor | Terminal | Diagram
  | Varsel | Lovkort
  | Utheving | Pil;

/* ---------- Rammer og tekst ---------- */

/** Natthimmel, overtittel («4 · Personvern og modellvalg · Film 1 av 2» fra spilleren) og tittel. 4–5 s. */
export interface Tittelkort extends Felles {
  type: "tittelkort";
  /** Standard: fra spilleren. Ved eksport: --overtittel. */
  overtittel?: string;
  /** Standard: fra spilleren («Film 1 av 2»). Ved eksport: --teller. */
  teller?: string;
  tittel: string;        // ≤ 48 tegn
  undertittel?: string;  // ≤ 70 tegn
}

/** Avslutning på natthimmel. Minst 6 s, og minst 0,9 s + lesetid for tekst + oppfordring. */
export interface Sluttkort extends Felles {
  type: "sluttkort";
  tekst: string;          // nøkkelsetningen, ≤ 12 ord
  /** Standard «Prøv selv i øvelsen.». Tom streng = ingen (film 1–3 i modul 12). */
  oppfordring?: string;
  punkter?: string[];     // 0–3, ≤ 6 ord hver
}

/**
 * Brikke øverst til venstre i første scene: initialer, navn, rolle og «(oppdiktet)». Ca. 3 s. Standardplassen er
 * [96, 56, 1000, 112]. Med `plass` står kortet der i stedet (til venstre i boksen), for eksempel over tom flate.
 */
export interface Personkort extends Felles {
  type: "personkort";
  navn: string;           // en av de faste, oppdiktede personene (kurs/README.md)
  rolle: string;          // «Utvalgssekretær, Fjordvik kommune»
}

/** Tidshopp: stor tekst («Tirsdag 07.30», «Tre måneder senere»), klokke med visere som går fram når `klokke` er gitt. */
export interface Tidshopp extends Felles {
  type: "tidshopp";
  tekst: string;
  klokke?: { fra: string; til: string };
}

/**
 * Diskret stempel: «UTKAST» eller «✓ Kontrollert». Uten `mal` står det midt i plassen og blir så bredt som teksten.
 * Med `mal` følger det ankeret, og `side` sier hvor: «hjorne» (standard) over ankerets øvre høyre hjørne, «inni»
 * innenfor det øvre høyre hjørnet (12 sp inn), «over» og «under» midt over eller under ankeret, «hoyre» og «venstre»
 * ved siden av (midt på høyden). Bruk «hoyre» på celler og markeringer, så stempelet ikke dekker det som er kontrollert.
 */
export interface Stempel extends Felles {
  type: "stempel";
  tekst: string;
  mal?: Anker;
  side?: "hjorne" | "inni" | "over" | "under" | "hoyre" | "venstre";
  farge?: "dempet" | "ok";
}

/** Teksten nederst. Én om gangen. ≤ 14 ord og ≤ 90 tegn, hel setning med punktum. */
export interface Bildetekst extends Felles {
  type: "bildetekst";
  tekst: string;
}

/** Stort utsagn midt i bildet. ≤ 8 ord (+ under ≤ 14 ord). */
export interface Utsagn extends Felles {
  type: "utsagn";
  etikett?: string;
  tekst: string;
  under?: string;
  bakgrunn?: "flate" | "slor";
  ordForOrd?: boolean;
}

export interface Tekst extends Felles {
  type: "tekst";
  tekst: string;
  stil?: "etikett" | "tittel" | "under" | "brodtekst" | "mono" | "tall";
  justering?: "venstre" | "midt" | "hoyre";
}

export interface Ikon extends Felles {
  type: "ikon";
  navn: Ikonnavn;
  storrelse?: number;     // sp, standard 96
  farge?: Fargerolle;
  tekst?: string;
}

/** Lite kort: casekort, lapp, merknad eller dagkort i en montasje. */
export interface Kort extends Felles {
  type: "kort";
  /** «lapp» = gul lapp, vippet −2° (unntak fra rotasjonsregelen). «merknad» = dempet kort med ⓘ. */
  stil?: "standard" | "lapp" | "merknad";
  etikett?: string;       // ≤ 3 ord, versaler i visningen («CASE», «MANDAG»)
  ikon?: Ikonnavn;
  tittel: string;         // ≤ 8 ord
  tekst?: string;         // ≤ 20 ord
}

/** Nummererte steg (2–5). Aktivt steg fremheves, ferdige får hake. */
/** Nummererte steg. Ankere: steg:N, med tallet som vises (fra 1). `indeks` i aktiv og ferdig er plassen i `punkter` (fra 0). */
export interface Steg extends Felles {
  type: "steg";
  punkter: string[];      // ≤ 6 ord hver
  aktiv?: { t: Sek; indeks: number }[];
  ferdig?: { t: Sek; indeks: number }[];
  retning?: "kolonne" | "rad";
  /** «liten»: mindre sirkler og tekst (en rad med tre steg er om lag 120 sp høy), for steg over eller ved et vindu. */
  storrelse?: "normal" | "liten";
}

/** Liste med haker/kryss som tegnes én og én. */
export interface Sjekkliste extends Felles {
  type: "sjekkliste";
  tittel?: string;
  punkter: { t: Sek; tekst: string; merke: Merke }[];
}

export interface Gruppe extends Felles {
  type: "gruppe";
  retning?: "rad" | "kolonne";
  mellomrom?: number;
  justering?: "start" | "midt" | "slutt";
  barn: Element[];
}

/* ---------- Leiv-vinduet ---------- */

export interface Modellvalg {
  /** Navnet fra modellkatalogen: «Claude Sonnet 5.5», «Claude Opus 5.5», «GPT-6.2 Sol», «Qwen3 8B», «NB Borealis 4B». */
  navn: string;
  sted: Sted;
  /** Hvordan modellen kjøres. Standard: «claude-code» for Claude-navn, «codex» for GPT-navn, «ollama» for lokale. */
  via?: "claude-code" | "codex" | "api" | "ollama" | "lmstudio";
  /** Mottakeren i «Sky – sendes til …». Standard utledet: Anthropic, OpenAI, Google, Mistral AI, OpenRouter. */
  mottaker?: string;
  /**
   * Teksten etter navnet på knappen i skrivefeltet, dempet og med «·» foran, som i appen (`.kp-modelltillegg`):
   * nivået («Høy»), eller «Ultracode»/«Ultra» når bryteren er på. Uten: bare navnet (modellen har ikke styrke).
   * Et valg under «Styrke» i modellvelgeren bytter tillegget selv. Ellers byttes det med skrivehendelsen «modell».
   */
  tillegg?: string;
}

export interface LeivVindu extends Felles {
  type: "leivVindu";
  /** app-px → sp, standard 1,6. Mindre (1,0–1,4) når vinduet står i «venstre»/«hoyre». */
  skala?: number;
  sidepanel?: false | Sidepanel;
  visninger: Visningsnokkel[];
  popovere?: Popover[];
  panel?: Kontekstpanel[];
}

/**
 * Sidepanelet. Ankere: sidepanel.<menypunkt>, sidepanel.prosjekt:<navn>, sidepanel.nyttProsjekt (+ ved «Prosjekter»),
 * sidepanel.samtale:N og sidepanel.planlagt:N. `samtale:N` og `planlagt:N` teller radene som vises ved tidspunktet:
 * `samtale:0` er den øverste synlige samtalen, også når en ny samtale dukker opp over den senere.
 */
/**
 * Status på en rad i sidepanelet, som i appen: spinner («arbeider») eller rød prikk («venter»). Fast for hele scenen,
 * eller over tid: `[{ "t": 49, "til": 62, "verdi": "arbeider" }]` (uten `til`: til scenen slutter).
 */
export type Radstatus = "arbeider" | "venter" | { t: Sek; til?: Sek; verdi: "arbeider" | "venter" }[];

export interface Sidepanel {
  /**
   * Med t dukker prosjektet opp ved t. `status` som i appen (App.tsx): spinner mens en samtale i prosjektet arbeider,
   * rød prikk mens en venter på brukeren.
   */
  prosjekter?: (string | { navn: string; t?: Sek; status?: Radstatus })[];
  /** Nyeste først. Med t dukker samtalen opp øverst ved t. */
  samtaler?: { tittel: string; t?: Sek; status?: Radstatus }[];
  /**
   * «Planlagte kjøringer». true = bare overskriften (sammenfoldet). En liste = gruppen er åpen og viser én rad per
   * kjøring, som i appen. Valgt rad: `aktiv: "planlagt:N"`. Standard false.
   */
  planlagte?: boolean | { tittel: string; t?: Sek }[];
  /** Nordlysprikk ved Innstillinger. Standard true. */
  borealis?: boolean;
}
export type Menypunkt = "ny" | "sok" | "planlagt" | "koblinger" | "ferdigheter" | "lovsok" | "sprakvask" | "laer" | "om" | "innstillinger";

export interface Visningsnokkel {
  fra: Sek;
  overgang?: "kutt" | "via" | "skyv";
  /** Valgt rad i sidepanelet: menypunkt, «prosjekt:Navn», «samtale:N» eller «planlagt:N» (N teller synlige rader). */
  aktiv?: Menypunkt | string;
  visning: Visning;
}
export type Visning = Forside | Samtale | LovsokSide | SprakvaskSide | PlanlagtSide | KoblingerSide | FerdigheterSide | ProsjektSide;

export interface Skrivefelt {
  plassholder?: string;     // standard «Skriv et oppdrag …»
  modell?: Modellvalg;      // standard { navn: "Claude Sonnet 5.5", sted: "sky", via: "claude-code" }
  mappe?: string;           // standard «Leiv». Bytt med skrivehendelsen «mappe».
  fullTilgang?: boolean;    // rødt merke i raden fra start
  hendelser?: Skrivehendelse[];
}
export type Snarvei = "Skriv" | "Oppsummer" | "Referat" | "Lovverk" | "Nynorsk";
export type Skrivehendelse =
  | { type: "skriv"; t: Sek; tekst: string; fart?: number }
  | { type: "slett"; t: Sek; antall: number; fart?: number }
  /** Markerer `fra` i teksten og skriver `til` over (retting av et ord). Tom `til` sletter utdraget. */
  | { type: "erstatt"; t: Sek; fra: string; til: string; fart?: number }
  | { type: "filvelger"; t: Sek; til: Sek; filer: string[]; valgt?: number }
  | { type: "ferdighetsvelger"; t: Sek; til: Sek; ferdigheter: string[]; valgt?: number }
  | { type: "vedlegg"; t: Sek; fil: string; storrelse?: string }
  | { type: "ferdighet"; t: Sek; navn: string }
  /** Bare på forsiden: velger snarveien, legger ferdighetsbrikken og starteksten i feltet (som appen). */
  | { type: "snarvei"; t: Sek; navn: Snarvei }
  /** Slippsonen «Slipp for å legge ved» (+ «Sendes til <mottaker>» med skymodell). */
  | { type: "slippsone"; t: Sek; til: Sek }
  | { type: "modell"; t: Sek; modell: Modellvalg }
  /** Full tilgang på/av: det røde merket i raden. */
  | { type: "tilgang"; t: Sek; full: boolean }
  /**
   * Tale som i appen: «Venter på mikrofonen …» → opptak med tidtaker → «Skriver ned» → teksten i feltet ved `til`.
   * `motor` er talemotoren (standard «lokal», NB-Whisper på maskinen). «openai» og «nettleser» sender lyden ut, og da
   * viser opptakspillen skyen, som i appen (Komponist.tsx: taleSendesTil). Språkmodellen i feltet avgjør ikke det.
   */
  | { type: "tale"; t: Sek; til: Sek; tekst: string; motor?: "lokal" | "openai" | "nettleser" }
  /** Mappebrikken på forsiden bytter navn med en kort overgang, som når brukeren velger en annen mappe. */
  | { type: "mappe"; t: Sek; mappe: string }
  | { type: "send"; t: Sek };

export interface Forside {
  type: "forside";
  sporsmal?: string;        // standard «Hva skal vi jobbe med i dag?»
  prosjekt?: string;
  skrivefelt?: Skrivefelt;
  snarveier?: boolean;      // standard true
}

export interface Samtale {
  type: "samtale";
  tittel: string;
  mappe?: string;
  meldinger: Melding[];
  skrivefelt?: Skrivefelt;
}
export type Melding = Brukermelding | Leivsvar | Verktoylinje | Godkjenning | Systemlinje;

export interface Brukermelding { type: "bruker"; id?: string; t: Sek; tekst: string; vedlegg?: string[]; ferdighet?: string }

/** Markerer et nøyaktig utdrag av en tekst. Id-en brukes i ankeret («…merk:<id>»). */
export interface Markering { id: string; t: Sek; til?: Sek; tekst: string; stil?: "gul" | "understrek" | "stryk" | "ring" }

/**
 * Svar fra Leiv. Ankere (under svarets id): avsnitt:N, tabell (eller tabell:N når det er flere), tabell.hode
 * (overskriftsraden), tabell.rad:N (datarad N, fra 0), tabell.kolonne:N (hele kolonnen), tabell.celle:R:K,
 * lenke:N (lenke nr. N i svaret, fra 0), merk:<id>, knapper, kopier, vask, provIgjen.
 */
export interface Leivsvar {
  type: "leiv"; id?: string; t: Sek;
  /** Markdown: fet, kursiv, lister, tabell (≤ 12 rader × 5 kolonner), sitat, lenke. Brødtekst ≤ 60 ord. */
  tekst: string;
  /** Ord per sekund. Standard 14. 0 = hele svaret med en gang. */
  strom?: number;
  /** Strømmen stopper ved t (brukeren trykket ■). Teksten blir stående, og den dempede linjen «Stoppet» kommer under. */
  stoppet?: Sek;
  merke?: boolean;
  /** «✓ Språkvasket med NB Borealis» med nordlysprikk. */
  vasket?: boolean;
  knapper?: boolean;
  /** «Kopier» trykkes: haken vises 1,5 s. */
  kopiert?: Sek;
  markeringer?: Markering[];
}

export interface Verktoylinje {
  type: "verktoy"; id?: string; t: Sek;
  steg: Verktoysteg[];
  ferdig?: Sek;
  utfoldet?: boolean | Sek;
}
export interface Verktoysteg {
  t: Sek;
  /**
   * Når steget er ferdig. Uten den er steget ferdig når neste steg, et svar fra Leiv eller en annen godkjenning
   * begynner, men høyst 1,5 s etter `t`. Et steg som venter på godkjenning, er ferdig når kortet er besvart.
   */
  ferdig?: Sek;
  /** Leivs, Claude Codes eller Codex' verktøynavn (les_fil, skriv_fil, rediger_fil, kjor_kommando, sok_lov, hent_paragraf,
   *  sprakvask, last_ferdighet, list_mappe, Read, Bash, WebSearch …) eller «<kobling>__<navn>». Teksten lages av stegTekst(). */
  verktoy: string;
  fil?: string;
  kommando?: string;
  ferdighet?: string;
  lov?: string;
  paragraf?: string;
  mottaker?: string;
}

/**
 * Godkjenningskortet. Med `svar.valg: "avsla"` faller kortet sammen til «✗ Avslått», og verktøylinjen viser steget
 * som «✗ Avslått: <handling>», som i appen. Står ikke steget i en verktøylinje i turen, lager motoren linjen
 * selv (ankere `<id>.verktoy` og `<id>.verktoy.linje`).
 */
export interface Godkjenning {
  type: "godkjenning"; id?: string; t: Sek;
  /** Tittelen lages av handling() i stegtekst.ts: «Opprette referat.md i Møter?», «Kjøre en kommando?» … */
  verktoy: string;
  fil?: string;
  kommando?: string;
  mottaker?: string;
  /** «Opprett» / «Overskriv» (bestemmer verbet for skriv_fil). */
  beskrivelse?: string;
  forhandsvisning?: {
    type: "dokument" | "diff" | "kode" | "kommando" | "epost" | "nett";
    innhold: string;
    sprak?: string;
    apen?: boolean | Sek;
  };
  svar?: { t: Sek; valg: "tillat" | "avsla" | "tillatAlltid" };
}
export interface Systemlinje { type: "system"; t: Sek; tekst: string }

/** Ordrett lovtekst. Kontrolleres med scripts/snutt-lovsjekk.mjs. */
export interface Paragrafvisning {
  lov: string;            // «Offentleglova»
  kort?: string;          // «offl»
  paragraf: string;       // «14» eller «artikkel 9»
  overskrift?: string;
  ledd: (string | { punkter: string[]; nummerering?: "a" | "1" })[];
  fot?: string;           // «Lov av 19. mai 2006»
  /** Påkrevd. `lov` og `paragraf` slik `node dist/cli.js lov vis <lov> <§>` tar dem. */
  kilde: { lov: string; paragraf: string; kontrollert: string };
  uthev?: { t: Sek; til?: Sek; ledd: number; tekst?: string }[];
}
/** Et treff i Lovsøk. `paragraf` skrives uten «§» («14»), som i Paragrafvisning. */
export interface Lovtreff {
  lov: string; kort?: string; aar?: string; paragraf: string; overskrift?: string; utdrag: string;
  merknad?: "Ikke i kraft" | "Delvis i kraft";
}

/** Lovsøk. Ankere: sok, sok.knapp, treff:N, treff:N.merknad, paragraf, paragraf.ledd:N, paragraf.uthev:N, paragraf.kopier, paragraf.lovdata. */
export interface LovsokSide {
  type: "lovsok";
  sok?: { t: Sek; tekst: string; fart?: number };
  treff?: (Lovtreff & { t: Sek })[];
  paragraf?: Paragrafvisning & { t: Sek; til?: Sek };
}

export interface SprakvaskSide {
  type: "sprakvask";
  /** Teksten i venstre felt. */
  for: string;
  /** Når teksten limes inn. Utelatt: står fra start. */
  lim?: Sek;
  /** Hver vask: valgene som trykkes, og resultatet. Neste kjøring erstatter forrige resultat. */
  kjoringer: {
    /** Når «Vask» trykkes. */
    t: Sek;
    /** Når valgene (målform og stil) trykkes. Standard 0,35 s før `t`. Må være før eller lik `t`. */
    valgT?: Sek;
    malform: "bokmal" | "nynorsk";
    stil?: "klarsprak" | "formell" | "uformell";
    etter: string;
    varighet?: Sek;
    /** Teksten etter «Kontroller: », f.eks. ««3» finnes i originalen, men ikke i den vaskede teksten.» */
    kontroll?: string;
  }[];
  kopiert?: Sek;
}

export interface PlanlagtData {
  navn: string;
  nar: string;            // «Hverdager kl. 07.30»
  neste?: string;
  modell?: Modellvalg;
  tilgang?: "les" | "filer" | "full";
  varsle?: boolean;
}
export interface Planskjema {
  fra: Sek;
  til?: Sek;
  /** Fast tekst, eller tekst som skrives fra `t` (fart i tegn/s, standard 18). */
  navn: string | { t: Sek; tekst: string; fart?: number };
  oppdrag: string | { t: Sek; tekst: string; fart?: number };
  tidsplan: { type: "en-gang" | "ukentlig" | "manedlig" | "avansert"; dager?: number[]; dag?: number; klokkeslett: string };
  /** Den dempede linjen under tidsplanen: «Hverdager kl. 07.30 · neste i morgen kl. 07.30». */
  forhandsvisning: string;
  modell?: Modellvalg;
  mappe?: string;
  tilgang: "les" | "filer" | "full";
  /** Valget som får merket «Anbefalt». Standard: «les» på en ny oppgave uten mal, ellers ingen. */
  anbefalt?: "les" | "filer" | "full";
  /** true = på fra start, tall = slås på da. */
  varsle?: boolean | Sek;
  kjorHvisAv?: boolean | Sek;
  lagre?: Sek;
  kjorNaa?: Sek;
}
/**
 * Planlagt. Ankere: ny (knappen «Ny oppgave»), eksempel:N, oppgave:N, oppgave:N.kjor, skjema.<felt>,
 * skjema.tilgang:<les|filer|full>, kjoring:N og kjoring:N.apne.
 */
export interface PlanlagtSide {
  type: "planlagt";
  oppgaver?: PlanlagtData[];
  /** Kortene under «Eksempler» (Morgenoversikt, Nye innsynskrav, Månedsrapport – faste tekster fra MALER). */
  eksempler?: boolean;
  skjema?: Planskjema;
  /**
   * «Siste kjøringer»: «✓ Fullført · i dag kl. 07.30 · 41 s · Åpne». Med `oppgave` står linjen under den oppgaven i
   * listen («✓ Fullført · i dag kl. 07.30 · Åpne»), som i appen. `utlost: "Manuelt"` gir merket «Manuelt».
   */
  kjoringer?: { t?: Sek; status: "ok" | "feil" | "kjorer"; nar: string; varighet?: string; oppgave?: number; utlost?: "Manuelt" }[];
  /** «Kjør nå» på en oppgave i listen. */
  kjor?: { t: Sek; oppgave: number; varighet?: Sek; resultat?: "ok" | "feil" };
}

/**
 * Koblinger. Ankere: kategori:<tittel>, kobling:<navn>, kobling:<navn>.status, tilkoblet:<navn>, tilkoblet:<navn>.regel
 * og tilkoblet:<navn>.meny.
 */
export interface KoblingerSide {
  type: "koblinger";
  /**
   * Delen «Tilkoblet» øverst, som i appen: «● Tilkoblet · 12 verktøy · Spør ved endringer ▾», bryter og ⋯.
   * Med `t` vokser raden inn da.
   */
  tilkoblet?: {
    navn: string;
    status: "Tilkoblet" | "Virker" | "Virker ikke" | "Ikke testet" | "Ikke logget inn" | "Av";
    verktoy: number;
    regel: "Spør ved endringer" | "Spør alltid" | "Spør aldri";
    t?: Sek;
  }[];
  kategorier: {
    /** «Andre verktøy» som i appen. «Verktøy» godtas fra før og vises som «Andre verktøy». */
    tittel: "E-post og kalender" | "Nettleser" | "Norske data" | "Andre verktøy" | "Verktøy";
    koblinger: { navn: string; status?: "tilkoblet" | "ikkeTestet" | { t: Sek; status: "tilkoblet" } }[];
  }[];
}

export interface FerdigheterSide {
  type: "ferdigheter";
  ferdigheter: { tittel: string; kategori: "jus" | "forvaltning" | "skriving" | "arbeid" | "annet"; egen?: boolean }[];
  sok?: { t: Sek; tekst: string };
  rull?: { t: Sek; til: Sek; kategori: string }[];
}

/**
 * Prosjektet. Ankere: prosjekt.ny (feltet), prosjekt.send, prosjekt.instrukser, prosjekt.samtale:N.
 * Med `ny` tegnes siden «Nytt prosjekt» i stedet, med ankerne ny.felt:N og ny.knapp:<tekst>.
 */
export interface ProsjektSide {
  type: "prosjekt";
  navn: string;
  mappe: string;
  instrukser?: string;
  /** Instruksene står åpne. Standard: sammenfoldet, med første linje, som i appen. */
  instrukserApen?: boolean;
  samtaler?: string[];
  /**
   * Tiden til høyre i hver rad under «Samtaler», i samme rekkefølge som `samtaler`. Skriv den som appen viser den
   * (formaterDato i Felles.tsx): klokkeslettet for i dag («09:14»), ellers dag og måned («12. feb.»). Uten: ingen tid.
   */
  tider?: string[];
  skrivefelt?: Skrivefelt;
  /**
   * Siden «Nytt prosjekt» (sider/Prosjekt.tsx, NyttProsjekt), som i appen: tittel, feltene og knappene nederst.
   * Feltene er som i en dialog («tekst» for Navn, «mappe» for Mappe, «tekstomrade» for Instrukser).
   */
  ny?: { felt: Dialogfelt[]; knapper: (string | Dialogknapp)[] };
}

/* ---------- Popovere, dialoger og kontekstpanelet ---------- */
export type Popover = Modellvelger | Plussmeny | Dialog;

export interface Modellvelger {
  type: "modellvelger"; t: Sek; til: Sek;
  /** Seksjonene som i appen: Favoritter, Abonnement, API, Lokalt – med én gruppe per tilbyder. */
  deler: {
    tittel: "Favoritter" | "Abonnement" | "API" | "Lokalt";
    grupper: {
      /** Tilbyderens navn fra katalogen: «Claude-abonnementet», «ChatGPT-abonnementet», «Anthropic API», «Ollama», «NB Borealis» … */
      tittel: string;
      /** «via Claude Code», «via Codex», «på maskinen» … (fra katalogen). */
      under?: string;
      rader: { navn: string; sted: Sted; verktoy?: boolean }[];
    }[];
  }[];
  valgt: string;
  sok?: { t: Sek; tekst: string };
  markert?: { t: Sek; rad: string }[];
  velg?: { t: Sek; rad: string };
  /**
   * Delen «Styrke» nederst i velgeren, over «Legg til modell», som i appen (ModellVelger.tsx, `.mv-styrke`). Den gjelder
   * modellen samtalen bruker (`valgt`). Et valg her lukker ikke velgeren: la `til` stå til etter siste hendelse.
   * Hvert valg bytter tillegget på knappen i skrivefeltet («Claude Opus 5.5 · Høy», «· Ultracode» når bryteren er på).
   * Ankere: modellvelger.styrke, modellvelger.styrke:<nivå> (for eksempel modellvelger.styrke:Høy), modellvelger.ultra.
   */
  styrke?: Styrkedel;
}

/* Nivåene («Av» … «Maks») og linjen under bryteren står i styrke.ts. */
export { STYRKENIVAER, ULTRATEKST, type Styrkenivaa } from "./styrke";
import type { Styrkenivaa } from "./styrke";
export interface Styrkedel {
  /** Nivåene modellen har, fra lavest: «Lav», «Middels», «Høy», «Ekstra høy», «Maks», eller «Av» og «På». */
  nivaer: Styrkenivaa[];
  /** Nivået som er markert når velgeren åpnes. Uten: ingen markert (Leiv vet ikke standarden). */
  valgt?: Styrkenivaa;
  /**
   * Bryteren under nivåene: «Ultracode» under «Claude-abonnementet», «Ultra» under «ChatGPT-abonnementet». `pa`: på
   * når velgeren åpnes. Når «Ultra» er på, er «Maks» markert og nivåene er dempet (Ultra bruker alltid høyeste styrke).
   */
  ultra?: { navn: "Ultracode" | "Ultra"; pa?: boolean };
  /** Klikk på et nivå (`niva`) eller på bryteren (`ultra`: på eller av). Endringen vises 0,1 s etter `t`. */
  hendelser?: Styrkehendelse[];
}
export type Styrkehendelse = { t: Sek; niva: Styrkenivaa } | { t: Sek; ultra: boolean };

export interface Plussmeny {
  type: "plussmeny"; t: Sek; til: Sek;
  markert?: { t: Sek; valg: "opplasting" | "arbeidsmappe" | "ferdighet" | "mappe" | "fullTilgang" }[];
}

/**
 * Dialog i Leiv-vinduet: «Nytt prosjekt», «Gi Leiv full tilgang?», en ferdighet med «Bruk», oppsett av en kobling.
 * Ankere: <id>, <id>.lukk (X), <id>.felt:N, <id>.felt:N.info (ⓘ ved et felt med `tips`; klikk viser tipset),
 * <id>.valg:N.M, <id>.knapp:<tekst>.
 */
export interface Dialog {
  type: "dialog"; id?: string; t: Sek; til: Sek;
  tittel: string;
  tekst?: string;
  punkter?: string[];
  /** Markdown (f.eks. ferdighetens tekst, forkortet). Rulles innenfor dialogen. */
  innhold?: string;
  felt?: Dialogfelt[];
  /**
   * Fra venstre. Den siste synlige er primærknappen, med mindre en synlig knapp har `primar: true`. En knapp med
   * `primar: false` blir aldri primærknapp: da er det den siste synlige av de andre, eller ingen når den står alene.
   * En knapp kan komme og gå over tid, så dialogen kan gå fra «Logg inn» til ventende kode og til «Du er logget inn.».
   */
  knapper: (string | Dialogknapp)[];
  /** Primærknappen i signalrødt (bare «Gi full tilgang»). */
  fare?: boolean;
  /** Knappen trykkes. Dialogen lukkes 0,25 s etter. */
  trykk?: { t: Sek; knapp: string };
  /** En dempet linje under innholdet, for eksempel «Kilder: …» i ferdighetsdialogen. */
  fot?: string;
}
/** En knapp i en dialog som kommer (`t`) og går (`til`). `primar` og `fare` overstyrer standarden. */
export interface Dialogknapp { tekst: string; t?: Sek; til?: Sek; primar?: boolean; fare?: boolean }
/** Hvert felt kan komme (`t`) og gå (`til`) mens dialogen står. */
export type Dialogfelt = (
  | { type: "tekst" | "tekstomrade"; etikett: string; verdi?: string; plassholder?: string; skriv?: { t: Sek; tekst: string; fart?: number }; tips?: string }
  | { type: "mappe"; etikett: string; sti: string; knapp?: string }
  | { type: "valg"; etikett: string; valg: { navn: string; forklaring?: string }[]; valgt: number | { t: Sek; indeks: number }[] }
  /** `kopiert`: knappen trykkes og viser «✓ Kopiert» i 1,5 s. */
  | { type: "kode"; etikett: string; kode: string; knapp?: string; kopiert?: Sek }
  | { type: "status"; tekst: string; ok?: boolean }
) & { t?: Sek; til?: Sek };

export interface Kontekstpanel {
  type: "kontekst"; fra: Sek; til?: Sek;
  modell?: Modellvalg;
  mappe?: { navn: string; filer: { navn: string; ny?: boolean; t?: Sek }[] };
  vedlegg?: string[];
  verktoy?: { navn: string; pa: boolean }[];
  tillatelser?: string[];
}

/* ---------- Programvindu utenfor Leiv ---------- */

/** Nøytralt vindu uten navn og logo: sak- og arkivsystem («app»), nettleser eller en liten dialog («Lagre som»). */
export interface Appvindu extends Felles {
  type: "appvindu";
  variant?: "app" | "nettleser" | "dialog";
  tittel: string;                  // «Sak- og arkivsystem», «Lagre som»
  /** Nettleser: adresselinjen (oppdiktet eller *.example). */
  adresse?: string;
  sok?: { t: Sek; tekst: string };
  felt?: { etikett: string; verdi: string; t?: Sek }[];
  rader?: { celler: string[]; t?: Sek }[];
  innhold?: Dokblokk[];
  knapper?: string[];
  trykk?: { t: Sek; knapp: string };
}

/* ---------- Dokumenter og data ---------- */
export type Dokblokk =
  | { type: "overskrift"; tekst: string }
  | { type: "avsnitt"; tekst: string }
  | { type: "punkter"; punkter: string[]; nummerert?: boolean }
  | { type: "tabell"; kolonner: string[]; rader: string[][] }
  | { type: "strek"; linjer: number }
  | { type: "signatur"; navn: string; tittel?: string };

export interface Dokument extends Felles {
  type: "dokument";
  variant?: "brev" | "notat" | "vedtak" | "referat" | "rapport";
  filnavn?: string;
  /** Lite ikon i fanen, f.eks. «Las» for et sensitivt dokument. */
  ikon?: Ikonnavn;
  avsender?: { navn: string; enhet?: string; logo?: "kommune" | "universitet" | "ingen" };
  tittel: string;
  meta?: [string, string][];
  blokker: Dokblokk[];
  /**
   * ¶-nummer i margen ved blokkene `avsnitt`, `strek` og `punkter`, ikke ved overskrifter, tabeller og signatur.
   * Da er ankeret `blokk:N` lik ¶N (enerbasert), og blokker uten nummer har ikke `blokk:`-anker.
   * Uten avsnittsnummer er `blokk:N` indeksen i `blokker` (fra 0).
   */
  avsnittsnummer?: boolean;
  skriv?: { t: Sek; fart?: number };
  markeringer?: Markering[];
  /**
   * Brukeren retter selv: `fra` markeres og `til` skrives over. Tom `til` sletter: utdraget markeres, forsvinner,
   * og teksten (eller avsnittet, når hele avsnittet slettes) faller sammen.
   */
  erstatt?: { t: Sek; fra: string; til: string; fart?: number }[];
  /** `kilde`: fila kommentarene kommer fra, vist dempet («fra kommentarer-kapittel-2.md»). */
  kommentarer?: { t: Sek; til?: Sek; ved: string; tekst: string; fra?: string; lost?: Sek; kilde?: string }[];
  rull?: { t: Sek; til: Sek; tilBlokk: number }[];
  sidetall?: string;
}

/** Fagartikkel/PDF: tidsskriftlinje, tittel, forfattere, sammendrag og spalter. */
export interface Artikkel extends Felles {
  type: "artikkel";
  filnavn?: string;
  tidsskrift?: string;
  tittel: string;
  forfattere: string;
  sammendrag?: string;
  blokker: Dokblokk[];
  spalter?: 1 | 2;
  sidetall?: string;
  bunke?: number;
  /** Søker i all tekst i artikkelen, også i `sammendrag`. */
  markeringer?: Markering[];
}

export interface Tabell extends Felles {
  type: "tabell";
  kolonner: string[];
  rader: string[][];
  radvis?: { t: Sek; mellom?: Sek };
  uthev?: { t: Sek; til?: Sek; rad?: number; kolonne?: number }[];
}

/**
 * Regneark. Rad 1 er `kolonner`. Ankere: celle:B4, kolonne:C, rad:4, omrade:B2:C9 (bare i `uthev`), formellinje.
 * Radnumrene er de brukeren ser: med `forsteRad` 120 er `rader[0]` rad 120 (`rad:120`, `celle:B120`).
 */
export interface Regneark extends Felles {
  type: "regneark";
  filnavn?: string;
  ark?: string[];
  kolonner: string[];
  /** Nummeret på første viste datarad (virtuelle rader). Standard 2. Rad 1 står fast over. */
  forsteRad?: number;
  /** Antall rader i hele arket, vist i statuslinjen («400 rader»). */
  antallRader?: number;
  /** Relative bredder per kolonne, for eksempel [2, 1, 1]. Kolonnene deler da hele bredden. */
  kolonnebredder?: number[];
  /** Cellen markeres (blå ramme) ved `t`, og formellinjen viser `formel` (eller verdien). */
  valgt?: { t: Sek; celle: string; formel?: string }[];
  format?: ("tekst" | "tall" | "kr" | "prosent" | "dato")[];
  desimaler?: number[];
  rader: (string | number | null)[][];
  statuslinje?: string;
  sumrad?: { t?: Sek; etikett: string; kolonner: number[] };
  fyll?: { t: Sek; fart?: number; rekkefolge?: "rad" | "kolonne" };
  formler?: { t: Sek; celle: string; tekst: string; resultat: string | number; fart?: number }[];
  uthev?: { t: Sek; til?: Sek; omrade: string; stil?: "ring" | "fyll" | "varsel" }[];
  rull?: { t: Sek; til: Sek; tilRad: number }[];
}

export interface Innboks extends Felles {
  type: "innboks";
  konto?: string;          // «Innboks», «Utkast»
  /** `t`: en ny e-post vokser inn øverst. `borte`: raden glir ut (et utkast som er sendt, en e-post som er flyttet). */
  rader: { fra: string; emne: string; utdrag?: string; tid: string; ulest?: boolean; vedlegg?: boolean; t?: Sek; borte?: Sek }[];
  valgt?: { t: Sek; rad: number }[];
  filter?: string;
}
export interface Epost extends Felles {
  type: "epost";
  modus?: "les" | "utkast";
  /** Avsenderen («Innbygger B (oppdiktet)»). Heter ikke «fra», fordi «fra» er starttiden (Felles). */
  avsender?: string; mottaker: string; kopi?: string; emne: string; dato?: string;
  tekst: string;
  vedlegg?: string[];
  skriv?: { t: Sek; fart?: number };
  erstatt?: { t: Sek; fra: string; til: string; fart?: number }[];
  status?: { t: Sek; tekst: string };
  /** «Send» trykkes (bare i modus «utkast», og bare av brukeren selv). */
  send?: Sek;
}

/** Kalender. Leiv leser kalendere; snuttene viser aldri at Leiv lager avtaler. */
export interface Kalender extends Felles {
  type: "kalender";
  visning?: "uke" | "dag";
  dager: string[];
  fraKl?: number; tilKl?: number;
  avtaler: { dag: number; start: string; slutt: string; tittel: string; sted?: string; t?: Sek }[];
  naa?: string;
  uthev?: { t: Sek; til?: Sek; avtale: number }[];
  /** Ledige tider som Leiv har funnet (stiplet ramme i marine). */
  ledig?: { dag: number; start: string; slutt: string; t?: Sek }[];
  /** En strek som fyller dager («5 arbeidsdager»). */
  periode?: { t: Sek; fraDag: number; tilDag: number; tekst: string; varighet?: Sek };
}

/** Filvindu. Ankere: sti, liste (fillisten, målet for slipp), fil:<navn>, papirkurv. */
export interface Mappe extends Felles {
  type: "mappe";
  sti: string;
  visning?: "liste" | "rutenett";
  /** Navn som slutter på «/» er undermapper. */
  filer: { navn: string; storrelse?: string; endret?: string; t?: Sek; ny?: boolean; endres?: Sek; borte?: Sek }[];
  uthev?: { t: Sek; til?: Sek; fil: string }[];
  tre?: string[];
  /** Papirkurv-ikon nederst (mål for «slipp» ved sletting). */
  papirkurv?: boolean;
}

/* ---------- Koding ---------- */
/** Kodeeditor. Ankere: fane, linje:N (linjenummeret i `kode`, fra 1), linjer:A-B (områdene i `uthev`). */
export interface Kodeeditor extends Felles {
  type: "kodeeditor";
  filnavn: string;
  sprak: "python" | "r" | "typescript" | "javascript" | "json" | "bash" | "sql" | "markdown" | "csv";
  kode: string;
  skriv?: { t: Sek; fart?: number; fraLinje?: number };
  diff?: { t: Sek; linjer: { nr: number; type: "ny" | "fjernet" }[] };
  uthev?: { t: Sek; til?: Sek; linjer: [number, number] }[];
  rull?: { t: Sek; til: Sek; tilLinje: number }[];
  maksLinjer?: number;
}
/** Illustrasjon av hva en kommando gjør. Står alltid utenfor Leiv-vinduet (Leiv viser ingen terminal). Anker `linje:N` fra 1. */
export interface Terminal extends Felles {
  type: "terminal";
  tittel?: string;
  linjer: { t: Sek; type: "kommando" | "utdata" | "ok" | "feil"; tekst: string; fart?: number }[];
}

/* ---------- Diagram ---------- */
export interface Diagram extends Felles {
  type: "diagram";
  variant: "soyle" | "liggendeSoyle" | "linje" | "spredning";
  tittel?: string;
  /** Søyle og linje: kategoriene. Spredning: utelates. */
  kategorier?: string[];
  serier?: { navn: string; verdier: number[]; farge?: Fargerolle }[];
  /** Spredning: punktene [x, y]. */
  punkter?: [number, number][];
  verdiakse?: { tittel?: string; min?: number; max?: number; steg?: number };
  kategoriakse?: { tittel?: string; min?: number; max?: number; steg?: number };
  verdietiketter?: boolean;
  desimaler?: number;
  enhet?: string;
  tegn?: { t: Sek; varighet?: Sek };
  uthev?: { t: Sek; til?: Sek; indeks: number; serie?: number }[];
}

/* ---------- Kort og varsler ---------- */
/** Systemvarsel øverst til høyre i scenen. */
export interface Varsel extends Felles { type: "varsel"; tittel: string; tekst?: string; app?: string }
/** Paragrafkort. «kort» = lovnavn, «§ n», overskrift, ett utdrag og knappen «Lovdata». «dialog» = visningen fra Lovsøk. */
export interface Lovkort extends Felles, Paragrafvisning {
  type: "lovkort";
  variant?: "dialog" | "kort";
  /**
   * Leddnummeret i loven for første ledd i `ledd` (enerbasert). Kortet viser da «femte ledd» osv., og lovsjekken
   * sammenligner `ledd[0]` med det leddet (og `ledd[1]` med neste).
   */
  leddnr?: number;
}

/* ---------- Regi ---------- */
export interface Utheving extends Felles {
  type: "utheving";
  mal: Anker | [number, number, number, number];
  stil?: "ring" | "spotlight" | "markor" | "understrek";
  /** «fokus» (marineblå, standard), «varsel» (avvik), «signal» (dyp rød – bare godkjenning, Avslå, Full tilgang). */
  farge?: "fokus" | "varsel" | "signal";
  demp?: boolean;
  pad?: number;
  tekst?: string;
}
export interface Pil extends Felles {
  type: "pil";
  start: Anker | [number, number];
  mal: Anker | [number, number];
  bue?: number;
  tekst?: string;
}

/* Listen over elementtyper, plassene og tidsreglene står i regler.ts (motoren henter dem derfra). */
export { PRIMITIVTYPER, PLASSER, TIDSREGLER, lesetid, ordAntall, plassBoks, type Primitivtype } from "./regler";

/* =====================================================================
   valider()
   ===================================================================== */

export type Regel =
  | "json" | "format" | "id" | "storrelse"
  | "ukjent-nokkel" | "mangler" | "type" | "ukjent-type" | "verdi" | "lengde" | "antall" | "tall" | "monster"
  | "varighet" | "scener" | "kapitler" | "tid" | "dobbel-id"
  | "bildetekst" | "lesetid" | "overlapp" | "utsagn" | "tittelkort" | "sluttkort" | "personkort"
  | "peker" | "kamera" | "zoom" | "kilde" | "alt" | "signal" | "leivsvar" | "tabell" | "verktoy"
  | "paragraf" | "indeks" | "anker" | "forhandsvisning" | "skriv";

export interface Valideringsmelding {
  /** Hvor i snutten: «scener[1].elementer[4].tekst». Tom for hele snutten. */
  sti: string;
  /** Meldingen til forfatteren, på norsk. */
  tekst: string;
  /** Kort navn på regelen (for tester og filtrering). */
  regel: Regel;
}
export interface Valideringsresultat {
  feil: Valideringsmelding[];
  advarsler: Valideringsmelding[];
}
export interface Valideringsvalg {
  /** Filnavnet (med eller uten mappe og «.json»). Da må `id` være lik filnavnet. */
  filnavn?: string;
  /** Filens størrelse i byte. Standard: JSON med to mellomroms innrykk. Gir du en JSON-tekst til valider(), brukes lengden på den. */
  bytes?: number;
}



/* ---------- Verktøynavn (speiler beskriv() og handling() i appens verktøylinje) ---------- */

/** «mcp__leiv__les_fil» → les_fil. «mcp__kalender__finn» og «epost-1a__send_epost» → navn + kobling. */
export function tolkVerktoynavn(navn: string): { navn: string; kobling?: string } {
  const n = navn.replace(/^mcp__leiv__/, "");
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return { navn: mcp[2], kobling: mcp[1] };
  const i = n.indexOf("__");
  if (i > 0) return { navn: n.slice(i + 2), kobling: n.slice(0, i) };
  return { navn: n };
}
/** Verktøy som får egen tekst i verktøylinjen («Leste …», «Kjørte en kommando»). Andre blir «Brukte <navn>». */
export const VERKTOY_MED_STEGTEKST: readonly string[] = [
  "list_mappe", "LS", "Glob", "les_fil", "Read", "NotebookRead", "sok_i_filer", "Grep", "skriv_fil", "Write",
  "rediger_fil", "Edit", "MultiEdit", "NotebookEdit", "filendring", "kjor_kommando", "Bash", "sok_lov", "hent_paragraf",
  "sprakvask", "last_ferdighet", "Skill", "list_ferdigheter", "WebFetch", "WebSearch", "nettsok", "TodoWrite", "Task", "Agent",
  "Workflow", "les_tabell", "lag_figur", "forhandsvis_fil", "hent_nettside",
];
/** Verktøy som får egen tittel på godkjenningskortet («Opprette …?», «Kjøre en kommando?»). Andre blir «Bruke <navn>?». */
export const VERKTOY_MED_GODKJENNINGSTEKST: readonly string[] = [
  "skriv_fil", "Write", "rediger_fil", "Edit", "MultiEdit", "NotebookEdit", "kjor_kommando", "Bash", "WebFetch", "WebSearch",
  "Workflow", "lag_figur", "hent_nettside",
];

/* Koblingsverktøyene bruker de samme predikatene som appen: beskriv() og handling() i stegtekst.ts. Et verktøy har egen
   tekst når appen ikke faller tilbake til «Brukte <navn>» / «Bruke <navn>?». */
const lesbartVerktoy = (n: string) => n.replace(/[_-]+/g, " ").trim();
/** Koblingsverktøy som får egen tekst i verktøylinjen («Sendte e-post», «Leste e-post», «Så i kalenderen», «Brukte nettleseren»). */
export const koblingHarStegtekst = (navn: string) => {
  const b = beskriv({ navn: `kobling__${navn}`, input: {}, resultat: undefined });
  return !(b.ferdig === "Brukte" && b.objekt === lesbartVerktoy(navn));
};
/**
 * Koblingsverktøy som får egen tittel på godkjenningskortet: «Sende e-post til …?», «Lagre e-postutkast til …?»,
 * «Svare på e-posten?», «Videresende e-posten?», «Bruke nettleseren?».
 */
export const koblingHarGodkjenningstekst = (navn: string) => handling({ navn: `kobling__${navn}`, input: {} }).setning !== `Bruke ${lesbartVerktoy(navn)}`;
