/**
 * Loggen over språkvask med NB Borealis: `sprakvask.json` i rotmappen (ikke i kurs/, som pakkes med appen).
 *
 * Nøkkelen er `hashTekst()` av den normaliserte sluttteksten, altså teksten slik den står i fila etter vasken. Porten
 * (test/kurs-sprakvask.test.ts) slår opp hver tekstbit i kurset her. Én post per linje, sortert på kilde og nøkkel, så
 * diffene blir små.
 */
import fs from "node:fs";
import { hashTekst, normaliser, type Malform, type Overstyring, type Segment } from "./uttrekk.ts";

export type Utfall = "godtatt" | "delvis" | "avvist" | "uendret";
export const UTFALL: Utfall[] = ["godtatt", "delvis", "avvist", "uendret"];

/** Andre vask av en sluttekst redaktøren skrev selv (`delvis`). */
export interface Kontroll {
  modell: string;
  dato: string;
  utfall: "uendret" | "avvist";
  forslag?: string;
  grunn?: string;
}

export interface Loggpost {
  /** Fila (eller --kilde) teksten ble registrert fra første gang. */
  kilde: string;
  modell: string;
  /** ÅÅÅÅ-MM-DD */
  dato: string;
  utfall: Utfall;
  /** Borealis' forslag, bare når det ikke ble godtatt helt (`delvis` og `avvist`). */
  forslag?: string;
  grunn?: string;
  /** Bare for `delvis`: sluttteksten er vasket én gang til. Uten den er teksten ikke ferdig. */
  kontroll?: Kontroll;
}

export interface Logg {
  format: 1;
  /** Målform for en fil (nøkkel = filstien) eller en tekst (nøkkel = hash), når gjetningen blir feil. */
  overstyr: Overstyring;
  poster: Record<string, Loggpost>;
}

export const tomLogg = (): Logg => ({ format: 1, overstyr: {}, poster: {} });

export function lesLogg(fil: string): Logg {
  if (!fs.existsSync(fil)) return tomLogg();
  const d = JSON.parse(fs.readFileSync(fil, "utf8")) as Partial<Logg>;
  return { format: 1, overstyr: d.overstyr ?? {}, poster: d.poster ?? {} };
}

const POSTFELT: (keyof Loggpost)[] = ["kilde", "modell", "dato", "utfall", "forslag", "grunn", "kontroll"];
const KONTROLLFELT: (keyof Kontroll)[] = ["modell", "dato", "utfall", "forslag", "grunn"];

function ordnet<T extends object>(o: T, rekkefolge: (keyof T)[]): Partial<T> {
  const ut: Partial<T> = {};
  for (const k of rekkefolge) if (o[k] !== undefined && o[k] !== "") ut[k] = o[k];
  return ut;
}

/** Loggen som tekst: én post per linje, sortert på kilde og så nøkkel, og faste feltrekkefølger. */
export function loggTekst(logg: Logg): string {
  const poster = Object.entries(logg.poster).sort(([ha, a], [hb, b]) => (a.kilde < b.kilde ? -1 : a.kilde > b.kilde ? 1 : ha < hb ? -1 : ha > hb ? 1 : 0));
  const linje = ([h, p]: [string, Loggpost]) => {
    const kontroll = p.kontroll ? ordnet(p.kontroll, KONTROLLFELT) : undefined;
    return `    ${JSON.stringify(h)}: ${JSON.stringify({ ...ordnet(p, POSTFELT), ...(kontroll ? { kontroll } : {}) })}`;
  };
  const overstyr = Object.entries(logg.overstyr).sort(([a], [b]) => (a < b ? -1 : 1));
  return [
    "{",
    '  "format": 1,',
    `  "overstyr": {${overstyr.length ? "\n" + overstyr.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n  " : ""}},`,
    `  "poster": {${poster.length ? "\n" + poster.map(linje).join(",\n") + "\n  " : ""}}`,
    "}",
    "",
  ].join("\n");
}

export function skrivLogg(fil: string, logg: Logg): void {
  fs.writeFileSync(fil, loggTekst(logg));
}

/** Teksten er ferdig vasket: den står i loggen, og er den skrevet av redaktøren selv (`delvis`), er den vasket én gang til. */
export function erFerdig(logg: Logg, hash: string): boolean {
  const p = logg.poster[hash];
  return !!p && (p.utfall !== "delvis" || !!p.kontroll);
}

/** Venter på andre vask (`delvis` uten `kontroll`). */
export const venterPaKontroll = (logg: Logg, hash: string) => logg.poster[hash]?.utfall === "delvis" && !logg.poster[hash]?.kontroll;

/** Segmentene som ikke er ferdig vasket. */
export function mangler(segmenter: Segment[], logg: Logg): Segment[] {
  return segmenter.filter((s) => !erFerdig(logg, hashTekst(s.tekst)));
}

/* =====================================================================================================================
   Registrering av redaktørens beslutninger
   ===================================================================================================================== */

/** Én post i forslagsfila (ut/sprakvask/forslag.json). Redaktøren fyller inn `beslutning`, og `grunn`/`sluttekst` ved behov. */
export interface Forslagspost {
  /** Første sted teksten står («<fil>:<sted>»). */
  id: string;
  /** godtatt | delvis | avvist | uendret. Tom = ikke bestemt ennå. */
  beslutning: Utfall | "";
  /** Påkrevd ved avvist og delvis: hvorfor forslaget (eller deler av det) ikke er brukt. */
  grunn: string;
  /** Påkrevd ved delvis: teksten slik den skal stå. */
  sluttekst: string;
  original: string;
  borealis: string;
  /** Ord-diff: ~~fjernet~~ og **lagt til**. */
  diff: string;
  endret: boolean;
  advarsler: string[];
  /** false når beskyttet tekst (UI-ord, kode, lenker, markeringer) er endret eller borte. Kan da ikke godtas som det er. */
  trygg: boolean;
  /** 2 = andre vask av en sluttekst redaktøren skrev (`delvis`). */
  runde: 1 | 2;
  mal: Malform;
  hash: string;
  fil: string;
  /** Alle steder teksten står (samme tekst vaskes én gang). */
  steder: Pick<Segment, "id" | "fil" | "sted" | "plass">[];
  /** Vasket sammen med andre korte tekster i én forespørsel. */
  samlet?: boolean;
  /** Tid Borealis brukte (0 = fra bufferen). */
  ms: number;
}

export interface Forslagsfil {
  format: 1;
  hjelp: string;
  laget: string;
  modell: string;
  stil: string;
  poster: Forslagspost[];
}

export const FORSLAG_HJELP =
  "Fyll inn «beslutning» for hver post: «godtatt» (Borealis-teksten brukes), «delvis» (skriv «sluttekst» og «grunn»), " +
  "«avvist» (skriv «grunn») eller «uendret» (Borealis endret ingenting, fylt inn på forhånd). Bruk forslaget med mindre det " +
  "endrer fakta, UI-ord eller sitater, eller gjør teksten dårligere. Kjør så: npm run sprakvask -- --registrer <denne fila> --skriv-inn";

export interface Registrering {
  logg: Logg;
  /** Sluttteksten per post som ble registrert (for --skriv-inn). */
  slutt: { post: Forslagspost; tekst: string }[];
  telling: Record<Utfall | "kontrollert" | "uten", number>;
  feil: string[];
  merknader: string[];
}

/**
 * Leser beslutningene i forslagsfila og fører dem inn i loggen (som kopieres, ikke endres). Poster uten beslutning hoppes over.
 * Feil i en post (manglende grunn, «uendret» på en endret tekst …) gir en melding, og posten registreres ikke.
 */
export function registrer(gammel: Logg, forslag: Forslagsfil, valg: { dato?: string; kilde?: (p: Forslagspost) => string } = {}): Registrering {
  const logg: Logg = { format: 1, overstyr: { ...gammel.overstyr }, poster: { ...gammel.poster } };
  const dato = valg.dato ?? new Date().toISOString().slice(0, 10);
  const telling: Registrering["telling"] = { godtatt: 0, delvis: 0, avvist: 0, uendret: 0, kontrollert: 0, uten: 0 };
  const feil: string[] = [];
  const merknader: string[] = [];
  const slutt: Registrering["slutt"] = [];
  const modell = forslag.modell;

  for (const p of forslag.poster) {
    const b = (p.beslutning ?? "").trim() as Utfall | "";
    const navn = `${p.id} («${kort(p.original)}»)`;
    if (!b) {
      telling.uten++;
      continue;
    }
    if (!UTFALL.includes(b)) {
      feil.push(`${navn}: ukjent beslutning «${b}». Bruk godtatt, delvis, avvist eller uendret.`);
      continue;
    }
    const grunn = (p.grunn ?? "").trim();
    const sluttekst = (p.sluttekst ?? "").trim();
    // `endret` er også satt når Borealis bare endret et «sitat» (som er satt tilbake): da skal redaktøren ha bestemt seg.
    const endret = p.endret === true || normaliser(p.borealis) !== normaliser(p.original);
    const kilde = valg.kilde?.(p) ?? p.fil;
    const hash = hashTekst(p.original);
    if (hash !== p.hash) {
      feil.push(`${navn}: «original» er endret i forslagsfila. Lag forslaget på nytt.`);
      continue;
    }

    let tekst: string;
    if (b === "uendret") {
      if (endret) {
        feil.push(
          normaliser(p.borealis) === normaliser(p.original)
            ? `${navn}: Borealis foreslo å endre et sitat eller UI-ord (${p.advarsler.join(" ")}). Velg godtatt (teksten står som den er), delvis (ta forslaget inn selv) eller avvist.`
            : `${navn}: Borealis endret teksten, så den kan ikke registreres som uendret. Velg godtatt, delvis eller avvist.`,
        );
        continue;
      }
      tekst = p.original;
    } else if (b === "godtatt") {
      if (!p.trygg) {
        feil.push(`${navn}: forslaget endrer beskyttet tekst (${p.advarsler.join(" ")}). Bruk delvis og skriv sluttteksten selv.`);
        continue;
      }
      if (!endret) {
        merknader.push(`${navn}: Borealis endret ingenting, registrert som uendret.`);
      } else if (p.advarsler.length) {
        merknader.push(`${navn}: godtatt med advarsel: ${p.advarsler.join(" ")}`);
      }
      tekst = p.borealis;
    } else if (b === "avvist") {
      if (!grunn) {
        feil.push(`${navn}: «avvist» krever en grunn.`);
        continue;
      }
      tekst = p.original;
    } else {
      if (!sluttekst) {
        feil.push(`${navn}: «delvis» krever «sluttekst».`);
        continue;
      }
      if (!grunn) {
        feil.push(`${navn}: «delvis» krever en grunn (hva i forslaget som ikke er brukt, og hvorfor).`);
        continue;
      }
      // Et utrygt forslag kan ikke godtas. Vil redaktøren likevel ha akkurat den teksten, skriver hen den som sluttekst.
      if (p.trygg !== false && normaliser(sluttekst) === normaliser(p.borealis)) {
        feil.push(`${navn}: sluttteksten er lik Borealis-teksten. Bruk godtatt.`);
        continue;
      }
      if (normaliser(sluttekst) === normaliser(p.original)) {
        feil.push(`${navn}: sluttteksten er lik originalen. Bruk avvist.`);
        continue;
      }
      tekst = sluttekst;
    }

    const utfall: Utfall = b === "godtatt" && !endret ? "uendret" : b;
    const forrige = logg.poster[hash];
    if (p.runde === 2 && forrige && forrige.utfall === "delvis" && !forrige.kontroll && (utfall === "uendret" || utfall === "avvist")) {
      // Andre vask av redaktørens tekst: teksten blir stående. Kontrollen føres på posten.
      logg.poster[hash] = {
        ...forrige,
        kontroll: { modell, dato, utfall, ...(utfall === "avvist" ? { forslag: p.borealis, grunn } : {}) },
      };
      telling.kontrollert++;
      slutt.push({ post: p, tekst });
      continue;
    } else {
      // Ny sluttekst. En ventende delvis-post for originalen er erstattet og fjernes.
      if (p.runde === 2 && forrige && forrige.utfall === "delvis" && !forrige.kontroll) delete logg.poster[hash];
      const ny: Loggpost = {
        kilde,
        modell,
        dato,
        utfall,
        ...(utfall === "delvis" || utfall === "avvist" ? { forslag: p.borealis } : {}),
        ...(utfall === "delvis" || utfall === "avvist" ? { grunn } : {}),
      };
      // En ferdig post for samme tekst beholdes (første registrering gjelder).
      const nokkel = hashTekst(tekst);
      if (!erFerdig(logg, nokkel)) logg.poster[nokkel] = ny;
      if (utfall === "delvis") merknader.push(`${navn}: sluttteksten må vaskes én gang til. Kjør --forslag på nytt etter --skriv-inn.`);
    }
    telling[utfall]++;
    slutt.push({ post: p, tekst });
  }
  return { logg, slutt, telling, feil, merknader };
}

const kort = (t: string) => (t.length > 50 ? `${t.slice(0, 47)}…` : t).replace(/\s+/g, " ");

/* =====================================================================================================================
   Oversikt over det som mangler (--sjekk og porten)
   ===================================================================================================================== */

/** Oversikten over manglende tekster per fil (brukes også av porten). */
export function mangelTekst(mangel: Segment[], iAlt: number, perFil = 5): string {
  if (!mangel.length) return `Alle ${iAlt} tekstene er språkvasket med NB Borealis og registrert i sprakvask.json.`;
  const unike = new Set(mangel.map((s) => s.tekst)).size;
  const filer = [...new Set(mangel.map((s) => s.fil))];
  const linjer = [
    `${mangel.length} av ${iAlt} tekster (${unike} ulike) er ikke språkvasket med NB Borealis og registrert i sprakvask.json.`,
    "",
  ];
  for (const fil of filer) {
    const her = mangel.filter((s) => s.fil === fil);
    linjer.push(`  ${fil}: ${her.length}`);
    for (const s of her.slice(0, perFil)) linjer.push(`    ${s.sted}: «${s.tekst.replace(/\s+/g, " ").slice(0, 60)}${s.tekst.length > 60 ? "…" : ""}»`);
    if (her.length > perFil) linjer.push(`    … og ${her.length - perFil} til`);
  }
  linjer.push(
    "",
    "Slik retter du det:",
    `  1. npm run sprakvask -- --forslag ${filer.length <= 3 ? filer.join(" ") : "kurs/"}`,
    "  2. Fyll inn «beslutning» per tekst i ut/sprakvask/forslag.json (se ut/sprakvask/rapport.md).",
    "  3. npm run sprakvask -- --registrer ut/sprakvask/forslag.json --skriv-inn",
    "Se «Språkvask av innhold» i CONTRIBUTING.md.",
  );
  return linjer.join("\n");
}
