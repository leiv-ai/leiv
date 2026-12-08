/** @jsxRuntime automatic */
/* =====================================================================
   mappe: et nøytralt filvindu (som Finder eller Utforsker, uten merkenavn) med sti, mappetre, filer og papirkurv.
   Navn som slutter på «/» er undermapper. De kommer før filene og har mappeikon.

   Ankere: fil:<navn> (for mapper også uten «/»), sti, papirkurv.
   Animasjoner:
   - fil med `t`: raden vokser inn (0,35 s). Med `ny`: merket «Ny» og grønn bakgrunn som tones bort over 1,2 s.
   - `endres`: kort puls i --marine-50. `borte`: raden tones ut og høyden faller sammen (0,3 s).
   - `uthev`: raden får --flate-valgt.
   Radhøyden er fast (64 sp), så tegn() leser aldri layout.
   ===================================================================== */

import { IkonHoyre, IkonMappe, IkonSlett, IkonVenstre } from "../../komponenter/Ikoner";
import type { Mappe } from "../format";
import { plassBoks } from "../regler";
import { registrer, type Primitiv } from "../primitiv";
import { settKlasse, settStil } from "../stil";
import { clamp, kurve, seg } from "../tid";
import { Filflis, type N, tall } from "./dokument";

const RAD = 64;
const FLIS = 176;

const mappe: Primitiv<Mappe> = {
  type: "mappe",
  standard: { inn: { type: "loft", varighet: 0.5, avstand: 24, kurve: "utmyk" }, ut: { type: "ton", varighet: 0.3 }, plass: "venstre" },
  bygg(e, k) {
    const a = k.ankerProps;
    const rutenett = e.visning === "rutenett";
    const [, , boksB] = plassBoks(e.plass ?? "venstre");
    const filer = [...e.filer.filter((f) => f.navn.endsWith("/")), ...e.filer.filter((f) => !f.navn.endsWith("/"))];
    // Plassen til navnene: kolonnene «Størrelse» og «Endret» vises bare når det lengste navnet får plass ved siden av
    // (IBM Plex Mono 21 sp ≈ 12,6 sp per tegn). Ellers 18 sp. Kontaktarket sier fra om et navn likevel klippes.
    const innhold = boksB - 2 - (e.tre?.length ? 240 : 0) - 24 - 24 - 40 - 16 - 70;
    const lengst = Math.max(0, ...filer.map((f) => Array.from(f.navn.replace(/\/$/, "")).length));
    const navnB = (str: number) => lengst * str * 0.6;
    const harStr = filer.some((f) => f.storrelse);
    const harEndret = filer.some((f) => f.endret);
    const visStr = !rutenett && harStr && navnB(21) + 126 + (harEndret ? 166 : 0) <= innhold;
    const visEndret = !rutenett && harEndret && navnB(21) + 166 + (harStr ? 126 : 0) <= innhold;
    const kolonner = visStr || visEndret;
    const navnStr = rutenett || navnB(21) <= innhold ? 21 : 18;
    const sisteLedd = e.sti.split(/[\\/]/).filter(Boolean).pop() ?? e.sti;
    const rader: { el: N; ny: N; f: Mappe["filer"][number] }[] = [];
    for (const u of e.uthev ?? []) if (!e.filer.some((f) => f.navn === u.fil || f.navn === `${u.fil}/`)) k.meld(`uthev: fant ikke fila «${u.fil}» i mappen.`);
    const navnUten = (n: string) => n.replace(/\/$/, "");
    return {
      node: (
        <div className={`sn-mappe${rutenett ? " rutenett" : ""}`} style={navnStr === 21 ? undefined : { ["--sn-mappe-navn" as string]: `${navnStr}px` }}>
          <div className="sn-mappe-topp">
            <span className="sn-mappe-pil">
              <IkonVenstre str={22} />
            </span>
            <span className="sn-mappe-pil dempet">
              <IkonHoyre str={22} />
            </span>
            <span className="sn-mappe-sti sn-linje" {...a("sti")}>
              {e.sti}
            </span>
          </div>
          <div className="sn-mappe-hoved">
            {e.tre && e.tre.length > 0 && (
              <div className="sn-mappe-tre">
                {e.tre.map((n, i) => (
                  <span key={i} className={`sn-mappe-trerad sn-linje${navnUten(n) === sisteLedd ? " valgt" : ""}`}>
                    <IkonMappe str={22} />
                    {navnUten(n)}
                  </span>
                ))}
              </div>
            )}
            <div className="sn-mappe-innhold">
              {kolonner && (
                <div className="sn-mappe-kolonner">
                  <span>Navn</span>
                  {visStr && <span className="storrelse">Størrelse</span>}
                  {visEndret && <span className="endret">Endret</span>}
                </div>
              )}
              <div className="sn-mappe-filer" {...a("liste")}>
                {filer.map((f, i) => {
                  const mappeFil = f.navn.endsWith("/");
                  const rad = { el: null as N, ny: null as N, f };
                  rader.push(rad);
                  return (
                    <div
                      key={i}
                      className={`sn-mappe-fil${mappeFil ? " er-mappe" : ""}`}
                      {...a(`fil:${f.navn}`, (el) => {
                        rad.el = el;
                        if (mappeFil) k.anker(`fil:${navnUten(f.navn)}`, el);
                      })}
                    >
                      <span className="sn-mappe-ikon">{mappeFil ? <IkonMappe str={rutenett ? 64 : 28} /> : <Filflis navn={f.navn} />}</span>
                      <span className="sn-mappe-navn sn-linje">{navnUten(f.navn)}</span>
                      {f.ny && (
                        <span className="sn-mappe-ny" ref={(el) => void (rad.ny = el)}>
                          Ny
                        </span>
                      )}
                      {visStr && <span className="sn-mappe-storrelse">{f.storrelse ?? ""}</span>}
                      {visEndret && <span className="sn-mappe-endret sn-linje">{f.endret ?? ""}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          {e.papirkurv && (
            <div className="sn-mappe-bunn">
              <span className="sn-mappe-papirkurv" {...a("papirkurv")}>
                <IkonSlett str={30} />
                <span>Papirkurv</span>
              </span>
            </div>
          )}
        </div>
      ),
      tegn(lokalT, tk) {
        const t = lokalT;
        const fra = e.fra ?? 0;
        const H = rutenett ? FLIS : RAD;
        for (const r of rader) {
          const { f, el } = r;
          let hoyde = 1;
          let o = 1;
          let skala = 1;
          if (f.t !== undefined && f.t > fra + 0.05) {
            const p = kurve("ut", seg(t, f.t, f.t + 0.35));
            hoyde = rutenett ? 1 : p;
            o = kurve("sine", seg(t, f.t + (rutenett ? 0 : 0.1), f.t + 0.4));
            skala = rutenett && !tk.redusert ? 0.9 + 0.1 * kurve("pop", p) : 1;
          }
          if (f.borte !== undefined && t >= f.borte) {
            const q = seg(t, f.borte, f.borte + 0.3);
            o = Math.min(o, 1 - kurve("sine", clamp(q * 1.6)));
            if (rutenett) skala = tk.redusert ? 1 : 1 - 0.1 * q;
            else hoyde = Math.min(hoyde, 1 - kurve("cubic", q));
          }
          settStil(el, "opacity", tall(o));
          settStil(el, "display", hoyde <= 0.001 || (rutenett && o <= 0.001 && f.borte !== undefined && t > f.borte) ? "none" : "");
          if (!rutenett) settStil(el, "height", hoyde >= 0.999 ? "" : `${(H * hoyde).toFixed(1)}px`);
          settStil(el, "transform", skala === 1 ? "none" : `scale(${skala.toFixed(4)})`);
          // Ny: grønn bakgrunn som tones bort over 1,2 s, og merket «Ny».
          const nyP = f.ny ? (f.t !== undefined ? 1 - seg(t, f.t + 0.35, f.t + 1.55) : 0) : 0;
          settStil(el, "--sn-ny", nyP.toFixed(3));
          settKlasse(el, "ny", f.ny === true && (f.t === undefined || t >= f.t));
          // Endres: kort puls.
          const e0 = f.endres;
          const puls = e0 !== undefined && t >= e0 ? Math.sin(Math.PI * seg(t, e0, e0 + 0.8)) : 0;
          settStil(el, "--sn-puls", puls.toFixed(3));
          let u = 0;
          for (const h of e.uthev ?? []) {
            if (h.fil !== f.navn && `${h.fil}/` !== f.navn) continue;
            const inn = seg(t, h.t, h.t + 0.25);
            const ut = h.til !== undefined ? seg(t, h.til, h.til + 0.25) : 0;
            u = Math.max(u, Math.min(inn, 1 - ut));
          }
          settKlasse(el, "uthevet", u > 0.5);
        }
      },
    };
  },
  tekster: () => [],
};

registrer(mappe);
