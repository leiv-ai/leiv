/*
 * Panelet «Filer». Lastes latt fra Samtale.tsx, så hovedbunten bare får
 * knappen i hodet.
 *
 * - Modus etter plassen (oppsett.ts): fast kolonne, flytende over samtalen, eller eget skjermbilde under 860 px.
 * - Faner per samtale (husket på maskinen), med «Alle filer» først. Høyst 8 filfaner.
 * - Hver fane slås opp med oppslag.ts. Når `revisjon` øker, slås de opp på nytt: ny versjon gir «Oppdatert» på den
 *   aktive fanen og en grå prikk på de andre.
 * - Esc: går ut av Utvid, lukker når panelet flyter eller er eget skjermbilde, og sender ellers fokus tilbake dit
 *   filen ble åpnet fra.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import "../../stiler/filvisning.css";
import { filnavn, visningsnavn } from "../filtyper";
import { LEGG_VED_HENDELSE } from "../handlinger";
import type { Filtilstand, Posisjon } from "../kontekst";
import { oppslag } from "../oppslag";
import type { Filinfo } from "../typer";
import { AlleFiler, type Samtalefil, type Visresultat } from "./AlleFiler";
import { Faner, faneId, type Fanevisning } from "./Faner";
import { Filvisning } from "./Filvisning";
import { filfeiltekst } from "./hjelpere";
import { Kant } from "./Kant";
import { Mobilvisning } from "./Mobilvisning";
import {
  SKJERMGRENSE,
  aktiverFane,
  apneFane,
  beregnOppsett,
  fanenokkel,
  lagreBredde,
  lagreFaner,
  lesBredde,
  lesFaner,
  lukkFane as lukkFaneI,
  nyBredde,
  settPosisjon as settPosisjonI,
  type Fane,
  type Fanetilstand,
} from "./oppsett";

export type { Samtalefil } from "./AlleFiler";

/** En forespørsel om å vise en fil, eller «Alle filer» uten `fil`. `n` øker for hver, så samme fil kan vises igjen. */
export interface Visforesporsel {
  fil?: Filinfo;
  posisjon?: Posisjon;
  n: number;
}

export interface FilerPanelProps {
  oktId: string;
  arbeidsmappe: string;
  foresporsel: Visforesporsel | null;
  /** Mobil: stien fra adressen (`#/samtale/<id>/fil/<sti>`). "" er «Alle filer». Undefined utenfor mobil. */
  mobilSti?: string;
  iSamtalen: Samtalefil[];
  revisjon: number;
  filversjon: number;
  utvidet: boolean;
  settUtvidet(u: boolean): void;
  settVises(v: { rot: string; sti: string } | undefined): void;
  /** Lukker panelet (eller går tilbake til samtalen på mobil). */
  lukk(): void;
  /** Esc i fast kolonne: fokus tilbake dit filen ble åpnet fra. */
  fokusTilbake(): void;
  /** Mobil: vis en annen fil ("" er «Alle filer»). */
  mobilVelg(sti: string): void;
}

const TOM: Filtilstand = { status: "henter" };

/** Slår opp alle fanene og følger endringer. Fanen viser filen den fikk med seg til oppslaget har svart. */
function useFaneinfo(oktId: string, faner: Fane[], revisjon: number, fro: Map<string, Filinfo>) {
  const [svar, settSvar] = useState<Record<string, Filtilstand>>({});
  const signatur = faner.map((f) => `${fanenokkel(f)}\u0000${f.sti}`).join("\u0001");
  useEffect(() => {
    const av = faner.map((f) => {
      const n = fanenokkel(f);
      return oppslag.lytt(oktId, f.sti, (r) => settSvar((s) => ({ ...s, [n]: r.status === "klar" ? { status: "klar", info: r.info } : { status: "feil", feil: r.feil } })));
    });
    return () => av.forEach((x) => x());
    // faner leses gjennom signaturen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oktId, signatur]);
  const forrige = useRef(revisjon);
  useEffect(() => {
    if (forrige.current === revisjon) return;
    forrige.current = revisjon;
    for (const f of faner) oppslag.forny(oktId, f.sti);
    // Bare når revisjonen øker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revisjon]);
  return useCallback(
    (n: string): Filtilstand => {
      const s = svar[n];
      const f = fro.get(n);
      // Et svar uten kode (nettverket) er ikke bedre enn filen vi fikk med oss.
      if (s && !(s.status === "feil" && !s.feil && f)) return s;
      return f ? { status: "klar", info: f } : s ?? TOM;
    },
    [svar, fro],
  );
}

/** Måler vinduet og `.samtale` (forelderen til panelet). */
function useMal(ref: React.RefObject<HTMLElement | null>) {
  const [mal, settMal] = useState(() => ({ vindu: typeof window === "undefined" ? 1280 : window.innerWidth, samtale: 0 }));
  useLayoutEffect(() => {
    const forelder = ref.current?.parentElement;
    const mal = () => settMal((f) => {
      const ny = { vindu: window.innerWidth, samtale: forelder?.clientWidth ?? window.innerWidth };
      return f.vindu === ny.vindu && f.samtale === ny.samtale ? f : ny;
    });
    mal();
    const ro = forelder ? new ResizeObserver(mal) : undefined;
    if (forelder) ro!.observe(forelder);
    window.addEventListener("resize", mal);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", mal);
    };
  }, [ref]);
  return mal;
}

export default function FilerPanel(p: FilerPanelProps) {
  const { oktId, foresporsel, mobilSti, revisjon, utvidet, settUtvidet, settVises, lukk, fokusTilbake, mobilVelg } = p;
  const panelId = useId().replace(/:/g, "");
  const aside = useRef<HTMLElement>(null);
  const mal = useMal(aside);
  const [onsket, settOnsket] = useState<number | null>(lesBredde);
  const oppsett = beregnOppsett({ vindu: mal.vindu, samtale: mal.samtale || mal.vindu, onsket });
  const mobil = mobilSti !== undefined || oppsett.modus === "skjerm";
  const [tilstand, settTilstand] = useState<Fanetilstand>(() => lesFaner(oktId));
  const fro = useRef(new Map<string, Filinfo>()).current;
  const [froVersjon, settFroVersjon] = useState(0);
  const [fokus, settFokus] = useState(0);
  const sett = useRef<Record<string, string>>({});
  const sist = useRef<Record<string, Filinfo>>({});
  const [oppdatert, settOppdatert] = useState<string | null>(null);
  const [kunngjoring, settKunngjoring] = useState("");
  const kunngjort = useRef<Record<string, number>>({});

  // Fanene lagres per samtale.
  useEffect(() => {
    lagreFaner(oktId, tilstand);
  }, [oktId, tilstand]);

  const apne = useCallback((info: Filinfo, posisjon?: Posisjon, fokuser = true) => {
    const n = fanenokkel(info);
    fro.set(n, info);
    settFroVersjon((v) => v + 1);
    settTilstand((t) => apneFane(t, info, Date.now(), posisjon));
    if (fokuser) settFokus((f) => f + 1);
  }, [fro]);

  // Forespørsler fra samtalen (filkort, lenker, lysbildekort, Kontekst …).
  const sistN = useRef(0);
  useEffect(() => {
    if (!foresporsel || foresporsel.n === sistN.current) return;
    sistN.current = foresporsel.n;
    if (foresporsel.fil) apne(foresporsel.fil, foresporsel.posisjon);
    else {
      settTilstand((t) => aktiverFane(t, ""));
      settFokus((f) => f + 1);
    }
  }, [foresporsel, apne]);

  // Mobil: filen i adressen.
  useEffect(() => {
    if (mobilSti === undefined) return;
    if (mobilSti === "") {
      settTilstand((t) => aktiverFane(t, ""));
      return;
    }
    const finnes = tilstand.faner.find((f) => f.sti === mobilSti);
    if (finnes) {
      settTilstand((t) => aktiverFane(t, fanenokkel(finnes)));
      return;
    }
    let aktiv = true;
    void oppslag.slaOpp(oktId, mobilSti).then((r) => {
      if (aktiv && r.status === "klar") apne(r.info, undefined, false);
    });
    return () => {
      aktiv = false;
    };
    // Bare når adressen endres.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobilSti, oktId]);

  const tilstandFor = useFaneinfo(oktId, tilstand.faner, revisjon, fro);
  void froVersjon;
  const aktiv = tilstand.aktiv;
  const aktivFane = tilstand.faner.find((f) => fanenokkel(f) === aktiv);
  const aktivTilstand = aktivFane ? tilstandFor(aktiv) : undefined;
  const aktivInfo = aktivTilstand?.status === "klar" ? aktivTilstand.info : undefined;

  // «Oppdatert» på den aktive fanen, og den filen som vises (for «Vises» på kortene).
  useEffect(() => {
    if (!aktivInfo) return;
    const forrige = sett.current[aktiv];
    sett.current[aktiv] = aktivInfo.versjon;
    sist.current[aktiv] = aktivInfo;
    if (!forrige || forrige === aktivInfo.versjon) return;
    settOppdatert(aktiv);
    const t = setTimeout(() => settOppdatert((o) => (o === aktiv ? null : o)), 4000);
    // Skjermleser: høyst én gang per 10 sekunder per fil.
    const naa = Date.now();
    if (naa - (kunngjort.current[aktiv] ?? 0) > 10_000) {
      kunngjort.current[aktiv] = naa;
      settKunngjoring(`${visningsnavn(aktivInfo.navn)} er oppdatert`);
    }
    return () => clearTimeout(t);
  }, [aktiv, aktivInfo]);

  useEffect(() => {
    settVises(aktivFane ? { rot: aktivFane.rot, sti: aktivFane.sti } : undefined);
  }, [aktivFane, settVises]);
  useEffect(() => () => settVises(undefined), [settVises]);

  const faner: Fanevisning[] = tilstand.faner.map((f) => {
    const n = fanenokkel(f);
    const t = tilstandFor(n);
    const settV = sett.current[n];
    return { ...f, endret: n !== aktiv && !!t.info && !!settV && t.info.versjon !== settV };
  });

  const lukkFane = useCallback(
    (n: string) => {
      settTilstand((t) => lukkFaneI(t, n));
      fro.delete(n);
      delete sett.current[n];
      delete sist.current[n];
    },
    [fro],
  );
  const aktiver = useCallback((n: string) => settTilstand((t) => aktiverFane(t, n)), []);
  const settPosisjon = useCallback((p: Posisjon) => settTilstand((t) => (t.aktiv ? settPosisjonI(t, t.aktiv, p) : t)), []);

  // Kan filen ikke vises (for eksempel en hardlenke), får «Alle filer» feilen og viser den ved raden.
  const visSti = useCallback(
    async (sti: string): Promise<Visresultat> => {
      if (mobil) {
        mobilVelg(sti);
        return { vist: true };
      }
      const r = await oppslag.slaOpp(oktId, sti);
      if (r.status !== "klar") {
        settKunngjoring(`${visningsnavn(filnavn(sti))}: ${filfeiltekst(r.feil)}`);
        return { vist: false, feil: r.feil };
      }
      apne(r.info);
      return { vist: true };
    },
    [oktId, apne, mobil, mobilVelg],
  );

  // Esc. Menyer, lysboksen og dialoger tar Esc selv først.
  const flyter = oppsett.modus === "flytende" && !utvidet;
  useEffect(() => {
    const tast = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".modal-bakgrunn, .svar-lysboks")) return;
      const iPanelet = aside.current?.contains(document.activeElement);
      if (utvidet) settUtvidet(false);
      else if (mobil || flyter) lukk();
      else if (iPanelet) fokusTilbake();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
  }, [utvidet, mobil, flyter, settUtvidet, lukk, fokusTilbake]);

  // Flytende og mobil: «Spør Leiv» legger filen ved og går tilbake til samtalen, så skrivefeltet synes.
  useEffect(() => {
    if (!mobil && !flyter) return;
    const ved = () => lukk();
    window.addEventListener(LEGG_VED_HENDELSE, ved);
    return () => window.removeEventListener(LEGG_VED_HENDELSE, ved);
  }, [mobil, flyter, lukk]);

  // Når panelet flyter, får fanen fokus når det åpnes.
  useEffect(() => {
    if (flyter) requestAnimationFrame(() => aside.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true }));
    // Bare når panelet begynner å flyte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyter]);

  const bredde = utvidet || mobil ? undefined : oppsett.bredde;
  const smal = mobil || (!utvidet && oppsett.bredde < 520);
  const innhold =
    aktiv === "" || !aktivFane ? (
      <AlleFiler oktId={oktId} arbeidsmappe={p.arbeidsmappe} iSamtalen={p.iSamtalen} vis={visSti} versjon={p.filversjon + revisjon} />
    ) : (
      <Filvisning
        key={aktiv}
        oktId={oktId}
        arbeidsmappe={p.arbeidsmappe}
        tilstand={aktivTilstand ?? TOM}
        sist={sist.current[aktiv]}
        posisjon={tilstand.posisjon[aktiv] ?? {}}
        settPosisjon={settPosisjon}
        oppdatert={oppdatert === aktiv}
        smal={smal}
        mobil={mobil}
        lukkFane={() => {
          lukkFane(aktiv);
          if (mobil) lukk();
        }}
      />
    );

  const kunngjor = (
    <div className="skjult-tekst" aria-live="polite">
      {kunngjoring}
    </div>
  );

  if (mobil) {
    return (
      <aside ref={aside} className="fv-panel skjerm" aria-label="Filer">
        <Mobilvisning
          info={aktivInfo}
          navn={aktivFane ? visningsnavn(aktivInfo?.navn ?? filnavn(aktivFane.sti)) : "Alle filer"}
          faner={tilstand.faner}
          aktiv={aktiv}
          velg={(n) => mobilVelg(n === "" ? "" : tilstand.faner.find((f) => fanenokkel(f) === n)?.sti ?? "")}
          tilbake={lukk}
          lukkFil={() => {
            lukkFane(aktiv);
            lukk();
          }}
          oktId={oktId}
          arbeidsmappe={p.arbeidsmappe}
        >
          {innhold}
        </Mobilvisning>
        {kunngjor}
      </aside>
    );
  }

  return (
    <>
      {flyter && <div className="fv-bakgrunn" onClick={lukk} aria-hidden="true" />}
      <aside
        ref={aside}
        className={`fv-panel ${utvidet ? "utvidet" : oppsett.modus}`}
        style={bredde ? { width: bredde } : undefined}
        aria-label="Filer"
        data-modus={utvidet ? "utvidet" : oppsett.modus}
      >
        {oppsett.modus === "fast" && !utvidet && (
          <Kant
            bredde={oppsett.bredde}
            min={oppsett.min}
            maks={oppsett.maks}
            sett={(b, lagre) => {
              const ny = nyBredde(b, mal.samtale || mal.vindu);
              settOnsket(ny);
              if (lagre) lagreBredde(ny);
            }}
            tilbakestill={() => {
              settOnsket(null);
              lagreBredde(null);
            }}
          />
        )}
        <Faner
          panelId={panelId}
          faner={faner}
          aktiv={aktiv}
          aktiver={aktiver}
          lukkFane={lukkFane}
          utvidet={utvidet}
          settUtvidet={settUtvidet}
          lukk={lukk}
          fokus={fokus}
        />
        <div id={`${panelId}-innhold`} className="fv-fanepanel" role="tabpanel" aria-labelledby={faneId(panelId, aktivFane ? aktiv : "")}>
          {innhold}
        </div>
        {kunngjor}
      </aside>
    </>
  );
}

export { SKJERMGRENSE };
