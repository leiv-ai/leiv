/**
 * Leivs tema for figurene: fargene, merkene, aksene og norsk tallformat.
 *
 * Ren TypeScript uten avhengigheter. Brukes av serveren, barneprosessen (PNG og SVG, alltid lyst tema) og tegneren i
 * visningsrammen (lyst eller mørkt etter Leivs tema). Flatene og tekstfargene er de samme som tokenene i
 * ui/src/stiler/tokens.css (test/figur-spes.test.ts sjekker det).
 */

export type Tema = "lys" | "mork";

/** Fargene i Leivs side som figuren bruker: flaten, tekst, dempet tekst og linjer. */
export const FLATER: Record<Tema, { flate: string; tekst: string; dempet: string; linje: string }> = {
  lys: { flate: "#ffffff", tekst: "#0d1726", dempet: "#556072", linje: "#e1e5ec" },
  mork: { flate: "#11161f", tekst: "#e8edf4", dempet: "#98a4b6", linje: "#232b37" },
};

/**
 * Fargerekken: fast rekkefølge, aldri gjentatt og aldri rangert. Kontrollert for fargesvakt syn og kontrast mot flatene
 * i begge temaer. De tre første består alle par, så punktdiagrammer med flere grupper får advarselen `v6`.
 */
export const FARGER: Record<Tema, readonly string[]> = {
  lys: ["#257de0", "#d9581c", "#009a7c", "#b98000", "#d95f92", "#008a17", "#6a4ce2", "#dc3c3d"],
  mork: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
};

/** Synlig fokusring i rammen. */
export const FOKUS: Record<Tema, string> = { lys: "#257de0", mork: "#338ced" };

export const SKRIFT = "Inter Variable, Inter, system-ui, sans-serif";

/** Norsk tallformat for d3-format: «3 200», «2 933,0», «−3» og «12 %». */
export const NB_TALL = { decimal: ",", thousands: " ", grouping: [3], currency: ["", " kr"], minus: "−", percent: " %" };

/** Norske datoer og måneder for d3-time-format. */
export const NB_TID = {
  dateTime: "%A %e. %B %Y kl. %H.%M",
  date: "%d.%m.%Y",
  time: "%H.%M.%S",
  periods: ["", ""],
  days: ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"],
  shortDays: ["søn.", "man.", "tir.", "ons.", "tor.", "fre.", "lør."],
  months: ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"],
  shortMonths: ["jan.", "feb.", "mar.", "apr.", "mai", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "des."],
};

/** Tittel og undertittel i temaet: størrelse og vekt (de samme som i `leivConfig`, testen sjekker det). */
export const TITTELSKRIFT = { tittel: { storrelse: 14, vekt: 600 }, undertittel: { storrelse: 12.5, vekt: 400 } } as const;

/** Bryter en tekst i linjer som er høyst `bredde` px brede, målt med `mal`. Et ord som er bredere enn linjen, står alene. */
export function brytLinjer(tekst: string, bredde: number, mal: (s: string) => number): string[] {
  const linjer: string[] = [];
  let linje = "";
  for (const ord of tekst.split(/\s+/).filter(Boolean)) {
    const lengre = linje ? `${linje} ${ord}` : ord;
    if (!linje || mal(lengre) <= bredde) linje = lengre;
    else {
      linjer.push(linje);
      linje = ord;
    }
  }
  if (linje) linjer.push(linje);
  return linjer;
}

/**
 * Tittelen og undertittelen brutt i linjer som får plass i `bredde` px, med `limit` lik bredden (et ord som ikke får
 * plass alene, avkortes med «…»). Uten bryting tok autosize «fit» med tittelen, så en lang undertittel gjorde plottet
 * smalere (444 av 640 px), og i panelet ble tittelen klippet. `mal` gir bredden i px for
 * en tekst med en størrelse og vekt. Gir spesifikasjonen uendret når den ikke har en tittel.
 */
export function brytTittel(spes: Record<string, unknown>, bredde: number, mal: (tekst: string, storrelse: number, vekt: number) => number): Record<string, unknown> {
  const t = spes.title;
  if (t === undefined || t === null || !(bredde > 0)) return spes;
  const tittel: Record<string, unknown> = typeof t === "string" || Array.isArray(t) ? { text: t } : typeof t === "object" ? { ...(t as Record<string, unknown>) } : {};
  const tall = (v: unknown, standard: number) => (typeof v === "number" && v > 0 ? v : standard);
  const vekt = (v: unknown, standard: number) => (typeof v === "number" ? v : v === "bold" ? 700 : v === "normal" ? 400 : standard);
  const bryt = (v: unknown, storrelse: number, tykkelse: number): unknown => {
    const deler = typeof v === "string" ? [v] : Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
    if (!deler) return v;
    const linjer = deler.flatMap((d) => brytLinjer(d, bredde, (s) => mal(s, storrelse, tykkelse)));
    return linjer.length === 1 ? linjer[0] : linjer.length ? linjer : v;
  };
  const S = TITTELSKRIFT;
  if (tittel.text !== undefined) tittel.text = bryt(tittel.text, tall(tittel.fontSize, S.tittel.storrelse), vekt(tittel.fontWeight, S.tittel.vekt));
  if (tittel.subtitle !== undefined) tittel.subtitle = bryt(tittel.subtitle, tall(tittel.subtitleFontSize, S.undertittel.storrelse), vekt(tittel.subtitleFontWeight, S.undertittel.vekt));
  tittel.limit = Math.floor(bredde);
  return { ...spes, title: tittel };
}

const BREDDEUTTRYKK = /^width \/ (\d+) (>=|<) (\d+(?:\.\d+)?) \? ('[^']*'|-?\d+(?:\.\d+)?|true|false) : ('[^']*'|-?\d+(?:\.\d+)?|true|false)$/;
const erObjekt = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Uttrykkene enkel form lager for etikettene på x («width / 6 >= 64 ? 0 : -40»), regnet ut for en plottbredde.
 * Vega regner ikke høyden på nytt når vinkelen kommer fra et uttrykk, så skrå etiketter ble klippet nederst. Leivs
 * tegnere gir derfor Vega faste verdier. Andre uttrykk står urørt.
 */
export function losBreddeuttrykk(spes: Record<string, unknown>, plottbredde: number): Record<string, unknown> {
  const enc = spes.encoding;
  if (!erObjekt(enc) || !erObjekt(enc.x) || !erObjekt(enc.x.axis)) return spes;
  const akse: Record<string, unknown> = { ...enc.x.axis };
  let endret = false;
  for (const [k, v] of Object.entries(akse)) {
    const m = erObjekt(v) && typeof v.expr === "string" ? BREDDEUTTRYKK.exec(v.expr) : null;
    if (!m) continue;
    const per = plottbredde / Number(m[1]);
    const verdi = (m[2] === ">=" ? per >= Number(m[3]) : per < Number(m[3])) ? m[4]! : m[5]!;
    akse[k] = verdi.startsWith("'") ? verdi.slice(1, -1) : verdi === "true" ? true : verdi === "false" ? false : Number(verdi);
    endret = true;
  }
  return endret ? { ...spes, encoding: { ...enc, x: { ...enc.x, axis: akse } } } : spes;
}

/** Største bredde på en kategorietikett i px. Et lengre navn avkortes med «…», og hele navnet står i verktøytipset. */
export const ETIKETTGRENSE = 140;

/** Kategoriene på x: fra skalaen, fra feltene i en «fold», eller de ulike verdiene i dataene (også fra «datasets»). */
function kategorier(spes: Record<string, unknown>, del: Record<string, unknown>, x: Record<string, unknown>): string[] | null {
  const felt = x.field as string;
  if (erObjekt(x.scale) && Array.isArray(x.scale.domain)) return x.scale.domain.map(String);
  for (const kilde of [del, spes]) {
    for (const t of Array.isArray(kilde.transform) ? kilde.transform : []) {
      if (erObjekt(t) && Array.isArray(t.fold) && (Array.isArray(t.as) ? t.as[0] : "key") === felt) return t.fold.map(String);
    }
  }
  const data = erObjekt(del.data) ? del.data : erObjekt(spes.data) ? spes.data : null;
  const rader = !data ? null : Array.isArray(data.values) ? data.values : typeof data.name === "string" && erObjekt(spes.datasets) && Array.isArray(spes.datasets[data.name]) ? spes.datasets[data.name] : null;
  if (!rader) return null;
  const ulike = new Set<string>();
  for (const r of rader as unknown[]) if (erObjekt(r) && Object.hasOwn(r, felt) && r[felt] !== null && r[felt] !== undefined) ulike.add(String(r[felt]));
  return ulike.size ? [...ulike] : null;
}

/** Står i tittelen på x-aksen når det er for trangt til at alle kategorinavnene kan vises. */
export const SKJULTE_NAVN = "noen navn er skjult";

/** Om autosize gjør `width` til bredden på hele figuren (med aksene), ikke bare plottet. */
const passer = (autosize: unknown) => {
  const type = erObjekt(autosize) ? autosize.type : autosize;
  return type === "fit" || type === "fit-x";
};

/**
 * Etikettene på en x-akse med kategorier (nominal eller ordinal), regnet ut for plassen per kategori. Temaet har
 * vannrette etiketter, og Vega skjuler etiketter som overlapper. Her blir etikettene vannrette når alle får plass,
 * ellers skrå (−40°), og loddrette (−90°) når det er trangt. Først under 14 px per kategori vises noen av etikettene
 * (strekene står for alle), og da står det i tittelen på aksen at noen navn er skjult. Lange navn avkortes, og hele
 * navnet står i verktøytipset. Plassen er `width` når spesifikasjonen har fast bredde (også `{step}` og i en facet),
 * ellers `plottbredde`. Vannrette etiketter som spesifikasjonen selv ber om (`labelAngle: 0`), blir skrå bare når de
 * ellers ville overlappet. Gjelder `encoding.x` øverst, i lagene og i `spec` under `facet`.
 */
export function tilpassKategoriakse(spes: Record<string, unknown>, plottbredde: number, mal: (tekst: string, storrelse: number, vekt: number) => number): Record<string, unknown> {
  /** Plassen per kategori i px for en del med bredden `w`. Uten bredde regnes det med `plottbredde`. */
  const plass = (w: unknown, antall: number, fit: boolean): number | null => {
    if (typeof w === "number" && w > 0 && !fit) return w / antall;
    if (erObjekt(w) && typeof w.step === "number" && w.step > 0) return w.step;
    if (typeof w === "number" && w > 0) return Math.max(0, Math.min(w - 56, plottbredde > 0 ? plottbredde : w) - 30) / antall;
    return plottbredde > 0 ? Math.max(0, plottbredde - 30) / antall : null;
  };
  const tilpass = (del: Record<string, unknown>, bredde: unknown, fit: boolean): Record<string, unknown> => {
    const enc = del.encoding;
    if (!erObjekt(enc) || !erObjekt(enc.x) || typeof enc.x.field !== "string" || (enc.x.type !== "nominal" && enc.x.type !== "ordinal") || enc.x.axis === null) return del;
    if (enc.x.bin || enc.x.timeUnit) return del;
    const navn = kategorier(spes, del, enc.x);
    // Årstall og andre tall i rekkefølge beholder temaet: der er det greit at annenhver står.
    if (!navn || navn.every((s) => /^-?\d+([.,]\d+)?$/.test(s.trim()))) return del;
    const akse: Record<string, unknown> = erObjekt(enc.x.axis) ? { ...enc.x.axis } : {};
    const grense = typeof akse.labelLimit === "number" && akse.labelLimit > 0 ? akse.labelLimit : ETIKETTGRENSE;
    const storrelse = typeof akse.labelFontSize === "number" && akse.labelFontSize > 0 ? akse.labelFontSize : 12;
    const hele = navn.map((s) => mal(s, storrelse, 400));
    const bredder = hele.map((b) => Math.min(grense, b));
    // To naboetiketter deler plassen mellom stolpene. Plottet er smalere enn anslått når y-aksen har lange tall.
    let behov = bredder.length === 1 ? bredder[0]! : 0;
    for (let i = 1; i < bredder.length; i++) behov = Math.max(behov, (bredder[i - 1]! + bredder[i]!) / 2);
    const per = plass(bredde, navn.length, fit);
    if (per === null) return del;
    const vannrett = per >= behov + 8;
    if ((akse.labelAngle === undefined && akse.labelOverlap === undefined) || (akse.labelAngle === 0 && !vannrett)) {
      if (vannrett) Object.assign(akse, { labelAngle: 0, labelAlign: "center", labelBaseline: "top", labelOverlap: false });
      else if (per >= 22) Object.assign(akse, { labelAngle: -40, labelAlign: "right", labelBaseline: "top", labelOverlap: false });
      else Object.assign(akse, { labelAngle: -90, labelAlign: "right", labelBaseline: "middle", labelOverlap: per >= 14 ? false : "parity" });
      akse.labelLimit = grense;
      if (akse.labelOverlap === "parity") {
        // Ikke plass til alle navnene: Vega viser noen av dem, og tittelen på aksen sier at resten er skjult.
        const tittel = akse.title !== undefined ? akse.title : enc.x.title !== undefined ? enc.x.title : enc.x.field;
        akse.title = typeof tittel === "string" && tittel.trim() ? `${tittel} (${SKJULTE_NAVN})` : Array.isArray(tittel) && tittel.length ? [...tittel, `(${SKJULTE_NAVN})`] : SKJULTE_NAVN[0]!.toUpperCase() + SKJULTE_NAVN.slice(1);
      }
    }
    if (hele.some((b) => b > grense) && akse.encode === undefined) {
      akse.encode = { labels: { interactive: true, update: { tooltip: { signal: "datum.label" } } } };
    }
    return { ...del, encoding: { ...enc, x: { ...enc.x, axis: akse } } };
  };
  const fit = passer(spes.autosize);
  const medLag = (del: Record<string, unknown>, bredde: unknown): Record<string, unknown> => {
    const ut = tilpass(del, bredde, fit);
    return Array.isArray(ut.layer) ? { ...ut, layer: ut.layer.map((l) => (erObjekt(l) ? tilpass(l, l.width ?? bredde, fit) : l)) } : ut;
  };
  // En facet tegner `spec` én gang per verdi, med bredden i `spec`. Uten bredde gir Vega-Lite 20 px per kategori.
  if (erObjekt(spes.facet) && erObjekt(spes.spec)) return { ...spes, spec: medLag(spes.spec, spes.spec.width ?? { step: 20 }) };
  return medLag(spes, spes.width);
}

/**
 * Vega-Lite-config for Leivs tema. Linjer 2 px, punkter 8 px, stolper med avrundet ende og 1 px kant i flatefargen,
 * rutenett bare langs y, ingen ramme rundt plottet, forklaring øverst med sirkler, og ingen animasjoner.
 */
export function leivConfig(tema: Tema): Record<string, unknown> {
  const f = FLATER[tema];
  const farger = [...FARGER[tema]];
  return {
    background: null,
    font: SKRIFT,
    padding: 8,
    view: { stroke: null },
    mark: { color: farger[0] },
    range: { category: farger },
    title: { color: f.tekst, fontSize: 14, fontWeight: 600, anchor: "start", subtitleColor: f.dempet, subtitleFontSize: 12.5, offset: 12, font: SKRIFT },
    axis: {
      labelColor: f.dempet,
      titleColor: f.dempet,
      labelFontSize: 12,
      titleFontSize: 12,
      titleFontWeight: 500,
      gridColor: f.linje,
      domainColor: f.linje,
      tickColor: f.linje,
      labelFont: SKRIFT,
      titleFont: SKRIFT,
    },
    axisX: { grid: false, labelAngle: 0, labelOverlap: "parity", labelSeparation: 6 },
    axisY: { grid: true, labelOverlap: true, domain: false, ticks: false },
    axisBand: { grid: false },
    legend: {
      labelColor: f.tekst,
      titleColor: f.dempet,
      labelFontSize: 12,
      titleFontSize: 12,
      orient: "top",
      direction: "horizontal",
      symbolType: "circle",
      labelFont: SKRIFT,
      titleFont: SKRIFT,
    },
    header: { labelColor: f.tekst, titleColor: f.dempet, labelFont: SKRIFT, titleFont: SKRIFT },
    line: { strokeWidth: 2, point: false },
    point: { filled: true, size: 64 },
    bar: { cornerRadiusEnd: 4, stroke: f.flate, strokeWidth: 1 },
    arc: { stroke: f.flate, strokeWidth: 1 },
    rule: { color: f.dempet },
    text: { color: f.tekst, font: SKRIFT },
  };
}
