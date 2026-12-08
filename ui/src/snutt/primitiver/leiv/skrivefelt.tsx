/** @jsxRuntime automatic */
/* =====================================================================
   Skrivefeltet (Komponist.tsx): brikker, tekst, raden med [+] [⚙] mappe … modell, mikrofon og Send/Stopp.
   Hendelsene (skriv, slett, erstatt, vedlegg, ferdighet, snarvei, tilgang, modell, tale, send) spilles av fra
   start for hver t, så tegn(t) er en ren funksjon av t.
   Ankere: skrivefelt, tekst, pluss, verktoy, mappe, modell, mikrofon, send, stopp, fullTilgang, brikke:N,
   filvelger, filvelger.fil:N, ferdighetsvelger, ferdighetsvelger.rad:N (også ferdighetsvelger.ferdighet:N), slippsone.
   Skrivehendelsen «mappe» bytter navnet i mappebrikken.
   ===================================================================== */
import type { ReactNode } from "react";
import type { Modellvalg, Sek, Skrivefelt, Skrivehendelse, Snarvei } from "../../format";
import { IkonFerdighet, IkonFil, IkonKryss, IkonLasOpp, IkonLov, IkonListe, IkonMappe, IkonOpplasting, IkonPil, IkonPil2, IkonPluss, IkonSky, IkonStopp } from "../../../komponenter/Ikoner";
import { settAttributt, settKlasse, settStil, settTekst } from "../../stil";
import { SKRIVING, clamp, frac, kurve, markorSynlig, seg, skrivetider } from "../../tid";
import {
  type Del, type El, type Lk, type Modellinfo, Filtype, IkonBlyant, IkonMikrofon, IkonSkyvere, IkonSprak, LabMerke, StedIkon,
  STANDARDMODELL, modellInfo, niva, popInn, spinn, tonVerdi, trykk, visMed,
} from "./felles";

/* ---------- Snarveiene på forsiden (Samtale.tsx) ---------- */
export const SNARVEIER: { navn: Snarvei; ferdighet: string; start: string; ikon: ReactNode }[] = [
  { navn: "Skriv", ferdighet: "Klarspråk", start: "Hjelp meg å skrive ", ikon: <IkonBlyant /> },
  { navn: "Oppsummer", ferdighet: "Dokumentgjennomgang", start: "Oppsummer ", ikon: <IkonFil str={16} /> },
  { navn: "Referat", ferdighet: "Møtereferat og protokoll", start: "Lag et referat fra ", ikon: <IkonListe str={16} /> },
  { navn: "Lovverk", ferdighet: "Oppslag og sitering av norsk lov", start: "Hva sier loven om ", ikon: <IkonLov str={16} /> },
  { navn: "Nynorsk", ferdighet: "Nynorsk", start: "Skriv om til nynorsk: ", ikon: <IkonSprak /> },
];

/* ---------- Avspilling ---------- */
type Handling =
  | { t: Sek; type: "tegn"; c: string }
  | { t: Sek; type: "slett" }
  | { t: Sek; type: "merk"; fra: string }
  | { t: Sek; type: "slettMerket" }
  | { t: Sek; type: "brikke"; i: number; fjern?: RegExp }
  | { t: Sek; type: "snarvei"; navn: Snarvei; i: number }
  | { t: Sek; type: "tekst"; tekst: string }
  | { t: Sek; type: "send" }
  | { t: Sek; type: "fokus" };

interface Brikkekandidat {
  type: "vedlegg" | "ferdighet";
  navn: string;
}

export interface Feltstand {
  tekst: string;
  markor: number;
  merket: [number, number] | null;
  sisteTast: number;
  /** Brikkene som står (kandidat → når den kom). */
  brikker: Map<number, Sek>;
  snarvei?: Snarvei;
  /** Markøren vises (feltet har fokus). */
  fokus: boolean;
  /** Teksten fra tale avdukes fra dette tidspunktet. */
  avduk?: Sek;
}

/** Feltets innhold ved t: spiller av handlingene i rekkefølge. */
function spillAv(handlinger: Handling[], t: Sek): Feltstand {
  const s: Feltstand = { tekst: "", markor: 0, merket: null, sisteTast: -1e9, brikker: new Map(), fokus: false };
  for (const h of handlinger) {
    if (h.t > t) break;
    switch (h.type) {
      case "fokus":
        s.fokus = true;
        break;
      case "tegn":
        s.tekst = s.tekst.slice(0, s.markor) + h.c + s.tekst.slice(s.markor);
        s.markor += h.c.length;
        s.sisteTast = h.t;
        s.merket = null;
        s.fokus = true;
        break;
      case "slett":
        if (s.markor > 0) {
          const forrige = Array.from(s.tekst.slice(0, s.markor));
          forrige.pop();
          const ny = forrige.join("");
          s.tekst = ny + s.tekst.slice(s.markor);
          s.markor = ny.length;
        }
        s.sisteTast = h.t;
        break;
      case "merk": {
        const i = s.tekst.lastIndexOf(h.fra);
        if (i >= 0) s.merket = [i, i + h.fra.length];
        s.fokus = true;
        break;
      }
      case "slettMerket":
        if (s.merket) {
          s.tekst = s.tekst.slice(0, s.merket[0]) + s.tekst.slice(s.merket[1]);
          s.markor = s.merket[0];
          s.merket = null;
          s.sisteTast = h.t;
        }
        break;
      case "brikke":
        if (h.fjern) {
          const foran = s.tekst.slice(0, s.markor).replace(h.fjern, "");
          s.tekst = foran + s.tekst.slice(s.markor);
          s.markor = foran.length;
        }
        s.brikker.set(h.i, h.t);
        s.sisteTast = h.t;
        break;
      case "snarvei": {
        const ny = SNARVEIER.find((x) => x.navn === h.navn)!;
        const forrige = SNARVEIER.find((x) => x.navn === s.snarvei);
        for (const [i] of s.brikker) if (i !== h.i && forrige) s.brikker.delete(i);
        s.snarvei = h.navn;
        s.brikker.set(h.i, h.t);
        if (!s.tekst.trim() || s.tekst === forrige?.start) {
          s.tekst = ny.start;
          s.markor = s.tekst.length;
        }
        s.sisteTast = h.t;
        s.fokus = true;
        break;
      }
      case "tekst":
        s.tekst = s.tekst.slice(0, s.markor) + h.tekst + s.tekst.slice(s.markor);
        s.markor += h.tekst.length;
        s.sisteTast = h.t;
        s.avduk = h.t;
        s.fokus = true;
        break;
      case "send":
        s.tekst = "";
        s.markor = 0;
        s.merket = null;
        s.brikker.clear();
        s.snarvei = undefined;
        s.fokus = false;
        s.avduk = undefined;
        break;
    }
  }
  return s;
}

/** Ordet rett før markøren som starter med tegnet («@not»), for utheving i velgeren. */
function sokVed(handlinger: Handling[], t: Sek, tegn: "@" | "/"): string {
  const s = spillAv(handlinger, t);
  const m = new RegExp(`\\${tegn}([^\\s${tegn}]*)$`).exec(s.tekst.slice(0, s.markor));
  return m ? m[1] : "";
}

function Uthev({ tekst, sok }: { tekst: string; sok: string }) {
  const i = sok ? tekst.toLocaleLowerCase("nb").indexOf(sok.toLocaleLowerCase("nb")) : -1;
  if (i < 0) return <>{tekst}</>;
  return (
    <>
      {tekst.slice(0, i)}
      <mark>{tekst.slice(i, i + sok.length)}</mark>
      {tekst.slice(i + sok.length)}
    </>
  );
}

/** Det popoverne i feltet trenger å vite om plassen. */
export interface Popoverinfo {
  ned: boolean;
  mappe: string;
  brikker: boolean;
  /** Står det brikker i feltet ved t (raden over teksten gjør feltet høyere)? */
  brikkerVed: (t: Sek) => boolean;
  ekstraTopp: number;
}

export interface Skrivefeltvalg {
  variant: "stor" | "normal";
  /** Leiv arbeider (Stopp i stedet for Send). */
  arbeider?: (t: Sek) => boolean;
  /** Tidspunkter da ■ trykkes. */
  stoppKlikk?: Sek[];
  /** Popovere fra vinduet (modellvelger, plussmeny) – bygges inne i boksen, så de står ved knappene. */
  popovere?: (info: Popoverinfo) => Del[];
  /** Modellbytter fra modellvelgeren (vinduets popovere) i denne visningen. */
  modellbytter?: { t: Sek; modell: Modellvalg }[];
  /**
   * Valg under «Styrke» i modellvelgeren i denne visningen: tillegget på knappen fra `t` («Høy», «Ultracode»). Gjelder
   * modellen som står i feltet da, til neste modellbytte.
   */
  tilleggbytter?: { t: Sek; tillegg?: string }[];
  /** Forsiden: snarveiene under feltet. */
  snarveier?: boolean;
  /** Popoverne åpner nedover (forsiden). */
  ned?: boolean;
  /** Ekstra høyde over feltet på forsiden (prosjektmerket), så popoverne vet hvor mye plass de har. */
  ekstraTopp?: number;
  /** Når modellvelgeren og plussmenyen står åpne: knappen som åpnet dem, er markert (.apen, som i appen). */
  apne?: { type: string; t: Sek; til: Sek; velg?: { t: Sek } }[];
}

export interface ByggetSkrivefelt extends Del {
  /** Slippsonen: legges over hele visningen (samtalen har position: relative). */
  overlegg: ReactNode;
  /** Snarveiene (forsiden), eller null. */
  snarveier: ReactNode;
  /** Siste send-tidspunkt før t (for samtalen), og alle send-tidspunkter. */
  sendinger: Sek[];
}

/** Hendelsene i feltet som handlinger i tidsrekkefølge (ren funksjon, så testene kan spille dem av). */
export function planleggFelt(hendelserInn: Skrivehendelse[], fro: number, meld: (tekst: string) => void = () => {}, modellbytter: { t: Sek; modell: Modellvalg }[] = []) {
  const hendelser = [...hendelserInn].sort((x, y) => x.t - y.t);
  const handlinger: Handling[] = [];
  const kandidater: Brikkekandidat[] = [];
  const sendinger: Sek[] = [];
  const modeller: { t: Sek; modell: Modellvalg }[] = [...modellbytter];
  const tilganger: { t: Sek; full: boolean }[] = [];
  const taler: { t: Sek; til: Sek; tekst: string; sky: boolean }[] = [];
  const velgere: Extract<Skrivehendelse, { type: "filvelger" | "ferdighetsvelger" }>[] = [];
  const slippsoner: { t: Sek; til: Sek }[] = [];
  const snarveiklikk: { t: Sek; navn: Snarvei }[] = [];
  const mapper: { t: Sek; mappe: string }[] = [];
  hendelser.forEach((h, n) => {
    switch (h.type) {
      case "skriv": {
        const tider = skrivetider(h.tekst, h.fart, fro + n * 131);
        handlinger.push({ t: h.t - 0.0001, type: "fokus" });
        Array.from(h.tekst).forEach((c, i) => handlinger.push({ t: h.t + tider[i], type: "tegn", c }));
        break;
      }
      case "slett": {
        const fart = h.fart ?? SKRIVING.slettFart;
        for (let i = 0; i < h.antall; i++) handlinger.push({ t: h.t + i / fart, type: "slett" });
        break;
      }
      case "erstatt": {
        handlinger.push({ t: h.t, type: "merk", fra: h.fra });
        handlinger.push({ t: h.t + 0.25, type: "slettMerket" });
        const tider = skrivetider(h.til, h.fart, fro + n * 131);
        Array.from(h.til).forEach((c, i) => handlinger.push({ t: h.t + 0.25 + tider[i], type: "tegn", c }));
        break;
      }
      case "vedlegg":
        kandidater.push({ type: "vedlegg", navn: h.fil });
        handlinger.push({ t: h.t, type: "brikke", i: kandidater.length - 1, fjern: /@[^\s@]*$/ });
        break;
      case "ferdighet":
        kandidater.push({ type: "ferdighet", navn: h.navn });
        handlinger.push({ t: h.t, type: "brikke", i: kandidater.length - 1, fjern: /\/[^\s/]*$/ });
        break;
      case "snarvei": {
        const s = SNARVEIER.find((x) => x.navn === h.navn);
        if (!s) {
          meld(`Ukjent snarvei «${h.navn}».`);
          break;
        }
        kandidater.push({ type: "ferdighet", navn: s.ferdighet });
        // Knappen trykkes ved t. Appen svarer 0,15 s etter: først da kommer brikken og starteksten,
        // og feltet vokser. Da står snarveien fortsatt der pekeren klikker.
        handlinger.push({ t: h.t + 0.15, type: "snarvei", navn: h.navn, i: kandidater.length - 1 });
        snarveiklikk.push({ t: h.t, navn: h.navn });
        break;
      }
      case "tale":
        // Skyen i opptakspillen kommer av talemotoren, ikke språkmodellen (Komponist.tsx: taleSendesTil(taleStatus.motor)).
        // Standard er appens lokale talemotor (NB-Whisper): ingen sky. `motor` er et felt formatet ikke har ennå.
        taler.push({ t: h.t, til: h.til, tekst: h.tekst, sky: ((h as { motor?: string }).motor ?? "lokal") !== "lokal" });
        handlinger.push({ t: h.til, type: "tekst", tekst: h.tekst });
        break;
      case "send":
        sendinger.push(h.t);
        handlinger.push({ t: h.t + 0.06, type: "send" });
        break;
      case "modell":
        modeller.push({ t: h.t, modell: h.modell });
        break;
      case "tilgang":
        tilganger.push({ t: h.t, full: h.full });
        break;
      case "filvelger":
      case "ferdighetsvelger":
        velgere.push(h);
        break;
      case "slippsone":
        slippsoner.push({ t: h.t, til: h.til });
        break;
      case "mappe":
        mapper.push({ t: h.t, mappe: h.mappe });
        break;
    }
  });
  handlinger.sort((x, y) => x.t - y.t);
  modeller.sort((x, y) => x.t - y.t);
  tilganger.sort((x, y) => x.t - y.t);
  return { handlinger, kandidater, sendinger, modeller, tilganger, taler, velgere, slippsoner, snarveiklikk, mapper };
}

/** Feltet ved t: tekst, markør, brikker og snarvei (til tester). */
export function feltVed(hendelser: Skrivehendelse[], t: Sek, fro = 0): Feltstand & { brikkenavn: string[] } {
  const p = planleggFelt(hendelser, fro);
  const s = spillAv(p.handlinger, t);
  return { ...s, brikkenavn: [...s.brikker.keys()].map((i) => p.kandidater[i].navn) };
}

export function byggSkrivefelt(sf: Skrivefelt | undefined, lk: Lk, valg: Skrivefeltvalg): ByggetSkrivefelt {
  const { a, k } = lk;
  const fro = k.fro + lk.visning * 977;

  // ■: når svaret stopper, og når knappen trykkes (pekerens klikk på «stopp» høyst 0,6 s før, ellers 0,15 s før).
  const stoppklikk = (k.klikk?.() ?? []).filter((x) => x.mal === "stopp").map((x) => x.t);
  const stoppetider = (valg.stoppKlikk ?? []).map((stoppet) => ({
    stoppet,
    trykk: [...stoppklikk].reverse().find((x) => x <= stoppet + 0.05 && x >= stoppet - 0.6) ?? stoppet - 0.15,
  }));
  const { handlinger, kandidater, sendinger, modeller, tilganger, taler, velgere, slippsoner, snarveiklikk, mapper } = planleggFelt(
    sf?.hendelser ?? [],
    fro,
    (t) => lk.meld(t),
    valg.modellbytter ?? [],
  );

  /* ----- Modellen (bytter over tid) ----- */
  const startmodell = sf?.modell ?? STANDARDMODELL;
  const alleModeller: Modellinfo[] = [modellInfo(startmodell), ...modeller.map((m) => modellInfo(m.modell))];
  const modellNr = (t: Sek) => {
    let i = 0;
    modeller.forEach((m, j) => {
      if (m.t <= t) i = j + 1;
    });
    return i;
  };
  // Tillegget etter navnet («· Høy», «· Ultracode»): fra modellen, til et valg under «Styrke» bytter det.
  const alleValg: Modellvalg[] = [startmodell, ...modeller.map((m) => m.modell)];
  const modellStart = [-Infinity, ...modeller.map((m) => m.t)];
  const tilleggbytter = [...(valg.tilleggbytter ?? [])].sort((x, y) => x.t - y.t);
  const tilleggVed = (t: Sek, mi: number) => {
    let tillegg = alleValg[mi]?.tillegg;
    for (const b of tilleggbytter) if (b.t <= t && b.t >= modellStart[mi]!) tillegg = b.tillegg;
    return tillegg ?? "";
  };
  const harTillegg = alleValg.map((m, i) => !!m.tillegg || tilleggbytter.some((b) => b.t >= modellStart[i]! && (i + 1 >= modellStart.length || b.t < modellStart[i + 1]!)));
  const fullVed = (t: Sek) => {
    let full = !!sf?.fullTilgang;
    let siden = -1e9;
    for (const x of tilganger) if (x.t <= t) {
      full = x.full;
      siden = x.t;
    }
    return { full, siden };
  };
  const mappe = sf?.mappe ?? "Leiv";
  // Mappebrikken bytter navn. Alle navnene står i brikken, og det gjeldende vises (det nye tones inn på 0,2 s).
  const mappenavn = [mappe, ...mapper.map((m) => m.mappe)];
  const mappeNr = (t: Sek) => {
    let i = 0;
    mapper.forEach((m, j) => {
      if (m.t <= t) i = j + 1;
    });
    return i;
  };
  const mappeEl: (El | null)[] = [];
  const plassholder = sf?.plassholder ?? "Skriv et oppdrag …";

  /* ----- Noder ----- */
  let boks: El | null = null;
  let tekstfelt: El | null = null;
  let fForan: El | null = null;
  let fMerket: El | null = null;
  let fEtter: El | null = null;
  let markor: El | null = null;
  let plass: El | null = null;
  let brikkerad: El | null = null;
  const brikker: (El | null)[] = [];
  let lasknapp: El | null = null;
  const modellknapper: (El | null)[] = [];
  const tilleggEl: (El | null)[] = [];
  let send: El | null = null;
  let stopp: El | null = null;
  let mik: El | null = null;
  const mikDeler: Record<string, El | null> = {};
  const velgerNoder: { pop: El | null; rader: (El | null)[] }[] = [];
  const slippNoder: (El | null)[] = [];
  const snarveiNoder: Record<string, El | null> = {};
  let forbehold: El | null = null;
  let utenVerktoy: El | null = null;

  const brikkerVed = (t: Sek) => {
    let finnes = false;
    for (const h of handlinger) {
      if (h.t > t) break;
      if (h.type === "brikke" || h.type === "snarvei") finnes = true;
    }
    if (finnes && sendinger.some((x) => x <= t)) finnes = handlinger.some((h) => (h.type === "brikke" || h.type === "snarvei") && h.t <= t && h.t > Math.max(...sendinger.filter((x) => x <= t)));
    return finnes;
  };
  const popDeler = valg.popovere?.({ ned: !!valg.ned, mappe, brikker: kandidater.length > 0, brikkerVed, ekstraTopp: valg.ekstraTopp ?? 0 }) ?? [];
  let plussknapp: El | null = null;
  const apenVed = (type: string, t: Sek) =>
    (valg.apne ?? []).some((p) => p.type === type && t >= p.t && t < (p.velg ? Math.min(p.til, p.velg.t + 0.12) : p.til));
  const stor = valg.variant === "stor";

  const node = (
    <div className={`kp-ramme ${valg.variant}`}>
      <div {...a("skrivefelt", (el) => (boks = el))} className={`kp-boks${valg.ned ? " pop-ned" : ""}`}>
        <div className="kp-brikker" ref={(el) => void (brikkerad = el)} style={{ display: "none" }}>
          {kandidater.map((b, i) =>
            b.type === "ferdighet" ? (
              <span key={i} {...a(`brikke:${i}`, (el) => (brikker[i] = el))} className="brikke ferdighet kp-brikke" style={{ display: "none" }}>
                <IkonFerdighet str={14} />
                <span className="navn">{b.navn}</span>
                <span className="fjern"><IkonKryss /></span>
              </span>
            ) : (
              <span key={i} {...a(`brikke:${i}`, (el) => (brikker[i] = el))} className="brikke kp-brikke" style={{ display: "none" }}>
                <Filtype navn={b.navn} />
                <span className="navn">{b.navn}</span>
                <span className="fjern"><IkonKryss /></span>
              </span>
            ),
          )}
        </div>
        <div {...a("tekst", (el) => (tekstfelt = el))} className="kp-tekst sn-lv-felt">
          <span ref={(el) => void (fForan = el)} />
          <span ref={(el) => void (fMerket = el)} className="sn-lv-utvalg" />
          <span ref={(el) => void (markor = el)} className="sn-lv-markor" style={{ display: "none" }} />
          <span ref={(el) => void (fEtter = el)} />
          <span ref={(el) => void (plass = el)} className="sn-lv-plassholder">{plassholder}</span>
        </div>

        <div className="kp-rad">
          <span {...a("pluss", (el) => (plussknapp = el))} className="kp-ikonknapp">
            <IkonPluss str={18} />
          </span>
          <span {...a("verktoy")} className="kp-ikonknapp">
            <IkonSkyvere str={17} />
          </span>
          <span {...a("fullTilgang", (el) => (lasknapp = el))} className="kp-ikonknapp kp-full" style={{ display: "none" }}>
            <IkonLasOpp str={17} />
          </span>
          {stor && (
            <span {...a("mappe")} className="kp-mappeknapp">
              <IkonMappe str={16} />
              {mappenavn.map((m, i) => (
                <span key={i} className="kp-mappenavn" ref={(el) => void (mappeEl[i] = el)} style={i ? { display: "none" } : undefined}>
                  {m}
                </span>
              ))}
            </span>
          )}
          <span className="mellom" />
          <span className="kp-anker kp-anker-hoyre" {...a("modell")}>
            {alleModeller.map((m, i) => (
              <span key={i} ref={(el) => void (modellknapper[i] = el)} className={`kp-modellknapp mv-knapp${harTillegg[i] ? " med-tillegg" : ""}`} style={i ? { display: "none" } : undefined}>
                <LabMerke lab={m.lab} str={14} className="mv-knapp-lab" />
                <span className="kp-modellnavn">{m.navn}</span>
                {harTillegg[i] && (
                  <span className="kp-modelltillegg" ref={(el) => void (tilleggEl[i] = el)}>
                    {alleValg[i]?.tillegg ?? ""}
                  </span>
                )}
                <StedIkon info={m} str={14} />
                <IkonPil2 str={14} className="kp-pil" />
              </span>
            ))}
          </span>
          <span className="kp-tale">
            <span {...a("mikrofon", (el) => (mik = el))} className="kp-mikrofon">
              <span className="kp-mik-ikon" ref={(el) => void (mikDeler.ikon = el)}>
                <IkonMikrofon str={18} />
              </span>
              <i className="kp-tale-prikk" ref={(el) => void (mikDeler.prikk = el)} style={{ display: "none" }} />
              <span className="kp-tale-tid" ref={(el) => void (mikDeler.tid = el)} style={{ display: "none" }}>0:00</span>
              <span className="kp-tale-niva" ref={(el) => void (mikDeler.niva = el)} style={{ display: "none" }}>
                <i ref={(el) => void (mikDeler.nivaStrek = el)} />
              </span>
              <span ref={(el) => void (mikDeler.sky = el)} style={{ display: "none" }}>
                <IkonSky str={12} className="kp-tale-sky" />
              </span>
              <span className="kp-tale-vent" ref={(el) => void (mikDeler.vent = el)} style={{ display: "none" }}>
                <i ref={(el) => void (mikDeler.v0 = el)} />
                <i ref={(el) => void (mikDeler.v1 = el)} />
                <i ref={(el) => void (mikDeler.v2 = el)} />
              </span>
            </span>
          </span>
          <span {...a("stopp", (el) => (stopp = el))} className="kp-send stopp" style={{ display: "none" }}>
            <IkonStopp str={14} />
          </span>
          <span {...a("send", (el) => (send = el))} className="kp-send">
            <IkonPil str={17} />
          </span>
        </div>

        {velgere.map((v, n) => {
          const filer = v.type === "filvelger";
          const sok = sokVed(handlinger, v.t, filer ? "@" : "/");
          const liste = filer ? v.filer : v.ferdigheter;
          const navn = filer ? "filvelger" : "ferdighetsvelger";
          velgerNoder[n] = { pop: null, rader: [] };
          return (
            <div key={n} {...a(navn, (el) => (velgerNoder[n].pop = el))} className="popover kp-pop kp-omtale sn-lv-pop" style={{ display: "none" }}>
              <div className="kp-pop-kropp kp-liste">
                {liste.map((x, i) => {
                  const hoved = a(`${navn}.${filer ? "fil" : "ferdighet"}:${i}`, (el) => (velgerNoder[n].rader[i] = el));
                  // Ferdighetsvelgeren har også «ferdighetsvelger.rad:N».
                  const ekstra = filer ? null : a(`${navn}.rad:${i}`);
                  return (
                  <div key={i} data-anker={hoved["data-anker"]} ref={(el) => (hoved.ref(el), ekstra?.ref(el))} className="kp-valg">
                    {filer ? (
                      <Filtype navn={x} />
                    ) : (
                      <span className="kp-valg-ikon">
                        <IkonFerdighet str={15} />
                      </span>
                    )}
                    <span className="kp-valg-navn">
                      <Uthev tekst={filer ? x.split("/").pop() ?? x : x} sok={sok} />
                    </span>
                    {filer && x.includes("/") && <span className="kp-valg-sti">{x.slice(0, x.lastIndexOf("/"))}</span>}
                    <span className="kp-hake-plass" />
                  </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {popDeler.map((d, i) => (
          <span key={i} style={{ display: "contents" }}>{d.node}</span>
        ))}
      </div>
      <p ref={(el) => void (utenVerktoy = el)} className="kp-forbehold kp-uten-verktoy" style={{ display: "none" }} />
      {!stor && (
        <p ref={(el) => void (forbehold = el)} className="kp-forbehold">
          Leiv kan ta feil.
        </p>
      )}
    </div>
  );

  const snarveier = valg.snarveier ? (
    <div className="snarveier">
      {SNARVEIER.map((s) => (
        <span key={s.navn} {...a(`snarvei:${s.navn}`, (el) => (snarveiNoder[s.navn] = el))} className="knapp liten snarvei" aria-pressed="false">
          {s.ikon}
          {s.navn}
        </span>
      ))}
    </div>
  ) : null;

  const overlegg = slippsoner.map((z, i) => {
    const info = alleModeller[modellNr(z.t)];
    return (
      <div key={i} {...a(i === 0 ? "slippsone" : `slippsone:${i}`, (el) => (slippNoder[i] = el))} className="kp-slippsone" style={{ display: "none" }}>
        <div className="kp-slipp-innhold">
          <span className="kp-slipp-ikon">
            <IkonOpplasting str={26} />
          </span>
          <strong>Slipp for å legge ved</strong>
          {!info.lokal && (
            <span className="kp-slipp-sky">
              <IkonSky str={14} /> Sendes til {info.mottaker}
            </span>
          )}
        </div>
      </div>
    );
  });

  /* ----- Tegning ----- */
  const tegn = (t: Sek, tk: Parameters<Del["tegn"]>[1]) => {
    const s = spillAv(handlinger, t);
    // Tekst, utvalg og markør
    if (s.merket) {
      settTekst(fForan, s.tekst.slice(0, s.merket[0]));
      settTekst(fMerket, s.tekst.slice(s.merket[0], s.merket[1]));
      settTekst(fEtter, s.tekst.slice(s.merket[1]));
    } else {
      settTekst(fForan, s.tekst.slice(0, s.markor));
      settTekst(fMerket, "");
      settTekst(fEtter, s.tekst.slice(s.markor));
    }
    settStil(plass, "display", s.tekst ? "none" : "");
    const visMarkor = s.fokus && !s.merket && markorSynlig(t - s.sisteTast);
    settStil(markor, "display", s.fokus && !s.merket ? "" : "none");
    settStil(markor, "opacity", visMarkor ? 1 : 0);
    // Forsiden: feltet har fokus fra start i appen (mørkere kant). Markøren kommer først når det klikkes eller skrives.
    settKlasse(boks, "fokus", s.fokus || (stor && !sendinger.some((x) => x <= t)));
    // Tale: teksten avdukes fra venstre på 1,4 s
    const avduk = s.avduk !== undefined ? seg(t, s.avduk, s.avduk + 1.4) : 1;
    settStil(tekstfelt, "clip-path", avduk < 1 ? `inset(0 ${((1 - kurve("ut", avduk)) * 100).toFixed(2)}% 0 0)` : "none");

    // Brikker
    let noen = false;
    brikker.forEach((el, i) => {
      const siden = s.brikker.get(i);
      if (siden === undefined) {
        settStil(el, "display", "none");
        return;
      }
      noen = true;
      settStil(el, "display", "");
      popInn(el, t - siden);
    });
    settStil(brikkerad, "display", noen ? "" : "none");

    // Snarveier
    for (const sv of SNARVEIER) {
      const el = snarveiNoder[sv.navn];
      settAttributt(el, "aria-pressed", s.snarvei === sv.navn ? "true" : "false");
        trykk(el, t, [...snarveiklikk].reverse().find((x) => x.navn === sv.navn && x.t <= t)?.t);
    }

    // Full tilgang
    const f = fullVed(t);
    if (f.full) {
      settStil(lasknapp, "display", "");
      popInn(lasknapp, t - f.siden);
    } else {
      const ut = clamp(1 - (t - f.siden) / 0.15);
      settStil(lasknapp, "display", ut > 0 ? "" : "none");
      settStil(lasknapp, "opacity", ut);
      settStil(lasknapp, "transform", "none");
    }

    // Mappen
    if (mapper.length) {
      const nr = mappeNr(t);
      const siden = nr > 0 ? t - mapper[nr - 1].t : 1;
      mappeEl.forEach((el, i) => {
        settStil(el, "display", i === nr ? "" : "none");
        settStil(el, "opacity", i === nr && siden < 0.2 ? clamp(siden / 0.2).toFixed(3) : "");
      });
    }

    // Modell
    const mi = modellNr(t);
    modellknapper.forEach((el, i) => settStil(el, "display", i === mi ? "" : "none"));
    const tillegg = tilleggVed(t, mi);
    settTekst(tilleggEl[mi], tillegg);
    settStil(tilleggEl[mi], "display", tillegg ? "" : "none");
    const info = alleModeller[mi];
    if (!info.verktoy) {
      settTekst(utenVerktoy, `${info.navn} kan ikke lese eller endre filer. Velg en modell med verktøy for slike oppdrag.`);
      settStil(utenVerktoy, "display", "");
      settStil(forbehold, "display", "none");
    } else {
      settStil(utenVerktoy, "display", "none");
      settStil(forbehold, "display", "");
    }

    // Tale: venter (0,6 s) → opptak → skriver ned (1 s) → teksten
    const tale = taler.find((x) => x.t <= t && t < x.til);
    const fase = !tale ? "klar" : t < tale.t + 0.6 ? "starter" : t < tale.til - 1 ? "opptak" : "skriver";
    settKlasse(mik, "starter", fase === "starter");
    settKlasse(mik, "pille", fase === "opptak" || fase === "skriver");
    settKlasse(mik, "opptak", fase === "opptak");
    settKlasse(mik, "skriver", fase === "skriver");
    settKlasse(mik, "sky", (fase === "opptak" || fase === "skriver") && !!tale?.sky);
    settStil(mikDeler.ikon, "display", fase === "klar" || fase === "starter" ? "" : "none");
    settStil(mikDeler.ikon, "opacity", fase === "starter" ? 0.65 + 0.35 * Math.cos(((t - (tale?.t ?? 0)) / 1.4) * Math.PI * 2) : "");
    const pille = fase === "opptak" || fase === "skriver";
    for (const d of ["prikk", "tid", "niva"]) settStil(mikDeler[d], "display", pille ? "" : "none");
    settStil(mikDeler.vent, "display", fase === "skriver" ? "" : "none");
    settStil(mikDeler.sky, "display", pille && tale?.sky ? "inline-flex" : "none");
    if (tale && pille) {
      const sek = Math.max(0, Math.floor(t - tale.t - 0.6));
      settTekst(mikDeler.tid, `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")}`);
      const puls = 0.5 + 0.5 * Math.cos(((t - tale.t) / 1.2) * Math.PI * 2);
      settStil(mikDeler.prikk, "opacity", (0.35 + 0.65 * puls).toFixed(3));
      settStil(mikDeler.prikk, "transform", `scale(${(0.78 + 0.22 * puls).toFixed(3)})`);
      settStil(mikDeler.nivaStrek, "transform", `scaleX(${fase === "opptak" ? niva(t, fro).toFixed(3) : 0})`);
      if (fase === "skriver") {
        [mikDeler.v0, mikDeler.v1, mikDeler.v2].forEach((p, i) => {
          const x = frac((t - (tale.til - 1) - i * 0.15) / 1.1);
          settStil(p, "opacity", (0.25 + 0.75 * Math.max(0, 1 - Math.abs(x - 0.35) / 0.35)).toFixed(3));
        });
      }
    }

    // Send / Stopp. Appen svarer etter klikket: ■ står 0,15 s etter at svaret stoppet, og trykket er pekerens klikk på
    // ■ (ellers 0,15 s før stoppet), så både trykket og et klikk ved stoppet vises.
    const arbeider = valg.arbeider?.(t) ?? false;
    const stopper = stoppetider.some((x) => t >= x.stoppet && t < x.stoppet + 0.15);
    settStil(stopp, "display", arbeider || stopper ? "" : "none");
    settStil(send, "display", arbeider || stopper ? "none" : "");
    settKlasse(send, "sn-av", !s.tekst.trim() && s.brikker.size === 0);
    trykk(send, t, [...sendinger].reverse().find((x) => x <= t), 0.9);
    trykk(stopp, t, [...stoppetider].reverse().find((x) => x.trykk <= t)?.trykk, 0.9);
    void tk;

    // Knappen til en åpen popover er markert (appens .apen).
    const modellApen = apenVed("modellvelger", t);
    for (const m of modellknapper) settKlasse(m, "apen", modellApen);
    settKlasse(plussknapp, "apen", apenVed("plussmeny", t));

    // @ og / – velgerne over feltet
    velgere.forEach((v, n) => {
      const noder = velgerNoder[n];
      const synlig = tonVerdi(t, v.t, v.til, 0.18, 0.12);
      visMed(noder.pop, synlig);
      const p = seg(t, v.t, v.t + 0.18);
      settStil(noder.pop, "transform", p < 1 && t < v.til ? `scale(${(0.96 + 0.04 * kurve("ut", p)).toFixed(4)})` : "none");
      // Markeringen står på første rad og flytter til den valgte litt før valget.
      const valgt = v.valgt ?? 0;
      const aktiv = t >= v.til - 0.45 ? valgt : 0;
      noder.rader.forEach((r, i) => settKlasse(r, "aktiv", i === aktiv));
    });

    // Slippsonen
    slippsoner.forEach((z, i) => visMed(slippNoder[i], tonVerdi(t, z.t, z.til, 0.18, 0.15)));

    for (const d of popDeler) d.tegn(t, tk);
  };

  return { node, tegn, overlegg, snarveier, sendinger };
}
