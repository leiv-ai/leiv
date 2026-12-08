/* =====================================================================
   valider(): sjekker en snutt (form som skjemaet, tider, lesetid, kapitler, peker, kamera, ankere, lovkilder,
   alt-tekster og størrelse). Typene og reglene står i format.ts, som også eksporterer valider().
   Egen fil, så spilleren kan laste valideringen for seg (import("./valider")) og motorbiten blir mindre.
   Ren TS uten DOM.
   ===================================================================== */

import { forslag, lagSkjema, sjekkSkjema, type Skjemafeil } from "./skjema";
import {
  STYRKENIVAER, VERKTOY_MED_GODKJENNINGSTEKST, VERKTOY_MED_STEGTEKST, koblingHarGodkjenningstekst, koblingHarStegtekst, tolkVerktoynavn,
  type Regel, type Valideringsmelding, type Valideringsresultat, type Valideringsvalg,
} from "./format";
import { TIDSREGLER, lesetid, ordAntall } from "./regler";
import { SKRIVING, skrivetider } from "./tid";

/** «scener[1].elementer[4].tekst: Bildeteksten …» */
export function meldingTilTekst(m: Valideringsmelding): string {
  return m.sti ? `${m.sti}: ${m.tekst}` : m.tekst;
}

type O = Record<string, unknown>;
const erObj = (v: unknown): v is O => typeof v === "object" && v !== null && !Array.isArray(v);
const tall = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const tekst = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objekter = (v: unknown): O[] => liste(v).filter(erObj);
const EPS = 1e-6;
/** «2,4» – avrundet til to desimaler, med komma. */
const t2 = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const sek = (n: number) => `${t2(n)} s`;
const utf8 = (s: string) => new TextEncoder().encode(s).length;

/** Kaller f for hvert objekt i treet (også i lister), med stien. */
function gaGjennom(v: unknown, sti: string, f: (o: O, sti: string) => void): void {
  if (Array.isArray(v)) v.forEach((x, i) => gaGjennom(x, `${sti}[${i}]`, f));
  else if (erObj(v)) {
    f(v, sti);
    for (const [k, x] of Object.entries(v)) if (k !== "//" && typeof x === "object" && x !== null) gaGjennom(x, sti ? `${sti}.${k}` : k, f);
  }
}

/** Elementene i scenen, også barna i grupper, med sti. */
function alleElementer(elementer: unknown, sti: string): { e: O; sti: string }[] {
  const ut: { e: O; sti: string }[] = [];
  liste(elementer).forEach((e, i) => {
    if (!erObj(e)) return;
    const s = `${sti}[${i}]`;
    ut.push({ e, sti: s });
    if (e.type === "gruppe") ut.push(...alleElementer(e.barn, `${s}.barn`));
  });
  return ut;
}

/** Nøkler som er tidspunkter (sekunder fra scenens start) når verdien er et tall. */
const TIDSNOKLER = ["t", "fra", "til", "lim", "stoppet", "kopiert", "ferdig", "send", "lagre", "kjorNaa", "lost", "borte", "endres", "utfoldet", "apen", "varsle", "kjorHvisAv", "valgT"];

/* ---------- Hjelpere for tekst i Markdown ---------- */

/** Ord i brødteksten til et Leiv-svar: uten tabeller og lister. */
function brodtekstord(md: string): number {
  let n = 0;
  for (const linje of md.split("\n")) {
    const l = linje.trim();
    if (!l || l.startsWith("|") || /^([-*+]|\d+[.)])\s/.test(l)) continue;
    n += l.replace(/[#>*_`~[\]()]/g, " ").split(/\s+/).filter((o) => /[\p{L}\p{N}]/u.test(o)).length;
  }
  return n;
}
/** Antall rader (uten overskriftsraden) i hver Markdown-tabell. */
function markdownTabellrader(md: string): number[] {
  const ut: number[] = [];
  let rader = 0;
  let skille = false;
  const avslutt = () => {
    if (rader) ut.push(Math.max(0, rader - 1 - (skille ? 1 : 0)));
    rader = 0;
    skille = false;
  };
  for (const linje of md.split("\n")) {
    const l = linje.trim();
    if (l.startsWith("|")) {
      rader++;
      if (/^\|?\s*:?-{2,}/.test(l)) skille = true;
    } else avslutt();
  }
  avslutt();
  return ut;
}

/* ---------- Skjemafeil → meldinger ---------- */

function fraSkjemafeil(f: Skjemafeil): Valideringsmelding {
  const { sti, art } = f;
  const m = (regel: Regel, t = f.tekst): Valideringsmelding => ({ sti, tekst: t, regel });
  const tallI = (t: string) => /(-?\d+(?:,\d+)?)/.exec(t)?.[1] ?? "";
  if (sti === "format") return m("format", "format må være 1.");
  if (sti === "id") return m("id", art === "mangler" ? f.tekst : "id kan bare ha små bokstaver (a–z), tall og bindestrek, og må være 3–80 tegn. Den må være lik filnavnet.");
  if (sti === "varighet" && art === "tall") {
    return m("varighet", /stort/.test(f.tekst)
      ? `Filmen varer ${tallI(f.tekst)} s. Den kan vare høyst ${TIDSREGLER.maksVarighet} s.`
      : `Filmen varer ${tallI(f.tekst)} s. Den må vare minst ${TIDSREGLER.minVarighet} s.`);
  }
  if (sti === "kapitler" && art === "antall") {
    const n = tallI(f.tekst);
    return m("kapitler", `Filmen har ${n} ${n === "1" ? "kapittel" : "kapitler"}. Bruk 2–5, helst 3–4.`);
  }
  if (/^scener\[\d+\]\.alt$/.test(sti)) {
    if (art === "mangler") return m("alt", "Scenen mangler alt: en kort beskrivelse av det som vises, til tekstversjonen.");
    return m("alt", "alt er tom. Skriv kort hva som vises i scenen.");
  }
  if (/\.alt\[\d+\]\.tekst$/.test(sti) && art === "lengde") return m("alt", `${f.tekst} Del beskrivelsen i flere biter.`);
  if (/\.kamera\[\d+\]\.zoom$/.test(sti) && art === "tall") return m("zoom", `Zoom ${tallI(f.tekst)} er utenfor ${t2(TIDSREGLER.zoomMin)}–${t2(TIDSREGLER.zoomMaks)}.`);
  if (/(^|\.)kilde$/.test(sti) && art === "mangler") return m("kilde", "Lovteksten mangler kilde. Skriv lov, paragraf og datoen du kontrollerte teksten (lov vis).");
  if (/(^|\.)kilde\./.test(sti)) return m("kilde");
  if (art === "lengde" && sti.endsWith(".tekst") && f.i === "bildetekst") return m("bildetekst", `Bildeteksten er for lang. ${f.tekst}`);
  if (art === "lengde" && sti.endsWith(".tekst") && f.i === "utsagn") return m("utsagn", `Utsagnet er for langt. ${f.tekst}`);
  if (art === "lengde" && f.i === "tittelkort") return m("tittelkort", `${sti.endsWith("undertittel") ? "Undertittelen" : "Tittelen"} er for lang. ${f.tekst}`);
  return m(art);
}

/* ---------- Selve valideringen ---------- */

/**
 * Sjekker en snutt: form (som skjemaet), tider, lesetid, kapitler, peker, kamera, lovkilder, alt-tekster og størrelse.
 * Gi gjerne JSON-teksten fra filen: da er størrelsen riktig, og ugyldig JSON blir en feil.
 * Testene feiler på alle `feil`. Advarslene er råd til forfatteren.
 */
export function valider(snutt: unknown, valg: Valideringsvalg = {}): Valideringsresultat {
  const feil: Valideringsmelding[] = [];
  const advarsler: Valideringsmelding[] = [];
  const F = (sti: string, regel: Regel, t: string) => feil.push({ sti, tekst: t, regel });
  const A = (sti: string, regel: Regel, t: string) => advarsler.push({ sti, tekst: t, regel });

  let bytes = valg.bytes;
  if (typeof snutt === "string") {
    bytes ??= utf8(snutt);
    try {
      snutt = JSON.parse(snutt);
    } catch (e) {
      F("", "json", `Filen er ikke gyldig JSON: ${e instanceof Error ? e.message : String(e)}`);
      return { feil, advarsler };
    }
  }

  // 1. Form: ukjente nøkler, manglende felt, typer og grenser.
  for (const f of sjekkSkjema(snutt, lagSkjema())) feil.push(fraSkjemafeil(f));
  if (!erObj(snutt)) return { feil, advarsler };
  const s = snutt;

  // 2. Filnavn og størrelse.
  if (valg.filnavn !== undefined && typeof s.id === "string") {
    const navn = valg.filnavn.split(/[\\/]/).pop()!.replace(/\.json$/i, "");
    if (navn !== s.id) F("id", "id", `id er «${s.id}», men filen heter «${navn}.json». De må være like.`);
  }
  bytes ??= utf8(JSON.stringify(s, null, 2));
  if (bytes > TIDSREGLER.feilBytes) F("", "storrelse", `Filen er ${Math.round(bytes / 1024)} kB. Den kan være høyst ${TIDSREGLER.feilBytes / 1024} kB.`);
  else if (bytes > TIDSREGLER.advarselBytes) A("", "storrelse", `Filen er ${Math.round(bytes / 1024)} kB. Prøv å holde den under ${TIDSREGLER.advarselBytes / 1024} kB.`);

  // 3. Varighet, scener og kapitler.
  const varighet = tall(s.varighet);
  if (varighet !== undefined && varighet >= TIDSREGLER.minVarighet && varighet < TIDSREGLER.anbefaltMinVarighet) {
    A("varighet", "varighet", `Filmen varer ${sek(varighet)}. Målet er ${TIDSREGLER.anbefaltMinVarighet}–${TIDSREGLER.maksVarighet} s.`);
  }
  const scener = liste(s.scener);
  let slutt = 0;
  let sum = 0;
  const sceneIder = new Set<string>();
  scener.forEach((sc, i) => {
    if (!erObj(sc)) return;
    const d = tall(sc.varighet);
    const id = tekst(sc.id) ?? String(i);
    if (typeof sc.id === "string") {
      if (sceneIder.has(sc.id)) F(`scener[${i}].id`, "dobbel-id", `To scener heter «${sc.id}». Gi dem ulike id-er.`);
      sceneIder.add(sc.id);
    }
    const start = tall(sc.start);
    if (start !== undefined && Math.abs(start - slutt) > 0.01) {
      F(`scener[${i}].start`, "scener", start > slutt
        ? `Det er et hull på ${sek(start - slutt)} før scenen «${id}». Scenene skal følge rett etter hverandre.`
        : `Scenen «${id}» overlapper forrige scene med ${sek(slutt - start)}.`);
    }
    if (d === undefined) return;
    sum += d;
    slutt = (start ?? slutt) + d;
  });
  if (varighet !== undefined && scener.length && Math.abs(sum - varighet) > 0.01) {
    F("varighet", "scener", `Scenene varer til sammen ${sek(sum)}, men varighet er ${sek(varighet)}. De må være like.`);
  }
  const plakat = tall(s.plakat);
  if (plakat !== undefined && varighet !== undefined && plakat > varighet) F("plakat", "tid", `plakat (${sek(plakat)}) er etter slutten av filmen (${sek(varighet)}).`);

  const kapitler = liste(s.kapitler);
  if (kapitler.length === 2 || kapitler.length === 5) A("kapitler", "kapitler", `Filmen har ${kapitler.length} kapitler. Bruk helst 3–4.`);
  kapitler.forEach((k, i) => {
    if (!erObj(k)) return;
    const st = tall(k.start);
    if (st === undefined) return;
    const forrige = i > 0 && erObj(kapitler[i - 1]) ? tall((kapitler[i - 1] as O).start) : undefined;
    if (i === 0 && st !== 0) F(`kapitler[0].start`, "kapitler", "Første kapittel må starte på 0.");
    if (forrige !== undefined && st <= forrige) F(`kapitler[${i}].start`, "kapitler", `Kapitlene må stå i tidsrekkefølge: ${sek(st)} kommer etter ${sek(forrige)}.`);
    if (varighet !== undefined && st >= varighet) F(`kapitler[${i}].start`, "kapitler", `Kapitlet starter ved ${sek(st)}, men filmen er bare ${sek(varighet)}.`);
    const neste = erObj(kapitler[i + 1]) ? tall((kapitler[i + 1] as O).start) : undefined;
    const kapSlutt = neste ?? varighet ?? Infinity;
    const still = tall(k.stillbilde);
    if (still !== undefined && (still < st || still >= kapSlutt)) {
      F(`kapitler[${i}].stillbilde`, "kapitler", `Stillbildet ved ${sek(still)} ligger utenfor kapitlet (${sek(st)}–${sek(kapSlutt)}).`);
    }
  });

  // 4. Hver scene.
  let forsteInnhold = -1;
  scener.forEach((sc, i) => {
    if (!erObj(sc)) return;
    const st = `scener[${i}]`;
    const d = tall(sc.varighet) ?? Infinity;
    const elementer = alleElementer(sc.elementer, `${st}.elementer`);
    if (forsteInnhold < 0 && !elementer.some((x) => x.e.type === "tittelkort")) forsteInnhold = i;

    // alt
    if (typeof sc.alt === "string") {
      if (sc.alt.length && !sc.alt.trim()) F(`${st}.alt`, "alt", "alt er tom. Skriv kort hva som vises i scenen.");
      if ([...sc.alt].length > TIDSREGLER.altMaksTegn) F(`${st}.alt`, "alt", `alt er ${[...sc.alt].length} tegn. Hver bit kan være høyst ${TIDSREGLER.altMaksTegn} tegn. Del den i flere biter med t.`);
    } else {
      objekter(sc.alt).forEach((b, n) => {
        if (typeof b.tekst === "string" && !b.tekst.trim()) F(`${st}.alt[${n}].tekst`, "alt", "Biten er tom. Skriv kort hva som vises.");
      });
    }

    // Tider innenfor scenen, og til etter fra.
    const tider = (rot: unknown, rotSti: string) =>
      gaGjennom(rot, rotSti, (o, p) => {
        for (const k of TIDSNOKLER) {
          const v = tall(o[k]);
          if (v === undefined) continue;
          if (v < -EPS || v > d + EPS) F(`${p}.${k}`, "tid", `${k} = ${sek(v)} er utenfor scenen «${tekst(sc.id) ?? i}» (0–${sek(d)}).`);
        }
        const fra = tall(o.fra) ?? tall(o.t);
        const til = tall(o.til);
        if (fra !== undefined && til !== undefined && til <= fra) F(`${p}.til`, "tid", `til (${sek(til)}) må være etter ${o.fra !== undefined ? "fra" : "t"} (${sek(fra)}).`);
      });
    tider(sc.elementer, `${st}.elementer`);
    tider(sc.kamera, `${st}.kamera`);
    tider(sc.peker, `${st}.peker`);
    if (Array.isArray(sc.alt)) tider(sc.alt, `${st}.alt`);

    // Like id-er på elementer i samme scene (ankerne blir tvetydige).
    const elementIder = new Map<string, string>();
    for (const { e, sti } of elementer) {
      if (typeof e.id !== "string") continue;
      if (elementIder.has(e.id)) A(`${sti}.id`, "dobbel-id", `To elementer i scenen heter «${e.id}». Ankerne blir da tvetydige.`);
      else elementIder.set(e.id, sti);
    }

    // Kamera
    const kamera = objekter(sc.kamera);
    kamera.forEach((k, n) => {
      const t = tall(k.t);
      const forrige = n ? tall(kamera[n - 1].t) : undefined;
      if (t !== undefined && forrige !== undefined && t <= forrige) F(`${st}.kamera[${n}].t`, "kamera", `Kameranøklene må stå i tidsrekkefølge: ${sek(t)} kommer etter ${sek(forrige)}.`);
      const z = tall(k.zoom);
      if (z !== undefined && z > TIDSREGLER.zoomAnbefaltMaks && z <= TIDSREGLER.zoomMaks) A(`${st}.kamera[${n}].zoom`, "zoom", `Zoom ${t2(z)} er mye. Hold deg helst på høyst ${t2(TIDSREGLER.zoomAnbefaltMaks)}.`);
    });

    // Peker
    const peker = objekter(sc.peker);
    const klikker = (h: unknown) => h === "klikk" || h === "dobbeltklikk";
    const sammeMal = (a: O, b: O) => a.mal === b.mal && JSON.stringify(a.punkt) === JSON.stringify(b.punkt) && JSON.stringify(a.forskyvning) === JSON.stringify(b.forskyvning);
    let sisteKlikk: number | undefined;
    peker.forEach((p, n) => {
      const t = tall(p.t);
      if (t === undefined) return;
      const forrige = n ? peker[n - 1] : undefined;
      const ft = forrige ? tall(forrige.t) : undefined;
      if (ft !== undefined && t <= ft) {
        F(`${st}.peker[${n}].t`, "peker", `Pekernøklene må stå i tidsrekkefølge: ${sek(t)} kommer etter ${sek(ft)}.`);
        return;
      }
      // Vis og skjul reiser ikke. Uten pekerStart tones pekeren inn ved første mål, så første nøkkel reiser ikke heller.
      const forsteMal = !peker.slice(0, n).some((x) => x.handling !== "skjul" && x.handling !== "vis");
      const reiser =
        p.handling !== "vis" && p.handling !== "skjul" && !(forrige && sammeMal(forrige, p)) && !(forrige?.handling === "skjul") && !(forsteMal && !Array.isArray(sc.pekerStart));
      if (reiser) {
        const ankomst = t - (klikker(p.handling) || p.handling === "grip" ? TIDSREGLER.pekerForsprang : 0);
        const vindu = ankomst - (ft ?? 0);
        if (vindu < TIDSREGLER.minReise - EPS) {
          const mal = typeof p.mal === "string" ? `«${p.mal}»` : "målet";
          F(`${st}.peker[${n}].t`, "peker", `Pekeren får bare ${sek(Math.max(0, vindu))} på å flytte seg til ${mal}. Den trenger minst ${sek(TIDSREGLER.minReise)}${klikker(p.handling) ? ` og kommer fram ${sek(TIDSREGLER.pekerForsprang)} før klikket` : ""}.`);
        }
      }
      if (klikker(p.handling)) {
        if (sisteKlikk !== undefined && t - sisteKlikk < TIDSREGLER.minKlikkavstand - EPS) {
          A(`${st}.peker[${n}].t`, "peker", `To klikk med bare ${sek(t - sisteKlikk)} mellom. Gi seeren minst ${sek(TIDSREGLER.minKlikkavstand)}.`);
        }
        sisteKlikk = t;
      }
    });

    // Tekster: bildetekst, utsagn, tittelkort og sluttkort.
    const bildetekster: { fra: number; til: number; tekst: string; sti: string }[] = [];
    const sjekkLesetid = (sti: string, hva: string, t: string, fra: number, til: number) => {
      const lt = lesetid(t);
      const vist = til - fra;
      if (vist < lt * TIDSREGLER.lesetidFeil - EPS) F(sti, "lesetid", `${hva} står ${sek(vist)}, men trenger ${sek(lt)} for å bli lest (${ordAntall(t)} ord).`);
      else if (vist < lt - EPS) A(sti, "lesetid", `${hva} står ${sek(vist)}. Lesetiden er ${sek(lt)} (${ordAntall(t)} ord).`);
    };
    for (const { e, sti } of elementer) {
      const fra = tall(e.fra) ?? 0;
      const til = tall(e.til) ?? d;
      if (e.type === "bildetekst" && typeof e.tekst === "string") {
        const ord = ordAntall(e.tekst);
        const tegn = [...e.tekst].length;
        if (ord > TIDSREGLER.bildetekstMaksOrd) F(`${sti}.tekst`, "bildetekst", `Bildeteksten har ${ord} ord. Den kan ha høyst ${TIDSREGLER.bildetekstMaksOrd}.`);
        if (tegn > TIDSREGLER.bildetekstAnbefaltTegn && tegn <= TIDSREGLER.bildetekstMaksTegn) {
          A(`${sti}.tekst`, "bildetekst", `Bildeteksten er ${tegn} tegn og kan bli to linjer. Prøv å holde den på høyst ${TIDSREGLER.bildetekstAnbefaltTegn}.`);
        }
        if (Number.isFinite(til)) {
          sjekkLesetid(sti, "Bildeteksten", e.tekst, fra, til);
          bildetekster.push({ fra, til, tekst: e.tekst, sti });
        }
      }
      if (e.type === "utsagn" && typeof e.tekst === "string" && Number.isFinite(til)) {
        sjekkLesetid(sti, "Utsagnet", [e.tekst, tekst(e.under)].filter(Boolean).join(" "), fra, til);
      }
      if (e.type === "tittelkort" && typeof e.tittel === "string" && Number.isFinite(til)) {
        const vist = til - fra;
        const t = [e.tittel, tekst(e.undertittel)].filter(Boolean).join(" ");
        const minst = TIDSREGLER.kortInn + lesetid(t) + TIDSREGLER.tittelkortPust;
        if (vist < minst - EPS) F(sti, "tittelkort", `Tittelkortet står ${sek(vist)}, men trenger minst ${sek(minst)} (inngang + lesetid for ${ordAntall(t)} ord).`);
        else if (vist < TIDSREGLER.tittelkortMin - EPS || vist > TIDSREGLER.tittelkortMaks + EPS) {
          A(sti, "tittelkort", `Tittelkortet står ${sek(vist)}. Det bør stå ${TIDSREGLER.tittelkortMin}–${TIDSREGLER.tittelkortMaks} s.`);
        }
      }
      if (e.type === "sluttkort" && typeof e.tekst === "string" && Number.isFinite(til)) {
        const vist = til - fra;
        const oppfordring = typeof e.oppfordring === "string" ? e.oppfordring : TIDSREGLER.standardOppfordring;
        const t = [e.tekst, oppfordring, ...liste(e.punkter).filter((x): x is string => typeof x === "string")].filter(Boolean).join(" ");
        const minst = Math.max(TIDSREGLER.sluttkortMin, TIDSREGLER.kortInn + lesetid(t));
        if (vist < minst - EPS) F(sti, "sluttkort", `Sluttkortet står ${sek(vist)}, men trenger minst ${sek(minst)} (${ordAntall(t)} ord å lese).`);
      }
    }
    bildetekster.sort((a, b) => a.fra - b.fra);
    for (let a = 0; a < bildetekster.length; a++) {
      for (let b = a + 1; b < bildetekster.length; b++) {
        const x = bildetekster[a];
        const y = bildetekster[b];
        const overlapp = Math.min(x.til, y.til) - Math.max(x.fra, y.fra);
        if (overlapp > TIDSREGLER.bildetekstOverlapp + EPS) {
          F(y.sti, "overlapp", `Bildeteksten overlapper «${x.tekst}» med ${sek(overlapp)}. Vis én bildetekst om gangen.`);
        }
      }
    }

    // Kameraet står stille mens en bildetekst leses. Langsom drift (samme mål, høyst 2 %
    // zoom) er lov. En bevegelse mellom to nøkler varer fra den første til den andre, og overlapp på 0,3 s er lov.
    const sted = (k: O) => JSON.stringify([k.mal ?? null, k.fokus ?? null, k.midt ?? "scene"]);
    kamera.forEach((b, n) => {
      if (!n) return;
      const a = kamera[n - 1];
      const ta = tall(a.t);
      const tb = tall(b.t);
      if (ta === undefined || tb === undefined || tb <= ta) return;
      const za = tall(a.zoom) ?? 1;
      const zb = tall(b.zoom) ?? 1;
      // Drift: samme mål og høyst 2 % zoom (eller 0,03, som 1,35 → 1,38).
      if (sted(a) === sted(b) && (Math.abs(zb / za - 1) <= 0.02 + EPS || Math.abs(zb - za) <= 0.03 + EPS)) return;
      for (const x of bildetekster) {
        const o = Math.min(tb, x.til) - Math.max(ta, x.fra);
        if (o > TIDSREGLER.bildetekstOverlapp + EPS) {
          A(`${st}.kamera[${n}]`, "kamera", `Kameraet beveger seg ${sek(ta)}–${sek(tb)} mens bildeteksten «${x.tekst}» står (${sek(o)}). Kameraet skal stå stille mens tekst leses: flytt bevegelsen før eller etter teksten.`);
          break;
        }
      }
    });

    // Delen «Styrke» i modellvelgeren: nivåene modellen har, og hendelser mens velgeren står åpen (som i appen).
    for (const { e, sti } of elementer) {
      if (e.type !== "leivVindu") continue;
      objekter(e.popovere).forEach((p, pi) => {
        if (p.type !== "modellvelger" || !erObj(p.styrke)) return;
        const ps = `${sti}.popovere[${pi}].styrke`;
        const st = p.styrke;
        const nivaer = liste(st.nivaer).filter((x): x is string => typeof x === "string");
        if (new Set(nivaer).size !== nivaer.length) F(`${ps}.nivaer`, "verdi", "Et nivå står to ganger.");
        const plass = nivaer.map((x) => (STYRKENIVAER as readonly string[]).indexOf(x));
        if (plass.some((x, i) => i > 0 && x < plass[i - 1])) A(`${ps}.nivaer`, "verdi", `Nivåene står fra lavest i appen: ${STYRKENIVAER.filter((x) => nivaer.includes(x)).join(", ")}.`);
        if (nivaer.includes("På") && nivaer.some((x) => x !== "Av" && x !== "På"))
          F(`${ps}.nivaer`, "verdi", "«På» står bare sammen med «Av», for modeller som bare kan slå tenkingen av og på.");
        if (typeof st.valgt === "string" && !nivaer.includes(st.valgt)) F(`${ps}.valgt`, "verdi", `«${st.valgt}» er ikke et av nivåene (${nivaer.join(", ")}).`);
        const fra = tall(p.t);
        const til = tall(p.til);
        const bryter = objekter(st.hendelser).filter((x) => typeof x.ultra === "boolean").sort((x, y) => (tall(x.t) ?? 0) - (tall(y.t) ?? 0));
        const ultraPa = (t: number) => {
          const siste = bryter.filter((x) => (tall(x.t) ?? 0) <= t).at(-1);
          return siste ? siste.ultra === true : erObj(st.ultra) && st.ultra.pa === true;
        };
        objekter(st.hendelser).forEach((h, hi) => {
          const hs = `${ps}.hendelser[${hi}]`;
          if (typeof h.niva === "string" && !nivaer.includes(h.niva)) F(`${hs}.niva`, "verdi", `«${h.niva}» er ikke et av nivåene (${nivaer.join(", ")}).`);
          if (typeof h.ultra === "boolean" && !erObj(st.ultra)) F(`${hs}.ultra`, "verdi", "Bryteren finnes ikke. Legg til «ultra» (Ultracode eller Ultra) i delen «Styrke».");
          if (typeof h.niva === "string" && erObj(st.ultra) && st.ultra.navn === "Ultra" && ultraPa(tall(h.t) ?? 0)) {
            A(`${hs}.niva`, "verdi", "Når «Ultra» er på, er nivåene låst på «Maks» i appen. Slå Ultra av først.");
          }
          const t = tall(h.t);
          if (t !== undefined && fra !== undefined && til !== undefined && (t < fra || t > til - 0.1)) {
            F(`${hs}.t`, "tid", `Valget skjer ved ${sek(t)}, men velgeren står bare åpen ${sek(fra)}–${sek(til)}.`);
          }
        });
      });
    }

    // Utheving i signalrødt: bare godkjenning, Avslå, Full tilgang og dialoger med fare.
    const farlige: string[] = [];
    for (const { e } of elementer) {
      if (e.type !== "leivVindu") continue;
      for (const p of objekter(e.popovere)) {
        if (p.type === "dialog" && p.fare === true && typeof p.id === "string") farlige.push(typeof e.id === "string" ? `${e.id}.${p.id}` : p.id);
      }
    }
    for (const { e, sti } of elementer) {
      if (e.type !== "utheving" || e.farge !== "signal") continue;
      const mal = typeof e.mal === "string" ? e.mal : "";
      const lov = mal.includes(".godkjenning") || mal.endsWith(".avsla") || mal.endsWith(".fullTilgang")
        || farlige.some((f) => mal === f || mal.startsWith(`${f}.`) || mal.endsWith(`.${f}`));
      if (!lov) A(`${sti}.farge`, "signal", "Rødt (signal) brukes bare på godkjenning, Avslå, Full tilgang og dialoger med fare. Bruk «fokus» eller «varsel».");
    }

    // Leiv-vinduet: svar, tabeller og verktøynavn.
    gaGjennom(sc.elementer, `${st}.elementer`, (o, p) => {
      // Forhåndsvisningen i godkjenningskortet står lukket i appen til brukeren trykker «Vis».
      if (o.type === "godkjenning" && erObj(o.forhandsvisning) && o.forhandsvisning.apen === true) {
        A(`${p}.forhandsvisning.apen`, "forhandsvisning", "I appen står forhåndsvisningen lukket til brukeren trykker «Vis». Gi apen tidspunktet for klikket på «Vis» (ankeret <kortet>.vis) i stedet for true.");
      }
      // Skrivefeltet: teksten må være ferdig skrevet før meldingen sendes, ellers kommer ikke slutten med.
      if (Array.isArray(o.hendelser)) {
        const hendelser = objekter(o.hendelser).map((h, i) => ({ h, i })).sort((x, y) => (tall(x.h.t) ?? 0) - (tall(y.h.t) ?? 0));
        let skrevet = -Infinity;
        for (const { h, i } of hendelser) {
          const t = tall(h.t);
          if (t === undefined) continue;
          const fart = tall(h.fart);
          if (h.type === "skriv" && typeof h.tekst === "string") skrevet = Math.max(skrevet, t + (skrivetider(h.tekst, fart).at(-1) ?? 0));
          else if (h.type === "erstatt" && typeof h.til === "string") skrevet = Math.max(skrevet, t + 0.25 + (skrivetider(h.til, fart).at(-1) ?? 0));
          else if (h.type === "slett") skrevet = Math.max(skrevet, t + Math.max(0, (tall(h.antall) ?? 0) - 1) / (fart ?? SKRIVING.slettFart));
          else if (h.type === "tale") skrevet = Math.max(skrevet, tall(h.til) ?? t);
          else if (h.type === "send") {
            const margin = TIDSREGLER.bildetekstOverlapp;
            // Tidene er et anslag (skrivetider uten primitivens frø, ± noen hundredeler).
            if (t < skrevet - EPS) {
              A(`${p}.hendelser[${i}].t`, "skriv", `Meldingen sendes ved ${sek(t)}, før teksten er ferdig skrevet (ca. ${sek(skrevet)}). Da kommer ikke slutten av teksten med. Send minst ${sek(margin)} etter siste tegn.`);
            } else if (t < skrevet + margin - EPS) {
              A(`${p}.hendelser[${i}].t`, "skriv", `Meldingen sendes bare ${sek(t - skrevet)} etter siste tegn (ca. ${sek(skrevet)}). Gi seeren minst ${sek(margin)} til å se hele teksten.`);
            }
            skrevet = -Infinity;
          }
        }
      }
      if (o.type === "leiv" && typeof o.tekst === "string") {
        const ord = brodtekstord(o.tekst);
        if (ord > TIDSREGLER.leivsvarMaksOrd) A(`${p}.tekst`, "leivsvar", `Svaret har ${ord} ord brødtekst. Hold det på høyst ${TIDSREGLER.leivsvarMaksOrd} (tabeller og lister regnes ikke med).`);
        for (const r of markdownTabellrader(o.tekst)) {
          if (r > TIDSREGLER.tabellMaksRader) A(`${p}.tekst`, "tabell", `Tabellen i svaret har ${r} rader. Bruk høyst ${TIDSREGLER.tabellMaksRader}.`);
        }
      }
      if (o.type === "tabell" && Array.isArray(o.rader) && o.rader.length > TIDSREGLER.tabellMaksRader) {
        A(`${p}.rader`, "tabell", `Tabellen har ${o.rader.length} rader. Bruk høyst ${TIDSREGLER.tabellMaksRader}.`);
      }
      if (o.type === "verktoy") {
        const utfoldet = o.utfoldet !== undefined && o.utfoldet !== false;
        objekter(o.steg).forEach((steg, n) => {
          if (typeof steg.verktoy !== "string") return;
          const v = tolkVerktoynavn(steg.verktoy);
          const lesbart = v.navn.replace(/[_-]+/g, " ");
          if (v.kobling) {
            // Koblingsverktøy uten egen tekst blir «Brukte <navn>». Det er greit bare når linjen står sammenfoldet.
            if (utfoldet && !koblingHarStegtekst(v.navn)) {
              A(`${p}.steg[${n}].verktoy`, "verktoy", `«${steg.verktoy}» vises som «Brukte ${lesbart}» når verktøylinjen er utfoldet. La linjen stå sammenfoldet.`);
            }
            return;
          }
          if (VERKTOY_MED_STEGTEKST.includes(v.navn)) return;
          const f = forslagVerktoy(v.navn, VERKTOY_MED_STEGTEKST);
          A(`${p}.steg[${n}].verktoy`, "verktoy", `«${steg.verktoy}» blir «Brukte ${lesbart}» i verktøylinjen.${f ? ` Mente du «${f}»?` : " Bruk et verktøynavn Leiv kjenner."}`);
        });
      }
      if (o.type === "godkjenning" && typeof o.verktoy === "string") {
        const v = tolkVerktoynavn(o.verktoy);
        const lesbart = v.navn.replace(/[_-]+/g, " ");
        if (v.kobling) {
          if (!koblingHarGodkjenningstekst(v.navn)) A(`${p}.verktoy`, "verktoy", `«${o.verktoy}» gir tittelen «Bruke ${lesbart}?» på godkjenningskortet.`);
          return;
        }
        if (VERKTOY_MED_GODKJENNINGSTEKST.includes(v.navn)) return;
        const f = forslagVerktoy(v.navn, VERKTOY_MED_GODKJENNINGSTEKST);
        A(`${p}.verktoy`, "verktoy", `«${o.verktoy}» gir tittelen «Bruke ${lesbart}?» på godkjenningskortet.${f ? ` Mente du «${f}»?` : " Bare filskriving, endringer, kommandoer og nett spør om lov."}`);
      }
      // Et steg kan ikke bli ferdig før det starter.
      if (o.type === "verktoy") {
        objekter(o.steg).forEach((steg, n) => {
          const t = tall(steg.t);
          const f = tall(steg.ferdig);
          if (t !== undefined && f !== undefined && f < t) F(`${p}.steg[${n}].ferdig`, "tid", `ferdig (${sek(f)}) er før steget starter (${sek(t)}).`);
        });
      }
      // Valgene trykkes før (eller samtidig med) «Vask».
      if (o.type === "sprakvask") {
        objekter(o.kjoringer).forEach((kj, n) => {
          const t = tall(kj.t);
          const v = tall(kj.valgT);
          if (t !== undefined && v !== undefined && v > t + EPS) F(`${p}.kjoringer[${n}].valgT`, "tid", `valgT (${sek(v)}) er etter «Vask» (${sek(t)}). Valgene trykkes før.`);
        });
      }
      // Kjøringen står under en oppgave som finnes.
      if (o.type === "planlagt") {
        const antall = liste(o.oppgaver).length;
        objekter(o.kjoringer).forEach((kj, n) => {
          const i = tall(kj.oppgave);
          if (i !== undefined && i >= antall) F(`${p}.kjoringer[${n}].oppgave`, "indeks", `oppgave ${i} finnes ikke. Listen har ${antall} ${antall === 1 ? "oppgave" : "oppgaver"} (nummerert fra 0).`);
        });
      }
      // Kategorien heter «Andre verktøy» i appen.
      if (o.type === "koblinger") {
        objekter(o.kategorier).forEach((k, n) => {
          if (k.tittel === "Verktøy") A(`${p}.kategorier[${n}].tittel`, "verdi", "Kategorien heter «Andre verktøy» i appen. Skriv det.");
        });
      }
      // Én relativ bredde per kolonne.
      if (o.type === "regneark" && Array.isArray(o.kolonnebredder) && Array.isArray(o.kolonner) && o.kolonnebredder.length !== o.kolonner.length) {
        A(`${p}.kolonnebredder`, "antall", `kolonnebredder har ${o.kolonnebredder.length} tall, men arket har ${o.kolonner.length} kolonner. Kolonner uten tall får bredde 1.`);
      }
      // Paragrafnummeret skrives uten «§».
      if (typeof o.paragraf === "string" && /^\s*§/.test(o.paragraf) && (Array.isArray(o.ledd) || typeof o.utdrag === "string")) {
        F(`${p}.paragraf`, "paragraf", `Skriv paragrafen uten «§» («${o.paragraf.replace(/^\s*§+\s*/, "")}»). Leiv setter «§» foran selv.`);
      }
      // Lovtekst: kilde med innhold.
      if (Array.isArray(o.ledd) && erObj(o.kilde)) {
        for (const k of ["lov", "paragraf", "kontrollert"]) {
          const v = o.kilde[k];
          if (typeof v === "string" && !v.trim()) F(`${p}.kilde.${k}`, "kilde", `kilde.${k} er tom.`);
        }
      }
    });
  });

  // 5. Ankere med nummer: enerbaserte der brukeren ser nummeret, og innenfor lista.
  scener.forEach((sc, i) => {
    if (!erObj(sc)) return;
    const st = `scener[${i}]`;
    const elementer = alleElementer(sc.elementer, `${st}.elementer`);
    const etterId = new Map<string, O>();
    for (const { e } of elementer) if (typeof e.id === "string") etterId.set(e.id, e);
    const sjekk = (anker: unknown, sti: string) => {
      if (typeof anker !== "string") return;
      const feilen = ankerFeil(anker, etterId);
      if (feilen) F(sti, "anker", feilen);
    };
    objekter(sc.peker).forEach((p, n) => sjekk(p.mal, `${st}.peker[${n}].mal`));
    objekter(sc.kamera).forEach((k, n) => sjekk(k.mal, `${st}.kamera[${n}].mal`));
    for (const { e, sti } of elementer) {
      if (e.type === "utheving" || e.type === "pil" || e.type === "stempel") sjekk(e.mal, `${sti}.mal`);
      if (e.type === "pil") sjekk(e.start, `${sti}.start`);
    }
  });

  // 6. Personkort i første scene med innhold.
  if (forsteInnhold >= 0) {
    const sc = scener[forsteInnhold] as O;
    if (!alleElementer(sc.elementer, "").some((x) => x.e.type === "personkort")) {
      A(`scener[${forsteInnhold}]`, "personkort", "Første scene etter tittelkortet har ikke personkort. Vis hvem som jobber (navn og rolle).");
    }
  }

  return { feil, advarsler };
}

/** Feil i et anker med nummer, eller undefined. Bare ankere i elementer med kjent liste sjekkes. */
function ankerFeil(anker: string, etterId: Map<string, O>): string | undefined {
  const m = /^([^.]+)\.(linje|blokk|rad|celle|steg):([A-Za-z]*)(\d+)$/.exec(anker);
  if (!m) return undefined;
  const e = etterId.get(m[1]);
  if (!e) return undefined;
  const art = m[2];
  const n = Number(m[4]);
  if (art === "linje" && !m[3] && (e.type === "terminal" || e.type === "kodeeditor")) {
    // Terminalen: linje N er nr. N i `linjer`. Editoren: linjenummeret i `kode`.
    const antall = e.type === "terminal" ? objekter(e.linjer).length : String(e.kode ?? "").split("\n").length;
    if (n < 1) return `«${anker}»: linjene nummereres fra 1, som i ${e.type === "terminal" ? "terminalen" : "editoren"}.`;
    if (n > antall) return `«${anker}»: ${e.type === "terminal" ? "terminalen" : "koden"} har bare ${antall} linjer.`;
  }
  if (art === "blokk" && !m[3] && e.type === "dokument") {
    const blokker = objekter(e.blokker);
    if (e.avsnittsnummer === true) {
      const nummerert = blokker.filter((b) => b.type === "avsnitt" || b.type === "strek" || b.type === "punkter").length;
      if (n < 1) return `«${anker}»: med avsnittsnummer er blokk:N lik ¶N, og ¶ starter på 1.`;
      if (n > nummerert) return `«${anker}»: dokumentet har bare ¶1–¶${nummerert}.`;
    } else if (n >= blokker.length) return `«${anker}»: dokumentet har bare ${blokker.length} blokker (blokk:0–blokk:${blokker.length - 1}).`;
  }
  if ((art === "rad" || art === "celle") && e.type === "regneark" && (art === "rad" ? !m[3] : !!m[3])) {
    // Tomme rader under dataene vises også (så mange som får plass), så det er ingen øvre grense her.
    const forste = Math.max(2, Math.round(tall(e.forsteRad) ?? 2));
    if (n < 1) return `«${anker}»: radene nummereres fra 1 (rad 1 er overskriftene).`;
    if (n > 1 && n < forste) return `«${anker}»: arket viser rad 1 og så rad ${forste} og nedover. Rad ${n} vises ikke.`;
  }
  if (art === "steg" && !m[3] && e.type === "steg") {
    const antall = liste(e.punkter).length;
    if (n < 1) return `«${anker}»: stegene nummereres fra 1, som tallene i sirklene.`;
    if (n > antall) return `«${anker}»: det er bare ${antall} steg.`;
  }
  return undefined;
}

function forslagVerktoy(navn: string, kandidater: readonly string[]): string | undefined {
  // Samme forslag som for nøkler, men ikke for helt andre navn.
  const f = kandidater.find((k) => k.toLowerCase() === navn.toLowerCase());
  return f ?? forslag(navn, kandidater);
}
