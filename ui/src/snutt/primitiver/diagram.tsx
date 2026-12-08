/** @jsxRuntime automatic */
/* =====================================================================
   diagram: søyle, liggende søyle, linje og spredning. SVG regnet ut på forhånd i sp (ingen layoutlesing).

   Ankere: plott, akse, kategori:N, soyle:N (serie 1) og soyle:S:N, punkt:S:N (linje), punkt:N (spredning).
   Animasjoner: akser og rutenett tones inn (0,3 s). Søylene vokser fra 0 (0,6 s utmyk,
   0,08 s mellom). Linjer tegnes (0,9 s sine). Spredning: punktene tegnes ett og ett (0,02 s mellom, pop).
   Verdietikettene teller opp. Uthev: de andre dempes til 35 %, og den uthevede får etikett i --tekst.
   Farger: serie 1 --marine-500, serie 2 --linje-kontroll, rutenett --linje, akseetiketter --dempet.
   Ingen forklaringsboks, ingen nordlys og aldri rødt.
   ===================================================================== */

import type { ReactNode } from "react";
import type { Diagram, Fargerolle } from "../format";
import { plassBoks } from "../regler";
import { registrer, type Primitiv } from "../primitiv";
import { settKlasse, settStil, settTekst } from "../stil";
import { clamp, kurve, seg } from "../tid";
import { type N, tall } from "./dokument";
import { formaterTall } from "./regneark";

/** Et pent steg (1, 2, 2,5 eller 5 × 10^k) for omtrent `antall` intervaller. */
export function pentSteg(spenn: number, antall = 5): number {
  if (!(spenn > 0)) return 1;
  const r = spenn / antall;
  const p = 10 ** Math.floor(Math.log10(r));
  const m = r / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
/** Aksen: min, maks og steg (søyler starter alltid på 0). */
export function akse(verdier: number[], valg: { min?: number; max?: number; steg?: number } = {}, fraNull = true) {
  const lav = Math.min(...verdier, fraNull ? 0 : Infinity);
  const hoy = Math.max(...verdier, 0);
  let min = valg.min ?? (fraNull ? Math.min(0, lav) : lav);
  if (fraNull && min > 0) min = 0;
  const steg = valg.steg ?? pentSteg((valg.max ?? hoy) - min);
  const max = valg.max ?? Math.ceil(hoy / steg - 1e-9) * steg;
  if (!fraNull && valg.min === undefined) min = Math.floor(lav / steg + 1e-9) * steg;
  return { min, max: max > min ? max : min + steg, steg };
}

const FARGE: Record<Fargerolle, string> = { primar: "f-s1", dempet: "f-s2", ok: "f-ok", varsel: "f-varsel", signal: "f-s1" };
const tegnbredde = (s: string, str: number) => Array.from(s).length * str * 0.56;

const diagram: Primitiv<Diagram> = {
  type: "diagram",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "midt" },
  bygg(e, k) {
    const a = k.ankerProps;
    const [, , bb, bh] = plassBoks(e.plass ?? "midt");
    const W = Math.max(320, bb - 80);
    const H = Math.max(240, bh - 80 - (e.tittel ? 64 : 0));
    const d = e.desimaler ?? 0;
    const enhet = e.enhet === "%" ? " %" : (e.enhet ?? "");
    const fmt = (v: number) => `${formaterTall(v, d)}${enhet}`;
    const kategorier = e.kategorier ?? [];
    const serier = (e.serier ?? []).slice(0, 2);
    if ((e.serier?.length ?? 0) > 2) k.meld("Diagrammet viser høyst 2 serier.");
    for (const s of serier) if (s.farge === "signal") k.meld(`Serien «${s.navn}» bruker «signal». Rødt brukes aldri i diagrammer.`);
    const variant = e.variant;
    const tegnT = e.tegn?.t ?? (e.fra ?? 0) + 0.3;
    const skala = (e.tegn?.varighet ?? 0.9) / 0.9;
    const etikett = e.verdietiketter ?? false;
    const FS = 20; // akseetiketter
    const KS = 22; // kategorier og verdietiketter

    // Elementer vi tegner i tegn().
    const stolper: { el: N; lapp: N; serie: number; i: number; v: number }[] = [];
    const punkter: { el: N; serie: number; i: number; t0: number }[] = [];
    const linjer: { el: N; serie: number }[] = [];
    const katEl: N[] = [];
    let akseEl: N = null;

    let innhold: ReactNode = null;
    let plott = { x: 0, y: 0, w: W, h: H };

    if (variant === "spredning") {
      const p = e.punkter ?? [];
      if (!p.length) k.meld("Spredning uten punkter.");
      const ax = akse(p.map((x) => x[0]), e.kategoriakse ?? {}, false);
      const ay = akse(p.map((x) => x[1]), e.verdiakse ?? {}, false);
      const yTicks = Array.from({ length: Math.round((ay.max - ay.min) / ay.steg) + 1 }, (_, i) => ay.min + i * ay.steg);
      const xTicks = Array.from({ length: Math.round((ax.max - ax.min) / ax.steg) + 1 }, (_, i) => ax.min + i * ax.steg);
      const venstre = Math.max(...yTicks.map((v) => tegnbredde(formaterTall(v, d), FS))) + 20 + (e.verdiakse?.tittel ? 36 : 0);
      const bunn = 40 + (e.kategoriakse?.tittel ? 40 : 0);
      plott = { x: venstre, y: 16, w: W - venstre - 24, h: H - 16 - bunn };
      const X = (v: number) => plott.x + ((v - ax.min) / (ax.max - ax.min)) * plott.w;
      const Y = (v: number) => plott.y + plott.h - ((v - ay.min) / (ay.max - ay.min)) * plott.h;
      innhold = (
        <>
          <g className="sn-di-akse" {...a("akse", (el) => (akseEl = el))}>
            {yTicks.map((v, i) => (
              <g key={`y${i}`}>
                <line className="sn-di-rutenett" x1={plott.x} x2={plott.x + plott.w} y1={Y(v)} y2={Y(v)} />
                <text className="sn-di-tick" x={plott.x - 12} y={Y(v) + 7} textAnchor="end">
                  {formaterTall(v, ay.steg % 1 ? 1 : 0)}
                </text>
              </g>
            ))}
            {xTicks.map((v, i) => (
              <text key={`x${i}`} className="sn-di-tick" x={X(v)} y={plott.y + plott.h + 30} textAnchor="middle">
                {formaterTall(v, ax.steg % 1 ? 1 : 0)}
              </text>
            ))}
            <line className="sn-di-grunnlinje" x1={plott.x} x2={plott.x + plott.w} y1={plott.y + plott.h} y2={plott.y + plott.h} />
            {e.kategoriakse?.tittel && (
              <text className="sn-di-aksetittel" x={plott.x + plott.w / 2} y={H - 6} textAnchor="middle">
                {e.kategoriakse.tittel}
              </text>
            )}
            {e.verdiakse?.tittel && (
              <text className="sn-di-aksetittel" transform={`translate(22 ${plott.y + plott.h / 2}) rotate(-90)`} textAnchor="middle">
                {e.verdiakse.tittel}
              </text>
            )}
          </g>
          {p.map((x, i) => {
            const rad = { el: null as N, serie: 0, i, t0: tegnT + 0.3 * skala + i * 0.02 };
            punkter.push(rad);
            return <circle key={i} className="sn-di-punkt f-s1" cx={X(x[0])} cy={Y(x[1])} r={7} {...a(`punkt:${i}`, (el) => (rad.el = el))} />;
          })}
        </>
      );
    } else {
      const alle = serier.flatMap((s) => s.verdier);
      if (!alle.length) k.meld("Diagrammet har ingen verdier.");
      for (const s of serier) if (s.verdier.length !== kategorier.length) k.meld(`Serien «${s.navn}» har ${s.verdier.length} verdier, men diagrammet har ${kategorier.length} kategorier.`);
      const ak = akse(alle.length ? alle : [0], e.verdiakse ?? {}, variant !== "linje" || (e.verdiakse?.min ?? 0) === 0);
      const ticks = Array.from({ length: Math.round((ak.max - ak.min) / ak.steg) + 1 }, (_, i) => ak.min + i * ak.steg);
      const tickTekst = (v: number) => `${formaterTall(v, ak.steg % 1 ? (ak.steg % 0.5 ? 2 : 1) : 0)}${enhet}`;
      const nokkel = serier.length > 1;
      const toppNokkel = nokkel && variant !== "linje" ? 40 : 0;
      if (variant === "liggendeSoyle") {
        const venstre = Math.min(W * 0.42, Math.max(...kategorier.map((c) => tegnbredde(c, KS))) + 28);
        const hoyre = etikett ? Math.max(...alle.map((v) => tegnbredde(fmt(v), KS))) + 24 : 24;
        const bunn = 40 + (e.verdiakse?.tittel ? 40 : 0);
        plott = { x: venstre, y: 8 + toppNokkel, w: W - venstre - hoyre, h: H - 8 - toppNokkel - bunn };
        const X = (v: number) => plott.x + ((v - ak.min) / (ak.max - ak.min)) * plott.w;
        const band = plott.h / Math.max(1, kategorier.length);
        const tykk = Math.min(56, band * (serier.length > 1 ? 0.38 : 0.62));
        innhold = (
          <>
            <g className="sn-di-akse" {...a("akse", (el) => (akseEl = el))}>
              {ticks.map((v, i) => (
                <g key={i}>
                  <line className="sn-di-rutenett" x1={X(v)} x2={X(v)} y1={plott.y} y2={plott.y + plott.h} />
                  <text className="sn-di-tick" x={X(v)} y={plott.y + plott.h + 30} textAnchor="middle">
                    {tickTekst(v)}
                  </text>
                </g>
              ))}
              {e.verdiakse?.tittel && (
                <text className="sn-di-aksetittel" x={plott.x + plott.w / 2} y={H - 6} textAnchor="middle">
                  {e.verdiakse.tittel}
                </text>
              )}
            </g>
            {kategorier.map((c, i) => (
              <text key={`k${i}`} className="sn-di-kategori" x={plott.x - 16} y={plott.y + band * (i + 0.5) + 8} textAnchor="end" {...a(`kategori:${i}`, (el) => (katEl[i] = el))}>
                {c}
              </text>
            ))}
            {serier.map((s, si) =>
              s.verdier.map((v, i) => {
                const y = plott.y + band * (i + 0.5) - (serier.length * tykk + (serier.length - 1) * 6) / 2 + si * (tykk + 6);
                const rad = { el: null as N, lapp: null as N, serie: si, i, v };
                stolper.push(rad);
                const navn = si === 0 ? `soyle:${i}` : `soyle:${si}:${i}`;
                return (
                  <g key={`${si}-${i}`}>
                    <rect className={`sn-di-stolpe ${FARGE[s.farge ?? (si ? "dempet" : "primar")]} liggende`} x={X(0)} y={y} width={Math.max(0, X(v) - X(0))} height={tykk} rx={4} {...a(navn, (el) => (rad.el = el))} />
                    {etikett && (
                      <text className="sn-di-verdi" x={X(v) + 12} y={y + tykk / 2 + 8} ref={(el) => void (rad.lapp = el)}>
                        {fmt(v)}
                      </text>
                    )}
                  </g>
                );
              }),
            )}
            <line className="sn-di-grunnlinje" x1={X(0)} x2={X(0)} y1={plott.y} y2={plott.y + plott.h} />
          </>
        );
      } else {
        const venstre = Math.max(...ticks.map((v) => tegnbredde(tickTekst(v), FS))) + 20 + (e.verdiakse?.tittel ? 36 : 0);
        const hoyre = variant === "linje" && nokkel ? Math.max(...serier.map((s) => tegnbredde(s.navn, FS))) + 28 : 24;
        const bunn = 48 + (e.kategoriakse?.tittel ? 40 : 0);
        plott = { x: venstre, y: 16 + toppNokkel + (etikett ? 24 : 0), w: W - venstre - hoyre, h: H - 16 - toppNokkel - (etikett ? 24 : 0) - bunn };
        const Y = (v: number) => plott.y + plott.h - ((v - ak.min) / (ak.max - ak.min)) * plott.h;
        const band = plott.w / Math.max(1, kategorier.length);
        const midt = (i: number) => plott.x + band * (i + 0.5);
        const bred = Math.min(120, band * (serier.length > 1 ? 0.34 : 0.56));
        const grunn = Y(Math.max(ak.min, 0));
        innhold = (
          <>
            <g className="sn-di-akse" {...a("akse", (el) => (akseEl = el))}>
              {ticks.map((v, i) => (
                <g key={i}>
                  <line className="sn-di-rutenett" x1={plott.x} x2={plott.x + plott.w} y1={Y(v)} y2={Y(v)} />
                  <text className="sn-di-tick" x={plott.x - 12} y={Y(v) + 7} textAnchor="end">
                    {tickTekst(v)}
                  </text>
                </g>
              ))}
              {e.verdiakse?.tittel && (
                <text className="sn-di-aksetittel" transform={`translate(22 ${plott.y + plott.h / 2}) rotate(-90)`} textAnchor="middle">
                  {e.verdiakse.tittel}
                </text>
              )}
              {e.kategoriakse?.tittel && (
                <text className="sn-di-aksetittel" x={plott.x + plott.w / 2} y={H - 6} textAnchor="middle">
                  {e.kategoriakse.tittel}
                </text>
              )}
            </g>
            {kategorier.map((c, i) => (
              <text key={`k${i}`} className="sn-di-kategori" x={midt(i)} y={plott.y + plott.h + 34} textAnchor="middle" {...a(`kategori:${i}`, (el) => (katEl[i] = el))}>
                {c}
              </text>
            ))}
            {variant === "linje"
              ? serier.map((s, si) => {
                  const pts = s.verdier.map((v, i) => [midt(i), Y(v)] as const);
                  const dsti = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
                  const l = { el: null as N, serie: si };
                  linjer.push(l);
                  const farge = FARGE[s.farge ?? (si ? "dempet" : "primar")];
                  const siste = pts[pts.length - 1];
                  return (
                    <g key={si}>
                      <path className={`sn-di-linje ${farge}`} d={dsti} pathLength={1} ref={(el) => void (l.el = el)} />
                      {pts.map((p, i) => {
                        const rad = { el: null as N, serie: si, i, t0: tegnT + 0.2 * skala + (0.9 * skala * i) / Math.max(1, pts.length - 1) };
                        punkter.push(rad);
                        return <circle key={i} className={`sn-di-punkt ${farge}`} cx={p[0]} cy={p[1]} r={7} {...a(`punkt:${si}:${i}`, (el) => (rad.el = el))} />;
                      })}
                      {nokkel && siste && (
                        <text className={`sn-di-serienavn ${farge}`} x={siste[0] + 14} y={siste[1] + 7}>
                          {s.navn}
                        </text>
                      )}
                      {etikett &&
                        s.verdier.map((v, i) => {
                          const rad = { el: null as N, lapp: null as N, serie: si, i, v };
                          stolper.push(rad);
                          return (
                            <text key={`v${i}`} className="sn-di-verdi" x={midt(i)} y={Y(v) - 18} textAnchor="middle" ref={(el) => void (rad.lapp = el)}>
                              {fmt(v)}
                            </text>
                          );
                        })}
                    </g>
                  );
                })
              : serier.map((s, si) =>
                  s.verdier.map((v, i) => {
                    const x = midt(i) - (serier.length * bred + (serier.length - 1) * 8) / 2 + si * (bred + 8);
                    const rad = { el: null as N, lapp: null as N, serie: si, i, v };
                    stolper.push(rad);
                    const navn = si === 0 ? `soyle:${i}` : `soyle:${si}:${i}`;
                    return (
                      <g key={`${si}-${i}`}>
                        <rect className={`sn-di-stolpe ${FARGE[s.farge ?? (si ? "dempet" : "primar")]}`} x={x} y={Math.min(Y(v), grunn)} width={bred} height={Math.abs(grunn - Y(v))} rx={4} {...a(navn, (el) => (rad.el = el))} />
                        {etikett && (
                          <text className="sn-di-verdi" x={x + bred / 2} y={Y(v) - 12} textAnchor="middle" ref={(el) => void (rad.lapp = el)}>
                            {fmt(v)}
                          </text>
                        )}
                      </g>
                    );
                  }),
                )}
            {variant !== "linje" && <line className="sn-di-grunnlinje" x1={plott.x} x2={plott.x + plott.w} y1={grunn} y2={grunn} />}
          </>
        );
      }
      if (toppNokkel)
        innhold = (
          <>
            {serier.map((s, si) => (
              <g key={`n${si}`} transform={`translate(${plott.x + si * Math.max(200, tegnbredde(serier[0].navn, FS) + 64)} 8)`}>
                <rect className={`sn-di-nokkel ${FARGE[s.farge ?? (si ? "dempet" : "primar")]}`} x={0} y={2} width={18} height={18} rx={4} />
                <text className="sn-di-tick" x={28} y={18}>
                  {s.navn}
                </text>
              </g>
            ))}
            {innhold}
          </>
        );
    }

    const uthev = e.uthev ?? [];
    return {
      node: (
        <div className="sn-di">
          {e.tittel && <div className="sn-di-tittel sn-linje">{e.tittel}</div>}
          <svg className="sn-di-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <rect className="sn-di-plott" x={plott.x} y={plott.y} width={plott.w} height={plott.h} {...a("plott")} />
            {innhold}
          </svg>
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT;
        settStil(akseEl, "opacity", tall(kurve("sine", seg(t, tegnT, tegnT + 0.3))));
        // Uthev: indeks (og serie) som er uthevet nå, med styrke 0–1.
        let uI = -1;
        let uS = -1;
        let uP = 0;
        for (const u of uthev) {
          const inn = seg(t, u.t, u.t + 0.3);
          const ut = u.til !== undefined ? seg(t, u.til, u.til + 0.3) : 0;
          const p = Math.min(kurve("ut", inn), 1 - ut);
          if (p > uP) {
            uI = u.indeks;
            uS = u.serie ?? -1;
            uP = p;
          }
        }
        const demp = (serie: number, i: number) => (uP > 0 && !(i === uI && (uS < 0 || uS === serie)) ? 1 - 0.65 * uP : 1);
        for (const s of stolper) {
          const t0 = tegnT + 0.1 * skala + s.i * 0.08 * skala + s.serie * 0.04;
          const p = kurve("utmyk", seg(t, t0, t0 + 0.6 * skala));
          if (s.el) {
            settStil(s.el, "transform", p >= 1 ? "none" : variant === "liggendeSoyle" ? `scaleX(${p.toFixed(4)})` : `scaleY(${p.toFixed(4)})`);
            settStil(s.el, "opacity", tall(demp(s.serie, s.i)));
          }
          if (s.lapp) {
            settTekst(s.lapp, `${formaterTall(s.v * p, e.desimaler ?? 0)}${enhet}`);
            settStil(s.lapp, "opacity", tall(Math.min(clamp(p * 3), demp(s.serie, s.i) < 1 ? 0.35 : 1)));
            settKlasse(s.lapp, "uthevet", uP > 0 && s.i === uI);
          }
        }
        for (const l of linjer) {
          const p = kurve("sine", seg(t, tegnT + 0.2 * skala, tegnT + 1.1 * skala));
          settStil(l.el, "stroke-dashoffset", (1 - p).toFixed(4));
          settStil(l.el, "opacity", tall(uP > 0 && uS >= 0 && uS !== l.serie ? 1 - 0.65 * uP : 1));
        }
        for (const p of punkter) {
          const q = seg(t, p.t0, p.t0 + 0.25);
          settStil(p.el, "transform", q >= 1 || tk.redusert ? (q > 0 ? "none" : "scale(0)") : `scale(${kurve("pop", q).toFixed(4)})`);
          settStil(p.el, "opacity", tall(q > 0 ? demp(p.serie, p.i) : 0));
        }
        katEl.forEach((el, i) => settKlasse(el, "uthevet", uP > 0.5 && i === uI));
      },
    };
  },
  tekster: () => [],
};

registrer(diagram);
