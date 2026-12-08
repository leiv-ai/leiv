/** @jsxRuntime automatic */
/* =====================================================================
   Forfattervisningen: #/kurs/snutt/<id> i utvikling, eller med ?forfatter.
   Scenen i full bredde, en finmasket tidslinje (0,01 s) med tidsavlesning, og brytere for rutenett
   (plassene og bildetekstsonen), ankere (rammer med navn ved gjeldende tid), tema, smal og redusert.
   Valideringsfeil og motorens feil står ved siden av, og klikk på en feil hopper til tidspunktet.
   Filmen hentes på nytt når vinduet får fokus, og hvert 2. sekund i utvikling (serveren leser fila hver gang).
   Måler også hvor lenge tegn(t) tar (målet er en median på høyst 3 ms).
   ===================================================================== */

import "../stiler/snutt.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { kallApi } from "../api";
import { Bryter } from "../komponenter/Felles";
import { IkonHoyre, IkonPause, IkonSpill, IkonVenstre } from "../komponenter/Ikoner";
import { meldingTilTekst, PLASSER, valider, type Snutt, type Valideringsresultat } from "./format";
import { lagMotor, type Funn, type Motor } from "./motor";
import { lastPrimitiver } from "./primitiver/index";
import { BILDETEKSTSONE, SIKKER_SONE } from "./regioner";
import { clamp, kapittelVed, scenetider, sceneVed } from "./tid";
import { klokkeslett } from "./tekstspor";import { ankerRekt } from "./ankerrekt";


/** «1:05,24» */
const fintid = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0").replace(".", ",")}`;
};
const ms = (x: number) => `${x.toFixed(2).replace(".", ",")} ms`;

interface Ankerboks {
  navn: string;
  element: boolean;
  x: number;
  y: number;
  b: number;
  h: number;
}

interface Linje {
  niva: "feil" | "advarsel" | "mangler";
  tekst: string;
  t?: number;
}

/** Tiden en valideringsmelding gjelder: starten av scenen, pluss elementets `fra`. */
function tidForSti(snutt: Snutt, sti: string): number | undefined {
  const m = /^scener\[(\d+)\](?:\.elementer\[(\d+)\])?/.exec(sti);
  if (!m) return undefined;
  const tider = scenetider(snutt.scener);
  const i = Number(m[1]);
  if (!tider[i]) return undefined;
  const e = m[2] !== undefined ? (snutt.scener[i]?.elementer?.[Number(m[2])] as { fra?: number } | undefined) : undefined;
  return tider[i].start + (typeof e?.fra === "number" ? e.fra : 0);
}

/** Ankerne og elementene som vises i scenen nå, i scenepunkter. */
function finnAnkere(scene: HTMLElement): Ankerboks[] {
  const o = scene.getBoundingClientRect();
  const skala = o.width / 1920 || 1;
  const ut: Ankerboks[] = [];
  for (const lag of scene.querySelectorAll<HTMLElement>(".sn-scenelag")) {
    if (lag.style.display === "none") continue;
    for (const el of lag.querySelectorAll<HTMLElement | SVGElement>("[data-anker], .sn-el[data-el]")) {
      const r = ankerRekt(el);
      if (r.width < 1 && r.height < 1) continue;
      const lokal = el.getAttribute("data-anker");
      const eier = (lokal ? el.parentElement?.closest(".sn-el[data-el]") : el) as HTMLElement | null;
      const id = eier?.getAttribute("data-el") ?? "";
      const navn = lokal ? `${id}.${lokal}` : id;
      if (el.classList.contains("sn-regi-el")) continue;
      ut.push({ navn, element: !lokal, x: (r.left - o.left) / skala, y: (r.top - o.top) / skala, b: r.width / skala, h: r.height / skala });
      if (ut.length > 400) return ut;
    }
  }
  return ut;
}

export default function Forfattervisning({ id, snutt: gitt }: { id: string; snutt?: Snutt }) {
  const [kilde, settKilde] = useState<{ tekst: string; snutt: Snutt } | null>(() => (gitt ? { tekst: JSON.stringify(gitt), snutt: gitt } : null));
  const [hentefeil, settHentefeil] = useState("");
  const [rutenett, settRutenett] = useState(false);
  const [visAnkere, settVisAnkere] = useState(false);
  const [mork, settMork] = useState(() => document.documentElement.dataset.tema === "mork" || (!document.documentElement.dataset.tema && matchMedia("(prefers-color-scheme: dark)").matches));
  const [smal, settSmal] = useState(false);
  const [redusert, settRedusert] = useState(false);
  const [spiller, settSpiller] = useState(false);
  const [funn, settFunn] = useState<Funn[]>([]);
  const [ankere, settAnkere] = useState<Ankerboks[]>([]);
  const [tekst, settTekst] = useState<string | null>(null);
  const [maaling, settMaaling] = useState<{ median: number; p95: number; n: number } | null>(null);
  const [bygget, settBygget] = useState(0);

  const sceneEl = useRef<HTMLDivElement>(null);
  const ramme = useRef<HTMLDivElement>(null);
  const glider = useRef<HTMLInputElement>(null);
  const tidEl = useRef<HTMLSpanElement>(null);
  const motorRef = useRef<Motor | null>(null);
  const infoEl = useRef<HTMLSpanElement>(null);
  const klokke = useRef({ t: 0, t0: 0, start: 0, raf: 0, spiller: false, tider: [] as number[], sisteAnker: 0 });
  const visAnkereRef = useRef(visAnkere);
  visAnkereRef.current = visAnkere;

  const snutt = kilde?.snutt ?? null;
  const snuttRef = useRef(snutt);
  snuttRef.current = snutt;
  const v = snutt?.varighet ?? 0;
  const validering: Valideringsresultat | null = useMemo(() => (kilde ? valider(kilde.tekst, { filnavn: `kurs/snutter/${id}.json` }) : null), [kilde, id]);

  /* ----- Henting: på nytt ved fokus, og hvert 2. sekund i utvikling ----- */

  useEffect(() => {
    if (gitt) return;
    let aktiv = true;
    const hent = async () => {
      try {
        const r = await kallApi(`/kurs/snutter/${encodeURIComponent(id)}`);
        if (!r.ok) throw new Error(r.status === 404 ? `Fant ikke kurs/snutter/${id}.json.` : `Filmen kunne ikke lastes (${r.status}).`);
        const t = await r.text();
        if (!aktiv) return;
        settHentefeil("");
        settKilde((k) => {
          if (k?.tekst === t) return k;
          try {
            return { tekst: t, snutt: JSON.parse(t) as Snutt };
          } catch {
            settHentefeil("Fila er ikke gyldig JSON.");
            return k;
          }
        });
      } catch (e) {
        if (aktiv) settHentefeil((e as Error).message);
      }
    };
    void hent();
    const fokus = () => void hent();
    window.addEventListener("focus", fokus);
    const tidtaker = import.meta.env.DEV ? setInterval(hent, 2000) : undefined;
    return () => {
      aktiv = false;
      window.removeEventListener("focus", fokus);
      clearInterval(tidtaker);
    };
  }, [id, gitt]);

  /* ----- Tegning ----- */

  const oppdaterAnkere = useCallback(() => {
    if (sceneEl.current) settAnkere(finnAnkere(sceneEl.current));
  }, []);

  const tegn = useCallback(
    (tt: number) => {
      const m = motorRef.current;
      const k = klokke.current;
      const t = clamp(tt, 0, v);
      k.t = t;
      if (!m) return;
      const for_ = performance.now();
      m.tegn(t);
      const tid = performance.now() - for_;
      k.tider.push(tid);
      if (k.tider.length > 240) k.tider.shift();
      if (glider.current) glider.current.value = String(t);
      if (tidEl.current) tidEl.current.textContent = `${fintid(t)} / ${fintid(v)}`;
      if (infoEl.current && snuttRef.current) {
        const s = snuttRef.current;
        infoEl.current.textContent = `Kapittel ${kapittelVed(s.kapitler, t) + 1} · scene ${s.scener[sceneVed(scenetider(s.scener), t)]?.id ?? ""}`;
      }
    },
    [v],
  );

  const stopp = useCallback(() => {
    const k = klokke.current;
    k.spiller = false;
    cancelAnimationFrame(k.raf);
    settSpiller(false);
  }, []);

  const loop = useCallback(
    (na: number) => {
      const k = klokke.current;
      if (!k.spiller) return;
      const t = k.t0 + Math.max(0, na - k.start) / 1000;
      if (t >= v) {
        tegn(v);
        stopp();
        oppdaterAnkere();
        return;
      }
      tegn(t);
      if (na - k.sisteAnker > 250) {
        k.sisteAnker = na;
        if (visAnkereRef.current) oppdaterAnkere();
      }
      k.raf = requestAnimationFrame(loop);
    },
    [v, tegn, stopp, oppdaterAnkere],
  );
  const spill = () => {
    const k = klokke.current;
    if (k.spiller) {
      stopp();
      oppdaterAnkere();
      return;
    }
    if (k.t >= v - 0.01) k.t = 0;
    k.t0 = k.t;
    k.start = performance.now();
    k.spiller = true;
    settSpiller(true);
    k.raf = requestAnimationFrame(loop);
  };

  const hopp = useCallback(
    (t: number) => {
      const k = klokke.current;
      if (k.spiller) {
        k.t0 = clamp(t, 0, v);
        k.start = performance.now();
      }
      tegn(t);
      if (!k.spiller) oppdaterAnkere();
    },
    [v, tegn, oppdaterAnkere],
  );

  /* ----- Motoren: bygges på nytt når fila endres ----- */

  useEffect(() => {
    if (!snutt) return;
    let avbrutt = false;
    let m: Motor | null = null;
    // Alle primitivene lastes først (de ligger i egne biter), så bygges motoren etter Reacts commit.
    void lastPrimitiver().then(() => queueMicrotask(() => {
      if (avbrutt || !sceneEl.current) return;
      try {
        m = lagMotor(snutt, sceneEl.current, { modus: "forfatter", smal, redusert });
      } catch (e) {
        settHentefeil(`Motoren kunne ikke bygge filmen: ${(e as Error).message}`);
        return;
      }
      motorRef.current = m;
      klokke.current.tider = [];
      m.vedTekst(settTekst);
      tegn(klokke.current.t);
      m.klar.then(() => {
        if (avbrutt) return;
        tegn(klokke.current.t);
        settFunn(m!.funn.slice());
        settBygget((n) => n + 1);
        oppdaterAnkere();
      });
    }));
    return () => {
      avbrutt = true;
      m?.fjern();
      motorRef.current = null;
    };
    // smal og redusert settes med settValg (under), ikke ved ny bygging.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snutt]);

  useEffect(() => {
    motorRef.current?.settValg({ smal, redusert });
    oppdaterAnkere();
  }, [smal, redusert, bygget, oppdaterAnkere]);

  useEffect(() => {
    if (visAnkere) oppdaterAnkere();
  }, [visAnkere, oppdaterAnkere]);

  // Ytelsen: median og p95 av de siste tegn()-kallene, oppdatert hvert sekund.
  useEffect(() => {
    const t = setInterval(() => {
      const x = klokke.current.tider.slice().sort((a, b) => a - b);
      if (x.length) settMaaling({ median: x[Math.floor(x.length / 2)], p95: x[Math.min(x.length - 1, Math.floor(x.length * 0.95))], n: x.length });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  /* ----- Tema: hele appen bytter mens visningen er åpen, og settes tilbake når du går ----- */

  const opprinneligTema = useRef(document.documentElement.dataset.tema);
  useEffect(() => {
    document.documentElement.dataset.tema = mork ? "mork" : "lys";
  }, [mork]);
  useEffect(
    () => () => {
      const o = opprinneligTema.current;
      if (o) document.documentElement.dataset.tema = o;
      else delete document.documentElement.dataset.tema;
    },
    [],
  );

  /* ----- Skala ----- */

  useLayoutEffect(() => {
    const r = ramme.current;
    if (!r) return;
    const mal = () => {
      sceneEl.current?.style.setProperty("--sn-skala", String(r.clientWidth / 1920 || 0));
      if (visAnkereRef.current) oppdaterAnkere();
    };
    mal();
    const ro = new ResizeObserver(mal);
    ro.observe(r);
    return () => ro.disconnect();
  }, [kilde !== null, oppdaterAnkere]);

  useEffect(() => () => cancelAnimationFrame(klokke.current.raf), []);

  /* ----- Lister ----- */

  const linjer: Linje[] = useMemo(() => {
    if (!snutt || !validering) return [];
    const ut: Linje[] = [];
    for (const f of funn) ut.push({ niva: f.niva === "feil" ? "feil" : "mangler", tekst: f.tekst, t: f.t });
    for (const f of validering.feil) ut.push({ niva: "feil", tekst: meldingTilTekst(f), t: tidForSti(snutt, f.sti) });
    for (const f of validering.advarsler) ut.push({ niva: "advarsel", tekst: meldingTilTekst(f), t: tidForSti(snutt, f.sti) });
    return ut;
  }, [snutt, validering, funn]);

  if (!snutt) {
    return (
      <div className="side sn-fv-side">
        <div className="sn-fv">
          <p className="sn-fv-melding">{hentefeil || "Laster filmen …"}</p>
        </div>
      </div>
    );
  }

  const antall = { feil: linjer.filter((l) => l.niva === "feil").length, advarsler: linjer.filter((l) => l.niva === "advarsel").length };
  const tider = scenetider(snutt.scener);

  return (
    <div className="side sn-fv-side">
      <div className="sn-fv">
        <div className="sn-fv-topp">
          <a className="knapp tekst liten sn-fv-tilbake" href="#/kurs">
            <IkonVenstre str={16} /> Lær
          </a>
          <div className="sn-fv-tittel">
            <h1>{snutt.tittel}</h1>
            <p>
              <code>kurs/snutter/{id}.json</code> · {klokkeslett(v)} · {snutt.kapitler.length} kapitler · {snutt.scener.length} scener
              {hentefeil && <span className="sn-fv-hentefeil"> · {hentefeil}</span>}
            </p>
          </div>
          <div className="sn-fv-brytere">
            {(
              [
                ["Rutenett", rutenett, settRutenett, "Plassene og bildetekstsonen"],
                ["Ankere", visAnkere, settVisAnkere, "Rammer med navn ved gjeldende tid"],
                ["Mørkt tema", mork, settMork, "Bytter tema i hele Leiv mens visningen er åpen"],
                ["Smal", smal, settSmal, "Spilleren under 560 px: bildeteksten under bildet"],
                ["Redusert", redusert, settRedusert, "Redusert bevegelse: ingen glid, og kameraet hopper"],
              ] as const
            ).map(([navn, pa, sett, title]) => (
              <label key={navn} className="sn-fv-bryter" title={title}>
                <Bryter pa={pa} endre={sett} etikett={navn} />
                <span>{navn}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="sn-fv-hoved">
          <div className="sn-fv-venstre">
            <div className={`sn-fv-flate${smal ? " smal" : ""}`}>
              <div className="sn-fv-ramme" ref={ramme} onClick={spill}>
                <div className="sn-scene" ref={sceneEl} aria-hidden="true" inert />
                {rutenett && (
                  <svg className="sn-fv-lag rutenett" viewBox="0 0 1920 1080" aria-hidden="true">
                    <rect className="sone" x={BILDETEKSTSONE[0]} y={BILDETEKSTSONE[1]} width={BILDETEKSTSONE[2]} height={BILDETEKSTSONE[3]} />
                    <rect className="sikker" x={SIKKER_SONE[0]} y={SIKKER_SONE[1]} width={SIKKER_SONE[2]} height={SIKKER_SONE[3]} />
                    {Object.entries(PLASSER).map(([navn, b]) => (
                      <g key={navn}>
                        <rect x={b[0]} y={b[1]} width={b[2]} height={b[3]} />
                        <text x={b[0] + 10} y={b[1] + 28}>
                          {navn}
                        </text>
                      </g>
                    ))}
                    <text className="sone-tekst" x={BILDETEKSTSONE[0] + 16} y={BILDETEKSTSONE[1] + 30}>
                      bildetekstsonen
                    </text>
                  </svg>
                )}
                {visAnkere && (
                  <svg className="sn-fv-lag ankere" viewBox="0 0 1920 1080" aria-hidden="true">
                    {ankere.map((a, i) => (
                      <g key={i} className={a.element ? "element" : "anker"}>
                        <rect x={a.x} y={a.y} width={a.b} height={a.h} />
                        <text x={a.x + 4} y={Math.max(18, a.y - 6)}>
                          {a.navn}
                        </text>
                      </g>
                    ))}
                  </svg>
                )}
              </div>
              {smal && (
                <div className="sn-tekstlinje">
                  <span key={tekst ?? ""}>{tekst ?? ""}</span>
                </div>
              )}
            </div>

            <div className="sn-fv-kontroller">
              <button type="button" className="knapp tekst ikonknapp" aria-label={spiller ? "Pause" : "Spill av"} title={spiller ? "Pause" : "Spill av"} onClick={spill}>
                {spiller ? <IkonPause /> : <IkonSpill />}
              </button>
              <button type="button" className="knapp tekst ikonknapp liten" aria-label="Ett bilde tilbake" title="Ett bilde tilbake (1/30 s)" onClick={() => hopp(klokke.current.t - 1 / 30)}>
                <IkonVenstre str={16} />
              </button>
              <button type="button" className="knapp tekst ikonknapp liten" aria-label="Ett bilde fram" title="Ett bilde fram (1/30 s)" onClick={() => hopp(klokke.current.t + 1 / 30)}>
                <IkonHoyre str={16} />
              </button>
              <input
                ref={glider}
                className="sn-fv-glider"
                type="range"
                min={0}
                max={v}
                step={0.01}
                defaultValue={0}
                aria-label="Tid"
                onChange={(e) => hopp(Number(e.target.value))}
              />
              <span className="sn-fv-tid tall" ref={tidEl}>
                {`${fintid(0)} / ${fintid(v)}`}
              </span>
            </div>

            <div className="sn-fv-merker">
              <span className="sn-fv-merketittel">Kapitler</span>
              {snutt.kapitler.map((k, i) => (
                <button key={i} type="button" className="knapp liten" onClick={() => hopp(k.start)} title={`Stillbilde ${k.stillbilde !== undefined ? fintid(k.stillbilde) : "standard"}`}>
                  {i + 1} · {k.tittel} <span className="tall">{klokkeslett(k.start)}</span>
                </button>
              ))}
            </div>
            <div className="sn-fv-merker">
              <span className="sn-fv-merketittel">Scener</span>
              {snutt.scener.map((s, i) => (
                <button key={i} type="button" className="knapp liten tekst" onClick={() => hopp(tider[i].start)} title={`${fintid(tider[i].start)}–${fintid(tider[i].slutt)}`}>
                  <code>{s.id}</code>
                </button>
              ))}
            </div>
            <p className="sn-fv-maaling">
              {maaling ? `tegn(t): ${ms(maaling.median)} median · ${ms(maaling.p95)} p95 (${maaling.n} bilder)` : "tegn(t): spill av for å måle"}
              {" · "}
              <span ref={infoEl} />
            </p>
          </div>

          <aside className="sn-fv-feil" aria-label="Feil og advarsler">
            <h2>
              {antall.feil ? `${antall.feil} feil` : "Ingen feil"}
              {antall.advarsler ? ` · ${antall.advarsler} advarsler` : ""}
            </h2>
            {linjer.length === 0 ? (
              <p className="sn-fv-ok">valider() og motoren fant ingenting.</p>
            ) : (
              <ul>
                {linjer.map((l, i) => (
                  <li key={i} className={l.niva}>
                    {l.t !== undefined ? (
                      <button type="button" className="knapp lenke tall" onClick={() => hopp(l.t!)}>
                        {fintid(l.t)}
                      </button>
                    ) : (
                      <span className="sn-fv-ingentid">–</span>
                    )}
                    <span>{l.tekst}</span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
