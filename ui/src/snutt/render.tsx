/** @jsxRuntime automatic */
/* =====================================================================
   Render-siden (ui/snutt.html): én film uten appskall og uten nøkkel. Brukes av kontaktarket,
   MP4-eksporten og forfattere som vil se en film raskt.

   Parametre:
     ?id=<id>                 henter /api/kurs/snutter/<id> (når siden kjører i Leiv)
     &url=<adresse>           henter snutten fra en adresse med samme opprinnelse (for eksempel en fil i Vite: /@fs/…/x.json)
   Siden vises av Vite, og av Leiv bare med --utvikling. Filmer fra url, id og filvalget må være uten feil i valider().
     &tema=lys|mork           data-tema på <html> (ellers følger siden systemet)
     &modus=render|forfatter|spiller
                              spiller: den ekte spilleren (SnuttSpiller) på en tom side, forfatter: forfattervisningen.
                              Med &bredde gir spiller den enkle mobilrammen til kontaktarket i stedet.
     &bredde=390              spillermodus i gitt bredde (mobil): scene + tekstlinje + kontroller
     &overtittel=…&teller=…   tittelkortets to små linjer
     &oppl=2560               nattbildene i høy oppløsning (eksport)
     &redusert=1              redusert bevegelse
     &uten=leivVindu,…        vis typene som grå bokser (som om primitiven ikke var laget ennå)
   Snutten kan også settes før siden lastes: window.__SNUTT__ (objekt eller JSON-tekst, addInitScript).
   Uten snutt viser siden et filvalg (slipp eller velg en .json-fil).

   For verktøyene: window.klar (= window.snuttKlar), window.tegn(t) (= window.render(t)), snuttTekst(t),
   snuttSjekk(t), snuttSkann(steg), snuttValg({ smal, redusert, peker }), snuttVtt(), snuttTranskripsjon() og
   snuttTekstversjon(). snuttSkann(0.2) kjører snuttSjekk hvert 0,2 s gjennom hele filmen (uten bilder) og gir hvert
   funn én gang, med tiden det først ble sett.
   Lyd (MP4-eksporten): snuttLydhendelser() gir lydeffektene med tid, og snuttEffektspor(fra, til) gir effektsporet
   for utsnittet som 16-bit PCM, stereo, 48 kHz, i base64 (de samme lydene som spilleren lager med Web Audio).
   ===================================================================== */

import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "../stiler/tokens.css";
import "../stiler/grunn.css";
// Leiv-vinduet i filmene bruker appens egne klasser. I appen lastes de av main.tsx; her må render-siden laste dem selv.
import "../stiler/skall.css";
import "../stiler/samtale.css";
import "../stiler/komponist.css";
import "../stiler/modellvelger.css";
import "../stiler/kontekst.css";
import "../stiler/sider.css";
import "../stiler/planlagt.css";
import "../stiler/koblinger.css";
import "../stiler/prosjekt.css";
import "../stiler/snutt.css";
import { lesetid, meldingTilTekst, valider, type Snutt, type Valideringsresultat } from "./format";
import { lagMotor, type Funn, type Klikk, type Motor } from "./motor";
import { avregistrer, manglendeTyper, registrerteTyper } from "./primitiv";
import { lastPrimitiver } from "./primitiver/index";
import { plakatFor, stillbildeFor } from "./tid";
import { klokkeslett, tekstversjon, type Sportekst, type Transkripsjon } from "./tekstspor";
import { lydhendelser, type Lydhendelse } from "./lydhendelser";
import { effektspor, lagLydbank, pcm16, type Lydbank } from "./lydeffekter";
import { kallApi } from "../api";

export interface Renderinfo {
  id: string;
  tittel: string;
  varighet: number;
  plakat: number;
  kapitler: { start: number; tittel: string; stillbilde: number }[];
  scener: { id: string; start: number; slutt: number; natt: boolean }[];
  /** Røde feil fra motoren (ankere, ukjente typer, pekeren bommer). Per bilde: snuttSjekk(t). */
  feil: Funn[];
  /** Det som venter på primitiver som ikke er laget ennå. */
  mangler: Funn[];
  /** Råd fra motoren som ikke er feil (gule i kontaktarket): kamerahold der ankeret flytter seg. */
  advarsler: Funn[];
  klikk: Klikk[];
  /** Alle tekster med global tid og lesetid (1 s + ord/3, minst 2,5 s). */
  tekster: (Sportekst & { lesetid: number })[];
  valider: Valideringsresultat;
  typer: { registrert: string[]; mangler: string[] };
}

declare global {
  interface Window {
    __SNUTT__?: unknown;
    klar: Promise<Renderinfo>;
    snuttKlar: Promise<Renderinfo>;
    tegn(t: number): void;
    render(t: number): void;
    snuttTekst(t: number): string | null;
    snuttSjekk(t: number): Funn[];
    /** Tett skann: snuttSjekk(t) for hvert `steg` sekund fra 0 til slutten. Hvert funn én gang (første tid). */
    snuttSkann(steg?: number): Funn[];
    snuttValg(v: { smal?: boolean; redusert?: boolean; peker?: boolean }): void;
    snuttVtt(): string;
    snuttTranskripsjon(): Transkripsjon | null;
    /** Tekstversjonen som ren tekst (samme som «Kopier» i spilleren). */
    snuttTekstversjon(): string;
    snuttMotor?: Motor;
    /** Lydeffektene i filmen (global tid), med redusert bevegelse når siden har &redusert=1. */
    snuttLydhendelser(): Lydhendelse[];
    /** Effektsporet fra `fra` til `til` (s) som 16-bit PCM, stereo, 48 kHz, little-endian, i base64. */
    snuttEffektspor(fra: number, til: number): string;
  }
}

const q = new URLSearchParams(location.search);
const tema = q.get("tema");
if (tema === "lys" || tema === "mork") document.documentElement.dataset.tema = tema;
const modus = (["render", "forfatter", "spiller"] as const).find((m) => m === q.get("modus")) ?? "render";
const bredde = Number(q.get("bredde")) || 0;
const mobil = bredde > 0 && bredde < 1920;

let motor: Motor | null = null;
let klarLos!: (i: Renderinfo) => void;
let klarFeil!: (e: Error) => void;
window.klar = new Promise<Renderinfo>((los, feil) => {
  klarLos = los;
  klarFeil = feil;
});
window.snuttKlar = window.klar;
window.tegn = (t) => motor?.tegn(t);
window.render = window.tegn;
window.snuttTekst = (t) => motor?.aktivTekst(t) ?? null;
window.snuttSjekk = (t) => motor?.sjekk(t) ?? [];
window.snuttSkann = (steg = 0.2) => {
  const ut = new Map<string, Funn>();
  if (!motor || !(steg > 0)) return [];
  const n = Math.floor(motor.varighet / steg + 1e-9);
  for (let i = 0; i <= n; i++) {
    const t = Math.round(i * steg * 1000) / 1000;
    for (const f of window.snuttSjekk(t)) if (!ut.has(f.tekst)) ut.set(f.tekst, { ...f, t: f.t ?? t });
  }
  return [...ut.values()];
};
window.snuttValg = (v) => motor?.settValg(v);
window.snuttVtt = () => motor?.vtt() ?? "";
window.snuttTranskripsjon = () => motor?.transkripsjon() ?? null;
window.snuttTekstversjon = () => (motor ? tekstversjon(motor.snutt.tittel, motor.varighet, motor.transkripsjon()) : "");
let effekter: { hendelser: Lydhendelse[]; bank: Lydbank } | null = null;
window.snuttLydhendelser = () => (motor ? lydhendelser(motor.snutt, { redusert: q.get("redusert") === "1" }) : []);
window.snuttEffektspor = (fra, til) => {
  if (!motor) return "";
  effekter ??= { hendelser: window.snuttLydhendelser(), bank: lagLydbank(48000) };
  const byte = pcm16(effektspor(effekter.hendelser, fra, til, 48000, effekter.bank));
  let binar = "";
  for (let i = 0; i < byte.length; i += 0x8000) binar += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  return btoa(binar);
};

const rot = document.getElementById("rot")!;

/** Små ikoner til mobilkontrollene (samme strek som Ikoner.tsx). */
const IKON = {
  spill: '<path d="M8 5.5v13l10-6.5-10-6.5Z"/>',
  liste: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  fullskjerm: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
const svg = (sti: string) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${sti}</svg>`;

function lagFlate(): { scene: HTMLElement; tekstlinje: HTMLElement | null; tid: HTMLElement | null; skaler: () => void } {
  rot.innerHTML = "";
  if (!mobil) {
    rot.className = "sn-render";
    const ramme = document.createElement("div");
    ramme.className = "sn-render-ramme";
    const scene = document.createElement("div");
    scene.className = "sn-scene";
    ramme.appendChild(scene);
    rot.appendChild(ramme);
    const skaler = () => scene.style.setProperty("--sn-skala", String(Math.min(window.innerWidth / 1920, window.innerHeight / 1080) || 1));
    return { scene, tekstlinje: null, tid: null, skaler };
  }
  rot.className = "sn-render mobil";
  const spiller = document.createElement("figure");
  spiller.className = "sn-render-spiller";
  spiller.style.width = `${bredde - 32}px`;
  spiller.innerHTML = `
    <div class="sn-ramme"><div class="sn-scene"></div></div>
    <div class="sn-render-tekstlinje" aria-hidden="true"></div>
    <div class="sn-render-tidslinje"><i></i></div>
    <div class="sn-render-kontroller">
      <span class="knapp tekst ikonknapp">${svg(IKON.spill)}</span>
      <span class="sn-render-tid tall">0:00</span>
      <span class="mellom"></span>
      <span class="knapp tekst liten">${svg(IKON.liste)}Tekst</span>
      <span class="knapp tekst ikonknapp">${svg(IKON.fullskjerm)}</span>
    </div>`;
  rot.appendChild(spiller);
  const scene = spiller.querySelector<HTMLElement>(".sn-scene")!;
  const ramme = spiller.querySelector<HTMLElement>(".sn-ramme")!;
  const skaler = () => scene.style.setProperty("--sn-skala", String(ramme.clientWidth / 1920));
  return { scene, tekstlinje: spiller.querySelector(".sn-render-tekstlinje"), tid: spiller.querySelector(".sn-render-tid"), skaler };
}

function visFeil(tekst: string) {
  rot.className = "sn-render-melding";
  rot.textContent = tekst;
}

/** ?modus=spiller (uten bredde) og ?modus=forfatter: React-sidene, med filmen gitt direkte. */
async function startSide(snutt: Snutt) {
  const [{ createRoot }, { createElement }] = await Promise.all([import("react-dom/client"), import("react")]);
  document.documentElement.classList.add("sn-render-side");
  rot.className = modus === "forfatter" ? "sn-render-forfatter" : "sn-render-spillerside";
  rot.innerHTML = "";
  const overtittel = q.get("overtittel") ?? undefined;
  const teller = q.get("teller") ?? undefined;
  if (modus === "forfatter") {
    const { default: Forfattervisning } = await import("./Forfattervisning");
    createRoot(rot).render(createElement(Forfattervisning, { id: snutt.id, snutt }));
  } else {
    const { default: SnuttSpiller } = await import("./SnuttSpiller");
    createRoot(rot).render(createElement(SnuttSpiller, { id: snutt.id, snutt, overtittel, teller, neste: q.get("neste") ? { tittel: q.get("neste")!, ga: () => {} } : undefined }));
  }
}

async function start(snutt: Snutt) {
  if (modus === "forfatter" || (modus === "spiller" && !mobil)) return startSide(snutt);
  // Alle primitivene lastes (de ligger i egne biter), så rapporten viser alle typene.
  await lastPrimitiver();
  // ?uten=leivVindu,regneark: vis typene som grå bokser (for å se motoren uten primitiver som er under arbeid).
  avregistrer(...(q.get("uten") ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  const flate = lagFlate();
  flate.skaler();
  window.addEventListener("resize", flate.skaler);
  const m = lagMotor(snutt, flate.scene, {
    modus,
    smal: mobil,
    redusert: q.get("redusert") === "1",
    overtittel: q.get("overtittel") ?? undefined,
    teller: q.get("teller") ?? undefined,
    nattOpplosning: q.get("oppl") === "2560" ? 2560 : 1600,
  });
  motor = m;
  window.snuttMotor = m;
  if (flate.tekstlinje) {
    const linje = flate.tekstlinje;
    m.vedTekst((t) => (linje.textContent = t ?? ""));
  }
  if (flate.tid) {
    // Spillerkromen i mobilvisningen: tiden og tidslinjen følger bildet (også når kontaktarket tegner med snuttSjekk).
    const tid = flate.tid;
    const strek = rot.querySelector<HTMLElement>(".sn-render-tidslinje i");
    const krom = (t: number) => {
      const x = Math.max(0, Math.min(snutt.varighet, t));
      tid.textContent = `${klokkeslett(x)} / ${klokkeslett(snutt.varighet)}`;
      if (strek) strek.style.width = `${(100 * x) / snutt.varighet}%`;
    };
    window.tegn = (t) => {
      m.tegn(t);
      krom(t);
    };
    window.render = window.tegn;
    window.snuttSjekk = (t) => {
      const f = m.sjekk(t);
      krom(t);
      return f;
    };
  }
  await m.klar;
  const plakat = plakatFor(snutt);
  window.tegn(plakat);
  klarLos({
    id: snutt.id,
    tittel: snutt.tittel,
    varighet: snutt.varighet,
    plakat,
    kapitler: snutt.kapitler.map((k, i) => ({ start: k.start, tittel: k.tittel, stillbilde: stillbildeFor(snutt, i) })),
    scener: m.scener(),
    feil: m.funn.filter((f) => f.niva === "feil"),
    mangler: m.funn.filter((f) => f.niva === "mangler"),
    advarsler: m.advarsler.slice(),
    klikk: m.klikk(),
    tekster: m.tekster().map((x) => ({ ...x, lesetid: lesetid(x.tekst) })),
    valider: valider(kildetekst ?? snutt),
    typer: { registrert: registrerteTyper(), mangler: manglendeTyper() },
  });
}

/** JSON-teksten filmen kom som, når den kom som tekst: da regner valider() størrelsen av fila, ikke av et innrykket objekt. */
let kildetekst: string | undefined;

function tolk(r: unknown): Snutt {
  if (typeof r === "string") kildetekst = r;
  const v = typeof r === "string" ? JSON.parse(r) : r;
  if (!v || typeof v !== "object" || !Array.isArray((v as Snutt).scener)) throw new Error("Dette er ikke en film (mangler scener).");
  return v as Snutt;
}

/**
 * Filmer fra ?url=, ?id= og filvalget vises bare når valider() ikke finner feil, som i spilleren i appen. Det er bare
 * krokene til verktøyene (window.__SNUTT__: kontaktarket, MP4-eksporten og testene) som viser en film med feil, og da
 * står feilene i window.klar.
 */
function kontrollert(tekst: string): Snutt {
  const { feil } = valider(tekst);
  if (feil.length) {
    const flere = feil.length > 3 ? ` (og ${feil.length - 3} til)` : "";
    throw new Error(`Filmen vises ikke fordi den har feil: ${feil.slice(0, 3).map(meldingTilTekst).join(" ")}${flere}`);
  }
  return tolk(tekst);
}

function filvalg() {
  rot.className = "sn-render-velg";
  rot.innerHTML = `<label class="sn-render-slipp"><strong>Velg en film</strong><span>Slipp en .json-fil her, eller klikk for å velge.</span><input type="file" accept=".json,application/json" hidden></label>`;
  const les = async (f: File | undefined) => {
    if (!f) return;
    let snutt: Snutt;
    try {
      snutt = kontrollert(await f.text());
    } catch (e) {
      return visFeil((e as Error).message);
    }
    try {
      await start(snutt);
    } catch (e) {
      visFeil(`Filmen kunne ikke vises: ${(e as Error).message}`);
    }
  };
  rot.querySelector("input")!.addEventListener("change", (e) => les((e.target as HTMLInputElement).files?.[0]));
  rot.addEventListener("dragover", (e) => e.preventDefault());
  rot.addEventListener("drop", (e) => {
    e.preventDefault();
    les(e.dataTransfer?.files[0]);
  });
}

(async () => {
  try {
    let kilde: unknown = window.__SNUTT__;
    if (kilde === undefined && q.get("url")) {
      // Bare fra samme opprinnelse (og uten videresending): en lenke skal ikke kunne vise en film fra et annet nettsted.
      const adresse = new URL(q.get("url")!, location.href);
      if (adresse.origin !== location.origin) throw new Error("Filmen kan bare hentes fra samme vert og port som denne siden.");
      // Nettleserens egen feil når hentingen stopper («Failed to fetch»), også ved en videresending, er på engelsk.
      const r = await fetch(adresse, { redirect: "error" }).catch(() => {
        throw new Error("Filmen kunne ikke hentes. Siden følger ikke videresendinger.");
      });
      if (!r.ok) throw new Error(`Filmen kunne ikke lastes (${r.status}).`);
      kilde = kontrollert(await r.text());
    } else if (kilde === undefined && q.get("id")) {
      // Gjennom kallApi, så nøkkelen (x-leiv-token) følger med når siden er åpnet fra Leiv.
      const r = await kallApi(`/kurs/snutter/${encodeURIComponent(q.get("id")!)}`).catch(() => {
        throw new Error("Filmen kunne ikke hentes.");
      });
      if (!r.ok) throw new Error(`Filmen kunne ikke lastes (${r.status}).`);
      kilde = kontrollert(await r.text());
    }
    if (kilde === undefined) {
      filvalg();
      return;
    }
    await start(tolk(kilde));
  } catch (e) {
    const tekst = (e as Error).message || "Filmen kunne ikke lastes.";
    visFeil(tekst);
    klarFeil(new Error(tekst));
  }
})();
