/* =====================================================================
   JSON-skjemaet for snuttformat 1 og en liten tolk for det.

   - lagSkjema() bygger skjemaet (JSON Schema 2020-12) fra en kompakt beskrivelse som speiler typene i format.ts.
     scripts/lag-snutt-skjema.mjs skriver det til kurs/snutt.schema.json (for redigeringsprogrammer).
   - sjekkSkjema() er tolken valider() i format.ts bruker for form: ukjente nøkler (med «Mente du …?»),
     manglende felt, feil type, ukjent type og grenser. Tider, lesetid og resten sjekkes i valider().
   Endrer du typene i format.ts, endrer du beskrivelsen her og kjører generatoren i samme endring.
   Ren TS uten DOM.
   ===================================================================== */

/** Den delen av JSON Schema 2020-12 som snuttskjemaet bruker. */
export interface JsonSkjema {
  $schema?: string;
  $id?: string;
  $ref?: string;
  $defs?: Record<string, JsonSkjema>;
  title?: string;
  description?: string;
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, JsonSkjema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSkjema;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  anyOf?: JsonSkjema[];
  oneOf?: JsonSkjema[];
}

/* ---------- Beskrivelsen (kopi av designfasens lag-skjema.mjs, nå med typer) ---------- */

const S: JsonSkjema = { type: "string" };
const N: JsonSkjema = { type: "number" };
const I: JsonSkjema = { type: "integer" };
const B: JsonSkjema = { type: "boolean" };
const sek: JsonSkjema = { type: "number", minimum: 0 };
const ref = (n: string): JsonSkjema => ({ $ref: `#/$defs/${n}` });
const en = (...v: unknown[]): JsonSkjema => ({ enum: v });
const arr = (items: JsonSkjema, ekstra: JsonSkjema = {}): JsonSkjema => ({ type: "array", items, ...ekstra });
const tuppel = (n: number): JsonSkjema => ({ type: "array", items: N, minItems: n, maxItems: n });
const anyOf = (...a: JsonSkjema[]): JsonSkjema => ({ anyOf: a });
const konst = (v: unknown): JsonSkjema => ({ const: v });

/** obj({ krav: …, "valgfri?": … }): nøkler med «?» er valgfrie. «//» er alltid lov. */
function obj(felt: Record<string, JsonSkjema>, ekstra: JsonSkjema = {}): JsonSkjema {
  const properties: Record<string, JsonSkjema> = { "//": {} };
  const required: string[] = [];
  for (const [k, v] of Object.entries(felt)) {
    const valgfri = k.endsWith("?");
    const navn = valgfri ? k.slice(0, -1) : k;
    properties[navn] = v;
    if (!valgfri) required.push(navn);
  }
  return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false, ...ekstra };
}
const tid = (felt: Record<string, JsonSkjema> = {}) => obj({ t: sek, ...felt });
/** Status på en rad i sidepanelet: fast, eller over tid (Radstatus i format.ts). */
const radstatus = anyOf(en("arbeider", "venter"), arr(tid({ "til?": sek, verdi: en("arbeider", "venter") })));

const FELLES: Record<string, JsonSkjema> = {
  "id?": S,
  "fra?": sek,
  "til?": sek,
  "inn?": anyOf(ref("Bevegelse"), konst("ingen")),
  "ut?": anyOf(ref("Bevegelse"), konst("ingen")),
  "plass?": ref("Plass"),
  "lag?": N,
  "flytt?": arr(tid({ plass: ref("Plass"), "varighet?": sek, "kurve?": ref("Kurve") })),
};
const el = (type: string, felt: Record<string, JsonSkjema>) => obj({ type: konst(type), ...FELLES, ...felt });

function lagSkjemaet(): JsonSkjema {
  const markering = obj({ id: S, t: sek, "til?": sek, tekst: S, "stil?": en("gul", "understrek", "stryk", "ring") });
  const erstatt = arr(tid({ fra: S, til: S, "fart?": N }));
  const dokblokk: JsonSkjema = {
    oneOf: [
      obj({ type: konst("overskrift"), tekst: S }),
      obj({ type: konst("avsnitt"), tekst: S }),
      obj({ type: konst("punkter"), punkter: arr(S), "nummerert?": B }),
      obj({ type: konst("tabell"), kolonner: arr(S), rader: arr(arr(S)) }),
      obj({ type: konst("strek"), linjer: I }),
      obj({ type: konst("signatur"), navn: S, "tittel?": S }),
    ],
  };
  const modellvalg = obj({ navn: S, sted: ref("Sted"), "via?": en("claude-code", "codex", "api", "ollama", "lmstudio"), "mottaker?": S, "tillegg?": S });
  // Delen «Styrke» i modellvelgeren (Styrkedel i format.ts). Nivåene som i appen, fra lavest.
  const styrkeniva = en("Av", "På", "Lav", "Middels", "Høy", "Ekstra høy", "Maks");
  const styrkedel = obj({
    nivaer: arr(styrkeniva, { minItems: 1 }),
    "valgt?": styrkeniva,
    "ultra?": obj({ navn: en("Ultracode", "Ultra"), "pa?": B }),
    "hendelser?": arr(anyOf(tid({ niva: styrkeniva }), tid({ ultra: B }))),
  });

  const skrivehendelse: JsonSkjema = {
    oneOf: [
      tid({ type: konst("skriv"), tekst: S, "fart?": N }),
      tid({ type: konst("slett"), antall: I, "fart?": N }),
      tid({ type: konst("erstatt"), fra: S, til: S, "fart?": N }),
      tid({ type: konst("filvelger"), til: sek, filer: arr(S), "valgt?": I }),
      tid({ type: konst("ferdighetsvelger"), til: sek, ferdigheter: arr(S), "valgt?": I }),
      tid({ type: konst("vedlegg"), fil: S, "storrelse?": S }),
      tid({ type: konst("ferdighet"), navn: S }),
      tid({ type: konst("snarvei"), navn: en("Skriv", "Oppsummer", "Referat", "Lovverk", "Nynorsk") }),
      tid({ type: konst("slippsone"), til: sek }),
      tid({ type: konst("modell"), modell: ref("Modellvalg") }),
      tid({ type: konst("tilgang"), full: B }),
      tid({ type: konst("tale"), til: sek, tekst: S, "motor?": en("lokal", "openai", "nettleser") }),
      tid({ type: konst("mappe"), mappe: { type: "string", minLength: 1 } }),
      tid({ type: konst("send") }),
    ],
  };
  const skrivefelt = obj({ "plassholder?": S, "modell?": ref("Modellvalg"), "mappe?": S, "fullTilgang?": B, "hendelser?": arr(ref("Skrivehendelse")) });

  const paragrafFelt: Record<string, JsonSkjema> = {
    lov: S,
    "kort?": S,
    paragraf: S,
    "overskrift?": S,
    ledd: arr(anyOf(S, obj({ punkter: arr(S), "nummerering?": en("a", "1") }))),
    "fot?": S,
    kilde: obj({ lov: S, paragraf: S, kontrollert: S }),
    "uthev?": arr(tid({ "til?": sek, ledd: I, "tekst?": S })),
  };

  const melding: JsonSkjema = {
    oneOf: [
      tid({ type: konst("bruker"), "id?": S, tekst: S, "vedlegg?": arr(S), "ferdighet?": S }),
      tid({
        type: konst("leiv"), "id?": S, tekst: S, "strom?": N, "stoppet?": sek, "merke?": B, "vasket?": B, "knapper?": B, "kopiert?": sek,
        "markeringer?": arr(ref("Markering")),
      }),
      tid({
        type: konst("verktoy"), "id?": S,
        steg: arr(tid({ verktoy: S, "ferdig?": sek, "fil?": S, "kommando?": S, "ferdighet?": S, "lov?": S, "paragraf?": S, "mottaker?": S })),
        "ferdig?": sek, "utfoldet?": anyOf(B, sek),
      }),
      tid({
        type: konst("godkjenning"), "id?": S, verktoy: S, "fil?": S, "kommando?": S, "mottaker?": S, "beskrivelse?": S,
        "forhandsvisning?": obj({ type: en("dokument", "diff", "kode", "kommando", "epost", "nett"), innhold: S, "sprak?": S, "apen?": anyOf(B, sek) }),
        "svar?": tid({ valg: en("tillat", "avsla", "tillatAlltid") }),
      }),
      tid({ type: konst("system"), tekst: S }),
    ],
  };

  const plan = obj({ navn: S, nar: S, "neste?": S, "modell?": ref("Modellvalg"), "tilgang?": en("les", "filer", "full"), "varsle?": B });
  const tekstEllerSkriv = anyOf(S, tid({ tekst: S, "fart?": N }));
  const knapp = anyOf(S, obj({ tekst: S, "t?": sek, "til?": sek, "primar?": B, "fare?": B }));
  const visning: JsonSkjema = {
    oneOf: [
      obj({ type: konst("forside"), "sporsmal?": S, "prosjekt?": S, "skrivefelt?": ref("Skrivefelt"), "snarveier?": B }),
      obj({ type: konst("samtale"), tittel: S, "mappe?": S, meldinger: arr(ref("Melding")), "skrivefelt?": ref("Skrivefelt") }),
      obj({
        type: konst("lovsok"),
        "sok?": tid({ tekst: S, "fart?": N }),
        "treff?": arr(tid({ lov: S, "kort?": S, "aar?": S, paragraf: S, "overskrift?": S, utdrag: S, "merknad?": en("Ikke i kraft", "Delvis i kraft") })),
        "paragraf?": obj({ t: sek, "til?": sek, ...paragrafFelt }),
      }),
      obj({
        type: konst("sprakvask"), for: S, "lim?": sek,
        kjoringer: arr(tid({ "valgT?": sek, malform: en("bokmal", "nynorsk"), "stil?": en("klarsprak", "formell", "uformell"), etter: S, "varighet?": sek, "kontroll?": S }), { minItems: 1 }),
        "kopiert?": sek,
      }),
      obj({
        type: konst("planlagt"),
        "oppgaver?": arr(plan),
        "eksempler?": B,
        "skjema?": obj({
          fra: sek, "til?": sek, navn: tekstEllerSkriv, oppdrag: tekstEllerSkriv,
          tidsplan: obj({ type: en("en-gang", "ukentlig", "manedlig", "avansert"), "dager?": arr(I), "dag?": I, klokkeslett: S }),
          forhandsvisning: S, "modell?": ref("Modellvalg"), "mappe?": S, tilgang: en("les", "filer", "full"),
          "anbefalt?": en("les", "filer", "full"),
          "varsle?": anyOf(B, sek), "kjorHvisAv?": anyOf(B, sek), "lagre?": sek, "kjorNaa?": sek,
        }),
        "kjoringer?": arr(obj({
          "t?": sek, status: en("ok", "feil", "kjorer"), nar: S, "varighet?": S,
          "oppgave?": { type: "integer", minimum: 0 }, "utlost?": konst("Manuelt"),
        })),
        "kjor?": tid({ oppgave: I, "varighet?": sek, "resultat?": en("ok", "feil") }),
      }),
      obj({
        type: konst("koblinger"),
        "tilkoblet?": arr(obj({
          navn: S,
          status: en("Tilkoblet", "Virker", "Virker ikke", "Ikke testet", "Ikke logget inn", "Av"),
          verktoy: { type: "integer", minimum: 0 },
          regel: en("Spør ved endringer", "Spør alltid", "Spør aldri"),
          "t?": sek,
        })),
        kategorier: arr(obj({
          tittel: en("E-post og kalender", "Nettleser", "Norske data", "Andre verktøy", "Verktøy"),
          koblinger: arr(obj({ navn: S, "status?": anyOf(en("tilkoblet", "ikkeTestet"), tid({ status: konst("tilkoblet") })) })),
        })),
      }),
      obj({
        type: konst("ferdigheter"),
        ferdigheter: arr(obj({ tittel: S, kategori: en("jus", "forvaltning", "skriving", "arbeid", "annet"), "egen?": B })),
        "sok?": tid({ tekst: S }),
        "rull?": arr(tid({ til: sek, kategori: S })),
      }),
      obj({
        type: konst("prosjekt"), navn: S, mappe: S, "instrukser?": S, "instrukserApen?": B, "samtaler?": arr(S), "tider?": arr(S), "skrivefelt?": ref("Skrivefelt"),
        "ny?": obj({ felt: arr(ref("Dialogfelt")), knapper: arr(knapp) }),
      }),
    ],
  };

  const overTid = { "t?": sek, "til?": sek };
  const dialogfelt: JsonSkjema = {
    oneOf: [
      obj({ type: en("tekst", "tekstomrade"), etikett: S, "verdi?": S, "plassholder?": S, "skriv?": tid({ tekst: S, "fart?": N }), "tips?": S, ...overTid }),
      obj({ type: konst("mappe"), etikett: S, sti: S, "knapp?": S, ...overTid }),
      obj({ type: konst("valg"), etikett: S, valg: arr(obj({ navn: S, "forklaring?": S })), valgt: anyOf(I, arr(tid({ indeks: I }))), ...overTid }),
      obj({ type: konst("kode"), etikett: S, kode: S, "knapp?": S, "kopiert?": sek, ...overTid }),
      obj({ type: konst("status"), tekst: S, "ok?": B, ...overTid }),
    ],
  };
  const popover: JsonSkjema = {
    oneOf: [
      tid({
        type: konst("modellvelger"), til: sek,
        deler: arr(obj({
          tittel: en("Favoritter", "Abonnement", "API", "Lokalt"),
          grupper: arr(obj({ tittel: S, "under?": S, rader: arr(obj({ navn: S, sted: ref("Sted"), "verktoy?": B })) })),
        })),
        valgt: S, "sok?": tid({ tekst: S }), "markert?": arr(tid({ rad: S })), "velg?": tid({ rad: S }), "styrke?": styrkedel,
      }),
      tid({ type: konst("plussmeny"), til: sek, "markert?": arr(tid({ valg: en("opplasting", "arbeidsmappe", "ferdighet", "mappe", "fullTilgang") })) }),
      tid({
        type: konst("dialog"), "id?": S, til: sek, tittel: S, "tekst?": S, "punkter?": arr(S), "innhold?": S, "felt?": arr(ref("Dialogfelt")),
        knapper: arr(knapp, { minItems: 1 }), "fare?": B, "trykk?": tid({ knapp: S }), "fot?": S,
      }),
    ],
  };

  const elementer: JsonSkjema[] = [
    el("tittelkort", { "overtittel?": S, "teller?": S, tittel: { type: "string", maxLength: 48 }, "undertittel?": { type: "string", maxLength: 70 } }),
    el("sluttkort", { tekst: S, "oppfordring?": S, "punkter?": arr(S, { maxItems: 3 }) }),
    el("personkort", { navn: S, rolle: S }),
    el("tidshopp", { tekst: S, "klokke?": obj({ fra: S, til: S }) }),
    el("bildetekst", { tekst: { type: "string", maxLength: 90 } }),
    el("utsagn", { "etikett?": S, tekst: { type: "string", maxLength: 60 }, "under?": S, "bakgrunn?": en("flate", "slor"), "ordForOrd?": B }),
    el("tekst", { tekst: S, "stil?": en("etikett", "tittel", "under", "brodtekst", "mono", "tall"), "justering?": en("venstre", "midt", "hoyre") }),
    el("ikon", { navn: S, "storrelse?": N, "farge?": ref("Fargerolle"), "tekst?": S }),
    el("kort", { "stil?": en("standard", "lapp", "merknad"), "etikett?": S, "ikon?": S, tittel: S, "tekst?": S }),
    el("steg", { punkter: arr(S, { minItems: 2, maxItems: 5 }), "aktiv?": arr(tid({ indeks: I })), "ferdig?": arr(tid({ indeks: I })), "retning?": en("kolonne", "rad"), "storrelse?": en("normal", "liten") }),
    el("sjekkliste", { "tittel?": S, punkter: arr(tid({ tekst: S, merke: en("hake", "kryss", "tom", "punkt") })) }),
    el("stempel", { tekst: S, "mal?": S, "side?": en("hjorne", "inni", "over", "under", "hoyre", "venstre"), "farge?": en("dempet", "ok") }),
    el("gruppe", { "retning?": en("rad", "kolonne"), "mellomrom?": N, "justering?": en("start", "midt", "slutt"), barn: arr(ref("Element")) }),
    el("leivVindu", {
      "skala?": N,
      "sidepanel?": anyOf(konst(false), obj({
        "prosjekter?": arr(anyOf(S, obj({ navn: S, "t?": sek, "status?": radstatus }))),
        "samtaler?": arr(obj({ tittel: S, "t?": sek, "status?": radstatus })),
        "planlagte?": anyOf(B, arr(obj({ tittel: S, "t?": sek }))), "borealis?": B,
      })),
      visninger: arr(obj({ fra: sek, "overgang?": en("kutt", "via", "skyv"), "aktiv?": S, visning: ref("Visning") }), { minItems: 1 }),
      "popovere?": arr(ref("Popover")),
      "panel?": arr(obj({
        type: konst("kontekst"), fra: sek, "til?": sek, "modell?": ref("Modellvalg"),
        "mappe?": obj({ navn: S, filer: arr(obj({ navn: S, "ny?": B, "t?": sek })) }),
        "vedlegg?": arr(S), "verktoy?": arr(obj({ navn: S, pa: B })), "tillatelser?": arr(S),
      })),
    }),
    el("appvindu", {
      "variant?": en("app", "nettleser", "dialog"), tittel: S, "adresse?": S, "sok?": tid({ tekst: S }),
      "felt?": arr(obj({ etikett: S, verdi: S, "t?": sek })), "rader?": arr(obj({ celler: arr(S), "t?": sek })),
      "innhold?": arr(ref("Dokblokk")), "knapper?": arr(S), "trykk?": tid({ knapp: S }),
    }),
    el("dokument", {
      "variant?": en("brev", "notat", "vedtak", "referat", "rapport"), "filnavn?": S, "ikon?": S,
      "avsender?": obj({ navn: S, "enhet?": S, "logo?": en("kommune", "universitet", "ingen") }),
      tittel: S, "meta?": arr({ type: "array", items: S, minItems: 2, maxItems: 2 }), blokker: arr(ref("Dokblokk")),
      "avsnittsnummer?": B, "skriv?": tid({ "fart?": N }), "markeringer?": arr(ref("Markering")), "erstatt?": erstatt,
      "kommentarer?": arr(tid({ "til?": sek, ved: S, tekst: S, "fra?": S, "lost?": sek, "kilde?": S })),
      "rull?": arr(tid({ til: sek, tilBlokk: I })), "sidetall?": S,
    }),
    el("artikkel", {
      "filnavn?": S, "tidsskrift?": S, tittel: S, forfattere: S, "sammendrag?": S, blokker: arr(ref("Dokblokk")),
      "spalter?": en(1, 2), "sidetall?": S, "bunke?": I, "markeringer?": arr(ref("Markering")),
    }),
    el("tabell", { kolonner: arr(S), rader: arr(arr(S)), "radvis?": tid({ "mellom?": sek }), "uthev?": arr(tid({ "til?": sek, "rad?": I, "kolonne?": I })) }),
    el("regneark", {
      "filnavn?": S, "ark?": arr(S), kolonner: arr(S),
      "forsteRad?": { type: "integer", minimum: 2 }, "antallRader?": { type: "integer", minimum: 1 },
      "kolonnebredder?": arr({ type: "number", exclusiveMinimum: 0 }),
      "valgt?": arr(tid({ celle: { type: "string", pattern: "^[A-Za-z]{1,2}[0-9]{1,5}$" }, "formel?": S })),
      "format?": arr(en("tekst", "tall", "kr", "prosent", "dato")), "desimaler?": arr(I),
      rader: arr(arr(anyOf(S, N, { type: "null" }))), "statuslinje?": S,
      "sumrad?": obj({ "t?": sek, etikett: S, kolonner: arr(I) }),
      "fyll?": tid({ "fart?": N, "rekkefolge?": en("rad", "kolonne") }),
      "formler?": arr(tid({ celle: S, tekst: S, resultat: anyOf(S, N), "fart?": N })),
      "uthev?": arr(tid({ "til?": sek, omrade: S, "stil?": en("ring", "fyll", "varsel") })),
      "rull?": arr(tid({ til: sek, tilRad: I })),
    }),
    el("innboks", {
      "konto?": S,
      rader: arr(obj({ fra: S, emne: S, "utdrag?": S, tid: S, "ulest?": B, "vedlegg?": B, "t?": sek, "borte?": sek })),
      "valgt?": arr(tid({ rad: I })), "filter?": S,
    }),
    el("epost", {
      "modus?": en("les", "utkast"), "avsender?": S, mottaker: S, "kopi?": S, emne: S, "dato?": S, tekst: S, "vedlegg?": arr(S),
      "skriv?": tid({ "fart?": N }), "erstatt?": erstatt, "status?": tid({ tekst: S }), "send?": sek,
    }),
    el("kalender", {
      "visning?": en("uke", "dag"), dager: arr(S), "fraKl?": N, "tilKl?": N,
      avtaler: arr(obj({ dag: I, start: S, slutt: S, tittel: S, "sted?": S, "t?": sek })),
      "naa?": S, "uthev?": arr(tid({ "til?": sek, avtale: I })),
      "ledig?": arr(obj({ dag: I, start: S, slutt: S, "t?": sek })),
      "periode?": tid({ fraDag: I, tilDag: I, tekst: S, "varighet?": sek }),
    }),
    el("mappe", {
      sti: S, "visning?": en("liste", "rutenett"),
      filer: arr(obj({ navn: S, "storrelse?": S, "endret?": S, "t?": sek, "ny?": B, "endres?": sek, "borte?": sek })),
      "uthev?": arr(tid({ "til?": sek, fil: S })), "tre?": arr(S), "papirkurv?": B,
    }),
    el("kodeeditor", {
      filnavn: S, sprak: en("python", "r", "typescript", "javascript", "json", "bash", "sql", "markdown", "csv"), kode: S,
      "skriv?": tid({ "fart?": N, "fraLinje?": I }),
      "diff?": tid({ linjer: arr(obj({ nr: I, type: en("ny", "fjernet") })) }),
      "uthev?": arr(tid({ "til?": sek, linjer: tuppel(2) })),
      "rull?": arr(tid({ til: sek, tilLinje: I })), "maksLinjer?": I,
    }),
    el("terminal", { "tittel?": S, linjer: arr(tid({ type: en("kommando", "utdata", "ok", "feil"), tekst: S, "fart?": N })) }),
    el("diagram", {
      variant: en("soyle", "liggendeSoyle", "linje", "spredning"), "tittel?": S, "kategorier?": arr(S),
      "serier?": arr(obj({ navn: S, verdier: arr(N), "farge?": ref("Fargerolle") }), { maxItems: 2 }),
      "punkter?": arr(tuppel(2)),
      "verdiakse?": obj({ "tittel?": S, "min?": N, "max?": N, "steg?": N }),
      "kategoriakse?": obj({ "tittel?": S, "min?": N, "max?": N, "steg?": N }),
      "verdietiketter?": B, "desimaler?": I, "enhet?": S, "tegn?": tid({ "varighet?": sek }),
      "uthev?": arr(tid({ "til?": sek, indeks: I, "serie?": I })),
    }),
    el("varsel", { tittel: S, "tekst?": S, "app?": S }),
    el("lovkort", { "variant?": en("dialog", "kort"), "leddnr?": { type: "integer", minimum: 1 }, ...paragrafFelt }),
    el("utheving", {
      mal: anyOf(S, tuppel(4)), "stil?": en("ring", "spotlight", "markor", "understrek"), "farge?": en("fokus", "varsel", "signal"),
      "demp?": B, "pad?": N, "tekst?": S,
    }),
    el("pil", { start: anyOf(S, tuppel(2)), mal: anyOf(S, tuppel(2)), "bue?": N, "tekst?": S }),
  ];

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://leiv.local/kurs/snutter/snutt.schema.json",
    title: "Snutt (opplæringsfilm i Leiv), format 1",
    description: "Hjelp for redigeringsprogrammer. Fasiten er valider() i ui/src/snutt/format.ts (tider, lesetid, ankere og lovkilder sjekkes der).",
    type: "object",
    properties: {
      "//": {},
      $schema: S,
      format: konst(1),
      id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{2,79}$" },
      tittel: { type: "string", maxLength: 48 },
      beskrivelse: { type: "string", maxLength: 140 },
      varighet: { type: "number", minimum: 60, maximum: 120 },
      fiktiv: B,
      plakat: sek,
      kapitler: arr(obj({ start: sek, tittel: { type: "string", maxLength: 32 }, "stillbilde?": sek }), { minItems: 2, maxItems: 5 }),
      scener: arr(ref("Scene"), { minItems: 1 }),
      kontrollert: obj({ dato: S, leiv: S, av: S }),
    },
    required: ["format", "id", "tittel", "beskrivelse", "varighet", "kapitler", "scener"],
    additionalProperties: false,
    $defs: {
      Kurve: en("lin", "sine", "cubic", "ut", "utmyk", "mjuk", "inn", "pop"),
      Plass: anyOf(en("hel", "vindu", "midt", "venstre", "hoyre", "topp", "under-topp"), tuppel(4)),
      Sted: en("lokal", "sky"),
      Fargerolle: en("primar", "dempet", "ok", "varsel", "signal"),
      Bevegelse: obj({ type: en("ton", "glid", "loft", "skaler", "tegn"), "varighet?": sek, "side?": en("under", "over", "venstre", "hoyre"), "avstand?": N, "kurve?": ref("Kurve") }),
      Modellvalg: modellvalg,
      Markering: markering,
      Dokblokk: dokblokk,
      Skrivehendelse: skrivehendelse,
      Skrivefelt: skrivefelt,
      Melding: melding,
      Visning: visning,
      Popover: popover,
      Dialogfelt: dialogfelt,
      Scene: obj({
        id: S, "start?": sek, varighet: { type: "number", exclusiveMinimum: 0 }, "bakgrunn?": en("flate", "natt"),
        "overgang?": obj({ type: en("kutt", "ton", "via", "skyv", "gardin"), "varighet?": sek }),
        alt: anyOf({ type: "string", minLength: 1 }, arr(tid({ tekst: { type: "string", maxLength: 180 } }), { minItems: 1 })),
        "kamera?": arr(tid({ "mal?": S, "fokus?": tuppel(2), "zoom?": { type: "number", minimum: 1, maximum: 1.6 }, "kurve?": ref("Kurve"), "midt?": en("scene", "flate") })),
        "peker?": arr(tid({
          "mal?": S, "punkt?": tuppel(2), "forskyvning?": tuppel(2),
          "handling?": en("klikk", "dobbeltklikk", "grip", "slipp", "vis", "skjul"), "tips?": S,
          "objekt?": obj({ fil: S, "antall?": I }),
        })),
        "pekerStart?": tuppel(2),
        elementer: arr(ref("Element")),
      }),
      Element: { oneOf: elementer },
    },
  };
}

let hurtig: JsonSkjema | undefined;
/** Hele skjemaet (bygges én gang). Ikke endre objektet du får. */
export function lagSkjema(): JsonSkjema {
  return (hurtig ??= lagSkjemaet());
}

/** Elementtypene i skjemaets Element.oneOf, i rekkefølge. */
export function skjemaetsElementtyper(skjema: JsonSkjema = lagSkjema()): string[] {
  return (skjema.$defs?.Element?.oneOf ?? []).map((g) => String(g.properties?.type?.const));
}

/* ---------- Forslag ved stavefeil («Mente du …?») ---------- */

const normaliser = (s: string) =>
  s.toLocaleLowerCase("nb").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/[\s_-]+/g, "");

/** Redigeringsavstand med ombytting av to naboer (optimal string alignment). */
export function avstand(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const kost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + kost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

/** Det nærmeste av kandidatene, eller undefined når ingen ligner nok. */
export function forslag(ord: string, kandidater: Iterable<string>): string | undefined {
  const a = normaliser(ord);
  if (!a) return undefined;
  let beste: string | undefined;
  let besteAvstand = Infinity;
  for (const k of kandidater) {
    if (k === "//" || k === ord) continue;
    const b = normaliser(k);
    const d = a === b ? 0 : avstand(a, b);
    const lengst = Math.max(a.length, b.length);
    const grense = lengst <= 3 ? 1 : lengst <= 9 ? 2 : 3;
    if (d <= grense && d < besteAvstand) {
      beste = k;
      besteAvstand = d;
    }
  }
  return beste;
}

/* ---------- Tolken ---------- */

export type Skjemaart = "mangler" | "ukjent-nokkel" | "type" | "ukjent-type" | "verdi" | "lengde" | "antall" | "tall" | "monster";

export interface Skjemafeil {
  /** «scener[1].elementer[4].tekst». Tom for hele snutten. */
  sti: string;
  tekst: string;
  art: Skjemaart;
  /** Typen til det nærmeste elementet, meldingen eller visningen rundt feilen («bildetekst», «leiv» …). */
  i?: string;
}

const stiNokkel = (sti: string, k: string) => (sti ? `${sti}.${k}` : k);
const stiIndeks = (sti: string, i: number) => `${sti}[${i}]`;

type Jsontype = "string" | "number" | "boolean" | "array" | "object" | "null";
function jsontype(v: unknown): Jsontype {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  const t = typeof v;
  return t === "string" || t === "number" || t === "boolean" ? t : "object";
}
const TYPENAVN: Record<string, string> = {
  string: "tekst",
  number: "et tall",
  integer: "et heltall",
  boolean: "true eller false",
  array: "en liste",
  object: "et objekt",
  null: "null",
};
const vis = (v: unknown) => (typeof v === "string" ? `«${v}»` : JSON.stringify(v));
const listeOpp = (deler: string[]) => (deler.length <= 1 ? deler.join("") : `${deler.slice(0, -1).join(", ")} eller ${deler[deler.length - 1]}`);
const tallTekst = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

function slaaOpp(s: JsonSkjema, rot: JsonSkjema): JsonSkjema {
  let ut = s;
  for (let i = 0; ut.$ref && i < 20; i++) {
    const navn = ut.$ref.replace(/^#\/\$defs\//, "");
    ut = rot.$defs?.[navn] ?? {};
  }
  return ut;
}

/** Typene skjemaet godtar på øverste nivå (tom = alt). */
function godtatteTyper(s: JsonSkjema, rot: JsonSkjema): Set<string> {
  const r = slaaOpp(s, rot);
  if (r.type) return new Set([r.type === "integer" ? "number" : r.type]);
  if ("const" in r) return new Set([jsontype(r.const)]);
  if (r.enum) return new Set(r.enum.map(jsontype));
  const deler = r.anyOf ?? r.oneOf;
  if (deler) {
    const ut = new Set<string>();
    for (const d of deler) for (const t of godtatteTyper(d, rot)) ut.add(t);
    return ut;
  }
  return new Set();
}

/** Verdiene `type`-feltet kan ha i en gren av oneOf (diskriminatoren), eller undefined. */
function diskriminator(s: JsonSkjema, rot: JsonSkjema): unknown[] | undefined {
  const t = slaaOpp(s, rot).properties?.type;
  if (!t) return undefined;
  if ("const" in t) return [t.const];
  return t.enum;
}

/** Sjekker verdien mot skjemaet og legger feilene i `ut`. */
export function sjekkSkjema(verdi: unknown, skjema: JsonSkjema = lagSkjema(), sti = "", ut: Skjemafeil[] = [], rot: JsonSkjema = skjema, i?: string): Skjemafeil[] {
  const s = slaaOpp(skjema, rot);
  const legg = (art: Skjemaart, tekst: string, p = sti) => ut.push({ sti: p, tekst, art, ...(i ? { i } : {}) });

  if (s.oneOf) {
    const grener = s.oneOf.map((g) => ({ g, typer: diskriminator(g, rot) }));
    if (grener.every((x) => x.typer)) {
      if (jsontype(verdi) !== "object") return (legg("type", `Skal være et objekt, men er ${TYPENAVN[jsontype(verdi)]}.`), ut);
      const o = verdi as Record<string, unknown>;
      if (!("type" in o)) return (legg("mangler", "Mangler feltet «type».", stiNokkel(sti, "type")), ut);
      const treff = grener.find((x) => x.typer!.includes(o.type));
      if (!treff) {
        const alle = grener.flatMap((x) => x.typer!.map(String));
        const f = typeof o.type === "string" ? forslag(o.type, alle) : undefined;
        legg("ukjent-type", `Ukjent type ${vis(o.type)}.${f ? ` Mente du «${f}»?` : ` Gyldige typer: ${alle.join(", ")}.`}`, stiNokkel(sti, "type"));
        return ut;
      }
      return sjekkSkjema(verdi, treff.g, sti, ut, rot, typeof o.type === "string" ? o.type : i);
    }
  }
  const alternativer = s.anyOf ?? s.oneOf;
  if (alternativer) {
    const forsok = alternativer.map((g) => ({ g, feil: sjekkSkjema(verdi, g, sti, [], rot, i) }));
    if (forsok.some((f) => f.feil.length === 0)) return ut;
    const jt = jsontype(verdi);
    const passer = forsok.filter((f) => godtatteTyper(f.g, rot).has(jt));
    if (passer.length) {
      passer.sort((a, b) => a.feil.length - b.feil.length);
      ut.push(...passer[0].feil);
    } else {
      const typer = [...new Set(alternativer.flatMap((g) => [...godtatteTyper(g, rot)]))].map((t) => TYPENAVN[t] ?? t);
      legg("type", `Skal være ${listeOpp(typer)}, men er ${TYPENAVN[jt]}.`);
    }
    return ut;
  }

  if ("const" in s && verdi !== s.const) {
    legg("verdi", `Skal være ${vis(s.const)}, men er ${vis(verdi)}.`);
    return ut;
  }
  if (s.enum && !s.enum.includes(verdi)) {
    const f = typeof verdi === "string" ? forslag(verdi, s.enum.map(String)) : undefined;
    legg("verdi", `Ugyldig verdi ${vis(verdi)}.${f ? ` Mente du «${f}»?` : ""} Gyldige verdier: ${s.enum.map(vis).join(", ")}.`);
    return ut;
  }
  if (s.type) {
    const jt = jsontype(verdi);
    const ok = s.type === "integer" ? jt === "number" && Number.isInteger(verdi) : s.type === jt;
    if (!ok) {
      legg("type", `Skal være ${TYPENAVN[s.type]}, men er ${jt === "number" && s.type === "integer" ? `${vis(verdi)}` : TYPENAVN[jt]}.`);
      return ut;
    }
  }
  if (typeof verdi === "string") {
    const lengde = [...verdi].length;
    if (s.minLength !== undefined && lengde < s.minLength) legg("lengde", s.minLength === 1 ? "Teksten er tom." : `Teksten er ${lengde} tegn. Den skal være minst ${s.minLength}.`);
    if (s.maxLength !== undefined && lengde > s.maxLength) legg("lengde", `Teksten er ${lengde} tegn. Den kan være høyst ${s.maxLength}.`);
    if (s.pattern && !new RegExp(s.pattern, "u").test(verdi)) legg("monster", `${vis(verdi)} passer ikke mønsteret ${s.pattern}.`);
  }
  if (typeof verdi === "number") {
    if (s.minimum !== undefined && verdi < s.minimum) legg("tall", `${tallTekst(verdi)} er for lite. Det minste som er lov, er ${tallTekst(s.minimum)}.`);
    if (s.maximum !== undefined && verdi > s.maximum) legg("tall", `${tallTekst(verdi)} er for stort. Det største som er lov, er ${tallTekst(s.maximum)}.`);
    if (s.exclusiveMinimum !== undefined && verdi <= s.exclusiveMinimum) legg("tall", `${tallTekst(verdi)} må være større enn ${tallTekst(s.exclusiveMinimum)}.`);
  }
  if (Array.isArray(verdi)) {
    if (s.minItems !== undefined && verdi.length < s.minItems) legg("antall", `Listen har ${verdi.length} ${verdi.length === 1 ? "element" : "elementer"}. Den skal ha minst ${s.minItems}.`);
    if (s.maxItems !== undefined && verdi.length > s.maxItems) legg("antall", `Listen har ${verdi.length} elementer. Den kan ha høyst ${s.maxItems}.`);
    if (s.items) verdi.forEach((v, n) => sjekkSkjema(v, s.items!, stiIndeks(sti, n), ut, rot, i));
  }
  if (jsontype(verdi) === "object") {
    const o = verdi as Record<string, unknown>;
    const props = s.properties ?? {};
    for (const k of s.required ?? []) if (!(k in o)) legg("mangler", `Mangler feltet «${k}».`, stiNokkel(sti, k));
    for (const [k, v] of Object.entries(o)) {
      if (k in props) sjekkSkjema(v, props[k], stiNokkel(sti, k), ut, rot, i);
      else if (s.additionalProperties === false) {
        const f = forslag(k, Object.keys(props));
        legg("ukjent-nokkel", `Ukjent nøkkel «${k}».${f ? ` Mente du «${f}»?` : ""}`, stiNokkel(sti, k));
      }
    }
  }
  return ut;
}
