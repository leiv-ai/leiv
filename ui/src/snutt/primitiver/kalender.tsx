/** @jsxRuntime automatic */
/* =====================================================================
   kalender: uke- eller dagvisning. Leiv leser kalendere, men filmene viser aldri at Leiv lager avtaler.

   Ankere: avtale:N, dag:N, ledig:N, periode (N fra 0).
   Animasjoner: avtalene tones inn med 0,05 s mellom. Uthevet avtale får ring og løftes 2 sp.
   Ledig tid: stiplet ramme i --marine-500 tones inn. Periode: en 6 sp strek i --marine-500 fyller dagene lineært over
   `varighet` (standard 1,6 s), med teksten over. Nålinjen er --marine-500 (ikke rød: rødt betyr «trenger deg»).
   ===================================================================== */

import type { Kalender, Sek } from "../format";
import { registrer, type Primitiv } from "../primitiv";
import { settKlasse, settStil } from "../stil";
import { clamp, kurve, seg } from "../tid";
import { type N, tall } from "./dokument";

/** «10.20» eller «10:20» → 10,333 timer. */
export function klokke(s: string): number {
  const m = /^(\d{1,2})(?:[.:](\d{2}))?$/.exec(s.trim());
  if (!m) return NaN;
  return Number(m[1]) + Number(m[2] ?? 0) / 60;
}

const kalender: Primitiv<Kalender> = {
  type: "kalender",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const dag = e.visning === "dag";
    const dager = dag ? e.dager.slice(0, 1) : e.dager;
    const nDager = Math.max(1, dager.length);
    const fraKl = e.fraKl ?? 8;
    const tilKl = Math.max(fraKl + 1, e.tilKl ?? 16);
    const pst = (kl: number) => `${((clamp(kl, fraKl, tilKl) - fraKl) / (tilKl - fraKl)) * 100}%`;
    const timer = Array.from({ length: tilKl - fraKl + 1 }, (_, i) => fraKl + i);
    const sjekk = (hva: string, d: number, start: string, slutt: string) => {
      if (!(d >= 0 && d < nDager)) k.meld(`${hva}: dag ${d} finnes ikke (kalenderen har ${nDager} dager, første er 0).`);
      if (!(klokke(start) < klokke(slutt))) k.meld(`${hva}: «${start}–${slutt}» er ikke et gyldig tidsrom.`);
    };
    e.avtaler.forEach((x, i) => sjekk(`Avtale ${i}`, x.dag, x.start, x.slutt));
    (e.ledig ?? []).forEach((x, i) => sjekk(`Ledig tid ${i}`, x.dag, x.start, x.slutt));

    const avtaler: N[] = [];
    const ledige: N[] = [];
    let strek: N = null;
    let periodetekst: N = null;
    const kort = (start: string, slutt: string) => klokke(slutt) - klokke(start) < 0.75;
    const tidsrom = (start: string, slutt: string) => `${start.replace(":", ".")}–${slutt.replace(":", ".")}`;
    const p = e.periode;
    return {
      node: (
        <div className={`sn-kal${dag ? " dag" : ""}`} style={{ ["--n" as string]: nDager }}>
          <div className="sn-kal-hode">
            <span className="sn-kal-hjorne" />
            {dager.map((d, i) => (
              <span key={i} className="sn-kal-dagnavn sn-linje" {...a(`dag:${i}`)}>
                {d}
              </span>
            ))}
          </div>
          {p && (
            <div className="sn-kal-periode">
              <span className="sn-kal-hjorne" />
              <span className="sn-kal-periodeplass" style={{ gridColumn: `${clamp(p.fraDag, 0, nDager - 1) + 2} / ${clamp(p.tilDag, 0, nDager - 1) + 3}` }} {...a("periode")}>
                <span className="sn-kal-periodetekst sn-linje" ref={(el) => void (periodetekst = el)}>
                  {p.tekst}
                </span>
                <span className="sn-kal-strek" ref={(el) => void (strek = el)} />
              </span>
            </div>
          )}
          <div className="sn-kal-rutenett">
            <div className="sn-kal-timer">
              {timer.map((h) => (
                <span key={h} className="sn-kal-time" style={{ top: pst(h) }}>
                  {String(h).padStart(2, "0")}
                </span>
              ))}
            </div>
            <div className="sn-kal-dager">
              {timer.map((h) => (
                <i key={h} className="sn-kal-linje" style={{ top: pst(h) }} />
              ))}
              {dager.map((_, i) => (
                <div key={i} className="sn-kal-dag">
                  {e.avtaler.map((x, j) =>
                    x.dag !== i ? null : (
                      <span
                        key={j}
                        className={`sn-kal-avtale${kort(x.start, x.slutt) ? " kortvarig" : ""}`}
                        style={{ top: pst(klokke(x.start)), height: `calc(${pst(klokke(x.slutt))} - ${pst(klokke(x.start))})` }}
                        {...a(`avtale:${j}`, (el) => (avtaler[j] = el))}
                      >
                        <span className="sn-kal-tittel">{x.tittel}</span>
                        {!kort(x.start, x.slutt) && (
                          <span className="sn-kal-tid">
                            {tidsrom(x.start, x.slutt)}
                            {x.sted ? ` · ${x.sted}` : ""}
                          </span>
                        )}
                      </span>
                    ),
                  )}
                  {(e.ledig ?? []).map((x, j) =>
                    x.dag !== i ? null : (
                      <span
                        key={`l${j}`}
                        className="sn-kal-ledig"
                        style={{ top: pst(klokke(x.start)), height: `calc(${pst(klokke(x.slutt))} - ${pst(klokke(x.start))})` }}
                        {...a(`ledig:${j}`, (el) => (ledige[j] = el))}
                      >
                        <span className="sn-kal-tid">{tidsrom(x.start, x.slutt)}</span>
                      </span>
                    ),
                  )}
                </div>
              ))}
              {e.naa && Number.isFinite(klokke(e.naa)) && (
                <span className="sn-kal-naa" style={{ top: pst(klokke(e.naa)) }}>
                  <i />
                </span>
              )}
            </div>
          </div>
        </div>
      ),
      tegn(lokalT: Sek, tk) {
        const t = lokalT;
        const fra = e.fra ?? 0;
        e.avtaler.forEach((x, j) => {
          const t0 = x.t ?? fra + 0.2 + j * 0.05;
          const el = avtaler[j];
          settStil(el, "opacity", tall(kurve("sine", seg(t, t0, t0 + 0.25))));
          let u = 0;
          for (const h of e.uthev ?? []) {
            if (h.avtale !== j) continue;
            const inn = seg(t, h.t, h.t + 0.3);
            const ut = h.til !== undefined ? seg(t, h.til, h.til + 0.3) : 0;
            u = Math.max(u, Math.min(kurve("ut", inn), 1 - ut));
          }
          settKlasse(el, "uthevet", u > 0);
          settStil(el, "--sn-p", u.toFixed(3));
          settStil(el, "transform", u > 0 && !tk.redusert ? `translateY(${(-2 * u).toFixed(2)}px)` : "none");
        });
        (e.ledig ?? []).forEach((x, j) => {
          const t0 = x.t ?? fra;
          settStil(ledige[j], "opacity", tall(kurve("sine", seg(t, t0, t0 + 0.35))));
        });
        if (p) {
          const q = seg(t, p.t, p.t + (p.varighet ?? 1.6));
          settStil(strek, "transform", `scaleX(${q.toFixed(4)})`);
          settStil(strek, "opacity", t >= p.t ? "1" : "0");
          settStil(periodetekst, "opacity", tall(kurve("sine", seg(t, p.t, p.t + 0.35))));
        }
      },
    };
  },
  tekster: () => [],
};

registrer(kalender);
